// Compact, session-local progress receipt. Receives sanitized progress events
// from the desktop shell; navigation only goes through window.__osEntry.open.
;(() => {
  'use strict'

  if (window !== window.top || window.__osRelayStatus) return
  window.__osRelayStatus = true

  const SVG_NS = 'http://www.w3.org/2000/svg'
  const MAX_STEPS = 12
  const MAX_TITLE = 72
  const MAX_STEP_TITLE = 64
  const MIN_WIDTH = 264
  const MAX_WIDTH = 520
  const DEFAULT_WIDTH = 336
  const TICK_MS = 350
  const STATUS_ALIASES = new Map()

  function aliases(kind, values) {
    for (const value of values) STATUS_ALIASES.set(value, kind)
  }
  aliases('active', ['running', 'in_progress', 'in-progress', 'active', 'started', 'working', 'processing', '执行中', '运行中', '进行中', '处理中'])
  aliases('done', ['done', 'completed', 'complete', 'succeeded', 'success', 'finished', 'ok', '已完成', '完成', '成功'])
  aliases('failed', ['failed', 'fail', 'error', 'blocked', '失败', '已失败', '出错'])
  aliases('waiting', ['waiting', 'pending', 'queued', 'ready', 'idle', '等待中', '待处理', '排队中', '待开始'])
  aliases('paused', ['paused', 'hold', 'takeover', 'on_hold', 'on-hold', '已暂停', '暂停'])
  aliases('stopped', ['stopped', 'cancelled', 'canceled', 'aborted', '已停止', '停止', '已取消', '取消'])
  aliases('skipped', ['skipped', 'ignored', 'omitted', '已跳过', '跳过'])
  aliases('partial', ['partial', 'partially_done', 'partially-done', '部分完成', '部分交付'])
  aliases('unknown', ['unknown', 'unavailable', '未知', '状态未知'])

  const LABELS = {
    zh: {
      region: '后台工作状态',
      fallbackTitle: '后台工作',
      step: index => `步骤 ${index + 1}`,
      expand: '展开状态回执',
      collapse: '收起状态回执',
      hide: '隐藏此会话的状态提示',
      details: '查看详情',
      detailsHint: '打开工作回执与时间线',
      takeover: '暂停 / 接管…',
      takeoverHint: '打开 AI 协作页；不会自动暂停或授权',
      resize: '拖动调整宽度',
      emptySteps: '尚无步骤明细。',
      more: count => `另有 ${count} 项未展开`,
      openFailed: '暂时无法打开工作台页面。',
      link: '[链接]',
      email: '[邮箱]',
      path: '[路径]',
      redacted: '[已隐去]',
      status: {
        active: '进行中',
        done: '已完成',
        failed: '失败',
        waiting: '等待中',
        paused: '已暂停',
        stopped: '已停止',
        skipped: '已跳过',
        partial: '部分完成',
        unknown: '状态未知',
      },
    },
    en: {
      region: 'Background work status',
      fallbackTitle: 'Background work',
      step: index => `Step ${index + 1}`,
      expand: 'Expand status receipt',
      collapse: 'Collapse status receipt',
      hide: 'Hide status for this session',
      details: 'View details',
      detailsHint: 'Open work receipts and timeline',
      takeover: 'Pause / take over…',
      takeoverHint: 'Open AI collaboration; nothing is paused or authorized automatically',
      resize: 'Drag to resize',
      emptySteps: 'No step details yet.',
      more: count => `${count} more step${count === 1 ? '' : 's'} not shown`,
      openFailed: 'The workbench page could not be opened right now.',
      link: '[link]',
      email: '[email]',
      path: '[path]',
      redacted: '[redacted]',
      status: {
        active: 'In progress',
        done: 'Completed',
        failed: 'Failed',
        waiting: 'Waiting',
        paused: 'Paused',
        stopped: 'Stopped',
        skipped: 'Skipped',
        partial: 'Partially complete',
        unknown: 'Status unknown',
      },
    },
  }

  const TONE = {
    active: 'active',
    done: 'ok',
    failed: 'bad',
    waiting: 'warn',
    paused: 'warn',
    partial: 'warn',
    stopped: 'neutral',
    skipped: 'neutral',
    unknown: 'neutral',
  }

  function readSessionID() {
    let pathname = ''
    try {
      pathname = typeof window.location.pathname === 'string' ? window.location.pathname : ''
    } catch {
      return ''
    }
    const match = /\/session\/([^/?#]+)\/?$/.exec(pathname)
    if (!match || match[1] === 'new') return ''
    let id = match[1]
    try {
      id = decodeURIComponent(id)
    } catch {
      // Keep the encoded segment when it is not valid percent encoding.
    }
    return id
  }

  function defaultLocale() {
    if (window.__oseLanguage === 'zh' || window.__oseLanguage === 'en') return window.__oseLanguage
    try {
      if (window.__osEntry?.locale === 'en') return 'en'
    } catch {
      // Fall through to the document language.
    }
    return /^en(?:-|$)/i.test(String(navigator.language || '')) ? 'en' : 'zh'
  }

  function normalizeStatus(value) {
    if (typeof value !== 'string') return 'unknown'
    const key = value.trim().toLowerCase()
    return STATUS_ALIASES.get(key) || 'unknown'
  }

  function statusLabel(kind, locale) {
    return LABELS[locale].status[kind] || LABELS[locale].status.unknown
  }

  function safeLabel(value, max, locale) {
    if (typeof value !== 'string') return ''
    const words = LABELS[locale]
    let text = value.slice(0, 4096).replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, ' ')
    text = text
      .replace(/\b(?:https?|file):\/\/[^\s]+/gi, words.link)
      .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, words.email)
      .replace(/\b[A-Za-z]:\\[^\s]+/g, words.path)
      .replace(/\\\\[^\s]+/g, words.path)
      .replace(/(?:^|\s)\/(?:Users|home|root|private|var|tmp|Volumes)\/[^\s]+/g, match => `${/^\s/.test(match) ? ' ' : ''}${words.path}`)
      .replace(/\b(?:Bearer\s+)?(?:sk-|gh[pousr]_|github_pat_|AKIA|xox[baprs]-)[A-Za-z0-9._-]{8,}\b/gi, words.redacted)
      .replace(/\b[A-Za-z0-9_+/=-]{32,}\b/g, token => (/[A-Za-z]/.test(token) && /\d/.test(token)) || /^[0-9a-f]{32,}$/i.test(token) ? words.redacted : token)
    text = text.replace(/\s+/g, ' ').trim()
    const characters = Array.from(text)
    if (characters.length <= max) return text
    return `${characters.slice(0, Math.max(1, max - 1)).join('')}…`
  }

  function icon(path) {
    const svg = document.createElementNS(SVG_NS, 'svg')
    svg.setAttribute('viewBox', '0 0 16 16')
    svg.setAttribute('aria-hidden', 'true')
    svg.setAttribute('focusable', 'false')
    const shape = document.createElementNS(SVG_NS, 'path')
    shape.setAttribute('d', path)
    svg.append(shape)
    return svg
  }

  function make(tag, className, text) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }

  let active = null
  let root = null
  let refs = null
  let preferredWidth = DEFAULT_WIDTH
  let drag = null
  let noticedSignature = ''
  let openError = false
  let dirty = true
  let dock = null
  let resizeObserver = null
  let positionFrame = 0

  function ensureUI() {
    if (refs) return
    root = make('aside', 'os-relay-status')
    root.setAttribute('data-os-relay-status', '')
    root.dataset.open = 'false'
    root.dataset.tone = 'active'

    const card = make('div', 'os-relay-status__card')
    const top = make('div', 'os-relay-status__top')
    const summary = make('button', 'os-relay-status__summary')
    summary.type = 'button'
    summary.setAttribute('aria-expanded', 'false')
    const dot = make('span', 'os-relay-status__dot')
    dot.setAttribute('aria-hidden', 'true')
    const title = make('span', 'os-relay-status__title')
    const meta = make('span', 'os-relay-status__meta')
    const chevron = icon('M4 6.5 8 10.5 12 6.5')
    chevron.setAttribute('class', 'os-relay-status__chevron')
    summary.append(dot, title, meta, chevron)

    const hide = make('button', 'os-relay-status__hide')
    hide.type = 'button'
    hide.append(icon('M4 4l8 8M12 4l-8 8'))

    const bodyID = 'os-relay-status-body'
    const body = make('div', 'os-relay-status__body')
    body.id = bodyID
    body.hidden = true
    summary.setAttribute('aria-controls', bodyID)

    const progress = make('div', 'os-relay-status__progress')
    progress.setAttribute('role', 'progressbar')
    progress.setAttribute('aria-valuemin', '0')
    progress.hidden = true
    const progressFill = make('span', 'os-relay-status__progress-fill')
    progress.append(progressFill)

    const steps = make('div', 'os-relay-status__steps')
    const actions = make('div', 'os-relay-status__actions')
    const details = make('button', 'os-relay-status__button os-relay-status__button--primary')
    details.type = 'button'
    const takeover = make('button', 'os-relay-status__button os-relay-status__button--pause')
    takeover.type = 'button'
    actions.append(details, takeover)

    const notice = make('p', 'os-relay-status__notice')
    notice.setAttribute('role', 'alert')
    notice.hidden = true
    body.append(progress, steps, actions, notice)
    top.append(summary, hide)
    card.append(top, body)

    const handle = make('div', 'os-relay-status__resize')
    handle.setAttribute('role', 'separator')
    handle.setAttribute('aria-orientation', 'vertical')
    handle.setAttribute('tabindex', '0')
    handle.hidden = true

    const live = make('span', 'os-relay-status__sr')
    live.setAttribute('role', 'status')
    live.setAttribute('aria-live', 'polite')
    live.setAttribute('aria-atomic', 'true')
    root.append(handle, card, live)
    refs = { card, top, summary, dot, title, meta, hide, body, progress, progressFill, steps, actions, details, takeover, notice, handle, live }

    summary.addEventListener('click', () => {
      if (!active) return
      active.open = !active.open
      openError = false
      dirty = true
      render()
      dirty = false
      position()
    })
    hide.addEventListener('click', () => {
      if (!active) return
      active.hidden = true
      detach()
    })
    root.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.isComposing || !active?.open) return
      active.open = false
      dirty = true
      render()
      dirty = false
      summary.focus({ preventScroll: true })
      event.preventDefault()
      event.stopPropagation()
    })
    details.addEventListener('click', () => void navigate('journal'))
    takeover.addEventListener('click', () => void navigate('relay'))
    handle.addEventListener('pointerdown', event => {
      if (!active?.open || event.button !== 0 || drag) return
      drag = { pointer: event.pointerId, startX: event.clientX, startWidth: preferredWidth }
      root.dataset.resizing = 'true'
      try { handle.setPointerCapture(event.pointerId) } catch {}
      event.preventDefault()
    })
    handle.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.pointer) return
      setWidth(drag.startWidth + drag.startX - event.clientX)
    })
    const stopDrag = event => {
      if (!drag || (event && event.pointerId !== drag.pointer)) return
      try { handle.releasePointerCapture(drag.pointer) } catch {}
      drag = null
      delete root.dataset.resizing
    }
    handle.addEventListener('pointerup', stopDrag)
    handle.addEventListener('pointercancel', stopDrag)
    handle.addEventListener('lostpointercapture', stopDrag)
    handle.addEventListener('keydown', event => {
      if (!active?.open) return
      const keyboard = {
        ArrowLeft: preferredWidth + 16,
        ArrowRight: preferredWidth - 16,
        PageUp: preferredWidth + 48,
        PageDown: preferredWidth - 48,
        Home: MIN_WIDTH,
        End: maxWidth(),
      }
      if (!(event.key in keyboard)) return
      event.preventDefault()
      setWidth(keyboard[event.key])
    })
  }

  function locale() {
    return active?.locale === 'en' ? 'en' : 'zh'
  }

  function maxWidth() {
    return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round((window.innerWidth || 640) - 24)))
  }

  function setWidth(value) {
    const clamped = Math.round(Math.max(MIN_WIDTH, Math.min(maxWidth(), Number(value) || DEFAULT_WIDTH)))
    preferredWidth = clamped
    if (!root) return
    root.style.setProperty('--os-relay-width', `${clamped}px`)
    if (refs) {
      refs.handle.setAttribute('aria-valuemin', String(MIN_WIDTH))
      refs.handle.setAttribute('aria-valuemax', String(maxWidth()))
      refs.handle.setAttribute('aria-valuenow', String(clamped))
      refs.handle.setAttribute('aria-valuetext', `${clamped} px`)
    }
  }

  function renderSteps(values, words) {
    refs.steps.replaceChildren()
    if (!values.length) {
      refs.steps.append(make('p', 'os-relay-status__empty', words.emptySteps))
      return
    }
    const list = make('ul', 'os-relay-status__list')
    for (const step of values) {
      const row = make('li', 'os-relay-status__step')
      row.dataset.tone = TONE[step.status]
      row.dataset.status = step.status
      const dot = make('span', 'os-relay-status__step-dot')
      dot.setAttribute('aria-hidden', 'true')
      const title = make('span', 'os-relay-status__step-title', step.title)
      title.title = step.title
      const state = make('span', 'os-relay-status__step-state', statusLabel(step.status, active.locale))
      row.append(dot, title, state)
      list.append(row)
    }
    refs.steps.append(list)
    if (active.stepOverflow > 0) {
      refs.steps.append(make('p', 'os-relay-status__more', words.more(active.stepOverflow)))
    }
  }

  function render() {
    if (!root || !active) return
    const words = LABELS[active.locale]
    const status = statusLabel(active.status, active.locale)
    const progressText = active.total !== null && active.done !== null ? `${active.done}/${active.total}` : ''
    const metaText = progressText ? `${status} · ${progressText}` : status
    root.dataset.tone = TONE[active.status]
    root.dataset.open = active.open ? 'true' : 'false'
    root.setAttribute('aria-label', words.region)
    refs.title.textContent = active.title
    refs.title.title = active.title
    refs.meta.textContent = metaText
    refs.summary.setAttribute('aria-expanded', active.open ? 'true' : 'false')
    refs.summary.setAttribute('aria-label', `${active.title}, ${metaText}, ${active.open ? words.collapse : words.expand}`)
    refs.body.hidden = !active.open
    refs.handle.hidden = !active.open
    refs.hide.setAttribute('aria-label', words.hide)
    refs.hide.title = words.hide
    refs.handle.setAttribute('aria-label', words.resize)
    refs.details.textContent = words.details
    refs.details.title = words.detailsHint
    refs.takeover.textContent = words.takeover
    refs.takeover.title = words.takeoverHint
    refs.notice.hidden = !openError
    refs.notice.textContent = openError ? words.openFailed : ''

    const hasProgress = active.total !== null && active.done !== null
    refs.progress.hidden = !hasProgress
    if (hasProgress) {
      const now = Math.max(0, Math.min(active.total, active.done))
      refs.progress.setAttribute('aria-valuemax', String(active.total))
      refs.progress.setAttribute('aria-valuenow', String(now))
      refs.progress.setAttribute('aria-label', `${words.region}: ${progressText}`)
      refs.progressFill.style.width = `${Math.round((now / active.total) * 100)}%`
    } else {
      refs.progressFill.style.width = '0%'
    }
    renderSteps(active.steps, words)

    const signature = [active.runId, active.status, active.done, active.total, active.steps.map(step => step.status).join(',')].join('|')
    if (signature !== noticedSignature) {
      noticedSignature = signature
      refs.live.textContent = `${active.title}${active.locale === 'zh' ? '，' : ', '}${metaText}`
    }
    setWidth(preferredWidth)
  }

  async function navigate(page) {
    let failed = true
    try {
      const entry = window.__osEntry
      if (entry && typeof entry.open === 'function') {
        const result = await entry.open(page)
        failed = result === false || (result && typeof result === 'object' && result.ok === false)
      }
    } catch {
      failed = true
    }
    if (!root || !active) return
    openError = failed
    dirty = true
    render()
    dirty = false
  }

  function detach() {
    drag = null
    if (root) {
      delete root.dataset.resizing
      if (root.parentElement) root.remove()
    }
  }

  function findDock() {
    const selectors = ['.session-prompt-dock__inner', 'form.workspace-composer']
    for (const selector of selectors) {
      for (const node of document.querySelectorAll(selector)) {
        if (node.closest('[hidden]') || root?.contains(node)) continue
        const rect = node.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight) return node
      }
    }
    return null
  }

  function observeDock(node) {
    if (node === dock) return
    if (resizeObserver && dock) resizeObserver.unobserve(dock)
    dock = node
    if (resizeObserver && dock) resizeObserver.observe(dock)
  }

  function position() {
    positionFrame = 0
    if (!root || !root.isConnected || !active || active.hidden) return
    const viewportWidth = window.innerWidth || 0
    const viewportHeight = window.innerHeight || 0
    const target = findDock()
    observeDock(target)
    let right = 16
    let bottom = 20
    let availableHeight = Math.max(96, viewportHeight - 124)
    if (target) {
      const rect = target.getBoundingClientRect()
      right = Math.max(12, Math.round(viewportWidth - rect.right))
      bottom = Math.max(12, Math.round(viewportHeight - rect.top + 8))
      availableHeight = Math.max(96, Math.floor(rect.top - 68))
    }

    let panel = null
    try {
      panel = document.querySelector('.osap-root:not([hidden]) .osap-panel')
    } catch {}
    if (panel) {
      const rect = panel.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) right = Math.max(right, Math.round(viewportWidth - rect.left + 10))
    }

    let leftLimit = 8
    try {
      const sidebar = document.querySelector('#session-sidebar.session-sidebar, .session-sidebar')
      if (sidebar && !sidebar.closest('[hidden]')) {
        const rect = sidebar.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 0 && rect.right > 8 && rect.left < viewportWidth / 2) {
          leftLimit = Math.max(leftLimit, Math.round(rect.right) + 8)
        }
      }
    } catch {}

    const room = Math.max(0, Math.floor(viewportWidth - right - leftLimit))
    const desired = active.open ? preferredWidth : Math.min(264, preferredWidth)
    const shown = room >= 220 ? Math.min(desired, room) : 0
    root.style.visibility = shown ? '' : 'hidden'
    root.style.width = shown && shown < desired ? `${shown}px` : ''
    setWidth(preferredWidth)
    root.style.right = `${Math.max(8, right)}px`
    root.style.bottom = `${Math.max(8, Math.round(bottom))}px`
    root.style.setProperty('--os-relay-max-height', `${Math.min(360, availableHeight)}px`)
  }

  function schedulePosition() {
    if (positionFrame) return
    positionFrame = window.setTimeout(position, 16)
  }

  function reconcile() {
    const sessionID = readSessionID()
    if (!active || !sessionID || sessionID !== active.sessionID) {
      if (active && sessionID !== active.sessionID) active = null
      detach()
      return
    }
    if (active.hidden || !document.body) {
      detach()
      return
    }
    ensureUI()
    const attached = root.parentElement === document.body
    if (!attached) {
      document.body.append(root)
      dirty = true
    }
    if (dirty) {
      render()
      dirty = false
    }
    schedulePosition()
  }

  function onProgress(event) {
    const detail = event && event.detail
    if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return
    const sessionID = readSessionID()
    if (!sessionID || typeof detail.sessionID !== 'string' || detail.sessionID !== sessionID) return
    if (typeof detail.runId !== 'string' || !detail.runId || detail.runId.length > 512) return
    const nextLocale = typeof detail.zh === 'boolean' ? (detail.zh ? 'zh' : 'en') : defaultLocale()
    const rawTitle = safeLabel(detail.title, MAX_TITLE, nextLocale)
    const title = rawTitle || LABELS[nextLocale].fallbackTitle
    const rawSteps = Array.isArray(detail.steps) ? detail.steps : []
    const steps = []
    for (let index = 0; index < Math.min(rawSteps.length, MAX_STEPS); index += 1) {
      const step = rawSteps[index]
      if (!step || typeof step !== 'object' || Array.isArray(step)) continue
      const stepTitle = safeLabel(step.title, MAX_STEP_TITLE, nextLocale) || LABELS[nextLocale].step(index)
      steps.push({ title: stepTitle, status: normalizeStatus(step.status) })
    }
    const done = Number.isSafeInteger(detail.done) && detail.done >= 0 ? detail.done : null
    const total = Number.isSafeInteger(detail.total) && detail.total > 0 ? detail.total : null
    const runChanged = !active || active.sessionID !== sessionID || active.runId !== detail.runId
    active = {
      sessionID,
      runId: detail.runId,
      locale: nextLocale,
      status: normalizeStatus(detail.status),
      title,
      steps,
      stepOverflow: Math.max(0, rawSteps.length - MAX_STEPS),
      done,
      total,
      open: runChanged ? false : active.open,
      hidden: runChanged ? false : active.hidden,
    }
    if (runChanged) noticedSignature = ''
    openError = false
    dirty = true
    reconcile()
  }

  try {
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(() => schedulePosition())
    }
  } catch {
    resizeObserver = null
  }

  window.addEventListener('scinexus-progress', onProgress)
  window.addEventListener('resize', schedulePosition, { passive: true })
  window.addEventListener('popstate', reconcile)
  window.addEventListener('hashchange', reconcile)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') reconcile()
  })
  window.setInterval(() => {
    if (active) reconcile()
  }, TICK_MS)
})()
