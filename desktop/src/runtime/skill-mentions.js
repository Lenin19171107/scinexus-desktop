(() => {
  if (window.__openscienceSkillMentionsUi) return
  window.__openscienceSkillMentionsUi = true
  try {
    if (document.querySelector("style[data-os-skill-mentions]")) return
    const style = document.createElement("style")
    style.setAttribute("data-os-skill-mentions", "")
    style.textContent = `
[data-component="prompt-input"] span[data-type="skill"],
[data-component="user-message"] [data-highlight="skill"] {
  position: relative;
  display: inline-flex;
  align-items: center;
  height: 1.55em;
  padding: 0 0.46em;
  margin: 0 0.12em;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--syntax-info, #3b82f6) 38%, transparent);
  background: color-mix(in srgb, var(--syntax-info, #3b82f6) 14%, transparent);
  color: var(--syntax-info, #2563eb);
  font-weight: 500;
  line-height: 1.2;
  white-space: nowrap;
  vertical-align: baseline;
  cursor: default;
}
[data-component="prompt-input"] span[data-type="skill"] > .os-skill-raw,
[data-component="user-message"] [data-highlight="skill"] > .os-skill-raw {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  opacity: 0;
  pointer-events: none;
  white-space: nowrap;
}
[data-component="prompt-input"] span[data-type="skill"]::before,
[data-component="user-message"] [data-highlight="skill"]::before {
  content: attr(data-skill-label);
}
.workspace-composer > .os-skill-error {
  position: absolute;
  left: 12px;
  bottom: calc(100% + 8px);
  z-index: 30;
  max-width: min(520px, calc(100vw - 48px));
  padding: 7px 10px;
  border: 1px solid color-mix(in srgb, var(--syntax-error, #dc2626) 42%, transparent);
  border-radius: 8px;
  background: var(--background-strong, #ffffff);
  color: var(--syntax-error, #b91c1c);
  font-size: 12px;
  line-height: 1.45;
  box-shadow: 0 8px 24px color-mix(in srgb, #000 18%, transparent);
}
`
    ;(document.head || document.documentElement).appendChild(style)
  } catch {}
})()
