import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import path from "node:path"

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"])
const FETCH_TIMEOUT_MS = 4000
const MAX_ENRICH_PARENTS = 8
const MAX_ENRICH_CHILDREN = 24
const BIDI_CHARS = /[\u202a-\u202e\u2066-\u2069]/g
const CONTROL_CHARS = /[\x00-\x1f\x7f]/g
const INTERNAL_MARKER = /^(?:【OSE [a-f0-9]{64}】|【OSE→[^\s】]+】\r?\n?)+/
const ACK_KEY = "tasks_acks"
const STATUS_SET = new Set(["done", "unknown", "pending", "running", "stopped", "failed"])

function cleanText(value, limit = 240) {
  if (typeof value !== "string") return ""
  const text = value
    .replace(INTERNAL_MARKER, "")
    .replace(BIDI_CHARS, "")
    .replace(CONTROL_CHARS, " ")
    .replace(/\s+/g, " ")
    .trim()
  return text.length > limit ? text.slice(0, limit) + "…" : text
}

function normalizeDirectory(value) {
  if (typeof value !== "string" || !value.trim()) return ""
  let dir = value.trim().replaceAll("\\", "/")
  if (/^[A-Za-z]:\//.test(dir)) dir = dir[0].toLowerCase() + dir.slice(1)
  while (dir.length > 1 && dir.endsWith("/") && !/^[a-z]:\/$/.test(dir)) {
    dir = dir.slice(0, -1)
  }
  return dir
}

function sameDirectory(left, right) {
  const first = normalizeDirectory(left)
  const second = normalizeDirectory(right)
  return first.length > 0 && first === second
}

function normalizeLoopbackOrigin(value) {
  if (typeof value !== "string" || !value.trim()) return ""
  let parsed
  try {
    parsed = new URL(value.trim())
  } catch {
    return ""
  }
  if (
    parsed.protocol !== "http:" ||
    parsed.username ||
    parsed.password ||
    !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase()) ||
    (parsed.pathname && parsed.pathname !== "/") ||
    parsed.search ||
    parsed.hash ||
    !parsed.port
  ) {
    return ""
  }
  return parsed.origin
}

function toMs(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0
}

function relativeFileList(files, root) {
  const result = []
  const seen = new Set()
  const normRoot = normalizeDirectory(root)
  for (const raw of Array.isArray(files) ? files : []) {
    const cleaned = cleanText(raw, 260)
    if (!cleaned) continue
    let display = cleaned
    if (normRoot && path.isAbsolute(cleaned)) {
      const normFile = normalizeDirectory(cleaned)
      if (normFile.startsWith(normRoot + "/")) {
        display = normFile.slice(normRoot.length + 1)
      } else if (normFile === normRoot) {
        display = "."
      }
    }
    if (!seen.has(display)) {
      seen.add(display)
      result.push(display)
    }
  }
  return result
}

function itemFingerprint(item) {
  return createHash("sha256")
    .update([item.id, item.status, item.updatedAt, item.receipt, item.attempt].join("\0"))
    .digest("hex")
}

async function readJsonFile(filePath, fallback) {
  try {
    const text = await readFile(filePath, "utf8")
    return { ok: true, missing: false, data: JSON.parse(text.replace(/^\uFEFF/, "")) }
  } catch (error) {
    if (error?.code === "ENOENT") return { ok: true, missing: true, data: fallback }
    return { ok: false, missing: false, data: fallback, error }
  }
}

async function readAckMap(ctx, gaps, zh) {
  if (typeof ctx?.read !== "function") return {}
  try {
    const raw = await ctx.read(ACK_KEY, { version: 1, acked: {} })
    if (raw && typeof raw === "object" && !Array.isArray(raw) && raw.acked && typeof raw.acked === "object" && !Array.isArray(raw.acked)) {
      return raw.acked
    }
    return {}
  } catch {
    gaps.push(zh ? "已阅标记读取失败。" : "Could not read acknowledged task markers.")
    return {}
  }
}

async function fetchLoopbackJson(origin, route, query = {}) {
  const url = new URL(route, origin)
  if (url.origin !== origin) throw new Error("Invalid local route")
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value))
  }
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    throw new Error(`HTTP ${response.status}`)
  }
  return response.json()
}

function extractTaskMeta(messages, parentID) {
  const map = new Map()
  for (const msg of Array.isArray(messages) ? messages : []) {
    const info = msg?.info
    if (info?.role !== "assistant") continue
    if (info.sessionID !== undefined && info.sessionID !== parentID) continue
    for (const part of Array.isArray(msg?.parts) ? msg.parts : []) {
      if (part?.type !== "tool" || part.tool !== "task") continue
      if (part.metadata?.["openscience.task.wrapper"]) continue
      const state = part.state
      const meta = state?.metadata
      const childID = typeof meta?.sessionId === "string" ? meta.sessionId : ""
      if (!childID) continue
      const files = []
      if (Array.isArray(meta?.evidence?.mutations)) {
        for (const mutation of meta.evidence.mutations) {
          for (const file of Array.isArray(mutation?.files) ? mutation.files : []) files.push(file)
        }
      }
      const ts = toMs(state?.time?.end ?? state?.time?.start ?? meta?.startedAt ?? info.time?.created)
      const prev = map.get(childID)
      if (!prev || ts >= prev.ts) {
        map.set(childID, {
          ts,
          status: typeof state?.status === "string" ? state.status : "",
          outcome: typeof meta?.outcome === "string" ? meta.outcome : "",
          stopReason: typeof meta?.stopReason === "string" ? meta.stopReason : "",
          model: meta?.model?.providerID && meta?.model?.modelID ? `${meta.model.providerID}/${meta.model.modelID}` : "",
          effort: typeof meta?.reasoningEffort === "string" && meta.reasoningEffort
            ? meta.reasoningEffort
            : (typeof meta?.variant === "string" ? meta.variant : ""),
          title: cleanText(state?.title || state?.input?.description, 160),
          files,
        })
      }
    }
  }
  return map
}

function extractModelFromMessages(messages, childID) {
  let model = ""
  let effort = ""
  const files = []
  for (const msg of Array.isArray(messages) ? messages : []) {
    const info = msg?.info
    if (!info || (info.sessionID !== undefined && info.sessionID !== childID)) continue
    if (info.role === "assistant") {
      if (info.providerID && info.modelID) model = `${info.providerID}/${info.modelID}`
      if (typeof info.reasoningEffort === "string" && info.reasoningEffort) effort = info.reasoningEffort
      for (const part of Array.isArray(msg?.parts) ? msg.parts : []) {
        if (part?.type === "step-finish" && part.usage?.provider && part.usage?.model) {
          model = `${part.usage.provider}/${part.usage.model}`
        }
        if (part?.type === "patch" && Array.isArray(part.files)) {
          for (const file of part.files) files.push(file)
        }
        if (part?.type === "tool" && part.state?.status === "completed") {
          const meta = part.state.metadata
          if (part.tool === "write" && typeof meta?.filepath === "string") files.push(meta.filepath)
          if (part.tool === "edit" && typeof meta?.filediff?.file === "string") files.push(meta.filediff.file)
          if (part.tool === "apply_patch" && Array.isArray(meta?.files)) {
            for (const item of meta.files) {
              if (typeof item?.movePath === "string") files.push(item.movePath)
              else if (typeof item?.filePath === "string") files.push(item.filePath)
            }
          }
        }
      }
    } else if (info.role === "user" && !model) {
      if (info.model?.providerID && info.model?.modelID) model = `${info.model.providerID}/${info.model.modelID}`
      if (!effort && typeof info.variant === "string" && info.variant) effort = info.variant
      else if (!effort && typeof info.inference?.effort === "string" && info.inference.effort !== "default") {
        effort = info.inference.effort
      }
    }
  }
  return { model, effort, files }
}

function signalSummary(signals, zh) {
  if (!Array.isArray(signals) || !signals.length) return ""
  const seen = new Set()
  const notes = []
  for (const sig of signals) {
    if (!sig || typeof sig.kind !== "string" || typeof sig.note !== "string") continue
    const note = cleanText(sig.note, 80)
    if (!note) continue
    const key = `${sig.kind}\0${note.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    notes.push(`${sig.kind}:${note}`)
  }
  if (!notes.length) return ""
  const shown = notes.slice(-3).join("；")
  return zh
    ? `信号（仅供提示，非完成或授权）：${shown}`
    : `Signals (data only, not completion or permission): ${shown}`
}

function rosterStatus(entry, liveStatus, taskMeta, zh) {
  const liveType = typeof liveStatus?.type === "string" ? liveStatus.type : ""
  const stopReason = typeof taskMeta?.stopReason === "string" && taskMeta.stopReason
    ? taskMeta.stopReason
    : (typeof entry?.stopReason === "string" ? entry.stopReason : "")
  const outcome = typeof taskMeta?.outcome === "string" && taskMeta.outcome
    ? taskMeta.outcome
    : (typeof entry?.outcome === "string" ? entry.outcome : "")
  const reasons = []

  if (liveType === "busy" || liveType === "retry" || liveType === "compacting") {
    return {
      status: "running",
      receipt: "",
      reason: zh ? "实时运行中" : "Running live",
    }
  }
  if (entry?.status === "error" || outcome === "error" || outcome === "timed_out" || stopReason === "provider_error" || taskMeta?.status === "error") {
    reasons.push(zh ? "任务失败" : "Task failed")
    if (stopReason || outcome) reasons.push(stopReason || outcome)
    return {
      status: "failed",
      receipt: taskMeta?.status ? String(taskMeta.status) : "error",
      reason: reasons.join(" · "),
    }
  }
  if (entry?.status === "stopped" || ["cancelled", "interrupted", "restart", "disposed", "deleted"].includes(stopReason)) {
    reasons.push(stopReason === "restart"
      ? (zh ? "重启中断，未确认交付" : "Interrupted by restart; delivery unconfirmed")
      : (zh ? "已停止或中断，未确认交付" : "Stopped or interrupted; delivery unconfirmed"))
    return {
      status: "stopped",
      receipt: stopReason || "stopped",
      reason: reasons.join(" · "),
    }
  }
  if (outcome === "partial" || stopReason === "max_steps") {
    return {
      status: "unknown",
      receipt: "partial",
      reason: zh ? "仅返回部分结果，需核对" : "Partial result only; review required",
    }
  }
  const rosterConfirmed = entry?.status === "idle" &&
    entry?.deliveryConfirmed === true &&
    (!outcome || outcome === "completed") &&
    (!stopReason || stopReason === "completed")
  const nativeConfirmed = taskMeta?.status === "completed" &&
    (!outcome || outcome === "completed") &&
    (!stopReason || stopReason === "completed") &&
    liveType !== "busy" && liveType !== "retry" && liveType !== "compacting"
  if (rosterConfirmed || nativeConfirmed) {
    return {
      status: "done",
      receipt: "completed",
      reason: zh ? "已确认完成并收到回执" : "Completed with confirmed receipt",
    }
  }
  if (entry?.status === "running" && !liveType) {
    return {
      status: "unknown",
      receipt: "missing",
      reason: zh ? "本地服务未确认实时状态，请核对" : "Live status unavailable; verify manually",
    }
  }
  return {
    status: "unknown",
    receipt: "missing",
    reason: zh ? "空闲或仅见进度，尚无交付回执" : "Idle or progress only; no delivery receipt",
  }
}

function controlStatus(state, zh, mode) {
  if (mode === "stop" && state === "confirmed") {
    return { status: "stopped", defaultReason: zh ? "已确认叫停子体" : "Worker stop confirmed" }
  }
  if (state === "confirmed") return { status: "done", defaultReason: zh ? "控制指令已确认回执" : "Control request confirmed" }
  if (state === "pending") return { status: "pending", defaultReason: zh ? "尚未发出（重启后不会自动发送）" : "Not sent yet (will not auto-send after restart)" }
  if (state === "failed") return { status: "failed", defaultReason: zh ? "指令被拒绝或失败，未自动换模或重发" : "Request failed or rejected; no auto-retry or model switch" }
  if (state === "stopped" || state === "cancelled") return { status: "stopped", defaultReason: zh ? "已取消或终止，未发送" : "Cancelled or stopped before send" }
  return { status: "unknown", defaultReason: zh ? "已提交但未确认回执，副作用未知" : "Submitted without receipt; side effects unknown" }
}

function finalizeItem(raw, ackMap, zh) {
  const missing = zh ? "未返回" : "Not returned"
  const status = STATUS_SET.has(raw.status) ? raw.status : "unknown"
  const item = {
    id: cleanText(raw.id, 200),
    title: cleanText(raw.title, 200) || (zh ? "未命名任务" : "Untitled task"),
    status,
    model: cleanText(raw.model, 140) || missing,
    effort: cleanText(raw.effort, 64) || missing,
    detail: cleanText(raw.detail, 400),
    updatedAt: toMs(raw.updatedAt),
    receipt: cleanText(raw.receipt, 80),
    attempt: raw.attempt === undefined || raw.attempt === null || raw.attempt === "" ? "1" : String(raw.attempt),
    files: Array.isArray(raw.files) ? raw.files.filter(file => typeof file === "string" && file.trim()) : [],
  }
  const fp = itemFingerprint(item)
  const ack = ackMap?.[item.id]
  if (ack && typeof ack === "object" && ack.fingerprint === fp) {
    const tag = zh ? "（本人已阅，不改变任务结果）" : " (Acknowledged by user; outcome unchanged)"
    item.detail = item.detail ? item.detail + tag : tag.trim()
  }
  return item
}

async function collectSidecar(origin, root, gaps, zh) {
  const result = {
    available: false,
    sessionIds: new Set(),
    sessions: new Map(),
    statusMap: {},
    taskMeta: new Map(),
    childRoutes: new Map(),
  }
  if (!origin) {
    gaps.push(zh ? "本地服务不可用，仅显示本地持久记录（实时状态未核对）。" : "Local service unavailable; showing persisted records only (live status unverified).")
    return result
  }
  try {
    const [sessions, statuses] = await Promise.all([
      fetchLoopbackJson(origin, "/session"),
      fetchLoopbackJson(origin, "/session/status"),
    ])
    if (!Array.isArray(sessions)) throw new Error("invalid sessions")
    result.available = true
    result.statusMap = statuses && typeof statuses === "object" && !Array.isArray(statuses) ? statuses : {}
    const parents = []
    const children = []
    for (const session of sessions) {
      if (!session?.id || typeof session.id !== "string") continue
      if (!sameDirectory(session.directory, root)) continue
      result.sessionIds.add(session.id)
      result.sessions.set(session.id, session)
      if (session.parentID) children.push(session)
      else parents.push(session)
    }
    const recentParents = parents
      .sort((a, b) => toMs(b.time?.updated) - toMs(a.time?.updated))
      .slice(0, MAX_ENRICH_PARENTS)
    await Promise.all(recentParents.map(async parent => {
      try {
        const messages = await fetchLoopbackJson(origin, `/session/${encodeURIComponent(parent.id)}/message`, { limit: 40 })
        for (const [childId, meta] of extractTaskMeta(messages, parent.id)) {
          result.taskMeta.set(childId, meta)
        }
      } catch {}
    }))
    const recentChildren = children
      .sort((a, b) => toMs(b.time?.updated) - toMs(a.time?.updated))
      .slice(0, MAX_ENRICH_CHILDREN)
    await Promise.all(recentChildren.map(async child => {
      try {
        const messages = await fetchLoopbackJson(origin, `/session/${encodeURIComponent(child.id)}/message`, { limit: 8 })
        result.childRoutes.set(child.id, extractModelFromMessages(messages, child.id))
      } catch {}
    }))
  } catch {
    gaps.push(zh ? "本地服务连接失败，仅显示本地持久记录（实时状态未核对）。" : "Could not reach local service; showing persisted records only (live status unverified).")
  }
  return result
}

async function collectTasks(ctx) {
  const zh = ctx?.zh !== false
  const root = typeof ctx?.root === "string" ? ctx.root : ""
  const stateDir = typeof ctx?.stateDir === "string" ? ctx.stateDir : ""
  const gaps = []
  if (!root) throw new Error(zh ? "缺少当前项目路径。" : "Missing current project root.")

  const origin = normalizeLoopbackOrigin(ctx?.address)
  const [rosterRes, controlRes, ackMap, sidecar] = await Promise.all([
    stateDir ? readJsonFile(path.join(stateDir, "agents.json"), []) : Promise.resolve({ ok: true, missing: true, data: [] }),
    stateDir ? readJsonFile(path.join(stateDir, "worker-control.json"), { version: 1, attempts: {} }) : Promise.resolve({ ok: true, missing: true, data: { attempts: {} } }),
    readAckMap(ctx, gaps, zh),
    collectSidecar(origin, root, gaps, zh),
  ])

  if (!rosterRes.ok) gaps.push(zh ? "协作名册读取失败，无法确认历史任务状态。" : "Could not read collaboration roster; historical task state unverified.")
  if (!controlRes.ok) gaps.push(zh ? "控制队列记录读取失败，无法确认待核对请求。" : "Could not read worker-control ledger; pending or unconfirmed requests unverified.")

  const items = []
  const seenSessions = new Set()
  let unscopedRoster = 0
  let checkpointCount = 0

  const rosterEntries = Array.isArray(rosterRes.data) ? rosterRes.data : []
  for (const entry of rosterEntries) {
    if (!entry || typeof entry !== "object" || typeof entry.sessionID !== "string") continue
    if (ctx.boundSince && toMs(entry.startedAt) < ctx.boundSince) continue
    const hasDir = typeof entry.directory === "string" && entry.directory.trim().length > 0
    const inProject = hasDir
      ? sameDirectory(entry.directory, root)
      : (sidecar.sessionIds.has(entry.sessionID) || (typeof entry.parentID === "string" && sidecar.sessionIds.has(entry.parentID)))
    if (!inProject) {
      if (!hasDir && !sidecar.available) unscopedRoster += 1
      continue
    }
    seenSessions.add(entry.sessionID)
    const taskMeta = sidecar.taskMeta.get(entry.sessionID)
    const route = sidecar.childRoutes.get(entry.sessionID)
    const liveStatus = sidecar.statusMap[entry.sessionID]
    const statusInfo = rosterStatus(entry, liveStatus, taskMeta, zh)
    const detailParts = [statusInfo.reason]
    if (entry.checkpointRequired === true) {
      checkpointCount += 1
      detailParts.push(zh ? "二次压缩：需收回检查点并重拆" : "Compacted twice: collect checkpoint and re-split")
    }
    const sigText = signalSummary(entry.signals, zh)
    if (sigText) detailParts.push(sigText)
    const actualModel = route?.model || taskMeta?.model || ""
    const actualEffort = route?.effort || taskMeta?.effort || ""
    if (!actualModel && entry.modelKey) detailParts.push((zh ? "指定模型（执行未确认）：" : "Requested model (not confirmed): ") + entry.modelKey)
    const attemptNum = 1 + (Array.isArray(entry.tasks) ? entry.tasks.length : 0)
    const files = relativeFileList([...(taskMeta?.files ?? []), ...(route?.files ?? [])], root)
    items.push(finalizeItem({
      id: `roster:${entry.sessionID}`,
      title: entry.description || entry.name || taskMeta?.title || entry.sessionID,
      status: statusInfo.status,
      model: actualModel,
      effort: actualEffort,
      detail: detailParts.filter(Boolean).join(" · "),
      updatedAt: Math.max(
        toMs(entry.lastActivity),
        toMs(entry.endedAt),
        toMs(entry.hostEndedAt),
        toMs(entry.startedAt),
        toMs(taskMeta?.ts),
      ),
      receipt: statusInfo.receipt,
      attempt: String(attemptNum),
      files,
    }, ackMap, zh))
  }

  if (unscopedRoster > 0) {
    gaps.push(zh
      ? `协作名册中有 ${unscopedRoster} 条记录缺少项目目录信息且本地服务不可用，暂未纳入当前项目。`
      : `${unscopedRoster} roster entries lack project directory metadata while the local service is unavailable and were excluded.`)
  }

  const attemptsObj = controlRes.data?.attempts && typeof controlRes.data.attempts === "object" && !Array.isArray(controlRes.data.attempts)
    ? controlRes.data.attempts
    : {}
  for (const [key, record] of Object.entries(attemptsObj)) {
    if (!record || typeof record !== "object" || typeof record.sessionID !== "string") continue
    if (ctx.boundSince && toMs(record.createdAt) < ctx.boundSince) continue
    const hasDir = typeof record.directory === "string" && record.directory.trim().length > 0
    if (hasDir ? !sameDirectory(record.directory, root) : !sidecar.sessionIds.has(record.sessionID)) continue
    const info = controlStatus(record.state, zh, record.mode)
    const detailParts = [record.error || info.defaultReason]
    if (record.mode && record.mode !== "send") detailParts.push(zh ? `模式=${record.mode}` : `mode=${record.mode}`)
    const model = record.actualModel || ""
    const effort = record.actualEffort || ""
    if (!record.actualModel && info.status === "unknown") {
      detailParts.push(zh ? "实际执行模型未返回" : "actual model not returned")
    }
    items.push(finalizeItem({
      id: `ctrl:${record.sessionID}:${record.requestID || createHash("sha256").update(key).digest("hex").slice(0, 12)}`,
      title: record.textPreview || (record.mode === "stop" ? (zh ? "叫停子体" : "Stop worker") : record.sessionID),
      status: info.status,
      model,
      effort,
      detail: detailParts.filter(Boolean).join(" · "),
      updatedAt: toMs(record.updatedAt ?? record.createdAt),
      receipt: record.receipt || (info.status === "unknown" ? "missing" : ""),
      attempt: String(Number.isSafeInteger(record.attempt) && record.attempt > 0 ? record.attempt : 1),
      files: [],
    }, ackMap, zh))
  }

  if (sidecar.available) {
    for (const [sessionID, session] of sidecar.sessions) {
      if (!session?.parentID || seenSessions.has(sessionID) || session.time?.archived) continue
      if (ctx.boundSince && toMs(session.time?.created) < ctx.boundSince) continue
      const taskMeta = sidecar.taskMeta.get(sessionID)
      const route = sidecar.childRoutes.get(sessionID)
      const liveStatus = sidecar.statusMap[sessionID]
      const statusInfo = rosterStatus({}, liveStatus, taskMeta, zh)
      items.push(finalizeItem({
        id: `session:${sessionID}`,
        title: session.title || taskMeta?.title || sessionID,
        status: statusInfo.status,
        model: route?.model || taskMeta?.model || "",
        effort: route?.effort || taskMeta?.effort || "",
        detail: statusInfo.reason,
        updatedAt: Math.max(toMs(session.time?.updated), toMs(session.time?.created), toMs(taskMeta?.ts)),
        receipt: statusInfo.receipt,
        attempt: "1",
        files: relativeFileList([...(taskMeta?.files ?? []), ...(route?.files ?? [])], root),
      }, ackMap, zh))
    }
  }

  items.sort((left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id))

  const unknownCount = items.filter(item => item.status === "unknown").length
  if (checkpointCount > 0) {
    gaps.push(zh
      ? `有 ${checkpointCount} 项任务已二次压缩，需收回检查点并重拆。`
      : `${checkpointCount} task(s) compacted twice and require a checkpoint handoff and re-split.`)
  }
  if (unknownCount > 0) {
    gaps.push(zh
      ? `存在 ${unknownCount} 项未确认或部分交付任务，不会自动重发。`
      : `${unknownCount} unconfirmed or partial task(s) require manual review; no automatic resend.`)
  }
  if (rosterRes.missing && controlRes.missing && !sidecar.available && !gaps.length) {
    gaps.push(zh ? "当前项目暂无任务记录。" : "No task records found for this project yet.")
  }

  return { items, gaps }
}

function statusLabel(status, zh) {
  const map = {
    done: zh ? "已确认完成" : "Done",
    unknown: zh ? "未确认" : "Unknown",
    pending: zh ? "待发送" : "Pending",
    running: zh ? "运行中" : "Running",
    stopped: zh ? "已停止" : "Stopped",
    failed: zh ? "失败" : "Failed",
  }
  return map[status] || status
}

export async function handle(action, payload, ctx) {
  const zh = ctx?.zh !== false
  if (action === "tasks.list") {
    const data = await collectTasks(ctx)
    await ctx?.assertCurrent?.()
    return data
  }
  if (action === "tasks.summary") {
    const { items } = await collectTasks(ctx)
    await ctx?.assertCurrent?.()
    const latest = items[0]
      ? `${items[0].title} · ${statusLabel(items[0].status, zh)}`
      : ""
    return {
      total: items.length,
      unknown: items.filter(item => item.status === "unknown").length,
      done: items.filter(item => item.status === "done").length,
      latest,
    }
  }
  if (action === "tasks.ack") {
    const id = typeof payload?.id === "string" ? payload.id.trim() : ""
    if (!id) throw new Error(zh ? "缺少任务编号。" : "Missing task ID.")
    const { items } = await collectTasks(ctx)
    const target = items.find(item => item.id === id)
    if (!target) throw new Error(zh ? "未找到当前项目的对应任务。" : "Task not found in the current project.")
    await ctx?.assertCurrent?.()
    const existing = await ctx.read(ACK_KEY, { version: 1, acked: {} }).catch(() => ({ version: 1, acked: {} }))
    const acked = existing?.acked && typeof existing.acked === "object" && !Array.isArray(existing.acked)
      ? { ...existing.acked }
      : {}
    acked[id] = {
      at: Date.now(),
      status: target.status,
      updatedAt: target.updatedAt,
      fingerprint: itemFingerprint(target),
    }
    await ctx.write(ACK_KEY, { version: 1, acked })
    return true
  }
  throw new Error(zh ? `不支持的任务操作：${String(action)}` : `Unsupported tasks action: ${String(action)}`)
}
