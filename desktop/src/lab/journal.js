const PAGE_META = {
  home: ["继续研究", "Continue"],
  claims: ["结论与证据", "Claims and evidence"],
  results: ["成果", "Results"],
  tasks: ["任务", "Tasks"],
  numbers: ["数值核对", "Number check"],
  review: ["独立审查", "Independent review"],
  flows: ["工作流", "Workflows"],
  handoff: ["交接", "Handoff"],
  schedule: ["追踪与提醒", "Tracking & reminders"],
  library: ["文献", "Library"],
  reports: ["科研表达", "Reports"],
  relay: ["AI 协作", "AI collaboration"],
  journal: ["工作回执与时间线", "Work journal and timeline"],
  versions: ["版本与回滚", "Versions and rollback"],
}

const STATUS = {
  done: ["已完成", "Done", "ok"],
  failed: ["没做成", "Failed", "bad"],
  pending: ["等待中", "Waiting", "warn"],
  stopped: ["已停止", "Stopped", "warn"],
  skipped: ["已跳过", "Skipped", ""],
  unknown: ["无法确认", "Unknown", ""],
}

const ACTORS = {
  user: ["你", "You"],
  assistant: ["AI 助手", "AI assistant"],
  worker: ["后台助手", "Background helper"],
}

const STATUS_ORDER = ["failed", "pending", "stopped", "unknown", "done", "skipped"]

function textOf(value) {
  return typeof value === "string" ? value : ""
}

function trimText(value) {
  return textOf(value).trim()
}

function finiteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

export async function render(container, api) {
  const doc = container.ownerDocument || document
  const zh = Boolean(api?.zh)
  const t = (zhText, enText) => (zh ? zhText : enText)
  const locale = zh ? "zh-CN" : "en-US"
  const signal = api?.signal
  let disposed = Boolean(signal?.aborted)
  const alive = () => !disposed && !signal?.aborted
  if (disposed) return () => {}

  const state = api?.state && typeof api.state === "object" ? api.state : {}
  const projectId = trimText(state.id)
  const projectName = trimText(state.name) || t("当前项目", "Current project")
  let events = []
  let eventsState = "loading"
  let eventsError = ""
  let eventsSeq = 0
  let sessionUsage = null
  let sessionState = "idle"
  let sessionError = ""
  let sessionSeq = 0
  let magpieUsage = null
  let magpieState = "idle"
  let magpieError = ""
  let magpieSeq = 0
  const requestedRunId = trimText(api?.params?.runId)
  let requestedRunHandled = false
  let manualRecipeSeq = 0
  const busy = new Set()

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

  const setButtonBusy = (button, active, busyText, idleText) => {
    if (!button) return
    button.disabled = active
    if (active) {
      button.setAttribute("aria-busy", "true")
      button.textContent = busyText
    } else {
      button.removeAttribute("aria-busy")
      button.textContent = idleText
    }
  }

  const formatTime = value => {
    const number = typeof value === "number" ? value : Number(value)
    if (!Number.isFinite(number)) return t("时间未记录", "Time not recorded")
    const date = new Date(number)
    if (!Number.isFinite(date.getTime())) return t("时间未记录", "Time not recorded")
    try {
      return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(date)
    } catch {
      return date.toISOString()
    }
  }

  const dayKey = value => {
    const date = new Date(value)
    if (!Number.isFinite(date.getTime())) return "unknown-day"
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
  }

  const dayLabel = value => {
    const date = new Date(value)
    if (!Number.isFinite(date.getTime())) return t("日期未记录", "Date not recorded")
    try {
      return new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", day: "numeric" }).format(date)
    } catch {
      return dayKey(value)
    }
  }

  const formatDuration = value => {
    const ms = finiteNumber(value)
    if (ms === null || ms < 0) return t("未记录用时", "Duration not recorded")
    if (ms < 1000) return t("不到 1 秒", "Under 1 second")
    if (ms < 60000) {
      const seconds = ms / 1000
      return t(`${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} 秒`, `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} sec`)
    }
    const minutes = Math.floor(ms / 60000)
    let seconds = Math.round((ms % 60000) / 1000)
    let totalMinutes = minutes
    if (seconds === 60) {
      totalMinutes += 1
      seconds = 0
    }
    return t(`${totalMinutes} 分 ${seconds} 秒`, `${totalMinutes} min ${seconds} sec`)
  }

  const formatCount = (value, unitZh = "", unitEn = "") => {
    const number = finiteNumber(value)
    if (number === null) return t("未返回", "Not reported")
    const text = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(number)
    return zh ? `${text}${unitZh ? ` ${unitZh}` : ""}` : `${text}${unitEn ? ` ${unitEn}` : ""}`
  }

  const formatCost = (cost, currency) => {
    const value = finiteNumber(cost)
    if (value === null) return t("未返回", "Not reported")
    let text
    if (value > 0 && value < 0.000001) text = value.toExponential(2)
    else text = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }).format(value)
    const unit = zh ? ({ USD: "美元", CNY: "人民币" }[currency] || currency) : currency
    return unit ? `${text} ${unit}` : text
  }

  const effortLabel = effort => {
    if (!zh) return effort
    return ({ minimal: "极简", low: "较低", medium: "适中", high: "较高", xhigh: "很高", max: "最高" }[effort] || effort)
  }

  const statusInfo = status => {
    const key = textOf(status)
    const item = STATUS[key]
    return item ? { key, label: item[zh ? 0 : 1], tone: item[2] } : { key: "unknown", label: t("无法确认", "Unknown"), tone: "" }
  }

  const badge = (text, tone = "") => make("span", { className: `badge journal-badge ${tone}`.trim(), text })

  const actorLabel = actor => {
    const value = textOf(actor)
    const item = ACTORS[value]
    return item ? item[zh ? 0 : 1] : value || t("其他来源", "Other source")
  }

  const pageLabel = page => {
    const item = PAGE_META[textOf(page)]
    return item ? item[zh ? 0 : 1] : ""
  }

  const statusCounts = list => {
    const counts = new Map()
    for (const event of list) {
      const key = statusInfo(event.status).key
      counts.set(key, (counts.get(key) || 0) + 1)
    }
    return counts
  }

  const statusBadges = (list, compact = false) => {
    const counts = statusCounts(list)
    const nodes = []
    for (const key of STATUS_ORDER) {
      const count = counts.get(key)
      if (!count) continue
      const info = statusInfo(key)
      nodes.push(badge(compact ? t(`${info.label} ${count}`, `${info.label} ${count}`) : info.label, info.tone))
    }
    return nodes
  }

  const normalizeEvent = raw => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
    const id = trimText(raw.id)
    if (!id) return null
    const at = finiteNumber(raw.at) ?? (Number.isFinite(Date.parse(textOf(raw.at))) ? Date.parse(textOf(raw.at)) : 0)
    const status = STATUS[textOf(raw.status)] ? raw.status : "unknown"
    return {
      id,
      runId: trimText(raw.runId),
      at,
      actor: textOf(raw.actor) || "unknown",
      action: trimText(raw.action),
      page: trimText(raw.page),
      title: trimText(raw.title),
      status,
      detail: textOf(raw.detail).trim(),
      durationMs: finiteNumber(raw.durationMs),
      files: Array.isArray(raw.files) ? raw.files.map(trimText).filter(Boolean) : [],
      model: trimText(raw.model),
      effort: trimText(raw.effort),
      sessionID: trimText(raw.sessionID),
      claimId: trimText(raw.claimId),
      commandId: trimText(raw.commandId),
      versionId: trimText(raw.versionId ?? raw.version ?? raw.artifactId ?? ""),
      projectKey: trimText(raw.projectId ?? raw.project ?? ""),
      projectName: trimText(raw.projectName ?? ""),
    }
  }

  const displayTitle = event => {
    if (event.title) return event.title
    const page = pageLabel(event.page)
    if (page) return t(`在「${page}」中的操作`, `Action in ${page}`)
    return t("记录了一次操作", "Recorded an action")
  }

  const buildGroups = list => {
    const projects = new Map()
    for (const event of list) {
      const pk = event.projectKey || projectId || "__current__"
      if (!projects.has(pk)) {
        projects.set(pk, {
          key: pk,
          name: event.projectName || (pk === (projectId || "__current__") ? projectName : pk),
          events: [],
          batches: new Map(),
        })
      }
      const project = projects.get(pk)
      project.events.push(event)
      const batchKey = event.runId ? `run:${event.runId}` : `day:${dayKey(event.at)}`
      if (!project.batches.has(batchKey)) {
        project.batches.set(batchKey, { key: batchKey, runId: event.runId, events: [], latestAt: 0 })
      }
      const batch = project.batches.get(batchKey)
      batch.events.push(event)
      batch.latestAt = Math.max(batch.latestAt, event.at || 0)
    }
    const projectsList = [...projects.values()].map(project => {
      const batches = [...project.batches.values()].map(batch => {
        const steps = [...batch.events].sort((a, b) => (a.at || 0) - (b.at || 0))
        const titles = [...new Set(steps.map(displayTitle))]
        const latest = steps[steps.length - 1]
        const anchor = steps[0]?.at || latest?.at || 0
        const title = batch.runId
          ? titles.length === 1
            ? titles[0]
            : t(`这一轮操作 · ${steps.length} 步`, `This batch · ${steps.length} steps`)
          : t(`${dayLabel(anchor)}的零散操作`, `Individual actions · ${dayLabel(anchor)}`)
        const subtitle = batch.runId && titles.length > 1
          ? t(`最近一步：${displayTitle(latest)}`, `Latest step: ${displayTitle(latest)}`)
          : latest?.detail && titles.length === 1
            ? latest.detail
            : ""
        const durations = steps.map(step => step.durationMs).filter(value => value !== null && value >= 0)
        return { ...batch, steps, title, subtitle, anchor, durationMs: durations.length ? durations.reduce((sum, value) => sum + value, 0) : null }
      }).sort((a, b) => b.latestAt - a.latestAt)
      return { ...project, batches }
    }).sort((a, b) => (b.events[0]?.at || 0) - (a.events[0]?.at || 0))
    return projectsList
  }

  const root = make("section", { className: "journal-page", attrs: { "aria-label": t("工作回执与时间线", "Work journal and timeline") } })
  container.replaceChildren(root)
  if (!projectId) {
    root.append(make("p", { className: "empty journal-empty", text: t("请先选择一个项目，再查看工作回执。", "Choose a project first to view its work journal.") }))
    return () => { disposed = true }
  }

  const flashHost = make("div", { className: "journal-flash-host", attrs: { "aria-live": "polite" } })
  const setFlash = (tone, text) => {
    if (!alive()) return
    flashHost.replaceChildren()
    if (!text) return
    const cls = tone === "error" ? "bad" : tone === "warn" ? "warn" : tone === "success" ? "ok" : ""
    flashHost.append(make("div", { className: `notice journal-flash ${cls}`.trim(), attrs: { role: tone === "error" ? "alert" : "status" } },
      make("p", { className: "journal-flash-text", text }),
      make("button", {
        className: "quiet journal-small-button",
        props: { type: "button" },
        text: t("关闭", "Dismiss"),
        on: { click: () => flashHost.replaceChildren() },
      }),
    ))
  }

  const refreshEventsButton = make("button", {
    className: "quiet journal-small-button",
    props: { type: "button", disabled: true },
    attrs: { "data-journal-action": "refresh" },
    text: t("刷新记录", "Refresh"),
    on: { click: () => void loadEvents() },
  })
  const exportAllButton = make("button", {
    props: { type: "button", disabled: true },
    attrs: { "data-journal-action": "export-all" },
    text: t("导出全部记录", "Export all"),
  })
  const exportAllHost = make("div", { className: "journal-export-host" })
  const header = make("header", { className: "journal-header" },
    make("div", { className: "journal-header-copy" },
      make("p", {
        className: "journal-lead",
        text: t(
          "这里按时间列出你在工作台做过的事，以及 AI 助手或它派出的后台任务替你完成的步骤。每条回执只说明当时发生了什么，不是聊天全文，也不能代替实验验证或独立审查。",
          "This page lists what you did in the workbench over time, along with steps completed by an AI assistant or a background task it started. Each receipt says what happened then; it is not the full chat and cannot replace experimental verification or independent review.",
        ),
      }),
      make("p", {
        className: "journal-hint",
        text: t("操作记录来自工作台的实际回执。默认只显示简报，展开一轮操作可看步骤、去向和可再次使用的步骤草稿。", "Records come from real workbench receipts. The default view is a brief summary; expand a batch to see steps, links and a reusable step draft."),
      }),
    ),
    make("div", { className: "journal-header-actions" }, refreshEventsButton, exportAllButton),
  )
  const summaryHost = make("div", { className: "journal-summary-host" })
  const usageHost = make("div", { className: "journal-usage-host" })
  const timelineHost = make("div", { className: "journal-timeline-host" })
  root.append(header, flashHost, exportAllHost, summaryHost, usageHost, timelineHost)

  const copyText = async (value, successText) => {
    const text = textOf(value)
    if (!text) return
    const key = `copy:${text}`
    if (busy.has(key)) return
    busy.add(key)
    try {
      await api.call("core.copy", { text })
      if (!alive()) return
      try { api.toast?.(successText) } catch {}
      setFlash("success", successText)
    } catch (error) {
      if (!alive()) return
      setFlash("error", errorMessage(error, t("复制失败，请稍后重试。", "Copy failed. Try again.")))
    } finally {
      busy.delete(key)
    }
  }

  const revealFile = async (filePath, button) => {
    const path = trimText(filePath)
    if (!path) return
    const key = `reveal:${path}`
    if (busy.has(key)) return
    busy.add(key)
    const idle = button?.textContent || t("定位文件", "Locate file")
    if (button) {
      button.disabled = true
      button.setAttribute("aria-busy", "true")
      button.textContent = t("正在定位…", "Locating…")
    }
    try {
      await api.call("core.reveal", { path })
      if (!alive()) return
      try { api.toast?.(t("已请求在文件管理器中定位。", "Asked the file manager to show it.")) } catch {}
    } catch (error) {
      if (!alive()) return
      setFlash("error", errorMessage(error, t("无法定位该文件，可能已被移动或不在当前项目中。", "Could not show that file. It may have moved or be outside this project.")))
    } finally {
      busy.delete(key)
      if (alive() && button) {
        button.disabled = false
        button.removeAttribute("aria-busy")
        button.textContent = idle
      }
    }
  }

  const paintExportResult = (host, pathReturned, prefix = "") => {
    host.replaceChildren()
    const path = trimText(pathReturned)
    if (!path) {
      host.append(make("p", { className: "journal-hint", attrs: { role: "status" }, text: t("没有保存文件，可能已取消导出。", "No file was saved; export may have been cancelled.") }))
      return
    }
    const status = make("span", { className: "journal-hint", attrs: { role: "status" } })
    const copyBtn = make("button", {
      className: "quiet journal-small-button",
      props: { type: "button" },
      text: t("复制路径", "Copy path"),
      on: { click: () => void copyText(path, t("已复制导出文件路径。", "Export path copied.")) },
    })
    host.append(make("div", { className: "journal-export-result" },
      make("p", { className: "journal-export-line" },
        make("span", { text: prefix || t("已另存到：", "Saved to: ") }),
        make("code", { className: "journal-export-path", text: path }),
      ),
      make("div", { className: "journal-inline-actions" }, copyBtn, status),
    ))
  }

  const exportJournal = async ({ runId = null, button, host, idleLabel }) => {
    const key = `export:${runId || "all"}`
    if (busy.has(key)) return
    busy.add(key)
    const idle = idleLabel || button?.textContent || t("导出", "Export")
    if (button) setButtonBusy(button, true, t("正在导出…", "Exporting…"), idle)
    host.replaceChildren(make("p", { className: "journal-hint", attrs: { role: "status" }, text: t("正在保存记录…", "Saving records…") }))
    try {
      const result = await api.call("journal.export", runId ? { runId } : {})
      if (!alive()) return
      paintExportResult(host, typeof result === "string" ? result : "", runId ? t("这一轮已另存到：", "This batch was saved to: ") : t("全部记录已另存到：", "All records were saved to: "))
      if (typeof result === "string" && result.trim()) {
        try { api.toast?.(t("记录已导出为单独文件，原记录没有改动。", "Records exported to a new file; nothing original was changed.")) } catch {}
      }
    } catch (error) {
      if (!alive()) return
      host.replaceChildren()
      const message = errorMessage(error, t("导出失败，请稍后重试。", "Export failed. Try again."))
      setFlash("error", message)
      host.append(make("p", { className: "journal-error", attrs: { role: "alert" }, text: message }))
    } finally {
      busy.delete(key)
      if (alive() && button) setButtonBusy(button, false, "", idle)
    }
  }
  exportAllButton.addEventListener("click", () => void exportJournal({ button: exportAllButton, host: exportAllHost }))

  const usageValue = (value, formatter) => {
    const formatted = formatter(value)
    return formatted === null || formatted === undefined ? t("未返回", "Not reported") : formatted
  }

  const plainUsageNote = raw => {
    const value = trimText(raw)
    if (!value || !zh) return value
    return value
      .replace(/at\s*与\s*durationMs/g, "记录时间与耗时")
      .replace(/input_tokens\s*与\s*output_tokens/g, "输入量与输出量")
      .replace(/contextEstimated\s*=\s*true/g, "已标记为估算")
      .replace(/侧车实际记录的\s*tokens?\s*计数/gi, "本机会话实际记录的词元数")
      .replace(/input\/output\b/g, "模型输入和输出")
      .replace(/\bestimatedCost\b/g, "估算费用")
      .replace(/\belapsedMs\b/g, "经过时间")
      .replace(/\bduration_ms\b/g, "单次耗时")
      .replace(/\bdurationMs\b/g, "耗时")
      .replace(/\brunId\b/g, "操作编号")
      .replace(/\bcost_usd\b/g, "费用估算值")
      .replace(/\bcontextUsed\b/g, "上下文使用量")
      .replace(/\bworkers\b/g, "后台子体数")
      .replace(/\btokens?\b/gi, "词元")
      .replace(/\bUSD\b/g, "美元")
      .replace(/\bCNY\b/g, "人民币")
      .replace(/\bCSV\b/g, "表格文件")
      .replace(/\bCLI\b/g, "喜鹊命令行工具")
      .replace(/\bMagpie\b/gi, "喜鹊")
      .replace(/\bAgent\b/g, "智能助手")
      .replace(/openscience-enhanced/g, "科研工作台")
      .replace(/\b30d\b/g, "近 30 天")
      .replace(/\bnull\b/gi, "空值")
      .replace(/\btrue\b/gi, "是")
      .replace(/侧车会话/g, "本机会话记录")
      .replace(/侧车/g, "本机记录")
      .replace(/本地本机记录/g, "本地记录")
      .replace(/本机记录列表/g, "本机会话列表")
      .replace(/目录估算/g, "价目表估算")
      .replace(/会话树/g, "这段工作对话及其后台子任务")
      .replace(/子会话/g, "后台子任务")
      .replace(/墙钟跨度/g, "实际时间跨度")
      .replace(/墙钟经过时间/g, "实际经过时间")
      .replace(/墙钟/g, "实际")
      .replace(/落盘/g, "保存")
      .replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, "$1")
  }

  const paintUsageMetrics = usage => {
    const isMagpie = usage.source === "magpie"
    const grid = make("dl", { className: "journal-usage-grid" })
    const item = (label, value) => make("div", { className: "journal-usage-item" },
      make("dt", { text: label }),
      make("dd", { text: value }),
    )
    const contextUsed = finiteNumber(usage.contextUsed)
    const contextWindow = finiteNumber(usage.contextWindow)
    let contextText = t("未返回", "Not reported")
    if (contextUsed !== null && contextWindow !== null && contextWindow > 0) {
      contextText = t(`${formatCount(contextUsed)} / ${formatCount(contextWindow)}${usage.contextEstimated ? "（估算）" : ""}`, `${formatCount(contextUsed)} / ${formatCount(contextWindow)}${usage.contextEstimated ? " (estimated)" : ""}`)
    } else if (contextUsed !== null) {
      contextText = t(`${formatCount(contextUsed)}${usage.contextEstimated ? "（估算）" : ""}`, `${formatCount(contextUsed)}${usage.contextEstimated ? " (estimated)" : ""}`)
    } else if (contextWindow !== null) {
      contextText = t(`上限 ${formatCount(contextWindow)}`, `Limit ${formatCount(contextWindow)}`)
    }
    grid.append(
      item(t("模型输入量（词元）", "Model input (tokens)"), usageValue(usage.input, value => finiteNumber(value) === null ? null : formatCount(value))),
      item(t("模型输出量（词元）", "Model output (tokens)"), usageValue(usage.output, value => finiteNumber(value) === null ? null : formatCount(value))),
      item(t("调用次数", "Model calls"), usageValue(usage.calls, value => finiteNumber(value) === null ? null : formatCount(value))),
      item(t("参与的后台子体", "Helper agents"), usageValue(usage.workers, value => finiteNumber(value) === null ? null : formatCount(value))),
      item(isMagpie ? t("请求耗时合计（不是等待时间）", "Total request time (not elapsed wait)") : t("经过时间（可能含空闲）", "Elapsed time (may include idle)"), finiteNumber(usage.elapsedMs) === null ? t("未返回", "Not reported") : formatDuration(usage.elapsedMs)),
      item(t("上下文使用", "Context used"), contextText),
      item(t("估算费用（不是正式账单）", "Estimated cost (not a bill)"), usageValue(usage.estimatedCost, value => finiteNumber(value) === null ? null : formatCost(value, usage.currency))),
    )
    const extraUsage = [
      ["cacheRead", t("缓存读取量（词元）", "Cache-read tokens")],
      ["cacheWrite", t("缓存写入量（词元）", "Cache-write tokens")],
      ["reasoning", t("推理用量（词元）", "Reasoning tokens")],
    ].filter(([key]) => finiteNumber(usage[key]) !== null)
    for (const [key, label] of extraUsage) grid.append(item(label, formatCount(usage[key])))
    const extraNote = extraUsage.length
      ? make("p", {
          className: "journal-hint journal-usage-split-note",
          text: t(
            "缓存与推理分项按明确返回的读数单列，可能已包含在输入或输出中，也可能彼此重叠，不能直接相加当作总用量。没有明确返回的分项不显示，也不记作 0。",
            "Cache and reasoning figures are listed only when explicitly reported. They may overlap with input/output or each other, so do not add them as a total. Unreported figures are omitted, not shown as zero.",
          ),
        })
      : null
    const sourceLabel = usage.source === "sidecar"
      ? t("本机工作区回执", "Local workspace receipts")
      : usage.source === "magpie"
        ? t("本机喜鹊应用统计", "Local Magpie app totals")
        : usage.source || t("未返回来源", "Source not reported")
    const scopeLabel = usage.scope === "session"
      ? t("当前会话", "This session")
      : usage.scope === "application"
        ? t("喜鹊应用整体，不是本项目", "Whole Magpie app, not this project")
        : usage.scope || t("未返回范围", "Scope not reported")
    const provenance = make("dl", { className: "journal-usage-provenance" },
      make("div", {}, make("dt", { text: t("数据来源", "Source") }), make("dd", { text: sourceLabel })),
      make("div", {}, make("dt", { text: t("统计范围", "Scope") }), make("dd", { text: scopeLabel })),
    )
    const notes = Array.isArray(usage.notes) ? usage.notes.map(plainUsageNote).filter(Boolean) : []
    return make("div", { className: "journal-usage-body" },
      grid,
      extraNote,
      provenance,
      notes.length ? make("div", { className: "journal-usage-notes" },
        make("p", { className: "journal-usage-notes-title", text: t("这些数字怎么统计的", "How these figures are scoped") }),
        make("ul", {}, notes.map(note => make("li", { text: note }))),
      ) : null,
    )
  }

  const normalizeUsage = raw => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
    return {
      source: trimText(raw.source),
      scope: trimText(raw.scope),
      input: finiteNumber(raw.input),
      output: finiteNumber(raw.output),
      contextUsed: finiteNumber(raw.contextUsed),
      contextWindow: finiteNumber(raw.contextWindow),
      contextEstimated: raw.contextEstimated === true,
      calls: finiteNumber(raw.calls),
      workers: finiteNumber(raw.workers),
      elapsedMs: finiteNumber(raw.elapsedMs),
      estimatedCost: finiteNumber(raw.estimatedCost),
      currency: trimText(raw.currency),
      cacheRead: finiteNumber(raw.cacheRead),
      cacheWrite: finiteNumber(raw.cacheWrite),
      reasoning: finiteNumber(raw.reasoning),
      notes: Array.isArray(raw.notes) ? raw.notes.map(trimText).filter(Boolean) : [],
    }
  }

  const paintUsageCard = ({ id, title, hint, scopeBadge, state, error, usage, actionLabel, busyText, canClick, onAction, note }) => {
    const headingId = `journal-usage-${id}`
    const card = make("section", { className: `journal-usage-card panel journal-usage-${id}`, attrs: { "aria-labelledby": headingId, "data-journal-usage": id } })
    const head = make("div", { className: "journal-usage-head" },
      make("div", { className: "journal-usage-titlewrap" },
        make("div", { className: "journal-usage-titleline" },
          make("h3", { className: "journal-usage-title", attrs: { id: headingId }, text: title }),
          badge(scopeBadge, id === "magpie" ? "warn" : ""),
        ),
        make("p", { className: "journal-hint", text: hint }),
      ),
      onAction
        ? make("button", {
            className: "quiet journal-small-button",
            props: { type: "button", disabled: state === "loading" || !canClick },
            attrs: { "data-journal-action": id === "magpie" ? "usage-magpie" : "usage-session" },
            text: state === "loading" ? busyText : actionLabel,
            on: { click: onAction },
          })
        : null,
    )
    const body = make("div", { className: "journal-usage-card-body" })
    if (state === "loading") {
      body.append(make("p", { className: "journal-hint journal-loading", attrs: { role: "status" }, text: busyText }))
    } else if (state === "error") {
      body.append(make("p", { className: "journal-error", attrs: { role: "alert" }, text: error || t("暂时无法读取用量，未返回的数字不会按 0 处理。", "Usage is unavailable; missing figures are not shown as zero.") }))
    } else if (state === "idle") {
      body.append(make("p", {
        className: "journal-hint journal-usage-empty",
        text: actionLabel
          ? id === "magpie"
            ? t("尚未读取。点击右上角“查看喜鹊应用统计”后才会查询；不会自动读取。", "Not read yet. Choose “View Magpie app totals” above to query it; nothing is fetched automatically.")
            : t("尚未读取。点击右上角“查看会话用量”后才会查询；不会自动发送请求。", "Not read yet. Choose “View session usage” above to query it; no request is sent automatically.")
          : "",
      }))
    } else if (!usage) {
      body.append(make("p", { className: "journal-hint journal-usage-empty", attrs: { role: "status" }, text: t("未返回可用的用量数据；不显示为 0，也不推断为免费。", "No usable usage was returned; it is not shown as zero and is not assumed free.") }))
    } else {
      body.append(paintUsageMetrics(usage))
    }
    if (note) body.append(make("p", { className: "journal-hint journal-usage-note", text: note }))
    card.append(head, body)
    return card
  }

  const paintUsage = () => {
    usageHost.replaceChildren()
    const sessionBusy = sessionState === "loading"
    const magpieBusy = magpieState === "loading"
    usageHost.append(
      paintUsageCard({
        id: "session",
        title: t("本次会话用量", "Session usage"),
        hint: t("按当前会话和可核对的子会话回执汇总，不代表整个项目或账户账单。", "Based on this session and verified child sessions, not the entire project or account bill."),
        scopeBadge: t("会话级", "Session level"),
        state: sessionState,
        error: sessionError,
        usage: sessionUsage,
        actionLabel: sessionState === "idle" ? t("查看会话用量", "View session usage") : t("重新读取", "Reload"),
        busyText: t("正在读取会话用量…", "Loading session usage…"),
        canClick: !busy.has("usage:session"),
        onAction: () => void loadSessionUsage(),
        note: t("读数以当前会话回执为准；某项没有可靠信息时显示“未返回”，不会拿估算值冒充实际值。", "Figures follow the current session receipt. When a value is unavailable it says “Not reported”; an estimate is never presented as actual usage."),
      }),
      paintUsageCard({
        id: "magpie",
        title: t("喜鹊应用总用量（单独统计）", "Magpie app totals (separate scope)"),
        hint: t("喜鹊中这个应用入口近 30 天的统计，可能包括其他项目。请勿与本次会话相加。", "Magpie totals for this app entry over 30 days may include other projects. Do not add these to session usage."),
        scopeBadge: t("喜鹊应用级", "Magpie app level"),
        state: magpieState,
        error: magpieError,
        usage: magpieUsage,
        actionLabel: magpieState === "idle" ? t("查看喜鹊应用统计", "View Magpie app totals") : magpieState === "loading" ? t("正在读取…", "Loading…") : t("重新查看喜鹊应用统计", "Reload Magpie app totals"),
        busyText: t("正在读取喜鹊应用统计…", "Loading Magpie app totals…"),
        canClick: !busy.has("usage:magpie"),
        onAction: () => void loadMagpieUsage(),
        note: t("仅在你主动点击后查询；喜鹊应用级总量不能计入会话级实耗，避免双算。", "Read only after you explicitly choose it. Magpie app totals are kept out of session usage to avoid double counting."),
      }),
    )
  }

  const loadSessionUsage = async () => {
    if (busy.has("usage:session")) return
    busy.add("usage:session")
    const seq = ++sessionSeq
    sessionState = "loading"
    sessionError = ""
    paintUsage()
    try {
      const result = await api.call("usage.summary", {})
      if (!alive() || seq !== sessionSeq) return
      sessionUsage = normalizeUsage(result)
      sessionState = "ready"
    } catch (error) {
      if (!alive() || seq !== sessionSeq) return
      sessionUsage = null
      sessionState = "error"
      sessionError = errorMessage(error, t("无法读取会话用量；未返回的数字不会按 0 处理。", "Session usage could not be read; missing figures are not treated as zero."))
    } finally {
      busy.delete("usage:session")
      if (alive() && seq === sessionSeq) paintUsage()
    }
  }

  const loadMagpieUsage = async () => {
    if (busy.has("usage:magpie")) return
    busy.add("usage:magpie")
    const seq = ++magpieSeq
    magpieState = "loading"
    magpieError = ""
    paintUsage()
    try {
      const result = await api.call("usage.summary", { magpie: true })
      if (!alive() || seq !== magpieSeq) return
      magpieUsage = normalizeUsage(result)
      magpieState = "ready"
    } catch (error) {
      if (!alive() || seq !== magpieSeq) return
      magpieUsage = null
      magpieState = "error"
      magpieError = errorMessage(error, t("无法读取喜鹊应用统计；未返回的数字不会按 0 处理。", "Magpie app totals could not be read; missing figures are not treated as zero."))
    } finally {
      busy.delete("usage:magpie")
      if (alive() && seq === magpieSeq) paintUsage()
    }
  }

  const paintSummary = () => {
    summaryHost.replaceChildren()
    if (eventsState !== "ready" || !events.length) return
    const groups = buildGroups(events)
    const badgeList = statusBadges(events)
    const latest = events[0]
    summaryHost.append(make("section", { className: "journal-brief panel", attrs: { "aria-label": t("记录简报", "Journal brief") } },
      make("div", { className: "journal-brief-main" },
        make("h3", { className: "journal-section-title", text: t("记录简报", "At a glance") }),
        make("p", { className: "journal-brief-line", text: t(
          `共 ${events.length} 条回执，分布在 ${groups.length} 个项目、${groups.reduce((sum, group) => sum + group.batches.length, 0)} 轮操作中。`,
          `${events.length} receipts across ${groups.length} projects and ${groups.reduce((sum, group) => sum + group.batches.length, 0)} batches.`,
        ) }),
        make("p", { className: "journal-hint", text: t(`最近一条：${displayTitle(latest)} · ${formatTime(latest.at)}`, `Latest: ${displayTitle(latest)} · ${formatTime(latest.at)}`) }),
      ),
      make("div", { className: "journal-brief-badges" }, badgeList),
    ))
  }

  const technicalDetails = event => {
    const rows = []
    const add = (label, value) => {
      if (!trimText(value)) return
      rows.push(make("div", {}, make("dt", { text: label }), make("dd", { text: value })))
    }
    add(t("操作标识", "Action key"), event.action)
    add(t("页面标识", "Page key"), event.page)
    add(t("回执编号", "Event ID"), event.id)
    add(t("批次编号", "Batch ID"), event.runId)
    add(t("会话编号", "Session ID"), event.sessionID)
    add(t("关联结论编号", "Claim ID"), event.claimId)
    add(t("命令编号", "Command ID"), event.commandId)
    add(t("版本编号", "Version ID"), event.versionId)
    if (!rows.length) return null
    return make("details", { className: "journal-technical" },
      make("summary", { text: t("更多记录信息（排查用）", "More record details (for troubleshooting)") }),
      make("dl", { className: "journal-technical-grid" }, rows),
    )
  }

  const buildJumpParams = event => {
    if (event.page === "claims") return event.claimId ? { id: event.claimId } : {}
    if (event.page === "review") return event.claimId ? { id: event.claimId } : {}
    if (event.page === "results") return event.files[0] ? { path: event.files[0] } : {}
    if (event.page === "versions") {
      const params = {}
      if (event.versionId) params.id = event.versionId
      if (event.files[0]) params.path = event.files[0]
      if (event.runId) params.runId = event.runId
      if (event.commandId) params.commandId = event.commandId
      return params
    }
    return {}
  }

  const pageJumpLabel = event => {
    const label = pageLabel(event.page)
    if (event.page === "claims" && event.claimId) return t("打开这条结论", "Open this claim")
    if (event.page === "review") return t("查看独立审查页", "Open independent review")
    if (event.page === "versions") return t("打开版本与回滚", "Open versions and rollback")
    return t(`打开「${label}」页`, `Open ${label}`)
  }

  const buildStep = event => {
    const info = statusInfo(event.status)
    const li = make("li", { className: "journal-step", attrs: { "data-status": info.key, "data-event-id": event.id } })
    const titleLine = make("div", { className: "journal-step-titleline" },
      make("strong", { className: "journal-step-title", text: displayTitle(event) }),
      badge(info.label, info.tone),
    )
    const meta = make("div", { className: "journal-step-meta" },
      make("span", { className: "journal-actor", text: actorLabel(event.actor) }),
      make("time", { className: "journal-step-time", text: formatTime(event.at), attrs: Number.isFinite(event.at) && event.at > 0 ? { datetime: new Date(event.at).toISOString() } : null }),
      event.durationMs !== null && event.durationMs >= 0 ? make("span", { className: "journal-step-duration", text: t(`用时 ${formatDuration(event.durationMs)}`, `Took ${formatDuration(event.durationMs)}`) }) : null,
      event.model ? make("span", { className: "journal-step-model", text: t(`模型 ${event.model}`, `Model ${event.model}`) }) : null,
      event.effort ? make("span", { className: "journal-step-effort", text: t(`模型投入：${effortLabel(event.effort)}`, `Effort: ${effortLabel(event.effort)}`) }) : null,
    )
    li.append(make("div", { className: "journal-step-head" },
      make("div", { className: "journal-step-main" }, titleLine, meta),
    ))
    if (event.detail) li.append(make("p", { className: "journal-step-detail", text: event.detail }))

    const jumps = make("div", { className: "journal-jumps" })
    if (event.page && event.page !== "journal" && PAGE_META[event.page]) {
      const button = make("button", {
        className: "journal-jump",
        props: { type: "button" },
        attrs: { "data-journal-jump": event.page },
        text: pageJumpLabel(event),
      })
      button.addEventListener("click", () => {
        const params = buildJumpParams(event)
        Promise.resolve(api.go(event.page, params)).catch(error => {
          if (alive()) setFlash("error", errorMessage(error, t("无法打开对应页面，请稍后重试。", "Could not open that page. Try again.")))
        })
      })
      jumps.append(button)
    }
    if (event.files.length) {
      const fileList = make("div", { className: "journal-files" })
      for (const file of event.files) {
        const revealBtn = make("button", {
          className: "quiet journal-small-button journal-file-button",
          props: { type: "button" },
          attrs: { "data-journal-file": file, title: t(`在文件管理器中定位 ${file}`, `Show ${file} in the file manager`) },
          text: t("定位文件", "Locate file"),
        })
        revealBtn.addEventListener("click", () => void revealFile(file, revealBtn))
        fileList.append(make("div", { className: "journal-file" },
          make("code", { className: "journal-file-path", text: file }),
          revealBtn,
        ))
      }
      jumps.append(fileList)
    }
    if (jumps.childNodes.length) li.append(jumps)
    const tech = technicalDetails(event)
    if (tech) li.append(tech)
    return li
  }

  const paintRecipe = (host, text, scopeKey, allManual = false) => {
    const status = make("span", { className: "journal-hint journal-inline-status", attrs: { role: "status" } })
    const copyButton = make("button", {
      className: "quiet journal-small-button",
      props: { type: "button" },
      attrs: { "data-journal-action": "copy-recipe" },
      text: t("复制步骤草案", "Copy step draft"),
      on: {
        click: async () => {
          const key = `recipe:copy:${scopeKey}`
          if (busy.has(key) || busy.has("recipe:fill:" + scopeKey)) return
          busy.add(key)
          copyButton.disabled = true
          fillButton.disabled = true
          status.textContent = ""
          status.removeAttribute("role")
          status.setAttribute("role", "status")
          try {
            await api.call("core.copy", { text })
            if (!alive()) return
            status.textContent = t("已复制。请先检查内容再使用。", "Copied. Review it before using.")
            try { api.toast?.(t("已复制步骤草案。", "Step draft copied.")) } catch {}
          } catch (error) {
            if (!alive()) return
            status.setAttribute("role", "alert")
            status.textContent = errorMessage(error, t("复制失败，请重试。", "Copy failed. Try again."))
          } finally {
            busy.delete(key)
            if (alive()) {
              copyButton.disabled = false
              fillButton.disabled = false
            }
          }
        },
      },
    })
    const fillButton = make("button", {
      className: "journal-recipe-fill",
      props: { type: "button" },
      attrs: { "data-journal-action": "fill-recipe" },
      text: t("填入原对话草稿…", "Put in original chat draft…"),
      on: {
        click: async () => {
          const key = `recipe:fill:${scopeKey}`
          if (busy.has(key) || busy.has("recipe:copy:" + scopeKey)) return
          busy.add(key)
          copyButton.disabled = true
          fillButton.disabled = true
          status.removeAttribute("role")
          status.setAttribute("role", "status")
          status.textContent = t("正在请求填入草稿…", "Requesting the draft…")
          try {
            await api.call("core.fill", { text })
            if (!alive()) return
            status.textContent = t("已请求填入原对话草稿，不会自动发送。请切回原对话检查后再发送。", "Asked to fill the original chat draft. Nothing was sent; switch back and review it before sending.")
            try { api.toast?.(t("已请求填入原对话草稿；不会自动发送。", "Requested the original chat draft; nothing was sent.")) } catch {}
          } catch (error) {
            if (!alive()) return
            status.setAttribute("role", "alert")
            status.textContent = errorMessage(error, t("无法填入原对话草稿；可先复制步骤草案，稍后手动粘贴。", "Could not fill the original chat draft. Copy the step draft and paste it manually instead."))
          } finally {
            busy.delete(key)
            if (alive()) {
              copyButton.disabled = false
              fillButton.disabled = false
            }
          }
        },
      },
    })
    host.hidden = false
    host.replaceChildren(make("div", { className: "journal-recipe" },
      make("p", { className: "journal-recipe-lead", text: t("可复用步骤草案（仅预览，不会自动执行）", "Reusable step draft (preview only; never runs automatically)") }),
      make("p", {
        className: "journal-hint",
        text: allManual
          ? t("这份草案整理的是本项目全部手动步骤，不只某一天。可用于教学演示，也可以填入原对话，交给你检查后让 AI 按这些步骤帮忙完成科研工作。发送前请核对范围、权限和费用。", "This draft covers all manual actions in this project, not just one day. Use it for teaching or put it in the original chat so you can review it before asking an AI to help. Check scope, permissions and costs before sending.")
          : t("它把这一轮真实操作整理成步骤草稿，可用于教学演示，也可以填入原对话，交给你检查后让 AI 按这些步骤帮忙完成科研工作。发送前请核对范围、权限和费用。", "It turns this batch of real actions into a reusable draft for teaching or for putting into the original chat, so you can review it before asking an AI to help carry out the research steps. Check scope, permissions and costs before sending."),
      }),
      make("pre", { className: "journal-recipe-text", attrs: { tabindex: "0", "aria-label": t("步骤草案内容", "Step draft text") }, text }),
      make("div", { className: "journal-recipe-actions" }, copyButton, fillButton, status),
    ))
  }

  const prepareRecipe = async ({ button, idleLabel, host, request, scopeKey, allManual = false }) => {
    const key = `recipe:${scopeKey}`
    if (busy.has(key)) return
    busy.add(key)
    setButtonBusy(button, true, t("正在整理步骤…", "Preparing draft…"), idleLabel)
    host.hidden = false
    host.replaceChildren(make("p", { className: "journal-hint journal-loading", attrs: { role: "status" }, text: t("正在整理步骤草案…", "Preparing the step draft…") }))
    try {
      const result = await api.call("journal.recipe", request)
      if (!alive()) return
      const recipeText = (textOf(result?.text) || (typeof result === "string" ? result : "")).trim()
      if (!recipeText) throw new Error(t("没有生成可用的步骤草案，请稍后重试。", "No usable step draft was returned. Try again."))
      paintRecipe(host, recipeText, scopeKey, allManual)
    } catch (error) {
      if (!alive()) return
      host.hidden = false
      host.replaceChildren(make("p", { className: "journal-error", attrs: { role: "alert" }, text: errorMessage(error, t("整理步骤失败，请稍后重试。", "Could not prepare the step draft. Try again.")) }))
    } finally {
      busy.delete(key)
      if (alive()) setButtonBusy(button, false, "", idleLabel)
    }
  }

  const buildManualRecipe = project => {
    const idleLabel = t("整理全部手动步骤", "Make steps for all manual actions")
    const hintId = `journal-manual-recipe-hint-${++manualRecipeSeq}`
    const scopeKey = `manual:${project.key}`
    const actions = make("div", { className: "journal-batch-actions journal-manual-actions" })
    const recipeHost = make("div", { className: "journal-recipe-host", props: { hidden: true } })
    const recipeButton = make("button", {
      className: "journal-action-btn",
      props: { type: "button" },
      attrs: { "data-journal-action": "recipe-manual", "aria-describedby": hintId },
      text: idleLabel,
    })
    recipeButton.addEventListener("click", () => void prepareRecipe({
      button: recipeButton,
      idleLabel,
      host: recipeHost,
      request: { runId: "" },
      scopeKey,
      allManual: true,
    }))
    actions.append(recipeButton)
    return make("div", { className: "journal-manual-recipe" },
      make("p", { className: "journal-hint journal-manual-recipe-hint", attrs: { id: hintId }, text: t("整理本项目所有未归入某一轮操作的人工步骤，不只今天这一轮或某一天；同范围的助手步骤只作参考。", "Collects every manual step in this project that is not part of a specific run, not just today or one day; helper steps in the same scope are reference only.") }),
      actions,
      recipeHost,
    )
  }

  const buildBatch = batch => {
    const details = make("details", {
      className: "journal-batch",
      attrs: { "data-batch-key": batch.key, "data-run-id": batch.runId || "" },
    })
    const summary = make("summary", { className: "journal-batch-summary" },
      make("span", { className: "journal-batch-line" },
        make("span", { className: "journal-batch-title", text: batch.title }),
        statusBadges(batch.steps, true),
      ),
      make("span", { className: "journal-batch-subline" },
        batch.subtitle ? make("span", { className: "journal-batch-subtitle", text: batch.subtitle }) : null,
        make("span", { className: "journal-batch-meta", text: t(
          `${formatTime(batch.latestAt)} · ${batch.steps.length} 步${batch.durationMs !== null ? ` · 合计用时 ${formatDuration(batch.durationMs)}` : ""}`,
          `${formatTime(batch.latestAt)} · ${batch.steps.length} ${batch.steps.length === 1 ? "step" : "steps"}${batch.durationMs !== null ? ` · total ${formatDuration(batch.durationMs)}` : ""}`,
        ) }),
      ),
    )
    const body = make("div", { className: "journal-batch-body" })
    const actions = make("div", { className: "journal-batch-actions" })
    const recipeHost = make("div", { className: "journal-recipe-host", props: { hidden: true } })
    const exportHost = make("div", { className: "journal-export-host" })
    if (batch.runId) {
      const idleLabel = t("整理步骤供再次使用", "Make reusable steps")
      const recipeButton = make("button", {
        className: "journal-action-btn",
        props: { type: "button" },
        attrs: { "data-journal-action": "recipe" },
        text: idleLabel,
      })
      const exportButton = make("button", {
        className: "quiet journal-small-button",
        props: { type: "button" },
        attrs: { "data-journal-action": "export-batch" },
        text: t("导出这一轮", "Export this batch"),
      })
      recipeButton.addEventListener("click", () => void prepareRecipe({
        button: recipeButton,
        idleLabel,
        host: recipeHost,
        request: { runId: batch.runId },
        scopeKey: `run:${batch.runId}`,
      }))
      exportButton.addEventListener("click", () => void exportJournal({ runId: batch.runId, button: exportButton, host: exportHost, idleLabel: t("导出这一轮", "Export this batch") }))
      actions.append(recipeButton, exportButton)
      body.append(actions, recipeHost, exportHost)
    }
    const list = make("ol", { className: "journal-steps" }, batch.steps.map(buildStep))
    body.append(list)
    details.append(summary, body)
    return details
  }

  const paintTimeline = () => {
    timelineHost.replaceChildren()
    if (eventsState === "loading") {
      timelineHost.append(make("p", { className: "journal-loading panel", attrs: { role: "status" }, text: t("正在读取工作回执与时间线…", "Loading the work journal…") }))
      return
    }
    if (eventsState === "error") {
      timelineHost.append(make("div", { className: "notice bad journal-load-error", attrs: { role: "alert" } },
        make("div", {},
          make("p", { className: "journal-load-error-title", text: t("暂时无法读取工作回执", "The work journal could not be loaded") }),
          make("p", { className: "journal-load-error-detail", text: eventsError || t("请稍后重试。", "Try again later.") }),
        ),
        make("button", {
          className: "journal-retry-btn",
          props: { type: "button" },
          text: t("重试", "Try again"),
          on: { click: () => void loadEvents() },
        }),
      ))
      return
    }
    if (!events.length) {
      timelineHost.append(make("div", { className: "empty journal-empty panel" },
        make("h3", { className: "journal-section-title", text: t("还没有工作回执", "No work receipts yet") }),
        make("p", { text: t("当你在工作台保存结论、核对文件、导出成果或完成任务时，这里会留下一条简短回执。空白只是尚未记录，不代表已经做过或没有做过任何操作。", "When you save a claim, check a file, export a result or complete a task here, a short receipt will appear. An empty list only means nothing has been recorded yet; it does not prove that no work happened.") }),
      ))
      return
    }
    const groups = buildGroups(events)
    for (const project of groups) {
      const hasManualSteps = project.batches.some(batch => !batch.runId)
      const projectSection = make("section", { className: "journal-project", attrs: { "aria-label": project.name, "data-journal-project": project.key } },
        make("div", { className: "journal-project-head" },
          make("h3", { className: "journal-project-name", text: project.name }),
          make("span", { className: "journal-hint", text: t(`${project.events.length} 条回执 · ${project.batches.length} 轮操作`, `${project.events.length} receipts · ${project.batches.length} batches`) }),
        ),
        hasManualSteps ? buildManualRecipe(project) : null,
        make("div", { className: "journal-batches" }, project.batches.map(buildBatch)),
      )
      timelineHost.append(projectSection)
    }
  }

  const revealRequestedRun = () => {
    if (requestedRunHandled || !requestedRunId || eventsState !== "ready") return
    requestedRunHandled = true
    const matches = [...timelineHost.querySelectorAll(".journal-batch")].filter(node => node.getAttribute("data-run-id") === requestedRunId)
    if (!matches.length) {
      setFlash("warn", t(
        `没有在当前项目找到操作编号为 ${requestedRunId} 的那一轮记录，可能已清理或不属于当前项目。下面仍显示全部可读记录。`,
        `No batch with the ID ${requestedRunId} was found in this project. It may have been cleared or belong to another project. All available records are shown below.`,
      ))
      return
    }
    for (const node of matches) node.open = true
    const target = matches[0]
    target.setAttribute("data-run-requested", "true")
    if (typeof target.scrollIntoView === "function") target.scrollIntoView({ block: "start" })
  }

  const loadEvents = async () => {
    if (busy.has("events")) return
    busy.add("events")
    const seq = ++eventsSeq
    eventsState = "loading"
    eventsError = ""
    setButtonBusy(refreshEventsButton, true, t("正在读取…", "Loading…"), t("刷新记录", "Refresh"))
    exportAllButton.disabled = true
    paintTimeline()
    paintSummary()
    try {
      const result = await api.call("journal.list", {})
      if (!alive() || seq !== eventsSeq) return
      if (!Array.isArray(result)) throw new Error(t("回执列表的返回格式无法识别。", "The journal list returned an unrecognized format."))
      events = result.map(normalizeEvent).filter(Boolean).sort((a, b) => (b.at || 0) - (a.at || 0))
      eventsState = "ready"
    } catch (error) {
      if (!alive() || seq !== eventsSeq) return
      events = []
      eventsState = "error"
      eventsError = errorMessage(error, t("无法读取工作回执，请稍后重试。", "Could not load the work journal. Try again."))
    } finally {
      busy.delete("events")
      if (alive() && seq === eventsSeq) {
        setButtonBusy(refreshEventsButton, false, "", t("刷新记录", "Refresh"))
        exportAllButton.disabled = eventsState !== "ready" || !events.length
        paintTimeline()
        paintSummary()
        revealRequestedRun()
      }
    }
  }

  paintUsage()
  paintTimeline()
  await loadEvents()

  return () => {
    disposed = true
    eventsSeq += 1
    sessionSeq += 1
    magpieSeq += 1
  }
}
