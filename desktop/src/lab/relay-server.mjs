import {createServer} from "node:http"
import {randomBytes, timingSafeEqual} from "node:crypto"
import {isDeepStrictEqual} from "node:util"
import {canonicalDirectory, samePath} from "../center/research-store.mjs"
import {extractRawTargets, collectProtectedPaths, extractBashCommand, detectInstallCommand, sanitizeSummary} from "../coop/workspace-guard.mjs"

const identifier = /^[\w.-]{1,192}$/
const limit = 1024 * 1024

async function readSession(origin, directory, pathname, signal) {
  const service = new URL(origin)
  if (service.hostname !== "127.0.0.1" || service.protocol !== "http:") throw new Error("Local workspace unavailable")
  const response = await fetch(new URL(pathname, service), {
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    headers: {"x-openscience-directory": encodeURIComponent(directory), Accept: "application/json"},
    redirect: "error",
  })
  if (!response.ok) throw new Error("Unable to confirm local session")
  return response.json()
}

function sameCall(input, request) {
  if (input?.action !== request.action) return false
  const raw = input.payload ?? input.args ?? {}
  try {
    const args = typeof raw === "string" ? JSON.parse(raw.trim() || "{}") : raw
    return isDeepStrictEqual(args, request.args)
  } catch {
    return false
  }
}

export async function identifyCall(address, request, signal) {
  const {action, args, sessionID, messageID, callID, directory} = request
  const limits = action === "limits.check"
  if (typeof action !== "string" || !args || typeof args !== "object" || Array.isArray(args) ||
      !(limits ? [sessionID] : [sessionID, callID]).every(value => typeof value === "string" && identifier.test(value)) ||
      !sessionID.startsWith("ses_") || typeof directory !== "string" || !directory) throw new Error("Invalid research tool request")
  const native = action === "guard.before" || action === "guard.after"
  const tool = native ? args.tool : "scinexus_workbench"
  if (!native && !limits && (!identifier.test(messageID || "") || !messageID.startsWith("msg_"))) throw new Error("Missing message identity")
  const root = await canonicalDirectory(directory)
  if (limits) {
    return {sessionID, root, messageID, turn:messageID, model:args.model, effort:args.effort, callID:""}
  }
  const query = pathname => readSession(address, root, "/session/" + sessionID + pathname, signal)
  const session = await query("")
  if (session?.id !== sessionID || !session.directory || !samePath(root, await canonicalDirectory(session.directory)) ||
      (!native && session.parentID)) throw new Error("Only the lead in the current project may invoke research actions")
  const messages = await query("/message?limit=8")
  const matches = messages.filter(entry => entry.info?.role === "assistant" && entry.info.sessionID === sessionID &&
    (native || entry.info.id === messageID) && entry.parts?.some(part => part.type === "tool" &&
      part.callID === callID && part.tool === tool && part.state?.status === "running" &&
      (native || sameCall(part.state.input, request))))
  if (matches.length !== 1) throw new Error("Could not verify the active research tool call")
  const message = matches[0]
  const info = message.info
  const nativeInput = native ? message.parts.find(part => part.callID === callID && part.tool === tool)?.state?.input : undefined
  if (native) {
    if (tool === "bash") {
      const command = extractBashCommand(nativeInput)
      if (!args.install || args.install !== detectInstallCommand(command) || args.summary !== sanitizeSummary(command)) {
        throw new Error("Invalid installation request")
      }
    } else {
      if (!["edit","write","apply_patch"].includes(tool)) throw new Error("Unsupported guarded tool")
      const paths = await collectProtectedPaths(root,extractRawTargets(tool,nativeInput,{}),{})
      if (!paths.length || !isDeepStrictEqual(paths,args.paths)) throw new Error("Unexpected file targets")
    }
  }
  const recent = messages.findLast(entry => entry.info?.role === "user")?.info
  if (!native && recent && recent.id !== info.parentID) throw new Error("A newer instruction has taken priority")
  const parent = recent?.id === info.parentID ? recent : undefined
  return {
    sessionID, messageID: info.id, callID, root, turn: info.parentID || info.id, worker: Boolean(session.parentID),
    model: info.providerID && info.modelID ? info.providerID + "/" + info.modelID : "",
    effort: info.reasoningEffort || info.variant || parent?.variant || parent?.effort || "",
    nativeInput,
  }
}

export async function startRelay({address, dispatch}) {
  const token = randomBytes(32).toString("hex")
  const expected = Buffer.from("Bearer " + token)
  const lifetime = new AbortController()
  const server = createServer(async (request, response) => {
    const respond = (status, data) => {
      if (response.destroyed || response.writableEnded) return
      response.writeHead(status, {"Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store"})
      response.end(JSON.stringify(data))
    }
    const auth = Buffer.from(request.headers.authorization || "")
    if (request.method !== "POST" || request.url !== "/workbench" || request.headers.origin ||
        request.headers.host !== "127.0.0.1:" + request.socket.localPort ||
        !request.headers["content-type"]?.startsWith("application/json") ||
        auth.length !== expected.length || !timingSafeEqual(auth, expected)) {
      respond(403, {ok: false, error: "Invalid client"})
      return
    }
    const abort = new AbortController()
    response.once("close", () => abort.abort())
    const signal = AbortSignal.any([abort.signal, lifetime.signal])
    try {
      let length = 0
      const chunks = []
      for await (const chunk of request) {
        length += chunk.length
        if (length > limit) return respond(413, {ok: false, error: "Request too large"})
        chunks.push(chunk)
      }
      const input = JSON.parse(Buffer.concat(chunks).toString("utf8"))
      const caller = await identifyCall(address(), input, signal)
      const data = await dispatch(caller, input.action, input.args, signal)
      respond(200, {ok: true, data})
    } catch (error) {
      const message = error.publicMessage || (["Invalid research tool request", "Missing message identity",
        "Could not verify the active research tool call", "Unable to confirm local session",
        "Only the lead in the current project may invoke research actions", "A newer instruction has taken priority"].includes(error.message)
        ? error.message : "工作台操作未确认，先查看本地工作回执，不要自动重试。 / Check the local receipt before retrying.")
      respond(200, {ok: false, error: message})
    }
  })
  server.requestTimeout = 12000
  server.headersTimeout = 8000
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolve)
  })
  server.unref()
  return {
    env: {SCINEXUS_RELAY_URL: "http://127.0.0.1:" + server.address().port + "/workbench", SCINEXUS_RELAY_TOKEN: token},
    close() {
      lifetime.abort()
      server.close()
      server.closeAllConnections()
    },
  }
}
