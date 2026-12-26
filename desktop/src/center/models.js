const OFFICIAL_SERVICE_GUIDE = "https://openscience.sh/docs/#/openscience/models"
const RECOMMENDED_RELAY_SITE = "https://usemagpie.ai"
const PLUGIN_DISPLAY_NAME = "SciNexus · 科研枢纽"
const EFFORT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/
const RESERVED_EFFORT_KEYS = new Set(["__proto__", "constructor", "prototype"])
const MAX_EFFORTS = 12
const MAX_KEY_LENGTH = 8192
const MAX_MODELS = 500
const MAX_MODEL_ID_LENGTH = 200
const MIN_CONTEXT_LIMIT = 1024
const MAX_CONTEXT_LIMIT = 2097152
const MAX_LIMIT_TOKENS = 10000000
const TEST_KINDS = ["chat", "tools", "vision"]
const ADVANCED_STORAGE_KEY = "ose.center.models.advanced"
const LIMIT_SOURCES = new Set(["manual", "catalog", "config", "fallback"])

let idSerial = 0

function nextId(prefix) {
  idSerial += 1
  return `models-${prefix}-${idSerial}`
}

function makeElement(doc, tag, options = {}, ...children) {
  const node = doc.createElement(tag)
  if (options.className) node.className = options.className
  if (options.text !== undefined) node.textContent = String(options.text)
  if (options.attrs) {
    for (const [name, value] of Object.entries(options.attrs)) {
      if (value === false || value === null || value === undefined) continue
      node.setAttribute(name, value === true ? "" : String(value))
    }
  }
  if (options.props) {
    for (const [name, value] of Object.entries(options.props)) {
      if (value !== undefined) node[name] = value
    }
  }
  if (options.on) {
    for (const [name, handler] of Object.entries(options.on)) {
      if (typeof handler === "function") node.addEventListener(name, handler)
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue
    node.append(child instanceof Node ? child : doc.createTextNode(String(child)))
  }
  return node
}

function button(doc, label, className, onClick, options = {}) {
  return makeElement(
    doc,
    "button",
    {
      className,
      text: label,
      props: { type: "button", disabled: options.disabled === true },
      attrs: {
        "aria-label": options.ariaLabel,
        "aria-busy": options.busy ? "true" : undefined,
        "aria-expanded":
          typeof options.expanded === "boolean"
            ? options.expanded
              ? "true"
              : "false"
            : options.expanded,
        "aria-controls": options.controls,
        "data-action": options.dataAction,
      },
      on: onClick ? { click: onClick } : undefined,
    },
    ...(options.children || []),
  )
}

function cleanServerText(value, limit = 180) {
  if (typeof value !== "string") return ""
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit)
}

function httpSuffix(status, localize) {
  return Number.isInteger(status) && status > 0
    ? localize(`（HTTP ${status}）`, ` (HTTP ${status})`)
    : ""
}

function failureMessage(code, detail, localize) {
  const extra = detail && typeof detail === "object" ? detail : {}
  const status = httpSuffix(extra.httpStatus, localize)
  switch (code) {
    case "invalid":
      return localize(
        "填写内容无效，操作未完成。请检查输入后重试。",
        "Some input was invalid, so nothing changed. Check it and try again.",
      )
    case "invalid-url":
      return localize(
        "服务地址无效。请填写 API 根地址，不要带账号密码、查询参数，也不要以 /chat/completions 或 /models 结尾。",
        "The service address is invalid. Enter the API base URL without credentials, query parameters, or a trailing /chat/completions or /models.",
      )
    case "insecure-url":
      return localize(
        "远程服务必须使用 HTTPS；只有本机地址（localhost、127.0.0.1、::1）可以使用 HTTP。",
        "Remote services must use HTTPS. Only loopback addresses (localhost, 127.0.0.1, ::1) may use HTTP.",
      )
    case "upstream-unavailable":
      return localize(
        "无法连接本机 OpenScience 上游服务。请确认工作区运行时已启动，然后重试。",
        "Could not reach the local OpenScience upstream service. Confirm the runtime is running, then try again.",
      )
    case "upstream-http":
      return localize(`上游服务返回错误${status}。`, `The upstream service returned an error${status}.`)
    case "upstream-invalid":
      return localize("上游服务返回了无法识别的响应。", "The upstream service returned an unrecognized response.")
    case "network":
      return localize("网络连接失败，未自动重试。", "The network request failed and was not retried.")
    case "timeout":
      return localize("请求超时，未自动重试。", "The request timed out and was not retried.")
    case "response-too-large":
      return localize("服务响应过大，已停止读取。", "The service response was too large to read further.")
    case "discovery-failed": {
      const message = cleanServerText(extra.message)
      if (message) {
        return localize(`获取模型失败${status}：${message}`, `Could not fetch models${status}: ${message}`)
      }
      return localize(
        `获取模型失败${status}。请检查地址、密钥和服务状态。`,
        `Could not fetch models${status}. Check the address, key, and service status.`,
      )
    }
    case "auth":
      return localize(
        "服务拒绝了认证（HTTP 401/403）。请检查 API 密钥，或返回上一步确认密钥是否留空。",
        "The service rejected authentication (HTTP 401/403). Check the API key, or go back and confirm whether it should be blank.",
      )
    case "quota":
      return localize(
        "服务报告了额度、余额或速率限制（HTTP 402/429）。本次没有接入模型。",
        "The service reported a quota, balance, or rate limit (HTTP 402/429). No models were connected.",
      )
    case "provider-exists": {
      const providerId = cleanServerText(extra.providerId, 80)
      if (!providerId) {
        return localize(
          "提供商 ID 已存在。本页不会覆盖已有提供商；请展开“手动模型 ID 与提供商设置”，填写一个唯一 ID。",
          "The provider ID already exists. This page will not overwrite it; open “Manual model IDs and provider settings” and enter a unique ID.",
        )
      }
      return localize(
        `提供商 ID“${providerId}”已存在。本页不会覆盖已有提供商；请展开“手动模型 ID 与提供商设置”，填写一个唯一 ID。`,
        `Provider ID "${providerId}" already exists. This page will not overwrite it; open “Manual model IDs and provider settings” and enter a unique ID.`,
      )
    }
    case "provider-rejected": {
      const message = cleanServerText(extra.message)
      if (message) {
        return localize(
          `上游拒绝了连接配置${status}：${message}`,
          `The upstream service rejected the connection${status}: ${message}`,
        )
      }
      return localize(
        `上游拒绝了连接配置${status}。请检查服务状态后重试。`,
        `The upstream service rejected the connection${status}. Check the service and try again.`,
      )
    }
    case "config-update-failed":
      return localize(
        `写入模型配置失败${status}。更改可能未完成或仅部分生效，请刷新后核对。`,
        `Writing the model configuration failed${status}. The change may be incomplete or partly applied; refresh and verify.`,
      )
    case "partial-created":
      return localize(
        "连接可能已经创建，但回滚没有完成。请刷新列表，并检查工作区设置中是否残留该连接。",
        "The connection may have been created, but rollback did not complete. Refresh the list and check the workspace settings for a leftover connection.",
      )
    case "not-managed":
      return localize(
        "只能移除由这里接入且仍存在的自定义连接。其他连接请在工作区设置中管理。",
        "Only custom connections added here and still present can be removed. Manage other connections in the workspace settings.",
      )
    case "not-found":
      return localize(
        "没有找到这个连接或模型。请刷新列表后重试。",
        "That connection or model was not found. Refresh the list and try again.",
      )
    case "efforts-unsupported":
      return localize(
        "该模型使用的适配器由上游管理推理档位，不能在这里修改档位；视觉与工具声明仍可调整。",
        "This model's adapter manages reasoning levels upstream, so they cannot be changed here; vision and tool declarations can still be changed.",
      )
    case "metadata-save-failed":
      return localize(
        "能力配置已提交，但本页状态文件写入失败。实际能力以工作区配置为准，请刷新核对。",
        "The capability change was submitted, but this page could not write its state file. The workspace configuration is authoritative; refresh to verify.",
      )
    case "metadata-cleanup-failed":
      return localize(
        "连接已移除，但本页状态文件清理失败。请刷新核对；重新使用同一地址前建议重启设置窗口。",
        "The connection was removed, but this page could not clean its state file. Refresh to verify; restart the settings window before reusing the same address.",
      )
    case "credential-unavailable":
      return localize(
        "无法取得该服务可用的 API 密钥。请检查上游连接配置。",
        "No usable API key could be obtained for this service. Check the upstream connection settings.",
      )
    case "confirmation-required":
      return localize("必须先勾选确认，才能执行该操作。", "You must tick the confirmation box before this operation can run.")
    case "plan-invalid":
      return localize("测试计划无效或已不存在，请重新生成。", "The test plan is invalid or no longer exists. Generate a new one.")
    case "plan-expired":
      return localize(
        "测试计划已过期，未发送模型请求，请重新生成。",
        "The test plan expired before any model request was sent. Generate a new one.",
      )
    case "plan-used":
      return localize("该测试计划已经执行过，不能重复使用。", "This test plan has already been used and cannot be replayed.")
    case "plan-stale":
      return localize(
        "生成计划后，模型或端点配置发生了变化；本次未发送模型请求。请重新生成计划。",
        "The model or endpoint changed after the plan was created. No model request was sent; generate a new plan.",
      )
    case "unsupported-adapter":
      return localize(
        "该模型使用上游专用适配器。本页只通过 OpenAI 兼容 /chat/completions 测试，因此未发送请求。",
        "This model uses a provider-specific adapter. This page only tests OpenAI-compatible /chat/completions, so no request was sent.",
      )
    case "no-base-url":
    case "invalid-base-url":
      return localize(
        "没有读到安全可用的自定义端点地址；本页不会发送测试请求。",
        "No safe, usable custom endpoint URL was found, so no test request was sent.",
      )
    case "busy":
      return localize("同一连接的操作正在进行，请稍后重试。", "Another operation for this connection is already running. Try again shortly.")
    case "storage":
      return localize(
        "应用私有目录读写失败，请检查磁盘空间和文件夹权限。",
        "The app's private folder could not be read or written. Check disk space and folder permissions.",
      )
    case "unknown-action":
      return localize("当前设置进程不支持该操作。", "This settings process does not support that action.")
    default:
      return localize("操作未完成，请检查输入后重试。", "The operation did not complete. Check the inputs and try again.")
  }
}

function resultFailureMessage(result, error, localize) {
  if (result && typeof result.code === "string") {
    return failureMessage(result.code, result, localize)
  }
  if (error) {
    const detail = cleanServerText(error && typeof error.message === "string" ? error.message : String(error || ""), 200)
    if (detail) {
      return localize(`设置进程调用失败：${detail}`, `The settings request failed: ${detail}`)
    }
  }
  return failureMessage("internal", {}, localize)
}

function warningMessage(code, localize) {
  if (code === "metadata-cleanup-failed") return failureMessage(code, {}, localize)
  return localize(
    "操作已生效，但刷新模型列表失败；请点击「刷新」重新读取。",
    "The change was applied, but the model list could not be refreshed. Click “Refresh” to reload it.",
  )
}

function limitFailureMessage(result, error, localize, action) {
  const code = result && typeof result.code === "string" ? result.code : ""
  const status = result && Number.isInteger(result.httpStatus) ? result.httpStatus : 0
  const statusText = httpSuffix(status, localize)
  const kept = localize(
    "已保留现有数值和手动校准，请稍后重试。",
    "Existing values and manual calibrations were kept; try again later.",
  )
  switch (code) {
    case "invalid":
    case "invalid-limits":
      return localize(
        `未保存：请输入 1 到 ${formatNumber(MAX_LIMIT_TOKENS, localize)} 之间的整数 tokens，且最大输出不能大于上下文窗口。现有数值没有更改。`,
        `Nothing was saved: enter whole numbers of tokens from 1 to ${formatNumber(MAX_LIMIT_TOKENS, localize)}, with maximum output no greater than the context window. Existing values are unchanged.`,
      )
    case "catalog-unavailable":
    case "catalog-missing":
    case "catalog-empty":
    case "catalog-failed":
    case "catalog-error":
    case "catalog-refresh-failed":
    case "catalog-unsupported":
      return localize(
        `重新读取目录失败：目录或服务暂时没有返回可用的窗口信息。${kept}`,
        `Could not reload the catalog: it did not return usable window information right now. ${kept}`,
      )
    case "network":
    case "timeout":
      return action === "save"
        ? localize(
            `连接中断${statusText}，无法确认是否保存。请刷新后核对；尚未确认的输入已保留。`,
            `The connection was interrupted${statusText}, so the save could not be confirmed. Refresh to verify; your unconfirmed input was kept.`,
          )
        : localize(
            `重新读取目录失败${statusText}：无法连接目录服务。${kept}`,
            `Could not reload the catalog${statusText}: the catalog service could not be reached. ${kept}`,
          )
    case "upstream-unavailable":
      return action === "save"
        ? localize(
            `无法确认是否保存：本机 OpenScience 服务暂时不可用。${kept}`,
            `The save could not be confirmed because the local OpenScience service is unavailable right now. ${kept}`,
          )
        : localize(
            `重新读取目录失败：本机 OpenScience 服务暂时不可用。${kept}`,
            `Could not reload the catalog: the local OpenScience service is unavailable right now. ${kept}`,
          )
    case "upstream-http":
      return action === "save"
        ? localize(
            `保存失败${statusText}：本机上游服务拒绝了这次配置写入。请稍后重试。`,
            `Could not save${statusText}: the local upstream service rejected the configuration change. Try again later.`,
          )
        : localize(
            `重新读取目录失败${statusText}：本机上游服务返回了错误。${kept}`,
            `Could not reload the catalog${statusText}: the local upstream service returned an error. ${kept}`,
          )
    case "no-base-url":
      return localize(
        `重新读取目录失败：这个连接没有可用的 API 地址。${kept}`,
        `Could not reload the catalog: this connection has no usable API address. ${kept}`,
      )
    case "insecure-url":
      return localize(
        `重新读取目录被拒绝：远程服务必须使用 HTTPS，只有本机回环地址可以使用 HTTP。${kept}`,
        `Catalog reload was refused: remote services must use HTTPS; only loopback addresses may use HTTP. ${kept}`,
      )
    case "invalid-url":
      return localize(
        `重新读取目录失败：连接的 API 地址无效。${kept}`,
        `Could not reload the catalog: the connection's API address is invalid. ${kept}`,
      )
    case "credential-unavailable":
      return localize(
        `重新读取目录需要可用的 API 密钥，但无法从当前连接取得密钥。${kept}`,
        `Reloading the catalog needs a usable API key, but none could be obtained from this connection. ${kept}`,
      )
    case "auth":
      return localize(
        `重新读取目录被拒绝${statusText}：服务不接受当前 API 密钥。${kept}`,
        `Catalog reload was rejected${statusText}: the service did not accept the current API key. ${kept}`,
      )
    case "quota":
      return localize(
        `重新读取目录被暂时限制${statusText}：服务报告额度、余额或速率限制。${kept}`,
        `Catalog reload was temporarily limited${statusText}: the service reported a quota, balance, or rate limit. ${kept}`,
      )
    case "discovery-failed":
      return localize(
        `重新读取目录失败${statusText}：服务没有返回可用的模型目录。${kept}`,
        `Could not reload the catalog${statusText}: the service did not return a usable model catalog. ${kept}`,
      )
    case "response-too-large":
      return localize(
        `重新读取目录失败：服务返回的目录过大，已停止读取。${kept}`,
        `Could not reload the catalog: the service returned an oversized catalog and reading was stopped. ${kept}`,
      )
    case "upstream-invalid":
      return action === "save"
        ? localize(
            `无法确认是否保存：上游服务返回了无法识别的响应。${kept}`,
            `The save could not be confirmed because the upstream service returned an unrecognized response. ${kept}`,
          )
        : localize(
            `重新读取目录失败：上游服务返回了无法识别的响应。${kept}`,
            `Could not reload the catalog: the upstream service returned an unrecognized response. ${kept}`,
          )
    case "config-update-failed":
      return localize(
        action === "save"
          ? `保存校准失败${statusText}：模型配置未能写入。输入已保留，请稍后重试；若不确定是否生效，请先刷新核对。`
          : `重新读取目录后写入窗口配置失败${statusText}：更改可能未完成或仅部分生效。请刷新核对后再重试。`,
        action === "save"
          ? `Could not save the calibration${statusText}: the model configuration could not be written. Your input was kept; try again later, or refresh to verify if unsure.`
          : `Window configuration could not be written after the catalog reload${statusText}. The change may be incomplete or partly applied; refresh to verify, then try again.`,
      )
    case "metadata-save-failed":
      return localize(
        "配置提交后，记录来源和手动标记失败；更改可能已部分生效。请刷新列表核对当前数值与来源，再决定是否重试。",
        "The configuration was submitted, but recording its source and manual flags failed. The change may be partly applied; refresh the list to verify values and sources before retrying.",
      )
    case "storage":
      return action === "save"
        ? localize(
            "保存校准失败：应用私有目录读写失败，请检查磁盘空间和文件夹权限。输入已保留。",
            "Could not save the calibration: the app's private folder could not be read or written. Check disk space and folder permissions. Your input was kept.",
          )
        : localize(
            `读取窗口信息失败：应用私有目录读写失败，请检查磁盘空间和文件夹权限。${kept}`,
            `Could not read window information: the app's private folder could not be read or written. Check disk space and folder permissions. ${kept}`,
          )
    case "not-found":
      return localize(
        "没有找到这个已接入的模型，可能连接或模型列表已变化。请刷新列表后重试。",
        "This connected model could not be found; the connection or model list may have changed. Refresh the list and try again.",
      )
    case "busy":
      return localize(
        "会话或模型设置正在使用中，本次未更改窗口。请等任务和排队指令结束后再试。",
        "A session or model setting is busy. Limits are unchanged. Retry when active tasks and queued instructions finish.",
      )
    default:
      return action === "save"
        ? resultFailureMessage(result, error, localize)
        : localize(
            `重新读取目录未完成：${resultFailureMessage(result, error, localize)} ${kept}`,
            `The catalog reload did not complete: ${resultFailureMessage(result, error, localize)} ${kept}`,
          )
  }
}

function limitSourceValue(source) {
  return typeof source === "string" && LIMIT_SOURCES.has(source) ? source : ""
}

function limitSourceLabel(source, localize) {
  switch (limitSourceValue(source)) {
    case "manual":
      return localize("手动校准", "Manual calibration")
    case "catalog":
      return localize("模型目录", "Model catalog")
    case "config":
      return localize("当前配置", "Current config")
    case "fallback":
      return localize("默认回退", "Default fallback")
    default:
      return localize("未记录", "Not recorded")
  }
}

function limitSourceDisplayLabel(source, known, localize) {
  if (limitSourceValue(source) === "fallback" && known !== true) {
    return localize("默认回退（未确认）", "Default fallback (unconfirmed)")
  }
  return limitSourceLabel(source, localize)
}

function limitFieldLabel(field, localize, capitalized = false) {
  if (field === "context") {
    return capitalized ? localize("上下文窗口", "Context window") : localize("上下文窗口", "context window")
  }
  return capitalized ? localize("最大输出", "Maximum output") : localize("最大输出", "maximum output")
}

function parseLimitToken(raw) {
  const text = typeof raw === "string" ? raw.trim() : ""
  if (!text) return { ok: false, reason: "required" }
  if (!/^[0-9]+$/.test(text)) return { ok: false, reason: "integer" }
  const value = Number(text)
  if (!Number.isSafeInteger(value) || value > MAX_LIMIT_TOKENS) return { ok: false, reason: "range" }
  if (value <= 0) return { ok: false, reason: "positive" }
  return { ok: true, value }
}

function limitInputMessage(reason, field, localize) {
  const label = limitFieldLabel(field, localize, false)
  if (reason === "required") {
    return localize(
      `请填写${label}，例如 128000。`,
      `Enter the ${label}, for example 128000.`,
    )
  }
  if (reason === "integer") {
    return localize(
      `请输入正整数：${label}不能包含小数、单位、千位分隔符或科学计数法。`,
      `Enter a positive whole number: the ${label} cannot contain decimals, units, separators, or scientific notation.`,
    )
  }
  if (reason === "positive") {
    return localize(
      `${label}必须大于 0，请输入正整数 tokens。`,
      `The ${label} must be greater than zero. Enter a positive whole number of tokens.`,
    )
  }
  return localize(
    `${label}超出可保存范围。请输入 1 到 ${formatNumber(MAX_LIMIT_TOKENS, localize)} 之间的整数 tokens。`,
    `The ${label} is outside the supported range. Enter a whole number of tokens from 1 to ${formatNumber(MAX_LIMIT_TOKENS, localize)}.`,
  )
}

function defaultConnectionName(localize) {
  return localize("本地转接", "Local relay")
}

function readAdvancedMode() {
  try {
    return window.localStorage.getItem(ADVANCED_STORAGE_KEY) === "1"
  } catch {
    return false
  }
}

function writeAdvancedMode(enabled) {
  try {
    window.localStorage.setItem(ADVANCED_STORAGE_KEY, enabled ? "1" : "0")
  } catch {}
}

function friendlyDiscoveryError(result, error, localize) {
  const code = result && typeof result.code === "string" ? result.code : error ? "internal" : "unknown"
  const status = result && Number.isInteger(result.httpStatus) ? result.httpStatus : 0
  if (code === "auth" || status === 401 || status === 403) {
    return localize(
      "密钥不对或已过期，请检查后重试。",
      "The API key is wrong or expired. Check it and try again.",
    )
  }
  if (code === "quota" || status === 402 || status === 429) {
    return localize(
      "服务提示额度不足或请求太频繁，请稍后重试，或检查账户余额。",
      "The service reports no remaining quota or too many requests. Check your balance or try again later.",
    )
  }
  if (code === "network" || code === "timeout") {
    return localize(
      "连不上这个地址或请求超时，请检查地址和网络后重试。",
      "Couldn't reach this address or the request timed out. Check the address and network, then try again.",
    )
  }
  if (code === "upstream-unavailable") {
    return localize(
      "本机服务暂时没准备好，请稍等片刻后重试。",
      "The local service isn't ready yet. Wait a moment and try again.",
    )
  }
  if (code === "insecure-url" || code === "invalid-url" || code === "invalid") {
    return localize(
      "这个接口地址或密钥格式不对，请检查后重试。",
      "The address or key format isn't valid. Check it and try again.",
    )
  }
  if (status === 404 || status === 405) {
    return localize(
      "这个地址没有提供模型列表。如果服务不支持 /models，可以在下方手动填写模型 ID；否则请检查地址是否正确。",
      "This address doesn't provide a model list. If the service doesn't support /models, enter model IDs manually below; otherwise check the address.",
    )
  }
  if (status >= 500) {
    return localize(
      `模型服务暂时出错（HTTP ${status}），请稍后再试，也可以在下方手动填写模型 ID。`,
      `The model service had a temporary error (HTTP ${status}). Try again later, or enter model IDs manually below.`,
    )
  }
  if (code === "discovery-failed") {
    return localize(
      "没能从这个地址读到模型列表。请检查地址和密钥；如果服务不提供 /models，可以在下方手动填写模型 ID。",
      "Couldn't read a model list from this address. Check the address and key; if it doesn't provide /models, enter model IDs manually below.",
    )
  }
  return localize(
    "没能连接到这个模型服务。请检查地址、密钥和网络后重试；也可以手动填写模型 ID。",
    "Couldn't connect to this model service. Check the address, key, and network, or enter model IDs manually.",
  )
}

function normalizeLegacyProviderName(provider, localize) {
  const rawName = typeof provider.name === "string" ? provider.name.trim() : ""
  const fallback = defaultConnectionName(localize)
  if (provider.kind === "magpie") {
    const looksLikeOldDefault =
      !rawName ||
      rawName === "喜鹊连接器" ||
      rawName === "Magpie connector" ||
      rawName === "本地转接" ||
      rawName === "Local relay"
    if (looksLikeOldDefault) return fallback
  }
  if (rawName) return rawName
  if (provider.kind === "custom" || provider.kind === "magpie") return fallback
  return provider.id || fallback
}

function providerKindLabel(provider, localize) {
  const source = typeof provider.source === "string" ? provider.source.trim() : ""
  const rawName = typeof provider.name === "string" ? provider.name.trim() : ""
  const providerName =
    rawName ||
    (typeof provider.id === "string" ? provider.id.trim() : "") ||
    localize("未命名提供商", "Unnamed provider")
  if (source === "env") {
    return localize(
      `环境变量自动检测 · ${providerName} 服务商`,
      `Detected from environment · ${providerName} provider`,
    )
  }
  if (source === "api") {
    return localize(`已授权 · ${providerName} 服务商`, `Authorized · ${providerName} provider`)
  }
  if (source === "config") {
    return localize(`配置文件 · ${providerName}`, `Config file · ${providerName}`)
  }
  if (source === "managed") return defaultConnectionName(localize)
  if (source === "local") return localize("上游本地模型", "Upstream local models")
  if (source === "unknown") return localize("上游内置提供商", "Built-in upstream provider")
  if (provider.kind === "custom" || provider.kind === "magpie") {
    return defaultConnectionName(localize)
  }
  if (provider.kind === "local") return localize("上游本地模型", "Upstream local models")
  return localize("上游内置提供商", "Built-in upstream provider")
}

function normalizeIgnoredEnvKeys(value) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  const keys = []
  for (const item of value) {
    if (typeof item !== "string") continue
    const name = cleanServerText(item, 80).trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    keys.push(name)
  }
  return keys
}

function rawModelId(model) {
  if (typeof model.modelId === "string" && model.modelId) return model.modelId
  const providerPrefix = typeof model.providerId === "string" ? `${model.providerId}/` : ""
  if (typeof model.id === "string" && providerPrefix && model.id.startsWith(providerPrefix)) {
    return model.id.slice(providerPrefix.length)
  }
  return typeof model.id === "string" ? model.id : ""
}

function modelDisplayName(model, localize) {
  const name = typeof model.name === "string" ? model.name.trim() : ""
  return name || rawModelId(model) || localize("未命名模型", "Unnamed model")
}

function isLoopbackHost(hostname) {
  const host = String(hostname || "")
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
  return host === "localhost" || host === "::1" || host === "0.0.0.0" || /^127(?:\.\d{1,3}){3}$/.test(host)
}

function inspectServiceAddress(rawValue, localize) {
  const raw = typeof rawValue === "string" ? rawValue.trim() : ""
  if (!raw) {
    return { ok: false, message: localize("请先填写服务地址。", "Enter a service address first.") }
  }
  if (raw.length > 2048 || /[\u0000-\u001f\u007f]/.test(raw)) {
    return { ok: false, message: failureMessage("invalid-url", {}, localize) }
  }
  let source = raw.replace(/\/+$/, "")
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(source)) source = `http://${source}`
  let parsed
  try {
    parsed = new URL(source)
  } catch {
    return { ok: false, message: failureMessage("invalid-url", {}, localize) }
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    /\/(?:chat\/completions|completions|responses|messages|models)\/?$/i.test(parsed.pathname)
  ) {
    return { ok: false, message: failureMessage("invalid-url", {}, localize) }
  }
  if (parsed.protocol === "http:" && !isLoopbackHost(parsed.hostname)) {
    return { ok: false, message: failureMessage("insecure-url", {}, localize) }
  }
  const pathname = parsed.pathname.replace(/\/+$/, "")
  parsed.pathname = /\/v\d+[a-z]*$/i.test(pathname) ? pathname : `${pathname || ""}/v1`
  parsed.search = ""
  parsed.hash = ""
  const normalized = parsed.href.replace(/\/+$/, "")
  if (normalized.length > 2048) {
    return { ok: false, message: failureMessage("invalid-url", {}, localize) }
  }
  return { ok: true, normalized }
}

function normalizeEfforts(text, localize) {
  const parts = String(text || "")
    .split(/[,，]+/)
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length === 0) {
    return {
      ok: false,
      message: localize(
        "请填写至少一个推理档位，或把类型改为「不使用推理档位」。",
        "Enter at least one reasoning level, or choose “No reasoning levels”.",
      ),
    }
  }
  if (parts.length > MAX_EFFORTS) {
    return {
      ok: false,
      message: localize(`最多填写 ${MAX_EFFORTS} 个推理档位。`, `Enter at most ${MAX_EFFORTS} reasoning levels.`),
    }
  }
  const values = []
  const seen = new Set()
  for (const part of parts) {
    const folded = part.toLowerCase()
    if (
      !EFFORT_PATTERN.test(part) ||
      folded === "default" ||
      folded === "standard" ||
      RESERVED_EFFORT_KEYS.has(folded)
    ) {
      return {
        ok: false,
        message: localize(
          "档位只能包含字母、数字、点、下划线和连字符，且不能使用 default 或 standard。",
          "Levels may contain letters, digits, dots, underscores, and hyphens; default and standard are not allowed.",
        ),
      }
    }
    if (seen.has(folded)) continue
    seen.add(folded)
    values.push(part)
  }
  return { ok: true, values }
}

function parseManualIds(value) {
  const ids = []
  const seen = new Set()
  if (typeof value !== "string") return ids
  for (const raw of value.split(/[\r\n,，]+/)) {
    const id = raw.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  return ids
}

function testLabel(kind, localize) {
  if (kind === "chat") return localize("基础对话", "Basic chat")
  if (kind === "tools") return localize("工具调用", "Tool calling")
  return localize("图像输入", "Image input")
}

function statusText(status, localize) {
  if (status === "supported") return localize("本次样例通过", "Sample passed")
  if (status === "rejected") return localize("本次样例被拒绝", "Sample rejected")
  return localize("无法判断", "Unknown")
}

function statusClass(status) {
  if (status === "supported") return "is-yes"
  if (status === "rejected") return "is-warn"
  return "is-unknown"
}

function reasonText(reason, localize) {
  switch (reason) {
    case "auth":
      return localize("认证被拒绝（HTTP 401/403）", "Authentication was rejected (HTTP 401/403)")
    case "quota":
      return localize("额度或速率受限（HTTP 402/429）", "Quota or rate limit (HTTP 402/429)")
    case "server":
      return localize("服务端错误（HTTP 5xx）", "Server error (HTTP 5xx)")
    case "timeout":
      return localize("请求超时；请求是否到达或计费未知", "Timed out; whether the request arrived or was billed is unknown")
    case "network":
      return localize("网络错误；请求是否到达或计费未知", "Network error; whether the request arrived or was billed is unknown")
    case "response-too-large":
      return localize("响应过大，结果未确认", "Response was too large to confirm")
    case "request-rejected":
      return localize(
        "服务以 4xx 拒绝了该固定样例；可能是不支持，也可能是参数或模型限制，不能据此断言永久不支持",
        "The service rejected this fixed sample with 4xx; it may be unsupported or a parameter/model limit, so this does not prove permanent lack of support",
      )
    case "empty-content":
      return localize("响应内容为空，无法确认", "The response content was empty, so it is unknown")
    case "unexpected-response":
      return localize("响应不含预期的 choices/message 结构", "The response lacked the expected choices/message structure")
    case "no-tool-call":
      return localize(
        "模型只返回文本、未返回工具调用；单次样例不足以判定不支持",
        "The model answered in text without a tool call; one sample cannot establish lack of support",
      )
    case "unexpected-arguments":
      return localize("返回了工具调用，但参数与固定样例不一致", "A tool call was returned, but its arguments did not match the fixed sample")
    case "unexpected-answer":
      return localize("回答与纯红色样例不一致，无法据此确认视觉能力", "The answer did not match the solid red sample, so vision cannot be confirmed")
    case "skipped-after-stop":
      return localize("前一项遇到认证、额度或服务端错误，已跳过", "Skipped after an earlier authentication, quota, or server error")
    default:
      return localize("未确认的原因", "Unconfirmed reason")
  }
}

function formatNumber(value, localize) {
  if (!Number.isFinite(value)) return "—"
  try {
    return new Intl.NumberFormat(localize("zh-CN", "en-US")).format(value)
  } catch {
    return String(value)
  }
}

function formatUsd(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—"
  if (value === 0) return "0"
  return String(Number(value.toFixed(6)))
}

function formatTimestamp(value, localize) {
  if (!value) return ""
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ""
  try {
    return new Intl.DateTimeFormat(localize("zh-CN", "en-US"), {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date)
  } catch {
    return date.toISOString()
  }
}

function sameEffortSet(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
  const normalizedLeft = left.map((value) => String(value).toLowerCase()).sort()
  const normalizedRight = right.map((value) => String(value).toLowerCase()).sort()
  return normalizedLeft.every((value, index) => value === normalizedRight[index])
}

function appendParagraphs(container, paragraphs) {
  for (const item of paragraphs) {
    if (!item) continue
    container.append(item)
  }
}

function buildLink(doc, href, text) {
  return makeElement(doc, "a", {
    text,
    attrs: { href, target: "_blank", rel: "noopener noreferrer" },
  })
}

const SVG_NS = "http://www.w3.org/2000/svg"

function createMagpieMark(doc) {
  const svg = doc.createElementNS(SVG_NS, "svg")
  svg.setAttribute("class", "models-magpie-mark-svg")
  svg.setAttribute("viewBox", "0 0 24 24")
  svg.setAttribute("fill", "none")
  svg.setAttribute("stroke", "currentColor")
  svg.setAttribute("stroke-width", "1.7")
  svg.setAttribute("stroke-linecap", "round")
  svg.setAttribute("stroke-linejoin", "round")
  svg.setAttribute("aria-hidden", "true")
  svg.setAttribute("focusable", "false")
  const path = doc.createElementNS(SVG_NS, "path")
  path.setAttribute(
    "d",
    "M3.8 17.6c3.3-.5 5.8-2 7.5-4.6 1 1.9 2.6 3.1 4.8 3.6-2.1.5-3.8 1.5-5.2 3.1-2.4-.3-4.8-.4-7.1-.3v-1.8ZM11.3 13l4.7-5.1-1 4.4",
  )
  svg.append(path)
  return svg
}

function normalizeMagpieStatus(result) {
  if (!result || typeof result !== "object" || typeof result.connected !== "boolean") return null
  return {
    ok: result.ok === true,
    connected: result.connected === true,
    count: Number.isSafeInteger(result.count) && result.count >= 0 ? result.count : 0,
    defaultModel: cleanServerText(result.defaultModel, 160),
    effort: cleanServerText(result.effort, 60),
    code: cleanServerText(result.code, 40),
    changed: result.changed === true,
  }
}

function magpieStatusView(magpie, localize) {
  const status = magpie.status
  if (magpie.busy === "status" || (!magpie.checked && !status)) {
    return {
      state: "checking",
      badge: localize("检查中…", "Checking…"),
      description: localize(
        "正在读取喜鹊接入状态；不影响手动 API 的使用。",
        "Checking Magpie connection status; manual API connections are unaffected.",
      ),
    }
  }
  if (magpie.busy === "sync") {
    return {
      state: "pending",
      badge: localize("正在同步…", "Syncing…"),
      description: localize(
        "正在同步喜鹊模型目录并刷新列表；已有手动连接与校准会保留。",
        "Syncing Magpie's model catalog and refreshing the list; existing manual connections and calibrations are kept.",
      ),
    }
  }
  if (!status) {
    return {
      state: "error",
      badge: localize("状态暂不可用", "Status unavailable"),
      description: localize(
        "暂时无法读取喜鹊状态；不影响手动连接，可点“刷新状态”重试。",
        "Could not read Magpie status right now; manual connections are unaffected. Choose Refresh status to retry.",
      ),
    }
  }
  if (status.connected && status.ok) {
    const unit = status.count === 1 ? localize("个模型", "model") : localize("个模型", "models")
    return {
      state: "connected",
      badge: localize(`已连接 · ${status.count} ${unit}`, `${status.count} ${unit} connected`),
      description: localize(
        "已检测到从喜鹊同步的连接。是否使用由你决定；已有手动连接与校准会保留。",
        "A Magpie-synced connection is available. Whether to use it is your choice; manual connections and calibrations are kept.",
      ),
    }
  }
  const code = status.code
  if (code === "isolated") {
    return {
      state: "warning",
      badge: localize("隔离环境", "Isolated profile"),
      description: localize(
        "当前未读取本机喜鹊目录；可按管理说明按需配置，手动 API 不受影响。",
        "This isolated profile did not read your local Magpie directory. Use the management guide if needed; manual API connections are unaffected.",
      ),
    }
  }
  if (code === "invalid") {
    return {
      state: "warning",
      badge: localize("配置需检查", "Check configuration"),
      description: localize(
        "喜鹊配置需要检查，当前未同步模型；手动连接与校准不受影响。",
        "Magpie configuration needs attention, so no models are synced. Manual connections and calibrations are unaffected.",
      ),
    }
  }
  if (code === "conflict") {
    return {
      state: "warning",
      badge: localize("存在冲突", "Conflict detected"),
      description: localize(
        "检测到配置冲突，未覆盖现有连接；请查看管理说明，手动 API 不受影响。",
        "A configuration conflict was detected and existing connections were not overwritten. Review the management guide; manual API connections are unaffected.",
      ),
    }
  }
  if (code === "busy") {
    return {
      state: "pending",
      badge: localize("等待空闲", "Pending"),
      description: localize(
        "工作区空闲后会继续同步，不会中断当前任务。",
        "Sync will resume when the workspace is idle. Your current task can continue.",
      ),
    }
  }
  if (code === "disconnected") {
    return {
      state: "idle",
      badge: localize("未连接", "Not connected"),
      description: localize(
        "已在喜鹊配置模型？打开接入开关即可同步，不用再填密钥。",
        "Already use Magpie? Turn on the connection to sync models without re-entering keys.",
      ),
    }
  }
  if (code === "failed" || !status.ok) {
    return {
      state: "error",
      badge: localize("同步暂不可用", "Sync unavailable"),
      description: localize(
        "暂时无法读取或同步喜鹊配置；手动连接与校准不受影响，可稍后重试。",
        "Magpie configuration could not be read or synced right now. Manual connections and calibrations are unaffected; try again later.",
      ),
    }
  }
  if (status.ok) {
    return {
      state: "idle",
      badge: localize("未连接", "Not connected"),
      description: localize(
        "尚未检测到已启用的喜鹊接入。装好插件后可点“刷新状态”或“同步到工作区”。",
        "No enabled Magpie connection was detected. After enabling the plugin, choose Refresh status or Sync to workspace.",
      ),
    }
  }
  return {
    state: "idle",
    badge: localize("未连接", "Not connected"),
    description: localize(
      "尚未检测到已启用的喜鹊接入；手动 API 仍可照常使用。",
      "No enabled Magpie connection was detected; manual API connections remain available.",
    ),
  }
}

function magpieCodeNotice(code, localize) {
  switch (code) {
    case "disconnected":
      return {
        tone: "warning",
        text: localize(
          "尚未检测到已启用的喜鹊接入，没有模型可同步；可获取插件或查看管理说明。",
          "No enabled Magpie connection was detected, so there were no models to sync. Get the plugin or review the management guide.",
        ),
      }
    case "isolated":
      return {
        tone: "warning",
        text: localize(
          "当前为隔离环境，未读取或同步本机喜鹊目录；可按管理说明按需配置。",
          "This is an isolated profile, so the local Magpie directory was not read or synced. Use the management guide if needed.",
        ),
      }
    case "invalid":
      return {
        tone: "error",
        text: localize(
          "喜鹊配置需要检查，本次未改动任何模型；请修正配置后重试。",
          "Magpie configuration needs attention and no models were changed. Fix the configuration and try again.",
        ),
      }
    case "conflict":
      return {
        tone: "warning",
        text: localize(
          "检测到配置冲突，本次未覆盖任何连接；请查看管理说明，手动 API 不受影响。",
          "A configuration conflict was detected and no connections were overwritten. Review the management guide; manual API connections are unaffected.",
        ),
      }
    case "busy":
      return {
        tone: "warning",
        text: localize(
          "喜鹊正在处理其他同步，请稍后再试。",
          "Magpie is handling another sync. Try again shortly.",
        ),
      }
    case "failed":
      return {
        tone: "error",
        text: localize(
          "本次同步未完成，请稍后重试；手动连接与校准不受影响。",
          "This sync did not complete. Try again shortly; manual connections and calibrations are unchanged.",
        ),
      }
    default:
      return {
        tone: "error",
        text: localize(
          "操作未完成，请稍后重试；手动连接与校准不受影响。",
          "The action did not complete. Try again shortly; manual connections and calibrations are unchanged.",
        ),
      }
  }
}

function appendOfficialServiceCopy(doc, container, localize) {
  const paragraph = makeElement(doc, "p", {
    className: "models-service-copy",
    text: localize(
      "Ace 由 OpenScience 原作者 Synthetic Sciences 独立运营。使用时需登录其账号、充值并按量付费，请求会经其服务器转发。本项目与运营方无隶属、合作或利益关系，不参与收费或分成。是否使用和付费由你决定。",
      "Synthetic Sciences, the original authors of OpenScience, operates Ace independently. It uses an account and a prepaid wallet, routes requests through its servers and charges by usage. This project has no affiliation or financial relationship with the operator and receives no share of payments. You decide whether to use or pay for Ace.",
    ),
  })
  paragraph.append(
    doc.createTextNode(localize("", " ")),
    doc.createTextNode(localize("〔", "[")),
    buildLink(doc, OFFICIAL_SERVICE_GUIDE, localize("了解如何启用 Ace", "How to enable Ace")),
    doc.createTextNode(localize("〕", "]")),
  )
  const enableNote = makeElement(doc, "p", {
    className: "models-enable-note",
    text: localize(
      "如需使用，请先在「桌面设置 → 高级选项」打开「显示上游账号与托管服务」，并按提示重启工作区窗口。",
      "To use it, first turn on “Show upstream accounts and hosted services” in Desktop → Advanced options, then restart the workspace window when prompted.",
    ),
  })
  container.append(paragraph, enableNote)
}

export async function render(root, ctx) {
  const doc = root.ownerDocument || document
  const localize = (zh, en) => (ctx.zh ? zh : en)
  const alive = () => page.isConnected

  const state = {
    data: null,
    loaded: false,
    loading: true,
    loadError: "",
    refreshError: "",
    loadSeq: 0,
    discoverySeq: 0,
    advanced: readAdvancedMode(),
    formOpen: false,
    expandedModelLists: new Set(),
    editingProviderId: "",
    editingModelId: "",
    capabilityOpenId: "",
    limitsOpenId: "",
    limitsBusy: null,
    limitsDraft: null,
    limitsErrors: { context: "", output: "" },
    limitsNotice: null,
    removingProviderId: "",
    removeConfirmId: "",
    listNotice: null,
    focusAfter: null,
    alternativeBusy: "",
    alternativeNotice: null,
    magpie: {
      checked: false,
      status: null,
      busy: "",
      notice: null,
      seq: 0,
    },
    aceOpen: false,
    testOpenIds: new Set(),
    testSelections: new Map(),
    testPlans: new Map(),
    testResults: new Map(),
    testErrors: new Map(),
    testBusyModelId: "",
    wizard: {
      address: "",
      key: "",
      revealKey: false,
      addressError: "",
      keyError: "",
      discovery: null,
      discovering: false,
      discoveryError: "",
      selection: new Map(),
      connectionName: defaultConnectionName(localize),
      manualIdsText: "",
      providerId: "",
      contextLimit: "",
      manualOpen: false,
      manualMode: false,
      forceProviderSettings: false,
      saving: false,
      saveError: "",
    },
  }

  function hasDraft() {
    if (!alive() || !state.loaded) return false
    if (hasConnectedModels() && !state.formOpen) return false
    const wizard = state.wizard
    return Boolean(wizard.address.trim() || wizard.key || wizard.manualIdsText.trim() ||
      wizard.providerId.trim() || wizard.contextLimit || wizard.connectionName !== defaultConnectionName(localize))
  }

  function confirmDiscardDraft() {
    if (!hasDraft()) return true
    return window.confirm(localize(
      "接入模型的表单里还有未保存的内容。离开后会丢弃这些输入（包括已填写的密钥），不会保存草稿。确定放弃并离开吗？",
      "The model connection form has unsaved input. If you leave, it will be discarded, including any key you entered; no draft will be saved. Discard it and leave?",
    ))
  }

  if (typeof ctx.beforeLeave === "function") ctx.beforeLeave(confirmDiscardDraft, hasDraft)

  function findByData(container, attribute, value) {
    if (!container) return null
    for (const node of container.querySelectorAll(`[${attribute}]`)) {
      if (node.getAttribute(attribute) === value) return node
    }
    return null
  }

  function focusSoon(callback) {
    window.setTimeout(() => {
      if (!alive()) return
      callback()
    }, 0)
  }

  function applyFocus(target) {
    if (!target) return
    focusSoon(() => {
      let node = null
      if (target.type === "provider-heading") {
        node = findByData(providerRegion, "data-provider-heading", target.id)
      } else if (target.type === "rename") {
        node =
          target.kind === "provider"
            ? findByData(providerRegion, "data-rename-provider", target.id)
            : findByData(providerRegion, "data-rename-model", target.id)
      } else if (target.type === "provider-name-input") {
        node = findByData(providerRegion, "data-provider-name-input", target.id)
      } else if (target.type === "model-name-input") {
        node = findByData(providerRegion, "data-model-name-input", target.id)
      } else if (target.type === "manual-models") {
        node = findByData(wizardHost, "data-manual-models", "true")
      } else if (target.type === "manual-provider") {
        node = findByData(wizardHost, "data-manual-provider", "true")
      } else if (target.type === "manual-context") {
        node = findByData(wizardHost, "data-manual-context", "true")
      } else if (target.type === "save") {
        node = findByData(wizardHost, "data-wizard-save", "true")
      } else if (target.type === "capability") {
        node = findByData(providerRegion, "data-capability-toggle", target.id)
      } else if (target.type === "limits-toggle") {
        node = findByData(providerRegion, "data-limits-toggle", target.id)
      } else if (target.type === "limits-status") {
        node = findByData(providerRegion, "data-limits-status", target.id)
      } else if (target.type === "limits-context") {
        node = findByData(providerRegion, "data-limits-context", target.id)
      } else if (target.type === "limits-output") {
        node = findByData(providerRegion, "data-limits-output", target.id)
      } else if (target.type === "address") {
        node = findByData(wizardHost, "data-models-address", "true")
      } else if (target.type === "key") {
        node = findByData(wizardHost, "data-models-key", "true")
      } else if (target.type === "select-all") {
        node = findByData(wizardHost, "data-wizard-select-all", "true")
      } else if (target.type === "model-choice") {
        node = wizardHost.querySelector("[data-model-choice]")
      }
      if (node && typeof node.focus === "function") node.focus()
    })
  }

  const page = makeElement(doc, "div", { className: "models-page" })

  const refreshButton = button(
    doc,
    localize("刷新", "Refresh"),
    "button ghost models-refresh-button",
    () => {
      void loadOverview({ quiet: true, clearNotice: true })
      void loadMagpieStatus()
    },
  )
  const advancedSwitch = makeElement(
    doc,
    "button",
    {
      className: "models-advanced-toggle",
      attrs: {
        type: "button",
        role: "switch",
        "aria-checked": state.advanced ? "true" : "false",
        "data-action": "advanced-toggle",
      },
      on: { click: () => toggleAdvancedMode() },
    },
    makeElement(doc, "span", {
      className: "models-advanced-label",
      text: localize("高级模式", "Advanced mode"),
    }),
    makeElement(
      doc,
      "span",
      { className: "models-switch-track", attrs: { "aria-hidden": "true" } },
      makeElement(doc, "span", { className: "models-switch-thumb" }),
    ),
  )
  advancedSwitch.setAttribute("aria-controls", "models-advanced-region")
  const heroDescription = makeElement(doc, "p", {
    text: localize(
      "模型由你主动接入：可自行填写 API，也可使用已有服务商订阅或本地服务。",
      "Connect models on your terms: enter an API yourself, or use a provider subscription you already have or a local service.",
    ),
  })
  const header = makeElement(
    doc,
    "header",
    { className: "models-hero" },
    makeElement(
      doc,
      "div",
      { className: "models-hero-copy" },
      makeElement(doc, "h2", { text: localize("模型与推理", "Models & reasoning") }),
      heroDescription,
    ),
    makeElement(doc, "div", { className: "models-hero-actions" }, advancedSwitch, refreshButton),
  )

  const magpieBadge = makeElement(doc, "span", {
    className: "models-magpie-badge",
    attrs: { "data-magpie-badge": "true", "aria-live": "polite" },
  })
  const magpieDescription = makeElement(doc, "p", { className: "models-magpie-desc" })
  const magpieDefaultValue = makeElement(doc, "dd", {
    attrs: { "data-magpie-default": "true" },
  })
  const magpieEffortValue = makeElement(doc, "dd", {
    attrs: { "data-magpie-effort": "true" },
  })
  const magpieEffortRow = makeElement(
    doc,
    "div",
    { className: "models-magpie-fact", attrs: { "data-magpie-effort-row": "true" } },
    makeElement(doc, "dt", { text: localize("默认推理档位", "Default reasoning effort") }),
    magpieEffortValue,
  )
  const magpieFacts = makeElement(
    doc,
    "dl",
    { className: "models-magpie-facts", attrs: { "data-magpie-facts": "true" } },
    makeElement(
      doc,
      "div",
      { className: "models-magpie-fact" },
      makeElement(doc, "dt", { text: localize("默认模型", "Default model") }),
      magpieDefaultValue,
    ),
    magpieEffortRow,
  )
  const magpieNotice = makeElement(doc, "p", {
    className: "models-magpie-notice",
    attrs: {
      "data-magpie-notice": "true",
      role: "status",
      "aria-live": "polite",
      hidden: true,
    },
  })
  const magpieSyncButton = button(
    doc,
    localize("同步到工作区", "Sync to workspace"),
    "button models-magpie-sync-button",
    () => void syncMagpie(),
    { dataAction: "magpie-sync" },
  )
  const magpiePluginButton = button(
    doc,
    localize("获取插件", "Get plugin"),
    "button models-small-button models-magpie-plugin-button",
    () => void openMagpiePlugin(),
    { dataAction: "magpie-plugin" },
  )
  const magpieManageButton = button(
    doc,
    localize("打开管理说明", "Open management guide"),
    "link-button models-magpie-link",
    () => void openMagpieManage(),
    { dataAction: "magpie-manage" },
  )
  const magpieStatusButton = button(
    doc,
    localize("刷新状态", "Refresh status"),
    "link-button models-magpie-link",
    () => void loadMagpieStatus(),
    { dataAction: "magpie-status" },
  )
  const magpieGuideLinkLine = makeElement(doc, "p", {
    className: "models-magpie-help-note",
    attrs: { "data-magpie-guide-link": "true", hidden: true },
  })
  const magpieGuide = makeElement(
    doc,
    "details",
    { className: "models-magpie-guide" },
    makeElement(doc, "summary", {
      text: localize("接入教程与管理说明", "Setup & management"),
    }),
    makeElement(
      doc,
      "div",
      { className: "models-magpie-guide-body" },
      makeElement(
        doc,
        "ol",
        { className: "models-magpie-steps" },
        makeElement(doc, "li", {
          text: localize(
            "先在电脑上启动 SciNexus 科研枢纽（新版工作台），并保持运行。",
            "Start SciNexus (the research workbench) first and keep it running.",
          ),
        }),
        makeElement(doc, "li", {
          text: localize(
            "打开喜鹊，在「插件」页选择添加本地插件文件夹，指向 SciNexus 科研枢纽的喜鹊插件文件夹（包含 package.json 的目录）。",
            "Open Magpie, go to its Plugins page, and add the local plugin folder for SciNexus (the folder containing package.json).",
          ),
        }),
        makeElement(doc, "li", {
          text: localize(
            `在喜鹊的「Agent」页刷新，找到「${PLUGIN_DISPLAY_NAME}」并打开开关，选择默认模型。支持推理档位时可以按需选择。`,
            `Refresh Magpie’s Agents page, find “${PLUGIN_DISPLAY_NAME}”, turn on the switch, and choose a default model and, if supported, a reasoning effort.`,
          ),
        }),
        makeElement(doc, "li", {
          text: localize(
            "回到本页查看已连接的模型。若列表未更新，点「同步到工作区」。手动 API 仍可独立使用。",
            "Check the connected models here. If the list is stale, choose Sync to workspace. Manual API connections remain independent.",
          ),
        }),
      ),
      magpieGuideLinkLine,
      makeElement(doc, "p", {
        className: "models-magpie-help-note",
        text: localize(
          "同步只更新喜鹊连接，不会删除或改动你手动接入的模型与校准。新对话可使用默认模型与档位，已有对话保持原选择；自动同步与默认项可在喜鹊中按需调整，是否使用喜鹊完全由你决定。",
          "Syncing only updates the Magpie connection and does not delete or change manually connected models or calibrations. New conversations can use the default model and effort while existing ones keep their selections; auto-sync and defaults can be adjusted in Magpie, and using Magpie is optional.",
        ),
      }),
    ),
  )
  const magpiePanel = makeElement(
    doc,
    "section",
    {
      className: "models-magpie",
      attrs: {
        "data-magpie-panel": "true",
        "aria-label": localize("喜鹊接入（可选）", "Magpie connection (optional)"),
      },
    },
    makeElement(
      doc,
      "div",
      { className: "models-magpie-head" },
      makeElement(
        doc,
        "span",
        { className: "models-magpie-mark", attrs: { "aria-hidden": "true" } },
        createMagpieMark(doc),
      ),
      makeElement(
        doc,
        "div",
        { className: "models-magpie-heading" },
        makeElement(
          doc,
          "div",
          { className: "models-magpie-title-row" },
          makeElement(doc, "h3", {
            className: "models-magpie-title",
            text: localize("喜鹊接入", "Magpie connection"),
          }),
          makeElement(doc, "span", {
            className: "models-magpie-optional",
            text: localize("可选", "Optional"),
          }),
        ),
        magpieDescription,
      ),
      magpieBadge,
    ),
    magpieFacts,
    makeElement(
      doc,
      "div",
      { className: "models-magpie-actions" },
      magpieSyncButton,
      magpiePluginButton,
      magpieManageButton,
      magpieStatusButton,
    ),
    magpieNotice,
    magpieGuide,
  )

  function renderMagpiePanel() {
    const magpie = state.magpie
    const info = magpieStatusView(magpie, localize)
    const status = magpie.status
    const connected = Boolean(status?.connected)
    const busy = magpie.busy
    const lock = Boolean(busy)
    magpiePanel.dataset.magpieState = info.state
    magpiePanel.dataset.magpieConnected = connected ? "true" : "false"
    magpiePanel.dataset.magpieCount = String(connected ? status.count : 0)
    magpiePanel.dataset.magpieStatus = status
      ? status.code || (connected ? "connected" : "disconnected")
      : magpie.checked
        ? "unavailable"
        : "checking"
    magpiePanel.dataset.magpieBusy = busy || "idle"
    magpiePanel.setAttribute("aria-busy", lock ? "true" : "false")
    magpieBadge.textContent = info.badge
    magpieDescription.textContent = info.description
    magpieFacts.hidden = !connected
    if (connected) {
      magpieDefaultValue.textContent = status.defaultModel || localize("未指定", "Not set")
      magpieEffortRow.hidden = !status.effort
      magpieEffortValue.textContent = status.effort
    } else {
      magpieEffortRow.hidden = true
      magpieEffortValue.textContent = ""
    }
    const notice = magpie.notice
    magpieNotice.hidden = !notice
    magpieNotice.textContent = notice?.text || ""
    if (notice) {
      magpieNotice.dataset.tone = notice.tone
      magpieNotice.setAttribute("role", notice.tone === "error" ? "alert" : "status")
    } else {
      delete magpieNotice.dataset.tone
      magpieNotice.setAttribute("role", "status")
    }
    magpieSyncButton.textContent =
      busy === "sync" ? localize("正在同步…", "Syncing…") : localize("同步到工作区", "Sync to workspace")
    magpiePluginButton.textContent =
      busy === "plugin" ? localize("正在打开…", "Opening…") : localize("获取插件", "Get plugin")
    magpieManageButton.textContent =
      busy === "manage" ? localize("正在打开…", "Opening…") : localize("打开管理说明", "Open management guide")
    magpieStatusButton.textContent =
      busy === "status" ? localize("检查中…", "Checking…") : localize("刷新状态", "Refresh status")
    magpieSyncButton.disabled = lock
    magpiePluginButton.hidden = connected
    magpieStatusButton.hidden = info.state === "idle" || connected
    magpiePluginButton.disabled = lock
    magpieManageButton.disabled = lock
    magpieStatusButton.disabled = lock
    for (const [node, active] of [
      [magpieSyncButton, busy === "sync"],
      [magpiePluginButton, busy === "plugin"],
      [magpieManageButton, busy === "manage"],
      [magpieStatusButton, busy === "status"],
    ]) {
      if (active) node.setAttribute("aria-busy", "true")
      else node.removeAttribute("aria-busy")
    }
  }

  const summaryText = makeElement(doc, "p", { className: "models-summary-text" })
  const listNotice = makeElement(doc, "div", {
    className: "models-list-notice",
    attrs: { hidden: true },
  })
  const envNotice = makeElement(doc, "div", {
    className: "models-env-notice",
    attrs: { hidden: true },
  })
  const providerRegion = makeElement(doc, "div", { className: "models-providers" })
  const connectedHead = makeElement(
    doc,
    "div",
    { className: "models-section-head" },
    makeElement(
      doc,
      "div",
      { className: "models-section-title" },
      makeElement(doc, "h3", {
        text: localize("已接入的模型", "Connected models"),
        attrs: { id: "models-connected-title" },
      }),
      summaryText,
    ),
  )
  const envNoticeSlot = makeElement(doc, "div", { className: "models-env-slot" })
  const addModelButton = button(
    doc,
    localize("+ 接入新模型", "+ Connect a new model"),
    "button models-add-model-button",
    () => {
      const wizard = state.wizard
      if (wizard.saving) return
      if (state.formOpen && !confirmDiscardDraft()) return
      state.formOpen = !state.formOpen
      if (!state.formOpen) resetWizard()
      renderWizard()
      if (state.formOpen) applyFocus({ type: "address" })
    },
    {
      expanded: state.formOpen,
      controls: "models-wizard",
      dataAction: "add-model",
    },
  )
  addModelButton.hidden = true
  const addModelSlot = makeElement(doc, "div", { className: "models-add-model-slot" }, addModelButton)
  const connectedSection = makeElement(
    doc,
    "section",
    { className: "models-connected", attrs: { "aria-labelledby": "models-connected-title" } },
    connectedHead,
    envNoticeSlot,
    listNotice,
    providerRegion,
    addModelSlot,
  )

  function renderIgnoredEnvNotice(value) {
    const keys = normalizeIgnoredEnvKeys(value)
    if (keys.length === 0) {
      envNotice.replaceChildren()
      envNotice.hidden = true
      return
    }
    const shown = keys.slice(0, 5)
    const text = makeElement(doc, "p", { className: "models-env-notice-text" })
    text.append(doc.createTextNode(localize("检测到环境变量中有模型密钥（", "Model keys in environment variables (")))
    shown.forEach((name, index) => {
      if (index > 0) text.append(doc.createTextNode(localize("、", ", ")))
      text.append(makeElement(doc, "code", { text: name }))
    })
    if (keys.length > shown.length) {
      text.append(doc.createTextNode(localize(" 等", ", and others")))
    }
    text.append(
      doc.createTextNode(
        localize(
          "），默认不读取。可在「桌面设置 → 高级选项」打开。",
          "). Not read by default. Enable reading in Desktop → Advanced options if needed.",
        ),
      ),
    )
    const link = button(
      doc,
      localize("前往桌面设置", "Open Desktop"),
      "link-button models-action-link models-env-link",
      () => ctx.go("desktop"),
      { dataAction: "open-desktop-settings" },
    )
    envNotice.replaceChildren(text, link)
    envNotice.hidden = false
  }

  function setNotice(node, tone, text) {
    node.className = `notice models-list-notice${tone && tone !== "info" ? ` ${tone}` : ""}`
    node.replaceChildren(makeElement(doc, "span", { text }))
    node.hidden = false
    node.setAttribute("role", tone === "error" ? "alert" : "status")
  }

  function clearNotice(node) {
    node.replaceChildren()
    node.hidden = true
  }

  function hasConnectedModels() {
    const data = state.data
    const providers = Array.isArray(data?.providers) ? data.providers : []
    const models = Array.isArray(data?.models) ? data.models : []
    return state.loaded && providers.length > 0 && models.length > 0
  }

  function renderProviderRegion() {
    const data = state.data
    const providers = Array.isArray(data?.providers) ? data.providers : []
    const models = Array.isArray(data?.models) ? data.models : []
    refreshButton.disabled = state.loading || Boolean(state.limitsBusy)
    advancedSwitch.disabled = Boolean(state.limitsBusy)
    refreshButton.setAttribute("aria-busy", state.loading ? "true" : "false")
    refreshButton.textContent = state.loading
      ? localize("正在刷新…", "Refreshing…")
      : localize("刷新", "Refresh")

    if (state.loaded) {
      summaryText.textContent = localize(
        `已接入 ${providers.length} 个连接 · ${models.length} 个模型`,
        `${providers.length} ${providers.length === 1 ? "connection" : "connections"} · ${models.length} ${models.length === 1 ? "model" : "models"} connected`,
      )
    } else if (state.loading) {
      summaryText.textContent = localize("正在读取已接入的连接…", "Loading connected models…")
    } else {
      summaryText.textContent = localize("暂时无法读取模型列表", "The model list is unavailable")
    }
    if (state.loaded && hasConnectedModels()) {
      heroDescription.textContent = localize(
        "模型已接入，可以在这里查看已连接的模型。需要时可在下方接入更多模型或选择其他接入方式。",
        "Models are connected. Review them here, and connect more or choose another way to connect below when needed.",
      )
    } else if (state.loaded) {
      heroDescription.textContent = localize(
        "还没有接入模型。可以在下方自行填写 API 地址和密钥，也可以使用已有服务商订阅或本地服务。",
        "No models are connected yet. Enter an API address and key yourself below, or use a provider subscription you already have or a local service.",
      )
    } else if (!state.loading && state.loadError) {
      heroDescription.textContent = localize(
        "模型由你主动接入：可自行填写 API，也可使用已有服务商订阅或本地服务。",
        "Connect models on your terms: enter an API yourself, or use a provider subscription you already have or a local service.",
      )
    }
    alternativesPanel.hidden = !state.loaded
    relayGuide.hidden = !state.loaded
    renderIgnoredEnvNotice(state.loaded ? data?.ignoredEnvKeys : [])

    if (state.refreshError) {
      setNotice(listNotice, "error", state.refreshError)
    } else if (state.listNotice?.text) {
      setNotice(listNotice, state.listNotice.tone || "success", state.listNotice.text)
    } else {
      clearNotice(listNotice)
    }

    providerRegion.replaceChildren()

    if (!state.loaded && (state.loading || !state.loadError)) {
      const loadingCard = makeElement(
        doc,
        "div",
        {
          className: "models-state models-loading",
          attrs: { role: "status", "aria-live": "polite" },
        },
        makeElement(doc, "span", {
          className: "models-spinner",
          attrs: { "aria-hidden": "true" },
        }),
        makeElement(doc, "span", {
          text: localize("正在读取已接入的模型…", "Loading connected models…"),
        }),
      )
      providerRegion.append(loadingCard)
      connectedSection.hidden = false
      connectedHead.hidden = true
      addModelButton.hidden = true
      envNoticeSlot.append(envNotice)
      wizardSection.hidden = true
      return
    }

    if (!state.loaded && state.loadError) {
      const retry = button(
        doc,
        localize("重试", "Try again"),
        "button models-small-button",
        () => void loadOverview(),
      )
      providerRegion.append(
        makeElement(
          doc,
          "div",
          { className: "models-state models-state-error", attrs: { role: "alert" } },
          makeElement(doc, "h3", { text: localize("无法读取已接入的模型", "Could not load connected models") }),
          makeElement(doc, "p", { text: state.loadError }),
          retry,
        ),
      )
      connectedSection.hidden = false
      connectedHead.hidden = true
      addModelButton.hidden = true
      envNoticeSlot.append(envNotice)
      wizardSection.hidden = true
      return
    }

    const providerMap = new Map()
    for (const provider of providers) {
      if (!provider || typeof provider.id !== "string") continue
      providerMap.set(provider.id, provider)
    }
    for (const model of models) {
      if (!model || typeof model.providerId !== "string" || providerMap.has(model.providerId)) continue
      providerMap.set(model.providerId, {
        id: model.providerId,
        name: model.providerName || model.providerId,
        baseURL: model.baseURL || "",
        kind: model.kind || "upstream",
        managed: model.managed === true,
        removable: model.removable === true,
        modelCount: 0,
      })
    }
    const effectiveProviders = [...providerMap.values()]

    if (models.length === 0 || effectiveProviders.length === 0) {
      connectedSection.hidden = true
      wizardEnvSlot.append(envNotice)
      renderWizard()
      return
    }

    connectedSection.hidden = false
    connectedHead.hidden = false
    envNoticeSlot.append(envNotice)
    for (const provider of effectiveProviders) {
      const providerModels = models.filter((model) => model.providerId === provider.id)
      if (providerModels.length === 0) continue
      providerRegion.append(buildProviderCard(provider, providerModels))
    }
    renderWizard()
  }

  function createRenameForm(kind, provider, model) {
    const isProvider = kind === "provider"
    const inputId = nextId(isProvider ? "provider-name" : "model-name")
    const initialName = isProvider
      ? normalizeLegacyProviderName(provider, localize)
      : modelDisplayName(model, localize)
    const placeholder = isProvider ? defaultConnectionName(localize) : rawModelId(model)
    const labelText = isProvider
      ? localize("连接名", "Connection name")
      : localize("模型备注名", "Model display name")
    const input = makeElement(
      doc,
      "input",
      {
        props: {
          id: inputId,
          type: "text",
          value: initialName,
          maxLength: 120,
          autocomplete: "off",
          spellcheck: false,
          placeholder,
        },
        attrs: isProvider
          ? { "data-provider-name-input": provider.id }
          : { "data-model-name-input": model.id },
      },
    )
    const label = makeElement(doc, "label", {
      text: labelText,
      className: "sr-only",
      attrs: { for: inputId },
    })
    const saveButton = makeElement(doc, "button", {
      className: "button primary models-small-button",
      text: localize("保存", "Save"),
      props: { type: "submit" },
    })
    const cancelButton = button(
      doc,
      localize("取消", "Cancel"),
      "button ghost models-small-button",
      () => {
        if (isProvider) {
          state.editingProviderId = ""
          state.focusAfter = { type: "rename", kind: "provider", id: provider.id }
        } else {
          state.editingModelId = ""
          state.focusAfter = { type: "rename", kind: "model", id: model.id }
        }
        renderProviderRegion()
        applyFocus(state.focusAfter)
        state.focusAfter = null
      },
    )
    const errorNode = makeElement(doc, "p", {
      className: "inline-error models-rename-error",
      attrs: { role: "alert", hidden: true },
    })
    const form = makeElement(
      doc,
      "form",
      {
        className: "models-rename-form",
        attrs: { novalidate: true },
        on: {
          submit: (event) => {
            event.preventDefault()
            void submitRename()
          },
          keydown: (event) => {
            if (event.key === "Escape") {
              event.preventDefault()
              cancelButton.click()
            }
          },
        },
      },
      label,
      makeElement(doc, "div", { className: "models-rename-row" }, input, saveButton, cancelButton),
      errorNode,
    )
    let busy = false

    async function submitRename() {
      if (busy) return
      busy = true
      errorNode.hidden = true
      saveButton.disabled = true
      cancelButton.disabled = true
      input.disabled = true
      const originalLabel = saveButton.textContent
      saveButton.textContent = localize("正在保存…", "Saving…")
      form.setAttribute("aria-busy", "true")
      const requestedName = input.value.trim()
      let result
      let thrown
      try {
        result = await ctx.invoke(
          "models.rename",
          isProvider
            ? { providerId: provider.id, name: requestedName }
            : { providerId: model.providerId, modelId: rawModelId(model), name: requestedName },
        )
      } catch (error) {
        thrown = error
      }
      if (!alive()) return
      if (result?.ok === true) {
        const finalName =
          typeof result.name === "string" && result.name.trim()
            ? result.name.trim()
            : requestedName || placeholder
        let successText = ""
        let focusTarget = null
        if (isProvider) {
          const targetProvider = state.data.providers.find((item) => item.id === provider.id)
          if (targetProvider) targetProvider.name = finalName
          for (const item of state.data.models) {
            if (item.providerId === provider.id) item.providerName = finalName
          }
          state.editingProviderId = ""
          focusTarget = { type: "rename", kind: "provider", id: provider.id }
          successText = localize(`连接已改名为「${finalName}」。`, `Connection renamed to “${finalName}”.`)
        } else {
          const targetModel = state.data.models.find((item) => item.id === model.id)
          if (targetModel) targetModel.name = finalName
          state.editingModelId = ""
          focusTarget = { type: "rename", kind: "model", id: model.id }
          successText = localize(`模型备注名已改为「${finalName}」。`, `Model display name changed to “${finalName}”.`)
        }
        const warning = result.warning ? warningMessage(result.warning, localize) : ""
        state.listNotice = { tone: warning ? "info" : "success", text: warning ? `${successText} ${warning}` : successText }
        renderProviderRegion()
        ctx.notify(state.listNotice.text)
        await loadOverview({ quiet: true, focusAfter: focusTarget })
        return
      }
      busy = false
      saveButton.disabled = false
      cancelButton.disabled = false
      input.disabled = false
      saveButton.textContent = originalLabel
      form.removeAttribute("aria-busy")
      errorNode.textContent = resultFailureMessage(result, thrown, localize)
      errorNode.hidden = false
      input.focus()
      input.select()
    }

    return form
  }

  function buildCapabilityTags(model) {
    const tags = []
    function addTag(text, tone) {
      tags.push(makeElement(doc, "span", { className: `models-tag ${tone}`, text }))
    }
    if (model.visionKnown === true) {
      addTag(
        model.vision === true
          ? localize("视觉：支持", "Vision: supported")
          : localize("视觉：不支持", "Vision: unsupported"),
        model.vision === true ? "is-yes" : "is-no",
      )
    } else {
      addTag(localize("视觉：未知", "Vision: unknown"), "is-unknown")
    }
    if (model.toolsKnown === true) {
      addTag(
        model.tools === true
          ? localize("工具调用：支持", "Tool calls: supported")
          : localize("工具调用：不支持", "Tool calls: unsupported"),
        model.tools === true ? "is-yes" : "is-no",
      )
    } else {
      addTag(localize("工具调用：未知", "Tool calls: unknown"), "is-unknown")
    }
    if (model.effortsKnown === true) {
      const efforts = Array.isArray(model.efforts) ? model.efforts.filter((item) => typeof item === "string" && item.trim()) : []
      if (efforts.length > 0) {
        addTag(
          localize(`推理档位：${efforts.join(" · ")}`, `Reasoning: ${efforts.join(" · ")}`),
          "is-yes models-tag-wide",
        )
      } else {
        addTag(localize("推理档位：不使用", "Reasoning: none"), "is-no")
      }
    } else {
      addTag(localize("推理档位：未知", "Reasoning: unknown"), "is-unknown")
    }
    return makeElement(doc, "div", { className: "models-tags" }, ...tags)
  }

  function buildModelFacts(model) {
    const facts = makeElement(doc, "dl", { className: "models-model-facts" })
    function addFact(label, value) {
      facts.append(
        makeElement(
          doc,
          "div",
          { className: "models-model-fact" },
          makeElement(doc, "dt", { text: label }),
          makeElement(doc, "dd", { text: value }),
        ),
      )
    }
    function addLimitFact(label, field) {
      const value = field === "context" ? model.context : model.output
      const known = field === "context" ? model.contextKnown === true : model.outputKnown === true
      const positive = Number.isSafeInteger(value) && value > 0
      let valueText = localize("未知", "Unknown")
      if (positive && known) {
        valueText = `${formatNumber(value, localize)} tokens`
      } else if (positive) {
        valueText = localize(
          `上游配置值 ${formatNumber(value, localize)}（实际可能不同）`,
          `Upstream configured value ${formatNumber(value, localize)} (actual may differ)`,
        )
      }
      const source = limitSourceValue(field === "context" ? model.contextSource : model.outputSource)
      const sourceLabel = limitSourceDisplayLabel(source, known, localize)
      const valueNode = makeElement(doc, "dd", {}, makeElement(doc, "span", { text: valueText }))
      valueNode.append(
        makeElement(doc, "span", {
          className: `models-source-badge ${source ? `is-${source}` : "is-unrecorded"}`,
          text: localize(
            `来源：${sourceLabel}`,
            `Source: ${sourceLabel}`,
          ),
        }),
      )
      facts.append(
        makeElement(
          doc,
          "div",
          { className: "models-model-fact" },
          makeElement(doc, "dt", { text: label }),
          valueNode,
        ),
      )
    }
    addLimitFact(localize("上下文长度", "Context length"), "context")
    addLimitFact(localize("最大输出", "Max output"), "output")
    let costText = localize("未知；第三方服务可能计费", "Unknown; third-party charges may apply")
    if (model.costKnown === true && model.cost) {
      costText = localize(
        `目录参考：输入 $${formatUsd(model.cost.input)} / 输出 $${formatUsd(model.cost.output)}（每百万 tokens）`,
        `Catalog reference: input $${formatUsd(model.cost.input)} / output $${formatUsd(model.cost.output)} per million tokens`,
      )
    }
    addFact(localize("费用参考", "Cost reference"), costText)
    return facts
  }

  function createCapabilityEditor(model) {
    const visionUnknown = model.visionKnown !== true
    const toolsUnknown = model.toolsKnown !== true
    const effortsKnown = model.effortsKnown === true
    const initialEfforts = Array.isArray(model.efforts)
      ? model.efforts.filter((item) => typeof item === "string" && item.trim())
      : []
    const editableEfforts = model.supportsEffortEdit !== false
    const visionSelect = makeElement(doc, "select", { props: { id: nextId("vision") } })
    if (visionUnknown) {
      visionSelect.append(
        makeElement(doc, "option", {
          text: localize("未知（尚未确认）", "Unknown (not confirmed)"),
          props: { value: "" },
        }),
      )
    }
    visionSelect.append(
      makeElement(doc, "option", { text: localize("支持", "Supported"), props: { value: "true" } }),
      makeElement(doc, "option", { text: localize("不支持", "Not supported"), props: { value: "false" } }),
    )
    visionSelect.value = visionUnknown ? "" : model.vision === true ? "true" : "false"

    const toolsSelect = makeElement(doc, "select", { props: { id: nextId("tools") } })
    if (toolsUnknown) {
      toolsSelect.append(
        makeElement(doc, "option", {
          text: localize("未知（尚未确认）", "Unknown (not confirmed)"),
          props: { value: "" },
        }),
      )
    }
    toolsSelect.append(
      makeElement(doc, "option", { text: localize("支持", "Supported"), props: { value: "true" } }),
      makeElement(doc, "option", { text: localize("不支持", "Not supported"), props: { value: "false" } }),
    )
    toolsSelect.value = toolsUnknown ? "" : model.tools === true ? "true" : "false"

    const initialEffortMode = effortsKnown ? (initialEfforts.length > 0 ? "custom" : "none") : ""
    let effortSelect = null
    let effortInput = null
    let effortCustomField = null
    if (editableEfforts) {
      effortSelect = makeElement(doc, "select", { props: { id: nextId("effort-mode") } })
      if (!effortsKnown) {
        effortSelect.append(
          makeElement(doc, "option", {
            text: localize("未知（暂不设置）", "Unknown (leave unset)"),
            props: { value: "" },
          }),
        )
      }
      effortSelect.append(
        makeElement(doc, "option", {
          text: localize("不使用推理档位", "No reasoning levels"),
          props: { value: "none" },
        }),
        makeElement(doc, "option", {
          text: localize("指定推理档位", "Specific levels"),
          props: { value: "custom" },
        }),
      )
      effortSelect.value = initialEffortMode
      effortInput = makeElement(doc, "input", {
        props: {
          id: nextId("efforts"),
          type: "text",
          value: initialEfforts.join(", "),
          maxLength: 560,
          autocomplete: "off",
          spellcheck: false,
          placeholder: localize("例如 low, medium, high, xhigh", "For example low, medium, high, xhigh"),
        },
      })
      effortCustomField = makeElement(
        doc,
        "div",
        { className: "models-field models-efforts-field" },
        makeElement(doc, "label", {
          text: localize("档位列表", "Levels"),
          attrs: { for: effortInput.id },
        }),
        effortInput,
        makeElement(doc, "p", {
          className: "models-help",
          text: localize(
            "用逗号分隔，顺序不限；最多 12 个。",
            "Separate with commas, in any order; up to 12.",
          ),
        }),
      )
      const syncEffortInput = () => {
        const custom = effortSelect.value === "custom"
        effortCustomField.hidden = !custom
        effortInput.disabled = !custom
      }
      effortSelect.addEventListener("change", syncEffortInput)
      syncEffortInput()
    }

    const visionField = makeElement(
      doc,
      "div",
      { className: "models-field" },
      makeElement(doc, "label", {
        text: localize("视觉（图像输入）", "Vision (image input)"),
        attrs: { for: visionSelect.id },
      }),
      visionSelect,
    )
    const toolsField = makeElement(
      doc,
      "div",
      { className: "models-field" },
      makeElement(doc, "label", {
        text: localize("工具调用", "Tool calling"),
        attrs: { for: toolsSelect.id },
      }),
      toolsSelect,
    )
    let effortReadOnly = null
    let effortField = null
    if (editableEfforts) {
      effortField = makeElement(
        doc,
        "div",
        { className: "models-field" },
        makeElement(doc, "label", {
          text: localize("推理档位", "Reasoning levels"),
          attrs: { for: effortSelect.id },
        }),
        effortSelect,
      )
    } else {
      effortReadOnly = makeElement(
        doc,
        "div",
        { className: "models-field models-readonly-field" },
        makeElement(doc, "span", {
          className: "models-field-label",
          text: localize("推理档位", "Reasoning levels"),
        }),
        makeElement(doc, "div", {
          className: "models-readonly-value",
          text: !effortsKnown
            ? localize("未知", "Unknown")
            : initialEfforts.length > 0
              ? initialEfforts.join(" · ")
              : localize("不使用推理档位", "No reasoning levels"),
        }),
      )
    }
    const statusNode = makeElement(doc, "p", {
      className: "models-inline-status",
      attrs: { role: "status", hidden: true },
    })
    const saveButton = makeElement(doc, "button", {
      className: "button primary models-small-button",
      text: localize("保存能力设置", "Save capabilities"),
      props: { type: "submit" },
    })
    const cancelButton = button(
      doc,
      localize("取消", "Cancel"),
      "button ghost models-small-button",
      () => {
        state.capabilityOpenId = ""
        state.focusAfter = { type: "capability", id: model.id }
        renderProviderRegion()
        applyFocus(state.focusAfter)
        state.focusAfter = null
      },
    )
    const form = makeElement(
      doc,
      "form",
      {
        className: "models-capability-editor",
        attrs: { "data-capability-editor": model.id, novalidate: true },
        on: {
          submit: (event) => {
            event.preventDefault()
            void saveCapabilities()
          },
          keydown: (event) => {
            if (event.key === "Escape") {
              event.preventDefault()
              cancelButton.click()
            }
          },
        },
      },
      makeElement(
        doc,
        "div",
        { className: "models-capability-head" },
        makeElement(doc, "h4", {
          text: localize(`能力设置 · ${modelDisplayName(model, localize)}`, `Capabilities · ${modelDisplayName(model, localize)}`),
        }),
        makeElement(doc, "p", {
          text: localize(
            "未知项在你明确选择前不会被声明。只保存改动过的字段。",
            "Unknown fields stay unset until you choose a value. Only changed fields are saved.",
          ),
        }),
      ),
      makeElement(
        doc,
        "div",
        { className: "models-capability-grid" },
        visionField,
        toolsField,
        effortField,
        effortCustomField,
        effortReadOnly,
      ),
      editableEfforts
        ? null
        : makeElement(doc, "p", {
            className: "models-help",
            text: localize(
              "该模型使用的适配器由上游管理推理档位；视觉与工具声明仍可修改。",
              "This model's adapter manages reasoning levels upstream; vision and tool declarations can still be changed.",
            ),
          }),
      statusNode,
      makeElement(doc, "div", { className: "models-form-actions" }, saveButton, cancelButton),
    )
    let busy = false

    function setStatus(text, tone, role) {
      statusNode.textContent = text
      statusNode.className = `models-inline-status${tone === "error" ? " is-error" : " is-info"}`
      statusNode.setAttribute("role", role || (tone === "error" ? "alert" : "status"))
      statusNode.hidden = false
    }

    function clearStatus() {
      statusNode.textContent = ""
      statusNode.hidden = true
    }

    function changedChoice(selectNode, known, initialValue) {
      if (!known) return selectNode.value === "" ? undefined : selectNode.value === "true"
      return selectNode.value === String(initialValue === true) ? undefined : selectNode.value === "true"
    }

    async function saveCapabilities() {
      if (busy) return
      clearStatus()
      const payload = { id: model.id }
      const nextVision = changedChoice(visionSelect, model.visionKnown === true, model.vision)
      if (nextVision !== undefined) payload.vision = nextVision
      const nextTools = changedChoice(toolsSelect, model.toolsKnown === true, model.tools)
      if (nextTools !== undefined) payload.tools = nextTools
      if (editableEfforts) {
        const mode = effortSelect.value
        if (mode !== "") {
          let nextEfforts = []
          if (mode === "custom") {
            const parsed = normalizeEfforts(effortInput.value, localize)
            if (!parsed.ok) {
              setStatus(parsed.message, "error", "alert")
              effortInput.focus()
              return
            }
            nextEfforts = parsed.values
          }
          const unchanged =
            effortsKnown &&
            mode === initialEffortMode &&
            (mode === "none" || sameEffortSet(nextEfforts, initialEfforts))
          if (!unchanged) payload.efforts = nextEfforts
        }
      }
      if (Object.keys(payload).length === 1) {
        setStatus(localize("没有需要保存的更改。", "There are no changes to save."), "info", "status")
        return
      }
      busy = true
      saveButton.disabled = true
      cancelButton.disabled = true
      visionSelect.disabled = true
      toolsSelect.disabled = true
      if (effortSelect) effortSelect.disabled = true
      if (effortInput) effortInput.disabled = effortSelect.value !== "custom"
      const originalSaveLabel = saveButton.textContent
      saveButton.textContent = localize("正在保存…", "Saving…")
      form.setAttribute("aria-busy", "true")
      let result
      let thrown
      try {
        result = await ctx.invoke("models.set-capabilities", payload)
      } catch (error) {
        thrown = error
      }
      if (!alive()) return
      if (result?.ok === true) {
        state.capabilityOpenId = ""
        const successBase = localize(
          `已保存「${modelDisplayName(model, localize)}」的能力设置。`,
          `Saved capabilities for “${modelDisplayName(model, localize)}”.`,
        )
        const warning = result.warning ? warningMessage(result.warning, localize) : ""
        const message = warning ? `${successBase} ${warning}` : successBase
        state.listNotice = { tone: warning ? "info" : "success", text: message }
        ctx.notify(message)
        renderProviderRegion()
        await loadOverview({ quiet: true, focusAfter: { type: "capability", id: model.id } })
        return
      }
      busy = false
      saveButton.disabled = false
      cancelButton.disabled = false
      visionSelect.disabled = false
      toolsSelect.disabled = false
      if (effortSelect) effortSelect.disabled = false
      if (effortInput) effortInput.disabled = effortSelect.value !== "custom"
      saveButton.textContent = originalSaveLabel
      form.removeAttribute("aria-busy")
      setStatus(resultFailureMessage(result, thrown, localize), "error", "alert")
    }

    return form
  }

  function applyLimitSnapshot(id, snapshot) {
    if (!snapshot || typeof snapshot !== "object" || !state.data) return
    if (typeof snapshot.id === "string" && snapshot.id !== id) return
    const target = state.data.models.find((item) => item.id === id)
    if (!target) return
    for (const field of ["context", "output"]) {
      if (Object.prototype.hasOwnProperty.call(snapshot, field)) {
        const value = snapshot[field]
        target[field] = Number.isSafeInteger(value) && value > 0 ? value : null
      }
      const knownKey = field === "context" ? "contextKnown" : "outputKnown"
      if (typeof snapshot[knownKey] === "boolean") target[knownKey] = snapshot[knownKey]
      const sourceKey = field === "context" ? "contextSource" : "outputSource"
      if (Object.prototype.hasOwnProperty.call(snapshot, sourceKey)) {
        target[sourceKey] = limitSourceValue(snapshot[sourceKey])
      }
    }
  }

  function createLimitEditor(model) {
    const modelName = modelDisplayName(model, localize)
    const titleId = nextId("limits-title")
    const helpId = nextId("limits-notes")
    const busyAction = state.limitsBusy?.id === model.id ? state.limitsBusy.action : ""
    const anyBusy = Boolean(state.limitsBusy)
    const hasManual =
      limitSourceValue(model.contextSource) === "manual" || limitSourceValue(model.outputSource) === "manual"

    let draft = state.limitsDraft && state.limitsDraft.id === model.id ? state.limitsDraft : null
    if (!draft) {
      draft = {
        id: model.id,
        context: Number.isSafeInteger(model.context) && model.context > 0 ? String(model.context) : "",
        output: Number.isSafeInteger(model.output) && model.output > 0 ? String(model.output) : "",
      }
    }
    if (!state.limitsErrors || typeof state.limitsErrors !== "object") {
      state.limitsErrors = { context: "", output: "" }
    }

    const savedNotice =
      state.limitsNotice && state.limitsNotice.modelId === model.id ? state.limitsNotice : null
    const statusNode = makeElement(doc, "p", {
      className: `models-inline-status models-limits-status${
        savedNotice?.tone === "error"
          ? " is-error"
          : savedNotice?.tone === "success"
            ? " is-success"
            : " is-info"
      }`,
      text: savedNotice?.text || "",
      props: { tabIndex: -1 },
      attrs: {
        role: savedNotice?.tone === "error" ? "alert" : "status",
        "aria-live": savedNotice?.tone === "error" ? undefined : "polite",
        "data-limits-status": model.id,
        hidden: !savedNotice,
      },
    })

    function clearNoticeForEdit() {
      if (!state.limitsNotice || state.limitsNotice.modelId !== model.id) return
      state.limitsNotice = null
      statusNode.textContent = ""
      statusNode.hidden = true
    }

    function sourceBadge(field) {
      const source = field === "context" ? model.contextSource : model.outputSource
      const known = field === "context" ? model.contextKnown === true : model.outputKnown === true
      const valid = limitSourceValue(source)
      const label = limitSourceDisplayLabel(valid, known, localize)
      return makeElement(doc, "span", {
        className: `models-source-badge ${valid ? `is-${valid}` : "is-unrecorded"}`,
        text: localize(
          `当前来源：${label}`,
          `Current source: ${label}`,
        ),
      })
    }

    function buildLimitField(field, helpText, placeholder) {
      const inputId = nextId(`limit-${field}`)
      const helpNodeId = nextId(`limit-${field}-help`)
      const errorNodeId = nextId(`limit-${field}-error`)
      const currentError = typeof state.limitsErrors[field] === "string" ? state.limitsErrors[field] : ""
      const input = makeElement(doc, "input", {
        props: {
          id: inputId,
          type: "text",
          inputMode: "numeric",
          value: draft[field],
          maxLength: 32,
          autocomplete: "off",
          spellcheck: false,
          placeholder,
          disabled: anyBusy,
        },
        attrs: {
          [`data-limits-${field}`]: model.id,
          "aria-invalid": currentError ? "true" : "false",
          "aria-describedby": `${helpNodeId} ${errorNodeId}`,
        },
        on: {
          input: (event) => {
            draft[field] = event.target.value
            state.limitsDraft = draft
            clearNoticeForEdit()
            if (!state.limitsErrors[field]) return
            state.limitsErrors[field] = ""
            errorNode.textContent = ""
            errorNode.hidden = true
            input.setAttribute("aria-invalid", "false")
          },
        },
      })
      const errorNode = makeElement(doc, "p", {
        className: "inline-error models-field-error models-limit-error",
        text: currentError,
        attrs: {
          id: errorNodeId,
          role: "alert",
          "data-limits-error": field,
          hidden: !currentError,
        },
      })
      const node = makeElement(
        doc,
        "div",
        { className: "models-field models-limit-field" },
        makeElement(
          doc,
          "div",
          { className: "models-field-label-row" },
          makeElement(doc, "label", {
            text: limitFieldLabel(field, localize, true),
            attrs: { for: inputId },
          }),
          sourceBadge(field),
        ),
        input,
        makeElement(doc, "p", {
          className: "models-help",
          text: helpText,
          attrs: { id: helpNodeId },
        }),
        errorNode,
      )
      return { node, input, errorNode }
    }

    const contextField = buildLimitField(
      "context",
      localize(
        `模型一次能够读入的上下文窗口上限，单位为 tokens（1–${formatNumber(MAX_LIMIT_TOKENS, localize)}）。`,
        `Maximum context window the model can read at once, in tokens (1–${formatNumber(MAX_LIMIT_TOKENS, localize)}).`,
      ),
      localize("正整数，例如 128000", "Positive integer, e.g. 128000"),
    )
    const outputField = buildLimitField(
      "output",
      localize(
        "单次回复最多可生成的 tokens，不能大于上下文窗口。",
        "Maximum output tokens for one response; it cannot exceed the context window.",
      ),
      localize("正整数，例如 16384", "Positive integer, e.g. 16384"),
    )

    const saveButton = makeElement(doc, "button", {
      className: "button primary models-small-button",
      text: busyAction === "save"
        ? localize("正在保存…", "Saving…")
        : localize("保存校准", "Save calibration"),
      props: { type: "submit", disabled: anyBusy },
      attrs: {
        "data-limits-save": model.id,
        "data-action": "limits-save",
        "aria-busy": busyAction === "save" ? "true" : undefined,
      },
    })
    const refreshButton = button(
      doc,
      busyAction === "refresh"
        ? localize("正在重新读取…", "Reloading…")
        : localize("重新读取目录", "Reload catalog"),
      "button ghost models-small-button",
      () => void runAction("refresh"),
      {
        disabled: anyBusy,
        busy: busyAction === "refresh",
        dataAction: "limits-refresh",
      },
    )
    refreshButton.setAttribute("data-limits-refresh", model.id)
    const resetButton = button(
      doc,
      busyAction === "reset"
        ? localize("正在重置…", "Resetting…")
        : localize("重置手动值", "Reset manual values"),
      "button ghost models-small-button models-limits-reset-button",
      () => void runAction("reset"),
      {
        disabled: anyBusy || !hasManual,
        busy: busyAction === "reset",
        dataAction: "limits-reset",
      },
    )
    resetButton.setAttribute("data-limits-reset", model.id)
    if (!hasManual) {
      resetButton.title = localize(
        "当前上下文与最大输出都不是手动校准值，无需重置。",
        "Neither limit is manually calibrated, so there is nothing to reset.",
      )
    }

    let cancelButton = null
    cancelButton = button(
      doc,
      localize("取消", "Cancel"),
      "button ghost models-small-button",
      () => {
        if (state.limitsBusy) return
        state.limitsOpenId = ""
        state.limitsDraft = null
        state.limitsErrors = { context: "", output: "" }
        if (state.limitsNotice?.modelId === model.id) state.limitsNotice = null
        state.focusAfter = { type: "limits-toggle", id: model.id }
        renderProviderRegion()
        applyFocus(state.focusAfter)
        state.focusAfter = null
      },
      { disabled: anyBusy, dataAction: "limits-cancel" },
    )

    function validateDraft() {
      const contextResult = parseLimitToken(draft.context)
      const outputResult = parseLimitToken(draft.output)
      const nextErrors = {
        context: contextResult.ok ? "" : limitInputMessage(contextResult.reason, "context", localize),
        output: outputResult.ok ? "" : limitInputMessage(outputResult.reason, "output", localize),
      }
      if (contextResult.ok && outputResult.ok && outputResult.value > contextResult.value) {
        nextErrors.output = localize(
          `最大输出不能大于上下文窗口（${formatNumber(contextResult.value, localize)} tokens）。请减小最大输出，或增大上下文窗口。`,
          `Maximum output cannot exceed the context window (${formatNumber(contextResult.value, localize)} tokens). Reduce the maximum output or increase the context window.`,
        )
      }
      if (nextErrors.context || nextErrors.output) {
        state.limitsErrors = nextErrors
        state.limitsNotice = null
        renderProviderRegion()
        applyFocus({
          type: nextErrors.context ? "limits-context" : "limits-output",
          id: model.id,
        })
        return null
      }
      return { context: contextResult.value, output: outputResult.value }
    }

    function successNotice(action, result, values) {
      const changed = result?.changed
      if (action === "save") {
        if (changed === false) {
          return {
            tone: "info",
            text: localize(
              "窗口数值与已保存内容一致，没有需要更改的地方。",
              "These window limits already match the saved values; nothing needed to change.",
            ),
          }
        }
        return {
          tone: "success",
          text: localize(
            `已保存「${modelName}」的窗口校准：上下文 ${formatNumber(values.context, localize)} tokens，最大输出 ${formatNumber(values.output, localize)} tokens。`,
            `Saved window calibration for “${modelName}”: ${formatNumber(values.context, localize)} context tokens and ${formatNumber(values.output, localize)} maximum output tokens.`,
          ),
        }
      }
      if (result?.code === "not-in-catalog") {
        return {
          tone: "info",
          text:
            action === "reset"
              ? localize(
                  "目录中没有这个模型，无法用新数据替换手动值；手动校准保持不变。",
                  "This model was not listed in the catalog, so manual values could not be replaced; manual calibrations were kept.",
                )
              : localize(
                  "已重新读取目录，但目录中没有这个模型；现有数值和手动校准保持不变。",
                  "The catalog was reloaded, but this model was not listed there; existing values and manual calibrations were kept.",
                ),
        }
      }
      if (result?.code === "no-catalog-limits") {
        return {
          tone: "info",
          text:
            action === "reset"
              ? localize(
                  "目录已返回，但没有可用的窗口字段，无法替换手动值；手动校准保持不变。",
                  "The catalog responded, but it had no usable window fields to replace manual values; manual calibrations were kept.",
                )
              : localize(
                  "目录已返回，但没有可用的窗口字段；现有数值和手动校准保持不变。",
                  "The catalog responded, but it had no usable window fields; existing values and manual calibrations were kept.",
                ),
        }
      }
      if (action === "refresh") {
        if (hasManual) {
          if (changed === true) {
            return {
              tone: "success",
              text: localize(
                "已重新读取目录并更新相关字段；手动校准值保持不变。",
                "Catalog reloaded and applicable fields updated; manual calibrations were preserved.",
              ),
            }
          }
          return {
            tone: "info",
            text:
              changed === false
                ? localize(
                    "已重新读取目录；没有需要更新的非手动字段，手动校准值保持不变。",
                    "Catalog reloaded; no non-manual fields needed an update, and manual calibrations were preserved.",
                  )
                : localize(
                    "已重新读取目录；手动校准值保持不变。",
                    "Catalog reloaded; manual calibrations were preserved.",
                  ),
          }
        }
        if (changed === false) {
          return {
            tone: "info",
            text: localize(
              "已重新读取目录，没有发现可更新的窗口信息；现有数值保持不变。",
              "Catalog reloaded; no new window limits were available, so existing values were kept.",
            ),
          }
        }
        return {
          tone: changed === true ? "success" : "info",
          text:
            changed === true
              ? localize(
                  "已重新读取目录并更新窗口信息。",
                  "Catalog reloaded and window limits updated.",
                )
              : localize("已重新读取目录。", "Catalog reloaded."),
        }
      }
      if (action === "reset") {
        if (changed === false) {
          return {
            tone: "info",
            text: localize(
              "已重新读取目录，但没有查到可替换手动值的新数据；手动校准保持不变。",
              "Catalog reloaded, but no newly fetched values were available to replace manual values; manual calibrations were kept.",
            ),
          }
        }
        return {
          tone: changed === true ? "success" : "info",
          text:
            changed === true
              ? localize(
                  "已重置手动值，并用重新读取目录得到的值替换。",
                  "Manual values were reset and replaced with values fetched from the catalog.",
                )
              : localize(
                  "已重新读取目录并处理手动值；请核对当前来源与数值。",
                  "Catalog reloaded and manual values processed; check the current sources and values.",
                ),
        }
      }
      return {
        tone: "success",
        text: localize("窗口校准已更新。", "Window calibration updated."),
      }
    }

    async function runAction(action) {
      if (state.limitsBusy) return
      if (action === "reset" && !hasManual) return
      let payload
      let values = null
      if (action === "save") {
        values = validateDraft()
        if (!values) return
        payload = { id: model.id, context: values.context, output: values.output }
      } else if (action === "reset") {
        payload = { id: model.id, reset: true }
      } else {
        payload = { id: model.id }
      }
      state.limitsBusy = { id: model.id, action }
      state.limitsErrors = { context: "", output: "" }
      state.limitsNotice = null
      renderProviderRegion()
      let result
      let thrown
      try {
        result =
          action === "save"
            ? await ctx.invoke("models.set-limits", payload)
            : await ctx.invoke("models.refresh-limits", payload)
      } catch (error) {
        thrown = error
      }
      if (!alive()) return
      if (result?.ok === true) {
        let notice = successNotice(action, result, values)
        if (result.warning) {
          notice = { ...notice, text: `${notice.text} ${warningMessage(result.warning, localize)}` }
        }
        state.limitsBusy = null
        state.limitsErrors = { context: "", output: "" }
        state.limitsDraft = null
        state.limitsNotice = { modelId: model.id, ...notice }
        applyLimitSnapshot(model.id, result.model)
        await loadOverview({
          quiet: true,
          focusAfter: { type: "limits-status", id: model.id },
        })
        return
      }
      state.limitsBusy = null
      state.limitsErrors = { context: "", output: "" }
      state.limitsNotice = {
        modelId: model.id,
        tone: "error",
        text: limitFailureMessage(result, thrown, localize, action),
      }
      renderProviderRegion()
      applyFocus({ type: "limits-status", id: model.id })
    }

    const form = makeElement(
      doc,
      "form",
      {
        className: "models-limits-editor",
        attrs: {
          "data-limits-editor": model.id,
          "aria-labelledby": titleId,
          novalidate: true,
        },
        on: {
          submit: (event) => {
            event.preventDefault()
            void runAction("save")
          },
          keydown: (event) => {
            if (event.key !== "Escape" || state.limitsBusy) return
            event.preventDefault()
            cancelButton.click()
          },
        },
      },
      makeElement(
        doc,
        "div",
        { className: "models-limits-head" },
        makeElement(doc, "h4", {
          id: titleId,
          text: localize(`校准窗口 · ${modelName}`, `Calibrate window limits · ${modelName}`),
        }),
        makeElement(doc, "p", {
          text: localize(
            "为这个模型设置上下文窗口与最大输出，只写入本机模型配置，不会发送推理或付费测试请求。",
            "Set this model's context window and maximum output. This only writes local model configuration; no inference or paid test request is sent.",
          ),
        }),
      ),
      makeElement(doc, "div", { className: "models-limits-grid" }, contextField.node, outputField.node),
      makeElement(
        doc,
        "div",
        { className: "models-limits-notes", attrs: { id: helpId } },
        makeElement(doc, "p", {
          className: "models-help",
          text: localize(
            "来源说明：手动校准优先；普通重新读取会保留手动值，只更新目录提供的非手动字段。重置会用新查到的目录值替换手动字段；目录没有给出时不会猜测或填入。",
            "About sources: manual calibration takes precedence. A normal catalog reload preserves manual values and updates only non-manual fields the catalog provides; Reset manual values replaces manual fields with newly fetched values and never guesses or fills a field the catalog omits.",
          ),
        }),
        makeElement(doc, "p", {
          className: "models-help",
          text: localize(
            "模型目录、当前配置和默认回退只是配置或目录参考，并非满长度实测；读不到或未记录的数值标为「未知」。",
            "Model catalog, current config, and default fallback are configuration or catalog references, not full-length measurements. Values that cannot be read or were not recorded are shown as Unknown.",
          ),
        }),
      ),
      statusNode,
      makeElement(
        doc,
        "div",
        { className: "models-form-actions models-limits-actions" },
        saveButton,
        refreshButton,
        resetButton,
        cancelButton,
      ),
    )
    form.setAttribute("aria-busy", anyBusy ? "true" : "false")
    return form
  }

  function buildTestSection(model) {
    const details = makeElement(doc, "details", {
      className: "models-disclosure models-test",
      attrs: { "data-test-section": model.id },
    })
    details.open = state.testOpenIds.has(model.id)
    details.addEventListener("toggle", () => {
      if (details.open) state.testOpenIds.add(model.id)
      else state.testOpenIds.delete(model.id)
    })

    if (model.testable !== true) {
      let reason
      if (model.testUnsupportedReason === "unsupported-adapter") {
        reason = localize(
          "此模型使用上游专用适配器。本页只测试 OpenAI 兼容的 /chat/completions，不会发送测试请求。",
          "This model uses a provider-specific adapter. This page only tests OpenAI-compatible /chat/completions and will not send requests.",
        )
      } else if (model.testUnsupportedReason === "insecure-url") {
        reason = localize(
          "端点不是 HTTPS（且不是本机回环 HTTP）。为了保护密钥，本页不会向该地址发送测试请求。",
          "The endpoint is neither HTTPS nor loopback HTTP. To protect keys, this page will not send a test request there.",
        )
      } else {
        reason = localize(
          "没有读到安全可用的自定义端点地址。本页只对明确配置 baseURL 的模型提供测试。",
          "No safe custom endpoint URL is available. This page tests only models with an explicit baseURL.",
        )
      }
      details.append(
        makeElement(doc, "summary", {
          text: localize("可选能力测试（不可用）", "Optional capability test (unavailable)"),
          attrs: { "data-test-summary": model.id },
        }),
        makeElement(
          doc,
          "div",
          { className: "models-disclosure-body" },
          makeElement(doc, "p", { className: "models-help", text: reason }),
        ),
      )
      return details
    }

    const activeEntry = state.testPlans.get(model.id)
    const activePlan = activeEntry?.plan || null
    const busy = Boolean(state.testBusyModelId)
    const busyThis = state.testBusyModelId === model.id
    if (!state.testSelections.has(model.id)) state.testSelections.set(model.id, new Set(["chat"]))
    const selection = state.testSelections.get(model.id)

    const errorBox = makeElement(doc, "p", {
      className: "inline-error models-test-error",
      attrs: { role: "alert" },
    })
    const errorText = state.testErrors.get(model.id) || ""
    errorBox.textContent = errorText
    errorBox.hidden = !errorText

    function clearTestError() {
      if (!state.testErrors.has(model.id)) return
      state.testErrors.delete(model.id)
      errorBox.textContent = ""
      errorBox.hidden = true
    }

    const summary = makeElement(doc, "summary", {
      text: localize("可选能力测试（手动确认）", "Optional capability test (manual confirmation)"),
      attrs: { "data-test-summary": model.id },
    })
    const body = makeElement(doc, "div", { className: "models-disclosure-body" })
    body.append(
      makeElement(doc, "p", {
        className: "models-test-principle",
        text: localize(
          "原理：确认后本页会向该模型实际发送少量固定测试请求；测试会消耗该模型路线的额度，并可能产生费用。是否测试由你自行决定。",
          "How it works: after confirmation, this page sends a few fixed test requests to this model; the test consumes quota on this model route and may incur charges. Whether to test is your decision.",
        ),
      }),
      makeElement(doc, "p", {
        className: "models-help",
        text: localize(
          "先只在本机生成计划，不会调用模型。只有你在计划中勾选确认后，才会向此模型发送所选固定样例；每项最多 1 次请求，不自动重试。",
          "A plan is first created locally without calling the model. Only after you tick confirmation in the plan will the selected fixed samples be sent; at most one request per item, with no automatic retries.",
        ),
      }),
    )

    const options = makeElement(doc, "div", {
      className: "models-test-options",
      attrs: { role: "group", "aria-label": localize("选择测试项", "Select test items") },
    })
    for (const kind of TEST_KINDS) {
      const checkId = nextId(`test-${kind}`)
      const box = makeElement(doc, "input", {
        props: {
          id: checkId,
          type: "checkbox",
          checked: selection.has(kind),
          disabled: Boolean(activePlan) || busy,
        },
        attrs: { "data-test-kind": kind },
      })
      box.addEventListener("change", () => {
        if (box.checked) selection.add(kind)
        else selection.delete(kind)
        clearTestError()
      })
      const description =
        kind === "chat"
          ? localize("基础对话 · 1 次 · 最多 8 tokens", "Basic chat · 1 request · up to 8 tokens")
          : kind === "tools"
            ? localize("工具调用 · 1 次 · 最多 48 tokens", "Tool calling · 1 request · up to 48 tokens")
            : localize("图像输入 · 1 次 · 最多 16 tokens", "Image input · 1 request · up to 16 tokens")
      options.append(
        makeElement(
          doc,
          "label",
          { className: "models-check models-test-check", attrs: { for: checkId } },
          box,
          makeElement(doc, "span", { text: description }),
        ),
      )
    }
    body.append(options)

    const planButton = button(
      doc,
      busyThis && !activePlan
        ? localize("正在生成计划…", "Creating plan…")
        : localize("生成测试计划（不调用模型）", "Create test plan (no model call)"),
      "button models-small-button",
      () => void requestPlan(),
      {
        disabled: Boolean(activePlan) || busy,
        dataAction: "test-plan",
      },
    )
    const controls = makeElement(doc, "div", { className: "models-form-actions models-test-actions" }, planButton)
    if (activePlan) {
      const discardButton = button(
        doc,
        localize("放弃计划", "Discard plan"),
        "button ghost models-small-button",
        () => {
          if (state.testBusyModelId) return
          state.testPlans.delete(model.id)
          state.testErrors.delete(model.id)
          state.testOpenIds.add(model.id)
          renderProviderRegion()
        },
        { disabled: busy, dataAction: "test-discard" },
      )
      controls.append(discardButton)
    }
    body.append(controls, errorBox)

    async function requestPlan() {
      if (state.testBusyModelId) return
      const chosen = TEST_KINDS.filter((kind) => selection.has(kind))
      if (chosen.length === 0) {
        state.testErrors.set(model.id, localize("请至少选择一项测试。", "Select at least one test."))
        state.testOpenIds.add(model.id)
        renderProviderRegion()
        return
      }
      state.testErrors.delete(model.id)
      state.testBusyModelId = model.id
      state.testOpenIds.add(model.id)
      renderProviderRegion()
      let result
      let thrown
      try {
        result = await ctx.invoke("models.test-plan", { id: model.id, tests: chosen })
      } catch (error) {
        thrown = error
      }
      if (!alive()) return
      state.testBusyModelId = ""
      if (result?.ok === true && result.plan) {
        state.testPlans.set(model.id, { plan: result.plan, confirmed: false })
        state.testErrors.delete(model.id)
      } else {
        state.testErrors.set(model.id, resultFailureMessage(result, thrown, localize))
      }
      state.testOpenIds.add(model.id)
      renderProviderRegion()
    }

    async function runPlan() {
      if (state.testBusyModelId || activeEntry?.confirmed !== true || !activePlan) return
      state.testBusyModelId = model.id
      state.testOpenIds.add(model.id)
      renderProviderRegion()
      let result
      let thrown
      try {
        result = await ctx.invoke("models.test-run", { token: activePlan.token, confirmed: true })
      } catch (error) {
        thrown = error
      }
      if (!alive()) return
      state.testBusyModelId = ""
      state.testPlans.delete(model.id)
      state.testOpenIds.add(model.id)
      if (result?.ok === true) {
        state.testResults.set(model.id, result)
        state.testErrors.delete(model.id)
        const message = localize(
          `能力测试完成：实际发出 ${result.requests} 次请求（计划最多 ${result.maxRequests} 次）。`,
          `Capability test finished: ${result.requests} requests sent (plan allowed up to ${result.maxRequests}).`,
        )
        state.listNotice = { tone: "success", text: message }
        ctx.notify(message)
      } else {
        state.testErrors.set(model.id, resultFailureMessage(result, thrown, localize))
      }
      renderProviderRegion()
    }

    if (activePlan) {
      const planBox = makeElement(doc, "div", {
        className: "models-plan",
        attrs: {
          role: "group",
          "aria-label": localize("测试计划，尚未发送请求", "Test plan, no request sent yet"),
        },
      })
      planBox.append(makeElement(doc, "h4", {
        text: localize("测试计划 · 尚未发送请求", "Test plan · no request sent yet"),
      }))
      const planList = makeElement(doc, "ul", { className: "models-plan-tests" })
      const tests = Array.isArray(activePlan.tests) ? activePlan.tests : []
      for (const test of tests) {
        const item = makeElement(doc, "li", { className: "models-plan-item" })
        item.append(makeElement(doc, "p", {
          className: "models-plan-title",
          text: `${testLabel(test.kind, localize)} · ${localize(
            `${test.requests} 次请求`,
            `${test.requests} request`,
          )} · ${localize(`最多 ${test.maxOutputTokens} tokens`, `up to ${test.maxOutputTokens} tokens`)}`,
        }))
        if (test.sample) {
          item.append(makeElement(doc, "p", {
            className: "models-plan-detail",
            text: `${localize("样例：", "Sample: ")}${localize(test.sample.zh || "", test.sample.en || "")}`,
          }))
        }
        if (test.principle) {
          item.append(makeElement(doc, "p", {
            className: "models-help",
            text: `${localize("原理：", "Principle: ")}${localize(test.principle.zh || "", test.principle.en || "")}`,
          }))
        }
        planList.append(item)
      }
      planBox.append(planList)

      const quotaNote = activePlan.quota?.note
        ? localize(activePlan.quota.note.zh || "", activePlan.quota.note.en || "")
        : localize("不读取或查询账户余额，因此额度未知。", "Account balance is not read or queried, so quota is unknown.")
      const costNote = activePlan.cost?.note
        ? localize(activePlan.cost.note.zh || "", activePlan.cost.note.en || "")
        : localize("费用未知。实际费用以服务商账单为准。", "Cost is unknown. Actual charges belong to the provider.")
      const costText =
        activePlan.cost?.known === true
          ? localize(
              `本页不显示具体价格；实际费用以服务商账单为准。${costNote}`,
              `Specific prices are not shown on this page; actual charges belong to the provider. ${costNote}`,
            )
          : `${localize("未知", "Unknown")}。${costNote}`
      const planFacts = makeElement(doc, "dl", { className: "models-plan-facts" })
      function factRow(term, value) {
        return makeElement(
          doc,
          "div",
          { className: "models-plan-fact" },
          makeElement(doc, "dt", { text: term }),
          makeElement(doc, "dd", { text: value }),
        )
      }
      planFacts.append(
        factRow(localize("请求端点", "Request endpoint"), activePlan.baseURL || ""),
        factRow(
          localize("请求次数", "Request count"),
          localize(
            `最多 ${activePlan.totalRequests} 次（每项 1 次，不重试）`,
            `Up to ${activePlan.totalRequests} total (one per item, no retries)`,
          ),
        ),
        factRow(
          localize("最大输出", "Output cap"),
          `${formatNumber(activePlan.maxOutputTokens, localize)} tokens`,
        ),
        factRow(localize("账户额度", "Account quota"), `${localize("未知", "Unknown")}。${quotaNote}`),
        factRow(localize("潜在费用", "Potential cost"), costText),
        factRow(
          localize("计划有效期", "Plan validity"),
          localize(
            `${activePlan.ttlSeconds} 秒内有效（至 ${formatTimestamp(activePlan.expiresAt, localize)}），仅可使用一次`,
            `Valid for ${activePlan.ttlSeconds} seconds (until ${formatTimestamp(activePlan.expiresAt, localize)}), single use only`,
          ),
        ),
      )
      planBox.append(planFacts)
      if (activePlan.caveat) {
        planBox.append(makeElement(doc, "p", {
          className: "models-caveat",
          text: localize(activePlan.caveat.zh || "", activePlan.caveat.en || ""),
        }))
      }

      const confirmId = nextId("confirm-test")
      const confirm = makeElement(doc, "input", {
        props: {
          id: confirmId,
          type: "checkbox",
          checked: activeEntry?.confirmed === true,
          disabled: busy,
        },
        attrs: { "data-test-confirm": "true" },
      })
      const runButton = button(
        doc,
        busyThis
          ? localize("正在请求模型…", "Calling model…")
          : localize("确认并开始测试", "Confirm and run test"),
        "button primary models-small-button",
        () => void runPlan(),
        {
          disabled: activeEntry?.confirmed !== true || busy,
          dataAction: "test-run",
        },
      )
      confirm.addEventListener("change", () => {
        if (activeEntry) activeEntry.confirmed = confirm.checked
        runButton.disabled = !confirm.checked || busy
      })
      const confirmLabel = makeElement(
        doc,
        "label",
        { className: "models-check models-confirm", attrs: { for: confirmId } },
        confirm,
        makeElement(doc, "span", {
          text: localize(
            `我已阅读上述原则、样例、次数、额度和潜在费用说明，确认现在发起最多 ${activePlan.totalRequests} 次请求。`,
            `I have read the principles, samples, request count, quota, and potential cost notes, and confirm sending up to ${activePlan.totalRequests} requests now.`,
          ),
        }),
      )
      planBox.append(
        confirmLabel,
        makeElement(doc, "div", { className: "models-form-actions models-test-actions" }, runButton),
      )
      body.append(planBox)
    }

    const result = state.testResults.get(model.id)
    if (result) {
      const resultBox = makeElement(doc, "div", { className: "models-result" })
      resultBox.append(makeElement(doc, "h4", {
        text: localize("最近一次能力测试结果（单次样例）", "Latest capability test result (single sample)"),
      }))
      const executedAt = formatTimestamp(result.executedAt, localize)
      resultBox.append(makeElement(doc, "p", {
        className: "models-result-meta",
        text: localize(
          `执行于 ${executedAt}；实际请求 ${result.requests}/${result.maxRequests} 次${result.stoppedEarly ? "，已提前停止" : ""}。`,
          `Executed ${executedAt}; ${result.requests}/${result.maxRequests} requests sent${result.stoppedEarly ? ", stopped early" : ""}.`,
        ),
      }))
      const list = makeElement(doc, "ul", { className: "models-result-list" })
      for (const item of Array.isArray(result.results) ? result.results : []) {
        const head = makeElement(
          doc,
          "div",
          { className: "models-result-head" },
          makeElement(doc, "strong", { text: testLabel(item.kind, localize) }),
          makeElement(doc, "span", {
            className: `models-badge ${statusClass(item.status)}`,
            text: statusText(item.status, localize),
          }),
        )
        const row = makeElement(doc, "li", { className: "models-result-row" }, head)
        const meta = []
        meta.push(
          item.requests > 0
            ? localize(`请求 ${item.requests} 次`, `${item.requests} request sent`)
            : localize("未发送请求", "No request sent"),
        )
        if (Number.isInteger(item.httpStatus) && item.httpStatus > 0) meta.push(`HTTP ${item.httpStatus}`)
        if (Number.isSafeInteger(item.reportedTotalTokens)) {
          meta.push(localize(`服务自报 ${item.reportedTotalTokens} tokens`, `Service reported ${item.reportedTotalTokens} tokens`))
        }
        row.append(makeElement(doc, "p", { className: "models-result-meta", text: meta.join(" · ") }))
        if (item.reason) {
          row.append(makeElement(doc, "p", { className: "models-result-reason", text: reasonText(item.reason, localize) }))
        }
        list.append(row)
      }
      resultBox.append(list)
      const caveat = result.caveat ? localize(result.caveat.zh || "", result.caveat.en || "") : ""
      resultBox.append(makeElement(doc, "p", {
        className: "models-caveat",
        text: caveat
          ? localize(
              `${caveat} 实际账单与剩余额度未知，以服务商为准。`,
              `${caveat} Actual charges and remaining quota are unknown and belong to the provider.`,
            )
          : localize(
              "单次固定样例只能说明这一次请求的观察结果；实际账单与剩余额度未知，以服务商为准。",
              "A single fixed sample only describes this one request; actual charges and remaining quota are unknown and belong to the provider.",
            ),
      }))
      body.append(resultBox)
    }

    details.append(summary, body)
    return details
  }

  function buildProviderCard(provider, providerModels) {
    const displayName = normalizeLegacyProviderName(provider, localize)
    const kindText = providerKindLabel(provider, localize)
    const isEditingProvider = state.editingProviderId === provider.id
    const actions = []
    if (!isEditingProvider) {
      actions.push(
        button(
          doc,
          localize("改名", "Rename"),
          "link-button models-action-link",
          () => {
            state.editingProviderId = provider.id
            state.editingModelId = ""
            state.capabilityOpenId = ""
            state.limitsOpenId = ""
            state.limitsDraft = null
            state.limitsErrors = { context: "", output: "" }
            state.limitsNotice = null
            state.removeConfirmId = ""
            state.listNotice = null
            state.focusAfter = { type: "provider-name-input", id: provider.id }
            renderProviderRegion()
            applyFocus(state.focusAfter)
            state.focusAfter = null
          },
          {
            ariaLabel: localize(`修改连接名：${displayName}`, `Rename connection: ${displayName}`),
            dataAction: "provider-rename",
            disabled: Boolean(state.limitsBusy),
          },
        ),
      )
      const renameProviderButton = actions[0]
      renameProviderButton.setAttribute("data-rename-provider", provider.id)
      if (provider.removable === true) {
        const removeButton = button(
          doc,
          localize("移除", "Remove"),
          "link-button models-remove-link",
          () => {
            state.removeConfirmId = state.removeConfirmId === provider.id ? "" : provider.id
            state.editingProviderId = ""
            state.editingModelId = ""
            state.capabilityOpenId = ""
            state.limitsOpenId = ""
            state.limitsDraft = null
            state.limitsErrors = { context: "", output: "" }
            state.limitsNotice = null
            state.listNotice = null
            renderProviderRegion()
          },
          {
            ariaLabel: localize(`移除连接：${displayName}`, `Remove connection: ${displayName}`),
            dataAction: "provider-remove",
            disabled: Boolean(state.limitsBusy),
          },
        )
        removeButton.setAttribute("data-remove-provider", provider.id)
        actions.push(removeButton)
      }
    }
    const heading = makeElement(doc, "h4", {
      className: "models-provider-name",
      text: displayName,
      props: { tabIndex: -1 },
      attrs: { "data-provider-heading": provider.id },
    })
    const identityChildren = isEditingProvider
      ? [createRenameForm("provider", provider, null)]
      : [
          makeElement(
            doc,
            "div",
            { className: "models-provider-title-row" },
            heading,
            kindText !== displayName
              ? makeElement(doc, "span", { className: "models-pill", text: kindText })
              : null,
          ),
          provider.baseURL
            ? makeElement(
                doc,
                "p",
                { className: "models-endpoint" },
                makeElement(doc, "span", {
                  className: "models-endpoint-label",
                  text: localize("端点", "Endpoint"),
                }),
                makeElement(doc, "code", { text: provider.baseURL }),
              )
            : null,
        ]
    const card = makeElement(
      doc,
      "article",
      { className: "models-provider", attrs: { "data-provider-card": provider.id } },
      makeElement(
        doc,
        "div",
        { className: "models-provider-header" },
        makeElement(doc, "div", { className: "models-provider-identity" }, ...identityChildren),
        actions.length > 0
          ? makeElement(doc, "div", { className: "models-provider-actions" }, ...actions)
          : null,
      ),
    )

    if (state.removeConfirmId === provider.id) {
      const confirmRemove = makeElement(
        doc,
        "button",
        {
          className: "button danger models-small-button",
          text: localize("确认移除", "Remove"),
          props: { type: "button" },
        },
      )
      const cancelRemove = button(
        doc,
        localize("取消", "Cancel"),
        "button ghost models-small-button",
        () => {
          state.removeConfirmId = ""
          renderProviderRegion()
          applyFocus({ type: "provider-heading", id: provider.id })
        },
      )
      const removeError = makeElement(doc, "p", {
        className: "inline-error",
        attrs: { role: "alert", hidden: true },
      })
      confirmRemove.addEventListener("click", () => {
        void (async () => {
          if (state.removingProviderId) return
          state.removingProviderId = provider.id
          confirmRemove.disabled = true
          cancelRemove.disabled = true
          removeError.hidden = true
          confirmRemove.textContent = localize("正在移除…", "Removing…")
          let result
          let thrown
          try {
            result = await ctx.invoke("models.remove-custom", { providerId: provider.id, confirmed: true })
          } catch (error) {
            thrown = error
          }
          if (!alive()) return
          state.removingProviderId = ""
          if (result?.ok === true) {
            state.removeConfirmId = ""
            state.data.providers = state.data.providers.filter((item) => item.id !== provider.id)
            state.data.models = state.data.models.filter((item) => item.providerId !== provider.id)
            const baseMessage = localize(`已移除连接「${displayName}」。`, `Removed connection “${displayName}”.`)
            const warning = result.warning ? warningMessage(result.warning, localize) : ""
            state.listNotice = { tone: warning ? "info" : "success", text: warning ? `${baseMessage} ${warning}` : baseMessage }
            ctx.notify(state.listNotice.text)
            renderProviderRegion()
            await loadOverview({ quiet: true })
            return
          }
          confirmRemove.disabled = false
          cancelRemove.disabled = false
          confirmRemove.textContent = localize("确认移除", "Remove")
          removeError.textContent = resultFailureMessage(result, thrown, localize)
          removeError.hidden = false
        })()
      })
      card.append(
        makeElement(
          doc,
          "div",
          { className: "models-remove-confirm", attrs: { role: "group", "aria-label": localize("确认移除连接", "Confirm connection removal") } },
          makeElement(doc, "p", {
            text: localize(
              `从工作区移除「${displayName}」？这不会卸载或更改模型服务本身。`,
              `Remove “${displayName}” from the workspace? This does not uninstall or change the model service itself.`,
            ),
          }),
          makeElement(doc, "div", { className: "models-form-actions" }, confirmRemove, cancelRemove),
          removeError,
        ),
      )
    }

    const advanced = state.advanced === true
    const expandedList = state.expandedModelLists.has(provider.id)
    const collapsible = !advanced && providerModels.length > 6
    const visibleModels = collapsible && !expandedList ? providerModels.slice(0, 6) : providerModels
    const modelList = makeElement(doc, "div", { className: "models-model-list" })
    for (const model of visibleModels) {
      const rawId = rawModelId(model)
      if (!advanced) {
        modelList.append(
          makeElement(
            doc,
            "div",
            {
              className: "models-model is-simple",
              attrs: { "data-model-row": model.id },
            },
            makeElement(
              doc,
              "div",
              { className: "models-model-main models-model-main-simple" },
              makeElement(doc, "strong", {
                className: "models-model-name",
                text: modelDisplayName(model, localize),
              }),
              makeElement(doc, "code", {
                className: "models-raw-id",
                text: rawId,
                attrs: { title: localize("原始模型 ID", "Original model ID") },
              }),
            ),
          ),
        )
        continue
      }
      const isEditingModel = state.editingModelId === model.id
      const capabilityOpen = state.capabilityOpenId === model.id
      const limitsOpen = state.limitsOpenId === model.id
      const modelNode = makeElement(doc, "div", {
        className: "models-model",
        attrs: { "data-model-row": model.id },
      })
      if (isEditingModel) {
        modelNode.append(createRenameForm("model", provider, model))
      } else {
        const renameModelButton = button(
          doc,
          localize("改名", "Rename"),
          "link-button models-action-link",
          () => {
            state.editingModelId = model.id
            state.editingProviderId = ""
            state.capabilityOpenId = ""
            state.limitsOpenId = ""
            state.limitsDraft = null
            state.limitsErrors = { context: "", output: "" }
            state.limitsNotice = null
            state.removeConfirmId = ""
            state.listNotice = null
            state.focusAfter = { type: "model-name-input", id: model.id }
            renderProviderRegion()
            applyFocus(state.focusAfter)
            state.focusAfter = null
          },
          {
            ariaLabel: localize(`修改模型备注名：${modelDisplayName(model, localize)}`, `Rename model: ${modelDisplayName(model, localize)}`),
            dataAction: "model-rename",
            disabled: Boolean(state.limitsBusy),
          },
        )
        renameModelButton.setAttribute("data-rename-model", model.id)
        const capabilityButton = button(
          doc,
          capabilityOpen ? localize("收起设置", "Hide settings") : localize("能力设置", "Capabilities"),
          "button ghost models-small-button models-capability-button",
          () => {
            if (state.limitsBusy) return
            state.capabilityOpenId = capabilityOpen ? "" : model.id
            state.editingProviderId = ""
            state.editingModelId = ""
            state.limitsOpenId = ""
            state.limitsDraft = null
            state.limitsErrors = { context: "", output: "" }
            state.limitsNotice = null
            state.removeConfirmId = ""
            state.focusAfter = capabilityOpen ? { type: "capability", id: model.id } : null
            renderProviderRegion()
            if (state.focusAfter) {
              applyFocus(state.focusAfter)
              state.focusAfter = null
            } else {
              const editor = findByData(providerRegion, "data-capability-editor", model.id)
              const firstField = editor?.querySelector("select, input")
              focusSoon(() => firstField?.focus())
            }
          },
          {
            ariaLabel: localize(`设置能力：${modelDisplayName(model, localize)}`, `Set capabilities: ${modelDisplayName(model, localize)}`),
            expanded: capabilityOpen,
            controls: `capability-${model.id}`,
            dataAction: "capability-toggle",
            disabled: Boolean(state.limitsBusy),
          },
        )
        capabilityButton.setAttribute("data-capability-toggle", model.id)
        const limitsButton = button(
          doc,
          limitsOpen ? localize("收起校准", "Hide calibration") : localize("校准窗口", "Calibrate"),
          "button ghost models-small-button models-limits-button",
          () => {
            if (state.limitsBusy) return
            if (limitsOpen) {
              state.limitsOpenId = ""
              state.limitsDraft = null
              state.limitsErrors = { context: "", output: "" }
              if (state.limitsNotice?.modelId === model.id) state.limitsNotice = null
              state.focusAfter = { type: "limits-toggle", id: model.id }
              renderProviderRegion()
              applyFocus(state.focusAfter)
              state.focusAfter = null
              return
            }
            state.limitsOpenId = model.id
            state.limitsDraft = null
            state.limitsErrors = { context: "", output: "" }
            state.limitsNotice = null
            state.capabilityOpenId = ""
            state.editingProviderId = ""
            state.editingModelId = ""
            state.removeConfirmId = ""
            state.listNotice = null
            renderProviderRegion()
            applyFocus({ type: "limits-context", id: model.id })
          },
          {
            ariaLabel: localize(
              `校准模型窗口：${modelDisplayName(model, localize)}`,
              `Calibrate model limits: ${modelDisplayName(model, localize)}`,
            ),
            expanded: limitsOpen,
            controls: `limits-${model.id}`,
            dataAction: "limits-toggle",
            disabled: Boolean(state.limitsBusy),
          },
        )
        limitsButton.setAttribute("data-limits-toggle", model.id)
        modelNode.append(
          makeElement(
            doc,
            "div",
            { className: "models-model-main" },
            makeElement(
              doc,
              "div",
              { className: "models-model-identity" },
              makeElement(doc, "div", { className: "models-model-title-row" }, makeElement(doc, "strong", {
                className: "models-model-name",
                text: modelDisplayName(model, localize),
              }), renameModelButton),
              makeElement(doc, "code", {
                className: "models-raw-id",
                text: rawId,
                attrs: { title: localize("原始模型 ID", "Original model ID") },
              }),
            ),
            buildCapabilityTags(model),
            makeElement(doc, "div", { className: "models-model-actions" }, capabilityButton, limitsButton),
          ),
        )
      }
      if (capabilityOpen && !isEditingModel) {
        const editor = createCapabilityEditor(model)
        editor.id = `capability-${model.id}`
        modelNode.append(editor)
      }
      if (limitsOpen && !isEditingModel) {
        const editor = createLimitEditor(model)
        editor.id = `limits-${model.id}`
        modelNode.append(editor)
      }
      modelNode.append(buildModelFacts(model))
      modelNode.append(buildTestSection(model))
      modelList.append(modelNode)
    }
    card.append(modelList)
    if (collapsible) {
      const showMore = button(
        doc,
        expandedList
          ? localize("收起", "Show fewer")
          : localize(`显示全部 ${providerModels.length} 个`, `Show all ${providerModels.length}`),
        "link-button models-show-more",
        () => {
          if (expandedList) state.expandedModelLists.delete(provider.id)
          else state.expandedModelLists.add(provider.id)
          renderProviderRegion()
        },
        {
          expanded: expandedList,
          dataAction: "toggle-model-list",
        },
      )
      showMore.setAttribute("data-provider-more", provider.id)
      card.append(makeElement(doc, "div", { className: "models-show-more-row" }, showMore))
    }
    return card
  }

  async function loadOverview(options = {}) {
    const { quiet = false, clearNotice = false, focusAfter = null } = options
    const sequence = ++state.loadSeq
    if (clearNotice) state.listNotice = null
    if (quiet && state.loaded) {
      state.loading = true
      state.refreshError = ""
      renderProviderRegion()
    } else {
      state.loading = true
      state.refreshError = ""
      if (!state.loaded) state.loadError = ""
      renderProviderRegion()
    }
    let result
    let thrown
    try {
      result = await ctx.invoke("models.overview")
    } catch (error) {
      thrown = error
    }
    if (!alive() || sequence !== state.loadSeq) return false
    state.loading = false
    if (result?.ok === true) {
      state.data = {
        generatedAt: typeof result.generatedAt === "string" ? result.generatedAt : "",
        providers: Array.isArray(result.providers) ? result.providers : [],
        models: Array.isArray(result.models) ? result.models : [],
        ignoredEnvKeys: normalizeIgnoredEnvKeys(result.ignoredEnvKeys),
      }
      state.loaded = true
      state.loadError = ""
      state.refreshError = ""
      renderProviderRegion()
      if (focusAfter) applyFocus(focusAfter)
      return true
    }
    const message = resultFailureMessage(result, thrown, localize)
    if (!state.loaded) {
      state.loadError = message
      renderProviderRegion()
      return false
    }
    state.refreshError = localize(
      `刷新模型列表失败：${message}`,
      `Could not refresh the model list: ${message}`,
    )
    renderProviderRegion()
    if (focusAfter) applyFocus(focusAfter)
    return false
  }

  async function loadMagpieStatus() {
    const magpie = state.magpie
    if (magpie.busy) return false
    const sequence = ++magpie.seq
    magpie.busy = "status"
    magpie.notice = null
    renderMagpiePanel()
    let result = null
    try {
      result = await ctx.invoke("models.magpie-status")
    } catch {
      result = null
    }
    if (!alive() || sequence !== magpie.seq) return false
    magpie.busy = ""
    magpie.checked = true
    const normalized = normalizeMagpieStatus(result)
    if (normalized) {
      magpie.status = normalized
      magpie.notice = null
      renderMagpiePanel()
      return true
    }
    magpie.status = null
    magpie.notice = {
      tone: "error",
      text: localize(
        "暂时无法读取喜鹊状态，请稍后点“刷新状态”重试；手动连接与校准不受影响。",
        "Could not read Magpie status right now. Choose Refresh status to retry; manual connections and calibrations are unaffected.",
      ),
    }
    renderMagpiePanel()
    return false
  }

  async function syncMagpie() {
    const magpie = state.magpie
    if (magpie.busy) return
    const sequence = ++magpie.seq
    magpie.busy = "sync"
    magpie.notice = null
    renderMagpiePanel()
    let result = null
    let thrown = false
    try {
      result = await ctx.invoke("models.magpie-sync")
    } catch {
      thrown = true
    }
    if (!alive() || sequence !== magpie.seq) return
    magpie.checked = true
    const normalized = normalizeMagpieStatus(result)
    if (normalized) magpie.status = normalized
    if (!thrown && result?.ok === true && normalized) {
      renderMagpiePanel()
      const refreshed = await loadOverview({ quiet: true })
      if (!alive() || sequence !== magpie.seq) return
      magpie.busy = ""
      if (!refreshed) {
        magpie.notice = {
          tone: "warning",
          text: localize(
            "喜鹊状态已更新，但刷新模型列表失败；请点击顶部“刷新”重试。",
            "Magpie status was updated, but the model list could not refresh. Use Refresh above to retry.",
          ),
        }
      } else if (normalized.connected) {
        const count = normalized.count
        const models = count === 1 ? "model" : "models"
        magpie.notice = {
          tone: "success",
          text: normalized.changed
            ? localize(
                `已同步 ${count} 个模型到工作区，并刷新了列表。`,
                `Synced ${count} ${models} to the workspace and refreshed the list.`,
              )
            : localize(
                `模型目录已是最新（${count} 个模型），已刷新列表。`,
                `The model catalog was already current (${count} ${models}); the list was refreshed.`,
              ),
        }
      } else {
        const code = normalized.code
        magpie.notice =
          code === "disconnected" || !code
            ? {
                tone: "info",
                text: localize(
                  "尚未检测到已启用的喜鹊接入，没有模型可同步；模型列表已刷新。",
                  "No enabled Magpie connection was detected, so no models were synced; the model list was refreshed.",
                ),
              }
            : magpieCodeNotice(code, localize)
      }
    } else {
      magpie.busy = ""
      const fromResult =
        result && typeof result.code === "string" ? cleanServerText(result.code, 40) : ""
      magpie.notice = magpieCodeNotice(normalized?.code || fromResult, localize)
    }
    renderMagpiePanel()
  }

  async function loadMagpieGuideInfo() {
    let info = null
    try {
      info = await ctx.invoke("app.magpie-guide")
    } catch {
      info = null
    }
    if (!alive() || !info || info.configured !== true || typeof info.url !== "string") return
    let guideUrl = ""
    try {
      const parsed = new URL(info.url)
      if (parsed.protocol === "https:" && parsed.hostname === "github.com" && !parsed.port && !parsed.username && !parsed.password) {
        guideUrl = parsed.href
      }
    } catch {
      guideUrl = ""
    }
    if (!guideUrl) return
    magpieGuideLinkLine.replaceChildren(
      doc.createTextNode(localize("主仓库接入指南：", "Main repository setup guide: ")),
      buildLink(doc, guideUrl, localize("在 GitHub 主仓库查看 SciNexus 喜鹊插件接入说明", "SciNexus Magpie plugin setup on GitHub")),
    )
    magpieGuideLinkLine.hidden = false
  }

  async function openMagpiePlugin() {
    const magpie = state.magpie
    if (magpie.busy) return
    const sequence = ++magpie.seq
    magpie.busy = "plugin"
    magpie.notice = null
    renderMagpiePanel()
    let result = null
    let thrown = false
    try {
      result = await ctx.invoke("app.magpie-plugin")
    } catch {
      thrown = true
    }
    if (!alive() || sequence !== magpie.seq) return
    magpie.busy = ""
    if (!thrown && result?.ok === true) {
      magpie.notice = {
        tone: "info",
        text: localize(
          `已打开喜鹊插件链接。安装后，在喜鹊「Agent → 本机」启用「${PLUGIN_DISPLAY_NAME}」并选择模型。如果无法打开，请展开下方接入教程。`,
          `Opened the Magpie plugin link. Install it, enable “${PLUGIN_DISPLAY_NAME}” in Agents → Local and select a model. If the link doesn't work, see Setup & management below.`,
        ),
      }
    } else if (!thrown && result?.code === "local-install") {
      magpieGuide.open = true
      magpie.notice = {
        tone: "info",
        text: localize(
          `尚未配置官方发布源，可按本地方式安装：① 先启动新版工作台 SciNexus 科研枢纽；② 在喜鹊的「插件」页选择添加本地插件文件夹；③ 刷新喜鹊的「Agent」页，找到并启用「${PLUGIN_DISPLAY_NAME}」，再回到这里点“同步到工作区”。`,
          `The official release source is not configured. Install locally: (1) start the new SciNexus workbench first; (2) in Magpie’s Plugins page, add the local plugin folder; (3) refresh Magpie’s Agents page, enable “${PLUGIN_DISPLAY_NAME}”, then return here and choose Sync to workspace.`,
        ),
      }
    } else {
      magpie.notice = {
        tone: "error",
        text: localize(
          "暂时无法打开 SciNexus 科研枢纽主仓库接入指南。可按下方「接入教程与管理说明」在喜鹊中添加本地插件文件夹，再回到这里同步。",
          "Couldn’t open the SciNexus main repository setup guide. Follow “Setup & management” below to add the local plugin folder in Magpie, then return here to sync.",
        ),
      }
    }
    renderMagpiePanel()
  }

  async function openMagpieManage() {
    const magpie = state.magpie
    if (magpie.busy) return
    const sequence = ++magpie.seq
    magpie.busy = "manage"
    magpie.notice = null
    renderMagpiePanel()
    let result = null
    let thrown = false
    try {
      result = await ctx.invoke("app.magpie-manage")
    } catch {
      thrown = true
    }
    if (!alive() || sequence !== magpie.seq) return
    magpie.busy = ""
    if (thrown || (result && result.ok === false)) {
      magpie.notice = {
        tone: "error",
        text: localize(
          "暂时无法打开接入说明，请稍后重试；手动 API 不受影响。",
          "Couldn’t open the setup guide. Try again shortly; manual API connections are unaffected.",
        ),
      }
    } else {
      const docs = result && result.mode === "magpie-docs"
      magpie.notice = {
        tone: "info",
        text: docs
          ? localize(
              "已打开喜鹊插件管理说明。是否使用喜鹊由你决定，不影响手动 API。",
              "Opened Magpie’s plugin management guide. Using Magpie is optional and does not affect manual API connections.",
            )
          : localize(
              "已打开 SciNexus 科研枢纽主仓库接入指南。是否使用喜鹊由你决定，不影响手动 API。",
              "Opened the SciNexus main repository setup guide. Using Magpie is optional and does not affect manual API connections.",
            ),
      }
    }
    renderMagpiePanel()
  }

  const wizardHost = makeElement(doc, "div", { className: "models-wizard-host" })
  const wizardEnvSlot = makeElement(doc, "div", { className: "models-env-slot models-env-slot-after-card" })
  const wizardSection = makeElement(
    doc,
    "section",
    {
      className: "models-wizard",
      attrs: { id: "models-wizard", "aria-label": localize("接入模型", "Connect a model") },
    },
    wizardHost,
    wizardEnvSlot,
  )

  const alternativeStatus = makeElement(doc, "p", {
    className: "models-inline-status models-alternative-status",
    attrs: { role: "status", hidden: true },
  })
  const alternativeButtons = new Map()
  function createAlternativeButton(method, title, description) {
    const buttonNode = button(
      doc,
      "",
      "models-alt-button",
      () => void openWorkspaceFor(method),
      {
        ariaLabel: localize(`${title}：${description}打开工作区。`, `${title}: ${description} Opens the workspace.`),
        dataAction: `alternative-${method}`,
      },
    )
    buttonNode.append(
      makeElement(
        doc,
        "span",
        { className: "models-alt-copy" },
        makeElement(doc, "strong", { text: title }),
        makeElement(doc, "span", { className: "models-alt-desc", text: description }),
      ),
      makeElement(doc, "span", {
        className: "models-alt-arrow",
        text: "→",
        attrs: { "aria-hidden": "true" },
      }),
    )
    alternativeButtons.set(method, buttonNode)
    return buttonNode
  }
  const alternativesTitleId = nextId("alternatives-title")
  const alternativesPanel = makeElement(
    doc,
    "section",
    { className: "models-alternatives", attrs: { "aria-labelledby": alternativesTitleId } },
    makeElement(doc, "h4", {
      text: localize("已有服务商订阅或使用本地服务？", "Already have a provider subscription or a local service?"),
      attrs: { id: alternativesTitleId },
    }),
    makeElement(doc, "p", {
      className: "models-alt-intro",
      text: localize(
        "想自行填写 API，直接使用上方表单即可。下面这些方式会打开工作区，在模型设置中继续。",
        "To enter an API yourself, use the form above. These options open the workspace to continue in model settings.",
      ),
    }),
    makeElement(
      doc,
      "div",
      { className: "models-alt-list" },
      createAlternativeButton(
        "subscription",
        localize("已有服务商订阅", "Existing provider subscription"),
        localize(
          "用你在服务商处已有的订阅账号登录。",
          "Sign in with a subscription account you already have with a provider.",
        ),
      ),
      createAlternativeButton(
        "local",
        localize("本地服务（Ollama / LM Studio）", "Local service (Ollama / LM Studio)"),
        localize("管理在本机运行的模型服务。", "Manage model services running on this device."),
      ),
      createAlternativeButton(
        "api-key",
        localize("自行接入（服务商 API 密钥）", "Self-managed (provider API key)"),
        localize("在工作区的模型设置中管理服务商 API 密钥。", "Manage provider API keys in the workspace's model settings."),
      ),
    ),
    makeElement(doc, "p", {
      className: "models-help models-alt-note",
      text: localize(
        "打开工作区后，由你自行决定是否登录、启用或保存配置。",
        "After the workspace opens, you decide whether to sign in, enable, or save anything.",
      ),
    }),
    alternativeStatus,
  )
  function buildOfficialServicePanel() {
    const panel = makeElement(doc, "div", { className: "models-service-copy-wrap" })
    appendOfficialServiceCopy(doc, panel, localize)
    return panel
  }
  const acePanelId = nextId("ace-details")
  const acePanel = buildOfficialServicePanel()
  acePanel.id = acePanelId
  const aceHint = () => state.aceOpen
    ? localize("收起", "Hide")
    : localize("查看说明与启用指引", "Details and setup")
  const aceLabel = makeElement(doc, "span", {
    className: "models-ace-hint",
    text: aceHint(),
  })
  function syncAcePanel() {
    acePanel.hidden = !state.aceOpen
    aceButton.setAttribute("aria-expanded", state.aceOpen ? "true" : "false")
    aceLabel.textContent = aceHint()
  }
  const aceButton = makeElement(
    doc,
    "button",
    {
      className: "models-ace-toggle",
      attrs: {
        "aria-expanded": state.aceOpen ? "true" : "false",
        "aria-controls": acePanelId,
        "data-action": "ace-toggle",
      },
      props: { type: "button" },
      on: {
        click: () => {
          state.aceOpen = !state.aceOpen
          syncAcePanel()
        },
      },
    },
    makeElement(doc, "span", {
      text: localize(
        "原作者独立运营的托管服务（Ace）",
        "Independently operated hosted service from the original authors (Ace)",
      ),
    }),
    aceLabel,
  )
  const aceRegion = makeElement(doc, "div", { className: "models-ace-region" }, aceButton, acePanel)
  syncAcePanel()

  function resetWizard() {
    const wizard = state.wizard
    state.discoverySeq += 1
    wizard.address = ""
    wizard.key = ""
    wizard.revealKey = false
    wizard.addressError = ""
    wizard.keyError = ""
    wizard.discovery = null
    wizard.discovering = false
    wizard.discoveryError = ""
    wizard.selection = new Map()
    wizard.connectionName = defaultConnectionName(localize)
    wizard.manualIdsText = ""
    wizard.providerId = ""
    wizard.contextLimit = ""
    wizard.manualOpen = false
    wizard.manualMode = false
    wizard.forceProviderSettings = false
    wizard.saving = false
    wizard.saveError = ""
  }

  function renderWizard() {
    const ready = state.loaded
    const hasConnections = hasConnectedModels()
    addModelButton.hidden = !(ready && hasConnections)
    addModelButton.setAttribute("aria-expanded", state.formOpen ? "true" : "false")
    if (!ready || (hasConnections && !state.formOpen)) {
      wizardSection.hidden = true
      wizardHost.replaceChildren()
      return
    }
    wizardSection.hidden = false
    wizardHost.replaceChildren(buildConnectCard(hasConnections))
    if (!hasConnections) wizardEnvSlot.append(envNotice)
  }

  async function runDiscovery() {
    const wizard = state.wizard
    if (wizard.discovering || wizard.saving) return
    const checked = inspectServiceAddress(wizard.address, localize)
    if (!checked.ok) {
      wizard.addressError = checked.message
      renderWizard()
      applyFocus({ type: "address" })
      return
    }
    if (wizard.key.length > MAX_KEY_LENGTH || /[\u0000-\u001f\u007f]/.test(wizard.key)) {
      wizard.keyError = localize(
        "密钥包含无效字符或长度超过限制，请检查后重试。",
        "The key contains invalid characters or is too long. Check it and try again.",
      )
      renderWizard()
      applyFocus({ type: "key" })
      return
    }
    wizard.address = checked.normalized
    wizard.addressError = ""
    wizard.keyError = ""
    const sequence = ++state.discoverySeq
    wizard.discovering = true
    wizard.discovery = null
    wizard.discoveryError = ""
    wizard.saveError = ""
    wizard.selection = new Map()
    wizard.manualMode = false
    renderWizard()
    const payload = { url: wizard.address }
    const trimmedKey = wizard.key.trim()
    if (trimmedKey) payload.key = trimmedKey
    let result
    let thrown
    try {
      result = await ctx.invoke("models.discover", payload)
    } catch (error) {
      thrown = error
    }
    if (!alive() || sequence !== state.discoverySeq) return
    wizard.discovering = false
    if (result?.ok === true && Array.isArray(result.models)) {
      const discoveredModels = result.models.filter(
        (item) => item && typeof item === "object" && typeof item.id === "string" && item.id.trim(),
      )
      wizard.discovery = {
        baseURL:
          typeof result.baseURL === "string" && result.baseURL.trim()
            ? result.baseURL.trim()
            : wizard.address,
        metadataAvailable: result.metadataAvailable === true,
        models: discoveredModels,
      }
      wizard.selection = new Map(
        discoveredModels.map((item) => [item.id, { checked: true, remark: "" }]),
      )
      wizard.discoveryError = ""
    } else {
      wizard.discovery = null
      wizard.selection = new Map()
      wizard.discoveryError = friendlyDiscoveryError(result, thrown, localize)
    }
    renderWizard()
    if (wizard.discovery && wizard.discovery.models.length > 0) applyFocus({ type: "model-choice" })
    else applyFocus({ type: "manual-models" })
  }

  function toggleAdvancedMode() {
    if (state.limitsBusy) return
    const next = !state.advanced
    state.advanced = next
    writeAdvancedMode(next)
    if (!next) {
      state.editingModelId = ""
      state.capabilityOpenId = ""
      state.limitsOpenId = ""
      state.limitsDraft = null
      state.limitsErrors = { context: "", output: "" }
      state.limitsNotice = null
      state.aceOpen = false
      syncAcePanel()
    }
    syncAdvancedUi()
    renderProviderRegion()
    syncAlternativeControls()
  }

  function syncAdvancedUi() {
    page.classList.toggle("is-advanced", state.advanced)
    advancedSwitch.setAttribute("aria-checked", state.advanced ? "true" : "false")
    if (advancedRegion) advancedRegion.hidden = !state.advanced
  }

  function buildConnectCard(hasConnections) {
    const wizard = state.wizard
    const titleId = nextId("connect-title")
    const card = makeElement(doc, "section", {
      className: "models-connect-card",
      attrs: { "data-connect-card": "true", "aria-labelledby": titleId },
    })
    card.append(
      makeElement(doc, "h3", {
        text: hasConnections
          ? localize("接入新模型", "Connect a new model")
          : localize("接入你的第一个模型", "Connect your first model"),
        attrs: { id: titleId },
      }),
      makeElement(
        doc,
        "p",
        { className: "models-connect-intro" },
        makeElement(doc, "strong", {
          text: hasConnections
            ? localize("自行接入：", "Self-managed:")
            : localize("自行接入 API：", "Self-managed API:"),
        }),
        doc.createTextNode(
          localize(
            "填写服务商 API、模型转接工具或本地服务提供的 OpenAI 兼容地址；需要密钥时再填写，本地服务通常可以留空。",
            " Enter an OpenAI-compatible address from a provider, a model relay tool, or a local service. Add a key if the service needs one; local services can usually leave it blank.",
          ),
        ),
      ),
    )

    const discovery = wizard.discovery
    const discoveredModels = discovery && Array.isArray(discovery.models) ? discovery.models : []
    const hasDiscoveredModels = discoveredModels.length > 0
    const manualPhase =
      !wizard.discovering &&
      (wizard.manualMode ||
        Boolean(wizard.discoveryError) ||
        (Boolean(discovery) && discoveredModels.length === 0))
    const reviewPhase = !wizard.discovering && !manualPhase && hasDiscoveredModels
    const initialPhase = !wizard.discovering && !manualPhase && !hasDiscoveredModels

    let selectedLabel = null
    let footerHint = null
    let saveButton = null
    let saveErrorNode = null

    function clearSaveError() {
      if (!wizard.saveError) return
      wizard.saveError = ""
      if (saveErrorNode) {
        saveErrorNode.textContent = ""
        saveErrorNode.hidden = true
      }
    }

    function selectedCount() {
      const models = wizard.discovery && Array.isArray(wizard.discovery.models) ? wizard.discovery.models : []
      let count = 0
      for (const item of models) {
        if (wizard.selection.get(item.id)?.checked) count += 1
      }
      return count
    }

    function manualCount() {
      return parseManualIds(wizard.manualIdsText).length
    }

    function syncSelectionControls() {
      if (!selectedLabel || !saveButton || !footerHint) return
      const total = selectedCount() + manualCount()
      selectedLabel.textContent = localize(`已选 ${total} 个`, `${total} selected`)
      saveButton.disabled = wizard.saving || total === 0
      if (total === 0) {
        footerHint.textContent = localize(
          "至少勾选一个模型，或填写模型 ID 后即可保存。",
          "Select at least one model or enter a model ID to save.",
        )
        footerHint.hidden = false
      } else if (state.advanced) {
        footerHint.textContent = localize(
          "未提供的能力会在接入后标为「未知」，可随时手动设置。",
          "Capabilities not provided are marked Unknown after connecting and can be set manually at any time.",
        )
        footerHint.hidden = false
      } else {
        footerHint.textContent = ""
        footerHint.hidden = true
      }
    }

    function buildConnectorFooter() {
      const initialCopy = localize(
        "密钥默认遮盖，不会保存为草稿。点击「连接并读取模型」只读取模型目录，不调用模型；勾选并保存后才会接入。",
        "Keys are masked by default and never saved as a draft. “Connect and fetch models” only reads the model catalog; no model is called. Models are connected after you select them and save.",
      )
      const afterDiscoveryCopy = reviewPhase
        ? localize(
            "密钥默认遮盖，不会保存为草稿。勾选并保存后才会接入；不会自动调用模型。",
            "Keys are masked by default and never saved as a draft. Models are connected only after you select them and save; no model is called automatically.",
          )
        : localize(
            "密钥默认遮盖，不会保存为草稿。填写模型并保存后才会接入；不会自动调用模型。",
            "Keys are masked by default and never saved as a draft. Models are connected only after you enter them and save; no model is called automatically.",
          )
      return [
        makeElement(doc, "p", {
          className: "models-connect-footnote",
          text: wizard.discovering || initialPhase ? initialCopy : afterDiscoveryCopy,
        }),
      ]
    }

    function createManualControls() {
      const manualHelpId = nextId("manual-models-help")
      const manualInputId = nextId("manual-models")
      const providerIdInputId = nextId("provider-id")
      const contextInputId = nextId("context-limit")
      const manualInput = makeElement(doc, "textarea", {
        props: {
          id: manualInputId,
          value: wizard.manualIdsText,
          rows: 3,
          spellcheck: false,
          placeholder: "my-model\norg/another-model",
          disabled: wizard.saving,
        },
        attrs: {
          "data-manual-models": "true",
          "aria-describedby": manualHelpId,
        },
        on: {
          input: (event) => {
            wizard.manualIdsText = event.target.value
            clearSaveError()
            syncSelectionControls()
          },
        },
      })
      const providerIdInput = makeElement(doc, "input", {
        props: {
          id: providerIdInputId,
          type: "text",
          value: wizard.providerId,
          autocomplete: "off",
          spellcheck: false,
          placeholder: localize("例如 my-service", "e.g. my-service"),
          disabled: wizard.saving,
        },
        attrs: { "data-manual-provider": "true" },
        on: {
          input: (event) => {
            wizard.providerId = event.target.value
            clearSaveError()
          },
        },
      })
      const contextInput = makeElement(doc, "input", {
        props: {
          id: contextInputId,
          type: "number",
          value: wizard.contextLimit,
          placeholder: localize("1024–2097152；留空用上游默认", "1024–2097152; blank uses the upstream default"),
          disabled: wizard.saving,
        },
        attrs: {
          min: String(MIN_CONTEXT_LIMIT),
          max: String(MAX_CONTEXT_LIMIT),
          step: "1",
          "data-manual-context": "true",
        },
        on: {
          input: (event) => {
            wizard.contextLimit = event.target.value
            clearSaveError()
          },
        },
      })
      const manualField = makeElement(
        doc,
        "div",
        { className: "models-field" },
        makeElement(doc, "label", {
          text: localize("模型 ID（每行一个）", "Model IDs (one per line)"),
          attrs: { for: manualInputId },
        }),
        manualInput,
      )
      const manualGrid = makeElement(
        doc,
        "div",
        { className: "models-manual-grid" },
        makeElement(
          doc,
          "div",
          { className: "models-field" },
          makeElement(doc, "label", {
            text: localize("提供商 ID（可选，唯一）", "Provider ID (optional, unique)"),
            attrs: { for: providerIdInputId },
          }),
          providerIdInput,
        ),
        makeElement(
          doc,
          "div",
          { className: "models-field" },
          makeElement(doc, "label", {
            text: localize("统一上下文上限（可选）", "Shared context limit (optional)"),
            attrs: { for: contextInputId },
          }),
          contextInput,
        ),
      )
      return {
        manualInput,
        providerIdInput,
        contextInput,
        manualField,
        manualGrid,
        manualHelpId,
      }
    }

    function createConnectionNameField(disabled) {
      const id = nextId("connection-name")
      const input = makeElement(doc, "input", {
        props: {
          id,
          type: "text",
          value: wizard.connectionName,
          maxLength: 120,
          autocomplete: "off",
          placeholder: defaultConnectionName(localize),
          disabled,
        },
        attrs: { "data-connection-name": "true" },
        on: {
          input: (event) => {
            wizard.connectionName = event.target.value
            clearSaveError()
          },
        },
      })
      return makeElement(
        doc,
        "div",
        { className: "models-field models-connection-name-field" },
        makeElement(doc, "label", {
          text: localize("连接名", "Connection name"),
          attrs: { for: id },
        }),
        input,
        makeElement(doc, "p", {
          className: "models-help",
          text: localize(
            "默认使用「本地转接」，可改成容易辨认的名称。",
            "Defaults to “Local relay”; change it to something recognizable.",
          ),
        }),
      )
    }

    function createSavedErrorNode() {
      const node = makeElement(doc, "p", {
        className: "inline-error models-save-error",
        text: wizard.saveError,
        attrs: { role: "alert", hidden: !wizard.saveError },
      })
      saveErrorNode = node
      return node
    }

    function createSaveBar(extraActions = []) {
      selectedLabel = makeElement(doc, "span", { className: "models-selected-count" })
      footerHint = makeElement(doc, "span", { className: "models-save-hint" })
      saveButton = makeElement(doc, "button", {
        className: "button primary models-next-button models-save-button",
        text: wizard.saving ? localize("正在保存…", "Saving…") : localize("保存", "Save"),
        props: { type: "submit", disabled: wizard.saving },
        attrs: { "data-wizard-save": "true", "data-action": "connect-save" },
      })
      return makeElement(
        doc,
        "div",
        { className: "models-save-bar" },
        makeElement(doc, "div", { className: "models-save-meta" }, selectedLabel, footerHint),
        makeElement(
          doc,
          "div",
          { className: "models-save-actions" },
          ...extraActions,
          saveButton,
        ),
      )
    }

    function createBasicForm(disabled) {
      const addressId = nextId("address")
      const keyId = nextId("key")
      const addressErrorId = nextId("address-error")
      const keyErrorId = nextId("key-error")
      const addressInput = makeElement(doc, "input", {
        props: {
          id: addressId,
          type: "text",
          inputMode: "url",
          value: wizard.address,
          autocomplete: "off",
          spellcheck: false,
          placeholder: "https://api.example.com/v1",
          disabled,
        },
        attrs: {
          "data-models-address": "true",
          "aria-required": "true",
          "aria-invalid": wizard.addressError ? "true" : "false",
          "aria-describedby": addressErrorId,
        },
        on: {
          input: (event) => {
            wizard.address = event.target.value
            if (wizard.addressError) {
              wizard.addressError = ""
              addressErrorNode.hidden = true
              addressInput.setAttribute("aria-invalid", "false")
            }
          },
        },
      })
      const addressErrorNode = makeElement(doc, "p", {
        className: "inline-error models-field-error",
        text: wizard.addressError,
        attrs: { id: addressErrorId, role: "alert", hidden: !wizard.addressError },
      })
      const keyInput = makeElement(doc, "input", {
        props: {
          id: keyId,
          type: wizard.revealKey ? "text" : "password",
          value: wizard.key,
          maxLength: MAX_KEY_LENGTH,
          autocomplete: "new-password",
          spellcheck: false,
          placeholder: "sk-…",
          disabled,
        },
        attrs: {
          "data-models-key": "true",
          "aria-invalid": wizard.keyError ? "true" : "false",
          "aria-describedby": keyErrorId,
        },
        on: {
          input: (event) => {
            wizard.key = event.target.value
            if (wizard.keyError) {
              wizard.keyError = ""
              keyErrorNode.hidden = true
              keyInput.setAttribute("aria-invalid", "false")
            }
          },
        },
      })
      const keyErrorNode = makeElement(doc, "p", {
        className: "inline-error models-field-error",
        text: wizard.keyError,
        attrs: { id: keyErrorId, role: "alert", hidden: !wizard.keyError },
      })
      const revealButton = button(
        doc,
        wizard.revealKey ? localize("隐藏", "Hide") : localize("显示", "Show"),
        "link-button models-reveal-button",
        () => {
          if (disabled) return
          wizard.revealKey = !wizard.revealKey
          keyInput.type = wizard.revealKey ? "text" : "password"
          revealButton.textContent = wizard.revealKey ? localize("隐藏", "Hide") : localize("显示", "Show")
          revealButton.setAttribute("aria-pressed", wizard.revealKey ? "true" : "false")
          keyInput.focus()
        },
        { ariaLabel: localize("显示或隐藏 API 密钥", "Show or hide API key") },
      )
      revealButton.setAttribute("aria-pressed", wizard.revealKey ? "true" : "false")
      revealButton.disabled = disabled
      const fields = makeElement(
        doc,
        "div",
        { className: "models-connect-fields" },
        makeElement(
          doc,
          "div",
          { className: "models-field models-address-field" },
          makeElement(doc, "label", {
            text: localize("接口地址（OpenAI 兼容）", "API address (OpenAI-compatible)"),
            attrs: { for: addressId },
          }),
          addressInput,
          addressErrorNode,
        ),
        makeElement(
          doc,
          "div",
          { className: "models-field models-key-field" },
          makeElement(
            doc,
            "div",
            { className: "models-field-label-row" },
            makeElement(doc, "label", {
              text: localize("API 密钥", "API key"),
              attrs: { for: keyId },
            }),
            makeElement(
              doc,
              "span",
              { className: "models-key-tools" },
              makeElement(doc, "span", {
                className: "models-key-note",
                text: localize("本地服务可留空", "Optional for local services"),
              }),
              revealButton,
            ),
          ),
          keyInput,
          keyErrorNode,
        ),
      )
      const submitButton = makeElement(doc, "button", {
        className: "button primary models-connect-submit",
        text: wizard.discovering
          ? localize("正在读取模型…", "Fetching models…")
          : localize("连接并读取模型", "Connect and fetch models"),
        props: { type: "submit", disabled: disabled || wizard.saving },
        attrs: {
          "data-action": "connect-submit",
          "aria-busy": wizard.discovering ? "true" : "false",
        },
      })
      const manualButton =
        state.advanced && !disabled
          ? button(
              doc,
              localize("手动填写模型 ID", "Enter model IDs manually"),
              "link-button models-action-link",
              () => {
                const checked = inspectServiceAddress(wizard.address, localize)
                if (!checked.ok) {
                  wizard.addressError = checked.message
                  renderWizard()
                  applyFocus({ type: "address" })
                  return
                }
                if (wizard.key.length > MAX_KEY_LENGTH || /[\u0000-\u001f\u007f]/.test(wizard.key)) {
                  wizard.keyError = localize(
                    "密钥包含无效字符或长度超过限制，请检查后重试。",
                    "The key contains invalid characters or is too long. Check it and try again.",
                  )
                  renderWizard()
                  applyFocus({ type: "key" })
                  return
                }
                wizard.address = checked.normalized
                wizard.addressError = ""
                wizard.keyError = ""
                wizard.discovery = null
                wizard.discoveryError = ""
                wizard.selection = new Map()
                wizard.manualMode = true
                wizard.saveError = ""
                renderWizard()
                applyFocus({ type: "manual-models" })
              },
              { dataAction: "manual-connect" },
            )
          : null
      const actions = makeElement(doc, "div", { className: "models-connect-actions" }, submitButton, manualButton)
      const form = makeElement(
        doc,
        "form",
        {
          className: "models-connect-form",
          attrs: { novalidate: true, "data-connect-form": "true" },
          on: {
            submit: (event) => {
              event.preventDefault()
              if (disabled || wizard.discovering || wizard.saving) return
              const checked = inspectServiceAddress(addressInput.value, localize)
              if (!checked.ok) {
                wizard.addressError = checked.message
                renderWizard()
                applyFocus({ type: "address" })
                return
              }
              if (keyInput.value.length > MAX_KEY_LENGTH || /[\u0000-\u001f\u007f]/.test(keyInput.value)) {
                wizard.keyError = localize(
                  "密钥包含无效字符或长度超过限制，请检查后重试。",
                  "The key contains invalid characters or is too long. Check it and try again.",
                )
                renderWizard()
                applyFocus({ type: "key" })
                return
              }
              wizard.address = checked.normalized
              wizard.key = keyInput.value
              wizard.addressError = ""
              wizard.keyError = ""
              wizard.saveError = ""
              void runDiscovery()
            },
          },
        },
        fields,
        actions,
        wizard.discovering
          ? makeElement(
              doc,
              "div",
              { className: "models-connect-loading", attrs: { role: "status", "aria-live": "polite" } },
              makeElement(doc, "span", { className: "models-spinner", attrs: { "aria-hidden": "true" } }),
              makeElement(
                doc,
                "div",
                {},
                makeElement(doc, "strong", { text: localize("正在读取模型列表…", "Fetching the model list…") }),
                makeElement(doc, "p", {
                  className: "models-help",
                  text: localize(
                    "只读取模型目录，不会调用模型推理。",
                    "This only reads the model catalog; no inference request is sent.",
                  ),
                }),
              ),
            )
          : null,
      )
      return form
    }

    function createSummary() {
      const endpoint = wizard.discovery?.baseURL || wizard.address
      const editButton = button(
        doc,
        localize("修改地址或密钥", "Edit address or key"),
        "link-button models-action-link",
        () => {
          if (wizard.saving) return
          state.discoverySeq += 1
          wizard.discovering = false
          wizard.discovery = null
          wizard.discoveryError = ""
          wizard.selection = new Map()
          wizard.manualMode = false
          wizard.manualOpen = false
          wizard.saveError = ""
          wizard.addressError = ""
          wizard.keyError = ""
          renderWizard()
          applyFocus({ type: "address" })
        },
        { dataAction: "edit-connection" },
      )
      return makeElement(
        doc,
        "div",
        { className: "models-connect-summary" },
        makeElement(
          doc,
          "div",
          { className: "models-connect-summary-copy" },
          makeElement(doc, "span", {
            className: "models-connect-summary-label",
            text: localize("接口地址", "API address"),
          }),
          makeElement(doc, "code", { text: endpoint }),
          makeElement(doc, "span", {
            className: "models-connect-key-state",
            text: wizard.key.trim() ? localize("密钥已填写", "Key provided") : localize("未填写密钥", "No key"),
          }),
        ),
        editButton,
      )
    }

    function createManualDetails() {
      const manual = createManualControls()
      const details = makeElement(
        doc,
        "details",
        { className: "models-disclosure models-manual" },
        makeElement(doc, "summary", {
          text: localize("手动模型 ID 与提供商设置", "Manual model IDs and provider settings"),
        }),
        makeElement(
          doc,
          "div",
          { className: "models-disclosure-body" },
          makeElement(doc, "p", {
            className: "models-help",
            text: localize(
              "若服务不提供 /models，或需要指定唯一提供商 ID，可在此手动填写模型 ID。ID 留空时会按端口或主机名生成；与已有提供商冲突时不会覆盖。",
              "If the service does not expose /models or you need a unique provider ID, enter model IDs manually here. Leave the ID blank to derive one from the port or hostname; existing providers are never overwritten.",
            ),
            attrs: { id: manual.manualHelpId },
          }),
          manual.manualField,
          manual.manualGrid,
        ),
      )
      details.open = wizard.manualOpen === true
      details.addEventListener("toggle", () => {
        wizard.manualOpen = details.open
      })
      return details
    }

    function showSaveError(message, focusType) {
      wizard.saveError = message
      if (focusType && typeof focusType === "string" && focusType.startsWith("manual")) {
        wizard.manualOpen = true
      }
      renderWizard()
      applyFocus(focusType ? { type: focusType } : { type: "save" })
    }

    async function saveConnection() {
      if (wizard.saving) return
      const activeDiscovery = wizard.discovery
      const activeModels = activeDiscovery && Array.isArray(activeDiscovery.models) ? activeDiscovery.models : []
      const chosenModels = []
      const seen = new Set()
      for (const item of activeModels) {
        const choice = wizard.selection.get(item.id)
        if (!choice?.checked || seen.has(item.id)) continue
        seen.add(item.id)
        const remark = typeof choice.remark === "string" ? choice.remark.trim() : ""
        chosenModels.push({ ...item, name: remark || "" })
      }
      const manualIds = parseManualIds(wizard.manualIdsText)
      if (manualIds.some((id) => id.length > MAX_MODEL_ID_LENGTH)) {
        showSaveError(
          localize("模型 ID 过长（最多 200 个字符）。", "A model ID is too long (maximum 200 characters)."),
          "manual-models",
        )
        return
      }
      for (const id of manualIds) {
        if (seen.has(id)) continue
        seen.add(id)
        chosenModels.push({ id })
      }
      if (chosenModels.length === 0) {
        showSaveError(
          localize(
            "请至少选择一个模型，或填写手动模型 ID。",
            "Select at least one model or enter a manual model ID.",
          ),
          "manual-models",
        )
        return
      }
      if (chosenModels.length > MAX_MODELS) {
        showSaveError(localize("一次最多接入 500 个模型。", "Connect at most 500 models at once."), null)
        return
      }
      const includeProviderSettings = state.advanced || wizard.forceProviderSettings
      let contextLimit
      if (includeProviderSettings && wizard.contextLimit.trim()) {
        const value = Number(wizard.contextLimit)
        if (!Number.isSafeInteger(value) || value < MIN_CONTEXT_LIMIT || value > MAX_CONTEXT_LIMIT) {
          showSaveError(
            localize(
              "统一上下文上限必须是 1024–2097152 之间的整数，或留空。",
              "The shared context limit must be an integer from 1024 to 2097152, or blank.",
            ),
            "manual-context",
          )
          return
        }
        contextLimit = value
      }
      const url = activeDiscovery?.baseURL || wizard.address
      if (!url) {
        showSaveError(localize("请先填写接口地址。", "Enter an API address first."), null)
        return
      }
      const trimmedKey = wizard.key.trim()
      const providerId = includeProviderSettings ? wizard.providerId.trim() : ""
      const payload = {
        url,
        name: wizard.connectionName.trim(),
        models: chosenModels,
        ...(trimmedKey ? { key: trimmedKey } : {}),
        ...(providerId ? { id: providerId } : {}),
        ...(contextLimit ? { contextLimit } : {}),
      }
      wizard.saving = true
      wizard.saveError = ""
      renderWizard()
      let result
      let thrown
      try {
        result = await ctx.invoke("models.connect-custom", payload)
      } catch (error) {
        thrown = error
      }
      if (!alive()) return
      if (result?.ok === true) {
        const connectedName =
          typeof result.provider?.name === "string" && result.provider.name.trim()
            ? result.provider.name.trim()
            : payload.name || defaultConnectionName(localize)
        const baseMessage = localize(
          `已接入「${connectedName}」，共保存 ${chosenModels.length} 个模型。`,
          `Connected “${connectedName}” with ${chosenModels.length} ${chosenModels.length === 1 ? "model" : "models"}.`,
        )
        const warning = result.warning ? warningMessage(result.warning, localize) : ""
        state.listNotice = {
          tone: warning ? "info" : "success",
          text: warning ? `${baseMessage} ${warning}` : baseMessage,
        }
        state.formOpen = false
        resetWizard()
        ctx.notify(state.listNotice.text)
        await loadOverview({
          quiet: true,
          focusAfter: result.provider?.id ? { type: "provider-heading", id: result.provider.id } : null,
        })
        return
      }
      wizard.saving = false
      wizard.saveError = resultFailureMessage(result, thrown, localize)
      if (result?.code === "provider-exists") {
        wizard.manualOpen = true
        wizard.forceProviderSettings = true
      }
      renderWizard()
      applyFocus(result?.code === "provider-exists" ? { type: "manual-provider" } : { type: "save" })
    }

    if (wizard.discovering || initialPhase) {
      card.append(createBasicForm(wizard.discovering || wizard.saving))
      card.append(...buildConnectorFooter())
      return card
    }

    card.append(createSummary())
    const form = makeElement(
      doc,
      "form",
      {
        className: "models-connect-form models-connect-review",
        attrs: { novalidate: true, "data-connect-form": "true" },
        on: {
          submit: (event) => {
            event.preventDefault()
            void saveConnection()
          },
        },
      },
    )

    if (reviewPhase) {
      const endpointLine = makeElement(
        doc,
        "div",
        { className: "models-discovery-endpoint" },
        makeElement(doc, "code", { text: discovery.baseURL }),
        makeElement(doc, "span", {
          text: localize(
            `读到 ${discoveredModels.length} 个模型`,
            `${discoveredModels.length} ${discoveredModels.length === 1 ? "model" : "models"} found`,
          ),
        }),
      )
      const selectAllButton = button(
        doc,
        localize("全选", "Select all"),
        "link-button models-select-link",
        () => {
          for (const choice of wizard.selection.values()) choice.checked = true
          wizard.saveError = ""
          renderWizard()
          applyFocus({ type: "select-all" })
        },
        { dataAction: "select-all" },
      )
      selectAllButton.setAttribute("data-wizard-select-all", "true")
      const clearButton = button(
        doc,
        localize("清空", "Clear"),
        "link-button models-select-link",
        () => {
          for (const choice of wizard.selection.values()) choice.checked = false
          wizard.saveError = ""
          renderWizard()
        },
        { dataAction: "clear-selection" },
      )
      const selectionList = makeElement(doc, "div", {
        className: "models-discovery-list",
        attrs: { role: "group", "aria-label": localize("可接入的模型", "Available models") },
      })
      for (const item of discoveredModels) {
        const choice = wizard.selection.get(item.id) || { checked: true, remark: "" }
        wizard.selection.set(item.id, choice)
        const checkboxId = nextId("model-choice")
        const checkbox = makeElement(doc, "input", {
          props: {
            id: checkboxId,
            type: "checkbox",
            checked: choice.checked === true,
            disabled: wizard.saving,
          },
          attrs: {
            "data-model-choice": item.id,
            "aria-label": localize(`选择模型 ${item.id}`, `Select model ${item.id}`),
          },
        })
        checkbox.addEventListener("change", () => {
          choice.checked = checkbox.checked
          clearSaveError()
          syncSelectionControls()
        })
        const displayHint =
          typeof item.name === "string" && item.name.trim() && item.name.trim() !== item.id
            ? makeElement(doc, "span", {
                className: "models-discovery-display",
                text: item.name.trim(),
              })
            : null
        selectionList.append(
          makeElement(
            doc,
            "div",
            { className: "models-discovery-row is-simple" },
            makeElement(
              doc,
              "div",
              { className: "models-discovery-choice" },
              checkbox,
              makeElement(
                doc,
                "div",
                { className: "models-discovery-identity" },
                makeElement(doc, "label", {
                  className: "models-discovery-id-label",
                  text: item.id,
                  attrs: { for: checkboxId },
                }),
                displayHint,
              ),
            ),
          ),
        )
      }
      form.append(
        endpointLine,
        makeElement(
          doc,
          "div",
          { className: "models-discovery-heading-row" },
          makeElement(doc, "h4", { text: localize("勾选要接入的模型", "Select models to connect") }),
          makeElement(doc, "div", { className: "models-discovery-bulk" }, selectAllButton, clearButton),
        ),
        selectionList,
        createConnectionNameField(wizard.saving),
      )
      if (state.advanced || wizard.forceProviderSettings) {
        form.append(createManualDetails())
      }
    } else {
      if (wizard.discoveryError) {
        form.append(
          makeElement(
            doc,
            "div",
            { className: "models-connect-alert", attrs: { role: "alert", "data-discovery-error": "true" } },
            makeElement(doc, "p", { text: wizard.discoveryError }),
          ),
        )
      } else if (wizard.discovery && discoveredModels.length === 0) {
        form.append(
          makeElement(doc, "p", {
            className: "models-connect-note",
            text: localize(
              "服务没有返回可用的模型。请确认地址指向 OpenAI 兼容接口；也可以在下方手动填写模型 ID。",
              "The service returned no models. Confirm the address points to an OpenAI-compatible API, or enter model IDs manually below.",
            ),
          }),
        )
      }
      const manual = createManualControls()
      const includeProviderSettings = state.advanced || wizard.forceProviderSettings
      form.append(
        makeElement(
          doc,
          "div",
          { className: "models-manual-fallback", attrs: { "data-manual-fallback": "true" } },
          manual.manualField,
          makeElement(doc, "p", {
            className: "models-help",
            text: localize(
              "每行填写一个模型 ID；服务不提供 /models 时，填好后可直接保存。",
              "Enter one model ID per line; if the service doesn't provide /models, save directly with these IDs.",
            ),
            attrs: { id: manual.manualHelpId },
          }),
          includeProviderSettings ? manual.manualGrid : null,
        ),
        createConnectionNameField(wizard.saving),
      )
    }

    const extraActions = []
    if (manualPhase && wizard.discoveryError) {
      extraActions.push(
        button(
          doc,
          localize("重试连接", "Try again"),
          "button ghost models-secondary-button",
          () => void runDiscovery(),
          { disabled: wizard.saving, dataAction: "discovery-retry" },
        ),
      )
    }
    form.append(createSavedErrorNode(), createSaveBar(extraActions))
    card.append(form)
    card.append(...buildConnectorFooter())
    syncSelectionControls()
    return card
  }

  function syncAlternativeControls() {
    for (const method of ["api-key", "subscription", "local"]) {
      const node = alternativeButtons.get(method)
      if (!node) continue
      node.disabled = Boolean(state.alternativeBusy)
      if (state.alternativeBusy === method) node.setAttribute("aria-busy", "true")
      else node.removeAttribute("aria-busy")
    }
    alternativeStatus.replaceChildren()
    if (state.alternativeBusy) {
      alternativeStatus.hidden = false
      alternativeStatus.className = "models-inline-status models-alternative-status is-info"
      alternativeStatus.setAttribute("role", "status")
      alternativeStatus.textContent = localize("正在打开工作区…", "Opening the workspace…")
    } else if (state.alternativeNotice?.text) {
      alternativeStatus.hidden = false
      alternativeStatus.className = `models-inline-status models-alternative-status ${
        state.alternativeNotice.tone === "error" ? "is-error" : "is-info"
      }`
      alternativeStatus.setAttribute("role", state.alternativeNotice.tone === "error" ? "alert" : "status")
      alternativeStatus.textContent = state.alternativeNotice.text
    } else {
      alternativeStatus.hidden = true
    }
  }

  async function openWorkspaceFor(method) {
    if (state.alternativeBusy) return
    state.alternativeBusy = method
    state.alternativeNotice = null
    syncAlternativeControls()
    let thrown = null
    try {
      await ctx.invoke("app.workspace")
    } catch (error) {
      thrown = error
    }
    if (!alive()) return
    state.alternativeBusy = ""
    if (thrown) {
      state.alternativeNotice = {
        tone: "error",
        text: localize(
          `无法打开工作区：${cleanServerText(thrown.message || String(thrown), 160) || localize("未知错误", "unknown error")}`,
          `Could not open the workspace: ${cleanServerText(thrown.message || String(thrown), 160) || localize("unknown error", "unknown error")}`,
        ),
      }
    } else {
      const message = method === "subscription"
        ? localize(
            "已打开工作区。请在「设置 → 模型」中登录你已有的服务商订阅账号。",
            "The workspace is open. In Settings → Models, sign in with your existing provider subscription.",
          )
        : method === "local"
          ? localize(
              "已打开工作区。请在「设置 → 本地模型」中管理本机运行的模型服务。",
              "The workspace is open. In Settings → Local models, manage model services running on this device.",
            )
          : localize(
              "已打开工作区。请在「设置 → 模型」中管理服务商 API 密钥。",
              "The workspace is open. In Settings → Models, manage provider API keys.",
            )
      state.alternativeNotice = {
        tone: "info",
        text: message,
      }
    }
    syncAlternativeControls()
  }

  function createConnectionGuide() {
    const guide = makeElement(
      doc,
      "details",
      {
        className: "models-guide models-relay-guide",
        attrs: { "data-connect-guide": "true", hidden: true },
      },
      makeElement(doc, "summary", {
        text: localize("模型转接工具与接入指南", "Model relay tools and connection guide"),
      }),
    )
    const body = makeElement(doc, "div", { className: "models-guide-body" })
    body.appendChild(makeElement(doc, "p", {
      className: "models-guide-lead",
      text: localize(
        "这里说明服务商 API、模型转接工具和本地服务的区别、地址从哪里来，以及如何填到上方表单。所有接入都由你主动选择和确认。",
        "This guide explains the differences between provider APIs, model relay tools, and local services, where each address comes from, and how to use the form above. Every connection is your own opt-in choice.",
      ),
    }))
    const routes = makeElement(doc, "ul", { className: "models-guide-routes" })
    const addRoute = (title, ...detail) => {
      routes.appendChild(makeElement(
        doc,
        "li",
        { className: "models-guide-route" },
        makeElement(doc, "strong", { className: "models-guide-route-title", text: title }),
        makeElement(doc, "p", { className: "models-guide-detail" }, ...detail),
      ))
    }

    addRoute(
      localize("服务商 API（自行接入）", "Provider API (self-managed)"),
      localize(
        "向所选服务商申请 API 密钥；额度、价格和条款以该服务商为准。回到上方填写服务商提供的接口地址与密钥，连接并读取模型后，勾选要用的模型并保存。",
        "Apply for an API key from your chosen provider; quota, pricing, and terms are set by that provider. Enter the provider's API address and key above, fetch the models, select the ones you want, and save.",
      ),
    )
    addRoute(
      localize("已有服务商订阅", "Existing provider subscription"),
      localize(
        "如果你已订阅某服务商的模型服务，无需在这里填写 API 密钥：使用本页的「已有服务商订阅」入口，在工作区登录该服务商账号。",
        "If you already subscribe to a provider's model service, you do not need to enter an API key here: use the “Existing provider subscription” entry on this page to sign in to that provider in the workspace.",
      ),
    )
    addRoute(
      localize("模型转接工具：CC Switch 等", "Model relay tools: CC Switch and others"),
      localize("按工具自己的说明配置服务商，再开启本地服务并复制它提供的 OpenAI 兼容地址，通常形如 ", "Configure providers as the tool explains, start its local service, and copy the OpenAI-compatible address it provides, usually "),
      makeElement(doc, "code", { text: localize("http://127.0.0.1:端口/v1", "http://127.0.0.1:PORT/v1") }),
      localize(
        "。回到上方填入地址；工具要求密钥就复制它给出的本地密钥，不要求就留空。连接并读取模型后，勾选要用的模型并保存，即可在工作区的模型选择器里按连接名找到它们。",
        ". Enter that address above; if the tool requires a key, copy the local key it provides, otherwise leave it blank. Fetch and connect, select the models you want, and save; you can then find them by connection name in the workspace model picker.",
      ),
    )
    addRoute(
      localize("喜鹊（magpie）：维护者的个人技术推荐", "Magpie: a personal technical recommendation from the maintainer"),
      localize("它也是一种模型转接工具。这是维护者根据自己的使用体验做的个人技术推荐〔官网 ", "It is another model relay tool. This is a personal technical recommendation based on the maintainer's own experience [official site: "),
      buildLink(doc, RECOMMENDED_RELAY_SITE, RECOMMENDED_RELAY_SITE),
      localize(
        "〕，维护者与喜鹊官方没有任何经济或其他利益关系。是否使用、如何配置，由你自行决定。",
        "]. The maintainer has no financial or other interest in Magpie. Whether and how to use it is your call.",
      ),
    )
    addRoute(
      localize("本地模型服务：Ollama、LM Studio 等", "Local model services: Ollama, LM Studio, and others"),
      localize("在本机运行服务后，常用的 OpenAI 兼容地址为 ", "After starting the service on this device, common OpenAI-compatible addresses are "),
      makeElement(doc, "code", { text: "http://127.0.0.1:11434/v1" }),
      localize("（Ollama）和 ", " (Ollama) and "),
      makeElement(doc, "code", { text: "http://127.0.0.1:1234/v1" }),
      localize(
        "（LM Studio）。本地服务通常无需云端密钥；也可以从本页的「本地服务」入口前往工作区管理。",
        " (LM Studio). Local services usually need no cloud key; you can also manage them in the workspace from the “Local service” entry on this page.",
      ),
    )
    body.appendChild(routes)
    guide.appendChild(body)
    return guide
  }
  const relayGuide = createConnectionGuide()

  const advancedRegion = makeElement(
    doc,
    "div",
    { className: "models-advanced-extras", attrs: { id: "models-advanced-region", hidden: !state.advanced } },
    aceRegion,
  )

  magpiePanel.addEventListener("ose:magpie-changed", () => {
    if (!alive() || state.magpie.busy) return
    void loadMagpieStatus()
    if (!state.loading && !page.querySelector("input:focus,textarea:focus,[role=dialog]")) void loadOverview({ quiet: true })
  })
  page.append(header, connectedSection, wizardSection, magpiePanel, alternativesPanel, relayGuide, advancedRegion)
  root.replaceChildren(page)
  syncAdvancedUi()
  renderMagpiePanel()
  renderProviderRegion()
  syncAlternativeControls()
  await Promise.all([loadOverview(), loadMagpieStatus(), loadMagpieGuideInfo()])
}
