import { randomBytes } from "node:crypto"
import { readFile, rename, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import path from "node:path"

export const TRANSCRIPTION_MODEL = "codex/codex-transcribe"
export const VOICE_KEY_FILE = "voice-key.bin"
export const VOICE_SHORTCUT = "Ctrl+Shift+M"
export const VOICE_MAX_SECONDS = 300

const DEFAULT_LANGUAGE = "zh"
const LANGUAGE_PATTERN = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/
const KEY_MAX_LENGTH = 4096
const MODEL_MAX_LENGTH = 200
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/
const EMPTY_AUTHORITY_AT = /^[a-z]+:\/\/[^/?#]*@/i
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"])
const PROBE_TIMEOUT_MS = 4_000
const TRANSCRIPTION_TIMEOUT_MS = 180_000
const extensions = new Map([
  ["audio/webm", "webm"],
  ["audio/wav", "wav"],
  ["audio/ogg", "ogg"],
  ["audio/mp4", "m4a"],
  ["audio/mpeg", "mp3"],
])

const failure = (code, extra = {}) => ({ ok: false, code, ...extra })

export function parseVoiceUrl(value) {
  if (typeof value !== "string") return failure("url")
  const raw = value.trim()
  if (!raw || CONTROL_CHARS.test(raw) || raw.includes("#") || raw.includes("?")) return failure("url")
  if (EMPTY_AUTHORITY_AT.test(raw)) return failure("url")
  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    return failure("url")
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return failure("url")
  if (parsed.username || parsed.password || parsed.hash || parsed.search) return failure("url")
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (parsed.protocol === "http:" && !LOOPBACK_HOSTS.has(host)) return failure("insecure")
  const pathname = parsed.pathname.replace(/\/+$/, "")
  return { ok: true, url: `${parsed.origin}${pathname}` }
}

export function parseVoiceModel(value) {
  if (typeof value !== "string") return ""
  const model = value.trim()
  if (!model || model.length > MODEL_MAX_LENGTH || CONTROL_CHARS.test(model)) return ""
  return model
}

function normalizeLanguage(value) {
  if (typeof value !== "string") return DEFAULT_LANGUAGE
  const language = value.trim().toLowerCase()
  return LANGUAGE_PATTERN.test(language) && language.length <= 35 ? language : DEFAULT_LANGUAGE
}

function normalizeApiKey(value) {
  if (typeof value !== "string") return ""
  const key = value.trim()
  if (!key || key.length > KEY_MAX_LENGTH || CONTROL_CHARS.test(key)) return ""
  return key
}

function safeStorageApi(injected) {
  if (injected) return injected
  try {
    const electron = createRequire(import.meta.url)("electron")
    return electron?.safeStorage
  } catch {
    return null
  }
}

function canEncrypt(storage) {
  try {
    return Boolean(
      storage &&
      typeof storage.isEncryptionAvailable === "function" &&
      typeof storage.encryptString === "function" &&
      typeof storage.decryptString === "function" &&
      storage.isEncryptionAvailable()
    )
  } catch {
    return false
  }
}

function keyPath(profile) {
  if (typeof profile !== "string" || !profile.trim()) throw new TypeError("voice profile is required")
  return path.join(profile, VOICE_KEY_FILE)
}

function readSettings(settings) {
  const prefs = settings && typeof settings === "object" ? settings : {}
  const voice = prefs.voice && typeof prefs.voice === "object" ? prefs.voice : {}
  return {
    enabled: voice.enabled === true,
    language: normalizeLanguage(voice.language),
    url: typeof voice.url === "string" ? voice.url.trim() : "",
    model: typeof voice.model === "string" ? voice.model.trim() : "",
    locale: prefs.language === "en" ? "en" : "zh",
  }
}

export function publicVoiceConfig(settings) {
  const voice = readSettings(settings)
  return {
    enabled: voice.enabled === true,
    locale: voice.locale,
    shortcut: VOICE_SHORTCUT,
    maxSeconds: VOICE_MAX_SECONDS,
  }
}

export async function saveVoiceKey(profile, apiKey, options = {}) {
  const key = normalizeApiKey(apiKey)
  if (!key) return failure("key")
  const storage = safeStorageApi(options.safeStorage)
  if (!canEncrypt(storage)) return failure("secure")
  let target
  try {
    target = keyPath(profile)
  } catch {
    return failure("storage")
  }
  let encrypted
  try {
    encrypted = storage.encryptString(key)
  } catch {
    return failure("secure")
  }
  if (!Buffer.isBuffer(encrypted) || !encrypted.length) return failure("secure")
  const temporary = `${target}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`
  try {
    await writeFile(temporary, encrypted, { mode: 0o600, flag: "wx" })
    await rename(temporary, target)
    return { ok: true }
  } catch {
    await rm(temporary, { force: true }).catch(() => {})
    return failure("storage")
  }
}

export async function loadVoiceKey(profile, options = {}) {
  let target
  try {
    target = keyPath(profile)
  } catch {
    return failure("storage")
  }
  let encrypted
  try {
    encrypted = await readFile(target)
  } catch (error) {
    return failure(error?.code === "ENOENT" ? "missing" : "storage")
  }
  const storage = safeStorageApi(options.safeStorage)
  if (!canEncrypt(storage)) return failure("secure")
  try {
    const key = normalizeApiKey(storage.decryptString(encrypted))
    return key ? { ok: true, key } : failure("corrupt")
  } catch {
    return failure("corrupt")
  }
}

export async function clearVoiceKey(profile) {
  let target
  try {
    target = keyPath(profile)
  } catch {
    return failure("storage")
  }
  try {
    await rm(target, { force: true })
    return { ok: true }
  } catch {
    return failure("storage")
  }
}

export async function voiceKeyStatus(profile, options = {}) {
  const storage = safeStorageApi(options.safeStorage)
  const available = canEncrypt(storage)
  let target
  try {
    target = keyPath(profile)
  } catch {
    return { available, stored: false, readable: false }
  }
  let encrypted
  try {
    encrypted = await readFile(target)
  } catch (error) {
    return { available, stored: error?.code !== "ENOENT", readable: false }
  }
  if (!available) return { available, stored: true, readable: false }
  try {
    return { available, stored: true, readable: Boolean(normalizeApiKey(storage.decryptString(encrypted))) }
  } catch {
    return { available, stored: true, readable: false }
  }
}

function extractModelIds(payload) {
  let source = null
  if (Array.isArray(payload)) source = payload
  else if (payload && typeof payload === "object") {
    if (Array.isArray(payload.data)) source = payload.data
    else if (Array.isArray(payload.models)) source = payload.models
    else if (payload.models && typeof payload.models === "object") source = Object.entries(payload.models).map(([id, value]) =>
      value && typeof value === "object" ? { id, ...value } : { id })
  }
  if (!source) return null
  const ids = new Set()
  for (const entry of source) {
    if (typeof entry === "string") ids.add(entry)
    else if (entry && typeof entry === "object") {
      if (typeof entry.id === "string") ids.add(entry.id)
      else if (typeof entry.slug === "string") ids.add(entry.slug)
      else if (typeof entry.name === "string") ids.add(entry.name)
    }
  }
  return ids
}

function fetchFailure(error) {
  if (error?.name === "TimeoutError" || error?.name === "AbortError") return "timeout"
  return "offline"
}

function httpFailure(status) {
  if (status === 401 || status === 403) return "auth"
  return "unknown"
}

async function discardBody(response) {
  try {
    await response?.body?.cancel?.()
  } catch {}
}

function resolveFetch(injected) {
  return typeof injected === "function" ? injected : globalThis.fetch
}

async function resolveOptionalKey(profile, apiKey, safeStorage) {
  if (apiKey != null && typeof apiKey !== "string") return failure("key")
  if (typeof apiKey === "string" && apiKey.trim()) {
    const key = normalizeApiKey(apiKey)
    return key ? { ok: true, key } : failure("key")
  }
  const loaded = await loadVoiceKey(profile, { safeStorage })
  if (loaded.ok) return loaded
  if (loaded.code === "missing") return { ok: true, key: "" }
  return loaded
}

export async function probeVoice(options = {}) {
  const { settings, profile, apiKey, safeStorage, timeoutMs = PROBE_TIMEOUT_MS } = options
  const voice = readSettings(settings)
  const parsedUrl = parseVoiceUrl(voice.url)
  if (!parsedUrl.ok) return parsedUrl
  const model = parseVoiceModel(voice.model)
  if (!model) return failure("model")
  const keyResult = await resolveOptionalKey(profile, apiKey, safeStorage)
  if (!keyResult.ok) return keyResult
  const fetchImpl = resolveFetch(options.fetchImpl)
  if (typeof fetchImpl !== "function") return failure("offline")
  const headers = { Accept: "application/json" }
  if (keyResult.key) headers.Authorization = `Bearer ${keyResult.key}`
  const target = `${parsedUrl.url}/models`
  const signal = AbortSignal.timeout(timeoutMs)
  let response
  try {
    response = await fetchImpl(target, {
      method: "GET",
      headers,
      redirect: "error",
      signal,
    })
  } catch (error) {
    return failure(fetchFailure(error))
  }
  if (!response?.ok) {
    const status = Number.isInteger(response?.status) ? response.status : undefined
    await discardBody(response)
    if (status === 404) return { ok: true, code: "unlisted", model }
    return failure(httpFailure(status), status ? { status } : {})
  }
  let payload
  try {
    payload = await response.json()
  } catch {
    return { ok: true, code: "unlisted", model }
  }
  const ids = extractModelIds(payload)
  if (!ids) return { ok: true, code: "unlisted", model }
  if (ids.has(model)) return { ok: true, code: "ready", model }
  // Magpie separates transcription models from the default chat catalog.
  if (!LOOPBACK_HOSTS.has(new URL(target).hostname.replace(/^\[|\]$/g, ""))) return failure("model")
  try {
    const catalog = await fetchImpl(target + "?kind=transcription", { headers, redirect: "error", signal })
    if (!catalog?.ok) {
      await discardBody(catalog)
      return catalog?.status === 401 || catalog?.status === 403 ? failure("auth", {status:catalog.status}) : failure("model")
    }
    const speech = extractModelIds(await catalog.json().catch(() => null))
    return speech?.has(model) ? { ok: true, code: "ready", model } : failure("model")
  } catch (error) {
    return failure(fetchFailure(error))
  }
}

export async function transcribeVoice(options = {}) {
  const { settings, profile, audio, mimeType, safeStorage, timeoutMs = TRANSCRIPTION_TIMEOUT_MS } = options
  const voice = readSettings(settings)
  if (!voice.enabled) return failure("disabled")
  const parsedUrl = parseVoiceUrl(voice.url)
  if (!parsedUrl.ok) return parsedUrl
  const model = parseVoiceModel(voice.model)
  if (!model) return failure("model")
  const type = typeof mimeType === "string" ? mimeType.split(";", 1)[0].trim().toLowerCase() : ""
  const extension = extensions.get(type)
  if (!extension || !(audio instanceof ArrayBuffer) || !audio.byteLength) return failure("audio")
  const keyResult = await resolveOptionalKey(profile, options.apiKey, safeStorage)
  if (!keyResult.ok) return keyResult
  const fetchImpl = resolveFetch(options.fetchImpl)
  if (typeof fetchImpl !== "function") return failure("offline")
  const target = `${parsedUrl.url}/audio/transcriptions`
  try {
    const form = new FormData()
    form.set("model", model)
    form.set("language", voice.language)
    form.set("response_format", "json")
    form.set("file", new Blob([audio], { type }), `recording.${extension}`)
    const headers = { Accept: "application/json" }
    if (keyResult.key) headers.Authorization = `Bearer ${keyResult.key}`
    const response = await fetchImpl(target, {
      method: "POST",
      headers,
      body: form,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response?.ok) {
      const status = Number.isInteger(response?.status) ? response.status : undefined
      await discardBody(response)
      if (status === 413) return failure("size", { status })
      return failure(httpFailure(status), status ? { status } : {})
    }
    const result = await response.json().catch(() => null)
    if (typeof result?.text !== "string" || !result.text.trim()) return failure("empty")
    return { ok: true, text: result.text }
  } catch (error) {
    return failure(fetchFailure(error))
  }
}

export function attachVoice(contents, options = {}) {
  const { profile, getSettings, workspaceSender, inject, log, safeStorage, fetchImpl } = options
  const report = typeof log === "function" ? log : () => {}
  const currentSettings = () => {
    try {
      return typeof getSettings === "function" ? getSettings() : {}
    } catch {
      return {}
    }
  }
  const senderAllowed = (event) => {
    try {
      return Boolean(typeof workspaceSender === "function" && workspaceSender(event))
    } catch {
      return false
    }
  }
  const contentsAllowed = () => {
    try {
      return Boolean(typeof workspaceSender === "function" &&
        workspaceSender({ sender: contents, senderFrame: contents.mainFrame }))
    } catch {
      return false
    }
  }

  contents.ipc.handle("os-zh:voice-check", async (event) => {
    if (!senderAllowed(event)) return failure("origin")
    const settings = currentSettings()
    if (readSettings(settings).enabled !== true) return failure("disabled")
    return probeVoice({ settings, profile, safeStorage, fetchImpl })
  })

  contents.ipc.handle("os-zh:transcribe", async (event, audio, mimeType) => {
    if (!senderAllowed(event)) return failure("origin")
    return transcribeVoice({ settings: currentSettings(), profile, audio, mimeType, safeStorage, fetchImpl })
  })

  contents.ipc.on("os-zh:voice-ready", (event, ready) => {
    if (!senderAllowed(event)) return
    report(ready ? "voice bridge injected" : "voice bridge injection failed")
    if (!ready || readSettings(currentSettings()).enabled !== true) return
    try {
      void Promise.resolve(typeof inject === "function" ? inject(contents) : undefined).catch(() => report("voice-input injection failed"))
    } catch {
      report("voice-input injection failed")
    }
  })

  contents.on("dom-ready", () => {
    const config = publicVoiceConfig(currentSettings())
    if (!config.enabled) return
    try {
      if (contentsAllowed()) contents.send("os-zh:voice-init", config)
    } catch {
      report("voice bridge initialization failed")
    }
  })
}
