const TEXT = {
  zh: {
    lead: "受保护的程序和文档在修改前会先留存本地快照。回滚只替换所选文件，不删除版本，也不调用模型。",
    hint: "只处理项目内的纯文本程序与文档。原始数据、二进制、疑似凭据和链接不读取；新建文件不会被自动删除。",
    refresh: "刷新版本",
    loading: "正在读取本地版本记录…",
    loadFailed: "未能读取本地版本记录。",
    retry: "重试",
    emptyTitle: "还没有受保护的版本。",
    emptyBody: "当受控编辑或替换改动支持的程序或文档时，修改前的内容会出现在这里，供你核对和手工回滚。",
    columns: ["文件", "保存时间", "大小", "状态", "来源", "操作"],
    caption: "本地版本记录",
    status: {current: "当前内容", available: "可回滚", "new-file": "新建文件", unavailable: "备份不可用"},
    kindCreated: "不自动删除",
    restoredLabel: "新建文件留存",
    currentAction: "当前已是此版本",
    restoreAction: "回滚到此版本",
    confirming: "等待确认…",
    restoreTitle: "回滚文件？",
    restored: (path, backupId) => `已把 ${path} 回滚到所选版本；回滚前内容已另存备份${backupId ? `（${backupId}）` : ""}。`,
    already: (path) => `${path} 已与所选版本一致，无需写入。`,
    cancelled: "已取消，文件没有改动。",
    failed: "回滚没有完成，请查看下方原因。",
    runsTitle: "按运行回滚",
    runsBody: "把同一次受控编辑或替换涉及的既有文件恢复到修改前。发生分叉、无法保护或属于新建的文件会跳过并保留。",
    runNewOnly: "仅记录到新建文件；不会自动删除。",
    runAction: "回滚此次修改",
    runConfirming: "等待确认…",
    runTitle: "按运行回滚",
    runRestored: (n) => `已回滚 ${n} 个既有文件。`,
    runSkipped: (n) => `${n} 个文件未覆盖：新建文件保留，分叉或不安全的目标已跳过。`,
    runCancelled: "已取消，没有回滚任何文件。",
    runCount: (n) => `${n} 个文件有版本记录`,
    reasonFallback: "受控修改",
    origin: {
      "before-edit": "原生编辑前",
      "after-edit": "原生编辑后",
      "new-after-edit": "原生新建",
      "replace-before": "替换前",
      "replace-after": "替换后",
      "restore-backup": "回滚前备份",
    },
    digest: "内容摘要",
    run: "运行",
    fork: "当前文件在受保护轨迹外发生变化；回滚将被拒绝，不会覆盖分叉。",
    newFileNote: "此记录用于留存新建内容。工具不会自动删除新件；请手动检查处理。",
    unavailableNote: "备份内容不完整，不能用于回滚。",
  },
  en: {
    lead: "Protected programs and documents are snapshotted locally before changes. Rollback replaces only the selected file; it never deletes versions or calls a model.",
    hint: "Only plain-text programs and documents inside this project are handled. Raw data, binaries, credential-like files, and links are not read; newly created files are never deleted automatically.",
    refresh: "Refresh versions",
    loading: "Reading local version records…",
    loadFailed: "The local version records could not be read.",
    retry: "Try again",
    emptyTitle: "No protected versions yet.",
    emptyBody: "When a controlled edit or replacement changes a supported program or document, its earlier content appears here for review and manual rollback.",
    columns: ["File", "Saved", "Size", "Status", "Source", "Action"],
    caption: "Local version records",
    status: {current: "Current content", available: "Restorable", "new-file": "New file", unavailable: "Backup unavailable"},
    kindCreated: "Not deleted",
    restoredLabel: "New file retained",
    currentAction: "Already current",
    restoreAction: "Restore this version",
    confirming: "Waiting for confirmation…",
    restoreTitle: "Restore file?",
    restored: (path, backupId) => `Restored ${path} to the selected version. The previous content was backed up${backupId ? ` (${backupId})` : ""}.`,
    already: (path) => `${path} already matches this version; nothing was written.`,
    cancelled: "Cancelled. No file was changed.",
    failed: "Rollback did not finish. See the reason below.",
    runsTitle: "Restore by run",
    runsBody: "Return existing files changed by one controlled edit or replacement to their before-edit content. Forked, unsafe, and newly created files are skipped and kept.",
    runNewOnly: "Only newly created files are recorded here; they are not deleted automatically.",
    runAction: "Restore this run",
    runConfirming: "Waiting for confirmation…",
    runTitle: "Restore by run",
    runRestored: (n) => `${n} existing file${n === 1 ? "" : "s"} restored.`,
    runSkipped: (n) => `${n} file${n === 1 ? "" : "s"} not overwritten: new files are kept, and forked or unsafe targets were skipped.`,
    runCancelled: "Cancelled. No files were restored.",
    runCount: (n) => `${n} file${n === 1 ? "" : "s"} with version records`,
    reasonFallback: "Controlled change",
    origin: {
      "before-edit": "Before native edit",
      "after-edit": "After native edit",
      "new-after-edit": "Created natively",
      "replace-before": "Before replacement",
      "replace-after": "After replacement",
      "restore-backup": "Backup before restore",
    },
    digest: "Content digest",
    run: "Run",
    fork: "The current file changed outside the protected history. Rollback is refused and will not overwrite this fork.",
    newFileNote: "This record preserves the created content. Tools never delete a new file automatically; review and handle it manually.",
    unavailableNote: "The backup content is incomplete and cannot be restored.",
  },
}

export async function render(container, api) {
  const zh = api.zh !== false
  const c = zh ? TEXT.zh : TEXT.en
  const dateFormat = new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"})
  const root = document.createElement("div")
  root.className = "versions-page"
  container.replaceChildren(root)
  let versions = []
  let loading = true
  let loadError = ""
  let note = null
  const pending = new Set()
  let alive = !api.signal?.aborted

  const h = (tag, props = {}, ...children) => {
    const node = document.createElement(tag)
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue
      if (key === "className") node.className = value
      else if (key === "text") node.textContent = String(value)
      else if (key === "onClick") node.addEventListener("click", value)
      else node.setAttribute(key, value === true ? "" : String(value))
    }
    node.append(...children.filter(child => child !== null && child !== undefined && child !== false))
    return node
  }

  const formatSize = size => {
    if (!Number.isFinite(size) || size < 0) return "—"
    if (size < 1024) return `${size} B`
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(size < 10240 ? 1 : 0)} KB`
    return `${(size / (1024 * 1024)).toFixed(1)} MB`
  }
  const shortId = id => id.length > 18 ? `${id.slice(0, 15)}…` : id
  const statusTone = status => status === "current" ? "versions-status is-current" : status === "new-file" ? "versions-status is-new" : status === "unavailable" ? "versions-status is-bad" : "versions-status is-available"

  function noticeFromNote() {
    if (!note) return null
    return h("div", {className: `versions-note ${note.tone || "info"}`, role: note.tone === "bad" ? "alert" : "status", "aria-live": "polite"}, note.text)
  }

  async function load() {
    loading = true
    render()
    try {
      const rows = await api.call("versions.list", {})
      if (!alive) return
      if (!Array.isArray(rows)) throw new Error(c.loadFailed)
      versions = rows.filter(row => row && typeof row.id === "string" && typeof row.path === "string")
      loadError = ""
    } catch (error) {
      if (!alive) return
      loadError = error?.message || c.loadFailed
    } finally {
      loading = false
      if (alive) render()
    }
  }

  async function restore(row) {
    const key = "v:" + row.id
    if (pending.has(key)) return
    pending.add(key)
    note = null
    render()
    try {
      const result = await api.call("versions.restore", {id: row.id})
      if (!alive) return
      if (result?.cancelled) note = {tone: "info", text: c.cancelled}
      else if (result?.restored) {
        note = {tone: "ok", text: result.unchanged ? c.already(row.path) : c.restored(row.path, result.backupId ? shortId(result.backupId) : "")}
        api.toast(note.text)
      } else note = {tone: "info", text: c.cancelled}
    } catch (error) {
      if (!alive) return
      note = {tone: "bad", text: error?.message || c.failed}
    } finally {
      pending.delete(key)
      if (alive) await load()
    }
  }

  async function restoreRun(runId, key) {
    if (pending.has(key)) return
    pending.add(key)
    note = null
    render()
    try {
      const result = await api.call("versions.restoreRun", {runId})
      if (!alive) return
      if (result?.cancelled) note = {tone: "info", text: c.runCancelled}
      else {
        const restored = Array.isArray(result?.restored) ? result.restored.length : 0
        const skipped = Array.isArray(result?.skipped) ? result.skipped.length : 0
        const parts = []
        if (restored) parts.push(c.runRestored(restored))
        if (skipped) parts.push(c.runSkipped(skipped))
        const text = parts.join(" ") || c.runCancelled
        note = {tone: skipped && !restored ? "info" : "ok", text}
        if (restored) api.toast(text)
      }
    } catch (error) {
      if (!alive) return
      note = {tone: "bad", text: error?.message || c.failed}
    } finally {
      pending.delete(key)
      if (alive) await load()
    }
  }

  function render() {
    const header = h("header", {className: "versions-head"},
      h("p", {className: "versions-lead", text: c.lead}),
      h("button", {type: "button", className: "quiet versions-refresh", text: loading ? "…" : c.refresh, disabled: loading || pending.size > 0, "aria-label": c.refresh, onClick: () => { if (!loading && !pending.size) void load() }}),
    )
    const hint = h("p", {className: "versions-hint", text: c.hint})
    const noteNode = noticeFromNote()

    if (loading && versions.length === 0) {
      root.setAttribute("aria-busy", "true")
      root.replaceChildren(header, hint, h("p", {className: "versions-loading", role: "status", text: c.loading}))
      return
    }
    root.removeAttribute("aria-busy")
    if (loadError && versions.length === 0) {
      root.replaceChildren(header, hint, h("div", {className: "notice bad versions-error", role: "alert"}, h("p", {text: loadError}), h("button", {type: "button", text: c.retry, onClick: () => void load()})))
      return
    }
    const body = []
    if (noteNode) body.push(noteNode)
    if (loadError) body.push(h("div", {className: "notice bad versions-error", role: "alert"}, h("p", {text: loadError}), h("button", {type: "button", text: c.retry, onClick: () => void load()})))
    if (versions.length === 0) {
      body.push(h("div", {className: "empty versions-empty"}, h("h3", {text: c.emptyTitle}), h("p", {text: c.emptyBody})))
    } else {
      const rows = versions.map(row => {
        const meta = row.status === "new-file" ? c.newFileNote : row.status === "unavailable" ? c.unavailableNote : row.forked ? c.fork : ""
        const disableRestore = row.kind === "created" || row.status === "unavailable" || row.status === "current" || pending.size > 0
        let actionNode
        if (row.kind === "created") actionNode = h("span", {className: "versions-action-note", text: c.kindCreated})
        else if (row.status === "current") actionNode = h("span", {className: "versions-action-note", text: c.currentAction})
        else if (row.status === "unavailable") actionNode = h("span", {className: "versions-action-note", text: c.status.unavailable})
        else actionNode = h("button", {type: "button", className: "versions-restore", disabled: disableRestore, text: pending.has("v:" + row.id) ? c.confirming : c.restoreAction, onClick: () => void restore(row)})
        const source = h("div", {className: "versions-source"},
          h("span", {className: "versions-reason", text: row.reason || c.reasonFallback}),
          row.origin && c.origin[row.origin] ? h("span", {className: "versions-origin", text: c.origin[row.origin]}) : null,
          row.runId ? h("span", {className: "versions-run-id", title: row.runId, text: `${c.run} ${shortId(row.runId)}`}) : null,
          h("span", {className: "versions-digest", title: row.digest || "", text: row.digest ? `${c.digest} ${row.digest.slice(0, 12)}` : ""}),
        )
        return h("tr", {className: "versions-row", "data-status": row.status},
          h("td", {className: "versions-file"}, h("code", {className: "versions-path", text: row.path}), meta ? h("span", {className: "versions-row-note", text: meta}) : null),
          h("td", {className: "versions-date"}, h("time", {datetime: new Date(row.createdAt).toISOString(), title: new Date(row.createdAt).toISOString(), text: dateFormat.format(row.createdAt)})),
          h("td", {className: "versions-size", text: formatSize(row.size)}),
          h("td", {className: "versions-state-cell"}, h("span", {className: statusTone(row.status), text: c.status[row.status] || row.status})),
          h("td", {className: "versions-source-cell"}, source),
          h("td", {className: "versions-action-cell"}, actionNode),
        )
      })
      body.push(h("div", {className: "versions-table-wrap"}, h("table", {className: "versions-table"},
        h("caption", {className: "versions-caption", text: c.caption}),
        h("thead", {}, h("tr", {}, ...c.columns.map(label => h("th", {scope: "col", text: label})))),
        h("tbody", {}, ...rows),
      )))
      const groups = new Map()
      for (const row of versions) {
        if (!row.runId) continue
        if (!groups.has(row.runId)) groups.set(row.runId, [])
        groups.get(row.runId).push(row)
      }
      if (groups.size) {
        const runRows = [...groups.entries()].sort((left, right) => Math.max(...right[1].map(row => row.createdAt)) - Math.max(...left[1].map(row => row.createdAt))).map(([runId, entries]) => {
          const key = "r:" + runId
          const paths = [...new Set(entries.map(row => row.path))]
          const onlyNew = entries.every(row => row.kind === "created")
          const reason = entries.find(row => row.reason)?.reason || c.reasonFallback
          const busy = pending.has(key)
          return h("li", {className: "versions-run-row", "data-run": runId},
            h("div", {className: "versions-run-copy"},
              h("strong", {text: reason}),
              h("span", {className: "versions-run-meta", text: `${c.runCount(paths.length)} · ${c.run} ${shortId(runId)}`}),
              h("span", {className: "versions-run-paths", title: paths.join("\n"), text: paths.join(" · ")}),
              onlyNew ? h("span", {className: "versions-run-meta", text: c.runNewOnly}) : null,
            ),
            onlyNew ? h("span", {className: "versions-action-note", text: c.kindCreated}) : h("button", {type: "button", className: "versions-run-restore", disabled: busy || pending.size > 0 && !busy, text: busy ? c.runConfirming : c.runAction, onClick: () => void restoreRun(runId, key)}),
          )
        })
        body.push(h("section", {className: "versions-runs", "aria-labelledby": "versions-runs-title"},
          h("h3", {id: "versions-runs-title", text: c.runsTitle}),
          h("p", {className: "versions-runs-copy", text: c.runsBody}),
          h("ul", {className: "versions-run-list"}, ...runRows),
        ))
      }
    }
    root.replaceChildren(header, hint, ...body)
  }

  const onAbort = () => { alive = false }
  api.signal?.addEventListener("abort", onAbort, {once: true})
  await load()
  return () => {
    alive = false
    api.signal?.removeEventListener("abort", onAbort)
  }
}
