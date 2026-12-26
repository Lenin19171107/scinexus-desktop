export const MERGE_WINDOW_MS = 60_000
export const MIN_FIRST_CHECK_MS = 0
export const MAX_FIRST_CHECK_MS = 15 * 60_000
export const MAX_NOTICE_TASKS = 12

const TASK_TAG =
  /\[MC task=([\p{L}\p{N}_.-]{1,100})(?: eta=([0-9]{1,6}(?:\.[0-9]+)?))?(?: critical=([01]))?(?: from=([\p{L}\p{N}_.-]{1,100}))?\]/u

export function parseTaskTag(prompt) {
  if (typeof prompt !== "string") return { taskId: null, eta: null, critical: null, from: null }
  const match = TASK_TAG.exec(prompt.slice(0, 4096))
  if (!match) return { taskId: null, eta: null, critical: null, from: null }
  const rawEta = match[2] === undefined ? NaN : Number(match[2])
  return {
    taskId: match[1],
    eta: Number.isFinite(rawEta) && rawEta > 0 ? rawEta : null,
    critical: match[3] === undefined ? null : match[3] === "1",
    from: match[4] ?? null,
  }
}

export function firstCheckDelay(etaMinutes) {
  if (!Number.isFinite(etaMinutes) || etaMinutes <= 0) return MAX_FIRST_CHECK_MS
  return Math.max(1, Math.round(Math.min(MAX_FIRST_CHECK_MS, etaMinutes * 60_000)))
}

export function nextDueAt({ eta, critical = false, tail = false, now = Date.now(), startedAt, hostStartedAt } = {}) {
  const validEta = Number.isFinite(eta) && eta > 0
  let candidate = now + (validEta && !tail ? (critical ? 300_000 : 600_000) : 180_000)
  if (!validEta) return candidate
  const anchor = Number.isFinite(hostStartedAt) ? hostStartedAt : Number.isFinite(startedAt) ? startedAt : null
  if (anchor === null) return candidate
  for (const multiplier of [1, 1.25, 1.5, 2]) {
    const boundary = anchor + eta * 60_000 * multiplier
    if (boundary > now + 1e-6) {
      candidate = Math.min(candidate, boundary)
      break
    }
  }
  return candidate
}

export function nextCheckDelay(options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  return Math.max(0, Math.round(nextDueAt({ ...options, now }) - now))
}

export function timingInfo(timer, now = Date.now()) {
  const hostStarted = Number.isFinite(timer?.hostStartedAt) ? timer.hostStartedAt : null
  const hostEnded = Number.isFinite(timer?.hostEndedAt) ? timer.hostEndedAt : null
  const startedAt = hostStarted ?? (Number.isFinite(timer?.startedAt) ? timer.startedAt : null)
  const endedAt = hostEnded ?? (Number.isFinite(timer?.endedAt) ? timer.endedAt : null)
  const end = endedAt ?? now
  const elapsed = startedAt === null ? 0 : Math.max(0, end - startedAt)
  const eta = Number.isFinite(timer?.eta) && timer.eta > 0 ? timer.eta : null
  const ratio = eta === null || startedAt === null ? null : elapsed / (eta * 60_000)
  let stage = "routine"
  if (ratio !== null) {
    if (ratio < 1 - 1e-9) stage = "early"
    else if (ratio < 1.25 - 1e-9) stage = "due"
    else if (ratio < 1.5 - 1e-9) stage = "watch"
    else if (ratio < 2 - 1e-9) stage = "split"
    else stage = "over"
  }
  return {
    elapsed,
    source: hostStarted !== null ? "host" : startedAt !== null ? "timer" : null,
    ratio,
    stage,
    start: startedAt,
    end: endedAt,
  }
}

export function restrictWait(requestedMs, dueAt, now = Date.now()) {
  const requested = Number.isFinite(requestedMs) && requestedMs > 0 ? requestedMs : 0
  if (!Number.isFinite(dueAt)) return requested
  return Math.min(requested, Math.max(1000, Math.ceil(dueAt - now)))
}

export function compareTimers(left, right) {
  const priority = Number(Boolean(right.critical)) - Number(Boolean(left.critical))
  if (priority) return priority
  if (left.dueAt !== right.dueAt) return left.dueAt - right.dueAt
  return String(left.sessionID).localeCompare(String(right.sessionID))
}

export function splitDueTimers(timers, now = Date.now(), limit = MAX_NOTICE_TASKS) {
  if (!Array.isArray(timers)) return { dueNow: [], early: [], picked: [] }
  const scheduled = timers.filter(timer => timer && Number.isFinite(timer.dueAt))
  const dueNow = scheduled.filter(timer => timer.dueAt <= now).sort(compareTimers)
  if (!dueNow.length) return { dueNow: [], early: [], picked: [] }
  const early = scheduled
    .filter(timer => timer.dueAt > now && timer.dueAt <= now + MERGE_WINDOW_MS)
    .sort(compareTimers)
  const all = [...dueNow, ...early]
  const max = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : all.length
  return { dueNow, early, picked: all.slice(0, max) }
}

export function dueTimers(timers, now = Date.now()) {
  return splitDueTimers(timers, now, Infinity).picked
}
