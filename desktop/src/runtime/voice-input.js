// Injected into every OpenScience workspace window. Adds a microphone control
// to the prompt composer and sends finished recordings through window.__osVoice.
;(() => {
  if (window !== window.top || window.__openscienceVoiceInput) return
  window.__openscienceVoiceInput = true

  const DEFAULT_SHORTCUT = 'Ctrl+Shift+M'
  const DEFAULT_MAX_SECONDS = 300
  const BRIDGE_WAIT_MS = 10000
  const BRIDGE_POLL_MS = 100
  const COMPOSER_SELECTOR = '.workspace-composer'
  const INPUT_SELECTOR = '[data-component="prompt-input"]'
  const CONTROLS_SELECTOR = '[data-slot="prompt-controls"], .workspace-composer__controls'
  const BUTTON_ATTRIBUTE = 'data-os-voice-button'
  const ERROR_ATTRIBUTE = 'data-os-voice-error'
  const STYLE_ID = 'openscience-voice-input-style'
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
  const MIME_CANDIDATES = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ]

  const STYLES = `
form.workspace-composer .workspace-composer__attach.os-voice-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  gap: 6px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-text-muted, #71717a);
  font-family: inherit;
  font-size: var(--font-size-small, 12px);
  font-weight: var(--font-weight-regular, 400);
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
}
form.workspace-composer .workspace-composer__attach.os-voice-button:disabled {
  cursor: progress;
  opacity: 0.72;
}
form.workspace-composer .workspace-composer__attach.os-voice-button[data-os-voice-state="recording"],
form.workspace-composer .workspace-composer__attach.os-voice-button[data-os-voice-state="recording"]:hover:not(:disabled),
form.workspace-composer .workspace-composer__attach.os-voice-button[data-os-voice-state="recording"]:focus-visible,
form.workspace-composer .workspace-composer__attach.os-voice-button[data-os-voice-state="recording"]:active:not(:disabled) {
  width: auto;
  min-width: 32px;
  padding: 0 9px;
  background: rgba(220, 38, 38, 0.12);
  color: var(--color-error, #dc2626);
  transform: none;
}
 form.workspace-composer .workspace-composer__attach.os-voice-button[data-os-voice-state="checking"],
 form.workspace-composer .workspace-composer__attach.os-voice-button[data-os-voice-state="requesting"],
form.workspace-composer .workspace-composer__attach.os-voice-button[data-os-voice-state="transcribing"] {
  width: auto;
  min-width: 32px;
  padding: 0 9px;
  background: var(--color-bg-subtle, var(--color-surface-raised-hover, rgba(128, 128, 128, 0.12)));
  color: var(--color-text-muted, #71717a);
  transform: none;
}
.os-voice-button .os-voice-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.os-voice-button .os-voice-icon svg {
  display: block;
  width: 16px;
  height: 16px;
}
.os-voice-button .os-voice-label {
  display: inline-block;
  font-variant-numeric: tabular-nums;
}
.os-voice-button [hidden],
.os-voice-error [hidden] {
  display: none !important;
}
.os-voice-button .os-voice-spinner {
  box-sizing: border-box;
  flex: none;
  width: 14px;
  height: 14px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: os-voice-spin 0.8s linear infinite;
}
@keyframes os-voice-spin {
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .os-voice-button .os-voice-spinner { animation-duration: 1.8s; }
}
.os-voice-error {
  display: flex;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  margin: 0 8px 8px;
  padding: 8px 10px;
  border: 1px solid rgba(220, 38, 38, 0.35);
  border-radius: var(--radius-sm, 6px);
  background: var(--color-surface-weak, var(--color-bg-subtle, rgba(128, 128, 128, 0.1)));
  color: var(--color-text, inherit);
  font-family: var(--font-family-sans, inherit);
  font-size: var(--font-size-small, 12px);
  font-weight: var(--font-weight-regular, 400);
  line-height: 1.45;
}
.os-voice-error-text {
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: anywhere;
}
.os-voice-retry {
  flex: none;
  padding: 4px 10px;
  border: 0;
  border-radius: var(--radius-sm, 6px);
  background: var(--color-surface-raised-hover, rgba(128, 128, 128, 0.16));
  color: var(--color-text, inherit);
  font: inherit;
  font-weight: var(--font-weight-medium, 500);
  cursor: pointer;
}
.os-voice-retry:hover {
  background: var(--color-bg-subtle, var(--color-surface-raised-hover, rgba(128, 128, 128, 0.24)));
}
.os-voice-retry:focus-visible {
  outline: 2px solid var(--color-focus-ring, var(--color-focus, currentColor));
  outline-offset: 2px;
}
`

  function waitForBridge() {
    return new Promise((resolve) => {
      const startedAt = Date.now()

      function inspectBridge() {
        const candidate = window.__osVoice
        if (!candidate) return null
        if (!candidate.config || candidate.config.enabled !== true) return false
        if (typeof candidate.transcribe === 'function' && typeof candidate.check === 'function') return candidate
        return null
      }

      const initial = inspectBridge()
      if (initial === false) {
        resolve(null)
        return
      }
      if (initial) {
        resolve(initial)
        return
      }

      const poll = setInterval(() => {
        const found = inspectBridge()
        if (found === false) {
          clearInterval(poll)
          resolve(null)
        } else if (found) {
          clearInterval(poll)
          resolve(found)
        } else if (Date.now() - startedAt >= BRIDGE_WAIT_MS) {
          clearInterval(poll)
          resolve(null)
        }
      }, BRIDGE_POLL_MS)
    })
  }

  function parseShortcut(specification) {
    if (typeof specification !== 'string' || !specification.trim()) return null
    const tokens = specification.split('+').map((token) => token.trim()).filter(Boolean)
    if (!tokens.length) return null
    let ctrl = false
    let shift = false
    let alt = false
    let meta = false
    let key = ''
    for (const token of tokens) {
      const lower = token.toLowerCase()
      if (lower === 'ctrl' || lower === 'control') ctrl = true
      else if (lower === 'shift') shift = true
      else if (lower === 'alt' || lower === 'option') alt = true
      else if (lower === 'meta' || lower === 'cmd' || lower === 'command' || lower === 'win' || lower === 'windows') meta = true
      else key = token
    }
    if (!key) return null
    let code = ''
    if (/^[a-z]$/i.test(key)) code = `Key${key.toUpperCase()}`
    else if (/^[0-9]$/.test(key)) code = `Digit${key}`
    return { ctrl, shift, alt, meta, key: key.toLowerCase(), code }
  }

  function activate(bridge) {
    const rawConfig = bridge.config && typeof bridge.config === 'object' ? bridge.config : {}
    const parsedConfiguredShortcut = parseShortcut(rawConfig.shortcut)
    const shortcut = parsedConfiguredShortcut || parseShortcut(DEFAULT_SHORTCUT)
    const shortcutLabel = parsedConfiguredShortcut ? rawConfig.shortcut.trim() : DEFAULT_SHORTCUT
    const rawMaxSeconds = rawConfig.maxSeconds
    const numericMaxSeconds = typeof rawMaxSeconds === 'string' ? Number(rawMaxSeconds) : rawMaxSeconds
    const maxSeconds = typeof numericMaxSeconds === 'number' && Number.isFinite(numericMaxSeconds) && numericMaxSeconds > 0
      ? numericMaxSeconds
      : DEFAULT_MAX_SECONDS
    const locale = rawConfig.locale === 'en' ? 'en' : 'zh'
    const t = (zh, en) => locale === 'en' ? en : zh

    function voiceErrorText(result, fallbackZh, fallbackEn) {
      const code = result && typeof result.code === 'string' ? result.code : ''
      const status = result && Number.isInteger(result.status) ? result.status : 0
      const zhStatus = status ? `（HTTP ${status}）` : ''
      const enStatus = status ? ` (HTTP ${status})` : ''
      switch (code) {
        case 'disabled':
          return t('语音输入已关闭，请在设置中开启语音转写服务。', 'Voice input is off. Enable a transcription service in Settings.')
        case 'url':
          return t('语音转写服务地址无效或尚未填写，请在设置中检查。', 'The transcription service URL is invalid or missing. Check it in Settings.')
        case 'insecure':
          return t('语音转写服务地址必须使用 https；只有本机地址才能使用 http。请在设置中检查。', 'The transcription service URL must use https; only loopback addresses may use http. Check it in Settings.')
        case 'missing':
          return t('尚未保存语音转写服务密钥。如果所选服务需要密钥，请在设置中填写。', 'No transcription service key is saved. If your service requires one, add it in Settings.')
        case 'key':
          return t('语音转写服务的密钥为空或格式无效，请在设置中检查。', 'The transcription service key is empty or invalid. Check it in Settings.')
        case 'secure':
          return t('系统安全存储不可用，无法读取加密密钥。', 'System secure storage is unavailable, so the encrypted key cannot be read.')
        case 'corrupt':
          return t('已保存的密钥无法解密，请在设置中重新填写。', 'The saved key cannot be decrypted. Enter it again in Settings.')
        case 'storage':
          return t('无法读取保存的密钥或设置，请检查应用数据目录的访问权限。', 'The saved key or settings cannot be read. Check access to the app data folder.')
        case 'auth':
          return t(`语音转写服务拒绝了该密钥${zhStatus}，请在设置中核对密钥和转写权限。`, `The transcription service rejected the key${enStatus}. Check the key and transcription permission in Settings.`)
        case 'timeout':
          return t('连接语音转写服务超时，请确认服务已启动、地址正确且网络可用。', 'Connecting to the transcription service timed out. Check that it is running, the address is correct, and your network is available.')
        case 'offline':
          return t('无法连接语音转写服务，请确认服务已启动且地址可访问。', 'Could not reach the transcription service. Check that it is running and the address is reachable.')
        case 'limit':
          return t('语音转写服务繁忙或额度不足（HTTP 429），请稍后重试或检查额度。', 'The transcription service is busy or out of quota (HTTP 429). Try again later or check the quota.')
        case 'model':
          return t('语音转写服务未提供所填模型，请检查设置中的模型名。', 'The transcription service does not offer the configured model. Check the model name in Settings.')
        case 'unknown':
          return t(`语音转写服务返回了错误${zhStatus}，请检查服务状态、额度和配置后重试。`, `The transcription service returned an error${enStatus}. Check its status, quota, and configuration, then try again.`)
        case 'invalid':
          return t('语音设置或请求内容无效，请在设置中检查后重试。', 'The voice settings or request are invalid. Check them in Settings and try again.')
        case 'language':
          return t('当前听写语言不受支持，请在设置中选择其他语言。', 'The dictation language is not supported. Choose another language in Settings.')
        case 'save':
          return t('保存语音设置失败，请在设置中检查后重试。', 'Voice settings could not be saved. Check them in Settings and try again.')
        case 'config':
          return t('无法读取语音设置，请关闭并重新打开配置中心后重试。', 'Voice settings could not be read. Close and reopen the settings center and try again.')
        case 'size':
          return t('录音过大，请缩短录音后重试。', 'The recording is too large. Shorten it and try again.')
        case 'empty':
          return t('没有识别到文字，请重试。', 'No text was recognized. Try again.')
        case 'audio':
          return t('录音为空或格式不受支持，请重新录音。', 'The recording is empty or its format is not supported. Record again.')
        case 'bridge':
          return t('应用内语音桥接不可用，请重启应用后重试。', 'The in-app voice bridge is unavailable. Restart the app and try again.')
        case 'origin':
          return t('仅本地工作区允许使用语音输入。', 'Voice input is only available in local workspaces.')
        case 'service':
          return t(
            `语音转写服务处理失败${zhStatus}，请确认服务与转写模型可用后重试。`,
            `The transcription service request failed${enStatus}. Check that the service and transcription model are available, then try again.`
          )
        default:
          return t(fallbackZh, fallbackEn)
      }
    }

    let phase = 'idle'
    let operationId = 0
    let activeRun = null
    let errorState = null
    let lastTargetComposer = null
    let lastAudio = null
    let lastMime = ''
    let pendingText = ''
    const buttonParts = new WeakMap()
    const panelParts = new WeakMap()

    injectStyles()
    initialize()

    function injectStyles() {
      if (document.getElementById(STYLE_ID)) return
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = STYLES
      const parent = document.head || document.documentElement
      if (parent) parent.appendChild(style)
    }

    function initialize() {
      const observer = new MutationObserver(() => {
        syncUi()
      })
      const root = document.body || document.documentElement
      if (root) {
        observer.observe(root, { childList: true, subtree: true })
      }
      window.addEventListener('keydown', handleKeyDown, true)
      syncUi()
    }

    function preventMouseFocus(event) {
      event.preventDefault()
    }

    function createSvg(kind) {
      const svg = document.createElementNS(SVG_NAMESPACE, 'svg')
      svg.setAttribute('viewBox', '0 0 24 24')
      svg.setAttribute('fill', 'none')
      svg.setAttribute('stroke', 'currentColor')
      svg.setAttribute('stroke-width', '1.8')
      svg.setAttribute('stroke-linecap', 'round')
      svg.setAttribute('stroke-linejoin', 'round')
      svg.setAttribute('aria-hidden', 'true')
      svg.setAttribute('focusable', 'false')
      if (kind === 'stop') {
        const rectangle = document.createElementNS(SVG_NAMESPACE, 'rect')
        rectangle.setAttribute('x', '7')
        rectangle.setAttribute('y', '7')
        rectangle.setAttribute('width', '10')
        rectangle.setAttribute('height', '10')
        rectangle.setAttribute('rx', '2')
        rectangle.setAttribute('fill', 'currentColor')
        rectangle.setAttribute('stroke', 'none')
        svg.appendChild(rectangle)
      } else {
        const capsule = document.createElementNS(SVG_NAMESPACE, 'rect')
        capsule.setAttribute('x', '9')
        capsule.setAttribute('y', '2')
        capsule.setAttribute('width', '6')
        capsule.setAttribute('height', '12')
        capsule.setAttribute('rx', '3')
        svg.appendChild(capsule)
        const arc = document.createElementNS(SVG_NAMESPACE, 'path')
        arc.setAttribute('d', 'M5 10a7 7 0 0 0 14 0')
        svg.appendChild(arc)
        const stem = document.createElementNS(SVG_NAMESPACE, 'path')
        stem.setAttribute('d', 'M12 19v3')
        svg.appendChild(stem)
        const base = document.createElementNS(SVG_NAMESPACE, 'path')
        base.setAttribute('d', 'M8 22h8')
        svg.appendChild(base)
      }
      return svg
    }

    function createButton() {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'workspace-composer__attach os-voice-button shrink-0'
      button.setAttribute(BUTTON_ATTRIBUTE, 'true')
      button.setAttribute('translate', 'no')
      button.setAttribute('data-no-translate', '')

      const iconHost = document.createElement('span')
      iconHost.className = 'os-voice-icon'
      iconHost.setAttribute('aria-hidden', 'true')
      const microphoneIcon = createSvg('microphone')
      const stopIcon = createSvg('stop')
      stopIcon.hidden = true
      iconHost.appendChild(microphoneIcon)
      iconHost.appendChild(stopIcon)

      const spinner = document.createElement('span')
      spinner.className = 'os-voice-spinner'
      spinner.setAttribute('aria-hidden', 'true')
      spinner.hidden = true

      const label = document.createElement('span')
      label.className = 'os-voice-label'
      label.hidden = true

      button.appendChild(iconHost)
      button.appendChild(spinner)
      button.appendChild(label)
      buttonParts.set(button, { microphoneIcon, stopIcon, spinner, label })
      button.addEventListener('mousedown', preventMouseFocus)
      button.addEventListener('click', (event) => {
        event.preventDefault()
        handleButtonClick(button)
      })
      return button
    }

    function setAttributeIfChanged(element, name, value) {
      if (element.getAttribute(name) !== value) element.setAttribute(name, value)
    }

    function formatDuration(totalSeconds) {
      const minutes = Math.floor(totalSeconds / 60)
      const seconds = totalSeconds % 60
      return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    }

    function currentElapsedSeconds() {
      if (!activeRun || !activeRun.startedAt) return 0
      return Math.max(0, Math.floor((Date.now() - activeRun.startedAt) / 1000))
    }

    function updateButtons() {
      const buttons = document.querySelectorAll(`[${BUTTON_ATTRIBUTE}="true"]`)
      for (const button of buttons) {
        const parts = buttonParts.get(button)
        if (!parts) continue
        const busy = phase === 'checking' || phase === 'requesting' || phase === 'transcribing'
        let label = ''
        let ariaLabel = t(`开始语音听写（${shortcutLabel}）`, `Start voice dictation (${shortcutLabel})`)
        let title = t(`开始语音听写（${shortcutLabel}）`, `Start voice dictation (${shortcutLabel})`)
        let timeText = ''
        if (phase === 'checking') {
          label = t('检查服务…', 'Checking service…')
          ariaLabel = t('正在检查语音转写服务', 'Checking the transcription service')
          title = t('正在检查语音转写服务…', 'Checking the transcription service…')
        } else if (phase === 'requesting') {
          label = t('请求权限…', 'Requesting access…')
          ariaLabel = t('正在请求麦克风权限', 'Requesting microphone access')
          title = t('正在请求麦克风权限…', 'Requesting microphone access…')
        } else if (phase === 'recording') {
          timeText = formatDuration(currentElapsedSeconds())
          label = timeText
          ariaLabel = t(`停止语音听写（已录制 ${timeText}）`, `Stop voice dictation (${timeText} recorded)`)
          title = t(`点击停止并转写（${timeText}，${shortcutLabel}）`, `Click to stop and transcribe (${timeText}, ${shortcutLabel})`)
        } else if (phase === 'transcribing') {
          label = t('转写中…', 'Transcribing…')
          ariaLabel = t('正在转写语音', 'Transcribing voice')
          title = t('正在转写语音…', 'Transcribing voice…')
        }

        setAttributeIfChanged(button, 'data-os-voice-state', phase)
        setAttributeIfChanged(button, 'aria-label', ariaLabel)
        setAttributeIfChanged(button, 'aria-busy', busy ? 'true' : 'false')
        setAttributeIfChanged(button, 'aria-pressed', phase === 'recording' ? 'true' : 'false')
        if (button.disabled !== busy) button.disabled = busy
        if (button.title !== title) button.title = title

        parts.microphoneIcon.hidden = phase !== 'idle'
        parts.stopIcon.hidden = phase !== 'recording'
        parts.spinner.hidden = !busy
        parts.label.hidden = !label
        if (parts.label.textContent !== label) parts.label.textContent = label

        if (timeText) setAttributeIfChanged(button, 'data-os-voice-time', timeText)
        else if (button.hasAttribute('data-os-voice-time')) button.removeAttribute('data-os-voice-time')
      }
    }

    function getPromptInput(composer) {
      if (!composer) return null
      const inputs = composer.querySelectorAll(INPUT_SELECTOR)
      for (const input of inputs) {
        if (input.closest(COMPOSER_SELECTOR) === composer) return input
      }
      return null
    }

    function getControls(composer) {
      if (!composer) return null
      const controls = composer.querySelectorAll(CONTROLS_SELECTOR)
      for (const element of controls) {
        if (element.closest(COMPOSER_SELECTOR) === composer) return element
      }
      return null
    }

    function reconcileComposers() {
      const composers = document.querySelectorAll(COMPOSER_SELECTOR)
      for (const composer of composers) {
        if (!getPromptInput(composer)) continue
        const controls = getControls(composer)
        if (!controls) continue
        const ownedButtons = Array.from(composer.querySelectorAll(`[${BUTTON_ATTRIBUTE}="true"]`))
        let primaryButton = null
        for (const button of ownedButtons) {
          if (!primaryButton && button.parentElement === controls && buttonParts.has(button)) primaryButton = button
          else button.remove()
        }
        if (!primaryButton) controls.appendChild(createButton())
      }
    }

    function isElementVisible(element) {
      if (!element || !element.isConnected) return false
      let current = element
      while (current && current !== document.documentElement) {
        if (current.nodeType === 1) {
          if (current.hasAttribute('hidden') || current.hasAttribute('inert') || current.getAttribute('aria-hidden') === 'true') {
            return false
          }
          const style = window.getComputedStyle(current)
          if (style && (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse')) {
            return false
          }
        }
        current = current.parentElement
      }
      return true
    }

    function isUsableComposer(composer) {
      return Boolean(
        composer &&
        composer.isConnected &&
        composer.matches &&
        composer.matches(COMPOSER_SELECTOR) &&
        getPromptInput(composer) &&
        isElementVisible(composer)
      )
    }

    function getComposerForNode(node) {
      if (!node) return null
      const element = node.nodeType === 1 ? node : node.parentElement
      if (!element || typeof element.closest !== 'function') return null
      const composer = element.closest(COMPOSER_SELECTOR)
      return isUsableComposer(composer) ? composer : null
    }

    function getSelectionInputInfo() {
      let selection = null
      try {
        selection = window.getSelection()
      } catch {
        return null
      }
      if (!selection || selection.rangeCount === 0) return null
      const range = selection.getRangeAt(0)
      let container = range.commonAncestorContainer
      if (!container) return null
      if (container.nodeType !== 1) container = container.parentElement
      if (!container || typeof container.closest !== 'function') return null
      const input = container.closest(INPUT_SELECTOR)
      if (!input || !input.isConnected) return null
      const composer = input.closest(COMPOSER_SELECTOR)
      if (!isUsableComposer(composer)) return null
      return { input, composer, range: range.cloneRange() }
    }

    function chooseComposer(preferred) {
      if (isUsableComposer(preferred)) return preferred
      const selectionInfo = getSelectionInputInfo()
      if (selectionInfo && isUsableComposer(selectionInfo.composer)) return selectionInfo.composer
      const activeComposer = getComposerForNode(document.activeElement)
      if (activeComposer) return activeComposer
      if (isUsableComposer(lastTargetComposer)) return lastTargetComposer
      const composers = document.querySelectorAll(COMPOSER_SELECTOR)
      for (const composer of composers) {
        if (isUsableComposer(composer)) return composer
      }
      return null
    }

    function reconcileErrorPanel() {
      const existingPanels = Array.from(document.querySelectorAll(`[${ERROR_ATTRIBUTE}="true"]`))
      if (!errorState) {
        for (const panel of existingPanels) panel.remove()
        return
      }
      let targetComposer = isUsableComposer(errorState.composer) ? errorState.composer : null
      if (!targetComposer) targetComposer = chooseComposer(errorState.composer)
      if (!targetComposer) {
        for (const panel of existingPanels) panel.remove()
        return
      }
      errorState.composer = targetComposer
      let panel = existingPanels.find((candidate) => candidate.parentElement === targetComposer && panelParts.has(candidate)) || null
      for (const candidate of existingPanels) {
        if (candidate !== panel) candidate.remove()
      }
      if (!panel) {
        panel = document.createElement('div')
        panel.className = 'os-voice-error'
        panel.setAttribute(ERROR_ATTRIBUTE, 'true')
        panel.setAttribute('role', 'alert')
        panel.setAttribute('aria-live', 'assertive')
        panel.setAttribute('translate', 'no')
        panel.setAttribute('data-no-translate', '')

        const text = document.createElement('span')
        text.className = 'os-voice-error-text'
        const retry = document.createElement('button')
        retry.type = 'button'
        retry.className = 'os-voice-retry'
        retry.textContent = t('重试', 'Retry')
        retry.setAttribute('aria-label', t('重试语音听写', 'Retry voice dictation'))
        retry.addEventListener('mousedown', preventMouseFocus)
        retry.addEventListener('click', (event) => {
          event.preventDefault()
          retryAfterError()
        })
        panel.appendChild(text)
        panel.appendChild(retry)
        panelParts.set(panel, { text, retry })
      }
      const parts = panelParts.get(panel)
      if (parts.text.textContent !== errorState.message) parts.text.textContent = errorState.message
      if (panel.parentElement !== targetComposer) targetComposer.appendChild(panel)
    }

    function syncUi() {
      reconcileComposers()
      reconcileErrorPanel()
      updateButtons()
    }

    function clearErrorState() {
      errorState = null
    }

    function handleButtonClick(button) {
      if (phase === 'recording') {
        stopRecording()
        return
      }
      if (phase !== 'idle') return
      const composer = chooseComposer(getComposerForNode(button))
      if (composer) startRecording(composer)
    }

    function handleKeyDown(event) {
      if (!matchesShortcut(event)) return
      event.preventDefault()
      if (event.repeat) return
      if (phase === 'recording') {
        stopRecording()
        return
      }
      if (phase !== 'idle') return
      const composer = chooseComposer(null)
      if (composer) startRecording(composer)
    }

    function matchesShortcut(event) {
      if (Boolean(event.ctrlKey) !== shortcut.ctrl) return false
      if (Boolean(event.shiftKey) !== shortcut.shift) return false
      if (Boolean(event.altKey) !== shortcut.alt) return false
      if (Boolean(event.metaKey) !== shortcut.meta) return false
      const key = typeof event.key === 'string' ? event.key.toLowerCase() : ''
      if (key && key === shortcut.key) return true
      return Boolean(shortcut.code && event.code === shortcut.code)
    }

    function microphoneErrorMessage(error) {
      const name = error && typeof error.name === 'string' ? error.name : ''
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        return t('麦克风权限被拒绝，请在 Windows 设置中允许 OpenScience 使用麦克风后重试。', 'Microphone access was denied. Allow OpenScience to use the microphone in Windows Settings, then try again.')
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
        return t('未检测到可用的麦克风设备，请连接麦克风后重试。', 'No microphone was found. Connect one and try again.')
      }
      if (name === 'NotReadableError' || name === 'TrackStartError') {
        return t('麦克风正被其他应用占用或暂时不可用，请稍后重试。', 'The microphone is in use by another app or is unavailable. Try again later.')
      }
      if (name === 'AbortError') {
        return t('麦克风启动被中断，请重试。', 'Microphone startup was interrupted. Try again.')
      }
      return t('无法使用麦克风，请检查设备和权限后重试。', 'The microphone could not be used. Check the device and permissions, then try again.')
    }

    function createRecorder(RecorderConstructor, stream) {
      let selectedMime = ''
      if (typeof RecorderConstructor.isTypeSupported === 'function') {
        for (const candidate of MIME_CANDIDATES) {
          try {
            if (RecorderConstructor.isTypeSupported(candidate)) {
              selectedMime = candidate
              break
            }
          } catch {
            // Try the next candidate.
          }
        }
      }
      if (selectedMime) {
        try {
          return new RecorderConstructor(stream, { mimeType: selectedMime })
        } catch {
          return new RecorderConstructor(stream)
        }
      }
      return new RecorderConstructor(stream)
    }

    function stopStream(stream) {
      if (!stream || typeof stream.getTracks !== 'function') return
      let tracks = []
      try {
        tracks = stream.getTracks() || []
      } catch {
        tracks = []
      }
      for (const track of tracks) {
        if (track && typeof track.stop === 'function') {
          try {
            track.stop()
          } catch {
            // Continue stopping the remaining tracks.
          }
        }
      }
    }

    function stopRunStream(run) {
      if (!run || run.streamStopped) return
      run.streamStopped = true
      stopStream(run.stream)
    }

    function clearRunTimers(run) {
      if (!run) return
      if (run.tickTimer !== null && run.tickTimer !== undefined) {
        clearInterval(run.tickTimer)
        run.tickTimer = null
      }
      if (run.limitTimer !== null && run.limitTimer !== undefined) {
        clearTimeout(run.limitTimer)
        run.limitTimer = null
      }
    }

    function detachRecorder(recorder) {
      if (!recorder) return
      recorder.ondataavailable = null
      recorder.onerror = null
      recorder.onstop = null
    }

    async function checkVoiceAvailability() {
      if (typeof bridge.check !== 'function') return { ok: false, code: 'bridge' }
      try {
        return await bridge.check()
      } catch {
        return { ok: false, code: 'bridge' }
      }
    }

    async function startRecording(preferredComposer) {
      if (phase !== 'idle') return
      const composer = chooseComposer(preferredComposer)
      if (!composer) return
      clearErrorState()
      lastAudio = null
      lastMime = ''
      pendingText = ''
      lastTargetComposer = composer
      const run = {
        id: ++operationId,
        targetComposer: composer,
        stream: null,
        streamStopped: false,
        recorder: null,
        chunks: [],
        startedAt: 0,
        tickTimer: null,
        limitTimer: null,
      }
      activeRun = run
      phase = 'checking'
      syncUi()

      const availability = await checkVoiceAvailability()
      if (activeRun !== run || phase !== 'checking') return
      if (!availability || availability.ok !== true) {
        failRun(run, 'check', voiceErrorText(
          availability,
          '无法确认语音转写服务可用，请稍后重试。',
          'Could not confirm that the transcription service is available. Try again later.'
        ))
        return
      }

      phase = 'requesting'
      syncUi()

      const mediaDevices = navigator.mediaDevices
      if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
        failRun(run, 'record', t('当前环境不支持麦克风录音，请检查应用权限设置。', 'Microphone recording is not supported in this environment. Check the app permissions.'))
        return
      }

      let stream = null
      try {
        stream = await mediaDevices.getUserMedia({ audio: true, video: false })
      } catch (error) {
        if (activeRun !== run) return
        failRun(run, 'record', microphoneErrorMessage(error))
        return
      }
      if (activeRun !== run || phase !== 'requesting') {
        stopStream(stream)
        return
      }
      run.stream = stream

      const RecorderConstructor = window.MediaRecorder
      if (typeof RecorderConstructor !== 'function') {
        failRun(run, 'record', t('当前环境不支持录音，请更新应用后重试。', 'Recording is not supported in this environment. Update the app and try again.'))
        return
      }

      let recorder = null
      try {
        recorder = createRecorder(RecorderConstructor, stream)
      } catch {
        failRun(run, 'record', t('无法启动录音，请检查麦克风是否可用后重试。', 'Recording could not start. Check that the microphone is available, then try again.'))
        return
      }
      run.recorder = recorder
      recorder.ondataavailable = (event) => {
        if (event && event.data && (event.data.size === undefined || event.data.size > 0)) {
          run.chunks.push(event.data)
        }
      }
      recorder.onerror = () => {
        failRun(run, 'record', t('录音过程中发生错误，请重试。', 'An error occurred while recording. Try again.'))
      }
      recorder.onstop = () => {
        handleRecorderStopped(run)
      }

      try {
        recorder.start()
      } catch {
        failRun(run, 'record', t('无法启动录音，请检查麦克风是否可用后重试。', 'Recording could not start. Check that the microphone is available, then try again.'))
        return
      }
      if (activeRun !== run || phase !== 'requesting') {
        stopRunStream(run)
        return
      }
      run.startedAt = Date.now()
      phase = 'recording'
      updateButtons()
      run.tickTimer = setInterval(() => {
        if (activeRun === run && phase === 'recording') updateButtons()
      }, 250)
      run.limitTimer = setTimeout(() => {
        if (activeRun === run && phase === 'recording') stopRecording()
      }, maxSeconds * 1000)
    }

    function stopRecording() {
      if (phase !== 'recording' || !activeRun) return
      const run = activeRun
      clearRunTimers(run)
      phase = 'transcribing'
      updateButtons()
      let failedToStop = false
      try {
        if (run.recorder && typeof run.recorder.stop === 'function') run.recorder.stop()
        else failedToStop = true
      } catch {
        failedToStop = true
      }
      stopRunStream(run)
      if (failedToStop) failRun(run, 'record', t('无法结束录音，请重试。', 'The recording could not be stopped. Try again.'))
    }

    function readBlobAsArrayBuffer(blob) {
      if (blob && typeof blob.arrayBuffer === 'function') return blob.arrayBuffer()
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = () => reject(reader.error || new Error('Unable to read recording'))
        reader.readAsArrayBuffer(blob)
      })
    }

    function copyArrayBuffer(value) {
      if (!value) return new ArrayBuffer(0)
      if (ArrayBuffer.isView(value)) {
        return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)
      }
      if (typeof value.slice === 'function') return value.slice(0)
      return new Uint8Array(value).buffer
    }

    async function handleRecorderStopped(run) {
      if (activeRun !== run) return
      clearRunTimers(run)
      stopRunStream(run)
      const recorder = run.recorder
      detachRecorder(recorder)
      if (phase === 'recording') {
        phase = 'transcribing'
        updateButtons()
      }
      if (phase !== 'transcribing') return

      let mimeType = ''
      try {
        if (recorder && typeof recorder.mimeType === 'string' && recorder.mimeType) mimeType = recorder.mimeType
      } catch {
        mimeType = ''
      }
      if (!mimeType) {
        for (const chunk of run.chunks) {
          if (chunk && typeof chunk.type === 'string' && chunk.type) {
            mimeType = chunk.type
            break
          }
        }
      }
      if (!mimeType) mimeType = 'audio/webm'

      const usableChunks = run.chunks.filter((chunk) => chunk && (chunk.size === undefined || chunk.size > 0))
      if (!usableChunks.length) {
        failRun(run, 'record', t('未录制到音频，请重新录音。', 'No audio was recorded. Record again.'))
        return
      }

      let blob = null
      try {
        blob = new Blob(usableChunks, { type: mimeType })
      } catch {
        failRun(run, 'record', t('无法整理录音数据，请重新录音。', 'The recording could not be assembled. Record again.'))
        return
      }
      if (!blob || blob.size === 0) {
        failRun(run, 'record', t('未录制到音频，请重新录音。', 'No audio was recorded. Record again.'))
        return
      }

      let audioBuffer = null
      try {
        audioBuffer = await readBlobAsArrayBuffer(blob)
      } catch {
        if (activeRun !== run) return
        failRun(run, 'record', t('无法读取录音数据，请重新录音。', 'The recording could not be read. Record again.'))
        return
      }
      if (activeRun !== run) return
      lastAudio = copyArrayBuffer(audioBuffer)
      lastMime = mimeType
      pendingText = ''
      transcribeLastRecording(run)
    }

    async function transcribeLastRecording(run) {
      if (activeRun !== run || !lastAudio) return
      phase = 'transcribing'
      updateButtons()
      let result = null
      try {
        result = await bridge.transcribe(copyArrayBuffer(lastAudio), lastMime)
      } catch {
        if (activeRun !== run) return
        failTranscription(run, voiceErrorText(
          { code: 'bridge' },
          '语音转写失败，请稍后重试。',
          'Voice transcription failed. Try again later.'
        ))
        return
      }
      if (activeRun !== run) return
      if (!result || result.ok !== true || typeof result.text !== 'string') {
        failTranscription(run, voiceErrorText(
          result,
          '语音转写失败，请稍后重试。',
          'Voice transcription failed. Try again later.'
        ))
        return
      }
      const text = result.text
      if (!text.trim()) {
        failTranscription(run, voiceErrorText(
          { code: 'empty' },
          '未识别到语音内容，请重试。',
          'No speech was recognized. Try again.'
        ))
        return
      }
      pendingText = text
      lastAudio = null
      lastMime = ''
      const fallbackComposer = chooseComposer(run.targetComposer) || run.targetComposer
      const failure = insertTranscript(text, fallbackComposer)
      if (failure) {
        activeRun = null
        phase = 'idle'
        errorState = {
          kind: 'insert',
          message: failure.message,
          composer: isUsableComposer(failure.composer) ? failure.composer : fallbackComposer,
        }
        syncUi()
        return
      }
      pendingText = ''
      errorState = null
      activeRun = null
      phase = 'idle'
      syncUi()
    }

    function failTranscription(run, message) {
      if (activeRun !== run) return
      clearRunTimers(run)
      detachRecorder(run.recorder)
      stopRunStream(run)
      activeRun = null
      phase = 'idle'
      const fallback = chooseComposer(run.targetComposer) || run.targetComposer
      errorState = { kind: 'transcribe', message, composer: fallback }
      syncUi()
    }

    function failRun(run, kind, message) {
      if (activeRun !== run) return
      clearRunTimers(run)
      detachRecorder(run.recorder)
      stopRunStream(run)
      activeRun = null
      phase = 'idle'
      if (kind === 'record') {
        lastAudio = null
        lastMime = ''
        pendingText = ''
      }
      const fallback = chooseComposer(run.targetComposer) || run.targetComposer
      errorState = { kind, message, composer: fallback }
      syncUi()
    }

    function isInputEditable(input) {
      if (!input || !input.isConnected) return false
      const attr = input.getAttribute('contenteditable')
      return attr === null || attr.toLowerCase() !== 'false'
    }

    function focusInput(input) {
      try {
        input.focus({ preventScroll: true })
      } catch {
        input.focus()
      }
    }

    function createInputEvent(type, text) {
      let event = null
      if (typeof window.InputEvent === 'function') {
        try {
          event = new window.InputEvent(type, {
            bubbles: true,
            cancelable: type === 'beforeinput',
            composed: true,
            inputType: 'insertText',
            data: text,
            isComposing: false,
          })
        } catch {
          event = null
        }
      }
      if (!event) {
        event = new window.Event(type, { bubbles: true, cancelable: type === 'beforeinput' })
      }
      try {
        if (event.inputType !== 'insertText') Object.defineProperty(event, 'inputType', { configurable: true, value: 'insertText' })
        if (event.data !== text) Object.defineProperty(event, 'data', { configurable: true, value: text })
      } catch {
        // Older engines can rely on the plain bubbling event.
      }
      return event
    }

    function createTextFragment(text) {
      const fragment = document.createDocumentFragment()
      const lines = text.split('\n')
      lines.forEach((line, index) => {
        if (line) fragment.appendChild(document.createTextNode(line))
        else if (lines.length > 1) fragment.appendChild(document.createTextNode('\u200B'))
        if (index < lines.length - 1) fragment.appendChild(document.createElement('br'))
      })
      return fragment
    }

    function insertWithRangeFallback(input, range, text) {
      const normalized = text.replace(/\r\n?/g, '\n')
      const fragment = createTextFragment(normalized)
      const lastNode = fragment.lastChild
      const beforeInput = createInputEvent('beforeinput', text)
      if (!input.dispatchEvent(beforeInput)) {
        return t('输入框拒绝了文字插入，请重试。', 'The input box rejected the text insertion. Try again.')
      }
      try {
        range.deleteContents()
        range.insertNode(fragment)
      } catch {
        return t('无法将听写文字插入输入框，请重试。', 'The dictated text could not be inserted into the input box. Try again.')
      }
      if (lastNode) {
        const selection = window.getSelection()
        if (selection) {
          const caret = document.createRange()
          if (lastNode.nodeType === Node.TEXT_NODE) {
            const value = lastNode.data || ''
            caret.setStart(lastNode, value === '\u200B' ? 0 : value.length)
          } else {
            caret.setStartAfter(lastNode)
          }
          caret.collapse(true)
          selection.removeAllRanges()
          selection.addRange(caret)
        }
      }
      input.dispatchEvent(createInputEvent('input', text))
      return null
    }

    function insertTranscript(text, fallbackComposer) {
      const selectionInfo = getSelectionInputInfo()
      let input = selectionInfo ? selectionInfo.input : null
      let composer = selectionInfo ? selectionInfo.composer : null
      let range = selectionInfo ? selectionInfo.range : null
      if (!input) {
        const targetComposer = chooseComposer(fallbackComposer)
        if (!targetComposer) {
          return {
            message: t('未找到可用的输入框，无法插入听写文字。', 'No available input box was found, so the dictated text could not be inserted.'),
            composer: null,
          }
        }
        composer = targetComposer
        input = getPromptInput(targetComposer)
        if (!input) {
          return {
            message: t('未找到可用的输入框，无法插入听写文字。', 'No available input box was found, so the dictated text could not be inserted.'),
            composer,
          }
        }
      }
      if (!composer) composer = input.closest(COMPOSER_SELECTOR)
      if (!isInputEditable(input)) {
        return {
          message: t('输入框当前不可编辑，请稍后再试。', 'The input box is not editable right now. Try again shortly.'),
          composer,
        }
      }
      if (!range) {
        range = document.createRange()
        range.selectNodeContents(input)
        range.collapse(false)
      }
      focusInput(input)
      let selection = null
      try {
        selection = window.getSelection()
      } catch {
        selection = null
      }
      if (selection) {
        selection.removeAllRanges()
        selection.addRange(range.cloneRange())
      }

      let inserted = false
      try {
        if (typeof document.execCommand === 'function') {
          inserted = document.execCommand('insertText', false, text) === true
        }
      } catch {
        inserted = false
      }
      if (inserted) return null

      let fallbackRange = range
      if (selection && selection.rangeCount > 0) {
        const currentRange = selection.getRangeAt(0)
        if (input.contains(currentRange.commonAncestorContainer)) {
          fallbackRange = currentRange.cloneRange()
        }
      }
      const failureMessage = insertWithRangeFallback(input, fallbackRange, text)
      return failureMessage ? { message: failureMessage, composer } : null
    }

    function retryAfterError() {
      if (phase !== 'idle' || !errorState) return
      const previousError = errorState
      const targetComposer = chooseComposer(previousError.composer) || previousError.composer
      if (previousError.kind === 'transcribe') {
        if (!lastAudio) {
          errorState = {
            kind: 'record',
            message: t('录音已失效，请重新录音。', 'The recording is no longer available. Record again.'),
            composer: targetComposer,
          }
          syncUi()
          return
        }
        const run = {
          id: ++operationId,
          targetComposer,
          stream: null,
          streamStopped: true,
          recorder: null,
          chunks: [],
          startedAt: 0,
          tickTimer: null,
          limitTimer: null,
        }
        activeRun = run
        errorState = null
        pendingText = ''
        phase = 'transcribing'
        syncUi()
        transcribeLastRecording(run)
        return
      }
      if (previousError.kind === 'insert') {
        if (!pendingText) {
          errorState = {
            kind: 'record',
            message: t('没有可插入的文字，请重新录音。', 'There is no text to insert. Record again.'),
            composer: targetComposer,
          }
          syncUi()
          return
        }
        const text = pendingText
        errorState = null
        const failure = insertTranscript(text, targetComposer)
        if (failure) {
          errorState = {
            kind: 'insert',
            message: failure.message,
            composer: isUsableComposer(failure.composer) ? failure.composer : targetComposer,
          }
          syncUi()
          return
        }
        pendingText = ''
        lastAudio = null
        lastMime = ''
        syncUi()
        return
      }
      startRecording(targetComposer)
    }
  }

  function startWhenReady() {
    if (document.body) {
      waitForBridge().then((bridge) => {
        if (bridge) activate(bridge)
      })
      return
    }
    document.addEventListener('DOMContentLoaded', () => {
      waitForBridge().then((bridge) => {
        if (bridge) activate(bridge)
      })
    }, { once: true })
  }

  startWhenReady()
})()
