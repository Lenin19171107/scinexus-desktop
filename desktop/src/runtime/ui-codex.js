// Injected into every OpenScience window before page scripts run. Supplies the
// 290px default only for sidebar keys with no saved width in the current scope.
;(() => {
  'use strict'
  const GUARD = '__openscienceUiCodex'
  if (window[GUARD]) return

  const DEFAULT_WIDTH = 290
  const V2_PREFIX = 'openscience-session-sidebar-v2:'
  const LEGACY_WIDTH = 'openscience-session-sidebar-width-v1'
  const LEGACY_COLLAPSED = 'openscience-session-sidebar-v1'

  let storage
  try {
    storage = window.localStorage
  } catch {
    return
  }
  if (!storage || typeof Storage !== 'function' || !Storage.prototype) return
  const proto = Storage.prototype
  const nativeGet = proto.getItem
  if (typeof nativeGet !== 'function') return
  window[GUARD] = true

  const keyPrefix = () => {
    const root = document.documentElement
    const base = root && root.dataset ? root.dataset.openscienceBasePath : ''
    return base ? `openscience@${base}:` : ''
  }
  const isSidebarKey = key => typeof key === 'string' && key.startsWith(keyPrefix() + V2_PREFIX)

  const hasLegacyWidth = () => {
    try {
      const raw = nativeGet.call(storage, LEGACY_WIDTH)
      return raw !== null && Number.isFinite(Number.parseFloat(raw))
    } catch {
      return false
    }
  }

  const legacyCollapsed = () => {
    try {
      return nativeGet.call(storage, LEGACY_COLLAPSED) === 'collapsed'
    } catch {
      return false
    }
  }

  proto.getItem = function (key) {
    const value = nativeGet.call(this, key)
    if (this !== storage || value !== null || !isSidebarKey(key)) return value
    if (hasLegacyWidth()) return value
    return JSON.stringify({ width: DEFAULT_WIDTH, collapsed: legacyCollapsed() })
  }
})()
