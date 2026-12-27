// Workspace entry card, sidebar shortcut and upstream account/wallet hiding.
// Interacts only through window.__osEntry v1; CSS is injected by the main process.
;(() => {
  'use strict'

  const bridge = window.__osEntry
  if (!bridge || bridge.version !== 1 ||
      typeof bridge.state !== 'function' ||
      typeof bridge.open !== 'function' ||
      typeof bridge.onChange !== 'function') return
  if (window !== window.top || window.__osEntryCard) return
  window.__osEntryCard = true

  const UI_ATTR = 'data-os-entry'
  const HIDDEN_ATTR = 'data-os-entry-hidden'
  const UPSTREAM_ROOT_ATTR = 'data-os-entry-upstream-enabled'
  const WIDE_MIN_WINDOW = 1100
  const CARD_MIN_WIDTH = 132
  const CARD_MAX_WIDTH = 176
  const CARD_GUTTER_MIN = CARD_MIN_WIDTH + 16
  const CARD_EDGE = 8
  const CARD_CONTENT_GAP = 8
  const SYNC_DELAY_MS = 16
  const MODEL_HINT_ATTR = 'data-os-entry-model-hint'
  const MODEL_ZERO_ATTR = 'data-os-entry-no-model'
  const MODEL_POPOVER_SELECTOR = '[data-model-settings-popover][data-model-popover-kind="model"]'
  const MODEL_OPTION_SELECTOR = [
    '[data-model-choice]:not([data-model-unavailable])',
    '.model-settings-models [role="radio"]:not([data-model-unavailable])',
    '.model-settings-catalog [role="radio"]:not([data-model-unavailable])',
  ].join(',')
  const MODEL_HINT_RELEVANT_SELECTOR = [
    MODEL_POPOVER_SELECTOR,
    '.model-settings-models',
    '.workspace-composer__setup',
    '.model-settings-more',
    '.model-settings-manage',
    '[data-model-choice]',
    '[data-model-unavailable]',
  ].join(',')

  const BRAND_SVG = __SCI_WORKSPACE_LOGO__
  const MARK_SVG = BRAND_SVG

  const explicitLanguage = window.__oseLanguage === 'zh' || window.__oseLanguage === 'en'
    ? window.__oseLanguage
    : ''
  const language = explicitLanguage || (bridge.locale === 'en' ? 'en' : 'zh')
  const noModelLabel = language === 'en' ? 'No model connected' : '还没接入模型'
  const connectLabel = language === 'en' ? 'Connect a model' : '去接入模型'

  const COPY = {
    zh: {
      incompleteTitle: '新手教程 · 设置',
      incompleteSubtitle: '第一次用？从这里接入模型、了解功能',
      start: '开始 →',
      completeTitle: '教程与设置',
      completeSubtitle: '模型 · 协作 · 工具 · 技能',
      noModel: '还没有接入模型，点这里接入',
      sidebar: '教程与设置',
      lab: '科研工作台',
    },
    en: {
      incompleteTitle: 'Tutorial · Setup',
      incompleteSubtitle: 'New here? Connect a model and learn the basics',
      start: 'Start →',
      completeTitle: 'Tutorial & settings',
      completeSubtitle: 'Models · Multi-agent · Tools · Skills',
      noModel: 'No model connected yet — connect one',
      sidebar: 'Tutorial & settings',
      lab: 'Research workbench',
    },
  }[language]

  const HOME_SELECTOR = '.science-home'
  const SIDEBAR_SELECTOR = '#session-sidebar.session-sidebar, .session-sidebar'
  const SIDEBAR_TOP_SELECTOR = '.session-sidebar__top'
  const HIDE_STATIC_SELECTOR = [
    '.settings-preferences-panel--ace',
    '.settings-account-card',
    '.usage-empty button',
    '.models-routing__wallet',
    '[data-model-reload]',
    '.desktop-onboarding__card[data-step="account"]',
    '.desktop-onboarding__card[data-step="ace"]',
  ].join(',')
  const HIDE_RELEVANT_SELECTOR = [
    '.settings-dialog',
    '.settings-nav',
    '.settings-nav__item',
    '.settings-nav__footer',
    '.settings-preferences-panel--ace',
    '.settings-account-card',
    '.settings-usage',
    '.usage-empty',
    '.models-routing__wallet',
    '[data-model-reload]',
    '.desktop-onboarding',
    '.desktop-onboarding__card',
  ].join(',')
  const BASE_RELEVANT_SELECTOR = [
    '.science-home',
    '.science-home__bar',
    '.science-home__bar-actions',
    '.science-home__main',
    '.science-home__content',
    '#session-sidebar',
    '.session-sidebar',
    '.session-sidebar__top',
  ].join(',')

  let snapshot = { tutorialDone: false, hasModel: true, upstreamServices: false }
  let stateRequest = 0
  let syncQueued = false
  let syncTimer = 0
  let svgSequence = 0
  let opening = false
  let openingTimer = 0
  let resizeObserver = null
  let resizeMain = null
  let resizeContent = null
  const hiddenNodes = new Set()
  const ignoredHintRemovals = new WeakSet()
  let modelHintQueued = false

  function setAttr(element, name, value) {
    if (element.getAttribute(name) !== value) element.setAttribute(name, value)
  }

  function setText(element, value) {
    if (element.textContent !== value) element.textContent = value
  }

  function setStyle(element, name, value) {
    if (element.style[name] !== value) element.style[name] = value
  }

  function openPage(page) {
    if (opening) return
    opening = true
    window.clearTimeout(openingTimer)
    openingTimer = window.setTimeout(() => { opening = false }, 900)
    try {
      const result = bridge.open(page)
      if (result && typeof result.then === 'function') {
        result.then(() => {}, () => {}).finally(() => {
          window.clearTimeout(openingTimer)
          opening = false
        })
      } else {
        window.clearTimeout(openingTimer)
        opening = false
      }
    } catch {
      window.clearTimeout(openingTimer)
      opening = false
    }
  }

  function isRendered(element, boundary) {
    if (!element || !element.isConnected || element.hidden) return false
    let node = element
    while (node && node.nodeType === 1) {
      if (node.hidden) return false
      try {
        const style = window.getComputedStyle(node)
        if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false
      } catch {}
      if (node === boundary || node === document.documentElement) break
      node = node.parentElement
    }
    return true
  }

  function hasRealModelOptions(popover) {
    if (!popover) return false
    for (const option of popover.querySelectorAll(MODEL_OPTION_SELECTOR)) {
      if (isRendered(option, popover)) return true
    }
    return false
  }

  function popoverZeroModel(popover) {
    const marker = popover.querySelector('.model-settings-models')?.getAttribute('data-ose-connected')
    if (marker === 'yes') return false
    if (marker === 'no') return true
    if (hasRealModelOptions(popover)) return false
    return snapshot.hasModel === false && Boolean(document.querySelector('.workspace-composer__setup'))
  }

  function globalZeroModel(popovers) {
    if (popovers.length) {
      if (popovers.some(popover =>
        popover.querySelector('.model-settings-models')?.getAttribute('data-ose-connected') === 'yes')) return false
      return popovers.some(popoverZeroModel)
    }
    return snapshot.hasModel === false
  }

  function createModelHint(kind) {
    const hint = document.createElement('button')
    hint.type = 'button'
    hint.className = 'os-entry-model-hint'
    hint.setAttribute(MODEL_HINT_ATTR, kind)
    hint.setAttribute('data-no-translate', '')
    hint.setAttribute('translate', 'no')
    hint.setAttribute('lang', language === 'en' ? 'en' : 'zh-CN')
    const text = document.createElement('span')
    text.className = 'os-entry-model-hint-text'
    const action = document.createElement('span')
    action.className = 'os-entry-model-link'
    action.textContent = connectLabel
    text.append(noModelLabel + ' · ', action)
    hint.append(text)
    hint.addEventListener('click', event => {
      event.preventDefault()
      event.stopPropagation()
      openPage('models')
    })
    return hint
  }

  function findModelHint(root, kind) {
    return root.querySelector(`[${MODEL_HINT_ATTR}="${kind}"]`)
  }

  function ensureModelHint(root, kind, prepend) {
    const existing = findModelHint(root, kind)
    if (existing) return existing
    const hint = createModelHint(kind)
    if (prepend) root.prepend(hint)
    else root.append(hint)
    return hint
  }

  function removeModelHint(root, kind) {
    const existing = findModelHint(root, kind)
    if (!existing) return
    ignoredHintRemovals.add(existing)
    existing.remove()
  }

  function setControlDisabled(element, disabled, marker) {
    if (!element || element.nodeType !== 1) return
    if (disabled) {
      if (element.hasAttribute('disabled')) return
      element.setAttribute('disabled', '')
      element.setAttribute(marker, 'true')
      element.setAttribute('tabindex', '-1')
    } else if (element.getAttribute(marker) === 'true') {
      element.removeAttribute('disabled')
      element.removeAttribute(marker)
      element.removeAttribute('tabindex')
    }
  }

  function syncModelHints() {
    const popovers = [...document.querySelectorAll(MODEL_POPOVER_SELECTOR)]
    const zero = globalZeroModel(popovers)
    for (const popover of popovers) {
      const empty = popoverZeroModel(popover)
      if (empty) setAttr(popover, MODEL_ZERO_ATTR, 'true')
      else if (popover.hasAttribute(MODEL_ZERO_ATTR)) popover.removeAttribute(MODEL_ZERO_ATTR)
      for (const control of popover.querySelectorAll('.model-settings-unavailable, [data-model-unavailable]')) {
        setControlDisabled(control, true, 'data-os-entry-unavailable-disabled')
      }
      for (const control of popover.querySelectorAll(
        '.model-settings-more, .model-settings-manage, .model-settings-filters button, ' +
        '.model-settings-search input, .model-settings-catalog-progress button'
      )) {
        setControlDisabled(control, empty, 'data-os-entry-no-model-disabled')
      }
      const body = popover.querySelector('.model-settings-popover__body')
      if (!body) continue
      if (empty) ensureModelHint(body, 'popover', true)
      else removeModelHint(body, 'popover')
    }
    for (const setup of document.querySelectorAll('.workspace-composer__setup')) {
      if (zero) {
        setAttr(setup, MODEL_ZERO_ATTR, 'true')
        ensureModelHint(setup, 'setup', false)
      } else {
        if (setup.hasAttribute(MODEL_ZERO_ATTR)) setup.removeAttribute(MODEL_ZERO_ATTR)
        removeModelHint(setup, 'setup')
      }
    }
  }

  function scheduleModelHints() {
    if (modelHintQueued) return
    modelHintQueued = true
    queueMicrotask(() => {
      modelHintQueued = false
      syncModelHints()
    })
  }

  function createSvg(source, kind) {
    const prefix = `os-entry-${kind}-${++svgSequence}`
    const marked = source
      .replace(/(\s)id=(["'])([^"']+)\2/g, (_, lead, _quote, id) => `${lead}id="${prefix}-${id}"`)
      .replace(/url\(\s*(["']?)#([^)'"\s]+)\1\s*\)/g, (_, _quote, id) => `url(#${prefix}-${id})`)
      .replace(/\b(xlink:href|href)=(["'])#([^"']+)\2/g, (_, attr, quote, id) => `${attr}=${quote}#${prefix}-${id}${quote}`)
    const holder = document.createElement('div')
    holder.innerHTML = marked
    const svg = holder.firstElementChild
    if (!svg) return null
    svg.setAttribute('aria-hidden', 'true')
    svg.setAttribute('focusable', 'false')
    svg.setAttribute('data-os-entry-svg', kind)
    return svg
  }

  function createHomeCard() {
    const card = document.createElement('section')
    card.className = 'os-entry-card os-entry-home'
    card.setAttribute(UI_ATTR, 'home')
    card.setAttribute('data-os-entry-mode', 'wide')
    card.setAttribute('data-os-entry-stage', 'incomplete')
    card.setAttribute('data-os-entry-has-model', 'true')
    card.setAttribute('data-os-entry-upstream', 'false')
    card.setAttribute('data-no-translate', '')
    card.setAttribute('translate', 'no')
    card.setAttribute('lang', language === 'en' ? 'en' : 'zh-CN')

    const wash = document.createElement('span')
    wash.className = 'os-entry-card__wash'
    wash.setAttribute('aria-hidden', 'true')

    const main = document.createElement('button')
    main.type = 'button'
    main.className = 'os-entry-card__main'
    main.setAttribute('data-os-entry-action', 'welcome')

    const art = document.createElement('span')
    art.className = 'os-entry-card__art'
    art.setAttribute('aria-hidden', 'true')

    const brand = document.createElement('span')
    brand.className = 'os-entry-card__brand'
    const brandSvg = createSvg(BRAND_SVG, 'brand')
    if (brandSvg) brand.appendChild(brandSvg)

    const mark = document.createElement('span')
    mark.className = 'os-entry-card__mark'
    const markSvg = createSvg(MARK_SVG, 'mark')
    if (markSvg) mark.appendChild(markSvg)
    art.append(brand, mark)

    const copyBlock = document.createElement('span')
    copyBlock.className = 'os-entry-card__copy'
    const title = document.createElement('span')
    title.className = 'os-entry-card__title'
    title.setAttribute('data-os-entry-title', '')
    const subtitle = document.createElement('span')
    subtitle.className = 'os-entry-card__subtitle'
    subtitle.setAttribute('data-os-entry-subtitle', '')
    copyBlock.append(title, subtitle)

    const cta = document.createElement('span')
    cta.className = 'os-entry-card__cta'
    const ctaText = document.createElement('span')
    ctaText.className = 'os-entry-card__cta-text'
    ctaText.setAttribute('data-os-entry-cta', '')
    cta.appendChild(ctaText)

    main.append(art, copyBlock, cta)

    const alert = document.createElement('button')
    alert.type = 'button'
    alert.className = 'os-entry-card__alert'
    alert.setAttribute('data-os-entry-action', 'models')
    alert.setAttribute('data-os-entry-tooltip', COPY.noModel)
    alert.setAttribute('aria-label', COPY.noModel)
    const alertDot = document.createElement('span')
    alertDot.className = 'os-entry-card__alert-dot'
    alertDot.setAttribute('aria-hidden', 'true')
    const alertText = document.createElement('span')
    alertText.className = 'os-entry-card__alert-text'
    alertText.setAttribute('data-os-entry-alert-text', '')
    alert.append(alertDot, alertText)

    const badge = document.createElement('span')
    badge.className = 'os-entry-card__badge'
    badge.setAttribute('aria-hidden', 'true')

    card.append(wash, main, alert, badge)

    card.addEventListener('click', event => {
      const target = event.target && event.target.nodeType === 1
        ? event.target
        : event.target && event.target.parentElement
      const actionNode = target && typeof target.closest === 'function'
        ? target.closest('[data-os-entry-action]')
        : null
      if (actionNode && card.contains(actionNode)) {
        const action = actionNode.getAttribute('data-os-entry-action')
        if (action === 'models') {
          openPage('models')
          return
        }
        if (action === 'welcome') {
          openPage('welcome')
          return
        }
      }
      openPage('welcome')
    })

    return { card, main, title, subtitle, ctaText, alertText }
  }

  function createSidebarButton(page = 'welcome') {
    const workbench = page === 'lab'
    const caption = workbench ? COPY.lab : COPY.sidebar
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'os-entry-sidebar'
    button.setAttribute(UI_ATTR, workbench ? 'lab' : 'sidebar')
    button.setAttribute('data-os-entry-collapsed', 'false')
    button.setAttribute('data-os-entry-tooltip', caption)
    button.setAttribute('aria-label', caption)
    button.setAttribute('data-no-translate', '')
    button.setAttribute('translate', 'no')
    button.setAttribute('lang', language === 'en' ? 'en' : 'zh-CN')

    const icon = document.createElement('span')
    icon.className = 'os-entry-sidebar__icon'
    icon.setAttribute('aria-hidden', 'true')
    const svg = workbench ? createSvg(MARK_SVG, 'lab') : createSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6c-3-2-7-2-10-1v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1Zm0 0v14"/></svg>', 'guide')
    if (svg) icon.appendChild(svg)

    const label = document.createElement('span')
    label.className = 'os-entry-sidebar__label'
    label.textContent = caption

    button.append(icon, label)
    button.addEventListener('click', () => openPage(page))
    return { button, label }
  }

  const homeCard = createHomeCard()
  const sidebar = createSidebarButton()
  const lab = createSidebarButton('lab')

  function render() {
    const complete = snapshot.tutorialDone && snapshot.hasModel
    const title = complete ? COPY.completeTitle : COPY.incompleteTitle
    const subtitle = complete ? COPY.completeSubtitle : COPY.incompleteSubtitle
    const separator = language === 'en' ? '. ' : '。'
    const labelParts = [title, subtitle]
    if (!complete) labelParts.push(COPY.start)
    if (!snapshot.hasModel) labelParts.push(COPY.noModel)

    setAttr(homeCard.card, 'data-os-entry-stage', complete ? 'complete' : 'incomplete')
    setAttr(homeCard.card, 'data-os-entry-has-model', snapshot.hasModel ? 'true' : 'false')
    setAttr(homeCard.card, 'data-os-entry-upstream', snapshot.upstreamServices ? 'true' : 'false')
    setText(homeCard.title, title)
    setText(homeCard.subtitle, subtitle)
    setText(homeCard.ctaText, COPY.start)
    setText(homeCard.alertText, COPY.noModel)
    setAttr(homeCard.main, 'data-os-entry-tooltip', title)
    setAttr(homeCard.main, 'aria-label', labelParts.join(separator))

    setText(sidebar.label, COPY.sidebar)
    setAttr(sidebar.button, 'data-os-entry-tooltip', COPY.sidebar)
    setAttr(sidebar.button, 'aria-label', COPY.sidebar)
  }

  function observeResize(parts) {
    if (typeof ResizeObserver !== 'function') return
    if (!resizeObserver) resizeObserver = new ResizeObserver(scheduleSync)
    if (resizeMain !== parts.main) {
      if (resizeMain) resizeObserver.unobserve(resizeMain)
      resizeMain = parts.main
      resizeObserver.observe(resizeMain)
    }
    if (resizeContent !== parts.content) {
      if (resizeContent) resizeObserver.unobserve(resizeContent)
      resizeContent = parts.content
      resizeObserver.observe(resizeContent)
    }
  }

  function disconnectResize() {
    if (resizeObserver) {
      if (resizeMain) resizeObserver.unobserve(resizeMain)
      if (resizeContent) resizeObserver.unobserve(resizeContent)
    }
    resizeMain = null
    resizeContent = null
  }

  function findHomeParts(home) {
    const main = home.querySelector('.science-home__main')
    const content = home.querySelector('.science-home__content')
    if (!main || !content) return null
    return {
      home,
      main,
      content,
      bar: home.querySelector('.science-home__bar'),
      barActions: home.querySelector('.science-home__bar-actions'),
    }
  }

  function layoutHome(parts) {
    const { home, main, content, bar, barActions } = parts
    const card = homeCard.card
    const contentRect = content.getBoundingClientRect()
    const mainRect = main.getBoundingClientRect()
    const gutter = contentRect.left - mainRect.left
    const wide = window.innerWidth >= WIDE_MIN_WINDOW &&
      contentRect.width > 0 &&
      gutter >= CARD_GUTTER_MIN

    if (wide) {
      const width = Math.max(CARD_MIN_WIDTH, Math.min(CARD_MAX_WIDTH, Math.floor(gutter - 16)))
      const left = Math.max(CARD_EDGE, Math.round(contentRect.left - width - CARD_CONTENT_GAP))
      const paddingTop = Number.parseFloat(window.getComputedStyle(main).paddingTop) || 0
      const top = Math.max(CARD_EDGE, Math.round(mainRect.top + paddingTop))
      setAttr(card, 'data-os-entry-mode', 'wide')
      if (card.parentElement !== home) home.appendChild(card)
      setStyle(card, 'position', 'fixed')
      setStyle(card, 'left', `${left}px`)
      setStyle(card, 'top', `${top}px`)
      setStyle(card, 'right', 'auto')
      setStyle(card, 'bottom', 'auto')
      setStyle(card, 'width', `${width}px`)
      setStyle(card, 'height', 'auto')
      return
    }

    setAttr(card, 'data-os-entry-mode', 'compact')
    setStyle(card, 'left', '')
    setStyle(card, 'top', '')
    setStyle(card, 'right', '')
    setStyle(card, 'bottom', '')
    setStyle(card, 'width', '')
    setStyle(card, 'height', '')
    setStyle(card, 'position', '')

    if (barActions) {
      if (card.parentElement !== barActions || barActions.firstElementChild !== card) {
        barActions.insertBefore(card, barActions.firstChild)
      }
      return
    }
    if (bar) {
      if (card.parentElement !== bar) bar.appendChild(card)
      return
    }
    if (card.parentElement !== home) home.appendChild(card)
    setStyle(card, 'position', 'fixed')
    setStyle(card, 'top', '12px')
    setStyle(card, 'right', '16px')
  }

  function syncHome() {
    const home = document.querySelector(HOME_SELECTOR)
    const parts = home ? findHomeParts(home) : null
    if (!parts) {
      if (homeCard.card.isConnected) homeCard.card.remove()
      disconnectResize()
      return
    }
    observeResize(parts)
    layoutHome(parts)
  }

  function syncSidebar() {
    const aside = document.querySelector(SIDEBAR_SELECTOR)
    const top = aside?.querySelector(SIDEBAR_TOP_SELECTOR)
    if (!top) {
      sidebar.button.remove()
      lab.button.remove()
      return
    }
    const collapsed = aside.getAttribute('data-collapsed') === 'true'
    let previous = top
    for (const {button} of [lab, sidebar]) {
      if (button.parentElement !== aside || button.previousElementSibling !== previous) {
        aside.insertBefore(button, previous.nextSibling)
      }
      setAttr(button, 'data-os-entry-collapsed', collapsed ? 'true' : 'false')
      if (collapsed) button.removeAttribute('title')
      else setAttr(button, 'title', button.getAttribute('aria-label'))
      previous = button
    }
  }

  function collectHideTargets() {
    const targets = new Set()
    for (const item of document.querySelectorAll('.settings-nav__item')) {
      if (item.querySelector('[data-icon="sparkles"], [data-icon="activity"]')) targets.add(item)
    }
    for (const footer of document.querySelectorAll('.settings-nav__footer')) {
      const label = footer.getAttribute('aria-label') || ''
      if (label === 'Open Ace account' || label.includes('Ace')) targets.add(footer)
    }
    for (const node of document.querySelectorAll(HIDE_STATIC_SELECTOR)) targets.add(node)
    return targets
  }

  function applyUpstreamVisibility() {
    const enabled = snapshot.upstreamServices === true
    if (document.documentElement) {
      setAttr(document.documentElement, UPSTREAM_ROOT_ATTR, enabled ? 'true' : 'false')
    }
    if (enabled) {
      for (const node of hiddenNodes) {
        if (node.getAttribute(HIDDEN_ATTR) === 'true') node.removeAttribute(HIDDEN_ATTR)
      }
      hiddenNodes.clear()
      return
    }
    const targets = collectHideTargets()
    for (const node of targets) {
      if (node.getAttribute(HIDDEN_ATTR) !== 'true') node.setAttribute(HIDDEN_ATTR, 'true')
      hiddenNodes.add(node)
    }
    for (const node of hiddenNodes) {
      if (!node.isConnected) {
        hiddenNodes.delete(node)
        continue
      }
      if (!targets.has(node)) {
        if (node.getAttribute(HIDDEN_ATTR) === 'true') node.removeAttribute(HIDDEN_ATTR)
        hiddenNodes.delete(node)
      }
    }
  }

  function sync() {
    syncQueued = false
    syncTimer = 0
    applyUpstreamVisibility()
    syncHome()
    syncSidebar()
  }

  function scheduleSync() {
    if (syncQueued) return
    syncQueued = true
    syncTimer = window.setTimeout(sync, SYNC_DELAY_MS)
  }

  function nodeContainsOurs(node) {
    if (!node || typeof node.contains !== 'function') return false
    return node.contains(homeCard.card) || node.contains(sidebar.button) || node.contains(lab.button)
  }

  function mutationRelevant(records) {
    let dirty = false
    let hideDirty = false
    const hideActive = !snapshot.upstreamServices
    for (const record of records) {
      if (record.type === 'attributes') {
        const target = record.target
        if (!target || target.nodeType !== 1) continue
        if (target.closest && target.closest('[data-os-entry]')) continue
        if (record.attributeName === 'data-ose-connected') continue
        dirty = true
        if (hideActive && target.matches && target.matches('.desktop-onboarding__card')) hideDirty = true
        continue
      }
      const target = record.target
      if (target && target.nodeType === 1 && target.closest && target.closest('[data-os-entry]')) continue
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue
        if (node === homeCard.card || node === sidebar.button) {
          dirty = true
          continue
        }
        if (node.matches && (node.matches(BASE_RELEVANT_SELECTOR) || node.querySelector(BASE_RELEVANT_SELECTOR))) {
          dirty = true
        }
        if (hideActive && node.matches &&
            (node.matches(HIDE_RELEVANT_SELECTOR) || node.querySelector(HIDE_RELEVANT_SELECTOR))) {
          hideDirty = true
          dirty = true
        }
      }
      for (const node of record.removedNodes) {
        if (node.nodeType !== 1) continue
        if (node === homeCard.card || node === sidebar.button) {
          dirty = true
          continue
        }
        if (nodeContainsOurs(node)) dirty = true
        if (node.matches && (node.matches(BASE_RELEVANT_SELECTOR) || node.querySelector(BASE_RELEVANT_SELECTOR))) {
          dirty = true
        }
        if (hideActive && node.matches &&
            (node.matches(HIDE_RELEVANT_SELECTOR) || node.querySelector(HIDE_RELEVANT_SELECTOR))) {
          hideDirty = true
          dirty = true
        }
      }
    }
    return { dirty, hideDirty }
  }

  function modelHintsRelevant(records) {
    for (const record of records) {
      if (record.type === 'attributes') {
        const target = record.target
        if (!target || target.nodeType !== 1) continue
        if (record.attributeName === 'data-ose-connected' &&
            target.matches?.('.model-settings-models') &&
            target.closest(MODEL_POPOVER_SELECTOR)) return true
        continue
      }
      const target = record.target
      if (target && target.nodeType === 1 && target.closest?.(`[${MODEL_HINT_ATTR}]`)) continue
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue
        if (node.matches?.(`[${MODEL_HINT_ATTR}]`)) continue
        if (node.matches?.(MODEL_HINT_RELEVANT_SELECTOR) ||
            node.querySelector?.(MODEL_HINT_RELEVANT_SELECTOR)) return true
      }
      for (const node of record.removedNodes) {
        if (node.nodeType !== 1) continue
        if (node.matches?.(`[${MODEL_HINT_ATTR}]`)) {
          if (!ignoredHintRemovals.has(node)) return true
          continue
        }
        if (node.matches?.(MODEL_HINT_RELEVANT_SELECTOR) ||
            node.querySelector?.(MODEL_HINT_RELEVANT_SELECTOR)) return true
      }
    }
    return false
  }

  async function refreshState() {
    const request = ++stateRequest
    if (snapshot.upstreamServices) {
      snapshot = { ...snapshot, upstreamServices: false }
      render()
      applyUpstreamVisibility()
    }
    let next
    try {
      next = await bridge.state()
    } catch {
      if (request !== stateRequest) return
      snapshot = { ...snapshot, upstreamServices: false }
      render()
      applyUpstreamVisibility()
      return
    }
    if (request !== stateRequest) return
    if (!next || typeof next !== 'object') {
      snapshot = { ...snapshot, upstreamServices: false }
      render()
      applyUpstreamVisibility()
      return
    }
    snapshot = {
      tutorialDone: next.tutorialDone === true,
      hasModel: typeof next.hasModel === 'boolean' ? next.hasModel : true,
      upstreamServices: next.upstreamServices === true,
    }
    render()
    applyUpstreamVisibility()
    scheduleSync()
    syncModelHints()
  }

  render()
  sync()
  syncModelHints()

  if (typeof MutationObserver === 'function') {
    const observer = new MutationObserver(records => {
      const { dirty, hideDirty } = mutationRelevant(records)
      const hintsDirty = modelHintsRelevant(records)
      if (hideDirty && !snapshot.upstreamServices) applyUpstreamVisibility()
      if (dirty) scheduleSync()
      if (hintsDirty) scheduleModelHints()
    })
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-collapsed', 'data-step', 'data-ose-connected'],
    })
  }

  window.addEventListener('resize', scheduleSync, { passive: true })
  window.addEventListener('popstate', scheduleSync, { passive: true })
  window.addEventListener('hashchange', scheduleSync, { passive: true })

  try {
    bridge.onChange(() => { void refreshState() })
  } catch {}
  void refreshState()
})()
