import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, statSync, watchFile, unwatchFile } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { configDir, isZh, localRequest, profile, settings, stateDir } from "./profile.mjs"
import { sessionRoute } from "./zh-session.mjs"
import { workerControl } from "./worker-control.mjs"
import { inspectWorkers, nativeWorkerParent } from "./worker-inspect.mjs"
import { contextUsage } from "./context-usage.mjs"
import { log } from "./zh-override.mjs"

const ui = fileURLToPath(new URL("./runtime/subagent-ui.js", import.meta.url))
const icon = fileURLToPath(new URL("./runtime/openscience.ico", import.meta.url))
const messages = {
  zh: {
    title: "科研枢纽：子体长时间无进展",
    body: "子体仍在运行，但近期没有新的进展。请查看任务进度，再决定继续等待或叫停。",
    app: "科研枢纽",
  },
  en: {
    title: "SciNexus subagent has made no progress",
    body: "A subagent is still running but has not reported recent progress. Review its task, then keep waiting or stop it.",
    app: "SciNexus",
  },
}

function locale() {
  return isZh() ? "zh" : "en"
}

function notificationCopy(entry, language) {
  const labels = messages[language]
  const supplied = typeof entry.text === "string" ? entry.text.trim() : ""
  if (!supplied) return { title: labels.title, body: labels.body }
  const chinese = /[\u3400-\u9fff\uf900-\ufaff]/u.test(supplied)
  return { title: labels.title, body: chinese === (language === "zh") ? supplied : labels.body }
}

export function agentBridge(Notification, workspaceSender, address) {
  const directory = stateDir
  mkdirSync(directory, { recursive: true })
  const file = path.join(directory, "agents.json")
  const events = path.join(directory, "events.jsonl")
  const clients = new Set()
  const notifications = new Set()
  const local = contents => !contents.isDestroyed() && workspaceSender({ sender: contents, senderFrame: contents.mainFrame })
  let agents = []
  let lastUpdate = 0
  const changed = () => {
    lastUpdate = Date.now()
    for (const contents of clients) {
      if (local(contents)) contents.send("os-zh:agents-changed")
    }
  }
  const control = workerControl({
    paths: {profile, configDir, stateDir}, preferences: settings, agents: () => agents, changed,
    translate: (zh, en) => isZh() ? zh : en,
    notify(body) {
      if (Notification.isSupported()) new Notification({title: messages[locale()].app, body, icon}).show()
    },
  })
  function scoped(handler) {
    return async (event, sessionID, ...args) => {
      try {
        if (!workspaceSender(event) || typeof sessionID !== "string" || !/^ses_[\w-]+$/.test(sessionID)) {
          return {ok: false, code: "forbidden"}
        }
        const url = new URL(event.senderFrame.url)
        if (url.origin !== address()) return {ok: false, code: "forbidden"}
        const route = await sessionRoute(url)
        if (!route) return {ok: false, code: "no-session"}
        const request = (pathname, method, body) => {
          const endpoint = new URL(pathname, url.origin)
          if (endpoint.origin !== url.origin || address() !== url.origin) throw new Error("Workspace changed")
          for (const [name, value] of Object.entries(route.query)) endpoint.searchParams.set(name, value)
          return localRequest(url.origin, endpoint.pathname + endpoint.search, method, body)
        }
        if (route.session !== sessionID) {
          const info = await request("/session/" + route.session)
          if (info.parentID !== sessionID) return {ok: false, code: "forbidden"}
        }
        if (!workspaceSender(event) || event.senderFrame.url !== url.href) return {ok: false, code: "changed"}
        return await handler(request, sessionID, ...args)
      } catch {
        return {ok: false, code: "unavailable"}
      }
    }
  }
  let position = existsSync(events) ? statSync(events).size : 0

  function update() {
    try {
      const data = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""))
      if (!Array.isArray(data)) return
      const transition = data.length !== agents.length || data.some((item, index) => {
        const old = agents[index]
        return old?.sessionID !== item.sessionID || old?.callID !== item.callID ||
          old?.status !== item.status || old?.outcome !== item.outcome || old?.checkpointRequired !== item.checkpointRequired
      })
      agents = data
      if (transition || Date.now() - lastUpdate >= 3000) changed()
    } catch {
      if (existsSync(file)) log("子体名册读取失败")
    }
  }
  function notify(current) {
    if (current.size < position) position = 0
    if (current.size === position) return
    let handle
    try {
      handle = openSync(events, "r")
      const bytes = Buffer.alloc(current.size - position)
      const count = readSync(handle, bytes, 0, bytes.length, position)
      const end = bytes.subarray(0, count).lastIndexOf(10) + 1
      position += end
      for (const line of bytes.subarray(0, end).toString("utf8").split("\n").filter(Boolean)) {
        try {
          const entry = JSON.parse(line)
          if (entry.type !== "watchdog" || !Notification.isSupported()) continue
          const language = locale()
          const options = notificationCopy(entry, language)
          if (existsSync(icon)) options.icon = icon
          const alert = new Notification(options)
          notifications.add(alert)
          alert.once("close", () => notifications.delete(alert))
          alert.once("failed", () => notifications.delete(alert))
          alert.show()
          log("已请求子体看门狗通知")
        } catch { log("子体通知失败") }
      }
    } catch { log("子体提醒读取失败") }
    finally { if (handle !== undefined) closeSync(handle) }
  }
  update()
  watchFile(file, { interval: 500, persistent: false }, update)
  watchFile(events, { interval: 1000, persistent: false }, notify)
  let refresh
  return {
    hasPending: control.hasPending,
    refresh() {
      refresh ??= setTimeout(() => {
        refresh = undefined
        changed()
      }, 350)
    },
    attach(contents) {
      clients.add(contents)
      contents.once("destroyed", () => clients.delete(contents))
      contents.ipc.handle("os-zh:context", scoped((request, sessionID) =>
        contextUsage({request, sessionID, profile, configDir})))
      contents.ipc.handle("os-zh:workers", scoped(async (request, parentID, sessionID) => {
        if (sessionID !== undefined && (typeof sessionID !== "string" || !/^ses_[\w-]+$/.test(sessionID))) {
          return {ok: false, code: "invalid"}
        }
        const result = await inspectWorkers({request, parentID, sessionID, agents, language: locale()})
        for (const worker of result.workers ?? []) control.decorate(worker)
        return result
      }))
      contents.ipc.handle("os-zh:worker-control", scoped(control.submit))
      contents.ipc.handle("os-zh:agents-get", scoped((request, id) =>
        agents.find(item => item.sessionID === id) ?? nativeWorkerParent(request, id)))
      contents.ipc.handle("os-zh:agents-list", (event, id) =>
        workspaceSender(event) && typeof id === "string" ? agents.filter(item => item.parentID === id) : [])
      contents.ipc.on("os-zh:agents-ready", async (event, ready) => {
        try {
          if (!workspaceSender(event)) return
          if (!ready) return log("子体桥接注入失败")
          log("子体桥接已注入")
          const frame = event.senderFrame
          for (const name of ["context-meter", "agent-panel", "subagent-ui"]) {
            try {
              if (name !== "subagent-ui") await contents.insertCSS(readFileSync(path.join(path.dirname(ui), name + ".css"), "utf8"))
              if (!local(contents) || contents.mainFrame !== frame) return
              await frame.executeJavaScript(readFileSync(path.join(path.dirname(ui), name + ".js"), "utf8"))
            } catch { log("工作区控件注入失败 " + name) }
          }
          log("子体界面已注入")
        } catch { log("子体界面注入失败") }
      })
      contents.on("dom-ready", () => {
        try {
          if (local(contents)) contents.send("os-zh:agents-init", locale())
        } catch { log("子体桥接初始化失败") }
      })
    },
    dispose() {
      clearTimeout(refresh)
      control.dispose()
      unwatchFile(file, update)
      unwatchFile(events, notify)
      clients.clear()
    },
  }
}
