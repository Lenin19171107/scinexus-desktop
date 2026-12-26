async function fillPrompt(text) {
  const WAIT_MS = 3000
  const POLL_MS = 50
  const COMPOSER_SELECTOR = '.workspace-composer'
  const INPUT_SELECTOR = '[data-component="prompt-input"]'
  const EDITOR_SELECTOR = '.workspace-composer__editor'
  const DRAFT_ATTACHMENT_SELECTOR = '.workspace-composer__context, .workspace-composer__attachments, .workspace-composer__attachment, [data-attachment-status]'
  const RUNNING_SELECTOR = '[data-composer-action="stop"]'

  const fail = (code) => ({ ok: false, code })
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  if (typeof text !== 'string' || !text.trim() || text.includes('\0')) return fail('failed')
  const value = text.replace(/\r\n?/g, '\n')
  const expected = value.replace(/\u200B/g, '')

  function contains(container, node) {
    return Boolean(container && node && typeof container.contains === 'function' && (node === container || container.contains(node)))
  }

  function isVisible(element) {
    if (!element || element.isConnected !== true || typeof element.getAttribute !== 'function') return false
    let current = element
    while (current && current.nodeType === 1) {
      if (current.hasAttribute('hidden') || current.hasAttribute('inert') || current.inert === true || current.getAttribute('aria-hidden') === 'true') {
        return false
      }
      const style = window.getComputedStyle(current)
      if (style && (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || style.contentVisibility === 'hidden' || style.opacity === '0')) {
        return false
      }
      if (current === document.documentElement) break
      current = current.parentElement
    }
    if (document.visibilityState === 'visible' && typeof element.getClientRects === 'function') {
      const rects = element.getClientRects()
      if (rects && rects.length === 0) return false
    }
    return true
  }

  function visibleComposers() {
    const pairs = []
    const seen = new Set()
    for (const composer of Array.from(document.querySelectorAll(COMPOSER_SELECTOR))) {
      if (!isVisible(composer)) continue
      for (const editor of Array.from(composer.querySelectorAll(INPUT_SELECTOR))) {
        if (seen.has(editor) || typeof editor.closest !== 'function' || editor.closest(COMPOSER_SELECTOR) !== composer) continue
        if (!isVisible(editor)) continue
        seen.add(editor)
        pairs.push({ composer, editor })
      }
    }
    return pairs
  }

  function preferredPair(pairs) {
    const active = document.activeElement
    if (active) {
      const activeHits = pairs.filter((pair) => contains(pair.composer, active))
      if (activeHits.length === 1) return activeHits[0]
    }
    let selection = null
    try {
      selection = window.getSelection()
    } catch {
      selection = null
    }
    if (selection && selection.rangeCount > 0) {
      const anchor = selection.anchorNode
      const selectionHits = pairs.filter((pair) => contains(pair.editor, anchor))
      if (selectionHits.length === 1) return selectionHits[0]
    }
    return null
  }

  function blockedReason(pair) {
    const attribute = pair.editor.getAttribute('contenteditable')
    const editable = attribute !== null && ['', 'true', 'plaintext-only'].includes(attribute.trim().toLowerCase())
    if (!editable) return 'busy'
    let current = pair.editor
    while (current && current.nodeType === 1) {
      if (current.getAttribute('aria-busy') === 'true' || current.getAttribute('aria-disabled') === 'true') return 'busy'
      if (current === pair.composer) break
      current = current.parentElement
    }
    const modeHost = pair.editor.closest(EDITOR_SELECTOR) || pair.composer.querySelector(EDITOR_SELECTOR)
    const mode = modeHost && modeHost.getAttribute('data-composer-mode')
    if (mode && mode.toLowerCase() !== 'normal') return 'mode'
    if (pair.composer.querySelector(RUNNING_SELECTOR)) return 'busy'
    return null
  }

  function hasDraft(pair) {
    if (pair.composer.querySelector(DRAFT_ATTACHMENT_SELECTOR)) return true
    for (const node of Array.from(pair.editor.childNodes)) {
      if (node.nodeType === 3) {
        if ((node.data || '').replace(/\u200B/g, '').length > 0) return true
      } else if (node.nodeType === 1) {
        return true
      }
    }
    return false
  }

  function createInputEvent(type, data) {
    let event = null
    if (typeof window.InputEvent === 'function') {
      try {
        event = new window.InputEvent(type, {
          bubbles: true,
          cancelable: type === 'beforeinput',
          composed: true,
          inputType: 'insertText',
          data,
          isComposing: false,
        })
      } catch {
        event = null
      }
    }
    if (!event) {
      event = new window.Event(type, { bubbles: true, cancelable: type === 'beforeinput', composed: true })
    }
    try {
      if (event.inputType !== 'insertText') Object.defineProperty(event, 'inputType', { configurable: true, value: 'insertText' })
      if (event.data !== data) Object.defineProperty(event, 'data', { configurable: true, value: data })
    } catch {}
    return event
  }

  function createTextFragment(input) {
    const fragment = document.createDocumentFragment()
    const lines = input.split('\n')
    lines.forEach((line, index) => {
      if (line) fragment.appendChild(document.createTextNode(line))
      else if (lines.length > 1) fragment.appendChild(document.createTextNode('\u200B'))
      if (index < lines.length - 1) fragment.appendChild(document.createElement('br'))
    })
    return fragment
  }

  function placeCaretAtEnd(editor) {
    try {
      editor.focus({ preventScroll: true })
    } catch {
      try {
        editor.focus()
      } catch {
        return false
      }
    }
    if (document.activeElement !== editor && !contains(editor, document.activeElement)) return false
    let selection = null
    try {
      selection = window.getSelection()
    } catch {
      return false
    }
    if (!selection) return false
    try {
      const range = document.createRange()
      range.selectNodeContents(editor)
      range.collapse(false)
      selection.removeAllRanges()
      selection.addRange(range)
      return selection.rangeCount > 0 && contains(editor, selection.getRangeAt(0).startContainer)
    } catch {
      return false
    }
  }

  function textFromNodes(nodes) {
    let output = ''
    const visit = (node) => {
      if (node.nodeType === 3) {
        output += node.data || ''
        return
      }
      if (node.nodeType !== 1) return
      if (node.tagName === 'BR') {
        output += '\n'
        return
      }
      for (const child of Array.from(node.childNodes || [])) visit(child)
    }
    const list = Array.from(nodes)
    list.forEach((node, index) => {
      const isBlock = node.nodeType === 1 && (node.tagName === 'DIV' || node.tagName === 'P')
      visit(node)
      if (isBlock && index < list.length - 1) output += '\n'
    })
    return output.replace(/\r\n?/g, '\n').replace(/\u200B/g, '')
  }

  function readEditorText(editor) {
    return textFromNodes(editor.childNodes)
  }

  function restoreNodes(editor, originalNodes) {
    while (editor.firstChild) editor.removeChild(editor.firstChild)
    for (const node of originalNodes) editor.appendChild(node.cloneNode(true))
    editor.dispatchEvent(createInputEvent('input', ''))
  }

  function insertWithRange(editor, input) {
    let selection = null
    try {
      selection = window.getSelection()
    } catch {
      return false
    }
    if (!selection || selection.rangeCount === 0) return false
    const range = selection.getRangeAt(0)
    if (!range.collapsed || !contains(editor, range.commonAncestorContainer)) return false
    const beforeInput = createInputEvent('beforeinput', input)
    if (!editor.dispatchEvent(beforeInput)) return false
    const fragment = createTextFragment(input)
    const last = fragment.lastChild
    try {
      range.insertNode(fragment)
    } catch {
      return false
    }
    if (last) {
      try {
        const caret = document.createRange()
        if (last.nodeType === 3) {
          const data = last.data || ''
          caret.setStart(last, data === '\u200B' ? 0 : data.length)
        } else {
          caret.setStartAfter(last)
        }
        caret.collapse(true)
        selection.removeAllRanges()
        selection.addRange(caret)
      } catch {}
    }
    editor.dispatchEvent(createInputEvent('input', input))
    return true
  }

  function insert(pair) {
    const { composer, editor } = pair
    const reason = blockedReason(pair)
    if (reason) return fail('busy')
    if (hasDraft(pair)) return fail('draft')
    const originalNodes = Array.from(editor.childNodes, (node) => node.cloneNode(true))
    if (!placeCaretAtEnd(editor)) return fail('failed')

    let insertedNatively = false
    if (typeof document.execCommand === 'function') {
      try {
        insertedNatively = document.execCommand('insertText', false, value) === true
      } catch {
        insertedNatively = false
      }
    }
    if (insertedNatively && readEditorText(editor) === expected) return { ok: true }

    restoreNodes(editor, originalNodes)
    if (!placeCaretAtEnd(editor)) return fail('failed')
    const inserted = insertWithRange(editor, value)
    if (inserted && readEditorText(editor) === expected) return { ok: true }
    restoreNodes(editor, originalNodes)
    return fail('failed')
  }

  const deadline = Date.now() + WAIT_MS
  for (;;) {
    const pairs = visibleComposers()
    if (pairs.length === 0) {
      if (Date.now() >= deadline) return fail('no-editor')
      await sleep(POLL_MS)
      continue
    }

    let target = preferredPair(pairs)
    if (!target && pairs.length === 1) target = pairs[0]
    if (!target) {
      const usable = pairs.filter((pair) => !blockedReason(pair) && !hasDraft(pair))
      if (usable.length === 1) target = usable[0]
      else if (usable.length > 1) return fail('failed')
      else if (pairs.every((pair) => blockedReason(pair) === 'mode')) return fail('busy')
      else if (pairs.every((pair) => !blockedReason(pair) && hasDraft(pair))) return fail('draft')
      else target = pairs[0]
    }

    const reason = blockedReason(target)
    if (reason === 'mode') return fail('busy')
    if (reason === 'busy') {
      if (Date.now() >= deadline) return fail('busy')
      await sleep(POLL_MS)
      continue
    }
    if (hasDraft(target)) return fail('draft')
    return insert(target)
  }
}
