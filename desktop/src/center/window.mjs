import {app, BrowserWindow, clipboard, dialog, Notification, shell} from "electron"
import {readLessonProgress, saveLessonProgress} from "./lesson-progress.mjs"
import {readFile, stat} from "node:fs/promises"
import {fileURLToPath} from "node:url"
import path from "node:path"
import {configDir, profile, stateDir, settings, save, isZh, undo} from "../profile.mjs"
import { shellStatus, offerPowerShell } from "../terminal/install.mjs"
import { magpieConnection } from "./magpie-connection.mjs"
import { BRAND, mainRepositoryGuide } from "./updates.mjs"
import { defaultAppearance } from "../appearance.mjs"

const index = fileURLToPath(new URL("./index.html", import.meta.url))
const modules = {
  research: () => import("./research.mjs"),
  models: () => import("./models.mjs"),
  tools: () => import("./tools.mjs"),
  skills: () => import("./skills.mjs"),
  updates: () => import("./updates.mjs"),
  voice: () => import("./voice.mjs"),
}
const pages = ["welcome", "examples", "desktop", "coop", ...Object.keys(modules)]
export const isCenterPage = page => ["lab","relay","journal","versions"].includes(page) || pages.includes(page)
const modelChanges = new Set(["models.connect-custom", "models.remove-custom", "models.rename", "models.set-capabilities",
  "models.set-limits", "models.refresh-limits"])
const filler = new URL("../runtime/fill-prompt.js", import.meta.url)
const MAGPIE_DOCS = {
  zh: "https://usemagpie.ai/docs/zh/plugins#agents",
  en: "https://usemagpie.ai/docs/plugins#agents",
}
const brandName = () => (isZh() ? BRAND.displayName : BRAND.name)

function fixedHttpsUrl(value, hostname) {
  const url = new URL(value)
  if (url.protocol !== "https:" || url.hostname !== hostname || url.port || url.username || url.password) {
    throw new Error("Unsupported external URL")
  }
  return url.href
}

async function openExternalHttps(value, hostname) {
  await shell.openExternal(fixedHttpsUrl(value, hostname))
}

function sandboxHash(directory) {
  let hash = 2166136261
  for (let index = 0; index < directory.length; index++) {
    hash = Math.imul(hash ^ directory.charCodeAt(index), 16777619)
  }
  return (hash >>> 0).toString(36)
}

export async function directory(url, address, meta) {
  if (!address || !URL.canParse(url)) return ""
  const target = new URL(url)
  if (target.origin !== address) return ""
  const segment = decodeURIComponent(target.pathname.split("/")[1] || "")
  const [project, hash] = segment.split("~")
  if (!/^(?:global$|prj_|ng-|[a-f0-9]{40}$)/i.test(project)) {
    const decoded = Buffer.from(segment, "base64url").toString("utf8")
    return path.isAbsolute(decoded) ? decoded : ""
  }
  const route = new URL("/project/current", address)
  route.searchParams.set("project", project)
  const response = await fetch(route, {redirect:"error", signal: AbortSignal.timeout(3500)})
  if (!response.ok) return ""
  const info = await response.json()
  if (meta && typeof info.name === "string") meta.name = info.name.trim().slice(0, 160)
  const folder = hash ? info.sandboxes?.find(candidate => sandboxHash(candidate) === hash) : info.worktree
  return folder && path.isAbsolute(folder) && path.dirname(folder) !== folder ? folder : ""
}

export function center({address, workspace, createWorkspace, restart, ignoredEnvKeys, canApplyLimits, magpieChanged, entryChanged = () => {}, appearance = defaultAppearance}) {
  let window
  let guideWindow
  let lab
  let updateNotice
  let project = ""
  let sourceWindow
  let filling = false
  let generation = 0
  const context = () => ({
    win: window, profile, configDir, stateDir, settings, save, address, project: () => project, open,
    ignoredEnvKeys: ignoredEnvKeys(), canApplyLimits,
    notifyUpdate(version) {
      if (!Notification.isSupported()) return
      updateNotice = new Notification({
        title: brandName(),
        body: isZh() ? `发现新版本 ${version}，点击查看更新说明。` : `Version ${version} is available. Click for release notes.`,
        icon: fileURLToPath(new URL("../runtime/openscience.ico", import.meta.url)),
      })
      updateNotice.on("click", () => void open("updates"))
      updateNotice.show()
    },
  })
  const magpie = magpieConnection(
    process.platform === "win32" && !app.commandLine.hasSwitch("user-data-dir")
      ? path.join(app.getPath("home"), ".config", "openscience-enhanced") : "",
    context, () => {
      entryChanged()
      magpieChanged?.()
      if (window && !window.isDestroyed()) window.webContents.send("ose:magpie-changed")
    },
  )
  async function invoke(action, payload) {
    if (action === "models.magpie-status") return magpie.status()
    if (action === "models.magpie-sync") return magpie.sync()
    if (action === "app.magpie-guide") return mainRepositoryGuide()
    if (action === "app.magpie-plugin") {
      const guide = mainRepositoryGuide()
      if (!guide.configured) return {ok: false, code: "local-install"}
      await openExternalHttps("https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus", "usemagpie.ai")
      return {ok: true, mode: "plugin"}
    }
    if (action === "app.magpie-manage") {
      const guide = mainRepositoryGuide()
      if (guide.configured) {
        await openExternalHttps(guide.url, "github.com")
        return {ok: true, mode: "guide"}
      }
      await openExternalHttps(isZh() ? MAGPIE_DOCS.zh : MAGPIE_DOCS.en, "usemagpie.ai")
      return {ok: true, mode: "magpie-docs"}
    }
    if (action === "app.lessonProgress") return readLessonProgress(stateDir)
    if (action === "app.modelReady") {
      const overview = await (await modules.models()).handle("models.overview", {}, context())
      return overview.ok ? overview.models.length > 0 : null
    }
    if (action === "app.saveLessonProgress") return saveLessonProgress(stateDir, payload)
    if (action === "prefs.get") return settings()
    if (action === "prefs.save" || action === "prefs.undo") {
      const previous = settings()
      const next = action === "prefs.undo" ? await undo(address) : await save(payload, address)
      if (previous.welcomed !== next.welcomed || previous.upstreamServices !== next.upstreamServices) entryChanged()
      return next
    }
    if (action === "app.upstream") {
      if (typeof payload?.enabled !== "boolean") return {ok: false, code: "invalid"}
      try {
        const {upstreamServices} = await save({upstreamServices: payload.enabled}, address, true)
        entryChanged()
        return {ok: true, upstreamServices, restart: true}
      } catch {
        return {ok: false, code: "save"}
      }
    }
    if (action === "shell.status") return shellStatus()
    if (action === "shell.install") return offerPowerShell(window)
    if (action === "app.restart") {
      const choice = await dialog.showMessageBox(window, {
        type: "question", cancelId: 1, defaultId: 1,
        buttons: isZh() ? ["立即重启", "稍后"] : ["Restart now", "Later"],
        message: isZh() ? "重启会中断正在运行的任务。确定重启吗？" : "Restarting will interrupt running tasks. Restart now?",
      })
      if (choice.response === 0) restart()
      return choice.response === 0
    }
    if (action === "app.project") return project
    if (action === "app.import-coop") {
      const selected = await dialog.showOpenDialog(window, {
        title: isZh() ? "选择模型协作配置" : "Choose a collaboration profile",
        properties: ["openFile"], filters: [{name: "JSON", extensions: ["json"]}],
      })
      if (selected.canceled || !selected.filePaths[0]) return {ok: false, code: "cancelled"}
      try {
        const file = selected.filePaths[0]
        const info = await stat(file)
        if (!info.isFile() || info.size > 2 * 1024 * 1024) return {ok: false, code: "invalid"}
        const data = JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/, ""))
        const {importPolicy} = await import("../coop/import-policy.mjs")
        const overview = await (await modules.models()).handle("models.overview", {}, context())
        if (!overview.ok) return {ok: false, code: "unmatched"}
        return importPolicy(data, overview.models, settings().language)
      } catch {
        return {ok: false, code: "invalid"}
      }
    }
    if (action === "app.fill-prompt") {
      const text = payload?.text
      if (filling) return {ok: false, code: "busy"}
      if (typeof text !== "string" || !text.trim() || text.length > 4096 || text.includes("\0")) {
        return {ok: false, code: "failed"}
      }
      const view = window
      const target = sourceWindow
      const frame = target && !target.isDestroyed() && target.webContents.mainFrame
      if (!frame || !URL.canParse(frame.url) || new URL(frame.url).origin !== address()) {
        return {ok: false, code: "no-editor"}
      }
      filling = true
      try {
        const models = await (await modules.models()).handle("models.overview", {}, context())
        if (!models.ok) return {ok: false, code: "failed"}
        if (!models.models.length) return {ok: false, code: "no-model"}
        const code = await readFile(filler, "utf8")
        if (window !== view || sourceWindow !== target || target.isDestroyed() ||
          frame !== target.webContents.mainFrame || new URL(frame.url).origin !== address()) {
          return {ok: false, code: "no-editor"}
        }
        const result = await frame.executeJavaScript("(" + code + "\n)(" + JSON.stringify(text) + ")")
        if (!result?.ok) return {ok: false, code: result?.code || "failed"}
        if (view === window && !view.isDestroyed()) view.close()
        if (!target.isDestroyed()) {
          if (target.isMinimized()) target.restore()
          target.show()
          target.focus()
        }
        return {ok: true}
      } catch {
        return {ok: false, code: "failed"}
      } finally {
        filling = false
      }
    }
    if (action === "app.copyToolPrompt") {
      const text = payload?.text
      if (typeof text !== "string" || !text.trim() || text.length > 4096 || text.includes("\0")) {
        throw new Error(isZh() ? "请检查提示词的内容和长度。" : "Check the prompt and its length.")
      }
      await clipboard.writeText(text)
      return true
    }
    if (action === "app.folder") {
      const result = await dialog.showOpenDialog(window, {properties: ["openDirectory", "createDirectory"]})
      return result.canceled ? "" : result.filePaths[0]
    }
    if (action === "app.workspace" || action === "app.close") {
      const view = window
      const returnToWorkspace = action === "app.workspace" || guideWindow === view
      let target = returnToWorkspace ? workspace() : undefined
      if (!target && action === "app.workspace") {
        target = await createWorkspace()
        if (!target) throw new Error(isZh() ? "本地工作区尚未就绪。" : "The local workspace is not ready.")
        if (window !== view) return
      }
      view.close()
      if (target) {
        if (target.isMinimized()) target.restore()
        target.show()
        target.focus()
      }
      return
    }
    const prefix = String(action).split(".")[0]
    if (!Object.hasOwn(modules, prefix)) throw new Error("Unknown settings action")
    const result = await (await modules[prefix]()).handle(action, payload, context())
    if (result?.ok === true && modelChanges.has(action)) entryChanged()
    return result
  }
  function updateAppearance() {
    lab?.updateAppearance()
    if (!window || window.isDestroyed()) return
    const {mode} = appearance()
    window.setBackgroundColor(defaultAppearance(mode).background)
    window.webContents.send("ose:appearance", mode)
  }
  async function open(page = "welcome", excerpt) {
    if (!isCenterPage(page)) return false
    if (["lab","relay","journal","versions"].includes(page)) {
      try {
        const {workbench} = await import("../lab/window.mjs")
        lab ??= workbench({workspace, address, directory, appearance, openSettings: open, log: console.warn})
        if (page !== "lab") return await lab.navigate(page)
        return excerpt ? await lab.excerpt(excerpt) : await lab.open()
      } catch {
        dialog.showErrorBox("SciNexus", isZh() ? "工作台加载失败，原对话仍可使用。" : "Workbench unavailable. The conversation is still available.")
        return false
      }
    }
    const current = ++generation
    const source = workspace()
    const currentProject = await directory(source?.webContents.getURL(), address()).catch(() => "")
    if (current !== generation) return false
    sourceWindow = source
    project = currentProject
    if (window && !window.isDestroyed()) {
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
      window.webContents.send("ose:page", page)
      return true
    }
    const {mode} = appearance()
    const view = new BrowserWindow({
      title: isZh() ? `配置中心 · ${BRAND.displayName}` : `Settings · ${BRAND.name}`,
      icon: fileURLToPath(new URL("../runtime/openscience.ico", import.meta.url)),
      width: 1180, height: 820, minWidth: 900, minHeight: 620, backgroundColor: defaultAppearance(mode).background, show: false,
      webPreferences: {
        preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)),
        contextIsolation: true, nodeIntegration: false, sandbox: true,
      },
    })
    window = view
    view.setMenu(null)
    view.webContents.on("will-prevent-unload", event => {
      const zh = isZh()
      const choice = dialog.showMessageBoxSync(view, {
        type: "question",
        message: zh ? "有尚未保存的内容，确定放弃并关闭吗？" : "Discard unsaved changes and close?",
        buttons: zh ? ["继续编辑", "放弃更改"] : ["Keep editing", "Discard changes"],
        cancelId: 0, defaultId: 0,
      })
      if (choice === 1) event.preventDefault()
    })
    if (page === "welcome" && !settings().welcomed) guideWindow = view
    view.once("closed", () => {
      if (window === view) window = undefined
      if (guideWindow === view) guideWindow = undefined
      entryChanged()
    })
    view.webContents.setWindowOpenHandler(({url}) => {
      if (URL.canParse(url) && new URL(url).protocol === "https:") void shell.openExternal(url)
      return {action: "deny"}
    })
    view.webContents.on("will-navigate", event => event.preventDefault())
    view.webContents.ipc.handle("ose:settings", (event, action, payload) => {
      const frame = event.senderFrame
      if (window !== view || frame !== view.webContents.mainFrame || !frame ||
        !frame.url.startsWith("file:") || path.resolve(fileURLToPath(frame.url)) !== index) {
        throw new Error("Unexpected settings frame")
      }
      return invoke(action, payload)
    })
    try {
      await view.loadFile(index, {query: {page, version: app.getVersion(), scheme: mode}})
      if (!view.isDestroyed()) {
        if (appearance().mode !== mode) updateAppearance()
        view.on("close", () => {
          if (!settings().welcomed) void save({welcomed: true}).catch(error => console.warn(error.message))
        })
        view.show()
        view.focus()
        return true
      }
    } catch (error) {
      if (!view.isDestroyed()) view.destroy()
      dialog.showErrorBox(brandName(), String(error.message))
    }
    return false
  }
  return {
    open, magpie, updateAppearance,
    progress: (id, change) => lab?.progress(id,change),
    dispose: () => {generation++; lab?.dispose(); magpie.dispose(); updateNotice?.close(); window?.destroy()},
    async start() {
      if (!settings().welcomed) await open("welcome")
      void modules.models().then(models => models.refreshConnectedLimits(context())).then(result => {
        if (result.changed) entryChanged()
        if (!result.ok || result.skipped?.length) console.warn("Some model limits could not be refreshed. Existing settings were retained for those connections.")
      }).catch(() => console.warn("Model catalog refresh unavailable."))
      await (await modules.updates()).checkOnStartup(context())
    },
  }
}
