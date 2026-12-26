import {
  applyPreset,
  cleanPolicy,
  clonePolicy,
  diffPolicies,
  effortModeForPreset,
  formatEffort,
  formatLimit,
  formatModelLabel,
  isLocalModel,
  modelById,
  normalizeEfforts,
  pickEffort,
  presetName,
  sortEffortsForModel,
  validatePolicy,
} from "./coop-policy.js";

const ROLE_ALIASES = {
  general: [
    "通用研究子体",
    "通用子体",
    "通用助手",
    "通用代理",
    "general research agent",
    "general researcher",
    "general agent",
    "generalist",
    "通用",
  ],
  research: [
    "调研员",
    "研究员",
    "研究者",
    "文献员",
    "检索员",
    "资料员",
    "research agent",
    "researcher",
    "research",
    "literature search",
    "literature",
    "search specialist",
    "explorer",
    "调研",
    "检索",
    "文献",
  ],
  executor: [
    "执行者",
    "执行员",
    "实现者",
    "工程师",
    "程序员",
    "编码员",
    "计算员",
    "builder",
    "implementer",
    "executor",
    "coder",
    "developer",
    "engineer",
    "programmer",
    "implementation",
    "coding",
    "编程",
    "编码",
    "执行",
    "实现",
    "开发",
  ],
  reviewer: [
    "复核员",
    "审稿人",
    "审稿员",
    "审查员",
    "审核员",
    "检查员",
    "验证者",
    "验证员",
    "质量检查",
    "质检员",
    "reviewer agent",
    "reviewer",
    "verifier",
    "auditor",
    "quality check",
    "review",
    "verify",
    "audit",
    "qa",
    "复核",
    "审稿",
    "审查",
    "审核",
    "验证",
    "质检",
  ],
  writer: [
    "写作整合",
    "写作员",
    "写作者",
    "整合者",
    "撰写者",
    "文档员",
    "报告员",
    "report writer",
    "writer",
    "synthesizer",
    "integrator",
    "reporter",
    "documentation",
    "写作",
    "整合",
    "撰写",
    "汇总",
  ],
};

const PRESET_PATTERNS = {
  single: [
    /单模型|单一模型|单个模型|只用一个模型|一个通用子体|single[ -]?model|solo[ -]?model|single agent/gi,
  ],
  economy: [
    /省钱|省点钱|节省(?:费用|成本|开销)?|低成本|成本优先|经济(?:模式|预设)?|便宜(?:模式|预设)?|economy|cost[ -]?sav(?:ing|e)?|save money|budget[ -]?friendly|cheap(?:est)?/gi,
  ],
  balanced: [/均衡(?:模式|预设|分工)?|平衡(?:模式|预设|分工)?|\bbalanced?\b/gi],
  quality: [
    /高质量(?:模式|预设)?|质量优先|质量模式|最高质量|质量第一|最强(?:模式|预设)?|high[ -]?quality|best[ -]?quality|quality[ -]?first|\bquality\b|\bpremium\b/gi,
  ],
  local: [
    /(?:只用|仅用|仅使用|全部用|都用|使用|改用|切到|切换到|设为|设置为)?本地(?:模型|模式|优先|预设)/gi,
    /(?:只用|仅用|仅使用|全部用|都用)\s*本地/gi,
    /离线(?:模式|运行|预设)?/gi,
    /\b(?:local[ -]?(?:models?|mode|only|preset)|offline)\b/gi,
  ],
  custom: [/自定义(?:模式|预设)?|\bcustom(?:[ -]?preset)?\b/gi],
};

const TOGGLE_CONTEXT_RE =
  /协作|协同|coop|cooperat|模式|预设|省钱|经济|均衡|平衡|高质量|质量优先|本地|单模型|自定义|economy|balanced|quality|local|single|custom/i;

const DISALLOWED_RE =
  /(?:购买|充值|订阅|下单|支付|安装(?:插件|技能|软件|模型|程序)|登录(?:账号|账户)?|注册账号|调用(?:付费|外部)?模型|测试付费模型|执行付费|运行付费)|(?:purchase|buy now|subscribe|checkout|pay now|install (?:a |an )?(?:plugin|skill|model|app)|log ?in|sign up|call (?:a )?paid model|invoke (?:a )?paid model|run paid)/gi;
const NEGATION_RE = /(?:不要|不用|无需|不用|禁止|不能|请勿|别|不|don't|do not|never|without)\s*$/i;

const COUNT_TOKEN = "-?\\d+(?:\\.\\d+)?|[零〇一二两三四五六七八九十百]+";
const UNSET_WORDS = /^(?:不限|无限制|无限|不限制|清除|取消|关闭|无|留空)$/i;

function plainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function aliasRegex(alias) {
  const escaped = escapeRegex(String(alias).trim().toLowerCase()).replace(/\s+/g, "\\s+");
  const asciiOnly = /^[a-z0-9\s._-]+$/i.test(alias);
  return asciiOnly ? new RegExp(`(?<![a-z0-9_])(?:${escaped})(?![a-z0-9_])`, "gi") : new RegExp(escaped, "gi");
}

function modelValueRegex(value) {
  const escaped = escapeRegex(String(value).trim().toLowerCase()).replace(/\s+/g, "\\s+");
  return new RegExp(`(?<![a-z0-9_.-])(?:${escaped})(?![a-z0-9_-]|\\.[a-z0-9])`, "gi");
}

function classifyRole(role) {
  const name = String(role?.name || "").toLowerCase();
  const description = String(role?.description || "").toLowerCase();
  if (!name.trim() && !description.trim()) return null;
  for (const kind of ["general", "research", "executor", "reviewer", "writer"]) {
    for (const alias of ROLE_ALIASES[kind]) {
      if (aliasRegex(alias).test(name)) return kind;
    }
  }
  for (const kind of ["general", "research", "reviewer", "writer", "executor"]) {
    for (const alias of ROLE_ALIASES[kind]) {
      if (aliasRegex(alias).test(description)) return kind;
    }
  }
  return null;
}

function roleAliases(role) {
  const aliases = new Set();
  const name = String(role?.name || "").trim();
  if (name) aliases.add(name);
  const kind = classifyRole(role);
  if (kind) {
    for (const alias of ROLE_ALIASES[kind]) aliases.add(alias);
  }
  return [...aliases].filter((alias) => alias.trim().length >= 1);
}

function spansOverlap(left, right) {
  return left.start < right.end && left.end > right.start;
}

function findRoleMentions(text, roles, zh, excludedSpans = []) {
  const candidates = [];
  const kindsByRole = roles.map((role) => classifyRole(role));
  roles.forEach((role, roleIndex) => {
    const exactName = String(role?.name || "").trim();
    const kind = kindsByRole[roleIndex];
    const seen = new Set();
    const pushAlias = (alias, literal) => {
      const key = alias.trim().toLowerCase();
      if (!key || seen.has(`${literal ? "L" : "K"}:${key}`)) return;
      seen.add(`${literal ? "L" : "K"}:${key}`);
      const regex = aliasRegex(alias);
      let match;
      while ((match = regex.exec(text))) {
        if (!match[0]) break;
        candidates.push({
          start: match.index,
          end: match.index + match[0].length,
          alias: match[0],
          roleIndex,
          kind,
          literal,
        });
      }
    };
    if (exactName) pushAlias(exactName, true);
    if (kind) {
      for (const alias of ROLE_ALIASES[kind]) pushAlias(alias, false);
    }
  });
  candidates.sort(
    (left, right) =>
      right.end - right.start - (left.end - left.start) ||
      Number(right.literal) - Number(left.literal) ||
      left.start - right.start,
  );
  const kept = [];
  for (const candidate of candidates) {
    if (kept.some((entry) => candidate.start < entry.end && candidate.end > entry.start)) continue;
    if (excludedSpans.some((span) => spansOverlap(candidate, span))) continue;
    kept.push(candidate);
  }
  kept.sort((left, right) => left.start - right.start);
  const ambiguous = [];
  const mentions = kept.map((entry) => {
    if (entry.literal) return { ...entry, resolvedRoleIndex: entry.roleIndex, ambiguous: false };
    const matches = kindsByRole
      .map((kind, index) => (kind === entry.kind ? index : -1))
      .filter((index) => index >= 0);
    if (matches.length === 1) {
      return { ...entry, resolvedRoleIndex: matches[0], ambiguous: false };
    }
    const message = zh
      ? `角色称呼“${entry.alias}”对应多个角色，请直接使用具体角色名称。`
      : `“${entry.alias}” matches multiple roles; use the exact role name.`;
    ambiguous.push(message);
    return { ...entry, resolvedRoleIndex: null, ambiguous: true };
  });
  return { mentions, ambiguous };
}

function findModelMentions(text, models) {
  const candidates = [];
  for (const model of Array.isArray(models) ? models : []) {
    if (!model || typeof model.id !== "string" || !model.id) continue;
    const values = new Set();
    const addValue = (value) => {
      const trimmed = String(value || "").trim();
      if (trimmed) values.add(trimmed.toLowerCase());
    };
    addValue(model.id);
    addValue(model.name);
    const slash = model.id.indexOf("/");
    if (slash >= 0 && slash < model.id.length - 1) addValue(model.id.slice(slash + 1));
    for (const value of values) {
      const regex = modelValueRegex(value);
      let match;
      while ((match = regex.exec(text))) {
        if (!match[0]) break;
        candidates.push({
          start: match.index,
          end: match.index + match[0].length,
          id: model.id,
          text: match[0],
        });
      }
    }
  }
  candidates.sort((left, right) => right.end - right.start - (left.end - left.start) || left.start - right.start);
  const kept = [];
  for (const candidate of candidates) {
    if (kept.some((entry) => candidate.start < entry.end && candidate.end > entry.start)) continue;
    kept.push(candidate);
  }
  kept.sort((left, right) => left.start - right.start);
  const grouped = [];
  for (const candidate of kept) {
    const existing = grouped.find((entry) => entry.start === candidate.start && entry.end === candidate.end);
    if (existing) {
      if (!existing.ids.includes(candidate.id)) existing.ids.push(candidate.id);
    } else {
      grouped.push({ ...candidate, ids: [candidate.id] });
    }
  }
  return grouped.map((entry) => ({
    ...entry,
    id: entry.ids.length === 1 ? entry.ids[0] : null,
    ambiguous: entry.ids.length > 1,
  }));
}

function blankSpans(text, spans) {
  if (!spans.length) return text;
  const chars = [...text];
  for (const span of spans) {
    const start = Math.max(0, span.start);
    const end = Math.min(chars.length, span.end);
    for (let index = start; index < end; index += 1) chars[index] = " ";
  }
  return chars.join("");
}

function presetMatches(text, models = [], protectedSpans = null) {
  const exclusions = protectedSpans || findModelMentions(text, models);
  const found = {};
  for (const [preset, regexes] of Object.entries(PRESET_PATTERNS)) {
    const spans = [];
    for (const source of regexes) {
      const regex = new RegExp(source.source, source.flags);
      let match;
      while ((match = regex.exec(text))) {
        if (!match[0]) break;
        const span = { start: match.index, end: match.index + match[0].length };
        if (!exclusions.some((entry) => spansOverlap(span, entry))) spans.push(span);
      }
    }
    if (spans.length) found[preset] = spans;
  }
  return found;
}

function hasIndependentSignal(text, models, roles) {
  const modelSpans = findModelMentions(text, models);
  if (modelSpans.length) return true;
  if (Object.keys(presetMatches(text, models, modelSpans)).length) return true;
  return /并发|并行|任务|预算|花费|开支|开启|关闭|启用|停用|禁用|协作|模型|角色|主模型|备用|parallel|concurren|tasks?|budget|spend|cost|enable|disable|turn on|turn off|role|backup|fallback/i.test(
    text,
  );
}

function splitClauses(text, models, roles) {
  const byPunctuation = String(text)
    .split(/[，,;；。\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const clauses = [];
  for (const piece of byPunctuation) {
    const parts = piece
      .split(/\s+(?:and then|then|and)\s+/i)
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length > 1 && parts.every((part) => hasIndependentSignal(part, models, roles))) {
      clauses.push(...parts);
    } else {
      clauses.push(piece);
    }
  }
  return clauses;
}

function chineseNumber(token) {
  const digits = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (!/[十百]/.test(token)) {
    if (token.length === 1) return digits[token];
    return Number([...token].map((char) => digits[char]).join(""));
  }
  let total = 0;
  let current = 0;
  for (const char of token) {
    if (char === "百") {
      total += (current || 1) * 100;
      current = 0;
    } else if (char === "十") {
      total += (current || 1) * 10;
      current = 0;
    } else if (Object.hasOwn(digits, char)) {
      current = digits[char];
    } else {
      return Number.NaN;
    }
  }
  return total + current;
}

function parseCountToken(token) {
  if (token === undefined || token === null) return Number.NaN;
  const value = String(token).trim();
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  if (/^[零〇一二两三四五六七八九十百]+$/.test(value)) return chineseNumber(value);
  if (/^(?:不限|无限制|无限|不限制|unlimited)$/i.test(value)) return 0;
  return Number.NaN;
}

function parseNonNegativeInteger(token) {
  const value = parseCountToken(token);
  if (!Number.isInteger(value) || value < 0) return null;
  return value;
}

function parseBudgetAmount(token) {
  const value = parseCountToken(token);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

function consumeRegex(text, regexFactory, handler, protectedSpans = []) {
  let current = text;
  for (let iteration = 0; iteration < 16; iteration += 1) {
    const regex = regexFactory();
    let match = null;
    let candidate;
    while ((candidate = regex.exec(current))) {
      if (!candidate[0]) break;
      const span = { start: candidate.index, end: candidate.index + candidate[0].length };
      if (protectedSpans.some((entry) => spansOverlap(span, entry))) continue;
      match = candidate;
      break;
    }
    if (!match) break;
    const result = handler(match);
    current = blankSpans(current, [{ start: match.index, end: match.index + match[0].length }]);
    if (result && result.stop) break;
  }
  return current;
}

function findToggle(text, zh, protectedSpans = []) {
  const trimmed = text.trim();
  if (!protectedSpans.length && /^(?:on|enable|开启|启用|打开)$/i.test(trimmed)) {
    const index = text.indexOf(trimmed);
    return { value: true, start: index, end: index + trimmed.length };
  }
  if (!protectedSpans.length && /^(?:off|disable|关闭|停用|禁用)$/i.test(trimmed)) {
    const index = text.indexOf(trimmed);
    return { value: false, start: index, end: index + trimmed.length };
  }
  const coopOnOff = /\b(?:coop(?:eration)?|model[ -]?coop)\s+(on|off)\b/i.exec(text);
  if (coopOnOff && !protectedSpans.some((span) => spansOverlap({ start: coopOnOff.index, end: coopOnOff.index + coopOnOff[0].length }, span))) {
    return { value: coopOnOff[1].toLowerCase() === "on", start: coopOnOff.index, end: coopOnOff.index + coopOnOff[0].length };
  }
  const verbs =
    zh
      ? [
          { regex: /关闭|停用|禁用/g, value: false },
          { regex: /开启|启用|打开|启动/g, value: true },
        ]
      : [
          { regex: /\b(?:disable|deactivate|turn\s+off|switch\s+off|shut\s+off|stop)\b/gi, value: false },
          { regex: /\b(?:enable|activate|turn\s+on|switch\s+on|start)\b/gi, value: true },
        ];
  let best = null;
  for (const group of verbs) {
    let match;
    while ((match = group.regex.exec(text))) {
      const windowText = text.slice(Math.max(0, match.index - 28), Math.min(text.length, match.index + match[0].length + 36));
      if (!TOGGLE_CONTEXT_RE.test(windowText)) continue;
      if (protectedSpans.some((span) => spansOverlap({ start: match.index, end: match.index + match[0].length }, span))) continue;
      if (!best || match.index < best.start) {
        best = { value: group.value, start: match.index, end: match.index + match[0].length };
      }
    }
  }
  return best;
}

function consumeToggles(text, policy, zh, log, protectedSpans = []) {
  let residual = text;
  let touched = false;
  for (let iteration = 0; iteration < 6; iteration += 1) {
    const toggle = findToggle(residual, zh, protectedSpans);
    if (!toggle) break;
    touched = true;
    if (policy.enabled !== toggle.value) {
      policy.enabled = toggle.value;
      log.push(toggle.value ? (zh ? "开启协作" : "Turn cooperation on") : zh ? "关闭协作" : "Turn cooperation off");
    }
    residual = blankSpans(residual, [{ start: toggle.start, end: toggle.end }]);
  }
  return { residual, touched };
}

function applyPresetFromClause(text, policy, models, zh, log, errors, protectedSpans = []) {
  const found = presetMatches(text, models, protectedSpans);
  const presets = Object.keys(found);
  if (!presets.length) return { residual: text, touched: false };
  const spans = Object.values(found).flat();
  let chosen = presets[0];
  if (presets.length > 1) {
    const unique = new Set(presets);
    if (unique.size === 2 && unique.has("local") && unique.has("economy")) {
      chosen = "local";
    } else {
      errors.push(
        zh
          ? `同时出现了多个预设（${presets.map((preset) => presetName(preset, zh)).join("、")}），请只保留一个。`
          : `Multiple presets were mentioned (${presets.map((preset) => presetName(preset, zh)).join(", ")}); keep one.`,
      );
      return { residual: blankSpans(text, spans), touched: false };
    }
  }
  if (chosen === "local" && !(models || []).some(isLocalModel)) {
    errors.push(
      zh
        ? "未检测到本地或自托管的已接入模型，无法应用“仅本地”预设；请先接入本地模型或选择其他预设。"
        : "No connected local or self-hosted model was detected; connect one or choose another preset.",
    );
    return { residual: blankSpans(text, spans), touched: false };
  }
  if ((chosen === "single" || chosen === "economy" || chosen === "balanced" || chosen === "quality") && !(models || []).length) {
    errors.push(
      zh
        ? "尚未接入任何模型，无法为预设分配模型；请先接入模型，或只使用“开启/关闭协作”。"
        : "No models are connected, so a preset cannot assign models; connect a model or only toggle cooperation.",
    );
    return { residual: blankSpans(text, spans), touched: false };
  }
  const next = applyPreset(policy, chosen, models, zh);
  if (!next) {
    errors.push(zh ? `无法应用预设“${presetName(chosen, zh)}”。` : `Could not apply preset “${presetName(chosen, zh)}”.`);
    return { residual: blankSpans(text, spans), touched: false };
  }
  Object.keys(policy).forEach((key) => delete policy[key]);
  Object.assign(policy, next);
  log.push(zh ? `应用预设：${presetName(chosen, zh)}` : `Apply preset: ${presetName(chosen, zh)}`);
  return { residual: blankSpans(text, spans), touched: true };
}

const PARALLEL_CN_PATTERNS = [
  () => /(?:不限制|不限|无限制|无限|没有限制)\s*(?:同时)?(?:并发|并行)(?:数|上限)?|(?:并发|并行)(?:数|上限)?\s*(?:不限制|不限|无限制|无限|没有限制)/gi,
  () =>
    new RegExp(
      `(?:最大|最多|最高)?\\s*(?:同时)?(?:并发|并行)(?:数量|总数|数|上限|任务数|子体数|代理数|个数)?(?:上限)?\\s*(?:最多|不超过|不能超过|不可超过|为|是|设为|设置为|调到|调成|改成|改为|限制为|限制到|限制在|控制在|保持为|[:=])?\\s*(?:为|是)?\\s*(${COUNT_TOKEN})\\s*(?:个|名|路|线程)?(?:任务(?!\\s*(?:最多|不超过|为|是|设为|设置为|限制|不能超过))|子体|代理|智能体)?`,
      "gi",
    ),
  () => new RegExp(`(?:最多|不超过|至多|不能超过)\\s*(${COUNT_TOKEN})\\s*个?\\s*(?:任务)?\\s*(?:同时)?(?:并发|并行)(?:数|上限)?`, "gi"),
];

const PARALLEL_EN_PATTERNS = [
  () => /\bunlimited\s+(?:parallel(?:ism)?|concurrency)|no\s+(?:parallel(?:ism)?|concurrency)\s+limit\b/gi,
  () =>
    /\b(?:max(?:imum)?\s+)?(?:parallel(?:ism)?|concurren(?:cy|t))\s*(?:tasks?|agents?|jobs?|workers?)?\s*(?:limit|cap|count)?\s*(?:is|to|at|of|=|:)?\s*(?:up\s+to\s+)?(-?\d+|unlimited)\b/gi,
  () => /\b(?:max(?:imum)?|up\s+to|at\s+most|no\s+more\s+than|limit(?:ed)?\s+to|cap(?:ped)?\s+at)\s+(-?\d+)\s+(?:parallel|concurrent)(?:\s+(?:tasks?|agents?|jobs?|workers?))?\b/gi,
  () => /\b(-?\d+)\s+(?:parallel|concurrent)(?:\s+(?:tasks?|agents?|jobs?|workers?))?\b/gi,
];

const TASKS_CN_PATTERNS = [
  () => /(?:不限制|不限|无限制|无限|没有限制)\s*(?:总|子)?任务(?:数|总数|上限)?|(?:总|子)?任务(?:数|总数|上限)?\s*(?:不限制|不限|无限制|无限|没有限制)/gi,
  () =>
    new RegExp(
      `(?:最大|最多|最高)?\\s*(?:总|子)?任务(?:数量|总数|数|上限|名额)?\\s*(?:最多|不超过|不能超过|不可超过|为|是|设为|设置为|调到|调成|改成|改为|限制为|限制到|限制在|控制在|[:=])?\\s*(?:为|是)?\\s*(${COUNT_TOKEN})\\s*(?:个|项)?\\s*(?:子任务|任务)?`,
      "gi",
    ),
  () => new RegExp(`(?:最多|不超过|至多|不能超过)\\s*(${COUNT_TOKEN})\\s*个?\\s*子?任务`, "gi"),
];

const TASKS_EN_PATTERNS = [
  () => /\bunlimited\s+(?:sub\s*)?tasks?|no\s+(?:task|subtask)\s+limit\b/gi,
  () =>
    /\b(?:max(?:imum)?\s+)?(?:total\s+|sub\s*)?tasks?\s*(?:count|limit|cap)?\s*(?:is|to|at|of|=|:)?\s*(?:up\s+to\s+)?(-?\d+|unlimited)\b/gi,
  () => /\b(?:max(?:imum)?|up\s+to|at\s+most|no\s+more\s+than|limit(?:ed)?\s+to|cap(?:ped)?\s+at)\s+(-?\d+)\s+(?:sub\s*)?tasks?\b/gi,
  () => /\b(-?\d+)\s+(?:total\s+|sub\s*)?tasks?\b/gi,
];

const BUDGET_CN_PATTERNS = [
  () =>
    /(?:不设|不设置|取消|清除|去掉|关闭|无)\s*(?:费用|花费)?预算(?:软)?(?:提醒|上限|额度)?|(?:费用|花费)?预算(?:软)?(?:提醒|上限|额度)?\s*(?:不设|不限制|不限|清除|取消|关闭|无|留空)/gi,
  () =>
    new RegExp(
      `(?:软)?(?:费用|花费)?预算(?:软)?(?:提醒|上限|额度)?\\s*(?:最多|不超过|不能超过|为|是|设为|设置为|调到|调成|改成|改为|限制为|限制到|限制在|控制在|[:=])?\\s*(?:为|是)?\\s*(?:约)?\\s*(?:[$＄]\\s*|usd\\s*|美元\\s*)?(-?\\d+(?:\\.\\d+)?|[零〇一二两三四五六七八九十百]+)\\s*(?:美元|美金|刀|块|usd|dollars?)?`,
      "gi",
    ),
  () =>
    new RegExp(
      `(?:花费|开支|费用)\\s*(?:最多|不超过|控制在|限制在|上限(?:为|是)?)\\s*(?:约)?\\s*(?:[$＄]\\s*|usd\\s*)?(-?\\d+(?:\\.\\d+)?|[零〇一二两三四五六七八九十百]+)\\s*(?:美元|美金|刀|块|usd|dollars?)`,
      "gi",
    ),
  () =>
    new RegExp(
      `(?:[$＄]\\s*)?(-?\\d+(?:\\.\\d+)?)\\s*(?:美元|美金|usd|dollars?)\\s*(?:的)?(?:软)?预算`,
      "gi",
    ),
];

const BUDGET_EN_PATTERNS = [
  () =>
    /\b(?:no|remove(?:\s+the)?|clear(?:\s+the)?|disable(?:\s+the)?)\s+(?:soft\s+)?budget(?:\s+(?:reminder|cap|limit|warning))?\b|\bbudget(?:\s+(?:reminder|cap|limit|warning))?\s+(?:is\s+)?(?:unlimited|none|off|disabled)\b/gi,
  () =>
    /\b(?:soft\s+)?(?:spend(?:ing)?\s+|cost\s+)?budget(?:\s+(?:reminder|cap|limit|warning|alert))?\s*(?:is|to|at|of|=|:)?\s*(?:about\s+)?(?:[$＄]\s*|usd\s*)?(-?\d+(?:\.\d+)?)\s*(?:usd|dollars?|bucks)?\b/gi,
  () =>
    /\b(?:spend(?:ing)?|cost)\s+(?:limit|reminder|cap|alert|warning)\s*(?:is|to|at|of|=|:)?\s*(?:about\s+)?(?:[$＄]\s*|usd\s*)?(-?\d+(?:\.\d+)?)\s*(?:usd|dollars?)?\b/gi,
  () => /\b(?:[$＄]\s*)?(-?\d+(?:\.\d+)?)\s*(?:usd|dollars?)?\s+(?:soft\s+)?budget\b/gi,
];

const EFFORT_TOKEN_CN =
  "(极低|非常低|超高|极高|最高|最低|最大|最小|很高|较高|中等|中档|高档|低档|高|中|低|extra[ -]?high|xhigh|maximum|max|ultra|minimum|minimal|high|medium|low)";
const EFFORT_TOKEN_EN =
  "(very\\s+low|extra[ -]?high|xhigh|max(?:imum)?|ultra|minimal|low|medium|high)";

function effortPatterns(zh) {
  if (zh) {
    return [
      new RegExp(
        `(?:推理(?:档位|挡位|强度|等级)?|思考(?:档位|挡位|强度|等级)?|档位|挡位|档|挡)\\s*(?:设为|设置为|改为|改成|调到|调成|调整为|调整到|用|使用|为|是|[:=])?\\s*(?:约)?\\s*${EFFORT_TOKEN_CN}(?=$|[\\s，,。；;])`,
        "gi",
      ),
      new RegExp(
        `(?:设为|设置为|改为|改成|调到|调成|调整为|调整到|用|使用)?\\s*${EFFORT_TOKEN_CN}\\s*(?:推理)?(?:档位|挡位|档|挡|强度|等级)`,
        "gi",
      ),
      new RegExp(
        `(?:设为|设置为|改为|改成|调到|调成|调整为|调整到|使用|用)\\s*${EFFORT_TOKEN_CN}(?=$|[\\s，,。；;])`,
        "gi",
      ),
    ];
  }
  return [
    new RegExp(
      `\\b(?:reasoning\\s*(?:effort|level|tier)?|effort(?:\\s+(?:level|tier))?|thinking\\s+level)\\s*(?:to|at|as|of|=|:)?\\s*${EFFORT_TOKEN_EN}(?![a-z0-9_-])(?=$|[\\s,.;])`,
      "gi",
    ),
    new RegExp(
      `\\b${EFFORT_TOKEN_EN}\\s+(?:reasoning\\s+)?(?:effort|tier|level)(?![a-z0-9_-])`,
      "gi",
    ),
    new RegExp(
      `\\b(?:set|switch|change|make|assign)\\b[^,.;]{0,36}?(?:to\\s+)?${EFFORT_TOKEN_EN}(?![a-z0-9_-])(?=$|[\\s,.;])`,
      "gi",
    ),
  ];
}

function findEffortMatch(text, zh, protectedSpans = []) {
  let best = null;
  for (const regex of effortPatterns(zh)) {
    let match;
    while ((match = regex.exec(text))) {
      if (!match[0]) break;
      const token = match[1];
      if (!token) continue;
      const span = { start: match.index, end: match.index + match[0].length };
      if (protectedSpans.some((entry) => spansOverlap(span, entry))) continue;
      if (!best || match.index < best.start) {
        best = {
          start: span.start,
          end: span.end,
          token: token.trim(),
        };
      }
    }
  }
  return best;
}

function canonicalEffortToken(token) {
  const value = String(token || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (value === "极低" || value === "非常低" || value === "最小" || value === "minimal" || value === "minimum" || value === "very low") {
    return "minimal";
  }
  if (value === "低" || value === "low") return "low";
  if (value === "低档") return "low";
  if (value === "中等" || value === "中" || value === "中档" || value === "medium") return "medium";
  if (value === "高" || value === "较高" || value === "很高" || value === "高档" || value === "high") return "high";
  if (value === "超高" || value === "extra high" || value === "extrahigh" || value === "extra-high" || value === "xhigh") {
    return "xhigh";
  }
  if (value === "最高" || value === "最大" || value === "最高档" || value === "max" || value === "maximum") {
    return "highest";
  }
  if (value === "最低" || value === "最低档") return "lowest";
  if (value === "极高" || value === "ultra") return "ultra";
  return null;
}

function chooseEffortForModel(model, target) {
  const sorted = sortEffortsForModel(model);
  if (!sorted.length) return { error: "no_tiers" };
  if (target === "lowest" || target === "minimal") return { effort: sorted[0] };
  if (target === "highest" || target === "max" || target === "ultra") return { effort: sorted[sorted.length - 1] };
  if (sorted.includes(target)) return { effort: target };
  const targets = { low: 1, medium: 2, high: 3, xhigh: 4 };
  const desired = targets[target];
  if (desired === undefined) return { effort: sorted[0] };
  let best = sorted[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const effort of sorted) {
    const rank = EFFORT_FALLBACK_RANKS.get(effort) ?? 2.5;
    const distance = Math.abs(rank - desired);
    const preferHigher = target === "medium" || target === "high" || target === "xhigh";
    const currentRank = EFFORT_FALLBACK_RANKS.get(best) ?? 2.5;
    if (
      distance < bestDistance ||
      (distance === bestDistance &&
        ((preferHigher && rank > currentRank) || (!preferHigher && rank < currentRank)))
    ) {
      best = effort;
      bestDistance = distance;
    }
  }
  return { effort: best };
}

const EFFORT_FALLBACK_RANKS = new Map([
  ["none", -1],
  ["minimal", 0],
  ["low", 1],
  ["medium", 2],
  ["high", 3],
  ["xhigh", 4],
  ["max", 5],
  ["ultra", 6],
]);

function setLimitField(policy, field, value, zh, log) {
  policy[field] = value;
  const label = field === "maxParallel" ? (zh ? "最大并发" : "Max parallel") : zh ? "最大任务数" : "Max tasks";
  const shown = formatLimit(value, zh);
  log.push(zh ? `${label}设为 ${shown}` : `${label} set to ${shown}`);
}

function extractLimitsAndBudget(text, policy, zh, log, errors, protectedSpans = []) {
  let residual = text;
  let touched = false;
  const readField = (field, patterns, unlimitedPatternCount = 1) => {
    patterns.forEach((factory, patternIndex) => {
      residual = consumeRegex(residual, factory, (match) => {
        const capture = patternIndex < unlimitedPatternCount ? null : match[1];
        const unlimited = patternIndex < unlimitedPatternCount || /^(?:unlimited|不限|无限制|无限|不限制|没有限制)$/i.test(String(capture || ""));
        const raw = unlimited ? 0 : capture ?? match[0];
        const value = unlimited ? 0 : parseNonNegativeInteger(raw);
        if (value === null) {
          errors.push(
            field === "maxParallel"
              ? zh
                ? `最大并发必须是非负整数，收到“${String(raw).trim()}”。`
                : `Max parallel must be a non-negative integer; received “${String(raw).trim()}”.`
              : zh
                ? `最大任务数必须是非负整数，收到“${String(raw).trim()}”。`
                : `Max tasks must be a non-negative integer; received “${String(raw).trim()}”.`,
          );
        } else {
          setLimitField(policy, field, value, zh, log);
          touched = true;
        }
        return null;
      }, protectedSpans);
    });
  };
  readField("maxParallel", zh ? PARALLEL_CN_PATTERNS : PARALLEL_EN_PATTERNS, 1);
  readField("maxTasks", zh ? TASKS_CN_PATTERNS : TASKS_EN_PATTERNS, 1);

  const budgetPatterns = zh ? BUDGET_CN_PATTERNS : BUDGET_EN_PATTERNS;
  budgetPatterns.forEach((factory, patternIndex) => {
    residual = consumeRegex(residual, factory, (match) => {
      if (patternIndex === 0) {
        delete policy.budget;
        touched = true;
        log.push(zh ? "取消预算软提醒" : "Clear the soft budget reminder");
        return null;
      }
      const raw = match[1] ?? match[0];
      const value = parseBudgetAmount(raw);
      if (value === null) {
        errors.push(
          zh
            ? `预算软提醒必须是大于 0 的美元金额，收到“${String(raw).trim()}”。留空表示不设置。`
            : `The soft budget reminder must be a positive USD amount; received “${String(raw).trim()}”. Leave it blank to unset it.`,
        );
      } else {
        policy.budget = value;
        touched = true;
        log.push(zh ? `预算软提醒设为 $${value}` : `Soft budget reminder set to $${value}`);
      }
      return null;
    }, protectedSpans);
  });

  return { residual, touched };
}

function resolveModelMentions(mentions, zh, errors) {
  const resolved = [];
  for (const mention of mentions) {
    if (mention.ambiguous) {
      errors.push(
        zh
          ? `模型名称“${mention.text}”对应多个已接入模型，请写完整 ID：${mention.ids.join("、")}。`
          : `“${mention.text}” matches multiple connected models; use the full ID: ${mention.ids.join(", ")}.`,
      );
      continue;
    }
    resolved.push({ ...mention, modelId: mention.id });
  }
  return resolved;
}

function trimUnknownCandidate(value) {
  return String(value || "")
    .replace(/^[“"'「《\s]+|[”"'」》\s]+$/g, "")
    .replace(/^(?:把|将|请|帮我)\s*/g, "")
    .replace(/(?:吧|即可|谢谢|好的|一下)$/g, "")
    .trim();
}

function extractUnknownModel(clause, roleMentions, zh) {
  const stripped = clause.trim();
  if (!stripped) return "";
  const roleWords = roleMentions.map((entry) => entry.alias).filter(Boolean);
  const isOnlyRoleWord = (candidate) => roleWords.some((word) => candidate.toLowerCase() === word.toLowerCase());

  const prefixPatterns = [
    /(?:把|将)?\s*([^，,。;；]{1,80}?)\s*(?:交给|交由|给|由)\s*[^，,。;；]{0,24}/i,
    /^(?:把|将)\s*([^，,。;；]{1,80}?)\s*(?:设为|设置为|指定为|用作|作为)\s*[^，,。;；]{0,24}/i,
  ];
  for (const regex of prefixPatterns) {
    const match = regex.exec(stripped);
    if (match) {
      const candidate = trimUnknownCandidate(match[1]);
      if (candidate && !isOnlyRoleWord(candidate)) return candidate;
    }
  }

  const suffixPatterns = [
    /(?:改用|改为|改成|换成|换为|设置为|设为|交给|交由|使用|采用|选用|选择|指定为|用|模型(?:为|是|设为|改成|改为)?|[:=→]|->)\s*[“"'「《]?([^。；;，,\n]{1,100})/i,
    /\b(?:assign(?:ed)?(?:\s+\w+)?\s+to|set(?:\s+\w+)?\s+to|switch(?:\s+\w+)?\s+to|change(?:\s+\w+)?\s+to|use|using|give|choose|pick|select|model)\s+["']?([^,.;\n]{1,100})/i,
  ];
  for (const regex of suffixPatterns) {
    const match = regex.exec(stripped);
    if (match) {
      let candidate = trimUnknownCandidate(match[1]);
      for (const roleWord of roleWords.sort((left, right) => right.length - left.length)) {
        if (candidate.toLowerCase().endsWith(roleWord.toLowerCase())) {
          candidate = trimUnknownCandidate(candidate.slice(0, -roleWord.length));
        }
      }
      candidate = candidate
        .replace(/\s+(?:for|as|to)\s+(?:the\s+)?(?:research|researcher|executor|coder|implementation|reviewer|review|writer|writing|general|agent)\b.*$/i, "")
        .replace(/^角色\s*/, "")
        .trim();
      if (candidate && !isOnlyRoleWord(candidate)) return candidate;
    }
  }
  return "";
}

function updateLastRoles(state, targetIndices) {
  if (targetIndices.length) state.lastRoleIndices = [...targetIndices];
}

function pickDefaultEffort(policy, model, previousModel, previousEffort) {
  if (!model) return "";
  const efforts = normalizeEfforts(model);
  if (!efforts.length) return "";
  if (previousModel === model.id && efforts.includes(previousEffort)) return previousEffort;
  return pickEffort(model, effortModeForPreset(policy.preset === "custom" ? "balanced" : policy.preset));
}

function applyPrimaryAssignment(policy, roleIndex, modelId, models, zh, log, state) {
  const role = policy.roles[roleIndex];
  const model = modelById(models, modelId);
  if (!role || !model) return;
  const previousModel = role.model;
  const previousEffort = role.effort;
  role.model = modelId;
  role.effort = pickDefaultEffort(policy, model, previousModel, previousEffort);
  const modelLabel = formatModelLabel(modelId, models);
  log.push(
    zh
      ? `角色「${role.name || roleIndex + 1}」主模型设为 ${modelLabel}（${formatEffort(role.effort, zh)}）`
      : `Role “${role.name || roleIndex + 1}” primary model set to ${modelLabel} (${formatEffort(role.effort, zh)})`,
  );
  state.manualTouched = true;
}

function applyBackupAssignment(policy, roleIndex, modelId, models, zh, log, state) {
  const role = policy.roles[roleIndex];
  const model = modelById(models, modelId);
  if (!role || !model) return;
  role.backup = modelId;
  log.push(
    zh
      ? `角色「${role.name || roleIndex + 1}」备用模型设为 ${formatModelLabel(modelId, models)}`
      : `Role “${role.name || roleIndex + 1}” backup model set to ${formatModelLabel(modelId, models)}`,
  );
  state.manualTouched = true;
}

function applyEffortFromClause(text, policy, models, zh, log, errors, state) {
  let residual = text;
  let touched = false;
  for (let iteration = 0; iteration < 8; iteration += 1) {
    const protectedSpans = findModelMentions(residual, models);
    const match = findEffortMatch(residual, zh, protectedSpans);
    if (!match) break;
    touched = true;
    const target = canonicalEffortToken(match.token);
    const original = residual;
    residual = blankSpans(original, [{ start: match.start, end: match.end }]);
    if (!target) continue;

    const roleData = findRoleMentions(original, policy.roles, zh, protectedSpans);
    if (roleData.ambiguous.length) {
      errors.push(...roleData.ambiguous);
      continue;
    }
    const roleIndices = [
      ...new Set(
        roleData.mentions
          .map((mention) => mention.resolvedRoleIndex)
          .filter((index) => Number.isInteger(index)),
      ),
    ];
    const allQuantifier = /(?:所有|全部|每个|各个|全角色|都|均|\ball\s+roles?\b|\bevery(?:one|\s+role)?\b|\bboth\b)/i.test(
      original,
    );
    let targetIndices = roleIndices;
    if (!targetIndices.length) {
      if (allQuantifier) {
        targetIndices = policy.roles.map((_, index) => index);
      } else if (Array.isArray(state.lastRoleIndices) && state.lastRoleIndices.length) {
        targetIndices = state.lastRoleIndices.filter((index) => index >= 0 && index < policy.roles.length);
      } else if (policy.roles.length === 1) {
        targetIndices = [0];
      }
    }
    if (!targetIndices.length) {
      const names = policy.roles.map((role) => role.name || (zh ? "未命名角色" : "Unnamed role")).join("、");
      errors.push(
        zh
          ? `请说明要把哪个角色的推理档位设为“${match.token}”。当前角色：${names}。`
          : `Specify which role should use effort “${match.token}”. Current roles: ${names.replaceAll("、", ", ")}.`,
      );
      continue;
    }

    for (const roleIndex of targetIndices) {
      const role = policy.roles[roleIndex];
      const model = modelById(models, role.model);
      if (model) {
        const selected = chooseEffortForModel(model, target);
        if (selected.error === "no_tiers") {
          errors.push(
            zh
              ? `角色「${role.name || roleIndex + 1}」的模型“${formatModelLabel(model.id, models)}”没有可选推理档位。请先换一个有档位的模型。`
              : `The model “${formatModelLabel(model.id, models)}” for role “${role.name || roleIndex + 1}” has no effort tiers; choose a model with tiers first.`,
          );
          continue;
        }
        role.effort = selected.effort;
        log.push(
          zh
            ? `角色「${role.name || roleIndex + 1}」推理档位设为 ${formatEffort(role.effort, zh)}`
            : `Role “${role.name || roleIndex + 1}” effort set to ${formatEffort(role.effort, zh)}`,
        );
      } else {
        const canonical = target === "highest" ? "max" : target === "lowest" ? "minimal" : target;
        role.effort = canonical;
        log.push(
          zh
            ? `角色「${role.name || roleIndex + 1}」推理档位暂设为 ${formatEffort(role.effort, zh)}（尚未接入模型）`
            : `Role “${role.name || roleIndex + 1}” effort set to ${formatEffort(role.effort, zh)} (no connected model yet)`,
        );
      }
      state.manualTouched = true;
    }
    updateLastRoles(state, targetIndices);
  }
  return { residual, touched };
}

function hasSubstantiveAfterEffort(residual, policy, models, zh) {
  const protectedSpans = findModelMentions(residual, models);
  if (protectedSpans.length) return true;
  const roleData = findRoleMentions(residual, policy.roles, zh);
  if (roleData.ambiguous.length) return true;
  let remaining = blankSpans(
    residual,
    roleData.mentions.map((mention) => ({ start: mention.start, end: mention.end })),
  );
  remaining = remaining
    .replace(
      /\b(?:set|assign|assigning|switch|change|make|use|using|give|put|the|a|an|role|agent|all|every|each|both|to|as|at|for|of|on|with|please|it|its|effort|tier|level|reasoning|thinking)\b/gi,
      " ",
    )
    .replace(
      /把|将|给|让|对|针对|角色|子体|智能体|所有|全部|每个|各个|都|均|的|这个|那个|用|使用|设为|设置为|改为|改成|调到|调成|调整为|调整到|设置|指定|请|帮我|一下|吧|档位|推理|强度|等级|推理档位/g,
      " ",
    )
    .replace(/[\s:;,.，。；：!?！？]/g, "");
  return remaining.length > 0;
}

function parseAssignmentClause(clause, policy, models, zh, log, errors, state) {
  const trimmed = clause.trim();
  if (!trimmed || !policy.roles.length) return false;
  const modelMentions = findModelMentions(trimmed, models);
  const roleData = findRoleMentions(trimmed, policy.roles, zh, modelMentions);
  const roleIndices = [
    ...new Set(
      roleData.mentions
        .map((mention) => mention.resolvedRoleIndex)
        .filter((index) => Number.isInteger(index)),
    ),
  ];
  const hasRoleMention = roleData.mentions.length > 0;
  const allQuantifier = /(?:所有|全部|每个|各个|全角色|都|均|\ball\s+roles?\b|\bevery(?:one|\s+role)?\b|\bboth\b)/i.test(trimmed);
  const backupIntent = /(?:备用|备选|回退|作为备用|当备用|\bbackup\b|\bfallback\b|\bsecondary\s+model\b)/i.test(trimmed);
  const primaryIntent = /(?:主模型|主用|主要用|\bprimary\b)/i.test(trimmed);
  const pairIntent = /(?:分别|各自|\brespectively\b)/i.test(trimmed);
  const orIntent = /(?:或者|或|\bor\b)/i.test(trimmed);
  const assignmentCue =
    /(?:用|使用|采用|选用|选择|选|交给|交由|改给|改为|改成|换为|换成|设为|设置为|指定为|指定|负责|由|模型(?:为|是)?|[:=→]|->)|(?:\b(?:use|using|assign(?:ed)?|set|setting|switch|change|give|choose|pick|select|model|with|for|to|as|by)\b)/i.test(
      trimmed,
    );
  const hasAssignmentShape =
    (modelMentions.length > 0 && (hasRoleMention || assignmentCue || backupIntent)) ||
    (modelMentions.length > 0 && policy.roles.length === 1) ||
    backupIntent ||
    (hasRoleMention && assignmentCue);
  if (!hasAssignmentShape) return false;

  if (roleData.ambiguous.length) {
    errors.push(...roleData.ambiguous);
    return false;
  }
  if (!models.length) {
    errors.push(zh ? "当前没有已接入模型，无法分配角色模型。" : "No models are connected, so role models cannot be assigned.");
    return false;
  }
  const resolvedModels = resolveModelMentions(modelMentions, zh, errors);
  if (!resolvedModels.length) {
    if (!errors.length) {
      const candidate = extractUnknownModel(trimmed, roleData.mentions, zh);
      errors.push(
        candidate
          ? zh
            ? `未找到已接入模型“${candidate}”。请使用已接入模型的名称或完整 ID。`
            : `Connected model “${candidate}” was not found. Use a connected model name or full ID.`
          : zh
            ? "未识别到已接入模型。请在“用/交给/改成”等词后写模型名称或完整 ID。"
            : "No connected model was recognized. Put a model name or full ID after “use/assign/change to”.",
      );
    }
    return false;
  }

  let targetIndices = roleIndices;
  if (!targetIndices.length) {
    if (allQuantifier) {
      targetIndices = policy.roles.map((_, index) => index);
    } else if (backupIntent && Array.isArray(state.lastRoleIndices) && state.lastRoleIndices.length) {
      targetIndices = state.lastRoleIndices.filter((index) => index >= 0 && index < policy.roles.length);
    } else if (policy.roles.length === 1) {
      targetIndices = [0];
    }
  }
  if (!targetIndices.length) {
    if (assignmentCue || backupIntent) {
      const names = policy.roles.map((role) => role.name || (zh ? "未命名角色" : "Unnamed role")).join("、");
      errors.push(
        zh
          ? `请说明要调整哪个角色。当前角色：${names}。`
          : `Specify which role to change. Current roles: ${names.replaceAll("、", ", ")}.`,
      );
    }
    return false;
  }

  const orderedIds = resolvedModels.map((mention) => mention.modelId);
  const uniqueIds = [...new Set(orderedIds)];
  let applied = false;

  if (backupIntent) {
    const backupCue = /(?:备用|备选|回退|作为备用|当备用|\bbackup\b|\bfallback\b|\bsecondary\s+model\b)/i.exec(trimmed);
    const cueIndex = backupCue ? backupCue.index : -1;
    const cueEnd = backupCue ? backupCue.index + backupCue[0].length : -1;
    let backupMention = null;
    let primaryMention = null;

    if (resolvedModels.length === 1) {
      if (primaryIntent) {
        primaryMention = resolvedModels[0];
        backupMention = resolvedModels[0];
      } else {
        backupMention = resolvedModels[0];
      }
    } else {
      const afterCue = resolvedModels.filter((mention) => mention.start >= cueEnd - 1);
      if (afterCue.length) {
        backupMention = afterCue[0];
      } else {
        const beforeCue = resolvedModels.filter((mention) => mention.end <= cueIndex + 1);
        backupMention = beforeCue.length ? beforeCue[beforeCue.length - 1] : resolvedModels[resolvedModels.length - 1];
      }
      const remaining = resolvedModels.filter((mention) => mention !== backupMention);
      primaryMention = remaining[0] || null;
    }

    if (primaryMention) {
      for (const roleIndex of targetIndices) applyPrimaryAssignment(policy, roleIndex, primaryMention.modelId, models, zh, log, state);
      applied = true;
    }
    if (backupMention) {
      for (const roleIndex of targetIndices) applyBackupAssignment(policy, roleIndex, backupMention.modelId, models, zh, log, state);
      applied = true;
    }
  } else if (uniqueIds.length === 1) {
    for (const roleIndex of targetIndices) applyPrimaryAssignment(policy, roleIndex, uniqueIds[0], models, zh, log, state);
    applied = true;
  } else if (targetIndices.length === 1) {
    if (orIntent && orderedIds.length >= 2) {
      applyPrimaryAssignment(policy, targetIndices[0], orderedIds[0], models, zh, log, state);
      applyBackupAssignment(policy, targetIndices[0], orderedIds[1], models, zh, log, state);
      applied = true;
    } else {
      errors.push(
        zh
          ? "同一个角色只能指定一个主模型；请用“备用”或“或”说明第二个模型。"
          : "A role can have one primary model; mark the second as “backup” or use “or”.",
      );
      return false;
    }
  } else if (targetIndices.length === orderedIds.length && orderedIds.length > 1) {
    if (!pairIntent) {
      errors.push(
        zh
          ? "多个角色与多个模型同时出现时，请使用“分别/各自”配对，或分开写每个角色。"
          : "When several roles and models appear together, use “respectively” or describe each role separately.",
      );
      return false;
    }
    targetIndices.forEach((roleIndex, index) => applyPrimaryAssignment(policy, roleIndex, orderedIds[index], models, zh, log, state));
    applied = true;
  } else {
    errors.push(
      zh
        ? "角色与模型数量无法对应；请分别说明每个角色使用哪个模型。"
        : "Roles and models do not map one-to-one; specify each role separately.",
    );
    return false;
  }

  updateLastRoles(state, targetIndices);
  return applied;
}

function failure(errors, hintZh, hintEn, zh, extra = {}) {
  const hint = zh ? hintZh : hintEn;
  return {
    ok: false,
    changed: false,
    errors,
    diff: [],
    understood: [],
    message: `${errors.join(zh ? "" : " ")}${hint}`,
    ...extra,
  };
}

export function parseIntent(text, options = {}) {
  const zh = options.zh !== false;
  const models = Array.isArray(options.models) ? options.models : [];
  const before = cleanPolicy(options.policy || {});
  const input = String(text || "").trim();
  const hintZh = " 未做任何更改。可尝试：“开启协作，使用省钱预设，最大并发 2，任务最多 6，预算 3 美元”，或“把复核员换成 <模型名>，备用 <模型名>”。";
  const hintEn = ' No changes were made. Try “enable cooperation, use economy preset, max parallel 2, max tasks 6, budget $3”, or “assign reviewer to <model>, backup <model>”.';

  if (!input) {
    return failure([zh ? "请先输入想怎样调整协作策略。" : "Enter how you want to adjust cooperation first."], "", "", zh);
  }
  if (input.length > 4000) {
    return failure(
      [zh ? "输入超过 4000 个字符，请拆成较短的几条指令。" : "Input exceeds 4000 characters; split it into shorter instructions."],
      hintZh,
      hintEn,
      zh,
    );
  }

  let disallowedMatch = false;
  for (const match of input.matchAll(DISALLOWED_RE)) {
    const prefix = input.slice(Math.max(0, match.index - 12), match.index);
    if (!NEGATION_RE.test(prefix)) {
      disallowedMatch = true;
      break;
    }
  }
  if (disallowedMatch) {
    return failure(
      [
        zh
          ? "本页只用本机规则调整本地协作策略，不能购买、充值、订阅、安装、登录或调用模型。"
          : "This page only adjusts local cooperation settings with local rules; it cannot purchase, subscribe, install, sign in, or invoke models.",
      ],
      zh ? " 未做任何更改。" : " No changes were made.",
      "",
      zh,
    );
  }

  const clauses = splitClauses(input, models, before.roles);
  const policy = clonePolicy(before);
  const errors = [];
  const log = [];
  const state = { lastRoleIndices: null, manualTouched: false };
  let fieldsTouched = false;
  let lastPresetClause = -1;
  let lastManualClause = -1;

  clauses.forEach((clause, clauseIndex) => {
    const errorsBefore = errors.length;
    let ops = 0;
    let residual = clause;
    const protectedSpans = findModelMentions(clause, models);

    const toggles = consumeToggles(residual, policy, zh, log, protectedSpans);
    residual = toggles.residual;
    if (toggles.touched) ops += 1;

    const presetResult = applyPresetFromClause(residual, policy, models, zh, log, errors, protectedSpans);
    residual = presetResult.residual;
    if (presetResult.touched) {
      ops += 1;
      fieldsTouched = true;
      lastPresetClause = clauseIndex;
      state.lastRoleIndices = null;
    } else if (errors.length > errorsBefore && /预设|preset/i.test(errors[errors.length - 1])) {
      ops += 1;
    }

    const limits = extractLimitsAndBudget(residual, policy, zh, log, errors, protectedSpans);
    residual = limits.residual;
    if (limits.touched) {
      ops += 1;
      fieldsTouched = true;
      lastManualClause = clauseIndex;
    }

    const hadKnownModel = findModelMentions(residual, models).length > 0;
    const hadBackupIntent = /(?:备用|备选|回退|\bbackup\b|\bfallback\b|\bsecondary\s+model\b)/i.test(residual);
    let assigned = false;
    if (hadKnownModel || hadBackupIntent) {
      assigned = parseAssignmentClause(residual, policy, models, zh, log, errors, state);
    }

    const effortResult = applyEffortFromClause(residual, policy, models, zh, log, errors, state);
    residual = effortResult.residual;
    if (effortResult.touched) {
      ops += 1;
      fieldsTouched = true;
      lastManualClause = clauseIndex;
    }

    if (!assigned && errors.length === errorsBefore) {
      if (!hadKnownModel && !hadBackupIntent && (!effortResult.touched || hasSubstantiveAfterEffort(residual, policy, models, zh))) {
        assigned = parseAssignmentClause(residual, policy, models, zh, log, errors, state);
      } else if ((hadKnownModel || hadBackupIntent) && effortResult.touched) {
        errors.push(
          zh
            ? "已识别推理档位，但同句中的模型没有明确分配给任何角色；请分别写明角色与模型。"
            : "The effort tier was recognized, but the model in this clause was not assigned to a role; name both role and model.",
        );
      }
    }
    if (assigned) {
      ops += 1;
      fieldsTouched = true;
      lastManualClause = clauseIndex;
    }

    if (ops === 0 && errors.length === errorsBefore) {
      const trimmed = clause.trim();
      errors.push(
        zh
          ? `无法理解“${trimmed}”。请写成明确的预设、角色与模型分配、并发、任务数或美元预算指令。`
          : `Could not understand “${trimmed}”. Use an explicit preset, role/model assignment, concurrency, task limit, or USD budget instruction.`,
      );
    }
  });

  if (errors.length) {
    return failure(errors, hintZh, hintEn, zh, { before });
  }

  if (fieldsTouched) {
    if (lastPresetClause >= 0 && lastPresetClause > lastManualClause) {
      // The last explicit preset wins and remains labelled as that preset.
    } else {
      policy.preset = "custom";
    }
  }

  const after = cleanPolicy(policy);
  const diff = diffPolicies(before, after, models, zh);
  const validation = validatePolicy(after, models, { zh, modelsLoaded: true });
  if (!diff.length) {
    return {
      ok: true,
      changed: false,
      before,
      policy: after,
      diff: [],
      validation,
      understood: log,
      message: zh ? "已识别意图，但配置没有发生变化。" : "The intent was recognized, but nothing changed.",
    };
  }
  return {
    ok: true,
    changed: true,
    before,
    policy: after,
    diff,
    validation,
    understood: log,
    message: zh ? `已生成 ${diff.length} 项变更预览，确认前不会保存。` : `Preview contains ${diff.length} change${diff.length === 1 ? "" : "s"}; nothing is saved until you confirm.`,
  };
}
