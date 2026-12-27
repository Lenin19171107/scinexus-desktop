import { execFile } from "node:child_process"
import { constants as fsConstants } from "node:fs"
import { access, lstat, open } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

const MAX_PDF_BYTES = 50 * 1024 * 1024
const MAX_PAGE_LIMIT = 10_000
const MAX_TEXT_CHARS = 200_000
const MAX_STDOUT_BYTES = 4 * 1024 * 1024
const MAX_HEADER_BYTES = 1024
const TIMEOUT_MS = 15_000
const SAFE_ENV_KEYS = ["PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "SystemDrive", "TEMP", "TMP", "LANG", "LC_ALL"]
const PDF_MAGIC = Buffer.from("%PDF-", "ascii")
const ENCRYPTED_PATTERN = /encrypted|password/i
const PDFINFO_PAGES_PATTERN = /^Pages:\s*(\d+)\s*$/im
const PDFINFO_ENCRYPTED_PATTERN = /^Encrypted:\s*yes\b/im

const PYTHON_EXTRACTOR = `
import json
import sys

def emit(payload):
    sys.stdout.write(json.dumps(payload, ensure_ascii=True))

def read_with_pymupdf(pdf_path, page_number, max_chars, max_pages):
    import pymupdf
    if hasattr(pymupdf, "TOOLS") and hasattr(pymupdf.TOOLS, "mupdf_display_errors"):
        pymupdf.TOOLS.mupdf_display_errors(False)
    with pymupdf.open(filename=pdf_path, filetype="pdf") as doc:
        if not getattr(doc, "is_pdf", True):
            return {"ok": False, "code": "invalid"}
        if getattr(doc, "needs_pass", False):
            return {"ok": False, "code": "encrypted"}
        pages = int(doc.page_count)
        if pages < 1:
            return {"ok": False, "code": "invalid"}
        if pages > max_pages:
            return {"ok": False, "code": "too_many_pages", "pages": pages}
        if page_number < 1 or page_number > pages:
            return {"ok": False, "code": "out_of_range", "pages": pages}
        page = doc.load_page(page_number - 1)
        text = (page.get_text("text") or "").replace("\\r\\n", "\\n").replace("\\r", "\\n")
        if len(text) > max_chars:
            return {"ok": False, "code": "text_too_large", "pages": pages}
        images = len(page.get_images(full=False)) if not text.strip() else 0
        return {"ok": True, "tool": "pymupdf", "pages": pages, "text": text, "images": images}

def read_with_pypdf(pdf_path, page_number, max_chars, max_pages):
    from pypdf import PdfReader
    reader = PdfReader(pdf_path, strict=False)
    if getattr(reader, "is_encrypted", False):
        return {"ok": False, "code": "encrypted"}
    pages = len(reader.pages)
    if pages < 1:
        return {"ok": False, "code": "invalid"}
    if pages > max_pages:
        return {"ok": False, "code": "too_many_pages", "pages": pages}
    if page_number < 1 or page_number > pages:
        return {"ok": False, "code": "out_of_range", "pages": pages}
    page = reader.pages[page_number - 1]
    text = (page.extract_text() or "").replace("\\r\\n", "\\n").replace("\\r", "\\n")
    if len(text) > max_chars:
        return {"ok": False, "code": "text_too_large", "pages": pages}
    images = 0
    if not text.strip():
        try:
            images = len(page.images)
        except Exception:
            images = 0
    return {"ok": True, "tool": "pypdf", "pages": pages, "text": text, "images": images}

def main():
    pdf_path = sys.argv[1]
    page_number = int(sys.argv[2])
    max_chars = int(sys.argv[3])
    max_pages = int(sys.argv[4])
    missing = True
    for loader in (read_with_pymupdf, read_with_pypdf):
        try:
            result = loader(pdf_path, page_number, max_chars, max_pages)
            emit(result)
            return
        except ImportError:
            continue
        except Exception as err:
            missing = False
            detail = str(err).lower()
            if "password" in detail or "encrypt" in detail or "auth" in detail:
                emit({"ok": False, "code": "encrypted"})
            else:
                emit({"ok": False, "code": "invalid"})
            return
    if missing:
        emit({"ok": False, "code": "no_library"})

main()
`

function pdfError(code, zh, zhText, enText, extras = {}) {
  const err = new Error(zh ? zhText : enText)
  err.name = "PdfError"
  err.code = code
  Object.assign(err, extras)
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

async function isExecutable(candidate) {
  try {
    const stats = await lstat(candidate)
    if (!stats.isFile() || stats.isSymbolicLink()) return false
    await access(candidate, process.platform === "win32" ? fsConstants.F_OK : fsConstants.X_OK)
    return true
  } catch {
    return false
  }
}

async function findExecutables(baseName) {
  const pathValue = process.env.PATH ?? ""
  if (!pathValue) return []
  const entries = pathValue.split(path.delimiter).map((entry) => entry.trim().replace(/^"(.*)"$/, "$1")).filter(Boolean)
  const names = process.platform === "win32" ? [`${baseName}.exe`] : [baseName]
  const seen = new Set()
  const matches = []
  for (const dir of entries) {
    for (const fileName of names) {
      const candidate = path.join(dir, fileName)
      const normalized = process.platform === "win32" ? candidate.toLowerCase() : candidate
      if (seen.has(normalized)) continue
      seen.add(normalized)
      if (await isExecutable(candidate)) {
        matches.push(candidate)
      }
    }
  }
  return matches
}

function runCommand(executable, args, zh) {
  return new Promise((resolve, reject) => {
    execFile(
      executable,
      args,
      {
        shell: false,
        windowsHide: true,
        timeout: TIMEOUT_MS,
        maxBuffer: MAX_STDOUT_BYTES,
        encoding: "utf8",
        cwd: os.tmpdir(),
        env: buildSafeEnv(),
        killSignal: "SIGKILL",
      },
      (err, stdout, stderr) => {
        if (!err) {
          resolve({ stdout: String(stdout ?? ""), stderr: String(stderr ?? "") })
          return
        }
        if (err.code === "ETIMEDOUT" || err.killed) {
          reject(pdfError(
            "pdf-timeout",
            zh,
            `读取 PDF 超时（超过 ${TIMEOUT_MS / 1000} 秒），已终止解析。`,
            `PDF extraction timed out after ${TIMEOUT_MS / 1000} seconds and was stopped.`,
          ))
          return
        }
        if (err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
          reject(pdfError(
            "pdf-too-large",
            zh,
            `PDF 单页文本超过读取上限（${MAX_STDOUT_BYTES / (1024 * 1024)} MB）。`,
            `PDF page output exceeded the ${MAX_STDOUT_BYTES / (1024 * 1024)} MB buffer limit.`,
          ))
          return
        }
        err.stdout = String(stdout ?? "")
        err.stderr = String(stderr ?? "")
        reject(err)
      },
    )
  })
}

async function verifyPdfFile(fullPath, zh) {
  if (typeof fullPath !== "string" || !fullPath || fullPath.includes("\0")) {
    throw pdfError("pdf-invalid-path", zh, "无效的 PDF 文件路径。", "Invalid PDF file path.")
  }
  let stats
  try {
    stats = await lstat(fullPath)
  } catch {
    throw pdfError("pdf-missing", zh, "找不到指定的 PDF 文件。", "The specified PDF file was not found.")
  }
  if (stats.isSymbolicLink() || !stats.isFile()) {
    throw pdfError("pdf-invalid-path", zh, "目标不是项目内的普通 PDF 文件。", "Target is not a regular PDF file inside the project.")
  }
  if (path.extname(fullPath).toLowerCase() !== ".pdf") {
    throw pdfError("pdf-invalid-type", zh, "仅支持读取扩展名为 .pdf 的文件。", "Only files with a .pdf extension are supported.")
  }
  if (stats.size <= 0) {
    throw pdfError("pdf-empty", zh, "PDF 文件为空，无法读取。", "The PDF file is empty.")
  }
  if (stats.size > MAX_PDF_BYTES) {
    const limitMb = Math.round(MAX_PDF_BYTES / (1024 * 1024))
    throw pdfError(
      "pdf-file-too-large",
      zh,
      `PDF 文件超过 ${limitMb} MB 上限，无法直接读取。`,
      `PDF file exceeds the ${limitMb} MB size limit.`,
    )
  }
  let handle
  try {
    handle = await open(fullPath, "r")
    const buffer = Buffer.alloc(Math.min(MAX_HEADER_BYTES, stats.size))
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    if (buffer.subarray(0, bytesRead).indexOf(PDF_MAGIC) === -1) {
      throw pdfError("pdf-invalid", zh, "文件内容不是有效的 PDF 文档（缺少 %PDF- 文件头）。", "File content is not a valid PDF document (missing %PDF- header).")
    }
  } finally {
    if (handle) await handle.close()
  }
}

function mapStructuredFailure(payload, pageNumber, zh) {
  const pages = Number.isInteger(payload.pages) ? payload.pages : undefined
  switch (payload.code) {
    case "encrypted":
      return pdfError(
        "pdf-encrypted",
        zh,
        "PDF 已加密或需要密码，暂不支持直接读取。",
        "This PDF is encrypted or password-protected and cannot be read directly.",
      )
    case "too_many_pages":
      return pdfError(
        "pdf-too-many-pages",
        zh,
        `PDF 页数超过上限（共 ${pages ?? "?"} 页，最多支持 ${MAX_PAGE_LIMIT} 页）。`,
        `PDF page count exceeds the limit (${pages ?? "?"} pages; maximum is ${MAX_PAGE_LIMIT}).`,
        pages ? { pages } : {},
      )
    case "out_of_range":
      return pdfError(
        "pdf-page-out-of-range",
        zh,
        `页码超出范围：请求第 ${pageNumber} 页，该 PDF 共 ${pages} 页（有效范围 1–${pages}）。`,
        `Page number out of range: requested page ${pageNumber} of ${pages} (valid range 1–${pages}).`,
        pages ? { pages } : {},
      )
    case "text_too_large":
      return pdfError(
        "pdf-too-large",
        zh,
        `第 ${pageNumber} 页文本超过 ${MAX_TEXT_CHARS.toLocaleString("en-US")} 字符上限。`,
        `Page ${pageNumber} text exceeds the ${MAX_TEXT_CHARS.toLocaleString("en-US")}-character limit.`,
        pages ? { pages } : {},
      )
    default:
      return pdfError(
        "pdf-invalid",
        zh,
        "无法解析该 PDF 文件，文件可能已损坏或格式不受支持。",
        "Failed to parse this PDF file; it may be corrupted or unsupported.",
      )
  }
}

function finalizeResult(pages, rawText, images, pageNumber, zh) {
  if (!Number.isInteger(pages) || pages < 1) {
    throw pdfError("pdf-invalid", zh, "无法确认 PDF 总页数。", "Could not determine PDF page count.")
  }
  if (pages > MAX_PAGE_LIMIT) {
    throw mapStructuredFailure({ code: "too_many_pages", pages }, pageNumber, zh)
  }
  if (pageNumber > pages) {
    throw mapStructuredFailure({ code: "out_of_range", pages }, pageNumber, zh)
  }
  const text = String(rawText ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n")
  if (text.length > MAX_TEXT_CHARS) {
    throw mapStructuredFailure({ code: "text_too_large", pages }, pageNumber, zh)
  }
  if (!text.trim() && images > 0) {
    throw pdfError(
      "pdf-ocr-required",
      zh,
      `第 ${pageNumber} 页（共 ${pages} 页）未提取到文本，检测到 ${images} 张图像，可能是扫描版 PDF，需要本地 OCR；当前不会自动运行 OCR 或安装工具。`,
      `Page ${pageNumber} of ${pages} has no extractable text and contains ${images} image(s). It may be a scanned PDF requiring local OCR; automatic OCR and tool installation are disabled.`,
      { pages, images },
    )
  }
  return { pages, text }
}

function countPdfImagesList(output) {
  const lines = output.split(/\r?\n/)
  let tableStarted = false
  let count = 0
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    if (/^-+(?:\s+-+)*$/.test(trimmed)) {
      tableStarted = true
      continue
    }
    if (tableStarted) count += 1
  }
  return count
}

async function tryPoppler(fullPath, pageNumber, zh) {
  const [pdfinfoBins, pdftotextBins, pdfimagesBins] = await Promise.all([
    findExecutables("pdfinfo"),
    findExecutables("pdftotext"),
    findExecutables("pdfimages"),
  ])
  if (!pdfinfoBins.length || !pdftotextBins.length) return null
  const pdfinfoBin = pdfinfoBins[0]
  const pdftotextBin = pdftotextBins[0]

  let infoOutput
  try {
    infoOutput = (await runCommand(pdfinfoBin, ["-enc", "UTF-8", fullPath], zh)).stdout
  } catch (err) {
    if (err.code === "ENOENT") return null
    if (err.code === "pdf-timeout" || err.code === "pdf-too-large") throw err
    const combined = `${err.stderr ?? ""}\n${err.stdout ?? ""}`
    if (ENCRYPTED_PATTERN.test(combined)) {
      throw mapStructuredFailure({ code: "encrypted" }, pageNumber, zh)
    }
    throw mapStructuredFailure({ code: "invalid" }, pageNumber, zh)
  }

  if (PDFINFO_ENCRYPTED_PATTERN.test(infoOutput)) {
    throw mapStructuredFailure({ code: "encrypted" }, pageNumber, zh)
  }
  const pagesMatch = PDFINFO_PAGES_PATTERN.exec(infoOutput)
  if (!pagesMatch) {
    throw mapStructuredFailure({ code: "invalid" }, pageNumber, zh)
  }
  const pages = Number.parseInt(pagesMatch[1], 10)
  if (!Number.isInteger(pages) || pages < 1) {
    throw mapStructuredFailure({ code: "invalid" }, pageNumber, zh)
  }
  if (pages > MAX_PAGE_LIMIT) {
    throw mapStructuredFailure({ code: "too_many_pages", pages }, pageNumber, zh)
  }
  if (pageNumber > pages) {
    throw mapStructuredFailure({ code: "out_of_range", pages }, pageNumber, zh)
  }

  let textOutput
  try {
    textOutput = (await runCommand(
      pdftotextBin,
      ["-enc", "UTF-8", "-f", String(pageNumber), "-l", String(pageNumber), "-nopgbrk", fullPath, "-"],
      zh,
    )).stdout
  } catch (err) {
    if (err.code === "ENOENT") return null
    if (err.code === "pdf-timeout" || err.code === "pdf-too-large") throw err
    const combined = `${err.stderr ?? ""}\n${err.stdout ?? ""}`
    if (ENCRYPTED_PATTERN.test(combined)) {
      throw mapStructuredFailure({ code: "encrypted" }, pageNumber, zh)
    }
    throw mapStructuredFailure({ code: "invalid" }, pageNumber, zh)
  }

  let images = 0
  if (!textOutput.trim() && pdfimagesBins.length) {
    try {
      const imagesOutput = (await runCommand(
        pdfimagesBins[0],
        ["-list", "-f", String(pageNumber), "-l", String(pageNumber), fullPath],
        zh,
      )).stdout
      images = countPdfImagesList(imagesOutput)
    } catch {
      images = 0
    }
  }

  return finalizeResult(pages, textOutput, images, pageNumber, zh)
}

async function tryPython(fullPath, pageNumber, zh) {
  const candidates = []
  for (const name of process.platform === "win32" ? ["python", "python3"] : ["python3", "python"]) {
    for (const executable of await findExecutables(name)) {
      candidates.push({ executable, prefixArgs: [] })
    }
  }
  if (process.platform === "win32") {
    for (const executable of await findExecutables("py")) {
      candidates.push({ executable, prefixArgs: ["-3"] })
    }
  }

  const scriptArgs = [
    "-I",
    "-B",
    "-X",
    "utf8",
    "-c",
    PYTHON_EXTRACTOR,
    fullPath,
    String(pageNumber),
    String(MAX_TEXT_CHARS),
    String(MAX_PAGE_LIMIT),
  ]

  for (const candidate of candidates) {
    let output
    try {
      output = (await runCommand(candidate.executable, [...candidate.prefixArgs, ...scriptArgs], zh)).stdout
    } catch (err) {
      if (err.code === "pdf-timeout" || err.code === "pdf-too-large") throw err
      continue
    }
    let payload
    try {
      payload = JSON.parse(output.trim())
    } catch {
      continue
    }
    if (!payload || typeof payload !== "object") continue
    if (payload.ok === true) {
      return finalizeResult(payload.pages, payload.text, Number(payload.images) || 0, pageNumber, zh)
    }
    if (payload.code === "no_library") continue
    throw mapStructuredFailure(payload, pageNumber, zh)
  }

  return null
}

export async function readPdf(ctx, relative, pageNumber = 1) {
  const zh = ctx?.zh !== false
  if (!ctx || typeof ctx.file !== "function") {
    throw pdfError("pdf-invalid-context", zh, "缺少项目文件校验上下文。", "Missing project file validation context.")
  }
  if (typeof relative !== "string" || !relative.trim() || relative.includes("\0")) {
    throw pdfError("pdf-invalid-path", zh, "无效的 PDF 文件路径。", "Invalid PDF file path.")
  }
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > MAX_PAGE_LIMIT) {
    throw pdfError(
      "pdf-invalid-page",
      zh,
      `页码必须为 1 至 ${MAX_PAGE_LIMIT} 之间的整数。`,
      `Page number must be an integer between 1 and ${MAX_PAGE_LIMIT}.`,
    )
  }

  if (typeof ctx.assertCurrent === "function") await ctx.assertCurrent()
  const fullPath = await ctx.file(relative)
  await verifyPdfFile(fullPath, zh)

  let result = await tryPoppler(fullPath, pageNumber, zh)
  if (!result) {
    result = await tryPython(fullPath, pageNumber, zh)
  }
  if (!result) {
    throw pdfError(
      "pdf-tool-missing",
      zh,
      "未检测到可用的本地 PDF 解析工具（需要同时安装 pdftotext 与 pdfinfo，或 Python pymupdf / pypdf）。应用不会自动安装工具，请自行安装后重试。",
      "No supported local PDF parser was found (requires both pdftotext and pdfinfo, or Python pymupdf / pypdf). Automatic installation is disabled; install one locally and retry.",
    )
  }

  if (typeof ctx.assertCurrent === "function") await ctx.assertCurrent()
  return result
}
