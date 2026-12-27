import { observeTree } from "./usage.mjs"

const CONFIG_KEY = "limits-config"
const STATE_KEY = "limits-state"
const VERSION = 1
const MAX_TREES = 256
const SESSION_ID = /^[A-Za-z0-9._-]{1,128}$/
const QUEUES = new Map()

/** Observed, cumulative limits for one native conversation tree. */
export const SCOPE = "session-tree-observed-cumulative"

class LimitError extends Error {
  constructor(code, message) {
    super(message)
    this.name = "LimitError"
    this.code = code
  }
}

const say = (ctx, zh, en) => ctx?.zh === false ? en : zh
const both = (zh, en) => `${zh} / ${en}`
const isRecord = value => Boolean(value) && typeof value === "object" && !Array.isArray(value)
const finite = value => typeof value === "number" && Number.isFinite(value)

function serialized(key, operation) {
  const previous = QUEUES.get(key) ?? Promise.resolve()
  const run = previous.catch(() => {}).then(operation)
  const tail = run.catch(() => {})
  QUEUES.set(key, tail)
  return run.finally(() => {
    if (QUEUES.get(key) === tail) QUEUES.delete(key)
  })
}

function blankConfig() {
  return { maxCalls: 0, maxTokens: 0, warnUSD: 0 }
}

function validCount(value) {
  return Number.isSafeInteger(value) && value >= 0
}

function validateConfig(ctx, value) {
  if (!isRecord(value) || !validCount(value.maxCalls) || !validCount(value.maxTokens) ||
      !finite(value.warnUSD) || value.warnUSD < 0) {
    throw new LimitError("invalid",
      say(ctx,
        "模型上限无效：调用数和 Token 数须为非负整数，USD 提醒阈值须为非负数。",
        "Invalid limits: calls and Tokens must be non-negative integers, and the USD warning threshold must be non-negative."))
  }
  return { maxCalls: value.maxCalls, maxTokens: value.maxTokens, warnUSD: value.warnUSD }
}

async function readConfig(ctx) {
  let raw
  try {
    raw = await ctx.read(CONFIG_KEY, null)
  } catch {
    throw new LimitError("invalid",
      say(ctx, "无法读取本项目模型上限；未假定为不限制。",
        "Could not read this project's model limits; they were not assumed unlimited."))
  }
  if (raw === null || raw === undefined) return blankConfig()
  if (!isRecord(raw)) {
    throw new LimitError("invalid",
      say(ctx, "本项目模型上限记录格式异常。", "This project's stored model limits are invalid."))
  }
  return validateConfig(ctx, raw)
}

function blankState() {
  return { version: VERSION, trees: [] }
}

async function readState(ctx) {
  let raw
  try {
    raw = await ctx.read(STATE_KEY, null)
  } catch {
    throw new LimitError("limit-state",
      say(ctx, "无法读取调用计数记录，未发送受调用上限约束的下一次模型调用。",
        "Could not read the call counter, so the next call under the configured call limit was not sent."))
  }
  if (raw === null || raw === undefined) return blankState()
  if (!isRecord(raw) || raw.version !== VERSION || !Array.isArray(raw.trees) || !raw.trees.every(tree =>
    isRecord(tree) && typeof tree.id === "string" && SESSION_ID.test(tree.id) &&
    validCount(tree.baselineCalls) && validCount(tree.admittedCalls) && validCount(tree.highWaterCalls) &&
    finite(tree.updatedAt))) {
    throw new LimitError("limit-state",
      say(ctx, "调用计数记录格式异常，未发送受调用上限约束的模型调用。",
        "The call counter is invalid, so the next call under the configured call limit was not sent."))
  }
  return raw
}

async function reserveCall(ctx, observation, limit) {
  return await serialized(`limits:${ctx.dir}:calls`, async () => {
    const state = await readState(ctx)
    let tree = state.trees.find(item => item?.id === observation.rootID)
    if (!tree) {
      if (state.trees.length >= MAX_TREES) {
        state.trees.sort((left, right) => (left?.updatedAt || 0) - (right?.updatedAt || 0))
        state.trees.splice(0, state.trees.length - MAX_TREES + 1)
      }
      tree = {
        id: observation.rootID,
        baselineCalls: observation.calls,
        admittedCalls: 0,
        highWaterCalls: observation.calls,
        updatedAt: Date.now(),
      }
      state.trees.push(tree)
    }
    const before = Math.max(observation.calls, tree.highWaterCalls || 0,
      (tree.baselineCalls || 0) + (tree.admittedCalls || 0))
    if (before >= limit) return { allowed: false, effective: before }
    tree.admittedCalls += 1
    tree.highWaterCalls = before + 1
    tree.updatedAt = Date.now()
    try {
      await ctx.write(STATE_KEY, state)
    } catch {
      throw new LimitError("limit-state", both(
        "无法保存本次调用准入计数，未发送下一次模型调用。",
        "The call admission counter could not be saved, so the next model call was not sent.",
      ))
    }
    return {
      allowed: true,
      effective: Math.max(observation.calls, tree.highWaterCalls, tree.baselineCalls + tree.admittedCalls),
    }
  })
}

function usageUnavailable(ctx) {
  return new LimitError("usage-unavailable", both(
    "无法读取本机会话的用量回执，未发送受上限约束的下一次模型调用；上限未关闭。",
    "Local session usage receipts could not be read, so the next guarded call was not sent; the limits remain enabled.",
  ))
}

export async function check(ctx, caller) {
  if (!ctx || typeof ctx.read !== "function" || typeof ctx.write !== "function") {
    throw new LimitError("invalid", both("模型上限检查缺少项目上下文。", "The limits check has no project context."))
  }
  const config = await readConfig(ctx)
  const guardCalls = config.maxCalls > 0
  const guardTokens = config.maxTokens > 0
  const warn = config.warnUSD > 0
  if (!guardCalls && !guardTokens && !warn) {
    return { allowed: true, scope: SCOPE, observed: null }
  }
  const sessionID = typeof caller?.sessionID === "string" ? caller.sessionID : ""
  if (!SESSION_ID.test(sessionID)) {
    throw new LimitError("invalid", both("模型调用归属的会话标识无效。", "The session identity for this model call is invalid."))
  }
  let observation
  try {
    observation = await observeTree(ctx, sessionID)
    if (typeof ctx.assertCurrent === "function") await ctx.assertCurrent()
  } catch {
    if (guardCalls || guardTokens) throw usageUnavailable(ctx)
    return {
      allowed: true,
      scope: SCOPE,
      observed: null,
      warning: say(ctx,
        "已设置费用提醒阈值，但本机会话用量回执暂时不可核实；未据此阻断或宣称费用安全。",
        "A cost warning threshold is set, but local session usage receipts cannot currently be verified; nothing was blocked and cost safety is not claimed."),
    }
  }
  if (guardTokens && observation.tokens === null) {
    throw new LimitError("tokens-unknown", both(
      "已设置 Token 上限，但本会话树的部分模型回执缺少可靠 Token 计数，无法确认已观测总量；未发送下一次调用。",
      "A Token limit is configured, but some model receipts in this session tree lack reliable Token counts, so the observed total cannot be verified; the next call was not sent.",
    ))
  }
  if (guardTokens && observation.tokens >= config.maxTokens) {
    throw new LimitError("tokens-limit", both(
      `本会话树已观测 ${observation.tokens} Token，达到上限 ${config.maxTokens}；未发送下一次调用。`,
      `${observation.tokens} Tokens have been observed in this session tree, reaching the limit of ${config.maxTokens}; the next call was not sent.`,
    ))
  }
  let effectiveCalls = observation.calls
  if (guardCalls) {
    const reservation = await reserveCall(ctx, observation, config.maxCalls)
    if (!reservation.allowed) {
      throw new LimitError("calls-limit", both(
        `本会话树已观测或已准入 ${reservation.effective} 次模型调用，达到上限 ${config.maxCalls}；未发送下一次调用。`,
        `${reservation.effective} model calls have been observed or admitted in this session tree, reaching the limit of ${config.maxCalls}; the next call was not sent.`,
      ))
    }
    effectiveCalls = reservation.effective
  }
  const result = {
    allowed: true,
    scope: SCOPE,
    observed: {
      rootSessionID: observation.rootID,
      calls: effectiveCalls,
      receiptsObservedCalls: observation.calls,
      tokens: observation.tokens,
      estimatedUSD: observation.estimatedUSD,
      sessions: observation.sessions,
      workers: observation.workers,
    },
  }
  if (warn && observation.estimatedUSD !== null && observation.estimatedUSD >= config.warnUSD) {
    result.warning = say(ctx,
      `本会话树已观测估算费用约 $${observation.estimatedUSD.toFixed(4)}，达到提醒阈值 $${config.warnUSD}。这只是提醒，不是硬金额上限，仍可能继续产生费用。`,
      `Observed estimated cost for this session tree is about $${observation.estimatedUSD.toFixed(4)}, reaching the warning threshold of $${config.warnUSD}. This is a warning only, not a hard spending cap; charges may continue.`)
  }
  return result
}

export async function handle(action, payload, ctx) {
  if (!ctx || typeof ctx.read !== "function" || typeof ctx.write !== "function") {
    throw new LimitError("invalid", say(ctx, "运行上下文不完整。", "Runtime context is incomplete."))
  }
  if (action === "limits.get") return await readConfig(ctx)
  if (action === "limits.save") {
    const value = validateConfig(ctx, payload)
    return serialized(`limits:${ctx.dir}:config`, async () => {
      const old = await readConfig(ctx)
      const increased = Object.keys(value).filter(key => old[key] > 0 && (!value[key] || value[key] > old[key]))
      if (increased.length) {
        const labels = {maxCalls:say(ctx,"调用次数","Calls"),maxTokens:"Token",warnUSD:say(ctx,"费用提醒 (USD)","Cost warning (USD)")}
        const changes = increased.map(key => labels[key] + ": " + old[key] + " → " + (value[key] || say(ctx,"关闭","Off")))
        const approved = await ctx.confirm?.(say(ctx,"放宽本项目的用量限制？","Relax usage limits for this project?"),
          [...changes, say(ctx,"可能增加后续调用和费用。已有用量不会清零。","Future usage and cost may increase. This does not reset earlier usage.")].join("\n"))
        if (!approved) throw new LimitError("cancelled",say(ctx,"已取消，原限制不变。","Cancelled. Previous limits are unchanged."))
      }
      await ctx.assertCurrent?.()
      await ctx.write(CONFIG_KEY, { version: VERSION, ...value })
      return value
    })
  }
  throw new LimitError("unsupported",
    say(ctx, `不支持的操作：${String(action)}`, `Unsupported action: ${String(action)}`))
}
