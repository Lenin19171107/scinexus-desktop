import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { home, injectVoiceInput, log } from "./zh-override.mjs"
import { configDir, isZh, profile, stateDir, settings as readSettings, validVoice } from "./profile.mjs"
import { attachVoice, VOICE_MAX_SECONDS, VOICE_SHORTCUT } from "./zh-voice.mjs"
import { agentBridge } from "./zh-agents.mjs"
import { entryBridge } from "./zh-entry.mjs"
import { projectDelete as createProjectDelete } from "./zh-project-delete.mjs"
import { skillMentions } from "./zh-skill-mentions.mjs"
import { fileReveal } from "./zh-files.mjs"
import { conversation, watchSessions } from "./zh-session.mjs"
import { workspaceUI } from "./zh-ui.mjs"

const trayIconFile = fileURLToPath(new URL("./runtime/openscience.ico", import.meta.url))

export function readFeatures(preferences = readSettings()) {
  const options = preferences && typeof preferences === "object" ? preferences : {}
  const voice = options.voice
  const ui = options.ui
  const coop = options.coop
  return {
    zh: isZh(),
    ui: {
      enabled: ui?.enabled !== false,
      zoom: Number.isFinite(ui?.zoom) && ui.zoom > 0 ? ui.zoom : 1.3,
      rememberZoom: ui?.rememberZoom !== false,
      terminalFontSize: Number.isSafeInteger(ui?.terminalFontSize) && ui.terminalFontSize > 0 ? ui.terminalFontSize : 12,
    },
    tray: options?.tray !== false,
    subagents: coop?.enabled === true || Object.values(options.projectCoop ?? {}).some(policy => policy?.enabled === true),
    projectDelete: options.projectDelete !== false,
    skillMentions: options.skillMentions !== false,
    fileReveal: options.fileReveal !== false,
    preventSleep: options.preventSleep !== false,
    voice: {
      enabled: voice?.enabled === true && validVoice(voice),
      language: typeof voice?.language === "string" && voice.language.trim() || "zh",
      url: typeof voice?.url === "string" ? voice.url : "",
      model: typeof voice?.model === "string" ? voice.model : "",
      shortcut: VOICE_SHORTCUT,
      maxSeconds: VOICE_MAX_SECONDS,
    },
    exportMarkdown: options.exportMarkdown !== false,
    notificationsDefaultOn: options.notificationsDefaultOn !== false,
  }
}

export function desktopFeatures({ windows, state, createWindow, stop, workspaceSender, localNavigation, permissions, openCenter, onIdle },
  electron = createRequire(import.meta.url)("electron"), features = readFeatures()) {
  const { app, Tray, Menu, Notification, dialog, shell, clipboard, powerSaveBlocker, nativeImage, ipcMain } = electron
  const chinese = () => (typeof features.zh === "boolean" ? features.zh : isZh())
  const localize = (zh, en) => (chinese() ? zh : en)
  const productName = () => localize("科研枢纽", "SciNexus")
  const productDescription = () => localize("科研智能体工作台", "Research Agent Workspace")
  const ui = features.ui?.enabled ? workspaceUI(features.ui, windows) : undefined
  const entry = entryBridge({windows, address: () => state.address, workspaceSender, openCenter})
  const deleteService = features.projectDelete ? createProjectDelete({
    isZh, profile, configDir, stateDir,
    address: () => state.address,
    ipcMain,
    workspaceSender,
    log,
  }) : undefined
  const projectDeleteListeners = new Map()
  const skills = features.skillMentions ? skillMentions({
    home, ipcMain, workspaceSender, log, profile, configDir, stateDir, address: () => state.address,
  }) : undefined
  const files = features.fileReveal ? fileReveal({
    isZh, profile, configDir, stateDir,
    home, ipcMain, workspaceSender, shell, clipboard, log,
    address: () => state.address,
    userData: () => app.getPath("userData"),
  }) : undefined
  let agents
  const origins = new WeakMap()
  const monitors = new Map()
  let localIdle = false
  const busy = new Set()
  let tray, recent, blocker, notice

  const open = () => {
    if (!state.exiting && state.started) void createWindow().catch(() => log("workspace creation failed"))
  }
  function openSettings() {
    if (state.exiting) return
    try {
      if (typeof openCenter !== "function") return log("settings center unavailable")
      void Promise.resolve(openCenter("welcome")).catch(() => log("settings center open failed"))
    } catch {
      log("settings center open failed")
    }
  }
  function show() {
    if (state.exiting) return
    const live = [...windows].filter((window) => !window.isDestroyed())
    const target = live.includes(recent) ? recent : live.find((window) => window.isVisible()) ?? live[0]
    if (!target) return open()
    if (target.isMinimized()) target.restore()
    target.show()
    target.focus()
  }

  async function createTray() {
    if (!features.tray) return
    let icon
    try {
      let image = existsSync(trayIconFile) ? nativeImage.createFromPath(trayIconFile) : null
      if (!image || image.isEmpty()) image = await app.getFileIcon(process.execPath, { size: "small" })
      if (state.exiting || image.isEmpty()) return log("tray skipped: exiting or empty icon")
      icon = new Tray(image)
      icon.setToolTip(productName() + " · " + productDescription())
      icon.setContextMenu(Menu.buildFromTemplate([
        { label: localize("显示主窗口", "Show Main Window"), click: show },
        { label: localize("新建窗口", "New Window"), click: open },
        { label: localize("教程与设置", "Tutorial & settings"), click: openSettings },
        { type: "separator" },
        { label: localize("退出", "Quit"), click: () => void stop() },
      ]))
      icon.on("click", show)
      tray = icon
      log("tray created")
    } catch {
      icon?.destroy()
      log("tray creation failed, retaining normal close behavior")
    }
  }

  function firstHide() {
    try {
      const file = path.join(app.getPath("userData"), "zh-tray-notified")
      if (notice || existsSync(file) || !Notification.isSupported()) return
      notice = new Notification({
        title: productName(),
        body: localize(
          "科研枢纽仍在后台运行。可从右下角托盘图标显示主窗口、打开「教程与设置」或退出。",
          "SciNexus is still running in the background. Use the tray icon to show the main window, open Tutorial & settings, or quit.",
        ),
      })
      notice.show()
      writeFileSync(file, "1")
    } catch {
      log("tray notice failed")
    }
  }

  function power(origin, running) {
    if (running) busy.add(origin)
    else busy.delete(origin)
    try {
      if (busy.size && blocker === undefined) {
        blocker = powerSaveBlocker.start("prevent-app-suspension")
        log("preventSleep on")
      } else if (!busy.size && blocker !== undefined) {
        powerSaveBlocker.stop(blocker)
        blocker = undefined
        log("preventSleep off")
      }
    } catch {
      log("preventSleep change failed")
    }
  }

  function monitor(origin, fresh = false) {
    if ((!features.preventSleep && origin !== state.address) || monitors.has(origin)) return
    const controller = new AbortController()
    monitors.set(origin, controller)
    void watchSessions(origin, controller.signal, (running, event) => {
      if (features.preventSleep) power(origin, running)
      if (origin === state.address) {
        localIdle = !running && event !== "disconnected"
        if (localIdle) onIdle?.()
        if (event === "session.status" || event === "session.idle") agents?.refresh()
      }
    }, log, fresh)
      .catch(() => log("session monitor stopped"))
  }

  function unmonitor(origin) {
    monitors.get(origin)?.abort()
    monitors.delete(origin)
    power(origin, false)
  }

  function audioAllowed(contents, details) {
    try {
      return Boolean(features.voice.enabled && contents && details?.isMainFrame !== false &&
        localNavigation(details?.requestingUrl) &&
        workspaceSender({ sender: contents, senderFrame: contents.mainFrame }))
    } catch {
      return false
    }
  }

  function attachProjectDelete(contents) {
    if (!deleteService || projectDeleteListeners.has(contents)) return
    const script = path.join(home, "runtime", "project-delete.js")
    const onReady = async (event, ready) => {
      try {
        if (!workspaceSender(event)) return
        if (!ready) return log("项目删除桥接注入失败")
        if (contents.isDestroyed()) return
        log("项目删除桥接已注入")
        if (!existsSync(script)) return log("缺少 runtime/project-delete.js，已跳过项目删除界面")
        const language = chinese() ? "zh" : "en"
        await contents.executeJavaScript(`window.__oseLanguage = ${JSON.stringify(language)};\n${readFileSync(script, "utf8")}`)
        log("项目删除界面已注入")
      } catch {
        log("项目删除界面注入失败")
      }
    }
    const initialize = () => {
      try {
        if (contents.isDestroyed()) return
        contents.send("os-zh:project-delete-init")
      } catch {
        log("项目删除桥接初始化失败")
      }
    }
    projectDeleteListeners.set(contents, { initialize, onReady })
    contents.ipc.on("os-zh:project-delete-ready", onReady)
    contents.on("dom-ready", initialize)
    contents.once("destroyed", () => detachProjectDelete(contents))
  }

  function detachProjectDelete(contents) {
    const listeners = projectDeleteListeners.get(contents)
    if (!listeners) return
    projectDeleteListeners.delete(contents)
    try {
      if (!contents.isDestroyed()) {
        contents.removeListener("dom-ready", listeners.initialize)
        contents.ipc.removeListener("os-zh:project-delete-ready", listeners.onReady)
      }
    } catch {}
  }

  function ready(session) {
    void createTray()
    try {
      agents = agentBridge(Notification, workspaceSender, () => state.address)
    } catch { log("子体名册监听失败") }
    if (features.voice.enabled) {
      session.setPermissionCheckHandler((contents, permission, origin, details) => {
        if (!localNavigation(origin)) return false
        if (permission === "media") return details?.mediaType === "audio" && audioAllowed(contents, details)
        return permissions.has(permission) && localNavigation(details?.requestingUrl || origin)
      })
    }
  }

  function attach(window, remote, origin) {
    origins.set(window, origin)
    if (!remote) ui?.attach(window, origin)
    window.on("focus", () => { recent = window })
    window.on("close", (event) => {
      if (!tray || state.exiting || !window.isVisible()) return
      if ([...windows].some((other) => other !== window && !other.isDestroyed() && other.isVisible())) return
      event.preventDefault()
      recent = window
      window.hide()
      firstHide()
    })
    window.once("closed", () => {
      if (recent === window) recent = undefined
      if (remote && origin !== state.address &&
          ![...windows].some((other) => other !== window && origins.get(other) === origin)) unmonitor(origin)
    })
    if (remote) return monitor(origin)
    try { entry.attach(window.webContents) } catch { log("工作区入口桥接注册失败") }
    try { files?.attach(window.webContents) } catch { log("文件定位桥接注册失败") }
    try { skills?.attach(window.webContents) } catch { log("技能引用桥接注册失败") }
    try {
      attachProjectDelete(window.webContents)
    } catch {
      log("项目删除桥接注册失败")
    }
    try { agents?.attach(window.webContents) } catch { log("子体桥接注册失败") }
    try {
      if (features.voice.enabled) attachVoice(window.webContents, {
        profile, getSettings: readSettings, workspaceSender, inject: injectVoiceInput, log,
      })
    } catch {
      log("voice bridge registration failed")
    }
  }

  async function exportMarkdown(window) {
    if (!windows.has(window) || window.isDestroyed()) return
    try {
      const url = new URL(window.webContents.getURL())
      if (url.origin !== origins.get(window)) return
      const content = await conversation(url, chinese())
      if (window.isDestroyed()) return
      if (!content) return void dialog.showMessageBox(window, {
        message: localize("请先打开有消息的对话。", "Open a conversation with messages first."),
      })
      const result = await dialog.showSaveDialog(window, {
        title: localize("导出当前对话为 Markdown", "Export Current Conversation as Markdown"),
        defaultPath: `${content.session}.md`,
        filters: [{ name: "Markdown", extensions: ["md"] }],
      })
      if (!result.canceled && result.filePath) await writeFile(result.filePath, content.text, "utf8")
    } catch {
      log("Markdown export failed")
      if (!window.isDestroyed()) void dialog.showMessageBox(window, {
        type: "error",
        message: localize(
          "无法导出对话，请检查工作区连接和文件保存位置。",
          "Could not export the conversation. Check the workspace connection and save location.",
        ),
      })
    }
  }

  function menu(template) {
    if (!features.exportMarkdown) return
    const fileMenu = template.find((item) => item.label === "File" || item.label === "文件")
    if (!Array.isArray(fileMenu?.submenu)) return
    const label = localize("导出当前对话为 Markdown…", "Export Current Conversation as Markdown…")
    if (fileMenu.submenu.some((item) => item?.label === label)) return
    fileMenu.submenu.splice(1, 0, {
      label, click: (_item, window) => void exportMarkdown(window),
    })
  }

  return {
    ready, menu, attach, ui,
    entryChanged() { entry.changed(); agents?.refresh() },
    canApplyLimits: () => localIdle && !state.exiting && !agents?.hasPending(),
    notificationsDefaultOn: features.notificationsDefaultOn, skillMentions: features.skillMentions,
    microphone(contents, details) {
      return details?.mediaTypes?.length === 1 && details.mediaTypes[0] === "audio" && audioAllowed(contents, details)
    },
    started() {
      log(features.preventSleep ? "preventSleep off (monitoring)" : "preventSleep disabled")
      monitor(state.address, true)
      state.service.once("exit", () => unmonitor(state.address))
    },
    secondInstance(argv) {
      if (argv.includes(`--os-zh-stop=${process.pid}`)) return void stop()
      if (!features.tray || argv.includes("--new-window")) return open()
      show()
    },
    dispose() {
      agents?.dispose()
      for (const [contents, listeners] of projectDeleteListeners) {
        try {
          if (!contents.isDestroyed()) {
            contents.removeListener("dom-ready", listeners.initialize)
            contents.ipc.removeListener("os-zh:project-delete-ready", listeners.onReady)
          }
        } catch {}
      }
      projectDeleteListeners.clear()
      deleteService?.dispose()
      skills?.dispose()
      files?.dispose()
      for (const origin of monitors.keys()) unmonitor(origin)
      tray?.destroy()
      tray = undefined
    },
  }
}
