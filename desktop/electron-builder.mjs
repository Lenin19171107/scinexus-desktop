// Modified by OpenScience Enhanced contributors: packages the Windows community edition (product identity, icons, one setup window from build/setup, bundled LICENSE/NOTICE/TRADEMARKS and community-edition resources).
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { TEST_BUILD_MARKER } from "./src/launch-switches.mjs"
import { windowsSigning } from "./windows-signing.mjs"

const source = fileURLToPath(new URL("./.runtime/openscience.exe", import.meta.url))
if (!existsSync(source)) throw new Error("Run npm run prepare-app first")
const version = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version
const brand = JSON.parse(readFileSync(new URL("./brand.json", import.meta.url), "utf8"))

export default {
  // Refuse test builds with debugger access.
  afterPack: async ({ appOutDir, packager }) => {
    const marker = path.join(packager.getResourcesDir(appOutDir), TEST_BUILD_MARKER)
    if (existsSync(marker)) throw new Error(`The package holds ${marker}; it must never ship`)
  },
  appId: brand.windowsId,
  productName: brand.name,
  executableName: brand.name,
  artifactName: brand.name + "-${version}-Windows-${arch}.${ext}",
  electronDist: "node_modules/electron/dist",
  extraMetadata: { version },
  directories: { output: "dist" },
  files: ["src/**/*", "src/visual/lib/**/*", "package.json", "brand.json", "!src/terminal/bin/**", "!src/bridge/**", "!src/**/.*/**", "!src/**/*.test.*", "!src/skills/_check.mjs"],
  extraResources: [
    {
      from: path.resolve(source),
      to: "sidecar/openscience.exe",
    },
    // The project's licence and third-party notices travel with the app; the
    // bundled visual libraries' own licence texts are in src/visual/lib/licenses.
    { from: fileURLToPath(new URL("../LICENSE", import.meta.url)), to: "LICENSE" },
    { from: fileURLToPath(new URL("../NOTICE", import.meta.url)), to: "NOTICE" },
    { from: fileURLToPath(new URL("../TRADEMARKS.md", import.meta.url)), to: "TRADEMARKS.md" },
    { from: "src/terminal/bin", to: "terminal" },
    { from: "src/coop", to: "coop", filter: ["*.mjs", "*.md"] },
    { from: "node_modules/zod", to: "coop/node_modules/zod", filter: ["**/*", "!src/**", "!**/*.ts"] },
  ],
  asar: true,
  // The visual engine serves these with plain file descriptors, which cannot
  // read inside app.asar; main.mjs points libDir at the unpacked copy.
  asarUnpack: ["src/visual/lib/**"],
  // Chromium then encrypts the cookie store with the OS keyring (the web
  // partition's sign-ins above all). One-way: existing plain cookies are
  // encrypted when next written. Never turn it off in a later release: every
  // user's stored cookies (website sign-ins and the workspace's own) would
  // become unreadable.
  //
  electronFuses: {
    runAsNode: false,
    enableCookieEncryption: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
  },
  win: {
    target: ["nsis"],
    icon: "build/icon.ico",
    ...(process.platform === "win32"
      ? windowsSigning(process.env)
      : { forceCodeSigning: false, signExecutable: false }),
  },
  nsis: {
    oneClick: false, allowToChangeInstallationDirectory: false, perMachine: false,
    createDesktopShortcut: true, createStartMenuShortcut: true,
    shortcutName: brand.name, deleteAppDataOnUninstall: false,
    runAfterFinish: true, installerLanguages: ["zh_CN", "en_US"],
    installerIcon: "build/icon.ico",
    include: "build/installer-OpenScience.nsh",
  },
}
