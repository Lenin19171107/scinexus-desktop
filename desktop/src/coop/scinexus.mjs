const TOOL_DESCRIPTION =
  "Access the host-controlled SciNexus research workbench relay (127.0.0.1 only). " +
  "For research workbench tasks, call action=\"catalog\" first to discover allowed actions. " +
  "Use action=\"run.plan\" with payload='{\"title\":\"...\",\"steps\":[\"...\"]}' to outline steps, " +
  "and action=\"run.summary\" to inspect receipts. payload must be a JSON object string (defaults to {}). " +
  "Do not call for ordinary conversation. All permissions are enforced by the host; never trigger independent review or software installs."

const SYSTEM_GUIDANCE = [
  "SciNexus 工作台工具（scinexus_workbench）：普通对话不要调用。",
  "遇到本项目科研工作台请求时，先以 action=\"catalog\" 查询允许的动作；规划步骤用 run.plan（payload={title,steps:[字符串]}）；查看回执用 run.summary。payload 必须是 JSON 对象字符串。",
  "所有动作仅由宿主按用户授权放行。禁止发起独立科研审查（Q270）、越权安装软件、修改权限或盲读全文与凭据。",
].join("\n")

const ACTION_PATTERN = /^[a-z][a-z0-9._-]{0,79}$/i
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"])
const REQUEST_TIMEOUT_MS = 300_000
const MAX_URL_LENGTH = 2048
const MAX_TOKEN_LENGTH = 4096
const MAX_PAYLOAD_CHARS = 64 * 1024
const MAX_RESPONSE_BYTES = 256 * 1024
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function hasDangerousKey(value, depth = 0) {
  if (depth > 16 || !value || typeof value !== "object") return false
  if (Array.isArray(value)) return value.some((item) => hasDangerousKey(item, depth + 1))
  for (const key of Object.keys(value)) {
    if (DANGEROUS_KEYS.has(key)) return true
    if (hasDangerousKey(value[key], depth + 1)) return true
  }
  return false
}

function redactText(value, token) {
  let text = typeof value === "string" ? value : String(value ?? "")
  if (token) text = text.split(token).join("[REDACTED]")
  text = text.replace(/\bBearer\s+[^\s"',;)]+/gi, "Bearer [REDACTED]")
  text = text.replace(/(https?:\/\/)[^/\s@]+@/gi, "$1[REDACTED]@")
  return text
}

function redactValue(value, token, depth = 0) {
  if (depth > 16) return "[TRUNCATED]"
  if (typeof value === "string") return redactText(value, token)
  if (Array.isArray(value)) return value.map((item) => redactValue(item, token, depth + 1))
  if (isPlainObject(value)) {
    const clean = {}
    for (const [key, item] of Object.entries(value)) {
      if (DANGEROUS_KEYS.has(key)) continue
      clean[key] = redactValue(item, token, depth + 1)
    }
    return clean
  }
  return value
}

export function readRelayConfig() {
  const rawUrl = process.env.SCINEXUS_RELAY_URL
  const rawToken = process.env.SCINEXUS_RELAY_TOKEN
  if (typeof rawUrl !== "string" || !rawUrl.trim() || typeof rawToken !== "string" || !rawToken.trim()) {
    return { ok: false, error: "SciNexus workbench relay is not configured." }
  }
  const urlText = rawUrl.trim()
  const token = rawToken.trim()
  if (urlText.length > MAX_URL_LENGTH || CONTROL_CHARS.test(urlText)) {
    return { ok: false, error: "Invalid relay URL configuration." }
  }
  if (token.length > MAX_TOKEN_LENGTH || CONTROL_CHARS.test(token)) {
    return { ok: false, error: "Invalid relay token configuration." }
  }
  let parsed
  try {
    parsed = new URL(urlText)
  } catch {
    return { ok: false, error: "Invalid relay URL configuration." }
  }
  if (
    parsed.protocol !== "http:" ||
    parsed.hostname !== "127.0.0.1" ||
    parsed.username ||
    parsed.password ||
    parsed.hash
  ) {
    return { ok: false, error: "Relay URL must be a plain http://127.0.0.1 loopback address." }
  }
  return { ok: true, url: parsed.href, token }
}

function parsePayload(raw) {
  if (raw === undefined || raw === null) return { ok: true, value: {} }
  if (typeof raw !== "string") return { ok: false, error: "payload must be a JSON object string." }
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true, value: {} }
  if (trimmed.length > MAX_PAYLOAD_CHARS) {
    return { ok: false, error: "payload exceeds size limit." }
  }
  let parsed
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return { ok: false, error: "payload must be valid JSON representing an object." }
  }
  if (!isPlainObject(parsed)) {
    return { ok: false, error: "payload must be a JSON object." }
  }
  if (hasDangerousKey(parsed)) {
    return { ok: false, error: "payload contains disallowed keys." }
  }
  return { ok: true, value: parsed }
}

function combineSignals(signals) {
  const active = signals.filter((signal) => signal && typeof signal.aborted === "boolean")
  if (active.length === 0) return AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  if (typeof AbortSignal.any === "function") return AbortSignal.any(active)
  const controller = new AbortController()
  for (const signal of active) {
    if (signal.aborted) {
      controller.abort(signal.reason)
      break
    }
    signal.addEventListener("abort", () => controller.abort(signal.reason), { once: true })
  }
  return controller.signal
}

async function readLimitedText(response, maxBytes) {
  if (!response.body) {
    const text = await response.text()
    if (Buffer.byteLength(text, "utf8") > maxBytes) return { ok: false, error: "Relay response exceeds size limit." }
    return { ok: true, text }
  }
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      const chunk = Buffer.from(value)
      total += chunk.length
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        return { ok: false, error: "Relay response exceeds size limit." }
      }
      chunks.push(chunk)
    }
  } catch (error) {
    await reader.cancel().catch(() => {})
    throw error
  }
  return { ok: true, text: Buffer.concat(chunks, total).toString("utf8") }
}

function formatResult(action, payload, token) {
  const safe = redactValue(payload, token)
  let output
  try {
    output = JSON.stringify(safe)
  } catch {
    output = JSON.stringify({ ok: false, error: "Relay response could not be serialized." })
  }
  return {
    title: `SciNexus · ${action}`,
    output,
    metadata: { ok: Boolean(safe?.ok), action },
  }
}

export default async function initialize(context, connection) {
  const { z } = await import("zod")
  const fallbackDirectory = typeof context?.directory === "string" ? context.directory : ""

  return {
    tool: {
      scinexus_workbench: {
        description: TOOL_DESCRIPTION,
        args: {
          action: z
            .string()
            .min(1)
            .max(80)
            .regex(ACTION_PATTERN)
            .describe("Workbench action name; call \"catalog\" first to list permitted actions."),
          payload: z
            .string()
            .max(MAX_PAYLOAD_CHARS)
            .optional()
            .describe("Optional JSON object string for action arguments, e.g. '{}' or '{\"title\":\"...\",\"steps\":[...]}'."),
        },
        async execute(args, toolCtx) {
          const rawAction = typeof args?.action === "string" ? args.action.trim() : ""
          const actionLabel = ACTION_PATTERN.test(rawAction) ? rawAction : "invalid"
          const config = connection || readRelayConfig()
          if (!config.ok) {
            return formatResult(actionLabel, { ok: false, error: config.error }, "")
          }
          if (!ACTION_PATTERN.test(rawAction)) {
            return formatResult("invalid", { ok: false, error: "Invalid action name." }, config.token)
          }
          const parsedPayload = parsePayload(args?.payload)
          if (!parsedPayload.ok) {
            return formatResult(rawAction, { ok: false, error: parsedPayload.error }, config.token)
          }
          if (toolCtx?.abort?.aborted || context?.signal?.aborted) {
            return formatResult(rawAction, { ok: false, error: "Request cancelled." }, config.token)
          }

          const body = {
            action: rawAction,
            args: parsedPayload.value,
            sessionID: typeof toolCtx?.sessionID === "string" ? toolCtx.sessionID : "",
            messageID: typeof toolCtx?.messageID === "string" ? toolCtx.messageID : "",
            callID: typeof toolCtx?.callID === "string" ? toolCtx.callID : "",
            directory:
              typeof toolCtx?.directory === "string" && toolCtx.directory
                ? toolCtx.directory
                : fallbackDirectory,
          }

          const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
          const signal = combineSignals([toolCtx?.abort, context?.signal, timeoutSignal])
          let response
          try {
            response = await fetch(config.url, {
              method: "POST",
              headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
                Authorization: `Bearer ${config.token}`,
              },
              body: JSON.stringify(body),
              redirect: "error",
              cache: "no-store",
              signal,
            })
          } catch (error) {
            if (toolCtx?.abort?.aborted || context?.signal?.aborted) {
              return formatResult(rawAction, { ok: false, error: "Request cancelled." }, config.token)
            }
            if (timeoutSignal.aborted || error?.name === "TimeoutError" || error?.name === "AbortError") {
              return formatResult(rawAction, { ok: false, error: "Relay request timed out." }, config.token)
            }
            return formatResult(rawAction, { ok: false, error: "Relay request failed." }, config.token)
          }

          let read
          try {
            read = await readLimitedText(response, MAX_RESPONSE_BYTES)
          } catch {
            if (toolCtx?.abort?.aborted || context?.signal?.aborted) {
              return formatResult(rawAction, { ok: false, error: "Request cancelled." }, config.token)
            }
            if (timeoutSignal.aborted) {
              return formatResult(rawAction, { ok: false, error: "Relay request timed out." }, config.token)
            }
            return formatResult(rawAction, { ok: false, error: "Failed to read relay response." }, config.token)
          }
          if (!read.ok) {
            return formatResult(rawAction, { ok: false, error: read.error }, config.token)
          }

          let data
          try {
            data = read.text ? JSON.parse(read.text) : null
          } catch {
            return formatResult(
              rawAction,
              { ok: false, error: `Relay returned invalid JSON (HTTP ${response.status}).` },
              config.token,
            )
          }
          if (!isPlainObject(data)) {
            return formatResult(
              rawAction,
              { ok: false, error: `Relay returned an unexpected response (HTTP ${response.status}).` },
              config.token,
            )
          }
          if (!response.ok || data.ok !== true) {
            const errText =
              typeof data.error === "string" && data.error.trim()
                ? data.error.trim()
                : `Relay request denied (HTTP ${response.status}).`
            return formatResult(rawAction, { ok: false, error: errText }, config.token)
          }
          return formatResult(rawAction, { ok: true, data: data.data ?? null }, config.token)
        },
      },
    },
    async "experimental.chat.system.transform"(_input, output) {
      if (!output || !Array.isArray(output.system)) return
      if (!output.system.includes(SYSTEM_GUIDANCE)) {
        output.system.push(SYSTEM_GUIDANCE)
      }
    },
  }
}
