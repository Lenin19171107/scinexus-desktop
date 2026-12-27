// Generates real, editable Word (.docx) buffers from Markdown via a local
// pandoc binary located safely on PATH. Runs pandoc with --sandbox, stdin/stdout
// only, and an isolated empty working directory; no shell, no remote/local
// resource fetches, no embedded images, and no raw HTML/TeX injection.
import { spawn } from "node:child_process"
import { constants as fsConstants } from "node:fs"
import { access, lstat, mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

const MAX_INPUT_BYTES = 2 * 1024 * 1024
const MAX_AST_BYTES = 16 * 1024 * 1024
const MAX_OUTPUT_BYTES = 20 * 1024 * 1024
const MAX_STDERR_BYTES = 64 * 1024
const TIMEOUT_MS = 20_000
const SAFE_ENV_KEYS = ["SYSTEMROOT", "WINDIR", "SystemDrive", "TEMP", "TMP", "LANG", "LC_ALL"]
const READER_FORMAT =
  "markdown+tex_math_dollars+tex_math_single_backslash-raw_html-raw_tex-raw_attribute-markdown_in_html_blocks-yaml_metadata_block-implicit_figures-smart-latex_macros"
const MATH_FALLBACK_RE = /Could not convert TeX math/i
const SAFE_LINK_SCHEME_RE = /^(?:https?:\/\/|mailto:|#)/i

function docxError(code, zh, zhText, enText) {
  const err = new Error(zh ? zhText : enText)
  err.name = "DocxError"
  err.code = code
  return err
}

function buildSafeEnv() {
  const safeEnv = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value !== "string") continue
    if (SAFE_ENV_KEYS.includes(key.toUpperCase()) || SAFE_ENV_KEYS.includes(key)) {
      safeEnv[key] = value
    }
  }
  return safeEnv
}

function getPathValue() {
  for (const [key, value] of Object.entries(process.env)) {
    if (key.toUpperCase() === "PATH" && typeof value === "string") return value
  }
  return ""
}

async function isExecutableFile(candidate) {
  try {
    const stats = await lstat(candidate)
    if (!stats.isFile() || stats.isSymbolicLink()) return false
    const mode = process.platform === "win32" ? fsConstants.F_OK : fsConstants.X_OK
    await access(candidate, mode)
    return true
  } catch {
    return false
  }
}

async function findPandocExecutable() {
  const pathValue = getPathValue()
  if (!pathValue) return null
  const fileName = process.platform === "win32" ? "pandoc.exe" : "pandoc"
  const dirs = pathValue
    .split(path.delimiter)
    .map((entry) => entry.trim().replace(/^"(.*)"$/, "$1"))
    .filter((entry) => entry && path.isAbsolute(entry))
  const seen = new Set()
  for (const dir of dirs) {
    const candidate = path.resolve(dir, fileName)
    const key = process.platform === "win32" ? candidate.toLowerCase() : candidate
    if (seen.has(key)) continue
    seen.add(key)
    if (await isExecutableFile(candidate)) return candidate
  }
  return null
}

function isSafeLinkUrl(url) {
  if (typeof url !== "string") return false
  return SAFE_LINK_SCHEME_RE.test(url.trim())
}

function sanitizeInlines(items) {
  if (!Array.isArray(items)) return []
  const out = []
  for (const item of items) {
    if (!item || typeof item !== "object") {
      out.push(item)
      continue
    }
    if (item.t === "Image") {
      const alt = Array.isArray(item.c) ? sanitizeInlines(item.c[1]) : []
      out.push(...alt)
      continue
    }
    if (item.t === "RawInline") {
      const rawText = Array.isArray(item.c) ? String(item.c[1] ?? "") : ""
      if (rawText) out.push({ t: "Str", c: rawText })
      continue
    }
    if (item.t === "Link") {
      const attr = item.c?.[0]
      const label = sanitizeInlines(item.c?.[1])
      const target = item.c?.[2]
      const url = Array.isArray(target) ? target[0] : ""
      if (isSafeLinkUrl(url)) {
        out.push({ t: "Link", c: [attr, label, target] })
      } else {
        out.push(...label)
      }
      continue
    }
    out.push(sanitizeValue(item))
  }
  return out
}

function sanitizeBlocks(items) {
  if (!Array.isArray(items)) return []
  const out = []
  for (const item of items) {
    if (item && typeof item === "object" && item.t === "RawBlock") {
      const rawText = Array.isArray(item.c) ? String(item.c[1] ?? "") : ""
      if (rawText) out.push({ t: "Para", c: [{ t: "Str", c: rawText }] })
      continue
    }
    out.push(sanitizeValue(item))
  }
  return out
}

function sanitizeCaption(caption) {
  if (!Array.isArray(caption) || caption.length !== 2) return [null, []]
  const shortCaption = caption[0] === null ? null : sanitizeInlines(caption[0])
  return [shortCaption, sanitizeBlocks(caption[1])]
}

function sanitizeRow(row) {
  if (!Array.isArray(row) || row.length !== 2) return row
  const cells = Array.isArray(row[1])
    ? row[1].map((cell) => {
        if (!Array.isArray(cell) || cell.length !== 5) return cell
        return [cell[0], cell[1], cell[2], cell[3], sanitizeBlocks(cell[4])]
      })
    : []
  return [row[0], cells]
}

function sanitizeTable(content) {
  if (!Array.isArray(content) || content.length !== 6) return content
  const [attr, caption, colSpecs, head, bodies, foot] = content
  const cleanHead = [head[0], Array.isArray(head[1]) ? head[1].map(sanitizeRow) : []]
  const cleanBodies = Array.isArray(bodies)
    ? bodies.map((body) => [
        body[0],
        body[1],
        Array.isArray(body[2]) ? body[2].map(sanitizeRow) : [],
        Array.isArray(body[3]) ? body[3].map(sanitizeRow) : [],
      ])
    : []
  const cleanFoot = [foot[0], Array.isArray(foot[1]) ? foot[1].map(sanitizeRow) : []]
  return [attr, sanitizeCaption(caption), colSpecs, cleanHead, cleanBodies, cleanFoot]
}

function sanitizeValue(node) {
  if (Array.isArray(node)) return node.map(sanitizeValue)
  if (!node || typeof node !== "object") return node
  const tag = node.t
  if (!("c" in node)) return node
  const content = node.c
  switch (tag) {
    case "Para":
    case "Plain":
      return { t: tag, c: sanitizeInlines(content) }
    case "Header":
      return { t: tag, c: [content[0], content[1], sanitizeInlines(content[2])] }
    case "Emph":
    case "Underline":
    case "Strong":
    case "Strikeout":
    case "Superscript":
    case "Subscript":
    case "SmallCaps":
      return { t: tag, c: sanitizeInlines(content) }
    case "Quoted":
    case "Span":
    case "Cite":
      return { t: tag, c: [content[0], sanitizeInlines(content[1])] }
    case "Link": {
      const url = Array.isArray(content?.[2]) ? content[2][0] : ""
      const label = sanitizeInlines(content?.[1])
      if (isSafeLinkUrl(url)) return { t: tag, c: [content[0], label, content[2]] }
      return { t: "Span", c: [["", [], []], label] }
    }
    case "Image":
      return { t: "Span", c: [["", [], []], sanitizeInlines(content?.[1])] }
    case "RawInline":
      return { t: "Str", c: String(content?.[1] ?? "") }
    case "RawBlock":
      return { t: "Para", c: [{ t: "Str", c: String(content?.[1] ?? "") }] }
    case "BlockQuote":
    case "Note":
      return { t: tag, c: sanitizeBlocks(content) }
    case "Div":
      return { t: tag, c: [content[0], sanitizeBlocks(content[1])] }
    case "BulletList":
      return { t: tag, c: Array.isArray(content) ? content.map(sanitizeBlocks) : [] }
    case "OrderedList":
      return { t: tag, c: [content[0], Array.isArray(content[1]) ? content[1].map(sanitizeBlocks) : []] }
    case "DefinitionList":
      return {
        t: tag,
        c: Array.isArray(content)
          ? content.map(([term, defs]) => [
              sanitizeInlines(term),
              Array.isArray(defs) ? defs.map(sanitizeBlocks) : [],
            ])
          : [],
      }
    case "LineBlock":
      return { t: tag, c: Array.isArray(content) ? content.map(sanitizeInlines) : [] }
    case "Figure":
      return { t: tag, c: [content[0], sanitizeCaption(content[1]), sanitizeBlocks(content[2])] }
    case "Table":
      return { t: tag, c: sanitizeTable(content) }
    default:
      return { t: tag, c: sanitizeValue(content) }
  }
}

function runPandoc(executable, args, inputBuffer, { cwd, maxOutputBytes, zh }) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      shell: false,
      windowsHide: true,
      cwd,
      env: buildSafeEnv(),
      stdio: ["pipe", "pipe", "pipe"],
    })
    const stdoutChunks = []
    let stdoutBytes = 0
    let stderrBytes = 0
    const stderrChunks = []
    let settled = false

    const finish = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn(value)
    }

    const stopChild = () => {
      try {
        child.kill("SIGKILL")
      } catch {
        try {
          child.kill()
        } catch {
          // Child may have already exited.
        }
      }
    }

    const timer = setTimeout(() => {
      stopChild()
      finish(
        reject,
        docxError(
          "docx-timeout",
          zh,
          `DOCX 转换超时（超过 ${TIMEOUT_MS / 1000} 秒），请改用 Markdown 导出。`,
          `DOCX conversion timed out after ${TIMEOUT_MS / 1000} seconds. Export as Markdown instead.`,
        ),
      )
    }, TIMEOUT_MS)

    child.stdout.on("data", (chunk) => {
      stdoutBytes += chunk.length
      if (stdoutBytes > maxOutputBytes) {
        stopChild()
        finish(
          reject,
          docxError(
            "docx-output-too-large",
            zh,
            `DOCX 输出超过体积上限（${maxOutputBytes / (1024 * 1024)} MB），请拆分内容或改用 Markdown 导出。`,
            `DOCX output exceeded the ${maxOutputBytes / (1024 * 1024)} MB limit. Split the report or export as Markdown instead.`,
          ),
        )
        return
      }
      stdoutChunks.push(chunk)
    })

    child.stderr.on("data", (chunk) => {
      if (stderrBytes >= MAX_STDERR_BYTES) return
      const remaining = MAX_STDERR_BYTES - stderrBytes
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk
      stderrChunks.push(slice)
      stderrBytes += slice.length
    })

    child.stdin.on("error", () => {
      // Ignore EPIPE when pandoc exits before consuming all stdin.
    })

    child.on("error", (err) => {
      finish(
        reject,
        docxError(
          "docx-spawn-failed",
          zh,
          `无法启动本地 pandoc（${err.message}），请改用 Markdown 导出。`,
          `Failed to start local pandoc (${err.message}). Export as Markdown instead.`,
        ),
      )
    })

    child.on("close", (code) => {
      const stderr = Buffer.concat(stderrChunks).toString("utf8").trim()
      finish(resolve, { code, stdout: Buffer.concat(stdoutChunks), stderr })
    })

    child.stdin.end(inputBuffer)
  })
}

function compactWarning(stderr) {
  const firstLine = stderr.split(/\r?\n/).find((line) => line.trim()) || ""
  return firstLine.slice(0, 200)
}

function isValidDocxZip(buffer) {
  return (
    Buffer.isBuffer(buffer) &&
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  )
}

export async function buildDocx({ markdown, zh = true } = {}) {
  const useZh = zh !== false
  if (typeof markdown !== "string") {
    throw docxError(
      "docx-invalid-input",
      useZh,
      "DOCX 导出需要有效的 Markdown 文本，可改用 Markdown 导出。",
      "DOCX export requires valid Markdown text. Export as Markdown instead.",
    )
  }
  if (markdown.includes("\0")) {
    throw docxError(
      "docx-invalid-input",
      useZh,
      "输入文本包含不支持的空字符，请清理后重试或改用 Markdown 导出。",
      "Input text contains unsupported NUL characters. Clean the text or export as Markdown instead.",
    )
  }
  const normalized = markdown.replace(/\r\n/g, "\n").replace(/\r/g, "\n")
  if (!normalized.trim()) {
    throw docxError(
      "docx-empty-input",
      useZh,
      "没有可导出的报告内容，请先生成内容或改用 Markdown 导出。",
      "There is no report content to export. Generate content first or export as Markdown instead.",
    )
  }
  const inputBuffer = Buffer.from(normalized, "utf8")
  if (inputBuffer.length > MAX_INPUT_BYTES) {
    throw docxError(
      "docx-input-too-large",
      useZh,
      `输入 Markdown 超过大小上限（${MAX_INPUT_BYTES / (1024 * 1024)} MB），请缩减内容或改用 Markdown 导出。`,
      `Markdown input exceeded the ${MAX_INPUT_BYTES / (1024 * 1024)} MB limit. Shorten the report or export as Markdown instead.`,
    )
  }

  const pandocPath = await findPandocExecutable()
  if (!pandocPath) {
    throw docxError(
      "docx-pandoc-missing",
      useZh,
      "未在 PATH 中找到可用的 pandoc 可执行文件（不会自动安装）。请改用 Markdown 导出。",
      "No usable pandoc executable was found on PATH (nothing is installed automatically). Export as Markdown instead.",
    )
  }

  const emptyCwd = await mkdtemp(path.join(os.tmpdir(), "scinexus-docx-"))
  try {
    const parseResult = await runPandoc(
      pandocPath,
      ["--sandbox", "--from", READER_FORMAT, "--to", "json", "--output", "-"],
      inputBuffer,
      { cwd: emptyCwd, maxOutputBytes: MAX_AST_BYTES, zh: useZh },
    )
    if (parseResult.code !== 0) {
      const detail = compactWarning(parseResult.stderr)
      throw docxError(
        "docx-parse-failed",
        useZh,
        `DOCX 解析 Markdown 失败${detail ? `：${detail}` : ""}。可改用 Markdown 导出。`,
        `DOCX failed to parse Markdown${detail ? `: ${detail}` : ""}. Export as Markdown instead.`,
      )
    }

    let ast
    try {
      ast = JSON.parse(parseResult.stdout.toString("utf8"))
    } catch {
      throw docxError(
        "docx-ast-invalid",
        useZh,
        "DOCX 解析结果无效，请改用 Markdown 导出。",
        "DOCX received an invalid parser AST. Export as Markdown instead.",
      )
    }
    if (!ast || typeof ast !== "object" || !Array.isArray(ast.blocks)) {
      throw docxError(
        "docx-ast-invalid",
        useZh,
        "DOCX 解析结构异常，请改用 Markdown 导出。",
        "DOCX received an unexpected parser structure. Export as Markdown instead.",
      )
    }

    const sanitizedAst = {
      ...ast,
      meta: {},
      blocks: sanitizeBlocks(ast.blocks),
    }
    const astBuffer = Buffer.from(JSON.stringify(sanitizedAst), "utf8")
    if (astBuffer.length > MAX_AST_BYTES) {
      throw docxError(
        "docx-ast-too-large",
        useZh,
        "DOCX 文档结构过大，请拆分内容或改用 Markdown 导出。",
        "DOCX intermediate structure exceeded the size limit. Split the report or export as Markdown instead.",
      )
    }

    const renderResult = await runPandoc(
      pandocPath,
      ["--sandbox", "--from", "json", "--to", "docx", "--output", "-"],
      astBuffer,
      { cwd: emptyCwd, maxOutputBytes: MAX_OUTPUT_BYTES, zh: useZh },
    )
    if (renderResult.code !== 0) {
      const detail = compactWarning(renderResult.stderr)
      throw docxError(
        "docx-render-failed",
        useZh,
        `生成 DOCX 失败${detail ? `：${detail}` : ""}。可改用 Markdown 导出。`,
        `DOCX generation failed${detail ? `: ${detail}` : ""}. Export as Markdown instead.`,
      )
    }
    if (MATH_FALLBACK_RE.test(renderResult.stderr)) {
      const detail = compactWarning(renderResult.stderr)
      throw docxError(
        "docx-math-fallback",
        useZh,
        `部分数学公式无法转换为 Word 可编辑公式${detail ? `（${detail}）` : ""}。请调整公式写法或改用 Markdown 导出。`,
        `Some math expressions could not be converted to editable Word equations${detail ? ` (${detail})` : ""}. Adjust the formula or export as Markdown instead.`,
      )
    }
    if (!isValidDocxZip(renderResult.stdout)) {
      throw docxError(
        "docx-invalid-output",
        useZh,
        "生成的 DOCX 文件格式无效，请改用 Markdown 导出。",
        "Generated DOCX output is not a valid Word package. Export as Markdown instead.",
      )
    }
    return renderResult.stdout
  } finally {
    await rm(emptyCwd, { recursive: true, force: true })
  }
}
