import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

const here = path.dirname(fileURLToPath(import.meta.url))
const run = promisify(execFile)

function shellLauncher() {
  const candidates = []
  if (typeof process.resourcesPath === "string" && process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, "terminal", "pwsh.exe"))
    candidates.push(path.join(process.resourcesPath, "terminal", "bin", "pwsh.exe"))
  }
  candidates.push(path.join(here, "bin", "pwsh.exe"))
  return candidates.find((file) => {
    const normalized = file.toLowerCase()
    if (normalized.includes(`${path.sep}app.asar${path.sep}`) || normalized.endsWith(`${path.sep}app.asar`)) return false
    return existsSync(file)
  }) ?? candidates[0]
}

function candidates(env) {
  const values = new Map(Object.entries(env).map(([key, value]) => [key.toUpperCase(), value]))
  const folders = new Map()
  const add = (directory, ...parts) => {
    if (!directory) return
    const expanded = directory.trim().replace(/^"(.*)"$/, "$1")
      .replace(/%([^%]+)%/g, (token, name) => values.get(name.toUpperCase()) ?? token)
    if (!/^[A-Za-z]:[\\/]/.test(expanded) || /[";\0]|%[^%]+%/.test(expanded)) return
    const folder = path.join(expanded, ...parts)
    if (path.basename(folder).toLowerCase() === "scripts" && path.basename(path.dirname(folder)).toLowerCase() === ".venv") return
    folders.set(folder.toLowerCase(), folder)
  }
  for (const key of ["PROGRAMW6432", "PROGRAMFILES", "PROGRAMFILES(X86)"]) {
    add(values.get(key), "PowerShell", "7")
  }
  const local = values.get("LOCALAPPDATA")
  add(local, "Programs", "PowerShell", "7")
  add(local, "Microsoft", "WindowsApps")
  add(local, "Microsoft", "WinGet", "Links")
  for (const entry of (env.PATH ?? values.get("PATH") ?? "").split(";")) add(entry)
  return [...folders.values()]
}

export async function detectPowerShell(env = process.env) {
  const missing = { ready: false, version: "", executable: "" }
  if (process.platform !== "win32") return missing
  const launcher = shellLauncher().toLowerCase()
  for (const folder of candidates(env)) {
    const executable = path.join(folder, "pwsh.exe")
    if (executable.toLowerCase() === launcher) continue
    // Store aliases are executable reparse points and may fail ordinary file checks.
    if (!existsSync(executable) && path.basename(folder).toLowerCase() !== "windowsapps") continue
    try {
      const { stdout } = await run(executable, ["--version"], {
        cwd: folder, env, windowsHide: true, timeout: 5000, maxBuffer: 4096,
      })
      const version = /^PowerShell\s+(7\.\d+\.\d+(?:[-+][\w.+-]+)?)$/i.exec(stdout.trim())?.[1]
      if (version) return { ready: true, version, executable }
    } catch {
      // A stale alias or broken installation must not hide another working copy.
    }
  }
  return missing
}

export async function shellEnvironment(env = process.env, detected) {
  if (process.platform !== "win32") return {}
  const result = detected ?? await detectPowerShell(env)
  // The sidecar preserves SHELL and XDG_* for both model commands and interactive terminals.
  return { SHELL: shellLauncher(), XDG_OSE_PWSH: result.ready ? result.executable : "" }
}
