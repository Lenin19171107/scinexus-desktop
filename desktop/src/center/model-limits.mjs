export const DEFAULT_CONTEXT_LIMIT = 32_768
export const DEFAULT_OUTPUT_LIMIT = 8_192
export const MAX_LIMIT_TOKENS = 10_000_000
export const LIMIT_SOURCES = new Set(["manual", "catalog", "config", "fallback"])

const EFFORT_ORDER = ["none", "minimal", "low", "medium", "high", "xhigh", "max"]
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"])

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function displayText(value, limit) {
  if (typeof value !== "string") return ""
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit)
}

export function positiveInt(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : undefined
}

export function validLimitPair(context, output) {
  const ctxVal = positiveInt(context)
  const outVal = positiveInt(output)
  if (ctxVal === undefined || outVal === undefined) return null
  if (ctxVal > MAX_LIMIT_TOKENS || outVal > MAX_LIMIT_TOKENS) return null
  if (outVal > ctxVal) return null
  return { context: ctxVal, output: outVal }
}

export function normalizeLimitSource(value) {
  return typeof value === "string" && LIMIT_SOURCES.has(value) ? value : undefined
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
    const leftIndex = EFFORT_ORDER.indexOf(left.toLowerCase())
    const rightIndex = EFFORT_ORDER.indexOf(right.toLowerCase())
    if (leftIndex !== rightIndex) return (leftIndex < 0 ? 99 : leftIndex) - (rightIndex < 0 ? 99 : rightIndex)
    return left.localeCompare(right)
  })
}

function boolFrom(object, names) {
  if (!isRecord(object)) return undefined
  for (const name of names) {
    if (typeof object[name] === "boolean") return object[name]
  }
  return undefined
}

function positiveFrom(entry, paths) {
  for (const names of paths) {
    let current = entry
    for (const name of names) current = isRecord(current) ? current[name] : undefined
    const value = positiveInt(current)
    if (value !== undefined) return value
  }
  return undefined
}

function effortExtraction(entry) {
  const values = []
  let present = false
  const arrays = [
    entry.efforts,
    entry.reasoning_efforts,
    entry.reasoningEfforts,
    entry.supported_efforts,
    entry.supported_reasoning_efforts,
    entry.supported_reasoning_levels,
    entry.supportedReasoningLevels,
    entry.effort_levels,
    entry.reasoning_effort_levels,
    entry.capabilities?.efforts,
    entry.capabilities?.reasoning?.efforts,
    entry.reasoning?.efforts,
  ]
  for (const candidate of arrays) {
    if (!Array.isArray(candidate)) continue
    present = true
    for (const item of candidate) {
      if (typeof item === "string") values.push(item)
      else if (isRecord(item) && typeof item.effort === "string") values.push(item.effort)
      else if (isRecord(item) && typeof item.name === "string") values.push(item.name)
      else if (isRecord(item) && typeof item.value === "string") values.push(item.value)
    }
  }
  const optionSets = [
    entry.reasoning_options,
    entry.reasoningOptions,
    entry.capabilities?.reasoning_options,
    entry.capabilities?.reasoningOptions,
  ]
  for (const options of optionSets) {
    if (!Array.isArray(options)) continue
    for (const option of options) {
      if (typeof option === "string") {
        present = true
        values.push(option)
        continue
      }
      if (!isRecord(option)) continue
      const kind = option.type ?? option.kind
      if (kind && kind !== "effort") continue
      if (Array.isArray(option.values)) {
        present = true
        for (const value of option.values) if (typeof value === "string") values.push(value)
      }
    }
  }
  if (isRecord(entry.variants)) {
    present = true
    for (const [key, value] of Object.entries(entry.variants)) {
      if (isRecord(value) && value.disabled === true) continue
      values.push(key)
    }
  }
  if (!present) return { known: false, values: [] }
  return { known: true, values: sortEfforts(values.slice(0, 64)) }
}

function extractVision(entry) {
  const directVision =
    boolFrom(entry, ["vision", "supports_vision", "supportsVision", "image_input", "images"]) ??
    boolFrom(entry.capabilities, ["vision", "image_input", "imageInput", "supports_vision", "supportsVision"]) ??
    boolFrom(entry.capabilities?.supports, ["vision"])
  if (typeof directVision === "boolean") return directVision
  if (typeof entry.capabilities?.input?.image === "boolean") return entry.capabilities.input.image
  if (Array.isArray(entry.capabilities?.modalities?.input)) return entry.capabilities.modalities.input.includes("image")
  if (Array.isArray(entry.modalities?.input)) return entry.modalities.input.includes("image")
  if (Array.isArray(entry.input_modalities)) return entry.input_modalities.includes("image")
  if (Array.isArray(entry.architecture?.input_modalities)) return entry.architecture.input_modalities.includes("image")
  if (Array.isArray(entry.capabilities?.input)) return entry.capabilities.input.includes("image")
  if (typeof entry.architecture?.modality === "string" && entry.architecture.modality.includes("->")) {
    const inputSide = entry.architecture.modality.split("->")[0]
    if (inputSide.trim()) return /\bimage\b/i.test(inputSide)
  }
  return undefined
}

function extractTools(entry) {
  let tools =
    boolFrom(entry, [
      "tool_call",
      "tool_calling",
      "toolCall",
      "tools",
      "supports_tools",
      "supportsTools",
      "supports_tool_calls",
      "supportsToolCalls",
      "function_calling",
      "supports_function_calling",
      "supportsFunctionCalling",
    ]) ?? boolFrom(entry.capabilities?.supports, ["tool_calls", "tools", "function_calling"])
  if (tools === undefined && isRecord(entry.capabilities)) {
    const candidate =
      entry.capabilities.toolcall ??
      entry.capabilities.tool_call ??
      entry.capabilities.tool_calling ??
      entry.capabilities.tools
    if (typeof candidate === "boolean") tools = candidate
    else if (Array.isArray(candidate)) tools = candidate.length > 0
  }
  if (tools === undefined && Array.isArray(entry.tools)) tools = entry.tools.length > 0
  if (tools === undefined && Array.isArray(entry.supported_parameters)) {
    if (entry.supported_parameters.includes("tools") || entry.supported_parameters.includes("tool_choice")) {
      tools = true
    }
  }
  return tools
}

function extractContext(entry) {
  const primary = positiveFrom(entry, [
    ["context_window"],
    ["contextWindow"],
    ["context_length"],
    ["max_context_length"],
    ["maxContextLength"],
    ["max_model_len"],
    ["maxModelLen"],
    ["limit", "context"],
    ["limits", "context"],
    ["limits", "context_window"],
    ["limits", "max_context_tokens"],
    ["capabilities", "context_window"],
    ["capabilities", "contextWindow"],
    ["capabilities", "max_context"],
    ["capabilities", "limits", "max_context_window_tokens"],
    ["model_info", "context_length"],
    ["input_token_limit"],
    ["inputTokenLimit"],
    ["n_ctx"],
    ["meta", "n_ctx"],
    ["meta", "n_ctx_train"],
    ["n_ctx_train"],
    ["max_input_tokens"],
    ["maxInputTokens"],
    ["model_info", "max_input_tokens"],
    ["max_context_window"],
    ["maxContextWindow"],
  ])
  const providerContext = positiveFrom(entry, [["top_provider", "context_length"]])
  if (primary !== undefined && providerContext !== undefined) {
    return Math.min(primary, providerContext)
  }
  return primary ?? providerContext
}

function extractOutput(entry) {
  const primary = positiveFrom(entry, [
    ["max_output_tokens"],
    ["maxOutputTokens"],
    ["output_token_limit"],
    ["outputTokenLimit"],
    ["max_completion_tokens"],
    ["maxCompletionTokens"],
    ["max_tokens"],
    ["maxTokens"],
    ["limit", "output"],
    ["limits", "output"],
    ["limits", "max_output_tokens"],
    ["capabilities", "max_output"],
    ["capabilities", "max_output_tokens"],
    ["capabilities", "maxOutputTokens"],
    ["capabilities", "limits", "max_output_tokens"],
    ["model_info", "max_output_tokens"],
    ["model_info", "max_tokens"],
  ])
  const providerOutput = positiveFrom(entry, [["top_provider", "max_completion_tokens"]])
  if (primary !== undefined && providerOutput !== undefined) {
    return Math.min(primary, providerOutput)
  }
  return primary ?? providerOutput
}

export function extractMetadataFromEntry(entry, fallbackId) {
  if (!isRecord(entry)) {
    return {
      id: fallbackId,
      name: fallbackId,
      vision: null,
      visionKnown: false,
      tools: null,
      toolsKnown: false,
      efforts: null,
      effortsKnown: false,
      reasoning: null,
      reasoningKnown: false,
      context: null,
      contextKnown: false,
      contextSource: "fallback",
      output: null,
      outputKnown: false,
      outputSource: "fallback",
    }
  }
  const vision = extractVision(entry)
  const tools = extractTools(entry)
  const efforts = effortExtraction(entry)
  let reasoning =
    boolFrom(entry, ["reasoning", "supports_reasoning", "reasoning_enabled", "thinking", "supports_thinking"]) ??
    boolFrom(entry.capabilities, ["reasoning", "thinking", "supports_thinking"]) ??
    boolFrom(entry.capabilities?.supports, ["reasoning", "thinking"])
  if (reasoning === undefined && Array.isArray(entry.supported_parameters)) {
    if (entry.supported_parameters.includes("reasoning") || entry.supported_parameters.includes("include_reasoning")) {
      reasoning = true
    }
  }
  const reasoningKnown = reasoning !== undefined || efforts.known
  if (reasoning === undefined && efforts.known && efforts.values.length > 0) reasoning = true

  const context = extractContext(entry)
  let output = extractOutput(entry)
  if (context !== undefined && output !== undefined && output > context) {
    output = undefined
  }
  const name = displayText(entry.display_name ?? entry.displayName ?? entry.label ?? entry.name, 120) || fallbackId
  return {
    id: fallbackId,
    name,
    vision: vision !== undefined ? vision : null,
    visionKnown: vision !== undefined,
    tools: tools !== undefined ? tools : null,
    toolsKnown: tools !== undefined,
    efforts: efforts.known ? efforts.values : null,
    effortsKnown: efforts.known,
    reasoning: reasoning !== undefined ? reasoning : null,
    reasoningKnown,
    context: context !== undefined ? context : null,
    contextKnown: context !== undefined,
    contextSource: context !== undefined ? "catalog" : "fallback",
    output: output !== undefined ? output : null,
    outputKnown: output !== undefined,
    outputSource: output !== undefined ? "catalog" : "fallback",
  }
}

export function resolveOverviewLimitSources({ customLike, context, outputLimit, metaModel, confModel }) {
  const metaContextSource = normalizeLimitSource(metaModel?.contextSource)
  const metaOutputSource = normalizeLimitSource(metaModel?.outputSource)

  let contextSource
  let contextKnown
  if (context === undefined) {
    contextSource = "fallback"
    contextKnown = false
  } else if (metaContextSource === "manual") {
    contextSource = "manual"
    contextKnown = true
  } else if (customLike) {
    if (metaContextSource) {
      contextSource = metaContextSource
      contextKnown = metaContextSource !== "fallback"
    } else if (metaModel?.contextKnown === true) {
      contextSource = "config"
      contextKnown = true
    } else {
      contextSource = "fallback"
      contextKnown = false
    }
  } else {
    contextSource = confModel?.limitContext !== undefined ? "config" : "catalog"
    contextKnown = true
  }

  let outputSource
  let outputKnown
  if (outputLimit === undefined) {
    outputSource = "fallback"
    outputKnown = false
  } else if (metaOutputSource === "manual") {
    outputSource = "manual"
    outputKnown = true
  } else if (customLike) {
    if (metaOutputSource) {
      outputSource = metaOutputSource
      outputKnown = metaOutputSource !== "fallback"
    } else if (metaModel?.outputKnown === true) {
      outputSource = "config"
      outputKnown = true
    } else {
      outputSource = "fallback"
      outputKnown = false
    }
  } else {
    outputSource = confModel?.limitOutput !== undefined ? "config" : "catalog"
    outputKnown = true
  }

  return { contextKnown, contextSource, outputKnown, outputSource }
}

export function resolveInitialLimits(source, contextLimit) {
  let context
  let contextKnown
  let contextSource
  if (source.contextKnown && positiveInt(source.context) !== undefined) {
    context = source.context
    contextKnown = true
    contextSource = source.contextSource === "manual" ? "manual" : source.contextSource === "config" ? "config" : "catalog"
  } else if (positiveInt(contextLimit) !== undefined) {
    context = contextLimit
    contextKnown = true
    contextSource = "config"
  } else {
    context = DEFAULT_CONTEXT_LIMIT
    contextKnown = false
    contextSource = "fallback"
  }

  let output
  let outputKnown
  let outputSource
  if (source.outputKnown && positiveInt(source.output) !== undefined && source.output <= context) {
    output = source.output
    outputKnown = true
    outputSource = source.outputSource === "manual" ? "manual" : source.outputSource === "config" ? "config" : "catalog"
  } else {
    output = Math.min(DEFAULT_OUTPUT_LIMIT, context)
    outputKnown = false
    outputSource = "fallback"
  }

  return { context, contextKnown, contextSource, output, outputKnown, outputSource }
}

export function findCatalogEntryExact(metadataById, modelId, apiModelId) {
  if (metadataById.has(modelId)) return metadataById.get(modelId)
  if (apiModelId && apiModelId !== modelId && metadataById.has(apiModelId)) {
    return metadataById.get(apiModelId)
  }
  return undefined
}

export function applyLimitMeta(existingEntry, metaPatch) {
  const next = isRecord(existingEntry) ? { ...existingEntry } : {}
  if (metaPatch.contextKnown) next.contextKnown = true
  else delete next.contextKnown
  next.contextSource = metaPatch.contextSource
  if (metaPatch.outputKnown) next.outputKnown = true
  else delete next.outputKnown
  next.outputSource = metaPatch.outputSource
  return next
}

export function mergeRefreshedLimits({ model, confModel, metaModel, catalog, reset = false }) {
  const curContext = positiveInt(model.context)
  const curOutput = positiveInt(model.output)
  const curConfContext = positiveInt(confModel?.limitContext)
  const curConfOutput = positiveInt(confModel?.limitOutput)
  const curContextSource = normalizeLimitSource(metaModel?.contextSource) ?? model.contextSource ?? "fallback"
  const curOutputSource = normalizeLimitSource(metaModel?.outputSource) ?? model.outputSource ?? "fallback"
  const isContextManual = curContextSource === "manual"
  const isOutputManual = curOutputSource === "manual"

  let nextContext = curContext
  let nextContextKnown = Boolean(model.contextKnown)
  let nextContextSource = curContextSource
  let contextReplaced = false

  if (catalog.contextKnown && positiveInt(catalog.context) !== undefined && (!isContextManual || reset)) {
    nextContext = catalog.context
    nextContextKnown = true
    nextContextSource = "catalog"
    contextReplaced = true
  }

  let nextOutput = curOutput
  let nextOutputKnown = Boolean(model.outputKnown)
  let nextOutputSource = curOutputSource
  let outputReplaced = false
  let conflict = false

  if (catalog.outputKnown && positiveInt(catalog.output) !== undefined && (!isOutputManual || reset)) {
    nextOutput = catalog.output
    nextOutputKnown = true
    nextOutputSource = "catalog"
    outputReplaced = true
  }

  if (nextContext !== undefined && nextOutput !== undefined && nextOutput > nextContext) {
    if (contextReplaced && !nextOutputKnown) {
      nextOutput = Math.min(DEFAULT_OUTPUT_LIMIT, nextContext)
      nextOutputSource = "fallback"
    } else if (outputReplaced && curOutput !== undefined && curOutput <= nextContext) {
      nextOutput = curOutput
      nextOutputKnown = Boolean(model.outputKnown)
      nextOutputSource = curOutputSource
      outputReplaced = false
      conflict = true
    } else if (contextReplaced) {
      nextContext = curContext
      nextContextKnown = Boolean(model.contextKnown)
      nextContextSource = curContextSource
      contextReplaced = false
      conflict = true
      if (outputReplaced && curContext !== undefined && nextOutput > curContext) {
        nextOutput = curOutput
        nextOutputKnown = Boolean(model.outputKnown)
        nextOutputSource = curOutputSource
        outputReplaced = false
      }
    } else if (outputReplaced) {
      nextOutput = curOutput
      nextOutputKnown = Boolean(model.outputKnown)
      nextOutputSource = curOutputSource
      outputReplaced = false
      conflict = true
    }
  }

  const valueChanged =
    (contextReplaced && curContext !== nextContext) ||
    (outputReplaced && curOutput !== nextOutput)
  const sourceReset =
    reset &&
    ((contextReplaced && isContextManual) ||
      (outputReplaced && isOutputManual))
  const knownPromoted =
    (contextReplaced && curContextSource === "fallback") ||
    (outputReplaced && curOutputSource === "fallback")

  const conflictBlocked = nextContext !== undefined && nextOutput !== undefined && nextOutput > nextContext
  if (conflictBlocked) conflict = true
  const patchContext = nextContext ?? DEFAULT_CONTEXT_LIMIT
  const patchOutput = nextOutput ?? Math.min(DEFAULT_OUTPUT_LIMIT, patchContext)
  const needPatch =
    !conflictBlocked &&
    valueChanged &&
    (curConfContext !== patchContext || curConfOutput !== patchOutput) &&
    patchOutput <= patchContext
  const needMeta = !conflictBlocked && (valueChanged || sourceReset || knownPromoted)

  const metaPatch = {}
  if (nextContextKnown) metaPatch.contextKnown = true
  metaPatch.contextSource = nextContextSource
  if (nextOutputKnown) metaPatch.outputKnown = true
  metaPatch.outputSource = nextOutputSource

  return {
    hasCatalogLimits: Boolean(catalog.contextKnown || catalog.outputKnown),
    contextReplaced,
    outputReplaced,
    valueChanged,
    sourceReset,
    knownPromoted,
    conflict,
    needPatch,
    needMeta,
    limitPatch: needPatch ? { context: patchContext, output: patchOutput } : null,
    metaPatch,
  }
}
