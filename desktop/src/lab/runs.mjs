import {createHash, randomUUID} from "node:crypto"
import {handle as journal, record} from "./journal.mjs"

const storageKey = "relay_runs"
const epoch = randomUUID()
const locks = new Map()
const stopStates = new Set(["paused", "stopped", "takeover"])
const running = new Set()
const name = (zh, en) => ctx => ctx.zh ? zh : en
const controls = {
  pause: name("暂停后续操作", "Pause upcoming actions"),
  takeover: name("由用户接手", "Taken over by user"),
  resume: name("允许继续", "Continue when requested"),
  stop: name("停止后续操作", "Stop upcoming actions"),
}

export function problem(message) {
  return Object.assign(new Error(message), {publicMessage:message})
}

export function briefText(value, max = 120) {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/(?:[a-z]:[\\/]|\\\\)\S+|(?:Bearer\s+|sk-|ghp_|(?:password|authorization|api[_-]?key)\s*[:=]\s*)\S+/gi, "…")
    .trim().slice(0, max) : ""
}

function key(...parts) {
  return createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 32)
}

async function load(ctx) {
  const state = await ctx.read(storageKey, {runs:[], paused:false})
  if (!Array.isArray(state?.runs) || typeof state.paused !== "boolean") throw problem("工作记录不可用 / Run history unavailable")
  return state
}

async function update(ctx, change) {
  const previous = locks.get(ctx.dir) || Promise.resolve()
  const next = previous.catch(() => {}).then(async () => {
    const state = await load(ctx)
    const result = change(state)
    await ctx.write(storageKey, state)
    return result
  })
  locks.set(ctx.dir, next)
  try { return await next } finally {
    if (locks.get(ctx.dir) === next) locks.delete(ctx.dir)
  }
}

function progress(ctx, run) {
  const steps = run.steps.map(({title,status,detail}) => ({title,status,detail}))
  return {
    type:"relay", runId:run.id, id:run.id, sessionID:run.sessionID, title:run.title, status:run.status,
    startedAt:run.startedAt, updatedAt:run.updatedAt, steps, zh:ctx.zh, plan:run.plan,
    done:steps.filter(step => step.status === "done").length, total:steps.length,
  }
}

function assertRunning(ctx, state, run) {
  if (!run || state.paused || stopStates.has(run.status) || run.epoch !== epoch) {
    throw problem(ctx.zh ? "运行已暂停、已交还或已中断。请由用户决定下一步，不要自动重试。" :
      "Run paused, handed back, or interrupted. Wait for the user; do not retry.")
  }
}

export async function checkStep(ctx, step) {
  await ctx.assertCurrent()
  const state = await load(ctx)
  const run = state.runs.find(row => row.id === step.runId)
  assertRunning(ctx, state, run)
  if (run.generation !== step.generation) throw problem(ctx.zh ? "用户已接管或调整计划，请重新读取。" : "The user has changed the plan.")
}

export async function begin(ctx, caller, action, title, plan) {
  const runId = "run_" + key(ctx.id, caller.sessionID, caller.turn)
  const commandId = "op_" + key(runId, caller.messageID, caller.callID)
  const at = Date.now()
  const run = await update(ctx, state => {
    let current = state.runs.find(row => row.id === runId)
    if (!current) {
      current = {id:runId, epoch, sessionID:caller.sessionID, startedAt:at, generation:0,
        title:ctx.zh ? "科研任务" : "Research task", steps:[], plan:[], status:"running"}
      state.runs.unshift(current)
    }
    assertRunning(ctx, state, current)
    if (current.sessionID === caller.sessionID && state.updates?.[caller.sessionID]) {
      current.instruction = state.updates[caller.sessionID].text
      current.updateId = state.updates[caller.sessionID].id
    } else {
      delete current.instruction
      delete current.updateId
    }
    if (current.steps.some(step => step.id === commandId)) {
      throw problem(ctx.zh ? "重复请求已拦截，请查看原回执。" : "Duplicate request blocked; check the original receipt.")
    }
    if (plan) {
      current.title = plan.title
      current.plan = plan.steps
    }
    current.updatedAt = at
    current.status = "running"
    current.steps.push({id:commandId, action, title, status:"running"})
    state.runs = state.runs.filter((entry,index) => index < 100 || running.has(entry.id) || entry.id === runId)
    return current
  })
  running.add(runId)
  ctx.progress?.(progress(ctx,run))
  const call = {runId,commandId,at,step:run.steps.length,elapsedMs:at-run.startedAt,
    instruction:run.instruction, updateId:run.updateId, generation:run.generation, title, action,
    actor:caller.worker ? "worker" : "assistant", sessionID:caller.sessionID,model:caller.model,effort:caller.effort}
  await record(ctx,{...call,status:"pending",page:pageFor(action)})
  return call
}

export function pageFor(action) {
  const prefix = action.split(".")[0]
  return ({project:"home",ledger:"claims",draft:"relay",authority:"relay",files:"versions",
    guard:"versions",run:"journal",core:"home"})[prefix] || prefix
}

export async function settle(ctx, call, status, outcome = {}) {
  const durationMs = Math.max(0,Date.now()-call.at)
  const event = await record(ctx,{...call,status,durationMs,page:pageFor(call.action),
    detail:briefText(outcome.detail,350),files:outcome.files || [],claimId:outcome.claimId})
  const run = await update(ctx, state => {
    const row = state.runs.find(item => item.id === call.runId)
    const step = row?.steps.find(item => item.id === call.commandId)
    if (!step) return
    step.status = status
    if (outcome.data?.status === "pending" && outcome.data.id) step.draftId = outcome.data.id
    step.detail = event?.detail || ""
    row.updatedAt = Date.now()
    if (!stopStates.has(row.status)) {
      row.status = row.steps.some(entry => entry.status === "running") ? "running"
        : row.steps.some(entry => ["failed","unknown","skipped"].includes(entry.status)) ? "failed"
          : row.steps.some(entry => entry.status === "pending") ? "pending"
            : call.action === "run.summary" ? "done" : "idle"
    }
    return row
  })
  if (run) {
    if (!run.steps.some(item => item.status === "running")) running.delete(run.id)
    ctx.progress?.(progress(ctx,run))
  }
  return event
}

export async function ownSummary(ctx, caller) {
  const id = "run_" + key(ctx.id, caller.sessionID, caller.turn)
  const events = await journal("journal.list",{runId:id},ctx)
  return events.filter(event => event.action !== "run.summary").slice(0,50).reverse()
    .map(({action,title,status,durationMs}) => ({action,title,status,durationMs}))
}

export async function takeInstruction(ctx, call) {
  if (!call.updateId) return ""
  return update(ctx, state => {
    const pending = state.updates?.[call.sessionID]
    if (pending?.id !== call.updateId) return ""
    delete state.updates[call.sessionID]
    return pending.text
  })
}

export async function decideStep(ctx, id, accepted) {
  const state = await load(ctx)
  if (!state.runs.some(run => run.steps.some(step => step.draftId === id && step.status === "pending"))) return
  const changed = await update(ctx, next => {
    const rows = []
    for (const run of next.runs) {
      let found = false
      for (const step of run.steps) {
        if (step.draftId !== id || step.status !== "pending") continue
        step.status = accepted ? "done" : "skipped"
        step.detail = accepted ? (ctx.zh ? "用户已采纳" : "Accepted by user") : (ctx.zh ? "用户未采纳" : "Declined by user")
        found = true
      }
      if (!found) continue
      if (run.status === "pending" && !run.steps.some(step=>step.status==="pending")) {
        run.status = run.steps.every(step=>step.status==="done") ? "done" : "skipped"
      }
      rows.push(run)
    }
    return rows
  })
  for (const run of changed) {
    for (const step of run.steps.filter(step=>step.draftId===id)) {
      await record(ctx,{actor:"assistant",action:step.action,commandId:step.id,sessionID:run.sessionID,runId:run.id,
        page:"relay",status:step.status,title:step.title,detail:step.detail})
    }
    ctx.progress?.(progress(ctx,run))
  }
}

export async function handle(action,payload,ctx) {
  if (action === "relay.status") {
    const state = await load(ctx)
    return {paused:state.paused,runs:state.runs.slice(0,50).map(run => {
      const item = progress(ctx,run)
      if (run.epoch !== epoch && ["running","idle"].includes(item.status)) item.status = "unknown"
      for (const step of item.steps) if (run.epoch !== epoch && step.status === "running") step.status = "unknown"
      return item
    })}
  }
  if (action !== "relay.control" || !Object.hasOwn(controls,payload.command)) throw problem("Invalid control")
  const {id,command} = payload
  const run = await update(ctx, state => {
    if (id === "*" && ["pause","resume"].includes(command)) {
      state.paused = command === "pause"
      for (const row of state.runs) {
        row.generation++
        if (command === "resume" && row.status === "paused" && row.epoch === epoch) row.status = "idle"
      }
      return
    }
    const selected = state.runs.find(entry => entry.id === id)
    if (!selected || selected.status === "stopped") throw problem(ctx.zh ? "任务已结束或不可用。" : "Run ended or unavailable.")
    selected.generation++
    selected.status = ({pause:"paused",resume:"idle",takeover:"takeover",stop:"stopped"})[command]
    selected.updatedAt = Date.now()
    if (command === "resume") {
      const text = briefText(payload.instruction,500)
      state.updates ??= {}
      if (text) state.updates[selected.sessionID] = {id:randomUUID(),text,runId:id}
      else delete state.updates[selected.sessionID]
    }
    if (command === "stop" && state.updates?.[selected.sessionID]?.runId === id) delete state.updates[selected.sessionID]
    return selected
  })
  if (run) ctx.progress?.(progress(ctx,run))
  await record(ctx,{action:"relay."+command,runId:run?.id || "",actor:"user",title:controls[command](ctx),page:"relay",status:"done"})
  return true
}
