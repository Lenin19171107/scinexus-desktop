/* Independent review. Opening this page only reads local settings and past records.
   Text leaves the device after the user picks everything here and confirms the native dialog. */

const MAX_FILES = 12
const MAX_FILE_BYTES = 128 * 1024
const MAX_TOTAL_BYTES = 256 * 1024
const HISTORY_PAGE = 12
const LIMITS = {
  ttlMs: [300000, 900000, 1800000, 3600000],
  timeoutMs: [60000, 120000, 300000],
  maxOutputTokens: [512, 1024, 2048, 4096],
  maxOutputChars: [5000, 20000, 50000, 200000],
}
const DEFAULTS = {ttlMs: 900000, timeoutMs: 120000, maxOutputTokens: 2048, maxOutputChars: 20000}
const BINARY = /\.(?:png|jpe?g|gif|webp|bmp|tiff?|ico|heic|pdf|docx?|xlsx?|xlsm|pptx?|odt|ods|odp|zip|gz|bz2|xz|7z|rar|tar|parquet|feather|arrow|h5|hdf5|npy|npz|pkl|pickle|rds|rdata|mat|sav|dta|sqlite|db|mp[34]|m4a|wav|flac|mov|avi|mkv|exe|dll|so|bin|pt|pth|onnx|safetensors|czi|nd2|lif|dcm|nii|bam|bcf)$/i
const ACTIVE = ["granted", "running"]

/* Kept while the window is open, so leaving the page loses neither choices nor a request in flight. */
const sessions = new Map()
function sessionOf(project) {
  if (!sessions.has(project)) {
    sessions.set(project, {
      form: {claimId: "", revision: null, materials: new Set(), modelId: "", effort: "", ack: false, ...DEFAULTS},
      application: null, pending: "", runs: new Map(), commands: new Map(), withdrawn: new Set(), visible: false,
    })
  }
  return sessions.get(project)
}

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value)
    else if (key === "value" || key === "checked") node[key] = value
    else node.setAttribute(key, value === true ? "" : value)
  }
  node.append(...children.flat().filter(child => child !== null && child !== undefined && child !== false && child !== ""))
  return node
}

const isLoopback = host => host === "localhost" || host === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(host)
function hostOf(url) {
  try {
    return new URL(url).hostname
  } catch {
    return ""
  }
}
function relativePath(value) {
  const path = typeof value === "string" ? value.trim().replaceAll("\\", "/") : ""
  return !path || path.length > 512 || /^[A-Za-z]:|^\//.test(path) || path.split("/").some(part => !part || part === "." || part === "..") ? "" : path
}
const byteLength = text => new TextEncoder().encode(text || "").length
const bytes = count => count < 1024 ? `${count} B` : `${(count / 1024).toFixed(1)} KB`

export async function render(container, api) {
  const {signal, params, state} = api
  const t = (zh, en) => api.zh ? zh : en
  const alive = () => !signal.aborted
  const session = sessionOf(state.id)
  const {form} = session
  const claims = state.claims.filter(claim => !claim.withdrawn && claim.claim.trim())
  const claimOf = id => state.claims.find(claim => claim.id === id)
  const number = new Intl.NumberFormat(api.zh ? "zh-CN" : "en-US")
  const clock = value => value ? new Intl.DateTimeFormat(api.zh ? "zh-CN" : "en-US", {dateStyle: "medium", timeStyle: "short"}).format(value) : ""
  const minutes = ms => t(`${ms / 60000} 分钟`, ms === 60000 ? "1 minute" : `${ms / 60000} minutes`)

  let model = null
  let formKey = ""
  let refs = null
  let showAll = false
  let loads = 0
  let timer
  let ticker

  const message = h("div", {class: "rv-message", role: "status", tabindex: "-1"})
  const gate = h("section", {class: "rv-gate panel"})
  const active = h("div", {class: "rv-active-list"})
  const apply = h("div")
  const history = h("section", {class: "rv-history"})
  const root = h("div", {class: "rv"}, h("p", {class: "muted"}, t("正在读取审查设置…", "Reading review settings…")))
  container.append(root)

  /* Wording */
  const STATUS = {
    granted: [t("已授权，还没发出", "Authorized, not sent"), "accent"],
    running: [t("等待回应", "Waiting for a reply"), "accent"],
    completed: [t("意见已返回", "Opinion returned"), ""],
    exhausted: [t("到达上限", "Limit reached"), "warn"],
    failed: [t("没有得到意见", "No opinion"), "bad"],
    interrupted: [t("已中断", "Interrupted"), "warn"],
    revoked: [t("已撤回", "Withdrawn"), ""],
    expired: [t("已过期", "Expired"), ""],
    invalidated: [t("授权已作废", "Authorization void"), "warn"],
  }
  const REASONS = {
    "authentication-rejected": t("服务拒绝了密钥。检查模型设置后再重新发起。", "The service rejected the key. Check the model settings, then start again."),
    "quota-or-rate-limit": t("服务提示额度不足或请求太频繁。", "The service reported a quota or rate limit."),
    "provider-http-error": t("服务返回了错误。", "The service returned an error."),
    "invalid-response": t("服务返回的内容无法识别。", "The service returned something unreadable."),
    "empty-response": t("服务没有给出意见。", "The service returned no opinion."),
    "empty-report": t("服务没有给出可以显示的意见。", "The service returned no text to display."),
    "content-filter": t("服务因内容过滤提前结束，意见可能不完整。", "The service stopped early for content filtering, so the opinion may be incomplete."),
    "response-limit": t("回应超过本机允许的大小，没有保留内容。", "The reply exceeded the size allowed on this device, so nothing was kept."),
    "response-character-limit": t("意见超过本机保留的字数，后面的部分没有保存。", "The opinion was longer than the amount kept here. The rest was not saved."),
    "output-token-limit": t("输出到达上限就停了，意见可能不完整。", "Output stopped at the limit, so the opinion may be incomplete."),
    "tool-request-denied": t("审查者想调用工具。这里不提供工具，所以停在这一步。", "The reviewer asked for a tool. None are offered here, so it stopped."),
    network: t("连接中断，没有收到回应。", "The connection dropped and no reply arrived."),
    timeout: t("超过最长等待时间，没有收到回应。", "No reply arrived within the longest wait."),
    expired: t("等待时授权到期，已经停止。", "The authorization expired while waiting, so it stopped."),
    "expired-before-send": t("发出前就过了有效期。", "It expired before anything was sent."),
    "service-stopped": t("工作台关闭或切换了项目，请求被中止。", "The workbench closed or switched projects, so the request was stopped."),
    "connection-closed": t("请求没有留下结果。", "The request left no result."),
    restarted: t("等待时应用重启过，结果没有收到。", "The app restarted while waiting and the result was not received."),
    "restarted-before-send": t("应用重启或项目重新载入过，没发出的授权不再有效。", "The app restarted or the project was reloaded, so the unsent authorization is no longer valid."),
    "snapshot-changed": t("授权后结论或材料变了。", "The claim or a material changed after authorization."),
    "model-changed": t("授权后模型、档位、地址或密钥变了。", "The model, effort, address or key changed after authorization."),
    "binding-changed": t("授权后材料或模型变了。", "A material or the model changed after authorization."),
    "count-limit": t("允许的次数已经用完。", "The allowed number of requests is used up."),
    withdrawn: t("你撤回了这次授权。", "You withdrew this authorization."),
    disabled: t("关闭独立审查时一并撤回。", "Withdrawn when independent review was turned off."),
  }
  const DELIVERY = {
    "not-sent": t("没有发出请求", "Nothing was sent"),
    unknown: t("可能已经送达，服务方仍可能计费", "It may have arrived and may still be billed"),
    "response-received": t("服务已经处理，可能已计费", "The service processed it and may have billed it"),
  }
  const statusOf = grant => session.runs.has(grant.id) && grant.status === "granted" ? "running" : grant.status
  const badge = grant => {
    const [text, tone] = STATUS[statusOf(grant)] || [grant.status, ""]
    return h("span", {class: `badge ${tone}`}, grant.result?.text && ["exhausted", "failed"].includes(grant.status) ? t("部分意见", "Partial opinion") : text)
  }
  const reasonOf = grant => ["completed", "granted", "running"].includes(grant.status) ? "" : REASONS[grant.failureCode] || t("请求没有正常结束。", "The request did not finish normally.")
  // A record is titled with the wording that was reviewed, never with a later revision.
  const wordings = new Map(state.claims.map(claim => [`${claim.id}@${claim.revision}`, claim.claim]))
  const asked = new Set()
  const wordingKey = grant => `${grant.bound.claim?.id}@${grant.bound.revision}`
  const targetOf = grant => wordings.get(wordingKey(grant)) || t(`v${grant.bound.revision} 的正文没有读到`, `The wording of v${grant.bound.revision} could not be read`)
  async function readWordings() {
    const ids = new Set(model.grants.filter(grant => !wordings.has(wordingKey(grant))).map(grant => grant.bound.claim?.id).filter(id => id && !asked.has(id)))
    await Promise.all([...ids].map(async id => {
      asked.add(id)
      const revisions = await api.call("ledger.history", {id}).catch(() => [])
      for (const claim of revisions) wordings.set(`${id}@${claim.revision}`, claim.claim)
    }))
  }
  const reviewerOf = grant => `${grant.recipient.providerName} / ${grant.recipient.name} · ${grant.recipient.effort}`
  function standing(grant) {
    if (!grant.result?.text) return ""
    const now = claimOf(grant.bound.claim?.id)?.revision
    return {
      "current-revision": t("针对现在这一版", "For the current revision"),
      "revision-changed": t(`结论已改到 v${now}，这份意见只供查阅`, `The claim is now v${now}. This opinion is history`),
      "claim-missing": t("结论已不在记录中，这份意见只供查阅", "The claim is gone. This opinion is history"),
      "claim-withdrawn": t("结论已撤回，这份意见只供查阅", "The claim was withdrawn. This opinion is history"),
      "claim-changed": t("结论内容变了，这份意见只供查阅", "The claim text changed. This opinion is history"),
      "material-set-changed": t("结论换过依据，这份意见只供查阅", "The evidence changed. This opinion is history"),
      "material-changed": t("材料内容变了，这份意见只供查阅", "A material changed. This opinion is history"),
      "record-unavailable": t("读不到研究记录，无法判断是否还适用", "The record is unreadable, so relevance is unknown"),
      "partial-opinion": t("只有部分意见", "Partial opinion only"),
    }[grant.applicability] || t("意见不完整，只供查阅", "Incomplete opinion, for reference only")
  }

  function say(text, {tone = "", action, run, still = false} = {}) {
    message.setAttribute("role", tone === "bad" ? "alert" : "status")
    message.replaceChildren(...(text ? [h("div", {class: `notice ${tone} rv-notice`}, h("p", {}, text), action && h("button", {type: "button", onclick: run}, action))] : []))
    if (!text) return
    // A reply can arrive while the user reads further down, so announce it without moving the page.
    if (!still) message.scrollIntoView({block: "nearest"})
    else if (gate.getBoundingClientRect().bottom < 60) api.toast(text)
  }
  const errorText = error => error?.message || t("操作没有完成，请重试。", "That did not finish. Try again.")
  const openModels = () => api.call("core.settings", {page: "models"}).catch(error => say(errorText(error), {tone: "bad"}))
  function sayError(error) {
    const code = error?.code || ""
    if (/^(?:model|models|effort|credential)-/.test(code)) return say(errorText(error), {tone: "bad", action: t("打开模型设置", "Open model settings"), run: openModels})
    if (code === "confirmation-stale") {
      return say(errorText(error) + t(" 如果没有改过，请检查附上的文件是不是 UTF-8 纯文本。", " If nothing changed, check that the attached files are plain UTF-8 text."), {tone: "bad", action: t("载入最新", "Load latest"), run: () => api.refresh()})
    }
    if (/^(?:revision|claim|material|snapshot)/.test(code)) return say(errorText(error), {tone: "bad", action: t("载入最新", "Load latest"), run: () => api.refresh()})
    say(errorText(error), {tone: "bad"})
  }
  function swap(host, ...nodes) {
    const focused = host.contains(document.activeElement) ? document.activeElement.dataset.key : ""
    host.replaceChildren(...nodes.flat().filter(Boolean))
    if (focused) ([...host.querySelectorAll("[data-key]")].find(node => node.dataset.key === focused && !node.disabled) || message).focus({preventScroll: true})
  }

  /* Reading */
  async function load() {
    const turn = ++loads
    let next
    try {
      next = await api.call("review.state", {})
    } catch (error) {
      if (!alive() || turn !== loads) return
      if (model) return sayError(error)
      root.replaceChildren(h("div", {class: "notice bad rv-notice", role: "alert"}, h("p", {}, errorText(error)),
        h("button", {type: "button", onclick: load}, t("重新读取", "Read again"))))
      return
    }
    if (!alive() || turn !== loads) return
    model = next
    await readWordings()
    if (!alive() || turn !== loads) return
    if (!root.contains(gate)) root.replaceChildren(gate, message, active, apply, history)
    paint()
  }
  function schedule() {
    clearTimeout(timer)
    clearInterval(ticker)
    const waiting = model.grants.filter(grant => grant.status === "granted" && !session.runs.has(grant.id)).map(grant => grant.expiresAt - Date.now() + 100)
    // A request started before this window was reloaded has no promise to wait on, so look again.
    if (model.grants.some(grant => grant.status === "running" && !session.runs.has(grant.id))) waiting.push(4000)
    if (waiting.length) timer = setTimeout(load, Math.max(500, Math.min(...waiting)))
    const clocks = [...active.querySelectorAll("[data-since]")]
    const tick = () => clocks.forEach(node => {
      node.textContent = t(`已等待 ${Math.max(0, Math.round((Date.now() - node.dataset.since) / 1000))} 秒，最长 ${node.dataset.limit / 1000} 秒`,
        `Waited ${Math.max(0, Math.round((Date.now() - node.dataset.since) / 1000))} of up to ${node.dataset.limit / 1000} seconds`)
    })
    if (!clocks.length) return
    tick()
    ticker = setInterval(tick, 1000)
  }
  function paint() {
    paintGate()
    paintActive()
    const key = JSON.stringify([model.enabled, model.models, model.modelsError])
    if (key !== formKey) {
      formKey = key
      paintForm()
    } else update()
    paintHistory()
    schedule()
  }

  /* Off by default */
  function paintGate() {
    const on = model.enabled
    swap(gate, h("div", {class: "rv-gate-row"},
      h("button", {type: "button", class: "rv-switch", role: "switch", "aria-checked": String(on), "aria-labelledby": "rv-gate-name", "aria-describedby": "rv-gate-note", "data-key": "switch", disabled: Boolean(session.pending), onclick: toggle}),
      h("div", {}, h("h2", {id: "rv-gate-name"}, t("允许发起独立审查", "Allow independent review")),
        h("p", {id: "rv-gate-note", class: "muted"}, on
          ? t("已打开。不会自动运行，每次都要单独确认。关闭时会撤回还没用完的授权。", "On. Nothing runs on its own, and each review needs its own confirmation. Turning this off withdraws any unused authorization.")
          : t("现在关着，这也是默认状态。打开后只是可以填写申请，不会发送任何内容。", "Off, which is the default. Turning it on only lets you fill in a request. Nothing is sent.")))),
    !on && h("ol", {class: "rv-steps"},
      h("li", {}, t("选一条结论的当前版本，再勾选要附上的文本材料。", "Pick the current revision of one claim and tick the text materials to attach.")),
      h("li", {}, t("指定接收的模型、推理档位和各项上限。", "Name the model, the reasoning effort and the limits.")),
      h("li", {}, t("系统再弹一次确认，然后只发出一次请求。意见单独保存，不改结论和文件。", "Confirm once more in a system dialog. One request is sent. The opinion is stored separately and changes no claim or file."))))
  }
  async function toggle() {
    if (session.pending) return
    const enabled = !model.enabled
    session.pending = "toggle"
    paintGate()
    try {
      const reply = await api.call("review.setEnabled", {enabled})
      const count = reply?.revokedIds?.length || 0
      reply?.revokedIds?.forEach(id => session.withdrawn.add(id))
      if (alive()) say(enabled ? "" : count ? t(`已关闭，并撤回了 ${count} 个授权。已经发出的请求仍可能计费。`, `Turned off and withdrew ${count} authorization(s). A request already sent may still be billed.`) : t("已关闭。", "Turned off."))
    } catch (error) {
      if (alive()) sayError(error)
    } finally {
      session.pending = ""
      if (alive()) await load()
    }
  }

  /* Authorized or in flight */
  function paintActive() {
    const grants = model.grants.filter(grant => ACTIVE.includes(statusOf(grant))).reverse()
    active.hidden = !grants.length
    swap(active, grants.map(grant => {
      const running = statusOf(grant) === "running"
      return h("section", {class: "rv-active panel", "aria-label": t("进行中的审查", "Review in progress")},
        h("div", {class: "row"}, badge(grant), running
          ? h("span", {class: "muted rv-clock", "data-since": grant.startedAt || Date.now(), "data-limit": grant.limits.timeoutMs})
          : h("span", {class: "muted"}, t(`有效至 ${clock(grant.expiresAt)}`, `Valid until ${clock(grant.expiresAt)}`))),
        h("p", {class: "rv-target"}, targetOf(grant), h("span", {class: "badge"}, `v${grant.bound.revision}`)),
        h("p", {class: "muted"}, `${reviewerOf(grant)} → ${grant.recipient.baseURL}`),
        running && h("div", {class: "rv-wait", "aria-hidden": "true"}),
        h("div", {class: "row"},
          !running && h("button", {type: "button", class: "primary", "data-key": `run-${grant.id}`, disabled: Boolean(session.pending), onclick: () => start(grant.id)}, t("发出这一次", "Send this once")),
          h("button", {type: "button", "data-key": `stop-${grant.id}`, onclick: event => withdraw(grant.id, event.currentTarget)}, t("撤回", "Withdraw")),
          h("span", {class: "muted rv-small"}, running ? t("撤回会停止后续处理，已经发出的请求仍可能计费。", "Withdrawing stops further processing. A request already sent may still be billed.") : t("发出前会再核对材料和模型，有变化就作废。", "Materials and model are checked again first. Any change voids this."))))
    }))
  }
  function start(id) {
    if (session.runs.has(id)) return
    // One command ID per authorization: a repeated click or a lost reply returns the same run.
    if (!session.commands.has(id)) session.commands.set(id, crypto.randomUUID())
    say("")
    const run = api.call("review.run", {grantId: id, commandId: session.commands.get(id)}).then(grant => ({grant}), error => ({error})).finally(() => session.runs.delete(id))
    session.runs.set(id, run)
    void run.then(outcome => {
      if (alive() || session.visible) return
      const got = outcome.grant?.result?.text
      api.toast(got ? t("独立审查返回了意见，在“独立审查”页查看。", "Independent review returned an opinion. See the Independent review page.") : t("独立审查没有得到意见，原因在“独立审查”页。", "Independent review gave no opinion. See the Independent review page for why."))
    })
    follow(id, run)
    paint()
    active.scrollIntoView({block: "nearest"})
  }
  function follow(id, run) {
    void run.then(async ({grant, error}) => {
      if (!alive()) return
      if (grant) model.grants = model.grants.map(item => item.id === id ? grant : item)
      if (session.withdrawn.has(id)) return load()
      if (error?.code === "transport") say(t("没有收到运行结果，已重新读取状态。", "No result was received, so the status was read again."), {tone: "warn", still: true})
      else if (error) sayError(error)
      else if (grant.result?.text) say(grant.status === "completed" ? t("意见已返回，仍需要你自己判断。", "The opinion is back. The judgement is still yours.") : t(`只收到部分意见。${reasonOf(grant)}`, `Only part of an opinion arrived. ${reasonOf(grant)}`), {action: t("查看意见", "View opinion"), run: () => open(id), still: true})
      else say(`${reasonOf(grant)} ${DELIVERY[grant.delivery] || ""}${t("。没有自动重试。", ". There was no automatic retry.")}`, {tone: "warn", action: t("查看记录", "View record"), run: () => open(id), still: true})
      await load()
    })
  }
  async function withdraw(id, button) {
    button.disabled = true
    session.withdrawn.add(id)
    try {
      const reply = await api.call("review.revoke", {grantId: id})
      if (!alive()) return
      if (reply?.revoked) say(DELIVERY[reply.grant?.delivery] ? t(`已撤回。${DELIVERY[reply.grant.delivery]}。`, `Withdrawn. ${DELIVERY[reply.grant.delivery]}.`) : t("已撤回。", "Withdrawn."))
      else say(t("这次审查已经结束，没有可以撤回的内容。", "This review already ended, so there was nothing to withdraw."))
    } catch (error) {
      session.withdrawn.delete(id)
      if (alive()) sayError(error)
    }
    if (alive()) await load()
  }

  /* Request */
  const modelOf = id => model.models.find(item => item.id === id)
  function filesOf(claim) {
    const seen = new Set()
    return (claim?.files || []).map(file => {
      const path = relativePath(file.path)
      const size = Number.isSafeInteger(file.size) ? file.size : null
      const issue = !path ? t("路径不在项目内", "Not a path inside the project")
        : {changed: t("文件改动过，先到结论页核对", "File modified. Check it on the claims page first"), missing: t("文件不见了", "File is missing"), unavailable: t("现在读不到", "Cannot be read now")}[file.status]
        || (!/^[a-f0-9]{64}$/i.test(file.digest || "") ? t("还没固定版本，先到结论页固定", "No pinned version. Pin it on the claims page first")
          : BINARY.test(path) ? t("不是纯文本，不能发送", "Not plain text, cannot be sent")
            : size > MAX_FILE_BYTES ? t("超过单份 128 KB", "Over 128 KB for one file") : "")
      return {path: path || String(file.path), role: file.role, locator: file.locator, size, issue}
    }).filter(file => !seen.has(file.path) && seen.add(file.path))
  }
  function settleForm() {
    const claim = claims.find(item => item.id === form.claimId)
    if (!claim) Object.assign(form, {claimId: "", revision: null, materials: new Set()})
    else if (claim.revision !== form.revision) Object.assign(form, {revision: claim.revision, materials: new Set()})
    const usable = new Set(filesOf(claim).filter(file => !file.issue).map(file => file.path))
    form.materials = new Set([...form.materials].filter(path => usable.has(path)))
    const chosen = modelOf(form.modelId)
    if (!chosen?.efforts.length) form.modelId = form.effort = ""
    else if (!chosen.efforts.includes(form.effort)) form.effort = ""
  }
  function touch() {
    form.ack = false
    update()
  }
  function paintForm() {
    apply.hidden = !model.enabled
    refs = null
    if (!model.enabled) return apply.replaceChildren()
    settleForm()
    const pick = (key, label, options, change) => h("label", {}, label, h("select", {"data-key": key, onchange: event => change(event.target.value)}, options))
    const option = (value, text, selected, disabled) => Object.assign(h("option", {value, disabled}, text), {selected})
    const limit = (key, label, format) => pick(key, label, LIMITS[key].map(value => option(String(value), format(value), value === form[key])), value => {
      form[key] = Number(value)
      touch()
    })
    const groups = Map.groupBy(model.models, item => item.providerName)
    const names = item => item.name === item.apiModelId ? item.name : `${item.name} (${item.apiModelId})`
    refs = {
      frozen: h("div", {class: "rv-frozen"}), files: h("div", {class: "rv-files"}), route: h("div", {class: "rv-route"}),
      effort: h("select", {"data-key": "effort", onchange: event => {
        form.effort = event.target.value
        touch()
      }}),
      list: h("ul", {class: "rv-manifest"}), total: h("p", {class: "muted rv-small"}), to: h("p", {class: "rv-to"}), missing: h("p", {class: "muted rv-small", id: "rv-missing"}),
      ack: h("input", {type: "checkbox", "data-key": "ack", onchange: event => {
        form.ack = event.target.checked
        update()
      }}),
      ackText: h("span"),
      submit: h("button", {type: "button", class: "primary", "data-key": "submit", "aria-describedby": "rv-missing", onclick: submit}),
    }
    const noModel = model.modelsError?.message || (!model.models.length ? t("没有可用的审查模型。目前只支持已接入的 OpenAI 兼容连接。", "No reviewer model is available. Only connected OpenAI-compatible services are supported.")
      : !model.models.some(item => item.efforts.length) ? t("已接入的模型都没有推理档位，暂时不能签发授权。", "None of the connected models list a reasoning effort, so nothing can be authorized.") : "")
    apply.replaceChildren(h("section", {class: "rv-apply", "aria-labelledby": "rv-apply-title"},
      h("h2", {id: "rv-apply-title"}, t("申请一次审查", "Request one review")),
      h("div", {class: "rv-grid"},
        h("div", {class: "rv-fields panel"},
          h("fieldset", {}, h("legend", {}, t("审哪一条", "What to review")),
            claims.length ? pick("claim", t("结论", "Claim"), [option("", t("请选择", "Choose"), !form.claimId), ...claims.map(claim => option(claim.id, `v${claim.revision} · ${claim.claim.length > 60 ? claim.claim.slice(0, 60) + "…" : claim.claim}`, claim.id === form.claimId))], value => {
              Object.assign(form, {claimId: value, revision: claims.find(claim => claim.id === value)?.revision ?? null, materials: new Set()})
              paintClaim()
              touch()
            }) : h("p", {class: "muted"}, t("还没有可以审查的结论。", "There is no claim to review yet."), " ", h("button", {type: "button", class: "link", onclick: () => api.go("claims")}, t("去登记结论", "Record a claim"))),
            refs.frozen, refs.files),
          h("fieldset", {}, h("legend", {}, t("交给谁", "Who receives it")),
            noModel ? h("div", {class: "notice warn rv-notice"}, h("p", {}, noModel), h("button", {type: "button", onclick: openModels}, t("打开模型设置", "Open model settings")), h("button", {type: "button", class: "quiet", onclick: load}, t("重新读取", "Read again")))
              : h("div", {class: "rv-pair"},
                pick("model", t("模型", "Model"), [option("", t("请选择", "Choose"), !form.modelId), ...[...groups].map(([provider, items]) => h("optgroup", {label: provider}, items.map(item => option(item.id, names(item) + (item.efforts.length ? "" : t("，没有推理档位", ", no reasoning effort")), item.id === form.modelId, !item.efforts.length))))], value => {
                  Object.assign(form, {modelId: value, effort: ""})
                  paintModel()
                  touch()
                }),
                h("label", {}, t("推理档位", "Reasoning effort"), refs.effort)),
            refs.route),
          h("fieldset", {}, h("legend", {}, t("上限", "Limits")),
            h("div", {class: "rv-pair"},
              limit("ttlMs", t("授权有效期", "Authorization valid for"), minutes),
              limit("timeoutMs", t("最长等待", "Longest wait"), minutes),
              limit("maxOutputTokens", t("输出上限", "Output limit"), value => `${number.format(value)} tokens`),
              limit("maxOutputChars", t("本机最多保留", "Kept on this device"), value => t(`${number.format(value)} 字`, `${number.format(value)} characters`))),
            h("p", {class: "muted rv-small"}, t("固定为 1 次运行、1 次请求，不提供工具，不自动重试，不转交给别的模型。有些模型会把推理过程也算进输出上限。", "Fixed at one run and one request, with no tools, no automatic retry and no hand-off. Some models count their reasoning toward the output limit."))),
          h("details", {}, h("summary", {}, t("目前做不到的事", "What this cannot do yet")),
            h("ul", {class: "rv-small"},
              h("li", {}, t("不能设金额上限。服务没有提供价格，费用未知。", "Set a spending cap. The service gives no price, so the cost is unknown.")),
              h("li", {}, t("不能保证只在本机运行，所以没有“仅本机”选项。", "Guarantee that it stays on this device, so there is no local-only option.")),
              h("li", {}, t("不能发送 PDF、图片和 Office 文件，只支持 UTF-8 纯文本。", "Send PDF, image or Office files. Only plain UTF-8 text works.")),
              h("li", {}, t("不能审查旧版本，只能审查结论的当前版本。", "Review an old revision. Only the current one can be reviewed.")),
              h("li", {}, t("不能确认实际应答的是哪个模型，记录里只有你请求的模型。", "Confirm which model actually answered. The record shows only the one you requested."))))),
        h("aside", {class: "rv-summary panel", "aria-label": t("发送清单", "What will be sent")},
          h("h3", {}, t("会发送什么", "What will be sent")), refs.list, refs.total, refs.to,
          h("p", {class: "muted rv-small"}, t("不会发送其他结论、对话和项目记忆。文件会带上相对路径、用途、定位和内容摘要。", "Other claims, chats and project memory are not sent. Each file goes with its relative path, role, locator and digest.")),
          h("label", {class: "rv-ack"}, refs.ack, refs.ackText),
          refs.submit, refs.missing))))
    paintClaim()
    paintModel()
    update()
  }
  function paintClaim() {
    const claim = claims.find(item => item.id === form.claimId)
    refs.frozen.replaceChildren(...(claim ? [
      h("blockquote", {}, claim.claim),
      h("dl", {class: "rv-facts"}, [[t("方法", "Method"), claim.method], [t("局限", "Limitations"), claim.limitations]].map(([name, text]) => h("div", {}, h("dt", {}, name), h("dd", {class: !text?.trim() && "muted"}, text?.trim() || t("没有填写", "Left blank"))))),
    ] : []))
    const files = filesOf(claim)
    refs.files.replaceChildren(...(!claim ? [] : !files.length ? [h("p", {class: "muted rv-small"}, t("这条结论没有关联文件，只会发送文字。", "No files are linked to this claim, so only the text is sent."))] : [
      h("p", {class: "rv-label", id: "rv-files-name"}, t("附上材料（可选）", "Attach materials (optional)")),
      h("ul", {"aria-labelledby": "rv-files-name"}, files.map((file, index) => h("li", {},
        h("label", {}, h("input", {type: "checkbox", value: file.path, checked: form.materials.has(file.path), disabled: Boolean(file.issue), "aria-describedby": `rv-file-${index}`, onchange: event => {
          if (event.target.checked) form.materials.add(file.path)
          else form.materials.delete(file.path)
          touch()
        }}), h("code", {}, file.path)),
        h("span", {class: `rv-small ${file.issue ? "rv-issue" : "muted"}`, id: `rv-file-${index}`}, file.issue || (file.size === null ? t("大小未知", "Size unknown") : bytes(file.size))),
        file.issue ? null : h("button", {type: "button", class: "link rv-small", "aria-label": t(`在文件夹中显示 ${file.path}`, `Show ${file.path} in folder`), onclick: () => api.call("core.reveal", {path: file.path}).catch(error => api.toast(errorText(error)))}, t("在文件夹中显示", "Show in folder"))))),
    ]))
  }
  function paintModel() {
    const chosen = modelOf(form.modelId)
    refs.effort.replaceChildren(...[["", t("请选择", "Choose")], ...(chosen?.efforts || []).map(effort => [effort, effort])].map(([value, text]) => Object.assign(h("option", {value}, text), {selected: value === form.effort})))
    refs.effort.disabled = !chosen
    refs.route.replaceChildren(...(chosen ? [
      h("p", {class: "rv-small"}, h("code", {}, chosen.baseURL)),
      h("p", {class: "muted rv-small"}, isLoopback(hostOf(chosen.baseURL))
        ? t("这是本机地址，但它可能再转发到远程服务。请当作会离开本机处理。", "This address is on this device, but it may relay to a remote service. Treat the text as leaving this device.")
        : t("这是远程服务，内容会离开本机。", "This is a remote service. The text leaves this device.")),
    ] : []))
  }
  function update() {
    if (!refs) return
    const claim = claims.find(item => item.id === form.claimId)
    const chosen = modelOf(form.modelId)
    const files = filesOf(claim).filter(file => form.materials.has(file.path))
    const total = files.reduce((sum, file) => sum + (file.size || 0), 0)
    refs.list.replaceChildren(...(claim ? [
      h("li", {}, h("span", {}, t(`结论 v${claim.revision} 的正文、方法和局限`, `Text, method and limitations of claim v${claim.revision}`)), h("span", {class: "muted"}, bytes(byteLength(claim.claim) + byteLength(claim.method) + byteLength(claim.limitations)))),
      ...files.map(file => h("li", {}, h("code", {}, file.path), h("span", {class: "muted"}, file.size === null ? "?" : bytes(file.size)))),
    ] : [h("li", {class: "muted"}, t("还没有选结论", "No claim chosen yet"))]))
    refs.total.hidden = !files.length
    refs.total.textContent = t(`${files.length} 份材料，共 ${bytes(total)}，上限 256 KB`, `${files.length} material(s), ${bytes(total)} of 256 KB`)
    refs.to.replaceChildren(...(chosen ? [t("交给 ", "To "), h("strong", {}, `${chosen.providerName} / ${chosen.name}`), form.effort ? ` · ${form.effort}` : "", t("。费用未知，由服务方结算。", ". Cost unknown and set by the service.")] : [t("还没有选模型。", "No model chosen yet.")]))
    for (const box of refs.files.querySelectorAll("input:not(:checked)")) {
      if (!filesOf(claim).find(file => file.path === box.value)?.issue) box.disabled = files.length >= MAX_FILES
    }
    const missing = [!claim && t("结论", "a claim"), !chosen && t("模型", "a model"), !form.effort && t("推理档位", "a reasoning effort"), total > MAX_TOTAL_BYTES && t("把材料减到 256 KB 以内", "materials under 256 KB")].filter(Boolean)
    refs.ack.checked = form.ack
    refs.ack.disabled = Boolean(missing.length || session.pending)
    refs.ackText.textContent = chosen ? t(`同意把以上内容发给 ${chosen.host}`, `I agree to send the above to ${chosen.host}`) : t("同意把以上内容发给所选模型", "I agree to send the above to the chosen model")
    if (!missing.length && !form.ack) missing.push(t("勾选同意", "your agreement"))
    refs.submit.disabled = Boolean(missing.length || session.pending)
    refs.submit.textContent = session.pending === "authorize" ? t("等你在弹窗里确认…", "Waiting for your confirmation…") : t("授权并运行 1 次…", "Authorize and run once…")
    refs.missing.textContent = missing.length ? t("还差：", "Still needed: ") + missing.join(t("、", ", ")) : t("接下来系统会再弹一次确认，默认是取消。", "A system dialog asks once more. Its default is Cancel.")
  }
  async function submit() {
    if (session.pending || refs.submit.disabled) return
    const request = {claimId: form.claimId, revision: form.revision, materials: [...form.materials].sort(), modelId: form.modelId, effort: form.effort, externalSend: true,
      ttlMs: form.ttlMs, timeoutMs: form.timeoutMs, maxOutputTokens: form.maxOutputTokens, maxOutputChars: form.maxOutputChars}
    const key = JSON.stringify(request)
    // The same request keeps its ID until it is answered, so a lost reply cannot create a second authorization.
    if (session.application?.key !== key) session.application = {key, id: crypto.randomUUID()}
    session.pending = "authorize"
    say("")
    paintGate()
    update()
    let reply
    try {
      reply = await api.call("review.authorize", {...request, commandId: session.application.id})
      session.application = null
      form.ack = false
    } catch (error) {
      if (error?.code !== "transport") session.application = null
      form.ack = false
      if (alive()) sayError(error)
    } finally {
      session.pending = ""
    }
    if (!alive()) return
    if (reply && !reply.approved) say(t("已取消。没有签发授权，也没有发送内容。", "Cancelled. Nothing was authorized or sent."))
    if (reply?.grant?.status === "granted") {
      model.grants.push(reply.grant)
      start(reply.grant.id)
    } else await load()
  }
  function again(grant) {
    const claim = claims.find(item => item.id === grant.bound.claim?.id)
    Object.assign(form, {claimId: claim?.id || "", revision: claim?.revision ?? null, materials: new Set(grant.bound.materials.map(item => item.path)), modelId: grant.recipient.id, effort: grant.recipient.effort, ack: false})
    for (const key of ["timeoutMs", "maxOutputTokens", "maxOutputChars"]) if (LIMITS[key].includes(grant.limits[key])) form[key] = grant.limits[key]
    delete params.grant
    api.closeInspector()
    paintForm()
    say(t("已填回上次的选择，请重新核对。旧授权不会再用。", "Your last choices are filled in. Check them again. The old authorization is not reused."))
    apply.scrollIntoView({block: "start"})
    apply.querySelector("select")?.focus({preventScroll: true})
  }

  /* Records */
  function paintHistory() {
    const past = model.grants.filter(grant => !ACTIVE.includes(statusOf(grant))).sort((left, right) => right.createdAt - left.createdAt)
    history.hidden = !past.length && !model.enabled
    swap(history, h("h2", {}, t("审查记录", "Review records")),
      past.length ? h("ul", {class: "rv-records"}, past.slice(0, showAll ? undefined : HISTORY_PAGE).map(grant => h("li", {},
        h("button", {type: "button", class: "rv-record", "data-key": `open-${grant.id}`, onclick: () => open(grant.id)},
          h("span", {class: "rv-record-main"}, h("strong", {}, targetOf(grant)), h("span", {class: "muted"}, `v${grant.bound.revision} · ${reviewerOf(grant)} · ${clock(grant.createdAt)}`),
            h("span", {class: grant.applicable ? "muted" : "rv-text-2"}, reasonOf(grant) || standing(grant))),
          badge(grant))))) : h("p", {class: "muted"}, t("还没有审查过。", "No reviews yet.")),
      past.length > HISTORY_PAGE && !showAll && h("button", {type: "button", class: "quiet", "data-key": "all", onclick: () => {
        showAll = true
        paintHistory()
      }}, t(`显示全部 ${past.length} 条`, `Show all ${past.length}`)))
  }
  function exportText(grant) {
    return [`# ${t("独立审查意见", "Independent review opinion")}`, "",
      `- ${t("结论", "Claim")}: ${targetOf(grant)} (v${grant.bound.revision})`,
      `- ${t("请求的模型", "Requested model")}: ${reviewerOf(grant)}`,
      `- ${t("发出时间", "Sent")}: ${clock(grant.startedAt)}`,
      `- ${t("材料", "Materials")}: ${grant.bound.materials.map(item => `${item.path} (${item.digest.slice(0, 12)})`).join(", ") || t("无", "none")}`,
      `- ${t("状态", "Status")}: ${reasonOf(grant) || standing(grant)}`,
      `- ${t("这是模型的意见，不代表结论已被证实。", "This is a model's opinion. It does not establish the claim.")}`, "", grant.result.text, ""].join("\n")
  }
  function open(id) {
    const grant = model.grants.find(item => item.id === id)
    if (!grant) return
    params.grant = id
    const {recipient, bound, limits, counters, result} = grant
    const text = result?.text || ""
    const usage = result?.usage
    const claim = claimOf(bound.claim?.id)
    const facts = rows => h("dl", {class: "rv-facts"}, rows.filter(([, value]) => value).map(([name, value]) => h("div", {}, h("dt", {}, name), h("dd", {}, value))))
    const act = (action, payload, done) => api.call(action, payload).then(value => value && api.toast(done), error => api.toast(errorText(error)))
    api.inspect(text ? t("审查意见", "Review opinion") : t("审查记录", "Review record"), h("div", {class: "rv-detail stack"},
      h("div", {class: "row"}, badge(grant), h("span", {class: "muted rv-small"}, clock(grant.createdAt))),
      reasonOf(grant) && h("p", {class: "notice warn"}, reasonOf(grant)),
      grant.status === "completed" && h("p", {class: `notice ${grant.applicable ? "" : "warn"}`}, standing(grant)),
      text && h("div", {class: "rv-opinion", tabindex: "0", role: "region", "aria-label": t("意见正文", "Opinion text")}, text),
      text && h("p", {class: "muted rv-small"}, t("这是模型的意见，不代表结论已被证实。它单独保存，没有改动结论和文件。", "This is a model's opinion and does not establish the claim. It is stored separately and changed no claim or file.")),
      h("div", {class: "row rv-actions"},
        text && h("button", {type: "button", onclick: () => act("core.copy", {text}, t("已复制意见", "Opinion copied"))}, t("复制意见", "Copy opinion")),
        text && h("button", {type: "button", onclick: () => act("core.export", {name: `review-v${bound.revision}-${new Date(grant.createdAt).toISOString().slice(0, 10)}.md`, text: exportText(grant)}, t("已另存意见", "Opinion saved"))}, t("另存为…", "Save as…")),
        claim && h("button", {type: "button", class: "quiet", onclick: () => api.go("claims", {id: claim.id})}, t("打开这条结论", "Open the claim")),
        model.enabled && h("button", {type: "button", class: "quiet", onclick: () => again(grant)}, t("重新申请…", "Request again…"))),
      h("h3", {}, t("审查对象", "What was reviewed")),
      facts([[t("结论", "Claim"), `${targetOf(grant)} (v${bound.revision})`], [t("冻结摘要", "Frozen digest"), h("code", {}, bound.digest.slice(0, 16))],
        [t("材料", "Materials"), bound.materials.length ? h("ul", {class: "rv-manifest"}, bound.materials.map(item => h("li", {}, h("code", {title: item.digest}, item.path), h("span", {class: "muted"}, bytes(item.size))))) : t("没有附文件", "No files attached")]]),
      h("h3", {}, t("接收方与用量", "Recipient and usage")),
      facts([[t("请求的模型", "Requested model"), `${recipient.providerName} / ${recipient.name} (${recipient.apiModelId})`], [t("推理档位", "Reasoning effort"), recipient.effort], [t("接收地址", "Address"), h("code", {}, recipient.baseURL)],
        [t("实际应答的模型", "Model that answered"), t("没有记录", "Not recorded")],
        [t("送达情况", "Delivery"), DELIVERY[grant.delivery]],
        [t("请求次数", "Requests"), `${counters.calls} / ${limits.maxCalls}`],
        [t("服务上报用量", "Usage reported"), usage ? t(`输入 ${number.format(counters.reportedPromptTokens)}，输出 ${number.format(counters.reportedCompletionTokens)} tokens`, `${number.format(counters.reportedPromptTokens)} in, ${number.format(counters.reportedCompletionTokens)} out (tokens)`) : t("没有返回", "Not returned")],
        [t("费用", "Cost"), counters.calls ? t("未知，以服务方账单为准", "Unknown. See the service's bill") : t("没有发出请求", "Nothing was sent")],
        [t("上限", "Limits"), t(`等待 ${limits.timeoutMs / 1000} 秒，输出 ${number.format(limits.maxOutputTokens)} tokens，保留 ${number.format(limits.maxOutputChars)} 字`, `${limits.timeoutMs / 1000} s wait, ${number.format(limits.maxOutputTokens)} tokens out, ${number.format(limits.maxOutputChars)} characters kept`)],
        [t("发出", "Sent"), clock(grant.startedAt)], [t("结束", "Ended"), clock(grant.endedAt)]])))
  }

  session.visible = true
  if (params.id && !params.applied) {
    params.applied = true
    const claim = claims.find(item => item.id === params.id)
    if (claim && form.claimId !== claim.id) Object.assign(form, {claimId: claim.id, revision: claim.revision, materials: new Set(), ack: false})
  }
  await load()
  if (alive() && model) {
    for (const [id, run] of session.runs) follow(id, run)
    if (params.grant) open(params.grant)
  }
  return () => {
    session.visible = false
    clearTimeout(timer)
    clearInterval(ticker)
  }
}
