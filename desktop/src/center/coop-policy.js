export const PRESET_IDS = ["single", "economy", "balanced", "quality", "local", "custom"];

export const DEFAULT_LIMITS = Object.freeze({ maxParallel: 2, maxTasks: 6 });
export const IMPORT_EFFORT_UNRESOLVED = "__unresolved__";
export const IMPORT_EFFORT_CLEAR = "__none__";

const EFFORT_ORDER = new Map([
  ["none", -1],
  ["minimal", 0],
  ["low", 1],
  ["medium", 2],
  ["high", 3],
  ["xhigh", 4],
  ["max", 5],
  ["ultra", 6],
]);

const ROLE_TEXT = {
  general: {
    zh: {
      name: "通用研究子体",
      description: "独立完成检索、分析、执行和写作；不把可独立验收的单元继续外派。",
    },
    en: {
      name: "General research agent",
      description: "Handles research, analysis, implementation, and writing end to end without delegating further.",
    },
  },
  research: {
    zh: {
      name: "调研员",
      description: "检索文献与资料、提取证据并标注来源；只提交可核查的材料。",
    },
    en: {
      name: "Researcher",
      description: "Searches sources, extracts evidence, and records citations; returns verifiable material only.",
    },
  },
  executor: {
    zh: {
      name: "执行者",
      description: "实现代码、运行计算或处理数据；对同一可变文件只保留一个写入者。",
    },
    en: {
      name: "Implementer",
      description: "Writes code, runs calculations, or processes data; one writer per mutable file.",
    },
  },
  reviewer: {
    zh: {
      name: "复核员",
      description: "独立核对事实、计算与实现，优先使用不同模型；不重复执行者的工作。",
    },
    en: {
      name: "Reviewer",
      description: "Independently checks facts, calculations, and implementations with a different model when possible.",
    },
  },
  writer: {
    zh: {
      name: "写作整合",
      description: "把已核验的材料组织为文档或报告；不改写未经验证的结论。",
    },
    en: {
      name: "Synthesizer",
      description: "Turns verified material into documents or reports without inventing unverified conclusions.",
    },
  },
};

const PRESET_ROLE_KINDS = {
  single: ["general"],
  economy: ["research", "executor", "reviewer"],
  balanced: ["research", "executor", "reviewer", "writer"],
  quality: ["research", "executor", "reviewer", "writer"],
  local: ["research", "executor", "reviewer"],
};

const PRESET_NAMES = {
  single: { zh: "单子体", en: "Single agent" },
  economy: { zh: "经济省钱", en: "Economy" },
  balanced: { zh: "均衡分工", en: "Balanced" },
  quality: { zh: "质量优先", en: "Quality first" },
  local: { zh: "仅本地", en: "Local only" },
  custom: { zh: "自定义", en: "Custom" },
};

const PRESET_DESCRIPTIONS = {
  single: {
    zh: "只保留一个通用子体处理整项任务，适合短任务、改写和聚焦阅读。",
    en: "Keeps one general agent for the whole job; suited to short, focused work.",
  },
  economy: {
    zh: "优先识别到的本地与轻量模型，降低档位并收紧并发和任务总数。",
    en: "Prefers detected local and lightweight models, lower effort, and tighter limits.",
  },
  balanced: {
    zh: "调研、执行、复核与写作分工，兼顾能力、独立复核和日常消耗。",
    en: "Splits research, implementation, review, and writing for everyday work.",
  },
  quality: {
    zh: "优先能力更强的模型与高推理档位，并尽量安排不同模型的复核。",
    en: "Prefers stronger models and higher effort, with cross-model review where possible.",
  },
  local: {
    zh: "只使用识别为本地或自托管的已接入模型；找不到时不会冒充本地。",
    en: "Uses only detected local or self-hosted models; never relabels remote models as local.",
  },
  custom: {
    zh: "保留当前角色和上限，自行选择模型、档位、备用模型及高级项。",
    en: "Keeps the current roles and limits so every model, effort, backup, and limit can be edited.",
  },
};

const LOCAL_MODEL_RE =
  /(^|[/\s_.-])(ollama|lmstudio|lm[-_]?studio|llama[-_.]?cpp|llamafile|llama[-_]?file|vllm|sglang|mlx|kobold(?:cpp)?|jan|tabby(?:ml)?|localai|gpt4all|text-generation-webui|openvino|onnx(?:runtime)?|local)(?=$|[/\s_.-])/i;

const CHEAP_MODEL_RE = /\b(mini|nano|micro|lite|flash|haiku|small|tiny|fast|instant|turbo|free|spark)\b/i;
const STRONG_MODEL_RE =
  /\b(opus|sonnet|pro|max|ultra|large|reason(?:er|ing)?|thinking|preview|gpt-5|o[134](?:-|$)|r1|deepseek-r1)\b/i;

function plainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asString(value) {
  return typeof value === "string" ? value : "";
}

function asFiniteNumberOr(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function clonePolicy(policy) {
  return JSON.parse(JSON.stringify(cleanPolicy(policy)));
}

export function cleanRole(role) {
  const source = plainObject(role) ? role : {};
  const cleaned = {
    name: asString(source.name).trim(),
    description: asString(source.description).trim(),
    model: asString(source.model).trim(),
    effort: asString(source.effort).trim(),
  };
  const backup = asString(source.backup).trim();
  if (backup) cleaned.backup = backup;
  return cleaned;
}

export function cleanPolicy(policy) {
  const source = plainObject(policy) ? policy : {};
  const preset = PRESET_IDS.includes(source.preset) ? source.preset : "custom";
  const roles = Array.isArray(source.roles) ? source.roles.map(cleanRole) : [];
  const cleaned = {
    enabled: source.enabled === true,
    preset,
    roles,
    maxParallel: asFiniteNumberOr(source.maxParallel, DEFAULT_LIMITS.maxParallel),
    maxTasks: asFiniteNumberOr(source.maxTasks, DEFAULT_LIMITS.maxTasks),
  };
  if (typeof source.budget === "number" && Number.isFinite(source.budget)) {
    cleaned.budget = source.budget;
  }
  return cleaned;
}

export function policiesEqual(left, right) {
  return JSON.stringify(cleanPolicy(left)) === JSON.stringify(cleanPolicy(right));
}

export function modelById(models, id) {
  if (!id || !Array.isArray(models)) return null;
  return models.find((model) => model && model.id === id) || null;
}

export function normalizeEfforts(model) {
  if (!model || !Array.isArray(model.efforts)) return [];
  return [...new Set(model.efforts.filter((effort) => typeof effort === "string" && effort.trim()).map((effort) => effort.trim()))];
}

export function supportsRoleEffort(model, effort) {
  const levels = normalizeEfforts(model);
  return levels.length ? levels.includes(effort) : !effort;
}

export function effortRank(effort) {
  const key = String(effort || "").toLowerCase();
  return EFFORT_ORDER.has(key) ? EFFORT_ORDER.get(key) : 2.5;
}

export function sortEffortsForModel(model) {
  const efforts = normalizeEfforts(model);
  return efforts
    .map((effort, index) => ({ effort, index, rank: effortRank(effort) }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map((entry) => entry.effort);
}

function importedEffortSelection(model, originalEffort) {
  const wanted = asString(originalEffort).trim();
  if (!model) return { choice: IMPORT_EFFORT_UNRESOLVED, resolved: false };
  const efforts = normalizeEfforts(model);
  if (!efforts.length) {
    return wanted
      ? { choice: IMPORT_EFFORT_UNRESOLVED, resolved: false }
      : { choice: "", resolved: true };
  }
  return wanted && efforts.includes(wanted)
    ? { choice: wanted, resolved: true }
    : { choice: IMPORT_EFFORT_UNRESOLVED, resolved: false };
}

export function importedRoleInitial(role, models = [], fallbackName = "") {
  const source = cleanRole(role);
  const model = modelById(models, source.model);
  const backup = modelById(models, source.backup);
  const effort = importedEffortSelection(model, source.effort);
  return {
    selected: true,
    name: source.name || fallbackName,
    description: source.description,
    originalEffort: source.effort,
    modelChoice: model ? model.id : "",
    backupChoice: backup ? backup.id : "",
    effortChoice: effort.choice,
    effortResolved: effort.resolved,
    droppedModel: Boolean(source.model && !model),
    droppedBackup: Boolean(source.backup && !backup),
  };
}

export function updateImportedRoleModel(item, modelId, models = []) {
  const model = modelById(models, modelId);
  item.modelChoice = model ? model.id : "";
  const effort = importedEffortSelection(model, item.originalEffort);
  item.effortChoice = effort.choice;
  item.effortResolved = effort.resolved;
  return item;
}

export function buildImportedRolePolicy(items, models = [], zh = true, basePolicy = {}, options = {}) {
  const base = cleanPolicy(basePolicy);
  const uncapped = options.uncapped === true;
  const errors = [];
  const roles = [];
  const chosen = Array.isArray(items) ? items.filter((item) => item && item.selected) : [];
  if (!chosen.length) {
    errors.push(zh ? "请至少选择一个要导入的角色。" : "Select at least one role to import.");
  }
  const seenNames = new Set();
  chosen.forEach((item, index) => {
    const name = asString(item.name).trim() || (zh ? `导入角色 ${index + 1}` : `Imported role ${index + 1}`);
    const label = name;
    const nameKey = name.toLocaleLowerCase();
    if (seenNames.has(nameKey)) {
      errors.push(zh ? `角色名称“${name}”重复，请取消其中一个，或导入后再改名。` : `Role name “${name}” is duplicated; deselect one or rename it after import.`);
      return;
    }
    seenNames.add(nameKey);
    const model = modelById(models, item.modelChoice);
    if (!model) {
      errors.push(zh ? `角色“${label}”需要选择当前已接入的主模型。` : `Choose a currently connected primary model for “${label}”.`);
      return;
    }
    const efforts = normalizeEfforts(model);
    const effort = asString(item.effortChoice);
    if (!item.effortResolved || effort === IMPORT_EFFORT_UNRESOLVED) {
      errors.push(
        zh
          ? `角色“${label}”的原推理档位未自动映射，请手动选择适用于“${formatModelLabel(model.id, models)}”的档位。`
          : `The original effort for “${label}” was not mapped automatically. Choose a tier supported by “${formatModelLabel(model.id, models)}”.`,
      );
      return;
    }
    if (!efforts.length) {
      if (effort !== "") {
        errors.push(zh ? `角色“${label}”的模型没有可选档位，请确认清空原档位。` : `The model for “${label}” has no effort tiers; confirm clearing the original tier.`);
        return;
      }
    } else if (!efforts.includes(effort)) {
      errors.push(
        zh
          ? `角色“${label}”的档位“${formatEffort(effort, zh)}”不适用于“${formatModelLabel(model.id, models)}”，请手动选择。`
          : `Effort “${formatEffort(effort, zh)}” is not supported by “${formatModelLabel(model.id, models)}”; choose another tier.`,
      );
      return;
    }
    let backup = "";
    if (asString(item.backupChoice).trim()) {
      const backupModel = modelById(models, item.backupChoice.trim());
      if (!backupModel) {
        errors.push(zh ? `角色“${label}”的备用模型未接入，请清除或重新选择。` : `The backup model for “${label}” is not connected; clear or choose a connected model.`);
        return;
      }
      backup = backupModel.id;
    }
    roles.push(
      cleanRole({
        name,
        description: item.description,
        model: model.id,
        effort,
        backup,
      }),
    );
  });
  const next = {
    ...base,
    enabled: false,
    preset: "custom",
    roles,
    maxParallel: uncapped ? 0 : base.maxParallel,
    maxTasks: uncapped ? 0 : base.maxTasks,
  };
  if (base.budget !== undefined) next.budget = base.budget;
  else delete next.budget;
  const policy = cleanPolicy(next);
  const validation = validatePolicy(policy, models, { zh, modelsLoaded: true });
  return {
    policy,
    roles,
    errors,
    validation,
    canApply: errors.length === 0 && validation.errors.length === 0,
  };
}

export function effortModeForPreset(preset) {
  if (preset === "economy" || preset === "local") return "economy";
  if (preset === "quality") return "quality";
  return "balanced";
}

export function pickEffort(model, mode = "balanced") {
  const sorted = sortEffortsForModel(model);
  if (!sorted.length) return "";
  if (mode === "economy") return sorted[0];
  if (mode === "quality") return sorted[sorted.length - 1];
  const target = 2;
  let best = sorted[0];
  let bestDistance = Math.abs(effortRank(best) - target);
  for (const effort of sorted.slice(1)) {
    const distance = Math.abs(effortRank(effort) - target);
    if (distance < bestDistance || (distance === bestDistance && effortRank(effort) > effortRank(best))) {
      best = effort;
      bestDistance = distance;
    }
  }
  return best;
}

export function isLocalModel(model) {
  if (!model) return false;
  return LOCAL_MODEL_RE.test(`${model.id || ""} ${model.name || ""}`);
}

function providerOf(id) {
  return String(id || "").split("/")[0].toLowerCase();
}

function modelCostScore(model) {
  let score = 0;
  if (isLocalModel(model)) score -= 4;
  if (CHEAP_MODEL_RE.test(`${model.id || ""} ${model.name || ""}`)) score -= 2;
  if (STRONG_MODEL_RE.test(`${model.id || ""} ${model.name || ""}`)) score += 2;
  return score;
}

function modelQualityScore(model) {
  let score = 0;
  if (isLocalModel(model)) score += 0.25;
  if (CHEAP_MODEL_RE.test(`${model.id || ""} ${model.name || ""}`)) score -= 1;
  if (STRONG_MODEL_RE.test(`${model.id || ""} ${model.name || ""}`)) score += 3;
  if (model.tools) score += 1;
  if (model.vision) score += 0.25;
  const efforts = sortEffortsForModel(model);
  if (efforts.length) score += effortRank(efforts[efforts.length - 1]) * 0.3;
  return score;
}

function sortModelsForPreset(models, preset) {
  const list = Array.isArray(models) ? models.filter((model) => model && typeof model.id === "string" && model.id) : [];
  if (preset === "local") return list.filter(isLocalModel);
  if (preset === "economy") {
    return list
      .map((model, index) => ({ model, index, score: modelCostScore(model) }))
      .sort((left, right) => left.score - right.score || left.index - right.index)
      .map((entry) => entry.model);
  }
  if (preset === "quality") {
    return list
      .map((model, index) => ({ model, index, score: modelQualityScore(model) }))
      .sort((left, right) => right.score - left.score || left.index - right.index)
      .map((entry) => entry.model);
  }
  return list
    .map((model, index) => {
      let score = 0;
      if (STRONG_MODEL_RE.test(`${model.id || ""} ${model.name || ""}`)) score += 2;
      if (model.tools) score += 1;
      if (CHEAP_MODEL_RE.test(`${model.id || ""} ${model.name || ""}`)) score -= 0.25;
      return { model, index, score };
    })
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .map((entry) => entry.model);
}

function pickDifferent(order, avoidedIds, preferredProvider = "") {
  const avoided = new Set(avoidedIds.filter(Boolean));
  if (preferredProvider) {
    const otherProvider = order.find((model) => !avoided.has(model.id) && providerOf(model.id) !== preferredProvider);
    if (otherProvider) return otherProvider;
  }
  return order.find((model) => !avoided.has(model.id)) || null;
}

function localizedRole(kind, zh) {
  const text = ROLE_TEXT[kind] || ROLE_TEXT.general;
  return zh ? text.zh : text.en;
}

function makePresetRole(kind, model, effortMode, backupModel, zh) {
  const text = localizedRole(kind, zh);
  const role = {
    name: text.name,
    description: text.description,
    model: model ? model.id : "",
    effort: model ? pickEffort(model, effortMode) : "",
  };
  if (backupModel && backupModel.id && backupModel.id !== role.model && supportsRoleEffort(backupModel, role.effort)) {
    role.backup = backupModel.id;
  }
  return role;
}

function buildLocalizedPreset(preset, models, zh) {
  if (preset === "custom" || !PRESET_ROLE_KINDS[preset]) return null;
  const order = sortModelsForPreset(models, preset);
  if (preset === "local" && !order.length) return null;
  const kinds = PRESET_ROLE_KINDS[preset];
  const effortMode = effortModeForPreset(preset);
  const roles = [];

  if (preset === "single") {
    const primary = order[0] || null;
    const backup = order[1] || null;
    roles.push(makePresetRole("general", primary, effortMode, backup, zh));
  } else if (preset === "economy") {
    const primary = order[0] || null;
    const backup = pickDifferent(order, primary ? [primary.id] : []);
    for (const kind of kinds) {
      roles.push(makePresetRole(kind, primary, effortMode, backup, zh));
    }
  } else if (preset === "local") {
    for (let index = 0; index < kinds.length; index += 1) {
      const primary = order[index % order.length];
      const backup = order.length > 1 ? pickDifferent(order, [primary.id]) : null;
      roles.push(makePresetRole(kinds[index], primary, effortMode, backup, zh));
    }
  } else {
    const top = order[0] || null;
    const second = pickDifferent(order, top ? [top.id] : []);
    const third = pickDifferent(order, [top?.id, second?.id]);
    const independent = top ? pickDifferent(order, [top.id], providerOf(top.id)) : null;
    const backupFor = (primary) => pickDifferent(order, primary ? [primary.id] : [], primary ? providerOf(primary.id) : "");
    let assignments;
    if (preset === "quality") {
      assignments = [
        [second || top, backupFor(second || top)],
        [top, backupFor(top)],
        [independent || second || top, backupFor(independent || second || top)],
        [top, backupFor(top)],
      ];
    } else {
      assignments = [
        [second || top, backupFor(second || top)],
        [top, backupFor(top)],
        [independent || third || second || top, backupFor(independent || third || second || top)],
        [top, backupFor(top)],
      ];
    }
    for (let index = 0; index < kinds.length; index += 1) {
      const assignment = assignments[index] || [top, null];
      roles.push(makePresetRole(kinds[index], assignment[0], effortMode, assignment[1], zh));
    }
  }

  const limits =
    preset === "single"
      ? { maxParallel: 1, maxTasks: 1 }
      : preset === "economy" || preset === "local"
        ? { maxParallel: 1, maxTasks: 4 }
        : preset === "quality"
          ? { maxParallel: 3, maxTasks: 10 }
          : { maxParallel: DEFAULT_LIMITS.maxParallel, maxTasks: DEFAULT_LIMITS.maxTasks };

  return {
    enabled: false,
    preset,
    roles,
    maxParallel: limits.maxParallel,
    maxTasks: limits.maxTasks,
  };
}

export function makeDefaultPolicy(models = [], zh = true) {
  return { ...buildLocalizedPreset("balanced", models, zh), enabled: false };
}

export function normalizePolicy(input, models = [], zh = true, useDefaultWhenMissing = true) {
  if (!plainObject(input)) {
    return useDefaultWhenMissing ? makeDefaultPolicy(models, zh) : cleanPolicy({});
  }
  return cleanPolicy(input);
}

export function applyPreset(policy, preset, models, zh) {
  const current = cleanPolicy(policy);
  if (!PRESET_IDS.includes(preset)) return current;
  if (preset === "custom") {
    const next = clonePolicy(current);
    next.preset = "custom";
    if (!next.roles.length) {
      const first = Array.isArray(models) && models.length ? models[0] : null;
      next.roles = [makePresetRole("general", first, "balanced", null, zh)];
    }
    return next;
  }
  const template = buildLocalizedPreset(preset, models, zh);
  if (!template) return null;
  const next = clonePolicy(template);
  next.enabled = current.enabled;
  return next;
}

function matchesPreset(policy, preset, models, zh) {
  const template = buildLocalizedPreset(preset, models, zh);
  if (!template) return false;
  const candidate = cleanPolicy(policy);
  candidate.preset = template.preset;
  candidate.enabled = template.enabled;
  return JSON.stringify(candidate) === JSON.stringify(cleanPolicy(template));
}

export function syncPresetLabel(policy, models, zh) {
  const next = clonePolicy(policy);
  if (next.preset !== "custom" && matchesPreset(next, next.preset, models, zh)) return next;
  for (const preset of ["single", "economy", "balanced", "quality", "local"]) {
    if (matchesPreset(next, preset, models, zh)) {
      next.preset = preset;
      return next;
    }
  }
  next.preset = "custom";
  return next;
}

export function presetName(preset, zh) {
  const entry = PRESET_NAMES[preset] || PRESET_NAMES.custom;
  return zh ? entry.zh : entry.en;
}

export function presetDescription(preset, zh) {
  const entry = PRESET_DESCRIPTIONS[preset] || PRESET_DESCRIPTIONS.custom;
  return zh ? entry.zh : entry.en;
}

export function presetLimitsLabel(preset, zh) {
  if (preset === "custom") return zh ? "角色、模型与上限全部可改" : "Every role, model, and limit is editable";
  const values =
    preset === "single"
      ? { maxParallel: 1, maxTasks: 1 }
      : preset === "economy" || preset === "local"
        ? { maxParallel: 1, maxTasks: 4 }
        : preset === "quality"
          ? { maxParallel: 3, maxTasks: 10 }
          : { maxParallel: DEFAULT_LIMITS.maxParallel, maxTasks: DEFAULT_LIMITS.maxTasks };
  return zh
    ? `并发 ${values.maxParallel} · 任务 ${values.maxTasks}`
    : `${values.maxParallel} parallel · ${values.maxTasks} tasks`;
}

export function formatModelLabel(id, models) {
  if (!id) return "";
  const model = modelById(models, id);
  if (model && model.name && model.name !== model.id) return `${model.name} (${model.id})`;
  return id;
}

export function formatEffort(effort, zh) {
  if (!effort) return zh ? "无档位" : "No effort tiers";
  const labels = {
    none: { zh: "无档位", en: "None" },
    minimal: { zh: "极低", en: "Minimal" },
    low: { zh: "低", en: "Low" },
    medium: { zh: "中", en: "Medium" },
    high: { zh: "高", en: "High" },
    xhigh: { zh: "超高", en: "Extra high" },
    max: { zh: "最高", en: "Max" },
    ultra: { zh: "极高", en: "Ultra" },
  };
  const label = labels[String(effort).toLowerCase()];
  return label ? (zh ? label.zh : label.en) : effort;
}

export function formatLimit(value, zh) {
  if (value === 0) return zh ? "不额外限制" : "No extra limit";
  return String(value);
}

export function formatBudget(value, zh) {
  if (value === undefined || value === null || value === "") return zh ? "不设置" : "Not set";
  if (typeof value !== "number" || !Number.isFinite(value)) return String(value);
  return Number.isInteger(value) ? `$${value}` : `$${value.toFixed(2)}`;
}

export function modelCapabilities(model, zh) {
  if (!model) return [];
  const labels = [];
  if (model.tools) labels.push(zh ? "工具" : "tools");
  if (model.vision) labels.push(zh ? "视觉" : "vision");
  if (!normalizeEfforts(model).length) labels.push(zh ? "无档位" : "no effort tiers");
  return labels;
}

function pushWarning(warnings, code, level, zh, zhText, enText) {
  warnings.push({ code, level, text: zh ? zhText : enText });
}

export function validatePolicy(policy, models = [], options = {}) {
  const { zh = true, modelsLoaded = true } = options;
  const subject = cleanPolicy(policy);
  const errors = [];
  const warnings = [];

  if (!Number.isSafeInteger(subject.maxParallel) || subject.maxParallel < 0) {
    errors.push(zh ? "最大并发必须是非负整数，且处于可安全处理的范围内。" : "Max parallel must be a non-negative safe integer.");
  }
  if (!Number.isSafeInteger(subject.maxTasks) || subject.maxTasks < 0) {
    errors.push(zh ? "最大任务数必须是非负整数，且处于可安全处理的范围内。" : "Max tasks must be a non-negative safe integer.");
  }
  if (subject.budget !== undefined && (!Number.isFinite(subject.budget) || subject.budget <= 0)) {
    errors.push(zh ? "预算软提醒必须是大于 0 的美元金额；留空表示不设置。" : "The budget reminder must be a positive USD amount; leave it blank to disable it.");
  }
  if (subject.enabled && !subject.roles.length) {
    errors.push(zh ? "启用协作前至少需要配置一个角色。" : "Configure at least one role before enabling cooperation.");
  }

  const seenNames = new Set();
  subject.roles.forEach((role, index) => {
    const roleLabel = role.name || (zh ? `角色 ${index + 1}` : `Role ${index + 1}`);
    const nameKey = role.name.toLocaleLowerCase();
    if (!role.name) {
      errors.push(zh ? `角色 ${index + 1} 缺少名称。` : `Role ${index + 1} needs a name.`);
    } else if (seenNames.has(nameKey)) {
      errors.push(zh ? `角色名称“${role.name}”重复，请使用不同名称。` : `Role name “${role.name}” is duplicated; use unique names.`);
    } else {
      seenNames.add(nameKey);
    }
    if (!role.description) {
      pushWarning(warnings, "role.description", "info", zh, `角色“${roleLabel}”缺少职责说明，分配时容易含糊。`, `Role “${roleLabel}” has no responsibility description.`);
    }
    if (!role.model) {
      if (subject.enabled) {
        errors.push(zh ? `角色“${roleLabel}”尚未选择主模型。` : `Role “${roleLabel}” has no primary model.`);
      } else {
        pushWarning(warnings, "role.model_empty", "info", zh, `角色“${roleLabel}”尚未选择主模型。`, `Role “${roleLabel}” has no primary model yet.`);
      }
      return;
    }
    const model = modelById(models, role.model);
    if (!model) {
      if (modelsLoaded) {
        if (subject.enabled) {
          errors.push(zh ? `角色“${roleLabel}”的模型“${role.model}”未接入，请重新选择。` : `Role “${roleLabel}” uses “${role.model}”, which is not connected.`);
        } else {
          pushWarning(warnings, "role.model_missing", "warning", zh, `角色“${roleLabel}”引用的模型“${role.model}”当前未接入。`, `Role “${roleLabel}” references “${role.model}”, which is not currently connected.`);
        }
      }
    } else {
      const efforts = normalizeEfforts(model);
      if (!efforts.length) {
        if (role.effort !== "") {
          errors.push(zh ? `模型“${formatModelLabel(model.id, models)}”没有可选档位，角色“${roleLabel}”的档位应为空。` : `Model “${formatModelLabel(model.id, models)}” has no effort tiers; role “${roleLabel}” must use an empty effort.`);
        }
      } else if (!role.effort) {
        errors.push(zh ? `请为角色“${roleLabel}”选择推理档位。` : `Choose an effort tier for role “${roleLabel}”.`);
      } else if (!efforts.includes(role.effort)) {
        errors.push(zh ? `角色“${roleLabel}”的档位“${role.effort}”不适用于模型“${formatModelLabel(model.id, models)}”。` : `Effort “${role.effort}” is not supported by “${formatModelLabel(model.id, models)}” for role “${roleLabel}”.`);
      }
    }
    if (role.backup) {
      const backup = modelById(models, role.backup);
      if (!backup && modelsLoaded) {
        if (subject.enabled) {
          errors.push(zh ? `角色“${roleLabel}”的备用模型“${role.backup}”未接入，请重新选择或清除备用模型。` : `Backup model “${role.backup}” for role “${roleLabel}” is not connected.`);
        } else {
          pushWarning(warnings, "role.backup_missing", "warning", zh, `角色“${roleLabel}”的备用模型“${role.backup}”当前未接入。`, `Backup model “${role.backup}” for role “${roleLabel}” is not currently connected.`);
        }
      }
      if (role.backup === role.model) {
        pushWarning(warnings, "role.backup_same", "warning", zh, `角色“${roleLabel}”的备用模型与主模型相同，无法提供有效回退。`, `Role “${roleLabel}” uses the same primary and backup model, so fallback adds no independence.`);
      } else if (backup && !supportsRoleEffort(backup, role.effort)) {
        pushWarning(warnings, "role.backup_effort", "warning", zh, `“${roleLabel}”的备用模型与当前推理档位不匹配，无法用于派发。请换用相同档位的模型或清除备用模型。`, `The backup for “${roleLabel}” cannot run at this effort. Choose a compatible model or clear the backup.`);
      }
    }
  });

  if (modelsLoaded && !models.length) {
    pushWarning(warnings, "models.empty", "warning", zh, "当前没有已接入模型，暂时只能保存关闭状态的草稿，或先到“模型”页接入。", "No models are connected; only a disabled draft can be saved until a model is connected.");
  } else if (!modelsLoaded) {
    pushWarning(warnings, "models.unavailable", "warning", zh, "未能读取已接入模型列表，模型接入与档位兼容性暂未校验。", "The connected model list could not be read, so model and effort compatibility were not checked.");
  }

  if (Number.isSafeInteger(subject.maxParallel)) {
    if (subject.maxParallel === 0) {
      pushWarning(warnings, "concurrency.unlimited", "danger", zh, "最大并发为 0：不额外限制并发，可能同时启动大量子体，快速消耗模型配额与费用。", "Max parallel is 0: concurrency is uncapped and can start many agents at once, consuming quota and budget quickly.");
    } else if (subject.maxParallel >= 6) {
      pushWarning(warnings, "concurrency.high", "danger", zh, `最大并发为 ${subject.maxParallel}：属于高并发，请确认账号速率限制、机器资源和费用承受能力。`, `Max parallel is ${subject.maxParallel}: this is high concurrency; verify rate limits, local resources, and budget.`);
    } else if (subject.maxParallel > 3) {
      pushWarning(warnings, "concurrency.elevated", "warning", zh, `最大并发为 ${subject.maxParallel}：会同时消耗多个模型会话，费用与限流风险高于默认值 2。`, `Max parallel is ${subject.maxParallel}: more concurrent sessions increase cost and rate-limit risk above the default of 2.`);
    }
  }
  if (Number.isSafeInteger(subject.maxTasks)) {
    if (subject.maxTasks === 0) {
      pushWarning(warnings, "tasks.unlimited", "warning", zh, "最大任务数为 0：不额外限制任务总数，预算软提醒无法阻止持续批量调用；建议保留明确上限。", "Max tasks is 0: total tasks are uncapped, and a soft budget reminder cannot stop ongoing batches.");
    } else if (subject.maxTasks > 20) {
      pushWarning(warnings, "tasks.high", "warning", zh, `最大任务数为 ${subject.maxTasks}：批量任务较多，可能产生更多调用与费用。`, `Max tasks is ${subject.maxTasks}: large batches may create many calls and higher cost.`);
    }
  }
  if (
    Number.isSafeInteger(subject.maxParallel) &&
    Number.isSafeInteger(subject.maxTasks) &&
    subject.maxTasks > 0 &&
    subject.maxParallel > subject.maxTasks
  ) {
    pushWarning(warnings, "parallel.gt_tasks", "info", zh, `最大并发 ${subject.maxParallel} 大于最大任务数 ${subject.maxTasks}；实际同时运行数仍受任务总数限制。`, `Max parallel ${subject.maxParallel} exceeds max tasks ${subject.maxTasks}; actual concurrency is still bounded by the task cap.`);
  }
  if (subject.budget !== undefined && Number.isFinite(subject.budget) && subject.budget > 0) {
    pushWarning(warnings, "budget.soft", "info", zh, "费用预算只是美元软提醒，不会硬性拦截调用；硬限制请使用最大任务数。", "The budget is a soft USD reminder, not a hard spending stop; use max tasks as the hard limit.");
    if (subject.budget < 1) {
      pushWarning(warnings, "budget.low", "info", zh, "预算低于 1 美元，提醒可能会较早触发。", "A budget below $1 may trigger early.");
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

function countExtraKeys(object, allowedKeys) {
  if (!plainObject(object)) return 0;
  let count = 0;
  for (const key of Object.keys(object)) {
    if (!allowedKeys.includes(key)) count += 1;
  }
  return count;
}

const CREDENTIAL_KEY_RE = /(api[-_]?key|token|secret|password|passwd|authorization|cookie|credential|headers?|bearer|base[-_]?url|endpoint|proxy|account|username)/i;

function scanExtras(raw, policy) {
  let extras = 0;
  let credentialHint = false;
  if (plainObject(raw) && plainObject(raw.policy)) {
    for (const key of Object.keys(raw)) {
      if (!["format", "version", "policy"].includes(key)) {
        extras += 1;
        if (CREDENTIAL_KEY_RE.test(key)) credentialHint = true;
      }
    }
  }
  extras += countExtraKeys(policy, ["enabled", "preset", "roles", "maxParallel", "maxTasks", "budget"]);
  for (const key of Object.keys(policy || {})) {
    if (CREDENTIAL_KEY_RE.test(key)) credentialHint = true;
  }
  if (Array.isArray(policy?.roles)) {
    for (const role of policy.roles) {
      extras += countExtraKeys(role, ["name", "description", "model", "effort", "backup"]);
      for (const key of Object.keys(role || {})) {
        if (CREDENTIAL_KEY_RE.test(key)) credentialHint = true;
      }
    }
  }
  return { extras, credentialHint };
}

export class ImportPolicyError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ImportPolicyError";
    this.code = code;
  }
}

function parseImportedPolicyObject(rawPolicy, zh) {
  if (!plainObject(rawPolicy)) {
    throw new ImportPolicyError("shape", zh ? "策略文件格式无效：缺少策略对象。" : "Invalid strategy file: the policy object is missing.");
  }
  const fail = (zhText, enText, code = "invalid") => {
    throw new ImportPolicyError(code, zh ? zhText : enText);
  };
  let enabled = false;
  if (rawPolicy.enabled !== undefined) {
    if (typeof rawPolicy.enabled !== "boolean") fail("enabled 必须是布尔值。", "enabled must be a boolean.");
    enabled = rawPolicy.enabled;
  }
  let preset = "custom";
  if (rawPolicy.preset !== undefined) {
    if (typeof rawPolicy.preset !== "string") fail("preset 必须是字符串。", "preset must be a string.");
    preset = PRESET_IDS.includes(rawPolicy.preset) ? rawPolicy.preset : "custom";
  }
  let rawRoles = [];
  if (rawPolicy.roles !== undefined) {
    if (!Array.isArray(rawPolicy.roles)) fail("roles 必须是数组。", "roles must be an array.");
    rawRoles = rawPolicy.roles;
  }
  if (rawRoles.length > 64) fail("角色数量超过 64 个，已拒绝导入。", "The import contains more than 64 roles and was rejected.");
  const roles = rawRoles.map((role, index) => {
    if (!plainObject(role)) fail(`第 ${index + 1} 个角色格式无效。`, `Role ${index + 1} is invalid.`);
    for (const field of ["name", "description", "model", "effort", "backup"]) {
      if (role[field] !== undefined && role[field] !== null && typeof role[field] !== "string") {
        fail(`第 ${index + 1} 个角色的 ${field} 必须是字符串。`, `Field ${field} on role ${index + 1} must be a string.`);
      }
    }
    return cleanRole(role);
  });
  const readLimit = (key, fallback) => {
    if (rawPolicy[key] === undefined) return fallback;
    if (typeof rawPolicy[key] !== "number" || !Number.isSafeInteger(rawPolicy[key]) || rawPolicy[key] < 0) {
      fail(`${key} 必须是非负整数且处于可安全处理范围内。`, `${key} must be a non-negative safe integer.`);
    }
    return rawPolicy[key];
  };
  const maxParallel = readLimit("maxParallel", DEFAULT_LIMITS.maxParallel);
  const maxTasks = readLimit("maxTasks", DEFAULT_LIMITS.maxTasks);
  let budget;
  if (rawPolicy.budget !== undefined && rawPolicy.budget !== null && rawPolicy.budget !== "") {
    if (typeof rawPolicy.budget !== "number" || !Number.isFinite(rawPolicy.budget) || rawPolicy.budget <= 0) {
      fail("budget 必须是大于 0 的数字。", "budget must be a number greater than 0.");
    }
    budget = rawPolicy.budget;
  }
  const policy = { enabled, preset, roles, maxParallel, maxTasks };
  if (budget !== undefined) policy.budget = budget;
  return cleanPolicy(policy);
}

export function parseImportJson(text, zh = true) {
  let raw;
  try {
    raw = JSON.parse(String(text || ""));
  } catch {
    throw new ImportPolicyError("json", zh ? "无法解析 JSON，请选择由本页导出的策略文件。" : "Could not parse JSON. Choose a strategy file exported from this page.");
  }
  if (!plainObject(raw)) {
    throw new ImportPolicyError("shape", zh ? "策略文件顶层必须是一个对象。" : "The strategy file must contain an object at the top level.");
  }
  if (raw.format !== undefined && raw.format !== "openscience.coop-strategy") {
    throw new ImportPolicyError(
      "format",
      zh ? "无法识别的策略文件格式；请选择本页导出的 JSON 策略文件。" : "Unrecognized strategy file format. Choose a JSON strategy exported from this page.",
    );
  }
  if (raw.version !== undefined && raw.version !== 1) {
    throw new ImportPolicyError(
      "version",
      zh ? `不支持策略文件版本 ${String(raw.version)}；当前支持版本 1。` : `Unsupported strategy file version ${String(raw.version)}; version 1 is supported.`,
    );
  }
  let rawPolicy = raw;
  if (Object.hasOwn(raw, "policy")) {
    if (!plainObject(raw.policy)) {
      throw new ImportPolicyError("shape", zh ? "策略文件中的 policy 必须是对象。" : "The policy field in the strategy file must be an object.");
    }
    rawPolicy = raw.policy;
  } else if (Object.hasOwn(raw, "coop")) {
    if (!plainObject(raw.coop)) {
      throw new ImportPolicyError("shape", zh ? "策略文件中的 coop 必须是对象。" : "The coop field in the strategy file must be an object.");
    }
    rawPolicy = raw.coop;
  }
  const policy = parseImportedPolicyObject(rawPolicy, zh);
  const scan = scanExtras(raw, rawPolicy);
  return {
    policy,
    extras: scan.extras,
    credentialHint: scan.credentialHint,
  };
}

export function exportPayload(policy) {
  return {
    format: "openscience.coop-strategy",
    version: 1,
    policy: cleanPolicy(policy),
  };
}

export function exportJson(policy) {
  return `${JSON.stringify(exportPayload(policy), null, 2)}\n`;
}

export function collectPolicyModelIds(policy) {
  const ids = [];
  const seen = new Set();
  const add = (id) => {
    const value = asString(id).trim();
    if (value && !seen.has(value)) {
      seen.add(value);
      ids.push(value);
    }
  };
  for (const role of cleanPolicy(policy).roles) {
    add(role.model);
    if (role.backup) add(role.backup);
  }
  return ids;
}

export function remapImportedPolicy(policy, mapping, models, zh = true, options = {}) {
  const next = cleanPolicy(policy);
  const effortOverrides = plainObject(options.effortOverrides) ? options.effortOverrides : {};
  const mappedValue = (id) => {
    if (!plainObject(mapping) || !Object.hasOwn(mapping, id)) return "";
    return typeof mapping[id] === "string" ? mapping[id].trim() : "";
  };
  const overrideValue = (index) => {
    if (Object.hasOwn(effortOverrides, index)) return effortOverrides[index];
    if (Object.hasOwn(effortOverrides, String(index))) return effortOverrides[String(index)];
    return undefined;
  };
  const notes = [];
  const unresolvedEfforts = [];
  const addNote = (zhText, enText) => {
    const text = zh ? zhText : enText;
    if (!notes.includes(text)) notes.push(text);
  };
  next.roles = next.roles.map((role, index) => {
    const originalPrimary = role.model;
    const originalBackup = role.backup || "";
    let primary = originalPrimary;
    let backup = originalBackup;
    const primaryMapping = originalPrimary ? mappedValue(originalPrimary) : "";
    const backupMapping = originalBackup ? mappedValue(originalBackup) : "";
    if (primaryMapping) {
      primary = primaryMapping;
    }
    if (backupMapping) {
      backup = backupMapping;
    }
    if (primary !== originalPrimary) {
      const model = modelById(models, primary);
      if (model) {
        const efforts = normalizeEfforts(model);
        const supported = (!efforts.length && !role.effort) || efforts.includes(role.effort);
        if (!supported) {
          addNote(
            `${role.name || (zh ? `角色 ${index + 1}` : `Role ${index + 1}`)}：映射后的模型不支持原档位，未自动改写，请手动选择。`,
            `${role.name || `Role ${index + 1}`}: the mapped model does not support the original effort; it was kept unchanged and needs an explicit choice.`,
          );
        }
      }
    }
    role.model = primary;
    if (backup) role.backup = backup;
    else delete role.backup;
    if (role.backup && role.backup === role.model) {
      addNote(`${role.name || (zh ? `角色 ${index + 1}` : `Role ${index + 1}`)}：映射后备用模型与主模型相同，已清除备用模型。`, `${role.name || `Role ${index + 1}`}: backup mapped to the same model as primary and was removed.`);
      delete role.backup;
    }
    const model = modelById(models, role.model);
    if (model) {
      const override = overrideValue(index);
      const efforts = normalizeEfforts(model);
      if (override === IMPORT_EFFORT_CLEAR) {
        if (!efforts.length) role.effort = "";
      } else if (typeof override === "string" && efforts.includes(override)) {
        role.effort = override;
      }
      const supported = (!efforts.length && role.effort === "") || efforts.includes(role.effort);
      if (!supported) {
        unresolvedEfforts.push({
          index,
          name: role.name || (zh ? `角色 ${index + 1}` : `Role ${index + 1}`),
          model: model.id,
          effort: role.effort,
          efforts,
        });
      }
    }
    return cleanRole(role);
  });
  return { policy: cleanPolicy(next), notes, unresolvedEfforts };
}

export function diffPolicies(beforePolicy, afterPolicy, models = [], zh = true) {
  const before = cleanPolicy(beforePolicy);
  const after = cleanPolicy(afterPolicy);
  const diff = [];
  const add = (path, label, oldValue, newValue) => {
    if (oldValue === newValue) return;
    diff.push({ path, label, before: oldValue, after: newValue });
  };
  add(
    "enabled",
    zh ? "协作开关" : "Cooperation",
    before.enabled ? (zh ? "开启" : "On") : zh ? "关闭" : "Off",
    after.enabled ? (zh ? "开启" : "On") : zh ? "关闭" : "Off",
  );
  add(
    "preset",
    zh ? "预设" : "Preset",
    presetName(before.preset, zh),
    presetName(after.preset, zh),
  );
  add(
    "maxParallel",
    zh ? "最大并发" : "Max parallel",
    formatLimit(before.maxParallel, zh),
    formatLimit(after.maxParallel, zh),
  );
  add(
    "maxTasks",
    zh ? "最大任务数" : "Max tasks",
    formatLimit(before.maxTasks, zh),
    formatLimit(after.maxTasks, zh),
  );
  add(
    "budget",
    zh ? "预算软提醒（美元）" : "Soft budget reminder (USD)",
    formatBudget(before.budget, zh),
    formatBudget(after.budget, zh),
  );

  const roleCount = Math.max(before.roles.length, after.roles.length);
  for (let index = 0; index < roleCount; index += 1) {
    const oldRole = before.roles[index];
    const newRole = after.roles[index];
    if (!oldRole && newRole) {
      diff.push({
        path: `roles.${index}`,
        label: zh ? `新增角色「${newRole.name || index + 1}」` : `Added role “${newRole.name || index + 1}”`,
        before: zh ? "未配置" : "Not configured",
        after: `${formatModelLabel(newRole.model, models) || (zh ? "未选模型" : "No model")} · ${formatEffort(newRole.effort, zh)}`,
      });
      continue;
    }
    if (oldRole && !newRole) {
      diff.push({
        path: `roles.${index}`,
        label: zh ? `移除角色「${oldRole.name || index + 1}」` : `Removed role “${oldRole.name || index + 1}”`,
        before: `${formatModelLabel(oldRole.model, models) || (zh ? "未选模型" : "No model")} · ${formatEffort(oldRole.effort, zh)}`,
        after: zh ? "已移除" : "Removed",
      });
      continue;
    }
    const roleName = newRole.name || oldRole.name || (zh ? `角色 ${index + 1}` : `Role ${index + 1}`);
    add(
      `roles.${index}.name`,
      zh ? `角色 ${index + 1} 名称` : `Role ${index + 1} name`,
      oldRole.name || (zh ? "未填写" : "Blank"),
      newRole.name || (zh ? "未填写" : "Blank"),
    );
    add(
      `roles.${index}.description`,
      zh ? `角色「${roleName}」职责` : `Role “${roleName}” responsibility`,
      oldRole.description || (zh ? "未填写" : "Blank"),
      newRole.description || (zh ? "未填写" : "Blank"),
    );
    add(
      `roles.${index}.model`,
      zh ? `角色「${roleName}」主模型` : `Role “${roleName}” primary model`,
      formatModelLabel(oldRole.model, models) || (zh ? "未选择" : "None"),
      formatModelLabel(newRole.model, models) || (zh ? "未选择" : "None"),
    );
    add(
      `roles.${index}.effort`,
      zh ? `角色「${roleName}」推理档位` : `Role “${roleName}” effort`,
      formatEffort(oldRole.effort, zh),
      formatEffort(newRole.effort, zh),
    );
    add(
      `roles.${index}.backup`,
      zh ? `角色「${roleName}」备用模型` : `Role “${roleName}” backup model`,
      formatModelLabel(oldRole.backup, models) || (zh ? "无" : "None"),
      formatModelLabel(newRole.backup, models) || (zh ? "无" : "None"),
    );
  }
  return diff;
}

export function summarizePolicy(policy, models = [], zh = true) {
  const subject = cleanPolicy(policy);
  return {
    enabled: subject.enabled,
    preset: presetName(subject.preset, zh),
    roles: subject.roles.map((role) => ({
      name: role.name || (zh ? "未命名角色" : "Unnamed role"),
      model: formatModelLabel(role.model, models) || (zh ? "未选择" : "None"),
      effort: formatEffort(role.effort, zh),
      backup: formatModelLabel(role.backup, models) || (zh ? "无" : "None"),
    })),
    maxParallel: formatLimit(subject.maxParallel, zh),
    maxTasks: formatLimit(subject.maxTasks, zh),
    budget: formatBudget(subject.budget, zh),
  };
}
