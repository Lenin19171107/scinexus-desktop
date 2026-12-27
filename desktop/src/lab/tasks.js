const STATUS_ORDER = ["done", "unknown", "pending", "running", "stopped", "failed"]

const STATUS = {
  done: { tone: "ok", zh: "已确认完成", en: "Done" },
  unknown: { tone: "warn", zh: "需核对", en: "Needs review" },
  pending: { tone: "muted", zh: "待发送", en: "Pending send" },
  running: { tone: "accent", zh: "运行中", en: "Running" },
  stopped: { tone: "warn", zh: "已停止", en: "Stopped" },
  failed: { tone: "bad", zh: "失败", en: "Failed" },
}

const RECEIPTS = {
  completed: { zh: "完成回执", en: "Completion receipt", rowZh: "完成", rowEn: "complete", tone: "ok" },
  partial: { zh: "部分交付回执", en: "Partial-delivery receipt", rowZh: "仅部分交付", rowEn: "partial delivery only", tone: "warn" },
  missing: { zh: "回执缺失", en: "Receipt missing", rowZh: "缺失", rowEn: "missing", tone: "warn" },
  error: { zh: "失败回执", en: "Failure receipt", rowZh: "失败", rowEn: "failure", tone: "bad" },
  provider_error: { zh: "模型服务失败回执", en: "Provider-error receipt", rowZh: "模型服务失败", rowEn: "provider error", tone: "bad" },
  timed_out: { zh: "超时回执", en: "Timeout receipt", rowZh: "超时", rowEn: "timed out", tone: "bad" },
  submitted: { zh: "已提交，未确认完成", en: "Submitted; completion unconfirmed", rowZh: "已提交，未确认", rowEn: "submitted, unconfirmed", tone: "warn" },
  interrupted: { zh: "中断回执", en: "Interruption receipt", rowZh: "中断", rowEn: "interrupted", tone: "warn" },
  restart: { zh: "重启中断回执", en: "Restart-interruption receipt", rowZh: "重启中断", rowEn: "restart interruption", tone: "warn" },
  max_steps: { zh: "步数上限中断回执", en: "Step-limit interruption receipt", rowZh: "步数上限中断", rowEn: "step-limit interruption", tone: "warn" },
  cancelled: { zh: "取消回执", en: "Cancellation receipt", rowZh: "已取消", rowEn: "cancelled", tone: "warn" },
  canceled: { zh: "取消回执", en: "Cancellation receipt", rowZh: "已取消", rowEn: "cancelled", tone: "warn" },
  confirmed: { zh: "已确认回执", en: "Confirmed receipt", rowZh: "已确认", rowEn: "confirmed", tone: "ok" },
  disposed: { zh: "已处置回执", en: "Disposed receipt", rowZh: "已处置", rowEn: "disposed", tone: "muted" },
  deleted: { zh: "已删除回执", en: "Deleted receipt", rowZh: "已删除", rowEn: "deleted", tone: "muted" },
}

const ACK_TAGS = ["（本人已阅，不改变任务结果）", "(Acknowledged by user; outcome unchanged)"]

function element(tag, properties = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(properties)) {
    if (value === undefined || value === null || value === false) continue
    if (key === "class") node.className = value
    else if (key === "text") node.textContent = value
    else if (key === "disabled") node.disabled = Boolean(value)
    else if (key === "onClick" && typeof value === "function") node.addEventListener("click", value)
    else node.setAttribute(key, value === true ? "" : String(value))
  }
  for (const child of children) append(node, child)
  return node
}

function append(parent, child) {
  if (child === undefined || child === null || child === false) return
  if (Array.isArray(child)) {
    for (const entry of child) append(parent, entry)
  } else if (child instanceof Node) {
    parent.append(child)
  } else {
    parent.append(document.createTextNode(String(child)))
  }
}

function errorText(error, fallback) {
  if (error instanceof Error && error.message.trim()) return error.message
  if (typeof error === "string" && error.trim()) return error.trim()
  return fallback
}

function missingValue(value) {
  if (typeof value !== "string") return true
  const trimmed = value.trim()
  return !trimmed || trimmed === "未返回" || trimmed.toLowerCase() === "not returned"
}

function persistedAck(item) {
  return ACK_TAGS.some(tag => item.detail.includes(tag))
}

function receiptInfo(raw, status, zh) {
  const value = typeof raw === "string" ? raw.trim() : ""
  if (!value) {
    return {
      raw: "",
      key: "",
      mapped: false,
      present: false,
      label: zh ? "未返回回执" : "Receipt not returned",
      row: zh ? "回执：未返回" : "Receipt: not returned",
      tone: status === "done" || status === "unknown" ? "warn" : "muted",
    }
  }
  const key = value.toLowerCase()
  const mapped = RECEIPTS[key]
  if (!mapped) {
    return {
      raw: value,
      key,
      mapped: false,
      present: true,
      label: value,
      row: zh ? "回执：已返回文本" : "Receipt: text returned",
      tone: status === "done" ? "ok" : "muted",
    }
  }
  return {
    raw: value,
    key,
    mapped: true,
    present: key !== "missing",
    label: zh ? mapped.zh : mapped.en,
    row: zh ? `回执：${mapped.rowZh}` : `Receipt: ${mapped.rowEn}`,
    tone: mapped.tone,
  }
}

function guidance(item, receipt, zh) {
  if (item.status === "done") {
    return receipt.key === "completed"
      ? (zh
          ? "记录已确认完成并收到完成回执。是否全部交付、是否存在部分缺项，仍以回执原文、记录说明和交付文件为准；完成不等于独立验收，也不证明科学结论成立。"
          : "The record is confirmed complete with a completion receipt. Check the receipt text, notes and delivered files for what was actually delivered or left out. Completion is not independent sign-off or proof of a scientific claim.")
      : (zh
          ? "记录结果为已确认完成，但未返回标准完成回执。请核对回执原文、记录说明和交付文件，不把它直接当作全部交付或已验收。控制指令被确认也只代表该操作已确认。"
          : "The record is marked done but no standard completion receipt was returned. Check the receipt text, notes and delivered files rather than treating this as full delivery or sign-off. A confirmed control request is only confirmation of that control action.")
  }
  if (item.status === "unknown") {
    if (receipt.key === "partial") {
      return zh
        ? "只返回了部分结果，需本人核对。已返回的片段不能当作完整交付或已验收；缺失部分不会自动续派，也不应直接重复提交。"
        : "Only a partial result was returned and needs your review. Returned fragments are not full delivery or sign-off; missing parts are not resumed automatically and the request should not simply be resubmitted."
    }
    if (receipt.key === "submitted") {
      return zh
        ? "回执文本显示请求已提交，但没有确认完成或交付。工作可能已经发生或产生费用；请先核对原会话与实际结果，不要直接重发。"
        : "The receipt indicates the request was submitted, but completion or delivery is unconfirmed. Work or charges may already have occurred; check the original conversation and actual results before sending anything again."
    }
    return zh
      ? "尚未取得足以确认完成或交付的回执，实时状态也可能未核对。工作可能已经发生或产生费用；请先核对原会话、回执原文和文件，不要直接重发或换模型重跑。"
      : "There is not enough receipt evidence to confirm completion or delivery, and live status may be unverified. Work or charges may already have occurred. Check the original conversation, receipt text and files; do not resend or rerun on another model."
  }
  if (item.status === "pending") {
    return zh
      ? "记录仍在待发送状态，尚未发出；重启后不会自动发送。此页不会替你提交或补发，如需处理请回到原会话由你决定。"
      : "The record is still waiting to be sent and has not gone out; it will not auto-send after a restart. This page will not submit or resend it; decide what to do from the original conversation."
  }
  if (item.status === "running") {
    return zh
      ? "记录显示正在运行。这只表示已有进度，不代表交付完成；切换页面或重新读取不会停止、重启或重新发送任务。"
      : "The record shows a running task. This is progress only, not completed delivery. Leaving or reloading this page does not stop, restart or resend it."
  }
  if (item.status === "stopped") {
    if (receipt.key === "restart") {
      return zh
        ? "任务因重启而中断，交付尚未确认。请核对已保留的说明和文件；未完成的部分不会自动继续或重发。"
        : "The task was interrupted by a restart and delivery is unconfirmed. Review any retained notes and files; unfinished parts are not continued or resent automatically."
    }
    return zh
      ? "记录显示任务已停止、取消或中断，未确认全部交付。请核对已有结果与文件；此页不会自动继续、续派或重发。"
      : "The record shows a stopped, cancelled or interrupted task, with full delivery unconfirmed. Review any retained results and files; this page will not continue, delegate or resend it."
  }
  return zh
    ? "记录显示该次执行失败或被拒绝。失败不等于没有留下可用结果；请核对记录说明、回执和文件，是否重试由你在原会话核对后决定，此页不提供重试。"
    : "This attempt failed or was rejected. A failure does not mean nothing useful was left behind. Review the notes, receipt and files; decide whether to retry only after checking in the original conversation. This page offers no retry."
}

function normalizeTasks(data, zh) {
  if (!data || typeof data !== "object" || !Array.isArray(data.items) || !Array.isArray(data.gaps)) {
    throw new Error(zh ? "任务列表返回了无法识别的结构，未显示任何推测内容。" : "The task list returned an unrecognized structure; nothing was guessed or displayed.")
  }
  if (data.gaps.some(gap => typeof gap !== "string")) {
    throw new Error(zh ? "任务列表的读取说明格式无法识别。" : "The task-list notes could not be recognized.")
  }
  const seen = new Set()
  const items = []
  for (const raw of data.items) {
    if (
      !raw || typeof raw !== "object" ||
      typeof raw.id !== "string" || !raw.id.trim() ||
      typeof raw.title !== "string" ||
      !Object.hasOwn(STATUS, raw.status) ||
      typeof raw.model !== "string" ||
      typeof raw.effort !== "string" ||
      typeof raw.detail !== "string" ||
      typeof raw.receipt !== "string" ||
      typeof raw.attempt !== "string" ||
      typeof raw.updatedAt !== "number" || !Number.isFinite(raw.updatedAt) ||
      !Array.isArray(raw.files) || raw.files.some(file => typeof file !== "string")
    ) {
      throw new Error(zh ? "任务列表含有字段不完整的记录，未显示任何推测内容。" : "The task list contains an incomplete record; nothing was guessed or displayed.")
    }
    if (seen.has(raw.id)) continue
    seen.add(raw.id)
    items.push({
      id: raw.id,
      title: raw.title,
      status: raw.status,
      model: raw.model,
      effort: raw.effort,
      detail: raw.detail,
      updatedAt: raw.updatedAt,
      receipt: raw.receipt,
      attempt: raw.attempt,
      files: raw.files.filter(file => file.trim()),
    })
  }
  return { items, gaps: data.gaps.filter(gap => gap.trim()) }
}

export async function render(container, api) {
  const zh = api.zh !== false
  const text = (chinese, english) => (zh ? chinese : english)
  const signal = api.signal
  let disposed = Boolean(signal?.aborted)
  let loadVersion = 0
  let statusRoot
  let rowsHost = null
  let items = []
  let gaps = []
  let activeFilter = "all"
  let selectedId = null
  let filterButtons = new Map()
  const acknowledged = new Set()

  const stale = () => disposed || Boolean(signal?.aborted)
  const onAbort = () => { disposed = true }
  if (!disposed) signal?.addEventListener("abort", onAbort, { once: true })

  let dateFormat
  try {
    dateFormat = new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
    })
  } catch {
    dateFormat = new Intl.DateTimeFormat(undefined, {
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
    })
  }

  function timeValue(milliseconds) {
    if (!Number.isFinite(milliseconds) || milliseconds <= 0) return null
    const date = new Date(milliseconds)
    if (Number.isNaN(date.getTime())) return null
    return { iso: date.toISOString(), label: dateFormat.format(date) }
  }

  function statusBadge(item) {
    const meta = STATUS[item.status]
    return element("span", { class: `ti-badge ti-badge--${meta.tone}`, "data-status": item.status },
      element("span", { class: "ti-badge-dot", "aria-hidden": "true" }),
      zh ? meta.zh : meta.en)
  }

  function missingNode(label = text("未返回", "Not returned")) {
    return element("span", { class: "ti-missing", text: label })
  }

  function metaValue(value, className = "ti-meta-value") {
    return missingValue(value) ? missingNode() : element("span", { class: className, text: value })
  }

  function metaItem(label, valueNode) {
    return element("span", { class: "ti-meta-item" },
      element("span", { class: "ti-meta-label", text: label }),
      valueNode)
  }

  async function returnToConversation(button) {
    if (stale() || button.disabled) return
    const idle = text("继续会话", "Continue conversation")
    button.disabled = true
    button.setAttribute("aria-busy", "true")
    button.textContent = text("正在返回…", "Returning…")
    try {
      const result = await api.call("core.return", {})
      if (stale()) return
      if (result === false) {
        api.toast(text("未能返回原会话，请从左侧继续当前会话。", "Could not return to the conversation. Continue from the sidebar."))
      }
    } catch (error) {
      if (!stale()) api.toast(errorText(error, text("未能返回原会话，请从左侧继续当前会话。", "Could not return to the conversation. Continue from the sidebar.")))
    } finally {
      if (!stale() && button.isConnected) {
        button.disabled = false
        button.removeAttribute("aria-busy")
        button.textContent = idle
      }
    }
  }

  async function revealFile(path, button) {
    if (stale() || button.disabled) return
    const idle = text("定位文件", "Reveal file")
    button.disabled = true
    button.setAttribute("aria-busy", "true")
    button.textContent = text("正在定位…", "Locating…")
    try {
      const result = await api.call("core.reveal", { path })
      if (stale()) return
      if (result !== true) throw new Error(text("未能定位该文件。", "The file could not be located."))
      api.toast(text("已定位到记录中的文件。", "Revealed the file from this record."))
    } catch (error) {
      if (!stale()) api.toast(errorText(error, text("未能定位该文件，文件可能已移动或本地定位未就绪。", "The file could not be located. It may have moved, or local reveal may not be available.")))
    } finally {
      if (!stale() && button.isConnected) {
        button.disabled = false
        button.removeAttribute("aria-busy")
        button.textContent = idle
      }
    }
  }

  async function acknowledge(item, button) {
    if (stale() || button.disabled || acknowledged.has(item.id)) return
    const idle = text("标记已阅", "Mark as read")
    button.disabled = true
    button.setAttribute("aria-busy", "true")
    button.textContent = text("正在记录…", "Recording…")
    try {
      const result = await api.call("tasks.ack", { id: item.id })
      if (stale()) return
      if (result !== true) throw new Error(text("没有确认已阅状态，请稍后再试。", "The read status was not confirmed. Try again later."))
      acknowledged.add(item.id)
      button.setAttribute("aria-pressed", "true")
      button.removeAttribute("aria-busy")
      button.textContent = text("已阅", "Read")
      renderRows()
      api.toast(text("已标记为已阅。这只表示你看过记录，不认定成功，也不改变任务状态。", "Marked as read. This only records that you have seen it; it does not confirm success or change the task status."))
    } catch (error) {
      if (!stale()) {
        if (button.isConnected) {
          button.disabled = false
          button.removeAttribute("aria-busy")
          button.textContent = idle
        }
        api.toast(errorText(error, text("未能记录已阅状态，请稍后再试。", "Could not record the read status. Try again later.")))
      }
    }
  }

  function detailNode(item) {
    const status = STATUS[item.status]
    const receipt = receiptInfo(item.receipt, item.status, zh)
    const detail = element("article", { class: "ti-detail", "data-status": item.status },
      element("header", { class: "ti-detail-head" },
        element("div", { class: "ti-detail-badges" }, statusBadge(item)),
        element("h3", { class: "ti-detail-title", text: item.title.trim() ? item.title : text("未命名任务", "Untitled task") })))

    detail.append(element("p", { class: `ti-guidance ti-guidance--${status.tone}`, text: guidance(item, receipt, zh) }))

    const receiptSection = element("section", { class: "ti-detail-section" },
      element("h4", { text: text("回执", "Receipt") }))
    if (!receipt.raw) {
      receiptSection.append(element("p", { class: "ti-raw ti-missing", text: text("未返回回执文本。", "No receipt text was returned.") }))
    } else {
      const receiptBox = element("div", { class: `ti-raw ti-receipt-box ti-tone-text--${receipt.tone}` },
        element("p", { class: "ti-receipt-label", text: receipt.label }))
      if (receipt.mapped) {
        receiptBox.append(element("p", { class: "ti-receipt-origin" },
          element("span", { text: text("记录中的原始标记：", "Original marker in the record: ") }),
          element("code", { class: "ti-mono", text: receipt.raw })))
      }
      receiptSection.append(receiptBox)
    }
    if (item.status === "done" && receipt.key !== "completed") {
      receiptSection.append(element("p", { class: "ti-inline-note", text: text("完成状态与回执分别记录，不能互相替代。", "Completion status and receipt are recorded separately and do not replace each other.") }))
    }
    detail.append(receiptSection)

    const notes = element("section", { class: "ti-detail-section" },
      element("h4", { text: text("记录说明", "Record notes") }))
    notes.append(item.detail.trim()
      ? element("div", { class: "ti-raw ti-notes", text: item.detail })
      : element("p", { class: "ti-raw ti-missing", text: text("未返回记录说明。", "No record notes were returned.") }))
    detail.append(notes)

    const filesSection = element("section", { class: "ti-detail-section" },
      element("h4", { text: text("交付文件", "Delivered files") }),
      element("p", { class: "ti-section-hint", text: text("只列出记录中的文件；定位不会移动或修改原件，是否能定位由本机核对。", "Only files named in the record are listed. Revealing does not move or change originals; the machine checks whether each can be located.") }))
    if (item.files.length) {
      const fileList = element("ul", { class: "ti-files" })
      for (const file of item.files) {
        const reveal = element("button", { type: "button", class: "ti-button ti-reveal" },
          element("span", { text: text("定位文件", "Reveal file") }))
        reveal.setAttribute("aria-label", text("定位文件：", "Reveal file: ") + file)
        reveal.addEventListener("click", () => void revealFile(file, reveal))
        fileList.append(element("li", { class: "ti-file" },
          element("code", { class: "ti-file-path", text: file }),
          reveal))
      }
      filesSection.append(fileList)
    } else {
      filesSection.append(element("p", { class: "ti-raw ti-missing", text: text("记录中未列出交付文件；这不代表没有产物。", "No delivered files are listed in this record; this does not mean there are none.") }))
    }
    detail.append(filesSection)

    const updated = timeValue(item.updatedAt)
    const facts = element("dl", { class: "ti-facts" })
    const addFact = (label, value) => {
      facts.append(element("dt", { text: label }), element("dd", {}, value))
    }
    addFact(text("实际模型", "Recorded model"), missingValue(item.model)
      ? missingNode()
      : element("span", { class: "ti-model-value", text: item.model }))
    addFact(text("实际档位", "Recorded effort"), missingValue(item.effort)
      ? missingNode()
      : element("code", { class: "ti-mono", text: item.effort }))
    addFact(text("尝试", "Attempt"), item.attempt.trim()
      ? element("code", { class: "ti-mono", text: item.attempt })
      : missingNode())
    addFact(text("更新时间", "Updated"), updated
      ? element("time", { datetime: updated.iso, text: updated.label })
      : missingNode(text("时间未返回", "Time not returned")))
    detail.append(element("section", { class: "ti-detail-section" },
      element("h4", { text: text("实际执行信息", "Actual execution record") }),
      element("p", { class: "ti-section-hint", text: text("这里只显示记录实际返回的模型、档位与尝试信息，不用期望配置补齐。", "Only the model, effort and attempt values returned by the record are shown; expected settings are not filled in.") }),
      facts))

    const ack = element("button", {
      type: "button",
      class: "ti-button ti-ack",
      "aria-pressed": acknowledged.has(item.id) ? "true" : "false",
      disabled: acknowledged.has(item.id),
      text: acknowledged.has(item.id) ? text("已阅", "Read") : text("标记已阅", "Mark as read"),
    })
    ack.addEventListener("click", () => void acknowledge(item, ack))
    detail.append(element("footer", { class: "ti-detail-foot" },
      ack,
      element("p", { class: "ti-section-hint", text: text("仅表示你本人已查看这条记录，不认定成功、不改变状态，也不会重发任务。", "Only records that you have seen this item. It does not confirm success, change status or resend a task.") })))
    return detail
  }

  function selectItem(item, rowButton) {
    if (stale()) return
    selectedId = item.id
    if (rowsHost) {
      for (const button of rowsHost.querySelectorAll(".ti-row")) {
        if (button === rowButton) button.setAttribute("aria-current", "true")
        else button.removeAttribute("aria-current")
      }
    }
    try {
      const pending = api.inspect(text("任务详情", "Task details"), detailNode(item))
      if (pending && typeof pending.catch === "function") {
        pending.catch(error => {
          if (!stale()) api.toast(errorText(error, text("暂时无法打开任务详情。", "Task details could not be opened.")))
        })
      }
    } catch (error) {
      api.toast(errorText(error, text("暂时无法打开任务详情。", "Task details could not be opened.")))
    }
  }

  function rowNode(item) {
    const receipt = receiptInfo(item.receipt, item.status, zh)
    const updated = timeValue(item.updatedAt)
    const meta = element("div", { class: "ti-row-meta" })
    meta.append(
      metaItem(text("实际模型", "Model"), missingValue(item.model)
        ? missingNode()
        : element("span", { class: "ti-model-value", text: item.model })),
      metaItem(text("实际档位", "Effort"), missingValue(item.effort)
        ? missingNode()
        : element("code", { class: "ti-mono", text: item.effort })),
      metaItem(text("尝试", "Attempt"), item.attempt.trim()
        ? element("code", { class: "ti-mono", text: item.attempt })
        : missingNode()),
      metaItem(text("更新", "Updated"), updated
        ? element("time", { datetime: updated.iso, text: updated.label })
        : missingNode(text("时间未返回", "Time not returned"))),
    )
    if (item.files.length) {
      meta.append(metaItem(text("交付文件", "Delivered files"), element("span", { class: "ti-meta-value num", text: String(item.files.length) })))
    }
    if (acknowledged.has(item.id) && !persistedAck(item)) {
      meta.append(element("span", { class: "ti-meta-item ti-ack-mark", text: text("本人已阅", "Read by user") }))
    }

    const main = element("span", { class: "ti-row-main" },
      element("span", { class: "ti-row-title", text: item.title.trim() ? item.title : text("未命名任务", "Untitled task") }))
    if (item.detail.trim()) main.append(element("span", { class: "ti-row-detail", text: item.detail }))
    main.append(meta)

    const button = element("button", {
      type: "button",
      class: "ti-row",
      "data-task-id": item.id,
      "aria-current": selectedId === item.id ? "true" : undefined,
    }, main,
    element("span", { class: "ti-row-side" },
      statusBadge(item),
      element("span", { class: `ti-receipt-row ti-tone-text--${receipt.tone}`, text: receipt.row })))
    button.addEventListener("click", () => selectItem(item, button))
    return element("li", { class: "ti-row-item" }, button)
  }

  function visibleItems() {
    return activeFilter === "all" ? items : items.filter(item => item.status === activeFilter)
  }

  function renderRows() {
    if (!rowsHost || !rowsHost.isConnected || stale()) return
    rowsHost.replaceChildren(...visibleItems().map(rowNode))
  }

  function chooseFilter(status) {
    if (stale() || activeFilter === status) return
    activeFilter = status
    for (const [key, button] of filterButtons) button.setAttribute("aria-pressed", key === status ? "true" : "false")
    renderRows()
    if (selectedId && !visibleItems().some(item => item.id === selectedId)) {
      selectedId = null
      try { api.closeInspector() } catch {}
    }
  }

  function overview(payload) {
    items = payload.items
    gaps = payload.gaps
    for (const item of items) {
      if (persistedAck(item)) acknowledged.add(item.id)
    }
    selectedId = null
    activeFilter = "all"
    rowsHost = null
    filterButtons = new Map()
    statusRoot.removeAttribute("aria-busy")

    const fragment = document.createDocumentFragment()
    if (gaps.length) {
      const list = element("ul", { class: "ti-gap-list" })
      for (const gap of gaps) list.append(element("li", { text: gap }))
      fragment.append(element("section", { class: "ti-gaps", "aria-label": text("读取说明", "Read notes") },
        element("p", { class: "ti-gaps-title", text: text("本次读取的说明", "Notes from this read") }),
        element("p", { class: "ti-gaps-lead", text: text("以下内容由任务列表返回，包含未接入、未返回、空记录或需要留意的说明；它们不会被当作完成。", "The list returned the following gaps, empty-record notes or cautions; none of them are treated as completion.") }),
        list))
    }
    if (!items.length) {
      fragment.append(element("div", { class: "ti-state ti-empty" },
        element("p", { class: "ti-state-title", text: text("尚未读取到任务记录", "No task records were returned") }),
        element("p", { class: "ti-state-body", text: text("这里没有可显示的已保存记录，并不表示“全部完成”。可能尚未开始、相关来源尚未接入，或状态暂时无法读取；请以上方读取说明为准。此页不会补造任务，也不会自动重试。", "There are no saved records to show, and this does not mean everything is complete. Work may not have started, a source may not be connected, or status may be unreadable. Follow the notes above; this page does not invent tasks or retry them.") })))
      statusRoot.replaceChildren(fragment)
      return
    }

    const present = STATUS_ORDER.filter(status => items.some(item => item.status === status))
    const toolbar = element("div", { class: "ti-overview" },
      element("p", { class: "ti-count", text: text(`共 ${items.length} 项任务记录`, `${items.length} task record${items.length === 1 ? "" : "s"}`) }))
    if (present.length > 1) {
      const filters = element("div", { class: "ti-filters", role: "group", "aria-label": text("按任务状态筛选", "Filter by task status") })
      const addFilter = (key, label, count) => {
        const button = element("button", {
          type: "button",
          class: "ti-filter",
          "aria-pressed": key === activeFilter ? "true" : "false",
        }, element("span", { text: label }), element("span", { class: "ti-filter-count", text: String(count) }))
        button.addEventListener("click", () => chooseFilter(key))
        filterButtons.set(key, button)
        filters.append(button)
      }
      addFilter("all", text("全部", "All"), items.length)
      for (const status of present) addFilter(status, zh ? STATUS[status].zh : STATUS[status].en, items.filter(item => item.status === status).length)
      toolbar.append(filters)
    }
    fragment.append(toolbar)
    rowsHost = element("ul", { class: "ti-list", "aria-label": text("任务列表", "Task records") })
    fragment.append(rowsHost)
    fragment.append(element("p", { class: "ti-footnote", text: text("相同记录 ID 的重复条目只显示一次；同一任务的不同尝试仍分别保留。此页不提供重试、重发、续派或启动任务的按钮。", "Duplicate entries with the same record ID are shown once; separate attempts remain separate. This page provides no button to retry, resend, delegate or start a task.") }))
    statusRoot.replaceChildren(fragment)
    renderRows()
  }

  function showLoading() {
    rowsHost = null
    root.setAttribute("aria-busy", "true")
    statusRoot.replaceChildren(element("div", { class: "ti-state ti-loading", role: "status", "aria-live": "polite" },
      element("p", { class: "ti-state-title", text: text("正在读取任务记录…", "Loading task records…") }),
      element("p", { class: "ti-state-body", text: text("正在核对当前项目的本地记录与可读来源；只读取，不会启动或重发任务。", "Reading local records and available sources for this project. This is read-only and does not start or resend work.") })))
  }

  function showFailure(message) {
    rowsHost = null
    root.removeAttribute("aria-busy")
    const retry = element("button", { type: "button", class: "primary ti-retry", text: text("重新读取记录", "Reload records") })
    retry.addEventListener("click", () => {
      if (stale() || retry.disabled) return
      retry.disabled = true
      retry.textContent = text("正在重新读取…", "Reloading…")
      void load()
    })
    statusRoot.replaceChildren(element("div", { class: "ti-state ti-state-error", role: "alert" },
      element("p", { class: "ti-state-title", text: text("暂时无法读取任务列表", "Task records could not be loaded") }),
      element("p", { class: "ti-state-body", text: message }),
      element("p", { class: "ti-state-body", text: text("重新读取只会再次查看记录，不会重试、重发或启动任何任务。", "Reloading only reads the records again; it does not retry, resend or start any task.") }),
      retry))
  }

  async function load() {
    if (stale()) return
    const version = ++loadVersion
    showLoading()
    try {
      const raw = await api.call("tasks.list", {})
      if (stale() || version !== loadVersion) return
      overview(normalizeTasks(raw, zh))
    } catch (error) {
      if (stale() || version !== loadVersion) return
      showFailure(errorText(error, text("读取任务记录时发生了未返回原因的错误。", "An error occurred while reading task records, with no reason returned.")))
    }
  }

  const intro = element("p", { class: "ti-intro", text: text("核对每个任务实际走到了哪里。状态、回执与文件按记录显示；此页不会重新发送任务，也不把完成直接当作已验收。", "Check where each task actually stands. Status, receipts and files are shown as recorded; this page never resends work or treats completion as sign-off.") })
  const resume = element("button", { type: "button", class: "primary ti-continue", text: text("继续会话", "Continue conversation") })
  resume.addEventListener("click", () => void returnToConversation(resume))
  const root = element("section", { class: "ti-inbox", "aria-label": text("任务收件箱", "Task inbox") },
    element("div", { class: "ti-top" }, intro, resume))
  statusRoot = element("div", { class: "ti-status-host" })
  root.append(statusRoot)
  container.replaceChildren(root)
  void load()

  return function cleanup() {
    disposed = true
    loadVersion += 1
    signal?.removeEventListener("abort", onAbort)
  }
}
