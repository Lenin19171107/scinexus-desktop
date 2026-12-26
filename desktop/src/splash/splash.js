// Modified by OpenScience Enhanced contributors: 补充本版修改说明头注释，保留启动状态与配色参数逻辑。
// Modified by SciNexus contributors: 更新双语品牌文案，补充枢纽连线的节点名称。
;(() => {
  const params = new URLSearchParams(location.search)
  const hex = (value) => (/^#[0-9a-f]{6}$/i.test(value ?? "") ? value : undefined)
  const root = document.documentElement
  root.dataset.colorScheme = params.get("scheme") === "light" ? "light" : "dark"
  const background = hex(params.get("background"))
  const foreground = hex(params.get("foreground"))
  if (background) root.style.setProperty("--background-base", background)
  if (foreground) root.style.setProperty("--text-strong", foreground)

  const strings = {
    zh: {
      title: "SciNexus · 科研枢纽",
      brandAria: "SciNexus · 科研枢纽",
      nodeModels: "模型",
      nodeTools: "工具",
      nodeResearch: "研究",
      statusStart: "正在启动本地工作区",
      statusInstall: "正在安装到“应用程序”",
      failureTitle: "无法启动 SciNexus",
      failureLead: "请重新启动应用再试一次。如果工作区仍无法打开，请展开下方技术详情。",
      restart: "重新启动",
      quit: "退出",
      details: "技术详情",
      errorAria: "启动错误",
      copy: "复制详情",
      copied: "详情已复制。",
      unreadable: "无法读取启动错误详情。",
      manualCopy: "请选择上方详情并手动复制。",
      restarting: "正在重新启动…",
      quitting: "正在退出…",
      closeFailed: "没能关闭应用，请重试。",
    },
    en: {
      title: "SciNexus",
      brandAria: "SciNexus",
      nodeModels: "Models",
      nodeTools: "Tools",
      nodeResearch: "Research",
      statusStart: "Starting your local workspace",
      statusInstall: "Installing in Applications",
      failureTitle: "SciNexus couldn’t start",
      failureLead:
        "Restart the app to try again. If the workspace still won’t open, check the technical details below.",
      restart: "Restart",
      quit: "Quit",
      details: "Technical details",
      errorAria: "Startup error",
      copy: "Copy details",
      copied: "Details copied.",
      unreadable: "The app couldn’t read the startup error.",
      manualCopy: "Select the details above and copy them manually.",
      restarting: "Restarting…",
      quitting: "Quitting…",
      closeFailed: "The app couldn’t close. Try again.",
    },
  }
  const lang = params.get("lang") === "en" ? "en" : "zh"
  const text = strings[lang]
  root.lang = lang === "zh" ? "zh-CN" : "en"
  root.dataset.lang = lang
  document.title = text.title
  for (const node of document.querySelectorAll("[data-i18n]")) {
    node.textContent = text[node.dataset.i18n] ?? ""
  }
  for (const node of document.querySelectorAll("[data-i18n-aria]")) {
    node.setAttribute("aria-label", text[node.dataset.i18nAria] ?? "")
  }

  const launch = document.getElementById("launch")
  const state = params.get("state")
  if (state !== "failure") {
    if (state === "install") {
      launch.querySelector(".status").textContent = text.statusInstall
    }
    return
  }

  launch.hidden = true
  const recovery = document.getElementById("recovery")
  recovery.hidden = false
  const notice = document.getElementById("notice")
  const restart = document.getElementById("restart")
  const quit = document.getElementById("quit")
  const copyButton = document.getElementById("copy")
  const details = recovery.querySelector("pre")
  const actions = window.startupRecovery
  restart.focus()
  copyButton.disabled = true
  actions.details().then(
    (message) => {
      details.textContent = message
      copyButton.disabled = false
    },
    () => {
      details.textContent = text.unreadable
    },
  )
  copyButton.onclick = async () => {
    notice.textContent = ""
    await actions.copy().then(
      () => (notice.textContent = text.copied),
      () => (notice.textContent = text.manualCopy),
    )
  }
  for (const button of [restart, quit]) {
    button.onclick = async () => {
      restart.disabled = quit.disabled = true
      notice.textContent = button === restart ? text.restarting : text.quitting
      await actions[button.id]().catch(() => undefined)
      // A successful shutdown ends this renderer before the call returns.
      restart.disabled = quit.disabled = false
      notice.textContent = text.closeFailed
    }
  }
})()
