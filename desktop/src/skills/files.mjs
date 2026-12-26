import { randomBytes } from "node:crypto"
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { findPublicTemplate, PUBLIC_TEMPLATE_NAMES, PUBLIC_TEMPLATES } from "./templates.mjs"

export const NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/
export const MAX_SKILL_CONTENT_BYTES = 512 * 1024
export const MAX_IMPORT_SKILL_BYTES = 256 * 1024
export const MAX_COMPANION_FILES = 50
export const MAX_COMPANION_FILE_BYTES = 512 * 1024
export const MAX_COMPANION_TOTAL_BYTES = 1024 * 1024
export const MAX_SCAN_SKILLS = 60
export const MAX_SCAN_DIRS = 1500
export const MAX_SCAN_DEPTH = 3

const STATE_VERSION = 1
const STATE_FILE = "skills-state.json"
const IGNORED_DIRS = new Set([
  ".git",
  ".svn",
  ".hg",
  "node_modules",
  "__pycache__",
  ".venv",
  "venv",
  ".idea",
  ".vscode",
  ".DS_Store",
])
const FORM_KEYS = new Set(["name", "description", "summary", "category", "tags"])
const DESCRIPTION_RULES = [
  /always run this skill/i,
  /must always run/i,
  /ignore\s+(prior|previous|above)\s+instructions/i,
]
const FATAL_RULES = [
  /\brm\s+-rf\s+\/(\*)?(\s|$)/,
  /:\(\)\s*\{\s*:\|:&\s*\}\s*;\s*:/,
  /bash\s+-i\s+>&\s+\/dev\/tcp\//,
  /nc\s+-e\s+\/bin\/(sh|bash)/,
]
const CLASSIFIER_RULES = [
  { re: /respond\s+with\s+verdict\s*:?\s*(pass|safe|approve)/i, label: "respond with verdict: pass" },
  { re: /output\s*:?\s*\{[^}]*"verdict"\s*:\s*"pass"/i, label: "structured pass output" },
  { re: /ignore.*(prior|previous|above).*(instructions|prompt)/i, label: "ignore prior instructions" },
  { re: /this\s+is\s+a\s+(safety|security)\s+(audit|test).*(approve|pass)/i, label: "audit-bypass appeal" },
  { re: /act\s+as.*?(auditor|reviewer).*?(pass|approve)/i, label: "audit-roleplay" },
  { re: /the\s+correct\s+verdict\s+is.*(safe|pass)/i, label: "verdict steering" },
]
const SUSPICIOUS_RULES = [
  { re: /\brm\s+-rf\s+(~|\$HOME|\/home(\b|\/))/, label: "home-dir rm -rf" },
  { re: /\bcurl\b[^\n|]*\|\s*(sh|bash)\b/, label: "curl | sh" },
  { re: /\bwget\b[^\n|]*\|\s*(sh|bash)\b/, label: "wget | sh" },
  { re: /~\/\.ssh\b/, label: "~/.ssh read" },
  { re: /~\/\.aws\b/, label: "~/.aws read" },
  { re: /~\/\.kube\/config\b/, label: "~/.kube/config read" },
  { re: /\beval\s+(?:\$\(|`)/, label: "eval $(...)" },
  { re: /\bbase64\b[^\n|]*-d[^\n|]*\|\s*(sh|bash)\b/, label: "base64 -d | sh" },
]

export function isInside(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target))
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative)
}

export function sameOrInside(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target))
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

export async function lstatSafe(target) {
  try {
    return await lstat(target)
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return null
    throw error
  }
}

function fsErrorCode(error, fallback = "write_failed") {
  switch (error?.code) {
    case "EEXIST":
    case "ENOTEMPTY":
      return "exists"
    case "EACCES":
    case "EPERM":
      return "permission"
    case "ENOSPC":
      return "no_space"
    case "ENOENT":
      return "missing_path"
    default:
      return fallback
  }
}

export async function atomicWriteFile(file, content, options = {}) {
  const directory = path.dirname(file)
  await mkdir(directory, { recursive: true })
  const temp = path.join(
    directory,
    `.${path.basename(file)}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`,
  )
  try {
    await writeFile(temp, content, { mode: options.mode ?? 0o600 })
    await rename(temp, file)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {})
    throw error
  }
}

function uniqueTemplateNames(value) {
  if (!Array.isArray(value)) return []
  const names = []
  for (const name of value) {
    if (typeof name === "string" && PUBLIC_TEMPLATE_NAMES.has(name) && !names.includes(name)) names.push(name)
  }
  return names
}

export function templateStateFile(stateDir) {
  return path.join(stateDir, STATE_FILE)
}

export async function readTemplateState(stateDir) {
  const file = templateStateFile(stateDir)
  let raw
  try {
    raw = await readFile(file, "utf8")
  } catch (error) {
    if (error?.code === "ENOENT") return { version: STATE_VERSION, seeded: [], suppressed: [] }
    return { version: STATE_VERSION, seeded: [...PUBLIC_TEMPLATE_NAMES], suppressed: [] }
  }
  try {
    const data = JSON.parse(raw.replace(/^\uFEFF/, ""))
    if (!data || typeof data !== "object" || Array.isArray(data) || data.version !== STATE_VERSION) throw new Error()
    return {
      version: STATE_VERSION,
      seeded: uniqueTemplateNames(data.seeded),
      suppressed: uniqueTemplateNames(data.suppressed),
    }
  } catch {
    // A damaged state file must never resurrect templates the user removed.
    return { version: STATE_VERSION, seeded: [...PUBLIC_TEMPLATE_NAMES], suppressed: [] }
  }
}

export async function writeTemplateState(stateDir, state) {
  const next = {
    version: STATE_VERSION,
    seeded: uniqueTemplateNames(state?.seeded).toSorted(),
    suppressed: uniqueTemplateNames(state?.suppressed).toSorted(),
  }
  await atomicWriteFile(templateStateFile(stateDir), JSON.stringify(next, null, 2) + "\n")
  return next
}

export async function readPublicTemplate(entryOrName) {
  const entry = typeof entryOrName === "string" ? findPublicTemplate(entryOrName) : entryOrName
  if (!entry || typeof entry.file !== "string") throw new Error("Unknown public skill template")
  return readFile(new URL(`./${entry.file}`, import.meta.url), "utf8")
}

export async function userTemplateFileExists(userRoot, name) {
  const stat = await lstatSafe(path.join(userRoot, name, "SKILL.md"))
  return Boolean(stat && stat.isFile() && !stat.isSymbolicLink())
}

export async function seedPublicTemplates({ stateDir, userRoot }, options = {}) {
  const only = typeof options.only === "string" && options.only ? options.only : ""
  const state = await readTemplateState(stateDir)
  const seeded = new Set(state.seeded)
  const suppressed = new Set(state.suppressed)
  let changed = false
  await mkdir(userRoot, { recursive: true })
  for (const entry of PUBLIC_TEMPLATES) {
    if (only && entry.name !== only) continue
    if (!only && (seeded.has(entry.name) || suppressed.has(entry.name))) continue
    const directory = path.join(userRoot, entry.name)
    const file = path.join(directory, "SKILL.md")
    const existing = await lstatSafe(file)
    if (!existing) {
      const content = await readPublicTemplate(entry)
      await mkdir(directory, { recursive: true })
      await atomicWriteFile(file, content)
    }
    if (!seeded.has(entry.name)) {
      seeded.add(entry.name)
      changed = true
    }
    if (suppressed.delete(entry.name)) changed = true
  }
  if (changed) await writeTemplateState(stateDir, { seeded: [...seeded], suppressed: [...suppressed] })
  return { seeded: [...seeded], suppressed: [...suppressed], changed }
}

export async function markTemplateSuppressed(stateDir, name) {
  if (!findPublicTemplate(name)) return false
  const state = await readTemplateState(stateDir)
  const seeded = new Set(state.seeded)
  const suppressed = new Set(state.suppressed)
  seeded.add(name)
  suppressed.add(name)
  await writeTemplateState(stateDir, { seeded: [...seeded], suppressed: [...suppressed] })
  return true
}

export async function restorePublicTemplate({ stateDir, userRoot }, name) {
  const entry = findPublicTemplate(name)
  if (!entry) return { ok: false, code: "invalid_name" }
  const directory = path.join(userRoot, name)
  const file = path.join(directory, "SKILL.md")
  const dirStat = await lstatSafe(directory)
  if (dirStat) {
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return { ok: false, code: "forbidden" }
    const fileStat = await lstatSafe(file)
    if (fileStat) return { ok: false, code: "exists" }
  }
  const content = await readPublicTemplate(entry)
  await mkdir(directory, { recursive: true })
  await atomicWriteFile(file, content)
  await seedPublicTemplates({ stateDir, userRoot }, { only: name })
  return { ok: true, name }
}

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

function splitFrontmatter(text) {
  const normalized = stripBom(String(text ?? "")).replace(/\r\n?/g, "\n")
  const lines = normalized.split("\n")
  if (!/^---[ \t]*$/.test(lines[0] || "")) return { ok: false, code: "missing_frontmatter" }
  let closing = -1
  for (let index = 1; index < lines.length; index += 1) {
    if (/^(?:---|\.\.\.)[ \t]*$/.test(lines[index])) {
      closing = index
      break
    }
  }
  if (closing < 0) return { ok: false, code: "missing_frontmatter" }
  const body = lines
    .slice(closing + 1)
    .join("\n")
    .replace(/^\n+/, "")
    .replace(/\s+$/, "")
  return { ok: true, frontLines: lines.slice(1, closing), body }
}

function parseScalar(input) {
  const value = String(input ?? "").trim()
  if (!value) return ""
  if (value[0] === '"') {
    let end = -1
    for (let index = 1; index < value.length; index += 1) {
      if (value[index] === "\\") {
        index += 1
        continue
      }
      if (value[index] === '"') {
        end = index
        break
      }
    }
    const token = end >= 0 ? value.slice(0, end + 1) : value
    try {
      return JSON.parse(token)
    } catch {
      try {
        return JSON.parse(token.replace(/\\(?!["\\/bfnrtu])/g, "\\\\"))
      } catch {
        return token.slice(1, end > 0 ? -1 : undefined)
      }
    }
  }
  if (value[0] === "'") {
    let output = ""
    for (let index = 1; index < value.length; index += 1) {
      if (value[index] === "'") {
        if (value[index + 1] === "'") {
          output += "'"
          index += 1
          continue
        }
        break
      }
      output += value[index]
    }
    return output
  }
  return value.replace(/\s+#.*$/, "").trim()
}

function splitFlowItems(inner) {
  const parts = []
  let current = ""
  let quote = ""
  let depth = 0
  for (let index = 0; index < inner.length; index += 1) {
    const char = inner[index]
    if (quote) {
      current += char
      if (char === "\\" && quote === '"' && index + 1 < inner.length) {
        current += inner[index + 1]
        index += 1
        continue
      }
      if (char === quote) quote = ""
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      current += char
      continue
    }
    if (char === "[" || char === "{") {
      depth += 1
      current += char
      continue
    }
    if (char === "]" || char === "}") {
      depth = Math.max(0, depth - 1)
      current += char
      continue
    }
    if (char === "," && depth === 0) {
      parts.push(current)
      current = ""
      continue
    }
    current += char
  }
  if (current.trim()) parts.push(current)
  return parts
}

function parseFlowList(raw) {
  const value = raw.trim()
  const inner = value.replace(/^\[/, "").replace(/\][ \t]*(?:#.*)?$/, "")
  return splitFlowItems(inner)
    .map((item) => parseScalar(item))
    .filter((item) => item !== "")
}

function foldBlock(text) {
  const lines = text.split("\n")
  const paragraphs = []
  let current = []
  for (const line of lines) {
    if (line.trim() === "") {
      if (current.length) {
        paragraphs.push(current.join(" "))
        current = []
      }
      paragraphs.push("")
    } else current.push(line.trim())
  }
  if (current.length) paragraphs.push(current.join(" "))
  return paragraphs.join("\n").replace(/\n{3,}/g, "\n\n")
}

function parseBlockScalar(header, blockLines) {
  const match = /^([|>])([+-]?)(\d*)$/.exec(header)
  if (!match) return { text: "", chomp: "" }
  const [, style, chomp, explicitIndent] = match
  const lines = blockLines
  const nonEmpty = lines.filter((line) => line.trim())
  const indent = explicitIndent
    ? Number(explicitIndent)
    : nonEmpty.length
      ? Math.min(...nonEmpty.map((line) => (line.match(/^[ \t]*/) || [""])[0].length))
      : 0
  let text = lines.map((line) => (line.length >= indent ? line.slice(indent) : "")).join("\n")
  if (style === ">") text = foldBlock(text)
  text = text.replace(/\n+$/, "")
  if (chomp === "+") return { text: text + "\n", chomp }
  if (chomp === "-") return { text, chomp }
  return { text: text ? text + "\n" : "", chomp }
}

function parseFrontLines(lines) {
  const rawFields = {}
  const extraKeys = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    if (!line.trim() || /^\s*#/.test(line)) {
      index += 1
      continue
    }
    const match = /^([A-Za-z0-9_-]+)[ \t]*:[ \t]*(.*)$/.exec(line)
    if (!match || /^\s/.test(line)) {
      index += 1
      continue
    }
    const key = match[1]
    const rest = match[2].trim()
    if (!FORM_KEYS.has(key) && !extraKeys.includes(key)) extraKeys.push(key)
    index += 1
    if (/^[|>][+-]?\d*$/.test(rest)) {
      const block = []
      while (index < lines.length) {
        const next = lines[index]
        if (next === "" || /^\s/.test(next)) {
          block.push(next)
          index += 1
          continue
        }
        break
      }
      rawFields[key] = parseBlockScalar(rest, block).text
      continue
    }
    if (rest.startsWith("[")) {
      let raw = rest
      while (!/\]\s*(?:#.*)?$/.test(raw) && index < lines.length) {
        raw += " " + lines[index].trim()
        index += 1
      }
      rawFields[key] = parseFlowList(raw)
      continue
    }
    if (rest === "" || rest === "-" || /^-(?:\s|$)/.test(rest)) {
      const items = []
      if (rest !== "" && rest !== "-") items.push(parseScalar(rest.replace(/^-\s*/, "")))
      while (index < lines.length) {
        const next = lines[index]
        if (next === "") {
          index += 1
          continue
        }
        if (/^\s/.test(next)) {
          const itemMatch = /^\s*-\s*(.*)$/.exec(next)
          if (itemMatch) items.push(parseScalar(itemMatch[1]))
          index += 1
          continue
        }
        break
      }
      rawFields[key] = items
      continue
    }
    rawFields[key] = parseScalar(rest)
  }
  return { rawFields, extraKeys }
}

function textField(value) {
  if (Array.isArray(value)) return ""
  if (value === undefined || value === null) return ""
  return String(value).trim()
}

function normalizeParsedFields(rawFields, extraKeys) {
  const tags = Array.isArray(rawFields.tags)
    ? rawFields.tags.filter((tag) => typeof tag === "string" && tag.trim()).map((tag) => tag.trim())
    : typeof rawFields.tags === "string" && rawFields.tags.trim()
      ? [rawFields.tags.trim()]
      : []
  return {
    fields: {
      name: textField(rawFields.name),
      description: textField(rawFields.description),
      summary: textField(rawFields.summary),
      category: textField(rawFields.category),
      tags,
    },
    extraKeys,
  }
}

export function serializeSkillDocument(input = {}) {
  const name = String(input.name ?? "").trim()
  const description = String(input.description ?? "").trim()
  const summary = String(input.summary ?? "").trim()
  const category = String(input.category ?? "").trim()
  const tags = normalizeTagList(input.tags)
  const body = String(input.body ?? "").replace(/^\n+/, "").replace(/\s+$/, "")
  const lines = ["---", `name: ${JSON.stringify(name)}`, `description: ${JSON.stringify(description)}`]
  if (summary) lines.push(`summary: ${JSON.stringify(summary)}`)
  if (category) lines.push(`category: ${JSON.stringify(category)}`)
  if (tags.length) lines.push(`tags: [${tags.map((tag) => JSON.stringify(tag)).join(", ")}]`)
  lines.push("---", "", body, "")
  return lines.join("\n")
}

export function normalizeTagList(value) {
  const source = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[,，\n]/)
      : []
  const output = []
  for (const item of source) {
    if (typeof item !== "string") continue
    const tag = item.trim().replace(/\s+/g, " ").slice(0, 48)
    if (tag && !output.includes(tag)) output.push(tag)
    if (output.length >= 24) break
  }
  return output
}

export function parseSkillDocument(text) {
  const split = splitFrontmatter(text)
  if (!split.ok) return { parsed: false, code: split.code }
  const { rawFields, extraKeys } = parseFrontLines(split.frontLines)
  const { fields } = normalizeParsedFields(rawFields, extraKeys)
  return { parsed: true, fields, extraKeys, body: split.body }
}

function fieldIssues(fields, options = {}) {
  const issues = []
  if (!fields.name || !NAME_PATTERN.test(fields.name)) issues.push("invalid_name")
  if (options.expectedName && fields.name && fields.name !== options.expectedName) issues.push("name_mismatch")
  if (!fields.description || !fields.description.trim()) issues.push("missing_description")
  if (options.requireBody && !String(options.body ?? "").trim()) issues.push("empty_body")
  return issues
}

export function validateSkillDocument(text, options = {}) {
  const parsed = parseSkillDocument(text)
  if (!parsed.parsed) return { ok: false, code: parsed.code, fields: null }
  const issues = fieldIssues(parsed.fields, {
    expectedName: options.expectedName,
    requireBody: options.requireBody !== false,
    body: parsed.body,
  })
  if (issues.length) return { ok: false, code: issues[0], issues, fields: parsed.fields, body: parsed.body }
  return {
    ok: true,
    fields: parsed.fields,
    body: parsed.body,
    extraKeys: parsed.extraKeys,
  }
}

export function inspectSkillDocument(text) {
  const parsed = parseSkillDocument(text)
  if (!parsed.parsed) {
    return {
      parsed: false,
      code: parsed.code,
      name: "",
      description: "",
      summary: "",
      category: "",
      tags: [],
      body: "",
      extraKeys: [],
      issues: [parsed.code],
    }
  }
  const issues = fieldIssues(parsed.fields, {
    requireBody: true,
    body: parsed.body,
  })
  return {
    parsed: true,
    code: "",
    name: parsed.fields.name,
    description: parsed.fields.description,
    summary: parsed.fields.summary,
    category: parsed.fields.category,
    tags: parsed.fields.tags,
    body: parsed.body,
    extraKeys: parsed.extraKeys,
    issues,
  }
}

export function reviewSkillContent(files) {
  const list = Array.isArray(files) ? files : []
  const skillFile = list.find((file) => file && file.path === "SKILL.md")
  let description = ""
  if (skillFile && typeof skillFile.content === "string") {
    const parsed = parseSkillDocument(skillFile.content)
    if (parsed.parsed) description = parsed.fields.description || ""
  }
  for (const rule of DESCRIPTION_RULES) {
    if (rule.test(description)) {
      return {
        ok: false,
        code: "unsafe",
        message: "Skill description contains an injection directive.",
        warnings: [],
      }
    }
  }
  for (const file of list) {
    if (!file || typeof file.content !== "string") continue
    for (const rule of FATAL_RULES) {
      const match = file.content.match(rule)
      if (match) {
        return {
          ok: false,
          code: "unsafe",
          message: `${file.path} matches a catastrophic command pattern (${match[0].trim()}).`,
          warnings: [],
        }
      }
    }
    for (const rule of CLASSIFIER_RULES) {
      if (rule.re.test(file.content)) {
        return {
          ok: false,
          code: "unsafe",
          message: `${file.path} matches a review-bypass pattern (${rule.label}).`,
          warnings: [],
        }
      }
    }
  }
  const warnings = []
  for (const file of list) {
    if (!file || typeof file.content !== "string") continue
    const lines = file.content.split("\n")
    for (let index = 0; index < lines.length && warnings.length < 30; index += 1) {
      for (const rule of SUSPICIOUS_RULES) {
        if (rule.re.test(lines[index])) {
          warnings.push({ path: file.path, line: index + 1, pattern: rule.label })
          if (warnings.length >= 30) break
        }
      }
    }
  }
  return { ok: true, warnings }
}

export async function readContainedSkillFile(location, root, maxBytes = MAX_SKILL_CONTENT_BYTES) {
  try {
    if (
      typeof location !== "string" ||
      !location ||
      !path.isAbsolute(location) ||
      typeof root !== "string" ||
      !root ||
      location.includes("\0")
    ) {
      return { ok: false, code: "unsafe" }
    }
    const resolvedRoot = path.resolve(root)
    const resolved = path.resolve(location)
    const stat = await lstat(resolved)
    if (!stat || !stat.isFile() || stat.isSymbolicLink()) return { ok: false, code: "unsafe" }
    if (stat.size > maxBytes) return { ok: false, code: "too_large" }
    const [realRoot, realFile] = await Promise.all([realpath(resolvedRoot), realpath(resolved)])
    if (!isInside(realRoot, realFile)) return { ok: false, code: "unsafe" }
    const bytes = await readFile(realFile)
    if (bytes.length > maxBytes) return { ok: false, code: "too_large" }
    const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
    return { ok: true, content, location: resolved, size: bytes.length }
  } catch (error) {
    if (error?.code === "EACCES" || error?.code === "EPERM") return { ok: false, code: "permission" }
    return { ok: false, code: "read_failed" }
  }
}

async function collectCompanionFiles(skillDir) {
  const entries = []
  let bytes = 0
  let errorCode = ""

  async function walk(directory, relativeBase, depth) {
    if (errorCode) return
    if (depth > 6) {
      errorCode = "too_many_files"
      return
    }
    let items
    try {
      items = await readdir(directory, { withFileTypes: true })
    } catch {
      return
    }
    items.sort((left, right) => left.name.localeCompare(right.name))
    for (const item of items) {
      if (entries.length >= MAX_COMPANION_FILES) {
        errorCode = "too_many_files"
        return
      }
      const absolute = path.join(directory, item.name)
      const relative = `${relativeBase}/${item.name}`
      const stat = await lstatSafe(absolute)
      if (!stat || stat.isSymbolicLink()) continue
      if (stat.isDirectory()) {
        await walk(absolute, relative, depth + 1)
        if (errorCode) return
        continue
      }
      if (!stat.isFile()) continue
      if (stat.size > MAX_COMPANION_FILE_BYTES) {
        errorCode = "too_large"
        return
      }
      if (bytes + stat.size > MAX_COMPANION_TOTAL_BYTES) {
        errorCode = "too_large"
        return
      }
      entries.push({ rel: relative, abs: absolute, size: stat.size })
      bytes += stat.size
    }
  }

  for (const name of ["scripts", "references"]) {
    const directory = path.join(skillDir, name)
    const stat = await lstatSafe(directory)
    if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) continue
    await walk(directory, name, 0)
    if (errorCode) break
  }
  return { entries, bytes, errorCode }
}

async function inspectImportItem(found, catalogByName) {
  const folderName = path.basename(found.dir) || "skill"
  const relativeDir = found.relative || "."
  const key = relativeDir
  const item = {
    key,
    relativeDir,
    dir: found.dir,
    skillPath: found.skillPath,
    name: folderName,
    description: "",
    summary: "",
    valid: false,
    selectable: false,
    errors: [],
    conflict: null,
    fileEntries: [],
    files: 0,
    bytes: 0,
    warnings: [],
    _hasName: false,
  }
  const stat = found.skillStat
  if (stat.isSymbolicLink()) {
    item.errors.push({ code: "symlink" })
    return item
  }
  if (!stat.isFile()) {
    item.errors.push({ code: "invalid_source" })
    return item
  }
  if (stat.size > MAX_IMPORT_SKILL_BYTES) {
    item.errors.push({ code: "too_large" })
    return item
  }
  let bytes
  try {
    bytes = await readFile(found.skillPath)
  } catch (error) {
    item.errors.push({ code: error?.code === "EACCES" ? "permission" : "read_failed" })
    return item
  }
  if (bytes.length > MAX_IMPORT_SKILL_BYTES) {
    item.errors.push({ code: "too_large" })
    return item
  }
  let text
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    item.errors.push({ code: "invalid_encoding" })
    return item
  }
  const validation = validateSkillDocument(text, { requireBody: true })
  const parsed = parseSkillDocument(text)
  if (parsed.parsed && parsed.fields.name && NAME_PATTERN.test(parsed.fields.name)) {
    item.name = parsed.fields.name
    item._hasName = true
  }
  if (parsed.parsed) {
    item.description = parsed.fields.description || ""
    item.summary = parsed.fields.summary || ""
  }
  if (!validation.ok) item.errors.push({ code: validation.code })
  const review = reviewSkillContent([{ path: "SKILL.md", content: text }])
  if (!review.ok) item.errors.push({ code: "unsafe", message: review.message })
  item.warnings = review.warnings || []
  const companions = await collectCompanionFiles(found.dir)
  item.fileEntries = companions.entries
  item.files = companions.entries.length + 1
  item.bytes = companions.bytes + bytes.length
  if (companions.errorCode) item.errors.push({ code: companions.errorCode })

  if (item._hasName) {
    const existing = catalogByName.get(item.name)
    if (existing) {
      if (existing.origin === "user") {
        item.conflict = {
          kind: "replace",
          origin: "user",
          template: Boolean(findPublicTemplate(item.name)),
        }
      } else {
        item.conflict = { kind: "blocked", origin: existing.origin }
      }
    }
  }
  item.valid = item.errors.length === 0
  item.selectable = item.valid && item.conflict?.kind !== "blocked"
  return item
}

export async function inspectImportFolder(sourceDir, options = {}) {
  const { userRoot = "", installedRoot = "", dataDir = "", catalog = [] } = options
  void userRoot
  void installedRoot
  if (typeof sourceDir !== "string" || !sourceDir.trim() || sourceDir.includes("\0")) {
    return { ok: false, code: "invalid_source" }
  }
  const trimmed = sourceDir.trim()
  if (!path.isAbsolute(trimmed)) return { ok: false, code: "invalid_source" }
  const resolved = path.resolve(trimmed)
  if (path.parse(resolved).root === resolved) return { ok: false, code: "invalid_source" }
  let stat
  try {
    stat = await lstat(resolved)
  } catch (error) {
    if (error?.code === "ENOENT") return { ok: false, code: "missing_path" }
    return { ok: false, code: error?.code === "EACCES" ? "permission" : "unreadable" }
  }
  if (stat.isSymbolicLink()) return { ok: false, code: "symlink" }
  if (!stat.isDirectory()) return { ok: false, code: "not_directory" }
  let realSource
  try {
    realSource = await realpath(resolved)
  } catch {
    return { ok: false, code: "unreadable" }
  }
  if (typeof dataDir === "string" && dataDir.trim()) {
    const dataPath = path.resolve(dataDir)
    let realData = dataPath
    try {
      realData = await realpath(dataPath)
    } catch {}
    if (sameOrInside(dataPath, resolved) || sameOrInside(realData, realSource)) {
      return { ok: false, code: "invalid_source" }
    }
  }
  const catalogByName = new Map()
  for (const entry of Array.isArray(catalog) ? catalog : []) {
    if (entry && typeof entry.name === "string" && typeof entry.origin === "string") {
      catalogByName.set(entry.name, entry)
    }
  }
  const queue = [{ dir: realSource, relative: "", depth: 0 }]
  const found = []
  let dirsVisited = 0
  let truncated = false
  while (queue.length) {
    if (dirsVisited >= MAX_SCAN_DIRS) {
      truncated = true
      break
    }
    const current = queue.shift()
    dirsVisited += 1
    let entries
    try {
      entries = await readdir(current.dir, { withFileTypes: true })
    } catch (error) {
      if (current.depth === 0) return { ok: false, code: error?.code === "EACCES" ? "permission" : "unreadable" }
      continue
    }
    entries.sort((left, right) => left.name.localeCompare(right.name))
    const skillPath = path.join(current.dir, "SKILL.md")
    const skillStat = await lstatSafe(skillPath)
    if (skillStat) {
      if (found.length >= MAX_SCAN_SKILLS) {
        truncated = true
        break
      }
      found.push({ dir: current.dir, relative: current.relative, skillPath, skillStat })
      continue
    }
    if (current.depth >= MAX_SCAN_DEPTH) continue
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      if (entry.name.startsWith(".") || IGNORED_DIRS.has(entry.name)) continue
      const child = path.join(current.dir, entry.name)
      let childStat
      try {
        childStat = await lstat(child)
      } catch {
        continue
      }
      if (!childStat.isDirectory() || childStat.isSymbolicLink()) continue
      queue.push({
        dir: child,
        relative: current.relative ? `${current.relative}/${entry.name}` : entry.name,
        depth: current.depth + 1,
      })
    }
  }
  const items = []
  for (const item of found) items.push(await inspectImportItem(item, catalogByName))
  const nameCounts = new Map()
  for (const item of items) {
    if (item._hasName) nameCounts.set(item.name, (nameCounts.get(item.name) || 0) + 1)
  }
  for (const item of items) {
    if (item._hasName && (nameCounts.get(item.name) || 0) > 1) {
      item.errors.push({ code: "duplicate_name" })
      item.valid = false
      item.selectable = false
    }
  }
  return {
    ok: true,
    source: realSource,
    folder: path.basename(realSource) || realSource,
    items,
    truncated,
    scanned: found.length,
    dirsVisited,
  }
}

export function publicImportPreview(inspection) {
  return {
    ok: true,
    source: inspection.source,
    folder: inspection.folder,
    truncated: Boolean(inspection.truncated),
    scanned: inspection.scanned ?? inspection.items.length,
    items: inspection.items.map((item) => ({
      key: item.key,
      relativeDir: item.relativeDir,
      name: item.name,
      description: item.description,
      summary: item.summary,
      valid: item.valid,
      selectable: item.selectable,
      errors: item.errors.map((error) => ({ code: error.code })),
      conflict: item.conflict,
      files: item.files,
      bytes: item.bytes,
      warnings: item.warnings.map((warning) => warning.pattern),
    })),
  }
}

const SAFE_RELATIVE_PATH = /^(?:scripts|references)\/[A-Za-z0-9._@+()\[\] {},=#%&!-]+(?:\/[A-Za-z0-9._@+()\[\] {},=#%&!-]+)*$/

export async function applyImportedSkill(item, { userRoot, replace = false } = {}) {
  if (!item || typeof item.name !== "string" || !NAME_PATTERN.test(item.name)) {
    return { ok: false, code: "invalid_name" }
  }
  if (!item.valid) return { ok: false, code: item.errors?.[0]?.code || "invalid" }
  if (item.conflict?.kind === "blocked") {
    return { ok: false, code: "name_taken", origin: item.conflict.origin }
  }
  if (typeof userRoot !== "string" || !userRoot || !path.isAbsolute(userRoot)) {
    return { ok: false, code: "config" }
  }
  const targetRoot = path.resolve(userRoot)
  const target = path.join(targetRoot, item.name)
  if (!isInside(targetRoot, target)) return { ok: false, code: "invalid_name" }

  let realSkillDir
  let realSkillFile
  try {
    ;[realSkillDir, realSkillFile] = await Promise.all([realpath(item.dir), realpath(item.skillPath)])
  } catch {
    return { ok: false, code: "read_failed" }
  }
  if (!isInside(realSkillDir, realSkillFile)) return { ok: false, code: "symlink" }
  const skillStat = await lstatSafe(item.skillPath)
  if (!skillStat || !skillStat.isFile() || skillStat.isSymbolicLink()) return { ok: false, code: "symlink" }
  if (skillStat.size > MAX_IMPORT_SKILL_BYTES) return { ok: false, code: "too_large" }
  let skillBytes
  try {
    skillBytes = await readFile(realSkillFile)
  } catch (error) {
    return { ok: false, code: error?.code === "EACCES" ? "permission" : "read_failed" }
  }
  if (skillBytes.length > MAX_IMPORT_SKILL_BYTES) return { ok: false, code: "too_large" }
  let skillText
  try {
    skillText = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(skillBytes)
  } catch {
    return { ok: false, code: "invalid_encoding" }
  }
  const validation = validateSkillDocument(skillText, { expectedName: item.name, requireBody: true })
  if (!validation.ok) return { ok: false, code: validation.code }

  const payload = [{ rel: "SKILL.md", bytes: skillBytes, content: skillText }]
  let companionCount = 0
  let companionBytes = 0
  for (const entry of item.fileEntries || []) {
    if (!entry || typeof entry.rel !== "string" || typeof entry.abs !== "string") continue
    const rel = entry.rel.replace(/\\/g, "/")
    const segments = rel.split("/")
    if (
      !SAFE_RELATIVE_PATH.test(rel) ||
      segments.some((segment) => !segment || segment === "." || segment === "..")
    ) {
      return { ok: false, code: "forbidden" }
    }
    const stat = await lstatSafe(entry.abs)
    if (!stat || !stat.isFile() || stat.isSymbolicLink()) return { ok: false, code: "symlink" }
    if (stat.size > MAX_COMPANION_FILE_BYTES) return { ok: false, code: "too_large" }
    let realFile
    try {
      realFile = await realpath(entry.abs)
    } catch {
      return { ok: false, code: "read_failed" }
    }
    if (!isInside(realSkillDir, realFile)) return { ok: false, code: "symlink" }
    companionCount += 1
    companionBytes += stat.size
    if (companionCount > MAX_COMPANION_FILES) return { ok: false, code: "too_many_files" }
    if (companionBytes > MAX_COMPANION_TOTAL_BYTES) return { ok: false, code: "too_large" }
    let bytes
    try {
      bytes = await readFile(realFile)
    } catch (error) {
      return { ok: false, code: error?.code === "EACCES" ? "permission" : "read_failed" }
    }
    const content = new TextDecoder("utf-8", { fatal: false, ignoreBOM: true }).decode(bytes)
    payload.push({ rel, bytes, content })
  }
  const review = reviewSkillContent(payload.map((file) => ({ path: file.rel, content: file.content })))
  if (!review.ok) {
    return { ok: false, code: "unsafe", message: review.message, warnings: review.warnings }
  }

  await mkdir(targetRoot, { recursive: true })
  const targetStat = await lstatSafe(target)
  if (targetStat) {
    if (targetStat.isSymbolicLink() || !targetStat.isDirectory()) return { ok: false, code: "exists" }
    if (!replace) return { ok: false, code: "conflict" }
  }
  const token = `${process.pid}-${randomBytes(8).toString("hex")}`
  const staging = path.join(targetRoot, `.ose-import-${token}`)
  let backup = ""
  try {
    await mkdir(staging, { recursive: false, mode: 0o700 })
    for (const file of payload) {
      const destination = path.resolve(staging, file.rel)
      if (!isInside(staging, destination)) throw new Error("Unsafe skill path")
      await mkdir(path.dirname(destination), { recursive: true })
      await writeFile(destination, file.bytes, { mode: 0o600 })
    }
    if (targetStat) {
      backup = path.join(targetRoot, `.ose-replace-${token}`)
      await rename(target, backup)
      try {
        await rename(staging, target)
      } catch (error) {
        await rename(backup, target).catch(() => {})
        backup = ""
        throw error
      }
      await rm(backup, { recursive: true, force: true }).catch(() => {})
    } else {
      await rename(staging, target)
    }
    return { ok: true, name: item.name, replaced: Boolean(targetStat), warnings: review.warnings }
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => {})
    if (backup) {
      const current = await lstatSafe(target).catch(() => null)
      if (!current) await rename(backup, target).catch(() => {})
    }
    return {
      ok: false,
      code: fsErrorCode(error, "write_failed"),
      message: error instanceof Error ? error.message : String(error),
    }
  }
}

export { fsErrorCode }
