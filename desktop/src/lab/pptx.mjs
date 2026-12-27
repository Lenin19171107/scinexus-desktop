// Generates real, editable 16:9 PowerPoint (.pptx) buffers from a text outline
// by reusing an installed Python 3 + python-pptx runtime with no new npm dependencies.
import { spawn } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { detectPythonBase } from "../center/tools-detect.mjs"

const MISSING_PPTX_EXIT = 42
const HELPER_TIMEOUT_MS = 30_000
const MAX_STDERR_BYTES = 16_384

let cachedHelperSource = null

async function readHelperSource() {
  if (cachedHelperSource === null) {
    cachedHelperSource = await readFile(new URL("./pptx-helper.py", import.meta.url), "utf8")
  }
  return cachedHelperSource
}

function normalizePayload(input) {
  if (!input || typeof input !== "object") {
    throw new Error("Slide specification must be an object.")
  }
  const zh = input.zh !== false
  if (!Array.isArray(input.slides)) {
    throw new Error(zh ? "幻灯片列表格式无效。" : "Slides list must be an array.")
  }
  const title = typeof input.title === "string" ? input.title : String(input.title ?? "")
  const slides = input.slides.map((slide, index) => {
    if (!slide || typeof slide !== "object") {
      throw new Error(zh ? `第 ${index + 1} 节内容格式无效。` : `Slide ${index + 1} must be an object.`)
    }
    if (slide.lines !== undefined && !Array.isArray(slide.lines)) {
      throw new Error(zh ? `第 ${index + 1} 节的条目列表无效。` : `Slide ${index + 1} lines must be an array.`)
    }
    return {
      title: typeof slide.title === "string" ? slide.title : String(slide.title ?? ""),
      lines: (slide.lines ?? []).map((line) => (typeof line === "string" ? line : String(line ?? ""))),
      source: typeof slide.source === "string" ? slide.source : String(slide.source ?? ""),
    }
  })
  return { title, zh, slides }
}

function runHelper(executable, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONUTF8: "1",
        PYTHONIOENCODING: "utf-8",
      },
    })
    let stderr = ""
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill()
      reject(new Error("PPTX generation timed out."))
    }, HELPER_TIMEOUT_MS)

    child.stdout.on("data", () => {})
    child.stderr.on("data", (chunk) => {
      if (stderr.length < MAX_STDERR_BYTES) {
        stderr += chunk.toString("utf8").slice(0, MAX_STDERR_BYTES - stderr.length)
      }
    })
    child.on("error", (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(err)
    })
    child.on("close", (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code, stderr: stderr.trim() })
    })
  })
}

async function listPythonCandidates() {
  const detection = await detectPythonBase()
  const candidates = (detection.candidates || []).filter((item) => item.detected && item.path)
  candidates.sort((left, right) => {
    if (Boolean(right.supported) !== Boolean(left.supported)) {
      return right.supported ? 1 : -1
    }
    return String(right.version || "").localeCompare(String(left.version || ""), undefined, { numeric: true })
  })
  return candidates
}

export async function buildSlides({ title, zh = true, slides } = {}) {
  const payload = normalizePayload({ title, zh, slides })
  const candidates = await listPythonCandidates()
  if (!candidates.length) {
    throw new Error(
      payload.zh
        ? "未检测到 Python 3。生成可编辑 PowerPoint（.pptx）需要本机安装 Python 3 与 python-pptx。"
        : "Python 3 was not found. Generating editable PowerPoint (.pptx) files requires Python 3 with python-pptx.",
    )
  }

  const scratchDir = await mkdtemp(path.join(os.tmpdir(), "scinexus-pptx-"))
  try {
    const helperPath = path.join(scratchDir, "pptx-helper.py")
    const inputPath = path.join(scratchDir, "input.json")
    const outputPath = path.join(scratchDir, "output.pptx")
    await writeFile(helperPath, await readHelperSource(), "utf8")
    await writeFile(inputPath, JSON.stringify(payload), "utf8")

    let missingPptxCount = 0
    let lastError = ""
    for (const candidate of candidates) {
      const args = [...(candidate.prefixArgs || []), "-X", "utf8", "-B", helperPath, inputPath, outputPath]
      const result = await runHelper(candidate.path, args)
      if (result.code === 0) {
        const buffer = await readFile(outputPath)
        if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
          throw new Error(
            payload.zh ? "生成的 PPTX 文件头无效。" : "Generated PPTX output is not a valid ZIP package.",
          )
        }
        return buffer
      }
      if (result.code === MISSING_PPTX_EXIT || result.stderr.includes("SCINEXUS_MISSING_PYTHON_PPTX")) {
        missingPptxCount += 1
        continue
      }
      lastError = result.stderr || `exit code ${result.code}`
      break
    }

    if (missingPptxCount === candidates.length) {
      throw new Error(
        payload.zh
          ? "已找到 Python，但缺少 python-pptx 库；当前未自动安装依赖。请先配置 python-pptx，或改用可编辑文本提纲。"
          : "Python was found, but the python-pptx package is missing. No package was installed automatically; install python-pptx or export an editable text outline instead.",
      )
    }
    throw new Error(
      payload.zh
        ? `生成 PPTX 失败：${lastError || "未知错误"}`
        : `Failed to generate PPTX: ${lastError || "unknown error"}`,
    )
  } finally {
    await rm(scratchDir, { recursive: true, force: true })
  }
}
