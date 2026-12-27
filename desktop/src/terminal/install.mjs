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
      "缘由：科研枢纽的内置终端和所有模型的本机命令都要求 PowerShell 7，系统自带的 Windows PowerShell 不会被回退使用。\n来源与渠道：确认后仅通过本机 WinGet 客户端，从名为 winget 的清单源执行精确包 Microsoft.PowerShell，并接受该包和软件源的协议。这是 WinGet 渠道，不是从微软下载页直接下载，也不是应用自带安装包。\n范围与位置：由微软安装程序决定安装到用户或系统程序目录，可能创建卸载项、请求管理员确认并更新 PATH；不会卸载 Windows PowerShell，也不会把安装写入科研枢纽的应用目录。\n空间风险：实际下载量、临时文件和最终占用未预先测量，可用空间是否足够未知，磁盘不足可能失败。软件免费，下载会消耗网络流量。\n可以先不安装：选择“稍后再说”不会运行 WinGet 或改动系统，仍可继续普通对话；需要本机命令的任务会等待 PowerShell 7。",
      "Why: SciNexus's built-in terminal and local model commands require PowerShell 7; it does not fall back to Windows PowerShell.\nSource and channel: after you confirm, the local WinGet client alone acts on the exact package Microsoft.PowerShell from the manifest source named winget, accepting its package and source agreements. This is the WinGet channel, not a direct download from Microsoft's download page and not an installer bundled with the app.\nScope and location: Microsoft's installer chooses a user or system program location, may create an uninstall entry, request administrator approval, and update PATH. It does not remove Windows PowerShell or install into SciNexus's application folder.\nSpace risk: the actual download, temporary files, and final footprint were not measured beforehand; whether free space is enough is unknown, and insufficient disk space may cause failure. The software is free; downloading uses network data.\nYou can skip this: choosing Later runs no WinGet command and changes nothing. You can keep using ordinary chat; tasks that need local commands wait for PowerShell 7."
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
