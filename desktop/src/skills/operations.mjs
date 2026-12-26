import { lstat, mkdir, readFile, realpath, rm, stat } from "node:fs/promises"
import path from "node:path"
import { createClient, resolveOrigin, SkillServiceError } from "./client.mjs"
import {
  MAX_SKILL_CONTENT_BYTES,
  NAME_PATTERN,
  applyImportedSkill,
  inspectImportFolder,
  inspectSkillDocument,
  isInside,
  lstatSafe,
  markTemplateSuppressed,
  publicImportPreview,
  readContainedSkillFile,
  restorePublicTemplate,
  reviewSkillContent,
  seedPublicTemplates,
  userTemplateFileExists,
  validateSkillDocument,
} from "./files.mjs"
import { PUBLIC_TEMPLATES, findPublicTemplate } from "./templates.mjs"

const MENTION_LIMIT = 200 * 1024
const VALID_ORIGINS = new Set(["default", "installed", "user", "project"])
const GITHUB_OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/
const GITHUB_REPO = /^[A-Za-z0-9._-]{1,100}$/
const GITHUB_REF = /^[A-Za-z0-9._-]{1,100}$/
const GITHUB_PATH = /^[A-Za-z0-9._/-]{1,300}$/

function fail(code, message = "", extra = {}) {
  return { ok: false, code, ...(message ? { message } : {}), ...extra }
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error ?? "")
}

function serviceDetail(error) {
  if (error instanceof SkillServiceError) return error.detail || error.message
  return messageOf(error)
}

function serviceFailure(error, fallback = "service_error") {
  if (error instanceof SkillServiceError) {
    const code = error.code
    if (["unavailable", "timeout", "unauthorized", "forbidden", "not_found"].includes(code)) {
      return fail(code, "", error.detail ? { detail: error.detail } : {})
    }
    return fail(code === "request_failed" || code === "bad_response" ? fallback : code, "", {
      ...(error.status ? { status: error.status } : {}),
      ...(error.detail ? { detail: error.detail } : {}),
    })
  }
  return fail("unexpected", "", error ? { detail: messageOf(error).slice(0, 300) } : {})
}

function storageError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function unavailableDataDirectory(file) {
  return storageError(
    "data_directory_unavailable",
    `OpenScience 数据目录不可用（${file}）。请重新连接数据盘或恢复该目录；未写入其他位置。 / The OpenScience data directory is unavailable (${file}). Reconnect the drive or restore the folder; nothing was written elsewhere.`,
  )
}

export async function resolvePaths(ctx = {}) {
  const profile =
    typeof ctx.profile === "string" && ctx.profile.trim() ? path.resolve(ctx.profile.trim()) : ""
  const configDir =
    typeof ctx.configDir === "string" && ctx.configDir.trim()
      ? path.resolve(ctx.configDir.trim())
      : profile
        ? path.join(profile, "config")
        : ""
  const stateDir =
    typeof ctx.stateDir === "string" && ctx.stateDir.trim()
      ? path.resolve(ctx.stateDir.trim())
      : profile
        ? path.join(profile, "state")
        : ""
  const explicitRaw =
    typeof process.env.OPENSCIENCE_DATA_DIR === "string" ? process.env.OPENSCIENCE_DATA_DIR.trim() : ""
  let dataDir = ""
  let dataSource = ""
  if (explicitRaw) {
    dataDir = path.resolve(explicitRaw)
    dataSource = "env"
  } else if (configDir) {
    const link = path.join(configDir, "data-root")
    let linkStat = null
    try {
      linkStat = await lstat(link)
    } catch (error) {
      if (error?.code !== "ENOENT" && error?.code !== "ENOTDIR") throw unavailableDataDirectory(link)
    }
    if (linkStat) {
      if (!linkStat.isSymbolicLink()) throw unavailableDataDirectory(link)
      let target = ""
      try {
        target = await realpath(link)
      } catch {
        throw unavailableDataDirectory(link)
      }
      const targetStat = await stat(target).catch(() => null)
      if (!targetStat?.isDirectory()) throw unavailableDataDirectory(link)
      dataDir = path.resolve(target)
      dataSource = "data-root"
    } else {
      const pointer = path.join(configDir, "data-location")
      let pointed = ""
      try {
        pointed = (await readFile(pointer, "utf8")).trim()
      } catch (error) {
        if (error?.code !== "ENOENT" && error?.code !== "ENOTDIR") throw unavailableDataDirectory(pointer)
      }
      if (pointed) {
        const candidate = path.resolve(pointed)
        const targetStat = await stat(candidate).catch(() => null)
        if (!targetStat?.isDirectory()) throw unavailableDataDirectory(pointer)
        dataDir = path.resolve(await realpath(candidate))
        dataSource = "data-location"
      } else if (profile) {
        dataDir = path.join(profile, "data")
        dataSource = "profile-default"
      }
    }
  } else if (profile) {
    dataDir = path.join(profile, "data")
    dataSource = "profile-default"
  }
  return {
    profile,
    configDir,
    stateDir,
    dataDir,
    dataSource,
    userRoot: dataDir ? path.join(dataDir, "user-skills") : "",
    installedRoot: dataDir ? path.join(dataDir, "installed-skills") : "",
  }
}

async function requirePaths(ctx) {
  const paths = await resolvePaths(ctx)
  if (!paths.profile || !paths.stateDir || !paths.dataDir) return null
  return paths
}

async function makeClient(ctx, paths) {
  const origin = await resolveOrigin({ address: ctx?.address, profile: paths.profile })
  return createClient(origin)
}

function projectDirectory(ctx) {
  try {
    const value = typeof ctx?.project === "function" ? ctx.project() : ""
    if (typeof value === "string" && value.trim() && path.isAbsolute(value.trim())) return path.resolve(value.trim())
  } catch {}
  return ""
}

function originOf(entry) {
  return VALID_ORIGINS.has(entry?.origin) ? entry.origin : "default"
}

function normalizeSkill(entry) {
  const name = entry.name
  const tpl = findPublicTemplate(name)
  const origin = originOf(entry)
  const enabled = entry.enabled !== false
  let lockReason = ""
  if (!enabled && entry.disabled_by === "project") lockReason = "project"
  else if (entry.catalog_status === "blocked") lockReason = "blocked"
  else if (entry.permission_action === "deny") lockReason = "permission"
  const tags = Array.isArray(entry.tags)
    ? entry.tags.filter((tag) => typeof tag === "string" && tag.trim()).map((tag) => tag.trim()).slice(0, 24)
    : []
  return {
    name,
    description: typeof entry.description === "string" ? entry.description : "",
    summary: typeof entry.summary === "string" ? entry.summary : "",
    category: typeof entry.category === "string" ? entry.category : "",
    tags,
    origin,
    enabled,
    internal: entry.entry === false,
    disabledBy: typeof entry.disabled_by === "string" ? entry.disabled_by : "",
    permissionAction: typeof entry.permission_action === "string" ? entry.permission_action : "allow",
    catalogStatus: typeof entry.catalog_status === "string" ? entry.catalog_status : "",
    recommended: entry.recommended === true,
    lockReason,
    canToggle: enabled || !lockReason,
    editable: origin === "user",
    removable: origin === "user" || origin === "installed",
    template: tpl
      ? {
          label: tpl.label,
          summary: tpl.summary,
          aliases: tpl.aliases,
          order: tpl.order,
        }
      : null,
  }
}

function cleanCatalog(catalog) {
  return (Array.isArray(catalog) ? catalog : []).filter(
    (entry) => entry && typeof entry.name === "string" && NAME_PATTERN.test(entry.name),
  )
}

async function templateSummaries(paths, rawCatalog) {
  const byName = new Map(cleanCatalog(rawCatalog).map((entry) => [entry.name, entry]))
  const templates = await Promise.all(
    PUBLIC_TEMPLATES.map(async (tpl) => {
      const present = paths.userRoot ? await userTemplateFileExists(paths.userRoot, tpl.name) : false
      const winner = byName.get(tpl.name)
      const userEntry = winner && originOf(winner) === "user" ? normalizeSkill(winner) : null
      return {
        name: tpl.name,
        label: tpl.label,
        summary: tpl.summary,
        aliases: tpl.aliases,
        order: tpl.order,
        present,
        enabled: present && userEntry ? userEntry.enabled === true : false,
        lockReason: present && userEntry ? userEntry.lockReason : "",
      }
    }),
  )
  return templates.toSorted((left, right) => left.order - right.order)
}

export async function prepare(context = {}) {
  const rawProfile = context?.profile
  if (typeof rawProfile !== "string" || !rawProfile.trim()) {
    throw new Error("skills.prepare requires an isolated profile directory")
  }
  const profile = path.resolve(rawProfile.trim())
  const configDir =
    typeof context.configDir === "string" && context.configDir.trim()
      ? path.resolve(context.configDir.trim())
      : path.join(profile, "config")
  const stateDir =
    typeof context.stateDir === "string" && context.stateDir.trim()
      ? path.resolve(context.stateDir.trim())
      : path.join(profile, "state")
  if (!process.env.OSE_PROFILE || !path.isAbsolute(process.env.OSE_PROFILE)) process.env.OSE_PROFILE = profile
  if (!process.env.OPENSCIENCE_CONFIG_DIR || !path.isAbsolute(process.env.OPENSCIENCE_CONFIG_DIR)) {
    process.env.OPENSCIENCE_CONFIG_DIR = configDir
  }
  process.env.OPENSCIENCE_DISABLE_CLAUDE_CODE_SKILLS = "1"
  const initial = await resolvePaths({ profile, configDir, stateDir })
  if (!initial.dataDir) throw new Error("skills.prepare could not resolve the data directory")
  await mkdir(initial.dataDir, { recursive: true })
  const dataDir = await realpath(initial.dataDir)
  const paths = {
    ...initial,
    dataDir,
    userRoot: path.join(dataDir, "user-skills"),
    installedRoot: path.join(dataDir, "installed-skills"),
  }
  await Promise.all([
    mkdir(paths.userRoot, { recursive: true }),
    mkdir(paths.installedRoot, { recursive: true }),
    mkdir(paths.stateDir, { recursive: true }),
  ])
  await seedPublicTemplates(paths)
  return { ok: true, dataDir: paths.dataDir, userRoot: paths.userRoot, installedRoot: paths.installedRoot }
}

async function listSkills(ctx, input) {
  const paths = await requirePaths(ctx)
  if (!paths) return fail("config")
  let client
  let catalog
  try {
    client = await makeClient(ctx, paths)
    catalog = await client.catalog(projectDirectory(ctx) || undefined)
  } catch (error) {
    return serviceFailure(error)
  }
  const entries = cleanCatalog(catalog).map(normalizeSkill)
  const includeInternal = input?.includeInternal === true
  const templates = await templateSummaries(paths, catalog)
  return {
    ok: true,
    skills: entries.filter((entry) => includeInternal || !entry.internal),
    templates,
  }
}

function sameNameSet(left, right) {
  const normalize = (list) => [...new Set(list.filter((name) => typeof name === "string"))].toSorted()
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right))
}

async function toggleSkill(ctx, input) {
  if (!input || typeof input.name !== "string" || !NAME_PATTERN.test(input.name)) return fail("invalid_name")
  if (typeof input.enabled !== "boolean") return fail("invalid")
  const name = input.name
  const enabled = input.enabled
  const paths = await requirePaths(ctx)
  if (!paths) return fail("config")
  try {
    const client = await makeClient(ctx, paths)
    const directory = projectDirectory(ctx) || undefined
    const [catalog, config] = await Promise.all([client.catalog(directory), client.globalConfig()])
    const entry = cleanCatalog(catalog).find((item) => item.name === name)
    if (!entry) return fail("not_found")
    const currentlyEnabled = entry.enabled !== false
    if (enabled && !currentlyEnabled) {
      if (entry.disabled_by === "project") return fail("locked", "", { reason: "project" })
      if (entry.catalog_status === "blocked") return fail("locked", "", { reason: "blocked" })
      if (entry.permission_action === "deny") return fail("locked", "", { reason: "permission" })
    }
    const current = Array.isArray(config.skills?.disabled)
      ? config.skills.disabled.filter((item) => typeof item === "string")
      : []
    let next
    if (enabled) next = current.filter((item) => item !== name)
    else next = current.includes(name) ? current.slice() : [...current, name]
    const saved = await client.patchGlobalConfig({ skills: { disabled: next } })
    const savedDisabled = Array.isArray(saved.skills?.disabled)
      ? saved.skills.disabled.filter((item) => typeof item === "string")
      : []
    if (!sameNameSet(savedDisabled, next)) return fail("verify_failed", "", { disabled: savedDisabled })
    return { ok: true, name, enabled, disabled: savedDisabled }
  } catch (error) {
    return serviceFailure(error)
  }
}

async function saveSkill(ctx, input) {
  if (!input || typeof input.name !== "string" || !NAME_PATTERN.test(input.name)) return fail("invalid_name")
  if (typeof input.content !== "string" || input.content.includes("\0")) return fail("invalid")
  if (Buffer.byteLength(input.content, "utf8") > MAX_SKILL_CONTENT_BYTES) return fail("too_large")
  const name = input.name
  const validation = validateSkillDocument(input.content, { expectedName: name, requireBody: true })
  if (!validation.ok) return fail(validation.code)
  const review = reviewSkillContent([{ path: "SKILL.md", content: input.content }])
  if (!review.ok) return fail("unsafe", "", { detail: review.message })
  const paths = await requirePaths(ctx)
  if (!paths) return fail("config")
  try {
    const client = await makeClient(ctx, paths)
    const catalog = await client.catalog(projectDirectory(ctx) || undefined)
    const existing = cleanCatalog(catalog).find((item) => item.name === name)
    let fileExists = false
    if (!existing) {
      const stat = await lstatSafe(path.join(paths.userRoot, name, "SKILL.md"))
      fileExists = Boolean(stat)
    }
    if (existing && originOf(existing) !== "user") {
      return fail("name_taken", "", { origin: originOf(existing) })
    }
    if ((existing || fileExists) && input.overwrite !== true) return fail("exists")
    const written = await client.write(name, input.content)
    if (!written || typeof written !== "object" || written.name !== name) return fail("bad_response")
    return { ok: true, name, created: !existing && !fileExists, updated: Boolean(existing || fileExists) }
  } catch (error) {
    if (error instanceof SkillServiceError) {
      const remoteName = error.data?.name || error.data?.error?.name
      if (remoteName === "SkillNameMismatchError") return fail("name_mismatch")
      if (remoteName === "SkillInvalidError") return fail("invalid", "", { detail: serviceDetail(error) })
      if (error.code === "request_failed" || error.code === "duplicate") {
        return fail("rejected", "", {
          ...(error.status ? { status: error.status } : {}),
          detail: serviceDetail(error),
        })
      }
    }
    return serviceFailure(error)
  }
}

async function contentFromEntry(paths, client, rawEntry, name) {
  const origin = originOf(rawEntry)
  const rawLocation = typeof rawEntry.location === "string" ? rawEntry.location : ""
  if (origin === "user") {
    const direct = await readContainedSkillFile(
      path.join(paths.userRoot, name, "SKILL.md"),
      paths.userRoot,
      MAX_SKILL_CONTENT_BYTES,
    )
    if (direct.ok) return direct
    if (direct.code === "too_large") return direct
  } else if (origin === "installed") {
    const direct = await readContainedSkillFile(rawLocation, paths.installedRoot, MAX_SKILL_CONTENT_BYTES)
    if (direct.ok) return direct
    if (direct.code === "too_large") return direct
  }
  try {
    const data = await client.content(name)
    if (!data || typeof data.content !== "string") return fail("read_failed")
    if (Buffer.byteLength(data.content, "utf8") > MAX_SKILL_CONTENT_BYTES) return fail("too_large")
    const location = typeof data.location === "string" && data.location ? data.location : rawLocation
    return { ok: true, content: data.content, location }
  } catch (error) {
    if (error instanceof SkillServiceError) {
      if (error.code === "not_found" && rawEntry.enabled === false) return fail("disabled")
      if (["unavailable", "timeout", "unauthorized", "forbidden"].includes(error.code)) {
        return fail(error.code, "", error.detail ? { detail: error.detail } : {})
      }
      return fail("read_failed", "", { detail: serviceDetail(error) })
    }
    return fail("read_failed")
  }
}

async function contentSkill(ctx, input) {
  if (!input || typeof input.name !== "string" || !NAME_PATTERN.test(input.name)) return fail("invalid_name")
  const name = input.name
  const paths = await requirePaths(ctx)
  if (!paths) return fail("config")
  let client
  let catalog
  try {
    client = await makeClient(ctx, paths)
    catalog = await client.catalog(projectDirectory(ctx) || undefined)
  } catch (error) {
    return serviceFailure(error)
  }
  const entry = cleanCatalog(catalog).find((item) => item.name === name)
  if (!entry) return fail("not_found")
  const result = await contentFromEntry(paths, client, entry, name)
  if (!result.ok) return fail(result.code, "", result.detail ? { detail: result.detail } : {})
  const origin = originOf(entry)
  return {
    ok: true,
    name,
    content: result.content,
    origin,
    editable: origin === "user",
    removable: origin === "user" || origin === "installed",
    document: inspectSkillDocument(result.content),
  }
}

function parseAction(input) {
  if (!input || typeof input.content !== "string" || input.content.includes("\0")) return fail("invalid")
  if (Buffer.byteLength(input.content, "utf8") > MAX_SKILL_CONTENT_BYTES) return fail("too_large")
  return { ok: true, document: inspectSkillDocument(input.content) }
}

async function removeInstalledSkill(paths, client, rawEntry, name) {
  const rawLocation = typeof rawEntry.location === "string" ? rawEntry.location : ""
  if (!rawLocation || !path.isAbsolute(rawLocation) || rawLocation.includes("\0")) return fail("read_only")
  const location = path.resolve(rawLocation)
  const rawStat = await lstatSafe(location)
  if (!rawStat || !rawStat.isFile() || rawStat.isSymbolicLink()) return fail("read_only")
  let realRoot
  let realLocation
  try {
    ;[realRoot, realLocation] = await Promise.all([realpath(paths.installedRoot), realpath(location)])
  } catch {
    return fail("read_only")
  }
  if (path.basename(realLocation) !== "SKILL.md" || !isInside(realRoot, realLocation)) return fail("read_only")
  const skillDir = path.dirname(realLocation)
  const segments = path.relative(realRoot, skillDir).split(path.sep).filter(Boolean)
  const layoutOk =
    (segments.length === 2 && segments[1] === name) ||
    (segments.length === 3 && segments[1] === "skills" && segments[2] === name)
  if (!layoutOk) return fail("read_only")
  const dirStat = await lstatSafe(skillDir)
  if (!dirStat || !dirStat.isDirectory() || dirStat.isSymbolicLink()) return fail("read_only")
  let realDir
  try {
    realDir = await realpath(skillDir)
  } catch {
    return fail("read_only")
  }
  if (!isInside(realRoot, realDir)) return fail("read_only")
  try {
    await rm(realDir, { recursive: true, force: true, maxRetries: 2 })
  } catch (error) {
    return fail("remove_failed", "", { detail: messageOf(error).slice(0, 300) })
  }
  try {
    await client.reload()
  } catch (error) {
    return { ok: true, name, origin: "installed", warning: "reload_failed", detail: serviceDetail(error) }
  }
  return { ok: true, name, origin: "installed" }
}

async function removeSkill(ctx, input) {
  if (!input || typeof input.name !== "string" || !NAME_PATTERN.test(input.name)) return fail("invalid_name")
  const name = input.name
  const paths = await requirePaths(ctx)
  if (!paths) return fail("config")
  let client
  let catalog
  try {
    client = await makeClient(ctx, paths)
    catalog = await client.catalog(projectDirectory(ctx) || undefined)
  } catch (error) {
    return serviceFailure(error)
  }
  const entry = cleanCatalog(catalog).find((item) => item.name === name)
  if (!entry) return fail("not_found")
  const origin = originOf(entry)
  if (origin === "installed") {
    if (entry.entry === false) return fail("read_only")
    return removeInstalledSkill(paths, client, entry, name)
  }
  if (origin !== "user") return fail("read_only")
  try {
    const removed = await client.remove(name)
    if (removed !== true) return fail("remove_failed")
    const template = Boolean(findPublicTemplate(name))
    if (template) await markTemplateSuppressed(paths.stateDir, name)
    return { ok: true, name, origin: "user", template }
  } catch (error) {
    return serviceFailure(error, "remove_failed")
  }
}

async function restoreTemplateSkill(ctx, input) {
  if (!input || typeof input.name !== "string" || !findPublicTemplate(input.name)) return fail("invalid_name")
  const name = input.name
  const paths = await requirePaths(ctx)
  if (!paths) return fail("config")
  let restored
  try {
    restored = await restorePublicTemplate(paths, name)
  } catch (error) {
    return fail("write_failed", "", { detail: messageOf(error).slice(0, 300) })
  }
  if (!restored.ok) return restored
  try {
    const client = await makeClient(ctx, paths)
    await client.reload()
  } catch (error) {
    return { ok: true, name, restored: true, warning: "reload_failed", detail: serviceDetail(error) }
  }
  return { ok: true, name, restored: true }
}

export function normalizeGitHubUrl(input) {
  if (typeof input !== "string") return ""
  const raw = input.trim()
  if (!raw || raw.length > 500 || /[\s\u0000-\u001f\u007f]/.test(raw) || raw.includes("\\")) return ""
  if (raw.startsWith("gh:")) {
    const match =
      /^gh:([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\/([A-Za-z0-9._-]{1,100})(?:@([A-Za-z0-9._-]{1,100}))?(?:\/([A-Za-z0-9._/-]{1,200}))?$/.exec(
        raw,
      )
    if (!match) return ""
    const [, , repo, ref, sub] = match
    if (repo === "." || repo === "..") return ""
    if (ref && (ref === "." || ref === ".." || ref.includes(".."))) return ""
    if (sub && sub.split("/").some((part) => !part || part === "." || part === "..")) return ""
    return raw
  }
  const schemeEnd = raw.indexOf("://")
  if (schemeEnd < 0) return ""
  const authorityEnd = raw.indexOf("/", schemeEnd + 3)
  const rawPath = authorityEnd >= 0 ? raw.slice(authorityEnd).split(/[?#]/, 1)[0] : ""
  for (const segment of rawPath.split("/")) {
    if (!segment) continue
    let decoded = ""
    try {
      decoded = decodeURIComponent(segment)
    } catch {
      return ""
    }
    if (decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\")) return ""
  }
  let url
  try {
    url = new URL(raw)
  } catch {
    return ""
  }
  if (
    url.protocol !== "https:" ||
    url.hostname.toLowerCase() !== "github.com" ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    return ""
  }
  let segments
  try {
    segments = url.pathname
      .split("/")
      .filter(Boolean)
      .map((segment) => decodeURIComponent(segment))
  } catch {
    return ""
  }
  if (segments.length < 2) return ""
  const owner = segments[0]
  const repo = segments[1].replace(/\.git$/i, "")
  if (!GITHUB_OWNER.test(owner) || !GITHUB_REPO.test(repo) || repo === "." || repo === "..") return ""
  if (segments.length === 3) return ""
  if (segments.length > 3) {
    if (segments[2] !== "tree" || segments.length < 4) return ""
    const ref = segments[3]
    if (!GITHUB_REF.test(ref) || ref === "." || ref === ".." || ref.includes("..")) return ""
    if (segments.length > 4) {
      const sub = segments.slice(4).join("/")
      if (!GITHUB_PATH.test(sub) || sub.split("/").some((part) => !part || part === "." || part === "..")) return ""
    }
  }
  return raw.replace(/\/+$/, "")
}

async function installSkill(ctx, input) {
  const url = normalizeGitHubUrl(input?.url)
  if (!url) return fail("invalid_url")
  const paths = await requirePaths(ctx)
  if (!paths) return fail("config")
  let client
  try {
    client = await makeClient(ctx, paths)
  } catch (error) {
    return serviceFailure(error, "install_failed")
  }
  try {
    const result = await client.install(url)
    const installed = (Array.isArray(result.installed) ? result.installed : [])
      .filter((item) => item && typeof item.name === "string")
      .map((item) => ({
        namespace: typeof item.namespace === "string" ? item.namespace : "",
        name: item.name,
        verdict: item.verdict === "warn" ? "warn" : "pass",
      }))
    const rejected = (Array.isArray(result.rejected) ? result.rejected : [])
      .filter((item) => item && typeof item.name === "string")
      .map((item) => ({ name: item.name, reason: typeof item.reason === "string" ? item.reason : "" }))
    const warnings = (Array.isArray(result.warnings) ? result.warnings : [])
      .filter((item) => item && typeof item.name === "string")
      .map((item) => ({ name: item.name, pattern: typeof item.pattern === "string" ? item.pattern : "" }))
    return { ok: true, url, installed, rejected, warnings }
  } catch (error) {
    if (error instanceof SkillServiceError) {
      if (["unavailable", "timeout", "unauthorized", "forbidden"].includes(error.code)) {
        return fail(error.code, "", error.detail ? { detail: error.detail } : {})
      }
      return fail("install_failed", "", {
        ...(error.status ? { status: error.status } : {}),
        detail: serviceDetail(error),
      })
    }
    return fail("install_failed", "", { detail: messageOf(error).slice(0, 300) })
  }
}

async function importScanSkill(ctx, input) {
  let source = typeof input?.path === "string" ? input.path.trim() : ""
  if (!source && typeof ctx?.folder === "function") {
    try {
      source = await ctx.folder()
    } catch {
      source = ""
    }
  }
  if (!source) return fail("missing_path")
  if (source.length > 1024 || source.includes("\0")) return fail("invalid_source")
  const paths = await requirePaths(ctx)
  if (!paths) return fail("config")
  let client
  let catalog
  try {
    client = await makeClient(ctx, paths)
    catalog = await client.catalog(projectDirectory(ctx) || undefined)
  } catch (error) {
    return serviceFailure(error)
  }
  let inspection
  try {
    inspection = await inspectImportFolder(source, { ...paths, catalog })
  } catch (error) {
    return fail("unreadable", "", { detail: messageOf(error).slice(0, 300) })
  }
  if (!inspection.ok) return inspection
  return publicImportPreview(inspection)
}

async function importApplySkill(ctx, input) {
  const source = typeof input?.path === "string" ? input.path.trim() : ""
  if (!source || source.length > 1024 || source.includes("\0")) return fail("invalid_source")
  if (!Array.isArray(input?.items) || !input.items.length || input.items.length > 60) return fail("invalid")
  if (!input.items.every((key) => typeof key === "string" && key.length > 0 && key.length <= 1024)) {
    return fail("invalid")
  }
  const keys = [...new Set(input.items)]
  const replace = input.replace === true
  const paths = await requirePaths(ctx)
  if (!paths) return fail("config")
  let client
  let catalog
  try {
    client = await makeClient(ctx, paths)
    catalog = await client.catalog(projectDirectory(ctx) || undefined)
  } catch (error) {
    return serviceFailure(error)
  }
  let inspection
  try {
    inspection = await inspectImportFolder(source, { ...paths, catalog })
  } catch (error) {
    return fail("unreadable", "", { detail: messageOf(error).slice(0, 300) })
  }
  if (!inspection.ok) return inspection
  const byKey = new Map(inspection.items.map((item) => [item.key, item]))
  const applied = []
  const failed = []
  const warnings = []
  for (const key of keys) {
    const item = byKey.get(key)
    if (!item) {
      failed.push({ key, code: "not_found" })
      continue
    }
    if (!item.valid) {
      failed.push({ key, name: item.name, code: item.errors[0]?.code || "invalid" })
      continue
    }
    if (item.conflict?.kind === "blocked") {
      failed.push({ key, name: item.name, code: "name_taken", origin: item.conflict.origin })
      continue
    }
    if (item.conflict?.kind === "replace" && !replace) {
      failed.push({ key, name: item.name, code: "conflict" })
      continue
    }
    let result
    try {
      result = await applyImportedSkill(item, { userRoot: paths.userRoot, replace })
    } catch (error) {
      result = { ok: false, code: "write_failed", message: messageOf(error) }
    }
    if (result.ok) {
      applied.push(result.name)
      for (const warning of result.warnings || []) {
        warnings.push({ name: result.name, pattern: warning?.pattern || "" })
      }
    } else {
      failed.push({
        key,
        name: item.name,
        code: result.code || "write_failed",
        ...(result.origin ? { origin: result.origin } : {}),
        ...(result.message ? { detail: result.message } : {}),
      })
    }
  }
  let reloadError = ""
  if (applied.length) {
    try {
      await client.reload()
    } catch (error) {
      reloadError = serviceDetail(error)
    }
  }
  return {
    ok: failed.length === 0,
    applied,
    failed,
    ...(warnings.length ? { warnings } : {}),
    ...(reloadError ? { warning: "reload_failed", detail: reloadError } : {}),
  }
}

async function profileLanguage(profile) {
  if (typeof profile !== "string" || !profile.trim()) return "zh"
  try {
    const raw = await readFile(path.join(profile, "preferences.json"), "utf8")
    const data = JSON.parse(raw.replace(/^\uFEFF/, ""))
    return data?.language === "en" ? "en" : "zh"
  } catch {
    return "zh"
  }
}

function mentionEntries(catalog, language) {
  const entries = []
  for (const entry of cleanCatalog(catalog)) {
    if (entry.origin !== "user" && entry.origin !== "installed") continue
    if (entry.entry === false) continue
    if (entry.enabled === false || entry.disabled_by) continue
    if (entry.catalog_status === "blocked") continue
    if (entry.permission_action === "deny") continue
    const tpl = findPublicTemplate(entry.name)
    const label = tpl ? tpl.label[language] || tpl.label.zh : entry.name
    const descriptionSource = tpl
      ? tpl.summary[language] || tpl.summary.zh
      : entry.summary || entry.description || ""
    const description = String(descriptionSource).replace(/\s+/g, " ").trim().slice(0, 240)
    const aliases = []
    const rawAliases = [...(tpl?.aliases || []), ...(Array.isArray(entry.tags) ? entry.tags : [])]
    for (const alias of rawAliases) {
      if (typeof alias !== "string") continue
      const cleaned = alias.trim().replace(/\s+/g, " ").slice(0, 48)
      if (!cleaned || cleaned === entry.name || aliases.includes(cleaned)) continue
      aliases.push(cleaned)
      if (aliases.length >= 16) break
    }
    entries.push({
      name: entry.name,
      label,
      aliases,
      mode: "explicit",
      description,
      origin: entry.origin,
      templateOrder: tpl ? tpl.order : Number.MAX_SAFE_INTEGER,
    })
  }
  entries.sort(
    (left, right) =>
      left.templateOrder - right.templateOrder ||
      (left.origin === right.origin ? 0 : left.origin === "user" ? -1 : 1) ||
      left.label.localeCompare(right.label, language === "en" ? "en" : "zh-Hans-CN"),
  )
  return entries
}

export async function dynamicMentionList(input = {}) {
  const paths = await resolvePaths(input)
  let client
  let catalog
  try {
    const origin = await resolveOrigin({ address: input?.address, profile: paths.profile })
    client = createClient(origin)
    catalog = await client.catalog()
  } catch (error) {
    return serviceFailure(error, "unavailable")
  }
  const language = await profileLanguage(paths.profile)
  const entries = mentionEntries(catalog, language)
  const zh = {}
  for (const entry of entries) zh[entry.name] = entry.label
  return {
    ok: true,
    version: 1,
    mine: entries.map((entry) => ({
      name: entry.name,
      zh: entry.label,
      aliases: entry.aliases,
      mode: entry.mode,
      description: entry.description,
    })),
    zh,
  }
}

export async function dynamicMentionContent(input = {}, requestedName) {
  if (typeof requestedName !== "string" || !NAME_PATTERN.test(requestedName)) {
    return { ok: false, code: "not_explicit" }
  }
  const paths = await resolvePaths(input)
  const language = await profileLanguage(paths.profile)
  const english = language === "en"
  const unavailable = english ? "Could not connect to the local service. Try again later." : "无法连接本地服务，请稍后重试。"
  const tooLarge = english ? "The skill text exceeds 200 KB and cannot be attached." : "技能全文超过 200 KB，无法附加。"
  let client
  let catalog
  try {
    const origin = await resolveOrigin({ address: input?.address, profile: paths.profile })
    client = createClient(origin)
    catalog = await client.catalog()
  } catch (error) {
    const failure = serviceFailure(error, "unavailable")
    return {
      ok: false,
      code: failure.code || "unavailable",
      message: unavailable,
    }
  }
  const entries = mentionEntries(catalog, language)
  const entry = entries.find((item) => item.name === requestedName)
  if (!entry) return { ok: false, code: "not_explicit" }
  const readFailed = english
    ? `Could not read “${entry.label}”. Check the skill file and try again.`
    : `无法读取“${entry.label}”的技能说明，请检查技能文件后重试。`
  const rawEntry = cleanCatalog(catalog).find((item) => item.name === requestedName)
  if (!rawEntry) return { ok: false, code: "not_explicit" }
  const result = await contentFromEntry(paths, client, rawEntry, requestedName)
  if (!result.ok) {
    if (result.code === "too_large") {
      return { ok: false, code: "too_large", message: tooLarge }
    }
    if (result.code === "disabled" || result.code === "not_found") {
      return { ok: false, code: "not_explicit" }
    }
    if (result.code === "unavailable" || result.code === "timeout") {
      return { ok: false, code: result.code, message: unavailable }
    }
    return { ok: false, code: "read_failed", message: readFailed }
  }
  const location = typeof result.location === "string" ? result.location : ""
  if (!location || !path.isAbsolute(location) || /[\u0000-\u001f]/.test(location)) {
    return { ok: false, code: "read_failed", message: readFailed }
  }
  const content = result.content
  const intro = english
    ? "The user explicitly requested this skill for this message. Follow its instructions."
    : "用户在本条消息中明确点名使用以下技能，请按技能说明执行。"
  const prefix = `${intro}\n<skill>\n<name>${requestedName}</name>\n<path>${location}</path>\n`
  const suffix = "\n</skill>"
  const total = Buffer.byteLength(prefix + suffix, "utf8") + Buffer.byteLength(content, "utf8")
  if (total > MENTION_LIMIT) {
    return { ok: false, code: "too_large", message: tooLarge }
  }
  return { ok: true, name: requestedName, zh: entry.label, text: prefix + content + suffix }
}

async function runAction(action, input, ctx) {
  const raw = typeof action === "string" ? action : ""
  const verb = raw.startsWith("skills.") ? raw.slice("skills.".length) : raw
  switch (verb) {
    case "list":
      return listSkills(ctx, input)
    case "toggle":
      return toggleSkill(ctx, input)
    case "save":
      return saveSkill(ctx, input)
    case "content":
      return contentSkill(ctx, input)
    case "parse":
      return parseAction(input)
    case "remove":
      return removeSkill(ctx, input)
    case "restoreTemplate":
      return restoreTemplateSkill(ctx, input)
    case "install":
      return installSkill(ctx, input)
    case "reload": {
      const paths = await requirePaths(ctx)
      if (!paths) return fail("config")
      try {
        const client = await makeClient(ctx, paths)
        const result = await client.reload()
        return { ok: true, skills: Number.isInteger(result?.skills) ? result.skills : 0, revision: result?.revision }
      } catch (error) {
        return serviceFailure(error)
      }
    }
    case "importScan":
      return importScanSkill(ctx, input)
    case "importApply":
      return importApplySkill(ctx, input)
    default:
      throw new Error(`Unsupported skills action: ${raw}`)
  }
}

export async function handle(action, payload, ctx = {}) {
  const input = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {}
  try {
    return await runAction(action, input, ctx)
  } catch (error) {
    return fail("unexpected", "", { detail: messageOf(error).slice(0, 300) })
  }
}
