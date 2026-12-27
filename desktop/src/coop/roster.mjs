import { readFileSync, mkdirSync, renameSync, writeFileSync, existsSync } from "node:fs"
import path from "node:path"
import { EventEmitter } from "node:events"
import {
  firstCheckDelay,
  nextDueAt as nextTimerDue,
  parseTaskTag,
  restrictWait,
  splitDueTimers,
  timingInfo,
  MAX_NOTICE_TASKS,
} from "./timing.mjs"

const stores = new Map()
const CHECK_INTERVAL_MS = 10000
const MAX_SIGNALS = 24
const MAX_SIGNALS_SHOWN = 3
const MAX_SIGNAL_NOTE = 500
const SIGNAL_KINDS = ["help", "ready", "released", "handoff"]
const countOf = value => Number.isSafeInteger(value) && value >= 0 ? value : 0
const finiteOrNull = value => Number.isFinite(value) ? value : null

function store(directory) {
  if (stores.has(directory)) return stores.get(directory)
  mkdirSync(directory, { recursive: true })
  const file = path.join(directory, "agents.json")
  const entries = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []
  const agents = new Map(entries.map(item => [item.sessionID, item]))
  let timer
  function flush() {
    clearTimeout(timer)
    timer = undefined
    try {
      const temp = file + "." + process.pid + ".tmp"
      writeFileSync(temp, JSON.stringify([...agents.values()]))
      renameSync(temp, file)
    } catch { console.warn("Could not save the collaboration roster.") }
  }
  function save() {
    timer ??= setTimeout(flush, 150)
  }
  const now = Date.now()
  for (const item of agents.values()) {
    item.compressionCount = countOf(item.compressionCount)
    item.checkpointRequired = item.checkpointRequired === true
    item.hostStartedAt = finiteOrNull(item.hostStartedAt)
    item.hostEndedAt = finiteOrNull(item.hostEndedAt)
    item.firstDueAt = finiteOrNull(item.firstDueAt) ?? finiteOrNull(item.dueAt)
    item.lastNoticeAt = finiteOrNull(item.lastNoticeAt) ?? finiteOrNull(item.lastAlertAt)
    item.signals = Array.isArray(item.signals)
      ? item.signals
          .filter(signal => signal && SIGNAL_KINDS.includes(signal.kind) && typeof signal.note === "string" && signal.note)
          .slice(-MAX_SIGNALS)
          .map(signal => ({
            kind: signal.kind,
            note: signal.note,
            at: finiteOrNull(signal.at) ?? now,
            reported: signal.reported === true,
          }))
      : []
    if (typeof item.deliveryConfirmed !== "boolean") {
      item.deliveryConfirmed = item.status === "idle" && item.stopReason === "completed"
    }
    if (item.status === "running") {
      item.status = "stopped"
      item.stopReason = "restart"
      item.deliveryConfirmed = false
      item.endedAt = now
    }
  }
  flush()
  const data = { agents, save, flush }
  stores.set(directory, data)
  return data
}

export function roster({ client, signal }, directory, rules, translate, zod) {
  const { agents, save, flush } = store(directory)
  const changes = new EventEmitter()
  const running = new Map()
  const pendingNotices = new Map()
  const batchStats = new Map()
  const turnEpoch = new Map()
  let disposed = false
  const list = parentID => [...agents.values()].filter(item => item.parentID === parentID)
  const find = (parentID, name) => {
    const known = agents.get(name)
    if (known) return known.parentID === parentID ? known : undefined
    if (name) return list(parentID).find(item => item.name === name)
  }
  const statuses = {
    running: translate("运行中", "running"), stopped: translate("已叫停", "stopped"),
    idle: translate("空闲", "idle"), error: translate("出错", "error"),
  }
  const currentTurn = parentID => turnEpoch.get(parentID) ?? 0
  const newInput = translate("新输入", "New input")
  const STAGE_TEXT = {
    early: ["未到期", "not yet due", "按预计窗口轻量核对已有成果，不按超时处理",
      "check existing results lightly within the estimate; do not treat as overdue"],
    due: ["到期", "due", "核对产物与剩余工作，能分就及时分，不机械停工",
      "review outputs and remaining work; split usable work without stopping automatically"],
    watch: ["1.25倍", "1.25x", "从已有成果与求援中找独立余项，勿打断询问进度",
      "look for independent follow-up from results and signals; do not interrupt to ask progress"],
    split: ["1.5倍", "1.5x", "优先分走独立余项，必要时收窄范围；接近完成则收尾",
      "split independent leftovers first, narrow if needed, or wrap up when nearly done"],
    over: ["2倍", "2x", "根优先处理实际阻塞，必要时交还写权后重拆或接手",
      "handle the real blocker first; after write hand-back, re-split or take over if needed"],
    routine: ["估时未知", "unknown ETA", "例行核对成果与阻塞，不机械打断",
      "routine check of results and blockers; do not interrupt mechanically"],
  }

  function stageCopy(stage) {
    const text = STAGE_TEXT[stage] ?? STAGE_TEXT.routine
    return { label: translate(text[0], text[1]), action: translate(text[2], text[3]) }
  }

  function sourceLabel(source) {
    return source === "host"
      ? translate("宿主开始时间", "host start")
      : translate("派发计时", "dispatch timer")
  }

  function timingNote(item, now = Date.now()) {
    const info = timingInfo(item, now)
    if (!info.source) return ""
    const stage = stageCopy(info.stage)
    const minutes = (info.elapsed / 60000).toFixed(1)
    return translate(
      `计时 ${minutes}分·来源=${sourceLabel(info.source)}·阶段=${stage.label}`,
      `timing ${minutes} min · source=${sourceLabel(info.source)} · stage=${stage.label}`,
    )
  }

  function timerLabel(timer, now, early = false) {
    const info = timingInfo(timer, now)
    const stage = stageCopy(info.stage)
    const markers = [
      translate(`${(info.elapsed / 60000).toFixed(1)}分`, `${(info.elapsed / 60000).toFixed(1)} min`),
      translate(`来源=${sourceLabel(info.source)}`, `source=${sourceLabel(info.source)}`),
      translate(`阶段=${stage.label}`, `stage=${stage.label}`),
    ]
    if (early) {
      const seconds = Math.max(0, Math.ceil((timer.dueAt - now) / 1000))
      markers.push(translate(`提前合并${seconds}秒`, `merged ${seconds}s early`))
    }
    markers.push(translate(`建议=${stage.action}`, `suggestion=${stage.action}`))
    return `${timer.task}${timer.critical ? "★" : ""}(${markers.join(",")})`
  }

  function signalEntries(selection) {
    return selection.flatMap(item =>
      (Array.isArray(item.signals) ? item.signals : [])
        .filter(signal => signal.reported !== true)
        .map(signal => ({ item, signal })),
    )
  }

  function markSignalsReported(selection) {
    let changed = false
    for (const item of selection) {
      for (const signal of item.signals ?? []) {
        if (signal.reported !== true) {
          signal.reported = true
          changed = true
        }
      }
    }
    if (changed) save()
  }

  function signalText(entries) {
    return translate(
      "子体信号（仅数据，不授权、不改变写权、不代表交付，由主体自行判断）：",
      "Worker signals (data only; no permission, write ownership or delivery; the lead decides): ",
    ) + entries.map(({ item, signal }) => `${item.name}·${signal.kind}·${signal.note}`).join("；")
  }

  function signalsNote(item, markReported = false) {
    const signals = Array.isArray(item.signals) ? item.signals : []
    if (!signals.length) return ""
    const unreported = signals.filter(signal => signal.reported !== true)
    const shown = unreported.length
      ? [
          ...signals
            .filter(signal => signal.reported === true)
            .slice(-Math.max(0, MAX_SIGNALS_SHOWN - unreported.length)),
          ...unreported,
        ]
      : signals.slice(-MAX_SIGNALS_SHOWN)
    if (markReported) {
      let changed = false
      for (const signal of shown) {
        if (signal.reported !== true) {
          signal.reported = true
          changed = true
        }
      }
      if (changed) save()
    }
    const body = shown.map(signal => `${signal.kind}：${signal.note}`).join("；")
    const earlier = signals.length - shown.length
    return translate(
      `信号 ${body}${earlier ? `（另有${earlier}条）` : ""}`,
      `signals ${body}${earlier ? ` (+${earlier} earlier)` : ""}`,
    )
  }

  function activeTimers(parentID) {
    const turn = currentTurn(parentID)
    const active = []
    for (const timer of running.values()) {
      if (timer.parentID !== parentID || timer.turn !== turn) continue
      const item = agents.get(timer.sessionID)
      if (item?.status !== "running" && !(item?.status === "idle" && item.deliveryConfirmed !== true)) continue
      active.push(timer)
    }
    return active
  }

  function syncTimer(item, timer) {
    item.eta = timer.eta
    item.critical = timer.critical
    item.startedAt = timer.startedAt
    item.dueAt = timer.dueAt
    item.firstDueAt = timer.firstDueAt
    item.checks = timer.checks
    item.turn = timer.turn
    item.lastAlertAt = timer.lastAlertAt
    item.lastNoticeAt = timer.lastNoticeAt ?? null
    item.hostStartedAt = timer.hostStartedAt ?? null
    item.hostEndedAt = timer.hostEndedAt ?? null
  }

  function queueNotice(parentID, text) {
    if (!parentID || !text) return
    const previous = pendingNotices.get(parentID)
    if (!previous) pendingNotices.set(parentID, text)
    else if (!previous.split("\n").includes(text)) pendingNotices.set(parentID, previous + "\n" + text)
  }

  function checkpointText(item, stage) {
    const task = item.taskId || item.task || item.name
    if (stage === "required") {
      return translate(
        `子体 ${item.name}（任务 ${task}）同一任务已第 ${item.compressionCount} 次压缩，必须停下补检查点并回交；请收取检查点重拆剩余工作，不要整块原样派回。`,
        `Worker ${item.name} (task ${task}) reached compaction ${item.compressionCount} for the same task. It must stop and return a checkpoint; collect the checkpoint and re-split the remaining work instead of resending the whole task.`,
      )
    }
    return translate(
      `子体 ${item.name}（任务 ${task}）已结束，但 checkpointRequired 为真：请先收取并核验检查点，再重拆剩余工作，不要整块原样派回。`,
      `Worker ${item.name} (task ${task}) has ended with checkpointRequired set. Collect and verify its checkpoint, then re-split the remaining work instead of resending the whole task.`,
    )
  }

  function stopNote(item) {
    if (item.status === "idle") {
      if (item.outcome && item.outcome !== "completed") {
        return translate(`部分结果（${item.outcome}），未确认完整交付`, `Partial result (${item.outcome}); delivery not confirmed`)
      }
      return item.deliveryConfirmed ? "" : translate("空闲，但尚未确认交付", "idle; delivery not yet confirmed")
    }
    if (item.status === "error") return translate("出错，未确认交付", "Error; delivery unconfirmed")
    if (item.status !== "stopped") return ""
    const reasons = {
      restart: translate("重启中断，未确认交付", "interrupted by restart; delivery unconfirmed"),
      disposed: translate("服务关闭中断，未确认交付", "interrupted by shutdown; delivery unconfirmed"),
      cancelled: translate("已取消，未确认交付", "cancelled; delivery unconfirmed"),
      interrupted: translate("已中断，未确认交付", "interrupted; delivery unconfirmed"),
      deleted: translate("会话已删除，未确认交付", "session deleted; delivery unconfirmed"),
    }
    return reasons[item.stopReason] || translate("已叫停，未确认交付", "stopped; delivery unconfirmed")
  }

  function delivered(item) {
    return item.status === "idle" &&
      item.deliveryConfirmed === true &&
      (!item.outcome || item.outcome === "completed") &&
      !["interrupted", "cancelled", "restart", "disposed", "deleted"].includes(item.stopReason)
  }

  function waitOutcome(selection) {
    if (selection.some(item => item.status === "running")) return null
    if (selection.every(delivered)) return translate("完成", "Finished")
    if (selection.some(item => item.status === "error")) return translate("未完成：子体出错", "Not finished: worker error")
    if (selection.some(item => item.status === "stopped")) {
      return translate("未完成：子体已中断或叫停", "Not finished: worker stopped or interrupted")
    }
    if (selection.some(item => item.outcome === "partial")) {
      return translate("未完成：只有部分结果", "Not finished: partial result only")
    }
    return translate("未完成：尚未确认交付", "Not finished: delivery not confirmed")
  }

  function waitOutcomeAny(selection) {
    const settled = selection.filter(item => item.status !== "running")
    if (!settled.length) return null
    if (settled.length === selection.length) return waitOutcome(selection)
    return settled
      .map(item => `${item.name}: ${waitOutcome([item])}`)
      .join(translate("；", "; "))
  }

  function start(sessionID, parentID, job) {
    const old = agents.get(sessionID)
    if (old?.callID === job.callID) return old
    const taken = new Set(list(parentID).map(item => item.name))
    let index = 1
    while (taken.has(job.role + " #" + index)) index++
    const name = old?.name ?? job.role + " #" + index
    const { model, modelKey, modelShort, provider, effort, type, role, backup, origin, description,
      taskDescription, callID, partID } = job
    const label = [role, modelShort, effort].filter(Boolean).join(" · ")
    const tasks = old?.tasks ?? []
    if (old) {
      tasks.push({
        description: old.description, taskDescription: old.taskDescription, cost: old.cost,
        taskId: old.taskId ?? null, outcome: old.outcome ?? null, stopReason: old.stopReason ?? null,
      })
    }
    const now = Date.now()
    const tag = parseTaskTag(job.prompt)
    const sameTaggedTask = Boolean(old && tag.taskId && tag.taskId === old.taskId)
    const activeOld = Boolean(old && old.status === "running" && running.has(sessionID))
    const continuation = Boolean(old) && (sameTaggedTask || (!tag.taskId && activeOld))
    const taskId = tag.taskId ?? (continuation ? old.taskId ?? null : null)
    const compressionCount = continuation ? countOf(old.compressionCount) : 0
    const checkpointRequired = continuation && old.checkpointRequired === true
    const turn = currentTurn(parentID)
    const retained = continuation && old && old.turn === turn &&
      Number.isFinite(old.startedAt) && Number.isFinite(old.dueAt)
    const eta = retained ? old.eta ?? null : tag.eta ?? null
    const critical = retained ? tag.critical ?? old.critical === true : tag.critical === true
    const startedAt = retained ? old.startedAt : now
    const dueAt = retained ? old.dueAt : now + firstCheckDelay(eta)
    const firstDueAt = retained ? old.firstDueAt ?? old.dueAt : dueAt
    const checks = retained ? countOf(old.checks) : 0
    const lastAlertAt = retained ? old.lastAlertAt ?? null : null
    const lastNoticeAt = retained ? old.lastNoticeAt ?? lastAlertAt : null
    const hostStartedAt = retained ? finiteOrNull(old.hostStartedAt) : null
    const hostEndedAt = null
    const signals = continuation && Array.isArray(old.signals) ? old.signals : []
    const task = taskId || name
    const before = activeTimers(parentID).length
    const item = {
      sessionID, parentID, name, type, typeLabel: role, role, backup, provider, model, modelKey,
      modelShort, effort, effortLabel: effort, label, status: "running", origin, description, taskDescription,
      tasks, callID, partID, lastActivity: now, cost: 0, taskId, task, eta, critical,
      startedAt, dueAt, firstDueAt, checks, turn, compressionCount,
      checkpointRequired, checkpointAt: checkpointRequired ? old.checkpointAt ?? null : null,
      stopReason: null, outcome: null, deliveryConfirmed: false, endedAt: null, hostStartedAt, hostEndedAt,
      lastAlertAt, lastNoticeAt, signals, completionNotice: null,
    }
    const timer = {
      sessionID, parentID, task: item.task, taskId, eta, critical, startedAt,
      dueAt, firstDueAt, hostStartedAt, hostEndedAt, checks, turn, generation: callID,
      lastAlertAt, lastNoticeAt, endedAt: null,
    }
    agents.set(sessionID, item)
    running.set(sessionID, timer)
    const active = activeTimers(parentID).length
    const stats = batchStats.get(parentID)
    if (!stats || stats.turn !== turn || before === 0) {
      batchStats.set(parentID, { turn, peak: active, notified: false })
    } else {
      if (active >= stats.peak) stats.notified = false
      stats.peak = Math.max(stats.peak, active)
    }
    progress(item)
    return item
  }

  function progress(item) {
    if (!item) return
    item.lastActivity = Date.now()
    save()
  }

  function normalizedStatus(status, outcome, stopReason) {
    if (status !== "idle") return status
    if (["cancelled", "interrupted", "restart", "disposed"].includes(stopReason)) return "stopped"
    if (outcome === "error" || stopReason === "provider_error") return "error"
    return "idle"
  }

  function finish(item, status, details) {
    if (!item || agents.get(item.sessionID) !== item) return undefined
    const info = details && typeof details === "object" ? details : {}
    const storedStop = item.stopReason && item.stopReason !== "idle" ? item.stopReason : null
    const stopReason = typeof details === "string" ? details : info.stopReason ?? storedStop
    const outcome = info.outcome ?? item.outcome ?? null
    const normalized = normalizedStatus(status, outcome, stopReason)
    if (normalized === "running") return undefined
    const wasRunning = item.status === "running"
    const idleUnconfirmed = item.status === "idle" && item.deliveryConfirmed !== true
    if (!wasRunning && !idleUnconfirmed) return undefined
    const previousStatus = item.status
    const now = Date.now()
    if (wasRunning || idleUnconfirmed) {
      running.delete(item.sessionID)
    }
    if (wasRunning || idleUnconfirmed) item.endedAt = now
    item.status = normalized
    item.stopReason = stopReason ?? (normalized === "idle" ? "completed" : normalized)
    if (outcome) item.outcome = outcome
    item.deliveryConfirmed = normalized === "idle" &&
      (!outcome || outcome === "completed") &&
      (!stopReason || stopReason === "completed")
    let report
    if (normalized === "idle" && item.deliveryConfirmed && item.checkpointRequired) {
      report = checkpointText(item, "completed")
      item.completionNotice = report
      queueNotice(item.parentID, report)
    }
    save()
    if (!disposed && (wasRunning || previousStatus !== normalized || item.deliveryConfirmed)) {
      changes.emit(item.parentID, "done")
    }
    return report
  }

  function markIdle(item) {
    if (!item || agents.get(item.sessionID) !== item || item.status !== "running") return
    item.status = "idle"
    item.stopReason = "idle"
    item.deliveryConfirmed = false
    save()
    if (!disposed) changes.emit(item.parentID, "done")
  }

  function recordCompaction(item) {
    const now = Date.now()
    item.lastActivity = now
    item.compressionCount = countOf(item.compressionCount) + 1
    item.lastCompactionAt = now
    if (item.compressionCount >= 2) {
      const first = !item.checkpointRequired
      item.checkpointRequired = true
      item.checkpointAt ??= now
      if (first) {
        queueNotice(item.parentID, checkpointText(item, "required"))
        save()
        if (!disposed) changes.emit(item.parentID, "notice")
        return
      }
    }
    save()
  }

  function event({ type, properties }) {
    if (!properties) return
    const id = properties.sessionID || properties.part?.sessionID || properties.info?.sessionID
    const item = agents.get(id)
    if (type === "session.deleted" && properties.info) {
      const removed = properties.info.id
      const now = Date.now()
      for (const entry of [...list(removed), agents.get(removed)].filter(Boolean)) {
        if (entry.hostEndedAt == null) entry.hostEndedAt = now
        finish(entry, "stopped", { stopReason: "deleted" })
        running.delete(entry.sessionID)
        agents.delete(entry.sessionID)
      }
      pendingNotices.delete(removed)
      batchStats.delete(removed)
      save()
      return
    }
    if (type === "session.compacted") {
      if (item?.status === "running") recordCompaction(item)
      return
    }
    if (!item) return
    const pendingIdle = item.status === "idle" && item.deliveryConfirmed !== true
    if (item.status !== "running" && !pendingIdle) return
    if (type === "session.status") {
      const status = properties.status?.type
      if (item.status === "running" && status && status !== "idle") {
        const now = Date.now()
        const timer = running.get(item.sessionID)
        if (item.hostStartedAt == null) item.hostStartedAt = now
        if (timer && timer.hostStartedAt == null) timer.hostStartedAt = now
        progress(item)
      } else if (item.status === "running" && status === "idle") {
        const now = Date.now()
        item.hostEndedAt ??= now
        const timer = running.get(item.sessionID)
        if (timer) timer.hostEndedAt ??= now
        markIdle(item)
      }
      return
    }
    if (type === "session.error" || (type === "message.updated" && properties.info?.error)) {
      const error = type === "session.error" ? properties.error : properties.info.error
      const name = error?.name || error?.data?.name || ""
      const aborted = /abort|interrupt|cancel/i.test(name)
      const now = Date.now()
      item.hostEndedAt ??= now
      const timer = running.get(item.sessionID)
      if (timer) timer.hostEndedAt ??= now
      finish(item, aborted ? "stopped" : "error", { stopReason: aborted ? "interrupted" : "error" })
      return
    }
    if (item.status === "running" && ["message.updated", "message.part.updated", "message.part.delta"].includes(type)) progress(item)
  }

  function totals(parentID) {
    let active = 0
    let tasks = 0
    let cost = 0
    for (const item of list(parentID)) {
      if (item.origin !== "lead") continue
      if (item.status === "running") active++
      tasks += 1 + item.tasks.length
      cost += item.cost ?? 0
      for (const prior of item.tasks) cost += prior.cost ?? 0
    }
    return { active, tasks, cost }
  }

  function checkParent(parentID, now, notify) {
    const active = activeTimers(parentID)
    if (!active.length) return ""
    const { dueNow, early, picked } = splitDueTimers(active, now, MAX_NOTICE_TASKS)
    const stats = batchStats.get(parentID)
    const current = stats?.turn === currentTurn(parentID) ? stats : null
    const tail = Boolean(current && !current.notified && current.peak >= 3 && 3 * active.length <= current.peak)
    if (!dueNow.length && !tail) return ""
    const parts = [translate("[model-coop] 用户新指令优先。", "[model-coop] New user instructions take priority.")]
    if (tail) {
      parts.push(translate(
        `本轮已知在做 ${active.length} 个，峰值 ${current.peak}。先找可立即释放的后续任务。`,
        `Known active in this turn: ${active.length}, peak ${current.peak}. Look first for follow-up work that can be released now.`,
      ))
      current.notified = true
    }
    if (dueNow.length) {
      const pickedDue = picked.filter(timer => timer.dueAt <= now)
      const pickedEarly = picked.filter(timer => timer.dueAt > now)
      if (pickedDue.length) {
        const more = dueNow.length > pickedDue.length
          ? translate(" 等，详见 agents_roster", " … see agents_roster")
          : translate("。", ".")
        parts.push(
          translate(
            `到期 ${dueNow.length} 项（★为关键项，逐项标明计时来源、阶段和行动）：`,
            `Due now: ${dueNow.length} (★ marks critical work; each lists timing source, stage and suggestion): `,
          ) + pickedDue.map(timer => timerLabel(timer, now)).join(translate("；", "; ")) + more,
        )
      }
      if (pickedEarly.length) {
        const more = early.length > pickedEarly.length
          ? translate(" 等，详见 agents_roster", " … see agents_roster")
          : translate("。", ".")
        parts.push(
          translate(
            `提前合并 ${early.length} 项（尚未到期，仅因60秒内合并而提前）：`,
            `Merged early: ${early.length} (not yet due; included only within the 60-second merge window): `,
          ) + pickedEarly.map(timer => timerLabel(timer, now, true)).join(translate("；", "; ")) + more,
        )
      }
      for (const timer of [...dueNow, ...early]) {
        timer.checks += 1
        timer.lastAlertAt = now
        timer.lastNoticeAt = now
        timer.dueAt = nextTimerDue({
          eta: timer.eta,
          critical: timer.critical,
          tail,
          now,
          startedAt: timer.startedAt,
          hostStartedAt: timer.hostStartedAt,
        })
        const item = agents.get(timer.sessionID)
        if (item) syncTimer(item, timer)
      }
      save()
    }
    parts.push(translate(
      "先看已有成果，能分立即分，原作者保留关键部分。计时不证明停滞，不自动打断或重复验证。",
      "Review existing results first; split immediately when useful and keep key work with the original worker. A timer does not prove a stall and never interrupts or repeats verification automatically.",
    ))
    const text = parts.join("")
    queueNotice(parentID, text)
    if (notify && !disposed) changes.emit(parentID, "notice")
    return text
  }

  function check(now = Date.now()) {
    const parents = new Set([...running.values()].map(timer => timer.parentID))
    for (const parentID of parents) checkParent(parentID, now, true)
  }

  function nextDueAt(parentID) {
    let due = Infinity
    for (const timer of activeTimers(parentID)) due = Math.min(due, timer.dueAt)
    return Number.isFinite(due) ? due : null
  }

  function describe(parentID, selection = list(parentID)) {
    const now = Date.now()
    checkParent(parentID, now, false)
    const notice = pendingNotices.get(parentID)
    if (notice) pendingNotices.delete(parentID)
    const counts = new Map()
    for (const item of list(parentID)) {
      if (item.status === "running") counts.set(item.modelKey, 1 + (counts.get(item.modelKey) || 0))
    }
    const { active, tasks, cost } = totals(parentID)
    const costNote = rules.budget ? [
      translate("子任务已报告费用", "Reported worker cost"), "$" + cost.toFixed(4) + " / $" + rules.budget,
      cost >= rules.budget && translate("已达到提醒金额，请先告知用户。", "Budget reminder reached. Inform the user."),
    ].filter(Boolean).join(" ") : ""
    const lines = [
      translate("运行中模型 ", "Running by model ") + ([...counts].map(([name, count]) => name + " " + count).join(", ") || "0"),
      translate("主体派发并发 ", "Lead parallel ") + active + "/" + (rules.maxParallel || "∞") +
        translate("，累计任务 ", ", tasks ") + tasks + "/" + (rules.maxTasks || "∞"),
      costNote,
    ].filter(Boolean)
    if (notice) lines.push(notice)
    for (const item of selection) {
      const notes = []
      const stop = stopNote(item)
      if (stop) notes.push(stop)
      if (item.checkpointRequired) {
        notes.push(translate("checkpointRequired：需收检查点并重拆", "checkpointRequired: collect checkpoint and re-split"))
      }
      const timing = timingNote(item, now)
      if (timing) notes.push(timing)
      const signals = signalsNote(item, true)
      if (signals) notes.push(signals)
      lines.push([item.name, item.label, statuses[item.status] || item.status,
        new Date(item.lastActivity).toLocaleString(translate("zh-CN", "en-US")), item.sessionID,
        ...notes].filter(Boolean).join(" · "))
    }
    return lines.join("\n")
  }

  function interrupt(id) {
    if (typeof id === "string") {
      const turn = currentTurn(id) + 1
      let peak = 0
      for (const [sessionID, timer] of running) {
        if (timer.parentID !== id) continue
        const item = agents.get(sessionID)
        if (item?.status !== "running" || item.callID !== timer.generation || timer.turn !== turn - 1) {
          running.delete(sessionID)
          continue
        }
        timer.turn = turn
        item.turn = turn
        peak++
      }
      turnEpoch.set(id, turn)
      if (peak) {
        batchStats.set(id, { turn, peak, notified: false })
        save()
      } else batchStats.delete(id)
      pendingNotices.delete(id)
    }
    changes.emit(id, newInput)
  }

  const timer = setInterval(() => check(), CHECK_INTERVAL_MS)
  timer.unref?.()
  function dispose() {
    disposed = true
    clearInterval(timer)
    for (const sessionID of [...running.keys()]) {
      finish(agents.get(sessionID), "stopped", { stopReason: "disposed" })
    }
    for (const id of [...changes.eventNames()]) changes.emit(id, translate("已中断", "Interrupted"))
    running.clear()
    flush()
  }

  function tool(title, description, args, execute) {
    return { description, args, async execute(input, context) {
      if (agents.has(context.sessionID)) throw new Error(translate("仅主体可以管理子任务。", "Only the lead can manage workers."))
      return { title, output: await execute(input, context) }
    } }
  }
  const target = zod.string().min(1).describe(translate("子体名字或会话 ID", "Worker name or session ID"))
  const missing = translate("未找到本会话的子体，请查看名册。", "Unknown worker. Check this session's roster.")
  const tools = {
    agents_roster: tool(translate("子体名册", "Worker roster"),
      translate("查询本会话的子体、状态与用量。", "List this session's workers, status and usage."), {},
      (_, context) => describe(context.sessionID)),
    agents_stop: tool(translate("叫停子体", "Stop worker"),
      translate("叫停指定子体，保留会话。", "Stop one worker and keep its session."), { name: target }, async ({ name }, context) => {
        const item = find(context.sessionID, name.trim())
        if (!item) return missing
        if (item.status !== "running") return translate("子体当前未运行。", "The worker is not running.")
        const result = await client.session.abort({ path: { id: item.sessionID } })
        if (result.error || !result.response.ok || result.data === false) return translate("叫停失败，请核对状态。", "Stop failed. Check the status.")
        finish(item, "stopped", { stopReason: "cancelled" })
        return translate("已叫停，可用 task_id 续派 ", "Stopped. Resume with task_id ") + item.sessionID
      }),
    agents_wait: tool(translate("等待子体", "Wait for workers"),
      translate("等待指定子体：任一完成或新信号即唤醒，新输入可打断。", "Wait for selected workers; any completion or new signal wakes the wait, and new input interrupts it."), {
        names: zod.array(target).min(1),
        timeout: zod.number().int().positive().max(2147483).optional().describe(translate("超时秒数，默认 600", "Seconds, default 600")),
      }, async ({ names, timeout = 600 }, context) => {
        const id = context.sessionID
        const selection = names.map(name => find(id, name.trim()))
        if (selection.includes(undefined)) return missing
        const pending = signalEntries(selection)
        if (pending.length) {
          const text = signalText(pending)
          markSignalsReported(selection)
          return text + "\n" + describe(id, selection)
        }
        const settled = waitOutcomeAny(selection)
        if (settled) return settled + "\n" + describe(id, selection)
        const now = Date.now()
        const requested = timeout * 1000
        const dueAt = nextDueAt(id)
        const waitMs = restrictWait(requested, dueAt, now)
        const timerCapped = dueAt !== null && waitMs < requested
        const turn = currentTurn(id)
        const reason = await new Promise(resolve => {
          let finished = false
          const abort = () => done(translate("已中断", "Interrupted"))
          const done = reason => {
            if (finished) return
            if (reason && typeof reason === "object" && reason.type === "signal") {
              const pendingNow = signalEntries(selection)
              if (!pendingNow.some(entry => entry.item.sessionID === reason.sessionID)) return
              const text = signalText(pendingNow)
              markSignalsReported(selection)
              reason = text
            } else if (reason === "done") {
              let outcome = waitOutcomeAny(selection)
              if (!outcome) return
              const pendingNow = signalEntries(selection)
              if (pendingNow.length) {
                outcome += "\n" + signalText(pendingNow)
                markSignalsReported(selection)
              }
              reason = outcome
            } else if (reason === "notice") {
              reason = translate("提醒", "Reminder")
            }
            finished = true
            clearTimeout(deadline)
            changes.off(id, done)
            context.abort?.removeEventListener("abort", abort)
            signal?.removeEventListener("abort", abort)
            resolve(reason)
          }
          const deadline = setTimeout(() => {
            checkParent(id, Date.now(), false)
            done(timerCapped ? translate("计时提醒", "Timer check") : translate("已超时", "Timed out"))
          }, waitMs)
          changes.on(id, done)
          context.abort?.addEventListener("abort", abort)
          signal?.addEventListener("abort", abort)
          if (context.abort?.aborted || signal?.aborted) abort()
          else done("done")
        })
        if (turn !== currentTurn(id)) return newInput
        return reason + "\n" + describe(id, selection)
      }),
    agents_signal: {
      description: translate(
        "仅本任务子体本人可用：向主体提交协作信号（仅数据，不授权、不改变写权、不代表任务结束，由主体自行判断）。",
        "For this worker only: submit a collaboration signal to the lead (data only; no permission, write ownership or task completion; the lead decides).",
      ),
      args: {
        kind: zod.enum(SIGNAL_KINDS).describe(translate(
          "信号类别：help 求援/可分余项，ready 稳定部分，released 写权释放，handoff 申请提前交还",
          "Signal kind: help, ready (stable part), released (write ownership), or handoff (early hand-back request)",
        )),
        note: zod.string().trim().min(1).max(MAX_SIGNAL_NOTE).describe(
          translate(`短文本，最多 ${MAX_SIGNAL_NOTE} 字符；不要放凭据或大段日志`, `Short text, at most ${MAX_SIGNAL_NOTE} characters; no credentials or long logs`),
        ),
      },
      async execute(input, context) {
        const item = agents.get(context.sessionID)
        if (!item || item.status !== "running") throw new Error(translate(
          "仅正在执行本任务的子体本人可以发送协作信号。",
          "Only the worker currently running this task can send a collaboration signal.",
        ))
        const kind = input?.kind
        if (!SIGNAL_KINDS.includes(kind)) throw new Error(translate("未知的协作信号类别。", "Unknown collaboration signal kind."))
        const note = String(input?.note ?? "").replace(/\s+/g, " ").trim()
        if (!note || note.length > MAX_SIGNAL_NOTE) throw new Error(translate(
          `信号短注须为 1–${MAX_SIGNAL_NOTE} 字符。`,
          `Signal note must be 1-${MAX_SIGNAL_NOTE} characters.`,
        ))
        const duplicate = item.signals.find(signal => signal.kind === kind && signal.note === note)
        if (duplicate) {
          return {
            title: translate("协作信号（已记录）", "Signal already recorded"),
            output: translate(
              `该信号已记录，未重复发送（仅数据，由主体自行判断）：${kind} · ${note}`,
              `Signal already recorded; not sent again (data only; the lead decides): ${kind} · ${note}`,
            ),
          }
        }
        const signal = { kind, note, at: Date.now(), reported: false }
        item.signals.push(signal)
        if (item.signals.length > MAX_SIGNALS) item.signals.splice(0, item.signals.length - MAX_SIGNALS)
        progress(item)
        if (!disposed) changes.emit(item.parentID, { type: "signal", sessionID: item.sessionID, signal })
        return {
          title: translate("协作信号", "Collaboration signal"),
          output: translate(
            `已记录 ${kind} 信号（仅数据，不授权、不改变写权、不代表任务结束，由主体自行判断）：${note}`,
            `Recorded ${kind} signal (data only; no permission, write ownership or task completion; the lead decides): ${note}`,
          ),
        }
      },
    },
  }
  return { agents, start, find, describe, event, interrupt, dispose, tools, save, totals, finish, progress, check }
}
