import { existsSync, readFileSync } from "node:fs"
import { isCenterPage } from "./center/window.mjs"
import { localRequest, settings } from "./profile.mjs"
import { log } from "./zh-override.mjs"

const style = new URL("./runtime/entry-card.css", import.meta.url)
const script = new URL("./runtime/entry-card.js", import.meta.url)
const logo = new URL("./splash/brand.svg", import.meta.url)

async function hasModel(address) {
  const {all, connected} = await localRequest(address, "/provider")
  const active = new Set(connected)
  return all.some(provider => active.has(provider.id) && provider.source !== "managed" &&
    Object.keys(provider.models ?? {}).length > 0)
}

export function entryBridge({windows, address, workspaceSender, openCenter}) {
  const local = contents => !contents.isDestroyed() && workspaceSender({sender: contents, senderFrame: contents.mainFrame})
  const modelStates = new WeakMap()

  function modelState(contents) {
    let state = modelStates.get(contents)
    if (!state) {
      state = { connected: true, pending: false, again: false }
      modelStates.set(contents, state)
    }
    return state
  }

  async function refreshModelState(contents) {
    const state = modelState(contents)
    if (state.pending) {
      state.again = true
      return
    }
    state.pending = true
    state.again = false
    let connected = false
    try {
      connected = await hasModel(address())
    } catch {
      log("无法读取工作区模型连接")
    } finally {
      state.pending = false
    }
    if (contents.isDestroyed() || !local(contents)) return
    if (state.connected !== connected) {
      state.connected = connected
      contents.send("os-zh:entry-changed")
    }
    if (state.again) {
      state.again = false
      void refreshModelState(contents)
    }
  }

  function attach(contents) {
    let language
    contents.on("dom-ready", () => {
      try {
        if (!local(contents)) return
        language = settings().language
        void refreshModelState(contents)
        contents.send("os-zh:entry-init", language)
      } catch { log("工作区入口桥接初始化失败") }
    })
    contents.ipc.on("os-zh:entry-ready", async (event, ready) => {
      try {
        if (!workspaceSender(event)) return
        if (ready !== true) return log("工作区入口桥接注入失败")
        if (!existsSync(style) || !existsSync(script)) return log("缺少 runtime/entry-card.css 或 entry-card.js，已跳过工作区入口")
        const frame = event.senderFrame
        await contents.insertCSS(readFileSync(style, "utf8"))
        if (contents.isDestroyed() || frame !== contents.mainFrame || !local(contents)) return
        const source = readFileSync(script, "utf8").replace("__SCI_WORKSPACE_LOGO__", () => JSON.stringify(readFileSync(logo, "utf8")))
        await contents.executeJavaScript(`window.__oseLanguage = ${JSON.stringify(language)};\n${source}`)
        if (!contents.isDestroyed() && frame === contents.mainFrame && local(contents)) {
          await contents.insertCSS(readFileSync(new URL("./runtime/relay-status.css",import.meta.url),"utf8"))
          await contents.executeJavaScript(readFileSync(new URL("./runtime/relay-status.js",import.meta.url),"utf8"))
        }
      } catch { log("工作区入口界面注入失败") }
    })
    contents.ipc.handle("os-zh:entry-state", event => {
      if (!workspaceSender(event)) throw new Error("Unexpected workspace frame")
      const state = modelState(event.sender)
      const {welcomed, upstreamServices} = settings()
      return {tutorialDone: welcomed, hasModel: state.connected, upstreamServices: upstreamServices === true}
    })
    contents.ipc.handle("os-zh:entry-open", async (event, page) => {
      if (!workspaceSender(event) || !isCenterPage(page)) return {ok: false}
      try {
        return {ok: (await openCenter(page)) !== false}
      } catch {
        log("无法从工作区打开配置中心")
        return {ok: false}
      }
    })
  }

  function changed() {
    for (const window of windows) {
      try {
        if (!window.isDestroyed() && local(window.webContents)) {
          void refreshModelState(window.webContents)
          window.webContents.send("os-zh:entry-changed")
        }
      } catch { log("工作区入口更新通知失败") }
    }
  }
  return {attach, changed}
}
