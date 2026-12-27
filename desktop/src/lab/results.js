export async function render(container, api) {
  const zh = Boolean(api?.zh)
  const t = (zhText, enText) => (zh ? zhText : enText)
  const signal = api?.signal
  let disposed = Boolean(signal?.aborted)
  let detailRequest = 0
  let groupBusy = false
  let instance = 0

  if (disposed) return () => {}
  const alive = () => !disposed && !signal?.aborted

  const element = (tag, className, text) => {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }

  const errorMessage = (error) => {
    const value = error instanceof Error ? error.message : String(error ?? "")
    return value.trim() || t("操作未完成，请重试。", "The action did not complete. Try again.")
  }

  const toastError = (error) => {
    if (alive() && typeof api.toast === "function") api.toast(errorMessage(error))
  }

  const ROLE = {
    output: ["输出", "Output"],
    script: ["脚本", "Script"],
    input: ["输入", "Input"],
    log: ["日志", "Log"],
    source: ["来源", "Source"],
    dataset: ["数据集", "Dataset"],
    figure: ["图", "Figure"],
    report: ["报告", "Report"],
    notebook: ["笔记本", "Notebook"],
    model: ["模型", "Model"],
    archive: ["归档", "Archive"],
    file: ["文件", "File"],
    structure: ["结构", "Structure"],
    sequence: ["序列", "Sequence"],
    genomics: ["基因组", "Genomics"],
    spectrum: ["谱图", "Spectrum"],
  }
  const STATUS = {
    verified: ["已固定摘要", "Digest pinned", "ok"],
    changed: ["已变化", "Changed", "warn"],
    unverified: ["未验证", "Unverified", "warn"],
    unavailable: ["无法读取", "Unavailable", "bad"],
    missing: ["已缺失", "Missing", "bad"],
  }
  const QUALITY = {
    exact: ["精确捕获", "Exact capture"],
    declared: ["声明为输出", "Declared"],
    partial: ["部分捕获", "Partial capture"],
    unknown: ["未知", "Unknown"],
    unverified: ["未验证", "Unverified"],
  }

  const roleLabel = (value) => {
    const key = String(value || "").toLowerCase()
    return ROLE[key]?.[zh ? 0 : 1] || value || t("未分类", "Unclassified")
  }
  const statusInfo = (value) => {
    const key = String(value || "").toLowerCase()
    const known = STATUS[key] || [value || t("未验证", "Unverified"), value || "Unverified", "warn"]
    return { text: known[zh ? 0 : 1], tone: known[2] }
  }
  const qualityLabel = (value) => {
    const key = String(value || "").toLowerCase()
    return QUALITY[key]?.[zh ? 0 : 1] || value || t("未知", "Unknown")
  }
  const isRunGroup = (value) => /^run:[A-Za-z0-9_-]{8}$/.test(value)
  const groupLabel = (value) => {
    if (!value) return t("未分组", "Ungrouped")
    return isRunGroup(value) ? t("运行组 ", "Run group ") + value.slice(4) : value
  }
  const needsAttention = (item) => item.status !== "verified"

  const asText = (value) => (typeof value === "string" ? value.trim() : "")
  const normalizeItem = (raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
    const path = asText(raw.path)
    if (!path) return null
    const title = asText(raw.title) || path.split("/").filter(Boolean).at(-1) || path
    const claimIds = Array.isArray(raw.claimIds)
      ? [...new Set(raw.claimIds.map(asText).filter(Boolean))]
      : []
    return {
      path,
      title,
      role: asText(raw.role),
      group: asText(raw.group),
      version: asText(raw.version),
      run: asText(raw.run),
      source: asText(raw.source),
      quality: asText(raw.quality),
      status: asText(raw.status) || "unverified",
      claimIds,
    }
  }

  const normalizeList = (data) => {
    if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.items)) {
      throw new Error(t("成果列表返回了无法识别的数据。", "The results list returned unrecognized data."))
    }
    return {
      items: data.items.map(normalizeItem).filter(Boolean),
      gaps: Array.isArray(data.gaps) ? data.gaps.map(asText).filter(Boolean) : [],
      groups: Array.isArray(data.groups) ? data.groups.map(asText).filter(Boolean) : [],
    }
  }

  const normalizeDetail = (data) => {
    if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.lines)) {
      throw new Error(t("成果详情返回了无法识别的数据。", "Result details returned unrecognized data."))
    }
    return {
      lines: data.lines.map(asText).filter(Boolean),
      gaps: Array.isArray(data.gaps) ? data.gaps.map(asText).filter(Boolean) : [],
    }
  }

  const lookupPath = (value) =>
    typeof value === "string" ? value.trim().replaceAll("\\", "/").replace(/^\.\//, "") : ""

  let model = { items: [], gaps: [], groups: [] }
  let filters = { task: "", group: "", attention: false }
  let selectedPath = lookupPath(api.params?.path)
  let taskSelect = null
  let groupSelect = null
  let attentionInput = null
  let clearButton = null

  const page = element("section", "results-page")
  page.setAttribute("aria-label", t("成果", "Results"))

  const intro = element("div", "results-intro")
  const introCopy = element(
    "p",
    "results-intro-copy",
    t(
      "这里只建立成果索引，原文件仍留在项目文件夹里。",
      "This view only indexes results; original files stay in the project folder.",
    ),
  )
  const count = element("p", "results-count")
  count.setAttribute("role", "status")
  count.setAttribute("aria-live", "polite")
  intro.append(introCopy, count)

  const gapsHost = element("div", "results-gaps-host")
  const filtersHost = element("div", "results-filters-host")
  const listHost = element("div", "results-list-host")
  instance += 1
  const listID = `results-list-${instance}`
  listHost.id = listID
  page.append(intro, gapsHost, filtersHost, listHost)
  container.replaceChildren(page)

  const listName = t("成果列表", "Results list")
  listHost.setAttribute("role", "region")
  listHost.setAttribute("aria-label", listName)
  listHost.setAttribute("aria-busy", "false")

  const taskToken = (item) => (item.run ? `run:value:${encodeURIComponent(item.run)}` : "run:none")
  const groupToken = (item) =>
    item.group ? `group:value:${encodeURIComponent(item.group)}` : "group:none"

  const updateCount = (visible) => {
    const total = model.items.length
    const attention = model.items.filter(needsAttention).length
    if (zh) {
      count.textContent = total === 0
        ? `共 ${total} 个成果`
        : `显示 ${visible} / ${total} 个成果${attention ? ` · ${attention} 个需处理` : ""}`
    } else {
      count.textContent = total === 0
        ? `${total} results`
        : `Showing ${visible} of ${total} results${attention ? ` · ${attention} need attention` : ""}`
    }
  }

  const showGaps = (host, gaps, extraClass = "") => {
    host.replaceChildren()
    if (!gaps.length) return
    const notice = element("section", `notice results-gaps${extraClass ? ` ${extraClass}` : ""}`)
    notice.setAttribute("role", "status")
    notice.append(element("p", "results-gaps-title", t("读取提示与缺口", "Read notes and gaps")))
    const list = element("ul", "results-gaps-list")
    for (const gap of gaps) list.append(element("li", "", gap))
    notice.append(list)
    host.append(notice)
  }

  const renderGaps = () => {
    gapsHost.hidden = model.gaps.length === 0
    showGaps(gapsHost, model.gaps)
  }

  const showState = (title, detail, options = {}) => {
    listHost.setAttribute("aria-busy", options.busy ? "true" : "false")
    const box = element("div", `results-state${options.error ? " results-state--error" : ""}`)
    if (options.busy) {
      const indicator = element("span", "results-busy-indicator")
      indicator.setAttribute("aria-hidden", "true")
      box.append(indicator)
    }
    const heading = element("strong", "results-state-title", title)
    heading.setAttribute("role", options.error ? "alert" : "status")
    box.append(heading)
    if (detail) box.append(element("p", "results-state-detail", detail))
    if (options.action) {
      const button = element("button", "results-btn results-btn--primary", options.action.label)
      button.type = "button"
      button.addEventListener("click", options.action.run)
      box.append(button)
    }
    listHost.replaceChildren(box)
  }

  const clearFilters = () => {
    filters = { task: "", group: "", attention: false }
    renderFilters()
    renderList()
    taskSelect?.focus()
  }

  const renderFilters = () => {
    filtersHost.replaceChildren()
    taskSelect = null
    groupSelect = null
    attentionInput = null
    clearButton = null
    if (model.items.length === 0) {
      filtersHost.hidden = true
      return
    }
    filtersHost.hidden = false

    const box = element("div", "results-filters")
    box.setAttribute("role", "search")
    box.setAttribute("aria-label", t("筛选成果", "Filter results"))

    const tasks = [...new Set(model.items.map((item) => item.run).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b),
    )
    const hasMissingRun = model.items.some((item) => !item.run)
    const allowedTasks = new Set(tasks.map((run) => `run:value:${encodeURIComponent(run)}`))
    if (hasMissingRun) allowedTasks.add("run:none")
    if (!allowedTasks.has(filters.task)) filters.task = ""

    const taskField = element("label", "results-filter results-filter--task")
    taskField.append(element("span", "results-filter-label", t("任务", "Task")))
    taskSelect = element("select", "results-select")
    taskSelect.setAttribute("aria-controls", listID)
    const allTasks = element("option", "", t("全部任务", "All tasks"))
    allTasks.value = ""
    taskSelect.append(allTasks)
    for (const run of tasks) {
      const option = element("option", "", run)
      option.value = `run:value:${encodeURIComponent(run)}`
      taskSelect.append(option)
    }
    if (hasMissingRun) {
      const option = element("option", "", t("未捕获运行", "Run not captured"))
      option.value = "run:none"
      taskSelect.append(option)
    }
    taskSelect.value = filters.task
    taskSelect.addEventListener("change", () => {
      filters.task = taskSelect.value
      renderList()
    })
    taskField.append(taskSelect)

    const groups = [
      ...new Set([...model.groups, ...model.items.map((item) => item.group)].filter(Boolean)),
    ].sort((a, b) => a.localeCompare(b))
    const allowedGroups = new Set(groups.map((group) => `group:value:${encodeURIComponent(group)}`))
    if (model.items.some((item) => !item.group)) allowedGroups.add("group:none")
    if (!allowedGroups.has(filters.group)) filters.group = ""

    const groupField = element("label", "results-filter results-filter--group")
    groupField.append(element("span", "results-filter-label", t("分组", "Group")))
    groupSelect = element("select", "results-select")
    groupSelect.setAttribute("aria-controls", listID)
    const allGroups = element("option", "", t("全部分组", "All groups"))
    allGroups.value = ""
    groupSelect.append(allGroups)
    for (const group of groups) {
      const option = element("option", "", groupLabel(group))
      option.value = `group:value:${encodeURIComponent(group)}`
      groupSelect.append(option)
    }
    if (allowedGroups.has("group:none")) {
      const option = element("option", "", t("未分组", "Ungrouped"))
      option.value = "group:none"
      groupSelect.append(option)
    }
    groupSelect.value = filters.group
    groupSelect.addEventListener("change", () => {
      filters.group = groupSelect.value
      renderList()
    })
    groupField.append(groupSelect)

    const attention = element("label", "results-attention")
    attentionInput = element("input", "results-attention-input")
    attentionInput.type = "checkbox"
    attentionInput.checked = filters.attention
    attentionInput.setAttribute("aria-controls", listID)
    attentionInput.addEventListener("change", () => {
      filters.attention = attentionInput.checked
      updateClearState()
      renderList()
    })
    attention.append(attentionInput, element("span", "", t("只看需处理", "Needs attention only")))

    clearButton = element("button", "results-clear", t("清除筛选", "Clear filters"))
    clearButton.type = "button"
    clearButton.addEventListener("click", clearFilters)
    updateClearState()
    box.append(taskField, groupField, attention, clearButton)
    filtersHost.append(box)
  }

  const updateClearState = () => {
    if (!clearButton) return
    clearButton.disabled = !(filters.task || filters.group || filters.attention)
  }

  const statusBadge = (item) => {
    const info = statusInfo(item.status)
    const badge = element("span", `results-status results-status--${info.tone}`, info.text)
    return badge
  }

  const chip = (text, extraClass = "") => element("span", `results-chip${extraClass ? ` ${extraClass}` : ""}`, text)

  const rowFor = (item) => {
    const itemNode = element("li", "results-item")
    const button = element("button", "results-row")
    button.type = "button"
    button.dataset.path = item.path
    if (selectedPath && selectedPath === item.path) button.setAttribute("aria-current", "true")

    const mark = element("span", "results-mark", roleLabel(item.role).slice(0, 1))
    mark.setAttribute("aria-hidden", "true")

    const main = element("span", "results-main")
    const title = element("strong", "results-title", item.title)
    title.title = item.title
    const path = element("span", "results-path", item.path)
    path.title = item.path
    main.append(title, path)

    const task = element("span", `results-task${item.run ? "" : " results-task--empty"}`, item.run || t("未捕获任务", "Task not captured"))
    task.title = item.run || t("未捕获任务", "Task not captured")

    const facts = element("span", "results-facts")
    facts.append(chip(roleLabel(item.role), "results-chip--role"))
    if (item.version) facts.append(chip(item.version, "results-chip--version"))
    if (item.group) facts.append(chip(groupLabel(item.group), "results-chip--group"))

    const status = statusBadge(item)
    button.append(mark, main, task, facts, status)
    button.addEventListener("click", () => void selectItem(item))
    itemNode.append(button)
    return itemNode
  }

  const renderList = () => {
    const filtered = model.items.filter((item) => {
      if (filters.task && taskToken(item) !== filters.task) return false
      if (filters.group && groupToken(item) !== filters.group) return false
      if (filters.attention && !needsAttention(item)) return false
      return true
    })
    updateCount(filtered.length)
    updateClearState()
    listHost.setAttribute("aria-busy", "false")
    listHost.setAttribute("aria-label", listName)

    if (model.items.length === 0) {
      showState(
        t("还没有可列出的成果", "No results to list yet"),
        t("关联证据或已捕获的上游成果会显示在这里。", "Linked evidence and captured upstream artifacts will appear here."),
      )
      return
    }

    if (filtered.length === 0) {
      showState(
        t("没有符合当前筛选的成果", "No results match these filters"),
        t("清除筛选后再看全部成果。", "Clear the filters to see all results."),
        { action: { label: t("清除筛选", "Clear filters"), run: clearFilters } },
      )
      return
    }

    const list = element("ul", "results-list")
    for (const item of filtered) list.append(rowFor(item))
    listHost.replaceChildren(list)
  }

  const inspectorFrame = () => {
    const scope = element("div", "results-inspector-scope")
    scope.dataset.page = "results"
    const inner = element("div", "results-inspector")
    scope.append(inner)
    return { scope, inner }
  }

  const appendInspectorHeader = (inner, item) => {
    const path = element("div", "results-detail-path", item.path)
    path.title = item.path
    const chips = element("div", "results-inspector-chips")
    chips.append(chip(roleLabel(item.role), "results-chip--role"))
    if (item.version) chips.append(chip(item.version, "results-chip--version"))
    if (item.group) chips.append(chip(groupLabel(item.group), "results-chip--group"))
    chips.append(statusBadge(item))

    const facts = element("dl", "results-detail-facts")
    const addFact = (label, value) => {
      const fact = element("div", "results-fact")
      const term = element("dt", "", label)
      const detail = element("dd", "", value)
      detail.title = value
      fact.append(term, detail)
      facts.append(fact)
    }
    addFact(t("来源", "Source"), item.source || t("未捕获", "Not captured"))
    addFact(t("捕获质量", "Capture quality"), qualityLabel(item.quality))
    addFact(t("任务", "Task"), item.run || t("未捕获", "Not captured"))
    inner.append(path, chips, facts)
  }

  const inspectorTitle = (item) => item.title || item.path

  const renderInspectorLoading = (item) => {
    const { scope, inner } = inspectorFrame()
    appendInspectorHeader(inner, item)
    const loading = element("p", "results-detail-loading", t("正在读取版本、来源与运行…", "Reading versions, sources, and runs…"))
    loading.setAttribute("role", "status")
    inner.append(loading)
    return scope
  }

  const renderInspectorError = (item, error) => {
    const { scope, inner } = inspectorFrame()
    appendInspectorHeader(inner, item)
    const notice = element("div", "results-detail-error")
    notice.setAttribute("role", "alert")
    notice.append(element("p", "", errorMessage(error)))
    const retry = element("button", "results-btn", t("重试读取详情", "Retry details"))
    retry.type = "button"
    retry.addEventListener("click", () => void selectItem(item))
    notice.append(retry)
    inner.append(notice)
    return scope
  }

  const changeGroup = async (item, rawGroup, controls) => {
    if (groupBusy || !alive()) return
    const next = typeof rawGroup === "string" ? rawGroup.trim() : ""
    const sync = (busy) => {
      controls.input.disabled = busy
      controls.save.disabled = busy
      controls.clear.disabled = busy
    }
    sync(true)
    controls.error.hidden = true
    controls.error.textContent = ""
    controls.input.removeAttribute("aria-invalid")
    groupBusy = true
    try {
      const saved = await api.call("results.group", { path: item.path, group: next })
      if (saved !== true) throw new Error(t("分组未保存，请重试。", "The group was not saved. Try again."))
    } catch (error) {
      groupBusy = false
      if (!alive()) return
      sync(false)
      controls.input.setAttribute("aria-invalid", "true")
      controls.error.textContent = errorMessage(error)
      controls.error.hidden = false
      toastError(error)
      return
    }
    if (!alive()) return
    groupBusy = false
    api.toast?.(next ? t("逻辑分组已保存，文件未移动。", "Logical group saved; the file was not moved.") : t("已取消分组，文件未移动。", "Group cleared; the file was not moved."))

    let freshModel
    try {
      freshModel = await fetchModel()
    } catch (error) {
      if (!alive()) return
      sync(false)
      controls.error.textContent = errorMessage(error)
      controls.error.hidden = false
      toastError(error)
      return
    }
    if (!alive()) return
    model = freshModel
    renderGaps()
    renderFilters()
    if (selectedPath && !model.items.some((entry) => entry.path === selectedPath)) selectedPath = ""
    renderList()
    const updated = model.items.find((entry) => entry.path === item.path)
    if (updated && selectedPath === item.path) await loadDetail(updated)
  }

  const renderInspectorReady = (item, detail) => {
    const { scope, inner } = inspectorFrame()
    appendInspectorHeader(inner, item)

    const actions = element("div", "results-inspector-actions")
    const locate = element("button", "results-btn", t("定位文件", "Reveal file"))
    locate.type = "button"
    let locating = false
    locate.addEventListener("click", async () => {
      if (locating || !alive()) return
      locating = true
      locate.disabled = true
      try {
        const revealed = await api.call("core.reveal", { path: item.path })
        if (revealed === false) throw new Error(t("文件未能定位。", "The file could not be revealed."))
        if (alive()) api.toast?.(t("已在文件夹中定位。", "Revealed in the folder."))
      } catch (error) {
        toastError(error)
      } finally {
        locating = false
        if (alive()) locate.disabled = false
      }
    })

    const reverse = element("button", "results-btn", t("用作新结论依据", "Use for a new claim"))
    reverse.type = "button"
    reverse.title = t("转到结论草稿并预填此文件的路径。", "Prefill this file's path in a claim draft.")
    reverse.addEventListener("click", () => {
      if (alive()) api.go("claims", { path: item.path })
    })
    actions.append(locate, reverse)
    inner.append(actions)
    if (item.claimIds.length) {
      const compare = element("button", "results-btn", t("比对文件内容", "Compare file contents"))
      compare.type = "button"
      const outcome = element("div", "results-inspector-section")
      outcome.setAttribute("role", "status")
      compare.addEventListener("click", async () => {
        compare.disabled = true
        try {
          const rows = await api.call("ledger.compare", {path: item.path})
          if (!rows || !alive()) return
          outcome.replaceChildren(...rows.map(row => element("p", "",
            (row.matches ? t("一致", "Match") : t("不一致", "Mismatch")) + " · r" + row.revision + " · " + row.claim)))
        } catch (error) {
          toastError(error)
        } finally { compare.disabled = false }
      })
      actions.append(compare)
      inner.append(outcome)
    }

    const claimsSection = element("section", "results-inspector-section results-inspector-claims")
    claimsSection.append(element("h3", "", t("关联结论", "Linked claims")))
    const knownClaims = new Map(
      (Array.isArray(api.state?.claims) ? api.state.claims : [])
        .filter((claim) => claim && typeof claim.id === "string")
        .map((claim) => [claim.id, claim]),
    )
    if (item.claimIds.length === 0) {
      const emptyClaims = element("p", "results-muted", t("尚未被有效结论引用。", "Not referenced by an active claim yet."))
      claimsSection.append(emptyClaims)
    } else {
      const claims = element("ul", "results-claims")
      for (const id of item.claimIds) {
        const claim = knownClaims.get(id)
        const li = element("li")
        const button = element("button", "results-claim")
        button.type = "button"
        const meta = element("span", "results-claim-meta")
        meta.append(element("span", "results-claim-id", id))
        if (claim && Number.isFinite(claim.revision)) meta.append(element("span", "", `r${claim.revision}`))
        if (claim?.withdrawn) meta.append(element("span", "results-claim-state", t("已撤回", "Withdrawn")))
        const statement = claim && typeof claim.claim === "string" && claim.claim.trim() ? claim.claim.trim() : id
        const copy = element("span", "results-claim-text", statement)
        button.title = statement
        button.append(meta, copy)
        button.addEventListener("click", () => {
          if (alive()) api.go("claims", { id })
        })
        li.append(button)
        claims.append(li)
      }
      claimsSection.append(claims)
    }
    inner.append(claimsSection)

    const groupSection = element("section", "results-inspector-section results-group-section")
    groupSection.append(element("h3", "", t("逻辑分组", "Logical group")))
    const editor = element("div", "results-group-editor")
    instance += 1
    const dataListID = `results-group-options-${instance}`
    const input = element("input", "results-input")
    input.type = "text"
    input.maxLength = 80
    input.value = item.group && !isRunGroup(item.group) ? item.group : ""
    input.placeholder = t("输入分组名称", "Enter a group name")
    input.setAttribute("list", dataListID)
    input.setAttribute("aria-label", t("逻辑分组名称", "Logical group name"))
    instance += 1
    const errorID = `results-group-error-${instance}`
    input.setAttribute("aria-describedby", errorID)
    const options = element("datalist")
    options.id = dataListID
    const names = [...new Set([...model.groups, ...model.items.map((entry) => entry.group)].filter((value) => value && !isRunGroup(value)))].sort((a, b) => a.localeCompare(b))
    for (const name of names) {
      const option = element("option")
      option.value = name
      options.append(option)
    }
    const save = element("button", "results-btn results-btn--primary", t("保存分组", "Save group"))
    save.type = "button"
    const clear = element("button", "results-btn", t("取消分组", "Clear group"))
    clear.type = "button"
    const inlineError = element("p", "results-inline-error")
    inlineError.id = errorID
    inlineError.setAttribute("role", "alert")
    inlineError.hidden = true
    const controls = { input, save, clear, error: inlineError }
    save.addEventListener("click", () => void changeGroup(item, input.value, controls))
    clear.addEventListener("click", () => void changeGroup(item, "", controls))
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return
      event.preventDefault()
      void changeGroup(item, input.value, controls)
    })
    editor.append(input, save, clear)
    groupSection.append(
      editor,
      options,
      element("p", "results-muted results-group-hint", t("只更新索引分组，不移动或重命名文件。取消后恢复运行组或未分组。", "Updates the index only; files are not moved or renamed. Clearing restores the run group or leaves it ungrouped.")),
      inlineError,
    )
    inner.append(groupSection)

    const detailSection = element("section", "results-inspector-section")
    detailSection.append(element("h3", "", t("版本、来源与定位", "Versions, sources, and location")))
    if (detail.lines.length) {
      const lines = element("ul", "results-detail-lines")
      for (const line of detail.lines) lines.append(element("li", "", line))
      detailSection.append(lines)
    } else {
      detailSection.append(element("p", "results-muted", t("没有返回详情。", "No details were returned.")))
    }
    inner.append(detailSection)

    if (detail.gaps.length) {
      const gapHost = element("div", "results-detail-gaps-host")
      showGaps(gapHost, detail.gaps, "results-detail-gaps")
      inner.append(gapHost)
    }
    return scope
  }

  async function loadDetail(item) {
    if (!alive()) return
    const request = ++detailRequest
    api.inspect(inspectorTitle(item), renderInspectorLoading(item))
    try {
      const detail = normalizeDetail(await api.call("results.detail", { path: item.path }))
      if (!alive() || request !== detailRequest || selectedPath !== item.path) return
      api.inspect(inspectorTitle(item), renderInspectorReady(item, detail))
    } catch (error) {
      if (!alive() || request !== detailRequest || selectedPath !== item.path) return
      if (signal?.aborted) return
      api.inspect(inspectorTitle(item), renderInspectorError(item, error))
    }
  }

  async function selectItem(item) {
    if (!alive()) return
    selectedPath = item.path
    renderList()
    await loadDetail(item)
  }

  async function fetchModel() {
    return normalizeList(await api.call("results.list", {}))
  }

  async function initialize() {
    if (!alive()) return
    gapsHost.hidden = true
    gapsHost.replaceChildren()
    filtersHost.hidden = true
    filtersHost.replaceChildren()
    count.textContent = t("正在读取成果…", "Reading results…")
    showState(t("正在读取成果…", "Reading results…"), null, { busy: true })
    try {
      const fresh = await fetchModel()
      if (!alive()) return
      model = fresh
      renderGaps()
      renderFilters()
      if (selectedPath && !model.items.some((item) => item.path === selectedPath)) selectedPath = ""
      renderList()
      const focused = selectedPath ? model.items.find((item) => item.path === selectedPath) : null
      if (focused) await loadDetail(focused)
    } catch (error) {
      if (!alive()) return
      count.textContent = t("读取失败", "Read failed")
      showState(
        t("无法读取成果", "Could not read results"),
        errorMessage(error),
        { error: true, action: { label: t("重试", "Retry"), run: () => void initialize() } },
      )
    }
  }

  const abort = () => {
    disposed = true
    detailRequest += 1
  }
  signal?.addEventListener("abort", abort, { once: true })

  await initialize()

  return () => {
    if (!disposed) abort()
    signal?.removeEventListener("abort", abort)
  }
}
