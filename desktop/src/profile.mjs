import { app } from "electron"
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { parseVoiceModel, parseVoiceUrl, TRANSCRIPTION_MODEL } from "./zh-voice.mjs"
import { syncModelCoop } from "./model-coop-sync.mjs"

app.setName("SciNexus")
// Keep the legacy profile directory: existing installs store their projects, history and encrypted profile there.
const legacyProfileName = "OpenScience Enhanced"
export const profile = app.commandLine.hasSwitch("user-data-dir")
  ? app.getPath("userData")
  : path.join(app.getPath("appData"), legacyProfileName)
export const configDir = path.join(profile, "config")
export const stateDir = path.join(profile, "state")
mkdirSync(profile, { recursive: true })
app.setPath("userData", profile)
app.setPath("sessionData", profile)
const file = path.join(profile, "preferences.json")
const backup = path.join(profile, "preferences.previous.json")

export function initialize() {
  for (const folder of [configDir, stateDir]) mkdirSync(folder, {recursive: true})
  const pointer = path.join(configDir, "data-location")
  if (!existsSync(pointer) && !existsSync(path.join(configDir, "data-root"))) {
    const data = path.join(profile, "data")
    mkdirSync(data, {recursive: true})
    writeFileSync(pointer, data, {flag: "wx"})
  }
  for (const key of [
    "OPENSCIENCE_CONFIG", "OPENSCIENCE_CONFIG_CONTENT", "OPENSCIENCE_DATA_DIR", "OPENSCIENCE_TEST_HOME",
    "OPENSCIENCE_PERMISSION", "OPENSCIENCE_AUTH_TOKEN", "OPENSCIENCE_SERVER_PASSWORD", "OPENSCIENCE_SERVER_USERNAME",
    "OPENSCIENCE_DESKTOP_UPDATE_URL", "OPENSCIENCE_DESKTOP_UPDATE_TOKEN",
  ]) delete process.env[key]
  Object.assign(process.env, {
    OSE_PROFILE: profile,
    OSE_COOP_DIR: app.isPackaged ? path.join(process.resourcesPath, "coop") : fileURLToPath(new URL("./coop", import.meta.url)),
    OPENSCIENCE_CONFIG_DIR: configDir,
    OPENSCIENCE_DISABLE_AUTOUPDATE: "1",
    OPENSCIENCE_DISABLE_CLAUDE_CODE_PROMPT: "1",
    OPENSCIENCE_DISABLE_CLAUDE_CODE_SKILLS: "1",
    XDG_DATA_HOME: path.join(profile, "xdg-data"),
    XDG_CONFIG_HOME: path.join(profile, "xdg-config"),
    XDG_CACHE_HOME: path.join(profile, "cache"),
    XDG_STATE_HOME: stateDir,
  })
  installShellRules()
}

function installShellRules() {
  const target = path.join(configDir, "AGENTS.md")
  const start = "<!-- ose:powershell:start -->"
  const end = "<!-- ose:powershell:end -->"
  const current = existsSync(target) ? readFileSync(target, "utf8") : ""
  const rule = [
    start,
    "## 科研枢纽 · Windows 11",
    "所有模型、主智能体和子智能体执行本机命令时必须使用 PowerShell 7（pwsh.exe）。即使工具名为 bash，也要写 PowerShell 7 语法。直接调用程序和脚本，路径用独立参数，避免嵌套 Shell。禁止改用 Windows PowerShell 5.1、cmd 或其他 Shell。",
    "若 PowerShell 7 缺失或不可用，停止依赖命令的步骤，指引用户打开“科研枢纽 → PowerShell 7…”确认安装并重启。不得代替用户确认。可继续处理无需命令的工作。科研计算服务内部生成的 POSIX 作业由专用运行器处理。",
    "All models, including the lead and all workers, must use PowerShell 7 (pwsh.exe) for local commands, even when the tool is named bash. Use PowerShell syntax and separate arguments. Do not switch shells. If unavailable, pause command execution and direct the user to SciNexus → PowerShell 7… to confirm installation and restart. Leave generated POSIX compute jobs to the dedicated runner.",
    end,
  ].join("\n")
  const first = current.indexOf(start)
  const last = current.indexOf(end, first + start.length)
  const next = first >= 0 && last >= 0
    ? current.slice(0, first) + rule + current.slice(last + end.length)
    : rule + "\n\n" + current
  if (current === next) return
  const temporary = target + "." + process.pid + ".tmp"
  writeFileSync(temporary, next, {mode: 0o600})
  renameSync(temporary, target)
}

const defaults = {
  language: "zh", welcomed: false, upstreamServices: false, providerEnvKeys: false,
  tray: true, preventSleep: true, exportMarkdown: true,
  notificationsDefaultOn: true, projectDelete: true, skillMentions: true, fileReveal: true,
  ui: { zoom: 1.3, terminalFontSize: 12 },
  voice: { enabled: false, language: "zh", url: "", model: "" },
  coop: { enabled: false, preset: "balanced", roles: [], maxParallel: 2, maxTasks: 6 },
  modelCoopSync: false,
  projectCoop: {}, tools: {}, updates: {},
}

export function validVoice(voice) {
  if (typeof voice?.enabled !== "boolean" || typeof voice.url !== "string" || typeof voice.model !== "string") return false
  if ((voice.enabled || voice.model) && (/\p{Cc}/u.test(voice.model) || !parseVoiceModel(voice.model))) return false
  return (!voice.enabled && !voice.url) ||
    (/^https?:\/\/[^/?#\\\s]/i.test(voice.url) && !/[\\\s\p{Cc}]/u.test(voice.url) && parseVoiceUrl(voice.url).ok)
}

function merge(before, patch) {
  if (!patch || Array.isArray(patch) || typeof patch !== "object") throw new Error("Invalid preferences")
  const next = {...before}
  for (const [key, value] of Object.entries(patch)) {
    if (!Object.hasOwn(defaults, key) || typeof defaults[key] !== typeof value ||
      value === null || Array.isArray(value)) throw new Error("Invalid setting " + key)
    if (key === "voice") {
      const {enabled, language, url, model} = {...before.voice, ...value}
      next.voice = {enabled, language, url, model}
    } else next[key] = value
  }
  if (!["en", "zh"].includes(next.language)) throw new Error("Invalid language")
  if (typeof next.voice.language !== "string" || !validVoice(next.voice)) throw new Error("Invalid voice settings")
  if (!Number.isFinite(next.ui.zoom) || next.ui.zoom < 0.5 || next.ui.zoom > 3 ||
    !Number.isInteger(next.ui.terminalFontSize) || next.ui.terminalFontSize < 6 ||
    next.ui.terminalFontSize > 48) throw new Error("Invalid font size")
  return next
}

function read(target) {
  const stored = existsSync(target) ? JSON.parse(readFileSync(target, "utf8").replace(/^\uFEFF/, "")) : {}
  const voice = stored.voice
  const migrated = Object.hasOwn(voice ?? {}, "port")
  if (migrated && !voice.url) {
    if (Number.isInteger(voice.port) && voice.port > 0) {
      voice.url = "http://127.0.0.1:" + voice.port + "/v1"
      voice.model = TRANSCRIPTION_MODEL
    } else if (voice.port === 0) {
      Object.assign(voice, {enabled: false, url: "", model: ""})
    }
  }
  return {prefs: merge(structuredClone(defaults), stored), migrated}
}

export function settings() {
  try {
    return read(file).prefs
  } catch {
    return structuredClone(defaults)
  }
}

export async function syncCurrentModelCoop(log) {
  if (settings().modelCoopSync !== true) return {ok: false, reason: "opt-in-required"}
  try {
    const dataRoot = path.join(profile, "data")
    mkdirSync(dataRoot, {recursive: true})
    return await syncModelCoop({profile, configDir, dataDir: dataRoot, log})
  } catch (error) {
    log?.("Model-Coop synchronization failed: " + (error instanceof Error ? error.message : String(error)))
    return {ok: false, reason: "sync-failed"}
  }
}

export const isZh = () => settings().language !== "en"

function atomic(target, value) {
  const staging = target + "." + process.pid + ".tmp"
  writeFileSync(staging, JSON.stringify(value, null, 2) + "\n", {mode: 0o600})
  renameSync(staging, target)
}

function persist(patch) {
  const {prefs: current, migrated} = read(file)
  const next = merge(current, patch)
  const changed = JSON.stringify(next) !== JSON.stringify(current)
  if (!changed && !migrated) return next
  if (changed && Object.keys(patch).some(key => key !== "welcomed")) atomic(backup, current)
  atomic(file, next)
  return next
}

export async function localRequest(address, pathname, method = "GET", body) {
  const target = new URL(pathname, address)
  if (target.protocol !== "http:" || target.hostname !== "127.0.0.1" || target.username || target.password) {
    throw new Error("Invalid local workspace address")
  }
  const response = await fetch(target, {
    method, redirect: "error", signal: AbortSignal.timeout(8000),
    headers: body === undefined ? {Accept: "application/json"} : {Accept: "application/json", "Content-Type": "application/json"},
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error("Local workspace request failed: " + response.status)
  return response.json()
}

async function readBilling(address) {
  const result = await localRequest(address, "/settings/billing")
  if (!result || typeof result !== "object" || Array.isArray(result) ||
    !["managed", "byok", null].includes(result.llm)) {
    throw new Error("Invalid billing mode response")
  }
  return result.llm
}

async function setBilling(address, llm) {
  const result = await localRequest(address, "/settings/billing", "PUT", {llm})
  if (result?.llm !== llm) throw new Error("Billing mode was not saved")
}

function billingError(error) {
  const detail = error instanceof Error ? error.message : String(error)
  return new Error(isZh()
    ? `无法确认或将本地计费模式设为“自有密钥 / 本地模式（byok）”。由于原作者服务已关闭，为避免请求误走托管服务，已停止打开工作区。\n\n恢复步骤：\n1. 检查本地配置目录中的全局配置文件（openscience.json、openscience.jsonc 或 config.json）是否可读、可写且 JSON/JSONC 格式有效：\n${configDir}\n2. 若其他进程正占用配置，请先关闭后点击“重新启动”。\n3. 不会修改你的密钥、模型或项目文件。若需自愿开启原作者服务，请先恢复启动后再到设置中手动开启。\n\n原因：${detail}`
    : `Could not verify or switch the local billing mode to BYOK (user-owned / local) while upstream services are turned off. Startup stopped so requests cannot be routed to upstream managed services.\n\nHow to recover:\n1. Check that the global config file (openscience.json, openscience.jsonc, or config.json) in the local config directory is readable, writable, and valid JSON/JSONC:\n${configDir}\n2. Close any other process using the config, then click "Restart".\n3. Your keys, models, and project files are not changed. If you want to opt in to upstream services, recover startup first and enable them manually in Settings.\n\nCause: ${detail}`)
}

export async function prepareWorkspace(address, log) {
  const {upstreamServices} = settings()
  if (upstreamServices) return
  try {
    const current = await readBilling(address)
    if (current !== "byok") await setBilling(address, "byok")
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    log?.("Could not enforce local BYOK billing mode: " + detail)
    throw billingError(error)
  }
  try {
    const prefs = await localRequest(address, "/settings/preferences")
    if (prefs.desktop_onboarding_version === 0) {
      await localRequest(address, "/settings/preferences", "PATCH", {
        desktop_onboarding_version: 2, desktop_onboarding_step: "done",
      })
    }
  } catch {
    log?.("Could not complete local workspace onboarding")
  }
}

export async function save(patch, address, forceBilling = false) {
  if (!address || typeof patch?.upstreamServices !== "boolean" ||
    (!forceBilling && patch.upstreamServices === settings().upstreamServices)) return persist(patch)
  const origin = address()
  const previous = await readBilling(origin)
  const llm = patch.upstreamServices ? (previous === "managed" ? "managed" : null) : "byok"
  if (previous === llm) return persist(patch)
  await setBilling(origin, llm)
  try {
    return persist(patch)
  } catch (error) {
    await setBilling(origin, previous)
    throw error
  }
}

export async function undo(address) {
  if (!existsSync(backup)) throw new Error(isZh() ? "没有可撤销的更改。" : "No changes to undo.")
  return save({...read(backup).prefs, welcomed: settings().welcomed}, address)
}
