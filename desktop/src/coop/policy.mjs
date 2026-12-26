import { readFileSync } from "node:fs"
import path from "node:path"

function readSetting(profile, configDir, file, fallback) {
  for (const folder of [profile, configDir]) {
    try {
      return JSON.parse(readFileSync(path.join(folder, file), "utf8").replace(/^\uFEFF/, ""))
    } catch (error) {
      if (error.code !== "ENOENT") throw error
    }
  }
  return fallback
}

export const preferences = (profile, configDir) => readSetting(profile, configDir, "preferences.json", {})

export function projectPolicy(prefs, context) {
  const overrides = Object.entries(prefs.projectCoop ?? {})
  for (const directory of [context.directory, context.worktree, context.project?.worktree]) {
    if (!directory || !path.isAbsolute(directory)) continue
    const found = overrides.find(([key]) => path.isAbsolute(key) && path.relative(key, directory) === "")
    if (found) return found[1]
  }
  return prefs.coop
}

const limit = (value, fallback) => Number.isSafeInteger(value) && value >= 0 ? value : fallback
const combination = item => item.modelKey + (item.effort ? " · " + item.effort : "")

export function policy(settings, paths, translate) {
  const models = readSetting(paths.profile, paths.configDir, "models.json", [])
  const catalog = new Map((Array.isArray(models) ? models : []).filter(model => model?.id).map(model => [model.id, model]))
  const maxParallel = limit(settings.maxParallel, 0)
  const maxTasks = limit(settings.maxTasks, 0)
  const budget = Number.isFinite(settings.budget) && settings.budget > 0 ? settings.budget : 0
  const roles = Array.isArray(settings.roles) ? settings.roles : []
  const choices = new Map()
  const lines = []

  function resolve(role, modelKey, backup, entry = catalog.get(modelKey)) {
    if (typeof modelKey !== "string") return
    const slash = modelKey.indexOf("/")
    if (!entry || !Array.isArray(entry.efforts) || slash < 1 || slash === modelKey.length - 1) return
    const effort = role.effort
    if (typeof effort !== "string" || (entry.efforts.length ? !effort || !entry.efforts.includes(effort) : effort !== "")) return
    return {
      role: role.name.trim(), backup, modelKey, provider: modelKey.slice(0, slash), model: modelKey.slice(slash + 1),
      modelShort: entry.name || modelKey, effort, brief: role.description || "",
    }
  }

  function add(key, item) {
    const prior = choices.get(key)
    if (!choices.has(key)) choices.set(key, item)
    else if (!prior || prior.role !== item.role || combination(prior) !== combination(item)) choices.set(key, null)
  }

  for (const role of roles) {
    if (!role || typeof role.name !== "string" || !role.name.trim() || /[|｜\r\n]/.test(role.name)) continue
    const primary = resolve(role, role.model, false)
    const backup = role.backup && role.backup !== role.model ? resolve(role, role.backup, true) : undefined
    for (const option of [primary, backup]) {
      if (!option) continue
      const label = option.role + (option.backup ? " · backup" : "")
      add(label, option)
      add(combination(option), option)
      lines.push([label, combination(option), option.brief].filter(Boolean).join(" — "))
    }
  }
  const available = lines.length ? lines.join("\n") : translate(
    "没有可派发角色。请自行完成，或请用户检查协作策略、已接入模型及档位。",
    "No available roles. Work directly or ask the user to check the policy, connected models and effort levels.")
  const denied = () => new Error(translate("请按可用角色填写“角色名｜标题”。\n", "Use an allowed role in “role | title”.\n") + available)
  function select(description, previous) {
    const match = /^([^｜|]+)[｜|]\s*([\s\S]*)$/.exec(description ?? "")
    const label = match?.[1].trim()
    const title = (match?.[2] ?? description ?? "").trim()
    if (!title || (!previous && !label)) throw denied()
    const job = choices.get(label ?? previous?.role + (previous?.backup ? " · backup" : ""))
    if (!job) throw denied()
    if (previous && (previous.role !== job.role || previous.provider !== job.provider ||
        previous.model !== job.model || previous.effort !== job.effort)) {
      throw new Error(translate("续派必须沿用原角色、模型和档位。", "Resume with the original role, model and effort."))
    }
    return { ...job, description: title }
  }
  function requested(text) {
    if (!/^\[MC model=/.test(text)) return
    const header = /^\[MC model=([^\s|\]｜]+) effort=([\w.-]+) count=([1-9]\d*)\]\r?\n(?=\s*\S)/u.exec(text)
    if (!header || !Number.isSafeInteger(Number(header[3]))) return {invalid: true}
    const current = readSetting(paths.profile, paths.configDir, "models.json", [])
    const key = header[1].toLowerCase()
    const entries = (Array.isArray(current) ? current : []).filter(item => typeof item?.id === "string")
    const exact = entries.find(item => item.id === header[1])
    const matches = exact ? [exact] : entries.filter(item =>
      item.id.toLowerCase().split("/").at(-1) === key || item.name?.toLowerCase() === key)
    if (matches.length !== 1) return {invalid: true}
    const role = {name: translate("用户指定", "User choice"), effort: header[2] === "default" ? "" : header[2]}
    const choice = resolve(role, matches[0].id, false, matches[0])
    if (!choice) return {invalid: true}
    return {choice, remaining: Number(header[3])}
  }
  return { available, select, requested, maxParallel, maxTasks, budget }
}
