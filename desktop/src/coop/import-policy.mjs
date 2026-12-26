const MAX_ENTRIES = 64
const MAX_NAME_LENGTH = 80
const MAX_DESCRIPTION_LENGTH = 600
const MAX_MODEL_ID_LENGTH = 200
const MAX_EFFORTS = 16

const PRESET_IDS = new Set(["single", "economy", "balanced", "quality", "local", "custom"])
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"])
const EFFORT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/
const PROVIDER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const BAD_ROLE_NAME_RE = /[|｜\r\n]/
const CONTROL_CHAR_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/
const CREDENTIAL_KEY_RE =
  /(?:^|[-_])(api[-_]?key|access[-_]?key|private[-_]?key|client[-_]?secret|secret|auth[-_]?token|access[-_]?token|refresh[-_]?token|id[-_]?token|bearer[-_]?token|token|password|passwd|authorization|cookie|credential|headers?|bearer|base[-_]?url|endpoint|proxy|account|username|ssh[-_]?key|cert(?:ificate)?)(?:$|[-_])/i
const SENSITIVE_TEXT_RE =
  /(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._~+/=-]{16,}|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\b(?:api[-_]?key|access[-_]?token|auth[-_]?token|secret|password|passwd)\s*[:=]\s*["']?[A-Za-z0-9._~+/=-]{6,}|file:\/\/|(?:^|[\s"'(\[=])[A-Za-z]:[\\/]|\\\\[^\\/\s]+\\[^\\/\s]+|(?:^|[\s"'(\[=])\/(?:Users|home|root|etc|var|opt|private)\/)/i

const MODELS_TOP_KEYS = new Set([
  "version",
  "models",
  "provider_active_limits",
  "unlisted_policy",
  "max_work_slots",
])
const MODEL_ENTRY_KEYS = new Set([
  "id",
  "efforts",
  "default",
  "fit",
  "input_modalities",
  "context_window_tokens",
  "planning_window_tokens",
  "max_output_tokens",
  "backend_version",
  "official_source",
  "context_window_scope",
  "max_output_scope",
  "limits_source",
  "longdecode",
  "provider",
  "retired_ids",
])
const LONGDECODE_KEYS = new Set([
  "max_output_tokens",
  "shared_context_window_tokens",
  "scope",
  "bridge_support",
  "used_for_default_budget",
  "official_source",
])
const UNLISTED_POLICY_KEYS = new Set([
  "default_count",
  "requires_explicit_user_fields",
  "count_scope",
  "authorization_key",
])
const POLICY_WRAPPER_KEYS_POLICY = new Set(["format", "version", "policy"])
const POLICY_WRAPPER_KEYS_COOP = new Set(["format", "version", "coop"])
const POLICY_OBJECT_KEYS = new Set(["enabled", "preset", "roles", "maxParallel", "maxTasks", "budget"])
const BARE_POLICY_KEYS = new Set([
  "format",
  "version",
  "enabled",
  "preset",
  "roles",
  "maxParallel",
  "maxTasks",
  "budget",
])
const ROLE_KEYS = new Set(["name", "description", "model", "effort", "backup"])
const AMBIGUOUS = Symbol("ambiguous")

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function hasOnlyKeys(object, allowedKeys) {
  for (const key of Object.keys(object)) {
    if (RESERVED_KEYS.has(key) || !allowedKeys.has(key)) return false
  }
  return true
}

function hasSensitiveText(value) {
  return CONTROL_CHAR_RE.test(value) || SENSITIVE_TEXT_RE.test(value)
}

function isValidModelId(value) {
  if (typeof value !== "string") return false
  const id = value.trim()
  if (id.length < 3 || id.length > MAX_MODEL_ID_LENGTH) return false
  if (CONTROL_CHAR_RE.test(id) || /\s/.test(id) || id.includes("//")) return false
  if (SENSITIVE_TEXT_RE.test(id)) return false
  const slash = id.indexOf("/")
  return slash > 0 && slash < id.length - 1
}

function parseEffortList(value) {
  if (!Array.isArray(value) || value.length > MAX_EFFORTS) return null
  const unique = []
  const seen = new Map()
  for (const item of value) {
    if (typeof item !== "string") return null
    const effort = item.trim()
    if (!EFFORT_PATTERN.test(effort) || RESERVED_KEYS.has(effort.toLowerCase())) return null
    const folded = effort.toLowerCase()
    if (seen.has(folded)) {
      if (seen.get(folded) !== effort) return null
      continue
    }
    seen.set(folded, effort)
    unique.push(effort)
  }
  return unique
}

function effortMatches(available, chosen) {
  if (!available.length) return chosen === ""
  return Boolean(chosen) && available.includes(chosen)
}

function cleanText(value, maxLength) {
  return value.replace(/\s+/g, " ").trim().slice(0, maxLength)
}

function isSafeOptionalString(value, allowEmpty = true) {
  if (value === undefined || value === null) return true
  if (typeof value !== "string") return false
  if (hasSensitiveText(value)) return false
  return allowEmpty || value.trim().length > 0
}

function isOptionalStringArray(value) {
  if (value === undefined) return true
  if (!Array.isArray(value) || value.length > MAX_ENTRIES) return false
  for (const item of value) {
    if (typeof item !== "string" || hasSensitiveText(item)) return false
  }
  return true
}

function isOptionalPositiveInt(value) {
  return value === undefined || value === null || (Number.isSafeInteger(value) && value > 0)
}

function isOptionalNonNegativeInt(value) {
  return value === undefined || value === null || (Number.isSafeInteger(value) && value >= 0)
}

function isValidProviderId(value) {
  if (typeof value !== "string" || value !== value.trim()) return false
  if (!value || value.length > 64) return false
  if (CONTROL_CHAR_RE.test(value) || /\s/.test(value) || value.includes("/") || value.includes("\\")) return false
  if (SENSITIVE_TEXT_RE.test(value)) return false
  return !RESERVED_KEYS.has(value.toLowerCase())
}

function extractExactModelId(item, rawId) {
  if (!isValidProviderId(item.providerId) || typeof item.modelId !== "string") return null
  if (item.modelId !== item.modelId.trim() || !isValidModelId(item.modelId)) return null
  if (rawId !== `${item.providerId}/${item.modelId}`) return null
  return item.modelId
}

function indexConnectedModels(models) {
  const byExact = new Map()
  const byFolded = new Map()
  const byModelIdExact = new Map()
  const byModelIdFolded = new Map()

  function markModelIdAmbiguous(modelId) {
    if (!modelId) return
    const foldedModelId = modelId.toLowerCase()
    const existing = byModelIdFolded.get(foldedModelId)
    if (existing && existing !== AMBIGUOUS) {
      byModelIdExact.set(existing.modelId, AMBIGUOUS)
    }
    byModelIdFolded.set(foldedModelId, AMBIGUOUS)
    byModelIdExact.set(modelId, AMBIGUOUS)
  }

  function registerModelId(modelId, entry) {
    if (!modelId) return
    const foldedModelId = modelId.toLowerCase()
    if (byModelIdFolded.has(foldedModelId)) {
      markModelIdAmbiguous(modelId)
      return
    }
    byModelIdFolded.set(foldedModelId, entry)
    byModelIdExact.set(modelId, entry)
  }

  for (const item of models) {
    if (!isPlainObject(item)) continue
    if (Object.keys(item).some((key) => RESERVED_KEYS.has(key))) continue
    if (!isValidModelId(item.id)) continue
    const rawId = item.id
    const id = item.id.trim()
    const folded = id.toLowerCase()
    const modelId = rawId === id ? extractExactModelId(item, rawId) : null
    if (byFolded.has(folded)) {
      const existing = byFolded.get(folded)
      if (existing && existing !== AMBIGUOUS) {
        byExact.set(existing.id, AMBIGUOUS)
        markModelIdAmbiguous(existing.modelId)
      }
      byFolded.set(folded, AMBIGUOUS)
      byExact.set(id, AMBIGUOUS)
      markModelIdAmbiguous(modelId)
      continue
    }
    if (item.efforts !== undefined && !Array.isArray(item.efforts)) {
      byFolded.set(folded, AMBIGUOUS)
      byExact.set(id, AMBIGUOUS)
      markModelIdAmbiguous(modelId)
      continue
    }
    const efforts = item.efforts === undefined ? [] : parseEffortList(item.efforts)
    if (efforts === null) {
      byFolded.set(folded, AMBIGUOUS)
      byExact.set(id, AMBIGUOUS)
      markModelIdAmbiguous(modelId)
      continue
    }
    const rawName = typeof item.name === "string" ? item.name : ""
    const entry = { id, name: rawName, efforts, modelId }
    byFolded.set(folded, entry)
    byExact.set(id, entry)
    registerModelId(modelId, entry)
  }
  return {
    lookupExact(id) {
      if (!byExact.has(id)) return null
      const entry = byExact.get(id)
      return entry === AMBIGUOUS ? null : entry
    },
    lookupForCatalog(id) {
      if (byExact.has(id)) {
        const entry = byExact.get(id)
        return entry === AMBIGUOUS ? null : entry
      }
      if (!byModelIdExact.has(id)) return null
      const entry = byModelIdExact.get(id)
      return entry === AMBIGUOUS ? null : entry
    },
  }
}

function invalid() {
  return { ok: false, code: "invalid", roles: [], skipped: 0 }
}

function finish(roles, skipped) {
  if (!roles.length) return { ok: false, code: "unmatched", roles: [], skipped }
  return { ok: true, roles, skipped }
}

function validateLongdecode(value) {
  if (value === undefined) return true
  if (!isPlainObject(value) || !hasOnlyKeys(value, LONGDECODE_KEYS)) return false
  if (!isOptionalPositiveInt(value.max_output_tokens)) return false
  if (!isOptionalPositiveInt(value.shared_context_window_tokens)) return false
  if (!isSafeOptionalString(value.scope)) return false
  if (!isSafeOptionalString(value.bridge_support)) return false
  if (!isSafeOptionalString(value.official_source)) return false
  if (value.used_for_default_budget !== undefined && typeof value.used_for_default_budget !== "boolean") return false
  return true
}

function validateModelsHeader(data) {
  if (!hasOnlyKeys(data, MODELS_TOP_KEYS)) return false
  if (data.version !== undefined) {
    if (typeof data.version !== "string" || hasSensitiveText(data.version) || !SEMVER_PATTERN.test(data.version.trim())) {
      return false
    }
  }
  if (!isOptionalNonNegativeInt(data.max_work_slots)) return false
  if (data.provider_active_limits !== undefined) {
    if (!isPlainObject(data.provider_active_limits)) return false
    for (const [key, limit] of Object.entries(data.provider_active_limits)) {
      if (RESERVED_KEYS.has(key) || !PROVIDER_PATTERN.test(key) || CREDENTIAL_KEY_RE.test(key)) return false
      if (!isOptionalNonNegativeInt(limit)) return false
      if (key.toLowerCase() === "external" && limit !== 0) return false
    }
  }
  if (data.unlisted_policy !== undefined) {
    const unlisted = data.unlisted_policy
    if (!isPlainObject(unlisted) || !hasOnlyKeys(unlisted, UNLISTED_POLICY_KEYS)) return false
    if (unlisted.default_count !== undefined && unlisted.default_count !== 0) return false
    if (!isOptionalStringArray(unlisted.requires_explicit_user_fields)) return false
    if (!isSafeOptionalString(unlisted.count_scope)) return false
    if (!isSafeOptionalString(unlisted.authorization_key)) return false
  }
  return Array.isArray(data.models) && data.models.length <= MAX_ENTRIES
}

function uniqueRoleName(connected, usedNames, isEn, index) {
  const cleaned =
    connected.name && !hasSensitiveText(connected.name)
      ? cleanText(connected.name.replace(/[|｜]/g, " "), MAX_NAME_LENGTH)
      : ""
  const fallback = connected.id.replace(/[|｜]/g, " ").slice(0, MAX_NAME_LENGTH)
  const candidates = [cleaned, fallback, `${cleaned || (isEn ? "Role" : "角色")} (${connected.id})`]
  for (const candidate of candidates) {
    const trimmed = candidate.trim().slice(0, MAX_NAME_LENGTH)
    if (!trimmed || BAD_ROLE_NAME_RE.test(trimmed)) continue
    const key = trimmed.toLocaleLowerCase()
    if (!usedNames.has(key)) {
      usedNames.add(key)
      return trimmed
    }
  }
  const numbered = `${isEn ? "Role" : "角色"} ${index + 1}`
  usedNames.add(numbered.toLocaleLowerCase())
  return numbered
}

function importModelsCatalog(data, catalog, isEn) {
  if (!validateModelsHeader(data)) return invalid()
  const parsedEntries = []
  const idCounts = new Map()
  for (const item of data.models) {
    if (!isPlainObject(item) || !hasOnlyKeys(item, MODEL_ENTRY_KEYS)) return invalid()
    if (typeof item.id !== "string" || hasSensitiveText(item.id)) return invalid()
    const efforts = parseEffortList(item.efforts)
    if (efforts === null) return invalid()
    if (item.default !== undefined && item.default !== null && typeof item.default !== "string") return invalid()
    if (!isSafeOptionalString(item.fit)) return invalid()
    if (!isOptionalStringArray(item.input_modalities)) return invalid()
    if (!isOptionalPositiveInt(item.context_window_tokens)) return invalid()
    if (!isOptionalPositiveInt(item.planning_window_tokens)) return invalid()
    if (!isOptionalPositiveInt(item.max_output_tokens)) return invalid()
    if (!isSafeOptionalString(item.backend_version)) return invalid()
    if (!isSafeOptionalString(item.official_source)) return invalid()
    if (!isSafeOptionalString(item.context_window_scope)) return invalid()
    if (!isSafeOptionalString(item.max_output_scope)) return invalid()
    if (!isSafeOptionalString(item.limits_source)) return invalid()
    if (!validateLongdecode(item.longdecode)) return invalid()
    if (!isSafeOptionalString(item.provider)) return invalid()
    if (!isOptionalStringArray(item.retired_ids)) return invalid()

    const id = item.id.trim()
    const folded = id.toLowerCase()
    idCounts.set(folded, (idCounts.get(folded) || 0) + 1)
    const rawDefault = typeof item.default === "string" ? item.default.trim() : null
    const description = typeof item.fit === "string" ? cleanText(item.fit, MAX_DESCRIPTION_LENGTH) : ""
    parsedEntries.push({ id, folded, efforts, rawDefault, description })
  }

  const candidates = []
  const resolvedCounts = new Map()
  let skipped = 0
  parsedEntries.forEach((entry, index) => {
    if (idCounts.get(entry.folded) > 1 || !isValidModelId(entry.id)) {
      skipped += 1
      return
    }
    const connected = catalog.lookupForCatalog(entry.id)
    if (!connected) {
      skipped += 1
      return
    }
    let chosenEffort
    if (entry.rawDefault !== null) chosenEffort = entry.rawDefault
    else if (entry.efforts.length === 0) chosenEffort = ""
    else if (entry.efforts.length === 1) chosenEffort = entry.efforts[0]
    else {
      skipped += 1
      return
    }
    if (!effortMatches(entry.efforts, chosenEffort) || !effortMatches(connected.efforts, chosenEffort)) {
      skipped += 1
      return
    }
    resolvedCounts.set(connected.id, (resolvedCounts.get(connected.id) || 0) + 1)
    candidates.push({ entry, connected, chosenEffort, index })
  })

  const roles = []
  const usedNames = new Set()
  for (const { entry, connected, chosenEffort, index } of candidates) {
    if (resolvedCounts.get(connected.id) > 1) {
      skipped += 1
      continue
    }
    roles.push({
      name: uniqueRoleName(connected, usedNames, isEn, index),
      description: entry.description,
      model: connected.id,
      effort: chosenEffort,
      backup: "",
    })
  }
  return finish(roles, skipped)
}

function extractPolicyObject(data) {
  const hasPolicy = Object.hasOwn(data, "policy")
  const hasCoop = Object.hasOwn(data, "coop")
  if (hasPolicy && hasCoop) return null
  if (data.format !== undefined && data.format !== "openscience.coop-strategy") return null
  if (data.version !== undefined && data.version !== 1) return null
  if (hasPolicy) {
    if (!hasOnlyKeys(data, POLICY_WRAPPER_KEYS_POLICY) || !isPlainObject(data.policy)) return null
    if (!hasOnlyKeys(data.policy, POLICY_OBJECT_KEYS)) return null
    return data.policy
  }
  if (hasCoop) {
    if (!hasOnlyKeys(data, POLICY_WRAPPER_KEYS_COOP) || !isPlainObject(data.coop)) return null
    if (!hasOnlyKeys(data.coop, POLICY_OBJECT_KEYS)) return null
    return data.coop
  }
  if (!hasOnlyKeys(data, BARE_POLICY_KEYS) || !Object.hasOwn(data, "roles")) return null
  return data
}

function importSavedPolicy(data, catalog) {
  const rawPolicy = extractPolicyObject(data)
  if (!rawPolicy) return invalid()
  if (rawPolicy.enabled !== undefined && typeof rawPolicy.enabled !== "boolean") return invalid()
  if (rawPolicy.preset !== undefined && (typeof rawPolicy.preset !== "string" || !PRESET_IDS.has(rawPolicy.preset))) {
    return invalid()
  }
  for (const key of ["maxParallel", "maxTasks"]) {
    if (rawPolicy[key] !== undefined && (!Number.isSafeInteger(rawPolicy[key]) || rawPolicy[key] < 0)) {
      return invalid()
    }
  }
  if (rawPolicy.budget !== undefined && rawPolicy.budget !== null && rawPolicy.budget !== "") {
    if (typeof rawPolicy.budget !== "number" || !Number.isFinite(rawPolicy.budget) || rawPolicy.budget <= 0) {
      return invalid()
    }
  }
  if (!Array.isArray(rawPolicy.roles) || rawPolicy.roles.length > MAX_ENTRIES) return invalid()

  const parsedRoles = []
  const nameCounts = new Map()
  for (const role of rawPolicy.roles) {
    if (!isPlainObject(role) || !hasOnlyKeys(role, ROLE_KEYS)) return invalid()
    for (const field of ["name", "description", "model", "effort", "backup"]) {
      if (role[field] !== undefined && role[field] !== null && typeof role[field] !== "string") {
        return invalid()
      }
      if (typeof role[field] === "string" && hasSensitiveText(role[field])) return invalid()
    }
    const name = typeof role.name === "string" ? role.name.trim() : ""
    if (!name || name.length > MAX_NAME_LENGTH || BAD_ROLE_NAME_RE.test(name)) return invalid()
    const description = typeof role.description === "string" ? cleanText(role.description, MAX_DESCRIPTION_LENGTH) : ""
    const model = typeof role.model === "string" ? role.model.trim() : ""
    const effort = typeof role.effort === "string" ? role.effort.trim() : ""
    const backup = typeof role.backup === "string" ? role.backup.trim() : ""
    const nameKey = name.toLocaleLowerCase()
    nameCounts.set(nameKey, (nameCounts.get(nameKey) || 0) + 1)
    parsedRoles.push({ name, nameKey, description, model, effort, backup })
  }

  const roles = []
  let skipped = 0
  for (const role of parsedRoles) {
    if (nameCounts.get(role.nameKey) > 1 || !isValidModelId(role.model)) {
      skipped += 1
      continue
    }
    const connected = catalog.lookupExact(role.model)
    if (!connected || !effortMatches(connected.efforts, role.effort)) {
      skipped += 1
      continue
    }
    let backup = ""
    if (role.backup && isValidModelId(role.backup) && role.backup !== connected.id) {
      const backupModel = catalog.lookupExact(role.backup)
      if (backupModel && effortMatches(backupModel.efforts, role.effort)) backup = backupModel.id
    }
    roles.push({
      name: role.name,
      description: role.description,
      model: connected.id,
      effort: role.effort,
      backup,
    })
  }
  return finish(roles, skipped)
}

export function importPolicy(data, models, language = "zh") {
  if (!isPlainObject(data) || !Array.isArray(models)) return invalid()
  if (Object.keys(data).some((key) => RESERVED_KEYS.has(key))) return invalid()
  const isEn = language === "en"
  const catalog = indexConnectedModels(models)
  const hasModels = Object.hasOwn(data, "models")
  const hasPolicyShape =
    Object.hasOwn(data, "format") ||
    Object.hasOwn(data, "policy") ||
    Object.hasOwn(data, "coop") ||
    Object.hasOwn(data, "roles")
  if (hasModels && hasPolicyShape) return invalid()
  if (hasModels) return importModelsCatalog(data, catalog, isEn)
  if (hasPolicyShape) return importSavedPolicy(data, catalog)
  return invalid()
}
