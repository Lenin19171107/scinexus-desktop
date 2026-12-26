import { buildToolPrompt } from "./tools-prompt.js"
import { createPromptEditor } from "./prompt-editor.js"
import { normalizeFillResult, describeFillFailure } from "./wishes.js"

export async function render(root, ctx) {
  const L = (zh, en) => ctx.t(zh, en)
  const state = {
    data: null,
    loading: false,
    saving: false,
    planning: false,
    planAttempt: 0,
    plan: null,
    job: null,
    ignoredJobId: "",
    openTools: new Set(),
    pollTimer: null,
    aiCopying: "",
    aiFilling: "",
  }

  function pick(value, fallback = "") {
    if (typeof value === "string") return value
    if (value && typeof value === "object") {
      return ctx.zh ? value.zh ?? value.en ?? fallback : value.en ?? value.zh ?? fallback
    }
    return fallback
  }

  function h(tag, props = {}, ...children) {
    const node = document.createElement(tag)
    for (const [key, value] of Object.entries(props || {})) {
      if (value === null || value === undefined || value === false) continue
      if (key === "class") node.className = value
      else if (key === "text") node.textContent = String(value)
      else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value)
      else if (key === "checked" || key === "disabled" || key === "open" || key === "selected" || key === "hidden" || key === "required" || key === "tabIndex") node[key] = value
      else if (key === "value") node.value = value
      else node.setAttribute(key, value === true ? "" : String(value))
    }
    for (const child of children.flat(2)) {
      if (child === null || child === undefined || child === false) continue
      node.append(child instanceof Node ? child : document.createTextNode(String(child)))
    }
    return node
  }

  function button(label, className, onclick, options = {}) {
    return h("button", { type: "button", class: className, onclick, ...options }, label)
  }

  function code(value, className = "tools-code") {
    return h("code", { class: className, text: value })
  }

  function svgIcon(name, className = "tools-icon") {
    const ns = "http://www.w3.org/2000/svg"
    const svg = document.createElementNS(ns, "svg")
    svg.setAttribute("class", className)
    svg.setAttribute("aria-hidden", "true")
    svg.setAttribute("focusable", "false")
    const use = document.createElementNS(ns, "use")
    use.setAttribute("href", `#i-${name}`)
    svg.append(use)
    return svg
  }

  function normalizePath(value) {
    return String(value || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()
  }

  function jobRunning() {
    return state.job?.status === "running"
  }

  function settingsLocked() {
    return state.loading || state.saving || jobRunning()
  }

  function formatTime(value) {
    if (!value) return ""
    try {
      return new Date(value).toLocaleTimeString(ctx.zh ? "zh-CN" : "en-US", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    } catch {
      return String(value)
    }
  }

  function formatDuration(ms) {
    if (!Number.isFinite(ms)) return ""
    if (ms < 1000) return `${Math.round(ms)} ms`
    return `${(ms / 1000).toFixed(ms >= 10000 ? 0 : 1)} s`
  }

  function statusLabel(status) {
    if (status === "ok" || status === "succeeded") return L("已就绪", "Ready")
    if (status === "partial") return L("部分可用", "Partial")
    if (status === "missing") return L("未检测到", "Not detected")
    if (status === "unknown") return L("待复查", "Needs review")
    if (status === "running") return L("运行中", "Running")
    if (status === "pending") return L("等待", "Pending")
    if (status === "failed") return L("失败", "Failed")
    if (state.job?.cancelling && status === "cancelled") return L("正在取消", "Cancelling")
    if (status === "cancelled") return L("已取消", "Cancelled")
    if (status === "noop") return L("无需安装", "Nothing to install")
    if (status === "ready") return L("可安装", "Ready to install")
    if (status === "blocked") return L("需先处理", "Blocked")
    return L("未知", "Unknown")
  }

  function statusTone(status) {
    if (status === "ok" || status === "succeeded") return "ok"
    if (status === "partial" || status === "running" || status === "pending") return "progress"
    if (status === "missing" || status === "failed") return "danger"
    if (status === "unknown" || status === "blocked") return "warn"
    return "neutral"
  }

  function badge(status, customLabel) {
    return h("span", { class: `tools-badge tone-${statusTone(status)}`, text: customLabel || statusLabel(status) })
  }

  function toolStatus(toolId) {
    return state.data?.detection?.tools?.[toolId]?.status || "unknown"
  }

  function toolGroupCount(result) {
    return Object.keys(result?.packages || {}).length
  }

  function environmentLabel(environment) {
    if (!environment) return L("尚无可用 Python 环境", "No Python environment available")
    if (environment.kind === "active-project-venv" || environment.kind === "project-venv") {
      return L(`项目 venv（${environment.path}）`, `Project venv (${environment.path})`)
    }
    if (environment.kind === "default-venv") {
      return L(`默认科研环境（${environment.path}）`, `Default research environment (${environment.path})`)
    }
    return L(`基础 Python（${environment.path || environment.executable}）`, `Base Python (${environment.path || environment.executable})`)
  }

  function torchVariantText(variant) {
    if (!variant) return ""
    if (variant === "cpu") return L("CPU 构建", "CPU build")
    if (/^cu\d+$/.test(variant)) return L(`CUDA 构建（${variant}）`, `CUDA build (${variant})`)
    return L("构建类型无法从版本号确认", "Build type could not be confirmed from the version")
  }

  function evidenceLines(tool, result) {
    if (!result) return [L("尚未检测。", "Not inspected yet.")]
    const status = result.status
    const id = tool.id
    if (id === "python") {
      if (status === "ok") return [`Python ${result.version || ""}`, result.executable || ""].filter(Boolean)
      if (status === "partial") {
        const old = result.candidates?.find((item) => item.detected && !item.supported)
        return [
          L(
            `只找到低于要求的 Python${old?.version ? ` ${old.version}` : ""}，至少需要 Python 3.10。`,
            `Only Python${old?.version ? ` ${old.version}` : ""} was found below the required version; Python 3.10+ is needed.`,
          ),
          old?.path || "",
        ].filter(Boolean)
      }
      return [L("未在 PATH 或常见安装位置找到可用的 Python 3.10+。", "No working Python 3.10+ was found on PATH or in common install locations.")]
    }
    if (tool.pathMode === "python-env") {
      const lines = []
      if (result.environment) lines.push(L(`检测环境：${environmentLabel(result.environment)}`, `Checked environment: ${environmentLabel(result.environment)}`))
      else lines.push(L("未检测到可用的 Python 环境，软件包尚未检查。", "No usable Python environment is available, so packages were not inspected."))
      if (result.packageCount) {
        lines.push(L(`已安装 ${result.presentCount || 0}/${result.packageCount} 个包`, `${result.presentCount || 0}/${result.packageCount} packages installed`))
        if (result.missing?.length) lines.push(L(`缺少：${result.missing.join("、")}`, `Missing: ${result.missing.join(", ")}`))
      }
      if (id === "pytorch" && result.packages?.torch?.present) {
        lines.push(`torch ${result.packages.torch.version || ""}`.trim())
        if (result.torchVariant) lines.push(torchVariantText(result.torchVariant))
      }
      if (result.error && status !== "ok") lines.push(result.error)
      return lines
    }
    if (id === "r") {
      if (status === "ok") return [`Rscript ${result.version || ""}`, result.executable || ""].filter(Boolean)
      return [L("未找到可用的 Rscript；请先安装 R 或检查 PATH。", "No working Rscript was found; install R or check PATH.")]
    }
    if (id === "r-packages") {
      const total = toolGroupCount(result) || 4
      const lines = [L(`已安装 ${result.presentCount || 0}/${total} 个 R 包`, `${result.presentCount || 0}/${total} R packages installed`)]
      if (result.missing?.length) lines.push(L(`缺少：${result.missing.join("、")}`, `Missing: ${result.missing.join(", ")}`))
      if (result.library) lines.push(L(`管理库：${result.library}`, `Managed library: ${result.library}`))
      if (result.error) lines.push(result.error)
      return lines
    }
    if (id === "zotero") {
      if (status === "ok") return [`Zotero ${result.version || ""}`.trim(), result.executable || ""].filter(Boolean)
      return [L("未在 PATH 或常见安装位置找到 zotero.exe；非默认路径可把安装目录加入下方高级自定义 PATH。", "zotero.exe was not found on PATH or in common locations; add a non-default install folder under Advanced.")]
    }
    if (id === "bbt") {
      if (status === "ok") return [L(`已在 ${result.matchedProfiles?.length || 1} 个 Zotero 配置中检测到 Better BibTeX。`, `Better BibTeX was found in ${result.matchedProfiles?.length || 1} Zotero profile(s).`)]
      if (!result.zoteroDetected) return [L("尚未检测到 Zotero；请先安装并启动 Zotero。", "Zotero is not detected yet; install and launch Zotero first.")]
      if (!result.profilesFound) return [L("未找到 Zotero 配置目录；请启动一次 Zotero 后重新检测。", "No Zotero profile directory was found; launch Zotero once and rescan.")]
      return [
        L(
          `已检查 ${result.profilesFound} 个 Zotero 配置，未发现插件。若使用自定义数据目录，请在 Zotero 内确认。`,
          `Checked ${result.profilesFound} Zotero profile(s) without finding the add-on. Confirm inside Zotero if a custom data directory is used.`,
        ),
      ]
    }
    if (id === "latex") {
      const lines = []
      const commands = result.commands || {}
      const found = Object.entries(commands).filter(([, item]) => item.found)
      if (result.engine && commands[result.engine]) {
        lines.push(L(`主引擎：${result.engine}`, `Primary engine: ${result.engine}`))
        if (commands[result.engine].version) lines.push(String(commands[result.engine].version))
      } else {
        lines.push(L("未检测到可用的 xelatex 或 pdflatex。", "No working xelatex or pdflatex was detected."))
      }
      if (found.length) {
        lines.push(
          L(
            `已找到命令：${found.map(([name]) => name).join("、")}`,
            `Commands found: ${found.map(([name]) => name).join(", ")}`,
          ),
        )
      }
      if (result.missing?.length) lines.push(L(`建议补齐：${result.missing.join("、")}`, `Recommended additions: ${result.missing.join(", ")}`))
      const extras = result.extras || {}
      if (extras.ctex === false) lines.push(L("未检出 ctex.sty，中文排版前需安装 ctex。", "ctex.sty was not found; install ctex before Chinese typesetting."))
      if (extras.biblatex === false) lines.push(L("未检出 biblatex.sty，使用 biber 参考文献前需安装。", "biblatex.sty was not found; install it before using biber bibliographies."))
      return lines
    }
    if (id === "poppler") {
      const commands = result.commands || {}
      const lines = []
      for (const [name, item] of Object.entries(commands)) {
        if (item.ok) lines.push(`${name} ${item.version || ""}`.trim())
      }
      if (result.missing?.length) lines.push(L(`缺少：${result.missing.join("、")}`, `Missing: ${result.missing.join(", ")}`))
      if (!lines.length) lines.push(L("未检测到 pdftotext、pdftoppm、pdfinfo。", "pdftotext, pdftoppm, and pdfinfo were not detected."))
      return lines
    }
    if (id === "pwsh") {
      if (status === "ok") return [`PowerShell ${result.version || ""}`.trim(), result.executable || ""].filter(Boolean)
      if (status === "partial") {
        return [
          result.version
            ? L(
                `检测到 PowerShell ${result.version}，但科研枢纽只接受 PowerShell 7.x。`,
                `Detected PowerShell ${result.version}, but SciNexus accepts only PowerShell 7.x.`,
              )
            : L("已找到 pwsh，但无法确认其为 PowerShell 7.x。", "Found pwsh, but could not confirm PowerShell 7.x."),
          result.executable || "",
          L(
            "请从应用顶部菜单“科研枢纽 → PowerShell 7…”安装，或按工具卡手动安装后重新检测。",
            "Install it from the app menu “SciNexus → PowerShell 7…” or follow the card's manual steps, then rescan.",
          ),
        ].filter(Boolean)
      }
      return [
        L(
          "未找到可用的 pwsh；请从应用顶部菜单“科研枢纽 → PowerShell 7…”安装，或按工具卡手动安装。",
          "No usable pwsh was found; install PowerShell 7 from the app menu “SciNexus → PowerShell 7…” or follow the card's manual steps.",
        ),
      ]
    }
    if (status === "ok") return [result.version || L("已检测", "Detected"), result.executable || ""].filter(Boolean)
    if (status === "partial") {
      return [
        L(`已找到 ${result.executable || "命令"}，但版本检查失败。`, `Found ${result.executable || "the command"}, but its version check failed.`),
        result.error || "",
      ].filter(Boolean)
    }
    return [L("未在 PATH 或常见安装位置找到该命令。", "The command was not found on PATH or in common install locations.")]
  }

  function pathSummary(tool) {
    if (tool.pathMode === "python-env") {
      const defaultPath = state.data.detection.environments.defaultVenv.path
      const projectPath = state.data.detection.environments.projectVenv?.path || (state.data.project ? `${state.data.project}/.venv` : L("打开项目后可用", "Available after opening a project"))
      return L(`默认：${defaultPath}；项目：${projectPath}`, `Default: ${defaultPath}; project: ${projectPath}`)
    }
    if (tool.pathMode === "r-library") return state.data.detection.environments.rLibrary.path
    const paths = tool.paths || []
    if (!paths.length) return L("按官方安装说明操作", "Follow the official installation guide")
    if (paths.length === 1) return pick(paths[0].location)
    return L(`${paths.length} 种安装方式（展开查看）`, `${paths.length} installation options (expand to view)`)
  }

  function needForAutomatedTool(tool) {
    const automated = tool.automation === "pytorch" ? "pytorch" : tool.automation === "r-packages" ? "r-packages" : tool.group
    return state.data.catalog.needs.find((need) => need.automated === automated) || null
  }

  function targetForLibrary() {
    return state.data.settings.pythonEnv === "project" && state.data.project ? "project" : "default"
  }

  function allNeeds() {
    return state.data?.catalog?.needs || []
  }

  function selectedNeeds() {
    return new Set(state.data?.settings?.needs || [])
  }

  function selectedNeedTitles() {
    const selected = selectedNeeds()
    return allNeeds()
      .filter((need) => selected.has(need.id))
      .map((need) => pick(need.title))
      .filter(Boolean)
  }

  function currentToolPrompt() {
    return buildToolPrompt({ zh: Boolean(ctx.zh), needs: selectedNeedTitles() })
  }

  function aiSelectionSummary() {
    const titles = selectedNeedTitles()
    if (!titles.length) return L("未选需求也能用 · AI 会先问你", "No needs selected yet · AI will ask first")
    if (titles.length === 1) return L(`已带入：${titles[0]}`, `Included: ${titles[0]}`)
    return L(`已带入 ${titles.length} 项：${titles[0]}等`, `Included ${titles.length} needs: ${titles[0]} +${titles.length - 1}`)
  }

  function needCoverage(need) {
    const statuses = need.tools.map((id) => toolStatus(id))
    const okCount = statuses.filter((status) => status === "ok").length
    const unknown = statuses.some((status) => status === "unknown" || status === "partial")
    const tone = okCount === statuses.length ? "ok" : okCount > 0 || unknown ? "partial" : "missing"
    return { okCount, total: statuses.length, tone }
  }

  const page = h("section", { class: "tools-page", "aria-labelledby": "tools-heading" })
  const aiDialog = h("dialog", { class: "tools-dialog tools-ai-dialog", "aria-labelledby": "tools-ai-dialog-title" })
  let previewEditor
  const aiUi = buildAiAssist()

  function costNotice() {
    return h(
      "div",
      { class: "tools-ai-cost", role: "note" },
      h("span", { class: "tools-ai-cost-label", text: L("费用", "Cost") }),
      h("p", {
        class: "tools-ai-cost-text",
        text: L(
          "预览、复制和填入不消耗额度。发送后会使用模型额度，可能收费。",
          "Previewing, copying, and filling use no quota. Sending uses model quota and may cost money.",
        ),
      }),
    )
  }

  function buildAiAssist() {
    const selection = h("span", { class: "tools-ai-context", role: "status", "aria-live": "polite" })
    const status = h("p", { class: "tools-ai-status", role: "status", "aria-live": "polite", hidden: true })
    const fill = button(L("填入工作区输入框", "Fill workspace input"), "tools-button tools-button-primary tools-ai-primary", () => void fillPrompt(), { "data-ai-action": "fill" })
    const copy = button(L("复制完整提示词", "Copy full prompt"), "tools-button", () => void copyPrompt(), { "data-ai-action": "copy" })
    const preview = button(L("展开完整提示词", "Show full prompt"), "tools-button tools-button-quiet", () => showAiPreview(), { "data-ai-action": "preview" })
    const excerpt = h("p", { class: "tools-ai-example-text prompt-excerpt", text: currentToolPrompt() })
    const modelLink = button(L("未接入模型？去模型设置", "No model connected? Open settings"), "tools-link-button tools-ai-model-link", () => openModelsPage())
    const section = h(
      "section",
      { class: "tools-ai", "aria-labelledby": "tools-ai-heading", "data-ai-assist": "" },
      h(
        "div",
        { class: "tools-ai-main" },
        h("span", { class: "tools-ai-icon", "aria-hidden": "true" }, svgIcon("file-text")),
        h(
          "div",
          { class: "tools-ai-copy" },
          h(
            "div",
            { class: "tools-ai-title-row" },
            h("h3", { id: "tools-ai-heading", text: L("帮我配置科研环境", "Set up my research environment") }),
            selection,
          ),
          h("p", {
            class: "tools-ai-lead",
            text: L(
              "无需勾选，直接复制或填入。发送后先聊现有工具够不够用。",
              "No selection needed. Use the full prompt to find out if your setup is enough.",
            ),
          }),
        ),
        h("div", { class: "tools-ai-actions" }, fill, copy, preview),
      ),
      h(
        "div",
        { class: "tools-ai-example" },
        h("span", { class: "tools-ai-example-label", text: L("提示词预览", "Prompt preview") }),
        excerpt,
      ),
      costNotice(),
      h(
        "div",
        { class: "tools-ai-facts" },
        h("span", { class: "tools-ai-fact", text: L("填入或 Ctrl+V 只是准备文字。请检查后再手动发送；应用不会自动发送。", "Filling or Ctrl+V only prepares the text. Review it, then send it manually; the app never sends it.") }),
        h("span", { class: "tools-ai-fact", text: L("也可在下方自行安装，无需调用模型。", "Or install tools yourself below without calling a model.") }),
        modelLink,
      ),
      status,
    )
    return { section, selection, status, fill, copy, preview, modelLink, excerpt }
  }

  function setAiStatus(tone, message) {
    const text = String(message || "")
    aiUi.modelLink.classList.remove("is-attention")
    aiUi.status.hidden = !text
    aiUi.status.textContent = text
    aiUi.status.dataset.tone = tone || "info"
    const dialogStatus = aiDialog.querySelector("[data-ai-dialog-status]")
    if (dialogStatus) {
      dialogStatus.hidden = !text
      dialogStatus.textContent = text
      dialogStatus.dataset.tone = tone || "info"
    }
  }

  function promptBusy() {
    return Boolean(state.aiCopying || state.aiFilling)
  }

  function currentPromptText(fromDialog = false) {
    if (fromDialog && aiDialog.open) {
      const previewNode = aiDialog.querySelector("[data-ai-prompt]")
      if (previewNode) return previewNode.textContent || ""
    }
    return currentToolPrompt()
  }

  function syncAiAssist() {
    const titles = selectedNeedTitles()
    const prompt = currentToolPrompt()
    if (aiUi.excerpt.textContent !== prompt) aiUi.excerpt.textContent = prompt
    aiUi.selection.textContent = aiSelectionSummary()
    aiUi.selection.setAttribute(
      "title",
      titles.length ? titles.join(L("、", ", ")) : L("不用先选，发出提示词后可以从你的目标聊起。", "You can start with your goal without selecting anything."),
    )
    const busy = promptBusy()
    const tooLong = prompt.length > 4096
    aiUi.section.setAttribute("aria-busy", String(busy))
    aiUi.fill.disabled = busy || tooLong
    aiUi.copy.disabled = busy || tooLong
    aiUi.preview.disabled = busy
    if (tooLong) {
      aiUi.status.dataset.lengthError = "true"
      setAiStatus("warn", L("提示词过长，请展开精简正文或减少勾选项。", "Prompt too long. Edit the text or select fewer needs."))
    } else if (aiUi.status.dataset.lengthError) {
      delete aiUi.status.dataset.lengthError
      setAiStatus("", "")
    }
    aiUi.fill.textContent = state.aiFilling ? L("正在填入…", "Filling…") : L("填入工作区输入框", "Fill workspace input")
    aiUi.copy.textContent = state.aiCopying === "copying" ? L("正在复制…", "Copying…") : L("复制完整提示词", "Copy full prompt")
    if (!aiDialog.open) return
    const previewNode = aiDialog.querySelector("[data-ai-prompt]")
    if (previewNode.textContent !== prompt) previewNode.textContent = prompt
    previewNode.hidden = previewEditor.editing
    previewEditor.sync("tools", prompt, busy)
    for (const actionButton of aiDialog.querySelectorAll("[data-ai-action]")) {
      actionButton.disabled = busy || tooLong || previewEditor.editing
      if (actionButton.dataset.aiAction === "copy") {
        actionButton.textContent = state.aiCopying === "copying" ? L("正在复制…", "Copying…") : L("复制完整提示词", "Copy full prompt")
      } else if (actionButton.dataset.aiAction === "workspace") {
        actionButton.textContent = state.aiCopying === "copying-workspace"
          ? L("正在复制…", "Copying…")
          : state.aiCopying === "opening"
            ? L("正在打开工作区…", "Opening workspace…")
            : L("复制并前往工作区", "Copy and open workspace")
      } else if (actionButton.dataset.aiAction === "fill") {
        actionButton.textContent = state.aiFilling ? L("正在填入…", "Filling…") : L("填入工作区输入框", "Fill workspace input")
      }
    }
  }

  function openModelsPage() {
    if (aiDialog.open) aiDialog.close()
    ctx.go("models")
  }

  function selectAiPromptText() {
    const promptNode = aiDialog.querySelector("[data-ai-prompt]")
    if (!promptNode) return
    promptNode.focus({ preventScroll: true })
    const selection = window.getSelection?.()
    if (!selection) return
    const range = document.createRange()
    range.selectNodeContents(promptNode)
    selection.removeAllRanges()
    selection.addRange(range)
  }

  function showAiPreview({ text = null, titles = null, selectAll = false, statusText = "", statusTone = "error" } = {}) {
    const previewTitles = Array.isArray(titles) ? titles : selectedNeedTitles()
    const promptText = typeof text === "string" ? text : currentToolPrompt()
    previewEditor = createPromptEditor(Boolean(ctx.zh), () => {
      setAiStatus("", "")
      syncAiAssist()
    })
    const promptNode = h("pre", {
      class: "tools-ai-prompt",
      tabindex: "0",
      "data-ai-prompt": "",
      "aria-label": L("完整 AI 提示词", "Full AI prompt"),
      text: promptText,
    })
    const scopeText = previewTitles.length
      ? L(`提示词中已带入 ${previewTitles.length} 项已选需求：${previewTitles.join("、")}`, `This prompt includes ${previewTitles.length} selected need${previewTitles.length === 1 ? "" : "s"}: ${previewTitles.join(", ")}`)
      : L("还没选需求；提示词会让 AI 先问你打算做什么。", "No needs selected yet; the prompt asks the AI to find out what you want to do first.")
    const dialogStatus = h("p", {
      class: "tools-ai-status tools-ai-dialog-status",
      role: "status",
      "aria-live": "polite",
      "data-tone": statusTone,
      "data-ai-dialog-status": "",
      hidden: !statusText,
      text: statusText,
    })
    const wrapper = h(
      "div",
      { class: "tools-dialog-shell" },
      h(
        "div",
        { class: "tools-dialog-head" },
        h("h2", { id: "tools-ai-dialog-title", tabindex: "-1", text: L("帮我配置科研环境 · 提示词预览", "Set up my research environment · Prompt preview") }),
        button(L("关闭", "Close"), "tools-button tools-button-quiet", () => aiDialog.close(), { "aria-label": L("关闭提示词预览", "Close prompt preview") }),
      ),
      h(
        "div",
        { class: "tools-dialog-body" },
        h("p", {
          class: "tools-ai-dialog-intro",
          text: L(
            "复制后在项目对话按 Ctrl+V 粘贴，也可以直接填入空白输入框。检查后手动发送。提示词要求 AI 在检查本机或安装前分别征得你的同意。",
            "Paste with Ctrl+V in a project chat or fill an empty workspace input. Review and send it yourself. The prompt asks AI to get separate approval for local checks and installation.",
          ),
        }),
        costNotice(),
        h("p", { class: "tools-ai-dialog-context", text: scopeText }),
        promptNode,
        previewEditor.root,
        h("p", { class: "tools-ai-dialog-select-hint", text: L("可选中文字按 Ctrl+C 手动复制。编辑后点「应用修改」再复制或填入。", "Select text and press Ctrl+C to copy it manually. After editing, apply your changes before copying or filling.") }),
        dialogStatus,
        h(
          "div",
          { class: "tools-ai-dialog-model" },
          h("span", { text: L("还没接入模型？", "No model connected yet?") }),
          button(L("去模型设置", "Open model settings"), "tools-link-button", () => openModelsPage(), { "data-ai-models": "dialog" }),
        ),
      ),
      h(
        "div",
        { class: "tools-dialog-footer" },
        button(L("关闭", "Close"), "tools-button tools-button-quiet", () => aiDialog.close()),
        button(L("复制完整提示词", "Copy full prompt"), "tools-button", () => void copyPrompt({ fromDialog: true }), { "data-ai-action": "copy" }),
        button(L("复制并前往工作区", "Copy and open workspace"), "tools-button", () => void copyPrompt({ goWorkspace: true, fromDialog: true }), { "data-ai-action": "workspace" }),
        button(L("填入工作区输入框", "Fill workspace input"), "tools-button tools-button-primary", () => void fillPrompt({ fromDialog: true }), { "data-ai-action": "fill" }),
      ),
    )
    aiDialog.replaceChildren(wrapper)
    if (!aiDialog.open) {
      try {
        aiDialog.showModal()
      } catch {
        aiDialog.setAttribute("open", "")
      }
    }
    syncAiAssist()
    if (selectAll) {
      selectAiPromptText()
    } else {
      const heading = aiDialog.querySelector("#tools-ai-dialog-title")
      if (heading) heading.focus()
    }
  }

  async function copyPrompt({ goWorkspace = false, fromDialog = false } = {}) {
    if (promptBusy()) return false
    const titles = selectedNeedTitles()
    const text = currentPromptText(fromDialog)
    state.aiCopying = goWorkspace ? "copying-workspace" : "copying"
    setAiStatus("", "")
    syncAiAssist()
    try {
      const copied = await ctx.invoke("app.copyToolPrompt", { text })
      if (!page.isConnected) return false
      if (copied !== true) throw new Error(L("复制接口未确认成功", "The copy handler did not confirm success"))
      if (goWorkspace) {
        if (fromDialog && aiDialog.open) aiDialog.close()
        state.aiCopying = "opening"
        setAiStatus("info", L("已复制提示词，正在打开工作区…", "Prompt copied. Opening the workspace…"))
        syncAiAssist()
        try {
          await ctx.invoke("app.workspace")
        } catch (error) {
          if (!page.isConnected) return false
          state.aiCopying = ""
          syncAiAssist()
          const reason = String(error?.message || error || L("未知错误", "unknown error")).trim()
          setAiStatus(
            "warn",
            L(
              `提示词已复制，但无法打开工作区：${reason}。请手动切换到项目对话，按 Ctrl+V 粘贴并检查后自己发送。`,
              `The prompt was copied, but the workspace could not be opened: ${reason}. Switch to a project chat manually, press Ctrl+V to paste it, review it, and send it yourself.`,
            ),
          )
          return false
        }
        if (!page.isConnected) return false
        state.aiCopying = ""
        syncAiAssist()
        setAiStatus("success", L("提示词已复制。请到项目对话按 Ctrl+V 粘贴，检查后再由你手动发送。", "Prompt copied. Open a project chat, press Ctrl+V to paste it, review it, and send it yourself."))
        return true
      }
      state.aiCopying = ""
      syncAiAssist()
      if (fromDialog && aiDialog.open) aiDialog.close()
      setAiStatus("success", L("完整提示词已复制。请到项目对话按 Ctrl+V 粘贴，检查后再由你手动发送。", "Full prompt copied. Open a project chat, press Ctrl+V to paste it, review it, and send it yourself."))
      return true
    } catch (error) {
      if (!page.isConnected) return false
      state.aiCopying = ""
      syncAiAssist()
      const detail = String(error?.message || error || "").trim()
      const defaultDetail = L("复制接口未确认成功", "The copy handler did not confirm success")
      const keepDialog = fromDialog && aiDialog.open
      const base = keepDialog
        ? L("复制失败，提示词已保持原样并选中；请按 Ctrl+C 手动复制。", "Copy failed. The prompt is unchanged and selected; press Ctrl+C to copy it manually.")
        : L("复制失败，已打开完整提示词并选中文本；请按 Ctrl+C 手动复制。", "Copy failed. The full prompt is open with its text selected; press Ctrl+C to copy it manually.")
      const message = detail && detail !== defaultDetail ? `${base} ${detail}` : base
      setAiStatus("error", message)
      if (keepDialog) selectAiPromptText()
      else showAiPreview({ text, titles, selectAll: true, statusText: message, statusTone: "error" })
      return false
    }
  }

  async function fillPrompt({ fromDialog = false } = {}) {
    if (promptBusy()) return false
    const text = currentPromptText(fromDialog)
    state.aiFilling = "filling"
    setAiStatus("", "")
    syncAiAssist()
    try {
      const raw = await ctx.invoke("app.fill-prompt", { text })
      if (!page.isConnected) return false
      const result = normalizeFillResult(raw)
      state.aiFilling = ""
      syncAiAssist()
      if (result.ok) {
        if (fromDialog && aiDialog.open) aiDialog.close()
        setAiStatus("success", L("已填入工作区输入框。请检查内容后再手动发送。", "Filled into the workspace input. Review it, then send it yourself."))
        return true
      }
      const feedback = describeFillFailure(result.code, Boolean(ctx.zh))
      setAiStatus(feedback.tone, feedback.message)
      if (feedback.code === "no-model") aiUi.modelLink.classList.add("is-attention")
      return false
    } catch {
      if (!page.isConnected) return false
      state.aiFilling = ""
      syncAiAssist()
      const feedback = describeFillFailure("failed", Boolean(ctx.zh))
      setAiStatus(feedback.tone, feedback.message)
      return false
    }
  }

  const title = h("h2", { id: "tools-heading", tabindex: "-1", text: L("科研工具", "Research tools") })
  const lead = h("p", {
    class: "tools-lead",
    text: L(
      "先用 AI 提示词问清需求，或直接在下方按需勾选；检测只读，安装前都会说明影响并征得你的明确同意。",
      "Start with an AI prompt that asks what you need, or select needs manually below; inspection is read-only, and every install explains its impact and asks for your confirmation.",
    ),
  })
  const rescanButton = button(L("重新检测", "Rescan"), "tools-button tools-button-quiet", () => void load(), { "aria-label": L("重新检测所有本地工具依赖", "Rescan all local tool dependencies") })
  const statusLine = h("p", { class: "tools-status", role: "status", "aria-live": "polite" })
  const alertBox = h("div", { class: "tools-alert", role: "alert", hidden: true })
  const needsHost = h("div", { class: "tools-needs", role: "group", "aria-labelledby": "tools-needs-heading" })
  const envHost = h("div", { class: "tools-env-body" })
  const toolsHost = h("div", { class: "tools-list" })
  const advancedHost = h("div", { class: "tools-advanced-body" })
  const jobHost = h("section", { class: "tools-job", "aria-labelledby": "tools-job-heading", hidden: true })
  const dialog = h("dialog", { class: "tools-dialog", "aria-labelledby": "tools-dialog-title" })

  page.append(
    h(
      "header",
      { class: "tools-head" },
      h("div", { class: "tools-head-copy" }, title, lead),
      h("div", { class: "tools-head-actions" }, rescanButton),
    ),
    aiUi.section,
    statusLine,
    alertBox,
    h(
      "div",
      { class: "tools-top-grid" },
      h(
        "section",
        { class: "tools-panel", "aria-labelledby": "tools-needs-heading" },
        h("h3", { id: "tools-needs-heading", text: L("1. 选择科研需求", "1. Select research needs") }),
        h("p", { class: "tools-muted", text: L("可多选。勾选后上方 AI 提示词会自动带入，下方标出所需工具与缺失项。", "Choose any number. Selections update the AI prompt above and highlight required tools and gaps below.") }),
        needsHost,
      ),
      h(
        "section",
        { class: "tools-panel", "aria-labelledby": "tools-env-heading" },
        h("h3", { id: "tools-env-heading", text: L("2. 环境与路径", "2. Environment and paths") }),
        h("p", { class: "tools-muted", text: L("两种环境都只写入科研枢纽指定目录或项目 .venv。默认环境跨项目共享；项目 venv 默认不启用应用范围优先，高级中启用并重启后才会影响其他项目的新进程。", "Both write only to the SciNexus directory or project .venv. The default environment is shared across projects; project venv is not app-wide by default and affects new processes in other projects only after you enable it under Advanced and restart.") }),
        envHost,
      ),
    ),
    h(
      "section",
      { class: "tools-section", "aria-labelledby": "tools-catalog-heading" },
      h("h3", { id: "tools-catalog-heading", text: L("3. 工具、空间与安装步骤", "3. Tools, space, and installation steps") }),
      h("p", { class: "tools-muted", text: L("状态来自本机只读检测。每张工具卡列出作用、缺失影响、空间费用、可选路径和安装步骤，按需选择即可。手动工具不会自动运行安装器；安装在非默认位置时可在高级中添加 PATH。", "Status comes from read-only local inspection. Each card lists purpose, impact if missing, space and cost, path choices, and installation steps; choose only what you need. Manual tools never run installers automatically; add a custom PATH under Advanced if a tool is in a non-default location.") }),
      toolsHost,
    ),
    h(
      "details",
      { class: "tools-advanced" },
      h("summary", { text: L("高级：项目 venv 优先级与自定义工具 PATH", "Advanced: project-venv priority and custom tool PATH") }),
      advancedHost,
    ),
    jobHost,
    dialog,
    aiDialog,
  )
  root.replaceChildren(page)

  dialog.addEventListener("close", () => {
    state.planAttempt += 1
    state.planning = false
    state.plan = null
    renderTools()
  })

  function showAlert(message) {
    alertBox.textContent = message || ""
    alertBox.hidden = !message
  }

  function notify(message) {
    try {
      if (typeof ctx.notify === "function") ctx.notify(message)
    } catch {}
  }

  function updateStatus() {
    if (state.loading) {
      statusLine.textContent = L("正在检测本机工具与 Python/R 环境…", "Inspecting local tools and Python/R environments…")
      return
    }
    if (!state.data) {
      statusLine.textContent = L("尚未完成检测。", "Inspection has not completed.")
      return
    }
    const summary = state.data.detection.summary
    const problems = []
    if (summary.partial) problems.push(L(`${summary.partial} 项部分可用`, `${summary.partial} partial`))
    if (summary.missing) problems.push(L(`${summary.missing} 项未检测到`, `${summary.missing} missing`))
    if (summary.unknown) problems.push(L(`${summary.unknown} 项待复查`, `${summary.unknown} need review`))
    const suffix = problems.length ? ` · ${problems.join(L("、", ", "))}` : ""
    statusLine.textContent = L(
      `上次检测 ${formatTime(state.data.detection.scannedAt)} · 已就绪 ${summary.ok}/${summary.total}${suffix}`,
      `Last scanned ${formatTime(state.data.detection.scannedAt)} · ${summary.ok}/${summary.total} ready${suffix}`,
    )
  }

  function renderNeeds() {
    needsHost.replaceChildren()
    const needs = allNeeds()
    if (!needs.length) {
      needsHost.append(h("p", { class: "tools-empty", text: state.loading ? L("正在加载科研需求…", "Loading research needs…") : L("没有可显示的需求。", "No needs to show.") }))
      return
    }
    const selected = selectedNeeds()
    for (const need of needs) {
      const coverage = needCoverage(need)
      const checkbox = h("input", {
        type: "checkbox",
        checked: selected.has(need.id),
        disabled: settingsLocked(),
        onchange: async (event) => {
          const checked = Boolean(event.currentTarget.checked)
          const current = state.data?.settings?.needs || []
          const nextNeeds = checked ? [...new Set([...current, need.id])] : current.filter((id) => id !== need.id)
          await saveTools({ needs: nextNeeds })
        },
      })
      const statusText = coverage.okCount === coverage.total
        ? L(`已就绪 ${coverage.okCount}/${coverage.total}`, `${coverage.okCount}/${coverage.total} ready`)
        : L(`就绪 ${coverage.okCount}/${coverage.total}`, `${coverage.okCount}/${coverage.total} ready`)
      needsHost.append(
        h(
          "label",
          { class: `tools-need${selected.has(need.id) ? " is-selected" : ""}`, "data-need": need.id },
          checkbox,
          h(
            "span",
            { class: "tools-need-copy" },
            h("span", { class: "tools-need-title", text: pick(need.title) }),
            h("span", { class: "tools-need-desc", text: pick(need.description) }),
          ),
          h("span", { class: `tools-badge tone-${coverage.tone}`, text: statusText }),
        ),
      )
    }
  }

  function envStatusText(venv) {
    if (!venv?.exists) return L("未创建", "Not created")
    if (venv.ready) return L(`已就绪${venv.version ? ` · Python ${venv.version}` : ""}`, `Ready${venv.version ? ` · Python ${venv.version}` : ""}`)
    return L("目录存在但不完整", "Exists but incomplete")
  }

  function renderEnv() {
    envHost.replaceChildren()
    const data = state.data
    if (!data) {
      envHost.append(h("p", { class: "tools-empty", text: L("正在检测可用环境…", "Inspecting available environments…") }))
      return
    }
    const settings = data.settings
    const envs = data.detection.environments
    const locked = settingsLocked()
    const defaultPath = envs.defaultVenv.path
    const projectPath = envs.projectVenv?.path || (data.project ? `${data.project}/.venv` : L("打开项目后可用", "Available after opening a project"))
    const fieldset = h("fieldset", { class: "tools-choice-group" })
    fieldset.append(h("legend", { class: "tools-legend", text: L("Python 科研库安装到哪个环境", "Where Python research libraries are installed") }))
    fieldset.append(
      h(
        "label",
        { class: `tools-choice${settings.pythonEnv === "default" ? " is-selected" : ""}` },
        h("input", {
          type: "radio",
          name: "tools-python-env",
          value: "default",
          checked: settings.pythonEnv === "default",
          disabled: locked,
          onchange: (event) => {
            if (event.currentTarget.checked) void saveTools({ pythonEnv: "default" })
          },
        }),
        h(
          "span",
          { class: "tools-choice-copy" },
          h("span", { class: "tools-choice-title", text: L("默认科研环境（推荐）", "Default research environment (recommended)") }),
          h("span", { class: "tools-choice-desc", text: L("跨项目共享，安装后加入 sidecar PATH；下图路径只保存库与环境。", "Shared across projects and added to the sidecar PATH; the path below stores libraries and the environment.") }),
          code(defaultPath),
          h("span", { class: "tools-choice-meta", text: envStatusText(envs.defaultVenv) }),
        ),
      ),
    )
    fieldset.append(
      h(
        "label",
        { class: `tools-choice${settings.pythonEnv === "project" ? " is-selected" : ""}${!data.project ? " is-disabled" : ""}` },
        h("input", {
          type: "radio",
          name: "tools-python-env",
          value: "project",
          checked: settings.pythonEnv === "project",
          disabled: locked || !data.project,
          onchange: (event) => {
            if (event.currentTarget.checked) void saveTools({ pythonEnv: "project" })
          },
        }),
        h(
          "span",
          { class: "tools-choice-copy" },
          h("span", { class: "tools-choice-title", text: L("当前项目 venv（高级、按项目安装）", "Current project venv (advanced, per-project install)") }),
          h("span", { class: "tools-choice-desc", text: L("只把库装入当前项目 .venv；默认不启用应用范围优先，当前未打开项目时不可选。", "Installs packages only into the current project .venv; app-wide preference is off by default, and this option is unavailable when no project is open.") }),
          code(projectPath),
          h("span", { class: "tools-choice-meta", text: data.project ? envStatusText(envs.projectVenv) : L("未打开项目", "No project open") }),
        ),
      ),
    )
    envHost.append(fieldset)

    const torchSelect = h("select", { id: "tools-torch-variant", disabled: locked, "aria-describedby": "tools-torch-help" })
    for (const variant of data.catalog.torch) {
      const option = h("option", { value: variant.id, text: pick(variant.label) })
      option.selected = settings.torch === variant.id
      torchSelect.append(option)
    }
    torchSelect.addEventListener("change", () => void saveTools({ torch: torchSelect.value }))
    const selectedVariant = data.catalog.torch.find((variant) => variant.id === settings.torch) || data.catalog.torch[0]
    envHost.append(
      h(
        "div",
        { class: "tools-select-row" },
        h("label", { class: "tools-field-label", for: "tools-torch-variant", text: L("PyTorch 构建选择", "PyTorch build") }),
        torchSelect,
        h("p", { id: "tools-torch-help", class: "tools-muted tools-small", text: pick(selectedVariant?.description) }),
      ),
    )

    const target = targetForLibrary()
    const targetVenv = target === "project" ? envs.projectVenv : envs.defaultVenv
    const active = envs.active
    const activeText = active
      ? L(
          `${environmentLabel(active)}${active.version ? ` · Python ${active.version}` : ""}`,
          `${environmentLabel(active)}${active.version ? ` · Python ${active.version}` : ""}`,
        )
      : L("尚未检测到可用 Python 环境", "No usable Python environment detected yet")
    const python = envs.basePython
    const pythonText = python?.status === "ok"
      ? `Python ${python.version} · ${python.executable}`
      : python?.status === "partial"
        ? L("仅检测到低于 3.10 的 Python", "Only Python older than 3.10 was detected")
        : L("未检测到 Python 3.10+", "No Python 3.10+ detected")
    envHost.append(
      h(
        "dl",
        { class: "tools-env-facts" },
        h("div", {}, h("dt", { text: L("当前 sidecar 环境", "Active sidecar environment") }), h("dd", {}, h("span", { text: activeText }))),
        h("div", {}, h("dt", { text: L("基础 Python", "Base Python") }), h("dd", { text: pythonText })),
        h("div", {}, h("dt", { text: L("重启生效", "Restart required") }), h("dd", { text: L("venv 与自定义 PATH 的变更在重启科研枢纽后注入 sidecar；R 库通过 R_LIBS 提供。", "Changes to venvs and custom PATH are injected into the sidecar after restarting SciNexus; R libraries are supplied through R_LIBS.") })),
      ),
    )
    if (!targetVenv?.ready) {
      const createButton = button(
        target === "project" ? L("查看创建当前项目 venv 的计划", "Preview creating the current project venv") : L("查看创建默认环境的计划", "Preview creating the default environment"),
        "tools-button",
        () => void openInstallPlan({ task: "venv", target }),
        { disabled: locked || state.planning || jobRunning(), "data-plan-action": "venv" },
      )
      envHost.append(
        h(
          "div",
          { class: "tools-inline-action" },
          h("p", { class: "tools-muted tools-small", text: L("创建或修复环境前会先展示步骤、目标路径和空间估算，仍需勾选确认。", "Creating or repairing an environment first shows steps, target path, and space estimate; confirmation is still required.") }),
          createButton,
        ),
      )
    }
  }

  function renderPathOptions(tool) {
    const wrap = h("div", { class: "tools-path-list" })
    for (const option of tool.paths || []) {
      const heading = `${pick(option.label)}${option.size ? ` · ${pick(option.size)}` : ""}${option.fee ? ` · ${pick(option.fee)}` : ""}`
      const block = h("div", { class: "tools-path-option" }, h("h5", { text: heading }))
      if (option.location) block.append(h("p", { class: "tools-path-location" }, h("span", { text: L("位置：", "Location: ") }), code(pick(option.location))))
      if (option.steps) {
        const steps = pick(option.steps)
        if (Array.isArray(steps) && steps.length) {
          block.append(h("ol", { class: "tools-steps-list" }, ...steps.map((step) => h("li", { text: step }))))
        }
      }
      if (option.note) block.append(h("p", { class: "tools-muted tools-small", text: pick(option.note) }))
      wrap.append(block)
    }
    if (tool.id === "pytorch") {
      const variants = h("div", { class: "tools-path-list" })
      for (const variant of state.data.catalog.torch || []) {
        if (variant.id === "auto") continue
        variants.append(
          h(
            "div",
            { class: "tools-path-option" },
            h("h5", { text: `${pick(variant.label)} · ${pick(variant.sizeText)}` }),
            h("p", { class: "tools-muted tools-small", text: pick(variant.description) }),
          ),
        )
      }
      if (variants.childElementCount) wrap.append(h("div", { class: "tools-variant-list" }, h("h5", { text: L("构建选项", "Build options") }), variants))
    }
    return wrap
  }

  function primaryLink(tool) {
    const links = [...(tool.links || []), ...(tool.source?.url ? [{ label: { zh: `打开 ${tool.source.label}`, en: `Open ${tool.source.label}` }, url: tool.source.url }] : [])]
    const seen = new Set()
    return links.filter((link) => {
      if (!link?.url || seen.has(link.url)) return false
      seen.add(link.url)
      return true
    })
  }

  function openExternal(url) {
    void ctx.invoke("tools.openLink", { url }).catch((error) => showAlert(String(error?.message || error)))
  }

  function renderLinks(tool, container) {
    const links = primaryLink(tool)
    if (!links.length) return
    const row = h("div", { class: "tools-links" })
    for (const link of links) {
      row.append(
        button(
          pick(link.label),
          "tools-link-button",
          () => openExternal(link.url),
          { "aria-label": L(`在系统浏览器中${pick(link.label)}`, `${pick(link.label)} in the system browser`) },
        ),
      )
    }
    container.append(row)
  }

  function renderToolCard(tool) {
    const result = state.data.detection.tools?.[tool.id]
    const status = result?.status || "unknown"
    const lines = evidenceLines(tool, result).filter(Boolean)
    const locked = settingsLocked() || state.planning
    const selected = selectedNeeds().has(tool.id)
    const detailsOpen = state.openTools.has(tool.id)
    const article = h("article", {
      class: `tools-tool status-${statusTone(status)}`,
      "data-tool": tool.id,
      "aria-labelledby": `tools-name-${tool.id}`,
      tabindex: "-1",
    })
    article.append(
      h(
        "div",
        { class: "tools-tool-head" },
        h("h4", { id: `tools-name-${tool.id}`, text: pick(tool.name) }),
        h("div", { class: "tools-tool-badges" }, badge(status)),
      ),
    )
    article.append(h("p", { class: "tools-purpose", text: pick(tool.purpose) }))
    article.append(h("p", { class: "tools-impact" }, h("strong", { text: L("缺失影响：", "If missing: ") }), pick(tool.impact)))
    if (lines.length) article.append(h("p", { class: "tools-evidence", text: lines.join(" · ") }))
    article.append(
      h(
        "dl",
        { class: "tools-facts" },
        h("div", {}, h("dt", { text: L("空间与费用", "Space and cost") }), h("dd", { text: `${pick(tool.size)} · ${pick(tool.fee)}` })),
        h("div", {}, h("dt", { text: L("可选路径", "Path choices") }), h("dd", {}, h("span", { text: pathSummary(tool) }))),
      ),
    )
    const actionRow = h("div", { class: "tools-tool-actions" })
    if (tool.pathMode === "python-env" || tool.automation === "r-packages") {
      const need = needForAutomatedTool(tool)
      const label = status === "ok" ? L("预览安装或复查计划", "Preview install or recheck plan") : L("预览安装计划", "Preview installation plan")
      if (need) {
        actionRow.append(
          button(
            label,
            "tools-button tools-button-primary",
            () => void openInstallPlan({
              task: "need",
              needId: need.id,
              target: tool.automation === "r-packages" ? "default" : targetForLibrary(),
              torchVariant: tool.id === "pytorch" ? state.data.settings.torch : undefined,
            }),
            { disabled: locked, "data-plan-action": tool.id },
          ),
        )
      }
      actionRow.append(
        h("p", {
          class: "tools-action-hint",
          text: L("先预览，随后必须在确认框勾选同意才会运行 pip/Rscript。", "Preview first; pip/Rscript only runs after you tick approval in the confirmation dialog."),
        }),
      )
    } else {
      const links = primaryLink(tool)
      if (links.length) {
        actionRow.append(
          button(
            L("打开官方页面", "Open official page"),
            "tools-button",
            () => openExternal(links[0].url),
            { "aria-label": L(`打开 ${tool.name?.zh || tool.id} 的官方页面`, `Open the official page for ${tool.name?.en || tool.id}`) },
          ),
        )
      }
      if (tool.id === "python" && !state.data.detection.environments.defaultVenv?.ready) {
        actionRow.append(
          button(
            L("预览创建环境", "Preview environment creation"),
            "tools-button tools-button-quiet",
            () => void openInstallPlan({ task: "venv", target: targetForLibrary() }),
            { disabled: locked, "data-plan-action": "python-venv" },
          ),
        )
      }
      actionRow.append(
        h("p", {
          class: "tools-action-hint",
          text: tool.id === "pwsh"
            ? L(
                "可先从应用顶部菜单“科研枢纽 → PowerShell 7…”进入官方 WinGet 安装（需在原生确认框确认）；也可按下方微软官方步骤手动安装。本页不会直接运行安装器。",
                "You can start the official WinGet install from the app menu “SciNexus → PowerShell 7…” (confirm in the native dialog), or follow Microsoft's manual steps below. This page never runs an installer directly.",
              )
            : L("该工具按官方步骤手动安装，应用不会自动运行安装器。", "Install this tool manually using official steps; the app never runs its installer automatically."),
        }),
      )
    }
    article.append(actionRow)

    const details = h("details", { class: "tools-steps", open: detailsOpen })
    details.append(
      h("summary", { text: L("查看路径选项与安装步骤", "View path options and installation steps") }),
      h("div", { class: "tools-steps-body" },
        renderPathOptions(tool),
        tool.source?.url
          ? h("p", { class: "tools-source" }, h("span", { text: L("来源：", "Source: ") }), code(tool.source.label), " · ", code(tool.source.url))
          : null,
        (() => {
          const linkWrap = h("div")
          renderLinks(tool, linkWrap)
          return linkWrap.childElementCount ? linkWrap : null
        })(),
        h("p", { class: "tools-muted tools-small", text: L("以上为近似空间与官方来源说明；自动安装仍以确认框列出的计划与实际下载为准。", "Space figures are approximate and sources are official references; confirmed plans and real downloads govern automated installs.") }),
      ),
    )
    details.addEventListener("toggle", () => {
      if (details.open) state.openTools.add(tool.id)
      else state.openTools.delete(tool.id)
    })
    article.append(details)
    return article
  }

  function renderTools() {
    toolsHost.replaceChildren()
    const tools = state.data?.catalog?.tools || []
    if (!tools.length) {
      toolsHost.append(h("p", { class: "tools-empty", text: state.loading ? L("正在检测工具与依赖…", "Inspecting tools and dependencies…") : L("没有可显示的工具目录。", "No tool catalog available.") }))
      return
    }
    for (const tool of tools) toolsHost.append(renderToolCard(tool))
  }

  function renderAdvanced() {
    advancedHost.replaceChildren()
    const data = state.data
    if (!data) {
      advancedHost.append(h("p", { class: "tools-empty", text: L("检测完成后可配置。", "Available after inspection completes.") }))
      return
    }
    const envs = data.detection.environments
    const settings = data.settings
    const locked = settingsLocked()
    const project = data.project
    const projectVenv = envs.projectVenv
    const activeRecord = envs.activeProjectVenv
    const activeMatches = project && settings.activeProjectVenv && normalizePath(settings.activeProjectVenv) === normalizePath(project)
    const projectReady = Boolean(projectVenv?.ready)

    const projectBlock = h("div", { class: "tools-advanced-block" })
    projectBlock.append(h("h4", { text: L("项目 venv 的应用范围激活（默认关闭）", "App-wide project-venv activation (off by default)") }))
    projectBlock.append(
      h("p", {
        class: "tools-muted tools-small",
        text: L(
          "默认不启用。启用后，当前项目 .venv 会在整个应用范围内优先于默认科研环境，也会影响其他项目的新进程；只对重启后新启动的进程生效。一次只能激活一个项目。",
          "Off by default. When enabled, the current project .venv takes priority over the default research environment across the whole app and affects new processes in other projects too. It applies only to processes started after restart. Only one project can be active at a time.",
        ),
      }),
    )
    if (!project) {
      projectBlock.append(h("p", { class: "tools-muted", text: L("当前没有打开的项目；打开项目并创建 .venv 后可在此启用。", "No project is open; open a project and create its .venv before enabling it here.") }))
    } else {
      projectBlock.append(h("p", { class: "tools-small" }, h("span", { text: L("当前项目：", "Current project: ") }), code(project)))
      projectBlock.append(
        h(
          "label",
          { class: "tools-check-row" },
          h("input", {
            type: "checkbox",
            checked: Boolean(activeMatches),
            disabled: locked || (!projectReady && !activeMatches),
            onchange: (event) => void saveTools({ activeProjectVenv: event.currentTarget.checked ? project : "" }),
          }),
          h("span", { text: L("让整个应用优先使用当前项目 .venv（影响其他项目的新进程；重启后生效）", "Make the whole app prefer the current project .venv (affects new processes in other projects; after restart)") }),
        ),
      )
      projectBlock.append(
        h("p", {
          class: "tools-muted tools-small",
          text: projectReady
            ? L(`项目 venv 已就绪：${projectVenv.path}`, `Project venv is ready: ${projectVenv.path}`)
            : L("当前项目 .venv 尚未创建或不完整；先在环境区预览并创建后再启用。", "The current project .venv is missing or incomplete; preview and create it in the environment section first."),
        }),
      )
    }
    if (settings.activeProjectVenv && !activeMatches) {
      projectBlock.append(
        h(
          "div",
          { class: "tools-active-venv" },
          h("p", { class: "tools-small" }, h("span", { text: L("已激活的其它项目（应用范围，影响所有项目的新进程，重启后生效）：", "Active other project (app-wide, affects new processes in all projects, after restart): ") }), code(settings.activeProjectVenv), ` · ${activeRecord?.ready ? L("可用", "Ready") : L("当前不可用", "Unavailable")}`),
          button(L("停用", "Disable"), "tools-button tools-button-quiet", () => void saveTools({ activeProjectVenv: "" }), { disabled: locked }),
        ),
      )
    }
    advancedHost.append(projectBlock)

    const pathBlock = h("div", { class: "tools-advanced-block" })
    pathBlock.append(h("h4", { text: L("自定义工具 PATH", "Custom tool PATH") }))
    pathBlock.append(
      h("p", {
        class: "tools-muted tools-small",
        text: L(
          "用于 Poppler、LaTeX、Zotero 等安装在非默认位置的 bin 目录。应用仅在检测时查询这些目录，并在重启后把存在的目录加入 sidecar PATH；不会从这些目录运行安装脚本。",
          "Use for bin folders of Poppler, LaTeX, Zotero, and other tools installed in non-default locations. The app only checks these folders during inspection and prepends existing ones to the sidecar PATH after restart; it does not run installers from them.",
        ),
      }),
    )
    const customPaths = settings.customPaths || []
    if (!customPaths.length) {
      pathBlock.append(h("p", { class: "tools-muted", text: L("尚未添加自定义目录。", "No custom directories added.") }))
    } else {
      const statusMap = new Map((envs.customPaths || []).map((entry) => [entry.path, entry.exists]))
      const list = h("ul", { class: "tools-custom-list" })
      for (const entry of customPaths) {
        const exists = statusMap.get(entry)
        const row = h(
          "li",
          { class: "tools-custom-row" },
          h("div", { class: "tools-custom-copy" }, code(entry), h("span", { class: "tools-muted tools-small", text: exists === false ? L("目录不存在（不会进入 PATH）", "Folder missing (not added to PATH)") : L("目录存在，将加入 sidecar PATH", "Folder exists and will be added to sidecar PATH") })),
          button(L("移除", "Remove"), "tools-button tools-button-quiet", () => void saveTools({ customPaths: customPaths.filter((item) => item !== entry) }, { rescan: true }), {
            disabled: locked,
            "aria-label": L(`从工具 PATH 列表移除 ${entry}（不删除文件夹）`, `Remove ${entry} from the tool PATH list (folder is not deleted)`),
          }),
        )
        list.append(row)
      }
      pathBlock.append(list)
    }
    pathBlock.append(
      button(
        L("添加工具目录…", "Add tool folder…"),
        "tools-button",
        () => void addCustomPath(),
        { disabled: locked },
      ),
    )
    advancedHost.append(pathBlock)
    advancedHost.append(
      h("p", {
        class: "tools-muted tools-small",
        text: L("右侧任务目录与路径属于本机配置；设置变更通过科研枢纽现有配置保存。", "These paths are local configuration; changes are saved through SciNexus's existing settings store."),
      }),
    )
  }

  function jobStepText(job) {
    if (job.status === "running") {
      const active = job.steps[job.currentStep]
      return active ? L(`正在执行：${pick(active.title)}`, `Running: ${pick(active.title)}`) : L("准备运行安装步骤…", "Preparing installation steps…")
    }
    if (job.status === "succeeded") return L("安装完成，已自动复查。", "Installation completed and was rechecked automatically.")
    if (job.status === "cancelled") return L("任务已取消，已停止后续步骤。", "The job was cancelled; remaining steps were stopped.")
    return L("任务失败，请查看错误与日志。", "The job failed; review the error and logs.")
  }

  function formatError(error) {
    if (!error) return ""
    if (error.code === "STEP_FAILED") {
      return L(`步骤失败：${pick(error.stepTitle)} · 退出码 ${error.exitCode ?? "未知"} · ${error.message || ""}`, `Step failed: ${pick(error.stepTitle)} · exit code ${error.exitCode ?? "unknown"} · ${error.message || ""}`)
    }
    return error.message || pick(error.message) || L("未知错误", "Unknown error")
  }

  function renderRecheck(job) {
    if (!job?.recheck) return null
    const wrap = h("div", { class: "tools-recheck" })
    if (!job.recheck.ok) {
      wrap.append(h("p", { class: "tools-error-text", text: L(`自动复查失败：${job.recheck.error || "未知错误"}`, `Automatic recheck failed: ${job.recheck.error || "unknown error"}`) }))
      return wrap
    }
    wrap.append(h("h4", { text: L("自动复查结果", "Automatic recheck") }))
    const entries = Object.entries(job.recheck.tools || {})
    if (!entries.length) {
      wrap.append(h("p", { class: "tools-muted tools-small", text: L("任务已结束；请点击“重新检测”刷新整页状态。", "The job has ended; choose Rescan to refresh the full page.") }))
      return wrap
    }
    const list = h("ul", { class: "tools-recheck-list" })
    for (const [toolId, result] of entries) {
      const tool = state.data?.catalog?.tools?.find((item) => item.id === toolId)
      const missing = result.missing?.length ? ` · ${L("缺少", "missing")} ${result.missing.join(L("、", ", "))}` : ""
      list.append(
        h(
          "li",
          {},
          h("span", { text: tool ? pick(tool.name) : toolId }),
          badge(result.status),
          h("span", { class: "tools-muted tools-small", text: `${result.version || ""}${missing}`.trim() }),
        ),
      )
    }
    wrap.append(list)
    return wrap
  }

  function renderJobPanel() {
    const job = state.job
    if (!job) {
      jobHost.hidden = true
      jobHost.replaceChildren()
      return
    }
    jobHost.hidden = false
    jobHost.replaceChildren()
    const header = h(
      "div",
      { class: "tools-job-head" },
      h("div", {}, h("h3", { id: "tools-job-heading", tabindex: "-1", text: L("安装任务", "Installation job") }), h("p", { class: "tools-job-title", text: pick(job.title) })),
      h("div", { class: "tools-tool-badges" }, badge(job.cancelling ? "cancelled" : job.status, job.cancelling ? L("正在取消", "Cancelling") : undefined)),
    )
    jobHost.append(header)
    jobHost.append(h("p", { class: "tools-job-line", text: jobStepText(job) }))
    jobHost.append(h("p", { class: "tools-muted tools-small" }, h("span", { text: L("目标路径：", "Destination: ") }), code(job.destination || "")))
    const steps = h("ol", { class: "tools-job-steps" })
    for (const step of job.steps || []) {
      const item = h("li", { class: `tools-job-step is-${step.status}` })
      item.append(
        h(
          "div",
          { class: "tools-job-step-head" },
          h("span", { class: "tools-job-step-title", text: pick(step.title) }),
          badge(step.status, step.status === "cancelled" && job.cancelling ? L("正在取消", "Cancelling") : undefined),
        ),
      )
      if (step.command) item.append(code(step.command, "tools-code tools-command"))
      const meta = []
      if (step.exitCode !== null && step.exitCode !== undefined) meta.push(L(`退出码 ${step.exitCode}`, `exit ${step.exitCode}`))
      if (step.durationMs !== null && step.durationMs !== undefined) meta.push(formatDuration(step.durationMs))
      if (meta.length) item.append(h("p", { class: "tools-muted tools-small", text: meta.join(" · ") }))
      steps.append(item)
    }
    jobHost.append(steps)
    if (job.error) jobHost.append(h("p", { class: "tools-error-text", role: "alert", text: formatError(job.error) }))
    const recheck = renderRecheck(job)
    if (recheck) jobHost.append(recheck)
    if (job.logs?.length) {
      const log = h("pre", { class: "tools-log", tabindex: "0", "aria-label": L("安装任务日志", "Installation job log"), text: job.logs.slice(-120).join("\n") })
      jobHost.append(h("details", { class: "tools-log-details", open: job.status === "failed" }, h("summary", { text: L(`运行日志（${job.logs.length} 行）`, `Run log (${job.logs.length} lines)`) }), log))
    }
    const actions = h("div", { class: "tools-job-actions" })
    if (job.status === "running") {
      actions.append(
        button(
          L("取消安装任务", "Cancel installation"),
          "tools-button tools-button-danger",
          () => void cancelRunningJob(),
          { disabled: job.cancelling },
        ),
      )
      actions.append(h("p", { class: "tools-muted tools-small", text: L("取消会终止当前 pip/Rscript 进程并跳过后续步骤；已完成步骤不会自动撤销。", "Cancelling terminates the current pip/Rscript process and skips remaining steps; completed steps are not reverted automatically.") }))
    } else {
      actions.append(button(L("重新检测", "Rescan"), "tools-button", () => void load(), { disabled: state.loading }))
      actions.append(
        button(L("收起任务", "Dismiss job"), "tools-button tools-button-quiet", () => {
          state.ignoredJobId = job.id
          state.job = null
          renderJobPanel()
        }),
      )
    }
    jobHost.append(actions)
  }

  function renderAll() {
    syncAiAssist()
    renderNeeds()
    renderEnv()
    renderTools()
    renderAdvanced()
    renderJobPanel()
    updateStatus()
    rescanButton.disabled = state.loading
  }

  async function saveTools(patch, { rescan = false } = {}) {
    if (!state.data || state.saving) return false
    const next = { ...state.data.settings, ...patch }
    state.saving = true
    showAlert("")
    renderAll()
    try {
      const result = await ctx.invoke("tools.save", { tools: next })
      if (!page.isConnected) return false
      state.data.settings = result.settings
      state.saving = false
      if (rescan) await load({ quiet: true })
      else renderAll()
      return true
    } catch (error) {
      if (!page.isConnected) return false
      state.saving = false
      showAlert(L(`保存工具设置失败：${error?.message || error}`, `Could not save tool settings: ${error?.message || error}`))
      renderAll()
      return false
    }
  }

  async function addCustomPath() {
    if (settingsLocked()) return
    try {
      const picked = await ctx.invoke("app.folder")
      if (!page.isConnected) return
      if (typeof picked !== "string" || !picked.trim()) return
      const current = state.data.settings.customPaths || []
      if (current.some((entry) => normalizePath(entry) === normalizePath(picked))) {
        notify(L("该目录已在自定义 PATH 中。", "That folder is already in the custom PATH."))
        return
      }
      await saveTools({ customPaths: [...current, picked] }, { rescan: true })
    } catch (error) {
      showAlert(L(`选择目录失败：${error?.message || error}`, `Could not select a folder: ${error?.message || error}`))
    }
  }

  function buildDialog(titleText, body, footer) {
    const titleId = "tools-dialog-title"
    const wrapper = h("div", { class: "tools-dialog-shell" })
    wrapper.append(
      h(
        "div",
        { class: "tools-dialog-head" },
        h("h2", { id: titleId, tabindex: "-1", text: titleText }),
        button(L("关闭", "Close"), "tools-button tools-button-quiet", () => dialog.close(), { "aria-label": L("关闭对话框", "Close dialog") }),
      ),
    )
    wrapper.append(h("div", { class: "tools-dialog-body" }, ...(Array.isArray(body) ? body : [body])))
    if (footer) wrapper.append(h("div", { class: "tools-dialog-footer" }, ...(Array.isArray(footer) ? footer : [footer])))
    dialog.replaceChildren(wrapper)
  }

  function openDialog() {
    if (!dialog.open) {
      try {
        dialog.showModal()
      } catch {
        dialog.setAttribute("open", "")
      }
    }
    const heading = dialog.querySelector("#tools-dialog-title")
    if (heading) heading.focus()
  }

  function showLoadingDialog() {
    state.plan = null
    buildDialog(L("正在检查目标环境与步骤", "Preparing target checks and steps"), [
      h("p", { class: "tools-muted", text: L("正在生成只读安装计划：核对 Python/R、目标路径、缺失包与空间。确认前不会运行任何安装命令。", "Preparing a read-only installation plan: checking Python/R, target paths, missing packages, and free space. No installation command runs before confirmation.") }),
    ])
    openDialog()
  }

  function showErrorDialog(message) {
    const retry = button(L("关闭", "Close"), "tools-button tools-button-primary", () => dialog.close())
    buildDialog(
      L("无法完成请求", "Request could not be completed"),
      [h("p", { class: "tools-error-text", role: "alert", text: message || L("未知错误", "Unknown error") })],
      [retry],
    )
    openDialog()
  }

  function planSteps(plan) {
    return h(
      "ol",
      { class: "tools-plan-steps" },
      ...(plan.steps || []).map((step) =>
        h(
          "li",
          { class: "tools-plan-step" },
          h("h4", { text: pick(step.title) }),
          h("p", { class: "tools-muted", text: pick(step.detail) }),
          step.command ? code(step.command, "tools-code tools-command") : null,
        ),
      ),
    )
  }

  function renderPlanDialog(plan) {
    const body = []
    body.push(h("div", { class: "tools-plan-meta" }, badge(plan.status), h("span", { class: "tools-muted tools-small", text: L(`计划生成于 ${formatTime(plan.createdAt)}，过期时间 ${formatTime(plan.expiresAt)}`, `Prepared ${formatTime(plan.createdAt)}, expires ${formatTime(plan.expiresAt)}`) })))
    body.push(h("p", { class: "tools-plan-summary", text: pick(plan.summary) }))
    if (plan.task === "r-packages") {
      body.push(h("p", { class: "tools-small" }, h("span", { text: L("安装目标：", "Destination: ") }), code(plan.destination)))
    } else {
      body.push(h("p", { class: "tools-small" }, h("span", { text: L("安装目标：", "Destination: ") }), code(plan.destination)))
    }
    if (plan.blocker) {
      body.push(
        h(
          "div",
          { class: "tools-blocker", role: "note" },
          h("h3", { text: pick(plan.blocker.title) }),
          h("p", { text: pick(plan.blocker.detail) }),
        ),
      )
    }
    if (plan.packages?.length) {
      body.push(h("p", { class: "tools-small" }, h("span", { text: L("将安装的包：", "Packages to install: ") }), code(plan.packages.join(", "))))
    }
    if (plan.downloadsFrom?.length) {
      body.push(
        h(
          "div",
          { class: "tools-source-block" },
          h("h4", { text: L("官方下载来源", "Official download sources") }),
          h("ul", { class: "tools-source-list" }, ...plan.downloadsFrom.map((item) => h("li", {}, h("span", { text: pick(item.label) || item.label }), " · ", code(item.url)))),
        ),
      )
    }
    if (plan.steps?.length) {
      body.push(h("div", { class: "tools-plan-step-block" }, h("h4", { text: L("将执行的步骤", "Steps to execute") }), planSteps(plan)))
    }
    if (plan.space) {
      const space = plan.space
      const freeText = space.freeText || (space.freeBytes == null ? L("未知", "unknown") : `${space.freeBytes} B`)
      const sufficiency = space.sufficient === null || space.sufficient === undefined
        ? L("无法确认可用空间，请自行核对磁盘余量。", "Free space could not be confirmed; check available disk space manually.")
        : space.sufficient
          ? L("可用空间高于估算需求。", "Free space exceeds the estimate.")
          : L("可用空间低于估算需求，安装可能因磁盘不足失败；建议先释放空间。", "Free space is below the estimate and installation may fail; free space first.")
      body.push(
        h(
          "div",
          { class: "tools-space-box" },
          h("h4", { text: L("空间与费用", "Space and cost") }),
          h("p", { text: L(`预计占用 ${space.estimatedText}；目标磁盘可用约 ${freeText}。`, `Estimated use ${space.estimatedText}; free on target drive about ${freeText}.`) }),
          h("p", { class: space.sufficient === false ? "tools-error-text" : "tools-muted tools-small", text: sufficiency }),
          h("p", { class: "tools-muted tools-small", text: `${pick(space.fee)} · ${pick(space.note)}` }),
        ),
      )
    }
    if (plan.warnings?.length) {
      body.push(
        h(
          "div",
          { class: "tools-warning-box" },
          h("h4", { text: L("执行前须知", "Before you run") }),
          h("ul", { class: "tools-warning-list" }, ...plan.warnings.map((warning) => h("li", { text: pick(warning) }))),
        ),
      )
    }
    if (plan.status === "ready") {
      body.push(
        h(
          "p",
          { class: "tools-consent-note", text: L("确认前不会执行任何安装命令。只有勾选下方复选框并点击“确认并安装”后，应用才会启动这些步骤；运行中可在任务区取消。", "No installation command runs before confirmation. Steps start only after you tick the checkbox below and choose Confirm and install; you can cancel while it runs.") },
        ),
      )
      body.push(h("div", { class: "tools-dialog-alert tools-error-text", role: "alert", hidden: true }))
      const checkbox = h("input", { type: "checkbox", id: "tools-plan-consent" })
      const confirmButton = button(L("确认并安装", "Confirm and install"), "tools-button tools-button-primary", () => void confirmPlan(plan, checkbox, confirmButton, dialogAlert), { disabled: true })
      const cancelButton = button(L("取消", "Cancel"), "tools-button", () => dialog.close())
      checkbox.addEventListener("change", () => {
        confirmButton.disabled = !checkbox.checked
      })
      body.push(
        h(
          "label",
          { class: "tools-consent", for: "tools-plan-consent" },
          checkbox,
          h("span", { text: L("我已核对目标路径、官方来源、空间与步骤，明确确认在这台电脑上运行上述安装操作。", "I reviewed the destination, official sources, space, and steps, and explicitly confirm running these installation steps on this computer.") }),
        ),
      )
      buildDialog(pick(plan.title), body, [cancelButton, confirmButton])
    } else if (plan.status === "noop") {
      buildDialog(pick(plan.title), body, [button(L("关闭", "Close"), "tools-button tools-button-primary", () => dialog.close())])
    } else {
      const footer = []
      if (plan.blocker?.manualToolId) {
        footer.push(
          button(L("查看对应工具卡", "View the tool card"), "tools-button", () => {
            const toolId = plan.blocker.manualToolId
            dialog.close()
            focusTool(toolId)
          }),
        )
      }
      footer.push(button(L("关闭", "Close"), "tools-button tools-button-primary", () => dialog.close()))
      buildDialog(pick(plan.title), body, footer)
    }
    dialog.showModal?.() ?? null
  }

  function focusTool(toolId) {
    state.openTools.add(toolId)
    renderTools()
    requestAnimationFrame(() => {
      const card = toolsHost.querySelector(`[data-tool="${toolId}"]`)
      if (!card) return
      card.scrollIntoView({ block: "center" })
      card.focus({ preventScroll: true })
    })
  }

  async function openInstallPlan(payload) {
    if (!state.data || state.planning || jobRunning()) return
    const attempt = ++state.planAttempt
    state.planning = true
    state.plan = null
    renderAll()
    showLoadingDialog()
    openDialog()
    try {
      const result = await ctx.invoke("tools.plan", payload)
      if (attempt !== state.planAttempt || !page.isConnected) return
      state.planning = false
      state.plan = result.plan
      renderTools()
      renderEnv()
      renderDialogPlan(result.plan)
    } catch (error) {
      if (attempt !== state.planAttempt || !page.isConnected) return
      state.planning = false
      renderTools()
      renderEnv()
      showErrorDialog(String(error?.message || error))
    }
  }

  function renderDialogPlan(plan) {
    const body = []
    const dialogAlert = h("div", { class: "tools-dialog-alert tools-error-text", role: "alert", hidden: true })
    const titleText = pick(plan.title)
    const dialogWrap = h("div", { class: "tools-dialog-shell" })
    dialogWrap.append(
      h(
        "div",
        { class: "tools-dialog-head" },
        h("h2", { id: "tools-dialog-title", tabindex: "-1", text: titleText }),
        button(L("关闭", "Close"), "tools-button tools-button-quiet", () => dialog.close(), { "aria-label": L("关闭对话框", "Close dialog") }),
      ),
    )
    const bodyNode = h("div", { class: "tools-dialog-body" })
    bodyNode.append(
      h("div", { class: "tools-plan-meta" }, badge(plan.status), h("span", { class: "tools-muted tools-small", text: L(`计划生成于 ${formatTime(plan.createdAt)}`, `Prepared ${formatTime(plan.createdAt)}`) })),
      h("p", { class: "tools-plan-summary", text: pick(plan.summary) }),
      h("p", { class: "tools-small" }, h("span", { text: L("安装目标：", "Destination: ") }), code(plan.destination)),
    )
    if (plan.blocker) {
      bodyNode.append(
        h(
          "div",
          { class: "tools-blocker" },
          h("h4", { text: pick(plan.blocker.title) }),
          h("p", { text: pick(plan.blocker.detail) }),
        ),
      )
    }
    if (plan.packages?.length) bodyNode.append(h("p", { class: "tools-small" }, h("span", { text: L("将安装的包：", "Packages to install: ") }), code(plan.packages.join(", "))))
    if (plan.downloadsFrom?.length) {
      bodyNode.append(
        h(
          "div",
          { class: "tools-source-block" },
          h("h4", { text: L("官方下载来源", "Official download sources") }),
          h("ul", { class: "tools-source-list" }, ...plan.downloadsFrom.map((item) => h("li", {}, h("span", { text: pick(item.label) || item.label }), " · ", code(item.url)))),
        ),
      )
    }
    if (plan.steps?.length) {
      bodyNode.append(
        h(
          "div",
          { class: "tools-plan-step-block" },
          h("h4", { text: L("将执行的步骤", "Steps to execute") }),
          h(
            "ol",
            { class: "tools-plan-steps" },
            ...plan.steps.map((step) =>
              h(
                "li",
                { class: "tools-plan-step" },
                h("h5", { text: pick(step.title) }),
                h("p", { class: "tools-muted", text: pick(step.detail) }),
                step.command ? code(step.command, "tools-code tools-command") : null,
              ),
            ),
          ),
        ),
      )
    }
    if (plan.space) {
      const space = plan.space
      const freeText = space.freeText || L("未知", "unknown")
      const sufficiency = space.sufficient === null || space.sufficient === undefined
        ? L("无法确认可用空间，请自行核对磁盘余量。", "Free space could not be confirmed; check available disk space manually.")
        : space.sufficient
          ? L("可用空间高于估算需求。", "Free space exceeds the estimate.")
          : L("可用空间低于估算需求，安装可能因磁盘不足失败。", "Free space is below the estimate; installation may fail due to insufficient disk space.")
      bodyNode.append(
        h(
          "div",
          { class: "tools-space-box" },
          h("h4", { text: L("空间与费用", "Space and cost") }),
          h("p", { text: L(`预计占用 ${space.estimatedText}；目标磁盘可用约 ${freeText}。`, `Estimated use ${space.estimatedText}; free on target drive about ${freeText}.`) }),
          h("p", { class: space.sufficient === false ? "tools-error-text" : "tools-muted tools-small", text: sufficiency }),
          h("p", { class: "tools-muted tools-small", text: `${pick(space.fee)} · ${pick(space.note)}` }),
        ),
      )
    }
    if (plan.warnings?.length) {
      bodyNode.append(
        h(
          "div",
          { class: "tools-warning-box" },
          h("h4", { text: L("执行前须知", "Before you run") }),
          h("ul", { class: "tools-warning-list" }, ...plan.warnings.map((warning) => h("li", { text: pick(warning) }))),
        ),
      )
    }
    if (plan.status === "ready") {
      bodyNode.append(
        h("p", { class: "tools-consent-note", text: L("确认前不会执行任何安装命令。只有勾选下方复选框并点击“确认并安装”后，应用才会启动这些步骤；运行中可在任务区取消。", "No installation command runs before confirmation. Steps start only after you tick the checkbox below and choose Confirm and install; you can cancel while it runs.") }),
        dialogAlert,
      )
    }
    dialogWrap.append(bodyNode)
    const footer = h("div", { class: "tools-dialog-footer" })
    if (plan.status === "ready") {
      const consent = h("input", { type: "checkbox", id: "tools-plan-consent" })
      const confirmButton = button(L("确认并安装", "Confirm and install"), "tools-button tools-button-primary", () => {
        void confirmPlan(plan, consent, confirmButton, dialogAlert)
      }, { disabled: true })
      const cancelButton = button(L("取消", "Cancel"), "tools-button", () => dialog.close())
      consent.addEventListener("change", () => {
        confirmButton.disabled = !consent.checked
      })
      bodyNode.append(
        h(
          "label",
          { class: "tools-consent", for: "tools-plan-consent" },
          consent,
          h("span", { text: L("我已核对目标路径、官方来源、空间与步骤，明确确认在这台电脑上运行上述安装操作。", "I reviewed the destination, official sources, space, and steps, and explicitly confirm running these installation steps on this computer.") }),
        ),
      )
      footer.append(cancelButton, confirmButton)
    } else if (plan.blocker?.manualToolId) {
      const toolId = plan.blocker.manualToolId
      footer.append(
        button(L("查看对应工具卡", "View the tool card"), "tools-button", () => {
          dialog.close()
          focusTool(toolId)
        }),
        button(L("关闭", "Close"), "tools-button tools-button-primary", () => dialog.close()),
      )
    } else {
      footer.append(button(L("关闭", "Close"), "tools-button tools-button-primary", () => dialog.close()))
    }
    dialogWrap.append(footer)
    dialog.replaceChildren(dialogWrap)
    openDialog()
  }

  async function confirmPlan(plan, checkbox, confirmButton, dialogAlert) {
    if (!checkbox.checked || confirmButton.disabled) return
    confirmButton.disabled = true
    checkbox.disabled = true
    if (dialogAlert) dialogAlert.hidden = true
    try {
      const result = await ctx.invoke("tools.install", { planId: plan.id, confirmed: true })
      if (!page.isConnected) return
      dialog.close()
      state.job = result.job
      state.plan = null
      renderAll()
      focusJob()
      schedulePoll(result.job.id)
    } catch (error) {
      if (!page.isConnected) return
      checkbox.disabled = false
      confirmButton.disabled = !checkbox.checked
      if (dialogAlert) {
        dialogAlert.hidden = false
        dialogAlert.textContent = String(error?.message || error)
      } else {
        showAlert(String(error?.message || error))
      }
    }
  }

  function focusJob() {
    requestAnimationFrame(() => {
      const heading = jobHost.querySelector("#tools-job-heading")
      if (!heading) return
      jobHost.scrollIntoView({ block: "start" })
      heading.focus({ preventScroll: true })
    })
  }

  async function cancelRunningJob() {
    if (!state.job || state.job.status !== "running") return
    try {
      const result = await ctx.invoke("tools.cancel", { jobId: state.job.id })
      if (!page.isConnected) return
      state.job = result.job
      renderJobPanel()
    } catch (error) {
      showAlert(L(`取消任务失败：${error?.message || error}`, `Could not cancel the job: ${error?.message || error}`))
    }
  }

  function schedulePoll(jobId) {
    clearTimeout(state.pollTimer)
    const tick = async () => {
      if (!page.isConnected || !jobId) return
      try {
        const result = await ctx.invoke("tools.job", { jobId })
        if (!page.isConnected) return
        if (!result?.job) return
        state.job = result.job
        renderJobPanel()
        if (result.job.status === "running") {
          state.pollTimer = setTimeout(tick, 900)
          return
        }
        state.pollTimer = null
        if (result.job.status === "succeeded") {
          notify(L("安装完成，已自动复查。", "Installation completed and rechecked."))
        } else if (result.job.status === "cancelled") {
          notify(L("安装任务已取消。", "Installation job cancelled."))
        } else {
          notify(L("安装失败，请查看任务错误与日志。", "Installation failed; review the job error and log."))
        }
        await load({ quiet: true })
        renderJobPanel()
      } catch (error) {
        state.pollTimer = null
        showAlert(L(`读取安装任务失败：${error?.message || error}`, `Could not read the installation job: ${error?.message || error}`))
        renderJobPanel()
      }
    }
    state.pollTimer = setTimeout(tick, 700)
  }

  async function load({ quiet = false } = {}) {
    if (state.loading && !quiet) return
    state.loading = true
    rescanButton.disabled = true
    if (!quiet) showAlert("")
    renderAll()
    try {
      const data = await ctx.invoke("tools.overview")
      if (!page.isConnected) return
      state.data = data
      const jobs = data.jobs || {}
      if (jobs.activeJob) {
        state.job = jobs.activeJob
      } else if (jobs.lastJob && jobs.lastJob.id !== state.ignoredJobId) {
        state.job = jobs.lastJob
      } else if (!state.job || state.job.status !== "running") {
        state.job = null
      }
      state.loading = false
      renderAll()
      if (state.job?.status === "running") schedulePoll(state.job.id)
    } catch (error) {
      if (!page.isConnected) return
      state.loading = false
      showAlert(L(`环境检测失败：${error?.message || error}`, `Environment inspection failed: ${error?.message || error}`))
      renderAll()
    }
  }

  renderAll()
  await load()
}
