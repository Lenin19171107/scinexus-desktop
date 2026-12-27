let mountSeq = 0

const FIELDS = [
  {
    name: "maxCalls",
    kind: "integer",
    label: ["受控请求上限", "Controlled request limit"],
    unit: ["次", "requests"],
    help: [
      "按已观测或已放行的请求计数。外部终端、服务商内部重试不在此列。",
      "Counts observed or admitted requests. External terminals and provider-side retries are not covered.",
    ],
  },
  {
    name: "maxTokens",
    kind: "integer",
    label: ["已报告词元上限", "Reported token limit"],
    unit: ["词元", "tokens"],
    help: [
      "输入与输出合计达到上限，或回执缺少可靠计数时，暂停下一次请求。正在生成的回答不会被截断。",
      "Blocks the next request when input plus output reaches the limit or counts are unreliable. It does not cut off an answer in progress.",
    ],
  },
  {
    name: "warnUSD",
    kind: "money",
    label: ["费用提醒阈值", "Cost warning threshold"],
    unit: ["美元", "USD"],
    help: [
      "仅在价格依据足够时提醒；不是供应商账单，未知价格保持未知、不按 0 计算。",
      "Warns only when pricing evidence is sufficient. This is not a provider invoice; unknown prices stay unknown and are never treated as 0.",
    ],
  },
]

const COUNT_PATTERN = /^\d+$/
const MONEY_PATTERN = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i

function messageOf(error, fallback) {
  const message = error && typeof error.message === "string" ? error.message.trim() : ""
  return message || fallback
}

function decodeNumber(kind, raw) {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return null
    if (kind === "integer" && !Number.isSafeInteger(raw)) return null
    return raw === 0 ? 0 : raw
  }
  if (typeof raw !== "string") return null
  const value = raw.trim()
  const pattern = kind === "integer" ? COUNT_PATTERN : MONEY_PATTERN
  if (!value || !pattern.test(value)) return null
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0) return null
  if (kind === "integer" && !Number.isSafeInteger(number)) return null
  return number === 0 ? 0 : number
}

function normalizeSettings(raw) {
  return Object.fromEntries(FIELDS.map(field => [field.name, decodeNumber(field.kind, raw[field.name])]))
}

function inputValue(value) {
  return value === null ? "" : String(value)
}

function normalizeScope(raw) {
  if (typeof raw !== "string") return ""
  const text = raw.trim().replace(/\s+/g, " ")
  return text.length > 160 ? `${text.slice(0, 159)}…` : text
}

export async function mountBudget(container, api) {
  if (!container || typeof container.replaceChildren !== "function") {
    throw new TypeError("mountBudget requires a DOM container.")
  }
  if (!api || typeof api.call !== "function") {
    throw new TypeError("mountBudget requires an api.call function.")
  }
  const doc = container.ownerDocument || (typeof document !== "undefined" ? document : null)
  if (!doc || typeof doc.createElement !== "function") {
    throw new TypeError("mountBudget requires a document.")
  }

  const signal = api.signal
  let disposed = Boolean(signal?.aborted)
  let cleaned = false
  const alive = () => !disposed && !signal?.aborted
  const onAbort = () => { disposed = true }
  if (disposed) return () => {}
  signal?.addEventListener("abort", onAbort, {once: true})

  const zh = api.zh !== false
  const t = (chinese, english) => zh ? chinese : english
  const uid = `budget-view-${++mountSeq}`
  const unknownLabel = t("未知", "Unknown")

  function h(tag, props = {}, ...children) {
    const node = doc.createElement(tag)
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue
      if (key === "class") node.className = value
      else if (key === "text") node.textContent = value
      else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value)
      else if (["value", "checked", "disabled", "hidden", "open", "title"].includes(key)) node[key] = value
      else node.setAttribute(key, value === true ? "" : String(value))
    }
    for (const child of children.flat(Infinity)) {
      if (child === undefined || child === null || child === false) continue
      node.append(child && typeof child === "object" && "nodeType" in child ? child : doc.createTextNode(String(child)))
    }
    return node
  }

  let loadState = "loading"
  let loading = false
  let saving = false
  let saved = normalizeSettings({})
  let scope = ""

  const summaryStatus = h("span", {class: "budget-view-summary-status"})
  const summary = h("summary", {class: "budget-view-summary"},
    h("span", {class: "budget-view-heading"},
      h("span", {class: "budget-view-title", text: t("模型用量护栏", "Model usage guardrails")}),
      summaryStatus))

  const intro = h("p", {
    class: "budget-view-intro",
    text: t(
      "本项目的主对话与其子对话共用一份额度，每个主对话单独累计。切换模型不会重置。填 0 可关闭对应限制。",
      "Each main chat in this project shares its totals with its own child chats. Changing models does not reset usage. Enter 0 to disable a limit.",
    ),
  })
  const scopeNote = h("p", {class: "budget-view-scope"})

  const loadingNode = h("p", {
    class: "budget-view-loading",
    role: "status",
    text: t("正在读取护栏设置…", "Reading guardrail settings…"),
  })

  const errorTextNode = h("p")
  const retryButton = h("button", {
    type: "button",
    class: "budget-view-retry",
    text: t("重试读取", "Try again"),
    onclick: () => { void loadSettings() },
  })
  const errorView = h("div", {class: "budget-view-load-error", role: "alert", hidden: true}, errorTextNode, retryButton)

  const inputs = {}
  const fieldErrors = {}
  const fieldsWrap = h("div", {class: "budget-view-fields"})
  for (const field of FIELDS) {
    const inputId = `${uid}-${field.name}`
    const helpId = `${uid}-${field.name}-help`
    const errorId = `${uid}-${field.name}-error`
    const labelText = t(field.label[0], field.label[1])
    const unitText = t(field.unit[0], field.unit[1])
    const input = h("input", {
      id: inputId,
      name: field.name,
      type: "number",
      min: "0",
      step: field.kind === "integer" ? "1" : "any",
      inputmode: field.kind === "integer" ? "numeric" : "decimal",
      autocomplete: "off",
      class: "budget-view-input",
      placeholder: unknownLabel,
      "aria-describedby": `${helpId} ${errorId}`,
    })
    input.disabled = true
    input.addEventListener("input", () => {
      if (!alive()) return
      setFieldError(field.name, "")
      if (!statusNode.hidden && !saving) {
        statusNode.textContent = ""
        statusNode.hidden = true
      }
      paintSummary()
      paintControls()
    })
    const errorNode = h("p", {id: errorId, class: "budget-view-field-error", hidden: true})
    inputs[field.name] = input
    fieldErrors[field.name] = errorNode
    fieldsWrap.append(h("div", {class: "budget-view-field"},
      h("label", {class: "budget-view-field-label", for: inputId},
        h("span", {text: labelText}),
        h("span", {class: "budget-view-unit", text: unitText})),
      input,
      h("p", {id: helpId, class: "budget-view-help", text: t(field.help[0], field.help[1])}),
      errorNode))
  }

  const statusNode = h("p", {class: "budget-view-feedback-status", role: "status", hidden: true})
  const formErrorNode = h("p", {class: "budget-view-feedback-error", role: "alert", hidden: true})
  const saveButton = h("button", {
    type: "submit",
    class: "primary budget-view-save",
    text: t("保存设置", "Save settings"),
  })
  saveButton.disabled = true
  const form = h("form", {
    class: "budget-view-form",
    novalidate: true,
    hidden: true,
    onsubmit: event => {
      event.preventDefault()
      void saveSettings()
    },
  },
    fieldsWrap,
    h("div", {class: "budget-view-actions"},
      h("div", {class: "budget-view-feedback"}, statusNode, formErrorNode),
      saveButton))

  const body = h("div", {class: "budget-view-body"}, intro, scopeNote, loadingNode, errorView, form)
  const details = h("details", {class: "budget-view"}, summary, body)

  function paintScope() {
    scopeNote.textContent = scope
      ? t(`计量口径（服务返回）：${scope}`, `Counting scope (from service): ${scope}`)
      : t(
        "这里只控制工作区内受支持的模型请求，不是账户消费上限。未知值留空，不按零计算。",
        "Only supported workspace model requests are covered. This is not an account spending cap. Unknowns stay blank, not zero.",
      )
  }

  function hasUnsavedChanges() {
    if (loadState !== "ready") return false
    return FIELDS.some(field => inputs[field.name].value.trim() !== inputValue(saved[field.name]))
  }

  function paintSummary() {
    if (!alive()) return
    let text = ""
    let tone = ""
    if (loadState === "loading") text = t("正在读取…", "Reading…")
    else if (loadState === "error") { text = t("暂时不可读取", "Unavailable"); tone = "bad" }
    else if (saving) text = t("正在保存…", "Saving…")
    else if (hasUnsavedChanges()) { text = t("有未保存修改", "Unsaved changes"); tone = "warn" }
    else {
      const missing = FIELDS.filter(field => saved[field.name] === null).length
      const active = FIELDS.filter(field => saved[field.name] !== null && saved[field.name] > 0).length
      if (missing) { text = t("含未知值", "Some values unknown"); tone = "warn" }
      else if (!active) text = t("未设额外限制", "No extra limits")
      else text = zh ? `已设 ${active} 项` : `${active} active limit${active === 1 ? "" : "s"}`
    }
    summaryStatus.textContent = text
    summaryStatus.dataset.tone = tone
  }

  function paintPhase() {
    if (!alive()) return
    loadingNode.hidden = loadState !== "loading"
    errorView.hidden = loadState !== "error"
    form.hidden = loadState !== "ready"
  }

  function paintControls() {
    if (!alive()) return
    const editable = loadState === "ready" && !saving
    for (const field of FIELDS) inputs[field.name].disabled = !editable
    saveButton.disabled = !editable || !hasUnsavedChanges()
    saveButton.textContent = saving ? t("正在保存…", "Saving…") : t("保存设置", "Save settings")
    form.setAttribute("aria-busy", saving ? "true" : "false")
  }

  function refreshUi() {
    paintPhase()
    paintSummary()
    paintControls()
  }

  function setFieldError(name, message) {
    const node = fieldErrors[name]
    if (!node) return
    node.textContent = message
    node.hidden = !message
    const input = inputs[name]
    if (message) input.setAttribute("aria-invalid", "true")
    else input.removeAttribute("aria-invalid")
  }

  function clearFieldErrors() {
    for (const field of FIELDS) setFieldError(field.name, "")
  }

  function clearStatus() {
    statusNode.textContent = ""
    statusNode.hidden = true
    statusNode.removeAttribute("data-tone")
  }

  function clearFormFeedback() {
    clearStatus()
    formErrorNode.textContent = ""
    formErrorNode.hidden = true
  }

  function showStatus(text, tone = "ok") {
    formErrorNode.textContent = ""
    formErrorNode.hidden = true
    statusNode.textContent = text
    statusNode.hidden = !text
    if (tone) statusNode.dataset.tone = tone
    else statusNode.removeAttribute("data-tone")
  }

  function showFormError(text) {
    clearStatus()
    formErrorNode.textContent = text
    formErrorNode.hidden = !text
  }

  function writeInputs() {
    for (const field of FIELDS) inputs[field.name].value = inputValue(saved[field.name])
  }

  function fieldError(field, reason) {
    if (reason === "empty") {
      return t(
        "此项未知，请明确填写；不限请填 0。",
        "This value is unknown. Enter a value, or 0 for no extra limit.",
      )
    }
    if (field.kind === "money") {
      return t(
        "请输入不小于 0 的美元金额；不限请填 0。",
        "Enter a USD amount of 0 or more; use 0 for no extra limit.",
      )
    }
    return t(
      "请输入不小于 0 的整数；不限请填 0。",
      "Enter a whole number of 0 or more; use 0 for no extra limit.",
    )
  }

  async function loadSettings() {
    if (!alive() || loading || saving) return
    loading = true
    loadState = "loading"
    refreshUi()
    try {
      const raw = await api.call("limits.get")
      if (!alive()) return
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        throw new Error(t("护栏服务没有返回可用的设置。", "The guardrail service did not return usable settings."))
      }
      saved = normalizeSettings(raw)
      scope = normalizeScope(raw.scope)
      writeInputs()
      clearFieldErrors()
      clearFormFeedback()
      paintScope()
      loadState = "ready"
    } catch (error) {
      if (!alive()) return
      errorTextNode.textContent = messageOf(error, t("暂时读不到护栏设置，请稍后重试。", "Could not read guardrail settings. Try again shortly."))
      loadState = "error"
    } finally {
      if (alive()) {
        loading = false
        refreshUi()
      }
    }
  }

  async function saveSettings() {
    if (!alive() || saving || loadState !== "ready") return
    clearFormFeedback()
    clearFieldErrors()
    const payload = {}
    let firstInvalid = null
    for (const field of FIELDS) {
      const rawValue = inputs[field.name].value.trim()
      if (!rawValue) {
        setFieldError(field.name, fieldError(field, "empty"))
        firstInvalid ||= inputs[field.name]
        continue
      }
      const value = decodeNumber(field.kind, rawValue)
      if (value === null) {
        setFieldError(field.name, fieldError(field, "invalid"))
        firstInvalid ||= inputs[field.name]
        continue
      }
      payload[field.name] = value
    }
    if (firstInvalid) {
      showFormError(t("请先修正标出的项目，尚未保存。", "Fix the marked fields first. Nothing was saved."))
      firstInvalid.focus()
      return
    }

    const priorFocus = doc.activeElement
    let focusLost = false
    saving = true
    refreshUi()
    try {
      const raw = await api.call("limits.save", payload)
      if (!alive()) return
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        throw new Error(t("护栏服务没有返回可用的设置。", "The guardrail service did not return usable settings."))
      }
      saved = normalizeSettings(raw)
      scope = normalizeScope(raw.scope)
      writeInputs()
      clearFieldErrors()
      paintScope()
      const unknownCount = FIELDS.filter(field => saved[field.name] === null).length
      if (unknownCount) {
        showStatus(
          t(
            "已提交，但服务返回中有未知项；它们保持未知，没有按 0 处理。",
            "Submitted, but the service returned unknown values; they stayed unknown and were not treated as 0.",
          ),
          "warn",
        )
      } else {
        showStatus(
          t(
            "已保存。之后受控的模型助手请求会按新设置把关。",
            "Saved. Future controlled model-assistant requests will follow these settings.",
          ),
          "ok",
        )
      }
    } catch (error) {
      if (!alive()) return
      focusLost = true
      showFormError(messageOf(error, t("没有保存成功，你的修改仍在，请重试。", "Not saved. Your changes are still here; try again.")))
    } finally {
      if (alive()) {
        saving = false
        refreshUi()
        if (focusLost) restoreFocusAfterFailure(priorFocus)
      }
    }
  }

  function focusIfPossible(node) {
    if (!node || node.isConnected === false || node.disabled || typeof node.focus !== "function") return false
    node.focus()
    return doc.activeElement === node
  }

  function restoreFocusAfterFailure(priorFocus) {
    const active = doc.activeElement
    if (active && active !== doc.body && active !== doc.documentElement) return
    if (focusIfPossible(priorFocus) || focusIfPossible(saveButton)) return
    for (const field of FIELDS) if (focusIfPossible(inputs[field.name])) return
    focusIfPossible(summary)
  }

  paintScope()
  form.setAttribute("aria-busy", "false")
  container.replaceChildren(details)
  void loadSettings()

  return () => {
    if (cleaned) return
    cleaned = true
    disposed = true
    signal?.removeEventListener("abort", onAbort)
    if (details.parentNode === container) container.replaceChildren()
  }
}
