// Injected into the OpenScience workspace page (main world) before its own
// scripts run. Replaces visible English that exactly matches an entry in the
// local glossary; user content, code, terminal output and editors are skipped.
;(() => {
  if (window !== window.top || window.__openscienceZhDom) return
  window.__openscienceZhDom = true
  const data = __OPENSCIENCE_ZH_DATA__
  const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  function compile(exactEntries, patterns, numericPatterns = []) {
    const exact = new Map(Object.entries(exactEntries))
    const index = new Map()
    const addPattern = ([english, chinese], rank, numeric) => {
      const pieces = english.split(/\{(\d+)\}/)
      const groups = new Map()
      const plurals = new Set()
      let source = "^"
      let anchor = ""
      pieces.forEach((piece, position) => {
        if (position % 2) {
          if (!groups.has(piece)) groups.set(piece, (position + 1) / 2)
          if (numeric) {
            source += "(\\d+)"
          } else if (/\b(?:duplicate|file|finding|item|run|skill|turn)$/.test(pieces[position - 1])) {
            plurals.add(piece)
            source += "(s?)"
          } else {
            source += "(.*?)"
          }
        } else {
          source += escape(piece)
          if (piece.trim().length > anchor.length) anchor = piece.trim()
        }
      })
      const key = anchor.length < 3 ? "" : anchor.slice(0, 3)
      if (!index.has(key)) index.set(key, [])
      index.get(key).push({ rank, anchor, re: new RegExp(source + "$", "s"), groups, plurals, chinese })
    }
    patterns.forEach((pattern, rank) => addPattern(pattern, rank, false))
    numericPatterns.forEach((pattern, rank) => addPattern(pattern, patterns.length + rank, true))
    const search = (core) => {
      const direct = exact.get(core)
      if (direct !== undefined) return direct
      if (!index.size || core.length < 4) return
      const candidates = new Set(index.get(""))
      for (let offset = 0; offset <= core.length - 3; offset++) {
        const bucket = index.get(core.slice(offset, offset + 3))
        if (bucket) for (const pattern of bucket) candidates.add(pattern)
      }
      for (const pattern of [...candidates].sort((left, right) => left.rank - right.rank)) {
        if (!core.includes(pattern.anchor)) continue
        const match = pattern.re.exec(core)
        if (!match) continue
        return pattern.chinese.replace(/\{(\d+)\}/g, (token, id) => {
          if (pattern.plurals.has(id)) return ""
          return match[pattern.groups.get(id)] ?? token
        })
      }
      return undefined
    }
    search.exact = (core) => exact.get(core)
    return search
  }
  const lookup = compile(data.exact, data.patterns)
  const scopes = Object.entries(data.scoped ?? {}).map(([selector, value]) => ({
    selector,
    lookup: compile(value.exact ?? {}, value.patterns ?? [], value.numericPatterns ?? []),
  }))
  const skillDisplay = data.skillDisplay ?? {}
  const agentDisplay = data.agentDisplay ?? {}
  const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key)
  const skip = [
    '[data-component="markdown"]', '[data-component="user-message"]', '[data-component="text-part"]',
    '[data-component="reasoning-part"]', '[data-component="tool-output"]', '[data-component="shell-output"]',
    '[data-component="markdown-code"]', '[data-component="markdown-table"]', '[data-component="diff"]',
    '[data-component="write-content"]', '[data-component="edit-content"]', '[data-component="code"]',
    '[data-component="terminal"]', '[data-component="file-view"]', '[data-component="data-table"]',
    '[data-component="science-pdf"]', '[data-component="mol-structure"]',
    '[data-component="science-genome-track"]', '[data-component="prompt-input"]', ".cm-editor", ".xterm",
    ".atlas-file-notebook-output",
    ".terminal-surface", ".workspace-composer__slash-name", ".workspace-composer__at-preview",
    '.workspace-composer__at-row[data-at-key^="file:"] .workspace-composer__at-name',
    '.workspace-composer__at-row[data-at-key^="file:"] .workspace-composer__at-path',
    ".skills-workspace__meta", ".skills-workspace__title > strong", "pre", "code", "textarea", "script",
    "style", "noscript", ".monaco-editor", '[contenteditable]:not([contenteditable="false" i])',
    '[translate="no" i]', "[data-no-translate]",
    ".science-home__project-name strong", ".science-home__archived li > span:first-child",
    ".session-sidebar__project strong", ".session-sidebar__archived-row > span",
    ".workspace-tab__name", ".atlas-file-name", ".atlas-file-location", ".atlas-file-folders button",
    ".project-tree-list [role='treeitem']", ".project-tree-file", ".files-row__open",
    "[data-file-trash-name]", "[data-trash-name]", ".artifact-card__name",
    ".remote-view__name", ".remote-view__frame",
    ".files-source__button[data-source-kind='connected'] .files-source__name",
    ".files-menu__item[data-source-kind='connected'] .files-menu__label",
    ".files-workspace-switcher__tab[data-workspace-source='connected']",
    ".background-tasks__title", ".ar-queue__title", ".settings-nav__identity-name",
    ".server-dialog__name", ".provider-profiles__name strong", ".folder-picker__current-path",
    ".visual-pane__path", ".browser-downloads__path", ".files-connect__path",
    ".session-compaction__file",
  ].join(",")
  const textSkip = ".session-sidebar__session-title"
  const protectedAttributes = {
    title: ".atlas-file-identity, .workspace-session-tab:not([data-active='true']), .files-source__button[data-source-kind='connected'], .files-workspace-switcher__tab[data-workspace-source='connected']",
    "aria-label": ".session-sidebar__session-main[data-session-id], .workspace-tab[data-session-tab], .atlas-file-notebook, .remote-view, .files-source__button[data-source-kind='connected'], .files-workspace-switcher__tab[data-workspace-source='connected']",
  }
  const attributes = ["placeholder", "title", "aria-label"]
  const written = new WeakMap()
  const fragmentContainers = [
    ".workspace-composer__slash-detail",
    ".workspace-composer__at-path",
    ".skills-workspace__details",
  ].join(",")

  function allowedElement(element) {
    const barrier = element?.closest(skip)
    if (!barrier) return true
    if (!barrier.matches(".terminal-surface") || barrier.parentElement?.closest(skip)) return false
    return scopes.some((scope) => {
      const match = element.closest(scope.selector)
      return match !== null && barrier.contains(match)
    })
  }
  function protectedAttribute(element, name) {
    const selector = protectedAttributes[name]
    return Boolean(selector && element?.matches?.(selector))
  }
  function contextual(element) {
    if (!element) return undefined
    const detail = element.closest?.(".workspace-composer__slash-detail")
    if (detail) {
      const slashId = detail.closest(".workspace-composer__slash-row")?.getAttribute("data-slash-id") ?? ""
      if (slashId.startsWith("skill.")) {
        const slug = slashId.slice(6)
        if (owns(skillDisplay, slug) && skillDisplay[slug]?.slash) return skillDisplay[slug].slash
      }
    }
    const summary = element.closest?.(".skills-workspace__details")
    if (summary) {
      const slug = summary
        .closest(".skills-workspace__row")
        ?.querySelector(".skills-workspace__meta span")
        ?.textContent?.trim()
      if (slug && owns(skillDisplay, slug) && skillDisplay[slug]?.summary) return skillDisplay[slug].summary
    }
    const preview = element.closest?.(".workspace-composer__at-path")
    if (preview) {
      const key = preview.closest(".workspace-composer__at-row")?.getAttribute("data-at-key") ?? ""
      if (key.startsWith("agent:")) {
        const name = key.slice(6)
        if (owns(agentDisplay, name) && agentDisplay[name]?.preview) return agentDisplay[name].preview
      }
    }
    return undefined
  }
  function lookupValue(core, element) {
    const contextualResult = contextual(element)
    if (contextualResult !== undefined) {
      let exact = element?.closest(skip) ? undefined : lookup.exact(core)
      if (exact === undefined) {
        for (const scope of scopes) {
          if (!element?.closest(scope.selector)) continue
          exact = scope.lookup.exact(core)
          if (exact !== undefined) break
        }
      }
      return exact ?? contextualResult
    }
    let result
    for (const scope of scopes) {
      if (!element?.closest(scope.selector)) continue
      result = scope.lookup(core)
      if (result !== undefined) break
    }
    if (result === undefined && !element?.closest(skip)) result = lookup(core)
    return result
  }
  function translateFragments(element) {
    const container = element?.closest?.(fragmentContainers)
    if (!container) return false
    const nodes = []
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node)
    const filled = nodes.filter((node) => node.data.trim())
    if (!filled.length || (container.children.length === 0 && filled.length === 1)) return false
    const combined = container.textContent.trim().replace(/\s+/g, " ")
    const result = combined ? lookupValue(combined, container) : undefined
    if (result !== undefined) {
      const anchor = filled[0] ?? nodes[0]
      for (const node of nodes) {
        const next = node === anchor ? result : ""
        if (node.data === next) continue
        if (!written.has(node)) written.set(node, {})
        written.get(node).text = next
        node.data = next
      }
    }
    return true
  }
  function translate(value, element) {
    if (!value || value.length > 4096 || !/[A-Za-z]/.test(value)) return undefined
    const core = value.trim().replace(/\s+/g, " ")
    if (!core) return undefined
    const result = lookupValue(core, element)
    if (result === undefined) return undefined
    return value.match(/^\s*/)[0] + result + value.match(/\s*$/)[0]
  }
  function update(node, name, checkParents) {
    const value = name ? node.getAttribute(name) : node.data
    const field = name ?? "text"
    if (!value || written.get(node)?.[field] === value) return
    const element = name ? node : node.parentElement
    if (checkParents && !allowedElement(element)) return
    if (!name && element?.closest?.(textSkip)) return
    if (!name && translateFragments(element)) return
    if (name && protectedAttribute(element, name)) return
    const next = translate(value, element)
    if (next === undefined || next === value) return
    // Remember only our last output. Solid may reuse this node for another label.
    if (!written.has(node)) written.set(node, {})
    written.get(node)[field] = next
    if (name) node.setAttribute(name, next)
    else node.data = next
  }
  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) update(node, null, true)
    else if (node.hasAttributes()) {
      for (const name of attributes) update(node, name, true)
    }
  }
  function tree(root) {
    if (root.nodeType === Node.TEXT_NODE) return update(root, null, true)
    if (root.nodeType !== Node.ELEMENT_NODE) return
    const barrier = root.closest(skip)
    if (barrier && (!barrier.matches(".terminal-surface") || barrier.parentElement?.closest(skip))) return
    visit(root)
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: (node) =>
        node.nodeType === Node.ELEMENT_NODE && node.matches(skip) && !node.matches(".terminal-surface")
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    })
    for (let node = walker.nextNode(); node; node = walker.nextNode()) visit(node)
  }
  let body = document.body
  if (body) tree(body)
  new MutationObserver((records) => {
    if (!document.body) return
    if (document.body !== body) {
      body = document.body
      return tree(body)
    }
    const added = new Set()
    for (const { type, target, addedNodes, attributeName } of records) {
      if (type === "childList") {
        for (const node of addedNodes) added.add(node)
      } else if (body.contains(target)) {
        if (type === "attributes") update(target, attributeName, true)
        else if (target.nodeType === Node.TEXT_NODE) update(target, null, true)
      }
    }
    for (const node of added) {
      if (!body.contains(node)) continue
      let parent = node.parentElement
      while (parent && !added.has(parent)) parent = parent.parentElement
      if (!parent) tree(node)
    }
  }).observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: attributes,
  })
})()
