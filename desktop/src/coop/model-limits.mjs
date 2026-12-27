const INTERNAL_AGENTS = new Set(["title", "compaction", "summary"])

function isInternal(agent) {
  const name = typeof agent === "string" ? agent : agent?.name
  return agent?.hidden === true || INTERNAL_AGENTS.has(name)
}

function routeOf(model) {
  if (typeof model === "string") return model
  if (!model || typeof model !== "object") return ""
  const provider = model.providerID ?? model.provider
  const id = model.id ?? model.modelID
  if (typeof provider === "string" && typeof id === "string" && provider && id) {
    return `${provider}/${id}`
  }
  return ""
}

function deniedMessage(value) {
  if (typeof value?.error === "string" && value.error.trim()) return value.error.trim()
  if (typeof value?.data?.error === "string" && value.data.error.trim()) return value.data.error.trim()
  return "模型调用上限已阻止本次请求。 / Project model limits blocked this call."
}

/**
 * Send a metadata-only admission check before each native model request.
 * Throwing from chat.params stops U before it sends the provider request.
 */
export function limitHooks(context, send) {
  if (typeof send !== "function") return {}
  return {
    async "chat.params"(input) {
      if (!input || isInternal(input.agent)) return
      const sessionID = typeof input.sessionID === "string" ? input.sessionID : ""
      const messageID = typeof input.message?.id === "string" ? input.message.id : ""
      const effort = typeof input.message?.variant === "string" ? input.message.variant : ""
      let reply
      try {
        reply = await send(
          "limits.check",
          { model: routeOf(input.model), effort },
          { sessionID, messageID, directory: context?.directory, callID: "" },
        )
      } catch {
        throw new Error("暂时无法核对用量设置，未发送本次请求。请检查科研工作台连接。 / Could not verify usage settings. Check the workbench connection before retrying.")
      }
      if (reply?.ok === false) throw new Error(deniedMessage(reply))
      if (reply?.allowed !== true && !(reply?.ok === true && reply.data?.allowed === true)) {
        throw new Error(deniedMessage(reply))
      }
    },
  }
}
