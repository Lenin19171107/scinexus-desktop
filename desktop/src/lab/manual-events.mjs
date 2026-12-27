import { record } from "./journal.mjs"

const IGNORED_EXACT = new Set([
  "boot",
  "journal",
  "relay.control",
  "relay.status",
  "relay.drafts",
  "authority.get",
  "usage.summary",
  "versions.list",
  "tasks.list",
  "tasks.summary",
  "tasks.ack",
  "results.list",
  "results.detail",
  "ledger.preview",
  "ledger.compare",
  "ledger.history",
  "numbers.get",
  "numbers.getRun",
  "numbers.draft",
  "flows.state",
  "flows.pickInput",
  "flows.preflight",
  "flows.draft",
  "flows.compare",
  "handoff.overview",
  "handoff.previewExport",
  "handoff.import",
  "handoff.importPreview",
  "handoff.previewImport",
  "library.get",
  "reports.list",
  "reports.preview",
  "review.state",
  "review.list",
  "schedule.status",
  "schedule.ack",
  "schedule.clearNotices",
  "core.return",
  "core.settings",
  "core.copy",
  "core.fill",
  "core.reveal",
  "core.current",
  "core.choose",
  "core.relocate",
  "core.detach",
])

const NON_FAILURE_ERROR_CODES = new Set(["cancelled"])
const PROJECT_SWITCH_ERROR_CODES = new Set(["project-changed", "version-project-changed"])
const ERROR_SKIP_REASONS = new Set([
  "backup-missing",
  "restore-failed",
  "version-fork-conflict",
  "version-target-unsafe",
  "unsafe",
])
const SAFE_CODE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/

const isZh = ctx => {
  if (typeof ctx?.zh === "boolean") return ctx.zh
  try {
    return ctx?.settings?.()?.language !== "en"
  } catch {
    return true
  }
}

const say = (ctx, zhText, enText) => isZh(ctx) ? zhText : enText
const isObj = value => Boolean(value) && typeof value === "object" && !Array.isArray(value)

const safeId = (value, max = 100) => {
  if (typeof value !== "string") return ""
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > max) return ""
  if (/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(trimmed)) return ""
  return trimmed
}

const safeCode = value => {
  if (typeof value !== "string") return ""
  const trimmed = value.trim()
  return SAFE_CODE_RE.test(trimmed) ? trimmed : ""
}

const pageFor = action => {
  const prefix = action.split(".")[0]
  return ({
    ledger: "claims",
    authority: "relay",
    relay: "relay",
    versions: "versions",
    core: "home",
  })[prefix] || prefix
}

const collectFiles = (...sources) => {
  const out = []
  for (const source of sources) {
    if (typeof source === "string" && source.trim()) {
      out.push(source.trim())
    } else if (Array.isArray(source)) {
      for (const item of source) {
        if (typeof item === "string" && item.trim()) out.push(item.trim())
        else if (isObj(item) && typeof item.filename === "string" && item.filename.trim()) {
          out.push(item.filename.trim())
        } else if (isObj(item) && typeof item.path === "string" && item.path.trim()) {
          out.push(item.path.trim())
        }
      }
    }
    if (out.length >= 32) break
  }
  return out.slice(0, 32)
}

const flowRunStatus = status => {
  if (status === "completed") return "done"
  if (status === "failed") return "failed"
  if (status === "stopped" || status === "interrupted" || status === "cancelled") return "stopped"
  if (status === "running" || status === "pending") return "pending"
  return "unknown"
}

const reviewStatus = result => {
  const raw = typeof result?.grant?.status === "string"
    ? result.grant.status
    : (typeof result?.outcome?.kind === "string" ? result.outcome.kind : "")
  if (raw === "completed") return "done"
  if (raw === "failed") return "failed"
  if (raw === "cancelled" || raw === "revoked" || raw === "stopped") return "stopped"
  if (raw === "running" || raw === "pending" || raw === "prepared") return "pending"
  return "unknown"
}

const libraryReadStatus = result => {
  if (result?.readFailed === true || result?.status === "unavailable") return "failed"
  if (
    result?.status === "partial" ||
    result?.status === "ocr-needed" ||
    result?.coverage === "partial" ||
    result?.coverage === "ocr-needed" ||
    result?.truncated === true ||
    (Array.isArray(result?.failedPages) && result.failedPages.length > 0)
  ) {
    return "unknown"
  }
  if (result?.status === "ok" && typeof result?.extracted === "number" && result.extracted > 0) return "done"
  if (result?.status === "ok" && result?.extracted === 0 && result?.pages === 0) return "skipped"
  return "unknown"
}

const TITLES = {
  "core.sample": ["添加示例 CSV", "Add sample CSV"],
  "core.export": ["导出项目文件", "Export project file"],
  "ledger.saveBrief": ["更新研究简报", "Update research brief"],
  "ledger.saveClaim": ["保存结论卡片", "Save claim card"],
  "ledger.withdraw": ["撤回结论", "Withdraw claim"],
  "ledger.note": ["添加结论附注", "Add claim note"],
  "ledger.remember": ["新增项目记忆", "Save project memory"],
  "ledger.forget": ["移除项目记忆", "Forget project memory"],
  "ledger.restore": ["恢复结论版本", "Restore claim version"],
  "ledger.import": ["导入旧版研究记录", "Import legacy ledger"],
  "results.group": ["调整结果分组", "Update result group"],
  "numbers.loadPilot": ["载入虚构数值试点", "Load pilot dataset"],
  "numbers.importCsv": ["导入核对 CSV", "Import CSV for checking"],
  "numbers.setDataset": ["切换核对数据集", "Switch active dataset"],
  "numbers.addCheck": ["新增数值核对项", "Add numeric check"],
  "numbers.removeCheck": ["移除数值核对项", "Remove numeric check"],
  "numbers.recompute": ["执行数值复算", "Recompute numeric checks"],
  "numbers.export": ["导出数值复算报告", "Export numeric check report"],
  "flows.run": ["运行工作流", "Run workflow"],
  "flows.solidify": ["固化工作流", "Save reusable workflow"],
  "flows.matrix.start": ["建立矩阵批次", "Create matrix batch"],
  "flows.batch.step": ["执行批次单组", "Run matrix group"],
  "flows.batch.interrupt": ["中断矩阵批次", "Interrupt matrix batch"],
  "flows.batch.resume": ["继续矩阵批次", "Resume matrix batch"],
  "handoff.export": ["导出交接包", "Export handoff package"],
  "library.importCSL": ["导入 CSL 题录", "Import CSL bibliography"],
  "library.importZotero": ["导入本机 Zotero 题录", "Import local Zotero items"],
  "library.addManual": ["手工添加文献", "Add manual reference"],
  "library.attach": ["关联文献附件", "Attach reference PDF"],
  "library.relink": ["关联文献附件", "Attach reference PDF"],
  "library.readPage": ["读取文献单页", "Read PDF page"],
  "library.readFullText": ["读取文献全文文本层", "Read PDF text layer"],
  "library.addAnnotation": ["保存文献批注", "Save literature annotation"],
  "library.reviseAnnotation": ["修订文献批注", "Revise literature annotation"],
  "library.addRelation": ["保存文献关系", "Save literature relation"],
  "library.merge": ["合并重复题录", "Merge duplicate references"],
  "library.dismissDuplicate": ["标记非重复题录", "Dismiss duplicate pair"],
  "library.freezeProtocol": ["冻结筛选协议", "Freeze screening protocol"],
  "library.screen": ["保存筛选决定", "Save screening decision"],
  "library.extractValues": ["保存文献提取字段", "Save extracted values"],
  "library.setDomain": ["切换文献领域包", "Switch literature domain"],
  "reports.setDomain": ["切换报告领域包", "Switch report domain"],
  "reports.saveFields": ["保存报告领域字段", "Save report fields"],
  "reports.export": ["导出报告", "Export report"],
  "reports.reprint": ["重印历史报告", "Reprint saved report"],
  "reports.regenerate": ["重新生成新版报告", "Regenerate report"],
  "reports.sync": ["同步导出报告", "Sync reports"],
  "review.setEnabled": ["独立审查开关", "Independent review switch"],
  "review.authorize": ["审批独立审查", "Authorize independent review"],
  "review.grant": ["审批独立审查", "Authorize independent review"],
  "review.run": ["执行独立审查", "Run independent review"],
  "review.execute": ["执行独立审查", "Run independent review"],
  "review.revoke": ["撤销独立审查授权", "Revoke review authorization"],
  "review.cancel": ["撤销独立审查授权", "Revoke review authorization"],
  "schedule.save": ["保存定时提醒设置", "Save schedule rule"],
  "schedule.pause": ["暂停定时提醒", "Pause schedule rule"],
  "schedule.resume": ["恢复定时提醒", "Resume schedule rule"],
  "schedule.revoke": ["撤销定时提醒", "Revoke schedule rule"],
  "authority.save": ["更新协作权限", "Update collaboration authority"],
  "authority.revoke": ["收回协作权限", "Revoke collaboration authority"],
  "relay.decide": ["处理 AI 协作草稿", "Decide AI relay draft"],
  "versions.restore": ["回滚文件版本", "Restore file version"],
  "versions.restoreRun": ["按运行批次批量回滚", "Restore files from run"],
}

const titleOf = (ctx, action) => {
  const pair = TITLES[action]
  return pair ? say(ctx, pair[0], pair[1]) : action
}

const ACTION_MAP = {
  "core.sample": (ctx, _payload, result) => {
    if (result === null || result === undefined) {
      return { status: "skipped", detail: say(ctx, "已取消", "Cancelled") }
    }
    if (typeof result === "string" && result.trim()) {
      return { status: "done", files: [result] }
    }
    return null
  },

  "core.export": (ctx, payload, result) => {
    if (result === null || result === undefined) {
      return { status: "skipped", detail: say(ctx, "已取消导出", "Export cancelled") }
    }
    if (typeof result === "string" && result.trim()) {
      return { status: "done", files: [result], detail: safeCode(payload?.name) }
    }
    return null
  },

  "ledger.saveBrief": (_ctx, _payload, result) => {
    if (!result?.changed) return null
    return { status: "done" }
  },

  "ledger.saveClaim": (_ctx, payload, result) => {
    if (!result?.changed) return null
    return {
      status: "done",
      claimId: safeId(result.id || payload?.id),
      files: collectFiles(payload?.files),
    }
  },

  "ledger.withdraw": (_ctx, payload, result) => {
    if (!result?.changed) return null
    return { status: "done", claimId: safeId(result.id || payload?.id) }
  },

  "ledger.note": (_ctx, payload, result) => {
    if (!result?.changed) return null
    const kind = safeCode(payload?.kind)
    return {
      status: "done",
      claimId: safeId(result.id || payload?.id),
      detail: kind ? `kind=${kind}` : "",
    }
  },

  "ledger.remember": (_ctx, payload, result) => {
    if (!result?.changed) return null
    return {
      status: "done",
      claimId: safeId(payload?.id),
      detail: result.id ? `memory=${safeId(result.id)}` : "",
    }
  },

  "ledger.forget": (_ctx, payload, result) => {
    if (!result?.changed) return null
    const memId = safeId(result.id || payload?.id)
    return { status: "done", detail: memId ? `memory=${memId}` : "" }
  },

  "ledger.restore": (_ctx, payload, result) => {
    if (!result?.changed) return null
    return { status: "done", claimId: safeId(result.id || payload?.id) }
  },

  "ledger.import": (_ctx, _payload, result) => {
    if (!isObj(result) || result.changed === false) return null
    return {
      status: "done",
      detail: Number.isSafeInteger(result.seq) ? `seq=${result.seq}` : "",
    }
  },

  "results.group": (ctx, payload, result) => {
    if (result !== true) return null
    return {
      status: "done",
      files: collectFiles(payload?.path),
      detail: payload?.group ? say(ctx, "已设分组", "Group set") : say(ctx, "已取消分组", "Group cleared"),
    }
  },

  "numbers.loadPilot": (_ctx, _payload, result) => (isObj(result) ? { status: "done" } : null),

  "numbers.importCsv": (ctx, payload, result) => {
    if (result?.cancelled) return { status: "skipped", detail: say(ctx, "已取消", "Cancelled") }
    if (!isObj(result?.state)) return null
    return { status: "done", files: collectFiles(payload?.path) }
  },

  "numbers.setDataset": (_ctx, payload, result) => {
    if (!isObj(result)) return null
    return { status: "done", detail: payload?.id ? `dataset=${safeId(payload.id)}` : "" }
  },

  "numbers.addCheck": (_ctx, _payload, result) => {
    if (!result?.checkId) return null
    return { status: "done", detail: `check=${safeId(result.checkId)}` }
  },

  "numbers.removeCheck": (_ctx, payload, result) => {
    if (!isObj(result)) return null
    return { status: "done", detail: payload?.id ? `check=${safeId(payload.id)}` : "" }
  },

  "numbers.recompute": (_ctx, _payload, result) => {
    const run = result?.run
    if (!isObj(run)) return null
    const hasIssues = Array.isArray(run.results) && run.results.some(item => item?.status === "error" || item?.status === "unavailable")
    return {
      status: hasIssues ? "unknown" : "done",
      detail: [
        run.id ? `run=${safeId(run.id)}` : "",
        Array.isArray(run.results) ? `checks=${run.results.length}` : "",
      ].filter(Boolean).join(" · "),
    }
  },

  "numbers.export": (ctx, _payload, result) => {
    if (!result?.saved) return { status: "skipped", detail: say(ctx, "已取消导出", "Export cancelled") }
    return {
      status: "done",
      files: collectFiles(result.saved),
      detail: result.runId ? `run=${safeId(result.runId)}` : "",
    }
  },

  "flows.run": (_ctx, _payload, result) => {
    if (result?.reused === true) return null
    const run = result?.run
    if (!isObj(run)) return null
    return {
      status: flowRunStatus(run.status),
      files: collectFiles(run.outputs),
      detail: [
        run.id ? `flowRun=${safeId(run.id)}` : "",
        safeCode(run.status) ? `status=${safeCode(run.status)}` : "",
      ].filter(Boolean).join(" · "),
    }
  },

  "flows.solidify": (_ctx, _payload, result) => {
    if (result?.reused === true || !isObj(result?.workflow)) return null
    return {
      status: "done",
      detail: result.workflow.id ? `workflow=${safeId(result.workflow.id)}` : "",
    }
  },

  "flows.matrix.start": (_ctx, _payload, result) => {
    if (!isObj(result?.batch)) return null
    return { status: "done", detail: result.batch.id ? `batch=${safeId(result.batch.id)}` : "" }
  },

  "flows.batch.step": (_ctx, _payload, result) => {
    if (!result?.group || result?.reused === true) return null
    const run = result?.run
    return {
      status: isObj(run) ? flowRunStatus(run.status) : "unknown",
      files: collectFiles(run?.outputs),
      detail: [
        result.batch?.id ? `batch=${safeId(result.batch.id)}` : "",
        result.group?.id ? `group=${safeId(result.group.id)}` : "",
      ].filter(Boolean).join(" · "),
    }
  },

  "flows.batch.interrupt": (_ctx, _payload, result) => {
    if (result?.batch?.status !== "interrupted") return null
    return {
      status: "stopped",
      detail: result.batch?.id ? `batch=${safeId(result.batch.id)}` : "",
    }
  },

  "flows.batch.resume": (_ctx, _payload, result) => {
    const executed = Array.isArray(result?.executedGroupIds) ? result.executedGroupIds.length : 0
    if (executed === 0) return null
    return {
      status: flowRunStatus(result?.batch?.status),
      detail: [
        result.batch?.id ? `batch=${safeId(result.batch.id)}` : "",
        `executed=${executed}`,
      ].filter(Boolean).join(" · "),
    }
  },

  "handoff.export": (ctx, _payload, result) => {
    if (result?.cancelled) return { status: "skipped", detail: say(ctx, "已取消导出", "Export cancelled") }
    if (result?.ok !== true) return null
    const totalFiles = Number.isFinite(result?.totals?.files) ? result.totals.files : null
    return { status: "done", detail: totalFiles !== null ? `files=${totalFiles}` : "" }
  },

  "library.importCSL": (_ctx, _payload, result) => {
    if (result?.cancelled) return { status: "skipped" }
    if (result?.ok === false) return { status: "failed", detail: safeCode(result.code) }
    const added = typeof result?.added === "number" ? result.added : null
    if (added === 0) return null
    return { status: "done", detail: added !== null ? `added=${added}` : "" }
  },

  "library.importZotero": (_ctx, _payload, result) => {
    if (result?.ok === false) return { status: "failed", detail: safeCode(result.code) }
    const added = typeof result?.added === "number" ? result.added : null
    if (added === 0) return null
    return { status: "done", detail: added !== null ? `added=${added}` : "" }
  },

  "library.addManual": (_ctx, _payload, result) => {
    if (result?.ok !== true) return null
    return { status: "done", detail: result.id ? `item=${safeId(result.id)}` : "" }
  },

  "library.attach": (_ctx, payload, result) => {
    if (result?.cancelled) return { status: "skipped" }
    if (result?.ok !== true) return null
    return {
      status: result.readFailed ? "unknown" : "done",
      files: collectFiles(payload?.path),
      detail: [
        result.attachmentId ? `att=${safeId(result.attachmentId)}` : "",
        result.readFailed ? (safeCode(result.readErrorCode) || "unreadable") : "",
      ].filter(Boolean).join(" · "),
    }
  },

  "library.relink": (ctx, payload, result) => ACTION_MAP["library.attach"](ctx, payload, result),

  "library.readPage": (_ctx, _payload, result) => {
    if (!isObj(result)) return null
    const status = libraryReadStatus(result)
    if (status === "skipped") return null
    return {
      status,
      detail: [
        result.attachmentId ? `att=${safeId(result.attachmentId)}` : "",
        safeCode(result.code || result.status),
      ].filter(Boolean).join(" · "),
    }
  },

  "library.readFullText": (_ctx, _payload, result) => {
    if (!isObj(result)) return null
    const status = libraryReadStatus(result)
    if (status === "skipped") return null
    return {
      status,
      detail: [
        result.attachmentId ? `att=${safeId(result.attachmentId)}` : "",
        typeof result.extracted === "number" ? `pages=${result.extracted}` : "",
        safeCode(result.code || result.status),
      ].filter(Boolean).join(" · "),
    }
  },

  "library.addAnnotation": (_ctx, _payload, result) => {
    if (result?.ok !== true) return null
    return { status: "done", detail: result.id ? `note=${safeId(result.id)}` : "" }
  },

  "library.reviseAnnotation": (_ctx, payload, result) => {
    if (result?.ok !== true) return null
    const noteId = safeId(result.id || payload?.id)
    return { status: "done", detail: noteId ? `note=${noteId}` : "" }
  },

  "library.addRelation": (_ctx, _payload, result) => {
    if (result?.ok !== true) return null
    return { status: "done", detail: result.id ? `rel=${safeId(result.id)}` : "" }
  },

  "library.merge": (_ctx, _payload, result) => (result?.ok === true ? { status: "done" } : null),
  "library.dismissDuplicate": (_ctx, _payload, result) => (result?.ok === true ? { status: "done" } : null),

  "library.freezeProtocol": (_ctx, _payload, result) => {
    if (result?.ok !== true) return null
    const ver = Number.isSafeInteger(result?.protocol?.version) ? `v${result.protocol.version}` : ""
    return { status: "done", detail: ver }
  },

  "library.screen": (_ctx, _payload, result) => {
    if (result?.ok !== true || result?.unchanged === true) return null
    return { status: "done", detail: safeCode(result?.decision?.decision) }
  },

  "library.extractValues": (_ctx, _payload, result) => {
    if (result?.ok !== true || result?.unchanged === true) return null
    return { status: "done" }
  },

  "library.setDomain": (_ctx, _payload, result) => {
    if (result?.ok !== true) return null
    return { status: "done", detail: safeCode(result.domain) }
  },

  "reports.setDomain": (_ctx, _payload, result) => {
    if (!isObj(result)) return null
    return { status: "done", detail: safeCode(result.activeDomain || "default") }
  },

  "reports.saveFields": (_ctx, payload, result) => {
    if (!isObj(result)) return null
    return {
      status: "done",
      claimId: safeId(payload?.claimId),
      detail: safeCode(payload?.domain),
    }
  },

  "reports.export": (ctx, _payload, result) => {
    if (result?.cancelled) return { status: "skipped", detail: say(ctx, "已取消导出", "Export cancelled") }
    if (result?.saved !== true) return null
    return {
      status: "done",
      files: collectFiles(result.path),
      detail: result.record?.version ? `v${result.record.version}` : "",
    }
  },

  "reports.reprint": (ctx, _payload, result) => {
    if (result?.cancelled) return { status: "skipped", detail: say(ctx, "已取消导出", "Export cancelled") }
    if (result?.saved !== true) return null
    return {
      status: "done",
      files: collectFiles(result.path),
      detail: result.record?.version ? `v${result.record.version}` : "",
    }
  },

  "reports.regenerate": (ctx, _payload, result) => {
    if (result?.unchanged === true) return null
    if (result?.cancelled) return { status: "skipped", detail: say(ctx, "已取消", "Cancelled") }
    if (result?.saved !== true) return null
    return {
      status: "done",
      files: collectFiles(result.path),
      detail: result.record?.version ? `v${result.record.version}` : "",
    }
  },

  "reports.sync": (_ctx, _payload, result) => {
    const saved = Number.isSafeInteger(result?.savedCount) ? result.savedCount : 0
    const failed = Number.isSafeInteger(result?.failedCount) ? result.failedCount : 0
    if (saved === 0 && failed === 0) return null
    const status = failed > 0 ? (saved > 0 ? "unknown" : "failed") : "done"
    return { status, detail: `saved=${saved} · failed=${failed}` }
  },

  "review.setEnabled": (ctx, _payload, result) => {
    if (typeof result?.enabled !== "boolean") return null
    return {
      title: result.enabled
        ? say(ctx, "开启独立审查开关", "Enable independent review")
        : say(ctx, "关闭独立审查开关", "Disable independent review"),
      status: "done",
    }
  },

  "review.authorize": (ctx, payload, result) => {
    if (result?.existing === true) return null
    if (result?.cancelled === true || result?.approved === false) {
      return { status: "skipped", claimId: safeId(payload?.claimId), detail: say(ctx, "未确认", "Not confirmed") }
    }
    if (result?.approved !== true) return null
    return {
      status: "done",
      claimId: safeId(result.grant?.claimId || payload?.claimId),
      model: safeId(result.grant?.modelId || payload?.modelId, 140),
      effort: safeId(result.grant?.effort || payload?.effort, 64),
      detail: result.grant?.id ? `grant=${safeId(result.grant.id)}` : "",
    }
  },

  "review.grant": (ctx, payload, result) => ACTION_MAP["review.authorize"](ctx, payload, result),

  "review.run": (_ctx, payload, result) => {
    if (result?.replayed === true) return null
    const grantId = safeId(result?.grant?.id || payload?.grantId)
    return {
      status: reviewStatus(result),
      claimId: safeId(result?.grant?.claimId),
      model: safeId(result?.grant?.modelId, 140),
      effort: safeId(result?.grant?.effort, 64),
      detail: [
        grantId ? `grant=${grantId}` : "",
        safeCode(result?.grant?.status || result?.outcome?.kind),
      ].filter(Boolean).join(" · "),
    }
  },

  "review.execute": (ctx, payload, result) => ACTION_MAP["review.run"](ctx, payload, result),

  "review.revoke": (_ctx, _payload, result) => {
    if (!result?.revoked) return null
    const count = Array.isArray(result.revokedIds) ? result.revokedIds.length : 0
    return { status: "stopped", detail: `revoked=${count}` }
  },

  "review.cancel": (ctx, payload, result) => ACTION_MAP["review.revoke"](ctx, payload, result),

  "schedule.save": (_ctx, payload, result) => {
    if (!isObj(result)) return null
    const kind = safeCode(payload?.task?.kind)
    return { status: "done", detail: kind ? `kind=${kind}` : "" }
  },

  "schedule.pause": (_ctx, payload, result) => {
    if (!isObj(result)) return null
    return { status: "stopped", detail: payload?.id ? `rule=${safeId(payload.id)}` : "" }
  },

  "schedule.resume": (_ctx, payload, result) => {
    if (!isObj(result)) return null
    return { status: "done", detail: payload?.id ? `rule=${safeId(payload.id)}` : "" }
  },

  "schedule.revoke": (_ctx, payload, result) => {
    if (!isObj(result)) return null
    return { status: "stopped", detail: payload?.id ? `rule=${safeId(payload.id)}` : "" }
  },

  "authority.save": (_ctx, payload, result) => {
    if (!isObj(result)) return null
    const mode = safeCode(result.mode || payload?.mode)
    const data = safeCode(result.data || payload?.data)
    const count = Array.isArray(result.categories) ? result.categories.length : 0
    return {
      status: "done",
      detail: [
        mode ? `mode=${mode}` : "",
        data ? `data=${data}` : "",
        `cats=${count}`,
        result.allowBackground ? "bg=on" : "bg=off",
      ].filter(Boolean).join(" · "),
    }
  },

  "authority.revoke": (_ctx, _payload, result) => {
    if (!isObj(result)) return null
    const mode = safeCode(result.mode)
    return { status: "stopped", detail: mode ? `mode=${mode}` : "" }
  },

  "relay.decide": (ctx, payload, result) => {
    if (result !== true || typeof payload?.accept !== "boolean") return null
    const accepted = payload.accept === true
    return {
      title: accepted
        ? say(ctx, "采纳 AI 协作草稿", "Accept AI relay draft")
        : say(ctx, "拒绝 AI 协作草稿", "Reject AI relay draft"),
      status: accepted ? "done" : "skipped",
      detail: [
        payload?.id ? `draft=${safeId(payload.id)}` : "",
        accepted ? "accepted" : "rejected",
      ].filter(Boolean).join(" · "),
    }
  },

  "versions.restore": (_ctx, payload, result) => {
    if (result?.cancelled === true) return { status: "skipped", files: collectFiles(result.path) }
    if (result?.unchanged === true) return null
    if (result?.restored === true) {
      const versionId = safeId(result.id || payload?.id)
      return {
        status: "done",
        files: collectFiles(result.path),
        detail: versionId ? `version=${versionId}` : "",
      }
    }
    return { status: "unknown", files: collectFiles(result?.path) }
  },

  "versions.restoreRun": (_ctx, payload, result) => {
    if (result?.cancelled === true) {
      return { status: "skipped", detail: payload?.runId ? `targetRun=${safeId(payload.runId)}` : "" }
    }
    const restored = Array.isArray(result?.restored) ? result.restored : []
    const skipped = Array.isArray(result?.skipped) ? result.skipped : []
    if (!restored.length && !skipped.length) return null
    if (!restored.length && skipped.length) {
      return { status: "skipped", detail: `restored=0 · skipped=${skipped.length}` }
    }
    const hasErrorSkip = Array.isArray(result?.details) && result.details.some(item =>
      item?.reason && ERROR_SKIP_REASONS.has(item.reason))
    return {
      status: hasErrorSkip ? "unknown" : "done",
      files: collectFiles(restored),
      detail: [
        payload?.runId ? `targetRun=${safeId(payload.runId)}` : "",
        `restored=${restored.length}`,
        `skipped=${skipped.length}`,
      ].filter(Boolean).join(" · "),
    }
  },
}

export async function manualEvent(ctx, action, payload, result, startedAt, error) {
  if (typeof action !== "string") return null
  const name = action.trim()
  if (!name || name === "journal" || name.startsWith("journal.") || IGNORED_EXACT.has(name)) return null
  if (!Object.hasOwn(ACTION_MAP, name)) return null

  const input = isObj(payload) ? payload : {}
  const now = Date.now()
  const startMs = typeof startedAt === "number" && Number.isFinite(startedAt) && startedAt >= 0 ? startedAt : 0
  const durationMs = startMs > 0 ? Math.max(0, Math.trunc(now - startMs)) : 0
  const commandId = safeId(input.commandId, 120)
  const page = pageFor(name)

  if (error) {
    const code = safeCode(error?.code)
    if (PROJECT_SWITCH_ERROR_CODES.has(code)) return null
    const status = NON_FAILURE_ERROR_CODES.has(code) ? "skipped" : "failed"
    const event = {
      runId: "",
      at: now,
      actor: "user",
      action: name,
      page,
      title: titleOf(ctx, name),
      status,
      detail: code ? `code=${code}` : (status === "skipped" ? say(ctx, "已取消", "Cancelled") : say(ctx, "操作未完成", "Action failed")),
      durationMs,
      files: [],
    }
    if (commandId) event.commandId = commandId
    return await record(ctx, event)
  }

  if (result?.replayed === true) return null
  const mapped = ACTION_MAP[name](ctx, input, result)
  if (!mapped) return null

  const event = {
    runId: "",
    at: now,
    actor: "user",
    action: name,
    page: mapped.page || page,
    title: mapped.title || titleOf(ctx, name),
    status: mapped.status,
    detail: mapped.detail || "",
    durationMs,
    files: Array.isArray(mapped.files) ? mapped.files : [],
  }
  if (commandId) event.commandId = commandId
  if (mapped.claimId) event.claimId = mapped.claimId
  if (mapped.model) event.model = mapped.model
  if (mapped.effort) event.effort = mapped.effort
  return await record(ctx, event)
}
