// Injected into every OpenScience workspace window. This independent IIFE only
// uses the documented window.__osAgents bridge and never changes native text.
;(() => {
  if (window !== window.top || window.__openscienceAgentPanel) return
  const bridge = window.__osAgents
  if (
    !bridge ||
    typeof bridge.snapshot !== "function" ||
    typeof bridge.detail !== "function" ||
    typeof bridge.control !== "function" ||
    typeof bridge.onChange !== "function"
  ) return
  window.__openscienceAgentPanel = true

  const EN = bridge.locale === "en"
  const LANG = EN ? "en" : "zh-CN"
  const LABEL_COLON = EN ? ": " : "："
  const STYLE_ATTR = "data-osap"
  const PANEL_ID = "osap-panel"
  const SEARCH_ID = "osap-search"
  const TITLE_ID = "osap-title"
  const SUBTITLE_ID = "osap-subtitle"
  const COMPOSER_ID = "osap-composer-input"
  const STATUS_VALUES = new Set(["running", "idle", "stopped", "error", "unknown"])
  const SUCCESS_OUTCOME = /^(?:complete|completed|success|succeeded|done)$/i

  const TEXT = EN
    ? {
        title: "Subagents",
        detailTitle: "Subagent details",
        refresh: "Refresh subagents",
        close: "Close subagent panel",
        back: "Back to subagent list",
        searchPlaceholder: "Search name, role, task, model or status",
        searchLabel: "Search subagents",
        clearSearch: "Clear search",
        filters: { all: "All", running: "Running", idle: "Idle", completed: "Completed", other: "Other" },
        filterLabel: "Filter subagents",
        listHint: "Select a subagent to view details and recorded results.",
        showing: (shown, total) => `Showing ${shown} of ${total}`,
        loading: "Loading subagents…",
        loadingShort: "Loading…",
        emptyTitle: "No subagents yet",
        emptyBody: "Assign work from the lead conversation. Progress, results, and cost reminders will appear here.",
        noMatchesTitle: "No matching subagents",
        noMatchesBody: "Try another keyword or clear the current filters.",
        clearFilters: "Clear search and filters",
        loadErrorTitle: "Subagents are temporarily unavailable",
        retry: "Try again",
        refreshFailed: "Refresh failed; showing the last known list.",
        selectedGone: "The selected subagent is no longer in this list.",
        detailsLoading: "Loading subagent details…",
        detailErrorTitle: "Couldn’t load subagent details",
        detailRefreshFailed: "Refresh failed; showing the previously loaded details.",
        subtitle: (total, running) =>
          `${total} subagent${total === 1 ? "" : "s"} · ${running ? `${running} running` : "none running"}`,
        launcherAria: (total, running) =>
          running ? `Subagents, ${total} total, ${running} running` : `Subagents, ${total} total`,
        launcherTitle: "Open the subagent list",
        statuses: {
          running: "Running",
          idle: "Idle",
          completed: "Completed",
          partial: "Partially completed",
          stopped: "Stopped",
          error: "Error",
          unknown: "Status unknown",
          ended: "Ended",
        },
        statusHints: {
          running: "This subagent is working in its current turn.",
          idle: "This turn is idle. No completed result has been recorded yet; idle does not mean the task is complete.",
          completed: "The recorded outcome reports completion. Check the result and files below.",
          partial: "The recorded outcome is partial. Review the result, files, and remaining work below.",
          stopped: "The subagent stopped. Its conversation and existing records are kept.",
          error: "The task reported an error. Review the explanation, result, and activity below.",
          unknown: "The current state could not be confirmed. Treat this subagent as unverified until it refreshes.",
          ended: "The turn ended with another reported outcome. The raw outcome is shown below.",
        },
        actualModel: "Reported model",
        actualEffort: "Reported effort",
        hostState: "Host instance",
        lastActivity: "Last activity",
        queuedMessages: "Queued messages",
        rawOutcome: "Reported outcome",
        loaded: "Loaded in host",
        notLoaded: "Not loaded in host",
        modelUnknown: "Model unknown",
        effortUnknown: "Effort unknown",
        loadedUnknown: "Load state unknown",
        activityUnknown: "Not recorded",
        none: "None",
        queuedCount: (count) => `${count} queued`,
        effortChip: (effort) => `Effort ${effort}`,
        modelNote: "The task record did not provide a model name.",
        effortNote: "The task record did not provide the actual effort. Do not assume it is off or a default value.",
        loadedNote: "Whether this subagent is loaded in the host process is unknown.",
        restriction: "Sending unavailable",
        note: "Note",
        role: "Subagent role",
        filesTitle: "Recorded files",
        filesEmpty: "No file results have been recorded yet.",
        copyPath: "Copy path",
        copied: "Copied",
        copyFailed: "Couldn’t copy automatically. Select the path manually.",
        resultTitle: "Recorded result",
        resultEmpty: "No result text has been recorded yet.",
        resultEmptyCompleted: "The recorded outcome says completed, but no result text is available.",
        activityTitle: "Activity",
        activityEmpty: "No activity has been recorded yet.",
        messagesTitle: "Transcript",
        messagesEmpty: "No messages have been recorded yet.",
        roleLabels: { user: "Lead", assistant: "Subagent", system: "System", tool: "Tool" },
        recordRole: "Record",
        composerTitle: "Message this subagent directly",
        hintRunning: "This turn is running. Queue a message, or confirm an immediate interruption.",
        hintIdle: "This subagent is not running. A sent message will be handed to it.",
        hintStopped: "This subagent is stopped. If sending is allowed, a new instruction resumes it.",
        hintOther: "If sending is allowed, this instruction will be handed to the subagent.",
        placeholderRunning: "Write an instruction to queue or interrupt with…",
        placeholderIdle: "Write an instruction for this subagent…",
        placeholderReadonly: "Direct input is unavailable for this subagent",
        readonlyPrefix: "Read only:",
        readonlyFallback: "The workspace has not enabled direct control for this subagent.",
        chars: (count) => `${count.toLocaleString("en-US")} / 12,000 characters`,
        queue: "Queue message",
        interrupt: "Interrupt & send",
        send: "Send to subagent",
        stop: "Stop subagent",
        busyQueue: "Queueing…",
        busyInterrupt: "Interrupting…",
        busySend: "Sending…",
        busyStop: "Stopping…",
        confirmStopTitle: "Stop this subagent?",
        confirmStopBody:
          "This aborts the current turn and keeps the existing conversation, files, and results. The subagent itself is not deleted.",
        confirmStopAction: "Confirm stop",
        confirmInterruptTitle: "Interrupt now and send?",
        confirmInterruptBody:
          "The current turn will be stopped and this instruction handed to the subagent. Existing records stay, but a tool call in progress may be interrupted.",
        confirmInterruptAction: "Interrupt & send",
        cancel: "Cancel",
        costLabel: "Cost reminder",
        costText:
          "A new instruction resumes work on this subagent’s model and may use quota or incur charges. Actual costs follow your provider’s billing and the recorded settlement.",
        stateChanged:
          "The subagent changed state. The pending confirmation was cancelled; review the latest status before trying again.",
        operationFailed: "The action did not complete.",
        unknownError: "Unknown error",
        codeMessages: {
          invalid: "The request was not valid. Check the message and try again.",
          "invalid-request": "The request was not valid.",
          "invalid-parent": "The conversation identifier is not valid.",
          "invalid-session": "The subagent identifier is not valid.",
          forbidden: "This window is not allowed to control this subagent.",
          "no-session": "This page is not in a verifiable conversation.",
          changed: "The conversation or workspace changed. Try again.",
          busy: "The subagent is still running. Queue the message or confirm an interruption.",
          unavailable: "The workspace could not complete this action right now.",
          "not-found": "This subagent session could not be found.",
          "request-failed": "The workspace request failed. Try again shortly.",
          "project-mismatch": "This subagent does not belong to the current project.",
          archived: "This conversation is archived.",
          disabled: "Collaboration is turned off, so direct messages cannot be sent.",
          unmanaged: "This subagent is not a verified member of the collaboration roster.",
          limit: "The task limit has been reached. Check collaboration settings.",
          delivery: "Delivery to the subagent was not confirmed. Check the lead conversation before resending.",
          receipt: "Delivery to the subagent was not confirmed.",
          ownership: "The subagent session ownership could not be verified.",
        },
        invalidResponse: "The workspace returned an incomplete response.",
        feedbackStop: (name) => `Requested a stop for “${name}”. Waiting for the status to update.`,
        feedbackQueue: (name) => `Queued this instruction for “${name}”.`,
        feedbackNotQueued: "The request was accepted, but it was not reported as queued. Check the latest state.",
        feedbackInterrupt: (name) => `Submitted an immediate interrupt-and-send request for “${name}”.`,
        feedbackSend: (name) => `Sent the instruction to “${name}”. Waiting for it to respond.`,
        networkFailed: "Could not reach the workspace bridge. Your draft is kept; try again.",
        time: {
          justNow: "Just now",
          minutes: (count) => `${count}m ago`,
          hours: (count) => `${count}h ago`,
          days: (count) => `${count}d ago`,
        },
      }
    : {
        title: "子体",
        detailTitle: "子体详情",
        refresh: "刷新子体列表",
        close: "关闭子体面板",
        back: "返回子体列表",
        searchPlaceholder: "搜索名称、角色、任务、模型或状态",
        searchLabel: "搜索子体",
        clearSearch: "清除搜索",
        filters: { all: "全部", running: "运行中", idle: "已空闲", completed: "已完成", other: "其他状态" },
        filterLabel: "筛选子体",
        listHint: "选择子体，查看详情与结果记录。",
        showing: (shown, total) => `显示 ${shown} / ${total} 个`,
        loading: "正在读取子体…",
        loadingShort: "正在读取…",
        emptyTitle: "还没有子体",
        emptyBody: "在主会话委派任务后，可以在这里查看进度、结果与费用提醒。",
        noMatchesTitle: "没有符合条件的子体",
        noMatchesBody: "换个关键词，或清除当前筛选后再试。",
        clearFilters: "清除搜索与筛选",
        loadErrorTitle: "暂时无法读取子体",
        retry: "重试",
        refreshFailed: "刷新失败，仍显示上次读取的列表。",
        selectedGone: "所选子体已不在当前列表中。",
        detailsLoading: "正在读取子体详情…",
        detailErrorTitle: "无法读取子体详情",
        detailRefreshFailed: "刷新失败，仍显示上次读取的详情。",
        subtitle: (total, running) => `${total} 个子体 · ${running ? `${running} 个运行中` : "当前无运行"}`,
        launcherAria: (total, running) =>
          running ? `子体，共 ${total} 个，${running} 个运行中` : `子体，共 ${total} 个`,
        launcherTitle: "打开子体列表",
        statuses: {
          running: "运行中",
          idle: "已空闲",
          completed: "已完成",
          partial: "部分完成",
          stopped: "已停止",
          error: "出错",
          unknown: "状态未知",
          ended: "已结束",
        },
        statusHints: {
          running: "该子体正在执行当前回合。",
          idle: "当前回合已空闲，尚未记录完成结果。空闲不等于任务已完成。",
          completed: "结果记录显示已完成，请结合下方结果与文件核对。",
          partial: "原生结果显示任务只完成了一部分，请核对下方结果、文件与剩余工作。",
          stopped: "该子体已停止，已有会话与记录会保留。",
          error: "任务报告出错，请查看说明、结果与过程记录。",
          unknown: "暂时无法确认当前状态，刷新或以实际任务记录为准。",
          ended: "回合已结束，但原生结果不是常见的完成标记；下方保留原始结果字符串。",
        },
        actualModel: "实际模型",
        actualEffort: "实际档位",
        hostState: "实例状态",
        lastActivity: "最近活动",
        queuedMessages: "排队消息",
        rawOutcome: "原生结果",
        loaded: "已加载到运行进程",
        notLoaded: "未加载到运行进程",
        modelUnknown: "模型未知",
        effortUnknown: "档位未知",
        loadedUnknown: "加载状态未知",
        activityUnknown: "未记录",
        none: "无",
        queuedCount: (count) => `排队 ${count}`,
        effortChip: (effort) => `档位 ${effort}`,
        modelNote: "任务记录未提供模型信息。",
        effortNote: "任务记录未提供实际档位；不能据此认为已关闭或使用默认档位。",
        loadedNote: "运行进程是否已加载该子体尚不明确。",
        restriction: "发送限制",
        note: "说明",
        role: "子体角色",
        filesTitle: "文件结果",
        filesEmpty: "尚未记录文件结果。",
        copyPath: "复制路径",
        copied: "已复制",
        copyFailed: "无法自动复制，请手动选择路径。",
        resultTitle: "结果记录",
        resultEmpty: "尚未记录结果正文。",
        resultEmptyCompleted: "已记录完成状态，但没有可显示的结果正文。",
        activityTitle: "过程记录",
        activityEmpty: "暂无过程记录。",
        messagesTitle: "对话记录",
        messagesEmpty: "暂无对话记录。",
        roleLabels: { user: "主体", assistant: "子体", system: "系统", tool: "工具" },
        recordRole: "记录",
        composerTitle: "直接给子体输入",
        hintRunning: "当前回合运行中：可以排队发送，或确认后立即中断当前回合。",
        hintIdle: "当前未在运行，发送后会交给该子体处理。",
        hintStopped: "当前已停止；如果允许发送，会用新的指示继续该子体。",
        hintOther: "当前状态未在运行；如果允许发送，会把这条指示交给该子体。",
        placeholderRunning: "输入补充指示，可选择排队或中断发送…",
        placeholderIdle: "输入给这个子体的指示…",
        placeholderReadonly: "当前不能向这个子体直接发送",
        readonlyPrefix: "当前仅可查看：",
        readonlyFallback: "工作区尚未允许直接控制此子体。",
        chars: (count) => `${count.toLocaleString("zh-CN")} / 12,000 字符`,
        queue: "排队发送",
        interrupt: "立即中断并发送",
        send: "发送给子体",
        stop: "停止子体",
        busyQueue: "正在排队…",
        busyInterrupt: "正在中断…",
        busySend: "正在发送…",
        busyStop: "正在停止…",
        confirmStopTitle: "停止这个子体？",
        confirmStopBody: "会中止当前回合，保留已有会话、文件和结果记录；不会删除子体。",
        confirmStopAction: "确认停止",
        confirmInterruptTitle: "立即中断并发送？",
        confirmInterruptBody:
          "当前回合会被中止，这条指示随后交给子体。已生成的记录会保留，但正在进行的工具调用可能中止。",
        confirmInterruptAction: "确认中断并发送",
        cancel: "取消",
        costLabel: "费用提醒",
        costText:
          "发送新指示会让子体继续使用它当前的模型，可能消耗额度或产生费用；实际金额以服务商计费和任务结算记录为准。",
        stateChanged: "子体状态已变化，刚才待确认的操作已取消；请确认最新状态后再试。",
        operationFailed: "操作未完成。",
        unknownError: "未知错误",
        codeMessages: {
          invalid: "请求内容无效，请检查输入后重试。",
          "invalid-request": "请求内容无效。",
          "invalid-parent": "当前会话标识无效。",
          "invalid-session": "子体会话标识无效。",
          forbidden: "当前窗口无权控制这个子体。",
          "no-session": "当前页面不在可核实的会话中。",
          changed: "会话或工作区已变化，请重试。",
          busy: "子体仍在运行，请选择排队发送或确认立即中断。",
          unavailable: "工作区暂时无法完成此操作。",
          "not-found": "找不到这个子体会话。",
          "request-failed": "读取工作区数据失败，请稍后重试。",
          "project-mismatch": "该子体不属于当前项目。",
          archived: "该会话已归档。",
          disabled: "协作当前已关闭，不能直接发送消息。",
          unmanaged: "该子体不是协作名册中可核实的成员。",
          limit: "已达到任务上限，请检查协作设置。",
          delivery: "未确认子体收到指令，请先检查主体记录，再决定是否重发。",
          receipt: "未确认子体收到指令。",
          ownership: "无法核对该子体会话的归属。",
        },
        invalidResponse: "工作区返回了不完整的数据。",
        feedbackStop: (name) => `已请求停止“${name}”，正在等待状态更新。`,
        feedbackQueue: (name) => `已把这条指示加入“${name}”的队列，等待子体处理。`,
        feedbackNotQueued: "请求已提交，但未确认加入队列，请查看子体最新状态。",
        feedbackInterrupt: (name) => `已提交立即中断并发送的请求，等待“${name}”处理。`,
        feedbackSend: (name) => `已把指示发送给“${name}”，等待它处理。`,
        networkFailed: "无法连接到工作区接口；输入已保留，请稍后重试。",
        time: {
          justNow: "刚刚",
          minutes: (count) => `${count} 分钟前`,
          hours: (count) => `${count} 小时前`,
          days: (count) => `${count} 天前`,
        },
      }

  const ICONS = {
    agents: [
      ["circle", { cx: "6", cy: "6", r: "2.2" }],
      ["circle", { cx: "18", cy: "6", r: "2.2" }],
      ["circle", { cx: "12", cy: "18", r: "2.2" }],
      ["path", { d: "M8.1 7.3 10.5 16M15.9 7.3 13.5 16M8.2 6h7.6" }],
    ],
    search: [
      ["circle", { cx: "11", cy: "11", r: "6.3" }],
      ["path", { d: "m15.7 15.7 4.3 4.3" }],
    ],
    close: [["path", { d: "m6.5 6.5 11 11M17.5 6.5l-11 11" }]],
    back: [["path", { d: "m14.5 6-6 6 6 6" }]],
    refresh: [
      ["path", { d: "M19.5 8.5V4.8l-2.8 2.8" }],
      ["path", { d: "M19.3 11.7A7.5 7.5 0 1 0 18 17.3" }],
    ],
    file: [
      ["path", { d: "M7 3.8h6.1l4.3 4.3v12.1H7z" }],
      ["path", { d: "M13 3.8v4.5h4.4" }],
    ],
    copy: [
      ["rect", { x: "8.5", y: "8.5", width: "10.5", height: "10.5", rx: "2" }],
      ["path", { d: "M15.5 8.5V7a2 2 0 0 0-2-2H6.5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" }],
    ],
    stop: [["rect", { x: "6.5", y: "6.5", width: "11", height: "11", rx: "2" }]],
    alert: [
      ["path", { d: "M12 4.3 20.6 19H3.4z" }],
      ["path", { d: "M12 9.3v4.9" }],
      ["circle", { cx: "12", cy: "16.7", r: "0.75", fill: "currentColor", stroke: "none" }],
    ],
    info: [
      ["circle", { cx: "12", cy: "12", r: "8.5" }],
      ["path", { d: "M12 11v5.2" }],
      ["circle", { cx: "12", cy: "7.8", r: "0.8", fill: "currentColor", stroke: "none" }],
    ],
    check: [
      ["circle", { cx: "12", cy: "12", r: "8.5" }],
      ["path", { d: "m8 12.2 2.7 2.7 5.5-5.9" }],
    ],
    clock: [
      ["circle", { cx: "12", cy: "12", r: "8.5" }],
      ["path", { d: "M12 7.5v5l3.1 1.8" }],
    ],
  }

  const state = {
    open: false,
    routeID: null,
    parentID: null,
    workers: [],
    workersLoaded: false,
    loading: true,
    refreshing: false,
    error: "",
    refreshError: "",
    search: "",
    filter: "all",
    selectedID: null,
    detail: null,
    detailLoading: false,
    detailError: "",
    detailSession: null,
    busy: null,
    confirm: null,
    drafts: new Map(),
    feedbacks: new Map(),
    listNotice: "",
    composingID: null,
    composerPending: false,
  }

  let routeToken = 0
  let refreshToken = 0
  let detailToken = 0
  let refreshTimer = 0
  let placementTimer = 0
  let copyTimer = 0
  let composerResumeTimer = 0
  let refreshDeferred = false
  let launcher = null
  let root = null
  let panel = null
  let header = null
  let backButton = null
  let mark = null
  let titleNode = null
  let subtitleNode = null
  let refreshButton = null
  let closeButton = null
  let listView = null
  let detailView = null
  let searchInput = null
  let searchClear = null
  let resultsMeta = null
  let listScroll = null
  let detailScroll = null
  let composerHost = null
  let filterButtons = new Map()

  function element(tag, className, text) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }

  function icon(name, size = 16) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    svg.setAttribute("viewBox", "0 0 24 24")
    svg.setAttribute("width", String(size))
    svg.setAttribute("height", String(size))
    svg.setAttribute("fill", "none")
    svg.setAttribute("stroke", "currentColor")
    svg.setAttribute("stroke-width", "1.7")
    svg.setAttribute("stroke-linecap", "round")
    svg.setAttribute("stroke-linejoin", "round")
    svg.setAttribute("aria-hidden", "true")
    svg.setAttribute("focusable", "false")
    svg.classList.add("osap-icon")
    for (const [kind, attributes] of ICONS[name] || []) {
      const shape = document.createElementNS("http://www.w3.org/2000/svg", kind)
      for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, value)
      svg.appendChild(shape)
    }
    return svg
  }

  function iconButton(className, label, name, size = 16) {
    const button = element("button", className)
    button.type = "button"
    button.title = label
    button.setAttribute("aria-label", label)
    button.appendChild(icon(name, size))
    return button
  }

  function own(node) {
    return Boolean(node && (node === launcher || node === root || (node.closest && node.closest(`[${STYLE_ATTR}]`))))
  }

  function clean(value) {
    return typeof value === "string" ? value.trim() : ""
  }

  function oneLine(value) {
    return clean(value).replace(/\s+/g, " ")
  }

  function fold(value) {
    return oneLine(value).toLowerCase()
  }

  function boundedText(value, max = 140) {
    const line = oneLine(value)
    return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
  }

  function ordinal(value) {
    const numeric = typeof value === "number" ? value : Number(value)
    return Number.isFinite(numeric) ? numeric : null
  }

  function timestampMs(value) {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      return value < 1_000_000_000_000 ? value * 1000 : value
    }
    const raw = clean(value)
    if (!raw) return null
    if (/^\d+(?:\.\d+)?$/.test(raw)) return timestampMs(Number(raw))
    const parsed = Date.parse(raw)
    return Number.isFinite(parsed) ? parsed : null
  }

  function absoluteTime(value, withDate = true) {
    const ms = timestampMs(value)
    if (ms === null) return TEXT.activityUnknown
    const date = new Date(ms)
    if (!Number.isFinite(date.getTime())) return TEXT.activityUnknown
    try {
      return new Intl.DateTimeFormat(LANG, withDate
        ? { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }
        : { hour: "2-digit", minute: "2-digit" }).format(date)
    } catch {
      return date.toLocaleString()
    }
  }

  function relativeTime(value) {
    const ms = timestampMs(value)
    if (ms === null) return TEXT.activityUnknown
    const delta = Date.now() - ms
    if (delta < 45_000) return TEXT.time.justNow
    const minutes = Math.max(1, Math.round(delta / 60_000))
    if (minutes < 60) return TEXT.time.minutes(minutes)
    const hours = Math.round(minutes / 60)
    if (hours < 24) return TEXT.time.hours(hours)
    const days = Math.round(hours / 24)
    if (days < 7) return TEXT.time.days(days)
    return absoluteTime(ms, true)
  }

  function statusClass(worker) {
    const status = worker.status
    if (status === "running" || status === "stopped" || status === "error" || status === "unknown") return status
    if (status === "idle") {
      if (!worker.outcome) return "idle"
      if (SUCCESS_OUTCOME.test(worker.outcome)) return "completed"
      if (/^partial$/i.test(worker.outcome)) return "partial"
      return "ended"
    }
    return "unknown"
  }

  function filterGroup(worker) {
    const kind = statusClass(worker)
    if (kind === "running") return "running"
    if (kind === "idle") return "idle"
    if (kind === "completed") return "completed"
    return "other"
  }

  function statusLabel(worker) {
    return TEXT.statuses[statusClass(worker)] || TEXT.statuses.unknown
  }

  function workerName(worker) {
    return oneLine(worker.name) || oneLine(worker.role) || TEXT.recordRole
  }

  function workerTitle(worker) {
    return boundedText(worker.description, 180) || workerName(worker) || TEXT.title
  }

  function modelDisplay(worker) {
    return oneLine(worker.modelShort) || oneLine(worker.model)
  }

  function effortDisplay(worker) {
    return oneLine(worker.effort)
  }

  function effortValue(value) {
    return value || TEXT.effortUnknown
  }

  function responseDetail(result, fallback) {
    const message = clean(result && result.message)
    const code = clean(result && result.code)
    if (message && code && !message.includes(code)) return `${message} (${code})`
    if (message) return message
    if (code) {
      const localized = TEXT.codeMessages[code]
      return localized ? `${localized} (${code})` : `${fallback || TEXT.unknownError} (${code})`
    }
    return fallback || TEXT.unknownError
  }

  function requestID() {
    try {
      if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
        return globalThis.crypto.randomUUID()
      }
    } catch {}
    return `osap-${Date.now()}-${Math.random().toString(16).slice(2)}`
  }

  function readSessionID() {
    let pathname = ""
    try {
      pathname = typeof window.location.pathname === "string" ? window.location.pathname : ""
    } catch {
      return null
    }
    const match = /\/session\/([^/?#]+)\/?$/.exec(pathname)
    if (!match) return null
    let id = match[1]
    try {
      id = decodeURIComponent(id)
    } catch {}
    return id && id !== "new" ? id : null
  }

  function normalizeWorker(raw, parentID) {
    if (!raw || typeof raw !== "object") return null
    const sessionID = clean(raw.sessionID)
    if (!sessionID) return null
    return {
      sessionID,
      parentID: clean(raw.parentID) || parentID || "",
      name: clean(raw.name),
      role: clean(raw.role),
      model: clean(raw.model),
      provider: clean(raw.provider),
      modelShort: clean(raw.modelShort),
      effort: clean(raw.effort),
      description: clean(raw.description),
      status: STATUS_VALUES.has(raw.status) ? raw.status : "unknown",
      loaded: raw.loaded === true ? true : raw.loaded === false ? false : null,
      outcome: clean(raw.outcome),
      queueCount: Math.max(0, Math.trunc(ordinal(raw.queueCount) || 0)),
      canSend: raw.canSend === true,
      reason: clean(raw.reason),
      lastActivity: raw.lastActivity === undefined || raw.lastActivity === null ? "" : raw.lastActivity,
    }
  }

  function normalizeWorkers(value, parentID) {
    if (!Array.isArray(value)) return []
    const seen = new Set()
    const workers = []
    for (const raw of value) {
      const worker = normalizeWorker(raw, parentID)
      if (!worker || seen.has(worker.sessionID)) continue
      seen.add(worker.sessionID)
      workers.push(worker)
    }
    return workers
  }

  function stringList(value) {
    if (!Array.isArray(value)) return []
    return value.flatMap((item) => {
      if (typeof item === "string") {
        const text = item.trim()
        return text ? [text] : []
      }
      if (item && typeof item === "object" && typeof item.text === "string") {
        const text = item.text.trim()
        return text ? [text] : []
      }
      return []
    })
  }

  function normalizeDetail(value) {
    const data = value && typeof value === "object" ? value : {}
    const messages = Array.isArray(data.messages)
      ? data.messages.flatMap((item) => {
          if (!item || typeof item !== "object") return []
          const text = typeof item.text === "string" ? item.text : ""
          if (!text.trim()) return []
          return [{ role: clean(item.role), text, time: item.time }]
        })
      : []
    return {
      messages,
      files: stringList(data.files),
      activity: stringList(data.activity),
      result: typeof data.result === "string" ? data.result.trim() : "",
    }
  }

  function selectedWorker() {
    if (!state.selectedID) return null
    return state.workers.find((worker) => worker.sessionID === state.selectedID) || null
  }

  function searchableText(worker) {
    return [
      worker.name,
      worker.role,
      worker.description,
      worker.model,
      worker.provider,
      worker.modelShort,
      worker.effort,
      worker.outcome,
      worker.reason,
      worker.sessionID,
      worker.status,
      statusLabel(worker),
      effortDisplay(worker) || TEXT.effortUnknown,
    ].map(fold).join(" ")
  }

  function visibleWorkers() {
    const tokens = fold(state.search).split(" ").filter(Boolean)
    return state.workers.filter((worker) => {
      if (state.filter !== "all" && filterGroup(worker) !== state.filter) return false
      if (!tokens.length) return true
      const haystack = searchableText(worker)
      return tokens.every((token) => haystack.includes(token))
    })
  }

  function countWorkers() {
    const counts = { all: state.workers.length, running: 0, idle: 0, completed: 0, other: 0 }
    for (const worker of state.workers) counts[filterGroup(worker)] += 1
    return counts
  }

  function statusBadge(worker) {
    const kind = statusClass(worker)
    const badge = element("span", "osap-status")
    badge.dataset.status = kind
    const dot = element("span", "osap-status-dot")
    dot.setAttribute("aria-hidden", "true")
    badge.append(dot, element("span", "osap-status-label", statusLabel(worker)))
    return badge
  }

  function createLauncher() {
    launcher = element("button", "osap-launcher")
    launcher.type = "button"
    launcher.hidden = true
    launcher.setAttribute(STYLE_ATTR, "launcher")
    launcher.setAttribute("translate", "no")
    launcher.setAttribute("data-no-translate", "")
    launcher.setAttribute("lang", LANG)
    launcher.setAttribute("aria-controls", PANEL_ID)
    launcher.setAttribute("aria-expanded", "false")
    launcher.append(icon("agents", 17), element("span", "osap-launcher-label", TEXT.title), element("span", "osap-launcher-count", "0"), element("span", "osap-launcher-live"))
    launcher.addEventListener("click", () => {
      if (state.open) closePanel()
      else openPanel()
    })
  }

  function createRoot() {
    root = element("div", "osap-root")
    root.hidden = true
    root.setAttribute(STYLE_ATTR, "root")
    root.setAttribute("translate", "no")
    root.setAttribute("data-no-translate", "")
    root.setAttribute("lang", LANG)

    panel = element("aside", "osap-panel")
    panel.id = PANEL_ID
    panel.setAttribute("role", "dialog")
    panel.setAttribute("aria-modal", "false")
    panel.setAttribute("aria-labelledby", TITLE_ID)
    panel.setAttribute("aria-describedby", SUBTITLE_ID)
    panel.dataset.view = "list"

    header = element("header", "osap-header")
    backButton = iconButton("osap-icon-button osap-back", TEXT.back, "back", 18)
    backButton.addEventListener("click", backToList)
    mark = element("span", "osap-mark")
    mark.setAttribute("aria-hidden", "true")
    mark.appendChild(icon("agents", 18))
    const heading = element("div", "osap-heading")
    titleNode = element("h2", "osap-title")
    titleNode.id = TITLE_ID
    subtitleNode = element("p", "osap-subtitle")
    subtitleNode.id = SUBTITLE_ID
    heading.append(titleNode, subtitleNode)
    const actions = element("div", "osap-header-actions")
    refreshButton = iconButton("osap-icon-button osap-refresh", TEXT.refresh, "refresh", 16)
    refreshButton.addEventListener("click", () => {
      if (!state.parentID || state.loading || state.refreshing) return
      void refreshAll({ detail: Boolean(selectedWorker()), quiet: true })
    })
    closeButton = iconButton("osap-icon-button", TEXT.close, "close", 18)
    closeButton.addEventListener("click", closePanel)
    actions.append(refreshButton, closeButton)
    header.append(backButton, mark, heading, actions)

    listView = element("div", "osap-list-view")
    const searchArea = element("div", "osap-search-area")
    const searchBox = element("div", "osap-search")
    const searchIcon = icon("search", 15)
    searchIcon.classList.add("osap-search-icon")
    searchInput = element("input", "osap-search-input")
    searchInput.id = SEARCH_ID
    searchInput.type = "search"
    searchInput.autocomplete = "off"
    searchInput.spellcheck = false
    searchInput.placeholder = TEXT.searchPlaceholder
    searchInput.setAttribute("aria-label", TEXT.searchLabel)
    searchInput.addEventListener("input", () => {
      state.search = searchInput.value
      searchClear.hidden = !state.search
      renderList()
    })
    searchClear = iconButton("osap-search-clear", TEXT.clearSearch, "close", 14)
    searchClear.hidden = true
    searchClear.addEventListener("click", () => {
      state.search = ""
      searchInput.value = ""
      searchClear.hidden = true
      renderList()
      searchInput.focus({ preventScroll: true })
    })
    searchBox.append(searchIcon, searchInput, searchClear)

    const filterBar = element("div", "osap-filters")
    filterBar.setAttribute("role", "group")
    filterBar.setAttribute("aria-label", TEXT.filterLabel)
    for (const key of ["all", "running", "idle", "completed", "other"]) {
      const button = element("button", "osap-filter")
      button.type = "button"
      button.dataset.filter = key
      button.setAttribute("aria-pressed", key === state.filter ? "true" : "false")
      button.append(element("span", "osap-filter-label", TEXT.filters[key]), element("span", "osap-filter-count", "0"))
      button.addEventListener("click", () => {
        if (state.filter === key) return
        state.filter = key
        renderList()
      })
      filterButtons.set(key, button)
      filterBar.appendChild(button)
    }
    searchArea.append(searchBox, filterBar)
    resultsMeta = element("p", "osap-results-meta")
    resultsMeta.setAttribute("aria-live", "polite")
    listScroll = element("div", "osap-list-scroll osap-scroll")
    listView.append(searchArea, resultsMeta, listScroll)

    detailView = element("div", "osap-detail-view")
    detailView.hidden = true
    detailView.setAttribute("aria-live", "off")
    detailScroll = element("div", "osap-detail-scroll osap-scroll")
    composerHost = element("div", "osap-composer-host")
    detailView.append(detailScroll, composerHost)

    panel.append(header, listView, detailView)
    root.appendChild(panel)
    document.body.appendChild(root)
  }

  function createRow(worker) {
    const title = workerTitle(worker)
    const name = oneLine(worker.name)
    const role = oneLine(worker.role)
    const identityParts = []
    if (name && name !== title) identityParts.push(name)
    if (role && role !== title && role !== name) identityParts.push(role)
    const model = modelDisplay(worker)
    const effort = effortDisplay(worker)
    const kind = statusClass(worker)

    const row = element("button", "osap-row")
    row.type = "button"
    row.dataset.status = kind
    row.dataset.sessionId = worker.sessionID
    row.setAttribute(
      "aria-label",
      [
        title,
        statusLabel(worker),
        role ? `${TEXT.role}: ${role}` : "",
        model ? `${TEXT.actualModel}: ${model}` : TEXT.modelUnknown,
        effort ? `${TEXT.actualEffort}: ${effort}` : TEXT.effortUnknown,
      ].filter(Boolean).join(EN ? ", " : "，"),
    )
    const main = element("span", "osap-row-main")
    const top = element("span", "osap-row-top")
    const titleNode = element("span", "osap-row-title", title)
    titleNode.title = title
    top.append(titleNode, statusBadge(worker))
    main.appendChild(top)
    if (identityParts.length) {
      const identity = element("span", "osap-row-identity", identityParts.join(" · "))
      identity.title = [name, role].filter(Boolean).join(" · ")
      main.appendChild(identity)
    }
    const meta = element("span", "osap-row-meta")
    const modelChip = element("span", "osap-chip osap-model-chip", model || TEXT.modelUnknown)
    modelChip.dataset.unknown = model ? "false" : "true"
    modelChip.title = [worker.provider, worker.model].filter(Boolean).join(" / ") || TEXT.modelUnknown
    const effortChip = element("span", "osap-chip osap-effort-chip", effort ? TEXT.effortChip(effort) : TEXT.effortUnknown)
    effortChip.dataset.unknown = effort ? "false" : "true"
    effortChip.title = effort ? `${TEXT.actualEffort}: ${effort}` : TEXT.effortNote
    meta.append(modelChip, effortChip)
    if (worker.queueCount > 0) {
      const queued = element("span", "osap-chip osap-queue-chip", TEXT.queuedCount(worker.queueCount))
      meta.appendChild(queued)
    }
    const time = element("span", "osap-row-time", relativeTime(worker.lastActivity))
    time.title = absoluteTime(worker.lastActivity, true)
    meta.appendChild(time)
    main.appendChild(meta)
    row.appendChild(main)
    row.addEventListener("click", () => selectWorker(worker.sessionID))
    return row
  }

  function listBanner(text, tone) {
    const banner = element("div", "osap-banner")
    banner.dataset.tone = tone || "error"
    banner.setAttribute("role", tone === "error" ? "alert" : "status")
    banner.append(icon(tone === "error" ? "alert" : "info", 15), element("span", "osap-banner-text", text))
    return banner
  }

  function emptyState(title, body, actionLabel, action) {
    const box = element("div", "osap-empty")
    const emblem = element("span", "osap-empty-mark")
    emblem.setAttribute("aria-hidden", "true")
    emblem.appendChild(icon("agents", 24))
    box.append(emblem, element("h3", "osap-empty-title", title), element("p", "osap-empty-body", body))
    if (actionLabel && action) {
      const button = element("button", "osap-button osap-button-secondary", actionLabel)
      button.type = "button"
      button.addEventListener("click", action)
      box.appendChild(button)
    }
    return box
  }

  function loadingRows() {
    const box = element("div", "osap-skeleton-list")
    box.setAttribute("role", "status")
    box.setAttribute("aria-label", TEXT.loading)
    for (let index = 0; index < 3; index += 1) {
      const row = element("div", "osap-skeleton-row")
      row.append(element("span", "osap-skeleton osap-skeleton-title"), element("span", "osap-skeleton osap-skeleton-line"), element("span", "osap-skeleton osap-skeleton-short"))
      box.appendChild(row)
    }
    return box
  }

  function updateLauncher() {
    if (!launcher) return
    const counts = countWorkers()
    const available = Boolean(state.routeID)
    launcher.hidden = !available
    launcher.dataset.loading = !state.workersLoaded && !state.error ? "true" : "false"
    launcher.dataset.error = state.error && !state.workersLoaded ? "true" : "false"
    launcher.dataset.running = counts.running > 0 ? "true" : "false"
    launcher.setAttribute("aria-expanded", state.open ? "true" : "false")
    launcher.setAttribute("aria-busy", !state.workersLoaded && !state.error ? "true" : "false")
    const label = !state.workersLoaded
      ? state.error ? `${TEXT.launcherTitle} · ${TEXT.retry}` : TEXT.loadingShort
      : TEXT.launcherAria(counts.all, counts.running)
    launcher.setAttribute("aria-label", label)
    launcher.title = state.workersLoaded ? `${TEXT.launcherTitle} · ${label}` : label
    launcher.querySelector(".osap-launcher-label").textContent = TEXT.title
    launcher.querySelector(".osap-launcher-count").textContent = state.workersLoaded
      ? String(counts.all)
      : state.error ? "!" : "…"
    launcher.querySelector(".osap-launcher-live").setAttribute("aria-hidden", "true")
    if (!root) return
    root.dataset.route = available ? "session" : "none"
  }

  function renderHeader() {
    const worker = selectedWorker()
    root.dataset.view = worker ? "detail" : "list"
    backButton.hidden = !worker
    backButton.disabled = Boolean(state.busy)
    mark.hidden = Boolean(worker)
    if (worker) {
      titleNode.textContent = workerTitle(worker)
      const identity = []
      if (worker.name && worker.name !== workerTitle(worker)) identity.push(worker.name)
      if (worker.role && worker.role !== worker.name) identity.push(worker.role)
      subtitleNode.textContent = identity.join(" · ") || TEXT.detailTitle
    } else {
      titleNode.textContent = TEXT.title
      const counts = countWorkers()
      subtitleNode.textContent = state.loading && !state.workersLoaded
        ? TEXT.loadingShort
        : TEXT.subtitle(counts.all, counts.running)
    }
    const working = state.loading || state.refreshing
    refreshButton.disabled = working || !state.parentID
    refreshButton.classList.toggle("is-working", working)
    refreshButton.setAttribute("aria-busy", working ? "true" : "false")
    refreshButton.title = working ? TEXT.loadingShort : TEXT.refresh
    refreshButton.setAttribute("aria-label", refreshButton.title)
  }

  function renderList() {
    if (!listScroll) return
    const previousScroll = listScroll.scrollTop
    const counts = countWorkers()
    for (const [key, button] of filterButtons) {
      button.setAttribute("aria-pressed", state.filter === key ? "true" : "false")
      button.disabled = counts.all === 0
      button.querySelector(".osap-filter-count").textContent = String(counts[key])
    }
    searchClear.hidden = !state.search
    searchInput.disabled = counts.all === 0 && state.workersLoaded && !state.loading
    const shown = visibleWorkers()
    const isFiltering = Boolean(fold(state.search)) || state.filter !== "all"
    resultsMeta.textContent = isFiltering ? TEXT.showing(shown.length, counts.all) : TEXT.listHint
    listScroll.replaceChildren()

    if (state.loading && !state.workersLoaded) {
      listScroll.appendChild(loadingRows())
    } else if (state.error && !state.workersLoaded) {
      const errorBox = element("div", "osap-error-state")
      const emblem = element("span", "osap-error-mark")
      emblem.setAttribute("aria-hidden", "true")
      emblem.appendChild(icon("alert", 20))
      errorBox.append(
        emblem,
        element("h3", "osap-empty-title", TEXT.loadErrorTitle),
        element("p", "osap-empty-body", state.error),
      )
      const retry = element("button", "osap-button osap-button-secondary", TEXT.retry)
      retry.type = "button"
      retry.addEventListener("click", () => void refreshAll({ detail: false, quiet: false }))
      errorBox.appendChild(retry)
      listScroll.appendChild(errorBox)
    } else if (!state.workersLoaded) {
      listScroll.appendChild(loadingRows())
    } else if (state.workers.length === 0) {
      listScroll.appendChild(emptyState(TEXT.emptyTitle, TEXT.emptyBody))
    } else {
      if (state.refreshError) listScroll.appendChild(listBanner(`${TEXT.refreshFailed} ${state.refreshError}`, "warning"))
      if (state.listNotice) listScroll.appendChild(listBanner(state.listNotice, "info"))
      if (shown.length === 0) {
        listScroll.appendChild(emptyState(TEXT.noMatchesTitle, TEXT.noMatchesBody, TEXT.clearFilters, clearFilters))
      } else {
        const list = element("div", "osap-rows")
        for (const worker of shown) list.appendChild(createRow(worker))
        listScroll.appendChild(list)
      }
    }
    listScroll.scrollTop = previousScroll
  }

  function clearFilters() {
    state.search = ""
    state.filter = "all"
    searchInput.value = ""
    searchClear.hidden = true
    renderList()
    searchInput.focus({ preventScroll: true })
  }

  function statusHintKey(worker) {
    return statusClass(worker)
  }

  function statusInfoIcon(worker) {
    const kind = statusClass(worker)
    if (kind === "completed") return "check"
    if (kind === "running") return "clock"
    if (kind === "error" || kind === "unknown" || kind === "stopped" || kind === "partial") return "alert"
    return "info"
  }

  function fact(label, value, options = {}) {
    const wrap = element("div", "osap-fact")
    const dt = element("dt", "osap-fact-label", label)
    const dd = element("dd", "osap-fact-value")
    if (options.className) dd.classList.add(options.className)
    if (options.title) dd.title = options.title
    if (value instanceof Node) dd.appendChild(value)
    else dd.textContent = value
    wrap.append(dt, dd)
    return wrap
  }

  function unknownValue(text) {
    const span = element("span", "osap-unknown-value")
    span.append(icon("alert", 13), element("span", "", text))
    return span
  }

  function codeValue(text, title) {
    const code = element("code", "osap-code-value", text)
    if (title) code.title = title
    return code
  }

  function createOverview(worker) {
    const kind = statusClass(worker)
    const box = element("section", "osap-overview")
    box.dataset.status = kind
    const top = element("div", "osap-overview-top")
    top.appendChild(statusBadge(worker))
    if (worker.queueCount > 0) top.appendChild(element("span", "osap-overview-queue", TEXT.queuedCount(worker.queueCount)))
    box.appendChild(top)
    const callout = element("div", "osap-callout")
    callout.dataset.tone = kind === "completed" ? "success" : kind === "error" ? "error" : kind === "unknown" || kind === "stopped" || kind === "partial" ? "warning" : kind === "running" ? "accent" : "neutral"
    const calloutIcon = element("span", "osap-callout-icon")
    calloutIcon.appendChild(icon(statusInfoIcon(worker), 15))
    callout.append(calloutIcon, element("p", "osap-callout-text", TEXT.statusHints[statusHintKey(worker)] || TEXT.statusHints.unknown))
    box.appendChild(callout)

    if (worker.reason && worker.canSend) {
      const note = element("p", "osap-inline-note")
      note.append(element("strong", "", TEXT.note + LABEL_COLON), document.createTextNode(worker.reason))
      box.appendChild(note)
    }

    const model = modelDisplay(worker)
    const modelNode = element("span", "osap-model-value")
    if (model) {
      modelNode.appendChild(element("span", "osap-model-primary", model))
      const technical = [worker.provider, worker.model].filter(Boolean).join(" / ")
      if (technical && technical !== model) modelNode.appendChild(element("span", "osap-fact-sub", technical))
    } else {
      modelNode.appendChild(unknownValue(TEXT.modelUnknown))
      if (worker.provider) modelNode.appendChild(element("span", "osap-fact-sub", worker.provider))
    }

    const effort = effortDisplay(worker)
    const effortNode = effort
      ? codeValue(effort, `${TEXT.actualEffort}: ${effort}`)
      : unknownValue(TEXT.effortUnknown)

    const loadedNode = worker.loaded === true
      ? element("span", "osap-loaded-value", TEXT.loaded)
      : worker.loaded === false
        ? element("span", "osap-loaded-value", TEXT.notLoaded)
        : unknownValue(TEXT.loadedUnknown)
    const loadedDot = element("span", "osap-inline-dot")
    loadedDot.dataset.on = worker.loaded === true ? "true" : worker.loaded === false ? "false" : "unknown"
    loadedNode.prepend(loadedDot)

    const lastMs = timestampMs(worker.lastActivity)
    const activityNode = element("span", "osap-activity-value")
    activityNode.appendChild(element("span", "", relativeTime(worker.lastActivity)))
    if (lastMs !== null) activityNode.appendChild(element("span", "osap-fact-sub", absoluteTime(lastMs, true)))

    const queueNode = worker.queueCount > 0
      ? element("span", "osap-queue-value", TEXT.queuedCount(worker.queueCount))
      : element("span", "osap-fact-quiet", TEXT.none)

    const facts = element("dl", "osap-facts")
    facts.append(
      fact(TEXT.actualModel, modelNode, { className: model ? "" : "is-unknown" }),
      fact(TEXT.actualEffort, effortNode, { className: effort ? "" : "is-unknown" }),
      fact(TEXT.hostState, loadedNode, { className: worker.loaded === null ? "is-unknown" : "" }),
      fact(TEXT.lastActivity, activityNode, { className: lastMs === null ? "is-unknown" : "" }),
      fact(TEXT.queuedMessages, queueNode),
    )
    if (worker.outcome) facts.appendChild(fact(TEXT.rawOutcome, codeValue(worker.outcome)))
    box.appendChild(facts)

    const notes = []
    if (!model) notes.push(TEXT.modelNote)
    if (!effort) notes.push(TEXT.effortNote)
    if (worker.loaded === null) notes.push(TEXT.loadedNote)
    if (notes.length) {
      const unknown = element("p", "osap-unknown-notes")
      unknown.append(icon("info", 13), element("span", "", notes.join(" ")))
      box.appendChild(unknown)
    }
    return box
  }

  function sectionHeader(title, count, trailing) {
    const head = element("div", "osap-section-head")
    const copy = element("div", "osap-section-heading")
    copy.appendChild(element("h3", "osap-section-title", title))
    if (typeof count === "number") copy.appendChild(element("span", "osap-section-count", String(count)))
    head.appendChild(copy)
    if (trailing) head.appendChild(trailing)
    return head
  }

  function copyFile(path, button, status) {
    const done = (ok) => {
      if (status) {
        status.textContent = ok ? TEXT.copied : TEXT.copyFailed
        status.dataset.tone = ok ? "success" : "error"
      }
      button.title = ok ? TEXT.copied : TEXT.copyFailed
      button.setAttribute("aria-label", button.title)
      button.dataset.copied = ok ? "true" : "false"
      clearTimeout(copyTimer)
      copyTimer = window.setTimeout(() => {
        if (status && status.isConnected) {
          status.textContent = ""
          delete status.dataset.tone
        }
        if (button.isConnected) {
          button.title = TEXT.copyPath
          button.setAttribute("aria-label", TEXT.copyPath)
          delete button.dataset.copied
        }
      }, 2400)
    }
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") return done(false)
      void navigator.clipboard.writeText(path).then(() => done(true), () => done(false))
    } catch {
      done(false)
    }
  }

  function createFilesSection(detail) {
    const section = element("section", "osap-section")
    const status = element("span", "osap-copy-status")
    status.setAttribute("role", "status")
    status.setAttribute("aria-live", "polite")
    section.appendChild(sectionHeader(TEXT.filesTitle, detail.files.length, status))
    if (!detail.files.length) {
      section.appendChild(element("p", "osap-section-empty", TEXT.filesEmpty))
      return section
    }
    const list = element("ul", "osap-file-list")
    for (const path of detail.files) {
      const item = element("li", "osap-file")
      const emblem = element("span", "osap-file-icon")
      emblem.appendChild(icon("file", 15))
      const value = element("code", "osap-file-path", path)
      value.title = path
      const copy = iconButton("osap-copy-button", TEXT.copyPath, "copy", 14)
      copy.addEventListener("click", () => copyFile(path, copy, status))
      item.append(emblem, value, copy)
      list.appendChild(item)
    }
    section.appendChild(list)
    return section
  }

  function createResultSection(worker, detail) {
    const section = element("section", "osap-section")
    section.appendChild(sectionHeader(TEXT.resultTitle))
    if (detail.result) {
      const prose = element("div", "osap-result-text", detail.result)
      section.appendChild(prose)
    } else {
      const empty = statusClass(worker) === "completed" ? TEXT.resultEmptyCompleted : TEXT.resultEmpty
      section.appendChild(element("p", "osap-section-empty", empty))
    }
    return section
  }

  function createActivitySection(detail) {
    const section = element("section", "osap-section")
    section.appendChild(sectionHeader(TEXT.activityTitle, detail.activity.length))
    if (!detail.activity.length) {
      section.appendChild(element("p", "osap-section-empty", TEXT.activityEmpty))
    } else {
      const list = element("ol", "osap-activity-list")
      for (const line of detail.activity) {
        const item = element("li", "osap-activity-item")
        item.append(element("span", "osap-activity-node"), element("span", "osap-activity-text", line))
        list.appendChild(item)
      }
      section.appendChild(list)
    }
    return section
  }

  function createMessagesSection(detail) {
    const section = element("section", "osap-section")
    section.appendChild(sectionHeader(TEXT.messagesTitle, detail.messages.length))
    if (!detail.messages.length) {
      section.appendChild(element("p", "osap-section-empty", TEXT.messagesEmpty))
      return section
    }
    const list = element("div", "osap-message-list")
    for (const message of detail.messages) {
      const article = element("article", "osap-message")
      article.dataset.role = /^(user|assistant|system|tool)$/.test(message.role) ? message.role : "other"
      const head = element("header", "osap-message-head")
      const role = TEXT.roleLabels[message.role] || oneLine(message.role) || TEXT.recordRole
      head.appendChild(element("span", "osap-message-role", role))
      const time = timestampMs(message.time)
      if (time !== null) {
        const stamp = element("time", "osap-message-time", absoluteTime(time, false))
        if (Number.isFinite(new Date(time).getTime())) stamp.dateTime = new Date(time).toISOString()
        head.appendChild(stamp)
      }
      const body = element("p", "osap-message-text", message.text)
      article.append(head, body)
      list.appendChild(article)
    }
    section.appendChild(list)
    return section
  }

  function detailPlaceholder() {
    const box = element("div", "osap-detail-loading")
    box.setAttribute("role", "status")
    box.setAttribute("aria-label", TEXT.detailsLoading)
    for (let index = 0; index < 2; index += 1) {
      const section = element("div", "osap-skeleton-section")
      section.append(element("span", "osap-skeleton osap-skeleton-heading"), element("span", "osap-skeleton osap-skeleton-block"), element("span", "osap-skeleton osap-skeleton-block is-short"))
      box.appendChild(section)
    }
    return box
  }

  function syncComposerControls() {
    if (!composerHost) return
    const worker = selectedWorker()
    if (!worker) return
    const input = composerHost.querySelector(".osap-composer-input")
    if (!input) return
    const draft = state.drafts.get(worker.sessionID) || ""
    const count = composerHost.querySelector(".osap-char-count")
    if (count) count.textContent = TEXT.chars(Array.from(draft).length)
    const empty = !draft.trim()
    const busy = Boolean(state.busy)
    for (const button of composerHost.querySelectorAll("button[data-action]")) {
      const action = button.dataset.action
      if (action === "stop") button.disabled = busy || !worker.canSend || worker.status !== "running"
      else if (action === "cancel-confirm" || action === "confirm-stop" || action === "confirm-interrupt") button.disabled = busy
      else button.disabled = busy || !worker.canSend || empty
    }
  }

  function actionButton(action, tone, label, iconName) {
    const button = element("button", `osap-button osap-button-${tone}`)
    button.type = "button"
    button.dataset.action = action
    if (iconName) button.appendChild(icon(iconName, 14))
    button.appendChild(element("span", "", label))
    return button
  }

  function buildComposer(worker) {
    const box = element("div", "osap-composer")
    box.dataset.canSend = worker.canSend ? "true" : "false"
    box.dataset.status = statusClass(worker)
    const heading = element("div", "osap-composer-heading")
    heading.appendChild(element("h3", "osap-composer-title", TEXT.composerTitle))
    if (worker.queueCount > 0) heading.appendChild(element("span", "osap-composer-queue", TEXT.queuedCount(worker.queueCount)))
    box.appendChild(heading)

    const hintText = !worker.canSend
      ? `${TEXT.readonlyPrefix}${worker.reason || TEXT.readonlyFallback}`
      : worker.status === "running"
        ? TEXT.hintRunning
        : worker.status === "stopped"
          ? TEXT.hintStopped
          : worker.status === "idle"
            ? TEXT.hintIdle
            : TEXT.hintOther
    const hint = element("p", "osap-composer-hint", hintText)
    hint.id = "osap-composer-hint"
    box.appendChild(hint)

    const feedback = state.feedbacks.get(worker.sessionID)
    if (feedback) {
      const notice = element("div", "osap-feedback")
      notice.dataset.tone = feedback.tone || "info"
      notice.setAttribute("role", feedback.tone === "error" ? "alert" : "status")
      notice.setAttribute("aria-live", feedback.tone === "error" ? "assertive" : "polite")
      notice.append(icon(feedback.tone === "error" ? "alert" : feedback.tone === "success" ? "check" : "info", 15), element("span", "osap-feedback-text", feedback.text))
      box.appendChild(notice)
    }

    const draft = state.drafts.get(worker.sessionID) || ""
    const input = element("textarea", "osap-composer-input")
    input.id = COMPOSER_ID
    input.rows = 3
    input.maxLength = 12000
    input.spellcheck = true
    input.value = draft
    input.disabled = !worker.canSend
    input.readOnly = Boolean(state.busy || state.confirm)
    input.placeholder = worker.canSend
      ? worker.status === "running" ? TEXT.placeholderRunning : TEXT.placeholderIdle
      : TEXT.placeholderReadonly
    input.setAttribute("aria-label", TEXT.composerTitle)
    input.setAttribute("aria-describedby", hint.id)
    input.addEventListener("input", () => {
      if (state.busy || state.confirm || !worker.canSend) return
      state.drafts.set(worker.sessionID, input.value)
      syncComposerControls()
    })
    input.addEventListener("compositionstart", () => {
      state.composingID = worker.sessionID
    })
    input.addEventListener("compositionend", () => {
      state.drafts.set(worker.sessionID, input.value)
      if (state.composingID === worker.sessionID) state.composingID = null
      if (!state.composerPending) return
      if (composerResumeTimer) window.clearTimeout(composerResumeTimer)
      composerResumeTimer = window.setTimeout(() => {
        composerResumeTimer = 0
        if (!state.composerPending) return
        state.composerPending = false
        if (!state.open || state.selectedID !== worker.sessionID) return
        state.drafts.set(worker.sessionID, input.value)
        renderDetail()
      }, 0)
    })
    input.addEventListener("keydown", (event) => {
      if (event.isComposing || event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return
      event.preventDefault()
      if (state.busy || state.confirm) return
      if (!worker.canSend || !(state.drafts.get(worker.sessionID) || "").trim()) return
      void runControl(worker.status === "running" ? "queue" : "send")
    })
    box.appendChild(input)

    const info = element("div", "osap-composer-info")
    const count = element("span", "osap-char-count", TEXT.chars(Array.from(draft).length))
    info.append(count)
    const shortcut = element("span", "osap-composer-shortcut", EN ? "Ctrl/⌘ + Enter" : "Ctrl / ⌘ + Enter")
    if (worker.canSend && !state.confirm) info.appendChild(shortcut)
    box.appendChild(info)

    if (state.busy) {
      const busy = element("div", "osap-busy-note")
      busy.setAttribute("role", "status")
      busy.setAttribute("aria-live", "polite")
      const labels = { queue: TEXT.busyQueue, interrupt: TEXT.busyInterrupt, send: TEXT.busySend, stop: TEXT.busyStop }
      busy.append(element("span", "osap-spinner"), element("span", "", labels[state.busy.mode] || TEXT.busySend))
      box.appendChild(busy)
    }

    if (worker.canSend && !state.busy) {
      if (state.confirm) {
        const confirm = element("div", "osap-confirm")
        confirm.dataset.kind = state.confirm
        const title = state.confirm === "stop" ? TEXT.confirmStopTitle : TEXT.confirmInterruptTitle
        const body = state.confirm === "stop" ? TEXT.confirmStopBody : TEXT.confirmInterruptBody
        const action = state.confirm === "stop" ? "confirm-stop" : "confirm-interrupt"
        const confirmLabel = state.confirm === "stop" ? TEXT.confirmStopAction : TEXT.confirmInterruptAction
        confirm.append(element("strong", "osap-confirm-title", title), element("p", "osap-confirm-body", body))
        const actions = element("div", "osap-confirm-actions")
        const cancel = actionButton("cancel-confirm", "ghost", TEXT.cancel)
        const accept = actionButton(action, "danger", confirmLabel, state.confirm === "stop" ? "stop" : undefined)
        cancel.addEventListener("click", cancelConfirm)
        accept.addEventListener("click", () => {
          if (state.confirm === "stop") void runControl("stop")
          else void runControl("interrupt")
        })
        actions.append(cancel, accept)
        confirm.appendChild(actions)
        box.appendChild(confirm)
      } else {
        const actions = element("div", "osap-composer-actions")
        if (worker.status === "running") {
          const stop = actionButton("stop", "danger-ghost", TEXT.stop, "stop")
          stop.addEventListener("click", () => askConfirm("stop"))
          actions.appendChild(stop)
        }
        const primaryGroup = element("div", "osap-composer-primary-actions")
        if (worker.status === "running") {
          const interrupt = actionButton("interrupt", "secondary", TEXT.interrupt)
          interrupt.addEventListener("click", () => askConfirm("interrupt"))
          const queue = actionButton("queue", "primary", TEXT.queue)
          queue.addEventListener("click", () => void runControl("queue"))
          primaryGroup.append(interrupt, queue)
        } else {
          const send = actionButton("send", "primary", TEXT.send)
          send.addEventListener("click", () => void runControl("send"))
          primaryGroup.appendChild(send)
        }
        actions.appendChild(primaryGroup)
        box.appendChild(actions)
      }
    }

    const cost = element("div", "osap-cost")
    cost.append(icon("info", 14), element("p", "osap-cost-text"))
    cost.querySelector(".osap-cost-text").append(element("strong", "", TEXT.costLabel + LABEL_COLON), document.createTextNode(TEXT.costText))
    box.appendChild(cost)
    queueMicrotask(syncComposerControls)
    return box
  }

  function renderDetail() {
    const worker = selectedWorker()
    if (!worker) {
      detailView.hidden = true
      listView.hidden = false
      return
    }
    listView.hidden = true
    detailView.hidden = false
    const previousScroll = detailScroll.scrollTop
    const active = document.activeElement
    const activeInput = active && active.classList && active.classList.contains("osap-composer-input") && composerHost.contains(active) ? active : null
    const selectionStart = activeInput ? activeInput.selectionStart : null
    const selectionEnd = activeInput ? activeInput.selectionEnd : null
    const inputScroll = activeInput ? activeInput.scrollTop : 0

    detailScroll.replaceChildren(createOverview(worker))
    if (state.detailLoading && !state.detail) {
      detailScroll.appendChild(detailPlaceholder())
    }
    if (state.detailError) {
      const banner = element("div", "osap-banner osap-detail-error")
      banner.dataset.tone = state.detail ? "warning" : "error"
      banner.setAttribute("role", state.detail ? "status" : "alert")
      const copy = element("div", "osap-banner-copy")
      copy.append(icon("alert", 15), element("span", "osap-banner-text", state.detail ? `${TEXT.detailRefreshFailed} ${state.detailError}` : `${TEXT.detailErrorTitle}. ${state.detailError}`))
      const retry = element("button", "osap-button osap-button-quiet", TEXT.retry)
      retry.type = "button"
      retry.addEventListener("click", () => void loadDetail(worker.sessionID, false))
      banner.append(copy, retry)
      detailScroll.appendChild(banner)
    }
    if (state.detail) {
      detailScroll.append(
        createFilesSection(state.detail),
        createResultSection(worker, state.detail),
        createActivitySection(state.detail),
        createMessagesSection(state.detail),
      )
    }

    const holdComposer = state.composingID === worker.sessionID && activeInput && composerHost.contains(activeInput)
    if (holdComposer) {
      state.composerPending = true
    } else {
      if (state.composingID === worker.sessionID) state.composingID = null
      state.composerPending = false
      composerHost.replaceChildren(buildComposer(worker))
    }
    detailScroll.scrollTop = previousScroll
    if (!holdComposer && activeInput && activeInput.isConnected === false) {
      const next = composerHost.querySelector(".osap-composer-input")
      if (next && !next.disabled) {
        next.focus({ preventScroll: true })
        try {
          if (selectionStart !== null) next.setSelectionRange(selectionStart, selectionEnd)
        } catch {}
        next.scrollTop = inputScroll
      }
    }
  }

  function renderAll() {
    if (!root) return
    updateLauncher()
    if (!state.open) {
      root.hidden = true
      return
    }
    root.hidden = false
    renderHeader()
    const worker = selectedWorker()
    listView.hidden = Boolean(worker)
    detailView.hidden = !worker
    if (worker) renderDetail()
    else renderList()
    panel.setAttribute("aria-busy", state.loading || state.refreshing || state.detailLoading || Boolean(state.busy) ? "true" : "false")
  }

  function focusSoon(selector) {
    queueMicrotask(() => {
      if (!root || root.hidden) return
      const target = root.querySelector(selector)
      if (target && !target.disabled) {
        try {
          target.focus({ preventScroll: true })
        } catch {}
      }
    })
  }

  function clearCompositionHold() {
    state.composingID = null
    state.composerPending = false
    if (composerResumeTimer) {
      window.clearTimeout(composerResumeTimer)
      composerResumeTimer = 0
    }
  }

  function openPanel() {
    if (!state.routeID) return
    state.open = true
    state.confirm = null
    renderAll()
    void refreshAll({ detail: Boolean(selectedWorker()), quiet: true })
    if (selectedWorker()) focusSoon(".osap-back")
    else focusSoon(".osap-search-input")
  }

  function closePanel() {
    if (!state.open) return
    clearCompositionHold()
    state.open = false
    state.confirm = null
    renderAll()
    if (launcher && launcher.isConnected) {
      try {
        launcher.focus({ preventScroll: true })
      } catch {}
    }
  }

  function backToList() {
    const previous = state.selectedID
    if (state.busy) return
    clearCompositionHold()
    state.selectedID = null
    state.confirm = null
    detailToken += 1
    renderAll()
    if (previous) {
      queueMicrotask(() => {
        const row = listScroll && Array.from(listScroll.querySelectorAll(".osap-row")).find((item) => item.dataset.sessionId === previous)
        if (row) {
          try {
            row.focus({ preventScroll: true })
          } catch {}
        }
      })
    }
  }

  function selectWorker(sessionID) {
    if (state.busy) return
    const worker = state.workers.find((item) => item.sessionID === sessionID)
    if (!worker) return
    clearCompositionHold()
    state.selectedID = sessionID
    state.confirm = null
    state.detail = null
    state.detailError = ""
    state.detailSession = sessionID
    state.detailLoading = true
    state.listNotice = ""
    detailToken += 1
    renderAll()
    focusSoon(".osap-back")
    void loadDetail(sessionID, false)
  }

  function askConfirm(kind) {
    const worker = selectedWorker()
    if (!worker || !worker.canSend || state.busy) return
    if (kind === "stop" && worker.status !== "running") return
    if (kind === "interrupt" && !(state.drafts.get(worker.sessionID) || "").trim()) return
    state.confirm = kind
    state.feedbacks.delete(worker.sessionID)
    renderDetail()
    focusSoon(".osap-confirm .osap-button-ghost")
  }

  function cancelConfirm() {
    const worker = selectedWorker()
    if (state.busy) return
    const kind = state.confirm
    state.confirm = null
    renderDetail()
    if (!worker) return
    const selector = kind === "interrupt" ? '[data-action="interrupt"]' : kind === "stop" ? '[data-action="stop"]' : ".osap-composer-input"
    focusSoon(selector)
  }

  async function runControl(mode) {
    const worker = selectedWorker()
    if (!worker || !worker.canSend || state.busy || !state.parentID) return
    if ((mode === "stop" || mode === "interrupt") && !state.confirm) return
    const text = mode === "stop" ? "" : (state.drafts.get(worker.sessionID) || "").trim()
    if (mode !== "stop" && !text) return
    const sessionID = worker.sessionID
    const parentID = state.parentID
    const id = requestID()
    state.busy = { mode, sessionID }
    state.confirm = null
    state.feedbacks.delete(sessionID)
    renderDetail()

    let result = null
    let thrown = null
    try {
      result = await bridge.control(parentID, sessionID, { mode, text, requestID: id })
    } catch (error) {
      thrown = error
    }

    if (state.busy && state.busy.sessionID === sessionID) state.busy = null
    let feedback
    if (!thrown && result && result.ok === true) {
      if (mode !== "stop") state.drafts.delete(sessionID)
      let base
      let tone = "success"
      if (mode === "stop") base = TEXT.feedbackStop(workerName(worker))
      else if (mode === "interrupt") base = TEXT.feedbackInterrupt(workerName(worker))
      else if (mode === "queue") {
        if (result.queued === false) {
          base = TEXT.feedbackNotQueued
          tone = "info"
        } else base = TEXT.feedbackQueue(workerName(worker))
      } else if (result.queued === true) base = TEXT.feedbackQueue(workerName(worker))
      else base = TEXT.feedbackSend(workerName(worker))
      const serverMessage = clean(result.message)
      feedback = { tone, text: serverMessage && !base.includes(serverMessage) ? `${base} ${serverMessage}` : base }
    } else if (thrown) {
      const errorMessage = thrown && typeof thrown.message === "string" ? thrown.message.trim() : ""
      feedback = { tone: "error", text: errorMessage && errorMessage !== TEXT.networkFailed ? `${TEXT.networkFailed} ${errorMessage}` : TEXT.networkFailed }
    } else {
      feedback = { tone: "error", text: `${TEXT.operationFailed} ${responseDetail(result, TEXT.unknownError)}` }
    }
    state.feedbacks.set(sessionID, feedback)
    if (state.parentID === parentID && state.routeID) {
      if (state.selectedID === sessionID && state.open) renderDetail()
      else renderAll()
      void refreshAll({ detail: state.open && state.selectedID === sessionID, quiet: true })
    }
    if (state.open && state.selectedID === sessionID) {
      if (feedback.tone === "error") focusSoon(".osap-composer-input")
      else focusSoon(".osap-composer-input")
    }
  }

  async function resolveParent(id) {
    if (!id) return null
    if (typeof bridge.get !== "function") return id
    try {
      const current = await bridge.get(id)
      const parentID = clean(current && current.parentID)
      if (parentID && parentID !== id) return parentID
    } catch {}
    return id
  }

  async function refreshAll(options = {}) {
    const parentID = state.parentID
    const routeID = state.routeID
    if (!parentID || !routeID) return
    const token = ++refreshToken
    let expectedParent = parentID
    if (!state.workersLoaded) state.loading = true
    else state.refreshing = true
    state.refreshError = ""
    renderAll()

    if (options.quiet && state.workers.length === 0 && state.parentID === state.routeID) {
      const candidate = await resolveParent(routeID)
      if (token !== refreshToken) return
      if (candidate && candidate !== state.parentID && state.routeID === routeID) {
        state.parentID = candidate
        expectedParent = candidate
        options = { ...options, detail: false }
      }
    }

    let response
    try {
      response = await bridge.snapshot(state.parentID)
    } catch (error) {
      response = { ok: false, code: "bridge", message: error && typeof error.message === "string" ? error.message : "" }
    }
    if (token !== refreshToken || state.routeID !== routeID || state.parentID !== expectedParent) return

    if (!response || typeof response !== "object" || response.ok !== true || !Array.isArray(response.workers)) {
      const detail = responseDetail(response, TEXT.invalidResponse)
      if (state.workersLoaded) state.refreshError = detail
      else state.error = detail
      state.loading = false
      state.refreshing = false
      renderAll()
      return
    }

    const workers = normalizeWorkers(response.workers, state.parentID)
    const previousSelected = selectedWorker()
    state.workers = workers
    state.workersLoaded = true
    state.loading = false
    state.refreshing = false
    state.error = ""
    if (state.selectedID) {
      const nextSelected = workers.find((worker) => worker.sessionID === state.selectedID)
      if (!nextSelected) {
        state.selectedID = null
        state.detail = null
        state.detailError = ""
        state.detailSession = null
        state.confirm = null
        state.feedbacks.delete(previousSelected ? previousSelected.sessionID : "")
        state.listNotice = TEXT.selectedGone
        detailToken += 1
      } else if (state.confirm && (state.confirm === "stop" || state.confirm === "interrupt") && nextSelected.status !== "running") {
        state.confirm = null
        state.feedbacks.set(nextSelected.sessionID, { tone: "info", text: TEXT.stateChanged })
      } else if (state.confirm === "interrupt" && !(state.drafts.get(nextSelected.sessionID) || "").trim()) {
        state.confirm = null
      }
    }
    renderAll()
    if (state.selectedID && state.open) {
      void loadDetail(state.selectedID, Boolean(state.detail))
    }
  }

  async function loadDetail(sessionID, quiet) {
    const parentID = state.parentID
    if (!parentID || !sessionID) return
    const token = ++detailToken
    if (!quiet || !state.detail) state.detail = null
    state.detailLoading = true
    if (!quiet) state.detailError = ""
    state.detailSession = sessionID
    if (state.open && state.selectedID === sessionID) renderDetail()
    let response
    try {
      response = await bridge.detail(parentID, sessionID)
    } catch (error) {
      response = { ok: false, code: "bridge", message: error && typeof error.message === "string" ? error.message : "" }
    }
    if (token !== detailToken || state.parentID !== parentID || state.selectedID !== sessionID) return
    state.detailLoading = false
    if (!response || typeof response !== "object" || response.ok !== true) {
      state.detailError = responseDetail(response, TEXT.invalidResponse)
    } else {
      state.detail = normalizeDetail(response)
      state.detailError = ""
    }
    if (state.open) renderDetail()
  }

  function scheduleRefresh(delay = 90) {
    clearTimeout(refreshTimer)
    refreshTimer = 0
    if (document.hidden) {
      refreshDeferred = true
      return
    }
    refreshTimer = window.setTimeout(() => {
      refreshTimer = 0
      if (document.hidden) {
        refreshDeferred = true
        return
      }
      refreshDeferred = false
      if (!state.parentID) return
      void refreshAll({ detail: Boolean(state.selectedID), quiet: true })
    }, delay)
  }

  function syncPlacement() {
    placementTimer = 0
    const headerNode = document.querySelector("header.workspace-header, .workspace-header")
    const visible = Boolean(launcher && !launcher.hidden)
    if (!headerNode || !visible) {
      if (launcher && launcher.isConnected) launcher.remove()
      return
    }
    if (launcher.parentElement !== headerNode) headerNode.appendChild(launcher)
  }

  function schedulePlacement() {
    if (placementTimer) return
    placementTimer = window.setTimeout(syncPlacement, 40)
  }

  async function syncRoute(force = false) {
    const nextID = readSessionID()
    if (!force && nextID === state.routeID) return
    const token = ++routeToken
    clearTimeout(refreshTimer)
    refreshTimer = 0
    refreshDeferred = false
    clearCompositionHold()
    refreshToken += 1
    detailToken += 1
    if (state.open) state.open = false
    state.routeID = nextID
    state.parentID = nextID
    state.workers = []
    state.workersLoaded = false
    state.loading = Boolean(nextID)
    state.refreshing = false
    state.error = ""
    state.refreshError = ""
    state.search = ""
    state.filter = "all"
    state.selectedID = null
    state.detail = null
    state.detailLoading = false
    state.detailError = ""
    state.detailSession = null
    state.listNotice = ""
    state.busy = null
    state.confirm = null
    state.drafts.clear()
    state.feedbacks.clear()
    if (searchInput) searchInput.value = ""
    if (launcher && launcher.isConnected) launcher.remove()
    renderAll()
    if (!nextID) return
    const parentID = await resolveParent(nextID)
    if (token !== routeToken || state.routeID !== nextID) return
    state.parentID = parentID
    await refreshAll({ detail: false, quiet: false })
    schedulePlacement()
  }

  function onKeydown(event) {
    if (!state.open || event.key !== "Escape") return
    const active = document.activeElement
    const inside = root && (root.contains(event.target) || root.contains(active))
    if (!inside) return
    if (state.busy) return
    event.preventDefault()
    event.stopPropagation()
    if (state.confirm) cancelConfirm()
    else if (state.selectedID) backToList()
    else closePanel()
  }

  function init() {
    createLauncher()
    createRoot()
    renderAll()
    try {
      bridge.onChange(() => scheduleRefresh(90))
    } catch {}
    window.addEventListener("popstate", () => void syncRoute())
    window.addEventListener("hashchange", () => void syncRoute())
    window.addEventListener("focus", () => scheduleRefresh(150))
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (refreshTimer) {
          clearTimeout(refreshTimer)
          refreshTimer = 0
          refreshDeferred = true
        }
        return
      }
      if (refreshDeferred) {
        refreshDeferred = false
        scheduleRefresh(60)
      }
    })
    document.addEventListener("keydown", onKeydown, true)
    if (typeof MutationObserver === "function" && document.documentElement) {
      new MutationObserver((records) => {
        let relevant = false
        for (const record of records) {
          if (own(record.target)) continue
          if (record.type === "attributes") {
            if (record.target === header || (record.target.matches && record.target.matches(".workspace-header"))) {
              relevant = true
              break
            }
            continue
          }
          for (const node of [...record.addedNodes, ...record.removedNodes]) {
            if (own(node)) continue
            if (node.nodeType !== 1) continue
            if (
              node.matches?.(".workspace-header") ||
              node.querySelector?.(".workspace-header") ||
              node === launcher ||
              node.contains?.(launcher)
            ) {
              relevant = true
              break
            }
          }
          if (relevant) break
        }
        if (relevant) schedulePlacement()
      }).observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class"],
      })
    }
    window.setInterval(() => {
      const current = readSessionID()
      if (current !== state.routeID) void syncRoute()
      else if (launcher && !launcher.hidden && launcher.parentElement !== document.querySelector("header.workspace-header, .workspace-header")) schedulePlacement()
    }, 350)
    void syncRoute(true)
  }

  if (document.body) init()
  else document.addEventListener("DOMContentLoaded", init, { once: true })
})()
