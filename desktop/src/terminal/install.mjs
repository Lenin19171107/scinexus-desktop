import { dialog, shell } from "electron"
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { promisify } from "node:util"
import { isZh, profile, settings } from "../profile.mjs"
import { environment } from "../center/tools.mjs"
import { detectPowerShell } from "./index.mjs"

const run = promisify(execFile)
const guide = () => "https://learn.microsoft.com/" + (isZh() ? "zh-cn" : "en-us") + "/powershell/scripting/install/install-powershell-on-windows"
let startupShell
let pending

function packageManager() {
  const base = process.env.LOCALAPPDATA
  if (!base || !path.isAbsolute(base)) return ""
  const file = path.join(base, "Microsoft", "WindowsApps", "winget.exe")
  return existsSync(file) ? file : ""
}

export function rememberShell(detected) {
  startupShell = detected.executable || ""
}

export async function shellStatus() {
  const tools = await environment({profile, settings})
  const result = await detectPowerShell({...process.env, ...tools})
  return {
    ...result, winget: Boolean(packageManager()),
    restart: result.ready && result.executable !== startupShell,
  }
}

async function install(owner) {
  const text = (zh, en) => isZh() ? zh : en
  const show = options => {
    const message = {title: text("科研枢纽 · PowerShell 7", "SciNexus · PowerShell 7"), ...options}
    return owner && !owner.isDestroyed()
      ? dialog.showMessageBox(owner, message)
      : dialog.showMessageBox(message)
  }
  const status = await shellStatus()
  if (status.ready) {
    await show({
      type: "info",
      message: text("已检测到 PowerShell ", "Detected PowerShell ") + status.version,
      detail: status.executable + "\n" + (status.restart
        ? text("请重启科研枢纽，让终端和模型命令使用它。", "Restart SciNexus to use it in terminals and model commands.")
        : text("内置终端和所有模型的本机命令都使用 PowerShell 7。如果提示安全隔离环境不可用，请检查工作区的隔离与审批设置。重新安装 PowerShell 无法解决这类权限问题。", "The terminal and local model commands use PowerShell 7. If the sandbox is unavailable, review workspace isolation and approvals. Reinstalling PowerShell will not resolve a permission error.")),
    })
    return status
  }
  const help = async message => {
    const choice = await show({
      type: "info", message,
      detail: text("请按微软官方说明安装 PowerShell 7，完成后重启科研枢纽。现在可以继续聊天。", "Follow Microsoft's guide to install PowerShell 7, then restart SciNexus. You can keep chatting for now."),
      buttons: [text("打开微软安装说明", "Open Microsoft guide"), text("稍后", "Later")],
      defaultId: 1, cancelId: 1,
    })
    if (choice.response === 0) await shell.openExternal(guide())
  }
  const winget = packageManager()
  if (!winget) {
    await help(text("未检测到可用的 WinGet。", "WinGet is unavailable."))
    return status
  }
  const choice = await show({
    type: "question",
    message: text("为这台电脑安装 PowerShell 7？", "Install PowerShell 7 on this PC?"),
    detail: text(
      "科研枢纽的终端和模型命令需要 PowerShell 7。确认后，WinGet 将联网从 winget 源下载并安装 Microsoft.PowerShell，接受该包和软件源的协议。安装位置由微软安装程序决定，可能需要管理员确认并更新 PATH。该软件免费，下载会使用网络流量。系统自带的 Windows PowerShell 会保留。可以稍后安装，期间仍可聊天。",
      "The terminal and model commands in SciNexus require PowerShell 7. WinGet will download Microsoft.PowerShell from the winget source and accept the package and source agreements. Microsoft's installer chooses the location, may request administrator approval and may update PATH. The software is free. Network data charges may apply. Windows PowerShell stays installed. You can still chat if you skip this step."
    ),
    buttons: [text("同意并安装", "Agree and install"), text("稍后再说", "Later"), text("查看官方说明", "Read Microsoft guide")],
    defaultId: 1, cancelId: 1,
  })
  if (choice.response === 2) await shell.openExternal(guide())
  if (choice.response !== 0) return status
  let failure = ""
  try {
    await run(winget, [
      "install", "--id", "Microsoft.PowerShell", "--exact", "--source", "winget",
      "--accept-source-agreements", "--accept-package-agreements", "--disable-interactivity",
    ], {windowsHide: true, cwd: profile, maxBuffer: 8 * 1024 * 1024})
  } catch (error) {
    failure = String(error.code ?? "")
  }
  const checked = await shellStatus()
  if (checked.ready) {
    await show({
      type: "info", message: text("PowerShell 7 已就绪，请重启科研枢纽。", "PowerShell 7 is ready. Restart SciNexus to use it."),
      detail: checked.executable,
    })
  } else {
    await help(failure
      ? text("WinGet 未完成安装，错误码 ", "WinGet did not complete installation. Error code ") + failure
      : text("尚未检测到 PowerShell 7，请先重启科研枢纽再检查。", "PowerShell 7 was not detected yet. Restart SciNexus and check again."))
  }
  return checked
}

export function offerPowerShell(owner) {
  pending ??= install(owner).finally(() => { pending = undefined })
  return pending
}
