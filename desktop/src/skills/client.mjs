import { readFile } from "node:fs/promises"
import path from "node:path"

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"])
const DEFAULT_TIMEOUT = 15_000
const INSTALL_TIMEOUT = 180_000

export class SkillServiceError extends Error {
  constructor(message, options = {}) {
    super(message)
    this.name = "SkillServiceError"
    this.code = options.code || "service"
    this.status = Number.isSafeInteger(options.status) ? options.status : 0
    this.detail = typeof options.detail === "string" ? options.detail : ""
    this.data = options.data
  }
}

function unavailable(message = "Local service is not ready.") {
  return new SkillServiceError(message, { code: "unavailable" })
}

export function normalizeOrigin(value) {
  if (typeof value !== "string" || !value.trim()) throw unavailable()
  let url
  try {
    url = new URL(value.trim())
  } catch {
    throw unavailable("Local service address is invalid.")
  }
  if (
    url.protocol !== "http:" ||
    url.username ||
    url.password ||
    !LOOPBACK.has(url.hostname.toLowerCase()) ||
    (url.pathname && url.pathname !== "/") ||
    url.search ||
    url.hash
  ) {
    throw unavailable("Local service address must be a loopback HTTP origin.")
  }
  if (!url.port) throw unavailable("Local service port is missing.")
  const port = Number(url.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw unavailable("Local service port is invalid.")
  return url.origin
}

async function originFromPortFile(profile) {
  if (typeof profile !== "string" || !profile.trim()) return ""
  try {
    const raw = await readFile(path.join(profile, "service-port.json"), "utf8")
    const data = JSON.parse(raw.replace(/^\uFEFF/, ""))
    const port = Number(data?.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535) return ""
    return `http://127.0.0.1:${port}`
  } catch {
    return ""
  }
}

export async function resolveOrigin({ address, profile } = {}) {
  let raw = ""
  if (typeof address === "function") {
    try {
      const value = await address()
      if (typeof value === "string") raw = value
    } catch {
      raw = ""
    }
  } else if (typeof address === "string") {
    raw = address
  }
  if (!raw) raw = await originFromPortFile(profile)
  if (!raw) throw unavailable()
  return normalizeOrigin(raw)
}

function errorDetail(data) {
  if (typeof data === "string") return data.trim().slice(0, 800)
  if (!data || typeof data !== "object") return ""
  if (typeof data.error === "string") return data.error.trim().slice(0, 800)
  if (typeof data.message === "string") return data.message.trim().slice(0, 800)
  if (data.data && typeof data.data === "object" && typeof data.data.message === "string") {
    return data.data.message.trim().slice(0, 800)
  }
  return ""
}

function statusCode(status) {
  if (status === 401) return "unauthorized"
  if (status === 403) return "forbidden"
  if (status === 404) return "not_found"
  if (status === 409) return "duplicate"
  if (status >= 500) return "server_error"
  return "request_failed"
}

export function createClient(origin) {
  const base = normalizeOrigin(origin)

  async function request(route, options = {}) {
    const { method = "GET", query, body, timeout = DEFAULT_TIMEOUT } = options
    let endpoint
    try {
      endpoint = new URL(route, base)
    } catch {
      throw new SkillServiceError("Invalid local service route.", { code: "bad_request" })
    }
    if (endpoint.origin !== base) throw new SkillServiceError("Invalid local service route.", { code: "bad_request" })
    if (query && typeof query === "object") {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null || value === "") continue
        endpoint.searchParams.set(key, String(value))
      }
    }
    const headers = { Accept: "application/json" }
    const token = process.env.OPENSCIENCE_AUTH_TOKEN
    if (typeof token === "string" && token) headers.Authorization = `Bearer ${token}`
    const init = { method, headers, redirect: "error", signal: AbortSignal.timeout(timeout) }
    if (body !== undefined) {
      headers["Content-Type"] = "application/json"
      init.body = JSON.stringify(body)
    }
    let response
    try {
      response = await fetch(endpoint, init)
    } catch (error) {
      if (error?.name === "TimeoutError" || error?.name === "AbortError") {
        throw new SkillServiceError("The local service timed out.", { code: "timeout" })
      }
      throw new SkillServiceError("The local service is unavailable.", { code: "unavailable" })
    }
    let text = ""
    try {
      text = await response.text()
    } catch {
      text = ""
    }
    let data
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = text
      }
    }
    if (!response.ok) {
      const detail = errorDetail(data) || `HTTP ${response.status}`
      throw new SkillServiceError(detail, {
        code: statusCode(response.status),
        status: response.status,
        detail,
        data,
      })
    }
    return data
  }

  return {
    origin: base,
    request,
    async catalog(directory) {
      const data = await request("/skill", { query: { directory: directory || undefined } })
      if (!Array.isArray(data)) throw new SkillServiceError("Unexpected skill catalog response.", { code: "bad_response" })
      return data
    },
    async content(name) {
      const data = await request(`/skill/${encodeURIComponent(name)}/content`)
      if (!data || typeof data !== "object" || typeof data.content !== "string") {
        throw new SkillServiceError("Unexpected skill content response.", { code: "bad_response" })
      }
      return data
    },
    async write(name, content) {
      return request(`/skill/${encodeURIComponent(name)}`, { method: "PUT", body: { content } })
    },
    async remove(name) {
      return request(`/skill/${encodeURIComponent(name)}`, { method: "DELETE" })
    },
    async globalConfig() {
      const data = await request("/global/config")
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new SkillServiceError("Unexpected global configuration response.", { code: "bad_response" })
      }
      return data
    },
    async patchGlobalConfig(patch) {
      const data = await request("/global/config", { method: "PATCH", body: patch })
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new SkillServiceError("Unexpected global configuration response.", { code: "bad_response" })
      }
      return data
    },
    async install(url) {
      const data = await request("/settings/skills/install", {
        method: "POST",
        body: { url },
        timeout: INSTALL_TIMEOUT,
      })
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new SkillServiceError("Unexpected install response.", { code: "bad_response" })
      }
      return data
    },
    async reload() {
      return request("/settings/skills/reload", { method: "POST" })
    },
    async storage() {
      return request("/settings/storage")
    },
  }
}
