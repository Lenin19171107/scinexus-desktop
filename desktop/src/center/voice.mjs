import * as voiceRuntime from "../zh-voice.mjs"

const LANGUAGE_PATTERN = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/
const failure = (code, extra = {}) => ({ ok: false, code, ...extra })

function normalizedLanguage(value) {
  if (typeof value !== "string") return "zh"
  const language = value.trim().toLowerCase()
  return LANGUAGE_PATTERN.test(language) && language.length <= 35 ? language : "zh"
}

function voiceView(settings) {
  const voice = settings?.voice && typeof settings.voice === "object" ? settings.voice : {}
  return {
    enabled: voice.enabled === true,
    language: normalizedLanguage(voice.language),
    url: typeof voice.url === "string" ? voice.url.trim() : "",
    model: typeof voice.model === "string" ? voice.model.trim() : "",
  }
}

async function statusFor(ctx, runtime) {
  let settings
  try {
    settings = ctx.settings()
  } catch {
    return failure("config")
  }
  try {
    const key = await runtime.voiceKeyStatus(ctx.profile)
    return {
      ok: true,
      voice: voiceView(settings),
      key,
    }
  } catch {
    return failure("storage")
  }
}

async function save(ctx, payload, runtime) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return failure("invalid")
  if (typeof payload.enabled !== "boolean") return failure("invalid")
  const enabled = payload.enabled
  const language = typeof payload.language === "string" ? payload.language.trim().toLowerCase() : ""
  if (!LANGUAGE_PATTERN.test(language) || language.length > 35) return failure("language")

  if (payload.url != null && typeof payload.url !== "string") return failure("url")
  const rawUrl = typeof payload.url === "string" ? payload.url.trim() : ""
  let url = ""
  if (rawUrl) {
    const parsedUrl = runtime.parseVoiceUrl(rawUrl)
    if (!parsedUrl.ok) return parsedUrl
    url = parsedUrl.url
  } else if (enabled) {
    return failure("url")
  }

  if (payload.model != null && typeof payload.model !== "string") return failure("model")
  const rawModel = typeof payload.model === "string" ? payload.model.trim() : ""
  let model = ""
  if (rawModel) {
    model = runtime.parseVoiceModel(rawModel)
    if (!model) return failure("model")
  } else if (enabled) {
    return failure("model")
  }

  if (payload.apiKey != null && typeof payload.apiKey !== "string") return failure("key")
  const suppliedKey = typeof payload.apiKey === "string" ? payload.apiKey.trim() : ""
  let keyInfo
  try {
    keyInfo = await runtime.voiceKeyStatus(ctx.profile)
  } catch {
    return failure("storage")
  }

  if (suppliedKey) {
    const saved = await runtime.saveVoiceKey(ctx.profile, suppliedKey)
    if (!saved?.ok) return failure(saved?.code || "storage")
    try {
      keyInfo = await runtime.voiceKeyStatus(ctx.profile)
    } catch {
      keyInfo = { available: true, stored: true, readable: true }
    }
  }

  if (enabled && keyInfo?.stored) {
    if (!keyInfo?.available) return failure("secure")
    if (!keyInfo?.readable) return failure("corrupt")
  }

  let nextSettings
  try {
    nextSettings = await ctx.save({ voice: { enabled, language, url, model } })
  } catch {
    return failure("save")
  }
  let key = keyInfo
  try {
    key = await runtime.voiceKeyStatus(ctx.profile)
  } catch {}
  return {
    ok: true,
    changed: true,
    voice: voiceView(nextSettings || { voice: { enabled, language, url, model } }),
    key,
  }
}

async function probe(ctx, payload, runtime) {
  if (payload != null && (typeof payload !== "object" || Array.isArray(payload))) return failure("invalid")
  const input = payload || {}
  let saved
  const readSaved = () => {
    if (saved === undefined) saved = ctx.settings()
    return saved
  }

  let urlValue = input.url
  if (!Object.hasOwn(input, "url") || input.url === undefined) {
    try {
      urlValue = readSaved()?.voice?.url
    } catch {
      return failure("config")
    }
  }
  const parsedUrl = runtime.parseVoiceUrl(urlValue)
  if (!parsedUrl.ok) return parsedUrl

  let modelValue = input.model
  if (!Object.hasOwn(input, "model") || input.model === undefined) {
    try {
      modelValue = readSaved()?.voice?.model
    } catch {
      return failure("config")
    }
  }
  const model = runtime.parseVoiceModel(modelValue)
  if (!model) return failure("model")

  if (input.apiKey != null && typeof input.apiKey !== "string") return failure("key")
  const apiKey = typeof input.apiKey === "string" && input.apiKey.trim() ? input.apiKey.trim() : undefined
  const language = saved ? normalizedLanguage(saved?.voice?.language) : "zh"
  try {
    return await runtime.probeVoice({
      settings: { voice: { enabled: true, language, url: parsedUrl.url, model } },
      profile: ctx.profile,
      apiKey,
    })
  } catch {
    return failure("storage")
  }
}

async function clear(ctx, runtime) {
  let settings
  try {
    settings = ctx.settings()
  } catch {
    return failure("config")
  }
  const current = voiceView(settings)
  try {
    await ctx.save({ voice: { enabled: false, language: current.language, url: current.url, model: current.model } })
  } catch {
    return failure("save")
  }
  const removed = await runtime.clearVoiceKey(ctx.profile)
  if (!removed?.ok) return failure(removed?.code || "storage")
  let key
  try {
    key = await runtime.voiceKeyStatus(ctx.profile)
  } catch {
    key = { available: false, stored: false, readable: false }
  }
  return {
    ok: true,
    changed: true,
    voice: { ...current, enabled: false },
    key,
  }
}

export async function handle(action, payload, ctx, runtime = voiceRuntime) {
  switch (action) {
    case "voice.status":
      return statusFor(ctx, runtime)
    case "voice.save":
      return save(ctx, payload, runtime)
    case "voice.probe":
      return probe(ctx, payload, runtime)
    case "voice.clearKey":
      return clear(ctx, runtime)
    default:
      throw new Error(`Unsupported voice action: ${action}`)
  }
}
