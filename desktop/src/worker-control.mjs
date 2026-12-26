import { policy, projectPolicy } from "./coop/policy.mjs"
import { matchesWorkerRoute } from "./worker-inspect.mjs"

const actions = new Set(["send", "queue", "interrupt", "stop"])
const busy = status => status && status.type !== "idle"
const validID = value => typeof value === "string" && /^ses_[\w-]{1,100}$/.test(value)

export function workerControl({paths, preferences, agents, translate, changed, notify}) {
  const pending = new Map()
  const active = new Set()
  const requests = new Map()
  const errors = new Map()
  const locks = new Map()
  let closed = false
  let timer

  function serial(id, operation) {
    const run = (locks.get(id) ?? Promise.resolve()).then(operation, operation)
    locks.set(id, run)
    const done = () => { if (locks.get(id) === run) locks.delete(id) }
    run.then(done, done)
    return run
  }

  function authorize(parent, id) {
    const settings = projectPolicy(preferences(), {directory: parent.directory})
    if (!settings?.enabled) throw new Error("disabled")
    const list = agents().filter(item => item.parentID === parent.id)
    const item = list.find(entry => entry.sessionID === id)
    if (!item?.type || !item.role || !item.model || !item.provider) throw new Error("unmanaged")
    const rules = policy(settings, paths, translate)
    const label = item.role + (item.backup ? " · backup" : "")
    rules.select(label + " | " + item.name, item)
    const tasks = list.reduce((total, row) => total + 1 + (row.tasks?.length ?? 0), 0)
    if (rules.maxTasks && tasks >= rules.maxTasks) throw new Error("limit")
    return {item, list, rules}
  }

  async function inspect(request, parentID, id) {
    const [parent, child, states, project] = await Promise.all([
      request("/session/" + parentID), request("/session/" + id), request("/session/status"),
      request("/project/current"),
    ])
    if (parent?.id !== parentID || parent.parentID || child?.id !== id || child.parentID !== parentID ||
        !project?.id || project.id !== parent.projectID || parent.projectID !== child.projectID ||
        !parent.directory || parent.directory !== child.directory ||
        parent.time?.archived || child.time?.archived || !states || Array.isArray(states)) throw new Error("ownership")
    return {parent, states}
  }

  function schedule() {
    if (closed || timer || !pending.size) return
    timer = setTimeout(() => {
      timer = undefined
      for (const [id, queue] of pending) {
        if (queue[0] && !active.has(queue[0].parentID) && !locks.has(id)) void serial(id, () => deliver(queue[0]))
      }
      schedule()
    }, 1500)
    timer.unref?.()
  }

  async function deliver(job) {
    if (!job || closed || pending.get(job.id)?.[0] !== job) return
    const {request, parentID, id, text} = job
    if (active.has(parentID)) return schedule()
    active.add(parentID)
    try {
      const {parent, states} = await inspect(request, parentID, id)
      const {item, list, rules} = authorize(parent, id)
      if (item.modelKey !== job.modelKey || item.effort !== job.effort || item.type !== job.type) throw new Error("changed")
      if (busy(states[id]) || busy(states[parentID]) || item.status === "running" ||
          (rules.maxParallel && list.filter(row => row.status === "running").length >= rules.maxParallel)) return
      const [tools, recent, messages] = await Promise.all([
        request("/experimental/tool/ids"), request("/session/" + parentID + "/message?limit=40"),
        request("/session/" + id + "/message?limit=8"),
      ])
      if (!tools.includes("agents_roster")) throw new Error("disabled")
      if (!matchesWorkerRoute(messages, item)) throw new Error("changed")
      const latest = recent.findLast(row => row.info.role === "user" && row.info.model)?.info
      if (!latest || closed || pending.get(id)?.[0] !== job) throw new Error("changed")
      const {agent, model, effort, variant, delegation, delegationSettings, context} = latest
      const reply = await request("/session/" + parentID + "/message", "POST", {
        agent, model, effort, variant, delegation, delegationSettings, context,
        parts: [{type: "text", text: "【OSE→" + id + "】\n" + text}],
      })
      const receipt = reply?.parts?.find(part => part.tool === "task" && part.state?.metadata?.sessionId === id)
      if (!receipt || receipt.state.status !== "completed") throw new Error("receipt")
      errors.delete(id)
      pending.get(id)?.shift()
    } catch (error) {
      const skipped = (pending.get(id)?.length ?? 1) - 1
      const reason = error.message === "limit"
        ? translate("已达任务上限，请检查协作设置。", "Task limit reached. Check collaboration settings.")
        : translate("未确认子体收到指令。请先检查主体记录、模型和协作设置，再决定是否重发。",
          "Delivery unconfirmed. Check the lead history, model and policy before resending.")
      const message = skipped > 0 ? reason + translate(" 另有 " + skipped + " 条排队指令未发送。",
        " " + skipped + " additional queued instructions were not sent.") : reason
      errors.set(id, message)
      pending.delete(id)
      if (!closed) notify(message)
    } finally {
      active.delete(parentID)
      if (!pending.get(id)?.length) pending.delete(id)
      if (errors.has(id) || !pending.get(id)?.includes(job)) changed()
      schedule()
    }
  }

  async function submit(request, parentID, id, action) {
    const {mode, text, requestID} = action ?? {}
    if (!validID(parentID) || !validID(id) || parentID === id || !actions.has(mode) ||
        typeof requestID !== "string" || !/^[\w-]{8,80}$/.test(requestID) ||
        (mode !== "stop" && (typeof text !== "string" || !text.trim() || text.length > 12000 || text.includes("\0")))) {
      return {ok: false, code: "invalid"}
    }
    const key = [parentID, id, requestID].join("/")
    if (requests.has(key)) return requests.get(key)
    const result = serial(id, async () => {
      const {parent, states} = await inspect(request, parentID, id)
      if (mode === "stop") {
        if (!agents().some(item => item.parentID === parentID && item.sessionID === id && item.type && item.role)) {
          throw new Error("unmanaged")
        }
        pending.delete(id)
        errors.delete(id)
        if (busy(states[id]) && await request("/session/" + id + "/abort", "POST") !== true) throw new Error("abort")
        changed()
        return {ok: true}
      }
      const {item} = authorize(parent, id)
      if (mode === "send" && (busy(states[id]) || item.status === "running")) return {ok: false, code: "busy"}
      if (mode === "interrupt" && busy(states[id])) {
        if (!matchesWorkerRoute(await request("/session/" + id + "/message?limit=8"), item)) throw new Error("changed")
        if (await request("/session/" + id + "/abort", "POST") !== true) throw new Error("abort")
      }
      const job = {request, parentID, id, text: text.trim(), modelKey: item.modelKey, effort: item.effort, type: item.type}
      const queue = pending.get(id) ?? []
      if (mode === "interrupt") queue.unshift(job)
      else queue.push(job)
      errors.delete(id)
      pending.set(id, queue)
      changed()
      if (queue.length === 1 && mode !== "interrupt") await deliver(job)
      else schedule()
      if (errors.has(id)) return {ok: false, code: "delivery", message: errors.get(id)}
      return {ok: true, queued: queue.includes(job)}
    }).catch(error => ({
      ok: false, code: "unavailable",
      message: error.message === "limit"
        ? translate("已达任务上限，请检查协作设置。", "Task limit reached. Check collaboration settings.")
        : translate("请核对协作是否启用，以及原角色、模型和档位是否仍可用。", "Check collaboration, role, model and effort settings."),
    }))
    requests.set(key, result)
    if (requests.size > 512) requests.delete(requests.keys().next().value)
    return result
  }
  return {
    submit,
    hasPending: () => pending.size > 0 || active.size > 0,
    decorate(worker) {
      worker.queueCount = pending.get(worker.sessionID)?.length ?? 0
      if (errors.has(worker.sessionID)) worker.reason = errors.get(worker.sessionID)
    },
    dispose() {
      closed = true
      clearTimeout(timer)
      pending.clear()
      requests.clear()
    },
  }
}
