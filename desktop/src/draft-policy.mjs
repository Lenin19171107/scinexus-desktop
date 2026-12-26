import { dialog } from "electron"
import { isZh, settings, save, configDir, profile, stateDir } from "./profile.mjs"
import { parseIntent } from "./center/coop-intent.js"
import { applyPreset } from "./center/coop-policy.js"

export async function draftPolicy(window, address, open) {
  const zh = isZh()
  const text = (chinese, english) => zh ? chinese : english
  const title = text("用输入框草稿调整全局协作", "Change global collaboration from draft")
  const explain = async (message, detail) => {
    const {response} = await dialog.showMessageBox(window, {
      title, message, detail, type: "info", cancelId: 1,
      buttons: [text("打开协作设置", "Open collaboration settings"), text("返回", "Back")],
    })
    if (response === 0) await open("coop")
  }
  try {
    const draft = await window.webContents.executeJavaScript(
      "Array.from(document.querySelectorAll('[data-component=prompt-input]')).find(input => input.isContentEditable && input.getClientRects().length)?.innerText?.trim() || ''")
    if (!draft) {
      return explain(text("先在对话输入框写下想要的分工，暂时不要发送。","Type your request in the chat box without sending it."),
        text("例如「开启协作，使用省钱预设，最大并发 2」。再按 Ctrl+Shift+K 查看预览。","Try “enable cooperation, economy preset, max parallel 2”. Then press Ctrl+Shift+K to preview."))
    }
    const {handle} = await import("./center/models.mjs")
    const models = await handle("models.list", undefined, {address, profile, configDir, stateDir, settings, win: window})
    const current = settings().coop
    const base = current.roles?.length ? current : applyPreset(current, current.preset, models, zh)
    const result = parseIntent(draft, {zh, models, policy: base})
    if (!result.ok || !result.changed || !result.validation.valid) {
      return explain(text("未更改协作设置","No changes applied"), result.validation?.errors?.join("\n") || result.message)
    }
    const detail = [
      ...result.diff.map(item => item.label + "  " + item.before + " → " + item.after),
      ...result.validation.warnings.map(item => item.text),
      text("仅修改全局配置。已单独配置的项目保持原样。草稿不会发送，启用后可能增加模型费用。", "Applies globally except where projects override it. Your draft stays unsent. Enabling cooperation may increase costs."),
    ]
    const { response } = await dialog.showMessageBox(window, {
      type: "question", title, message: text("确认这些分工变化？", "Apply these changes?"),
      detail: detail.join("\n"), defaultId: 2, cancelId: 2,
      buttons: [text("保存", "Save"),text("逐项配置", "Configure manually"),text("取消", "Cancel")],
    })
    if (response === 1) return open("coop")
    if (response !== 0) return
    if (JSON.stringify(settings().coop) !== JSON.stringify(current)) {
      return explain(text("配置已变动，请重新预览。", "Settings changed. Preview again."), "")
    }
    await save({coop:result.policy})
    await explain(text("已保存，请重启 SciNexus以应用。","Saved. Restart SciNexus to apply."),
      text("可在配置中心撤销上一次更改。原草稿仍在输入框中。","Undo is available in Settings. Your draft is still in the input box."))
  } catch (error) {
    if (!window.isDestroyed()) await explain(text("无法处理草稿。", "Could not process draft."), error.message)
  }
}
