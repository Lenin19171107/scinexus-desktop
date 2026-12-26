import { spawn } from "node:child_process"
import { once } from "node:events"
import { readFileSync } from "node:fs"
import { readdir, readFile, realpath, stat } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const actions = ["resolve", "reveal", "open-default", "copy-path", "open-project"]
const scripts = ["core.js", "viewer.js", "chat.js", "tree.js", "cards.js", "project.js"]
const projectPattern = /^(?:prj_[\w-]+|ng-[\w-]+|global|[a-f0-9]{40})$/i
const drive = /^[a-z]:[\\/]/i
const trash = /(?:^|[\\/])\.openscience-trash(?:[\\/]|$)/i
const noAssociation = /no (?:associated )?(?:application|program|association|app\b)|not have (?:an? )?(?:app|program|application) associated|没有.*关联|未关联|找不到.*关联|ERROR_NO_ASSOCIATION|\b1155\b/i
const reasons = {
  disabled: ["文件定位功能已关闭。", "File reveal is turned off."],
  forbidden: ["该位置受保护或未获当前工作区授权。", "This location is protected or not authorized for the current workspace."],
  remote: ["该位置不在本机，无法使用本地文件操作。", "This location is not on this computer; local file actions are unavailable."],
  missing: ["本机找不到该文件或文件夹，可能已被移动或删除。", "This file or folder could not be found on this computer. It may have been moved or deleted."],
  unresolved: ["无法确认文件位置，请检查当前项目和会话。", "Could not determine the file location. Check the current project and session."],
  failed: ["文件操作失败，请检查本地工作区后重试。", "The file action failed. Check the local workspace and try again."],
}
const failure = (code, say, reason) => ({
  ok: false,
  code,
  reason: reason ?? say(...(reasons[code] || reasons.failed)),
})
const same = (left, right) => path.relative(left, right) === ""
function contains(root, target) {
  const relative = path.relative(root, target)
  return relative !== ".." && !relative.startsWith("..\\") && !path.isAbsolute(relative)
}

function trimmed(value) {
  return typeof value === "string" ? value.trim() : ""
}

function languageReader({ isZh, settings, profile, env = process.env }) {
  if (typeof isZh === "function") {
    return () => {
      try {
        return isZh() !== false
      } catch {
        return true
      }
    }
  }
  const profileRoots = [profile, env?.OSE_PROFILE].map((value) => trimmed(value)).filter(Boolean)
  return () => {
    if (typeof settings === "function") {
      try {
        const value = settings()
        if (value?.language === "en") return false
        if (value?.language === "zh") return true
      } catch {
        // Fall back to the persisted preferences file.
      }
    }
    for (const root of profileRoots) {
      try {
        const value = JSON.parse(
          readFileSync(path.join(path.resolve(root), "preferences.json"), "utf8").replace(/^\uFEFF/, ""),
        )
        if (value?.language === "en") return false
        if (value?.language === "zh") return true
      } catch {
        // Try the next profile location.
      }
    }
    return true
  }
}

function localPath(value, say) {
  if (typeof value !== "string" || !value.trim()) throw failure("unresolved", say)
  if (/^file:/i.test(value)) {
    try {
      const url = new URL(value)
      if (url.hostname || !/^\/[a-z]:\//i.test(url.pathname)) throw failure("remote", say)
      value = fileURLToPath(url)
    } catch (error) {
      throw error.ok === false ? error : failure("unresolved", say)
    }
  }
  if (/^[\\/]|^[a-z][a-z0-9+.-]+:/i.test(value)) throw failure("remote", say)
  const tail = drive.test(value) ? value.slice(3) : value
  if (trash.test(value) || /[\x00-\x1f:*?"<>|]/.test(tail) ||
      tail.split(/[\\/]/).some(part => part !== "." && part !== ".." && /[ .]$/.test(part))) {
    throw failure("forbidden", say)
  }
  return path.normalize(value)
}

function sidecar(address, say) {
  const url = new URL(address)
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
    throw failure("remote", say)
  }
  const headers = { Accept: "application/json" }
  if (process.env.OPENSCIENCE_AUTH_TOKEN) headers.Authorization = "Bearer " + process.env.OPENSCIENCE_AUTH_TOKEN
  return async (route, query = {}) => {
    const endpoint = new URL(route, url.origin)
    endpoint.search = new URLSearchParams(query)
    const response = await fetch(endpoint, { headers, redirect: "error", signal: AbortSignal.timeout(10_000) })
    const data = await response.json()
    if (!response.ok) {
      if (data?.name === "ProjectStaleError" && data.data?.reason === "missing_directory") throw failure("missing", say)
      if (response.status === 404 || response.status === 403) throw failure("forbidden", say)
      throw failure("unresolved", say)
    }
    return data
  }
}

function directoryHash(directory) {
  let hash = 2166136261
  for (let index = 0; index < directory.length; index++) {
    hash = Math.imul(hash ^ directory.charCodeAt(index), 16777619)
  }
  return (hash >>> 0).toString(36)
}

async function context(get, url, target, openProject, userData, say, protect) {
  const location = new URL(url)
  const route = location.pathname === "/" ? location.hash.replace(/^#!?/, "") : location.pathname
  const segments = route.split(/[?#]/)[0].split("/").filter(Boolean).map(decodeURIComponent)
  const sessionIndex = segments.indexOf("session")
  const [routeID, hash] = (segments[sessionIndex - 1] ?? segments[0] ?? "").split("~")
  const current = sessionIndex >= 0 && segments[sessionIndex + 1] !== "new" ? segments[sessionIndex + 1] : undefined
  const sessionID = openProject ? undefined : target.sessionID ?? current
  if (sessionID && (sessionID !== current || !/^ses_[\w-]+$/.test(sessionID))) throw failure("forbidden", say)
  const projectID = target.projectID ?? (openProject ? undefined : routeID)
  if (typeof projectID !== "string" || !projectPattern.test(projectID)) throw failure("unresolved", say)
  if (sessionID && projectPattern.test(routeID) && projectID !== routeID) throw failure("forbidden", say)

  // Project.resolve checks the registration before selecting an instance. A directory alone would create one.
  const [project, storage] = await Promise.all([
    get("/project/current", { project: projectID }), get("/settings/storage"),
  ])
  const worktree = project.worktree
  if (!drive.test(worktree)) throw failure("remote", say)
  if (!drive.test(storage.data_dir) || !drive.test(storage.state_dir)) throw failure("unresolved", say)
  if (project.origin === "openscience" && (!same(path.dirname(worktree), path.join(storage.data_dir, "projects")) ||
      !/^(?:[a-f0-9]{64}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(path.basename(worktree)))) {
    throw failure("forbidden", say)
  }
  const query = { project: project.id }
  if (!openProject && routeID === projectID && hash) {
    query.directory = project.sandboxes?.find(dir => directoryHash(dir) === hash)
    if (!drive.test(query.directory)) throw failure("unresolved", say)
  }
  let directory = query.directory ?? worktree
  if (target.directory != null && (!drive.test(target.directory) || !same(directory, target.directory))) {
    throw failure("forbidden", say)
  }
  const snapshot = await get(sessionID ? "/session/" + sessionID + "/filesystem" : "/project/current/filesystem", query)
  if (snapshot.projectID !== project.id || !same(snapshot.directory, directory)) throw failure("forbidden", say)
  if (openProject && snapshot.workingRoot && snapshot.workingRoot !== "scratch") {
    if (!drive.test(snapshot.workingRoot) || snapshot.workingRoot !== snapshot.toolDirectory) throw failure("forbidden", say)
    directory = localPath(snapshot.workingRoot, say)
  }
  const roots = new Set([worktree, directory])
  const outputs = []
  let scratch, isolated
  if (!openProject) {
    if (sessionID) {
      const workspace = snapshot.workspace
      if (workspace.mode === "isolated") isolated = path.join(storage.data_dir, "workspaces", project.id, sessionID)
      if (snapshot.sessionID !== sessionID || workspace.sessionID !== sessionID || workspace.projectID !== project.id ||
          workspace.state === "trash" || !same(isolated ?? directory, workspace.scratchRoot)) throw failure("forbidden", say)
      scratch = workspace.scratchRoot
      roots.add(scratch)
    }
    for (const grant of snapshot.grants) {
      if (grant.time?.revoked != null || grant.time?.consumed != null || grant.scope === "once" ||
          !["read", "write"].includes(grant.access) || !drive.test(grant.path)) continue
      if (grant.source === "tool") {
        if (sessionID && grant.scope === "session" && grant.access === "read") outputs.push(grant.path)
      } else if (["api", "permission", "project", "parent", "handoff"].includes(grant.source)) {
        roots.add(grant.path)
      }
    }
  }
  const permitted = await policy(storage, userData, isolated, outputs, protect, say)
  return { directory, scratch, permitted, roots: [...roots], outputs }
}

async function withRealPaths(paths) {
  const resolved = await Promise.all(paths.map(async entry => {
    try { return await realpath(entry) } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error
      return entry
    }
  }))
  return [...new Set([...paths, ...resolved])]
}

async function policy(storage, userData, isolated, outputs, protect, say) {
  const roaming = drive.test(process.env.APPDATA) ? process.env.APPDATA : path.join(homedir(), "AppData", "Roaming")
  const profiles = new Set([
    path.join(roaming, "@synsci", "desktop"),
    path.join(roaming, "OpenScience"),
    userData,
    protect?.profile,
    protect?.envProfile,
  ].filter(folder => typeof folder === "string" && folder))
  const partitions = process.env.OPENSCIENCE_DESKTOP_VISUAL_PARTITIONS
  const privatePaths = [
    path.join(storage.state_dir, "claude-code-profiles"),
    storage.state_dir,
  ]
  if (protect?.configDir) privatePaths.push(protect.configDir)
  if (protect?.stateDir) privatePaths.push(protect.stateDir)
  if (protect?.profile) {
    for (const name of [
      "Partitions",
      "config",
      "state",
      "preferences.json",
      "preferences.previous.json",
      "models.json",
      "service-port.json",
      "voice-key.bin",
      "cache",
      "xdg-config",
      "xdg-data",
      "xdg-cache",
      "web-state",
      "web-downloads",
      "web-uploads",
      "web-signins.json",
    ]) {
      privatePaths.push(path.join(protect.profile, name))
    }
  }
  if (drive.test(partitions)) {
    profiles.add(path.dirname(partitions))
    privatePaths.push(partitions)
  }
  for (const folder of profiles) {
    if (!folder) continue
    for (const name of ["Partitions", "web-state", "web-downloads", "web-uploads", "web-signins.json"]) {
      privatePaths.push(path.join(folder, name))
    }
  }
  const [blocked, workspaces, tools] = await Promise.all([
    withRealPaths(privatePaths),
    withRealPaths([path.join(storage.data_dir, "workspaces")]),
    withRealPaths([path.join(storage.data_dir, "tool-output")]),
  ])
  return target => {
    if (trash.test(target) || blocked.some(root => contains(root, target))) return false
    if (workspaces.some(root => contains(root, target)) && !(isolated && contains(isolated, target))) return false
    if (tools.some(root => contains(root, target))) return outputs.some(output => same(output, target))
    return true
  }
}

async function inspect(candidate, roots, permitted, say) {
  const matches = roots.filter(root => contains(root, candidate))
  if (!matches.length || !permitted(candidate)) throw failure("forbidden", say)
  const resolved = await realpath(candidate)
  if (!drive.test(resolved) || !permitted(resolved)) throw failure("forbidden", say)
  for (const root of matches) {
    if (!contains(root, resolved) || !same(root, await realpath(root))) continue
    const info = await stat(resolved)
    if (info.isFile() || info.isDirectory()) {
      return { ok: true, path: resolved, kind: info.isFile() ? "file" : "directory" }
    }
  }
  throw failure("forbidden", say)
}

async function resolveTarget(get, url, target, openProject, userData, say, protect) {
  const value = openProject ? "." : localPath(target.path, say)
  const { directory, scratch, roots, outputs, permitted } = await context(
    get, url, target, openProject, userData, say, protect,
  )
  if (drive.test(value)) {
    const output = outputs.find(file => same(file, value))
    return inspect(value, output ? [output] : roots, permitted, say)
  }
  const scope = openProject ? "project" : target.scope ?? "auto"
  const bases = scope === "session" ? [scratch] : scope === "project" ? [directory] : [scratch, directory]
  for (const base of new Set(bases.filter(Boolean))) {
    const candidate = path.resolve(base, value)
    if (!contains(base, candidate)) throw failure("forbidden", say)
    try {
      return await inspect(candidate, [base], permitted, say)
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error
    }
  }
  throw failure(scope === "session" && !scratch ? "unresolved" : "missing", say)
}

async function perform(action, result, shell, clipboard, launch, say) {
  const file = result.kind === "file"
  if (action === "resolve") return result
  if (action === "copy-path") clipboard.writeText(result.path)
  else if (action === "reveal" && file) shell.showItemInFolder(result.path)
  else {
    if (action === "open-default" && !file) {
      return failure(
        "forbidden",
        say,
        say(
          "该位置是文件夹，请在文件资源管理器中打开。",
          "This location is a folder. Open it in File Explorer instead.",
        ),
      )
    }
    if (action === "open-project" && file) return failure("forbidden", say)
    const error = await shell.openPath(result.path)
    if (error) {
      // On Windows Electron can return only "Failed to open path" for a missing association.
      if (!file || (error !== "Failed to open path" && !noAssociation.test(error))) {
        return failure(
          "failed",
          say,
          say(
            "无法打开该位置，请检查访问权限。",
            "Could not open this location. Check access permissions and try again.",
          ),
        )
      }
      if (!same(result.path, await realpath(result.path)) || !(await stat(result.path)).isFile()) throw failure("forbidden", say)
      const child = launch(path.join(process.env.SystemRoot, "System32", "rundll32.exe"),
        ["shell32.dll,OpenAs_RunDLL", result.path], { shell: false, stdio: "ignore" })
      await once(child, "spawn")
      child.unref()
    }
  }
  return result
}

async function inject(contents, dir, active, log, language, say) {
  let styles = []
  try {
    styles = (await readdir(dir)).filter(name => /\.css$/i.test(name)).sort()
  } catch (error) {
    if (error.code !== "ENOENT") {
      log(say("文件定位样式目录读取失败", "Could not read the file reveal styles directory"))
    }
  }
  if (!active()) return
  try {
    await contents.executeJavaScript(`window.__oseLanguage = ${JSON.stringify(language)};`)
  } catch {
    log(say("文件定位语言标记设置失败", "Could not set the file reveal language flag"))
  }
  for (const name of [...styles, ...scripts]) {
    if (!active()) return
    try {
      const source = await readFile(path.join(dir, name), "utf8")
      if (!active()) return
      if (/\.css$/i.test(name)) await contents.insertCSS(source)
      else await contents.executeJavaScript(source)
    } catch (error) {
      log(error.code === "ENOENT"
        ? say(
          `缺少 runtime/file-reveal/${name}，已跳过`,
          `Missing runtime/file-reveal/${name}; skipped`,
        )
        : say(
          `文件定位资源 ${name} 注入失败`,
          `Failed to inject file reveal resource ${name}`,
        ))
    }
  }
}

export function fileReveal({
  home,
  ipcMain,
  workspaceSender,
  address,
  userData,
  shell,
  clipboard,
  log,
  launch = spawn,
  isZh,
  settings,
  profile,
  configDir,
  stateDir,
  env = process.env,
}) {
  const clients = new Map()
  const chinese = languageReader({ isZh, settings, profile, env })
  const locale = () => (chinese() ? "zh" : "en")
  const say = (zh, en) => (chinese() ? zh : en)
  const envProfile = trimmed(env.OSE_PROFILE)
  const profileRoot = trimmed(profile) || envProfile
  const configRoot = trimmed(configDir) || trimmed(env.OPENSCIENCE_CONFIG_DIR) ||
    (profileRoot ? path.join(path.resolve(profileRoot), "config") : "")
  const stateRoot = trimmed(stateDir) ||
    (profileRoot ? path.join(path.resolve(profileRoot), "state") : "")
  const protect = {
    profile: profileRoot,
    envProfile,
    configDir: configRoot,
    stateDir: stateRoot,
  }

  function local(event) {
    try { return Boolean(workspaceSender(event)) } catch { return false }
  }
  for (const action of actions) {
    ipcMain.handle("os-zh:files:" + action, async (event, target) => {
      if (!local(event)) {
        return failure(
          "forbidden",
          say,
          say(
            "请在本地工作区使用文件操作。",
            "Local file actions are only available in local workspaces.",
          ),
        )
      }
      if (!target || typeof target !== "object") return failure("unresolved", say)
      try {
        const url = event.senderFrame.url
        const result = await resolveTarget(
          sidecar(address(), say), url, target, action === "open-project", userData?.(), say, protect,
        )
        if (!local(event) || event.senderFrame.url !== url) return failure("forbidden", say)
        return await perform(action, result, shell, clipboard, launch, say)
      } catch (error) {
        if (error.ok === false) return error
        if (error.code === "ENOENT" || error.code === "ENOTDIR") return failure("missing", say)
        if (["EACCES", "EPERM", "ELOOP"].includes(error.code)) return failure("forbidden", say)
        return failure("failed", say)
      }
    })
  }

  function attach(contents) {
    if (clients.has(contents)) return
    let generation = 0
    let waiting = false
    const active = () => !contents.isDestroyed() && local({ sender: contents, senderFrame: contents.mainFrame })
    const initialize = () => {
      try {
        generation++
        waiting = active()
        if (waiting) contents.send("os-zh:files-init", generation)
      } catch {
        log(say("文件定位桥接初始化失败", "File reveal bridge initialization failed"))
      }
    }
    const onReady = (event, ready, page) => {
      if (!local(event) || !waiting || page !== generation) return
      waiting = false
      if (!ready) return log(say("文件定位桥接注入失败", "File reveal bridge injection failed"))
      log(say("文件定位桥接已注入", "File reveal bridge injected"))
      const current = () => page === generation && clients.has(contents) && active()
      void inject(contents, path.join(home, "runtime", "file-reveal"), current, log, locale(), say)
        .catch(() => log(say("文件定位界面注入失败", "File reveal interface injection failed")))
    }
    const detach = () => {
      clients.delete(contents)
      if (contents.isDestroyed()) return
      contents.removeListener("dom-ready", initialize)
      contents.removeListener("destroyed", detach)
      contents.ipc.removeListener("os-zh:files-ready", onReady)
    }
    clients.set(contents, detach)
    contents.ipc.on("os-zh:files-ready", onReady)
    contents.on("dom-ready", initialize)
    contents.once("destroyed", detach)
  }

  return {
    attach,
    dispose() {
      for (const detach of clients.values()) detach()
      for (const action of actions) ipcMain.removeHandler("os-zh:files:" + action)
    },
  }
}
