// Project-scoped literature library: read-only imports, page anchors, screening protocols.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, readFile, stat } from "node:fs/promises";

const STATE_KEY = "library_state";
const PAGE_CACHE_PREFIX = "library_pages_";
const MAX_IMPORT_BYTES = 8 * 1024 * 1024;
const MAX_IMPORT_ITEMS = 5000;
const MAX_FULLTEXT_PAGES = 500;
const ZOTERO_BASE = "http://127.0.0.1:23119/api/users/0";
const ZOTERO_PAGE_SIZE = 100;
const ZOTERO_TIMEOUT_MS = 5000;
const EXTRACTOR_FINGERPRINT = "lab-readPdf-v1";
const DRAFT_PROTOCOL_FIELDS = [
  { key: "question", zh: "研究问题", en: "Review question" },
  { key: "query", zh: "检索式", en: "Search query" },
  { key: "timeRange", zh: "时间范围", en: "Time range" },
  { key: "inclusion", zh: "纳入标准（每行一条）", en: "Inclusion criteria (one per line)" },
  { key: "exclusion", zh: "排除标准（每行一条）", en: "Exclusion criteria (one per line)" },
  { key: "extractionFields", zh: "计划提取字段（每行一项）", en: "Planned extraction fields (one per line)" },
];

const DOMAINS = [
  {
    id: "general",
    zh: "通用",
    en: "General",
    fields: [
      { key: "study", zh: "研究设计/材料", en: "Study design / material" },
      { key: "finding", zh: "核心发现", en: "Key finding" },
      { key: "limitation", zh: "局限或边界", en: "Limitation or boundary" },
      { key: "pageNote", zh: "原文页码与说明", en: "Source page and note" },
    ],
  },
  {
    id: "quantitative",
    zh: "定量实验",
    en: "Quantitative experiments",
    fields: [
      { key: "sample", zh: "样本量与重复单位", en: "Sample size and replication unit" },
      { key: "arms", zh: "干预与对照", en: "Intervention and control" },
      { key: "outcome", zh: "指标与单位", en: "Outcome and unit" },
      { key: "dedup", zh: "去重规则", en: "Deduplication rule" },
    ],
  },
  {
    id: "mathematics",
    zh: "理论数学",
    en: "Theoretical mathematics",
    fields: [
      { key: "definitions", zh: "核心定义", en: "Core definitions" },
      { key: "assumptions", zh: "假设", en: "Assumptions" },
      { key: "dependencies", zh: "引理依赖链", en: "Lemma dependency chain" },
      { key: "proof", zh: "证明法或反例边界", en: "Proof method or counterexample boundary" },
    ],
  },
  {
    id: "humanities",
    zh: "人文史料",
    en: "Humanities sources",
    fields: [
      { key: "sourceType", zh: "史料类型", en: "Source type" },
      { key: "edition", zh: "年代与版本", en: "Date and edition" },
      { key: "holding", zh: "馆藏卷页或出处", en: "Holding, volume, or page" },
      { key: "passage", zh: "原句与异文", en: "Passage and variant" },
    ],
  },
];

const DOMAIN_IDS = new Set(DOMAINS.map((item) => item.id));
const RELATION_KINDS = new Set(["supports", "contradicts", "uses-data", "follows", "related"]);
const ANNOTATION_KINDS = new Set(["excerpt", "note", "variant", "ocr"]);
const SCREEN_DECISIONS = new Set(["pending", "include", "exclude", "maybe"]);
const ZOTERO_TYPES = {
  journalArticle: "article-journal",
  conferencePaper: "paper-conference",
  book: "book",
  bookSection: "chapter",
  thesis: "thesis",
  report: "report",
  webpage: "webpage",
  dataset: "dataset",
  manuscript: "manuscript",
  preprint: "article",
  encyclopediaArticle: "entry-encyclopedia",
  dictionaryEntry: "entry-dictionary",
  document: "document",
  patent: "patent",
  newspaperArticle: "article-newspaper",
  magazineArticle: "article-magazine",
};

let pdfModulePromise = null;
const queues = new Map();

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function has(ctx, key) {
  return isRecord(ctx) && Object.prototype.hasOwnProperty.call(ctx, key) ? ctx[key] : undefined;
}

function text(ctx, zh, en) {
  return ctx?.zh ? zh : en;
}

function nowIso() {
  return new Date().toISOString();
}

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

function shortHash(value) {
  return hash(value).slice(0, 12);
}

function cleanSingle(value, max = 1000) {
  if (value === undefined || value === null) return "";
  let result = String(value).normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (result.length > max) result = result.slice(0, max).trim();
  return result;
}

function cleanText(value, max = 50000) {
  if (value === undefined || value === null) return "";
  let result = String(value).replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  result = result.trim();
  if (result.length > max) result = result.slice(0, max).trimEnd();
  return result;
}

function cleanLines(value, maxItems = 60, maxLength = 500) {
  const source = Array.isArray(value) ? value : String(value ?? "").split(/\r?\n/);
  const result = [];
  const seen = new Set();
  for (const item of source) {
    const line = cleanSingle(item, maxLength);
    if (!line || seen.has(line)) continue;
    seen.add(line);
    result.push(line);
    if (result.length >= maxItems) break;
  }
  return result;
}

function cleanTags(value) {
  const source = Array.isArray(value) ? value : String(value ?? "").split(/[,;，；\n]/);
  return cleanLines(source, 40, 80);
}

function cleanYear(value) {
  if (typeof value === "number" && Number.isFinite(value)) value = String(Math.trunc(value));
  const match = String(value ?? "").match(/(?<!\d)(1[4-9]\d{2}|20\d{2}|2100)(?!\d)/);
  return match ? match[1] : "";
}

function issuedYear(issued) {
  if (!issued) return "";
  if (typeof issued === "number") return cleanYear(issued);
  if (typeof issued === "string") return cleanYear(issued);
  if (Array.isArray(issued?.["date-parts"]) && Array.isArray(issued["date-parts"][0])) {
    return cleanYear(issued["date-parts"][0][0]);
  }
  if (issued.year !== undefined) return cleanYear(issued.year);
  if (issued.raw) return cleanYear(issued.raw);
  if (issued.literal) return cleanYear(issued.literal);
  return "";
}

function normalizedSpacing(value) {
  return cleanSingle(value, 4000).normalize("NFKC").toLowerCase().replace(/[.,;]+$/g, "").trim();
}

function normalizeDoi(value) {
  let result = normalizedSpacing(value);
  result = result.replace(/^doi:\s*/i, "").replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
  try {
    result = decodeURIComponent(result);
  } catch {}
  result = result.replace(/\s+/g, "").replace(/[.,;]+$/g, "");
  if (!result || result.length > 300 || !/^10\.\d{4,9}\/\S+$/i.test(result)) return "";
  return result;
}

function normalizeIsbn(value) {
  const source = Array.isArray(value) ? value.find((item) => cleanSingle(item)) : value;
  const result = String(source ?? "").normalize("NFKC").toUpperCase().replace(/[^0-9X]/g, "");
  if (![10, 13].includes(result.length)) return "";
  if (result.length === 13 && !/^\d{13}$/.test(result)) return "";
  if (result.length === 10 && !/^\d{9}[\dX]$/.test(result)) return "";
  return result;
}

function normalizePmid(value) {
  const result = String(value ?? "").normalize("NFKC").replace(/^pmid:\s*/i, "").trim();
  return /^\d{1,12}$/.test(result) ? result : "";
}

function normTitle(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/\\[a-z]+/g, " ")
    .replace(/[{}$^_~]/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function normalizeAuthorName(author) {
  if (!author) return "";
  const raw = typeof author === "string" ? author : author.family || author.literal || author.given || author.name || "";
  let result = String(raw).split(",")[0].normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase();
  result = result.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return result.slice(0, 160);
}

function firstAuthorKey(record) {
  return normalizeAuthorName(record.authors?.[0]);
}

function diceCoefficient(left, right) {
  if (left === right) return 1;
  if (!left || !right || left.length < 2 || right.length < 2) return 0;
  const pairs = new Map();
  for (let index = 0; index < left.length - 1; index += 1) {
    const pair = left.slice(index, index + 2);
    pairs.set(pair, (pairs.get(pair) || 0) + 1);
  }
  let overlap = 0;
  for (let index = 0; index < right.length - 1; index += 1) {
    const pair = right.slice(index, index + 2);
    const count = pairs.get(pair) || 0;
    if (count > 0) {
      overlap += 1;
      pairs.set(pair, count - 1);
    }
  }
  return (2 * overlap) / (left.length - 1 + right.length - 1);
}

function normalizeAuthors(value) {
  let source = value;
  if (typeof source === "string") {
    source = source.split(/[;\n；]/).map((item) => item.trim()).filter(Boolean);
  }
  if (!Array.isArray(source)) return [];
  const result = [];
  for (const raw of source.slice(0, 80)) {
    if (typeof raw === "string") {
      const lit = cleanSingle(raw, 240);
      if (lit) result.push({ family: "", given: "", literal: lit });
      continue;
    }
    if (!isRecord(raw)) continue;
    const family = cleanSingle(raw.family ?? raw.lastName ?? raw.last ?? raw.name, 160);
    const given = cleanSingle(raw.given ?? raw.firstName ?? raw.first ?? "", 160);
    const literal = cleanSingle(raw.literal ?? raw.fullName ?? raw.name ?? "", 240);
    if (family || given || literal) result.push({ family, given, literal });
  }
  return result;
}

function authorDisplay(author) {
  if (!author) return "";
  if (author.literal) return author.literal;
  if (author.family && author.given) return `${author.given} ${author.family}`;
  return author.family || author.given || "";
}

function emptyState() {
  return {
    version: 1,
    revision: 0,
    updatedAt: "",
    records: [],
    annotations: [],
    relations: [],
    protocols: [],
    screening: [],
    extractions: [],
    domain: "general",
    activeProtocolId: "",
    dismissedDuplicates: [],
    imports: [],
  };
}

function normalizeAttachment(raw) {
  if (!isRecord(raw)) return null;
  return {
    id: String(raw.id || ""),
    relativePath: String(raw.relativePath || ""),
    name: cleanSingle(raw.name, 300) || "document.pdf",
    digest: typeof raw.digest === "string" ? raw.digest : "",
    size: Number.isSafeInteger(raw.size) ? raw.size : 0,
    version: Number.isSafeInteger(raw.version) && raw.version > 0 ? raw.version : 1,
    kind: raw.kind === "zotero-reference" ? "zotero-reference" : "file",
    externalOnly: raw.externalOnly === true || raw.kind === "zotero-reference",
    zoteroKey: cleanSingle(raw.zoteroKey, 80),
    addedAt: raw.addedAt || "",
    updatedAt: raw.updatedAt || "",
    pages: Number.isSafeInteger(raw.pages) && raw.pages > 0 ? raw.pages : null,
    coveredPages: Array.isArray(raw.coveredPages) ? raw.coveredPages.filter(Number.isInteger) : [],
    ocrPages: Array.isArray(raw.ocrPages) ? raw.ocrPages.filter(Number.isInteger) : [],
    failedPages: Array.isArray(raw.failedPages) ? raw.failedPages.filter(Number.isInteger) : [],
    readFailed: raw.readFailed === true,
    readErrorCode: cleanSingle(raw.readErrorCode, 80),
    missing: raw.missing === true,
    drift: raw.drift === true,
    observedDigest: typeof raw.observedDigest === "string" ? raw.observedDigest : "",
    coverage: typeof raw.coverage === "string" ? raw.coverage : "not-read",
    versions: Array.isArray(raw.versions) ? raw.versions : [],
  };
}

function normalizeRecord(raw) {
  if (!isRecord(raw)) return null;
  const identifiers = isRecord(raw.identifiers) ? raw.identifiers : {};
  const doi = normalizeDoi(identifiers.doi ?? raw.DOI);
  const isbn = normalizeIsbn(identifiers.isbn ?? raw.ISBN);
  const pmid = normalizePmid(identifiers.pmid ?? raw.PMID);
  const authors = normalizeAuthors(raw.authors);
  return {
    id: String(raw.id || ""),
    type: cleanSingle(raw.type, 64) || "article",
    title: cleanSingle(raw.title, 2000),
    authors,
    year: cleanYear(raw.year),
    containerTitle: cleanSingle(raw.containerTitle, 600),
    publisher: cleanSingle(raw.publisher, 400),
    volume: cleanSingle(raw.volume, 80),
    issue: cleanSingle(raw.issue, 80),
    pages: cleanSingle(raw.pages, 80),
    DOI: cleanSingle(raw.DOI, 300),
    ISBN: cleanSingle(raw.ISBN, 120),
    PMID: cleanSingle(raw.PMID, 80),
    URL: cleanSingle(raw.URL, 1000),
    abstract: cleanText(raw.abstract, 50000),
    note: cleanText(raw.note, 50000),
    language: cleanSingle(raw.language, 60),
    tags: cleanTags(raw.tags),
    identifiers: { doi, isbn, pmid },
    sources: Array.isArray(raw.sources) ? raw.sources.filter(isRecord).map((source) => ({
      kind: cleanSingle(source.kind, 40),
      sourceId: cleanSingle(source.sourceId, 300),
      importDigest: cleanSingle(source.importDigest, 80),
      importedAt: source.importedAt || "",
      label: cleanSingle(source.label, 200),
    })) : [],
    attachments: Array.isArray(raw.attachments) ? raw.attachments.map(normalizeAttachment).filter(Boolean) : [],
    createdAt: raw.createdAt || "",
    updatedAt: raw.updatedAt || "",
    mergedInto: String(raw.mergedInto || ""),
    mergedAt: raw.mergedAt || "",
    aliases: Array.isArray(raw.aliases) ? raw.aliases.filter((item) => typeof item === "string") : [],
    alternateIdentifiers: Array.isArray(raw.alternateIdentifiers) ? raw.alternateIdentifiers.filter(isRecord) : [],
  };
}

function normalizeState(raw) {
  if (!isRecord(raw) || raw.version !== 1) return emptyState();
  const state = emptyState();
  state.revision = Number.isSafeInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0;
  state.updatedAt = raw.updatedAt || "";
  state.records = Array.isArray(raw.records) ? raw.records.map(normalizeRecord).filter((item) => item && item.id) : [];
  state.annotations = Array.isArray(raw.annotations) ? raw.annotations.filter(isRecord) : [];
  state.relations = Array.isArray(raw.relations) ? raw.relations.filter(isRecord) : [];
  state.protocols = Array.isArray(raw.protocols) ? raw.protocols.filter(isRecord) : [];
  state.screening = Array.isArray(raw.screening) ? raw.screening.filter(isRecord) : [];
  state.extractions = Array.isArray(raw.extractions) ? raw.extractions.filter(isRecord) : [];
  state.dismissedDuplicates = Array.isArray(raw.dismissedDuplicates) ? raw.dismissedDuplicates.filter(isRecord) : [];
  state.imports = Array.isArray(raw.imports) ? raw.imports.filter(isRecord) : [];
  state.domain = DOMAIN_IDS.has(raw.domain) ? raw.domain : "general";
  state.activeProtocolId = typeof raw.activeProtocolId === "string" ? raw.activeProtocolId : "";
  return state;
}

function publicDomains() {
  return DOMAINS.map((domain) => ({
    id: domain.id,
    zh: domain.zh,
    en: domain.en,
    fields: domain.fields.map((field) => ({ key: field.key, zh: field.zh, en: field.en })),
  }));
}

function domainOf(id) {
  return DOMAINS.find((domain) => domain.id === id) || DOMAINS[0];
}

function newId(prefix, seed, used) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const candidate = `${prefix}_${shortHash(`${prefix}:${seed}:${attempt}`)}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${prefix}_${shortHash(`${prefix}:${seed}:${nowIso()}`)}`;
}

function recordFromRaw(raw, source, id) {
  const copyright = raw;
  return {
    id,
    type: cleanSingle(copyright.type, 64) || "article",
    title: cleanSingle(copyright.title, 2000),
    authors: normalizeAuthors(copyright.authors),
    year: cleanYear(copyright.year),
    containerTitle: cleanSingle(copyright.containerTitle, 600),
    publisher: cleanSingle(copyright.publisher, 400),
    volume: cleanSingle(copyright.volume, 80),
    issue: cleanSingle(copyright.issue, 80),
    pages: cleanSingle(copyright.pages, 80),
    DOI: cleanSingle(copyright.DOI, 300),
    ISBN: cleanSingle(copyright.ISBN, 120),
    PMID: cleanSingle(copyright.PMID, 80),
    URL: cleanSingle(copyright.URL, 1000),
    abstract: cleanText(copyright.abstract, 50000),
    note: cleanText(copyright.note, 50000),
    language: cleanSingle(copyright.language, 60),
    tags: cleanTags(copyright.tags),
    identifiers: {
      doi: normalizeDoi(copyright.DOI ?? copyright.identifiers?.doi),
      isbn: normalizeIsbn(copyright.ISBN ?? copyright.identifiers?.isbn),
      pmid: normalizePmid(copyright.PMID ?? copyright.identifiers?.pmid),
    },
    sources: [source],
    attachments: Array.isArray(raw.attachments) ? raw.attachments.map(normalizeAttachment).filter(Boolean) : [],
    createdAt: nowIso(),
    updatedAt: nowIso(),
    mergedInto: "",
    mergedAt: "",
    aliases: [],
    alternateIdentifiers: [],
  };
}

function cslToRaw(item) {
  const authors = Array.isArray(item.author) ? item.author.map((author) => {
    if (typeof author === "string") return { literal: cleanSingle(author, 240) };
    if (author?.literal) return { literal: cleanSingle(author.literal, 240) };
    return {
      family: cleanSingle(author?.family ?? author?.lastName, 160),
      given: cleanSingle(author?.given ?? author?.firstName, 160),
      literal: cleanSingle(author?.name, 240),
    };
  }).filter((author) => author.literal || author.family || author.given) : [];
  const tags = item.keyword ?? item.keywords ?? item.tags ?? item.categories ?? "";
  return {
    type: cleanSingle(item.type, 64) || "article",
    title: cleanSingle(item.title ?? item.headline, 2000),
    authors,
    year: issuedYear(item.issued ?? item.published),
    containerTitle: cleanSingle(item["container-title"] ?? item["collection-title"], 600),
    publisher: cleanSingle(item.publisher, 400),
    volume: cleanSingle(item.volume, 80),
    issue: cleanSingle(item.issue, 80),
    pages: cleanSingle(item.page ?? item.pages, 80),
    DOI: cleanSingle(item.DOI ?? item.doi, 300),
    ISBN: cleanSingle(Array.isArray(item.ISBN) ? item.ISBN[0] : item.ISBN, 120),
    PMID: cleanSingle(item.PMID ?? item.pmid, 80),
    URL: cleanSingle(item.URL ?? item.url, 1000),
    abstract: cleanText(item.abstract, 50000),
    note: cleanText(item.note, 50000),
    language: cleanSingle(item.language, 60),
    tags,
  };
}

function zoteroToRaw(item, attachments) {
  const data = item.data || {};
  const creators = Array.isArray(data.creators) ? data.creators : [];
  const authors = creators.filter((creator) => creator && ["author", "editor", "inventor", "presenter"].includes(creator.creatorType || "author"))
    .map((creator) => {
      if (creator.name) return { literal: cleanSingle(creator.name, 240) };
      const family = cleanSingle(creator.lastName ?? creator.family ?? "", 160);
      const given = cleanSingle(creator.firstName ?? creator.given ?? "", 160);
      return { family, given, literal: "" };
    }).filter((author) => author.literal || author.family || author.given);
  const date = cleanSingle(data.date ?? data.issued ?? "", 120);
  return {
    type: ZOTERO_TYPES[data.itemType] || "article",
    title: cleanSingle(data.title ?? data.name, 2000),
    authors,
    year: cleanYear(date),
    containerTitle: cleanSingle(data.publicationTitle ?? data.bookTitle ?? data.proceedingsTitle ?? data.websiteTitle ?? data.university ?? "", 600),
    publisher: cleanSingle(data.publisher ?? data.institution ?? "", 400),
    volume: cleanSingle(data.volume, 80),
    issue: cleanSingle(data.issue, 80),
    pages: cleanSingle(data.pages, 80),
    DOI: cleanSingle(data.DOI, 300),
    ISBN: cleanSingle(data.ISBN, 120),
    PMID: cleanSingle(data.PMID, 80),
    URL: cleanSingle(data.url, 1000),
    abstract: cleanText(data.abstractNote, 50000),
    note: "",
    language: cleanSingle(data.language, 60),
    tags: Array.isArray(data.tags) ? data.tags.map((tag) => tag?.tag ?? tag).filter(Boolean) : [],
    attachments: attachments.map((attachment) => {
      const attachmentData = attachment.data || {};
      return {
        id: `att_${shortHash(`zotero:${attachment.key}:${attachmentData.filename || attachmentData.title || ""}`)}`,
        relativePath: "",
        name: cleanSingle(attachmentData.filename ?? attachmentData.title, 300) || "Zotero PDF",
        digest: "",
        size: 0,
        version: 1,
        kind: "zotero-reference",
        externalOnly: true,
        zoteroKey: cleanSingle(attachment.key, 80),
        addedAt: nowIso(),
        updatedAt: nowIso(),
        pages: null,
        coveredPages: [],
        ocrPages: [],
        failedPages: [],
        readFailed: false,
        readErrorCode: "",
        coverage: "not-read",
        versions: [],
      };
    }),
  };
}

function alreadyImported(state, kind, sourceId, originDigest) {
  return (state.records || []).some((record) => (record.sources || []).some((source) => {
    if (source.kind !== kind) return false;
    if (kind === "zotero-local") return Boolean(source.sourceId && sourceId && source.sourceId === sourceId);
    return Boolean(sourceId && source.sourceId === sourceId && originDigest && source.importDigest === originDigest);
  }));
}

function addImportedRecords(state, entries, kind, originDigest, label) {
  const used = new Set([
    ...state.records.map((record) => record.id),
    ...state.annotations.map((annotation) => annotation.id),
    ...state.relations.map((relation) => relation.id),
    ...state.protocols.map((protocol) => protocol.id),
  ]);
  const report = { kind, label, total: entries.length, added: 0, skipped: 0, invalid: 0, metadataOnly: 0, attachmentReferences: 0, addedIds: [], truncated: false };
  for (const entry of entries) {
    if (!isRecord(entry.raw) || !cleanSingle(entry.raw.title, 2000)) {
      report.invalid += 1;
      continue;
    }
    const sourceId = cleanSingle(entry.sourceId, 300) || `title:${shortHash(`${kind}:${entry.raw.type}:${entry.raw.title}:${entry.raw.year}`)}`;
    if (alreadyImported(state, kind, sourceId, originDigest)) {
      report.skipped += 1;
      continue;
    }
    const id = newId("rec", `${kind}:${sourceId}:${originDigest}:${entry.raw.title}`, used);
    used.add(id);
    const source = {
      kind,
      sourceId,
      importDigest: kind === "csl-json" ? originDigest : "",
      importedAt: nowIso(),
      label: cleanSingle(label, 200),
    };
    if (kind === "zotero-local") source.importDigest = "";
    const record = recordFromRaw(entry.raw, source, id);
    if (kind === "zotero-local") {
      record.sources[0].sourceVersion = cleanSingle(entry.version, 40);
      record.attachments.forEach((attachment) => {
        if (!used.has(attachment.id)) used.add(attachment.id);
        else attachment.id = newId("att", `${id}:${attachment.zoteroKey}`, used);
      });
      report.attachmentReferences += record.attachments.length;
    }
    if (record.attachments.length === 0) report.metadataOnly += 1;
    state.records.push(record);
    report.added += 1;
    report.addedIds.push(id);
  }
  return report;
}

function findRecord(state, recordId) {
  return state.records.find((record) => record.id === recordId);
}

function findAttachment(state, recordId, attachmentId) {
  const record = findRecord(state, recordId);
  if (!record) return {};
  return { record, attachment: record.attachments.find((item) => item.id === attachmentId) };
}

function cleanKind(value) {
  return ANNOTATION_KINDS.has(value) ? value : "note";
}

function deterministicGroupId(ids) {
  return `dup_${shortHash(ids.slice().sort().join("|"))}`;
}

function duplicateSignature(ids) {
  return ids.slice().sort().join("|");
}

function detectDuplicates(records, dismissed = []) {
  const ids = records.map((record) => record.id);
  const parent = new Map(ids.map((id) => [id, id]));
  const find = (id) => {
    let current = id;
    while (parent.get(current) !== current) {
      parent.set(current, parent.get(parent.get(current)));
      current = parent.get(current);
    }
    return current;
  };
  const union = (left, right) => {
    const a = find(left);
    const b = find(right);
    if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
  };
  const joinMap = (map) => {
    for (const group of map.values()) {
      for (let index = 1; index < group.length; index += 1) union(group[0].id, group[index].id);
    }
  };
  const doiGroups = new Map();
  const isbnGroups = new Map();
  const pmidGroups = new Map();
  const metadataGroups = new Map();
  for (const record of records) {
    if (record.identifiers.doi) {
      if (!doiGroups.has(record.identifiers.doi)) doiGroups.set(record.identifiers.doi, []);
      doiGroups.get(record.identifiers.doi).push(record);
    }
    if (record.identifiers.isbn) {
      if (!isbnGroups.has(record.identifiers.isbn)) isbnGroups.set(record.identifiers.isbn, []);
      isbnGroups.get(record.identifiers.isbn).push(record);
    }
    if (record.identifiers.pmid) {
      if (!pmidGroups.has(record.identifiers.pmid)) pmidGroups.set(record.identifiers.pmid, []);
      pmidGroups.get(record.identifiers.pmid).push(record);
    }
    const title = normTitle(record.title);
    if (title) {
      const key = `${record.type || ""}|${title}|${record.year || ""}|${firstAuthorKey(record)}`;
      if (!metadataGroups.has(key)) metadataGroups.set(key, []);
      metadataGroups.get(key).push(record);
    }
  }
  for (const group of [...doiGroups.values(), ...isbnGroups.values(), ...pmidGroups.values(), ...metadataGroups.values()]) {
    if (group.length > 1) joinMap(new Map([[group[0].id, group]]));
  }
  const fuzzyBlocks = new Map();
  for (const record of records) {
    const title = normTitle(record.title);
    if (title.length < 12) continue;
    const block = firstAuthorKey(record) || (record.year ? `year:${record.year}` : "");
    if (!block) continue;
    if (!fuzzyBlocks.has(block)) fuzzyBlocks.set(block, []);
    fuzzyBlocks.get(block).push({ record, title });
  }
  for (const block of fuzzyBlocks.values()) {
    for (let left = 0; left < block.length; left += 1) {
      for (let right = left + 1; right < block.length; right += 1) {
        if (find(block[left].record.id) === find(block[right].record.id)) continue;
        const yearDifference = block[left].record.year && block[right].record.year
          ? Math.abs(Number(block[left].record.year) - Number(block[right].record.year)) : 0;
        if (yearDifference > 1) continue;
        if (diceCoefficient(block[left].title, block[right].title) >= 0.88) union(block[left].record.id, block[right].record.id);
      }
    }
  }
  const components = new Map();
  for (const record of records) {
    const root = find(record.id);
    if (!components.has(root)) components.set(root, []);
    components.get(root).push(record);
  }
  const dismissedSet = new Set(dismissed.map((item) => duplicateSignature(item.ids || [])).filter(Boolean));
  const groups = [];
  for (const members of components.values()) {
    if (members.length < 2) continue;
    const groupIds = members.map((record) => record.id);
    const signature = duplicateSignature(groupIds);
    if (dismissedSet.has(signature)) continue;
    const dois = new Set(members.map((record) => record.identifiers.doi).filter(Boolean));
    const isbns = new Set(members.map((record) => record.identifiers.isbn).filter(Boolean));
    const pmids = new Set(members.map((record) => record.identifiers.pmid).filter(Boolean));
    let kind = "review";
    let reasonZh = "题名相近，仍需人工核对";
    let reasonEn = "Titles are similar; manual review is needed";
    if (dois.size > 1) {
      kind = "conflict";
      reasonZh = "题名或组内关系相同，但 DOI 不同";
      reasonEn = "Same title or linked group, but different DOIs";
    } else if (isbns.size > 1) {
      kind = "conflict";
      reasonZh = "组内 ISBN 冲突";
      reasonEn = "Conflicting ISBNs in the group";
    } else if (pmids.size > 1) {
      kind = "conflict";
      reasonZh = "组内 PMID 冲突";
      reasonEn = "Conflicting PMIDs in the group";
    } else if (dois.size === 1) {
      const matching = members.filter((record) => record.identifiers.doi === [...dois][0]).length === members.length;
      kind = matching ? "exact" : "review";
      reasonZh = matching ? "DOI 相同" : "部分条目共享 DOI，仍待确认";
      reasonEn = matching ? "Same DOI" : "Some records share a DOI; review is needed";
    } else if (isbns.size === 1 && members.every((record) => record.identifiers.isbn)) {
      kind = "exact";
      reasonZh = "ISBN 相同";
      reasonEn = "Same ISBN";
    } else if (pmids.size === 1 && members.every((record) => record.identifiers.pmid)) {
      kind = "exact";
      reasonZh = "PMID 相同";
      reasonEn = "Same PMID";
    } else {
      const metadataSame = new Set(members.map((record) => `${record.type}|${normTitle(record.title)}|${record.year}|${firstAuthorKey(record)}`)).size === 1;
      reasonZh = metadataSame ? "题名、年份和首作者相同，标识符缺失或不足" : "题名相近，仍需人工核对";
      reasonEn = metadataSame ? "Same title, year and first author; identifiers are missing or incomplete" : "Titles are similar; manual review is needed";
    }
    groups.push({
      id: deterministicGroupId(groupIds),
      kind,
      reasonZh,
      reasonEn,
      signature,
      ids: groupIds.slice().sort(),
      records: members.map((record) => ({
        id: record.id,
        title: record.title,
        year: record.year,
        DOI: record.DOI,
        ISBN: record.ISBN,
        firstAuthor: authorDisplay(record.authors[0]),
        type: record.type,
      })),
    });
  }
  return groups.sort((left, right) => left.id.localeCompare(right.id));
}

function canonicalMap(records) {
  const byId = new Map(records.map((record) => [record.id, record]));
  const map = new Map();
  for (const record of records) {
    let current = record;
    const seen = new Set();
    while (current?.mergedInto && !seen.has(current.id)) {
      seen.add(current.id);
      const next = byId.get(current.mergedInto);
      if (!next) break;
      current = next;
    }
    map.set(record.id, current.id);
  }
  return map;
}

function summarizeProtocol(state, protocolId, activeRecords) {
  const decisions = new Map();
  for (const item of state.screening) {
    if (item.protocolId === protocolId) decisions.set(item.recordId, item);
  }
  const counts = { include: 0, exclude: 0, maybe: 0, pending: 0, totalActive: activeRecords.length, reasons: {} };
  for (const record of activeRecords) {
    const item = decisions.get(record.id);
    const decision = item && SCREEN_DECISIONS.has(item.decision) ? item.decision : "pending";
    counts[decision] += 1;
    if (decision === "exclude") {
      const label = cleanSingle(item.reason || item.reasonCode || "unspecified", 300);
      counts.reasons[label] = (counts.reasons[label] || 0) + 1;
    }
  }
  return counts;
}

function buildView(state) {
  const activeRecords = state.records.filter((record) => !record.mergedInto);
  const duplicateGroups = detectDuplicates(activeRecords, state.dismissedDuplicates);
  const canonical = canonicalMap(state.records);
  const attachments = new Map();
  for (const record of state.records) {
    for (const attachment of record.attachments) attachments.set(attachment.id, { attachment, recordId: record.id });
  }
  const annotations = state.annotations.map((annotation) => {
    let anchorStatus = "unanchored";
    let attachmentName = "";
    const found = annotation.attachmentId ? attachments.get(annotation.attachmentId) : null;
    if (annotation.attachmentId && annotation.attachmentDigest) {
      if (!found) anchorStatus = "missing";
      else {
        const attachment = found.attachment;
        attachmentName = attachment.name;
        anchorStatus = attachment.digest && attachment.digest === annotation.attachmentDigest ? "valid" : "stale";
        if (anchorStatus === "valid" && attachment.pages && annotation.pageNumber > attachment.pages) anchorStatus = "out-of-range";
      }
    }
    return {
      ...annotation,
      anchorStatus,
      anchorStale: ["missing", "stale", "out-of-range"].includes(anchorStatus),
      attachmentName,
      canonicalRecordId: canonical.get(annotation.recordId) || annotation.recordId,
    };
  });
  const relations = state.relations.map((relation) => ({
    ...relation,
    fromCanonicalId: canonical.get(relation.fromRecordId) || relation.fromRecordId,
    toCanonicalId: canonical.get(relation.toRecordId) || relation.toRecordId,
  }));
  const counts = {};
  for (const protocol of state.protocols) counts[protocol.id] = summarizeProtocol(state, protocol.id, activeRecords);
  const archivedCount = state.records.length - activeRecords.length;
  const pendingDuplicateExtra = duplicateGroups.reduce((total, group) => total + group.ids.length - 1, 0);
  return {
    revision: state.revision,
    updatedAt: state.updatedAt || "",
    records: state.records,
    annotations,
    relations,
    protocols: state.protocols,
    screening: state.screening,
    extractions: state.extractions,
    domain: state.domain,
    domains: publicDomains(),
    activeProtocolId: state.activeProtocolId || state.protocols.at(-1)?.id || "",
    duplicateGroups,
    dismissedDuplicates: state.dismissedDuplicates,
    protocolCounts: counts,
    summary: {
      totalRecords: state.records.length,
      activeRecords: activeRecords.length,
      archivedDuplicates: archivedCount,
      pendingDuplicateGroups: duplicateGroups.length,
      pendingDuplicateExtra,
      metadataOnly: activeRecords.filter((record) => !record.attachments.some((attachment) => !attachment.externalOnly)).length,
      fullText: activeRecords.filter((record) => record.attachments.some((attachment) => attachment.coverage === "full-text" && !attachment.readFailed && !attachment.drift)).length,
      protocolVersions: state.protocols.length,
    },
  };
}

async function hashFile(absolute) {
  return new Promise((resolve, reject) => {
    const digest = createHash("sha256");
    const stream = createReadStream(absolute);
    stream.on("error", reject);
    stream.on("data", (chunk) => digest.update(chunk));
    stream.on("end", () => resolve(digest.digest("hex")));
  });
}

async function readHeader(absolute, bytes = 1024) {
  const handle = await open(absolute, "r");
  try {
    const buffer = Buffer.alloc(bytes);
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
    return buffer.subarray(0, bytesRead).toString("latin1");
  } finally {
    await handle.close();
  }
}

function normalizeRelative(value) {
  let relative = String(value ?? "").trim().replace(/\\/g, "/");
  while (relative.startsWith("./")) relative = relative.slice(2);
  if (!relative || relative.length > 1024 || /[\u0000-\u001f\u007f]/.test(relative)) throw new Error("Invalid project file path");
  if (/^(?:[A-Za-z]:)?\//.test(relative) || relative.split("/").includes("..")) throw new Error("Only project-relative paths are accepted");
  return relative;
}

function pageCacheKey(attachmentId, digest, pageNumber) {
  return PAGE_CACHE_PREFIX + hash(`${attachmentId}:${digest}:${pageNumber}`);
}

function addPage(list, page) {
  if (!list.includes(page)) list.push(page);
  list.sort((left, right) => left - right);
}

function removePage(list, page) {
  const index = list.indexOf(page);
  if (index >= 0) list.splice(index, 1);
}

function updateCoverage(attachment) {
  if (attachment.externalOnly) attachment.coverage = "not-read";
  else if (attachment.readFailed) attachment.coverage = "unavailable";
  else if (attachment.missing || attachment.drift) attachment.coverage = "unavailable";
  else if (!attachment.pages) attachment.coverage = "not-read";
  else if (attachment.coveredPages.length >= attachment.pages && !attachment.ocrPages.length && !attachment.failedPages.length) attachment.coverage = "full-text";
  else if (attachment.coveredPages.length || attachment.ocrPages.length || attachment.failedPages.length) attachment.coverage = attachment.coveredPages.length ? "partial" : "ocr-needed";
  else attachment.coverage = "not-read";
}

async function getPdfModule() {
  if (!pdfModulePromise) {
    pdfModulePromise = import("./pdf.mjs").then((module) => {
      if (typeof module.readPdf !== "function") throw new Error("PDF reader is unavailable");
      return module;
    }).catch((error) => {
      pdfModulePromise = null;
      throw error;
    });
  }
  return pdfModulePromise;
}

async function extractAttachmentPage(ctx, attachment, pageNumber, options = {}) {
  const resultBase = {
    attachmentId: attachment.id,
    pageNumber,
    pages: attachment.pages || null,
    digest: attachment.digest,
    extractor: EXTRACTOR_FINGERPRINT,
  };
  let absolute;
  try {
    absolute = await ctx.file(attachment.relativePath);
  } catch {
    attachment.missing = true;
    attachment.drift = false;
    updateCoverage(attachment);
    return { ...resultBase, status: "unavailable", code: "file-missing", message: text(ctx, "项目内找不到此附件，原件可能已移动或被移除。", "This attachment is no longer available at its project path; it may have been moved or removed.") };
  }
  let digest;
  try {
    digest = await hashFile(absolute);
  } catch {
    return { ...resultBase, status: "unavailable", code: "file-missing", message: text(ctx, "无法读取附件文件。", "The attachment file could not be read.") };
  }
  if (digest !== attachment.digest) {
    attachment.missing = false;
    attachment.drift = true;
    attachment.observedDigest = digest;
    updateCoverage(attachment);
    return {
      ...resultBase,
      status: "unavailable",
      code: "file-changed",
      observedDigest: digest,
      message: text(ctx, "附件内容已变化。旧摘录仍保留在原版本，请确认后重新关联 PDF；不会自动把旧页码绑定到新版。", "The attachment changed. Old excerpts stay with their prior version; explicitly relink the PDF. Old page numbers are never bound to the new file automatically."),
    };
  }
  attachment.missing = false;
  attachment.drift = false;
  attachment.observedDigest = "";
  if (!options.force) {
    const cached = await ctx.read(pageCacheKey(attachment.id, attachment.digest, pageNumber), null);
    if (isRecord(cached) && cached.digest === attachment.digest && cached.pageNumber === pageNumber && (cached.status === "ok" || cached.status === "ocr-needed") && Number.isInteger(cached.pages)) {
      attachment.pages = cached.pages;
      if (cached.status === "ok") {
        addPage(attachment.coveredPages, pageNumber);
        removePage(attachment.ocrPages, pageNumber);
        removePage(attachment.failedPages, pageNumber);
      } else {
        addPage(attachment.ocrPages, pageNumber);
        removePage(attachment.coveredPages, pageNumber);
        removePage(attachment.failedPages, pageNumber);
      }
      attachment.readFailed = false;
      attachment.readErrorCode = "";
      updateCoverage(attachment);
      return { ...cached, attachmentId: attachment.id };
    }
  }
  let reader;
  try {
    reader = await getPdfModule();
  } catch {
    return {
      ...resultBase,
      status: "unavailable",
      code: "extractor-unavailable",
      readFailed: false,
      message: text(ctx, "PDF 文本抽取器暂不可用；未把此页缓存为无证据。", "The PDF text extractor is unavailable; this page was not cached as empty evidence."),
    };
  }
  let output;
  try {
    output = await reader.readPdf(ctx, attachment.relativePath, pageNumber);
  } catch (error) {
    if (error?.code === "pdf-ocr-required" && Number.isInteger(error.pages) && error.pages > 0) {
      output = { pages: error.pages, text: "", pdfOcrRequired: true, imageCount: Number(error.images) || 0 };
    } else if (error?.code === "pdf-page-out-of-range") {
      const knownPages = Number.isInteger(error.pages) && error.pages > 0 ? error.pages : attachment.pages;
      if (Number.isInteger(knownPages) && knownPages > 0) attachment.pages = knownPages;
      updateCoverage(attachment);
      return {
        ...resultBase,
        status: "unavailable",
        code: "out-of-range",
        pages: knownPages || null,
        readFailed: attachment.readFailed === true,
        message: text(ctx, `页码 ${pageNumber} 超出 PDF 的总页数${knownPages ? `（共 ${knownPages} 页）` : ""}；文档未被标为损坏。`, `Page ${pageNumber} is beyond this PDF’s total pages${knownPages ? ` (${knownPages} pages)` : ""}; the document is not marked damaged.`),
      };
    } else {
      attachment.readFailed = true;
      attachment.readErrorCode = typeof error?.code === "string" && error.code ? cleanSingle(error.code, 80) : "read_failed";
      addPage(attachment.failedPages, pageNumber);
      removePage(attachment.coveredPages, pageNumber);
      removePage(attachment.ocrPages, pageNumber);
      updateCoverage(attachment);
      return {
        ...resultBase,
        status: "unavailable",
        code: "read_failed",
        readFailed: true,
        pages: attachment.pages,
        message: text(ctx, "PDF 读取失败，未缓存为“无证据”。可重试、重新关联或检查附件。", "The PDF could not be read and was not cached as “no evidence”. Retry, relink, or inspect the attachment."),
      };
    }
  }
  if (!isRecord(output) || !Number.isInteger(output.pages) || output.pages < 1 || typeof output.text !== "string") {
    attachment.readFailed = true;
    attachment.readErrorCode = "invalid_extractor_output";
    addPage(attachment.failedPages, pageNumber);
    updateCoverage(attachment);
    return {
      ...resultBase,
      status: "unavailable",
      code: "read_failed",
      readFailed: true,
      message: text(ctx, "PDF 抽取器返回了无效结果，未缓存此页。", "The PDF extractor returned an invalid result; the page was not cached."),
    };
  }
  if (pageNumber > output.pages) throw new Error(text(ctx, `页码 ${pageNumber} 超出 PDF 的 ${output.pages} 页。`, `Page ${pageNumber} is beyond this PDF’s ${output.pages} pages.`));
  const verifiedDigest = await hashFile(absolute);
  if (verifiedDigest !== digest) {
    attachment.drift = true;
    attachment.observedDigest = verifiedDigest;
    updateCoverage(attachment);
    return {
      ...resultBase,
      status: "unavailable",
      code: "file-changed",
      observedDigest: verifiedDigest,
      message: text(ctx, "读取期间 PDF 内容发生变化，未缓存结果。请确认后重新关联。", "The PDF changed while it was being read, so the result was not cached. Relink after reviewing the file."),
    };
  }
  attachment.pages = output.pages;
  attachment.readFailed = false;
  attachment.readErrorCode = "";
  const status = output.text.trim() ? "ok" : "ocr-needed";
  if (status === "ok") {
    addPage(attachment.coveredPages, pageNumber);
    removePage(attachment.ocrPages, pageNumber);
    removePage(attachment.failedPages, pageNumber);
  } else {
    addPage(attachment.ocrPages, pageNumber);
    removePage(attachment.coveredPages, pageNumber);
    removePage(attachment.failedPages, pageNumber);
  }
  attachment.updatedAt = nowIso();
  updateCoverage(attachment);
  const result = {
    ...resultBase,
    status,
    pages: output.pages,
    text: output.text,
    coverage: attachment.coverage,
    layer: status === "ok" ? "embedded-text" : "none",
    imageCount: output.pdfOcrRequired ? output.imageCount : 0,
    extractedAt: nowIso(),
  };
  if (!output.pdfOcrRequired) {
    await ctx.write(pageCacheKey(attachment.id, attachment.digest, pageNumber), {
      status,
      pages: output.pages,
      pageNumber,
      text: output.text,
      imageCount: 0,
      digest: attachment.digest,
      extractionFingerprint: EXTRACTOR_FINGERPRINT,
      extractedAt: result.extractedAt,
    });
  }
  return result;
}

function assertRevisionLocalized(ctx, payload, state) {
  if (payload && Number.isInteger(payload.revision) && payload.revision !== state.revision) {
    throw new Error(text(ctx, "文献库已由另一操作更新，请刷新后再试。", "The library changed in another operation. Refresh and try again."));
  }
}

async function serial(key, task) {
  const previous = queues.get(key) || Promise.resolve();
  const hold = previous.catch(() => undefined).then(async () => task());
  queues.set(key, hold);
  try {
    return await hold;
  } finally {
    if (queues.get(key) === hold) queues.delete(key);
  }
}

function queueKey(ctx) {
  return `${ctx?.profile || ""}|${ctx?.id || ""}|${ctx?.root || ""}`;
}

async function readState(ctx) {
  await ctx.assertCurrent();
  return normalizeState(await ctx.read(STATE_KEY, null));
}

async function mutate(ctx, payload, change) {
  return serial(queueKey(ctx), async () => {
    await ctx.assertCurrent();
    const state = normalizeState(await ctx.read(STATE_KEY, null));
    assertRevisionLocalized(ctx, payload, state);
    const result = await change(state);
    state.revision += 1;
    state.updatedAt = nowIso();
    await ctx.assertCurrent();
    await ctx.write(STATE_KEY, state);
    return result;
  });
}

async function pickProjectFile(ctx, title, extensions) {
  const picked = await ctx.pick(title, extensions);
  return picked ? normalizeRelative(picked) : null;
}

async function importCsl(ctx, payload, state) {
  let rawText;
  let label;
  if (typeof payload.text === "string") {
    rawText = payload.text;
    label = text(ctx, "粘贴的 CSL JSON", "Pasted CSL JSON");
  } else {
    let relative = payload.path ? normalizeRelative(payload.path) : null;
    if (!relative) {
      relative = await pickProjectFile(ctx, text(ctx, "选择项目内的 CSL JSON 题录", "Choose a CSL JSON file in the project"), ["json"]);
      if (!relative) return { cancelled: true };
    }
    const absolute = await ctx.file(relative);
    const info = await stat(absolute);
    if (!info.isFile()) throw new Error(text(ctx, "所选路径不是普通文件。", "The selected path is not a regular file."));
    if (info.size > MAX_IMPORT_BYTES) throw new Error(text(ctx, "CSL JSON 文件超过 8 MB，未导入。", "The CSL JSON file is larger than 8 MB and was not imported."));
    rawText = await readFile(absolute, "utf8");
    label = relative.split("/").at(-1) || relative;
  }
  if (Buffer.byteLength(rawText, "utf8") > MAX_IMPORT_BYTES) throw new Error(text(ctx, "CSL JSON 内容超过 8 MB，未导入。", "The CSL JSON content is larger than 8 MB and was not imported."));
  const cleaned = rawText.replace(/^\uFEFF/, "").trim();
  if (!cleaned) throw new Error(text(ctx, "CSL JSON 内容为空。", "The CSL JSON content is empty."));
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error(text(ctx, "无法解析 CSL JSON，请检查文件格式。", "The CSL JSON could not be parsed. Check the file format."));
  }
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : Array.isArray(parsed?.references) ? parsed.references : null;
  if (!list) throw new Error(text(ctx, "CSL JSON 应为条目数组（也支持 { items: [...] }）。", "CSL JSON must be an array of items (or { items: [...] })."));
  if (list.length > MAX_IMPORT_ITEMS) throw new Error(text(ctx, `CSL JSON 含 ${list.length} 条，超过单次 ${MAX_IMPORT_ITEMS} 条上限。`, `The CSL JSON contains ${list.length} items, above the ${MAX_IMPORT_ITEMS}-item import limit.`));
  const originDigest = hash(rawText);
  const entries = [];
  list.forEach((item, index) => {
    if (!isRecord(item)) {
      entries.push({ raw: null, sourceId: "" });
      return;
    }
    const raw = cslToRaw(item);
    const sourceId = cleanSingle(item.id ?? item.citationKey ?? item["citation-key"], 300) || "";
    entries.push({ raw, sourceId: sourceId || `item:${shortHash(`${item.type}:${item.title}:${item.DOI}:${index}`)}` });
  });
  const report = addImportedRecords(state, entries, "csl-json", originDigest, label);
  state.imports.unshift({ kind: "csl-json", label, at: nowIso(), total: report.total, added: report.added, skipped: report.skipped, invalid: report.invalid });
  state.imports = state.imports.slice(0, 30);
  return { ok: true, ...report, message: text(ctx, `已只读导入 ${report.added} 条题录（跳过 ${report.skipped}，无效 ${report.invalid}）。附件需随后显式关联；未修改原文件。`, `Imported ${report.added} metadata records read-only (${report.skipped} skipped, ${report.invalid} invalid). Attachments need explicit linking; the source file was not changed.`) };
}

async function localZoteroFetch(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ZOTERO_TIMEOUT_MS);
  try {
    return await fetch(url, {
      method: "GET",
      redirect: "error",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function collectZotero() {
  const items = [];
  let total = 0;
  let truncated = false;
  for (let start = 0; start < MAX_IMPORT_ITEMS; start += ZOTERO_PAGE_SIZE) {
    const url = `${ZOTERO_BASE}/items?format=json&sort=dateModified&direction=desc&limit=${ZOTERO_PAGE_SIZE}&start=${start}`;
    let response;
    try {
      response = await localZoteroFetch(url);
    } catch (error) {
      const timedOut = error?.name === "AbortError" || error?.name === "TimeoutError";
      const wrapped = new Error(timedOut ? "zotero-timeout" : "zotero-unavailable");
      wrapped.code = timedOut ? "zotero-timeout" : "zotero-unavailable";
      throw wrapped;
    }
    if (!response.ok) {
      const wrapped = new Error(response.status === 403 ? "zotero-denied" : `zotero-http-${response.status}`);
      wrapped.code = response.status === 403 ? "zotero-denied" : "zotero-unavailable";
      throw wrapped;
    }
    const headerTotal = Number(response.headers?.get?.("total-results"));
    if (Number.isSafeInteger(headerTotal) && headerTotal > 0) total = headerTotal;
    let page;
    try {
      page = await response.json();
    } catch {
      const wrapped = new Error("zotero-invalid");
      wrapped.code = "zotero-invalid";
      throw wrapped;
    }
    if (!Array.isArray(page)) {
      const wrapped = new Error("zotero-invalid");
      wrapped.code = "zotero-invalid";
      throw wrapped;
    }
    for (const item of page) {
      if (isRecord(item) && isRecord(item.data)) items.push(item);
    }
    if (page.length < ZOTERO_PAGE_SIZE) break;
    if (items.length >= MAX_IMPORT_ITEMS) {
      truncated = true;
      break;
    }
  }
  if (total > MAX_IMPORT_ITEMS) truncated = true;
  return { items, total, truncated };
}

async function importZotero(ctx, state, payload) {
  let collected;
  try {
    collected = await collectZotero();
  } catch (error) {
    const code = error?.code || "zotero-unavailable";
    const messages = {
      "zotero-unavailable": text(ctx, "未能连接本机 Zotero 只读接口（127.0.0.1:23119）。请确认已安装并手动开启 Zotero 本地 API；未访问云端，也未修改 Zotero。", "Could not reach Zotero’s local read-only API at 127.0.0.1:23119. Confirm Zotero is installed and its local API is enabled manually; no cloud request was made and Zotero was not modified."),
      "zotero-timeout": text(ctx, "本机 Zotero 只读接口响应超时。未访问云端，也未修改 Zotero。", "Zotero’s local read-only API timed out. No cloud request was made and Zotero was not modified."),
      "zotero-denied": text(ctx, "本机 Zotero 拒绝了只读访问。请检查其本地 API 设置；本工作台不会写入原库。", "Zotero denied read-only access. Check its local API setting; this workspace never writes to the original library."),
      "zotero-invalid": text(ctx, "本机 Zotero 返回了无法识别的条目列表。未导入任何条目。", "Zotero returned an unrecognized item list. Nothing was imported."),
    };
    return { ok: false, code, message: messages[code] || text(ctx, "本机 Zotero 只读导入未能完成。", "The local Zotero read-only import did not complete."), added: 0, skipped: 0, invalid: 0, metadataOnly: 0, attachmentReferences: 0, addedIds: [] };
  }
  const attachmentsByParent = new Map();
  for (const item of collected.items) {
    const data = item.data;
    if (data.itemType === "attachment" && data.parentItem && (data.contentType === "application/pdf" || /\.pdf$/i.test(String(data.filename || data.path || data.title || "")))) {
      if (!attachmentsByParent.has(data.parentItem)) attachmentsByParent.set(data.parentItem, []);
      attachmentsByParent.get(data.parentItem).push(item);
    }
  }
  const entries = [];
  for (const item of collected.items) {
    const data = item.data;
    if (["attachment", "note", "annotation"].includes(data.itemType)) continue;
    const key = cleanSingle(item.key || data.key, 100);
    if (!key) continue;
    const raw = zoteroToRaw(item, attachmentsByParent.get(key) || []);
    entries.push({ raw, sourceId: key, version: `${data.version ?? item.version ?? ""}:${hash(JSON.stringify(data)).slice(0, 12)}` });
  }
  const report = addImportedRecords(state, entries, "zotero-local", "", "Zotero local API");
  report.truncated = collected.truncated;
  state.imports.unshift({ kind: "zotero-local", label: "127.0.0.1:23119 (read-only)", at: nowIso(), total: report.total, added: report.added, skipped: report.skipped, invalid: report.invalid });
  state.imports = state.imports.slice(0, 30);
  if (report.total === 0) {
    return { ...report, ok: true, message: text(ctx, "已连接本机 Zotero 只读接口，但库中没有可导入的题录。未写原库。", "Connected to the local Zotero read-only API, but there are no importable items. Zotero was not modified.") };
  }
  return {
    ok: true,
    ...report,
    message: text(ctx, `已从本机 Zotero 只读导入 ${report.added} 条题录（跳过 ${report.skipped}）。发现 ${report.attachmentReferences} 个 PDF 附件引用，但未读取或移动原附件；可在本工作台按项目 PDF 显式关联。${report.truncated ? "条目过多，已截断。" : ""}`, `Imported ${report.added} metadata records read-only from local Zotero (${report.skipped} skipped). Found ${report.attachmentReferences} PDF attachment references but did not read or move the originals; explicitly link project PDFs to read full text.${report.truncated ? " The list was truncated." : ""}`),
  };
}

async function addManual(ctx, payload, state) {
  const title = cleanSingle(payload.title, 2000);
  if (!title) throw new Error(text(ctx, "题名不能为空。", "Title is required."));
  const raw = {
    type: cleanSingle(payload.type, 64) || "article-journal",
    title,
    authors: payload.authors,
    year: cleanYear(payload.year),
    containerTitle: payload.containerTitle,
    publisher: payload.publisher,
    volume: payload.volume,
    issue: payload.issue,
    pages: payload.pages,
    DOI: payload.DOI,
    ISBN: payload.ISBN,
    URL: payload.URL,
    abstract: payload.abstract,
    note: payload.note,
    language: payload.language,
    tags: payload.tags,
  };
  const used = new Set(state.records.map((record) => record.id));
  const id = newId("rec", `manual:${title}:${raw.year}:${nowIso()}:${Math.random()}`, used);
  const record = recordFromRaw(raw, { kind: "manual", sourceId: "", importDigest: "", importedAt: nowIso(), label: "" }, id);
  state.records.push(record);
  return { ok: true, id, record, message: text(ctx, "已添加手工题录；它目前只有题录/摘要，可随后关联项目 PDF。", "Manual metadata added; it has no full text until you explicitly link a project PDF.") };
}

async function attachFile(ctx, payload, state) {
  const record = findRecord(state, String(payload.recordId || ""));
  if (!record) throw new Error(text(ctx, "找不到所选文献。", "The selected record no longer exists."));
  if (record.mergedInto) throw new Error(text(ctx, "该记录已并入另一条主记录，请在主记录上关联附件。", "This record was merged into a primary record; link attachments on the primary record."));
  let relative = payload.path ? normalizeRelative(payload.path) : null;
  if (!relative) {
    relative = await pickProjectFile(ctx, text(ctx, "选择项目内的 PDF 附件（只读）", "Choose a PDF attachment in the project (read-only)"), ["pdf"]);
    if (!relative) return { cancelled: true };
  }
  if (!/\.pdf$/i.test(relative)) throw new Error(text(ctx, "请选择项目内的 PDF 文件（.pdf）。", "Choose a PDF file (.pdf) in the project."));
  const absolute = await ctx.file(relative);
  const info = await stat(absolute);
  if (!info.isFile()) throw new Error(text(ctx, "所选附件不是普通文件。", "The selected attachment is not a regular file."));
  const digest = await hashFile(absolute);
  const header = await readHeader(absolute);
  const isPdf = header.includes("%PDF-");
  let existing = null;
  if (payload.attachmentId) {
    existing = record.attachments.find((attachment) => attachment.id === String(payload.attachmentId));
    if (!existing) throw new Error(text(ctx, "找不到要重连的附件。", "The attachment to relink no longer exists."));
  }
  const used = new Set(record.attachments.map((attachment) => attachment.id));
  const now = nowIso();
  const id = existing?.id || newId("att", `${record.id}:${relative}:${digest}`, used);
  const versions = existing ? [...(existing.versions || [])] : [];
  if (existing && existing.digest && existing.digest !== digest) {
    versions.push({
      version: existing.version,
      relativePath: existing.relativePath,
      name: existing.name,
      digest: existing.digest,
      size: existing.size,
      pages: existing.pages,
      coveredPages: [...existing.coveredPages],
      ocrPages: [...existing.ocrPages],
      failedPages: [...existing.failedPages],
      readFailed: existing.readFailed,
      archivedAt: now,
    });
  }
  const sameDigest = existing && !existing.externalOnly && existing.digest === digest;
  const attachment = {
    id,
    relativePath: relative,
    name: relative.split("/").at(-1) || "document.pdf",
    digest,
    size: info.size,
    version: existing ? (sameDigest ? existing.version : existing.externalOnly ? 1 : existing.version + 1) : 1,
    kind: "file",
    externalOnly: false,
    zoteroKey: existing?.zoteroKey || "",
    addedAt: existing?.addedAt || now,
    updatedAt: now,
    pages: sameDigest ? existing.pages : null,
    coveredPages: sameDigest ? [...existing.coveredPages] : [],
    ocrPages: sameDigest ? [...existing.ocrPages] : [],
    failedPages: sameDigest ? [...existing.failedPages] : [],
    readFailed: !isPdf || (sameDigest ? existing.readFailed === true : false),
    readErrorCode: !isPdf ? "not-pdf" : (sameDigest ? existing.readErrorCode || "" : ""),
    missing: false,
    drift: false,
    observedDigest: "",
    coverage: isPdf ? (sameDigest ? existing.coverage : "not-read") : "unavailable",
    versions,
  };
  updateCoverage(attachment);
  const index = existing ? record.attachments.findIndex((item) => item.id === existing.id) : -1;
  if (index >= 0) record.attachments[index] = attachment;
  else record.attachments.push(attachment);
  record.updatedAt = now;
  return {
    ok: true,
    attachmentId: id,
    version: attachment.version,
    digest,
    readFailed: attachment.readFailed,
    readErrorCode: attachment.readErrorCode,
    relinked: Boolean(existing),
    message: attachment.readFailed
      ? text(ctx, "已保留附件记录，但文件不是可读取的 PDF 或已损坏；尚未提取任何文本，可稍后重新关联。", "The attachment is recorded, but this is not a readable PDF or is damaged; nothing was extracted. You can relink later.")
      : sameDigest
        ? text(ctx, "附件内容未变，原有页级锚点仍有效。", "The file content is unchanged, so existing page anchors remain valid.")
        : existing
          ? text(ctx, "已重新关联 PDF。旧附件版本的摘录与页码原样保留，不会自动绑定新版；新读取的页面绑定当前摘要。", "PDF relinked. Excerpts and page numbers from the old attachment version are preserved and not rebound automatically; newly read pages bind to the current digest.")
          : text(ctx, "PDF 已只读关联并取摘要。尚未提取全文；请在中间读取当前页或全文。原文件未被修改。", "PDF linked read-only with a content digest. Full text is not extracted yet; read a page or all pages in the center. The original file was untouched."),
  };
}

async function readPageAction(ctx, payload, state) {
  const { record, attachment } = findAttachment(state, String(payload.recordId || ""), String(payload.attachmentId || ""));
  if (!record || !attachment) throw new Error(text(ctx, "找不到所选附件。", "The selected attachment no longer exists."));
  if (attachment.externalOnly) throw new Error(text(ctx, "这是 Zotero 附件引用，未读取原库文件。请先在工作台内显式关联项目 PDF。", "This is a Zotero attachment reference; the original file was not read. Explicitly link a project PDF first."));
  if (attachment.readFailed && attachment.readErrorCode === "not-pdf") {
    return { attachmentId: attachment.id, status: "unavailable", code: "read_failed", readFailed: true, message: text(ctx, "该文件不是可读取的 PDF 或已损坏，未提取文本。可重新关联有效 PDF。", "This file is not a readable PDF or is damaged, so no text was extracted. Relink a valid PDF.") };
  }
  const pageNumber = Number(payload.pageNumber);
  if (!Number.isSafeInteger(pageNumber) || pageNumber < 1) throw new Error(text(ctx, "请输入大于 0 的整数页码。", "Enter a whole page number greater than 0."));
  if (pageNumber > 100000) throw new Error(text(ctx, "页码超出可读取范围。", "The page number is outside the readable range."));
  if (attachment.pages && pageNumber > attachment.pages) {
    return {
      attachmentId: attachment.id,
      pageNumber,
      status: "unavailable",
      code: "out-of-range",
      pages: attachment.pages,
      digest: attachment.digest,
      readFailed: false,
      extractor: EXTRACTOR_FINGERPRINT,
      message: text(ctx, `页码 ${pageNumber} 超出 PDF 的总页数（共 ${attachment.pages} 页）；文档未被标为损坏。`, `Page ${pageNumber} is beyond this PDF’s total pages (${attachment.pages} pages); the document is not marked damaged.`),
    };
  }
  return extractAttachmentPage(ctx, attachment, pageNumber, { force: payload.refresh === true });
}

async function readFullTextAction(ctx, payload, state) {
  const { record, attachment } = findAttachment(state, String(payload.recordId || ""), String(payload.attachmentId || ""));
  if (!record || !attachment) throw new Error(text(ctx, "找不到所选附件。", "The selected attachment no longer exists."));
  if (attachment.externalOnly) throw new Error(text(ctx, "Zotero 附件引用未读取原库文件。请先关联项目 PDF。", "Zotero attachment references do not read the original library. Link a project PDF first."));
  if (attachment.readFailed && attachment.readErrorCode === "not-pdf") {
    return { status: "unavailable", code: "read_failed", readFailed: true, attachmentId: attachment.id, pages: null, extracted: 0, failedPages: [], ocrPages: [], coverage: "unavailable", message: text(ctx, "该文件不是可读取的 PDF 或已损坏，未提取文本。可重新关联有效 PDF。", "This file is not a readable PDF or is damaged, so no text was extracted. Relink a valid PDF.") };
  }
  let first = await extractAttachmentPage(ctx, attachment, 1, { force: payload.refresh === true });
  if (first.status === "unavailable") {
    return { ...first, extracted: 0, failedPages: [...attachment.failedPages], ocrPages: [...attachment.ocrPages], coverage: attachment.coverage };
  }
  const total = first.pages;
  const limit = Math.min(total, MAX_FULLTEXT_PAGES);
  let readFailed = false;
  let interrupted = "";
  for (let pageNumber = 2; pageNumber <= limit; pageNumber += 1) {
    await ctx.assertCurrent();
    const result = await extractAttachmentPage(ctx, attachment, pageNumber, { force: payload.refresh === true });
    if (result.status === "unavailable") {
      if (result.code === "read_failed") readFailed = true;
      if (["file-changed", "file-missing", "extractor-unavailable"].includes(result.code)) {
        interrupted = result.code;
        break;
      }
      if (readFailed) break;
    }
  }
  attachment.updatedAt = nowIso();
  updateCoverage(attachment);
  if (interrupted) {
    return {
      status: "unavailable",
      code: interrupted,
      attachmentId: attachment.id,
      pages: total,
      extracted: attachment.coveredPages.length,
      ocrPages: [...attachment.ocrPages],
      failedPages: [...attachment.failedPages],
      coverage: attachment.coverage,
      readFailed: attachment.readFailed,
      message: interrupted === "extractor-unavailable"
        ? text(ctx, "全文读取中断：PDF 文本抽取器不可用；未缓存失败页。", "Full-text reading stopped: the PDF text extractor is unavailable; failed pages were not cached.")
        : text(ctx, "全文读取中断：附件在读取期间变化或缺失；已读页保留，未把失败页当作无证据。", "Full-text reading stopped: the attachment changed or went missing; successfully read pages are kept and failed pages are not treated as empty evidence."),
    };
  }
  return {
    status: attachment.readFailed ? "unavailable" : attachment.coverage === "partial" ? "partial" : attachment.coverage === "ocr-needed" ? "ocr-needed" : "ok",
    attachmentId: attachment.id,
    pages: total,
    extracted: attachment.coveredPages.length,
    ocrPages: [...attachment.ocrPages],
    failedPages: [...attachment.failedPages],
    coverage: attachment.coverage,
    readFailed: attachment.readFailed,
    truncated: total > limit,
    message: attachment.readFailed
      ? text(ctx, "全文读取中断：部分页读取失败，失败页未缓存为无证据。", "Full-text reading stopped: some pages failed and were not cached as empty evidence.")
      : attachment.ocrPages.length
        ? text(ctx, "已检查文本层；部分页面没有可提取文本，单独标为 OCR 缺口，未与嵌入文本混同。", "Text layer checked; pages without extractable text are marked as OCR gaps and kept separate from embedded text.")
        : total > limit
          ? text(ctx, `已读取前 ${limit} 页；剩余页面未处理。`, `Read the first ${limit} pages; remaining pages were not processed.`)
          : text(ctx, "已读取全部页面的嵌入文本。", "Embedded text was read for every page."),
  };
}

async function addAnnotationAction(ctx, payload, state) {
  const record = findRecord(state, String(payload.recordId || ""));
  if (!record) throw new Error(text(ctx, "找不到所选文献。", "The selected record no longer exists."));
  if (record.mergedInto) throw new Error(text(ctx, "该记录已并入其他主记录，请在主记录中添加批注。", "This record was merged into another record; add notes on the primary record."));
  const kind = cleanKind(payload.kind);
  const quote = cleanText(payload.quote, 20000);
  const note = cleanText(payload.note, 20000);
  if (!quote && !note) throw new Error(text(ctx, "请填写摘录或批注内容。", "Enter an excerpt or note."));
  if (kind === "excerpt" && !quote) throw new Error(text(ctx, "页级摘录需要原文内容。", "A page-level excerpt needs quoted text."));
  let attachment = null;
  let pageNumber = null;
  if (payload.attachmentId) {
    attachment = record.attachments.find((item) => item.id === String(payload.attachmentId));
    if (!attachment) throw new Error(text(ctx, "所选附件已不存在。", "The selected attachment no longer exists."));
    if (attachment.externalOnly) throw new Error(text(ctx, "原文页级锚点需要已关联的项目 PDF，不能绑定 Zotero 引用。", "Page anchors require a linked project PDF, not a Zotero reference."));
    if (payload.digest && attachment.digest !== String(payload.digest)) {
      throw new Error(text(ctx, "附件版本已变化，旧页面摘录未保存到新版；请重新读取页面后再添加。", "The attachment version changed. The excerpt was not bound to the new file; read the page again before adding it."));
    }
    if (attachment.digest === "") throw new Error(text(ctx, "附件缺少内容摘要，无法建立页级锚点。", "The attachment has no content digest, so a page anchor cannot be created."));
    pageNumber = Number(payload.pageNumber);
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1) throw new Error(text(ctx, "页级批注需要大于 0 的整数页码。", "A page-anchored annotation needs a whole page number greater than 0."));
    if (attachment.pages && pageNumber > attachment.pages) throw new Error(text(ctx, `页码 ${pageNumber} 超出该附件的 ${attachment.pages} 页。`, `Page ${pageNumber} is beyond the attachment’s ${attachment.pages} pages.`));
  } else if (kind !== "note") {
    throw new Error(text(ctx, "摘录、异文与人工转录需要先选择附件页码并读取当前页。", "Excerpts, variants, and manual transcriptions require a linked PDF page."));
  }
  const validSelection = Number.isSafeInteger(payload.charStart) && payload.charStart >= 0
    && Number.isSafeInteger(payload.charEnd) && payload.charEnd >= payload.charStart;
  const charStart = validSelection ? payload.charStart : null;
  const charEnd = validSelection ? payload.charEnd : null;
  const used = new Set(state.annotations.map((annotation) => annotation.id));
  const annotation = {
    id: newId("ann", `${record.id}:${attachment?.id || "note"}:${pageNumber || 0}:${quote}:${note}:${nowIso()}`, used),
    recordId: record.id,
    attachmentId: attachment?.id || "",
    attachmentDigest: attachment?.digest || "",
    attachmentVersion: attachment?.version || 0,
    pageNumber,
    charStart: charStart !== null && charEnd !== null ? charStart : null,
    charEnd: charStart !== null && charEnd !== null ? charEnd : null,
    kind,
    quote,
    note,
    sectionTitle: cleanSingle(payload.sectionTitle, 240),
    extractorFingerprint: attachment ? EXTRACTOR_FINGERPRINT : "",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    revisions: [],
  };
  state.annotations.push(annotation);
  return { ok: true, id: annotation.id, annotation, message: text(ctx, attachment ? `已保存第 ${pageNumber} 页锚点；它将绑定此附件的当前内容摘要。` : "已保存文献批注（未附页级锚点）。", attachment ? `Saved a page ${pageNumber} anchor bound to this attachment’s current content digest.` : "Saved a bibliographic note without a page anchor.") };
}

function canonicalRecordId(state, recordId) {
  return canonicalMap(state.records).get(recordId) || recordId;
}

async function addRelationAction(ctx, payload, state) {
  const fromId = String(payload.fromRecordId || "");
  const toId = String(payload.toRecordId || "");
  const from = findRecord(state, fromId);
  const to = findRecord(state, toId);
  if (!from || !to || from.mergedInto || to.mergedInto) throw new Error(text(ctx, "关系两端必须是当前馆藏中的有效文献。", "Both ends of a relation must be active records in the library."));
  if (fromId === toId) throw new Error(text(ctx, "不能把文献关联到自身。", "A record cannot be related to itself."));
  const kind = RELATION_KINDS.has(payload.kind) ? payload.kind : "";
  if (!kind) throw new Error(text(ctx, "请选择有效的关系类型。", "Choose a valid relation type."));
  let annotation = null;
  if (payload.annotationId) {
    annotation = state.annotations.find((item) => item.id === String(payload.annotationId));
    if (!annotation || canonicalRecordId(state, annotation.recordId) !== fromId) throw new Error(text(ctx, "所选来源批注不属于此文献。", "The selected source annotation does not belong to this record."));
    const found = findAttachment(state, annotation.recordId, annotation.attachmentId);
    if (!found.attachment || found.attachment.digest !== annotation.attachmentDigest) {
      throw new Error(text(ctx, "所选来源页锚已过期或不存在，请保留旧摘录并重新读取页面后再建立关系。", "The selected source page anchor is stale or missing. Preserve the old excerpt and read the page again before linking it."));
    }
  }
  const note = cleanText(payload.note, 4000);
  if (!annotation && !note) throw new Error(text(ctx, "请填写关系说明，或选择一条有效的来源页级批注。", "Enter a note for the relation or choose an active page-level source annotation."));
  const duplicate = state.relations.some((item) => item.fromRecordId === fromId && item.toRecordId === toId && item.kind === kind && (item.annotationId || "") === (annotation?.id || "") && (item.note || "") === note);
  if (duplicate) throw new Error(text(ctx, "相同的关系已经存在。", "This relation already exists."));
  const used = new Set(state.relations.map((relation) => relation.id));
  const relation = {
    id: newId("rel", `${fromId}:${toId}:${kind}:${annotation?.id || ""}:${note}:${nowIso()}`, used),
    fromRecordId: fromId,
    toRecordId: toId,
    kind,
    note,
    annotationId: annotation?.id || "",
    createdAt: nowIso(),
  };
  state.relations.push(relation);
  return { ok: true, id: relation.id, relation, message: text(ctx, annotation ? "已保存关系，并保留可返回的来源页级锚点。" : "已保存关系及来源条目。", annotation ? "Relation saved with a page-level source anchor you can return to." : "Relation saved with its source record.") };
}

async function mergeRecordsAction(ctx, payload, state) {
  const ids = Array.isArray(payload.ids) ? [...new Set(payload.ids.map(String))] : [];
  if (ids.length < 2) throw new Error(text(ctx, "至少选择两条记录才能合并。", "Choose at least two records to merge."));
  const records = ids.map((id) => findRecord(state, id));
  if (records.some((record) => !record || record.mergedInto)) throw new Error(text(ctx, "只能合并当前馆藏中仍独立的记录。", "Only active, unmerged records can be merged."));
  const primaryId = payload.primaryId ? String(payload.primaryId) : records[0].id;
  const primary = records.find((record) => record.id === primaryId);
  if (!primary) throw new Error(text(ctx, "合并的主记录无效。", "The chosen primary record is invalid."));
  const groups = detectDuplicates(state.records.filter((record) => !record.mergedInto), []);
  const group = groups.find((candidate) => ids.every((id) => candidate.ids.includes(id)) && candidate.ids.some((id) => ids.includes(id)));
  const conflict = new Set(records.map((record) => record.identifiers.doi).filter(Boolean)).size > 1
    || new Set(records.map((record) => record.identifiers.isbn).filter(Boolean)).size > 1
    || new Set(records.map((record) => record.identifiers.pmid).filter(Boolean)).size > 1;
  const requiresConfirmation = !group || group.kind !== "exact";
  if ((conflict || requiresConfirmation) && payload.confirmConflict !== true) {
    throw new Error(text(ctx, "此组存在冲突或仅为相似候选，必须明确确认后才能合并；冲突标识符会保留而不是被丢弃。", "This group is conflicting or only a similar candidate. Explicit confirmation is required to merge; conflicting identifiers are preserved, not discarded."));
  }
  for (const peer of records) {
    if (peer.id === primary.id) continue;
    peer.mergedInto = primary.id;
    peer.mergedAt = nowIso();
    peer.updatedAt = peer.mergedAt;
    primary.aliases = [...new Set([...(primary.aliases || []), peer.id, ...(peer.aliases || [])])];
    for (const source of peer.sources || []) primary.sources.push({ ...source });
    for (const attachment of peer.attachments || []) {
      if (!primary.attachments.some((item) => item.id === attachment.id)) primary.attachments.push(normalizeAttachment({ ...attachment }));
    }
    for (const identifier of [peer.DOI, peer.ISBN, peer.PMID].filter(Boolean)) {
      if (!primary.alternateIdentifiers.some((item) => item.value === identifier)) primary.alternateIdentifiers.push({ type: "conflict-or-alias", value: cleanSingle(identifier, 300), fromRecordId: peer.id });
    }
  }
  primary.updatedAt = nowIso();
  return {
    ok: true,
    primaryId: primary.id,
    mergedIds: ids.filter((id) => id !== primary.id),
    message: conflict ? text(ctx, "已按明确确认合并；不同 DOI/ISBN 保留在替代标识符和原记录中供核查，未改写任何外部库。", "Merged with explicit confirmation; differing DOIs/ISBNs remain in alternate identifiers and the archived records for review. No external library was changed.") : text(ctx, "已合并重复项，来源、附件和原记录均保留。", "Duplicates merged; sources, attachments, and original records are preserved."),
  };
}

function normalizeProtocol(ctx, rawProtocol) {
  if (!isRecord(rawProtocol)) throw new Error(text(ctx, "协议内容格式无效。", "Invalid protocol data."));
  const normalized = {
    question: cleanSingle(rawProtocol.question, 2000),
    query: cleanText(rawProtocol.query, 5000),
    timeRange: cleanSingle(rawProtocol.timeRange, 300),
    inclusion: cleanLines(rawProtocol.inclusion, 60, 500),
    exclusion: cleanLines(rawProtocol.exclusion, 60, 500),
    extractionFields: cleanLines(rawProtocol.extractionFields, 60, 200),
  };
  if (!normalized.question) throw new Error(text(ctx, "冻结前需要填写研究问题。", "A review question is required before freezing."));
  if (!normalized.inclusion.length && !normalized.exclusion.length) throw new Error(text(ctx, "至少填写一条纳入或排除标准。", "Add at least one inclusion or exclusion criterion."));
  return normalized;
}

async function freezeProtocolAction(ctx, payload, state) {
  const normalized = normalizeProtocol(ctx, payload.protocol || payload);
  const latest = state.protocols.at(-1);
  if (latest) {
    const same = ["question", "query", "timeRange"].every((key) => latest[key] === normalized[key])
      && ["inclusion", "exclusion", "extractionFields"].every((key) => JSON.stringify(latest[key]) === JSON.stringify(normalized[key]));
    if (same) throw new Error(text(ctx, "内容与最新冻结版本相同，无需新建版本；请先修改再冻结。", "The content matches the latest frozen version. Edit it before freezing a new version."));
  }
  const version = (latest?.version || 0) + 1;
  const used = new Set(state.protocols.map((protocol) => protocol.id));
  const protocol = {
    id: newId("pro", `protocol:${version}:${JSON.stringify(normalized)}`, used),
    version,
    frozenAt: nowIso(),
    ...normalized,
    domainAtFreeze: state.domain,
  };
  state.protocols.push(protocol);
  state.activeProtocolId = protocol.id;
  return { ok: true, protocol, message: text(ctx, `已冻结筛选协议 v${version}。以后修改会生成新版本，旧版及计数保持不变。`, `Frozen screening protocol v${version}. Future edits create a new version; older versions and their counts remain unchanged.`) };
}

async function screenAction(ctx, payload, state) {
  const protocol = state.protocols.find((item) => item.id === String(payload.protocolId || ""));
  if (!protocol) throw new Error(text(ctx, "找不到所选筛选协议版本。", "The selected protocol version no longer exists."));
  const record = findRecord(state, String(payload.recordId || ""));
  if (!record || record.mergedInto) throw new Error(text(ctx, "只能筛选当前馆藏中的有效文献。", "Screen active records in the current library."));
  const decision = String(payload.decision || "");
  if (!SCREEN_DECISIONS.has(decision)) throw new Error(text(ctx, "无效的筛选决定。", "Invalid screening decision."));
  let reason = cleanText(payload.reason, 1000);
  let reasonCode = cleanSingle(payload.reasonCode, 120);
  if (decision === "exclude" && !reason && !reasonCode) throw new Error(text(ctx, "排除时必须填写理由或选择排除标准。", "An exclusion reason or criterion is required when excluding."));
  if (decision !== "exclude") {
    reason = "";
    reasonCode = "";
  }
  if (decision === "exclude" && !reasonCode && protocol.exclusion.includes(reason)) {
    reasonCode = `criterion-${protocol.exclusion.indexOf(reason) + 1}`;
  }
  let entry = state.screening.find((item) => item.protocolId === protocol.id && item.recordId === record.id);
  const current = entry ? { decision: entry.decision, reason: entry.reason || "", reasonCode: entry.reasonCode || "" } : { decision: "pending", reason: "", reasonCode: "" };
  const changed = current.decision !== decision || current.reason !== reason || current.reasonCode !== reasonCode;
  if (!changed) return { ok: true, unchanged: true, decision: current, message: text(ctx, "筛选决定未变化。", "The screening decision is unchanged.") };
  const historyItem = { ...current, changedAt: nowIso() };
  if (!entry) {
    entry = {
      id: `scr_${shortHash(`${protocol.id}:${record.id}`)}`,
      protocolId: protocol.id,
      protocolVersion: protocol.version,
      recordId: record.id,
      decision: "pending",
      reason: "",
      reasonCode: "",
      aiSuggestion: null,
      updatedAt: "",
      history: [],
    };
    state.screening.push(entry);
  }
  entry.history.push(historyItem);
  entry.decision = decision;
  entry.reason = reason;
  entry.reasonCode = reasonCode;
  entry.updatedAt = nowIso();
  return { ok: true, decision: { decision, reason, reasonCode, updatedAt: entry.updatedAt }, protocolId: protocol.id, message: text(ctx, `已保存 v${protocol.version} 的筛选决定。`, `Saved the decision for protocol v${protocol.version}.`) };
}

async function extractValuesAction(ctx, payload, state) {
  const protocol = state.protocols.find((item) => item.id === String(payload.protocolId || ""));
  if (!protocol) throw new Error(text(ctx, "请先冻结并选择筛选协议版本。", "Freeze and select a protocol version first."));
  const record = findRecord(state, String(payload.recordId || ""));
  if (!record || record.mergedInto) throw new Error(text(ctx, "找不到所选有效文献。", "The selected active record no longer exists."));
  if (!isRecord(payload.values)) throw new Error(text(ctx, "提取字段格式无效。", "Invalid extraction values."));
  const domain = domainOf(state.domain);
  let changed = 0;
  for (const field of domain.fields) {
    if (!Object.prototype.hasOwnProperty.call(payload.values, field.key)) continue;
    const value = cleanText(payload.values[field.key], 5000);
    let entry = state.extractions.find((item) => item.protocolId === protocol.id && item.recordId === record.id && item.domain === domain.id && item.field === field.key);
    if (!entry) {
      entry = {
        id: `ext_${shortHash(`${protocol.id}:${record.id}:${domain.id}:${field.key}`)}`,
        protocolId: protocol.id,
        protocolVersion: protocol.version,
        recordId: record.id,
        domain: domain.id,
        field: field.key,
        labelZh: field.zh,
        labelEn: field.en,
        value: "",
        updatedAt: "",
        history: [],
      };
      state.extractions.push(entry);
    }
    if (entry.value === value) continue;
    if (entry.updatedAt) entry.history.push({ value: entry.value, updatedAt: entry.updatedAt });
    entry.value = value;
    entry.updatedAt = nowIso();
    changed += 1;
  }
  if (!changed) return { ok: true, unchanged: true, message: text(ctx, "提取值未变化。", "Extraction values are unchanged.") };
  return { ok: true, changed, message: text(ctx, "已保存提取字段；旧值保留在历史中，切换领域或协议版本不会覆盖旧记录。", "Extraction fields saved; prior values remain in history and are not overwritten by domain or protocol switches.") };
}

async function handleLocked(ctx, action, payload, state) {
  if (action === "library.get") return buildView(state);
  if (action === "library.importCSL") return mutate(ctx, payload, (draft) => importCsl(ctx, payload, draft));
  if (action === "library.importZotero") return mutate(ctx, payload, (draft) => importZotero(ctx, draft, payload));
  if (action === "library.addManual") return mutate(ctx, payload, (draft) => addManual(ctx, payload, draft));
  if (action === "library.attach" || action === "library.relink") return mutate(ctx, payload, (draft) => attachFile(ctx, payload, draft));
  if (action === "library.readPage") return mutate(ctx, payload, (draft) => readPageAction(ctx, payload, draft));
  if (action === "library.readFullText") return mutate(ctx, payload, (draft) => readFullTextAction(ctx, payload, draft));
  if (action === "library.addAnnotation") return mutate(ctx, payload, (draft) => addAnnotationAction(ctx, payload, draft));
  if (action === "library.addRelation") return mutate(ctx, payload, (draft) => addRelationAction(ctx, payload, draft));
  if (action === "library.merge") return mutate(ctx, payload, (draft) => mergeRecordsAction(ctx, payload, draft));
  if (action === "library.dismissDuplicate") {
    return mutate(ctx, payload, (draft) => {
      const ids = Array.isArray(payload.ids) ? [...new Set(payload.ids.map(String))].sort() : [];
      if (ids.length < 2 || ids.some((id) => !findRecord(draft, id))) throw new Error(text(ctx, "重复候选无效。", "Invalid duplicate candidate."));
      const signature = duplicateSignature(ids);
      if (!draft.dismissedDuplicates.some((item) => duplicateSignature(item.ids || []) === signature)) {
        draft.dismissedDuplicates.push({ ids, signature, at: nowIso() });
      }
      return { ok: true, message: text(ctx, "已标记为不是重复；原记录与来源均未删除。", "Marked as not duplicates; every original record and source is preserved.") };
    });
  }
  if (action === "library.freezeProtocol") return mutate(ctx, payload, (draft) => freezeProtocolAction(ctx, payload, draft));
  if (action === "library.screen") return mutate(ctx, payload, (draft) => screenAction(ctx, payload, draft));
  if (action === "library.extractValues") return mutate(ctx, payload, (draft) => extractValuesAction(ctx, payload, draft));
  if (action === "library.setDomain") {
    return mutate(ctx, payload, (draft) => {
      if (!DOMAIN_IDS.has(payload.domain)) throw new Error(text(ctx, "未知的领域字段包。", "Unknown domain field pack."));
      draft.domain = payload.domain;
      return { ok: true, domain: draft.domain, message: text(ctx, "已切换领域字段包；历史协议、筛选理由、提取值、批注和原文锚点保持不变。", "Domain field pack changed; prior protocols, screening reasons, extracted values, annotations, and source anchors remain unchanged.") };
    });
  }
  if (action === "library.reviseAnnotation") {
    return mutate(ctx, payload, (draft) => {
      const annotation = draft.annotations.find((item) => item.id === String(payload.id || ""));
      if (!annotation) throw new Error(text(ctx, "找不到要修订的批注。", "The annotation to revise no longer exists."));
      const quote = Object.prototype.hasOwnProperty.call(payload, "quote") ? cleanText(payload.quote, 20000) : annotation.quote;
      const note = Object.prototype.hasOwnProperty.call(payload, "note") ? cleanText(payload.note, 20000) : annotation.note;
      if (!quote && !note) throw new Error(text(ctx, "批注不能为空。", "The annotation cannot be empty."));
      if (annotation.kind === "excerpt" && !quote) throw new Error(text(ctx, "页级摘录需要原文内容。", "A page-level excerpt needs quoted text."));
      annotation.revisions = [...(annotation.revisions || []), { quote: annotation.quote, note: annotation.note, archivedAt: nowIso() }];
      annotation.quote = quote;
      annotation.note = note;
      annotation.updatedAt = nowIso();
      return { ok: true, id: annotation.id, message: text(ctx, "批注修订已保存，旧文字保留在历史中；页级锚点仍绑定原附件摘要。", "Annotation revision saved with prior text kept in history; the page anchor still binds the original attachment digest.") };
    });
  }
  throw new Error(text(ctx, "未知的文献操作。", "Unknown library action."));
}

export async function handle(action, payload = {}, ctx = {}) {
  if (typeof action !== "string" || !action.startsWith("library.")) throw new Error(text(ctx, "未知的文献操作。", "Unknown library action."));
  if (!isRecord(payload)) payload = {};
  if (action === "library.get") {
    const state = await readState(ctx);
    return buildView(state);
  }
  return handleLocked(ctx, action, payload, emptyState());
}
