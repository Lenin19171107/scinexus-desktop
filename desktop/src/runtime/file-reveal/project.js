// Adds "open project folder" to the project menu on the Projects home page.
;(() => {
  'use strict';

  const reveal = window.__osReveal;
  if (!reveal ||
      reveal.version !== 1 ||
      typeof reveal.available !== 'function' ||
      !reveal.available() ||
      typeof reveal.appendItems !== 'function') return;
  if (window.__osReveal_project) return;
  window.__osReveal_project = { version: 1 };

  const LOCALE = window.__oseLanguage === 'en' || (!window.__oseLanguage && reveal.language === 'en') ? 'en' : 'zh';
  const t = (zh, en) => LOCALE === 'en' ? en : zh;
  const ROW_SELECTOR = '.science-home__project-row';
  const TRIGGER_SELECTOR = '.science-home__project-action';
  const MENU_SELECTOR = '.science-home__project-menu';
  const ITEM_SELECTOR = '[data-slot="dropdown-menu-item"]';
  const LABEL_SELECTOR = '[data-slot="dropdown-menu-item-label"]';
  const OWN_ATTR = 'data-os-reveal-project';
  const DEFAULT_LABEL = t('在文件资源管理器中打开项目文件夹', 'Open project folder in File Explorer');
  const REASON_UNRESOLVED = t('无法确定要打开的项目文件夹。', 'Could not identify the project folder to open.');
  const REASON_FAILED = t('无法打开项目文件夹，请稍后重试。', 'Could not open the project folder. Try again later.');
  const PENDING_TTL_MS = 1500;

  const menuBindings = new Map()
  let pendingTrigger = null
  let pendingTriggerAt = 0
  let syncQueued = false

  function labelText() {
    const value = reveal.labels && reveal.labels.openProject
    return typeof value === 'string' && value.trim() ? value.trim() : DEFAULT_LABEL
  }

  function setAttr(element, name, value) {
    if (element.getAttribute(name) !== value) element.setAttribute(name, value)
  }

  function removeAttr(element, name) {
    if (element.hasAttribute(name)) element.removeAttribute(name)
  }

  function rowProjectID(row) {
    if (!row) return ''
    const holder = row.hasAttribute('data-project') ? row : row.querySelector('[data-project]')
    const value = holder && holder.getAttribute('data-project')
    return typeof value === 'string' ? value.trim() : ''
  }

  function isTriggerOpen(trigger) {
    if (!trigger || !trigger.isConnected) return false
    if (trigger.hasAttribute('data-disabled')) return false
    if (trigger.getAttribute('aria-expanded') === 'false') return false
    return trigger.getAttribute('aria-expanded') === 'true' || trigger.getAttribute('data-state') === 'open'
  }

  function isMenuClosed(menu) {
    if (!menu || !menu.isConnected) return true
    if (menu.hasAttribute('data-closed')) return true
    if (menu.getAttribute('data-state') === 'closed') return true
    if (menu.getAttribute('data-expanded') === 'false') return true
    return false
  }

  function findTriggerByMenuID(menu) {
    if (!menu || !menu.id) return null
    const controls = Array.from(document.querySelectorAll('[aria-controls]'))
    for (const element of controls) {
      if (element.getAttribute('aria-controls') !== menu.id) continue
      if (element.matches(TRIGGER_SELECTOR)) return element
      const row = element.closest(ROW_SELECTOR)
      const trigger = row?.querySelector(TRIGGER_SELECTOR) || element.querySelector?.(TRIGGER_SELECTOR)
      if (trigger) return trigger
    }
    return null
  }

  function openTriggers() {
    return Array.from(document.querySelectorAll(TRIGGER_SELECTOR))
      .filter(trigger => isTriggerOpen(trigger) && trigger.closest(ROW_SELECTOR))
  }

  function isTriggerBoundToOther(trigger, menu) {
    for (const [boundMenu, binding] of menuBindings) {
      if (boundMenu === menu || !boundMenu.isConnected) continue
      if (binding.trigger === trigger) return true
    }
    return false
  }

  function freshPendingTrigger(menu) {
    if (!pendingTrigger || !pendingTrigger.isConnected) return null
    if (Date.now() - pendingTriggerAt > PENDING_TTL_MS) return null
    if (!isTriggerOpen(pendingTrigger)) return null
    if (!pendingTrigger.closest(ROW_SELECTOR)) return null
    if (isTriggerBoundToOther(pendingTrigger, menu)) return null
    return pendingTrigger
  }

  function bindingFor(menu) {
    let binding = menuBindings.get(menu)
    if (!binding) {
      binding = {
        trigger: null,
        row: null,
        projectID: '',
        inactive: false,
        item: null,
        appendedDisabled: null,
        appendAttempts: 0,
        pending: false,
        retryTimer: 0,
      }
      menuBindings.set(menu, binding)
    }
    return binding
  }

  function resolveMenuTarget(menu) {
    if (!menu || !menu.isConnected) return null
    const closed = isMenuClosed(menu)
    let binding = menuBindings.get(menu) || null
    const idTrigger = findTriggerByMenuID(menu)
    if (idTrigger) {
      if (!binding || binding.trigger !== idTrigger) {
        binding = bindingFor(menu)
        binding.trigger = idTrigger
        binding.row = idTrigger.closest(ROW_SELECTOR)
        binding.inactive = false
      }
    } else if (!binding || !binding.trigger?.isConnected || !binding.row?.isConnected) {
      let trigger = null
      if (!closed) {
        const pending = freshPendingTrigger(menu)
        if (pending) {
          trigger = pending
        } else {
          const free = openTriggers().filter(candidate => !isTriggerBoundToOther(candidate, menu))
          if (free.length === 1) trigger = free[0]
        }
      }
      if (trigger) {
        binding = bindingFor(menu)
        binding.trigger = trigger
        binding.row = trigger.closest(ROW_SELECTOR)
        binding.inactive = false
      } else if (binding && (!binding.trigger?.isConnected || !binding.row?.isConnected)) {
        binding.trigger = null
        binding.row = null
        return null
      }
    }
    if (!binding || !binding.trigger) return null
    if (closed) {
      binding.inactive = true
      return null
    }
    if (binding.inactive) {
      if (!isTriggerOpen(binding.trigger)) {
        const pending = freshPendingTrigger(menu)
        const free = openTriggers().filter(candidate =>
          candidate !== binding.trigger && !isTriggerBoundToOther(candidate, menu))
        const next = pending || (free.length === 1 ? free[0] : null)
        if (!next) return null
        binding.trigger = next
        binding.row = next.closest(ROW_SELECTOR)
        binding.inactive = false
      } else {
        binding.inactive = false
      }
    }
    if (!isTriggerOpen(binding.trigger)) return null
    const row = binding.trigger.closest(ROW_SELECTOR)
    if (!row) return null
    binding.row = row
    const projectID = rowProjectID(row)
    if (!projectID) return null
    return { row, trigger: binding.trigger, projectID, menu }
  }

  function pickTemplate(menu) {
    const items = Array.from(menu.querySelectorAll(`${ITEM_SELECTOR}, [role="menuitem"]`))
      .filter(item => item.closest(MENU_SELECTOR) === menu)
      .filter(item =>
        !item.hasAttribute('data-os-reveal-item') &&
        !item.hasAttribute('data-os-pd-menu-item') &&
        !item.hasAttribute(OWN_ATTR))
    return items.find(item =>
      item.querySelector(LABEL_SELECTOR) &&
      !item.hasAttribute('data-highlighted') &&
      !item.hasAttribute('data-disabled')) ||
      items.find(item => item.querySelector(LABEL_SELECTOR)) ||
      items[0] ||
      null
  }

  function findOwnedItem(menu) {
    const owned = Array.from(menu.querySelectorAll(`[${OWN_ATTR}]`))
      .filter(item => item.closest(MENU_SELECTOR) === menu)
    for (let index = 1; index < owned.length; index++) owned[index].remove()
    return owned[0] || null
  }

  function markOwnedItem(item, binding) {
    if (!item.hasAttribute('data-os-reveal-item')) setAttr(item, 'data-os-reveal-item', 'openProject')
    setAttr(item, OWN_ATTR, '')
    setAttr(item, 'data-no-translate', '')
    setAttr(item, 'translate', 'no')
    if (item.getAttribute('role') !== 'menuitem') setAttr(item, 'role', 'menuitem')
    if (!item.hasAttribute('tabindex')) setAttr(item, 'tabindex', '-1')
    binding.item = item
  }

  function claimAppendedItem(menu, binding, target) {
    const label = labelText()
    const candidates = Array.from(menu.querySelectorAll('[data-os-reveal-item]'))
      .filter(item => item.closest(MENU_SELECTOR) === menu)
      .filter(item =>
        !item.hasAttribute(OWN_ATTR) &&
        !item.hasAttribute('data-os-pd-menu-item') &&
        !item.hasAttribute('data-os-reveal-separator'))
    if (!candidates.length) return null
    let item = candidates.find(item => item.getAttribute('data-os-reveal-action') === 'openProject') || null
    if (!item) {
      item = candidates.find(candidate => {
        if (candidate.getAttribute('role') && candidate.getAttribute('role') !== 'menuitem') return false
        const labelEl = candidate.querySelector(LABEL_SELECTOR)
        return ((labelEl ? labelEl.textContent : candidate.textContent) || '').trim() === label
      }) || null
    }
    if (!item) return null
    binding.appendedDisabled = !target
    markOwnedItem(item, binding)
    return item
  }

  function updateItemState(item, target) {
    if (!item) return
    if (target) {
      removeAttr(item, 'data-disabled')
      removeAttr(item, 'aria-disabled')
      removeAttr(item, 'aria-description')
      removeAttr(item, 'title')
      return
    }
    setAttr(item, 'data-disabled', '')
    setAttr(item, 'aria-disabled', 'true')
    setAttr(item, 'aria-description', REASON_UNRESOLVED)
    setAttr(item, 'title', REASON_UNRESOLVED)
    removeAttr(item, 'data-highlighted')
  }

  function notifyError(message) {
    const current = window.__osReveal
    if (!current || typeof current.toast !== 'function') return
    try {
      current.toast(message || REASON_FAILED, 'error')
    } catch {}
  }

  function errorMessage(error) {
    const message = error && typeof error.message === 'string' ? error.message.trim() : ''
    const chinese = /[\u3400-\u9fff]/u.test(message)
    return message && (LOCALE === 'zh' || !chinese) ? message : REASON_FAILED
  }

  async function runOpenProject(menu, binding) {
    let projectID = ''
    if (menu.isConnected && !isMenuClosed(menu)) {
      const resolved = resolveMenuTarget(menu)
      if (resolved && resolved.projectID) {
        projectID = resolved.projectID
        binding.projectID = projectID
      }
    }
    if (!projectID) {
      const item = binding.item
      const disabled = Boolean(item) && (
        item.hasAttribute('data-disabled') ||
        item.getAttribute('aria-disabled') === 'true' ||
        item.hasAttribute('disabled'))
      if (!disabled) projectID = binding.projectID || ''
    }
    if (!projectID) {
      scheduleSync()
      return
    }
    const files = window.__osFiles
    if (!files || typeof files.openProject !== 'function') {
      notifyError(REASON_FAILED)
      return
    }
    let result
    try {
      result = await files.openProject({ projectID })
    } catch (error) {
      notifyError(errorMessage(error))
      return
    }
    if (!result || result.ok !== true) {
      const reason = result && typeof result.reason === 'string' && result.reason.trim()
        ? result.reason.trim()
        : REASON_FAILED
      notifyError(reason)
    }
  }

  function createAction(menu, binding, target) {
    const label = labelText()
    return {
      id: 'openProject',
      label,
      disabled: !target,
      reason: target ? undefined : REASON_UNRESOLVED,
      projectID: target ? target.projectID : '',
      run: () => runOpenProject(menu, binding),
    }
  }

  function requestAppend(menu, binding, target) {
    const action = createAction(menu, binding, target)
    const template = pickTemplate(menu)
    const options = template ? { template } : undefined
    try {
      reveal.appendItems(menu, [action], options)
    } catch {
      return false
    }
    return true
  }

  function checkMenu(menu) {
    if (!menu || !menu.isConnected) return
    const target = resolveMenuTarget(menu)
    const binding = bindingFor(menu)
    let item = findOwnedItem(menu)
    if (!item) item = claimAppendedItem(menu, binding, target)
    if (item && binding.pending) {
      binding.pending = false
      binding.appendAttempts = 0
    }
    if (item && binding.appendedDisabled === null) {
      binding.appendedDisabled = item.hasAttribute('data-disabled') ||
        item.getAttribute('aria-disabled') === 'true'
    }
    if (item && binding.appendedDisabled === true && target) {
      item.remove()
      binding.item = null
      binding.appendedDisabled = null
      item = null
    }
    if (!item) {
      if (binding.pending) return
      binding.appendAttempts += 1
      const requested = requestAppend(menu, binding, target)
      if (requested) binding.pending = true
      item = claimAppendedItem(menu, binding, target)
      if (item) {
        binding.pending = false
        binding.appendAttempts = 0
      } else if (requested) {
        return
      } else if (binding.appendAttempts < 2 && !binding.retryTimer) {
        binding.retryTimer = window.setTimeout(() => {
          binding.retryTimer = 0
          scheduleSync()
        }, 0)
        return
      } else {
        return
      }
    }
    binding.projectID = target ? target.projectID : ''
    updateItemState(item, target)
  }

  function sync() {
    for (const [menu, binding] of Array.from(menuBindings)) {
      if (!menu.isConnected) {
        if (binding.retryTimer) {
          try { window.clearTimeout(binding.retryTimer) } catch {}
        }
        menuBindings.delete(menu)
      }
    }
    const menus = Array.from(document.querySelectorAll(MENU_SELECTOR))
    for (const menu of menus) checkMenu(menu)
  }

  function scheduleSync() {
    if (syncQueued) return
    syncQueued = true
    const run = () => {
      syncQueued = false
      sync()
    }
    if (typeof queueMicrotask === 'function') queueMicrotask(run)
    else Promise.resolve().then(run)
  }

  function rememberTrigger(event) {
    const target = event.target
    if (!target || typeof target.closest !== 'function') return
    const trigger = target.closest(TRIGGER_SELECTOR)
    if (!trigger) return
    pendingTrigger = trigger
    pendingTriggerAt = Date.now()
    scheduleSync()
  }

  function relevantRecord(record) {
    if (record.type === 'attributes') {
      const target = record.target
      if (!target || target.nodeType !== 1) return false
      return Boolean(
        target.matches?.(MENU_SELECTOR) ||
        target.matches?.(TRIGGER_SELECTOR) ||
        target.matches?.(ROW_SELECTOR) ||
        target.closest?.(MENU_SELECTOR) ||
        target.closest?.(TRIGGER_SELECTOR) ||
        target.closest?.(ROW_SELECTOR),
      )
    }
    if (record.type === 'childList') {
      for (const node of [...record.addedNodes, ...record.removedNodes]) {
        if (node.nodeType !== 1) continue
        if (node.matches?.(MENU_SELECTOR) ||
            node.matches?.(ROW_SELECTOR) ||
            node.matches?.(TRIGGER_SELECTOR) ||
            node.querySelector?.(MENU_SELECTOR) ||
            node.querySelector?.(ROW_SELECTOR) ||
            node.querySelector?.(TRIGGER_SELECTOR)) return true
      }
      const target = record.target
      if (!target || target.nodeType !== 1) return false
      return Boolean(
        target.matches?.(MENU_SELECTOR) ||
        target.closest?.(MENU_SELECTOR) ||
        target.matches?.(ROW_SELECTOR) ||
        target.closest?.(ROW_SELECTOR) ||
        target.matches?.(TRIGGER_SELECTOR) ||
        target.closest?.(TRIGGER_SELECTOR),
      )
    }
    return false
  }

  function boot() {
    document.addEventListener('pointerdown', rememberTrigger, true)
    document.addEventListener('click', rememberTrigger, true)
    document.addEventListener('keydown', rememberTrigger, true)
    document.addEventListener('focusin', rememberTrigger, true)
    const root = document.documentElement
    if (root) {
      const observer = new MutationObserver(records => {
        for (const record of records) {
          if (!relevantRecord(record)) continue
          scheduleSync()
          break
        }
      })
      observer.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          'aria-controls',
          'aria-expanded',
          'data-state',
          'data-project',
          'data-expanded',
          'data-closed',
          'id',
        ],
      })
    }
    sync()
  }

  if (document.documentElement && document.body) {
    boot()
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true })
  } else {
    boot()
  }
})()
