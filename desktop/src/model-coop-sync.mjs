import { createHash } from "node:crypto"
import { cp, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

const VERSION = "0.17.0"
const MARKER = "<!-- scinexus:model-coop:start -->"
const END_MARKER = "<!-- scinexus:model-coop:end -->"
const MANIFEST = "model-coop-sync.json"

function codexRoots() {
  const home = os.homedir()
  const explicit = process.env.CODEX_HOME?.trim()
  const roots = explicit ? [explicit] : [path.join(home, ".codex")]
  return roots.map(root => path.join(root, "plugins", "cache", "model-coop-local", "model-coop", VERSION))
}

async function isDirectory(target) {
  try { return (await stat(target)).isDirectory() } catch { return false }
}

async function findSourceRoot() {
  for (const root of codexRoots()) {
    try {
      if ((await stat(root)).isDirectory()) return {root}
    } catch (error) {
      if (error?.code !== "ENOENT") return {error}
    }
  }
  return {}
}

async function sha256(file) {
  const hash = createHash("sha256")
  hash.update(await readFile(file))
  return hash.digest("hex")
}

async function copyManaged(source, destination) {
  const staging = destination + "." + process.pid + ".tmp"
  await mkdir(path.dirname(destination), {recursive: true})
  await rm(staging, {recursive: true, force: true})
  try {
    await cp(source, staging, {recursive: true, force: true, errorOnExist: false})
    await rm(destination, {recursive: true, force: true})
    await rename(staging, destination)
  } catch (error) {
    await rm(staging, {recursive: true, force: true}).catch(() => {})
    throw error
  }
}

function globalRules(skillPath, fullPath) {
  return [
    MARKER,
    "## SciNexus · Model-Coop 0.17.0（与本机 Codex 同步）",
    "科研、编程、数学、文档和材料处理开始前，先阅读本机已同步的 Model-Coop 技能：" + skillPath + "。完整插件副本保存在 " + fullPath + "。",
    "只有主体可以派发子体；按独立成果和验收边界拆分，明确模型、推理强度、材料、写入路径和验收条件。用户本轮真实指定模型与推理强度时优先，不能静默换模、降档或跨厂商回退。",
    "子体完成、空闲、失败或暂时不用时默认保留，不因提醒或收尾自动关闭。续派前核对原模型、推理强度、父子关系和宿主可复用状态；追加指令使用 interrupt:true。",
    "同一任务第二次上下文压缩必须写检查点并交回主体，主体重新拆分剩余工作，不把原始大任务整包重派。只有当剩余工作全部依赖子体时才休眠等待；新用户输入优先。",
    "这份规则只约束协作调度，不授权独立审查、安装软件、访问敏感数据或绕过项目权限；项目规则和用户当前指令仍然有效。",
    END_MARKER,
  ].join("\n")
}

async function mergeGlobalRules(file, content) {
  const current = await readFile(file, "utf8").catch(error => {
    if (error.code === "ENOENT") return ""
    throw error
  })
  const start = current.indexOf(MARKER)
  const end = current.indexOf(END_MARKER, start + MARKER.length)
  const next = start >= 0 && end >= 0
    ? current.slice(0, start) + content + current.slice(end + END_MARKER.length)
    : (current ? current.trimEnd() + "\n\n" : "") + content + "\n"
  if (next !== current) {
    await mkdir(path.dirname(file), {recursive: true})
    const staging = file + "." + process.pid + ".tmp"
    await writeFile(staging, next, {encoding: "utf8", mode: 0o600})
    await rename(staging, file)
  }
}

function parseJson(text) {
  return JSON.parse(text.replace(/^\uFEFF/, ""))
}

async function ensureGlobalPolicy(profile, log) {
  const file = path.join(profile, "preferences.json")
  let current = {}
  try {
    current = parseJson(await readFile(file, "utf8"))
  } catch (error) {
    if (error?.code !== "ENOENT") {
      log("Model-Coop " + VERSION + " could not read preferences.json; keeping existing collaboration settings.")
      return false
    }
  }
  if (!current || typeof current !== "object" || Array.isArray(current)) {
    log("Model-Coop " + VERSION + " skipped preferences.json because it is not a JSON object.")
    return false
  }

  const modelsFile = path.join(profile, "models.json")
  let catalog
  try {
    catalog = parseJson(await readFile(modelsFile, "utf8"))
  } catch (error) {
    const missing = error?.code === "ENOENT"
    log("Model-Coop " + VERSION + (missing
      ? " model catalog was not found; keeping existing collaboration settings."
      : " could not read the model catalog; keeping existing collaboration settings."))
    return false
  }
  const connected = Array.isArray(catalog)
    ? catalog.filter(item => {
        if (!item || typeof item.id !== "string") return false
        const id = item.id.trim()
        const slash = id.indexOf("/")
        return slash > 0 && slash < id.length - 1
      })
    : []
  if (!connected.length) {
    log("Model-Coop " + VERSION + " model catalog is empty; keeping existing collaboration settings.")
    return false
  }

  const generated = []
  const seen = new Set()
  for (const item of connected) {
    const modelId = item.id.trim()
    if (seen.has(modelId)) continue
    seen.add(modelId)
    const efforts = Array.isArray(item.efforts)
      ? item.efforts.filter(effort => typeof effort === "string" && effort.trim()).map(effort => effort.trim())
      : []
    const effort = efforts.includes("high") ? "high" : (efforts[0] || "")
    const name = typeof item.name === "string" && item.name.trim()
      ? item.name.replace(/\s*·.*$/, "").trim()
      : modelId
    generated.push({
      name: name.slice(0, 80),
      description: "Model-Coop " + VERSION + " synchronized role.",
      model: modelId,
      effort,
    })
  }
  const coop = current.coop && typeof current.coop === "object" && !Array.isArray(current.coop)
    ? current.coop
    : {}
  const nextCoop = {...coop}
  if (!Object.hasOwn(nextCoop, "enabled")) nextCoop.enabled = false
  if (!Object.hasOwn(nextCoop, "preset")) nextCoop.preset = "balanced"
  if (!Object.hasOwn(nextCoop, "roles")) nextCoop.roles = generated
  if (!Object.hasOwn(nextCoop, "maxParallel")) nextCoop.maxParallel = 2
  if (!Object.hasOwn(nextCoop, "maxTasks")) nextCoop.maxTasks = 6
  const next = {...current, coop: nextCoop}
  if (JSON.stringify(next) === JSON.stringify(current)) return true
  const staging = file + "." + process.pid + ".tmp"
  try {
    await mkdir(path.dirname(file), {recursive: true})
    await writeFile(staging, JSON.stringify(next, null, 2) + "\n", {encoding: "utf8", mode: 0o600})
    await rename(staging, file)
  } catch {
    await rm(staging, {force: true}).catch(() => {})
    log("Model-Coop " + VERSION + " could not update preferences.json; keeping existing settings.")
    return false
  }
  return true
}

export async function syncModelCoop({profile, configDir, dataDir, log = () => {}}) {
  if (typeof profile !== "string" || !profile.trim()) {
    throw new Error("Model-Coop synchronization requires the SciNexus profile path.")
  }
  if (typeof configDir !== "string" || !configDir.trim()) {
    throw new Error("Model-Coop synchronization requires the SciNexus config path.")
  }
  if (typeof dataDir !== "string" || !dataDir.trim()) {
    throw new Error("Model-Coop synchronization requires the SciNexus data path.")
  }
  const found = await findSourceRoot()
  if (!found.root) {
    const reason = found.error ? "source-unreadable" : "source-missing"
    log("Model-Coop " + VERSION + " source was not found; keeping the existing synchronized copy and settings.")
    return {ok: false, reason, version: VERSION}
  }
  const source = found.root
  const packageDestination = path.join(dataDir, "model-coop", VERSION)
  const skillDestination = path.join(dataDir, "installed-skills", "model-coop")
  const skillSource = path.join(source, "skills", "model-coop")
  if (!(await isDirectory(skillSource))) {
    log("Model-Coop " + VERSION + " skill was not found; keeping the existing synchronized copy and settings.")
    return {ok: false, reason: "source-incomplete", version: VERSION}
  }
  try {
    await copyManaged(source, packageDestination)
    await copyManaged(skillSource, skillDestination)
  } catch {
    log("Model-Coop " + VERSION + " source could not be read; keeping the existing synchronized copy and settings.")
    return {ok: false, reason: "source-unreadable", version: VERSION}
  }
  const skillFile = path.join(skillDestination, "SKILL.md")
  let skillSha256
  try {
    skillSha256 = await sha256(skillFile)
  } catch {
    log("Model-Coop " + VERSION + " skill could not be read; keeping existing settings.")
    return {ok: false, reason: "source-incomplete", version: VERSION}
  }
  const manifest = {version: VERSION, source, package: packageDestination, skill: skillFile, skillSha256, syncedAt: new Date().toISOString()}
  await mkdir(dataDir, {recursive: true})
  await writeFile(path.join(dataDir, MANIFEST), JSON.stringify(manifest, null, 2) + "\n", {encoding: "utf8", mode: 0o600})
  try {
    await mergeGlobalRules(path.join(configDir, "AGENTS.md"), globalRules(skillFile, packageDestination))
  } catch {
    log("Model-Coop " + VERSION + " could not update global rules; keeping existing settings.")
    return {ok: false, reason: "config-unreadable", version: VERSION}
  }
  const policyUpdated = await ensureGlobalPolicy(profile, log)
  log("Model-Coop " + VERSION + " synchronized from " + source + ".")
  return {ok: true, version: VERSION, package: packageDestination, skill: skillFile, policyUpdated}
}
