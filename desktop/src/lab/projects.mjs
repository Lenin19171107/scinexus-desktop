import {randomUUID} from "node:crypto"
import {mkdir, readFile, realpath, rename, stat, unlink, writeFile} from "node:fs/promises"
import path from "node:path"
import {canonicalDirectory, isPathInside, normalizeRelativePath, samePath} from "../center/research-store.mjs"

const store = stateDir => path.join(stateDir, "research-ledger")
const registry = stateDir => path.join(store(stateDir), "projects.json")
const validID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, "utf8"))
  } catch (error) {
    if (error.code === "ENOENT") return fallback
    throw error
  }
}

async function saveJson(file, value, check) {
  const temporary = file + "." + randomUUID() + ".tmp"
  const body = JSON.stringify(value)
  try {
    await writeFile(temporary, body, {flag: "wx", mode: 0o600, flush: true})
    await check?.()
    await rename(temporary, file)
  } catch (error) {
    await unlink(temporary).catch(() => {})
    throw error
  }
}

async function identity(root) {
  const info = await stat(root, {bigint: true})
  if (!info.isDirectory() || !info.ino) throw new Error("无法识别项目目录 / Cannot identify project folder")
  return [info.dev, info.ino, info.birthtimeNs].join(":")
}

export async function bindings(stateDir) {
  const entries = await readJson(registry(stateDir), [])
  if (!Array.isArray(entries) || entries.some(item => !validID.test(item?.id) ||
    typeof item.root !== "string" || !path.isAbsolute(item.root) || typeof item.identity !== "string")) {
    throw new Error("项目索引格式异常，已停止写入 / Invalid project index. No changes made.")
  }
  return entries
}

export async function lookup(stateDir, directory) {
  const root = await canonicalDirectory(directory)
  const key = await identity(root)
  const entries = await bindings(stateDir)
  const matching = entries.find(item => samePath(item.root, root) && item.identity === key)
  const used = entries.some(item => samePath(item.root, root) || item.aliases?.some(old => samePath(old, root)))
  return {root, key, entries, matching, used}
}

let registryTail = Promise.resolve()
function changeRegistry(operation) {
  const task = registryTail.then(operation)
  registryTail = task.catch(() => {})
  return task
}

export function bind(stateDir, directory, options) {
  return changeRegistry(() => bindFolder(stateDir, directory, options))
}

async function bindFolder(stateDir, directory, {restore = false, previousId, name} = {}) {
  const {root, key, entries, matching, used} = await lookup(stateDir, directory)
  if (path.dirname(root) === root || samePath(root, stateDir) || isPathInside(stateDir, root)) {
    throw new Error("请选择项目文件夹 / Select a project folder")
  }
  if (matching && previousId && previousId !== matching.id) {
    throw new Error("目标已关联另一项目 / This folder already belongs to a different project")
  }
  let item = previousId ? entries.find(entry => entry.id === previousId) : matching
  if (previousId && !item) throw new Error("原项目不存在 / Project not found")
  if (item && !item.detached && item === matching) return item
  if (item?.detached && !restore) return null
  if (!item) {
    item = {id: randomUUID(), aliases: [], allowLegacy: !used, createdAt: Date.now()}
    entries.push(item)
  } else if (!samePath(root, item.root) || key !== item.identity) {
    item.aliases = [...new Set([...(item.aliases ?? []), item.root])]
    item.allowLegacy = false
    item.relocatedAt = Date.now()
  }
  Object.assign(item, {root, identity: key, name: name || path.basename(root), detached: false})
  await mkdir(store(stateDir), {recursive: true, mode: 0o700})
  await saveJson(registry(stateDir), entries)
  return item
}

export function detach(stateDir, id) {
  return changeRegistry(() => detachFolder(stateDir, id))
}

async function detachFolder(stateDir, id) {
  const entries = await bindings(stateDir)
  const item = entries.find(entry => entry.id === id)
  if (!item) return
  item.detached = true
  await saveJson(registry(stateDir), entries)
}

export async function projectStorage(stateDir, item, isCurrent) {
  const {id, root} = item
  if (!validID.test(id)) throw new Error("Invalid project ID")
  const dir = path.join(store(stateDir), id)
  async function assertCurrent() {
    if (!isCurrent() || !samePath(await realpath(root), root) || await identity(root) !== item.identity || !isCurrent()) {
      throw new Error("目录或项目已变更，请重新选择 / Project changed. Choose the folder again.")
    }
  }
  await assertCurrent()
  await mkdir(dir, {recursive: true, mode: 0o700})
  if (!samePath(await realpath(dir), dir)) throw new Error("Unexpected storage path")
  const storageFile = key => {
    if (typeof key !== "string" || !/^[a-zA-Z0-9_-]{1,120}$/.test(key)) throw new Error("Invalid record key")
    return path.join(dir, key + ".json")
  }
  return {
    id, dir, root, stateDir, assertCurrent,
    async read(key, fallback) {
      await assertCurrent()
      return readJson(storageFile(key), fallback)
    },
    async write(key, data) {
      await assertCurrent()
      await saveJson(storageFile(key), data, assertCurrent)
    },
    async file(relative) {
      await assertCurrent()
      const absolute = await realpath(path.resolve(root, normalizeRelativePath(relative)))
      if (!isPathInside(root, absolute) || !(await stat(absolute)).isFile()) {
        throw new Error("只能使用项目内的文件 / Only files inside this project can be used")
      }
      return absolute
    },
  }
}

export async function legacyAccess(stateDir, root) {
  const {matching, used} = await lookup(stateDir, root)
  if (!matching) return used ? "unrelated" : "editable"
  if (matching.allowLegacy === false) return "unrelated"
  const ctx = await projectStorage(stateDir, matching, () => true)
  const ledger = await import("./ledger.mjs")
  return await ledger.isMigrated(ctx) ? "archive" : "editable"
}

let legacyTail = Promise.resolve()
export function withLegacyLock(operation) {
  const task = legacyTail.then(operation)
  legacyTail = task.catch(() => {})
  return task
}
