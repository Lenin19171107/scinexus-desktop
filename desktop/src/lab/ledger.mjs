import { createHash, randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"
import {
  ROLE_SET,
  defaultRecord,
  isPathInside,
  normalizeRelativePath,
  readSavedProject,
  resolveStateDir,
} from "../center/research-store.mjs"

const STATE_KEY = "ledger-state"
const STATE_VERSION = 1
const MAX_TEXT = 50_000
const MAX_LOCATOR = 2_000
const MAX_ID = 200
const MAX_FILES = 500
const MAX_NOTES = 2_000
const MAX_CLAIMS = 5_000
const MAX_REVISIONS = 2_000
const MAX_MEMORIES = 5_000
const MAX_COMMANDS = 5_000
const MAX_HASH_BYTES = 128 * 1024 * 1024
const HASH_CHUNK = 1024 * 1024
const NOTE_KINDS = new Set(["counter", "limit", "question", "author"])
const EVIDENCE_STATUSES = new Set(["changed", "verified", "missing", "unavailable", "unverified"])
const CONTROL_CHARACTER = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/
const DIGEST = /^(?:[a-f0-9]{64})?$/
const queues = new Map()
const inFlight = new Map()

class LedgerError extends Error {
  constructor(code, zh, en, zhFirst = true) {
    super(zhFirst ? zh : en)
    this.name = "LedgerError"
    this.code = code
    this.zh = zh
    this.en = en
  }
}

const zhFirst = ctx => ctx?.zh !== false
const say = (ctx, zh, en) => zhFirst(ctx) ? zh : en
const fail = (ctx, code, zh, en) => new LedgerError(code, zh, en, zhFirst(ctx))
const corrupt = ctx => fail(
  ctx,
  "ledger-corrupt",
  "本机研究账本格式异常。未覆盖原数据；请先备份，再从有效副本恢复。",
  "The local research ledger is invalid. Nothing was overwritten; back it up before restoring a valid copy.",
)
const isObject = value => Boolean(value) && typeof value === "object" && !Array.isArray(value)
const finite = value => typeof value === "number" && Number.isFinite(value)
const sha256 = value => createHash("sha256").update(value).digest("hex")

function canonical(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value)
  if (typeof value === "number") return Number.isFinite(value) ? JSON.stringify(value) : "null"
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (!isObject(value)) return "null"
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`
}

function blankState() {
  return {
    version: STATE_VERSION,
    seq: 0,
    migrated: false,
    briefRevisions: [],
    claims: [],
    memories: [],
    commands: [],
    migration: null,
  }
}

function validStoredEvidence(file) {
  if (!isObject(file) || typeof file.path !== "string" || typeof file.locator !== "string" ||
      !ROLE_SET.has(file.role) || !EVIDENCE_STATUSES.has(file.status) ||
      typeof file.digest !== "string" || !DIGEST.test(file.digest)) return false
  try {
    if (normalizeRelativePath(file.path) !== file.path) return false
  } catch {
    return false
  }
  if (file.size !== undefined && (!Number.isSafeInteger(file.size) || file.size < 0)) return false
  if (file.modified !== undefined && typeof file.modified !== "string") return false
  return true
}

function validateState(raw, ctx) {
  if (raw === null || raw === undefined) return blankState()
  if (!isObject(raw) || raw.version !== STATE_VERSION || !Number.isSafeInteger(raw.seq) || raw.seq < 0 ||
      typeof raw.migrated !== "boolean" || !Array.isArray(raw.briefRevisions) || !Array.isArray(raw.claims) ||
      !Array.isArray(raw.memories) || !Array.isArray(raw.commands) ||
      (raw.migration !== null && !isObject(raw.migration))) throw corrupt(ctx)
  let briefRevision = 0
  for (const item of raw.briefRevisions) {
    if (!isObject(item) || item.revision !== briefRevision + 1 || typeof item.goal !== "string" ||
        typeof item.environment !== "string" || typeof item.next !== "string" || !finite(item.createdAt)) {
      throw corrupt(ctx)
    }
    briefRevision = item.revision
  }
  const claimIDs = new Set()
  for (const claim of raw.claims) {
    if (!isObject(claim) || typeof claim.id !== "string" || !claim.id || claimIDs.has(claim.id) ||
        !Array.isArray(claim.revisions) || !claim.revisions.length || !Array.isArray(claim.notes) ||
        !Array.isArray(claim.withdrawals)) throw corrupt(ctx)
    claimIDs.add(claim.id)
    let previous = 0
    for (const revision of claim.revisions) {
      if (!isObject(revision) || revision.revision !== previous + 1 || typeof revision.claim !== "string" ||
          typeof revision.method !== "string" || typeof revision.limitations !== "string" ||
          !Array.isArray(revision.files) || !finite(revision.createdAt) ||
          !revision.files.every(validStoredEvidence)) throw corrupt(ctx)
      previous = revision.revision
    }
    for (const note of claim.notes) {
      if (!isObject(note) || !Number.isSafeInteger(note.revision) || note.revision < 1 ||
          note.revision > previous || !NOTE_KINDS.has(note.kind) || typeof note.text !== "string" ||
          !finite(note.at)) throw corrupt(ctx)
    }
    for (const withdrawal of claim.withdrawals) {
      if (!isObject(withdrawal) || !Number.isSafeInteger(withdrawal.revision) ||
          withdrawal.revision < 1 || withdrawal.revision > previous || !finite(withdrawal.at)) {
        throw corrupt(ctx)
      }
    }
  }
  const memoryIDs = new Set()
  for (const memory of raw.memories) {
    if (!isObject(memory) || typeof memory.id !== "string" || !memory.id || memoryIDs.has(memory.id) ||
        typeof memory.claimId !== "string" || !Number.isSafeInteger(memory.revision) || memory.revision < 1 ||
        typeof memory.text !== "string" || typeof memory.active !== "boolean" ||
        typeof memory.basis !== "string" || !finite(memory.createdAt)) throw corrupt(ctx)
    memoryIDs.add(memory.id)
  }
  for (const command of raw.commands) {
    if (!isObject(command) || typeof command.id !== "string" || typeof command.fingerprint !== "string" ||
        !isObject(command.result)) throw corrupt(ctx)
  }
  if (raw.migrated && raw.migration === null) throw corrupt(ctx)
  if (raw.migration !== null &&
      (typeof raw.migration.sourceDigest !== "string" || !DIGEST.test(raw.migration.sourceDigest) ||
       !raw.migration.sourceDigest)) throw corrupt(ctx)
  return raw
}

async function loadState(ctx) {
  let raw
  try {
    raw = await ctx.read(STATE_KEY, null)
  } catch (error) {
    if (error instanceof SyntaxError) throw corrupt(ctx)
    throw error
  }
  return validateState(raw, ctx)
}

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
  const previous = queues.get(key) ?? Promise.resolve()
  const run = previous.catch(() => {}).then(operation)
  const tail = run.catch(() => {})
  queues.set(key, tail)
  return run.finally(() => {
    if (queues.get(key) === tail) queues.delete(key)
  })
}

function idOf(ctx, value, zhName, enName) {
  if (typeof value !== "string" || !value.trim() || value.length > MAX_ID || CONTROL_CHARACTER.test(value)) {
    throw fail(ctx, "invalid", `参数无效：${zhName}不正确。`, `Invalid ${enName}.`)
  }
  return value.trim()
}

function textOf(ctx, value, zhName, enName, options = {}) {
  const { allowEmpty = true, max = MAX_TEXT } = options
  if (typeof value !== "string") {
    throw fail(ctx, "invalid", `参数无效：${zhName}必须是文本。`, `Invalid ${enName}: text is required.`)
  }
  if (value.length > max || CONTROL_CHARACTER.test(value)) {
    throw fail(ctx, "invalid", `参数无效：${zhName}过长或包含控制字符。`,
      `Invalid ${enName}: text is too long or contains a control character.`)
  }
  const clean = value.replace(/\r\n?/g, "\n")
  if (!allowEmpty && !clean.trim()) {
    throw fail(ctx, "invalid", `参数无效：${zhName}不能为空。`, `Invalid ${enName}: text cannot be empty.`)
  }
  return clean
}

function relativeOf(ctx, value) {
  try {
    return normalizeRelativePath(value)
  } catch (error) {
    if (error && typeof error.code === "string" && typeof error.zh === "string") {
      throw fail(ctx, error.code, error.zh, error.en || error.zh)
    }
    throw fail(ctx, "invalid-path", "文件路径无效。", "Invalid file path.")
  }
}

function commandOf(ctx, payload) {
  const commandId = idOf(ctx, payload?.commandId, "命令标识", "command ID")
  const expectedSeq = payload?.expectedSeq
  if (!Number.isSafeInteger(expectedSeq) || expectedSeq < 0) {
    throw fail(ctx, "invalid", "参数无效：缺少预期的账本序号。", "Invalid expected ledger sequence.")
  }
  return { commandId, expectedSeq }
}

function mutationFingerprint(action, payload) {
  return sha256(canonical({ action, payload }))
}

function replayOf(state, commandId, fingerprint, ctx) {
  const found = state.commands.find(command => command.id === commandId)
  if (!found) return null
  if (found.fingerprint !== fingerprint) {
    throw fail(ctx, "conflict",
      "同一命令标识已用于不同内容；本次未写入，请刷新后重新提交。",
      "This command ID was already used for different content. Nothing was written; refresh and retry.")
  }
  return found.result
}

async function mutate(ctx, action, payload, argument, execute) {
  const { commandId, expectedSeq } = commandOf(ctx, payload)
  const fingerprint = mutationFingerprint(action, argument)
  const key = `${ctx.dir}\0${commandId}`
  const current = inFlight.get(key)
  if (current) {
    if (current.fingerprint !== fingerprint) {
      throw fail(ctx, "conflict",
        "同一命令标识正在用于不同内容；本次未写入。",
        "That command ID is already being used for different content. Nothing was written.")
    }
    return await current.promise
  }
  const promise = execute({ commandId, expectedSeq, fingerprint })
  const entry = { fingerprint, promise }
  inFlight.set(key, entry)
  const cleanup = () => { if (inFlight.get(key) === entry) inFlight.delete(key) }
  promise.then(cleanup, cleanup)
  return await promise
}

async function commit(ctx, commandId, expectedSeq, fingerprint, change) {
  return await serialized(`${ctx.dir}\0write`, async () => {
    await assertCurrent(ctx)
    const state = await loadState(ctx)
    const replay = replayOf(state, commandId, fingerprint, ctx)
    if (replay) return replay
    if (expectedSeq !== state.seq) {
      throw fail(ctx, "conflict",
        "研究账本已被另一处修改。本次未覆盖，请刷新核对后再提交。",
        "The ledger was changed elsewhere. Nothing was overwritten; refresh, compare and retry.")
    }
    const outcome = await change(state)
    if (outcome.changed !== false) state.seq += 1
    const result = outcome.id === undefined ? { seq: state.seq } : { seq: state.seq, id: outcome.id }
    outcome.finalize?.(result)
    state.commands.push({ id: commandId, fingerprint, result })
    if (state.commands.length > MAX_COMMANDS) state.commands.splice(0, state.commands.length - MAX_COMMANDS)
    await ctx.write(STATE_KEY, state)
    return result
  })
}

function publicEvidence(file) {
  const output = {
    path: file.path,
    role: file.role,
    digest: file.digest,
    status: file.status,
    locator: file.locator,
  }
  if (Number.isSafeInteger(file.size)) output.size = file.size
  if (typeof file.modified === "string") output.modified = file.modified
  return output
}

function evidenceOf(pathValue, role, locator, data = {}) {
  const evidence = {
    path: pathValue,
    role,
    digest: typeof data.digest === "string" ? data.digest : "",
    status: EVIDENCE_STATUSES.has(data.status) ? data.status : "unverified",
    locator,
  }
  if (Number.isSafeInteger(data.size) && data.size >= 0) evidence.size = data.size
  if (typeof data.modified === "string") evidence.modified = data.modified
  return evidence
}

async function metadataOf(root, relative) {
  const candidate = path.join(root, ...relative.split("/"))
  try {
    const real = await fs.realpath(candidate)
    if (!isPathInside(root, real)) return { kind: "missing" }
    const info = await fs.stat(real)
    if (!info.isFile()) return { kind: "missing" }
    return { kind: "file", real, size: info.size, modified: info.mtime.toISOString() }
  } catch (error) {
    return { kind: error?.code === "ENOENT" || error?.code === "ENOTDIR" ? "missing" : "unavailable" }
  }
}

async function projectEvidence(root, stored) {
  const meta = await metadataOf(root, stored.path)
  if (meta.kind === "missing") return publicEvidence({ ...stored, status: "missing" })
  if (meta.kind !== "file") return publicEvidence({ ...stored, status: "unavailable" })
  if (Number.isSafeInteger(stored.size) && typeof stored.modified === "string") {
    const changed = stored.size !== meta.size || stored.modified !== meta.modified
    return publicEvidence({
      ...stored,
      status: changed ? "changed" : stored.status,
      size: meta.size,
      modified: meta.modified,
    })
  }
  return publicEvidence({ ...stored, status: stored.status === "unavailable" ? "unavailable" : "unverified" })
}

async function hashEvidence(ctx, relative) {
  const meta = await metadataOf(ctx.root, relative)
  if (meta.kind === "missing") return { path: relative, digest: "", status: "missing" }
  if (meta.kind !== "file") return { path: relative, digest: "", status: "unavailable" }
  if (meta.size > MAX_HASH_BYTES) {
    return { path: relative, digest: "", status: "unavailable", size: meta.size, modified: meta.modified }
  }
  let real
  try {
    real = await ctx.file(relative)
  } catch {
    return { path: relative, digest: "", status: "unavailable", size: meta.size, modified: meta.modified }
  }
  if (!isPathInside(ctx.root, real)) {
    return { path: relative, digest: "", status: "unavailable", size: meta.size, modified: meta.modified }
  }
  let handle
  try {
    handle = await fs.open(real, "r")
    const first = await handle.stat()
    if (!first.isFile()) return { path: relative, digest: "", status: "missing" }
    const firstModified = first.mtime.toISOString()
    if (first.size > MAX_HASH_BYTES) {
      return { path: relative, digest: "", status: "unavailable", size: first.size, modified: firstModified }
    }
    const hash = createHash("sha256")
    const buffer = Buffer.allocUnsafe(HASH_CHUNK)
    let offset = 0
    while (true) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset)
      if (!bytesRead) break
      offset += bytesRead
      if (offset > MAX_HASH_BYTES) {
        return { path: relative, digest: "", status: "unavailable", size: offset, modified: firstModified }
      }
      hash.update(buffer.subarray(0, bytesRead))
    }
    const second = await handle.stat()
    const modified = second.mtime.toISOString()
    if (second.size !== first.size || second.mtimeMs !== first.mtimeMs || second.ino !== first.ino) {
      return { path: relative, digest: "", status: "unavailable", size: second.size, modified }
    }
    await assertCurrent(ctx)
    const digest = hash.digest("hex")
    return {
      path: relative,
      digest,
      status: "verified",
      size: second.size,
      modified,
    }
  } catch {
    return { path: relative, digest: "", status: "unavailable", size: meta.size, modified: meta.modified }
  } finally {
    await handle?.close().catch(() => {})
  }
}

function basisOf(files) {
  return sha256(canonical(files))
}

function notesFor(claim, revision) {
  return claim.notes.filter(note => note.revision === revision).map(note => ({
    text: note.text,
    kind: note.kind,
    at: note.at,
  }))
}

function withdrawnAt(claim, revision) {
  return claim.withdrawals.find(item => item.revision === revision)?.at ?? null
}

function publicClaim(claim, revision, files) {
  const stored = claim.revisions[revision - 1]
  const notes = notesFor(claim, revision)
  const withdrawn = claim.withdrawals.some(item => item.revision === revision)
  const updatedAt = Math.max(
    stored.createdAt,
    notes.reduce((latest, note) => Math.max(latest, note.at), 0),
    withdrawnAt(claim, revision) ?? 0,
  )
  return {
    id: claim.id,
    revision,
    claim: stored.claim,
    method: stored.method,
    limitations: stored.limitations,
    files: files ?? stored.files.map(publicEvidence),
    updatedAt,
    withdrawn,
    notes,
    authorChecked: !withdrawn && !files?.some(item => ["missing", "changed", "unavailable"].includes(item.status)) &&
      notes.some(note => note.kind === "author"),
  }
}

function briefOf(state) {
  const latest = state.briefRevisions.at(-1)
  return {
    goal: latest?.goal ?? "",
    environment: latest?.environment ?? "",
    next: latest?.next ?? "",
  }
}

function findClaim(state, id) {
  return state.claims.find(claim => claim.id === id)
}

function latestRevision(claim) {
  return claim.revisions.at(-1)
}

function isWithdrawn(claim, revision = claim.revisions.at(-1).revision) {
  return claim.withdrawals.some(item => item.revision === revision)
}

function invalidateMemories(state, claimId) {
  for (const memory of state.memories) {
    if (memory.claimId === claimId && memory.active) memory.active = false
  }
}

function confirmDetail(ctx, operations) {
  const separator = zhFirst(ctx) ? "：" : ": "
  const lines = operations.map(item =>
    `${item.repin ? say(ctx, "重新读取并固定", "Re-read and pin") : say(ctx, "新绑定并读取", "Bind and read")}${separator}${item.path}`)
  return lines.join("\n") + "\n\n" + say(
    ctx,
    "确认后只会读取并计算上述项目文件的 SHA-256 摘要，不会读取、上传或改动其他文件，也不会更改原文件。",
    "After confirmation, only these project files will be read to compute SHA-256 digests. Other files will not be read or uploaded, and original files will not be changed.",
  )
}

async function previewV1(ctx) {
  let saved
  try {
    saved = await readSavedProject(resolveStateDir(ctx), ctx.root)
  } catch (error) {
    if (error && typeof error.code === "string" && typeof error.zh === "string") {
      throw fail(ctx, error.code, error.zh, error.en || error.zh)
    }
    throw error
  }
  if (!saved.exists) return { exists: false, record: defaultRecord(), digest: "" }
  return { exists: true, record: saved.record, digest: sha256(saved.source) }
}

function normalizeSaveClaim(ctx, payload) {
  let id = null
  if (payload?.id !== undefined && payload?.id !== null && payload?.id !== "") {
    id = idOf(ctx, payload.id, "结论标识", "claim ID")
  }
  const claim = textOf(ctx, payload?.claim, "结论正文", "claim text", { allowEmpty: false })
  const method = textOf(ctx, payload?.method ?? "", "方法", "method")
  const limitations = textOf(ctx, payload?.limitations ?? "", "局限与待核实项", "limitations")
  if (!Array.isArray(payload?.files) || payload.files.length > MAX_FILES) {
    throw fail(ctx, "invalid", `参数无效：证据列表必须是最多 ${MAX_FILES} 项的数组。`,
      `Invalid evidence list; at most ${MAX_FILES} references are allowed.`)
  }
  const files = payload.files.map((file, index) => {
    if (!isObject(file)) {
      throw fail(ctx, "invalid", `参数无效：第 ${index + 1} 项证据格式不正确。`,
        `Invalid evidence reference at position ${index + 1}.`)
    }
    if (!ROLE_SET.has(file.role)) {
      throw fail(ctx, "invalid-role", "文件角色无效：只能是 input、script、output、log 或 source。",
        "Invalid file role: use input, script, output, log, or source.")
    }
    if (file.repin !== undefined && typeof file.repin !== "boolean") {
      throw fail(ctx, "invalid", "参数无效：repin 必须是布尔值。", "Invalid repin flag; a boolean is required.")
    }
    const locator = textOf(ctx, file.locator ?? "", "依据定位", "evidence locator", { max: MAX_LOCATOR })
    if (file.expectedDigest !== undefined && (typeof file.expectedDigest !== "string" ||
        !file.expectedDigest || !DIGEST.test(file.expectedDigest))) {
      throw fail(ctx, "invalid", "附件摘要无效。", "Invalid attachment digest.")
    }
    return {
      path: relativeOf(ctx, file.path),
      role: file.role,
      locator,
      ...(file.expectedDigest ? {expectedDigest: file.expectedDigest} : {}),
      repin: file.repin === true,
    }
  })
  return { id, claim, method, limitations, files }
}

function previousFiles(claim) {
  const map = new Map()
  if (!claim || !claim.revisions.length) return map
  for (const file of latestRevision(claim).files) {
    if (!map.has(file.path)) map.set(file.path, file)
  }
  return map
}

async function saveClaim(ctx, payload) {
  const input = normalizeSaveClaim(ctx, payload)
  return await mutate(ctx, "ledger.saveClaim", payload, input, async ({ commandId, expectedSeq, fingerprint }) => {
    const initial = await loadState(ctx)
    const replay = replayOf(initial, commandId, fingerprint, ctx)
    if (replay) return replay
    let initialClaim = null
    if (input.id) {
      initialClaim = findClaim(initial, input.id)
      if (!initialClaim) throw fail(ctx, "not-found", "未找到当前项目的相应结论。", "Claim not found in this project.")
      if (isWithdrawn(initialClaim)) {
        throw fail(ctx, "conflict", "该结论已撤回；请先恢复到新修订，再保存修改。",
          "This claim is withdrawn. Restore it to a new revision before editing.")
      }
    }
    if (!input.id && initial.claims.length >= MAX_CLAIMS) {
      throw fail(ctx, "limit", "结论数量已达本地账本上限。", "The local ledger has reached its claim limit.")
    }
    const oldFiles = previousFiles(initialClaim)
    const pending = []
    const seen = new Set()
    for (const file of input.files) {
      if (!file.repin && !file.expectedDigest && oldFiles.has(file.path)) continue
      if (seen.has(file.path)) continue
      seen.add(file.path)
      pending.push({ path: file.path, repin: oldFiles.has(file.path) })
    }
    const computed = new Map()
    if (pending.length) {
      const detail = confirmDetail(ctx, pending)
      const approved = typeof ctx.confirm === "function" && (await ctx.confirm(
        say(ctx, "读取并固定证据内容", "Read and pin evidence content"), detail,
      )) === true
      if (!approved) {
        throw fail(ctx, "cancelled", "未确认读取证据内容；本次未保存，也未读取文件。",
          "Content reading was not confirmed. Nothing was saved or read.")
      }
      await assertCurrent(ctx)
      for (const item of pending) {
        computed.set(item.path, await hashEvidence(ctx, item.path))
      }
      if (input.files.some(file => file.expectedDigest && file.expectedDigest !== computed.get(file.path)?.digest)) {
        throw fail(ctx, "source-changed", "PDF 已变化或无法核实，未绑定原页码。请在文献页重新核对。",
          "The PDF has changed or cannot be verified. Recheck the page in Library before linking it.")
      }
      await assertCurrent(ctx)
    }
    return await commit(ctx, commandId, expectedSeq, fingerprint, async state => {
      const now = Date.now()
      let claim = input.id ? findClaim(state, input.id) : null
      if (input.id && !claim) throw fail(ctx, "not-found", "未找到当前项目的相应结论。", "Claim not found in this project.")
      if (claim && isWithdrawn(claim)) {
        throw fail(ctx, "conflict", "该结论已撤回；请先恢复到新修订，再保存修改。",
          "This claim is withdrawn. Restore it to a new revision before editing.")
      }
      if (!claim) {
        claim = { id: `claim_${randomUUID()}`, revisions: [], notes: [], withdrawals: [] }
        state.claims.push(claim)
      }
      const previous = previousFiles(claim)
      const files = input.files.map(file => {
        if (computed.has(file.path)) {
          return evidenceOf(file.path, file.role, file.locator, computed.get(file.path))
        }
        const old = previous.get(file.path)
        return evidenceOf(file.path, file.role, file.locator, old)
      })
      const revision = (claim.revisions.at(-1)?.revision ?? 0) + 1
      if (revision > MAX_REVISIONS) {
        throw fail(ctx, "limit", "该结论的历史版本已达本地上限。", "This claim has reached the local revision limit.")
      }
      claim.revisions.push({
        revision,
        claim: input.claim,
        method: input.method,
        limitations: input.limitations,
        files,
        createdAt: now,
        parentRevision: revision > 1 ? revision - 1 : null,
        origin: "edit",
      })
      invalidateMemories(state, claim.id)
      return { changed: true, id: claim.id }
    })
  })
}

async function saveBrief(ctx, payload) {
  const input = {
    goal: textOf(ctx, payload?.goal, "研究目标", "research goal"),
    environment: textOf(ctx, payload?.environment, "环境", "environment"),
    next: textOf(ctx, payload?.next, "下一步", "next steps"),
  }
  return await mutate(ctx, "ledger.saveBrief", payload, input, async ({ commandId, expectedSeq, fingerprint }) => {
    return await commit(ctx, commandId, expectedSeq, fingerprint, state => {
      const revision = (state.briefRevisions.at(-1)?.revision ?? 0) + 1
      state.briefRevisions.push({
        revision,
        goal: input.goal,
        environment: input.environment,
        next: input.next,
        createdAt: Date.now(),
        origin: "edit",
      })
      return { changed: true }
    })
  })
}

async function withdraw(ctx, payload) {
  const input = { id: idOf(ctx, payload?.id, "结论标识", "claim ID") }
  return await mutate(ctx, "ledger.withdraw", payload, input, async ({ commandId, expectedSeq, fingerprint }) => {
    return await commit(ctx, commandId, expectedSeq, fingerprint, state => {
      const claim = findClaim(state, input.id)
      if (!claim) throw fail(ctx, "not-found", "未找到当前项目的相应结论。", "Claim not found in this project.")
      const latest = latestRevision(claim).revision
      const already = isWithdrawn(claim, latest)
      if (!already) claim.withdrawals.push({ revision: latest, at: Date.now() })
      invalidateMemories(state, claim.id)
      return { changed: !already, id: claim.id }
    })
  })
}

async function note(ctx, payload) {
  const input = {
    id: idOf(ctx, payload?.id, "结论标识", "claim ID"),
    kind: payload?.kind,
    text: textOf(ctx, payload?.text, "备注正文", "note text", { allowEmpty: false }),
  }
  if (!NOTE_KINDS.has(input.kind)) {
    throw fail(ctx, "invalid", "备注类型无效：只能是反例、适用限制、问题或作者自检。",
      "Invalid note kind: use counter, limit, question, or author.")
  }
  return await mutate(ctx, "ledger.note", payload, input, async ({ commandId, expectedSeq, fingerprint }) => {
    return await commit(ctx, commandId, expectedSeq, fingerprint, state => {
      const claim = findClaim(state, input.id)
      if (!claim) throw fail(ctx, "not-found", "未找到当前项目的相应结论。", "Claim not found in this project.")
      if (isWithdrawn(claim)) {
        throw fail(ctx, "conflict", "已撤回的结论只读；请先恢复后再登记备注。",
          "A withdrawn claim is read-only. Restore it before adding notes.")
      }
      if (claim.notes.length >= MAX_NOTES) {
        throw fail(ctx, "limit", "该结论的备注数量已达本地上限。", "This claim has reached the local note limit.")
      }
      claim.notes.push({
        revision: latestRevision(claim).revision,
        kind: input.kind,
        text: input.text,
        at: Date.now(),
      })
      return { changed: true, id: claim.id }
    })
  })
}

async function remember(ctx, payload) {
  const input = {
    id: idOf(ctx, payload?.id, "结论标识", "claim ID"),
    text: textOf(ctx, payload?.text, "项目记忆", "project memory", { allowEmpty: false }),
  }
  return await mutate(ctx, "ledger.remember", payload, input, async ({ commandId, expectedSeq, fingerprint }) => {
    const initial = await loadState(ctx)
    const replay = replayOf(initial, commandId, fingerprint, ctx)
    if (replay) return replay
    const claim = findClaim(initial, input.id)
    if (!claim) throw fail(ctx, "not-found", "未找到当前项目的相应结论。", "Claim not found in this project.")
    if (isWithdrawn(claim)) {
      throw fail(ctx, "conflict", "已撤回的结论不能写入默认项目记忆。",
        "A withdrawn claim cannot be used for active project memory.")
    }
    if (initial.memories.length >= MAX_MEMORIES) {
      throw fail(ctx, "limit", "项目记忆数量已达本地账本上限。", "The local ledger has reached its memory limit.")
    }
    const latest = latestRevision(claim)
    await assertCurrent(ctx)
    const files = await Promise.all(latest.files.map(file => projectEvidence(ctx.root, file)))
    const basis = basisOf(files)
    return await commit(ctx, commandId, expectedSeq, fingerprint, state => {
      const current = findClaim(state, input.id)
      if (!current) throw fail(ctx, "not-found", "未找到当前项目的相应结论。", "Claim not found in this project.")
      if (isWithdrawn(current) || latestRevision(current).revision !== latest.revision) {
        throw fail(ctx, "conflict", "结论或依据版本已变化；请刷新后重新选择项目记忆。",
          "The claim or its evidence version changed. Refresh before remembering it.")
      }
      const memory = {
        id: `mem_${randomUUID()}`,
        claimId: current.id,
        revision: latest.revision,
        text: input.text,
        active: true,
        basis,
        createdAt: Date.now(),
      }
      state.memories.push(memory)
      return { changed: true, id: memory.id }
    })
  })
}

async function forget(ctx, payload) {
  const input = { id: idOf(ctx, payload?.id, "项目记忆标识", "memory ID") }
  return await mutate(ctx, "ledger.forget", payload, input, async ({ commandId, expectedSeq, fingerprint }) => {
    return await commit(ctx, commandId, expectedSeq, fingerprint, state => {
      const memory = state.memories.find(item => item.id === input.id)
      if (!memory) throw fail(ctx, "not-found", "未找到当前项目的相应记忆。", "Memory not found in this project.")
      const changed = memory.active
      memory.active = false
      return { changed, id: memory.id }
    })
  })
}

async function restore(ctx, payload) {
  const input = {
    id: idOf(ctx, payload?.id, "结论标识", "claim ID"),
    revision: payload?.revision,
  }
  if (!Number.isSafeInteger(input.revision) || input.revision < 1) {
    throw fail(ctx, "invalid", "参数无效：历史版本号必须是正整数。", "Invalid revision number.")
  }
  return await mutate(ctx, "ledger.restore", payload, input, async ({ commandId, expectedSeq, fingerprint }) => {
    return await commit(ctx, commandId, expectedSeq, fingerprint, state => {
      const claim = findClaim(state, input.id)
      if (!claim) throw fail(ctx, "not-found", "未找到当前项目的相应结论。", "Claim not found in this project.")
      const source = claim.revisions[input.revision - 1]
      if (!source || source.revision !== input.revision) {
        throw fail(ctx, "not-found", "未找到该结论的指定历史版本。", "Claim revision not found.")
      }
      const revision = (claim.revisions.at(-1)?.revision ?? 0) + 1
      if (revision > MAX_REVISIONS) {
        throw fail(ctx, "limit", "该结论的历史版本已达本地上限。", "This claim has reached the local revision limit.")
      }
      const files = source.files.map(file => evidenceOf(
        file.path,
        file.role,
        file.locator,
        {
          ...file,
          status: file.status === "verified" || file.status === "changed" ? "unverified" : file.status,
        },
      ))
      claim.revisions.push({
        revision,
        claim: source.claim,
        method: source.method,
        limitations: source.limitations,
        files,
        createdAt: Date.now(),
        parentRevision: input.revision,
        origin: "restore",
      })
      invalidateMemories(state, claim.id)
      return { changed: true, id: claim.id }
    })
  })
}

async function history(ctx, payload) {
  const id = idOf(ctx, payload?.id, "结论标识", "claim ID")
  const state = await loadState(ctx)
  const claim = findClaim(state, id)
  if (!claim) throw fail(ctx, "not-found", "未找到当前项目的相应结论。", "Claim not found in this project.")
  return claim.revisions.map(revision => publicClaim(claim, revision.revision))
}

async function importV1(ctx, payload) {
  const digest = payload?.digest
  if (typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)) {
    throw fail(ctx, "invalid", "参数无效：请先预览旧记录并提供其摘要。", "Invalid preview digest.")
  }
  const input = { digest }
  return await mutate(ctx, "ledger.import", payload, input, async ({ commandId, expectedSeq, fingerprint }) => {
    const initial = await loadState(ctx)
    const replay = replayOf(initial, commandId, fingerprint, ctx)
    if (replay) return replay
    if (initial.migrated) {
      if (initial.migration?.sourceDigest === digest && initial.migration?.result) return initial.migration.result
      throw fail(ctx, "conflict", "本机账本已由另一份旧记录完成迁移，不会覆盖或重复导入。",
        "This ledger has already been migrated from different source data and will not be overwritten.")
    }
    if (initial.seq > 0 || initial.briefRevisions.length || initial.claims.length || initial.memories.length) {
      throw fail(ctx, "conflict", "新账本已有内容；为避免覆盖，不再导入旧记录。",
        "The new ledger already contains work. Import was refused to avoid overwriting it.")
    }
    const preview = await previewV1(ctx)
    if (!preview.exists) {
      throw fail(ctx, "not-found", "没有可导入的旧版研究记录。", "No legacy research record exists in this project.")
    }
    if (preview.digest !== digest) {
      throw fail(ctx, "conflict", "旧记录在预览后已变化；未导入，请重新预览并确认。",
        "The legacy record changed after preview. Nothing was imported; preview again.")
    }
    const fileCount = preview.record.entries.reduce((total, entry) => total + entry.files.length, 0)
    const approved = typeof ctx.confirm === "function" && (await ctx.confirm(
      say(ctx, "只读导入旧版研究记录", "Import legacy research record read-only"),
      say(
        ctx,
        `将只读旧记录并建立新账本：${preview.record.entries.length} 条结论、${fileCount} 个文件引用。旧记录原样保留；这些历史条目没有内容摘要，将标为“未比对内容”，不会补造过去基线。`,
        `The legacy record will be read and imported as ${preview.record.entries.length} claims and ${fileCount} file references. The legacy file stays unchanged. Historical entries have no content digests and will remain unverified; no past baseline will be invented.`,
      ),
    )) === true
    if (!approved) {
      throw fail(ctx, "cancelled", "未确认导入；旧记录未改动，新账本未切换。",
        "Import was not confirmed. The legacy record and new ledger were left unchanged.")
    }
    await assertCurrent(ctx)
    const frozen = await previewV1(ctx)
    if (!frozen.exists || frozen.digest !== digest) {
      throw fail(ctx, "conflict", "旧记录在确认期间发生变化；未导入，请重新预览。",
        "The legacy record changed while awaiting confirmation. Nothing was imported; preview again.")
    }
    return await commit(ctx, commandId, expectedSeq, fingerprint, state => {
      const now = Date.now()
      state.briefRevisions = [{
        revision: 1,
        goal: frozen.record.goal,
        environment: frozen.record.environment,
        next: frozen.record.next,
        createdAt: now,
        origin: "v1",
      }]
      state.claims = frozen.record.entries.map(entry => ({
        id: `claim_${randomUUID()}`,
        revisions: [{
          revision: 1,
          claim: entry.claim,
          method: entry.method,
          limitations: entry.limitations,
          files: entry.files.map(file => evidenceOf(file.path, file.role, "", { digest: "", status: "unverified" })),
          createdAt: now,
          parentRevision: null,
          origin: "v1",
        }],
        notes: [],
        withdrawals: [],
      }))
      state.memories = []
      state.migrated = true
      state.migration = {
        sourceDigest: digest,
        sourceStore: "research-records/v1",
        importedAt: now,
        entryCount: frozen.record.entries.length,
        fileCount,
        warnings: fileCount ? ["legacy_metadata_only"] : [],
      }
      return {
        changed: true,
        finalize(result) {
          state.migration.result = { seq: result.seq }
        },
      }
    })
  })
}

export async function snapshot(ctx) {
  assertContext(ctx)
  await assertCurrent(ctx)
  const state = await loadState(ctx)
  const current = new Map()
  const claims = await Promise.all(state.claims.map(async claim => {
    const latest = latestRevision(claim)
    const withdrawn = isWithdrawn(claim, latest.revision)
    const files = withdrawn
      ? latest.files.map(publicEvidence)
      : await Promise.all(latest.files.map(file => projectEvidence(ctx.root, file)))
    current.set(claim.id, {
      revision: latest.revision,
      withdrawn,
      basis: basisOf(files),
    })
    return publicClaim(claim, latest.revision, files)
  }))
  await assertCurrent(ctx)
  const memories = state.memories.map(memory => {
    const claim = current.get(memory.claimId)
    const active = memory.active === true && Boolean(claim) && !claim.withdrawn &&
      claim.revision === memory.revision && claim.basis === memory.basis
    return {
      id: memory.id,
      claimId: memory.claimId,
      revision: memory.revision,
      text: memory.text,
      active,
    }
  })
  return {
    seq: state.seq,
    brief: briefOf(state),
    claims,
    memories,
    migrated: state.migrated === true,
  }
}

export async function isMigrated(ctx) {
  if (!ctx || typeof ctx.read !== "function") return false
  return (await loadState(ctx)).migrated === true
}

async function compareFile(ctx, payload) {
  const relative = relativeOf(ctx, payload.path)
  const state = await loadState(ctx)
  const claims = state.claims.filter(item => !isWithdrawn(item) &&
    latestRevision(item).files.some(file => file.path === relative && file.digest))
  if (!claims.length) throw fail(ctx, "no-reference", "没有已固定的内容摘要。请先在结论页固定文件。",
    "No pinned digest. Pin the file on the claims page first.")
  if (!await ctx.confirm(say(ctx, "读取并比对这份文件？", "Compare this file with pinned versions?"),
      relative + "\n" + say(ctx, "只在本机计算摘要，不更换依据，也不调用模型。",
        "Local digest only. No evidence replacements or model requests."))) return null
  const observed = await hashEvidence(ctx, relative)
  await assertCurrent(ctx)
  if ((await loadState(ctx)).seq !== state.seq) throw fail(ctx, "conflict", "记录已更新，请重新比对。", "Records changed. Compare again.")
  if (!observed.digest) throw fail(ctx, "not-available", "文件不可读或超过 128 MiB，未完成比对。",
    "Cannot compare this file. It is unavailable or over 128 MiB.")
  return claims.map(claim => {
    const version = latestRevision(claim)
    const target = version.files.find(file => file.path === relative && file.digest)
    return {id: claim.id, revision: version.revision, claim: version.claim, matches: target.digest === observed.digest}
  })
}

export async function handle(action, payload, ctx) {
  assertContext(ctx)
  await assertCurrent(ctx)
  if (!isObject(payload)) payload = {}
  if (action === "ledger.preview") return await previewV1(ctx)
  if (action === "ledger.compare") return await compareFile(ctx, payload)
  if (action === "ledger.history") return await history(ctx, payload)
  if (action === "ledger.saveBrief") return await saveBrief(ctx, payload)
  if (action === "ledger.saveClaim") return await saveClaim(ctx, payload)
  if (action === "ledger.withdraw") return await withdraw(ctx, payload)
  if (action === "ledger.note") return await note(ctx, payload)
  if (action === "ledger.remember") return await remember(ctx, payload)
  if (action === "ledger.forget") return await forget(ctx, payload)
  if (action === "ledger.restore") return await restore(ctx, payload)
  if (action === "ledger.import") return await importV1(ctx, payload)
  throw fail(ctx, "unsupported", `不支持的操作：${String(action)}`, `Unsupported action: ${String(action)}`)
}
