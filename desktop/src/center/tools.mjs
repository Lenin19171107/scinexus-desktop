import { existsSync, statSync } from "node:fs"
import path from "node:path"
import {
  buildCatalog,
  catalogLinks,
  isAbsolutePath,
  normalizeToolsSettings,
} from "./tools-catalog.mjs"
import { detectAll, isVenvReadySync } from "./tools-detect.mjs"
import {
  ToolInputError,
  cancelJob,
  createPlan,
  getJob,
  recentJobs,
  startPlan,
} from "./tools-install.mjs"

const ALLOWED_LINKS = catalogLinks()
const IS_WINDOWS = process.platform === "win32"

function isDirectory(dir) {
  try {
    return statSync(dir).isDirectory()
  } catch {
    return false
  }
}

function environmentValue(env, name) {
  if (!env) return ""
  const direct = env[name]
  if (typeof direct === "string") return direct
  const key = Object.keys(env).find((item) => item.toLowerCase() === name.toLowerCase())
  return key && typeof env[key] === "string" ? env[key] : ""
}

function dedupePathEntries(entries) {
  const result = []
  const seen = new Set()
  for (const entry of entries) {
    if (typeof entry !== "string" || !entry.trim()) continue
    const trimmed = entry.trim()
    const key = IS_WINDOWS ? trimmed.toLowerCase() : trimmed
    if (seen.has(key)) continue
    seen.add(key)
    result.push(trimmed)
  }
  return result
}

function venvBin(dir) {
  return path.join(dir, IS_WINDOWS ? "Scripts" : "bin")
}

function readSettings(settings) {
  if (typeof settings === "function") {
    try {
      return settings()
    } catch {
      return {}
    }
  }
  return settings && typeof settings === "object" ? settings : {}
}

export async function environment({ profile, configDir, stateDir, settings } = {}) {
  if (typeof profile !== "string" || !isAbsolutePath(profile)) return {}
  const prefs = readSettings(settings)
  const toolSettings = normalizeToolsSettings(prefs?.tools)
  const profileRoot = path.resolve(profile)
  const toolsRoot = path.join(profileRoot, "tools")
  const defaultVenv = path.join(toolsRoot, "venv")
  const rLibrary = path.join(toolsRoot, "r-library")
  const originalPath = environmentValue(process.env, "PATH")
  const pathEntries = []
  const shimDir = path.join(toolsRoot, "bin")
  if (isDirectory(shimDir)) pathEntries.push(shimDir)
  let activeProjectVenv = ""
  if (toolSettings.activeProjectVenv && isAbsolutePath(toolSettings.activeProjectVenv)) {
    const candidate = path.join(path.resolve(toolSettings.activeProjectVenv), ".venv")
    if (isVenvReadySync(candidate)) {
      activeProjectVenv = candidate
      pathEntries.push(venvBin(candidate))
    }
  }
  const defaultReady = isVenvReadySync(defaultVenv)
  if (defaultReady) pathEntries.push(venvBin(defaultVenv))
  for (const entry of toolSettings.customPaths) {
    if (isAbsolutePath(entry) && isDirectory(entry)) pathEntries.push(path.resolve(entry))
  }
  if (originalPath) pathEntries.push(...originalPath.split(path.delimiter))
  const result = {
    OPENSCIENCE_TOOLS_ROOT: toolsRoot,
    OPENSCIENCE_DEFAULT_VENV: defaultVenv,
    PATH: dedupePathEntries(pathEntries).join(path.delimiter),
  }
  if (activeProjectVenv) result.VIRTUAL_ENV = activeProjectVenv
  else if (defaultReady) result.VIRTUAL_ENV = defaultVenv
  if (isDirectory(rLibrary)) {
    const existing = environmentValue(process.env, "R_LIBS")
    const entries = [rLibrary, ...(existing ? existing.split(path.delimiter) : [])]
    result.R_LIBS = dedupePathEntries(entries).join(path.delimiter)
  }
  return result
}

function isChinese(ctx) {
  try {
    return ctx?.settings?.()?.language !== "en"
  } catch {
    return true
  }
}

function localizedError(error, zh) {
  if (error instanceof ToolInputError) {
    const wrapped = new Error(zh ? error.zh : error.en)
    wrapped.code = error.code
    return wrapped
  }
  if (error instanceof Error) return error
  return new Error(String(error))
}

function currentSettings(ctx) {
  try {
    const value = ctx?.settings?.()
    return value && typeof value === "object" ? value : {}
  } catch {
    return {}
  }
}

function currentProject(ctx) {
  try {
    const value = ctx?.project?.()
    return typeof value === "string" ? value : ""
  } catch {
    return ""
  }
}

async function snapshot(ctx) {
  const profile = ctx?.profile
  if (typeof profile !== "string" || !isAbsolutePath(profile)) {
    throw new ToolInputError("PROFILE_INVALID", "用户配置目录无效，无法检测科研环境。", "The user profile directory is invalid; the research environment cannot be inspected.")
  }
  const profileRoot = path.resolve(profile)
  const fullSettings = currentSettings(ctx)
  const toolsSettings = normalizeToolsSettings(fullSettings.tools)
  const project = currentProject(ctx)
  const detection = await detectAll({
    profile: profileRoot,
    project,
    toolsSettings,
    customPaths: toolsSettings.customPaths,
    env: process.env,
  })
  const catalog = buildCatalog({
    defaultVenvPath: detection.environments.defaultVenv.path,
    projectVenvPath: detection.environments.projectVenv?.path || (project ? path.join(project, ".venv") : ""),
    rLibraryPath: detection.environments.rLibrary.path,
  })
  return {
    catalog,
    detection,
    settings: toolsSettings,
    jobs: recentJobs(),
    project: detection.project,
    profileRoot,
  }
}

export async function handle(action, payload = {}, ctx = {}) {
  const zh = isChinese(ctx)
  try {
    switch (action) {
      case "tools.overview":
      case "tools.scan":
        return await snapshot(ctx)
      case "tools.save": {
        const incoming = payload?.tools && typeof payload.tools === "object" && !Array.isArray(payload.tools) ? payload.tools : null
        if (!incoming) {
          throw new ToolInputError("SETTINGS_INVALID", "工具设置内容无效。", "Invalid tools settings payload.")
        }
        const current = normalizeToolsSettings(currentSettings(ctx).tools)
        const next = normalizeToolsSettings({ ...current, ...incoming })
        if (typeof ctx.save !== "function") {
          throw new ToolInputError("SAVE_UNAVAILABLE", "当前窗口无法保存设置。", "This window cannot save settings.")
        }
        await ctx.save({ tools: next })
        return { settings: next }
      }
      case "tools.plan": {
        const profile = ctx?.profile
        if (typeof profile !== "string" || !isAbsolutePath(profile)) {
          throw new ToolInputError("PROFILE_INVALID", "用户配置目录无效，无法生成安装计划。", "The user profile directory is invalid; no installation plan can be prepared.")
        }
        const fullSettings = currentSettings(ctx)
        const plan = await createPlan({
          payload,
          profile,
          project: currentProject(ctx),
          settings: fullSettings,
          env: process.env,
        })
        return { plan }
      }
      case "tools.install": {
        const profile = ctx?.profile
        if (typeof profile !== "string" || !isAbsolutePath(profile)) {
          throw new ToolInputError("PROFILE_INVALID", "用户配置目录无效，无法运行安装。", "The user profile directory is invalid; installation cannot run.")
        }
        const job = startPlan({
          planId: payload?.planId,
          confirmed: payload?.confirmed,
          profile,
          project: currentProject(ctx),
          settings: currentSettings(ctx),
          getSettings: ctx?.settings,
          env: process.env,
        })
        return { job }
      }
      case "tools.job":
        return { job: getJob(payload?.jobId) }
      case "tools.cancel":
        return { job: cancelJob(payload?.jobId) }
      case "tools.openLink": {
        const url = typeof payload?.url === "string" ? payload.url : ""
        if (!ALLOWED_LINKS.has(url)) {
          throw new ToolInputError("LINK_NOT_ALLOWED", "这只允许打开工具目录中的官方参考链接。", "Only official reference links from the tool catalog can be opened.")
        }
        let shell
        try {
          ;({ shell } = await import("electron"))
        } catch {
          shell = null
        }
        if (!shell || typeof shell.openExternal !== "function") {
          throw new ToolInputError("OPEN_LINK_UNAVAILABLE", "当前环境无法打开系统浏览器。", "The system browser cannot be opened from this environment.")
        }
        await shell.openExternal(url)
        return { opened: true }
      }
      default:
        throw new ToolInputError("ACTION_UNKNOWN", "未知的工具操作。", "Unknown tools action.")
    }
  } catch (error) {
    throw localizedError(error, zh)
  }
}
