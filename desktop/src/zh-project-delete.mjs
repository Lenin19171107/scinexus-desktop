import { promises as fsp, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

const CHANNELS = [
  "os-zh:project-delete:list",
  "os-zh:project-delete:preview",
  "os-zh:project-delete:remove",
]
const SAFE_SEGMENT = /^[A-Za-z0-9._-]{1,160}$/
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i
const MAX_RECORD_SIZE = 16 * 1024 * 1024
const BUCKET_DEPTH = 4

function trimmed(value) {
  return typeof value === "string" ? value.trim() : ""
}

function languageReader({ isZh, settings, profile, env = process.env }) {
  if (typeof isZh === "function") {
    return () => {
      try {
        return isZh() !== false
      } catch {
        return true
      }
    }
  }
  const profileRoots = [profile, env?.OSE_PROFILE].map((value) => trimmed(value)).filter(Boolean)
  return () => {
    if (typeof settings === "function") {
      try {
        const value = settings()
        if (value?.language === "en") return false
        if (value?.language === "zh") return true
      } catch {
        // Fall back to the persisted preferences file.
      }
    }
    for (const root of profileRoots) {
      try {
        const value = JSON.parse(
          readFileSync(path.join(path.resolve(root), "preferences.json"), "utf8").replace(/^\uFEFF/, ""),
        )
        if (value?.language === "en") return false
        if (value?.language === "zh") return true
      } catch {
        // Try the next profile location.
      }
    }
    return true
  }
}

function isSafeSegment(value) {
  return (
    typeof value === "string" &&
    SAFE_SEGMENT.test(value) &&
    value === value.trim() &&
    !value.endsWith(".") &&
    value !== "." &&
    value !== ".." &&
    !WINDOWS_RESERVED.test(value)
  )
}

function isObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

function normalize(value) {
  const resolved = path.resolve(value)
  return process.platform === "win32" ? resolved.toLowerCase() : resolved
}

function samePath(left, right) {
  return typeof left === "string" && typeof right === "string" && normalize(left) === normalize(right)
}

function isOutsideRelative(relative) {
  return !relative || path.isAbsolute(relative) || relative === ".." || relative.startsWith(".." + path.sep)
}

function relativeSegments(parent, target) {
  const relative = path.relative(path.resolve(parent), path.resolve(target))
  if (isOutsideRelative(relative)) return undefined
  return relative.split(path.sep)
}

function insideDir(root, target) {
  return !isOutsideRelative(path.relative(path.resolve(root), path.resolve(target)))
}

function detail(error) {
  const text = error instanceof Error ? error.message : String(error)
  return text.replace(/\s+/g, " ").trim().slice(0, 200)
}

function mismatchedDataRoot(message) {
  const error = new Error(message)
  error.code = "data_root_mismatch"
  return error
}

function displayName(project, say = (zh) => zh) {
  if (typeof project?.name === "string" && project.name.trim()) return project.name.trim()
  if (typeof project?.worktree === "string" && project.worktree.trim()) {
    const base = path.basename(project.worktree.replace(/[\\/]+$/, ""))
    if (base) return base
  }
  return typeof project?.id === "string" ? project.id : say("未知项目", "Unknown project")
}

function summaryProject(project, say) {
  return {
    id: project.id,
    name: displayName(project, say),
    worktree: typeof project.worktree === "string" ? project.worktree : "",
    ...(Number.isFinite(project.time?.created) ? { createdAt: project.time.created } : {}),
    ...(Number.isFinite(project.time?.activity) ? { activityAt: project.time.activity } : {}),
    archived: project.time?.archived !== undefined && project.time?.archived !== null && project.time?.archived !== false,
  }
}

async function canonicalCompare(value) {
  const resolved = path.resolve(value)
  const real = await fsp.realpath(resolved).catch(async () => {
    const parent = path.dirname(resolved)
    if (parent === resolved) return resolved
    const realParent = await fsp.realpath(parent).catch(() => parent)
    return path.join(realParent, path.basename(resolved))
  })
  return normalize(real)
}

async function sameExistingPath(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false
  if (normalize(left) === normalize(right)) return true
  return (await canonicalCompare(left)) === (await canonicalCompare(right))
}

async function resolveConfigDir(env, homedir, configDir) {
  const explicit = trimmed(configDir) || trimmed(env.OPENSCIENCE_CONFIG_DIR)
  if (explicit) return path.resolve(explicit)
  const base = trimmed(env.XDG_CONFIG_HOME) || path.join(homedir, ".config")
  const resolvedBase = path.resolve(base)
  const next = path.join(resolvedBase, "openscience")
  const legacy = path.join(resolvedBase, "synsc")
  const nextExists = await fsp.lstat(next).then(() => true, () => false)
  if (!nextExists) {
    const legacyExists = await fsp.lstat(legacy).then(() => true, () => false)
    if (legacyExists) return legacy
  }
  return next
}

async function canonicalPath(value) {
  const resolved = path.resolve(value)
  return fsp.realpath(resolved).then((real) => path.resolve(real), () => resolved)
}

async function resolveDataRoot(env, homedir, configDir, say) {
  const explicit = trimmed(env.OPENSCIENCE_DATA_DIR)
  if (explicit) return canonicalPath(path.resolve(explicit))
  const config = await resolveConfigDir(env, homedir, configDir)
  const link = path.join(config, "data-root")
  const linkStat = await fsp.lstat(link).catch(() => undefined)
  if (linkStat) {
    if (!linkStat.isSymbolicLink()) {
      throw mismatchedDataRoot(say(
        "数据根配置 data-root 不是 OpenScience 管理的目录链接，未做任何改动。请检查数据目录设置后重试。",
        "The data-root configuration is not a directory link managed by OpenScience. No changes were made. Check the data directory setting and try again.",
      ))
    }
    const target = await fsp.realpath(link).catch(() => undefined)
    const targetStat = target ? await fsp.stat(target).catch(() => undefined) : undefined
    if (!target || !targetStat?.isDirectory()) {
      throw mismatchedDataRoot(say(
        "OpenScience 数据根链接指向的位置不可用，未做任何改动。请重新连接数据盘或修正数据根后重试。",
        "The location linked by the OpenScience data root is unavailable. No changes were made. Reconnect the drive or fix the data root and try again.",
      ))
    }
    return canonicalPath(target)
  }
  const stored = await fsp.readFile(path.join(config, "data-location"), "utf8").then((value) => value.trim(), () => "")
  if (stored) return canonicalPath(path.resolve(stored))
  const home = trimmed(env.OPENSCIENCE_TEST_HOME) || homedir
  return canonicalPath(path.join(path.resolve(home), ".openscience"))
}

async function realDirectory(root, segments = []) {
  let current = path.resolve(root)
  let stat = await fsp.lstat(current).catch(() => undefined)
  if (!stat) return { ok: false, missing: true, exists: false, path: current, reason: "base_missing" }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    return { ok: false, missing: false, exists: false, path: current, reason: "base_unsafe" }
  }
  for (const segment of segments) {
    if (!isSafeSegment(segment)) return { ok: false, missing: false, exists: false, path: current, reason: "invalid_segment" }
    current = path.join(current, segment)
    stat = await fsp.lstat(current).catch(() => undefined)
    if (!stat) return { ok: true, missing: true, exists: false, path: current, reason: "missing" }
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      return { ok: false, missing: false, exists: false, path: current, reason: "unsafe_entry" }
    }
  }
  return { ok: true, missing: false, exists: true, path: current, reason: "" }
}

function localOrigin(address, say) {
  const raw = typeof address === "function" ? address() : address
  const url = new URL(String(raw))
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname)) {
    throw new Error(say("后台服务地址不是本机回环地址", "The backend service address is not a local loopback address"))
  }
  return url.origin
}

async function request(origin, method, route, options = {}) {
  const url = new URL(route, origin)
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value))
  }
  const headers = { Accept: "application/json" }
  let payload
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json"
    payload = JSON.stringify(options.body)
  }
  const response = await fetch(url, {
    method,
    headers,
    body: payload,
    redirect: "error",
    signal: options.signal ?? AbortSignal.timeout(options.timeoutMs ?? 20_000),
  })
  const text = await response.text().catch(() => "")
  let data
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }
  if (!response.ok) {
    const message = isObject(data) ? data.message ?? data.error : typeof data === "string" ? data : ""
    throw new Error(`${method} ${url.pathname} HTTP ${response.status}${message ? `: ${String(message).slice(0, 180)}` : ""}`)
  }
  return data
}

async function readJson(file) {
  const stat = await fsp.lstat(file).catch(() => undefined)
  if (!stat || !stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_RECORD_SIZE) return undefined
  try {
    return JSON.parse(await fsp.readFile(file, "utf8"))
  } catch {
    return undefined
  }
}

async function fetchProjects(origin, say) {
  const value = await request(origin, "GET", "/project")
  if (!Array.isArray(value)) throw new Error(say("项目列表响应格式无效", "Invalid project list response"))
  return value.filter((item) => isObject(item) && typeof item.id === "string" && typeof item.worktree === "string")
}

async function usableDirectories(project) {
  const directories = []
  const seen = new Set()
  for (const candidate of [project.worktree, ...(Array.isArray(project.sandboxes) ? project.sandboxes : [])]) {
    if (typeof candidate !== "string" || !candidate) continue
    const key = normalize(candidate)
    if (seen.has(key)) continue
    seen.add(key)
    const stat = await fsp.stat(candidate).catch(() => undefined)
    if (!stat?.isDirectory()) continue
    directories.push(candidate)
  }
  return directories
}

async function keptDirectories(dataRoot, project, directories) {
  const kept = new Map()
  function add(directory) {
    if (path.isAbsolute(directory)) kept.set(normalize(directory), path.resolve(directory))
  }
  for (const directory of directories) add(directory)
  const parent = await realDirectory(dataRoot, ["storage", "project_filesystem"])
  if (parent.ok && parent.exists) {
    const record = await readJson(path.join(parent.path, `${project.id}.json`))
    if (record?.projectID === project.id && Array.isArray(record.grants)) {
      for (const grant of record.grants) {
        if (grant?.scope !== "project" || grant.time?.revoked || grant.time?.consumed) continue
        if (typeof grant.path !== "string" || !path.isAbsolute(grant.path)) continue
        const stat = await fsp.stat(grant.path).catch(() => undefined)
        if (stat?.isDirectory()) add(grant.path)
      }
    }
  }
  for (const bucket of ["workspaces", "workspace-trash"]) {
    const directory = await realDirectory(dataRoot, [bucket, project.id])
    if (directory.ok && directory.exists) add(directory.path)
  }
  return [...kept.values()]
}

async function projectSessions(origin, project, directories, signal, say) {
  const sessions = new Map()
  for (const directory of directories) {
    const list = await request(origin, "GET", "/session", { query: { project: project.id, directory }, signal })
    if (!Array.isArray(list)) throw new Error(say("对话列表响应格式无效", "Invalid conversation list response"))
    for (const session of list) {
      if (!isObject(session) || typeof session.id !== "string") continue
      if (typeof session.projectID === "string" && session.projectID !== project.id) continue
      sessions.set(session.id, session)
    }
  }
  return [...sessions.values()]
}

async function sessionStatuses(origin, project, directories, signal, say) {
  const merged = Object.create(null)
  for (const directory of directories) {
    const value = await request(origin, "GET", "/session/status", {
      query: { project: project.id, directory },
      signal,
    })
    if (!isObject(value)) throw new Error(say("对话状态响应格式无效", "Invalid conversation status response"))
    for (const [id, status] of Object.entries(value)) {
      if (Object.hasOwn(Object.prototype, id) || isActive(merged[id])) continue
      merged[id] = status
    }
  }
  return merged
}

function isActive(status) {
  return isObject(status) && status.type !== "idle"
}

function activeSessions(sessions, statuses) {
  return sessions.filter((session) => isActive(statuses[session.id]))
}

async function findProject(origin, dataRoot, id, say) {
  if (!isSafeSegment(id)) {
    return {
      code: "not_found",
      message: say(
        "项目标识无效，未做任何改动。请刷新首页后重试。",
        "The project ID is invalid. No changes were made. Refresh the home page and try again.",
      ),
    }
  }
  let projects
  try {
    projects = await fetchProjects(origin, say)
  } catch (error) {
    return {
      code: "unknown",
      message: say(
        `无法连接 OpenScience 后台服务（${detail(error)}），未做任何改动。请确认应用仍在运行后重试。`,
        `Could not reach the OpenScience backend (${detail(error)}). No changes were made. Make sure the app is still running and try again.`,
      ),
    }
  }
  const project = projects.find((item) => item.id === id)
  if (!project) {
    return {
      code: "not_found",
      message: say(
        "未找到该项目（可能已被删除，或它不是 OpenScience 托管的项目），未做任何改动。请刷新首页后重试。",
        "The project was not found. It may already be deleted, or it may not be an OpenScience-managed project. No changes were made. Refresh the home page and try again.",
      ),
    }
  }
  const projectDirCheck = await realDirectory(dataRoot, ["storage", "project"])
  if (!projectDirCheck.ok || projectDirCheck.missing) {
    return {
      code: "data_root_mismatch",
      message: say(
        "当前数据目录与 OpenScience 正在使用的数据目录不一致（项目记录目录不存在或不是普通目录），未做任何改动。请重启应用后重试。",
        "The current data directory does not match the one OpenScience is using (the project records folder is missing or not a regular directory). No changes were made. Restart the app and try again.",
      ),
    }
  }
  const storage = path.join(dataRoot, "storage")
  const recordPath = path.join(projectDirCheck.path, `${id}.json`)
  const record = await readJson(recordPath)
  if (
    !isObject(record) ||
    record.id !== id ||
    typeof record.worktree !== "string" ||
    !(await sameExistingPath(record.worktree, project.worktree))
  ) {
    return {
      code: "data_root_mismatch",
      message: say(
        "当前数据目录与 OpenScience 正在使用的数据目录不一致（未找到匹配的项目记录），未做任何改动。请重启应用后重试。",
        "The current data directory does not match the one OpenScience is using (no matching project record was found). No changes were made. Restart the app and try again.",
      ),
    }
  }
  return { project, record, storage, recordPath }
}

async function inspectManaged(dataRoot, id, worktree) {
  const markerDirCheck = await realDirectory(dataRoot, ["storage", "managed_project"])
  const markerPath = path.join(dataRoot, "storage", "managed_project", `${id}.json`)
  if (!markerDirCheck.ok || markerDirCheck.missing || !isSafeSegment(id)) {
    return { markerPath, marker: undefined, markerExists: false, owned: false, valid: false, directory: undefined, exists: false }
  }
  const markerStat = await fsp.lstat(markerPath).catch(() => undefined)
  const markerExists = !!markerStat
  const marker = markerStat?.isFile() && !markerStat.isSymbolicLink() ? await readJson(markerPath) : undefined
  const owned = isObject(marker) && marker.projectID === id && typeof marker.directory === "string"
  if (!owned) return { markerPath, marker, markerExists, owned: false, valid: false, directory: undefined, exists: false }
  const directory = path.resolve(marker.directory)
  const projectsRoot = path.join(dataRoot, "projects")
  const projectsCheck = await realDirectory(dataRoot, ["projects"])
  const direct = relativeSegments(projectsRoot, directory)
  const directOk = !!direct && direct.length === 1 && isSafeSegment(direct[0])
  const matches = await sameExistingPath(directory, worktree)
  const directoryStat = await fsp.lstat(directory).catch(() => undefined)
  const exists = !!directoryStat && directoryStat.isDirectory() && !directoryStat.isSymbolicLink()
  let realOk = owned && directOk && matches && projectsCheck.ok && projectsCheck.exists
  if (exists) {
    if (!realOk) {
      realOk = false
    } else {
      const realRoot = await fsp.realpath(projectsRoot).catch(() => undefined)
      const realDirectoryPath = await fsp.realpath(directory).catch(() => undefined)
      realOk = !!realRoot && !!realDirectoryPath && samePath(path.dirname(realDirectoryPath), realRoot)
    }
  } else if (directoryStat) {
    realOk = false
  }
  const valid = owned && directOk && matches && projectsCheck.ok && projectsCheck.exists && realOk
  return { markerPath, marker, markerExists, owned, valid, directory, exists }
}

async function offlineSessionCount(dataRoot, project, directories, sessions) {
  if (directories.some((directory) => samePath(directory, project.worktree))) return 0
  const ids = new Set(sessions.map((session) => session.id))
  for (const bucket of ["session_filesystem", "session"]) {
    const check = await realDirectory(dataRoot, ["storage", bucket, project.id])
    if (!check.ok || check.missing) continue
    for (const name of await fsp.readdir(check.path)) {
      if (!name.endsWith(".json")) continue
      const stem = name.slice(0, -5)
      if (!isSafeSegment(stem) || ids.has(stem)) continue
      const record = await readJson(path.join(check.path, name))
      if (record?.projectID === project.id && (bucket === "session" ? record.id : record.sessionID) === stem) ids.add(stem)
    }
  }
  return ids.size - sessions.length
}

function hasForeignProjectId(value, projectId) {
  const seen = new Set()
  const walk = (node, depth) => {
    if (!node || typeof node !== "object" || depth > 6) return true
    if (seen.has(node)) return true
    seen.add(node)
    if (Array.isArray(node)) return node.every((item) => walk(item, depth + 1))
    for (const [key, item] of Object.entries(node)) {
      if (key === "projectID" || key === "project_id") {
        if (typeof item !== "string" || item !== projectId) return false
      }
      if (!walk(item, depth + 1)) return false
    }
    return true
  }
  return !walk(value, 0)
}

async function walkBucket(root, storage, baseSegments, bucket, id, validate, ctx, depth = 0) {
  const say = ctx.say
  const entries = await fsp.readdir(root).catch((error) => {
    if (error?.code !== "ENOENT") {
      ctx.warnings.push(say(
        `记录目录读取失败：${baseSegments.join("/")}`,
        `Failed to read record directory: ${baseSegments.join("/")}`,
      ))
    }
    return []
  })
  for (const name of entries) {
    const full = path.join(root, name)
    const stat = await fsp.lstat(full).catch(() => undefined)
    if (!stat) continue
    const segments = [...baseSegments, name]
    if (stat.isSymbolicLink()) {
      ctx.warnings.push(say(
        `已跳过符号链接：${segments.join("/")}`,
        `Skipped symbolic link: ${segments.join("/")}`,
      ))
      continue
    }
    if (stat.isDirectory()) {
      if (!isSafeSegment(name) || depth >= BUCKET_DEPTH) {
        ctx.warnings.push(say(
          `已跳过无法确认归属的目录：${segments.join("/")}`,
          `Skipped directory with unconfirmed ownership: ${segments.join("/")}`,
        ))
        continue
      }
      await walkBucket(full, storage, segments, bucket, id, validate, ctx, depth + 1)
      continue
    }
    if (!stat.isFile()) {
      ctx.warnings.push(say(
        `已跳过特殊文件：${segments.join("/")}`,
        `Skipped special file: ${segments.join("/")}`,
      ))
      continue
    }
    if (!name.endsWith(".json")) continue
    const stem = name.slice(0, -5)
    if (!isSafeSegment(stem)) {
      ctx.warnings.push(say(
        `记录文件名无效，已跳过：${segments.join("/")}`,
        `Invalid record file name; skipped: ${segments.join("/")}`,
      ))
      continue
    }
    if (!insideDir(storage, full)) {
      ctx.warnings.push(say(
        `记录路径越界，已跳过：${segments.join("/")}`,
        `Record path is outside the data directory; skipped: ${segments.join("/")}`,
      ))
      continue
    }
    const label = [...baseSegments, stem].join("/")
    if (stat.size > MAX_RECORD_SIZE) {
      ctx.warnings.push(say(
        `记录大小异常，已跳过：${label}`,
        `Record size is invalid; skipped: ${label}`,
      ))
      continue
    }
    let value
    try {
      value = JSON.parse(await fsp.readFile(full, "utf8"))
    } catch {
      ctx.warnings.push(say(
        `记录无法解析，已跳过：${label}`,
        `Record could not be parsed; skipped: ${label}`,
      ))
      continue
    }
    if (!validate(value, { projectId: id, bucket, segments: baseSegments, stem })) {
      ctx.warnings.push(say(
        `记录归属或结构校验未通过，已跳过：${label}`,
        `Record ownership or structure check failed; skipped: ${label}`,
      ))
      continue
    }
    await fsp.unlink(full).catch((error) => {
      if (error?.code !== "ENOENT") throw error
      return
    })
    ctx.removed.push(label)
  }
}

async function cleanBucket(dataRoot, storage, bucket, id, validate, ctx) {
  if (!isSafeSegment(bucket) || !isSafeSegment(id)) return
  const check = await realDirectory(dataRoot, ["storage", bucket, id])
  if (check.missing) return
  if (!check.ok) {
    ctx.warnings.push(ctx.say(
      `记录目录不是普通目录，已跳过：${bucket}/${id}`,
      `Record directory is not a regular directory; skipped: ${bucket}/${id}`,
    ))
    return
  }
  await walkBucket(check.path, storage, [bucket, id], bucket, id, validate, ctx)
}

async function unlinkStrict(dataRoot, storage, segments, validate, ctx) {
  const say = ctx.say
  if (!segments.every(isSafeSegment)) {
    ctx.warnings.push(say(
      `记录路径段无效，已跳过：${segments.join("/")}`,
      `Invalid record path segment; skipped: ${segments.join("/")}`,
    ))
    return
  }
  const parentCheck = await realDirectory(dataRoot, ["storage", ...segments.slice(0, -1)])
  if (parentCheck.missing) return
  if (!parentCheck.ok) {
    ctx.warnings.push(say(
      `记录目录不是普通目录，已跳过：${segments.join("/")}`,
      `Record directory is not a regular directory; skipped: ${segments.join("/")}`,
    ))
    return
  }
  const file = path.join(storage, ...segments) + ".json"
  if (!insideDir(storage, file)) {
    ctx.warnings.push(say(
      `记录路径越界，已跳过：${segments.join("/")}`,
      `Record path is outside the data directory; skipped: ${segments.join("/")}`,
    ))
    return
  }
  const stat = await fsp.lstat(file).catch(() => undefined)
  if (!stat) return
  const label = segments.join("/")
  if (!stat.isFile() || stat.isSymbolicLink()) {
    ctx.warnings.push(say(
      `记录不是普通文件，已跳过：${label}`,
      `Record is not a regular file; skipped: ${label}`,
    ))
    return
  }
  if (stat.size > MAX_RECORD_SIZE) {
    ctx.warnings.push(say(
      `记录大小异常，已跳过：${label}`,
      `Record size is invalid; skipped: ${label}`,
    ))
    return
  }
  let value
  try {
    value = JSON.parse(await fsp.readFile(file, "utf8"))
  } catch {
    ctx.warnings.push(say(
      `记录无法解析，已跳过：${label}`,
      `Record could not be parsed; skipped: ${label}`,
    ))
    return
  }
  if (!validate(value, { projectId: segments[1], segments: segments.slice(0, -1), stem: segments.at(-1) })) {
    ctx.warnings.push(say(
      `记录归属或结构校验未通过，已跳过：${label}`,
      `Record ownership or structure check failed; skipped: ${label}`,
    ))
    return
  }
  await fsp.unlink(file).catch((error) => {
    if (error?.code !== "ENOENT") throw error
    return
  })
  ctx.removed.push(label)
}

async function cleanAliases(dataRoot, storage, id, ctx) {
  const dirCheck = await realDirectory(dataRoot, ["storage", "project_alias"])
  if (dirCheck.missing) return
  if (!dirCheck.ok) {
    ctx.warnings.push(ctx.say(
      "项目别名记录目录不是普通目录，已跳过。",
      "The project alias records directory is not a regular directory; skipped.",
    ))
    return
  }
  const entries = await fsp.readdir(dirCheck.path).catch(() => [])
  for (const name of entries) {
    if (!name.endsWith(".json")) continue
    const stem = name.slice(0, -5)
    if (!isSafeSegment(stem)) continue
    const file = path.join(dirCheck.path, name)
    const stat = await fsp.lstat(file).catch(() => undefined)
    if (!stat || !stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_RECORD_SIZE) continue
    let value
    try {
      value = JSON.parse(await fsp.readFile(file, "utf8"))
    } catch {
      continue
    }
    if (!isObject(value) || value.projectID !== id || value.id !== stem) continue
    await fsp.unlink(file).catch((error) => {
      if (error?.code !== "ENOENT") throw error
      return
    })
    ctx.removed.push(`project_alias/${stem}`)
  }
}

async function projectRecordPath(storage, id, say) {
  const file = path.join(storage, "project", `${id}.json`)
  if (!insideDir(storage, file)) {
    throw new Error(say("项目记录路径越界", "The project record path is outside the data directory"))
  }
  return file
}

function buildValidators(projectId) {
  const strict = (value, check) => (v, info) => check(v, info) && !hasForeignProjectId(v, projectId)
  const sessionPathId = (info) => (info.segments.length >= 3 ? info.segments[2] : undefined)
  return {
    projectFilesystem: strict(null, (v) => isObject(v) && v.projectID === projectId && Array.isArray(v.grants)),
    driveSource: strict(null, (v) => Array.isArray(v) && v.every((item) => isObject(item))),
    githubFiles: strict(null, (v) => Array.isArray(v) && v.every((item) => isObject(item))),
    projectAccess: strict(null, (v) => isObject(v) && v.projectID === projectId && typeof v.root === "string" && typeof v.mode === "string"),
    projectTrust: strict(null, (v) => isObject(v) && v.projectID === projectId && typeof v.root === "string" && typeof v.state === "string"),
    buckets: {
      project_access: (v) => isObject(v) && v.projectID === projectId && typeof v.root === "string" && typeof v.mode === "string" && !hasForeignProjectId(v, projectId),
      project_trust: (v) => isObject(v) && v.projectID === projectId && typeof v.root === "string" && typeof v.state === "string" && !hasForeignProjectId(v, projectId),
      session_workspace: (v, info) =>
        isObject(v) && v.projectID === projectId && v.sessionID === info.stem && typeof v.workspaceID === "string" && !hasForeignProjectId(v, projectId),
      session_workspace_trash: (v, info) =>
        isObject(v) &&
        v.projectID === projectId &&
        v.sessionID === sessionPathId(info) &&
        v.workspaceID === info.stem &&
        !hasForeignProjectId(v, projectId),
      session_filesystem: (v, info) =>
        isObject(v) &&
        v.projectID === projectId &&
        v.sessionID === info.stem &&
        Array.isArray(v.grants) &&
        !hasForeignProjectId(v, projectId),
      session_delete: (v, info) =>
        isObject(v) &&
        isObject(v.info) &&
        v.info.projectID === projectId &&
        v.info.id === info.stem &&
        !hasForeignProjectId(v, projectId),
      kernel_registry: (v, info) =>
        isObject(v) &&
        isObject(v.identity) &&
        v.identity.projectID === projectId &&
        v.identity.sessionID === sessionPathId(info) &&
        typeof v.identity.language === "string" &&
        !hasForeignProjectId(v, projectId),
      runtime_event: (v, info) =>
        isObject(v) &&
        Number.isInteger(v.nextSequence) &&
        v.nextSequence >= 1 &&
        Array.isArray(v.events) &&
        v.events.every(
          (event) =>
            isObject(event) &&
            Number.isInteger(event.sequence) &&
            event.sessionID === info.stem &&
            typeof event.runID === "string" &&
            typeof event.type === "string" &&
            isObject(event.properties),
        ) &&
        !hasForeignProjectId(v, projectId),
      github_publication: (v, info) =>
        isObject(v) &&
        Array.isArray(v.receipts) &&
        (v.awaiting === undefined || Array.isArray(v.awaiting)) &&
        (v.sessionID === undefined || v.sessionID === info.stem) &&
        !hasForeignProjectId(v, projectId),
      browser_reference: (v, info) =>
        isObject(v) &&
        Number.isInteger(v.revision) &&
        v.revision >= 0 &&
        Array.isArray(v.evidence) &&
        (v.sessionID === undefined || v.sessionID === info.stem) &&
        !hasForeignProjectId(v, projectId),
      report_review: (v, info) =>
        isObject(v) &&
        typeof v.messageID === "string" &&
        Array.isArray(v.gaps) &&
        (v.sessionID === undefined || v.sessionID === info.stem) &&
        !hasForeignProjectId(v, projectId),
      foreign_import: (v, info) =>
        isObject(v) &&
        typeof v.source === "string" &&
        typeof v.sourceID === "string" &&
        (v.sessionID === undefined || v.sessionID === info.stem) &&
        !hasForeignProjectId(v, projectId),
      foreign_compaction: (v, info) =>
        isObject(v) &&
        "item" in v &&
        typeof v.summaryText === "string" &&
        Array.isArray(v.keptUserMessages) &&
        (v.sessionID === undefined || v.sessionID === sessionPathId(info)) &&
        !hasForeignProjectId(v, projectId),
      foreign_import_count: (v) =>
        isObject(v) && typeof v.count === "number" && Number.isFinite(v.count) && !hasForeignProjectId(v, projectId),
      publication_review: (v) =>
        isObject(v) && v.projectID === projectId && typeof v.id === "string" && !hasForeignProjectId(v, projectId),
      runtime_run: (v) =>
        isObject(v) &&
        isObject(v.run) &&
        isObject(v.input) &&
        isObject(v.owner) &&
        typeof v.fingerprint === "string" &&
        typeof v.agent === "string" &&
        typeof v.run.runID === "string" &&
        typeof v.run.sessionID === "string" &&
        typeof v.input.sessionID === "string" &&
        v.run.sessionID === v.input.sessionID &&
        !hasForeignProjectId(v, projectId),
      runtime_decision: (v) =>
        isObject(v) &&
        isObject(v.input) &&
        isObject(v.result) &&
        typeof v.input.sessionID === "string" &&
        typeof v.input.requestID === "string" &&
        typeof v.result.requestID === "string" &&
        typeof v.result.sessionID === "string" &&
        v.result.sessionID === v.input.sessionID &&
        ["resolved", "indeterminate"].includes(v.result.status) &&
        typeof v.result.decidedAt === "number" &&
        !hasForeignProjectId(v, projectId),
      execution_sequence: (v, info) =>
        isObject(v) &&
        Number.isInteger(v.next) &&
        v.next >= 0 &&
        (v.sessionID === undefined || v.sessionID === info.stem) &&
        !hasForeignProjectId(v, projectId),
      notebook_event: (v, info) =>
        isObject(v) &&
        typeof v.sequence === "number" &&
        typeof v.at === "number" &&
        (v.sessionID === undefined || v.sessionID === sessionPathId(info)) &&
        !hasForeignProjectId(v, projectId),
      artifact_annotation: (v) => isObject(v) && v.projectID === projectId && !hasForeignProjectId(v, projectId),
    },
  }
}

export function projectDelete(options = {}) {
  const {
    address,
    ipcMain,
    workspaceSender,
    log = () => {},
    env = process.env,
    homedir = os.homedir(),
    profile,
    configDir,
    settings,
    isZh,
    enabled = true,
    abortTimeoutMs = 10_000,
    abortPollMs = 250,
  } = options

  if (typeof address !== "function") throw new TypeError("projectDelete 需要 address 回调")
  if (!ipcMain || typeof ipcMain.handle !== "function") throw new TypeError("projectDelete 需要 ipcMain")
  if (typeof workspaceSender !== "function") throw new TypeError("projectDelete 需要 workspaceSender")
  if (typeof log !== "function") throw new TypeError("projectDelete 需要 log")

  const state = { active: false }
  const chinese = languageReader({ isZh, settings, profile, env })
  const locale = () => (chinese() ? "zh" : "en")
  const say = (zh, en) => (chinese() ? zh : en)

  function failure(code, message, stage) {
    const result = { ok: false, language: locale(), code, message }
    return stage ? { ...result, stage } : result
  }

  function checkEnabled() {
    if (enabled !== false) return undefined
    return failure("disabled", say("项目删除功能已关闭。", "Project deletion is turned off."), "validate")
  }

  async function list() {
    const off = checkEnabled()
    if (off) return { ok: false, language: off.language, code: off.code, message: off.message }
    try {
      const origin = localOrigin(address, say)
      const projects = await fetchProjects(origin, say)
      return { ok: true, language: locale(), projects: projects.map((project) => summaryProject(project, say)) }
    } catch (error) {
      log(`项目删除：列出项目失败（${detail(error)}）`)
      return {
        ok: false,
        language: locale(),
        code: "unknown",
        message: say(
          `无法读取项目列表（${detail(error)}）。请确认 OpenScience 后台服务正在运行后重试。`,
          `Could not read the project list (${detail(error)}). Make sure the OpenScience backend is running and try again.`,
        ),
      }
    }
  }

  async function preview(projectID) {
    const off = checkEnabled()
    if (off) return { ok: false, language: off.language, code: off.code, message: off.message }
    try {
      const origin = localOrigin(address, say)
      const dataRoot = await resolveDataRoot(env, homedir, configDir, say)
      const found = await findProject(origin, dataRoot, projectID, say)
      if (!found.project) return failure(found.code, found.message)
      const { project, record } = found
      const managed = await inspectManaged(dataRoot, project.id, record.worktree)
      const directories = await usableDirectories(project)
      const sessions = await projectSessions(origin, project, directories, undefined, say)
      const statuses = await sessionStatuses(origin, project, directories, undefined, say)
      const running = activeSessions(sessions, statuses)
      const total = sessions.length + await offlineSessionCount(dataRoot, project, directories, sessions)
      return {
        ok: true,
        language: locale(),
        project: summaryProject(project, say),
        sessions: total,
        running: running.length,
        managed: managed.valid && managed.exists,
        kept: await keptDirectories(dataRoot, project, directories),
      }
    } catch (error) {
      if (error?.code === "data_root_mismatch") return failure("data_root_mismatch", error.message)
      log(`项目删除：预览失败（${detail(error)}）`)
      return {
        ok: false,
        language: locale(),
        code: "unknown",
        message: say(
          `读取项目信息失败（${detail(error)}），未做任何改动。请稍后重试。`,
          `Could not read the project information (${detail(error)}). No changes were made. Try again later.`,
        ),
      }
    }
  }

  async function remove(projectID) {
    const off = checkEnabled()
    if (off) return off
    if (state.active) {
      return failure(
        "busy",
        say(
          "已有项目删除任务正在进行，请等待当前任务完成后再试。",
          "Another project deletion is already in progress. Wait for it to finish and try again.",
        ),
        "validate",
      )
    }
    state.active = true
    let stage = "validate"
    try {
      const origin = localOrigin(address, say)
      const dataRoot = await resolveDataRoot(env, homedir, configDir, say)
      const rootStat = await fsp.lstat(dataRoot).catch(() => undefined)
      if (!rootStat?.isDirectory() || rootStat.isSymbolicLink()) {
        return failure(
          "data_root_mismatch",
          say(
            "当前数据目录不存在或不是普通目录，未做任何改动。请确认数据目录位置后重试。",
            "The current data directory is missing or is not a regular directory. No changes were made. Check the data directory location and try again.",
          ),
          stage,
        )
      }
      const found = await findProject(origin, dataRoot, projectID, say)
      if (!found.project) return failure(found.code === "not_found" ? "not_found" : found.code, found.message, stage)
      const { project, record, storage, recordPath } = found
      const name = displayName(project, say)
      log(`项目删除：开始处理 ${project.id}（${name}）`)

      const managed = await inspectManaged(dataRoot, project.id, record.worktree)
      const directories = await usableDirectories(project)
      const sessions = await projectSessions(origin, project, directories, undefined, say)
      const offline = await offlineSessionCount(dataRoot, project, directories, sessions)

      const archivedAlready = project.time?.archived !== undefined && project.time?.archived !== null && project.time?.archived !== false
      if (!archivedAlready) {
        stage = "archive"
        const worktreeUsable = !!(await fsp.stat(project.worktree).catch(() => undefined))?.isDirectory()
        await request(origin, "PATCH", `/project/${encodeURIComponent(project.id)}`, {
          ...(worktreeUsable ? { query: { project: project.id, directory: project.worktree } } : {}),
          body: { archived: true },
        })
      }

      if (offline > 0) {
        const total = sessions.length + offline
        const warning = say(
          `项目“${name}”已归档。共 ${total} 个对话，其中 ${offline} 个因项目文件夹不可用，无法确认停止或删除。对话和项目记录均已保留，未移动文件夹。请重新连接或恢复原项目文件夹后重试删除。`,
          `Project “${name}” was archived. ${offline} of its ${total} conversations could not be confirmed as stopped or deleted because the project folder is unavailable. The conversations and project records were kept, and no folder was moved. Reconnect or restore the original project folder, then try deleting again.`,
        )
        return { ...failure("session_delete_failed", warning, "sessions"), sessions: total, warnings: [warning] }
      }

      stage = "abort"
      const deadline = Date.now() + Math.max(0, abortTimeoutMs)
      const signal = abortTimeoutMs > 0 ? AbortSignal.timeout(abortTimeoutMs) : undefined
      const aborted = new Set()
      const known = new Map(sessions.map((session) => [session.id, session]))
      let lastAbortError
      async function abortActive(statusMap) {
        const activeIds = []
        for (const [sessionId, status] of Object.entries(statusMap)) {
          if (isActive(status)) activeIds.push(sessionId)
        }
        for (const sessionId of activeIds) {
          if (signal?.aborted) break
          if (aborted.has(sessionId)) continue
          if (!known.has(sessionId)) {
            try {
              const fresh = await projectSessions(origin, project, directories, signal, say)
              for (const session of fresh) known.set(session.id, session)
            } catch (error) {
              lastAbortError = detail(error)
            }
          }
          const session = known.get(sessionId)
          if (!session) continue
          try {
            const stopped = await request(origin, "POST", `/session/${encodeURIComponent(sessionId)}/abort`, {
              query: { project: project.id, directory: session.directory || project.worktree },
              signal,
            })
            if (stopped === true) aborted.add(sessionId)
          } catch (error) {
            lastAbortError = `${sessionId}: ${detail(error)}`
          }
        }
        return activeIds
      }
      if (directories.length > 0) {
        let statuses
        try {
          statuses = await sessionStatuses(origin, project, directories, signal, say)
        } catch (error) {
          return failure(
            "abort_failed",
            say(
              `项目“${name}”已归档，但无法读取对话运行状态（${detail(error)}），未删除项目记录，也未改动任何文件夹；请稍后重试删除。`,
              `Project “${name}” was archived, but the running status of its conversations could not be read (${detail(error)}). No project records were deleted and no folders were changed. Try deleting again later.`,
            ),
            "abort",
          )
        }
        let active = await abortActive(statuses)
        if (active.length > 0) {
          let attempt = 0
          while (active.length > 0) {
            if (attempt > 0 && Date.now() >= deadline) break
            if (attempt > 0) {
              const wait = Math.min(Math.max(20, abortPollMs), deadline - Date.now())
              await new Promise((resolve) => setTimeout(resolve, wait))
              if (Date.now() >= deadline) break
            }
            attempt += 1
            try {
              statuses = await sessionStatuses(origin, project, directories, signal, say)
              lastAbortError = undefined
            } catch (error) {
              lastAbortError = detail(error)
              continue
            }
            active = await abortActive(statuses)
          }
          if (active.length > 0) {
            log(`项目删除：仍有 ${active.length} 个对话未停止（${project.id}）`)
            const extra = lastAbortError ? say(`（${lastAbortError}）`, ` (${lastAbortError})`) : ""
            return failure(
              "abort_failed",
              say(
                `项目“${name}”已归档，但仍有 ${active.length} 个对话在运行，未能确认停止${extra}。未删除任何项目记录，也未改动任何文件夹；请稍后重试删除，或先在界面中停止这些对话。`,
                `Project “${name}” was archived, but ${active.length} conversations are still running and could not be confirmed stopped${extra}. No project records were deleted and no folders were changed. Try deleting again later, or stop these conversations in the app first.`,
              ),
              "abort",
            )
          }
        }
      }

      stage = "sessions"
      try {
        const roots = sessions.filter((session) => !session.parentID)
        for (const session of roots) {
          await request(origin, "DELETE", `/session/${encodeURIComponent(session.id)}`, {
            query: { project: project.id, directory: session.directory || project.worktree },
          })
        }
        if (directories.length > 0) {
          const remaining = await projectSessions(origin, project, directories, undefined, say)
          const byId = new Map(remaining.map((session) => [session.id, session]))
          for (const session of remaining) {
            known.set(session.id, session)
            const parent = byId.get(session.parentID)
            if (parent && samePath(parent.directory || project.worktree, session.directory || project.worktree)) continue
            await request(origin, "DELETE", `/session/${encodeURIComponent(session.id)}`, {
              query: { project: project.id, directory: session.directory || project.worktree },
            })
          }
          if (remaining.length && (await projectSessions(origin, project, directories, undefined, say)).length) {
            throw new Error(say("后台仍有未删除的对话", "The backend still has conversations that were not deleted"))
          }
        }
      } catch (error) {
        log(`项目删除：删除对话失败（${detail(error)}）`)
        return failure(
          "session_delete_failed",
          say(
            `项目“${name}”已归档并已尝试停止运行中的任务，但删除对话时失败（${detail(error)}）。项目记录仍保留在“已归档”中，可稍后重试删除。`,
            `Project “${name}” was archived and running tasks were asked to stop, but deleting its conversations failed (${detail(error)}). The project record remains in Archived, and you can try deleting again later.`,
          ),
          "sessions",
        )
      }

      stage = "records"
      const warnings = []
      const removed = []
      const ctx = { warnings, removed, say }
      if (managed.markerExists && !managed.valid) {
        warnings.push(say(
          "托管项目标记未通过校验，已保留该标记。",
          "The managed project marker failed validation and was kept.",
        ))
      }
      const kept = await keptDirectories(dataRoot, project, await usableDirectories(project))

      try {
        const validators = buildValidators(project.id)
        await unlinkStrict(dataRoot, storage, ["project_filesystem", project.id], (value) => validators.projectFilesystem(value, {}), ctx)
        await unlinkStrict(dataRoot, storage, ["drive_source", project.id], (value) => validators.driveSource(value, {}), ctx)
        await unlinkStrict(dataRoot, storage, ["github_files", project.id], (value) => validators.githubFiles(value, {}), ctx)
        for (const [bucket, validator] of Object.entries(validators.buckets)) {
          await cleanBucket(dataRoot, storage, bucket, project.id, validator, ctx)
        }
        await cleanAliases(dataRoot, storage, project.id, ctx)
      } catch (error) {
        log(`项目删除：清理附属记录失败（${detail(error)}）`)
        return failure(
          "records_failed",
          say(
            `项目“${name}”已归档，对话已删除，但清理附属记录时失败（${detail(error)}）。项目主记录仍保留在“已归档”中，可稍后重试删除。`,
            `Project “${name}” was archived and its conversations were deleted, but cleaning up related records failed (${detail(error)}). The main project record remains in Archived, and you can try deleting again later.`,
          ),
          "records",
        )
      }

      try {
        const currentRecord = await readJson(recordPath)
        const recordStat = await fsp.lstat(recordPath).catch((error) => {
          if (error?.code !== "ENOENT") throw error
        })
        if (!recordStat) {
          warnings.push(say(
            "项目主记录已不存在，已跳过删除。",
            "The main project record no longer exists; deletion was skipped.",
          ))
        } else if (
          !recordStat.isFile() ||
          recordStat.isSymbolicLink() ||
          !isObject(currentRecord) ||
          currentRecord.id !== project.id ||
          !(await sameExistingPath(currentRecord.worktree, project.worktree))
        ) {
          return failure(
            "records_failed",
            say(
              `项目“${name}”已归档，但项目主记录在删除前发生变化或无法校验，未删除主记录。请刷新页面后重试。`,
              `Project “${name}” was archived, but its main record changed or could not be verified before deletion. The main record was not deleted. Refresh the page and try again.`,
            ),
            "records",
          )
        } else {
          const projectParent = await realDirectory(dataRoot, ["storage", "project"])
          if (!projectParent.ok || projectParent.missing) {
            throw new Error(say(
              "项目记录目录不是普通目录或不存在",
              "The project records directory is not a regular directory or does not exist",
            ))
          }
          const expected = await projectRecordPath(storage, project.id, say)
          if (!samePath(expected, recordPath)) {
            throw new Error(say("项目记录路径不一致", "The project record path does not match"))
          }
          await fsp.unlink(recordPath)
          removed.push(`project/${project.id}`)
        }
      } catch (error) {
        log(`项目删除：删除项目主记录失败（${detail(error)}）`)
        return failure(
          "records_failed",
          say(
            `项目“${name}”已归档，对话已删除，附属记录已处理，但删除项目主记录时失败（${detail(error)}）。请稍后重试删除。`,
            `Project “${name}” was archived, its conversations were deleted, and related records were processed, but deleting the main project record failed (${detail(error)}). Try deleting again later.`,
          ),
          "records",
        )
      }

      try {
        if (managed.markerExists && managed.valid) {
          const markerParent = await realDirectory(dataRoot, ["storage", "managed_project"])
          if (!markerParent.ok || markerParent.missing) {
            throw new Error(say(
              "托管项目标记目录不是普通目录或不存在",
              "The managed project marker directory is not a regular directory or does not exist",
            ))
          }
          const markerStat = await fsp.lstat(managed.markerPath)
          if (markerStat?.isFile() && !markerStat.isSymbolicLink()) {
            const markerValue = await readJson(managed.markerPath)
            if (isObject(markerValue) && markerValue.projectID === project.id && samePath(markerValue.directory, managed.directory)) {
              await fsp.unlink(managed.markerPath).catch((error) => {
                if (error?.code !== "ENOENT") throw error
              })
              removed.push(`managed_project/${project.id}`)
            } else {
              warnings.push(say(
                "托管项目标记内容已变化，已跳过删除。",
                "The managed project marker content changed; deletion was skipped.",
              ))
            }
          } else {
            warnings.push(say(
              "托管项目标记不是普通文件，已跳过删除。",
              "The managed project marker is not a regular file; deletion was skipped.",
            ))
          }
        }
      } catch (error) {
        const warning = say(
          `项目“${name}”及主记录已删除，但未能清理托管项目标记 ${managed.markerPath}（${detail(error)}）。`,
          `Project “${name}” and its main record were deleted, but the managed project marker ${managed.markerPath} could not be cleaned up (${detail(error)}).`,
        )
        log(warning)
        warnings.push(warning)
      }

      log(say(
        `项目删除：完成 ${project.id}（保留文件夹 ${kept.length} 个，清理记录 ${removed.length} 条，警告 ${warnings.length} 条）`,
        `Project deletion finished for ${project.id} (${kept.length} folders kept, ${removed.length} records cleaned, ${warnings.length} warnings)`,
      ))
      return {
        ok: true,
        language: locale(),
        trashed: [],
        kept,
        sessions: known.size,
        records: removed.length,
        warnings,
      }
    } catch (error) {
      if (error?.code === "data_root_mismatch") {
        return failure(
          "data_root_mismatch",
          error.message || say("数据根不匹配，未做任何改动。", "The data root does not match. No changes were made."),
          stage,
        )
      }
      log(`项目删除：异常（${detail(error)}）`)
      return failure(
        "unknown",
        say(
          `删除项目时发生错误（${detail(error)}）。请刷新页面查看项目当前状态后重试。`,
          `An error occurred while deleting the project (${detail(error)}). Refresh the page to check the project status, then try again.`,
        ),
        stage,
      )
    } finally {
      state.active = false
    }
  }

  function guard(handler, kind) {
    return async (event, arg) => {
      let allowed = false
      try {
        allowed = !!workspaceSender(event)
      } catch {
        allowed = false
      }
      if (!allowed) {
        const message = say(
          "无权执行项目删除操作，请回到 OpenScience 主窗口后重试。",
          "You do not have permission to delete projects. Return to the main OpenScience window and try again.",
        )
        return kind === "remove"
          ? failure("forbidden", message, "validate")
          : failure("forbidden", message)
      }
      try {
        if (kind === "list") return await list()
        if (kind === "preview") return await preview(arg)
        return await remove(arg)
      } catch (error) {
        log(`项目删除：IPC 处理失败（${detail(error)}）`)
        return kind === "remove"
          ? failure(
            "unknown",
            say(
              `删除项目时发生未知错误（${detail(error)}），请刷新页面后重试。`,
              `An unexpected error occurred while deleting the project (${detail(error)}). Refresh the page and try again.`,
            ),
            "unknown",
          )
          : failure(
            "unknown",
            say(
              `读取项目信息失败（${detail(error)}），请稍后重试。`,
              `Could not read the project information (${detail(error)}). Try again later.`,
            ),
          )
      }
    }
  }

  const handlers = {
    "os-zh:project-delete:list": guard(list, "list"),
    "os-zh:project-delete:preview": guard(preview, "preview"),
    "os-zh:project-delete:remove": guard(remove, "remove"),
  }
  for (const channel of CHANNELS) ipcMain.handle(channel, handlers[channel])

  return {
    list,
    preview,
    remove,
    language: locale,
    dispose() {
      if (typeof ipcMain.removeHandler !== "function") return
      for (const channel of CHANNELS) {
        try {
          ipcMain.removeHandler(channel)
        } catch {
          // Already removed.
        }
      }
    },
  }
}
