import { readFileSync } from "node:fs"
import path from "node:path"
import { normalizeCatalog, parseRouteIntent } from "./intent.mjs"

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
const hasDisallowedLabel = value => typeof value !== "string" || !value.trim() || /[|｜\r\n]/.test(value)

export function policy(settings, paths, translate) {
  const loadCatalog = () => normalizeCatalog(readSetting(paths.profile, paths.configDir, "models.json", []))
  const catalog = new Map(loadCatalog().map(entry => [entry.id, entry]))
  const maxParallel = limit(settings.maxParallel, 0)
  const maxTasks = limit(settings.maxTasks, 0)
  const budget = Number.isFinite(settings.budget) && settings.budget > 0 ? settings.budget : 0
  const roles = Array.isArray(settings.roles) ? settings.roles : []
  const choices = new Map()
  const lines = []
  const denied = () => new Error(translate("请按可用角色填写“角色名｜标题”。\n", "Use an allowed role in “role | title”.\n") + available)
  const revokedError = () => new Error(translate(
    "本轮用户已撤回该模型路线，不能继续派给它。请改用未被撤回的路线，或先向用户确认。",
    "The user withdrew this model route for this turn. Use a remaining route or ask the user first.",
  ))
  const resumeMismatch = () => new Error(translate(
    "续派必须沿用原角色、模型和档位。",
    "Resume with the original role, model and effort.",
  ))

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
    if (!role || hasDisallowedLabel(role.name)) continue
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

  function excludedSet(value) {
    return new Set(value instanceof Set ? [...value] : Array.isArray(value) ? value : value ? [value] : [])
  }

  function verifiedPrevious(previous) {
    if (!previous || typeof previous !== "object" || hasDisallowedLabel(previous.role)) return
    const entry = catalog.get(previous.modelKey) ?? loadCatalog().find(item => item.id === previous.modelKey)
    if (!entry || previous.provider !== entry.provider || previous.model !== entry.model) return
    const job = resolve({ name: previous.role, effort: previous.effort, description: "" }, previous.modelKey, previous.backup === true, entry)
    if (!job || job.provider !== previous.provider || job.model !== previous.model || job.effort !== previous.effort) return
    return job
  }

  function select(description, previous, excluded) {
    const blocked = excludedSet(excluded)
    const match = /^([^｜|]+)[｜|]\s*([\s\S]*)$/.exec(description ?? "")
    const label = match?.[1].trim()
    const title = (match?.[2] ?? description ?? "").trim()
    if (!title || (!previous && !label)) throw denied()
    if (previous) {
      if (blocked.has(previous.modelKey)) throw revokedError()
      const previousLabel = previous.role + (previous.backup ? " · backup" : "")
      const requested = label ?? previousLabel
      const configured = choices.get(requested)
      if (configured && configured.role === previous.role && configured.provider === previous.provider &&
          configured.model === previous.model && configured.effort === previous.effort &&
          configured.backup === Boolean(previous.backup)) {
        if (blocked.has(configured.modelKey)) throw revokedError()
        return { ...configured, description: title }
      }
      if (!label || label === previousLabel) {
        const restored = verifiedPrevious(previous)
        if (!restored) throw denied()
        if (blocked.has(restored.modelKey)) throw revokedError()
        return { ...restored, description: title }
      }
      if (configured) throw resumeMismatch()
      throw denied()
    }
    const job = choices.get(label)
    if (!job) throw denied()
    if (blocked.has(job.modelKey)) throw revokedError()
    return { ...job, description: title }
  }

  function previousModels(previous) {
    if (!previous || typeof previous !== "object") return []
    const keys = []
    if (Array.isArray(previous.choices)) {
      for (const seat of previous.choices) {
        if (typeof seat?.choice?.modelKey === "string") keys.push(seat.choice.modelKey)
      }
    }
    if (previous.choice?.modelKey) keys.push(previous.choice.modelKey)
    if (previous.modelKey) keys.push(previous.modelKey)
    if (Array.isArray(previous.revoked)) keys.push(...previous.revoked)
    return [...new Set(keys)]
  }

  function headerChoice(model, effort) {
    const current = loadCatalog()
    const key = model.toLowerCase()
    const exact = current.find(item => item.id === model)
    const matches = exact ? [exact] : current.filter(item =>
      item.id.toLowerCase().split("/").at(-1) === key || item.name.toLowerCase() === key)
    if (matches.length !== 1) return
    const role = { name: translate("用户指定", "User choice"), effort: effort === "default" ? "" : effort }
    return resolve(role, matches[0].id, false, matches[0])
  }

  function seatRole(base, entry, effort, multiple) {
    if (!multiple) return base
    const suffix = [entry.id, effort].filter(Boolean).join(" · ").replace(/[|｜\r\n]+/g, " ").trim().slice(0, 180)
    return base + " · " + suffix
  }

  function requested(text, options = {}) {
    if (options.fromUser === false) return
    const parsed = parseRouteIntent(text, loadCatalog())
    if (!parsed || parsed.kind === "none") return
    if (parsed.kind === "invalid") return { invalid: true, reason: parsed.reason }
    if (parsed.kind === "header") {
      const choice = headerChoice(parsed.model, parsed.effort)
      if (!choice) return { invalid: true, reason: "unavailable_route" }
      const seat = { choice, remaining: parsed.count }
      return { choice, choices: [seat], remaining: parsed.count, revoked: [], header: true }
    }
    if (parsed.kind === "withdraw_previous") {
      const revoked = previousModels(options.previous)
      return revoked.length ? { choices: [], remaining: 0, revoked, revokedOnly: true } : undefined
    }
    if (parsed.kind === "withdrawn") {
      return { choices: [], remaining: 0, revoked: parsed.revoked ?? [], revokedOnly: true }
    }
    if (parsed.kind !== "named") return { invalid: true, reason: "invalid_route" }
    const current = new Map(loadCatalog().map(entry => [entry.id, entry]))
    const base = translate("用户指定", "User choice")
    const seats = []
    for (const route of parsed.routes ?? []) {
      const entry = current.get(route.id)
      if (!entry) return { invalid: true, reason: "unknown_model" }
      if (route.effort !== "" && !entry.efforts.includes(route.effort)) return { invalid: true, reason: "unsupported_effort" }
      const name = seatRole(base, entry, route.effort, (parsed.routes?.length ?? 0) > 1)
      const choice = resolve({ name, effort: route.effort ?? "", description: "" }, entry.id, false, entry)
      if (!choice) return { invalid: true, reason: "unavailable_route" }
      const count = Number.isSafeInteger(route.count) && route.count > 0 ? route.count : 1
      seats.push({ choice, remaining: count })
    }
    if (!seats.length) return parsed.revoked?.length ? { choices: [], remaining: 0, revoked: parsed.revoked, revokedOnly: true } : undefined
    const total = seats.reduce((sum, seat) => sum + seat.remaining, 0)
    return {
      choice: seats.length === 1 ? seats[0].choice : undefined,
      choices: seats,
      remaining: total,
      revoked: parsed.revoked ?? [],
      named: true,
    }
  }

  return { available, select, requested, maxParallel, maxTasks, budget }
}
