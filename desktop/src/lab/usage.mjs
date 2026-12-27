import { spawn } from "node:child_process";
import { contextUsage } from "../context-usage.mjs";

const SESSION_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
const RUN_ID_PATTERN = /^[A-Za-z0-9._:-]{1,100}$/;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const MAGPIE_AGENT = "openscience-enhanced";
const MAGPIE_WINDOW = "30d";
const MAGPIE_TIMEOUT_MS = 20_000;
const MAGPIE_MAX_BYTES = 16 * 1024 * 1024;
const SIDECAR_TIMEOUT_MS = 6_000;
const NO_PRICE_USD = new Set(["chatgpt", "subscription"]);
const NUMERIC = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function say(ctx, zh, en) {
  return ctx?.zh === false ? en : zh;
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function finiteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function nonNegative(value) {
  const number = finiteNumber(value);
  return number !== null && number >= 0 ? number : null;
}

function normalizeDirectory(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  let dir = value.trim().replaceAll("\\", "/");
  if (/^[A-Za-z]:\//.test(dir)) dir = dir[0].toLowerCase() + dir.slice(1);
  while (dir.length > 1 && dir.endsWith("/") && !/^[a-z]:\/$/.test(dir)) dir = dir.slice(0, -1);
  return dir;
}

function sameDirectory(left, right) {
  const first = normalizeDirectory(left);
  const second = normalizeDirectory(right);
  return first.length > 0 && first === second;
}

function loopbackOrigin(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  let parsed;
  try {
    parsed = new URL(value.trim());
  } catch {
    return "";
  }
  if (
    parsed.protocol !== "http:" ||
    parsed.username ||
    parsed.password ||
    !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase()) ||
    (parsed.pathname && parsed.pathname !== "/") ||
    parsed.search ||
    parsed.hash ||
    !parsed.port
  ) {
    return "";
  }
  return parsed.origin;
}

function unknownSummary(source, scope, notes = []) {
  return {
    source,
    scope,
    input: null,
    output: null,
    cacheRead: null,
    cacheWrite: null,
    reasoning: null,
    contextUsed: null,
    contextWindow: null,
    contextEstimated: false,
    calls: null,
    workers: null,
    elapsedMs: null,
    estimatedCost: null,
    currency: null,
    notes,
  };
}

/** RFC-4180-like text parsing for the CLI stream. It returns text only and never prints cells. */
function parseCsv(text) {
  let source = String(text ?? "");
  if (source.startsWith("\uFEFF")) source = source.slice(1);
  const records = [];
  let index = 0;
  let line = 1;
  while (index < source.length) {
    const startLine = line;
    const fields = [];
    let done = false;
    while (!done) {
      let field = "";
      if (source[index] === '"') {
        index += 1;
        let closed = false;
        while (index < source.length) {
          const char = source[index];
          if (char === '"') {
            if (source[index + 1] === '"') {
              field += '"';
              index += 2;
              continue;
            }
            index += 1;
            closed = true;
            break;
          }
          if (char === "\r" || char === "\n") {
            if (char === "\r" && source[index + 1] === "\n") index += 2;
            else index += 1;
            line += 1;
            field += "\n";
            continue;
          }
          field += char;
          index += 1;
        }
        if (!closed) return null;
        if (index < source.length && ![",", "\r", "\n"].includes(source[index])) return null;
      } else {
        while (index < source.length && ![",", "\r", "\n"].includes(source[index])) {
          if (source[index] === '"') return null;
          field += source[index];
          index += 1;
        }
      }
      fields.push(field);
      if (source[index] === ",") {
        index += 1;
        if (index >= source.length) {
          fields.push("");
          done = true;
        }
      } else if (source[index] === "\r" || source[index] === "\n") {
        if (source[index] === "\r" && source[index + 1] === "\n") index += 2;
        else index += 1;
        line += 1;
        done = true;
      } else {
        done = true;
      }
    }
    if (fields.some((field) => field.trim() !== "")) records.push({ line: startLine, fields });
  }
  return records;
}

function strictNumber(text, { integer = false, nonnegativeOnly = true } = {}) {
  if (typeof text !== "string") return null;
  const raw = text.trim();
  if (!raw || !NUMERIC.test(raw)) return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  if (nonnegativeOnly && value < 0) return null;
  if (integer && (!Number.isSafeInteger(value) || value < 0)) return null;
  return value;
}

function cleanFloat(value) {
  return Number(value.toFixed(12));
}

/**
 * Pure parser/aggregator used by exported usage.summary({magpie:true}).
 * The window is explicitly 30 days and --agent is always fixed by caller.
 */
export function summarizeMagpieCsv(csvText, { zh = true } = {}) {
  const records = parseCsv(csvText);
  if (!records?.length) {
    return unknownSummary("magpie", "application", [
      zh ? "Magpie CLI 没有返回可解析的 CSV 表头；应用级数字保持未知。" : "The Magpie CLI returned no parseable CSV header; application-wide figures stay unknown.",
    ]);
  }
  const headers = records[0].fields.map((field) => field.trim());
  const required = ["agent", "input_tokens", "output_tokens", "cost_usd", "duration_ms"];
  const optionalTokens = ["cache_read_tokens", "cache_write_tokens", "reasoning_tokens"];
  const indexes = new Map();
  for (const name of required) {
    const at = headers.indexOf(name);
    if (at < 0) {
      const result = unknownSummary("magpie", "application", [
        zh ? "Magpie CSV 缺少预期的用量列；未猜测或改用其他来源。" : "The Magpie CSV lacks expected usage columns; nothing was guessed or substituted.",
      ]);
      return result;
    }
    indexes.set(name, at);
  }
  for (const name of optionalTokens) indexes.set(name, headers.indexOf(name));
  const rows = [];
  for (const record of records.slice(1)) {
    if (record.fields.length !== headers.length) {
      return unknownSummary("magpie", "application", [
        zh ? "Magpie CSV 存在列数不一致的记录；应用级数字保持未知。" : "A Magpie CSV row has an unexpected width; application-wide figures stay unknown.",
      ]);
    }
    if (record.fields[indexes.get("agent")]?.trim() !== MAGPIE_AGENT) continue;
    rows.push(record.fields);
  }
  if (!rows.length) return unknownSummary("magpie", "application", [
    zh ? "喜鹊最近 30 天内没有返回归属于这个应用的调用记录，不能推断零消耗或免费。" : "No application-wide records matched in Magpie's last 30 days. This does not establish zero usage or cost.",
  ]);
  let input = 0;
  let output = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let reasoning = 0;
  let cost = 0;
  let duration = 0;
  let inputOk = true;
  let outputOk = true;
  let cacheReadOk = indexes.get("cache_read_tokens") >= 0;
  let cacheWriteOk = indexes.get("cache_write_tokens") >= 0;
  let reasoningOk = indexes.get("reasoning_tokens") >= 0;
  let costOk = true;
  let durationOk = true;
  for (const fields of rows) {
    const inputValue = strictNumber(fields[indexes.get("input_tokens")], { integer: true });
    const outputValue = strictNumber(fields[indexes.get("output_tokens")], { integer: true });
    const cacheReadValue = indexes.get("cache_read_tokens") >= 0 ? strictNumber(fields[indexes.get("cache_read_tokens")], { integer: true }) : 0;
    const cacheWriteValue = indexes.get("cache_write_tokens") >= 0 ? strictNumber(fields[indexes.get("cache_write_tokens")], { integer: true }) : 0;
    const reasoningValue = indexes.get("reasoning_tokens") >= 0 ? strictNumber(fields[indexes.get("reasoning_tokens")], { integer: true }) : 0;
    const costValue = strictNumber(fields[indexes.get("cost_usd")]);
    const durationValue = strictNumber(fields[indexes.get("duration_ms")]);
    if (inputValue === null) inputOk = false;
    else input += inputValue;
    if (outputValue === null) outputOk = false;
    else output += outputValue;
    if (indexes.get("cache_read_tokens") >= 0) {
      if (cacheReadValue === null) cacheReadOk = false;
      else cacheRead += cacheReadValue;
    }
    if (indexes.get("cache_write_tokens") >= 0) {
      if (cacheWriteValue === null) cacheWriteOk = false;
      else cacheWrite += cacheWriteValue;
    }
    if (indexes.get("reasoning_tokens") >= 0) {
      if (reasoningValue === null) reasoningOk = false;
      else reasoning += reasoningValue;
    }
    if (costValue === null || costValue === 0) costOk = false;
    else cost += costValue;
    if (durationValue === null) durationOk = false;
    else duration += durationValue;
  }
  const estimatedCost = costOk ? cleanFloat(cost) : null;
  const notes = [
    zh
      ? "这是喜鹊最近 30 天的应用级统计，只含 openscience-enhanced 作为接入方发起的调用，不属于当前项目、会话或单次运行。"
      : "These are Magpie application-wide totals for the last 30 days, limited to calls made through openscience-enhanced. They do not belong to the current project, session, or a single run.",
    zh
      ? "输入、输出、缓存读取、缓存写入和推理计数按喜鹊各列原值分别汇总，不做单位换算。"
      : "Input, output, cache-read, cache-write, and reasoning counts are summed separately from Magpie's own columns without conversion.",
  ];
  notes.push(
    estimatedCost === null
      ? (zh
          ? "部分记录缺少费用，或费用为零、无效而无法区分免费与未定价，费用估算留空，不把部分合计当成总费用。"
          : "Some records lack a cost, or a zero or invalid amount cannot distinguish a free call from an unpriced one. The estimate stays empty instead of showing a partial total.")
      : (zh
          ? "费用是喜鹊记录值的合计估算，不是供应商账单；订阅或免费额度不能仅凭这里证明实际零支出。"
          : "The cost figure is an estimate summed from Magpie's records, not a provider invoice. Subscriptions or free allowances are not proof of zero actual spending."),
  );
  notes.push(
    durationOk
      ? (zh
          ? "耗时合计是各条请求自带耗时的累计，可能包含并行请求，不是墙钟经过时间。"
          : "The elapsed figure adds each request's own duration and may include parallel calls; it is not wall-clock time.")
      : (zh ? "部分请求缺少有效耗时，累计耗时留空。" : "Some requests lack a valid duration, so cumulative elapsed time is empty."),
  );
  return {
    source: "magpie",
    scope: "application",
    input: inputOk ? input : null,
    output: outputOk ? output : null,
    cacheRead: cacheReadOk ? cacheRead : null,
    cacheWrite: cacheWriteOk ? cacheWrite : null,
    reasoning: reasoningOk ? reasoning : null,
    contextUsed: null,
    contextWindow: null,
    contextEstimated: false,
    calls: rows.length,
    workers: null,
    elapsedMs: durationOk ? duration : null,
    estimatedCost,
    currency: estimatedCost !== null ? "USD" : null,
    notes,
  };
}

async function runMagpie(signal) {
  const command = process.platform === "win32" ? "magpie.com" : "magpie";
  const args = ["usage", "--csv", "--agent", MAGPIE_AGENT, MAGPIE_WINDOW];
  return new Promise((resolve) => {
    let settled = false;
    let bytes = 0;
    const chunks = [];
    let child;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal && abortHandler) signal.removeEventListener("abort", abortHandler);
      resolve(result);
    };
    const stop = () => {
      try {
        child?.kill();
      } catch {
        // A process that already exited needs no cleanup.
      }
      finish({ ok: false });
    };
    const abortHandler = () => stop();
    const timer = setTimeout(stop, MAGPIE_TIMEOUT_MS);
    if (signal?.aborted) {
      finish({ ok: false });
      return;
    }
    try {
      child = spawn(command, args, {
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      finish({ ok: false });
      return;
    }
    signal?.addEventListener("abort", abortHandler, { once: true });
    child.stdout.on("data", (chunk) => {
      if (settled) return;
      bytes += chunk.length;
      if (bytes > MAGPIE_MAX_BYTES) {
        stop();
        return;
      }
      chunks.push(chunk);
    });
    child.on("error", () => finish({ ok: false }));
    child.on("close", (code) => {
      if (code !== 0) return finish({ ok: false });
      finish({ ok: true, text: Buffer.concat(chunks).toString("utf8") });
    });
  });
}

async function magpieSummary(ctx) {
  if (ctx?.signal?.aborted) {
    return unknownSummary("magpie", "application", [
      say(ctx, "查询已取消；Magpie 应用级数字未读取。", "The query was cancelled; Magpie application-wide figures were not read."),
    ]);
  }
  const result = await runMagpie(ctx?.signal);
  if (!result.ok) {
    return unknownSummary("magpie", "application", [
      say(ctx, "未能读取 Magpie CLI 的 openscience-enhanced 应用级统计；没有改用其他数据源，数值保持未知。", "Could not read Magpie CLI statistics for openscience-enhanced; no substitute source was used and figures remain unknown."),
    ]);
  }
  const summary = summarizeMagpieCsv(result.text, { zh: ctx?.zh !== false });
  // Never return raw CLI cells, account names, keys, or session identifiers.
  return summary;
}

function cleanupAbort(controller, timer, signal, onAbort) {
  clearTimeout(timer);
  if (signal && onAbort) signal.removeEventListener("abort", onAbort);
  if (!controller.signal.aborted) controller.abort();
}

async function fetchJson(origin, route, signal, directory, timeout = SIDECAR_TIMEOUT_MS) {
  const url = new URL(route, origin);
  if (url.origin !== origin) throw new Error("usage.invalidLocalRoute");
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json", "x-openscience-directory": encodeURIComponent(directory) },
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("usage.localHttp");
    return await response.json();
  } finally {
    cleanupAbort(controller, timer, signal, onAbort);
  }
}

const TOKEN_FIELDS = ["input", "output", "cacheRead", "cacheWrite", "reasoning"];

function normalizedTokens(tokens) {
  const values = { input: null, output: null, cacheRead: null, cacheWrite: null, reasoning: null };
  if (!isRecord(tokens)) return values;
  values.input = nonNegative(tokens.input);
  values.output = nonNegative(tokens.output);
  values.cacheRead = nonNegative(tokens.cache?.read);
  values.cacheWrite = nonNegative(tokens.cache?.write);
  values.reasoning = nonNegative(tokens.reasoning);
  return values;
}

function reportedTokens(reported) {
  if (!isRecord(reported)) return null;
  return {
    input: nonNegative(reported.input_tokens),
    output: nonNegative(reported.output_tokens),
    cacheRead: nonNegative(reported.cached_input_tokens),
    cacheWrite: nonNegative(reported.cache_creation_input_tokens),
    reasoning: nonNegative(reported.reasoning_tokens),
  };
}

function costForEvidence(entry) {
  const evidence = isRecord(entry.costEvidence) ? entry.costEvidence : null;
  if (evidence) {
    if (evidence.source === "subscription" || evidence.source === "unknown") return null;
    const amount = nonNegative(evidence.amountUSD);
    return amount > 0 ? amount : null;
  }
  if (NO_PRICE_USD.has(entry.route)) return null;
  const reported = nonNegative(entry.reportedCostUSD);
  if (reported !== null && reported > 0) return reported;
  return nonNegative(entry.legacyCost) > 0 ? entry.legacyCost : null;
}

function collectEntries(messages, sessionCreated) {
  if (!Array.isArray(messages)) return null;
  const entries = [];
  for (const item of messages) {
    if (!isRecord(item) || !isRecord(item.info)) continue;
    const info = item.info;
    if (info.role !== "assistant") continue;
    const created = finiteNumber(info.time?.created);
    if (created !== null && Number.isFinite(sessionCreated) && created < sessionCreated) continue;
    const parts = Array.isArray(item.parts) ? item.parts : [];
    const finishes = parts.filter((part) => isRecord(part) && part.type === "step-finish");
    if (finishes.length) {
      for (const part of finishes) {
        const usage = isRecord(part.usage) ? part.usage : {};
        const exact = reportedTokens(usage.reported);
        entries.push({
          tokenValues: exact || normalizedTokens(part.tokens),
          tokenSource: exact ? "reported" : "normalized",
          route: typeof usage.route === "string" ? usage.route : "",
          costEvidence: isRecord(usage.cost) ? usage.cost : null,
          reportedCostUSD: usage.reportedCostUSD,
          legacyCost: part.cost,
        });
      }
      continue;
    }
    const tokenValues = normalizedTokens(info.tokens);
    const legacyCost = nonNegative(info.cost);
    const hasUsage = TOKEN_FIELDS.some((field) => tokenValues[field] !== null && tokenValues[field] > 0) || (legacyCost !== null && legacyCost > 0);
    if (hasUsage) {
      entries.push({ tokenValues, tokenSource: "fallback", route: "", costEvidence: null, reportedCostUSD: null, legacyCost: info.cost });
    }
  }
  return entries;
}

function aggregateEntries(entriesList) {
  let calls = 0;
  const sums = Object.fromEntries(TOKEN_FIELDS.map((field) => [field, 0]));
  const known = Object.fromEntries(TOKEN_FIELDS.map((field) => [field, true]));
  const tokenSources = { reported: 0, normalized: 0, fallback: 0 };
  let cost = 0;
  let costOk = true;
  for (const entries of entriesList) {
    for (const entry of entries) {
      calls += 1;
      if (Object.hasOwn(tokenSources, entry.tokenSource)) tokenSources[entry.tokenSource] += 1;
      for (const field of TOKEN_FIELDS) {
        const value = nonNegative(entry.tokenValues?.[field]);
        if (value === null) known[field] = false;
        else sums[field] += value;
      }
      const amount = costForEvidence(entry);
      if (amount === null) costOk = false;
      else cost += amount;
    }
  }
  return {
    calls,
    input: calls && known.input ? sums.input : null,
    output: calls && known.output ? sums.output : null,
    cacheRead: calls && known.cacheRead ? sums.cacheRead : null,
    cacheWrite: calls && known.cacheWrite ? sums.cacheWrite : null,
    reasoning: calls && known.reasoning ? sums.reasoning : null,
    cost: calls && costOk ? cleanFloat(cost) : null,
    tokenSources,
  };
}

function descendantsOf(selectedId, sessions) {
  const children = new Map();
  for (const session of sessions) {
    if (!session.parentID) continue;
    if (!children.has(session.parentID)) children.set(session.parentID, []);
    children.get(session.parentID).push(session);
  }
  const found = [];
  const seen = new Set([selectedId]);
  const queue = [selectedId];
  while (queue.length) {
    const parent = queue.shift();
    for (const child of children.get(parent) || []) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      found.push(child);
      queue.push(child.id);
    }
  }
  return found;
}

async function mapLimited(items, limit, task) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await task(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

async function readEvents(ctx, runId) {
  if (!runId || typeof ctx?.events !== "function") return null;
  try {
    const events = await ctx.events(runId);
    return Array.isArray(events) ? events.filter((event) => isRecord(event) && (!event.runId || event.runId === runId)) : [];
  } catch {
    return null;
  }
}

function elapsedFromEvents(events) {
  if (!events?.length) return null;
  let first = Infinity;
  let last = -Infinity;
  let seen = 0;
  for (const event of events) {
    const at = nonNegative(event.at);
    const duration = nonNegative(event.durationMs) ?? 0;
    if (at === null) continue;
    first = Math.min(first, Math.max(0, at - duration));
    last = Math.max(last, at);
    seen += 1;
  }
  return seen ? Math.max(0, last - first) : null;
}

function sessionsInProject(sessions, ctx) {
  return sessions
    .filter((session) => isRecord(session) && typeof session.id === "string" && SESSION_ID_PATTERN.test(session.id) && sameDirectory(session.directory, ctx.root) && (!ctx.boundSince || session.time?.created >= ctx.boundSince))
    .map((session) => ({
      id: session.id,
      parentID: typeof session.parentID === "string" && SESSION_ID_PATTERN.test(session.parentID) ? session.parentID : "",
      created: nonNegative(session.time?.created) ?? 0,
      updated: nonNegative(session.time?.updated) ?? 0,
    }));
}

async function sessionTotals(request, included) {
  const entriesList = await mapLimited(included, 4, async (session) => {
    const messages = await request(`/session/${encodeURIComponent(session.id)}/message`);
    return collectEntries(messages, session.created);
  });
  if (entriesList.some((entries) => entries === null)) throw new Error("usage.invalidMessages");
  return aggregateEntries(entriesList);
}

export async function observeTree(ctx, sessionID) {
  const origin = loopbackOrigin(ctx.address);
  if (!origin || !ctx.root) throw new Error("usage.project");
  const request = route => fetchJson(origin, route, ctx.signal, ctx.root);
  const sessions = sessionsInProject(await request("/session"), ctx);
  const byID = new Map(sessions.map(item => [item.id, item]));
  let root = byID.get(sessionID);
  if (!root) throw new Error("usage.session");
  const seen = new Set();
  while (root.parentID) {
    if (seen.has(root.id) || !byID.has(root.parentID)) throw new Error("usage.parent");
    seen.add(root.id);
    root = byID.get(root.parentID);
  }
  const children = descendantsOf(root.id, sessions);
  const totals = await sessionTotals(request, [root, ...children]);
  const reliable = Number.isSafeInteger(totals.input) && Number.isSafeInteger(totals.output) &&
    Number.isSafeInteger(totals.input + totals.output);
  return {
    rootID:root.id, calls:totals.calls, estimatedUSD:totals.cost, sessions:children.length + 1, workers:children.length,
    tokens:totals.calls === 0 ? 0 : reliable ? totals.input + totals.output : null,
  };
}

async function sidecarSummary(ctx, payload) {
  const zh = ctx?.zh !== false;
  const notes = [];
  const failNotes = (messageZh, messageEn) => unknownSummary("sidecar", "session", [say(ctx, messageZh, messageEn)]);
  const origin = loopbackOrigin(ctx?.address);
  if (!origin) {
    return failNotes("未配置本机回环侧车地址，无法核对会话用量；数值保持未知。", "No valid local loopback sidecar address is configured; session usage could not be verified and stays unknown.");
  }
  if (typeof ctx?.root !== "string" || !ctx.root.trim()) {
    return failNotes("缺少当前项目目录，不能判断侧车会话归属；数值保持未知。", "The current project directory is missing, so sidecar ownership cannot be checked; figures stay unknown.");
  }
  const request = (route) => fetchJson(origin, route, ctx.signal, ctx.root);

  let sessions;
  try {
    sessions = await request("/session");
  } catch {
    return failNotes("本机侧车暂不可用，未读取会话用量；没有回退到全局或旧项目数据。", "The local sidecar is unavailable, so session usage was not read; no global or previous-project data was substituted.");
  }
  if (!Array.isArray(sessions)) {
    return failNotes("本机侧车会话列表格式异常，未估算用量。", "The local sidecar session list was malformed; no usage was estimated.");
  }
  const projectSessions = sessionsInProject(sessions, ctx);
  const byId = new Map(projectSessions.map((session) => [session.id, session]));
  const requestedRunId = typeof payload.runId === "string" && RUN_ID_PATTERN.test(payload.runId.trim()) ? payload.runId.trim() : "";
  if (payload.runId !== undefined && payload.runId !== null && payload.runId !== "" && !requestedRunId) {
    return failNotes("运行标识格式无效，未把它当作授权或项目线索。", "The run identifier is malformed and was not treated as authorization or a project hint.");
  }
  const runEvents = await readEvents(ctx, requestedRunId);
  let requestedSessionId = "";
  if (typeof payload.sessionID === "string" && payload.sessionID.trim()) {
    const candidate = payload.sessionID.trim();
    if (!SESSION_ID_PATTERN.test(candidate)) {
      return failNotes("所选会话标识格式无效，未读取其他会话替代。", "The selected session identifier is malformed; no other session was substituted.");
    }
    if (!byId.has(candidate)) {
      return failNotes("所选会话不属于当前项目或不在本机侧车列表中；拒绝读取其用量。", "The selected session does not belong to the current project or is absent from the local sidecar; its usage was not read.");
    }
    requestedSessionId = candidate;
  } else if (!requestedRunId && typeof ctx.sessionID === "string" && ctx.sessionID.trim()) {
    const candidate = ctx.sessionID.trim();
    if (SESSION_ID_PATTERN.test(candidate) && byId.has(candidate)) requestedSessionId = candidate;
    else {
      return failNotes("当前工作区对话尚未对应到本项目的已核验侧车会话，数值保持未知。", "The current workspace conversation is not yet linked to a verified sidecar session in this project, so figures stay unknown.");
    }
  } else if (requestedRunId) {
    const candidates = new Set();
    for (const event of runEvents || []) {
      if (typeof event.sessionID === "string" && byId.has(event.sessionID)) candidates.add(event.sessionID);
    }
    if (candidates.size === 1) requestedSessionId = [...candidates][0];
    else if (candidates.size > 1) {
      return failNotes("该运行的回执涉及多个本项目会话，不能擅自归并或挑一个计算；数值保持未知。", "This run's receipts reference multiple sessions in the project, so they cannot be merged or picked arbitrarily; figures stay unknown.");
    } else {
      return failNotes("当前工作区未提供可核验的会话，且该运行回执不能唯一指向本项目会话；数值保持未知。", "No verifiable current workspace session was provided, and this run's receipts do not uniquely identify one in the project; figures stay unknown.");
    }
  } else {
    const candidates = new Set((runEvents || []).map((event) => event.sessionID).filter((id) => typeof id === "string" && byId.has(id)));
    if (candidates.size === 1) requestedSessionId = [...candidates][0];
    else {
      return failNotes("未找到可核验的当前会话（例如工作区尚未落盘或没有会话标识）；不从项目其他会话猜一个。", "No verifiable current session was found (for example, the workspace has not persisted one or no session identifier is available); another project session is not guessed.");
    }
  }

  const selected = byId.get(requestedSessionId);
  const descendants = descendantsOf(selected.id, projectSessions);
  const included = [selected, ...descendants];
  let usage;
  try {
    usage = await sessionTotals(request, included);
  } catch {
    return {
      ...unknownSummary("sidecar", "session", [
        say(ctx, "本机侧车未能返回完整的会话用量记录；未用部分数据估计总量。", "The local sidecar did not return complete session usage records; partial data was not used to estimate totals."),
      ]),
      workers: descendants.length,
    };
  }
  const context = await contextUsage({ request, sessionID: selected.id, profile: ctx.profile, configDir: ctx.configDir });
  const contextOk = Boolean(context?.ok);
  const contextUsed = contextOk ? nonNegative(context.used) : null;
  const contextWindow = contextOk ? nonNegative(context.context) : null;
  const contextEstimated = Boolean(contextOk && contextEstimatedFlag(context));
  if (typeof ctx.assertCurrent === "function") await ctx.assertCurrent();

  notes.push(
    descendants.length
      ? say(ctx, `会话用量来自当前项目内经核验的侧车会话，含 ${descendants.length} 个子会话的调用并只计一次；不是供应商账单。`, `Session usage comes from verified sidecar sessions in this project, including ${descendants.length} child session(s), each call counted once; it is not a provider invoice.`)
      : say(ctx, "会话用量来自当前项目内经核验的侧车会话；不是供应商账单。", "Session usage comes from the verified sidecar session in this project; it is not a provider invoice."),
  );
  if (usage.calls === 0) {
    notes.push(say(ctx, "尚未捕获完整的使用回执；即使没有可汇总记录，也不能断言没有发生调用或费用为零。", "No complete usage receipts have been captured yet. Even with nothing to sum, this does not prove there were no calls or no cost."));
  } else {
    notes.push(say(ctx, "输入、输出、缓存读取、缓存写入和推理分别汇总；未报告或未记录的维度留空，只有明确的数值零才计为零。", "Input, output, cache reads, cache writes, and reasoning are summed separately. Unreported or unrecorded dimensions stay empty; only an explicit numeric zero counts as zero."));
    if (usage.tokenSources.reported > 0) {
      notes.push(say(ctx, "优先采用供应商原始计数回执；原始回执中的空值没有被当作零。", "Supplier-reported counts take priority; null values in those receipts were not turned into zeros."));
    }
    if (usage.tokenSources.normalized > 0) {
      notes.push(say(ctx, "部分旧分步回执没有供应商原始计数，采用本地服务规范化后的计数；这些零不能证明供应商明确报告了零。", "Some older step receipts lack supplier-reported counts and use locally normalized counts; their zeros do not prove that the supplier explicitly reported zero."));
    }
    if (usage.tokenSources.fallback > 0) {
      notes.push(say(ctx, "部分旧消息没有分步回执：使用消息级规范化计数，上游只保留最后一步的 token 数，而费用按整条消息累计，二者并非同一分步口径，调用次数也可能偏低，须谨慎解读。", "Some older messages have no step receipts. Their tokens are message-level normalized counts from the last step, while cost accumulates across the message; the two are not step-aligned and calls may be undercounted."));
    }
  }
  if (usage.calls === 0) {
    notes.push(say(ctx, "没有足够的回执来估算费用，请以服务商账单为准。", "Not enough receipts to estimate cost. Check your provider's bill."));
  } else if (usage.cost !== null) {
    notes.push(say(ctx, "费用估算只合计有正数美元记录的估算值，不是供应商账单；目录估算可能缺少分项而偏低，订阅和纯回环调用不会被默认为免费。", "The cost estimate sums positive USD estimates only and is not an invoice. Catalog estimates may omit sub-prices and understate cost; subscriptions and loopback-only calls are not assumed free."));
  } else {
    notes.push(say(ctx, "至少一次调用属于订阅、目录缺价、未定价或回环网关，且没有可靠的正数美元估算；费用留空，不把已知部分当作总费用，也不把回环当作免费。", "At least one call is subscription-funded, missing a catalog price, unpriced, or routed through a loopback gateway without a reliable positive USD estimate. Cost stays empty; known parts are not treated as the total, and loopback is not assumed free."));
  }
  let elapsedMs;
  if (requestedRunId) {
    if (runEvents?.length) {
      elapsedMs = elapsedFromEvents(runEvents);
      if (elapsedMs !== null) notes.push(say(ctx, "耗时跨度根据本项目该运行的本地工作记录估算，只表示记录覆盖的时间，不是纯模型耗时。", "The elapsed span is estimated from local work records for this project run; it covers recorded time only and is not pure model time."));
    }
    if (elapsedMs === null || elapsedMs === undefined) {
      elapsedMs = null;
      notes.push(say(ctx, "该运行没有可用的工作记录时间，耗时留空，没有用会话从创建至更新的跨度代替。", "No usable work-record timing exists for this run, so elapsed time stays empty; the session lifetime was not substituted."));
    }
  } else {
    elapsedMs = selected.updated >= selected.created && selected.created > 0 ? selected.updated - selected.created : null;
    notes.push(say(ctx, "耗时是所选会话从创建到最后更新的墙钟跨度，可能包含空闲；不是模型计算时长。", "Elapsed time is the selected session's wall-clock span from creation to last update and may include idle time; it is not model compute time."));
  }
  notes.push(say(ctx, "子会话数只表示本项目会话树中可核验的子会话数量，不代表它们仍在运行。", "The child-session count covers verifiable descendants in this project tree; it does not claim they are still running."));
  if (!contextOk || contextUsed === null) notes.push(say(ctx, "上下文占用缺少可靠返回，保留为空；没有用累计调用 token 推断当前上下文。", "Context usage lacks a reliable return and stays empty; cumulative call tokens were not used to infer it."));
  else if (contextWindow === null) notes.push(say(ctx, "上下文占用有记录，但当前模型的上下文窗口未知，窗口留空；占用值来自已有上下文记录，不代表模型容量。", "Context usage is recorded, but the model window is unknown and stays empty; the usage value comes from existing context records and does not establish model capacity."));
  else if (context.source === "fallback") notes.push(say(ctx, "模型窗口未获确认，使用回退估算值；上下文估算标记为真，不应把该窗口当作已确认容量。", "The model window was not confirmed and uses a fallback estimate; the context estimate flag is true, so this window should not be treated as confirmed capacity."));
  else if (contextEstimated) notes.push(say(ctx, "上下文占用来自已保存的构成估算，应视为估算而非精确占用。", "Context usage comes from a saved composition estimate and should be treated as an estimate, not exact occupancy."));
  else notes.push(say(ctx, "上下文占用来自侧车已结算的上下文记录，与调用累计 token 不是同一口径。", "Context usage comes from settled sidecar context records and is not the same measure as cumulative call tokens."));
  return {
    source: "sidecar",
    scope: "session",
    input: usage.input,
    output: usage.output,
    cacheRead: usage.cacheRead,
    cacheWrite: usage.cacheWrite,
    reasoning: usage.reasoning,
    contextUsed,
    contextWindow,
    contextEstimated,
    calls: usage.calls || null,
    workers: descendants.length,
    elapsedMs,
    estimatedCost: usage.cost,
    currency: usage.cost === null ? null : "USD",
    notes,
  };
}

function contextEstimatedFlag(context) {
  return Boolean(context?.estimated || context?.source === "fallback");
}

export async function handle(action, payload, ctx) {
  if (action !== "usage.summary") {
    throw new Error(say(ctx, "未知的用量操作。", "Unknown usage action."));
  }
  const input = isRecord(payload) ? payload : {};
  if (input.magpie === true) return magpieSummary(ctx);
  return sidecarSummary(ctx, input);
}
