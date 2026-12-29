// Compact composer-adjacent context usage meter. Uses only window.__osAgents.context
// and window.__osEntry.open; CSS is injected separately by the main process.
;(() => {
  'use strict'

  const bridge = window.__osAgents
  if (!bridge || typeof bridge.context !== 'function') return
  if (window !== window.top || window.__osContextMeter) return
  window.__osContextMeter = true

  const AUTO_REFRESH_AFTER_MS = 15000
  const CHANGE_MIN_GAP_MS = 2000
  const OPEN_MIN_GAP_MS = 1000
  const MANUAL_MIN_GAP_MS = 600
  const PANEL_ID = 'os-context-meter-panel'
  const TITLE_ID = 'os-context-meter-title'
  const HIGH_USAGE_PERCENT = 85

  const explicitLanguage = window.__oseLanguage === 'zh' || window.__oseLanguage === 'en'
    ? window.__oseLanguage
    : ''
  const locale = explicitLanguage || (bridge.locale === 'en' ? 'en' : 'zh')
  const COPY = {
    zh: {
      label: '上下文',
      loading: '读取中',
      unavailable: '不可用',
      unknown: '未知',
      title: '上下文用量',
      badgePending: '等待',
      badgeError: '不可用',
      badgeUnknown: '未知',
      badgeEstimated: '估算',
      badgeReported: '已报告',
      badgeReady: '已读取',
      badgeStale: '上次结果',
      refresh: '刷新上下文用量',
      close: '关闭',
      triggerOpenHint: '点击查看上下文详情。',
      triggerPending: '上下文用量正在读取。',
      triggerUnavailable: '上下文用量暂时不可用。点击查看详情。',
      triggerUnknown: '上下文用量未知。点击查看详情。',
      usedLabel: '上次请求用量',
      tokens: 'tokens',
      percentUnknown: '—',
      basisContext: value => `占窗口 ${value}`,
      basisUnknown: '等待可用的用量与窗口',
      headroomLeft: value => `窗口余量 ${value}`,
      headroomOver: value => `已超窗口 ${value}`,
      remaining: '剩余窗口',
      usable: '可用输入预算',
      outputReserve: '输出预留',
      model: '上次实际模型',
      modelEmpty: '尚无实际模型调用',
      auto: '自动压缩',
      autoOn: '已开启',
      autoOff: '已关闭',
      autoCompactingAuto: '正在自动压缩…',
      autoCompactingManual: '正在手动压缩…',
      autoCompactingUnknown: '正在压缩…',
      autoUnknown: '未知',
      compactLine: (tokens, percent, capped) =>
        `预计触发线 ${tokens} tokens（窗口的 ${percent}%${capped ? '，受可用输入预算限制' : ''}）`,
      compactions: count => `最近 200 条消息内压缩 ${count} 次`,
      compactionsUnknown: '压缩次数未知',
      hint: '按上次实际使用的模型显示，换模型后会在发送时重新计算。用量校正或服务商提前报超限时，可能提前压缩。估算不代表账单。',
      hintAutoOff: '按上次实际使用的模型显示。自动压缩已关闭，服务商仍可能拒绝超长请求。估算不代表账单。',
      sourcePrefix: '预算来源：',
      sourceLabels: {
        manual: '手工校准',
        catalog: '模型目录',
        config: '工作区配置',
        fallback: '默认回退',
        unknown: '未知',
      },
      calibrate: '校准模型窗口',
      calibrateAria: '打开模型设置，校准上下文窗口与输出预留',
      noticePending: '正在读取当前会话的上下文用量…',
      noticeRefreshing: '正在刷新上下文用量…',
      noticeError: code => code ? `暂时无法读取上下文（${code}）。` : '暂时无法读取上下文。',
      noticeErrorStale: '刷新失败，当前显示的是本会话上次读取的结果。',
      noticeUnknown: '尚无完整的上下文记录。未提供的字段保持为未知，不会用 0 代替。',
      retry: '重试',
      calibrateUnavailable: '无法打开模型设置。',
    },
    en: {
      label: 'Context',
      loading: 'Loading',
      unavailable: 'Unavailable',
      unknown: 'Unknown',
      title: 'Context usage',
      badgePending: 'Waiting',
      badgeError: 'Unavailable',
      badgeUnknown: 'Unknown',
      badgeEstimated: 'Estimated',
      badgeReported: 'Reported',
      badgeReady: 'Loaded',
      badgeStale: 'Last result',
      refresh: 'Refresh context usage',
      close: 'Close',
      triggerOpenHint: 'Click for context details.',
      triggerPending: 'Context usage is loading.',
      triggerUnavailable: 'Context usage is temporarily unavailable. Click for details.',
      triggerUnknown: 'Context usage is unknown. Click for details.',
      usedLabel: 'Last request usage',
      tokens: 'tokens',
      percentUnknown: '—',
      basisContext: value => `of window ${value}`,
      basisUnknown: 'Waiting for usage and window',
      headroomLeft: value => `${value} left in window`,
      headroomOver: value => `${value} over window`,
      remaining: 'Window left',
      usable: 'Usable input budget',
      outputReserve: 'Output reserve',
      model: 'Last actual model',
      modelEmpty: 'No actual model call yet',
      auto: 'Auto-compaction',
      autoOn: 'On',
      autoOff: 'Off',
      autoCompactingAuto: 'Auto-compacting…',
      autoCompactingManual: 'Compacting manually…',
      autoCompactingUnknown: 'Compacting…',
      autoUnknown: 'Unknown',
      compactLine: (tokens, percent, capped) =>
        `Expected trigger ${tokens} tokens (${percent}% of window${capped ? ', capped by usable input budget' : ''})`,
      compactions: count => `Compacted ${count} time${count === 1 ? '' : 's'} within the last 200 messages`,
      compactionsUnknown: 'Compaction count unknown',
      hint: 'Shows the last model used. Switching models recalculates the budget on send. Usage corrections or provider rejections can trigger earlier compaction. Estimates are not bills.',
      hintAutoOff: 'Shows the last model used. Auto-compaction is off; the provider may reject long requests. Estimates are not bills.',
      sourcePrefix: 'Budget source: ',
      sourceLabels: {
        manual: 'Manual calibration',
        catalog: 'Model catalog',
        config: 'Workspace config',
        fallback: 'Fallback default',
        unknown: 'Unknown',
      },
      calibrate: 'Calibrate model window',
      calibrateAria: 'Open model settings to calibrate the context window and output reserve',
      noticePending: 'Reading context usage for this session…',
      noticeRefreshing: 'Refreshing context usage…',
      noticeError: code => code ? `Context usage is temporarily unavailable (${code}).` : 'Context usage is temporarily unavailable.',
      noticeErrorStale: 'Refresh failed. Showing the last result read for this session.',
      noticeUnknown: 'No complete context record yet. Missing fields stay unknown and are never shown as zero.',
      retry: 'Retry',
      calibrateUnavailable: 'Could not open model settings.',
    },
  }[locale]

  const numberFormat = new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'zh-CN', {
    maximumFractionDigits: 0,
  })

  let root = null
  let refs = null
  let mounted = false
  let panelOpen = false
  let activeSessionID = null
  let phase = 'idle'
  let data = null
  let errorCode = ''
  let actionError = ''
  let stale = false
  let refreshing = false
  let calibrationPending = false
  let lastRequestedAt = 0
  let lastSettledAt = 0
  let fetchSequence = 0
  let changeVersion = 0
  let inFlight = null
  let trailingTimer = 0
  let trailingDue = 0
  let trailingReason = ''
  let reconcileQueued = false

  function setText(element, value) {
    const next = value == null ? '' : String(value)
    if (element.textContent !== next) element.textContent = next
  }

  function setAttr(element, name, value) {
    if (value == null) {
      if (element.hasAttribute(name)) element.removeAttribute(name)
      return
    }
    const next = String(value)
    if (element.getAttribute(name) !== next) element.setAttribute(name, next)
  }

  function setHidden(element, hidden) {
    if (element.hidden !== hidden) element.hidden = hidden
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value))
  }

  function nonEmpty(value) {
    return typeof value === 'string' ? value.trim() : ''
  }

  function finiteNumber(value, options = {}) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null
    if (options.positive && value <= 0) return null
    if (!options.positive && value < 0) return null
    return value
  }

  function formatTokens(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return COPY.percentUnknown
    return numberFormat.format(Math.max(0, Math.round(value)))
  }

  function readSessionID() {
    let pathname = ''
    try {
      pathname = typeof window.location.pathname === 'string' ? window.location.pathname : ''
    } catch {
      return null
    }
    const match = /\/session\/([^/?#]+)\/?$/.exec(pathname)
    if (!match) return null
    let id = match[1]
    try {
      id = decodeURIComponent(id)
    } catch {
      // Keep the encoded segment when it is not valid percent encoding.
    }
    return id && id !== 'new' ? id : null
  }

  function normalizeResult(result) {
    if (!result || typeof result !== 'object' || result.ok !== true) {
      return { ok: false, code: nonEmpty(result && result.code) }
    }
    const rawSource = nonEmpty(result.source).toLowerCase()
    return {
      ok: true,
      model: nonEmpty(result.model),
      provider: nonEmpty(result.provider),
      used: finiteNumber(result.used),
      context: finiteNumber(result.context, { positive: true }),
      usable: finiteNumber(result.usable, { positive: true }),
      output: finiteNumber(result.output),
      trigger: finiteNumber(result.trigger, { positive: true }),
      auto: typeof result.auto === 'boolean' ? result.auto : null,
      compacting: typeof result.compacting === 'boolean' ? result.compacting : null,
      compactions: finiteNumber(result.compactions) === null ? null : Math.floor(finiteNumber(result.compactions)),
      source: rawSource,
      estimated: typeof result.estimated === 'boolean' ? result.estimated : null,
    }
  }

  function hasSignal(record) {
    if (!record || !record.ok) return false
    return Boolean(
      record.model ||
      record.provider ||
      record.used !== null ||
      record.context !== null ||
      record.usable !== null ||
      record.output !== null ||
      record.trigger !== null ||
      record.auto !== null ||
      record.compacting !== null ||
      record.compactions !== null
    )
  }

  function buildUI() {
    if (root) return
    root = document.createElement('div')
    root.className = 'os-context-meter'
    root.setAttribute('data-os-context-meter', '')
    root.setAttribute('lang', locale === 'zh' ? 'zh-CN' : 'en')
    root.setAttribute('translate', 'no')
    root.setAttribute('data-no-translate', '')
    root.dataset.state = 'pending'
    root.dataset.level = 'unknown'
    root.dataset.open = 'false'
    root.innerHTML = `
      <button class="os-context-meter__trigger" type="button" data-os-context-trigger
        aria-haspopup="dialog" aria-expanded="false" aria-controls="${PANEL_ID}">
        <svg class="os-context-meter__ring" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <circle class="os-context-meter__ring-track" cx="10" cy="10" r="7.5" pathLength="100"></circle>
          <circle class="os-context-meter__ring-value" data-os-context-ring cx="10" cy="10" r="7.5" pathLength="100"></circle>
        </svg>
        <span class="os-context-meter__trigger-label" data-os-context-trigger-label></span>
        <span class="os-context-meter__trigger-value" data-os-context-trigger-value></span>
        <svg class="os-context-meter__chevron" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
          <path d="M2.5 4.5 6 8l3.5-3.5"></path>
        </svg>
      </button>
      <section class="os-context-meter__panel" id="${PANEL_ID}" role="dialog" aria-modal="false"
        aria-labelledby="${TITLE_ID}" data-os-context-panel hidden>
        <header class="os-context-meter__header">
          <div class="os-context-meter__heading">
            <h2 class="os-context-meter__title" id="${TITLE_ID}" data-os-context-title></h2>
            <span class="os-context-meter__badge" data-os-context-badge data-tone="neutral"></span>
          </div>
          <div class="os-context-meter__header-actions">
            <button type="button" class="os-context-meter__icon-button" data-os-context-refresh>
              <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <path d="M13.25 8a5.25 5.25 0 1 1-1.55-3.72M13.5 2.5v2.75h-2.75"></path>
              </svg>
            </button>
            <button type="button" class="os-context-meter__icon-button" data-os-context-close>
              <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <path d="M4 4l8 8M12 4l-8 8"></path>
              </svg>
            </button>
          </div>
        </header>
        <div class="os-context-meter__notice" data-os-context-notice role="status" hidden>
          <span class="os-context-meter__notice-text" data-os-context-notice-text></span>
          <button type="button" class="os-context-meter__retry" data-os-context-retry hidden></button>
        </div>
        <div class="os-context-meter__usage">
          <div class="os-context-meter__usage-head">
            <div class="os-context-meter__used-wrap">
              <span class="os-context-meter__unit" data-os-context-used-label></span>
              <span class="os-context-meter__used" data-os-context-used></span>
              <span class="os-context-meter__unit" data-os-context-tokens></span>
            </div>
            <strong class="os-context-meter__percent" data-os-context-percent></strong>
          </div>
          <div class="os-context-meter__bar" data-os-context-progress role="progressbar"
            aria-valuemin="0" aria-valuemax="100">
            <span class="os-context-meter__bar-fill" data-os-context-bar></span>
          </div>
          <div class="os-context-meter__caption">
            <span class="os-context-meter__basis" data-os-context-basis></span>
            <span class="os-context-meter__headroom" data-os-context-headroom hidden></span>
          </div>
        </div>
        <dl class="os-context-meter__facts">
          <div class="os-context-meter__fact">
            <dt data-os-context-remaining-label></dt>
            <dd data-os-context-remaining></dd>
          </div>
          <div class="os-context-meter__fact">
            <dt data-os-context-usable-label></dt>
            <dd data-os-context-usable></dd>
          </div>
          <div class="os-context-meter__fact">
            <dt data-os-context-output-label></dt>
            <dd data-os-context-output></dd>
          </div>
        </dl>
        <dl class="os-context-meter__rows">
          <div class="os-context-meter__row">
            <dt class="os-context-meter__row-label" data-os-context-model-label></dt>
            <dd class="os-context-meter__row-content">
              <span class="os-context-meter__row-value" data-os-context-model></span>
              <span class="os-context-meter__row-note" data-os-context-provider hidden></span>
            </dd>
          </div>
          <div class="os-context-meter__row">
            <dt class="os-context-meter__row-label" data-os-context-auto-label></dt>
            <dd class="os-context-meter__row-content">
              <span class="os-context-meter__row-value" data-os-context-auto></span>
              <span class="os-context-meter__row-note" data-os-context-compact-line hidden></span>
              <span class="os-context-meter__row-note" data-os-context-compactions></span>
            </dd>
          </div>
        </dl>
        <p class="os-context-meter__hint" data-os-context-hint></p>
        <p class="os-context-meter__source" data-os-context-source hidden></p>
        <div class="os-context-meter__actions">
          <button type="button" class="os-context-meter__calibrate" data-os-context-calibrate>
            <svg class="os-context-meter__calibrate-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6"></path>
              <circle cx="10" cy="4.5" r="1.5"></circle>
              <circle cx="6" cy="11.5" r="1.5"></circle>
            </svg>
            <span class="os-context-meter__calibrate-label" data-os-context-calibrate-label></span>
            <svg class="os-context-meter__calibrate-arrow" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5"></path>
            </svg>
          </button>
        </div>
        <p class="os-context-meter__action-error" data-os-context-action-error role="alert" hidden></p>
      </section>
    `
    const find = selector => root.querySelector(selector)
    refs = {
      trigger: find('[data-os-context-trigger]'),
      triggerLabel: find('[data-os-context-trigger-label]'),
      triggerValue: find('[data-os-context-trigger-value]'),
      ring: find('[data-os-context-ring]'),
      panel: find('[data-os-context-panel]'),
      title: find('[data-os-context-title]'),
      badge: find('[data-os-context-badge]'),
      refresh: find('[data-os-context-refresh]'),
      close: find('[data-os-context-close]'),
      notice: find('[data-os-context-notice]'),
      noticeText: find('[data-os-context-notice-text]'),
      retry: find('[data-os-context-retry]'),
      usedLabel: find('[data-os-context-used-label]'),
      used: find('[data-os-context-used]'),
      tokens: find('[data-os-context-tokens]'),
      percent: find('[data-os-context-percent]'),
      progress: find('[data-os-context-progress]'),
      bar: find('[data-os-context-bar]'),
      basis: find('[data-os-context-basis]'),
      headroom: find('[data-os-context-headroom]'),
      remainingLabel: find('[data-os-context-remaining-label]'),
      remaining: find('[data-os-context-remaining]'),
      usableLabel: find('[data-os-context-usable-label]'),
      usable: find('[data-os-context-usable]'),
      outputLabel: find('[data-os-context-output-label]'),
      output: find('[data-os-context-output]'),
      modelLabel: find('[data-os-context-model-label]'),
      model: find('[data-os-context-model]'),
      provider: find('[data-os-context-provider]'),
      autoLabel: find('[data-os-context-auto-label]'),
      auto: find('[data-os-context-auto]'),
      compactLine: find('[data-os-context-compact-line]'),
      compactions: find('[data-os-context-compactions]'),
      hint: find('[data-os-context-hint]'),
      source: find('[data-os-context-source]'),
      calibrate: find('[data-os-context-calibrate]'),
      calibrateLabel: find('[data-os-context-calibrate-label]'),
      actionError: find('[data-os-context-action-error]'),
    }
    refs.triggerLabel.textContent = COPY.label
    refs.title.textContent = COPY.title
    refs.usedLabel.textContent = COPY.usedLabel
    refs.tokens.textContent = COPY.tokens
    refs.remainingLabel.textContent = COPY.remaining
    refs.usableLabel.textContent = COPY.usable
    refs.outputLabel.textContent = COPY.outputReserve
    refs.modelLabel.textContent = COPY.model
    refs.autoLabel.textContent = COPY.auto
    refs.hint.textContent = COPY.hint
    refs.calibrateLabel.textContent = COPY.calibrate
    refs.retry.textContent = COPY.retry
    setAttr(refs.refresh, 'aria-label', COPY.refresh)
    setAttr(refs.refresh, 'title', COPY.refresh)
    setAttr(refs.close, 'aria-label', COPY.close)
    setAttr(refs.close, 'title', COPY.close)
    setAttr(refs.calibrate, 'aria-label', COPY.calibrateAria)

    refs.trigger.addEventListener('click', togglePanel)
    refs.close.addEventListener('click', () => closePanel(true))
    refs.refresh.addEventListener('click', () => { void loadContext('manual') })
    refs.retry.addEventListener('click', () => { void loadContext('manual') })
    refs.calibrate.addEventListener('click', () => { void openCalibration() })
  }

  function computeView() {
    const record = data
    const used = record ? record.used : null
    const context = record ? record.context : null
    const usable = record ? record.usable : null
    const output = record ? record.output : null
    const basis = context !== null ? { key: 'context', value: context } : null
    const percent = used !== null && basis ? (used / basis.value) * 100 : null
    const visual = percent === null ? 0 : clamp(percent, 0, 100)
    const level = percent === null
      ? 'unknown'
      : percent >= 100
        ? 'full'
        : percent >= HIGH_USAGE_PERCENT
          ? 'high'
          : 'normal'
    const remaining = context !== null && used !== null ? Math.max(0, context - used) : null
    const headroom = used !== null && basis ? basis.value - used : null
    const trigger = record && record.auto !== false ? record.trigger : null
    const triggerPercent = trigger !== null && context !== null && context > 0
      ? (trigger / context) * 100
      : null
    const windowTrigger = context !== null ? Math.floor(context * 0.9) : null
    const triggerCapped = trigger !== null && usable !== null && windowTrigger !== null && usable < windowTrigger
    return {
      record,
      used,
      context,
      usable,
      output,
      basis,
      percent,
      visual,
      level,
      remaining,
      headroom,
      trigger,
      triggerPercent,
      triggerCapped,
    }
  }

  function autoState(record) {
    if (!record) return { key: 'unknown', text: COPY.autoUnknown }
    if (record.compacting === true) {
      if (record.auto === true) return { key: 'compacting-auto', text: COPY.autoCompactingAuto }
      if (record.auto === false) return { key: 'compacting-manual', text: COPY.autoCompactingManual }
      return { key: 'compacting-unknown', text: COPY.autoCompactingUnknown }
    }
    if (record.auto === true) return { key: 'on', text: COPY.autoOn }
    if (record.auto === false) return { key: 'off', text: COPY.autoOff }
    return { key: 'unknown', text: COPY.autoUnknown }
  }

  function render() {
    if (!refs) return
    const view = computeView()
    const record = view.record
    const hasData = Boolean(record)
    const state = phase
    const level = state === 'ready' && view.percent !== null ? view.level : 'unknown'
    root.dataset.state = state
    root.dataset.level = level
    root.dataset.stale = stale && hasData ? 'true' : 'false'
    root.dataset.refreshing = refreshing ? 'true' : 'false'
    root.dataset.estimated = record && record.estimated === true ? 'true' : 'false'
    root.dataset.auto = record && record.auto === true ? 'on' : record && record.auto === false ? 'off' : 'unknown'
    root.dataset.compacting = record && record.compacting === true
      ? 'true'
      : record && record.compacting === false
        ? 'false'
        : 'unknown'
    root.dataset.open = panelOpen ? 'true' : 'false'

    const formattedUsed = hasData && view.used !== null ? formatTokens(view.used) : COPY.percentUnknown
    const percentText = hasData && view.percent !== null ? `${Math.round(view.percent)}%` : COPY.percentUnknown
    setText(refs.used, formattedUsed)
    setText(refs.percent, percentText)

    if (state === 'ready' && view.percent !== null) {
      refs.ring.style.strokeDashoffset = String(100 - view.visual)
    } else {
      refs.ring.style.strokeDashoffset = '0'
    }

    if (hasData && view.percent !== null) {
      refs.bar.style.width = `${view.visual}%`
      setAttr(refs.progress, 'aria-valuenow', Math.round(view.visual))
      setAttr(refs.progress, 'aria-valuetext', percentText)
    } else {
      refs.bar.style.width = '0%'
      setAttr(refs.progress, 'aria-valuenow', null)
      setAttr(refs.progress, 'aria-valuetext', COPY.unknown)
    }

    let basisText = COPY.basisUnknown
    if (hasData && view.basis) {
      basisText = COPY.basisContext(formatTokens(view.basis.value))
    }
    setText(refs.basis, basisText)
    if (hasData && view.headroom !== null) {
      setHidden(refs.headroom, false)
      setText(
        refs.headroom,
        view.headroom >= 0 ? COPY.headroomLeft(formatTokens(view.headroom)) : COPY.headroomOver(formatTokens(-view.headroom)),
      )
    } else {
      setHidden(refs.headroom, true)
      setText(refs.headroom, '')
    }

    setText(refs.remaining, hasData && view.remaining !== null ? formatTokens(view.remaining) : COPY.percentUnknown)
    setText(refs.usable, hasData && view.usable !== null ? formatTokens(view.usable) : COPY.percentUnknown)
    setText(refs.output, hasData && view.output !== null ? formatTokens(view.output) : COPY.percentUnknown)

    if (hasData && record.model) {
      setText(refs.model, record.model)
      setAttr(refs.model, 'title', record.model)
    } else {
      setText(refs.model, COPY.modelEmpty)
      setAttr(refs.model, 'title', null)
    }
    if (hasData && record.provider) {
      setText(refs.provider, record.provider)
      setHidden(refs.provider, false)
    } else {
      setText(refs.provider, '')
      setHidden(refs.provider, true)
    }

    const automatic = autoState(hasData ? record : null)
    setText(refs.auto, automatic.text)
    root.dataset.autoState = automatic.key
    if (hasData && view.trigger !== null && view.triggerPercent !== null) {
      setHidden(refs.compactLine, false)
      setText(
        refs.compactLine,
        COPY.compactLine(formatTokens(view.trigger), Math.round(view.triggerPercent), view.triggerCapped),
      )
    } else {
      setHidden(refs.compactLine, true)
      setText(refs.compactLine, '')
    }
    if (hasData && record.compactions !== null) setText(refs.compactions, COPY.compactions(record.compactions))
    else setText(refs.compactions, COPY.compactionsUnknown)
    setText(refs.hint, hasData && record.auto === false ? COPY.hintAutoOff : COPY.hint)

    if (hasData && record.source) {
      setHidden(refs.source, false)
      const sourceLabel = COPY.sourceLabels[record.source] || record.source
      setText(refs.source, `${COPY.sourcePrefix}${sourceLabel}`)
    } else {
      setHidden(refs.source, true)
      setText(refs.source, '')
    }

    let badgeText = COPY.badgeReady
    let badgeTone = 'neutral'
    if (state === 'pending') {
      badgeText = COPY.badgePending
      badgeTone = 'accent'
    } else if (state === 'error') {
      badgeText = hasData && stale ? COPY.badgeStale : COPY.badgeError
      badgeTone = hasData && stale ? 'warning' : 'danger'
    } else if (state === 'unknown') {
      badgeText = COPY.badgeUnknown
    } else if (record && record.estimated === true) {
      badgeText = COPY.badgeEstimated
      badgeTone = 'accent'
    } else if (record && record.estimated === false) {
      badgeText = COPY.badgeReported
    }
    setText(refs.badge, badgeText)
    setAttr(refs.badge, 'data-tone', badgeTone)

    let noticeText = ''
    let noticeTone = 'neutral'
    let showNotice = false
    let showRetry = false
    if (state === 'pending' && !hasData) {
      noticeText = COPY.noticePending
      noticeTone = 'pending'
      showNotice = true
    } else if (state === 'error' && !refreshing) {
      noticeText = hasData && stale ? COPY.noticeErrorStale : COPY.noticeError(errorCode)
      noticeTone = hasData && stale ? 'warning' : 'danger'
      showNotice = true
      showRetry = true
    } else if (refreshing) {
      noticeText = COPY.noticeRefreshing
      noticeTone = 'pending'
      showNotice = true
    } else if (state === 'unknown') {
      noticeText = COPY.noticeUnknown
      noticeTone = 'neutral'
      showNotice = true
    }
    setHidden(refs.notice, !showNotice)
    setText(refs.noticeText, noticeText)
    setAttr(refs.notice, 'data-tone', noticeTone)
    setHidden(refs.retry, !showRetry)

    setAttr(refs.refresh, 'disabled', refreshing ? '' : null)
    setAttr(refs.refresh, 'aria-busy', refreshing ? 'true' : null)
    setAttr(refs.calibrate, 'disabled', calibrationPending ? '' : null)
    setAttr(refs.calibrate, 'aria-busy', calibrationPending ? 'true' : null)
    setHidden(refs.actionError, !actionError)
    setText(refs.actionError, actionError)

    let triggerValue = COPY.unknown
    let triggerAria = COPY.triggerUnknown
    if (state === 'pending' && !hasData) {
      triggerValue = COPY.loading
      triggerAria = COPY.triggerPending
    } else if (state === 'error' && !hasData) {
      triggerValue = COPY.unavailable
      triggerAria = COPY.triggerUnavailable
    } else if (hasData && view.percent !== null) {
      triggerValue = percentText
      const usedText = view.used !== null ? ` ${COPY.usedLabel} ${formatTokens(view.used)}` : ''
      const comma = locale === 'zh' ? '，' : ', '
      const fullStop = locale === 'zh' ? '。' : '. '
      triggerAria = `${[COPY.title, percentText, basisText, usedText.trim()].filter(Boolean).join(comma)}${fullStop}${COPY.triggerOpenHint}`
      if (state === 'error' && stale) {
        const staleLabel = locale === 'zh' ? `（${COPY.badgeStale}）` : ` (${COPY.badgeStale})`
        triggerAria = `${COPY.title}${staleLabel}${percentText}${fullStop}${COPY.triggerOpenHint}`
      }
    } else if (hasData) {
      triggerValue = COPY.unknown
      triggerAria = COPY.triggerUnknown
    }
    setText(refs.triggerValue, triggerValue)
    setAttr(refs.trigger, 'aria-label', triggerAria)
    setAttr(refs.trigger, 'aria-expanded', panelOpen ? 'true' : 'false')
    setAttr(refs.trigger, 'aria-busy', refreshing ? 'true' : null)
  }

  function fitPanel() {
    if (!refs || !panelOpen) return
    const rect = refs.trigger.getBoundingClientRect()
    const available = clamp(Math.floor(rect.top - 20), 160, 560)
    refs.panel.style.maxHeight = `${available}px`
  }

  function openPanel() {
    buildUI()
    if (panelOpen) return
    panelOpen = true
    refs.panel.hidden = false
    setAttr(refs.trigger, 'aria-expanded', 'true')
    root.dataset.open = 'true'
    fitPanel()
    if (shouldRefreshOnOpen()) void loadContext('open')
    render()
  }

  function closePanel(returnFocus) {
    if (!panelOpen) return
    panelOpen = false
    if (refs) {
      refs.panel.hidden = true
      setAttr(refs.trigger, 'aria-expanded', 'false')
      root.dataset.open = 'false'
      if (returnFocus && refs.trigger.isConnected) refs.trigger.focus({ preventScroll: true })
    }
  }

  function togglePanel() {
    if (panelOpen) closePanel(false)
    else openPanel()
  }

  function shouldRefreshOnOpen() {
    if (!activeSessionID || inFlight) return false
    if (phase === 'pending' && !data) return false
    const now = Date.now()
    if (stale || phase === 'error' || phase === 'unknown') return now - lastRequestedAt >= OPEN_MIN_GAP_MS
    return lastSettledAt === 0 || now - lastSettledAt >= AUTO_REFRESH_AFTER_MS
  }

  async function openCalibration() {
    if (calibrationPending) return
    const entry = window.__osEntry
    if (!entry || typeof entry.open !== 'function') {
      actionError = COPY.calibrateUnavailable
      render()
      return
    }
    calibrationPending = true
    actionError = ''
    render()
    try {
      const result = await entry.open('models')
      const failed = result === false || (result && typeof result === 'object' && result.ok === false)
      if (failed) actionError = COPY.calibrateUnavailable
      else closePanel(false)
    } catch {
      actionError = COPY.calibrateUnavailable
    } finally {
      calibrationPending = false
      render()
    }
  }

  function clearTrailing() {
    if (trailingTimer) {
      window.clearTimeout(trailingTimer)
      trailingTimer = 0
    }
    trailingDue = 0
    trailingReason = ''
  }

  function scheduleTrailing(delay, reason) {
    if (!activeSessionID) return
    const wait = Math.max(50, Math.round(delay))
    const due = Date.now() + wait
    if (trailingTimer) {
      if (due >= trailingDue) return
      window.clearTimeout(trailingTimer)
    }
    trailingDue = due
    trailingReason = reason
    trailingTimer = window.setTimeout(() => {
      trailingTimer = 0
      trailingDue = 0
      const nextReason = trailingReason || 'onchange'
      trailingReason = ''
      if (!activeSessionID || document.visibilityState === 'hidden') return
      void loadContext(nextReason)
    }, wait)
  }

  function loadContext(reason = 'auto') {
    const sessionID = activeSessionID
    if (!sessionID || !mounted) return Promise.resolve()
    if (inFlight && inFlight.sessionID === sessionID) return inFlight.promise

    const now = Date.now()
    const minGap = reason === 'initial'
      ? 0
      : reason === 'manual'
        ? MANUAL_MIN_GAP_MS
        : reason === 'open'
          ? OPEN_MIN_GAP_MS
          : CHANGE_MIN_GAP_MS
    if (now - lastRequestedAt < minGap) {
      if (reason === 'onchange' || reason === 'manual') {
        scheduleTrailing(minGap - (now - lastRequestedAt), reason)
      }
      return Promise.resolve()
    }

    lastRequestedAt = now
    actionError = ''
    const seq = ++fetchSequence
    const versionAtStart = changeVersion
    const request = { sessionID, seq, promise: null }
    inFlight = request
    if (data) {
      refreshing = true
    } else {
      phase = 'pending'
      stale = false
    }
    render()

    request.promise = (async () => {
      let raw
      let failed = false
      try {
        raw = await bridge.context(sessionID)
      } catch {
        failed = true
      }
      if (inFlight === request) inFlight = null
      if (activeSessionID !== sessionID || seq !== fetchSequence) return

      refreshing = false
      lastSettledAt = Date.now()
      if (failed || !raw || typeof raw !== 'object') {
        errorCode = raw && typeof raw === 'object' ? nonEmpty(raw.code) : ''
        if (data) stale = true
        else data = null
        phase = 'error'
        render()
        return
      }

      const next = normalizeResult(raw)
      if (!next.ok) {
        errorCode = next.code || ''
        if (data) stale = true
        else data = null
        phase = 'error'
        render()
        return
      }

      data = next
      errorCode = ''
      stale = false
      phase = hasSignal(next) ? 'ready' : 'unknown'
      render()
      if (changeVersion !== versionAtStart) {
        stale = true
        scheduleTrailing(CHANGE_MIN_GAP_MS, 'onchange')
      }
    })()
    return request.promise
  }

  function maybeRefresh(reason) {
    if (!activeSessionID || !mounted || document.visibilityState === 'hidden') return
    if (phase === 'pending' && !data) return
    const age = lastSettledAt ? Date.now() - lastSettledAt : Number.POSITIVE_INFINITY
    if (stale || age >= AUTO_REFRESH_AFTER_MS) void loadContext(reason)
  }

  function handleChange() {
    changeVersion += 1
    if (!activeSessionID) return
    stale = true
    if (!mounted || document.visibilityState === 'hidden' || inFlight) return
    const now = Date.now()
    const gap = lastRequestedAt ? Math.max(0, CHANGE_MIN_GAP_MS - (now - lastRequestedAt)) : CHANGE_MIN_GAP_MS
    if (gap <= 0) void loadContext('onchange')
    else scheduleTrailing(Math.max(50, gap), 'onchange')
  }

  function resetForSession(sessionID) {
    clearTrailing()
    closePanel(false)
    activeSessionID = sessionID
    fetchSequence += 1
    inFlight = null
    phase = sessionID ? 'pending' : 'idle'
    data = null
    errorCode = ''
    actionError = ''
    stale = false
    refreshing = false
    calibrationPending = false
    lastRequestedAt = 0
    lastSettledAt = 0
    changeVersion = 0
  }

  function resolveMountPoint() {
    const docks = document.querySelectorAll('.session-prompt-dock__inner')
    for (const inner of docks) {
      if (inner.closest('[hidden]')) continue
      const composer = inner.querySelector('form.workspace-composer')
      if (composer) {
        let top = composer
        while (top.parentElement && top.parentElement !== inner) top = top.parentElement
        if (top.parentElement === inner) return { host: inner, before: top }
      }
      if (inner.querySelector('.session-worker-readonly')) {
        const before = Array.from(inner.children).find(child => child !== root) || null
        return { host: inner, before }
      }
    }
    return null
  }

  function detach() {
    if (root && root.parentElement) root.remove()
    mounted = false
  }

  function reconcile() {
    if (!document.documentElement || !document.body) return
    const nextSessionID = readSessionID()
    if (nextSessionID !== activeSessionID) resetForSession(nextSessionID)
    if (!activeSessionID) {
      detach()
      return
    }

    buildUI()
    const mount = resolveMountPoint()
    if (!mount) {
      detach()
      render()
      return
    }
    mounted = true
    const placed = root.parentElement === mount.host &&
      (mount.before ? root.nextElementSibling === mount.before : mount.host.lastElementChild === root)
    if (!placed) mount.host.insertBefore(root, mount.before || null)
    render()
    if (lastRequestedAt === 0 && !inFlight) void loadContext('initial')
  }

  function scheduleReconcile() {
    if (reconcileQueued) return
    reconcileQueued = true
    Promise.resolve().then(() => {
      reconcileQueued = false
      reconcile()
    })
  }

  function mutationNeedsReconcile(records) {
    if (!root || !root.isConnected) return true
    if (readSessionID() !== activeSessionID) return true
    for (const record of records) {
      const target = record.target && record.target.nodeType === 1
        ? record.target
        : record.target && record.target.parentElement
      if (!target) return true
      if (root.contains(target)) continue
      if (target.closest && target.closest('form.workspace-composer')) continue
      return true
    }
    return false
  }

  try {
    if (typeof bridge.onChange === 'function') bridge.onChange(handleChange)
  } catch {
    // An unavailable listener must not prevent the read-only meter from working.
  }

  if (typeof MutationObserver === 'function') {
    new MutationObserver(records => {
      if (mutationNeedsReconcile(records)) scheduleReconcile()
    }).observe(document.documentElement, { childList: true, subtree: true })
  }

  document.addEventListener('pointerdown', event => {
    if (!panelOpen) return
    const target = event.target
    if (target instanceof Node && root && root.contains(target)) return
    closePanel(false)
  }, true)
  document.addEventListener('focusin', event => {
    if (!panelOpen) return
    const target = event.target
    if (target instanceof Node && root && root.contains(target)) return
    closePanel(false)
  })
  document.addEventListener('keydown', event => {
    if (!panelOpen || event.key !== 'Escape' || event.isComposing) return
    const active = document.activeElement
    const inside = Boolean(active && root && root.contains(active))
    closePanel(inside)
    if (inside) {
      event.preventDefault()
      event.stopPropagation()
    }
  })

  window.addEventListener('popstate', scheduleReconcile)
  window.addEventListener('hashchange', scheduleReconcile)
  window.addEventListener('resize', fitPanel, { passive: true })
  window.addEventListener('focus', () => maybeRefresh('focus'), { passive: true })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') maybeRefresh('visibility')
  })

  reconcile()
})()
