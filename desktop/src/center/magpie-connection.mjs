import { mkdirSync, watch } from "node:fs"
import path from "node:path"

export function magpieConnection(directory, context, notify) {
  const file = directory ? path.join(directory, "magpie.json") : ""
  let status = {ok: true, connected: false, count: 0, code: file ? "disconnected" : "isolated"}
  let watcher
  let timer
  let pending
  let dirty = Boolean(file)
  let deferred = false
  let disposed = false

  function schedule() {
    if (disposed) return
    dirty = true
    clearTimeout(timer)
    timer = setTimeout(() => void sync(), 350)
  }

  async function apply(starting) {
    dirty = false
    const current = context()
    try {
      const {syncMagpie} = await import("./models.mjs")
      const next = await syncMagpie({
        ...current, magpieFile: file,
        canApplyLimits: starting ? () => !disposed : () => !disposed && current.canApplyLimits(),
      })
      if (disposed) return status
      if (next.code === "busy") {
        deferred = true
        return {...status, ok: false, code: "busy"}
      }
      deferred = false
      const changed = next.changed || next.connected !== status.connected ||
        next.defaultModel !== status.defaultModel || next.effort !== status.effort || next.count !== status.count
      status = next
      if (changed) notify()
    } catch {
      status = {...status, ok: false, code: "failed"}
    }
    return status
  }

  function sync(starting = false) {
    if (disposed || !file) return Promise.resolve(status)
    if (pending) {
      dirty = true
      return pending
    }
    pending = apply(starting).finally(() => {
      pending = undefined
      if (dirty && !disposed && context().canApplyLimits()) schedule()
    })
    return pending
  }

  return {
    async start() {
      if (!file) return
      try {
        mkdirSync(directory, {recursive: true, mode: 0o700})
        watcher = watch(directory, {persistent: false}, (_event, name) => {
          if (!name || name.toLowerCase() === "magpie.json") schedule()
        })
        watcher.on("error", () => watcher.close())
      } catch {
        console.warn("Magpie file notifications unavailable. Use manual sync.")
      }
      await sync(true)
    },
    idle() {
      if ((dirty || deferred) && !pending) schedule()
    },
    status: () => deferred ? {...status, ok: false, code: "busy"} : status,
    sync,
    dispose() {
      disposed = true
      clearTimeout(timer)
      watcher?.close()
    },
  }
}
