// Shared file-reveal actions, context menu, menu item injection, and toasts.
;(() => {
  'use strict'

  if (window.__osReveal && window.__osReveal.version === 1) return
  if (!window.__osFiles || window.__osFiles.version !== 1) return

  const LOCALE = window.__oseLanguage === 'en' ? 'en' : 'zh'
  const t = (zh, en) => LOCALE === 'en' ? en : zh
  const SVG_NS = 'http://www.w3.org/2000/svg'
  const VIEWPORT_MARGIN = 8
  const TOAST_INFO_MS = 2600
  const TOAST_ERROR_MS = 4600

  const labels = {
    reveal: t('在文件资源管理器中显示', 'Reveal in File Explorer'),
    openFolder: t('在文件资源管理器中打开', 'Open in File Explorer'),
    copyPath: t('复制路径', 'Copy path'),
    openDefault: t('用默认程序打开', 'Open with default app'),
    openProject: t('在文件资源管理器中打开项目文件夹', 'Open project folder in File Explorer'),
    copied: t('已复制路径', 'Path copied'),
  }

  const CODE_REASONS = {
    disabled: t('文件定位功能已关闭。', 'File reveal is turned off.'),
    remote: t('该位置不在本机，无法使用本地文件操作。', 'This location is not on this computer; local file actions are unavailable.'),
    forbidden: t('该位置受保护，无法使用本地文件操作。', 'This location is protected; local file actions are unavailable.'),
    missing: t('找不到该文件或文件夹。', 'The file or folder could not be found.'),
    unresolved: t('无法确定该文件的本地路径。', 'Could not determine the local path for this file.'),
    failed: t('文件定位失败，请稍后重试。', 'File reveal failed. Try again later.'),
  }

  const BRIDGE_METHODS = {
    reveal: 'reveal',
    openFolder: 'reveal',
    copyPath: 'copyPath',
    openDefault: 'openDefault',
    openProject: 'openProject',
  }

  const ICONS = {
    reveal: [
      { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1' },
      { d: 'M3 9h18l-1.7 7.3A2 2 0 0 1 17.4 18H6.6a2 2 0 0 1-1.9-1.7L3 9Z' },
      { tag: 'circle', cx: '11', cy: '13', r: '2.2' },
      { d: 'm12.7 14.7 1.8 1.8' },
    ],
    openFolder: [
      { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1' },
      { d: 'M3.5 9h17l-1.8 7.4A2 2 0 0 1 16.8 18H6.1a2 2 0 0 1-1.9-1.5L2.6 10a1 1 0 0 1 .9-1Z' },
    ],
    copyPath: [
      { tag: 'rect', x: '9', y: '9', width: '12', height: '12', rx: '2' },
      { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' },
    ],
    openDefault: [
      { d: 'M14 4h6v6' },
      { d: 'm20 4-9 9' },
      { d: 'M11 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6' },
    ],
    openProject: [
      { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1' },
      { d: 'M3.5 9h17l-1.8 7.4A2 2 0 0 1 16.8 18H6.1a2 2 0 0 1-1.9-1.5L2.6 10a1 1 0 0 1 .9-1Z' },
    ],
  }

  const appendedMenus = new WeakSet()
  const menuAppendState = new WeakMap()

  let activeMenu = null
  let activeReturnFocus = null
  let activeMenuItems = new WeakMap()
  let menuToken = 0
  let toastRegion = null

  function available() {
    return window.__osFiles?.version === 1
  }

  function safeDecode(value) {
    try {
      return decodeURIComponent(value)
    } catch {
      return value
    }
  }

  function parseRoute(raw) {
    let value = typeof raw === 'string' ? raw : ''
    value = value.replace(/^#!?/, '')
    const cut = value.search(/[?#]/)
    if (cut >= 0) value = value.slice(0, cut)
    const segments = value.split('/').filter(Boolean).map(safeDecode)
    const ids = {}
    for (const segment of segments) {
      if (/^prj_[A-Za-z0-9_-]+$/.test(segment)) {
        ids.projectID = segment
        break
      }
    }
    const sessionIndex = segments.lastIndexOf('session')
    if (sessionIndex >= 0 && sessionIndex + 1 < segments.length) {
      const sessionID = segments[sessionIndex + 1]
      if (sessionID && sessionID !== 'new') ids.sessionID = sessionID
    }
    return ids
  }

  function context() {
    const location = window.location || {}
    const ids = {}
    for (const raw of [location.pathname, location.hash]) {
      const parsed = parseRoute(raw)
      if (!ids.projectID && parsed.projectID) ids.projectID = parsed.projectID
      if (!ids.sessionID && parsed.sessionID) ids.sessionID = parsed.sessionID
    }
    return ids
  }

  function targetObject(target) {
    if (target && typeof target === 'object' && !Array.isArray(target)) return target
    if (typeof target === 'string') return { path: target }
    return {}
  }

  function withContext(target) {
    const result = { ...targetObject(target) }
    const ids = context()
    if ((typeof result.sessionID !== 'string' || !result.sessionID) && ids.sessionID) {
      result.sessionID = ids.sessionID
    }
    if ((typeof result.projectID !== 'string' || !result.projectID) && ids.projectID) {
      result.projectID = ids.projectID
    }
    return result
  }

  function kindHint(target) {
    if (target && target.kind === 'directory') return 'directory'
    if (target && target.kind === 'file') return 'file'
    if (target && typeof target.path === 'string' && /[\\/]$/.test(target.path)) return 'directory'
    return 'file'
  }

  function resultReason(result, fallbackCode) {
    if (result && typeof result.reason === 'string' && result.reason.trim()) {
      return result.reason.trim()
    }
    const code = result && typeof result.code === 'string' ? result.code : fallbackCode
    return CODE_REASONS[code] || CODE_REASONS[fallbackCode] || CODE_REASONS.failed
  }

  function errorReason(error, fallbackCode) {
    if (error && typeof error.reason === 'string' && error.reason.trim()) {
      return error.reason.trim()
    }
    return CODE_REASONS[fallbackCode] || CODE_REASONS.failed
  }

  function createAction(id, label, target, disabled, reason) {
    const action = {
      id,
      label,
      disabled: Boolean(disabled),
      run: async () => {
        if (action.disabled) return
        const bridge = window.__osFiles
        const method = BRIDGE_METHODS[id]
        if (!available() || !bridge || typeof bridge[method] !== 'function') {
          toast(CODE_REASONS.disabled, 'error')
          return
        }
        let result
        try {
          result = await bridge[method](target)
        } catch (error) {
          toast(errorReason(error, 'failed'), 'error')
          return
        }
        if (result && result.ok === false) {
          toast(resultReason(result, 'failed'), 'error')
          return
        }
        if (id === 'copyPath') toast(labels.copied, 'info')
      },
    }
    if (action.disabled && typeof reason === 'string' && reason.trim()) {
      action.reason = reason.trim()
    }
    return action
  }

  function actionsForKind(kind, target, disabled, reason) {
    const definitions = kind === 'directory'
      ? [
          ['openFolder', labels.openFolder],
          ['copyPath', labels.copyPath],
        ]
      : [
          ['reveal', labels.reveal],
          ['copyPath', labels.copyPath],
          ['openDefault', labels.openDefault],
        ]
    return definitions.map(([id, label]) => createAction(id, label, target, disabled, reason))
  }

  async function actionsFor(target) {
    const resolvedTarget = withContext(target)
    const intendedKind = kindHint(resolvedTarget)
    const bridge = window.__osFiles
    if (!available() || !bridge || typeof bridge.resolve !== 'function') {
      return actionsForKind(intendedKind, resolvedTarget, true, CODE_REASONS.disabled)
    }
    let result
    try {
      result = await bridge.resolve(resolvedTarget)
    } catch (error) {
      return actionsForKind(intendedKind, resolvedTarget, true, errorReason(error, 'failed'))
    }
    if (!result || result.ok !== true) {
      const failureKind = result && (result.kind === 'file' || result.kind === 'directory')
        ? result.kind
        : intendedKind
      return actionsForKind(failureKind, resolvedTarget, true, resultReason(result, 'failed'))
    }
    const kind = result.kind === 'file' || result.kind === 'directory'
      ? result.kind
      : intendedKind
    return actionsForKind(kind, resolvedTarget, false, '')
  }

  function normalizeActions(actions) {
    if (!Array.isArray(actions)) return []
    return actions
      .filter(action => action && typeof action === 'object')
      .map((action, index) => {
        const normalized = {
          id: typeof action.id === 'string' && action.id ? action.id : `action-${index}`,
          label: typeof action.label === 'string' ? action.label : String(action.label ?? ''),
          disabled: Boolean(action.disabled),
          run: typeof action.run === 'function' ? action.run : async () => {},
        }
        if (normalized.disabled && typeof action.reason === 'string' && action.reason.trim()) {
          normalized.reason = action.reason.trim()
        }
        return normalized
      })
  }

  function resolveActionsInput(input) {
    if (Array.isArray(input)) return Promise.resolve(input)
    if (input && typeof input.then === 'function') return Promise.resolve(input)
    return actionsFor(input)
  }

  function invokeAction(action) {
    if (!action || typeof action.run !== 'function') return
    try {
      Promise.resolve(action.run()).catch(error => {
        toast(errorReason(error, 'failed'), 'error')
      })
    } catch (error) {
      toast(errorReason(error, 'failed'), 'error')
    }
  }

  function appendIcon(svg, id) {
    const paths = ICONS[id] || ICONS.reveal
    for (const part of paths) {
      const child = document.createElementNS(SVG_NS, part.tag || 'path')
      for (const [name, value] of Object.entries(part)) {
        if (name === 'tag') continue
        child.setAttribute(name, value)
      }
      svg.appendChild(child)
    }
  }

  function createIcon(id) {
    const svg = document.createElementNS(SVG_NS, 'svg')
    svg.setAttribute('width', '16')
    svg.setAttribute('height', '16')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('fill', 'none')
    svg.setAttribute('stroke', 'currentColor')
    svg.setAttribute('stroke-width', '1.5')
    svg.setAttribute('stroke-linecap', 'round')
    svg.setAttribute('stroke-linejoin', 'round')
    svg.setAttribute('aria-hidden', 'true')
    appendIcon(svg, id)
    return svg
  }

  function prepareSvg(svg, id) {
    while (svg.firstChild) svg.removeChild(svg.firstChild)
    if (!svg.getAttribute('width')) svg.setAttribute('width', '16')
    if (!svg.getAttribute('height')) svg.setAttribute('height', '16')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('fill', 'none')
    svg.setAttribute('stroke', 'currentColor')
    svg.setAttribute('stroke-width', '1.5')
    svg.setAttribute('stroke-linecap', 'round')
    svg.setAttribute('stroke-linejoin', 'round')
    svg.setAttribute('aria-hidden', 'true')
    appendIcon(svg, id)
  }

  function itemDisabled(item) {
    return item.hasAttribute('data-disabled') ||
      item.getAttribute('aria-disabled') === 'true' ||
      item.disabled === true ||
      item.hasAttribute('disabled')
  }

  function menuItems(menu) {
    return Array.from(menu.querySelectorAll(
      '[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"]',
    )).filter(item => !item.hasAttribute('hidden') &&
      item.getAttribute('aria-hidden') !== 'true' &&
      !item.closest('[hidden]'))
  }

  function clearHighlights(menu) {
    for (const element of menu.querySelectorAll('[data-highlighted]')) {
      element.removeAttribute('data-highlighted')
    }
  }

  function clearOwnHighlights(menu) {
    for (const element of menu.querySelectorAll('[data-os-reveal-item][data-highlighted]')) {
      element.removeAttribute('data-highlighted')
    }
  }

  function highlightItem(menu, item) {
    if (!item || !menu.contains(item)) return
    clearHighlights(menu)
    if (!itemDisabled(item)) item.setAttribute('data-highlighted', '')
  }

  function focusItem(menu, item) {
    if (!item) return
    highlightItem(menu, item)
    try {
      item.focus({ preventScroll: true })
    } catch {
      try {
        item.focus()
      } catch {}
    }
  }

  function navigableItems(menu) {
    const all = menuItems(menu)
    const enabled = all.filter(item => !itemDisabled(item))
    return enabled.length ? enabled : all
  }

  function createSelfMenuItem(action) {
    const item = document.createElement('div')
    item.className = 'os-reveal-menu__item'
    item.setAttribute('role', 'menuitem')
    item.setAttribute('tabindex', '-1')
    item.setAttribute('data-slot', 'dropdown-menu-item')
    item.setAttribute('data-os-reveal-menu-item', '')
    item.setAttribute('data-os-reveal-action', action.id)
    item.setAttribute('data-no-translate', '')
    item.setAttribute('translate', 'no')

    const label = document.createElement('span')
    label.setAttribute('data-slot', 'dropdown-menu-item-label')
    label.textContent = action.label
    item.append(createIcon(action.id), label)

    if (action.disabled) {
      item.setAttribute('data-disabled', '')
      item.setAttribute('aria-disabled', 'true')
      if (action.reason) {
        item.setAttribute('title', action.reason)
        item.setAttribute('aria-description', action.reason)
      }
    }
    return item
  }

  function estimateMenuSize(actions) {
    let textWidth = 0
    for (const action of actions) {
      let width = 0
      for (const character of String(action.label || '')) {
        width += /[\u2E80-\u9FFF]/.test(character) ? 14 : 7.5
      }
      textWidth = Math.max(textWidth, width)
    }
    return {
      width: Math.min(320, Math.max(190, Math.ceil(textWidth) + 54)),
      height: actions.length * 34 + 8,
    }
  }

  function positionMenu(menu, x, y, estimate) {
    const documentElement = document.documentElement
    const viewportWidth = Math.max(
      window.innerWidth || 0,
      documentElement?.clientWidth || 0,
      1,
    )
    const viewportHeight = Math.max(
      window.innerHeight || 0,
      documentElement?.clientHeight || 0,
      1,
    )
    const usableWidth = Math.max(0, viewportWidth - VIEWPORT_MARGIN * 2)
    const usableHeight = Math.max(0, viewportHeight - VIEWPORT_MARGIN * 2)
    menu.style.maxWidth = `${usableWidth}px`
    menu.style.maxHeight = `${usableHeight}px`
    menu.style.left = `${VIEWPORT_MARGIN}px`
    menu.style.top = `${VIEWPORT_MARGIN}px`

    const rect = menu.getBoundingClientRect()
    const measuredWidth = rect.width || menu.offsetWidth || estimate.width
    const measuredHeight = rect.height || menu.offsetHeight || estimate.height
    const width = Math.min(measuredWidth, usableWidth)
    const height = Math.min(measuredHeight, usableHeight)
    let left = Number.isFinite(x) ? x : VIEWPORT_MARGIN
    let top = Number.isFinite(y) ? y : VIEWPORT_MARGIN

    if (left + width > viewportWidth - VIEWPORT_MARGIN) {
      left = viewportWidth - width - VIEWPORT_MARGIN
    }
    if (left < VIEWPORT_MARGIN) left = VIEWPORT_MARGIN
    if (top + height > viewportHeight - VIEWPORT_MARGIN) {
      top = viewportHeight - height - VIEWPORT_MARGIN
    }
    if (top < VIEWPORT_MARGIN) top = VIEWPORT_MARGIN

    menu.style.left = `${Math.round(left)}px`
    menu.style.top = `${Math.round(top)}px`
  }

  function restoreElementFocus(element) {
    if (!element || !element.isConnected || typeof element.focus !== 'function') return
    try {
      element.focus({ preventScroll: true })
    } catch {
      try {
        element.focus()
      } catch {}
    }
  }

  function onOutsidePointer(event) {
    if (!activeMenu) return
    if (event.target && activeMenu.contains(event.target)) return
    closeSelfMenu({ restoreFocus: false })
  }

  function onAnyScroll(event) {
    if (!activeMenu) return
    const target = event.target
    if (target && target !== window && target !== document && activeMenu.contains(target)) return
    closeSelfMenu({ restoreFocus: false })
  }

  function onWindowBlur() {
    closeSelfMenu({ restoreFocus: false })
  }

  function onWindowResize() {
    closeSelfMenu({ restoreFocus: false })
  }

  function bindSelfMenuWindow() {
    document.addEventListener('pointerdown', onOutsidePointer, true)
    document.addEventListener('mousedown', onOutsidePointer, true)
    document.addEventListener('click', onOutsidePointer, true)
    document.addEventListener('focusin', onOutsidePointer, true)
    window.addEventListener('scroll', onAnyScroll, true)
    document.addEventListener('scroll', onAnyScroll, true)
    window.addEventListener('blur', onWindowBlur)
    window.addEventListener('resize', onWindowResize)
  }

  function unbindSelfMenuWindow() {
    document.removeEventListener('pointerdown', onOutsidePointer, true)
    document.removeEventListener('mousedown', onOutsidePointer, true)
    document.removeEventListener('click', onOutsidePointer, true)
    document.removeEventListener('focusin', onOutsidePointer, true)
    window.removeEventListener('scroll', onAnyScroll, true)
    document.removeEventListener('scroll', onAnyScroll, true)
    window.removeEventListener('blur', onWindowBlur)
    window.removeEventListener('resize', onWindowResize)
  }

  function closeSelfMenu({ restoreFocus = false } = {}) {
    menuToken += 1
    if (!activeMenu) return
    unbindSelfMenuWindow()
    const menu = activeMenu
    const returnFocus = activeReturnFocus
    activeMenu = null
    activeReturnFocus = null
    activeMenuItems = new WeakMap()
    if (menu.isConnected) menu.remove()
    if (restoreFocus) restoreElementFocus(returnFocus)
  }

  function activateSelfItem(item, menu) {
    if (!item || itemDisabled(item)) return
    const action = activeMenuItems.get(item)
    if (!action) return
    closeSelfMenu({ restoreFocus: false })
    invokeAction(action)
  }

  function onSelfMenuKeyDown(event) {
    if (!activeMenu || event.currentTarget !== activeMenu) return
    let current = document.activeElement && activeMenu.contains(document.activeElement)
      ? document.activeElement.closest('[data-os-reveal-menu-item]')
      : null
    if (!current && event.target && typeof event.target.closest === 'function') {
      current = event.target.closest('[data-os-reveal-menu-item]')
    }

    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeSelfMenu({ restoreFocus: true })
      return
    }

    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar' || event.key === 'Space') {
      if (!current) return
      event.preventDefault()
      event.stopPropagation()
      activateSelfItem(current, activeMenu)
      return
    }

    const pool = navigableItems(activeMenu)
    if (!pool.length) return
    let index = pool.indexOf(current)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      event.stopPropagation()
      index = index < 0 ? 0 : (index + 1) % pool.length
      focusItem(activeMenu, pool[index])
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      event.stopPropagation()
      index = index < 0 ? pool.length - 1 : (index - 1 + pool.length) % pool.length
      focusItem(activeMenu, pool[index])
    } else if (event.key === 'Home') {
      event.preventDefault()
      event.stopPropagation()
      focusItem(activeMenu, pool[0])
    } else if (event.key === 'End') {
      event.preventDefault()
      event.stopPropagation()
      focusItem(activeMenu, pool[pool.length - 1])
    } else if (event.key === 'Tab') {
      closeSelfMenu({ restoreFocus: true })
    }
  }

  function onSelfMenuClick(event) {
    if (!activeMenu) return
    const item = event.target && typeof event.target.closest === 'function'
      ? event.target.closest('[data-os-reveal-menu-item]')
      : null
    if (!item || !activeMenu.contains(item)) return
    event.preventDefault()
    event.stopPropagation()
    activateSelfItem(item, activeMenu)
  }

  function onSelfMenuHover(event) {
    if (!activeMenu) return
    const item = event.target && typeof event.target.closest === 'function'
      ? event.target.closest('[data-os-reveal-menu-item]')
      : null
    if (!item || !activeMenu.contains(item)) {
      clearHighlights(activeMenu)
      return
    }
    highlightItem(activeMenu, item)
  }

  function onSelfMenuFocusIn(event) {
    if (!activeMenu) return
    const item = event.target && typeof event.target.closest === 'function'
      ? event.target.closest('[data-os-reveal-menu-item]')
      : null
    if (!item || !activeMenu.contains(item)) return
    highlightItem(activeMenu, item)
  }

  function openSelfMenu(actions, x, y, returnFocus) {
    if (!actions.length) return
    const menu = document.createElement('div')
    menu.className = 'os-reveal-menu'
    menu.setAttribute('role', 'menu')
    menu.setAttribute('aria-label', t('文件操作', 'File actions'))
    menu.setAttribute('data-component', 'dropdown-menu-content')
    menu.setAttribute('data-os-reveal-menu', '')
    menu.setAttribute('data-expanded', '')
    menu.setAttribute('data-state', 'open')
    menu.setAttribute('data-no-translate', '')
    menu.setAttribute('translate', 'no')

    activeMenuItems = new WeakMap()
    for (const action of actions) {
      const item = createSelfMenuItem(action)
      activeMenuItems.set(item, action)
      menu.appendChild(item)
    }

    menu.addEventListener('keydown', onSelfMenuKeyDown)
    menu.addEventListener('click', onSelfMenuClick)
    menu.addEventListener('mouseover', onSelfMenuHover)
    menu.addEventListener('focusin', onSelfMenuFocusIn)

    activeMenu = menu
    activeReturnFocus = returnFocus
    ;(document.body || document.documentElement).appendChild(menu)
    positionMenu(menu, x, y, estimateMenuSize(actions))
    bindSelfMenuWindow()

    const firstItem = navigableItems(menu)[0] || menuItems(menu)[0]
    if (firstItem) focusItem(menu, firstItem)
    else {
      menu.setAttribute('tabindex', '-1')
      try {
        menu.focus({ preventScroll: true })
      } catch {}
    }
  }

  function showContextMenu(event, targetOrActions) {
    if (!event) return
    try {
      event.preventDefault()
    } catch {}
    try {
      event.__osRevealHandled = true
    } catch {}

    const x = Number.isFinite(event.clientX) ? event.clientX : 0
    const y = Number.isFinite(event.clientY) ? event.clientY : 0
    closeSelfMenu({ restoreFocus: false })
    const returnFocus = document.activeElement
    const token = menuToken

    if (Array.isArray(targetOrActions)) {
      openSelfMenu(normalizeActions(targetOrActions), x, y, returnFocus)
      return
    }

    Promise.resolve(resolveActionsInput(targetOrActions)).then(actions => {
      if (token !== menuToken) return
      openSelfMenu(normalizeActions(actions), x, y, returnFocus)
    }).catch(error => {
      if (token !== menuToken) return
      const target = withContext(targetOrActions)
      const fallback = actionsForKind(kindHint(target), target, true, errorReason(error, 'failed'))
      openSelfMenu(fallback, x, y, returnFocus)
    })
  }

  function getToastRegion() {
    if (toastRegion && toastRegion.isConnected) return toastRegion
    const existing = document.querySelector('[data-os-reveal-toast-region]')
    if (existing) {
      toastRegion = existing
      return toastRegion
    }
    toastRegion = document.createElement('div')
    toastRegion.className = 'os-reveal-toasts'
    toastRegion.setAttribute('data-os-reveal-toast-region', '')
    toastRegion.setAttribute('aria-label', t('操作通知', 'Action notifications'))
    toastRegion.setAttribute('data-no-translate', '')
    toastRegion.setAttribute('translate', 'no')
    ;(document.body || document.documentElement).appendChild(toastRegion)
    return toastRegion
  }

  function createToastIcon(tone) {
    const svg = document.createElementNS(SVG_NS, 'svg')
    svg.setAttribute('width', '16')
    svg.setAttribute('height', '16')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('fill', 'none')
    svg.setAttribute('stroke', 'currentColor')
    svg.setAttribute('stroke-width', '1.8')
    svg.setAttribute('stroke-linecap', 'round')
    svg.setAttribute('stroke-linejoin', 'round')
    svg.setAttribute('aria-hidden', 'true')
    const circle = document.createElementNS(SVG_NS, 'circle')
    circle.setAttribute('cx', '12')
    circle.setAttribute('cy', '12')
    circle.setAttribute('r', '9')
    svg.appendChild(circle)
    if (tone === 'error') {
      for (const d of ['M12 7.5v5', 'M12 16h.01']) {
        const path = document.createElementNS(SVG_NS, 'path')
        path.setAttribute('d', d)
        svg.appendChild(path)
      }
    } else {
      const path = document.createElementNS(SVG_NS, 'path')
      path.setAttribute('d', 'M8.5 12.5l2.3 2.3 4.7-5.1')
      svg.appendChild(path)
    }
    return svg
  }

  function toast(message, tone = 'info') {
    const text = typeof message === 'string' ? message.trim() : String(message ?? '').trim()
    if (!text) return
    const isError = tone === 'error'
    const region = getToastRegion()
    const element = document.createElement('div')
    element.className = `os-reveal-toast${isError ? ' os-reveal-toast--error' : ''}`
    element.setAttribute('data-os-reveal-toast', '')
    element.setAttribute('data-tone', isError ? 'error' : 'info')
    element.setAttribute('role', isError ? 'alert' : 'status')
    element.setAttribute('aria-live', isError ? 'assertive' : 'polite')
    element.setAttribute('data-no-translate', '')
    element.setAttribute('translate', 'no')

    const icon = document.createElement('span')
    icon.className = 'os-reveal-toast__icon'
    icon.setAttribute('aria-hidden', 'true')
    icon.appendChild(createToastIcon(isError ? 'error' : 'info'))
    const label = document.createElement('span')
    label.className = 'os-reveal-toast__text'
    label.textContent = text
    element.append(icon, label)

    const dismiss = () => {
      if (element.isConnected) element.remove()
    }
    element.addEventListener('click', dismiss)
    region.appendChild(element)
    window.setTimeout(dismiss, isError ? TOAST_ERROR_MS : TOAST_INFO_MS)
  }

  function sanitizeTemplateClone(item) {
    for (const attribute of Array.from(item.attributes)) {
      const name = attribute.name.toLowerCase()
      if (name === 'class' || name === 'type' || name === 'data-slot') continue
      item.removeAttribute(attribute.name)
    }
    for (const element of item.querySelectorAll('[id]')) element.removeAttribute('id')
    for (const element of item.querySelectorAll('*')) {
      for (const attribute of Array.from(element.attributes)) {
        if (/^(?:id|on|aria-(?:label|labelledby|describedby|description|controls|expanded|selected|checked|pressed|activedescendant)|data-(?:state|highlighted|disabled|selected|os-reveal))/i
          .test(attribute.name)) {
          element.removeAttribute(attribute.name)
        }
      }
    }
  }

  function replaceTemplateLabel(item, text) {
    let label = item.querySelector(
      '[data-os-reveal-label],[data-slot="dropdown-menu-item-label"],.files-menu__label,.menu-item-label',
    )
    if (!label) {
      label = Array.from(item.querySelectorAll('*')).find(element => {
        if (element.closest('svg')) return false
        return Array.from(element.childNodes)
          .some(node => node.nodeType === 3 && node.nodeValue.trim())
      }) || null
    }
    if (label) {
      label.textContent = text
      label.setAttribute('data-os-reveal-label', '')
      if (!label.hasAttribute('data-slot')) label.setAttribute('data-slot', 'dropdown-menu-item-label')
      return
    }
    for (const node of Array.from(item.childNodes)) {
      if (node.nodeType === 3 && node.nodeValue.trim()) node.remove()
    }
    const fallback = document.createElement('span')
    fallback.setAttribute('data-os-reveal-label', '')
    fallback.setAttribute('data-slot', 'dropdown-menu-item-label')
    fallback.textContent = text
    item.appendChild(fallback)
  }

  function createDefaultAppendedItem(action) {
    const item = document.createElement('div')
    item.className = 'os-reveal-menu__item'
    item.setAttribute('data-slot', 'dropdown-menu-item')
    const label = document.createElement('span')
    label.setAttribute('data-slot', 'dropdown-menu-item-label')
    label.setAttribute('data-os-reveal-label', '')
    label.textContent = action.label
    item.append(createIcon(action.id), label)
    return item
  }

  function createAppendedItem(action, template, menu) {
    let item
    if (template && template.nodeType === 1) {
      item = template.cloneNode(true)
      sanitizeTemplateClone(item)
      const svg = item.querySelector('svg')
      if (svg) prepareSvg(svg, action.id)
      replaceTemplateLabel(item, action.label)
    } else {
      item = createDefaultAppendedItem(action)
    }

    if (item.tagName === 'BUTTON') item.setAttribute('type', 'button')
    item.setAttribute('role', 'menuitem')
    item.setAttribute('tabindex', '-1')
    item.setAttribute('data-os-reveal-item', '')
    item.setAttribute('data-os-reveal-action', action.id)
    item.setAttribute('data-no-translate', '')
    item.setAttribute('translate', 'no')
    item.removeAttribute('disabled')
    item.removeAttribute('hidden')
    item.removeAttribute('data-highlighted')
    item.removeAttribute('title')
    item.removeAttribute('aria-disabled')
    item.removeAttribute('data-disabled')

    if (action.disabled) {
      item.setAttribute('data-disabled', '')
      item.setAttribute('aria-disabled', 'true')
      if (action.reason) {
        item.setAttribute('title', action.reason)
        item.setAttribute('aria-description', action.reason)
      }
    }

    item.addEventListener('click', event => {
      event.preventDefault()
      event.stopPropagation()
      if (itemDisabled(item)) return
      closeOriginalMenu(menu, item)
      invokeAction(action)
    })
    item.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ' &&
          event.key !== 'Spacebar' && event.key !== 'Space') return
      event.preventDefault()
      event.stopPropagation()
      if (itemDisabled(item)) return
      closeOriginalMenu(menu, item)
      invokeAction(action)
    })
    return item
  }

  function closeOriginalMenu(menu, item) {
    try {
      const KeyboardEventCtor = window.KeyboardEvent || KeyboardEvent
      const event = new KeyboardEventCtor('keydown', {
        key: 'Escape',
        code: 'Escape',
        bubbles: true,
        cancelable: true,
      })
      const target = item && item.isConnected ? item : menu || item
      if (target) target.dispatchEvent(event)
    } catch {}
  }

  function onAppendedMenuKeyDown(event) {
    if (event.defaultPrevented) return
    const menu = event.currentTarget
    const all = menuItems(menu)
    if (!all.some(item => item.hasAttribute('data-os-reveal-item'))) return
    const targetItem = event.target && typeof event.target.closest === 'function'
      ? event.target.closest('[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"]')
      : null
    const active = document.activeElement && menu.contains(document.activeElement) &&
      document.activeElement.matches?.('[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"]')
      ? document.activeElement
      : targetItem
    const activeIsOurs = Boolean(active && active.hasAttribute('data-os-reveal-item'))
    const pool = navigableItems(menu)
    if (!pool.length) return

    let index = pool.indexOf(active)
    let next = null
    if (event.key === 'ArrowDown') {
      if (activeIsOurs) next = pool[(index + 1 + pool.length) % pool.length]
      else next = index >= 0 ? pool[(index + 1) % pool.length] : pool[0]
    } else if (event.key === 'ArrowUp') {
      if (activeIsOurs) next = pool[(index - 1 + pool.length) % pool.length]
      else next = index >= 0 ? pool[(index - 1 + pool.length) % pool.length] : pool[pool.length - 1]
    } else if (event.key === 'Home') {
      next = pool[0]
    } else if (event.key === 'End') {
      next = pool[pool.length - 1]
    } else {
      return
    }
    if (!next) return
    if (!activeIsOurs && !next.hasAttribute('data-os-reveal-item')) return
    event.preventDefault()
    event.stopImmediatePropagation()
    focusItem(menu, next)
  }

  function onAppendedMenuHover(event) {
    const menu = event.currentTarget
    const item = event.target && typeof event.target.closest === 'function'
      ? event.target.closest('[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"]')
      : null
    if (!item || !menu.contains(item)) {
      clearOwnHighlights(menu)
      return
    }
    if (item.hasAttribute('data-os-reveal-item')) highlightItem(menu, item)
    else clearOwnHighlights(menu)
  }

  function onAppendedMenuFocusIn(event) {
    const menu = event.currentTarget
    const item = event.target && typeof event.target.closest === 'function'
      ? event.target.closest('[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"]')
      : null
    if (!item || !menu.contains(item)) {
      clearOwnHighlights(menu)
      return
    }
    if (item.hasAttribute('data-os-reveal-item')) highlightItem(menu, item)
    else clearOwnHighlights(menu)
  }

  function ensureAppendedMenuBehavior(menu) {
    if (appendedMenus.has(menu)) return
    appendedMenus.add(menu)
    menu.addEventListener('keydown', onAppendedMenuKeyDown, true)
    menu.addEventListener('mouseover', onAppendedMenuHover)
    menu.addEventListener('focusin', onAppendedMenuFocusIn)
  }

  function createSeparator() {
    const separator = document.createElement('div')
    separator.className = 'os-reveal-separator'
    separator.setAttribute('role', 'separator')
    separator.setAttribute('aria-orientation', 'horizontal')
    separator.setAttribute('data-slot', 'dropdown-menu-separator')
    separator.setAttribute('data-os-reveal-item', '')
    separator.setAttribute('data-os-reveal-separator', '')
    return separator
  }

  function actionsSignature(actions, separator) {
    return JSON.stringify([
      Boolean(separator),
      actions.map(action => [action.id, action.label, action.disabled, action.reason || '']),
    ])
  }

  function resolveAppendTemplate(menuEl, explicitTemplate) {
    let template = explicitTemplate
    if (typeof template === 'string') template = menuEl.querySelector(template)
    if (!template || template.nodeType !== 1) {
      template = Array.from(menuEl.querySelectorAll(
        '[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"],[data-slot="dropdown-menu-item"]',
      )).find(element => !element.hasAttribute('data-os-reveal-item') &&
        !element.hasAttribute('data-os-reveal-separator')) || null
    }
    return template
  }

  function applyAppendedActions(menuEl, rawActions, explicitTemplate, separator, state) {
    if (state.token !== menuAppendState.get(menuEl)?.token) return
    const actions = normalizeActions(rawActions)
    const template = resolveAppendTemplate(menuEl, explicitTemplate)
    const previousNodes = Array.from(menuEl.querySelectorAll('[data-os-reveal-item]'))
    if (!actions.length) {
      for (const node of previousNodes) node.remove()
      state.signature = ''
      return
    }

    const signature = actionsSignature(actions, separator)
    if (previousNodes.length &&
        state.signature === signature &&
        state.template === template &&
        state.separator === separator) {
      return
    }

    for (const node of previousNodes) node.remove()
    const fragment = document.createDocumentFragment()
    if (separator) fragment.appendChild(createSeparator())
    for (const action of actions) {
      fragment.appendChild(createAppendedItem(action, template, menuEl))
    }
    menuEl.appendChild(fragment)
    ensureAppendedMenuBehavior(menuEl)
    state.signature = signature
    state.template = template
    state.separator = separator
  }

  function applyAppendedFallback(menuEl, rawInput, explicitTemplate, separator, state, error) {
    if (state.token !== menuAppendState.get(menuEl)?.token) return
    for (const node of Array.from(menuEl.querySelectorAll('[data-os-reveal-item]'))) node.remove()
    const template = resolveAppendTemplate(menuEl, explicitTemplate)
    const target = targetObject(rawInput)
    const fallback = actionsForKind(kindHint(target), withContext(target), true, errorReason(error, 'failed'))
    const fragment = document.createDocumentFragment()
    if (separator) fragment.appendChild(createSeparator())
    for (const action of fallback) {
      fragment.appendChild(createAppendedItem(action, template, menuEl))
    }
    menuEl.appendChild(fragment)
    ensureAppendedMenuBehavior(menuEl)
    state.signature = actionsSignature(fallback, separator)
    state.template = template
    state.separator = separator
  }

  function appendItems(menuEl, targetOrActions, options = {}) {
    if (!menuEl || menuEl.nodeType !== 1) return
    if (!options || typeof options !== 'object') options = {}
    const separator = Boolean(options.separator)
    const explicitTemplate = options.template
    const previous = menuAppendState.get(menuEl) || {}
    const state = {
      token: (previous.token || 0) + 1,
      signature: previous.signature,
      template: previous.template,
      separator: previous.separator,
    }
    menuAppendState.set(menuEl, state)

    if (Array.isArray(targetOrActions)) {
      try {
        applyAppendedActions(menuEl, targetOrActions, explicitTemplate, separator, state)
      } catch (error) {
        applyAppendedFallback(menuEl, targetOrActions, explicitTemplate, separator, state, error)
      }
      return
    }

    Promise.resolve(resolveActionsInput(targetOrActions)).then(rawActions => {
      try {
        applyAppendedActions(menuEl, rawActions, explicitTemplate, separator, state)
      } catch (error) {
        applyAppendedFallback(menuEl, rawActions, explicitTemplate, separator, state, error)
      }
    }).catch(error => {
      applyAppendedFallback(menuEl, targetOrActions, explicitTemplate, separator, state, error)
    })
  }

  window.__osReveal = {
    version: 1,
    language: LOCALE,
    available,
    context,
    labels,
    actionsFor,
    showContextMenu,
    appendItems,
    toast,
  }
})()
