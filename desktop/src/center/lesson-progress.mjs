import { randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import path from "node:path"

const LESSON_IDS = Object.freeze([
  "agent",
  "models",
  "workspace",
  "chat",
  "files",
  "tools",
  "skills",
  "team",
  "context",
  "results",
])
const LESSON_SET = new Set(LESSON_IDS)
const PROGRESS_KEYS = new Set(["current", "done", "skipped"])
const FILE_NAME = "tutorial-progress.json"

function defaultProgress() {
  return { current: LESSON_IDS[0], done: [], skipped: [] }
}

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function normalizeProgress(value) {
  if (!isPlainObject(value)) return null
  const keys = Object.keys(value)
  if (keys.length !== PROGRESS_KEYS.size || keys.some((key) => !PROGRESS_KEYS.has(key))) return null
  if (typeof value.current !== "string" || !LESSON_SET.has(value.current)) return null
  if (!Array.isArray(value.done) || !Array.isArray(value.skipped)) return null

  const done = new Set()
  for (const id of value.done) {
    if (typeof id !== "string" || !LESSON_SET.has(id)) return null
    done.add(id)
  }
  const skipped = new Set()
  for (const id of value.skipped) {
    if (typeof id !== "string" || !LESSON_SET.has(id)) return null
    if (!done.has(id)) skipped.add(id)
  }
  return {
    current: value.current,
    done: LESSON_IDS.filter((id) => done.has(id)),
    skipped: LESSON_IDS.filter((id) => skipped.has(id)),
  }
}

function progressLocation(stateDir) {
  if (typeof stateDir !== "string" || !stateDir.trim() || stateDir.includes("\0")) {
    throw new TypeError("stateDir must be a non-empty directory path")
  }
  const directory = path.resolve(stateDir)
  return { directory, file: path.join(directory, FILE_NAME) }
}

export function readLessonProgress(stateDir) {
  const { file } = progressLocation(stateDir)
  let source
  try {
    source = readFileSync(file, "utf8")
  } catch (error) {
    if (error?.code === "ENOENT") return defaultProgress()
    throw error
  }
  let stored
  try {
    stored = JSON.parse(source.replace(/^\uFEFF/, ""))
  } catch {
    return defaultProgress()
  }
  return normalizeProgress(stored) ?? defaultProgress()
}

export function saveLessonProgress(stateDir, payload) {
  const { directory, file } = progressLocation(stateDir)
  const progress = normalizeProgress(payload)
  if (!progress) throw new TypeError("Invalid tutorial progress data")

  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`
  try {
    writeFileSync(temporary, JSON.stringify(progress, null, 2) + "\n", {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    })
    renameSync(temporary, file)
  } catch (error) {
    try {
      unlinkSync(temporary)
    } catch {}
    throw error
  }
  return progress
}
