import { currentTemplate, defaultTemplate, setTemplate } from "./tools-prompt.js"

export function createPromptEditor(zh, onChange) {
  const root = document.createElement("div")
  root.className = "prompt-editor"
  const actions = document.createElement("div")
  actions.className = "prompt-editor-actions"
  const field = document.createElement("textarea")
  field.rows = 8
  field.autocomplete = "off"
  field.setAttribute("aria-label", zh ? "编辑提示词正文" : "Edit prompt text")
  field.hidden = true
  const message = document.createElement("span")
  message.className = "prompt-editor-note"
  message.setAttribute("role", "status")
  let kind
  let extraLength = 0

  function action(label, handler) {
    const button = document.createElement("button")
    button.type = "button"
    button.className = "prompt-link"
    button.textContent = label
    button.addEventListener("click", handler)
    actions.append(button)
    return button
  }

  function showText(text) {
    field.value = text
    field.setSelectionRange(0, 0)
    field.focus()
    field.scrollTop = 0
    validate()
  }

  const edit = action(zh ? "编辑提示词" : "Edit prompt", () => {
    field.hidden = false
    onChange()
    showText(currentTemplate(zh, kind))
  })
  const apply = action(zh ? "应用修改" : "Apply changes", () => {
    setTemplate(zh, kind, field.value.trim())
    finish()
  })
  const cancel = action(zh ? "取消" : "Cancel", finish)
  const reset = action(zh ? "恢复默认" : "Restore default", () => {
    if (field.hidden) {
      setTemplate(zh, kind, defaultTemplate(zh, kind))
      finish()
    } else {
      showText(defaultTemplate(zh, kind))
    }
  })
  root.append(field, actions, message)

  function finish() {
    field.hidden = true
    field.value = ""
    onChange()
    edit.focus({ preventScroll: true })
  }

  function validate() {
    const text = field.value.trim()
    const excess = text.length + extraLength - 4096
    apply.disabled = !text || excess > 0
    field.setAttribute("aria-invalid", String(apply.disabled))
    if (!text) message.textContent = zh ? "请填写提示词，或恢复默认。" : "Enter a prompt or restore the default."
    else if (excess > 0) message.textContent = zh ? `请再精简 ${excess} 个字符。` : `Shorten by ${excess} characters.`
    else if (kind === "learn") message.textContent = zh
      ? "仅在本窗口生效。软件说明、所选课程和补充内容会自动带入。"
      : "For this window only. Product notes, the selected lesson and your notes are included separately."
    else message.textContent = kind === "tools"
      ? (zh ? "只在本窗口生效。已选需求会另附在末尾。" : "Applies in this window only. Selected needs are appended separately.")
      : (zh ? "只在本窗口生效。补充的想法会另附在末尾。" : "Applies in this window only. Your idea is appended separately.")
  }
  field.addEventListener("input", validate)

  function sync(nextKind, fullText, busy) {
    kind = nextKind
    const current = currentTemplate(zh, kind)
    extraLength = fullText.length - current.length
    edit.disabled = busy
    edit.hidden = !field.hidden
    apply.hidden = cancel.hidden = field.hidden
    reset.disabled = busy || (field.hidden && current === defaultTemplate(zh, kind))
    if (field.hidden) {
      message.textContent = current === defaultTemplate(zh, kind) ? "" : (zh ? "已自定义 · 仅本窗口" : "Edited for this window")
    } else {
      validate()
    }
  }

  return { root, sync, get editing() { return !field.hidden } }
}
