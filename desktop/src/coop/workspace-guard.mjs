import { lstat, realpath } from "node:fs/promises"
import path from "node:path"

const WRITE_TOOLS = new Set(["edit", "write", "apply_patch"])
const MAX_PENDING_CALLS = 512
const MAX_SUMMARY_LENGTH = 240
const BEGIN_PATCH = "*** Begin Patch"
const END_PATCH = "*** End Patch"
const HEREDOC_RE = /^(?:cat\s+)?<<['"]?(\w+)['"]?\s*\n([\s\S]*?)\n\1\s*$/
const PATCH_HEADER_RE = /^\*\*\* (Add File|Delete File|Update File):(.*)$/
const MOVE_TO_RE = /^\*\*\* Move to:(.*)$/
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/
const WINDOWS_DRIVE_RE = /^[A-Za-z]:[\\/]/
const SECRET_FLAG_RE = /(--?(?:token|password|passwd|secret|api[-_]?key)\s*[=\s]\s*)("[^"]*"|'[^']*'|\S+)/gi
const BEARER_RE = /(bearer\s+)[^\s"']+/gi
const URL_CRED_RE = /([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+:[^/\s@]+@)/gi
const PRINT_CMD_RE = /^(?:echo|printf|write-host|write-output)\b/i
const SUBSTITUTION_RE = /\$\(|`|<\(/
const ENV_ASSIGN_RE = /^[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s]*)\s+/

const WRAPPER_PREFIX_RE = [
  /^sudo(?:\s+-[^\s]+)*\s+/i,
  /^env(?:\s+[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S+))*\s+/i,
  /^command\s+/i,
]

const INNER_COMMAND_RE = [
  /\b(?:bash|sh|zsh|dash)\b[^;\n|&]*?\s-(?:[a-z]*c)\s+("([^"]*)"|'([^']*)')/gi,
  /\b(?:pwsh|powershell)(?:\.exe)?\b[^;\n|&]*?\s-(?:c|command)\s+("([^"]*)"|'([^']*)'|([^\n;|]+))/gi,
  /\bcmd(?:\.exe)?\b[^;\n|&]*?\s\/c\s+("([^"]*)"|'([^']*)'|([^\n&|]+))/gi,
  /\b(?:iex|invoke-expression)\s+("([^"]*)"|'([^']*)')/gi,
]

const INSTALL_PATTERNS = [
  { label: "pip install", re: /^(?:(?:python(?:3(?:\.\d+)?)?|py)(?:\.exe)?\s+(?:-\d+(?:\.\d+)?\s+)?-m\s+)?pip3?(?:\.exe)?\s+install\b/i },
  { label: "pipx install", re: /^pipx(?:\.exe)?\s+(?:install|inject|upgrade)\b/i },
  { label: "uv install", re: /^uv(?:\.exe)?\s+(?:pip\s+install|add|tool\s+install)\b/i },
  { label: "conda install", re: /^(?:conda|mamba|micromamba)(?:\.exe)?\s+(?:install|create|update|env\s+create|env\s+update)\b/i },
  { label: "poetry install", re: /^poetry(?:\.exe)?\s+(?:add|install|update)\b/i },
  { label: "pdm install", re: /^pdm(?:\.exe)?\s+(?:add|install|update)\b/i },
  { label: "npm install", re: /^npm(?:\.(?:cmd|exe))?\s+(?:install|i|ci|add|update)\b/i },
  { label: "npx install", re: /^npx(?:\.(?:cmd|exe))?\s+(?:-\w*y\w*|--yes)\b/i },
  { label: "pnpm install", re: /^pnpm(?:\.(?:cmd|exe))?\s+(?:install|i|add|update|dlx)\b/i },
  { label: "yarn install", re: /^yarn(?:\.(?:cmd|exe))?\s+(?:global\s+add|add|install|up|upgrade)\b/i },
  { label: "bun install", re: /^bun(?:\.exe)?\s+(?:install|i|add|update)\b/i },
  { label: "winget install", re: /^winget(?:\.exe)?\s+(?:install|upgrade)\b/i },
  { label: "choco install", re: /^choco(?:\.exe)?\s+(?:install|upgrade)\b/i },
  { label: "scoop install", re: /^scoop(?:\.exe)?\s+(?:install|update)\b/i },
  { label: "msiexec install", re: /^msiexec(?:\.exe)?\s+(?:\/i|\/package|-i)\b/i },
  { label: "PowerShell Install-Module", re: /^(?:install-module|install-package|install-script)\b/i },
  { label: "system package install", re: /^(?:apt|apt-get|dnf|yum|zypper)(?:\s+-[^\s]+)*\s+(?:install|upgrade)\b/i },
  { label: "apk add", re: /^apk\s+add\b/i },
  { label: "pacman install", re: /^pacman\s+-S/i },
  { label: "brew install", re: /^brew\s+(?:install|upgrade|reinstall)\b/i },
  { label: "cargo install", re: /^cargo(?:\.exe)?\s+(?:install|add)\b/i },
  { label: "go install", re: /^go(?:\.exe)?\s+(?:install|get)\b/i },
  { label: "gem install", re: /^gem(?:\.cmd)?\s+install\b/i },
  { label: "dotnet install", re: /^dotnet(?:\.exe)?\s+(?:tool\s+install|add\s+package)\b/i },
  { label: "composer install", re: /^composer(?:\.bat)?\s+(?:require|install|update)\b/i },
  { label: "R package install", re: /\b(?:install\.packages|BiocManager::install|remotes::install_\w+|devtools::install_\w+)\s*\(/i },
]

function isEnglish(context) {
  return context?.zh === false || context?.language === "en"
}

function say(context, zh, en) {
  return isEnglish(context) ? en : zh
}

function resolveProjectRoot(context) {
  for (const candidate of [context?.directory, context?.worktree, context?.project?.worktree]) {
    if (typeof candidate === "string" && candidate.trim() && path.isAbsolute(candidate)) {
      return path.resolve(candidate)
    }
  }
  return null
}

function isSameOrInside(rootDir, targetPath) {
  const rel = path.relative(rootDir, targetPath)
  if (rel === "") return true
  if (path.isAbsolute(rel)) return false
  return rel !== ".." && !rel.startsWith(".." + path.sep)
}

function relativeInside(rootDir, targetPath) {
  const rel = path.relative(rootDir, targetPath)
  if (!rel || rel === "." || rel === "..") return null
  if (path.isAbsolute(rel)) return null
  const normalized = rel.split(path.sep).join("/")
  if (normalized === ".." || normalized.startsWith("../")) return null
  return normalized
}

function hasBadCharacters(rawPath) {
  if (typeof rawPath !== "string" || !rawPath.trim()) return true
  if (CONTROL_CHAR_RE.test(rawPath)) return true
  if (process.platform === "win32") {
    const remainder = WINDOWS_DRIVE_RE.test(rawPath) ? rawPath.slice(2) : rawPath
    if (remainder.includes(":")) return true
  }
  return false
}

function parsePatchTargets(patchText, context) {
  if (typeof patchText !== "string" || !patchText.trim() || patchText.includes("\0")) {
    throw new Error(say(context, "补丁内容无效，无法确认受影响文件。", "Invalid patch text; affected files cannot be verified."))
  }
  const trimmed = patchText.trim().replaceAll("\r\n", "\n").replaceAll("\r", "\n")
  const match = HEREDOC_RE.exec(trimmed)
  const cleaned = match ? match[2] : trimmed
  const lines = cleaned.split("\n")
  const beginIdx = lines.findIndex((line) => line.trim() === BEGIN_PATCH)
  const endIdx = lines.findIndex((line) => line.trim() === END_PATCH)
  if (beginIdx === -1 || endIdx === -1 || beginIdx >= endIdx) {
    throw new Error(say(context, "补丁缺少有效的起止标记，已拒绝执行。", "Patch is missing valid Begin/End markers and was rejected."))
  }
  const targets = []
  for (let index = beginIdx + 1; index < endIdx; index += 1) {
    const line = lines[index]
    const header = PATCH_HEADER_RE.exec(line)
    if (!header) continue
    const kind = header[1]
    const rawTarget = header[2].trim()
    if (!rawTarget) {
      throw new Error(say(context, "补丁包含空文件路径，已拒绝执行。", "Patch contains an empty file path and was rejected."))
    }
    targets.push(rawTarget)
    if (kind === "Update File" && index + 1 < endIdx) {
      const moveMatch = MOVE_TO_RE.exec(lines[index + 1])
      if (moveMatch) {
        const rawMove = moveMatch[1].trim()
        if (!rawMove) {
          throw new Error(say(context, "补丁包含空的移动目标路径，已拒绝执行。", "Patch contains an empty move target and was rejected."))
        }
        targets.push(rawMove)
        index += 1
      }
    }
  }
  if (!targets.length) {
    throw new Error(say(context, "补丁未声明任何目标文件，已拒绝执行。", "Patch declares no target files and was rejected."))
  }
  return targets
}

export function extractRawTargets(tool, args, context) {
  if (!args || typeof args !== "object") {
    throw new Error(say(context, "写入参数无效，无法确认目标文件。", "Invalid write arguments; target files cannot be verified."))
  }
  if (tool === "apply_patch") {
    return parsePatchTargets(args.patchText, context)
  }
  const filePath = args.filePath
  if (typeof filePath !== "string" || !filePath.trim()) {
    throw new Error(say(context, "缺少有效的 filePath，已拒绝写入。", "Missing valid filePath; write rejected."))
  }
  return [filePath.trim()]
}

async function resolveExistingAncestorReal(targetPath) {
  let cursor = path.dirname(targetPath)
  for (;;) {
    try {
      return await realpath(cursor)
    } catch (error) {
      if (error?.code !== "ENOENT") throw error
      const parent = path.dirname(cursor)
      if (parent === cursor) return null
      cursor = parent
    }
  }
}

export async function collectProtectedPaths(rootDir, rawTargets, context) {
  let rootReal
  try {
    rootReal = await realpath(rootDir)
  } catch {
    throw new Error(say(context, "无法解析项目根目录，已拒绝写入。", "Cannot resolve the project root; write rejected."))
  }

  const seen = new Set()
  const protectedPaths = []

  for (const rawTarget of rawTargets) {
    if (hasBadCharacters(rawTarget)) {
      throw new Error(say(context, "目标路径包含非法字符，已拒绝写入。", "Target path contains disallowed characters; write rejected."))
    }
    const resolved = path.isAbsolute(rawTarget) ? path.resolve(rawTarget) : path.resolve(rootDir, rawTarget)
    const rel = relativeInside(rootDir, resolved)
    if (!rel) {
      throw new Error(say(
        context,
        `目标超出当前项目目录，已拒绝变更：${rawTarget}`,
        `Target is outside the current project directory; change rejected: ${rawTarget}`,
      ))
    }

    let stats
    try {
      stats = await lstat(resolved)
    } catch (error) {
      if (error?.code !== "ENOENT") {
        throw new Error(say(
          context,
          `无法核对目标文件状态，已拒绝变更：${rel}`,
          `Cannot inspect target path; change rejected: ${rel}`,
        ))
      }
      const ancestorReal = await resolveExistingAncestorReal(resolved)
      if (!ancestorReal || !isSameOrInside(rootReal, ancestorReal)) {
        throw new Error(say(
          context,
          `目标父目录解析到项目外部，已拒绝变更：${rel}`,
          `Target parent resolves outside the project; change rejected: ${rel}`,
        ))
      }
      if (!seen.has(rel)) {
        seen.add(rel)
        protectedPaths.push(rel)
      }
      continue
    }

    if (stats.isSymbolicLink() || !stats.isFile()) {
      throw new Error(say(
        context,
        `仅允许修改项目内普通文件（拒绝符号链接或目录）：${rel}`,
        `Only regular files inside the project may be modified (symlinks and directories rejected): ${rel}`,
      ))
    }

    let fileReal
    try {
      fileReal = await realpath(resolved)
    } catch {
      throw new Error(say(
        context,
        `无法解析目标文件真实路径，已拒绝变更：${rel}`,
        `Cannot resolve real path of target file; change rejected: ${rel}`,
      ))
    }

    const realRel = relativeInside(rootReal, fileReal)
    if (!realRel) {
      throw new Error(say(
        context,
        `目标真实路径超出当前项目目录，已拒绝变更：${rel}`,
        `Resolved file path escapes the current project directory; change rejected: ${rel}`,
      ))
    }

    const key = process.platform === "win32" ? realRel.toLowerCase() : realRel
    if (!seen.has(key)) {
      seen.add(key)
      protectedPaths.push(realRel)
    }
  }

  return protectedPaths
}

export function extractBashCommand(args) {
  if (typeof args === "string") return args
  if (!args || typeof args !== "object") return ""
  const nested = args.input ?? args.arguments ?? args.parameters
  const source = nested && typeof nested === "object" && !args.command && !args.cmd && !args.script
    ? { ...args, ...nested }
    : args
  for (const field of [source.command, source.cmd, source.script]) {
    if (typeof field === "string" && field.trim()) return field
  }
  return ""
}

function splitShellSegments(command) {
  const segments = []
  let current = ""
  let quote = ""
  for (let index = 0; index < command.length; index += 1) {
    const ch = command[index]
    if (quote) {
      if (ch === "\\" && quote === "\"" && index + 1 < command.length) {
        current += ch + command[index + 1]
        index += 1
        continue
      }
      if (ch === quote) quote = ""
      current += ch
      continue
    }
    if (ch === "\"" || ch === "'") {
      quote = ch
      current += ch
      continue
    }
    if (ch === ";" || ch === "\n" || ch === "\r") {
      if (current.trim()) segments.push(current.trim())
      current = ""
      continue
    }
    if (ch === "|" || ch === "&") {
      if (command[index + 1] === ch) index += 1
      if (current.trim()) segments.push(current.trim())
      current = ""
      continue
    }
    current += ch
  }
  if (current.trim()) segments.push(current.trim())
  return segments
}

function stripCommandPrefixes(segment) {
  let text = segment.trim()
  for (let pass = 0; pass < 6; pass += 1) {
    const before = text
    text = text.replace(ENV_ASSIGN_RE, "").trimStart()
    if (text.startsWith("& ")) text = text.slice(2).trimStart()
    for (const prefix of WRAPPER_PREFIX_RE) {
      text = text.replace(prefix, "").trimStart()
    }
    if (text === before) break
  }
  return text
}

export function detectInstallCommand(command, depth = 0) {
  if (!command || depth > 2) return null
  const segments = splitShellSegments(command)
  for (const rawSegment of segments) {
    const segment = stripCommandPrefixes(rawSegment)
    if (!segment) continue
    if (PRINT_CMD_RE.test(segment) && !SUBSTITUTION_RE.test(segment)) continue
    for (const pattern of INSTALL_PATTERNS) {
      if (pattern.re.test(segment)) return pattern.label
    }
    for (const wrapper of INNER_COMMAND_RE) {
      wrapper.lastIndex = 0
      let hit
      while ((hit = wrapper.exec(segment)) !== null) {
        const inner = hit[2] ?? hit[3] ?? hit[4] ?? ""
        const detected = detectInstallCommand(inner, depth + 1)
        if (detected) return detected
      }
    }
  }
  return null
}

export function sanitizeSummary(command) {
  const singleLine = command.replace(/\s+/g, " ").trim()
  const redacted = singleLine
    .replace(URL_CRED_RE, "$1***@")
    .replace(BEARER_RE, "$1***")
    .replace(SECRET_FLAG_RE, "$1***")
  if (redacted.length <= MAX_SUMMARY_LENGTH) return redacted
  return redacted.slice(0, MAX_SUMMARY_LENGTH - 3) + "..."
}

function callKey(input) {
  return `${String(input?.sessionID ?? "")}\0${String(input?.callID ?? "")}`
}

function buildMeta(input, directory) {
  return {
    sessionID: typeof input?.sessionID === "string" ? input.sessionID : "",
    callID: typeof input?.callID === "string" ? input.callID : "",
    messageID: typeof input?.messageID === "string" ? input.messageID : "",
    directory: directory ?? "",
  }
}

export function guardHooks(context, send) {
  if (typeof send !== "function") {
    throw new TypeError("guardHooks requires a send function")
  }
  const pending = new Map()

  function remember(key, entry) {
    if (pending.size >= MAX_PENDING_CALLS) {
      const oldest = pending.keys().next().value
      if (oldest !== undefined) pending.delete(oldest)
    }
    pending.set(key, entry)
  }

  return {
    async "tool.execute.before"(input, output) {
      const tool = String(input?.tool ?? "").toLowerCase()
      const rootDir = resolveProjectRoot(context)
      const meta = buildMeta(input, rootDir)

      if (WRITE_TOOLS.has(tool)) {
        if (!rootDir) {
          throw new Error(say(context, "未确认当前项目目录，已拒绝文件变更。", "Project directory could not be determined; file change rejected."))
        }
        const rawTargets = extractRawTargets(tool, output?.args, context)
        const paths = await collectProtectedPaths(rootDir, rawTargets, context)
        const response = await send("guard.before", { tool, paths }, meta)
        if (!response || response.ok !== true) {
          throw new Error(
            response?.error ||
            say(context, "根端未允许此次文件变更，已阻止执行。", "The host rejected this file change; execution was blocked."),
          )
        }
        if (paths.length > 0) {
          remember(callKey(input), { tool, paths, directory: rootDir })
        }
        return
      }

      if (tool === "bash") {
        const command = extractBashCommand(output?.args)
        const install = detectInstallCommand(command)
        if (!install) return
        const summary = sanitizeSummary(command)
        const response = await send("guard.before", { tool, paths: [], install, summary }, meta)
        if (!response || response.ok !== true) {
          throw new Error(
            response?.error ||
            say(
              context,
              `安装命令（${install}）需要用户专门审批，当前未获允许。`,
              `Install command (${install}) requires explicit user approval and was not allowed.`,
            ),
          )
        }
      }
    },

    async "tool.execute.after"(input) {
      const key = callKey(input)
      const entry = pending.get(key)
      if (!entry) return
      pending.delete(key)
      try {
        const response = await send(
          "guard.after",
          { tool: entry.tool, paths: entry.paths },
          buildMeta(input, entry.directory),
        )
        if (response && response.ok === false) {
          console.warn("workspace-guard: guard.after failed:", response.error || "unknown error")
        }
      } catch (error) {
        console.warn("workspace-guard: guard.after error:", error?.message || error)
      }
    },
  }
}
