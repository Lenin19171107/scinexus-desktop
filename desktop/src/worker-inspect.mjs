const MAX_SNAPSHOT_ENRICH = 20
const SNAPSHOT_CONCURRENCY = 4
const PARENT_MESSAGE_LIMIT = 40
const SNAPSHOT_CHILD_MESSAGE_LIMIT = 8
const DETAIL_MESSAGE_LIMIT = 40
const MAX_MESSAGES = 30
const MAX_MESSAGE_CHARS = 2000
const MAX_ACTIVITY = 40
const MAX_ACTIVITY_CHARS = 160
const MAX_FILES = 60
const MAX_FILE_CHARS = 260
const MAX_RESULT_CHARS = 4000

const INTERNAL_MARKER = /^(?:【OSE [a-f0-9]{64}】|【OSE→[^\s】]+】\r?\n?)+/
const BIDI_CHARS = /[\u202a-\u202e\u2066-\u2069]/g
const CONTROL_INLINE = /[\x00-\x1f\x7f]/g
const CONTROL_MULTILINE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0
}

function finiteMs(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined
}

function validSessionID(value) {
  if (typeof value !== "string") return false
  if (value !== value.trim() || value.length === 0 || value.length > 200) return false
  if (value === "new" || value === "." || value === "..") return false
  return !/[\\/\x00-\x1f\x7f?#]/.test(value)
}

function normalizeDirectory(value) {
  if (!nonEmpty(value)) return ""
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

function isArchived(session) {
  return Boolean(session?.time?.archived)
}

function cleanLabel(value, limit = 160) {
  if (typeof value !== "string") return ""
  const text = value
    .replace(INTERNAL_MARKER, "")
    .replace(BIDI_CHARS, "")
    .replace(CONTROL_INLINE, " ")
    .replace(/\s+/g, " ")
    .trim()
  return text.length > limit ? text.slice(0, limit) + "…" : text
}

function cleanBlock(value, limit) {
  if (typeof value !== "string") return ""
  const text = value
    .replace(INTERNAL_MARKER, "")
    .replace(BIDI_CHARS, "")
    .replace(CONTROL_MULTILINE, "")
    .trim()
  return text.length > limit ? text.slice(0, limit) + "…" : text
}

function isNotFoundError(error) {
  if (!error) return false
  const status = error.status ?? error.statusCode
  if (status === 404) return true
  const message = typeof error.message === "string" ? error.message : String(error)
  return /\b404\b|not found/i.test(message)
}

function snapshotFailure(code) {
  return { ok: false, code, workers: [] }
}

function detailFailure(code) {
  return { ok: false, code, messages: [], files: [], activity: [], result: "" }
}

async function safeRequest(request, target) {
  try {
    return { ok: true, data: await request(target) }
  } catch (error) {
    return { ok: false, error }
  }
}

function indexAgents(agents, parent) {
  const map = new Map()
  if (!Array.isArray(agents)) return map
  for (const entry of agents) {
    if (!isObject(entry) || !validSessionID(entry.sessionID)) continue
    if (entry.parentID !== parent.id) continue
    if (entry.projectID !== undefined && entry.projectID !== parent.projectID) continue
    if (entry.directory !== undefined && !sameDirectory(entry.directory, parent.directory)) continue
    if (!nonEmpty(entry.role) || !nonEmpty(entry.provider) || !nonEmpty(entry.model)) continue
    const existing = map.get(entry.sessionID)
    const entryTime = finiteMs(entry.lastActivity) ?? 0
    const existingTime = finiteMs(existing?.lastActivity) ?? 0
    if (!existing || entryTime >= existingTime) map.set(entry.sessionID, entry)
  }
  return map
}

function sortMessages(messages) {
  if (!Array.isArray(messages)) return []
  const items = messages.filter(item => isObject(item) && isObject(item.info))
  const allTimed = items.every(item => finiteMs(item.info.time?.created) !== undefined)
  if (!allTimed) return items
  return [...items].sort((left, right) => left.info.time.created - right.info.time.created)
}

function extractTaskMap(parentMessages, parentID) {
  const latest = new Map()
  for (const message of sortMessages(parentMessages)) {
    const info = message.info
    if (info.role !== "assistant") continue
    if (info.sessionID !== undefined && info.sessionID !== parentID) continue
    const parts = Array.isArray(message.parts) ? message.parts : []
    for (const part of parts) {
      if (!isObject(part) || part.type !== "tool" || part.tool !== "task") continue
      if (part.sessionID !== undefined && part.sessionID !== parentID) continue
      if (part.metadata?.["openscience.task.wrapper"]) continue
      const state = isObject(part.state) ? part.state : undefined
      const meta = isObject(state?.metadata) ? state.metadata : undefined
      const childID = meta?.sessionId
      if (!nonEmpty(childID)) continue
      const time = finiteMs(state?.time?.start) ?? finiteMs(meta?.startedAt) ?? finiteMs(info.time?.created) ?? 0
      const partID = typeof part.id === "string" ? part.id : ""
      const prior = latest.get(childID)
      if (!prior || time > prior.time || (time === prior.time && partID > prior.partID)) {
        latest.set(childID, { part, state, meta, time, partID })
      }
    }
  }
  return latest
}

function extractBudgetWorkers(snapshot) {
  const map = new Map()
  if (!isObject(snapshot) || !isObject(snapshot.workers)) return map
  for (const [key, worker] of Object.entries(snapshot.workers)) {
    if (!isObject(worker) || worker.deleted) continue
    const id = nonEmpty(worker.sessionID) ? worker.sessionID : key
    if (nonEmpty(id)) map.set(id, worker)
  }
  return map
}

function summarizeChildMessages(messages, childID) {
  const ordered = sortMessages(messages)
  let latestUser
  let latestAssistant
  let latestSummaryAssistant
  let latestStepUsage
  let latestAnyAssistant

  for (const message of ordered) {
    const info = message.info
    if (info.sessionID !== undefined && info.sessionID !== childID) continue
    if (info.role === "user") {
      latestUser = message
      continue
    }
    if (info.role !== "assistant") continue
    latestAnyAssistant = message
    if (info.summary === true) {
      latestSummaryAssistant = message
      continue
    }
    latestAssistant = message
    const parts = Array.isArray(message.parts) ? message.parts : []
    let stepUsage
    for (const part of parts) {
      if (!isObject(part) || part.type !== "step-finish") continue
      const usage = isObject(part.usage) ? part.usage : undefined
      if (nonEmpty(usage?.provider) && nonEmpty(usage?.model)) {
        stepUsage = { provider: usage.provider.trim(), model: usage.model.trim() }
      }
    }
    latestStepUsage = stepUsage
  }

  const effectiveAssistant = latestAssistant ?? latestSummaryAssistant
  const reply = latestAnyAssistant && (
    !latestUser ||
    !nonEmpty(latestAnyAssistant.info.parentID) ||
    latestAnyAssistant.info.parentID === latestUser.info.id
  )
    ? latestAnyAssistant
    : undefined
  const assistantMatchesUser = Boolean(
    effectiveAssistant && (
      !latestUser ||
      !nonEmpty(effectiveAssistant.info.parentID) ||
      effectiveAssistant.info.parentID === latestUser.info.id
    ),
  )

  return {
    ordered,
    latestUser,
    latestAssistant: effectiveAssistant,
    assistantMatchesUser,
    latestStepUsage,
    reply,
  }
}

function resolveModelInfo({ childSummary, taskMeta, budgetWorker, agent }) {
  const assistantInfo = childSummary?.latestAssistant?.info
  const userInfo = childSummary?.latestUser?.info
  const fromStep = childSummary?.latestStepUsage
  const fromAssistant = nonEmpty(assistantInfo?.providerID) && nonEmpty(assistantInfo?.modelID)
    ? { provider: assistantInfo.providerID.trim(), model: assistantInfo.modelID.trim() }
    : undefined
  const fromUser = nonEmpty(userInfo?.model?.providerID) && nonEmpty(userInfo?.model?.modelID)
    ? { provider: userInfo.model.providerID.trim(), model: userInfo.model.modelID.trim() }
    : undefined
  const sharedCandidates = [
    nonEmpty(taskMeta?.model?.providerID) && nonEmpty(taskMeta?.model?.modelID)
      ? { provider: taskMeta.model.providerID.trim(), model: taskMeta.model.modelID.trim() }
      : undefined,
    nonEmpty(budgetWorker?.model?.providerID) && nonEmpty(budgetWorker?.model?.modelID)
      ? { provider: budgetWorker.model.providerID.trim(), model: budgetWorker.model.modelID.trim() }
      : undefined,
  ]
  const modelCandidates = childSummary?.assistantMatchesUser
    ? [fromStep, fromAssistant, fromUser, ...sharedCandidates]
    : [fromUser, ...sharedCandidates, fromStep, fromAssistant]
  const nonAgentModel = modelCandidates.find(Boolean)
  const agentModel = nonEmpty(agent?.provider) && nonEmpty(agent?.model)
    ? { provider: agent.provider.trim(), model: agent.model.trim() }
    : undefined
  const chosen = nonAgentModel ?? agentModel
  const provider = chosen?.provider ?? ""
  const model = chosen?.model ?? ""

  const userInferenceEffort = nonEmpty(userInfo?.inference?.effort) && userInfo.inference.effort !== "default"
    ? userInfo.inference.effort.trim()
    : undefined
  const sharedEffort = [
    taskMeta?.reasoningEffort,
    taskMeta?.variant,
    budgetWorker?.variant,
    userInferenceEffort,
  ]
  const effortCandidates = childSummary?.assistantMatchesUser
    ? [assistantInfo?.reasoningEffort, userInfo?.variant, ...sharedEffort]
    : [userInfo?.variant, ...sharedEffort, assistantInfo?.reasoningEffort]
  const nonAgentEffort = effortCandidates.find(nonEmpty)?.trim() ?? ""
  const hasAgentEffort = typeof agent?.effort === "string"
  const agentEffort = hasAgentEffort ? agent.effort.trim() : ""
  const effort = nonAgentEffort || agentEffort

  const modelConflict = Boolean(
    agentModel && nonAgentModel &&
    (nonAgentModel.provider !== agentModel.provider || nonAgentModel.model !== agentModel.model),
  )
  const effortConflict = Boolean(
    agent && hasAgentEffort && nonAgentEffort && nonAgentEffort !== agentEffort,
  )

  const agentMatchesModel = agentModel && provider === agentModel.provider && model === agentModel.model
  const modelShort = agentMatchesModel && nonEmpty(agent.modelShort)
    ? cleanLabel(agent.modelShort, 80)
    : cleanLabel(model, 80)

  return { provider, model, modelShort, effort, modelConflict, effortConflict }
}

export function matchesWorkerRoute(messages, agent) {
  if (!Array.isArray(messages) || !messages.length) return false
  const childSummary = summarizeChildMessages(messages, agent.sessionID)
  const { modelConflict, effortConflict } = resolveModelInfo({ childSummary, agent })
  return Boolean((childSummary.latestUser || childSummary.latestAssistant) && !modelConflict && !effortConflict)
}

function isAssignmentStale(taskEntry, childSummary) {
  const latestUserTime = finiteMs(childSummary?.latestUser?.info?.time?.created)
  const started = finiteMs(taskEntry?.meta?.startedAt) ?? finiteMs(taskEntry?.state?.time?.start)
  const duration = finiteMs(taskEntry?.meta?.durationMs)
  return latestUserTime !== undefined && started !== undefined && duration !== undefined && latestUserTime > started + duration
}

function isBudgetStale(budgetWorker, childSummary) {
  const latestUserTime = finiteMs(childSummary?.latestUser?.info?.time?.created)
  const accepted = finiteMs(budgetWorker?.acceptedAt)
  return latestUserTime !== undefined && accepted !== undefined && latestUserTime > accepted && !budgetWorker?.active
}

function buildWorkerRow({ child, parent, statusMap, taskEntry, budgetWorker, agent, childSummary, english }) {
  const freshTask = taskEntry && !isAssignmentStale(taskEntry, childSummary) ? taskEntry : undefined
  const freshMeta = freshTask?.meta
  const freshBudget = budgetWorker && !isBudgetStale(budgetWorker, childSummary) ? budgetWorker : undefined
  const replyInfo = childSummary?.reply?.info
  const replyErrorName = nonEmpty(replyInfo?.error?.name) ? cleanLabel(replyInfo.error.name, 64) : ""
  const replyCompleted = finiteMs(replyInfo?.time?.completed)
  const taskStopReason = nonEmpty(freshMeta?.stopReason) ? cleanLabel(freshMeta.stopReason, 64) : ""
  const budgetStopReason = nonEmpty(freshBudget?.stopReason) ? cleanLabel(freshBudget.stopReason, 64) : ""
  const stopReason = taskStopReason || budgetStopReason
  const rawOutcome = nonEmpty(freshMeta?.outcome)
    ? cleanLabel(freshMeta.outcome, 64)
    : nonEmpty(freshBudget?.outcome)
      ? cleanLabel(freshBudget.outcome, 64)
      : ""

  const live = statusMap && Object.hasOwn(statusMap, child.id) ? statusMap[child.id] : undefined
  const liveType = isObject(live) && typeof live.type === "string" ? live.type : undefined

  let status = "unknown"
  let outcome = ""
  const reasonParts = []

  if (statusMap === null) {
    status = "unknown"
    outcome = rawOutcome
    reasonParts.push(english ? "Live status unavailable" : "无法读取实时运行状态")
    if (outcome) reasonParts.push(english ? "Result: " + outcome : `原生结果：${outcome}`)
  } else if (liveType === "busy" || liveType === "retry" || liveType === "compacting") {
    status = "running"
    if (liveType === "retry") {
      const attempt = Number.isInteger(live.attempt) && live.attempt > 0 ? live.attempt : undefined
      reasonParts.push(english ? (attempt ? "Retry " + attempt : "Retrying") : (attempt ? `重试中（第 ${attempt} 次）` : "重试中"))
    } else if (liveType === "compacting") {
      reasonParts.push(english ? "Compacting context" : "正在压缩上下文")
    } else {
      reasonParts.push(english ? "Running" : "运行中")
    }
  } else if (liveType !== undefined && liveType !== "idle") {
    status = "unknown"
    outcome = rawOutcome
    reasonParts.push((english ? "Unknown status: " : "未知运行状态：") + cleanLabel(liveType, 32))
  } else {
    outcome = rawOutcome
    if (stopReason === "cancelled" || replyErrorName === "MessageAbortedError") {
      status = "stopped"
      reasonParts.push(english ? "Stopped" : "已停止")
    } else if (
      outcome === "error" ||
      outcome === "timed_out" ||
      freshTask?.state?.status === "error" ||
      Boolean(replyErrorName)
    ) {
      status = "error"
      reasonParts.push(english ? "Worker failed" : "运行出错")
      if (stopReason) reasonParts.push(stopReason)
      else if (replyErrorName) reasonParts.push(replyErrorName)
    } else if (agent?.status === "stopped" && !outcome && replyCompleted === undefined) {
      status = "stopped"
      reasonParts.push(english ? "Stopped" : "已停止")
    } else {
      status = "idle"
      reasonParts.push(english ? "Idle" : "空闲")
      if (outcome) reasonParts.push(english ? "Result: " + outcome : `原生结果：${outcome}`)
      else if (stopReason) reasonParts.push((english ? "Stop reason: " : "停止原因：") + stopReason)
      else if (replyCompleted !== undefined) reasonParts.push(english ? "Reply received, outcome unconfirmed" : "已返回回复，无原生结果标记")
    }
  }

  if (status === "idle" && outcome && stopReason) {
    reasonParts.push((english ? "Stop reason: " : "停止原因：") + stopReason)
  }

  const taskInputTitle = cleanLabel(taskEntry?.state?.input?.description, 120)
  const taskTitle = cleanLabel(taskEntry?.state?.title, 180) ||
    cleanLabel(budgetWorker?.description, 180) ||
    taskInputTitle
  const childTitle = cleanLabel(child.title, 180)
  const name = cleanLabel(agent?.name, 80) || taskTitle || childTitle || child.id
  const description = taskTitle ||
    cleanLabel(agent?.description, 180) ||
    cleanLabel(agent?.taskDescription, 180) ||
    childTitle ||
    ""
  const role = cleanLabel(agent?.role, 60) ||
    cleanLabel(freshMeta?.worker?.role, 60) ||
    cleanLabel(childSummary?.latestAssistant?.info?.agent, 60) ||
    cleanLabel(childSummary?.latestUser?.info?.agent, 60) ||
    ""

  const { provider, model, modelShort, effort, modelConflict, effortConflict } = resolveModelInfo({
    childSummary,
    taskMeta: freshMeta,
    budgetWorker: freshBudget,
    agent,
  })

  const canSend = Boolean(agent && !modelConflict && !effortConflict)
  if (!agent) {
    reasonParts.push(english ? "Read only. The plugin cannot verify this worker." : "非插件可核实成员，仅可查看")
  } else {
    if (modelConflict) {
      const assigned = cleanLabel(agent.provider, 40) + "/" + cleanLabel(agent.model, 80)
      const actual = cleanLabel(provider, 40) + "/" + cleanLabel(model, 80)
      reasonParts.push(english ? `Model mismatch (assigned ${assigned}, actual ${actual}). Follow-ups disabled.` :
        `模型与名册冲突（名册 ${assigned}，实际 ${actual}），已禁止续派`)
    }
    if (effortConflict) {
      const rosterEffort = cleanLabel(agent.effort, 32) || (english ? "unset" : "未设置")
      reasonParts.push(english ? `Effort mismatch (assigned ${rosterEffort}, actual ${cleanLabel(effort, 32)}). Follow-ups disabled.` :
        `档位与名册冲突（名册 ${rosterEffort}，实际 ${cleanLabel(effort, 32)}），已禁止续派`)
    }
  }

  const timestamps = [
    finiteMs(child.time?.updated),
    finiteMs(child.time?.created),
    finiteMs(replyInfo?.time?.completed),
    finiteMs(replyInfo?.time?.created),
    finiteMs(childSummary?.latestUser?.info?.time?.created),
    finiteMs(taskEntry?.state?.time?.end),
    finiteMs(taskEntry?.state?.time?.start),
    finiteMs(agent?.lastActivity),
  ].filter(value => value !== undefined)
  const lastActivity = timestamps.length ? Math.max(...timestamps) : 0

  return {
    sessionID: child.id,
    parentID: parent.id,
    name,
    role,
    model,
    provider,
    modelShort,
    effort,
    description,
    status,
    loaded: null,
    outcome,
    queueCount: 0,
    canSend,
    reason: reasonParts.join(" · "),
    lastActivity,
  }
}

function extractVisibleText(parts, limit) {
  if (!Array.isArray(parts)) return ""
  const chunks = []
  for (const part of parts) {
    if (!isObject(part) || part.type !== "text") continue
    if (part.synthetic === true || part.ignored === true) continue
    if (typeof part.text !== "string") continue
    const cleaned = part.text.replace(INTERNAL_MARKER, "").trim()
    if (cleaned) chunks.push(cleaned)
  }
  return cleanBlock(chunks.join("\n"), limit)
}

function toolStatusLabel(part) {
  const state = isObject(part.state) ? part.state : undefined
  const status = typeof state?.status === "string" ? state.status : "unknown"
  if (status !== "completed") return status
  const meta = isObject(state.metadata) ? state.metadata : undefined
  if (meta?.outcome === "partial") return "partial"
  if (part.tool === "task") {
    if (meta?.stopReason === "max_steps") return "partial"
    if (meta?.outcome === "timed_out" || meta?.outcome === "error") return "error"
  }
  if (meta?.ok === false) return "error"
  if (part.tool === "bash" && "exit" in (meta ?? {}) && meta.exit !== 0) return "error"
  return "completed"
}

function addFile(targetList, seen, rawPath) {
  const filePath = cleanLabel(rawPath, MAX_FILE_CHARS)
  if (!filePath || seen.has(filePath)) return
  seen.add(filePath)
  targetList.push(filePath)
}

function removeFile(targetList, seen, rawPath) {
  const filePath = cleanLabel(rawPath, MAX_FILE_CHARS)
  if (!filePath || !seen.has(filePath)) return
  seen.delete(filePath)
  const index = targetList.indexOf(filePath)
  if (index >= 0) targetList.splice(index, 1)
}

function collectMutationFiles(part, targetList, seen) {
  const state = isObject(part.state) ? part.state : undefined
  if (state?.status !== "completed") return
  const meta = isObject(state.metadata) ? state.metadata : undefined
  if (!meta) return

  if (part.tool === "apply_patch" && Array.isArray(meta.files)) {
    for (const item of meta.files) {
      if (!isObject(item)) continue
      const source = nonEmpty(item.filePath) ? item.filePath : item.relativePath
      if (item.type === "delete") {
        removeFile(targetList, seen, source)
      } else if (nonEmpty(item.movePath)) {
        removeFile(targetList, seen, source)
        addFile(targetList, seen, item.movePath)
      } else {
        addFile(targetList, seen, source)
      }
    }
    return
  }
  if (part.tool === "edit" && isObject(meta.filediff) && nonEmpty(meta.filediff.file)) {
    addFile(targetList, seen, meta.filediff.file)
    return
  }
  if (part.tool === "write" && nonEmpty(meta.filepath)) {
    addFile(targetList, seen, meta.filepath)
  }
}

function buildDetail({ childSummary, taskEntry, budgetWorker, statusMap, childID, english }) {
  const messages = []
  const activity = []
  const files = []
  const seenFiles = new Set()
  const ordered = childSummary.ordered
  const freshTask = taskEntry && !isAssignmentStale(taskEntry, childSummary) ? taskEntry : undefined
  const freshMeta = freshTask?.meta
  const freshBudget = budgetWorker && !isBudgetStale(budgetWorker, childSummary) ? budgetWorker : undefined

  if (Array.isArray(freshMeta?.evidence?.mutations)) {
    for (const receipt of freshMeta.evidence.mutations) {
      if (!isObject(receipt)) continue
      if (Array.isArray(receipt.removed)) {
        for (const removed of receipt.removed) removeFile(files, seenFiles, removed)
      }
      if (Array.isArray(receipt.files)) {
        for (const changed of receipt.files) addFile(files, seenFiles, changed)
      }
    }
  }

  for (const message of ordered) {
    const info = message.info
    if (info.sessionID !== undefined && info.sessionID !== childID) continue
    const role = info.role === "user" || info.role === "assistant" ? info.role : ""
    if (!role) continue
    const parts = Array.isArray(message.parts) ? message.parts : []

    if (info.summary !== true) {
      const text = extractVisibleText(parts, MAX_MESSAGE_CHARS)
      if (text) {
        const time = finiteMs(info.time?.completed) ?? finiteMs(info.time?.created) ?? 0
        messages.push({ role, text, time })
      }
    }

    for (const part of parts) {
      if (!isObject(part)) continue
      if (part.type === "patch" && Array.isArray(part.files)) {
        for (const file of part.files) addFile(files, seenFiles, file)
        continue
      }
      if (part.type === "compaction") {
        activity.push(english ? "Context compaction" : "上下文压缩")
        continue
      }
      if (part.type === "retry") {
        const attempt = Number.isInteger(part.attempt) && part.attempt > 0 ? part.attempt : undefined
        activity.push(attempt ? (english ? "Retry " + attempt : `retry · 第 ${attempt} 次`) : "retry")
        continue
      }
      if (part.type !== "tool") continue
      collectMutationFiles(part, files, seenFiles)
      const toolName = cleanLabel(part.tool, 48) || "tool"
      const status = toolStatusLabel(part)
      const state = isObject(part.state) ? part.state : undefined
      const meta = isObject(state?.metadata) ? state.metadata : undefined
      const title = status === "error" || status === "pending" ? "" : cleanLabel(state?.title, 96)
      const exitText = toolName === "bash" && typeof meta?.exit === "number" ? `exit ${meta.exit}` : ""
      const entry = [status, toolName, exitText, title].filter(Boolean).join(" · ")
      activity.push(cleanLabel(entry, MAX_ACTIVITY_CHARS))
    }
  }

  if (activity.length === 0 && Array.isArray(freshMeta?.summary)) {
    for (const item of freshMeta.summary) {
      if (!isObject(item)) continue
      const toolName = cleanLabel(item.tool, 48) || "tool"
      const status = cleanLabel(item.state?.status, 24) || "unknown"
      const title = status === "error" || status === "pending" ? "" : cleanLabel(item.state?.title, 96)
      activity.push(cleanLabel([status, toolName, title].filter(Boolean).join(" · "), MAX_ACTIVITY_CHARS))
    }
  }

  const live = statusMap && Object.hasOwn(statusMap, childID) ? statusMap[childID] : undefined
  const liveType = isObject(live) && typeof live.type === "string" ? live.type : undefined
  const isRunning = liveType === "busy" || liveType === "retry" || liveType === "compacting"

  let result = ""
  if (!isRunning) {
    if (nonEmpty(freshMeta?.handoff)) {
      result = cleanBlock(freshMeta.handoff, MAX_RESULT_CHARS)
    } else if (nonEmpty(freshBudget?.handoff)) {
      result = cleanBlock(freshBudget.handoff, MAX_RESULT_CHARS)
    } else if (childSummary.reply && childSummary.reply.info.summary !== true) {
      result = extractVisibleText(childSummary.reply.parts, MAX_RESULT_CHARS)
    }
  }

  return {
    ok: true,
    messages: messages.slice(-MAX_MESSAGES),
    files: files.slice(0, MAX_FILES),
    activity: activity.slice(-MAX_ACTIVITY),
    result,
  }
}

async function loadParentAndProject(request, parentID) {
  const [parentResult, projectResult] = await Promise.all([
    safeRequest(request, "/session/" + encodeURIComponent(parentID)),
    safeRequest(request, "/project/current"),
  ])
  if (!parentResult.ok) {
    return { code: isNotFoundError(parentResult.error) ? "not-found" : "request-failed" }
  }
  const parent = parentResult.data
  if (!isObject(parent) || parent.id !== parentID) return { code: "not-found" }
  if (!nonEmpty(parent.projectID) || !nonEmpty(parent.directory)) return { code: "project-mismatch" }
  if (projectResult.ok && isObject(projectResult.data) && nonEmpty(projectResult.data.id)) {
    if (parent.projectID !== projectResult.data.id) return { code: "project-mismatch" }
  }
  if (isArchived(parent)) return { code: "archived" }
  return { parent }
}

async function mapLimited(items, limit, worker) {
  const results = new Array(items.length)
  let next = 0
  const count = Math.min(limit, items.length)
  await Promise.all(Array.from({ length: count }, async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await worker(items[index], index)
    }
  }))
  return results
}

export async function nativeWorkerParent(request, sessionID) {
  if (!validSessionID(sessionID)) return null
  const { parent: child } = await loadParentAndProject(request, sessionID)
  if (!validSessionID(child?.parentID) || child.parentID === sessionID) return null
  const result = await safeRequest(request, "/session/" + encodeURIComponent(child.parentID))
  const parent = result.data
  if (!parent || parent.id !== child.parentID || isArchived(parent) ||
      parent.projectID !== child.projectID || !sameDirectory(parent.directory, child.directory)) return null
  return { sessionID, parentID: parent.id }
}

export async function inspectWorkers({ request, parentID, sessionID, agents, language = "zh" } = {}) {
  const english = language === "en"
  const detailMode = sessionID !== undefined && sessionID !== null
  const fail = detailMode ? detailFailure : snapshotFailure

  if (typeof request !== "function") return fail("invalid-request")
  if (!validSessionID(parentID)) return fail("invalid-parent")
  if (detailMode && !validSessionID(sessionID)) return detailFailure("invalid-session")
  if (detailMode && sessionID === parentID) return detailFailure("forbidden")

  const loadedParent = await loadParentAndProject(request, parentID)
  if (loadedParent.code) return fail(loadedParent.code)
  const parent = loadedParent.parent

  if (detailMode) {
    const childResult = await safeRequest(request, "/session/" + encodeURIComponent(sessionID))
    if (!childResult.ok) {
      return detailFailure(isNotFoundError(childResult.error) ? "not-found" : "request-failed")
    }
    const child = childResult.data
    if (!isObject(child) || child.id !== sessionID) return detailFailure("not-found")
    if (child.parentID !== parent.id) return detailFailure("forbidden")
    if (child.projectID !== parent.projectID || !sameDirectory(child.directory, parent.directory)) {
      return detailFailure("project-mismatch")
    }
    if (isArchived(child)) return detailFailure("archived")

    const [childMessagesResult, statusResult, parentMessagesResult, budgetResult] = await Promise.all([
      safeRequest(request, "/session/" + encodeURIComponent(sessionID) + "/message?limit=" + DETAIL_MESSAGE_LIMIT),
      safeRequest(request, "/session/status"),
      safeRequest(request, "/session/" + encodeURIComponent(parentID) + "/message?limit=" + PARENT_MESSAGE_LIMIT),
      !parent.parentID
        ? safeRequest(request, "/session/" + encodeURIComponent(parentID) + "/subagents/budget")
        : Promise.resolve({ ok: false }),
    ])
    if (!childMessagesResult.ok) return detailFailure("request-failed")

    const childSummary = summarizeChildMessages(childMessagesResult.data, child.id)
    const taskMap = parentMessagesResult.ok ? extractTaskMap(parentMessagesResult.data, parent.id) : new Map()
    const budgetMap = budgetResult.ok ? extractBudgetWorkers(budgetResult.data) : new Map()
    const statusMap = statusResult.ok && isObject(statusResult.data) ? statusResult.data : null

    return buildDetail({
      english,
      childSummary,
      taskEntry: taskMap.get(child.id),
      budgetWorker: budgetMap.get(child.id),
      statusMap,
      childID: child.id,
    })
  }

  const [childrenResult, statusResult, parentMessagesResult, budgetResult] = await Promise.all([
    safeRequest(request, "/session/" + encodeURIComponent(parentID) + "/children"),
    safeRequest(request, "/session/status"),
    safeRequest(request, "/session/" + encodeURIComponent(parentID) + "/message?limit=" + PARENT_MESSAGE_LIMIT),
    !parent.parentID
      ? safeRequest(request, "/session/" + encodeURIComponent(parentID) + "/subagents/budget")
      : Promise.resolve({ ok: false }),
  ])
  if (!childrenResult.ok) return snapshotFailure("request-failed")

  const rawChildren = Array.isArray(childrenResult.data) ? childrenResult.data : []
  const children = rawChildren
    .filter(child =>
      isObject(child) &&
      validSessionID(child.id) &&
      child.id !== parent.id &&
      child.parentID === parent.id &&
      child.projectID === parent.projectID &&
      sameDirectory(child.directory, parent.directory) &&
      !isArchived(child))
    .sort((left, right) => (finiteMs(right.time?.updated) ?? 0) - (finiteMs(left.time?.updated) ?? 0))

  const statusMap = statusResult.ok && isObject(statusResult.data) ? statusResult.data : null
  const taskMap = parentMessagesResult.ok ? extractTaskMap(parentMessagesResult.data, parent.id) : new Map()
  const budgetMap = budgetResult.ok ? extractBudgetWorkers(budgetResult.data) : new Map()
  const agentMap = indexAgents(agents, parent)

  const summaries = await mapLimited(children.slice(0, MAX_SNAPSHOT_ENRICH), SNAPSHOT_CONCURRENCY, async child => {
    const messagesResult = await safeRequest(
      request,
      "/session/" + encodeURIComponent(child.id) + "/message?limit=" + SNAPSHOT_CHILD_MESSAGE_LIMIT,
    )
    return messagesResult.ok ? summarizeChildMessages(messagesResult.data, child.id) : undefined
  })

  const workers = children.map((child, index) => buildWorkerRow({
    english,
    child,
    parent,
    statusMap,
    taskEntry: taskMap.get(child.id),
    budgetWorker: budgetMap.get(child.id),
    agent: agentMap.get(child.id),
    childSummary: summaries[index],
  }))

  return { ok: true, workers }
}
