import {createHash, randomUUID} from "node:crypto"
import {constants as fsConstants} from "node:fs"
import {lstat, mkdir, open, readdir, realpath, rename, rm, unlink, writeFile} from "node:fs/promises"
import path from "node:path"

const ROCRATE_CONTEXT = "https://w3id.org/ro/crate/1.2/context"
const ROCRATE_PROFILE = "https://w3id.org/ro/crate/1.2"
const HANDOFF_SCHEMA = "scinexus.handoff.v1"
const CRATE_METADATA = "ro-crate-metadata.json"
const MANIFEST_PATH = "metadata/scinexus-handoff.json"
const MAX_TEXT_BYTES = 4 * 1024 * 1024
const MAX_CRATE_BYTES = 2 * 1024 * 1024
const MAX_MATERIAL_BYTES = 16 * 1024 * 1024
const MAX_PACKAGE_BYTES = 64 * 1024 * 1024
const MAX_IMPORT_BYTES = 128 * 1024 * 1024
const MAX_FILES = 256
const MAX_MATERIALS = 128
const MAX_EVIDENCE_PER_CLAIM = 128
const MAX_DEPTH = 12
const MAX_RUNS = 64
const MAX_RUN_PATHS = 64
const MAX_JSON_NODES = 50_000
const PREVIEW_TTL_MS = 15 * 60 * 1000
const MAX_PREVIEWS = 8

const SCRIPTS = [/\.py$/i, /\.r$/i, /\.js$/i, /\.mjs$/i, /\.cjs$/i, /\.sh$/i, /\.ps1$/i, /\.bat$/i, /\.cmd$/i]
const EXECUTABLE_EXTENSIONS = new Set([
  ".exe", ".dll", ".com", ".scr", ".msi", ".msix", ".appx", ".sys", ".drv", ".ocx", ".cpl",
  ".so", ".dylib", ".bundle", ".app", ".dmg", ".pkg", ".deb", ".rpm", ".apk", ".jar", ".war",
  ".class", ".pyc", ".pyo", ".wasm",
])
const FULLTEXT_EXTENSIONS = new Set([".pdf", ".epub", ".mobi", ".azw", ".azw3", ".djvu", ".djv"])
const FULLTEXT_SEGMENTS = new Set([
  "fulltext", "full-text", "full_text", "fulltexts", "full-texts", "full_texts", "papers",
  "pdf", "pdfs", "ocr", "literature", "literature-fulltext", "text-cache", "extracted-fulltext",
])
const FULLTEXT_BASENAME = /(?:^|[._ -])(?:full[ _-]?text|fulltext|ocr)(?:[._ -]|$)/i
const SAFE_RUN_ID = /^run-[a-z0-9]+-[a-f0-9]{8}$/
const WORKFLOW_RECEIPT_FILES = new Set(["results.json", "summary.csv", "manifest.json"])
const ROLES = new Set(["input", "script", "output", "log", "source"])
const EVIDENCE_STATUS = new Set(["changed", "verified", "missing", "unavailable", "unverified"])
const OMISSION_REASONS = new Set([
  "fulltext", "large", "missing", "symlink", "executable", "credential", "unsafe-path", "unreadable",
  "not-selected", "not-file",
])
const FORBIDDEN_KEYS = new Set([
  "__proto__", "prototype", "constructor", "permission", "permissions", "authorization",
  "authorizations", "grant", "grants", "credential", "credentials", "secret", "secrets",
  "password", "passwd", "token", "tokens", "apikey", "api_key", "privatekey", "private_key",
  "accesstoken", "access_token", "refreshtoken", "refresh_token", "cookie", "cookies", "auth",
  "authenticated", "autorun", "auto_run", "execute", "exec", "shell", "command", "commands",
  "hook", "hooks", "q270", "enabled", "allowexecution", "inheritauthorization",
])
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/
const SECRET_PATTERNS = [
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/,
  /\bsk-(?:ant-)?(?:proj-|svcacct-|live-|test-)?[A-Za-z0-9_-]{16,}\b/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/i,
  /\b(?:OPENAI_API_KEY|ANTHROPIC_API_KEY|AWS_SECRET_ACCESS_KEY|GITHUB_TOKEN|GH_TOKEN|API_KEY|ACCESS_TOKEN|SECRET_KEY|PRIVATE_KEY|PASSWORD|PASSWD)\s*[:=]\s*["'`]?[A-Za-z0-9_./+=-]{8,}/i,
  /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqps?|ssh):\/\/[^/\s:@]+:[^@\s]+@/i,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  /\b(?:npm_[A-Za-z0-9]{30,}|hf_[A-Za-z0-9]{20,}|(?:sk|rk)_live_[A-Za-z0-9]{16,})\b/,
  /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key)\b\s*[:=]\s*["'`]?([A-Za-z0-9_./+=-]{8,})/i,
]

const previews = new Map()

class HandoffError extends Error {
  constructor(code, message, cause) {
    super(message, cause ? {cause} : undefined)
    this.name = "HandoffError"
    this.code = code
  }
}

function zh(ctx) {
  return ctx?.zh !== false
}

function message(ctx, zhText, enText) {
  return zh(ctx) ? zhText : enText
}

function fail(ctx, code, zhText, enText, cause) {
  throw new HandoffError(code, message(ctx, zhText, enText), cause)
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex")
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function shortText(value, limit = 1000) {
  return typeof value === "string" ? value.slice(0, limit) : ""
}

function safeIdentifier(value) {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)
}

function samePath(left, right) {
  const a = path.resolve(left)
  const b = path.resolve(right)
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b
}

function inside(root, target) {
  const relative = path.relative(root, target)
  return relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep))
}

function safeRelativePath(value) {
  if (typeof value !== "string" || !value || value.length > 1024) return null
  if (value !== value.trim() || value.includes("\0")) return null
  const normalized = value.replaceAll("\\", "/")
  if (normalized.startsWith("/") || normalized.includes("://")) return null
  const segments = normalized.split("/")
  if (segments.length > 16) return null
  for (const segment of segments) {
    if (!segment || segment === "." || segment === ".." || segment.length > 180) return null
    if (segment.startsWith(".") || segment.endsWith(".") || segment.endsWith(" ")) return null
    if (/[<>:"|?*\u0000-\u001F\u007F]/.test(segment)) return null
    if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment)) return null
  }
  return segments.join("/")
}

function safeWorkflowReceiptPath(value, expectedRunId) {
  if (typeof value !== "string" || !SAFE_RUN_ID.test(expectedRunId)) return null
  const match = /^\.scinexus\/flows\/runs\/([^/]+)\/([^/]+)$/.exec(value)
  if (!match || match[1] !== expectedRunId || !WORKFLOW_RECEIPT_FILES.has(match[2])) return null
  return value
}

function encodeCratePath(relative) {
  return "data/" + relative.split("/").map(segment => encodeURIComponent(segment)).join("/")
}

function runFragment(id) {
  return "#run/" + encodeURIComponent(id)
}

function detectUnsafe(value) {
  const findings = new Set()
  if (typeof value !== "string") return findings
  if (CONTROL_RE.test(value)) findings.add("control")
  if (SECRET_PATTERNS.some(pattern => pattern.test(value))) findings.add("credential")
  if (/(?<![A-Za-z0-9])[A-Za-z]:[\\/]/.test(value)) findings.add("absolute-path")
  if (/(^|[^\\])\\\\[A-Za-z0-9._$-]+\\[^\\\s]/.test(value)) findings.add("absolute-path")
  if (/(^|[\s"'`=(:,;\[{])\/(?:home|Users|users|root|etc|var|tmp|opt|mnt|media|Volumes|private|usr|bin|sbin|srv|workspace|workspaces|data|app|Applications)\/[^\s"'`<>)\]},;]+/m.test(value)) {
    findings.add("absolute-path")
  }
  if (/(^|[\s"'`=(:,;])(?:~[\\/]|%USERPROFILE%[\\/]|%APPDATA%[\\/])/i.test(value)) findings.add("absolute-path")
  return findings
}

function omitReasonFromFindings(findings) {
  if (findings.has("credential")) return "credential"
  if (findings.has("absolute-path") || findings.has("control")) return "unsafe-path"
  return null
}

function fulltextPath(relative) {
  const lower = relative.toLowerCase()
  if (FULLTEXT_EXTENSIONS.has(path.posix.extname(lower))) return true
  const segments = lower.split("/")
  if (segments.slice(0, -1).some(segment => FULLTEXT_SEGMENTS.has(segment))) return true
  return FULLTEXT_BASENAME.test(segments.at(-1) || "")
}

function executableName(relative) {
  return EXECUTABLE_EXTENSIONS.has(path.posix.extname(relative.toLowerCase()))
}

function executableMagic(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false
  if (buffer[0] === 0x4d && buffer[1] === 0x5a) return true
  if (buffer.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) return true
  if ([0xcffaedfe, 0xfeedfacf, 0xcefaedfe, 0xfeedface, 0xcafebabe, 0xbebafeca].includes(buffer.readUInt32BE(0))) return true
  return false
}

function mediaType(relative) {
  const ext = path.posix.extname(relative.toLowerCase())
  const types = {
    ".csv": "text/csv", ".tsv": "text/tab-separated-values", ".json": "application/json",
    ".jsonl": "application/x-ndjson", ".txt": "text/plain", ".md": "text/markdown",
    ".py": "text/x-python", ".r": "text/x-r", ".js": "text/javascript", ".mjs": "text/javascript",
    ".sh": "text/x-shellscript", ".ps1": "text/plain", ".yaml": "application/yaml", ".yml": "application/yaml",
    ".xml": "application/xml", ".html": "text/html", ".tex": "text/x-tex",
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml",
    ".tif": "image/tiff", ".tiff": "image/tiff", ".webp": "image/webp",
  }
  return types[ext] || (SCRIPTS.some(pattern => pattern.test(relative)) ? "text/plain" : "application/octet-stream")
}

function textLike(relative) {
  const type = mediaType(relative)
  return type.startsWith("text/") || type === "application/json" || type === "application/xml" || type === "application/yaml" || type === "application/x-ndjson"
}

function stableUnique(values) {
  return [...new Set(values)]
}

async function readRegular(file, maxBytes, root) {
  let before
  try {
    before = await lstat(file)
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return {ok: false, reason: "missing"}
    return {ok: false, reason: "unreadable"}
  }
  if (before.isSymbolicLink()) return {ok: false, reason: "symlink"}
  if (!before.isFile()) return {ok: false, reason: "not-file"}
  if (before.nlink > 1) return {ok: false, reason: "symlink"}
  if (before.size > maxBytes) return {ok: false, reason: "large"}
  const canonical = await realpath(file).catch(() => null)
  if (!canonical || !inside(root, canonical)) return {ok: false, reason: "symlink"}
  const flags = fsConstants.O_RDONLY | (typeof fsConstants.O_NOFOLLOW === "number" ? fsConstants.O_NOFOLLOW : 0)
  let handle
  try {
    handle = await open(file, flags)
    const current = await handle.stat()
    if (!current.isFile() || current.nlink > 1) return {ok: false, reason: "symlink"}
    if (current.size > maxBytes) return {ok: false, reason: "large"}
    const data = await handle.readFile()
    const final = await handle.stat()
    if (!Buffer.isBuffer(data) || data.length !== current.size || final.size !== current.size || final.mtimeMs !== current.mtimeMs) {
      return {ok: false, reason: "unreadable"}
    }
    return {ok: true, data, size: data.length, mtimeMs: final.mtimeMs}
  } catch (error) {
    return {ok: false, reason: error?.code === "ELOOP" ? "symlink" : "unreadable"}
  } finally {
    await handle?.close().catch(() => {})
  }
}

async function inspectProjectFile(ctx, canonicalRoot, relative) {
  const segments = relative.split("/")
  let current = canonicalRoot
  for (let index = 0; index < segments.length; index += 1) {
    current = path.join(current, segments[index])
    let info
    try {
      info = await lstat(current)
    } catch (error) {
      if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return {ok: false, path: relative, reason: "missing"}
      return {ok: false, path: relative, reason: "unreadable"}
    }
    if (info.isSymbolicLink()) return {ok: false, path: relative, reason: "symlink"}
    if (index < segments.length - 1 && !info.isDirectory()) return {ok: false, path: relative, reason: "not-file"}
    if (index === segments.length - 1 && !info.isFile()) return {ok: false, path: relative, reason: "not-file"}
  }
  if (fulltextPath(relative)) return {ok: false, path: relative, reason: "fulltext"}
  let info
  try {
    info = await lstat(current)
  } catch {
    return {ok: false, path: relative, reason: "missing"}
  }
  if (info.size > MAX_MATERIAL_BYTES) return {ok: false, path: relative, reason: "large"}
  if (executableName(relative)) return {ok: false, path: relative, reason: "executable"}
  const read = await readRegular(current, MAX_MATERIAL_BYTES, canonicalRoot)
  if (!read.ok) return {ok: false, path: relative, reason: read.reason}
  if (executableMagic(read.data)) return {ok: false, path: relative, reason: "executable"}
  const findings = detectUnsafe(read.data.toString("utf8"))
  const unsafe = omitReasonFromFindings(findings)
  if (unsafe) return {ok: false, path: relative, reason: unsafe}
  const hash = sha256(read.data)
  return {
    ok: true,
    path: relative,
    size: read.data.length,
    sha256: hash,
    encodingFormat: mediaType(relative),
    buffer: read.data,
  }
}

function collectEvidence(claims) {
  const map = new Map()
  let hidden = 0
  for (const claim of claims) {
    for (const file of Array.isArray(claim.files) ? claim.files : []) {
      if (!isRecord(file)) continue
      const safe = safeRelativePath(file.path)
      if (!safe) {
        hidden += 1
        continue
      }
      let entry = map.get(safe)
      if (!entry) {
        entry = {path: safe, roles: [], evidencePaths: [], recorded: [], unrecordedEvidence: 0}
        map.set(safe, entry)
      }
      entry.roles.push(ROLES.has(file.role) ? file.role : "output")
      entry.evidencePaths.push(safe)
      if (typeof file.digest === "string" && /^[a-f0-9]{64}$/i.test(file.digest)) entry.recorded.push(file.digest.toLowerCase())
      else entry.unrecordedEvidence += 1
    }
  }
  for (const entry of map.values()) {
    entry.roles = stableUnique(entry.roles)
    entry.evidencePaths = stableUnique(entry.evidencePaths)
    entry.recorded = stableUnique(entry.recorded)
  }
  return {map, hidden}
}

function baselineStatus(recorded, unrecordedEvidence, actual) {
  if (recorded.length === 0) return "unrecorded"
  if (recorded.some(digest => digest !== actual)) return "mismatch"
  return unrecordedEvidence > 0 ? "partial" : "match"
}

async function inspectMaterials(ctx, claims) {
  const root = await realpath(ctx.root)
  const collected = collectEvidence(claims)
  let total = 0
  for (const [key, entry] of collected.map) {
    if (total >= MAX_PACKAGE_BYTES) {
      collected.map.set(key, {...entry, ...{ok: false, path: key, reason: "large"}})
      continue
    }
    const item = await inspectProjectFile(ctx, root, entry.path)
    if (item.ok) total += item.size
    collected.map.set(key, item.ok
      ? {...entry, ...item, baseline: baselineStatus(entry.recorded, entry.unrecordedEvidence, item.sha256), recordedDigests: entry.recorded, unrecordedEvidence: entry.unrecordedEvidence}
      : {...entry, ...item})
  }
  return collected
}

function runPath(raw, root, runId) {
  if (typeof raw !== "string" || !raw || raw.includes("\0") || raw.includes("://")) return null
  if (path.isAbsolute(raw)) {
    const resolved = path.resolve(raw)
    if (!inside(root, resolved)) return null
    const relative = path.relative(root, resolved).replaceAll("\\", "/")
    return safeRelativePath(relative) || safeWorkflowReceiptPath(relative, runId)
  }
  return safeRelativePath(raw) || safeWorkflowReceiptPath(raw, runId)
}

async function loadFlows(ctx) {
  let flows
  try {
    flows = await import("./flows.mjs")
  } catch {
    return {captured: false, reason: "module-unavailable", runs: [], hiddenRuns: 0}
  }
  if (typeof flows?.listRuns !== "function") {
    return {captured: false, reason: "not-available", runs: [], hiddenRuns: 0}
  }
  let raw
  try {
    raw = await flows.listRuns(ctx)
  } catch {
    return {captured: false, reason: "read-failed", runs: [], hiddenRuns: 0}
  }
  if (!Array.isArray(raw)) return {captured: false, reason: "invalid", runs: [], hiddenRuns: 0}
  const root = await realpath(ctx.root).catch(() => path.resolve(ctx.root || "."))
  const runs = []
  let hiddenRuns = 0
  const seen = new Set()
  for (const candidate of raw.slice(0, MAX_RUNS * 2)) {
    if (!isRecord(candidate) || !safeIdentifier(candidate.id) || seen.has(candidate.id)) {
      hiddenRuns += 1
      continue
    }
    const title = shortText(candidate.title, 200)
    const status = shortText(candidate.status, 80)
    if ([title, status, candidate.id].some(value => detectUnsafe(value).size > 0)) {
      hiddenRuns += 1
      continue
    }
    let unsafe = false
    const normalizeList = (list, runId) => {
      if (!Array.isArray(list)) return []
      const values = []
      for (const rawPath of list.slice(0, MAX_RUN_PATHS)) {
        const safe = runPath(rawPath, root, runId)
        if (!safe) {
          unsafe = true
          continue
        }
        values.push(safe)
      }
      return stableUnique(values)
    }
    const inputs = normalizeList(candidate.inputs, candidate.id)
    const outputs = normalizeList(candidate.outputs, candidate.id)
    if (unsafe || detectUnsafe(JSON.stringify({title, status, inputs, outputs})).size > 0) {
      hiddenRuns += 1
      continue
    }
    seen.add(candidate.id)
    runs.push({id: candidate.id, title, status, inputs, outputs})
    if (runs.length >= MAX_RUNS) break
  }
  return {captured: true, reason: null, runs, hiddenRuns}
}

function sanitizeEvidence(file) {
  const safe = safeRelativePath(file.path)
  const locator = typeof file.locator === "string" && detectUnsafe(file.locator).size === 0 ? shortText(file.locator, 500) : ""
  const digest = typeof file.digest === "string" && /^[a-f0-9]{64}$/i.test(file.digest) ? file.digest.toLowerCase() : ""
  const modified = typeof file.modified === "string" && detectUnsafe(file.modified).size === 0 ? shortText(file.modified, 64) : ""
  return {
    path: safe,
    role: ROLES.has(file.role) ? file.role : "output",
    digest,
    status: EVIDENCE_STATUS.has(file.status) ? file.status : "unverified",
    locator,
    ...(Number.isFinite(file.size) && file.size >= 0 ? {size: file.size} : {}),
    ...(modified ? {modified} : {}),
  }
}

function fieldFindings(scope, ref, fields) {
  const blockers = []
  for (const [field, value] of Object.entries(fields)) {
    const findings = detectUnsafe(typeof value === "string" ? value : "")
    if (findings.size === 0) continue
    const reason = findings.has("credential") ? "credential" : "unsafe-path"
    if (!blockers.some(item => item.scope === scope && item.ref === ref && item.field === field && item.reason === reason)) {
      blockers.push({scope, ref, field, reason})
    }
  }
  return blockers
}

function omissionEntry(reason, relative, count) {
  const result = {reason}
  if (relative) result.path = relative
  if (Number.isInteger(count)) result.count = count
  return result
}

function buildOmissions(selectedClaims, materials, requestedPaths, hiddenUnsafe) {
  const selectedSet = new Set(requestedPaths)
  const out = []
  const seen = new Set()
  const add = entry => {
    const key = JSON.stringify(entry)
    if (seen.has(key)) return
    seen.add(key)
    out.push(entry)
  }
  const referenced = new Set()
  for (const claim of selectedClaims) {
    for (const file of Array.isArray(claim.files) ? claim.files : []) {
      if (!isRecord(file)) continue
      const safe = safeRelativePath(file.path)
      if (!safe) {
        add(omissionEntry("unsafe-path"))
        continue
      }
      referenced.add(safe)
    }
  }
  let notSelected = 0
  for (const [relative, item] of materials.map) {
    if (!referenced.has(relative)) continue
    if (item.ok) {
      if (!selectedSet.has(relative)) notSelected += 1
      continue
    }
    add(omissionEntry(item.reason || "unreadable", relative))
  }
  if (hiddenUnsafe > 0) add(omissionEntry("unsafe-path"))
  if (notSelected > 0) add(omissionEntry("not-selected", null, notSelected))
  return out
}

function makeAccessBoundary() {
  return {
    mode: "read-only-preview",
    inheritsAuthorizations: false,
    executesWorkflows: false,
    enablesReview: false,
  }
}

function titleFor(state) {
  const candidate = shortText(state?.name, 160).replace(CONTROL_RE, "").trim()
  return candidate && detectUnsafe(candidate).size === 0 ? candidate : "SciNexus research handoff"
}

function makeManifest(title, createdAt, selectedClaims, materials, omissions, workflows, brief, memories) {
  return {
    schema: HANDOFF_SCHEMA,
    formatVersion: 1,
    packageId: randomUUID(),
    createdAt,
    title,
    generator: {name: "SciNexus", version: "handoff-1"},
    accessBoundary: makeAccessBoundary(),
    brief,
    claims: selectedClaims,
    memories,
    materials: materials.map(item => ({
      path: item.path,
      cratePath: item.cratePath,
      roles: item.roles,
      evidencePaths: item.evidencePaths,
      sha256: item.sha256,
      size: item.size,
      encodingFormat: item.encodingFormat,
      baseline: item.baseline,
      recordedDigests: item.recordedDigests,
      unrecordedEvidence: item.unrecordedEvidence,
    })),
    omissions,
    workflows: {
      captured: workflows.captured,
      reason: workflows.reason,
      hiddenRuns: workflows.hiddenRuns,
      runs: workflows.runs,
    },
  }
}

function makeCrate(title, createdAt, manifestBytes, materials, workflows) {
  const payload = materials.map(item => ({id: item.cratePath, ...item}))
  const hasPart = [{"@id": MANIFEST_PATH}, ...payload.map(item => ({"@id": item.id}))]
  const mentions = workflows.runs.map(run => ({"@id": runFragment(run.id)}))
  const graph = [
    {
      "@id": CRATE_METADATA,
      "@type": "CreativeWork",
      conformsTo: {"@id": ROCRATE_PROFILE},
      about: {"@id": "./"},
    },
    {
      "@id": "./",
      "@type": "Dataset",
      name: title,
      description: "Read-only research handoff package. Previewing or importing it does not execute workflows or inherit authorizations.",
      datePublished: createdAt,
      conformsTo: {"@id": ROCRATE_PROFILE},
      hasPart,
      ...(mentions.length ? {mentions} : {}),
    },
    {
      "@id": MANIFEST_PATH,
      "@type": "File",
      name: "SciNexus handoff metadata",
      encodingFormat: "application/json",
      contentSize: manifestBytes.length,
      sha256: sha256(manifestBytes),
    },
    ...payload.map(item => ({
      "@id": item.id,
      "@type": "File",
      name: item.path,
      encodingFormat: item.encodingFormat,
      contentSize: item.size,
      sha256: item.sha256,
    })),
    ...workflows.runs.map(run => ({
      "@id": runFragment(run.id),
      "@type": "CreateAction",
      name: run.title || run.id,
      description: `Workflow run · ${run.status}`,
    })),
  ]
  return {
    "@context": ROCRATE_CONTEXT,
    "@graph": graph,
  }
}

async function buildPackage(ctx, payload, state) {
  if (!isRecord(payload) || !Array.isArray(payload.claimIds)) {
    fail(ctx, "invalid-selection", "请选择要交接的结论。", "Choose the claims to include in the handoff.")
  }
  await ctx.assertCurrent?.()
  const claimIds = stableUnique(payload.claimIds)
  if (claimIds.length === 0 || claimIds.some(id => !safeIdentifier(id))) {
    fail(ctx, "invalid-selection", "请选择至少一条有效结论。", "Choose at least one valid claim.")
  }
  if (claimIds.length > MAX_MATERIALS) fail(ctx, "too-large", "所选结论过多，请分批导出。", "Too many claims were selected. Export in smaller batches.")
  const active = (Array.isArray(state?.claims) ? state.claims : []).filter(claim => isRecord(claim) && claim.withdrawn !== true && safeIdentifier(claim.id))
  const byId = new Map(active.map(claim => [claim.id, claim]))
  if (claimIds.some(id => !byId.has(id))) {
    fail(ctx, "claim-unavailable", "部分结论已撤回、被修订或不再可用，请重新选择。", "Some claims were withdrawn, revised, or are no longer available. Select them again.")
  }
  const selectedRaw = claimIds.map(id => byId.get(id))
  const materialInfo = await inspectMaterials(ctx, selectedRaw)
  const selectedSet = new Set(claimIds)
  const referencedSafe = new Set()
  for (const claim of selectedRaw) {
    for (const file of Array.isArray(claim.files) ? claim.files : []) {
      if (!isRecord(file)) continue
      const safe = safeRelativePath(file.path)
      if (safe) referencedSafe.add(safe)
    }
  }
  const eligible = [...referencedSafe].filter(relative => materialInfo.map.get(relative)?.ok === true)
  let requested
  if (payload.materialPaths === undefined) requested = [...eligible]
  else if (Array.isArray(payload.materialPaths)) {
    requested = stableUnique(payload.materialPaths)
    for (const relative of requested) {
      const safe = safeRelativePath(relative)
      if (!safe || safe !== relative || !referencedSafe.has(safe)) {
        fail(ctx, "invalid-material", "所选资料不属于已勾选的结论。", "A selected material does not belong to the chosen claims.")
      }
      const item = materialInfo.map.get(safe)
      if (!item?.ok) {
        const reason = item?.reason || "missing"
        fail(ctx, "material-unavailable", message(ctx,
          `资料“${safe}”当前不可打包（${reason}），请取消勾选后重试。`,
          `Material “${safe}” cannot be bundled (${reason}). Clear it and try again.`))
      }
    }
  } else {
    fail(ctx, "invalid-material", "资料选择格式无效。", "Invalid material selection.")
  }
  if (requested.length > MAX_MATERIALS) fail(ctx, "too-large", "所选资料过多，请分批交接。", "Too many materials were selected. Export in smaller batches.")
  const selectedMaterials = requested.map(relative => materialInfo.map.get(relative))
  const totalBytes = selectedMaterials.reduce((sum, item) => sum + item.size, 0)
  if (totalBytes > MAX_PACKAGE_BYTES) fail(ctx, "too-large", "已选资料超过 64 MB，请减少资料。", "Selected materials exceed 64 MB. Select fewer materials.")

  const flowsAll = await loadFlows(ctx)
  const runIds = payload.runIds === undefined ? [] : Array.isArray(payload.runIds) ? stableUnique(payload.runIds) : null
  if (!runIds || runIds.some(id => !safeIdentifier(id))) {
    fail(ctx, "invalid-runs", "工作流选择格式无效。", "Invalid workflow run selection.")
  }
  if (runIds.length > 0 && !flowsAll.captured) {
    fail(ctx, "runs-unavailable", "流程运行记录当前未捕获，无法包含所选运行。", "Workflow runs were not captured and cannot be included.")
  }
  const availableRuns = new Map(flowsAll.runs.map(run => [run.id, run]))
  if (runIds.some(id => !availableRuns.has(id))) {
    fail(ctx, "runs-unavailable", "所选流程运行已变化或不可安全导出，请重新选择。", "A selected workflow run changed or cannot be exported safely. Select again.")
  }
  const selectedRuns = runIds.map(id => availableRuns.get(id))

  const blockers = []
  const exportedClaims = selectedRaw.map(claim => {
    const fields = {
      claim: typeof claim.claim === "string" ? claim.claim : "",
      method: typeof claim.method === "string" ? claim.method : "",
      limitations: typeof claim.limitations === "string" ? claim.limitations : "",
    }
    blockers.push(...fieldFindings("claim", claim.id, fields))
    return {
      id: claim.id,
      revision: Number.isInteger(claim.revision) && claim.revision >= 0 ? claim.revision : 0,
      claim: fields.claim,
      method: fields.method,
      limitations: fields.limitations,
      files: (Array.isArray(claim.files) ? claim.files : []).filter(isRecord).slice(0, MAX_EVIDENCE_PER_CLAIM).map(sanitizeEvidence),
      updatedAt: Number.isFinite(claim.updatedAt) ? claim.updatedAt : 0,
      authorChecked: claim.authorChecked === true,
    }
  })
  let exportBrief = null
  if (payload.includeBrief === true) {
    const brief = isRecord(state.brief) ? state.brief : {}
    exportBrief = {
      goal: typeof brief.goal === "string" ? brief.goal : "",
      environment: typeof brief.environment === "string" ? brief.environment : "",
      next: typeof brief.next === "string" ? brief.next : "",
    }
    blockers.push(...fieldFindings("brief", "brief", exportBrief))
  }
  let exportMemories = []
  if (payload.includeMemories === true) {
    const withdrawn = new Set((Array.isArray(state.claims) ? state.claims : []).filter(claim => claim?.withdrawn === true).map(claim => claim.id))
    exportMemories = (Array.isArray(state.memories) ? state.memories : [])
      .filter(memory => isRecord(memory) && memory.active === true && !withdrawn.has(memory.claimId) && selectedSet.has(memory.claimId) && safeIdentifier(memory.id))
      .slice(0, 500)
      .map(memory => {
        const fields = {text: typeof memory.text === "string" ? memory.text : ""}
        blockers.push(...fieldFindings("memory", memory.id, fields))
        return {
          id: memory.id,
          claimId: memory.claimId,
          revision: Number.isInteger(memory.revision) && memory.revision >= 0 ? memory.revision : selectedRaw.find(claim => claim.id === memory.claimId)?.revision || 0,
          text: fields.text,
        }
      })
  }
  if (blockers.length > 0) {
    return {
      ok: false,
      blockers,
      totals: {claims: exportedClaims.length, materials: selectedMaterials.length, totalBytes, omissions: 0, runs: selectedRuns.length},
    }
  }

  const omissions = buildOmissions(selectedRaw, materialInfo, selectedMaterials.map(item => item.path), materialInfo.hidden)
  const exportedMaterials = selectedMaterials.map(item => ({...item, cratePath: encodeCratePath(item.path)}))
  const baselineGaps = exportedMaterials.filter(item => item.baseline !== "match").map(item => ({
    path: item.path,
    baseline: item.baseline,
    recordedDigests: item.recordedDigests,
    unrecordedEvidence: item.unrecordedEvidence,
  }))
  const createdAt = new Date().toISOString()
  const title = titleFor(state)
  const manifest = makeManifest(title, createdAt, exportedClaims, exportedMaterials, omissions, {...flowsAll, runs: selectedRuns}, exportBrief, exportMemories)
  const manifestBuffer = Buffer.from(JSON.stringify(manifest, null, 2) + "\n", "utf8")
  if (manifestBuffer.length > MAX_TEXT_BYTES) {
    fail(ctx, "too-large", "交接元数据过大，请减少结论或备注。", "Handoff metadata is too large. Select fewer claims or omit optional text.")
  }
  if (detectUnsafe(manifestBuffer.toString("utf8")).size > 0) {
    fail(ctx, "unsafe-metadata", "交接元数据含不可导出的敏感文本或本机路径。", "Handoff metadata contains text that cannot be exported safely.")
  }
  const metadataBuffer = Buffer.from(JSON.stringify(makeCrate(title, createdAt, manifestBuffer, exportedMaterials, {...flowsAll, runs: selectedRuns}), null, 2) + "\n", "utf8")
  const files = [
    {path: CRATE_METADATA, data: metadataBuffer},
    {path: MANIFEST_PATH, data: manifestBuffer},
    ...exportedMaterials.map(item => ({path: `data/${item.path}`, data: item.buffer})),
  ]
  if (files.length > MAX_FILES) fail(ctx, "too-large", "交接包文件过多，请分批导出。", "Too many files for one handoff. Export in smaller batches.")
  const digest = sha256(Buffer.concat(files.map(file => Buffer.from(file.path + "\0" + sha256(file.data) + "\n", "utf8"))))
  const accessBoundary = makeAccessBoundary()
  const summary = {
    ok: true,
    digest,
    createdAt,
    title,
    claims: exportedClaims.map(claim => ({id: claim.id, revision: claim.revision, text: claim.claim})),
    memories: exportMemories,
    brief: exportBrief,
    materials: exportedMaterials.map(item => ({
      path: item.path, size: item.size, sha256: item.sha256, roles: item.roles, encodingFormat: item.encodingFormat,
      baseline: item.baseline, recordedDigests: item.recordedDigests, unrecordedEvidence: item.unrecordedEvidence,
    })),
    baselineGaps,
    omissions,
    workflows: {...flowsAll, runs: selectedRuns},
    accessBoundary,
    totals: {claims: exportedClaims.length, materials: exportedMaterials.length, totalBytes, omissions: omissions.length, baselineGaps: baselineGaps.length, runs: selectedRuns.length},
  }
  return {summary, files, createdAt}
}

async function snapshotState(ctx) {
  if (!ctx || typeof ctx.snapshot !== "function" || typeof ctx.root !== "string" || !path.isAbsolute(ctx.root)) {
    fail(ctx, "invalid-context", "交接模块缺少项目上下文。", "The handoff module is missing project context.")
  }
  const state = await ctx.snapshot()
  if (!isRecord(state)) fail(ctx, "invalid-state", "项目记录当前不可用。", "The project record is not available.")
  return state
}

function prunePreviews() {
  const now = Date.now()
  for (const [key, entry] of previews) if (entry.expiresAt <= now) previews.delete(key)
  while (previews.size > MAX_PREVIEWS) previews.delete(previews.keys().next().value)
}

async function overview(ctx) {
  const state = await snapshotState(ctx)
  const active = (Array.isArray(state.claims) ? state.claims : []).filter(claim => isRecord(claim) && claim.withdrawn !== true && safeIdentifier(claim.id))
  const inspected = await inspectMaterials(ctx, active)
  const flows = await loadFlows(ctx)
  const claims = active.map(claim => {
    const fields = {
      claim: typeof claim.claim === "string" ? claim.claim : "",
      method: typeof claim.method === "string" ? claim.method : "",
      limitations: typeof claim.limitations === "string" ? claim.limitations : "",
    }
    const blocked = Object.values(fields).some(value => detectUnsafe(value).size > 0)
    return {
      id: claim.id,
      revision: Number.isInteger(claim.revision) && claim.revision >= 0 ? claim.revision : 0,
      updatedAt: Number.isFinite(claim.updatedAt) ? claim.updatedAt : 0,
      claim: blocked ? message(ctx, "此结论含有不能导出的敏感文本或本机路径，已隐藏正文。", "This claim contains sensitive text or a local path that cannot be exported. Its text is hidden.") : fields.claim,
      method: blocked ? "" : fields.method,
      limitations: blocked ? "" : fields.limitations,
      blocked,
      evidencePaths: stableUnique((Array.isArray(claim.files) ? claim.files : []).filter(isRecord).map(file => safeRelativePath(file.path)).filter(Boolean)),
    }
  })
  const activeIds = new Set(claims.map(claim => claim.id))
  const withdrawnIds = new Set((Array.isArray(state.claims) ? state.claims : []).filter(claim => claim?.withdrawn === true).map(claim => claim.id))
  const brief = isRecord(state.brief) ? state.brief : {}
  return {
    ok: true,
    title: titleFor(state),
    claims,
    materials: [...inspected.map.values()].map(item => ({
      path: item.path,
      ok: item.ok === true,
      reason: item.ok ? null : item.reason || "unreadable",
      size: item.ok ? item.size : item.reportedSize ?? null,
      roles: item.roles,
      encodingFormat: item.ok ? item.encodingFormat : null,
      baseline: item.ok ? item.baseline : null,
      recordedDigests: item.ok ? item.recordedDigests : [],
      unrecordedEvidence: item.ok ? item.unrecordedEvidence : 0,
    })).sort((left, right) => left.path.localeCompare(right.path)),
    hiddenEvidence: inspected.hidden,
    briefAvailable: Object.values(brief).some(value => typeof value === "string" && value.trim().length > 0),
    memoryCount: (Array.isArray(state.memories) ? state.memories : []).filter(memory => isRecord(memory) && memory.active === true && !withdrawnIds.has(memory.claimId) && activeIds.has(memory.claimId)).length,
    workflows: flows,
    accessBoundary: makeAccessBoundary(),
    limits: {
      maxMaterialBytes: MAX_MATERIAL_BYTES,
      maxPackageBytes: MAX_PACKAGE_BYTES,
      maxMaterials: MAX_MATERIALS,
    },
  }
}

async function previewExport(ctx, payload) {
  const state = await snapshotState(ctx)
  const built = await buildPackage(ctx, payload, state)
  if (built.ok === false) return built
  prunePreviews()
  for (const [key, entry] of previews) if (entry.projectId === ctx.id) previews.delete(key)
  const token = randomUUID()
  const expiresAt = Date.now() + PREVIEW_TTL_MS
  previews.set(token, {
    projectId: ctx.id,
    expiresAt,
    digest: built.summary.digest,
    files: built.files,
    summary: built.summary,
  })
  return {
    ...built.summary,
    previewToken: token,
    expiresAt,
  }
}

async function electronDialog(ctx) {
  if (ctx.dialog && typeof ctx.dialog.showSaveDialog === "function") return ctx.dialog
  try {
    const electron = await import("electron")
    if (electron?.dialog) return electron.dialog
  } catch {}
  fail(ctx, "dialog-unavailable", "原生保存对话框当前不可用。", "The native save dialog is not available.")
}

function protectedTarget(ctx, target) {
  const protectedRoots = [ctx.root, ctx.dir, ctx.stateDir, ctx.configDir, ctx.profile]
    .filter(value => typeof value === "string" && path.isAbsolute(value))
    .map(value => path.resolve(value))
  return protectedRoots.some(root => inside(root, target))
}

async function destinationState(ctx, target) {
  if (path.dirname(target) === target) fail(ctx, "invalid-destination", "不能导出到磁盘根目录。", "Choose a new folder rather than a filesystem root.")
  if (protectedTarget(ctx, target)) {
    fail(ctx, "protected-destination", "请选择项目与工作台私有目录之外的新文件夹。", "Choose a new folder outside the project and workspace-private storage.")
  }
  let info = null
  try {
    info = await lstat(target)
  } catch (error) {
    if (error?.code !== "ENOENT") fail(ctx, "invalid-destination", "无法检查目标目录。", "The destination folder could not be checked.", error)
  }
  if (!info) return {exists: false}
  if (info.isSymbolicLink() || !info.isDirectory()) {
    fail(ctx, "destination-exists", "所选路径已存在，不会覆盖。请选择新文件夹。", "That path already exists and will not be overwritten. Choose a new folder.")
  }
  let entries
  try {
    entries = await readdir(target)
  } catch (error) {
    fail(ctx, "invalid-destination", "目标文件夹不可用。", "The destination folder is not usable.", error)
  }
  if (entries.length > 0) {
    fail(ctx, "destination-exists", "目标文件夹不为空，不会覆盖现有内容。请选择新文件夹。", "The destination folder is not empty and will not be overwritten. Choose a new folder.")
  }
  return {exists: true}
}

async function writeDirect(ctx, target, files) {
  const createdDirs = []
  const createdFiles = []
  try {
    for (const file of files) {
      const destination = path.join(target, ...file.path.split("/"))
      if (!inside(target, destination)) fail(ctx, "invalid-destination", "目标路径异常，已停止写入。", "The destination path is invalid. Writing stopped.")
      let parent = path.dirname(destination)
      const missing = []
      while (!samePath(parent, target) && !inside(target, parent) === false) {
        try {
          await lstat(parent)
          break
        } catch (error) {
          if (error?.code !== "ENOENT") throw error
          missing.push(parent)
          parent = path.dirname(parent)
        }
      }
      for (const dir of missing.reverse()) {
        await mkdir(dir, {mode: 0o700})
        createdDirs.push(dir)
      }
      await writeFile(destination, file.data, {flag: "wx", mode: 0o600})
      createdFiles.push(destination)
    }
  } catch (error) {
    for (const file of createdFiles.reverse()) await unlink(file).catch(() => {})
    for (const dir of createdDirs.reverse()) await rm(dir, {recursive: true, force: true}).catch(() => {})
    throw error
  }
}

async function writePackage(ctx, target, files) {
  const destination = await destinationState(ctx, target)
  if (destination.exists) {
    try {
      await writeDirect(ctx, target, files)
    } catch (error) {
      fail(ctx, "write-failed", "无法写入新文件夹，未完成导出。", "The new folder could not be written, so export did not complete.", error)
    }
    return
  }
  const parent = path.dirname(target)
  const parentInfo = await lstat(parent).catch(error => {
    fail(ctx, "invalid-destination", "新文件夹的父目录不存在。", "The parent of the new folder does not exist.", error)
  })
  if (parentInfo.isSymbolicLink() || !parentInfo.isDirectory()) {
    fail(ctx, "invalid-destination", "新文件夹的父目录不可用。", "The parent of the new folder is not usable.")
  }
  const staging = path.join(parent, `.scinexus-handoff-${randomUUID()}.tmp`)
  let createdFiles = []
  try {
    await mkdir(staging, {mode: 0o700})
    for (const file of files) {
      const destinationFile = path.join(staging, ...file.path.split("/"))
      if (!inside(staging, destinationFile)) throw new Error("Invalid package path")
      await mkdir(path.dirname(destinationFile), {recursive: true, mode: 0o700})
      await writeFile(destinationFile, file.data, {flag: "wx", mode: 0o600})
      createdFiles.push(destinationFile)
    }
    await rename(staging, target)
  } catch (error) {
    await rm(staging, {recursive: true, force: true}).catch(() => {})
    if (error?.code === "EEXIST" || error?.code === "EPERM" || error?.code === "ENOTEMPTY") {
      fail(ctx, "destination-exists", "目标路径刚刚被占用，不会覆盖。请重新导出到新文件夹。", "The destination was occupied before export finished and was not overwritten. Export again to a new folder.", error)
    }
    fail(ctx, "write-failed", "无法写入新文件夹，未完成导出。", "The new folder could not be written, so export did not complete.", error)
  }
}

async function exportPreview(ctx, payload) {
  if (!isRecord(payload) || typeof payload.previewToken !== "string") {
    fail(ctx, "preview-required", "请先生成并检查交接预览，再选择保存位置。", "Generate and review the handoff preview before choosing a destination.")
  }
  const entry = previews.get(payload.previewToken)
  if (!entry || entry.expiresAt <= Date.now() || entry.projectId !== ctx.id) {
    if (entry && entry.expiresAt <= Date.now()) previews.delete(payload.previewToken)
    fail(ctx, "preview-expired", "交接预览已过期或不属于当前项目，请重新预览。", "The handoff preview expired or belongs to another project. Preview again.")
  }
  await ctx.assertCurrent?.()
  if (payload.digest !== undefined && payload.digest !== entry.digest) {
    fail(ctx, "preview-mismatch", "当前选择与已确认的预览不一致，请重新预览。", "The current selection differs from the reviewed preview. Preview again.")
  }
  const dialog = await electronDialog(ctx)
  const createdAt = new Date(entry.summary.createdAt)
  const stamp = Number.isNaN(createdAt.getTime()) ? new Date() : createdAt
  const suggested = `SciNexus-handoff-${stamp.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}`
  let chosen
  try {
    chosen = await dialog.showSaveDialog(ctx.win, {
      title: message(ctx, "选择新文件夹以保存交接包", "Choose a new folder for the handoff package"),
      defaultPath: suggested,
      buttonLabel: message(ctx, "保存交接包", "Save handoff"),
    })
  } catch (error) {
    fail(ctx, "dialog-failed", "无法打开原生保存对话框。", "The native save dialog could not be opened.", error)
  }
  if (!chosen || chosen.canceled || typeof chosen.filePath !== "string" || !chosen.filePath.trim()) return {cancelled: true}
  const target = path.resolve(chosen.filePath)
  await ctx.assertCurrent?.()
  if (entry.expiresAt <= Date.now() || previews.get(payload.previewToken) !== entry) {
    fail(ctx, "preview-expired", "交接预览已失效，请重新预览。", "The handoff preview is no longer valid. Preview again.")
  }
  await writePackage(ctx, target, entry.files)
  previews.delete(payload.previewToken)
  return {
    ok: true,
    cancelled: false,
    folder: path.basename(target),
    digest: entry.summary.digest,
    totals: {...entry.summary.totals, files: entry.files.length},
    workflows: {captured: entry.summary.workflows.captured, runs: entry.summary.workflows.runs.length},
  }
}

function parseJson(buffer, ctx, label) {
  let text
  try {
    text = buffer.toString("utf8").replace(/^\uFEFF/, "")
  } catch {
    fail(ctx, "invalid-package", message(ctx, `${label} 无法解码。`, `${label} could not be decoded.`))
  }
  if (text.includes("\uFFFD")) fail(ctx, "invalid-package", message(ctx, `${label} 不是有效的 UTF-8。`, `${label} is not valid UTF-8.`))
  try {
    return JSON.parse(text)
  } catch {
    fail(ctx, "invalid-package", message(ctx, `${label} 不是有效的 JSON。`, `${label} is not valid JSON.`))
  }
}

function assertJsonSafe(value, ctx, label) {
  let nodes = 0
  const stack = [{value, depth: 0}]
  while (stack.length) {
    const {value: current, depth} = stack.pop()
    nodes += 1
    if (nodes > MAX_JSON_NODES || depth > 24) {
      fail(ctx, "invalid-package", message(ctx, `${label} 结构过大或嵌套过深。`, `${label} is too large or too deeply nested.`))
    }
    if (typeof current === "string") {
      if (detectUnsafe(current).size > 0) {
        fail(ctx, "unsafe-package", message(ctx, `${label} 含有疑似凭据、控制字符或本机绝对路径，已拒绝导入。`, `${label} contains a possible credential, control character, or local absolute path. Import was refused.`))
      }
      continue
    }
    if (!current || typeof current !== "object") continue
    if (Array.isArray(current)) {
      for (const item of current) stack.push({value: item, depth: depth + 1})
      continue
    }
    for (const key of Object.keys(current)) {
      if (FORBIDDEN_KEYS.has(key.toLowerCase()) || detectUnsafe(key).size > 0) {
        fail(ctx, "unsafe-package", message(ctx, `${label} 含有不允许的权限、凭据或可执行字段，已拒绝导入。`, `${label} contains a disallowed authorization, credential, or executable field. Import was refused.`))
      }
      stack.push({value: current[key], depth: depth + 1})
    }
  }
}

function objectAt(value, allowed, ctx, label, required = []) {
  if (!isRecord(value)) fail(ctx, "invalid-package", message(ctx, `${label} 格式无效。`, `${label} has an invalid shape.`))
  const keys = Object.keys(value)
  if (keys.some(key => !allowed.includes(key)) || required.some(key => !Object.hasOwn(value, key))) {
    fail(ctx, "invalid-package", message(ctx, `${label} 含有不支持或缺失的字段。`, `${label} has unsupported or missing fields.`))
  }
  return value
}

function stringAt(value, max, ctx, label, optional = false) {
  if (optional && value === undefined) return ""
  if (typeof value !== "string" || value.length > max) fail(ctx, "invalid-package", message(ctx, `${label} 文本无效。`, `${label} has invalid text.`))
  return value
}

function validateManifest(value, ctx) {
  const m = objectAt(value, [
    "schema", "formatVersion", "packageId", "createdAt", "title", "generator", "accessBoundary",
    "brief", "claims", "memories", "materials", "omissions", "workflows",
  ], ctx, "scinexus-handoff.json", ["schema", "formatVersion", "packageId", "createdAt", "title", "generator", "accessBoundary", "brief", "claims", "memories", "materials", "omissions", "workflows"])
  if (m.schema !== HANDOFF_SCHEMA || m.formatVersion !== 1) {
    fail(ctx, "unsupported-package", message(ctx, "交接包版本不受支持，需要 scinexus.handoff.v1。", "Unsupported handoff version. scinexus.handoff.v1 is required."))
  }
  if (!safeIdentifier(m.packageId) || !Number.isFinite(Date.parse(m.createdAt))) {
    fail(ctx, "invalid-package", message(ctx, "交接包标识或创建时间无效。", "The package identifier or creation time is invalid."))
  }
  stringAt(m.title, 160, ctx, "title")
  const generator = objectAt(m.generator, ["name", "version"], ctx, "generator", ["name", "version"])
  if (generator.name !== "SciNexus" || generator.version !== "handoff-1") fail(ctx, "unsupported-package", message(ctx, "交接包生成器不受支持。", "Unsupported handoff generator."))
  const boundary = objectAt(m.accessBoundary, ["mode", "inheritsAuthorizations", "executesWorkflows", "enablesReview"], ctx, "accessBoundary", ["mode", "inheritsAuthorizations", "executesWorkflows", "enablesReview"])
  if (boundary.mode !== "read-only-preview" || boundary.inheritsAuthorizations !== false || boundary.executesWorkflows !== false || boundary.enablesReview !== false) {
    fail(ctx, "invalid-package", message(ctx, "交接包声明了不允许的权限或执行模式。", "The package declares a disallowed authorization or execution mode."))
  }
  if (m.brief !== null) {
    const brief = objectAt(m.brief, ["goal", "environment", "next"], ctx, "brief", ["goal", "environment", "next"])
    for (const key of ["goal", "environment", "next"]) stringAt(brief[key], 100_000, ctx, `brief.${key}`)
  }
  if (!Array.isArray(m.claims) || m.claims.length < 1 || m.claims.length > MAX_MATERIALS) fail(ctx, "invalid-package", message(ctx, "交接包需要至少一条结论。", "The package needs at least one claim."))
  const claimIds = new Set()
  for (const claim of m.claims) {
    const row = objectAt(claim, ["id", "revision", "claim", "method", "limitations", "files", "updatedAt", "authorChecked"], ctx, "claim", ["id", "revision", "claim", "method", "limitations", "files", "updatedAt", "authorChecked"])
    if (!safeIdentifier(row.id) || claimIds.has(row.id) || !Number.isInteger(row.revision) || row.revision < 0 || !Number.isFinite(row.updatedAt) || typeof row.authorChecked !== "boolean") {
      fail(ctx, "invalid-package", message(ctx, "结论标识或修订字段无效。", "A claim identifier or revision field is invalid."))
    }
    claimIds.add(row.id)
    for (const key of ["claim", "method", "limitations"]) stringAt(row[key], 100_000, ctx, `claim.${key}`)
    if (!Array.isArray(row.files) || row.files.length > MAX_EVIDENCE_PER_CLAIM) fail(ctx, "invalid-package", message(ctx, "证据列表无效。", "A claim evidence list is invalid."))
    for (const file of row.files) {
      const evidence = objectAt(file, ["path", "role", "digest", "status", "locator", "size", "modified"], ctx, "evidence", ["path", "role", "digest", "status", "locator"])
      if (evidence.path !== null && safeRelativePath(evidence.path) !== evidence.path) fail(ctx, "unsafe-package", message(ctx, "证据路径越出项目范围，已拒绝导入。", "An evidence path escapes the project scope. Import was refused."))
      if (!ROLES.has(evidence.role) || !EVIDENCE_STATUS.has(evidence.status) || (evidence.digest !== "" && !/^[a-f0-9]{64}$/.test(evidence.digest))) {
        fail(ctx, "invalid-package", message(ctx, "证据的角色、状态或摘要无效。", "An evidence role, status, or digest is invalid."))
      }
      stringAt(evidence.locator, 500, ctx, "evidence.locator")
      if (evidence.size !== undefined && (!Number.isFinite(evidence.size) || evidence.size < 0)) fail(ctx, "invalid-package", message(ctx, "证据大小无效。", "An evidence size is invalid."))
      if (evidence.modified !== undefined) stringAt(evidence.modified, 64, ctx, "evidence.modified")
    }
  }
  if (!Array.isArray(m.memories) || m.memories.length > 500) fail(ctx, "invalid-package", message(ctx, "记忆列表无效。", "The memory list is invalid."))
  for (const memory of m.memories) {
    const row = objectAt(memory, ["id", "claimId", "revision", "text"], ctx, "memory", ["id", "claimId", "revision", "text"])
    if (!safeIdentifier(row.id) || !claimIds.has(row.claimId) || !Number.isInteger(row.revision) || row.revision < 0) fail(ctx, "invalid-package", message(ctx, "记忆来源或修订无效。", "A memory source or revision is invalid."))
    stringAt(row.text, 100_000, ctx, "memory.text")
  }
  if (!Array.isArray(m.materials) || m.materials.length > MAX_MATERIALS) fail(ctx, "invalid-package", message(ctx, "资料列表无效。", "The material list is invalid."))
  const paths = new Set()
  const cratePaths = new Set()
  for (const material of m.materials) {
    const row = objectAt(material, [
      "path", "cratePath", "roles", "evidencePaths", "sha256", "size", "encodingFormat",
      "baseline", "recordedDigests", "unrecordedEvidence",
    ], ctx, "material", ["path", "cratePath", "roles", "evidencePaths", "sha256", "size", "encodingFormat"])
    if (!safeRelativePath(row.path) || row.path !== safeRelativePath(row.path) || paths.has(row.path) || row.cratePath !== encodeCratePath(row.path) || cratePaths.has(row.cratePath)) {
      fail(ctx, "unsafe-package", message(ctx, "资料路径越界、重复或与 RO-Crate 标识不一致，已拒绝导入。", "A material path is unsafe, duplicated, or inconsistent with its RO-Crate identifier. Import was refused."))
    }
    if (fulltextPath(row.path) || executableName(row.path)) {
      fail(ctx, "unsafe-package", message(ctx, "交接包含有全文或可执行程序，已拒绝导入。", "The package contains full text or an executable program. Import was refused."))
    }
    if (!Array.isArray(row.roles) || row.roles.length < 1 || row.roles.some(role => !ROLES.has(role))) fail(ctx, "invalid-package", message(ctx, "资料角色无效。", "A material role is invalid."))
    if (!Array.isArray(row.evidencePaths) || row.evidencePaths.length < 1 || row.evidencePaths.some(item => safeRelativePath(item) !== item)) fail(ctx, "invalid-package", message(ctx, "资料引用路径无效。", "A material reference path is invalid."))
    if (!/^[a-f0-9]{64}$/.test(row.sha256) || !Number.isInteger(row.size) || row.size < 0 || row.size > MAX_MATERIAL_BYTES) fail(ctx, "invalid-package", message(ctx, "资料摘要或大小无效。", "A material digest or size is invalid."))
    stringAt(row.encodingFormat, 120, ctx, "material.encodingFormat")
    const baselineKeys = ["baseline", "recordedDigests", "unrecordedEvidence"]
    const baselinePresent = baselineKeys.filter(key => Object.hasOwn(row, key))
    if (baselinePresent.length !== 0 && baselinePresent.length !== baselineKeys.length) {
      fail(ctx, "invalid-package", message(ctx, "资料的历史依据比对字段不完整。", "A material has incomplete historical-basis comparison fields."))
    }
    const linkedEvidence = m.claims.flatMap(claim => claim.files).filter(file => file.path === row.path)
    const derivedRecorded = stableUnique(linkedEvidence.filter(file => /^[a-f0-9]{64}$/.test(file.digest)).map(file => file.digest))
    const derivedUnrecorded = linkedEvidence.filter(file => !/^[a-f0-9]{64}$/.test(file.digest)).length
    const derivedBaseline = derivedRecorded.length === 0 ? "unrecorded"
      : derivedRecorded.some(digest => digest !== row.sha256) ? "mismatch"
        : derivedUnrecorded > 0 ? "partial" : "match"
    if (baselinePresent.length) {
      if (!["match", "mismatch", "unrecorded", "partial"].includes(row.baseline) ||
          !Array.isArray(row.recordedDigests) || row.recordedDigests.length !== derivedRecorded.length ||
          row.recordedDigests.some(value => !/^[a-f0-9]{64}$/.test(value)) ||
          stableUnique(row.recordedDigests).length !== row.recordedDigests.length ||
          row.recordedDigests.some(value => !derivedRecorded.includes(value)) ||
          !Number.isInteger(row.unrecordedEvidence) || row.unrecordedEvidence !== derivedUnrecorded ||
          row.baseline !== derivedBaseline) {
        fail(ctx, "invalid-package", message(ctx, "资料的历史依据比对与结论证据记录不一致。", "A material’s historical-basis comparison disagrees with the claim evidence records."))
      }
    } else {
      row.baseline = derivedBaseline
      row.recordedDigests = derivedRecorded
      row.unrecordedEvidence = derivedUnrecorded
    }
    paths.add(row.path)
    cratePaths.add(row.cratePath)
  }
  if (!Array.isArray(m.omissions) || m.omissions.length > 1000) fail(ctx, "invalid-package", message(ctx, "缺件清单无效。", "The omission list is invalid."))
  for (const omission of m.omissions) {
    const row = objectAt(omission, ["reason", "path", "count"], ctx, "omission", ["reason"])
    if (!OMISSION_REASONS.has(row.reason)) fail(ctx, "invalid-package", message(ctx, "缺件原因无效。", "An omission reason is invalid."))
    if (row.path !== undefined && safeRelativePath(row.path) !== row.path) fail(ctx, "unsafe-package", message(ctx, "缺件路径越界，已拒绝导入。", "An omitted path escapes the project scope. Import was refused."))
    if (row.count !== undefined && (!Number.isInteger(row.count) || row.count < 0 || row.count > MAX_FILES)) fail(ctx, "invalid-package", message(ctx, "缺件计数无效。", "An omission count is invalid."))
    if (row.reason === "not-selected" && row.path !== undefined) fail(ctx, "invalid-package", message(ctx, "未选资料的缺件记录无效。", "An unselected-material omission is invalid."))
  }
  const wf = objectAt(m.workflows, ["captured", "reason", "hiddenRuns", "runs"], ctx, "workflows", ["captured", "reason", "hiddenRuns", "runs"])
  if (typeof wf.captured !== "boolean" || !Number.isInteger(wf.hiddenRuns) || wf.hiddenRuns < 0 || !Array.isArray(wf.runs) || wf.runs.length > MAX_RUNS) fail(ctx, "invalid-package", message(ctx, "流程运行记录格式无效。", "The workflow run record is invalid."))
  if (wf.reason !== null && typeof wf.reason !== "string") fail(ctx, "invalid-package", message(ctx, "流程未捕获原因无效。", "The workflow capture reason is invalid."))
  if (!wf.captured && wf.runs.length > 0) fail(ctx, "invalid-package", message(ctx, "未捕获流程却声明了运行记录。", "Workflow runs are present while capture is marked unavailable."))
  const runIds = new Set()
  for (const run of wf.runs) {
    const row = objectAt(run, ["id", "title", "status", "inputs", "outputs"], ctx, "run", ["id", "title", "status", "inputs", "outputs"])
    if (!safeIdentifier(row.id) || runIds.has(row.id)) fail(ctx, "invalid-package", message(ctx, "流程运行标识无效。", "A workflow run identifier is invalid."))
    runIds.add(row.id)
    stringAt(row.title, 200, ctx, "run.title")
    stringAt(row.status, 80, ctx, "run.status")
    for (const key of ["inputs", "outputs"]) {
      if (!Array.isArray(row[key]) || row[key].length > MAX_RUN_PATHS || row[key].some(item => safeRelativePath(item) !== item && !safeWorkflowReceiptPath(item, row.id))) {
        fail(ctx, "invalid-package", message(ctx, "流程路径无效或越界。", "A workflow path is invalid or escapes the project scope."))
      }
    }
  }
  return {manifest: m, paths, cratePaths, runIds}
}

function hasType(entity, type) {
  return entity?.["@type"] === type || Array.isArray(entity?.["@type"]) && entity["@type"].includes(type)
}

function validateCrate(value, ctx, manifestInfo, expectedPayload) {
  const crate = objectAt(value, ["@context", "@graph"], ctx, "ro-crate-metadata.json", ["@context", "@graph"])
  if (crate["@context"] !== ROCRATE_CONTEXT || !Array.isArray(crate["@graph"]) || crate["@graph"].length > 500) {
    fail(ctx, "invalid-crate", message(ctx, "不是受支持的 RO-Crate 1.2 元数据。", "This is not supported RO-Crate 1.2 metadata."))
  }
  const graph = new Map()
  for (const entity of crate["@graph"]) {
    if (!isRecord(entity) || typeof entity["@id"] !== "string" || graph.has(entity["@id"])) fail(ctx, "invalid-crate", message(ctx, "RO-Crate 实体标识重复或缺失。", "An RO-Crate entity identifier is duplicated or missing."))
    graph.set(entity["@id"], entity)
  }
  const descriptor = graph.get(CRATE_METADATA)
  const root = graph.get("./")
  if (!descriptor || !hasType(descriptor, "CreativeWork") || descriptor.about?.["@id"] !== "./" || descriptor.conformsTo?.["@id"] !== ROCRATE_PROFILE) {
    fail(ctx, "invalid-crate", message(ctx, "RO-Crate 元数据描述实体无效。", "The RO-Crate metadata descriptor is invalid."))
  }
  if (!root || !hasType(root, "Dataset") || root.conformsTo?.["@id"] !== ROCRATE_PROFILE || !Array.isArray(root.hasPart)) {
    fail(ctx, "invalid-crate", message(ctx, "RO-Crate 根数据集无效。", "The RO-Crate root dataset is invalid."))
  }
  const hasPart = new Set()
  for (const entry of root.hasPart) {
    if (!isRecord(entry) || typeof entry["@id"] !== "string" || hasPart.has(entry["@id"])) fail(ctx, "invalid-crate", message(ctx, "RO-Crate 部件引用无效。", "An RO-Crate part reference is invalid."))
    hasPart.add(entry["@id"])
  }
  const expectedIds = new Set(expectedPayload.keys())
  if (hasPart.size !== expectedIds.size || [...hasPart].some(id => !expectedIds.has(id))) {
    fail(ctx, "invalid-crate", message(ctx, "RO-Crate 声明的内容与实际交接清单不一致。", "The RO-Crate parts do not match the handoff payload."))
  }
  for (const [id, expected] of expectedPayload) {
    const entity = graph.get(id)
    if (!entity || !hasType(entity, "File") || typeof entity.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(entity.sha256)) {
      fail(ctx, "invalid-crate", message(ctx, "RO-Crate 文件实体缺少有效摘要。", "An RO-Crate file entity is missing a valid digest."))
    }
    if (entity.sha256 !== expected.sha256) {
      fail(ctx, "invalid-crate", message(ctx, "RO-Crate 与交接清单的摘要不一致。", "The RO-Crate digest disagrees with the handoff manifest."))
    }
  }
  const expectedRunIds = new Set([...manifestInfo.runIds].map(runId => runFragment(runId)))
  if (root.mentions !== undefined) {
    if (!Array.isArray(root.mentions) || root.mentions.some(item => !isRecord(item) || typeof item["@id"] !== "string") ||
        root.mentions.length !== expectedRunIds.size || root.mentions.some(item => !expectedRunIds.has(item["@id"]))) {
      fail(ctx, "invalid-crate", message(ctx, "RO-Crate 的流程引用与交接清单不一致。", "The RO-Crate workflow references disagree with the handoff manifest."))
    }
  }
  for (const runId of expectedRunIds) {
    if (!hasType(graph.get(runId), "CreateAction")) {
      fail(ctx, "invalid-crate", message(ctx, "RO-Crate 缺少交接清单声明的流程运行实体。", "The RO-Crate is missing a declared workflow run entity."))
    }
  }
  for (const id of graph.keys()) {
    if (id === CRATE_METADATA || id === "./" || expectedIds.has(id)) continue
    const entity = graph.get(id)
    if (!expectedRunIds.has(id) || !hasType(entity, "CreateAction")) {
      fail(ctx, "invalid-crate", message(ctx, "RO-Crate 含有未声明的实体，已拒绝导入。", "The RO-Crate contains an unexpected entity. Import was refused."))
    }
  }
  return {descriptor: true, root: true, entities: graph.size}
}

async function walkPackage(root, ctx) {
  const files = new Set()
  const directories = new Set()
  let total = 0
  const visit = async (dir, prefix, depth) => {
    if (depth > MAX_DEPTH) fail(ctx, "invalid-package", message(ctx, "交接目录层级过深。", "The handoff directory is too deep."))
    const entries = await readdir(dir, {withFileTypes: true})
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      if (entry.name === "." || entry.name === ".." || entry.name.includes("/") || entry.name.includes("\\") || detectUnsafe(entry.name).size > 0) {
        fail(ctx, "unsafe-package", message(ctx, "交接目录含有不安全名称。", "The handoff directory contains an unsafe name."))
      }
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name
      if (!safeRelativePath(relative)) fail(ctx, "unsafe-package", message(ctx, "交接目录含有隐藏、保留或不可移植名称。", "The handoff directory contains a hidden, reserved, or non-portable name."))
      const full = path.join(dir, entry.name)
      let info
      try {
        info = await lstat(full)
      } catch {
        fail(ctx, "unreadable-package", message(ctx, "交接目录内有项目无法读取。", "An item in the handoff directory could not be read."))
      }
      if (info.isSymbolicLink() || entry.isSymbolicLink()) {
        fail(ctx, "unsafe-package", message(ctx, "交接包含有符号链接或目录联接，已拒绝导入。", "The package contains a symbolic link or junction. Import was refused."))
      }
      const canonical = await realpath(full).catch(() => null)
      if (!canonical || !inside(root, canonical)) fail(ctx, "unsafe-package", message(ctx, "交接包路径越过所选目录，已拒绝导入。", "A package path escapes the selected directory. Import was refused."))
      if (info.isDirectory()) {
        if (depth === 0 && !["metadata", "data"].includes(relative)) fail(ctx, "unsafe-package", message(ctx, "交接包含有未声明的顶层目录。", "The package contains an undeclared top-level directory."))
        if (relative.startsWith("metadata/")) fail(ctx, "unsafe-package", message(ctx, "交接元数据目录含未声明的子目录。", "The metadata directory contains an undeclared subdirectory."))
        directories.add(relative)
        await visit(full, relative, depth + 1)
        continue
      }
      if (!info.isFile() || info.nlink > 1) fail(ctx, "unsafe-package", message(ctx, "交接包含有非普通文件或硬链接，已拒绝导入。", "The package contains a non-regular file or hard link. Import was refused."))
      if (files.size >= MAX_FILES) fail(ctx, "too-large", message(ctx, "交接包文件数超过上限。", "The package exceeds the file-count limit."))
      if (relative === CRATE_METADATA || relative === MANIFEST_PATH) {
        if (info.size > MAX_CRATE_BYTES) fail(ctx, "too-large", message(ctx, "交接元数据超过大小上限。", "The package metadata exceeds its size limit."))
      } else if (relative.startsWith("data/")) {
        if (info.size > MAX_MATERIAL_BYTES) fail(ctx, "too-large", message(ctx, "交接包内有资料超过 16 MB 上限。", "A packaged material exceeds the 16 MB limit."))
      } else if (relative !== "README.md") {
        fail(ctx, "unsafe-package", message(ctx, "交接包含有未声明的文件，已拒绝导入。", "The package contains an undeclared file. Import was refused."))
      }
      total += info.size
      if (total > MAX_IMPORT_BYTES) fail(ctx, "too-large", message(ctx, "交接包总大小超过上限。", "The package exceeds the total size limit."))
      files.add(relative)
    }
  }
  await visit(root, "", 0)
  return {files, directories, total}
}

async function readPackageFile(root, relative, maxBytes, ctx) {
  const full = path.join(root, ...relative.split("/"))
  if (!inside(root, full)) fail(ctx, "unsafe-package", message(ctx, "交接路径越界，已拒绝导入。", "A package path escapes the selected directory. Import was refused."))
  const read = await readRegular(full, maxBytes, root)
  if (!read.ok) {
    if (read.reason === "symlink") fail(ctx, "unsafe-package", message(ctx, "交接包文件链接到目录之外，已拒绝导入。", "A package file links outside the directory. Import was refused."))
    if (read.reason === "large") fail(ctx, "too-large", message(ctx, "交接包文件超过大小上限。", "A package file exceeds the size limit."))
    return {ok: false, reason: read.reason}
  }
  return {ok: true, data: read.data, size: read.size}
}

function excerptFor(data, relative) {
  if (!textLike(relative) || data.length > 512 * 1024) return ""
  const text = data.toString("utf8")
  if (text.includes("\uFFFD")) return ""
  return text.slice(0, 2000)
}

async function inspectPackageDirectory(ctx, selected) {
  if (typeof selected !== "string" || !selected || selected.includes("\0") || !path.isAbsolute(selected)) {
    fail(ctx, "invalid-directory", "所选交接目录无效。", "The selected handoff directory is invalid.")
  }
  let rootInfo
  try {
    rootInfo = await lstat(selected)
  } catch {
    fail(ctx, "invalid-directory", "所选交接目录不存在或不可读。", "The selected handoff directory does not exist or cannot be read.")
  }
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    fail(ctx, "unsafe-package", message(ctx, "请选择实际的交接目录，不使用符号链接或目录联接。", "Select a real handoff directory, not a symbolic link or junction."))
  }
  const canonical = await realpath(selected).catch(() => null)
  if (!canonical || !samePath(path.resolve(selected), canonical)) {
    fail(ctx, "unsafe-package", message(ctx, "所选目录经过链接路径，已拒绝读取。", "The selected directory resolves through a link and was refused."))
  }
  const walked = await walkPackage(canonical, ctx)
  if (!walked.files.has(CRATE_METADATA) || !walked.files.has(MANIFEST_PATH)) {
    fail(ctx, "invalid-package", message(ctx, "目录缺少 ro-crate-metadata.json 或 SciNexus 交接清单。", "The directory is missing ro-crate-metadata.json or the SciNexus handoff manifest."))
  }
  const crateRead = await readPackageFile(canonical, CRATE_METADATA, MAX_CRATE_BYTES, ctx)
  const manifestRead = await readPackageFile(canonical, MANIFEST_PATH, MAX_CRATE_BYTES, ctx)
  if (!crateRead.ok || !manifestRead.ok) fail(ctx, "invalid-package", message(ctx, "交接元数据不完整或不可读。", "The handoff metadata is incomplete or unreadable."))
  const crate = parseJson(crateRead.data, ctx, "ro-crate-metadata.json")
  const manifestJson = parseJson(manifestRead.data, ctx, "scinexus-handoff.json")
  assertJsonSafe(crate, ctx, "ro-crate-metadata.json")
  assertJsonSafe(manifestJson, ctx, "scinexus-handoff.json")
  const validated = validateManifest(manifestJson, ctx)
  const manifest = validated.manifest
  const expectedPayload = new Map()
  const actualToCrate = new Map([[MANIFEST_PATH, MANIFEST_PATH]])
  expectedPayload.set(MANIFEST_PATH, {sha256: sha256(manifestRead.data), size: manifestRead.size})
  if (walked.files.has("README.md")) {
    const read = await readPackageFile(canonical, "README.md", MAX_CRATE_BYTES, ctx)
    if (!read.ok) fail(ctx, "invalid-package", message(ctx, "随包 README 不完整或不可读。", "The accompanying README is incomplete or unreadable."))
    const text = read.data.toString("utf8")
    if (detectUnsafe(text).size > 0) fail(ctx, "unsafe-package", message(ctx, "README 含有疑似凭据或本机路径，已拒绝导入。", "The README contains a possible credential or local path. Import was refused."))
    expectedPayload.set("README.md", {sha256: sha256(read.data), size: read.size})
    actualToCrate.set("README.md", "README.md")
  }
  for (const material of manifest.materials) {
    expectedPayload.set(material.cratePath, {sha256: material.sha256, size: material.size})
    actualToCrate.set(`data/${material.path}`, material.cratePath)
  }
  for (const relative of walked.files) {
    if (relative === CRATE_METADATA || relative === MANIFEST_PATH || relative === "README.md") continue
    if (!relative.startsWith("data/") || !actualToCrate.has(relative)) {
      fail(ctx, "unsafe-package", message(ctx, "交接包含有未声明或不可移植的资料路径，已拒绝导入。", "The package contains an undeclared or non-portable material path. Import was refused."))
    }
  }
  const crateInfo = validateCrate(crate, ctx, validated, expectedPayload)
  const boundary = makeAccessBoundary()
  const materials = []
  for (const material of manifest.materials) {
    const storedPath = `data/${material.path}`
    let status = "missing"
    let actualData = null
    if (walked.files.has(storedPath)) {
      const read = await readPackageFile(canonical, storedPath, MAX_MATERIAL_BYTES, ctx)
      if (!read.ok) {
        status = read.reason === "missing" ? "missing" : "mismatch"
      } else {
        actualData = read.data
        if (executableMagic(actualData)) {
          fail(ctx, "unsafe-package", message(ctx, "交接包内含伪装为资料的可执行二进制，已拒绝导入。", "The package contains an executable binary disguised as material. Import was refused."))
        }
        const findings = detectUnsafe(actualData.toString("utf8"))
        if (findings.size > 0) {
          fail(ctx, "unsafe-package", message(ctx, "交接资料含有疑似凭据或本机绝对路径，已拒绝导入。", "A packaged material contains a possible credential or local absolute path. Import was refused."))
        }
        status = sha256(actualData) === material.sha256 && actualData.length === material.size ? "verified" : "mismatch"
      }
    }
    materials.push({
      path: material.path,
      cratePath: material.cratePath,
      roles: material.roles,
      evidencePaths: material.evidencePaths,
      size: material.size,
      sha256: material.sha256,
      encodingFormat: material.encodingFormat,
      status,
      excerpt: status === "verified" && actualData ? excerptFor(actualData, material.path) : "",
      baseline: material.baseline,
      recordedDigests: [...material.recordedDigests],
      unrecordedEvidence: material.unrecordedEvidence,
    })
  }
  const missing = materials.filter(item => item.status !== "verified").map(item => ({path: item.path, status: item.status}))
  const baselineGaps = materials.filter(item => item.baseline !== "match").map(item => ({
    path: item.path,
    baseline: item.baseline,
    recordedDigests: [...item.recordedDigests],
    unrecordedEvidence: item.unrecordedEvidence,
  }))
  const claims = manifest.claims.map(claim => ({
    id: claim.id,
    revision: claim.revision,
    claim: claim.claim,
    method: claim.method,
    limitations: claim.limitations,
    updatedAt: claim.updatedAt,
    authorChecked: claim.authorChecked,
    files: claim.files.map(file => ({...file})),
  }))
  const workflows = {
    captured: manifest.workflows.captured,
    reason: manifest.workflows.reason,
    hiddenRuns: manifest.workflows.hiddenRuns,
    runs: manifest.workflows.runs.map(run => ({...run, inputs: [...run.inputs], outputs: [...run.outputs]})),
  }
  return {
    ok: true,
    accessBoundary: boundary,
    package: {
      title: manifest.title,
      createdAt: manifest.createdAt,
      format: "RO-Crate 1.2",
      schema: manifest.schema,
      version: manifest.formatVersion,
      entityCount: crateInfo.entities,
    },
    claims,
    brief: manifest.brief ? {...manifest.brief} : null,
    memories: manifest.memories.map(memory => ({...memory})),
    materials,
    baselineGaps,
    omissions: manifest.omissions.map(item => ({...item})),
    missing,
    hasGaps: missing.length > 0 || baselineGaps.length > 0 || manifest.omissions.some(item => ["missing", "fulltext", "large"].includes(item.reason)),
    workflows,
    counts: {
      claims: claims.length,
      materials: materials.length,
      verified: materials.filter(item => item.status === "verified").length,
      missing: materials.filter(item => item.status === "missing").length,
      mismatch: materials.filter(item => item.status === "mismatch").length,
      baselineGaps: baselineGaps.length,
      omissions: manifest.omissions.length,
      runs: workflows.runs.length,
    },
  }
}

async function importDirectory(ctx, payload) {
  if (!ctx) fail(ctx, "invalid-context", "交接模块缺少窗口上下文。", "The handoff module is missing window context.")
  let dialog = ctx.dialog && typeof ctx.dialog.showOpenDialog === "function" ? ctx.dialog : null
  if (!dialog) {
    const electron = await import("electron").catch(() => null)
    dialog = electron?.dialog
  }
  if (!dialog || typeof dialog.showOpenDialog !== "function") {
    fail(ctx, "dialog-unavailable", "原生目录选择对话框当前不可用。", "The native folder picker is not available.")
  }
  let chosen
  try {
    chosen = await dialog.showOpenDialog(ctx.win, {
      title: message(ctx, "选择交接包目录（只读预览）", "Choose a handoff directory (read-only preview)"),
      properties: ["openDirectory", "dontAddToRecent"],
      buttonLabel: message(ctx, "只读预览", "Preview read-only"),
    })
  } catch (error) {
    fail(ctx, "dialog-failed", "无法打开原生目录选择对话框。", "The native folder picker could not be opened.", error)
  }
  if (!chosen || chosen.canceled || !Array.isArray(chosen.filePaths) || !chosen.filePaths[0]) return {cancelled: true}
  await ctx.assertCurrent?.()
  const preview = await inspectPackageDirectory(ctx, chosen.filePaths[0])
  await ctx.assertCurrent?.()
  preview.cancelled = false
  return preview
}

export async function handle(action, payload, ctx) {
  try {
    switch (action) {
      case "handoff.overview":
        return await overview(ctx)
      case "handoff.previewExport":
        return await previewExport(ctx, payload)
      case "handoff.export":
        return await exportPreview(ctx, payload)
      case "handoff.import":
      case "handoff.importPreview":
      case "handoff.previewImport":
        return await importDirectory(ctx, payload)
      default:
        fail(ctx, "unknown-action", "未知的交接操作。", "Unknown handoff action.")
    }
  } catch (error) {
    if (error instanceof HandoffError) throw error
    throw new HandoffError("failed", message(ctx, "交接操作未完成，请重试。", "The handoff action did not complete. Try again."), error)
  }
}

export const handoffLimits = Object.freeze({
  maxMaterialBytes: MAX_MATERIAL_BYTES,
  maxPackageBytes: MAX_PACKAGE_BYTES,
  maxImportBytes: MAX_IMPORT_BYTES,
  maxFiles: MAX_FILES,
})

export async function inspectHandoffDirectory(ctx, directory) {
  try {
    return await inspectPackageDirectory(ctx, directory)
  } catch (error) {
    if (error instanceof HandoffError) throw error
    throw new HandoffError("failed", message(ctx, "交接包只读检查未完成。", "The read-only handoff check did not complete."), error)
  }
}
