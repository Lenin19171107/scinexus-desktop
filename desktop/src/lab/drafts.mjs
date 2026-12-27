import { createHash, randomUUID } from "node:crypto"
import { ROLE_SET, normalizeRelativePath } from "../center/research-store.mjs"
import { handle as ledgerHandle, snapshot as ledgerSnapshot } from "./ledger.mjs"

const KEY = "drafts-state"
const VERSION = 1
const MAX_DRAFTS = 500
const MAX_TEXT = 50_000
const MAX_LOCATOR = 2_000
const MAX_ID = 200
const MAX_RUN = 200
const MAX_FILES = 500
const KINDS = new Set(["claim", "brief", "memory", "note"])
const STATUSES = new Set(["pending", "accepted", "rejected", "stale"])
const NOTE_KINDS = new Set(["counter", "limit", "question"])
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/
const STORE_LOCKS = new Map()
const DRAFT_LOCKS = new Map()
const ACTIVE = new Set()

class DraftError extends Error {
  constructor(code, zh, en, zhFirst = true) {
    super(zhFirst ? zh : en)
    this.name = "DraftError"
    this.code = code
  }
}

const isObject = value => Boolean(value) && typeof value === "object" && !Array.isArray(value)
const zhFirst = ctx => ctx?.zh !== false
const say = (ctx, zh, en) => zhFirst(ctx) ? zh : en
const fail = (ctx, code, zh, en) => new DraftError(code, zh, en, zhFirst(ctx))

function assertContext(ctx) {
  if (!ctx || typeof ctx.read !== "function" || typeof ctx.write !== "function" ||
      typeof ctx.dir !== "string" || typeof ctx.root !== "string") {
    throw new Error(say(ctx, "运行上下文不完整。", "Runtime context is incomplete."))
  }
}

async function assertCurrent(ctx) {
  if (typeof ctx.assertCurrent === "function") await ctx.assertCurrent()
}

function serialized(key, operation) {
  const previous = STORE_LOCKS.get(key) ?? Promise.resolve()
  const run = previous.catch(() => {}).then(operation)
  const tail = run.catch(() => {})
  STORE_LOCKS.set(key, tail)
  return run.finally(() => {
    if (STORE_LOCKS.get(key) === tail) STORE_LOCKS.delete(key)
  })
}

function onlyOne(key, operation) {
  const previous = DRAFT_LOCKS.get(key) ?? Promise.resolve()
  const run = previous.catch(() => {}).then(operation)
  const tail = run.catch(() => {})
  DRAFT_LOCKS.set(key, tail)
  return run.finally(() => {
    if (DRAFT_LOCKS.get(key) === tail) DRAFT_LOCKS.delete(key)
  })
}

function canonical(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value)
  if (typeof value === "number") return Number.isFinite(value) ? JSON.stringify(value) : "null"
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (!isObject(value)) return "null"
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`
}

const sha256 = value => createHash("sha256").update(value).digest("hex")
const excerpt = (value, length = 72) => {
  const compact = value.replace(/\s+/g, " ").trim()
  return compact.length > length ? `${compact.slice(0, length - 1)}…` : compact
}

function textOf(ctx, value, zhName, enName, { allowEmpty = true, max = MAX_TEXT } = {}) {
  if (typeof value !== "string") {
    throw fail(ctx, "invalid", `参数无效：${zhName}必须是文本。`, `Invalid ${enName}: text is required.`)
  }
  if (value.length > max || CONTROL.test(value)) {
    throw fail(ctx, "invalid", `参数无效：${zhName}过长或包含控制字符。`,
      `Invalid ${enName}: text is too long or contains a control character.`)
  }
  const clean = value.replace(/\r\n?/g, "\n")
  if (!allowEmpty && !clean.trim()) {
    throw fail(ctx, "invalid", `参数无效：${zhName}不能为空。`, `Invalid ${enName}: text cannot be empty.`)
  }
  return clean
}

function idOf(ctx, value, zhName, enName) {
  if (typeof value !== "string" || !value.trim() || value.length > MAX_ID || CONTROL.test(value)) {
    throw fail(ctx, "invalid", `参数无效：${zhName}不正确。`, `Invalid ${enName}.`)
  }
  return value.trim()
}

function runOf(ctx, value) {
  if (value === undefined || value === null) return ""
  if (typeof value !== "string" || value.length > MAX_RUN || CONTROL.test(value)) {
    throw fail(ctx, "invalid", "参数无效：运行标识不正确。", "Invalid run ID.")
  }
  return value.trim()
}

function normalizeFiles(ctx, value) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MAX_FILES) {
    throw fail(ctx, "invalid", `参数无效：依据列表必须是最多 ${MAX_FILES} 项的数组。`,
      `Invalid evidence list; at most ${MAX_FILES} references are allowed.`)
  }
  return value.map((file, index) => {
    if (!isObject(file)) {
      throw fail(ctx, "invalid", `参数无效：第 ${index + 1} 项依据格式不正确。`,
        `Invalid evidence reference at position ${index + 1}.`)
    }
    let pathValue
    try {
      pathValue = normalizeRelativePath(file.path)
    } catch (error) {
      throw fail(ctx, "invalid-path",
        error?.zh || "参数无效：依据路径不正确。", error?.en || "Invalid evidence path.")
    }
    if (!ROLE_SET.has(file.role)) {
      throw fail(ctx, "invalid-role", "文件角色无效：只能是 input、script、output、log 或 source。",
        "Invalid file role: use input, script, output, log, or source.")
    }
    if (file.repin !== undefined && typeof file.repin !== "boolean") {
      throw fail(ctx, "invalid", "参数无效：repin 必须是布尔值。", "Invalid repin flag; a boolean is required.")
    }
    return {
      path: pathValue,
      role: file.role,
      locator: textOf(ctx, file.locator ?? "", "依据定位", "evidence locator", { max: MAX_LOCATOR }),
      repin: file.repin === true,
    }
  })
}

function normalizePayload(ctx, kind, payload) {
  if (!KINDS.has(kind)) {
    throw fail(ctx, "invalid-kind", "只支持结论、简报、记忆或备注草稿。",
      "Only claim, brief, memory, and note drafts are supported.")
  }
  if (!isObject(payload)) {
    throw fail(ctx, "invalid", "参数无效：草稿载荷必须是对象。", "Invalid draft payload.")
  }
  if (kind === "claim") {
    return {
      claim: textOf(ctx, payload.claim, "结论正文", "claim text", { allowEmpty: false }),
      method: textOf(ctx, payload.method ?? "", "方法", "method"),
      limitations: textOf(ctx, payload.limitations ?? "", "局限与待核实项", "limitations"),
      files: normalizeFiles(ctx, payload.files),
    }
  }
  if (kind === "brief") {
    return {
      goal: textOf(ctx, payload.goal, "研究目标", "research goal"),
      environment: textOf(ctx, payload.environment, "环境", "environment"),
      next: textOf(ctx, payload.next, "下一步", "next steps"),
    }
  }
  if (kind === "memory") {
    return {
      id: idOf(ctx, payload.id, "结论标识", "claim ID"),
      text: textOf(ctx, payload.text, "项目记忆", "project memory", { allowEmpty: false }),
    }
  }
  if (payload.kind === "author") {
    throw fail(ctx, "author-check-forbidden",
      "草稿不能提交作者自检；作者核对只能由用户本人完成。",
      "A draft cannot submit an author check. Only the user can mark an author check.")
  }
  if (!NOTE_KINDS.has(payload.kind)) {
    throw fail(ctx, "invalid-kind", "备注草稿只支持反例、适用限制或未决问题。",
      "A note draft must be counter, limit, or question.")
  }
  return {
    id: idOf(ctx, payload.id, "结论标识", "claim ID"),
    kind: payload.kind,
    text: textOf(ctx, payload.text, "备注正文", "note text", { allowEmpty: false }),
  }
}

function describeDraft(ctx, draft) {
  const zh = zhFirst(ctx)
  const payload = draft.payload
  if (draft.kind === "claim") {
    const lines = [payload.claim]
    if (payload.method) lines.push(zh ? `方法：${payload.method}` : `Method: ${payload.method}`)
    if (payload.limitations) lines.push(zh ? `局限与待核实项：${payload.limitations}` : `Limitations: ${payload.limitations}`)
    if (payload.files.length) {
      lines.push((zh ? "依据：" : "Evidence: ") + payload.files.map(file =>
        file.path + " [" + file.role + (file.locator ? " · " + file.locator : "") + "]").join(zh ? "；" : "; "))
    }
    return {
      title: (zh ? "结论草稿" : "Claim draft") + " · " + excerpt(payload.claim),
      text: lines.join("\n"),
    }
  }
  if (draft.kind === "brief") {
    return {
      title: (zh ? "研究简报草稿" : "Research brief draft") + " · " +
        excerpt(payload.goal || payload.next || payload.environment || (zh ? "未填写" : "Empty")),
      text: zh
        ? `目标：${payload.goal}\n环境：${payload.environment}\n下一步：${payload.next}`
        : `Goal: ${payload.goal}\nEnvironment: ${payload.environment}\nNext: ${payload.next}`,
    }
  }
  if (draft.kind === "memory") {
    return {
      title: (zh ? "项目记忆草稿" : "Project memory draft") + " · " + excerpt(payload.text),
      text: payload.text,
    }
  }
  const label = zh
    ? { counter: "反例草稿", limit: "适用限制草稿", question: "未决问题草稿" }[payload.kind]
    : { counter: "Counterexample draft", limit: "Limitation draft", question: "Open question draft" }[payload.kind]
  return { title: label + " · " + excerpt(payload.text), text: payload.text }
}

function publicDraft(ctx, draft) {
  const { title, text } = describeDraft(ctx, draft)
  return {
    id: draft.id,
    kind: draft.kind,
    title,
    text,
    createdAt: draft.createdAt,
    status: draft.status,
    runId: draft.runId,
  }
}

function blankStore() {
  return { version: VERSION, drafts: [] }
}

function validDraft(draft) {
  return isObject(draft) && typeof draft.id === "string" && draft.id.startsWith("draft_") &&
    KINDS.has(draft.kind) && typeof draft.runId === "string" && isObject(draft.payload) &&
    Number.isFinite(draft.createdAt) && STATUSES.has(draft.status) &&
    Number.isSafeInteger(draft.baseSeq) && draft.baseSeq >= 0 &&
    typeof draft.fingerprint === "string" && /^[a-f0-9]{64}$/.test(draft.fingerprint) &&
    (draft.targetRevision === null || draft.targetRevision === undefined ||
      (Number.isSafeInteger(draft.targetRevision) && draft.targetRevision >= 1))
}

async function readStore(ctx) {
  let raw
  try {
    raw = await ctx.read(KEY, null)
  } catch (error) {
    if (error instanceof SyntaxError) throw fail(ctx, "drafts-corrupt",
      "本机草稿记录格式异常，未覆盖。", "The local draft store is invalid and was not overwritten.")
    throw error
  }
  if (raw === null || raw === undefined) return blankStore()
  if (!isObject(raw) || raw.version !== VERSION || !Array.isArray(raw.drafts) || !raw.drafts.every(validDraft)) {
    throw fail(ctx, "drafts-corrupt",
      "本机草稿记录格式异常，未覆盖。", "The local draft store is invalid and was not overwritten.")
  }
  return raw
}

function fileSignature(files) {
  return files.map(file => [file.path, file.role, file.locator ?? ""]).sort((left, right) =>
    left.join("\0").localeCompare(right.join("\0")))
}

function duplicateReason(draft, snapshot) {
  const payload = draft.payload
  if (draft.kind === "brief") {
    return snapshot.brief.goal === payload.goal && snapshot.brief.environment === payload.environment &&
      snapshot.brief.next === payload.next ? "duplicate" : null
  }
  if (draft.kind === "claim") {
    const wanted = JSON.stringify(fileSignature(payload.files))
    return snapshot.claims.some(claim => !claim.withdrawn && claim.claim === payload.claim &&
      claim.method === payload.method && claim.limitations === payload.limitations &&
      JSON.stringify(fileSignature(claim.files)) === wanted) ? "duplicate" : null
  }
  const claim = snapshot.claims.find(item => item.id === payload.id)
  if (!claim) return "target"
  if (claim.withdrawn) return "withdrawn"
  if (claim.revision !== draft.targetRevision) return "target"
  if (draft.kind === "note") {
    return claim.notes.some(note => note.kind === payload.kind && note.text === payload.text) ? "duplicate" : null
  }
  return snapshot.memories.some(memory => memory.active && memory.claimId === payload.id &&
    memory.revision === claim.revision && memory.text === payload.text) ? "duplicate" : null
}

function freshnessProblem(draft, snapshot) {
  if (draft.status !== "pending") return null
  if (snapshot.seq !== draft.baseSeq) return { code: "changed" }
  const duplicate = duplicateReason(draft, snapshot)
  return duplicate ? { code: duplicate } : null
}

function markStale(draft, problem, now = Date.now()) {
  draft.status = "stale"
  draft.staleReason = problem.code
  draft.decidedAt = now
}

function staleError(ctx, code) {
  const zh = {
    changed: "草稿拟定后研究记录已变化（即使只修改了简报，结论草稿也需重新确认）。草稿已标为过期，未写入；请核对后重新提交并确认。",
    target: "草稿指向的结论或版本已变化。草稿已标为过期，未写入；请重新确认。",
    withdrawn: "草稿指向的结论已撤回，不能采纳。草稿已标为过期。",
    duplicate: "相同内容已经存在，草稿未重复写入，已标为过期。如仍需要，请核对当前记录后重新提交并确认。",
  }
  const en = {
    changed: "The research record changed after this draft was proposed. Even a brief-only edit requires a claim draft to be reconfirmed. The draft is stale and nothing was written; review and propose again.",
    target: "The claim or version targeted by this draft changed. It is stale and nothing was written; confirm again.",
    withdrawn: "The target claim was withdrawn, so the draft cannot be accepted. It is marked stale.",
    duplicate: "The same content already exists. Nothing was written again and the draft is stale; review the current record before proposing again.",
  }
  return fail(ctx, code === "duplicate" ? "draft-duplicate" : "confirmation-stale",
    zh[code] || zh.changed, en[code] || en.changed)
}

function targetClaim(snapshot, id) {
  return snapshot.claims.find(claim => claim.id === id)
}

function prune(store) {
  while (store.drafts.length >= MAX_DRAFTS) {
    const index = store.drafts.findIndex(draft => draft.status !== "pending")
    if (index < 0) return false
    store.drafts.splice(index, 1)
  }
  return true
}

export async function propose(ctx, input = {}) {
  assertContext(ctx)
  await assertCurrent(ctx)
  const kind = input?.kind
  const payload = normalizePayload(ctx, kind, input?.payload)
  const runId = runOf(ctx, input?.runId)
  const snapshot = await ledgerSnapshot(ctx)
  let targetRevision = null
  if (kind === "memory" || kind === "note") {
    const claim = targetClaim(snapshot, payload.id)
    if (!claim || claim.withdrawn) {
      throw fail(ctx, "target-unavailable",
        "找不到可用的目标结论；已撤回或不存在的结论不能接收草稿。",
        "The target claim is missing or withdrawn and cannot receive this draft.")
    }
    targetRevision = claim.revision
  }
  const fingerprint = sha256(canonical({ kind, payload }))
  return await serialized(`drafts:${ctx.dir}:store`, async () => {
    const store = await readStore(ctx)
    const existing = store.drafts.find(draft => draft.fingerprint === fingerprint &&
      (draft.status === "pending" || (runId && draft.runId === runId)))
    if (existing) {
      if (existing.status === "pending" && !ACTIVE.has(`${ctx.dir}\0${existing.id}`)) {
        const problem = freshnessProblem(existing, snapshot)
        if (problem) {
          markStale(existing, problem)
          await ctx.write(KEY, store)
        }
      }
      return { id: existing.id, status: existing.status }
    }
    if (!prune(store)) {
      throw fail(ctx, "limit", "待决定草稿已达上限，请先处理已有草稿。",
        "Too many pending drafts. Decide some before proposing more.")
    }
    const draft = {
      id: `draft_${randomUUID()}`,
      kind,
      runId,
      payload,
      createdAt: Date.now(),
      status: "pending",
      baseSeq: snapshot.seq,
      targetRevision,
      fingerprint,
    }
    const problem = freshnessProblem(draft, snapshot)
    if (problem) markStale(draft, problem)
    store.drafts.push(draft)
    await ctx.write(KEY, store)
    return { id: draft.id, status: draft.status }
  })
}

async function listDrafts(ctx) {
  await assertCurrent(ctx)
  const snapshot = await ledgerSnapshot(ctx)
  return await serialized(`drafts:${ctx.dir}:store`, async () => {
    const store = await readStore(ctx)
    let changed = false
    for (const draft of store.drafts) {
      if (draft.status !== "pending" || ACTIVE.has(`${ctx.dir}\0${draft.id}`)) continue
      const problem = freshnessProblem(draft, snapshot)
      if (!problem) continue
      markStale(draft, problem)
      changed = true
    }
    if (changed) await ctx.write(KEY, store)
    return store.drafts.map(draft => publicDraft(ctx, draft))
  })
}

function ledgerPayload(draft) {
  const payload = draft.payload
  const expectedSeq = draft.baseSeq
  const commandId = `draft-accept-${draft.id}`
  if (draft.kind === "claim") {
    return ["ledger.saveClaim", {
      claim: payload.claim,
      method: payload.method,
      limitations: payload.limitations,
      files: payload.files,
      expectedSeq,
      commandId,
    }]
  }
  if (draft.kind === "brief") {
    return ["ledger.saveBrief", {
      goal: payload.goal,
      environment: payload.environment,
      next: payload.next,
      expectedSeq,
      commandId,
    }]
  }
  if (draft.kind === "memory") {
    return ["ledger.remember", { id: payload.id, text: payload.text, expectedSeq, commandId }]
  }
  return ["ledger.note", {
    id: payload.id,
    kind: payload.kind,
    text: payload.text,
    expectedSeq,
    commandId,
  }]
}

async function decide(ctx, payload) {
  const id = idOf(ctx, payload?.id, "草稿标识", "draft ID")
  if (typeof payload?.accept !== "boolean") {
    throw fail(ctx, "invalid", "参数无效：必须明确选择采纳或拒绝。", "Choose explicitly whether to accept or reject.")
  }
  const accept = payload.accept
  return await onlyOne(`drafts:${ctx.dir}:${id}`, async () => {
    if (!accept) {
      return await serialized(`drafts:${ctx.dir}:store`, async () => {
        const store = await readStore(ctx)
        const draft = store.drafts.find(item => item.id === id)
        if (!draft) throw fail(ctx, "not-found", "未找到当前项目的这份草稿。", "Draft not found in this project.")
        if (draft.status === "accepted") {
          throw fail(ctx, "draft-decided", "草稿已经采纳，不能再拒绝。", "This draft was already accepted and cannot be rejected.")
        }
        if (draft.status === "rejected") return true
        draft.status = "rejected"
        draft.decidedAt = Date.now()
        await ctx.write(KEY, store)
        return true
      })
    }
    const snapshot = await ledgerSnapshot(ctx)
    const activeKey = `${ctx.dir}\0${id}`
    const prepared = await serialized(`drafts:${ctx.dir}:store`, async () => {
      const store = await readStore(ctx)
      const draft = store.drafts.find(item => item.id === id)
      if (!draft) throw fail(ctx, "not-found", "未找到当前项目的这份草稿。", "Draft not found in this project.")
      if (draft.status === "accepted") return { finished: true }
      if (draft.status === "rejected") {
        throw fail(ctx, "draft-decided", "草稿已被拒绝，不能采纳。",
          "This draft was rejected and cannot be accepted.")
      }
      if (draft.status === "stale") throw staleError(ctx, draft.staleReason || "changed")
      const problem = freshnessProblem(draft, snapshot)
      if (problem) {
        markStale(draft, problem)
        await ctx.write(KEY, store)
        return { stale: problem.code }
      }
      if (draft.kind === "note" && draft.payload.kind === "author") {
        markStale(draft, { code: "target" })
        await ctx.write(KEY, store)
        throw fail(ctx, "author-check-forbidden",
          "模型不能替用户作作者核对。", "A model cannot make the user's author check.")
      }
      return { draft: structuredClone(draft) }
    })
    if (prepared.finished) return true
    if (prepared.stale) throw staleError(ctx, prepared.stale)
    ACTIVE.add(activeKey)
    try {
      let result
      try {
        const [action, request] = ledgerPayload(prepared.draft)
        result = await ledgerHandle(action, request, ctx)
      } catch (error) {
        if (error?.code === "conflict" || error?.code === "not-found") {
          const reason = error.code === "not-found" ? "target" : "changed"
          await serialized(`drafts:${ctx.dir}:store`, async () => {
            const store = await readStore(ctx)
            const draft = store.drafts.find(item => item.id === id)
            if (draft?.status === "pending") {
              markStale(draft, { code: reason })
              await ctx.write(KEY, store)
            }
          })
          throw staleError(ctx, reason)
        }
        throw error
      }
      await serialized(`drafts:${ctx.dir}:store`, async () => {
        const store = await readStore(ctx)
        const draft = store.drafts.find(item => item.id === id)
        if (!draft) return
        if (draft.status === "pending" || draft.status === "accepted") {
          draft.status = "accepted"
          draft.decidedAt = draft.decidedAt ?? Date.now()
          draft.appliedSeq = result?.seq
          draft.appliedId = result?.id
          await ctx.write(KEY, store)
        }
      })
      return true
    } finally {
      ACTIVE.delete(activeKey)
    }
  })
}

export async function handle(action, payload, ctx) {
  assertContext(ctx)
  await assertCurrent(ctx)
  if (action === "relay.drafts") return await listDrafts(ctx)
  if (action === "relay.decide") return await decide(ctx, isObject(payload) ? payload : {})
  throw fail(ctx, "unsupported", `不支持的操作：${String(action)}`, `Unsupported action: ${String(action)}`)
}
