const STATUS = {
  active: { zh: "运行中", en: "Active", tone: "ok" },
  paused: { zh: "已暂停", en: "Paused", tone: "warn" },
  expired: { zh: "已过期", en: "Expired", tone: "" },
  exhausted: { zh: "额度已用完", en: "Request limit reached", tone: "" },
  missed: { zh: "已错过（未执行）", en: "Missed without running", tone: "warn" },
  stopped: { zh: "已停止", en: "Stopped", tone: "" },
}
const RUN = {
  ok: { zh: "完成", en: "Completed" },
  changed: { zh: "发现变动", en: "Changes found" },
  unchanged: { zh: "没有变动", en: "No changes" },
  unavailable: { zh: "记录暂不可读，未执行", en: "Record unavailable; skipped" },
  missed: { zh: "错过时点，未补跑", en: "Slot missed; not replayed" },
  error: { zh: "请求失败", en: "Request failed" },
}
const ERRORS = {
  limited: { zh: "元数据服务暂时限流", en: "Metadata service rate-limited the request" },
  http: { zh: "元数据服务返回错误状态", en: "Metadata service returned an error status" },
  network: { zh: "网络连接失败", en: "Network connection failed" },
  timeout: { zh: "元数据请求超时", en: "Metadata request timed out" },
  "timeout-or-aborted": { zh: "元数据请求超时或被中止", en: "Metadata request timed out or was aborted" },
  invalid: { zh: "返回内容不是可识别的公开题录", en: "Response was not recognizable public metadata" },
  oversized: { zh: "返回内容超过大小上限", en: "Response exceeded the size limit" },
}
const EVIDENCE_STATUS = {
  verified: { zh: "内容与记录一致", en: "Matches record" },
  changed: { zh: "内容已变化", en: "Changed" },
  missing: { zh: "缺失", en: "Missing" },
  unverified: { zh: "尚未校验", en: "Not checked" },
  unavailable: { zh: "暂不可读", en: "Unavailable" },
}
const ROLES = {
  input: { zh: "输入", en: "Input" },
  script: { zh: "脚本", en: "Script" },
  output: { zh: "输出", en: "Output" },
  log: { zh: "日志", en: "Log" },
  source: { zh: "来源", en: "Source" },
}
const WEEKDAYS = {
  zh: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
}

const say = (api, zh, en) => (api.zh ? zh : en)
const localText = (table, api) => (api.zh ? table.zh : table.en)
const pad2 = (value) => String(value).padStart(2, "0")

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue
    if (key === "class") node.className = value
    else if (key === "text") node.textContent = value
    else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value)
    } else if (key === "dataset" && typeof value === "object") {
      for (const [name, val] of Object.entries(value)) node.dataset[name] = String(val)
    } else if (["value", "checked", "disabled", "required", "maxLength", "readOnly", "tabIndex"].includes(key)) {
      node[key] = value
    } else {
      node.setAttribute(key, value === true ? "" : String(value))
    }
  }
  append(node, children)
  return node
}

function append(parent, children) {
  for (const child of children) {
    if (child === undefined || child === null || child === false) continue
    if (Array.isArray(child)) append(parent, child)
    else if (child instanceof Node) parent.append(child)
    else parent.append(document.createTextNode(String(child)))
  }
}

function option(value, label, selected = false) {
  return el("option", { value, selected }, label)
}

function badge(text, tone = "", extra = {}) {
  return el("span", { class: `badge schedule-badge${tone ? ` ${tone}` : ""}`, ...extra }, text)
}

function formatTime(ms, api) {
  if (!Number.isFinite(ms)) return say(api, "未安排", "Not scheduled")
  try {
    return new Intl.DateTimeFormat(api.zh ? "zh-CN" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ms))
  } catch {
    return new Date(ms).toLocaleString()
  }
}

function durationText(minutes, api) {
  if (minutes === 15) return say(api, "15 分钟", "15 minutes")
  if (minutes === 60) return say(api, "1 小时", "1 hour")
  if (minutes === 360) return say(api, "6 小时", "6 hours")
  if (minutes === 1440) return say(api, "24 小时", "24 hours")
  if (minutes === 10080) return say(api, "7 天", "7 days")
  return say(api, `${minutes} 分钟`, `${minutes} minutes`)
}

function messageFrom(error, api) {
  if (error instanceof Error && error.message.trim()) return error.message.trim()
  if (typeof error === "string" && error.trim()) return error.trim()
  return say(api, "操作没有完成，请重试。", "The action did not complete. Try again.")
}

function parseTime(value, fallback = "09:00") {
  const match = /^(\d{2}):(\d{2})$/.exec(String(value || ""))
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return null
  return { hour, minute, value: `${pad2(hour)}:${pad2(minute)}` || fallback }
}

function expiryOptions(kind, minDelayMinutes, existing, now, api) {
  const options = []
  if (
    existing &&
    Number.isFinite(existing.expiresAt) &&
    existing.expiresAt > now + (kind === "literature" ? minDelayMinutes * 60_000 : 0)
  ) {
    options.push({
      value: "keep",
      label: say(api, "保留当前有效期", "Keep current expiry"),
      selected: true,
    })
  }
  if (kind === "local") {
    options.push({ value: "forever", label: say(api, "长期有效，直到我撤销", "No end date; until revoked") })
    for (const [days, zh, en] of [
      [7, "7 天", "7 days"],
      [30, "30 天", "30 days"],
      [90, "90 天", "90 days"],
      [365, "365 天", "365 days"],
    ]) {
      options.push({ value: `d${days}`, label: say(api, `自现在起 ${zh}`, `For ${en} from now`) })
    }
    if (!existing || existing.expiresAt === null || existing.expiresAt <= now) {
      const target = options.find((item) => item.value === "d30")
      if (target) target.selected = true
    }
  } else {
    for (const [minutes, zh, en] of [
      [60, "1 小时", "1 hour"],
      [360, "6 小时", "6 hours"],
      [1440, "24 小时", "24 hours"],
      [4320, "72 小时", "72 hours"],
      [10080, "7 天", "7 days"],
      [20160, "14 天", "14 days"],
      [43200, "30 天", "30 days"],
    ]) {
      if (minutes <= minDelayMinutes) continue
      options.push({ value: `m${minutes}`, label: say(api, `自现在起 ${zh}`, `For ${en} from now`) })
    }
    if (!options.some((item) => item.selected)) options[0].selected = true
  }
  return options
}

function expirationFromSelect(value, kind, existing, now, api) {
  if (value === "keep") {
    if (existing && Number.isFinite(existing.expiresAt) && existing.expiresAt > now) return existing.expiresAt
    throw new Error(say(api, "当前有效期已过，请重新选择。", "The old expiry has passed. Choose a new one."))
  }
  if (kind === "local" && value === "forever") return null
  const match = /^([dm])(\d+)$/.exec(String(value || ""))
  if (!match) throw new Error(say(api, "请选择有效期。", "Choose an expiry."))
  const amount = Number(match[2])
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error(say(api, "有效期无效。", "Invalid expiry."))
  return now + (match[1] === "d" ? amount * 86_400_000 : amount * 60_000)
}

function facts(items) {
  return el("dl", { class: "schedule-facts" }, items.filter(Boolean).map(([term, detail]) =>
    el("div", { class: "schedule-fact" }, el("dt", {}, term), el("dd", {}, detail)),
  ))
}

function taskStatusBadge(task, api) {
  const info = STATUS[task.status] || STATUS.stopped
  return badge(localText(info, api), info.tone || "", { "data-status": task.status })
}

function lastRunText(task, api) {
  if (!task.lastRunAt && !task.lastRunStatus) return ""
  if (task.kind === "literature") {
    const run = task.lastRun
    if (!run) return ""
    if (run.status === "error") {
      const reason = ERRORS[run.error] ? localText(ERRORS[run.error], api) : say(api, "请求未完成", "Request did not complete")
      return `${formatTime(run.at, api)} · ${reason}`
    }
    if (run.status === "missed") return `${formatTime(run.at, api)} · ${say(api, "错过时点，未补跑", "Slot missed; not replayed")}`
    return `${formatTime(run.at, api)} · ${say(api, `返回 ${run.found} 条，新增 ${run.newCount} 条`, `${run.found} returned, ${run.newCount} new`)}`
  }
  const info = RUN[task.lastRunStatus]
  return `${task.lastRunAt ? formatTime(task.lastRunAt, api) : ""}${task.lastRunAt && info ? " · " : ""}${info ? localText(info, api) : ""}`
}

export async function render(container, api) {
  let disposed = false
  let busy = false
  let status = null
  let loadFailure = ""
  let pageError = ""
  let litEditor = null

  const root = el("div", { class: "schedule-page" })
  container.replaceChildren(root)

  const onAbort = () => {
    disposed = true
  }
  api.signal?.addEventListener("abort", onAbort, { once: true })
  const cleanup = () => {
    disposed = true
    api.signal?.removeEventListener("abort", onAbort)
  }

  function showError(message) {
    pageError = message
    const box = root.querySelector(".schedule-alert")
    if (box) {
      box.textContent = message
      box.hidden = !message
    }
  }

  async function act(button, action, payload, success, focusKey) {
    if (busy || disposed) return
    busy = true
    pageError = ""
    if (button) {
      button.disabled = true
      button.setAttribute("aria-busy", "true")
    }
    try {
      const next = await api.call(action, payload)
      if (disposed || api.signal?.aborted) return
      status = next
      if (action === "schedule.save" && payload?.task?.kind === "literature") litEditor = null
      if (action === "schedule.revoke" && litEditor === payload?.id) litEditor = null
      if (success) api.toast?.(success)
      paint(focusKey)
    } catch (error) {
      if (disposed) return
      if (action === "schedule.revoke") litEditor = null
      showError(messageFrom(error, api))
    } finally {
      busy = false
      if (button?.isConnected) {
        button.disabled = false
        button.removeAttribute("aria-busy")
      }
    }
  }

  function revokeButton(task, label, focusAfter) {
    let armed = false
    let timer
    const button = el("button", {
      class: "schedule-btn schedule-btn--danger",
      type: "button",
      "data-action": "revoke",
      onClick() {
        if (busy) return
        if (!armed) {
          armed = true
          button.textContent = say(api, "再点一次确认撤销", "Click again to revoke")
          window.clearTimeout(timer)
          timer = window.setTimeout(() => {
            armed = false
            if (button.isConnected) button.textContent = label
          }, 5000)
          return
        }
        window.clearTimeout(timer)
        armed = false
        button.textContent = label
        const text = task.kind === "literature"
          ? say(api, "已撤销公开文献追踪，后续不会再请求。", "Public literature tracking revoked; no further requests will be sent.")
          : say(api, "已撤销本机定时任务。", "Local schedule revoked.")
        void act(button, "schedule.revoke", { id: task.id }, text, focusAfter)
      },
    }, label)
    return button
  }

  function lifecycleButtons(task, focusKey) {
    const nodes = []
    if (task.status === "active") {
      const button = el("button", {
        class: "schedule-btn",
        type: "button",
        "data-action": "pause",
        onClick() {
          const text = task.kind === "literature"
            ? say(api, "追踪已暂停；不会在恢复时补跑。", "Tracking paused; missed slots will not be replayed on resume.")
            : say(api, "定时任务已暂停；恢复时从下一个时点开始。", "Schedule paused; resume starts from a new time.")
          void act(button, "schedule.pause", { id: task.id }, text, focusKey)
        },
      }, say(api, "暂停", "Pause"))
      nodes.push(button)
    } else if (task.status === "paused") {
      const button = el("button", {
        class: "schedule-btn",
        type: "button",
        "data-action": "resume",
        onClick() {
          const text = task.kind === "literature"
            ? say(api, "已重新确认并安排下一次追踪。", "Next run confirmed and scheduled from now.")
            : say(api, "已恢复，下一次时点从现在计算。", "Resumed; the next due time is calculated from now.")
          void act(button, "schedule.resume", { id: task.id }, text, focusKey)
        },
      }, say(api, "恢复…", "Resume…"))
      nodes.push(button)
    }
    return nodes
  }

  function sectionHead(title, description, side) {
    const holder = el("div", { class: "schedule-section-head" })
    const copy = el("div", { class: "schedule-section-copy" })
    copy.append(el("h2", {}, title))
    if (description) copy.append(el("p", { class: "schedule-help" }, description))
    holder.append(copy)
    if (side) holder.append(el("div", { class: "schedule-section-side" }, side))
    return holder
  }

  function buildInbox() {
    const section = el("section", { class: "schedule-inbox", "aria-labelledby": "schedule-inbox-title" })
    const side = el("div", { class: "schedule-inbox-tools" })
    if (status.unread > 0) {
      side.append(badge(say(api, `${status.unread} 条未读`, `${status.unread} unread`), "warn"))
      const ackAll = el("button", {
        type: "button",
        class: "quiet schedule-mini",
        onClick() { void act(ackAll, "schedule.ack", {}, "", "inbox-heading") },
      }, say(api, "全部标为已读", "Mark all read"))
      side.append(ackAll)
    }
    const readCount = status.notices.filter((notice) => notice.read).length
    if (readCount > 0) {
      const clear = el("button", {
        type: "button",
        class: "quiet schedule-mini",
        onClick() { void act(clear, "schedule.clearNotices", {}, say(api, "已清除已读提醒。", "Read reminders cleared."), "inbox-heading") },
      }, say(api, "清除已读", "Clear read"))
      side.append(clear)
    }
    const head = sectionHead(
      say(api, "提醒收件箱", "Reminder inbox"),
      say(
        api,
        "所有提醒只保存在这个项目的本机记录里；新提醒会在这里和系统通知中提示。",
        "Reminders stay in this project's local record. New items appear here and raise the workspace notification.",
      ),
      side,
    )
    head.querySelector("h2").id = "schedule-inbox-heading"
    head.querySelector("h2").dataset.focus = "inbox-heading"
    head.querySelector("h2").tabIndex = -1
    section.append(head)
    if (status.notices.length === 0) {
      section.append(el("div", { class: "schedule-empty" },
        el("p", {}, say(api, "还没有提醒", "No reminders yet")),
        el("span", {}, say(api, "保存并启用下面的本机任务后，第一条提醒会出现在这里。", "Save and enable a local schedule below; its first reminder will appear here.")),
      ))
      return section
    }
    const list = el("div", { class: "schedule-notice-list" })
    for (const notice of status.notices) list.append(buildNotice(notice))
    section.append(list)
    return section
  }

  function noticeKind(notice) {
    if (notice.kind === "weekly") return say(api, "本地周报", "Weekly digest")
    if (notice.kind === "materials") return say(api, "资料变动", "Material change")
    return say(api, "公开题录", "Public metadata")
  }

  function buildNotice(notice) {
    const article = el("article", {
      class: `schedule-notice${notice.read ? "" : " is-unread"}`,
      dataset: { noticeId: notice.id, kind: notice.kind },
      "aria-labelledby": `schedule-notice-title-${notice.id}`,
    })
    const meta = el("div", { class: "schedule-notice-meta" },
      badge(noticeKind(notice), notice.kind === "literature" ? "" : notice.kind === "materials" ? "warn" : "ok"),
      el("time", { datetime: new Date(notice.createdAt).toISOString() }, formatTime(notice.createdAt, api)),
    )
    if (!notice.read) meta.append(badge(say(api, "未读", "Unread"), "warn"))
    const title = el("h3", { id: `schedule-notice-title-${notice.id}`, class: "schedule-notice-title" }, notice.title)
    const body = el("p", { class: "schedule-notice-body" }, notice.body)
    const footer = el("div", { class: "schedule-notice-foot" })
    if (!notice.read) {
      const button = el("button", {
        type: "button",
        class: "quiet schedule-mini",
        "data-action": "ack",
        onClick() { void act(button, "schedule.ack", { id: notice.id }, "", `notice-${notice.id}`) },
      }, say(api, "标为已读", "Mark read"))
      footer.append(button)
    }
    article.append(meta, title, body)
    if (Array.isArray(notice.items) && notice.items.length > 0) {
      article.append(el("ul", { class: "schedule-report-lines" }, notice.items.map((line) => el("li", {}, line))))
    }
    if (Array.isArray(notice.changes) && notice.changes.length > 0) {
      const list = el("ul", { class: "schedule-delta-list" })
      for (const change of notice.changes) list.append(changeRow(change))
      article.append(list)
    }
    if (Array.isArray(notice.results) && notice.results.length > 0) {
      article.append(buildResults(notice))
    }
    if (!footer.childNodes.length) footer.append(el("span", { class: "schedule-muted-text" }, say(api, "已读", "Read")))
    article.append(footer)
    return article
  }

  function changeRow(change) {
    const row = el("li", { class: "schedule-delta", dataset: { change: change.change } })
    let label
    let detail = ""
    if (change.change === "added") {
      label = say(api, "新出现在记录中的依据", "Evidence newly present in the record")
      detail = localText(EVIDENCE_STATUS[change.status] || EVIDENCE_STATUS.unverified, api)
    } else if (change.change === "removed") {
      label = say(api, "不再出现在当前有效记录中", "No longer in the active record")
    } else {
      label = say(api, "记录状态或元数据发生变化", "Recorded state or metadata changed")
      const parts = []
      if (change.statusChanged) {
        parts.push(`${localText(EVIDENCE_STATUS[change.beforeStatus] || EVIDENCE_STATUS.unverified, api)} → ${localText(EVIDENCE_STATUS[change.status] || EVIDENCE_STATUS.unverified, api)}`)
      }
      if (change.digestChanged) parts.push(say(api, "记录摘要不同", "Recorded digest differs"))
      if (change.metadataChanged) parts.push(say(api, "大小或修改时间不同", "Size or modified time differs"))
      detail = parts.join(" · ")
    }
    row.append(
      el("strong", {}, label),
      el("div", { class: "schedule-delta-target" },
        el("code", {}, change.path),
        el("span", {}, ` · ${localText(ROLES[change.role] || ROLES.input, api)} · ${say(api, "结论", "Conclusion")} ${change.claimId} v${change.revision}`),
      ),
    )
    if (detail) row.append(el("p", { class: "schedule-delta-detail" }, detail))
    return row
  }

  function buildResults(notice) {
    const wrap = el("div", { class: "schedule-results" })
    const label = notice.providerName
      ? say(api, `${notice.providerName} 返回的新题录`, `New records from ${notice.providerName}`)
      : say(api, "返回的新题录", "New records returned")
    wrap.append(el("p", { class: "schedule-results-title" }, label, notice.firstRun ? say(api, " · 首次结果", " · First run") : ""))
    const list = el("ol", { class: "schedule-results-list" })
    for (const item of notice.results) {
      const authors = Array.isArray(item.authors) && item.authors.length
        ? item.authors.join(say(api, "、", ", ")) + (item.authors.length >= 8 ? "…" : "")
        : ""
      const meta = [authors, item.year ? String(item.year) : "", item.venue || ""].filter(Boolean).join(" · ")
      const entry = el("li", { class: "schedule-result" },
        el("div", { class: "schedule-result-title" }, item.title),
      )
      if (meta) entry.append(el("div", { class: "schedule-result-meta" }, meta))
      const ids = []
      if (item.doi) ids.push(el("span", { class: "schedule-result-doi" }, `DOI ${item.doi}`))
      if (item.id) ids.push(el("span", { class: "schedule-result-id" }, item.id))
      if (ids.length) entry.append(el("div", { class: "schedule-result-ids" }, ids))
      list.append(entry)
    }
    wrap.append(list)
    return wrap
  }

  function weeklyForm(existing) {
    const now = status.now
    const weekdayOptions = WEEKDAYS[api.zh ? "zh" : "en"].map((name, index) =>
      option(String(index), name, (existing?.weekday ?? 1) === index),
    )
    const weekday = el("select", { name: "weekday", "aria-label": say(api, "星期", "Weekday") }, weekdayOptions)
    const time = el("input", {
      type: "time",
      name: "time",
      step: "60",
      required: true,
      value: existing ? `${pad2(existing.hour)}:${pad2(existing.minute)}` : "09:00",
      "aria-label": say(api, "时间", "Time"),
    })
    const expiry = el("select", { name: "expires", "aria-label": say(api, "有效期", "Expiry") },
      expiryOptions("local", 0, existing, now, api).map((item) => option(item.value, item.label, item.selected)),
    )
    const form = el("form", { class: "schedule-form", novalidate: true })
    const grid = el("div", { class: "schedule-form-grid schedule-form-grid--3" },
      el("label", {}, say(api, "每周提醒日", "Weekday"), weekday),
      el("label", {}, say(api, "本机时间", "Local time"), time),
      el("label", {}, say(api, "有效期", "Valid for"), expiry),
    )
    form.append(grid)
    form.append(el("p", { class: "schedule-help" },
      say(
        api,
        "按这台电脑的本地时间，在到期时汇总当前有效结论、依据状态和记录中的下一步。不会调用 AI，只对本机记录做确定性统计。",
        "At the chosen local time, this summarizes active conclusions, recorded evidence states and the recorded next step. It is deterministic local counting, with no AI call.",
      ),
    ))
    const submit = el("button", { class: "primary", type: "submit", "data-action": "save-weekly" },
      existing ? say(api, "更新并启用周报", "Update and enable digest") : say(api, "保存并启用周报", "Save and enable digest"),
    )
    form.append(el("div", { class: "schedule-form-actions" }, submit))
    form.addEventListener("submit", (event) => {
      event.preventDefault()
      if (busy) return
      try {
        const parsed = parseTime(time.value)
        if (!parsed) throw new Error(say(api, "请输入有效的本地时间。", "Enter a valid local time."))
        const expiresAt = expirationFromSelect(expiry.value, "local", existing, now, api)
        const task = {
          kind: "weekly",
          weekday: Number(weekday.value),
          hour: parsed.hour,
          minute: parsed.minute,
          expiresAt,
        }
        if (existing) {
          task.id = existing.id
          task.revision = existing.revision
        }
        void act(submit, "schedule.save", { task }, say(api, "本地周报已保存并启用。", "Local weekly digest saved and enabled."), "weekly-title")
      } catch (error) {
        showError(messageFrom(error, api))
      }
    })
    return form
  }

  function buildWeekly() {
    const existing = status.tasks.find((task) => task.kind === "weekly")
    const block = el("article", { class: "schedule-local-task", dataset: { taskKind: "weekly" } })
    const title = el("h3", { dataset: { focus: "weekly-title" }, tabIndex: -1 }, say(api, "本地周报", "Local weekly digest"))
    const header = el("div", { class: "schedule-task-head" }, title)
    if (existing) header.append(taskStatusBadge(existing, api))
    block.append(header)
    block.append(el("p", { class: "schedule-help" },
      say(api, "只在工作台保存并生成摘要，不发送邮件、不上传云端，也不需要连接模型。",
        "The digest is saved only in this workbench. Nothing is emailed or uploaded, and no model connection is needed."),
    ))
    if (existing) {
      const last = lastRunText(existing, api)
      block.append(facts([
        [say(api, "下次时点", "Next due"), existing.nextDueAt ? formatTime(existing.nextDueAt, api) : "—"],
        [say(api, "有效期至", "Expires"), existing.expiresAt ? formatTime(existing.expiresAt, api) : say(api, "撤销前有效", "Until revoked")],
        last ? [say(api, "上次检查", "Last check"), last] : null,
      ]))
    }
    block.append(weeklyForm(existing))
    if (existing) {
      const actions = el("div", { class: "schedule-task-actions" },
        lifecycleButtons(existing, "weekly-title"),
        revokeButton(existing, say(api, "撤销周报", "Revoke digest"), "weekly-title"),
      )
      block.append(actions)
    }
    return block
  }

  function buildMaterials() {
    const existing = status.tasks.find((task) => task.kind === "materials")
    const now = status.now
    const activeClaims = (Array.isArray(api.state?.claims) ? api.state.claims : [])
      .filter((claim) => claim && claim.id && !claim.withdrawn)
    const activeIds = new Set(activeClaims.map((claim) => String(claim.id)))
    let selected = new Set(
      Array.isArray(existing?.scopeClaimIds) ? existing.scopeClaimIds.filter((id) => activeIds.has(id)) : [],
    )
    let scoped = Boolean(Array.isArray(existing?.scopeClaimIds) && selected.size > 0)
    const block = el("article", { class: "schedule-local-task", dataset: { taskKind: "materials" } })
    const title = el("h3", { dataset: { focus: "materials-title" }, tabIndex: -1 }, say(api, "资料变动提醒", "Recorded material changes"))
    const header = el("div", { class: "schedule-task-head" }, title)
    if (existing) header.append(taskStatusBadge(existing, api))
    block.append(header)
    block.append(el("p", { class: "schedule-help" },
      say(
        api,
        "只比较工作台快照里已登记依据的状态、记录摘要、大小和修改时间。不会扫描文件夹、读取原文，也不会把缺失或变化自动判成结论错误。",
        "Compares only recorded evidence state, digest, size and modified time in workspace snapshots. It does not scan folders or read source files, and a change does not automatically mark a conclusion wrong.",
      ),
    ))
    if (existing) {
      const last = lastRunText(existing, api)
      block.append(facts([
        [say(api, "下次检查", "Next check"), existing.nextDueAt ? formatTime(existing.nextDueAt, api) : "—"],
        [say(api, "上次基线", "Stored baseline"), say(api, `${existing.baselineCount} 条登记依据`, `${existing.baselineCount} recorded evidence item${existing.baselineCount === 1 ? "" : "s"}`)],
        last ? [say(api, "上次检查", "Last check"), last] : null,
      ]))
    }
    const form = el("form", { class: "schedule-form", novalidate: true })
    const interval = el("select", { name: "interval", "aria-label": say(api, "检查间隔", "Check interval") },
      [15, 60, 360, 1440].map((minutes) => option(String(minutes), durationText(minutes, api), (existing?.intervalMinutes ?? 60) === minutes)),
    )
    const expiry = el("select", { name: "expires", "aria-label": say(api, "有效期", "Expiry") },
      expiryOptions("local", 0, existing, now, api).map((item) => option(item.value, item.label, item.selected)),
    )
    form.append(el("div", { class: "schedule-form-grid schedule-form-grid--2" },
      el("label", {}, say(api, "检查间隔", "Check interval"), interval),
      el("label", {}, say(api, "有效期", "Valid for"), expiry),
    ))

    const groupName = `schedule-material-scope-${existing?.id || "new"}`
    const allRadio = el("input", { type: "radio", name: groupName, value: "all", checked: !scoped })
    const someRadio = el("input", { type: "radio", name: groupName, value: "selected", checked: scoped, disabled: activeClaims.length === 0 })
    const choiceAll = el("label", { class: "schedule-choice" }, allRadio, el("span", {}, say(api, "所有当前有效结论", "All active conclusions")))
    const choiceSome = el("label", { class: "schedule-choice" }, someRadio, el("span", {}, say(api, "仅所选结论", "Selected conclusions only")))
    const checklist = el("div", { class: "schedule-claim-list" })
    if (activeClaims.length === 0) {
      checklist.append(el("p", { class: "schedule-help" }, say(api, "当前没有有效结论，只能监测全部（新出现的登记依据会随后纳入）。", "There are no active conclusions yet, so only All is available; evidence recorded later will be included.")))
    } else {
      for (const claim of activeClaims) {
        const box = el("input", { type: "checkbox", value: String(claim.id), checked: selected.has(String(claim.id)) })
        const excerpt = String(claim.claim || "").replace(/\s+/g, " ").trim()
        const short = excerpt.length > 88 ? `${excerpt.slice(0, 88)}…` : excerpt || say(api, "（无摘要）", "(no text)")
        const row = el("label", { class: "schedule-claim-choice" },
          box,
          el("span", { class: "schedule-claim-copy" },
            el("span", { class: "schedule-claim-title" }, `${say(api, "结论", "Conclusion")} v${claim.revision ?? "?"} · ${short}`),
            el("span", { class: "schedule-claim-id" }, String(claim.id)),
          ),
        )
        box.addEventListener("change", () => {
          if (box.checked) selected.add(String(claim.id))
          else selected.delete(String(claim.id))
          syncScope()
        })
        checklist.append(row)
      }
    }
    function syncScope() {
      if (someRadio.checked) {
        checklist.hidden = false
        checklist.removeAttribute("aria-hidden")
      } else {
        checklist.hidden = true
        checklist.setAttribute("aria-hidden", "true")
      }
    }
    allRadio.addEventListener("change", syncScope)
    someRadio.addEventListener("change", syncScope)
    const fieldset = el("fieldset", { class: "schedule-scope" },
      el("legend", {}, say(api, "监测范围", "Monitoring scope")),
      el("div", { class: "schedule-scope-options" }, choiceAll, choiceSome),
      checklist,
    )
    form.append(fieldset)
    syncScope()
    const submit = el("button", { class: "primary", type: "submit", "data-action": "save-materials" },
      existing ? say(api, "更新基线并启用", "Update baseline and enable") : say(api, "保存并启用提醒", "Save and enable reminder"),
    )
    form.append(el("div", { class: "schedule-form-actions" }, submit))
    form.addEventListener("submit", (event) => {
      event.preventDefault()
      if (busy) return
      try {
        const expiresAt = expirationFromSelect(expiry.value, "local", existing, now, api)
        const scopeClaimIds = someRadio.checked ? [...selected] : null
        if (someRadio.checked && scopeClaimIds.length === 0) {
          throw new Error(say(api, "请至少选择一条有效结论，或改选“所有当前有效结论”。", "Select at least one active conclusion, or choose All active conclusions."))
        }
        const task = {
          kind: "materials",
          intervalMinutes: Number(interval.value),
          scopeClaimIds,
          expiresAt,
        }
        if (existing) {
          task.id = existing.id
          task.revision = existing.revision
        }
        void act(submit, "schedule.save", { task }, say(api, "资料变动提醒已保存，当前记录作为比较基线。", "Material reminder saved; the current record is now the baseline."), "materials-title")
      } catch (error) {
        showError(messageFrom(error, api))
      }
    })
    block.append(form)
    if (existing) {
      block.append(el("div", { class: "schedule-task-actions" },
        lifecycleButtons(existing, "materials-title"),
        revokeButton(existing, say(api, "撤销资料提醒", "Revoke material reminder"), "materials-title"),
      ))
    }
    return block
  }

  function openLiteratureEditor(id = null) {
    litEditor = id || "new"
    paint(id ? `lit-field-${id}` : "new-lit-query")
  }

  function literatureForm(existing) {
    const now = status.now
    const provider = el("select", { name: "provider", "aria-label": say(api, "免费元数据服务", "Free metadata service") },
      status.providers.map((item) => option(item.id, item.name, (existing?.provider ?? "openalex") === item.id)),
    )
    const query = el("input", {
      type: "text",
      name: "query",
      value: existing?.query || "",
      maxLength: 160,
      required: true,
      autocomplete: "off",
      spellcheck: false,
      placeholder: say(api, "例：seedling drought germination", "e.g. seedling drought germination"),
      "aria-label": say(api, "公开检索词", "Public search query"),
    })
    const mode = el("select", { name: "mode", "aria-label": say(api, "追踪方式", "Tracking mode") },
      option("once", say(api, "逐次授权：只请求一次", "One-time: one request only"), (existing?.mode ?? "once") === "once"),
      option("periodic", say(api, "周期授权：按间隔运行", "Periodic: run at an interval"), existing?.mode === "periodic"),
    )
    const startDelay = el("select", { name: "startDelay", "aria-label": say(api, "首次执行延迟", "First-run delay") },
      [1, 15, 60].map((minutes) => option(String(minutes), say(api, `约 ${minutes} 分钟后执行一次`, `Once in about ${minutes} minute${minutes === 1 ? "" : "s"}`), (existing?.mode === "once" ? existing.startDelayMinutes : 1) === minutes)),
    )
    const interval = el("select", { name: "interval", "aria-label": say(api, "追踪频率", "Tracking frequency") },
      [360, 1440, 10080].map((minutes) => option(String(minutes), say(api, `每 ${durationText(minutes, api)}`, `Every ${durationText(minutes, api)}`), (existing?.mode === "periodic" ? existing.intervalMinutes : 360) === minutes)),
    )
    const maxRequests = el("select", { name: "maxRequests", "aria-label": say(api, "总请求上限", "Total request cap") },
      [3, 10, 24, 48].map((count) => option(String(count), say(api, `最多 ${count} 次请求`, `At most ${count} requests`), (existing?.mode === "periodic" ? existing.maxRequests : 10) === count)),
    )
    const maxResults = el("select", { name: "maxResults", "aria-label": say(api, "单次返回上限", "Results per request") },
      [5, 10, 20].map((count) => option(String(count), say(api, `每次最多 ${count} 条题录`, `Up to ${count} records per request`), (existing?.maxResults ?? 10) === count)),
    )
    const expiry = el("select", { name: "expires", "aria-label": say(api, "授权有效期", "Authorization expiry") })
    const currentDelay = () => {
      if (mode.value === "once") return Number(startDelay.value)
      return Number(interval.value)
    }
    const refreshExpiry = () => {
      const items = expiryOptions("literature", currentDelay(), existing, now, api)
      expiry.replaceChildren(...items.map((item) => option(item.value, item.label, item.selected)))
    }
    refreshExpiry()

    const onceField = el("label", { class: "schedule-lit-once" }, say(api, "首次执行", "First run"), startDelay)
    const intervalField = el("label", { class: "schedule-lit-periodic" }, say(api, "首次与后续间隔", "First and recurring interval"), interval)
    const capField = el("label", { class: "schedule-lit-periodic" }, say(api, "总请求上限（含失败尝试）", "Total request cap (including failures)"), maxRequests)
    const syncMode = () => {
      const once = mode.value === "once"
      onceField.hidden = !once
      intervalField.hidden = once
      capField.hidden = once
      startDelay.disabled = !once
      interval.disabled = once
      maxRequests.disabled = once
    }
    mode.addEventListener("change", () => {
      syncMode()
      refreshExpiry()
    })
    startDelay.addEventListener("change", refreshExpiry)
    interval.addEventListener("change", refreshExpiry)
    syncMode()

    const form = el("form", { class: "schedule-form schedule-lit-form", novalidate: true })
    form.append(el("div", { class: "schedule-form-grid schedule-form-grid--2" },
      el("label", {}, say(api, "免费公开元数据源", "Free public metadata source"), provider),
      el("label", {}, say(api, "追踪方式", "Tracking mode"), mode),
    ))
    form.append(el("label", { class: "schedule-query-field" },
      say(api, "公开检索词（会发送到所选元数据服务）", "Public search query (sent to the selected metadata service)"),
      query,
    ))
    form.append(el("p", { class: "schedule-help" },
      say(api, "只填写可公开的检索词。不要在这里写未发表内容、项目名、文件名、个人信息或密钥。检索词会出现在发往元数据 API 的网址中。",
        "Use public search terms only. Never enter unpublished material, project names, filenames, personal information or keys. The query appears in the URL sent to the metadata API."),
    ))
    form.append(el("div", { class: "schedule-form-grid schedule-lit-schedule" },
      onceField, intervalField, capField,
      el("label", {}, say(api, "有效期", "Valid for"), expiry),
      el("label", {}, say(api, "单次返回上限", "Results per request"), maxResults),
    ))
    if (existing) {
      form.append(el("p", { class: "schedule-help schedule-reauth-note" },
        say(
          api,
          "保存时会重新弹出确认，并从确认时刻重新计算有效期与已用次数；旧授权随之替换。相同检索词的已见题录记录会保留，避免重复提醒。",
          "Saving asks for confirmation again and replaces the old grant, counting requests and validity from the new confirmation. Seen records are kept when the source and query stay the same.",
        ),
      ))
    }
    const submit = el("button", { class: "primary", type: "submit", "data-action": "save-literature" },
      existing ? say(api, "重新授权并保存", "Re-authorize and save") : say(api, "审阅并授权…", "Review and authorize…"),
    )
    const cancel = el("button", {
      type: "button",
      "data-action": "cancel-literature",
      onClick() {
        litEditor = null
        paint(existing ? "lit-add" : "lit-title")
      },
    }, say(api, "取消", "Cancel"))
    form.append(el("div", { class: "schedule-form-actions" }, submit, cancel))
    form.addEventListener("submit", (event) => {
      event.preventDefault()
      if (busy) return
      try {
        const text = query.value.replace(/\s+/g, " ").trim()
        if (!text) throw new Error(say(api, "请输入可公开的检索词。", "Enter a public search query."))
        if (text.length > 160 || /[\u0000-\u001f\u007f]/.test(query.value)) {
          throw new Error(say(api, "检索词须为 1–160 个字符的普通文本。", "The query must be plain text, 1–160 characters."))
        }
        const isOnce = mode.value === "once"
        const task = {
          kind: "literature",
          provider: provider.value,
          query: text,
          mode: isOnce ? "once" : "periodic",
          maxResults: Number(maxResults.value),
          expiresAt: expirationFromSelect(expiry.value, "literature", existing, now, api),
        }
        if (isOnce) {
          task.startDelayMinutes = Number(startDelay.value)
        } else {
          task.intervalMinutes = Number(interval.value)
          task.maxRequests = Number(maxRequests.value)
        }
        if (existing) {
          task.id = existing.id
          task.revision = existing.revision
        }
        const finished = existing ? `lit-${existing.id}` : "literature-title"
        const pending = act(submit, "schedule.save", { task }, say(api, "公开文献追踪已按确认保存。", "Public literature tracking saved as confirmed."), finished)
        void pending
      } catch (error) {
        showError(messageFrom(error, api))
      }
    })
    return form
  }

  function buildLiteratureTask(task) {
    const block = el("article", { class: "schedule-lit-task", dataset: { taskId: task.id, focus: `lit-${task.id}` }, tabIndex: -1 })
    const header = el("div", { class: "schedule-task-head" },
      el("h3", {}, task.providerName || task.provider),
      taskStatusBadge(task, api),
    )
    block.append(header)
    block.append(el("p", { class: "schedule-lit-query" }, el("span", { class: "schedule-muted-text" }, say(api, "公开检索词：", "Public query: ")), task.query))
    const cadence = task.mode === "once"
      ? say(api, `逐次授权 · 约 ${task.startDelayMinutes} 分钟后一次`, `One-time · once in about ${task.startDelayMinutes} minute${task.startDelayMinutes === 1 ? "" : "s"}`)
      : say(api, `周期授权 · 每 ${durationText(task.intervalMinutes, api)}`, `Periodic · every ${durationText(task.intervalMinutes, api)}`)
    const last = lastRunText(task, api)
    block.append(facts([
      [say(api, "安排", "Arrangement"), cadence],
      [say(api, "请求额度", "Request budget"), say(api, `已用 ${task.requestsUsed} / 上限 ${task.maxRequests} · 剩 ${task.budgetRemaining}`, `${task.requestsUsed} used / ${task.maxRequests} cap · ${task.budgetRemaining} left`)],
      [say(api, "下次请求尝试", "Next request attempt"), task.nextDueAt ? formatTime(task.nextDueAt, api) : "—"],
      [say(api, "授权有效期至", "Authorization expires"), formatTime(task.expiresAt, api)],
      last ? [say(api, "上次尝试", "Last attempt"), last] : null,
    ]))
    block.append(el("p", { class: "schedule-help" },
      say(api, `授权于 ${formatTime(task.authorizedAt, api)}；每次请求最多取 ${task.maxResults} 条题录，只使用固定的免费元数据地址。`,
        `Authorized ${formatTime(task.authorizedAt, api)}; each request returns up to ${task.maxResults} records from the fixed free metadata endpoint.`),
    ))
    const actions = el("div", { class: "schedule-task-actions" })
    const edit = el("button", {
      type: "button",
      class: "schedule-btn",
      "data-action": "edit-literature",
      onClick() { openLiteratureEditor(task.id) },
    }, say(api, "调整配置…", "Adjust settings…"))
    actions.append(edit)
    actions.append(...lifecycleButtons(task, `lit-${task.id}`))
    actions.append(revokeButton(task, say(api, "撤销追踪", "Revoke tracker"), "literature-title"))
    block.append(actions)
    return block
  }

  function buildLiterature() {
    const section = el("section", { class: "schedule-literature", "aria-labelledby": "schedule-literature-title" })
    const trackers = status.tasks.filter((task) => task.kind === "literature")
    if (litEditor === null && trackers.length === 0) litEditor = "new"
    const add = el("button", {
      type: "button",
      class: "schedule-btn",
      "data-focus": "lit-add",
      onClick() { openLiteratureEditor(null) },
    }, say(api, "新增公开文献追踪…", "Add public literature tracker…"))
    const side = trackers.length >= status.limits.maxTrackers
      ? badge(say(api, `已达 ${status.limits.maxTrackers} 个上限`, `${status.limits.maxTrackers}-tracker limit reached`), "warn")
      : add
    const head = sectionHead(
      say(api, "公开文献追踪（可选）", "Public literature tracking (optional)"),
      say(
        api,
        "只有你在确认框明确批准后才会发起请求，可逐次或按周期授权。仅使用固定的免费公开元数据 API，不调用 AI、不下载全文、不上传项目记录或凭据。",
        "Requests happen only after explicit confirmation, as a one-time or periodic grant. Only fixed free public metadata APIs are used: no AI, no full-text download, and no project records or credentials are uploaded.",
      ),
      side,
    )
    head.querySelector("h2").id = "schedule-literature-title"
    head.querySelector("h2").dataset.focus = "literature-title"
    head.querySelector("h2").tabIndex = -1
    section.append(head)
    section.append(el("div", { class: "schedule-boundary" },
      el("strong", {}, say(api, "费用与数据边界", "Cost and data boundary")),
      el("p", {}, say(
        api,
        "元数据 API 免费，本功能不购买目录、不访问付费全文，也不产生模型费用；现有网络接入可能产生流量费用。只把检索词发给固定的 OpenAlex 或 Crossref 地址，结果仅为公开题录，不代表全文已读或结论获验证。",
        "The metadata APIs are free. This feature buys no catalogs, accesses no paywalled full text, and incurs no model charges; your existing network connection may incur traffic charges. Only the query is sent to the fixed OpenAlex or Crossref endpoint, and results are public bibliographic metadata—not proof that full text was read or a conclusion verified.",
      )),
    ))
    if (trackers.length > 0) {
      const list = el("div", { class: "schedule-lit-list" })
      for (const tracker of trackers) list.append(buildLiteratureTask(tracker))
      section.append(list)
    }
    if (litEditor !== null) {
      const editing = litEditor === "new" ? null : trackers.find((task) => task.id === litEditor) || null
      if (litEditor !== "new" && !editing) litEditor = "new"
      const isNew = litEditor === "new"
      const shell = el("div", { class: `schedule-lit-editor${isNew ? " is-new" : ""}` })
      shell.append(el("h3", { dataset: { focus: `lit-heading-${editing?.id || "new"}` }, tabIndex: -1 },
        isNew ? say(api, "新建公开文献追踪", "New public literature tracker") : say(api, "调整授权（保存需重新确认）", "Adjust authorization (save needs fresh confirmation)"),
      ))
      const form = literatureForm(editing)
      if (isNew) {
        const input = form.querySelector('input[name="query"]')
        if (input) input.dataset.focus = "new-lit-query"
      } else {
        const input = form.querySelector('input[name="query"]')
        if (input) input.dataset.focus = `lit-field-${editing.id}`
      }
      shell.append(form)
      section.append(shell)
    }
    return section
  }

  function paint(focusKey) {
    if (disposed) return
    root.replaceChildren()
    const alert = el("div", { class: "notice bad schedule-alert", role: "alert", hidden: !pageError }, pageError)
    root.append(alert)
    if (!status) {
      root.append(el("div", { class: "schedule-loading", role: "status" },
        el("p", {}, say(api, "正在读取本机提醒设置…", "Reading local reminder settings…")),
        loadFailure ? el("button", {
          type: "button",
          onClick() { void load() },
        }, say(api, "重试", "Try again")) : null,
      ))
      return
    }
    const serviceTone = status.serviceActive ? "ok" : "warn"
    const top = el("section", { class: "schedule-intro", "aria-label": say(api, "本机定时范围", "Local schedule scope") },
      el("p", { class: "schedule-lead" },
        say(
          api,
          "只在你打开并关联这个项目时运行；关闭项目或退出后停止，不随系统开机启动。暂停、到期或切换项目后，不会补跑错过的提醒或请求。",
          "Runs only while this project is open and linked. It stops when the project closes or the app exits, never starts with the operating system, and never replays missed reminders or requests after pausing, expiry or a project switch.",
        ),
      ),
      el("div", { class: "schedule-scope-badges" },
        badge(status.serviceActive ? say(api, "项目内计时服务已就绪", "Project timer service ready") : say(api, "计时服务未就绪", "Timer service not ready"), serviceTone, { "data-service": status.serviceActive ? "active" : "inactive" }),
        badge(say(api, "本机任务不调用 AI", "Local tasks use no AI")),
        badge(say(api, "提醒只存于本项目", "Reminders stay in this project")),
      ),
    )
    root.append(top)
    const body = el("div", { class: "schedule-body" })
    body.append(buildInbox())
    const local = el("section", { class: "schedule-local", "aria-labelledby": "schedule-local-title" })
    const localHead = el("h2", { id: "schedule-local-title", class: "schedule-local-heading" }, say(api, "本机定时任务", "Local schedules"))
    local.append(localHead, buildWeekly(), buildMaterials())
    body.append(local, buildLiterature())
    root.append(body)
    if (focusKey) {
      const target = [...root.querySelectorAll("[data-focus]")].find((node) => node.dataset.focus === focusKey)
      if (target) {
        target.focus({ preventScroll: true })
      }
    }
  }

  async function load() {
    loadFailure = ""
    try {
      const next = await api.call("schedule.status")
      if (disposed || api.signal?.aborted) return
      status = next
      litEditor = null
    } catch (error) {
      if (disposed) return
      loadFailure = messageFrom(error, api)
      showError(loadFailure)
    }
    paint()
  }

  paint()
  await load()
  return cleanup
}
