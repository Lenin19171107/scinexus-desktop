const NEW_KEY = "__new_claim__"
const ROLE_VALUES = ["input", "script", "output", "log", "source"]
const NOTE_KINDS = ["counter", "limit", "question", "author"]
const projectViews = new Map()
let uidSerial = 0

function nextUid(prefix) {
  uidSerial += 1
  return `${prefix}-${uidSerial}`
}

function textOf(value) {
  return typeof value === "string" ? value : ""
}

function trimText(value) {
  return textOf(value).trim()
}

function projectView(projectId) {
  let view = projectViews.get(projectId)
  if (!view) {
    view = {
      selectedKey: null,
      filter: "all",
      drafts: new Map(),
      noteDrafts: new Map(),
      memoryDrafts: new Map(),
      lastParamsKey: null,
      pendingSelectKey: null,
      chooseNewest: false,
      flash: null,
      focusEvidencePath: "",
    }
    projectViews.set(projectId, view)
  }
  return view
}

function createEditorDraft(claim) {
  return {
    claim: textOf(claim?.claim),
    method: textOf(claim?.method),
    limitations: textOf(claim?.limitations),
    files: Array.isArray(claim?.files)
      ? claim.files.filter(file => file && typeof file === "object").map(file => ({
          path: textOf(file.path),
          role: textOf(file.role) || "input",
          locator: textOf(file.locator),
          repin: false,
          existing: true,
          observation: {
            digest: textOf(file.digest),
            status: textOf(file.status) || "unverified",
            size: Number.isFinite(file.size) ? file.size : null,
            modified: textOf(file.modified),
          },
        }))
      : [],
    evidenceDraft: { path: "", role: "input", locator: "" },
    baseRevision: Number.isInteger(claim?.revision) ? claim.revision : null,
    dirty: false,
  }
}

function safeFiles(claim) {
  return Array.isArray(claim?.files) ? claim.files.filter(file => file && typeof file === "object") : []
}

function safeNotes(claim) {
  return Array.isArray(claim?.notes) ? claim.notes.filter(note => note && typeof note === "object") : []
}

export async function render(container, api) {
  const doc = container.ownerDocument || document
  const zh = Boolean(api?.zh)
  const t = (zhText, enText) => (zh ? zhText : enText)
  const signal = api?.signal
  let disposed = Boolean(signal?.aborted)
  const alive = () => !disposed && !signal?.aborted
  if (disposed) return () => {}

  const state = api?.state && typeof api.state === "object" ? api.state : {}
  const projectId = textOf(state.id)
  const ui = projectView(projectId)
  const busy = new Set()
  let currentView = null
  let reportedDirty = undefined
  const rowRefs = new Map()

  const claims = Array.isArray(state.claims)
    ? state.claims.filter(claim => claim && typeof claim === "object" && typeof claim.id === "string" && claim.id)
    : []
  const memories = Array.isArray(state.memories)
    ? state.memories.filter(memory => memory && typeof memory === "object")
    : []

  const make = (tag, options = {}, ...children) => {
    const node = doc.createElement(tag)
    if (options.className) node.className = options.className
    if (options.text !== undefined && options.text !== null) node.textContent = String(options.text)
    if (options.attrs) {
      for (const [name, value] of Object.entries(options.attrs)) {
        if (value === false || value === null || value === undefined) continue
        node.setAttribute(name, value === true ? "" : String(value))
      }
    }
    if (options.props) {
      for (const [name, value] of Object.entries(options.props)) {
        if (value !== undefined) node[name] = value
      }
    }
    if (options.on) {
      for (const [name, handler] of Object.entries(options.on)) {
        if (typeof handler === "function") node.addEventListener(name, handler)
      }
    }
    const append = value => {
      if (value === null || value === undefined || value === false) return
      if (Array.isArray(value)) value.forEach(append)
      else node.append(value && typeof value === "object" && typeof value.nodeType === "number" ? value : doc.createTextNode(String(value)))
    }
    append(children)
    return node
  }

  const errorMessage = (error, fallback) => {
    const message = error instanceof Error ? error.message : String(error ?? "")
    return message.trim() || fallback
  }

  const formatTime = value => {
    if (value === null || value === undefined || value === "") return ""
    const time = typeof value === "number" ? value : Date.parse(String(value))
    if (!Number.isFinite(time)) return ""
    const date = new Date(time)
    if (!Number.isFinite(date.getTime())) return ""
    try {
      return new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", { dateStyle: "medium", timeStyle: "short" }).format(date)
    } catch {
      return date.toISOString()
    }
  }

  const formatBytes = size => {
    if (!Number.isFinite(size) || size < 0) return ""
    if (size < 1024) return t(`${size} B`, `${size} B`)
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
    return `${(size / (1024 * 1024)).toFixed(1)} MB`
  }

  const ROLE = {
    input: ["输入", "Input"],
    script: ["脚本", "Script"],
    output: ["输出", "Output"],
    log: ["日志", "Log"],
    source: ["来源", "Source"],
  }
  const roleLabel = role => ROLE[role]?.[zh ? 0 : 1] || role || t("未分类", "Unclassified")

  const STATUS = {
    verified: ["已固定摘要", "Digest pinned", "ok"],
    changed: ["已变化，待复核", "Changed — review", "warn"],
    missing: ["文件缺失", "Missing", "bad"],
    unavailable: ["暂时无法读取", "Unavailable", "bad"],
    unverified: ["未固定摘要", "Digest not pinned", ""],
  }
  const statusInfo = status => {
    const key = textOf(status)
    return STATUS[key] || { label: key || t("未核对", "Unverified"), tone: "" }
  }
  const statusBadge = status => {
    const info = STATUS[textOf(status)]
    if (info) return make("span", { className: `badge claims-badge ${info[2]}`.trim(), text: info[zh ? 0 : 1] })
    return make("span", { className: "badge claims-badge", text: textOf(status) || t("未核对", "Unverified") })
  }
  const badge = (text, tone = "") => make("span", { className: `badge claims-badge ${tone}`.trim(), text })

  const NOTE = {
    counter: ["反证 / 反例", "Counter-evidence", "bad"],
    limit: ["适用限制", "Scope limit", "warn"],
    question: ["待核实问题", "Open question", ""],
    author: ["作者标记", "Author mark", ""],
  }
  const noteInfo = kind => {
    const info = NOTE[kind]
    return info
      ? { label: info[zh ? 0 : 1], tone: info[2] }
      : { label: textOf(kind) || t("记录", "Note"), tone: "" }
  }

  const roleOptions = current => {
    const values = ROLE_VALUES.includes(current) ? ROLE_VALUES : [...ROLE_VALUES, textOf(current)].filter(Boolean)
    return values.map(value => make("option", { props: { value }, text: roleLabel(value) }))
  }

  const writeBusy = () => [...busy].some(key => key.startsWith("write:"))
  const setBusy = (button, active, busyLabel, idleLabel) => {
    if (!button) return
    button.disabled = active
    if (active) {
      button.setAttribute("aria-busy", "true")
      button.textContent = busyLabel
    } else {
      button.removeAttribute("aria-busy")
      button.textContent = idleLabel
    }
  }

  const hasEditorDraft = (key, dirtyOnly = false) => {
    const draft = ui.drafts.get(key)
    return Boolean(draft && (!dirtyOnly || draft.dirty))
  }

  const anyDirty = () =>
    [...ui.drafts.values()].some(draft => draft?.dirty) ||
    [...ui.noteDrafts.values()].some(draft => trimText(draft?.text)) ||
    [...ui.memoryDrafts.values()].some(draft => trimText(draft?.text))

  let newButton = null
  const updateNewButton = () => {
    if (!newButton) return
    const draft = ui.drafts.get(NEW_KEY)
    const dirty = Boolean(draft?.dirty)
    newButton.textContent = dirty
      ? t("新建结论 · 未保存草稿", "New claim · unsaved draft")
      : t("新建结论", "New claim")
    newButton.classList.toggle("is-active", ui.selectedKey === NEW_KEY)
    newButton.setAttribute("aria-pressed", ui.selectedKey === NEW_KEY ? "true" : "false")
  }

  const syncDirty = () => {
    const dirty = anyDirty()
    if (reportedDirty !== dirty) {
      try { api?.dirty?.(dirty) } catch {}
      reportedDirty = dirty
    }
    updateNewButton()
    updateDirtyMarkers()
  }

  const updateDirtyMarkers = () => {
    for (const [key, ref] of rowRefs) {
      if (ref.marker) ref.marker.hidden = !ui.drafts.get(key)?.dirty
    }
  }

  const flashHost = make("div", { className: "claims-flash-host", attrs: { "aria-live": "polite" } })
  const paintFlash = () => {
    flashHost.replaceChildren()
    const flash = ui.flash
    if (!flash || !trimText(flash.text)) return
    const toneClass = flash.tone === "success" ? "ok" : flash.tone === "error" ? "bad" : flash.tone === "warn" ? "warn" : ""
    const box = make(
      "div",
      { className: `notice claims-flash ${toneClass}`.trim(), attrs: { role: flash.tone === "error" ? "alert" : "status" } },
      make("p", { className: "claims-flash-text", text: flash.text }),
      make("button", {
        className: "quiet claims-flash-close",
        props: { type: "button" },
        attrs: { "aria-label": t("关闭提示", "Dismiss") },
        text: t("关闭", "Dismiss"),
        on: {
          click: () => {
            ui.flash = null
            paintFlash()
          },
        },
      }),
    )
    flashHost.append(box)
  }
  const setFlash = (tone, text) => {
    if (!alive()) return
    ui.flash = { tone, text }
    paintFlash()
  }

  const applyParamPath = (key, claim, path) => {
    const cleaned = trimText(path)
    if (!cleaned) return
    let draft = ui.drafts.get(key)
    if (!draft) {
      draft = createEditorDraft(claim)
      ui.drafts.set(key, draft)
    }
    const alreadySelected = draft.files.some(file => trimText(file.path) === cleaned)
    if (alreadySelected) {
      ui.focusEvidencePath = cleaned
      return
    }
    if (draft.dirty && trimText(draft.evidenceDraft.path)) return
    if (draft.evidenceDraft.path !== cleaned) {
      draft.evidenceDraft.path = cleaned
      draft.dirty = true
    }
  }

  /* Select the editor target without overwriting a remembered draft. */
  const params = api?.params && typeof api.params === "object" ? api.params : {}
  const paramId = trimText(params.id)
  const paramPath = trimText(params.path)
  const source = params.source
  const quote = params.projectRoot === state.root ? trimText(params.quote) : ""
  const paramKey = [paramId, paramPath, source?.id, params.excerptAt].join("\u0000")
  const paramsChanged = ui.lastParamsKey !== paramKey
  let selected = null
  if (ui.pendingSelectKey !== null && ui.pendingSelectKey !== undefined) {
    selected = ui.pendingSelectKey
    ui.pendingSelectKey = null
  }
  if (selected === null && paramsChanged && (paramId || paramPath)) {
    if (paramId && claims.some(claim => claim.id === paramId)) selected = paramId
    else if (paramPath) selected = NEW_KEY
    else if (paramId) {
      ui.flash = { tone: "error", text: t("没有找到这条结论，可能记录已刷新；请从左侧重新选择。", "That claim was not found. It may have changed after a refresh; choose one from the list.") }
    }
  }
  if (selected === null && ui.selectedKey !== null && ui.selectedKey !== undefined) selected = ui.selectedKey
  if (selected === null || (selected !== NEW_KEY && !claims.some(claim => claim.id === selected))) {
    if (ui.chooseNewest && claims.length) {
      selected = [...claims].sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))[0].id
    } else {
      selected = claims.find(claim => !claim.withdrawn)?.id || claims[0]?.id || NEW_KEY
    }
  }
  ui.chooseNewest = false
  if (quote && paramsChanged) {
    selected = NEW_KEY
    const draft = ui.drafts.get(NEW_KEY) || createEditorDraft(null)
    if (draft.dirty) {
      ui.flash = {tone: "error", text: t("已有未保存的草稿，未覆盖。请先保存或清空后重新摘录。", "Your draft has been kept. Save or clear it before quoting again.")}
    } else {
      draft.claim = quote
      draft.dirty = true
      ui.drafts.set(NEW_KEY, draft)
      ui.flash = {tone: "ok", text: t("已带入对话摘录，尚未保存。请核对原始出处并补充证据。", "Conversation excerpt added to a draft. Verify the original source and add evidence.")}
    }
  }
  ui.selectedKey = selected
  if (selected !== NEW_KEY && claims.find(claim => claim.id === selected)?.withdrawn && ui.filter === "active") ui.filter = "all"
  if (paramsChanged && paramPath && source?.digest) {
    const draft = ui.drafts.get(NEW_KEY) || createEditorDraft(null)
    if (!draft.files.some(file => file.path === paramPath)) {
      draft.files.push({path: paramPath, role: "source", locator: source.locator, repin: true,
        expectedDigest: source.digest, existing: false, observation: {digest: source.digest, status: "unverified"}})
      draft.dirty = true
      ui.drafts.set(NEW_KEY, draft)
      ui.flash = {tone: "ok", text: t("页码已带入草稿。保存前将核对 PDF 版本，请填写你的结论。", "Page reference added. Enter a claim; the PDF version is checked when you save.")}
    } else ui.flash = {tone: "error", text: t("草稿已有此 PDF，原定位未被覆盖。", "This PDF is already in your draft. The existing locator was kept.")}
  } else if (paramsChanged && paramPath) applyParamPath(selected, selected === NEW_KEY ? null : claims.find(claim => claim.id === selected) || null, paramPath)
  ui.lastParamsKey = paramKey

  const page = make("section", { className: "claims-page", attrs: { "aria-label": t("结论与证据", "Claims and evidence") } })
  container.replaceChildren(page)
  if (!projectId) {
    page.append(make("p", { className: "empty claims-empty", text: t("请先选择一个项目，再记录结论与证据。", "Choose a project first, then record claims and evidence.") }))
    return () => { disposed = true }
  }

  const toolbar = make("header", { className: "claims-header" })
  const copy = make("div", { className: "claims-header-copy" })
  copy.append(
    make("p", {
      className: "claims-lead",
      text: t(
        "把一条判断写成可复查的结论：写明正文、方法和局限，再附上证据路径、角色与定位。每次保存都会留下修订，修改不会覆盖旧版。",
        "Write a judgment as a traceable claim: its text, method, limitations, and the path, role and locator of each piece of evidence. Every save creates a revision; earlier versions are never overwritten.",
      ),
    }),
    make("details", {
      className: "claims-howto",
      props: { open: claims.length === 0 },
    },
      make("summary", { text: t("第一次使用？看三步", "First time here? Three steps") }),
      make("ol", { className: "claims-howto-list" },
        make("li", { text: t("先写结论、方法与局限，再为证据选择项目内路径、角色和具体定位。", "Write the claim, method and limitations, then pick each piece of evidence’s project-relative path, role and locator.") }),
        make("li", { text: t("保存为新修订；后续改正文、证据或限制会生成新版，撤回和恢复也都会保留历史。", "Save as a new revision. Later changes to text, evidence or limitations create a new version; withdrawing and restoring keep history.") }),
        make("li", { text: t("作者标记只是自述，不等于独立审查；只有你明确采纳的有效结论才会作为项目记忆，且不会自动调用模型。", "An author mark is self-reported, not an independent review. Only an active claim you explicitly adopt becomes project memory. No model is called.") }),
      ),
    ),
  )
  newButton = make("button", {
    className: "claims-new-btn",
    props: { type: "button" },
    attrs: { "data-claims-action": "new", "aria-pressed": "false", title: t("新建一条结论；已有草稿会保留。", "Create a new claim; existing drafts are kept.") },
    text: t("新建结论", "New claim"),
    on: {
      click: () => {
        const wasNew = ui.selectedKey === NEW_KEY
        chooseKey(NEW_KEY)
        if (wasNew && currentView?.focusClaim) currentView.focusClaim()
      },
    },
  })
  toolbar.append(copy, newButton)

  const workspace = make("div", { className: "claims-workspace" })
  const listPanel = make("aside", { className: "panel claims-list-panel", attrs: { "aria-label": t("结论列表", "Claims list") } })
  const listHead = make("div", { className: "claims-panel-head" },
    make("h3", { className: "claims-panel-title", text: t("结论", "Claims") }),
    make("span", { className: "claims-list-count muted", attrs: { "data-claims-count": "true" } }),
  )
  const tabs = make("div", { className: "claims-tabs", attrs: { role: "group", "aria-label": t("筛选结论", "Filter claims") } })
  const tabButtons = {}
  for (const key of ["all", "active", "withdrawn"]) {
    tabButtons[key] = make("button", {
      className: "claims-tab",
      props: { type: "button" },
      attrs: { "data-claims-filter": key, "aria-pressed": "false" },
      on: {
        click: () => {
          ui.filter = key
          updateTabs()
          paintRows()
        },
      },
    })
    tabs.append(tabButtons[key])
  }
  const listBody = make("div", { className: "claims-list-body" })
  listPanel.append(listHead, tabs, listBody)
  const detailHost = make("section", { className: "panel claims-detail-panel", attrs: { "aria-label": t("结论详情与编辑", "Claim details and editor") } })
  workspace.append(listPanel, detailHost)
  page.append(toolbar, flashHost, workspace)

  const updateTabs = () => {
    const counts = {
      all: claims.length,
      active: claims.filter(claim => !claim.withdrawn).length,
      withdrawn: claims.filter(claim => claim.withdrawn).length,
    }
    const labels = {
      all: t("全部", "All"),
      active: t("有效", "Active"),
      withdrawn: t("已撤回", "Withdrawn"),
    }
    for (const key of Object.keys(tabButtons)) {
      tabButtons[key].textContent = `${labels[key]} ${counts[key]}`
      tabButtons[key].setAttribute("aria-pressed", ui.filter === key ? "true" : "false")
    }
    listHead.querySelector("[data-claims-count]").textContent = t(`共 ${claims.length} 条`, `${claims.length} total`)
  }

  const updateListSelection = () => {
    for (const [key, ref] of rowRefs) {
      if (key === ui.selectedKey) ref.button.setAttribute("aria-current", "true")
      else ref.button.removeAttribute("aria-current")
    }
    updateNewButton()
  }

  const paintRows = () => {
    listBody.replaceChildren()
    rowRefs.clear()
    const visible = claims.filter(claim => ui.filter === "all" || (ui.filter === "active" ? !claim.withdrawn : claim.withdrawn))
    if (!visible.length) {
      listBody.append(make("p", {
        className: "empty claims-list-empty",
        text: claims.length
          ? t("这个筛选下没有结论。", "No claims match this filter.")
          : t("还没有保存的结论。在右侧写下第一条结论与证据。", "No saved claims yet. Write the first claim and its evidence on the right."),
      }))
      return
    }
    const list = make("ul", { className: "claims-rows" })
    for (const claim of visible) {
      const files = safeFiles(claim)
      const notes = safeNotes(claim)
      const counters = notes.filter(note => note.kind === "counter").length
      const attention = files.filter(file => ["changed", "missing", "unavailable"].includes(textOf(file.status))).length
      const badges = make("div", { className: "claims-row-badges" },
        badge(`r${Number.isInteger(claim.revision) ? claim.revision : "?"}`),
        claim.withdrawn ? badge(t("已撤回", "Withdrawn"), "warn") : null,
        claim.authorChecked ? badge(t("作者已标记核对", "Author marked checked")) : null,
        counters ? badge(t(`反证 ${counters}`, `Counter-evidence ${counters}`), "bad") : null,
        files.length ? badge(t(`证据 ${files.length}`, `Evidence ${files.length}`)) : null,
        attention ? badge(t(`待复核 ${attention}`, `Review ${attention}`), "warn") : null,
      )
      const draftMarker = make("span", { className: "claims-row-draft", text: t("未保存草稿", "Unsaved draft"), props: { hidden: true } })
      const time = formatTime(claim.updatedAt)
      const timeNode = time ? make("time", { className: "claims-row-time", text: time }) : null
      if (timeNode && Number.isFinite(Number(claim.updatedAt))) timeNode.setAttribute("datetime", new Date(Number(claim.updatedAt)).toISOString())
      const button = make("button", {
        className: "claims-row",
        props: { type: "button" },
        attrs: { "data-claims-claim": claim.id, title: trimText(claim.claim) || t("（未填写正文）", "(No claim text)") },
      },
        make("span", { className: "claims-row-title", text: trimText(claim.claim) || t("（未填写正文）", "(No claim text)") }),
        badges,
        make("span", { className: "claims-row-foot" },
          draftMarker,
          timeNode,
        ),
      )
      button.addEventListener("click", () => {
        if (ui.selectedKey === claim.id) return
        chooseKey(claim.id)
      })
      const item = make("li", { className: "claims-row-item" }, button)
      list.append(item)
      rowRefs.set(claim.id, { button, marker: draftMarker })
    }
    listBody.append(list)
    updateListSelection()
    updateDirtyMarkers()
  }

  const chooseKey = key => {
    ui.selectedKey = key
    ui.flash = null
    paintFlash()
    updateListSelection()
    openDetail(key)
  }

  const refreshAfterWrite = async selectKey => {
    if (selectKey !== null && selectKey !== undefined) ui.pendingSelectKey = selectKey
    syncDirty()
    try {
      await api.refresh()
    } catch (error) {
      if (!alive()) return
      const message = errorMessage(error, t("更改已提交，但刷新页面失败；请手动刷新。", "The change was submitted, but the page could not refresh. Refresh manually."))
      setFlash("warn", message)
      try { api.toast?.(message) } catch {}
    }
  }

  const observationLine = observation => {
    const row = make("div", { className: "claims-observation" }, statusBadge(observation?.status))
    const digest = textOf(observation?.digest)
    if (digest) {
      row.append(
        make("span", { className: "claims-observation-item" },
          make("span", { className: "muted", text: t("摘要 ", "SHA-256 ") }),
          make("code", { className: "claims-digest", text: digest }),
        ),
      )
    } else {
      row.append(make("span", { className: "muted", text: t("未记录摘要", "No digest recorded") }))
    }
    if (Number.isFinite(observation?.size)) {
      const size = formatBytes(observation.size)
      row.append(make("span", { className: "muted", text: t(`大小 ${size}`, `Size ${size}`) }))
    }
    const modified = formatTime(observation?.modified)
    if (modified) row.append(make("span", { className: "muted", text: t(`记录时间 ${modified}`, `Recorded ${modified}`) }))
    return row
  }

  const shortText = (value, limit = 76) => {
    const text = textOf(value).replace(/\s+/g, " ").trim()
    return text.length > limit ? `${text.slice(0, limit)}…` : text
  }

  const filesByPath = claim => {
    const map = new Map()
    for (const file of safeFiles(claim)) {
      const filePath = trimText(file.path)
      if (filePath) map.set(filePath, file)
    }
    return map
  }

  const noteSignature = note => `${textOf(note.kind)}\u0000${textOf(note.text)}`

  const describeChanges = (revision, previous) => {
    if (!previous) return [t("初始版本", "Initial version")]
    const changes = []
    const rev = revision
    if (textOf(rev.claim) !== textOf(previous.claim)) changes.push(t("结论正文已修改", "Claim text changed"))
    if (textOf(rev.method) !== textOf(previous.method)) changes.push(t("方法已修改", "Method changed"))
    if (textOf(rev.limitations) !== textOf(previous.limitations)) changes.push(t("局限说明已修改", "Limitations changed"))
    if (Boolean(rev.withdrawn) !== Boolean(previous.withdrawn)) {
      changes.push(rev.withdrawn
        ? t("状态：有效 → 已撤回", "Status: active → withdrawn")
        : t("状态：已撤回 → 恢复为有效", "Status: withdrawn → restored as active"))
    }
    if (Boolean(rev.authorChecked) !== Boolean(previous.authorChecked)) {
      changes.push(rev.authorChecked
        ? t("作者标记：未标记 → 已标记", "Author mark: not marked → marked")
        : t("作者标记：已标记 → 未标记", "Author mark: marked → not marked"))
    }
    const beforeFiles = filesByPath(previous)
    const afterFiles = filesByPath(rev)
    for (const [filePath, file] of afterFiles) {
      if (!beforeFiles.has(filePath)) {
        changes.push(t(`新增证据：${filePath}`, `Evidence added: ${filePath}`))
        continue
      }
      const old = beforeFiles.get(filePath)
      if (textOf(old.role) !== textOf(file.role)) {
        changes.push(t(`证据角色：${filePath}（${roleLabel(old.role)} → ${roleLabel(file.role)}）`, `Evidence role: ${filePath} (${roleLabel(old.role)} → ${roleLabel(file.role)})`))
      }
      if (textOf(old.locator) !== textOf(file.locator)) {
        changes.push(t(
          `证据定位：${filePath}（${trimText(old.locator) || "未填写"} → ${trimText(file.locator) || "未填写"}）`,
          `Evidence locator: ${filePath} (${trimText(old.locator) || "not provided"} → ${trimText(file.locator) || "not provided"})`,
        ))
      }
      if (textOf(old.status) !== textOf(file.status)) {
        changes.push(t(
          `证据状态：${filePath}（${statusInfo(old.status).label} → ${statusInfo(file.status).label}）`,
          `Evidence status: ${filePath} (${statusInfo(old.status).label} → ${statusInfo(file.status).label})`,
        ))
      } else if (textOf(old.digest) !== textOf(file.digest)) {
        changes.push(t(`证据摘要已更新：${filePath}`, `Evidence digest updated: ${filePath}`))
      }
    }
    for (const filePath of beforeFiles.keys()) {
      if (!afterFiles.has(filePath)) changes.push(t(`此版未包含原证据：${filePath}`, `Previous evidence not present in this version: ${filePath}`))
    }
    const beforeNotes = new Map(safeNotes(previous).map(note => [noteSignature(note), note]))
    const afterNotes = new Map(safeNotes(rev).map(note => [noteSignature(note), note]))
    for (const [signature, note] of afterNotes) {
      if (!beforeNotes.has(signature)) changes.push(t(`新增${noteInfo(note.kind).label}：${shortText(note.text)}`, `New ${noteInfo(note.kind).label.toLowerCase()}: ${shortText(note.text)}`))
    }
    for (const [signature, note] of beforeNotes) {
      if (!afterNotes.has(signature)) changes.push(t(`上一版记录未出现在此版：${noteInfo(note.kind).label} · ${shortText(note.text)}`, `Earlier note not present in this version: ${noteInfo(note.kind).label.toLowerCase()} · ${shortText(note.text)}`))
    }
    return changes.length ? changes : [t("内容与上一保存版本一致", "Content matches the previous saved revision")]
  }

  const normalizeHistoryClaim = raw => ({
    ...raw,
    revision: Number.isInteger(raw?.revision) ? raw.revision : Number(raw?.revision) || 0,
    claim: textOf(raw?.claim),
    method: textOf(raw?.method),
    limitations: textOf(raw?.limitations),
    withdrawn: Boolean(raw?.withdrawn),
    authorChecked: Boolean(raw?.authorChecked),
    files: safeFiles(raw),
    notes: safeNotes(raw),
  })

  const restoreClaim = async (claim, revision, button) => {
    if (!claim || !Number.isInteger(revision) || writeBusy()) return
    const key = `write:claim:${claim.id}`
    if (busy.has(key)) return
    busy.add(key)
    const idleText = button?.textContent || ""
    if (button) {
      button.disabled = true
      button.setAttribute("aria-busy", "true")
      button.textContent = t("正在恢复…", "Restoring…")
    }
    let succeeded = false
    try {
      await api.call("ledger.restore", { id: claim.id, revision })
      if (!alive()) return
      succeeded = true
      const message = t(`已从 r${revision} 恢复为新修订。`, `Restored r${revision} as a new revision.`)
      ui.flash = { tone: "success", text: message }
      paintFlash()
      try { api.toast?.(message) } catch {}
    } catch (error) {
      if (!alive()) return
      setFlash("error", errorMessage(error, t("恢复失败，请重试。", "Restore failed. Try again.")))
    } finally {
      busy.delete(key)
      if (button) {
        button.disabled = false
        button.removeAttribute("aria-busy")
        button.textContent = idleText
      }
    }
    if (succeeded && alive()) await refreshAfterWrite(claim.id)
  }

  const withdrawClaim = async (claim, button) => {
    if (!claim || writeBusy()) return
    const key = `write:claim:${claim.id}`
    if (busy.has(key)) return
    busy.add(key)
    const idleText = button?.textContent || ""
    if (button) {
      button.disabled = true
      button.setAttribute("aria-busy", "true")
      button.textContent = t("正在撤回…", "Withdrawing…")
    }
    let succeeded = false
    try {
      await api.call("ledger.withdraw", { id: claim.id })
      if (!alive()) return
      succeeded = true
      const message = t("结论已撤回；原文、证据和历史仍保留。", "Claim withdrawn; its text, evidence and history are kept.")
      ui.flash = { tone: "success", text: message }
      paintFlash()
      try { api.toast?.(message) } catch {}
    } catch (error) {
      if (!alive()) return
      setFlash("error", errorMessage(error, t("撤回失败，请重试。", "Withdraw failed. Try again.")))
    } finally {
      busy.delete(key)
      if (button) {
        button.disabled = false
        button.removeAttribute("aria-busy")
        button.textContent = idleText
      }
    }
    if (succeeded && alive()) await refreshAfterWrite(claim.id)
  }

  const loadHistory = async view => {
    if (!view?.claim?.id) return
    const claimId = view.claim.id
    const request = ++view.historyRequest
    view.historyState = "loading"
    view.historyError = ""
    paintHistory(view)
    try {
      const result = await api.call("ledger.history", { id: claimId })
      if (!alive() || currentView !== view || view.historyRequest !== request) return
      if (!Array.isArray(result)) throw new Error(t("历史版本返回了无法识别的数据。", "Version history returned unrecognized data."))
      view.history = result.filter(item => item && typeof item === "object").map(normalizeHistoryClaim).sort((a, b) => b.revision - a.revision)
      view.historyState = "ready"
    } catch (error) {
      if (!alive() || currentView !== view || view.historyRequest !== request) return
      view.historyState = "error"
      view.historyError = errorMessage(error, t("读取历史版本失败，请重试。", "Could not load version history. Try again."))
    }
    if (alive() && currentView === view && view.historyRequest === request) paintHistory(view)
  }

  const historyNote = note => make("li", { className: "claims-note-item claims-version-note" },
    make("div", { className: "claims-note-head" },
      badge(noteInfo(note.kind).label, noteInfo(note.kind).tone),
      formatTime(note.at) ? make("time", { className: "claims-note-time muted", text: formatTime(note.at) }) : null,
    ),
    make("p", { className: "claims-note-text", text: textOf(note.text) }),
  )

  const paintHistory = view => {
    if (!view?.historyContent || !alive() || currentView !== view) return
    const host = view.historyContent
    host.replaceChildren()
    if (view.historyState === "loading" || view.historyState === "idle") {
      host.append(make("p", { className: "muted claims-loading", attrs: { role: "status" }, text: t("正在读取历史版本…", "Loading version history…") }))
      return
    }
    if (view.historyState === "error") {
      host.append(make("div", { className: "notice bad claims-history-error", attrs: { role: "alert" } },
        make("p", { text: view.historyError || t("读取历史版本失败。", "Could not load version history.") }),
        make("button", {
          className: "quiet",
          props: { type: "button" },
          text: t("重试读取历史", "Retry history"),
          on: { click: () => void loadHistory(view) },
        }),
      ))
      return
    }
    const versions = Array.isArray(view.history) ? view.history : []
    if (!versions.length) {
      host.append(make("p", { className: "empty claims-history-empty", text: t("还没有可显示的历史版本。", "No version history to show.") }))
      return
    }
    const ordered = [...versions].sort((a, b) => a.revision - b.revision)
    const changes = new Map()
    ordered.forEach((rev, index) => changes.set(rev, describeChanges(rev, index ? ordered[index - 1] : null)))
    const currentCandidates = ordered.filter(rev => rev.revision === Number(view.claim?.revision))
    const currentVersion = currentCandidates.find(rev => rev.withdrawn === Boolean(view.claim?.withdrawn)) || currentCandidates[0] || null
    const list = make("ol", { className: "claims-history-list" })
    for (const rev of [...ordered].reverse()) {
      const isCurrent = rev === currentVersion
      const delta = changes.get(rev) || []
      const summaryLine = make("span", { className: "claims-version-line" },
        badge(`r${rev.revision}`),
        isCurrent ? badge(t("当前", "Current"), "ok") : null,
        rev.withdrawn ? badge(t("已撤回", "Withdrawn"), "warn") : null,
        rev.authorChecked ? badge(t("作者已标记核对", "Author marked checked")) : null,
        formatTime(rev.updatedAt) ? make("time", { className: "claims-version-time muted", text: formatTime(rev.updatedAt) }) : null,
        make("span", { className: "claims-version-summary", text: delta.length === 1 ? delta[0] : t(`共 ${delta.length} 处变更`, `${delta.length} changes`) }),
      )
      const body = make("div", { className: "claims-version-body" })
      const field = (label, value) => make("div", { className: "claims-version-field" },
        make("span", { className: "claims-version-label", text: label }),
        make("p", { className: `claims-version-text${trimText(value) ? "" : " muted"}`, text: trimText(value) || t("未填写", "Not provided") }),
      )
      body.append(
        field(t("结论正文", "Claim"), rev.claim),
        field(t("方法", "Method"), rev.method),
        field(t("局限与范围", "Limitations"), rev.limitations),
        make("div", { className: "claims-version-field" },
          make("span", { className: "claims-version-label", text: t("与上一保存版本相比", "Compared with the previous saved version") }),
          make("ul", { className: "claims-change-list" }, delta.map(item => make("li", { text: item }))),
        ),
      )
      const files = safeFiles(rev)
      if (files.length) {
        const fileList = make("ul", { className: "claims-version-files" })
        for (const file of files) {
          const filePath = textOf(file.path)
          fileList.append(make("li", { className: "claims-version-file" },
            make("div", { className: "claims-version-file-head" },
              make("code", { className: "claims-path", text: filePath }),
              badge(roleLabel(file.role)),
            ),
            trimText(file.locator) ? make("p", { className: "claims-version-locator", text: t("定位：", "Locator: ") + trimText(file.locator) }) : null,
            observationLine(file),
          ))
        }
        body.append(make("div", { className: "claims-version-field" },
          make("span", { className: "claims-version-label", text: t("该版证据快照", "Evidence snapshot in this version") }),
          fileList,
        ))
      } else {
        body.append(make("p", { className: "muted claims-version-empty", text: t("该版未登记证据。", "No evidence recorded in this version.") }))
      }
      const notes = safeNotes(rev)
      if (notes.length) {
        body.append(make("div", { className: "claims-version-field" },
          make("span", { className: "claims-version-label", text: t("该版记录、反证与作者标记", "Notes, counter-evidence and author marks in this version") }),
          make("ul", { className: "claims-note-list claims-version-notes" }, notes.map(historyNote)),
        ))
      }
      if (!(isCurrent && !rev.withdrawn)) {
        const restoreButton = make("button", {
          className: "claims-restore-btn",
          props: { type: "button" },
          attrs: { "data-claims-action": "restore", "data-claims-revision": String(rev.revision) },
          text: isCurrent && rev.withdrawn
            ? t("恢复结论", "Restore claim")
            : t(`恢复 r${rev.revision} 为新修订`, `Restore r${rev.revision} as a new revision`),
        })
        restoreButton.addEventListener("click", () => void restoreClaim(view.claim, rev.revision, restoreButton))
        body.append(make("div", { className: "claims-version-actions" }, restoreButton))
      }
      const details = make("details", { className: "claims-version" }, make("summary", {}, summaryLine), body)
      list.append(make("li", {}, details))
    }
    host.append(list)
  }

  const buildHistorySection = view => {
    const section = make("section", { className: "claims-section claims-history-section" })
    const reload = make("button", {
      className: "quiet claims-small-button",
      props: { type: "button" },
      attrs: { "data-claims-action": "history-reload" },
      text: t("重新读取", "Reload"),
      on: {
        click: () => {
          if (view.historyState === "loading") return
          void loadHistory(view)
        },
      },
    })
    const content = make("div", { className: "claims-history-content" })
    view.historyContent = content
    section.append(
      make("div", { className: "claims-section-head" },
        make("h4", { className: "claims-section-title", text: t("历史版本与变更", "Version history & changes") }),
        reload,
      ),
      make("p", {
        className: "claims-hint",
        text: t(
          "展开任一版本可查看当时的正文、方法、局限、证据快照、记录与变更。恢复会创建新修订：旧版不删除，但核对标记与作者检查不会继承；证据状态重置为未核对，缺件或不可读状态保留，需按需重新核对。",
          "Expand a version to inspect its text, method, limitations, evidence snapshot, notes and changes. Restoring creates a new revision: earlier versions stay, but checks and author marks are not inherited; evidence resets to unverified, while missing or unavailable states remain, so re-check as needed.",
        ),
      }),
      content,
    )
    return section
  }

  const buildNotesSection = (view, claim) => {
    const section = make("section", { className: "claims-section claims-notes-section" })
    const currentNotes = safeNotes(claim)
    const list = make("ul", { className: "claims-note-list" })
    if (!currentNotes.length) {
      list.append(make("li", { className: "claims-note-empty muted", text: t("当前修订还没有反证、适用限制或作者标记。", "This revision has no counter-evidence, scope limits or author marks yet.") }))
    } else {
      for (const note of currentNotes) list.append(historyNote(note))
    }
    const saved = ui.noteDrafts.get(claim.id)
    const noteDraft = {
      kind: NOTE_KINDS.includes(saved?.kind) ? saved.kind : "counter",
      text: textOf(saved?.text),
    }
    const placeholders = {
      counter: t("例如：重复分析得到相反结果，或发现与结论不一致的条件、来源…", "For example: a repeat gave the opposite result, or a source/condition conflicts with the claim…"),
      limit: t("例如：仅适用于该批样本，不能外推到其他对象或条件…", "For example: applies only to this batch, not to other objects or conditions…"),
      question: t("例如：尚未解释的异常值、缺失回执，或下一步如何核实…", "For example: an unexplained outlier, a missing receipt, or the next check…"),
      author: t("例如：作者已逐项核对方法、局限和文件；这不等于独立审查…", "For example: the author checked method, limitations and files; this is not an independent review…"),
    }
    const kindSelect = make("select", { props: { value: noteDraft.kind, disabled: claim.withdrawn }, attrs: { "data-claims-field": "note-kind" } },
      NOTE_KINDS.map(kind => make("option", { props: { value: kind }, text: noteInfo(kind).label })),
    )
    kindSelect.value = noteDraft.kind
    const textarea = make("textarea", {
      props: { rows: 2, value: noteDraft.text, placeholder: placeholders[noteDraft.kind], disabled: claim.withdrawn },
      attrs: { "data-claims-field": "note-text", "aria-label": t("记录内容", "Note text") },
    })
    const errorNode = make("p", { className: "claims-error", attrs: { role: "alert" }, props: { hidden: true } })
    const submit = make("button", {
      className: "claims-note-submit",
      props: { type: "submit", disabled: claim.withdrawn || !trimText(noteDraft.text) },
      attrs: { "data-claims-action": "note-add" },
      text: t("添加记录", "Add note"),
    })
    const form = make("form", { className: "claims-note-form", attrs: { novalidate: true } },
      make("div", { className: "claims-note-row" },
        make("label", { className: "claims-field" },
          make("span", { className: "claims-field-label", text: t("标记类型", "Note type") }),
          kindSelect,
        ),
        make("label", { className: "claims-field" },
          make("span", { className: "claims-field-label", text: t("记录内容", "Note text") }),
          textarea,
        ),
      ),
      errorNode,
      make("div", { className: "claims-form-actions" }, submit),
    )
    kindSelect.addEventListener("change", () => {
      noteDraft.kind = NOTE_KINDS.includes(kindSelect.value) ? kindSelect.value : "counter"
      textarea.placeholder = placeholders[noteDraft.kind]
      if (trimText(noteDraft.text)) ui.noteDrafts.set(claim.id, noteDraft)
      errorNode.hidden = true
      syncDirty()
    })
    textarea.addEventListener("input", () => {
      noteDraft.text = textarea.value
      if (trimText(noteDraft.text)) ui.noteDrafts.set(claim.id, noteDraft)
      else ui.noteDrafts.delete(claim.id)
      errorNode.hidden = true
      errorNode.textContent = ""
      submit.disabled = claim.withdrawn || !trimText(noteDraft.text) || busy.has(`write:note:${claim.id}`)
      syncDirty()
    })
    form.addEventListener("submit", async event => {
      event.preventDefault()
      if (claim.withdrawn) return
      const key = `write:note:${claim.id}`
      if (busy.has(key) || writeBusy()) return
      const text = trimText(noteDraft.text)
      if (!text) {
        errorNode.textContent = t("请先填写记录内容。", "Write the note first.")
        errorNode.hidden = false
        textarea.focus()
        return
      }
      const kind = NOTE_KINDS.includes(noteDraft.kind) ? noteDraft.kind : "counter"
      busy.add(key)
      submit.disabled = true
      submit.setAttribute("aria-busy", "true")
      submit.textContent = t("正在添加…", "Adding…")
      kindSelect.disabled = true
      textarea.disabled = true
      errorNode.hidden = true
      errorNode.textContent = ""
      let succeeded = false
      try {
        await api.call("ledger.note", { id: claim.id, kind, text })
        if (!alive()) return
        succeeded = true
        ui.noteDrafts.delete(claim.id)
        noteDraft.text = ""
        textarea.value = ""
        const message = t("已添加记录；旧版本仍保留。", "Note added; earlier versions are unchanged.")
        ui.flash = { tone: "success", text: message }
        paintFlash()
        try { api.toast?.(message) } catch {}
      } catch (error) {
        if (!alive()) return
        errorNode.textContent = errorMessage(error, t("添加记录失败，请重试。", "Could not add the note. Try again."))
        errorNode.hidden = false
      } finally {
        busy.delete(key)
        if (alive()) {
          submit.removeAttribute("aria-busy")
          submit.textContent = t("添加记录", "Add note")
          kindSelect.disabled = false
          textarea.disabled = false
          submit.disabled = claim.withdrawn || !trimText(noteDraft.text)
        }
      }
      if (succeeded && alive()) await refreshAfterWrite(claim.id)
    })
    section.append(
      make("div", { className: "claims-section-head" },
        make("h4", { className: "claims-section-title", text: t("核对记录、反证与作者标记", "Notes, counter-evidence and author marks") }),
        claim.authorChecked ? badge(t("作者已标记核对", "Author marked checked")) : badge(t("作者未标记核对", "Not author-marked")),
      ),
      make("p", {
        className: "claims-hint",
        text: t(
          "以下记录属于当前已保存的修订。作者标记只是作者自述，不等于独立审查；“已固定摘要”只表示保存时读取并记录了摘要，不是实时校验，也不证明结论为真。",
          "These records belong to the currently saved revision. An author mark is self-reported, not an independent review; “Digest pinned” only means a digest was read and recorded at save time. It is not a live check and does not prove the claim is true.",
        ),
      }),
      list,
      make("div", { className: "claims-note-compose" },
        make("p", { className: "claims-field-label", text: t("补充记录", "Add a note") }),
        claim.withdrawn
          ? make("p", { className: "claims-hint", text: t("已撤回的结论只读；请先恢复结论，再添加反证、限制或作者标记。", "A withdrawn claim is read-only. Restore it before adding counter-evidence, limits or author marks.") })
          : null,
        form,
      ),
    )
    return section
  }

  const buildMemorySection = (view, claim) => {
    const section = make("section", { className: "claims-section claims-memory-section" })
    const memoryError = make("p", { className: "claims-error", attrs: { role: "alert" }, props: { hidden: true } })
    const showMemoryError = message => {
      memoryError.textContent = message
      memoryError.hidden = !message
    }
    let memoryTextarea = null
    let adoptBtn = null
    const saved = ui.memoryDrafts.get(claim.id)
    const memDraft = { text: textOf(saved?.text) }
    if (trimText(memDraft.text)) ui.memoryDrafts.set(claim.id, memDraft)
    const rememberKey = `write:remember:${claim.id}`
    const updateAdoptState = () => {
      if (!adoptBtn || !memoryTextarea) return
      const locked = claim.withdrawn || busy.has(rememberKey)
      memoryTextarea.disabled = locked
      adoptBtn.disabled = locked || !trimText(memDraft.text)
      adoptBtn.setAttribute("aria-busy", busy.has(rememberKey) ? "true" : "false")
    }
    const fillMemoryDraft = text => {
      if (claim.withdrawn) return
      const value = textOf(text)
      memDraft.text = value
      if (trimText(value)) ui.memoryDrafts.set(claim.id, memDraft)
      else ui.memoryDrafts.delete(claim.id)
      if (memoryTextarea) {
        memoryTextarea.value = value
        memoryTextarea.disabled = false
        memoryTextarea.focus()
      }
      showMemoryError("")
      syncDirty()
      updateAdoptState()
    }
    const forgetMemory = async (memory, button) => {
      const memoryId = textOf(memory?.id)
      if (!memoryId) {
        showMemoryError(t("这条记忆缺少 ID，无法撤回。", "This memory has no ID, so it cannot be withdrawn."))
        return
      }
      if (writeBusy()) return
      const key = `write:forget:${memoryId}`
      if (busy.has(key)) return
      busy.add(key)
      const idleText = button.textContent
      button.disabled = true
      button.setAttribute("aria-busy", "true")
      button.textContent = t("正在撤回…", "Withdrawing…")
      showMemoryError("")
      let succeeded = false
      try {
        await api.call("ledger.forget", { id: memoryId })
        if (!alive()) return
        succeeded = true
        const message = t("已撤回这条项目记忆；它不会默认出现在后续。", "Project memory withdrawn; it is no longer used by default.")
        ui.flash = { tone: "success", text: message }
        paintFlash()
        try { api.toast?.(message) } catch {}
      } catch (error) {
        if (!alive()) return
        showMemoryError(errorMessage(error, t("撤回记忆失败，请重试。", "Could not withdraw the memory. Try again.")))
      } finally {
        busy.delete(key)
        if (alive()) {
          button.disabled = false
          button.removeAttribute("aria-busy")
          button.textContent = idleText
        }
      }
      if (succeeded && alive()) await refreshAfterWrite(claim.id)
    }
    const claimMemories = memories
      .filter(memory => memory.claimId === claim.id)
      .sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)) || (Number(b.revision) || 0) - (Number(a.revision) || 0))
    const memoryList = make("ul", { className: "claims-memory-list" })
    if (!claimMemories.length) {
      memoryList.append(make("li", { className: "claims-memory-empty muted", text: t("这条结论还没有被采纳为项目记忆。", "This claim has not been adopted as project memory.") }))
    } else {
      for (const memory of claimMemories) {
        const text = textOf(memory.text)
        const active = memory.active === true
        const revision = Number.isInteger(memory.revision) ? memory.revision : null
        const sameRevision = revision === claim.revision
        const usable = active && !claim.withdrawn && sameRevision
        let stateLabel
        let stateTone = ""
        let stateKey = "adopted"
        if (!active) {
          if (!claim.withdrawn && !sameRevision) {
            stateLabel = t(`旧版 r${revision ?? "?"} · 已失效`, `Older r${revision ?? "?"} · inactive`)
            stateTone = "warn"
            stateKey = "older"
          } else {
            stateLabel = t("已撤回", "Withdrawn")
            stateKey = "withdrawn"
          }
        } else if (claim.withdrawn) {
          stateLabel = t("结论已撤回", "Claim withdrawn")
          stateTone = "warn"
          stateKey = "claim-withdrawn"
        } else if (!sameRevision) {
          stateLabel = t(`基于旧版 r${revision ?? "?"}`, `From older r${revision ?? "?"}`)
          stateTone = "warn"
          stateKey = "older"
        } else {
          stateLabel = t("已采纳 · 当前有效", "Adopted · current")
          stateTone = "ok"
          stateKey = "active"
        }
        const actions = make("div", { className: "claims-memory-actions" })
        if (active) {
          const forgetBtn = make("button", {
            className: "danger claims-small-button",
            props: { type: "button" },
            attrs: { "data-claims-action": "memory-forget" },
            text: t("撤回记忆", "Withdraw memory"),
          })
          forgetBtn.addEventListener("click", () => void forgetMemory(memory, forgetBtn))
          actions.append(forgetBtn)
        }
        if (!usable && !claim.withdrawn) {
          const fillBtn = make("button", {
            className: "quiet claims-small-button",
            props: { type: "button" },
            attrs: { "data-claims-action": "memory-fill" },
            text: active ? t("按新版重新采纳…", "Re-adopt for this revision…") : t("重新采纳…", "Adopt again…"),
          })
          fillBtn.addEventListener("click", () => fillMemoryDraft(text))
          actions.append(fillBtn)
        }
        const item = make("li", {
          className: `claims-memory-item${usable ? " is-active" : ""}`,
          attrs: { "data-memory-id": memory.id === undefined ? "" : String(memory.id), "data-memory-state": stateKey },
        },
          make("div", { className: "claims-memory-meta" },
            badge(revision === null ? t("版本未标注", "Revision not set") : `r${revision}`),
            badge(stateLabel, stateTone),
          ),
          make("p", { className: "claims-memory-text", text }),
          actions.childNodes.length ? actions : null,
        )
        memoryList.append(item)
      }
    }
    const textareaLabel = make("span", { className: "claims-field-label", text: t("把这条结论的哪部分作为项目记忆？", "Which part of this claim should become project memory?") })
    memoryTextarea = make("textarea", {
      props: {
        rows: 2,
        value: memDraft.text,
        placeholder: t("用自己的话写下要保留的内容；只在你点击“显式采纳”后写入。", "Write the part you want to keep in your own words. It is saved only when you choose “Explicitly adopt”."),
        disabled: claim.withdrawn,
      },
      attrs: { "data-claims-field": "memory-text" },
    })
    adoptBtn = make("button", {
      className: "claims-adopt-btn",
      props: { type: "button" },
      attrs: { "data-claims-action": "memory-add" },
      text: t("显式采纳为项目记忆", "Explicitly adopt as project memory"),
    })
    memoryTextarea.addEventListener("input", () => {
      memDraft.text = memoryTextarea.value
      if (trimText(memDraft.text)) ui.memoryDrafts.set(claim.id, memDraft)
      else ui.memoryDrafts.delete(claim.id)
      showMemoryError("")
      syncDirty()
      updateAdoptState()
    })
    adoptBtn.addEventListener("click", async () => {
      if (busy.has(rememberKey) || writeBusy()) return
      if (claim.withdrawn) {
        showMemoryError(t("结论已撤回；请先恢复结论，再决定是否重新采纳记忆。", "This claim is withdrawn. Restore it before adopting memory again."))
        return
      }
      const text = trimText(memDraft.text)
      if (!text) {
        showMemoryError(t("请先写下要采纳的记忆内容。", "Write the memory text first."))
        memoryTextarea.focus()
        return
      }
      busy.add(rememberKey)
      showMemoryError("")
      updateAdoptState()
      adoptBtn.textContent = t("正在采纳…", "Adopting…")
      let succeeded = false
      try {
        await api.call("ledger.remember", { id: claim.id, text })
        if (!alive()) return
        succeeded = true
        ui.memoryDrafts.delete(claim.id)
        memDraft.text = ""
        memoryTextarea.value = ""
        const message = t("已显式采纳为项目记忆；新修订或撤回后需重新核对。", "Explicitly adopted as project memory; a new revision or withdrawal requires a fresh decision.")
        ui.flash = { tone: "success", text: message }
        paintFlash()
        try { api.toast?.(message) } catch {}
      } catch (error) {
        if (!alive()) return
        showMemoryError(errorMessage(error, t("采纳记忆失败，请重试。", "Could not adopt the memory. Try again.")))
      } finally {
        busy.delete(rememberKey)
        if (alive()) {
          adoptBtn.textContent = t("显式采纳为项目记忆", "Explicitly adopt as project memory")
          updateAdoptState()
        }
      }
      if (succeeded && alive()) await refreshAfterWrite(claim.id)
    })
    const composer = make("div", { className: "claims-memory-compose" },
      make("p", { className: "claims-field-label", text: t("显式采纳记忆", "Adopt memory explicitly") }),
      claim.withdrawn
        ? make("p", { className: "claims-hint claims-memory-locked", text: t("结论已撤回；先恢复结论，再决定是否重新采纳记忆。", "This claim is withdrawn. Restore it before deciding whether to adopt memory again.") })
        : null,
      make("label", { className: "claims-field" }, textareaLabel, memoryTextarea),
      make("div", { className: "claims-form-actions" }, adoptBtn),
      memoryError,
    )
    updateAdoptState()
    section.append(
      make("div", { className: "claims-section-head" },
        make("h4", { className: "claims-section-title", text: t("项目记忆", "Project memory") }),
      ),
      make("p", {
        className: "claims-hint",
        text: t(
          "只有你明确采纳、且结论有效并未撤回、版本匹配时，记忆才默认可用。新修订不会自动继承旧记忆；这里只保存本机项目记录，不调用模型。",
          "Memory is used by default only when you explicitly adopted it, the claim is active and not withdrawn, and the revision matches. New revisions do not inherit old memory. This is local project metadata; no model is called.",
        ),
      }),
      memoryList,
      composer,
    )
    return section
  }

  const adoptDraft = view => {
    const existing = view.claim
    ui.drafts.delete(view.key)
    const fresh = createEditorDraft(existing)
    ui.drafts.set(view.key, fresh)
    view.draft = fresh
    rebuildEditor(view)
    syncDirty()
    if (existing) setFlash("info", t(`已采用新版 r${existing.revision}，编辑器已载入当前保存内容。`, `Using r${existing.revision}; the editor now shows the latest saved content.`))
    else view.focusClaim?.()
  }

  const discardDraft = view => {
    const existing = view.claim
    ui.drafts.delete(view.key)
    const fresh = createEditorDraft(existing)
    ui.drafts.set(view.key, fresh)
    view.draft = fresh
    rebuildEditor(view)
    syncDirty()
    if (existing) view.focusClaim?.()
    else view.focusClaim?.()
  }

  const rebuildEditor = view => {
    if (!view?.editorHost || !alive()) return
    view.editorHost.replaceChildren(buildEditor(view))
  }

  const buildEditor = view => {
    const existing = view.claim
    const draft = view.draft
    const saveKey = `write:save:${view.key}`
    const highlightedPath = trimText(ui.focusEvidencePath)
    ui.focusEvidencePath = ""
    const root = make("div", { className: "claims-editor" })
    let saveBtn = null
    let discardBtn = null
    let statusText = null
    let saveError = null
    let conflictAdoptBtn = null
    let conflictSaveBtn = null
    let pathInput = null
    const readOnly = Boolean(existing?.withdrawn)
    const conflict = Boolean(!readOnly && existing && draft.dirty && draft.baseRevision !== existing.revision)
    const claimId = nextUid("claims-claim")
    const methodId = nextUid("claims-method")
    const limitsId = nextUid("claims-limitations")

    function showSaveError(message) {
      if (!saveError) return
      saveError.textContent = message
      saveError.hidden = !message
    }

    function markDraftEdited() {
      draft.dirty = true
      syncDirty()
      updateSaveState()
    }

    function updateSaveState() {
      if (!saveBtn || !discardBtn || !statusText) return
      const saving = busy.has(saveKey)
      saveBtn.disabled = readOnly || conflict || saving || !draft.dirty
      saveBtn.textContent = saving ? t("正在保存…", "Saving…") : existing ? t("保存为新修订", "Save as new revision") : t("保存结论", "Save claim")
      discardBtn.disabled = readOnly || saving || !draft.dirty
      if (conflictSaveBtn) {
        conflictSaveBtn.disabled = saving
        conflictSaveBtn.textContent = saving ? t("正在保存…", "Saving…") : t("用我的草稿创建新修订", "Create a new revision from my draft")
      }
      if (conflictAdoptBtn) conflictAdoptBtn.disabled = saving
      statusText.textContent = readOnly
        ? t("已撤回，只读；请先恢复结论。", "Withdrawn and read-only; restore the claim first.")
        : conflict
          ? t("记录有新版本，请选择如何处理草稿。", "A newer revision exists. Choose how to handle your draft.")
          : draft.dirty
            ? t("有未保存的草稿", "Unsaved draft")
            : t("已载入保存的版本", "Loaded from the saved revision")
    }

    const hint = readOnly
      ? t(
          `当前 r${existing.revision} 已撤回，只读。原文、证据与历史仍保留；请回到上方点击“恢复结论”，把当前内容恢复为新修订后再编辑、添加记录或采纳记忆。`,
          `r${existing.revision} is withdrawn and read-only. Its text, evidence and history are kept. Use “Restore claim” above to create a new revision before editing, adding notes or adopting memory.`,
        )
      : existing
      ? t(
          `当前保存的是 r${existing.revision}。修改正文、方法、局限或证据会保存为新修订；旧修订的摘要、观察和记录都会保留。`,
          `The saved revision is r${existing.revision}. Editing text, method, limitations or evidence creates a new revision; earlier digests, observations and notes are kept.`,
        )
      : t(
          "先写下结论、方法与局限，再添加证据和定位。保存前只改草稿，不读取文件；保存会生成第一条修订。",
          "Write the claim, method and limitations, then add evidence and its locator. The draft does not read files; saving creates the first revision.",
        )
    root.append(make("p", { className: "claims-hint claims-editor-hint", text: hint }))

    if (conflict) {
      conflictAdoptBtn = make("button", {
        className: "claims-conflict-adopt",
        props: { type: "button" },
        attrs: { "data-claims-action": "adopt-latest" },
        text: t("采用新版", "Use new revision"),
      })
      conflictSaveBtn = make("button", {
        className: "claims-conflict-save",
        props: { type: "button" },
        attrs: { "data-claims-action": "save-anyway" },
        text: t("用我的草稿创建新修订", "Create a new revision from my draft"),
      })
      conflictAdoptBtn.addEventListener("click", () => {
        if (busy.has(saveKey) || writeBusy()) return
        adoptDraft(view)
      })
      conflictSaveBtn.addEventListener("click", () => void saveDraft(true))
      root.append(make("div", { className: "notice warn claims-conflict", attrs: { role: "alert" } },
        make("p", {
          className: "claims-conflict-text",
          text: t(
            `记录已更新为 r${existing.revision}，你的草稿基于 r${draft.baseRevision ?? "?"}。不会自动覆盖任何一方：采用新版会用最新保存内容替换编辑草稿；另存则把你的草稿保存为新修订。`,
            `The record is now r${existing.revision}; your draft is based on r${draft.baseRevision ?? "?"}. Neither side is overwritten automatically: Use new revision loads the latest saved content, while saving the draft creates a new revision.`,
          ),
        }),
        make("div", { className: "claims-conflict-actions" }, conflictAdoptBtn, conflictSaveBtn),
      ))
    }

    const claimInput = make("textarea", {
      props: {
        id: claimId,
        rows: 4,
        value: draft.claim,
        placeholder: t("用一句可核对的话写下你的结论…", "State the claim in one checkable sentence…"),
      },
      attrs: { "data-claims-field": "claim", "aria-required": "true" },
    })
    claimInput.addEventListener("input", () => {
      draft.claim = claimInput.value
      showSaveError("")
      markDraftEdited()
    })
    const methodInput = make("textarea", {
      props: {
        id: methodId,
        rows: 3,
        value: draft.method,
        placeholder: t("说明依据、计算或分析步骤；未说明可留空…", "Explain the reasoning, calculation or steps; leave blank if not stated…"),
      },
      attrs: { "data-claims-field": "method" },
    })
    methodInput.addEventListener("input", () => {
      draft.method = methodInput.value
      showSaveError("")
      markDraftEdited()
    })
    const limitsInput = make("textarea", {
      props: {
        id: limitsId,
        rows: 3,
        value: draft.limitations,
        placeholder: t("写明样本、条件、适用范围与未知项；不要把未核实当成事实…", "State sample, conditions, scope and unknowns; do not present unverified points as facts…"),
      },
      attrs: { "data-claims-field": "limitations" },
    })
    limitsInput.addEventListener("input", () => {
      draft.limitations = limitsInput.value
      showSaveError("")
      markDraftEdited()
    })
    view.focusClaim = () => {
      if (alive() && claimInput.isConnected) claimInput.focus({ preventScroll: true })
    }
    const field = (labelText, control, required = false) => make("label", { className: "claims-field" },
      make("span", { className: "claims-field-label" },
        labelText,
        required ? make("span", { className: "claims-required", text: " *", attrs: { "aria-hidden": "true" } }) : null,
      ),
      control,
    )
    root.append(
      field(t("结论正文", "Claim"), claimInput, true),
      make("div", { className: "claims-field-grid" },
        field(t("方法", "Method"), methodInput),
        field(t("局限与范围", "Limitations & scope"), limitsInput),
      ),
    )

    const evidenceFieldset = make("fieldset", { className: "claims-evidence-fieldset" })
    const evidenceCount = make("span", { className: "claims-evidence-count muted" })
    const evidenceListHost = make("ul", { className: "claims-evidence-list" })
    const evidenceEmpty = make("p", { className: "claims-hint claims-evidence-empty", text: t("还没有证据。可以在下方填写路径，或使用“选择项目文件…”。", "No evidence yet. Enter a path below or use “Choose project file…”.") })
    evidenceFieldset.append(
      make("legend", { text: t("证据与定位", "Evidence and locator") }),
      make("div", { className: "claims-evidence-heading" },
        make("p", {
          className: "claims-hint",
          text: t(
            "每项证据由项目内相对路径、角色和定位组成。角色包括输入、脚本、输出、日志与来源；定位写清行、列、页、表或图的位置。保存新路径或勾选重新读取时会先请求确认，再计算 SHA-256 摘要；原文件不会改动。",
            "Each item has a project-relative path, a role and a locator. Roles are input, script, output, log and source; a locator names the row, column, page, table or figure. New paths or a checked re-read ask for confirmation before computing a SHA-256 digest; original files are not changed.",
          ),
        }),
        evidenceCount,
      ),
      evidenceEmpty,
      evidenceListHost,
    )

    const diagnosisText = file => {
      if (file.repin) return t("保存后会重新读取当前文件；旧修订仍保留原摘要与观察。", "The current file will be read again on save; earlier revisions keep their original digest and observation.")
      if (file.existing) return t("不重新读取文件；沿用该修订已记录的证据观察。", "The file is not re-read; the evidence observation recorded for this revision is kept.")
      return t("保存时会读取当前文件并固定摘要；请确认路径与定位。", "The current file will be read and its digest pinned on save; verify the path and locator.")
    }
    const addError = make("p", { className: "claims-error", attrs: { role: "alert" }, props: { hidden: true } })
    const showAddError = (message, tone = "error") => {
      addError.className = tone === "info" ? "claims-hint claims-evidence-selected" : "claims-error"
      addError.textContent = message
      addError.hidden = !message
    }
    const removeFile = index => {
      if (busy.has(saveKey)) return
      draft.files.splice(index, 1)
      markDraftEdited()
      renderEvidenceList()
      pathInput?.focus({ preventScroll: true })
    }
    const renderEvidenceList = () => {
      evidenceListHost.replaceChildren()
      evidenceCount.textContent = draft.files.length
        ? t(`草稿中共 ${draft.files.length} 项证据`, `${draft.files.length} evidence ${draft.files.length === 1 ? "item" : "items"} in draft`)
        : ""
      evidenceEmpty.hidden = draft.files.length > 0
      draft.files.forEach((file, index) => {
        const filePath = trimText(file.path) || t("（未填写路径）", "(No path)")
        const role = ROLE_VALUES.includes(file.role) || textOf(file.role) ? file.role : "input"
        const roleSelect = make("select", { attrs: { "aria-label": t(`证据角色：${filePath}`, `Evidence role: ${filePath}`) } }, roleOptions(role))
        roleSelect.value = ROLE_VALUES.includes(role) || Array.from(roleSelect.options).some(option => option.value === role) ? role : "input"
        const locatorInput = make("input", {
          props: { type: "text", value: textOf(file.locator), placeholder: t("例如 第 12–18 行、图 2、PDF 第 4 页", "e.g. rows 12–18, Figure 2, PDF page 4") },
          attrs: { "aria-label": t(`证据定位：${filePath}`, `Evidence locator: ${filePath}`), autocomplete: "off", spellcheck: "false" },
        })
        const repinInput = make("input", { props: { type: "checkbox", checked: Boolean(file.repin) }, attrs: { "data-claims-field": "evidence-repin" } })
        const repinNote = make("p", { className: "claims-hint claims-repin-note", text: diagnosisText(file) })
        const repinLabel = make("label", { className: "claims-check" }, repinInput, make("span", { text: file.existing ? t("保存时重新读取当前文件并记录新观察", "Re-read the current file on save and record a new observation") : t("保存时重新读取当前文件", "Re-read the current file on save") }))
        const row = make("li", { className: `claims-evidence-item${file.repin ? " is-repin" : ""}`, attrs: { "data-evidence-path": textOf(file.path) } })
        if (highlightedPath && trimText(file.path) === highlightedPath) row.classList.add("is-highlighted")
        const removeBtn = make("button", {
          className: "quiet claims-small-button claims-remove-btn",
          props: { type: "button" },
          attrs: { "data-claims-action": "evidence-remove", "aria-label": t(`从当前草稿移除证据 ${filePath}`, `Remove evidence ${filePath} from this draft`) },
          text: t("移除", "Remove"),
        })
        removeBtn.addEventListener("click", () => removeFile(index))
        roleSelect.addEventListener("change", () => {
          file.role = roleSelect.value
          showSaveError("")
          markDraftEdited()
        })
        locatorInput.addEventListener("input", () => {
          file.locator = locatorInput.value
          showSaveError("")
          markDraftEdited()
        })
        repinInput.addEventListener("change", () => {
          file.repin = repinInput.checked
          row.classList.toggle("is-repin", file.repin)
          repinNote.textContent = diagnosisText(file)
          showSaveError("")
          markDraftEdited()
        })
        const observation = file.observation
          ? observationLine(file.observation)
          : make("div", { className: "claims-observation" },
              statusBadge("unverified"),
              make("span", { className: "muted", text: t("保存前不读取文件；保存后固定当前摘要。", "Not read before save; the current digest will be pinned on save.") }),
            )
        row.append(
          make("div", { className: "claims-evidence-head" },
            make("code", { className: "claims-path", text: filePath }),
            removeBtn,
          ),
          make("div", { className: "claims-evidence-grid" },
            make("label", { className: "claims-field" },
              make("span", { className: "claims-field-label", text: t("角色", "Role") }),
              roleSelect,
            ),
            make("label", { className: "claims-field" },
              make("span", { className: "claims-field-label", text: t("定位", "Locator") }),
              locatorInput,
            ),
          ),
          repinLabel,
          repinNote,
          observation,
        )
        evidenceListHost.append(row)
      })
    }

    pathInput = make("input", {
      props: {
        type: "text",
        value: draft.evidenceDraft.path,
        placeholder: t("项目内相对路径，例如 data/sample.csv", "Project-relative path, e.g. data/sample.csv"),
        autocomplete: "off",
        spellcheck: false,
      },
      attrs: { "data-claims-field": "evidence-path" },
    })
    const addRole = make("select", {}, ROLE_VALUES.map(value => make("option", { props: { value }, text: roleLabel(value) })))
    addRole.value = ROLE_VALUES.includes(draft.evidenceDraft.role) ? draft.evidenceDraft.role : "input"
    const addLocator = make("input", {
      props: {
        type: "text",
        value: draft.evidenceDraft.locator,
        placeholder: t("行、页、表或图的位置（可选）", "Row, page, table or figure (optional)"),
        autocomplete: "off",
        spellcheck: false,
      },
      attrs: { "data-claims-field": "evidence-locator" },
    })
    const pickBtn = make("button", {
      className: "claims-pick-btn",
      props: { type: "button" },
      attrs: { "data-claims-action": "evidence-pick" },
      text: t("选择项目文件…", "Choose project file…"),
    })
    const addBtn = make("button", {
      className: "claims-add-btn",
      props: { type: "submit" },
      attrs: { "data-claims-action": "evidence-add" },
      text: t("添加到证据列表", "Add to evidence"),
    })
    const addForm = make("form", { className: "claims-add-evidence", attrs: { novalidate: true } },
      make("p", { className: "claims-field-label", text: t("添加证据到草稿", "Add evidence to draft") }),
      make("div", { className: "claims-add-grid" },
        make("label", { className: "claims-field claims-add-path" },
          make("span", { className: "claims-field-label", text: t("证据路径", "Evidence path") }),
          make("div", { className: "claims-path-control" }, pathInput, pickBtn),
        ),
        make("label", { className: "claims-field" },
          make("span", { className: "claims-field-label", text: t("角色", "Role") }),
          addRole,
        ),
        make("label", { className: "claims-field" },
          make("span", { className: "claims-field-label", text: t("定位", "Locator") }),
          addLocator,
        ),
        make("div", { className: "claims-add-actions" }, addBtn),
      ),
      addError,
    )
    pathInput.addEventListener("input", () => {
      draft.evidenceDraft.path = pathInput.value
      showAddError("")
      showSaveError("")
      markDraftEdited()
    })
    addRole.addEventListener("change", () => {
      draft.evidenceDraft.role = addRole.value
      showAddError("")
      markDraftEdited()
    })
    addLocator.addEventListener("input", () => {
      draft.evidenceDraft.locator = addLocator.value
      showAddError("")
      markDraftEdited()
    })
    pickBtn.addEventListener("click", async () => {
      const key = `pick:${view.key}`
      if (busy.has(key) || busy.has(saveKey)) return
      busy.add(key)
      const idleText = pickBtn.textContent
      pickBtn.disabled = true
      pickBtn.setAttribute("aria-busy", "true")
      pickBtn.textContent = t("正在选择…", "Choosing…")
      showAddError("")
      try {
        const picked = await api.call("core.pick", { title: t("选择证据文件", "Choose evidence file") })
        if (!alive()) return
        if (typeof picked === "string" && picked.trim()) {
          draft.evidenceDraft.path = picked.trim()
          pathInput.value = draft.evidenceDraft.path
          showSaveError("")
          markDraftEdited()
          addRole.focus()
        }
      } catch (error) {
        if (!alive()) return
        showAddError(errorMessage(error, t("无法选择文件，请重试或手动填写路径。", "Could not choose a file. Try again or enter the path manually.")))
      } finally {
        busy.delete(key)
        if (alive()) {
          pickBtn.disabled = false
          pickBtn.removeAttribute("aria-busy")
          pickBtn.textContent = idleText
        }
      }
    })
    addForm.addEventListener("submit", event => {
      event.preventDefault()
      if (busy.has(saveKey) || writeBusy()) return
      const filePath = trimText(pathInput.value)
      if (!filePath) {
        showAddError(t("请填写项目内证据路径，或使用“选择项目文件…”。", "Enter a project-relative evidence path, or use “Choose project file…”."))
        pathInput.focus()
        return
      }
      if (draft.files.some(file => trimText(file.path) === filePath)) {
        const existingRow = Array.from(evidenceListHost.querySelectorAll("[data-evidence-path]")).find(row => trimText(row.getAttribute("data-evidence-path")) === filePath)
        const message = t("该路径已在证据列表中，已选中原行；可直接调整角色、定位或勾选重新核对。", "This path is already in the evidence list. Its row is selected; adjust its role, locator or re-check option there.")
        showAddError(message, "info")
        if (existingRow) {
          for (const row of evidenceListHost.querySelectorAll(".claims-evidence-item.is-highlighted")) row.classList.remove("is-highlighted")
          existingRow.classList.add("is-highlighted")
          existingRow.scrollIntoView?.({ block: "nearest" })
          existingRow.querySelector("select, input, button")?.focus({ preventScroll: true })
        }
        return
      }
      const role = ROLE_VALUES.includes(addRole.value) ? addRole.value : "input"
      draft.files.push({
        path: filePath,
        role,
        locator: trimText(addLocator.value),
        repin: false,
        existing: false,
        observation: null,
      })
      draft.evidenceDraft = { path: "", role: "input", locator: "" }
      pathInput.value = ""
      addRole.value = "input"
      addLocator.value = ""
      showAddError("")
      evidenceEmpty.hidden = true
      markDraftEdited()
      renderEvidenceList()
      pathInput.focus()
    })
    evidenceFieldset.append(addForm)
    renderEvidenceList()
    root.append(evidenceFieldset)

    saveError = make("p", { className: "claims-error", attrs: { role: "alert" }, props: { hidden: true } })
    saveBtn = make("button", {
      className: "primary claims-save-btn",
      props: { type: "button", disabled: true },
      attrs: { "data-claims-action": "save" },
      text: existing ? t("保存为新修订", "Save as new revision") : t("保存结论", "Save claim"),
    })
    discardBtn = make("button", {
      className: "quiet claims-discard-btn",
      props: { type: "button", disabled: true },
      attrs: { "data-claims-action": "discard" },
      text: t("放弃草稿", "Discard draft"),
    })
    statusText = make("span", { className: "claims-save-status muted", attrs: { role: "status" } })
    const saveBar = make("div", { className: "claims-savebar" },
      statusText,
      make("div", { className: "claims-save-actions" }, discardBtn, saveBtn),
    )
    saveBtn.addEventListener("click", () => void saveDraft(false))
    discardBtn.addEventListener("click", () => {
      if (busy.has(saveKey) || writeBusy()) return
      discardDraft(view)
    })
    root.append(saveError, saveBar)

    const setEditorDisabled = disabled => {
      for (const node of root.querySelectorAll("input, textarea, select, button")) node.disabled = disabled
      if (!disabled) updateSaveState()
    }

    async function saveDraft(forceConflict) {
      if (readOnly || busy.has(saveKey) || writeBusy()) return
      if (conflict && !forceConflict) return
      const claimText = trimText(draft.claim)
      if (!claimText) {
        showSaveError(t("请先填写结论正文。", "Write the claim first."))
        claimInput.focus()
        return
      }
      const seen = new Set()
      const files = []
      for (const file of draft.files) {
        const filePath = trimText(file.path)
        if (!filePath) {
          showSaveError(t("证据列表里有空路径；请移除或补全后再保存。", "An evidence row has an empty path. Remove it or fill it in before saving."))
          return
        }
        if (seen.has(filePath)) {
          showSaveError(t(`证据路径重复：${filePath}。请只保留一条。`, `Duplicate evidence path: ${filePath}. Keep one.`))
          return
        }
        seen.add(filePath)
        const role = ROLE_VALUES.includes(file.role) ? file.role : "input"
        files.push({
          path: filePath,
          role,
          locator: trimText(file.locator),
          ...(file.expectedDigest ? {expectedDigest: file.expectedDigest} : {}),
          ...(file.repin ? { repin: true } : {}),
        })
      }
      const payload = {
        claim: claimText,
        method: trimText(draft.method),
        limitations: trimText(draft.limitations),
        files,
      }
      if (existing?.id) payload.id = existing.id
      busy.add(saveKey)
      showSaveError("")
      setEditorDisabled(true)
      saveBtn.setAttribute("aria-busy", "true")
      saveBtn.textContent = t("正在保存…", "Saving…")
      let succeeded = false
      try {
        const result = await api.call("ledger.saveClaim", payload)
        if (!alive()) return
        succeeded = true
        ui.drafts.delete(view.key)
        draft.dirty = false
        const savedId = result && typeof result.id === "string" && result.id ? result.id : existing?.id || ""
        if (savedId) {
          ui.selectedKey = savedId
          ui.pendingSelectKey = savedId
          ui.chooseNewest = false
        } else if (!existing) {
          ui.selectedKey = null
          ui.pendingSelectKey = null
          ui.chooseNewest = true
        }
        const message = existing
          ? t("已保存为新修订；旧版仍保留在历史中。", "Saved as a new revision; earlier versions remain in history.")
          : t("结论已保存。", "Claim saved.")
        ui.flash = { tone: "success", text: message }
        paintFlash()
        try { api.toast?.(message) } catch {}
      } catch (error) {
        if (!alive()) return
        showSaveError(errorMessage(error, t("保存失败，请检查输入后重试；草稿已保留。", "Save failed. Check the inputs and try again; your draft is kept.")))
      } finally {
        busy.delete(saveKey)
        if (alive()) {
          saveBtn.removeAttribute("aria-busy")
          setEditorDisabled(false)
          updateSaveState()
        }
      }
      if (succeeded && alive()) await refreshAfterWrite(ui.pendingSelectKey && typeof ui.pendingSelectKey === "string" ? ui.pendingSelectKey : null)
    }

    updateSaveState()
    if (readOnly) {
      for (const node of root.querySelectorAll("input, textarea, select, button")) node.disabled = true
    }
    return root
  }

  const paintDetail = view => {
    detailHost.replaceChildren()
    const existing = view.claim
    const actions = make("div", { className: "claims-detail-actions" })
    const reviewBtn = make("button", {
      className: "claims-review-open",
      props: { type: "button", disabled: !existing },
      attrs: {
        "data-claims-action": "review-open",
        title: existing
          ? t("只打开独立审查页，不会发起审查或调用模型。", "Only opens the independent review page; it does not start a review or call a model.")
          : t("先保存结论，再从独立审查页查看。", "Save the claim first, then open it from the independent review page."),
      },
      text: t("进入独立审查页…", "Open independent review…"),
    })
    if (existing) {
      reviewBtn.addEventListener("click", () => {
        ui.lastParamsKey = null
        ui.pendingSelectKey = null
        Promise.resolve(api.go("review", { id: existing.id })).catch(error => {
          setFlash("error", errorMessage(error, t("无法打开独立审查页，请重试。", "Could not open the independent review page. Try again.")))
        })
      })
      actions.append(reviewBtn)
      if (existing.withdrawn) {
        const restoreBtn = make("button", {
          className: "claims-restore-current",
          props: { type: "button" },
          attrs: { "data-claims-action": "restore-current" },
          text: t("恢复结论", "Restore claim"),
        })
        restoreBtn.addEventListener("click", () => {
          if (Number.isInteger(view.claim?.revision)) void restoreClaim(view.claim, view.claim.revision, restoreBtn)
        })
        actions.append(restoreBtn)
      } else {
        const withdrawBtn = make("button", {
          className: "danger claims-withdraw-current",
          props: { type: "button" },
          attrs: { "data-claims-action": "withdraw" },
          text: t("撤回结论", "Withdraw claim"),
        })
        withdrawBtn.addEventListener("click", () => void withdrawClaim(view.claim, withdrawBtn))
        actions.append(withdrawBtn)
      }
    } else {
      actions.append(reviewBtn)
    }
    const meta = make("div", { className: "claims-detail-meta" })
    if (existing) {
      meta.append(...[
        badge(`r${existing.revision}`),
        existing.withdrawn ? badge(t("已撤回", "Withdrawn"), "warn") : badge(t("有效", "Active")),
        existing.authorChecked ? badge(t("作者已标记核对", "Author marked checked")) : null,
        formatTime(existing.updatedAt) ? make("span", { className: "muted", text: t(`更新于 ${formatTime(existing.updatedAt)}`, `Updated ${formatTime(existing.updatedAt)}`) }) : null,
      ].filter(Boolean))
    } else {
      meta.append(make("span", { className: "muted", text: t("尚未保存为修订", "Not saved as a revision yet") }))
    }
    const header = make("header", { className: "claims-detail-head" },
      make("div", { className: "claims-detail-titlewrap" },
        make("h3", {
          className: "claims-detail-title",
          text: existing ? trimText(existing.claim) || t("（未填写正文）", "(No claim text)") : t("新建结论", "New claim"),
        }),
        meta,
      ),
      actions,
    )
    const reviewHint = make("p", {
      className: "claims-hint claims-review-hint",
      text: existing
        ? t(
            "“进入独立审查页…”只打开页面，不会发起审查、调用模型、上传材料或扩大权限；任何独立审查都需要你在审查页另行明确确认。",
            "“Open independent review…” only navigates to that page. It does not start a review, call a model, upload material or widen permissions; any independent review requires your separate explicit confirmation there.",
          )
        : t(
            "先保存结论形成修订，之后才可从独立审查页查看。进入审查页本身不会发起审查或调用模型。",
            "Save the claim as a revision first to make it available on the review page. Opening that page never starts a review or calls a model.",
          ),
    })
    const editorHost = make("div", { className: "claims-editor-slot" })
    view.editorHost = editorHost
    editorHost.append(buildEditor(view))
    const withdrawnNotice = existing?.withdrawn
      ? make("div", { className: "notice warn claims-withdrawn-notice", attrs: { role: "status" } },
          make("p", {
            text: t(
              "此结论已撤回，当前修订只读。恢复结论会从当前内容创建新修订：旧版和记录仍保留，文件核对标记不会继承，保存时请按需重新核对证据。",
              "This claim is withdrawn and its current revision is read-only. Restoring creates a new revision from the current content: earlier versions and notes stay, verification marks are not inherited, and evidence should be re-checked when needed.",
            ),
          }),
        )
      : null
    detailHost.append(header, reviewHint)
    if (withdrawnNotice) detailHost.append(withdrawnNotice)
    detailHost.append(editorHost)
    if (existing) {
      detailHost.append(buildNotesSection(view, existing), buildMemorySection(view, existing))
      detailHost.append(buildHistorySection(view))
      void loadHistory(view)
    } else {
      detailHost.append(make("p", {
        className: "claims-hint claims-after-save",
        text: t(
          "保存后，可继续添加反证、适用限制、待核实问题或作者标记，显式采纳项目记忆，并查看历史版本与变更。",
          "After saving, add counter-evidence, scope limits, open questions or author marks, explicitly adopt project memory, and inspect version history and changes.",
        ),
      }))
    }
  }

  const openDetail = key => {
    if (!alive()) return
    let target = key
    let existing = target === NEW_KEY ? null : claims.find(claim => claim.id === target) || null
    if (target !== NEW_KEY && !existing) {
      target = claims.find(claim => !claim.withdrawn)?.id || claims[0]?.id || NEW_KEY
      existing = target === NEW_KEY ? null : claims.find(claim => claim.id === target) || null
      ui.selectedKey = target
      updateListSelection()
    }
    let draft = ui.drafts.get(target)
    if (existing && draft && !draft.dirty && draft.baseRevision !== existing.revision) {
      ui.drafts.delete(target)
      draft = undefined
    }
    if (!draft) {
      draft = createEditorDraft(existing)
      ui.drafts.set(target, draft)
    }
    const view = {
      key: target,
      claim: existing,
      draft,
      history: [],
      historyState: "idle",
      historyError: "",
      historyRequest: 0,
      editorHost: null,
      historyContent: null,
      focusClaim: null,
    }
    currentView = view
    paintDetail(view)
  }

  paintFlash()
  updateTabs()
  paintRows()
  updateListSelection()
  openDetail(ui.selectedKey)
  syncDirty()

  return () => {
    disposed = true
    if (currentView) {
      currentView.historyRequest += 1
      currentView = null
    }
  }
}
