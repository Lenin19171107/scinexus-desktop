// Adds project deletion entry points and confirmation UI to the home page.
// Enabled only when the preload bridge exposes window.__osProjectDelete v1.
;(() => {
  'use strict'
  const bridge = window.__osProjectDelete
  if (!bridge || bridge.version !== 1 ||
      typeof bridge.list !== 'function' ||
      typeof bridge.preview !== 'function' ||
      typeof bridge.remove !== 'function') return
  if (window !== window.top || window.__openscienceProjectDelete) return
  window.__openscienceProjectDelete = true

  const initialLanguage = window.__oseLanguage === 'en' ? 'en'
    : window.__oseLanguage === 'zh' ? 'zh' : ''
  let language = initialLanguage || 'zh'
  let languageResolved = Boolean(initialLanguage)
  const t = (zh, en) => language === 'en' ? en : zh

  function setLanguage(value, refresh = true) {
    if (value !== 'zh' && value !== 'en') return false
    if (languageResolved) return false
    language = value
    languageResolved = true
    if (refresh) scheduleSync()
    return true
  }

  const STYLE_ID = 'openscience-project-delete-style'
  const NOTICE_KEY = 'openscience-project-delete-notice'
  const MENU_SELECTOR = '.science-home__project-menu'
  const ARCHIVED_SELECTOR = '.science-home__archived'
  const ROW_SELECTOR = '.science-home__project-row'
  const TRIGGER_SELECTOR = '.science-home__project-action'
  const ARCHIVED_ROW_SELECTOR = '.science-home__archived > ul > li'
  const RELEVANT_SELECTOR = `${MENU_SELECTOR},${ARCHIVED_SELECTOR}`
  const RELOAD_FALLBACK_MS = 600
  const CODE_MESSAGES = {
    zh: {
      forbidden: '当前窗口无权删除项目记录。',
      disabled: '项目删除功能已关闭。',
      not_found: '项目已不存在，可能已被删除。',
      data_root_mismatch: '无法确认项目记录或数据目录，已取消删除。',
      busy: '已有另一个删除任务正在进行，请稍后再试。',
      abort_failed: '无法停止正在运行的任务，项目记录尚未删除，请稍后重试。',
      session_delete_failed: '部分对话未能删除，项目记录尚未删除，请重试。',
      records_failed: '部分项目记录未能删除，主项目记录尚未删除，请重试。',
      unknown: '操作失败，请稍后重试。',
    },
    en: {
      forbidden: 'This window is not allowed to delete the project record.',
      disabled: 'Project deletion is turned off.',
      not_found: 'The project no longer exists. It may already be deleted.',
      data_root_mismatch: 'The project record or data directory could not be verified. Deletion was cancelled.',
      busy: 'Another deletion is already in progress. Try again later.',
      abort_failed: 'Running tasks could not be stopped. The project record was not deleted. Try again later.',
      session_delete_failed: 'Some conversations could not be deleted. The project record was not deleted. Try again.',
      records_failed: 'Some project records could not be deleted. The main project record was not deleted. Try again.',
      unknown: 'The operation failed. Try again later.',
    },
  }

  function codeMessage(code) {
    return CODE_MESSAGES[language]?.[code] || CODE_MESSAGES[language]?.unknown || ''
  }

  function conversationCount(count) {
    return language === 'en'
      ? `${count} conversation${count === 1 ? '' : 's'}`
      : `${count} 个对话`
  }

  function sessionTrashNote() {
    return t(
      '如果对话使用 OpenScience 隔离的临时工作区，该工作区会由 OpenScience 移到数据目录下的 workspace-trash 文件夹，不会随本操作直接删除。项目文件夹及其中的内容保持原样。',
      'OpenScience moves isolated temporary session workspaces to the workspace-trash folder in the data directory instead of deleting them directly. The project folder and its contents stay unchanged.',
    )
  }
  const CSS = `
.os-pd-menu-item {
  color: var(--color-text-error, var(--text-critical-base, #b54d4a));
}
.science-home__project-menu .os-pd-menu-item[data-disabled] {
  color: var(--color-text-muted, var(--text-weak, #71717a));
  opacity: .55;
  pointer-events: auto;
  cursor: not-allowed;
}
.science-home__archived > ul > li > .os-pd-archived-slot {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
}
.science-home__archived > ul > li > .os-pd-archived-slot > button.os-pd-archived-delete {
  color: var(--color-text-error, var(--text-critical-base, #b54d4a));
}
.science-home__archived > ul > li > .os-pd-archived-slot > button.os-pd-archived-delete:hover:not(:disabled) {
  background: var(--color-error-muted, var(--surface-critical-weak, #fff0ee));
  color: var(--color-text-error, var(--text-critical-base, #b54d4a));
}
.science-home__archived > ul > li > .os-pd-archived-slot > button.os-pd-archived-delete:disabled {
  opacity: .45;
  cursor: not-allowed;
  color: var(--color-text-muted, var(--text-weak, #71717a));
  background: transparent;
}
.os-pd-archived-retry {
  border: 0;
  padding: 0 2px;
  background: transparent;
  color: var(--color-text-interactive, var(--text-link, #3b82f6));
  font-family: var(--font-family-sans, ui-sans-serif, system-ui, sans-serif);
  font-size: var(--font-size-x-small, 11px);
  font-weight: var(--font-weight-medium, 480);
  line-height: 1.25;
  cursor: pointer;
  text-decoration: underline;
}
.os-pd-archived-retry[hidden] {
  display: none;
}
.os-pd-archived-hint {
  max-width: 112px;
  color: var(--color-text-muted, var(--text-weak, #71717a));
  font-family: var(--font-family-sans, ui-sans-serif, system-ui, sans-serif);
  font-size: var(--font-size-x-small, 11px);
  font-weight: var(--font-weight-regular, 380);
  line-height: 1.25;
  text-align: right;
  white-space: normal;
}
.os-pd-archived-hint[hidden] {
  display: none;
}
.os-pd-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 4px 20px 20px;
}
.os-pd-choices {
  display: flex;
  flex-direction: column;
  gap: 6px;
  box-sizing: border-box;
  margin: 0 24px 8px;
  max-height: 220px;
  overflow: auto;
}
.os-pd-choices[hidden] {
  display: none;
}
.os-pd-choice {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--border-weak-base, rgba(127, 127, 127, .28));
  border-radius: var(--radius-sm, 8px);
  cursor: pointer;
  font-family: var(--font-family-sans, ui-sans-serif, system-ui, sans-serif);
  font-size: var(--font-size-small, 12px);
  line-height: 1.35;
}
.os-pd-choice input {
  flex: 0 0 auto;
  margin: 2px 0 0;
}
.os-pd-choice-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.os-pd-choice-title {
  color: var(--text-strong, #f5f5f5);
  font-weight: var(--font-weight-medium, 480);
}
.os-pd-choice-detail {
  color: var(--text-weak, #71717a);
  font-size: var(--font-size-x-small, 11px);
}
.os-pd-kept {
  display: flex;
  flex-direction: column;
  gap: 4px;
  box-sizing: border-box;
  max-width: calc(100% - 48px);
  margin: 0 24px 8px;
  padding: 8px 10px;
  border: 1px solid var(--border-weak-base, rgba(127, 127, 127, .28));
  border-radius: var(--radius-sm, 10px);
  background: var(--surface-raised-base, rgba(127, 127, 127, .08));
  color: var(--text-base, #e5e5e5);
  font-family: var(--font-family-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-size: var(--font-size-small, 12px);
  line-height: 1.5;
  cursor: text;
  user-select: text;
  -webkit-user-select: text;
  overflow: hidden;
}
.os-pd-kept[hidden] {
  display: none;
}
.os-pd-kept-path {
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
  user-select: text;
  -webkit-user-select: text;
  cursor: text;
}
.os-pd-confirm-note {
  box-sizing: border-box;
  max-width: calc(100% - 48px);
  margin: 0 24px 8px;
  padding: 10px 12px;
  border: 1px solid var(--border-weak-base, rgba(127, 127, 127, .34));
  border-radius: var(--radius-sm, 10px);
  background: var(--surface-raised-base, rgba(127, 127, 127, .08));
  color: var(--text-base, #e5e5e5);
  font-family: var(--font-family-sans, ui-sans-serif, system-ui, sans-serif);
  font-size: var(--font-size-small, 12px);
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
  -webkit-user-select: text;
}
.os-pd-confirm-note[hidden] {
  display: none;
}
.os-pd-session-note {
  box-sizing: border-box;
  max-width: calc(100% - 48px);
  margin: 0 24px 8px;
  color: var(--text-weak, #a1a1aa);
  font-family: var(--font-family-sans, ui-sans-serif, system-ui, sans-serif);
  font-size: var(--font-size-small, 12px);
  line-height: 1.5;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.os-pd-session-note[hidden] {
  display: none;
}
.os-pd-warnings {
  box-sizing: border-box;
  margin: 0 24px 8px;
  padding: 10px 12px;
  border: 1px solid var(--border-weak-base, rgba(127, 127, 127, .32));
  border-radius: var(--radius-sm, 10px);
  background: var(--surface-raised-base, rgba(127, 127, 127, .08));
  color: var(--text-base, #e5e5e5);
  font-family: var(--font-family-sans, ui-sans-serif, system-ui, sans-serif);
  font-size: var(--font-size-small, 12px);
  line-height: 1.5;
  cursor: text;
  user-select: text;
  -webkit-user-select: text;
}
.os-pd-warnings[hidden] {
  display: none;
}
.os-pd-warnings-lead {
  margin: 0 0 6px;
  font-weight: var(--font-weight-medium, 480);
  user-select: text;
  -webkit-user-select: text;
}
.os-pd-warning {
  margin: 0 0 4px;
  padding: 4px 6px;
  border-radius: var(--radius-xs, 4px);
  background: rgba(127, 127, 127, .12);
  font-family: var(--font-family-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  cursor: text;
  user-select: text;
  -webkit-user-select: text;
}
.os-pd-warning:last-child {
  margin-bottom: 0;
}
.os-pd-error {
  box-sizing: border-box;
  margin: 0 24px 8px;
  padding: 8px 10px;
  border: 1px solid var(--color-border-error, var(--border-critical-base, rgba(181, 77, 74, .35)));
  border-radius: var(--radius-sm, 10px);
  background: var(--color-error-muted, var(--surface-critical-weak, #fff0ee));
  color: var(--color-text-error, var(--text-critical-base, #b54d4a));
  font-family: var(--font-family-sans, ui-sans-serif, system-ui, sans-serif);
  font-size: var(--font-size-small, 12px);
  line-height: var(--line-height-large, 150%);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.os-pd-error[hidden] {
  display: none;
}
.os-pd-toast {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 1001;
  display: flex;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  max-width: min(360px, calc(100vw - 32px));
  padding: 10px 12px;
  border-radius: var(--radius-sm, 10px);
  background: var(--surface-float-base, #161616);
  color: var(--text-invert-base, #f8f8f8);
  box-shadow: var(--shadow-md, 0 8px 24px rgba(0, 0, 0, .25));
  font-family: var(--font-family-sans, ui-sans-serif, system-ui, sans-serif);
  font-size: var(--font-size-medium, 13px);
  line-height: 18px;
  font-weight: var(--font-weight-medium, 480);
  overflow-wrap: anywhere;
  pointer-events: none;
}
.os-pd-toast-icon {
  flex: 0 0 auto;
  display: inline-flex;
  color: var(--text-invert-strong, #fdfdfd);
}
.os-pd-toast-text {
  min-width: 0;
}
`

  let activeDialog = null
  let dialogSeq = 0
  let hintSeq = 0
  let syncQueued = false
  let listStatus = 'idle'
  let listProjects = []
  let listResultSignature = null
  let listErrorSignature = null
  let listErrorText = ''
  let listRequestSignature = null
  let listPromise = null
  let listToken = 0
  let pendingTrigger = null
  let pendingTriggerAt = 0
  let pendingTriggerTimer = 0
  const navMenus = new WeakSet()
  const menuBindings = new Map()

  function installStyle() {
    if (document.getElementById(STYLE_ID)) return
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.setAttribute('data-no-translate', '')
    style.textContent = CSS
    ;(document.head || document.documentElement).appendChild(style)
  }

  function whenBodyReady(callback) {
    if (document.body) {
      callback()
      return
    }
    document.addEventListener('DOMContentLoaded', callback, { once: true })
  }

  function focusElement(element) {
    if (!element) return
    try {
      element.focus({ preventScroll: true })
    } catch {
      try { element.focus() } catch {}
    }
  }

  function cleanText(value) {
    if (typeof value !== 'string') return ''
    const trimmed = value.trim()
    if (!trimmed || /[\p{Cc}\p{Cs}\uFFFD]/u.test(trimmed)) return ''
    return trimmed
  }

  function lastPathSegment(value) {
    if (typeof value !== 'string' || !value) return ''
    if (value === '/') return '/'
    const parts = value.split(/[\\/]/).filter(Boolean)
    return parts.length ? parts[parts.length - 1] : value
  }

  function projectDisplayName(project) {
    if (!project || typeof project !== 'object') return ''
    return cleanText(project.name) ||
      cleanText(lastPathSegment(project.worktree)) ||
      t('未命名项目', 'Untitled project')
  }

  function projectIDOf(project) {
    return project && typeof project.id === 'string' ? project.id.trim() : ''
  }

  function isArchivedProject(project) {
    if (!project || typeof project !== 'object') return false
    if (typeof project.archived === 'boolean') return project.archived
    const flag = project.time?.archived
    return flag !== undefined && flag !== null && flag !== false
  }

  function countValue(value) {
    if (Array.isArray(value)) return value.length
    if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.trunc(value))
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
      return Math.max(0, Math.trunc(Number(value)))
    }
    if (value && typeof value === 'object') {
      if (typeof value.count === 'number' && Number.isFinite(value.count)) {
        return Math.max(0, Math.trunc(value.count))
      }
      if (typeof value.total === 'number' && Number.isFinite(value.total)) {
        return Math.max(0, Math.trunc(value.total))
      }
      if (Array.isArray(value.sessions)) return value.sessions.length
      if (typeof value.length === 'number' && Number.isFinite(value.length)) {
        return Math.max(0, Math.trunc(value.length))
      }
      return Object.keys(value).length
    }
    return 0
  }

  function hasRunning(value) {
    if (Array.isArray(value)) return value.length > 0
    if (typeof value === 'boolean') return value
    if (typeof value === 'number') return Number.isFinite(value) && value > 0
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase()
      return normalized !== '' && normalized !== '0' && normalized !== 'false' && normalized !== 'idle'
    }
    if (value && typeof value === 'object') {
      if (typeof value.count === 'number') return value.count > 0
      if (Array.isArray(value.sessions)) return value.sessions.length > 0
      if (Array.isArray(value.running)) return value.running.length > 0
      if (typeof value.length === 'number') return value.length > 0
      return Object.values(value).some(item => {
        if (item === true) return true
        if (typeof item === 'number') return item > 0
        if (typeof item === 'string') {
          const normalized = item.trim().toLowerCase()
          return normalized !== '' && normalized !== 'idle' && normalized !== 'false' && normalized !== '0'
        }
        return false
      })
    }
    return false
  }

  function describeFailure(result, fallback) {
    const raw = result && typeof result === 'object' && typeof result.message === 'string'
      ? result.message.trim()
      : ''
    const code = result && typeof result === 'object' && typeof result.code === 'string'
      ? result.code
      : ''
    if (raw && (language === 'zh' || !/[\u3400-\u9fff]/u.test(raw))) return raw
    if (code && codeMessage(code)) return codeMessage(code)
    return fallback
  }

  function describeError(error, fallback) {
    const raw = error && typeof error.message === 'string' ? error.message.trim() : ''
    const code = error && typeof error === 'object' && typeof error.code === 'string' ? error.code : ''
    if (raw && (language === 'zh' || !/[\u3400-\u9fff]/u.test(raw))) return raw
    if (code && codeMessage(code)) return codeMessage(code)
    return fallback
  }

  function makeFailure(result, fallback) {
    const error = new Error(describeFailure(result, fallback))
    if (result && typeof result === 'object' && typeof result.code === 'string') error.code = result.code
    return error
  }

  function takeNotice() {
    let raw = ''
    try {
      raw = window.sessionStorage.getItem(NOTICE_KEY) || ''
      if (raw) window.sessionStorage.removeItem(NOTICE_KEY)
    } catch {
      return ''
    }
    if (!raw) return ''
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed.name === 'string' && parsed.name.trim()) return parsed.name.trim()
    } catch {}
    return ''
  }

  function writeNotice(name) {
    try {
      window.sessionStorage.setItem(NOTICE_KEY, JSON.stringify({ name }))
    } catch {}
  }

  function showNotice(name) {
    if (!name) return
    whenBodyReady(() => {
      const existing = document.querySelector('[data-os-pd-toast]')
      if (existing) existing.remove()
      const toast = document.createElement('div')
      toast.className = 'os-pd-toast'
      toast.setAttribute('data-os-pd-toast', '')
      toast.setAttribute('role', 'status')
      toast.setAttribute('aria-live', 'polite')
      toast.setAttribute('data-no-translate', '')
      toast.setAttribute('translate', 'no')
      const icon = document.createElement('span')
      icon.className = 'os-pd-toast-icon'
      icon.setAttribute('aria-hidden', 'true')
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('width', '16')
      svg.setAttribute('height', '16')
      svg.setAttribute('viewBox', '0 0 24 24')
      svg.setAttribute('fill', 'none')
      svg.setAttribute('stroke', 'currentColor')
      svg.setAttribute('stroke-width', '1.8')
      svg.setAttribute('stroke-linecap', 'round')
      svg.setAttribute('stroke-linejoin', 'round')
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
      circle.setAttribute('cx', '12')
      circle.setAttribute('cy', '12')
      circle.setAttribute('r', '9')
      const check = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      check.setAttribute('d', 'M8.5 12.5l2.3 2.3 4.7-5.1')
      svg.append(circle, check)
      icon.appendChild(svg)
      const text = document.createElement('span')
      text.className = 'os-pd-toast-text'
      text.textContent = t(
        `已从 OpenScience 删除项目记录“${name}”，项目文件夹及其中内容已保留。`,
        `Deleted the OpenScience project record “${name}”; the project folder and its contents were preserved.`,
      )
      toast.append(icon, text)
      ;(document.body || document.documentElement).appendChild(toast)
      window.setTimeout(() => {
        if (toast.isConnected) toast.remove()
      }, 6000)
    })
  }

  function normalizeTimestamp(value) {
    if (value === undefined || value === null || value === false) return null
    if (value instanceof Date) {
      const time = value.getTime()
      return Number.isFinite(time) && time > 0 ? time : null
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || value <= 0) return null
      return value < 1e11 ? value * 1000 : value
    }
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if (!trimmed) return null
      if (/^\d+(?:\.\d+)?$/.test(trimmed)) return normalizeTimestamp(Number(trimmed))
      const parsed = Date.parse(trimmed)
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null
    }
    return null
  }

  function readProjectTimestamp(project, getters) {
    if (!project || typeof project !== 'object') return null
    for (const getter of getters) {
      let value
      try {
        value = getter(project)
      } catch {
        value = null
      }
      const timestamp = normalizeTimestamp(value)
      if (timestamp) return timestamp
    }
    return null
  }

  const CREATED_GETTERS = [
    project => project.createdAt,
    project => project.created,
    project => project.created_at,
    project => project.time?.created,
    project => project.time?.createdAt,
    project => project.time?.created_at,
    project => project.metadata?.createdAt,
    project => project.meta?.createdAt,
  ]
  const ACTIVITY_GETTERS = [
    project => project.activityAt,
    project => project.lastActivityAt,
    project => project.lastActiveAt,
    project => project.activity_at,
    project => project.last_activity_at,
    project => project.updatedAt,
    project => project.time?.activity,
    project => project.time?.lastActivity,
    project => project.time?.lastActive,
    project => project.time?.activityAt,
    project => project.time?.updated,
    project => project.metadata?.activityAt,
    project => project.metadata?.lastActivityAt,
    project => project.meta?.activityAt,
  ]

  function formatTimestamp(value) {
    if (!value) return ''
    try {
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return ''
      return date.toLocaleString(language === 'en' ? 'en-US' : 'zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      })
    } catch {
      return ''
    }
  }

  function candidateDetailLines(project) {
    const lines = []
    const created = formatTimestamp(readProjectTimestamp(project, CREATED_GETTERS))
    if (created) lines.push(t(`创建于 ${created}`, `Created ${created}`))
    const activity = formatTimestamp(readProjectTimestamp(project, ACTIVITY_GETTERS))
    if (activity) lines.push(t(`最近活动于 ${activity}`, `Last active ${activity}`))
    const worktree = cleanText(typeof project?.worktree === 'string' ? project.worktree : '')
    if (worktree) lines.push(t(`目录：${worktree}`, `Folder: ${worktree}`))
    return lines
  }

  function fetchProjects() {
    return Promise.resolve().then(() => bridge.list()).then(result => {
      if (result && typeof result === 'object' && typeof result.language === 'string') {
        setLanguage(result.language, true)
      }
      if (!result || result.ok !== true) {
        throw makeFailure(
          result,
          t('读取项目列表失败，暂时无法删除。', 'Could not read the project list, so deletion is unavailable for now.'),
        )
      }
      return Array.isArray(result.projects) ? result.projects : []
    })
  }

  function archivedRows() {
    return Array.from(document.querySelectorAll(ARCHIVED_ROW_SELECTOR))
  }

  function directRowSpan(row) {
    for (const child of Array.from(row.children)) {
      if (child.tagName === 'SPAN' && !child.hasAttribute('data-os-pd-archived-hint')) return child
    }
    return null
  }

  function directRestoreButton(row) {
    for (const child of Array.from(row.children)) {
      if (child.tagName === 'BUTTON' && !child.hasAttribute('data-os-pd-archived-delete')) return child
    }
    return null
  }

  function archivedRowCandidates(row) {
    const candidates = []
    const restore = directRestoreButton(row)
    const label = restore?.getAttribute('aria-label') || ''
    const match = label.match(/^(?:Restore|恢复)\s+(.+)$/i)
    if (match && match[1].trim()) candidates.push(match[1].trim())
    const shown = directRowSpan(row)?.textContent?.trim() || ''
    if (shown && !candidates.includes(shown)) candidates.push(shown)
    return candidates
  }

  function archivedRowName(row) {
    return archivedRowCandidates(row)[0] || directRowSpan(row)?.textContent?.trim() || ''
  }

  function archivedSignature(rows) {
    return rows.map(row => archivedRowCandidates(row).join('\u0001')).join('\u0002')
  }

  function findArchivedMatches(projects, candidates) {
    const wanted = new Set((candidates || []).filter(Boolean))
    if (!wanted.size) return []
    const matched = new Map()
    for (const project of projects) {
      if (!isArchivedProject(project)) continue
      const id = projectIDOf(project)
      if (!id) continue
      if (wanted.has(projectDisplayName(project))) matched.set(id, project)
    }
    return Array.from(matched.values())
  }

  function distinguishableCandidates(projects) {
    if (!projects || projects.length < 2) return true
    const keys = projects.map(project => candidateDetailLines(project).join('\n'))
    if (keys.some(key => !key)) return false
    return new Set(keys).size === projects.length
  }

  function resetListState() {
    if (listStatus === 'idle' && !listProjects.length && listResultSignature === null &&
        listErrorSignature === null && listRequestSignature === null) return
    listToken += 1
    listStatus = 'idle'
    listProjects = []
    listResultSignature = null
    listErrorSignature = null
    listErrorText = ''
    listRequestSignature = null
    listPromise = null
  }

  function requestList(signature, force = false) {
    if (!force) {
      if (listStatus === 'ready' && listResultSignature === signature) return Promise.resolve()
      if (listStatus === 'loading' && listRequestSignature === signature) return listPromise
      if (listStatus === 'error' && listErrorSignature === signature) return Promise.resolve()
    }
    const token = ++listToken
    listStatus = 'loading'
    listRequestSignature = signature
    listErrorSignature = null
    listPromise = fetchProjects().then(projects => {
      if (token !== listToken) return
      listProjects = projects
      listResultSignature = signature
      listErrorSignature = null
      listErrorText = ''
      listStatus = 'ready'
      listPromise = null
      scheduleSync()
    }, error => {
      if (token !== listToken) return
      listProjects = []
      listResultSignature = null
      listErrorSignature = signature
      listStatus = 'error'
      listErrorText = describeError(
        error,
        t('读取项目列表失败，暂时无法删除。', 'Could not read the project list, so deletion is unavailable for now.'),
      )
      listPromise = null
      scheduleSync()
    })
    return listPromise
  }

  function ensureArchivedSlot(row) {
    const found = Array.from(row.children).filter(child => child.hasAttribute?.('data-os-pd-archived-slot'))
    let slot = found[0] || null
    for (let index = 1; index < found.length; index++) found[index].remove()
    if (slot) return slot
    slot = document.createElement('div')
    slot.className = 'os-pd-archived-slot'
    slot.setAttribute('data-os-pd-archived-slot', '')
    slot.setAttribute('data-no-translate', '')
    slot.setAttribute('translate', 'no')
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'os-pd-archived-delete'
    button.setAttribute('data-os-pd-archived-delete', '')
    button.setAttribute('data-no-translate', '')
    button.setAttribute('translate', 'no')
    button.textContent = t('删除记录', 'Delete record')
    button.disabled = true
    button.addEventListener('click', event => {
      event.preventDefault()
      event.stopPropagation()
      if (button.disabled) return
      const currentRow = button.closest(ARCHIVED_ROW_SELECTOR)
      if (!currentRow) return
      const name = archivedRowName(currentRow)
      openDialog({
        opener: button,
        name,
        expectedName: name,
        source: 'archived',
      })
    })
    const hint = document.createElement('span')
    hint.className = 'os-pd-archived-hint'
    hint.id = `os-pd-archived-hint-${++hintSeq}`
    hint.setAttribute('data-os-pd-archived-hint', '')
    hint.hidden = true
    const retry = document.createElement('button')
    retry.type = 'button'
    retry.className = 'os-pd-archived-retry'
    retry.setAttribute('data-os-pd-archived-retry', '')
    retry.setAttribute('data-no-translate', '')
    retry.setAttribute('translate', 'no')
    retry.textContent = t('重试', 'Retry')
    retry.hidden = true
    retry.addEventListener('click', event => {
      event.preventDefault()
      event.stopPropagation()
      if (retry.hidden) return
      const rows = archivedRows()
      if (!rows.length) return
      requestList(archivedSignature(rows), true)
      scheduleSync()
    })
    slot.append(button, hint, retry)
    row.appendChild(slot)
    return slot
  }

  function setArchivedState(slot, state) {
    const button = slot.querySelector('button[data-os-pd-archived-delete]')
    const hint = slot.querySelector('[data-os-pd-archived-hint]')
    const retry = slot.querySelector('button[data-os-pd-archived-retry]')
    if (!button || !hint || !retry) return
    const buttonText = t('删除记录', 'Delete record')
    if (button.textContent !== buttonText) button.textContent = buttonText
    const retryText = t('重试', 'Retry')
    if (retry.textContent !== retryText) retry.textContent = retryText
    const name = state.name || ''
    const actionLabel = name
      ? t(`删除项目记录“${name}”`, `Delete project record “${name}”`)
      : t('删除项目记录', 'Delete project record')
    const hintText = state.hintText || ''
    const showRetry = Boolean(state.retry) && Boolean(state.disabled)
    if (button.getAttribute('data-os-pd-name') !== name) button.setAttribute('data-os-pd-name', name)
    if (retry.hidden === showRetry) retry.hidden = !showRetry
    if (state.disabled) {
      button.disabled = true
      button.removeAttribute('data-os-pd-project')
      button.removeAttribute('data-highlighted')
      const reason = state.title || t('暂时无法删除该项目。', 'This project cannot be deleted right now.')
      if (button.title !== reason) button.title = reason
      const aria = language === 'en' ? `${actionLabel} (${reason})` : `${actionLabel}（${reason}）`
      if (button.getAttribute('aria-label') !== aria) button.setAttribute('aria-label', aria)
    } else {
      button.disabled = false
      button.removeAttribute('data-os-pd-project')
      const title = state.title || actionLabel
      if (button.title !== title) button.title = title
      const aria = state.title
        ? (language === 'en' ? `${actionLabel} (${state.title})` : `${actionLabel}（${state.title}）`)
        : actionLabel
      if (button.getAttribute('aria-label') !== aria) button.setAttribute('aria-label', aria)
    }
    if (hintText) {
      if (hint.textContent !== hintText) hint.textContent = hintText
      if (hint.hidden) hint.hidden = false
      if (button.getAttribute('aria-describedby') !== hint.id) button.setAttribute('aria-describedby', hint.id)
    } else {
      if (hint.textContent) hint.textContent = ''
      if (!hint.hidden) hint.hidden = true
      button.removeAttribute('aria-describedby')
    }
  }

  function syncArchived() {
    const rows = archivedRows()
    if (!rows.length) {
      resetListState()
      return
    }
    const signature = archivedSignature(rows)
    const matchesCurrent = (listStatus === 'ready' && listResultSignature === signature) ||
      (listStatus === 'loading' && listRequestSignature === signature) ||
      (listStatus === 'error' && listErrorSignature === signature)
    if (!matchesCurrent) requestList(signature)
    for (const row of rows) {
      const slot = ensureArchivedSlot(row)
      const candidates = archivedRowCandidates(row)
      const shownName = archivedRowName(row)
      if (listStatus === 'loading' && listRequestSignature === signature) {
        setArchivedState(slot, {
          disabled: true,
          name: shownName,
          title: t('正在读取项目列表…', 'Reading the project list…'),
        })
        continue
      }
      if (listStatus === 'error' && listErrorSignature === signature) {
        setArchivedState(slot, {
          disabled: true,
          name: shownName,
          title: listErrorText || t('读取项目列表失败，暂时无法删除。', 'Could not read the project list, so deletion is unavailable for now.'),
          hintText: t('列表读取失败', 'List unavailable'),
          retry: true,
        })
        continue
      }
      if (listStatus === 'ready' && listResultSignature === signature) {
        const matches = findArchivedMatches(listProjects, candidates)
        if (matches.length === 1) {
          setArchivedState(slot, {
            disabled: false,
            name: projectDisplayName(matches[0]) || shownName,
          })
        } else if (matches.length > 1) {
          if (distinguishableCandidates(matches)) {
            setArchivedState(slot, {
              disabled: false,
              name: shownName,
              hintText: t('同名项目，点击选择', 'Same-name projects; click to choose'),
            })
          } else {
            setArchivedState(slot, {
              disabled: true,
              name: shownName,
              title: t(
                '存在多个同名且无法区分的已归档项目，暂时无法删除。',
                'Multiple archived projects share this name and cannot be distinguished, so they cannot be deleted right now.',
              ),
              hintText: t('同名项目，无法区分', 'Same-name projects cannot be distinguished'),
            })
          }
        } else {
          setArchivedState(slot, {
            disabled: true,
            name: shownName,
            title: t(
              '未能在已归档项目中确认该项目，可能已被恢复或删除。',
              'This project could not be confirmed among archived projects. It may have been restored or deleted.',
            ),
            hintText: t('无法确认项目', 'Project could not be confirmed'),
          })
        }
        continue
      }
      setArchivedState(slot, {
        disabled: true,
        name: shownName,
        title: t('正在识别项目…', 'Identifying the project…'),
      })
    }
  }

  function rowProjectID(row) {
    if (!row) return ''
    const holder = row.hasAttribute('data-project') ? row : row.querySelector('[data-project]')
    const value = holder?.getAttribute('data-project') || ''
    return value.trim()
  }

  function rowProjectName(row) {
    const trigger = row?.querySelector(TRIGGER_SELECTOR)
    const label = trigger?.getAttribute('aria-label') || ''
    const match = label.match(/Project actions for\s+(.+)$/i) || label.match(/项目操作(?:：|:)\s*(.+)$/)
    const fromLabel = match ? match[1].trim() : ''
    if (fromLabel) return fromLabel
    return row?.querySelector('.science-home__project-name strong')?.textContent?.trim() || ''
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
    if (Date.now() - pendingTriggerAt > 1500) return null
    if (!isTriggerOpen(pendingTrigger)) return null
    if (!pendingTrigger.closest(ROW_SELECTOR)) return null
    if (isTriggerBoundToOther(pendingTrigger, menu)) return null
    return pendingTrigger
  }

  function resolveMenuTarget(menu) {
    if (!menu || !menu.isConnected) return null
    const closed = isMenuClosed(menu)
    let binding = menuBindings.get(menu) || null
    const idTrigger = findTriggerByMenuID(menu)
    if (idTrigger) {
      if (!binding || binding.trigger !== idTrigger) {
        binding = { trigger: idTrigger, row: idTrigger.closest(ROW_SELECTOR), inactive: false }
        menuBindings.set(menu, binding)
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
        binding = { trigger, row: trigger.closest(ROW_SELECTOR), inactive: false }
        menuBindings.set(menu, binding)
      } else if (binding && (!binding.trigger?.isConnected || !binding.row?.isConnected)) {
        menuBindings.delete(menu)
        binding = null
      }
    }
    if (!binding) return null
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
        binding = { trigger: next, row: next.closest(ROW_SELECTOR), inactive: false }
        menuBindings.set(menu, binding)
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
    return { row, trigger: binding.trigger, projectID, name: rowProjectName(row), menu }
  }

  function closeMenu(menu) {
    if (!menu || !menu.isConnected) return
    try {
      const target = menu.querySelector('[role="menuitem"]') || menu
      target.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        bubbles: true,
        cancelable: true,
      }))
    } catch {}
  }

  function highlightOnly(menu, target) {
    if (!menu || !target) return
    for (const element of menu.querySelectorAll('[data-slot="dropdown-menu-item"][data-highlighted]')) {
      if (element !== target) element.removeAttribute('data-highlighted')
    }
    if (!target.hasAttribute('data-disabled')) target.setAttribute('data-highlighted', '')
  }

  function focusMenuItem(menu, item) {
    if (!item) return
    highlightOnly(menu, item)
    focusElement(item)
  }

  function ensureMenuKeyNav(menu) {
    if (navMenus.has(menu)) return
    navMenus.add(menu)
    menu.addEventListener('keydown', event => {
      const ourItem = menu.querySelector('[data-os-pd-menu-item]')
      if (!ourItem) return
      if (!resolveMenuTarget(menu)) return
      const official = Array.from(menu.querySelectorAll('[data-slot="dropdown-menu-item"]'))
        .filter(element => element !== ourItem && !element.hasAttribute('data-os-pd-menu-item'))
      const activeInMenu = document.activeElement && menu.contains(document.activeElement)
        ? document.activeElement
        : null
      const targetItem = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('[data-slot="dropdown-menu-item"]')
        : null
      const active = activeInMenu?.closest?.('[data-slot="dropdown-menu-item"]') || targetItem
      const onOurItem = active === ourItem
      const atFirst = official.length > 0 && active === official[0]
      const atLastOfficial = official.length > 0 && active === official[official.length - 1]
      const focusWith = item => {
        if (!item) return
        event.preventDefault()
        event.stopPropagation()
        focusMenuItem(menu, item)
      }
      if (event.key === 'ArrowDown') {
        if (onOurItem) focusWith(official[0] || ourItem)
        else if (atLastOfficial) focusWith(ourItem)
      } else if (event.key === 'ArrowUp') {
        if (onOurItem) focusWith(official[official.length - 1] || ourItem)
        else if (atFirst) focusWith(ourItem)
      } else if (event.key === 'Home') {
        focusWith(official[0] || ourItem)
      } else if (event.key === 'End') {
        focusWith(ourItem)
      } else if (event.key === 'PageDown') {
        focusWith(ourItem)
      } else if (event.key === 'PageUp') {
        focusWith(official[0] || ourItem)
      } else if (event.key === 'Tab') {
        event.stopPropagation()
      } else if (onOurItem && event.key.length === 1 &&
          event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault()
        event.stopPropagation()
      }
    }, true)
    menu.addEventListener('pointerover', event => {
      const item = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('[data-slot="dropdown-menu-item"]')
        : null
      if (!item || !menu.contains(item)) return
      if (item.hasAttribute('data-disabled')) return
      highlightOnly(menu, item)
    })
    menu.addEventListener('focusin', event => {
      const item = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('[data-slot="dropdown-menu-item"]')
        : null
      if (!item || !menu.contains(item)) return
      if (item.hasAttribute('data-disabled')) return
      highlightOnly(menu, item)
    })
  }

  function activateMenuItem(item, event) {
    if (event) {
      event.preventDefault()
      event.stopPropagation()
    }
    if (!item || !item.isConnected) return
    const menu = item.closest(MENU_SELECTOR)
    if (!menu) return
    if (item.hasAttribute('data-disabled') || item.getAttribute('aria-disabled') === 'true') {
      updateMenuItem(menu, item)
      return
    }
    const target = resolveMenuTarget(menu)
    if (!target) {
      updateMenuItem(menu, item)
      return
    }
    closeMenu(menu)
    openDialog({
      projectID: target.projectID,
      name: target.name,
      opener: target.trigger,
      expectedArchived: false,
    })
  }

  function updateMenuItem(menu, item) {
    const target = resolveMenuTarget(menu)
    if (target) {
      item.removeAttribute('data-disabled')
      item.removeAttribute('aria-disabled')
      item.removeAttribute('title')
      item.setAttribute('data-os-pd-project', target.projectID)
    } else {
      item.setAttribute('data-disabled', '')
      item.setAttribute('aria-disabled', 'true')
      item.setAttribute('title', t(
        '无法确定要删除的项目记录',
        'Could not determine which project record to delete',
      ))
      item.removeAttribute('data-os-pd-project')
      item.removeAttribute('data-highlighted')
    }
  }

  function createMenuItem() {
    const item = document.createElement('div')
    item.className = 'os-pd-menu-item'
    item.setAttribute('role', 'menuitem')
    item.setAttribute('tabindex', '-1')
    item.setAttribute('data-slot', 'dropdown-menu-item')
    item.setAttribute('data-os-pd-menu-item', '')
    item.setAttribute('data-no-translate', '')
    item.setAttribute('translate', 'no')
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('width', '16')
    svg.setAttribute('height', '16')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('fill', 'none')
    svg.setAttribute('stroke', 'currentColor')
    svg.setAttribute('stroke-width', '1.5')
    svg.setAttribute('stroke-linecap', 'round')
    svg.setAttribute('stroke-linejoin', 'round')
    svg.setAttribute('aria-hidden', 'true')
    for (const d of ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6', 'M10 11v6', 'M14 11v6']) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      path.setAttribute('d', d)
      svg.appendChild(path)
    }
    const label = document.createElement('span')
    label.setAttribute('data-slot', 'dropdown-menu-item-label')
    label.textContent = t('删除项目记录…', 'Delete project record…')
    item.append(svg, label)
    item.addEventListener('pointerenter', () => {
      const menu = item.closest(MENU_SELECTOR)
      if (!menu || item.hasAttribute('data-disabled')) return
      highlightOnly(menu, item)
    })
    item.addEventListener('pointerleave', () => {
      if (document.activeElement !== item) item.removeAttribute('data-highlighted')
    })
    item.addEventListener('focus', () => {
      const menu = item.closest(MENU_SELECTOR)
      if (!menu || item.hasAttribute('data-disabled')) return
      highlightOnly(menu, item)
    })
    item.addEventListener('blur', () => item.removeAttribute('data-highlighted'))
    item.addEventListener('click', event => activateMenuItem(item, event))
    item.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'Space' || event.key === 'Spacebar') {
        activateMenuItem(item, event)
      }
    })
    return item
  }

  function syncMenus() {
    for (const menu of Array.from(menuBindings.keys())) {
      if (!menu.isConnected) menuBindings.delete(menu)
    }
    const menus = Array.from(document.querySelectorAll(MENU_SELECTOR))
    for (const menu of menus) {
      const items = Array.from(menu.querySelectorAll('[data-os-pd-menu-item]'))
      let item = items[0] || null
      for (let index = 1; index < items.length; index++) items[index].remove()
      if (!item) {
        item = createMenuItem()
        menu.appendChild(item)
      } else if (menu.lastElementChild !== item) {
        menu.appendChild(item)
      }
      const label = item.querySelector('[data-slot="dropdown-menu-item-label"]')
      const labelText = t('删除项目记录…', 'Delete project record…')
      if (label && label.textContent !== labelText) label.textContent = labelText
      ensureMenuKeyNav(menu)
      updateMenuItem(menu, item)
    }
  }

  function availableButtons(dialog) {
    return Array.from(dialog.actions.querySelectorAll('button:not([disabled])'))
      .filter(button => !button.hidden && button.getAttribute('aria-hidden') !== 'true')
  }

  function focusableControls(dialog) {
    return Array.from(dialog.content.querySelectorAll(
      'button, input, select, textarea, a[href], [tabindex]',
    )).filter(element => {
      if (element === dialog.content) return false
      if (element.disabled) return false
      if (element.getAttribute('aria-hidden') === 'true') return false
      if (element.closest('[hidden]')) return false
      return element.tabIndex >= 0
    })
  }

  function focusDialogButton(dialog, index) {
    const buttons = availableButtons(dialog)
    if (!buttons.length) {
      focusElement(dialog.content)
      return
    }
    const target = index < 0 ? buttons[buttons.length + index] : buttons[index]
    focusElement(target || buttons[0])
  }

  function renderDialog(dialog, spec) {
    dialog.title.textContent = spec.title
    dialog.desc.textContent = spec.description
    dialog.error.hidden = !spec.error
    dialog.error.textContent = spec.error || ''
    dialog.kept.setAttribute(
      'aria-label',
      t('保留在原处、不会被本操作删除的文件夹', 'Folders kept in place and not deleted by this operation'),
    )
    dialog.choices.setAttribute('aria-label', t('选择要删除的项目记录', 'Choose the project record to delete'))
    const keptPaths = normalizeKeptPaths(spec.kept)
    dialog.kept.replaceChildren()
    dialog.kept.hidden = !keptPaths.length
    for (const keptPath of keptPaths) {
      const entry = document.createElement('div')
      entry.className = 'os-pd-kept-path'
      entry.textContent = keptPath
      entry.style.userSelect = 'text'
      entry.style.webkitUserSelect = 'text'
      entry.style.cursor = 'text'
      entry.style.whiteSpace = 'pre-wrap'
      entry.style.overflowWrap = 'anywhere'
      entry.style.wordBreak = 'break-word'
      dialog.kept.appendChild(entry)
    }
    const sessionNoteText = typeof spec.sessionNote === 'string' ? spec.sessionNote.trim() : ''
    dialog.sessionNote.textContent = sessionNoteText
    dialog.sessionNote.hidden = !sessionNoteText
    const confirmNoteText = typeof spec.confirmNote === 'string' ? spec.confirmNote.trim() : ''
    dialog.confirmNote.textContent = confirmNoteText
    dialog.confirmNote.hidden = !confirmNoteText
    const warnings = normalizeWarnings(spec.warnings)
    dialog.warnings.replaceChildren()
    dialog.warnings.hidden = !warnings.length
    if (warnings.length) {
      const lead = document.createElement('p')
      lead.className = 'os-pd-warnings-lead'
      lead.textContent = t(
        '应用内项目记录已删除，但有以下残留需要手动处理：',
        'The in-app project record was deleted, but the following remnants need manual attention:',
      )
      dialog.warnings.appendChild(lead)
      for (const warning of warnings) {
        const entry = document.createElement('div')
        entry.className = 'os-pd-warning'
        entry.textContent = warning
        entry.style.userSelect = 'text'
        entry.style.webkitUserSelect = 'text'
        entry.style.cursor = 'text'
        dialog.warnings.appendChild(entry)
      }
    }
    const describedBy = [dialog.desc.id]
    if (confirmNoteText) describedBy.push(dialog.confirmNote.id)
    if (keptPaths.length) describedBy.push(dialog.kept.id)
    if (sessionNoteText) describedBy.push(dialog.sessionNote.id)
    if (warnings.length) describedBy.push(dialog.warnings.id)
    if (spec.error) describedBy.push(dialog.error.id)
    dialog.content.setAttribute('aria-describedby', describedBy.join(' '))
    if (spec.busy) dialog.content.setAttribute('aria-busy', 'true')
    else dialog.content.removeAttribute('aria-busy')
    dialog.choices.replaceChildren()
    const choices = Array.isArray(spec.choices) ? spec.choices : []
    dialog.choices.hidden = !choices.length
    dialog.selectedChoice = ''
    for (const choice of choices) {
      const label = document.createElement('label')
      label.className = 'os-pd-choice'
      const input = document.createElement('input')
      input.type = 'radio'
      input.name = `os-pd-choice-${dialog.seq}`
      input.value = choice.value
      const text = document.createElement('span')
      text.className = 'os-pd-choice-text'
      const title = document.createElement('span')
      title.className = 'os-pd-choice-title'
      title.textContent = choice.title || ''
      text.appendChild(title)
      for (const line of choice.lines || []) {
        const detail = document.createElement('span')
        detail.className = 'os-pd-choice-detail'
        detail.textContent = line
        text.appendChild(detail)
      }
      input.addEventListener('change', () => {
        if (!input.checked) return
        dialog.selectedChoice = input.value
        const next = dialog.actions.querySelector('button[data-os-pd-choice-next]')
        if (next) next.disabled = false
      })
      label.append(input, text)
      dialog.choices.appendChild(label)
    }
    dialog.actions.replaceChildren()
    for (const config of spec.buttons) {
      const button = document.createElement('button')
      button.type = 'button'
      button.setAttribute('data-component', 'button')
      button.setAttribute('data-size', 'normal')
      button.setAttribute('data-variant', config.variant || 'secondary')
      if (config.danger) button.classList.add('atlas-dialog__danger')
      if (config.choiceNext) button.setAttribute('data-os-pd-choice-next', '')
      button.textContent = config.label
      button.disabled = Boolean(config.disabled)
      if (config.onClick) {
        button.addEventListener('click', event => {
          event.preventDefault()
          event.stopPropagation()
          if (!button.disabled) config.onClick()
        })
      }
      dialog.actions.appendChild(button)
    }
    if (spec.focus === 'content') focusElement(dialog.content)
    else if (spec.focus === 'last') focusDialogButton(dialog, -1)
    else focusDialogButton(dialog, 0)
  }

  function normalizeWarnings(value) {
    if (!Array.isArray(value)) return []
    return value
      .filter(item => typeof item === 'string' && item.trim())
      .map(item => item.trim())
  }

  function normalizeKeptPaths(value) {
    if (!Array.isArray(value)) return []
    const seen = new Set()
    const paths = []
    for (const item of value) {
      if (typeof item !== 'string') continue
      const trimmed = item.trim()
      if (!trimmed || seen.has(trimmed)) continue
      seen.add(trimmed)
      paths.push(trimmed)
    }
    return paths
  }

  function onDialogKeydown(event) {
    const dialog = activeDialog
    if (!dialog || dialog.closed) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (!dialog.locked) closeDialog(dialog)
      return
    }
    if (event.key !== 'Tab') return
    const controls = focusableControls(dialog)
    if (!controls.length) {
      event.preventDefault()
      focusElement(dialog.content)
      return
    }
    const current = document.activeElement
    if (!dialog.content.contains(current) || !controls.includes(current)) {
      event.preventDefault()
      focusElement(event.shiftKey ? controls[controls.length - 1] : controls[0])
      return
    }
    const index = controls.indexOf(current)
    if (event.shiftKey && index <= 0) {
      event.preventDefault()
      focusElement(controls[controls.length - 1])
    } else if (!event.shiftKey && index === controls.length - 1) {
      event.preventDefault()
      focusElement(controls[0])
    }
  }

  function onDialogFocusIn(event) {
    const dialog = activeDialog
    if (!dialog || dialog.closed) return
    if (dialog.content.contains(event.target)) return
    const buttons = availableButtons(dialog)
    focusElement(buttons[0] || focusableControls(dialog)[0] || dialog.content)
  }

  function clearDialogTimer(dialog) {
    if (!dialog || !dialog.reloadTimer) return
    try {
      window.clearTimeout(dialog.reloadTimer)
    } catch {}
    dialog.reloadTimer = null
  }

  function closeDialog(dialog) {
    if (!dialog || dialog.closed || dialog.locked) return
    dialog.closed = true
    clearDialogTimer(dialog)
    if (activeDialog === dialog) activeDialog = null
    document.removeEventListener('keydown', onDialogKeydown, true)
    document.removeEventListener('focusin', onDialogFocusIn, true)
    dialog.overlay.remove()
    dialog.root.remove()
    if (dialog.opener && dialog.opener.isConnected) focusElement(dialog.opener)
  }

  function displayProjectName(dialog) {
    return dialog?.name || t('该项目', 'this project')
  }

  function showDialogError(dialog, message, retry, description) {
    if (!dialog || dialog.closed) return
    dialog.locked = false
    const buttons = [{ label: t('关闭', 'Close'), variant: 'secondary', onClick: () => closeDialog(dialog) }]
    if (typeof retry === 'function') {
      buttons.push({ label: t('重试', 'Retry'), variant: 'primary', danger: true, onClick: retry })
    }
    const name = displayProjectName(dialog)
    renderDialog(dialog, {
      title: t(
        `仅删除 OpenScience 中的项目记录“${name}”？`,
        `Delete only the OpenScience project record “${name}”?`,
      ),
      description,
      kept: dialog.keptPaths,
      sessionNote: dialog.meta?.sessionNote || '',
      error: message,
      choices: null,
      buttons,
      focus: 'first',
      busy: false,
    })
  }

  function renderChooser(dialog, options) {
    dialog.choicesData = options
    dialog.selectedChoice = ''
    const name = displayProjectName(dialog)
    renderDialog(dialog, {
      title: t(
        `仅删除 OpenScience 中的项目记录“${name}”？`,
        `Delete only the OpenScience project record “${name}”?`,
      ),
      description: t(
        '存在多个同名已归档项目，请选择要清理记录的具体项目：',
        'Multiple archived projects share this name. Choose the specific project whose record should be removed:',
      ),
      error: '',
      choices: options.map(option => ({
        value: option.id,
        title: option.name,
        lines: option.lines,
      })),
      buttons: [
        { label: t('取消', 'Cancel'), variant: 'secondary', onClick: () => closeDialog(dialog) },
        {
          label: t('继续', 'Continue'),
          variant: 'primary',
          disabled: true,
          choiceNext: true,
          onClick: () => {
            const chosen = (dialog.choicesData || []).find(option => option.id === dialog.selectedChoice)
            if (!chosen) return
            dialog.projectID = chosen.id
            dialog.name = chosen.name
            dialog.expected = { id: chosen.id, name: chosen.name, archived: true }
            dialog.choicesData = null
            loadPreview(dialog)
          },
        },
      ],
      focus: 'first',
      busy: false,
    })
  }

  async function resolveArchivedFromList(dialog) {
    if (!dialog || dialog.closed) return
    const requestedName = dialog.expectedName || dialog.name || ''
    const shownName = requestedName || t('该项目', 'this project')
    renderDialog(dialog, {
      title: t(
        `仅删除 OpenScience 中的项目记录“${shownName}”？`,
        `Delete only the OpenScience project record “${shownName}”?`,
      ),
      description: t('正在核对已归档项目…', 'Checking archived projects…'),
      error: '',
      choices: null,
      buttons: [
        { label: t('取消', 'Cancel'), variant: 'secondary', onClick: () => closeDialog(dialog) },
        { label: t('继续', 'Continue'), variant: 'primary', disabled: true },
      ],
      focus: 'first',
      busy: true,
    })
    let projects
    try {
      projects = await fetchProjects()
    } catch (error) {
      if (dialog.closed) return
      dialog.state = 'error'
      showDialogError(
        dialog,
        describeError(
          error,
          t('无法读取已归档项目列表，请稍后重试。', 'Could not read the archived project list. Please try again later.'),
        ),
        () => resolveArchivedFromList(dialog),
        t(
          '已归档项目列表读取失败，尚未删除任何项目记录。',
          'The archived project list could not be read. No project record was deleted.',
        ),
      )
      return
    }
    if (dialog.closed) return
    const row = dialog.opener && dialog.opener.isConnected
      ? dialog.opener.closest(ARCHIVED_ROW_SELECTOR)
      : null
    const candidates = row ? archivedRowCandidates(row) : []
    if (requestedName && !candidates.includes(requestedName)) candidates.push(requestedName)
    const matches = findArchivedMatches(projects, candidates)
    if (!matches.length) {
      dialog.state = 'error'
      showDialogError(
        dialog,
        t(
          `未能在已归档列表中找到“${shownName}”，它可能已被恢复或删除。请关闭后刷新页面重试。`,
          `Could not find “${shownName}” in the archived list. It may have been restored or deleted. Close this dialog, refresh the page, and try again.`,
        ),
        () => resolveArchivedFromList(dialog),
        t(
          '未能确认要删除的项目记录，尚未删除任何内容。',
          'Could not confirm which project record to delete. Nothing was deleted.',
        ),
      )
      return
    }
    if (matches.length === 1) {
      const project = matches[0]
      const name = projectDisplayName(project)
      dialog.projectID = projectIDOf(project)
      dialog.name = name
      dialog.expected = { id: dialog.projectID, name, archived: true }
      loadPreview(dialog)
      return
    }
    if (!distinguishableCandidates(matches)) {
      dialog.state = 'error'
      showDialogError(
        dialog,
        t(
          '存在多个同名且无法区分的已归档项目（名称、时间与目录信息相同），已停止删除。请先在列表中整理这些项目后重试。',
          'Multiple archived projects share this name and cannot be distinguished (their name, time, and folder details are identical). Deletion was stopped. Reorganize them in the list, then try again.',
        ),
        () => resolveArchivedFromList(dialog),
        t(
          '存在多个无法区分的同名项目，未确定要删除哪一个项目记录，尚未删除任何内容。',
          'Multiple identical same-name projects could not be distinguished, so no project record was selected for deletion. Nothing was deleted.',
        ),
      )
      return
    }
    const options = matches.map(project => ({
      id: projectIDOf(project),
      name: projectDisplayName(project),
      lines: candidateDetailLines(project),
    }))
    renderChooser(dialog, options)
  }

  function verifyIdentity(dialog, project, { recheck = false } = {}) {
    const expected = dialog.expected
    if (!expected || !project || typeof project !== 'object') return ''
    const refresh = t('请关闭对话框、刷新页面后重试。', 'Close this dialog, refresh the page, and try again.')
    const actualId = projectIDOf(project)
    if (expected.id && actualId && actualId !== expected.id) {
      return t(
        `项目标识与点击时不一致，已取消删除，未做任何改动。${refresh}`,
        `The project identifier no longer matches the project you selected. Deletion was cancelled and nothing was changed. ${refresh}`,
      )
    }
    const actualName = projectDisplayName(project)
    if (expected.name && actualName && actualName !== expected.name) {
      return t(
        `项目名称已从“${expected.name}”变为“${actualName}”，与点击时不一致，已取消删除，未做任何改动。${refresh}`,
        `The project name changed from “${expected.name}” to “${actualName}”, so it no longer matches the project you selected. Deletion was cancelled and nothing was changed. ${refresh}`,
      )
    }
    if (typeof expected.archived === 'boolean') {
      const actualArchived = isArchivedProject(project)
      if (actualArchived !== expected.archived) {
        const allowedAfterPartial = recheck &&
          expected.archived === false &&
          actualArchived === true &&
          (dialog.removeAttempts || 0) > 0
        if (!allowedAfterPartial) {
          return expected.archived
            ? t(
              `该项目已不再处于“已归档”状态（可能已被恢复或删除），与点击时不一致，已取消删除，未做任何改动。${refresh}`,
              `This project is no longer archived (it may have been restored or deleted), so it no longer matches the project you selected. Deletion was cancelled and nothing was changed. ${refresh}`,
            )
            : t(
              `该项目已被归档或状态发生变化，与点击时不一致，已取消删除，未做任何改动。${refresh}`,
              `This project was archived or its status changed, so it no longer matches the project you selected. Deletion was cancelled and nothing was changed. ${refresh}`,
            )
        }
      }
    }
    return ''
  }

  async function loadPreview(dialog) {
    if (!dialog || dialog.closed) return
    dialog.meta = null
    const name = displayProjectName(dialog)
    renderDialog(dialog, {
      title: t(
        `仅删除 OpenScience 中的项目记录“${name}”？`,
        `Delete only the OpenScience project record “${name}”?`,
      ),
      description: t('正在读取项目信息…', 'Reading project information…'),
      error: '',
      choices: null,
      buttons: [
        { label: t('取消', 'Cancel'), variant: 'secondary', onClick: () => closeDialog(dialog) },
        { label: t('继续', 'Continue'), variant: 'primary', disabled: true },
      ],
      focus: 'first',
      busy: true,
    })
    let result
    try {
      result = await Promise.resolve().then(() => bridge.preview(dialog.projectID))
    } catch (error) {
      if (dialog.closed) return
      dialog.state = 'error'
      showDialogError(
        dialog,
        describeError(
          error,
          t('无法读取项目记录信息，请稍后重试。', 'Could not read the project record information. Please try again later.'),
        ),
        () => loadPreview(dialog),
        t(
          '暂时无法读取该项目记录的信息，尚未删除任何内容。',
          'The project record information is unavailable right now. Nothing was deleted.',
        ),
      )
      return
    }
    if (dialog.closed) return
    if (result && typeof result === 'object' && typeof result.language === 'string') {
      setLanguage(result.language, true)
    }
    if (!result || result.ok !== true) {
      dialog.state = 'error'
      showDialogError(
        dialog,
        describeFailure(
          result,
          t('无法读取项目记录信息，请稍后重试。', 'Could not read the project record information. Please try again later.'),
        ),
        () => loadPreview(dialog),
        t(
          '暂时无法读取该项目记录的信息，尚未删除任何内容。',
          'The project record information is unavailable right now. Nothing was deleted.',
        ),
      )
      return
    }
    const project = result.project && typeof result.project === 'object' ? result.project : {}
    const mismatch = verifyIdentity(dialog, project)
    if (mismatch) {
      dialog.state = 'error'
      showDialogError(
        dialog,
        mismatch,
        null,
        t('项目信息与点击时不一致，尚未删除任何内容。', 'The project information no longer matches. Nothing was deleted.'),
      )
      return
    }
    const previewName = cleanText(project.name) || cleanText(lastPathSegment(project.worktree))
    const finalName = previewName ? projectDisplayName(project) : displayProjectName(dialog)
    dialog.name = finalName
    const sessions = countValue(result.sessions)
    const running = hasRunning(result.running)
    const keptPaths = normalizeKeptPaths(result.kept)
    if (!keptPaths.length) {
      const worktree = cleanText(project.worktree)
      if (worktree) keptPaths.push(worktree)
    }
    dialog.keptPaths = keptPaths
    let description = t(
      `该项目的应用内记录及 ${conversationCount(sessions)} 将从 OpenScience 中清理，无法恢复。任何项目文件夹及其中的内容都将保持原样，不会被删除、移动或修改。`,
      `The project's in-app record and ${conversationCount(sessions)} will be removed from OpenScience and cannot be restored. Any project folder and its contents will stay exactly as they are—nothing will be deleted, moved, or modified.`,
    )
    if (running) {
      description += t('删除前会先停止正在运行的任务。', ' Running tasks will be stopped first.')
    }
    const sessionNote = sessions > 0 ? sessionTrashNote() : ''
    dialog.meta = { sessions, running, description, kept: keptPaths, sessionNote }
    renderDialog(dialog, {
      title: t(
        `仅删除 OpenScience 中的项目记录“${finalName}”？`,
        `Delete only the OpenScience project record “${finalName}”?`,
      ),
      description,
      kept: keptPaths,
      sessionNote,
      error: '',
      choices: null,
      buttons: [
        { label: t('取消', 'Cancel'), variant: 'secondary', onClick: () => closeDialog(dialog) },
        { label: t('继续', 'Continue'), variant: 'primary', onClick: () => showFinalConfirmation(dialog) },
      ],
      focus: 'first',
      busy: false,
    })
  }

  function showFinalConfirmation(dialog) {
    if (!dialog || dialog.closed || dialog.locked || dialog.completed) return
    const name = displayProjectName(dialog)
    const sessions = dialog.meta?.sessions || 0
    const keptPaths = dialog.meta?.kept || dialog.keptPaths || []
    const sessionNote = dialog.meta?.sessionNote || (sessions > 0 ? sessionTrashNote() : '')
    let description = t(
      `请再次确认：仅删除 OpenScience 应用内的项目记录“${name}”及其 ${conversationCount(sessions)}。`,
      `Please confirm again: only the in-app OpenScience project record “${name}” and its ${conversationCount(sessions)} will be deleted.`,
    )
    if (dialog.meta?.running) {
      description += t('正在运行的任务会先停止。', ' Running tasks will be stopped first.')
    }
    const confirmNote = t(
      '项目文件夹及其中所有文件和子文件夹都会保持完整，不会被删除、移动或修改。\n应用内项目记录一旦删除将无法恢复。',
      'The project folder and every file and subfolder inside it will remain intact—nothing will be deleted, moved, or modified.\nOnce the in-app project record is deleted, it cannot be restored.',
    )
    renderDialog(dialog, {
      title: t(
        `最终确认：仅删除应用内项目记录“${name}”？`,
        `Final confirmation: delete only the in-app project record “${name}”?`,
      ),
      description,
      confirmNote,
      kept: keptPaths,
      sessionNote,
      error: '',
      choices: null,
      buttons: [
        { label: t('取消', 'Cancel'), variant: 'secondary', onClick: () => closeDialog(dialog) },
        {
          label: t('仅删除项目记录', 'Delete project record only'),
          variant: 'primary',
          danger: true,
          onClick: () => startRemove(dialog),
        },
      ],
      focus: 'first',
      busy: false,
    })
  }

  function attemptReload(dialog) {
    clearDialogTimer(dialog)
    let reloadError = null
    try {
      window.location.reload()
    } catch (error) {
      reloadError = error
    }
    if (reloadError) {
      showCompletedDialog(dialog, reloadError)
      return
    }
    dialog.reloadTimer = window.setTimeout(() => {
      dialog.reloadTimer = null
      if (dialog.closed || !dialog.root.isConnected) return
      showCompletedDialog(dialog, null)
    }, RELOAD_FALLBACK_MS)
  }

  function showCompletedDialog(dialog, reloadError) {
    if (!dialog || dialog.closed) return
    clearDialogTimer(dialog)
    dialog.locked = false
    dialog.completed = true
    dialog.state = 'done'
    const name = displayProjectName(dialog)
    const errorText = reloadError
      ? t(
        `自动刷新页面失败（${describeError(reloadError, t('未知错误', 'Unknown error'))}）。应用内项目记录已删除，请手动刷新页面。`,
        `Automatic page reload failed (${describeError(reloadError, t('未知错误', 'Unknown error'))}). The in-app project record was deleted; refresh the page manually.`,
      )
      : ''
    renderDialog(dialog, {
      title: t(
        `已从 OpenScience 删除应用内项目记录“${name}”`,
        `Deleted the in-app project record “${name}” from OpenScience`,
      ),
      description: t(
        '应用内项目记录已从 OpenScience 删除，任何项目文件夹及其中的内容都保持原样。如果页面没有自动刷新，请手动刷新页面以更新项目列表。',
        'The in-app project record was deleted from OpenScience, and any project folder and its contents remain unchanged. If the page did not reload automatically, refresh it manually to update the project list.',
      ),
      warnings: dialog.warningsList,
      error: errorText,
      choices: null,
      buttons: [
        { label: t('关闭', 'Close'), variant: 'secondary', onClick: () => closeDialog(dialog) },
        {
          label: t('刷新页面', 'Reload page'),
          variant: 'primary',
          onClick: () => attemptReload(dialog),
        },
      ],
      focus: 'first',
      busy: false,
    })
  }

  function showWarningsDialog(dialog, warnings) {
    if (!dialog || dialog.closed) return
    clearDialogTimer(dialog)
    dialog.locked = true
    dialog.completed = true
    dialog.state = 'done'
    dialog.warningsList = warnings
    const name = displayProjectName(dialog)
    renderDialog(dialog, {
      title: t(
        `已从 OpenScience 删除应用内项目记录“${name}”`,
        `Deleted the in-app project record “${name}” from OpenScience`,
      ),
      description: t(
        '应用内项目记录已从 OpenScience 删除，项目文件夹及其中的内容保持原样，页面尚未刷新。',
        'The in-app project record was deleted from OpenScience. The project folder and its contents remain unchanged, and the page has not reloaded yet.',
      ),
      warnings,
      error: '',
      choices: null,
      buttons: [
        {
          label: t('知道了并刷新', 'Got it — reload'),
          variant: 'primary',
          onClick: () => attemptReload(dialog),
        },
      ],
      focus: 'first',
      busy: false,
    })
  }

  async function startRemove(dialog) {
    if (!dialog || dialog.closed || dialog.locked || dialog.completed) return
    dialog.locked = true
    dialog.state = 'removing'
    const description = dialog.meta?.description ||
      t(
        '应用内项目记录将从 OpenScience 中删除，无法恢复。项目文件夹及其中的文件会原样保留，不会被删除、移动或修改。',
        'The in-app project record will be removed from OpenScience and cannot be restored. The project folder and its contents will stay exactly as they are—nothing will be deleted, moved, or modified.',
      )
    const keptPaths = dialog.meta?.kept || dialog.keptPaths || []
    const name = displayProjectName(dialog)
    renderDialog(dialog, {
      title: t(
        `正在删除 OpenScience 应用内项目记录“${name}”…`,
        `Deleting the in-app OpenScience project record “${name}”…`,
      ),
      description,
      kept: keptPaths,
      sessionNote: dialog.meta?.sessionNote || '',
      error: '',
      choices: null,
      buttons: [
        { label: t('取消', 'Cancel'), variant: 'secondary', disabled: true },
        { label: t('正在删除项目记录…', 'Deleting project record…'), variant: 'primary', danger: true, disabled: true },
      ],
      focus: 'content',
      busy: true,
    })
    let verification
    try {
      verification = await Promise.resolve().then(() => bridge.preview(dialog.projectID))
    } catch (error) {
      if (dialog.closed) return
      dialog.state = 'error'
      showDialogError(
        dialog,
        describeError(
          error,
          t('无法核对项目记录信息，尚未删除任何内容。', 'Could not verify the project record information. Nothing was deleted.'),
        ),
        () => startRemove(dialog),
        description,
      )
      return
    }
    if (dialog.closed) return
    if (!verification || verification.ok !== true) {
      dialog.state = 'error'
      showDialogError(
        dialog,
        describeFailure(
          verification,
          t('无法核对项目记录信息，尚未删除任何内容。', 'Could not verify the project record information. Nothing was deleted.'),
        ),
        () => startRemove(dialog),
        description,
      )
      return
    }
    const verifyProject = verification.project && typeof verification.project === 'object'
      ? verification.project
      : {}
    const mismatch = verifyIdentity(dialog, verifyProject, { recheck: true })
    if (mismatch) {
      dialog.state = 'error'
      showDialogError(dialog, mismatch, null, description)
      return
    }
    dialog.removeAttempts = (dialog.removeAttempts || 0) + 1
    let result
    try {
      result = await Promise.resolve().then(() => bridge.remove(dialog.projectID))
    } catch (error) {
      if (dialog.closed) return
      dialog.state = 'error'
      showDialogError(
        dialog,
        describeError(
          error,
          t('删除项目记录失败，请重试。', 'Could not delete the project record. Please try again.'),
        ),
        () => startRemove(dialog),
        description,
      )
      return
    }
    if (!result || result.ok !== true) {
      if (dialog.closed) return
      dialog.state = 'error'
      showDialogError(
        dialog,
        describeFailure(
          result,
          t('删除项目记录失败，请重试。', 'Could not delete the project record. Please try again.'),
        ),
        () => startRemove(dialog),
        description,
      )
      return
    }
    dialog.completed = true
    dialog.state = 'done'
    const warnings = normalizeWarnings(result.warnings)
    dialog.warningsList = warnings
    writeNotice(name)
    if (warnings.length) {
      showWarningsDialog(dialog, warnings)
    } else {
      attemptReload(dialog)
    }
  }

  function openDialog(target) {
    if (activeDialog) {
      const buttons = availableButtons(activeDialog)
      focusElement(buttons[0] || focusableControls(activeDialog)[0] || activeDialog.content)
      return
    }
    if (!target || (!target.projectID && target.source !== 'archived')) return
    if (!document.body) {
      whenBodyReady(() => openDialog(target))
      return
    }
    const seq = ++dialogSeq
    const opener = target.opener && target.opener.isConnected ? target.opener : null
    const overlay = document.createElement('div')
    overlay.setAttribute('data-component', 'dialog-overlay')
    overlay.setAttribute('data-os-pd-dialog', 'overlay')
    overlay.setAttribute('data-no-translate', '')
    overlay.setAttribute('translate', 'no')
    overlay.style.pointerEvents = 'auto'
    const root = document.createElement('div')
    root.setAttribute('data-component', 'dialog')
    root.setAttribute('data-fit', '')
    root.setAttribute('data-os-pd-dialog', 'root')
    root.setAttribute('data-no-translate', '')
    root.setAttribute('translate', 'no')
    const container = document.createElement('div')
    container.setAttribute('data-slot', 'dialog-container')
    const content = document.createElement('div')
    content.setAttribute('data-slot', 'dialog-content')
    content.setAttribute('role', 'alertdialog')
    content.setAttribute('aria-modal', 'true')
    content.setAttribute('tabindex', '-1')
    content.setAttribute('data-no-translate', '')
    content.setAttribute('translate', 'no')
    const titleId = `os-pd-title-${seq}`
    const descId = `os-pd-desc-${seq}`
    const errorId = `os-pd-error-${seq}`
    content.setAttribute('aria-labelledby', titleId)
    content.setAttribute('aria-describedby', descId)
    const header = document.createElement('div')
    header.setAttribute('data-slot', 'dialog-header')
    const title = document.createElement('h2')
    title.id = titleId
    title.setAttribute('data-slot', 'dialog-title')
    header.appendChild(title)
    const desc = document.createElement('p')
    desc.id = descId
    desc.setAttribute('data-slot', 'dialog-description')
    desc.style.display = 'block'
    desc.style.marginLeft = '-4px'
    desc.style.overflowWrap = 'anywhere'
    const body = document.createElement('div')
    body.setAttribute('data-slot', 'dialog-body')
    body.style.overflow = 'auto'
    const kept = document.createElement('div')
    kept.id = `os-pd-kept-${seq}`
    kept.className = 'os-pd-kept'
    kept.setAttribute('role', 'group')
    kept.setAttribute(
      'aria-label',
      t('保留在原处、不会被本操作删除的文件夹', 'Folders kept in place and not deleted by this operation'),
    )
    kept.hidden = true
    const confirmNote = document.createElement('p')
    confirmNote.id = `os-pd-confirm-note-${seq}`
    confirmNote.className = 'os-pd-confirm-note'
    confirmNote.hidden = true
    const sessionNote = document.createElement('p')
    sessionNote.id = `os-pd-session-note-${seq}`
    sessionNote.className = 'os-pd-session-note'
    sessionNote.hidden = true
    const choices = document.createElement('div')
    choices.className = 'os-pd-choices'
    choices.setAttribute('role', 'radiogroup')
    choices.setAttribute('aria-label', t('选择要删除的项目记录', 'Choose the project record to delete'))
    choices.hidden = true
    const warnings = document.createElement('div')
    warnings.id = `os-pd-warnings-${seq}`
    warnings.className = 'os-pd-warnings'
    warnings.setAttribute('role', 'status')
    warnings.setAttribute('aria-live', 'polite')
    warnings.hidden = true
    const error = document.createElement('div')
    error.id = errorId
    error.className = 'os-pd-error'
    error.setAttribute('role', 'alert')
    error.hidden = true
    const actions = document.createElement('div')
    actions.className = 'os-pd-actions'
    body.append(confirmNote, kept, sessionNote, choices, warnings, error, actions)
    content.append(header, desc, body)
    container.appendChild(content)
    root.appendChild(container)
    document.body.append(overlay, root)
    const dialog = {
      seq,
      projectID: String(target.projectID || ''),
      name: target.name || target.expectedName || '',
      expectedName: target.expectedName || '',
      source: target.source || 'menu',
      opener,
      overlay,
      root,
      content,
      title,
      desc,
      confirmNote,
      kept,
      sessionNote,
      choices,
      warnings,
      error,
      actions,
      selectedChoice: '',
      choicesData: null,
      state: 'loading',
      locked: false,
      closed: false,
      completed: false,
      removeAttempts: 0,
      reloadTimer: 0,
      meta: null,
      expected: null,
      keptPaths: [],
      warningsList: [],
    }
    if (dialog.projectID) {
      dialog.expected = {
        id: dialog.projectID,
        name: dialog.name,
        archived: typeof target.expectedArchived === 'boolean' ? target.expectedArchived : undefined,
      }
    }
    activeDialog = dialog
    overlay.addEventListener('click', event => {
      event.preventDefault()
      if (!dialog.locked) closeDialog(dialog)
    })
    document.addEventListener('keydown', onDialogKeydown, true)
    document.addEventListener('focusin', onDialogFocusIn, true)
    if (dialog.source === 'archived' && !dialog.projectID) {
      resolveArchivedFromList(dialog)
    } else {
      loadPreview(dialog)
    }
  }

  function rememberTrigger(event) {
    const target = event.target
    if (!target || typeof target.closest !== 'function') return
    const trigger = target.closest(TRIGGER_SELECTOR)
    if (!trigger) return
    pendingTrigger = trigger
    pendingTriggerAt = Date.now()
    if (pendingTriggerTimer) {
      try { window.clearTimeout(pendingTriggerTimer) } catch {}
    }
    pendingTriggerTimer = window.setTimeout(() => {
      pendingTriggerTimer = 0
      if (Date.now() - pendingTriggerAt >= 1400) pendingTrigger = null
    }, 1500)
  }

  function scheduleSync() {
    if (syncQueued) return
    syncQueued = true
    queueMicrotask(() => {
      syncQueued = false
      sync()
    })
  }

  function relevantMutation(records) {
    for (const record of records) {
      for (const node of [...record.addedNodes, ...record.removedNodes]) {
        if (node.nodeType !== 1) continue
        if (node.matches?.(RELEVANT_SELECTOR) || node.querySelector?.(RELEVANT_SELECTOR)) return true
      }
      const target = record.target
      if (target && target.nodeType === 1 &&
          (target.matches?.(RELEVANT_SELECTOR) || target.closest?.(RELEVANT_SELECTOR))) {
        return true
      }
    }
    return false
  }

  function sync() {
    syncMenus()
    syncArchived()
  }

  installStyle()
  document.addEventListener('pointerdown', rememberTrigger, true)
  document.addEventListener('click', rememberTrigger, true)
  document.addEventListener('keydown', rememberTrigger, true)
  document.addEventListener('focusin', rememberTrigger, true)
  const observer = new MutationObserver(records => {
    if (relevantMutation(records)) scheduleSync()
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })
  const notice = takeNotice()
  sync()
  if (languageResolved) {
    if (notice) showNotice(notice)
  } else {
    Promise.resolve()
      .then(() => bridge.list())
      .then(result => {
        if (result && typeof result === 'object' && typeof result.language === 'string') {
          setLanguage(result.language, true)
        }
        if (notice) showNotice(notice)
      })
      .catch(() => {
        if (notice) showNotice(notice)
      })
  }
})()
