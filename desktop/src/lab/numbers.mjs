import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";

const STATE_KEY = "numbers_state_v1";
const DATA_VERSION = 1;
const PILOT_ID = "builtin-seedling";
const PILOT_CHECK_ID = "pilot-germ-relative-25";
const PILOT_CSV = path.join(path.dirname(fileURLToPath(import.meta.url)), "seedling.csv");
const MAX_FILE_BYTES = 3 * 1024 * 1024;
const MAX_ROWS = 5000;
const MAX_COLUMNS = 80;
const MAX_CHECKS = 30;
const MAX_RUNS = 40;
const MISSING = new Set(["", "NA", "N/A", "NULL", "NAN", "缺失"]);
const NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const OPERATORS = new Set([">", ">=", "<", "<=", "==", "!="]);
const NUMERATOR_OPS = new Set(["sum", "sum_valid", "count_rows", "count_nonempty", "count_valid"]);
const DENOMINATOR_OPS = new Set(["sum", "count_rows", "count_nonempty", "count_valid"]);
const TARGETS = new Set(["reference_value", "comparison_value", "difference", "relative_change", "ratio"]);
const decoder = new TextDecoder("utf-8", { fatal: true });

function localize(ctx, zh, en) {
  return ctx?.zh === false ? en : zh;
}

function fail(ctx, zh, en) {
  throw new Error(localize(ctx, zh, en));
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function finite(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function textValue(value, max = 120) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function isMissingText(value) {
  return MISSING.has(String(value ?? "").trim().toUpperCase());
}

function parseNumber(value) {
  const raw = String(value ?? "").trim();
  if (!NUMBER_PATTERN.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

/** RFC-4180-style text parsing; cells stay plain strings and are never evaluated. */
export function parseCsv(input) {
  let source = String(input ?? "");
  if (source.startsWith("\uFEFF")) source = source.slice(1);
  if (source.includes("\u0000")) throw new Error("CSV contains a NUL byte");
  const records = [];
  let index = 0;
  let line = 1;
  while (index < source.length) {
    const recordLine = line;
    const fields = [];
    let atEnd = false;
    while (!atEnd) {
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
        if (!closed) throw new Error(`Line ${recordLine}: unclosed quoted field`);
        while (source[index] === " " || source[index] === "\t") index += 1;
        if (index < source.length && ![",", "\r", "\n"].includes(source[index])) {
          throw new Error(`Line ${recordLine}: characters after a closing quote`);
        }
      } else {
        while (index < source.length && ![",", "\r", "\n"].includes(source[index])) {
          if (source[index] === '"') throw new Error(`Line ${recordLine}: unexpected quote`);
          field += source[index];
          index += 1;
        }
      }
      fields.push(field);
      if (source[index] === ",") {
        index += 1;
        if (index >= source.length) {
          fields.push("");
          atEnd = true;
        }
      } else if (source[index] === "\r" || source[index] === "\n") {
        if (source[index] === "\r" && source[index + 1] === "\n") index += 2;
        else index += 1;
        line += 1;
        atEnd = true;
      } else {
        atEnd = true;
      }
    }
    if (fields.some((field) => field.trim() !== "")) records.push({ line: recordLine, fields });
  }
  return records;
}

function parseDatasetBuffer(buffer, { fileName, keyColumn = "" }) {
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
  if (buffer.length > MAX_FILE_BYTES) throw new Error(`numbers.csvTooLarge:${MAX_FILE_BYTES}`);
  let text;
  try {
    text = decoder.decode(buffer);
  } catch {
    throw new Error("numbers.csvEncoding");
  }
  let records;
  try {
    records = parseCsv(text);
  } catch {
    throw new Error("numbers.csvSyntax");
  }
  if (records.length < 2) throw new Error("numbers.csvEmpty");
  const headers = records[0].fields.map((field) => field.trim());
  if (!headers.length || headers.length > MAX_COLUMNS) throw new Error("numbers.csvColumns");
  if (headers.some((field) => !field || field.length > 100 || /[\r\n\t]/.test(field))) {
    throw new Error("numbers.csvHeader");
  }
  if (new Set(headers).size !== headers.length) throw new Error("numbers.csvDuplicateHeader");
  if (records.length - 1 > MAX_ROWS) throw new Error(`numbers.csvTooManyRows:${MAX_ROWS}`);
  const rows = [];
  for (const record of records.slice(1)) {
    if (record.fields.length !== headers.length) {
      throw new Error(`numbers.csvWidth:${record.line}:${headers.length}:${record.fields.length}`);
    }
    const values = Object.fromEntries(headers.map((header, i) => [header, record.fields[i].trim()]));
    rows.push({ line: record.line, values });
  }
  let selectedKey = headers.includes(keyColumn) ? keyColumn : "";
  if (!selectedKey) {
    selectedKey =
      headers.find((header) => /^id$/i.test(header) || /(?:^|_)id$/i.test(header) || /编号|标识/.test(header)) || "";
  }
  return { fileName, headers, keyColumn: selectedKey, rows, digest: sha256(buffer) };
}

function fingerprintRow(headers, row) {
  return JSON.stringify(headers.map((header) => String(row.values[header] ?? "").trim()));
}

export function inspectDataset(dataset) {
  const seen = new Map();
  const keptByKey = new Map();
  const duplicates = [];
  const conflicts = [];
  const uniqueRows = [];
  for (const row of dataset.rows) {
    const fingerprint = fingerprintRow(dataset.headers, row);
    if (seen.has(fingerprint)) {
      duplicates.push({
        line: row.line,
        keptLine: seen.get(fingerprint).line,
        key: dataset.keyColumn ? String(row.values[dataset.keyColumn] ?? "") : "",
      });
      continue;
    }
    seen.set(fingerprint, row);
    if (dataset.keyColumn) {
      const key = String(row.values[dataset.keyColumn] ?? "").trim();
      if (!key) {
        conflicts.push({ kind: "blank_key", key: "", line: row.line, keptLine: row.line });
        continue;
      }
      if (keptByKey.has(key)) {
        conflicts.push({ kind: "conflicting_key", key, line: row.line, keptLine: keptByKey.get(key).line });
        continue;
      }
      keptByKey.set(key, row);
    }
    uniqueRows.push(row);
  }
  return { uniqueRows, duplicates, conflicts };
}

function datasetMeta(dataset) {
  const checked = inspectDataset(dataset);
  return {
    ...dataset,
    rawRows: dataset.rows.length,
    uniqueRows: checked.uniqueRows.length,
    duplicates: checked.duplicates,
    conflicts: checked.conflicts,
  };
}

function datasetSummary(dataset) {
  const checked = inspectDataset(dataset);
  return {
    id: dataset.id,
    name: dataset.name,
    fileName: dataset.fileName,
    source: dataset.source,
    origin: dataset.origin,
    digest: dataset.digest,
    createdAt: dataset.createdAt,
    rawRows: dataset.rows.length,
    uniqueRows: checked.uniqueRows.length,
    duplicateCount: checked.duplicates.length,
    conflictCount: checked.conflicts.length,
  };
}

async function makePilotDataset() {
  let buffer;
  try {
    buffer = await fs.readFile(PILOT_CSV);
  } catch {
    throw new Error("numbers.pilotMissing");
  }
  const parsed = parseDatasetBuffer(buffer, { fileName: "seedling.csv", keyColumn: "pot_id" });
  return {
    id: PILOT_ID,
    name: "seedling.csv",
    source: "pilot",
    origin: "bundled://numbers/seedling.csv",
    createdAt: Date.now(),
    ...parsed,
  };
}

function makePilotCheck() {
  return {
    id: PILOT_CHECK_ID,
    datasetId: PILOT_ID,
    preset: "germination-relative-25",
    createdAt: Date.now(),
    groupBy: "treatment",
    reference: "control",
    comparison: "biostimulant",
    metric: {
      label: "",
      numerator: { column: "germinated_day7", op: "sum" },
      denominator: { column: "seeds_sown", op: "sum" },
      scale: 100,
      unit: "%",
    },
    exclusion: { column: "protocol_flag", equals: "contamination" },
    claim: { text: "", target: "relative_change", operator: ">", threshold: 25, unit: "%" },
    display: { decimals: 1 },
  };
}

function freshState() {
  return { version: DATA_VERSION, datasets: [], checks: [], runs: [], activeId: "" };
}

async function readState(ctx) {
  let stored;
  try {
    stored = await ctx.read(STATE_KEY, null);
  } catch {
    fail(ctx, "数值核对的本地留存无法读取；未覆盖原记录。", "The local numbers record could not be read; it was left intact.");
  }
  if (stored === null || stored === undefined) return freshState();
  if (
    !isRecord(stored) ||
    stored.version !== DATA_VERSION ||
    !Array.isArray(stored.datasets) ||
    !Array.isArray(stored.checks) ||
    !Array.isArray(stored.runs)
  ) {
    fail(ctx, "数值核对留存格式不受支持；未改动它。", "The stored numbers record has an unsupported format and was not changed.");
  }
  return stored;
}

async function ensurePilot(state, { restoreCheck = false } = {}) {
  let changed = false;
  if (!state.datasets.some((item) => item.id === PILOT_ID)) {
    state.datasets.push(await makePilotDataset());
    changed = true;
  }
  const hasPilotCheck = state.checks.some((item) => item.id === PILOT_CHECK_ID && item.datasetId === PILOT_ID);
  if (!hasPilotCheck && (restoreCheck || !state.checks.some((item) => item.datasetId === PILOT_ID))) {
    state.checks.push(makePilotCheck());
    changed = true;
  }
  if (!state.activeId || !state.datasets.some((item) => item.id === state.activeId)) {
    state.activeId = PILOT_ID;
    changed = true;
  }
  return changed;
}

function localizedCheck(spec, zh) {
  if (spec.preset === "germination-relative-25") {
    return zh
      ? { title: "相对萌发改善是否超过 25%？", metricLabel: "第 7 天萌发率", claimText: "相对萌发改善超过 25%" }
      : {
          title: "Is the relative germination improvement above 25%?",
          metricLabel: "Day-7 germination",
          claimText: "Relative germination improvement exceeds 25%",
        };
  }
  return {
    title: spec.title || (zh ? "未命名核对" : "Untitled check"),
    metricLabel: spec.metric?.label || (zh ? "比值" : "Ratio"),
    claimText: spec.claim?.text || "",
  };
}

function claimUnit(metric, target, zh) {
  if (target === "relative_change") return "%";
  if (target === "ratio") return zh ? "倍" : "ratio";
  if (target === "difference") {
    if (metric.unit === "%") return zh ? "个百分点" : "percentage points";
    return metric.unit;
  }
  return metric.unit;
}

function normalizeSpec(raw, ctx) {
  if (!isRecord(raw)) fail(ctx, "核对设置无效。", "The check definition is invalid.");
  const title = textValue(raw.title, 120);
  const groupBy = textValue(raw.groupBy, 100);
  const reference = textValue(raw.reference, 120);
  const comparison = textValue(raw.comparison, 120);
  const metric = isRecord(raw.metric) ? raw.metric : {};
  const numerator = isRecord(metric.numerator) ? metric.numerator : {};
  const denominator = isRecord(metric.denominator) ? metric.denominator : {};
  const claim = isRecord(raw.claim) ? raw.claim : {};
  const exclusion = isRecord(raw.exclusion) ? raw.exclusion : null;
  const display = isRecord(raw.display) ? raw.display : {};
  if (!title) fail(ctx, "请填写核对名称。", "Enter a check name.");
  if (!groupBy) fail(ctx, "请选择分组列。", "Choose a grouping column.");
  if (!reference || !comparison) fail(ctx, "请填写对照组和比较组的组值。", "Enter both reference and comparison group values.");
  if (reference === comparison) fail(ctx, "对照组与比较组不能相同。", "Reference and comparison groups must differ.");
  const numeratorOp = textValue(numerator.op, 30);
  const denominatorOp = textValue(denominator.op, 30);
  if (!NUMERATOR_OPS.has(numeratorOp) || !DENOMINATOR_OPS.has(denominatorOp)) {
    fail(ctx, "分子或分母的运算方式无效。", "The numerator or denominator operation is invalid.");
  }
  const numeratorColumn = textValue(numerator.column, 100);
  const denominatorColumn = textValue(denominator.column, 100);
  if (numeratorOp !== "count_rows" && !numeratorColumn) fail(ctx, "请选择分子列。", "Choose a numerator column.");
  if (denominatorOp !== "count_rows" && !denominatorColumn) fail(ctx, "请选择分母列。", "Choose a denominator column.");
  const scale = Number(metric.scale);
  if (!finite(scale) || scale <= 0 || scale > 1e12) fail(ctx, "缩放系数必须为不大于 10 的正数。", "Scale must be positive and no greater than 10 to the power of 12.");
  const unit = textValue(metric.unit, 30) || (ctx?.zh === false ? "unitless" : "无量纲");
  const label = textValue(metric.label, 80) || `${numeratorColumn || "rows"} / ${denominatorColumn || "rows"}`;
  const target = textValue(claim.target, 40);
  const operator = textValue(claim.operator, 8);
  if (!TARGETS.has(target)) fail(ctx, "请选择阈值比较对象。", "Choose which derived value to compare with the threshold.");
  if (!OPERATORS.has(operator)) fail(ctx, "请选择有效的比较符号。", "Choose a valid comparison operator.");
  const threshold = Number(claim.threshold);
  if (!finite(threshold)) fail(ctx, "阈值必须是有限数值。", "The threshold must be a finite number.");
  const statement = textValue(claim.text, 240);
  if (!statement) fail(ctx, "请写下要核对的声明或判断；系统不会自动改写它。", "Enter the statement or expectation to check; it is never edited automatically.");
  const decimals = Math.max(0, Math.min(8, Number.isInteger(Number(display.decimals)) ? Number(display.decimals) : 2));
  let exclusionSpec = null;
  if (exclusion) {
    const column = textValue(exclusion.column, 100);
    const equals = textValue(exclusion.equals, 160);
    if (column || equals) {
      if (!column || !equals) fail(ctx, "敏感性排除规则需同时给出列名和值。", "A sensitivity exclusion needs both a column and a value.");
      exclusionSpec = { column, equals };
    }
  }
  return {
    title,
    groupBy,
    reference,
    comparison,
    metric: {
      label,
      numerator: { column: numeratorOp === "count_rows" ? "" : numeratorColumn, op: numeratorOp },
      denominator: { column: denominatorOp === "count_rows" ? "" : denominatorColumn, op: denominatorOp },
      scale,
      unit,
    },
    exclusion: exclusionSpec,
    claim: { text: statement, target, operator, threshold, unit: claimUnit({ unit }, target, ctx?.zh !== false) },
    display: { decimals },
  };
}

function validateSpecColumns(spec, dataset, ctx) {
  const columns = new Set(dataset.headers);
  const ensure = (column, zh, en) => {
    if (column && !columns.has(column)) fail(ctx, zh, en);
  };
  ensure(spec.groupBy, "分组列不在当前 CSV 中。", "The grouping column is not in this CSV.");
  ensure(spec.metric.numerator.column, "分子列不在当前 CSV 中。", "The numerator column is not in this CSV.");
  ensure(spec.metric.denominator.column, "分母列不在当前 CSV 中。", "The denominator column is not in this CSV.");
  if (spec.exclusion) ensure(spec.exclusion.column, "敏感性排除列不在当前 CSV 中。", "The sensitivity exclusion column is not in this CSV.");
}

function describeOperand(operand, zh) {
  const names = {
    sum: zh ? "全部数值求和" : "sum all values (strict)",
    sum_valid: zh ? "可用数值求和（跳过缺失）" : "sum available values (skip missing)",
    count_rows: zh ? "计数：行数" : "count: rows",
    count_nonempty: zh ? "计数：非空单元格" : "count: non-empty cells",
    count_valid: zh ? "计数：有效数值个数" : "count: valid numeric values",
  };
  return operand.op === "count_rows" ? names[operand.op] : `${names[operand.op]} · ${operand.column}`;
}

function rowRef(row, dataset, raw) {
  return {
    line: row.line,
    key: dataset.keyColumn ? String(row.values[dataset.keyColumn] ?? "") : "",
    raw: String(raw ?? ""),
  };
}

function evaluateOperand(rows, operand, dataset) {
  const refs = [];
  const missing = [];
  const invalid = [];
  let sum = 0;
  let count = 0;
  if (operand.op === "count_rows") {
    return {
      ok: true,
      value: rows.length,
      refs: rows.map((row) => ({ ...rowRef(row, dataset, "1"), numeric: 1, status: "used" })),
      missing: [],
      invalid: [],
    };
  }
  for (const row of rows) {
    const raw = row.values[operand.column] ?? "";
    const ref = rowRef(row, dataset, raw);
    if (operand.op === "count_nonempty") {
      if (isMissingText(raw)) missing.push({ ...ref, status: "missing" });
      else {
        count += 1;
        refs.push({ ...ref, numeric: 1, status: "used" });
      }
      continue;
    }
    if (isMissingText(raw)) {
      missing.push({ ...ref, status: "missing" });
      continue;
    }
    const numeric = parseNumber(raw);
    if (numeric === null) {
      invalid.push({ ...ref, status: "invalid" });
      continue;
    }
    if (operand.op === "count_valid") count += 1;
    else {
      sum += numeric;
      count += 1;
    }
    refs.push({ ...ref, numeric, status: "used" });
  }
  const allowsMissing = operand.op === "sum_valid" || operand.op === "count_valid" || operand.op === "count_nonempty";
  const ok = invalid.length === 0 && (allowsMissing || missing.length === 0);
  const value = operand.op === "count_nonempty" || operand.op === "count_valid" ? count : sum;
  return { ok, value: ok ? value : null, refs, missing, invalid };
}

function evaluateMetricGroup(rows, spec, dataset) {
  const { numerator, denominator, scale, unit } = spec.metric;
  const num = evaluateOperand(rows, numerator, dataset);
  const den = evaluateOperand(rows, denominator, dataset);
  const reasons = [];
  if (rows.length === 0) reasons.push("no_group_rows");
  if (!num.ok) {
    if (num.invalid.length) reasons.push("invalid_numerator");
    if (num.missing.length) reasons.push("missing_numerator");
  }
  if (!den.ok) {
    if (den.invalid.length) reasons.push("invalid_denominator");
    if (den.missing.length) reasons.push("missing_denominator");
  }
  if (den.ok && den.value === 0) reasons.push("zero_denominator");
  const available = reasons.length === 0 && num.ok && den.ok && den.value !== 0;
  return {
    available,
    reasons,
    raw: available ? (num.value / den.value) * scale : null,
    numerator: {
      op: numerator.op,
      column: numerator.column,
      description: describeOperand(numerator, false),
      descriptionZh: describeOperand(numerator, true),
      value: num.value,
      ok: num.ok,
      rows: num.refs,
      missing: num.missing,
      invalid: num.invalid,
    },
    denominator: {
      op: denominator.op,
      column: denominator.column,
      description: describeOperand(denominator, false),
      descriptionZh: describeOperand(denominator, true),
      value: den.value,
      ok: den.ok,
      rows: den.refs,
      missing: den.missing,
      invalid: den.invalid,
    },
    scale,
    unit,
    rows: rows.length,
  };
}

function targetRaw(result, target) {
  if (target === "reference_value") return result.reference.available ? result.reference.raw : null;
  if (target === "comparison_value") return result.comparison.available ? result.comparison.raw : null;
  if (target === "difference") return result.differenceRaw;
  if (target === "relative_change") return result.relativeRaw;
  if (target === "ratio") return result.ratioRaw;
  return null;
}

function compareThreshold(value, operator, threshold) {
  if (operator === ">") return value > threshold;
  if (operator === ">=") return value >= threshold;
  if (operator === "<") return value < threshold;
  if (operator === "<=") return value <= threshold;
  if (operator === "==") return value === threshold;
  if (operator === "!=") return value !== threshold;
  return false;
}

function deriveScope(rows, spec, dataset, zh) {
  const referenceRows = rows.filter((row) => row.values[spec.groupBy] === spec.reference);
  const comparisonRows = rows.filter((row) => row.values[spec.groupBy] === spec.comparison);
  const ignoredRows = rows
    .filter((row) => !referenceRows.includes(row) && !comparisonRows.includes(row))
    .map((row) => ({
      line: row.line,
      key: dataset.keyColumn ? row.values[dataset.keyColumn] ?? "" : "",
      value: row.values[spec.groupBy] ?? "",
    }));
  const reference = evaluateMetricGroup(referenceRows, spec, dataset);
  const comparison = evaluateMetricGroup(comparisonRows, spec, dataset);
  const both = reference.available && comparison.available;
  const differenceRaw = both ? comparison.raw - reference.raw : null;
  const relativeRaw = both && reference.raw !== 0 ? (differenceRaw / reference.raw) * 100 : null;
  const ratioRaw = both && reference.raw !== 0 ? comparison.raw / reference.raw : null;
  const result = { reference, comparison, ignoredRows, differenceRaw, relativeRaw, ratioRaw };
  const valueRaw = targetRaw(result, spec.claim.target);
  const unit = claimUnit(spec.metric, spec.claim.target, zh);
  const status = !finite(valueRaw)
    ? "unavailable"
    : compareThreshold(valueRaw, spec.claim.operator, spec.claim.threshold)
      ? "matched"
      : "mismatch";
  return {
    scopeRows: rows.length,
    result,
    claim: {
      target: spec.claim.target,
      operator: spec.claim.operator,
      threshold: spec.claim.threshold,
      unit,
      valueRaw: finite(valueRaw) ? valueRaw : null,
      status,
      unroundedComparison: status === "unavailable" ? null : status === "matched",
    },
  };
}

function canonicalChecks(specs) {
  return sha256(
    JSON.stringify(
      [...specs]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((spec) => ({
          id: spec.id,
          preset: spec.preset || "",
          groupBy: spec.groupBy,
          reference: spec.reference,
          comparison: spec.comparison,
          metric: spec.metric,
          exclusion: spec.exclusion,
          claim: spec.claim,
          display: spec.display,
        })),
    ),
  );
}

function computeRun(dataset, checks, zh) {
  const checked = inspectDataset(dataset);
  if (checked.conflicts.length) throw new Error("numbers.conflictingKeys");
  const rows = checked.uniqueRows;
  const results = [];
  for (const spec of checks) {
    const words = localizedCheck(spec, zh);
    const primary = deriveScope(rows, spec, dataset, zh);
    let sensitivity = null;
    let excludedRows = [];
    if (spec.exclusion) {
      excludedRows = rows
        .filter((row) => row.values[spec.exclusion.column] === spec.exclusion.equals)
        .map((row) => ({
          line: row.line,
          key: dataset.keyColumn ? row.values[dataset.keyColumn] ?? "" : "",
          value: row.values[spec.exclusion.column] ?? "",
        }));
      const remaining = rows.filter((row) => row.values[spec.exclusion.column] !== spec.exclusion.equals);
      sensitivity = deriveScope(remaining, spec, dataset, zh);
    }
    results.push({
      checkId: spec.id,
      preset: spec.preset || "",
      title: words.title,
      metricLabel: words.metricLabel,
      claimText: words.claimText,
      metricUnit: spec.metric.unit,
      scale: spec.metric.scale,
      decimals: spec.display.decimals,
      numerator: spec.metric.numerator,
      denominator: spec.metric.denominator,
      groupBy: spec.groupBy,
      reference: spec.reference,
      comparison: spec.comparison,
      exclusion: spec.exclusion,
      excludedRows,
      primary,
      sensitivity,
    });
  }
  return {
    id: `run_${randomUUID()}`,
    at: Date.now(),
    version: 1,
    dataset: {
      id: dataset.id,
      name: dataset.name,
      fileName: dataset.fileName,
      source: dataset.source,
      origin: dataset.origin,
      digest: dataset.digest,
      createdAt: dataset.createdAt,
      keyColumn: dataset.keyColumn,
      headers: dataset.headers,
    },
    dataChecks: {
      rawRows: dataset.rows.length,
      duplicateRows: checked.duplicates,
      duplicateCount: checked.duplicates.length,
      uniqueRows: rows.length,
      conflicts: checked.conflicts,
    },
    checksDigest: canonicalChecks(checks),
    checks: results,
    roundingRule: "compare-unrounded-display-rounded",
  };
}

function latestRunFor(state, datasetId) {
  const list = state.runs.filter((run) => run.dataset?.id === datasetId);
  return list.length ? list[list.length - 1] : null;
}

function summarizeRun(run, zh) {
  return {
    id: run.id,
    at: run.at,
    datasetId: run.dataset.id,
    datasetName: run.dataset.name,
    digest: run.dataset.digest,
    rawRows: run.dataChecks.rawRows,
    uniqueRows: run.dataChecks.uniqueRows,
    duplicateCount: run.dataChecks.duplicateCount,
    checkCount: run.checks.length,
    firstTitle: run.checks[0]?.title || (zh ? "无核对" : "No checks"),
  };
}

function viewState(state, ctx, latestOverride = null) {
  const zh = ctx?.zh !== false;
  const active = state.datasets.find((item) => item.id === state.activeId) || state.datasets[0] || null;
  const activeId = active?.id || "";
  const currentChecks = state.checks.filter((item) => item.datasetId === activeId);
  const latest = latestOverride || (active ? latestRunFor(state, activeId) : null);
  return {
    dataset: active ? datasetMeta(active) : null,
    datasets: state.datasets.map(datasetSummary),
    checks: currentChecks.map((spec) => ({
      id: spec.id,
      preset: spec.preset || "",
      createdAt: spec.createdAt,
      ...localizedCheck(spec, zh),
      summary: {
        groupBy: spec.groupBy,
        reference: spec.reference,
        comparison: spec.comparison,
        metric: spec.metric,
        exclusion: spec.exclusion,
        claim: spec.claim,
        display: spec.display,
      },
    })),
    latestRun: latest,
    isStale: Boolean(
      active &&
      latest &&
      (latest.dataset.digest !== active.digest ||
        latest.checksDigest !== canonicalChecks(currentChecks)),
    ),
    runSummaries: state.runs.slice(-MAX_RUNS).reverse().map((run) => summarizeRun(run, zh)),
  };
}

function errorText(error, ctx) {
  const raw = error?.message || String(error);
  if (!raw.startsWith("numbers.")) return raw;
  const [key, ...args] = raw.replace(/^numbers\./, "").split(":");
  const zh = ctx?.zh !== false;
  const messages = {
    csvEmpty: ["CSV 没有表头和数据行。", "The CSV has no header and data row."],
    csvEncoding: ["CSV 不是有效的 UTF-8 文本。", "The CSV is not valid UTF-8 text."],
    csvSyntax: ["CSV 引号或行结构不完整；未导入或猜测数据。", "The CSV quoting or line structure is incomplete; nothing was imported or guessed."],
    csvColumns: [`CSV 列数必须在 1 到 ${MAX_COLUMNS} 之间。`, `The CSV must have 1 to ${MAX_COLUMNS} columns.`],
    csvHeader: ["CSV 表头含空列名、过长名称或控制字符。", "The CSV header has an empty, overly long, or control-character column name."],
    csvDuplicateHeader: ["CSV 表头存在重名列，无法安全对应各行。", "The CSV has duplicate column names and cannot be mapped safely."],
    csvTooLarge: [`CSV 超过 ${args[0]} 字节上限；未读取为核对数据。`, `The CSV exceeds the ${args[0]} byte limit and was not loaded.`],
    csvTooManyRows: [`CSV 超过 ${args[0]} 条数据行上限；未截断导入。`, `The CSV exceeds the ${args[0]} data-row limit and was not truncated.`],
    csvWidth: ["CSV 某行的列数与表头不一致；未猜测缺失列。", "A CSV row does not match the header width; missing columns are never guessed."],
    conflictingKeys: ["同一标识对应不同记录。请先修正源 CSV；本页不会替你选择其一。", "Different rows share one identifier. Fix the source CSV first; this page will not choose between them."],
    pilotMissing: ["内置虚构幼苗试点文件缺失。", "The bundled fictional seedling CSV is missing."],
    invalidContext: ["当前环境不支持数值核对的本地安全存储。", "This environment does not provide safe local storage for numeric checks."],
  };
  const entry = messages[key];
  if (key === "csvWidth") {
    const [line, expected, actual] = args;
    return zh
      ? `CSV 第 ${line} 行有 ${actual} 列，表头要求 ${expected} 列；未导入，也未猜测缺失值。`
      : `CSV line ${line} has ${actual} fields; the header requires ${expected}. Nothing was imported or guessed.`;
  }
  return entry ? entry[zh ? 0 : 1] : raw;
}

async function wrappedHandle(action, payload, ctx) {
  if (!isRecord(ctx) || typeof ctx.read !== "function" || typeof ctx.write !== "function") {
    throw new Error("numbers.invalidContext");
  }
  const safePayload = isRecord(payload) ? payload : {};
  const zh = ctx.zh !== false;
  let state = await readState(ctx);
  const seeded = await ensurePilot(state);

  if (action === "numbers.get") {
    if (seeded) await ctx.write(STATE_KEY, state);
    return viewState(state, ctx);
  }
  if (action === "numbers.loadPilot") {
    await ensurePilot(state, { restoreCheck: true });
    state.activeId = PILOT_ID;
    if (typeof ctx.assertCurrent === "function") await ctx.assertCurrent();
    await ctx.write(STATE_KEY, state);
    return viewState(state, ctx);
  }
  if (action === "numbers.importCsv") {
    let relative = textValue(safePayload.path, 4096);
    if (!relative) {
      if (typeof ctx.pick !== "function") fail(ctx, "当前环境不支持选择 CSV。", "This environment cannot choose a CSV file.");
      relative = await ctx.pick(zh ? "选择用于数值核对的 CSV" : "Choose a CSV for numeric checking", ["csv"]);
      if (!relative) return { cancelled: true, state: viewState(state, ctx) };
    }
    if (typeof ctx.file !== "function") fail(ctx, "当前环境不能安全读取项目内 CSV。", "This environment cannot safely read a project CSV.");
    let absolute;
    try {
      absolute = await ctx.file(relative);
    } catch {
      fail(ctx, "所选 CSV 不在当前项目中、不是普通文件或已不可读。", "The selected CSV is not a readable regular file inside the current project.");
    }
    let buffer;
    try {
      const stat = await fs.stat(absolute);
      if (!stat.isFile()) fail(ctx, "所选路径不是普通 CSV 文件。", "The selected path is not a regular CSV file.");
      if (stat.size > MAX_FILE_BYTES) throw new Error(`numbers.csvTooLarge:${MAX_FILE_BYTES}`);
      buffer = await fs.readFile(absolute);
    } catch (error) {
      if (error?.message?.startsWith("numbers.") || !error?.message?.startsWith("ENOENT")) throw error;
      fail(ctx, "无法读取所选 CSV；未改动任何既有核对。", "The selected CSV could not be read; existing checks were left intact.");
    }
    if (typeof ctx.assertCurrent === "function") await ctx.assertCurrent();
    let parsed;
    try {
      parsed = parseDatasetBuffer(buffer, { fileName: path.basename(relative), keyColumn: textValue(safePayload.keyColumn, 100) });
    } catch (error) {
      throw new Error(errorText(error, ctx));
    }
    state = await readState(ctx);
    await ensurePilot(state);
    const id = `d_${parsed.digest.slice(0, 16)}`;
    const existing = state.datasets.find((item) => item.id === id && item.digest === parsed.digest);
    if (existing) {
      existing.fileName = path.basename(relative);
      existing.origin = relative;
      state.activeId = existing.id;
    } else {
      state.datasets.push({ id, name: path.basename(relative), source: "project", origin: relative, createdAt: Date.now(), ...parsed });
      state.activeId = id;
    }
    await ctx.write(STATE_KEY, state);
    return { cancelled: false, state: viewState(state, ctx) };
  }
  if (action === "numbers.setDataset") {
    const id = textValue(safePayload.id, 100);
    if (!state.datasets.some((item) => item.id === id)) fail(ctx, "找不到所选数据快照；请重新导入。", "The selected dataset snapshot was not found; import it again.");
    state.activeId = id;
    if (typeof ctx.assertCurrent === "function") await ctx.assertCurrent();
    await ctx.write(STATE_KEY, state);
    return viewState(state, ctx);
  }
  if (action === "numbers.addCheck") {
    const dataset = state.datasets.find((item) => item.id === state.activeId);
    if (!dataset) fail(ctx, "请先导入 CSV 或打开离线试点。", "Import a CSV or open the offline pilot first.");
    const spec = normalizeSpec(safePayload.spec, ctx);
    validateSpecColumns(spec, dataset, ctx);
    if (state.checks.filter((item) => item.datasetId === dataset.id).length >= MAX_CHECKS) {
      fail(ctx, "该数据的自定义核对已达到上限；请先移除不用的项目。", "This dataset has reached the check limit; remove an unused check first.");
    }
    const check = { id: `check_${randomUUID()}`, datasetId: dataset.id, createdAt: Date.now(), ...spec };
    state.checks.push(check);
    if (typeof ctx.assertCurrent === "function") await ctx.assertCurrent();
    await ctx.write(STATE_KEY, state);
    return { checkId: check.id, state: viewState(state, ctx) };
  }
  if (action === "numbers.removeCheck") {
    const id = textValue(safePayload.id, 120);
    if (!state.checks.some((item) => item.id === id)) fail(ctx, "找不到要移除的核对项目；留存历史不会被删除。", "The check was not found; saved run history is kept.");
    state.checks = state.checks.filter((item) => item.id !== id);
    if (typeof ctx.assertCurrent === "function") await ctx.assertCurrent();
    await ctx.write(STATE_KEY, state);
    return viewState(state, ctx);
  }
  if (action === "numbers.recompute") {
    const dataset = state.datasets.find((item) => item.id === state.activeId);
    if (!dataset) fail(ctx, "请先导入 CSV 或打开离线试点。", "Import a CSV or open the offline pilot first.");
    const checks = state.checks.filter((item) => item.datasetId === dataset.id);
    if (!checks.length) fail(ctx, "当前数据没有核对项目。请先恢复试点或添加自定义核对。", "This dataset has no checks. Open the pilot or add a custom check first.");
    for (const spec of checks) validateSpecColumns(spec, dataset, ctx);
    if (typeof ctx.assertCurrent === "function") await ctx.assertCurrent();
    let run;
    try {
      run = computeRun(dataset, checks, zh);
    } catch (error) {
      if (error?.message?.startsWith("numbers.")) throw error;
      throw new Error("numbers.conflictingKeys");
    }
    state.runs.push(run);
    if (state.runs.length > MAX_RUNS) state.runs = state.runs.slice(-MAX_RUNS);
    await ctx.write(STATE_KEY, state);
    return { run, state: viewState(state, ctx, run) };
  }
  if (action === "numbers.getRun") {
    const id = textValue(safePayload.id, 120);
    const run = state.runs.find((item) => item.id === id);
    if (!run) fail(ctx, "留存中找不到这次复算。", "That run was not found in the retained history.");
    return { run };
  }
  if (action === "numbers.draft" || action === "numbers.export") {
    const id = textValue(safePayload.runId, 120);
    const run = id ? state.runs.find((item) => item.id === id) : latestRunFor(state, state.activeId);
    if (!run) fail(ctx, "尚无可导出的复算记录，请先重新复算。", "There is no run to export yet. Recompute first.");
    const text = renderMarkdown(run, ctx);
    if (action === "numbers.draft") return { text, runId: run.id };
    if (typeof ctx.save !== "function") fail(ctx, "当前环境不支持导出文件。", "This environment cannot export a file.");
    const stamp = new Date(run.at).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z").replace("T", "-");
    const saved = await ctx.save(`scinexus-numbers-${stamp}.md`, text);
    return { saved: saved || null, text, runId: run.id };
  }
  fail(ctx, "未知的数值核对操作。", "Unknown numbers action.");
}

function escapeMarkdown(value) {
  return String(value ?? "").replaceAll("\\", "\\\\").replaceAll("|", "\\|").replace(/\r?\n/g, " ");
}

function fixed(value, decimals) {
  if (!finite(value)) return "";
  const output = value.toFixed(decimals);
  return /^-0(?:\.0+)?$/.test(output) ? output.slice(1) : output;
}

function countValue(value, displayDecimals) {
  if (!finite(value)) return "—";
  return fixed(value, Number.isInteger(value) ? 0 : Math.min(6, Math.max(displayDecimals, 3)));
}

function signed(value, decimals) {
  const output = fixed(value, decimals);
  if (!output || value === 0) return output;
  return value > 0 ? `+${output}` : output;
}

function latexUnit(unit) {
  if (unit === "%") return "\\%";
  if (/^[A-Za-z]+$/.test(unit)) return `\\ \\mathrm{${unit}}`;
  if (/^[A-Za-z0-9/·._-]+$/.test(unit)) return `\\ \\mathrm{${unit.replace("_", "\\_")}}`;
  return `\\ ${escapeMarkdown(unit)}`;
}

function mathValue(value, decimals, unit = "", signedValue = false) {
  if (!finite(value)) return "—";
  const number = signedValue ? signed(value, decimals) : fixed(value, decimals);
  return `$${number}${unit ? latexUnit(unit) : ""}$`;
}

function operatorWords(operator, zh) {
  if (zh) {
    return { ">": "大于", ">=": "大于或等于", "<": "小于", "<=": "小于或等于", "==": "等于", "!=": "不等于" }[operator] || operator;
  }
  return { ">": "greater than", ">=": "at least", "<": "less than", "<=": "at most", "==": "equal to", "!=": "not equal to" }[operator] || operator;
}

function renderScopeMarkdown(scopeName, scopeData, result, zh) {
  const { result: derived, claim } = scopeData;
  const d = result.decimals;
  const ref = derived.reference;
  const cmp = derived.comparison;
  const metric = result.metricUnit;
  const lines = [`#### ${scopeName}`, ""];
  if (derived.differenceRaw === null || ref.raw === null || cmp.raw === null) {
    lines.push(zh ? "本口径无法给出完整复算值；请查看输入定位中的缺失或无效行，不推定分母。" : "This scope cannot produce a complete recomputation; see missing or invalid input locations. No denominator was inferred.");
  } else {
    const unit = metric === "%" ? "%" : metric;
    lines.push(zh ? "| 组别 | 分子 | 分母 | 复算值 |" : "| Group | Numerator | Denominator | Recomputed value |");
    lines.push("| --- | --- | --- | --- |");
    lines.push(zh
      ? `| 参考组 ${escapeMarkdown(result.reference)} | ${countValue(ref.numerator.value, d)} | ${countValue(ref.denominator.value, d)} | ${mathValue(ref.raw, d, unit)} |`
      : `| Reference: ${escapeMarkdown(result.reference)} | ${countValue(ref.numerator.value, d)} | ${countValue(ref.denominator.value, d)} | ${mathValue(ref.raw, d, unit)} |`);
    lines.push(zh
      ? `| 比较组 ${escapeMarkdown(result.comparison)} | ${countValue(cmp.numerator.value, d)} | ${countValue(cmp.denominator.value, d)} | ${mathValue(cmp.raw, d, unit)} |`
      : `| Comparison: ${escapeMarkdown(result.comparison)} | ${countValue(cmp.numerator.value, d)} | ${countValue(cmp.denominator.value, d)} | ${mathValue(cmp.raw, d, unit)} |`);
    lines.push("");
    const diffCell = metric === "%"
      ? `${mathValue(derived.differenceRaw, d, "", true)} ${zh ? "个百分点" : "percentage points"}`
      : mathValue(derived.differenceRaw, d, unit, true);
    const rel = derived.relativeRaw === null ? (zh ? "未定义（参考组为 0）" : "undefined (zero reference)") : mathValue(derived.relativeRaw, d, "%", true);
    const ratio = derived.ratioRaw === null ? (zh ? "未定义（参考组为 0）" : "undefined (zero reference)") : mathValue(derived.ratioRaw, d, "");
    lines.push(zh ? `绝对差：${diffCell}；相对变化：${rel}；比值：${ratio}。` : `Absolute difference: ${diffCell}; relative change: ${rel}; ratio: ${ratio}.`);
  }
  lines.push("");
  lines.push(zh ? "复算过程（判定使用未舍入值）：" : "Recomputation (verdict uses unrounded values):");
  const opText = (op) => describeOperand(op, zh);
  lines.push(zh
    ? `1. 参考组 ${escapeMarkdown(result.reference)}：分子 ${opText(result.numerator)}；分母 ${opText(result.denominator)}。`
    : `1. Reference ${escapeMarkdown(result.reference)}: numerator ${opText(result.numerator)}; denominator ${opText(result.denominator)}.`);
  lines.push(zh
    ? `2. 比较组 ${escapeMarkdown(result.comparison)}：使用相同的分子、分母与缩放倍数 ${fixed(result.scale, 4)}，指标单位 ${metric === "%" ? "\\%" : escapeMarkdown(metric)}；显示保留 ${d} 位小数，判定不使用显示舍入。`
    : `2. Comparison ${escapeMarkdown(result.comparison)}: same numerator, denominator, and scale factor ${fixed(result.scale, 4)}, outcome unit ${metric === "%" ? "%" : escapeMarkdown(metric)}; display uses ${d} decimal place(s), never for the verdict.`);
  const missingRows = [];
  const seen = new Set();
  for (const group of [ref, cmp]) {
    for (const part of [group.numerator, group.denominator]) {
      for (const row of [...part.missing, ...part.invalid]) {
        const key = `${row.line}:${row.raw}`;
        if (seen.has(key)) continue;
        seen.add(key);
        missingRows.push(row);
      }
    }
  }
  if (missingRows.length) {
    lines.push("");
    for (const row of missingRows) {
      lines.push(zh
        ? `- 行 ${row.line}${row.key ? `（${escapeMarkdown(row.key)}）` : ""}为${row.status === "invalid" ? "无效数值" : "缺失/空白"}；按所选运算处理，行仍留在数据快照中，不当作 0，也不从其他指标中删除。`
        : `- Line ${row.line}${row.key ? ` (${escapeMarkdown(row.key)})` : ""} is ${row.status === "invalid" ? "invalid" : "missing/blank"}; handled by the chosen operation. The row stays in the snapshot, is never treated as zero, and is not removed from other outcomes.`);
    }
  }
  lines.push("");
  const claimUnitText = claim.target === "ratio" ? "" : claim.unit;
  const decisionDigits = Math.max(d, 4);
  const claimValue = claim.valueRaw === null ? "—" : mathValue(claim.valueRaw, decisionDigits, claimUnitText);
  const thresholdValue = mathValue(claim.threshold, d, claimUnitText);
  const verdict = claim.status === "matched" ? (zh ? "数值上一致" : "Numerically consistent") : claim.status === "mismatch" ? (zh ? "与声明不符" : "Inconsistent with the statement") : (zh ? "无法判定" : "Undetermined");
  lines.push(zh
    ? `**声明比较：** 原文“${escapeMarkdown(result.claimText)}”｜程序按未舍入值比较：${claimValue} ${operatorWords(claim.operator, true)} 阈值 ${thresholdValue}（仅展示到 ${decisionDigits} 位）｜判定：**${verdict}**。原声明未被修改。`
    : `**Claim comparison:** “${escapeMarkdown(result.claimText)}” | compared by the program on unrounded values: ${claimValue} ${operatorWords(claim.operator, false)} threshold ${thresholdValue} (displayed to ${decisionDigits} places only) | verdict: **${verdict}**. The original statement is left unchanged.`);
  lines.push("");
  lines.push(zh ? "输入行定位（按行号可回查原始快照）：" : "Input row locations (use line numbers to revisit the raw snapshot):");
  for (const [label, group] of [[zh ? `参考组 ${result.reference}` : `Reference ${result.reference}`, ref], [zh ? `比较组 ${result.comparison}` : `Comparison ${result.comparison}`, cmp]]) {
    const refs = new Map();
    for (const part of [group.numerator, group.denominator]) {
      for (const row of [...part.rows, ...part.missing, ...part.invalid]) {
        const existing = refs.get(row.line) || { line: row.line, key: row.key, values: [] };
        existing.values.push(row.raw || "∅");
        refs.set(row.line, existing);
      }
    }
    lines.push(zh
      ? `- ${label}（${group.rows} 行）：${[...refs.values()].map((row) => `行${row.line}${row.key ? ` ${escapeMarkdown(row.key)}` : ""}（${escapeMarkdown(row.values.join(" → "))}）`).join("；")}`
      : `- ${label} (${group.rows} rows): ${[...refs.values()].map((row) => `L${row.line}${row.key ? ` ${escapeMarkdown(row.key)}` : ""} (${escapeMarkdown(row.values.join(" → "))})`).join("; ")}`);
  }
  lines.push("");
  return lines;
}

function renderMarkdown(run, ctx) {
  const zh = ctx?.zh !== false;
  const lines = [
    `# ${zh ? "数值复算留存" : "Retained numeric recomputation"} · ${escapeMarkdown(run.dataset.name)}`,
    "",
    `- ${zh ? "记录时间" : "Recorded"}: ${new Date(run.at).toISOString()}`,
    `- ${zh ? "复算记录 ID" : "Run ID"}: \`${run.id}\``,
    `- ${zh ? "数据快照 SHA-256" : "Dataset snapshot SHA-256"}: \`${run.dataset.digest}\``,
    `- ${zh ? "数据来源" : "Dataset origin"}: ${run.dataset.source === "pilot" ? (zh ? "内置虚构离线试点（非真实实验）" : "Bundled fictional offline pilot (not real experimental data)") : `\`${escapeMarkdown(run.dataset.origin)}\``}`,
    "",
    zh ? "> 本页只做本地描述性数值复算，不改写原文、不调用模型、不证明因果或显著性。判定使用未舍入值，显示四舍五入。" : "> Descriptive local recomputation only. Original wording is not edited, no model is called, and no causal or significance claim is established. Verdicts use unrounded values; displays are rounded.",
    "",
    `## ${zh ? "输入与去重" : "Input and deduplication"}`,
    "",
    zh ? `- 原始有数据行：${run.dataChecks.rawRows}；精确重复行：${run.dataChecks.duplicateCount}；去重后观测：${run.dataChecks.uniqueRows}。` : `- Raw data rows: ${run.dataChecks.rawRows}; exact duplicates: ${run.dataChecks.duplicateCount}; unique observations: ${run.dataChecks.uniqueRows}.`,
  ];
  if (run.dataChecks.duplicateRows.length) {
    lines.push(zh
      ? `- 重复定位：${run.dataChecks.duplicateRows.map((row) => `行${row.line}${row.key ? `（${escapeMarkdown(row.key)}）` : ""} 与行${row.keptLine}完全相同，保留首次记录`).join("；")}。`
      : `- Duplicate locations: ${run.dataChecks.duplicateRows.map((row) => `L${row.line}${row.key ? ` (${escapeMarkdown(row.key)})` : ""} duplicates L${row.keptLine}; first retained`).join("; ")}.`);
  }
  if (run.dataset.keyColumn) {
    lines.push(zh ? `- 观测标识列：\`${escapeMarkdown(run.dataset.keyColumn)}\`；相同标识但内容不同会阻止复算，不会擅选其一。` : `- Observation identifier: \`${escapeMarkdown(run.dataset.keyColumn)}\`; conflicting content under one identifier blocks recomputation rather than choosing a row.`);
  }
  lines.push("");
  for (const result of run.checks) {
    lines.push(`## ${escapeMarkdown(result.title)}`, "");
    lines.push(zh ? `**原声明或待核判断：** “${escapeMarkdown(result.claimText)}”（原文保留，不自动改写。）` : `**Original statement or expectation:** “${escapeMarkdown(result.claimText)}” (kept verbatim; never auto-edited.)`);
    lines.push("");
    lines.push(zh ? `分组列 \`${escapeMarkdown(result.groupBy)}\`；比较 \`${escapeMarkdown(result.comparison)}\` − \`${escapeMarkdown(result.reference)}\`；单位 \`${escapeMarkdown(result.metricUnit)}\`；显示 ${result.decimals} 位。` : `Grouped by \`${escapeMarkdown(result.groupBy)}\`; comparing \`${escapeMarkdown(result.comparison)}\` − \`${escapeMarkdown(result.reference)}\`; unit \`${escapeMarkdown(result.metricUnit)}\`; ${result.decimals} display place(s).`);
    lines.push("");
    if (result.exclusion) {
      lines.push(zh
        ? `敏感性规则：仅在敏感性分析中排除 \`${escapeMarkdown(result.exclusion.column)} = ${escapeMarkdown(result.exclusion.equals)}\`，命中 ${result.excludedRows.length} 行${result.excludedRows.length ? `（${result.excludedRows.map((row) => `行${row.line}${row.key ? ` ${escapeMarkdown(row.key)}` : ""}`).join("、")}）` : ""}；主分析继续保留。`
        : `Sensitivity rule: exclude only \`${escapeMarkdown(result.exclusion.column)} = ${escapeMarkdown(result.exclusion.equals)}\` in the sensitivity scope; ${result.excludedRows.length} matched row(s)${result.excludedRows.length ? ` (${result.excludedRows.map((row) => `L${row.line}${row.key ? ` ${escapeMarkdown(row.key)}` : ""}`).join(", ")})` : ""} stay in the primary analysis.`);
      lines.push("");
    }
    lines.push(...renderScopeMarkdown(zh ? "主分析（全部去重观测）" : "Primary (all unique observations)", result.primary, result, zh));
    if (result.sensitivity) {
      lines.push(...renderScopeMarkdown(zh ? "敏感性分析（按声明规则排除标记）" : "Sensitivity (flagged rows excluded by the stated rule)", result.sensitivity, result, zh));
    }
  }
  lines.push("---", "");
  lines.push(zh ? "导出自 SciNexus · 数值核对；原始 CSV 未被修改。研究结论是否修改仍由研究者决定。" : "Exported from SciNexus · Numbers. The original CSV was not modified. Whether to revise a research claim remains the researcher’s decision.");
  lines.push("");
  return lines.join("\n");
}

export async function handle(action, payload, ctx) {
  try {
    return await wrappedHandle(String(action || ""), payload, ctx);
  } catch (error) {
    if (error?.message?.startsWith("numbers.")) throw new Error(errorText(error, ctx));
    throw error;
  }
}
