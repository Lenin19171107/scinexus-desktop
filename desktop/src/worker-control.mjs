import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { policy, projectPolicy } from "./coop/policy.mjs"
import { matchesWorkerRoute } from "./worker-inspect.mjs"

const actions = new Set(["send", "queue", "interrupt", "stop"])
const MAX_ATTEMPTS = 512
const MAX_PREVIEW_CHARS = 160
const BIDI_CHARS = /[\u202a-\u202e\u2066-\u2069]/g
const CONTROL_CHARS = /[\x00-\x1f\x7f]/g
const busy = status => status && status.type !== "idle"
const validID = value => typeof value === "string" && /^ses_[\w-]{1,100}$/.test(value)
const hashText = text => createHash("sha256").update(String(text ?? "")).digest("hex")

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

function cleanPreview(value) {
  if (typeof value !== "string") return ""
  const firstLine = value.replace(BIDI_CHARS, "").replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim()
  return firstLine.length > MAX_PREVIEW_CHARS ? firstLine.slice(0, MAX_PREVIEW_CHARS) + "…" : firstLine
}

function loadPersisted(storeFile, translate) {
  const attempts = new Map()
  if (!storeFile || !existsSync(storeFile)) return { attempts, dirty: false }
  let raw
  try {
    raw = JSON.parse(readFileSync(storeFile, "utf8").replace(/^\uFEFF/, ""))
  } catch {
    try {
      renameSync(storeFile, `${storeFile}.corrupt-${Date.now()}`)
    } catch {}
    console.warn("Could not read worker-control ledger; starting fresh without auto-replay.")
    return { attempts, dirty: false }
  }
  const map = raw?.attempts && typeof raw.attempts === "object" && !Array.isArray(raw.attempts) ? raw.attempts : {}
  let dirty = false
  const now = Date.now()
  for (const [key, entry] of Object.entries(map)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue
    if (!validID(entry.parentID) || !validID(entry.sessionID) || typeof entry.requestID !== "string") continue
    const record = {
      key,
      requestID: entry.requestID,
      parentID: entry.parentID,
      sessionID: entry.sessionID,
      directory: typeof entry.directory === "string" ? entry.directory : "",
      projectID: typeof entry.projectID === "string" ? entry.projectID : "",
      mode: actions.has(entry.mode) ? entry.mode : "send",
      textHash: typeof entry.textHash === "string" ? entry.textHash : "",
      textPreview: cleanPreview(entry.textPreview),
      modelKey: typeof entry.modelKey === "string" ? entry.modelKey : "",
      effort: typeof entry.effort === "string" ? entry.effort : "",
      type: typeof entry.type === "string" ? entry.type : "",
      actualModel: typeof entry.actualModel === "string" ? entry.actualModel : "",
      actualEffort: typeof entry.actualEffort === "string" ? entry.actualEffort : "",
      state: typeof entry.state === "string" ? entry.state : "unconfirmed",
      receipt: typeof entry.receipt === "string" ? entry.receipt : "",
      attempt: Number.isSafeInteger(entry.attempt) && entry.attempt > 0 ? entry.attempt : 1,
      error: typeof entry.error === "string" ? entry.error : "",
      createdAt: Number.isFinite(entry.createdAt) ? entry.createdAt : now,
      updatedAt: Number.isFinite(entry.updatedAt) ? entry.updatedAt : now,
    }
    if (record.state === "submitted") {
      record.state = "unconfirmed"
      record.receipt = record.receipt || "missing"
      record.error = record.error || translate(
        "重启前已提交但未收到回执，副作用未知；请人工核对，不会自动重发。",
        "Submitted before restart without a receipt; side effects are unknown. Verify manually; no automatic resend.",
      )
      record.updatedAt = now
      dirty = true
    }
    attempts.set(key, record)
  }
  return { attempts, dirty }
}

function pruneAttempts(attempts) {
  if (attempts.size <= MAX_ATTEMPTS) return
  const entries = [...attempts.entries()].sort((left, right) => {
    const leftKeep = left[1].state === "unconfirmed" || left[1].state === "submitted" || left[1].state === "pending" ? 1 : 0
    const rightKeep = right[1].state === "unconfirmed" || right[1].state === "submitted" || right[1].state === "pending" ? 1 : 0
    if (leftKeep !== rightKeep) return leftKeep - rightKeep
    return (left[1].updatedAt ?? 0) - (right[1].updatedAt ?? 0)
  })
  let removeCount = attempts.size - MAX_ATTEMPTS
  for (const [key] of entries) {
    if (removeCount <= 0) break
    attempts.delete(key)
    removeCount -= 1
  }
}

export function workerControl({paths, preferences, agents, translate, changed, notify, storePath}) {
  const storeFile = typeof storePath === "string" && storePath
    ? storePath
    : (typeof paths?.stateDir === "string" && paths.stateDir ? path.join(paths.stateDir, "worker-control.json") : "")
  const loaded = loadPersisted(storeFile, translate)
  const attempts = loaded.attempts
  const pending = new Map()
  const active = new Set()
  const requests = new Map()
  const errors = new Map()
  const locks = new Map()
  let closed = false
  let timer

  function flush() {
    if (!storeFile) return
    pruneAttempts(attempts)
    try {
      mkdirSync(path.dirname(storeFile), { recursive: true })
      const temp = `${storeFile}.${process.pid}.${Date.now()}.tmp`
      writeFileSync(temp, JSON.stringify({
        version: 1,
        attempts: Object.fromEntries(attempts),
      }, null, 2) + "\n", { mode: 0o600 })
      renameSync(temp, storeFile)
    } catch {
      console.warn("Could not save the worker-control ledger.")
    }
  }

  if (loaded.dirty) flush()

  function nextAttemptNumber(sessionID) {
    let max = 0
    for (const record of attempts.values()) {
      if (record.sessionID === sessionID && record.attempt > max) max = record.attempt
    }
    return max + 1
  }

  function updateAttempt(key, patch) {
    const record = attempts.get(key)
    if (!record) return undefined
    Object.assign(record, patch, { updatedAt: Date.now() })
    flush()
    return record
  }

  function replayResult(record, mode, textHash) {
    if (record.mode !== mode || (mode !== "stop" && record.textHash && textHash && record.textHash !== textHash)) {
      return {
        ok: false,
        code: "conflict",
        message: translate("同一请求标识已用于不同指令。", "This request ID was already used for a different instruction."),
      }
    }
    if (record.state === "confirmed") return { ok: true, queued: false, recovered: true }
    if (record.state === "pending") {
      return {
        ok: true,
        queued: pending.get(record.sessionID)?.some(job => job.key === record.key) ?? false,
        recovered: true,
        state: "pending",
      }
    }
    if (record.state === "submitted" || record.state === "unconfirmed") {
      return {
        ok: false,
        code: "delivery",
        recovered: true,
        state: "unconfirmed",
        message: record.error || translate(
          "该请求已提交但未确认收到回执，不会自动重发。",
          "This request was submitted without a confirmed receipt and will not be resent automatically.",
        ),
      }
    }
    return {
      ok: false,
      code: record.state === "cancelled" || record.state === "stopped" ? "stopped" : "delivery",
      recovered: true,
      state: record.state,
      message: record.error || translate("该请求已终止，不会自动重发。", "This request ended and will not be resent automatically."),
    }
  }

  function latestUnconfirmedMessage(sessionID, parentID, directory) {
    let latest
    for (const record of attempts.values()) {
      if (record.sessionID !== sessionID) continue
      if (parentID && record.parentID !== parentID) continue
      if (directory && record.directory && !sameDirectory(record.directory, directory)) continue
      if (record.state !== "unconfirmed" && record.state !== "submitted") continue
      if (!latest || record.updatedAt >= latest.updatedAt) latest = record
    }
    return latest?.error || ""
  }

  function serial(id, operation) {
    const run = (locks.get(id) ?? Promise.resolve()).then(operation, operation)
    locks.set(id, run)
    const done = () => { if (locks.get(id) === run) locks.delete(id) }
    run.then(done, done)
    return run
  }

  function authorize(parent, id) {
    const settings = projectPolicy(preferences(), {directory: parent.directory})
    if (!settings?.enabled) throw new Error("disabled")
    const list = agents().filter(item => item.parentID === parent.id)
    const item = list.find(entry => entry.sessionID === id)
    if (!item?.type || !item.role || !item.model || !item.provider) throw new Error("unmanaged")
    const rules = policy(settings, paths, translate)
    const label = item.role + (item.backup ? " · backup" : "")
    rules.select(label + " | " + item.name, item)
    const tasks = list.reduce((total, row) => total + 1 + (row.tasks?.length ?? 0), 0)
    if (rules.maxTasks && tasks >= rules.maxTasks) throw new Error("limit")
    return {item, list, rules}
  }

  async function inspect(request, parentID, id) {
    const [parent, child, states, project] = await Promise.all([
      request("/session/" + parentID), request("/session/" + id), request("/session/status"),
      request("/project/current"),
    ])
    if (parent?.id !== parentID || parent.parentID || child?.id !== id || child.parentID !== parentID ||
        !project?.id || project.id !== parent.projectID || parent.projectID !== child.projectID ||
        !parent.directory || !sameDirectory(parent.directory, child.directory) ||
        parent.time?.archived || child.time?.archived || !states || Array.isArray(states)) throw new Error("ownership")
    return {parent, states, projectID: project.id}
  }

  function schedule() {
    if (closed || timer || !pending.size) return
    timer = setTimeout(() => {
      timer = undefined
      for (const [id, queue] of pending) {
        if (queue[0] && !active.has(queue[0].parentID) && !locks.has(id)) void serial(id, () => deliver(queue[0]))
      }
      schedule()
    }, 1500)
    timer.unref?.()
  }

  async function deliver(job) {
    if (!job || closed || pending.get(job.id)?.[0] !== job) return
    const {request, parentID, id, text} = job
    if (active.has(parentID)) return schedule()
    active.add(parentID)
    let submitted = false
    try {
      const {parent, states, projectID} = await inspect(request, parentID, id)
      if (projectID !== job.projectID || !sameDirectory(parent.directory, job.directory)) throw new Error("ownership")
      const {item, list, rules} = authorize(parent, id)
      if (item.modelKey !== job.modelKey || item.effort !== job.effort || item.type !== job.type) throw new Error("changed")
      if (busy(states[id]) || busy(states[parentID]) || item.status === "running" ||
          (rules.maxParallel && list.filter(row => row.status === "running").length >= rules.maxParallel)) return
      const [tools, recent, messages] = await Promise.all([
        request("/experimental/tool/ids"), request("/session/" + parentID + "/message?limit=40"),
        request("/session/" + id + "/message?limit=8"),
      ])
      if (!tools.includes("agents_roster")) throw new Error("disabled")
      if (!matchesWorkerRoute(messages, item)) throw new Error("changed")
      const latest = recent.findLast(row => row.info.role === "user" && row.info.model)?.info
      if (!latest || closed || pending.get(id)?.[0] !== job) throw new Error("changed")
      submitted = true
      updateAttempt(job.key, { state: "submitted", receipt: "" })
      const {agent, model, effort, variant, delegation, delegationSettings, context} = latest
      const reply = await request("/session/" + parentID + "/message", "POST", {
        agent, model, effort, variant, delegation, delegationSettings, context,
        parts: [{type: "text", text: "【OSE→" + id + "】\n" + text}],
      })
      const receipt = reply?.parts?.find(part => part.tool === "task" && part.state?.metadata?.sessionId === id)
      const meta = receipt?.state?.metadata
      const actualModel = meta?.model?.providerID && meta?.model?.modelID
        ? meta.model.providerID + "/" + meta.model.modelID
        : ""
      const actualEffort = typeof meta?.reasoningEffort === "string" && meta.reasoningEffort
        ? meta.reasoningEffort
        : (typeof meta?.variant === "string" ? meta.variant : "")
      if (!receipt || receipt.state.status !== "completed") {
        updateAttempt(job.key, {
          state: "unconfirmed",
          receipt: receipt?.state?.status ? String(receipt.state.status) : "missing",
          actualModel,
          actualEffort,
        })
        throw new Error("receipt")
      }
      updateAttempt(job.key, {
        state: "confirmed",
        receipt: "completed",
        actualModel,
        actualEffort,
        error: "",
      })
      errors.delete(id)
      pending.get(id)?.shift()
    } catch (error) {
      const queuedList = pending.get(id) ?? []
      const rest = queuedList.filter(entry => entry !== job)
      const skipped = rest.length
      const reason = error.message === "limit"
        ? translate("已达任务上限，请检查协作设置。", "Task limit reached. Check collaboration settings.")
        : translate("未确认子体收到指令。请先检查主体记录、模型和协作设置，再决定是否重发。",
          "Delivery unconfirmed. Check the lead history, model and policy before resending.")
      const message = skipped > 0 ? reason + translate(" 另有 " + skipped + " 条排队指令未发送。",
        " " + skipped + " additional queued instructions were not sent.") : reason
      if (submitted) {
        updateAttempt(job.key, { state: "unconfirmed", receipt: attempts.get(job.key)?.receipt || "missing", error: reason })
      } else {
        updateAttempt(job.key, {
          state: error.message === "limit" || error.message === "disabled" || error.message === "changed" || error.message === "ownership" || error.message === "unmanaged"
            ? "failed"
            : "unconfirmed",
          receipt: "",
          error: reason,
        })
      }
      for (const extra of rest) {
        updateAttempt(extra.key, {
          state: "stopped",
          receipt: "",
          error: translate("前序指令未确认，此排队项未发送。", "Previous instruction was unconfirmed; this queued item was not sent."),
        })
      }
      errors.set(id, message)
      pending.delete(id)
      if (!closed) notify(message)
    } finally {
      active.delete(parentID)
      if (!pending.get(id)?.length) pending.delete(id)
      if (errors.has(id) || !pending.get(id)?.includes(job)) changed()
      schedule()
    }
  }

  async function submit(request, parentID, id, action) {
    const {mode, text, requestID} = action ?? {}
    if (!validID(parentID) || !validID(id) || parentID === id || !actions.has(mode) ||
        typeof requestID !== "string" || !/^[\w-]{8,80}$/.test(requestID) ||
        (mode !== "stop" && (typeof text !== "string" || !text.trim() || text.length > 12000 || text.includes("\0")))) {
      return {ok: false, code: "invalid"}
    }
    const key = [parentID, id, requestID].join("/")
    const textHash = mode === "stop" ? "" : hashText(text.trim())
    if (attempts.has(key)) return replayResult(attempts.get(key), mode, textHash)
    if (requests.has(key)) {
      const inflight = requests.get(key)
      if (inflight.mode !== mode || (mode !== "stop" && inflight.textHash !== textHash)) {
        return {
          ok: false,
          code: "conflict",
          message: translate("同一请求标识已用于不同指令。", "This request ID was already used for a different instruction."),
        }
      }
      return inflight.promise
    }
    const result = serial(id, async () => {
      if (attempts.has(key)) return replayResult(attempts.get(key), mode, textHash)
      const {parent, states, projectID} = await inspect(request, parentID, id)
      if (mode === "stop") {
        if (!agents().some(item => item.parentID === parentID && item.sessionID === id && item.type && item.role)) {
          throw new Error("unmanaged")
        }
        const dropped = pending.get(id) ?? []
        for (const extra of dropped) {
          updateAttempt(extra.key, {
            state: "cancelled",
            receipt: "",
            error: translate("用户已叫停子体，此排队项未发送。", "Worker stopped by user; this queued item was not sent."),
          })
        }
        pending.delete(id)
        errors.delete(id)
        if (busy(states[id]) && await request("/session/" + id + "/abort", "POST") !== true) throw new Error("abort")
        const now = Date.now()
        attempts.set(key, {
          key, requestID, parentID, sessionID: id, directory: parent.directory, projectID,
          mode, textHash: "", textPreview: translate("叫停子体", "Stop worker"),
          modelKey: "", effort: "", type: "", actualModel: "", actualEffort: "",
          state: "confirmed", receipt: "aborted", attempt: nextAttemptNumber(id), error: "",
          createdAt: now, updatedAt: now,
        })
        flush()
        changed()
        return {ok: true}
      }
      const {item} = authorize(parent, id)
      if (mode === "send" && (busy(states[id]) || item.status === "running")) return {ok: false, code: "busy"}
      if (mode === "interrupt" && busy(states[id])) {
        if (!matchesWorkerRoute(await request("/session/" + id + "/message?limit=8"), item)) throw new Error("changed")
        if (await request("/session/" + id + "/abort", "POST") !== true) throw new Error("abort")
      }
      const now = Date.now()
      const job = {
        key, request, parentID, id, directory: parent.directory, projectID,
        text: text.trim(), modelKey: item.modelKey, effort: item.effort, type: item.type,
      }
      attempts.set(key, {
        key, requestID, parentID, sessionID: id, directory: parent.directory, projectID,
        mode, textHash, textPreview: cleanPreview(job.text),
        modelKey: item.modelKey, effort: item.effort, type: item.type,
        actualModel: "", actualEffort: "",
        state: "pending", receipt: "", attempt: nextAttemptNumber(id), error: "",
        createdAt: now, updatedAt: now,
      })
      flush()
      const queue = pending.get(id) ?? []
      if (mode === "interrupt") queue.unshift(job)
      else queue.push(job)
      errors.delete(id)
      pending.set(id, queue)
      changed()
      if (queue.length === 1 && mode !== "interrupt") await deliver(job)
      else schedule()
      if (errors.has(id)) return {ok: false, code: "delivery", message: errors.get(id)}
      return {ok: true, queued: queue.includes(job)}
    }).catch(error => ({
      ok: false, code: "unavailable",
      message: error.message === "limit"
        ? translate("已达任务上限，请检查协作设置。", "Task limit reached. Check collaboration settings.")
        : translate("请核对协作是否启用，以及原角色、模型和档位是否仍可用。", "Check collaboration, role, model and effort settings."),
    }))
    requests.set(key, { mode, textHash, promise: result })
    if (requests.size > 512) requests.delete(requests.keys().next().value)
    return result
  }
  return {
    submit,
    hasPending: () => pending.size > 0 || active.size > 0,
    decorate(worker) {
      worker.queueCount = pending.get(worker.sessionID)?.length ?? 0
      if (errors.has(worker.sessionID)) worker.reason = errors.get(worker.sessionID)
      else if (!worker.reason) {
        const recovered = latestUnconfirmedMessage(worker.sessionID, worker.parentID, worker.directory)
        if (recovered) worker.reason = recovered
      }
    },
    dispose() {
      closed = true
      clearTimeout(timer)
      pending.clear()
      requests.clear()
    },
  }
}
