export async function render(container, api) {
  const zh = Boolean(api?.zh)
  const signal = api?.signal
  const t = (zhText, enText) => (zh ? zhText : enText)
  let disposed = Boolean(signal?.aborted)
  const alive = () => !disposed && !signal?.aborted

  const page = document.createElement("section")
  page.className = "reports-page"
  page.setAttribute("aria-label", t("科研表达", "Research expression"))
  container.replaceChildren(page)

  let data = null
  let loading = true
  let loadError = ""
  let busy = null
  let kind = "weekly"
  let title = ""
  let drafts = {}
  let selectedClaims = new Set()
  let selectedSync = new Set()
  let openFieldPanels = new Set()
  let status = null
  let refs = {}

  const el = (tag, className = "") => {
    const node = document.createElement(tag)
    if (className) node.className = className
    return node
  }
  const textEl = (tag, className, value) => {
    const node = el(tag, className)
    node.textContent = value == null ? "" : String(value)
    return node
  }
  const errorMessage = (error) => {
    const value = error instanceof Error ? error.message : String(error ?? "")
    return value.trim() || t("操作未完成，请重试。", "The action did not complete. Try again.")
  }
  const toast = (message) => {
    if (alive() && typeof api.toast === "function") api.toast(message)
  }
  const buttonEl = (label, className, onClick, focusKey) => {
    const node = textEl("button", className, label)
    node.type = "button"
    if (focusKey) node.setAttribute("data-focus", focusKey)
    node.addEventListener("click", onClick)
    return node
  }
  const badge = (label, tone = "") => textEl("span", `badge ${tone}`.trim(), label)

  const normalizeData = (raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw) ||
        !Array.isArray(raw.records) || !Array.isArray(raw.domains) || !Array.isArray(raw.kinds)) {
      throw new Error(t("科研表达返回了无法识别的数据。", "Research expression returned unrecognized data."))
    }
    return {
      activeDomain: typeof raw.activeDomain === "string" ? raw.activeDomain : null,
      domains: raw.domains.filter(item => item && typeof item.id === "string" && Array.isArray(item.fields)),
      kinds: raw.kinds.filter(item => item && typeof item.id === "string"),
      fields: raw.fields && typeof raw.fields === "object" && !Array.isArray(raw.fields) ? raw.fields : {},
      records: raw.records.filter(item => item && typeof item.id === "string"),
      nextVersion: Number.isSafeInteger(raw.nextVersion) ? raw.nextVersion : 1,
    }
  }

  const availableClaims = () => {
    const claims = Array.isArray(api.state?.claims) ? api.state.claims : []
    return claims.filter(claim => claim && typeof claim.id === "string" && claim.id &&
      claim.withdrawn !== true && claim.active !== false)
  }

  const activeKind = () => data?.kinds.find(item => item.id === kind) || data?.kinds[0] || null
  const activePack = () => data?.domains.find(item => item.id === data.activeDomain) || null
  const findPack = (domain) => data?.domains.find(item => item.id === domain) || null
  const findKind = (id) => data?.kinds.find(item => item.id === id) || null

  const initializeDrafts = (fields) => {
    const next = {}
    for (const [claimId, byDomain] of Object.entries(fields || {})) {
      if (!byDomain || typeof byDomain !== "object" || Array.isArray(byDomain)) continue
      next[claimId] = {}
      for (const [domain, values] of Object.entries(byDomain)) {
        if (values && typeof values === "object" && !Array.isArray(values)) next[claimId][domain] = {...values}
      }
    }
    drafts = next
  }

  const draftValue = (domain, claimId, fieldId) => {
    const value = drafts?.[claimId]?.[domain]?.[fieldId]
    return typeof value === "string" ? value : ""
  }

  const packFieldsFor = (domain, claimId) => {
    const pack = findPack(domain)
    if (!pack) return {}
    const values = {}
    for (const field of pack.fields) values[field.id] = draftValue(domain, claimId, field.id)
    return values
  }

  const fieldsByClaim = (domain) => {
    if (!domain || !findPack(domain)) return null
    const result = {}
    for (const claimId of selectedClaims) result[claimId] = packFieldsFor(domain, claimId)
    return result
  }

  const addRecord = (record) => {
    if (!record || typeof record.id !== "string") return
    data.records = [record, ...data.records.filter(item => item.id !== record.id)]
      .sort((left, right) => (right.version || 0) - (left.version || 0) || (right.createdAt || 0) - (left.createdAt || 0))
    if (Number.isSafeInteger(record.version)) {
      data.nextVersion = Math.max(data.nextVersion || 1, record.version + 1)
    }
  }

  const setStatus = (tone, message, extra = {}) => {
    status = {tone, message, ...extra}
  }

  const formatDate = (milliseconds) => {
    if (!Number.isFinite(milliseconds)) return t("时间未记录", "time not recorded")
    try {
      return new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {dateStyle: "medium", timeStyle: "short"}).format(milliseconds)
    } catch {
      return new Date(milliseconds).toISOString()
    }
  }

  const domainName = (id) => findPack(id)?.name || t("未记录领域", "domain not recorded")
  const kindName = (id) => findKind(id)?.label || id
  const recordFreshness = (record) => record.freshness && typeof record.freshness === "object"
    ? record.freshness
    : {stale: false, unavailable: false, outdated: false, changes: []}

  const payloadFor = (targetKind) => {
    const payload = {
      kind: targetKind,
      title: title.trim(),
      claimIds: [...selectedClaims],
    }
    const fields = fieldsByClaim(data.activeDomain)
    if (fields) payload.fieldsByClaim = fields
    return payload
  }

  const updateSelectionControls = () => {
    const count = selectedClaims.size
    if (refs.selectedSummary) {
      refs.selectedSummary.textContent = count
        ? t(`已选 ${count} 条`, `${count} selected`)
        : t("尚未选择", "None selected")
      refs.selectedSummary.dataset.on = String(count > 0)
    }
    if (refs.exportBtn) refs.exportBtn.disabled = Boolean(busy) || count === 0
    if (refs.previewBtn) refs.previewBtn.disabled = Boolean(busy) || count === 0
    if (refs.syncBtn) refs.syncBtn.disabled = Boolean(busy) || selectedSync.size === 0
    if (refs.syncCount) refs.syncCount.textContent = selectedSync.size ? String(selectedSync.size) : ""
  }

  const renderLead = () => {
    const lead = el("p", "reports-lead")
    lead.textContent = t(
      "把同一版结论、来源与限定用于周报、组会、海报、答辩和分镜。导出由你主动发起并另存为本机文件，默认不上传、不调用模型、不触发独立审查。",
      "Use one recorded version of statements, sources, and limitations across weekly reports, meetings, posters, defenses, and storyboards. You start each export and choose a local file; nothing is uploaded, no model is called, and no independent review is triggered.",
    )
    return lead
  }

  const renderDomainSection = () => {
    const pack = activePack()
    const section = el("section", "reports-domain")
    const row = el("div", "reports-domain-bar")
    const label = textEl("label", "reports-field-label", t("领域字段包", "Domain field pack"))
    const select = el("select", "reports-domain-select")
    select.id = "reports-domain-select"
    select.setAttribute("data-focus", "domain")
    select.disabled = Boolean(busy)
    label.htmlFor = select.id
    const off = document.createElement("option")
    off.value = ""
    off.textContent = t("关闭（使用通用模板）", "Off (use general template)")
    select.append(off)
    for (const item of data.domains) {
      const option = document.createElement("option")
      option.value = item.id
      option.textContent = item.name
      select.append(option)
    }
    select.value = pack?.id || ""
    select.addEventListener("change", () => {
      if (busy) return
      void changeDomain(select.value || null)
    })
    row.append(label, select)
    const note = textEl("p", "reports-domain-note", pack
      ? `${pack.description} ${t("只改变表单、填写提示、模板分区与导出标签；不改写已有结论、证据或历史报告。", "Changes only the form, hints, template sections, and export labels; it does not rewrite existing conclusions, evidence, or report history.")}`
      : t("已关闭领域字段包，使用通用模板。三个领域包可随时重新选择；此前填写的字段仍保留，不会改动历史数据。", "Domain packs are off and the general template is in use. You can re-enable any pack at any time; previously entered fields are kept and historical data is not changed."))
    section.append(row, note)
    refs.domainSelect = select
    return section
  }

  const renderFields = (claim, claimIndex) => {
    const pack = activePack()
    if (!pack) return null
    const prefix = `${pack.id}:${claim.id}`
    const filled = pack.fields.filter(field => draftValue(pack.id, claim.id, field.id).trim()).length
    const details = document.createElement("details")
    details.className = "reports-domain-fields"
    details.open = openFieldPanels.has(prefix)
    details.addEventListener("toggle", () => {
      if (details.open) openFieldPanels.add(prefix)
      else openFieldPanels.delete(prefix)
    })
    const summary = document.createElement("summary")
    summary.textContent = filled
      ? t(`${pack.name}字段 · 已填 ${filled}/${pack.fields.length}`, `${pack.name} fields · ${filled}/${pack.fields.length} filled`)
      : t(`填写${pack.name}字段（可选）`, `Add ${pack.name} fields (optional)`)
    details.append(summary)
    const form = el("div", "reports-domain-form")
    for (const field of pack.fields) {
      const id = `reports-field-${claimIndex}-${pack.id}-${field.id}`
      const fieldBox = el("div", "reports-field-box")
      const label = document.createElement("label")
      label.className = "reports-field"
      label.htmlFor = id
      label.append(textEl("span", "reports-field-name", field.label), textEl("small", "reports-field-hint", field.hint))
      const input = document.createElement("textarea")
      input.id = id
      input.rows = 2
      input.placeholder = field.placeholder || ""
      input.value = draftValue(pack.id, claim.id, field.id)
      input.disabled = Boolean(busy)
      input.addEventListener("input", () => {
        if (!drafts[claim.id]) drafts[claim.id] = {}
        if (!drafts[claim.id][pack.id]) drafts[claim.id][pack.id] = {}
        drafts[claim.id][pack.id][field.id] = input.value
      })
      fieldBox.append(label, input)
      form.append(fieldBox)
    }
    const footer = el("div", "reports-domain-form-foot")
    const saveBtn = buttonEl(
      busy === `save:${claim.id}` ? t("正在保存…", "Saving…") : t("保存字段", "Save fields"),
      "reports-save-fields",
      () => { void saveClaimFields(claim.id) },
      `save:${claim.id}`,
    )
    saveBtn.disabled = Boolean(busy)
    footer.append(saveBtn, textEl("small", "muted", t("只保存这些领域字段；不修改结论修订或历史报告。", "Saves these domain fields only; claim revisions and report history are unchanged.")))
    form.append(footer)
    details.append(form)
    return details
  }

  const renderClaimRow = (claim, index) => {
    const row = el("article", "reports-claim-row")
    row.dataset.selected = String(selectedClaims.has(claim.id))
    const checkLabel = el("label", "reports-claim-check")
    const checkbox = document.createElement("input")
    checkbox.type = "checkbox"
    checkbox.id = `reports-claim-${index}`
    checkbox.checked = selectedClaims.has(claim.id)
    checkbox.disabled = Boolean(busy)
    checkbox.setAttribute("data-focus", `claim:${claim.id}`)
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selectedClaims.add(claim.id)
      else selectedClaims.delete(claim.id)
      row.dataset.selected = String(checkbox.checked)
      updateSelectionControls()
    })
    const copy = el("span", "reports-claim-copy")
    const statement = String(claim.claim || "").trim() || t("记录中未填写结论正文。", "No statement text was recorded.")
    const thumb = textEl("span", "reports-claim-text", statement)
    const meta = el("span", "reports-claim-meta")
    const revision = Number.isSafeInteger(claim.revision) ? claim.revision : 0
    meta.append(
      badge(t(`修订 ${revision}`, `revision ${revision}`)),
      badge(claim.authorChecked === true ? t("作者自述已检查", "Author checked (self-reported)") : t("未标注作者检查", "Author check not recorded")),
      badge(t(`依据 ${Array.isArray(claim.files) ? claim.files.length : 0}`, `evidence ${Array.isArray(claim.files) ? claim.files.length : 0}`)),
    )
    const limitations = String(claim.limitations || "").trim()
    const limitLine = textEl("small", "reports-claim-limit", limitations
      ? `${t("局限", "Limits")}：${limitations.replace(/\s+/g, " ")}`
      : t("记录中未填写明确局限；这不代表没有局限。", "No explicit limitation was recorded; this does not mean there are none."))
    limitLine.title = limitations || limitLine.textContent
    copy.append(thumb, meta, limitLine)
    checkLabel.append(checkbox, copy)
    row.append(checkLabel)
    const fields = renderFields(claim, index)
    if (fields) row.append(fields)
    return row
  }

  const renderStatus = () => {
    if (!status) {
      const quiet = el("div", "reports-status-host")
      return quiet
    }
    const box = el("div", `reports-status notice ${status.tone || "info"}`)
    box.setAttribute("role", status.tone === "bad" ? "alert" : "status")
    box.setAttribute("aria-live", status.tone === "bad" ? "assertive" : "polite")
    box.append(textEl("p", "reports-status-message", status.message))
    if (status.path) box.append(textEl("code", "reports-path", status.path))
    if (Array.isArray(status.details) && status.details.length) {
      const list = el("ul", "reports-status-details")
      for (const detail of status.details) list.append(textEl("li", "", detail))
      box.append(list)
    }
    if (status.outlineFallback) {
      box.append(buttonEl(t("改用组会提纲（Markdown）", "Use the meeting outline (Markdown)"), "reports-fallback", () => {
        if (busy) return
        kind = "meeting-outline"
        void exportWithKind(kind)
      }, "outline-fallback"))
    }
    return box
  }

  const renderComposer = () => {
    const claims = availableClaims()
    const pack = activePack()
    const panel = el("section", "panel reports-composer")
    const headingRow = el("div", "reports-section-heading")
    headingRow.append(
      textEl("h2", "", t("选择依据并导出", "Choose the basis and export")),
      textEl("span", "reports-selection-count", ""),
    )
    refs.selectedSummary = headingRow.querySelector(".reports-selection-count")
    const intro = textEl("p", "reports-help", t(
      "勾选要带入这份材料的结论。方法、限定、来源和领域字段会按所选修订一起导出；未选中的结论不会出现。",
      "Select the conclusions for this output. Methods, limitations, evidence, and domain fields are exported at the selected revisions; unselected conclusions are omitted.",
    ))
    panel.append(headingRow, intro)
    const fieldset = document.createElement("fieldset")
    fieldset.className = "reports-claims"
    fieldset.append(textEl("legend", "reports-claims-legend", t("结论", "Conclusions")))
    if (!claims.length) {
      const empty = el("div", "empty reports-empty")
      empty.append(
        textEl("p", "", t("还没有可用结论。先到「结论与证据」由作者登记，再回来选择并导出。", "No available conclusions yet. Register them in Claims & evidence first, then return to choose and export.")),
        buttonEl(t("前往结论与证据", "Open Claims & evidence"), "", () => { void api.go("claims") }, "go-claims"),
      )
      fieldset.append(empty)
    } else {
      claims.forEach((claim, index) => fieldset.append(renderClaimRow(claim, index)))
    }
    panel.append(fieldset)
    if (pack) {
      panel.append(textEl("p", "reports-help reports-domain-reminder", t(
        `当前领域字段包：${pack.name}。展开每条结论下方的字段区填写；这些字段只影响表单、提示和导出模板，不会修改结论。`,
        `Active domain pack: ${pack.name}. Expand the fields under each conclusion; they affect only the form, hints, and export template, not the claim itself.`,
      )))
    }
    const divider = el("hr", "reports-divider")
    panel.append(divider)
    panel.append(textEl("h3", "", t("导出形式与标题", "Output format and title")))
    const settings = el("div", "reports-export-settings")
    const kindWrap = el("div", "reports-setting")
    const kindLabel = textEl("label", "reports-field-label", t("导出形式", "Output"))
    const kindSelect = el("select", "reports-kind-select")
    kindSelect.id = "reports-kind-select"
    kindSelect.setAttribute("data-focus", "kind")
    kindSelect.disabled = Boolean(busy)
    kindLabel.htmlFor = kindSelect.id
    for (const item of data.kinds) {
      const option = document.createElement("option")
      option.value = item.id
      option.textContent = item.label
      kindSelect.append(option)
    }
    kindSelect.value = activeKind()?.id || data.kinds[0]?.id || "weekly"
    kindSelect.addEventListener("change", () => {
      if (busy) return
      kind = kindSelect.value
      if (status?.outlineFallback) status = null
      paint({focusKey: `kind:${kind}`})
    })
    kindSelect.setAttribute("data-focus", `kind:${kindSelect.value}`)
    const kindDesc = textEl("p", "reports-kind-desc", activeKind()?.description || "")
    kindWrap.append(kindLabel, kindSelect, kindDesc)
    const titleWrap = el("div", "reports-setting")
    const titleLabel = textEl("label", "reports-field-label", t("标题（可选）", "Title (optional)"))
    const titleInput = document.createElement("input")
    titleInput.type = "text"
    titleInput.id = "reports-title"
    titleInput.maxLength = 120
    titleInput.value = title
    titleInput.placeholder = t("留空则使用项目名 + 导出类型", "Leave blank for project name + output type")
    titleInput.disabled = Boolean(busy)
    titleInput.setAttribute("data-focus", "title")
    titleLabel.htmlFor = titleInput.id
    titleInput.addEventListener("input", () => { title = titleInput.value })
    titleWrap.append(titleLabel, titleInput)
    settings.append(kindWrap, titleWrap)
    panel.append(settings)
    const actions = el("div", "reports-actions")
    const previewBtn = buttonEl(
      busy === "preview" ? t("正在生成预览…", "Preparing preview…") : t("预览内容", "Preview"),
      "reports-preview-btn",
      () => { void previewOutput() },
      "preview",
    )
    previewBtn.disabled = Boolean(busy) || selectedClaims.size === 0
    const exportBtn = buttonEl(
      busy === "export" ? t("正在准备并等待另存为…", "Preparing and waiting for Save As…") : (activeKind()?.actionLabel || ""),
      "primary reports-export-btn",
      () => { void exportWithKind(activeKind()?.id || kind) },
      "export",
    )
    exportBtn.disabled = Boolean(busy) || selectedClaims.size === 0
    refs.previewBtn = previewBtn
    refs.exportBtn = exportBtn
    actions.append(previewBtn, exportBtn)
    panel.append(actions)
    panel.append(textEl("p", "reports-safety-note", t(
      "另存为新文件，不覆盖原件。PPTX 需要 python-pptx，Word 需要 Pandoc；没有这些工具时可用 Markdown 或离线 HTML。",
      "Save a new file without overwriting originals. PPTX requires python-pptx; Word requires Pandoc. Markdown and offline HTML need neither.",
    )))
    panel.append(renderStatus())
    refs.kindSelect = kindSelect
    refs.titleInput = titleInput
    refs.fieldSaveButtons = [...panel.querySelectorAll(".reports-save-fields")]
    return panel
  }

  const renderHistoryRecord = (record, index) => {
    const fresh = recordFreshness(record)
    const item = el("li", "reports-version")
    item.dataset.stale = String(Boolean(fresh.stale))
    item.dataset.version = String(record.version)
    const top = el("div", "reports-version-top")
    top.append(badge(`v${record.version}`, "reports-version-badge"), badge(kindName(record.kind)))
    if (record.domain) top.append(badge(domainName(record.domain)))
    if (!fresh.stale) top.append(badge(t("引用当前版本", "Current revisions"), "ok"))
    if (fresh.outdated) top.append(badge(t("依据已更新", "Evidence revised"), "warn"))
    if (fresh.unavailable) top.append(badge(t("含不可用依赖", "Includes unavailable dependency"), "bad"))
    const body = el("div", "reports-version-body")
    const titleRow = el("div", "reports-version-title-row")
    const titleNode = textEl("h3", "reports-version-title", record.title || t("未命名报告", "Untitled report"))
    const date = textEl("span", "reports-version-date muted", formatDate(record.createdAt))
    titleRow.append(titleNode, date)
    body.append(titleRow)
    const deps = el("ul", "reports-deps")
    deps.setAttribute("aria-label", t("依赖的结论修订", "Referenced conclusion revisions"))
    const changes = new Map((fresh.changes || []).map(change => [change.id, change]))
    for (const dep of Array.isArray(record.dependencies) ? record.dependencies : []) {
      const change = changes.get(dep.id)
      const line = el("li", "")
      line.append(textEl("code", "", dep.id))
      let explanation
      if (change?.kind === "unavailable") explanation = ` · ${t("已撤回或不可用", "withdrawn or unavailable")}`
      else if (change?.kind === "revision") explanation = ` · ${t("记录修订", "recorded revision")} ${change.from} → ${change.to} ${t("（已更新）", "(updated)")}`
      else if (change?.kind === "content") explanation = ` · ${t("修订", "revision")} ${change.from} ${t("的正文或依据状态已变化", "has changed content or evidence status")}`
      else explanation = ` · ${t("修订", "revision")} ${dep.revision}`
      line.append(textEl("span", "", explanation))
      deps.append(line)
    }
    body.append(deps)
    if (fresh.stale) {
      const note = el("p", `reports-staleness ${fresh.unavailable ? "bad" : "warn"}`)
      if (fresh.unavailable) {
        note.textContent = t(
          "依赖结论已撤回或不可用。原版本仍可按原样重导，但不会获得新依据背书；请重新选择可用结论导出新版本。",
          "A referenced conclusion was withdrawn or is unavailable. The original can still be reprinted as-is, but it is not endorsed by newer evidence; choose available conclusions for a new version.",
        )
      } else {
        note.textContent = t(
          "依赖版本已经变化。旧版不会被悄悄改写；你可以重导原件，或选择“按当前依据更新”另存新版本。若同时更新周报与组会，请用下方“同步所选报告”。",
          "Referenced versions changed. Old files are never silently rewritten: re-export the original, or choose Update to current basis to save a new version. Use Sync selected reports below to update a weekly report and meeting together.",
        )
      }
      body.append(note)
    }
    const controls = el("div", "reports-version-actions")
    if (fresh.stale && !fresh.unavailable) {
      const syncLabel = el("label", "reports-sync-pick")
      const syncBox = document.createElement("input")
      syncBox.type = "checkbox"
      syncBox.checked = selectedSync.has(record.id)
      syncBox.disabled = Boolean(busy)
      syncBox.setAttribute("aria-label", t(`选择同步 v${record.version}`, `Select version v${record.version} for sync`))
      syncBox.addEventListener("change", () => {
        if (syncBox.checked) selectedSync.add(record.id)
        else selectedSync.delete(record.id)
        updateSelectionControls()
      })
      syncLabel.append(syncBox, textEl("span", "", t("加入同步", "Select for sync")))
      controls.append(syncLabel)
    }
    const reprintBtn = buttonEl(
      busy === `reprint:${record.id}` ? t("正在重导…", "Re-exporting…") : t("重导原件", "Re-export version"),
      "reports-reprint-btn",
      () => { void reprintRecord(record) },
      `reprint:${record.id}`,
    )
    reprintBtn.disabled = Boolean(busy)
    reprintBtn.title = t("将这份历史快照原样另存为新文件；不改写历史记录或旧文件。", "Save this exact historical snapshot as a new file; the history record and old files are unchanged.")
    controls.append(reprintBtn)
    if (fresh.stale && !fresh.unavailable) {
      const updateBtn = buttonEl(
        busy === `regenerate:${record.id}` ? t("正在更新…", "Updating…") : t("按当前依据更新", "Update to current basis"),
        "reports-regenerate-btn",
        () => { void regenerateRecord(record) },
        `regenerate:${record.id}`,
      )
      updateBtn.disabled = Boolean(busy)
      updateBtn.title = t("保留旧版本，按所引用的相同结论读取当前修订并另存新版本。", "Keep the old version and save a new version using the current revisions of the same referenced conclusions.")
      controls.append(updateBtn)
    }
    body.append(controls)
    item.append(top, body)
    return item
  }

  const renderHistory = () => {
    const side = el("aside", "reports-side")
    side.setAttribute("aria-label", t("导出历史", "Export history"))
    const head = el("div", "reports-history-head")
    head.append(textEl("h2", "", t("导出历史", "Export history")))
    const records = data.records
    head.append(textEl("span", "reports-history-count", t(`${records.length} 个版本`, `${records.length} ${records.length === 1 ? "version" : "versions"}`)))
    side.append(head)
    side.append(textEl("p", "reports-help", t(
      "每次导出都留下不可变的历史快照。旧报告若引用的结论或依据状态变化，会在此标为过期；它的原文件和内容都不会被替换。",
      "Every export leaves an immutable historical snapshot. If a referenced conclusion or evidence status changes, the old report is marked stale here; its original file and content are not replaced.",
    )))
    const regeneratable = records.filter(record => {
      const fresh = recordFreshness(record)
      return fresh.stale && !fresh.unavailable
    })
    if (regeneratable.length) {
      for (const id of [...selectedSync]) {
        if (!regeneratable.some(record => record.id === id)) selectedSync.delete(id)
      }
      const toolbar = el("div", "reports-sync-bar")
      const copy = el("div", "reports-sync-copy")
      const line = el("div", "reports-sync-title")
      line.append(textEl("strong", "", t("同步过期报告", "Sync stale reports")), textEl("span", "reports-sync-count", ""))
      refs.syncCount = line.querySelector(".reports-sync-count")
      copy.append(line, textEl("p", "reports-help", t(
        "勾选一份或多份可更新的过期报告，一起按当前依据另存新版本。旧版本仍保留；不勾选时不会自动同步。",
        "Select one or more updatable stale reports to save new versions from the current basis together. Old versions remain; nothing syncs automatically.",
      )))
      const syncBtn = buttonEl(
        busy === "sync" ? t("正在同步…", "Syncing…") : t("同步所选报告", "Sync selected reports"),
        "reports-sync-btn",
        () => { void syncSelectedRecords() },
        "sync",
      )
      syncBtn.disabled = Boolean(busy) || selectedSync.size === 0
      refs.syncBtn = syncBtn
      toolbar.append(copy, syncBtn)
      side.append(toolbar)
    }
    if (!records.length) {
      const empty = el("div", "empty reports-empty reports-history-empty")
      empty.append(textEl("p", "", t("还没有导出记录。选好结论与形式后，第一份材料会在这里记为一个独立版本。", "No exports yet. After you choose conclusions and a format, the first file will appear here as its own version.")))
      side.append(empty)
    } else {
      const list = el("ol", "reports-history")
      records.forEach((record, index) => list.append(renderHistoryRecord(record, index)))
      side.append(list)
    }
    return side
  }

  const paint = ({focusKey = null} = {}) => {
    if (!alive()) return
    if (!data) {
      if (loading) {
        page.replaceChildren(textEl("p", "reports-loading muted", t("正在读取科研表达…", "Loading research expression…")))
      } else if (loadError) {
        const box = el("div", "empty reports-empty", )
        box.append(
          textEl("p", "", loadError),
          buttonEl(t("重试", "Try again"), "", () => { void loadData() }, "retry-load"),
        )
        page.replaceChildren(box)
      }
      return
    }
    refs = {}
    const layout = el("div", "reports-layout")
    const main = el("div", "reports-main")
    main.append(renderDomainSection(), renderComposer())
    layout.append(main, renderHistory())
    page.replaceChildren(renderLead(), layout)
    updateSelectionControls()
    if (focusKey) {
      const target = [...page.querySelectorAll("[data-focus]")].find(node => node.getAttribute("data-focus") === focusKey && !node.disabled)
      if (target) target.focus({preventScroll: true})
    }
  }

  const loadData = async () => {
    loading = true
    loadError = ""
    if (!data) paint()
    try {
      const next = normalizeData(await api.call("reports.list", {}))
      if (!alive()) return
      data = next
      initializeDrafts(data.fields)
      if (!findKind(kind)) kind = data.kinds[0]?.id || "weekly"
      loading = false
      paint()
    } catch (error) {
      if (!alive()) return
      loading = false
      loadError = errorMessage(error)
      paint()
    }
  }

  const changeDomain = async (domain) => {
    if (busy || !data) return
    busy = "domain"
    paint()
    try {
      const result = await api.call("reports.setDomain", {domain})
      if (!alive()) return
      data.activeDomain = result?.activeDomain ?? null
      setStatus("info", domain
        ? t(`已切换到“${domainName(domain)}”字段包。只改变表单、提示与导出模板，未改动历史报告和已填字段。`, `Switched to the ${domainName(domain)} pack. Only the form, hints, and export template changed; report history and entered fields are untouched.`)
        : t("已关闭领域字段包，使用通用模板。已填写的字段与历史报告保持不变。", "Domain packs are off; the general template is active. Entered fields and report history are unchanged."))
    } catch (error) {
      if (!alive()) return
      setStatus("bad", errorMessage(error))
    } finally {
      busy = null
      if (alive()) paint({focusKey: "domain"})
    }
  }

  const saveClaimFields = async (claimId) => {
    if (busy || !data) return
    const pack = activePack()
    if (!pack) return
    const values = packFieldsFor(pack.id, claimId)
    busy = `save:${claimId}`
    paint()
    try {
      const result = await api.call("reports.saveFields", {domain: pack.id, claimId, fields: values})
      if (!alive()) return
      if (!drafts[claimId]) drafts[claimId] = {}
      drafts[claimId][pack.id] = {...(result?.values || {})}
      if (data.fields[claimId]) data.fields[claimId][pack.id] = {...(result?.values || {})}
      setStatus("ok", t(
        `已保存这条结论的“${pack.name}”字段。结论修订、依据与历史报告均未改动；导出时只带入所选结论的字段。`,
        `Saved the ${pack.name} fields for this conclusion. Claim revisions, evidence, and report history are unchanged; only selected conclusions use these fields at export.`,
      ))
      toast(t("领域字段已保存", "Domain fields saved"))
    } catch (error) {
      if (!alive()) return
      setStatus("bad", errorMessage(error))
    } finally {
      busy = null
      if (alive()) paint({focusKey: `save:${claimId}`})
    }
  }

  const buildPreviewNode = (result) => {
    const root = el("div", "reports-preview")
    if (result.note) root.append(textEl("p", "notice reports-preview-note", result.note))
    if (result.format === "html") {
      root.append(textEl("p", "reports-help", t("此处预览正文。导出后用浏览器打开离线 HTML 查看打印版式。", "Text preview. Open the saved HTML in a browser to see the print layout.")))
    }
    if (result.slides && ["pptx", "html"].includes(result.format)) {
      if (result.format === "pptx") root.append(textEl("p", "reports-help", t(
        "以下是即将交给本机渲染器的幻灯片文本结构（不含封面自动排版）。确认后回到左侧点击导出，才会选择保存位置并生成 PPTX。",
        "This is the slide text structure that will be passed to the local renderer (cover layout is added by the renderer). Return to Export to choose a file and build the PPTX.",
      )))
      const list = el("ol", "reports-slide-preview")
      result.slides.forEach((slide) => {
        const li = el("li", "reports-slide-preview-item")
        li.append(textEl("h3", "", slide.title || ""))
        const lines = el("ul", "reports-slide-preview-lines")
        for (const line of Array.isArray(slide.lines) ? slide.lines : []) lines.append(textEl("li", "", line))
        if (lines.children.length) li.append(lines)
        li.append(textEl("p", "reports-slide-preview-source", `${t("来源", "Source")}：${slide.source || ""}`))
        list.append(li)
      })
      root.append(list)
    } else {
      const pre = textEl("pre", "reports-preview-markdown", result.markdown || "")
      pre.tabIndex = 0
      root.append(pre)
    }
    return root
  }

  const previewOutput = async () => {
    if (busy || !data || selectedClaims.size === 0) return
    const targetKind = activeKind()?.id || kind
    busy = "preview"
    paint()
    try {
      const result = await api.call("reports.preview", payloadFor(targetKind))
      if (!alive()) return
      if (typeof api.inspect === "function") {
        api.inspect(t("科研表达预览", "Research output preview"), buildPreviewNode(result))
      }
      setStatus("info", t("已生成只读预览并打开到右侧详情。预览不会写入历史或触发保存。", "A read-only preview is open in the details panel. It is not added to history or saved."))
    } catch (error) {
      if (!alive()) return
      setStatus("bad", errorMessage(error))
    } finally {
      busy = null
      if (alive()) paint({focusKey: "export"})
    }
  }

  const exportWithKind = async (targetKind) => {
    if (busy || !data || selectedClaims.size === 0) return
    if (!findKind(targetKind)) return
    kind = targetKind
    const actionLabel = findKind(targetKind)?.actionLabel || t("导出", "Export")
    busy = "export"
    status = {tone: "info", message: targetKind === "meeting"
      ? t("正在生成本机 PPTX 并等待你选择保存位置…", "Building the local PPTX and waiting for you to choose where to save it…")
      : t("正在准备文件并等待你选择保存位置…", "Preparing the file and waiting for you to choose where to save it…")}
    paint()
    try {
      const result = await api.call("reports.export", payloadFor(targetKind))
      if (!alive()) return
      if (!result?.saved) {
        setStatus("info", result?.cancelled
          ? t("已取消导出，没有生成新版本，也未改写任何旧文件。", "Export cancelled; no new version was created and no old file was changed.")
          : t("导出未保存，没有生成新版本。", "The export was not saved, so no new version was created."))
      } else {
        addRecord(result.record)
        const record = result.record
        setStatus("ok", t(
          `已导出“${record.title}” v${record.version}（${kindName(record.kind)}）到新的本机文件。历史已记录此版本，旧版本保持原样。`,
          `Exported “${record.title}” v${record.version} (${kindName(record.kind)}) to a new local file. History records this version and keeps old versions unchanged.`,
        ), {path: result.path})
        toast(t("已导出到本机", "Exported to a local file"))
      }
    } catch (error) {
      if (!alive()) return
      const message = errorMessage(error)
      setStatus("bad", targetKind === "meeting"
        ? t(`没有生成 PPTX：${message}`, `The PPTX was not generated: ${message}`)
        : t(`导出未完成：${message}`, `Export did not complete: ${message}`), {
        outlineFallback: targetKind === "meeting",
      })
    } finally {
      busy = null
      if (alive()) paint({focusKey: status?.outlineFallback ? "outline-fallback" : "export"})
    }
    return actionLabel
  }

  const reprintRecord = async (record) => {
    if (busy || !data) return
    const focusKey = `reprint:${record.id}`
    busy = `reprint:${record.id}`
    paint()
    try {
      const result = await api.call("reports.reprint", {id: record.id})
      if (!alive()) return
      if (!result?.saved) {
        setStatus("info", t("已取消重导；没有生成新文件，历史记录保持不变。", "Re-export cancelled; no new file was created and the history record is unchanged."))
      } else {
        setStatus(recordFreshness(record).stale ? "warn" : "ok", recordFreshness(record).stale
          ? t(`已按历史快照原样重导 v${record.version} 为新文件。内容仍对应旧修订，已标记过期；旧文件与记录未被改写。`, `Version v${record.version} was re-exported as-is to a new file. Its content still refers to the old revisions and remains marked stale; old files and the record were not rewritten.`)
          : t(`已将 v${record.version} 原样重导为新文件；历史记录与旧文件保持不变。`, `Version v${record.version} was re-exported unchanged to a new file; the history record and old files were not changed.`), {path: result.path})
        toast(t("已重导历史版本", "Historical version re-exported"))
      }
    } catch (error) {
      if (!alive()) return
      setStatus("bad", t(`重导未完成：${errorMessage(error)}`, `Re-export did not complete: ${errorMessage(error)}`))
    } finally {
      busy = null
      if (alive()) paint({focusKey})
    }
  }

  const regenerateRecord = async (record) => {
    if (busy || !data) return
    const focusKey = `regenerate:${record.id}`
    busy = `regenerate:${record.id}`
    status = {tone: "info", message: t(`正在按当前依据准备 v${record.version} 的新版本并等待另存为…`, `Preparing a new version from the current basis for v${record.version} and waiting for Save As…`)}
    paint()
    try {
      const result = await api.call("reports.regenerate", {id: record.id})
      if (!alive()) return
      if (result?.unchanged) {
        setStatus("info", result.reason || t("这份报告已引用当前版本，无需更新。", "This report already references the current versions."))
      } else if (!result?.saved) {
        setStatus("info", result?.reason || t("已取消更新；旧版本保持不变。", "Update cancelled; the old version is unchanged."))
      } else {
        addRecord(result.record)
        selectedSync.delete(record.id)
        setStatus("ok", t(
          `已按当前依据新建 v${result.record.version} 并另存为新文件。原 v${record.version} 仍保留在历史中，不会被替换；新版本未改写旧件。`,
          `Created v${result.record.version} from the current basis and saved it as a new file. Original v${record.version} stays in history and is not replaced; the old file is untouched.`,
        ), {path: result.path})
        toast(t("已生成更新版本，旧版保留", "Updated version saved; old version kept"))
      }
    } catch (error) {
      if (!alive()) return
      setStatus("bad", t(`未能生成新版本：${errorMessage(error)}`, `Could not create the new version: ${errorMessage(error)}`))
    } finally {
      busy = null
      if (alive()) paint({focusKey})
    }
  }

  const syncSelectedRecords = async () => {
    if (busy || !data || selectedSync.size === 0) return
    const ids = [...selectedSync]
    const before = new Map(data.records.map(record => [record.id, record]))
    busy = "sync"
    status = {tone: "info", message: t("正在逐一为所选过期报告生成新版本并等待另存为…", "Preparing new versions for the selected stale reports and waiting for each Save As…")}
    paint()
    try {
      const result = await api.call("reports.sync", {ids})
      if (!alive()) return
      const rows = Array.isArray(result?.results) ? result.results : []
      const details = []
      let saved = 0
      let cancelled = 0
      let skipped = 0
      let problems = 0
      for (const row of rows) {
        const old = before.get(row.id)
        const oldLabel = old ? `“${old.title}” v${old.version}` : row.id
        if (row.ok && row.record) {
          saved += 1
          addRecord(row.record)
          details.push(t(`${oldLabel} → 新 v${row.record.version}：${row.path}`, `${oldLabel} → new v${row.record.version}: ${row.path}`))
        } else if (row.cancelled || row.code === "cancelled") {
          cancelled += 1
          details.push(t(`${oldLabel}：已取消，未生成新版本。`, `${oldLabel}: cancelled; no new version created.`))
        } else if (row.code === "current") {
          skipped += 1
        } else {
          problems += 1
          details.push(t(`${oldLabel}：${row.reason || t("未更新", "not updated")}`, `${oldLabel}: ${row.reason || "not updated"}`))
        }
      }
      selectedSync.clear()
      const summary = saved
        ? t(`已新建 ${saved} 份版本并另存为；旧版本与旧文件均保留。${cancelled ? `另有 ${cancelled} 份取消。` : ""}${problems ? `有 ${problems} 份未更新。` : ""}`, `Created and saved ${saved} new version${saved === 1 ? "" : "s"}; old versions and files were kept.${cancelled ? ` ${cancelled} cancelled.` : ""}${problems ? ` ${problems} not updated.` : ""}`)
        : t(`没有生成新版本。${cancelled ? `${cancelled} 份取消。` : ""}${problems ? `${problems} 份未完成。` : ""}${skipped ? `${skipped} 份已是当前版本。` : ""}`, `No new versions were created.${cancelled ? ` ${cancelled} cancelled.` : ""}${problems ? ` ${problems} did not complete.` : ""}${skipped ? ` ${skipped} already current.` : ""}`)
      setStatus(problems || (saved === 0 && cancelled === 0) ? "bad" : (saved > 0 && !cancelled ? "ok" : "warn"), summary, {details})
      if (saved > 0) toast(t("同步完成，已保留旧版本", "Sync complete; old versions kept"))
    } catch (error) {
      if (!alive()) return
      setStatus("bad", t(`同步未完成：${errorMessage(error)}`, `Sync did not complete: ${errorMessage(error)}`))
    } finally {
      busy = null
      if (alive()) paint({focusKey: "sync"})
    }
  }

  await loadData()
  if (!alive()) return
  return () => {
    disposed = true
  }
}

export default render
