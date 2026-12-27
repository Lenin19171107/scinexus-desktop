import { createHash, randomUUID } from "node:crypto"
import { chmod, lstat, open, realpath, rename, unlink } from "node:fs/promises"
import path from "node:path"

const STORE_KEY = "versions_state"
const STORE_VERSION = 1
const MAX_TEXT_BYTES = 512 * 1024
const MAX_VERSIONS = 500
const MAX_OPERATIONS = 500
const MAX_BLOB_BYTES = 64 * 1024 * 1024
const MAX_BATCH_FILES = 32
const MAX_BATCH_BYTES = 4 * 1024 * 1024
const MAX_PATH_CHARS = 512
const PROTECTED_SEGMENTS = new Set([".git", ".hg", ".svn", ".ssh", ".gnupg", ".aws", ".azure", ".kube", ".codex", "node_modules", ".runtime"])
const RESERVED_SEGMENTS = new Set(["__proto__", "prototype", "constructor"])
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i
const ALLOWED_EXTENSIONS = new Set([
  ".md", ".markdown", ".mdx", ".txt", ".rst", ".adoc", ".org", ".tex", ".latex", ".bib", ".sty", ".cls", ".cff",
  ".json", ".jsonc", ".json5", ".yaml", ".yml", ".toml", ".ini", ".cfg", ".conf", ".properties", ".xml",
  ".html", ".htm", ".xhtml", ".css", ".scss", ".sass", ".less", ".styl", ".svg",
  ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".cts", ".mts", ".vue", ".svelte", ".astro",
  ".py", ".pyi", ".r", ".rmd", ".jl", ".sh", ".bash", ".zsh", ".fish", ".ps1", ".psm1", ".psd1", ".bat", ".cmd",
  ".sql", ".graphql", ".gql", ".proto", ".go", ".rs", ".java", ".kt", ".kts", ".scala", ".c", ".h", ".cc", ".cpp", ".hpp",
  ".cs", ".fs", ".fsx", ".swift", ".m", ".mm", ".rb", ".php", ".lua", ".pl", ".pm", ".el", ".vim",
  ".cmake", ".gradle", ".dockerfile", ".makefile",
])
const ALLOWED_NAMES = new Set([
  ".gitignore", ".gitattributes", ".editorconfig", ".dockerignore", ".npmignore",
  "readme", "license", "licence", "notice", "authors", "changelog", "contributing", "copying",
  "makefile", "gnumakefile", "dockerfile", "containerfile", "gemfile", "rakefile", "procfile", "vagrantfile",
])
const BLOCKED_NAMES = new Set([
  ".npmrc", ".pypirc", ".netrc", ".git-credentials", ".htpasswd", ".dockercfg", "known_hosts",
  "credentials", "credentials.json", "secrets.json", "secrets.yaml", "secrets.yml", "auth.json", "token.json",
  "cookies.json", "cookies.sqlite", "storage-state.json", "service-account.json", "client_secret.json",
  "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", ".env",
])
const BLOCKED_EXTENSIONS = new Set([".pem", ".key", ".p12", ".pfx", ".jks", ".keystore", ".ppk", ".kdbx", ".sqlite", ".db", ".csv", ".tsv", ".xlsx", ".xls", ".parquet", ".feather", ".rds", ".rda", ".dta", ".sav", ".h5", ".hdf5", ".nc", ".fastq", ".fasta", ".bam", ".vcf", ".bigwig", ".tif", ".tiff", ".pdf", ".docx", ".pptx", ".zip", ".tar", ".gz"])

const locks = new Map()

const isRecord = value => Boolean(value) && typeof value === "object" && !Array.isArray(value)
const zhOf = ctx => ctx?.zh !== false
const sha256 = value => createHash("sha256").update(value).digest("hex")
const scopeOf = ctx => [ctx?.stateDir || ctx?.profile || "", ctx?.id || "", ctx?.root || ""].join("\u0000")

function failure(ctx, code, zh, en) {
  const error = new Error(zhOf(ctx) ? zh : en)
  error.code = code
  return error
}

function cleanMeta(value, limit) {
  if (typeof value !== "string") return ""
  const cleaned = value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim()
  return cleaned.slice(0, limit)
}

async function withLock(ctx, action) {
  const key = scopeOf(ctx)
  const previous = locks.get(key) || Promise.resolve()
  const next = previous.catch(() => {}).then(action)
  const guarded = next.finally(() => {
    if (locks.get(key) === guarded) locks.delete(key)
  })
  locks.set(key, guarded)
  return guarded
}

function blankState() {
  return {version: STORE_VERSION, blobs: {}, blobBytes: 0, versions: [], heads: {}, operations: []}
}

async function loadState(ctx) {
  let raw
  try {
    raw = await ctx.read(STORE_KEY, null)
  } catch {
    throw failure(ctx, "version-store-unavailable", "无法读取本地版本记录，未修改任何文件。", "The local version record could not be read. No file was changed.")
  }
  if (raw === null || typeof raw === "undefined") return blankState()
  if (!isRecord(raw) || raw.version !== STORE_VERSION || !isRecord(raw.blobs) || !isRecord(raw.heads) || !Array.isArray(raw.versions) || !Array.isArray(raw.operations)) {
    throw failure(ctx, "version-store-invalid", "本地版本记录损坏或格式不兼容，已停止，没有覆盖或删除任何文件。", "The local version record is invalid or incompatible. Nothing was overwritten or deleted.")
  }
  if (!Number.isSafeInteger(raw.blobBytes) || raw.blobBytes < 0) raw.blobBytes = Object.values(raw.blobs).reduce((sum, item) => sum + (typeof item === "string" ? Math.floor(item.length * 0.75) : 0), 0)
  return raw
}

async function saveState(ctx, state) {
  try {
    await ctx.assertCurrent?.()
    await ctx.write(STORE_KEY, state)
  } catch (error) {
    if (error?.code && String(error.code).startsWith("version-")) throw error
    throw failure(ctx, "version-save-failed", "版本记录没有保存成功。已保存的备份仍保留；继续修改前请先处理。", "The version record could not be saved. Existing backups are retained; resolve this before editing further.")
  }
}

function normalizedPath(ctx, value) {
  if (typeof value !== "string") throw failure(ctx, "version-path-invalid", "文件路径必须是项目内的相对路径。", "The file path must be relative to the project.")
  const raw = value.trim()
  if (!raw || raw.length > MAX_PATH_CHARS || /[\u0000-\u001f\u007f]/.test(raw) || raw.startsWith("/") || raw.startsWith("\\") || /^[A-Za-z]:/.test(raw)) {
    throw failure(ctx, "version-path-invalid", "路径为空、是绝对路径或包含控制字符，已拒绝。", "The path is empty, absolute, or contains control characters and was rejected.")
  }
  const parts = raw.replaceAll("\\", "/").split("/")
  for (const segment of parts) {
    const lower = segment.toLowerCase()
    if (!segment || segment === "." || segment === ".." || segment.endsWith(".") || segment.endsWith(" ") || /[<>:"|?*]/.test(segment) || WINDOWS_DEVICE.test(segment) || RESERVED_SEGMENTS.has(lower)) {
      throw failure(ctx, "version-path-invalid", "路径包含空段、上级目录、Windows 保留名或非法字符，已拒绝。", "The path contains an empty component, parent traversal, a reserved Windows name, or illegal characters and was rejected.")
    }
    if (PROTECTED_SEGMENTS.has(lower)) throw failure(ctx, "version-path-protected", `受保护的内部目录不在版本处理范围内：${segment}`, `Protected internal directory is outside version handling: ${segment}`)
  }
  return parts.join("/")
}

function targetKind(ctx, relative) {
  const parts = relative.split("/")
  const base = parts[parts.length - 1].toLowerCase()
  const ext = path.posix.extname(base)
  if (BLOCKED_NAMES.has(base) || base.startsWith(".env.") || base.startsWith("id_rsa.") || base.startsWith("id_ed25519.") || base.startsWith("id_ecdsa.") || /^client[_-]?secret.*\.json$/i.test(base) || /^service[_-]?account.*\.json$/i.test(base) || BLOCKED_EXTENSIONS.has(ext) || ext === ".env") {
    throw failure(ctx, "version-path-risky", `该路径可能是凭据、原始数据或二进制数据，不读取也不备份：${relative}`, `This path may contain credentials, raw data, or binary data; it is neither read nor backed up: ${relative}`)
  }
  if (!ALLOWED_EXTENSIONS.has(ext) && !ALLOWED_NAMES.has(base)) {
    throw failure(ctx, "version-format-unsupported", `只处理常见的纯文本程序与文档，不支持该格式：${relative}`, `Only common plain-text programs and documents are handled; this format is not supported: ${relative}`)
  }
}

function inside(root, candidate) {
  const relative = path.relative(root, candidate)
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative)
}

async function resolveControlled(ctx, rawPath, {mustExist = false} = {}) {
  const relative = normalizedPath(ctx, rawPath)
  targetKind(ctx, relative)
  let root
  try {
    root = await realpath(ctx.root)
  } catch {
    throw failure(ctx, "version-root-unavailable", "项目目录不可用，已停止。", "The project directory is unavailable. Nothing was changed.")
  }
  const parts = relative.split("/")
  let current = root
  let exists = true
  let lastStat = null
  for (let index = 0; index < parts.length; index += 1) {
    current = path.join(current, parts[index])
    if (!exists) continue
    let info
    try {
      info = await lstat(current)
    } catch (error) {
      if (error?.code === "ENOENT") {
        exists = false
        if (mustExist) throw failure(ctx, "version-file-missing", `文件不存在：${relative}`, `The file does not exist: ${relative}`)
        continue
      }
      throw failure(ctx, "version-target-unavailable", `无法检查目标路径：${relative}`, `The target path could not be checked: ${relative}`)
    }
    if (info.isSymbolicLink()) throw failure(ctx, "version-link-refused", `路径包含符号链接或目录联接，已拒绝：${relative}`, `The path contains a symbolic link or junction and was rejected: ${relative}`)
    const last = index === parts.length - 1
    if (!last && !info.isDirectory()) throw failure(ctx, "version-path-invalid", `上级路径不是普通目录：${relative}`, `A parent path is not a regular directory: ${relative}`)
    if (last) {
      if (!info.isFile()) throw failure(ctx, "version-target-not-file", `目标不是普通文件：${relative}`, `The target is not a regular file: ${relative}`)
      if (info.nlink > 1) throw failure(ctx, "version-link-refused", `目标是硬链接，可能指向项目外文件，已拒绝：${relative}`, `The target is a hard link that may alias a file outside the project and was rejected: ${relative}`)
      lastStat = info
    }
  }
  const absolute = path.join(root, ...parts)
  if (!inside(root, absolute)) throw failure(ctx, "version-path-invalid", "目标不在当前项目内，已拒绝。", "The target is outside the current project and was rejected.")
  if (exists) {
    let real
    try {
      real = await realpath(absolute)
    } catch {
      throw failure(ctx, "version-target-unavailable", `无法解析目标路径：${relative}`, `The target path could not be resolved: ${relative}`)
    }
    if (!inside(root, real) || path.relative(root, real).split(path.sep).join("/").toLowerCase() !== relative.toLowerCase()) {
      throw failure(ctx, "version-link-refused", `目标解析到其他位置，已拒绝：${relative}`, `The target resolves elsewhere and was rejected: ${relative}`)
    }
    return {relative, absolute: real, root, exists: true, stat: lastStat}
  }
  if (mustExist) throw failure(ctx, "version-file-missing", `文件不存在：${relative}`, `The file does not exist: ${relative}`)
  return {relative, absolute, root, exists: false, stat: null}
}

function credentialLike(text) {
  const patterns = [
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
    /\bsk-(?:proj-|ant-|live-)?[A-Za-z0-9_-]{20,}\b/,
    /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/,
    /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
    /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
    /\bAIza[0-9A-Za-z_-]{30,}\b/,
    /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
    /\bAuthorization\s*:\s*(?:Bearer|Basic|Token)\s+[A-Za-z0-9._~+\/-]{12,}/i,
    /\b(?:AccountKey|SharedAccessKey)=[A-Za-z0-9+\/]{20,}={0,2}/i,
    /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^:\s/]+:[^@\s/]+@/i,
  ]
  if (patterns.some(pattern => pattern.test(text))) return true
  const keyPattern = /(?:^|[\s,{;])["']?[A-Za-z0-9_-]*(?:api[_-]?key|apikey|access[_-]?token|auth[_-]?token|refresh[_-]?token|secret[_-]?key|client[_-]?secret|private[_-]?key|password|passwd|secret)["']?\s*[:=]\s*(?:["'`]([^"'`\r\n]{12,})["'`]|([A-Za-z0-9+\/]{24,}={0,2}))/gi
  for (const match of text.matchAll(keyPattern)) {
    const value = match[1] || match[2] || ""
    if (!/^(?:\$\{|<|\[|(?:your|example|sample|replace|change|placeholder|redacted|dummy|fake)[_-]?|x{4,}|\*{4,}|\.{3,})/i.test(value) && !/\b(?:process\.env|import\.meta\.env|os\.environ|getenv|env\.)\b/.test(value)) return true
  }
  return false
}

function decodeText(ctx, bytes, relative) {
  if (bytes.length > MAX_TEXT_BYTES) throw failure(ctx, "version-too-large", `文件超过 ${Math.floor(MAX_TEXT_BYTES / 1024)} KB 的版本上限，未读写：${relative}`, `The file exceeds the ${Math.floor(MAX_TEXT_BYTES / 1024)} KB version limit and was not read or changed: ${relative}`)
  if (bytes.includes(0)) throw failure(ctx, "version-binary-refused", `文件含二进制内容，不属于文本程序或文档：${relative}`, `The file contains binary data, not a text program or document: ${relative}`)
  let text
  try {
    text = new TextDecoder("utf-8", {fatal: true, ignoreBOM: true}).decode(bytes)
  } catch {
    throw failure(ctx, "version-binary-refused", `文件不是可读的 UTF-8 文本：${relative}`, `The file is not readable UTF-8 text: ${relative}`)
  }
  let controls = 0
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) controls += 1
  }
  if (controls > Math.max(8, text.length / 100)) throw failure(ctx, "version-binary-refused", `文件包含过多控制字符，不像纯文本：${relative}`, `The file has too many control characters to be treated as plain text: ${relative}`)
  if (credentialLike(text)) throw failure(ctx, "version-credential-like", `文件疑似含凭据或密钥，已拒绝读取或备份：${relative}`, `The file appears to contain a credential or key and was refused: ${relative}`)
  return text
}

function validatedNewText(ctx, value, relative) {
  if (typeof value !== "string") throw failure(ctx, "version-text-invalid", "新内容必须是文本字符串。", "The new content must be a text string.")
  const bytes = Buffer.from(value, "utf8")
  decodeText(ctx, bytes, relative)
  return {bytes, text: value, digest: sha256(bytes)}
}

async function safeReadExisting(ctx, relative, resolved) {
  let target = resolved || await resolveControlled(ctx, relative, {mustExist: true})
  if (!target.exists) throw failure(ctx, "version-file-missing", `文件不存在：${relative}`, `The file does not exist: ${relative}`)
  let bytes
  let handle
  try {
    handle = await open(target.absolute, "r")
    const opened = await handle.stat()
    if (!opened.isFile() || opened.nlink > 1 || opened.dev !== target.stat.dev || opened.ino !== target.stat.ino) {
      throw failure(ctx, "version-link-refused", `读取时发现目标被替换、成为链接或不是普通文件：${relative}`, `The target was replaced, became a link, or is not a regular file when read: ${relative}`)
    }
    bytes = await handle.readFile()
  } catch (error) {
    if (error?.code && String(error.code).startsWith("version-")) throw error
    throw failure(ctx, "version-read-failed", `无法读取文件：${relative}`, `The file could not be read: ${relative}`)
  } finally {
    if (handle) await handle.close().catch(() => {})
  }
  const text = decodeText(ctx, bytes, target.relative)
  return {relative: target.relative, absolute: target.absolute, bytes, text, digest: sha256(bytes), mode: target.stat ? (target.stat.mode & 0o777) : 0o666}
}

export async function inspectText(ctx, relative) {
  try {
    await ctx.assertCurrent?.()
  } catch {
    throw failure(ctx, "version-project-changed", "项目已切换，未读取文件。", "The project changed. No file was read.")
  }
  const file = await safeReadExisting(ctx, relative)
  await ctx.assertCurrent?.()
  return {text: file.text, digest: file.digest, path: file.relative}
}

function verifyBlob(ctx, state, digest) {
  const encoded = state.blobs[digest]
  if (typeof encoded !== "string") throw failure(ctx, "version-backup-missing", "找不到这份备份内容，未覆盖当前文件。", "The backup content is missing. The current file was not overwritten.")
  let bytes
  try {
    bytes = Buffer.from(encoded, "base64")
  } catch {
    bytes = Buffer.alloc(0)
  }
  if (sha256(bytes) !== digest) throw failure(ctx, "version-backup-corrupt", "备份内容与摘要不一致，已停止恢复。", "The backup content does not match its digest. Restore stopped.")
  return bytes
}

function addVersion(ctx, state, {relative, bytes, digest, runId, reason, origin, kind = "snapshot"}) {
  const id = "v-" + sha256(relative + "\u0000" + digest).slice(0, 32)
  const existing = state.versions.find(item => item.id === id)
  if (existing) {
    if (existing.kind === "created" && kind !== "created") {
      existing.kind = "snapshot"
      existing.origin = cleanMeta(origin, 40)
      if (runId) existing.runId = cleanMeta(runId, 160)
      if (reason) existing.reason = cleanMeta(reason, 240)
    }
    return existing
  }
  if (state.versions.length >= MAX_VERSIONS) throw failure(ctx, "version-limit", `版本数量已达上限 ${MAX_VERSIONS}；请先手动整理，当前文件未修改。`, `The version limit of ${MAX_VERSIONS} was reached. Nothing was modified.`)
  let newBytes = 0
  if (typeof state.blobs[digest] !== "string") {
    newBytes = bytes.length
    if (state.blobBytes + newBytes > MAX_BLOB_BYTES) throw failure(ctx, "version-store-limit", "本地版本存储空间已达上限，未继续备份或修改。", "The local version store reached its size limit. No further backup or edit was made.")
    state.blobs[digest] = bytes.toString("base64")
  } else {
    const stored = Buffer.from(state.blobs[digest], "base64")
    if (sha256(stored) !== digest) throw failure(ctx, "version-store-invalid", "已有备份内容损坏，已停止，未修改文件。", "An existing backup is corrupt. Nothing was modified.")
  }
  const record = {
    id,
    path: relative,
    digest,
    size: bytes.length,
    createdAt: Date.now(),
    runId: cleanMeta(runId, 160),
    reason: cleanMeta(reason, 240),
    origin: cleanMeta(origin, 40),
    kind: kind === "created" ? "created" : "snapshot",
  }
  state.blobBytes += newBytes
  state.versions.push(record)
  return record
}

function appendOperation(ctx, state, operation) {
  state.operations.push(operation)
  while (state.operations.length > MAX_OPERATIONS) {
    const index = state.operations.findIndex(item => item.id !== operation.id && item.state !== "prepared")
    if (index < 0) break
    state.operations.splice(index, 1)
  }
  return operation
}

async function atomicReplace(ctx, target, bytes, expectedCurrentDigest, mode) {
  const directory = path.dirname(target.absolute)
  const temporary = path.join(directory, `.${path.basename(target.absolute)}.ose-version-${randomUUID()}.tmp`)
  let handle
  try {
    handle = await open(temporary, "wx", mode || 0o666)
    await handle.writeFile(bytes)
    await handle.sync()
    await handle.close()
    handle = undefined
    if (mode) await chmod(temporary, mode).catch(() => {})
    let latest = null
    try {
      latest = await safeReadExisting(ctx, target.relative)
    } catch {
      latest = null
    }
    const actual = latest ? latest.digest : null
    if (actual !== expectedCurrentDigest) throw failure(ctx, "version-fork-conflict", "写入前发现文件已被其他修改分叉。没有覆盖当前内容；请重新查看版本。", "The file changed independently before writing. Current content was not overwritten; review versions again.")
    await ctx.assertCurrent?.()
    await rename(temporary, target.absolute)
  } catch (error) {
    try { await handle?.close() } catch {}
    await unlink(temporary).catch(() => {})
    if (error?.code && String(error.code).startsWith("version-")) throw error
    throw failure(ctx, "version-write-failed", "写入没有完成。原文件或已保存备份仍在，未再重试。", "The write did not complete. The original file or saved backup remains; nothing was retried.")
  }
}

async function inspectDisk(ctx, relative) {
  let target
  try {
    target = await resolveControlled(ctx, relative, {mustExist: false})
  } catch (error) {
    return {kind: "unsafe", error}
  }
  if (!target.exists) return {kind: "missing", target}
  try {
    const file = await safeReadExisting(ctx, relative, target)
    return {kind: "file", target, file}
  } catch (error) {
    return {kind: "unsafe", target, error}
  }
}

function statusOf(state, record, actual) {
  if (typeof record.digest !== "string" || !/^[a-f0-9]{64}$/.test(record.digest)) return "unavailable"
  if (!state.blobs[record.digest]) return "unavailable"
  if (record.kind === "created") return "new-file"
  if (actual && actual.kind === "file" && actual.file.digest === record.digest) return "current"
  return "available"
}

async function listVersions(ctx, options = {}) {
  const state = await loadState(ctx)
  let filter = null
  if (typeof options.path === "string" && options.path.trim()) filter = normalizedPath(ctx, options.path)
  const actualCache = new Map()
  async function actualFor(relative) {
    if (!actualCache.has(relative)) actualCache.set(relative, await inspectDisk(ctx, relative))
    return actualCache.get(relative)
  }
  const rows = []
  for (const record of state.versions) {
    if (filter && record.path !== filter) continue
    const actual = await actualFor(record.path)
    const actualDigest = actual.kind === "file" ? actual.file.digest : null
    const headKnown = Object.hasOwn(state.heads, record.path)
    const forked = Boolean(actualDigest && headKnown && state.heads[record.path] && actualDigest !== state.heads[record.path]) || (!actualDigest && actual.kind === "file" && headKnown && state.heads[record.path] !== actualDigest)
    rows.push({
      id: record.id,
      path: record.path,
      createdAt: Number(record.createdAt) || 0,
      size: Number(record.size) || 0,
      status: statusOf(state, record, actual),
      runId: record.runId || "",
      reason: record.reason || "",
      digest: record.digest || "",
      origin: record.origin || "",
      kind: record.kind === "created" ? "created" : "snapshot",
      forked,
    })
  }
  rows.sort((left, right) => right.createdAt - left.createdAt || left.path.localeCompare(right.path) || left.id.localeCompare(right.id))
  return rows
}

export async function replace(ctx, input) {
  if (!isRecord(input)) throw failure(ctx, "version-input-invalid", "缺少文件替换内容。", "The replacement input is missing.")
  const relative = normalizedPath(ctx, input.path)
  targetKind(ctx, relative)
  const next = validatedNewText(ctx, input.text, relative)
  const expected = typeof input.expectedDigest === "string" ? input.expectedDigest.trim().toLowerCase() : ""
  if (!/^[a-f0-9]{64}$/.test(expected)) throw failure(ctx, "version-expected-digest", "修改前必须提供当前文件的内容摘要。", "The current content digest is required before replacing the file.")
  const runId = cleanMeta(input.runId, 160)
  const reason = cleanMeta(input.reason, 240)
  return withLock(ctx, async () => {
    await ctx.assertCurrent?.()
    const state = await loadState(ctx)
    const current = await safeReadExisting(ctx, relative)
    if (current.digest !== expected) throw failure(ctx, "version-stale", "当前文件内容与预期摘要不一致，可能已被其他修改；未覆盖，请重新读取。", "The current file no longer matches the expected digest. It may have changed; nothing was overwritten. Read it again.")
    await ctx.assertCurrent?.()
    const before = addVersion(ctx, state, {relative, bytes: current.bytes, digest: current.digest, runId, reason, origin: "replace-before"})
    state.heads[relative] = current.digest
    await saveState(ctx, state)
    if (current.digest === next.digest) {
      appendOperation(ctx, state, {id: "op-" + randomUUID(), kind: "replace", state: "completed", runId, reason, createdAt: Date.now(), path: relative, beforeDigest: current.digest, beforeVersionId: before.id, afterDigest: next.digest, unchanged: true})
      await saveState(ctx, state)
      return {id: before.id, path: relative, digest: next.digest, unchanged: true}
    }
    await atomicReplace(ctx, current, next.bytes, current.digest, current.mode)
    const after = addVersion(ctx, state, {relative, bytes: next.bytes, digest: next.digest, runId, reason, origin: "replace-after"})
    state.heads[relative] = next.digest
    appendOperation(ctx, state, {id: "op-" + randomUUID(), kind: "replace", state: "completed", runId, reason, createdAt: Date.now(), path: relative, beforeDigest: current.digest, beforeVersionId: before.id, afterDigest: next.digest, afterVersionId: after.id})
    await saveState(ctx, state)
    return {id: before.id, path: relative, digest: next.digest}
  })
}

export async function beforeEdits(ctx, input) {
  if (!isRecord(input) || !Array.isArray(input.paths) || input.paths.length === 0 || input.paths.length > MAX_BATCH_FILES) {
    throw failure(ctx, "version-edit-batch-invalid", `一次最多保护 ${MAX_BATCH_FILES} 个既有或新建文本文件。`, `A single guarded edit may include at most ${MAX_BATCH_FILES} existing or new text files.`)
  }
  const normalized = []
  const seen = new Set()
  for (const raw of input.paths) {
    const relative = normalizedPath(ctx, raw)
    targetKind(ctx, relative)
    const folded = relative.toLowerCase()
    if (seen.has(folded)) throw failure(ctx, "version-edit-batch-invalid", `同一批路径重复：${relative}`, `Duplicate path in the same batch: ${relative}`)
    seen.add(folded)
    normalized.push(relative)
  }
  const runId = cleanMeta(input.runId, 160)
  const reason = cleanMeta(input.reason, 240) || (zhOf(ctx) ? "原生编辑前自动备份" : "Automatic backup before native edit")
  return withLock(ctx, async () => {
    await ctx.assertCurrent?.()
    const state = await loadState(ctx)
    const observed = []
    let total = 0
    for (const relative of normalized) {
      const target = await resolveControlled(ctx, relative, {mustExist: false})
      if (!target.exists) {
        observed.push({path: relative, kind: "new", existed: false, beforeDigest: null, beforeVersionId: null})
        continue
      }
      const file = await safeReadExisting(ctx, relative, target)
      total += file.bytes.length
      if (total > MAX_BATCH_BYTES) throw failure(ctx, "version-edit-batch-too-large", "本批既有文本合计超过 4 MB，无法全部保护，已阻止修改。", "Existing text in this batch exceeds 4 MB and cannot all be protected. The edit was blocked.")
      observed.push({path: file.relative, kind: "existing", existed: true, beforeDigest: file.digest, beforeVersionId: null, file})
    }
    const items = []
    for (const item of observed) {
      if (item.kind === "existing") {
        const saved = addVersion(ctx, state, {relative: item.path, bytes: item.file.bytes, digest: item.beforeDigest, runId, reason, origin: "before-edit"})
        state.heads[item.path] = item.beforeDigest
        items.push({path: item.path, kind: "existing", existed: true, beforeDigest: item.beforeDigest, beforeVersionId: saved.id})
      } else {
        items.push({path: item.path, kind: "new", existed: false, beforeDigest: null, beforeVersionId: null})
      }
    }
    const id = "op-" + randomUUID()
    appendOperation(ctx, state, {id, kind: "edit", state: "prepared", runId, reason, createdAt: Date.now(), items})
    await saveState(ctx, state)
    await ctx.assertCurrent?.()
    return {version: 1, projectId: ctx.id, operationId: id, runId, reason, createdAt: Date.now(), items: items.map(item => ({path: item.path, kind: item.kind, existed: item.existed, beforeDigest: item.beforeDigest, beforeVersionId: item.beforeVersionId}))}
  })
}

export async function afterEdits(ctx, ticket) {
  if (!isRecord(ticket) || ticket.version !== 1 || typeof ticket.operationId !== "string" || (ticket.projectId && ticket.projectId !== ctx.id)) {
    throw failure(ctx, "version-ticket-invalid", "编辑回执无效，无法校验并记录修改后的内容。", "The edit receipt is invalid, so the resulting content cannot be verified and recorded.")
  }
  return withLock(ctx, async () => {
    await ctx.assertCurrent?.()
    const state = await loadState(ctx)
    const operation = state.operations.find(item => item.id === ticket.operationId && item.kind === "edit")
    if (!operation) throw failure(ctx, "version-ticket-invalid", "找不到这次编辑对应的备份凭证；原件备份若已保存仍保留。", "The backup receipt for this edit was not found. Any saved original backups remain available.")
    if (operation.state === "completed") return undefined
    if (operation.state !== "prepared") throw failure(ctx, "version-ticket-invalid", "这份编辑凭证状态异常，未继续记录。", "This edit receipt is in an invalid state and was not recorded.")
    const after = []
    const problems = []
    for (const item of operation.items) {
      const actual = await inspectDisk(ctx, item.path)
      if (item.kind === "existing") {
        if (actual.kind === "missing") {
          state.heads[item.path] = null
          after.push({path: item.path, kind: "existing", status: "deleted", digest: null, versionId: null})
          continue
        }
        if (actual.kind !== "file") {
          problems.push({path: item.path, kind: "existing", reason: actual.error?.code || "unsafe-after-edit"})
          after.push({path: item.path, kind: "existing", status: "not-recorded", digest: null, versionId: null})
          continue
        }
        if (actual.file.digest === item.beforeDigest) {
          state.heads[item.path] = actual.file.digest
          after.push({path: item.path, kind: "existing", status: "unchanged", digest: actual.file.digest, versionId: item.beforeVersionId})
          continue
        }
        const saved = addVersion(ctx, state, {relative: item.path, bytes: actual.file.bytes, digest: actual.file.digest, runId: operation.runId, reason: operation.reason, origin: "after-edit"})
        state.heads[item.path] = actual.file.digest
        after.push({path: item.path, kind: "existing", status: "modified", digest: actual.file.digest, versionId: saved.id})
      } else {
        if (actual.kind === "missing") {
          after.push({path: item.path, kind: "new", status: "not-created", digest: null, versionId: null})
          continue
        }
        if (actual.kind !== "file") {
          problems.push({path: item.path, kind: "new", reason: actual.error?.code || "unsafe-new-file-retained"})
          after.push({path: item.path, kind: "new", status: "retained-not-recorded", digest: null, versionId: null})
          continue
        }
        const saved = addVersion(ctx, state, {relative: item.path, bytes: actual.file.bytes, digest: actual.file.digest, runId: operation.runId, reason: operation.reason, origin: "new-after-edit", kind: "created"})
        state.heads[item.path] = actual.file.digest
        after.push({path: item.path, kind: "new", status: "created-retained", digest: actual.file.digest, versionId: saved.id})
      }
    }
    operation.after = after
    operation.problems = problems
    operation.state = problems.length ? "completed-with-warnings" : "completed"
    operation.completedAt = Date.now()
    await saveState(ctx, state)
    if (problems.length) {
      const paths = problems.map(item => item.path).join(", ")
      throw failure(ctx, "version-after-edit-incomplete", `修改后内容未能全部安全记录：${paths}。既有文件的修改前备份仍保留；新建文件不会被自动删除，请手动核对。`, `Some resulting content could not be safely recorded: ${paths}. Original backups for existing files are retained; new files are never deleted automatically, so check them manually.`)
    }
    return undefined
  })
}

function restoreCandidate(ctx, state, record, actual) {
  if (record.kind === "created") throw failure(ctx, "version-created-manual", "这是新建文件的内容记录，不会自动删除新文件。请手动检查后处理。", "This records a newly created file and will not delete it automatically. Review and handle it manually.")
  if (actual.kind === "unsafe") throw failure(ctx, "version-target-unsafe", `当前目标不安全或不是受支持的文本文件，不能覆盖：${record.path}`, `The current target is unsafe or not a supported text file and cannot be overwritten: ${record.path}`)
  const headKnown = Object.hasOwn(state.heads, record.path)
  const head = state.heads[record.path]
  if (actual.kind === "missing") {
    if (!headKnown || head !== null) throw failure(ctx, "version-fork-conflict", `文件在当前项目轨迹外被移除，不能覆盖这一分叉：${record.path}`, `The file was removed outside the tracked history. This fork will not be overwritten: ${record.path}`)
    return {kind: "missing", backup: null, unchanged: false}
  }
  if (!headKnown || (head !== null && actual.file.digest !== head)) {
    if (actual.file.digest === record.digest) return {kind: "file", backup: null, unchanged: true, file: actual.file}
    throw failure(ctx, "version-fork-conflict", `当前文件含有未受保护的独立修改，不能覆盖这一分叉：${record.path}`, `The current file contains independent unprotected changes. This fork will not be overwritten: ${record.path}`)
  }
  return {kind: "file", backup: actual.file, unchanged: actual.file.digest === record.digest, file: actual.file}
}

function confirmText(ctx, verb, lines) {
  return zhOf(ctx)
    ? `${verb}\n\n${lines.join("\n")}\n\n回滚前会先备份当前内容；旧版本不会删除，新建文件不会自动删除。原始数据、二进制和疑似凭据不在处理范围。`
    : `${verb}\n\n${lines.join("\n")}\n\nCurrent content is backed up before rollback. Older versions are retained, and newly created files are never deleted automatically. Raw data, binaries, and credential-like files are out of scope.`
}

async function restoreRecordLocked(ctx, state, record) {
  if (!record || record.kind === "created") throw failure(ctx, "version-created-manual", "这是新建文件的内容记录，不会自动删除新文件。请手动检查后处理。", "This records a newly created file and will not delete it automatically. Review and handle it manually.")
  const targetBytes = verifyBlob(ctx, state, record.digest)
  decodeText(ctx, targetBytes, record.path)
  const actual = await inspectDisk(ctx, record.path)
  const candidate = restoreCandidate(ctx, state, record, actual)
  if (candidate.unchanged) {
    state.heads[record.path] = record.digest
    return {id: record.id, path: record.path, digest: record.digest, unchanged: true, backupId: null}
  }
  let backupId = null
  if (candidate.backup) {
    const saved = addVersion(ctx, state, {relative: record.path, bytes: candidate.backup.bytes, digest: candidate.backup.digest, runId: "", reason: zhOf(ctx) ? `回滚到 ${record.id} 前备份` : `Backup before restoring ${record.id}`, origin: "restore-backup"})
    backupId = saved.id
    state.heads[record.path] = candidate.backup.digest
    await saveState(ctx, state)
  }
  const target = await resolveControlled(ctx, record.path, {mustExist: false})
  await atomicReplace(ctx, target, targetBytes, candidate.backup ? candidate.backup.digest : null, candidate.backup?.mode)
  state.heads[record.path] = record.digest
  appendOperation(ctx, state, {id: "op-" + randomUUID(), kind: "restore", state: "completed", runId: "", reason: zhOf(ctx) ? "从本地版本回滚" : "Restore from local version", createdAt: Date.now(), path: record.path, versionId: record.id, backupId, digest: record.digest})
  await saveState(ctx, state)
  return {id: record.id, path: record.path, digest: record.digest, unchanged: false, backupId}
}

async function restoreVersion(ctx, payload) {
  const id = typeof payload.id === "string" ? payload.id.trim() : ""
  if (!id) throw failure(ctx, "version-id-required", "请选择要回滚的版本。", "Choose a version to restore.")
  const initial = await withLock(ctx, async () => {
    await ctx.assertCurrent?.()
    const state = await loadState(ctx)
    const record = state.versions.find(item => item.id === id)
    if (!record) throw failure(ctx, "version-not-found", "找不到这个本地版本。", "That local version was not found.")
    if (record.kind === "created") throw failure(ctx, "version-created-manual", "新建文件不会自动删除；请手动检查后处理。", "Newly created files are not deleted automatically; review and handle them manually.")
    verifyBlob(ctx, state, record.digest)
    const actual = await inspectDisk(ctx, record.path)
    const candidate = restoreCandidate(ctx, state, record, actual)
    return {record, candidate}
  })
  if (initial.candidate.unchanged) {
    return withLock(ctx, async () => {
      const state = await loadState(ctx)
      const record = state.versions.find(item => item.id === id)
      if (!record) throw failure(ctx, "version-not-found", "找不到这个本地版本。", "That local version was not found.")
      const result = await restoreRecordLocked(ctx, state, record)
      await saveState(ctx, state)
      return {...result, cancelled: false}
    })
  }
  const title = zhOf(ctx) ? "回滚文件到这个本地版本？" : "Restore this local version of the file?"
  const lines = [initial.record.path, zhOf(ctx) ? `${initial.record.id} · ${initial.record.size} 字节` : `${initial.record.id} · ${initial.record.size} bytes`]
  let approved
  try {
    approved = await ctx.confirm(title, confirmText(ctx, zhOf(ctx) ? "将用所选版本替换当前文件内容。" : "The current file content will be replaced with the selected version.", lines))
  } catch {
    throw failure(ctx, "version-project-changed", "项目已切换，未执行回滚。", "The project changed. Nothing was restored.")
  }
  if (!approved) return {cancelled: true, restored: false, id, path: initial.record.path}
  return withLock(ctx, async () => {
    await ctx.assertCurrent?.()
    const state = await loadState(ctx)
    const record = state.versions.find(item => item.id === id)
    if (!record) throw failure(ctx, "version-not-found", "找不到这个本地版本。", "That local version was not found.")
    const result = await restoreRecordLocked(ctx, state, record)
    await saveState(ctx, state)
    return {...result, restored: true, cancelled: false}
  })
}

function targetsForRun(state, runId) {
  const operations = state.operations.filter(item => item.runId === runId && item.state !== "prepared").sort((left, right) => left.createdAt - right.createdAt)
  if (!operations.length) return null
  const targets = new Map()
  const newFiles = new Set()
  for (const operation of operations) {
    if (operation.kind === "replace" && operation.path && operation.beforeVersionId) {
      if (!targets.has(operation.path)) targets.set(operation.path, operation.beforeVersionId)
    } else if (operation.kind === "edit" && Array.isArray(operation.items)) {
      for (const item of operation.items) {
        if (item.kind === "existing" && item.beforeVersionId && !targets.has(item.path)) targets.set(item.path, item.beforeVersionId)
        if (item.kind === "new") newFiles.add(item.path)
      }
    }
  }
  return {targets, newFiles}
}

async function planRun(ctx, state, runId) {
  const found = targetsForRun(state, runId)
  if (!found) throw failure(ctx, "version-run-not-found", "找不到这次编辑对应的受保护备份。", "No protected backup was found for that run.")
  const eligible = []
  const skipped = new Set(found.newFiles)
  const notes = []
  for (const [relative, versionId] of found.targets) {
    const record = state.versions.find(item => item.id === versionId)
    if (!record) {
      skipped.add(relative)
      notes.push({path: relative, reason: "backup-missing"})
      continue
    }
    try {
      verifyBlob(ctx, state, record.digest)
      const actual = await inspectDisk(ctx, relative)
      restoreCandidate(ctx, state, record, actual)
      eligible.push(record)
    } catch (error) {
      skipped.add(relative)
      notes.push({path: relative, reason: error.code || "unsafe"})
    }
  }
  return {eligible, skipped: [...skipped], notes}
}

async function restoreRun(ctx, payload) {
  const runId = cleanMeta(payload.runId, 160)
  if (!runId) throw failure(ctx, "version-run-required", "缺少这次运行的编号。", "The run ID is missing.")
  const initial = await withLock(ctx, async () => {
    await ctx.assertCurrent?.()
    const state = await loadState(ctx)
    return planRun(ctx, state, runId)
  })
  if (!initial.eligible.length) return {restored: [], skipped: initial.skipped, details: initial.notes, cancelled: false}
  const lines = [
    ...initial.eligible.map(record => (zhOf(ctx) ? `将回滚：${record.path}` : `Will restore: ${record.path}`)),
    ...initial.skipped.map(relative => (zhOf(ctx) ? `将跳过并保留：${relative}` : `Will skip and keep: ${relative}`)),
  ]
  let approved
  try {
    approved = await ctx.confirm(zhOf(ctx) ? `按运行回滚 ${initial.eligible.length} 个文件？` : `Restore ${initial.eligible.length} file(s) for this run?`, confirmText(ctx, zhOf(ctx) ? "逐文件回滚到这次运行开始前的内容。新建文件和发生分叉的文件不会覆盖。" : "Restore each file to its content before this run. New files and forked files will not be overwritten.", lines))
  } catch {
    throw failure(ctx, "version-project-changed", "项目已切换，未执行批量回滚。", "The project changed. Nothing was restored.")
  }
  if (!approved) return {restored: [], skipped: [...new Set([...initial.skipped, ...initial.eligible.map(item => item.path)])], details: initial.notes, cancelled: true}
  return withLock(ctx, async () => {
    await ctx.assertCurrent?.()
    const state = await loadState(ctx)
    const plan = await planRun(ctx, state, runId)
    const restored = []
    const skipped = new Set(plan.skipped)
    const details = [...plan.notes]
    for (const record of plan.eligible) {
      try {
        await ctx.assertCurrent?.()
        const result = await restoreRecordLocked(ctx, state, record)
        restored.push(record.path)
        details.push({path: record.path, reason: result.unchanged ? "unchanged" : "restored"})
      } catch (error) {
        if (error?.code === "version-project-changed") throw error
        skipped.add(record.path)
        details.push({path: record.path, reason: error?.code || "restore-failed"})
      }
    }
    await saveState(ctx, state)
    return {restored, skipped: [...skipped], details, cancelled: false}
  })
}

export async function handle(action, payload, ctx) {
  if (!isRecord(payload)) payload = {}
  switch (action) {
    case "versions.list":
      return listVersions(ctx, payload)
    case "versions.restore":
      return restoreVersion(ctx, payload)
    case "versions.restoreRun":
      return restoreRun(ctx, payload)
    default:
      throw failure(ctx, "version-action-unsupported", "不支持这项版本操作。", "This version action is not supported.")
  }
}
