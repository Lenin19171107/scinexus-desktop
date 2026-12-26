import { createInterface } from "node:readline"
import { Readable } from "node:stream"
import { setTimeout as delay } from "node:timers/promises"

async function json(origin, route, query = {}) {
  const url = new URL(route, origin)
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value)
  const response = await fetch(url, {
    headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`${route} HTTP ${response.status}`)
  }
  return response.json()
}

export async function activeSessions(origin, extra = []) {
  const projects = await json(origin, "/project")
  if (!Array.isArray(projects)) throw new Error("项目列表无效")
  const directories = new Set(["", ...extra])
  for (const project of projects) {
    if (!project?.worktree || typeof project.worktree !== "string") throw new Error("工作区路径无效")
    directories.add(project.worktree)
    for (const directory of project.sandboxes ?? []) directories.add(directory)
  }
  const active = new Map()
  for (const directory of directories) {
    const statuses = await json(origin, "/session/status", directory ? { directory } : {})
    if (!statuses || typeof statuses !== "object" || Array.isArray(statuses)) throw new Error("会话状态无效")
    for (const [id, status] of Object.entries(statuses)) {
      if (!["idle", "busy", "retry", "compacting"].includes(status?.type)) throw new Error("未知的会话状态")
      if (status.type !== "idle") active.set(id, directory)
    }
  }
  return active
}

export async function watchSessions(origin, signal, update, log, fresh) {
  let active = new Map()
  while (!signal.aborted) {
    const connection = new AbortController()
    try {
      const response = await fetch(new URL("/global/event", origin), {
        headers: { Accept: "text/event-stream" }, redirect: "error",
        signal: AbortSignal.any([signal, connection.signal]),
      })
      if (!response.ok || !response.headers.get("content-type")?.includes("text/event-stream")) {
        throw new Error("invalid event stream")
      }
      const lines = createInterface({ input: Readable.fromWeb(response.body), crlfDelay: Infinity })
      for await (const line of lines) {
        if (!line.startsWith("data:") || !/session\.status|session\.idle|server\.connected|server\.instance\.disposed/.test(line)) continue
        const { directory, payload } = JSON.parse(line.slice(5))
        const { type, properties } = payload
        if (type === "server.connected") {
          if (!fresh) active = await activeSessions(origin, active.values())
          fresh = false
        } else if (type === "server.instance.disposed") {
          for (const [id, owner] of active) if (owner === directory) active.delete(id)
        } else if (type === "session.status" || type === "session.idle") {
          if (type === "session.idle" || properties.status.type === "idle") active.delete(properties.sessionID)
          else active.set(properties.sessionID, directory)
        } else continue
        if (!signal.aborted) update(active.size > 0, type)
      }
      if (!signal.aborted) update(active.size > 0, "disconnected")
    } catch {
      if (!signal.aborted) {
        update(active.size > 0, "disconnected")
        log("session event stream interrupted, reconnecting")
      }
    } finally {
      connection.abort()
    }
    fresh = false
    await delay(3000, undefined, { signal }).catch(() => {})
  }
}

function directoryHash(directory) {
  let hash = 2166136261
  for (let index = 0; index < directory.length; index++) {
    hash = Math.imul(hash ^ directory.charCodeAt(index), 16777619)
  }
  return (hash >>> 0).toString(36)
}

export async function sessionRoute(url) {
  const match = /\/([^/]+)\/session\/([^/]+)\/?$/.exec(url.pathname)
  if (!match) return
  const segment = decodeURIComponent(match[1])
  const session = decodeURIComponent(match[2])
  if (!/^ses_[\w-]+$/.test(session)) return
  const [project, hash] = segment.split("~")
  const query = {}
  if (/^(?:global$|prj_|ng-|[a-f0-9]{40}$)/i.test(project)) {
    query.project = project
    if (hash) {
      const info = await json(url.origin, "/project/current", query)
      query.directory = info.sandboxes?.find((directory) => directoryHash(directory) === hash)
      if (!query.directory) throw new Error("工作区不存在")
    }
  } else {
    query.directory = Buffer.from(segment, "base64url").toString("utf8")
    if (!/^(\/|\\\\|[A-Za-z]:[\\/])/.test(query.directory)) return
  }
  return { session, query }
}

export async function conversation(url, zh = true) {
  const route = await sessionRoute(url)
  if (!route) return
  const { session, query } = route
  const chinese = zh !== false
  const messages = await json(url.origin, `/session/${session}/message`, query)
  const rows = []
  for (const { info, parts } of messages) {
    if (info.role !== "user" && info.role !== "assistant") continue
    const blocks = []
    for (const part of parts) {
      if (part.type === "text" && !part.synthetic && part.text) blocks.push(part.text)
      if (part.type === "file" && part.filename) {
        blocks.push(chinese ? `附件（${part.filename}）` : `Attachment (${part.filename})`)
      }
    }
    if (blocks.length) {
      const heading = chinese ? (info.role === "user" ? "用户" : "助手") : (info.role === "user" ? "User" : "Assistant")
      rows.push(`## ${heading}\n\n${blocks.join("\n\n")}`)
    }
  }
  if (rows.length) return { session, text: rows.join("\n\n") + "\n" }
}
