// Builds the SciNexus setup window shown by the NSIS installer. It uses the C#
// compiler that ships with Windows, so contributors need no extra SDK.
//   node script/build-setup.mjs
//   node script/build-setup.mjs --preview [folder] [scale] [--version <v>]
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { installerLicenseText } from "./installer-license.mjs"

if (process.platform !== "win32") {
  console.log("The setup window is not built on this platform.")
  process.exit(0)
}

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const buildDir = path.join(desktopDir, "build")
const setupDir = path.join(buildDir, "setup")
const binDir = path.join(setupDir, "bin")
const args = process.argv.slice(2)
const versionIndex = args.indexOf("--version")
const packageVersion = JSON.parse(readFileSync(path.join(desktopDir, "package.json"), "utf8")).version
const version = versionIndex >= 0 ? args[versionIndex + 1] : packageVersion
const versionMatch = /^(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?$/.exec(version ?? "")
if (!versionMatch) throw new Error(`Expected a numeric major.minor.patch version, got: ${version}`)
const numeric = versionMatch.slice(1, 4).map(Number)
if (numeric.some((part) => part > 65535)) throw new Error(`Assembly version component is too large: ${version}`)
const assemblyVersion = `${numeric.join(".")}.0`
const shared = ["Assembly.cs", "Notices.cs", "Orbits.cs", "Paths.cs", "Text.cs", "View.cs"]
const licenseText = await installerLicenseText()

function frameworkDir() {
  const windows = process.env.SystemRoot || process.env.WINDIR || "C:\\Windows"
  const candidate = path.join(windows, "Microsoft.NET", "Framework64", "v4.0.30319")
  if (existsSync(path.join(candidate, "csc.exe"))) return candidate
  throw new Error(`C# compiler csc.exe was not found under ${candidate}`)
}

function compile(sources, target, name) {
  const framework = frameworkDir()
  const output = path.join(binDir, name)
  const temporary = path.join(binDir, `building-${name}`)
  const versionFile = path.join(binDir, "Version.cs")
  const embeddedLicense = path.join(binDir, "EmbeddedLicense.txt")
  mkdirSync(binDir, { recursive: true })
  rmSync(temporary, { force: true })
  writeFileSync(embeddedLicense, licenseText, "utf8")
  writeFileSync(
    versionFile,
    `[assembly: System.Reflection.AssemblyVersion("${assemblyVersion}")]\n[assembly: System.Reflection.AssemblyFileVersion("${assemblyVersion}")]\n`,
  )
  const resources = [
    [path.join(setupDir, "Theme.xaml"), "Theme.xaml"],
    [path.join(setupDir, "Window.xaml"), "Window.xaml"],
    [path.join(buildDir, "icon.png"), "icon.png"],
    [embeddedLicense, "license.txt"],
  ]
  try {
    execFileSync(
      path.join(framework, "csc.exe"),
      [
        "/nologo",
        "/codepage:65001",
        "/utf8output",
        "/optimize+",
        "/warnaserror+",
        `/target:${target}`,
        "/platform:anycpu",
        `/win32icon:${path.join(buildDir, "icon.ico")}`,
        `/win32manifest:${path.join(setupDir, "setup.manifest")}`,
        `/lib:${path.join(framework, "WPF")}`,
        "/reference:PresentationCore.dll",
        "/reference:PresentationFramework.dll",
        "/reference:WindowsBase.dll",
        "/reference:System.Xaml.dll",
        ...resources.map(([file, id]) => `/resource:${file},${id}`),
        `/out:${temporary}`,
        versionFile,
        ...sources.map((source) => path.join(setupDir, source)),
      ],
      { stdio: "inherit", windowsHide: true },
    )
    renameSync(temporary, output)
  } finally {
    rmSync(temporary, { force: true })
    rmSync(versionFile, { force: true })
    rmSync(embeddedLicense, { force: true })
  }
  return output
}

const previewIndex = args.indexOf("--preview")
if (previewIndex >= 0) {
  const folderArg = args[previewIndex + 1]
  const scaleArg = args[previewIndex + 2]
  const folder = path.resolve(folderArg && !folderArg.startsWith("--") ? folderArg : path.join(desktopDir, "dist", "setup-preview"))
  const scale = scaleArg && !scaleArg.startsWith("--") ? scaleArg : "1.5"
  const preview = compile([...shared, "Preview.cs"], "exe", "preview.exe")
  execFileSync(preview, [folder, version, scale], { stdio: "inherit", windowsHide: true })
} else {
  const output = compile([...shared, "Native.cs", "Install.cs", "Program.cs"], "winexe", "SciNexusSetup.exe")
  console.log(`Built ${path.relative(desktopDir, output)}`)
}
