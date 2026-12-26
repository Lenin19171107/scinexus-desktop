import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { log } from "./zh-override.mjs"
import { stateDir } from "./profile.mjs"

const runtimeDir = fileURLToPath(new URL("./runtime", import.meta.url))
const savedZoom = path.join(stateDir, "ui-zoom.json")
const clamp = factor => Math.min(300, Math.max(50, Math.round(factor * 100)))

function startingZoom(settings) {
  if (settings.rememberZoom !== false && existsSync(savedZoom)) {
    try {
      const saved = JSON.parse(readFileSync(savedZoom, "utf8"))
      const sameBase = saved?.baseZoom === undefined || saved.baseZoom === settings.zoom
      if (sameBase && Number.isFinite(saved?.zoom) && saved.zoom >= 0.5 && saved.zoom <= 3) return clamp(saved.zoom)
    } catch {
      log("无法读取上次缩放，使用默认值")
    }
  }
  return clamp(settings.zoom)
}

function saveZoom(percent, baseZoom) {
  try {
    mkdirSync(path.dirname(savedZoom), { recursive: true })
    const temp = savedZoom + "." + process.pid + ".tmp"
    writeFileSync(temp, JSON.stringify({ zoom: percent / 100, baseZoom }) + "\n")
    renameSync(temp, savedZoom)
  } catch {
    log("无法保存界面缩放")
  }
}

async function inject(contents, origin, name, fontSize) {
  try {
    if (contents.isDestroyed() || new URL(contents.getURL()).origin !== origin) return
    const file = path.join(runtimeDir, name)
    if (!existsSync(file)) return log("跳过注入，缺少 " + name)
    const source = readFileSync(file, "utf8")
    if (name.endsWith(".css")) await contents.insertCSS(source)
    else {
      const installed = await contents.executeJavaScript(`(()=>{\n${source}\nreturn installTerminalFont(${fontSize})\n})()`)
      if (!installed) return log("终端模块不匹配，保留原字体")
    }
    log(name + " 已注入")
  } catch (error) {
    log(name + " 注入失败 " + (error?.message || ""))
  }
}

export function workspaceUI(settings, windows) {
  let percent = startingZoom(settings)
  const sidebar = existsSync(path.join(runtimeDir, "ui-codex.js"))
  if (!sidebar) log("跳过注入，缺少 ui-codex.js")

  function preferences(bridge, origin) {
    const prefs = { zoomMode: "isolated", zoomFactor: percent / 100 }
    if (!sidebar) return prefs
    prefs.additionalArguments = [...(bridge.additionalArguments ?? []), "--os-zh-ui=" + origin]
    return prefs
  }

  function apply(window) {
    try {
      if (!window.isDestroyed()) window.webContents.setZoomFactor(percent / 100)
    } catch {
      log("无法应用界面缩放")
    }
  }

  function zoom(window, step) {
    if (!windows.has(window) || window.isDestroyed()) return
    percent = step === 0 ? clamp(settings.zoom) : Math.min(300, Math.max(50, percent + Math.sign(step) * 10))
    for (const workspace of windows) apply(workspace)
    if (settings.rememberZoom !== false) saveZoom(percent, settings.zoom)
  }

  function attach(window, origin) {
    const contents = window.webContents
    contents.ipc.on("os-zh:ui-ready", (event, installed) => {
      if (event.senderFrame !== contents.mainFrame) return
      log(installed ? "ui-codex.js 已注入（预加载）" : "ui-codex.js 预加载失败或未打包")
    })
    contents.on("before-input-event", (event, input) => {
      if (input.type !== "keyDown" || !input.control || input.alt || input.meta || input.isComposing) return
      const key = input.key
      if (!["+", "=", "-", "0"].includes(key)) return
      event.preventDefault()
      zoom(window, key === "0" ? 0 : key === "-" ? -1 : 1)
    })
    contents.on("zoom-changed", (_event, direction) => {
      if (direction === "in" || direction === "out") zoom(window, direction === "in" ? 1 : -1)
    })
    contents.on("dom-ready", () => {
      apply(window)
      void inject(contents, origin, "ui-terminal.js", settings.terminalFontSize)
    })
    contents.on("did-finish-load", () => void inject(contents, origin, "ui-codex.css"))
  }

  return { attach, zoom, preferences }
}
