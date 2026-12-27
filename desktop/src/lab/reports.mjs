import {createHash, randomUUID} from "node:crypto"

const KEY = "reports_v1"
const DOMAIN_IDS = ["experimental", "math", "humanities"]
const MAX_TITLE = 120
const MAX_CLAIMS = 100

// Domain packs only shape the form, hints and export labels. They never write to the ledger.
const DOMAIN_PACKS = [
  {
    id: "experimental",
    name: {zh: "定量实验", en: "Quantitative experiments"},
    description: {
      zh: "记录样本量与重复单位、干预与对照、指标单位、去重规则和推断边界，避免把表格行或技术重复当作独立样本。",
      en: "Record sample size, the independent unit, comparison groups, measurement units, deduplication, and the limits of inference. Rows or technical replicates are not automatically independent samples.",
    },
    heading: {zh: "样本、设计与测量口径", en: "Samples, design, and measurement"},
    fields: [
      {id: "sample", label: {zh: "样本量与重复单位", en: "Sample size and independent unit"}, hint: {zh: "写明独立样本或实验单位的数量，不把表格行数或技术重复直接当作样本量。", en: "State how many independent samples or experimental units were used; rows and technical replicates are not automatically independent."}, placeholder: {zh: "例如：24 个独立盆；每盆 5 株幼苗", en: "e.g. 24 independent pots; 5 seedlings per pot"}},
      {id: "design", label: {zh: "干预与对照", en: "Intervention and comparison"}, hint: {zh: "分别写清处理组、对照组或观察性研究的比较对象。", en: "Describe the treatment group, control group, or the comparison used in an observational study."}, placeholder: {zh: "例如：处理组施氮，对照组不施氮", en: "e.g. nitrogen treatment versus no added nitrogen"}},
      {id: "metric", label: {zh: "指标、单位与测量方法", en: "Metric, unit, and measurement"}, hint: {zh: "写明主要指标、单位、计算口径和重复测量方式；没有测量到的指标不要填成结果。", en: "Name the primary metric, unit, calculation, and repeated-measurement procedure. Do not enter unmeasured outcomes."}, placeholder: {zh: "例如：萌发率（%）= 萌发种子数 / 播种种子数 × 100%", en: "e.g. germination rate (%) = germinated / sown seeds × 100%"}},
      {id: "dedup", label: {zh: "去重与排除规则", en: "Deduplication and exclusions"}, hint: {zh: "说明重复记录如何识别、哪些记录不进入主分析；敏感性分析的剔除规则单独注明。", en: "Explain how duplicate records were identified and what stays out of the primary analysis; note sensitivity-analysis exclusions separately."}, placeholder: {zh: "例如：按盆编号去重；缺株高不视为缺萌发记录", en: "e.g. deduplicate by pot ID; missing height is not missing germination"}},
      {id: "inference", label: {zh: "推断与表述边界", en: "Inference limits"}, hint: {zh: "区分描述性结果、统计检验与因果表述；未完成的分析标记为未完成。", en: "Separate descriptive results, statistical tests, and causal claims; mark unfinished analyses as unfinished."}, placeholder: {zh: "例如：仅描述该试点样本，未作统计推断或因果推广", en: "e.g. descriptive pilot only; no statistical or causal generalization"}},
    ],
  },
  {
    id: "math",
    name: {zh: "理论数学", en: "Theoretical mathematics"},
    description: {
      zh: "分开记录定义、假设、定理依赖、证明方法与反例边界；不把摘要、猜想或未核对的推导当成证明。",
      en: "Keep definitions, assumptions, theorem dependencies, proof strategy, and counterexample boundaries separate. An abstract, conjecture, or unchecked derivation is not a proof.",
    },
    heading: {zh: "定义、假设与证明边界", en: "Definitions, assumptions, and proof scope"},
    fields: [
      {id: "definitions", label: {zh: "核心定义与记号", en: "Definitions and notation"}, hint: {zh: "列出结论涉及的定义、符号和量词范围，避免同一记号在不同段落下改变含义。", en: "List definitions, symbols, and quantifier scope; keep notation consistent across the statement."}, placeholder: {zh: "例如：设 n 为独立样本数；极限均指 n → ∞", en: "e.g. let n be the sample size; limits are taken as n → ∞"}},
      {id: "assumptions", label: {zh: "假设条件", en: "Assumptions"}, hint: {zh: "逐条写出假设及其适用范围；局部假设不要写成全局条件。", en: "State each assumption and where it applies; do not present a local hypothesis as global."}, placeholder: {zh: "例如：样本独立同分布；具有有限二阶矩", en: "e.g. independent and identically distributed with finite second moments"}},
      {id: "dependencies", label: {zh: "定理与引理依赖链", en: "Theorem dependencies"}, hint: {zh: "写明依赖结果、版本、定理号或条件；尚未核对的结果不要标为已证明。", en: "Name results, versions, theorem numbers, or conditions you depend on; unchecked results are not established proofs."}, placeholder: {zh: "例如：引理 2（条件 A）→ 定理 3 → 本结论", en: "e.g. Lemma 2 (condition A) → Theorem 3 → this claim"}},
      {id: "proof", label: {zh: "证明方法与关键步骤", en: "Proof strategy and key steps"}, hint: {zh: "概述证明策略、关键构造或不等式；完整推导留在原稿并给出可回查定位。", en: "Summarize the strategy, key construction, or inequality; keep the complete derivation in the manuscript with a locator."}, placeholder: {zh: "例如：尾部概率估计结合 Borel–Cantelli 引理", en: "e.g. tail estimate combined with the Borel–Cantelli lemma"}},
      {id: "boundary", label: {zh: "反例与失效边界", en: "Counterexamples and limits"}, hint: {zh: "记录已知反例、失效条件或尚未覆盖的情形，不把未发现反例写成对任意情形成立。", en: "Record known counterexamples, failing conditions, or uncovered cases. Not finding a counterexample is not a universal proof."}, placeholder: {zh: "例如：去掉独立性假设后，此例不收敛", en: "e.g. this sequence fails to converge without independence"}},
    ],
  },
  {
    id: "humanities",
    name: {zh: "人文史料", en: "Humanities and historical sources"},
    description: {
      zh: "区分影印原件、整理本与二手转引，记录史料类型、年代版本、馆藏卷页、原句及异文；OCR 与转引保留待校标记。",
      en: "Distinguish facsimiles, edited editions, and secondary citations. Record source type, date and edition, holdings and pages, original wording, and variants; keep OCR and citation uncertainties visible.",
    },
    heading: {zh: "史料、版本与原文证据", en: "Sources, editions, and textual evidence"},
    fields: [
      {id: "sourceType", label: {zh: "史料类型", en: "Source type"}, hint: {zh: "区分档案、方志、书信、报刊、实物拓片或二手考证等。", en: "Identify archives, gazetteers, letters, periodicals, inscriptions, or secondary scholarship."}, placeholder: {zh: "例如：地方志（影印本）", en: "e.g. local gazetteer, facsimile edition"}},
      {id: "edition", label: {zh: "年代、版本与责任者", en: "Date, edition, and attribution"}, hint: {zh: "写明成书或刊刻年代、版本、卷次及责任者；存疑处直接标注。", en: "Give date, edition, volume, and attribution; state uncertainty explicitly."}, placeholder: {zh: "例如：清道光年间刻本；卷一；作者待考", en: "e.g. Daoguang-era block print; vol. 1; attribution uncertain"}},
      {id: "archive", label: {zh: "馆藏、卷册与页码", en: "Repository, volume, and page"}, hint: {zh: "记录馆藏号、卷册、叶码或影印页码，便于回到原页核对。", en: "Record repository identifiers, volumes, leaves, or facsimile page numbers for return to the original."}, placeholder: {zh: "例如：馆藏号 …；卷三，叶十二正背", en: "e.g. repository ID …; vol. 3, folio 12 recto–verso"}},
      {id: "quote", label: {zh: "原句与译文", en: "Original wording and translation"}, hint: {zh: "区分原文摘录、现代译文和作者解释；译文不应替代原句作为唯一依据。", en: "Keep quotation, modern translation, and author's explanation distinct; a translation does not replace the original as sole evidence."}, placeholder: {zh: "原文：…；译文（如有）：…", en: "Original: …; translation (if any): …"}},
      {id: "variants", label: {zh: "异文、转引与 OCR 待校", en: "Variants, citations, and OCR checks"}, hint: {zh: "标明孤证、异文、二手转引及 OCR 不确定处；未核原书时不要写成已见原书。", en: "Flag isolated witnesses, variants, secondary citations, and uncertain OCR; not checking the original is not the same as seeing it."}, placeholder: {zh: "例如：OCR 待校“巳/已”；转引自某文集，未见原刊", en: "e.g. OCR uncertain 巳/已; cited in a collection, original not consulted"}},
    ],
  },
]

const KINDS = [
  {id: "weekly", label: {zh: "周报", en: "Weekly report"}, format: "markdown", ext: "md", actionLabel: {zh: "导出周报（Markdown）", en: "Export weekly report (Markdown)"}, description: {zh: "汇总所选结论、方法、限定、来源和领域字段；可编辑 Markdown，不调用模型或上传。", en: "Collect selected conclusions, methods, limitations, evidence, and domain fields as editable Markdown; no model call or upload."}},
  {id: "meeting", label: {zh: "组会 PPTX", en: "Group meeting PPTX"}, format: "pptx", ext: "pptx", actionLabel: {zh: "导出组会幻灯片（PPTX）", en: "Export meeting slides (PPTX)"}, description: {zh: "由本机 python-pptx 渲染器生成可编辑演示稿；无渲染环境时可改用下方组会提纲。", en: "Build an editable deck with the local python-pptx renderer; use the meeting outline below when no renderer is available."}},
  {id: "meeting-outline", label: {zh: "组会提纲（Markdown）", en: "Meeting outline (Markdown)"}, format: "markdown", ext: "md", actionLabel: {zh: "导出组会提纲（Markdown）", en: "Export meeting outline (Markdown)"}, description: {zh: "与组会 PPTX 使用同一套文本提纲；不需要 Python 或渲染服务。", en: "Uses the same text outline as the meeting PPTX; requires no Python or renderer."}},
  {id: "poster", label: {zh: "海报提纲", en: "Poster outline"}, format: "markdown", ext: "md", actionLabel: {zh: "导出海报提纲（Markdown）", en: "Export poster outline (Markdown)"}, description: {zh: "生成标题区、核心信息、方法口径、依据与局限等可编辑分区提纲；不自动排版海报。", en: "Generate editable section prompts for the title, core message, methods, evidence, and limits; this is not an automatic poster layout."}},
  {id: "defense", label: {zh: "答辩提纲", en: "Defense outline"}, format: "markdown", ext: "md", actionLabel: {zh: "导出答辩提纲（Markdown）", en: "Export defense outline (Markdown)"}, description: {zh: "按结论、证据链、局限和未决问题整理陈述提纲；不预写未经记录支持的答辩答案。", en: "Organize the defense around claims, evidence, limitations, and open questions; does not invent answers unsupported by the record."}},
  {id: "storyboard", label: {zh: "视频分镜提纲", en: "Video storyboard outline"}, format: "markdown", ext: "md", actionLabel: {zh: "导出视频分镜提纲（Markdown）", en: "Export storyboard outline (Markdown)"}, description: {zh: "输出镜头、画面文字、旁白提示与来源的可编辑分镜提纲；不配音、不渲染视频、不上传。", en: "Output editable shots, on-screen text, narration prompts, and sources; no voice-over, video rendering, or upload."}},
  {id: "weekly-docx", label: {zh: "周报 DOCX（Word）", en: "Weekly report DOCX (Word)"}, format: "docx", ext: "docx", actionLabel: {zh: "导出周报（DOCX）", en: "Export weekly report (DOCX)"}, description: {zh: "把现有周报 Markdown 交给本机 DOCX 渲染器，生成可编辑 Word 文件；无渲染环境时仍可使用原有周报 Markdown。", en: "Passes the existing weekly Markdown to the local DOCX renderer for an editable Word file; the original Markdown weekly report remains available when no renderer is installed."}},
  {id: "meeting-html", label: {zh: "组会 HTML（离线打印）", en: "Group meeting HTML (offline print)"}, format: "html", ext: "html", actionLabel: {zh: "导出组会 HTML", en: "Export meeting HTML"}, description: {zh: "用已有组会内容生成自包含离线网页，可在浏览器查看并按部分分页打印；不含脚本、远程资源或网络请求。", en: "Builds a self-contained offline page from the existing meeting content for on-screen viewing and paginated printing; no scripts, remote resources, or network requests."}},
  {id: "poster-html", label: {zh: "科研海报 HTML（可打印）", en: "Research poster HTML (printable)"}, format: "html", ext: "html", actionLabel: {zh: "导出科研海报 HTML", en: "Export research poster HTML"}, description: {zh: "用同一组结论、方法、图注定位、来源与局限排出可打印的科研海报；自包含离线文件，不含脚本、图像抓取或网络资源。", en: "Lays out the same conclusions, methods, caption locators, evidence, and limitations as a printable research poster; a self-contained offline file with no scripts, image fetching, or network resources."}},
]

const KIND_IDS = KINDS.map(item => item.id)
const busies = new Set()

function say(ctx, zh, en) {
  return ctx.zh ? zh : en
}

async function exclusive(ctx, run) {
  const key = ctx.dir || ctx.id || "reports"
  if (busies.has(key)) {
    throw new Error(say(ctx, "科研表达正在导出或保存，请等待当前操作结束。", "Research expression is already exporting or saving. Wait for it to finish."))
  }
  busies.add(key)
  try {
    return await run()
  } finally {
    busies.delete(key)
  }
}

function cleanText(value, max = 16000) {
  if (typeof value !== "string") return ""
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, max)
}

function singleLine(value, max = 240) {
  return cleanText(value, max).replace(/\s+/g, " ").trim().slice(0, max)
}

function pick(value, zh) {
  if (!value) return ""
  return zh ? value.zh : value.en
}

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function packById(id) {
  return DOMAIN_PACKS.find(pack => pack.id === id) || null
}

function kindById(id) {
  return KINDS.find(kind => kind.id === id) || null
}

function emptyFields() {
  return Object.create(null)
}

function normalizeDomainValues(domain, raw) {
  const pack = packById(domain)
  const values = Object.create(null)
  if (!pack || !isObject(raw)) return values
  for (const field of pack.fields) {
    if (!Object.hasOwn(raw, field.id)) continue
    const value = raw[field.id]
    if (value === null || value === undefined) continue
    values[field.id] = cleanText(String(value), 4000)
  }
  return values
}

function normalizeFields(raw) {
  const result = emptyFields()
  if (!isObject(raw)) return result
  for (const claimId of Object.keys(raw)) {
    if (!claimId || claimId.length > 200) continue
    const byDomain = raw[claimId]
    if (!isObject(byDomain)) continue
    const claimFields = emptyFields()
    for (const domain of DOMAIN_IDS) {
      if (!Object.hasOwn(byDomain, domain)) continue
      const values = normalizeDomainValues(domain, byDomain[domain])
      if (Object.keys(values).some(key => values[key])) claimFields[domain] = values
    }
    if (Object.keys(claimFields).length) result[claimId] = claimFields
  }
  return result
}

function normalizeStore(raw) {
  const source = isObject(raw) ? raw : {}
  const active = DOMAIN_IDS.includes(source.settings?.activeDomain) ? source.settings.activeDomain : null
  const records = Array.isArray(source.records)
    ? source.records.filter(record => isObject(record) &&
        typeof record.id === "string" &&
        KIND_IDS.includes(record.kind) &&
        Number.isSafeInteger(record.version) &&
        record.version > 0 &&
        Array.isArray(record.claims) &&
        Array.isArray(record.dependencies))
    : []
  const highest = records.reduce((max, record) => Math.max(max, record.version), 0)
  const savedNext = Number.isSafeInteger(source.nextVersion) && source.nextVersion > 0 ? source.nextVersion : 1
  return {
    version: 1,
    settings: {activeDomain: active},
    fields: normalizeFields(source.fields),
    records,
    nextVersion: Math.max(savedNext, highest + 1),
  }
}

async function readStore(ctx) {
  return normalizeStore(await ctx.read(KEY, null))
}

function plainFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([claimId, byDomain]) => [
    claimId,
    Object.fromEntries(Object.entries(byDomain).map(([domain, values]) => [
      domain,
      Object.fromEntries(Object.entries(values)),
    ])),
  ]))
}

function visibleClaims(snapshot) {
  const claims = Array.isArray(snapshot.claims) ? snapshot.claims : []
  return claims.filter(claim => isObject(claim) && typeof claim.id === "string" && claim.id &&
    claim.withdrawn !== true && claim.active !== false)
}

function claimsMap(snapshot) {
  const map = new Map()
  for (const claim of Array.isArray(snapshot.claims) ? snapshot.claims : []) {
    if (isObject(claim) && typeof claim.id === "string" && claim.id) map.set(claim.id, claim)
  }
  return map
}

function revisionOf(claim) {
  return Number.isSafeInteger(claim?.revision) ? claim.revision : 0
}

function normalizedNotes(rawNotes) {
  if (!Array.isArray(rawNotes)) return []
  return rawNotes
    .filter(note => isObject(note))
    .map(note => ({kind: typeof note.kind === "string" ? note.kind : "note", text: cleanText(note.text, 4000)}))
    .filter(note => note.text)
}

function normalizedEvidence(rawFiles) {
  if (!Array.isArray(rawFiles)) return []
  return rawFiles
    .filter(file => isObject(file))
    .map(file => ({
      path: singleLine(file.path, 1000),
      role: singleLine(file.role, 40).toLowerCase(),
      digest: singleLine(file.digest, 128).toLowerCase(),
      status: singleLine(file.status, 40).toLowerCase(),
      locator: singleLine(file.locator, 2000),
    }))
    .filter(file => file.path || file.locator || file.digest)
}

function claimBase(claim) {
  return {
    claim: cleanText(claim.claim, 24000),
    method: cleanText(claim.method, 12000),
    limitations: cleanText(claim.limitations, 12000),
    authorChecked: claim.authorChecked === true,
    notes: normalizedNotes(claim.notes),
    evidence: normalizedEvidence(claim.files),
  }
}

function fingerprintClaim(claim) {
  const base = claimBase(claim)
  return createHash("sha256").update(JSON.stringify({
    claim: base.claim,
    method: base.method,
    limitations: base.limitations,
    authorChecked: base.authorChecked,
    notes: base.notes,
    evidence: base.evidence,
  })).digest("hex")
}

function domainValuesFor(store, domain, claimId, overrides = null) {
  if (!domain) return []
  const pack = packById(domain)
  if (!pack) return []
  let raw
  if (overrides && Object.hasOwn(overrides, claimId)) {
    raw = overrides[claimId]
  } else {
    raw = Object.hasOwn(store.fields, claimId) && Object.hasOwn(store.fields[claimId], domain)
      ? store.fields[claimId][domain]
      : null
  }
  const values = normalizeDomainValues(domain, raw)
  return pack.fields.map(field => ({id: field.id, label: field.label, value: values[field.id] || ""}))
}

function makeClaimSnapshot(claim, domain, fieldValues) {
  const base = claimBase(claim)
  return {
    id: String(claim.id),
    revision: revisionOf(claim),
    ...base,
    domainFields: fieldValues.filter(field => field.value).map(field => ({id: field.id, label: field.label, value: field.value})),
  }
}

function domainPackView(pack, zh) {
  return {
    id: pack.id,
    name: pick(pack.name, zh),
    description: pick(pack.description, zh),
    heading: pick(pack.heading, zh),
    fields: pack.fields.map(field => ({
      id: field.id,
      label: pick(field.label, zh),
      hint: pick(field.hint, zh),
      placeholder: pick(field.placeholder, zh),
    })),
  }
}

function kindView(kind, zh) {
  return {
    id: kind.id,
    label: pick(kind.label, zh),
    format: kind.format,
    ext: kind.ext,
    actionLabel: pick(kind.actionLabel, zh),
    description: pick(kind.description, zh),
  }
}

function computeFreshness(record, map) {
  const changes = []
  let unavailable = false
  let outdated = false
  for (const dep of record.dependencies) {
    const claim = map.get(dep.id)
    if (!claim || claim.withdrawn === true || claim.active === false) {
      unavailable = true
      changes.push({id: dep.id, kind: "unavailable"})
      continue
    }
    if (revisionOf(claim) !== dep.revision) {
      outdated = true
      changes.push({id: dep.id, kind: "revision", from: dep.revision, to: revisionOf(claim)})
      continue
    }
    if (fingerprintClaim(claim) !== dep.fingerprint) {
      outdated = true
      changes.push({id: dep.id, kind: "content", from: dep.revision, to: revisionOf(claim)})
    }
  }
  return {stale: unavailable || outdated, unavailable, outdated, changes}
}

function recordView(record, map) {
  return {...record, freshness: computeFreshness(record, map)}
}

function storeView(store, snapshot, zh) {
  const map = claimsMap(snapshot)
  const records = store.records
    .map(record => recordView(record, map))
    .sort((left, right) => right.version - left.version)
  return {
    activeDomain: store.settings.activeDomain,
    domains: DOMAIN_PACKS.map(pack => domainPackView(pack, zh)),
    kinds: KINDS.map(kind => kindView(kind, zh)),
    fields: plainFields(store.fields),
    records,
    nextVersion: store.nextVersion,
  }
}

function roleLabel(role, zh) {
  switch (role) {
    case "input": return zh ? "输入数据" : "input"
    case "script": return zh ? "脚本" : "script"
    case "output": return zh ? "输出" : "output"
    case "log": return zh ? "日志" : "log"
    case "source": return zh ? "来源资料" : "source material"
    default: return role || (zh ? "未标注类型" : "type not recorded")
  }
}

function statusLabel(status, zh) {
  switch (status) {
    case "verified": return zh ? "已固定文件摘要，未实时重读" : "file digest pinned; not rechecked live"
    case "changed": return zh ? "内容已变化" : "content changed"
    case "missing": return zh ? "文件缺失" : "file missing"
    case "unavailable": return zh ? "无法读取" : "unavailable"
    case "unverified": return zh ? "未校验" : "not verified"
    default: return zh ? "状态未知" : "status unknown"
  }
}

function noteLabel(kind, zh) {
  switch (kind) {
    case "counter": return zh ? "反例" : "counterexample"
    case "limit": return zh ? "局限备注" : "limitation note"
    case "question": return zh ? "未决问题" : "open question"
    case "author": return zh ? "作者备注" : "author note"
    default: return zh ? "备注" : "note"
  }
}

function evidenceLine(file, zh) {
  const path = file.path || (zh ? "未登记路径" : "path not recorded")
  const parts = [
    roleLabel(file.role, zh),
    zh ? `状态：${statusLabel(file.status, zh)}` : `status: ${statusLabel(file.status, false)}`,
  ]
  if (file.locator) parts.push(zh ? `定位/图注：${file.locator}` : `locator/caption: ${file.locator}`)
  if (file.digest) parts.push(zh ? `SHA-256 前缀：${file.digest.slice(0, 12)}…` : `SHA-256 prefix: ${file.digest.slice(0, 12)}…`)
  else parts.push(zh ? "未记录 SHA-256" : "SHA-256 not recorded")
  return `${path}（${parts.join("；")}）`
}

function missingMethod(zh) {
  return zh ? "记录中未填写方法。" : "No method was recorded."
}

function missingLimits(zh) {
  return zh
    ? "记录中未填写明确局限；这不代表没有局限，请作者核对。"
    : "No explicit limitation was recorded. This does not mean there are none; check before sharing."
}

function missingClaim(zh) {
  return zh ? "记录中未填写结论正文。" : "No statement text was recorded."
}

function missingEvidence(zh) {
  return zh ? "记录中未登记依据路径。" : "No evidence paths were recorded."
}

function missingDomainFields(zh) {
  return zh ? "记录中未填写该领域字段。" : "No fields were recorded for this domain pack."
}

function missingNext(zh) {
  return zh ? "记录中未填写下一步。" : "No next step was recorded."
}

function mdList(label, value) {
  const lines = cleanText(value).split("\n")
  const first = lines[0] || ""
  const rest = lines.slice(1).map(line => `  ${line}`).join("\n")
  return `- **${label}**：${first}${rest ? `\n${rest}` : ""}`
}

function domainFieldPairs(claim, zh) {
  if (!claim.domainFields?.length) return []
  return claim.domainFields.map(field => [pick(field.label, zh), field.value])
}

function basisLine(draft) {
  const zh = draft.zh
  const version = draft.version == null
    ? (zh ? "预览（尚未保存）" : "preview (not yet saved)")
    : (zh ? `版本 v${draft.version}` : `version v${draft.version}`)
  const basis = draft.claims.map(claim => `${claim.id}@r${claim.revision}`).join("; ")
  return `${version} · ${basis}`
}

function commonHeader(draft, docType) {
  const zh = draft.zh
  return [
    `# ${draft.title}`,
    "",
    `> ${docType} · ${zh ? "项目" : "Project"}：${draft.projectName || (zh ? "当前项目" : "current project")}`,
    draft.domainPack ? `> ${zh ? "领域字段包" : "Domain pack"}：${pick(draft.domainPack.name, zh)}` : null,
    `> ${zh ? "依据快照" : "Evidence snapshot"}：${basisLine(draft)}`,
    `> ${zh ? "生成时间" : "Generated at"}：${new Date(draft.createdAt).toISOString()}`,
    `> ${zh ? "说明" : "Note"}：${zh ? "仅整理作者登记并由本次选择的内容；结论、限定与来源不等于独立验证。" : "Only the author's recorded content selected for this output is organized here; a conclusion, limitation, or source is not independent verification."}`,
    "",
  ].filter(line => line !== null)
}

function buildWeekly(draft) {
  const zh = draft.zh
  const lines = commonHeader(draft, zh ? "科研周报（可编辑 Markdown）" : "Weekly research report (editable Markdown)")
  lines.push(`## ${zh ? "本周结论、方法与限定" : "Conclusions, methods, and limitations"}`, "")
  draft.claims.forEach((claim, index) => {
    lines.push(`### ${index + 1}. ${zh ? "结论" : "Conclusion"} · ${zh ? "修订" : "revision"} ${claim.revision}`, "")
    lines.push(`**${zh ? "结论" : "Statement"}**`, "", claim.claim || missingClaim(zh), "")
    lines.push(mdList(zh ? "方法" : "Method", claim.method || missingMethod(zh)), "")
    lines.push(mdList(zh ? "适用条件与局限" : "Qualifications and limitations", claim.limitations || missingLimits(zh)), "")
    lines.push(mdList(zh ? "作者检查" : "Author check", claim.authorChecked
      ? (zh ? "作者自述已检查；不等同于复算、内容比对或独立验证。" : "Author reports checking it; this is not recomputation, content comparison, or independent verification.")
      : (zh ? "记录中未标注作者检查。" : "No author check was recorded.")), "")
    lines.push(`**${zh ? "来源与定位" : "Evidence and locators"}**`, "")
    if (claim.evidence.length) {
      for (const file of claim.evidence) lines.push(mdList(zh ? "依据" : "Evidence", evidenceLine(file, zh)))
    } else {
      lines.push(`- ${missingEvidence(zh)}`)
    }
    lines.push("")
    if (claim.notes.length) {
      lines.push(`**${zh ? "记录中的备注（不是独立审查结论）" : "Recorded notes (not independent review findings)"}**`, "")
      for (const note of claim.notes) lines.push(mdList(noteLabel(note.kind, zh), note.text))
      lines.push("")
    }
    if (draft.domainPack) {
      lines.push(`**${zh ? "领域字段" : "Domain fields"}｜${pick(draft.domainPack.heading, zh)}**`, "")
      if (claim.domainFields.length) {
        for (const [label, value] of domainFieldPairs(claim, zh)) {
          lines.push(`- **${label}**：${cleanText(value).replace(/\n/g, "；")}`)
        }
      } else {
        lines.push(`- ${missingDomainFields(zh)}`)
      }
      lines.push("")
    }
  })
  lines.push(`## ${zh ? "项目简报中的下一步（生成时记录）" : "Next step from the project brief (captured at export)"}`, "")
  lines.push(draft.brief.next || missingNext(zh), "")
  lines.push(`## ${zh ? "导出说明" : "Export notes"}`, "")
  lines.push(zh
    ? "- 本文件由作者主动导出，仅保存在本机；未上传材料、未调用模型、未触发独立审查。\n- 本文件锁定上方修订；后续结论或证据状态变化不会改写它。重新导出会新建版本或文件，不覆盖旧件。"
    : "- Exported by the author to a local file; no material was uploaded, no model was called, and no independent review was triggered.\n- This file is pinned to the revisions above. Later changes to claims or evidence status do not rewrite it. Exporting again creates a new version or file without overwriting the old one.")
  return lines.join("\n").trim() + "\n"
}

function compactText(value) {
  return singleLine(value, 24000)
}

const NUMERIC_TOKEN = /[+\-−＋]?(?:(?:\p{Nd}+(?:[.,]\p{Nd}+)*|[.．]\p{Nd}+)(?:[eE][+\-−]?\p{Nd}+)?)(?:[ \t]*[%％‰])?(?:(?:\s*[/／]\s*|\s*[–—~～]\s*)[+\-−＋]?(?:\p{Nd}+(?:[.,]\p{Nd}+)*)(?:[ \t]*[%％‰])?)*/gu

function isSentenceBoundary(chars, index) {
  const ch = chars[index]
  if (/[。！？；!?;]/.test(ch)) return true
  if (ch !== ".") return false
  const before = chars[index - 1] || ""
  const after = chars[index + 1] || ""
  // A period between digits is a decimal point, not the end of a sentence.
  return !(/\p{Nd}/u.test(before) && /\p{Nd}/u.test(after))
}

function ellipsisBase(chars, max) {
  const text = chars.join("")
  let limit = Math.max(1, max - 1)
  for (const match of text.matchAll(NUMERIC_TOKEN)) {
    const start = match.index
    const end = start + match[0].length
    if (start < limit && limit < end) {
      limit = start
      break
    }
  }
  // Do not leave a dangling sign, operator, decimal point, or separator before the ellipsis.
  return chars.slice(0, limit).join("").replace(/[，,、：:；;＝=<≤≥>+\-−＋/／、（(【\[{.\s]+$/u, "").trimEnd()
}

function truncateHeadline(text, max = 72) {
  const chars = Array.from(text)
  if (chars.length <= max) return text
  const head = chars.slice(0, max)
  for (let cursor = head.length - 1; cursor >= Math.floor(max * 0.45); cursor -= 1) {
    if (isSentenceBoundary(chars, cursor)) {
      const candidate = head.slice(0, cursor + 1).join("").trim()
      if (candidate.length >= Math.floor(max * 0.35)) return candidate
    }
  }
  const base = ellipsisBase(chars, max)
  return base ? `${base}…` : "…"
}

function buildMeetingSlides(draft) {
  const zh = draft.zh
  const version = draft.version == null
    ? (zh ? "预览" : "preview")
    : `v${draft.version}`
  return draft.claims.map(claim => {
    const flat = compactText(claim.claim)
    const title = flat ? truncateHeadline(flat) : (zh ? "结论（未填写）" : "Conclusion (not recorded)")
    const lines = []
    if (!flat || title !== flat) lines.push(`${zh ? "结论原文" : "Full statement"}：${claim.claim || missingClaim(zh)}`)
    lines.push(`${zh ? "方法" : "Method"}：${claim.method || missingMethod(zh)}`)
    lines.push(`${zh ? "适用条件与局限" : "Qualifications and limitations"}：${claim.limitations || missingLimits(zh)}`)
    for (const note of claim.notes) lines.push(`${noteLabel(note.kind, zh)}：${note.text}`)
    if (draft.domainPack) {
      if (claim.domainFields.length) {
        for (const [label, value] of domainFieldPairs(claim, zh)) {
          lines.push(`${pick(draft.domainPack.name, zh)} · ${label}：${singleLine(value, 4000)}`)
        }
      } else {
        lines.push(`${pick(draft.domainPack.name, zh)} · ${pick(draft.domainPack.heading, zh)}：${missingDomainFields(zh)}`)
      }
    }
    const evidence = claim.evidence.length
      ? claim.evidence.map(file => evidenceLine(file, zh)).join("；")
      : missingEvidence(zh)
    const source = `${zh ? "结论 ID" : "Claim ID"} ${claim.id} · ${zh ? "修订" : "revision"} ${claim.revision} · ${zh ? "报告" : "report"} ${version} · ${zh ? "作者检查" : "author check"}：${claim.authorChecked ? (zh ? "自述已检查" : "reported") : (zh ? "未记录" : "not recorded")}；${zh ? "依据" : "Evidence"}：${evidence}`
    return {title, lines, source}
  })
}

function buildMeetingOutline(draft) {
  const zh = draft.zh
  const slides = buildMeetingSlides(draft)
  const lines = commonHeader(draft, zh ? "组会提纲（可编辑 Markdown；无 PPTX 渲染）" : "Group meeting outline (editable Markdown; no PPTX rendering)")
  slides.forEach((slide, index) => {
    lines.push(`## ${index + 1}. ${slide.title}`, "")
    for (const line of slide.lines) {
      const parts = cleanText(line).split("\n")
      lines.push(`- ${parts[0] || ""}`)
      for (const part of parts.slice(1)) lines.push(`  ${part}`)
    }
    lines.push("")
    lines.push(`> ${zh ? "来源" : "Source"}：${slide.source}`, "")
  })
  lines.push(zh
    ? "> 导出说明：仅文本提纲；未生成或上传演示文件，未调用模型或独立审查。后续修订不会改写本文件。"
    : "> Export note: text outline only; no presentation file was generated or uploaded, and no model or independent review was called. Later revisions do not rewrite this file.")
  return lines.join("\n").trim() + "\n"
}

function buildPoster(draft) {
  const zh = draft.zh
  const lines = commonHeader(draft, zh ? "海报提纲（可编辑文本分区；不是成品海报）" : "Poster outline (editable text sections; not a finished poster)")
  lines.push(`## ${zh ? "标题区" : "Title area"}`, "", `- ${zh ? "主标题" : "Title"}：${draft.title}`, "")
  if (draft.brief.goal) lines.push(`- ${zh ? "项目目标（生成时记录）" : "Project goal (captured at export)"}：${draft.brief.goal.replace(/\n/g, " ")}`, "")
  lines.push(`## ${zh ? "核心信息区" : "Core message area"}`, "")
  draft.claims.forEach((claim, index) => {
    lines.push(`- **${zh ? "结论" : "Conclusion"} ${index + 1}（${zh ? "修订" : "rev."} ${claim.revision}）**：${(claim.claim || missingClaim(zh)).replace(/\n/g, " ")}`)
  })
  lines.push("", `## ${zh ? "方法与口径区（逐条对应结论）" : "Methods and scope (mapped to each conclusion)"}`, "")
  draft.claims.forEach((claim, index) => {
    lines.push(`### ${zh ? "结论" : "Conclusion"} ${index + 1} · ${zh ? "修订" : "revision"} ${claim.revision}`, "")
    lines.push(mdList(zh ? "方法" : "Method", claim.method || missingMethod(zh)), "")
    if (draft.domainPack) {
      lines.push(`- **${zh ? "领域字段" : "Domain fields"}｜${pick(draft.domainPack.name, zh)} · ${pick(draft.domainPack.heading, zh)}**`)
      if (claim.domainFields.length) {
        for (const [label, value] of domainFieldPairs(claim, zh)) lines.push(`  - ${label}：${cleanText(value).replace(/\n/g, "；")}`)
      } else {
        lines.push(`  - ${missingDomainFields(zh)}`)
      }
      lines.push("")
    } else {
      lines.push("")
    }
  })
  lines.push(`## ${zh ? "依据、图注定位与局限区" : "Evidence, caption locators, and limitations"}`, "")
  for (const claim of draft.claims) {
    lines.push(`### ${zh ? "结论" : "Conclusion"} · ${zh ? "修订" : "revision"} ${claim.revision}`, "")
    lines.push(mdList(zh ? "适用条件与局限" : "Qualifications and limitations", claim.limitations || missingLimits(zh)), "")
    if (claim.evidence.length) {
      for (const file of claim.evidence) lines.push(mdList(zh ? "来源/图注定位" : "Source/caption locator", evidenceLine(file, zh)))
    } else {
      lines.push(`- ${missingEvidence(zh)}`)
    }
    if (claim.notes.length) {
      lines.push("", `- **${zh ? "必须与其他内容分开标出的未决备注" : "Unresolved notes to label separately"}**`)
      for (const note of claim.notes) lines.push(`  - ${noteLabel(note.kind, zh)}：${note.text.replace(/\n/g, "；")}`)
    }
    lines.push("")
  }
  lines.push(`## ${zh ? "下一步与交流区" : "Next step and discussion"}`, "", draft.brief.next || missingNext(zh), "")
  lines.push(zh
    ? "> 导出说明：这是可编辑的文字分区提纲，不包含自动海报排版或生成图像；默认仅保存在本机。后续修订不会改写本文件。"
    : "> Export note: this is an editable text-section outline, not automatic poster layout or generated imagery; it is saved locally only. Later revisions do not rewrite it.")
  return lines.join("\n").trim() + "\n"
}

function buildDefense(draft) {
  const zh = draft.zh
  const lines = commonHeader(draft, zh ? "答辩提纲（可编辑 Markdown）" : "Defense outline (editable Markdown)")
  lines.push(`## ${zh ? "开场与核心论点" : "Opening and core statements"}`, "")
  if (draft.brief.goal) lines.push(`- **${zh ? "研究目标（项目简报，生成时记录）" : "Research goal (project brief at export)"}**：${draft.brief.goal.replace(/\n/g, " ")}`, "")
  draft.claims.forEach((claim, index) => {
    lines.push(`- **${zh ? "结论" : "Conclusion"} ${index + 1}（${zh ? "修订" : "revision"} ${claim.revision}）**：${(claim.claim || missingClaim(zh)).replace(/\n/g, " ")}`)
  })
  lines.push("", `## ${zh ? "逐条证据链：方法、依据与定位" : "Evidence chain for each statement: method and sources"}`, "")
  draft.claims.forEach((claim, index) => {
    lines.push(`### ${zh ? "结论" : "Conclusion"} ${index + 1} · ${zh ? "修订" : "revision"} ${claim.revision}`, "")
    lines.push(mdList(zh ? "方法" : "Method", claim.method || missingMethod(zh)), "")
    if (claim.evidence.length) {
      for (const file of claim.evidence) lines.push(mdList(zh ? "依据" : "Evidence", evidenceLine(file, zh)))
    } else {
      lines.push(`- ${missingEvidence(zh)}`)
    }
    lines.push("")
    if (draft.domainPack) {
      lines.push(`**${zh ? "领域字段" : "Domain fields"}｜${pick(draft.domainPack.name, zh)} · ${pick(draft.domainPack.heading, zh)}**`, "")
      if (claim.domainFields.length) {
        for (const [label, value] of domainFieldPairs(claim, zh)) lines.push(`- **${label}**：${cleanText(value).replace(/\n/g, "；")}`)
      } else {
        lines.push(`- ${missingDomainFields(zh)}`)
      }
      lines.push("")
    }
  })
  lines.push(`## ${zh ? "必须如实说明的适用边界与未决问题" : "Limits and unresolved questions to state explicitly"}`, "")
  for (const claim of draft.claims) {
    lines.push(`### ${zh ? "结论" : "Conclusion"} · ${zh ? "修订" : "revision"} ${claim.revision}`, "")
    lines.push(mdList(zh ? "适用条件与局限" : "Qualifications and limitations", claim.limitations || missingLimits(zh)), "")
    lines.push(mdList(zh ? "作者检查" : "Author check", claim.authorChecked
      ? (zh ? "作者自述已检查；不能表述为独立验证。" : "The author reports checking it; do not present this as independent verification.")
      : (zh ? "记录中未标注作者检查。" : "No author check was recorded.")), "")
    if (claim.notes.length) {
      lines.push(`**${zh ? "记录中的备注（未决意见保留为未决，不写成定论）" : "Recorded notes (open matters stay open)"}**`, "")
      for (const note of claim.notes) lines.push(mdList(noteLabel(note.kind, zh), note.text))
      lines.push("")
    }
  }
  lines.push(`## ${zh ? "答辩前核对与回应提示" : "Checks before presenting"}`, "")
  lines.push(zh
    ? "- 逐条核对结论 ID、修订号与依据定位；不要用更新后的数据替代已声明的旧版本。\n- 对标记为“内容已变化”“文件缺失”“无法读取”或“未校验”的依据，如实说明状态；不要称为已验证。\n- 记录中未填写局限、未登记依据或缺少作者检查时，先向作者确认；本提纲不自动补写答案。\n- 本提纲只整理已登记内容，不替代独立审查，也不代表结论已被证明。"
    : "- Check each claim ID, revision, and evidence locator; do not silently replace a declared version with newer data.\n- For evidence marked changed, missing, unavailable, or not verified, state that status accurately; do not call it verified.\n- If limitations are blank, no evidence is registered, or the author check is missing, confirm with the author; this outline never invents answers.\n- This outline organizes recorded content only; it is not independent review or proof.")
  lines.push("", zh
    ? "> 导出说明：这是可编辑的陈述提纲，不是完整讲稿；默认仅保存在本机。后续修订不会改写本文件。"
    : "> Export note: this is an editable presentation outline, not a full script; it is saved locally only. Later revisions do not rewrite it.")
  return lines.join("\n").trim() + "\n"
}

function buildStoryboard(draft) {
  const zh = draft.zh
  const lines = commonHeader(draft, zh ? "视频分镜提纲（可编辑文本；不含配音或视频渲染）" : "Video storyboard outline (editable text; no voice-over or video rendering)")
  lines.push(`## ${zh ? "制作边界" : "Production boundary"}`, "")
  lines.push(zh
    ? "- 这里只生成镜头与文字提纲，不录音、不配音、不渲染视频、不上传材料。\n- 画面中出现的数字、结论、限定和来源均以本次快照为准；如需更换，请重新导出新版本。"
    : "- This file contains only shots and text prompts: no recording, voice-over, video rendering, or upload.\n- Statements, numbers, limits, and sources shown on screen follow this snapshot; export a new version to change them.")
  let shot = 0
  lines.push("", `### ${zh ? "镜头" : "Shot"} ${++shot}｜${zh ? "开场" : "Opening"}`, "")
  lines.push(zh ? `- 画面：标题“${draft.title}”，可辅以项目目标文字；不要加入未记录的图像或数据。` : `- Visual: title “${draft.title}” with the recorded project goal; do not add imagery or data that was not recorded.`)
  lines.push(zh ? `- 屏幕文字：${draft.title}${draft.brief.goal ? `；${draft.brief.goal.replace(/\n/g, " ")}` : ""}` : `- On-screen text: ${draft.title}${draft.brief.goal ? `; ${draft.brief.goal.replace(/\n/g, " ")}` : ""}`)
  lines.push(zh ? "- 旁白提纲：说明本视频只依据所标版本的记录，区分结论、方法与限定。" : "- Narration prompt: state that this video uses only the recorded revisions shown, separating statements, methods, and limits.")
  lines.push(`- ${zh ? "来源" : "Source"}：${draft.projectName || (zh ? "当前项目" : "current project")} · ${zh ? "项目标题与简报（生成时记录）" : "project title and brief at export"}`, "")
  for (const claim of draft.claims) {
    lines.push(`### ${zh ? "镜头" : "Shot"} ${++shot}｜${zh ? "结论" : "Conclusion"} · ${zh ? "修订" : "revision"} ${claim.revision}`, "")
    lines.push(zh ? `- 画面：展示结论文字和必要的来源定位；不要用未记录的图替代图注。` : "- Visual: show the statement text and required source locators; do not substitute unrecorded images for captions.")
    lines.push(zh ? `- 屏幕文字：${claim.claim || missingClaim(zh)}` : `- On-screen text: ${claim.claim || missingClaim(zh)}`)
    lines.push(zh ? `- 旁白提纲：先说方法与依据，再读出结论和必须保留的限定；不要省略限制或把未决问题说成定论。` : "- Narration prompt: state the method and evidence first, then the statement and its required limits; never omit limitations or turn an open question into a settled result.")
    lines.push(mdList(zh ? "方法原记录" : "Recorded method", claim.method || missingMethod(zh)))
    lines.push(mdList(zh ? "必须保留的限定" : "Required qualification", claim.limitations || missingLimits(zh)))
    if (draft.domainPack) {
      lines.push(`- **${zh ? "领域字段" : "Domain fields"}｜${pick(draft.domainPack.name, zh)}**`)
      if (claim.domainFields.length) {
        for (const [label, value] of domainFieldPairs(claim, zh)) lines.push(`  - ${label}：${cleanText(value).replace(/\n/g, "；")}`)
      } else {
        lines.push(`  - ${missingDomainFields(zh)}`)
      }
    }
    if (claim.notes.length) {
      lines.push(`- **${zh ? "另列为未决/备注" : "Show separately as open/note"}**`)
      for (const note of claim.notes) lines.push(`  - ${noteLabel(note.kind, zh)}：${note.text.replace(/\n/g, "；")}`)
    }
    if (claim.evidence.length) {
      for (const file of claim.evidence) lines.push(mdList(zh ? "依据与图注定位" : "Evidence and caption locator", evidenceLine(file, zh)))
    } else {
      lines.push(`- ${missingEvidence(zh)}`)
    }
    lines.push("")
  }
  lines.push(`### ${zh ? "镜头" : "Shot"} ${++shot}｜${zh ? "边界与未决问题回顾" : "Review limits and open questions"}`, "")
  lines.push(zh ? "- 画面：逐条列出来自上述结论的局限、未决问题与证据状态。\n- 屏幕文字：只复述这些记录中的限定，不添加新结论。" : "- Visual: list the limitations, open questions, and evidence statuses from the statements above.\n- On-screen text: restate only those recorded qualifications; add no new conclusions.")
  for (const claim of draft.claims) {
    lines.push(`- ${zh ? "结论" : "Conclusion"} · ${zh ? "修订" : "revision"} ${claim.revision}：${claim.limitations || missingLimits(zh)}`)
  }
  lines.push("", `### ${zh ? "镜头" : "Shot"} ${++shot}｜${zh ? "下一步与结束" : "Next step and closing"}`, "")
  lines.push(zh ? `- 画面：显示下一步文字与结束标识；如需公布来源，使用本镜头所列来源行。` : "- Visual: show the next step and closing mark; if sources are shown, use the source line for this shot.")
  lines.push(zh ? `- 旁白提纲：如项目简报有下一步则说明；否则说明本次只汇报已记录结论与边界。` : "- Narration prompt: state the next step only if the project brief records one; otherwise say this report covers only the recorded statements and limits.")
  lines.push(zh ? `- 屏幕文字：${draft.brief.next || missingNext(zh)}` : `- On-screen text: ${draft.brief.next || missingNext(zh)}`)
  lines.push(`- ${zh ? "来源" : "Source"}：${zh ? "项目简报（生成时记录）及本提纲" : "Project brief at export and this outline"}`, "")
  lines.push(zh
    ? "> 导出说明：仅生成可编辑分镜提纲，未调用配音、视频渲染或上传服务；后续修订不会改写本文件。"
    : "> Export note: editable storyboard outline only; no voice, video rendering, or upload service was called. Later revisions do not rewrite this file.")
  return lines.join("\n").trim() + "\n"
}

function escHtml(value) {
  const map = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}
  return String(value ?? "").replace(/[&<>"']/g, character => map[character])
}

function htmlVersionLabel(record) {
  return record.version == null
    ? (record.zh ? "预览（尚未保存）" : "Preview (not saved)")
    : `v${record.version}`
}

function htmlTimestamp(record) {
  return Number.isFinite(record.createdAt) ? new Date(record.createdAt).toISOString() : ""
}

function htmlBasis(record) {
  const zh = record.zh
  return (Array.isArray(record.dependencies) ? record.dependencies : [])
    .map(dep => `${dep.id} · ${zh ? "修订" : "revision"} ${dep.revision}`)
    .join(" / ")
}

function htmlDocument({zh, title, bodyClass, css, body}) {
  const lang = zh ? "zh-CN" : "en"
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; img-src 'none'; font-src 'none'; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="color-scheme" content="light">
<meta name="generator" content="SciNexus">
<title>${escHtml(title)}</title>
<style>
${css}
</style>
</head>
<body${bodyClass ? ` class="${bodyClass}"` : ""}>
${body}
</body>
</html>
`
}

const MEETING_HTML_CSS = `
:root {
  color-scheme: light;
  --ink: #172126;
  --muted: #526168;
  --paper: #fbfaf7;
  --canvas: #20282d;
  --cover: #182226;
  --accent: #336987;
  --line: #d4dcd9;
}
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  background: var(--canvas);
  color: var(--ink);
  font-family: "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
  font-size: 17px;
  line-height: 1.7;
  -webkit-text-size-adjust: 100%;
}
.deck {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 28px;
  padding: 36px 24px 56px;
}
.sheet {
  width: min(100%, 1120px);
  padding: clamp(28px, 4.5vw, 60px);
  border-radius: 6px;
  background: var(--paper);
  box-shadow: 0 18px 42px -22px rgba(0, 0, 0, 0.58);
}
.cover {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 40px;
  min-height: 620px;
  background: var(--cover);
  color: #f2f4f1;
}
.cover h1 {
  max-width: 18em;
  margin: 0;
  color: #ffffff;
  font-family: "Palatino Linotype", "Book Antiqua", Palatino, "Songti SC", "SimSun", serif;
  font-size: clamp(36px, 5.6vw, 68px);
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: -0.018em;
  text-wrap: balance;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.cover-subtitle {
  max-width: 42em;
  margin: 22px 0 0;
  color: #b9c7cb;
  font-size: clamp(17px, 2vw, 23px);
  line-height: 1.55;
}
.meta-grid {
  display: grid;
  grid-template-columns: minmax(7em, auto) minmax(0, 1fr);
  gap: 9px 18px;
  max-width: 800px;
  margin: 36px 0 0;
  padding-top: 24px;
  border-top: 1px solid rgba(242, 244, 241, 0.24);
  font-size: 15px;
  line-height: 1.65;
}
.meta-grid dt { color: #adbbc0; }
.meta-grid dd { margin: 0; color: #ecf0ee; overflow-wrap: anywhere; white-space: pre-wrap; }
.cover-foot {
  max-width: 800px;
  padding-top: 18px;
  border-top: 1px solid rgba(242, 244, 241, 0.24);
  color: #cbd4d2;
  font-size: 14px;
  line-height: 1.75;
}
.cover-foot p { margin: 0 0 5px; }
.cover-foot p:last-child { margin-bottom: 0; }
.slide-head {
  display: flex;
  align-items: baseline;
  gap: 16px;
  margin-bottom: 24px;
  padding-bottom: 16px;
  border-bottom: 2px solid var(--ink);
}
.slide-number {
  flex: none;
  color: var(--accent);
  font-family: "Cascadia Mono", Consolas, monospace;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.4;
  letter-spacing: 0.05em;
}
.slide-head h2 {
  margin: 0;
  font-size: clamp(25px, 3.2vw, 38px);
  font-weight: 650;
  line-height: 1.3;
  letter-spacing: -0.014em;
  text-wrap: balance;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.points {
  display: grid;
  gap: 13px;
  margin: 0 0 30px;
  padding-left: 1.25em;
  font-size: clamp(17px, 1.65vw, 21px);
  line-height: 1.68;
}
.points li {
  padding-left: 5px;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.points li::marker { color: var(--accent); font-weight: 600; }
.source {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 10px 12px;
  margin: 0;
  padding-top: 16px;
  border-top: 1px solid var(--line);
  color: #46575d;
  font-size: 13.5px;
  line-height: 1.65;
}
.source-label {
  color: #294e5d;
  font-weight: 700;
  white-space: nowrap;
}
.source p {
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
@page { size: A4 landscape; margin: 10mm; }
@media print {
  html, body {
    background: #ffffff !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body { font-size: 11pt; line-height: 1.55; }
  .deck { display: block; max-width: none; margin: 0; padding: 0; }
  .sheet {
    width: auto;
    max-width: none;
    margin: 0;
    padding: 11mm 12mm;
    border: 0;
    border-radius: 0;
    background: #ffffff !important;
    color: var(--ink) !important;
    box-shadow: none;
    break-inside: auto;
  }
  .cover {
    display: flex;
    justify-content: space-between;
    min-height: 184mm;
    padding: 15mm 16mm;
    border: 0.5mm solid #1c2b31;
    background: #ffffff !important;
    color: var(--ink) !important;
    break-after: page;
    page-break-after: always;
  }
  .cover h1 { color: var(--ink) !important; font-size: 38pt; line-height: 1.18; }
  .cover-subtitle { margin-top: 6mm; color: #3d5057 !important; font-size: 15pt; }
  .meta-grid {
    max-width: none;
    margin-top: 7mm;
    padding-top: 4mm;
    gap: 2mm 5mm;
    border-top-color: #b8c3c7 !important;
    color: var(--ink) !important;
    font-size: 10.5pt;
  }
  .meta-grid dt { color: #44575f !important; }
  .meta-grid dd { color: var(--ink) !important; }
  .cover-foot {
    max-width: none;
    padding-top: 3mm;
    border-top-color: #b8c3c7 !important;
    color: #35484f !important;
    font-size: 9pt;
    line-height: 1.55;
  }
  .slide + .slide { break-before: page; page-break-before: always; }
  .slide { padding-top: 10mm; padding-bottom: 10mm; }
  .slide-head {
    gap: 4mm;
    margin-bottom: 5mm;
    padding-bottom: 3.5mm;
    border-bottom-width: 0.55mm;
    break-after: avoid;
    page-break-after: avoid;
  }
  .slide-number { font-size: 10pt; }
  .slide-head h2 { font-size: 21pt; line-height: 1.25; }
  .points {
    gap: 2.8mm;
    margin-bottom: 6mm;
    padding-left: 6mm;
    font-size: 12.5pt;
    line-height: 1.55;
  }
  .points li {
    padding-left: 1.5mm;
    break-inside: avoid;
    page-break-inside: avoid;
    orphans: 3;
    widows: 3;
  }
  .source {
    gap: 2.5mm 3mm;
    padding-top: 3.5mm;
    font-size: 8.8pt;
    line-height: 1.5;
    break-inside: avoid;
    page-break-inside: avoid;
  }
}
@media screen and (max-width: 720px) {
  .deck { gap: 18px; padding: 16px 12px 32px; }
  .sheet { padding: 24px 20px; }
  .cover { min-height: 0; gap: 28px; }
  .meta-grid { grid-template-columns: 1fr; gap: 3px; }
  .meta-grid dd { margin-bottom: 10px; }
  .points { gap: 10px; }
  .source { grid-template-columns: 1fr; gap: 4px; }
  .cover-foot { font-size: 13px; }
}
`

const POSTER_HTML_CSS = `
:root {
  color-scheme: light;
  --paper: #f6f1e8;
  --canvas: #20272b;
  --ink: #172327;
  --secondary: #2c4046;
  --muted: #4b5d62;
  --rule: #c9c0af;
  --header: #103b46;
  --gold: #8a5200;
  --sans: "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
  --display: "Palatino Linotype", "Book Antiqua", Palatino, "Songti SC", "SimSun", serif;
  --mono: "Cascadia Mono", Consolas, "Microsoft YaHei", monospace;
}
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  background: var(--canvas);
  color: var(--ink);
  font-family: var(--sans);
  font-size: 16px;
  line-height: 1.64;
  -webkit-text-size-adjust: 100%;
}
.poster {
  width: min(100%, 1360px);
  margin: 32px auto;
  overflow: visible;
  background: var(--paper);
  box-shadow: 0 24px 56px -28px rgba(0, 0, 0, 0.68);
}
.poster-head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  gap: 24px 36px;
  padding: 46px 54px 38px;
  background: var(--header);
  color: #fffaf0;
}
.poster-head h1 {
  margin: 0;
  color: #fffaf0;
  font-family: var(--display);
  font-size: clamp(34px, 4.6vw, 60px);
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: -0.014em;
  text-wrap: balance;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.poster-sub {
  max-width: 48em;
  margin: 18px 0 0;
  color: #d4e3e4;
  font-size: 16px;
  line-height: 1.65;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.poster-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  min-width: 118px;
  color: #d4e3e4;
  font-family: var(--mono);
  font-size: 13px;
  line-height: 1.5;
  text-align: right;
}
.poster-version {
  display: inline-flex;
  align-items: center;
  min-height: 28px;
  padding: 2px 10px;
  border: 1px solid rgba(255, 250, 240, 0.52);
  border-radius: 4px;
  color: #fffaf0;
  font-weight: 700;
  letter-spacing: 0.02em;
}
.poster-domain {
  color: #ffd08a;
  font-family: var(--sans);
  font-size: 13px;
  font-weight: 600;
}
.poster-body {
  display: grid;
  grid-template-columns: minmax(0, 1.72fr) minmax(310px, 1fr);
}
.poster-main {
  min-width: 0;
  padding: 38px 48px 42px 54px;
}
.poster-side {
  min-width: 0;
  padding: 38px 46px 42px 38px;
  border-left: 1px solid var(--rule);
  background: #ece5d7;
}
.section-title {
  margin: 0 0 18px;
  padding-bottom: 9px;
  border-bottom: 2px solid var(--ink);
  color: var(--ink);
  font-size: clamp(20px, 2vw, 26px);
  font-weight: 720;
  line-height: 1.32;
  letter-spacing: 0.01em;
}
.side-title {
  margin: 0 0 14px;
  color: var(--ink);
  font-size: 19px;
  font-weight: 720;
  line-height: 1.4;
}
.claim {
  padding: 22px 0 26px;
  border-top: 1px solid var(--rule);
}
.claim:first-of-type { padding-top: 4px; border-top: 0; }
.claim:last-child { padding-bottom: 0; }
.claim-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-bottom: 11px;
}
.claim-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 34px;
  height: 34px;
  background: var(--header);
  color: #fffaf0;
  font-family: var(--mono);
  font-size: 15px;
  font-weight: 700;
  line-height: 1;
}
.claim-meta {
  color: var(--muted);
  font-size: 13px;
  font-weight: 680;
  line-height: 1.5;
  letter-spacing: 0.01em;
}
.claim-text {
  margin: 0;
  color: var(--ink);
  font-size: clamp(22px, 2.1vw, 30px);
  font-weight: 640;
  line-height: 1.48;
  letter-spacing: -0.006em;
  text-wrap: pretty;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.claim-details {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 250px), 1fr));
  gap: 18px 28px;
  margin-top: 20px;
}
.detail-block { min-width: 0; }
.detail-label {
  margin: 0 0 5px;
  color: var(--muted);
  font-size: 12.5px;
  font-weight: 720;
  line-height: 1.5;
  letter-spacing: 0.02em;
}
.claim-method, .field-empty {
  margin: 0;
  color: var(--secondary);
  font-size: 15px;
  line-height: 1.68;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.field-list { display: grid; gap: 9px; margin: 0; }
.field-list div { padding-top: 9px; border-top: 1px solid var(--rule); }
.field-list div:first-child { padding-top: 0; border-top: 0; }
.field-list dt {
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 700;
  line-height: 1.5;
}
.field-list dd {
  margin: 2px 0 0;
  color: var(--secondary);
  font-size: 14px;
  line-height: 1.62;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.side-section + .side-section {
  margin-top: 24px;
  padding-top: 24px;
  border-top: 1px solid var(--rule);
}
.limit-item + .limit-item, .evidence-group + .evidence-group {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid var(--rule);
}
.side-claim-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 0 0 7px;
  color: var(--muted);
  font-size: 12.5px;
  font-weight: 680;
  line-height: 1.5;
}
.side-index {
  color: var(--header);
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 700;
}
.limit-text {
  margin: 0;
  color: #1b3035;
  font-size: 15.5px;
  font-weight: 560;
  line-height: 1.65;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.notes {
  display: grid;
  gap: 7px;
  margin: 11px 0 0;
  padding: 0;
  list-style: none;
}
.notes li {
  padding: 8px 10px;
  background: rgba(16, 59, 70, 0.065);
  color: var(--secondary);
  font-size: 13px;
  line-height: 1.58;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.notes strong {
  display: block;
  margin-bottom: 1px;
  color: var(--header);
  font-size: 12px;
  font-weight: 720;
}
.evidence-list {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.evidence-item {
  min-width: 0;
  padding: 9px 10px;
  border: 1px solid #d2c8b6;
  background: #faf7f0;
}
.evidence-path {
  margin: 0;
  color: var(--ink);
  font-family: var(--mono);
  font-size: 12.5px;
  font-weight: 650;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.evidence-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 7px;
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.status {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 3px;
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1.55;
}
.status.ok { background: #dcefe5; color: #175c46; }
.status.warn { background: #f7e6c4; color: #744700; }
.status.bad { background: #f5ddd8; color: #872b24; }
.status.neutral { background: #e1e8e8; color: #334a52; }
.evidence-detail {
  margin: 4px 0 0;
  color: var(--secondary);
  font-size: 12.5px;
  line-height: 1.58;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.evidence-detail span { color: var(--muted); font-weight: 680; }
.no-evidence {
  margin: 0;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.6;
}
.next-text {
  margin: 0;
  color: var(--secondary);
  font-size: 15px;
  line-height: 1.68;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.poster-footer {
  display: grid;
  gap: 6px;
  padding: 22px 54px 24px;
  background: #0c2d35;
  color: #d5e2e2;
  font-size: 12px;
  line-height: 1.62;
}
.poster-footer p { margin: 0; overflow-wrap: anywhere; }
.poster-basis {
  color: #f0f5f3;
  font-family: var(--mono);
  font-size: 11.5px;
  line-height: 1.55;
}
@page { size: A3 landscape; margin: 10mm; }
@media print {
  html, body {
    background: #ffffff !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .poster, .poster * {
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .poster {
    width: 100%;
    max-width: none;
    margin: 0;
    background: #ffffff !important;
    box-shadow: none;
  }
  .poster-head {
    gap: 6mm 10mm;
    padding: 7mm 10mm;
    border-bottom: 1.1mm solid #103b46;
    background: #f3ede1 !important;
    color: var(--ink) !important;
  }
  .poster-head h1 { color: var(--ink) !important; font-size: 32pt; line-height: 1.13; }
  .poster-sub { max-width: none; margin-top: 3.5mm; color: #2e464d !important; font-size: 10.5pt; line-height: 1.55; }
  .poster-meta { gap: 1.5mm; min-width: 22mm; color: #2e464d !important; font-size: 8.8pt; }
  .poster-version { min-height: 0; padding: 1mm 3mm; border-color: #103b46 !important; color: #103b46 !important; font-size: 9.5pt; }
  .poster-domain { color: #6b4200 !important; font-size: 8.8pt; }
  .poster-body { grid-template-columns: minmax(0, 1.72fr) minmax(72mm, 1fr); }
  .poster-main { padding: 6mm 8mm 7mm 10mm; }
  .poster-side { padding: 6mm 9mm 7mm 8mm; border-left-color: var(--rule) !important; background: #f5f1e8 !important; }
  .section-title { margin-bottom: 3mm; padding-bottom: 1.8mm; border-bottom-width: 0.5mm; font-size: 17pt; }
  .side-title { margin-bottom: 2.5mm; font-size: 13.5pt; }
  .claim { padding: 3.5mm 0 4mm; break-inside: avoid; page-break-inside: avoid; }
  .claim:first-of-type { padding-top: 1.5mm; }
  .claim-top { gap: 1.5mm 2.5mm; margin-bottom: 2mm; }
  .claim-index { width: 8mm; height: 8mm; font-size: 9.5pt; }
  .claim-meta { font-size: 8.8pt; }
  .claim-text { font-size: 16.5pt; line-height: 1.42; }
  .claim-details { grid-template-columns: repeat(auto-fit, minmax(64mm, 1fr)); gap: 3mm 6mm; margin-top: 3.5mm; }
  .detail-label { margin-bottom: 1mm; font-size: 8.5pt; }
  .claim-method, .field-empty { font-size: 9.8pt; line-height: 1.55; }
  .field-list { gap: 1.8mm; }
  .field-list div { padding-top: 1.8mm; }
  .field-list dt { font-size: 8.4pt; }
  .field-list dd { margin-top: 0.5mm; font-size: 9.3pt; line-height: 1.5; }
  .side-section + .side-section { margin-top: 4mm; padding-top: 4mm; }
  .limit-item + .limit-item, .evidence-group + .evidence-group { margin-top: 3mm; padding-top: 3mm; }
  .side-claim-head { gap: 1.5mm; margin-bottom: 1.5mm; font-size: 8.4pt; }
  .side-index { font-size: 8.2pt; }
  .limit-text { font-size: 10pt; line-height: 1.55; }
  .notes { gap: 1.5mm; margin-top: 2mm; }
  .notes li { padding: 1.5mm 2mm; font-size: 8.4pt; line-height: 1.5; break-inside: avoid; }
  .notes strong { font-size: 8pt; }
  .evidence-list { gap: 2mm; }
  .evidence-item { padding: 1.8mm 2mm; break-inside: avoid; background: #fbf8f2 !important; }
  .evidence-path { font-size: 8.2pt; line-height: 1.45; }
  .evidence-meta { gap: 1mm 1.5mm; margin-top: 1mm; font-size: 8pt; }
  .status { padding: 0.3mm 1.3mm; font-size: 7.8pt; }
  .evidence-detail { margin-top: 1mm; font-size: 8.2pt; line-height: 1.48; }
  .no-evidence, .next-text { font-size: 9.2pt; line-height: 1.55; }
  .poster-footer {
    gap: 1.5mm;
    padding: 3.5mm 10mm 4mm;
    border-top: 0.9mm solid #103b46;
    background: #e9eef0 !important;
    color: #24383f !important;
    font-size: 8.2pt;
    line-height: 1.5;
  }
  .poster-basis { color: var(--ink) !important; font-size: 7.8pt; }
}
@media screen and (max-width: 980px) {
  .poster { margin: 18px auto; }
  .poster-head { grid-template-columns: 1fr; gap: 16px; padding: 34px 30px 30px; }
  .poster-meta { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 8px 12px; text-align: left; }
  .poster-body { grid-template-columns: 1fr; }
  .poster-main { padding: 30px 30px 34px; }
  .poster-side { padding: 28px 30px 32px; border-top: 1px solid var(--rule); border-left: 0; }
  .poster-footer { padding: 20px 30px 22px; }
}
@media screen and (max-width: 560px) {
  .poster-head { padding: 28px 22px 26px; }
  .poster-main, .poster-side { padding: 26px 22px 30px; }
  .poster-footer { padding: 18px 22px 20px; }
  .claim-details { grid-template-columns: 1fr; }
}
`

function htmlEvidenceModel(file, zh) {
  return {
    path: file.path || (zh ? "未登记路径" : "Path not recorded"),
    role: roleLabel(file.role, zh),
    status: statusLabel(file.status, zh),
    tone: file.status === "verified" ? "ok"
      : file.status === "changed" || file.status === "unverified" ? "warn"
        : file.status === "missing" || file.status === "unavailable" ? "bad" : "neutral",
    locator: file.locator || (zh ? "未记录定位/图注" : "No locator/caption recorded"),
    digest: file.digest ? `${file.digest.slice(0, 12)}…` : (zh ? "未记录" : "Not recorded"),
    line: evidenceLine(file, zh),
  }
}

function posterModel(record) {
  const zh = record.zh !== false
  const pack = record.domain ? packById(record.domain) : null
  return {
    zh,
    title: record.title || "",
    projectName: record.projectName || (zh ? "当前项目" : "Current project"),
    versionLabel: htmlVersionLabel(record),
    dateLabel: htmlTimestamp(record),
    domainName: pack ? pick(pack.name, zh) : "",
    goal: record.brief?.goal || "",
    next: record.brief?.next || missingNext(zh),
    claims: (Array.isArray(record.claims) ? record.claims : []).map((claim, index) => ({
      index: index + 1,
      revision: claim.revision,
      statement: claim.claim || missingClaim(zh),
      method: claim.method || missingMethod(zh),
      limitations: claim.limitations || missingLimits(zh),
      authorCheck: claim.authorChecked === true
        ? (zh ? "作者自述已检查" : "Author check reported")
        : (zh ? "未标注作者检查" : "Author check not recorded"),
      notes: (Array.isArray(claim.notes) ? claim.notes : []).map(note => ({
        label: noteLabel(note.kind, zh),
        text: note.text,
      })),
      fields: (Array.isArray(claim.domainFields) ? claim.domainFields : []).map(field => ({
        label: pick(field.label, zh),
        value: field.value,
      })),
      evidence: (Array.isArray(claim.evidence) ? claim.evidence : []).map(file => htmlEvidenceModel(file, zh)),
    })),
    footerNote: zh
      ? "本海报由作者从项目记录在本机生成，只整理所选结论、方法、图注定位与限定；不代表独立验证，默认未外发。后续修订不会改写本文件。"
      : "This poster was generated locally from the author's project record. It organizes only the selected statements, methods, caption locators, and limitations; it is not independent verification and is not sent anywhere. Later revisions do not rewrite this file.",
  }
}

function basisLabel(zh) {
  return zh ? "依据快照" : "Evidence snapshot"
}

function renderMeetingHtml(record, slides) {
  const zh = record.zh !== false
  const version = htmlVersionLabel(record)
  const date = htmlTimestamp(record)
  const pack = record.domain ? packById(record.domain) : null
  const domain = pack ? pick(pack.name, zh) : ""
  const basis = htmlBasis(record)
  const cover = `<section class="sheet cover" aria-label="${zh ? "封面" : "Cover"}">
  <div>
    <h1>${escHtml(record.title)}</h1>
    <p class="cover-subtitle">${escHtml(record.projectName || (zh ? "当前项目" : "Current project"))}</p>
    <dl class="meta-grid">
      <dt>${escHtml(zh ? "材料形式" : "Format")}</dt><dd>${escHtml(zh ? "离线汇报稿 · 可打印网页" : "Offline presentation · Printable page")}</dd>
      <dt>${escHtml(zh ? "版本快照" : "Version snapshot")}</dt><dd>${escHtml(version)}</dd>
      <dt>${escHtml(zh ? "生成时间" : "Generated")}</dt><dd>${escHtml(date)}</dd>
      ${domain ? `<dt>${escHtml(zh ? "领域字段包" : "Domain pack")}</dt><dd>${escHtml(domain)}</dd>` : ""}
      <dt>${escHtml(basisLabel(zh))}</dt><dd>${escHtml(basis)}</dd>
    </dl>
  </div>
  <div class="cover-foot">
    <p>${escHtml(zh ? "仅整理作者登记并由本次选择的结论、方法、限定与来源；内容不等于独立验证。" : "Only the author's recorded and selected statements, methods, limitations, and evidence are organized here; they are not independent verification.")}</p>
    <p>${escHtml(zh ? "本文件在本机生成，自包含且不含脚本或网络请求；未调用模型、未上传材料、未触发独立审查。" : "Generated locally as a self-contained file with no scripts or network requests; no model call, upload, or independent review was triggered.")}</p>
  </div>
</section>`
  const sections = (Array.isArray(slides) ? slides : []).map((slide, index) => `<article class="sheet slide">
  <header class="slide-head">
    <span class="slide-number">${escHtml(String(index + 1).padStart(2, "0"))}</span>
    <h2>${escHtml(slide.title || "")}</h2>
  </header>
  <ul class="points">
${(Array.isArray(slide.lines) ? slide.lines : []).map(line => `    <li>${escHtml(line)}</li>`).join("\n")}
  </ul>
  <footer class="source">
    <span class="source-label">${escHtml(zh ? "来源" : "Source")}</span>
    <p>${escHtml(slide.source || "")}</p>
  </footer>
</article>`).join("\n")
  return htmlDocument({
    zh,
    title: record.title,
    bodyClass: "meeting-html",
    css: MEETING_HTML_CSS,
    body: `<main class="deck">\n${cover}\n${sections}\n</main>`,
  })
}

function renderPosterHtml(record) {
  const model = posterModel(record)
  const zh = model.zh
  const lab = {
    core: zh ? "核心结论" : "Core conclusions",
    method: zh ? "方法" : "Method",
    fields: zh ? "领域字段" : "Domain fields",
    limits: zh ? "适用条件与局限" : "Qualifications and limitations",
    evidence: zh ? "依据、图注与定位" : "Evidence and caption locators",
    next: zh ? "下一步" : "Next step",
    revision: zh ? "修订" : "revision",
    conclusion: zh ? "结论" : "Conclusion",
    locator: zh ? "定位/图注" : "Locator/caption",
    digest: zh ? "SHA-256 前缀" : "SHA-256 prefix",
    evidenceCount: count => zh ? `证据 ${count} 项` : `${count} evidence ${count === 1 ? "item" : "items"}`,
  }
  const claimBlocks = model.claims.map(claim => {
    const number = String(claim.index).padStart(2, "0")
    const fieldBlock = model.domainName ? `<section class="detail-block">
        <h3 class="detail-label">${escHtml(`${lab.fields} · ${model.domainName}`)}</h3>
        ${claim.fields.length
          ? `<dl class="field-list">${claim.fields.map(field => `<div><dt>${escHtml(field.label)}</dt><dd>${escHtml(field.value)}</dd></div>`).join("")}</dl>`
          : `<p class="field-empty">${escHtml(missingDomainFields(zh))}</p>`}
      </section>` : ""
    return `<article class="claim">
      <div class="claim-top">
        <span class="claim-index">${escHtml(number)}</span>
        <span class="claim-meta">${escHtml(`${lab.revision} ${claim.revision} · ${claim.authorCheck}`)}</span>
      </div>
      <p class="claim-text">${escHtml(claim.statement)}</p>
      <div class="claim-details">
        <section class="detail-block">
          <h3 class="detail-label">${escHtml(lab.method)}</h3>
          <p class="claim-method">${escHtml(claim.method)}</p>
        </section>
        ${fieldBlock}
      </div>
    </article>`
  }).join("\n")
  const limitBlocks = model.claims.map(claim => {
    const number = String(claim.index).padStart(2, "0")
    const notes = claim.notes.length ? `
        <ul class="notes">${claim.notes.map(note => `<li><strong>${escHtml(note.label)}</strong>${escHtml(note.text)}</li>`).join("")}</ul>` : ""
    return `<div class="limit-item">
        <h3 class="side-claim-head"><span class="side-index">${escHtml(number)}</span>${escHtml(`${lab.revision} ${claim.revision}`)}</h3>
        <p class="limit-text">${escHtml(claim.limitations)}</p>${notes}
      </div>`
  }).join("\n")
  const evidenceBlocks = model.claims.map(claim => {
    const number = String(claim.index).padStart(2, "0")
    const items = claim.evidence.length
      ? `<ul class="evidence-list">${claim.evidence.map(ev => `<li class="evidence-item">
          <p class="evidence-path">${escHtml(ev.path)}</p>
          <p class="evidence-meta"><span class="status ${escHtml(ev.tone)}">${escHtml(ev.status)}</span><span>${escHtml(ev.role)}</span></p>
          <p class="evidence-detail"><span>${escHtml(`${lab.locator}：`)}</span>${escHtml(ev.locator)}</p>
          <p class="evidence-detail"><span>${escHtml(`${lab.digest}：`)}</span>${escHtml(ev.digest)}</p>
        </li>`).join("")}</ul>`
      : `<p class="no-evidence">${escHtml(missingEvidence(zh))}</p>`
    return `<div class="evidence-group">
        <h3 class="side-claim-head"><span class="side-index">${escHtml(number)}</span>${escHtml(`${lab.revision} ${claim.revision} · ${lab.evidenceCount(claim.evidence.length)}`)}</h3>
        ${items}
      </div>`
  }).join("\n")
  const subtitle = model.goal ? `${model.projectName} · ${model.goal}` : model.projectName
  const body = `<main class="poster">
<header class="poster-head">
  <div>
    <h1>${escHtml(model.title)}</h1>
    <p class="poster-sub">${escHtml(subtitle)}</p>
  </div>
  <div class="poster-meta">
    <span class="poster-version">${escHtml(model.versionLabel)}</span>
    <time>${escHtml(model.dateLabel)}</time>
    ${model.domainName ? `<span class="poster-domain">${escHtml(model.domainName)}</span>` : ""}
  </div>
</header>
<div class="poster-body">
  <section class="poster-main" aria-label="${escHtml(lab.core)}">
    <h2 class="section-title">${escHtml(lab.core)}</h2>
${claimBlocks}
  </section>
  <aside class="poster-side">
    <section class="side-section" aria-label="${escHtml(lab.limits)}">
      <h2 class="side-title">${escHtml(lab.limits)}</h2>
${limitBlocks}
    </section>
    <section class="side-section" aria-label="${escHtml(lab.evidence)}">
      <h2 class="side-title">${escHtml(lab.evidence)}</h2>
${evidenceBlocks}
    </section>
    <section class="side-section" aria-label="${escHtml(lab.next)}">
      <h2 class="side-title">${escHtml(lab.next)}</h2>
      <p class="next-text">${escHtml(model.next)}</p>
    </section>
  </aside>
</div>
<footer class="poster-footer">
  <p class="poster-basis">${escHtml(`${basisLabel(zh)}：${model.versionLabel} · ${htmlBasis(record)}`)}</p>
  <p>${escHtml(zh ? `生成时间：${model.dateLabel}` : `Generated: ${model.dateLabel}`)}</p>
  <p>${escHtml(model.footerNote)}</p>
</footer>
</main>`
  return htmlDocument({
    zh,
    title: model.title,
    bodyClass: "poster-html",
    css: POSTER_HTML_CSS,
    body,
  })
}

function posterPreview(record) {
  const model = posterModel(record)
  const zh = model.zh
  const sections = []
  sections.push({
    title: zh ? "核心结论" : "Core conclusions",
    lines: model.claims.map(claim => `${String(claim.index).padStart(2, "0")} · ${zh ? "修订" : "revision"} ${claim.revision} — ${singleLine(claim.statement, 4000)}`),
  })
  const methods = []
  for (const claim of model.claims) {
    const number = String(claim.index).padStart(2, "0")
    methods.push(`${number} · ${zh ? "方法" : "Method"}：${singleLine(claim.method, 4000)}`)
    if (model.domainName) {
      if (claim.fields.length) {
        for (const field of claim.fields) methods.push(`${number} · ${field.label}：${singleLine(field.value, 4000)}`)
      } else {
        methods.push(`${number} · ${model.domainName}：${missingDomainFields(zh)}`)
      }
    }
  }
  sections.push({title: zh ? "方法与领域字段" : "Methods and domain fields", lines: methods})
  const boundaries = []
  for (const claim of model.claims) {
    const number = String(claim.index).padStart(2, "0")
    boundaries.push(`${number} · ${zh ? "局限" : "Limits"}：${singleLine(claim.limitations, 4000)}`)
    for (const note of claim.notes) boundaries.push(`${number} · ${note.label}：${singleLine(note.text, 4000)}`)
    if (claim.evidence.length) {
      for (const ev of claim.evidence) boundaries.push(`${number} · ${zh ? "依据" : "Evidence"}：${ev.line}`)
    } else {
      boundaries.push(`${number} · ${missingEvidence(zh)}`)
    }
  }
  sections.push({title: zh ? "依据、图注定位与局限" : "Evidence, caption locators, and limits", lines: boundaries})
  sections.push({title: zh ? "下一步" : "Next step", lines: model.next.split("\n").map(line => line.trim()).filter(Boolean)})
  return {title: model.title, version: model.versionLabel, sections}
}

function renderOutput(draft) {
  if (draft.kind === "meeting") {
    return {format: "pptx", markdown: null, slides: buildMeetingSlides(draft), html: null}
  }
  if (draft.kind === "meeting-outline") {
    return {format: "markdown", markdown: buildMeetingOutline(draft), slides: buildMeetingSlides(draft), html: null}
  }
  if (draft.kind === "weekly-docx") {
    return {format: "docx", markdown: buildWeekly(draft), slides: null, html: null}
  }
  if (draft.kind === "meeting-html") {
    const slides = buildMeetingSlides(draft)
    return {format: "html", markdown: null, slides, html: renderMeetingHtml(draft, slides)}
  }
  if (draft.kind === "poster-html") {
    return {format: "html", markdown: null, slides: null, html: renderPosterHtml(draft)}
  }
  const markdown = draft.kind === "weekly" ? buildWeekly(draft)
    : draft.kind === "poster" ? buildPoster(draft)
      : draft.kind === "defense" ? buildDefense(draft)
        : buildStoryboard(draft)
  return {format: "markdown", markdown, slides: null, html: null}
}

function validateClaimIds(payload, map, ctx) {
  if (!Array.isArray(payload.claimIds)) {
    throw new Error(say(ctx, "请选择至少一条结论。", "Choose at least one conclusion."))
  }
  const ids = []
  const seen = new Set()
  for (const raw of payload.claimIds) {
    if (typeof raw !== "string" || !raw.trim()) {
      throw new Error(say(ctx, "结论选择格式无效。", "The conclusion selection is invalid."))
    }
    const id = raw.trim()
    if (seen.has(id)) continue
    if (ids.length >= MAX_CLAIMS) throw new Error(say(ctx, "一次选择的结论过多，请分批导出。", "Too many conclusions were selected; export in smaller groups."))
    const claim = map.get(id)
    if (!claim || claim.withdrawn === true || claim.active === false) {
      throw new Error(say(ctx, `结论 ${id} 当前不可用（已撤回或缺失），请重新选择。`, `Conclusion ${id} is unavailable (withdrawn or missing). Choose again.`))
    }
    seen.add(id)
    ids.push(id)
  }
  if (!ids.length) throw new Error(say(ctx, "请选择至少一条结论。", "Choose at least one conclusion."))
  return ids
}

function titleFor(payload, ctx, snapshot, kind) {
  const raw = typeof payload.title === "string" ? singleLine(payload.title, MAX_TITLE + 20) : ""
  if (raw) return Array.from(raw).slice(0, MAX_TITLE).join("")
  const project = singleLine(snapshot.name, 60) || say(ctx, "本项目", "This project")
  const suffix = {
    weekly: say(ctx, "科研周报", "Weekly research report"),
    meeting: say(ctx, "组会汇报", "Group meeting"),
    "meeting-outline": say(ctx, "组会提纲", "Group meeting outline"),
    poster: say(ctx, "海报提纲", "Poster outline"),
    defense: say(ctx, "答辩提纲", "Defense outline"),
    storyboard: say(ctx, "视频分镜提纲", "Video storyboard outline"),
  }[kind]
  return Array.from(`${project} · ${suffix}`).slice(0, MAX_TITLE).join("")
}

function prepareOverrides(payload, claimIds, domain, ctx) {
  if (!payload.fieldsByClaim || !domain) return null
  if (!isObject(payload.fieldsByClaim)) {
    throw new Error(say(ctx, "领域字段格式无效。", "Domain fields are invalid."))
  }
  const overrides = Object.create(null)
  for (const claimId of claimIds) {
    if (!Object.hasOwn(payload.fieldsByClaim, claimId)) continue
    const raw = payload.fieldsByClaim[claimId]
    if (!isObject(raw)) throw new Error(say(ctx, "领域字段格式无效。", "Domain fields are invalid."))
    for (const value of Object.values(raw)) {
      if (value !== null && value !== undefined && typeof value !== "string") {
        throw new Error(say(ctx, "领域字段只能填写文本。", "Domain fields accept text only."))
      }
    }
    overrides[claimId] = normalizeDomainValues(domain, raw)
  }
  return overrides
}

function buildRecordData({ctx, snapshot, store, kind, title, claimIds, version, now, domain, overrides = null, zh = ctx.zh, projectName = null}) {
  const map = claimsMap(snapshot)
  const pack = domain ? packById(domain) : null
  const claims = claimIds.map(id => {
    const claim = map.get(id)
    return makeClaimSnapshot(claim, domain, domainValuesFor(store, domain, id, overrides))
  })
  const dependencies = claimIds.map(id => {
    const claim = map.get(id)
    return {id, revision: revisionOf(claim), fingerprint: fingerprintClaim(claim)}
  })
  const brief = {
    goal: cleanText(snapshot.brief?.goal, 8000),
    next: cleanText(snapshot.brief?.next, 8000),
  }
  const draft = {
    zh,
    kind,
    title,
    version,
    createdAt: now,
    projectName: projectName == null ? (singleLine(snapshot.name, 120) || say(ctx, "当前项目", "Current project")) : projectName,
    domain: pack ? pack.id : null,
    domainPack: pack ? {id: pack.id} : null,
    claims,
    dependencies,
    brief,
  }
  // The generator needs the live pack definition, not just its id.
  const renderable = {...draft, domainPack: pack}
  const output = renderOutput(renderable)
  return {
    record: {
      zh,
      kind,
      title,
      version,
      createdAt: now,
      projectName: draft.projectName,
      domain: draft.domain,
      claims,
      dependencies,
      brief,
      format: output.format,
      markdown: output.markdown,
      slides: output.slides,
    },
    output,
  }
}

function safeFileBase(value, fallback) {
  const cleaned = String(value || "")
    .replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim()
  const base = cleaned || fallback
  return Array.from(base).slice(0, 64).join("").trim() || fallback
}

function defaultFilename(ctx, title, kind, version, reprint = false) {
  const info = kindById(kind) || KINDS[0]
  const suffix = reprint ? (ctx.zh ? "_重导" : "_copy") : ""
  return `${safeFileBase(title, suffix ? "report" : info.id)}_${info.id}_v${version}${suffix}.${info.ext}`
}

async function buildMeetingBuffer(record) {
  let module
  try {
    module = await import("./pptx.mjs")
  } catch (error) {
    throw new Error(record.zh
      ? `组会 PPTX 渲染器暂不可用。可改用「组会提纲（Markdown）」。原因：${error.message}`
      : `The meeting PPTX renderer is unavailable. Use the Markdown meeting outline instead. Reason: ${error.message}`)
  }
  if (typeof module.buildSlides !== "function") {
    throw new Error(record.zh
      ? "组会 PPTX 渲染器未提供 buildSlides；可改用「组会提纲（Markdown）」。"
      : "The meeting PPTX renderer does not export buildSlides; use the Markdown meeting outline instead.")
  }
  const slides = (Array.isArray(record.slides) ? record.slides : []).map(slide => ({
    title: slide.title,
    lines: Array.isArray(slide.lines) ? slide.lines : [],
    source: slide.source,
  }))
  try {
    const buffer = await module.buildSlides({title: record.title, zh: record.zh !== false, slides})
    if (!Buffer.isBuffer(buffer) && !(buffer instanceof Uint8Array)) {
      throw new Error(record.zh ? "渲染器没有返回演示文件内容。" : "The renderer did not return presentation content.")
    }
    return Buffer.from(buffer)
  } catch (error) {
    const hint = record.zh
      ? "可改用「组会提纲（Markdown）」在本机导出可编辑文本提纲。"
      : "You can switch to the Markdown meeting outline for an editable local text outline."
    throw new Error(`${error.message} ${hint}`)
  }
}

async function exportContent(record) {
  if (record.format === "pptx") return buildMeetingBuffer(record)
  if (record.format === "html") {
    const frozen = {...record, domainPack: record.domain ? packById(record.domain) : null}
    if (record.kind === "meeting-html") return renderMeetingHtml(frozen, record.slides)
    if (record.kind === "poster-html") return renderPosterHtml(frozen)
  }
  if (typeof record.markdown !== "string") {
    throw new Error(record.zh ? "缺少可导出的记录内容。" : "Missing export content.")
  }
  if (record.format === "docx") {
    const {buildDocx} = await import("./docx.mjs")
    return buildDocx({markdown: record.markdown, zh: record.zh})
  }
  return record.markdown
}

function previewView(record, output, ctx) {
  return {
    kind: record.kind,
    title: record.title,
    zh: record.zh,
    format: output.format,
    domain: record.domain,
    claimCount: record.claims.length,
    markdown: record.kind === "poster-html" ? buildPoster({...record, domainPack: record.domain ? packById(record.domain) : null}) : output.markdown,
    slides: output.slides,
    basis: record.dependencies,
    note: say(ctx, "预览仅为本次选择生成，尚未写入历史，也不会调用模型或上传。", "This preview is generated from the current selection only; it is not saved to history, and it makes no model call or upload."),
  }
}

function validFieldDomain(domain, ctx) {
  if (!DOMAIN_IDS.includes(domain)) {
    throw new Error(say(ctx, "请选择有效的领域字段包。", "Choose a valid domain pack."))
  }
}

async function updateDomain(payload, ctx) {
  const domain = payload?.domain === "" || payload?.domain == null ? null : payload.domain
  if (domain !== null && !DOMAIN_IDS.includes(domain)) {
    throw new Error(say(ctx, "领域字段包无效。", "Invalid domain pack."))
  }
  return exclusive(ctx, async () => {
    const store = await readStore(ctx)
    store.settings.activeDomain = domain
    await ctx.write(KEY, store)
    return {activeDomain: domain}
  })
}

async function saveFields(payload, ctx) {
  const domain = payload?.domain
  validFieldDomain(domain, ctx)
  const claimId = typeof payload?.claimId === "string" ? payload.claimId.trim() : ""
  if (!claimId) throw new Error(say(ctx, "请选择要填写领域字段的结论。", "Choose a conclusion for these domain fields."))
  if (!isObject(payload.fields)) throw new Error(say(ctx, "领域字段格式无效。", "Domain fields are invalid."))
  for (const value of Object.values(payload.fields)) {
    if (value !== null && value !== undefined && typeof value !== "string") {
      throw new Error(say(ctx, "领域字段只能填写文本。", "Domain fields accept text only."))
    }
  }
  return exclusive(ctx, async () => {
    const snapshot = await ctx.snapshot()
    const claim = claimsMap(snapshot).get(claimId)
    if (!claim || claim.withdrawn === true || claim.active === false) {
      throw new Error(say(ctx, "该结论当前不可用，无法保存领域字段。", "That conclusion is unavailable, so its domain fields cannot be saved."))
    }
    const store = await readStore(ctx)
    const values = normalizeDomainValues(domain, payload.fields)
    if (!Object.hasOwn(store.fields, claimId)) store.fields[claimId] = emptyFields()
    if (Object.keys(values).some(key => values[key])) store.fields[claimId][domain] = values
    else delete store.fields[claimId][domain]
    await ctx.write(KEY, store)
    return {
      saved: true,
      claimId,
      domain,
      values: Object.fromEntries(Object.entries(values)),
      activeDomain: store.settings.activeDomain,
    }
  })
}

async function preview(payload, ctx) {
  const kind = typeof payload?.kind === "string" ? payload.kind : "weekly"
  if (!KIND_IDS.includes(kind)) throw new Error(say(ctx, "未知的导出类型。", "Unknown export type."))
  const snapshot = await ctx.snapshot()
  const store = await readStore(ctx)
  const map = claimsMap(snapshot)
  const claimIds = validateClaimIds(payload, map, ctx)
  const domain = store.settings.activeDomain
  const overrides = prepareOverrides(payload, claimIds, domain, ctx)
  const title = titleFor(payload, ctx, snapshot, kind)
  const now = Date.now()
  const {record, output} = buildRecordData({
    ctx, snapshot, store, kind, title, claimIds, version: null, now, domain, overrides,
  })
  return previewView(record, output, ctx)
}

async function writeExportRecord(ctx, store, record) {
  store.records.push(record)
  store.nextVersion = Math.max(store.nextVersion, record.version + 1)
  await ctx.write(KEY, store)
}

async function exportReport(payload, ctx) {
  const kind = typeof payload?.kind === "string" ? payload.kind : ""
  if (!KIND_IDS.includes(kind)) throw new Error(say(ctx, "未知的导出类型。", "Unknown export type."))
  return exclusive(ctx, async () => {
    const snapshot = await ctx.snapshot()
    const map = claimsMap(snapshot)
    const store = await readStore(ctx)
    const claimIds = validateClaimIds(payload, map, ctx)
    const domain = store.settings.activeDomain
    const overrides = prepareOverrides(payload, claimIds, domain, ctx)
    const title = titleFor(payload, ctx, snapshot, kind)
    const version = store.nextVersion
    const now = Date.now()
    const {record} = buildRecordData({
      ctx, snapshot, store, kind, title, claimIds, version, now, domain, overrides,
    })
    const id = `report-${randomUUID()}`
    const fullRecord = {id, ...record}
    const content = await exportContent(fullRecord)
    await ctx.assertCurrent()
    const savedPath = await ctx.save(defaultFilename(ctx, title, kind, version), content)
    if (!savedPath) return {saved: false, cancelled: true}
    await ctx.assertCurrent()
    if (domain && overrides) {
      for (const claimId of claimIds) {
        if (!Object.hasOwn(overrides, claimId)) continue
        const values = overrides[claimId]
        if (!Object.hasOwn(store.fields, claimId)) store.fields[claimId] = emptyFields()
        if (Object.keys(values).some(key => values[key])) store.fields[claimId][domain] = values
        else delete store.fields[claimId][domain]
      }
    }
    try {
      await writeExportRecord(ctx, store, fullRecord)
    } catch (error) {
      throw new Error(say(ctx, `文件已保存到所选位置，但未能记入报告历史。请保留该文件并重试保存记录：${savedPath}。${error.message}`, `The file was saved, but the report history could not be recorded. Keep the file and retry saving history: ${savedPath}. ${error.message}`))
    }
    return {saved: true, path: savedPath, record: recordView(fullRecord, map)}
  })
}

async function reprintReport(payload, ctx) {
  const id = typeof payload?.id === "string" ? payload.id : ""
  if (!id) throw new Error(say(ctx, "缺少历史报告编号。", "Missing report ID."))
  return exclusive(ctx, async () => {
    const snapshot = await ctx.snapshot()
    const store = await readStore(ctx)
    const record = store.records.find(item => item.id === id)
    if (!record) throw new Error(say(ctx, "找不到这份历史报告。", "That report version was not found."))
    const content = await exportContent(record)
    await ctx.assertCurrent()
    const savedPath = await ctx.save(defaultFilename(ctx, record.title, record.kind, record.version, true), content)
    if (!savedPath) return {saved: false, cancelled: true, id: record.id, version: record.version}
    return {saved: true, path: savedPath, record: recordView(record, claimsMap(snapshot))}
  })
}

function regenerationDraft(ctx, snapshot, store, oldRecord, version, now) {
  const map = claimsMap(snapshot)
  const claimIds = oldRecord.dependencies.map(dep => dep.id)
  for (const id of claimIds) {
    const claim = map.get(id)
    if (!claim || claim.withdrawn === true || claim.active === false) {
      return {unavailable: id, reason: say(ctx, `结论 ${id} 已撤回或不可用，请重新选择结论后再导出。`, `Conclusion ${id} has been withdrawn or is unavailable. Select conclusions again before exporting.`)}
    }
  }
  if (claimIds.length && !claimIds.every(id => typeof id === "string" && id)) {
    return {unavailable: "", reason: say(ctx, "旧报告的结论依赖记录无效。", "The old report has invalid conclusion dependencies.")}
  }
  const domain = DOMAIN_IDS.includes(oldRecord.domain) ? oldRecord.domain : null
  const title = singleLine(oldRecord.title, MAX_TITLE) || titleFor({}, ctx, snapshot, oldRecord.kind)
  const projectName = singleLine(snapshot.name, 120) || oldRecord.projectName || say(ctx, "当前项目", "Current project")
  const {record, output} = buildRecordData({
    ctx, snapshot, store, kind: oldRecord.kind, title, claimIds, version, now, domain, overrides: null, projectName,
  })
  return {record: {id: `report-${randomUUID()}`, ...record}, output}
}

async function saveRegenerated(ctx, snapshot, store, oldRecord, now) {
  const prepared = regenerationDraft(ctx, snapshot, store, oldRecord, store.nextVersion, now)
  if (prepared.unavailable !== undefined) return {ok: false, code: "unavailable", reason: prepared.reason}
  const fullRecord = prepared.record
  const content = await exportContent(fullRecord)
  await ctx.assertCurrent()
  const savedPath = await ctx.save(defaultFilename(ctx, fullRecord.title, fullRecord.kind, fullRecord.version), content)
  if (!savedPath) return {ok: false, code: "cancelled", cancelled: true, reason: say(ctx, "已取消，本份未生成新版本。", "Cancelled; no new version was created.")}
  await ctx.assertCurrent()
  try {
    await writeExportRecord(ctx, store, fullRecord)
  } catch (error) {
    throw new Error(say(ctx, `文件已保存到所选位置，但未能记入报告历史。请保留该文件并重试保存记录：${savedPath}。${error.message}`, `The file was saved, but the report history could not be recorded. Keep the file and retry saving history: ${savedPath}. ${error.message}`))
  }
  return {ok: true, id: oldRecord.id, path: savedPath, version: fullRecord.version, record: recordView(fullRecord, claimsMap(snapshot))}
}

async function regenerateReport(payload, ctx) {
  const id = typeof payload?.id === "string" ? payload.id : ""
  if (!id) throw new Error(say(ctx, "缺少历史报告编号。", "Missing report ID."))
  return exclusive(ctx, async () => {
    const snapshot = await ctx.snapshot()
    const store = await readStore(ctx)
    const oldRecord = store.records.find(item => item.id === id)
    if (!oldRecord) throw new Error(say(ctx, "找不到这份历史报告。", "That report version was not found."))
    const fresh = computeFreshness(oldRecord, claimsMap(snapshot))
    if (!fresh.stale) {
      return {saved: false, unchanged: true, reason: say(ctx, "这份报告已引用当前版本，无需更新。", "This report already references the current versions.")}
    }
    const result = await saveRegenerated(ctx, snapshot, store, oldRecord, Date.now())
    if (!result.ok) {
      if (result.code === "cancelled") return {saved: false, cancelled: true, reason: result.reason}
      throw new Error(result.reason)
    }
    return {saved: true, path: result.path, record: result.record, sourceVersion: oldRecord.version}
  })
}

async function syncReports(payload, ctx) {
  if (!Array.isArray(payload?.ids) || !payload.ids.length) {
    throw new Error(say(ctx, "请选择要同步的报告。", "Choose reports to sync."))
  }
  const ids = [...new Set(payload.ids.filter(id => typeof id === "string" && id))]
  if (!ids.length) throw new Error(say(ctx, "请选择要同步的报告。", "Choose reports to sync."))
  if (ids.length > MAX_CLAIMS) throw new Error(say(ctx, "一次选择的报告过多，请分批处理。", "Too many reports were selected; sync in smaller groups."))
  return exclusive(ctx, async () => {
    const snapshot = await ctx.snapshot()
    const map = claimsMap(snapshot)
    const store = await readStore(ctx)
    const now = Date.now()
    const results = []
    for (const id of ids) {
      const oldRecord = store.records.find(item => item.id === id)
      if (!oldRecord) {
        results.push({id, ok: false, code: "missing", reason: say(ctx, "找不到这份历史报告。", "That report version was not found.")})
        continue
      }
      const fresh = computeFreshness(oldRecord, map)
      if (!fresh.stale) {
        results.push({id, ok: false, code: "current", reason: say(ctx, "已引用当前版本，无需同步。", "Already references the current versions.")})
        continue
      }
      try {
        await ctx.assertCurrent()
        const result = await saveRegenerated(ctx, snapshot, store, oldRecord, now)
        if (!result.ok) {
          results.push({id, ok: false, code: result.code, cancelled: result.cancelled === true, reason: result.reason})
          continue
        }
        results.push({id, ok: true, saved: true, path: result.path, record: result.record, sourceVersion: oldRecord.version})
      } catch (error) {
        // A project change must stop the batch; a per-report save or renderer error can be reported per row.
        await ctx.assertCurrent()
        results.push({id, ok: false, code: "error", reason: error.message})
      }
    }
    return {
      results,
      savedCount: results.filter(result => result.ok).length,
      failedCount: results.filter(result => !result.ok && !result.cancelled && result.code !== "current").length,
    }
  })
}

export async function handle(action, payload, ctx) {
  if (typeof action !== "string" || !action.startsWith("reports.")) {
    throw new Error(say(ctx, "不支持的科研表达操作。", "Unsupported research expression action."))
  }
  if (!isObject(payload)) throw new Error(say(ctx, "请求内容无效。", "Invalid request."))
  switch (action) {
    case "reports.list": {
      const snapshot = await ctx.snapshot()
      const store = await readStore(ctx)
      return storeView(store, snapshot, ctx.zh)
    }
    case "reports.setDomain": return updateDomain(payload, ctx)
    case "reports.saveFields": return saveFields(payload, ctx)
    case "reports.preview": return preview(payload, ctx)
    case "reports.export": return exportReport(payload, ctx)
    case "reports.reprint": return reprintReport(payload, ctx)
    case "reports.regenerate": return regenerateReport(payload, ctx)
    case "reports.sync": return syncReports(payload, ctx)
    default:
      throw new Error(say(ctx, "不支持的科研表达操作。", "Unsupported research expression action."))
  }
}
