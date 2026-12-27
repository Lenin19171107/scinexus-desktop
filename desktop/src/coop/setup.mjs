import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { randomUUID } from "node:crypto"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { preferences } from "./policy.mjs"

const marker = "// OpenScience Enhanced · managed coop loader\n"
const guidanceMarker = "// OpenScience Enhanced · conversation-only tutorials\n"
const relayMarker = "// SciNexus · managed workbench tools\n"

export async function prepare({ profile, configDir, stateDir }) {
  const prefs = preferences(profile, configDir)
  const enabled = [prefs.coop, ...Object.values(prefs.projectCoop ?? {})].some(policy => policy?.enabled === true)
  const folder = path.join(configDir, "plugins")
  const directory = process.env.OSE_COOP_DIR || fileURLToPath(new URL(".", import.meta.url))
  const relay = path.join(folder, "scinexus-workbench.js")
  const entryPoint = pathToFileURL(path.join(directory, "relay-plugin.mjs")).href
  const relaySource = relayMarker + "export {default} from " + JSON.stringify(entryPoint) + "\n"
  const oldRelay = await readFile(relay, "utf8").catch(error => {
    if (error.code !== "ENOENT") throw error
  })
  if (oldRelay === undefined || (oldRelay.startsWith(relayMarker) && oldRelay !== relaySource)) {
    await mkdir(folder, {recursive:true})
    const temporary = relay + "." + randomUUID() + ".tmp"
    await writeFile(temporary, relaySource, {mode:0o600,flag:"wx"})
    await rename(temporary, relay)
  } else if (oldRelay !== relaySource) {
    console.warn("Workbench tool loader name already in use; keeping the user's plugin.")
  }
  const guidance = path.join(folder, "ose-guidance.js")
  const script = guidanceMarker + "export { default } from " + JSON.stringify(pathToFileURL(path.join(directory, "guidance.mjs")).href) + "\n"
  const existing = await readFile(guidance, "utf8").catch(error => {
    if (error.code !== "ENOENT") throw error
  })
  if (existing === undefined || (existing.startsWith(guidanceMarker) && existing !== script)) {
    await mkdir(folder, { recursive: true })
    const temporary = guidance + "." + process.pid + ".tmp"
    await writeFile(temporary, script)
    await rename(temporary, guidance)
  }
  const loader = path.join(folder, "ose-coop.js")
  const current = await readFile(loader, "utf8").catch(error => {
    if (error.code !== "ENOENT") throw error
  })
  if (current !== undefined && !current.startsWith(marker)) {
    if (!enabled) return
    throw new Error(prefs.language === "en" ? "The coop loader path is already in use." : "协作插件入口已被其他文件占用。")
  }
  if (!enabled) {
    if (current !== undefined) await unlink(loader)
    return
  }

  const entry = path.join(directory, "index.mjs")
  const resolve = createRequire(entry).resolve
  resolve(entry)
  resolve("zod")
  const paths = JSON.stringify({ profile, configDir, stateDir })
  const source = marker + "import initialize from " + JSON.stringify(pathToFileURL(entry).href) +
    "\nexport default context => initialize(context, " + paths + ")\n"
  if (current === source) return
  await mkdir(folder, { recursive: true })
  const temporary = loader + "." + process.pid + ".tmp"
  await writeFile(temporary, source)
  await rename(temporary, loader)
}
