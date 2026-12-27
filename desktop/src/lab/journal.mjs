import { randomUUID } from "node:crypto"
import path from "node:path"
import { normalizeRelativePath } from "../center/research-store.mjs"

const STORE_KEY = "journal_events"
const MAX_EVENTS = 1000
const MAX_FILES = 32
const ACTORS = new Set(["user", "assistant", "worker"])
const STATUSES = new Set(["done", "failed", "pending", "skipped", "stopped", "unknown"])
const TERMINAL_STATUSES = new Set(["done", "failed", "skipped", "stopped"])
const BIDI_CHARS = /[\u202a-\u202e\u2066-\u2069]/g
const CONTROL_CHARS = /[\x00-\x1f\x7f]/g
const INTERNAL_MARKER = /^(?:【OSE [a-f0-9]{64}】|【OSE→[^\s】]+】\s*)+/
const PRIVATE_KEY_BLOCK = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi
const URL_CREDENTIALS = /([a-z][a-z0-9+.-]*:\/\/)([^/\s:@?#]+):([^/\s@?#]+)@/gi
const AUTH_HEADER = /\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi
const SECRET_KV = /\b(api[_-]?key|secret|token|password|passwd|pwd|authorization|cookie|set-cookie|client[_-]?secret|private[_-]?key|access[_-]?key|refresh[_-]?token|session[_-]?token)\b(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}\]]+)/gi
const TOKEN_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{12,}\b/g,
  /\bghp_[A-Za-z0-9]{16,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{16,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
]
const HOME_PATH_WIN = /([A-Za-z]:[\\/]+Users[\\/]+)([^\\/\s"']+)/gi
const HOME_PATH_UNIX = /(\/(?:Users|home)\/)([^/\s"']+)/g
const EXCLUDED_RECIPE_ACTIONS = [
  /^authority\./i,
  /^versions\.restore/i,
  /^review\./i,
  /^core\.(?:detach|relocate|choose|current|settings|copy|fill)$/i,
  /^ledger\.import$/i,
  /(?:^|[._\-/])(?:install|delete|remove|drop|rm|chmod|sudo|exec|shell|terminal)(?:$|[._\-/])/i,
]

const locks = new Map()

function isZh(ctx) {
  if (typeof ctx?.zh === "boolean") return ctx.zh
  try {
    return ctx?.settings?.()?.language !== "en"
  } catch {
    return true
  }
}

function say(zh, zhText, enText) {
  return zh ? zhText : enText
}

function lockKey(ctx) {
  return [ctx?.stateDir || "", ctx?.dir || "", ctx?.id || "", ctx?.root || ""].join("\0")
}

function withLock(key, operation) {
  const previous = locks.get(key) ?? Promise.resolve()
  const current = previous.then(operation, operation)
  locks.set(key, current)
  const cleanup = () => {
    if (locks.get(key) === current) locks.delete(key)
  }
  current.then(cleanup, cleanup)
  return current
}

function redactString(value) {
  let text = value
    .replace(INTERNAL_MARKER, "")
    .replace(BIDI_CHARS, "")
    .replace(PRIVATE_KEY_BLOCK, "[REDACTED_PRIVATE_KEY]")
    .replace(URL_CREDENTIALS, "$1[REDACTED]:[REDACTED]@")
    .replace(AUTH_HEADER, "$1 [REDACTED]")
    .replace(SECRET_KV, "$1$2[REDACTED]")
  for (const pattern of TOKEN_PATTERNS) {
    text = text.replace(pattern, "[REDACTED]")
  }
  return text
    .replace(HOME_PATH_WIN, "$1[USER]")
    .replace(HOME_PATH_UNIX, "$1[USER]")
    .replace(CONTROL_CHARS, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function cleanText(value, limit) {
  if (typeof value !== "string") return ""
  const cleaned = redactString(value)
  return cleaned.length > limit ? cleaned.slice(0, limit) + "…" : cleaned
}

function cleanIdentifier(value, limit = 120) {
  if (typeof value !== "string") return ""
  const cleaned = redactString(value)
  if (!cleaned) return ""
  return cleaned.length > limit ? cleaned.slice(0, limit) : cleaned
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

function sanitizeFiles(files, root) {
  if (!Array.isArray(files)) return []
  const normRoot = normalizeDirectory(root)
  const result = []
  const seen = new Set()
  for (const raw of files) {
    if (typeof raw !== "string") continue
    const stripped = raw.replace(BIDI_CHARS, "").replace(CONTROL_CHARS, "").trim()
    if (!stripped || stripped.includes("?")) continue
    let relative = ""
    if (path.isAbsolute(stripped) || /^[A-Za-z]:[\\/]/.test(stripped) || stripped.startsWith("/")) {
      if (!normRoot) continue
      const normFile = normalizeDirectory(stripped)
      if (!normFile.startsWith(normRoot + "/")) continue
      relative = normFile.slice(normRoot.length + 1)
    } else {
      try {
        relative = normalizeRelativePath(stripped)
      } catch {
        continue
      }
    }
    if (!relative || relative === "." || relative.startsWith("../") || relative.includes("/../")) continue
    const clean = redactString(relative.replaceAll("\\", "/"))
    if (!clean || clean.length > 240 || seen.has(clean)) continue
    seen.add(clean)
    result.push(clean)
    if (result.length >= MAX_FILES) break
  }
  return result
}

function toMs(value, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : fallback
}

function isJournalSelfAction(event) {
  const action = typeof event?.action === "string" ? event.action.trim().toLowerCase() : ""
  return action === "journal" || action.startsWith("journal.")
}

function normalizeEvent(raw, ctx, now = Date.now()) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}
  const hasExplicitId = typeof source.id === "string" && source.id.trim().length > 0
  const hasExplicitAt = typeof source.at === "number" && Number.isFinite(source.at) && source.at >= 0
  const actor = ACTORS.has(source.actor) ? source.actor : "user"
  const status = STATUSES.has(source.status) ? source.status : "unknown"
  const action = cleanIdentifier(source.action, 100) || "unknown"
  const page = cleanIdentifier(source.page, 64)
  const runId = cleanIdentifier(source.runId, 100)
  const title = cleanText(source.title, 160) || action
  const detail = cleanText(source.detail, 320)
  const durationMs = toMs(source.durationMs, 0)
  const files = sanitizeFiles(source.files, ctx?.root)
  const id = hasExplicitId ? cleanIdentifier(source.id, 120) || `evt_${randomUUID()}` : `evt_${randomUUID()}`
  const at = hasExplicitAt ? Math.trunc(source.at) : now

  const event = { id, runId, at, actor, action, page, title, status, detail, durationMs, files }
  const model = cleanIdentifier(source.model, 140)
  const effort = cleanIdentifier(source.effort, 64)
  const sessionID = cleanIdentifier(source.sessionID, 120)
  const claimId = cleanIdentifier(source.claimId, 120)
  const commandId = cleanIdentifier(source.commandId, 120)
  if (model) event.model = model
  if (effort) event.effort = effort
  if (sessionID) event.sessionID = sessionID
  if (claimId) event.claimId = claimId
  if (commandId) event.commandId = commandId

  return { event, hasExplicitId, hasExplicitAt }
}

function cloneEvent(event) {
  return {
    ...event,
    files: Array.isArray(event.files) ? [...event.files] : [],
  }
}

function sortDesc(events) {
  return events.sort((left, right) => (right.at - left.at) || right.id.localeCompare(left.id))
}

function sortAsc(events) {
  return events.sort((left, right) => (left.at - right.at) || left.id.localeCompare(right.id))
}

async function readEvents(ctx) {
  if (typeof ctx?.read !== "function") return []
  const stored = await ctx.read(STORE_KEY, { version: 1, events: [] })
  const list = Array.isArray(stored)
    ? stored
    : (stored && typeof stored === "object" && Array.isArray(stored.events) ? stored.events : [])
  const normalized = []
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue
    normalized.push(normalizeEvent(item, ctx, 0).event)
  }
  return sortDesc(normalized)
}

function exactReplayMatch(existing, incoming) {
  return existing.at === incoming.at &&
    existing.actor === incoming.actor &&
    existing.action === incoming.action &&
    existing.page === incoming.page &&
    existing.runId === incoming.runId &&
    existing.status === incoming.status &&
    existing.title === incoming.title &&
    existing.detail === incoming.detail &&
    (existing.claimId || "") === (incoming.claimId || "") &&
    (existing.sessionID || "") === (incoming.sessionID || "") &&
    existing.files.join("\0") === incoming.files.join("\0")
}

function mergeEvent(existing, incoming) {
  const keepExistingStatus = TERMINAL_STATUSES.has(existing.status) && !TERMINAL_STATUSES.has(incoming.status)
  if (keepExistingStatus || (existing.status === incoming.status && TERMINAL_STATUSES.has(existing.status))) {
    return { changed: false, event: existing }
  }
  const merged = {
    ...existing,
    at: Math.max(existing.at, incoming.at),
    page: incoming.page || existing.page,
    title: incoming.title || existing.title,
    status: incoming.status,
    detail: incoming.detail || existing.detail,
    durationMs: incoming.durationMs > 0 ? incoming.durationMs : existing.durationMs,
    files: [...new Set([...existing.files, ...incoming.files])].slice(0, MAX_FILES),
  }
  for (const key of ["model", "effort", "sessionID", "claimId", "commandId"]) {
    const value = incoming[key] || existing[key]
    if (value) merged[key] = value
  }
  const changed = merged.status !== existing.status ||
    merged.at !== existing.at ||
    merged.detail !== existing.detail ||
    merged.durationMs !== existing.durationMs ||
    merged.files.length !== existing.files.length ||
    merged.page !== existing.page ||
    merged.title !== existing.title ||
    merged.model !== existing.model ||
    merged.effort !== existing.effort
  return { changed, event: merged }
}

export async function record(ctx, rawEvent) {
  if (!rawEvent || typeof rawEvent !== "object" || Array.isArray(rawEvent)) return null
  if (isJournalSelfAction(rawEvent)) return null
  if (typeof ctx?.read !== "function" || typeof ctx?.write !== "function") {
    throw new Error(say(isZh(ctx), "缺少项目存储上下文。", "Missing project storage context."))
  }
  await ctx?.assertCurrent?.()
  const key = lockKey(ctx)
  return withLock(key, async () => {
    await ctx?.assertCurrent?.()
    const events = await readEvents(ctx)
    const { event: incoming, hasExplicitId, hasExplicitAt } = normalizeEvent(rawEvent, ctx)

    let matchIndex = -1
    if (hasExplicitId) {
      matchIndex = events.findIndex(item => item.id === incoming.id)
    }
    if (matchIndex === -1 && incoming.commandId) {
      matchIndex = events.findIndex(item =>
        item.commandId === incoming.commandId &&
        item.action === incoming.action &&
        item.actor === incoming.actor &&
        item.runId === incoming.runId)
    }
    if (matchIndex === -1 && !hasExplicitId && !incoming.commandId && hasExplicitAt) {
      matchIndex = events.findIndex(item => exactReplayMatch(item, incoming))
      if (matchIndex !== -1) return cloneEvent(events[matchIndex])
    }

    if (matchIndex !== -1) {
      const { changed, event: merged } = mergeEvent(events[matchIndex], incoming)
      if (!changed) return cloneEvent(events[matchIndex])
      events[matchIndex] = merged
      sortDesc(events)
      await ctx?.assertCurrent?.()
      await ctx.write(STORE_KEY, { version: 1, events: events.slice(0, MAX_EVENTS) })
      return cloneEvent(merged)
    }

    events.push(incoming)
    sortDesc(events)
    const trimmed = events.slice(0, MAX_EVENTS)
    await ctx?.assertCurrent?.()
    await ctx.write(STORE_KEY, { version: 1, events: trimmed })
    return cloneEvent(incoming)
  })
}

function formatTime(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "-"
  return new Date(ms).toISOString().replace("T", " ").slice(0, 19) + " UTC"
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "-"
  if (ms < 1000) return `${Math.trunc(ms)} ms`
  return `${(ms / 1000).toFixed(2)} s`
}

function escapeCell(value) {
  const text = typeof value === "string" ? value : String(value ?? "")
  return text.replace(/[\r\n]+/g, " ").replaceAll("|", "\\|").trim() || "-"
}

function actorLabel(actor, zh) {
  if (actor === "user") return say(zh, "用户", "User")
  if (actor === "assistant") return say(zh, "主体 AI", "Assistant AI")
  return say(zh, "协作子体", "Worker")
}

function statusLabel(status, zh) {
  const labels = {
    done: say(zh, "已完成", "Done"),
    failed: say(zh, "失败", "Failed"),
    pending: say(zh, "待确认", "Pending"),
    skipped: say(zh, "已跳过", "Skipped"),
    stopped: say(zh, "已停止", "Stopped"),
    unknown: say(zh, "未知", "Unknown"),
  }
  return labels[status] || status
}

function safeSlug(value) {
  const cleaned = String(value ?? "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
  return cleaned || "run"
}

function filterEvents(events, payload) {
  const hasRunFilter = typeof payload?.runId === "string"
  const targetRun = hasRunFilter ? payload.runId.trim() : ""
  const actorFilter = ACTORS.has(payload?.actor) ? payload.actor : ""
  const statusFilter = STATUSES.has(payload?.status) ? payload.status : ""
  let result = events.filter(event => {
    if (hasRunFilter && event.runId !== targetRun) return false
    if (actorFilter && event.actor !== actorFilter) return false
    if (statusFilter && event.status !== statusFilter) return false
    return true
  })
  if (Number.isSafeInteger(payload?.limit) && payload.limit > 0) {
    result = result.slice(0, Math.min(payload.limit, MAX_EVENTS))
  }
  return result
}

function buildTable(events, zh) {
  if (!events.length) {
    return say(zh, "暂无记录。", "No records.")
  }
  const header = zh
    ? "| 时间 | 主体 | 状态 | 动作 | 页面 | 标题 | 耗时 | 文件 | 备注 |"
    : "| Time | Actor | Status | Action | Page | Title | Duration | Files | Detail |"
  const sep = "| --- | --- | --- | --- | --- | --- | --- | --- | --- |"
  const rows = events.map(event => {
    const notes = []
    if (event.runId) notes.push(`runId=${event.runId}`)
    else notes.push(say(zh, "手动（无 runId）", "Manual (no runId)"))
    if (event.model || event.effort) {
      const missing = say(zh, "未返回", "Not returned")
      notes.push(`${say(zh, "模型", "model")}=${event.model || missing}`)
      notes.push(`${say(zh, "档位", "effort")}=${event.effort || missing}`)
    }
    if (event.sessionID) notes.push(`session=${event.sessionID}`)
    if (event.claimId) notes.push(`claim=${event.claimId}`)
    if (event.commandId) notes.push(`cmd=${event.commandId}`)
    if (event.detail) notes.push(event.detail)
    const filesText = event.files.length ? event.files.map(file => `\`${file}\``).join(", ") : "-"
    return `| ${[
      escapeCell(formatTime(event.at)),
      escapeCell(actorLabel(event.actor, zh)),
      escapeCell(statusLabel(event.status, zh)),
      `\`${escapeCell(event.action)}\``,
      escapeCell(event.page),
      escapeCell(event.title),
      escapeCell(formatDuration(event.durationMs)),
      escapeCell(filesText),
      escapeCell(notes.join(" · ")),
    ].join(" | ")} |`
  })
  return [header, sep, ...rows].join("\n")
}

function buildMarkdown(events, ctx, runFilter) {
  const zh = isZh(ctx)
  const scopeText = runFilter === null
    ? say(zh, "全部记录", "All records")
    : (runFilter === ""
      ? say(zh, "手动操作（无 runId）", "Manual operations (no runId)")
      : `${say(zh, "运行批次", "Run")} \`${escapeCell(runFilter)}\``)
  const projectName = cleanText(ctx?.name || "", 120) || say(zh, "未命名项目", "Untitled project")
  const byActor = { user: 0, assistant: 0, worker: 0 }
  const byStatus = { done: 0, failed: 0, pending: 0, skipped: 0, stopped: 0, unknown: 0 }
  for (const event of events) {
    byActor[event.actor] = (byActor[event.actor] ?? 0) + 1
    byStatus[event.status] = (byStatus[event.status] ?? 0) + 1
  }
  const userEvents = events.filter(event => event.actor === "user")
  const aiEvents = events.filter(event => event.actor !== "user")

  const lines = [
    zh ? "# 工作回执与时间线导出" : "# Journal Receipts & Timeline Export",
    "",
    `- ${say(zh, "项目", "Project")}: ${escapeCell(projectName)}`,
    `- ${say(zh, "范围", "Scope")}: ${scopeText}`,
    `- ${say(zh, "导出时间", "Exported at")}: ${formatTime(Date.now())}`,
    `- ${say(zh, "隐私说明", "Privacy")}: ${say(zh, "已自动脱敏，仅含元数据与操作摘要，不含正文或凭据。", "Automatically redacted metadata and summaries only; no content bodies or credentials.")}`,
    "",
    zh ? "## 统计概览" : "## Summary",
    "",
    zh ? "| 维度 | 分类 | 数量 |" : "| Dimension | Category | Count |",
    "| --- | --- | --- |",
    `| ${say(zh, "主体", "Actor")} | ${actorLabel("user", zh)} | ${byActor.user} |`,
    `| ${say(zh, "主体", "Actor")} | ${actorLabel("assistant", zh)} | ${byActor.assistant} |`,
    `| ${say(zh, "主体", "Actor")} | ${actorLabel("worker", zh)} | ${byActor.worker} |`,
    `| ${say(zh, "状态", "Status")} | ${statusLabel("done", zh)} | ${byStatus.done} |`,
    `| ${say(zh, "状态", "Status")} | ${statusLabel("failed", zh)} | ${byStatus.failed} |`,
    `| ${say(zh, "状态", "Status")} | ${statusLabel("pending", zh)} | ${byStatus.pending} |`,
    `| ${say(zh, "状态", "Status")} | ${statusLabel("skipped", zh)} | ${byStatus.skipped} |`,
    `| ${say(zh, "状态", "Status")} | ${statusLabel("stopped", zh)} | ${byStatus.stopped} |`,
    `| ${say(zh, "状态", "Status")} | ${statusLabel("unknown", zh)} | ${byStatus.unknown} |`,
    "",
    zh ? "## 用户操作（倒序）" : "## User Operations (Newest First)",
    "",
    buildTable(userEvents, zh),
    "",
    zh ? "## AI 与协作子体操作（倒序）" : "## AI & Worker Operations (Newest First)",
    "",
    buildTable(aiEvents, zh),
    "",
  ]
  return lines.join("\n")
}

function isExcludedFromRecipe(action) {
  return EXCLUDED_RECIPE_ACTIONS.some(pattern => pattern.test(action))
}

function buildRecipe(events, payload, ctx) {
  const zh = isZh(ctx)
  const hasRunId = typeof payload?.runId === "string" && payload.runId.trim().length > 0
  const targetRun = hasRunId ? payload.runId.trim() : ""
  const sessionFilter = typeof payload?.sessionID === "string" && payload.sessionID.trim() ? payload.sessionID.trim() : ""

  const scoped = sortAsc(events.filter(event => {
    if (hasRunId) {
      if (event.runId !== targetRun) return false
    } else if (event.runId !== "") {
      return false
    }
    if (sessionFilter && (event.sessionID || "") !== sessionFilter) return false
    return true
  }))

  const userEvents = scoped.filter(event => event.actor === "user")
  const aiEvents = scoped.filter(event => event.actor !== "user")
  const draftSteps = []
  const excluded = []
  const unconfirmed = []
  const failed = []

  for (const event of userEvents) {
    if (isExcludedFromRecipe(event.action)) {
      excluded.push(event)
      continue
    }
    if (event.status === "done") {
      const sig = [event.action, event.page, event.title, event.files.join("\0")].join("\u0001")
      const prev = draftSteps.at(-1)
      if (prev && prev.sig === sig) {
        prev.count += 1
        prev.lastAt = event.at
      } else {
        draftSteps.push({ sig, event, count: 1, lastAt: event.at })
      }
    } else if (event.status === "pending" || event.status === "unknown") {
      unconfirmed.push(event)
    } else {
      failed.push(event)
    }
  }

  const scopeLabel = hasRunId
    ? `${say(zh, "运行批次", "Run")} \`${escapeCell(targetRun)}\``
    : say(zh, "手动操作历史（无 runId）", "Manual history (no runId)")
  const lines = [
    zh ? "【步骤草案｜仅作对话参考，未自动执行】" : "[Step Draft | Reference only, not executed]",
    zh
      ? `来源：${scopeLabel}。请先审阅每一步，仅在本人明确授权范围内按需执行；不得自动修改权限、删除文件、安装软件、导入外部数据或触发 Q270 / 独立审查。`
      : `Source: ${scopeLabel}. Review every step before acting only within explicit user authorization. Do not change permissions, delete files, install software, import external data, or trigger Q270 / independent review.`,
    "",
  ]

  if (draftSteps.length) {
    lines.push(zh ? "建议步骤（按真实已完成的人工操作顺序整理）：" : "Proposed steps (ordered from confirmed manual actions):")
    draftSteps.forEach((item, index) => {
      const { event, count } = item
      const pageNote = event.page ? ` [${event.page}]` : ""
      const filesNote = event.files.length ? (zh ? `，文件：${event.files.map(f => `\`${f}\``).join(", ")}` : `, files: ${event.files.map(f => `\`${f}\``).join(", ")}`) : ""
      const repeatNote = count > 1 ? (zh ? `（连续重复 ${count} 次）` : ` (repeated ${count}x)`) : ""
      lines.push(`${index + 1}. ${event.title}（\`${event.action}\`${pageNote}${repeatNote}）${filesNote}`)
    })
  } else {
    lines.push(zh ? "未找到可复用且已确认完成的人工操作步骤。" : "No confirmed completed manual steps were found to draft a recipe.")
  }

  if (unconfirmed.length) {
    lines.push("", zh ? "待人工确认状态（未自动认定完成，不直接作为执行步骤）：" : "Unconfirmed status (not treated as done or runnable steps):")
    for (const event of unconfirmed.slice(-10)) {
      lines.push(`- \`${event.action}\` · ${event.title} · ${statusLabel(event.status, zh)}`)
    }
  }
  if (failed.length) {
    lines.push("", zh ? "失败/已跳过/已停止步骤（仅作排查，未纳入草案）：" : "Failed/skipped/stopped steps (for troubleshooting only, excluded):")
    for (const event of failed.slice(-10)) {
      lines.push(`- \`${event.action}\` · ${event.title} · ${statusLabel(event.status, zh)}`)
    }
  }
  if (excluded.length) {
    lines.push("", zh ? "因安全边界已剔除的敏感操作（如需请本人手动执行）：" : "Sensitive actions excluded for safety (run manually if needed):")
    for (const event of excluded.slice(-10)) {
      lines.push(`- \`${event.action}\` · ${event.title}`)
    }
  }
  if (aiEvents.length) {
    lines.push("", zh ? "同范围 AI / 协作子体历史回执（仅供参考，未混入人工步骤）：" : "AI / worker history in the same scope (reference only, separate from manual steps):")
    for (const event of aiEvents.slice(-10)) {
      lines.push(`- [${actorLabel(event.actor, zh)}] \`${event.action}\` · ${event.title} · ${statusLabel(event.status, zh)}`)
    }
  }
  return { text: lines.join("\n") }
}

export async function handle(action, payload = {}, ctx) {
  const zh = isZh(ctx)
  const input = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {}
  await ctx?.assertCurrent?.()

  if (action === "journal.list") {
    const events = await readEvents(ctx)
    await ctx?.assertCurrent?.()
    return filterEvents(events, input).map(cloneEvent)
  }

  if (action === "journal.export") {
    if (typeof ctx?.save !== "function") {
      throw new Error(say(zh, "当前环境不支持导出保存。", "Export saving is unavailable."))
    }
    const events = await readEvents(ctx)
    const hasRunFilter = typeof input.runId === "string"
    const runFilter = hasRunFilter ? input.runId.trim() : null
    const filtered = filterEvents(events, hasRunFilter ? { runId: runFilter } : {})
    const dateStamp = new Date().toISOString().slice(0, 10)
    const slug = runFilter === null ? "all" : (runFilter === "" ? "manual" : safeSlug(runFilter))
    const filename = `journal-${slug}-${dateStamp}.md`
    const markdown = buildMarkdown(filtered, ctx, runFilter)
    await ctx?.assertCurrent?.()
    return await ctx.save(filename, markdown)
  }

  if (action === "journal.recipe") {
    const events = await readEvents(ctx)
    await ctx?.assertCurrent?.()
    return buildRecipe(events, input, ctx)
  }

  throw new Error(say(zh, `不支持的日志操作：${String(action)}`, `Unsupported journal action: ${String(action)}`))
}
