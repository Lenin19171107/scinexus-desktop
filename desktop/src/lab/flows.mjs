import { createHash, randomUUID } from "node:crypto"
import { lstat, mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { normalizeRelativePath } from "../center/research-store.mjs"

const STORE_KEY = "flows_store_v1"
const ENGINE_LOCK = "scinexus-flows-engine-v1"
const ENGINE_VERSION = "1.0.0"
const MIN_NODE_MAJOR = 20
const OUTPUT_ROOT = ".scinexus/flows/runs"
const MAX_INPUT_BYTES = 4 * 1024 * 1024
const MAX_TABLE_ROWS = 10_000
const MAX_COLUMNS = 64
const MAX_MATRIX_ROWS = 64
const MAX_NAME_LENGTH = 80
const MAX_PARAMS = 16
const STORE_SCHEMA = "scinexus.flows.store.v1"
const RECIPE_SCHEMA = "scinexus.flows.recipe.v1"
const RESULT_SCHEMA = "scinexus.flows.result.v1"
const MANIFEST_SCHEMA = "scinexus.flows.manifest.v1"
const RATE_MAPPING_FIELDS = ["id", "group", "numerator", "denominator", "reference", "comparison", "flag", "exclude"]
const RATE_COLUMN_PATTERN = /^[\p{L}\p{M}\p{N}_][\p{L}\p{M}\p{N} _.\-%#()]*$/u
const RATE_LABEL_PATTERN = /^[\p{L}\p{M}\p{N}_][\p{L}\p{M}\p{N} _.\-%#()+]*$/u
const RATE_RESERVED = new Set(["__proto__", "prototype", "constructor"])
const RATE_EXPRESSION_CALL = /[\p{L}\p{N}_]\.[\p{L}\p{N}_]+\s*\(/u
const OPERATOR_VERSIONS = Object.freeze({
  read_table: 1,
  dedupe_rows: 1,
  filter_rows: 1,
  group_sum: 1,
  compare_rates: 1,
  emit_outputs: 1,
})
const activeBatches = new Set()
const activeRuns = new Set()

function say(zh, chinese, english) {
  return zh ? chinese : english
}

function flowError(code, zh, chinese, english) {
  const error = new Error(say(zh, chinese, english))
  error.name = "FlowError"
  error.code = code
  return error
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex")
}

function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]"
  const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort()
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}"
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function plainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function cleanName(value, fallback, max = MAX_NAME_LENGTH) {
  const text = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim() : ""
  return (text || fallback).slice(0, max)
}

function round(value, digits = 4) {
  if (!Number.isFinite(value)) return null
  const factor = 10 ** digits
  return Math.round((value + Number.EPSILON) * factor) / factor
}

function operatorVersionsDigest() {
  return sha256(canonical({ lock: ENGINE_LOCK, node: process.versions.node, operators: OPERATOR_VERSIONS }))
}

function currentEngine() {
  return {
    lock: ENGINE_LOCK,
    version: ENGINE_VERSION,
    node: process.versions.node,
    operators: clone(OPERATOR_VERSIONS),
    digest: operatorVersionsDigest(),
  }
}

function emptyStore() {
  return { schema: STORE_SCHEMA, workflows: [], runs: [], batches: [] }
}

function normalizeStoreInMemory(store, zh) {
  if (!plainObject(store) || store.schema !== STORE_SCHEMA || !Array.isArray(store.workflows) ||
      !Array.isArray(store.runs) || !Array.isArray(store.batches)) {
    throw flowError("store-invalid", zh,
      "工作流记录格式异常，已停止操作且未改动文件。",
      "The workflow record store is invalid. Nothing was changed.")
  }
  let changed = false
  for (const run of store.runs) {
    if (run?.status === "running") {
      run.status = "interrupted"
      run.error = say(zh, "上次运行在完成前中断，未生成可复用收据。", "The previous run stopped before completion and has no reusable receipt.")
      run.outputs = []
      run.outputMeta = {}
      changed = true
    }
  }
  for (const batch of store.batches) {
    if (batch?.status === "running") {
      batch.status = "interrupted"
      batch.recovery = say(zh, "上次批次在执行中被中断。已完成组保留；未完成组可在确认后继续。", "The previous batch stopped during execution. Completed groups are kept; unfinished groups can continue after confirmation.")
      changed = true
    }
    if (Array.isArray(batch?.groups)) {
      for (const group of batch.groups) {
        if (group?.status === "running") {
          group.status = "pending"
          group.message = say(zh, "上次执行中断，尚无完成收据；确认继续后重试此组。", "The previous attempt was interrupted without a completion receipt; confirm continuation to retry this group.")
          changed = true
        }
      }
    }
  }
  return changed
}

async function loadStore(ctx) {
  const store = await ctx.read(STORE_KEY, emptyStore())
  normalizeStoreInMemory(store, ctx.zh !== false)
  return store
}

async function saveStore(ctx, store) {
  await ctx.assertCurrent?.()
  await ctx.write(STORE_KEY, store)
}

function artifact(filename, labelZh, labelEn, enabled, required) {
  return { filename, labelZh, labelEn, enabled, required }
}

function seedlingRecipe(zh) {
  return {
    schema: RECIPE_SCHEMA,
    name: say(zh, "虚构幼苗萌发比较", "Fictional seedling germination comparison"),
    description: say(zh,
      "对虚构幼苗记录做整行去重，按处理组汇总萌发数，比较主分析与排除污染标记的敏感性分析。",
      "Deduplicates the fictional seedling table, sums germination by treatment, and compares the main analysis with a sensitivity analysis excluding flagged contamination."),
    engineLock: ENGINE_LOCK,
    input: {
      id: "table",
      labelZh: "试验记录 CSV",
      labelEn: "Trial table CSV",
      default: "seedling.csv",
      replaceable: true,
      requiredColumns: ["pot_id", "treatment", "seeds_sown", "germinated_day7", "protocol_flag"],
    },
    params: [
      {
        id: "excludeFlag",
        labelZh: "排除的方案标记",
        labelEn: "Exclude protocol flag",
        kind: "enum",
        default: "",
        tunable: true,
        affectedSteps: ["filter_flags", "summarize_groups", "compare_groups", "emit_outputs"],
        options: [
          { value: "", labelZh: "不排除标记（主分析）", labelEn: "Keep flagged pots (main analysis)", rowLabelZh: "主分析", rowLabelEn: "Main analysis" },
          { value: "contamination", labelZh: "排除 contamination（敏感性分析）", labelEn: "Exclude contamination (sensitivity)", rowLabelZh: "敏感性分析 · 排除污染", rowLabelEn: "Sensitivity · exclude contamination" },
        ],
      },
    ],
    artifacts: [
      artifact("results.json", "结果与指标", "Results and metrics", true, true),
      artifact("summary.csv", "分组汇总表", "Group summary CSV", true, false),
    ],
    steps: [
      { id: "read_source", operator: "read_table", operatorVersion: 1 },
      { id: "dedupe_rows", operator: "dedupe_rows", operatorVersion: 1, keyColumns: "*", idColumn: "pot_id" },
      { id: "filter_flags", operator: "filter_rows", operatorVersion: 1, column: "protocol_flag", valueParam: "excludeFlag", idColumn: "pot_id" },
      {
        id: "summarize_groups",
        operator: "group_sum",
        operatorVersion: 1,
        groupBy: "treatment",
        sums: [
          { into: "sown", column: "seeds_sown" },
          { into: "germinated", column: "germinated_day7" },
        ],
        countInto: "pots",
      },
      {
        id: "compare_groups",
        operator: "compare_rates",
        operatorVersion: 1,
        control: "control",
        treatment: "biostimulant",
        numerator: "germinated",
        denominator: "sown",
      },
      { id: "emit_outputs", operator: "emit_outputs", operatorVersion: 1 },
    ],
  }
}

function rateFieldText(field, zh) {
  const labels = {
    id: ["标识列", "ID column"],
    group: ["分组列", "group column"],
    numerator: ["分子列", "numerator column"],
    denominator: ["分母列", "denominator column"],
    reference: ["参照组名称", "reference group name"],
    comparison: ["比较组名称", "comparison group name"],
    flag: ["排除标记列", "exclusion flag column"],
    exclude: ["要排除的标记值", "excluded flag value"],
  }
  return say(zh, labels[field]?.[0] || field, labels[field]?.[1] || field)
}

function safeRateColumnName(value, field, zh, required) {
  const text = String(value).trim()
  if (!text) {
    if (!required) return ""
    throw flowError("mapping-required", zh, `缺少${rateFieldText(field, zh)}。`, `Missing ${rateFieldText(field, zh)}.`)
  }
  if (text.length > 80 || /[\u0000-\u001f\u007f]/.test(text) ||
      RATE_RESERVED.has(text.toLowerCase()) || text.startsWith("__") || text.endsWith("__") ||
      !RATE_COLUMN_PATTERN.test(text) || RATE_EXPRESSION_CALL.test(text)) {
    throw flowError("mapping-field", zh,
      `${rateFieldText(field, zh)}必须是 CSV 中真实的列名，不能包含公式、表达式、危险字段或控制字符。`,
      `${rateFieldText(field, zh)} must be a literal CSV column name, not a formula, expression, dangerous field, or control text.`)
  }
  return text
}

function safeRateGroupLabel(value, field, zh, required) {
  const text = String(value).trim()
  if (!text) {
    if (!required) return ""
    throw flowError("mapping-required", zh, `缺少${rateFieldText(field, zh)}。`, `Missing ${rateFieldText(field, zh)}.`)
  }
  if (text.length > 120 || /[\u0000-\u001f\u007f]/.test(text) || RATE_RESERVED.has(text.toLowerCase()) ||
      text.startsWith("__") || text.endsWith("__") || !RATE_LABEL_PATTERN.test(text)) {
    throw flowError("mapping-field", zh,
      `${rateFieldText(field, zh)}必须是普通分组标签，不能包含公式、表达式、危险字段或控制字符。`,
      `${rateFieldText(field, zh)} must be a plain group label, not a formula, expression, dangerous field, or control text.`)
  }
  return text
}

function normalizeRatesMapping(raw, zh) {
  if (!plainObject(raw)) {
    throw flowError("mapping-required", zh, "通用两组率比较需要 mapping 对象，指定真实列名与分组名称。", "The generic two-group rate comparison requires a mapping object with real column names and group labels.")
  }
  for (const key of Object.keys(raw)) {
    if (!RATE_MAPPING_FIELDS.includes(key)) {
      throw flowError("mapping-field", zh, `mapping 包含未定义的字段：${key}。`, `mapping contains an unknown field: ${key}.`)
    }
  }
  for (const key of ["id", "group", "numerator", "denominator", "reference", "comparison"]) {
    if (typeof raw[key] !== "string") {
      throw flowError("mapping-required", zh, `${rateFieldText(key, zh)}必须是字符串。`, `${rateFieldText(key, zh)} must be a string.`)
    }
  }
  for (const key of ["flag", "exclude"]) {
    if (raw[key] !== undefined && typeof raw[key] !== "string") {
      throw flowError("mapping-field", zh, `${rateFieldText(key, zh)}必须是字符串，可留空。`, `${rateFieldText(key, zh)} must be a string or left blank.`)
    }
  }
  const mapping = {
    id: safeRateColumnName(raw.id, "id", zh, true),
    group: safeRateColumnName(raw.group, "group", zh, true),
    numerator: safeRateColumnName(raw.numerator, "numerator", zh, true),
    denominator: safeRateColumnName(raw.denominator, "denominator", zh, true),
    reference: safeRateGroupLabel(raw.reference, "reference", zh, true),
    comparison: safeRateGroupLabel(raw.comparison, "comparison", zh, true),
    flag: safeRateColumnName(raw.flag ?? "", "flag", zh, false),
    exclude: safeRateGroupLabel(raw.exclude ?? "", "exclude", zh, false),
  }
  if (mapping.reference === mapping.comparison) {
    throw flowError("mapping-groups", zh, "参照组与比较组必须是两个不同的分组名称。", "Reference and comparison must name two different groups.")
  }
  if (mapping.exclude && !mapping.flag) {
    throw flowError("mapping-flag", zh, "填写要排除的标记值时必须同时指定排除标记列；两项都留空才表示不排除。", "Provide the exclusion flag column when an excluded value is set; leave both blank for no exclusion.")
  }
  return mapping
}

function ratesRecipe(zh, mapping) {
  const hasFilter = mapping.flag !== ""
  const hasExclusion = hasFilter && mapping.exclude !== ""
  const labels = {
    id: mapping.id,
    group: mapping.group,
    numerator: mapping.numerator,
    denominator: mapping.denominator,
    reference: mapping.reference,
    comparison: mapping.comparison,
    flag: mapping.flag,
    exclude: mapping.exclude,
  }
  const options = [
    { value: "", labelZh: "不排除标记（主分析）", labelEn: "Keep all records (main analysis)", rowLabelZh: "主分析", rowLabelEn: "Main analysis" },
  ]
  if (hasExclusion) {
    options.push({
      value: mapping.exclude,
      labelZh: `排除 ${mapping.exclude}（敏感性分析）`,
      labelEn: `Exclude ${mapping.exclude} (sensitivity)`,
      rowLabelZh: `敏感性分析 · 排除 ${mapping.exclude}`,
      rowLabelEn: `Sensitivity · exclude ${mapping.exclude}`,
    })
  }
  const affectedSteps = [
    ...(hasFilter ? ["filter_flags"] : []),
    "summarize_groups",
    "compare_groups",
    "emit_outputs",
  ]
  const steps = [
    { id: "read_source", operator: "read_table", operatorVersion: 1 },
    {
      id: "dedupe_rows", operator: "dedupe_rows", operatorVersion: 1,
      keyColumns: "*", idColumn: mapping.id, checkIdConflicts: true,
    },
  ]
  if (hasFilter) {
    steps.push({ id: "filter_flags", operator: "filter_rows", operatorVersion: 1, column: mapping.flag, valueParam: "excludeFlag", idColumn: mapping.id })
  }
  steps.push(
    {
      id: "summarize_groups",
      operator: "group_sum",
      operatorVersion: 1,
      groupBy: mapping.group,
      sums: [
        { into: "sown", column: mapping.denominator, integer: true },
        { into: "germinated", column: mapping.numerator, integer: true },
      ],
      countPair: { numerator: "germinated", denominator: "sown" },
      countInto: "pots",
    },
    {
      id: "compare_groups",
      operator: "compare_rates",
      operatorVersion: 1,
      control: mapping.reference,
      treatment: mapping.comparison,
      numerator: "germinated",
      denominator: "sown",
    },
    { id: "emit_outputs", operator: "emit_outputs", operatorVersion: 1 },
  )
  return {
    schema: RECIPE_SCHEMA,
    template: "rates",
    mapping: labels,
    name: say(zh, "通用两组率比较", "Generic two-group rate comparison"),
    description: say(zh,
      `按 CSV 的“${mapping.group}”列，将“${mapping.reference}”与“${mapping.comparison}”两组分别汇总“${mapping.numerator}”/“${mapping.denominator}”计数并比较率。`,
      `Groups the CSV by “${mapping.group}” and compares “${mapping.numerator}” over “${mapping.denominator}” for “${mapping.reference}” versus “${mapping.comparison}”.`),
    engineLock: ENGINE_LOCK,
    input: {
      id: "table",
      labelZh: "记录表 CSV",
      labelEn: "Observation table CSV",
      default: "",
      replaceable: true,
      requiredColumns: [...new Set([mapping.id, mapping.group, mapping.numerator, mapping.denominator, ...(hasFilter ? [mapping.flag] : [])])],
    },
    params: [
      {
        id: "excludeFlag",
        labelZh: hasFilter ? "排除的方案标记" : "排除标记（未配置）",
        labelEn: hasFilter ? "Exclude flag value" : "Exclusion (not configured)",
        kind: "enum",
        default: "",
        tunable: hasExclusion,
        affectedSteps,
        options,
      },
    ],
    artifacts: [
      artifact("results.json", "结果与指标", "Results and metrics", true, true),
      artifact("summary.csv", "分组汇总表", "Group summary CSV", true, false),
    ],
    steps,
  }
}

function recipeDigest(recipe) {
  const content = clone(recipe)
  // Display-only text and the default path of a replaceable input do not change the computation.
  delete content.name
  delete content.description
  delete content.createdFromRunId
  if (content.input) {
    delete content.input.labelZh
    delete content.input.labelEn
    if (content.input.replaceable === true) delete content.input.default
  }
  for (const item of content.params || []) {
    delete item.labelZh
    delete item.labelEn
    for (const option of item.options || []) {
      delete option.labelZh
      delete option.labelEn
      delete option.rowLabelZh
      delete option.rowLabelEn
    }
  }
  for (const item of content.artifacts || []) {
    delete item.labelZh
    delete item.labelEn
  }
  return sha256(canonical(content))
}

function stepLabel(zh, id) {
  const labels = {
    read_source: ["读取只读表格", "Read the table"],
    dedupe_rows: ["按完整行去重", "Deduplicate complete rows"],
    filter_flags: ["按参数排除标记行", "Exclude flagged rows by parameter"],
    summarize_groups: ["按分组汇总", "Aggregate by group"],
    compare_groups: ["比较两组率", "Compare the two group rates"],
    emit_outputs: ["写入隔离输出目录", "Write isolated outputs"],
  }
  return say(zh, labels[id]?.[0] || id, labels[id]?.[1] || id)
}

function operatorLabel(operator) {
  const labels = {
    read_table: "read_table",
    dedupe_rows: "dedupe_rows",
    filter_rows: "filter_rows",
    group_sum: "group_sum",
    compare_rates: "compare_rates",
    emit_outputs: "emit_outputs",
  }
  return labels[operator] || operator
}

function parameterView(zh, item) {
  return {
    id: item.id,
    kind: item.kind,
    label: say(zh, item.labelZh, item.labelEn),
    default: item.default,
    tunable: item.tunable === true,
    options: item.options.map((option) => ({
      value: option.value,
      label: say(zh, option.labelZh, option.labelEn),
      rowLabel: say(zh, option.rowLabelZh || option.labelZh, option.rowLabelEn || option.labelEn),
    })),
    affectedSteps: [...item.affectedSteps],
  }
}

function defaultRows(recipe, zh) {
  const defaults = Object.fromEntries(recipe.params.map((item) => [item.id, item.default]))
  const rows = []
  const enumParam = recipe.params.find((item) => item.tunable && item.kind === "enum" && item.options.length > 1)
  if (enumParam) {
    for (const option of enumParam.options) {
      rows.push({
        label: say(zh, option.rowLabelZh || option.labelZh, option.rowLabelEn || option.labelEn),
        params: { ...defaults, [enumParam.id]: option.value },
      })
    }
  } else {
    rows.push({ label: say(zh, "默认参数", "Default parameters"), params: defaults })
  }
  // A saved workflow can expose several enum parameters. Expand their grid, capped at 64 rows.
  const enumParams = recipe.params.filter((item) => item.tunable && item.kind === "enum" && item.options.length > 1)
  if (enumParams.length > 1) {
    let grid = [{ label: "", params: defaults }]
    for (const item of enumParams) {
      const next = []
      for (const entry of grid) {
        for (const option of item.options) {
          const label = say(zh, option.rowLabelZh || option.labelZh, option.rowLabelEn || option.labelEn)
          next.push({
            label: entry.label ? entry.label + " · " + label : label,
            params: { ...entry.params, [item.id]: option.value },
          })
        }
      }
      grid = next.slice(0, MAX_MATRIX_ROWS)
    }
    return grid.map((entry) => ({ label: entry.label, params: entry.params }))
  }
  return rows.slice(0, MAX_MATRIX_ROWS)
}

function stepEffects(recipe, step) {
  if (step.operator === "read_table") {
    return { readsInput: true, writesFiles: [], network: false, processCommands: false }
  }
  if (step.operator === "emit_outputs") {
    const writesFiles = recipe.artifacts.filter((item) => item.enabled).map((item) => item.filename)
    return { readsInput: false, writesFiles, network: false, processCommands: false }
  }
  return { readsInput: false, writesFiles: [], network: false, processCommands: false }
}

function publicSteps(recipe, zh) {
  return recipe.steps.map((step) => {
    const affectedByParams = recipe.params.filter((item) => Array.isArray(item.affectedSteps) &&
      item.affectedSteps.includes(step.id)).map((item) => item.id)
    return {
      id: step.id,
      label: stepLabel(zh, step.id),
      operator: step.operator,
      operatorVersion: step.operatorVersion,
      effects: stepEffects(recipe, step),
      affectedBy: { input: true, params: affectedByParams },
    }
  })
}

function publicRecipe(recipe, zh) {
  return {
    template: recipe.template || (recipe.mapping ? "rates" : "seedling"),
    ...(recipe.mapping ? { mapping: { ...recipe.mapping } } : {}),
    name: recipe.name,
    description: recipe.description,
    engineLock: recipe.engineLock,
    digest: recipeDigest(recipe),
    input: {
      id: recipe.input.id,
      label: say(zh, recipe.input.labelZh, recipe.input.labelEn),
      default: recipe.input.default,
      replaceable: recipe.input.replaceable === true,
      requiredColumns: [...recipe.input.requiredColumns],
    },
    params: recipe.params.map((item) => parameterView(zh, item)),
    artifacts: recipe.artifacts.map((item) => ({
      filename: item.filename,
      label: say(zh, item.labelZh, item.labelEn),
      enabled: item.enabled === true,
      writable: true,
      required: item.required === true,
    })),
    steps: publicSteps(recipe, zh),
    defaultRows: defaultRows(recipe, zh),
  }
}

function publicWorkflow(workflow, zh) {
  return {
    id: workflow.id,
    version: workflow.version,
    sha256: workflow.digest,
    createdAt: workflow.createdAt,
    sourceRunId: workflow.sourceRunId,
    ...publicRecipe(workflow.recipe, zh),
  }
}

function publicRun(run) {
  return {
    id: run.id,
    title: run.title,
    workflowId: run.workflowId,
    template: run.template || null,
    workflowVersion: run.workflowVersion,
    workflowDigest: run.workflowDigest,
    rowLabel: run.rowLabel,
    status: run.status,
    params: clone(run.params || {}),
    inputPath: run.inputPath,
    inputDigest: run.inputDigest,
    inputs: [...(run.inputs || [])],
    outputs: [...(run.outputs || [])],
    outputMeta: clone(run.outputMeta || {}),
    result: run.result || null,
    trace: clone(run.trace || []),
    error: run.error || "",
    reused: run.reusedHint === true,
    attempts: run.attempts || 0,
    engineDigest: run.engineDigest || "",
    cacheKey: run.cacheKey || "",
    createdAt: run.createdAt,
    startedAt: run.startedAt,
    completedAt: run.completedAt || null,
    receipt: clone(run.receipt || null),
  }
}

function publicBatch(batch) {
  return {
    id: batch.id,
    workflowId: batch.workflowId,
    workflowName: batch.workflowName,
    workflowVersion: batch.workflowVersion,
    workflowDigest: batch.workflowDigest,
    inputPath: batch.inputPath,
    status: batch.status,
    recovery: batch.recovery || "",
    createdAt: batch.createdAt,
    updatedAt: batch.updatedAt,
    groups: clone(batch.groups || []),
  }
}

function findWorkflow(store, id, zh) {
  const workflow = store.workflows.find((item) => item?.id === id)
  if (!workflow) throw flowError("workflow-missing", zh, "找不到这个工作流，可能尚未固化。", "That workflow was not found; it may not have been saved yet.")
  return workflow
}

function findRun(store, id, zh) {
  const run = store.runs.find((item) => item?.id === id)
  if (!run) throw flowError("run-missing", zh, "找不到这次运行记录。", "That run record was not found.")
  return run
}

function findBatch(store, id, zh) {
  const batch = store.batches.find((item) => item?.id === id)
  if (!batch) throw flowError("batch-missing", zh, "找不到这个矩阵批次。", "That matrix batch was not found.")
  return batch
}

function targetFor(ctx, store, payload) {
  const zh = ctx.zh !== false
  const hasWorkflow = typeof payload.workflowId === "string" && payload.workflowId.trim() !== ""
  const isStarter = payload.template === "seedling"
  const isRates = payload.template === "rates"
  if (hasWorkflow && (isStarter || isRates)) {
    throw flowError("target-ambiguous", zh, "请只指定一个工作流来源。", "Specify either a saved workflow or the starter, not both.")
  }
  if (hasWorkflow) {
    const workflow = findWorkflow(store, payload.workflowId, zh)
    return {
      kind: "saved", workflow, recipe: workflow.recipe, title: workflow.recipe.name,
      id: workflow.id, version: workflow.version, digest: workflow.digest,
      template: workflow.recipe.template || (workflow.recipe.mapping ? "rates" : "seedling"),
    }
  }
  if (isStarter) {
    const recipe = seedlingRecipe(zh)
    return { kind: "starter", template: "seedling", workflow: null, recipe, title: recipe.name, id: "starter", version: ENGINE_VERSION, digest: recipeDigest(recipe) }
  }
  if (isRates) {
    const mapping = normalizeRatesMapping(payload.mapping, zh)
    const recipe = ratesRecipe(zh, mapping)
    return {
      kind: "starter", template: "rates", workflow: null, recipe, title: recipe.name,
      id: "starter-rates", version: ENGINE_VERSION, digest: recipeDigest(recipe),
    }
  }
  throw flowError("target-required", zh, "请选择一个已固化工作流，或指定内置幼苗起点、通用两组率比较模板。", "Choose a saved workflow, the built-in seedling starter, or the generic two-group rate template.")
}

function normalizeParams(recipe, raw, zh, enforceTunable) {
  if (raw !== undefined && !plainObject(raw)) {
    throw flowError("params-invalid", zh, "参数必须是对象。", "Parameters must be an object.")
  }
  const input = raw || {}
  for (const key of Object.keys(input)) {
    if (!recipe.params.some((item) => item.id === key)) {
      throw flowError("params-unknown", zh, `不支持的参数：${key}。`, `Unknown parameter: ${key}.`)
    }
  }
  const output = {}
  for (const item of recipe.params) {
    const supplied = Object.hasOwn(input, item.id)
    if (enforceTunable && !item.tunable && supplied && input[item.id] !== item.default) {
      throw flowError("param-fixed", zh, `工作流未开放参数“${item.labelZh}”。`, `Parameter “${item.labelEn}” is not tunable in this workflow.`)
    }
    const value = supplied ? input[item.id] : item.default
    if (item.kind !== "enum") {
      throw flowError("param-kind", zh, `不支持的参数类型：${item.kind}。`, `Unsupported parameter kind: ${item.kind}.`)
    }
    if (typeof value !== "string" || !item.options.some((option) => option.value === value)) {
      throw flowError("param-value", zh, `参数“${item.labelZh}”的值不在允许列表中。`, `The value for “${item.labelEn}” is not allowed.`)
    }
    output[item.id] = value
  }
  return output
}

function normalizeMatrixRows(recipe, rawRows, zh, enforceTunable) {
  if (rawRows === undefined || rawRows === null) {
    return defaultRows(recipe, zh).map((row, index) => ({
      id: `g${index + 1}`,
      label: cleanName(row.label, say(zh, `组 ${index + 1}`, `Group ${index + 1}`)),
      params: normalizeParams(recipe, row.params, zh, enforceTunable),
      status: "pending",
      runId: null,
      reused: false,
      message: "",
    }))
  }
  if (!Array.isArray(rawRows) || rawRows.length < 1 || rawRows.length > MAX_MATRIX_ROWS) {
    throw flowError("matrix-size", zh, `参数矩阵必须包含 1–${MAX_MATRIX_ROWS} 组。`, `The parameter matrix must contain between 1 and ${MAX_MATRIX_ROWS} rows.`)
  }
  return rawRows.map((raw, index) => {
    if (!plainObject(raw)) {
      throw flowError("matrix-row", zh, `第 ${index + 1} 组参数格式无效。`, `Matrix row ${index + 1} is invalid.`)
    }
    const label = cleanName(raw.label, say(zh, `组 ${index + 1}`, `Group ${index + 1}`))
    return {
      id: `g${index + 1}`,
      label,
      params: normalizeParams(recipe, raw.params, zh, enforceTunable),
      status: "pending",
      runId: null,
      reused: false,
      message: "",
    }
  })
}

function csvParse(text, zh) {
  const source = String(text ?? "").replace(/^\uFEFF/, "")
  const records = []
  let fields = []
  let value = ""
  let inQuotes = false
  let physicalLine = 1
  let recordLine = 1
  let quotedField = false
  const pushField = () => {
    fields.push(value)
    value = ""
    quotedField = false
  }
  const pushRecord = () => {
    fields.push(value)
    value = ""
    quotedField = false
    const blank = fields.length === 1 && fields[0] === ""
    if (!blank) records.push({ fields, line: recordLine })
    fields = []
  }
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          value += '"'
          index += 1
        } else {
          inQuotes = false
        }
      } else {
        if (char === "\n") physicalLine += 1
        value += char
      }
      continue
    }
    if (char === '"') {
      if (value !== "" || quotedField) {
        throw flowError("csv-format", zh, `CSV 第 ${physicalLine} 行存在无法识别的引号。`, `CSV line ${physicalLine} contains an unexpected quote.`)
      }
      inQuotes = true
      quotedField = true
      continue
    }
    if (char === ",") {
      pushField()
      continue
    }
    if (char === "\r" || char === "\n") {
      if (char === "\r" && source[index + 1] === "\n") index += 1
      pushRecord()
      physicalLine += 1
      recordLine = physicalLine
      continue
    }
    if (quotedField) {
      throw flowError("csv-format", zh, `CSV 第 ${physicalLine} 行的引号字段后出现了多余字符。`, `CSV line ${physicalLine} has characters after a quoted field.`)
    }
    value += char
  }
  if (inQuotes) {
    throw flowError("csv-format", zh, "CSV 中存在未闭合的引号。", "The CSV contains an unclosed quoted field.")
  }
  if (fields.length || value !== "" || quotedField) pushRecord()
  if (!records.length) throw flowError("csv-empty", zh, "CSV 为空或没有表头。", "The CSV is empty or has no header.")
  const header = records[0].fields.map((item) => item.trim())
  if (header.length > MAX_COLUMNS) {
    throw flowError("csv-columns", zh, `CSV 超过 ${MAX_COLUMNS} 列上限。`, `The CSV exceeds the ${MAX_COLUMNS}-column limit.`)
  }
  const seen = new Set()
  for (const name of header) {
    if (!name) throw flowError("csv-header", zh, "CSV 表头包含空列名。", "The CSV header contains an empty column name.")
    if (seen.has(name)) throw flowError("csv-header", zh, `CSV 表头重复列名：${name}。`, `The CSV header repeats column “${name}”.`)
    seen.add(name)
  }
  const dataRecords = records.slice(1)
  if (dataRecords.length > MAX_TABLE_ROWS) {
    throw flowError("csv-rows", zh, `CSV 数据行超过 ${MAX_TABLE_ROWS} 行上限。`, `The CSV exceeds the ${MAX_TABLE_ROWS}-row data limit.`)
  }
  const rows = dataRecords.map((record, index) => {
    if (record.fields.length !== header.length) {
      throw flowError("csv-width", zh,
        `CSV 第 ${index + 2} 条数据的列数为 ${record.fields.length}，与表头的 ${header.length} 列不一致。`,
        `CSV data row ${index + 2} has ${record.fields.length} fields; the header has ${header.length}.`)
    }
    const values = Object.create(null)
    header.forEach((name, column) => {
      values[name] = record.fields[column]
    })
    return { values, record: index + 1, line: record.line }
  })
  return { columns: header, rows, bytes: Buffer.byteLength(source, "utf8") }
}

function readNumeric(row, column, zh, integer = false) {
  const raw = row.values[column]
  const trimmed = typeof raw === "string" ? raw.trim() : ""
  const pattern = integer ? /^\d+$/ : /^(?:\d+(?:\.\d*)?|\.\d+)$/
  if (trimmed === "" || !pattern.test(trimmed)) {
    const kindZh = integer ? "非负整数计数" : "非负数"
    const kindEn = integer ? "non-negative integer count" : "non-negative number"
    throw flowError("cell-numeric", zh,
      `第 ${row.record} 条数据的列“${column}”不是有效的${kindZh}：${trimmed === "" ? "空值不会按 0 处理" : "“" + trimmed.slice(0, 40) + "”"}。`,
      `Data row ${row.record}, column “${column}” is not a valid ${kindEn}: ${trimmed === "" ? "blank is not treated as zero" : "“" + trimmed.slice(0, 40) + "”"}.`)
  }
  const number = Number(trimmed)
  if (!Number.isFinite(number) || (integer && !Number.isSafeInteger(number))) {
    throw flowError("cell-numeric", zh, `第 ${row.record} 条数据的列“${column}”无法解析为可安全处理的计数。`, `Data row ${row.record}, column “${column}” could not be parsed as a safely representable count.`)
  }
  return number
}

function resolveInputForTarget(ctx, target, payload, zh) {
  const rawPath = typeof payload.inputPath === "string" && payload.inputPath.trim()
    ? payload.inputPath.trim()
    : target.recipe.input.default
  if (!rawPath) {
    throw flowError("input-required", zh,
      "请选择或填写项目内的 CSV 相对路径；通用率比较不会自动假定输入文件名。",
      "Choose or enter a project-relative CSV path; the generic rate template never assumes an input filename.")
  }
  let relative
  try {
    relative = normalizeRelativePath(rawPath)
  } catch (error) {
    throw flowError("input-path", zh,
      "输入路径无效：请选择项目内的相对 CSV 路径。",
      "Invalid input path: choose a project-relative CSV file.")
  }
  if (target.kind === "saved" && target.recipe.input.replaceable !== true && relative !== target.recipe.input.default) {
    throw flowError("input-fixed", zh,
      "这个工作流保存时未开放替换输入；请使用保存时的输入路径，或从新运行重新生成并固化一份可替换输入的工作流。",
      "This workflow was saved without replaceable input. Use its saved input path, or solidify a new workflow allowing input replacement.")
  }
  if (!relative.toLowerCase().endsWith(".csv")) {
    throw flowError("input-type", zh, "当前受限算子只接受项目内的 .csv 文件。", "The restricted operators accept only a .csv file inside the project.")
  }
  return relative
}

async function inspectInput(ctx, target, payload, zh) {
  const recipe = target.recipe
  let relative
  try {
    relative = resolveInputForTarget(ctx, target, payload, zh)
  } catch (error) {
    return {
      path: typeof payload.inputPath === "string" && payload.inputPath.trim() ? payload.inputPath.trim() : recipe.input.default,
      exists: false,
      digest: "",
      size: 0,
      table: null,
      issues: [{ code: error.code || "input-path", message: error.message }],
    }
  }
  let absolute
  try {
    absolute = await ctx.file(relative)
  } catch (error) {
    const missing = error?.code === "ENOENT" || /找不到|ENOENT|no such file/i.test(String(error?.message || ""))
    return {
      path: relative,
      exists: false,
      digest: "",
      size: 0,
      table: null,
      issues: [{
        code: missing ? "input-missing" : "input-unavailable",
        message: say(zh,
          missing ? `缺少输入文件“${relative}”。请把 CSV 放入项目后选择，或改用已有路径。` : `无法读取项目内输入“${relative}”：${error?.message || "路径未通过校验"}`,
          missing ? `Input file “${relative}” is missing. Place a CSV in the project and choose it, or use an existing path.` : `Cannot read project input “${relative}”: ${error?.message || "path validation failed"}`),
      }],
    }
  }
  let bytes
  try {
    const info = await stat(absolute)
    if (!info.isFile()) throw new Error("not a regular file")
    if (info.size > MAX_INPUT_BYTES) {
      return {
        path: relative, exists: true, digest: "", size: info.size, table: null,
        issues: [{ code: "input-too-large", message: say(zh, `输入超过 ${MAX_INPUT_BYTES / (1024 * 1024)} MB 上限，未读取。`, `The input exceeds the ${MAX_INPUT_BYTES / (1024 * 1024)} MB limit and was not read.`) }],
      }
    }
    bytes = await readFile(absolute)
  } catch (error) {
    return {
      path: relative, exists: false, digest: "", size: 0, table: null,
      issues: [{ code: "input-unreadable", message: say(zh, `无法读取项目内输入“${relative}”。`, `Could not read project input “${relative}”.`) }],
    }
  }
  const digest = sha256(bytes)
  if (bytes.length > MAX_INPUT_BYTES) {
    return {
      path: relative, exists: true, digest, size: bytes.length, table: null,
      issues: [{ code: "input-too-large", message: say(zh, `输入超过 ${MAX_INPUT_BYTES / (1024 * 1024)} MB 上限，未读取。`, `The input exceeds the ${MAX_INPUT_BYTES / (1024 * 1024)} MB limit and was not read.`) }],
    }
  }
  try {
    const table = csvParse(bytes.toString("utf8"), zh)
    const missingColumns = recipe.input.requiredColumns.filter((name) => !table.columns.includes(name))
    if (missingColumns.length) {
      return {
        path: relative, exists: true, digest, size: bytes.length, table: null,
        issues: [{
          code: "input-columns",
          columns: missingColumns,
          message: say(zh,
            `输入缺少必需列：${missingColumns.join("、")}。`,
            `The input is missing required column${missingColumns.length === 1 ? "" : "s"}: ${missingColumns.join(", ")}.`),
        }],
      }
    }
    return { path: relative, exists: true, digest, size: bytes.length, table, issues: [] }
  } catch (error) {
    return {
      path: relative, exists: true, digest, size: bytes.length, table: null,
      issues: [{ code: error.code || "input-invalid", message: error.message }],
    }
  }
}

async function inspectOutputRoot(ctx) {
  const root = ctx.root
  if (typeof root !== "string" || !path.isAbsolute(root)) {
    return { ok: false, message: say(ctx.zh, "项目根目录不可用，无法建立隔离输出目录。", "The project root is unavailable; isolated outputs cannot be created.") }
  }
  let current = root
  for (const segment of OUTPUT_ROOT.split("/")) {
    current = path.join(current, segment)
    try {
      const info = await lstat(current)
      if (info.isSymbolicLink() || !info.isDirectory()) {
        return { ok: false, message: say(ctx.zh, `输出路径“${OUTPUT_ROOT}”中的“${segment}”不是普通目录，已拒绝写入。`, `“${segment}” in output path “${OUTPUT_ROOT}” is not a regular directory; writing was refused.`) }
      }
    } catch (error) {
      if (error?.code === "ENOENT") break
      return { ok: false, message: say(ctx.zh, "无法检查隔离输出目录。", "The isolated output directory could not be inspected.") }
    }
  }
  try {
    const canonicalRoot = await realpath(root)
    if (path.relative(canonicalRoot, path.resolve(root, OUTPUT_ROOT)).startsWith("..")) {
      return { ok: false, message: say(ctx.zh, "隔离输出目录超出项目范围，已拒绝写入。", "The isolated output directory lies outside the project and was refused.") }
    }
  } catch {
    return { ok: false, message: say(ctx.zh, "无法确认项目根目录。", "The project root could not be confirmed.") }
  }
  return { ok: true, message: "" }
}

async function ensureOutputRoot(ctx, zh) {
  const check = await inspectOutputRoot(ctx)
  if (!check.ok) throw flowError("output-root", zh, check.message, check.message)
  const canonicalRoot = await realpath(ctx.root)
  let current = canonicalRoot
  for (const segment of OUTPUT_ROOT.split("/")) {
    current = path.join(current, segment)
    try {
      const info = await lstat(current)
      if (info.isSymbolicLink() || !info.isDirectory()) throw new Error("unsafe output directory")
    } catch (error) {
      if (error?.code !== "ENOENT") throw flowError("output-root", zh, "隔离输出目录不安全，已拒绝写入。", "The isolated output directory is unsafe; writing was refused.")
      await mkdir(current, { mode: 0o700 })
    }
  }
  const relative = path.relative(canonicalRoot, current)
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw flowError("output-root", zh, "隔离输出目录超出项目范围，已拒绝写入。", "The isolated output directory lies outside the project and was refused.")
  }
  return { absolute: current, root: canonicalRoot, relative: OUTPUT_ROOT.split("/").join("/") }
}

async function preflightTarget(ctx, target, payload, zh) {
  const recipe = target.recipe
  const params = normalizeParams(recipe, payload.params, zh, target.kind === "saved")
  const engine = currentEngine()
  const nodeMajor = Number(String(process.versions.node).split(".")[0])
  const missing = []
  const checks = []
  const lockOk = target.recipe.engineLock === ENGINE_LOCK
  checks.push({
    id: "engine-lock",
    label: say(zh, "声明式算子引擎锁", "Declarative operator engine lock"),
    required: recipe.engineLock,
    actual: ENGINE_LOCK,
    ok: lockOk,
  })
  if (!lockOk) {
    missing.push({
      code: "engine-lock",
      message: say(zh, `工作流要求引擎“${recipe.engineLock}”，当前为“${ENGINE_LOCK}”；不能运行。`, `The workflow requires engine “${recipe.engineLock}” but this app provides “${ENGINE_LOCK}”; it cannot run.`),
    })
  }
  const nodeOk = Number.isInteger(nodeMajor) && nodeMajor >= MIN_NODE_MAJOR
  checks.push({
    id: "node-runtime",
    label: say(zh, "JavaScript 运行时", "JavaScript runtime"),
    required: `Node.js >= ${MIN_NODE_MAJOR}`,
    actual: `Node.js ${process.versions.node}`,
    ok: nodeOk,
  })
  if (!nodeOk) {
    missing.push({
      code: "node-version",
      message: say(zh, `当前 Node.js ${process.versions.node} 低于最低要求 ${MIN_NODE_MAJOR}；不会安装或切换运行时。`, `Node.js ${process.versions.node} is below the required major ${MIN_NODE_MAJOR}; no runtime will be installed or switched.`),
    })
  }
  const missingOperators = recipe.steps.filter((step) => OPERATOR_VERSIONS[step.operator] !== step.operatorVersion)
  checks.push({
    id: "declarative-dependencies",
    label: say(zh, "受控依赖", "Controlled dependencies"),
    required: say(zh, "仅内置声明式算子，无第三方包、外部命令或网络", "Built-in declarative operators only; no packages, commands, or network"),
    actual: missingOperators.length
      ? say(zh, `缺少 ${missingOperators.length} 个受控算子`, `${missingOperators.length} controlled operator${missingOperators.length === 1 ? "" : "s"} missing`)
      : say(zh, "全部受控算子可用", "All controlled operators are available"),
    ok: missingOperators.length === 0,
  })
  for (const step of missingOperators) {
    missing.push({
      code: "operator-missing",
      stepId: step.id,
      operator: step.operator,
      requiredVersion: step.operatorVersion,
      message: say(zh,
        `步骤“${stepLabel(zh, step.id)}”缺少算子 ${step.operator} v${step.operatorVersion}；不会自动安装或改用其他实现。`,
        `Step “${stepLabel(zh, step.id)}” needs operator ${step.operator} v${step.operatorVersion}; nothing will be installed or substituted.`),
    })
  }
  const outputRoot = await inspectOutputRoot(ctx)
  checks.push({
    id: "isolated-output",
    label: say(zh, "隔离输出位置", "Isolated output location"),
    required: `${OUTPUT_ROOT}/<run-id>/`,
    actual: outputRoot.ok ? say(zh, "可写入项目内独立目录", "Writable isolated directory inside the project") : outputRoot.message,
    ok: outputRoot.ok,
  })
  if (!outputRoot.ok) missing.push({ code: "output-root", message: outputRoot.message })
  const input = await inspectInput(ctx, target, payload, zh)
  if (input.table && input.issues.length === 0) {
    try {
      computeRecipe(recipe, params, { path: input.path, digest: input.digest, size: input.size, table: input.table }, zh)
    } catch (error) {
      input.issues.push({ code: error.code || "data-invalid", message: error.message })
    }
  }
  missing.push(...input.issues)
  const readStep = recipe.steps.find((step) => step.operator === "read_table")
  const steps = recipe.steps.map((step) => {
    const label = stepLabel(zh, step.id)
    const opReady = OPERATOR_VERSIONS[step.operator] === step.operatorVersion
    if (step.operator === "read_table") {
      const missingColumns = input.issues.some((item) => item.code === "input-columns")
      const missingInput = input.issues.some((item) => item.code !== "input-columns")
      const executable = lockOk && nodeOk && opReady && outputRoot.ok && input.exists && Boolean(input.table) && !missingColumns && !missingInput
      return {
        id: step.id,
        label,
        operator: step.operator,
        operatorVersion: step.operatorVersion,
        executable,
        missing: executable ? [] : [
          ...(!lockOk ? ["engine-lock"] : []),
          ...(!nodeOk ? ["node-version"] : []),
          ...(!opReady ? ["operator-missing"] : []),
          ...(!outputRoot.ok ? ["output-root"] : []),
          ...input.issues.map((item) => item.code),
        ],
      }
    }
    // Data steps depend on a readable table; emit_outputs can still write a manifest if all data steps succeed.
    const dataReady = lockOk && nodeOk && opReady && outputRoot.ok && Boolean(readStep) && input.exists && Boolean(input.table) && input.issues.length === 0 &&
      OPERATOR_VERSIONS[readStep.operator] === readStep.operatorVersion
    return {
      id: step.id,
      label,
      operator: step.operator,
      operatorVersion: step.operatorVersion,
      executable: dataReady,
      missing: dataReady ? [] : [
        ...(!lockOk ? ["engine-lock"] : []),
        ...(!nodeOk ? ["node-version"] : []),
        ...(!opReady ? ["operator-missing"] : []),
        ...(!outputRoot.ok ? ["output-root"] : []),
        ...input.issues.map((item) => item.code),
      ],
    }
  })
  // If a controlled operator is absent, only its step and later dependent steps are blocked.
  let firstMissingOperator = -1
  recipe.steps.forEach((step, index) => {
    if (firstMissingOperator < 0 && OPERATOR_VERSIONS[step.operator] !== step.operatorVersion) firstMissingOperator = index
  })
  if (firstMissingOperator >= 0 && lockOk && nodeOk && outputRoot.ok && input.exists && input.table) {
    for (let index = firstMissingOperator; index < steps.length; index += 1) {
      if (!steps[index].executable) continue
      steps[index].executable = false
      steps[index].missing = [...new Set([...steps[index].missing, "operator-missing"])]
    }
  }
  return {
    status: missing.length === 0 && steps.every((step) => step.executable) ? "ready" : "blocked",
    ready: missing.length === 0 && steps.every((step) => step.executable),
    target: {
      kind: target.kind, id: target.id, version: target.version, digest: target.digest, name: target.title,
      template: recipe.template || (recipe.mapping ? "rates" : "seedling"),
      ...(recipe.mapping ? { mapping: { ...recipe.mapping } } : {}),
    },
    engine,
    params,
    input: {
      path: input.path,
      exists: input.exists,
      digest: input.digest,
      size: input.size,
      rows: input.table ? input.table.rows.length : null,
      columns: input.table ? input.table.columns : [],
    },
    checks,
    missing,
    steps,
    executableSteps: steps.filter((step) => step.executable).map((step) => step.id),
    blockedSteps: steps.filter((step) => !step.executable).map((step) => step.id),
    reproduced: false,
    note: say(zh, "预检只检查本机算子、依赖、输出位置与输入缺件，不执行流程，也不代表已复现。", "Preflight checks local operators, dependencies, output location, and missing input pieces. It does not run the workflow and does not establish reproduction."),
  }
}

function compareRows(left, right, columns) {
  for (const column of columns) {
    if (left.values[column] !== right.values[column]) return false
  }
  return true
}

function csvEscape(value) {
  const text = value === null || value === undefined ? "" : String(value)
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text
}

function csvText(value) {
  const text = value === null || value === undefined ? "" : String(value)
  // Summary labels come from user data or CSV group values. Keep spreadsheet cells as text.
  return csvEscape(/^[=+\-@\t\r]/.test(text) ? "'" + text : text)
}

function summaryCsv(result) {
  const lines = [["run_id", "analysis", "exclude_flag", "group", "records", "numerator", "denominator", "rate_percent"].join(",")]
  for (const row of result.groupRows) {
    lines.push([
      csvEscape(result.runId),
      csvText(result.rowLabel),
      csvText(result.params.excludeFlag || ""),
      csvText(row.group),
      row.pots,
      row.germinated,
      row.sown,
      row.ratePercent,
    ].map((value) => value === null || value === undefined ? "" : String(value)).join(","))
  }
  return lines.join("\n") + "\n"
}

function computeRecipe(recipe, params, input, zh) {
  const traces = []
  let rows = []
  let columns = []
  let originalRows = 0
  let dedupeStats = { removed: 0, kept: 0, duplicateRows: [] }
  let filterStats = { excluded: 0, kept: 0, excludedRows: [] }
  let groups = []
  let comparison = null
  let activeStep = null
  try {
    for (const step of recipe.steps) {
      activeStep = step
      const label = stepLabel(zh, step.id)
      if (step.operator === "read_table") {
        rows = input.table.rows.map((row) => ({ values: { ...row.values }, record: row.record, line: row.line }))
        columns = [...input.table.columns]
        originalRows = rows.length
        traces.push({
          id: step.id, label, operator: step.operator, status: "completed",
          detail: { rows: originalRows, columns, inputPath: input.path, inputDigest: input.digest },
        })
        continue
      }
      if (step.operator === "dedupe_rows") {
        const keyColumns = step.keyColumns === "*" ? columns : step.keyColumns
        for (const column of keyColumns) {
          if (!columns.includes(column)) throw flowError("column-missing", zh, `去重列不存在：${column}。`, `Deduplication column does not exist: ${column}.`)
        }
        if (step.checkIdConflicts) {
          if (!step.idColumn || !columns.includes(step.idColumn)) {
            throw flowError("column-missing", zh, `标识列不存在：${step.idColumn || "（未指定）"}。`, `Identifier column does not exist: ${step.idColumn || "(not specified)"}.`)
          }
          const firstById = new Map()
          for (const row of rows) {
            const id = String(row.values[step.idColumn] ?? "").trim()
            if (!id) {
              throw flowError("cell-id", zh,
                `第 ${row.record} 条数据的标识列“${step.idColumn}”为空，无法核对重复标识；已拒绝运行。`,
                `Data row ${row.record} has a blank identifier in “${step.idColumn}”, so duplicate IDs cannot be checked. The run was refused.`)
            }
            if (!firstById.has(id)) {
              firstById.set(id, row)
            } else if (!compareRows(firstById.get(id), row, columns)) {
              const first = firstById.get(id)
              throw flowError("duplicate-id", zh,
                `标识“${id}”在第 ${first.record} 与第 ${row.record} 条数据中对应不同记录；拒绝运行，不会合并相互矛盾的记录。`,
                `Identifier “${id}” maps to different records in data rows ${first.record} and ${row.record}. The run was refused; conflicting records are never merged.`)
            }
          }
        }
        const unique = []
        const duplicateRows = []
        const seenRows = new Map()
        for (const row of rows) {
          const tuple = JSON.stringify(keyColumns.map((column) => row.values[column]))
          if (seenRows.has(tuple) && compareRows(seenRows.get(tuple), row, keyColumns)) {
            const entry = { record: row.record, line: row.line }
            if (step.idColumn && columns.includes(step.idColumn)) entry.id = row.values[step.idColumn]
            duplicateRows.push(entry)
          } else {
            seenRows.set(tuple, row)
            unique.push(row)
          }
        }
        dedupeStats = { removed: duplicateRows.length, kept: unique.length, duplicateRows }
        rows = unique
        traces.push({
          id: step.id, label, operator: step.operator, status: "completed",
          detail: { before: originalRows, removed: dedupeStats.removed, kept: dedupeStats.kept, duplicateRows },
        })
        continue
      }
      if (step.operator === "filter_rows") {
        if (!columns.includes(step.column)) throw flowError("column-missing", zh, `筛选列不存在：${step.column}。`, `Filter column does not exist: ${step.column}.`)
        const wanted = params[step.valueParam]
        if (typeof wanted !== "string") throw flowError("param-missing", zh, `筛选步骤引用的参数不存在：${step.valueParam}。`, `The filter step references a missing parameter: ${step.valueParam}.`)
        const excludedRows = []
        const kept = []
        for (const row of rows) {
          const matches = wanted !== "" && String(row.values[step.column] ?? "").trim() === wanted
          if (matches) {
            const entry = { record: row.record, line: row.line, flag: wanted }
            if (step.idColumn && columns.includes(step.idColumn)) entry.id = row.values[step.idColumn]
            excludedRows.push(entry)
          } else {
            kept.push(row)
          }
        }
        filterStats = { excludeFlag: wanted, excluded: excludedRows.length, kept: kept.length, excludedRows, uniqueRows: rows.length }
        rows = kept
        traces.push({
          id: step.id, label, operator: step.operator, status: "completed",
          detail: filterStats,
        })
        continue
      }
      if (step.operator === "group_sum") {
        if (!columns.includes(step.groupBy)) throw flowError("column-missing", zh, `分组列不存在：${step.groupBy}。`, `Grouping column does not exist: ${step.groupBy}.`)
        for (const sum of step.sums) {
          if (!columns.includes(sum.column)) throw flowError("column-missing", zh, `汇总列不存在：${sum.column}。`, `Aggregate column does not exist: ${sum.column}.`)
        }
        const map = new Map()
        for (const row of rows) {
          const key = String(row.values[step.groupBy] ?? "").trim()
          if (!key) throw flowError("cell-group", zh, `第 ${row.record} 条数据的分组列“${step.groupBy}”为空。`, `Data row ${row.record} has a blank grouping value in “${step.groupBy}”.`)
          if (!map.has(key)) {
            const initial = { group: key, [step.countInto || "count"]: 0 }
            for (const sum of step.sums) initial[sum.into] = 0
            map.set(key, initial)
          }
          const group = map.get(key)
          group[step.countInto || "count"] += 1
          const parsedSums = {}
          for (const sum of step.sums) {
            parsedSums[sum.into] = readNumeric(row, sum.column, zh, sum.integer === true)
          }
          if (step.countPair) {
            const numerator = parsedSums[step.countPair.numerator]
            const denominator = parsedSums[step.countPair.denominator]
            if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || numerator > denominator) {
              throw flowError("numerator-exceeds-denominator", zh,
                `第 ${row.record} 条数据的分子（${step.countPair.numerator}）大于分母（${step.countPair.denominator}），或计数无效；已拒绝运行。`,
                `Data row ${row.record} has a numerator (${step.countPair.numerator}) greater than its denominator (${step.countPair.denominator}), or an invalid count. The run was refused.`)
            }
          }
          for (const sum of step.sums) group[sum.into] += parsedSums[sum.into]
        }
        groups = [...map.values()]
        traces.push({
          id: step.id, label, operator: step.operator, status: "completed",
          detail: { groupBy: step.groupBy, groups },
        })
        continue
      }
      if (step.operator === "compare_rates") {
        const control = groups.find((group) => group.group === step.control)
        const treatment = groups.find((group) => group.group === step.treatment)
        if (!control || !treatment) {
          const names = groups.map((group) => group.group).join(", ") || "[]"
          throw flowError("group-missing", zh,
            `缺少对照组“${step.control}”或处理组“${step.treatment}”；可用分组：${names}。`,
            `Missing control “${step.control}” or treatment “${step.treatment}”; available groups: ${names}.`)
        }
        for (const key of [step.numerator, step.denominator]) {
          if (!Object.hasOwn(control, key) || !Object.hasOwn(treatment, key)) {
            throw flowError("measure-missing", zh, `比较步骤缺少汇总字段：${key}。`, `Comparison step is missing aggregate field: ${key}.`)
          }
        }
        for (const group of [control, treatment]) {
          if (!Number.isFinite(group[step.denominator]) || group[step.denominator] <= 0) {
            throw flowError("denominator-zero", zh, `分组“${group.group}”的分母不大于 0，无法计算率。`, `Group “${group.group}” has a non-positive denominator; its rate is undefined.`)
          }
          if (group[step.numerator] < 0 || group[step.numerator] > group[step.denominator]) {
            throw flowError("numerator-range", zh, `分组“${group.group}”的事件数不在 0 与分母之间。`, `Group “${group.group}” has an event count outside 0..denominator.`)
          }
        }
        const controlRate = control[step.numerator] / control[step.denominator]
        const treatmentRate = treatment[step.numerator] / treatment[step.denominator]
        const absoluteDiff = treatmentRate - controlRate
        const relativeChange = controlRate === 0 ? null : (treatmentRate - controlRate) / controlRate
        comparison = {
          control: step.control,
          treatment: step.treatment,
          controlRate,
          treatmentRate,
          controlRatePercent: round(controlRate * 100),
          treatmentRatePercent: round(treatmentRate * 100),
          absoluteDifferencePercentagePoints: round(absoluteDiff * 100),
          relativeChangePercent: relativeChange === null ? null : round(relativeChange * 100),
        }
        traces.push({
          id: step.id, label, operator: step.operator, status: "completed",
          detail: {
            controlNumerator: control[step.numerator], controlDenominator: control[step.denominator],
            treatmentNumerator: treatment[step.numerator], treatmentDenominator: treatment[step.denominator],
            absoluteDifferencePercentagePoints: comparison.absoluteDifferencePercentagePoints,
            relativeChangePercent: comparison.relativeChangePercent,
          },
        })
        continue
      }
      if (step.operator === "emit_outputs") {
        const enabled = recipe.artifacts.filter((item) => item.enabled).map((item) => item.filename)
        traces.push({
          id: step.id, label, operator: step.operator, status: "completed",
          detail: { files: [...enabled, "manifest.json"], network: false },
        })
        continue
      }
      throw flowError("operator-missing", zh, `步骤“${label}”使用了不受支持的算子：${step.operator}。`, `Step “${label}” uses an unsupported operator: ${step.operator}.`)
    }
    for (const group of groups) {
      if (group.sown <= 0 || group.germinated < 0 || group.germinated > group.sown) {
        throw flowError("rate-range", zh, `分组“${group.group}”的汇总值无法形成有效比率。`, `Aggregate values for group “${group.group}” do not form a valid rate.`)
      }
    }
    return { traces, originalRows, columns, dedupeStats, filterStats, groups, comparison }
  } catch (error) {
    const message = error?.message || String(error)
    traces.push({
      id: activeStep?.id || "unknown",
      label: activeStep ? stepLabel(zh, activeStep.id) : "unknown",
      operator: activeStep?.operator || "unknown",
      status: "failed",
      error: message,
      detail: {},
    })
    error.trace = traces
    throw error
  }
}

function buildResult({ ctx, runId, target, recipe, params, rowLabel, input, computed, startedAt }) {
  const zh = ctx.zh !== false
  const genericRates = recipe.template === "rates" || Boolean(recipe.mapping)
  const groupRows = computed.groups.map((group) => {
    const rate = group.sown > 0 ? group.germinated / group.sown : null
    return {
      group: group.group,
      pots: group.pots,
      sown: group.sown,
      germinated: group.germinated,
      rate: rate === null ? null : round(rate, 8),
      ratePercent: rate === null ? null : round(rate * 100),
    }
  })
  return {
    schema: RESULT_SCHEMA,
    runId,
    workflow: {
      id: target.id,
      version: target.version,
      digest: target.digest,
      name: target.title,
      engineLock: recipe.engineLock,
    },
    rowLabel,
    params: { ...params },
    ...(recipe.mapping ? { mapping: { ...recipe.mapping } } : {}),
    input: {
      path: input.path,
      digest: input.digest,
      bytes: input.size,
      originalRows: computed.originalRows,
      columns: [...computed.columns],
    },
    pipeline: {
      originalRows: computed.originalRows,
      duplicatesRemoved: computed.dedupeStats.removed,
      duplicateRows: computed.dedupeStats.duplicateRows,
      uniqueRows: computed.dedupeStats.kept,
      excludedFlaggedRows: computed.filterStats.excluded,
      excludedRows: computed.filterStats.excludedRows,
      analyzedRows: computed.filterStats.kept,
      excludeFlag: computed.filterStats.excludeFlag,
    },
    groupRows,
    comparison: computed.comparison,
    interpretation: {
      descriptiveOnly: true,
      limitations: genericRates
        ? say(zh,
          "这是用户 CSV 的描述性两组率比较，不做显著性检验，也不推断因果；只使用所选分组、分子、分母与可选标记列。计数必须是非负整数且分子不超过分母，空单元格不按 0 处理；相同标识对应不同记录时拒绝运行。",
          "This is a descriptive two-group rate comparison of the user's CSV, with no significance test and no causal inference. Only the mapped group, numerator, denominator, and optional flag columns are used. Counts must be non-negative integers with numerator no greater than denominator; blanks are not treated as zero, and conflicting records sharing an identifier are refused.")
        : say(zh,
          "这是虚构样本的描述性比较，不做显著性检验；只按花盆去重并使用萌发相关列。T06 仅缺株高，不因此从萌发统计中剔除；排除污染标记只影响使用该参数的组。",
          "This is a descriptive comparison of a fictional sample, with no significance test. Rows are deduplicated by pot and only germination columns are used. T06 lacks a height value but is not excluded from germination; excluding contamination applies only where that parameter is used."),
    },
    executedAt: Date.now(),
    startedAt,
  }
}

function outputAbsolute(root, relative) {
  const normalized = normalizeRelativePath(relative)
  if (!normalized.startsWith(OUTPUT_ROOT + "/")) throw new Error("Unexpected output path")
  const absolute = path.resolve(root, ...normalized.split("/"))
  const base = path.resolve(root)
  const rel = path.relative(base, absolute)
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("Output escaped project")
  return absolute
}

async function verifyRunFiles(ctx, run) {
  try {
    if (!Array.isArray(run.outputs) || !plainObject(run.outputMeta) || !run.outputs.includes(path.posix.join(OUTPUT_ROOT, run.id, "manifest.json"))) return false
    for (const relative of run.outputs) {
      const meta = run.outputMeta[relative]
      if (!meta || typeof meta.sha256 !== "string") return false
      const absolute = outputAbsolute(ctx.root, relative)
      const info = await lstat(absolute)
      if (!info.isFile() || info.isSymbolicLink()) return false
      const bytes = await readFile(absolute)
      if (bytes.length !== meta.size || sha256(bytes) !== meta.sha256) return false
    }
    return true
  } catch {
    return false
  }
}

async function writeRunOutputs({ ctx, target, recipe, params, rowLabel, input, computed, runId, title, cacheKey, engineDigest, startedAt, attempts }) {
  const zh = ctx.zh !== false
  const rootInfo = await ensureOutputRoot(ctx, zh)
  const enabledArtifacts = recipe.artifacts.filter((item) => item.enabled)
  if (!enabledArtifacts.length) {
    throw flowError("outputs-disabled", zh, "此工作流未开放任何可写入步骤，不能生成可复用运行。", "No output-writing step is enabled, so this workflow cannot produce a reusable run.")
  }
  const result = buildResult({ ctx, runId, target, recipe, params, rowLabel, input, computed, startedAt })
  const files = new Map()
  if (enabledArtifacts.some((item) => item.filename === "results.json")) {
    files.set("results.json", JSON.stringify(result, null, 2) + "\n")
  }
  if (enabledArtifacts.some((item) => item.filename === "summary.csv")) {
    files.set("summary.csv", summaryCsv(result))
  }
  files.set("manifest.json", "")
  const finishedAtEstimate = Date.now()
  const manifest = {
    schema: MANIFEST_SCHEMA,
    runId,
    title,
    projectId: ctx.id,
    workflow: { id: target.id, version: target.version, digest: target.digest, name: target.title, engineLock: recipe.engineLock },
    ...(recipe.mapping ? { mapping: { ...recipe.mapping } } : {}),
    engine: { lock: ENGINE_LOCK, version: ENGINE_VERSION, node: process.versions.node, digest: engineDigest, operators: OPERATOR_VERSIONS },
    idempotencyKey: cacheKey,
    attempt: attempts,
    rowLabel,
    params,
    input: { path: input.path, digest: input.digest, size: input.size },
    startedAt,
    finishedAt: finishedAtEstimate,
    durationMs: Math.max(0, finishedAtEstimate - startedAt),
    enabledArtifacts: enabledArtifacts.map((item) => item.filename),
    artifactDigests: [...files.entries()].filter(([filename]) => filename !== "manifest.json").map(([filename, text]) => {
      const bytes = Buffer.from(text, "utf8")
      return { filename, size: bytes.length, sha256: sha256(bytes) }
    }),
    steps: computed.traces,
    pipeline: result.pipeline,
    comparison: result.comparison,
    networkUsed: false,
    externalCommands: [],
  }
  files.set("manifest.json", JSON.stringify(manifest, null, 2) + "\n")
  const tempName = "." + runId + "." + randomUUID() + ".tmp"
  const tempDir = path.join(rootInfo.absolute, tempName)
  const finalDir = path.join(rootInfo.absolute, runId)
  await mkdir(tempDir, { mode: 0o700 })
  try {
    for (const [filename, content] of files) {
      await writeFile(path.join(tempDir, filename), Buffer.from(content, "utf8"), { flag: "wx", mode: 0o600 })
    }
    await ctx.assertCurrent?.()
    const exists = await lstat(finalDir).then(() => true).catch(() => false)
    if (exists) throw flowError("run-id-collision", zh, "运行输出目录已存在，未覆盖任何文件。", "A run output directory already exists; nothing was overwritten.")
    await rename(tempDir, finalDir)
    const outputs = []
    const outputMeta = {}
    for (const filename of files.keys()) {
      const relative = path.posix.join(OUTPUT_ROOT, runId, filename)
      const absolute = path.join(finalDir, filename)
      const info = await lstat(absolute)
      if (!info.isFile() || info.isSymbolicLink()) throw new Error("Output verification failed")
      const bytes = await readFile(absolute)
      outputMeta[relative] = { filename, size: bytes.length, sha256: sha256(bytes) }
      outputs.push(relative)
    }
    return { result, manifest, outputs, outputMeta, completedAt: Date.now(), trace: computed.traces }
  } catch (error) {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}

function cacheKeyFor({ ctx, target, recipe, params, inputDigest, engineDigest }) {
  return sha256(canonical({
    schema: "scinexus.flows.idempotency.v1",
    project: ctx.id,
    recipe: recipeDigest(recipe),
    workflowVersion: target.version,
    params,
    inputDigest,
    engineDigest,
    artifacts: recipe.artifacts.filter((item) => item.enabled).map((item) => item.filename),
  }))
}

async function findReusableRun(ctx, store, cacheKey) {
  for (let index = store.runs.length - 1; index >= 0; index -= 1) {
    const run = store.runs[index]
    if (run.status !== "completed" || run.cacheKey !== cacheKey) continue
    if (await verifyRunFiles(ctx, run)) return run
  }
  return null
}

async function executeTargetRun(ctx, store, target, rawPayload, options = {}) {
  const zh = ctx.zh !== false
  const payload = rawPayload || {}
  const row = options.row || null
  const params = normalizeParams(target.recipe, row ? row.params : payload.params, zh, target.kind === "saved")
  const rowLabel = cleanName(row?.label ?? payload.rowLabel, say(zh, "主分析", "Main analysis"))
  const preflight = await preflightTarget(ctx, target, { inputPath: payload.inputPath, params }, zh)
  if (!preflight.ready) {
    const details = preflight.missing.map((item) => item.message).join(" ")
    const error = flowError("preflight-blocked", zh, "运行前检查未通过：" + details, "Preflight did not pass: " + details)
    error.preflight = preflight
    throw error
  }
  const input = preflight.input
  const engineDigest = preflight.engine.digest
  const cacheKey = cacheKeyFor({ ctx, target, recipe: target.recipe, params, inputDigest: input.digest, engineDigest })
  if (!options.forceNew) {
    const existing = await findReusableRun(ctx, store, cacheKey)
    if (existing) return { reused: true, run: existing, preflight, cacheKey, engineDigest }
  }
  const runId = "run-" + Date.now().toString(36) + "-" + randomUUID().slice(0, 8)
  const startedAt = Date.now()
  const title = target.title + " · " + rowLabel
  const attempts = (options.attempts || 0) + 1
  const run = {
    id: runId,
    title,
    workflowId: target.kind === "saved" ? target.id : "starter",
    template: target.kind === "starter" ? "seedling" : null,
    workflowVersion: target.version,
    workflowDigest: target.digest,
    rowLabel,
    status: "running",
    params: { ...params },
    inputPath: input.path,
    inputDigest: input.digest,
    inputs: [input.path],
    outputs: [],
    outputMeta: {},
    result: null,
    trace: [],
    error: "",
    attempts,
    engineDigest,
    cacheKey,
    recipe: clone(target.recipe),
    createdAt: startedAt,
    startedAt,
    completedAt: null,
    receipt: null,
  }
  store.runs.push(run)
  await saveStore(ctx, store)
  let computed
  try {
    // Re-open the digest-pinned file immediately before compute. The path and digest were checked by preflight.
    const absolute = await ctx.file(input.path)
    const bytes = await readFile(absolute)
    if (sha256(bytes) !== input.digest) {
      throw flowError("input-changed", zh, "输入在预检后发生了变化，本次未执行；请重新预检。", "The input changed after preflight, so nothing was computed. Run preflight again.")
    }
    const table = csvParse(bytes.toString("utf8"), zh)
    computed = computeRecipe(target.recipe, params, { path: input.path, digest: input.digest, size: input.size, table }, zh)
  } catch (error) {
    run.status = "failed"
    run.error = error?.message || String(error)
    run.trace = error?.trace || [{ id: "read_source", label: stepLabel(zh, "read_source"), operator: "read_table", status: "failed", error: run.error }]
    run.completedAt = Date.now()
    await saveStore(ctx, store)
    return { reused: false, run, preflight, cacheKey, engineDigest }
  }
  try {
    const written = await writeRunOutputs({
      ctx, target, recipe: target.recipe, params, rowLabel, input, computed, runId, title, cacheKey,
      engineDigest, startedAt, attempts,
    })
    run.status = "completed"
    run.result = written.result
    run.trace = written.trace
    run.outputs = written.outputs
    run.outputMeta = written.outputMeta
    run.completedAt = written.completedAt
    run.receipt = {
      schema: "scinexus.flows.receipt.v1",
      runId,
      idempotencyKey: cacheKey,
      workflowDigest: target.digest,
      inputDigest: input.digest,
      engineDigest,
      outputs: written.outputs,
      manifestSha256: written.outputMeta[path.posix.join(OUTPUT_ROOT, runId, "manifest.json")].sha256,
      verified: true,
    }
    await saveStore(ctx, store)
    return { reused: false, run, preflight, cacheKey, engineDigest }
  } catch (error) {
    run.status = "failed"
    run.error = error?.message || String(error)
    run.trace = computed.traces
    run.completedAt = Date.now()
    await saveStore(ctx, store)
    return { reused: false, run, preflight, cacheKey, engineDigest }
  }
}

async function requireConfirm(ctx, payload, title, detail, zh) {
  if (payload?.confirmed !== true) {
    throw flowError("confirmation-required", zh, "请先阅读确认内容，再进行确认。", "Review the confirmation details and confirm explicitly first.")
  }
  if (typeof ctx.confirm === "function") {
    const ok = await ctx.confirm(title, detail)
    if (!ok) throw flowError("cancelled", zh, "已取消，没有保存或运行任何内容。", "Cancelled. Nothing was saved or run.")
  }
}

function paramsText(recipe, params, zh) {
  return recipe.params.map((item) => {
    const option = item.options.find((entry) => entry.value === params[item.id])
    return say(zh, item.labelZh, item.labelEn) + "=" + say(zh, option?.labelZh || params[item.id], option?.labelEn || params[item.id])
  }).join("; ")
}

async function buildDraft(ctx, run) {
  const zh = ctx.zh !== false
  const recipe = run.recipe
  const rows = defaultRows(recipe, zh)
  const allSteps = recipe.steps.map((step) => step.id)
  const currentOptions = recipe.params.filter((item) => item.tunable).map((item) => item.id)
  return {
    sourceRunId: run.id,
    sourceTitle: run.title,
    sourceParams: { ...run.params },
    sourceReceipt: clone(run.receipt),
    template: recipe.template || (recipe.mapping ? "rates" : "seedling"),
    ...(recipe.mapping ? { mapping: { ...recipe.mapping } } : {}),
    name: recipe.name,
    description: recipe.description,
    version: ENGINE_VERSION,
    recipeDigest: recipeDigest(recipe),
    input: {
      id: recipe.input.id,
      label: say(zh, recipe.input.labelZh, recipe.input.labelEn),
      default: run.inputPath,
      replaceable: recipe.input.replaceable === true,
      requiredColumns: [...recipe.input.requiredColumns],
    },
    params: recipe.params.map((item) => ({ ...parameterView(zh, item), tunable: item.tunable === true })),
    steps: publicSteps(recipe, zh),
    artifacts: recipe.artifacts.map((item) => ({
      filename: item.filename,
      label: say(zh, item.labelZh, item.labelEn),
      enabled: item.enabled === true,
      required: item.required === true,
    })),
    options: {
      replaceInput: recipe.input.replaceable === true,
      tunable: currentOptions,
      outputs: recipe.artifacts.filter((item) => item.enabled).map((item) => item.filename),
    },
    defaultRows: rows,
    impact: {
      plannedRuns: rows.length,
      input: {
        affectedSteps: allSteps,
        plannedRuns: rows.length,
        note: say(zh,
          "开放替换输入后，输入内容变化会使参数相同、依赖该输入的运行失效；未变化的组仍可幂等复用。",
          "With replaceable input, a content change invalidates runs that use that input; unchanged groups can still reuse receipts idempotently."),
      },
      params: recipe.params.map((item) => ({
        id: item.id,
        label: say(zh, item.labelZh, item.labelEn),
        affectedSteps: [...item.affectedSteps],
        plannedRuns: rows.length,
        note: say(zh,
          "只影响依赖该参数的步骤；矩阵中只有参数或输入发生变化的组需要重算，其余组复用已完成输出。",
          "Only steps that depend on this parameter are affected. In the matrix, only groups whose parameters or inputs change are recomputed; other groups reuse completed outputs."),
      })),
      outputs: recipe.artifacts.map((item) => ({
        filename: item.filename,
        label: say(zh, item.labelZh, item.labelEn),
        stepId: "emit_outputs",
      })),
      networkSteps: [],
      ruleSteps: recipe.steps.filter((step) => !["read_table", "emit_outputs"].includes(step.operator)).map((step) => ({
        id: step.id,
        operator: step.operator,
        operatorVersion: step.operatorVersion,
        network: false,
      })),
    },
  }
}

function replacementRecipe(run, payload, zh) {
  const recipe = clone(run.recipe)
  const rawName = payload.name
  if (rawName !== undefined && typeof rawName !== "string") {
    throw flowError("name-invalid", zh, "工作流名称必须是文字。", "The workflow name must be text.")
  }
  recipe.name = cleanName(rawName, run.recipe.name)
  if (typeof payload.replaceInput !== "boolean") {
    throw flowError("input-option", zh, "请明确选择是否允许替换输入。", "Choose explicitly whether input may be replaced.")
  }
  recipe.input.replaceable = payload.replaceInput
  recipe.input.default = run.inputPath
  if (!Array.isArray(payload.tunable)) {
    throw flowError("tunable-invalid", zh, "请提供可调参数列表。", "Provide the list of tunable parameters.")
  }
  const allowedParams = new Set(recipe.params.map((item) => item.id))
  const tunable = new Set()
  for (const id of payload.tunable) {
    if (typeof id !== "string" || !allowedParams.has(id)) {
      throw flowError("tunable-invalid", zh, "可调参数列表包含未知参数。", "The tunable list contains an unknown parameter.")
    }
    tunable.add(id)
  }
  for (const item of recipe.params) item.tunable = tunable.has(item.id)
  if (!Array.isArray(payload.outputs)) {
    throw flowError("outputs-invalid", zh, "请提供可写入的输出列表。", "Provide the list of outputs that may be written.")
  }
  const selectedOutputs = new Set()
  const knownOutputs = new Set(recipe.artifacts.map((item) => item.filename))
  for (const filename of payload.outputs) {
    if (typeof filename !== "string" || !knownOutputs.has(filename)) {
      throw flowError("outputs-invalid", zh, "输出列表包含未知文件。", "The output list contains an unknown file.")
    }
    selectedOutputs.add(filename)
  }
  if (!selectedOutputs.size) {
    throw flowError("outputs-empty", zh,
      "至少保留一个写入步骤才能保存为可重跑工作流；只留说明不能运行。请勾选至少一个输出。",
      "Keep at least one write step to save a runnable workflow. A note alone cannot run; select at least one output.")
  }
  for (const item of recipe.artifacts) item.enabled = selectedOutputs.has(item.filename)
  return recipe
}

async function handleRun(ctx, payload, zh) {
  const store = await loadStore(ctx)
  const target = targetFor(ctx, store, payload)
  const preflight = await preflightTarget(ctx, target, payload, zh)
  if (!preflight.ready) {
    const details = preflight.missing.map((item) => item.message).join(" ")
    const error = flowError("preflight-blocked", zh, "运行前检查未通过：" + details, "Preflight did not pass: " + details)
    error.preflight = preflight
    throw error
  }
  const params = preflight.params
  const detail = [
    say(zh, `工作流：${target.title} v${target.version}`, `Workflow: ${target.title} v${target.version}`),
    say(zh, `输入：${preflight.input.path}（只读，${preflight.input.rows} 条数据）`, `Input: ${preflight.input.path} (read-only, ${preflight.input.rows} data rows)`),
    say(zh, `参数：${paramsText(target.recipe, params, zh)}`, `Parameters: ${paramsText(target.recipe, params, zh)}`),
    say(zh, `算子：${target.recipe.steps.map((step) => step.operator).join(" → ")}`, `Operators: ${target.recipe.steps.map((step) => step.operator).join(" → ")}`),
    say(zh, `输出：${OUTPUT_ROOT}/<新运行 ID>/，不覆盖输入或旧运行；不调用模型、不联网、不执行命令。`, `Outputs: ${OUTPUT_ROOT}/<new run ID>/. Inputs and earlier runs are not overwritten. No model call, network, or command execution.`),
  ].join("\n")
  await requireConfirm(ctx, payload, say(zh, "确认在本地运行这个受限工作流？", "Run this restricted local workflow?"), detail, zh)
  const token = `${ctx.id}:${preflight.engine.digest}:${sha256(canonical({ target: target.id, params, input: preflight.input.digest }))}`
  if (activeRuns.has(token)) throw flowError("run-busy", zh, "相同参数的运行正在进行，请等待完成。", "An identical run is already in progress. Wait for it to finish.")
  activeRuns.add(token)
  try {
    const outcome = await executeTargetRun(ctx, store, target, { ...payload, params }, {})
    return {
      reused: outcome.reused,
      run: publicRun(outcome.run),
      preflight: outcome.preflight || preflight,
      message: outcome.reused
        ? say(zh, "输入、参数、算子与环境均与已完成收据一致；本次复用原输出，没有重新计算。", "Input, parameters, operators, and environment match a completed receipt. The existing output was reused without recomputation.")
        : outcome.run.status === "completed"
          ? say(zh, "已完成受限运行并写入独立输出目录。", "The restricted run completed and wrote to an isolated output directory.")
          : say(zh, "运行失败；失败原因和已完成步骤已记录，没有生成可复用收据。", "The run failed. Its reason and completed steps were recorded, with no reusable receipt."),
    }
  } finally {
    activeRuns.delete(token)
  }
}

async function handleSolidify(ctx, payload, zh) {
  if (typeof payload.runId !== "string" || !payload.runId) throw flowError("run-required", zh, "请从一次成功的运行生成草案。", "Create a draft from a successful run first.")
  const store = await loadStore(ctx)
  const run = findRun(store, payload.runId, zh)
  if (run.status !== "completed" || !run.receipt?.verified) {
    throw flowError("receipt-incomplete", zh,
      "这次运行没有完整成功收据，只能作为说明查看，不能保存为可一键运行的工作流。",
      "This run has no complete successful receipt. It can be read as a note but cannot be saved as a runnable workflow.")
  }
  if (!await verifyRunFiles(ctx, run)) {
    throw flowError("receipt-corrupt", zh, "运行输出已缺失或与收据不一致，不能作为固化依据。", "The run outputs are missing or no longer match the receipt, so they cannot be used to solidify a workflow.")
  }
  const recipe = replacementRecipe(run, payload, zh)
  const rows = defaultRows(recipe, zh)
  const allSteps = recipe.steps.map((step) => step.id)
  const affectedParams = recipe.params.filter((item) => item.tunable).map((item) => ({
    label: say(zh, item.labelZh, item.labelEn),
    steps: item.affectedSteps.map((id) => stepLabel(zh, id)).join("、"),
  }))
  const enabledFiles = recipe.artifacts.filter((item) => item.enabled).map((item) => item.filename)
  const detail = [
    say(zh, `名称：${recipe.name} v${ENGINE_VERSION}`, `Name: ${recipe.name} v${ENGINE_VERSION}`),
    say(zh, `可替换输入：${recipe.input.replaceable ? "允许替换（默认 " + run.inputPath + "）" : "固定为 " + run.inputPath}`, `Replaceable input: ${recipe.input.replaceable ? "allowed (default " + run.inputPath + ")" : "fixed at " + run.inputPath}`),
    say(zh, `可调参数：${affectedParams.length ? affectedParams.map((item) => item.label + " → " + item.steps).join("；") : "无（矩阵只运行默认参数）"}`, `Tunable parameters: ${affectedParams.length ? affectedParams.map((item) => item.label + " → " + item.steps).join("; ") : "none (matrix runs defaults only)"}`),
    say(zh, `允许写入：${enabledFiles.join("、")}，另保存系统收据 manifest.json`, `Allowed writes: ${enabledFiles.join(", ")}, plus the system receipt manifest.json`),
    say(zh, `受影响步骤：共 ${allSteps.length} 步；默认矩阵 ${rows.length} 组。参数或输入未变化的组可复用收据，发生变化时只重算受影响组。`, `Affected steps: ${allSteps.length}; default matrix: ${rows.length} groups. Unchanged groups can reuse receipts; only affected groups recompute when parameters or inputs change.`),
    say(zh, "访问网络：无。运行任意命令：无。不自动调用模型或独立审查。", "Network steps: none. Arbitrary commands: none. No automatic model or independent-review call."),
  ].join("\n")
  await requireConfirm(ctx, payload, say(zh, "确认保存为可复用工作流？", "Save as a reusable workflow?"), detail, zh)
  const digest = recipeDigest(recipe)
  const id = "wf-" + digest.slice(0, 16)
  const existing = store.workflows.find((item) => item.id === id)
  if (existing) {
    return { reused: true, workflow: publicWorkflow(existing, zh), message: say(zh, "相同步骤、参数权限与输出范围已经固化，沿用原工作流。", "A workflow with the same steps, parameter permissions, and outputs is already saved; it was reused.") }
  }
  const workflow = { id, version: ENGINE_VERSION, digest, engineLock: recipe.engineLock, recipe, createdAt: Date.now(), sourceRunId: run.id }
  store.workflows.push(workflow)
  await saveStore(ctx, store)
  return { reused: false, workflow: publicWorkflow(workflow, zh), message: say(zh, "已手动确认并保存到本项目工作流库。成功写入不会自动触发运行。", "Confirmed and saved to this project's workflow library. Saving does not trigger execution.") }
}

async function handleMatrixStart(ctx, payload, zh) {
  const store = await loadStore(ctx)
  const workflow = findWorkflow(store, payload.workflowId, zh)
  const target = targetFor(ctx, store, { workflowId: workflow.id })
  const inputPath = resolveInputForTarget(ctx, target, payload, zh)
  const groups = normalizeMatrixRows(workflow.recipe, payload.rows, zh, true)
  const preflight = await preflightTarget(ctx, target, { inputPath, params: groups[0].params }, zh)
  if (!preflight.ready) {
    const details = preflight.missing.map((item) => item.message).join(" ")
    const error = flowError("preflight-blocked", zh, "建立矩阵前检查未通过：" + details, "Preflight failed before creating the matrix: " + details)
    error.preflight = preflight
    throw error
  }
  const detail = [
    say(zh, `工作流：${workflow.recipe.name} v${workflow.version}`, `Workflow: ${workflow.recipe.name} v${workflow.version}`),
    say(zh, `输入：${inputPath}（只读）`, `Input: ${inputPath} (read-only)`),
    say(zh, `参数矩阵：${groups.length} 组`, `Parameter matrix: ${groups.length} group${groups.length === 1 ? "" : "s"}`),
    ...groups.map((group) => `  ${group.label} — ${paramsText(workflow.recipe, group.params, zh)}`),
    say(zh, `每组独立输出到 ${OUTPUT_ROOT}/<运行 ID>/；只有点击运行或确认继续时才计算。相同输入、参数、算子与环境的已完成组会复用收据，不重复执行。`, `Each group writes to its own ${OUTPUT_ROOT}/<run ID>/ directory. Nothing is computed until you run or confirm continuation. Completed groups with identical input, parameters, operators, and environment reuse receipts without rerunning.`),
  ].join("\n")
  await requireConfirm(ctx, payload, say(zh, "确认建立本地参数矩阵？", "Create this local parameter matrix?"), detail, zh)
  const now = Date.now()
  const batch = {
    id: "batch-" + now.toString(36) + "-" + randomUUID().slice(0, 8),
    workflowId: workflow.id,
    workflowName: workflow.recipe.name,
    workflowVersion: workflow.version,
    workflowDigest: workflow.digest,
    inputPath,
    status: "planned",
    recovery: "",
    groups,
    createdAt: now,
    updatedAt: now,
  }
  store.batches.push(batch)
  await saveStore(ctx, store)
  return { batch: publicBatch(batch), preflight, message: say(zh, "矩阵已建立，尚未运行任何组。", "The matrix was created. No group has run yet.") }
}

function settleBatchStatus(batch) {
  if (batch.groups.some((group) => ["pending", "running"].includes(group.status))) return "paused"
  if (batch.groups.some((group) => group.status === "failed")) return "failed"
  return "completed"
}

async function handleBatchStep(ctx, payload, zh) {
  const store = await loadStore(ctx)
  const batch = findBatch(store, payload.batchId, zh)
  if (batch.status === "completed") {
    return { batch: publicBatch(batch), group: null, run: null, reused: false, message: say(zh, "该矩阵的所有组已经完成，没有重复执行。", "Every group in this matrix is already complete; nothing was rerun.") }
  }
  if (batch.status === "failed") {
    return { batch: publicBatch(batch), group: null, run: null, reused: false, message: say(zh, "该批次没有待运行组；失败原因保留在对应组。", "This batch has no pending groups; failure reasons remain on their groups.") }
  }
  if (batch.status === "interrupted") {
    throw flowError("batch-interrupted", zh, "该批次已中断；请确认继续后再运行剩余组。", "This batch is interrupted. Confirm continuation before running remaining groups.")
  }
  const group = batch.groups.find((item) => item.status === "pending")
  if (!group) {
    batch.status = settleBatchStatus(batch)
    batch.updatedAt = Date.now()
    await saveStore(ctx, store)
    return { batch: publicBatch(batch), group: null, run: null, reused: false, message: say(zh, "没有待运行组。", "There are no pending groups.") }
  }
  const lock = `${ctx.id}:${batch.id}`
  if (activeBatches.has(lock)) throw flowError("batch-busy", zh, "这个批次正在运行，请等待当前组完成。", "This batch is already running. Wait for the current group to finish.")
  activeBatches.add(lock)
  const target = targetFor(ctx, store, { workflowId: batch.workflowId })
  const previousStatus = batch.status
  try {
    batch.status = "running"
    batch.currentGroupId = group.id
    group.status = "running"
    group.message = say(zh, "正在执行", "Running")
    batch.updatedAt = Date.now()
    await saveStore(ctx, store)
    const result = await executeTargetRun(ctx, store, target, { inputPath: batch.inputPath }, { row: group })
    group.runId = result.run.id
    group.reused = result.reused === true
    group.status = result.run.status === "completed" ? "completed" : "failed"
    group.message = result.run.status === "completed"
      ? result.reused
        ? say(zh, "复用已完成收据，未重新计算", "Reused completed receipt; not recomputed")
        : say(zh, "完成，已写入独立输出目录", "Completed in an isolated output directory")
      : result.run.error || say(zh, "执行失败", "Execution failed")
    batch.currentGroupId = null
    batch.status = settleBatchStatus(batch)
    batch.updatedAt = Date.now()
    await saveStore(ctx, store)
    return { batch: publicBatch(batch), group: clone(group), run: publicRun(result.run), reused: result.reused === true }
  } catch (error) {
    // The run never started or persistence was interrupted. Preserve the completed groups and leave this one pending.
    group.status = "pending"
    group.message = error?.message || String(error)
    batch.currentGroupId = null
    batch.status = previousStatus === "planned" ? "paused" : previousStatus
    batch.updatedAt = Date.now()
    await saveStore(ctx, store).catch(() => {})
    error.batch = publicBatch(batch)
    throw error
  } finally {
    activeBatches.delete(lock)
  }
}

async function handleBatchInterrupt(ctx, payload, zh) {
  const store = await loadStore(ctx)
  const batch = findBatch(store, payload.batchId, zh)
  const lock = `${ctx.id}:${batch.id}`
  if (activeBatches.has(lock)) throw flowError("batch-busy", zh, "当前组正在执行，完成后再中断。", "The current group is running; wait for it to finish before interrupting.")
  if (batch.status === "completed") throw flowError("batch-completed", zh, "该批次已经完成，无需中断。", "This batch is already complete.")
  if (batch.status === "interrupted") return { batch: publicBatch(batch), message: say(zh, "该批次已处于中断状态。", "This batch is already interrupted.") }
  batch.status = "interrupted"
  batch.updatedAt = Date.now()
  batch.interruptedAt = Date.now()
  batch.recovery = say(zh, "已保留已完成组；其余组尚未完成。确认继续前不会执行。", "Completed groups are kept; remaining groups have not finished. Nothing runs until you confirm continuation.")
  await saveStore(ctx, store)
  return { batch: publicBatch(batch), message: say(zh, "已在此中断。已完成组保留，继续前需要你确认。", "Interrupted here. Completed groups are kept, and continuation requires your confirmation.") }
}

async function handleBatchResume(ctx, payload, zh) {
  const store = await loadStore(ctx)
  const batch = findBatch(store, payload.batchId, zh)
  if (batch.status === "completed" || batch.status === "failed") {
    return { batch: publicBatch(batch), reusedGroupIds: batch.groups.filter((group) => group.status === "completed").map((group) => group.id), executedGroupIds: [], message: say(zh, "该批次没有可继续的未完成组。", "This batch has no unfinished groups to continue.") }
  }
  const lock = `${ctx.id}:${batch.id}`
  if (activeBatches.has(lock)) throw flowError("batch-busy", zh, "这个批次正在运行。", "This batch is already running.")
  const target = targetFor(ctx, store, { workflowId: batch.workflowId })
  const first = batch.groups.find((group) => group.status === "pending") || batch.groups[0]
  const preflight = await preflightTarget(ctx, target, { inputPath: batch.inputPath, params: first.params }, zh)
  if (!preflight.ready) {
    const details = preflight.missing.map((item) => item.message).join(" ")
    const error = flowError("preflight-blocked", zh, "继续前检查未通过：" + details, "Preflight failed before continuing: " + details)
    error.preflight = preflight
    throw error
  }
  const pendingCount = batch.groups.filter((group) => ["pending", "running"].includes(group.status)).length
  const completedCount = batch.groups.filter((group) => group.status === "completed").length
  const detail = [
    say(zh, `批次：${batch.workflowName} v${batch.workflowVersion}`, `Batch: ${batch.workflowName} v${batch.workflowVersion}`),
    say(zh, `输入：${batch.inputPath}`, `Input: ${batch.inputPath}`),
    say(zh, `已完成 ${completedCount} 组，待完成 ${pendingCount} 组；确认后先核对已完成收据与依赖，再运行未完成或受影响的组。`, `${completedCount} group(s) completed, ${pendingCount} unfinished. After confirmation, completed receipts and dependencies are checked before running unfinished or affected groups.`),
    say(zh, "不会重发到外部服务；只在本机运行受限声明式算子，每组写入独立输出。", "Nothing is sent to an external service. Only local restricted declarative operators run, each group writing isolated outputs."),
  ].join("\n")
  await requireConfirm(ctx, payload, say(zh, "确认继续这个矩阵的剩余组？", "Continue the remaining groups in this matrix?"), detail, zh)
  activeBatches.add(lock)
  const reusedGroupIds = []
  const executedGroupIds = []
  try {
    batch.status = "running"
    batch.recovery = ""
    batch.updatedAt = Date.now()
    await saveStore(ctx, store)
    for (const group of batch.groups) {
      if (ctx.signal?.aborted) {
        throw flowError("project-changed", zh, "项目已切换，批次已中断；重新进入后需要确认才能继续。", "The project changed and the batch was interrupted. Re-entering requires confirmation to continue.")
      }
      if (group.status === "failed") continue
      if (group.status === "completed" && group.runId) {
        const prior = store.runs.find((run) => run.id === group.runId)
        const currentEngineDigest = preflight.engine.digest
        const currentKey = cacheKeyFor({
          ctx, target, recipe: target.recipe, params: group.params,
          inputDigest: preflight.input.digest, engineDigest: currentEngineDigest,
        })
        if (prior?.status === "completed" && prior.cacheKey === currentKey && await verifyRunFiles(ctx, prior)) {
          reusedGroupIds.push(group.id)
          group.reused = true
          group.message = say(zh, "已完成且依赖未变；确认继续时未重复执行", "Complete with unchanged dependencies; not rerun on continuation")
          continue
        }
        group.status = "pending"
        group.runId = null
        group.reused = false
        group.message = say(zh, "输入、参数或环境已变化，需要重新计算", "Input, parameters, or environment changed; recompute required")
      }
      if (group.status !== "pending") continue
      batch.currentGroupId = group.id
      group.status = "running"
      group.message = say(zh, "正在执行", "Running")
      batch.updatedAt = Date.now()
      await saveStore(ctx, store)
      const result = await executeTargetRun(ctx, store, target, { inputPath: batch.inputPath }, { row: group })
      group.runId = result.run.id
      group.reused = result.reused === true
      group.status = result.run.status === "completed" ? "completed" : "failed"
      group.message = result.run.status === "completed"
        ? result.reused
          ? say(zh, "命中幂等收据，未重复执行", "Reused idempotent receipt; not executed again")
          : say(zh, "完成，已写入独立输出目录", "Completed in an isolated output directory")
        : result.run.error || say(zh, "执行失败", "Execution failed")
      if (result.reused) reusedGroupIds.push(group.id)
      else executedGroupIds.push(group.id)
      batch.currentGroupId = null
      batch.updatedAt = Date.now()
      await saveStore(ctx, store)
      // Yield between groups so a project switch or appearance event is not starved by the local loop.
      await new Promise((resolve) => setImmediate(resolve))
    }
    batch.currentGroupId = null
    batch.status = settleBatchStatus(batch)
    batch.updatedAt = Date.now()
    await saveStore(ctx, store)
    return {
      batch: publicBatch(batch),
      reusedGroupIds,
      executedGroupIds,
      message: say(zh,
        `继续完成：${executedGroupIds.length} 组新计算，${reusedGroupIds.length} 组复用已完成收据。`,
        `Continuation finished: ${executedGroupIds.length} group(s) computed, ${reusedGroupIds.length} reused from completed receipts.`),
    }
  } catch (error) {
    // If the context is still current, leave a durable interrupted state. On project switch the stored running state is normalized on reopen.
    if (!ctx.signal?.aborted) {
      batch.currentGroupId = null
      for (const group of batch.groups) {
        if (group.status === "running") {
          group.status = "pending"
          group.message = say(zh, "上次执行中断，确认后可重试此组", "The previous attempt was interrupted; confirm to retry this group")
        }
      }
      batch.status = "interrupted"
      batch.recovery = error?.message || say(zh, "执行中断，未完成组保留待继续。", "Interrupted; unfinished groups remain pending.")
      batch.updatedAt = Date.now()
      await saveStore(ctx, store).catch(() => {})
    }
    error.batch = publicBatch(batch)
    throw error
  } finally {
    activeBatches.delete(lock)
  }
}

async function handleCompare(ctx, payload, zh) {
  const store = await loadStore(ctx)
  if (typeof payload.runId !== "string" || !payload.runId) throw flowError("run-required", zh, "请选择一条已完成运行来做复现对比。", "Choose a completed run for reproduction comparison.")
  const run = findRun(store, payload.runId, zh)
  if (run.status !== "completed") {
    throw flowError("run-not-completed", zh, "只有带完成收据的运行可以做复现对比。", "Only a run with a completion receipt can be compared for reproduction.")
  }
  const engine = currentEngine()
  const recipeNow = recipeDigest(run.recipe)
  const checks = []
  const addCheck = (id, label, stored, current, match) => checks.push({ id, label, stored, current, match: Boolean(match) })
  addCheck("engine-lock", say(zh, "算子引擎锁", "Operator engine lock"), run.recipe.engineLock, ENGINE_LOCK, run.recipe.engineLock === ENGINE_LOCK)
  addCheck("runtime", say(zh, "运行环境指纹（Node 与算子版本）", "Runtime fingerprint (Node and operator versions)"), run.engineDigest, engine.digest, run.engineDigest === engine.digest)
  addCheck("workflow", say(zh, "工作流配方摘要", "Workflow recipe digest"), run.workflowDigest, recipeNow, run.workflowDigest === recipeNow)
  const storedParams = run.result?.params || run.params
  addCheck("params", say(zh, "参数", "Parameters"), canonical(run.params || {}), canonical(storedParams || {}), canonical(run.params || {}) === canonical(storedParams || {}))
  let currentInputDigest = null
  let inputMissing = null
  try {
    const absolute = await ctx.file(run.inputPath)
    const bytes = await readFile(absolute)
    if (bytes.length > MAX_INPUT_BYTES) {
      inputMissing = say(zh, "当前输入超过大小上限，未计算摘要。", "The current input exceeds the size limit; no digest was computed.")
    } else {
      currentInputDigest = sha256(bytes)
    }
  } catch {
    inputMissing = say(zh, `当前找不到或无法读取输入“${run.inputPath}”。`, `The current input “${run.inputPath}” is missing or unreadable.`)
  }
  addCheck("input", say(zh, "输入内容摘要", "Input content digest"), run.inputDigest, currentInputDigest || inputMissing || "unavailable", currentInputDigest !== null && currentInputDigest === run.inputDigest)
  const outputs = []
  for (const relative of run.outputs || []) {
    const stored = run.outputMeta?.[relative]?.sha256 || ""
    let current = null
    let state = "missing"
    try {
      const absolute = outputAbsolute(ctx.root, relative)
      const info = await lstat(absolute)
      if (info.isFile() && !info.isSymbolicLink()) {
        const bytes = await readFile(absolute)
        current = sha256(bytes)
        state = current === stored ? "identical" : "changed"
      }
    } catch {
      state = "missing"
    }
    outputs.push({ path: relative, stored, current, status: state, match: state === "identical" })
  }
  addCheck("outputs", say(zh, "输出文件收据", "Output file receipts"), `${(run.outputs || []).length} 个已记录摘要`, `${outputs.filter((item) => item.match).length} 个一致`, outputs.length > 0 && outputs.every((item) => item.match))
  const status = checks.every((item) => item.match) ? "identical" : "differs"
  return {
    runId: run.id,
    status,
    identical: status === "identical",
    reusable: status === "identical",
    checks,
    outputs,
    checkedAt: Date.now(),
    note: status === "identical"
      ? say(zh, "当前算子、参数、输入内容与输出摘要都与本次收据一致；相同运行会复用此收据，不再重算。这只说明本地依赖一致，不是科学结论正确性的证明。", "Current operators, parameters, input content, and output digests match this receipt. An identical run reuses it without recomputation. This establishes local dependency agreement, not the truth of a scientific claim.")
      : say(zh, "当前状态与收据存在差异；这张旧收据不能标为当前复现结果。请按变化项重新运行或处理缺件。", "Current state differs from the receipt. This older receipt cannot be presented as a current reproduction. Rerun or resolve missing pieces according to the changes."),
  }
}

async function publicState(ctx, zh) {
  const store = await loadStore(ctx)
  const engine = currentEngine()
  const starterRecipe = seedlingRecipe(zh)
  return {
    engine,
    starter: {
      id: "starter",
      version: ENGINE_VERSION,
      ...publicRecipe(starterRecipe, zh),
    },
    workflows: store.workflows.map((workflow) => publicWorkflow(workflow, zh)),
    runs: [...store.runs].sort((left, right) => (right.createdAt || 0) - (left.createdAt || 0)).map(publicRun),
    batches: [...store.batches].sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0)).map(publicBatch),
  }
}

export async function handle(action, payload = {}, ctx) {
  if (!ctx || typeof action !== "string") throw flowError("invalid", true, "无效的工作流请求。", "Invalid workflow request.")
  const zh = ctx.zh !== false
  const input = plainObject(payload) ? payload : {}
  await ctx.assertCurrent?.()
  switch (action) {
    case "flows.state":
      return publicState(ctx, zh)
    case "flows.pickInput": {
      if (typeof ctx.pick !== "function") throw flowError("pick-unavailable", zh, "当前环境不能选择本地文件。", "Local file selection is unavailable.")
      const chosen = await ctx.pick(say(zh, "选择项目内的虚构或本地 CSV 表格", "Choose a project CSV table"), ["csv"])
      if (!chosen) return null
      return { path: normalizeRelativePath(chosen) }
    }
    case "flows.preflight": {
      const store = await loadStore(ctx)
      const target = targetFor(ctx, store, input)
      return preflightTarget(ctx, target, input, zh)
    }
    case "flows.run":
      return handleRun(ctx, input, zh)
    case "flows.draft": {
      if (typeof input.runId !== "string") throw flowError("run-required", zh, "请先从一次成功运行生成草案。", "Create a draft from a successful run first.")
      const store = await loadStore(ctx)
      const run = findRun(store, input.runId, zh)
      if (run.status !== "completed" || !run.receipt?.verified) {
        throw flowError("receipt-incomplete", zh, "这次运行没有完整成功收据，只能查看说明，不能生成可运行草案。", "This run has no complete successful receipt, so it can only be read as a note and cannot produce a runnable draft.")
      }
      if (!await verifyRunFiles(ctx, run)) throw flowError("receipt-corrupt", zh, "运行收据或输出缺失，请重新运行成功后再生成草案。", "The run receipt or outputs are missing; complete a verified run before creating a draft.")
      return { draft: await buildDraft(ctx, run) }
    }
    case "flows.solidify":
      return handleSolidify(ctx, input, zh)
    case "flows.matrix.start":
      return handleMatrixStart(ctx, input, zh)
    case "flows.batch.step":
      return handleBatchStep(ctx, input, zh)
    case "flows.batch.interrupt":
      return handleBatchInterrupt(ctx, input, zh)
    case "flows.batch.resume":
      return handleBatchResume(ctx, input, zh)
    case "flows.compare":
      return handleCompare(ctx, input, zh)
    default:
      throw flowError("unknown-action", zh, "当前版本不支持这个工作流操作。", "This workflow action is not supported.")
  }
}

export async function listRuns(ctx) {
  const store = await loadStore(ctx)
  return [...store.runs]
    .sort((left, right) => (right.createdAt || 0) - (left.createdAt || 0))
    .map((run) => ({
      id: run.id,
      title: run.title,
      status: run.status,
      outputs: run.status === "completed" ? [...(run.outputs || [])] : [],
      inputs: run.inputPath ? [run.inputPath] : [],
    }))
}
