import { createHash, randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"

export const ROLES = Object.freeze(["input", "script", "output", "log", "source"])
export const ROLE_SET = new Set(ROLES)

const STORAGE_VERSION = 1
const STORAGE_DIRECTORY = "research-records"
const MAX_TEXT_LENGTH = 50_000
const MAX_RECORD_CHARS = 2_000_000
const MAX_ENTRIES = 500
const MAX_FILES_PER_ENTRY = 500
const MAX_TOTAL_REFERENCES = 5_000
const MAX_PATH_LENGTH = 1_024
const ALLOWED_TEXT_CONTROLS = new Set(["\t", "\n", "\r"])
const PATH_CONTROL_PATTERN = /[\u0000-\u001f\u007f]/
const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9]|conin\$|conout\$)$/i

export class ResearchError extends Error {
  constructor(code, zh, en) {
    super(zh)
    this.name = "ResearchError"
    this.code = code
    this.zh = zh
    this.en = en
  }
}

function invalidRecord(zh, en) {
  return new ResearchError("invalid-record", zh, en)
}

function storageCorrupt() {
  return new ResearchError(
    "storage-corrupt",
    "无法读取本机研究记录，未覆盖原文件。请先备份，再从有效副本恢复。",
    "The local research record could not be read and was not overwritten. Back it up before restoring a valid copy.",
  )
}

export function defaultRecord() {
  return { goal: "", environment: "", next: "", entries: [] }
}

function normalizeText(value, labelZh, labelEn, total) {
  if (typeof value !== "string") {
    throw invalidRecord(
      `记录格式无效：${labelZh}必须是文本。`,
      `Invalid record: ${labelEn} must be text.`,
    )
  }
  if (value.length > MAX_TEXT_LENGTH) {
    throw invalidRecord(
      `记录格式无效：${labelZh}超过 ${MAX_TEXT_LENGTH} 个字符的上限。`,
      `Invalid record: ${labelEn} exceeds the ${MAX_TEXT_LENGTH} character limit.`,
    )
  }
  let clean = ""
  for (const character of value.replace(/\r\n?/g, "\n")) {
    if (character === "\n" || character === "\t" || !PATH_CONTROL_PATTERN.test(character)) {
      clean += character
    } else {
      throw invalidRecord(
        `记录格式无效：${labelZh}包含不允许的控制字符。`,
        `Invalid record: ${labelEn} contains a disallowed control character.`,
      )
    }
  }
  total.chars += clean.length
  if (total.chars > MAX_RECORD_CHARS) {
    throw new ResearchError(
      "record-too-large",
      `记录过大：文本合计不能超过 ${MAX_RECORD_CHARS} 个字符。`,
      `The record is too large: its text cannot exceed ${MAX_RECORD_CHARS} characters in total.`,
    )
  }
  return clean
}

export function normalizeRelativePath(value) {
  if (typeof value !== "string" || !value || value.length > MAX_PATH_LENGTH) {
    throw new ResearchError(
      "invalid-path",
      `文件路径无效：必须是长度不超过 ${MAX_PATH_LENGTH} 的项目内相对路径。`,
      `Invalid file path: it must be a project-relative path no longer than ${MAX_PATH_LENGTH} characters.`,
    )
  }
  if (PATH_CONTROL_PATTERN.test(value) || !value.trim()) {
    throw new ResearchError(
      "invalid-path",
      "文件路径无效：不能为空，也不能包含控制字符。",
      "Invalid file path: it cannot be blank or contain control characters.",
    )
  }
  if (
    /^[A-Za-z]:/.test(value) ||
    value.startsWith("/") ||
    value.startsWith("\\") ||
    path.posix.isAbsolute(value) ||
    path.win32.isAbsolute(value)
  ) {
    throw new ResearchError(
      "invalid-path",
      "文件路径无效：只能使用项目目录内的相对路径，不能使用绝对路径、盘符或网络路径。",
      "Invalid file path: use a relative path inside the project, not an absolute path, drive path, or network path.",
    )
  }
  const segments = value.split(/[\\/]/)
  if (
    segments.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        (process.platform === "win32" &&
          (segment.includes(":") ||
            /[ .]$/.test(segment) ||
            WINDOWS_RESERVED_NAME.test(segment))),
    )
  ) {
    throw new ResearchError(
      "invalid-path",
      "文件路径无效：不能跳出项目目录，也不能包含空路径段、当前目录、上级目录或系统保留名称。",
      "Invalid file path: it cannot leave the project or contain empty, current-directory, parent-directory, or reserved segments.",
    )
  }
  return segments.join("/")
}

export function normalizeRecord(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw invalidRecord("记录格式无效：必须提供记录对象。", "Invalid record: a record object is required.")
  }
  const total = { chars: 0 }
  const goal = normalizeText(value.goal, "研究目标", "the research goal", total)
  const environment = normalizeText(value.environment, "环境", "the environment", total)
  const next = normalizeText(value.next, "下一步", "next steps", total)
  if (!Array.isArray(value.entries)) {
    throw invalidRecord("记录格式无效：entries 必须是数组。", "Invalid record: entries must be an array.")
  }
  if (value.entries.length > MAX_ENTRIES) {
    throw invalidRecord(
      `记录格式无效：最多保留 ${MAX_ENTRIES} 条结论与证据。`,
      `Invalid record: at most ${MAX_ENTRIES} claims and evidence entries are supported.`,
    )
  }
  let references = 0
  const entries = value.entries.map((entry, entryIndex) => {
    const position = entryIndex + 1
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw invalidRecord(
        `记录格式无效：第 ${position} 条结论与证据必须是对象。`,
        `Invalid record: entry ${position} must be an object.`,
      )
    }
    const claim = normalizeText(entry.claim, `第 ${position} 条的结论`, `entry ${position}'s claim`, total)
    const method = normalizeText(entry.method, `第 ${position} 条的方法`, `entry ${position}'s method`, total)
    const limitations = normalizeText(
      entry.limitations,
      `第 ${position} 条的局限与待核实项`,
      `entry ${position}'s limitations and open questions`,
      total,
    )
    if (!Array.isArray(entry.files)) {
      throw invalidRecord(
        `记录格式无效：第 ${position} 条的关联文件必须是数组。`,
        `Invalid record: entry ${position}'s files must be an array.`,
      )
    }
    if (entry.files.length > MAX_FILES_PER_ENTRY) {
      throw invalidRecord(
        `记录格式无效：每条结论最多关联 ${MAX_FILES_PER_ENTRY} 个文件。`,
        `Invalid record: each entry can reference at most ${MAX_FILES_PER_ENTRY} files.`,
      )
    }
    const files = entry.files.map((file) => {
      if (!file || typeof file !== "object" || Array.isArray(file)) {
        throw invalidRecord(
          `记录格式无效：第 ${position} 条的关联文件格式不正确。`,
          `Invalid record: entry ${position} has an invalid file reference.`,
        )
      }
      references += 1
      if (references > MAX_TOTAL_REFERENCES) {
        throw invalidRecord(
          `记录格式无效：全部关联文件引用不能超过 ${MAX_TOTAL_REFERENCES} 项。`,
          `Invalid record: at most ${MAX_TOTAL_REFERENCES} file references are supported in total.`,
        )
      }
      if (typeof file.role !== "string" || !ROLE_SET.has(file.role)) {
        throw new ResearchError(
          "invalid-role",
          "文件角色无效：只能是输入、脚本、输出、日志或来源。",
          "Invalid file role: use input, script, output, log, or source.",
        )
      }
      return { path: normalizeRelativePath(file.path), role: file.role }
    })
    return { claim, method, limitations, files }
  })
  return { goal, environment, next, entries }
}

export function recordReferences(record) {
  const paths = []
  const seen = new Set()
  for (const entry of record.entries) {
    for (const file of entry.files) {
      if (seen.has(file.path)) continue
      seen.add(file.path)
      paths.push(file.path)
    }
  }
  return paths
}

export function isRecordReferenced(record, relativePath) {
  return record.entries.some((entry) => entry.files.some((file) => file.path === relativePath))
}

export function isAbsoluteDirectoryPath(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.trim().length > 0 &&
    !PATH_CONTROL_PATTERN.test(value) &&
    path.isAbsolute(value)
  )
}

export function samePath(left, right) {
  const a = path.resolve(left)
  const b = path.resolve(right)
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b
}

export function isPathInside(root, target) {
  const relative = path.relative(root, target)
  return (
    relative.length > 0 &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  )
}

export async function canonicalDirectory(rawPath) {
  if (!isAbsoluteDirectoryPath(rawPath)) {
    throw new ResearchError(
      "invalid-project",
      "项目目录无效：需要绝对目录路径。",
      "Invalid project directory: an absolute directory path is required.",
    )
  }
  let real
  try {
    real = await fs.realpath(path.resolve(rawPath))
    const info = await fs.stat(real)
    if (!info.isDirectory()) {
      throw new ResearchError(
        "invalid-project",
        "项目目录无效：所选位置不是文件夹。",
        "Invalid project directory: the selected location is not a folder.",
      )
    }
  } catch (error) {
    if (error instanceof ResearchError) throw error
    throw new ResearchError(
      "project-unavailable",
      "无法打开这个项目目录，它可能已被移动或当前不可访问。",
      "The project directory could not be opened. It may have moved or is currently unavailable.",
    )
  }
  return real
}

export async function relativeFileInsideProject(projectRoot, selectedPath) {
  if (!isAbsoluteDirectoryPath(selectedPath)) {
    throw new ResearchError(
      "invalid-path",
      "所选文件路径无效。",
      "The selected file path is invalid.",
    )
  }
  let real
  let info
  try {
    real = await fs.realpath(path.resolve(selectedPath))
    if (!isPathInside(projectRoot, real)) {
      throw new ResearchError(
        "outside-project",
        "只能关联项目目录内的已有文件，本次选择未添加。",
        "Only existing files inside the project directory can be attached. Nothing was added.",
      )
    }
    info = await fs.stat(real)
  } catch (error) {
    if (error instanceof ResearchError) throw error
    throw new ResearchError(
      "not-found",
      "所选文件不存在或当前不可访问，未添加到记录。",
      "The selected file does not exist or is unavailable, so it was not added to the record.",
    )
  }
  if (!info.isFile()) {
    throw new ResearchError(
      "not-a-file",
      "只能关联项目内的普通文件，不能选择文件夹或其他特殊位置。",
      "Only regular files inside the project can be attached; folders and special locations cannot be selected.",
    )
  }
  return normalizeRelativePath(path.relative(projectRoot, real))
}

export function resolveStateDir(ctx) {
  let raw = ""
  if (typeof ctx?.stateDir === "string" && ctx.stateDir.trim()) raw = ctx.stateDir
  else if (typeof ctx?.profile === "string" && ctx.profile.trim()) raw = path.join(ctx.profile, "state")
  if (!isAbsoluteDirectoryPath(raw)) {
    throw new ResearchError(
      "storage-unavailable",
      "本机研究记录存储位置不可用。",
      "The local research record storage location is unavailable.",
    )
  }
  return path.resolve(raw)
}

function storageLocation(stateDir, project) {
  const normalized = process.platform === "win32" ? project.toLowerCase() : project
  const identifier = createHash("sha256").update(normalized, "utf8").digest("hex")
  const directory = path.join(stateDir, STORAGE_DIRECTORY)
  return { directory, file: path.join(directory, `${identifier}.json`) }
}

function validateStoredBaseline(value) {
  if (!Array.isArray(value)) throw storageCorrupt()
  const result = new Map()
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw storageCorrupt()
    let relative
    try {
      relative = normalizeRelativePath(item.path)
    } catch {
      throw storageCorrupt()
    }
    if (typeof item.exists !== "boolean" || result.has(relative)) throw storageCorrupt()
    if (item.exists) {
      if (!Number.isSafeInteger(item.size) || item.size < 0 || typeof item.modified !== "string") {
        throw storageCorrupt()
      }
      const timestamp = Date.parse(item.modified)
      if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== item.modified) {
        throw storageCorrupt()
      }
      result.set(relative, { path: relative, exists: true, size: item.size, modified: item.modified })
    } else {
      result.set(relative, { path: relative, exists: false })
    }
  }
  return result
}

export async function readSavedProject(stateDir, project) {
  const { file } = storageLocation(stateDir, project)
  let source
  try {
    source = await fs.readFile(file, "utf8")
  } catch (error) {
    if (error?.code === "ENOENT") {
      return { record: defaultRecord(), baseline: new Map(), exists: false }
    }
    throw new ResearchError(
      "storage-read-failed",
      "无法读取本机研究记录，请检查存储目录的访问权限。",
      "The local research record could not be read. Check access to the storage directory.",
    )
  }
  let stored
  try {
    stored = JSON.parse(source.replace(/^\uFEFF/, ""))
  } catch {
    throw storageCorrupt()
  }
  if (!stored || typeof stored !== "object" || Array.isArray(stored) || stored.version !== STORAGE_VERSION) {
    throw storageCorrupt()
  }
  let record
  try {
    record = normalizeRecord(stored.record)
  } catch {
    throw storageCorrupt()
  }
  const baseline = validateStoredBaseline(stored.files)
  return { record, baseline, exists: true, source }
}

function baselineOf(status) {
  if (!status.exists) return { path: status.path, exists: false }
  return { path: status.path, exists: true, size: status.size, modified: status.modified }
}

export async function writeSavedProject(stateDir, project, record, observations, previousSource) {
  const { directory, file } = storageLocation(stateDir, project)
  const document = {
    version: STORAGE_VERSION,
    record,
    files: observations.map(baselineOf),
  }
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`
  try {
    await fs.mkdir(directory, { recursive: true, mode: 0o700 })
    if (previousSource !== undefined) {
      await writeExclusive(`${file}.v1.bak`, previousSource).catch((error) => {
        if (error?.code !== "EEXIST") throw error
      })
    }
    await fs.writeFile(temporary, `${JSON.stringify(document, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    })
    await fs.rename(temporary, file)
  } catch {
    await fs.unlink(temporary).catch(() => {})
    throw new ResearchError(
      "storage-write-failed",
      "未能保存研究记录。请检查磁盘空间和本机存储目录权限后重试。",
      "The research record could not be saved. Check free disk space and access to the local storage directory, then try again.",
    )
  }
}

export async function fileStatus(projectRoot, relativePath) {
  const candidate = path.join(projectRoot, ...relativePath.split("/"))
  try {
    const real = await fs.realpath(candidate)
    if (!isPathInside(projectRoot, real)) return { path: relativePath, exists: false }
    const info = await fs.stat(real)
    if (!info.isFile()) return { path: relativePath, exists: false }
    return {
      path: relativePath,
      exists: true,
      size: info.size,
      modified: info.mtime.toISOString(),
    }
  } catch {
    return { path: relativePath, exists: false }
  }
}

export function sameFileMetadata(status, baseline) {
  if (status.exists !== baseline.exists) return false
  if (!status.exists) return true
  return status.size === baseline.size && status.modified === baseline.modified
}

export async function inspectRecordFiles(projectRoot, record, baseline) {
  const statuses = []
  for (const relativePath of recordReferences(record)) {
    const status = await fileStatus(projectRoot, relativePath)
    status.contentCompared = false
    const saved = baseline?.get(relativePath)
    if (saved) status.changed = !sameFileMetadata(status, saved)
    statuses.push(status)
  }
  return statuses
}

function inlineCode(value) {
  const runs = value.match(/`+/g) || []
  const longest = runs.reduce((length, run) => Math.max(length, run.length), 0)
  const fence = "`".repeat(longest + 1)
  const pad = value.startsWith("`") || value.endsWith("`") || value.startsWith(" ") || value.endsWith(" ")
    ? " "
    : ""
  return `${fence}${pad}${value}${pad}${fence}`
}

function tableCode(value) {
  return inlineCode(value).replace(/\|/g, "\\|")
}

function markdownText(value, placeholder) {
  const clean = value.replace(/\s+$/u, "")
  return clean.trim() ? clean : placeholder
}

const MARKDOWN_COPY = Object.freeze({
  zh: {
    title: "# 科研交接记录",
    disclaimer:
      "> 本记录未附运行凭据，只整理用户填写的研究信息，不是执行或验证结果的证明。文件状态仅表示检查时的存在、大小与修改时间，不代表方法已执行、结论已核实或验证通过；日志仅按文件角色标注，未读取或推断其内容。",
    goal: "## 研究目标",
    environment: "## 环境",
    entries: "## 结论与证据",
    fileStatus: "## 当前文件状态",
    next: "## 下一步",
    empty: "（未填写）",
    noEntries: "（尚未填写结论与证据）",
    noFiles: "（没有关联文件）",
    noReferences: "（未关联文件）",
    entry: (index) => `### 第 ${index} 条`,
    claim: "**结论**",
    method: "**方法**",
    limitations: "**局限与待核实项**",
    references: "**关联文件**",
    columns: ["相对路径", "存在", "大小（字节）", "修改时间（ISO）", "与观察基线相比（未比对内容）"],
    yes: "是",
    no: "否",
    changed: "元数据有变化",
    unchanged: "元数据相同",
    noBaseline: "尚无观察基线",
    unavailable: "文件缺失或不可访问",
    missing: "—",
    roles: { input: "输入", script: "脚本", output: "输出", log: "日志", source: "来源" },
  },
  en: {
    title: "# Research handoff record",
    disclaimer:
      "> This record includes no run evidence. It only organizes user-entered research information and is not proof that anything was executed or verified. File status reflects existence, size, and modification time at inspection only; it does not mean a method ran, a claim was verified, or a result passed validation. Logs are labeled as files only; their contents were neither read nor inferred.",
    goal: "## Research goal",
    environment: "## Environment",
    entries: "## Claims and evidence",
    fileStatus: "## Current file status",
    next: "## Next steps",
    empty: "(Not filled in)",
    noEntries: "(No claims and evidence have been entered yet.)",
    noFiles: "(No referenced files.)",
    noReferences: "(No files referenced.)",
    entry: (index) => `### Entry ${index}`,
    claim: "**Claim**",
    method: "**Method**",
    limitations: "**Limitations and open questions**",
    references: "**Referenced files**",
    columns: ["Relative path", "Exists", "Size (bytes)", "Modified (ISO)", "Observation baseline (contents not compared)"],
    yes: "Yes",
    no: "No",
    changed: "Metadata changed",
    unchanged: "Metadata matches",
    noBaseline: "No observation baseline",
    unavailable: "Missing or unavailable",
    missing: "—",
    roles: { input: "Input", script: "Script", output: "Output", log: "Log", source: "Source" },
  },
})

export function buildMarkdown(record, statuses, language) {
  const copy = MARKDOWN_COPY[language]
  const sections = [copy.title, copy.disclaimer, copy.goal, markdownText(record.goal, copy.empty), copy.environment, markdownText(record.environment, copy.empty), copy.entries]
  if (record.entries.length === 0) {
    sections.push(copy.noEntries)
  } else {
    record.entries.forEach((entry, index) => {
      sections.push(copy.entry(index + 1), copy.claim, markdownText(entry.claim, copy.empty), copy.method, markdownText(entry.method, copy.empty), copy.limitations, markdownText(entry.limitations, copy.empty), copy.references)
      if (entry.files.length === 0) {
        sections.push(copy.noReferences)
      } else {
        const lines = entry.files.map((file) => {
          const separator = language === "zh" ? `（${copy.roles[file.role]}）` : ` (${copy.roles[file.role]})`
          return `- ${inlineCode(file.path)}${separator}`
        })
        sections.push(lines.join("\n"))
      }
    })
  }
  sections.push(copy.fileStatus)
  if (statuses.length === 0) {
    sections.push(copy.noFiles)
  } else {
    const lines = [
      `| ${copy.columns.join(" | ")} |`,
      `| ${copy.columns.map(() => "---").join(" | ")} |`,
    ]
    for (const status of statuses) {
      const changedLabel = !status.exists
        ? copy.unavailable
        : typeof status.changed !== "boolean" ? copy.noBaseline : status.changed ? copy.changed : copy.unchanged
      lines.push(
        `| ${tableCode(status.path)} | ${status.exists ? copy.yes : copy.no} | ${
          status.exists && Number.isSafeInteger(status.size) ? String(status.size) : copy.missing
        } | ${status.exists && typeof status.modified === "string" ? status.modified : copy.missing} | ${changedLabel} |`,
      )
    }
    sections.push(lines.join("\n"))
  }
  sections.push(copy.next, markdownText(record.next, copy.empty))
  return `${sections.join("\n\n")}\n`
}

export async function exportTargetState(targetPath) {
  if (!isAbsoluteDirectoryPath(targetPath)) {
    throw new ResearchError(
      "export-path-invalid",
      "导出路径无效：请选择一个绝对文件路径。",
      "Invalid export path: choose an absolute file path.",
    )
  }
  const absolute = path.resolve(targetPath)
  try {
    await fs.lstat(absolute)
    throw new ResearchError(
      "export-exists",
      "目标位置已有同名文件，未覆盖。请换一个文件名；导出不会覆盖项目材料或已有文件。",
      "A file already exists at that location, so nothing was overwritten. Choose another file name; exports never overwrite project materials or existing files.",
    )
  } catch (error) {
    if (error instanceof ResearchError) throw error
    if (error?.code !== "ENOENT") {
      throw new ResearchError(
        "export-path-unavailable",
        "无法检查导出位置。请换一个可访问的本地文件夹。",
        "The export location could not be checked. Choose an accessible local folder.",
      )
    }
  }
  let parent
  try {
    parent = await fs.stat(path.dirname(absolute))
  } catch {
    throw new ResearchError(
      "export-directory-missing",
      "导出位置的文件夹不存在。请先选择或创建目标文件夹。",
      "The export folder does not exist. Choose or create the destination folder first.",
    )
  }
  if (!parent.isDirectory()) {
    throw new ResearchError(
      "export-directory-missing",
      "导出位置的父路径不是文件夹。",
      "The parent of the export path is not a directory.",
    )
  }
  return absolute
}

async function writeExclusive(target, content) {
  const handle = await fs.open(target, "wx", 0o600)
  let completed = false
  try {
    await handle.writeFile(content, "utf8")
    await handle.sync().catch(() => {})
    completed = true
  } finally {
    await handle.close().catch(() => {})
    if (!completed) await fs.unlink(target).catch(() => {})
  }
}

export async function writeNewExportFile(targetPath, content) {
  const target = await exportTargetState(targetPath)
  const directory = path.dirname(target)
  const temporary = path.join(directory, `.ose-research-export-${process.pid}-${randomUUID()}.tmp`)
  let linked = false
  try {
    await fs.writeFile(temporary, content, { encoding: "utf8", mode: 0o600, flag: "wx" })
    try {
      await fs.link(temporary, target)
      linked = true
    } catch (error) {
      if (error?.code === "EEXIST") {
        throw new ResearchError(
          "export-exists",
          "目标位置已有同名文件，未覆盖。请换一个文件名；导出不会覆盖项目材料或已有文件。",
          "A file already exists at that location, so nothing was overwritten. Choose another file name; exports never overwrite project materials or existing files.",
        )
      }
      if (!["EPERM", "EACCES", "ENOSYS", "ENOTSUP", "EOPNOTSUPP", "EXDEV"].includes(error?.code)) {
        throw error
      }
      try {
        await writeExclusive(target, content)
        linked = true
      } catch (fallbackError) {
        if (fallbackError?.code === "EEXIST") {
          throw new ResearchError(
            "export-exists",
            "目标位置已有同名文件，未覆盖。请换一个文件名；导出不会覆盖项目材料或已有文件。",
            "A file already exists at that location, so nothing was overwritten. Choose another file name; exports never overwrite project materials or existing files.",
          )
        }
        throw fallbackError
      }
    }
    return target
  } catch (error) {
    if (error instanceof ResearchError) throw error
    if (error?.code === "EEXIST") {
      throw new ResearchError(
        "export-exists",
        "目标位置已有同名文件，未覆盖。请换一个文件名；导出不会覆盖项目材料或已有文件。",
        "A file already exists at that location, so nothing was overwritten. Choose another file name; exports never overwrite project materials or existing files.",
      )
    }
    throw new ResearchError(
      "export-failed",
      "未能写入 Markdown 导出文件。请检查磁盘空间和目标文件夹权限后重试。",
      "The Markdown export could not be written. Check disk space and destination folder permissions, then try again.",
    )
  } finally {
    await fs.unlink(temporary).catch(() => {})
  }
}
