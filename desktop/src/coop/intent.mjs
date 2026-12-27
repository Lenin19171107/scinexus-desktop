const HEADER = /^\[MC model=([^\s|\]｜]+)\s+effort=([\w.-]+)\s+count=([1-9]\d*)\]\r?\n(?=\s*\S)/u
const GENERIC = new Set([
  "a", "an", "and", "any", "api", "auto", "available", "best", "chat", "choose", "cloud",
  "default", "either", "fast", "flash", "for", "free", "from", "high", "latest", "level",
  "lite", "local", "low", "max", "medium", "mini", "model", "models", "new", "of", "official",
  "on", "or", "plus", "preview", "pro", "provider", "reasoning", "route", "standard", "the",
  "thinking", "to", "use", "using", "with",
])
const CLAUSE_BREAK = /[,，。；;！!？?\n]/u
const SENTENCE_BREAK = /[。；;！!？?\n]/u
const IDENT = "([A-Za-z][A-Za-z0-9_.-]{0,39}|默认|default)"
const ASCII_IDENT = "([A-Za-z][A-Za-z0-9_.-]{0,39}|default)"
const FILE_LIKE = /\.(?:c|cc|cpp|cs|css|csv|dll|docx|exe|gif|go|h|html|java|jpeg|jpg|js|json|jsx|kt|lock|log|md|mjs|pdf|png|pptx|py|rb|rs|sh|sql|svg|toml|ts|tsx|txt|webp|xml|yaml|yml|zip)$/i
const ZH_ORDINALS = new Map([
  ["一", 1], ["二", 2], ["两", 2], ["三", 3], ["四", 4], ["五", 5],
  ["六", 6], ["七", 7], ["八", 8], ["九", 9],
])
const ZH_GENERIC = new RegExp(
  "(?:(?:用|使用|选用|采用|改用|改成|换成|换为|交给|交由|派给|安排|指定|点名|由|让|选择|选)\\s*" +
  "(?:一个|任意|任何|随便|随意|最强|最好|最合适|合适|某个|某些|自动|看情况|你看着办|你决定|你选|不限|都可以?)\\s*(?:的)?\\s*" +
  "(?:模型|模型ID|LLM|子代理|子体|路线|提供商|服务))|" +
  "(?:(?:任意|任何|随便|无论哪个|不限|合适|最强|最好的?)(?:一个)?\\s*(?:模型|模型ID|子代理|子体)" +
  "(?:都行|都可以|随便|不限|由你|你决定|你选)?)|" +
  "(?:(?:用|使用|交给|交由|派给|安排|指定|点名|由|让)\\s*(?:一个|某个)?\\s*" +
  "(?:不存在|未接入|没接入|没有接入|不可用|别的|其他|另一个|不同的?|未配置|没配置)\\s*(?:的)?\\s*(?:模型|模型ID|子代理|子体|提供商))",
  "giu",
)
const EN_GENERIC = /\b(?:use|pick|choose|select|assign|delegate\s+to|route\s+to|switch\s+to|change\s+to|hand\s+to)\s+(?:any|whatever|whichever|random|some|the\s+best|best|auto(?:matic)?|available|another|other|a\s+different|an?\s+(?:unconnected|unavailable|missing|other|different))\s+(?:(?:available|connected|unconnected|unavailable|missing)\s+)?(?:model|models|route|agent|worker|provider)\b|\b(?:choose|pick|select)\s+(?:a|the)\s+(?:model|route|worker)\s+(?:yourself|for\s+me)\b/giu
const ZH_NEGATED = /(?:不要|别|不用|不必|勿|不准|不许|禁止|严禁|不能|不得|不再|停止|取消|撤回|撤销|作废|否决|拒绝|不是|而非|而不是|放弃|去掉|排除|移除|千万别)\s*(?:再|继续|把|去)?\s*(?:用|使用|选用|采用|点名|指定|交给|交由|派给|安排|由|让|选择|选|调用)?\s*(?:模型|模型ID)?$/u
const EN_NEGATED = /\b(?:do\s+not|don't|dont|never|must\s+not|cannot|can't|couldn't|won't|will\s+not|should\s+not|shouldn't|no\s+longer|not|instead\s+of|rather\s+than|stop|revoke|cancel|avoid|drop|reject|exclude|remove)\b(?:\s+(?:to|be|use|using|pick|choose|select|assign|delegate|route|switch|change|with|model))*$/i
const ZH_CUE = /(?:用|使用|选用|采用|改用|改成|换为|换成|换用|点名|指定|安排|交给|交由|分给|派给|由|让|选择|选|调用)\s*(?:模型|模型ID|模型 ID)?\s*(?:[:：=]|为|是)?$/u
const EN_CUE = /\b(?:use|using|pick|choose|select|designate|assign|assigned|delegate|delegated|route|routed|switch|change|hand|let|have|give|send|reserve|allocate)\b(?:\s+(?:to|the|this|task|work|model|models|agent|worker))*\s*(?:[:=]|\bis\b|\bto\b)?$/i
const ZH_ACTION = /^\s*(?:负责|来做|来负责|执行|处理|担任|承担|完成|复核|审查|检索|生成|实现|规划|整合|审校|分析|主导|做|干|写|管)/u
const EN_ACTION = /^\s*(?:(?:is|will|should|can|must|to)\s+)?(?:handle|handles|do|does|lead|leads|own|owns|run|runs|work\s+on|works\s+on|take|takes|implement|implements|write|writes|review|reviews|execute|executes|process|processes|be\s+responsible\s+for)\b/i

function maskRange(chars, start, end) {
  for (let index = Math.max(0, start); index < Math.min(chars.length, end); index += 1) {
    if (chars[index] !== "\n" && chars[index] !== "\r") chars[index] = " "
  }
}

function maskPattern(chars, pattern) {
  const text = chars.join("")
  for (const match of text.matchAll(pattern)) maskRange(chars, match.index, match.index + match[0].length)
}

export function maskQuotedText(text) {
  if (typeof text !== "string" || !text) return ""
  const chars = [...text]
  let fence = null
  for (const match of text.matchAll(/[^\n]*(?:\n|$)/g)) {
    if (!match[0]) continue
    const start = match.index
    const line = match[0].replace(/\r?\n$/, "")
    if (fence) {
      maskRange(chars, start, start + match[0].length)
      if (new RegExp(`^[ \\t]{0,3}${fence.char}{${fence.length},}[ \\t]*$`).test(line)) fence = null
      continue
    }
    const opening = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)
    if (opening) {
      fence = { char: opening[1][0] === "`" ? "`" : "~", length: opening[1].length }
      maskRange(chars, start, start + match[0].length)
      continue
    }
    if (/^[ \t]{0,3}>/.test(line) || /^(?: {4,}|\t)/.test(line)) {
      maskRange(chars, start, start + match[0].length)
    }
  }
  maskPattern(chars, /<!--[\s\S]*?(?:-->|$)/g)
  maskPattern(chars, /<(blockquote|code|pre|quote|tool_result|tool_output|file_content|document|attachment|system|assistant|developer)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi)
  for (;;) {
    const current = chars.join("")
    const opening = /`+/.exec(current)
    if (!opening) break
    const start = opening.index
    let cursor = start + opening[0].length
    let closed = false
    while (cursor < current.length) {
      const next = current.indexOf("`", cursor)
      if (next < 0) break
      let end = next
      while (current[end] === "`") end += 1
      if (end - next === opening[0].length) {
        maskRange(chars, start, end)
        closed = true
        break
      }
      cursor = end
    }
    if (!closed) {
      maskRange(chars, start, chars.length)
      break
    }
  }
  maskPattern(chars, /“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|‘[^’]*(?:’|$)/g)
  maskPattern(chars, /"[^"]*(?:"|$)/g)
  maskPattern(chars, /(?<![A-Za-z0-9_])'[^'\r\n]*'(?![A-Za-z0-9_])/g)
  return chars.join("")
}

export function isActualUserMessage(message) {
  if (!message || typeof message !== "object") return false
  if (message.role !== undefined && message.role !== "user") return false
  const internal = message.internal
  if (internal && typeof internal === "object" && typeof internal.type === "string" && internal.type !== "prompt") {
    return false
  }
  return true
}

export function isUserAuthoredPart(part) {
  return Boolean(
    part &&
    part.type === "text" &&
    typeof part.text === "string" &&
    !part.synthetic &&
    !part.ignored &&
    !part.source &&
    !part.metadata,
  )
}

export function userAuthoredText(message, parts) {
  if (!isActualUserMessage(message) || !Array.isArray(parts)) return ""
  return parts.filter(isUserAuthoredPart).map(part => part.text).join("\n")
}

export function parseHeader(text) {
  if (typeof text !== "string" || !text.startsWith("[MC model=")) return null
  const match = HEADER.exec(text)
  if (!match) return { kind: "invalid", reason: "header" }
  const count = Number(match[3])
  if (!Number.isSafeInteger(count) || count < 1) return { kind: "invalid", reason: "header_count" }
  return { kind: "header", model: match[1], effort: match[2], count }
}

export function normalizeCatalog(models) {
  const byId = new Map()
  for (const item of Array.isArray(models) ? models : []) {
    if (!item || typeof item.id !== "string" || !Array.isArray(item.efforts)) continue
    const id = item.id.trim()
    const slash = id.indexOf("/")
    if (slash < 1 || slash === id.length - 1) continue
    const efforts = []
    for (const value of item.efforts) {
      if (typeof value === "string" && value.trim() && !efforts.includes(value.trim())) efforts.push(value.trim())
    }
    byId.set(id, {
      id,
      name: typeof item.name === "string" ? item.name.trim() : "",
      efforts,
      provider: id.slice(0, slash),
      model: id.slice(slash + 1),
    })
  }
  return [...byId.values()]
}

function aliasKeys(catalog) {
  const aliases = new Map()
  const effortNames = new Set(catalog.flatMap(entry => entry.efforts.map(effort => effort.toLowerCase())))
  const skip = new Set([...GENERIC, ...effortNames])
  const add = (raw, id) => {
    if (typeof raw !== "string") return
    const key = raw.trim().replace(/\s+/g, " ").toLowerCase()
    if (key.length < 2 || skip.has(key) || !/[\p{L}\p{N}]/u.test(key)) return
    const ids = aliases.get(key) ?? new Set()
    ids.add(id)
    aliases.set(key, ids)
  }
  const leading = raw => /^([\p{L}][\p{L}\p{N}]{2,})/u.exec(raw.trim())?.[1]
  for (const entry of catalog) {
    add(entry.id, entry.id)
    add(entry.model, entry.id)
    add(entry.name, entry.id)
    add(entry.provider, entry.id)
    add(leading(entry.model), entry.id)
    add(leading(entry.name), entry.id)
  }
  return { aliases, effortNames }
}

function findMentions(masked, aliases) {
  const keys = [...aliases.keys()].sort((left, right) => right.length - left.length)
  if (!keys.length) return []
  const source = keys.map(key => escapeRegex(key).replace(/\s+/g, "\\s+")).join("|")
  const pattern = new RegExp(`(?<![A-Za-z0-9_])(?:${source})(?![A-Za-z0-9_])`, "giu")
  const mentions = []
  let occupied = -1
  for (const match of masked.matchAll(pattern)) {
    if (match.index < occupied) continue
    const ids = aliases.get(match[0].trim().replace(/\s+/g, " ").toLowerCase())
    if (!ids) continue
    mentions.push({ start: match.index, end: match.index + match[0].length, text: match[0], ids: [...ids] })
    occupied = match.index + match[0].length
  }
  return mentions
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function wordRegex(values, flags = "giu") {
  const sorted = [...new Set(values)].filter(Boolean).sort((left, right) => right.length - left.length)
  if (!sorted.length) return null
  return new RegExp(`(?<![A-Za-z0-9_.-])(?:${sorted.map(escapeRegex).join("|")})(?![A-Za-z0-9_.-])`, flags)
}

function cleanText(value, effortNames) {
  const chars = [...value]
  const efforts = wordRegex([...effortNames, "default"], "giu")
  let text = efforts ? chars.join("").replace(efforts, " ") : chars.join("")
  return text
    .replace(/\b(?:reasoning[ _-]?effort|effort|thinking[ _-]?level|reasoning[ _-]?level|level|the|a|an|at|of|to|and|or|either|with|both|all)\b/gi, " ")
    .replace(/(?:以及|还有|或者?|还是|同时|一起|分别|并且|推理档位|推理强度|档位|强度|及|和|与|共|各|一共|总共|均|都|请|麻烦|帮我|直接|统一|全部)/gu, " ")
    .replace(/[()（）\[\]【】·:：,，、;；\-–—=\s]+/g, " ")
    .replace(/\b\d+\b/g, " ")
    .trim()
}

function lastIndexMatching(text, pattern) {
  for (let index = text.length - 1; index >= 0; index -= 1) if (pattern.test(text[index])) return index
  return -1
}

function statusOf(masked, mention, index, mentions, effortNames) {
  const clauseStart = lastIndexMatching(masked.slice(0, mention.start), CLAUSE_BREAK) + 1
  const prior = mentions.slice(0, index).filter(item => item.start >= clauseStart)
  let pre = masked.slice(clauseStart, mention.start)
  const priorCopy = prior.map(item => ({ start: item.start - clauseStart, end: item.end - clauseStart }))
  const chars = [...pre]
  for (const item of priorCopy) maskRange(chars, item.start, item.end)
  pre = chars.join("")
  const cleaned = cleanText(pre, effortNames)
  let status = "ignored"
  if (ZH_NEGATED.test(pre.trimEnd()) || EN_NEGATED.test(pre.trimEnd()) || ZH_NEGATED.test(cleaned) || EN_NEGATED.test(cleaned)) {
    status = "negated"
  } else if (ZH_CUE.test(pre.trimEnd()) || EN_CUE.test(pre.trimEnd()) || ZH_CUE.test(cleaned) || EN_CUE.test(cleaned)) {
    status = "positive"
  } else {
    const tail = masked.slice(mention.end).split(CLAUSE_BREAK, 1)[0].slice(0, 140)
    const cleanedTail = cleanText(tail, effortNames)
    if (ZH_ACTION.test(cleanedTail) || EN_ACTION.test(cleanedTail) || ZH_ACTION.test(tail.trim()) || EN_ACTION.test(tail.trim())) {
      status = "positive"
    }
  }
  let alternative = false
  if (prior.length) {
    const connector = masked.slice(prior.at(-1).end, mention.start)
    alternative = /(?:或|还是|\bor\b|\beither\b|\/|／)/iu.test(connector)
  }
  return { status, clauseStart, alternative }
}

function numberFrom(value) {
  if (/^\d+$/.test(value)) return Number(value)
  const ten = value.indexOf("十")
  if (ten < 0) return ZH_ORDINALS.get(value) ?? NaN
  return (ten === 0 ? 1 : ZH_ORDINALS.get(value.slice(0, ten)) ?? NaN) * 10 +
    (ten === value.length - 1 ? 0 : ZH_ORDINALS.get(value.slice(ten + 1)) ?? NaN)
}

function parseCounts(before, after) {
  if (/\bcount\s*=\s*0\b/i.test(before + " " + after)) return { error: "invalid_count" }
  const values = []
  const collect = (text, pattern) => {
    for (const match of text.matchAll(pattern)) {
      const value = numberFrom(match[1])
      if (Number.isSafeInteger(value) && value > 0 && value <= 9999) values.push(value)
    }
  }
  collect(before, /(?:派给|并行|派发|派|启动|创建|安排|各|共|一共|用|使用|交给|交由)?\s*([1-9]\d{0,3}|[一二两三四五六七八九十]{1,3})\s*[个名位路]\s*(?:并行\s*)?(?:子体|子代理|成员)?\s*$/gu)
  collect(before, /\b(?:count|workers?|agents?|instances?|parallel)\s*[=:]?\s*([1-9]\d{0,3})\b/gi)
  const tail = after.slice(0, 120)
  collect(tail, /\b(?:count|workers?|agents?|instances?)\s*[=:]?\s*([1-9]\d{0,3})\b/gi)
  collect(tail, /(?:并行|派发?|创建子体|启动子体|开子体)\s*([1-9]\d{0,3}|[一二两三四五六七八九十]{1,3})\s*[个名位路次]?(?:\s*(?:并行|子体|子代理|成员))?/gu)
  collect(tail, /\b([1-9]\d{0,3})\s+(?:parallel\s+)?(?:workers?|agents?|instances?|subagents?)\b/gi)
  const unique = [...new Set(values)]
  return unique.length > 1 ? { error: "ambiguous_count" } : { count: unique[0] ?? null }
}

function effortOf(entry, masked, mention, previousEnd, nextStart) {
  let strongStart = lastIndexMatching(masked.slice(0, mention.start), SENTENCE_BREAK) + 1
  if (Number.isFinite(previousEnd) && previousEnd > strongStart) strongStart = previousEnd
  const before = masked.slice(Math.max(strongStart, mention.start - 180), mention.start)
  let after = masked.slice(mention.end, Math.min(nextStart ?? masked.length, mention.end + 180))
  const stop = after.search(SENTENCE_BREAK)
  if (stop >= 0) after = after.slice(0, stop)
  const candidates = []
  const collect = (text, pattern) => {
    for (const match of text.matchAll(pattern)) if (match[1]) candidates.push(match[1])
  }
  collect(after, new RegExp(`(?:推理档位|推理强度|档位|强度)\\s*(?:[:：=]|设为|设置为|选为|设定为|为|是|用|选)?\\s*${IDENT}`, "giu"))
  collect(after, /\b(?:reasoning[_ -]?effort|reasoning[_ -]?level|thinking[_ -]?level|effort)\b\s*(?:[:=]|is|to|of|at)\s*([A-Za-z][A-Za-z0-9_.-]{0,39}|default)\b/giu)
  collect(after, /\b(?:at|with|using|in|on)\s+(?:the\s+)?([A-Za-z][A-Za-z0-9_.-]{0,39}|default)\s+(?:effort|reasoning|thinking)\b/giu)
  collect(after, /\b([A-Za-z][A-Za-z0-9_.-]{0,39}|default)\s+(?:effort|reasoning|thinking)\b/giu)
  const direct = /^[\s(（\[【·:：=\-–—]*(?:(?:推理档位|推理强度|档位|强度)\s*(?:[:：=]|为|是|用|选)?\s*)?([A-Za-z][A-Za-z0-9_.-]{0,39}|默认|default)(?![A-Za-z0-9_.-])/iu.exec(after)
  if (direct) {
    const needle = direct[1].toLowerCase()
    if (needle === "default" || needle === "默认" || entry.efforts.some(effort => effort.toLowerCase() === needle)) {
      candidates.push(direct[1])
    }
  }
  collect(before, /([A-Za-z][A-Za-z0-9_.-]{0,39}|默认|default)\s*(?:档位|档|级别|推理档位|推理强度|强度)\s*(?:的|下|模式|来|使用|用|调用|执行|派发|交给|由)?\s*(?:用|使用|交给|交由|派给|安排|给)?\s*$/giu)
  collect(before, /\b(?:reasoning[_ -]?effort|reasoning[_ -]?level|thinking[_ -]?level|effort)\b\s*(?:[:=]|is|to|of|at)\s*([A-Za-z][A-Za-z0-9_.-]{0,39}|default)(?:\s*(?:档位|effort|reasoning|thinking))?\s*(?:的|for|to|use|using|with)?\s*$/giu)
  collect(before, /\b(?:with|at|using)\s+(?:the\s+)?([A-Za-z][A-Za-z0-9_.-]{0,39}|default)\s+(?:effort|reasoning|thinking)\b[^,.;\n]{0,32}$/giu)
  const found = new Map()
  for (const raw of candidates) {
    const value = raw.trim().toLowerCase()
    if (value === "default" || value === "默认") {
      found.set("default", "default")
      continue
    }
    const actual = entry.efforts.find(effort => effort.toLowerCase() === value)
    found.set(actual ? actual.toLowerCase() : "?" + value, actual ?? raw.trim())
  }
  if (found.size > 1) return { error: "ambiguous_effort" }
  if (!found.size) return { error: "missing_effort" }
  const [key, value] = [...found.entries()][0]
  if (key.startsWith("?")) return { error: "unsupported_effort" }
  if (key === "default") return entry.efforts.length ? { error: "unsupported_effort" } : { effort: "" }
  return { effort: value }
}

function unknownCandidates(masked, mentions) {
  const ranges = mentions.map(mention => [mention.start, mention.end])
  const covered = (start, end) => ranges.some(([left, right]) => start >= left && end <= right)
  const results = []
  const check = (match, candidate, context) => {
    const start = match.index + match[0].lastIndexOf(candidate)
    const end = start + candidate.length
    if (covered(start, end)) return
    const lower = candidate.toLowerCase()
    if (GENERIC.has(lower) || FILE_LIKE.test(lower)) return
    const modelLike = candidate.includes("/") || candidate.includes("@") || /\d/.test(candidate) || /模型|\bmodel\b/i.test(context)
    if (modelLike && /^[A-Za-z]/.test(candidate) && candidate.length >= 2) {
      results.push({ start, end, text: candidate, reason: "unknown_model" })
    }
  }
  for (const match of masked.matchAll(/(?:使用|采用|改用|换成|换为|调用|切换到?|指定|点名|交给|交由|派给)\s*(?:模型\s*)?([A-Za-z][A-Za-z0-9_./@-]{1,199})/gu)) {
    check(match, match[1], match[0])
  }
  for (const match of masked.matchAll(/\b(?:pick|choose|select|assign|delegate\s+to|route\s+to|switch\s+to|change\s+to|hand\s+to)\s+(?:the\s+)?(?:model\s+)?([A-Za-z][A-Za-z0-9_./@-]{1,199})/giu)) {
    check(match, match[1], match[0])
  }
  for (const match of masked.matchAll(/(?:用|使用)\s*(?:模型\s*)?([A-Za-z][A-Za-z0-9_./@-]{1,199})/gu)) {
    const tail = masked.slice(match.index + match[0].length, match.index + match[0].length + 24)
    if (/^(?:模型|model)\b/i.test(tail) || /(?:做|负责|执行|审查|复核|前端|后端|子体|子代理)/u.test(tail)) {
      check(match, match[1], match[0] + tail)
    }
  }
  for (const match of masked.matchAll(/\b(?:use|using)\s+(?:the\s+)?(?:model\s+)?([A-Za-z][A-Za-z0-9_./@-]{1,199})/giu)) {
    const tail = masked.slice(match.index + match[0].length, match.index + match[0].length + 32)
    if (/\b(?:model|to\s+(?:handle|lead|write|review|implement|do|work))\b/i.test(tail)) {
      check(match, match[1], match[0] + tail)
    }
  }
  return results
}

function hasGenericRoute(text) {
  ZH_GENERIC.lastIndex = 0
  EN_GENERIC.lastIndex = 0
  return ZH_GENERIC.test(text) || EN_GENERIC.test(text)
}

const WITHDRAW = /(?:取消|撤回|撤销|作废|不要|别|不用|不再|改回|恢复|回到|算了)[^。；;\n]{0,18}(?:模型|指定|点名|路由|调度|刚才|此前|之前|那个|选择|分工)|(?:取消|撤回|撤销)[^。；;\n]{0,14}(?:刚才|此前|之前|那个|选择|指定)|\b(?:cancel|revoke|withdraw|clear|reset|undo)\b[^.!?;\n]{0,24}\b(?:model|route|routing|assignment|choice|selection|instruction|previous)\b|\bback\s+to\s+(?:the\s+)?default\b/iu

export function parseRouteIntent(text, models) {
  if (typeof text !== "string" || !text.trim()) return { kind: "none" }
  const header = parseHeader(text)
  if (header) return header
  const catalog = Array.isArray(models) && models.length && Object.hasOwn(models[0] ?? {}, "provider")
    ? models
    : normalizeCatalog(models)
  const masked = maskQuotedText(text)
  if (!masked.trim()) return { kind: "none" }
  if (hasGenericRoute(masked)) return { kind: "invalid", reason: "generic_route" }
  const { aliases, effortNames } = aliasKeys(catalog)
  const mentions = findMentions(masked, aliases)
  if (unknownCandidates(masked, mentions).length) return { kind: "invalid", reason: "unknown_model" }
  if (!mentions.length) return WITHDRAW.test(masked) ? { kind: "withdraw_previous", revoked: [] } : { kind: "none" }

  const byId = new Map(catalog.map(entry => [entry.id, entry]))
  const routes = new Map()
  const revoked = new Set()
  let activated = false
  for (let index = 0; index < mentions.length; index += 1) {
    const mention = mentions[index]
    const previous = mentions[index - 1]
    const next = mentions[index + 1]
    const { status, clauseStart, alternative } = statusOf(masked, mention, index, mentions, effortNames)
    if (status === "ignored") continue
    activated = true
    if (status === "negated") {
      for (const id of mention.ids) {
        revoked.add(id)
        for (const key of [...routes.keys()]) if (key.startsWith(id + "\0")) routes.delete(key)
      }
      continue
    }
    if (alternative) return { kind: "invalid", reason: "ambiguous_route" }
    if (mention.ids.length !== 1) return { kind: "invalid", reason: "ambiguous_model" }
    const id = mention.ids[0]
    const entry = byId.get(id)
    if (!entry) return { kind: "invalid", reason: "unknown_model" }
    const previousEnd = previous && previous.end > clauseStart ? previous.end : undefined
    const effort = effortOf(entry, masked, mention, previousEnd, next?.start)
    if (effort.error) return { kind: "invalid", reason: effort.error }
    const after = masked.slice(mention.end, Math.min(next?.start ?? masked.length, mention.end + 180))
    const counts = parseCounts(masked.slice(clauseStart, mention.start), after)
    if (counts.error) return { kind: "invalid", reason: counts.error }
    revoked.delete(id)
    const key = id + "\0" + effort.effort
    routes.set(key, { id, effort: effort.effort, count: counts.count ?? routes.get(key)?.count ?? 1 })
  }
  if (activated) {
    return { kind: routes.size ? "named" : "withdrawn", routes: [...routes.values()], revoked: [...revoked] }
  }
  const sentences = new Map()
  for (const mention of mentions) {
    const start = lastIndexMatching(masked.slice(0, mention.start), SENTENCE_BREAK) + 1
    let end = mention.end
    while (end < masked.length && !SENTENCE_BREAK.test(masked[end])) end += 1
    const group = sentences.get(start) ?? { end, ids: new Set(), items: [] }
    for (const id of mention.ids) group.ids.add(id)
    group.items.push(mention)
    group.end = Math.max(group.end, end)
    sentences.set(start, group)
  }
  for (const [start, group] of sentences) {
    const fragment = masked.slice(start, group.end)
    const uncertain = /(?:都行|都可以|随便|任意|看情况|听你的|你决定|你选|whichever|whatever|^\s*either\b)/iu.test(fragment)
    if (uncertain && group.ids.size >= 2) return { kind: "invalid", reason: "ambiguous_route" }
  }
  return WITHDRAW.test(masked) ? { kind: "withdraw_previous", revoked: [] } : { kind: "none" }
}
