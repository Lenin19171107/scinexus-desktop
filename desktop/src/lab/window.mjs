import {BrowserWindow, clipboard, dialog, Notification, screen, shell} from "electron"
import {fileURLToPath, pathToFileURL} from "node:url"
import {readdirSync} from "node:fs"
import {samePath} from "../center/research-store.mjs"
import {createHost} from "./host.mjs"
import {workspaceSession} from "./bridge.mjs"
import {defaultAppearance} from "../appearance.mjs"
import {configDir, stateDir, profile, settings, isZh} from "../profile.mjs"

const file = fileURLToPath(new URL("./index.html", import.meta.url))
const entry = pathToFileURL(file).href

export function workbench(options) {
  const {appearance, workspace, directory, address} = options
  let view
  let host
  let opening
  let closed = false
  let notice
  let nextPage
  const meta = {}
  const current = async () => {
    const source = workspace()
    if (!source || source.isDestroyed()) return ""
    const url = source.webContents.getURL()
    if (!URL.canParse(url) || new URL(url).origin !== address() || new URL(url).pathname === "/") return ""
    meta.name = ""
    const folder = await directory(url, address(), meta)
    if (source.isDestroyed() || source.webContents.getURL() !== url) return ""
    return folder
  }
  function updateAppearance() {
    if (!view || view.isDestroyed()) return
    const {mode} = appearance()
    view.setBackgroundColor(defaultAppearance(mode).background)
    view.webContents.send("scinexus:lab-change", {type: "appearance", mode})
  }
  function focus(target) {
    if (!target || target.isDestroyed()) return false
    if (target.isMinimized()) target.restore()
    target.show()
    target.focus()
    return true
  }
  async function create() {
    const owner = workspace()
    const display = owner ? screen.getDisplayMatching(owner.getBounds()) : screen.getPrimaryDisplay()
    const area = display.workArea
    const width = Math.min(1450, area.width)
    const height = Math.min(960, area.height)
    const createView = options.createView ?? (preferences => new BrowserWindow(preferences))
    const win = createView({
      width, height, minWidth: Math.min(640, width), minHeight: Math.min(450, height), show: false,
      x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2),
      backgroundColor: defaultAppearance(appearance().mode).background,
      icon: fileURLToPath(new URL("../runtime/openscience.ico", import.meta.url)),
      title: isZh() ? "科研工作台 · SciNexus" : "Research workbench · SciNexus",
      webPreferences: {
        preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
        sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false,
      },
    })
    view = win
    win.setMenu(null)
    const service = createHost({
      ...options, win, dialog, shell, clipboard, stateDir, configDir, profile, settings, current,
      sessionID: () => workspaceSession(workspace()?.webContents.getURL() || "", address()),
      progress: change => {
        if (!win.isDestroyed()) win.webContents.send("scinexus:lab-change",change)
        const target = workspace()
        if (target && !target.isDestroyed() && workspaceSession(target.webContents.getURL(),address()) === change.sessionID) {
          target.webContents.send("scinexus:progress",change)
        }
      },
      currentName: () => meta.name,
      styles: readdirSync(new URL("./", import.meta.url)).filter(name => name.endsWith(".css")).map(name => name.slice(0, -4)),
      returnToWorkspace: () => focus(workspace()),
      onScheduleNotice() {
        if (win.isDestroyed()) return
        win.webContents.send("scinexus:lab-change", {type: "reminder"})
        if (!Notification.isSupported() || settings().notificationsDefaultOn === false) return
        notice?.close()
        notice = new Notification({
          title: isZh() ? "科研工作台 · SciNexus" : "Research workbench · SciNexus",
          body: isZh() ? "有新的本机提醒，请到工作台查看。" : "A new reminder is available in the workbench.",
        })
        notice.on("click", () => {
          if (focus(win)) win.webContents.send("scinexus:lab-change", {type: "navigate", page: "schedule"})
        })
        notice.show()
      },
    })
    host = service
    win.once("closed", () => {
      notice?.close()
      if (view === win) {
        host = undefined
        view = undefined
      }
      service.dispose()
    })
    win.webContents.setWindowOpenHandler(() => ({action:"deny"}))
    win.webContents.on("will-navigate", event => event.preventDefault())
    win.webContents.on("will-attach-webview", event => event.preventDefault())
    win.webContents.on("will-prevent-unload", event => {
      const selected = dialog.showMessageBoxSync(win, {
        type: "question", defaultId: 0, cancelId: 0,
        message: isZh() ? "要放弃未保存的工作台编辑吗？" : "Discard unsaved workbench changes?",
        buttons: isZh() ? ["继续编辑", "放弃更改"] : ["Keep editing", "Discard changes"],
      })
      if (selected === 1) event.preventDefault()
    })
    win.webContents.ipc.handle("scinexus:lab", async (event, action, payload) => {
      const frame = event.senderFrame
      if (view !== win || !frame || frame !== win.webContents.mainFrame || frame.url.split("#")[0] !== entry) {
        throw new Error("Unexpected workbench sender")
      }
      try {
        const data = await service.invoke(action, payload)
        if (action === "boot" && nextPage) {
          data.page = nextPage
          nextPage = undefined
        }
        return {ok: true, data}
      } catch (error) {
        const detail = (isZh() ? error.zh : error.en) || error.message
        return {ok: false, code: error.code || "failed", error: String(detail || "Operation failed").slice(0, 900)}
      }
    })
    try {
      const root = await current().catch(() => "")
      if (root) await service.select(root, meta.name).catch(() => options.log("Project unavailable; choose a local folder."))
      if (closed || win.isDestroyed()) return false
      await win.loadFile(file)
      return focus(win)
    } catch (error) {
      if (!win.isDestroyed()) win.destroy()
      throw error
    }
  }
  function open() {
    if (closed) return false
    if (opening) return opening
    if (focus(view)) {
      const owner = view
      void current().then(root => {
        if (view !== owner || owner.isDestroyed()) return
        const different = root && (!host.project() || !samePath(root, host.project()))
        owner.webContents.send("scinexus:lab-change", {type: different ? "workspace" : "project"})
      }).catch(() => {})
      return true
    }
    opening = create().catch(error => {
      options.log("Workbench failed to open: " + error.message)
      if (!closed) dialog.showErrorBox("SciNexus", isZh() ? "工作台暂时不可用。原对话仍可继续使用。" : "The workbench is unavailable. Your conversation remains open.")
      return false
    }).finally(() => { opening = undefined })
    return opening
  }
  return {
    open, updateAppearance,
    progress(id, change) {
      if (!view || view.isDestroyed() || host?.context()?.id !== id) return
      view.webContents.send("scinexus:lab-change", change)
      if (change.status !== "running") view.webContents.send("scinexus:lab-change", {type:"project"})
    },
    async navigate(page) {
      if (!["relay","journal","versions"].includes(page)) return false
      if (!view || view.isDestroyed()) nextPage = page
      if (!await open() || !view || view.isDestroyed()) return false
      if (nextPage) nextPage = undefined
      if (host.project()) view.webContents.send("scinexus:lab-change", {type:"navigate",page})
      return true
    },
    async excerpt({quote, url}) {
      const folder = await directory(url, address())
      if (!await open() || !view || view.isDestroyed()) return false
      if (!folder || !host.project() || !samePath(folder, host.project())) {
        await dialog.showMessageBox(view, {message: isZh() ? "请先让工作台和对话指向同一个项目，再摘录。" : "Select the same project in the workbench and conversation first."})
        return false
      }
      view.webContents.send("scinexus:lab-change", {
        type: "navigate", page: "claims", params: {quote, projectRoot: host.project(), excerptAt: Date.now()},
      })
      return true
    },
    dispose() {
      closed = true
      host?.dispose()
      if (view && !view.isDestroyed()) view.destroy()
    },
  }
}
