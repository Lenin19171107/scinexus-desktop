const memoryByProject = new Map()
const RATES_MAPPING_KEYS = ["id", "group", "numerator", "denominator", "reference", "comparison", "flag", "exclude"]
const RATES_REQUIRED_KEYS = RATES_MAPPING_KEYS.slice(0, 6)
const RATES_SAMPLE_MAPPING = {
  id: "pot_id",
  group: "treatment",
  numerator: "germinated_day7",
  denominator: "seeds_sown",
  reference: "control",
  comparison: "biostimulant",
  flag: "protocol_flag",
  exclude: "contamination",
}

function memoryFor(api) {
  const key = api?.state?.id || "project"
  if (!memoryByProject.has(key)) memoryByProject.set(key, {})
  return memoryByProject.get(key)
}

function textNode(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = String(text)
  return node
}

function attrs(node, values) {
  for (const [key, value] of Object.entries(values || {})) {
    if (value === false || value === null || value === undefined) continue
    node.setAttribute(key, value === true ? "" : String(value))
  }
  return node
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function errorText(error, zh) {
  const value = error instanceof Error ? error.message : String(error ?? "")
  return value.trim() || (zh ? "操作未完成，请重试。" : "The action did not complete. Try again.")
}

function formatTime(value, zh) {
  if (!Number.isFinite(value)) return "—"
  try {
    return new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
      month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
    }).format(new Date(value))
  } catch {
    return new Date(value).toLocaleString()
  }
}

function signed(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—"
  return (value > 0 ? "+" : "") + String(value)
}

function shortDigest(value) {
  const text = String(value || "")
  return /^[a-f0-9]{16,}$/i.test(text) ? text.slice(0, 12) + "…" : text
}

export async function render(container, api) {
  const zh = Boolean(api?.zh)
  const t = (chinese, english) => (zh ? chinese : english)
  const signal = api?.signal
  let disposed = Boolean(signal?.aborted)
  let data = null
  let busy = ""
  const memory = memoryFor(api)

  const alive = () => !disposed && !signal?.aborted
  const messageOf = (error) => errorText(error, zh)
  const toneForError = (error) => {
    const text = messageOf(error)
    return /取消|cancel/i.test(text) ? "warn" : "bad"
  }
  const setFlash = (tone, text) => {
    memory.flash = text ? { tone, text } : null
  }

  function el(tag, className, text) {
    return textNode(tag, className, text)
  }

  function badge(text, tone) {
    return el("span", "badge" + (tone ? " " + tone : ""), text)
  }

  function button(label, action, { primary = false, quiet = false, disabled = false, title } = {}) {
    const node = el("button", `${primary ? "primary" : ""}${quiet ? " quiet" : ""}`.trim(), label)
    node.type = "button"
    if (action) node.dataset.fxAction = action
    if (title) node.title = title
    node.disabled = Boolean(busy) || disabled
    return node
  }

  function linkButton(label, action, { disabled = false, title } = {}) {
    const node = el("button", "link", label)
    node.type = "button"
    if (action) node.dataset.fxAction = action
    if (title) node.title = title
    node.disabled = Boolean(busy) || disabled
    return node
  }

  function showFlash() {
    if (!memory.flash?.text) return null
    const tone = ["ok", "warn", "bad"].includes(memory.flash.tone) ? memory.flash.tone : ""
    const node = el("div", "notice fx-flash" + (tone ? " " + tone : ""), memory.flash.text)
    node.setAttribute("role", memory.flash.tone === "bad" ? "alert" : "status")
    node.dataset.fxFlash = "true"
    return node
  }

  function statusInfo(status) {
    const map = {
      completed: [t("已完成", "Completed"), "ok"],
      ready: [t("可运行", "Ready"), "ok"],
      planned: [t("待运行", "Planned"), ""],
      paused: [t("已暂停", "Paused"), "warn"],
      running: [t("运行中", "Running"), "warn"],
      interrupted: [t("已中断", "Interrupted"), "warn"],
      failed: [t("失败", "Failed"), "bad"],
      blocked: [t("有缺件", "Blocked"), "warn"],
      pending: [t("待运行", "Pending"), ""],
      identical: [t("一致", "Identical"), "ok"],
      differs: [t("有差异", "Differs"), "warn"],
    }
    return map[status] || [status || "—", ""]
  }

  function statusBadge(status) {
    const [label, tone] = statusInfo(status)
    return badge(label, tone)
  }

  function syncSelections(current) {
    const workflows = Array.isArray(current.workflows) ? current.workflows : []
    const runs = Array.isArray(current.runs) ? current.runs : []
    const batches = Array.isArray(current.batches) ? current.batches : []
    if (!memory.starterParams || typeof memory.starterParams !== "object" || Array.isArray(memory.starterParams)) {
      memory.starterParams = Object.fromEntries((current.starter.params || []).map((item) => [item.id, item.default]))
    }
    if (!memory.starterInput) memory.starterInput = current.starter.input?.default || "seedling.csv"
    if (memory.starterMode !== "rates") memory.starterMode = "seedling"
    if (!memory.ratesMapping || typeof memory.ratesMapping !== "object" || Array.isArray(memory.ratesMapping)) {
      memory.ratesMapping = Object.fromEntries(RATES_MAPPING_KEYS.map((key) => [key, ""]))
    }
    for (const key of RATES_MAPPING_KEYS) {
      if (typeof memory.ratesMapping[key] !== "string") memory.ratesMapping[key] = ""
    }
    if (typeof memory.ratesInput !== "string") memory.ratesInput = ""
    if (!memory.ratesParams || typeof memory.ratesParams !== "object" || Array.isArray(memory.ratesParams)) {
      memory.ratesParams = { excludeFlag: "" }
    }
    if (typeof memory.ratesParams.excludeFlag !== "string") memory.ratesParams.excludeFlag = ""
    if (memory.ratesParams.excludeFlag && memory.ratesParams.excludeFlag !== memory.ratesMapping.exclude.trim()) {
      memory.ratesParams.excludeFlag = ""
    }
    memory.selectedWorkflowId = workflows.some((item) => item.id === memory.selectedWorkflowId)
      ? memory.selectedWorkflowId
      : workflows[0]?.id || ""
    if (memory.selectedWorkflowId) {
      const workflow = workflows.find((item) => item.id === memory.selectedWorkflowId)
      if (memory.matrixWorkflowId !== workflow.id || !Array.isArray(memory.matrixRows)) {
        memory.matrixWorkflowId = workflow.id
        memory.matrixRows = clone(workflow.defaultRows || [])
        memory.matrixInput = workflow.input.default || ""
        memory.workflowPreflight = null
      }
      if (!memory.matrixInput) memory.matrixInput = workflow.input.default || ""
    }
    memory.selectedRunId = runs.some((item) => item.id === memory.selectedRunId)
      ? memory.selectedRunId
      : runs[0]?.id || ""
    memory.selectedBatchId = batches.some((item) => item.id === memory.selectedBatchId)
      ? memory.selectedBatchId
      : batches[0]?.id || ""
    if (memory.compare?.runId && memory.compare.runId !== memory.selectedRunId) memory.compare = null
  }

  async function refreshStateUi() {
    await api.refresh()
  }

  async function perform(name, task, { refresh = true, after } = {}) {
    if (busy || !alive()) return
    busy = name
    memory.flash = null
    paint()
    try {
      const result = await task()
      if (!alive()) return
      if (result?.message) setFlash(result.message.includes("失败") || result.message.includes("failed") ? "warn" : "ok", result.message)
      if (typeof after === "function") await after(result)
      busy = ""
      if (refresh) await refreshStateUi()
      if (alive()) paint()
    } catch (error) {
      if (!alive()) return
      busy = ""
      setFlash(toneForError(error), messageOf(error))
      if (typeof api.toast === "function") api.toast(messageOf(error))
      paint()
    }
  }

  function renderPreflight(pre) {
    if (!pre) return null
    const box = el("section", "fx-preflight")
    const head = el("div", "fx-subhead")
    head.append(el("h3", "", t("环境与缺件预检", "Environment and missing-piece preflight")), statusBadge(pre.status))
    box.append(head)
    box.append(el("p", "muted fx-small", pre.note))
    const checks = el("ul", "fx-check-list")
    for (const check of pre.checks || []) {
      const li = el("li", "fx-check")
      li.append(badge(check.ok ? t("通过", "OK") : t("缺项", "Missing"), check.ok ? "ok" : "bad"))
      const copy = el("div", "fx-check-copy")
      copy.append(el("strong", "", check.label))
      copy.append(el("span", "fx-check-values", `${shortDigest(check.actual)}${check.ok ? "" : ` · ${t("需要", "Needs")} ${shortDigest(check.required)}`}`))
      li.append(copy)
      checks.append(li)
    }
    box.append(checks)
    if ((pre.missing || []).length) {
      const missing = el("div", "notice warn fx-missing")
      missing.append(el("strong", "", t(`缺 ${pre.missing.length} 项，尚不能运行`, `${pre.missing.length} missing item${pre.missing.length === 1 ? "" : "s"}; cannot run yet`)))
      const list = el("ul", "fx-plain-list")
      for (const item of pre.missing) list.append(el("li", "", item.message))
      missing.append(list)
      box.append(missing)
    }
    const steps = el("div", "fx-step-summary")
    steps.append(el("span", "fx-label", t("可执行步骤", "Executable steps")))
    const chips = el("div", "fx-step-chips")
    for (const step of pre.steps || []) {
      chips.append(el("span", `fx-step-chip ${step.executable ? "is-ok" : "is-blocked"}`, `${step.executable ? t("可执行", "Ready") : t("受阻", "Blocked")} · ${step.label}`))
    }
    steps.append(chips)
    box.append(steps)
    return box
  }

  function starterParamControl(starter, targetMemory) {
    const param = starter.params?.[0]
    if (!param) return null
    const label = el("label", "fx-field")
    label.append(el("span", "", param.label))
    const select = el("select")
    select.dataset.fxInput = "starter-param"
    for (const option of param.options || []) {
      const opt = el("option", "", option.label)
      opt.value = option.value
      select.append(opt)
    }
    select.value = targetMemory.params?.[param.id] ?? param.default
    select.disabled = Boolean(busy)
    select.addEventListener("change", () => {
      targetMemory.params = { ...(targetMemory.params || {}), [param.id]: select.value }
      targetMemory.preflight = null
      if (alive()) paint()
    })
    label.append(select)
    return label
  }

  function buildIntro(current) {
    const wrap = el("section", "fx-intro")
    const copy = el("div", "fx-intro-copy")
    const ownData = memory.starterMode === "rates"
    copy.append(el("p", "fx-lede", ownData
      ? t(
        "使用自己的数据时，先选择项目内 CSV 并写明各列含义，再预检并运行两组率比较；成功后可固化步骤、建立参数矩阵并查看收据。",
        "With your own data, choose a project CSV, identify its columns, then preflight and run the two-rate comparison. A successful run can be solidified, run through a parameter matrix, and checked against its receipt.",
      )
      : t(
        "先运行一份虚构幼苗试点，成功后可把步骤固化为可复用工作流，再用参数矩阵分别运行主分析和排除污染标记的敏感性分析。",
        "Run a fictional seedling pilot, then solidify its steps into a reusable workflow. Use a parameter matrix for the main analysis and a sensitivity analysis that excludes flagged contamination.",
      )))
    const facts = el("div", "fx-fact-row")
    facts.append(
      badge(t("仅本机受限声明式算子", "Restricted local declarative operators")),
      badge(t("不调用模型", "No model calls")),
      badge(t("不联网 · 不执行命令", "No network · no commands")),
      badge(t(`引擎 ${current.engine.lock}`, `Engine ${current.engine.lock}`), "ok"),
    )
    wrap.append(copy, facts)
    return wrap
  }

  function ratesFieldDefinitions() {
    return [
      { key: "id", required: true, label: t("独立观测标识（列名）", "Independent observation ID (column)"), placeholder: "observation_id" },
      { key: "group", required: true, label: t("分组列名", "Group column"), placeholder: "group" },
      { key: "numerator", required: true, label: t("事件数列名", "Event-count column"), placeholder: "events" },
      { key: "denominator", required: true, label: t("总数列名", "Total-count column"), placeholder: "total" },
      { key: "reference", required: true, label: t("对照组的值", "Reference group value"), placeholder: "control" },
      { key: "comparison", required: true, label: t("比较组的值", "Comparison group value"), placeholder: "comparison" },
      { key: "flag", required: false, label: t("标记列名（选填）", "Flag column (optional)"), placeholder: "quality_flag" },
      { key: "exclude", required: false, label: t("要排除的值（选填）", "Value to exclude (optional)"), placeholder: "exclude_me" },
    ]
  }

  function ratesPayload() {
    const mapping = Object.fromEntries(RATES_MAPPING_KEYS.map((key) => [key, String(memory.ratesMapping?.[key] ?? "").trim()]))
    const errors = {}
    const inputPath = String(memory.ratesInput ?? "").trim()
    if (!inputPath) errors.input = t("请先选择项目内 CSV，或填写项目内相对路径。", "Choose a project CSV or enter its project-relative path first.")
    const fields = ratesFieldDefinitions()
    for (const key of RATES_REQUIRED_KEYS) {
      if (!mapping[key]) {
        const field = fields.find((item) => item.key === key)
        errors[key] = t(`请填写“${field.label}”。`, `Enter ${field.label}.`)
      }
    }
    if (mapping.exclude && !mapping.flag) {
      errors.flag = t("填写了要排除的值时，还需填写标记列名。", "Name the flag column for this exclusion value.")
    }
    memory.ratesErrors = errors
    const excludeFlag = mapping.exclude && mapping.flag && memory.ratesParams?.excludeFlag === mapping.exclude ? mapping.exclude : ""
    return {
      ok: Object.keys(errors).length === 0,
      errors,
      payload: {
        template: "rates",
        mapping,
        inputPath,
        params: { excludeFlag },
      },
    }
  }

  function showRatesErrors() {
    if (!alive()) return
    paint()
    const first = memory.ratesErrors?.input ? "input" : Object.keys(memory.ratesErrors || {})[0]
    if (!first) return
    requestAnimationFrame(() => {
      const selector = first === "input" ? '[data-fx-rate-input="path"]' : `[data-fx-rate-field="${first}"]`
      container.querySelector(selector)?.focus()
    })
  }

  function ratesRowLabel(params) {
    const exclude = String(memory.ratesMapping?.exclude ?? "").trim()
    if (exclude && params?.excludeFlag === exclude) {
      return t(`敏感性分析 · 排除 ${exclude}`, `Sensitivity · exclude ${exclude}`)
    }
    return t("主分析", "Main analysis")
  }

  function buildRatesStarter() {
    const work = el("div", "fx-rates")
    const errors = memory.ratesErrors || {}

    const fileHead = el("div", "fx-rates-subhead")
    fileHead.append(
      el("h3", "", t("选择数据与列名", "Choose data and identify columns")),
      el("p", "fx-small muted", t(
        "每行是一条独立观测。按独立观测标识去掉整行重复的记录，再按分组列汇总事件数与总数；两个组的率只作描述性比较。",
        "Each row is one independent observation. Whole-row duplicates are removed by the independent observation ID, then event counts and totals are summed by group. The two group rates are compared descriptively.",
      )),
    )
    work.append(fileHead)

    const inputRow = el("div", "fx-input-row")
    const inputField = el("label", "fx-field fx-grow")
    inputField.append(el("span", "", t("项目内的 CSV 相对路径", "Project-relative CSV path")))
    const input = el("input")
    attrs(input, { type: "text", spellcheck: "false", autocomplete: "off", placeholder: "seedling.csv" })
    input.dataset.fxInput = "rates-input"
    input.dataset.fxRateInput = "path"
    input.value = memory.ratesInput || ""
    input.disabled = Boolean(busy)
    if (errors.input) {
      input.setAttribute("aria-invalid", "true")
      input.setAttribute("aria-describedby", "fx-rates-input-error")
    }
    input.addEventListener("input", () => {
      memory.ratesInput = input.value
      memory.ratesPreflight = null
      work.querySelector(".fx-preflight")?.remove()
      if (memory.ratesErrors) delete memory.ratesErrors.input
      input.removeAttribute("aria-invalid")
      input.removeAttribute("aria-describedby")
      input.closest(".fx-field")?.querySelector(".fx-field-error")?.remove()
    })
    inputField.append(input)
    if (errors.input) {
      const error = el("small", "fx-field-error", errors.input)
      error.id = "fx-rates-input-error"
      inputField.append(error)
    }

    const choose = button(t("选择 CSV", "Choose CSV"), "pick-rates-input", { disabled: Boolean(busy) })
    choose.addEventListener("click", () => {
      void perform("pick-rates", async () => {
        const result = await api.call("flows.pickInput")
        if (result?.path) {
          memory.ratesInput = result.path
          memory.ratesPreflight = null
          if (memory.ratesErrors) delete memory.ratesErrors.input
          if (input.isConnected) input.value = result.path
        }
      }, { refresh: false })
    })
    const sampleButton = button(t("放入虚构样例 CSV", "Add fictional sample CSV"), "sample-rates-input")
    sampleButton.addEventListener("click", () => {
      void perform("sample-rates", async () => {
        const sample = await api.call("core.sample")
        if (!sample) {
          return { message: t("已取消放入虚构样例；现有输入、列名映射和预检未改变。", "Adding the fictional sample was cancelled; the current input, column mapping, and preflight are unchanged.") }
        }
        memory.ratesInput = sample
        memory.ratesMapping = { ...RATES_SAMPLE_MAPPING }
        memory.ratesParams = { excludeFlag: "" }
        memory.ratesPreflight = null
        memory.ratesErrors = {}
        return { message: t(`已放入“${sample}”，并填入样例的列名与分组值；请核对后预检或确认运行。`, `Added “${sample}” and filled the sample column and group values; review them, then preflight or confirm a run.`) }
      }, { refresh: false })
    })
    inputRow.append(inputField, choose, sampleButton)
    work.append(inputRow)

    const mapping = el("div", "fx-rate-config")
    mapping.append(el("p", "fx-small muted", t(
      "前六项必填。带“列名”的字段写 CSV 表头；“对照组的值”和“比较组的值”写分组列里的实际内容，不是列名。",
      "The first six fields are required. Column fields name CSV headers; the reference and comparison values are the actual values in the group column, not column names.",
    )))
    const fields = ratesFieldDefinitions()
    const fieldNode = (field) => {
      const wrapper = el("label", "fx-field fx-rate-field")
      wrapper.append(el("span", "", field.label))
      const fieldInput = el("input")
      attrs(fieldInput, {
        type: "text",
        spellcheck: "false",
        autocomplete: "off",
        placeholder: field.placeholder,
        "aria-required": field.required ? "true" : undefined,
      })
      fieldInput.dataset.fxInput = `rate-${field.key}`
      fieldInput.dataset.fxRateField = field.key
      fieldInput.value = memory.ratesMapping[field.key] || ""
      fieldInput.disabled = Boolean(busy)
      if (errors[field.key]) {
        fieldInput.setAttribute("aria-invalid", "true")
        fieldInput.setAttribute("aria-describedby", `fx-rate-error-${field.key}`)
      }
      fieldInput.addEventListener("input", () => {
        memory.ratesMapping[field.key] = fieldInput.value
        memory.ratesPreflight = null
        work.querySelector(".fx-preflight")?.remove()
        if (field.key === "flag" || field.key === "exclude") refreshOptions()
        if (memory.ratesErrors) delete memory.ratesErrors[field.key]
        if (field.key === "exclude" && memory.ratesParams.excludeFlag && memory.ratesParams.excludeFlag !== fieldInput.value.trim()) {
          memory.ratesParams.excludeFlag = ""
        }
        fieldInput.removeAttribute("aria-invalid")
        fieldInput.removeAttribute("aria-describedby")
        fieldInput.closest(".fx-field")?.querySelector(".fx-field-error")?.remove()
      })
      wrapper.append(fieldInput)
      if (errors[field.key]) {
        const error = el("small", "fx-field-error", errors[field.key])
        error.id = `fx-rate-error-${field.key}`
        wrapper.append(error)
      }
      return wrapper
    }
    const mainGrid = el("div", "fx-rate-grid")
    for (const field of fields.filter((item) => item.required)) mainGrid.append(fieldNode(field))
    mapping.append(mainGrid)

    const optional = el("fieldset", "fx-rate-optional")
    optional.append(el("legend", "", t("排除标记（选填，两项可同时留空）", "Exclusion flag (optional; leave both empty for none)")))
    optional.append(el("p", "fx-small muted", t(
      "填写标记列和要排除的值后，可保持主分析不排除，也可在下方选择“敏感性分析”排除该标记行。",
      "If you provide a flag column and value, keep the main analysis unfiltered or choose the sensitivity analysis below to exclude rows with that flag.",
    )))
    const optionalGrid = el("div", "fx-rate-grid")
    for (const field of fields.filter((item) => !item.required)) optionalGrid.append(fieldNode(field))
    optional.append(optionalGrid)
    mapping.append(optional)
    work.append(mapping)

    const paramField = el("label", "fx-field fx-rate-analysis")
    paramField.append(el("span", "", t("本次运行的分析参数", "Analysis parameter for this run")))
    const paramSelect = el("select")
    paramSelect.dataset.fxInput = "rates-param"
    paramSelect.disabled = Boolean(busy)
    const mainOption = el("option", "", t("不排除标记行（主分析）", "Keep flagged rows (main analysis)"))
    mainOption.value = ""
    function refreshOptions() {
      const excludeValue = memory.ratesMapping.exclude.trim()
      paramSelect.replaceChildren(mainOption)
      if (excludeValue && memory.ratesMapping.flag.trim()) {
        const option = el("option", "", t(`排除“${excludeValue}”（敏感性分析）`, `Exclude “${excludeValue}” (sensitivity analysis)`))
        option.value = excludeValue
        paramSelect.append(option)
      }
      paramSelect.value = paramSelect.options.length > 1 && memory.ratesParams.excludeFlag === excludeValue ? excludeValue : ""
      memory.ratesParams.excludeFlag = paramSelect.value
    }
    refreshOptions()
    paramSelect.addEventListener("change", () => {
      memory.ratesParams = { excludeFlag: paramSelect.value }
      memory.ratesPreflight = null
      work.querySelector(".fx-preflight")?.remove()
    })
    paramField.append(paramSelect)
    work.append(paramField)

    const actions = el("div", "row fx-actions")
    const preflightButton = button(t("环境与缺件预检", "Check environment and missing pieces"), "preflight-rates")
    preflightButton.addEventListener("click", () => {
      const prepared = ratesPayload()
      if (!prepared.ok) {
        showRatesErrors()
        return
      }
      void perform("preflight-rates", async () => {
        const result = await api.call("flows.preflight", prepared.payload)
        memory.ratesPreflight = result
        memory.flash = null
      }, { refresh: false })
    })
    const runButton = button(t("确认并运行本次分析", "Confirm and run this analysis"), "run-rates", { primary: true })
    runButton.addEventListener("click", () => {
      const prepared = ratesPayload()
      if (!prepared.ok) {
        showRatesErrors()
        return
      }
      void perform("run-rates", async () => {
        const result = await api.call("flows.run", {
          ...prepared.payload,
          rowLabel: ratesRowLabel(prepared.payload.params),
          confirmed: true,
        })
        memory.ratesPreflight = result.preflight
        memory.selectedRunId = result.run.id
        memory.compare = null
        return result
      })
    })
    actions.append(preflightButton, runButton)
    work.append(actions)
    work.append(el("p", "fx-small muted", t(
      "运行前会请求一次原生确认。相同输入、列名映射、参数、算子与环境的已完成运行会复用收据；不会改动原始 CSV，也不执行任意脚本或联网。",
      "A native confirmation appears before running. A completed run with identical input, column mapping, parameters, operators, and environment reuses its receipt; the source CSV is not changed, and no arbitrary script or network call runs.",
    )))
    if (memory.ratesPreflight) work.append(renderPreflight(memory.ratesPreflight))
    return work
  }

  function buildStarter(current) {
    const starter = current.starter
    const mode = memory.starterMode === "rates" ? "rates" : "seedling"
    const panel = el("section", "panel fx-section")
    panel.dataset.fxSection = "starter"
    panel.dataset.fxMode = mode
    const head = el("div", "fx-section-head")
    const heading = el("div", "")
    heading.append(el("h2", "", mode === "rates"
      ? t("使用自己的数据比较两组率", "Compare two rates with your own data")
      : t("从虚构幼苗试点开始", "Start with the fictional seedling pilot")))
    heading.append(el("p", "muted", mode === "rates"
      ? t("选择项目内 CSV，明确写出每列含义与两组的值，再预检和运行。只在本机做受限的声明式计算。", "Choose a project CSV, explicitly identify its columns and the two group values, then preflight and run. Only restricted local declarative computation runs.")
      : starter.description))
    head.append(heading, badge(t("起点 · 运行成功前未固化", "Starter · not saved until confirmed"), "warn"))
    panel.append(head)

    const modeSwitch = el("div", "fx-mode-switch")
    modeSwitch.setAttribute("role", "group")
    modeSwitch.setAttribute("aria-label", t("选择试点数据", "Choose pilot data"))
    for (const [key, label] of [["seedling", t("虚构幼苗试点", "Fictional seedling pilot")], ["rates", t("使用自己的数据", "Use my own data")]]) {
      const tab = el("button", "fx-mode-tab", label)
      tab.type = "button"
      tab.dataset.fxStarterMode = key
      tab.setAttribute("aria-pressed", String(mode === key))
      tab.disabled = Boolean(busy)
      tab.addEventListener("click", () => {
        if (busy || mode === key) return
        memory.starterMode = key
        memory.flash = null
        paint()
        requestAnimationFrame(() => container.querySelector(`[data-fx-starter-mode="${key}"]`)?.focus())
      })
      modeSwitch.append(tab)
    }
    panel.append(modeSwitch)
    if (mode === "rates") {
      panel.append(buildRatesStarter(current))
      return panel
    }

    const layout = el("div", "fx-starter-grid")
    const flowBox = el("div", "fx-flow")
    flowBox.append(el("h3", "", t("受限步骤", "Restricted steps")))
    const steps = el("ol", "fx-flow-steps")
    for (const step of starter.steps) {
      const li = el("li", "fx-flow-step")
      li.append(el("span", "fx-flow-name", step.label))
      li.append(el("code", "", step.operator))
      const effect = step.effects.writesFiles?.length
        ? t("写入 " + step.effects.writesFiles.join("、"), "Writes " + step.effects.writesFiles.join(", "))
        : step.effects.readsInput
          ? t("只读输入", "Reads input only")
          : t("本机内存计算", "Local in-memory computation")
      li.append(el("small", "muted", effect))
      steps.append(li)
    }
    flowBox.append(steps)
    flowBox.append(el("p", "fx-small muted", t(
      "不会执行任意脚本或 shell 命令。完整行去重先移除重复记录，再按参数排除标记；缺失株高不会把萌发有效的记录误删。",
      "No arbitrary scripts or shell commands run. Complete-row deduplication happens first, then the parameter excludes flagged rows. A missing height does not remove a pot with a valid germination count.",
    )))

    const work = el("div", "fx-work")
    work.append(el("h3", "", t("预检并运行主分析", "Preflight and run the main analysis")))
    const inputRow = el("div", "fx-input-row")
    const inputField = el("label", "fx-field fx-grow")
    inputField.append(el("span", "", t("项目内的 CSV 相对路径", "Project-relative CSV path")))
    const input = el("input")
    attrs(input, { type: "text", spellcheck: "false", autocomplete: "off", placeholder: "seedling.csv" })
    input.dataset.fxInput = "starter-input"
    input.value = memory.starterInput || ""
    input.disabled = Boolean(busy)
    input.addEventListener("input", () => {
      memory.starterInput = input.value
      memory.starterPreflight = null
      work.querySelector(".fx-preflight")?.remove()
    })
    inputField.append(input)
    const choose = button(t("选择 CSV", "Choose CSV"), "pick-starter-input", { disabled: Boolean(busy) })
    choose.addEventListener("click", () => {
      void perform("pick", async () => {
        const result = await api.call("flows.pickInput")
        if (result?.path) {
          memory.starterInput = result.path
          memory.starterPreflight = null
          if (input.isConnected) input.value = result.path
        }
      }, { refresh: false })
    })
    const sampleButton = button(t("放入虚构示例 CSV", "Add sample CSV"), "sample-starter")
    sampleButton.addEventListener("click", () => {
      void perform("sample", async () => {
        const sample = await api.call("core.sample")
        if (!sample) {
          return { message: t("已取消放入虚构示例；现有输入和预检未改变。", "Adding the fictional sample was cancelled; the current input and preflight are unchanged.") }
        }
        memory.starterInput = sample
        memory.starterPreflight = null
        if (input.isConnected) input.value = sample
        return { message: t(`已放入“${sample}”并填入输入路径；尚未运行，请先预检或确认运行。`, `Added “${sample}” and filled the input path. Nothing has run yet; preflight or confirm a run.`) }
      }, { refresh: false })
    })
    inputRow.append(inputField, choose, sampleButton)
    work.append(inputRow)
    const param = starterParamControl(starter, {
      get params() { return memory.starterParams },
      set params(value) { memory.starterParams = value },
      set preflight(value) { memory.starterPreflight = value },
    })
    if (param) work.append(param)
    const actions = el("div", "row fx-actions")
    const preflightButton = button(t("环境与缺件预检", "Check environment and missing pieces"), "preflight-starter")
    preflightButton.addEventListener("click", () => {
      void perform("preflight-starter", async () => {
        const result = await api.call("flows.preflight", { template: "seedling", inputPath: memory.starterInput, params: memory.starterParams })
        memory.starterPreflight = result
        memory.flash = null
      }, { refresh: false })
    })
    const runButton = button(t("确认并运行主分析", "Confirm and run main analysis"), "run-starter", { primary: true })
    runButton.addEventListener("click", () => {
      void perform("run-starter", async () => {
        const result = await api.call("flows.run", {
          template: "seedling", inputPath: memory.starterInput, params: memory.starterParams,
          rowLabel: starterParamRowLabel(starter, memory.starterParams), confirmed: true,
        })
        memory.starterPreflight = result.preflight
        memory.selectedRunId = result.run.id
        memory.compare = null
        return result
      })
    })
    actions.append(preflightButton, runButton)
    work.append(actions)
    work.append(el("p", "fx-small muted", t(
      "运行前会请求一次原生确认。相同输入、参数、算子与环境的已完成运行会直接复用收据；不会改动原始 CSV。",
      "A native confirmation appears before running. A completed run with identical input, parameters, operators, and environment reuses its receipt; the source CSV is never modified.",
    )))
    if (memory.starterPreflight) work.append(renderPreflight(memory.starterPreflight))
    layout.append(flowBox, work)
    panel.append(layout)
    return panel
  }

  function starterParamRowLabel(starter, params) {
    const param = starter.params?.[0]
    const option = param?.options?.find((item) => item.value === params?.[param.id])
    return option?.rowLabel || option?.label || t("主分析", "Main analysis")
  }

  function buildDraft(current) {
    const draft = memory.draft
    if (!draft) return null
    if (!memory.draftChoices) {
      memory.draftChoices = {
        replaceInput: draft.options.replaceInput === true,
        tunable: [...(draft.options.tunable || [])],
        outputs: [...(draft.options.outputs || [])],
      }
      memory.draftName = draft.name
    }
    const choices = memory.draftChoices
    const panel = el("section", "panel fx-section fx-draft")
    panel.dataset.fxSection = "draft"
    const head = el("div", "fx-section-head")
    const heading = el("div", "")
    const title = el("h2", "", t("固化前确认（尚未保存）", "Confirm before solidifying (not saved yet)"))
    title.dataset.fxDraftHeading = "true"
    heading.append(title)
    heading.append(el("p", "muted", t(
      "草案来自一次有完整收据的成功运行。以下选择只在点击固化并再次确认后保存；取消不会写入工作流库。",
      "This draft comes from a successful run with a complete receipt. Choices are saved only after you solidify and confirm again; cancelling writes nothing to the workflow library.",
    )))
    head.append(heading, badge(t("待确认草案", "Pending draft"), "warn"))
    panel.append(head)

    const nameField = el("label", "fx-field fx-name-field")
    nameField.append(el("span", "", t("工作流名称", "Workflow name")))
    const nameInput = el("input")
    attrs(nameInput, { type: "text", maxlength: "80", autocomplete: "off" })
    nameInput.dataset.fxInput = "draft-name"
    nameInput.value = memory.draftName || draft.name
    nameInput.disabled = Boolean(busy)
    nameInput.addEventListener("input", () => { memory.draftName = nameInput.value })
    nameField.append(nameInput)
    panel.append(nameField)

    const options = el("div", "fx-draft-options")
    const inputSet = el("fieldset", "fx-option-group")
    inputSet.append(el("legend", "", t("可替换输入", "Replaceable input")))
    const inputLabel = el("label", "fx-check-row")
    const inputCheck = el("input")
    inputCheck.type = "checkbox"
    inputCheck.dataset.fxInput = "draft-replace-input"
    inputCheck.checked = choices.replaceInput
    inputCheck.disabled = Boolean(busy)
    inputCheck.addEventListener("change", () => { choices.replaceInput = inputCheck.checked; paint() })
    inputLabel.append(inputCheck, el("span", "", t(`允许以后替换输入文件（本次默认路径：${draft.input.default}）`, `Allow replacing the input file later (default from this run: ${draft.input.default})`)))
    inputSet.append(inputLabel)
    inputSet.append(el("p", "fx-small muted", t("不勾选则固定为本次输入路径；勾选后仍须由你选择文件或填写相对路径。", "Unchecked fixes this run's input path. Checked still requires you to choose a file or enter a relative path.")))
    options.append(inputSet)

    const paramSet = el("fieldset", "fx-option-group")
    paramSet.append(el("legend", "", t("可调参数", "Tunable parameters")))
    for (const param of draft.params || []) {
      const label = el("label", "fx-check-row")
      const check = el("input")
      check.type = "checkbox"
      check.dataset.fxInput = `draft-tunable-${param.id}`
      check.checked = choices.tunable.includes(param.id)
      check.disabled = Boolean(busy)
      check.addEventListener("change", () => {
        const set = new Set(choices.tunable)
        if (check.checked) set.add(param.id)
        else set.delete(param.id)
        choices.tunable = [...set]
        paint()
      })
      label.append(check, el("span", "", t(`${param.label}：允许在参数矩阵中逐组调整`, `${param.label}: allow adjusting this parameter per matrix row`)))
      paramSet.append(label)
    }
    paramSet.append(el("p", "fx-small muted", t("全部取消可调后，矩阵只运行默认参数。", "Unchecking every parameter leaves a single default parameter set for the matrix.")))
    options.append(paramSet)

    const outputSet = el("fieldset", "fx-option-group")
    outputSet.append(el("legend", "", t("写入步骤允许写出的文件", "Files that the write step may produce")))
    for (const artifact of draft.artifacts || []) {
      const label = el("label", "fx-check-row")
      const check = el("input")
      check.type = "checkbox"
      check.dataset.fxInput = `draft-output-${artifact.filename}`
      check.checked = choices.outputs.includes(artifact.filename)
      check.disabled = Boolean(busy)
      check.addEventListener("change", () => {
        const set = new Set(choices.outputs)
        if (check.checked) set.add(artifact.filename)
        else set.delete(artifact.filename)
        choices.outputs = [...set]
        paint()
      })
      label.append(check, el("span", "", `${artifact.filename} — ${artifact.label}`))
      outputSet.append(label)
    }
    outputSet.append(el("p", "fx-small muted", t(
      "系统还会在独立运行目录保存 manifest.json 收据。网络写入步骤：无；任意命令步骤：无。",
      "The independent run directory also keeps the system receipt manifest.json. Network write steps: none. Arbitrary command steps: none.",
    )))
    options.append(outputSet)
    panel.append(options)

    const stepTitle = el("h3", "", t("受影响步骤与写入边界", "Affected steps and write boundaries"))
    panel.append(stepTitle)
    const effectsList = el("ol", "fx-draft-steps")
    for (const step of draft.steps || []) {
      const li = el("li", "fx-draft-step")
      const effect = step.effects.readsInput
        ? t("只读输入文件", "Reads input file only")
        : step.effects.writesFiles?.length
          ? t(`写入 ${step.effects.writesFiles.filter((name) => choices.outputs.includes(name)).join("、") || "（未勾选业务输出）"} 与系统收据 manifest.json`, `Writes ${step.effects.writesFiles.filter((name) => choices.outputs.includes(name)).join(", ") || "(no business output selected)"} and the system receipt manifest.json`)
          : t("本机内存计算", "Local in-memory computation")
      li.append(el("strong", "", step.label), el("code", "", step.operator), el("span", "fx-small muted", effect), badge(t("不联网", "No network"), "ok"))
      effectsList.append(li)
    }
    panel.append(effectsList)

    const impact = el("div", "fx-impact")
    impact.append(el("h3", "", t("如果复用：影响范围与运行次数", "If reused: impact and run count")))
    const impactList = el("ul", "fx-plain-list")
    const planned = draft.impact?.plannedRuns ?? draft.defaultRows?.length ?? 0
    impactList.append(el("li", "", t(`默认矩阵共 ${planned} 组；只有参数或输入变化的组会重算，未变化的组复用已完成收据。`, `The default matrix has ${planned} group${planned === 1 ? "" : "s"}. Only groups with changed parameters or input recompute; unchanged groups reuse completed receipts.`)))
    const allStepLabels = (draft.steps || []).map((step) => step.label).join("、")
    if (choices.replaceInput) {
      impactList.append(el("li", "", t(`更换输入：影响全部步骤（${allStepLabels}）；当前 ${planned} 组都依赖输入内容。`, `Replacing input affects every step (${allStepLabels}); all ${planned} planned group${planned === 1 ? "" : "s"} depend on the input content.`)))
    }
    for (const param of draft.params || []) {
      if (!choices.tunable.includes(param.id)) continue
      const affected = param.affectedSteps.map((id) => draft.steps.find((step) => step.id === id)?.label || id).join("、")
      impactList.append(el("li", "", t(`调整“${param.label}”：影响 ${param.affectedSteps.length} 个步骤（${affected}）；当前矩阵 ${planned} 组使用该参数，只有参数不同的组需要重算。`, `Changing “${param.label}” affects ${param.affectedSteps.length} steps (${affected}). All ${planned} planned group${planned === 1 ? "" : "s"} use this parameter; only groups with a different parameter value recompute.`)))
    }
    impact.append(impactList)
    panel.append(impact)

    if (!choices.outputs.length) {
      panel.append(el("p", "notice warn", t("至少勾选一个写入步骤，才能保存为可重跑工作流；只留说明不能运行。", "Select at least one write step to save a runnable workflow. A note alone cannot run.")))
    }
    const actions = el("div", "row fx-actions")
    const solid = button(t("确认并固化工作流", "Confirm and solidify workflow"), "solidify", { primary: true, disabled: !choices.outputs.length })
    solid.addEventListener("click", () => {
      void perform("solidify", async () => {
        const result = await api.call("flows.solidify", {
          runId: draft.sourceRunId,
          name: memory.draftName || draft.name,
          replaceInput: choices.replaceInput,
          tunable: choices.tunable,
          outputs: choices.outputs,
          confirmed: true,
        })
        memory.draft = null
        memory.draftChoices = null
        memory.draftName = ""
        memory.selectedWorkflowId = result.workflow.id
        memory.matrixWorkflowId = ""
        return result
      })
    })
    const cancel = button(t("取消草案", "Discard draft"), "cancel-draft", { quiet: true })
    cancel.addEventListener("click", () => {
      if (busy) return
      memory.draft = null
      memory.draftChoices = null
      memory.draftName = ""
      memory.flash = { tone: "warn", text: t("已取消草案，未保存任何工作流。", "Draft discarded. No workflow was saved.") }
      paint()
    })
    actions.append(solid, cancel)
    panel.append(actions)
    return panel
  }

  function paramDefaults(recipe) {
    return Object.fromEntries((recipe.params || []).map((item) => [item.id, item.default]))
  }

  function ensureRowsShape(workflow) {
    if (!Array.isArray(memory.matrixRows) || !memory.matrixRows.length) memory.matrixRows = clone(workflow.defaultRows || [{ label: t("默认参数", "Default parameters"), params: paramDefaults(workflow) }])
    const defaults = paramDefaults(workflow)
    memory.matrixRows = memory.matrixRows.slice(0, 64).map((row, index) => ({
      label: typeof row?.label === "string" && row.label.trim() ? row.label : t(`组 ${index + 1}`, `Group ${index + 1}`),
      params: { ...defaults, ...(row?.params || {}) },
    }))
  }

  function buildWorkflows(current) {
    const workflows = current.workflows || []
    const panel = el("section", "panel fx-section")
    panel.dataset.fxSection = "workflows"
    const head = el("div", "fx-section-head")
    const heading = el("div", "")
    heading.append(el("h2", "", t("可复用工作流与参数矩阵", "Reusable workflows and parameter matrix")))
    heading.append(el("p", "muted", t(
      "工作流只从有完整收据的成功运行固化。每组参数拥有独立输出目录；预检、执行和复现对比分开记录。",
      "Workflows are solidified only from successful runs with complete receipts. Each parameter group writes to its own output directory; preflight, execution, and reproduction comparison stay separate.",
    )))
    head.append(heading, badge(t(`${workflows.length} 个工作流`, `${workflows.length} workflow${workflows.length === 1 ? "" : "s"}`)))
    panel.append(head)

    if (!workflows.length) {
      const empty = el("div", "fx-empty")
      empty.append(el("p", "", t("还没有已固化的可复用工作流。先在上方完成一次试点运行，再从成功收据生成草案并手动确认。", "No reusable workflow has been saved yet. Complete a pilot run above, then create a draft from its successful receipt and confirm it manually.")))
      empty.append(el("p", "fx-small muted", t("草稿预览、预检和临时运行不会自动写入工作流库。", "Draft previews, preflight, and temporary runs never write to the workflow library automatically.")))
      panel.append(empty)
      return panel
    }

    const selected = workflows.find((item) => item.id === memory.selectedWorkflowId) || workflows[0]
    memory.selectedWorkflowId = selected.id
    ensureRowsShape(selected)
    const split = el("div", "fx-workflow-split")
    const library = el("div", "fx-library")
    library.setAttribute("role", "group")
    library.setAttribute("aria-label", t("已固化工作流", "Saved workflows"))
    for (const workflow of workflows) {
      const active = workflow.id === selected.id
      const item = el("button", `fx-library-item${active ? " is-active" : ""}`)
      item.type = "button"
      item.dataset.fxWorkflowId = workflow.id
      item.setAttribute("aria-pressed", String(active))
      item.disabled = Boolean(busy)
      const copy = el("span", "fx-library-copy")
      copy.append(el("strong", "", workflow.name))
      copy.append(el("small", "muted", `v${workflow.version} · ${workflow.input.replaceable ? t("输入可替换", "replaceable input") : t("输入固定", "fixed input")} · ${workflow.params.filter((param) => param.tunable).length} ${t("个可调参数", "tunable")}`))
      item.append(copy)
      item.addEventListener("click", () => {
        if (busy) return
        memory.selectedWorkflowId = workflow.id
        memory.matrixWorkflowId = ""
        memory.workflowPreflight = null
        memory.selectedRunId = runsLatestFor(workflow.id) || memory.selectedRunId
        memory.compare = null
        paint()
      })
      library.append(item)
    }
    split.append(library)

    const detail = el("div", "fx-workflow-detail")
    const titleRow = el("div", "fx-subhead")
    const titleWrap = el("div", "")
    titleWrap.append(el("h3", "", selected.name))
    titleWrap.append(el("code", "fx-digest", selected.sha256))
    titleRow.append(titleWrap, badge(`v${selected.version}`, "ok"))
    detail.append(titleRow)
    detail.append(el("p", "muted fx-small", selected.description))
    const traits = el("div", "fx-trait-row")
    traits.append(
      badge(t(`输入：${selected.input.default}`, `Input: ${selected.input.default}`)),
      badge(t("受限声明式算子", "Restricted declarative operators"), "ok"),
      badge(t("不联网", "No network"), "ok"),
    )
    for (const artifact of selected.artifacts.filter((item) => item.enabled)) traits.append(badge(t(`允许写入 ${artifact.filename}`, `May write ${artifact.filename}`)))
    detail.append(traits)

    const inputRow = el("div", "fx-input-row")
    const inputField = el("label", "fx-field fx-grow")
    inputField.append(el("span", "", t("运行输入（项目内相对 CSV 路径）", "Run input (project-relative CSV path)")))
    const input = el("input")
    attrs(input, { type: "text", spellcheck: "false", autocomplete: "off", placeholder: selected.input.default })
    input.dataset.fxInput = "workflow-input"
    input.value = memory.matrixInput || selected.input.default || ""
    input.disabled = Boolean(busy) || !selected.input.replaceable
    input.addEventListener("input", () => {
      memory.matrixInput = input.value
      memory.workflowPreflight = null
    })
    input.addEventListener("change", () => { if (alive() && !busy) paint() })
    inputField.append(input)
    const choose = button(t("选择 CSV", "Choose CSV"), "pick-workflow-input", { disabled: !selected.input.replaceable })
    choose.addEventListener("click", () => {
      void perform("pick-workflow", async () => {
        const result = await api.call("flows.pickInput")
        if (result?.path) {
          memory.matrixInput = result.path
          memory.workflowPreflight = null
          if (input.isConnected) input.value = result.path
        }
      }, { refresh: false })
    })
    inputRow.append(inputField, choose)
    detail.append(inputRow)
    if (!selected.input.replaceable) detail.append(el("p", "fx-small muted", t("这个工作流固化时未开放替换输入；输入路径保持固化时的值。", "This workflow was saved without replaceable input, so its input path stays fixed.")))

    const tools = el("div", "row fx-actions")
    const preflightButton = button(t("预检当前流程与输入", "Preflight workflow and input"), "preflight-workflow")
    preflightButton.addEventListener("click", () => {
      void perform("preflight-workflow", async () => {
        const result = await api.call("flows.preflight", {
          workflowId: selected.id,
          inputPath: memory.matrixInput,
          params: memory.matrixRows?.[0]?.params || paramDefaults(selected),
        })
        memory.workflowPreflight = result
        memory.flash = null
      }, { refresh: false })
    })
    tools.append(preflightButton)
    detail.append(tools)
    if (memory.workflowPreflight) detail.append(renderPreflight(memory.workflowPreflight))

    const tunable = selected.params.filter((param) => param.tunable)
    const matrixHead = el("div", "fx-subhead fx-matrix-head")
    const matrixTitle = el("div", "")
    matrixTitle.append(el("h3", "", t("参数矩阵", "Parameter matrix")))
    matrixTitle.append(el("p", "muted fx-small", t(
      "逐组设置参数。每组写入独立目录；相同参数、输入内容、算子与环境的已完成组会复用收据。",
      "Set parameters row by row. Each group writes to its own directory; completed groups with identical parameters, input content, operators, and environment reuse receipts.",
    )))
    matrixHead.append(matrixTitle, badge(t(`${memory.matrixRows.length} 组`, `${memory.matrixRows.length} group${memory.matrixRows.length === 1 ? "" : "s"}`)))
    detail.append(matrixHead)

    if (!tunable.length) {
      detail.append(el("p", "notice", t("该工作流未开放可调参数，矩阵只运行一组默认参数。若需要主分析与敏感性分析，请在固化时保留参数可调。", "This workflow exposes no tunable parameters, so its matrix runs one default parameter set. Keep parameters tunable when solidifying to run a main and sensitivity analysis.")))
    }
    const table = el("table", "fx-matrix")
    const thead = el("thead")
    const headRow = el("tr")
    headRow.append(el("th", "", t("分析组名称", "Analysis label")))
    for (const param of tunable) headRow.append(el("th", "", param.label))
    headRow.append(el("th", "", t("操作", "Action")))
    thead.append(headRow)
    table.append(thead)
    const tbody = el("tbody")
    memory.matrixRows.forEach((row, index) => {
      const tr = el("tr")
      const labelCell = el("td")
      const labelInput = el("input")
      attrs(labelInput, { type: "text", maxlength: "80", "aria-label": t(`第 ${index + 1} 组名称`, `Group ${index + 1} label`) })
      labelInput.dataset.fxMatrixLabel = String(index)
      labelInput.value = row.label
      labelInput.disabled = Boolean(busy)
      labelInput.addEventListener("input", () => {
        if (memory.matrixRows[index]) memory.matrixRows[index].label = labelInput.value
        memory.workflowPreflight = null
      })
      labelInput.addEventListener("change", () => { if (alive() && !busy) paint() })
      labelCell.append(labelInput)
      tr.append(labelCell)
      for (const param of tunable) {
        const cell = el("td")
        const select = el("select")
        select.dataset.fxMatrixParam = param.id
        select.dataset.fxMatrixRow = String(index)
        select.setAttribute("aria-label", t(`第 ${index + 1} 组 ${param.label}`, `Group ${index + 1} ${param.label}`))
        for (const option of param.options || []) {
          const opt = el("option", "", option.label)
          opt.value = option.value
          select.append(opt)
        }
        select.value = row.params[param.id] ?? param.default
        select.disabled = Boolean(busy)
        select.addEventListener("change", () => {
          if (memory.matrixRows[index]) memory.matrixRows[index].params[param.id] = select.value
          memory.workflowPreflight = null
          paint()
        })
        cell.append(select)
        tr.append(cell)
      }
      const actionCell = el("td")
      const remove = linkButton(t("移除", "Remove"), null, { disabled: memory.matrixRows.length <= 1 })
      remove.dataset.fxRemoveRow = String(index)
      remove.addEventListener("click", () => {
        if (busy || memory.matrixRows.length <= 1) return
        memory.matrixRows.splice(index, 1)
        memory.workflowPreflight = null
        paint()
      })
      actionCell.append(remove)
      tr.append(actionCell)
      tbody.append(tr)
    })
    table.append(tbody)
    const tableWrap = el("div", "fx-table-wrap")
    tableWrap.append(table)
    detail.append(tableWrap)

    const matrixTools = el("div", "row fx-actions")
    const add = button(t("添加一组", "Add a group"), "matrix-add-row", { disabled: memory.matrixRows.length >= 64 || !tunable.length })
    add.addEventListener("click", () => {
      if (busy || memory.matrixRows.length >= 64) return
      const defaults = paramDefaults(selected)
      memory.matrixRows.push({ label: t(`参数组 ${memory.matrixRows.length + 1}`, `Parameter set ${memory.matrixRows.length + 1}`), params: defaults })
      memory.workflowPreflight = null
      paint()
    })
    const reset = button(t("恢复默认矩阵", "Reset default matrix"), "matrix-reset", { quiet: true })
    reset.addEventListener("click", () => {
      if (busy) return
      memory.matrixRows = clone(selected.defaultRows || [])
      memory.workflowPreflight = null
      paint()
    })
    const start = button(t("确认并建立矩阵批次", "Confirm and create matrix batch"), "matrix-start", { primary: true })
    start.addEventListener("click", () => {
      void perform("matrix-start", async () => {
        const result = await api.call("flows.matrix.start", {
          workflowId: selected.id,
          inputPath: memory.matrixInput,
          rows: memory.matrixRows.map((row) => ({ label: row.label, params: row.params })),
          confirmed: true,
        })
        memory.selectedBatchId = result.batch.id
        memory.lastResume = null
        memory.workflowPreflight = result.preflight || memory.workflowPreflight
        return result
      })
    })
    matrixTools.append(add, reset, start)
    detail.append(matrixTools)
    detail.append(el("p", "fx-small muted", t("建立批次只保存待运行计划，不会立即计算；之后可以逐组运行、主动中断并在确认后继续。", "Creating a batch saves a plan and does not compute immediately. You can then run one group, interrupt deliberately, and continue only after confirming.")))
    split.append(detail)
    panel.append(split)
    return panel
  }

  function runsLatestFor(workflowId) {
    return data?.runs?.find((run) => run.workflowId === workflowId)?.id || ""
  }

  function flowIsRates(run, workflow) {
    return run?.template === "rates" ||
      workflow?.template === "rates" ||
      Boolean(workflow?.mapping) ||
      Boolean(run?.result?.mapping) ||
      run?.result?.template === "rates" ||
      run?.result?.workflow?.id === "starter-rates"
  }

  function paramSummary(recipe, params) {
    return (recipe?.params || []).map((param) => {
      const option = (param.options || []).find((item) => item.value === params?.[param.id])
      return `${param.label || param.id}: ${option?.rowLabel || option?.label || params?.[param.id] || "—"}`
    }).join("；") || t("默认参数", "Default parameters")
  }

  function runParametersText(run, workflow) {
    if (workflow) return paramSummary(workflow, run.params)
    if (flowIsRates(run, workflow)) {
      const exclude = String(run.params?.excludeFlag ?? "")
      return exclude
        ? t(`敏感性分析：排除标记值“${exclude}”`, `Sensitivity analysis: exclude flag value “${exclude}”`)
        : t("主分析：不排除标记行", "Main analysis: keep flagged rows")
    }
    return Object.entries(run.params || {}).map(([key, value]) => `${key}: ${value || t("不排除", "none")}`).join("；") || t("默认参数", "Default parameters")
  }

  function buildBatches(current) {
    const batches = current.batches || []
    if (!batches.length) return null
    const batch = batches.find((item) => item.id === memory.selectedBatchId) || batches[0]
    memory.selectedBatchId = batch.id
    const workflow = (current.workflows || []).find((item) => item.id === batch.workflowId)
    const panel = el("section", "panel fx-section")
    panel.dataset.fxSection = "batches"
    panel.dataset.fxBatchId = batch.id
    const head = el("div", "fx-section-head")
    const heading = el("div", "")
    heading.append(el("h2", "", t("参数矩阵批次与中断恢复", "Parameter matrix batches and interruption recovery")))
    heading.append(el("p", "muted", t(
      "一组完成后可主动中断；已完成收据和未完成状态分别保留。继续前需要再次确认，并先核对已完成组是否仍与当前输入、参数和环境一致。",
      "Interrupt after a completed group to keep its receipt while leaving unfinished work pending. Continuing requires confirmation and first checks whether completed groups still match current input, parameters, and environment.",
    )))
    head.append(heading, statusBadge(batch.status))
    panel.append(head)

    if (batches.length > 1) {
      const picker = el("label", "fx-field fx-batch-picker")
      picker.append(el("span", "", t("查看批次", "View batch")))
      const select = el("select")
      select.dataset.fxInput = "batch-select"
      select.disabled = Boolean(busy)
      for (const item of batches) {
        const [label] = statusInfo(item.status)
        const option = el("option", "", `${item.workflowName} · ${t(`${item.groups.length} 组`, `${item.groups.length} group${item.groups.length === 1 ? "" : "s"}`)} · ${label} · ${item.id.slice(-8)}`)
        option.value = item.id
        select.append(option)
      }
      select.value = batch.id
      select.addEventListener("change", () => {
        memory.selectedBatchId = select.value
        memory.lastResume = null
        paint()
      })
      picker.append(select)
      panel.append(picker)
    }

    const summary = el("div", "fx-batch-summary")
    const completed = batch.groups.filter((group) => group.status === "completed").length
    const failed = batch.groups.filter((group) => group.status === "failed").length
    const pending = batch.groups.filter((group) => !["completed", "failed"].includes(group.status)).length
    summary.append(el("strong", "", `${batch.workflowName} · v${batch.workflowVersion}`))
    summary.append(el("span", "fx-small muted", `${batch.inputPath} · ${t(`完成 ${completed} / 待运行 ${pending} / 失败 ${failed}`, `completed ${completed} / pending ${pending} / failed ${failed}`)}`))
    panel.append(summary)

    if (batch.status === "planned") panel.append(el("p", "notice", t("批次已建立但尚未运行任何组。点击“运行下一组”可逐组检查，或确认并连续运行全部。", "The batch exists but no group has run. Use “Run next group” to inspect one at a time, or confirm and run all.")))
    if (batch.status === "paused") panel.append(el("p", "notice warn", t("已有组完成，剩余组尚未运行。可以继续下一组，或点击“在此中断”保存中断状态，之后需确认才能继续。", "Some groups are complete and the rest have not run. Run the next group, or choose “Interrupt here” to keep this pause as an interrupted batch that needs confirmation to continue.")))
    if (batch.status === "interrupted") {
      const msg = t("已中断：已完成组的收据保留，未完成组没有输出。点击确认继续前不会执行；若输入已变化，受影响的已完成组会标为待重算。", "Interrupted: completed receipts are kept and unfinished groups have no outputs. Nothing runs until you confirm; if input changed, affected completed groups are marked for recomputation.")
      panel.append(el("p", "notice warn", batch.recovery ? `${msg} ${batch.recovery}` : msg))
    }
    if (batch.status === "completed") panel.append(el("p", "notice ok", t("矩阵所有组均已完成并写入各自隔离目录。", "Every group is complete and has written to its own isolated directory.")))
    if (batch.status === "failed") panel.append(el("p", "notice bad", t("批次中的待运行组已结束，至少一组失败。失败原因保留在该组，不会自动重试。", "No pending groups remain and at least one failed. Its reason is kept on the row; nothing retries automatically.")))

    const resumeInfo = memory.lastResume?.batchId === batch.id ? memory.lastResume : null
    if (resumeInfo) {
      const note = el("p", "notice ok", t(
        `本次继续：新计算 ${resumeInfo.executedGroupIds?.length || 0} 组，复用已完成收据 ${resumeInfo.reusedGroupIds?.length || 0} 组（${[...(resumeInfo.reusedGroupIds || [])].join("、") || "无"}）。`,
        `Last continuation: ${resumeInfo.executedGroupIds?.length || 0} group(s) computed, ${resumeInfo.reusedGroupIds?.length || 0} reused (${[...(resumeInfo.reusedGroupIds || [])].join(", ") || "none"}).`,
      ))
      panel.append(note)
    }

    const table = el("table", "fx-batch-table")
    const thead = el("thead")
    const headRow = el("tr")
    for (const label of [t("组", "Group"), t("参数", "Parameters"), t("状态", "Status"), t("运行与原因", "Run and reason")]) headRow.append(el("th", "", label))
    thead.append(headRow)
    table.append(thead)
    const tbody = el("tbody")
    for (const group of batch.groups) {
      const tr = el("tr")
      tr.dataset.fxGroupId = group.id
      const labelCell = el("td")
      labelCell.append(el("strong", "", group.label), el("small", "muted fx-block", group.id))
      tr.append(labelCell)
      tr.append(el("td", "fx-small", workflow ? paramSummary(workflow, group.params) : Object.entries(group.params).map(([key, value]) => `${key}: ${value || t("不排除", "none")}`).join("；")))
      const statusCell = el("td")
      statusCell.append(statusBadge(group.status))
      tr.append(statusCell)
      const runCell = el("td")
      if (group.runId) {
        const open = linkButton(group.runId.slice(-12), null, { title: group.runId })
        open.dataset.fxOpenRun = group.runId
        open.addEventListener("click", () => {
          if (busy) return
          memory.selectedRunId = group.runId
          memory.compare = null
          paint()
        })
        runCell.append(open)
      }
      if (group.reused) runCell.append(badge(t("复用收据", "Receipt reused"), "ok"))
      runCell.append(el("span", "fx-small muted fx-block", group.message || t("尚未运行", "Not run yet")))
      tr.append(runCell)
      tbody.append(tr)
    }
    table.append(tbody)
    const tableWrap = el("div", "fx-table-wrap")
    tableWrap.append(table)
    panel.append(tableWrap)

    const actions = el("div", "row fx-actions")
    const canStep = ["planned", "paused"].includes(batch.status) && pending > 0
    const next = button(t("运行下一组", "Run next group"), "batch-step", { primary: canStep, disabled: !canStep || busy })
    next.addEventListener("click", () => {
      void perform("batch-step", async () => {
        const result = await api.call("flows.batch.step", { batchId: batch.id })
        if (result.run?.id) memory.selectedRunId = result.run.id
        memory.lastResume = null
        const message = result.group?.status === "completed"
          ? result.reused
            ? t("该组复用已完成收据，没有重新计算。", "This group reused a completed receipt and was not recomputed.")
            : t("该组已完成并写入独立输出目录。", "This group completed and wrote to an isolated output directory.")
          : result.group?.status === "failed"
            ? t("该组失败，原因已保存；其余组仍可按计划处理。", "This group failed and its reason was saved; remaining groups can still be handled.")
            : result.message
        return { message }
      })
    })
    const canInterrupt = ["planned", "paused"].includes(batch.status) && completed + failed > 0
    const interrupt = button(t("在此中断", "Interrupt here"), "batch-interrupt", { disabled: !canInterrupt || busy })
    interrupt.addEventListener("click", () => {
      void perform("batch-interrupt", async () => api.call("flows.batch.interrupt", { batchId: batch.id }))
    })
    const canResume = ["planned", "paused", "interrupted"].includes(batch.status) && (pending > 0 || batch.status === "interrupted")
    const resume = button(
      batch.status === "interrupted" ? t("确认继续剩余组", "Confirm and continue remaining groups") :
        batch.status === "paused" ? t("确认运行余下各组", "Confirm and run remaining groups") : t("确认并运行全部组", "Confirm and run all groups"),
      "batch-resume",
      { primary: batch.status === "interrupted", disabled: !canResume || busy },
    )
    resume.addEventListener("click", () => {
      void perform("batch-resume", async () => {
        const result = await api.call("flows.batch.resume", { batchId: batch.id, confirmed: true })
        memory.lastResume = { batchId: batch.id, reusedGroupIds: result.reusedGroupIds || [], executedGroupIds: result.executedGroupIds || [] }
        const groups = result.batch?.groups || []
        const lastExecuted = [...(result.executedGroupIds || [])].reverse().find((id) => groups.some((group) => group.id === id && group.runId))
        const lastCompleted = [...groups].reverse().find((group) => group.status === "completed" && group.runId)
        const failed = groups.find((group) => group.status === "failed" && group.runId)
        const focusGroup = failed || (lastExecuted ? groups.find((group) => group.id === lastExecuted) : lastCompleted)
        if (focusGroup?.runId) {
          memory.selectedRunId = focusGroup.runId
          memory.compare = null
        }
        return result
      })
    })
    actions.append(next, interrupt, resume)
    panel.append(actions)
    return panel
  }

  function traceText(step, rates = false) {
    const detail = step.detail || {}
    if (step.status === "failed") return step.error || t("步骤失败", "Step failed")
    switch (step.operator) {
      case "read_table":
        return t(`读取 ${detail.rows ?? 0} 条记录、${(detail.columns || []).length} 列（只读）`, `Read ${detail.rows ?? 0} records and ${(detail.columns || []).length} columns (read-only)`)
      case "dedupe_rows": {
        const ids = (detail.duplicateRows || []).map((row) => `${row.id || t("无编号", "no id")}${row.line ? t(` 第 ${row.line} 行`, ` line ${row.line}`) : ""}`).join("、")
        return t(`${detail.before} → ${detail.kept}；移除 ${detail.removed} 条重复行${ids ? `（${ids}）` : ""}`, `${detail.before} → ${detail.kept}; removed ${detail.removed} duplicate row${detail.removed === 1 ? "" : "s"}${ids ? ` (${ids})` : ""}`)
      }
      case "filter_rows": {
        if (!detail.excluded) return t(`排除标记“${detail.excludeFlag || "无"}”：未排除任何行，保留 ${detail.kept} 条`, `Exclude flag “${detail.excludeFlag || "none"}”: no rows excluded, ${detail.kept} kept`)
        const ids = (detail.excludedRows || []).map((row) => `${row.id || t("无编号", "no id")}${row.line ? t(` 第 ${row.line} 行`, ` line ${row.line}`) : ""}`).join("、")
        return t(`排除标记“${detail.excludeFlag}”：移除 ${detail.excluded} 行${ids ? `（${ids}）` : ""}，保留 ${detail.kept} 行`, `Exclude flag “${detail.excludeFlag}”: removed ${detail.excluded} row (${ids}), kept ${detail.kept}`)
      }
      case "group_sum":
        if (!rates) return (detail.groups || []).map((group) => `${group.group}: ${group.pots} ${t("盆", "pots")} · ${group.germinated}/${group.sown}`).join("；")
        return (detail.groups || []).map((group) => {
          const observations = group.observations ?? group.pots ?? group.count ?? "—"
          const events = group.events ?? group.germinated ?? group.numerator ?? "—"
          const total = group.total ?? group.sown ?? group.denominator ?? "—"
          return `${group.group}: ${observations} ${t("条观测", "observations")} · ${events}/${total}`
        }).join("；")
      case "compare_rates": {
        const relative = detail.relativeChangePercent
        const relativeText = relative === null || relative === undefined
          ? t("未定义（对照组率为 0）", "undefined (reference rate is zero)")
          : `${signed(relative)}%`
        return `${signed(detail.absoluteDifferencePercentagePoints)} ${t("个百分点", "percentage points")} · ${t("相对变化", "relative change")} ${relativeText}`
      }
      case "emit_outputs":
        return t(`写入 ${(detail.files || []).join("、")}；不联网`, `Wrote ${(detail.files || []).join(", ")}; no network`)
      default:
        return step.operator
    }
  }

  function renderTrace(run, workflow) {
    const wrap = el("div", "fx-trace")
    const rates = flowIsRates(run, workflow)
    wrap.append(el("h3", "", t("步骤与参数追溯", "Step and parameter trace")))
    const list = el("ol", "fx-trace-list")
    for (const step of run.trace || []) {
      const li = el("li", `fx-trace-step is-${step.status}`)
      li.dataset.fxTraceStep = step.id || ""
      const head = el("div", "fx-trace-head")
      head.append(el("strong", "", step.label || step.id || "—"), el("code", "", step.operator || "—"), statusBadge(step.status))
      li.append(head, el("p", "fx-small", traceText(step, rates)))
      list.append(li)
    }
    wrap.append(list)
    return wrap
  }

  function renderComparison(result) {
    if (!result) return null
    const box = el("section", "fx-compare")
    box.dataset.fxCompare = result.status
    const head = el("div", "fx-subhead")
    head.append(el("h3", "", t("复现对比", "Reproduction comparison")), statusBadge(result.status))
    box.append(head)
    box.append(el("p", `fx-small ${result.identical ? "fx-good" : "fx-warn-text"}`, result.note))
    const table = el("table", "fx-compare-table")
    const thead = el("thead")
    const hr = el("tr")
    for (const label of [t("检查项", "Check"), t("收据记录", "Stored"), t("当前", "Current"), t("结果", "Result")]) hr.append(el("th", "", label))
    thead.append(hr)
    table.append(thead)
    const tbody = el("tbody")
    for (const check of result.checks || []) {
      const tr = el("tr")
      tr.dataset.fxCompareCheck = check.id
      tr.append(
        el("td", "", check.label),
        el("td", "fx-mono", shortDigest(check.stored)),
        el("td", "fx-mono", shortDigest(check.current)),
        el("td", "", check.match ? t("一致", "Match") : t("不同", "Different")),
      )
      tbody.append(tr)
    }
    table.append(tbody)
    const wrap = el("div", "fx-table-wrap")
    wrap.append(table)
    box.append(wrap)
    if ((result.outputs || []).length) {
      const outputList = el("ul", "fx-plain-list fx-small")
      for (const output of result.outputs) {
        const label = output.status === "identical" ? t("摘要一致", "digest matches") : output.status === "changed" ? t("输出已变化", "output changed") : t("输出缺失或不可读", "output missing or unreadable")
        outputList.append(el("li", "", `${output.path} — ${label}`))
      }
      box.append(outputList)
    }
    return box
  }

  function buildRunDetail(run, current) {
    const workflow = (current.workflows || []).find((item) => item.id === run.workflowId)
    const detail = el("div", "fx-run-detail")
    detail.dataset.fxRunId = run.id
    const head = el("div", "fx-run-head")
    const heading = el("div", "")
    heading.append(el("h3", "", run.title))
    heading.append(el("code", "fx-digest", run.id))
    head.append(heading, statusBadge(run.status))
    detail.append(head)

    const meta = el("dl", "fx-meta")
    const addMeta = (label, value, mono = false) => {
      const div = el("div", "")
      div.append(el("dt", "", label), el("dd", mono ? "fx-mono" : "", value))
      meta.append(div)
    }
    addMeta(t("工作流版本", "Workflow version"), `${workflow?.name || run.title.split(" · ")[0]} · v${run.workflowVersion}`)
    addMeta(t("运行 ID", "Run ID"), run.id, true)
    addMeta(t("输入", "Input"), run.inputPath || "—", true)
    addMeta(t("输入摘要", "Input digest"), run.inputDigest ? shortDigest(run.inputDigest) : "—", true)
    addMeta(t("参数", "Parameters"), workflow ? paramSummary(workflow, run.params) : Object.entries(run.params || {}).map(([key, value]) => `${key}: ${value || t("不排除", "none")}`).join("；"))
    addMeta(t("记录时间", "Recorded"), formatTime(run.createdAt, zh), true)
    if (run.completedAt) addMeta(t("完成时间", "Completed"), formatTime(run.completedAt, zh), true)
    detail.append(meta)

    if (run.status !== "completed") {
      const tone = run.status === "failed" ? "bad" : "warn"
      const msg = el("div", `notice ${tone}`)
      msg.append(el("strong", "", run.status === "failed" ? t("本次运行失败", "This run failed") : t("本次运行未完成", "This run did not finish")))
      msg.append(el("p", "fx-small", run.error || t("没有可用于复用的完整收据。", "There is no complete receipt for reuse.")))
      msg.append(el("p", "fx-small", t("请先修正缺件、表格式或数据问题，再重新预检和运行；不会自动重试。", "Resolve missing files, table format, or data issues, then preflight and run again. Nothing retries automatically.")))
      detail.append(msg)
    } else {
      const result = run.result
      if (!result) {
        detail.append(el("p", "notice bad", t("收据存在但没有可显示的结果对象。", "The receipt exists but has no displayable result object.")))
      } else {
        const pipeline = result.pipeline || {}
        const summary = el("section", "fx-result-summary")
        summary.dataset.fxResult = "true"
        summary.append(el("h3", "", t("数值结果与样本口径", "Numeric results and sample accounting")))
        const chips = el("div", "fx-fact-row")
        chips.append(
          badge(t(`原始 ${pipeline.originalRows} 条`, `Original rows ${pipeline.originalRows}`)),
          badge(t(`移除重复 ${pipeline.duplicatesRemoved} 条`, `Duplicates removed ${pipeline.duplicatesRemoved}`)),
          badge(t(`去重后 ${pipeline.uniqueRows} 条`, `Unique observations: ${pipeline.uniqueRows}`)),
          badge(t(`排除标记 ${pipeline.excludedFlaggedRows} 行`, `Flagged rows excluded ${pipeline.excludedFlaggedRows}`), pipeline.excludedFlaggedRows ? "warn" : ""),
          badge(t(`进入分析 ${pipeline.analyzedRows} 行`, `Rows analyzed ${pipeline.analyzedRows}`)),
        )
        summary.append(chips)
        if (pipeline.excludedRows?.length) summary.append(el("p", "fx-small muted", t(`被排除的标记行：${pipeline.excludedRows.map((row) => `${row.id || "?"}（${row.flag}）`).join("、")}`, `Excluded flagged rows: ${pipeline.excludedRows.map((row) => `${row.id || "?"} (${row.flag})`).join(", ")}`)))

        const table = el("table", "fx-result-table")
        const thead = el("thead")
        const hr = el("tr")
        for (const label of [t("组别", "Group"), t("观测数", "Observations"), t("总数", "Total"), t("事件数", "Events"), t("比率", "Rate")]) hr.append(el("th", "", label))
        thead.append(hr)
        table.append(thead)
        const tbody = el("tbody")
        for (const row of result.groupRows || []) {
          const tr = el("tr")
          tr.dataset.fxResultGroup = row.group
          tr.append(el("td", "", row.group), el("td", "", row.pots), el("td", "", row.sown), el("td", "", row.germinated), el("td", "", `${row.ratePercent}%`))
          tbody.append(tr)
        }
        table.append(tbody)
        const tableWrap = el("div", "fx-table-wrap")
        tableWrap.append(table)
        summary.append(tableWrap)
        const cmp = result.comparison || {}
        const effect = el("p", "fx-effect")
        effect.dataset.fxResultEffect = "true"
        effect.append(el("strong", "", t(`${cmp.treatment} 相对 ${cmp.control}：`, `${cmp.treatment} versus ${cmp.control}: `)))
        effect.append(el("span", "", t(`绝对差 ${signed(cmp.absoluteDifferencePercentagePoints)} 个百分点`, `absolute difference ${signed(cmp.absoluteDifferencePercentagePoints)} percentage points`)))
        effect.append(el("span", "", t(`相对变化 ${signed(cmp.relativeChangePercent)}%`, `relative change ${signed(cmp.relativeChangePercent)}%`)))
        summary.append(effect)
        summary.append(el("p", "fx-small muted", t(
          `按未四舍五入的分组计数计算：${cmp.control} ${cmp.controlRatePercent}%，${cmp.treatment} ${cmp.treatmentRatePercent}%。相对变化以第一组为基准。`,
          `Computed from unrounded group counts: ${cmp.control} ${cmp.controlRatePercent}%, ${cmp.treatment} ${cmp.treatmentRatePercent}%. Relative change uses the first rate as its baseline.`,
        )))
        detail.append(summary)
        const interpretation = result.interpretation?.limitations
        if (interpretation) {
          const limits = el("p", "notice fx-limits", interpretation)
          limits.dataset.fxLimitations = "true"
          detail.append(limits)
        }
        const runActions = el("div", "row fx-actions")
        const draftButton = button(t("从本次成功运行生成草案", "Create draft from this successful run"), "draft-from-run", { primary: true })
        draftButton.dataset.fxRunId = run.id
        draftButton.addEventListener("click", () => {
          void perform("draft", async () => {
            const result = await api.call("flows.draft", { runId: run.id })
            memory.draft = result.draft
            memory.draftChoices = null
            memory.draftName = result.draft.name
            memory.selectedRunId = run.id
            memory.flash = { tone: "info", text: t("已生成待确认草案，尚未保存到工作流库。", "A pending draft was created; nothing has been saved to the workflow library yet.") }
          }, {
            refresh: false,
            after: () => {
              const target = container.querySelector("[data-fx-draft-heading]")
              if (target) target.scrollIntoView({ block: "start", behavior: "smooth" })
            },
          })
        })
        const compareButton = button(t("复现对比", "Compare reproduction"), "compare-run")
        compareButton.addEventListener("click", () => {
          void perform("compare", async () => {
            const result = await api.call("flows.compare", { runId: run.id })
            memory.compare = result
            memory.selectedRunId = run.id
            memory.flash = null
          }, { refresh: false })
        })
        runActions.append(draftButton, compareButton)
        detail.append(runActions)
        if (memory.compare?.runId === run.id) detail.append(renderComparison(memory.compare))
      }
    }

    if ((run.outputs || []).length) {
      const outputs = el("section", "fx-outputs")
      outputs.append(el("h3", "", t("输出文件（项目内隔离目录）", "Output files (isolated project directory)")))
      const list = el("ul", "fx-output-list")
      for (const relative of run.outputs) {
        const li = el("li", "")
        li.append(el("code", "", relative))
        const reveal = linkButton(t("定位", "Reveal"), null)
        reveal.addEventListener("click", () => {
          void perform("reveal", async () => {
            await api.call("core.reveal", { path: relative })
          }, { refresh: false })
        })
        li.append(reveal)
        list.append(li)
      }
      outputs.append(list)
      outputs.append(el("p", "fx-small muted", t("定位只打开文件所在位置，不运行文件，也不修改任何输出。", "Reveal only opens the containing folder. It does not run or modify any file.")))
      detail.append(outputs)
    }
    detail.append(renderTrace(run))
    return detail
  }

  function buildRuns(current) {
    const runs = current.runs || []
    const panel = el("section", "panel fx-section")
    panel.dataset.fxSection = "runs"
    const head = el("div", "fx-section-head")
    const heading = el("div", "")
    heading.append(el("h2", "", t("运行收据与复现对比", "Run receipts and reproduction comparison")))
    heading.append(el("p", "muted", t(
      "每次运行保留参数、输入摘要、步骤、输出哈希或失败原因。幂等复用只返回原收据，不增加新运行；复现对比只读检查当前环境、输入和输出是否仍一致。",
      "Every run keeps parameters, input digest, steps, output hashes, or a failure reason. Idempotent reuse returns the original receipt without a new run. Reproduction comparison read-only checks whether current environment, input, and outputs still agree.",
    )))
    head.append(heading, badge(t(`${runs.length} 次运行`, `${runs.length} run${runs.length === 1 ? "" : "s"}`)))
    panel.append(head)
    if (!runs.length) {
      panel.append(el("div", "fx-empty", t("尚无运行。可以先预检再做一次本地受控试点。", "No runs yet. Preflight and complete a restricted local pilot first.")))
      return panel
    }
    const selected = runs.find((run) => run.id === memory.selectedRunId) || runs[0]
    memory.selectedRunId = selected.id
    const split = el("div", "fx-runs-split")
    const history = el("div", "fx-run-history")
    history.setAttribute("role", "group")
    history.setAttribute("aria-label", t("运行历史", "Run history"))
    for (const run of runs) {
      const item = el("button", `fx-run-item${run.id === selected.id ? " is-active" : ""}`)
      item.type = "button"
      item.dataset.fxRunSelect = run.id
      item.setAttribute("aria-pressed", String(run.id === selected.id))
      item.disabled = Boolean(busy)
      const line = el("span", "fx-run-item-head")
      line.append(el("strong", "", run.title), statusBadge(run.status))
      item.append(line, el("small", "muted", `${formatTime(run.createdAt, zh)} · ${run.id}`))
      item.addEventListener("click", () => {
        if (busy) return
        memory.selectedRunId = run.id
        memory.compare = null
        paint()
      })
      history.append(item)
    }
    split.append(history, buildRunDetail(selected, current))
    panel.append(split)
    return panel
  }

  function paint() {
    if (!alive() || !data) return
    syncSelections(data)
    const page = el("section", "fx-page")
    page.setAttribute("aria-label", t("工作流", "Workflows"))
    page.append(buildIntro(data))
    const flash = showFlash()
    if (flash) page.append(flash)
    if (busy) {
      const working = el("p", "fx-working")
      working.setAttribute("role", "status")
      working.setAttribute("aria-live", "polite")
      working.textContent = busy === "state" ? t("正在读取工作流记录…", "Loading workflow records…") : t("正在处理本地请求，请稍候…", "Working on the local request…")
      page.append(working)
    }
    page.append(buildStarter(data))
    const draft = buildDraft(data)
    if (draft) page.append(draft)
    page.append(buildWorkflows(data))
    const batches = buildBatches(data)
    if (batches) page.append(batches)
    page.append(buildRuns(data))
    container.replaceChildren(page)
  }

  function onAbort() {
    disposed = true
  }
  signal?.addEventListener("abort", onAbort, { once: true })

  const loading = el("div", "fx-loading", t("正在读取工作流记录…", "Loading workflow records…"))
  loading.setAttribute("role", "status")
  container.replaceChildren(loading)
  try {
    const loaded = await api.call("flows.state")
    if (!alive()) return () => {}
    data = loaded
    syncSelections(data)
    paint()
  } catch (error) {
    if (!alive()) return () => {}
    const box = el("div", "fx-load-error notice bad")
    box.setAttribute("role", "alert")
    box.append(el("strong", "", t("未能读取工作流记录。", "Could not load workflow records.")))
    box.append(el("p", "", messageOf(error)))
    const retry = el("button", "primary", t("重试", "Try again"))
    retry.type = "button"
    retry.addEventListener("click", () => { void api.refresh().catch(() => {}) })
    box.append(retry)
    container.replaceChildren(box)
  }

  return () => {
    disposed = true
    signal?.removeEventListener("abort", onAbort)
  }
}
