import { promises as fs } from "node:fs"
import path from "node:path"

const MESSAGE_LIMIT = 200
const COMPACTION_BUFFER = 20_000
const FALLBACK_CONTEXT = 128_000
const DEFAULT_OUTPUT_MAX = 32_000
const MAX_FILE_BYTES = 4 * 1024 * 1024
const SESSION_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/
const CONTEXT_SOURCES = new Set(["manual", "catalog", "config", "fallback"])
const CONFIG_FILENAMES = ["config.json", "openscience.jsonc", "openscience.json"]
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"])
const LOOP_STATE_KEY = "openscience.loop"

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function own(record, key) {
  if (!isRecord(record) || !key || RESERVED_KEYS.has(key)) return undefined
  return Object.hasOwn(record, key) ? record[key] : undefined
}

function positiveInt(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined
}

function nonNegativeFinite(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0
}

function displayText(value, maxLength = 160) {
  if (typeof value !== "string") return ""
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim()
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned
}

function emptyResult(ok, code) {
  const base = {
    ok,
    model: null,
    provider: null,
    used: null,
    context: null,
    usable: null,
    output: null,
    trigger: null,
    auto: null,
    compacting: false,
    compactions: 0,
    source: null,
    estimated: false,
  }
  if (code) base.code = code
  return base
}

function tokenTotal(tokens) {
  if (!isRecord(tokens)) return 0
  const cache = isRecord(tokens.cache) ? tokens.cache : {}
  return (
    nonNegativeFinite(tokens.input) +
    nonNegativeFinite(tokens.output) +
    nonNegativeFinite(cache.read) +
    nonNegativeFinite(cache.write)
  )
}

function stripJsonComments(text) {
  let out = ""
  let index = 0
  let inString = false
  let escaped = false
  while (index < text.length) {
    const char = text[index]
    const next = text[index + 1]
    if (inString) {
      out += char
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === "\"") inString = false
      index += 1
      continue
    }
    if (char === "\"") {
      inString = true
      out += char
      index += 1
      continue
    }
    if (char === "/" && next === "/") {
      index += 2
      while (index < text.length && text[index] !== "\n" && text[index] !== "\r") index += 1
      continue
    }
    if (char === "/" && next === "*") {
      index += 2
      while (index < text.length && !(text[index] === "*" && text[index + 1] === "/")) index += 1
      index = index < text.length ? index + 2 : text.length
      continue
    }
    out += char
    index += 1
  }
  return out
}

function stripTrailingCommas(text) {
  let out = ""
  let index = 0
  let inString = false
  let escaped = false
  while (index < text.length) {
    const char = text[index]
    if (inString) {
      out += char
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === "\"") inString = false
      index += 1
      continue
    }
    if (char === "\"") {
      inString = true
      out += char
      index += 1
      continue
    }
    if (char === ",") {
      let cursor = index + 1
      while (cursor < text.length && /\s/.test(text[cursor])) cursor += 1
      if (text[cursor] === "}" || text[cursor] === "]") {
        index += 1
        continue
      }
    }
    out += char
    index += 1
  }
  return out
}

async function readSafeJsonc(filePath) {
  try {
    const stat = await fs.stat(filePath)
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return null
    const raw = (await fs.readFile(filePath, "utf8")).replace(/^\uFEFF/, "")
    const parsed = JSON.parse(stripTrailingCommas(stripJsonComments(raw)))
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

async function readConfigFromDir(configDir) {
  if (typeof configDir !== "string" || !configDir.trim()) return null
  let found = false
  const summary = {
    compaction: {},
    provider: {},
  }
  for (const filename of CONFIG_FILENAMES) {
    const parsed = await readSafeJsonc(path.join(configDir, filename))
    if (!parsed) continue
    found = true
    if (isRecord(parsed.compaction)) {
      if (typeof parsed.compaction.auto === "boolean") summary.compaction.auto = parsed.compaction.auto
      const fallback = positiveInt(parsed.compaction.fallbackContext)
      if (fallback !== undefined) summary.compaction.fallbackContext = fallback
    }
    if (isRecord(parsed.provider)) {
      for (const [providerId, providerEntry] of Object.entries(parsed.provider)) {
        if (RESERVED_KEYS.has(providerId) || !isRecord(providerEntry) || !isRecord(providerEntry.models)) continue
        let targetProvider = own(summary.provider, providerId)
        if (!targetProvider) {
          targetProvider = { models: {} }
          summary.provider[providerId] = targetProvider
        }
        for (const [modelId, modelEntry] of Object.entries(providerEntry.models)) {
          if (RESERVED_KEYS.has(modelId) || !isRecord(modelEntry) || !isRecord(modelEntry.limit)) continue
          const contextLimit = positiveInt(modelEntry.limit.context)
          const outputLimit = positiveInt(modelEntry.limit.output)
          if (contextLimit === undefined && outputLimit === undefined) continue
          const existingModel = own(targetProvider.models, modelId)
          const nextLimit = { ...(existingModel?.limit || {}) }
          if (contextLimit !== undefined) nextLimit.context = contextLimit
          if (outputLimit !== undefined) nextLimit.output = outputLimit
          targetProvider.models[modelId] = { limit: nextLimit }
        }
      }
    }
  }
  return found ? summary : null
}

async function readModelsMeta(profile) {
  if (typeof profile !== "string" || !profile.trim()) return null
  const parsed = await readSafeJsonc(path.join(profile, "state", "models-meta.json"))
  return parsed && isRecord(parsed.models) ? parsed : null
}

function defaultContext(model, capacity) {
  if (
    model?.contextDefault &&
    model.contextDefault <= capacity &&
    Array.isArray(model.contextOptions) &&
    model.contextOptions.includes(model.contextDefault)
  ) {
    return model.contextDefault
  }
  const cost = isRecord(model?.cost) ? model.cost : undefined
  const baseInput = typeof cost?.input === "number" ? cost.input : 0
  const baseCacheRead = isRecord(cost?.cache) && typeof cost.cache.read === "number" ? cost.cache.read : 0
  const tiers = Array.isArray(cost?.tiers) ? cost.tiers : []
  const tiered = tiers
    .filter((tier) => {
      if (!isRecord(tier)) return false
      if (typeof tier.threshold !== "number" || !Number.isFinite(tier.threshold) || tier.threshold >= capacity) {
        return false
      }
      const tierInput = typeof tier.input === "number" ? tier.input : 0
      const tierCacheRead = isRecord(tier.cache) && typeof tier.cache.read === "number" ? tier.cache.read : 0
      return tierInput > baseInput || tierCacheRead > baseCacheRead
    })
    .map((tier) => tier.threshold)
  const legacy = cost?.experimentalOver200K && capacity > 200_000 ? [200_000] : []
  const boundary = [...tiered, ...legacy].sort((left, right) => left - right)[0]
  return boundary ?? capacity
}

function computeUsableContext(model, config, requestedContext) {
  const modelContext = positiveInt(model?.limit?.context)
  const fallbackLimit = positiveInt(config?.compaction?.fallbackContext) ?? FALLBACK_CONTEXT
  const capacity = modelContext ?? fallbackLimit
  const selected = positiveInt(requestedContext)
  const context = Math.min(capacity, selected ?? defaultContext(model, capacity))
  const envOutputMax = positiveInt(Number(process.env.OPENSCIENCE_EXPERIMENTAL_OUTPUT_TOKEN_MAX))
  const maximum = envOutputMax ?? DEFAULT_OUTPUT_MAX
  const cap = Math.min(positiveInt(model?.limit?.output) ?? maximum, maximum)
  const output = Math.min(cap, Math.floor(context / 2))
  const inputLimit = positiveInt(model?.limit?.input)
  const input = inputLimit ? Math.min(inputLimit, context) : undefined
  const usable = input
    ? Math.min(input - Math.min(COMPACTION_BUFFER, output, Math.floor(input / 2)), context - output)
    : context - output
  return { context, usable, output, usedFallback: modelContext === undefined }
}

function resolveContextSource({ providerId, modelId, usedFallback, meta, config }) {
  if (usedFallback) return "fallback"
  const metaModel = own(meta?.models, `${providerId}/${modelId}`)
  if (metaModel && typeof metaModel.contextSource === "string" && CONTEXT_SOURCES.has(metaModel.contextSource)) {
    return metaModel.contextSource
  }
  const configProvider = own(config?.provider, providerId)
  const configModel = own(configProvider?.models, modelId)
  if (positiveInt(configModel?.limit?.context) !== undefined) return "config"
  return "catalog"
}

function normalizeMessages(raw) {
  if (!Array.isArray(raw)) return null
  const entries = []
  for (const item of raw) {
    if (isRecord(item) && isRecord(item.info)) {
      entries.push({ info: item.info, parts: Array.isArray(item.parts) ? item.parts : [] })
    }
  }
  return entries
}

function findLast(items, predicate) {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (predicate(items[index])) return items[index]
  }
  return undefined
}

function analyzeMessages(entries) {
  const settled = findLast(
    entries,
    (entry) =>
      entry.info.role === "assistant" && (entry.info.summary === true || tokenTotal(entry.info.tokens) > 0),
  )
  const saved = findLast(
    entries,
    (entry) =>
      entry.info.role === "assistant" &&
      isRecord(entry.info.contextComposition) &&
      typeof entry.info.contextComposition.total === "number" &&
      Number.isFinite(entry.info.contextComposition.total) &&
      entry.info.contextComposition.total >= 0,
  )
  const lastId = typeof settled?.info.id === "string" ? settled.info.id : ""
  const savedId = typeof saved?.info.id === "string" ? saved.info.id : ""
  const snapshot = saved && (!settled || savedId >= lastId) ? saved : undefined

  let used = null
  let estimated = false
  if (snapshot && (!settled || lastId < savedId)) {
    used = snapshot.info.contextComposition.total
    estimated = true
  } else if (settled && settled.info.summary !== true) {
    used = tokenTotal(settled.info.tokens)
    estimated = false
  }

  const lastModelAssistant = findLast(
    entries,
    (entry) =>
      entry.info.role === "assistant" &&
      entry.info.summary !== true &&
      typeof entry.info.providerID === "string" &&
      entry.info.providerID.length > 0 &&
      typeof entry.info.modelID === "string" &&
      entry.info.modelID.length > 0,
  )
  const lastNormalUser = !lastModelAssistant
    ? findLast(
        entries,
        (entry) =>
          entry.info.role === "user" &&
          entry.info.internal?.type !== "compaction" &&
          isRecord(entry.info.model) &&
          typeof entry.info.model.providerID === "string" &&
          entry.info.model.providerID.length > 0 &&
          typeof entry.info.model.modelID === "string" &&
          entry.info.model.modelID.length > 0,
      )
    : undefined

  const providerId = lastModelAssistant
    ? lastModelAssistant.info.providerID
    : lastNormalUser
      ? lastNormalUser.info.model.providerID
      : ""
  const modelId = lastModelAssistant
    ? lastModelAssistant.info.modelID
    : lastNormalUser
      ? lastNormalUser.info.model.modelID
      : ""

  const chosenContextEntry = lastModelAssistant
    ? findLast(entries, entry => entry.info.role === "user" && entry.info.id === lastModelAssistant.info.parentID)
    : lastNormalUser
  const requestedContext = chosenContextEntry ? positiveInt(chosenContextEntry.info.context) : undefined

  const completedCompactions = new Set()
  for (const entry of entries) {
    const info = entry.info
    if (info.role === "assistant" && info.summary === true) {
      const unfinished =
        isRecord(info.time) &&
        typeof info.time.created === "number" &&
        info.time.created > 0 &&
        info.time.completed === undefined &&
        !info.finish
      if (!info.error && info.finish !== "length" && info.finish !== "compact" && !unfinished) {
        const key = typeof info.id === "string" && info.id ? info.id : `idx:${completedCompactions.size}`
        completedCompactions.add(key)
      }
    }
    for (const part of entry.parts) {
      if (!isRecord(part) || part.type !== "text" || !isRecord(part.metadata)) continue
      const loopState = own(part.metadata, LOOP_STATE_KEY)
      if (isRecord(loopState) && loopState.type === "compaction-finalized") {
        const key =
          typeof loopState.summaryID === "string" && loopState.summaryID
            ? loopState.summaryID
            : typeof loopState.transaction === "string" && loopState.transaction
              ? `tx:${loopState.transaction}`
              : `part:${completedCompactions.size}`
        completedCompactions.add(key)
      }
    }
  }

  return {
    used,
    estimated,
    providerId,
    modelId,
    requestedContext,
    compactions: completedCompactions.size,
  }
}

function findProviderAndModel(providerPayload, providerId, modelId) {
  if (!isRecord(providerPayload) || !providerId) return { provider: undefined, model: undefined }
  let provider
  if (Array.isArray(providerPayload.all)) {
    provider = providerPayload.all.find((item) => isRecord(item) && item.id === providerId)
  } else if (isRecord(providerPayload.all)) {
    provider = own(providerPayload.all, providerId)
  }
  if (!isRecord(provider)) return { provider: undefined, model: undefined }
  const model = isRecord(provider.models) && modelId ? own(provider.models, modelId) : undefined
  return { provider, model: isRecord(model) ? model : undefined }
}

async function safeRequest(request, route) {
  try {
    return await request(route)
  } catch {
    return undefined
  }
}

async function loadConfig(request, configDir) {
  const resolved = await safeRequest(request, "/config")
  if (isRecord(resolved)) return resolved
  const globalConfig = await safeRequest(request, "/global/config")
  if (isRecord(globalConfig)) return globalConfig
  return readConfigFromDir(configDir)
}

export async function contextUsage({ request, sessionID, profile, configDir } = {}) {
  if (typeof request !== "function" || typeof sessionID !== "string") return emptyResult(false, "invalid")
  const id = sessionID.trim()
  if (!SESSION_ID_PATTERN.test(id)) return emptyResult(false, "invalid")

  const [messagesRaw, statusRaw, providerRaw, config, meta] = await Promise.all([
    safeRequest(request, `/session/${encodeURIComponent(id)}/message?limit=${MESSAGE_LIMIT}`),
    safeRequest(request, "/session/status"),
    safeRequest(request, "/provider"),
    loadConfig(request, configDir),
    readModelsMeta(profile),
  ])

  const entries = normalizeMessages(messagesRaw)
  if (!entries) return emptyResult(false, messagesRaw === undefined ? "unavailable" : "invalid")

  const analyzed = analyzeMessages(entries)
  const statusEntry = own(statusRaw, id)
  const compacting = isRecord(statusEntry) && statusEntry.type === "compacting"
  const auto = config ? config.compaction?.auto !== false : null

  const { provider, model } = findProviderAndModel(providerRaw, analyzed.providerId, analyzed.modelId)
  const providerLabel = displayText(provider?.name, 120) || analyzed.providerId || null
  const modelLabel = displayText(model?.name, 160) || analyzed.modelId || null

  if (!model) {
    return {
      ok: true,
      model: modelLabel,
      provider: providerLabel,
      used: analyzed.used,
      context: null,
      usable: null,
      output: null,
      trigger: null,
      auto,
      compacting,
      compactions: analyzed.compactions,
      source: null,
      estimated: analyzed.estimated,
    }
  }

  const budget = computeUsableContext(model, config, analyzed.requestedContext)
  const trigger = auto === false
    ? null
    : Math.min(Math.floor(budget.context * 0.9), budget.usable)
  const source = resolveContextSource({
    providerId: analyzed.providerId,
    modelId: analyzed.modelId,
    usedFallback: budget.usedFallback,
    meta,
    config,
  })

  return {
    ok: true,
    model: modelLabel,
    provider: providerLabel,
    used: analyzed.used,
    context: budget.context,
    usable: budget.usable,
    output: budget.output,
    trigger,
    auto,
    compacting,
    compactions: analyzed.compactions,
    source,
    estimated: analyzed.estimated,
  }
}
