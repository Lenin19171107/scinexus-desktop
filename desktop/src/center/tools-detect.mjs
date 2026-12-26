import { execFile } from "node:child_process"
import { existsSync, readdirSync, readFileSync, statfsSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  PYTHON_GROUPS,
  PYTHON_MIN_MINOR,
  TOOLS,
  TORCH_BY_ID,
  isAbsolutePath,
  normalizeToolsSettings,
} from "./tools-catalog.mjs"

const IS_WINDOWS = process.platform === "win32"
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]/g
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g

function cleanOutput(value) {
  return String(value ?? "").replace(ANSI, "").replace(CONTROL, "").replace(/\r\n?/g, "\n")
}

function firstLine(value, max = 180) {
  const line = cleanOutput(value).split("\n").map((item) => item.trim()).find(Boolean) || ""
  return line.slice(0, max)
}

function cleanDate() {
  return new Date().toISOString()
}

export function runCommand(file, args, { timeout = 5000, env = process.env, cwd } = {}) {
  return new Promise((resolve) => {
    let done = false
    const finish = (value) => {
      if (done) return
      done = true
      resolve(value)
    }
    try {
      const child = execFile(
        file,
        args,
        {
          timeout,
          windowsHide: true,
          maxBuffer: 2 * 1024 * 1024,
          encoding: "utf8",
          env,
          cwd,
        },
        (error, stdout, stderr) => {
          finish({
            ok: !error,
            code: typeof error?.code === "number" ? error.code : error ? null : 0,
            timedOut: Boolean(error?.killed && error?.signal),
            stdout: cleanOutput(stdout),
            stderr: cleanOutput(stderr),
            error: error ? String(error.message || error) : null,
            file,
            args,
          })
        },
      )
      child.once("error", (error) => {
        finish({
          ok: false,
          code: null,
          timedOut: false,
          stdout: "",
          stderr: "",
          error: String(error?.message || error),
          file,
          args,
        })
      })
    } catch (error) {
      finish({
        ok: false,
        code: null,
        timedOut: false,
        stdout: "",
        stderr: "",
        error: String(error?.message || error),
        file,
        args,
      })
    }
  })
}

function envGet(env, name) {
  if (!env) return ""
  const direct = env[name]
  if (typeof direct === "string") return direct
  const key = Object.keys(env).find((item) => item.toLowerCase() === name.toLowerCase())
  return key && typeof env[key] === "string" ? env[key] : ""
}

function splitPathValue(value) {
  return String(value || "")
    .split(path.delimiter)
    .map((item) => item.trim().replace(/^"(.*)"$/, "$1"))
    .filter(Boolean)
}

function isFile(file) {
  try {
    return statSync(file).isFile()
  } catch {
    return false
  }
}

function isDirectory(dir) {
  try {
    return statSync(dir).isDirectory()
  } catch {
    return false
  }
}

function uniquePaths(items) {
  const result = []
  const seen = new Set()
  for (const item of items) {
    if (typeof item !== "string" || !item) continue
    const resolved = path.resolve(item)
    const key = IS_WINDOWS ? resolved.toLowerCase() : resolved
    if (seen.has(key)) continue
    seen.add(key)
    result.push(resolved)
  }
  return result
}

function versionedSubdirs(parent, pattern, tails) {
  let entries
  try {
    entries = readdirSync(parent, { withFileTypes: true })
  } catch {
    return []
  }
  return entries
    .filter((entry) => entry.isDirectory() && pattern.test(entry.name))
    .map((entry) => entry.name)
    .sort((left, right) => right.localeCompare(left, undefined, { numeric: true }))
    .flatMap((name) => tails.map((tail) => path.join(parent, name, tail)))
}

function windowsRoots(env = process.env) {
  const home = envGet(env, "USERPROFILE") || os.homedir()
  const systemDrive = envGet(env, "SystemDrive") || "C:"
  const systemRoot = envGet(env, "SystemRoot") || `${systemDrive}\\Windows`
  return {
    home,
    systemDrive,
    systemRoot,
    programFiles: envGet(env, "ProgramFiles") || `${systemDrive}\\Program Files`,
    programFilesX86: envGet(env, "ProgramFiles(x86)") || `${systemDrive}\\Program Files (x86)`,
    localAppData: envGet(env, "LOCALAPPDATA") || path.join(home, "AppData", "Local"),
    appData: envGet(env, "APPDATA") || path.join(home, "AppData", "Roaming"),
    programData: envGet(env, "ProgramData") || `${systemDrive}\\ProgramData`,
  }
}

function knownDirsFor(name, env = process.env) {
  if (!IS_WINDOWS) {
    if (name === "latex") return ["/Library/TeX/texbin", "/usr/local/texlive/current/bin/universal-darwin", "/usr/local/bin", "/usr/bin"]
    if (name === "r") return ["/usr/local/bin", "/usr/bin", "/opt/homebrew/bin"]
    if (name === "poppler") return ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]
    if (name === "zotero") return ["/Applications/Zotero.app/Contents/MacOS", "/usr/bin"]
    if (name === "nvidia-smi") return ["/usr/bin", "/usr/local/nvidia/bin", "/opt/homebrew/bin"]
    return ["/usr/local/bin", "/usr/bin", "/bin", "/opt/homebrew/bin"]
  }
  const roots = windowsRoots(env)
  const {
    localAppData,
    programFiles,
    programFilesX86,
    programData,
    systemDrive,
    systemRoot,
  } = roots
  switch (name) {
    case "python":
      return uniquePaths([
        ...versionedSubdirs(path.join(programFiles, "Python"), /^Python3/i, [""]),
        ...versionedSubdirs(path.join(localAppData, "Programs", "Python"), /^Python3/i, [""]),
        ...versionedSubdirs(`${systemDrive}\\`, /^Python3/i, [""]),
        ...versionedSubdirs(path.join(programFilesX86, "Python"), /^Python3/i, [""]),
      ])
    case "py":
      return [systemRoot, path.join(localAppData, "Programs", "Python", "Launcher")]
    case "pwsh":
      return [
        path.join(programFiles, "PowerShell", "7"),
        path.join(programFilesX86, "PowerShell", "7"),
        path.join(localAppData, "Microsoft", "WindowsApps"),
        path.join(localAppData, "Programs", "PowerShell", "7"),
      ]
    case "git":
      return [
        path.join(programFiles, "Git", "cmd"),
        path.join(programFiles, "Git", "bin"),
        path.join(programFilesX86, "Git", "cmd"),
        path.join(localAppData, "Programs", "Git", "cmd"),
        path.join(localAppData, "Programs", "Git", "bin"),
      ]
    case "pandoc":
      return [
        path.join(localAppData, "Pandoc"),
        path.join(localAppData, "Programs", "Pandoc"),
        path.join(programFiles, "Pandoc"),
      ]
    case "poppler":
      return [
        path.join(programFiles, "poppler", "Library", "bin"),
        path.join(localAppData, "Programs", "poppler", "Library", "bin"),
        path.join(localAppData, "poppler", "Library", "bin"),
        path.join(programData, "chocolatey", "bin"),
        path.join(localAppData, "Microsoft", "WinGet", "Links"),
        path.join(roots.home, "scoop", "shims"),
      ]
    case "latex":
      return uniquePaths([
        path.join(programFiles, "MiKTeX", "miktex", "bin", "x64"),
        path.join(localAppData, "Programs", "MiKTeX", "miktex", "bin", "x64"),
        path.join(localAppData, "Programs", "MiKTeX", "miktex", "bin"),
        ...versionedSubdirs(path.join(systemDrive, "\\", "texlive"), /^\d{4}$/, [
          path.join("bin", "windows"),
          path.join("bin", "win32"),
        ]),
        ...versionedSubdirs(path.join(localAppData, "Programs", "texlive"), /^\d{4}$/, [
          path.join("bin", "windows"),
          path.join("bin", "win32"),
        ]),
      ])
    case "r":
      return uniquePaths([
        ...versionedSubdirs(path.join(programFiles, "R"), /^R-\d/i, ["bin"]),
        ...versionedSubdirs(path.join(localAppData, "Programs", "R"), /^R-\d/i, ["bin"]),
        ...versionedSubdirs(`${systemDrive}\\R`, /^R-\d/i, ["bin"]),
        ...versionedSubdirs(path.join(programFilesX86, "R"), /^R-\d/i, ["bin"]),
      ])
    case "zotero":
      return [
        path.join(programFiles, "Zotero"),
        path.join(programFilesX86, "Zotero"),
        path.join(localAppData, "Zotero"),
        path.join(localAppData, "Programs", "Zotero"),
      ]
    case "nvidia-smi":
      return [
        path.join(systemRoot, "System32"),
        path.join(programFiles, "NVIDIA Corporation", "NVSMI"),
        path.join(localAppData, "Microsoft", "WinGet", "Links"),
      ]
    default:
      return []
  }
}

function searchDirs({ customPaths = [], knownDirs = [], env = process.env } = {}) {
  const pathValue = envGet(env, "PATH") || envGet(env, "Path")
  return uniquePaths([
    ...customPaths.filter(isDirectory),
    ...splitPathValue(pathValue).filter(isDirectory),
    ...knownDirs.filter(isDirectory),
  ])
}

function whichSync(names, dirs) {
  const extensions = IS_WINDOWS ? [".exe", ".com"] : [""]
  for (const name of names) {
    if (path.isAbsolute(name) && isFile(name)) return name
    for (const dir of dirs) {
      for (const extension of extensions) {
        const candidate = path.join(dir, name.toLowerCase().endsWith(extension) ? name : `${name}${extension}`)
        if (isFile(candidate)) return candidate
      }
    }
  }
  return ""
}

function findExecutable(names, { customPaths = [], env = process.env, extraDirs = [], knownKey } = {}) {
  const key = knownKey || names[0]
  const knownDirs = [...extraDirs, ...knownDirsFor(key, env)]
  return whichSync(names, searchDirs({ customPaths, knownDirs, env }))
}

function extractVersion(text, fallbackPattern = /\b(\d+\.\d+(?:\.\d+)*(?:[-+._][A-Za-z0-9.-]+)?)\b/) {
  const match = fallbackPattern.exec(cleanOutput(text))
  return match ? match[1] : null
}

async function probeVersion(file, args, parse, { acceptNonZero = false, timeout = 6000, env = process.env } = {}) {
  const result = await runCommand(file, args, { timeout, env })
  const text = [result.stdout, result.stderr].filter(Boolean).join("\n")
  const version = parse ? parse(text, result) : extractVersion(text)
  const accepted = result.ok || (acceptNonZero && Boolean(version))
  return {
    ok: accepted,
    version: version || null,
    text: firstLine(text),
    code: result.code,
    timedOut: result.timedOut,
    error: accepted ? null : result.error || firstLine(text) || "command failed",
    file,
  }
}

function comparableVersion(version) {
  return String(version || "")
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map((item) => Number(item))
}

function compareVersions(left, right) {
  const a = comparableVersion(left)
  const b = comparableVersion(right)
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const diff = (a[index] || 0) - (b[index] || 0)
    if (diff) return diff
  }
  return 0
}

async function detectPowerShell7({ customPaths = [], env = process.env } = {}) {
  const dirs = searchDirs({ customPaths, knownDirs: knownDirsFor("pwsh", env), env })
  const executables = []
  const seen = new Set()
  for (const dir of dirs) {
    const executable = whichSync(["pwsh"], [dir])
    if (!executable) continue
    const key = IS_WINDOWS ? executable.toLowerCase() : executable
    if (seen.has(key)) continue
    seen.add(key)
    executables.push(executable)
  }
  if (!executables.length) return { status: "missing", version: null, executable: null, error: null }
  const checked = await Promise.all(executables.map(async (executable) => {
    const probe = await probeVersion(executable, ["--version"], (value) => {
      const match = /PowerShell\s+([0-9][^\s]*)/i.exec(value)
      return match ? match[1] : extractVersion(value)
    }, { env })
    const major = probe.version ? Number.parseInt(String(probe.version).split(".")[0], 10) : NaN
    const supported = probe.ok && major === 7
    return {
      executable,
      supported,
      version: probe.version || null,
      error: supported ? null : probe.version ? `PowerShell 7.x required (found ${probe.version})` : probe.error || "version check failed",
    }
  }))
  const supportedVersions = checked.filter((item) => item.supported).sort((left, right) => compareVersions(right.version, left.version))
  if (supportedVersions.length) {
    return { status: "ok", version: supportedVersions[0].version, executable: supportedVersions[0].executable, error: null }
  }
  const found = checked.find((item) => item.version) || checked[0]
  return { status: "partial", version: found?.version || null, executable: found?.executable || null, error: found?.error || "version check failed" }
}

export async function detectPythonBase({ customPaths = [], env = process.env } = {}) {
  const pathValue = envGet(env, "PATH") || envGet(env, "Path")
  const dirs = uniquePaths([
    ...customPaths.filter(isDirectory),
    ...splitPathValue(pathValue).filter(isDirectory),
    ...knownDirsFor("python", env),
  ])
  const candidates = []
  for (const name of ["python", "python3"]) {
    const executable = whichSync([name], dirs)
    if (executable) candidates.push({ path: executable, prefixArgs: [] })
  }
  const pyLauncher = whichSync(["py"], uniquePaths([
    ...customPaths.filter(isDirectory),
    ...splitPathValue(pathValue).filter(isDirectory),
    ...knownDirsFor("py", env),
  ]))
  if (pyLauncher) candidates.push({ path: pyLauncher, prefixArgs: ["-3"] })
  for (const dir of knownDirsFor("python", env)) {
    const executable = path.join(dir, IS_WINDOWS ? "python.exe" : "python3")
    if (isFile(executable)) candidates.push({ path: executable, prefixArgs: [] })
  }
  const unique = []
  const seen = new Set()
  for (const candidate of candidates) {
    const key = `${candidate.path}|${candidate.prefixArgs.join(" ")}`.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      unique.push(candidate)
    }
  }
  const checked = await Promise.all(unique.map(async (candidate) => {
    const result = await runCommand(candidate.path, [...candidate.prefixArgs, "--version"], { timeout: 4000, env })
    const text = [result.stdout, result.stderr].filter(Boolean).join("\n")
    const match = /Python\s+(\d+)\.(\d+)(?:\.(\d+))?([A-Za-z0-9+.-]*)/i.exec(text)
    if (!match) {
      return {
        ...candidate,
        detected: false,
        version: null,
        major: null,
        minor: null,
        supported: false,
        error: result.timedOut ? "timeout" : firstLine(text) || result.error || "not a Python interpreter",
      }
    }
    const major = Number(match[1])
    const minor = Number(match[2])
    const version = `${major}.${minor}${match[3] ? `.${match[3]}` : ""}${match[4] || ""}`
    return {
      ...candidate,
      detected: true,
      version,
      major,
      minor,
      supported: major === 3 && minor >= PYTHON_MIN_MINOR,
      error: null,
    }
  }))
  const detected = checked.filter((item) => item.detected)
  const supported = detected.filter((item) => item.supported).sort((left, right) => compareVersions(right.version, left.version))
  const best = supported[0] || detected.sort((left, right) => compareVersions(right.version, left.version))[0] || null
  return {
    status: supported.length ? "ok" : detected.length ? "partial" : "missing",
    minimum: `3.${PYTHON_MIN_MINOR}+`,
    version: best?.version || null,
    executable: best?.path || null,
    prefixArgs: best?.prefixArgs || [],
    supported: Boolean(supported.length),
    candidates: checked.map((item) => ({
      path: item.path,
      prefixArgs: item.prefixArgs,
      detected: item.detected,
      version: item.version,
      supported: item.supported,
      error: item.error,
    })),
  }
}

function pythonEnv(env = process.env) {
  const next = { ...env }
  for (const key of Object.keys(next)) {
    if (["PYTHONHOME", "PYTHONPATH", "VIRTUAL_ENV", "PYTHONSTARTUP"].includes(key.toUpperCase())) delete next[key]
  }
  return next
}

function venvBin(dir) {
  return path.join(dir, IS_WINDOWS ? "Scripts" : "bin")
}

function venvPythonPath(dir) {
  return path.join(venvBin(dir), IS_WINDOWS ? "python.exe" : "python")
}

export function isVenvReadySync(dir) {
  return Boolean(dir) && isFile(venvPythonPath(dir)) && isFile(path.join(dir, "pyvenv.cfg"))
}

export async function inspectVenv(dir, env = process.env) {
  const resolved = dir ? path.resolve(dir) : ""
  const pythonExe = resolved ? venvPythonPath(resolved) : ""
  if (!resolved || !isDirectory(resolved)) {
    return { path: resolved, exists: false, usable: false, ready: false, python: pythonExe || null, version: null, pipVersion: null, error: null }
  }
  const hasConfig = isFile(path.join(resolved, "pyvenv.cfg"))
  if (!isFile(pythonExe) || !hasConfig) {
    return { path: resolved, exists: true, usable: false, ready: false, python: pythonExe, version: null, pipVersion: null, error: "missing-python" }
  }
  const childEnv = pythonEnv(env)
  const [pythonResult, pipResult] = await Promise.all([
    runCommand(pythonExe, ["--version"], { timeout: 5000, env: childEnv }),
    runCommand(pythonExe, ["-m", "pip", "--version"], { timeout: 5000, env: childEnv }),
  ])
  const pyText = [pythonResult.stdout, pythonResult.stderr].filter(Boolean).join("\n")
  const pyMatch = /Python\s+(\d+\.\d+(?:\.\d+)?[A-Za-z0-9+.-]*)/i.exec(pyText)
  const pipText = [pipResult.stdout, pipResult.stderr].filter(Boolean).join("\n")
  const pipMatch = /pip\s+(\d+\.\d+(?:\.\d+)?[A-Za-z0-9+.-]*)/i.exec(pipText)
  const version = pyMatch ? pyMatch[1] : null
  const pipVersion = pipResult.ok && pipMatch ? pipMatch[1] : pipResult.ok ? firstLine(pipText) || "pip" : null
  let error = null
  if (!pythonResult.ok || !version) error = "python-check-failed"
  else if (!pipResult.ok) error = "pip-unavailable"
  const usable = Boolean(pythonResult.ok && version)
  return {
    path: resolved,
    exists: true,
    usable,
    ready: !error,
    python: pythonExe,
    version,
    pipVersion,
    error,
  }
}

export async function probePythonPackages(python, names, env = process.env) {
  const candidate = typeof python === "string" ? { path: python, prefixArgs: [] } : python
  if (!candidate?.path) return { ok: false, packages: {}, error: "Python interpreter unavailable" }
  const script = [
    "import importlib.metadata as m, json, sys",
    "names = json.loads(sys.argv[1])",
    "out = {}",
    "for name in names:",
    "    try:",
    "        out[name] = m.version(name)",
    "    except Exception:",
    "        out[name] = None",
    "print('__OSE_PACKAGES__' + json.dumps(out))",
  ].join("\n")
  const result = await runCommand(
    candidate.path,
    [...(candidate.prefixArgs || []), "-B", "-c", script, JSON.stringify(names)],
    { timeout: 10000, env: pythonEnv(env) },
  )
  if (!result.ok) return { ok: false, packages: {}, error: firstLine(result.stderr || result.stdout || result.error) || "package probe failed" }
  const line = result.stdout.split("\n").find((item) => item.startsWith("__OSE_PACKAGES__"))
  if (!line) return { ok: false, packages: {}, error: "package probe returned no data" }
  try {
    const packages = JSON.parse(line.slice("__OSE_PACKAGES__".length))
    return { ok: true, packages: packages && typeof packages === "object" ? packages : {}, error: null }
  } catch {
    return { ok: false, packages: {}, error: "package probe returned invalid data" }
  }
}

function torchFlavor(version) {
  if (!version) return null
  const cuda = /\+cu(\d+)/i.exec(version)
  if (cuda) return `cu${cuda[1]}`
  if (/\+cpu/i.test(version)) return "cpu"
  return "unknown"
}

function packageGroupResult(groupId, probe, environment) {
  const group = PYTHON_GROUPS[groupId]
  const packages = {}
  let present = 0
  for (const name of group.packages) {
    const version = probe?.ok && typeof probe.packages[name] === "string" ? probe.packages[name] : null
    packages[name] = { present: Boolean(version), version }
    if (version) present++
  }
  const missing = group.packages.filter((name) => !packages[name].present)
  const status = !probe?.ok
    ? environment
      ? "unknown"
      : "missing"
    : present === group.packages.length
      ? "ok"
      : present
        ? "partial"
        : "missing"
  return {
    status,
    version: present ? Object.values(packages).filter((item) => item.version).map((item) => item.version).join(", ") : null,
    packageCount: group.packages.length,
    presentCount: present,
    packages,
    missing,
    environment,
    error: probe?.error || null,
  }
}

export async function detectGpu({ customPaths = [], env = process.env } = {}) {
  const executable = findExecutable(["nvidia-smi"], {
    customPaths,
    env,
    extraDirs: knownDirsFor("nvidia-smi", env),
  })
  if (!executable) {
    return {
      status: "not_detected",
      present: false,
      gpus: [],
      driverVersion: null,
      recommended: "cpu",
      executable: null,
      detail: "nvidia-smi not found",
    }
  }
  const result = await runCommand(executable, [
    "--query-gpu=name,memory.total,driver_version",
    "--format=csv,noheader,nounits",
  ], { timeout: 5000, env })
  if (!result.ok) {
    return {
      status: result.timedOut ? "unknown" : "not_detected",
      present: false,
      gpus: [],
      driverVersion: null,
      recommended: "cpu",
      executable,
      detail: firstLine(result.stderr || result.stdout || result.error) || "nvidia-smi unavailable",
    }
  }
  const gpus = result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, memory, driver] = line.split(",").map((part) => part.trim())
      return {
        name: name || "NVIDIA GPU",
        memoryMb: Number.isFinite(Number(memory)) ? Number(memory) : null,
        driver: driver || null,
      }
    })
  const driver = gpus.find((item) => item.driver)?.driver || null
  const driverMajor = driver ? Number.parseInt(driver.split(".")[0], 10) : 0
  const present = gpus.length > 0
  return {
    status: present ? "ok" : "not_detected",
    present,
    gpus,
    driverVersion: driver,
    recommended: present ? (driverMajor >= 570 ? "cu128" : "cu126") : "cpu",
    executable,
    detail: present ? null : "no NVIDIA GPU reported",
  }
}

export async function detectR({ customPaths, env }) {
  const dirs = searchDirs({ customPaths, knownDirs: knownDirsFor("r", env), env })
  const executable = whichSync(["Rscript"], dirs)
  if (!executable) return { status: "missing", version: null, executable: null }
  const probe = await probeVersion(executable, ["--version"], (text) => {
    const match = /\bversion\s+([0-9][^\s)]*)/i.exec(text)
    return match ? match[1] : extractVersion(text)
  }, { timeout: 6000, env })
  return {
    status: probe.ok && probe.version ? "ok" : probe.ok ? "partial" : "partial",
    version: probe.version,
    executable,
    error: probe.error,
  }
}

export async function detectRPackages({ r, rLibrary, env }) {
  const group = PYTHON_GROUPS["r-packages"]
  const packages = {}
  if (!r.executable) {
    for (const name of group.packages) packages[name] = { present: false, version: null }
    return {
      status: "missing",
      packages,
      missing: [...group.packages],
      presentCount: 0,
      library: rLibrary,
      error: "Rscript not found",
    }
  }
  const script = [
    "a <- commandArgs(trailingOnly=TRUE)",
    "if (length(a) >= 1 && nzchar(a[1])) .libPaths(c(a[1], .libPaths()))",
    "cat(rownames(installed.packages()), sep='\\n')",
  ].join("; ")
  const result = await runCommand(r.executable, ["--vanilla", "-e", script, isDirectory(rLibrary) ? rLibrary : ""], {
    timeout: 10000,
    env: isDirectory(rLibrary) ? { ...env, R_LIBS: rLibrary } : env,
  })
  if (!result.ok) {
    for (const name of group.packages) packages[name] = { present: false, version: null }
    return {
      status: "unknown",
      packages,
      missing: [...group.packages],
      presentCount: 0,
      library: rLibrary,
      error: firstLine(result.stderr || result.stdout || result.error) || "R package probe failed",
    }
  }
  const installed = new Set(result.stdout.split("\n").map((item) => item.trim()).filter(Boolean))
  let present = 0
  for (const name of group.packages) {
    const found = installed.has(name)
    packages[name] = { present: found, version: null }
    if (found) present++
  }
  const missing = group.packages.filter((name) => !packages[name].present)
  return {
    status: present === group.packages.length ? "ok" : present ? "partial" : "missing",
    packages,
    missing,
    presentCount: present,
    library: rLibrary,
    error: null,
  }
}

async function detectPoppler({ customPaths, env }) {
  const dirs = searchDirs({ customPaths, knownDirs: knownDirsFor("poppler", env), env })
  const names = ["pdftotext", "pdftoppm", "pdfinfo"]
  const commands = {}
  await Promise.all(names.map(async (name) => {
    const executable = whichSync([name], dirs)
    if (!executable) {
      commands[name] = { found: false, ok: false, path: null, version: null }
      return
    }
    const probe = await probeVersion(executable, ["-v"], (text) => {
      const match = /version\s+([0-9][^\s]*)/i.exec(text)
      return match ? match[1] : extractVersion(text)
    }, { acceptNonZero: true, timeout: 5000, env })
    commands[name] = {
      found: true,
      ok: probe.ok && Boolean(probe.version),
      path: executable,
      version: probe.version,
      error: probe.error,
    }
  }))
  const missing = names.filter((name) => !commands[name].ok)
  const versions = [...new Set(names.map((name) => commands[name].version).filter(Boolean))]
  return {
    status: missing.length === 0 ? "ok" : missing.length === names.length ? "missing" : "partial",
    version: versions.join(", ") || null,
    commands,
    missing,
  }
}

async function detectLatex({ customPaths, env }) {
  const dirs = searchDirs({ customPaths, knownDirs: knownDirsFor("latex", env), env })
  const specs = {
    xelatex: ["--version", 7000],
    pdflatex: ["--version", 7000],
    biber: ["--version", 5000],
    latexmk: ["-v", 5000],
    kpsewhich: ["--version", 5000],
  }
  const commands = {}
  await Promise.all(Object.entries(specs).map(async ([name, [arg, timeout]]) => {
    const executable = whichSync([name], dirs)
    if (!executable) {
      commands[name] = { found: false, ok: false, path: null, version: null }
      return
    }
    const probe = await probeVersion(executable, [arg], (text) => {
      if (name === "xelatex" || name === "pdflatex") {
        const match = /\b(TeX Live\s+\d{4}|MiKTeX[^\n]*|XeTeX[^\n]*|[0-9]+\.[0-9]+(?:\.[0-9]+)?)/i.exec(text)
        return match ? match[1].replace(/\s+/g, " ").slice(0, 80) : firstLine(text)
      }
      return extractVersion(text) || firstLine(text)
    }, { timeout, env })
    commands[name] = {
      found: true,
      ok: probe.ok,
      path: executable,
      version: probe.version || probe.text || null,
      error: probe.error,
    }
  }))
  const engine = commands.xelatex.ok ? "xelatex" : commands.pdflatex.ok ? "pdflatex" : null
  const extras = { ctex: null, biblatex: null }
  if (commands.kpsewhich.ok) {
    const kpse = commands.kpsewhich.path
    await Promise.all([["ctex", "ctex.sty"], ["biblatex", "biblatex.sty"]].map(async ([key, file]) => {
      const result = await runCommand(kpse, [file], { timeout: 4000, env })
      extras[key] = result.ok && Boolean(result.stdout.trim())
    }))
  }
  const any = Object.values(commands).some((item) => item.found)
  return {
    status: engine ? "ok" : any ? "partial" : "missing",
    version: engine ? commands[engine].version : null,
    engine,
    commands,
    extras,
    missing: [
      !commands.xelatex.ok && !commands.pdflatex.ok ? "xelatex/pdflatex" : null,
      !commands.biber.ok ? "biber" : null,
      !commands.latexmk.ok ? "latexmk" : null,
    ].filter(Boolean),
  }
}

async function detectZotero({ customPaths, env }) {
  const dirs = searchDirs({ customPaths, knownDirs: knownDirsFor("zotero", env), env })
  const executable = whichSync(["zotero"], dirs)
  if (!executable) return { status: "missing", version: null, executable: null }
  let version = null
  const base = path.dirname(executable)
  for (const ini of [path.join(base, "app", "application.ini"), path.join(base, "application.ini")]) {
    if (!isFile(ini)) continue
    try {
      const text = readFileSync(ini, "utf8")
      const match = /^Version\s*=\s*(.+)$/m.exec(text)
      if (match) {
        version = match[1].trim()
        break
      }
    } catch {}
  }
  return { status: "ok", version, executable }
}

function zoteroProfileRoots(env) {
  const home = envGet(env, "USERPROFILE") || os.homedir()
  if (IS_WINDOWS) return [path.join(envGet(env, "APPDATA") || path.join(home, "AppData", "Roaming"), "Zotero", "Zotero")]
  if (process.platform === "darwin") return [path.join(home, "Library", "Application Support", "Zotero")]
  return [path.join(home, ".zotero", "zotero")]
}

function zoteroProfiles(env) {
  const profiles = []
  for (const root of zoteroProfileRoots(env)) {
    if (!isDirectory(root)) continue
    const ini = path.join(root, "profiles.ini")
    let section = ""
    if (isFile(ini)) {
      try {
        for (const raw of readFileSync(ini, "utf8").split(/\r?\n/)) {
          const line = raw.trim()
          if (line.startsWith("[") && line.endsWith("]")) {
            section = line.slice(1, -1)
            continue
          }
          if (!section.startsWith("Profile")) continue
          const match = /^Path\s*=\s*(.+)$/i.exec(line)
          if (!match) continue
          const profilePath = path.isAbsolute(match[1]) ? match[1] : path.join(root, match[1])
          if (isDirectory(profilePath)) profiles.push(profilePath)
        }
      } catch {}
    }
    const profilesDir = path.join(root, "Profiles")
    if (isDirectory(profilesDir)) {
      try {
        for (const entry of readdirSync(profilesDir, { withFileTypes: true })) {
          if (entry.isDirectory()) profiles.push(path.join(profilesDir, entry.name))
        }
      } catch {}
    }
  }
  return uniquePaths(profiles).slice(0, 30)
}

function profileHasBbt(profileDir) {
  const extensionsJson = path.join(profileDir, "extensions.json")
  if (isFile(extensionsJson)) {
    try {
      const stat = statSync(extensionsJson)
      if (stat.size <= 8 * 1024 * 1024) {
        const text = readFileSync(extensionsJson, "utf8")
        if (/better-bibtex@iris-advies\.com/i.test(text) || /better bibtex/i.test(text)) return true
      }
    } catch {}
  }
  const extensionDir = path.join(profileDir, "extensions")
  if (isDirectory(extensionDir)) {
    try {
      for (const name of readdirSync(extensionDir)) {
        if (/better.?bibtex/i.test(name)) return true
      }
    } catch {}
  }
  return false
}

function detectBbt(env, zotero) {
  const profiles = zoteroProfiles(env)
  const matches = profiles.filter(profileHasBbt)
  if (matches.length) {
    return {
      status: "ok",
      version: null,
      profilesFound: profiles.length,
      matchedProfiles: matches,
      zoteroDetected: zotero.status === "ok",
    }
  }
  return {
    status: "missing",
    version: null,
    profilesFound: profiles.length,
    matchedProfiles: [],
    zoteroDetected: zotero.status === "ok",
    caveat: profiles.length ? "no Better BibTeX metadata found in scanned Zotero profiles" : "Zotero profile directory not found",
  }
}

export function diskInfo(target, env = process.env) {
  let probe = path.resolve(target || ".")
  for (let depth = 0; depth < 30; depth++) {
    if (existsSync(probe)) break
    const parent = path.dirname(probe)
    if (parent === probe) break
    probe = parent
  }
  try {
    const stats = statfsSync(probe)
    const bsize = Number(stats.bsize)
    const freeBytes = bsize * Number(stats.bavail ?? stats.bfree)
    const totalBytes = bsize * Number(stats.blocks)
    if (Number.isFinite(freeBytes)) {
      return { path: probe, freeBytes, totalBytes: Number.isFinite(totalBytes) ? totalBytes : null }
    }
  } catch {}
  return { path: probe, freeBytes: null, totalBytes: null }
}

export async function detectAll({
  profile,
  project = "",
  toolsSettings,
  customPaths,
  env = process.env,
} = {}) {
  const normalized = normalizeToolsSettings({
    ...(toolsSettings && typeof toolsSettings === "object" ? toolsSettings : {}),
    customPaths: Array.isArray(customPaths) ? customPaths : toolsSettings?.customPaths,
  })
  const profileRoot = path.resolve(profile || "")
  const toolsRoot = path.join(profileRoot, "tools")
  const defaultVenvDir = path.join(toolsRoot, "venv")
  const rLibrary = path.join(toolsRoot, "r-library")
  const custom = normalized.customPaths
  const projectRoot = typeof project === "string" && isAbsolutePath(project) ? path.resolve(project) : ""
  const projectVenvDir = projectRoot ? path.join(projectRoot, ".venv") : ""
  const activeProjectRoot =
    normalized.activeProjectVenv && isAbsolutePath(normalized.activeProjectVenv)
      ? path.resolve(normalized.activeProjectVenv)
      : ""
  const activeProjectVenvDir = activeProjectRoot ? path.join(activeProjectRoot, ".venv") : ""

  const pythonBase = await detectPythonBase({ customPaths: custom, env })
  const venvDirs = uniquePaths([
    defaultVenvDir,
    activeProjectVenvDir,
    projectVenvDir,
  ].filter(Boolean))
  const venvDetails = await Promise.all(venvDirs.map((dir) => inspectVenv(dir, env)))
  const keyFor = (dir) => (IS_WINDOWS ? dir.toLowerCase() : dir)
  const venvMap = new Map(venvDirs.map((dir, index) => [keyFor(dir), venvDetails[index]]))
  const defaultVenv = venvMap.get(keyFor(defaultVenvDir))
  const activeProjectVenv = activeProjectVenvDir ? venvMap.get(keyFor(activeProjectVenvDir)) : null
  const projectVenv = projectVenvDir ? venvMap.get(keyFor(projectVenvDir)) : null

  let activePython = null
  let activeEnvironment = null
  if (activeProjectVenv?.usable) {
    activePython = { path: activeProjectVenv.python, prefixArgs: [] }
    activeEnvironment = {
      kind: "active-project-venv",
      path: activeProjectVenv.path,
      executable: activeProjectVenv.python,
      version: activeProjectVenv.version,
      project: activeProjectRoot,
    }
  } else if (defaultVenv?.usable) {
    activePython = { path: defaultVenv.python, prefixArgs: [] }
    activeEnvironment = {
      kind: "default-venv",
      path: defaultVenv.path,
      executable: defaultVenv.python,
      version: defaultVenv.version,
      project: null,
    }
  } else if (pythonBase.supported) {
    activePython = { path: pythonBase.executable, prefixArgs: pythonBase.prefixArgs }
    activeEnvironment = {
      kind: "system-python",
      path: pythonBase.executable,
      executable: pythonBase.executable,
      version: pythonBase.version,
      project: null,
    }
  }

  const allPythonPackages = [
    ...new Set([
      ...PYTHON_GROUPS["python-core"].packages,
      ...PYTHON_GROUPS["python-ml"].packages,
      ...PYTHON_GROUPS["python-notebook"].packages,
      ...PYTHON_GROUPS.pytorch.packages,
    ]),
  ]
  const packageProbe = activePython
    ? await probePythonPackages(activePython, allPythonPackages, env)
    : { ok: false, packages: {}, error: "Python 3.10+ not found" }

  const simpleTasks = {
    r: detectR({ customPaths: custom, env }),
    poppler: detectPoppler({ customPaths: custom, env }),
    latex: detectLatex({ customPaths: custom, env }),
    git: (async () => {
      const executable = findExecutable(["git"], { customPaths: custom, env, knownKey: "git" })
      if (!executable) return { status: "missing", version: null, executable: null }
      const probe = await probeVersion(executable, ["--version"], (text) => {
        const match = /git version\s+([^\s]+)/i.exec(text)
        return match ? match[1] : extractVersion(text)
      }, { env })
      return { status: probe.ok ? "ok" : "partial", version: probe.version, executable, error: probe.error }
    })(),
    pwsh: detectPowerShell7({ customPaths: custom, env }),
    pandoc: (async () => {
      const executable = findExecutable(["pandoc"], { customPaths: custom, env, knownKey: "pandoc" })
      if (!executable) return { status: "missing", version: null, executable: null }
      const probe = await probeVersion(executable, ["--version"], (text) => {
        const match = /pandoc(?:\.exe)?\s+([0-9][^\s]*)/i.exec(text)
        return match ? match[1] : extractVersion(text)
      }, { env })
      return { status: probe.ok ? "ok" : "partial", version: probe.version, executable, error: probe.error }
    })(),
    gpu: detectGpu({ customPaths: custom, env }),
    zotero: detectZotero({ customPaths: custom, env }),
  }

  const [r, poppler, latex, git, pwsh, pandoc, gpu, zotero] = await Promise.all([
    simpleTasks.r,
    simpleTasks.poppler,
    simpleTasks.latex,
    simpleTasks.git,
    simpleTasks.pwsh,
    simpleTasks.pandoc,
    simpleTasks.gpu,
    simpleTasks.zotero,
  ])
  const [rPackages, bbt] = await Promise.all([
    detectRPackages({ r, rLibrary, env }),
    Promise.resolve(detectBbt(env, zotero)),
  ])

  const envInfo = activeEnvironment
    ? {
        kind: activeEnvironment.kind,
        path: activeEnvironment.path,
        executable: activeEnvironment.executable,
        version: activeEnvironment.version,
        project: activeEnvironment.project,
      }
    : null

  const torchPackages = packageGroupResult("pytorch", packageProbe, envInfo)
  const torchVersion = torchPackages.packages.torch?.version || null
  torchPackages.torchVariant = torchFlavor(torchVersion)
  torchPackages.cudaAvailable = null

  const pythonResult = {
    status: pythonBase.status,
    version: pythonBase.version,
    executable: pythonBase.executable,
    prefixArgs: pythonBase.prefixArgs,
    supported: pythonBase.supported,
    minimum: pythonBase.minimum,
    candidates: pythonBase.candidates,
  }

  const detectedTools = {
    python: pythonResult,
    "python-core": packageGroupResult("python-core", packageProbe, envInfo),
    "python-ml": packageGroupResult("python-ml", packageProbe, envInfo),
    "python-notebook": packageGroupResult("python-notebook", packageProbe, envInfo),
    pytorch: torchPackages,
    r,
    "r-packages": rPackages,
    zotero,
    bbt,
    latex,
    pandoc,
    poppler,
    git,
    pwsh,
  }

  const summary = { ok: 0, partial: 0, missing: 0, unknown: 0, total: TOOLS.length }
  for (const tool of TOOLS) {
    const status = detectedTools[tool.id]?.status
    if (Object.hasOwn(summary, status)) summary[status]++
  }

  return {
    scannedAt: cleanDate(),
    platform: process.platform,
    tools: detectedTools,
    environments: {
      root: toolsRoot,
      defaultVenv: { ...defaultVenv, project: null, kind: "default-venv" },
      projectVenv: projectVenv ? { ...projectVenv, project: projectRoot, kind: "project-venv" } : null,
      activeProjectVenv: activeProjectVenv
        ? { ...activeProjectVenv, project: activeProjectRoot, kind: "project-venv" }
        : activeProjectRoot
          ? { path: activeProjectVenvDir, project: activeProjectRoot, exists: false, ready: false, python: null, version: null, pipVersion: null, error: null, kind: "project-venv" }
          : null,
      active: activeEnvironment,
      basePython: {
        status: pythonBase.status,
        version: pythonBase.version,
        executable: pythonBase.executable,
        supported: pythonBase.supported,
        minimum: pythonBase.minimum,
      },
      rLibrary: { path: rLibrary, exists: isDirectory(rLibrary) },
      customPaths: custom.map((entry) => ({ path: entry, exists: isDirectory(entry) })),
      gpu,
    },
    summary,
    project: projectRoot,
    settings: normalized,
  }
}

export function checkTorchVariant(requested, gpu) {
  if (TORCH_BY_ID.has(requested) && requested !== "auto") return requested
  return gpu?.recommended && TORCH_BY_ID.has(gpu.recommended) ? gpu.recommended : "cpu"
}
