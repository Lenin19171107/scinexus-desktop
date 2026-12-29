import { createHash, randomBytes } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"
import {
  DEFAULT_CONTEXT_LIMIT as DEFAULT_MODEL_CONTEXT,
  DEFAULT_OUTPUT_LIMIT as DEFAULT_MODEL_OUTPUT,
  LIMIT_SOURCES,
  MAX_LIMIT_TOKENS,
  applyLimitMeta,
  extractMetadataFromEntry,
  findCatalogEntryExact,
  mergeRefreshedLimits,
  normalizeLimitSource,
  positiveInt,
  resolveInitialLimits,
  resolveOverviewLimitSources,
  validLimitPair,
} from "./model-limits.mjs"

const CACHE_FILE = "models.json"
const META_FILE = "models-meta.json"
const MAGPIE_PROVIDER_ID = "ose-magpie"
const MAGPIE_STATE_FILE = "magpie-sync-state.json"
const MAGPIE_NPM = "@ai-sdk/openai"
const MAGPIE_COMPATIBLE_NPM = "@ai-sdk/openai-compatible"
const MAX_MAGPIE_BYTES = 2 * 1024 * 1024
const PLACEHOLDER_KEY = "not-needed"
const MAX_SECRET_LENGTH = 8192
const MAX_MODEL_ID_LENGTH = 200
const MAX_MODELS = 500
const MAX_EFFORTS = 12
const MAX_PLAN_TTL_MS = 5 * 60 * 1000
const MAX_HTTP_CHARS = 32 * 1024 * 1024
const UPSTREAM_TIMEOUT_MS = 15_000
const DISCOVERY_TIMEOUT_MS = 15_000
const AUTO_DISCOVERY_TIMEOUT_MS = 3_000
const PROBE_TIMEOUT_MS = 25_000
const EFFORT_ORDER = ["none", "minimal", "low", "medium", "high", "xhigh", "max"]
const EFFORT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/
const PROVIDER_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"])
const SUBSCRIPTION_PROVIDERS = new Set(["openai-codex", "github-copilot", "github-copilot-enterprise", "xai-subscription"])
const EFFORT_ADAPTERS = new Set([
  "@ai-sdk/openai-compatible",
  "@openrouter/ai-sdk-provider",
  "@ai-sdk/openai",
])
const TEST_ADAPTERS = new Set([
  ...EFFORT_ADAPTERS,
  "@ai-sdk/deepseek",
  "@ai-sdk/xai",
])
const TEST_KINDS = ["chat", "tools", "vision"]
const TEST_SPECS = {
  chat: {
    maxOutputTokens: 8,
    title: { zh: "基础对话", en: "Basic chat" },
    principle: {
      zh: "发送一个极短的纯文本请求，检查服务是否返回含非空文本的 OpenAI 兼容 choices 响应。",
      en: "Sends one very short text-only request and checks for an OpenAI-compatible choices response with non-empty text.",
    },
    sample: {
      zh: "用户：请只回复 OK。max_tokens=8，不附加工具或图像。",
      en: "User: Reply with OK only. max_tokens=8, with no tools or image.",
    },
  },
  tools: {
    maxOutputTokens: 48,
    title: { zh: "工具调用", en: "Tool calling" },
    principle: {
      zh: "提供一个名为 ose_probe_add 的简单加法函数，检查模型是否返回匹配的工具调用与参数。普通文本回复只记为无法判断。",
      en: "Provides one simple addition function named ose_probe_add and checks for a matching tool call and arguments. A plain text reply is recorded as unknown, not unsupported.",
    },
    sample: {
      zh: "用户：调用 ose_probe_add，a=2、b=3，不要直接回答。max_tokens=48。",
      en: "User: Call ose_probe_add with a=2 and b=3; do not answer directly. max_tokens=48.",
    },
  },
  vision: {
    maxOutputTokens: 16,
    title: { zh: "图像输入", en: "Image input" },
    principle: {
      zh: "内嵌一张 1×1 纯红色 PNG 的 data URI，询问颜色；仅当服务接受该图像消息并回答 red/红时记为通过样例。",
      en: "Embeds a 1x1 solid red PNG as a data URI and asks its color. The sample passes only if the service accepts the image message and answers red.",
    },
    sample: {
      zh: "一张 1×1 纯红色 PNG（内联 data URI，不访问外部图片或网址）+ 问题：这张纯色图片是什么颜色？max_tokens=16。",
      en: "A 1x1 solid red PNG as an inline data URI, with no external image or URL, plus the question asking the image's color. max_tokens=16.",
    },
  },
}
const RED_PIXEL_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC"

class ModelsError extends Error {
  constructor(code, extra = {}) {
    super(code)
    this.name = "ModelsError"
    this.code = code
    this.extra = extra
  }
}

const queues = new Map()
const testPlans = new Map()
const pendingProviders = new Set()

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function own(record, key) {
  return isRecord(record) && Object.hasOwn(record, key) ? record[key] : undefined
}

function scopeOf(ctx) {
  return typeof ctx?.profile === "string" && ctx.profile ? ctx.profile : typeof ctx?.stateDir === "string" ? ctx.stateDir : "default"
}

function isZhOf(ctx) {
  try {
    return ctx?.settings?.()?.language !== "en"
  } catch {
    return true
  }
}

function defaultProviderName(ctx) {
  return isZhOf(ctx) ? "本地转接" : "Local relay"
}

function withQueue(scope, task) {
  const previous = queues.get(scope) || Promise.resolve()
  const next = previous.catch(() => {}).then(task)
  queues.set(scope, next)
  return next.finally(() => {
    if (queues.get(scope) === next) queues.delete(scope)
  })
}

function failure(code, extra = {}) {
  return { ok: false, code, ...extra }
}

function failureFrom(error) {
  if (error instanceof ModelsError) return failure(error.code, error.extra)
  return failure("internal")
}

function displayText(value, limit) {
  if (typeof value !== "string") return ""
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  return cleaned.slice(0, limit)
}

function normalizedSecret(value) {
  if (value == null) return undefined
  if (typeof value !== "string") throw new ModelsError("invalid")
  const trimmed = value.trim()
  if (!trimmed) return undefined
  if (trimmed.length > MAX_SECRET_LENGTH || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new ModelsError("invalid")
  }
  return trimmed
}

function modelIdOf(value) {
  if (typeof value !== "string") throw new ModelsError("invalid")
  const id = value.trim()
  if (!id || id.length > MAX_MODEL_ID_LENGTH || /[\u0000-\u001f\u007f]/.test(id) || RESERVED_KEYS.has(id)) {
    throw new ModelsError("invalid")
  }
  return id
}

function effortList(value, allowEmpty) {
  if (!Array.isArray(value)) throw new ModelsError("invalid")
  if (value.length > MAX_EFFORTS) throw new ModelsError("invalid")
  const unique = []
  const seen = new Set()
  for (const item of value) {
    if (typeof item !== "string") throw new ModelsError("invalid")
    const effort = item.trim()
    if (
      !EFFORT_PATTERN.test(effort) ||
      effort === "default" ||
      effort === "standard" ||
      RESERVED_KEYS.has(effort.toLowerCase())
    ) {
      throw new ModelsError("invalid")
    }
    const folded = effort.toLowerCase()
    if (seen.has(folded)) continue
    seen.add(folded)
    unique.push(effort)
  }
  if (!allowEmpty && unique.length === 0) throw new ModelsError("invalid")
  return unique
}

function sortEfforts(values) {
  const unique = []
  const seen = new Set()
  for (const value of values) {
    if (typeof value !== "string") continue
    const effort = value.trim()
    if (!effort || effort === "default" || effort === "standard" || RESERVED_KEYS.has(effort.toLowerCase())) continue
    const folded = effort.toLowerCase()
    if (seen.has(folded)) continue
    seen.add(folded)
    unique.push(effort)
  }
  return unique.sort((left, right) => {
    const a = EFFORT_ORDER.indexOf(left.toLowerCase())
    const b = EFFORT_ORDER.indexOf(right.toLowerCase())
    if (a !== b) return (a < 0 ? 99 : a) - (b < 0 ? 99 : b)
    return left.localeCompare(right)
  })
}

function validCatalogEfforts(values) {
  if (!Array.isArray(values)) return []
  const unique = []
  const seen = new Set()
  for (const item of values) {
    if (typeof item !== "string") continue
    const effort = item.trim()
    if (
      !EFFORT_PATTERN.test(effort) ||
      effort === "default" ||
      effort === "standard" ||
      RESERVED_KEYS.has(effort.toLowerCase())
    ) {
      continue
    }
    const folded = effort.toLowerCase()
    if (seen.has(folded)) continue
    seen.add(folded)
    unique.push(effort)
    if (unique.length >= MAX_EFFORTS) break
  }
  return sortEfforts(unique)
}

function variantsPatchForEfforts(efforts, npm) {
  return Object.fromEntries(
    efforts.map((effort) => [
      effort,
      {
        disabled: false,
        ...(npm === "@openrouter/ai-sdk-provider"
          ? { reasoning: { effort } }
          : { reasoningEffort: effort }),
      },
    ]),
  )
}

async function canApplyAutoUpdate(ctx) {
  if (typeof ctx?.canApplyLimits !== "function") return true
  try {
    return Boolean(await ctx.canApplyLimits())
  } catch {
    return false
  }
}

function nonNegativeNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined
}

function isLoopbackHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "")
  return host === "localhost" || host === "::1" || host === "0.0.0.0" || /^127(?:\.\d{1,3}){3}$/.test(host)
}

function safeBaseURL(value) {
  if (typeof value !== "string" || !value.trim()) return ""
  try {
    const url = new URL(value.trim())
    if (url.protocol !== "http:" && url.protocol !== "https:") return ""
    return `${url.protocol}//${url.host}${url.pathname}`.replace(/\/+$/, "")
  } catch {
    return ""
  }
}

function normalizeServiceURL(input) {
  if (typeof input !== "string") throw new ModelsError("invalid-url")
  let text = input.trim().replace(/\/+$/, "")
  if (!text || text.length > 2048 || /[\u0000-\u001f\u007f]/.test(text)) {
    throw new ModelsError("invalid-url")
  }
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `http://${text}`
  let url
  try {
    url = new URL(text)
  } catch {
    throw new ModelsError("invalid-url")
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || url.search || url.hash) {
    throw new ModelsError("invalid-url")
  }
  if (/\/(?:chat\/completions|completions|responses|messages|models)\/?$/i.test(url.pathname)) {
    throw new ModelsError("invalid-url")
  }
  const pathname = url.pathname.replace(/\/+$/, "")
  url.pathname = /\/v\d+[a-z]*$/i.test(pathname) ? pathname : `${pathname || ""}/v1`
  url.search = ""
  url.hash = ""
  const loopback = isLoopbackHost(url.hostname)
  if (url.protocol === "http:" && !loopback) throw new ModelsError("insecure-url")
  const normalized = url.href.replace(/\/+$/, "")
  if (normalized.length > 2048) throw new ModelsError("invalid-url")
  return { url: normalized, loopback }
}

function stripJsonComments(text) {
  let output = ""
  let inString = false
  let escaped = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    const next = text[index + 1]
    if (inString) {
      output += char
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      output += char
      continue
    }
    if (char === "/" && next === "/") {
      while (index < text.length && text[index] !== "\n" && text[index] !== "\r") index += 1
      if (index < text.length) output += text[index]
      continue
    }
    if (char === "/" && next === "*") {
      index += 2
      while (index < text.length && !(text[index] === "*" && text[index + 1] === "/")) {
        if (text[index] === "\n" || text[index] === "\r") output += text[index]
        index += 1
      }
      index += 1
      continue
    }
    output += char
  }
  return output
}

function stripTrailingCommas(text) {
  let output = ""
  let inString = false
  let escaped = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (inString) {
      output += char
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      output += char
      continue
    }
    if (char === ",") {
      let cursor = index + 1
      while (cursor < text.length && /\s/.test(text[cursor])) cursor += 1
      if (text[cursor] === "}" || text[cursor] === "]") continue
    }
    output += char
  }
  return output
}

function parseJsonc(text) {
  if (typeof text !== "string") throw new ModelsError("invalid-jsonc")
  const source = text.replace(/^\uFEFF/, "")
  return JSON.parse(stripTrailingCommas(stripJsonComments(source)))
}

async function rawHttp(url, options = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? UPSTREAM_TIMEOUT_MS)
  timer.unref?.()
  try {
    let response
    try {
      response = await fetch(url, {
        method: options.method || "GET",
        headers: options.headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
      })
    } catch {
      throw new ModelsError(controller.signal.aborted ? "timeout" : "network")
    }
    let text
    try {
      text = await response.text()
    } catch {
      throw new ModelsError(controller.signal.aborted ? "timeout" : "network")
    }
    if (text.length > MAX_HTTP_CHARS) throw new ModelsError("response-too-large")
    let data
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = undefined
      }
    }
    return { ok: Boolean(response.ok), status: Number(response.status) || 0, data }
  } finally {
    clearTimeout(timer)
  }
}

function upstreamUrl(ctx, pathname) {
  let raw
  try {
    raw = ctx?.address?.()
  } catch {
    raw = undefined
  }
  if (typeof raw !== "string" || !raw.trim()) throw new ModelsError("upstream-unavailable")
  let base
  try {
    base = new URL(raw.trim())
  } catch {
    throw new ModelsError("upstream-unavailable")
  }
  if ((base.protocol !== "http:" && base.protocol !== "https:") || base.username || base.password) {
    throw new ModelsError("upstream-unavailable")
  }
  const prefix = base.pathname.replace(/\/+$/, "")
  base.pathname = `${prefix}${pathname}`
  base.search = ""
  base.hash = ""
  return base.href
}

async function upstreamRequest(ctx, method, pathname, body, options = {}) {
  const headers = { Accept: "application/json" }
  if (body !== undefined) headers["Content-Type"] = "application/json"
  return rawHttp(upstreamUrl(ctx, pathname), {
    method,
    headers,
    body,
    timeoutMs: options.timeoutMs ?? UPSTREAM_TIMEOUT_MS,
  })
}

function safeUpstreamMessage(data, secrets = []) {
  let message = ""
  if (isRecord(data)) {
    if (typeof data.error === "string") message = data.error
    else if (typeof data.message === "string") message = data.message
    else if (isRecord(data.error) && typeof data.error.message === "string") message = data.error.message
  }
  if (!message) return ""
  for (const secret of secrets) {
    if (typeof secret === "string" && secret) message = message.split(secret).join("***")
  }
  return message
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer ***")
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, "sk-***")
    .replace(/(https?:\/\/)[^/\s@]+@/gi, "$1***@")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240)
}

function cachePath(ctx) {
  if (typeof ctx?.profile !== "string" || !ctx.profile) throw new ModelsError("storage")
  return path.join(ctx.profile, CACHE_FILE)
}

function metaPath(ctx) {
  if (typeof ctx?.profile !== "string" || !ctx.profile) throw new ModelsError("storage")
  const stateDir = typeof ctx.stateDir === "string" && ctx.stateDir ? ctx.stateDir : path.join(ctx.profile, "state")
  return path.join(stateDir, META_FILE)
}

async function readJsonFile(target, fallback) {
  try {
    const text = (await fs.readFile(target, "utf8")).replace(/^\uFEFF/, "")
    const parsed = JSON.parse(text)
    return parsed
  } catch (error) {
    if (error?.code === "ENOENT" || error instanceof SyntaxError) return fallback
    return fallback
  }
}

async function atomicWriteJson(target, value) {
  const directory = path.dirname(target)
  const temp = path.join(directory, `.${path.basename(target)}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`)
  let handle
  try {
    await fs.mkdir(directory, { recursive: true })
    handle = await fs.open(temp, "w", 0o600)
    await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`, "utf8")
    await handle.sync()
    await handle.close()
    handle = undefined
    await fs.rename(temp, target)
  } catch {
    try {
      await handle?.close()
    } catch {}
    try {
      await fs.unlink(temp)
    } catch {}
    throw new ModelsError("storage")
  }
}

function emptyMeta() {
  return { version: 1, providers: {}, models: {} }
}

function normalizeMeta(raw) {
  const meta = emptyMeta()
  if (!isRecord(raw)) return meta
  if (isRecord(raw.providers)) {
    const entries = []
    for (const [rawId, value] of Object.entries(raw.providers)) {
      const id = rawId.trim().toLowerCase()
      if (!PROVIDER_PATTERN.test(id) || !isRecord(value) || value.managed !== true) continue
      entries.push([
        id,
        {
          managed: true,
          kind: value.kind === "magpie" ? "magpie" : "custom",
          baseURL: safeBaseURL(value.baseURL),
          name: displayText(value.name, 120),
          createdAt: typeof value.createdAt === "string" ? value.createdAt.slice(0, 40) : "",
        },
      ])
    }
    meta.providers = Object.fromEntries(entries)
  }
  if (isRecord(raw.models)) {
    const entries = []
    for (const [key, value] of Object.entries(raw.models)) {
      if (!isRecord(value) || key.length > 400) continue
      const entry = {}
      for (const flag of [
        "visionKnown",
        "toolsKnown",
        "effortsKnown",
        "reasoningKnown",
        "costKnown",
        "contextKnown",
        "outputKnown",
      ]) {
        if (value[flag] === true) entry[flag] = true
      }
      for (const field of ["contextSource", "outputSource"]) {
        if (typeof value[field] === "string" && LIMIT_SOURCES.has(value[field])) {
          entry[field] = value[field]
        }
      }
      if (Object.keys(entry).length > 0) entries.push([key, entry])
    }
    meta.models = Object.fromEntries(entries)
  }
  return meta
}

async function readMeta(ctx) {
  const raw = await readJsonFile(metaPath(ctx), emptyMeta())
  return normalizeMeta(raw)
}

async function saveMeta(ctx, meta) {
  await atomicWriteJson(metaPath(ctx), meta)
}

function normalizeCost(cost) {
  if (!isRecord(cost)) return null
  const input = nonNegativeNumber(cost.input)
  const output = nonNegativeNumber(cost.output)
  if (input === undefined || output === undefined) return null
  const cache = isRecord(cost.cache) ? cost.cache : {}
  return {
    input,
    output,
    cacheRead: nonNegativeNumber(cost.cache_read) ?? nonNegativeNumber(cache.read) ?? 0,
    cacheWrite: nonNegativeNumber(cost.cache_write) ?? nonNegativeNumber(cache.write) ?? 0,
  }
}

function summarizeConfig(data) {
  const providers = new Map()
  const providerIds = new Set()
  if (!isRecord(data) || !isRecord(data.provider)) return { providers, providerIds }
  for (const [rawId, entry] of Object.entries(data.provider)) {
    if (!isRecord(entry)) continue
    providerIds.add(rawId)
    const options = isRecord(entry.options) ? entry.options : {}
    const models = new Map()
    if (isRecord(entry.models)) {
      for (const [rawModelId, model] of Object.entries(entry.models)) {
        if (!isRecord(model)) continue
        const variants = isRecord(model.variants)
          ? Object.keys(model.variants).filter((key) => key && !RESERVED_KEYS.has(key)).slice(0, 100)
          : []
        const limit = isRecord(model.limit) ? model.limit : {}
        models.set(rawModelId, {
          attachment: typeof model.attachment === "boolean" ? model.attachment : undefined,
          modalitiesInput: Array.isArray(model.modalities?.input)
            ? model.modalities.input.filter((item) => typeof item === "string").slice(0, 16)
            : undefined,
          toolCall: typeof model.tool_call === "boolean" ? model.tool_call : undefined,
          reasoning: typeof model.reasoning === "boolean" ? model.reasoning : undefined,
          variantKeys: variants,
          limitContext: positiveInt(limit.context),
          limitOutput: positiveInt(limit.output),
        })
      }
    }
    providers.set(rawId, {
      name: displayText(entry.name, 120),
      hasCredential: Boolean(options.apiKey || options.tokenCommand),
      api: typeof entry.api === "string" ? entry.api : "",
      baseURL: typeof options.baseURL === "string" ? options.baseURL : "",
      models,
    })
  }
  return { providers, providerIds }
}

async function readConfigSummary(ctx) {
  try {
    const response = await upstreamRequest(ctx, "GET", "/global/config", undefined, { timeoutMs: 8_000 })
    if (!response.ok || !isRecord(response.data)) return { providers: new Map(), providerIds: new Set() }
    return summarizeConfig(response.data)
  } catch {
    return { providers: new Map(), providerIds: new Set() }
  }
}

function summarizeLocals(data) {
  const locals = new Map()
  if (!isRecord(data) || !Array.isArray(data.providers)) return locals
  for (const item of data.providers) {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id) continue
    locals.set(item.id, {
      name: displayText(item.name, 120),
      baseURL: typeof item.baseURL === "string" ? item.baseURL : "",
    })
  }
  return locals
}

async function readLocalProviders(ctx) {
  try {
    const response = await upstreamRequest(ctx, "GET", "/settings/local", undefined, { timeoutMs: 8_000 })
    if (!response.ok) return new Map()
    return summarizeLocals(response.data)
  } catch {
    return new Map()
  }
}

function providersFromResponse(data) {
  const byId = new Map()
  if (Array.isArray(data.all)) {
    for (const item of data.all) {
      if (isRecord(item) && typeof item.id === "string" && item.id && !byId.has(item.id)) byId.set(item.id, item)
    }
  } else if (isRecord(data.all)) {
    for (const [id, item] of Object.entries(data.all)) {
      if (isRecord(item) && !byId.has(id)) byId.set(id, item)
    }
  }
  const rawConnected = Array.isArray(data.connected)
    ? data.connected
    : isRecord(data.connected)
      ? Object.keys(data.connected)
      : []
  const connected = []
  const seen = new Set()
  for (const id of rawConnected) {
    if (typeof id !== "string" || !id || seen.has(id)) continue
    seen.add(id)
    connected.push(id)
  }
  return { byId, connected }
}

async function readProviderResponse(ctx) {
  const response = await upstreamRequest(ctx, "GET", "/provider")
  if (!response.ok) throw new ModelsError("upstream-http", { httpStatus: response.status })
  if (!isRecord(response.data)) throw new ModelsError("upstream-invalid")
  return response.data
}

function observedEfforts(model) {
  const fromVariants = isRecord(model?.variants)
    ? Object.keys(model.variants).filter((key) => key && key !== "default" && key !== "standard")
    : []
  if (fromVariants.length > 0) return sortEfforts(fromVariants)
  const fromOptions = []
  if (Array.isArray(model?.reasoningOptions)) {
    for (const option of model.reasoningOptions) {
      if (!isRecord(option) || option.type !== "effort" || !Array.isArray(option.values)) continue
      for (const value of option.values) {
        if (typeof value === "string") fromOptions.push(value)
      }
    }
  }
  return sortEfforts(fromOptions)
}

function modalityArray(flags, defaultValue) {
  const source = isRecord(flags) ? flags : {}
  const list = ["text", "audio", "image", "video", "pdf"].filter((name) => source[name] === true)
  if (list.length === 0) return defaultValue
  return list
}

function providerKindOf(metaProvider, localSetting) {
  if (metaProvider?.managed) return metaProvider.kind === "magpie" ? "magpie" : "custom"
  if (localSetting) return "local"
  return "upstream"
}

function providerSource(kind, provider, configProvider) {
  if (kind === "custom" || kind === "magpie") return "managed"
  if (kind === "local") return "local"
  if (provider.source === "api" || provider.source === "workspace") return "api"
  if (provider.source === "custom" && SUBSCRIPTION_PROVIDERS.has(provider.id)) return "api"
  if (provider.source === "config" || configProvider?.hasCredential) return "config"
  if (provider.source === "env") return "env"
  return "unknown"
}

async function loadOverviewData(ctx) {
  const [providerResponse, configSummary, locals, meta] = await Promise.all([
    readProviderResponse(ctx),
    readConfigSummary(ctx),
    readLocalProviders(ctx),
    readMeta(ctx).catch(() => emptyMeta()),
  ])
  const { byId, connected } = providersFromResponse(providerResponse)
  const publicModels = []
  const cacheModels = []
  const internalModels = new Map()
  const providerMap = new Map()

  for (const providerId of connected) {
    const provider = byId.get(providerId) || { id: providerId, models: {} }
    const metaProvider = own(meta.providers, providerId)
    const localSetting = locals.get(providerId)
    const configProvider = configSummary.providers.get(providerId)
    const kind = providerKindOf(metaProvider, localSetting)
    const customLike = Boolean(metaProvider?.managed || localSetting)
    const liveBaseURL = configProvider?.baseURL || localSetting?.baseURL || configProvider?.api || ""
    const rawBaseURL = metaProvider?.baseURL || liveBaseURL
    const baseURL = safeBaseURL(rawBaseURL)
    const providerName =
      displayText(provider.name, 120) ||
      metaProvider?.name ||
      localSetting?.name ||
      displayText(configProvider?.name, 120) ||
      providerId
    const modelEntries = isRecord(provider.models) ? Object.entries(provider.models) : []
    if (modelEntries.length === 0) continue
    for (const [modelKey, rawModel] of modelEntries) {
      if (!isRecord(rawModel) || RESERVED_KEYS.has(modelKey)) continue
      let modelId
      try {
        modelId = modelIdOf(modelKey)
      } catch {
        continue
      }
      const id = `${providerId}/${modelId}`
      const metaModel = own(meta.models, id)
      const confModel = configProvider?.models.get(modelId)
      const name = displayText(rawModel.name, 160) || modelId
      const capabilities = isRecord(rawModel.capabilities) ? rawModel.capabilities : {}
      const input = isRecord(capabilities.input) ? capabilities.input : {}
      const output = isRecord(capabilities.output) ? capabilities.output : {}
      const api = isRecord(rawModel.api) ? rawModel.api : {}
      const npm = typeof api.npm === "string" ? api.npm : ""
      const apiModelId = typeof api.id === "string" && api.id ? api.id : modelId
      const limit = isRecord(rawModel.limit) ? rawModel.limit : {}
      const context = positiveInt(limit.context)
      const outputLimit = positiveInt(limit.output)
      const observed = observedEfforts(rawModel)
      const confHasVision = Boolean(
        confModel &&
          (typeof confModel.attachment === "boolean" || Array.isArray(confModel.modalitiesInput)),
      )
      const confHasEfforts = Boolean(confModel && confModel.variantKeys.length > 0)
      const visionKnown = customLike ? confHasVision : true
      const toolsKnown = customLike ? Boolean(metaModel?.toolsKnown || confModel?.toolCall === false) : true
      const effortsKnown = customLike ? Boolean(metaModel?.effortsKnown || confHasEfforts) : true
      const reasoningKnown = customLike ? Boolean(metaModel?.reasoningKnown) : true
      const { contextKnown, contextSource, outputKnown, outputSource } = resolveOverviewLimitSources({
        customLike,
        context,
        outputLimit,
        metaModel,
        confModel,
      })
      const costValue = normalizeCost(rawModel.cost)
      const costKnown = costValue !== null && (!customLike ||
        (providerId === MAGPIE_PROVIDER_ID && metaModel?.costKnown === true))
      const supportsEffortEdit = customLike || EFFORT_ADAPTERS.has(npm)
      const cappedOutput = modalityArray(output, ["text"])
      const inputFlags = modalityArray(input, ["text"])

      let testable = false
      let testUnsupportedReason = ""
      if (!TEST_ADAPTERS.has(npm)) testUnsupportedReason = "unsupported-adapter"
      else if (!rawBaseURL || !baseURL) testUnsupportedReason = "no-base-url"
      else {
        try {
          normalizeServiceURL(rawBaseURL)
          testable = true
        } catch (error) {
          testUnsupportedReason = error?.code === "insecure-url" ? "insecure-url" : "invalid-base-url"
        }
      }

      const model = {
        id,
        providerId,
        providerName,
        modelId,
        apiModelId,
        name,
        efforts: effortsKnown ? observed : [],
        effortsKnown,
        vision: input.image === true,
        visionKnown,
        tools: capabilities.toolcall === true,
        toolsKnown,
        reasoning: capabilities.reasoning === true,
        reasoningKnown,
        context: context ?? null,
        contextKnown,
        contextSource,
        output: outputLimit ?? null,
        outputKnown,
        outputSource,
        cost: costKnown ? costValue : null,
        costKnown,
        npm,
        baseURL,
        kind,
        managed: metaProvider?.managed === true,
        removable: metaProvider?.managed === true && !(kind === "magpie" && providerId === MAGPIE_PROVIDER_ID),
        supportsEffortEdit,
        testable,
        testUnsupportedReason,
        modalities: {
          input: inputFlags,
          output: cappedOutput,
        },
      }
      if (!effortsKnown && observed.length > 0) model.inferredEfforts = observed
      publicModels.push(model)
      internalModels.set(id, {
        rawModel,
        confModel,
        metaModel,
        metaProvider,
        liveBaseURL,
        model,
        providerId,
        modelId,
        customLike,
        npm,
      })
      const cacheItem = { id, name, efforts: model.efforts }
      if (visionKnown) cacheItem.vision = model.vision
      if (toolsKnown) cacheItem.tools = model.tools
      cacheModels.push(cacheItem)
      if (!providerMap.has(providerId)) {
        providerMap.set(providerId, {
          id: providerId,
          name: providerName,
          source: providerSource(kind, provider, configProvider),
          baseURL,
          kind,
          managed: metaProvider?.managed === true,
          removable: metaProvider?.managed === true && !(kind === "magpie" && providerId === MAGPIE_PROVIDER_ID),
          modelCount: 0,
        })
      }
      providerMap.get(providerId).modelCount += 1
    }
  }

  const providers = [...providerMap.values()].sort(
    (left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id),
  )
  publicModels.sort(
    (left, right) =>
      left.providerName.localeCompare(right.providerName) ||
      left.name.localeCompare(right.name) ||
      left.id.localeCompare(right.id),
  )
  cacheModels.sort((left, right) => left.id.localeCompare(right.id))
  return {
    providers,
    ignoredEnvKeys: ctx.ignoredEnvKeys ?? [],
    models: publicModels,
    internalModels,
    cacheModels,
    configProviderIds: configSummary.providerIds,
    localProviderIds: new Set(locals.keys()),
    allProviderIds: new Set(byId.keys()),
    connectedIds: new Set(connected),
    generatedAt: new Date().toISOString(),
    meta,
  }
}

async function writeCache(ctx, cache) {
  if (!Array.isArray(cache)) throw new ModelsError("storage")
  await atomicWriteJson(cachePath(ctx), cache)
}

function normalizeCache(raw) {
  if (!Array.isArray(raw)) return []
  const items = []
  const seen = new Set()
  for (const item of raw) {
    if (!isRecord(item)) continue
    if (typeof item.id !== "string" || typeof item.name !== "string" || !Array.isArray(item.efforts)) continue
    const id = item.id.trim()
    if (!id || seen.has(id) || id.length > 300) continue
    const efforts = sortEfforts(item.efforts.filter((value) => typeof value === "string"))
    const normalized = { id, name: displayText(item.name, 160) || id, efforts }
    if (typeof item.vision === "boolean") normalized.vision = item.vision
    if (typeof item.tools === "boolean") normalized.tools = item.tools
    seen.add(id)
    items.push(normalized)
    if (items.length >= 10_000) break
  }
  return items
}

async function readCache(ctx) {
  try {
    return normalizeCache(await readJsonFile(cachePath(ctx), []))
  } catch {
    return []
  }
}

function publicOverview(data) {
  return {
    ok: true,
    generatedAt: data.generatedAt,
    providers: data.providers,
    ignoredEnvKeys: data.ignoredEnvKeys,
    models: data.models,
  }
}

async function refreshAndCache(ctx) {
  const data = await loadOverviewData(ctx)
  await writeCache(ctx, data.cacheModels)
  return data
}

async function modelsList(ctx) {
  return withQueue(scopeOf(ctx), async () => {
    try {
      const data = await refreshAndCache(ctx)
      return data.cacheModels
    } catch (error) {
      if (error instanceof ModelsError && error.code === "storage") {
        try {
          const data = await loadOverviewData(ctx)
          return data.cacheModels
        } catch {
          return readCache(ctx)
        }
      }
      return readCache(ctx)
    }
  })
}

async function modelsOverview(ctx) {
  return withQueue(scopeOf(ctx), async () => {
    try {
      const data = await refreshAndCache(ctx)
      return publicOverview(data)
    } catch (error) {
      return failureFrom(error)
    }
  })
}

function extractEntryId(entry) {
  const value = typeof entry === "string" ? entry : isRecord(entry) ? entry.id ?? entry.slug ?? entry.name : ""
  if (typeof value !== "string") return null
  try {
    return modelIdOf(value)
  } catch {
    return null
  }
}

function catalogEntries(data) {
  let source
  if (Array.isArray(data)) source = data
  else if (isRecord(data)) {
    if (Array.isArray(data.data)) source = data.data
    else if (Array.isArray(data.models)) source = data.models
    else if (isRecord(data.models)) {
      source = Object.entries(data.models).map(([id, value]) => (isRecord(value) ? { id, ...value } : { id }))
    }
  }
  if (!Array.isArray(source)) return []
  const entries = []
  for (const item of source) {
    if (typeof item === "string") {
      try {
        const id = modelIdOf(item)
        entries.push({ id, name: id })
      } catch {}
      continue
    }
    if (!isRecord(item)) continue
    const id = extractEntryId(item)
    if (id) entries.push({ ...item, id })
  }
  return entries
}

function discoveryErrorCode(message) {
  const text = message.toLowerCase()
  if (/\b(?:401|403)\b|unauthori[sz]ed|forbidden/.test(text)) return "auth"
  if (/\b(?:402|429)\b|quota|rate.?limit/.test(text)) return "quota"
  if (/timeout|timed out|abort/.test(text)) return "timeout"
  return "discovery-failed"
}

async function discoverModels(ctx, payload) {
  const input = isRecord(payload) ? payload : {}
  try {
    const service = normalizeServiceURL(input.url)
    const key = normalizedSecret(input.key)
    const authKey = key && key !== PLACEHOLDER_KEY ? key : undefined
    const response = await upstreamRequest(ctx, "POST", "/settings/local/models", {
      url: service.url,
      ...(authKey ? { key: authKey } : {}),
    }, { timeoutMs: DISCOVERY_TIMEOUT_MS })
    if (!response.ok) throw new ModelsError("discovery-failed", { httpStatus: response.status })
    if (!isRecord(response.data)) throw new ModelsError("upstream-invalid")
    const message = safeUpstreamMessage(response.data, authKey ? [authKey] : [])
    if (message) {
      return failure(discoveryErrorCode(message), { message })
    }
    const ids = []
    const seen = new Set()
    if (Array.isArray(response.data.models)) {
      for (const raw of response.data.models) {
        if (typeof raw !== "string") continue
        let id
        try {
          id = modelIdOf(raw)
        } catch {
          continue
        }
        if (seen.has(id)) continue
        seen.add(id)
        ids.push(id)
        if (ids.length >= MAX_MODELS) break
      }
    }
    const baseURL = normalizeServiceURL(response.data.baseURL ?? service.url).url
    let metadataById = new Map()
    if (ids.length > 0) {
      try {
        const headers = { Accept: "application/json" }
        if (authKey) headers.Authorization = `Bearer ${authKey}`
        const direct = await rawHttp(`${baseURL}/models`, {
          method: "GET",
          headers,
          timeoutMs: DISCOVERY_TIMEOUT_MS,
        })
        if (direct.ok && direct.data !== undefined) {
          const parsed = catalogEntries(direct.data)
          for (const entry of parsed) metadataById.set(entry.id, entry)
        }
      } catch {}
    }
    const models = ids.map((id) => {
      const fallback = extractMetadataFromEntry(undefined, id)
      return metadataById.has(id) ? extractMetadataFromEntry(metadataById.get(id), id) : fallback
    })
    const metadataAvailable = models.some(
      (model) =>
        model.visionKnown ||
        model.toolsKnown ||
        model.effortsKnown ||
        model.reasoningKnown ||
        model.contextKnown ||
        model.outputKnown,
    )
    return {
      ok: true,
      baseURL,
      connector: "custom",
      metadataAvailable,
      models,
    }
  } catch (error) {
    return failureFrom(error)
  }
}

function normalizeDiscoveredModels(value) {
  if (!Array.isArray(value)) throw new ModelsError("invalid")
  if (value.length === 0 || value.length > MAX_MODELS) throw new ModelsError("invalid")
  const models = []
  const seen = new Set()
  for (const item of value) {
    if (typeof item === "string") {
      const id = modelIdOf(item)
      if (seen.has(id)) continue
      seen.add(id)
      models.push({ id, name: id })
      continue
    }
    if (!isRecord(item)) throw new ModelsError("invalid")
    const id = modelIdOf(item.id)
    if (seen.has(id)) continue
    seen.add(id)
    const name = displayText(item.name, 120) || id
    const model = { id, name }
    if (item.visionKnown === true && typeof item.vision === "boolean") {
      model.visionKnown = true
      model.vision = item.vision
    }
    if (item.toolsKnown === true && typeof item.tools === "boolean") {
      model.toolsKnown = true
      model.tools = item.tools
    }
    if (item.reasoningKnown === true && typeof item.reasoning === "boolean") {
      model.reasoningKnown = true
      model.reasoning = item.reasoning
    }
    if (item.effortsKnown === true && Array.isArray(item.efforts)) {
      model.effortsKnown = true
      model.efforts = effortList(item.efforts, true)
    }
    if (item.contextKnown === true && positiveInt(item.context) !== undefined) {
      model.contextKnown = true
      model.context = positiveInt(item.context)
      const source = normalizeLimitSource(item.contextSource)
      if (source === "manual" || source === "config" || source === "catalog") model.contextSource = source
    }
    if (item.outputKnown === true && positiveInt(item.output) !== undefined) {
      model.outputKnown = true
      model.output = positiveInt(item.output)
      const source = normalizeLimitSource(item.outputSource)
      if (source === "manual" || source === "config" || source === "catalog") model.outputSource = source
    }
    models.push(model)
  }
  if (models.length === 0) throw new ModelsError("invalid")
  return models
}

function providerIdFor(url) {
  const parsed = new URL(url)
  if (parsed.port) return `local-${parsed.port}`
  const host = parsed.hostname
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36)
  return `custom-${host || "service"}`
}

function providerConfigPatch(providerId, models, npm, options = {}) {
  const entries = []
  const metadata = {}
  const contextLimit = positiveInt(options.contextLimit)
  for (const source of models) {
    const patch = {}
    const flags = {}
    const name = displayText(source.name, 120)
    if (name && name !== source.id) patch.name = name
    if (source.visionKnown) {
      patch.attachment = source.vision
      patch.modalities = {
        input: source.vision ? ["text", "image"] : ["text"],
        output: ["text"],
      }
    }
    if (source.toolsKnown) {
      patch.tool_call = source.tools
      flags.toolsKnown = true
    }
    if (source.reasoningKnown && typeof source.reasoning === "boolean") {
      patch.reasoning = source.reasoning
      flags.reasoningKnown = true
    }
    if (source.effortsKnown) {
      flags.effortsKnown = true
      if (source.efforts.length > 0) {
        patch.reasoning = true
        flags.reasoningKnown = true
        patch.variants = variantsPatchForEfforts(source.efforts, npm)
      }
    }
    const resolved = resolveInitialLimits(source, contextLimit)
    if (source.contextKnown || source.outputKnown || contextLimit !== undefined) {
      patch.limit = {
        context: resolved.context,
        output: resolved.output,
      }
    }
    if (resolved.contextKnown) flags.contextKnown = true
    flags.contextSource = resolved.contextSource
    if (resolved.outputKnown) flags.outputKnown = true
    flags.outputSource = resolved.outputSource
    if (Object.keys(patch).length > 0) entries.push([source.id, patch])
    if (Object.keys(flags).length > 0) metadata[`${providerId}/${source.id}`] = flags
  }
  return {
    patch: entries.length > 0 ? { provider: { [providerId]: { models: Object.fromEntries(entries) } } } : null,
    metadata,
  }
}

async function disableExtraActiveVariants(ctx, providerId, targetsByModel) {
  const modelIds = Object.keys(targetsByModel)
  if (modelIds.length === 0) return 0
  const response = await readProviderResponse(ctx)
  const { byId, connected } = providersFromResponse(response)
  if (!connected.includes(providerId)) return 0
  const provider = byId.get(providerId)
  if (!isRecord(provider?.models)) return 0
  const patches = []
  for (const modelId of modelIds) {
    const model = provider.models[modelId]
    if (!isRecord(model) || !isRecord(model.variants)) continue
    const target = new Set(targetsByModel[modelId])
    const disabled = {}
    for (const key of Object.keys(model.variants)) {
      if (!validVariantKey(key) || target.has(key)) continue
      disabled[key] = { disabled: true }
    }
    if (Object.keys(disabled).length > 0) patches.push([modelId, { variants: disabled }])
  }
  if (patches.length === 0) return 0
  const modelsPatch = Object.fromEntries(patches)
  const providerPatch = Object.fromEntries([[providerId, { models: modelsPatch }]])
  const patched = await upstreamRequest(ctx, "PATCH", "/global/config", { provider: providerPatch })
  if (!patched.ok) throw new ModelsError("config-update-failed", { httpStatus: patched.status })
  return patches.length
}

async function connectCustom(ctx, payload) {
  const input = isRecord(payload) ? payload : {}
  let service
  let userKey
  let key
  let models
  let providerId
  let providerName
  let contextLimit
  try {
    service = normalizeServiceURL(input.url)
    userKey = normalizedSecret(input.key)
    key = userKey || PLACEHOLDER_KEY
    models = normalizeDiscoveredModels(input.models)
    providerId =
      input.id == null || input.id === ""
        ? providerIdFor(service.url)
        : String(input.id).trim().toLowerCase()
    if (!PROVIDER_PATTERN.test(providerId) || RESERVED_KEYS.has(providerId)) {
      throw new ModelsError("invalid")
    }
    providerName = displayText(input.name, 120) || defaultProviderName(ctx)
    if (input.contextLimit != null && input.contextLimit !== "") {
      const value = Number(input.contextLimit)
      if (!Number.isSafeInteger(value) || value < 1024 || value > 2_097_152) throw new ModelsError("invalid")
      contextLimit = value
    }
  } catch (error) {
    return failureFrom(error)
  }

  return withQueue(scopeOf(ctx), async () => {
    const pendingKey = `${scopeOf(ctx)}:${providerId}`
    if (pendingProviders.has(pendingKey)) return failure("busy")
    pendingProviders.add(pendingKey)
    let created = false
    try {
      const existing = await loadOverviewData(ctx)
      if (
        existing.allProviderIds.has(providerId) ||
        existing.configProviderIds.has(providerId) ||
        existing.localProviderIds.has(providerId)
      ) {
        return failure("provider-exists", { providerId })
      }
      const createPayload = {
        url: service.url,
        id: providerId,
        name: providerName,
        models: models.map((item) => item.id),
        key,
        ...(contextLimit ? { contextLimit } : {}),
      }
      const response = await upstreamRequest(ctx, "POST", "/settings/local", createPayload)
      if (!response.ok) {
        const message = safeUpstreamMessage(response.data, userKey ? [userKey] : [])
        return failure("provider-rejected", {
          httpStatus: response.status,
          ...(message ? { message } : {}),
        })
      }
      if (!isRecord(response.data) || typeof response.data.id !== "string") {
        throw new ModelsError("upstream-invalid")
      }
      const createdId = response.data.id
      if (createdId !== providerId) throw new ModelsError("upstream-invalid")
      created = true

      const npm = "@ai-sdk/openai-compatible"
      const generated = providerConfigPatch(providerId, models, npm, { contextLimit })
      if (generated.patch) {
        const patched = await upstreamRequest(ctx, "PATCH", "/global/config", generated.patch)
        if (!patched.ok) {
          throw new ModelsError("config-update-failed", { httpStatus: patched.status })
        }
      }
      const exactTargets = Object.fromEntries(
        models.filter((item) => item.effortsKnown === true).map((item) => [item.id, item.efforts || []]),
      )
      if (generated.patch && Object.keys(exactTargets).length > 0) {
        await disableExtraActiveVariants(ctx, providerId, exactTargets)
      }
      const meta = existing.meta
      const nextProviders = Object.fromEntries(
        Object.entries(meta.providers).filter(([id]) => id !== providerId),
      )
      nextProviders[providerId] = {
        managed: true,
        kind: "custom",
        baseURL: service.url,
        name: providerName,
        createdAt: new Date().toISOString(),
      }
      const nextModels = Object.fromEntries(
        Object.entries(meta.models).filter(([key]) => !key.startsWith(`${providerId}/`)),
      )
      for (const [key, flags] of Object.entries(generated.metadata)) nextModels[key] = flags
      await saveMeta(ctx, { version: 1, providers: nextProviders, models: nextModels })
      try {
        const refreshed = await refreshAndCache(ctx)
        return {
          ok: true,
          provider: refreshed.providers.find((item) => item.id === providerId) || {
            id: providerId,
            name: providerName,
            source: "managed",
            baseURL: service.url,
            kind: "custom",
            managed: true,
            removable: true,
            modelCount: models.length,
          },
        }
      } catch (error) {
        return {
          ok: true,
          provider: {
            id: providerId,
            name: providerName,
            source: "managed",
            baseURL: service.url,
            kind: "custom",
            managed: true,
            removable: true,
            modelCount: models.length,
          },
          warning: error instanceof ModelsError ? error.code : "refresh-failed",
        }
      }
    } catch (error) {
      if (created) {
        let rolledBack = false
        try {
          const deleted = await upstreamRequest(ctx, "DELETE", `/settings/local/${encodeURIComponent(providerId)}`)
          rolledBack = deleted.ok
          if (rolledBack) {
            const meta = await readMeta(ctx).catch(() => emptyMeta())
            const providers = Object.fromEntries(
              Object.entries(meta.providers).filter(([id]) => id !== providerId),
            )
            const models = Object.fromEntries(
              Object.entries(meta.models).filter(([key]) => !key.startsWith(`${providerId}/`)),
            )
            await saveMeta(ctx, { version: 1, providers, models }).catch(() => {})
          }
        } catch {}
        if (!rolledBack) return failure("partial-created", { providerId })
      }
      return failureFrom(error)
    } finally {
      pendingProviders.delete(pendingKey)
    }
  })
}

function validVariantKey(key) {
  return (
    typeof key === "string" &&
    key.length <= 64 &&
    !RESERVED_KEYS.has(key.toLowerCase()) &&
    key !== "default" &&
    key !== "standard" &&
    EFFORT_PATTERN.test(key)
  )
}

async function setCapabilities(ctx, payload) {
  const input = isRecord(payload) ? payload : {}
  const hasVision = Object.hasOwn(input, "vision")
  const hasTools = Object.hasOwn(input, "tools")
  const hasEfforts = Object.hasOwn(input, "efforts")
  if (!hasVision && !hasTools && !hasEfforts) return failure("invalid")
  if (typeof input.id !== "string" || !input.id.trim() || input.id.length > 400 || /[\u0000-\u001f\u007f]/.test(input.id)) {
    return failure("invalid")
  }
  const id = input.id.trim()
  let efforts
  try {
    if (hasVision && typeof input.vision !== "boolean") throw new ModelsError("invalid")
    if (hasTools && typeof input.tools !== "boolean") throw new ModelsError("invalid")
    if (hasEfforts) efforts = effortList(input.efforts, true)
  } catch (error) {
    return failureFrom(error)
  }

  return withQueue(scopeOf(ctx), async () => {
    try {
      const data = await loadOverviewData(ctx)
      const entry = data.internalModels.get(id)
      if (!entry) return failure("not-found")
      if (hasEfforts && !entry.model.supportsEffortEdit) return failure("efforts-unsupported")
      const patch = {}
      const metaFlags = {}

      if (hasVision) {
        const currentInput = Array.isArray(entry.model.modalities.input)
          ? entry.model.modalities.input
          : ["text"]
        const inputSet = new Set(currentInput.filter((name) => ["text", "audio", "image", "video", "pdf"].includes(name)))
        inputSet.add("text")
        if (input.vision) inputSet.add("image")
        else inputSet.delete("image")
        const output = Array.isArray(entry.model.modalities.output)
          ? entry.model.modalities.output.filter((name) => ["text", "audio", "image", "video", "pdf"].includes(name))
          : ["text"]
        patch.attachment = input.vision
        patch.modalities = {
          input: ["text", "audio", "image", "video", "pdf"].filter((name) => inputSet.has(name)),
          output: output.length > 0 ? output : ["text"],
        }
      }
      if (hasTools) {
        patch.tool_call = input.tools
        metaFlags.toolsKnown = true
      }
      if (hasEfforts) {
        const targetSet = new Set(efforts)
        const activeKeys = isRecord(entry.rawModel?.variants)
          ? Object.keys(entry.rawModel.variants).filter(validVariantKey)
          : []
        const activeSet = new Set(activeKeys)
        const configuredKeys = Array.isArray(entry.confModel?.variantKeys)
          ? entry.confModel.variantKeys.filter(validVariantKey)
          : []
        const variantPatch = new Map()
        for (const current of new Set([...activeKeys, ...configuredKeys])) {
          if (!targetSet.has(current)) variantPatch.set(current, { disabled: true })
        }
        for (const effort of efforts) {
          if (activeSet.has(effort)) {
            variantPatch.set(effort, { disabled: false })
          } else {
            variantPatch.set(effort, {
              disabled: false,
              ...(entry.npm === "@openrouter/ai-sdk-provider"
                ? { reasoning: { effort } }
                : { reasoningEffort: effort }),
            })
          }
        }
        if (variantPatch.size > 0) patch.variants = Object.fromEntries(variantPatch)
        if (efforts.length > 0) {
          patch.reasoning = true
          metaFlags.reasoningKnown = true
        }
        metaFlags.effortsKnown = true
      }

      const hasPatch = Object.keys(patch).length > 0
      if (hasPatch) {
        const modelPatches = Object.fromEntries([[entry.modelId, patch]])
        const providerPatches = Object.fromEntries([[entry.providerId, { models: modelPatches }]])
        const response = await upstreamRequest(ctx, "PATCH", "/global/config", { provider: providerPatches })
        if (!response.ok) {
          return failure("config-update-failed", { httpStatus: response.status })
        }
      }
      if (hasEfforts && hasPatch) {
        try {
          await disableExtraActiveVariants(ctx, entry.providerId, { [entry.modelId]: efforts })
        } catch (error) {
          return {
            ok: false,
            code: error instanceof ModelsError ? error.code : "config-update-failed",
            ...(error instanceof ModelsError ? error.extra : {}),
            applied: true,
          }
        }
      }

      if (entry.customLike && Object.keys(metaFlags).length > 0) {
        const nextProviders = Object.fromEntries(Object.entries(data.meta.providers))
        const nextModels = Object.fromEntries(Object.entries(data.meta.models))
        nextModels[id] = { ...(isRecord(nextModels[id]) ? nextModels[id] : {}), ...metaFlags }
        try {
          await saveMeta(ctx, { version: 1, providers: nextProviders, models: nextModels })
        } catch (error) {
          return failure("metadata-save-failed", { applied: hasPatch })
        }
      }

      try {
        const refreshed = await refreshAndCache(ctx)
        return {
          ok: true,
          id,
          model: refreshed.models.find((model) => model.id === id) || null,
        }
      } catch (error) {
        return { ok: true, id, warning: error instanceof ModelsError ? error.code : "refresh-failed" }
      }
    } catch (error) {
      return failureFrom(error)
    }
  })
}

async function renameEntry(ctx, payload) {
  const input = isRecord(payload) ? payload : {}
  if (typeof input.providerId !== "string") return failure("invalid")
  const providerId = input.providerId.trim()
  if (
    !providerId ||
    providerId.length > 100 ||
    /[\u0000-\u001f\u007f]/.test(providerId) ||
    RESERVED_KEYS.has(providerId.toLowerCase())
  ) {
    return failure("invalid")
  }
  const hasModelId = input.modelId !== undefined && input.modelId !== null && input.modelId !== ""
  let modelId
  if (hasModelId) {
    try {
      modelId = modelIdOf(input.modelId)
    } catch {
      return failure("invalid")
    }
  }
  if (input.name !== undefined && input.name !== null && typeof input.name !== "string") {
    return failure("invalid")
  }
  const cleaned = input.name == null ? "" : displayText(input.name, 120)

  return withQueue(scopeOf(ctx), async () => {
    try {
      const data = await loadOverviewData(ctx)
      if (hasModelId) {
        const id = `${providerId}/${modelId}`
        if (!data.internalModels.has(id)) return failure("not-found")
        const nextName = cleaned || modelId
        const modelPatch = Object.fromEntries([[modelId, { name: nextName }]])
        const providerPatch = Object.fromEntries([[providerId, { models: modelPatch }]])
        const response = await upstreamRequest(ctx, "PATCH", "/global/config", { provider: providerPatch })
        if (!response.ok) return failure("config-update-failed", { httpStatus: response.status })
        try {
          await refreshAndCache(ctx)
        } catch (error) {
          return {
            ok: true,
            providerId,
            modelId,
            name: nextName,
            warning: error instanceof ModelsError ? error.code : "refresh-failed",
          }
        }
        return { ok: true, providerId, modelId, name: nextName }
      }

      const metaProvider = own(data.meta.providers, providerId)
      const providerExists =
        data.connectedIds.has(providerId) ||
        data.allProviderIds.has(providerId) ||
        data.configProviderIds.has(providerId) ||
        data.localProviderIds.has(providerId) ||
        Boolean(metaProvider?.managed)
      if (!providerExists) return failure("not-found")
      const nextName = cleaned || defaultProviderName(ctx)
      const providerPatch = Object.fromEntries([[providerId, { name: nextName }]])
      const response = await upstreamRequest(ctx, "PATCH", "/global/config", { provider: providerPatch })
      if (!response.ok) return failure("config-update-failed", { httpStatus: response.status })
      let warning = ""
      if (metaProvider?.managed) {
        const nextProviders = Object.fromEntries(Object.entries(data.meta.providers))
        nextProviders[providerId] = { ...metaProvider, name: nextName }
        try {
          await saveMeta(ctx, { version: 1, providers: nextProviders, models: data.meta.models })
        } catch {
          return failure("metadata-save-failed", { applied: true })
        }
      }
      try {
        await refreshAndCache(ctx)
      } catch (error) {
        warning = error instanceof ModelsError ? error.code : "refresh-failed"
      }
      return { ok: true, providerId, name: nextName, ...(warning ? { warning } : {}) }
    } catch (error) {
      return failureFrom(error)
    }
  })
}

async function fetchProviderCatalog(ctx, rawBaseURL, providerId, options = {}) {
  let base
  try {
    base = normalizeServiceURL(rawBaseURL)
  } catch (error) {
    return failure(error instanceof ModelsError ? error.code : "invalid-url")
  }
  const timeoutMs = options.timeoutMs ?? DISCOVERY_TIMEOUT_MS
  let credential
  try {
    credential = await credentialForProvider(ctx, providerId, { timeoutMs: Math.min(8_000, timeoutMs) })
  } catch (error) {
    return failureFrom(error)
  }
  const authKey = credential.key && credential.key !== PLACEHOLDER_KEY ? credential.key : ""
  if (!authKey && !base.loopback) {
    return failure("credential-unavailable", { reason: "missing-key" })
  }
  const headers = { Accept: "application/json" }
  if (authKey) headers.Authorization = `Bearer ${authKey}`
  let response
  try {
    response = await rawHttp(`${base.url}/models`, {
      method: "GET",
      headers,
      timeoutMs,
    })
  } catch (error) {
    return failureFrom(error)
  }
  if (!response.ok) {
    const code = response.status === 401 || response.status === 403 ? "auth" : "discovery-failed"
    return failure(code, { httpStatus: response.status })
  }
  if (response.data === undefined) return failure("upstream-invalid")
  const catalogById = new Map()
  for (const item of catalogEntries(response.data)) {
    if (!catalogById.has(item.id)) catalogById.set(item.id, item)
  }
  return { ok: true, baseURL: base.url, catalogById }
}

async function setLimits(ctx, payload) {
  const input = isRecord(payload) ? payload : {}
  if (typeof input.id !== "string" || !input.id.trim() || input.id.length > 400 || /[\u0000-\u001f\u007f]/.test(input.id)) {
    return failure("invalid")
  }
  const id = input.id.trim()
  const pair = validLimitPair(input.context, input.output)
  if (!pair) return failure("invalid")

  return withQueue(scopeOf(ctx), async () => {
    try {
      const data = await loadOverviewData(ctx)
      const entry = data.internalModels.get(id)
      if (!entry) return failure("not-found")
      const needPatch =
        entry.confModel?.limitContext !== pair.context ||
        entry.confModel?.limitOutput !== pair.output
      const needMeta =
        entry.metaModel?.contextSource !== "manual" ||
        entry.metaModel?.outputSource !== "manual" ||
        entry.metaModel?.contextKnown !== true ||
        entry.metaModel?.outputKnown !== true
      if (!needPatch && !needMeta) {
        return { ok: true, changed: false, model: entry.model }
      }
      if (needPatch) {
        if (!(await canApplyAutoUpdate(ctx))) return failure("busy")
        const modelPatches = Object.fromEntries([[entry.modelId, { limit: pair }]])
        const providerPatches = Object.fromEntries([[entry.providerId, { models: modelPatches }]])
        const response = await upstreamRequest(ctx, "PATCH", "/global/config", { provider: providerPatches })
        if (!response.ok) return failure("config-update-failed", { httpStatus: response.status })
      }
      if (needMeta) {
        const nextProviders = Object.fromEntries(Object.entries(data.meta.providers))
        const nextModels = Object.fromEntries(Object.entries(data.meta.models))
        nextModels[id] = applyLimitMeta(nextModels[id], {
          contextKnown: true,
          contextSource: "manual",
          outputKnown: true,
          outputSource: "manual",
        })
        try {
          await saveMeta(ctx, { version: 1, providers: nextProviders, models: nextModels })
        } catch {
          return failure("metadata-save-failed", { applied: needPatch })
        }
      }
      try {
        const refreshed = await refreshAndCache(ctx)
        return {
          ok: true,
          changed: true,
          model: refreshed.models.find((model) => model.id === id) || null,
        }
      } catch (error) {
        return { ok: true, changed: true, model: null, warning: error instanceof ModelsError ? error.code : "refresh-failed" }
      }
    } catch (error) {
      return failureFrom(error)
    }
  })
}

async function refreshLimits(ctx, payload) {
  const input = isRecord(payload) ? payload : {}
  if (typeof input.id !== "string" || !input.id.trim() || input.id.length > 400 || /[\u0000-\u001f\u007f]/.test(input.id)) {
    return failure("invalid")
  }
  if (input.reset !== undefined && typeof input.reset !== "boolean") return failure("invalid")
  const id = input.id.trim()
  const reset = input.reset === true

  return withQueue(scopeOf(ctx), async () => {
    try {
      const data = await loadOverviewData(ctx)
      const entry = data.internalModels.get(id)
      if (!entry) return failure("not-found")
      const rawBaseURL = entry.liveBaseURL || entry.model.baseURL
      if (!rawBaseURL) return failure("no-base-url")
      const fetched = await fetchProviderCatalog(ctx, rawBaseURL, entry.providerId)
      if (!fetched.ok) return fetched
      const rawCatalog = findCatalogEntryExact(fetched.catalogById, entry.modelId, entry.model.apiModelId)
      if (!rawCatalog) {
        return { ok: true, changed: false, code: "not-in-catalog", model: entry.model }
      }
      const catalog = extractMetadataFromEntry(rawCatalog, entry.modelId)
      const merged = mergeRefreshedLimits({
        model: entry.model,
        confModel: entry.confModel,
        metaModel: entry.metaModel,
        catalog,
        reset,
      })
      if (!merged.hasCatalogLimits) {
        return { ok: true, changed: false, code: "no-catalog-limits", model: entry.model }
      }
      if (!merged.needPatch && !merged.needMeta) {
        return {
          ok: true,
          changed: false,
          ...(merged.conflict ? { code: "output-exceeds-context" } : {}),
          model: entry.model,
        }
      }
      if (merged.needPatch) {
        if (!(await canApplyAutoUpdate(ctx))) return failure("busy")
        const modelPatches = Object.fromEntries([[entry.modelId, { limit: merged.limitPatch }]])
        const providerPatches = Object.fromEntries([[entry.providerId, { models: modelPatches }]])
        const response = await upstreamRequest(ctx, "PATCH", "/global/config", { provider: providerPatches })
        if (!response.ok) return failure("config-update-failed", { httpStatus: response.status })
      }
      if (merged.needMeta) {
        const nextProviders = Object.fromEntries(Object.entries(data.meta.providers))
        const nextModels = Object.fromEntries(Object.entries(data.meta.models))
        nextModels[id] = applyLimitMeta(nextModels[id], merged.metaPatch)
        try {
          await saveMeta(ctx, { version: 1, providers: nextProviders, models: nextModels })
        } catch {
          return failure("metadata-save-failed", { applied: merged.needPatch })
        }
      }
      try {
        const refreshed = await refreshAndCache(ctx)
        return {
          ok: true,
          changed: true,
          model: refreshed.models.find((model) => model.id === id) || null,
        }
      } catch (error) {
        return { ok: true, changed: true, model: null, warning: error instanceof ModelsError ? error.code : "refresh-failed" }
      }
    } catch (error) {
      return failureFrom(error)
    }
  })
}

export async function refreshConnectedLimits(ctx) {
  return withQueue(scopeOf(ctx), async () => {
    try {
      const data = await loadOverviewData(ctx)
      const byProvider = new Map()
      for (const entry of data.internalModels.values()) {
        if (!byProvider.has(entry.providerId)) byProvider.set(entry.providerId, [])
        byProvider.get(entry.providerId).push(entry)
      }
      let checked = 0
      let configChanged = false
      let metaChanged = false
      const updated = []
      const skipped = []
      const nextProviders = Object.fromEntries(Object.entries(data.meta.providers))
      const nextModels = Object.fromEntries(Object.entries(data.meta.models))

      for (const [providerId, entries] of byProvider.entries()) {
        if (providerId === MAGPIE_PROVIDER_ID) continue
        const metaProvider = own(data.meta.providers, providerId)
        if (!metaProvider?.managed) continue
        if (!data.localProviderIds.has(providerId)) {
          skipped.push({ providerId, reason: "not-local" })
          continue
        }
        const liveBase = safeBaseURL(entries[0]?.liveBaseURL || "")
        const authorizedBase = safeBaseURL(metaProvider.baseURL || "")
        if (!authorizedBase || !liveBase) {
          skipped.push({ providerId, reason: "no-base-url" })
          continue
        }
        if (liveBase !== authorizedBase) {
          skipped.push({ providerId, reason: "base-url-mismatch" })
          continue
        }
        const fetched = await fetchProviderCatalog(ctx, authorizedBase, providerId, {
          timeoutMs: AUTO_DISCOVERY_TIMEOUT_MS,
        })
        if (!fetched.ok) {
          skipped.push({ providerId, reason: fetched.code })
          continue
        }
        checked += 1
        const modelPatches = []
        const providerMetaChanges = new Map()
        for (const entry of entries) {
          const rawCatalog = findCatalogEntryExact(fetched.catalogById, entry.modelId, entry.model.apiModelId)
          if (!rawCatalog) continue
          const catalog = extractMetadataFromEntry(rawCatalog, entry.modelId)
          const modelPatch = {}
          let modelMeta = nextModels[entry.model.id]
          let modelMetaChanged = false

          const merged = mergeRefreshedLimits({
            model: entry.model,
            confModel: entry.confModel,
            metaModel: entry.metaModel,
            catalog,
            reset: false,
          })
          if (merged.hasCatalogLimits) {
            if (merged.needPatch) modelPatch.limit = merged.limitPatch
            if (merged.needMeta) {
              modelMeta = applyLimitMeta(modelMeta, merged.metaPatch)
              modelMetaChanged = true
            }
          }

          const hasConfiguredEfforts = Boolean(
            entry.metaModel?.effortsKnown ||
              (entry.confModel?.variantKeys?.length || 0) > 0,
          )
          const explicitlyNoReasoning = Boolean(
            entry.metaModel?.reasoningKnown && entry.model.reasoning === false,
          )
          if (
            entry.model.supportsEffortEdit &&
            !hasConfiguredEfforts &&
            !explicitlyNoReasoning &&
            catalog.effortsKnown
          ) {
            const efforts = validCatalogEfforts(catalog.efforts)
            if (efforts.length > 0) {
              const targetSet = new Set(efforts)
              const variants = variantsPatchForEfforts(efforts, entry.npm)
              if (isRecord(entry.rawModel?.variants)) {
                for (const key of Object.keys(entry.rawModel.variants)) {
                  if (validVariantKey(key) && !targetSet.has(key)) {
                    variants[key] = { disabled: true }
                  }
                }
              }
              modelPatch.reasoning = true
              modelPatch.variants = variants
              modelMeta = {
                ...(isRecord(modelMeta) ? modelMeta : {}),
                effortsKnown: true,
                reasoningKnown: true,
              }
              modelMetaChanged = true
            }
          }

          if (Object.keys(modelPatch).length > 0) modelPatches.push([entry.modelId, modelPatch])
          if (modelMetaChanged) providerMetaChanges.set(entry.model.id, modelMeta)
        }
        if (modelPatches.length > 0) {
          if (!(await canApplyAutoUpdate(ctx))) {
            skipped.push({ providerId, reason: "busy" })
            continue
          }
          const providerPatch = Object.fromEntries([[providerId, { models: Object.fromEntries(modelPatches) }]])
          const response = await upstreamRequest(ctx, "PATCH", "/global/config", { provider: providerPatch })
          if (response.ok) {
            configChanged = true
          } else {
            skipped.push({ providerId, reason: "config-update-failed" })
            continue
          }
        } else if (providerMetaChanges.size > 0 && !(await canApplyAutoUpdate(ctx))) {
          skipped.push({ providerId, reason: "busy" })
          continue
        }
        for (const [fullId, modelMeta] of providerMetaChanges.entries()) {
          nextModels[fullId] = modelMeta
          metaChanged = true
          updated.push(fullId)
        }
      }

      const changed = configChanged || updated.length > 0
      if (metaChanged && updated.length > 0) {
        await saveMeta(ctx, { version: 1, providers: nextProviders, models: nextModels })
      }
      if (changed) {
        await refreshAndCache(ctx).catch(() => {})
      }
      return { ok: true, checked, changed, updated, skipped }
    } catch (error) {
      return failureFrom(error)
    }
  })
}

async function removeCustom(ctx, payload) {
  const input = isRecord(payload) ? payload : {}
  if (input.confirmed !== true) return failure("confirmation-required")
  if (typeof input.providerId !== "string") return failure("invalid")
  const providerId = input.providerId.trim().toLowerCase()
  if (!PROVIDER_PATTERN.test(providerId) || RESERVED_KEYS.has(providerId)) return failure("invalid")

  return withQueue(scopeOf(ctx), async () => {
    try {
      const meta = await readMeta(ctx)
      const managed = own(meta.providers, providerId)
      if (!managed?.managed || (managed.kind === "magpie" && providerId === MAGPIE_PROVIDER_ID)) return failure("not-managed")
      const locals = await readLocalProviders(ctx)
      if (!locals.has(providerId)) return failure("not-managed")
      const response = await upstreamRequest(ctx, "DELETE", `/settings/local/${encodeURIComponent(providerId)}`)
      if (!response.ok && response.status !== 404) {
        return failure("upstream-http", { httpStatus: response.status })
      }
      let warning = ""
      try {
        const providers = Object.fromEntries(
          Object.entries(meta.providers).filter(([id]) => id !== providerId),
        )
        const models = Object.fromEntries(
          Object.entries(meta.models).filter(([key]) => !key.startsWith(`${providerId}/`)),
        )
        await saveMeta(ctx, { version: 1, providers, models })
      } catch {
        warning = "metadata-cleanup-failed"
      }
      try {
        await refreshAndCache(ctx)
      } catch (error) {
        warning ||= error instanceof ModelsError ? error.code : "refresh-failed"
      }
      return { ok: true, providerId, ...(warning ? { warning } : {}) }
    } catch (error) {
      return failureFrom(error)
    }
  })
}

function magpieStatus(ok, connected, count, extra = {}) {
  const result = { ok: Boolean(ok), connected: Boolean(connected), count: Number.isSafeInteger(count) && count > 0 ? count : 0 }
  if (typeof extra.defaultModel === "string" && extra.defaultModel) result.defaultModel = extra.defaultModel
  if (typeof extra.effort === "string" && extra.effort) result.effort = extra.effort
  if (typeof extra.code === "string" && extra.code) result.code = extra.code
  if (extra.changed !== undefined) result.changed = extra.changed === true
  return result
}

function magpieErrorStatus(code, changed = false) {
  return magpieStatus(false, false, 0, { code, changed })
}

function emptyMagpieState() {
  return { version: 1, sourceHash: "", providerName: "", models: {}, manual: { models: {} } }
}

function normalizeMagpieBaseline(raw) {
  if (!isRecord(raw)) return null
  const context = positiveInt(raw.context)
  const output = positiveInt(raw.output)
  if (context === undefined || output === undefined || output > context) return null
  if (
    typeof raw.name !== "string" ||
    typeof raw.vision !== "boolean" ||
    typeof raw.tools !== "boolean" ||
    typeof raw.reasoning !== "boolean" ||
    !Array.isArray(raw.efforts)
  ) {
    return null
  }
  const name = displayText(raw.name, 160)
  if (!name) return null
  return {
    name,
    context,
    output,
    vision: raw.vision,
    tools: raw.tools,
    toolsKnown: raw.toolsKnown !== false,
    reasoning: raw.reasoning,
    efforts: validCatalogEfforts(raw.efforts),
  }
}

function normalizeMagpieOverrides(raw) {
  if (!isRecord(raw)) return null
  const result = {}
  if (typeof raw.name === "string" && displayText(raw.name, 160)) result.name = displayText(raw.name, 160)
  if (positiveInt(raw.context) !== undefined) result.context = positiveInt(raw.context)
  if (positiveInt(raw.output) !== undefined) result.output = positiveInt(raw.output)
  for (const field of ["vision", "tools", "reasoning"]) {
    if (typeof raw[field] === "boolean") result[field] = raw[field]
  }
  if (Array.isArray(raw.efforts)) result.efforts = validCatalogEfforts(raw.efforts)
  return Object.keys(result).length > 0 ? result : null
}

function normalizeMagpieState(raw) {
  const state = emptyMagpieState()
  if (!isRecord(raw)) return state
  if (typeof raw.sourceHash === "string" && /^[a-f0-9]{64}$/.test(raw.sourceHash)) state.sourceHash = raw.sourceHash
  if (typeof raw.providerName === "string") state.providerName = displayText(raw.providerName, 120)
  if (isRecord(raw.models)) {
    for (const [id, value] of Object.entries(raw.models)) {
      if (!id || id.length > MAX_MODEL_ID_LENGTH || RESERVED_KEYS.has(id)) continue
      const baseline = normalizeMagpieBaseline(value)
      if (baseline) state.models[id] = baseline
    }
  }
  if (isRecord(raw.manual)) {
    if (typeof raw.manual.providerName === "string" && displayText(raw.manual.providerName, 120)) {
      state.manual.providerName = displayText(raw.manual.providerName, 120)
    }
    if (isRecord(raw.manual.models)) {
      for (const [id, value] of Object.entries(raw.manual.models)) {
        if (!id || id.length > MAX_MODEL_ID_LENGTH || RESERVED_KEYS.has(id)) continue
        const override = normalizeMagpieOverrides(value)
        if (override) state.manual.models[id] = override
      }
    }
  }
  return state
}

function magpieStatePath(ctx) {
  if (typeof ctx?.profile !== "string" || !ctx.profile) throw new ModelsError("storage")
  const stateDir = typeof ctx.stateDir === "string" && ctx.stateDir ? ctx.stateDir : path.join(ctx.profile, "state")
  return path.join(stateDir, MAGPIE_STATE_FILE)
}

async function readMagpieState(ctx) {
  try {
    return normalizeMagpieState(await readJsonFile(magpieStatePath(ctx), emptyMagpieState()))
  } catch {
    return emptyMagpieState()
  }
}

async function saveMagpieState(ctx, state) {
  await atomicWriteJson(magpieStatePath(ctx), state)
}

function normalizeMagpieCost(value) {
  if (!isRecord(value)) return null
  // Magpie uses decimal USD per token; the workspace uses USD per million.
  const perMillion = price => typeof price === "string" && /^\d+(?:\.\d+)?$/.test(price)
    ? nonNegativeNumber(Number(price) * 1_000_000) : undefined
  const input = perMillion(value.prompt) ?? nonNegativeNumber(value.input)
  const output = perMillion(value.completion) ?? nonNegativeNumber(value.output)
  if (input === undefined || output === undefined) return null
  const cache = isRecord(value.cache) ? value.cache : {}
  const cacheRead =
    perMillion(value.input_cache_read) ?? nonNegativeNumber(value.cache_read) ?? nonNegativeNumber(value.cacheRead) ?? nonNegativeNumber(cache.read)
  const cacheWrite =
    perMillion(value.input_cache_write) ?? nonNegativeNumber(value.cache_write) ?? nonNegativeNumber(value.cacheWrite) ?? nonNegativeNumber(cache.write)
  return {
    input,
    output,
    ...(cacheRead !== undefined ? { cache_read: cacheRead } : {}),
    ...(cacheWrite !== undefined ? { cache_write: cacheWrite } : {}),
  }
}

function normalizeMagpieModel(id, item) {
  const contextValue = positiveInt(item.context)
  const context =
    contextValue !== undefined && contextValue <= MAX_LIMIT_TOKENS ? contextValue : null
  const outputValue = positiveInt(item.output)
  const output =
    outputValue !== undefined &&
    outputValue <= MAX_LIMIT_TOKENS &&
    context !== null &&
    outputValue <= context
      ? outputValue
      : null
  const efforts = validCatalogEfforts(item.efforts)
  const modalityInput = isRecord(item.modalities) && Array.isArray(item.modalities.input)
    ? item.modalities.input
    : Array.isArray(item.input_modalities)
      ? item.input_modalities
      : []
  const pdf = item.pdf === true ||
    item.capabilities?.input?.pdf === true ||
    modalityInput.some((name) =>
      typeof name === "string" && ["pdf", "application/pdf"].includes(name.trim().toLowerCase()))
  return {
    id,
    name: displayText(item.name, 160) || id,
    context,
    output,
    vision: item.images === true,
    pdf,
    tools: typeof item.tools === "boolean" ? item.tools : null,
    toolsKnown: typeof item.tools === "boolean",
    reasoning: efforts.length > 0,
    efforts,
    cost: normalizeMagpieCost(item.pricing),
  }
}

async function readMagpieInput(ctx) {
  const rawPath = ctx?.magpieFile
  if (typeof rawPath !== "string" || !rawPath.trim()) return { kind: "isolated" }
  const target = rawPath.trim()
  if (!path.isAbsolute(target)) return { kind: "invalid" }
  let text
  try {
    const info = await fs.stat(target)
    if (!info.isFile()) return { kind: "failed" }
    if (info.size > MAX_MAGPIE_BYTES) return { kind: "invalid" }
    text = await fs.readFile(target, "utf8")
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return { kind: "disconnected" }
    return { kind: "failed" }
  }
  if (Buffer.byteLength(text, "utf8") > MAX_MAGPIE_BYTES) return { kind: "invalid" }
  let raw
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ""))
  } catch {
    return { kind: "invalid" }
  }
  if (!isRecord(raw)) return { kind: "invalid" }
  if (
    !Object.hasOwn(raw, "apiKey") ||
    raw.apiKey == null ||
    (typeof raw.apiKey === "string" && !raw.apiKey.trim())
  ) {
    return { kind: "disconnected" }
  }
  if (typeof raw.apiKey !== "string") return { kind: "invalid" }
  let apiKey
  try {
    apiKey = normalizedSecret(raw.apiKey)
  } catch {
    return { kind: "invalid" }
  }
  if (!apiKey) return { kind: "disconnected" }
  if (raw.version !== 1) return { kind: "invalid" }
  if (raw.protocol !== undefined && raw.protocol !== "responses" && raw.protocol !== "chat") return { kind: "invalid" }
  if (typeof raw.baseUrl !== "string" || !raw.baseUrl.trim()) return { kind: "invalid" }
  let service
  try {
    service = normalizeServiceURL(raw.baseUrl)
    const host = new URL(service.url).hostname
    if (!isLoopbackHost(host) || host === "0.0.0.0") return { kind: "invalid" }
  } catch {
    return { kind: "invalid" }
  }
  if (!Array.isArray(raw.models) || raw.models.length === 0 || raw.models.length > 4096) {
    return { kind: "invalid" }
  }
  const models = []
  const seen = new Set()
  for (const item of raw.models) {
    if (!isRecord(item)) continue
    let id
    try {
      id = modelIdOf(item.id)
    } catch {
      continue
    }
    if (seen.has(id)) continue
    seen.add(id)
    models.push(normalizeMagpieModel(id, item))
  }
  if (models.length === 0) return { kind: "invalid" }
  return { kind: "ok", url: service.url, apiKey, models, raw, protocol: raw.protocol === "responses" ? "responses" : "chat" }
}

function magpieSourceHash(input) {
  return createHash("sha256")
    .update(
      JSON.stringify({
        version: 2,
        protocol: input.protocol === "responses" ? "responses" : "chat",
        url: input.url,
        apiKey: input.apiKey,
        models: input.models,
      }),
    )
    .digest("hex")
}

function magpieDefaults(input) {
  const requestedModel = input.raw?.defaultModel
  if (typeof requestedModel !== "string" || !requestedModel.trim()) return {}
  const model = input.models.find((item) => item.id === requestedModel.trim())
  if (!model) return {}
  const result = { defaultModel: model.id }
  const requestedEffort = input.raw?.effort
  if (typeof requestedEffort === "string") {
    const effort = requestedEffort.trim()
    if (effort && model.efforts.includes(effort)) result.effort = effort
  }
  return result
}

function magpieDefaultProviderName(ctx) {
  return isZhOf(ctx) ? "喜鹊" : "Magpie"
}

function magpieOwnership(data) {
  const metaProvider = own(data.meta.providers, MAGPIE_PROVIDER_ID)
  const owned = Boolean(metaProvider?.managed === true && metaProvider.kind === "magpie")
  const trace = Boolean(
    data.allProviderIds.has(MAGPIE_PROVIDER_ID) ||
      data.connectedIds.has(MAGPIE_PROVIDER_ID) ||
      data.configProviderIds.has(MAGPIE_PROVIDER_ID) ||
      data.localProviderIds.has(MAGPIE_PROVIDER_ID),
  )
  return {
    owned,
    trace,
    metaProvider,
    conflict: (!owned && (trace || metaProvider !== undefined)) || (owned && [...data.internalModels.values()].some(
      entry => entry.providerId === MAGPIE_PROVIDER_ID && entry.liveBaseURL &&
        safeBaseURL(entry.liveBaseURL) !== metaProvider.baseURL,
    )),
  }
}

function magpieEntries(data) {
  const entries = new Map()
  for (const entry of data.internalModels.values()) {
    if (entry.providerId === MAGPIE_PROVIDER_ID) entries.set(entry.modelId, entry)
  }
  return entries
}

function extractMagpieCurrent(raw) {
  if (!isRecord(raw)) return null
  const input = raw.capabilities?.input
  return {
    name: displayText(raw.name, 160),
    context: positiveInt(raw.limit?.context) ?? null,
    output: positiveInt(raw.limit?.output) ?? null,
    vision: raw.attachment === true || input?.image === true,
    tools: raw.tool_call === true || raw.capabilities?.toolcall === true,
    reasoning: raw.reasoning === true || raw.capabilities?.reasoning === true,
    efforts: observedEfforts(raw),
  }
}

function sameMagpieValue(left, right) {
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((value, index) => value === right[index])
  }
  return left === right
}

function cloneMagpieValue(value) {
  return Array.isArray(value) ? [...value] : value
}

function captureMagpieOverrides(entries, state, ctx, actualName) {
  const manualModels = {}
  for (const [id, stored] of Object.entries(state.manual.models)) manualModels[id] = { ...stored }
  for (const [modelId, entry] of entries.entries()) {
    const current = extractMagpieCurrent(entry.rawModel)
    if (!current) continue
    const previous = state.models[modelId] || null
    const stored = state.manual.models[modelId] || {}
    const next = {}
    for (const field of ["name", "vision", "tools", "reasoning", "efforts"]) {
      if (Object.hasOwn(stored, field)) {
        if (sameMagpieValue(current[field], stored[field])) {
          next[field] = cloneMagpieValue(stored[field])
        } else if (previous && sameMagpieValue(current[field], previous[field])) {
          continue
        } else {
          next[field] = cloneMagpieValue(current[field])
        }
      } else if (previous && !sameMagpieValue(current[field], previous[field])) {
        next[field] = cloneMagpieValue(current[field])
      }
    }
    if (
      !Object.hasOwn(stored, "tools") &&
      current.tools === true &&
      previous?.toolsKnown === false &&
      entry.metaModel?.toolsKnown === true
    ) {
      next.tools = true
    }
    for (const [field, source] of [
      ["context", entry.metaModel?.contextSource],
      ["output", entry.metaModel?.outputSource],
    ]) {
      const value = current[field]
      const hasStored = Object.hasOwn(stored, field)
      if (source === "manual") {
        if (value !== null) next[field] = value
      } else if (hasStored && source && source !== "manual") {
        continue
      } else if (hasStored && sameMagpieValue(value, stored[field])) {
        next[field] = value
      } else if (previous && value !== null && value !== previous[field]) {
        next[field] = value
      } else if (hasStored && value !== null && !sameMagpieValue(value, previous?.[field])) {
        next[field] = value
      }
    }
    if (Object.keys(next).length > 0) manualModels[modelId] = next
    else delete manualModels[modelId]
  }

  let manualName = state.manual.providerName
  const defaultName = magpieDefaultProviderName(ctx)
  if (actualName) {
    if (manualName && actualName === manualName) {
      // Keep the explicit name.
    } else if (manualName) {
      manualName = actualName === defaultName || actualName === state.providerName ? undefined : actualName
    } else if (
      (state.providerName && actualName !== state.providerName) ||
      (!state.providerName && actualName !== defaultName)
    ) {
      manualName = actualName
    }
  }
  return { providerName: manualName, models: manualModels }
}

function chooseMagpieField(desired, current, previous, stored, hasStored) {
  if (current === null || current === undefined) {
    if (hasStored) return { value: cloneMagpieValue(stored), manual: true }
    return { value: cloneMagpieValue(desired), manual: false }
  }
  if (hasStored) {
    if (sameMagpieValue(current, stored)) {
      if (sameMagpieValue(current, desired)) return { value: cloneMagpieValue(desired), manual: false }
      return { value: cloneMagpieValue(stored), manual: true }
    }
    if (sameMagpieValue(current, desired)) return { value: cloneMagpieValue(desired), manual: false }
    return { value: cloneMagpieValue(current), manual: true }
  }
  if (sameMagpieValue(current, desired)) return { value: cloneMagpieValue(desired), manual: false }
  if (previous !== undefined && sameMagpieValue(current, previous)) return { value: cloneMagpieValue(desired), manual: false }
  return { value: cloneMagpieValue(current), manual: true }
}

function chooseMagpieLimit(desired, current, previous, stored, hasStored, source) {
  if (current === null || current === undefined) {
    if (hasStored) return { value: stored, manual: true }
    return { value: desired, manual: false }
  }
  if (hasStored) {
    if (source && source !== "manual") return { value: desired, manual: false }
    if (current === stored) {
      return { value: current, manual: source === "manual" || current !== desired }
    }
    if (current === desired) return { value: desired, manual: false }
    return { value: current, manual: true }
  }
  if (source === "manual") return { value: current, manual: true }
  if (current === desired) return { value: desired, manual: false }
  if (previous !== undefined && previous !== null && current !== previous) return { value: current, manual: true }
  return { value: desired, manual: false }
}

function reconcileMagpieModels(inputModels, entries, state, data, ctx) {
  const providerInfo = data.providers.find((item) => item.id === MAGPIE_PROVIDER_ID)
  const ownershipName = own(data.meta.providers, MAGPIE_PROVIDER_ID)?.name || ""
  const captured = captureMagpieOverrides(entries, state, ctx, providerInfo?.name || ownershipName)
  const nextManualModels = { ...captured.models }
  const nextBaselines = {}
  const reconciled = []

  for (const model of inputModels) {
    const entry = entries.get(model.id) || null
    const current = entry ? extractMagpieCurrent(entry.rawModel) : null
    const previous = state.models[model.id] || null
    const stored = state.manual.models[model.id] || {}
    const context = model.context ?? DEFAULT_MODEL_CONTEXT
    const output =
      model.output ??
      Math.min(DEFAULT_MODEL_OUTPUT, context)
    const desired = {
      name: model.name,
      context,
      output,
      vision: model.vision,
      tools: model.tools ?? true,
      reasoning: model.reasoning,
      efforts: [...model.efforts],
    }
    const nextStored = {}
    const value = {}
    let manualReasoning = false
    let manualEfforts = false
    for (const field of ["name", "vision", "reasoning", "efforts"]) {
      const picked = chooseMagpieField(
        desired[field],
        current ? current[field] : null,
        previous ? previous[field] : null,
        stored[field],
        Object.hasOwn(stored, field),
      )
      value[field] = picked.value
      if (picked.manual) nextStored[field] = cloneMagpieValue(picked.value)
      if (field === "reasoning") manualReasoning = picked.manual
      if (field === "efforts") manualEfforts = picked.manual
    }
    const toolsPick = chooseMagpieField(
      desired.tools,
      current ? current.tools : null,
      previous ? previous.tools : null,
      stored.tools,
      Object.hasOwn(stored, "tools"),
    )
    const manualToolsFromMeta = Boolean(
      current?.tools === true &&
        entry?.metaModel?.toolsKnown === true &&
        ((previous && previous.toolsKnown === false) || (!previous && model.tools === null)),
    )
    const manualTools = toolsPick.manual || manualToolsFromMeta
    value.tools = manualToolsFromMeta ? true : toolsPick.value
    value.toolsKnown = manualTools || model.tools !== null
    if (manualTools) nextStored.tools = value.tools
    if (manualEfforts && !manualReasoning) {
      value.reasoning = Array.isArray(value.efforts) && value.efforts.length > 0
      nextStored.reasoning = value.reasoning
    }

    const contextPick = chooseMagpieLimit(
      desired.context,
      current?.context ?? null,
      previous?.context,
      stored.context,
      Object.hasOwn(stored, "context"),
      entry?.metaModel?.contextSource,
    )
    const outputPick = chooseMagpieLimit(
      desired.output,
      current?.output ?? null,
      previous?.output,
      stored.output,
      Object.hasOwn(stored, "output"),
      entry?.metaModel?.outputSource,
    )
    let chosenContext = contextPick.value
    let chosenOutput = outputPick.value
    let manualContext = contextPick.manual
    let manualOutput = outputPick.manual
    if (chosenOutput > chosenContext) {
      if (current?.context && current?.output && current.output <= current.context && (manualContext || manualOutput)) {
        chosenContext = current.context
        chosenOutput = current.output
        manualContext = true
        manualOutput = true
      } else {
        chosenOutput = Math.min(output, chosenContext)
        manualOutput = false
      }
    }
    if (manualContext) nextStored.context = chosenContext
    else delete nextStored.context
    if (manualOutput) nextStored.output = chosenOutput
    else delete nextStored.output

    value.context = chosenContext
    value.output = chosenOutput
    const contextSource = manualContext ? "manual" : model.context !== null ? "catalog" : "fallback"
    const outputSource = manualOutput ? "manual" : model.output !== null ? "catalog" : "fallback"
    value.contextSource = contextSource
    value.outputSource = outputSource
    value.cost = model.cost

    if (Object.keys(nextStored).length > 0) nextManualModels[model.id] = nextStored
    else delete nextManualModels[model.id]
    const baseline = {
      name: desired.name,
      context: desired.context,
      output: desired.output,
      vision: desired.vision,
      tools: desired.tools,
      toolsKnown: model.tools !== null,
      reasoning: desired.reasoning,
      efforts: [...desired.efforts],
    }
    nextBaselines[model.id] = baseline
    reconciled.push({ source: model, config: value })
  }

  return { reconciled, baselines: nextBaselines, manualModels: nextManualModels, manualProviderName: captured.providerName }
}

function magpieModelPatch(model, protocol) {
  const responses = protocol === "responses"
  const npm = responses ? MAGPIE_NPM : MAGPIE_COMPATIBLE_NPM
  const input = ["text"]
  if (model.vision) input.push("image")
  if (responses && model.pdf) input.push("pdf")
  const patch = {
    name: model.name,
    provider: { npm },
    options: { api: responses ? "responses" : "chat" },
    attachment: model.vision,
    modalities: {
      input,
      output: ["text"],
    },
    tool_call: model.tools,
    reasoning: model.reasoning,
    limit: { context: model.context, output: model.output },
  }
  if (model.efforts.length > 0) {
    patch.variants = variantsPatchForEfforts(model.efforts, npm)
  }
  if (model.cost) patch.cost = model.cost
  return patch
}

function magpieMetaFlags(model) {
  return {
    ...(model.cost ? {costKnown: true} : {}),
    visionKnown: true,
    ...(model.toolsKnown ? { toolsKnown: true } : {}),
    effortsKnown: true,
    reasoningKnown: true,
    ...(model.contextSource !== "fallback" ? { contextKnown: true } : {}),
    contextSource: model.contextSource,
    ...(model.outputSource !== "fallback" ? { outputKnown: true } : {}),
    outputSource: model.outputSource,
  }
}

function buildMagpieMeta(data, providerName, baseURL, reconciled) {
  const existing = own(data.meta.providers, MAGPIE_PROVIDER_ID)
  const createdAt =
    typeof existing?.createdAt === "string" && existing.createdAt ? existing.createdAt : new Date().toISOString()
  const providers = {
    ...data.meta.providers,
    [MAGPIE_PROVIDER_ID]: {
      managed: true,
      kind: "magpie",
      baseURL,
      name: displayText(providerName, 120) || providerName,
      createdAt,
    },
  }
  const prefix = `${MAGPIE_PROVIDER_ID}/`
  const models = Object.fromEntries(
    Object.entries(data.meta.models).filter(([key]) => !key.startsWith(prefix)),
  )
  for (const item of reconciled) models[`${MAGPIE_PROVIDER_ID}/${item.source.id}`] = magpieMetaFlags(item.config)
  return { version: 1, providers, models }
}

async function disconnectMagpie(ctx, data, state, ownership, entries) {
  const providerInfo = data.providers.find((item) => item.id === MAGPIE_PROVIDER_ID)
  const actualName = providerInfo?.name || (ownership.trace ? ownership.metaProvider?.name || "" : "")
  const captured = captureMagpieOverrides(entries, state, ctx, actualName)
  const needsDelete = ownership.owned && ownership.trace
  if (needsDelete && !(await canApplyAutoUpdate(ctx))) {
    return magpieStatus(false, entries.size > 0, entries.size, { code: "busy", changed: false })
  }
  let deleted = false
  if (needsDelete) {
    const response = await upstreamRequest(ctx, "DELETE", `/settings/local/${encodeURIComponent(MAGPIE_PROVIDER_ID)}`)
    if (!response.ok && response.status !== 404) {
      return magpieStatus(false, entries.size > 0, entries.size, { code: "failed", changed: false })
    }
    deleted = response.ok
  }
  const prefix = `${MAGPIE_PROVIDER_ID}/`
  const metaChanged =
    ownership.metaProvider !== undefined || Object.keys(data.meta.models).some((key) => key.startsWith(prefix))
  if (metaChanged) {
    const providers = Object.fromEntries(
      Object.entries(data.meta.providers).filter(([id]) => id !== MAGPIE_PROVIDER_ID),
    )
    const models = Object.fromEntries(
      Object.entries(data.meta.models).filter(([key]) => !key.startsWith(prefix)),
    )
    try {
      await saveMeta(ctx, { version: 1, providers, models })
    } catch {
      return magpieStatus(false, entries.size > 0, entries.size, { code: "failed", changed: deleted })
    }
  }
  const nextState = normalizeMagpieState({
    version: 1,
    sourceHash: "",
    providerName: "",
    models: {},
    manual: captured,
  })
  const stateChanged =
    state.sourceHash !== "" ||
    Object.keys(state.models).length > 0 ||
    state.providerName !== "" ||
    JSON.stringify(state.manual) !== JSON.stringify(nextState.manual)
  if (stateChanged) {
    try {
      await saveMagpieState(ctx, nextState)
    } catch {
      return magpieStatus(false, entries.size > 0, entries.size, { code: "failed", changed: deleted || metaChanged })
    }
  }
  await refreshAndCache(ctx).catch(async () => {
    const prefix = `${MAGPIE_PROVIDER_ID}/`
    await writeCache(
      ctx,
      data.cacheModels.filter((item) => !item.id.startsWith(prefix)),
    ).catch(() => {})
  })
  return magpieStatus(true, false, 0, { code: "disconnected", changed: deleted || metaChanged || stateChanged })
}

export async function syncMagpie(ctx) {
  return withQueue(scopeOf(ctx), async () => {
    try {
      const input = await readMagpieInput(ctx)
      if (input.kind === "isolated" || input.kind === "invalid" || input.kind === "failed") {
        return magpieErrorStatus(input.kind)
      }
      if (input.kind === "disconnected" && !own((await readMeta(ctx)).providers, MAGPIE_PROVIDER_ID)) {
        return magpieStatus(true, false, 0, { code: "disconnected", changed: false })
      }
      const data = await loadOverviewData(ctx)
      const ownership = magpieOwnership(data)
      if (ownership.conflict) return magpieErrorStatus("conflict")
      const state = await readMagpieState(ctx)
      const entries = magpieEntries(data)
      if (input.kind === "disconnected") return await disconnectMagpie(ctx, data, state, ownership, entries)

      const defaults = magpieDefaults(input)
      const sourceHash = magpieSourceHash(input)
      const complete =
        ownership.owned &&
        ownership.trace &&
        data.connectedIds.has(MAGPIE_PROVIDER_ID) &&
        entries.size === input.models.length &&
        input.models.every((model) => entries.has(model.id))
      if (complete && state.sourceHash === sourceHash) {
        return magpieStatus(true, true, input.models.length, { ...defaults, changed: false })
      }
      if (!(await canApplyAutoUpdate(ctx))) {
        return magpieStatus(false, ownership.owned && entries.size > 0, entries.size, {
          code: "busy",
          changed: false,
        })
      }

      const defaultName = magpieDefaultProviderName(ctx)
      const providerInfo = data.providers.find((item) => item.id === MAGPIE_PROVIDER_ID)
      const actualName = providerInfo?.name || (ownership.trace ? ownership.metaProvider?.name || "" : "")
      const reconciled = reconcileMagpieModels(input.models, entries, state, data, ctx)
      let manualProviderName = reconciled.manualProviderName
      if (actualName) {
        if (manualProviderName && actualName === manualProviderName) {
          // Keep the preserved explicit name.
        } else if (manualProviderName) {
          manualProviderName =
            actualName === defaultName || actualName === state.providerName ? undefined : actualName
        } else if (
          (state.providerName && actualName !== state.providerName) ||
          (!state.providerName && actualName !== defaultName)
        ) {
          manualProviderName = actualName
        }
      }
      const providerName = displayText(manualProviderName || defaultName, 120) || defaultName
      const nextMeta = buildMagpieMeta(data, providerName, input.url, reconciled.reconciled)
      const posted = await upstreamRequest(ctx, "POST", "/settings/local", {
        url: input.url,
        id: MAGPIE_PROVIDER_ID,
        name: providerName,
        key: input.apiKey,
        models: input.models.map((model) => model.id),
      })
      if (!posted.ok || !isRecord(posted.data) || posted.data.id !== MAGPIE_PROVIDER_ID) {
        return magpieStatus(false, ownership.owned && entries.size > 0, entries.size, {
          code: "failed",
          changed: false,
        })
      }

      try {
        await saveMeta(ctx, nextMeta)
      } catch {
        if (!ownership.trace) await upstreamRequest(ctx, "DELETE", "/settings/local/" + MAGPIE_PROVIDER_ID)
        return magpieErrorStatus("failed", true)
      }
      const modelPatches = Object.fromEntries(
        reconciled.reconciled.map((item) => [
          item.source.id,
          magpieModelPatch(item.config, input.protocol),
        ]),
      )
      const responses = input.protocol === "responses"
      const patched = await upstreamRequest(ctx, "PATCH", "/global/config", {
        provider: {
          [MAGPIE_PROVIDER_ID]: {
            npm: responses ? MAGPIE_NPM : MAGPIE_COMPATIBLE_NPM,
            options: { api: responses ? "responses" : "chat" },
            models: modelPatches,
          },
        },
      })
      if (!patched.ok) {
        return magpieStatus(false, false, 0, { code: "failed", changed: true })
      }

      const nextState = normalizeMagpieState({
        version: 1,
        sourceHash,
        providerName: defaultName,
        models: reconciled.baselines,
        manual: {
          ...(manualProviderName ? { providerName: manualProviderName } : {}),
          models: reconciled.manualModels,
        },
      })
      try {
        await saveMagpieState(ctx, nextState)
      } catch {
        return magpieStatus(false, true, input.models.length, { code: "failed", changed: true })
      }
      await refreshAndCache(ctx).catch(() => {})
      return magpieStatus(true, true, input.models.length, { ...defaults, changed: true })
    } catch {
      return magpieErrorStatus("failed")
    }
  })
}

function resolveSecretValue(value, ignoredEnvKeys) {
  function readEnv(name) {
    if (ignoredEnvKeys?.includes(name.toUpperCase())) {
      throw new ModelsError("credential-unavailable", { reason: "missing-key" })
    }
    return process.env[name]
  }
  if (typeof value === "string") {
    let text = value.trim()
    if (!text || text === "••••••••" || /[\u0000-\u001f\u007f]/.test(text)) return ""
    if (text.includes("{env:") || text.includes("{file:")) {
      if (/\{file:[^}]+\}/.test(text)) return ""
      text = text.replace(/\{env:([^}]+)\}/g, (_, name) => readEnv(name) || "")
      if (!text || /[\u0000-\u001f\u007f]/.test(text)) return ""
    }
    return text
  }
  if (isRecord(value) && typeof value.env === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(value.env)) {
    const resolved = readEnv(value.env)
    if (typeof resolved !== "string") return ""
    const text = resolved.trim()
    return text && !/[\u0000-\u001f\u007f]/.test(text) ? text : ""
  }
  return ""
}

async function credentialForProvider(ctx, providerId, requestOptions = {}) {
  const response = await upstreamRequest(ctx, "GET", "/global/config/raw", undefined, {
    timeoutMs: requestOptions.timeoutMs ?? 8_000,
  })
  if (!response.ok || !isRecord(response.data) || typeof response.data.content !== "string") {
    throw new ModelsError("credential-unavailable", { reason: "raw-config-unavailable" })
  }
  let parsed
  try {
    parsed = parseJsonc(response.data.content)
  } catch {
    throw new ModelsError("credential-unavailable", { reason: "raw-config-unreadable" })
  }
  const provider = isRecord(parsed?.provider) ? parsed.provider[providerId] : undefined
  if (!isRecord(provider)) return { key: "", tokenCommand: false }
  const options = isRecord(provider.options) ? provider.options : {}
  const tokenCommand = typeof options.tokenCommand === "string" && options.tokenCommand.trim().length > 0
  if (tokenCommand) {
    throw new ModelsError("credential-unavailable", { reason: "token-command" })
  }
  const key = resolveSecretValue(options.apiKey, ctx.ignoredEnvKeys) || resolveSecretValue(provider.apiKey, ctx.ignoredEnvKeys)
  if (
    !key &&
    [options.apiKey, provider.apiKey].some((value) => typeof value === "string" && /\{file:[^}]+\}/.test(value))
  ) {
    throw new ModelsError("credential-unavailable", { reason: "file-reference" })
  }
  return { key, tokenCommand }
}

function normalizeTestKinds(value) {
  if (value === undefined) return ["chat"]
  if (!Array.isArray(value) || value.length === 0) throw new ModelsError("invalid")
  const selected = new Set()
  for (const item of value) {
    if (typeof item !== "string" || !TEST_KINDS.includes(item)) throw new ModelsError("invalid")
    selected.add(item)
  }
  const ordered = TEST_KINDS.filter((kind) => selected.has(kind))
  if (ordered.length === 0) throw new ModelsError("invalid")
  return ordered
}

function capabilitiesTestTarget(entry) {
  if (!entry) return null
  const model = entry.model || entry
  if (!model.testable) {
    throw new ModelsError(model.testUnsupportedReason || "unsupported-adapter")
  }
  let base
  try {
    base = normalizeServiceURL(model.baseURL)
  } catch (error) {
    throw error instanceof ModelsError ? error : new ModelsError("invalid-url")
  }
  return { model, base }
}

function planCost(model, maxOutputTokens) {
  if (model.costKnown && isRecord(model.cost)) {
    const outputCap = (maxOutputTokens * model.cost.output) / 1_000_000
    return {
      known: true,
      currency: "USD",
      outputCapUsd: Number(outputCap.toFixed(8)),
      inputRateUsdPerMillion: model.cost.input,
      outputRateUsdPerMillion: model.cost.output,
      note: {
        zh: "仅按上游目录的输出单价与所选样例的最大输出 token 数粗算输出上限；不含输入、缓存、图像或服务商实际计费差异，不是账单估算。",
        en: "Only a rough output upper bound from the upstream catalog rate and the selected sample output limits. It excludes input, cache, image, and provider billing differences and is not a bill estimate.",
      },
    }
  }
  return {
    known: false,
    currency: "USD",
    outputCapUsd: null,
    inputRateUsdPerMillion: null,
    outputRateUsdPerMillion: null,
    note: {
      zh: "费用未知。即使上游目录显示为 0，自定义或第三方服务仍可能按自己的价格或套餐计费；本页无法确认账单、额度或退款。",
      en: "Cost is unknown. Even when the upstream catalog shows 0, a custom or third-party service may bill at its own rates or plan; this page cannot confirm billing, quota, or refunds.",
    },
  }
}

function prunePlans() {
  const now = Date.now()
  for (const [token, plan] of testPlans) {
    if (plan.expiresAt <= now) testPlans.delete(token)
  }
  while (testPlans.size >= 256) {
    const oldest = testPlans.keys().next().value
    if (!oldest) break
    testPlans.delete(oldest)
  }
}

function publicPlan(plan) {
  return {
    token: plan.token,
    id: plan.id,
    model: plan.model,
    baseURL: plan.baseURL,
    tests: plan.tests,
    totalRequests: plan.totalRequests,
    maxOutputTokens: plan.maxOutputTokens,
    quota: plan.quota,
    cost: plan.cost,
    caveat: plan.caveat,
    createdAt: new Date(plan.createdAt).toISOString(),
    expiresAt: new Date(plan.expiresAt).toISOString(),
    ttlSeconds: plan.ttlSeconds,
  }
}

async function buildTestPlan(ctx, payload) {
  const input = isRecord(payload) ? payload : {}
  if (typeof input.id !== "string" || !input.id.trim() || input.id.length > 400 || /[\u0000-\u001f\u007f]/.test(input.id)) {
    return failure("invalid")
  }
  const id = input.id.trim()
  let kinds
  try {
    kinds = normalizeTestKinds(input.tests)
  } catch (error) {
    return failureFrom(error)
  }

  return withQueue(scopeOf(ctx), async () => {
    try {
      const data = await loadOverviewData(ctx)
      const entry = data.internalModels.get(id)
      if (!entry) return failure("not-found")
      const target = capabilitiesTestTarget(entry)
      const credential = await credentialForProvider(ctx, target.model.providerId)
      if (!credential.key && !target.base.loopback) {
        return failure("credential-unavailable", { reason: "missing-key" })
      }
      const tests = kinds.map((kind) => {
        const spec = TEST_SPECS[kind]
        return {
          kind,
          requests: 1,
          maxOutputTokens: spec.maxOutputTokens,
          title: spec.title,
          principle: spec.principle,
          sample: spec.sample,
        }
      })
      const maxOutputTokens = tests.reduce((sum, item) => sum + item.maxOutputTokens, 0)
      const createdAt = Date.now()
      const expiresAt = createdAt + MAX_PLAN_TTL_MS
      const token = randomBytes(24).toString("base64url")
      const plan = {
        token,
        scope: scopeOf(ctx),
        id,
        model: {
          id,
          name: target.model.name,
          providerId: target.model.providerId,
          providerName: target.model.providerName,
          apiModelId: target.model.apiModelId,
        },
        npm: target.model.npm,
        baseURL: target.base.url,
        tests,
        totalRequests: tests.length,
        maxOutputTokens,
        quota: {
          known: false,
          note: {
            zh: "不读取或查询账户余额、额度与速率限制，因此额度未知。若遇 401/402/403/429 或明显服务端故障，会提前停止并跳过剩余测试，不会自动重试。",
            en: "Account balance, quota, and rate limits are not read or queried, so quota is unknown. On 401/402/403/429 or an obvious server failure, remaining tests are skipped with no automatic retry.",
          },
        },
        cost: planCost(target.model, maxOutputTokens),
        caveat: {
          zh: "单次固定样例只能说明这一次请求的观察结果，不能证明模型长期稳定支持或永久不支持某项能力；网络、额度、模型版本和参数差异都可能改变结果。",
          en: "A single fixed sample only describes this one request; it cannot prove permanent support or lack of support. Network, quota, model version, and parameter differences can change results.",
        },
        createdAt,
        expiresAt,
        ttlSeconds: MAX_PLAN_TTL_MS / 1000,
        used: false,
      }
      prunePlans()
      testPlans.set(token, plan)
      return { ok: true, plan: publicPlan(plan) }
    } catch (error) {
      return failureFrom(error)
    }
  })
}

function messageFromResponse(data) {
  if (!isRecord(data) || !Array.isArray(data.choices) || data.choices.length === 0) return undefined
  const choice = data.choices[0]
  if (!isRecord(choice) || !isRecord(choice.message)) return undefined
  return choice.message
}

function contentText(content) {
  if (typeof content === "string") return content.trim()
  if (!Array.isArray(content)) return ""
  const texts = []
  for (const part of content) {
    if (typeof part === "string") texts.push(part)
    else if (isRecord(part) && (part.type === "text" || part.type === "output_text") && typeof part.text === "string") {
      texts.push(part.text)
    }
  }
  return texts.join(" ").trim()
}

function reportedTokens(data) {
  if (!isRecord(data) || !isRecord(data.usage)) return undefined
  const total = data.usage.total_tokens
  return Number.isSafeInteger(total) && total >= 0 && total <= 1_000_000_000 ? total : undefined
}

function probeBody(kind, modelId, maxTokens) {
  if (kind === "chat") {
    return {
      model: modelId,
      messages: [{ role: "user", content: "Reply with OK only." }],
      max_tokens: maxTokens,
      stream: false,
    }
  }
  if (kind === "tools") {
    return {
      model: modelId,
      messages: [
        {
          role: "user",
          content: "Call ose_probe_add with a=2 and b=3. Do not answer directly.",
        },
      ],
      tools: [
        {
          type: "function",
          function: {
            name: "ose_probe_add",
            description: "Add two integers.",
            parameters: {
              type: "object",
              properties: {
                a: { type: "integer" },
                b: { type: "integer" },
              },
              required: ["a", "b"],
              additionalProperties: false,
            },
          },
        },
      ],
      max_tokens: maxTokens,
      stream: false,
    }
  }
  return {
    model: modelId,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: "What single color is this solid 1x1 image? Reply with the color name in English.",
          },
          {
            type: "image_url",
            image_url: { url: `data:image/png;base64,${RED_PIXEL_PNG}` },
          },
        ],
      },
    ],
    max_tokens: maxTokens,
    stream: false,
  }
}

function toolCallMatches(message) {
  const calls = []
  if (Array.isArray(message?.tool_calls)) calls.push(...message.tool_calls)
  if (isRecord(message?.function_call)) calls.push({ function: message.function_call })
  let sawExpectedName = false
  for (const call of calls) {
    const fn = isRecord(call) && isRecord(call.function) ? call.function : call
    if (!isRecord(fn) || fn.name !== "ose_probe_add") continue
    sawExpectedName = true
    let args = fn.arguments
    if (typeof args === "string") {
      try {
        args = JSON.parse(args)
      } catch {
        args = undefined
      }
    }
    if (isRecord(args) && Number(args.a) === 2 && Number(args.b) === 3) return "supported"
  }
  return sawExpectedName ? "unexpected-arguments" : "no-tool-call"
}

async function executeProbe(plan, kind, credential) {
  const baseResult = { kind, requests: 1 }
  const headers = { Accept: "application/json", "Content-Type": "application/json" }
  if (credential.key) headers.Authorization = `Bearer ${credential.key}`
  const spec = TEST_SPECS[kind]
  let response
  try {
    response = await rawHttp(`${plan.baseURL}/chat/completions`, {
      method: "POST",
      headers,
      body: probeBody(kind, plan.model.apiModelId, spec.maxOutputTokens),
      timeoutMs: PROBE_TIMEOUT_MS,
    })
  } catch (error) {
    const reason = error instanceof ModelsError ? error.code : "network"
    return { ...baseResult, status: "unknown", reason, stop: true }
  }

  const status = response.status
  if (status === 401 || status === 403) {
    return { ...baseResult, status: "unknown", reason: "auth", httpStatus: status, stop: true }
  }
  if (status === 402 || status === 429) {
    return { ...baseResult, status: "unknown", reason: "quota", httpStatus: status, stop: true }
  }
  if (status >= 500) {
    return { ...baseResult, status: "unknown", reason: "server", httpStatus: status, stop: true }
  }
  if (status >= 400) {
    return { ...baseResult, status: "rejected", reason: "request-rejected", httpStatus: status, stop: false }
  }
  if (status < 200 || status >= 300 || !isRecord(response.data)) {
    return { ...baseResult, status: "unknown", reason: "unexpected-response", httpStatus: status, stop: false }
  }
  const message = messageFromResponse(response.data)
  const totalTokens = reportedTokens(response.data)
  const extra = totalTokens === undefined ? {} : { reportedTotalTokens: totalTokens }
  if (!message) {
    return { ...baseResult, ...extra, status: "unknown", reason: "unexpected-response", httpStatus: status, stop: false }
  }
  if (kind === "chat") {
    const text = contentText(message.content)
    return {
      ...baseResult,
      ...extra,
      status: text ? "supported" : "unknown",
      ...(text ? {} : { reason: "empty-content" }),
      httpStatus: status,
      stop: false,
    }
  }
  if (kind === "tools") {
    const match = toolCallMatches(message)
    return {
      ...baseResult,
      ...extra,
      status: match === "supported" ? "supported" : "unknown",
      ...(match === "supported" ? {} : { reason: match }),
      httpStatus: status,
      stop: false,
    }
  }
  const text = contentText(message.content)
  if (!text) {
    return { ...baseResult, ...extra, status: "unknown", reason: "empty-content", httpStatus: status, stop: false }
  }
  const isRed = /(?:^|[^a-z])red(?:[^a-z]|$)|红/i.test(text)
  return {
    ...baseResult,
    ...extra,
    status: isRed ? "supported" : "unknown",
    ...(isRed ? {} : { reason: "unexpected-answer" }),
    httpStatus: status,
    stop: false,
  }
}

async function runTestPlan(ctx, payload) {
  const input = isRecord(payload) ? payload : {}
  if (input.confirmed !== true) return failure("confirmation-required")
  if (typeof input.token !== "string" || !/^[A-Za-z0-9_-]{20,128}$/.test(input.token)) {
    return failure("plan-invalid")
  }
  prunePlans()
  const plan = testPlans.get(input.token)
  if (!plan || plan.scope !== scopeOf(ctx)) return failure("plan-invalid")
  if (plan.expiresAt <= Date.now()) {
    testPlans.delete(input.token)
    return failure("plan-expired")
  }
  if (plan.used) {
    testPlans.delete(input.token)
    return failure("plan-used")
  }
  plan.used = true
  testPlans.delete(input.token)

  try {
    const live = await loadOverviewData(ctx)
    const current = live.internalModels.get(plan.id)
    if (!current || !current.model.testable) return failure("plan-stale")
    let currentBase
    try {
      currentBase = normalizeServiceURL(current.model.baseURL)
    } catch {
      return failure("plan-stale")
    }
    if (
      currentBase.url !== plan.baseURL ||
      current.model.apiModelId !== plan.model.apiModelId ||
      current.npm !== plan.npm
    ) {
      return failure("plan-stale")
    }
    const parsedBase = normalizeServiceURL(plan.baseURL)
    const credential = await credentialForProvider(ctx, plan.model.providerId)
    if (!credential.key && !parsedBase.loopback) {
      return failure("credential-unavailable", { reason: "missing-key" })
    }
    const results = []
    let requests = 0
    let stopped = false
    for (const spec of plan.tests) {
      if (stopped) {
        results.push({ kind: spec.kind, status: "unknown", requests: 0, reason: "skipped-after-stop" })
        continue
      }
      const result = await executeProbe(plan, spec.kind, credential)
      requests += result.requests
      const { stop, ...visible } = result
      results.push(visible)
      if (stop) stopped = true
    }
    return {
      ok: true,
      id: plan.id,
      model: plan.model,
      baseURL: plan.baseURL,
      executedAt: new Date().toISOString(),
      confirmed: true,
      requests,
      maxRequests: plan.totalRequests,
      maxOutputTokens: plan.maxOutputTokens,
      results,
      stoppedEarly: stopped,
      quota: plan.quota,
      cost: plan.cost,
      caveat: plan.caveat,
    }
  } catch (error) {
    return failureFrom(error)
  }
}

export async function handle(action, payload, ctx) {
  try {
    switch (action) {
      case "models.list":
        return await modelsList(ctx)
      case "models.overview":
        return await modelsOverview(ctx)
      case "models.discover":
        return await discoverModels(ctx, payload)
      case "models.connect-custom":
        return await connectCustom(ctx, payload)
      case "models.rename":
        return await renameEntry(ctx, payload)
      case "models.set-capabilities":
        return await setCapabilities(ctx, payload)
      case "models.set-limits":
        return await setLimits(ctx, payload)
      case "models.refresh-limits":
        return await refreshLimits(ctx, payload)
      case "models.remove-custom":
        return await removeCustom(ctx, payload)
      case "models.test-plan":
        return await buildTestPlan(ctx, payload)
      case "models.test-run":
        return await runTestPlan(ctx, payload)
      default:
        return failure("unknown-action")
    }
  } catch (error) {
    return failureFrom(error)
  }
}
