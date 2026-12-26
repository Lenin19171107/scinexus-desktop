import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

if (process.platform !== "win32") {
  console.log("Windows shell launcher is not built on this platform.")
  process.exit(0)
}

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const desktopDir = path.resolve(scriptDir, "..")
const terminalDir = path.join(desktopDir, "src", "terminal")
const source = path.join(terminalDir, "launcher.cs")
const binDir = path.join(terminalDir, "bin")
const target = path.join(binDir, "pwsh.exe")
const temporary = path.join(binDir, "pwsh.build.exe")

function findCompiler() {
  const windows = process.env.SystemRoot || process.env.WINDIR || "C:\\Windows"
  for (const framework of ["Framework64", "Framework"]) {
    const candidate = path.join(windows, "Microsoft.NET", framework, "v4.0.30319", "csc.exe")
    if (existsSync(candidate)) return candidate
  }
  throw new Error(`C# compiler csc.exe was not found under ${windows}\\Microsoft.NET`)
}

if (!existsSync(source)) throw new Error(`Shell launcher source is missing: ${source}`)
const compiler = findCompiler()
mkdirSync(binDir, { recursive: true })
rmSync(temporary, { force: true })
try {
  execFileSync(
    compiler,
    ["/nologo", "/codepage:65001", "/optimize+", "/target:exe", "/platform:x64", `/out:${temporary}`, source],
    { stdio: "inherit", windowsHide: true },
  )
  renameSync(temporary, target)
} finally {
  rmSync(temporary, { force: true })
}
console.log(`Built ${path.relative(desktopDir, target)}`)
