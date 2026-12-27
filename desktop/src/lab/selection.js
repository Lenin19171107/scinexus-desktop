const MAX_SELECTION = 1200;
const BLOCKED_SELECTOR = "table,th,td,[role='table'],[role='grid'],[role='treegrid'],input,textarea,select,option,[contenteditable]:not([contenteditable='false']),[role='textbox']";
const SCAN_SELECTOR = "table,[role='table'],[role='grid'],[role='treegrid'],input,textarea,select,option,[contenteditable]:not([contenteditable='false']),[role='textbox']";

const SECRET_PATTERNS = [
  /\b(?:sk|rk|pk)[-_](?:proj-|live_|test_|ant-|or-v1-)?[A-Za-z0-9_-]{8,}\b/i,
  /-----BEGIN(?: [A-Z0-9]+)* PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/i,
  /\b(?:gh[pousr]|glpat)[-_][A-Za-z0-9_-]{12,}\b/i,
  /\bgithub_pat_[A-Za-z0-9_]{16,}\b/,
  /\b(?:AKIA|ASIA|AGPA|AIDA|AIPA|ANPA|ANVA|AROA)[A-Z0-9]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{8,}\b/i,
  /\bAIza[0-9A-Za-z_-]{20,}\b/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  /\bnpm_[A-Za-z0-9]{20,}\b/,
  /\b(?:api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|client[-_ ]?secret|password|passwd|secret(?:[-_ ]?key)?|authorization)\b\s*[:=]\s*["']?[!-~]{8,}/i,
  /(?:密钥|口令|密码|访问令牌|令牌)\s*[:：=]\s*["']?[!-~]{8,}/,
  /[?&](?:api[_-]?key|access[_-]?token|token|secret|password|sig|signature)=[^&#\s]{8,}/i,
  /(?:^|\n)\s*(?:cookie|set-cookie)\s*:\s*[!-~]{8,}/i,
  /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i,
];

const PATH_PATTERNS = [
  /(?:^|[^A-Za-z0-9])[A-Za-z]:[\\/]/,
  /(?:^|[\s"'`])\\\\[^\\\s]+\\[^\\\s]+/,
  /(?:^|[\s"'`(\[，。；：、])\/\/[^/\s]+\/[^/\s]+/,
  /\bfile:\/\//i,
  /(?:^|[\s"'`(\[，。；：、])~[\\/]/,
  /(?:^|[\s"'`(\[，。；：、])\/(?:Users|home|root|tmp|var|etc|opt|usr|mnt|Volumes|private|srv|bin|sbin|Library|System|Applications|dev|proc|run|boot|media|workspace|workspaces|data)(?:\/|$)/,
  /(?:^|[\s"'`(\[，。；：、])\/[^\s/<>:"|?*]+\/[^\s/<>:"|?*]+/,
];

function normalize(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, " ")
    .replace(/[\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function truncate(value, limit = MAX_SELECTION) {
  const cut = value.slice(0, Math.max(0, limit));
  return (/[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut).trimEnd();
}

function unsafe(text) {
  return SECRET_PATTERNS.some((pattern) => pattern.test(text))
    || PATH_PATTERNS.some((pattern) => pattern.test(text));
}

function safeSnippet(value) {
  const text = normalize(value);
  return text && !unsafe(text) ? truncate(text) : "";
}

function safeId(value) {
  if (typeof value !== "string") return "";
  const id = value.trim();
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(id) && !unsafe(id) ? id : "";
}

function query(root, selector) {
  try {
    return typeof root?.querySelector === "function" ? root.querySelector(selector) : null;
  } catch {
    return null;
  }
}

function queryAll(root, selector) {
  try {
    return typeof root?.querySelectorAll === "function" ? Array.from(root.querySelectorAll(selector)) : [];
  } catch {
    return [];
  }
}

function elementOf(node) {
  if (!node) return null;
  return node.nodeType === 1 ? node : node.parentElement || null;
}

function inside(root, node) {
  if (!root || !node) return false;
  if (root === node) return true;
  try {
    if (typeof root.contains === "function") return root.contains(node);
    return typeof root.documentElement?.contains === "function" && root.documentElement.contains(node);
  } catch {
    return false;
  }
}

function closestWithin(node, selector, boundary) {
  let element = elementOf(node);
  while (element) {
    try {
      if (typeof element.matches === "function" && element.matches(selector)) return element;
    } catch {}
    if (element === boundary) break;
    element = element.parentElement || null;
  }
  return null;
}

function rangeOverlapsRoot(range, root) {
  if (inside(root, range.startContainer) || inside(root, range.endContainer)) return true;
  if (root?.nodeType === 1 && typeof range.intersectsNode === "function") {
    try {
      return range.intersectsNode(root);
    } catch {}
  }
  return false;
}

function rangeTouchesBlocked(range, root) {
  if (closestWithin(root, BLOCKED_SELECTOR, root)) return true;
  if (closestWithin(range.startContainer, BLOCKED_SELECTOR, root)) return true;
  if (closestWithin(range.endContainer, BLOCKED_SELECTOR, root)) return true;
  if (closestWithin(range.commonAncestorContainer, BLOCKED_SELECTOR, root)) return true;
  if (typeof range.intersectsNode !== "function") return false;
  for (const node of queryAll(root, SCAN_SELECTOR)) {
    try {
      if (range.intersectsNode(node)) return true;
    } catch {}
  }
  return false;
}

function claimsOf(api) {
  return Array.isArray(api?.state?.claims) ? api.state.claims : null;
}

function claimLabel(claim, id) {
  if (!claim || typeof claim !== "object" || claim.withdrawn) return "";
  return safeSnippet(claim.claim) || safeId(id);
}

function currentClaimId(root, api) {
  const row = query(root, '.claims-row[aria-current="true"][data-claims-claim]');
  const id = safeId(row?.getAttribute("data-claims-claim"));
  if (!id) return "";
  const claims = claimsOf(api);
  if (claims && !claims.some((claim) => claim && claim.id === id && !claim.withdrawn)) return "";
  return id;
}

function claimIdForRange(range, root, api) {
  const id = currentClaimId(root, api);
  if (!id) return "";
  const row = query(root, `.claims-row[data-claims-claim="${id}"]`);
  const detail = query(root, ".claims-detail-panel");
  const within = (element) => Boolean(element) && inside(element, range.startContainer) && inside(element, range.endContainer);
  return within(row) || within(detail) ? id : "";
}

function readTextSelection(root, doc, api) {
  let selection = null;
  try {
    if (doc && typeof doc.getSelection === "function") selection = doc.getSelection();
    else if (typeof globalThis.getSelection === "function") selection = globalThis.getSelection();
  } catch {
    selection = null;
  }
  if (!selection) return null;
  let count = 0;
  try {
    count = Number(selection.rangeCount) || 0;
  } catch {
    return null;
  }
  for (let index = 0; index < count; index += 1) {
    let range = null;
    try {
      range = selection.getRangeAt(index);
    } catch {
      continue;
    }
    if (!range) continue;
    const collapsed = typeof range.collapsed === "boolean" ? range.collapsed : Boolean(selection.isCollapsed);
    if (collapsed) continue;
    if (!inside(root, range.startContainer) || !inside(root, range.endContainer)) {
      if (rangeOverlapsRoot(range, root)) return { blocked: true };
      continue;
    }
    if (rangeTouchesBlocked(range, root)) return { blocked: true };
    let raw = "";
    try {
      raw = typeof range.toString === "function" ? range.toString() : selection.toString();
    } catch {
      raw = "";
    }
    if (!normalize(raw)) continue;
    const text = safeSnippet(raw);
    if (!text) return { blocked: true };
    const objectId = currentClaimId(root, api) ? claimIdForRange(range, root, api) : "";
    return { value: objectId ? { objectId, selection: text } : { selection: text } };
  }
  return null;
}

function selectedClaim(root, api) {
  const id = currentClaimId(root, api);
  if (!id) return null;
  const claims = claimsOf(api);
  let text = "";
  if (claims) {
    text = claimLabel(claims.find((claim) => claim && claim.id === id), id);
  } else {
    text = safeSnippet(query(root, `.claims-row[data-claims-claim="${id}"] .claims-row-title`)?.textContent);
  }
  return text ? { objectId: id, selection: text } : null;
}

function selectedLibrary(root) {
  const node = query(root, '.lib-record[aria-current="true"] .lib-record-title')
    || query(root, ".lib-graph-node.is-selected title");
  const text = safeSnippet(node?.textContent);
  return text ? { selection: text } : null;
}

function selectedTask(root) {
  const row = query(root, '.ti-row[aria-current="true"][data-task-id]');
  if (!row) return null;
  const text = safeSnippet(query(row, ".ti-row-title")?.textContent) || safeId(row.getAttribute("data-task-id"));
  return text ? { selection: text } : null;
}

function selectedResult(root) {
  const node = query(root, '.results-row[aria-current="true"] .results-title');
  const text = safeSnippet(node?.textContent);
  return text ? { selection: text } : null;
}

function selectedFlow(root) {
  const item = query(root, '.fx-library-item[aria-pressed="true"]');
  if (!item) return null;
  const text = safeSnippet(query(item, "strong")?.textContent)
    || safeId(item.getAttribute("data-fx-workflow-id"));
  return text ? { selection: text } : null;
}

function selectedCheck(root) {
  const node = query(root, '.numbers-check-tab[aria-pressed="true"] .numbers-check-title');
  const text = safeSnippet(node?.textContent);
  return text ? { selection: text } : null;
}

function selectedCheckedClaims(root, api) {
  const boxes = queryAll(root, 'input[type="checkbox"][data-focus^="claim:"]:checked');
  if (!boxes.length) return null;
  const claims = claimsOf(api);
  const ids = [];
  const labels = [];
  for (const box of boxes) {
    const id = safeId(String(box.getAttribute("data-focus") || "").slice("claim:".length));
    if (!id) continue;
    let label = "";
    if (claims) label = claimLabel(claims.find((claim) => claim && claim.id === id), id);
    else label = id;
    if (!label) continue;
    ids.push(id);
    labels.push(label);
  }
  if (!labels.length) return null;
  const selection = truncate(labels.join("\n"));
  return ids.length === 1 ? { objectId: ids[0], selection } : { selection };
}

const COLLECTORS = {
  claims: selectedClaim,
  library: selectedLibrary,
  tasks: selectedTask,
  results: selectedResult,
  flows: selectedFlow,
  numbers: selectedCheck,
  reports: selectedCheckedClaims,
  handoff: selectedCheckedClaims,
};

export function selectedContext(container, api = {}) {
  try {
    if (!container) return { selection: "" };
    const doc = container.ownerDocument
      || (container.nodeType === 9 ? container : null)
      || (typeof globalThis.document !== "undefined" ? globalThis.document : null);
    const picked = readTextSelection(container, doc, api);
    if (picked?.blocked) return { selection: "" };
    if (picked?.value) return picked.value;
    const rawPage = api?.page || container.getAttribute?.("data-page") || container.dataset?.page || "";
    const collect = COLLECTORS[String(rawPage).trim().toLowerCase()];
    return collect?.(container, api) || { selection: "" };
  } catch {
    return { selection: "" };
  }
}
