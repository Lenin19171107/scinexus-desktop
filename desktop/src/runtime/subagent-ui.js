// Injected into every OpenScience workspace window. Uses window.__osAgents only
// to label delegated sessions and task cards; it never changes message text.
;(() => {
  const bridge = window.__osAgents
  if (!bridge || typeof bridge.get !== 'function' || typeof bridge.list !== 'function' || typeof bridge.onChange !== 'function') return
  if (window !== window.top || window.__openscienceSubagentUi) return
  window.__openscienceSubagentUi = true

  const LOCALE = bridge.locale === 'en' ? 'en' : 'zh'
  const COPY = {
    zh: {
      topLabel: '子体类型、模型与推理强度',
      workerLabel: '子体模型与推理强度',
      effortOff: '关闭',
    },
    en: {
      topLabel: 'Subagent type, model, and reasoning effort',
      workerLabel: 'Subagent model and reasoning effort',
      effortOff: 'Off',
    },
  }[LOCALE]
  const STYLE_ID = 'openscience-subagent-ui-style'
  const UI_ATTRIBUTE = 'data-os-subagent-ui'
  const HOST_ATTRIBUTE = 'data-os-subagent-host'
  const REPLACED_ATTRIBUTE = 'data-os-subagent-replaced'
  const TOP_SELECTOR = '.session-delegated-bar'
  const WORKER_SELECTOR = '.session-worker-readonly'
  const CARD_SELECTOR = '[data-component="delegation-card"]'
  const MODEL_SLOT_SELECTOR = '[data-slot="delegation-subline"], [data-slot="delegation-model"]'
  const EFFORT_SCOPE_SELECTOR = '[data-model-effort-chip], [data-model-option="effort"]'
  const EFFORT_CHIP_SELECTOR = '[data-model-effort-chip]'
  const EFFORT_OFF_PATTERN = /^(\s*)(?:Off|关闭)(\s*)$/i

  const STYLES = `
.os-subagent-top-badge {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  flex: 0 1 auto;
  min-width: 0;
  max-width: min(360px, 44vw);
  height: 24px;
  padding: 0 9px;
  overflow: hidden;
  border: 1px solid var(--color-border-weak, var(--color-border, rgba(128, 128, 128, 0.24)));
  border-radius: 999px;
  background: var(--color-surface-raised, var(--color-surface-weak, rgba(128, 128, 128, 0.08)));
  color: var(--color-text-secondary, var(--color-text-muted, currentColor));
  font-family: var(--font-family-sans, ui-sans-serif, system-ui, sans-serif);
  font-size: 12px;
  font-weight: var(--font-weight-medium, 500);
  line-height: 1;
  letter-spacing: 0.01em;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.session-worker-readonly[${HOST_ATTRIBUTE}="worker"] {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 12px;
  row-gap: 8px;
}
.session-worker-readonly[${HOST_ATTRIBUTE}="worker"] > button {
  justify-self: end;
  align-self: center;
}
.os-subagent-modelbar {
  grid-column: 1 / -1;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  width: 100%;
  min-width: 0;
  min-height: 30px;
  padding: 6px 11px;
  border: 1px solid var(--color-border-weak, var(--color-border, rgba(128, 128, 128, 0.24)));
  border-radius: 8px;
  background: var(--color-surface-raised, var(--color-surface-weak, rgba(128, 128, 128, 0.08)));
  color: var(--color-text-secondary, var(--color-text-muted, currentColor));
  font-family: var(--font-family-sans, ui-sans-serif, system-ui, sans-serif);
  font-size: 12px;
  font-weight: var(--font-weight-medium, 500);
  line-height: 1.35;
  letter-spacing: 0.015em;
}
.os-subagent-modelbar::before {
  content: "";
  display: block;
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  margin-right: 8px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.55;
}
.os-subagent-modelbar__text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.os-subagent-task-label {
  display: inline-block;
  max-width: min(300px, 44vw);
  overflow: hidden;
  color: var(--color-text-secondary, var(--color-text-muted, currentColor));
  font-weight: var(--font-weight-medium, 500);
  line-height: inherit;
  white-space: nowrap;
  text-overflow: ellipsis;
  vertical-align: bottom;
}
[${REPLACED_ATTRIBUTE}="true"] {
  display: none !important;
}
`

  let revision = 0
  let queued = false
  let currentSessionID = null
  let currentAgent = null
  let rootAgents = []
  let loadedGetKey = ''
  let loadedListKey = ''
  let getInFlight = ''
  let listInFlight = ''
  const trackedCards = new Map()
  const trackedEffortText = new Map()
  const trackedEffortAttributes = new Map()

  injectStyles()
  try {
    bridge.onChange(() => {
      revision++
      schedule()
    })
  } catch {
    // A broken bridge must not affect the workspace page.
  }
  if (document.documentElement) {
    new MutationObserver(() => schedule()).observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        'title',
        'aria-label',
        'data-call-id',
        'data-callid',
        'data-tool-call-id',
        'data-toolcall-id',
        'data-part-id',
        'data-partid',
      ],
    })
  }
  window.addEventListener('popstate', schedule)
  window.addEventListener('hashchange', schedule)
  reconcile()

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = STYLES
    const parent = document.head || document.documentElement
    if (parent) parent.appendChild(style)
  }

  function schedule() {
    if (queued) return
    queued = true
    Promise.resolve().then(() => {
      queued = false
      reconcile()
    })
  }

  function text(value) {
    return typeof value === 'string' ? value.trim() : ''
  }

  function modelName(agent) {
    return text(agent.modelShort) || text(agent.model)
  }

  function effortName(agent) {
    return text(agent.effortLabel) || text(agent.effort)
  }

  function folded(value) {
    return text(value).replace(/\s+/g, ' ').toLowerCase()
  }

  function readSessionID() {
    let pathname = ''
    let hash = ''
    try {
      pathname = typeof window.location.pathname === 'string' ? window.location.pathname : ''
      hash = typeof window.location.hash === 'string' ? window.location.hash : ''
    } catch {
      return null
    }
    for (const source of [pathname, hash]) {
      const match = /\/session\/([^/?#]+)\/?$/.exec(source)
      if (!match) continue
      let id = match[1]
      try {
        id = decodeURIComponent(id)
      } catch {
        // Keep the encoded segment if it is not valid percent encoding.
      }
      if (id && id !== 'new') return id
    }
    return null
  }

  function fullLabel(agent) {
    if (!agent || typeof agent !== 'object') return ''
    const explicit = text(agent.label)
    if (explicit) return explicit
    return [text(agent.typeLabel) || text(agent.type), modelName(agent), effortName(agent)]
      .filter(Boolean)
      .join(' · ')
  }

  function modelBarLabel(agent) {
    if (!agent || typeof agent !== 'object') return ''
    return [modelName(agent), effortName(agent)]
      .filter(Boolean)
      .join(' · ')
  }

  function normalizeAgent(value, expectedSessionID) {
    if (!value || typeof value !== 'object') return null
    if (typeof value.sessionID === 'string' && value.sessionID && value.sessionID !== expectedSessionID) return null
    if (!fullLabel(value) && !modelBarLabel(value)) return null
    return value
  }

  function normalizeList(value) {
    if (!Array.isArray(value)) return []
    return value.filter((agent) => agent && typeof agent === 'object' && text(agent.sessionID) && fullLabel(agent))
  }

  function getKey(sessionID) {
    return `${revision}\u0000${sessionID}`
  }

  async function loadAgent(sessionID, key) {
    getInFlight = key
    let value = null
    try {
      value = await bridge.get(sessionID)
    } catch {
      value = null
    }
    if (getInFlight === key) getInFlight = ''
    if (currentSessionID !== sessionID || getKey(sessionID) !== key) {
      schedule()
      return
    }
    currentAgent = normalizeAgent(value, sessionID)
    loadedGetKey = key
    applyUI()
  }

  async function loadList(sessionID, key) {
    listInFlight = key
    let value = []
    try {
      value = await bridge.list(sessionID)
    } catch {
      value = []
    }
    if (listInFlight === key) listInFlight = ''
    if (currentSessionID !== sessionID || getKey(sessionID) !== key) {
      schedule()
      return
    }
    rootAgents = normalizeList(value)
    loadedListKey = key
    applyUI()
  }

  function reconcile() {
    if (!document.documentElement) return
    syncEffortLabels()
    const sessionID = readSessionID()
    if (sessionID !== currentSessionID) {
      currentSessionID = sessionID
      currentAgent = null
      rootAgents = []
      loadedGetKey = ''
      loadedListKey = ''
      getInFlight = ''
      listInFlight = ''
      clearTaskCards()
      clearPageLabels()
    }
    if (!sessionID) {
      clearTaskCards()
      clearPageLabels()
      return
    }

    const key = getKey(sessionID)
    applyUI()
    if (loadedGetKey !== key && getInFlight !== key) loadAgent(sessionID, key)

    const cards = document.querySelectorAll(CARD_SELECTOR)
    if (cards.length > 0) {
      if (loadedListKey !== key && listInFlight !== key) loadList(sessionID, key)
    } else if (trackedCards.size > 0) {
      clearTaskCards()
    }
  }

  function applyUI() {
    if (!currentSessionID) return
    const agent = currentAgent && (!currentAgent.sessionID || currentAgent.sessionID === currentSessionID)
      ? currentAgent
      : null
    syncTopBadge(agent)
    syncWorkerModelBar(agent)
    syncTaskCards(rootAgents)
  }

  function createOwnedElement(tag, className, kind) {
    const element = document.createElement(tag)
    if (className) element.className = className
    element.setAttribute(UI_ATTRIBUTE, kind)
    element.setAttribute('lang', LOCALE === 'zh' ? 'zh-CN' : 'en')
    element.setAttribute('translate', 'no')
    element.setAttribute('data-no-translate', '')
    return element
  }

  function syncTopBadge(agent) {
    const label = fullLabel(agent)
    const bars = Array.from(document.querySelectorAll(TOP_SELECTOR))
    if (!label || bars.length === 0) {
      for (const node of document.querySelectorAll(`[${UI_ATTRIBUTE}="top"]`)) node.remove()
      return
    }
    const keep = new Set()
    for (const bar of bars) {
      let badge = Array.from(bar.querySelectorAll(`[${UI_ATTRIBUTE}="top"]`)).find((node) => node.closest(TOP_SELECTOR) === bar)
      if (!badge) {
        badge = createOwnedElement('div', 'os-subagent-top-badge', 'top')
        badge.setAttribute('role', 'note')
        badge.setAttribute('aria-label', COPY.topLabel)
      }
      if (badge.textContent !== label) badge.textContent = label
      if (badge.title !== label) badge.title = label
      const navigation = bar.querySelector('[role="navigation"]')
      const parent = navigation && navigation.parentElement
      if (parent && bar.contains(parent)) {
        if (badge.parentElement !== parent || badge.nextElementSibling !== navigation) {
          parent.insertBefore(badge, navigation)
        }
      } else if (badge.parentElement !== bar) {
        bar.appendChild(badge)
      }
      keep.add(badge)
    }
    for (const node of document.querySelectorAll(`[${UI_ATTRIBUTE}="top"]`)) {
      if (!keep.has(node)) node.remove()
    }
  }

  function syncWorkerModelBar(agent) {
    const label = modelBarLabel(agent)
    const regions = Array.from(document.querySelectorAll(WORKER_SELECTOR))
    if (!label || regions.length === 0) {
      for (const node of document.querySelectorAll(`[${UI_ATTRIBUTE}="worker"]`)) node.remove()
      for (const host of document.querySelectorAll(`[${HOST_ATTRIBUTE}="worker"]`)) host.removeAttribute(HOST_ATTRIBUTE)
      return
    }
    const keep = new Set()
    for (const region of regions) {
      region.setAttribute(HOST_ATTRIBUTE, 'worker')
      const owned = Array.from(region.children).filter((node) => node.getAttribute(UI_ATTRIBUTE) === 'worker')
      let bar = owned[0] || null
      for (let index = 1; index < owned.length; index++) owned[index].remove()
      if (!bar) {
        bar = createOwnedElement('div', 'os-subagent-modelbar', 'worker')
        bar.setAttribute('role', 'note')
        bar.setAttribute('aria-label', COPY.workerLabel)
        const value = document.createElement('span')
        value.className = 'os-subagent-modelbar__text'
        value.setAttribute('translate', 'no')
        value.setAttribute('data-no-translate', '')
        bar.appendChild(value)
        region.appendChild(bar)
      }
      let value = bar.querySelector('.os-subagent-modelbar__text')
      if (!value) {
        value = document.createElement('span')
        value.className = 'os-subagent-modelbar__text'
        value.setAttribute('translate', 'no')
        value.setAttribute('data-no-translate', '')
        bar.appendChild(value)
      }
      if (value.textContent !== label) value.textContent = label
      if (bar.title !== label) bar.title = label
      keep.add(bar)
    }
    for (const node of document.querySelectorAll(`[${UI_ATTRIBUTE}="worker"]`)) {
      if (!keep.has(node)) node.remove()
    }
    for (const host of document.querySelectorAll(`[${HOST_ATTRIBUTE}="worker"]`)) {
      if (!regions.includes(host)) host.removeAttribute(HOST_ATTRIBUTE)
    }
  }

  function findNativeModelNode(card) {
    const subline = card.querySelector('[data-slot="delegation-subline"]')
    if (subline) {
      for (const child of subline.children) {
        if (child.hasAttribute(UI_ATTRIBUTE) || child.hasAttribute('data-slot')) continue
        if (text(child.textContent).includes('/')) return child
      }
    }
    const workerModel = card.querySelector('[data-slot="delegation-model"]')
    if (workerModel) return workerModel
    return null
  }

  function cardTitle(card) {
    const title = card.querySelector('[data-slot="delegation-title"]')
    return title ? text(title.textContent) : ''
  }

  function agentIdentities(agent) {
    return [text(agent.callID), text(agent.partID)].filter(Boolean)
  }

  function cardIdentifiers(card) {
    const values = new Set()
    const collect = (element) => {
      if (!element || !element.hasAttributes()) return
      for (const attribute of Array.from(element.attributes)) {
        const value = text(attribute.value)
        if (!value) continue
        if (/(?:call|part).?id/i.test(attribute.name) || /^(?:call|task|prt)[_-]/i.test(value)) values.add(value)
      }
    }
    collect(card)
    const wrapper = card.closest('[data-component="tool-part-wrapper"]')
    if (wrapper && wrapper !== card) collect(wrapper)
    const holder = card.parentElement?.closest(
      '[data-call-id], [data-callid], [data-tool-call-id], [data-toolcall-id], [data-part-id], [data-partid]',
    )
    if (holder) collect(holder)
    for (const node of card.querySelectorAll(
      '[data-call-id], [data-callid], [data-tool-call-id], [data-toolcall-id], [data-part-id], [data-partid]',
    )) {
      collect(node)
    }
    return values
  }

  function agentHints(agent) {
    const hints = new Set()
    for (const key of ['description', 'taskDescription', 'taskTitle']) {
      const value = text(agent[key])
      if (value) hints.add(value)
    }
    if (Array.isArray(agent.tasks)) {
      for (const task of agent.tasks) {
        if (!task || typeof task !== 'object') continue
        for (const key of ['description', 'title', 'taskDescription']) {
          const value = text(task[key])
          if (value) hints.add(value)
        }
      }
    }
    return Array.from(hints)
  }

  function modelMatches(nativeModel, agent) {
    const native = folded(nativeModel)
    if (!native) return false
    const model = folded(agent.model)
    if (model && (native === model || native.endsWith(`/${model}`) || model.endsWith(`/${native}`))) return true
    const short = folded(agent.modelShort)
    return Boolean(short && native === short)
  }

  function typeMatches(nativeType, agent) {
    const native = folded(nativeType)
    if (!native) return false
    for (const candidate of [folded(agent.type), folded(agent.typeLabel)]) {
      if (!candidate) continue
      if (native === candidate) return true
      for (const suffix of ['subagent', 'agent', '子体', 'ai 助手', 'ai助手']) {
        if (native === `${candidate} ${suffix}` || native === `${candidate}${suffix}`) return true
      }
    }
    return false
  }

  function resolveUniqueCandidate(card, agents, modelNode, typeNode) {
    let candidates = agents.filter((agent) => modelMatches(modelNode ? modelNode.textContent : '', agent))
    if (candidates.length === 0) return null
    if (candidates.length > 1 && typeNode) {
      const narrowed = candidates.filter((agent) => typeMatches(typeNode.textContent, agent))
      if (narrowed.length > 0) candidates = narrowed
    }
    if (candidates.length === 1) return candidates[0]
    if (candidates.length > 1) {
      const first = fullLabel(candidates[0])
      if (first && candidates.every((agent) => fullLabel(agent) === first)) return candidates[0]
    }
    return null
  }

  function resolveAgentForCard(card, agents, modelNode, typeNode) {
    const identifiers = cardIdentifiers(card)
    if (identifiers.size > 0) {
      const byIdentifier = agents.filter((agent) => agentIdentities(agent).some((id) => identifiers.has(id)))
      if (byIdentifier.length === 1) return byIdentifier[0]
      if (byIdentifier.length > 1) return resolveUniqueCandidate(card, byIdentifier, modelNode, typeNode)
    }
    const title = cardTitle(card)
    if (title) {
      const byDescription = agents.filter((agent) => agentHints(agent).includes(title))
      if (byDescription.length === 1) return byDescription[0]
      if (byDescription.length > 1) return resolveUniqueCandidate(card, byDescription, modelNode, typeNode)
    }
    return resolveUniqueCandidate(card, agents, modelNode, typeNode)
  }

  function createTaskLabel() {
    const label = createOwnedElement('span', 'os-subagent-task-label', 'task-label')
    return label
  }

  function restoreCard(card) {
    if (!card) return
    const state = trackedCards.get(card)
    if (state && state.label && state.label.parentElement) state.label.remove()
    for (const node of card.querySelectorAll(`[${UI_ATTRIBUTE}="task-label"]`)) node.remove()
    for (const node of card.querySelectorAll(`[${REPLACED_ATTRIBUTE}]`)) node.removeAttribute(REPLACED_ATTRIBUTE)
    trackedCards.delete(card)
  }

  function clearTaskCards() {
    for (const card of Array.from(trackedCards.keys())) restoreCard(card)
    for (const node of document.querySelectorAll(`[${UI_ATTRIBUTE}="task-label"]`)) node.remove()
    for (const node of document.querySelectorAll(`[${REPLACED_ATTRIBUTE}]`)) node.removeAttribute(REPLACED_ATTRIBUTE)
  }

  function syncTaskCards(agents) {
    const cards = Array.from(document.querySelectorAll(CARD_SELECTOR))
    const present = new Set(cards)
    for (const card of Array.from(trackedCards.keys())) {
      if (!present.has(card) || !card.isConnected) restoreCard(card)
    }
    if (!currentSessionID || agents.length === 0) {
      for (const card of cards) restoreCard(card)
      return
    }
    for (const card of cards) {
      const modelNode = findNativeModelNode(card)
      const typeNode = card.querySelector('[data-slot="delegation-agent"]')
      const eligible = agents.filter((agent) => !text(agent.parentID) || text(agent.parentID) === currentSessionID)
      const agent = modelNode ? resolveAgentForCard(card, eligible, modelNode, typeNode) : null
      const labelText = fullLabel(agent)
      if (!modelNode || !labelText || !modelNode.parentElement) {
        restoreCard(card)
        continue
      }

      let state = trackedCards.get(card)
      if (!state || !state.label || !card.contains(state.label)) {
        restoreCard(card)
        const label = createTaskLabel()
        state = { label, modelNode, typeNode }
        trackedCards.set(card, state)
      }
      const { label } = state
      const parent = modelNode.parentElement
      if (label.textContent !== labelText) label.textContent = labelText
      if (label.title !== labelText) label.title = labelText

      for (const node of card.querySelectorAll(`[${REPLACED_ATTRIBUTE}]`)) {
        if (node !== modelNode && node !== typeNode) node.removeAttribute(REPLACED_ATTRIBUTE)
      }
      if (modelNode.getAttribute(REPLACED_ATTRIBUTE) !== 'true') modelNode.setAttribute(REPLACED_ATTRIBUTE, 'true')
      if (typeNode && typeNode !== modelNode && typeNode.getAttribute(REPLACED_ATTRIBUTE) !== 'true') {
        typeNode.setAttribute(REPLACED_ATTRIBUTE, 'true')
      }
      if (label.parentElement !== parent || label.previousElementSibling !== modelNode) {
        parent.insertBefore(label, modelNode.nextSibling)
      }
      state.modelNode = modelNode
      state.typeNode = typeNode
    }
  }

  function clearPageLabels() {
    for (const kind of ['top', 'worker']) {
      for (const node of document.querySelectorAll(`[${UI_ATTRIBUTE}="${kind}"]`)) node.remove()
    }
    for (const host of document.querySelectorAll(`[${HOST_ATTRIBUTE}="worker"]`)) host.removeAttribute(HOST_ATTRIBUTE)
  }

  function syncEffortAttributes(element) {
    if (!element.matches(EFFORT_CHIP_SELECTOR)) return
    let states = trackedEffortAttributes.get(element)
    if (!states) {
      states = new Map()
      trackedEffortAttributes.set(element, states)
    }
    for (const name of ['title', 'aria-label']) {
      const current = element.getAttribute(name)
      const state = states.get(name)
      if (state && current !== state.applied) states.delete(name)
      if (!current) continue
      if (states.has(name)) continue
      const next = localizeEffortAttribute(current)
      if (next === current) continue
      states.set(name, { source: current, applied: next })
      element.setAttribute(name, next)
    }
  }

  function syncEffortLabels() {
    for (const [node, state] of Array.from(trackedEffortText)) {
      const inScope = node.isConnected && node.parentElement && node.parentElement.closest(EFFORT_SCOPE_SELECTOR)
      if (!inScope) {
        if (node.data === state.applied) node.data = state.source
        trackedEffortText.delete(node)
      } else if (node.data !== state.applied) {
        trackedEffortText.delete(node)
      }
    }
    for (const root of document.querySelectorAll(EFFORT_SCOPE_SELECTOR)) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const state = trackedEffortText.get(node)
        if (state) {
          if (node.data === state.applied) continue
          trackedEffortText.delete(node)
        }
        const current = node.data
        const next = localizeEffortText(current)
        if (next === current) continue
        trackedEffortText.set(node, { source: current, applied: next })
        node.data = next
      }
      syncEffortAttributes(root)
    }
    for (const element of Array.from(trackedEffortAttributes.keys())) {
      if (!element.isConnected || !element.matches(EFFORT_CHIP_SELECTOR)) trackedEffortAttributes.delete(element)
    }
  }

  function localizeEffortAttribute(value) {
    return LOCALE === 'zh' ? value.replace(/\bOff\b/gi, COPY.effortOff) : value.replace(/关闭/g, COPY.effortOff)
  }

  function localizeEffortText(value) {
    const match = EFFORT_OFF_PATTERN.exec(value)
    return match ? `${match[1]}${COPY.effortOff}${match[2]}` : value
  }
})()
