const FILL_LIMIT = 16000
const SVG_NS = "http://www.w3.org/2000/svg"
const MAX_SIGNALS = 3
const MAX_RESULTS = 3

const EVIDENCE_STATUS = {
  changed: { zh: "已变化", en: "Changed", tone: "warn" },
  missing: { zh: "缺失", en: "Missing", tone: "bad" },
  unavailable: { zh: "暂不可读", en: "Unavailable", tone: "bad" },
  verified: { zh: "已比对相同", en: "Content matched", tone: "ok" },
  unverified: { zh: "未比对内容", en: "Not compared", tone: "" },
}

function make(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue
    if (key === "class") node.className = value
    else if (key === "text") node.textContent = value
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value)
    else if (["value", "checked", "disabled", "readOnly", "maxLength", "title"].includes(key)) node[key] = value
    else node.setAttribute(key, value === true ? "" : String(value))
  }
  for (const child of children.flat(Infinity)) {
    if (child === undefined || child === null || child === false) continue
    node.append(child instanceof Node ? child : document.createTextNode(String(child)))
  }
  return node
}

function icon(name, small = false) {
  const svg = document.createElementNS(SVG_NS, "svg")
  svg.setAttribute("class", small ? "icon small" : "icon")
  svg.setAttribute("aria-hidden", "true")
  svg.setAttribute("focusable", "false")
  const use = document.createElementNS(SVG_NS, "use")
  use.setAttribute("href", `#i-${name}`)
  svg.append(use)
  return svg
}

function normalized(value) {
  return String(value ?? "").replace(/\r\n?/g, "\n")
}

function briefOf(value) {
  return {
    goal: normalized(value?.goal),
    environment: normalized(value?.environment),
    next: normalized(value?.next),
  }
}

function sameBrief(left, right) {
  return left.goal === right.goal && left.environment === right.environment && left.next === right.next
}

function excerpt(value, limit = 160) {
  const line = String(value ?? "").replace(/\s+/g, " ").trim()
  const chars = [...line]
  return chars.length > limit ? chars.slice(0, limit - 1).join("").trimEnd() + "…" : line
}

function baseName(value) {
  return String(value ?? "").split(/[\\/]/).filter(Boolean).pop() || ""
}

function messageOf(error, fallback) {
  const text = error && typeof error.message === "string" ? error.message.trim() : ""
  return text || fallback
}

function count(value, noun) {
  return `${value} ${noun}${value === 1 ? "" : "s"}`
}

/**
 * The continuation page reads the ledger snapshot already loaded by the shell.
 * It only writes on explicit button presses; reading this page never invokes a model.
 */
export async function render(container, api) {
  const state = api.state
  if (!state) return
  const zh = api.zh !== false
  const signal = api.signal
  const text = (chinese, english) => zh ? chinese : english
  let disposed = Boolean(signal?.aborted)
  const alive = () => !disposed && !signal?.aborted
  const onAbort = () => { disposed = true }
  if (!disposed) signal?.addEventListener("abort", onAbort, {once: true})

  let dateFormat
  try {
    dateFormat = new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
      year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
    })
  } catch {
    dateFormat = null
  }
  function dateLabel(value) {
    if (!Number.isFinite(value) || value <= 0) return ""
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return ""
    return dateFormat ? dateFormat.format(date) : date.toISOString().slice(0, 16).replace("T", " ")
  }

  let storedBrief = briefOf(state.brief)
  const allClaims = Array.isArray(state.claims) ? state.claims.filter(claim => claim && typeof claim === "object" && typeof claim.id === "string") : []
  const activeClaims = allClaims.filter(claim => !claim.withdrawn)
  const claimById = new Map(allClaims.map(claim => [claim.id, claim]))
  const allMemories = Array.isArray(state.memories) ? state.memories.filter(memory => memory && typeof memory === "object" && typeof memory.id === "string") : []
  const usableMemories = []
  for (const memory of allMemories) {
    if (memory.active !== true || typeof memory.text !== "string" || !memory.text.trim()) continue
    const claim = claimById.get(memory.claimId)
    if (!claim || claim.withdrawn || Number(claim.revision) !== Number(memory.revision)) continue
    usableMemories.push({memory, claim})
  }
  const inactiveMemoryCount = allMemories.length - usableMemories.length

  function evidenceOf(claim) {
    return Array.isArray(claim?.files) ? claim.files.filter(file => file && typeof file === "object") : []
  }
  function statusLabel(status) {
    const meta = EVIDENCE_STATUS[status]
    return meta ? text(meta.zh, meta.en) : String(status || "")
  }
  function toneOf(status) {
    return EVIDENCE_STATUS[status]?.tone || ""
  }

  const changedPaths = new Set()
  const attention = new Map()
  for (const claim of activeClaims) {
    const files = evidenceOf(claim)
    const changed = files.filter(file => file.status === "changed")
    const missing = files.filter(file => file.status === "missing")
    const unavailable = files.filter(file => file.status === "unavailable")
    for (const file of changed) changedPaths.add(String(file.path || file.locator || ""))
    if (changed.length || missing.length || unavailable.length) {
      attention.set(claim.id, {claim, changed, missing, unavailable})
    }
  }
  const attentionRows = [...attention.values()].sort((left, right) => {
    return (Number(right.claim.updatedAt) || 0) - (Number(left.claim.updatedAt) || 0)
  })
  const affectedCount = attentionRows.filter(row => row.changed.length > 0).length
  const gapCount = attentionRows.filter(row => row.missing.length > 0 || row.unavailable.length > 0).length
  const changedFileCount = changedPaths.size

  let tasksState = {status: "loading"}
  let resultsState = {status: "loading"}
  let importState = {status: state.migrated ? "done" : "loading"}
  let tasksRun = 0
  let resultsRun = 0
  let importRun = 0
  let briefBusy = false
  let nextBusy = false
  let importBusy = false
  let options = []
  let selectedKey = null
  let userSelected = false
  let optionSignature = ""
  const pendingMemory = new Set()

  function toastError(error, fallback) {
    if (alive()) api.toast(messageOf(error, fallback))
  }

  async function safeGo(page, params = {}) {
    try {
      return await api.go(page, params)
    } catch (error) {
      toastError(error, text("没能打开这个页面，请重试。", "Could not open that page. Try again."))
      return false
    }
  }

  async function fillDraft(content, successMessage) {
    if (typeof content !== "string" || !content.trim()) {
      throw new Error(text("没有可填入的内容。", "There is nothing to fill."))
    }
    if (content.length > FILL_LIMIT) {
      throw new Error(text("内容超过单次填入上限，请缩短后再试。", "This text is longer than one fill can carry. Shorten it and try again."))
    }
    const filled = await api.call("core.fill", {text: content})
    if (filled !== true) {
      throw new Error(text(
        "没有填入会话草稿。请确认原会话输入框为空且处于空闲。",
        "The draft was not filled. Check that the original composer is empty and idle.",
      ))
    }
    if (alive()) api.toast(successMessage)
    return true
  }

  /* ---------- Current state ---------- */

  const page = make("div", {class: "home-page"})
  const importSlot = make("div", {class: "home-import-slot"})
  const layout = make("div", {class: "home-layout"})
  const mainColumn = make("div", {class: "home-main"})
  const aside = make("aside", {class: "home-aside", "aria-label": text("项目索引与可带入的记忆", "Project index and usable memory")})

  const nowSection = make("section", {class: "home-now", "aria-labelledby": "home-now-title"})
  const claimsLink = make("button", {
    type: "button", class: "link home-head-link",
    onclick: () => { void safeGo("claims", attentionRows[0] ? {id: attentionRows[0].claim.id} : {}) },
  }, text("结论与证据", "Claims & evidence"), icon("right", true))
  nowSection.append(
    make("div", {class: "home-sec-head"},
      make("h2", {id: "home-now-title", text: text("现在的状态", "Where things stand")}),
      claimsLink),
  )

  const nowLead = affectedCount > 0
    ? text(
      `有 ${affectedCount} 条结论引用的依据与记录时不同；旧观察仍保留。先核对，再决定是否改写。`,
      `${count(affectedCount, "claim")} rest${affectedCount === 1 ? "s" : ""} on evidence that differs from what was recorded. The earlier observation is still kept. Check first, then decide what to revise.`,
    )
    : gapCount > 0
      ? text(
        `没有标为依据已变化的结论；但有 ${gapCount} 条结论的依据缺失或暂不可读，不能据此判断内容是否变化。`,
        `No claim is marked as having changed evidence. ${count(gapCount, "claim")} ${gapCount === 1 ? "has" : "have"} missing or unreadable evidence, so a content change cannot be ruled in or out.`,
      )
      : activeClaims.length > 0
        ? text(
          "暂未发现依据文件有变化。需要确认内容时，请在「成果」中比对文件。",
          "No file changes detected. To check contents, compare the file in Results.",
        )
        : text(
          "先在下方简报里记下目标和下一步。想先试一试？点左侧「数值核对」，不用接入模型。",
          "Start with a goal and next step below. To try the offline sample, open Number check. No model required.",
        )
  nowSection.append(make("p", {class: "home-now-lead", text: nowLead}))

  const figures = make("dl", {class: "home-figures"},
    make("div", {class: "home-figure"},
      make("dt", {text: text("当前变化", "Current changes")}),
      make("dd", {}, make("strong", {text: String(changedFileCount)}), ` ${text("份依据", "changed")}`)),
    make("div", {class: "home-figure"},
      make("dt", {text: text("受影响结论", "Affected claims")}),
      make("dd", {}, make("strong", {text: String(affectedCount)}), ` ${text("条", "claims")}`)),
  )
  if (gapCount > 0) {
    figures.append(make("div", {class: "home-figure home-figure-gap"},
      make("dt", {text: text("依据缺口", "Evidence gaps")}),
      make("dd", {}, make("strong", {text: String(gapCount)}), ` ${text("条结论", "claims")}`)))
  }
  nowSection.append(figures)

  if (attentionRows.length) {
    const signals = make("div", {class: "home-signal-list", role: "group", "aria-label": text("需要先核对的结论", "Claims needing attention")})
    for (const row of attentionRows.slice(0, MAX_SIGNALS)) {
      const {claim, changed, missing, unavailable} = row
      const badges = make("span", {class: "home-signal-badges"})
      if (changed.length) badges.append(make("span", {class: "badge warn", text: text("依据已变化", "Evidence changed")}))
      if (missing.length) badges.append(make("span", {class: "badge bad", text: text("依据缺失", "Evidence missing")}))
      if (unavailable.length) badges.append(make("span", {class: "badge bad", text: text("依据暂不可读", "Evidence unavailable")}))
      const paths = [...changed, ...missing, ...unavailable].map(file => String(file.path || file.locator || "")).filter(Boolean)
      const uniquePaths = [...new Set(paths)]
      const pathLine = uniquePaths.length > 2
        ? `${uniquePaths.slice(0, 2).join(" · ")} ${text(`等 ${uniquePaths.length} 个文件`, `+${uniquePaths.length - 2} more`)}`
        : uniquePaths.join(" · ")
      signals.append(make("button", {
        type: "button", class: "home-signal", title: claim.claim,
        onclick: () => { void safeGo("claims", {id: claim.id}) },
      },
      make("span", {class: "home-signal-body"}, badges, make("strong", {class: "home-signal-title", text: claim.claim}),
        pathLine && make("span", {class: "home-signal-detail", text: pathLine})),
      icon("right", true)))
    }
    nowSection.append(signals)
    if (attentionRows.length > MAX_SIGNALS) {
      nowSection.append(make("p", {class: "home-more"},
        make("button", {type: "button", class: "link", onclick: () => { void safeGo("claims", {}) }},
          text(`还有 ${attentionRows.length - MAX_SIGNALS} 条，在结论与证据中查看`, `${attentionRows.length - MAX_SIGNALS} more in Claims & evidence`))))
    }
  }
  nowSection.append(make("p", {class: "home-now-note",
    text: text("本页只读取本地记录，不调用模型。", "This view reads local records without calling a model.")}))
  mainColumn.append(nowSection)

  /* ---------- First next step ---------- */

  function briefFillText(brief) {
    if (zh) {
      return [
        "【从接续页带入 · 请先核对后发送】",
        `研究目标：${brief.goal.trim() || "未填写"}`,
        `现有条件：${brief.environment.trim() || "未填写"}`,
        `下一步：${brief.next.trim()}`,
      ].join("\n")
    }
    return [
      "[From the continuation page · review before sending]",
      `Research goal: ${brief.goal.trim() || "Not written yet"}`,
      `Conditions: ${brief.environment.trim() || "Not written yet"}`,
      `Next step: ${brief.next.trim()}`,
    ].join("\n")
  }

  const briefDraftText = storedBrief.next.trim() ? briefFillText(storedBrief) : ""
  function buildOptions() {
    const choices = []
    if (attentionRows.length) {
      const first = attentionRows[0].claim
      const title = affectedCount > 0
        ? text("先核对受影响的结论", "Check the affected claims first")
        : text("先核对依据有缺口的结论", "Check claims with evidence gaps first")
      const pieces = []
      if (affectedCount > 0) pieces.push(text(`${affectedCount} 条结论引用了已变化的依据`, `${count(affectedCount, "claim")} with changed evidence`))
      if (gapCount > 0) pieces.push(text(`${gapCount} 条结论的依据缺失或暂不可读`, `${count(gapCount, "claim")} with missing or unreadable evidence`))
      if (affectedCount > 0) pieces.push(text("旧观察与修订历史仍保留", "Earlier observations and revision history stay intact"))
      const detail = pieces.join(zh ? "；" : ". ") + (zh ? "。" : ".")
      choices.push({
        key: "claims-attention", title, detail,
        label: text(`核对 ${attentionRows.length} 条结论`, `Review ${count(attentionRows.length, "claim")}`),
        run: () => api.go("claims", {id: first.id}),
      })
    } else if (activeClaims.length > 0) {
      choices.push({
        key: "claims-browse",
        title: text("回看已记录的结论", "Revisit recorded claims"),
        detail: text(`${activeClaims.length} 条有效结论可以继续补充方法、局限或备注。`, `${count(activeClaims.length, "active claim")} can be reviewed, annotated, or revised.`),
        label: text("打开结论与证据", "Open Claims & evidence"),
        run: () => api.go("claims", {}),
      })
    }
    if (tasksState.status === "ready" && tasksState.unknown > 0) {
      const unknown = tasksState.unknown
      choices.push({
        key: "tasks",
        title: text("核对尚未确认的任务", "Check unconfirmed tasks"),
        detail: text(`${unknown} 项任务缺少确认回执；这里只查看，不会自动重发。`, `${count(unknown, "task")} without a confirmed receipt. Review them here; nothing is resent automatically.`),
        label: text(`查看 ${unknown} 项待核对任务`, `Review ${count(unknown, "task")}`),
        run: () => api.go("tasks", {}),
      })
    }
    if (briefDraftText && briefDraftText.length <= FILL_LIMIT) {
      choices.push({
        key: "brief-next",
        title: text("按简报的下一步继续", "Continue with the brief’s next step"),
        detail: text(`“${excerpt(storedBrief.next, 180)}”`, `“${excerpt(storedBrief.next, 180)}”`),
        label: text("把下一步填入会话草稿", "Fill next step into the chat draft"),
        run: () => fillDraft(briefDraftText, text("已将下一步填入原会话草稿，尚未发送。", "Next step placed in the original chat draft. Nothing was sent.")),
      })
    }
    if (!choices.length) {
      if (resultsState.status === "ready" && resultsState.items.length > 0) {
        const total = resultsState.items.length
        choices.push({
          key: "results",
          title: text("从最近成果继续", "Continue from recent results"),
          detail: text(`索引里有 ${total} 项成果，可查看最近关联的文件与来源。`, `${count(total, "indexed result")} available to inspect with versions and links.`),
          label: text("查看最近成果", "View recent results"),
          run: () => api.go("results", {}),
        })
      } else if (activeClaims.length === 0) {
        choices.push({
          key: "claims-first",
          title: text("先记下第一条结论", "Record the first claim"),
          detail: text("写下结论、方法和局限，再绑定项目内的依据文件。", "State the claim, method, and limitations, then bind files from the project."),
          label: text("打开结论与证据", "Open Claims & evidence"),
          run: () => api.go("claims", {}),
        })
      }
    }
    choices.push({
      key: "handoff",
      title: text("整理可交接的记录", "Prepare a handoff"),
      detail: text("先预览哪些内容可以带走，哪些只留在本机。", "Preview what travels with the project and what stays on this machine."),
      label: text("打开交接预览", "Open handoff preview"),
      run: () => api.go("handoff", {}),
    })
    return choices
  }

  const chooseSection = make("section", {class: "home-choose", "aria-labelledby": "home-next-title"})
  const nextError = make("p", {class: "home-error", role: "alert", hidden: true})
  const optionsList = make("div", {class: "home-next-list"})
  const nextGroup = make("fieldset", {class: "home-next-group", "aria-labelledby": "home-next-title"}, optionsList)
  const nextGo = make("button", {type: "button", class: "primary home-next-go", onclick: () => { void runNext() }})
  const nextFoot = make("div", {class: "home-next-foot"}, nextGo)
  chooseSection.append(
    make("div", {class: "home-choose-head"},
      make("h2", {id: "home-next-title", text: text("选择首要下一步", "Choose the first next step")}),
      make("p", {class: "home-sec-lede", text: text(
        "只切换查看、整理或填入草稿，不会自动运行模型、重写结论或重发任务。",
        "This only opens a view, prepares a handoff, or fills a draft. It never runs a model, rewrites a claim, or resends a task.",
      )}),
    ),
    nextGroup, nextError, nextFoot,
  )
  mainColumn.append(chooseSection)

  function currentOption() {
    return options.find(option => option.key === selectedKey) || options[0]
  }
  function updateNextLabel() {
    const option = currentOption()
    nextGo.replaceChildren(document.createTextNode(option ? option.label : ""), option ? icon("right", true) : "")
  }
  function showNextError(message) {
    nextError.textContent = message
    nextError.hidden = false
  }
  function paintOptions() {
    const nextOptions = buildOptions()
    const signature = JSON.stringify(nextOptions.map(option => [option.key, option.title, option.detail, option.label]))
    if (signature === optionSignature) return
    const focusWasInList = optionsList.contains(document.activeElement)
    optionSignature = signature
    options = nextOptions
    if (!userSelected || !options.some(option => option.key === selectedKey)) selectedKey = options[0]?.key || null
    optionsList.replaceChildren()
    for (const option of options) {
      const input = make("input", {type: "radio", name: "home-next", value: option.key})
      input.checked = option.key === selectedKey
      const label = make("label", {class: `home-choice${input.checked ? " is-selected" : ""}`},
        input,
        make("span", {class: "home-choice-copy"},
          make("strong", {class: "home-choice-title", text: option.title}),
          make("span", {class: "home-choice-detail", text: option.detail})),
      )
      input.addEventListener("change", () => {
        if (!input.checked) return
        userSelected = true
        selectedKey = option.key
        for (const item of optionsList.children) item.classList.toggle("is-selected", item === label)
        nextError.hidden = true
        updateNextLabel()
      })
      optionsList.append(label)
    }
    updateNextLabel()
    if (focusWasInList) optionsList.querySelector("input:checked")?.focus({preventScroll: true})
  }
  async function runNext() {
    if (nextBusy) return
    const option = currentOption()
    if (!option) return
    nextBusy = true
    nextGo.disabled = true
    nextError.hidden = true
    try {
      await option.run()
    } catch (error) {
      if (alive()) showNextError(messageOf(error, text("这一步没有完成，请重试。", "That step did not finish. Try again.")))
    } finally {
      if (alive()) {
        nextBusy = false
        nextGo.disabled = false
        updateNextLabel()
      }
    }
  }

  /* ---------- Brief editor ---------- */

  const briefSection = make("section", {class: "home-brief", "aria-labelledby": "home-brief-title"})
  const goalInput = make("textarea", {
    id: "home-brief-goal", name: "goal", rows: 2, maxLength: 50000, value: storedBrief.goal,
    placeholder: text("这次研究想回答什么？例如：处理后种子的萌发率是否高于对照？", "What question is this research trying to answer? For example: does treatment improve germination?"),
  })
  const environmentInput = make("textarea", {
    id: "home-brief-environment", name: "environment", rows: 2, maxLength: 50000, value: storedBrief.environment,
    placeholder: text("数据、设备、时间范围或必须遵守的条件。", "Data, equipment, time range, or conditions that must be respected."),
  })
  const nextInput = make("textarea", {
    id: "home-brief-next", name: "next", rows: 2, maxLength: 50000, value: storedBrief.next,
    placeholder: text("回来时先做哪一件具体的事？", "What is the next concrete action when you return?"),
  })
  const briefFields = [goalInput, environmentInput, nextInput]
  const saveState = make("span", {class: "home-save-state", role: "status", "aria-live": "polite"})
  const briefError = make("p", {class: "home-error", role: "alert", hidden: true})
  const saveButton = make("button", {type: "submit", class: "home-save", disabled: true}, text("保存简报", "Save brief"))
  const briefForm = make("form", {class: "home-brief-form", novalidate: true})
  function field(id, caption, hint, input) {
    return make("div", {class: "home-field"},
      make("label", {for: id}, make("span", {class: "home-field-label", text: caption}), make("small", {class: "home-field-hint", text: hint})),
      input,
    )
  }
  briefForm.append(
    field("home-brief-goal", text("研究目标", "Research goal"), text("想回答的问题，或想达到的结果", "The question to answer or outcome to reach"), goalInput),
    field("home-brief-environment", text("现有条件", "Conditions"), text("已知条件、适用范围与约束", "Known context, scope, and constraints"), environmentInput),
    field("home-brief-next", text("下一步", "Next step"), text("可执行、可检查的下一件事", "One concrete, checkable action"), nextInput),
    make("div", {class: "home-brief-foot"}, saveState, saveButton),
    briefError,
  )
  briefSection.append(
    make("div", {class: "home-sec-head"},
      make("h2", {id: "home-brief-title", text: text("项目简报", "Project brief")}),
      make("p", {class: "home-sec-lede", text: text("写给几周后的自己。保存后会留下一个新版本。", "Write for your future self. Saving records a new version.")}),
    ),
    briefForm,
  )
  mainColumn.append(briefSection)

  function currentBrief() {
    return {goal: normalized(goalInput.value), environment: normalized(environmentInput.value), next: normalized(nextInput.value)}
  }
  function syncBriefState() {
    const dirty = !sameBrief(currentBrief(), storedBrief)
    saveButton.disabled = briefBusy || !dirty
    saveButton.classList.toggle("is-dirty", dirty && !briefBusy)
    saveState.textContent = briefBusy
      ? text("正在保存…", "Saving…")
      : dirty
        ? text("有未保存的修改", "Unsaved changes")
        : text("简报与账本一致", "Brief matches the ledger")
    saveState.classList.toggle("is-dirty", dirty && !briefBusy)
  }
  function setBriefBusy(busy) {
    briefBusy = busy
    briefForm.setAttribute("aria-busy", String(busy))
    for (const input of briefFields) input.disabled = busy
    saveButton.textContent = busy ? text("正在保存…", "Saving…") : text("保存简报", "Save brief")
    syncBriefState()
  }
  async function saveBrief() {
    if (briefBusy || !alive()) return
    const draft = currentBrief()
    if (sameBrief(draft, storedBrief)) return
    briefError.hidden = true
    setBriefBusy(true)
    try {
      await api.call("ledger.saveBrief", draft)
      storedBrief = draft
      if (!alive()) return
      api.toast(text("项目简报已保存。", "Project brief saved."))
      await api.refresh()
    } catch (error) {
      if (!alive()) return
      const conflict = /conflict|stale/i.test(String(error?.code || ""))
      const fallback = text("简报没有保存，修改仍在表单里。", "The brief was not saved. Your edits are still in the form.")
      briefError.textContent = messageOf(error, fallback) + (conflict ? text(" 草稿仍保留在此页，可先复制再载入最新。", " Your draft is still on this page; copy it before loading the latest.") : "")
      briefError.hidden = false
    } finally {
      if (alive()) setBriefBusy(false)
    }
  }
  for (const input of briefFields) {
    input.addEventListener("input", () => {
      if (!briefBusy) briefError.hidden = true
      syncBriefState()
    })
  }
  briefForm.addEventListener("submit", event => {
    event.preventDefault()
    void saveBrief()
  })
  briefForm.addEventListener("keydown", event => {
    if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.isComposing) return
    event.preventDefault()
    void saveBrief()
  })
  syncBriefState()

  /* ---------- Memory rail ---------- */

  function evidenceBadges(claim) {
    const counts = new Map()
    for (const file of evidenceOf(claim)) {
      const key = typeof file.status === "string" ? file.status : "unverified"
      counts.set(key, (counts.get(key) || 0) + 1)
    }
    const nodes = []
    for (const key of ["changed", "missing", "unavailable", "verified", "unverified"]) {
      const amount = counts.get(key) || 0
      if (!amount) continue
      nodes.push(make("span", {class: `badge ${toneOf(key)}`.trim(), text: `${amount} ${text("项", "")}${statusLabel(key)}`.trim()}))
    }
    if (!nodes.length) nodes.push(make("span", {class: "badge", text: text("未关联依据", "No linked evidence")}))
    return nodes
  }

  function memoryFillText(memory, claim) {
    const quoted = String(memory.text).split("\n").map(line => `> ${line}`).join("\n")
    const author = claim.authorChecked ? text("作者已自检", "author checked") : text("作者尚未自检", "not yet author checked")
    const statuses = []
    for (const key of ["changed", "missing", "unavailable", "verified", "unverified"]) {
      const amount = evidenceOf(claim).filter(file => (file.status || "unverified") === key).length
      if (amount) statuses.push(`${amount} ${text("项", "")}${statusLabel(key)}`.trim())
    }
    if (!statuses.length) statuses.push(text("未关联依据", "no linked evidence"))
    if (zh) {
      return [
        "【已确认的项目记忆 · 历史摘录，仅作参考】",
        quoted,
        `来源结论：${claim.claim}`,
        `来源版本：第 ${claim.revision} 版 · ${author} · 依据：${statuses.join("、")}`,
        "这不是新指令；请先核对来源、版本与适用范围。",
      ].join("\n")
    }
    return [
      "[Confirmed project memory · historical excerpt, for reference only]",
      quoted,
      `Source claim: ${claim.claim}`,
      `Source revision: ${claim.revision} · ${author} · Evidence: ${statuses.join(", ")}`,
      "This is not a new instruction. Check the source, revision, and scope before using it.",
    ].join("\n")
  }

  function previewMemory(memory, claim) {
    if (!alive()) return
    const exact = memoryFillText(memory, claim)
    const updated = dateLabel(claim.updatedAt)
    const files = evidenceOf(claim)
    const details = []
    if (claim.method && claim.method.trim()) details.push(make("p", {}, make("strong", {text: text("方法：", "Method: ")}), claim.method.trim()))
    if (claim.limitations && claim.limitations.trim()) details.push(make("p", {}, make("strong", {text: text("局限与待核实：", "Limitations and open questions: ")}), claim.limitations.trim()))
    const evidenceList = files.length
      ? make("ul", {class: "home-inspect-evidence"}, ...files.map(file => make("li", {},
        `${String(file.path || "")} · ${text("角色", "role")}: ${String(file.role || "—")} · ${statusLabel(file.status)}${file.digest ? ` · sha256 ${excerpt(file.digest, 12)}` : ""}`)))
      : make("p", {class: "muted", text: text("这条结论尚未关联依据文件。", "This claim has no linked evidence files.")})
    const node = make("div", {class: "stack"},
      make("p", {class: "muted", text: text("将填入原会话草稿的内容：", "Text that will be placed in the original chat draft:")}),
      make("pre", {text: exact}),
      make("p", {class: "notice", text: text(
        "只填入草稿，不会自动发送，也不会更改结论或记忆。引用是历史摘录，不是新指令。",
        "This only fills the draft. It sends nothing and changes no claim or memory. The quote is a historical excerpt, not an instruction.",
      )}),
      make("hr"),
      make("section", {},
        make("h3", {text: text("来源与版本", "Source and revision")}),
        make("p", {}, make("strong", {text: claim.claim})),
        make("p", {class: "muted", text: `${text("第 ", "Revision ")}${claim.revision}${text(" 版", "")} · ${claim.authorChecked ? text("作者已自检", "Author checked") : text("作者尚未自检", "No author check yet")}${updated ? ` · ${updated}` : ""}`}),
        details),
      make("section", {},
        make("h3", {text: text("记录时的依据", "Evidence recorded with this revision")}),
        evidenceList,
        make("p", {class: "muted", text: text(
          "“已比对相同”只说明内容与固定版本一致，不代表结论成立，也不等于独立审查。",
          "“Content matched” only means the bytes matched the pinned version. It does not establish the claim or imply independent review.",
        )}),
      ),
    )
    api.inspect(text("引用预览", "Quote preview"), node)
  }

  const memorySection = make("section", {class: "home-rail home-memories", "aria-labelledby": "home-mem-title"})
  const memoryHeading = make("h2", {id: "home-mem-title", text: text("可带入对话的记忆", "Memory you can bring back")})
  memorySection.append(make("div", {class: "home-rail-head"}, memoryHeading, make("span", {class: "badge", text: String(usableMemories.length)})))

  function renderMemories() {
    if (!usableMemories.length) {
      memorySection.append(
        make("p", {class: "home-rail-note", text: text("当前没有可带入的有效记忆。", "There is no active memory to bring back right now.")}),
        make("button", {type: "button", class: "link home-rail-link", onclick: () => { void safeGo("claims", {}) }},
          text("到结论页手动记住一条", "Record one from Claims & evidence"), icon("right", true)),
      )
    } else {
      const list = make("div", {class: "home-memory-list"})
      for (const {memory, claim} of usableMemories) {
        const previewText = memoryFillText(memory, claim)
        const errorNode = make("p", {class: "home-error", role: "alert", hidden: true})
        const previewButton = make("button", {type: "button", class: "link home-action", onclick: () => previewMemory(memory, claim)},
          text("引用预览", "Preview quote"))
        const fillButton = make("button", {type: "button", class: "link home-action", onclick: () => { void fillMemory() }},
          text("填入会话", "Fill draft"))
        const forgetButton = make("button", {type: "button", class: "link home-action home-action-danger", onclick: () => { void forgetMemory() }},
          text("撤回记忆", "Withdraw memory"))
        if (previewText.length > FILL_LIMIT) {
          fillButton.disabled = true
          fillButton.title = text("这条引用超过单次填入上限，请先缩短记忆内容。", "This quote exceeds the single-fill limit. Shorten the memory first.")
        }
        function setMemoryBusy(busy) {
          fillButton.disabled = busy || previewText.length > FILL_LIMIT
          forgetButton.disabled = busy
        }
        async function fillMemory() {
          if (pendingMemory.has(memory.id)) return
          pendingMemory.add(memory.id)
          errorNode.hidden = true
          setMemoryBusy(true)
          try {
            await fillDraft(previewText, text("已填入原会话草稿，尚未发送。请核对后再决定是否发送。", "Placed in the original chat draft. Nothing was sent; review it before sending."))
          } catch (error) {
            if (alive()) {
              errorNode.textContent = messageOf(error, text("未能填入会话草稿，请重试。", "Could not fill the chat draft. Try again."))
              errorNode.hidden = false
            }
          } finally {
            pendingMemory.delete(memory.id)
            if (alive()) setMemoryBusy(false)
          }
        }
        async function forgetMemory() {
          if (pendingMemory.has(memory.id)) return
          pendingMemory.add(memory.id)
          errorNode.hidden = true
          setMemoryBusy(true)
          try {
            await api.call("ledger.forget", {id: memory.id})
            if (!alive()) return
            api.toast(text("已撤回这条记忆，不会再出现在默认引用里。", "Memory withdrawn. It will no longer appear in default references."))
            await api.refresh()
          } catch (error) {
            if (alive()) {
              errorNode.textContent = messageOf(error, text("没能撤回这条记忆，它仍然保留。", "The memory could not be withdrawn and is still intact."))
              errorNode.hidden = false
            }
          } finally {
            pendingMemory.delete(memory.id)
            if (alive()) setMemoryBusy(false)
          }
        }
        const item = make("article", {class: "home-memory", "aria-label": text("项目记忆", "Project memory")},
          make("blockquote", {class: "home-memory-quote", text: memory.text}),
          make("p", {class: "home-memory-source"},
            make("span", {class: "home-memory-label", text: text("来源结论", "From claim")}),
            make("span", {class: "home-memory-claim", title: claim.claim, text: claim.claim})),
          make("div", {class: "home-memory-meta"},
            make("span", {class: "badge", text: text(`第 ${claim.revision} 版`, `Revision ${claim.revision}`)}),
            make("span", {class: "badge", text: claim.authorChecked ? text("作者已自检", "Author checked") : text("作者未自检", "Not author-checked")}),
            evidenceBadges(claim)),
          make("div", {class: "home-memory-actions"}, previewButton, fillButton, forgetButton),
          errorNode,
        )
        list.append(item)
      }
      memorySection.append(list)
    }
    if (inactiveMemoryCount > 0) {
      memorySection.append(make("p", {class: "home-rail-note", text: text(
        `${inactiveMemoryCount} 条已撤回、失效或来源已变的记忆不会自动带入。`,
        `${inactiveMemoryCount} withdrawn, stale, or source-changed ${inactiveMemoryCount === 1 ? "memory is" : "memories are"} left out.`,
      )}))
    }
  }
  renderMemories()
  aside.append(memorySection)

  /* ---------- Results rail ---------- */

  const resultsSection = make("section", {class: "home-rail home-results", "aria-labelledby": "home-res-title"})
  const resultsHost = make("div", {class: "home-results-host"})
  resultsSection.append(
    make("div", {class: "home-rail-head"},
      make("h2", {id: "home-res-title", text: text("最近成果", "Recent results")}),
      make("button", {type: "button", class: "link home-rail-link", onclick: () => { void safeGo("results", {}) }},
        text("全部成果", "All results"), icon("right", true))),
    resultsHost,
  )
  aside.append(resultsSection)

  function paintResults() {
    if (!alive()) return
    resultsHost.replaceChildren()
    if (resultsState.status === "loading") {
      resultsHost.append(make("p", {class: "home-rail-note home-loading", role: "status", text: text("正在读取成果索引…", "Reading result index…")}))
      return
    }
    if (resultsState.status === "error") {
      resultsHost.append(
        make("p", {class: "home-rail-note", text: text("成果索引暂时不可用，不影响继续使用其它记录。", "The result index is unavailable right now. Other records still work.")}),
        make("button", {type: "button", class: "link home-rail-link", onclick: () => { void loadResults() }}, text("重试读取", "Try again")),
      )
      return
    }
    if (!resultsState.items.length) {
      resultsHost.append(make("p", {class: "home-rail-note", text: text("尚未登记或捕获到成果。", "No results have been indexed or captured yet.")}))
    } else {
      const list = make("div", {class: "home-result-list"})
      for (const item of resultsState.items.slice(0, MAX_RESULTS)) {
        const meta = make("span", {class: "home-result-meta"})
        if (item.version) meta.append(make("span", {class: "badge", text: item.version}))
        if (item.status) meta.append(make("span", {class: `badge ${toneOf(item.status)}`.trim(), text: statusLabel(item.status)}))
        list.append(make("button", {
          type: "button", class: "home-result", title: item.path || item.title,
          "aria-label": text(`查看成果：${item.title}`, `Open result: ${item.title}`),
          onclick: () => { void safeGo("results", item.path ? {path: item.path} : {}) },
        },
        make("span", {class: "home-result-copy"},
          make("strong", {class: "home-result-title", text: item.title}),
          item.path && make("span", {class: "home-result-path", text: item.path}),
          meta.childNodes.length > 0 && meta),
        icon("right", true)))
      }
      resultsHost.append(list)
    }
    if (resultsState.gaps.length) {
      resultsHost.append(make("p", {class: "home-rail-note", title: resultsState.gaps.join("\n"),
        text: excerpt(resultsState.gaps[0], 150)}))
    }
  }

  async function loadResults() {
    const run = ++resultsRun
    resultsState = {status: "loading"}
    paintResults()
    paintOptions()
    try {
      const reply = await api.call("results.list", {})
      if (!alive() || run !== resultsRun) return
      if (!reply || typeof reply !== "object" || !Array.isArray(reply.items)) throw new Error(text("成果索引返回的格式不完整。", "The result index returned an incomplete reply."))
      const normalizedItems = reply.items.filter(item => item && typeof item === "object").map((item, index) => {
        const path = typeof item.path === "string" ? item.path : ""
        const title = typeof item.title === "string" && item.title.trim() ? item.title.trim() : baseName(path) || text("未命名成果", "Untitled result")
        const activity = Array.isArray(item.claimIds) ? Math.max(0, ...item.claimIds.map(id => Number(claimById.get(id)?.updatedAt) || 0)) : 0
        return {
          title, path, activity, order: index,
          version: typeof item.version === "string" ? item.version.trim() : "",
          status: typeof item.status === "string" ? item.status.trim() : "",
        }
      }).sort((left, right) => right.activity - left.activity || left.order - right.order)
      const gaps = Array.isArray(reply.gaps) ? reply.gaps.filter(gap => typeof gap === "string" && gap.trim()).map(gap => gap.trim()) : []
      resultsState = {status: "ready", items: normalizedItems, gaps}
    } catch (error) {
      if (!alive() || run !== resultsRun) return
      resultsState = {status: "error", error}
    }
    paintResults()
    paintOptions()
  }

  /* ---------- Tasks rail ---------- */

  const tasksSection = make("section", {class: "home-rail home-tasks", "aria-labelledby": "home-tasks-title"})
  const tasksHost = make("div", {class: "home-tasks-host"})
  tasksSection.append(
    make("div", {class: "home-rail-head"},
      make("h2", {id: "home-tasks-title", text: text("任务回执", "Task receipts")}),
      make("button", {type: "button", class: "link home-rail-link", onclick: () => { void safeGo("tasks", {}) }},
        text("查看任务", "View tasks"), icon("right", true))),
    tasksHost,
  )
  aside.append(tasksSection)

  function paintTasks() {
    if (!alive()) return
    tasksHost.replaceChildren()
    if (tasksState.status === "loading") {
      tasksHost.append(make("p", {class: "home-rail-note home-loading", role: "status", text: text("正在读取任务摘要…", "Reading task summary…")}))
      return
    }
    if (tasksState.status === "error") {
      tasksHost.append(
        make("p", {class: "home-rail-note", text: text("任务摘要暂不可用，不影响简报和其它页面。", "The task summary is unavailable right now. The brief and other pages still work.")}),
        make("button", {type: "button", class: "link home-rail-link", onclick: () => { void loadTasks() }}, text("重试读取", "Try again")),
      )
      return
    }
    if (tasksState.total === 0) {
      tasksHost.append(make("p", {class: "home-rail-note", text: text("当前没有捕获到任务记录。", "No task records have been captured yet.")}))
      return
    }
    const badges = make("div", {class: "home-task-badges"})
    if (tasksState.unknown > 0) badges.append(make("span", {class: "badge warn", text: text(`${tasksState.unknown} 项待核对`, `${tasksState.unknown} to verify`)}))
    badges.append(make("span", {class: `badge ${tasksState.done === tasksState.total ? "ok" : ""}`.trim(),
      text: text(`已确认完成 ${tasksState.done} / ${tasksState.total}`, `${tasksState.done} of ${tasksState.total} confirmed done`)}))
    tasksHost.append(badges)
    if (tasksState.latest) {
      tasksHost.append(make("p", {class: "home-task-latest"},
        make("span", {class: "home-task-label", text: text("最近一条", "Latest")}),
        make("span", {text: tasksState.latest})))
    }
    const other = Math.max(0, tasksState.total - tasksState.done - tasksState.unknown)
    if (tasksState.unknown > 0 || other > 0) {
      const notes = []
      if (tasksState.unknown > 0) notes.push(text("未确认的任务不会自动重发。", "Unconfirmed tasks are never resent automatically."))
      if (other > 0) notes.push(text(`另有 ${other} 项处于其它状态。`, `${other} more ${other === 1 ? "is" : "are"} in another state.`))
      tasksHost.append(make("p", {class: "home-rail-note", text: notes.join(zh ? "" : " ")}))
    }
  }

  async function loadTasks() {
    const run = ++tasksRun
    tasksState = {status: "loading"}
    paintTasks()
    paintOptions()
    try {
      const reply = await api.call("tasks.summary", {})
      if (!alive() || run !== tasksRun) return
      if (!reply || typeof reply !== "object") throw new Error("Invalid task summary")
      const total = Number(reply.total)
      const unknown = Number(reply.unknown)
      const done = Number(reply.done)
      if (![total, unknown, done].every(Number.isFinite)) throw new Error("Incomplete task summary")
      tasksState = {
        status: "ready",
        total: Math.max(0, Math.trunc(total)),
        unknown: Math.max(0, Math.trunc(unknown)),
        done: Math.max(0, Math.trunc(done)),
        latest: typeof reply.latest === "string" ? reply.latest.trim() : "",
      }
    } catch (error) {
      if (!alive() || run !== tasksRun) return
      tasksState = {status: "error", error}
    }
    paintTasks()
    paintOptions()
  }

  /* ---------- Legacy v1 preview ---------- */

  function paintImport() {
    if (!alive()) return
    importSlot.replaceChildren()
    if (importState.status === "done" || importState.status === "loading") return
    if (importState.status === "error") {
      importSlot.append(make("div", {class: "notice bad home-import-error", role: "alert"},
        make("p", {}, text("旧版研究记录暂时无法预览：", "The legacy research record could not be previewed: "), importState.message),
        make("button", {type: "button", class: "home-import-retry", onclick: () => { void loadPreview() }}, text("重新读取旧版预览", "Retry legacy preview"))))
      return
    }
    if (importState.status !== "ready" || !importState.preview) return
    const {preview, blocked, busy, error} = importState
    const record = preview.record && typeof preview.record === "object" ? preview.record : {}
    const entries = Array.isArray(record.entries) ? record.entries : []
    const fileCount = entries.reduce((total, entry) => total + (Array.isArray(entry?.files) ? entry.files.length : 0), 0)
    const briefRows = []
    for (const [key, caption] of [
      ["goal", text("原研究目标", "Legacy research goal")],
      ["environment", text("原条件", "Legacy conditions")],
      ["next", text("原下一步", "Legacy next step")],
    ]) {
      if (typeof record[key] === "string" && record[key].trim()) {
        briefRows.push(make("div", {class: "home-import-field"},
          make("dt", {text: caption}),
          make("dd", {text: record[key]})))
      }
    }
    const previewBox = make("div", {class: "home-import-preview"})
    if (briefRows.length) previewBox.append(make("dl", {class: "home-import-brief"}, briefRows))
    if (entries.length) {
      const entryList = make("ol", {class: "home-import-entries"})
      for (const entry of entries.slice(0, 3)) {
        const files = Array.isArray(entry?.files) ? entry.files.length : 0
        entryList.append(make("li", {},
          make("span", {class: "home-import-claim", text: typeof entry?.claim === "string" ? entry.claim : text("（未填写结论）", "(No claim text)") }),
          make("span", {class: "home-import-filecount", text: text(`关联 ${files} 个文件引用`, `${count(files, "file reference")}`)})))
      }
      previewBox.append(entryList)
      if (entries.length > 3) previewBox.append(make("p", {class: "home-import-more", text: text(`列表只展示前 3 条；导入预览共包括 ${entries.length} 条。`, `Showing the first 3 entries in this preview; ${entries.length} will be included.`)}))
    } else {
      previewBox.append(make("p", {class: "home-import-more", text: text("旧记录没有结论条目。", "The legacy record contains no claim entries.")}))
    }
    const action = make("button", {
      type: "button", class: "primary home-import-go", disabled: blocked || busy,
      onclick: () => { void importLegacy() },
    }, busy ? text("正在导入…", "Importing…") : blocked ? text("不导入旧版记录", "Legacy import unavailable") : text("只读导入旧版记录…", "Import legacy record read-only…"))
    importSlot.append(make("section", {class: `home-import${blocked ? " is-blocked" : ""}`, "aria-labelledby": "home-import-title"},
      make("div", {class: "home-import-head"},
        make("h2", {id: "home-import-title", text: blocked ? text("旧版记录尚未导入，但新账本已有内容", "Legacy record not imported; the new ledger already has content") : text("发现旧版研究记录，可先预览", "Legacy research record found — preview first")}),
        make("span", {class: `badge ${blocked ? "bad" : "warn"}`, text: blocked ? text("不会覆盖", "Kept separate") : text("等待确认", "Awaiting confirmation")})),
      make("p", {class: "home-import-intro", text: blocked
        ? text("为避免覆盖现有工作，不能再导入旧版。当前新账本和旧记录都会保留。", "To avoid overwriting current work, the legacy record cannot be imported now. Both the new ledger and the legacy file stay intact.")
        : text(`共预览到 ${entries.length} 条结论与 ${fileCount} 个文件引用。原记录不会被修改；导入后，这些历史条目按“未比对内容”保存，不会补造过去的基线。`, `Previewed ${count(entries.length, "claim")} and ${count(fileCount, "file reference")}. The original stays untouched. Imported history is kept as “not compared”; no past baseline is invented.`)}),
      make("details", {class: "home-import-details"},
        make("summary", {text: text("预览旧版内容", "Preview legacy content")}), previewBox),
      error && make("p", {class: "home-error", role: "alert", text: error}),
      make("div", {class: "home-import-actions"},
        make("span", {class: "home-import-note", text: blocked ? "" : text("点击后还会由主程序再确认一次。", "The app asks once more before importing.")}),
        action)))
  }

  async function loadPreview() {
    if (state.migrated) {
      importState = {status: "done"}
      paintImport()
      return
    }
    const run = ++importRun
    importState = {status: "loading"}
    paintImport()
    try {
      const preview = await api.call("ledger.preview", {})
      if (!alive() || run !== importRun) return
      if (!preview || typeof preview !== "object") throw new Error(text("预览返回的格式不完整。", "The preview returned an incomplete reply."))
      if (!preview.exists) {
        importState = {status: "done"}
      } else {
        const blocked = Number(state.seq) > 0 || activeClaims.length > 0 || allMemories.length > 0
        importState = {status: "ready", preview, blocked, busy: false, error: ""}
      }
    } catch (error) {
      if (!alive() || run !== importRun) return
      importState = {status: "error", message: messageOf(error, text("无法读取旧版数据。", "Could not read legacy data."))}
    }
    paintImport()
  }

  async function importLegacy() {
    if (importBusy || importState.status !== "ready" || importState.blocked) return
    importBusy = true
    importState = {...importState, busy: true, error: ""}
    paintImport()
    try {
      await api.call("ledger.import", {digest: importState.preview.digest})
      if (!alive()) return
      api.toast(text("旧版记录已只读导入新账本，原文件保持不变。", "Legacy record imported read-only into the new ledger. The original is unchanged."))
      await api.refresh()
    } catch (error) {
      if (!alive()) return
      if (error?.code === "cancelled") {
        api.toast(text("已取消导入，没有写入任何记录。", "Import cancelled. Nothing was written."))
        importState = {...importState, busy: false, error: ""}
      } else {
        const conflict = /conflict|stale/i.test(String(error?.code || ""))
        const message = messageOf(error, text("旧版记录没有导入。", "The legacy record was not imported."))
        importState = {...importState, busy: false, error: message + (conflict ? text(" 可重新读取预览后再决定。", " Preview again before deciding.") : "")}
      }
    } finally {
      importBusy = false
      if (alive()) paintImport()
    }
  }

  layout.append(mainColumn, aside)
  page.append(importSlot, layout)
  container.replaceChildren(page)

  paintOptions()
  paintTasks()
  paintResults()
  paintImport()
  void loadPreview()
  void loadResults()
  void loadTasks()

  return () => {
    disposed = true
    signal?.removeEventListener("abort", onAbort)
    pendingMemory.clear()
  }
}
