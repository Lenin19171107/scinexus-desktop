const REASON_TEXT = {
  fulltext: ["全文材料，仅记录缺口，不打包", "Full text; recorded as a gap, not packaged"],
  large: ["超过单文件大小上限", "Above the single-file size limit"],
  missing: ["导出时未找到文件", "File was missing at export"],
  symlink: ["链接、目录联接或硬链接，已排除", "Link, junction, or hard link excluded"],
  executable: ["可执行程序或原生二进制，已排除", "Executable or native binary excluded"],
  credential: ["疑似凭据，已排除", "Possible credential excluded"],
  "unsafe-path": ["绝对路径、私有位置或不安全文本，已隐藏或排除", "Absolute/private path or unsafe text hidden or excluded"],
  unreadable: ["文件无法稳定读取，已排除", "File could not be read reliably"],
  "not-selected": ["还有可选资料未被勾选", "Optional materials left unselected"],
  "not-file": ["不是普通文件，已排除", "Not a regular file"],
}

const ROLE_TEXT = {
  input: ["输入", "Input"],
  script: ["脚本（仅文本）", "Script (text only)"],
  output: ["输出", "Output"],
  log: ["日志", "Log"],
  source: ["来源", "Source"],
}

const EVIDENCE_TEXT = {
  changed: ["记录：已变更", "Recorded: changed"],
  verified: ["记录：内容比对一致", "Recorded: content matched"],
  missing: ["记录：缺失", "Recorded: missing"],
  unavailable: ["记录：不可用", "Recorded: unavailable"],
  unverified: ["记录：未核对", "Recorded: unverified"],
}

const BASELINE_TEXT = {
  match: ["与历史记录摘要一致", "Matches recorded digest"],
  mismatch: ["旧依据不符", "Differs from recorded basis"],
  unrecorded: ["旧依据无摘要", "No recorded digest"],
  partial: ["旧依据仅部分有摘要", "Some evidence lacked a digest"],
}

const FLOW_REASON_TEXT = {
  "module-unavailable": ["工作流模块尚未提供运行记录接口", "The workflow module does not yet expose a run-record interface"],
  "not-available": ["未找到可用的运行记录接口", "No run-record interface is available"],
  "read-failed": ["读取流程运行记录失败", "Workflow run records could not be read"],
  invalid: ["流程运行记录格式不可用", "Workflow run records have an unusable shape"],
}

export async function render(container, api) {
  const zh = api.zh !== false
  const t = (chinese, english) => zh ? chinese : english
  const number = new Intl.NumberFormat(zh ? "zh-CN" : "en-US")
  let disposed = false
  let busy = ""
  let overview = null
  let loadError = ""
  let selectedClaims = new Set()
  let deselectedMaterials = new Set()
  let includeBrief = false
  let includeMemories = false
  let selectedRuns = new Set()
  let exportPreview = null
  let exportError = ""
  let exportMessage = null
  let importPreview = null
  let importError = ""
  let importMessage = ""

  const alive = () => !disposed && !api.signal?.aborted
  const cleanup = () => { disposed = true }
  api.signal?.addEventListener("abort", cleanup, {once: true})

  function h(tag, attrs = {}, ...children) {
    const element = document.createElement(tag)
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === undefined || value === null || value === false) continue
      if (key === "class") element.className = value
      else if (key === "checked" || key === "disabled" || key === "hidden") element[key] = Boolean(value)
      else if (key === "text") element.textContent = value
      else if (key.startsWith("on") && typeof value === "function") element.addEventListener(key.slice(2), value)
      else if (key === "dataset") Object.assign(element.dataset, value)
      else element.setAttribute(key, value === true ? "" : String(value))
    }
    for (const child of children.flat(Infinity)) {
      if (child === null || child === undefined || child === false) continue
      element.append(child instanceof Node ? child : document.createTextNode(String(child)))
    }
    return element
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return "—"
    if (bytes < 1024) return `${number.format(bytes)} B`
    if (bytes < 1024 * 1024) return `${new Intl.NumberFormat(zh ? "zh-CN" : "en-US", {maximumFractionDigits: 1}).format(bytes / 1024)} KB`
    return `${new Intl.NumberFormat(zh ? "zh-CN" : "en-US", {maximumFractionDigits: 1}).format(bytes / 1024 / 1024)} MB`
  }

  function formatTime(value) {
    const date = new Date(value)
    if (!Number.isFinite(date.getTime())) return ""
    return new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {dateStyle: "medium", timeStyle: "short"}).format(date)
  }

  function shortHash(value) {
    return typeof value === "string" && value.length > 14 ? value.slice(0, 12) + "…" : value || "—"
  }

  function reasonLabel(reason) {
    const copy = REASON_TEXT[reason] || [t("未打包的原因为未知", "Not packaged for an unspecified reason"), "Not packaged"]
    return zh ? copy[0] : copy[1]
  }

  function roleLabel(role) {
    const copy = ROLE_TEXT[role] || [role || "资料", role || "Material"]
    return zh ? copy[0] : copy[1]
  }

  function evidenceLabel(status) {
    const copy = EVIDENCE_TEXT[status] || EVIDENCE_TEXT.unverified
    return zh ? copy[0] : copy[1]
  }

  function baselineLabel(status) {
    const copy = BASELINE_TEXT[status] || BASELINE_TEXT.unrecorded
    return zh ? copy[0] : copy[1]
  }

  function baselineBadge(status) {
    const tone = status === "match" ? "ok" : status === "mismatch" ? "bad" : "warn"
    return h("span", {class: "badge " + tone}, baselineLabel(status))
  }

  function baselineDetail(pathValue, status, mode) {
    if (status === "mismatch") {
      return mode === "export"
        ? t(`将写入“${pathValue}”的当前字节，其包内摘要会与清单一致；但历史记录固定的是另一摘要，旧结论并未按当前文件核验。`, `Current bytes of “${pathValue}” will be written and will match the package digest, but the historical record fixed a different digest. The old claim is not verified against the current file.`)
        : t(`“${pathValue}”的包内字节与清单一致，但历史记录的固定摘要不同。包内是最新字节，不是旧结论当时依据的版本；不能据此认定旧依据已核验。`, `Packaged bytes of “${pathValue}” match the manifest, but the recorded historical digest differs. The package holds current bytes, not the version behind the old claim; the old basis is not verified.`)
    }
    if (status === "partial") {
      return mode === "export"
        ? t(`“${pathValue}”的历史证据只有部分记录了摘要；当前字节即使与已有摘要一致，也不能确认全部旧依据。`, `Only some evidence for “${pathValue}” recorded a digest. Even if current bytes match the recorded digest, not all of the old basis is confirmed.`)
        : t(`“${pathValue}”的包内字节与清单一致，但历史证据只有部分记录了摘要，不能确认全部旧依据与当前文件一致。`, `Packaged bytes of “${pathValue}” match the manifest, but only some historical evidence recorded a digest. The full old basis is not confirmed against the current file.`)
    }
    return mode === "export"
      ? t(`“${pathValue}”的历史证据没有记录摘要，无法比对旧依据；导出不会把未记录的历史内容当作已核验。`, `Historical evidence for “${pathValue}” has no recorded digest, so the old basis cannot be compared. Export does not treat unrecorded history as verified.`)
      : t(`“${pathValue}”的包内字节与清单一致，但历史证据没有记录摘要，无法确认它与旧依据一致。`, `Packaged bytes of “${pathValue}” match the manifest, but historical evidence has no recorded digest, so agreement with the old basis is not established.`)
  }

  function flowReason(reason) {
    const copy = FLOW_REASON_TEXT[reason] || [t("当前未能取得流程运行记录", "Workflow run records are currently unavailable"), "Workflow runs unavailable"]
    return zh ? copy[0] : copy[1]
  }

  function activeClaims() {
    return overview?.claims || []
  }

  function referencedMaterials() {
    const wanted = new Set()
    for (const claim of activeClaims()) {
      if (!selectedClaims.has(claim.id)) continue
      for (const relative of claim.evidencePaths || []) wanted.add(relative)
    }
    return (overview?.materials || []).filter(item => wanted.has(item.path))
  }

  function includedMaterials() {
    return referencedMaterials().filter(item => item.ok && !deselectedMaterials.has(item.path))
  }

  function selectionPayload() {
    return {
      claimIds: activeClaims().filter(claim => selectedClaims.has(claim.id)).map(claim => claim.id),
      materialPaths: includedMaterials().map(item => item.path),
      includeBrief,
      includeMemories,
      runIds: (overview?.workflows?.runs || []).filter(run => selectedRuns.has(run.id)).map(run => run.id),
    }
  }

  function invalidatePreview() {
    exportPreview = null
    exportError = ""
    exportMessage = null
  }

  function exportMessageView() {
    if (exportMessage) return h("div", {class: "notice hn-message " + (exportMessage.tone || ""), role: "status", tabindex: "-1", dataset: {focus: "notice"}}, exportMessage.text)
    if (exportError) return h("div", {class: "notice bad hn-message", role: "alert", tabindex: "-1", dataset: {focus: "notice"}}, exportError)
    return null
  }

  function importMessageView() {
    if (importError) return h("div", {class: "notice bad hn-message", role: "alert", tabindex: "-1", dataset: {focus: "notice"}}, importError)
    if (importMessage) return h("div", {class: "notice hn-message", role: "status", tabindex: "-1", dataset: {focus: "notice"}}, importMessage)
    return null
  }

  function refresh(focusKey = "") {
    if (!alive()) return
    const activeInside = container.contains(document.activeElement)
    const previousFocus = document.activeElement?.dataset?.focus || ""
    container.replaceChildren(buildPage())
    if (!activeInside && !focusKey) return
    const wanted = focusKey || previousFocus
    let target = null
    if (wanted) target = [...container.querySelectorAll("[data-focus]")].find(node => node.dataset.focus === wanted && !node.disabled) || null
    if (!target && activeInside) target = container.querySelector('[data-focus="notice"]:not([hidden])') || container.querySelector("[data-focus]")
    if (target) target.focus({preventScroll: true})
  }

  function errorText(error) {
    return String(error?.message || error || t("操作没有完成，请重试。", "That did not finish. Try again."))
  }

  async function loadOverview() {
    if (busy) return
    busy = "overview"
    loadError = ""
    refresh()
    try {
      const result = await api.call("handoff.overview", {})
      if (!alive()) return
      overview = result?.ok === true ? result : null
      if (!overview) loadError = t("无法读取交接概览，请重试。", "The handoff overview could not be read. Try again.")
      const active = new Set((overview?.claims || []).map(claim => claim.id))
      selectedClaims = new Set([...selectedClaims].filter(id => active.has(id)))
      includeBrief = includeBrief && overview?.briefAvailable === true
      includeMemories = includeMemories && Number(overview?.memoryCount) > 0
      const runIds = new Set((overview?.workflows?.runs || []).map(run => run.id))
      selectedRuns = new Set([...selectedRuns].filter(id => runIds.has(id)))
    } catch (error) {
      if (!alive()) return
      overview = null
      loadError = errorText(error)
    } finally {
      if (alive()) {
        busy = ""
        refresh("overview-retry")
      }
    }
  }

  async function previewExport() {
    if (busy) return
    const payload = selectionPayload()
    if (payload.claimIds.length === 0) {
      exportError = t("请先选择至少一条结论。", "Choose at least one claim first.")
      refresh("export-preview")
      return
    }
    busy = "preview"
    exportPreview = null
    exportError = ""
    exportMessage = null
    refresh("export-preview")
    try {
      const result = await api.call("handoff.previewExport", payload)
      if (!alive()) return
      exportPreview = result
      if (!result?.ok && (!Array.isArray(result?.blockers) || result.blockers.length === 0)) {
        exportError = t("无法生成预览，请调整选择后重试。", "The preview could not be built. Adjust the selection and try again.")
      }
    } catch (error) {
      if (!alive()) return
      exportError = errorText(error)
      api.toast?.(exportError)
    } finally {
      if (alive()) {
        busy = ""
        refresh("export-preview")
      }
    }
  }

  async function writeExport() {
    if (busy || !exportPreview?.ok || !exportPreview.previewToken) return
    busy = "export"
    exportError = ""
    exportMessage = null
    refresh("export-save")
    try {
      const result = await api.call("handoff.export", {previewToken: exportPreview.previewToken, digest: exportPreview.digest})
      if (!alive()) return
      if (result?.cancelled) {
        exportMessage = {tone: "", text: t("已取消保存，没有写入任何文件。当前预览仍可使用。", "Save cancelled. Nothing was written; this preview is still usable.")}
      } else if (result?.ok) {
        const count = result.totals?.materials ?? 0
        const flowNote = result.workflows?.captured
          ? t(`，含 ${number.format(result.workflows.runs || 0)} 条流程运行`, `, with ${number.format(result.workflows.runs || 0)} workflow run(s)`)
          : t("，并已在包内注明未捕获流程运行", ", with the missing workflow-run capture noted in the package")
        exportMessage = {tone: "ok", text: t(`已写入新文件夹「${result.folder}」：${number.format(count)} 份资料${flowNote}。摘要 ${shortHash(result.digest)}。`, `Written to the new folder “${result.folder}”: ${number.format(count)} material(s)${flowNote}. Digest ${shortHash(result.digest)}.`)}
        exportPreview = null
        api.toast?.(t("交接包已保存到新文件夹。", "Handoff saved to a new folder."))
      }
    } catch (error) {
      if (!alive()) return
      exportError = errorText(error)
      if (error?.code === "preview-expired" || error?.code === "preview-required") exportPreview = null
      api.toast?.(exportError)
    } finally {
      if (alive()) {
        busy = ""
        refresh("notice")
      }
    }
  }

  async function chooseImport() {
    if (busy) return
    busy = "import"
    importError = ""
    importMessage = ""
    refresh("import-choose")
    try {
      const result = await api.call("handoff.import", {})
      if (!alive()) return
      if (result?.cancelled) {
        importMessage = t("已取消选择，当前预览保持不变。", "Selection cancelled. The current preview is unchanged.")
      } else if (result?.ok) {
        importPreview = result
        api.toast?.(t("交接包只读检查完成。", "Read-only handoff check complete."))
      } else {
        importError = t("无法读取该交接包。", "The handoff package could not be read.")
      }
    } catch (error) {
      if (!alive()) return
      importError = errorText(error)
      api.toast?.(importError)
    } finally {
      if (alive()) {
        busy = ""
        refresh("import-choose")
      }
    }
  }

  function blockerText(blocker) {
    const problem = blocker.reason === "credential"
      ? t("疑似凭据", "a possible credential")
      : t("本机绝对路径或控制字符", "a local absolute path or control character")
    const field = {
      claim: t("结论正文", "claim text"),
      method: t("方法", "method"),
      limitations: t("限制", "limitations"),
      goal: t("目标", "goal"),
      environment: t("环境", "environment"),
      next: t("下一步", "next"),
      text: t("正文", "text"),
    }[blocker.field] || t("文本", "text")
    if (blocker.scope === "brief") return t(`项目简报的${field}含有${problem}，不能打包。请移除后重新预览。`, `The project brief’s ${field} contains ${problem} and cannot be packaged. Remove it and preview again.`)
    if (blocker.scope === "memory") return t(`记忆 ${blocker.ref} 的${field}含有${problem}，不能打包。请取消该记忆的附带选项或修改后重试。`, `The ${field} of memory ${blocker.ref} contains ${problem} and cannot be packaged. Disable memory inclusion or revise it.`)
    return t(`结论 ${blocker.ref} 的${field}含有${problem}，不能打包。请回到记录中移除后重新预览。`, `The ${field} of claim ${blocker.ref} contains ${problem} and cannot be packaged. Remove it in the record and preview again.`)
  }

  function buildBoundary() {
    return h("div", {class: "hn-boundary", role: "note"},
      h("strong", {}, t("只读交接", "Read-only handoff")),
      h("span", {}, t("导出只带走你勾选的内容；导入只做本地只读检查。不会运行脚本或工作流，不会写入当前项目，也不会继承任何权限、定时任务或独立审查授权。", "Export carries only what you select. Import is a local read-only check: it runs no script or workflow, writes nothing to the current project, and inherits no permission, schedule, or independent-review authorization.")))
  }

  function buildClaimsStep() {
    const claims = activeClaims()
    const selectable = claims.filter(claim => !claim.blocked)
    const allSelected = selectable.length > 0 && selectable.every(claim => selectedClaims.has(claim.id))
    return h("fieldset", {class: "hn-group"},
      h("legend", {class: "hn-step-title"},
        h("span", {class: "hn-step-index", "aria-hidden": "true"}, "1"),
        h("span", {}, t("选择结论", "Choose claims")),
        h("span", {class: "hn-count"}, t(`${selectedClaims.size} / ${selectable.length} 已选`, `${selectedClaims.size} / ${selectable.length} selected`))),
      h("p", {class: "hn-help"}, t("只交接当前未撤回的结论。作者笔记、反例私密备注和协作配置不在这里附带。", "Only active, non-withdrawn claims can travel. Author notes, private remarks, and collaboration settings are not included.")),
      claims.length === 0 ? h("div", {class: "hn-inline-empty"},
        h("p", {}, t("还没有可交接的活跃结论。可以先在记录中登记一条，或直接从右侧只读预览一个已有交接包。", "There are no active claims to hand off yet. Record one first, or preview an existing package on the right.")),
        h("button", {type: "button", class: "quiet", disabled: Boolean(busy), onclick: () => void api.go("claims")}, t("前往结论与证据", "Open claims and evidence"))) :
        [
          h("div", {class: "hn-tools"},
            h("button", {type: "button", class: "quiet", disabled: Boolean(busy) || selectable.length === 0 || allSelected, dataset: {focus: "claims-all"}, onclick() {
              selectedClaims = new Set(selectable.map(claim => claim.id))
              invalidatePreview()
              refresh("claims-all")
            }}, t("全选可用结论", "Select all available")),
            h("button", {type: "button", class: "quiet", disabled: Boolean(busy) || selectedClaims.size === 0, dataset: {focus: "claims-clear"}, onclick() {
              selectedClaims.clear()
              selectedRuns.clear()
              invalidatePreview()
              refresh("claims-clear")
            }}, t("清空结论", "Clear claims"))),
          h("ul", {class: "hn-claims"}, claims.map(claim => {
            const checked = selectedClaims.has(claim.id)
            return h("li", {class: "hn-claim-item"},
              claim.blocked ? h("div", {class: "hn-claim is-blocked"},
                h("span", {class: "badge bad"}, t("不可导出", "Cannot export")),
                h("p", {class: "hn-claim-text"}, claim.claim),
                h("p", {class: "hn-meta"}, t(`结论 ${claim.id} · 修订 ${claim.revision}`, `Claim ${claim.id} · revision ${claim.revision}`))) :
                [
                  h("label", {class: "hn-choice hn-claim" + (checked ? " is-selected" : "")},
                    h("input", {type: "checkbox", checked, disabled: Boolean(busy), dataset: {focus: `claim:${claim.id}`}, onchange(event) {
                      if (event.currentTarget.checked) selectedClaims.add(claim.id)
                      else selectedClaims.delete(claim.id)
                      invalidatePreview()
                      refresh(`claim:${claim.id}`)
                    }}),
                    h("span", {class: "hn-choice-body"},
                      h("span", {class: "hn-claim-text"}, claim.claim),
                      h("span", {class: "hn-meta"}, t(`修订 ${claim.revision} · ${number.format(claim.evidencePaths?.length || 0)} 项证据路径`, `Revision ${claim.revision} · ${number.format(claim.evidencePaths?.length || 0)} evidence path(s)`)))),
                  (claim.method || claim.limitations) ? h("details", {class: "hn-more"},
                    h("summary", {}, t("查看方法与限制", "View method and limitations")),
                    h("dl", {class: "hn-defs"},
                      claim.method ? [h("dt", {}, t("方法", "Method")), h("dd", {}, claim.method)] : null,
                      claim.limitations ? [h("dt", {}, t("限制", "Limitations")), h("dd", {}, claim.limitations)] : null)) : null,
                ])
          }))
        ])
  }

  function materialRow(item) {
    const reason = reasonLabel(item.reason)
    if (!item.ok) {
      return h("li", {class: "hn-material is-excluded"},
        h("span", {class: "hn-material-mark", "aria-hidden": "true"}),
        h("span", {class: "hn-choice-body"},
          h("code", {class: "hn-path"}, item.path),
          h("span", {class: "hn-meta"}, reason)),
        h("span", {class: "badge warn"}, t("未打包", "Omitted")))
    }
    const checked = !deselectedMaterials.has(item.path)
    return h("li", {class: "hn-material"},
      h("label", {class: "hn-choice"},
        h("input", {type: "checkbox", checked, disabled: Boolean(busy), dataset: {focus: `material:${item.path}`}, onchange(event) {
          if (event.currentTarget.checked) deselectedMaterials.delete(item.path)
          else deselectedMaterials.add(item.path)
          invalidatePreview()
          refresh(`material:${item.path}`)
        }}),
        h("span", {class: "hn-choice-body"},
          h("code", {class: "hn-path"}, item.path),
          h("span", {class: "hn-meta"}, `${formatBytes(item.size)} · ${(item.roles || []).map(roleLabel).join(zh ? "、" : ", ")} · ${baselineLabel(item.baseline)}`))))
  }

  function buildMaterialsStep() {
    const materials = referencedMaterials()
    const eligible = materials.filter(item => item.ok)
    const included = materials.filter(item => item.ok && !deselectedMaterials.has(item.path))
    return h("fieldset", {class: "hn-group"},
      h("legend", {class: "hn-step-title"},
        h("span", {class: "hn-step-index", "aria-hidden": "true"}, "2"),
        h("span", {}, t("选择随包资料", "Choose packaged materials")),
        h("span", {class: "hn-count"}, t(`${included.length} / ${eligible.length} 已选`, `${included.length} / ${eligible.length} selected`))),
      h("p", {class: "hn-help"}, t("这里只包含所选结论引用的资料。PDF 全文、电子书、超过 16 MB 的大文件、可执行程序和疑似凭据不会被打包，并会在清单中注明缺口。脚本仅作为静态文本资料，接收方不能借此直接执行。", "Only materials referenced by the chosen claims appear here. PDF full texts, e-books, files over 16 MB, executables, and possible credentials are never packaged and are recorded as gaps. Scripts travel only as inert text and are not run by the receiver.")),
      selectedClaims.size === 0 ? h("p", {class: "hn-hint"}, t("先在第一步选择结论，这里会列出相关且可携带的资料，以及必须排除的项目。", "Choose claims in step 1. Eligible materials and required exclusions will appear here.")) :
        materials.length === 0 ? h("p", {class: "hn-hint"}, t("所选结论没有登记资料路径。仍可交接正文，但接收方会看到没有随包材料。", "The selected claims list no material paths. Their text can still travel, but the receiver will see that no files were attached.")) :
          h("ul", {class: "hn-materials"}, materials.map(materialRow)),
      Number(overview?.hiddenEvidence) > 0 ? h("p", {class: "hn-hint hn-hidden"}, t(`另有 ${number.format(overview.hiddenEvidence)} 项证据路径指向私有位置或不安全路径，已隐藏名称，不会读取或写入交接包。`, `${number.format(overview.hiddenEvidence)} evidence path(s) point to private or unsafe locations. Their names are hidden and they will not be read or packaged.`)) : null,
      h("div", {class: "hn-options"},
        h("h4", {}, t("可选附带内容", "Optional sections")),
        h("label", {class: "hn-inline-option"},
          h("input", {type: "checkbox", checked: includeBrief, disabled: Boolean(busy) || !overview?.briefAvailable, dataset: {focus: "option-brief"}, onchange(event) {
            includeBrief = event.currentTarget.checked
            invalidatePreview()
            refresh("option-brief")
          }}),
          h("span", {}, t("项目简报（目标、环境、下一步）", "Project brief (goal, environment, next step)")),
          !overview?.briefAvailable ? h("span", {class: "badge"}, t("未填写", "Empty")) : null),
        h("label", {class: "hn-inline-option"},
          h("input", {type: "checkbox", checked: includeMemories, disabled: Boolean(busy) || !(Number(overview?.memoryCount) > 0), dataset: {focus: "option-memories"}, onchange(event) {
            includeMemories = event.currentTarget.checked
            invalidatePreview()
            refresh("option-memories")
          }}),
          h("span", {}, Number(overview?.memoryCount) > 0
            ? t(`活动记忆（仅属于所选结论的 ${number.format(overview.memoryCount)} 条候选）`, `Active memory (${number.format(overview.memoryCount)} eligible for selected claims)`)
            : t("活动记忆（当前没有可附带的条目）", "Active memory (none available to include)")),
          h("span", {class: "badge"}, t("默认不附带", "Off by default")))))
  }

  function buildRuns() {
    const flows = overview?.workflows || {captured: false, reason: "not-available", runs: [], hiddenRuns: 0}
    if (!flows.captured) {
      return h("div", {class: "hn-run-status"},
        h("h4", {}, t("可选流程运行记录", "Optional workflow runs")),
        h("div", {class: "notice warn"}, t(`流程运行未捕获：${flowReason(flows.reason)}。仍可交接，清单会明确注明没有重放信息。`, `Workflow runs were not captured: ${flowReason(flows.reason)}. You can still hand off; the manifest will explicitly note the missing replay information.`)))
    }
    if (!flows.runs?.length) {
      return h("div", {class: "hn-run-status"},
        h("h4", {}, t("可选流程运行记录", "Optional workflow runs")),
        h("div", {class: "notice warn"}, t(`未捕获到可安全列出的流程运行${flows.hiddenRuns ? `（另有 ${flows.hiddenRuns} 条记录因包含不可导出路径而隐藏）` : ""}。仍可交接，包内会注明没有运行记录。`, `No workflow runs could be safely listed${flows.hiddenRuns ? ` (${flows.hiddenRuns} more record(s) hidden because they contained non-exportable paths)` : ""}. You can still hand off; the package will note that no run records were included.`)))
    }
    return h("div", {class: "hn-run-status"},
      h("h4", {}, t("可选流程运行记录", "Optional workflow runs"), h("span", {class: "hn-count"}, t(`${selectedRuns.size} 已选`, `${selectedRuns.size} selected`))),
      h("p", {class: "hn-help"}, t("由工作流模块的只读列表提供，只记录标识、标题、状态以及项目内相对输入输出路径；不会携带命令、凭据或本机路径。", "Supplied read-only by the workflow module: only identifiers, titles, status, and project-relative input/output paths are carried. Commands, credentials, and local paths are excluded.")),
      h("ul", {class: "hn-runs"}, flows.runs.map(run => {
        const checked = selectedRuns.has(run.id)
        return h("li", {class: "hn-run-item"},
          h("label", {class: "hn-choice" + (checked ? " is-selected" : "")},
            h("input", {type: "checkbox", checked, disabled: Boolean(busy), dataset: {focus: `run:${run.id}`}, onchange(event) {
              if (event.currentTarget.checked) selectedRuns.add(run.id)
              else selectedRuns.delete(run.id)
              invalidatePreview()
              refresh(`run:${run.id}`)
            }}),
            h("span", {class: "hn-choice-body"},
              h("span", {class: "hn-run-title"}, h("strong", {}, run.title || run.id), h("span", {class: "badge"}, run.status || "—")),
              h("span", {class: "hn-meta"}, t(`${run.id} · 输入 ${run.inputs.length} · 输出 ${run.outputs.length}`, `${run.id} · ${run.inputs.length} input(s) · ${run.outputs.length} output(s)`)))),
          (run.inputs.length || run.outputs.length) ? h("details", {class: "hn-more"},
            h("summary", {}, t("查看相对路径", "View relative paths")),
            h("div", {class: "hn-run-paths"},
              run.inputs.length ? h("div", {}, h("span", {class: "hn-meta"}, t("输入", "Inputs")), ...run.inputs.map(value => h("code", {class: "hn-path"}, value))) : null,
              run.outputs.length ? h("div", {}, h("span", {class: "hn-meta"}, t("输出", "Outputs")), ...run.outputs.map(value => h("code", {class: "hn-path"}, value))) : null)) : null)
      })),
      Number(flows.hiddenRuns) > 0 ? h("p", {class: "hn-hint hn-hidden"}, t(`另有 ${number.format(flows.hiddenRuns)} 条记录因含有不可安全导出的字段或外部路径，已隐藏并记为缺口。`, `${number.format(flows.hiddenRuns)} other record(s) contained unsafe fields or external paths, were hidden, and are recorded as a gap.`)) : null)
  }

  function omissionsList(omissions) {
    if (!omissions?.length) return null
    return h("div", {class: "hn-grip"},
      h("h4", {}, t("未打包与缺口", "Not packaged / gaps")),
      h("ul", {class: "hn-omissions"}, omissions.map(item => h("li", {},
        h("span", {class: "badge warn"}, reasonLabel(item.reason)),
        item.count !== undefined ? h("span", {}, t(`${number.format(item.count)} 项`, `${number.format(item.count)} item(s)`)) : null,
        item.path ? h("code", {class: "hn-path"}, item.path) : item.count === undefined ? h("span", {class: "muted"}, t("私有或不安全位置，名称已隐藏", "Private or unsafe location; name hidden")) : null))))
  }

  function baselineGapsNotice(gaps, mode) {
    if (!gaps?.length) return null
    return h("div", {class: "notice warn hn-basis-notice", role: "status"},
      h("strong", {}, mode === "export"
        ? t("历史依据存在缺口：这些旧结论不能视为已按当前文件核验。", "Historical-basis gaps: these old claims are not verified against the current files.")
        : t("包内字节一致不等于历史依据一致。", "Matching package bytes does not mean the historical basis matches.")),
      h("ul", {}, gaps.map(item => h("li", {}, baselineDetail(item.path, item.baseline, mode)))))
  }

  function buildPreviewCard() {
    const preview = exportPreview
    if (!preview) return null
    if (!preview.ok) {
      const blockers = Array.isArray(preview.blockers) ? preview.blockers : []
      return h("div", {class: "notice bad hn-blockers", role: "alert"},
        h("strong", {}, t("当前选择还不能导出", "This selection cannot be exported yet")),
        h("ul", {}, blockers.map(blocker => h("li", {}, blockerText(blocker)))))
    }
    const total = preview.totals || {}
    const runs = preview.workflows?.runs || []
    const sections = (preview.memories?.length || preview.brief) ? h("div", {class: "hn-grip"},
      h("h4", {}, t("附带内容", "Included sections")),
      h("p", {class: "hn-meta"}, [
        preview.brief ? t("项目简报", "project brief") : null,
        preview.memories?.length ? t(`${preview.memories.length} 条活动记忆`, `${preview.memories.length} active memory item(s)`) : null,
      ].filter(Boolean).join(zh ? "、" : ", "))) : null
    const baselineWarnings = baselineGapsNotice(preview.baselineGaps || [], "export")
    const materialRows = (preview.materials || []).map(item => h("tr", {},
      h("td", {},
        h("code", {class: "hn-path"}, item.path),
        h("small", {class: "hn-block-meta"}, (item.roles || []).map(roleLabel).join(zh ? "、" : ", "))),
      h("td", {class: "hn-num"}, formatBytes(item.size)),
      h("td", {}, h("code", {title: item.sha256}, shortHash(item.sha256))),
      h("td", {}, baselineBadge(item.baseline))))
    const materialTable = h("div", {class: "hn-table-wrap"},
      h("table", {class: "hn-table"},
        h("thead", {}, h("tr", {},
          h("th", {scope: "col"}, t("相对路径", "Relative path")),
          h("th", {scope: "col"}, t("大小", "Size")),
          h("th", {scope: "col"}, t("SHA-256", "SHA-256")),
          h("th", {scope: "col"}, t("历史依据比对", "Historical basis")))),
        h("tbody", {}, materialRows)))
    const materialBlock = (preview.materials?.length || 0) > 0
      ? h("div", {class: "hn-grip"},
        h("h4", {}, t("将随包的资料", "Materials to package")),
        materialTable)
      : h("p", {class: "hn-hint"}, t("预览中不含资料文件，只包含结论和其他已选文字。", "No material files are included; only claims and other selected text travel."))
    return h("section", {class: "hn-preview", "aria-label": t("导出预览", "Export preview"), "aria-live": "polite"},
      h("div", {class: "hn-preview-head"},
        h("h4", {}, t("已生成可核对的导出预览", "Export preview ready to review")),
        h("span", {class: "badge ok"}, t("尚未写入", "Nothing written yet"))),
      h("dl", {class: "hn-summary"},
        h("div", {}, h("dt", {}, t("结论", "Claims")), h("dd", {}, number.format(total.claims || 0))),
        h("div", {}, h("dt", {}, t("资料", "Materials")), h("dd", {}, `${number.format(total.materials || 0)} · ${formatBytes(total.totalBytes || 0)}`)),
        h("div", {}, h("dt", {}, t("流程运行", "Workflow runs")), h("dd", {}, preview.workflows?.captured ? number.format(runs.length) : t("未捕获", "Not captured"))),
        h("div", {}, h("dt", {}, t("缺口", "Gaps")), h("dd", {}, number.format((total.omissions || 0) + (total.baselineGaps || 0))))),
      h("div", {class: "hn-grip"},
        h("h4", {}, t("将写入的结论", "Claims to write")),
        h("ul", {class: "hn-bullets"}, (preview.claims || []).map(item => h("li", {},
          h("span", {}, item.text),
          h("small", {class: "muted"}, ` · ${t("修订", "rev.")} ${item.revision}`))))),
      sections,
      materialBlock,
      baselineWarnings,
      omissionsList(preview.omissions),
      h("p", {class: "hn-digest"}, t("预览摘要", "Preview digest"), ": ", h("code", {}, preview.digest || "—"), " · ", t("有效至", "valid until"), " ", formatTime(preview.expiresAt)),
      h("div", {class: "hn-preview-actions"},
        h("button", {type: "button", class: "primary", disabled: Boolean(busy), dataset: {focus: "export-save"}, onclick: writeExport},
          busy === "export" ? t("等待选择保存位置…", "Waiting for destination…") : t("选择新文件夹并导出…", "Choose a new folder and export…")),
        h("span", {class: "hn-meta"}, t("系统会打开原生保存位置选择器。只写入尚不存在或空的新文件夹，不覆盖已有内容。", "The native save dialog opens next. Only a new or empty folder is used; existing content is never overwritten."))))
  }

  function buildExportPane() {
    return h("section", {class: "hn-pane hn-export", "aria-label": t("导出交接包", "Export a handoff")},
      h("header", {class: "hn-pane-head"},
        h("h3", {}, t("带走一份可验证的交接包", "Take a verifiable handoff")),
        h("p", {}, t("先选结论与资料，再看显式预览，最后才选择新文件夹。清单使用 RO-Crate 1.2 外层元数据和 SciNexus 结构化记录，摘要只说明字节与清单一致。", "Choose claims and materials, review an explicit preview, and only then pick a new folder. The package combines RO-Crate 1.2 metadata with a SciNexus record; digests show byte agreement, not scientific truth."))),
      loadError ? h("div", {class: "notice bad"}, loadError) : null,
      overview ? [buildClaimsStep(), buildMaterialsStep(), buildRuns(),
        h("div", {class: "hn-actions"},
          h("button", {type: "button", class: "primary", disabled: Boolean(busy) || selectedClaims.size === 0, dataset: {focus: "export-preview"}, onclick: previewExport},
            busy === "preview" ? t("正在生成预览…", "Building preview…") : exportPreview ? t("重新生成预览", "Rebuild preview") : t("生成预览", "Generate preview")),
          h("span", {class: "hn-meta"}, selectedClaims.size === 0 ? t("先勾选至少一条结论。", "Select at least one claim.") : t("生成预览不会写入磁盘。", "Building a preview writes nothing to disk."))),
        exportPreview?.ok ? buildPreviewCard() : exportPreview && !exportPreview.ok ? buildPreviewCard() : null,
        exportMessageView()] : busy === "overview" ? h("div", {class: "hn-loading", role: "status"}, t("正在读取项目交接选项…", "Loading handoff options…")) :
        h("div", {class: "hn-inline-empty"},
          h("p", {}, t("交接概览暂未载入。", "The handoff overview is not loaded.")),
          h("button", {type: "button", disabled: Boolean(busy), dataset: {focus: "overview-retry"}, onclick: loadOverview}, t("重试", "Try again"))))
  }

  function readOnlyEvidenceList(files) {
    if (!files?.length) return null
    return h("details", {class: "hn-more"},
      h("summary", {}, t(`查看 ${files.length} 条证据记录`, `View ${files.length} evidence record(s)`)),
      h("ul", {class: "hn-readonly-evidence"}, files.map(file => h("li", {},
        file.path ? h("code", {class: "hn-path"}, file.path) : h("span", {class: "muted"}, t("私有或不安全路径，名称未公开", "Private or unsafe path; name not disclosed")),
        h("span", {class: "hn-meta"}, `${roleLabel(file.role)} · ${evidenceLabel(file.status)}${file.locator ? " · " + file.locator : ""}`)))))
  }

  function buildImportedClaims(preview) {
    return h("div", {class: "hn-grip"},
      h("h4", {}, t("只读结论", "Read-only claims")),
      h("div", {class: "hn-readonly-claims"}, (preview.claims || []).map(claim => h("article", {class: "hn-readonly-claim"},
        h("div", {class: "hn-readonly-head"},
          h("strong", {}, `${t("修订", "Revision")} ${claim.revision}`),
          h("span", {class: "badge " + (claim.authorChecked ? "ok" : "")}, claim.authorChecked ? t("作者已自检", "Author checked") : t("作者未自检", "Not author-checked"))),
        h("p", {class: "hn-claim-text"}, claim.claim),
        (claim.method || claim.limitations) ? h("dl", {class: "hn-defs"},
          claim.method ? [h("dt", {}, t("方法", "Method")), h("dd", {}, claim.method)] : null,
          claim.limitations ? [h("dt", {}, t("限制", "Limitations")), h("dd", {}, claim.limitations)] : null) : null,
        readOnlyEvidenceList(claim.files)))))
  }

  function buildImportedSections(preview) {
    const blocks = []
    if (preview.brief) {
      blocks.push(h("details", {class: "hn-fold"},
        h("summary", {}, t("随包项目简报", "Included project brief")),
        h("dl", {class: "hn-defs"},
          preview.brief.goal ? [h("dt", {}, t("目标", "Goal")), h("dd", {}, preview.brief.goal)] : null,
          preview.brief.environment ? [h("dt", {}, t("环境", "Environment")), h("dd", {}, preview.brief.environment)] : null,
          preview.brief.next ? [h("dt", {}, t("下一步", "Next step")), h("dd", {}, preview.brief.next)] : null)))
    }
    if (preview.memories?.length) {
      blocks.push(h("details", {class: "hn-fold"},
        h("summary", {}, t(`随包活动记忆（${preview.memories.length}）`, `Included active memory (${preview.memories.length})`)),
        h("ul", {class: "hn-bullets"}, preview.memories.map(memory => h("li", {}, memory.text)))))
    }
    return blocks.length ? h("div", {class: "hn-grip"}, blocks) : null
  }

  function buildImportedMaterials(preview) {
    if (!preview.materials?.length) return h("p", {class: "hn-hint"}, t("此交接包没有随包资料文件。", "This package contains no material files."))
    return h("div", {class: "hn-grip"},
      h("h4", {}, t("资料与只读摘录", "Materials and read-only excerpts")),
      h("ul", {class: "hn-imported-materials"}, preview.materials.map(item => {
        const verified = item.status === "verified"
        const missing = item.status === "missing"
        return h("li", {class: "hn-imported-material"},
          h("div", {class: "hn-imported-material-head"},
            h("code", {class: "hn-path"}, item.path),
            h("span", {class: "hn-badges"},
              h("span", {class: "badge " + (verified ? "ok" : missing ? "warn" : "bad")}, verified ? t("与包内清单一致", "Matches package manifest") : missing ? t("缺件", "Missing") : t("内容与清单不符", "Digest mismatch")),
              baselineBadge(item.baseline))),
          h("span", {class: "hn-meta"}, `${formatBytes(item.size)} · ${(item.roles || []).map(roleLabel).join(zh ? "、" : ", ")} · SHA-256 ${shortHash(item.sha256)}`),
          item.baseline !== "match" ? h("p", {class: "hn-basis-note" + (item.baseline === "mismatch" ? " is-mismatch" : "")}, baselineDetail(item.path, item.baseline, "import")) : null,
          (item.roles || []).includes("script") ? h("p", {class: "hn-script-note"}, t("脚本仅作为静态文本预览，导入器不会执行它。", "This script is shown only as inert text and is never executed by the importer.")) : null,
          item.excerpt ? h("details", {class: "hn-more"},
            h("summary", {}, t("查看只读文本摘录（前 2000 字符）", "View read-only text excerpt (first 2,000 characters)")),
            h("pre", {class: "hn-excerpt"}, item.excerpt)) : verified ? h("span", {class: "hn-meta"}, t("非文本或过大资料不显示摘录。", "No inline excerpt for binary or larger text files.")) :
            h("p", {class: "hn-script-note"}, missing ? t("清单声明了此文件，但文件夹内找不到；不会从其他位置补读。", "Declared in the manifest but absent from this folder; nothing is read from elsewhere.") : t("文件字节与声明摘要不一致，已停止显示其内容。", "File bytes do not match the declared digest, so its content is not shown.")))
      })))
  }

  function buildImportedFlows(preview) {
    const flows = preview.workflows || {captured: false, runs: []}
    if (!flows.captured) {
      return h("div", {class: "notice warn"}, t(`流程运行未捕获：${flowReason(flows.reason)}。交接包仍可只读查看，但没有重放信息。`, `Workflow runs were not captured: ${flowReason(flows.reason)}. The handoff is still readable, but carries no replay information.`))
    }
    if (!flows.runs?.length) return h("p", {class: "hn-hint"}, t("交接方捕获了流程接口，但未选择携带任何运行记录；包内已注明这一缺口。", "The sender captured the workflow interface but chose no runs; this gap is recorded."))
    return h("ul", {class: "hn-imported-runs"}, flows.runs.map(run => h("li", {},
      h("div", {class: "hn-run-title"}, h("strong", {}, run.title || run.id), h("span", {class: "badge"}, run.status || "—")),
      h("span", {class: "hn-meta"}, run.id),
      (run.inputs.length || run.outputs.length) ? h("details", {class: "hn-more"},
        h("summary", {}, t("查看随包相对路径", "View included relative paths")),
        h("div", {class: "hn-run-paths"},
          run.inputs.map(value => h("code", {class: "hn-path"}, t("输入 ", "in ") + value)),
          run.outputs.map(value => h("code", {class: "hn-path"}, t("输出 ", "out ") + value)))) : null)))
  }

  function buildImportPreview() {
    const preview = importPreview
    if (!preview) {
      return h("div", {class: "hn-import-empty"},
        h("h4", {}, t("只读检查会区分以下内容", "The read-only check separates these facts")),
        h("ul", {class: "hn-checks"},
          h("li", {}, h("strong", {}, t("格式与完整性", "Format and integrity")), t("：核对 RO-Crate 1.2 外层、清单版本、逐文件 SHA-256 与缺件。", ": checks the RO-Crate 1.2 envelope, manifest version, per-file SHA-256, and missing files.")),
          h("li", {}, h("strong", {}, t("明确的缺口", "Explicit gaps")), t("：全文、大文件、缺失资料和未选项目不会伪装成已随包。", ": full text, large files, missing items, and unselected materials are never presented as included.")),
          h("li", {}, h("strong", {}, t("静态安全拦截", "Static safety refusal")), t("：绝对路径、目录穿越、链接、凭据、可执行载荷及权限字段会阻止导入。扫描不能承诺找出所有私密内容。", ": absolute paths, traversal, links, credentials, executable payloads, and authorization fields block import. Scanning cannot promise to find every private detail.")),
          h("li", {}, h("strong", {}, t("只读边界", "Read-only boundary")), t("：不写入项目、不执行脚本或工作流、不激活记忆、不启用独立审查。", ": nothing is written to the project, no script or workflow runs, memory stays inactive, and independent review stays off."))))
    }
    const counts = preview.counts || {}
    const missingItems = preview.missing || []
    return h("section", {class: "hn-preview hn-imported", "aria-label": t("导入只读预览", "Read-only import preview"), "aria-live": "polite"},
      h("div", {class: "hn-import-title"},
        h("div", {},
          h("h4", {}, preview.package?.title || t("未命名交接包", "Untitled handoff")),
          h("p", {class: "hn-meta"}, `${preview.package?.format || "RO-Crate"} · ${preview.package?.schema || ""} · ${formatTime(preview.package?.createdAt)}`)),
        h("div", {class: "hn-badges"}, h("span", {class: "badge ok"}, t("只读预览", "Read-only")), h("span", {class: "badge"}, preview.package?.format || "RO-Crate"))),
      h("div", {class: "hn-readonly-note", role: "note"},
        h("strong", {}, t("没有写入当前项目", "Nothing was written to this project")),
        h("span", {}, t("这次检查没有执行包内脚本、没有运行工作流、没有激活记忆，也没有签发模型、工具、定时任务或独立审查权限。", "This check ran no packaged script or workflow, activated no memory, and granted no model, tool, schedule, or independent-review permission."))),
      h("dl", {class: "hn-summary"},
        h("div", {}, h("dt", {}, t("结论", "Claims")), h("dd", {}, number.format(counts.claims || 0))),
        h("div", {}, h("dt", {}, t("资料", "Materials")), h("dd", {}, number.format(counts.materials || 0))),
        h("div", {}, h("dt", {}, t("校验一致", "Verified")), h("dd", {}, number.format(counts.verified || 0))),
        h("div", {}, h("dt", {}, t("缺件 / 失配", "Missing / mismatch")), h("dd", {}, `${number.format(counts.missing || 0)} / ${number.format(counts.mismatch || 0)}`))),
      (missingItems.length > 0) ? h("div", {class: "notice bad"}, t(`包内资料未通过完整性检查：${missingItems.map(item => `${item.path}（${item.status === "missing" ? "缺失" : "摘要不符"}）`).join("；")}。没有用当前项目或其他目录的文件替代。`, `Packaged material(s) failed integrity checks: ${missingItems.map(item => `${item.path} (${item.status})`).join("; ")}. Nothing from this project or elsewhere was substituted.`)) : null,
      baselineGapsNotice(preview.baselineGaps || [], "import"),
      omissionsList(preview.omissions),
      buildImportedClaims(preview),
      buildImportedSections(preview),
      buildImportedMaterials(preview),
      h("div", {class: "hn-grip"},
        h("h4", {}, t("流程运行与重放信息", "Workflow runs and replay information")),
        buildImportedFlows(preview),
        Number(preview.workflows?.hiddenRuns) > 0 ? h("p", {class: "hn-hint hn-hidden"}, t(`交接方还有 ${number.format(preview.workflows.hiddenRuns)} 条运行记录因含不可导出字段，未随包携带。`, `The sender hid ${number.format(preview.workflows.hiddenRuns)} run record(s) containing non-exportable fields.`)) : null),
      h("p", {class: "hn-boundary-small"}, t("校验一致的只是包内字节与清单。此页不构成独立科研复核，也不会把外来文字变成指令、命令或授权。", "Only packaged bytes and the manifest were compared. This page is not an independent scientific review, and imported text never becomes a command or authorization.")))
  }

  function buildImportPane() {
    return h("section", {class: "hn-pane hn-import", "aria-label": t("只读导入", "Read-only import")},
      h("header", {class: "hn-pane-head"},
        h("h3", {}, t("只读查看别人的交接包", "Inspect someone else’s handoff")),
        h("p", {}, t("用原生目录选择器挑一个文件夹。先只读检查 RO-Crate 1.2 元数据、资料摘要和缺口，再决定是否要在别处另存。这里没有“运行”或“接管项目”按钮。", "Pick a folder with the native directory chooser. Inspect RO-Crate 1.2 metadata, digests, and gaps first. There is no run or take-over button here."))),
      h("div", {class: "hn-actions"},
        h("button", {type: "button", class: "primary", disabled: Boolean(busy), dataset: {focus: "import-choose"}, onclick: chooseImport},
          busy === "import" ? t("正在打开并只读检查…", "Opening and checking read-only…") : importPreview ? t("选择另一个交接目录…", "Choose another handoff folder…") : t("选择交接目录并只读预览…", "Choose a folder for read-only preview…")),
        h("span", {class: "hn-meta"}, t("只读读取，不修改所选文件夹。", "Read-only; the selected folder is not modified."))),
      importMessageView(),
      buildImportPreview())
  }

  function buildPage() {
    return h("div", {class: "hn-page"},
      buildBoundary(),
      h("div", {class: "hn-layout"}, buildExportPane(), buildImportPane()),
      h("footer", {class: "hn-footnote"}, t("边界说明：静态扫描和哈希只能降低风险，不能证明内容没有隐私、科学结论正确或已经复现。导出前请人工检查所选正文与资料；接收方只读预览不会执行任何包内内容，也不能替你开启独立审查。", "Boundary: static scanning and hashes reduce risk; they do not prove privacy, scientific correctness, or reproducibility. Review the selected text and materials before export. Read-only import executes nothing and cannot enable independent review for you.")))
  }

  container.replaceChildren(buildPage())
  void loadOverview()
  return () => {
    cleanup()
    api.signal?.removeEventListener("abort", cleanup)
  }
}
