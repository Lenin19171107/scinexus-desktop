import path from "node:path"

const MAX_TEXT = 500
const MAX_PAGE_CHARS = 16000
const MAX_REPORT_EXCERPT = 1200
const MAX_LIST = 100

export const catalog = Object.freeze({
  "project.summary": Object.freeze({
    category: "read",
    title: "项目摘要",
    description: "Summarize project claims, memories and short brief fields. No arguments.",
  }),
  "results.list": Object.freeze({
    category: "read",
    title: "成果列表",
    description: "List project results with linked claim IDs. Optional {limit, offset}; limit 1-100.",
  }),
  "results.detail": Object.freeze({
    category: "read",
    title: "成果详情",
    description: "Inspect one result's status, claim links and provenance gaps. Args: {path: project-relative path}.",
  }),
  "tasks.summary": Object.freeze({
    category: "read",
    title: "任务摘要",
    description: "Summarize task counts and the latest task status. No arguments.",
  }),
  "tasks.list": Object.freeze({
    category: "read",
    title: "任务列表",
    description: "List task statuses, receipts and models without bodies. Optional {limit, offset}; limit 1-100.",
  }),
  "numbers.pilot": Object.freeze({
    category: "compute",
    title: "虚构数值试点",
    description: "Recompute the bundled fictional seedling pilot offline without changing the active dataset. No arguments.",
  }),
  "numbers.recompute": Object.freeze({
    category: "compute",
    title: "数值复算",
    description: "Recompute the active numeric dataset and return compact values and verdicts. No arguments.",
  }),
  "flows.preflight": Object.freeze({
    category: "read",
    title: "工作流预检",
    description: "Check a workflow without running it. Args: {workflowId} or {template, mapping?, inputPath?, params?}.",
  }),
  "flows.run": Object.freeze({
    category: "compute",
    title: "运行本地工作流",
    description: "Run a preflighted local workflow through the original confirmation. Args as preflight; needs root authorization.",
  }),
  "flows.runs": Object.freeze({
    category: "read",
    title: "工作流运行状态",
    description: "List saved workflows and recent local run statuses. Optional {limit}; limit 1-50.",
  }),
  "reports.preview": Object.freeze({
    category: "read",
    title: "报告预览",
    description: "Preview a report from chosen claims with a bounded excerpt. Args: {kind, claimIds[], title?}.",
  }),
  "reports.export": Object.freeze({
    category: "export",
    title: "导出报告",
    description: "Export a local report through the existing save flow. Args: {kind, claimIds[], title?}.",
  }),
  "reports.history": Object.freeze({
    category: "read",
    title: "报告历史",
    description: "List saved report versions and freshness without document bodies. Optional {limit}; limit 1-100.",
  }),
  "library.list": Object.freeze({
    category: "read",
    title: "文献列表",
    description: "List library metadata and attachment status. Optional {query, limit, offset}; limit 1-100.",
  }),
  "library.overview": Object.freeze({
    category: "read",
    title: "文献概览",
    description: "Summarize library record, full-text, duplicate and protocol counts. No arguments.",
  }),
  "library.readPage": Object.freeze({
    category: "read",
    title: "读取文献页",
    description: "Read one selected PDF page. Args: {recordId, attachmentId, pageNumber}; text may be truncated.",
  }),
  "handoff.preview": Object.freeze({
    category: "read",
    title: "交接选择核对",
    description: "Check a claim-only handoff selection without exporting files. Args: {claimIds[]}.",
  }),
})

function zh(ctx) {
  return ctx?.zh !== false
}

function fail(ctx, chinese, english) {
  return new Error(zh(ctx) ? chinese : english)
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function clip(value, max = MAX_TEXT) {
  if (typeof value !== "string") return ""
  const text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
  return text.length > max ? text.slice(0, max) + "…" : text
}

function integer(value, name, ctx, fallback, max) {
  if (value === undefined || value === null || value === "") return fallback
  const parsed = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) {
    throw fail(ctx, `${name} 必须是 1–${max} 的整数。`, `${name} must be an integer from 1 to ${max}.`)
  }
  return parsed
}

function offsetOf(value, ctx) {
  if (value === undefined || value === null || value === "") return 0
  const parsed = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw fail(ctx, "offset 必须是非负整数。", "offset must be a nonnegative integer.")
  return parsed
}

function pageOf(args, ctx) {
  const value = isRecord(args) ? args : typeof args === "number" || typeof args === "string" ? args : undefined
  const parsed = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : NaN
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 100000) {
    throw fail(ctx, "pageNumber 必须是 1–100000 的整数。", "pageNumber must be an integer from 1 to 100000.")
  }
  return parsed
}

function idList(value, name, ctx, max = 100) {
  if (!Array.isArray(value)) throw fail(ctx, `${name} 必须是字符串数组。`, `${name} must be an array of strings.`)
  const result = []
  for (const raw of value) {
    if (typeof raw !== "string" || !raw.trim()) throw fail(ctx, `${name} 只能包含非空字符串。`, `${name} accepts nonempty strings only.`)
    const value = raw.trim()
    if (!result.includes(value)) result.push(value)
    if (result.length > max) throw fail(ctx, `${name} 一次最多 ${max} 项。`, `${name} accepts at most ${max} items.`)
  }
  return result
}

function relativeInside(root, target) {
  if (typeof root !== "string" || typeof target !== "string") return null
  const relative = path.relative(path.resolve(root), path.resolve(target))
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null
  return relative.split(path.sep).join("/")
}

function answer(ctx, data, chinese, english, files) {
  const value = { data, detail: zh(ctx) ? chinese : english }
  if (Array.isArray(files) && files.length) value.files = files
  return value
}

function numberScope(scope) {
  if (!scope || typeof scope !== "object") return null
  const result = scope.result || {}
  const group = value => value && typeof value === "object" ? {
    value: value.raw ?? null,
    numerator: value.numerator?.value ?? null,
    denominator: value.denominator?.value ?? null,
    rows: value.rows ?? null,
  } : null
  const claim = scope.claim || {}
  return {
    scopeRows: scope.scopeRows ?? null,
    reference: group(result.reference),
    comparison: group(result.comparison),
    differenceRaw: result.differenceRaw ?? null,
    relativeRaw: result.relativeRaw ?? null,
    ratioRaw: result.ratioRaw ?? null,
    claim: {
      target: claim.target ?? null,
      operator: claim.operator ?? null,
      threshold: claim.threshold ?? null,
      unit: claim.unit ?? null,
      valueRaw: claim.valueRaw ?? null,
      status: claim.status ?? null,
    },
  }
}

function numbersRun(run) {
  return {
    runId: run.id,
    at: run.at,
    dataset: { id: run.dataset?.id || "", name: run.dataset?.name || "", source: run.dataset?.source || "" },
    dataChecks: {
      rawRows: run.dataChecks?.rawRows ?? null,
      duplicateCount: run.dataChecks?.duplicateCount ?? null,
      uniqueRows: run.dataChecks?.uniqueRows ?? null,
    },
    roundingRule: run.roundingRule || "",
    checks: (run.checks || []).map(check => ({
      checkId: check.checkId,
      preset: check.preset || "",
      title: check.title || "",
      claimText: clip(check.claimText || "", 240),
      metricLabel: check.metricLabel || "",
      metricUnit: check.metricUnit || "",
      decimals: check.decimals,
      groupBy: check.groupBy,
      reference: check.reference,
      comparison: check.comparison,
      excludedCount: Array.isArray(check.excludedRows) ? check.excludedRows.length : 0,
      primary: numberScope(check.primary),
      sensitivity: numberScope(check.sensitivity),
    })),
  }
}

function flowInput(args, ctx) {
  let input = args
  if (typeof args === "string") input = args === "seedling" || args === "rates" ? { template: args } : { workflowId: args }
  if (!isRecord(input)) throw fail(ctx, "工作流参数必须是对象。", "Workflow arguments must be an object.")
  const output = {}
  if (typeof input.workflowId === "string" && input.workflowId.trim()) output.workflowId = input.workflowId.trim()
  if (input.template === "seedling" || input.template === "rates") output.template = input.template
  if (!output.workflowId && !output.template) throw fail(ctx, "需要 workflowId，或 template=seedling/rates。", "Provide workflowId or template=seedling/rates.")
  if (isRecord(input.mapping)) output.mapping = JSON.parse(JSON.stringify(input.mapping))
  if (typeof input.inputPath === "string" && input.inputPath.trim()) output.inputPath = input.inputPath.trim()
  if (isRecord(input.params)) output.params = JSON.parse(JSON.stringify(input.params))
  if (typeof input.rowLabel === "string" && input.rowLabel.trim()) output.rowLabel = clip(input.rowLabel.trim(), 120)
  return output
}

function flowPreflight(preflight) {
  return {
    status: preflight.status,
    ready: preflight.ready === true,
    target: {
      kind: preflight.target?.kind,
      id: preflight.target?.id,
      name: preflight.target?.name,
      version: preflight.target?.version,
      template: preflight.target?.template,
      ...(preflight.target?.mapping ? { mapping: preflight.target.mapping } : {}),
    },
    params: preflight.params || {},
    input: {
      exists: preflight.input?.exists === true,
      rows: preflight.input?.rows ?? null,
      columns: Array.isArray(preflight.input?.columns) ? preflight.input.columns.slice(0, 80) : [],
    },
    missing: (preflight.missing || []).slice(0, 30).map(item => ({
      code: item.code,
      ...(item.stepId ? { stepId: item.stepId } : {}),
      message: clip(item.message || "", 300),
    })),
    executableSteps: Array.isArray(preflight.executableSteps) ? preflight.executableSteps.slice(0, 80) : [],
    blockedSteps: Array.isArray(preflight.blockedSteps) ? preflight.blockedSteps.slice(0, 80) : [],
    missingTruncated: Array.isArray(preflight.missing) && preflight.missing.length > 30,
    note: clip(preflight.note || "", 300),
  }
}

function flowRun(run) {
  const result = run.result || null
  const pipeline = result?.pipeline || null
  return {
    id: run.id,
    title: clip(run.title || "", 180),
    status: run.status,
    params: run.params || {},
    outputs: Array.isArray(run.outputs) ? run.outputs.slice(0, 80) : [],
    ...(run.error ? { error: clip(run.error, 400) } : {}),
    ...(pipeline ? {
      pipeline: {
        originalRows: pipeline.originalRows ?? null,
        duplicatesRemoved: pipeline.duplicatesRemoved ?? null,
        uniqueRows: pipeline.uniqueRows ?? null,
        excludedFlaggedRows: pipeline.excludedFlaggedRows ?? null,
        analyzedRows: pipeline.analyzedRows ?? null,
      },
      groupRows: Array.isArray(result.groupRows) ? result.groupRows.slice(0, 50).map(row => ({
        group: row.group, pots: row.pots, sown: row.sown, germinated: row.germinated,
        rate: row.rate, ratePercent: row.ratePercent,
      })) : [],
      ...(result.comparison ? { comparison: result.comparison } : {}),
    } : {}),
  }
}

function reportRequest(args, ctx) {
  let input = args
  if (typeof args === "string") input = { kind: args }
  if (!isRecord(input)) throw fail(ctx, "报告参数必须是对象。", "Report arguments must be an object.")
  if (typeof input.kind !== "string" || !input.kind.trim()) throw fail(ctx, "缺少报告类型 kind。", "Missing report kind.")
  const output = { kind: input.kind.trim(), claimIds: idList(input.claimIds, "claimIds", ctx, 100) }
  if (!output.claimIds.length) throw fail(ctx, "请至少选择一条结论。", "Select at least one claim.")
  if (typeof input.title === "string" && input.title.trim()) output.title = clip(input.title.trim(), 120)
  return output
}

function authorName(author) {
  if (typeof author === "string") return clip(author, 120)
  if (!isRecord(author)) return ""
  return clip(author.name || author.literal || [author.given, author.family].filter(Boolean).join(" "), 120)
}

function libraryRecord(record) {
  const attachments = Array.isArray(record.attachments) ? record.attachments : []
  return {
    id: record.id,
    type: record.type,
    title: clip(record.title, 300),
    authors: (Array.isArray(record.authors) ? record.authors : []).slice(0, 8).map(authorName).filter(Boolean),
    year: record.year || null,
    containerTitle: clip(record.containerTitle || "", 180),
    ...(record.DOI ? { doi: clip(record.DOI, 160) } : {}),
    ...(record.ISBN ? { isbn: clip(record.ISBN, 80) } : {}),
    ...(record.PMID ? { pmid: clip(record.PMID, 80) } : {}),
    hasAbstract: Boolean(record.abstract),
    hasNote: Boolean(record.note),
    attachmentCount: attachments.length,
    attachments: attachments.slice(0, 20).map(item => ({
      id: item.id,
      name: clip(item.name, 160),
      kind: item.kind,
      pages: Number.isInteger(item.pages) ? item.pages : null,
      coverage: item.coverage,
      externalOnly: item.externalOnly === true,
      readFailed: item.readFailed === true,
      missing: item.missing === true,
      drift: item.drift === true,
    })),
  }
}

export async function perform(ctx, action, args, runId) {
  void runId
  if (!ctx || typeof ctx !== "object") throw new Error("Action context is required.")
  if (typeof action !== "string" || !Object.hasOwn(catalog, action)) {
    throw fail(ctx, "不支持的工作台动作。", "Unsupported workbench action.")
  }
  if (args === undefined || args === null) args = {}

  if (action === "project.summary") {
    if (typeof ctx.snapshot !== "function") throw fail(ctx, "无法读取项目摘要。", "Project summary is unavailable.")
    const state = await ctx.snapshot()
    await ctx.assertCurrent?.()
    const claims = Array.isArray(state?.claims) ? state.claims : []
    const memories = Array.isArray(state?.memories) ? state.memories : []
    const active = claims.filter(claim => isRecord(claim) && !claim.withdrawn && typeof claim.id === "string")
    const activeMemories = memories.filter(memory => isRecord(memory) && memory.active === true)
    const data = {
      name: clip(state?.name || ctx.name || "", 120),
      seq: Number.isSafeInteger(state?.seq) ? state.seq : null,
      migrated: state?.migrated === true,
      claimIds: active.slice(0, 100).map(claim => claim.id),
      claims: { total: claims.length, active: active.length, withdrawn: claims.length - active.length },
      memories: { active: activeMemories.length },
      brief: {
        goal: clip(state?.brief?.goal || "", 600),
        environment: clip(state?.brief?.environment || "", 600),
        next: clip(state?.brief?.next || "", 600),
      },
    }
    return answer(ctx, data, `项目摘要：${active.length} 条有效结论，${activeMemories.length} 条有效记忆。`,
      `Project summary: ${active.length} active claims and ${activeMemories.length} active memories.`)
  }

  if (action === "results.list") {
    const input = isRecord(args) ? args : {}
    const limit = integer(input.limit, "limit", ctx, 50, MAX_LIST)
    const offset = offsetOf(input.offset, ctx)
    const raw = await (await import("./results.mjs")).handle("results.list", {}, ctx)
    const all = Array.isArray(raw.items) ? raw.items : []
    const items = all.slice(offset, offset + limit).map(item => ({
      path: item.path,
      title: clip(item.title, 200),
      role: item.role,
      group: clip(item.group, 160),
      version: clip(item.version, 80),
      run: clip(item.run, 180),
      status: item.status,
      quality: item.quality,
      claimIds: Array.isArray(item.claimIds) ? item.claimIds : [],
    }))
    const data = {
      total: all.length,
      items,
      groups: Array.isArray(raw.groups) ? raw.groups.slice(0, 80) : [],
      gaps: (Array.isArray(raw.gaps) ? raw.gaps : []).slice(0, 12).map(item => clip(item, 300)),
    }
    return answer(ctx, data, `成果列表：共 ${all.length} 项，返回 ${items.length} 项。`, `Results: ${all.length} total, ${items.length} returned.`)
  }

  if (action === "results.detail") {
    const relative = typeof args === "string" ? args : isRecord(args) && typeof args.path === "string" ? args.path : ""
    if (!relative.trim()) throw fail(ctx, "需要项目内成果的相对路径 path。", "Provide a project-relative result path.")
    const raw = await (await import("./results.mjs")).handle("results.detail", { path: relative }, ctx)
    const state = typeof ctx.snapshot === "function" ? await ctx.snapshot() : null
    const claimIds = []
    for (const claim of Array.isArray(state?.claims) ? state.claims : []) {
      if (!claim || claim.withdrawn || typeof claim.id !== "string") continue
      if (Array.isArray(claim.files) && claim.files.some(file => file?.path === relative) && !claimIds.includes(claim.id)) claimIds.push(claim.id)
    }
    const lines = (Array.isArray(raw.lines) ? raw.lines : []).slice(0, 120).map(line => clip(line, 500))
    const data = {
      path: relative,
      claimIds,
      lines,
      linesTruncated: Array.isArray(raw.lines) && raw.lines.length > lines.length,
      gaps: (Array.isArray(raw.gaps) ? raw.gaps : []).slice(0, 12).map(item => clip(item, 400)),
    }
    return answer(ctx, data, `成果详情：${relative}，关联 ${claimIds.length} 条有效结论。`,
      `Result detail: ${relative}; linked to ${claimIds.length} active claims.`)
  }

  if (action === "tasks.summary") {
    const raw = await (await import("./tasks.mjs")).handle("tasks.summary", {}, ctx)
    const data = {
      total: raw.total ?? null, unknown: raw.unknown ?? null, done: raw.done ?? null, latest: clip(raw.latest || "", 240),
    }
    return answer(ctx, data, `任务摘要：共 ${data.total ?? "未知"} 项，已确认完成 ${data.done ?? "未知"} 项。`,
      `Tasks: ${data.total ?? "unknown"} total, ${data.done ?? "unknown"} confirmed done.`)
  }

  if (action === "tasks.list") {
    const input = isRecord(args) ? args : {}
    const limit = integer(input.limit, "limit", ctx, 50, MAX_LIST)
    const offset = offsetOf(input.offset, ctx)
    const raw = await (await import("./tasks.mjs")).handle("tasks.list", {}, ctx)
    const all = Array.isArray(raw.items) ? raw.items : []
    const items = all.slice(offset, offset + limit).map(item => ({
      id: item.id,
      title: clip(item.title, 200),
      status: item.status,
      model: clip(item.model || "", 160),
      effort: clip(item.effort || "", 60),
      detail: clip(item.detail || "", 300),
      updatedAt: item.updatedAt ?? null,
      receipt: clip(String(item.receipt || ""), 80),
      files: Array.isArray(item.files) ? item.files.slice(0, 30).map(file => clip(file, 240)) : [],
    }))
    const data = {
      total: all.length, items,
      gaps: (Array.isArray(raw.gaps) ? raw.gaps : []).slice(0, 12).map(item => clip(item, 300)),
    }
    return answer(ctx, data, `任务列表：共 ${all.length} 项，返回 ${items.length} 项。`, `Tasks: ${all.length} total, ${items.length} returned.`)
  }

  if (action === "numbers.pilot" || action === "numbers.recompute") {
    const numbers = await import("./numbers.mjs")
    if (action === "numbers.pilot") {
      const memory = new Map()
      const isolated = {
        ...ctx,
        read: async (key, fallback) => memory.has(key) ? structuredClone(memory.get(key)) : fallback,
        write: async (key, data) => { memory.set(key, structuredClone(data)) },
      }
      await numbers.handle("numbers.loadPilot", {}, isolated)
      const raw = await numbers.handle("numbers.recompute", {}, isolated)
      const data = { ...numbersRun(raw.run), fictionalPilot: true, activeDatasetChanged: false }
      return answer(ctx, data, `已在隔离状态复算内置虚构试点；未切换或改动项目活动数据。`,
        "Recomputed the bundled fictional pilot in isolated state; the project's active dataset was not switched or changed.")
    }
    const raw = await numbers.handle("numbers.recompute", {}, ctx)
    const data = numbersRun(raw.run)
    return answer(ctx, data, `已复算当前活动数据，共返回 ${data.checks.length} 项核对结果。`,
      `Recomputed the active dataset and returned ${data.checks.length} check result(s).`)
  }

  if (action === "flows.preflight") {
    const raw = await (await import("./flows.mjs")).handle("flows.preflight", flowInput(args, ctx), ctx)
    const data = flowPreflight(raw)
    return answer(ctx, data, data.ready ? "工作流预检通过；尚未运行。" : `工作流预检未通过：${data.missing.length} 项缺件。`,
      data.ready ? "Workflow preflight passed; nothing was run." : `Workflow preflight blocked: ${data.missing.length} item(s).`)
  }

  if (action === "flows.run") {
    if (typeof ctx.confirm !== "function") {
      throw fail(ctx, "原工作流确认机制不可用；本次未执行。", "The original workflow confirmation is unavailable; nothing was run.")
    }
    const input = flowInput(args, ctx)
    // The native handler still requires payload.confirmed and calls ctx.confirm.
    // The root replaces ctx.confirm only after its own authorization check.
    input.confirmed = true
    const raw = await (await import("./flows.mjs")).handle("flows.run", input, ctx)
    const run = flowRun(raw.run)
    const data = { reused: raw.reused === true, runId: run.id, status: run.status, message: clip(raw.message || "", 300), run }
    const label = data.reused ? "复用已完成收据，未重算" : data.status === "completed" ? "已完成本地受限运行" : "运行未完成，请核对状态"
    return answer(ctx, data, `工作流：${label}；状态 ${data.status}。`, `Workflow: ${label}; status ${data.status}.`, data.status === "completed" ? run.outputs : [])
  }

  if (action === "flows.runs") {
    const input = isRecord(args) ? args : {}
    const limit = integer(input.limit, "limit", ctx, 20, 50)
    const raw = await (await import("./flows.mjs")).handle("flows.state", {}, ctx)
    const data = {
      workflows: (Array.isArray(raw.workflows) ? raw.workflows : []).slice(0, 50).map(item => ({
        id: item.id, name: clip(item.name || "", 160), version: item.version, template: item.template || null,
      })),
      runs: (Array.isArray(raw.runs) ? raw.runs : []).slice(0, limit).map(item => ({
        id: item.id, title: clip(item.title || "", 180), status: item.status, rowLabel: clip(item.rowLabel || "", 120),
        template: item.template || null, outputs: Array.isArray(item.outputs) ? item.outputs.slice(0, 40) : [],
        reused: item.reused === true, createdAt: item.createdAt ?? null, completedAt: item.completedAt ?? null,
      })),
    }
    return answer(ctx, data, `工作流状态：${data.workflows.length} 条已固化流程，返回 ${data.runs.length} 次运行。`,
      `Workflow status: ${data.workflows.length} saved workflow(s), ${data.runs.length} run(s) returned.`)
  }

  if (action === "reports.preview") {
    const reports = await import("./reports.mjs")
    const raw = await reports.handle("reports.preview", reportRequest(args, ctx), ctx)
    const content = typeof raw.markdown === "string" ? raw.markdown : JSON.stringify(raw.slides || "", null, 2)
    const excerpt = clip(content, MAX_REPORT_EXCERPT)
    const data = {
      kind: raw.kind, title: raw.title, format: raw.format, domain: raw.domain || null, claimCount: raw.claimCount,
      basis: (Array.isArray(raw.basis) ? raw.basis : []).slice(0, 100).map(item => ({ id: item.id, revision: item.revision })),
      excerpt, totalChars: content.length, truncated: content.length > excerpt.length, note: clip(raw.note || "", 300),
    }
    return answer(ctx, data, `已生成本地预览「${clip(data.title, 80)}」，仅返回有界摘要；未写入报告历史。`,
      `Generated local preview “${clip(data.title, 80)}”; only a bounded excerpt was returned and no history was written.`)
  }

  if (action === "reports.export") {
    const reports = await import("./reports.mjs")
    const raw = await reports.handle("reports.export", reportRequest(args, ctx), ctx)
    const saved = raw.saved === true
    const record = raw.record || {}
    const data = {
      saved,
      cancelled: raw.cancelled === true,
      ...(saved ? {
        id: record.id, version: record.version, kind: record.kind, title: record.title, format: record.format,
        freshness: { stale: record.freshness?.stale === true, unavailable: record.freshness?.unavailable === true, outdated: record.freshness?.outdated === true },
      } : {}),
    }
    const relative = saved ? relativeInside(ctx.root, raw.path) : null
    return answer(ctx, data, saved ? `已通过原导出流程保存「${clip(data.title, 80)}」。` : "已取消导出，未生成记录。",
      saved ? `Saved “${clip(data.title, 80)}” through the existing export flow.` : "Export cancelled; no record was created.", relative ? [relative] : [])
  }

  if (action === "reports.history") {
    const input = isRecord(args) ? args : {}
    const limit = integer(input.limit, "limit", ctx, 30, MAX_LIST)
    const raw = await (await import("./reports.mjs")).handle("reports.list", {}, ctx)
    const all = Array.isArray(raw.records) ? raw.records : []
    const data = {
      activeDomain: raw.activeDomain || null, total: all.length,
      records: all.slice(0, limit).map(record => ({
        id: record.id, kind: record.kind, title: clip(record.title, 180), version: record.version, format: record.format,
        createdAt: record.createdAt ?? null, claimCount: Array.isArray(record.dependencies) ? record.dependencies.length : 0,
        freshness: { stale: record.freshness?.stale === true, unavailable: record.freshness?.unavailable === true, outdated: record.freshness?.outdated === true },
      })),
    }
    return answer(ctx, data, `报告历史：共 ${all.length} 条，返回 ${data.records.length} 条。`, `Report history: ${all.length} total, ${data.records.length} returned.`)
  }

  if (action === "library.list") {
    let input = args
    if (typeof args === "string") input = { query: args }
    if (!isRecord(input)) input = {}
    const limit = integer(input.limit, "limit", ctx, 50, MAX_LIST)
    const offset = offsetOf(input.offset, ctx)
    const query = typeof input.query === "string" ? input.query.trim().toLowerCase().slice(0, 160) : ""
    const view = await (await import("./library.mjs")).handle("library.get", {}, ctx)
    const records = (Array.isArray(view.records) ? view.records : []).filter(record => !record.mergedInto)
    const matched = query ? records.filter(record => {
      const authors = (record.authors || []).map(authorName).join(" ")
      return [record.title, authors, record.year, record.DOI, record.ISBN, record.PMID].filter(Boolean).join(" ").toLowerCase().includes(query)
    }) : records
    const items = matched.slice(offset, offset + limit).map(libraryRecord)
    const data = { total: matched.length, items }
    return answer(ctx, data, `文献列表：匹配 ${matched.length} 条，返回 ${items.length} 条（仅有元数据与附件状态）。`,
      `Library: ${matched.length} matching record(s), ${items.length} returned (metadata and attachment status only).`)
  }

  if (action === "library.overview") {
    const view = await (await import("./library.mjs")).handle("library.get", {}, ctx)
    const summary = view.summary || {}
    const data = {
      summary: {
        totalRecords: summary.totalRecords ?? null,
        activeRecords: summary.activeRecords ?? null,
        metadataOnly: summary.metadataOnly ?? null,
        fullText: summary.fullText ?? null,
        pendingDuplicateGroups: summary.pendingDuplicateGroups ?? null,
        pendingDuplicateExtra: summary.pendingDuplicateExtra ?? null,
        protocolVersions: summary.protocolVersions ?? null,
      },
      activeProtocolId: view.activeProtocolId || null,
      protocolIds: (Array.isArray(view.protocols) ? view.protocols : []).slice(0, 40).map(item => item?.id).filter(Boolean),
      domain: view.domain || null,
    }
    return answer(ctx, data, `文献概览：${data.summary.activeRecords ?? "未知"} 条有效题录，${data.summary.fullText ?? "未知"} 条有可读全文。`,
      `Library overview: ${data.summary.activeRecords ?? "unknown"} active records, ${data.summary.fullText ?? "unknown"} with readable full text.`)
  }

  if (action === "library.readPage") {
    if (!isRecord(args) || typeof args.recordId !== "string" || !args.recordId.trim() ||
        typeof args.attachmentId !== "string" || !args.attachmentId.trim()) {
      throw fail(ctx, "需要 recordId、attachmentId 和 pageNumber。", "Provide recordId, attachmentId and pageNumber.")
    }
    const pageNumber = pageOf(args.pageNumber, ctx)
    const raw = await (await import("./library.mjs")).handle("library.readPage",
      { recordId: args.recordId.trim(), attachmentId: args.attachmentId.trim(), pageNumber, refresh: false }, ctx)
    const full = typeof raw.text === "string" ? raw.text : ""
    const text = full.length > MAX_PAGE_CHARS ? full.slice(0, MAX_PAGE_CHARS) : full
    const data = {
      status: raw.status || "unknown", recordId: args.recordId.trim(), attachmentId: args.attachmentId.trim(), pageNumber,
      pages: raw.pages ?? null, text, totalChars: full.length, truncated: full.length > text.length,
      ...(raw.code ? { code: raw.code } : {}),
      ...(raw.message ? { message: clip(raw.message, 300) } : {}),
      ...(raw.layer ? { layer: raw.layer } : {}),
      ...(Number.isInteger(raw.imageCount) ? { imageCount: raw.imageCount } : {}),
    }
    return answer(ctx, data, `文献页 ${pageNumber}：${data.status}，返回 ${text.length}/${full.length} 字符${data.truncated ? "（已截断）" : ""}。`,
      `Library page ${pageNumber}: ${data.status}, returned ${text.length}/${full.length} characters${data.truncated ? " (truncated)" : ""}.`)
  }

  if (action === "handoff.preview") {
    if (!isRecord(args)) throw fail(ctx, "交接预览参数必须是对象。", "Handoff preview arguments must be an object.")
    const claimIds = idList(args.claimIds, "claimIds", ctx, 100)
    if (!claimIds.length) throw fail(ctx, "至少选择一条结论。", "Select at least one claim.")
    const raw = await (await import("./handoff.mjs")).handle("handoff.previewExport", {
      claimIds, materialPaths: [], runIds: [], includeBrief: false, includeMemories: false,
    }, ctx)
    const totals = raw.totals || {}
    const blockers = (Array.isArray(raw.blockers) ? raw.blockers : []).slice(0, 30).map(item => ({
      scope: clip(String(item.scope || ""), 40), ref: clip(String(item.ref || ""), 120), field: clip(String(item.field || ""), 60), reason: clip(String(item.reason || ""), 60),
    }))
    const data = {
      ok: raw.ok === true,
      claims: Array.isArray(raw.claims) ? raw.claims.map(item => ({ id: item.id, revision: item.revision })) : claimIds.map(id => ({ id })),
      counts: { claims: totals.claims ?? claimIds.length, materials: totals.materials ?? 0, runs: totals.runs ?? 0, omissions: totals.omissions ?? 0 },
      baselineGaps: Array.isArray(raw.baselineGaps) ? raw.baselineGaps.length : 0,
      blockers,
      blockersTruncated: Array.isArray(raw.blockers) && raw.blockers.length > blockers.length,
      materialPreview: false,
    }
    return answer(ctx, data, data.ok ? `交接最小选择核对通过：${data.counts.claims} 条结论；未导出文件。` : `交接选择存在 ${data.blockers.length} 项阻断；未导出文件。`,
      data.ok ? `Minimal handoff selection check passed for ${data.counts.claims} claim(s); no files exported.` : `Handoff selection has ${data.blockers.length} blocker(s); no files exported.`)
  }

  throw fail(ctx, "不支持的工作台动作。", "Unsupported workbench action.")
}
