const SKILL_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/
const MAX_SKILL_BYTES = 512 * 1024

export async function render(root, ctx) {
  const doc = root.ownerDocument || document
  const L = (zh, en) => ctx.t(zh, en)
  const refs = {}
  let parseTimer = 0

  const state = {
    data: null,
    loading: true,
    loadSeq: 0,
    loadError: "",
    query: "",
    originFilter: "all",
    statusFilter: "all",
    feedback: null,
    view: null,
    detailSeq: 0,
    toggleBusy: new Set(),
    removeConfirm: "",
    removeBusy: "",
    restoreBusy: new Set(),
    editor: null,
    editLoadSeq: 0,
    importPath: "",
    importChoosing: false,
    importScanning: false,
    importApplying: false,
    importScanSeq: 0,
    importPreview: null,
    importSelected: new Set(),
    importReplace: false,
    importError: "",
    importResult: null,
    importPreviewRefs: null,
    installUrl: "",
    installBusy: false,
    installError: "",
    installResult: null,
  }

  function isRecord(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value)
  }

  function h(tag, props = {}, ...children) {
    const node = doc.createElement(tag)
    for (const [key, value] of Object.entries(props || {})) {
      if (value === null || value === undefined || value === false) continue
      if (key === "class") node.className = value
      else if (key === "text") node.textContent = String(value)
      else if (key.startsWith("on") && typeof value === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), value)
      } else if (
        key === "value" ||
        key === "checked" ||
        key === "disabled" ||
        key === "readOnly" ||
        key === "open" ||
        key === "hidden" ||
        key === "selected" ||
        key === "tabIndex" ||
        key === "indeterminate"
      ) {
        node[key] = value
      } else {
        node.setAttribute(key, value === true ? "" : String(value))
      }
    }
    const append = (child) => {
      if (child === null || child === undefined || child === false) return
      if (Array.isArray(child)) {
        for (const item of child) append(item)
        return
      }
      if (isRecord(child) && typeof child.nodeType === "number") node.append(child)
      else node.append(doc.createTextNode(String(child)))
    }
    for (const child of children) append(child)
    return node
  }

  function localized(value) {
    if (typeof value === "string") return value
    if (!isRecord(value)) return ""
    return ctx.zh ? value.zh ?? value.en ?? "" : value.en ?? value.zh ?? ""
  }

  function originLabel(origin) {
    if (origin === "default") return L("内置", "Built-in")
    if (origin === "user") return L("用户", "User")
    if (origin === "installed") return L("已安装", "Installed")
    if (origin === "project") return L("项目", "Project")
    return L("未知来源", "Unknown source")
  }

  function lockLabel(reason) {
    if (reason === "project") {
      return L(
        "此技能由当前项目设置停用，不能在这里启用。",
        "This skill is disabled by the current project and cannot be enabled here.",
      )
    }
    if (reason === "blocked") {
      return L(
        "此技能被目录策略阻止，不能在这里启用。",
        "This skill is blocked by the catalog policy and cannot be enabled here.",
      )
    }
    if (reason === "permission") {
      return L(
        "此技能的权限策略为拒绝，不能在这里启用。",
        "This skill is denied by the permission policy and cannot be enabled here.",
      )
    }
    return L("此技能当前不能在这里启用。", "This skill cannot be enabled here right now.")
  }

  function lockBadgeLabel(reason) {
    if (reason === "project") return L("项目锁定", "Project lock")
    if (reason === "blocked") return L("目录阻止", "Catalog block")
    if (reason === "permission") return L("权限拒绝", "Permission denied")
    return L("受限", "Restricted")
  }

  function issueLabel(code) {
    switch (code) {
      case "invalid_name":
        return L(
          "技能名无效：请使用 1–64 个英文字母、数字、连字符或下划线，且以字母或数字开头。",
          "Invalid skill name: use 1–64 letters, digits, hyphens, or underscores, starting with a letter or digit.",
        )
      case "name_mismatch":
        return L(
          "文档中的 name 与要保存的技能名不一致。",
          "The name in the document does not match the skill being saved.",
        )
      case "missing_frontmatter":
        return L(
          "缺少以 --- 包围的 YAML 前端信息。",
          "The YAML front matter delimited by --- is missing.",
        )
      case "missing_description":
        return L("缺少技能描述（description）。", "The skill description is missing.")
      case "empty_body":
        return L("SKILL.md 正文不能为空。", "The SKILL.md body cannot be empty.")
      case "duplicate_name":
        return L("扫描结果中有多个同名技能。", "Several scanned skills use the same name.")
      case "symlink":
        return L("不接受符号链接。", "Symbolic links are not accepted.")
      case "invalid_source":
        return L("来源路径无效。", "The source path is invalid.")
      case "invalid_encoding":
        return L("文件不是有效的 UTF-8 文本。", "The file is not valid UTF-8 text.")
      case "too_many_files":
        return L("伴生文件数量或目录层级超出限制。", "Companion files exceed the count or depth limit.")
      case "too_large":
        return L("文件过大，超出 512 KB 限制。", "The file is too large; the limit is 512 KB.")
      case "permission":
        return L("没有读取权限。", "Read permission was denied.")
      case "read_failed":
        return L("无法读取技能文件。", "The skill file could not be read.")
      case "unsafe":
        return L("内容未通过安全检查。", "The content did not pass the safety review.")
      case "invalid":
        return L("内容格式无效。", "The content format is invalid.")
      default:
        return failureText({ code })
    }
  }

  function failureText(result, fallbackCode = "unexpected") {
    const code = isRecord(result) && typeof result.code === "string" ? result.code : fallbackCode
    const detail =
      isRecord(result) && typeof result.detail === "string" && result.detail.trim()
        ? result.detail.trim().slice(0, 360)
        : ""
    const suffix = detail ? L(` 详情：${detail}`, ` Detail: ${detail}`) : ""
    switch (code) {
      case "config":
        return L(
          "应用配置或数据目录不可用。请重启应用；若仍失败，请检查目录权限。",
          "The app configuration or data folder is unavailable. Restart the app; if this persists, check folder permissions.",
        )
      case "unavailable":
        return L(
          "无法连接本地 OpenScience 服务。请确认工作区运行时已启动后重试。",
          "Could not reach the local OpenScience service. Confirm the workspace runtime is running, then retry.",
        )
      case "timeout":
        return L("操作超时，请稍后重试。", "The operation timed out. Try again shortly.")
      case "unauthorized":
        return L(
          "本地服务要求授权或有效登录，操作未执行。",
          "The local service requires authorization or a valid sign-in, so the action was not performed.",
        )
      case "forbidden":
        return L("操作被服务策略禁止。", "The action was forbidden by the service policy.")
      case "not_found":
        return L("未找到该技能，列表可能已变化，请刷新后重试。", "That skill was not found. Refresh the list and try again.")
      case "locked":
        return lockLabel(isRecord(result) ? result.reason : "")
      case "invalid_name":
        return issueLabel("invalid_name")
      case "name_taken": {
        const origin = originLabel(isRecord(result) ? result.origin : "")
        return L(
          `该名称已被${origin}技能占用，不能覆盖。请更换名称。`,
          `That name is already used by a ${origin.toLowerCase()} skill and cannot be overwritten here. Choose another name.`,
        )
      }
      case "name_mismatch":
        return issueLabel("name_mismatch")
      case "exists":
        return L(
          "同名技能已存在；确认覆盖后才能保存。",
          "A skill with that name already exists. Confirm overwrite before saving.",
        )
      case "conflict":
        return L(
          "目标技能已存在，请勾选允许替换后再导入。",
          "The target skill already exists. Allow replacement before importing.",
        )
      case "missing_frontmatter":
      case "missing_description":
      case "empty_body":
      case "duplicate_name":
      case "symlink":
      case "invalid_encoding":
      case "too_many_files":
      case "too_large":
      case "permission":
      case "read_failed":
      case "unsafe":
      case "invalid_source":
      case "invalid":
        return issueLabel(code) + suffix
      case "rejected":
        return L("上游服务拒绝了该技能文档。", "The upstream service rejected this skill document.") + suffix
      case "invalid_url":
        return L(
          "GitHub 地址无效。请填写 https://github.com/拥有者/仓库（可加 /tree/分支/子目录），或 gh:拥有者/仓库@分支/子目录。",
          "Invalid GitHub address. Use https://github.com/owner/repo (optionally /tree/ref/subdir) or gh:owner/repo@ref/subdir.",
        ) + suffix
      case "install_failed":
        return L(
          "从 GitHub 安装失败。请检查地址、网络和仓库是否包含可用技能。",
          "Installation from GitHub failed. Check the address, network, and whether the repository contains usable skills.",
        ) + suffix
      case "missing_path":
        return L("尚未选择或提供本地文件夹路径。", "No local folder path was chosen or provided.")
      case "not_directory":
        return L("所选路径不是文件夹。", "The chosen path is not a folder.")
      case "unreadable":
        return L("无法读取所选文件夹。请检查路径和权限。", "The chosen folder could not be read. Check the path and permissions.") + suffix
      case "disabled":
        return L(
          "该技能已停用，启用后才能读取正文。",
          "This skill is disabled. Enable it before reading its content.",
        )
      case "read_only":
        return L(
          "该技能是只读的，不能在这里移除。",
          "This skill is read-only and cannot be removed here.",
        )
      case "remove_failed":
        return L("移除技能失败，未完成的更改请刷新后核对。", "The skill could not be removed. Refresh and verify what changed.") + suffix
      case "write_failed":
        return L("写入技能文件失败，请检查磁盘空间和权限。", "Writing the skill file failed. Check disk space and permissions.") + suffix
      case "verify_failed":
        return L(
          "服务返回的启用状态与请求不一致，请刷新后核对。",
          "The service returned a different enabled state from the request. Refresh and verify.",
        )
      case "service_error":
        return L("本地服务返回错误，操作未完成。", "The local service returned an error and the action did not complete.") + suffix
      case "parse_failed":
        return L("校验 SKILL.md 失败，请稍后重试。", "Checking SKILL.md failed. Try again shortly.") + suffix
      case "list_failed":
        return L("读取技能列表失败。", "The skills list could not be loaded.") + suffix
      case "scan_failed":
        return L("扫描导入文件夹失败。", "Scanning the import folder failed.") + suffix
      case "import_failed":
        return L("导入技能失败。", "Importing skills failed.") + suffix
      case "folder_failed":
        return L("打开文件夹选择器失败。", "The folder picker could not be opened.") + suffix
      case "unexpected":
        return L("操作未完成，请重试。", "The operation did not complete. Please try again.") + suffix
      default:
        return L(`操作未完成（${code}）。`, `The operation did not complete (${code}).`) + suffix
    }
  }

  function errorText(error, fallbackCode = "unexpected") {
    const raw = error && typeof error.message === "string" ? error.message.trim().slice(0, 360) : ""
    return raw
      ? L(`请求失败：${raw}`, `Request failed: ${raw}`)
      : failureText({ code: fallbackCode })
  }

  function formatBytes(bytes) {
    const value = Number(bytes)
    if (!Number.isFinite(value) || value <= 0) return "0 B"
    if (value < 1024) return `${Math.round(value)} B`
    if (value < 1024 * 1024) {
      const kb = value / 1024
      return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`
    }
    return `${(value / (1024 * 1024)).toFixed(1)} MB`
  }

  function byteLength(text) {
    return new TextEncoder().encode(String(text || "")).length
  }

  function fileCount(count) {
    const value = Number(count) || 0
    return ctx.zh ? `${value} 个文件` : `${value} ${value === 1 ? "file" : "files"}`
  }

  function catalogBusy() {
    return (
      state.loading ||
      state.toggleBusy.size > 0 ||
      Boolean(state.removeBusy) ||
      state.restoreBusy.size > 0 ||
      state.importApplying ||
      state.installBusy ||
      Boolean(state.editor?.saving)
    )
  }

  function focusElement(id) {
    if (!id || !page.isConnected) return
    const target = doc.getElementById(id)
    if (target && typeof target.focus === "function") target.focus()
  }

  function captureListFocus() {
    const active = doc.activeElement
    if (!active || !refs.listHost?.contains(active)) return ""
    return active.id || ""
  }

  function setFeedback(tone, text) {
    state.feedback = text ? { tone, text } : null
    renderFeedback()
  }

  function renderFeedback() {
    const host = refs.feedbackHost
    if (!host) return
    host.replaceChildren()
    const feedback = state.feedback
    if (!feedback || !feedback.text) return
    const toneClass =
      feedback.tone === "error"
        ? "error"
        : feedback.tone === "warning"
          ? "warning"
          : feedback.tone === "success"
            ? "success"
            : ""
    host.append(
      h(
        "div",
        {
          class: `notice skills-feedback-note ${toneClass}`.trim(),
          role: feedback.tone === "error" ? "alert" : undefined,
        },
        h("p", { class: "skills-feedback-text", text: feedback.text }),
        h(
          "button",
          {
            type: "button",
            class: "link-button skills-dismiss",
            "aria-label": L("关闭反馈", "Dismiss message"),
            onclick: () => {
              state.feedback = null
              renderFeedback()
            },
          },
          L("关闭", "Dismiss"),
        ),
      ),
    )
  }

  function updateRefreshControls() {
    if (refs.refreshBtn) refs.refreshBtn.disabled = catalogBusy()
    if (refs.newSkillBtn) refs.newSkillBtn.disabled = Boolean(state.editor?.saving || state.editor?.loading)
  }

  function renderTemplates() {
    if (!refs.templateHost) return
    refs.templateHost.replaceChildren()
    if (!state.data) {
      if (refs.templateCount) refs.templateCount.textContent = ""
      const message = state.loading
        ? L("正在读取预置模板…", "Loading preset templates…")
        : L("模板列表暂不可用，请刷新重试。", "Templates are unavailable. Refresh to retry.")
      refs.templateHost.append(h("p", { class: "skills-tool-lead", text: message }))
      return
    }
    const templates = Array.isArray(state.data.templates) ? state.data.templates : []
    const missing = templates.filter((item) => !item.present).length
    if (refs.templateCount) {
      refs.templateCount.textContent = L(`${missing} 个可恢复`, `${missing} restorable`)
    }
    if (!templates.length) {
      refs.templateHost.append(
        h("p", { class: "skills-tool-lead", text: L("没有可用的预置模板。", "No preset templates are available.") }),
      )
      return
    }
    const list = h("div", { class: "skills-template-list" })
    for (const tpl of templates) {
      const name = typeof tpl.name === "string" ? tpl.name : ""
      const busy = state.restoreBusy.has(name)
      const status = tpl.present
        ? tpl.enabled
          ? L("已存在 · 已启用", "Present · enabled")
          : L("已存在 · 已停用", "Present · disabled")
        : L("未恢复", "Not restored")
      const actions = tpl.present
        ? null
        : h(
            "button",
            {
              type: "button",
              class: "skills-row-button",
              id: `skills-restore-${name}`,
              disabled: busy || state.loading,
              onclick: () => void restoreTemplate(tpl),
            },
            busy ? L("正在恢复…", "Restoring…") : L("恢复模板", "Restore template"),
          )
      list.append(
        h(
          "div",
          { class: "skills-template-item" },
          h(
            "div",
            { class: "skills-template-copy" },
            h(
              "div",
              { class: "skills-template-heading" },
              h("strong", { text: localized(tpl.label) || name }),
              h("span", { class: "skills-inline-code", text: name }),
            ),
            h("p", { class: "skills-template-summary", text: localized(tpl.summary) }),
            h(
              "span",
              { class: `skills-status-text ${tpl.present ? "is-present" : "is-missing"}` },
              status,
            ),
          ),
          actions,
        ),
      )
    }
    refs.templateHost.append(list)
  }

  function normalizedSearch(entry) {
    const pieces = [
      entry.name,
      entry.description,
      entry.summary,
      entry.category,
      ...(Array.isArray(entry.tags) ? entry.tags : []),
    ]
    if (entry.template) {
      pieces.push(
        localized(entry.template.label),
        entry.template.label?.zh,
        entry.template.label?.en,
        entry.template.summary?.zh,
        entry.template.summary?.en,
        ...(Array.isArray(entry.template.aliases) ? entry.template.aliases : []),
      )
    }
    return pieces.filter((piece) => typeof piece === "string").join(" ").toLocaleLowerCase()
  }

  function filteredSkills() {
    const skills = Array.isArray(state.data?.skills) ? state.data.skills : []
    const terms = state.query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
    const items = skills.filter((entry) => {
      if (state.originFilter !== "all" && entry.origin !== state.originFilter) return false
      if (state.statusFilter === "enabled" && entry.enabled !== true) return false
      if (state.statusFilter === "disabled" && entry.enabled === true) return false
      if (!terms.length) return true
      const haystack = normalizedSearch(entry)
      return terms.every((term) => haystack.includes(term))
    })
    return items.toSorted((left, right) => {
      const leftOrder = Number.isFinite(left.template?.order) ? left.template.order : 9999
      const rightOrder = Number.isFinite(right.template?.order) ? right.template.order : 9999
      if (leftOrder !== rightOrder) return leftOrder - rightOrder
      return String(left.name || "").localeCompare(String(right.name || ""), ctx.zh ? "zh-CN" : "en")
    })
  }

  function badge(text, tone = "neutral") {
    return h("span", { class: `skills-badge tone-${tone}`, text })
  }

  async function toggleSkill(entry, nextEnabled) {
    const name = entry.name
    if (!name || state.toggleBusy.has(name) || !entry.canToggle) return
    const previous = entry.enabled === true
    if (previous === nextEnabled) return
    state.toggleBusy.add(name)
    entry.enabled = nextEnabled
    updateRefreshControls()
    renderList(`skills-switch-${name}`)
    let result
    try {
      result = await ctx.invoke("skills.toggle", { name, enabled: nextEnabled })
    } catch (error) {
      result = { ok: false, detail: errorText(error) }
    }
    state.toggleBusy.delete(name)
    if (!isRecord(result) || result.ok !== true) {
      entry.enabled = previous
      const message = failureText(result)
      setFeedback("error", message)
      updateRefreshControls()
      renderList(`skills-switch-${name}`)
      return
    }
    entry.enabled = typeof result.enabled === "boolean" ? result.enabled : nextEnabled
    if (!entry.enabled) {
      entry.lockReason =
        entry.disabledBy === "project"
          ? "project"
          : entry.catalogStatus === "blocked"
            ? "blocked"
            : entry.permissionAction === "deny"
              ? "permission"
              : ""
    } else {
      entry.lockReason = ""
    }
    entry.canToggle = entry.enabled || !entry.lockReason
    const message = entry.enabled
      ? L(`已启用技能“${name}”。`, `Enabled skill “${name}”.`)
      : L(`已停用技能“${name}”。`, `Disabled skill “${name}”.`)
    setFeedback("success", message)
    ctx.notify(message)
    updateRefreshControls()
    renderTemplates()
    renderList(`skills-switch-${name}`)
    if (state.view?.name === name) void openDetails(entry, true, true)
  }

  async function openDetails(entry, force = false, background = false) {
    const name = entry.name
    if (!force && state.view?.kind === "detail" && state.view.name === name) {
      state.detailSeq += 1
      state.view = null
      renderList(`skills-details-${name}`)
      return
    }
    if (state.editor && !background) {
      setFeedback(
        "warning",
        L("请先保存或取消当前编辑，再打开其他技能。", "Save or cancel the current edit before opening another skill."),
      )
      focusElement("skills-editor-title")
      return
    }
    const seq = ++state.detailSeq
    state.detailSeq = seq
    state.view = { kind: "detail", name, loading: true, error: "", data: null }
    if (!background) renderList(`skills-detail-title-${name}`)
    let result
    try {
      result = await ctx.invoke("skills.content", { name })
    } catch (error) {
      result = { ok: false, detail: errorText(error) }
    }
    if (seq !== state.detailSeq || state.view?.name !== name) return
    if (isRecord(result) && result.ok === true) {
      state.view = { kind: "detail", name, loading: false, error: "", data: result }
    } else {
      state.view = { kind: "detail", name, loading: false, error: failureText(result), data: null }
    }
    const activeId = captureListFocus()
    renderList()
    if (activeId) focusElement(activeId)
  }

  function renderDetailPanel(entry) {
    const view = state.view
    if (!view || view.name !== entry.name) return null
    const headingId = `skills-detail-title-${entry.name}`
    const panel = h("section", {
      class: "skills-detail",
      id: `skills-detail-${entry.name}`,
      "aria-labelledby": headingId,
    })
    panel.append(
      h(
        "div",
        { class: "skills-detail-head" },
        h(
          "div",
          { class: "skills-detail-heading" },
          h("h3", { id: headingId, tabIndex: -1 }, L(`技能详情：${entry.name}`, `Skill details: ${entry.name}`)),
          h(
            "div",
            { class: "skills-badge-row" },
            badge(originLabel(entry.origin), entry.origin === "user" ? "accent" : "neutral"),
            badge(entry.enabled ? L("已启用", "Enabled") : L("已停用", "Disabled"), entry.enabled ? "ok" : "neutral"),
            entry.permissionAction === "deny" ? badge(L("权限拒绝", "Permission denied"), "danger") : null,
            entry.catalogStatus === "blocked" ? badge(L("目录已阻止", "Blocked"), "danger") : null,
            entry.lockReason && entry.canToggle === false
              ? badge(lockBadgeLabel(entry.lockReason), "warning")
              : null,
          ),
        ),
        h(
          "button",
          {
            type: "button",
            class: "ghost skills-row-button",
            onclick: () => void openDetails(entry),
          },
          L("收起详情", "Hide details"),
        ),
      ),
    )
    if (view.loading) {
      panel.append(
        h(
          "div",
          { class: "skills-inline-state", role: "status" },
          h("span", { class: "skills-spinner", "aria-hidden": "true" }),
          L("正在读取技能全文…", "Loading the full skill…"),
        ),
      )
      return panel
    }
    if (view.error) {
      panel.append(
        h(
          "div",
          { class: "skills-detail-error" },
          h("p", { class: "notice error", role: "alert", text: view.error }),
          h(
            "button",
            {
              type: "button",
              class: "skills-row-button",
              onclick: () => void openDetails(entry, true),
            },
            L("重试", "Retry"),
          ),
        ),
      )
      return panel
    }
    const data = view.data || {}
    const documentData = isRecord(data.document) ? data.document : {}
    const issues = Array.isArray(documentData.issues) ? documentData.issues : []
    const extraKeys = Array.isArray(documentData.extraKeys) ? documentData.extraKeys : []
    const tags = Array.isArray(documentData.tags) ? documentData.tags : Array.isArray(entry.tags) ? entry.tags : []
    const templateLabel = localized(entry.template?.label)
    const metaRows = [
      [L("来源", "Source"), originLabel(data.origin || entry.origin)],
      [L("状态", "Status"), entry.enabled ? L("已启用", "Enabled") : L("已停用", "Disabled")],
      [
        L("权限策略", "Permission"),
        entry.permissionAction === "deny"
          ? L("拒绝（deny）", "Deny (deny)")
          : entry.permissionAction === "allow"
            ? L("允许（allow）", "Allow (allow)")
            : entry.permissionAction || L("未知", "Unknown"),
      ],
      [
        L("目录状态", "Catalog"),
        entry.catalogStatus === "blocked"
          ? L("已阻止（blocked）", "Blocked (blocked)")
          : entry.catalogStatus || L("正常", "Normal"),
      ],
      [L("类别", "Category"), documentData.category || entry.category || L("未分类", "Uncategorized")],
      [L("标签", "Tags"), tags.length ? tags.join(ctx.zh ? "、" : ", ") : L("无", "None")],
    ]
    if (templateLabel) metaRows.push([L("模板", "Template"), templateLabel])
    metaRows.push([
      L("操作范围", "Controls"),
      [
        data.editable ? L("可编辑", "Editable") : L("只读", "Read-only"),
        data.removable ? L("可移除", "Removable") : L("不可移除", "Not removable"),
      ].join(ctx.zh ? " · " : " · "),
    ])
    const meta = h(
      "dl",
      { class: "skills-detail-meta" },
      metaRows.map(([term, value]) =>
        h("div", { class: "skills-meta-item" }, h("dt", { text: term }), h("dd", { text: value })),
      ),
    )
    panel.append(meta)
    if (documentData.description) {
      panel.append(
        h(
          "div",
          { class: "skills-detail-block" },
          h("h4", { text: L("描述", "Description") }),
          h("p", { class: "skills-detail-text", text: documentData.description }),
        ),
      )
    }
    if (documentData.summary && documentData.summary !== documentData.description) {
      panel.append(
        h(
          "div",
          { class: "skills-detail-block" },
          h("h4", { text: L("摘要", "Summary") }),
          h("p", { class: "skills-detail-text", text: documentData.summary }),
        ),
      )
    }
    if (issues.length) {
      panel.append(
        h(
          "div",
          { class: "notice warning skills-detail-issues", role: "status" },
          h("strong", { text: L("文档校验发现问题", "Document check found issues") }),
          h(
            "ul",
            {},
            [...new Set(issues)].map((code) => h("li", { text: issueLabel(code) })),
          ),
        ),
      )
    }
    if (extraKeys.length) {
      panel.append(
        h(
          "p",
          { class: "muted skills-small-note" },
          L(
            `自定义前端字段：${extraKeys.join("、")}。使用源码编辑可完整保留。`,
            `Custom front matter fields: ${extraKeys.join(", ")}. Use source editing to preserve them.`,
          ),
        ),
      )
    }
    const bodyText = documentData.parsed ? String(documentData.body || "") : ""
    if (bodyText.trim()) {
      panel.append(
        h(
          "div",
          { class: "skills-detail-block" },
          h("h4", { text: L("正文", "Body") }),
          h("pre", {
            class: "skills-doc-body",
            tabIndex: 0,
            "aria-label": L("技能正文", "Skill body"),
            text: bodyText,
          }),
        ),
      )
    }
    if (typeof data.content === "string") {
      panel.append(
        h(
          "details",
          { class: "skills-raw" },
          h("summary", { text: L("查看完整 SKILL.md", "View full SKILL.md") }),
          h("pre", { class: "skills-raw-pre", text: data.content }),
        ),
      )
    }
    const actions = h("div", { class: "skills-detail-actions" })
    if (data.editable === true) {
      actions.append(
        h(
          "button",
          {
            type: "button",
            class: "skills-row-button",
            onclick: () => void requestOpenEditor(entry),
          },
          L("编辑", "Edit"),
        ),
      )
    }
    if (data.removable === true) {
      actions.append(
        h(
          "button",
          {
            type: "button",
            class: "danger skills-row-button",
            onclick: () => requestRemove(entry),
          },
          L("移除", "Remove"),
        ),
      )
    }
    if (actions.childNodes.length) panel.append(actions)
    return panel
  }

  function requestRemove(entry) {
    if (state.editor) {
      setFeedback(
        "warning",
        L("请先保存或取消当前编辑，再移除技能。", "Save or cancel the current edit before removing a skill."),
      )
      focusElement("skills-editor-title")
      return
    }
    state.removeConfirm = entry.name
    renderList(`skills-confirm-title-${entry.name}`)
  }

  function renderRemoveConfirm(entry) {
    const busy = state.removeBusy === entry.name
    const name = entry.name
    const templateNote = entry.template
      ? L(
          "这是预置模板技能，移除后可在“模板与恢复”中恢复。",
          "This is a preset template skill and can be restored from “Templates & recovery”.",
        )
      : entry.origin === "installed"
        ? L("已安装技能及其安装目录将被移除，无法撤销。", "The installed skill and its installed folder will be removed. This cannot be undone.")
        : L("用户技能文件将被移除，无法撤销。", "The user skill files will be removed. This cannot be undone.")
    return h(
      "div",
      {
        class: "skills-confirm",
        id: `skills-confirm-${name}`,
        role: "group",
        "aria-labelledby": `skills-confirm-title-${name}`,
      },
      h(
        "div",
        { class: "skills-confirm-copy" },
        h("strong", { id: `skills-confirm-title-${name}`, tabIndex: -1 }, L(`移除技能“${name}”？`, `Remove skill “${name}”?`)),
        h("p", { text: templateNote }),
      ),
      h(
        "div",
        { class: "skills-confirm-actions" },
        h(
          "button",
          {
            type: "button",
            class: "skills-row-button",
            disabled: busy,
            onclick: () => {
              state.removeConfirm = ""
              renderList(`skills-remove-${name}`)
            },
          },
          L("取消", "Cancel"),
        ),
        h(
          "button",
          {
            type: "button",
            class: "danger skills-row-button",
            disabled: busy,
            onclick: () => void removeSkill(entry),
          },
          busy ? L("正在移除…", "Removing…") : L("确认移除", "Remove skill"),
        ),
      ),
    )
  }

  async function removeSkill(entry) {
    const name = entry.name
    if (state.removeBusy) return
    state.removeBusy = name
    updateRefreshControls()
    renderList(`skills-confirm-title-${name}`)
    let result
    try {
      result = await ctx.invoke("skills.remove", { name })
    } catch (error) {
      result = { ok: false, detail: errorText(error) }
    }
    if (!isRecord(result) || result.ok !== true) {
      state.removeBusy = ""
      setFeedback("error", failureText(result))
      updateRefreshControls()
      renderList(captureListFocus() || `skills-remove-${name}`)
      return
    }
    state.removeBusy = ""
    state.removeConfirm = ""
    if (state.view?.name === name) {
      state.detailSeq += 1
      state.view = null
    }
    if (state.data && Array.isArray(state.data.skills)) {
      state.data.skills = state.data.skills.filter((item) => item.name !== name)
    }
    const baseMessage = result.template
      ? L(
          `已移除模板技能“${name}”；可在“模板与恢复”中重新恢复。`,
          `Removed template skill “${name}”. You can restore it from “Templates & recovery”.`,
        )
      : L(`已移除技能“${name}”。`, `Removed skill “${name}”.`)
    const message =
      result.warning === "reload_failed"
        ? baseMessage +
          L(
            " 本地服务重新加载失败，请刷新列表或重启应用。",
            " The local service failed to reload; refresh the list or restart the app.",
          )
        : baseMessage
    setFeedback(result.warning === "reload_failed" ? "warning" : "success", message)
    ctx.notify(message)
    updateRefreshControls()
    renderList()
    renderTemplates()
    await loadSkills({ quiet: true })
    focusElement("skills-feedback")
  }

  async function restoreTemplate(tpl) {
    const name = tpl.name
    if (!name || state.restoreBusy.has(name)) return
    state.restoreBusy.add(name)
    updateRefreshControls()
    renderTemplates()
    let result
    try {
      result = await ctx.invoke("skills.restoreTemplate", { name })
    } catch (error) {
      result = { ok: false, detail: errorText(error) }
    }
    state.restoreBusy.delete(name)
    if (!isRecord(result) || result.ok !== true) {
      const message = failureText(result)
      setFeedback("error", message)
      ctx.notify(message)
      updateRefreshControls()
      renderTemplates()
      if (result?.code === "exists") await loadSkills({ quiet: true })
      focusElement("skills-feedback")
      return
    }
    const baseMessage = L(`已恢复模板技能“${name}”。`, `Restored template skill “${name}”.`)
    const message =
      result.warning === "reload_failed"
        ? baseMessage +
          L(
            " 本地服务重新加载失败，请刷新技能列表或重启应用。",
            " The local service failed to reload; refresh the skill list or restart the app.",
          )
        : baseMessage
    setFeedback(result.warning === "reload_failed" ? "warning" : "success", message)
    ctx.notify(message)
    updateRefreshControls()
    await loadSkills({ quiet: true })
    renderTemplates()
    focusElement("skills-feedback")
  }

  function serializeFields(editor) {
    const fields = editor.fields || {}
    const name = String(fields.name ?? "").trim()
    const description = String(fields.description ?? "").trim()
    const summary = String(fields.summary ?? "").trim()
    const category = String(fields.category ?? "").trim()
    const tags = []
    for (const item of String(fields.tagsText ?? "").split(/[,，\n]/)) {
      if (typeof item !== "string") continue
      const tag = item.trim().replace(/\s+/g, " ").slice(0, 48)
      if (tag && !tags.includes(tag)) tags.push(tag)
      if (tags.length >= 24) break
    }
    const body = String(editor.body ?? "").replace(/^\n+/, "").replace(/\s+$/, "")
    const lines = ["---", `name: ${JSON.stringify(name)}`, `description: ${JSON.stringify(description)}`]
    if (summary) lines.push(`summary: ${JSON.stringify(summary)}`)
    if (category) lines.push(`category: ${JSON.stringify(category)}`)
    if (tags.length) lines.push(`tags: [${tags.map((tag) => JSON.stringify(tag)).join(", ")}]`)
    lines.push("---", "", body, "")
    return lines.join("\n")
  }

  function editorContent(editor) {
    if (!editor) return ""
    return editor.sourceMode === "source" ? String(editor.raw ?? "") : serializeFields(editor)
  }

  function requestOpenCreate() {
    if (state.editor) {
      setFeedback(
        "warning",
        L("请先保存或取消当前编辑，再新建技能。", "Save or cancel the current edit before creating another skill."),
      )
      focusElement("skills-editor-title")
      return
    }
    state.editLoadSeq += 1
    clearTimeout(parseTimer)
    state.view = null
    state.removeConfirm = ""
    state.editor = {
      mode: "create",
      originalName: "",
      loading: false,
      loadError: "",
      sourceMode: "fields",
      fields: { name: "", description: "", summary: "", category: "", tagsText: "" },
      body: "",
      raw: "",
      doc: null,
      parseLoading: false,
      parseError: "",
      parseToken: 0,
      previewOpen: false,
      nameTouched: false,
      dropWarning: "",
      saving: false,
      error: "",
      conflict: false,
    }
    renderList()
    renderEditor("skills-editor-name")
    updateRefreshControls()
  }

  async function requestOpenEditor(entry) {
    if (state.editor) {
      setFeedback(
        "warning",
        L("请先保存或取消当前编辑，再切换到其他技能。", "Save or cancel the current edit before switching skills."),
      )
      focusElement("skills-editor-title")
      return
    }
    clearTimeout(parseTimer)
    const name = entry.name
    const seq = ++state.editLoadSeq
    state.view = null
    state.removeConfirm = ""
    state.editor = {
      mode: "edit",
      originalName: name,
      loading: true,
      loadError: "",
      sourceMode: "fields",
      fields: { name, description: "", summary: "", category: "", tagsText: "" },
      body: "",
      raw: "",
      doc: null,
      parseLoading: false,
      parseError: "",
      parseToken: 0,
      previewOpen: false,
      nameTouched: true,
      dropWarning: "",
      saving: false,
      error: "",
      conflict: false,
    }
    renderList()
    renderEditor("skills-editor-title")
    updateRefreshControls()
    let result
    try {
      result = await ctx.invoke("skills.content", { name })
    } catch (error) {
      result = { ok: false, detail: errorText(error) }
    }
    if (seq !== state.editLoadSeq || state.editor?.originalName !== name) return
    const editor = state.editor
    if (!isRecord(result) || result.ok !== true || result.editable !== true) {
      editor.loading = false
      editor.loadError =
        isRecord(result) && result.ok === true
          ? L("该技能不可编辑。", "This skill is read-only.")
          : failureText(result)
      renderEditor("skills-editor-title")
      updateRefreshControls()
      return
    }
    const documentData = isRecord(result.document) ? result.document : {}
    editor.loading = false
    editor.raw = typeof result.content === "string" ? result.content : ""
    editor.fields = {
      name: typeof documentData.name === "string" ? documentData.name : name,
      description: typeof documentData.description === "string" ? documentData.description : "",
      summary: typeof documentData.summary === "string" ? documentData.summary : "",
      category: typeof documentData.category === "string" ? documentData.category : "",
      tagsText: Array.isArray(documentData.tags) ? documentData.tags.join(", ") : "",
    }
    editor.body = documentData.parsed ? String(documentData.body || "") : ""
    editor.doc = documentData.parsed ? documentData : null
    editor.parseError = documentData.parsed ? "" : failureText({ code: documentData.issues?.[0] || "missing_frontmatter" })
    const extraKeys = Array.isArray(documentData.extraKeys) ? documentData.extraKeys : []
    editor.sourceMode = !documentData.parsed || extraKeys.length ? "source" : "fields"
    renderEditor("skills-editor-name")
    updateRefreshControls()
  }

  function updateEditorNameHint() {
    const editor = state.editor
    if (!editor || !refs.editorNameError) return
    const value = String(editor.fields?.name ?? "").trim()
    let message = ""
    if (editor.nameTouched) {
      if (!value) message = L("请输入技能名。", "Enter a skill name.")
      else if (!SKILL_NAME.test(value)) {
        message = L(
          "请使用 1–64 个英文字母、数字、连字符或下划线，且以字母或数字开头。",
          "Use 1–64 letters, digits, hyphens, or underscores, starting with a letter or digit.",
        )
      } else {
        const occupied = state.data?.skills?.find((item) => item.name === value && item.origin !== "user")
        if (occupied) {
          message = L(
            `该名称已被${originLabel(occupied.origin)}技能占用。`,
            `That name is already used by a ${originLabel(occupied.origin).toLowerCase()} skill.`,
          )
        }
      }
    }
    refs.editorNameError.textContent = message
    refs.editorNameError.hidden = !message
    const input = doc.getElementById("skills-editor-name")
    if (input) input.setAttribute("aria-invalid", message ? "true" : "false")
  }

  function clearEditorError() {
    const editor = state.editor
    if (!editor) return
    editor.error = ""
    const node = doc.getElementById("skills-editor-error")
    if (node) {
      node.hidden = true
      node.textContent = ""
    }
  }

  function renderEditorPreview() {
    const host = refs.editorPreviewHost
    const editor = state.editor
    if (!host || !editor) return
    host.replaceChildren()
    const content = editorContent(editor)
    const size = byteLength(content)
    const sizeText = `${formatBytes(size)} / ${formatBytes(MAX_SKILL_BYTES)}`
    const statusRow = h("div", { class: "skills-parse-row" })
    let statusTone = "neutral"
    let statusText = L("尚未校验", "Not checked yet")
    if (editor.parseLoading) {
      statusTone = "progress"
      statusText = L("正在校验…", "Checking…")
    } else if (editor.parseError) {
      statusTone = "danger"
      statusText = L("无法解析", "Cannot parse")
    } else if (editor.doc) {
      const issues = Array.isArray(editor.doc.issues) ? editor.doc.issues : []
      if (editor.doc.parsed === false || issues.length) {
        statusTone = "warn"
        statusText = L(`需要修正 ${new Set(issues.length ? issues : [editor.doc.code]).size} 项`, "Needs fixes")
      } else {
        statusTone = "ok"
        statusText = L("校验通过", "Ready")
      }
    }
    statusRow.append(
      h("span", { class: `skills-badge tone-${statusTone}`, text: statusText }),
      h("span", { class: "skills-metric", text: sizeText }),
    )
    host.append(statusRow)
    if (editor.parseError) {
      host.append(h("p", { class: "notice error", role: "alert", text: editor.parseError }))
    } else if (editor.doc) {
      const issues = [];
      if (editor.doc.parsed === false) issues.push(editor.doc.code || "missing_frontmatter")
      else if (Array.isArray(editor.doc.issues)) issues.push(...editor.doc.issues)
      const uniqueIssues = [...new Set(issues.filter(Boolean))]
      if (uniqueIssues.length) {
        host.append(
          h(
            "div",
            { class: "skills-parse-issues", role: "status" },
            h("strong", { text: L("需要修正：", "Needs attention:") }),
            h(
              "ul",
              {},
              uniqueIssues.map((code) => h("li", { text: issueLabel(code) })),
            ),
          ),
        )
      } else {
        const parsedSummary = [
          editor.doc.name ? L(`名称：${editor.doc.name}`, `Name: ${editor.doc.name}`) : "",
          editor.doc.description ? L("已填写描述", "Description present") : "",
          editor.doc.body?.trim() ? L("正文非空", "Body present") : "",
        ].filter(Boolean)
        if (parsedSummary.length) {
          host.append(h("p", { class: "skills-parse-ok", text: parsedSummary.join(ctx.zh ? " · " : " · ") }))
        }
      }
      if (Array.isArray(editor.doc.extraKeys) && editor.doc.extraKeys.length) {
        host.append(
          h(
            "p",
            { class: "muted skills-small-note" },
            L(
              `自定义前端字段：${editor.doc.extraKeys.join("、")}`,
              `Custom front matter fields: ${editor.doc.extraKeys.join(", ")}`,
            ),
          ),
        )
      }
    } else if (!editor.parseLoading && editor.mode === "create") {
      host.append(
        h(
          "p",
          { class: "muted skills-small-note" },
          L(
            "开始填写后，将在此显示字段校验与 SKILL.md 预览。",
            "Start typing to see field validation and a SKILL.md preview here.",
          ),
        ),
      )
    }
    if (content.trim() || editor.mode === "edit") {
      host.append(
        h(
          "details",
          {
            class: "skills-preview-raw",
            open: editor.previewOpen === true,
            ontoggle: (event) => {
              if (state.editor) state.editor.previewOpen = Boolean(event.currentTarget.open)
            },
          },
          h("summary", { text: L("SKILL.md 预览", "SKILL.md preview") }),
          h("pre", {
            class: "skills-source-preview",
            tabIndex: 0,
            "aria-label": L("SKILL.md 预览", "SKILL.md preview"),
            text: content,
          }),
        ),
      )
    }
    updateEditorNameHint()
  }

  function runParse(editor, token, content) {
    return ctx
      .invoke("skills.parse", { content })
      .then((result) => {
        if (state.editor !== editor || editor.parseToken !== token) return
        editor.parseLoading = false
        if (isRecord(result) && result.ok === true && isRecord(result.document)) {
          editor.doc = result.document
          editor.parseError = ""
        } else {
          editor.doc = null
          editor.parseError = failureText(result, "parse_failed")
        }
        renderEditorPreview()
      })
      .catch((error) => {
        if (state.editor !== editor || editor.parseToken !== token) return
        editor.parseLoading = false
        editor.doc = null
        editor.parseError = errorText(error, "parse_failed")
        renderEditorPreview()
      })
  }

  function scheduleParse(delay = 260) {
    const editor = state.editor
    if (!editor || editor.loading || editor.saving) return
    window.clearTimeout(parseTimer)
    const token = ++editor.parseToken
    editor.parseLoading = true
    editor.parseError = ""
    const content = editorContent(editor)
    renderEditorPreview()
    if (delay <= 0) {
      void runParse(editor, token, content)
      return
    }
    parseTimer = window.setTimeout(() => {
      if (state.editor !== editor || editor.parseToken !== token) return
      void runParse(editor, token, content)
    }, delay)
  }

  function editorFieldInput(key, value) {
    const editor = state.editor
    if (!editor || editor.sourceMode !== "fields") return
    clearEditorError()
    editor.fields[key] = value
    if (key === "name") {
      editor.nameTouched = true
      updateEditorNameHint()
    }
    scheduleParse()
  }

  function switchEditorMode(target) {
    const editor = state.editor
    if (!editor || editor.loading || editor.saving || editor.sourceMode === target) return
    if (target === "source") {
      editor.raw = editorContent(editor)
      editor.sourceMode = "source"
      editor.dropWarning = ""
      editor.error = ""
      renderEditor("skills-editor-raw")
      scheduleParse(0)
      return
    }
    const raw = editor.raw
    const token = ++editor.parseToken
    editor.parseLoading = true
    renderEditorPreview()
    ctx
      .invoke("skills.parse", { content: raw })
      .then((result) => {
        if (state.editor !== editor || editor.parseToken !== token) return
        editor.parseLoading = false
        const documentData = isRecord(result) && result.ok === true && isRecord(result.document) ? result.document : null
        if (!documentData || documentData.parsed !== true) {
          editor.parseError = documentData
            ? failureText({ code: documentData.code || documentData.issues?.[0] || "missing_frontmatter" })
            : failureText(result, "parse_failed")
          editor.doc = documentData
          editor.error = L(
            "当前源码还不能转换为表单，请先补全 YAML 前端，或继续使用源码编辑。",
            "The current source cannot be converted to the form yet. Complete the YAML front matter or keep editing the source.",
          )
          renderEditor("skills-editor-raw")
          return
        }
        const extraKeys = Array.isArray(documentData.extraKeys) ? documentData.extraKeys : []
        if (extraKeys.length) {
          editor.doc = documentData
          editor.parseError = ""
          editor.dropWarning = ""
          editor.error = L(
            `源码包含自定义前端字段：${extraKeys.join("、")}。表单模式无法完整保留这些字段，请继续使用源码编辑。`,
            `The source contains custom front matter fields: ${extraKeys.join(", ")}. Form mode cannot preserve them, so continue editing the source.`,
          )
          renderEditor("skills-editor-raw")
          return
        }
        editor.fields = {
          name: typeof documentData.name === "string" ? documentData.name : "",
          description: typeof documentData.description === "string" ? documentData.description : "",
          summary: typeof documentData.summary === "string" ? documentData.summary : "",
          category: typeof documentData.category === "string" ? documentData.category : "",
          tagsText: Array.isArray(documentData.tags) ? documentData.tags.join(", ") : "",
        }
        editor.body = String(documentData.body || "")
        editor.sourceMode = "fields"
        editor.doc = documentData
        editor.parseError = ""
        editor.dropWarning = ""
        renderEditor("skills-editor-name")
        scheduleParse(0)
      })
      .catch((error) => {
        if (state.editor !== editor || editor.parseToken !== token) return
        editor.parseLoading = false
        editor.parseError = errorText(error, "parse_failed")
        renderEditor("skills-editor-raw")
      })
  }

  function fieldRow(label, control, options = {}) {
    const { wide = false, hint = "", helper = null } = options
    return h(
      "div",
      { class: `field${wide ? " skills-field-wide" : ""}` },
      label,
      control,
      hint ? h("span", { class: "skills-field-hint", text: hint }) : null,
      helper || null,
    )
  }

  function renderEditor(focusId) {
    const host = refs.editorHost
    if (!host) return
    host.replaceChildren()
    refs.editorNameError = null
    refs.editorPreviewHost = null
    const editor = state.editor
    if (!editor) return
    const headingId = "skills-editor-title"
    const title =
      editor.mode === "create"
        ? L("新建技能", "New skill")
        : L(`编辑技能：${editor.originalName}`, `Edit skill: ${editor.originalName}`)
    const section = h("section", {
      class: "skills-editor",
      role: "region",
      "aria-labelledby": headingId,
    })
    section.append(
      h(
        "div",
        { class: "skills-editor-head" },
        h(
          "div",
          { class: "skills-editor-copy" },
          h("h2", { id: headingId, tabIndex: -1, text: title }),
          h(
            "p",
            { class: "skills-editor-lead" },
            editor.mode === "create"
              ? L(
                  "填写字段后会生成 SKILL.md；保存前先校验名称、描述和非空正文。",
                  "Fields are compiled into SKILL.md and checked for a valid name, description, and non-empty body before saving.",
                )
              : L(
                  "保存会更新用户技能目录中的 SKILL.md。",
                  "Saving updates SKILL.md in the user skills folder.",
                ),
          ),
        ),
        h(
          "button",
          {
            type: "button",
            class: "ghost skills-row-button",
            id: "skills-editor-close",
            disabled: editor.saving,
            onclick: closeEditor,
          },
          L("取消", "Cancel"),
        ),
      ),
    )
    if (editor.loading) {
      section.append(
        h(
          "div",
          { class: "skills-state skills-state-compact", role: "status" },
          h("span", { class: "skills-spinner", "aria-hidden": "true" }),
          L("正在读取可编辑的技能源码…", "Loading the editable skill source…"),
        ),
      )
      host.append(section)
      if (focusId) focusElement(focusId)
      return
    }
    if (editor.loadError) {
      section.append(
        h(
          "div",
          { class: "skills-editor-error" },
          h("p", { class: "notice error", role: "alert", text: editor.loadError }),
          h(
            "div",
            { class: "skills-editor-actions skills-editor-actions-start" },
            h(
              "button",
              {
                type: "button",
                class: "skills-row-button",
                onclick: () => void retryEditorLoad(),
              },
              L("重试", "Retry"),
            ),
            h("button", { type: "button", class: "skills-row-button", onclick: closeEditor }, L("关闭", "Close")),
          ),
        ),
      )
      host.append(section)
      if (focusId) focusElement(focusId)
      return
    }

    const tabs = h(
      "div",
      { class: "skills-mode-tabs", role: "group", "aria-label": L("编辑模式", "Editing mode") },
      h(
        "button",
        {
          type: "button",
          class: "skills-mode-tab",
          id: "skills-editor-mode-fields",
          "aria-pressed": editor.sourceMode === "fields" ? "true" : "false",
          disabled: editor.saving,
          onclick: () => switchEditorMode("fields"),
        },
        L("表单编辑", "Form"),
      ),
      h(
        "button",
        {
          type: "button",
          class: "skills-mode-tab",
          id: "skills-editor-mode-source",
          "aria-pressed": editor.sourceMode === "source" ? "true" : "false",
          disabled: editor.saving,
          onclick: () => switchEditorMode("source"),
        },
        L("SKILL.md 源码", "SKILL.md source"),
      ),
    )
    section.append(tabs)

    if (editor.dropWarning) {
      section.append(
        h("p", { class: "notice warning", role: "status", text: editor.dropWarning }),
      )
    }

    if (editor.sourceMode === "fields") {
      const nameError = h("span", {
        class: "inline-error skills-name-error",
        id: "skills-editor-name-error",
        role: "alert",
      })
      refs.editorNameError = nameError
      const nameInput = h("input", {
        id: "skills-editor-name",
        type: "text",
        value: editor.fields.name,
        maxlength: "64",
        readOnly: editor.mode === "edit",
        autocomplete: "off",
        spellcheck: "false",
        placeholder: "my-research-skill",
        "aria-describedby": "skills-editor-name-hint skills-editor-name-error",
        oninput: (event) => editorFieldInput("name", event.currentTarget.value),
      })
      const descriptionInput = h("textarea", {
        id: "skills-editor-description",
        rows: "2",
        spellcheck: "true",
        placeholder: L("说明何时触发此技能，以及它解决什么问题。", "Describe when this skill should be used and what it solves."),
        value: editor.fields.description,
        oninput: (event) => editorFieldInput("description", event.currentTarget.value),
      })
      const summaryInput = h("textarea", {
        id: "skills-editor-summary",
        rows: "2",
        spellcheck: "true",
        placeholder: L("可选：更短的一句话摘要。", "Optional: a shorter one-line summary."),
        value: editor.fields.summary,
        oninput: (event) => editorFieldInput("summary", event.currentTarget.value),
      })
      const categoryInput = h("input", {
        id: "skills-editor-category",
        type: "text",
        autocomplete: "off",
        placeholder: L("例如：文献、实验、写作", "For example: literature, experiments, writing"),
        value: editor.fields.category,
        oninput: (event) => editorFieldInput("category", event.currentTarget.value),
      })
      const tagsInput = h("input", {
        id: "skills-editor-tags",
        type: "text",
        autocomplete: "off",
        placeholder: "literature, review, evidence",
        value: editor.fields.tagsText,
        oninput: (event) => editorFieldInput("tagsText", event.currentTarget.value),
      })
      const bodyInput = h("textarea", {
        id: "skills-editor-body",
        class: "skills-code-input",
        rows: "12",
        spellcheck: "false",
        placeholder: L("在这里编写技能说明、步骤、约束与示例。", "Write the skill instructions, steps, constraints, and examples here."),
        value: editor.body,
        oninput: (event) => {
          if (!state.editor) return
          clearEditorError()
          state.editor.body = event.currentTarget.value
          scheduleParse()
        },
      })
      const fields = h(
        "div",
        { class: "skills-editor-fields" },
        fieldRow(h("label", { for: "skills-editor-name", text: L("名称（必填）", "Name (required)") }), nameInput, {
          hint:
            editor.mode === "edit"
              ? L(
                  "编辑时不能在这里重命名；如需改名，请新建技能后移除旧技能。",
                  "Renaming is not available while editing; create a new skill and remove the old one instead.",
                )
              : L(
                  "1–64 位英文字母、数字、连字符或下划线，以字母或数字开头。",
                  "1–64 letters, digits, hyphens, or underscores, starting with a letter or digit.",
                ),
          helper: nameError,
        }),
        fieldRow(h("label", { for: "skills-editor-category", text: L("类别", "Category") }), categoryInput),
        fieldRow(
          h("label", { for: "skills-editor-description", text: L("描述（必填）", "Description (required)") }),
          descriptionInput,
          { wide: true },
        ),
        fieldRow(h("label", { for: "skills-editor-summary", text: L("摘要", "Summary") }), summaryInput, { wide: true }),
        fieldRow(
          h("label", { for: "skills-editor-tags", text: L("标签", "Tags") }),
          tagsInput,
          { wide: true, hint: L("用逗号或换行分隔，最多 24 个。", "Separate with commas or new lines; up to 24 tags.") },
        ),
        fieldRow(h("label", { for: "skills-editor-body", text: L("正文（必填）", "Body (required)") }), bodyInput, {
          wide: true,
          hint: L("正文会作为 Markdown 原样写入 SKILL.md。", "The body is written unchanged as Markdown in SKILL.md."),
        }),
      )
      section.append(fields)
    } else {
      const rawInput = h("textarea", {
        id: "skills-editor-raw",
        class: "skills-code-input skills-raw-input",
        rows: "20",
        wrap: "off",
        spellcheck: "false",
        "aria-describedby": "skills-editor-raw-hint",
        value: editor.raw,
        oninput: (event) => {
          if (!state.editor) return
          clearEditorError()
          state.editor.raw = event.currentTarget.value
          scheduleParse()
        },
      })
      section.append(
        h(
          "div",
          { class: "field" },
          h("label", { for: "skills-editor-raw", text: L("SKILL.md 完整源码", "Full SKILL.md source") }),
          rawInput,
          h(
            "span",
            { id: "skills-editor-raw-hint", class: "skills-field-hint" },
            L(
              "直接编辑以 --- 包围的 YAML 前端与正文；可完整保留自定义字段。",
              "Edit the --- delimited YAML front matter and body directly; custom fields are preserved.",
            ),
          ),
        ),
      )
    }

    if (editor.error) {
      section.append(
        h("p", { id: "skills-editor-error", class: "notice error", role: "alert", text: editor.error }),
      )
    }

    refs.editorPreviewHost = h("div", { class: "skills-editor-preview-body" })
    section.append(
      h(
        "div",
        { class: "skills-editor-preview" },
        h("h3", { text: L("文档校验与预览", "Document check and preview") }),
        refs.editorPreviewHost,
      ),
    )

    const actions = h("div", { class: "skills-editor-actions" })
    if (editor.conflict) {
      const conflictName =
        editor.sourceMode === "fields"
          ? String(editor.fields.name || "").trim()
          : String(editor.doc?.name || "").trim()
      section.append(
        h(
          "div",
          { class: "notice warning skills-conflict", role: "alert" },
          h(
            "p",
            {
              text: conflictName
                ? L(
                    `同名技能“${conflictName}”已存在。确认覆盖会替换其现有内容。`,
                    `A skill named “${conflictName}” already exists. Confirming overwrite replaces its current content.`,
                  )
                : L(
                    "同名技能已存在。确认覆盖会替换其现有内容。",
                    "A skill with this name already exists. Confirming overwrite replaces its current content.",
                  ),
            },
          ),
          h(
            "button",
            {
              type: "button",
              id: "skills-editor-overwrite",
              class: "danger skills-row-button",
              disabled: editor.saving,
              onclick: () => void saveEditor(true),
            },
            editor.saving ? L("正在保存…", "Saving…") : L("确认覆盖保存", "Confirm overwrite"),
          ),
        ),
      )
    }
    actions.append(
      h("button", {
        type: "button",
        class: "skills-row-button",
        disabled: editor.saving,
        onclick: closeEditor,
      }, L("取消", "Cancel")),
      h(
        "button",
        {
          type: "button",
          id: "skills-editor-save",
          class: "primary",
          disabled: editor.saving,
          onclick: () => void saveEditor(false),
        },
        editor.saving
          ? L("正在保存…", "Saving…")
          : editor.mode === "create"
            ? L("创建技能", "Create skill")
            : L("保存更改", "Save changes"),
      ),
    )
    section.append(actions)
    host.append(section)
    renderEditorPreview()
    if (focusId) focusElement(focusId)
  }

  function closeEditor() {
    if (!state.editor || state.editor.saving) return
    state.editor.parseToken += 1
    state.editLoadSeq += 1
    clearTimeout(parseTimer)
    const wasEdit = state.editor.mode === "edit"
    const originalName = state.editor.originalName
    state.editor = null
    refs.editorNameError = null
    refs.editorPreviewHost = null
    renderEditor()
    updateRefreshControls()
    renderList(wasEdit ? `skills-edit-${originalName}` : "")
    if (!wasEdit) focusElement("skills-new")
  }

  function retryEditorLoad() {
    const editor = state.editor
    if (!editor || editor.mode !== "edit") return
    const name = editor.originalName
    const seq = ++state.editLoadSeq
    editor.loading = true
    editor.loadError = ""
    renderEditor("skills-editor-title")
    ctx
      .invoke("skills.content", { name })
      .then((result) => {
        if (state.editor !== editor || seq !== state.editLoadSeq) return
        if (!isRecord(result) || result.ok !== true || result.editable !== true) {
          editor.loading = false
          editor.loadError = failureText(result)
          renderEditor("skills-editor-title")
          return
        }
        const documentData = isRecord(result.document) ? result.document : {}
        editor.loading = false
        editor.raw = typeof result.content === "string" ? result.content : ""
        editor.fields = {
          name: typeof documentData.name === "string" ? documentData.name : name,
          description: typeof documentData.description === "string" ? documentData.description : "",
          summary: typeof documentData.summary === "string" ? documentData.summary : "",
          category: typeof documentData.category === "string" ? documentData.category : "",
          tagsText: Array.isArray(documentData.tags) ? documentData.tags.join(", ") : "",
        }
        editor.body = documentData.parsed ? String(documentData.body || "") : ""
        editor.doc = documentData.parsed ? documentData : null
        editor.parseError = documentData.parsed ? "" : failureText({ code: documentData.issues?.[0] || "missing_frontmatter" })
        const extraKeys = Array.isArray(documentData.extraKeys) ? documentData.extraKeys : []
        editor.sourceMode = !documentData.parsed || extraKeys.length ? "source" : "fields"
        editor.dropWarning = ""
        editor.error = ""
        editor.conflict = false
        renderEditor("skills-editor-name")
        updateRefreshControls()
      })
      .catch((error) => {
        if (state.editor !== editor || seq !== state.editLoadSeq) return
        editor.loading = false
        editor.loadError = errorText(error)
        renderEditor("skills-editor-title")
      })
  }

  async function saveEditor(overwrite) {
    const editor = state.editor
    if (!editor || editor.loading || editor.saving) return
    clearTimeout(parseTimer)
    editor.parseToken += 1
    editor.parseLoading = false
    const content = editorContent(editor)
    editor.saving = true
    editor.error = ""
    if (!overwrite) editor.conflict = false
    renderEditor(editor.conflict ? "skills-editor-overwrite" : "skills-editor-save")
    let parsed
    try {
      parsed = await ctx.invoke("skills.parse", { content })
    } catch (error) {
      if (state.editor !== editor) return
      editor.saving = false
      editor.error = errorText(error, "parse_failed")
      renderEditor("skills-editor-save")
      return
    }
    if (state.editor !== editor) return
    if (!isRecord(parsed) || parsed.ok !== true || !isRecord(parsed.document)) {
      editor.saving = false
      editor.error = failureText(parsed, "parse_failed")
      renderEditor("skills-editor-save")
      return
    }
    const documentData = parsed.document
    editor.doc = documentData
    editor.parseError = ""
    const issues = Array.isArray(documentData.issues) ? documentData.issues : []
    if (documentData.parsed === false) {
      editor.saving = false
      editor.error = issueLabel(documentData.code || issues[0] || "missing_frontmatter")
      renderEditorPreview()
      renderEditor("skills-editor-save")
      return
    }
    if (issues.length) {
      editor.saving = false
      editor.error =
        L("请先修正文档问题：", "Fix these document issues first: ") +
        [...new Set(issues)].map((code) => issueLabel(code)).join(ctx.zh ? "；" : "; ")
      renderEditorPreview()
      renderEditor("skills-editor-save")
      return
    }
    const saveName = String(documentData.name || "").trim()
    if (!SKILL_NAME.test(saveName)) {
      editor.saving = false
      editor.error = failureText({ code: "invalid_name" })
      renderEditorPreview()
      renderEditor("skills-editor-save")
      return
    }
    if (editor.mode === "edit" && saveName !== editor.originalName) {
      editor.saving = false
      editor.error = failureText({ code: "name_mismatch" })
      renderEditorPreview()
      renderEditor(editor.sourceMode === "source" ? "skills-editor-raw" : "skills-editor-save")
      return
    }
    const payload = { name: saveName, content }
    if (editor.mode === "edit" || overwrite === true) payload.overwrite = true
    let result
    try {
      result = await ctx.invoke("skills.save", payload)
    } catch (error) {
      result = { ok: false, detail: errorText(error) }
    }
    if (state.editor !== editor) return
    editor.saving = false
    if (isRecord(result) && result.ok === true) {
      const finalName = typeof result.name === "string" && result.name ? result.name : saveName
      const message = result.created
        ? L(`已创建技能“${finalName}”。`, `Created skill “${finalName}”.`)
        : L(`已保存技能“${finalName}”。`, `Saved skill “${finalName}”.`)
      state.editor.parseToken += 1
      state.editLoadSeq += 1
      clearTimeout(parseTimer)
      state.editor = null
      state.view = null
      refs.editorNameError = null
      refs.editorPreviewHost = null
      setFeedback("success", message)
      ctx.notify(message)
      renderEditor()
      updateRefreshControls()
      renderList()
      await loadSkills({ quiet: true })
      focusElement("skills-feedback")
      return
    }
    if (isRecord(result) && result.code === "exists" && editor.mode === "create" && overwrite !== true) {
      editor.conflict = true
      renderEditor("skills-editor-overwrite")
      return
    }
    editor.conflict = false
    editor.error = failureText(result)
    renderEditor(editor.sourceMode === "source" ? "skills-editor-raw" : "skills-editor-save")
  }

  function syncImportControls() {
    if (refs.importPathInput) refs.importPathInput.value = state.importPath
    const busy = state.importChoosing || state.importScanning || state.importApplying
    if (refs.importBrowseBtn) refs.importBrowseBtn.disabled = busy
    if (refs.importBrowseBtn) {
      refs.importBrowseBtn.textContent = state.importChoosing
        ? L("正在选择…", "Choosing…")
        : L("选择文件夹…", "Choose folder…")
    }
    if (refs.importRescanBtn) refs.importRescanBtn.disabled = busy || !state.importPath
    if (refs.importRescanBtn) refs.importRescanBtn.textContent = state.importScanning
      ? L("正在扫描…", "Scanning…")
      : L("重新扫描", "Scan again")
  }

  function importItemErrorCodes(item) {
    const list = Array.isArray(item.errors) ? item.errors : []
    return [...new Set(list.map((entry) => (isRecord(entry) ? entry.code : String(entry || ""))).filter(Boolean))]
  }

  function importItemWarnings(item) {
    const list = Array.isArray(item.warnings) ? item.warnings : []
    return [...new Set(list.filter((entry) => typeof entry === "string" && entry.trim()))]
  }

  function syncImportActions() {
    const refsNow = state.importPreviewRefs
    const preview = state.importPreview
    if (!refsNow || !preview) return
    const items = Array.isArray(preview.items) ? preview.items : []
    const selectable = items.filter((item) => item.selectable === true)
    const selectedItems = selectable.filter((item) => state.importSelected.has(item.key))
    const needsReplace = selectedItems.some((item) => item.conflict?.kind === "replace")
    const busy = state.importScanning || state.importApplying
    const blockedByReplace = needsReplace && state.importReplace !== true
    if (refsNow.selectionCount) {
      refsNow.selectionCount.textContent = L(
        `已选 ${selectedItems.length} / ${selectable.length} 个可导入技能`,
        `${selectedItems.length} of ${selectable.length} importable skills selected`,
      )
    }
    if (refsNow.hint) {
      let hint = ""
      let attention = false
      if (state.importApplying) hint = L("正在写入所选技能，请稍候…", "Writing the selected skills…")
      else if (blockedByReplace) {
        attention = true
        hint = L(
          "所选技能包含同名用户技能；请先勾选允许替换。",
          "A selected skill already exists as a user skill. Allow replacement first.",
        )
      } else if (!selectable.length) {
        hint = L("此文件夹没有可导入的技能。", "This folder has no importable skills.")
      } else if (!selectedItems.length) {
        hint = L("请至少选择一个可导入技能。", "Select at least one importable skill.")
      } else {
        hint = L("只会导入已勾选的技能。", "Only checked skills will be imported.")
      }
      refsNow.hint.textContent = hint
      refsNow.hint.className = `skills-import-hint${attention ? " is-attention" : ""}`
    }
    if (refsNow.selectAll) {
      const allChecked = selectable.length > 0 && selectable.every((item) => state.importSelected.has(item.key))
      const someChecked = selectable.some((item) => state.importSelected.has(item.key))
      refsNow.selectAll.checked = allChecked
      refsNow.selectAll.indeterminate = someChecked && !allChecked
      refsNow.selectAll.disabled = busy || selectable.length === 0
    }
    if (refsNow.replaceInput) {
      refsNow.replaceInput.checked = state.importReplace === true
      refsNow.replaceInput.disabled = busy
    }
    for (const row of refsNow.itemInputs || []) {
      row.input.checked = state.importSelected.has(row.key)
      row.input.disabled = busy || !row.selectable
    }
    if (refsNow.applyBtn) {
      refsNow.applyBtn.disabled = busy || selectedItems.length === 0 || blockedByReplace
      refsNow.applyBtn.textContent = state.importApplying
        ? L("正在导入…", "Importing…")
        : L("导入所选", "Import selected")
    }
  }

  function renderImportPreview(preview) {
    const items = Array.isArray(preview.items) ? preview.items : []
    const selectable = items.filter((item) => item.selectable === true)
    const hasReplaceConflict = selectable.some((item) => item.conflict?.kind === "replace")
    const fragment = doc.createDocumentFragment()
    fragment.append(
      h(
        "div",
        { class: "skills-import-summary" },
        h(
          "p",
          {},
          h("strong", { text: L(`扫描结果：${preview.folder || ""}`, `Scan result: ${preview.folder || ""}`) }),
          h("span", { class: "skills-inline-code", text: preview.source || state.importPath }),
        ),
        h(
          "p",
          { class: "muted" },
          L(
            `找到 ${preview.scanned ?? items.length} 个技能目录，共 ${items.length} 项扫描结果。`,
            `Found ${preview.scanned ?? items.length} skill directories, with ${items.length} scanned items.`,
          ),
        ),
      ),
    )
    if (preview.truncated) {
      fragment.append(
        h(
          "p",
          { class: "notice warning", role: "status" },
          L(
            "扫描达到数量或目录深度上限，结果可能不完整；可从更具体的子目录重新扫描。",
            "The scan reached its count or depth limit, so results may be incomplete. Scan a more specific subfolder if needed.",
          ),
        ),
      )
    }
    if (!items.length) {
      fragment.append(
        h(
          "p",
          { class: "notice", role: "status" },
          L(
            "未找到包含 SKILL.md 的技能目录。",
            "No skill folders containing SKILL.md were found.",
          ),
        ),
      )
    } else {
      const busy = state.importScanning || state.importApplying
      const selectAll = h("input", {
        id: "skills-import-select-all",
        type: "checkbox",
        disabled: busy || selectable.length === 0,
        onchange: (event) => {
          const checked = event.currentTarget.checked === true
          state.importSelected = checked ? new Set(selectable.map((item) => item.key)) : new Set()
          syncImportActions()
        },
      })
      fragment.append(
        h(
          "div",
          { class: "skills-import-list-head" },
          h(
            "label",
            { for: "skills-import-select-all" },
            selectAll,
            L("全选可导入项", "Select all importable"),
          ),
          h("span", { class: "skills-muted-inline", text: L("导入前不会改动现有技能", "Nothing changes until you import") }),
        ),
      )
      const itemInputs = []
      const list = h("div", { class: "skills-import-list" })
      for (const item of items) {
        const errorCodes = importItemErrorCodes(item)
        const warningPatterns = importItemWarnings(item)
        const conflict = isRecord(item.conflict) ? item.conflict : null
        const checkbox = h("input", {
          type: "checkbox",
          checked: state.importSelected.has(item.key),
          disabled: busy || item.selectable !== true,
          "aria-label": L(`选择技能 ${item.name || item.relativeDir}`, `Select skill ${item.name || item.relativeDir}`),
          onchange: (event) => {
            if (event.currentTarget.checked) state.importSelected.add(item.key)
            else state.importSelected.delete(item.key)
            syncImportActions()
          },
        })
        itemInputs.push({ key: item.key, input: checkbox, selectable: item.selectable === true })
        const titleRow = h(
          "div",
          { class: "skills-import-title" },
          h("strong", { text: item.name || item.relativeDir || L("未命名技能", "Unnamed skill") }),
          item.valid === true ? badge(L("有效", "Valid"), "ok") : badge(L("需修正", "Needs fixes"), "danger"),
          conflict?.kind === "replace" ? badge(L("同名用户技能", "Existing user skill"), "warning") : null,
          conflict?.kind === "blocked"
            ? badge(
                L(`${originLabel(conflict.origin)}技能占用`, `Used by ${originLabel(conflict.origin).toLowerCase()} skill`),
                "danger",
              )
            : null,
          warningPatterns.length ? badge(L("含提醒", "Has warnings"), "warning") : null,
        )
        const metaText = [
          item.relativeDir && item.relativeDir !== "." ? item.relativeDir : "",
          fileCount(item.files),
          formatBytes(item.bytes),
        ]
          .filter(Boolean)
          .join(" · ")
        const copy = h(
          "div",
          { class: "skills-import-copy" },
          titleRow,
          h("p", { class: "skills-import-meta", text: metaText }),
          item.description || item.summary
            ? h("p", {
                class: "skills-import-description",
                text: item.description || item.summary,
              })
            : null,
          item.summary && item.description && item.summary !== item.description
            ? h("p", { class: "skills-import-summary-text", text: item.summary })
            : null,
          conflict?.kind === "replace"
            ? h(
                "p",
                { class: "skills-import-conflict is-replace" },
                conflict.template
                  ? L(
                      "已有同名用户模板技能；勾选下方允许替换并导入后，会覆盖当前用户文件。",
                      "A user template skill with this name exists. Allow replacement below to overwrite the current user file.",
                    )
                  : L(
                      "已有同名用户技能；勾选下方允许替换并导入后，会覆盖当前用户文件。",
                      "A user skill with this name exists. Allow replacement below to overwrite the current user file.",
                    ),
              )
            : null,
          conflict?.kind === "blocked"
            ? h(
                "p",
                { class: "skills-import-conflict is-blocked" },
                L(
                  `同名技能来自${originLabel(conflict.origin)}，本页不能覆盖；请重命名后再导入。`,
                  `A ${originLabel(conflict.origin).toLowerCase()} skill uses this name and cannot be overwritten here. Rename it before importing.`,
                ),
              )
            : null,
          errorCodes.length
            ? h(
                "ul",
                { class: "skills-import-errors", role: "note" },
                errorCodes.map((code) => h("li", { text: issueLabel(code) })),
              )
            : null,
          warningPatterns.length
            ? h(
                "p",
                { class: "skills-import-warning" },
                L(
                  `内容提醒：${warningPatterns.join("、")}。导入后请核对相关指令。`,
                  `Content warning: ${warningPatterns.join(", ")}. Review the relevant instructions after import.`,
                ),
              )
            : null,
        )
        list.append(
          h(
            "label",
            { class: `skills-import-item${item.selectable === true ? "" : " is-disabled"}`, for: undefined },
            checkbox,
            copy,
          ),
        )
      }
      fragment.append(list)
      const replaceInput = hasReplaceConflict
        ? h("input", {
            id: "skills-import-replace",
            type: "checkbox",
            checked: state.importReplace === true,
            disabled: busy,
            onchange: (event) => {
              state.importReplace = event.currentTarget.checked === true
              syncImportActions()
            },
          })
        : null
      if (replaceInput) {
        fragment.append(
          h(
            "label",
            { class: "skills-replace-toggle", for: "skills-import-replace" },
            replaceInput,
            h(
              "span",
              {},
              h("strong", { text: L("允许替换同名用户技能", "Allow replacing existing user skills") }),
              h(
                "span",
                { class: "skills-replace-note" },
                L("只会覆盖已勾选导入且同名的用户技能，不会覆盖内置、已安装或项目技能。", "Only selected user skills with the same name are overwritten; built-in, installed, and project skills are never overwritten."),
              ),
            ),
          ),
        )
      }
      const selectionCount = h("span", { class: "skills-import-count", "aria-live": "polite" })
      const hint = h("p", { class: "skills-import-hint", role: "status" })
      const applyBtn = h(
        "button",
        {
          type: "button",
          class: "primary",
          disabled: true,
          onclick: () => void applyImport(),
        },
        L("导入所选", "Import selected"),
      )
      fragment.append(
        h(
          "div",
          { class: "skills-import-actions" },
          h("div", { class: "skills-import-action-copy" }, selectionCount, hint),
          applyBtn,
        ),
      )
      state.importPreviewRefs = {
        selectAll,
        itemInputs,
        replaceInput,
        applyBtn,
        selectionCount,
        hint,
      }
    }
    refs.importStatusHost.append(fragment)
    syncImportActions()
  }

  function renderImportResult(result) {
    const applied = Array.isArray(result.applied) ? result.applied.filter((name) => typeof name === "string") : []
    const failed = Array.isArray(result.failed) ? result.failed.filter(isRecord) : []
    const warnings = Array.isArray(result.warnings) ? result.warnings.filter(isRecord) : []
    const partial = applied.length > 0 && failed.length > 0
    const tone = result.ok === true && !failed.length ? "success" : partial ? "warning" : "error"
    const title =
      tone === "success"
        ? L("导入完成", "Import complete")
        : tone === "warning"
          ? L("导入部分完成", "Import partly completed")
          : L("导入未完成", "Import did not complete")
    const panel = h("section", { class: "skills-result", "aria-labelledby": "skills-import-result-title" })
    panel.append(
      h("h3", {
        id: "skills-import-result-title",
        tabIndex: -1,
        class: `skills-result-title tone-${tone}`,
        text: title,
      }),
    )
    if (applied.length) {
      panel.append(
        h(
          "div",
          { class: "skills-result-group" },
          h("h4", { text: L(`已导入 ${applied.length} 个技能`, `${applied.length} imported`) }),
          h(
            "ul",
            { class: "skills-result-list is-ok" },
            applied.map((name) => h("li", { text: name })),
          ),
        ),
      )
    }
    if (failed.length) {
      panel.append(
        h(
          "div",
          { class: "skills-result-group" },
          h("h4", { text: L(`未导入 ${failed.length} 项`, `${failed.length} not imported`) }),
          h(
            "ul",
            { class: "skills-result-list is-error" },
            failed.map((item) =>
              h(
                "li",
                {},
                h("strong", { text: item.name || item.key || L("未命名项", "Unnamed item") }),
                h("span", { text: failureText(item, "import_failed") }),
              ),
            ),
          ),
        ),
      )
    }
    if (warnings.length) {
      panel.append(
        h(
          "div",
          { class: "skills-result-group" },
          h("h4", { text: L("内容提醒", "Content warnings") }),
          h(
            "ul",
            { class: "skills-result-list is-warning" },
            warnings.map((item) =>
              h("li", {
                text: L(
                  `${item.name || L("未命名", "Unnamed")}：${item.pattern || L("需核对相关指令", "Review related instructions")}`,
                  `${item.name || "Unnamed"}: ${item.pattern || "Review related instructions"}`,
                ),
              }),
            ),
          ),
        ),
      )
    }
    if (result.warning === "reload_failed") {
      panel.append(
        h(
          "p",
          { class: "notice warning", role: "status" },
          L(
            "文件已写入，但本地服务重新加载失败；请刷新列表或重启应用后再核对。",
            "Files were written, but the local service failed to reload. Refresh the list or restart the app to verify.",
          ) + (typeof result.detail === "string" && result.detail ? L(` 详情：${result.detail}`, ` Detail: ${result.detail}`) : ""),
        ),
      )
    }
    return panel
  }

  function renderImportStatus() {
    const host = refs.importStatusHost
    if (!host) return
    host.replaceChildren()
    state.importPreviewRefs = null
    if (state.importError) {
      host.append(h("p", { class: "notice error", role: "alert", text: state.importError }))
    }
    if (state.importScanning) {
      host.append(
        h(
          "div",
          { class: "skills-inline-state", role: "status" },
          h("span", { class: "skills-spinner", "aria-hidden": "true" }),
          L("正在扫描文件夹中的 SKILL.md 与伴生文件…", "Scanning the folder for SKILL.md and companion files…"),
        ),
      )
      return
    }
    if (state.importResult) host.append(renderImportResult(state.importResult))
    else if (state.importPreview) renderImportPreview(state.importPreview)
    else if (!state.importPath && !state.importError) {
      host.append(
        h(
          "p",
          { class: "muted skills-small-note" },
          L("尚未选择文件夹。", "No folder selected yet."),
        ),
      )
    }
  }

  async function chooseImportFolder() {
    if (state.importChoosing || state.importScanning || state.importApplying) return
    state.importChoosing = true
    state.importError = ""
    syncImportControls()
    let chosen
    try {
      chosen = await ctx.invoke("app.folder")
    } catch (error) {
      state.importChoosing = false
      const message = errorText(error, "folder_failed")
      state.importError = message
      setFeedback("error", message)
      syncImportControls()
      renderImportStatus()
      return
    }
    state.importChoosing = false
    if (typeof chosen !== "string" || chosen === "") {
      syncImportControls()
      return
    }
    state.importScanSeq += 1
    state.importPath = chosen
    state.importPreview = null
    state.importSelected = new Set()
    state.importReplace = false
    state.importResult = null
    state.importError = ""
    syncImportControls()
    await scanImport(chosen)
  }

  async function scanImport(path) {
    if (typeof path !== "string" || path === "" || state.importScanning || state.importApplying) return
    const seq = ++state.importScanSeq
    state.importScanning = true
    state.importError = ""
    state.importPreview = null
    state.importSelected = new Set()
    state.importReplace = false
    state.importResult = null
    syncImportControls()
    renderImportStatus()
    let result
    try {
      result = await ctx.invoke("skills.importScan", { path })
    } catch (error) {
      result = { ok: false, detail: errorText(error, "scan_failed") }
    }
    if (seq !== state.importScanSeq || state.importPath !== path) return
    state.importScanning = false
    if (isRecord(result) && result.ok === true && Array.isArray(result.items)) {
      state.importPreview = result
      state.importSelected = new Set(
        result.items
          .filter((item) => item.selectable === true && item.conflict?.kind !== "replace")
          .map((item) => item.key),
      )
      state.importReplace = false
    } else {
      const message = failureText(result, "scan_failed")
      state.importError = message
      setFeedback("error", message)
    }
    syncImportControls()
    renderImportStatus()
  }

  async function applyImport() {
    const preview = state.importPreview
    if (!preview || state.importApplying || state.importScanning) return
    const items = Array.isArray(preview.items) ? preview.items : []
    const selectedKeys = items
      .filter((item) => item.selectable === true && state.importSelected.has(item.key))
      .map((item) => item.key)
    if (!selectedKeys.length) return
    const needsReplace = items.some(
      (item) => item.selectable === true && state.importSelected.has(item.key) && item.conflict?.kind === "replace",
    )
    if (needsReplace && state.importReplace !== true) return
    state.importApplying = true
    state.importError = ""
    syncImportControls()
    syncImportActions()
    let result
    try {
      result = await ctx.invoke("skills.importApply", {
        path: state.importPath,
        items: selectedKeys,
        replace: state.importReplace === true,
      })
    } catch (error) {
      result = { ok: false, detail: errorText(error, "import_failed") }
    }
    state.importApplying = false
    if (isRecord(result) && (Array.isArray(result.applied) || Array.isArray(result.failed))) {
      state.importResult = result
      state.importPreview = null
      state.importSelected = new Set()
      state.importReplace = false
      const applied = Array.isArray(result.applied) ? result.applied : []
      const failed = Array.isArray(result.failed) ? result.failed : []
      const message =
        applied.length && failed.length
          ? L(
              `导入部分完成：已导入 ${applied.length} 个，${failed.length} 项未导入。`,
              `Import partly completed: ${applied.length} imported, ${failed.length} not imported.`,
            )
          : applied.length
            ? L(`已导入 ${applied.length} 个技能。`, `Imported ${applied.length} skills.`)
            : L("没有导入任何技能，请查看逐项原因。", "No skills were imported. Review the item details.")
      const tone = applied.length && !failed.length ? (result.warning ? "warning" : "success") : applied.length ? "warning" : "error"
      const finalMessage =
        result.warning === "reload_failed"
          ? message +
            L(
              " 本地服务重新加载失败，请刷新列表或重启应用。",
              " The local service failed to reload; refresh the list or restart the app.",
            )
          : message
      setFeedback(tone, finalMessage)
      ctx.notify(finalMessage)
      syncImportControls()
      if (applied.length) {
        state.detailSeq += 1
        state.view = null
      }
      renderImportStatus()
      focusElement("skills-import-result-title")
      if (applied.length) await loadSkills({ quiet: true })
      return
    }
    const message = failureText(result, "import_failed")
    state.importError = message
    setFeedback("error", message)
    syncImportControls()
    renderImportStatus()
  }

  function syncInstallControls() {
    const busy = state.installBusy
    if (refs.installInput) refs.installInput.disabled = busy
    if (refs.installBtn) {
      refs.installBtn.disabled = busy || !state.installUrl.trim()
      refs.installBtn.textContent = busy ? L("正在安装…", "Installing…") : L("从 GitHub 安装", "Install from GitHub")
    }
  }

  function renderInstallStatus() {
    const host = refs.installStatusHost
    if (!host) return
    host.replaceChildren()
    if (state.installBusy) {
      host.append(
        h(
          "div",
          { class: "skills-inline-state", role: "status" },
          h("span", { class: "skills-spinner", "aria-hidden": "true" }),
          L(
            "正在通过本地服务获取并审核 GitHub 仓库中的技能…",
            "Fetching and reviewing skills from the GitHub repository through the local service…",
          ),
        ),
      )
      return
    }
    if (state.installError) {
      host.append(h("p", { class: "notice error", role: "alert", text: state.installError }))
    }
    const result = state.installResult
    if (!isRecord(result)) return
    const installed = Array.isArray(result.installed) ? result.installed.filter(isRecord) : []
    const rejected = Array.isArray(result.rejected) ? result.rejected.filter(isRecord) : []
    const warnings = Array.isArray(result.warnings) ? result.warnings.filter(isRecord) : []
    const panel = h("section", { class: "skills-result", "aria-labelledby": "skills-install-result-title" })
    panel.append(
      h("h3", {
        id: "skills-install-result-title",
        tabIndex: -1,
        class: `skills-result-title ${installed.length ? "tone-success" : "tone-warning"}`,
        text: installed.length
          ? L(`GitHub 安装已完成：${installed.length} 个技能`, `GitHub install finished: ${installed.length} installed`)
          : L("GitHub 安装请求已完成", "GitHub install request finished"),
      }),
    )
    if (!installed.length && !rejected.length && !warnings.length) {
      panel.append(
        h(
          "p",
          { class: "muted skills-small-note" },
          L(
            "仓库中没有发现可安装的技能。",
            "No installable skills were found in the repository.",
          ),
        ),
      )
    }
    if (installed.length) {
      panel.append(
        h(
          "div",
          { class: "skills-result-group" },
          h("h4", { text: L("已安装", "Installed") }),
          h(
            "ul",
            { class: "skills-result-list is-ok" },
            installed.map((item) => {
              const display = item.namespace ? `${item.namespace}/${item.name}` : item.name
              return h(
                "li",
                {},
                h("strong", { text: display }),
                item.verdict === "warn"
                  ? h("span", { class: "skills-result-warning", text: L("已安装，但有审核提醒", "Installed with review warnings") })
                  : null,
              )
            }),
          ),
        ),
      )
    }
    if (rejected.length) {
      panel.append(
        h(
          "div",
          { class: "skills-result-group" },
          h("h4", { text: L(`未安装 ${rejected.length} 个`, `${rejected.length} not installed`) }),
          h(
            "ul",
            { class: "skills-result-list is-error" },
            rejected.map((item) =>
              h(
                "li",
                {},
                h("strong", { text: item.name || L("未命名", "Unnamed") }),
                h("span", { text: item.reason || L("被上游审核拒绝。", "Rejected by upstream review.") }),
              ),
            ),
          ),
        ),
      )
    }
    if (warnings.length) {
      panel.append(
        h(
          "div",
          { class: "skills-result-group" },
          h("h4", { text: L("内容提醒", "Content warnings") }),
          h(
            "ul",
            { class: "skills-result-list is-warning" },
            warnings.map((item) =>
              h("li", {
                text: L(
                  `${item.name || L("未命名", "Unnamed")}：${item.pattern || L("需核对相关指令", "Review related instructions")}`,
                  `${item.name || "Unnamed"}: ${item.pattern || "Review related instructions"}`,
                ),
              }),
            ),
          ),
        ),
      )
    }
    host.append(panel)
  }

  async function installFromGithub() {
    const url = state.installUrl
    if (state.installBusy || !url.trim()) return
    state.installBusy = true
    state.installError = ""
    state.installResult = null
    syncInstallControls()
    renderInstallStatus()
    let result
    try {
      result = await ctx.invoke("skills.install", { url })
    } catch (error) {
      result = { ok: false, detail: errorText(error, "install_failed") }
    }
    state.installBusy = false
    if (
      isRecord(result) &&
      result.ok === true &&
      Array.isArray(result.installed) &&
      Array.isArray(result.rejected) &&
      Array.isArray(result.warnings)
    ) {
      state.installResult = result
      state.installError = ""
      const installed = result.installed
      const rejected = result.rejected
      const message = installed.length
        ? L(
            `GitHub 安装已完成，已安装 ${installed.length} 个技能${rejected.length ? `，${rejected.length} 个未安装` : ""}。`,
            `GitHub install finished with ${installed.length} installed${rejected.length ? ` and ${rejected.length} not installed` : ""}.`,
          )
        : L("GitHub 安装请求已完成，但没有安装新技能。", "The GitHub install request finished without installing new skills.")
      const tone = installed.length
        ? rejected.length || result.warnings.length
          ? "warning"
          : "success"
        : rejected.length
          ? "warning"
          : "info"
      setFeedback(tone, message)
      ctx.notify(message)
      syncInstallControls()
      if (installed.length) {
        state.detailSeq += 1
        state.view = null
      }
      renderInstallStatus()
      focusElement("skills-install-result-title")
      if (installed.length) await loadSkills({ quiet: true })
      return
    }
    const message = failureText(result, "install_failed")
    state.installError = message
    setFeedback("error", message)
    syncInstallControls()
    renderInstallStatus()
  }

  function buildShell() {
    const page = h("div", { class: "skills-page" })
    refs.refreshBtn = h(
      "button",
      {
        type: "button",
        class: "skills-header-button",
        onclick: async () => {
          if (catalogBusy()) return
          const ok = await loadSkills()
          if (ok) ctx.notify(L("技能列表已刷新。", "Skills refreshed."))
        },
      },
      L("刷新", "Refresh"),
    )
    refs.newSkillBtn = h(
      "button",
      {
        type: "button",
        class: "primary skills-header-button",
        id: "skills-new",
        onclick: requestOpenCreate,
      },
      L("新建技能", "New skill"),
    )
    page.append(
      h(
        "header",
        { class: "skills-header" },
        h(
          "div",
          { class: "skills-header-copy" },
          h("h2", { id: "skills-title", text: L("技能", "Skills") }),
          h(
            "p",
            { class: "skills-lead" },
            L(
              "浏览、搜索并管理可用技能。启停写入上游配置；用户技能可编辑或移除，导入与安装前都会先展示结果。",
              "Browse, search, and manage available skills. Toggles update upstream configuration; user skills can be edited or removed, and imports and installs are previewed first.",
            ),
          ),
        ),
        h("div", { class: "skills-header-actions" }, refs.refreshBtn, refs.newSkillBtn),
      ),
    )

    refs.feedbackHost = h("div", {
      id: "skills-feedback",
      class: "skills-feedback",
      tabIndex: -1,
      "aria-live": "polite",
      "aria-atomic": "true",
    })
    page.append(refs.feedbackHost)

    const searchInput = h("input", {
      id: "skills-search",
      type: "search",
      value: state.query,
      placeholder: L("搜索名称、描述、标签或模板…", "Search names, descriptions, tags, or templates…"),
      autocomplete: "off",
      spellcheck: "false",
      oninput: (event) => {
        state.query = event.currentTarget.value
        renderList()
      },
    })
    const originOptions = [
      ["all", L("全部来源", "All sources")],
      ["default", L("内置", "Built-in")],
      ["user", L("用户", "User")],
      ["installed", L("已安装", "Installed")],
      ["project", L("项目", "Project")],
    ]
    const originSelect = h(
      "select",
      {
        id: "skills-filter-origin",
        "aria-label": L("按来源筛选", "Filter by source"),
        onchange: (event) => {
          state.originFilter = event.currentTarget.value
          renderList()
        },
      },
      originOptions.map(([value, label]) =>
        h("option", { value, selected: state.originFilter === value, text: label }),
      ),
    )
    const statusSelect = h(
      "select",
      {
        id: "skills-filter-status",
        "aria-label": L("按启用状态筛选", "Filter by enabled state"),
        onchange: (event) => {
          state.statusFilter = event.currentTarget.value
          renderList()
        },
      },
      h("option", { value: "all", selected: state.statusFilter === "all", text: L("全部状态", "All states") }),
      h("option", { value: "enabled", selected: state.statusFilter === "enabled", text: L("已启用", "Enabled") }),
      h("option", { value: "disabled", selected: state.statusFilter === "disabled", text: L("已停用", "Disabled") }),
    )
    page.append(
      h(
        "div",
        { class: "skills-toolbar", role: "search", "aria-label": L("筛选技能", "Filter skills") },
        h(
          "div",
          { class: "field skills-search-field" },
          h("label", { class: "sr-only", for: "skills-search", text: L("搜索技能", "Search skills") }),
          searchInput,
        ),
        h("div", { class: "field skills-filter-field" }, originSelect),
        h("div", { class: "field skills-filter-field" }, statusSelect),
      ),
    )

    refs.importPathInput = h("input", {
      id: "skills-import-path",
      type: "text",
      readOnly: true,
      value: state.importPath,
      placeholder: L("通过右侧按钮选择本地技能文件夹", "Choose a local skill folder with the button"),
      "aria-label": L("已选文件夹路径", "Selected folder path"),
      "aria-describedby": "skills-import-help",
    })
    refs.importBrowseBtn = h(
      "button",
      {
        type: "button",
        id: "skills-import-browse",
        onclick: () => void chooseImportFolder(),
      },
      L("选择文件夹…", "Choose folder…"),
    )
    refs.importRescanBtn = h(
      "button",
      {
        type: "button",
        id: "skills-import-rescan",
        disabled: true,
        onclick: () => void scanImport(state.importPath),
      },
      L("重新扫描", "Scan again"),
    )
    refs.importStatusHost = h("div", { id: "skills-import-status", class: "skills-import-status", "aria-live": "polite" })
    const importBody = h(
      "div",
      { class: "skills-tool-body" },
      h(
        "p",
        { id: "skills-import-help", class: "skills-tool-lead" },
        L(
          "选择本地文件夹后会先扫描其中的 SKILL.md（含 scripts、references 伴生文件）。确认预览后才会复制；不会运行文件夹内的脚本或自动安装依赖。",
          "Choosing a local folder scans it for SKILL.md files and companion scripts or references. Nothing is copied until you confirm the preview, and no scripts or dependencies are run automatically.",
        ),
      ),
      h(
        "div",
        { class: "skills-path-row" },
        refs.importPathInput,
        refs.importBrowseBtn,
        refs.importRescanBtn,
      ),
      refs.importStatusHost,
    )
    const importDetails = h(
      "details",
      { class: "skills-tool", id: "skills-tool-import" },
      h("summary", {}, L("本地导入", "Import locally")),
      importBody,
    )

    refs.installInput = h("input", {
      id: "skills-install-url",
      type: "text",
      class: "skills-install-input",
      value: state.installUrl,
      autocomplete: "off",
      spellcheck: "false",
      placeholder: "https://github.com/owner/repo 或 gh:owner/repo@ref/path",
      "aria-describedby": "skills-install-help",
      oninput: (event) => {
        state.installUrl = event.currentTarget.value
        state.installError = ""
        state.installResult = null
        syncInstallControls()
        renderInstallStatus()
      },
    })
    refs.installBtn = h(
      "button",
      {
        type: "submit",
        id: "skills-install-submit",
        disabled: true,
      },
      L("从 GitHub 安装", "Install from GitHub"),
    )
    refs.installStatusHost = h("div", { id: "skills-install-status", class: "skills-install-status", "aria-live": "polite" })
    const installBody = h(
      "div",
      { class: "skills-tool-body" },
      h(
        "p",
        { id: "skills-install-help", class: "skills-tool-lead" },
        L(
          "仅在点击安装后联网获取 GitHub 仓库中的技能，并由本地服务审核。支持 https://github.com/拥有者/仓库（可选 /tree/分支/子目录）或 gh:拥有者/仓库@分支/子目录。",
          "Only clicking the button fetches skills from GitHub, through the local service for review. Use https://github.com/owner/repo (optionally /tree/ref/subdir) or gh:owner/repo@ref/subdir.",
        ),
      ),
      h(
        "form",
        {
          class: "skills-install-form",
          onsubmit: (event) => {
            event.preventDefault()
            void installFromGithub()
          },
        },
        h("label", { class: "sr-only", for: "skills-install-url", text: L("GitHub 仓库地址", "GitHub repository address") }),
        refs.installInput,
        refs.installBtn,
      ),
      h(
        "p",
        { class: "muted skills-small-note" },
        L(
          "网络、仓库权限、分支或上游审核策略都可能导致部分或全部技能被拒绝；本操作不会自动调用付费服务。",
          "Network, repository permissions, refs, or upstream review may reject some or all skills; this action never triggers paid services automatically.",
        ),
      ),
      refs.installStatusHost,
    )
    const installDetails = h(
      "details",
      { class: "skills-tool", id: "skills-tool-install" },
      h("summary", {}, L("从 GitHub 安装", "Install from GitHub")),
      installBody,
    )

    refs.templateCount = h("span", { class: "skills-summary-meta", "aria-hidden": "true" })
    refs.templateHost = h("div", { class: "skills-template-host" })
    const templateDetails = h(
      "details",
      { class: "skills-tool", id: "skills-tool-templates" },
      h("summary", {}, L("预置模板与恢复", "Preset templates and recovery"), refs.templateCount),
      h(
        "div",
        { class: "skills-tool-body" },
        h(
          "p",
          { class: "skills-tool-lead" },
          L(
            "被移除或抑制的预置模板可在这里恢复；已有文件不会被覆盖。",
            "Restore removed or suppressed preset templates here. Existing files are never overwritten.",
          ),
        ),
        refs.templateHost,
      ),
    )

    const dependenciesDetails = h(
      "details",
      { class: "skills-tool", id: "skills-tool-dependencies" },
      h("summary", {}, L("依赖、权限与生效说明", "Dependencies, permissions, and activation")),
      h(
        "div",
        { class: "skills-tool-body" },
        h(
          "ul",
          { class: "skills-deps-list" },
          h(
            "li",
            {},
            h("strong", { text: L("文件与依赖：", "Files and dependencies: ") }),
            L(
              "SKILL.md 上限 512 KB；本地导入会携带 scripts/ 与 references/ 下的普通伴生文件。本页不安装系统包、Python 包或 Node 包，也不执行技能脚本；所需外部工具请按技能说明自行准备。",
              "SKILL.md is limited to 512 KB; local imports carry regular companion files under scripts/ and references/. This page does not install system, Python, or Node packages and does not run skill scripts; prepare external tools separately as described by the skill.",
            ),
          ),
          h(
            "li",
            {},
            h("strong", { text: L("权限与只读项：", "Permissions and read-only items: ") }),
            L(
              "项目停用、目录阻止或权限拒绝的技能不能在这里启用；内置、已安装和项目技能不能按用户技能编辑。用户技能可编辑和移除，已安装技能只可移除。",
              "Skills disabled by a project, blocked by the catalog, or denied by policy cannot be enabled here. Built-in, installed, and project skills cannot be edited as user skills. User skills can be edited or removed; installed skills can be removed.",
            ),
          ),
          h(
            "li",
            {},
            h("strong", { text: L("生效与重载：", "Activation and reload: ") }),
            L(
              "启停由本地服务写入配置并核对；保存、导入、安装或恢复后服务会重新加载技能目录。若出现 reload_failed 提醒，文件已经保存，请刷新列表或重启应用。",
              "Toggles are written and verified by the local service; saving, importing, installing, or restoring asks it to reload the skill catalog. If reload_failed is reported, files were already saved—refresh or restart the app.",
            ),
          ),
          h(
            "li",
            {},
            h("strong", { text: L("网络与来源：", "Network and sources: ") }),
            L(
              "本地导入只读取你选择的目录；GitHub 安装只在明确提交后联网，且受本地服务、仓库可见性与上游审核约束。来源不明的技能脚本请先核对再使用。",
              "Local import only reads the folder you choose. GitHub installation goes online only after an explicit submission and is subject to the local service, repository visibility, and upstream review. Review scripts from untrusted sources before use.",
            ),
          ),
        ),
      ),
    )
    page.append(h("div", { class: "skills-tools" }, importDetails, installDetails, templateDetails, dependenciesDetails))

    refs.editorHost = h("div", { class: "skills-editor-host" })
    page.append(refs.editorHost)
    refs.listHost = h("div", { class: "skills-list-host" })
    page.append(refs.listHost)
    return page
  }

  function renderList(focusId = "") {
    const host = refs.listHost
    if (!host) return
    host.replaceChildren()
    host.setAttribute("aria-busy", state.loading ? "true" : "false")
    if (!state.data && state.loading) {
      host.append(
        h(
          "div",
          { class: "skills-state", role: "status" },
          h("span", { class: "skills-spinner", "aria-hidden": "true" }),
          h("strong", { text: L("正在读取技能列表…", "Loading skills…") }),
          h("span", { class: "muted", text: L("正在连接本地 OpenScience 服务。", "Connecting to the local OpenScience service.") }),
        ),
      )
      if (focusId) focusElement(focusId)
      return
    }
    if (!state.data && state.loadError) {
      host.append(
        h(
          "div",
          { class: "skills-state skills-state-error", role: "alert" },
          h("strong", { text: L("无法读取技能列表", "Could not load skills") }),
          h("p", { text: state.loadError }),
          h(
            "button",
            {
              type: "button",
              class: "primary",
              onclick: () => void loadSkills(),
            },
            L("重试", "Retry"),
          ),
        ),
      )
      if (focusId) focusElement(focusId)
      return
    }
    if (!state.data) return
    const all = Array.isArray(state.data.skills) ? state.data.skills : []
    const items = filteredSkills()
    const countText = L(`显示 ${items.length} / ${all.length} 个技能`, `Showing ${items.length} of ${all.length} skills`)
    host.append(
      h(
        "div",
        { class: "skills-results-bar" },
        h("span", { class: "skills-result-count", text: countText }),
        state.loading ? h("span", { class: "muted", role: "status", text: L("正在刷新…", "Refreshing…") }) : null,
      ),
    )
    if (!items.length) {
      const filtered = Boolean(state.query.trim() || state.originFilter !== "all" || state.statusFilter !== "all")
      const empty = h(
        "div",
        { class: "skills-state" },
        h("strong", {
          text: filtered
            ? L("没有符合当前搜索和筛选的技能。", "No skills match the current search and filters.")
            : L("还没有可用技能。", "No skills are available yet."),
        }),
        filtered
          ? h(
              "button",
              {
                type: "button",
                onclick: () => {
                  state.query = ""
                  state.originFilter = "all"
                  state.statusFilter = "all"
                  const search = doc.getElementById("skills-search")
                  const origin = doc.getElementById("skills-filter-origin")
                  const status = doc.getElementById("skills-filter-status")
                  if (search) search.value = ""
                  if (origin) origin.value = "all"
                  if (status) status.value = "all"
                  renderList("skills-search")
                },
              },
              L("清除筛选", "Clear filters"),
            )
          : h(
              "div",
              { class: "skills-empty-actions" },
              h(
                "button",
                { type: "button", class: "primary", onclick: requestOpenCreate },
                L("新建技能", "New skill"),
              ),
              h(
                "button",
                {
                  type: "button",
                  onclick: () => {
                    const details = doc.getElementById("skills-tool-import")
                    if (details) {
                      details.open = true
                      details.scrollIntoView?.({ block: "nearest" })
                      focusElement("skills-import-browse")
                    }
                  },
                },
                L("本地导入", "Import locally"),
              ),
            ),
      )
      host.append(empty)
      if (focusId) focusElement(focusId)
      return
    }
    const list = h("div", { class: "skills-list" })
    for (const entry of items) {
      const name = entry.name
      const open = state.view?.kind === "detail" && state.view.name === name
      const busy = state.toggleBusy.has(name)
      const titleId = `skills-title-${name}`
      const tplLabel = localized(entry.template?.label)
      const description =
        entry.description || entry.summary || localized(entry.template?.summary) || L("暂无描述。", "No description.")
      const secondarySummary =
        entry.description && entry.summary && entry.summary !== entry.description ? entry.summary : ""
      const tags = Array.isArray(entry.tags) ? entry.tags : []
      const visibleTags = tags.slice(0, 6)
      const hiddenTagCount = tags.length - visibleTags.length
      const locked = entry.canToggle !== true || (!entry.enabled && entry.lockReason)
      const row = h("article", {
        class: `skills-row${open ? " is-open" : ""}`,
        "aria-labelledby": titleId,
      })
      const badges = [
        badge(originLabel(entry.origin), entry.origin === "user" ? "accent" : "neutral"),
        badge(entry.enabled ? L("已启用", "Enabled") : L("已停用", "Disabled"), entry.enabled ? "ok" : "neutral"),
      ]
      if (entry.recommended) badges.push(badge(L("推荐", "Recommended"), "accent"))
      if (entry.permissionAction === "deny") badges.push(badge(L("权限拒绝", "Permission denied"), "danger"))
      if (entry.catalogStatus === "blocked") badges.push(badge(L("目录已阻止", "Blocked"), "danger"))
      if (entry.disabledBy === "project") badges.push(badge(L("项目停用", "Disabled by project"), "warning"))
      const main = h(
        "div",
        { class: "skills-row-main" },
        h(
          "div",
          { class: "skills-row-title" },
          h("h3", { id: titleId, text: name }),
          tplLabel ? h("span", { class: "skills-template-name", text: tplLabel }) : null,
        ),
        h("div", { class: "skills-badge-row" }, badges),
        h("p", { class: "skills-row-description", text: description }),
        secondarySummary ? h("p", { class: "skills-row-summary", text: secondarySummary }) : null,
        h(
          "div",
          { class: "skills-row-meta" },
          entry.category
            ? h(
                "span",
                { class: "skills-meta-pair" },
                h("span", { class: "muted", text: L("类别 ", "Category ") }),
                h("span", { text: entry.category }),
              )
            : null,
          visibleTags.map((tag) => h("span", { class: "skills-tag", text: tag })),
          hiddenTagCount > 0
            ? h("span", { class: "skills-tag-more", text: L(`+${hiddenTagCount} 个标签`, `+${hiddenTagCount} tags`) })
            : null,
        ),
        locked
          ? h("p", { class: "skills-lock-note", text: lockLabel(entry.lockReason) })
          : null,
      )
      const switchInput = h("input", {
        id: `skills-switch-${name}`,
        type: "checkbox",
        class: "switch-input",
        role: "switch",
        checked: entry.enabled === true,
        disabled: locked || busy,
        "aria-label": entry.enabled
          ? L(`停用 ${name}`, `Disable ${name}`)
          : L(`启用 ${name}`, `Enable ${name}`),
        onchange: (event) => void toggleSkill(entry, event.currentTarget.checked === true),
      })
      const actions = h(
        "div",
        { class: "skills-row-actions" },
        h(
          "label",
          { class: "skills-switch-wrap", for: `skills-switch-${name}` },
          switchInput,
          h(
            "span",
            { class: "skills-switch-text", "aria-live": "polite" },
            busy
              ? L("处理中…", "Working…")
              : entry.enabled
                ? L("已启用", "Enabled")
                : L("已停用", "Disabled"),
          ),
        ),
        h(
          "button",
          {
            type: "button",
            class: "ghost skills-row-button",
            id: `skills-details-${name}`,
            "aria-expanded": open ? "true" : "false",
            "aria-controls": `skills-detail-${name}`,
            onclick: () => void openDetails(entry),
          },
          open ? L("收起", "Hide") : L("详情", "Details"),
        ),
        entry.editable
          ? h(
              "button",
              {
                type: "button",
                class: "ghost skills-row-button",
                id: `skills-edit-${name}`,
                onclick: () => void requestOpenEditor(entry),
              },
              L("编辑", "Edit"),
            )
          : null,
        entry.removable
          ? h(
              "button",
              {
                type: "button",
                class: "ghost skills-row-button",
                id: `skills-remove-${name}`,
                onclick: () => requestRemove(entry),
              },
              L("移除", "Remove"),
            )
          : null,
      )
      row.append(main, actions)
      list.append(row)
      if (open) {
        const detail = renderDetailPanel(entry)
        if (detail) list.append(detail)
      }
      if (state.removeConfirm === name) list.append(renderRemoveConfirm(entry))
    }
    host.append(list)
    if (focusId) focusElement(focusId)
  }

  async function loadSkills({ quiet = false } = {}) {
    const seq = ++state.loadSeq
    state.loading = true
    if (!quiet) {
      state.loadError = ""
      renderList()
    }
    updateRefreshControls()
    let result
    try {
      result = await ctx.invoke("skills.list", {})
    } catch (error) {
      result = { ok: false, detail: errorText(error, "list_failed") }
    }
    if (seq !== state.loadSeq) return false
    state.loading = false
    if (isRecord(result) && result.ok === true) {
      state.data = {
        skills: Array.isArray(result.skills) ? result.skills : [],
        templates: Array.isArray(result.templates) ? result.templates : [],
      }
      state.loadError = ""
      updateRefreshControls()
      renderTemplates()
      renderList()
      return true
    }
    const message = failureText(result, "list_failed")
    if (quiet && state.data) {
      setFeedback(
        "warning",
        L("变更已提交，但刷新技能列表失败：", "The change was submitted, but refreshing skills failed: ") + message,
      )
      updateRefreshControls()
      renderTemplates()
      renderList()
    } else if (state.data) {
      setFeedback("error", message)
      updateRefreshControls()
      renderList()
    } else {
      state.loadError = message
      updateRefreshControls()
      renderTemplates()
      renderList()
    }
    return false
  }

  const page = buildShell()
  root.replaceChildren(page)
  syncImportControls()
  renderImportStatus()
  syncInstallControls()
  renderInstallStatus()
  renderTemplates()
  renderList()
  await loadSkills()
}
