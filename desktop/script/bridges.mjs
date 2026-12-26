import {readFile, writeFile} from "node:fs/promises"
import {Script} from "node:vm"

const source = file => new URL("../src/" + file, import.meta.url)
const read = file => readFile(source(file), "utf8")
const script = await read("runtime/ui-codex.js")
const sidebar = (await read("bridge/ui-preload.cjs")).replace("__OPENSCIENCE_UI_SOURCE__", () => script)
const modules = ["voice", "agents", "entry", "project-delete", "skill-mentions", "files"]
const bridges = await Promise.all(modules.map(name => read("bridge/" + name + "-preload.cjs")))
const bundle = [await read("preload.cjs"), sidebar, ...bridges].join("\n;\n")
new Script(bundle, {filename: "workspace-preload.cjs"})
await writeFile(source("workspace-preload.cjs"), bundle)
