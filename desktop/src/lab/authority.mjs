import { normalizeRelativePath } from "../center/research-store.mjs"

const STORE_KEY = "authority_policy"
const STORE_VERSION = 1
const MODES = ["advice", "assist", "auto", "custom"]
const MODE_SET = new Set(MODES)
const MODE_RANK = Object.freeze({ advice: 0, assist: 1, custom: 2, auto: 3 })
const CATEGORIES = ["read", "draft", "compute", "export", "files"]
const CATEGORY_SET = new Set(CATEGORIES)
const DATA_MODES = ["local", "ask", "minimal"]
const DATA_SET = new Set(DATA_MODES)
const DATA_RANK = Object.freeze({ local: 0, ask: 1, minimal: 2 })

const DEFAULT_MAX_STEPS = 20
const DEFAULT_MAX_MINUTES = 30
const MAX_STEPS = 200
const MAX_MINUTES = 24 * 60
const MAX_TTL_MS = 7 * 24 * 60 * 60 * 1000
const MAX_MODELS = 64
const MAX_FILES = 256
const MAX_TEXT_CHARS = 1000
const MAX_TITLE_CHARS = 160
const MAX_SCOPE_CHARS = 240

const POLICY_KEYS = ["mode", "categories", "data", "models", "maxSteps", "maxMinutes", "expiresAt", "allowBackground", "hints"]
const POLICY_KEY_SET = new Set(POLICY_KEYS)
const ENVELOPE_KEY_SET = new Set(["projectId", "expectedSeq", "commandId"])
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"])
const FORBIDDEN_REQUEST_KEYS = new Set([
  "policy", "allowed", "approved", "confirm", "confirmed", "bypass", "force",
  "skipConfirm", "override", "authority", "grant", "grants", "q270", "permission", "permissions",
])

const SAFE_ACTION_RE = /^[a-z][a-z0-9]*(?:[._-][a-zA-Z0-9]+){0,4}$/
const SAFE_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,159}$/
const SAFE_EFFORT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/
const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const FORBIDDEN_ACTION_RE = /(?:^|[._:-])(?:review|q270|authority|permission|permissions|grant|grants|authorize|credential|credentials|settings|install|uninstall|exec|execute|shell|bash|pwsh|powershell|cmd|terminal|spawn|delete|remove|unlink|rm|rmdir|import|decide|restore|restorerun|detach|relocate|publish|deploy|sudo|eval)(?:$|[._:-])/i
const FILE_REPLACE_RE = /(?:^|[._:-])(?:replace|write|overwrite|patch|edit)(?:$|[._:-])/i
const CONTROL_INLINE_RE = /[\u0000-\u001f\u007f]/g
const CONTROL_BLOCK_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g
const BIDI_RE = /[\u202a-\u202e\u2066-\u2069]/g

const queues = new Map()

class AuthorityError extends Error {
  constructor(code, zh, en, zhFirst = true) {
    super(zhFirst ? zh : en)
    this.name = "AuthorityError"
    this.code = code
    this.zh = zh
    this.en = en
  }
}

const isZh = ctx => ctx?.zh !== false
const say = (ctx, zh, en) => isZh(ctx) ? zh : en
const fail = (ctx, code, zh, en) => new AuthorityError(code, zh, en, isZh(ctx))
const isPlainObject = value => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}
const hasReservedKey = value => {
  const stack = [value]
  const seen = new Set()
  while (stack.length) {
    const current = stack.pop()
    if (!current || typeof current !== "object" || seen.has(current)) continue
    seen.add(current)
    if (Array.isArray(current)) {
      for (const item of current) stack.push(item)
      continue
    }
    for (const key of Object.keys(current)) {
      if (RESERVED_KEYS.has(key)) return true
      stack.push(current[key])
    }
  }
  return false
}

function defaultPolicy() {
  return {
    mode: "assist",
    categories: [],
    data: "ask",
    models: [],
    maxSteps: DEFAULT_MAX_STEPS,
    maxMinutes: DEFAULT_MAX_MINUTES,
    expiresAt: 0,
    allowBackground: false,
    hints: true,
  }
}

function clonePolicy(policy) {
  return {
    mode: policy.mode,
    categories: [...policy.categories],
    data: policy.data,
    models: [...policy.models],
    maxSteps: policy.maxSteps,
    maxMinutes: policy.maxMinutes,
    expiresAt: policy.expiresAt,
    allowBackground: policy.allowBackground,
    hints: policy.hints,
  }
}

function revokedPolicy(current) {
  const baseSteps = current?.maxSteps > 0 ? Math.min(current.maxSteps, DEFAULT_MAX_STEPS) : DEFAULT_MAX_STEPS
  const baseMinutes = current?.maxMinutes > 0 ? Math.min(current.maxMinutes, DEFAULT_MAX_MINUTES) : DEFAULT_MAX_MINUTES
  return {
    mode: "advice",
    categories: [],
    data: "local",
    models: [],
    maxSteps: baseSteps,
    maxMinutes: baseMinutes,
    expiresAt: 0,
    allowBackground: false,
    hints: typeof current?.hints === "boolean" ? current.hints : true,
  }
}

function samePolicy(left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

function serialized(key, operation) {
  const previous = queues.get(key) ?? Promise.resolve()
  const run = previous.catch(() => {}).then(operation)
  const tail = run.catch(() => {})
  queues.set(key, tail)
  return run.finally(() => {
    if (queues.get(key) === tail) queues.delete(key)
  })
}

function assertContext(ctx) {
  if (!ctx || typeof ctx.read !== "function" || typeof ctx.write !== "function" ||
      typeof ctx.dir !== "string" || typeof ctx.root !== "string") {
    throw fail(ctx, "invalid-context", "权限上下文不完整。", "Authority context is incomplete.")
  }
}

function cleanInline(value, limit) {
  if (typeof value !== "string") return ""
  const text = value.replace(CONTROL_INLINE_RE, " ").replace(BIDI_RE, "").replace(/\s+/g, " ").trim()
  return text.length > limit ? text.slice(0, limit) + "…" : text
}

function cleanBlock(value, limit) {
  if (typeof value !== "string") return ""
  const text = value.replace(CONTROL_BLOCK_RE, " ").replace(BIDI_RE, "").replace(/\r\n?/g, "\n").trim()
  return text.length > limit ? text.slice(0, limit) + "…" : text
}

function isSafeModel(value) {
  return typeof value === "string" && SAFE_MODEL_RE.test(value) && !value.includes("..") && !value.includes("//")
}

function normalizeCategories(raw, ctx) {
  if (!Array.isArray(raw)) {
    throw fail(ctx, "invalid-policy", "授权类别必须是数组。", "Authorized categories must be an array.")
  }
  const chosen = new Set()
  for (const item of raw) {
    if (typeof item !== "string" || !CATEGORY_SET.has(item)) {
      throw fail(ctx, "invalid-policy", "授权类别无效，仅支持 read、draft、compute、export、files。",
        "Invalid category. Use read, draft, compute, export, or files.")
    }
    chosen.add(item)
  }
  return CATEGORIES.filter(item => chosen.has(item))
}

function normalizeModels(raw, ctx) {
  if (!Array.isArray(raw) || raw.length > MAX_MODELS) {
    throw fail(ctx, "invalid-policy", `允许的模型列表无效，最多支持 ${MAX_MODELS} 项。`,
      `Invalid allowed model list. At most ${MAX_MODELS} entries are supported.`)
  }
  const seen = new Set()
  const models = []
  for (const item of raw) {
    if (!isSafeModel(item)) {
      throw fail(ctx, "invalid-policy", "模型标识格式无效或包含非法字符。",
        "Invalid model identifier or disallowed characters.")
    }
    if (seen.has(item)) continue
    seen.add(item)
    models.push(item)
  }
  return models
}

function validatePolicyFields(raw, ctx, now, { strictExpiry }) {
  if (!isPlainObject(raw) || hasReservedKey(raw)) {
    throw fail(ctx, "invalid-policy", "权限策略格式无效。", "Invalid authority policy.")
  }
  for (const key of Object.keys(raw)) {
    if (POLICY_KEY_SET.has(key) || (strictExpiry && ENVELOPE_KEY_SET.has(key))) continue
    throw fail(ctx, "invalid-policy", "权限策略包含不支持的字段。", "Authority policy contains unsupported fields.")
  }
  for (const key of POLICY_KEYS) {
    if (!Object.hasOwn(raw, key)) {
      throw fail(ctx, "invalid-policy", `权限策略缺少字段：${key}。`, `Authority policy is missing field: ${key}.`)
    }
  }
  if (!MODE_SET.has(raw.mode)) {
    throw fail(ctx, "invalid-policy", "协作模式无效。", "Invalid collaboration mode.")
  }
  if (!DATA_SET.has(raw.data)) {
    throw fail(ctx, "invalid-policy", "数据边界模式无效。", "Invalid data boundary mode.")
  }
  const categories = normalizeCategories(raw.categories, ctx)
  const models = normalizeModels(raw.models, ctx)
  if (!Number.isSafeInteger(raw.maxSteps) || raw.maxSteps < 0 || raw.maxSteps > MAX_STEPS) {
    throw fail(ctx, "invalid-policy", `最大步数须为 0 至 ${MAX_STEPS} 的整数（0 表示不额外设限）。`,
      `maxSteps must be an integer from 0 to ${MAX_STEPS} (0 means no extra limit).`)
  }
  if (!Number.isSafeInteger(raw.maxMinutes) || raw.maxMinutes < 0 || raw.maxMinutes > MAX_MINUTES) {
    throw fail(ctx, "invalid-policy", `最长时长须为 0 至 ${MAX_MINUTES} 分钟的整数（0 表示不额外设限）。`,
      `maxMinutes must be an integer from 0 to ${MAX_MINUTES} (0 means no extra limit).`)
  }
  if (typeof raw.allowBackground !== "boolean" || typeof raw.hints !== "boolean") {
    throw fail(ctx, "invalid-policy", "后台许可与提示开关必须是布尔值。",
      "Background allowance and hints flags must be booleans.")
  }
  if (!Number.isSafeInteger(raw.expiresAt) || raw.expiresAt < 0) {
    throw fail(ctx, "invalid-policy", "到期时间须为非负整数毫秒时间戳。",
      "expiresAt must be a non-negative integer timestamp in milliseconds.")
  }
  let expiresAt = raw.expiresAt
  if (strictExpiry) {
    const needsExpiry = raw.mode === "auto" || (raw.mode === "custom" && categories.length > 0)
    if (needsExpiry) {
      if (expiresAt <= now) {
        throw fail(ctx, "invalid-policy", "自主或按类别授权必须设置未来的到期时间。",
          "Autonomous or custom category authorization requires a future expiry time.")
      }
      if (expiresAt > now + MAX_TTL_MS) {
        throw fail(ctx, "invalid-policy", "单次授权有效期最长不超过 7 天。",
          "Authorization expiry cannot exceed 7 days.")
      }
    } else if (expiresAt > now + MAX_TTL_MS) {
      throw fail(ctx, "invalid-policy", "单次授权有效期最长不超过 7 天。",
        "Authorization expiry cannot exceed 7 days.")
    } else if (expiresAt > 0 && expiresAt <= now) {
      expiresAt = 0
    }
  }
  return {
    mode: raw.mode,
    categories,
    data: raw.data,
    models,
    maxSteps: raw.maxSteps,
    maxMinutes: raw.maxMinutes,
    expiresAt,
    allowBackground: raw.allowBackground,
    hints: raw.hints,
  }
}

function corruptError(ctx) {
  return fail(
    ctx,
    "authority-corrupt",
    "本机协作权限设置格式异常，未覆盖原文件。已按只建议与仅本机拒绝执行。",
    "The saved authority policy is invalid and was not overwritten. Falling back to deny.",
  )
}

async function loadPolicy(ctx) {
  const stored = await ctx.read(STORE_KEY, null)
  if (stored === null || stored === undefined) return defaultPolicy()
  if (!isPlainObject(stored) || stored.version !== STORE_VERSION || !isPlainObject(stored.policy)) {
    throw corruptError(ctx)
  }
  try {
    return validatePolicyFields(stored.policy, ctx, Date.now(), { strictExpiry: false })
  } catch {
    throw corruptError(ctx)
  }
}

async function writePolicy(ctx, policy) {
  await ctx.assertCurrent?.()
  await ctx.write(STORE_KEY, { version: STORE_VERSION, policy, updatedAt: Date.now() })
}

function listExpansions(before, after, ctx) {
  const changes = []
  if (MODE_RANK[after.mode] > MODE_RANK[before.mode]) {
    changes.push(say(ctx, `协作模式：${before.mode} → ${after.mode}`, `Mode: ${before.mode} → ${after.mode}`))
  }
  if (DATA_RANK[after.data] > DATA_RANK[before.data]) {
    changes.push(say(ctx, `数据边界：${before.data} → ${after.data}`, `Data boundary: ${before.data} → ${after.data}`))
  }
  const addedCategories = after.categories.filter(item => !before.categories.includes(item))
  if (addedCategories.length) {
    changes.push(say(ctx, `新增授权类别：${addedCategories.join("、")}`, `Added categories: ${addedCategories.join(", ")}`))
  }
  if (before.models.length > 0 && after.models.length === 0) {
    changes.push(say(ctx, "模型范围：不限已接入模型", "Models: all connected models"))
  } else {
    const addedModels = after.models.filter(item => !before.models.includes(item))
    if (addedModels.length) {
      changes.push(say(ctx, `新增模型：${addedModels.join("、")}`, `Added models: ${addedModels.join(", ")}`))
    }
  }
  if (before.maxSteps > 0 && (after.maxSteps === 0 || after.maxSteps > before.maxSteps)) {
    changes.push(say(
      ctx,
      `最大步数：${before.maxSteps} → ${after.maxSteps === 0 ? "不额外设限" : after.maxSteps}`,
      `Max steps: ${before.maxSteps} → ${after.maxSteps === 0 ? "no extra limit" : after.maxSteps}`,
    ))
  }
  if (before.maxMinutes > 0 && (after.maxMinutes === 0 || after.maxMinutes > before.maxMinutes)) {
    changes.push(say(
      ctx,
      `最长时长：${before.maxMinutes} → ${after.maxMinutes === 0 ? "不额外设限" : after.maxMinutes} 分钟`,
      `Max minutes: ${before.maxMinutes} → ${after.maxMinutes === 0 ? "no extra limit" : after.maxMinutes}`,
    ))
  }
  if (after.expiresAt > before.expiresAt) {
    changes.push(say(
      ctx,
      `有效期延长至：${new Date(after.expiresAt).toISOString()}`,
      `Expiry extended to: ${new Date(after.expiresAt).toISOString()}`,
    ))
  }
  if (!before.allowBackground && after.allowBackground) {
    changes.push(say(ctx, "允许后台执行", "Allow background execution"))
  }
  return changes
}

async function confirmAction(ctx, title, detail) {
  if (typeof ctx.confirm !== "function") return false
  return (await ctx.confirm(title, detail)) === true
}

async function savePolicy(ctx, payload) {
  const now = Date.now()
  const next = validatePolicyFields(payload, ctx, now, { strictExpiry: true })
  const initial = await loadPolicy(ctx)
  const expansions = listExpansions(initial, next, ctx)
  if (expansions.length > 0) {
    const detail = [
      ...expansions,
      say(ctx, "仅适用于当前项目。不会启用 Q270 独立审查，不会自动安装软件或修改全局配置。",
        "Applies to this project only. Does not enable Q270 independent review, install software, or change global settings."),
    ].join("\n")
    const approved = await confirmAction(
      ctx,
      say(ctx, "确认扩大当前项目协作权限？", "Expand collaboration permissions for this project?"),
      detail,
    )
    if (!approved) {
      throw fail(ctx, "cancelled", "未确认扩大权限，原设置未改变。",
        "Permission expansion was not confirmed. Existing settings were kept.")
    }
  }
  return await serialized(ctx.dir, async () => {
    await ctx.assertCurrent?.()
    const latest = await loadPolicy(ctx)
    if (expansions.length > 0 && !samePolicy(latest, initial)) {
      throw fail(ctx, "conflict", "权限设置在确认期间已变动，请刷新后重试。",
        "Authority settings changed while awaiting confirmation. Refresh and try again.")
    }
    if (next.expiresAt > 0 && Date.now() >= next.expiresAt &&
        (next.mode === "auto" || (next.mode === "custom" && next.categories.length > 0))) {
      throw fail(ctx, "invalid-policy", "授权到期时间已过，请重新选择有效期。",
        "The selected expiry time has already passed. Choose a new expiry time.")
    }
    await writePolicy(ctx, next)
    return clonePolicy(next)
  })
}

function validateRequest(request, ctx) {
  if (!isPlainObject(request) || hasReservedKey(request)) {
    return { ok: false, reason: say(ctx, "请求格式无效，已拒绝执行。", "Invalid request format. Denied.") }
  }
  for (const key of Object.keys(request)) {
    if (FORBIDDEN_REQUEST_KEYS.has(key) || FORBIDDEN_REQUEST_KEYS.has(key.toLowerCase())) {
      return { ok: false, reason: say(ctx, "请求包含不允许的权限覆盖字段，已拒绝执行。", "Request contains forbidden permission fields. Denied.") }
    }
  }
  const action = request.action
  if (typeof action !== "string" || action.length > 80 || !SAFE_ACTION_RE.test(action)) {
    return { ok: false, reason: say(ctx, "操作标识无效或包含非法字符，已拒绝执行。", "Invalid action identifier or illegal characters. Denied.") }
  }
  if (FORBIDDEN_ACTION_RE.test(action)) {
    return { ok: false, reason: say(ctx, "该操作受禁止（含独立审查、权限修改、安装、命令执行、删除或导入），不可通过协作授权。",
      "This action is forbidden under collaboration authority (review, permissions, install, exec, delete, or import).") }
  }
  const category = request.category
  if (typeof category !== "string" || !CATEGORY_SET.has(category)) {
    return { ok: false, reason: say(ctx, "操作类别无效，已拒绝执行。", "Invalid action category. Denied.") }
  }
  const isFileReplace = action === "files.replace" || (category === "files" && FILE_REPLACE_RE.test(action))
  if (action === "files.replace" && category !== "files") {
    return { ok: false, reason: say(ctx, "操作标识与类别不匹配，已拒绝执行。", "Action does not match category. Denied.") }
  }
  if (action === "files.read" && category !== "read") {
    return { ok: false, reason: say(ctx, "操作标识与类别不匹配，已拒绝执行。", "Action does not match category. Denied.") }
  }
  if (request.external !== undefined && typeof request.external !== "boolean") {
    return { ok: false, reason: say(ctx, "外发标记无效，已拒绝执行。", "Invalid external data flag. Denied.") }
  }
  const external = request.external !== false
  if (request.background !== undefined && typeof request.background !== "boolean") {
    return { ok: false, reason: say(ctx, "后台标记无效，已拒绝执行。", "Invalid background flag. Denied.") }
  }
  const background = request.background === true
  const model = request.model === undefined ? "" : request.model
  if (model !== "" && !isSafeModel(model)) {
    return { ok: false, reason: say(ctx, "模型标识无效或包含非法字符，已拒绝执行。", "Invalid model identifier. Denied.") }
  }
  const effort = request.effort === undefined ? "" : request.effort
  if (effort !== "" && (typeof effort !== "string" || !SAFE_EFFORT_RE.test(effort))) {
    return { ok: false, reason: say(ctx, "推理档位标识无效，已拒绝执行。", "Invalid effort identifier. Denied.") }
  }
  const runId = request.runId === undefined ? "" : request.runId
  if (runId !== "" && (typeof runId !== "string" || !SAFE_ID_RE.test(runId))) {
    return { ok: false, reason: say(ctx, "运行标识无效，已拒绝执行。", "Invalid run identifier. Denied.") }
  }
  const sessionID = request.sessionID === undefined ? "" : request.sessionID
  if (sessionID !== "" && (typeof sessionID !== "string" || !SAFE_ID_RE.test(sessionID))) {
    return { ok: false, reason: say(ctx, "会话标识无效，已拒绝执行。", "Invalid session identifier. Denied.") }
  }
  const step = request.step === undefined ? 1 : request.step
  if (!Number.isSafeInteger(step) || step < 1) {
    return { ok: false, reason: say(ctx, "步数无效，已拒绝执行。", "Invalid step number. Denied.") }
  }
  if (request.elapsedMs !== undefined && (typeof request.elapsedMs !== "number" || !Number.isFinite(request.elapsedMs) || request.elapsedMs < 0)) {
    return { ok: false, reason: say(ctx, "运行时长无效，已拒绝执行。", "Invalid elapsed duration. Denied.") }
  }
  const files = []
  if (request.files !== undefined) {
    if (!Array.isArray(request.files) || request.files.length > MAX_FILES) {
      return { ok: false, reason: say(ctx, "文件列表无效或过多，已拒绝执行。", "Invalid or oversized file list. Denied.") }
    }
    for (const file of request.files) {
      try {
        files.push(normalizeRelativePath(file))
      } catch {
        return { ok: false, reason: say(ctx, "文件路径越界或无效，已拒绝执行。", "A file path is invalid or escapes the project. Denied.") }
      }
    }
  }
  for (const field of ["title", "detail", "scope"]) {
    if (request[field] !== undefined && typeof request[field] !== "string") {
      return { ok: false, reason: say(ctx, "请求说明字段格式无效，已拒绝执行。", "Invalid request description field. Denied.") }
    }
  }
  return {
    ok: true,
    normalized: {
      action,
      category,
      isFileReplace,
      title: cleanInline(request.title, MAX_TITLE_CHARS) || action,
      detail: cleanBlock(request.detail, MAX_TEXT_CHARS),
      scope: cleanInline(request.scope, MAX_SCOPE_CHARS),
      model,
      effort,
      runId,
      sessionID,
      external,
      background,
      files,
      step,
      elapsedMs: request.elapsedMs,
    },
  }
}

function checkHardPolicy(policy, req, now, ctx) {
  if (policy.mode === "advice") {
    return say(ctx, "当前为只建议模式（advice），不会执行项目操作。",
      "Advice-only mode is active; project actions are blocked.")
  }
  if (policy.expiresAt > 0 && now >= policy.expiresAt) {
    return say(ctx, "当前协作授权已到期，请重新设置权限。",
      "The collaboration authorization has expired. Update permissions to continue.")
  }
  if (policy.data === "local" && req.external) {
    return say(ctx, "当前数据边界为仅本机（local），已禁止向模型或外部网关返回研究内容。",
      "Local-only data mode blocks returning project content to models or gateways.")
  }
  if (policy.models.length > 0) {
    if (!req.model) {
      return say(ctx, "当前授权限定了允许的模型，但未提供实际模型标识，已拒绝执行。",
        "This policy restricts allowed models, but no actual model identifier was provided.")
    }
    if (!policy.models.includes(req.model)) {
      return say(ctx, `模型 ${req.model} 不在当前授权允许列表中。`,
        `Model ${req.model} is not permitted by the current authority policy.`)
    }
  }
  if (policy.maxSteps > 0 && req.step > policy.maxSteps) {
    return say(ctx, `已超出当前授权最大步数（${req.step}/${policy.maxSteps}）。`,
      `Step limit exceeded (${req.step}/${policy.maxSteps}).`)
  }
  if (policy.maxMinutes > 0 && req.elapsedMs !== undefined && req.elapsedMs > policy.maxMinutes * 60_000) {
    return say(ctx, `已超出当前授权最长时长（${policy.maxMinutes} 分钟）。`,
      `Duration limit exceeded (${policy.maxMinutes} min).`)
  }
  if (policy.mode === "auto" || policy.mode === "custom") {
    if (policy.expiresAt === 0) {
      return say(ctx, "当前自主或按类别授权缺少有效期，已拒绝执行。",
        "Autonomous or custom authorization is missing an expiry time.")
    }
    if (!policy.categories.includes(req.category)) {
      return say(ctx, `操作类别 ${req.category} 未在当前授权中开启。`,
        `Category ${req.category} is not authorized by the current policy.`)
    }
  }
  return null
}

function buildConfirmMessage(req, policy, ctx) {
  const title = req.isFileReplace
    ? say(ctx, `确认修改项目文件：${req.title}`, `Confirm file replacement: ${req.title}`)
    : say(ctx, `确认本次协作操作：${req.title}`, `Confirm collaboration action: ${req.title}`)
  const lines = [
    say(ctx, `操作：${req.action}（类别：${req.category}）`, `Action: ${req.action} (category: ${req.category})`),
    req.scope ? say(ctx, `范围：${req.scope}`, `Scope: ${req.scope}`) : "",
    req.model ? say(ctx, `模型：${req.model}${req.effort ? " · " + req.effort : ""}`, `Model: ${req.model}${req.effort ? " · " + req.effort : ""}`)
      : say(ctx, "模型：未指定", "Model: unspecified"),
    say(ctx, `步数：${req.step}${policy.maxSteps > 0 ? "/" + policy.maxSteps : ""}`,
      `Step: ${req.step}${policy.maxSteps > 0 ? "/" + policy.maxSteps : ""}`),
    req.runId ? say(ctx, `运行编号：${req.runId}`, `Run ID: ${req.runId}`) : "",
    req.sessionID ? say(ctx, `会话编号：${req.sessionID}`, `Session ID: ${req.sessionID}`) : "",
    req.files.length ? say(ctx, `涉及文件：${req.files.slice(0, 12).join("、")}${req.files.length > 12 ? ` 等 ${req.files.length} 个` : ""}`,
      `Files: ${req.files.slice(0, 12).join(", ")}${req.files.length > 12 ? ` (+${req.files.length - 12} more)` : ""}`) : "",
    req.external ? say(ctx, "数据提示：可能向当前聊天模型或本机网关返回非公开研究内容。",
      "Data notice: non-public project content may be sent to the current chat model or gateway.") : "",
    req.background && !policy.allowBackground ? say(ctx, "后台提示：当前未许可自动后台执行，需要你本次明确确认。",
      "Background notice: background execution is not pre-authorized and requires confirmation.") : "",
    req.isFileReplace ? say(ctx, "修改前会在本机备份已有文件。本次确认仅限当前这一次修改。",
      "Existing files are backed up locally before the change. Approval is for this operation only.") : "",
    req.detail ? say(ctx, `说明：${req.detail}`, `Detail: ${req.detail}`) : "",
    say(ctx, "本次确认仅放行当前这一步操作，不修改长期授权，也不会开启 Q270 独立审查。",
      "This confirms only this single step. It does not save a broader policy or enable Q270 review."),
  ].filter(Boolean)
  return { title, detail: lines.join("\n") }
}

export async function authorize(ctx, request) {
  assertContext(ctx)
  await ctx.assertCurrent?.()
  let policy
  try {
    policy = await loadPolicy(ctx)
  } catch (error) {
    return { allowed: false, reason: error.message, policy: revokedPolicy(null) }
  }
  const parsed = validateRequest(request, ctx)
  if (!parsed.ok) return { allowed: false, reason: parsed.reason, policy: clonePolicy(policy) }
  const req = parsed.normalized
  const denial = checkHardPolicy(policy, req, Date.now(), ctx)
  if (denial) return { allowed: false, reason: denial, policy: clonePolicy(policy) }

  const needsConfirm = req.isFileReplace ||
    policy.mode === "assist" ||
    (policy.data === "ask" && req.external) ||
    (req.background && !policy.allowBackground)
  if (!needsConfirm) {
    return { allowed: true, reason: say(ctx, "已按当前项目有效授权放行。", "Allowed by active project authority policy."), policy: clonePolicy(policy) }
  }
  if (typeof ctx.confirm !== "function") {
    return { allowed: false, reason: say(ctx, "缺少原生确认入口，已拒绝执行。", "Native confirmation is unavailable. Denied."), policy: clonePolicy(policy) }
  }
  const prompt = buildConfirmMessage(req, policy, ctx)
  const approved = await confirmAction(ctx, prompt.title, prompt.detail)
  await ctx.assertCurrent?.()
  let latest
  try {
    latest = await loadPolicy(ctx)
  } catch (error) {
    return { allowed: false, reason: error.message, policy: revokedPolicy(null) }
  }
  const recheck = checkHardPolicy(latest, req, Date.now(), ctx)
  if (recheck) return { allowed: false, reason: recheck, policy: clonePolicy(latest) }
  if (!approved) {
    return { allowed: false, reason: say(ctx, "用户未确认本次操作，已拒绝执行。", "User did not confirm this action. Denied."), policy: clonePolicy(latest) }
  }
  return {
    allowed: true,
    reason: req.isFileReplace
      ? say(ctx, "用户已确认本次文件修改（需由 versions.replace 先行备份）。", "User confirmed this file replacement (backup via versions.replace required).")
      : say(ctx, "用户已明确确认本次操作。", "User explicitly confirmed this action."),
    policy: clonePolicy(latest),
  }
}

export async function handle(action, payload, ctx) {
  assertContext(ctx)
  await ctx.assertCurrent?.()
  if (action === "authority.get") {
    return clonePolicy(await loadPolicy(ctx))
  }
  if (action === "authority.save") {
    return await savePolicy(ctx, payload)
  }
  if (action === "authority.revoke") {
    if (payload !== undefined && payload !== null && (!isPlainObject(payload) || hasReservedKey(payload))) {
      throw fail(ctx, "invalid-policy", "撤销参数格式无效。", "Invalid revoke request.")
    }
    return await serialized(ctx.dir, async () => {
      await ctx.assertCurrent?.()
      const current = await loadPolicy(ctx)
      const revoked = revokedPolicy(current)
      await writePolicy(ctx, revoked)
      return clonePolicy(revoked)
    })
  }
  throw fail(ctx, "unsupported", `不支持的权限操作：${String(action)}`, `Unsupported authority action: ${String(action)}`)
}
