import {selectedContext} from "./selection.js"

const $ = id => document.getElementById(id)
const root = document.documentElement
const shell = $("shell")
const view = $("view")
const inspectorBody = $("inspector-body")
const wide = matchMedia("(min-width: 1120px)")
const roomy = matchMedia("(min-width: 820px)")

const ROUTES = {
  home: {zh: ["继续研究", "上次停在哪里，接下来做什么"], en: ["Continue", "Where you stopped and what comes next"]},
  claims: {zh: ["结论与证据", "每条结论靠什么成立"], en: ["Claims and evidence", "What each claim rests on"]},
  results: {zh: ["成果", "按任务找图、表和报告"], en: ["Results", "Figures, tables and reports by task"]},
  tasks: {zh: ["任务", "哪些已交付，哪些还没确认"], en: ["Tasks", "What was delivered and what is unconfirmed"]},
  numbers: {zh: ["数值核对", "把原文说法和重算结果放在一起"], en: ["Number check", "Stated values beside recalculated ones"]},
  review: {zh: ["独立审查", "只在你确认后运行一次"], en: ["Independent review", "Runs once, only after you confirm"]},
  flows: {zh: ["工作流", "保存做成的步骤，换输入再用"], en: ["Workflows", "Keep steps that worked and reuse them"]},
  handoff: {zh: ["交接", "选好要带走的内容"], en: ["Handoff", "Choose what goes with the project"]},
  schedule: {zh: ["追踪与提醒", "只按你设定的时间提醒"], en: ["Tracking and reminders", "Reminders only at the times you set"]},
  library: {zh: ["文献", "题录、附件和全文分开看"], en: ["Library", "Records, attachments and full text"]},
  reports: {zh: ["科研表达", "周报和幻灯片引用同一版依据"], en: ["Reports", "One set of evidence for every output"]},
  relay: {zh: ["AI 协作", "你提需求，它能做什么由你定"], en: ["Work with AI", "You ask, and you decide what it may do"]},
  journal: {zh: ["工作回执", "什么时候，谁做了什么"], en: ["Work log", "Who did what, and when"]},
  versions: {zh: ["版本与回滚", "改过的文件可以退回去"], en: ["Versions", "Go back to an earlier copy of a file"]},
}
const GROUPS = [
  [null, ["home", "relay"]],
  [["研究", "Research"], ["claims", "library", "results", "reports"]],
  [["核对", "Check"], ["numbers", "review"]],
  [["推进", "Run"], ["tasks", "flows", "schedule"]],
  [["留档", "Keep"], ["journal", "versions", "handoff"]],
]
const SWITCHING = new Set(["core.current", "core.choose", "core.relocate", "core.detach"])
const SELECTION_LIMIT = 1200
const SIZES = {nav: 236, inspector: 340, dock: 280}

let data = {zh: true, mode: "", state: null}
let current = null
let trail = []
let wanted = null
let inflight = 0
const layout = {...SIZES, open: true, ...remembered()}
const detail = {title: "", node: null, open: false, stale: false, opener: null}
let drawerNav = false

const t = (zh, en) => data.zh ? zh : en
const nameOf = page => ROUTES[page][data.zh ? "zh" : "en"][0]

function remembered() {
  try {
    return JSON.parse(localStorage.getItem("scinexus-lab-layout")) || {}
  } catch {
    return {}
  }
}
function rememberLayout() {
  try {
    localStorage.setItem("scinexus-lab-layout", JSON.stringify(layout))
  } catch {}
}

function make(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value)
    else if (value !== undefined && value !== null && value !== false) node.setAttribute(key, value === true ? "" : value)
  }
  node.append(...children.filter(child => child !== null && child !== undefined && child !== false))
  return node
}
function icon(name, extra = "") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.setAttribute("class", "icon " + extra)
  svg.setAttribute("aria-hidden", "true")
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use")
  use.setAttribute("href", "#i-" + name)
  svg.append(use)
  return svg
}
function label(id, text, keys = "") {
  $(id).setAttribute("aria-label", text)
  $(id).title = keys ? text + " (" + keys + ")" : text
}

/* Main process */
class LabError extends Error {
  constructor(message, code) {
    super(message || t("操作没有完成，请重试。", "That did not finish. Try again."))
    this.name = "LabError"
    this.code = code
  }
}
const unanswered = new Map()

async function send(action, payload = {}, state = null) {
  const body = {...payload, projectId: state?.id, expectedSeq: state?.seq}
  // A ledger change whose reply was lost keeps its command ID, so a retry cannot apply twice.
  const key = action.startsWith("ledger.") ? JSON.stringify([action, body]) : ""
  if (key && !body.commandId) {
    if (!unanswered.has(key)) unanswered.set(key, crypto.randomUUID())
    body.commandId = unanswered.get(key)
  }
  inflight++
  try {
    let reply
    try {
      reply = await window.lab.invoke(action, body)
    } catch (error) {
      throw new LabError(String(error?.message || "").replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, ""), "transport")
    }
    unanswered.delete(key)
    if (!reply?.ok) throw new LabError(reply?.error, reply?.code)
    return reply.data
  } finally {
    inflight--
  }
}

async function call(page, action, payload) {
  if (SWITCHING.has(action)) return switchProject(action)
  const {state} = page
  try {
    const result = await send(action, payload, state)
    if (action.startsWith("ledger.") && Number.isInteger(result?.seq)) state.seq = result.seq
    if (action === "relay.decide" && payload.accept && result === true) {
      const next = await send("boot").catch(() => null)
      if (next?.state?.id === state.id && data.state === state) {
        data.state = next.state
        paintRoutes()
      }
    }
    if (!action.startsWith("core.")) drafts.sent(payload)
    if (["relay.control", "relay.decide"].includes(action)) void readRelay()
    return result
  } catch (error) {
    if (error.code === "conflict" && current?.visit === page.visit) {
      bar(error.message + (drafts.any() ? t(" 你写的内容还在这里，可以先复制再载入。", " Your text is still here. Copy it before loading the latest.") : ""),
        t("载入最新", "Load latest"), reload)
    }
    throw error
  } finally {
    setTimeout(drafts.show)
  }
}

/* Drafts: a text field counts once it differs from what it held before editing. */
const drafts = {
  base: new WeakMap(),
  edited: new Set(),
  forced: false,
  field: node => node instanceof HTMLTextAreaElement ||
    (node instanceof HTMLInputElement && ["text", "url", "email", "tel", "number", "date", "datetime-local", "time", "month", "week"].includes(node.type) && node.getAttribute("role") !== "searchbox"),
  open: node => node.isConnected && node.value !== drafts.base.get(node),
  inside: area => [...drafts.edited].some(node => area.contains(node) && drafts.open(node)),
  any: () => drafts.forced || [...drafts.edited].some(drafts.open),
  clear() {
    drafts.edited.clear()
    drafts.base = new WeakMap()
    drafts.forced = false
    drafts.show()
  },
  sent(payload) {
    const values = new Set()
    const walk = value => value && typeof value === "object" ? Object.values(value).forEach(walk) : values.add(String(value).trim())
    walk(payload)
    for (const node of drafts.edited) if (values.has(node.value.trim())) drafts.base.set(node, node.value)
    drafts.show()
  },
  show() {
    $("draft").hidden = !drafts.any()
  },
}
for (const area of [view, inspectorBody]) {
  area.addEventListener("focusin", event => {
    if (drafts.field(event.target) && !drafts.base.has(event.target)) drafts.base.set(event.target, event.target.value)
  })
  area.addEventListener("input", event => {
    const node = event.target
    if (!drafts.field(node) || node.readOnly) return
    if (!drafts.base.has(node)) drafts.base.set(node, node.defaultValue)
    drafts.edited.add(node)
    drafts.show()
  })
  area.addEventListener("click", () => setTimeout(drafts.show))
}

/* Dialogs and messages */
let asking = false
function ask(title, text, yes, no) {
  if (asking) return Promise.resolve(false)
  asking = true
  const dialog = $("ask")
  const opener = document.activeElement
  $("ask-title").textContent = title
  $("ask-detail").textContent = text
  $("ask-yes").textContent = yes
  $("ask-no").textContent = no
  dialog.returnValue = ""
  dialog.showModal()
  $("ask-no").focus()
  return new Promise(resolve => dialog.addEventListener("close", () => {
    asking = false
    if (opener?.isConnected) opener.focus({preventScroll: true})
    resolve(dialog.returnValue === "yes")
  }, {once: true}))
}
$("ask-yes").addEventListener("click", () => $("ask").close("yes"))
$("ask-no").addEventListener("click", () => $("ask").close(""))
const leaveDraft = where => ask(
  t("这里有没保存的内容", "You have unsaved text"),
  t(`离开后，「${where}」里还没保存的内容会丢失。`, `Leaving discards the unsaved text in ${where}.`),
  t("放弃并离开", "Discard and leave"), t("留在这里", "Stay here"))
const mayLeave = async () => !drafts.any() || leaveDraft(nameOf(current.page))

let toastTimer
function toast(text) {
  $("toast").textContent = String(text ?? "")
  $("toast").dataset.on = ""
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => delete $("toast").dataset.on, 5000)
}
function bar(text, actionName, action) {
  const close = make("button", {type: "button", class: "icon-button", "aria-label": t("关闭提示", "Dismiss"), onclick: hideBar}, icon("close"))
  $("bar").replaceChildren(make("p", {}, text), actionName && make("button", {type: "button", onclick: () => { hideBar(); action() }}, actionName) || "", close)
  $("bar").hidden = false
}
function hideBar() {
  $("bar").hidden = true
  $("bar").replaceChildren()
}
const complain = error => toast(error.message)

const menu = $("menu")
let menuAnchor
function openMenu(anchor, items) {
  menuAnchor = anchor
  menu.replaceChildren(...items.map(item => item === "-" ? make("hr", {role: "separator"}) : typeof item === "string" ? make("p", {}, item) :
    make("button", {type: "button", role: "menuitem", class: item.danger && "danger", onclick() {
      menu.hidePopover()
      item.run()
    }}, icon(item.icon), item.text)))
  menu.showPopover()
  const box = anchor.getBoundingClientRect()
  const below = box.bottom + 6 + menu.offsetHeight < innerHeight
  menu.style.left = Math.max(8, Math.min(box.left, innerWidth - menu.offsetWidth - 8)) + "px"
  menu.style.top = Math.max(8, below ? box.bottom + 6 : box.top - menu.offsetHeight - 6) + "px"
  menu.querySelector("button")?.focus()
}
menu.addEventListener("toggle", event => {
  const open = event.newState === "open"
  menuAnchor?.setAttribute("aria-expanded", String(open))
  if (!open && (menu.contains(document.activeElement) || document.activeElement === document.body)) menuAnchor?.focus()
})
menu.addEventListener("keydown", event => {
  const items = [...menu.querySelectorAll("button")]
  const index = items.indexOf(document.activeElement)
  const next = {ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: -1}[event.key]
  if (event.key === "Tab") menu.hidePopover()
  if (next === undefined) return
  event.preventDefault()
  items.at(next % items.length)?.focus()
})

/* Frame */
function arrange() {
  const inspecting = detail.open && Boolean(detail.node)
  const nav = roomy.matches ? layout.open : drawerNav
  const drawer = roomy.matches ? !wide.matches && inspecting && "inspector" : inspecting ? "inspector" : drawerNav && "nav"
  shell.dataset.nav = nav ? "open" : "closed"
  shell.dataset.inspector = inspecting ? "open" : "closed"
  if (drawer) shell.dataset.drawer = drawer
  else delete shell.dataset.drawer
  $("nav").inert = !nav || drawer === "inspector"
  $("main").inert = Boolean(drawer)
  $("inspector").inert = !inspecting
  $("nav-show").hidden = nav
  $("inspector-show").hidden = !detail.node || inspecting
  root.style.setProperty("--nav-w", layout.nav + "px")
  root.style.setProperty("--inspector-w", layout.inspector + "px")
  root.style.setProperty("--dock-h", layout.dock + "px")
  $("nav-size").setAttribute("aria-valuenow", layout.nav)
  $("inspector-size").setAttribute("aria-valuenow", layout.inspector)
  $("dock-size").setAttribute("aria-valuenow", layout.dock)
}
function toggleNav(open) {
  if (roomy.matches) {
    layout.open = open
    rememberLayout()
  } else drawerNav = open
  arrange()
  $(open ? "nav-hide" : "nav-show").focus({preventScroll: true})
}
function resizable(handle, key, min, max, side, upright = false) {
  handle.setAttribute("aria-valuemin", min)
  handle.setAttribute("aria-valuemax", max)
  const set = size => {
    layout[key] = Math.round(Math.min(max, Math.max(min, size)))
    arrange()
  }
  handle.addEventListener("pointerdown", event => {
    if (event.button) return
    const at = pointer => upright ? pointer.clientY : pointer.clientX
    const from = at(event)
    const size = upright ? handle.parentElement.offsetHeight : handle.parentElement.offsetWidth
    const move = moved => set(size + (at(moved) - from) * side)
    handle.setPointerCapture(event.pointerId)
    handle.dataset.dragging = ""
    handle.addEventListener("pointermove", move)
    handle.addEventListener("lostpointercapture", () => {
      handle.removeEventListener("pointermove", move)
      delete handle.dataset.dragging
      rememberLayout()
    }, {once: true})
  })
  handle.addEventListener("dblclick", () => {
    set(SIZES[key])
    rememberLayout()
  })
  handle.addEventListener("keydown", event => {
    const step = (upright ? {ArrowUp: -24, ArrowDown: 24} : {ArrowLeft: -12, ArrowRight: 12})[event.key]
    if (!step) return
    event.preventDefault()
    set(layout[key] + step * side)
    rememberLayout()
  })
}
resizable($("nav-size"), "nav", 236, 300, 1)
resizable($("inspector-size"), "inspector", 340, 440, -1)
resizable($("dock-size"), "dock", 170, 640, -1, true)

function paintFrame() {
  const {state} = data
  root.lang = data.zh ? "zh-CN" : "en"
  if (data.mode) root.dataset.colorScheme = data.mode
  $("skip").textContent = t("跳到主要内容", "Skip to content")
  $("project-name").textContent = state?.name || ""
  $("project").title = state?.root || ""
  $("project").setAttribute("aria-label", t("当前项目：", "Current project: ") + (state?.name || ""))
  $("find-label").textContent = t("搜索", "Search")
  $("more-label").textContent = t("教程与设置", "Help and settings")
  $("return-label").textContent = t("回到对话", "Back to chat")
  $("inspector-label").textContent = t("详情", "Details")
  $("inspector-back-label").textContent = t("返回", "Back")
  $("draft").textContent = t("有未保存的内容", "Unsaved text")
  label("nav-hide", t("收起导航", "Hide navigation"), "Ctrl+B")
  label("nav-show", t("展开导航", "Show navigation"), "Ctrl+B")
  label("back", t("返回上一页", "Go back"), "Alt+←")
  label("reload", t("重新读取项目", "Reload project"), "F5")
  label("inspector-close", t("收起详情", "Hide details"), "Ctrl+J")
  label("nav-size", t("调整导航宽度", "Resize navigation"))
  label("inspector-size", t("调整详情宽度", "Resize details"))
  $("assist-label").textContent = $("assist-title").textContent = t("让 AI 帮我", "Ask AI to help")
  label("assist-show", t("让 AI 帮我", "Ask AI to help"), "Ctrl+I")
  $("assist-go").textContent = t("去写需求", "Write the request")
  $("dock").setAttribute("aria-label", t("AI 操作", "AI activity"))
  label("dock-size", t("调整高度", "Resize"))
  $("dock-scope").textContent = t("暂停、接管和停止只拦住工作台接下来的操作。已经发出的请求仍可能计费，你自己开的终端不受影响。",
    "Pause, take over and stop only block what the workbench does next. A request already sent may still be billed, and your own terminals are not affected.")
  $("dock-journal").textContent = t("全部回执", "Full log")
  $("dock-relay").textContent = t("它能做什么", "What it may do")
  $("hand-label").textContent = t("给 AI 的说明（可选，500 字以内）", "Note for the AI (optional, up to 500 characters)")
  $("hand-yes").textContent = t("交还给 AI", "Hand back to AI")
  $("hand-no").textContent = t("取消", "Cancel")
  label("palette-input", t("搜索页面、结论和项目记忆", "Search pages, claims and project memory"))
  $("palette-input").placeholder = $("palette-input").title
  $("routes").setAttribute("aria-label", t("工作台页面", "Workbench pages"))
  paintRoutes()
  paintDock()
}
function paintRoutes() {
  const {state} = data
  const moved = (state?.claims || []).filter(claim => !claim.withdrawn && claim.files?.some(file => ["changed", "missing"].includes(file.status))).length
  const alerts = {
    claims: [moved, t(`${moved} 条结论的依据有变化或缺失`, `Evidence changed or missing for ${moved} claims`)],
    relay: [relay.drafts, t(`${relay.drafts} 份 AI 草稿等你决定`, `${relay.drafts} AI drafts wait for your decision`)],
  }
  const focused = $("routes").contains(document.activeElement) && document.activeElement.dataset.route
  $("routes").replaceChildren(...GROUPS.flatMap(([heading, pages]) => [
    heading && make("h2", {}, t(...heading)),
    ...pages.map(page => {
      const [count, meaning] = alerts[page] || []
      return make("button", {type: "button", class: "route", "data-route": page, "aria-current": current?.page === page && "page", onclick: () => go(page)},
        icon(page), make("span", {}, nameOf(page)),
        count > 0 && make("span", {class: "count", title: meaning, "aria-label": meaning}, String(count)))
    }),
  ]).filter(Boolean))
  if (focused) $("routes").querySelector(`[data-route="${focused}"]`)?.focus({preventScroll: true})
}
function paintHeading() {
  const [title, about] = ROUTES[current.page][data.zh ? "zh" : "en"]
  $("title").textContent = title
  $("about").textContent = about
  $("back").hidden = !trail.length
  $("assist-show").hidden = current.page === "relay"
  document.title = [title, data.state?.name, "SciNexus"].filter(Boolean).join(" · ")
  for (const button of $("routes").querySelectorAll("[data-route]")) {
    if (button.dataset.route === current.page) button.setAttribute("aria-current", "page")
    else button.removeAttribute("aria-current")
  }
}

/* Details pane */
async function inspect(page, title, node) {
  if (current?.visit !== page.visit) return
  const content = node instanceof Node ? node : document.createTextNode(String(node ?? ""))
  if (detail.node && detail.node !== content && !detail.stale && drafts.inside(inspectorBody) && !await leaveDraft(detail.title)) return
  if (current?.visit !== page.visit) return
  const active = document.activeElement
  if (!inspectorBody.contains(active) && active !== document.body) detail.opener = active
  if (detail.node !== content || !inspectorBody.hasChildNodes()) {
    inspectorBody.dataset.page = page.page
    inspectorBody.replaceChildren(content)
    if (!detail.stale) inspectorBody.scrollTop = 0
  }
  Object.assign(detail, {title: String(title ?? ""), node: content, open: true, stale: false})
  $("inspector-title").textContent = detail.title
  $("inspector-title").title = detail.title
  drawerNav = false
  arrange()
  if (shell.dataset.drawer) $("inspector-title").focus({preventScroll: true})
}
function foldDetail(open = false) {
  if (!detail.node) return
  detail.open = open
  arrange()
  if (open) $("inspector-title").focus({preventScroll: true})
  else (detail.opener?.isConnected && !detail.opener.closest("[inert]") ? detail.opener : $("inspector-show")).focus({preventScroll: true})
}
function dropDetail() {
  const focused = inspectorBody.contains(document.activeElement)
  Object.assign(detail, {title: "", node: null, open: false, stale: false, opener: null})
  inspectorBody.replaceChildren()
  arrange()
  drafts.show()
  if (focused) $("title").focus({preventScroll: true})
}

/* Pages */
const modules = new Map()
let attempt = 0
const moduleName = page => page === "review" ? "review-panel" : page
function loadModule(page) {
  if (!modules.has(page)) {
    const loading = import(`./${moduleName(page)}.js${attempt ? "?retry=" + attempt : ""}`)
    loading.catch(() => modules.delete(page))
    modules.set(page, loading)
  }
  return modules.get(page)
}
const styles = new Map()
function loadStyle(page) {
  if (data.styles && !data.styles.includes(moduleName(page))) return Promise.resolve()
  if (!styles.has(page)) {
    styles.set(page, new Promise(resolve => {
      const link = make("link", {rel: "stylesheet", href: `./${moduleName(page)}.css`, onload: resolve, onerror() {
        link.remove()
        resolve()
      }})
      document.head.append(link)
    }))
  }
  return styles.get(page)
}

function apiFor(page) {
  const here = () => current?.visit === page.visit
  return {
    zh: data.zh,
    state: page.state,
    params: page.params,
    signal: page.controller.signal,
    call: (action, payload = {}) => call(page, action, payload),
    go: (target, params) => here() ? go(target, params) : Promise.resolve(false),
    refresh: () => here() ? refresh() : Promise.resolve(),
    toast,
    inspect: (title, node) => { void inspect(page, title, node) },
    closeInspector: () => { if (here()) dropDetail() },
    dirty(value = true) {
      if (!here()) return
      if (value) drafts.forced = true
      else drafts.clear()
      drafts.show()
    },
  }
}
function retire(page) {
  if (!page) return
  try {
    page.cleanup?.()
  } catch (error) {
    console.error(error)
  }
  page.controller.abort()
}

const signature = node => [node.tagName, node.id, node.getAttribute("name"), node.getAttribute("aria-label"),
  node.matches("input,textarea,select") ? "" : node.textContent].join("\u0001")
const controls = area => [...area.querySelectorAll("button,input,textarea,select,summary,a[href],[tabindex]")]
function focusMark() {
  const node = document.activeElement
  const area = [view, inspectorBody, $("runs")].find(item => item !== node && item.contains(node))
  if (!area) return null
  const key = signature(node)
  return {area, key, index: controls(area).filter(item => signature(item) === key).indexOf(node)}
}
function refocus({area, key, index}, fallback = $("title")) {
  if (document.activeElement && document.activeElement !== document.body) return
  const matches = controls(area).filter(item => signature(item) === key)
  ;(matches[index] || matches[0] || fallback).focus({preventScroll: true})
}

function failure(error) {
  return make("div", {class: "empty", role: "alert"},
    make("h2", {}, t("这一页没能打开", "This page did not open")),
    make("p", {}, error.message || String(error)),
    make("button", {type: "button", onclick() {
      attempt++
      void refresh()
    }}, t("重试", "Try again")))
}

async function show(name, params = {}, {again = false, scroll = 0} = {}) {
  const previous = current
  const container = make("div", {class: "page", "data-page": name})
  const page = {page: name, params, container, state: data.state, visit: again && previous ? previous.visit : Symbol(name), controller: new AbortController(), cleanup: null}
  const mark = again ? focusMark() : null
  const top = again ? view.scrollTop : scroll
  current = page
  shell.dataset.view = "page"
  drafts.clear()
  hideBar()
  if (again) {
    detail.stale = Boolean(detail.node)
    for (const old of view.children) old.classList.add("outgoing")
    container.classList.add("incoming")
    view.prepend(container)
  }
  retire(previous)
  if (!again) {
    if ($("assist").matches(":popover-open")) $("assist").hidePopover()
    dropDetail()
    drawerNav = false
    arrange()
    view.replaceChildren(container)
    view.scrollTop = 0
    if (previous) $("title").focus({preventScroll: true})
  }
  paintHeading()
  const reveal = () => {
    if (!container.classList.contains("incoming")) return
    for (const old of [...view.children]) if (old !== container) old.remove()
    container.classList.remove("incoming")
    view.scrollTop = top
  }
  const slow = setTimeout(() => {
    if (current !== page) return
    reveal()
    $("progress").hidden = false
    view.setAttribute("aria-busy", "true")
  }, 300)
  try {
    const [module] = await Promise.all([loadModule(name), loadStyle(name)])
    if (current !== page) return
    if (typeof module.render !== "function") throw new Error(t("页面文件不完整。", "The page file is incomplete."))
    const cleanup = await module.render(container, apiFor(page))
    if (typeof cleanup === "function") {
      if (current === page) page.cleanup = cleanup
      else cleanup()
    }
  } catch (error) {
    if (current !== page) return
    console.error(error)
    container.replaceChildren(failure(error))
  } finally {
    clearTimeout(slow)
    if (current === page) {
      container.dataset.ready = "true"
      $("progress").hidden = true
      view.removeAttribute("aria-busy")
      reveal()
      if (detail.stale) dropDetail()
      if (top) view.scrollTop = top
      if (mark) refocus(mark)
    }
  }
}

async function go(name, params = {}) {
  if (!Object.hasOwn(ROUTES, name)) return false
  if (!data.state) {
    wanted = {page: name, params}
    return false
  }
  if (!await mayLeave()) return false
  if (current) trail = [...trail, {name: current.page, params: current.params, scroll: view.scrollTop}].slice(-30)
  await show(name, params ?? {})
  return true
}
async function back() {
  if (!trail.length || !await mayLeave()) return
  const last = trail.pop()
  await show(last.name, last.params, {scroll: last.scroll})
}
async function reload() {
  if (current && await mayLeave()) await refresh()
}

/* Project state */
async function refresh() {
  const page = current
  drafts.clear()
  let next
  try {
    next = await send("boot")
  } catch (error) {
    bar(t("没能重新读取项目：", "Could not reload the project: ") + error.message, t("重试", "Try again"), refresh)
    return
  }
  if (current?.visit !== page?.visit) return
  await adopt(next)
}
async function adopt(next) {
  const same = Boolean(next.state) && next.state.id === data.state?.id
  data = next
  if (!same) forgetRelay()
  paintFrame()
  if (!data.state) return showStart()
  void readRelay()
  if (same && current) return show(current.page, current.params, {again: true})
  trail = []
  const target = wanted && Object.hasOwn(ROUTES, wanted.page) ? wanted : Object.hasOwn(ROUTES, next.page) ? next : {page: "home"}
  wanted = null
  return show(target.page, target.params)
}
async function switchProject(action) {
  if (current && !await mayLeave()) return false
  const result = await send(action, {}, data.state)
  if (result === false) return false
  await start()
  return result
}

let changeTimer
function projectChanged() {
  clearTimeout(changeTimer)
  changeTimer = setTimeout(async () => {
    if (inflight) return projectChanged()
    const next = await send("boot").catch(() => null)
    if (!next || JSON.stringify(next.state) === JSON.stringify(data.state)) return
    if (!current || !drafts.any()) return adopt(next)
    // The open page keeps its own project and revision, so a late save is refused instead of landing elsewhere.
    const same = next.state?.id === data.state?.id
    bar(same ? t("项目有更新。你写的内容还没保存，先没有刷新。", "The project has updates. Your unsaved text is kept, so nothing was reloaded.") :
      t("主窗口已换到别的项目。你写的内容还留在这里。", "The main window moved to another project. Your text is still here."),
    t("载入最新", "Load latest"), reload)
  }, 200)
}

/* Without a project */
function showStart(problem = "") {
  retire(current)
  current = null
  trail = []
  drafts.clear()
  dropDetail()
  view.replaceChildren()
  shell.dataset.view = "start"
  document.title = "SciNexus"
  const run = async action => {
    for (const button of $("start").querySelectorAll("button")) button.disabled = true
    try {
      if (await action() !== false) return
    } catch (error) {
      return showStart(error.message)
    } finally {
      for (const button of $("start").querySelectorAll("button")) button.disabled = false
    }
  }
  const choice = (glyph, title, note, action) => make("button", {type: "button", class: "choice", onclick: () => run(action)},
    icon(glyph), make("span", {}, make("strong", {}, title), make("small", {}, note)), icon("right"))
  $("start").replaceChildren(make("div", {class: "welcome"},
    make("img", {src: "../splash/brand.svg", alt: "", width: 52, height: 52}),
    make("h1", {}, t("打开一个项目，接着上次做", "Open a project and pick up where you left off")),
    make("p", {}, t("工作台读取你选的文件夹并建立索引，不移动原文件，也不会自己调用模型。", "The workbench indexes the folder you choose. It does not move your files or call a model on its own.")),
    problem && make("p", {class: "notice bad", role: "alert"}, problem),
    make("div", {class: "choices"},
      choice("chat", t("使用当前对话的项目", "Use the project from the current chat"),
        data.name ? t(`现在打开的是「${data.name}」`, `Now open: ${data.name}`) : t("和主窗口里的对话是同一个文件夹", "The same folder as the chat in the main window"),
        () => switchProject("core.current")),
      choice("folder", t("选择本地文件夹", "Choose a local folder"), t("打开另一个研究项目", "Open a different research project"), () => switchProject("core.choose")),
      choice("flask", t("先看看示例", "Look at the example first"), t("虚构数据，不用接入模型", "Fictional data, no model needed"), () => settings("examples"))),
    make("div", {class: "welcome-foot"},
      make("button", {type: "button", class: "link", onclick: () => run(() => switchProject("core.relocate"))}, t("项目文件夹移动过", "The project folder has moved")),
      make("button", {type: "button", class: "link", onclick: () => run(leave)}, t("回到对话", "Back to chat")))))
  $("start").querySelector("button")?.focus({preventScroll: true})
}
function showBroken(message) {
  shell.dataset.view = "start"
  $("start").replaceChildren(make("div", {class: "welcome", role: "alert"},
    make("h1", {}, t("工作台没能打开", "The workbench did not open")),
    make("p", {}, message),
    make("div", {class: "row"},
      window.lab && make("button", {type: "button", class: "primary", onclick: start}, t("重试", "Try again")),
      window.lab && make("button", {type: "button", onclick: () => leave().catch(complain)}, t("回到对话", "Back to chat")))))
}
const leave = async () => {
  if (await send("core.return", {}, data.state) === false) toast(t("主窗口已经关闭。", "The main window is closed."))
  return false
}
const settings = async page => { await send("core.settings", {page}, data.state) }

/* AI activity: shows what the workbench did for the AI and stops it. It never grants anything. */
// The fourth value marks work that may still go on, so the user can take it over or stop it.
const RUN = {
  running: ["进行中", "Running", "accent", true],
  idle: ["等下一步", "Between steps", "", true],
  pending: ["等待中", "Waiting", "", true],
  waiting: ["等你确认", "Needs you", "warn", true],
  paused: ["已暂停", "Paused", "warn", true],
  takeover: ["你已接管", "You took over", "warn"],
  done: ["已完成", "Done", "ok"],
  completed: ["已完成", "Done", "ok"],
  failed: ["没有完成", "Failed", "bad", true],
  stopped: ["已停止", "Stopped", ""],
  cancelled: ["已停止", "Stopped", ""],
  expired: ["已过期", "Expired", "warn"],
  skipped: ["已跳过", "Skipped", ""],
  unknown: ["结果未确认", "Unconfirmed", "warn"],
}
const relay = {paused: false, runs: [], drafts: 0, lost: false, open: false, hand: null, busy: new Set(), folds: new Map(), turn: 0, said: "", painted: ""}
let relayTimer
let relayWait
const hintedDrafts = new Set()
const isRunning = item => item.status === "running"
// A status this window does not know can still be held, so the controls cannot vanish by accident.
const canHold = run => Object.hasOwn(RUN, run.status) ? RUN[run.status][3] === true : true
const statusName = status => (RUN[status] || RUN.running)[data.zh ? 0 : 1]
const runName = status => status === "failed" ? t("有步骤没完成", "Step not finished") : statusName(status)
const statusTone = status => (RUN[status] || RUN.running)[2]
const clock = value => Number.isFinite(value) && value > 0 ? new Intl.DateTimeFormat(data.zh ? "zh-CN" : "en-US", {month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit"}).format(value) : ""

function forgetRelay() {
  clearTimeout(relayTimer)
  relay.turn++
  Object.assign(relay, {paused: false, runs: [], drafts: 0, lost: false, said: "", painted: ""})
  relay.folds.clear()
  closeHand()
  toggleDock(false)
}
function relaySoon() {
  relayWait ??= setTimeout(() => {
    relayWait = undefined
    void readRelay()
  }, 150)
}
async function readRelay() {
  clearTimeout(relayTimer)
  const {state} = data
  const turn = ++relay.turn
  if (!state) return
  const [status, waiting] = await Promise.allSettled([send("relay.status", {}, state), send("relay.drafts", {}, state)])
  if (turn !== relay.turn) return
  relay.lost = status.status === "rejected"
  if (!relay.lost) {
    relay.paused = status.value?.paused === true
    relay.runs = (Array.isArray(status.value?.runs) ? status.value.runs : []).filter(run => run?.id)
      .sort((left, right) => isRunning(right) - isRunning(left) || (right.startedAt || 0) - (left.startedAt || 0))
  }
  const undecided = Array.isArray(waiting.value) ? waiting.value.filter(item => item.status === "pending").length : relay.drafts
  if (undecided !== relay.drafts) {
    const latest = waiting.value.find(item => item.status === "pending")
    if (undecided > relay.drafts && latest && !hintedDrafts.has(latest.id)) {
      hintedDrafts.add(latest.id)
      void send("authority.get", {}, state).then(policy => {
        if (!policy.hints || data.state !== state || !relay.drafts || !$("bar").hidden) return
        bar(t("有新的 AI 草稿。采纳前，项目记录不会改变。", "New AI draft. Project records stay unchanged until you accept it."),
          t("查看草稿", "Review drafts"), async () => {
            if (state !== data.state || (current?.page !== "relay" && !await go("relay"))) return
            if (current?.page === "relay") current.container.querySelector(".relay-drafts .relay-refresh")?.click()
            current?.container.querySelector(".relay-drafts")?.scrollIntoView({block:"start"})
          })
      }).catch(() => {})
    }
    relay.drafts = undecided
    paintRoutes()
  }
  paintDock()
  // Change events drive this. The slow poll only covers a missed one while something is running.
  if (relay.runs.some(isRunning)) relayTimer = setTimeout(readRelay, 5000)
}
async function control(id, command, instruction = "") {
  const key = command + id
  if (relay.busy.has(key)) return false
  relay.busy.add(key)
  paintDock()
  try {
    if (await send("relay.control", {id, command, ...(instruction && {instruction})}, data.state) === false) {
      throw new LabError(t("没有生效，请看最新状态。", "That had no effect. Check the current status."))
    }
    return true
  } catch (error) {
    complain(error)
    return false
  } finally {
    relay.busy.delete(key)
    paintDock()
    void readRelay()
  }
}

function toggleDock(open) {
  const inside = $("dock-body").contains(document.activeElement)
  relay.open = open
  $("dock").dataset.open = String(open)
  $("dock-body").hidden = !open
  $("dock-toggle").setAttribute("aria-expanded", String(open))
  paintDock()
  if (!open && inside) $("dock-toggle").focus({preventScroll: true})
}
function openHand(run) {
  relay.hand = run.id
  $("hand-title").textContent = t(`交还「${run.title}」`, `Hand back “${run.title}”`)
  $("hand").hidden = false
  toggleDock(true)
  $("hand").scrollIntoView({block: "nearest"})
  $("hand-text").focus()
}
function closeHand() {
  const inside = $("hand").contains(document.activeElement)
  relay.hand = null
  $("hand").hidden = true
  $("hand-text").value = ""
  paintDock()
  if (inside) $("dock-toggle").focus({preventScroll: true})
}

function paintDock() {
  const {runs, paused, busy} = relay
  const running = runs.filter(isRunning).length
  const run = runs[0]
  $("dock").hidden = !run && !paused
  if ($("dock").hidden) return
  const status = paused ? "paused" : run.status
  const steps = run?.steps || []
  const step = steps.find(isRunning)
  $("dock-status").textContent = runName(status)
  $("dock-status").className = "badge " + statusTone(status)
  $("dock-text").textContent = [
    !paused ? run.title : running ? t("已开始的这一步可能还会做完，之后不再执行 AI 的操作", "The step under way may still finish. No AI actions run after it")
      : t("工作台不再执行 AI 的操作", "The workbench is not carrying out AI actions"),
    !paused && step && t(`第 ${steps.indexOf(step) + 1} 步，${step.title}`, `Step ${steps.indexOf(step) + 1}, ${step.title}`),
    status === "takeover" && t("这一轮不会再开始下一步", "No further steps start in this turn"),
    !paused && running > 1 && t(`共 ${running} 项在进行`, `${running} running`),
    relay.lost && t("暂时读不到最新状态", "Latest status unavailable"),
  ].filter(Boolean).join(" · ")
  $("dock-toggle").title = $("dock-text").textContent
  $("dock-pause").textContent = paused ? t("继续", "Resume") : t("暂停", "Pause")
  $("dock-pause").disabled = busy.has(paused ? "resume*" : "pause*")
  const mine = run?.status === "takeover"
  $("dock-take").hidden = relay.open || !run || !mine && !canHold(run)
  $("dock-take").textContent = mine ? t("交还给 AI…", "Hand back to AI…") : t("接管", "Take over")

  // The note belongs to one turn of the chat. A new message starts another run that never sees it.
  const over = Boolean(relay.hand) && runs.find(item => item.id === relay.hand)?.status !== "takeover"
  $("hand-note").textContent = over ? t("这项工作现在不在你手里，不用交还。", "This work is no longer in your hands, so there is nothing to hand back.")
    : t("修改说明只交给同一对话。若 AI 已停下，请在原对话发送「按更新后的要求继续」，不会自动重发或计费。",
      "Instructions stay with this conversation. If the AI has stopped, ask it to continue in that chat. No automatic resend.")
  $("hand-yes").disabled = over || busy.has("resume" + relay.hand)

  const said = `${status}|${run?.id}`
  if (relay.said && relay.said !== said) $("dock-live").textContent = [run?.title, runName(status)].filter(Boolean).join(t("，", ", "))
  relay.said = said

  const painted = JSON.stringify([runs, paused, [...busy], data.zh])
  if (painted === relay.painted) return
  relay.painted = painted
  const mark = $("runs").contains(document.activeElement) ? focusMark() : null
  $("runs").replaceChildren(...runs.slice(0, 20).map(paintRun))
  if (mark) refocus(mark, $("dock-toggle"))
}
function paintRun(run, index) {
  const act = (text, command) => make("button", {type: "button", disabled: relay.busy.has(command + run.id), onclick: () => control(run.id, command)}, text)
  const status = relay.paused && canHold(run) && !isRunning(run) ? "paused" : run.status
  const steps = run.steps || []
  return make("section", {class: "run"},
    make("div", {class: "run-head"},
      make("span", {class: "badge " + statusTone(status)}, runName(status)),
      make("strong", {}, run.title || t("未命名的操作", "Untitled activity")),
      make("span", {class: "muted"}, clock(run.startedAt)),
      make("div", {class: "run-actions"},
        run.status === "paused" && !relay.paused && act(t("继续", "Resume"), "resume"),
        run.status === "takeover" && make("button", {type: "button", onclick: () => openHand(run)}, t("交还给 AI…", "Hand back to AI…")),
        canHold(run) && act(t("接管", "Take over"), "takeover"),
        canHold(run) && act(t("停止", "Stop"), "stop"),
        make("button", {type: "button", class: "quiet", onclick: () => go("journal", {runId: run.id})}, t("看回执", "Open log")))),
    run.plan?.length > 0 && make("details", {},
      make("summary", {}, t("查看计划（不是完成回执）", "Plan, not a completion receipt")),
      make("ol", {class:"steps"}, ...run.plan.map(title => make("li", {}, title)))),
    steps.length > 0 && make("details", {open: relay.folds.get(run.id) ?? index === 0, ontoggle: event => relay.folds.set(run.id, event.currentTarget.open)},
      make("summary", {}, t(`${steps.length} 步`, steps.length === 1 ? "1 step" : `${steps.length} steps`)),
      make("ol", {class: "steps"}, ...steps.map(step => make("li", {},
        make("div", {}, step.title || t("未命名的步骤", "Untitled step"), make("span", {class: statusTone(step.status) || "muted"}, statusName(step.status))),
        step.detail && make("small", {}, step.detail))))))
}
$("dock-toggle").addEventListener("click", () => toggleDock(!relay.open))
$("dock-pause").addEventListener("click", () => control("*", relay.paused ? "resume" : "pause"))
$("dock-take").addEventListener("click", () => {
  const run = relay.runs[0]
  if (run.status === "takeover") openHand(run)
  else void control(run.id, "takeover")
})
$("dock-journal").addEventListener("click", () => go("journal"))
$("dock-relay").addEventListener("click", () => go("relay"))
$("hand-no").addEventListener("click", closeHand)
$("hand-yes").addEventListener("click", async () => {
  if (!await control(relay.hand, "resume", $("hand-text").value.trim())) return
  closeHand()
  toast(t("已交还。它如果已经停下，请在对话里发新消息。", "Handed back. If it has already stopped, send it a new message in the chat."))
})

/* Ask AI: the user sees exactly what goes along. Writing and sending happen later, by hand. */
let request = null
const clip = (text, limit) => text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, "")
function pickedText({page, container, state}) {
  const panes = [container, inspectorBody]
  const range = getSelection().rangeCount ? getSelection().getRangeAt(0) : null
  const area = range && !range.collapsed && panes.find(pane => range.intersectsNode(pane))
  const field = document.activeElement
  const typed = panes.some(pane => pane.contains(field)) && field.selectionStart !== field.selectionEnd
  const text = area ? selectedContext(area, {page, state}).selection : ""
  return {text, refused: !text && Boolean(area || typed)}
}
function fillAssist() {
  const page = current
  // A detached copy holds no text selection, so this always yields the item the page has open.
  const item = selectedContext(page.container.cloneNode(true), page)
  const {text, refused} = pickedText(page)
  const extra = text === item.selection ? "" : text
  const about = clip(item.selection, extra ? 400 : SELECTION_LIMIT)
  const passage = clip(extra, SELECTION_LIMIT - (about ? about.length + 2 : 0))
  // selection.js already cuts at the limit and trims the end, so a text this long was cut.
  const cut = passage.length < extra.length || extra.length > SELECTION_LIMIT - 4
  const attach = (name, text) => {
    const box = make("input", {type: "checkbox", checked: true})
    return {box, row: make("div", {}, make("label", {}, box, name), make("blockquote", {tabindex: "0", "aria-label": name}, text))}
  }
  const quote = passage ? attach(cut ? t(`选中的文字，只带前 ${passage.length} 字`, `Selected text, first ${passage.length} characters only`)
    : t(`选中的文字，${passage.length} 字`, `Selected text, ${passage.length} characters`), passage) : null
  const object = about ? attach(item.objectId ? t("这条结论", "This claim") : t("页面里选中的条目", "Item selected on this page"), about) : null
  const kept = t("表格和输入框里的文字，以及含密钥或本机路径的文字，不会带上。", "Text in tables and input boxes, and text with secrets or local paths, is never included.")
  $("assist-body").replaceChildren(...[
    make("p", {class: "muted"}, t(`从「${nameOf(page.page)}」带上这些内容。下一步写需求，现在不会发送。`, `Bring this along from ${nameOf(page.page)}. You write the request next. Nothing is sent now.`)),
    object?.row,
    quote?.row,
    refused ? make("p", {class: "notice"}, t("刚才选中的文字没有带上。", "The text you selected was left out. ") + kept)
      : !text && make("p", {class: "muted"}, t("想让它看某段文字，先在页面里选中，再点这里。", "To include a passage, select it on the page first, then open this. ") + kept),
    page.page === "review" && make("p", {class: "notice"}, t("AI 不能发起或批准独立审查，只能帮你准备材料或解释意见。", "AI cannot start or approve an independent review. It can only help you prepare material or explain an opinion.")),
  ].filter(Boolean))
  request = () => {
    const selection = [object?.box.checked && about, quote?.box.checked && passage].filter(Boolean).join("\n\n")
    return {page: page.page, ...(selection && {selection}), ...(object?.box.checked && item.objectId && {objectId: item.objectId})}
  }
}
// Keep the selection and the caret where they are when the button is clicked.
$("assist-show").addEventListener("mousedown", event => event.preventDefault())
$("assist").addEventListener("beforetoggle", event => {
  if (event.newState === "open") fillAssist()
})
$("assist").addEventListener("toggle", event => {
  if (event.newState === "open") $("assist-go").focus({preventScroll: true})
})
$("assist-go").addEventListener("click", () => {
  $("assist").hidePopover()
  void go("relay", request())
})

/* Search */
let options = []
let chosen = 0
function openPalette() {
  if (!data.state || document.querySelector("dialog[open]")) return
  $("palette-input").value = ""
  search()
  $("palette").showModal()
  $("palette-input").focus()
}
function search() {
  const query = $("palette-input").value.trim().toLowerCase()
  const hit = text => String(text || "").toLowerCase().includes(query)
  options = Object.keys(ROUTES).filter(page => hit(ROUTES[page].zh.join(" ") + " " + ROUTES[page].en.join(" ")))
    .map(page => ({icon: page, text: nameOf(page), kind: t("页面", "Page"), page}))
  if (query) {
    options.push(...(data.state.claims || []).filter(claim => !claim.withdrawn && hit(claim.claim)).slice(0, 20)
      .map(claim => ({icon: "claims", text: claim.claim, kind: t("结论", "Claim"), page: "claims", params: {id: claim.id}})))
    options.push(...(data.state.memories || []).filter(memory => memory.active && hit(memory.text)).slice(0, 10)
      .map(memory => ({icon: "note", text: memory.text, kind: t("项目记忆", "Memory"), page: "claims", params: {id: memory.claimId}})))
  }
  chosen = 0
  $("palette-list").replaceChildren(...options.map((option, index) => make("div", {
    id: "option-" + index, class: "option", role: "option", title: option.text,
    onclick: () => choose(index), onpointermove: () => mark(index),
  }, icon(option.icon), make("span", {}, option.text), make("small", {}, option.kind))))
  if (!options.length) $("palette-list").append(make("p", {role: "status"}, t("没有找到。换个词试试。", "Nothing found. Try another word.")))
  mark(0)
}
function mark(index) {
  chosen = index
  for (const [position, node] of [...$("palette-list").querySelectorAll(".option")].entries()) node.setAttribute("aria-selected", String(position === index))
  if (options.length) $("palette-input").setAttribute("aria-activedescendant", "option-" + index)
  else $("palette-input").removeAttribute("aria-activedescendant")
}
function choose(index) {
  const option = options[index]
  if (!option) return
  $("palette").close()
  void go(option.page, option.params)
}
$("palette-input").addEventListener("input", search)
$("palette-input").addEventListener("keydown", event => {
  if (event.isComposing) return
  const step = {ArrowDown: 1, ArrowUp: -1}[event.key]
  if (step && options.length) {
    event.preventDefault()
    mark((chosen + step + options.length) % options.length)
    $("option-" + chosen).scrollIntoView({block: "nearest"})
  }
  if (event.key === "Enter") {
    event.preventDefault()
    choose(chosen)
  }
})
$("palette").addEventListener("click", event => {
  if (event.target === $("palette")) $("palette").close()
})

/* Commands */
const projectAction = action => () => switchProject(action).catch(complain)
const openSettings = page => settings(page).catch(complain)
$("project").addEventListener("click", event => openMenu(event.currentTarget, [
  data.state.root,
  {icon: "chat", text: t("使用当前对话的项目", "Use the project from the current chat"), run: projectAction("core.current")},
  {icon: "folder", text: t("选择本地文件夹…", "Choose a local folder…"), run: projectAction("core.choose")},
  {icon: "move", text: t("重新关联移动过的项目…", "Reconnect a moved project…"), run: projectAction("core.relocate")},
  "-",
  {icon: "remove", text: t("从工作台移除…", "Remove from workbench…"), run: projectAction("core.detach"), danger: true},
]))
$("more").addEventListener("click", event => openMenu(event.currentTarget, [
  {icon: "flask", text: t("示例与教程", "Examples and lessons"), run: () => openSettings("examples")},
  {icon: "model", text: t("模型与连接", "Models and connections"), run: () => openSettings("models")},
  {icon: "people", text: t("模型协作", "Model collaboration"), run: () => openSettings("coop")},
  {icon: "note", text: t("原研究记录页", "Original research records"), run: () => openSettings("research")},
]))
$("find").addEventListener("click", openPalette)
$("nav-hide").addEventListener("click", () => toggleNav(false))
$("nav-show").addEventListener("click", () => toggleNav(true))
$("back").addEventListener("click", back)
$("reload").addEventListener("click", reload)
$("return").addEventListener("click", () => leave().catch(complain))
$("inspector-show").addEventListener("click", () => foldDetail(true))
$("inspector-close").addEventListener("click", () => foldDetail())
$("inspector-back").addEventListener("click", () => foldDetail())
$("scrim").addEventListener("click", () => shell.dataset.drawer === "nav" ? toggleNav(false) : foldDetail())
$("skip").addEventListener("click", event => {
  event.preventDefault()
  ;(current ? view : $("start").querySelector("button"))?.focus()
})

document.addEventListener("keydown", event => {
  if (event.isComposing || event.defaultPrevented || !current || document.querySelector("dialog[open], :popover-open")) return
  const key = event.key.toLowerCase()
  const command = event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey ? {
    k: openPalette,
    b: () => toggleNav(shell.dataset.nav !== "open"),
    j: () => foldDetail(!detail.open),
    i: () => { if (current.page !== "relay" && !$("main").inert) $("assist").showPopover() },
    r: reload,
    ",": () => openSettings("models"),
  }[key] : event.altKey && !event.ctrlKey && key === "arrowleft" ? back : {
    f5: reload,
    f6: () => {
      const panes = [$("nav"), $("main"), $("inspector"), $("dock")].filter(pane => !pane.inert && pane.offsetWidth)
      const at = panes.findIndex(pane => pane.contains(document.activeElement))
      const pane = panes[(at + (event.shiftKey ? panes.length - 1 : 1)) % panes.length]
      ;({nav: $("routes").querySelector("[aria-current]"), main: $("title"), inspector: $("inspector-title"), dock: $("dock-toggle")})[pane.id]?.focus()
    },
    escape: relay.open && $("dock").contains(document.activeElement) ? () => relay.hand ? closeHand() : toggleDock(false) :
      shell.dataset.drawer === "nav" ? () => toggleNav(false) :
      detail.open && (shell.dataset.drawer || $("inspector").contains(document.activeElement)) ? () => foldDetail() : undefined,
  }[key]
  if (!command) return
  event.preventDefault()
  void command()
})
addEventListener("mouseup", event => {
  if (event.button === 3 && current && !document.querySelector("dialog[open]")) void back()
})
addEventListener("unhandledrejection", event => {
  if (event.reason instanceof LabError) complain(event.reason)
})
wide.addEventListener("change", arrange)
roomy.addEventListener("change", () => {
  drawerNav = false
  arrange()
})

async function start() {
  let next
  try {
    next = await send("boot")
  } catch (error) {
    return showBroken(error.message)
  }
  data = {...data, state: null}
  current?.controller.abort()
  drafts.clear()
  await adopt(next)
}

data.zh = !/^en/i.test(navigator.language)
arrange()
addEventListener("beforeunload", event => {
  if (!drafts.any()) return
  event.preventDefault()
  event.returnValue = false
})
if (window.lab) {
  window.lab.onChange?.(change => {
    if (change?.type === "appearance" && ["light", "dark"].includes(change.mode)) data.mode = root.dataset.colorScheme = change.mode
    if (change?.type === "project") projectChanged()
    if (change?.type === "relay") relaySoon()
    if (change?.type === "workspace") {
      bar(t("当前对话属于另一个项目。已保留此页和草稿。", "Your conversation belongs to another project. This page and draft are kept."),
        t("切换到对话项目", "Switch to chat project"), projectAction("core.current"))
    }
    if (change?.type === "reminder") toast(t("追踪与提醒有新消息。", "New items in tracking and reminders."))
    if (change?.type === "navigate") void go(change.page, change.params)
  })
  await start()
} else showBroken(t("没有连上主程序。请关闭这个窗口后重新打开。", "The main app is not connected. Close this window and open it again."))
