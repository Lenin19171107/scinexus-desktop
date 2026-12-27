import { randomUUID } from "node:crypto"

const STATE_KEY = "schedule_state"
const MAX_NOTICES = 60
const MAX_TRACKERS = 4
const MAX_SEEN = 500
const MAX_BASELINE = 5000
const MAX_TIMER_MS = 2_147_483_647
const LATE_GRACE_MS = 60_000
const FETCH_TIMEOUT_MS = 12_000
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024

const MATERIAL_INTERVALS = [15, 60, 360, 1440]
const PERIODIC_INTERVALS = [360, 1440, 10080]
const LITERATURE_DELAYS = [1, 15, 60]
const LITERATURE_EXPIRY_OPTIONS = [25, 60, 1440, 10080, 20160, 43200]
const LOCAL_EXPIRY_OPTIONS = [10080, 43200, 129600]
const PROVIDER_INFO = Object.freeze({
  openalex: Object.freeze({
    id: "openalex",
    name: "OpenAlex",
    endpoint: "https://api.openalex.org/works",
  }),
  crossref: Object.freeze({
    id: "crossref",
    name: "Crossref",
    endpoint: "https://api.crossref.org/works",
  }),
})

const runtimes = new Map()

const pick = (zh, en, ctx) => (ctx?.zh === false ? en : zh)
const nowOf = (ctx) => (typeof ctx?.now === "function" ? Number(ctx.now()) : Date.now())
const timerSet = (ctx, fn, delay) => {
  const handle =
    typeof ctx?.setTimeout === "function"
      ? ctx.setTimeout(fn, delay)
      : setTimeout(fn, delay)
  if (handle && typeof handle.unref === "function") handle.unref()
  return handle
}
const timerClear = (ctx, handle) => {
  if (handle == null) return
  if (typeof ctx?.clearTimeout === "function") ctx.clearTimeout(handle)
  else clearTimeout(handle)
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function finiteTime(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null
}

function cleanText(value, limit) {
  if (typeof value !== "string") return ""
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit)
}

function cleanQuery(value, ctx) {
  if (typeof value !== "string") {
    throw new Error(pick("请输入公开检索词。", "Enter a public search query.", ctx))
  }
  const query = value.replace(/\s+/g, " ").trim()
  if (!query || query.length > 160 || /[\u0000-\u001f\u007f]/.test(query)) {
    throw new Error(
      pick("公开检索词须为 1–160 个字符的普通文本。", "The public query must be plain text, 1–160 characters.", ctx),
    )
  }
  return query
}

function taskId(payloadId) {
  return typeof payloadId === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(payloadId) ? payloadId : ""
}

function emptyState() {
  return { version: 1, revision: 0, tasks: [], notices: [], updatedAt: 0 }
}

function normalizeStored(raw) {
  const state = emptyState()
  if (!isRecord(raw) || raw.version !== 1) return state
  state.revision = Number.isSafeInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0
  state.updatedAt = finiteTime(raw.updatedAt) ?? 0
  state.tasks = Array.isArray(raw.tasks) ? raw.tasks.filter(isRecord).slice(0, 8) : []
  state.notices = Array.isArray(raw.notices) ? raw.notices.filter(isRecord).slice(0, MAX_NOTICES) : []
  return state
}

async function loadState(ctx) {
  let raw
  try {
    raw = await ctx.read(STATE_KEY, null)
  } catch {
    raw = null
  }
  return normalizeStored(raw)
}

async function saveState(ctx, state) {
  state.version = 1
  state.revision += 1
  state.updatedAt = nowOf(ctx)
  if (state.tasks.length > 8) state.tasks = state.tasks.slice(0, 8)
  if (state.notices.length > MAX_NOTICES) state.notices = state.notices.slice(0, MAX_NOTICES)
  await ctx.write(STATE_KEY, state)
}

function effectiveStatus(task, now) {
  if (task.missedAt) return "missed"
  if (finiteTime(task.expiresAt) !== null && now >= task.expiresAt) return "expired"
  if (task.kind === "literature" && task.requestsUsed >= task.maxRequests) return "exhausted"
  if (task.paused) return "paused"
  if (!task.enabled) return "stopped"
  return "active"
}

function nextWeekly(now, weekday, hour, minute) {
  const date = new Date(now)
  const candidate = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    hour,
    minute,
    0,
    0,
  )
  let delta = (weekday - candidate.getDay() + 7) % 7
  if (delta === 0 && candidate.getTime() <= now) delta = 7
  candidate.setDate(candidate.getDate() + delta)
  return candidate.getTime()
}

function validateExpiry(value, now, ctx, kind) {
  if (value === null || value === undefined) {
    if (kind === "literature") {
      throw new Error(pick("请选择本次文献授权的有效期。", "Choose an expiry for this literature authorization.", ctx))
    }
    return null
  }
  if (!Number.isSafeInteger(value) || value <= now + 60_000) {
    throw new Error(pick("有效期必须晚于当前时间。", "The expiry must be in the future.", ctx))
  }
  const maximumDays = kind === "literature" ? 30 : 365
  if (value > now + maximumDays * 86_400_000) {
    throw new Error(
      pick(`有效期最长不能超过 ${maximumDays} 天。`, `The expiry cannot be more than ${maximumDays} days away.`, ctx),
    )
  }
  return value
}

function requireTaskRevision(payload, existing, ctx) {
  if (
    payload?.task &&
    existing &&
    payload.task.revision !== undefined &&
    Number.isSafeInteger(payload.task.revision) &&
    payload.task.revision !== existing.revision
  ) {
    throw new Error(
      pick("此定时设置已在别处更新，请刷新后再保存。", "This schedule changed elsewhere. Refresh and try again.", ctx),
    )
  }
}

function ensureLocalSlot(state, id, kind, ctx) {
  const existingById = id ? state.tasks.find((task) => task.id === id) : null
  if (existingById && existingById.kind !== kind) {
    throw new Error(pick("定时设置类型不匹配。", "Schedule kind does not match.", ctx))
  }
  const sameKind = state.tasks.find((task) => task.kind === kind)
  if (sameKind && existingById && sameKind.id !== existingById.id) {
    throw new Error(pick("该类型只支持一个设置。", "Only one schedule of this kind is supported.", ctx))
  }
  return existingById || sameKind || null
}

function baseTask(kind, now) {
  return {
    id: randomUUID(),
    kind,
    revision: 1,
    enabled: true,
    paused: false,
    expiresAt: null,
    nextDueAt: null,
    lastRunAt: null,
    lastRunStatus: "",
    missedAt: null,
    createdAt: now,
    updatedAt: now,
  }
}

function normalizedEvidence(snapshot) {
  const claims = Array.isArray(snapshot?.claims) ? snapshot.claims : []
  const rows = []
  for (const claim of claims) {
    if (!isRecord(claim) || !claim.id || claim.withdrawn === true) continue
    const revision = Number.isSafeInteger(claim.revision) && claim.revision >= 0 ? claim.revision : 0
    const files = Array.isArray(claim.files) ? claim.files : []
    for (const file of files) {
      if (!isRecord(file)) continue
      const path = cleanText(file.path, 320)
      if (!path) continue
      const role = ["input", "script", "output", "log", "source"].includes(file.role) ? file.role : "input"
      const locator = cleanText(file.locator, 160)
      const status = ["changed", "verified", "missing", "unavailable", "unverified"].includes(file.status)
        ? file.status
        : "unverified"
      rows.push({
        key: JSON.stringify([String(claim.id), revision, path, role, locator]),
        value: {
          claimId: String(claim.id),
          revision,
          path,
          role,
          locator,
          status,
          digest: typeof file.digest === "string" ? file.digest.slice(0, 128) : "",
          size: Number.isFinite(file.size) && file.size >= 0 ? file.size : null,
          modified: typeof file.modified === "string" ? file.modified.slice(0, 80) : "",
        },
      })
      if (rows.length >= MAX_BASELINE) return rows
    }
  }
  return rows
}

function baselineEntries(rows) {
  return rows.map((row) => row.value)
}

function baselineMap(entries) {
  const map = new Map()
  if (!Array.isArray(entries)) return map
  for (const item of entries.slice(0, MAX_BASELINE)) {
    if (!isRecord(item)) continue
    const row = {
      claimId: cleanText(item.claimId, 120),
      revision: Number.isSafeInteger(item.revision) ? item.revision : 0,
      path: cleanText(item.path, 320),
      role: ["input", "script", "output", "log", "source"].includes(item.role) ? item.role : "input",
      locator: cleanText(item.locator, 160),
      status: ["changed", "verified", "missing", "unavailable", "unverified"].includes(item.status)
        ? item.status
        : "unverified",
      digest: typeof item.digest === "string" ? item.digest.slice(0, 128) : "",
      size: Number.isFinite(item.size) && item.size >= 0 ? item.size : null,
      modified: typeof item.modified === "string" ? item.modified.slice(0, 80) : "",
    }
    if (!row.claimId || !row.path) continue
    map.set(JSON.stringify([row.claimId, row.revision, row.path, row.role, row.locator]), row)
  }
  return map
}

function compareMaterials(previous, current) {
  const changes = []
  for (const [key, now] of current) {
    const before = previous.get(key)
    if (!before) {
      changes.push({ change: "added", ...pickFields(now) })
      continue
    }
    const statusChanged = before.status !== now.status
    const digestChanged = before.digest !== now.digest
    const metadataChanged = before.size !== now.size || before.modified !== now.modified
    if (statusChanged || digestChanged || metadataChanged) {
      changes.push({
        change: "changed",
        ...pickFields(now),
        beforeStatus: before.status,
        statusChanged,
        digestChanged,
        metadataChanged,
      })
    }
  }
  for (const [key, before] of previous) {
    if (!current.has(key)) changes.push({ change: "removed", ...pickFields(before) })
  }
  return changes.slice(0, 80)
}

function pickFields(item) {
  return {
    claimId: item.claimId,
    revision: item.revision,
    path: item.path,
    role: item.role,
    status: item.status,
  }
}

function createNotice(task, now, fields) {
  return {
    id: randomUUID(),
    taskId: task.id,
    kind: task.kind,
    createdAt: now,
    read: false,
    ...fields,
  }
}

function localReportNotice(task, snapshot, now, ctx) {
  const name = cleanText(snapshot?.name, 120)
  const claims = Array.isArray(snapshot?.claims)
    ? snapshot.claims.filter((claim) => isRecord(claim) && !claim.withdrawn)
    : []
  const statusOrder = ["verified", "changed", "unverified", "missing", "unavailable"]
  const counts = Object.fromEntries(statusOrder.map((status) => [status, 0]))
  let totalEvidence = 0
  for (const claim of claims) {
    for (const file of Array.isArray(claim.files) ? claim.files : []) {
      if (!isRecord(file)) continue
      totalEvidence += 1
      if (Object.hasOwn(counts, file.status)) counts[file.status] += 1
      else counts.unverified += 1
    }
  }
  const lines = []
  if (ctx.zh !== false) {
    lines.push(`有效结论：${claims.length} 条`)
    lines.push(`登记依据：${totalEvidence} 条`)
    lines.push(
      `内容与记录一致 ${counts.verified} · 已变化 ${counts.changed} · 尚未校验 ${counts.unverified} · 缺失 ${counts.missing} · 暂不可读 ${counts.unavailable}`,
    )
    const next = cleanText(snapshot?.brief?.next, 240)
    if (next) lines.push(`记录中的下一步：${next}`)
    for (const claim of claims.slice(0, 5)) {
      const text = cleanText(claim.claim, 140)
      if (text) lines.push(`• 结论 ${Number.isSafeInteger(claim.revision) ? `v${claim.revision}` : ""}：${text}`)
    }
    if (claims.length > 5) lines.push(`另有 ${claims.length - 5} 条有效结论未在此摘要展开。`)
  } else {
    lines.push(`Active conclusions: ${claims.length}`)
    lines.push(`Recorded evidence items: ${totalEvidence}`)
    lines.push(
      `Matches record ${counts.verified} · Changed ${counts.changed} · Not checked ${counts.unverified} · Missing ${counts.missing} · Unavailable ${counts.unavailable}`,
    )
    const next = cleanText(snapshot?.brief?.next, 240)
    if (next) lines.push(`Recorded next step: ${next}`)
    for (const claim of claims.slice(0, 5)) {
      const text = cleanText(claim.claim, 140)
      if (text) lines.push(`• Conclusion ${Number.isSafeInteger(claim.revision) ? `v${claim.revision}` : ""}: ${text}`)
    }
    if (claims.length > 5) lines.push(`${claims.length - 5} more active conclusions are not expanded here.`)
  }
  return createNotice(task, now, {
    title: pick(
      `本地周报${name ? ` · ${name}` : ""}`,
      `Local weekly digest${name ? ` · ${name}` : ""}`,
      ctx,
    ),
    body: pick(
      "根据当前工作台记录生成，未调用 AI，未读取未登记文件。“一致”仅指记录内容比对相同。",
      "Generated from the current workspace record without AI or reading unregistered files. “Matches record” only means the recorded content comparison matched.",
      ctx,
    ),
    items: lines,
  })
}

function materialsNotice(task, changes, now, ctx) {
  const count = changes.length
  return createNotice(task, now, {
    title: pick(`记录中的资料有 ${count} 项变动`, `Recorded materials: ${count} change${count === 1 ? "" : "s"}`, ctx),
    body: pick(
      "与上次检查时的工作台快照相比；未扫描文件夹，未读取原文，也不代表结论已经失效。",
      "Compared with the workspace snapshot at the last check. No folders were scanned, no file contents were read, and conclusions are not marked invalid.",
      ctx,
    ),
    changes,
  })
}

function literatureRequestUrl(task) {
  if (task.provider === "openalex") {
    return `${PROVIDER_INFO.openalex.endpoint}?search=${encodeURIComponent(task.query)}&per-page=${task.maxResults}&sort=publication_date:desc&select=id,doi,title,publication_year,publication_date,authorships,primary_location`
  }
  return `${PROVIDER_INFO.crossref.endpoint}?query.bibliographic=${encodeURIComponent(task.query)}&rows=${task.maxResults}&sort=published&order=desc&select=DOI,title,author,issued,container-title,URL,type`
}

function normalizeDoi(value) {
  const text = cleanText(value, 200)
  if (!text) return ""
  const doi = text.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").trim()
  return /^10\.\d{4,9}\/\S+$/.test(doi) && doi.length <= 180 ? doi : ""
}

function externalAuthor(value) {
  if (typeof value === "string") return cleanText(value, 120)
  if (!isRecord(value)) return ""
  return cleanText([value.given, value.family].filter((part) => typeof part === "string").join(" "), 120)
}

function parseLiterature(provider, data) {
  const items = []
  const seen = new Set()
  if (provider === "openalex") {
    if (!isRecord(data) || !Array.isArray(data.results)) throw new Error("invalid-metadata")
    for (const raw of data.results) {
      if (!isRecord(raw)) continue
      const doi = normalizeDoi(raw.doi)
      const externalId = cleanText(typeof raw.id === "string" ? raw.id.replace(/^https?:\/\/openalex\.org\//i, "") : "", 80)
      const id = externalId || doi
      const title = cleanText(raw.title ?? raw.display_name, 300)
      if (!id || !title || seen.has(id)) continue
      seen.add(id)
      const authors = Array.isArray(raw.authorships)
        ? raw.authorships.map((entry) => externalAuthor(entry?.author)).filter(Boolean).slice(0, 8)
        : []
      const year = Number.isSafeInteger(raw.publication_year)
        ? raw.publication_year
        : /^\d{4}/.test(String(raw.publication_date ?? ""))
          ? Number(String(raw.publication_date).slice(0, 4))
          : null
      items.push({
        id,
        title,
        authors,
        year: Number.isSafeInteger(year) && year > 1000 && year < 3000 ? year : null,
        venue: cleanText(raw.primary_location?.source?.display_name, 160),
        doi,
        provider,
      })
    }
  } else {
    if (!isRecord(data) || !isRecord(data.message) || !Array.isArray(data.message.items)) {
      throw new Error("invalid-metadata")
    }
    for (const raw of data.message.items) {
      if (!isRecord(raw)) continue
      const doi = normalizeDoi(raw.DOI)
      const id = doi || cleanText(raw.URL, 160)
      const title = cleanText(Array.isArray(raw.title) ? raw.title[0] : raw.title, 300)
      if (!id || !title || seen.has(id)) continue
      seen.add(id)
      const authors = Array.isArray(raw.author)
        ? raw.author.map(externalAuthor).filter(Boolean).slice(0, 8)
        : []
      const parts = raw.issued?.["date-parts"]
      const year = Array.isArray(parts?.[0]) ? Number(parts[0][0]) : null
      items.push({
        id,
        title,
        authors,
        year: Number.isSafeInteger(year) && year > 1000 && year < 3000 ? year : null,
        venue: cleanText(Array.isArray(raw["container-title"]) ? raw["container-title"][0] : raw["container-title"], 160),
        doi,
        provider,
      })
    }
  }
  return items
}

function responseTooLarge(value) {
  return typeof value !== "string" || Buffer.byteLength(value, "utf8") > MAX_RESPONSE_BYTES
}

function compactTask(task, now) {
  const status = effectiveStatus(task, now)
  const view = {
    id: task.id,
    kind: task.kind,
    revision: task.revision,
    status,
    paused: task.paused === true,
    expiresAt: finiteTime(task.expiresAt),
    nextDueAt: status === "active" ? finiteTime(task.nextDueAt) : null,
    lastRunAt: finiteTime(task.lastRunAt),
    lastRunStatus: cleanText(task.lastRunStatus, 40),
    missedAt: finiteTime(task.missedAt),
    createdAt: finiteTime(task.createdAt),
    updatedAt: finiteTime(task.updatedAt),
  }
  if (task.kind === "weekly") {
    view.weekday = task.weekday
    view.hour = task.hour
    view.minute = task.minute
  } else if (task.kind === "materials") {
    view.intervalMinutes = task.intervalMinutes
    view.scopeClaimIds = Array.isArray(task.scopeClaimIds) ? [...task.scopeClaimIds] : null
    view.baselineCount = Array.isArray(task.baseline) ? task.baseline.length : 0
  } else if (task.kind === "literature") {
    view.provider = task.provider
    view.providerName = PROVIDER_INFO[task.provider]?.name || task.provider
    view.query = task.query
    view.maxResults = task.maxResults
    view.mode = task.mode
    view.intervalMinutes = task.intervalMinutes
    view.startDelayMinutes = task.startDelayMinutes
    view.maxRequests = task.maxRequests
    view.requestsUsed = task.requestsUsed
    view.budgetRemaining = Math.max(0, task.maxRequests - task.requestsUsed)
    view.authorizedAt = finiteTime(task.authorizedAt)
    view.lastAttemptAt = finiteTime(task.lastAttemptAt)
    view.lastRun = isRecord(task.lastRun) ? task.lastRun : null
    view.seenCount = Array.isArray(task.seenIds) ? task.seenIds.length : 0
  }
  return view
}

function publicNotice(notice) {
  return {
    id: notice.id,
    taskId: notice.taskId,
    kind: notice.kind,
    createdAt: notice.createdAt,
    read: notice.read === true,
    title: notice.title,
    body: notice.body,
    ...(Array.isArray(notice.items) ? { items: notice.items } : {}),
    ...(Array.isArray(notice.changes) ? { changes: notice.changes } : {}),
    ...(Array.isArray(notice.results) ? { results: notice.results } : {}),
    ...(typeof notice.query === "string" ? { query: notice.query } : {}),
    ...(typeof notice.providerName === "string" ? { providerName: notice.providerName } : {}),
    ...(typeof notice.firstRun === "boolean" ? { firstRun: notice.firstRun } : {}),
  }
}

function publicView(ctx, state, now) {
  const tasks = state.tasks
    .map((task) => compactTask(task, now))
    .sort((a, b) => {
      const order = { weekly: 0, materials: 1, literature: 2 }
      return order[a.kind] - order[b.kind] || (a.createdAt || 0) - (b.createdAt || 0)
    })
  const notices = state.notices
    .slice()
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .map(publicNotice)
  return {
    now,
    revision: state.revision,
    serviceActive: runtimes.has(ctx.id),
    tasks,
    notices,
    unread: notices.filter((notice) => !notice.read).length,
    providers: Object.values(PROVIDER_INFO).map(({ id, name, endpoint }) => ({ id, name, endpoint })),
    limits: {
      materialIntervals: MATERIAL_INTERVALS,
      periodicIntervals: PERIODIC_INTERVALS,
      literatureDelays: LITERATURE_DELAYS,
      literatureMaxResults: 20,
      literatureMaxRequests: 48,
      literatureMaxExpiryDays: 30,
      localMaxExpiryDays: 365,
      maxTrackers: MAX_TRACKERS,
      maxNotices: MAX_NOTICES,
    },
  }
}

function findTask(state, id, ctx) {
  const task = state.tasks.find((item) => item.id === id)
  if (!task) throw new Error(pick("未找到此定时设置，可能已撤销。", "This schedule was not found; it may have been revoked.", ctx))
  return task
}

async function ensureCurrent(ctx) {
  if (typeof ctx?.assertCurrent === "function") await ctx.assertCurrent()
}

async function readSnapshot(ctx) {
  if (typeof ctx?.snapshot !== "function") throw new Error("snapshot-unavailable")
  const snapshot = await ctx.snapshot()
  if (!isRecord(snapshot) || snapshot.id !== ctx.id) throw new Error("snapshot-stale")
  return snapshot
}

function confirmLiterature(ctx, task, updating) {
  if (typeof ctx?.confirm !== "function") {
    throw new Error(
      pick("此操作需要你的明确确认，但当前无法显示确认框。", "This action needs explicit confirmation, but no confirmation dialog is available.", ctx),
    )
  }
  const provider = PROVIDER_INFO[task.provider]
  const expires = new Date(task.expiresAt).toLocaleString(ctx.zh === false ? "en-US" : "zh-CN")
  const frequency =
    task.mode === "once"
      ? pick(`约 ${task.startDelayMinutes} 分钟后执行一次`, `Once in about ${task.startDelayMinutes} minute(s)`, ctx)
      : pick(
          `首次约 ${task.intervalMinutes} 分钟后，此后每次间隔约 ${task.intervalMinutes} 分钟`,
          `First in about ${task.intervalMinutes} minute(s), then every ${task.intervalMinutes} minute(s)`,
          ctx,
        )
  const title = updating
    ? pick("重新确认公开文献追踪授权", "Confirm updated public literature tracking", ctx)
    : pick("授权公开文献追踪", "Authorize public literature tracking", ctx)
  const detail =
    ctx.zh === false
      ? `Provider: ${provider.name} (fixed free metadata endpoint)\nPublic query to send: ${task.query}\nSchedule: ${frequency}\nTotal request cap: ${task.maxRequests}; at most ${task.maxResults} results per request\nExpires: ${expires}\n\nOnly this query is sent to ${provider.name}. No project files, conclusions, notes, credentials or API keys are sent. No AI is used and no full text is downloaded. The metadata API is free; your existing network may incur traffic charges.`
      : `服务：${provider.name}（固定免费元数据接口）\n将发送的公开检索词：${task.query}\n执行安排：${frequency}\n总请求上限：${task.maxRequests} 次；每次最多返回 ${task.maxResults} 条\n有效期至：${expires}\n\n仅向 ${provider.name} 发送上述检索词；不会上传项目文件、结论、笔记、凭据或 API 密钥。不调用 AI，不下载全文。元数据接口免费，现有网络流量费用由你的网络服务商决定。`
  return ctx.confirm(title, detail)
}

async function saveWeekly(state, payload, ctx, now) {
  const input = isRecord(payload?.task) ? payload.task : {}
  const existing = ensureLocalSlot(state, taskId(input.id), "weekly", ctx)
  requireTaskRevision(payload, existing, ctx)
  const weekday = Number(input.weekday)
  const hour = Number(input.hour)
  const minute = Number(input.minute)
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6 || !Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    throw new Error(pick("请选择有效的星期与时间。", "Choose a valid weekday and time.", ctx))
  }
  const expiresAt = validateExpiry(input.expiresAt === undefined ? existing?.expiresAt ?? null : input.expiresAt, now, ctx, "weekly")
  await ensureCurrent(ctx)
  const task = existing || baseTask("weekly", now)
  Object.assign(task, {
    revision: (existing?.revision || 0) + 1,
    weekday,
    hour,
    minute,
    expiresAt,
    enabled: true,
    paused: false,
    missedAt: null,
    nextDueAt: null,
    updatedAt: now,
  })
  task.nextDueAt = advanceLocal(task, now)
  if (!existing) state.tasks.push(task)
  return task
}

async function saveMaterials(state, payload, ctx, now) {
  const input = isRecord(payload?.task) ? payload.task : {}
  const existing = ensureLocalSlot(state, taskId(input.id), "materials", ctx)
  requireTaskRevision(payload, existing, ctx)
  const intervalMinutes = Number(input.intervalMinutes)
  if (!MATERIAL_INTERVALS.includes(intervalMinutes)) {
    throw new Error(pick("请选择支持的检查间隔。", "Choose a supported check interval.", ctx))
  }
  let scopeClaimIds = null
  if (Array.isArray(input.scopeClaimIds) && input.scopeClaimIds.length === 0) {
    throw new Error(pick("请至少选择一条有效结论，或监测全部当前有效结论。", "Select at least one active conclusion, or monitor all active conclusions.", ctx))
  }
  if (Array.isArray(input.scopeClaimIds)) {
    if (input.scopeClaimIds.some((id) => typeof id !== "string" || !id || id.length > 120)) {
      throw new Error(pick("监测范围无效。", "The monitoring scope is invalid.", ctx))
    }
    scopeClaimIds = [...new Set(input.scopeClaimIds)].slice(0, 500)
  }
  const expiresAt = validateExpiry(input.expiresAt === undefined ? existing?.expiresAt ?? null : input.expiresAt, now, ctx, "materials")
  await ensureCurrent(ctx)
  const snapshot = await readSnapshot(ctx)
  const activeIds = new Set(
    (Array.isArray(snapshot.claims) ? snapshot.claims : [])
      .filter((claim) => isRecord(claim) && claim.id && claim.withdrawn !== true)
      .map((claim) => String(claim.id)),
  )
  if (scopeClaimIds) {
    const missing = scopeClaimIds.filter((id) => !activeIds.has(id))
    if (missing.length > 0) {
      throw new Error(pick("所选结论已撤回或不存在，请重新选择监测范围。", "A selected conclusion was withdrawn or is missing. Choose the scope again.", ctx))
    }
  }
  const rows = normalizedEvidence(snapshot).filter(
    (row) => !scopeClaimIds || scopeClaimIds.includes(row.value.claimId),
  )
  await ensureCurrent(ctx)
  const task = existing || baseTask("materials", now)
  Object.assign(task, {
    revision: (existing?.revision || 0) + 1,
    intervalMinutes,
    scopeClaimIds,
    baseline: baselineEntries(rows),
    expiresAt,
    enabled: true,
    paused: false,
    missedAt: null,
    nextDueAt: null,
    updatedAt: now,
  })
  task.nextDueAt = advanceLocal(task, now)
  if (!existing) state.tasks.push(task)
  return task
}

async function saveLiterature(state, payload, ctx, now) {
  const input = isRecord(payload?.task) ? payload.task : {}
  const id = taskId(input.id)
  const existing = id ? state.tasks.find((task) => task.id === id) : null
  if (existing && existing.kind !== "literature") {
    throw new Error(pick("定时设置类型不匹配。", "Schedule kind does not match.", ctx))
  }
  requireTaskRevision(payload, existing, ctx)
  if (!existing && state.tasks.filter((task) => task.kind === "literature").length >= MAX_TRACKERS) {
    throw new Error(pick(`最多可设置 ${MAX_TRACKERS} 个公开文献追踪。`, `At most ${MAX_TRACKERS} public literature trackers are supported.`, ctx))
  }
  const provider = typeof input.provider === "string" ? input.provider : ""
  if (!Object.hasOwn(PROVIDER_INFO, provider)) {
    throw new Error(pick("请选择受支持的免费元数据服务。", "Choose a supported free metadata service.", ctx))
  }
  const query = cleanQuery(input.query, ctx)
  const maxResults = Number(input.maxResults ?? 10)
  if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 20) {
    throw new Error(pick("每次返回条数须为 1–20 的整数。", "Results per request must be an integer from 1 to 20.", ctx))
  }
  const mode = input.mode === "once" ? "once" : input.mode === "periodic" ? "periodic" : ""
  if (!mode) throw new Error(pick("请选择逐次或周期追踪。", "Choose a one-time or periodic tracker.", ctx))
  let intervalMinutes = null
  let startDelayMinutes = null
  let maxRequests
  if (mode === "once") {
    startDelayMinutes = Number(input.startDelayMinutes ?? 1)
    if (!LITERATURE_DELAYS.includes(startDelayMinutes)) {
      throw new Error(pick("请选择支持的首次执行延迟。", "Choose a supported first-run delay.", ctx))
    }
    maxRequests = 1
  } else {
    intervalMinutes = Number(input.intervalMinutes)
    if (!PERIODIC_INTERVALS.includes(intervalMinutes)) {
      throw new Error(pick("请选择支持的追踪频率。", "Choose a supported tracking frequency.", ctx))
    }
    maxRequests = Number(input.maxRequests)
    if (!Number.isInteger(maxRequests) || maxRequests < 2 || maxRequests > 48) {
      throw new Error(pick("周期追踪的总请求上限须为 2–48 的整数。", "A periodic tracker needs a total request cap from 2 to 48.", ctx))
    }
  }
  const expiresAt = validateExpiry(input.expiresAt, now, ctx, "literature")
  const firstDelayMs = (mode === "once" ? startDelayMinutes : intervalMinutes) * 60_000
  if (expiresAt <= now + firstDelayMs) {
    throw new Error(pick("有效期须晚于首次执行时间，否则不会发出请求。", "The expiry must follow the first run, otherwise no request can be made.", ctx))
  }
  const task = existing || baseTask("literature", now)
  Object.assign(task, {
    provider,
    query,
    maxResults,
    mode,
    intervalMinutes,
    startDelayMinutes,
    maxRequests,
    requestsUsed: 0,
    expiresAt,
    enabled: true,
    paused: false,
    missedAt: null,
    nextDueAt: now + firstDelayMs,
    lastAttemptAt: null,
    lastRun: null,
    lastRunAt: null,
    lastRunStatus: "",
    seenIds: existing && existing.provider === provider && existing.query === query ? Array.isArray(existing.seenIds) ? existing.seenIds.slice(0, MAX_SEEN) : [] : [],
    authorizedAt: null,
    updatedAt: now,
  })
  const confirmed = await confirmLiterature(ctx, task, Boolean(existing))
  if (confirmed !== true) {
    throw new Error(pick("未确认，公开文献追踪没有保存或发送任何请求。", "Not confirmed. No public literature tracking was saved or requested.", ctx))
  }
  await ensureCurrent(ctx)
  task.authorizedAt = now
  task.revision = (existing?.revision || 0) + 1
  if (!existing) state.tasks.push(task)
  return task
}

function addNotice(state, notice) {
  state.notices.unshift(notice)
  if (state.notices.length > MAX_NOTICES) state.notices.length = MAX_NOTICES
}

function deliverNotice(ctx, notice) {
  try {
    if (typeof ctx.onScheduleNotice === "function") {
      const result = ctx.onScheduleNotice(publicNotice(notice))
      if (result && typeof result.catch === "function") result.catch(() => {})
      return
    }
    if (ctx.win && typeof ctx.win.isDestroyed === "function" && !ctx.win.isDestroyed()) {
      const contents = ctx.win.webContents
      if (contents && (typeof contents.isDestroyed !== "function" || !contents.isDestroyed())) {
        contents.send?.("lab:schedule-notice", publicNotice(notice))
      }
    }
  } catch {
    // The persisted inbox remains available if a window is closing.
  }
}

async function executeLocal(task, ctx, now, stopped) {
  let snapshot
  await ensureCurrent(ctx)
  try {
    snapshot = await readSnapshot(ctx)
  } catch {
    task.lastRunAt = now
    task.lastRunStatus = "unavailable"
    task.nextDueAt = advanceLocal(task, now)
    task.updatedAt = now
    task.revision += 1
    return { notice: null, changed: true }
  }
  if (stopped()) return { notice: null, changed: false }
  if (task.kind === "weekly") {
    const notice = localReportNotice(task, snapshot, now, ctx)
    task.lastRunAt = now
    task.lastRunStatus = "ok"
    task.nextDueAt = advanceLocal(task, now)
    task.updatedAt = now
    task.revision += 1
    return { notice, changed: true }
  }
  const scope = Array.isArray(task.scopeClaimIds) ? task.scopeClaimIds : null
  const rows = normalizedEvidence(snapshot).filter((row) => !scope || scope.includes(row.value.claimId))
  const current = new Map(rows.map((row) => [row.key, row.value]))
  const previous = baselineMap(task.baseline)
  const changes = compareMaterials(previous, current)
  task.baseline = baselineEntries(rows)
  task.lastRunAt = now
  task.lastRunStatus = changes.length > 0 ? "changed" : "unchanged"
  task.nextDueAt = advanceLocal(task, now)
  task.updatedAt = now
  task.revision += 1
  return { notice: changes.length > 0 ? materialsNotice(task, changes, now, ctx) : null, changed: true }
}

function advanceLocal(task, now) {
  const next =
    task.kind === "weekly"
      ? nextWeekly(now, task.weekday, task.hour, task.minute)
      : now + task.intervalMinutes * 60_000
  return finiteTime(task.expiresAt) !== null && next >= task.expiresAt ? null : next
}

async function executeLiteratureAttempt(task, state, ctx, now, controller, stopped, runtimeKey) {
  const originalRevision = task.revision
  const requestUsed = task.requestsUsed + 1
  task.requestsUsed = requestUsed
  task.lastAttemptAt = now
  task.nextDueAt = null
  task.updatedAt = now
  task.revision = originalRevision + 1
  await saveState(ctx, state)
  if (stopped()) return

  const fetchImpl =
    typeof ctx?.fetch === "function"
      ? ctx.fetch
      : typeof ctx?.fetchImpl === "function"
        ? ctx.fetchImpl
        : globalThis.fetch
  let items = null
  let failure = ""
  if (typeof fetchImpl !== "function") {
    failure = "network"
  } else {
    let timeoutSignal
    try {
      timeoutSignal = typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(FETCH_TIMEOUT_MS) : undefined
    } catch {
      timeoutSignal = undefined
    }
    const signal =
      timeoutSignal && typeof AbortSignal?.any === "function"
        ? AbortSignal.any([controller.signal, timeoutSignal])
        : controller.signal
    try {
      const response = await fetchImpl(literatureRequestUrl(task), {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": "SciNexus-Desktop-Lab-Schedule/0.1",
        },
        credentials: "omit",
        redirect: "error",
        signal,
      })
      if (!response || typeof response.text !== "function") {
        failure = "invalid"
      } else {
        const text = await response.text()
        if (responseTooLarge(text)) {
          failure = "oversized"
        } else if (!response.ok) {
          failure = response.status === 429 ? "limited" : "http"
        } else {
          try {
            items = parseLiterature(task.provider, JSON.parse(text)).slice(0, task.maxResults)
          } catch {
            failure = "invalid"
          }
        }
      }
    } catch (error) {
      failure = error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout-or-aborted" : "network"
    }
  }
  if (stopped()) return

  let latest
  try {
    await ensureCurrent(ctx)
    latest = await loadState(ctx)
  } catch {
    return
  }
  if (stopped()) return
  const live = latest.tasks.find((item) => item.id === task.id)
  if (
    !live ||
    live.kind !== "literature" ||
    live.revision !== originalRevision + 1 ||
    live.enabled !== true ||
    live.paused === true ||
    live.requestsUsed !== requestUsed ||
    live.provider !== task.provider ||
    live.query !== task.query ||
    finiteTime(live.expiresAt) === null ||
    nowOf(ctx) >= live.expiresAt
  ) {
    return
  }
  const finishedAt = nowOf(ctx)
  const previousSeen = new Set(Array.isArray(live.seenIds) ? live.seenIds : [])
  let newItems = []
  let notice = null
  if (failure) {
    live.lastRun = { at: finishedAt, status: "error", error: failure, found: 0, newCount: 0 }
    live.lastRunStatus = "error"
  } else {
    const allIds = new Set(previousSeen)
    newItems = items.filter((item) => !allIds.has(item.id))
    for (const item of newItems) allIds.add(item.id)
    live.seenIds = [...allIds].slice(-MAX_SEEN)
    live.lastRun = {
      at: finishedAt,
      status: "ok",
      found: items.length,
      newCount: newItems.length,
      error: "",
    }
    live.lastRunStatus = "ok"
    if (newItems.length > 0) {
      const providerName = PROVIDER_INFO[live.provider].name
      notice = createNotice(live, finishedAt, {
        title: pick(
          `${providerName} 公开文献追踪：新增 ${newItems.length} 条记录`,
          `${providerName} public literature tracker: ${newItems.length} new record${newItems.length === 1 ? "" : "s"}`,
          ctx,
        ),
        body: pick(
          "仅列出免费元数据接口返回的题录，不表示全文已读、文献相关或结论成立；未下载全文，也未调用 AI。",
          "Public bibliographic metadata only. Full text was not read or downloaded, relevance is not assessed, and conclusions are not verified. No AI was used.",
          ctx,
        ),
        providerName,
        query: live.query,
        firstRun: previousSeen.size === 0,
        results: newItems,
      })
      addNotice(latest, notice)
    }
  }
  live.lastRunAt = finishedAt
  live.updatedAt = finishedAt
  live.revision += 1
  const remaining = live.maxRequests - live.requestsUsed
  if (
    !live.missedAt &&
    live.enabled === true &&
    live.mode === "periodic" &&
    remaining > 0 &&
    finishedAt + live.intervalMinutes * 60_000 < live.expiresAt
  ) {
    live.nextDueAt = finishedAt + live.intervalMinutes * 60_000
  } else {
    live.nextDueAt = null
  }
  await saveState(ctx, latest)
  if (notice && !stopped()) deliverNotice(ctx, notice)
  runtimes.get(runtimeKey)?.wake?.()
}

function normalizeDueTasks(state, ctx, now, startup) {
  let mutated = false
  for (const task of state.tasks) {
    const status = effectiveStatus(task, now)
    if (status !== "active") {
      if (task.nextDueAt !== null && (status === "expired" || status === "paused" || status === "exhausted" || status === "missed")) {
        task.nextDueAt = null
        mutated = true
      }
      continue
    }
    if (finiteTime(task.nextDueAt) === null) {
      if (task.kind === "literature") {
        if (task.mode === "periodic" && task.requestsUsed < task.maxRequests) {
          task.nextDueAt = now + task.intervalMinutes * 60_000
          if (task.nextDueAt >= task.expiresAt) task.nextDueAt = null
          mutated = true
        } else {
          task.nextDueAt = now + (task.startDelayMinutes || 1) * 60_000
          if (task.nextDueAt >= task.expiresAt) task.nextDueAt = null
          mutated = true
        }
      } else {
        const next = advanceLocal(task, now)
        if (next !== task.nextDueAt) {
          task.nextDueAt = next
          mutated = true
        }
      }
    }
  }
  return mutated
}

async function runRuntimeTick(runtime) {
  const { ctx, isStopped, firstTick, setFirstDone } = runtime
  if (isStopped()) return
  if (ctx.win && typeof ctx.win.isDestroyed === "function" && ctx.win.isDestroyed()) {
    runtime.stop()
    return
  }
  if (typeof ctx.assertCurrent === "function") {
    try {
      await ctx.assertCurrent()
    } catch {
      runtime.stop()
      return
    }
  }
  runtime.checkActive()
  if (isStopped()) return
  if (typeof ctx.isActive === "function" && ctx.isActive() !== true) {
    runtime.scheduleIn(30_000)
    return
  }
  const startup = firstTick()
  const now = nowOf(ctx)
  let state
  try {
    state = await loadState(ctx)
  } catch {
    runtime.scheduleIn(30_000)
    return
  }
  if (isStopped()) return
  let changed = normalizeDueTasks(state, ctx, now, startup)
  const due = state.tasks.filter((task) => {
    if (effectiveStatus(task, now) !== "active") return false
    const dueAt = finiteTime(task.nextDueAt)
    return dueAt !== null && dueAt <= now
  })
  if (startup) setFirstDone()
  const pendingNotices = []

  for (const task of due) {
    if (isStopped()) break
    if (ctx.win && typeof ctx.win.isDestroyed === "function" && ctx.win.isDestroyed()) {
      runtime.stop()
      break
    }
    if (typeof ctx.isActive === "function" && ctx.isActive() !== true) {
      runtime.scheduleIn(30_000)
      return
    }
    const liveNow = nowOf(ctx)
    const status = effectiveStatus(task, liveNow)
    const dueAt = finiteTime(task.nextDueAt)
    if (status !== "active" || dueAt === null) continue
    if (liveNow < dueAt) continue
    if (startup || liveNow - dueAt > LATE_GRACE_MS) {
      // Never replay a missed slot. Advance from now, without running.
      if (task.kind === "literature") {
        task.lastRun = { at: liveNow, status: "missed", error: "", found: 0, newCount: 0 }
        task.lastRunStatus = "missed"
        if (task.mode === "once") {
          task.enabled = false
          task.missedAt = liveNow
          task.nextDueAt = null
        } else {
          task.nextDueAt = liveNow + task.intervalMinutes * 60_000
          if (task.nextDueAt >= task.expiresAt) task.nextDueAt = null
        }
      } else {
        task.nextDueAt = advanceLocal(task, liveNow)
        task.lastRunStatus = "missed"
        task.lastRunAt = liveNow
      }
      task.updatedAt = liveNow
      task.revision += 1
      changed = true
      continue
    }
    try {
      await ensureCurrent(ctx)
      if (isStopped()) break
      if (task.kind !== "literature") {
        const result = await executeLocal(task, ctx, liveNow, isStopped)
        if (result.changed) {
          changed = true
          if (result.notice) {
            addNotice(state, result.notice)
            pendingNotices.push(result.notice)
          }
        }
      } else {
        // Persist any local due-task changes before reserving a public request.
        if (changed) {
          await saveState(ctx, state)
          changed = false
          for (const notice of pendingNotices) deliverNotice(ctx, notice)
          pendingNotices.length = 0
        }
        const controller = new AbortController()
        runtime.setController(controller)
        await executeLiteratureAttempt(task, state, ctx, liveNow, controller, isStopped, ctx.id)
        runtime.setController(null)
        return
      }
    } catch {
      runtime.stop()
      return
    }
  }
  if (changed && !isStopped()) {
    try {
      await ensureCurrent(ctx)
      if (!isStopped()) await saveState(ctx, state)
    } catch {
      runtime.stop()
      return
    }
  }
  if (isStopped()) return
  for (const notice of pendingNotices) deliverNotice(ctx, notice)
  const next = state.tasks
    .filter((item) => effectiveStatus(item, nowOf(ctx)) === "active" && finiteTime(item.nextDueAt) !== null)
    .map((item) => item.nextDueAt)
    .sort((a, b) => a - b)[0]
  if (finiteTime(next) !== null) runtime.scheduleAt(next)
}

export function start(ctx) {
  const id = ctx?.id
  if (typeof id !== "string" || !id) return () => {}
  const previous = runtimes.get(id)
  if (previous) previous.stop()

  let stopped = false
  let timer = null
  let ticking = false
  let again = false
  let first = true
  let controller = null
  const setTimer = (delay) => {
    if (stopped) return
    if (timer != null) timerClear(ctx, timer)
    timer = timerSet(ctx, () => void invokeTick(), Math.max(0, Math.min(MAX_TIMER_MS, Math.floor(delay))))
  }
  const runtime = {
    stop() {
      if (stopped) return
      stopped = true
      if (timer != null) timerClear(ctx, timer)
      timer = null
      try {
        controller?.abort()
      } catch {}
      controller = null
      if (runtimes.get(id) === runtime) runtimes.delete(id)
    },
    wake() {
      if (stopped) return
      if (ticking) {
        again = true
        return
      }
      setTimer(0)
    },
    scheduleAt(target) {
      if (stopped) return
      const delay = Math.max(0, target - nowOf(ctx))
      setTimer(delay)
    },
    scheduleIn(delay) {
      if (stopped) return
      setTimer(delay)
    },
    checkActive() {},
    setController(next) {
      controller = next
    },
    ctx,
    isStopped: () => stopped,
    firstTick: () => first,
    setFirstDone: () => {
      first = false
    },
  }
  runtimes.set(id, runtime)
  const invokeTick = async () => {
    if (stopped) return
    timer = null
    if (ticking) {
      again = true
      return
    }
    ticking = true
    try {
      await runRuntimeTick(runtime)
    } finally {
      ticking = false
      if (!stopped && again) {
        again = false
        setTimer(0)
      }
    }
  }
  setTimer(0)
  return runtime.stop
}

export async function handle(action, payload, ctx) {
  if (!ctx || typeof ctx.read !== "function" || typeof ctx.write !== "function") {
    throw new Error(pick("调度存储不可用。", "Schedule storage is unavailable.", ctx))
  }
  const now = nowOf(ctx)
  const state = await loadState(ctx)
  let touched = false
  switch (action) {
    case "schedule.status":
      return publicView(ctx, state, now)
    case "schedule.save": {
      const kind = payload?.task?.kind
      if (kind === "weekly") await saveWeekly(state, payload, ctx, now)
      else if (kind === "materials") await saveMaterials(state, payload, ctx, now)
      else if (kind === "literature") await saveLiterature(state, payload, ctx, now)
      else throw new Error(pick("未知的定时设置类型。", "Unknown schedule kind.", ctx))
      touched = true
      break
    }
    case "schedule.pause": {
      const task = findTask(state, taskId(payload?.id), ctx)
      if (effectiveStatus(task, now) === "active") {
        task.paused = true
        task.nextDueAt = null
        task.revision += 1
        task.updatedAt = now
        touched = true
      }
      break
    }
    case "schedule.resume": {
      const task = findTask(state, taskId(payload?.id), ctx)
      const status = effectiveStatus(task, now)
      if (status === "expired") {
        throw new Error(pick("设置已过期，请调整有效期后重新保存。", "This schedule expired. Choose a new expiry and save it again.", ctx))
      }
      if (status === "exhausted" || status === "missed") {
        throw new Error(pick("此授权已用完或已错过，请重新授权。", "This authorization was used or missed. Authorize it again.", ctx))
      }
      if (task.paused) {
        if (task.kind === "literature") {
          const trial = {
            ...task,
            paused: false,
            nextDueAt:
              task.mode === "once"
                ? now + (task.startDelayMinutes || 1) * 60_000
                : now + task.intervalMinutes * 60_000,
          }
          if (trial.nextDueAt >= task.expiresAt) {
            throw new Error(pick("剩余有效期不足以安排下一次执行，请重新授权。", "Not enough validity remains for another run. Authorize it again.", ctx))
          }
          const confirmed = await confirmLiterature(ctx, trial, true)
          if (confirmed !== true) {
            throw new Error(pick("未确认，追踪保持暂停。", "Not confirmed; the tracker remains paused.", ctx))
          }
          await ensureCurrent(ctx)
          // Reload so a pause, revoke or edit during confirmation is not overwritten.
          const latest = await loadState(ctx)
          const live = findTask(latest, task.id, ctx)
          const confirmedAt = nowOf(ctx)
          const nextDueAt =
            live.mode === "once"
              ? confirmedAt + (live.startDelayMinutes || 1) * 60_000
              : confirmedAt + live.intervalMinutes * 60_000
          if (!live.paused || live.revision !== task.revision || effectiveStatus(live, confirmedAt) !== "paused") {
            throw new Error(pick("设置在确认期间已变化，请刷新后再试。", "The schedule changed during confirmation. Refresh and try again.", ctx))
          }
          if (nextDueAt >= live.expiresAt) {
            throw new Error(pick("剩余有效期不足以安排下一次执行，请重新授权。", "Not enough validity remains for another run. Authorize it again.", ctx))
          }
          live.paused = false
          live.enabled = true
          live.nextDueAt = nextDueAt
          live.revision += 1
          live.updatedAt = confirmedAt
          Object.assign(state, latest)
        } else {
          task.paused = false
          task.enabled = true
          task.missedAt = null
          task.nextDueAt = advanceLocal(task, now)
          task.revision += 1
          task.updatedAt = now
        }
        touched = true
      }
      break
    }
    case "schedule.revoke": {
      const task = findTask(state, taskId(payload?.id), ctx)
      state.tasks = state.tasks.filter((item) => item.id !== task.id)
      touched = true
      break
    }
    case "schedule.ack": {
      const id = typeof payload?.id === "string" ? payload.id : ""
      let changed = false
      for (const notice of state.notices) {
        if (!notice.read && (!id || notice.id === id)) {
          notice.read = true
          changed = true
        }
      }
      if (changed) touched = true
      break
    }
    case "schedule.clearNotices": {
      const before = state.notices.length
      state.notices = state.notices.filter((notice) => notice.read !== true)
      if (state.notices.length !== before) touched = true
      break
    }
    default:
      throw new Error(pick("未知的提醒操作。", "Unknown schedule action.", ctx))
  }
  if (touched) {
    await ensureCurrent(ctx)
    await saveState(ctx, state)
    runtimes.get(ctx.id)?.wake()
  }
  return publicView(ctx, state, nowOf(ctx))
}
