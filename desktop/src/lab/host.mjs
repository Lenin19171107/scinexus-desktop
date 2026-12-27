import {randomUUID} from "node:crypto"
import {readFile} from "node:fs/promises"
import path from "node:path"
import {relativeFileInsideProject, samePath, writeNewExportFile} from "../center/research-store.mjs"
import {bind, bindings, detach, lookup, projectStorage, withLegacyLock} from "./projects.mjs"
import {manualEvent} from "./manual-events.mjs"

const handlers = {
  authority: () => import("./authority.mjs"),
  limits: () => import("./limits.mjs"),
  journal: () => import("./journal.mjs"),
  versions: () => import("./versions.mjs"),
  usage: () => import("./usage.mjs"),
  relay: () => import("./runs.mjs"),
  ledger: () => import("./ledger.mjs"),
  results: () => import("./results.mjs"),
  tasks: () => import("./tasks.mjs"),
  numbers: () => import("./numbers.mjs"),
  review: () => import("./review.mjs"),
  flows: () => import("./flows.mjs"),
  handoff: () => import("./handoff.mjs"),
  schedule: () => import("./schedule.mjs"),
  library: () => import("./library.mjs"),
  reports: () => import("./reports.mjs"),
}
const filler = new URL("../runtime/fill-prompt.js", import.meta.url)

export function createHost(options) {
  const {stateDir, profile, configDir, settings, address, win, dialog, shell, clipboard} = options
  const zh = settings().language !== "en"
  const say = (chinese, english) => zh ? chinese : english
  let active = null
  let revision = 0
  let switching = false
  let disposed = false
  let stopSchedule
  let filling = false
  let modifying = 0
  const changed = () => new Error(say("项目已切换，请重新载入。", "Project changed. Reload this page."))
  const noProject = () => new Error(say("请先打开一个本地项目。", "Open a local project first."))
  const unsupported = () => new Error(say("此操作不可用。", "Action unavailable."))

  async function confirm(title, detail) {
    if (disposed) return false
    if (options.confirmRelay) return options.confirmRelay(title, detail)
    const result = await dialog.showMessageBox(win, {
      type: "question", message: String(title), detail: String(detail || ""),
      buttons: zh ? ["取消", "确认"] : ["Cancel", "Confirm"], defaultId: 0, cancelId: 0, noLink: true,
    })
    return result.response === 1 && !disposed
  }

  async function pickFolder(title) {
    const choice = await dialog.showOpenDialog(win, {title, properties: ["openDirectory"]})
    return !choice.canceled && choice.filePaths[0]
  }

  async function createContext(binding, generation) {
    const current = () => !disposed && generation === revision
    const storage = await projectStorage(stateDir, binding, current)
    const ctx = {
      ...storage, win, dialog, configDir, profile, settings, address: address(), zh, name: binding.name,
      get sessionID() { return options.sessionID?.() || "" },
      async events(runId) {
        return (await handlers.journal()).handle("journal.list", runId ? {runId} : {}, ctx)
      },
      onScheduleNotice: options.onScheduleNotice,
      progress: options.progress,
      allowLegacy: binding.allowLegacy !== false, bindingEpoch: randomUUID(),
      boundSince: binding.allowLegacy === false ? binding.relocatedAt ?? binding.createdAt : 0,
      async confirm(title, detail) {
        await storage.assertCurrent()
        const approved = await confirm(title, detail)
        await storage.assertCurrent()
        return approved
      },
      async pick(title, extensions) {
        await storage.assertCurrent()
        const suffixes = Array.isArray(extensions) ? extensions.filter(ext => /^[a-z0-9]{1,12}$/i.test(ext)) : []
        const choice = await dialog.showOpenDialog(win, {
          title, defaultPath: binding.root, properties: ["openFile"],
          ...(suffixes.length ? {filters: [{name: title, extensions: suffixes}]} : {}),
        })
        await storage.assertCurrent()
        if (choice.canceled || !choice.filePaths[0]) return null
        return relativeFileInsideProject(binding.root, choice.filePaths[0])
      },
      async save(filename, content) {
        if (typeof filename !== "string" || !filename || /[<>:"/\\|?*\x00-\x1F]/.test(filename) ||
            !/\.(?:md|txt|json|csv|tsv|pdf|pptx|html|svg|zip|bib|docx|ris)$/i.test(filename)) throw unsupported()
        await storage.assertCurrent()
        const picked = await dialog.showSaveDialog(win, {defaultPath: path.join(binding.root, filename)})
        if (picked.canceled || !picked.filePath) return null
        await storage.assertCurrent()
        if (path.extname(picked.filePath).toLowerCase() !== path.extname(filename).toLowerCase()) {
          throw new Error(say("请保留导出文件的格式后缀。", "Keep the original export file extension."))
        }
        return writeNewExportFile(picked.filePath, content)
      },
      async snapshot() {
        await storage.assertCurrent()
        const ledger = await handlers.ledger()
        const snapshot = await ledger.snapshot(ctx)
        await storage.assertCurrent()
        return {...snapshot, id: binding.id, name: binding.name, root: binding.root}
      },
    }
    return ctx
  }

  function release() {
    revision++
    const old = active
    active = null
    old?.abort.abort()
    stopSchedule?.()
    stopSchedule = undefined
  }

  async function activate(item) {
    if (disposed) throw changed()
    if (item?.id && item.id === active?.ctx.id && samePath(item.root, active.ctx.root)) {
      await active.ctx.assertCurrent()
      return true
    }
    release()
    if (!item) return false
    const generation = revision
    const ctx = await createContext(item, generation)
    const abort = new AbortController()
    ctx.signal = abort.signal
    if (generation !== revision) throw changed()
    active = {ctx, abort}
    if (options.backgroundOnly) return true
    try {
      const scheduler = await handlers.schedule()
      if (active?.ctx === ctx) {
        const cleanup = scheduler.start(ctx)
        if (typeof cleanup === "function") stopSchedule = cleanup
      }
    } catch {
      options.log?.("Workstation reminders unavailable")
    }
    return true
  }

  async function select(directory, explicit = false, name) {
    if (!directory) return false
    const {matching, root, key, entries} = await lookup(stateDir, directory)
    if (!explicit && matching?.detached) return false
    if (!matching) {
      const moved = entries.find(item => item.identity === key)
      if (moved) {
        if (!await confirm(say("重新关联已移动的项目？", "Reconnect this moved project?"), moved.root + " → " + root)) return false
        return activate(await bind(stateDir, root, {previousId: moved.id, restore: true}))
      }
    }
    const item = await bind(stateDir, root, {restore: explicit, name})
    return activate(item && name ? {...item, name} : item)
  }

  async function relocate() {
    const list = await bindings(stateDir)
    if (!list.length) throw noProject()
    const folder = await pickFolder(say("选择项目现在所在的文件夹", "Choose the current project folder"))
    if (!folder) return false
    const {root, key, matching} = await lookup(stateDir, folder)
    const entries = list.filter(entry => !matching || entry.id === matching.id)
    entries.sort((left, right) => Number(right.identity === key) - Number(left.identity === key))
    for (let offset = 0; offset < entries.length; offset += 5) {
      const group = entries.slice(offset, offset + 5)
      const more = entries.length > offset + group.length
      const buttons = [say("取消", "Cancel"), ...group.map(item => item.name.slice(0, 42))]
      if (more) buttons.push(say("下一页", "Next"))
      const {response} = await dialog.showMessageBox(win, {
        message: say("将哪份历史记录关联到所选目录？", "Which history belongs to this folder?"),
        detail: group.map((item, index) => (index + 1) + ". " + item.root).join("\n"),
        type: "question", buttons, noLink: true, cancelId: 0, defaultId: 0,
      })
      if (response < 1 || disposed) return false
      if (response > group.length) continue
      const source = group[response - 1]
      if (!await confirm(say("确认项目身份，不移动原文件", "Confirm identity. No files will be moved."),
        source.root + " → " + root + "\n" + say("将关联历史、记忆和成果。请核实是同一项目。", "History, memory and results will be linked. Check that this is the same project."))) return false
      return activate(await bind(stateDir, root, {previousId: source.id, restore: true}))
    }
    return false
  }

  async function change(action) {
    if (switching || modifying) throw new Error(say("请先等待当前操作结束。", "Wait for the current operation to finish."))
    switching = true
    try {
      return await action()
    } finally { switching = false }
  }

  async function fill(ctx, text) {
    if (filling || typeof text !== "string" || !text.trim() || text.length > 16000) throw unsupported()
    filling = true
    try {
      const target = options.workspace()
      const frame = target && !target.isDestroyed() && target.webContents.mainFrame
      const origin = frame?.url
      const source = await readFile(filler, "utf8")
      const folder = frame && await options.directory(origin, address())
      if (!folder || !samePath(folder, ctx.root)) throw new Error(say("请先回到同一项目的对话，或直接复制。", "Open a conversation in this project, or copy the text."))
      await ctx.assertCurrent()
      if (target.isDestroyed() || frame !== target.webContents.mainFrame || frame.url !== origin) throw changed()
      const result = await frame.executeJavaScript("(" + source + "\n)(" + JSON.stringify(text) + ")")
      if (!result?.ok) throw new Error(say("未覆盖草稿。请确认输入框为空且没有任务正在发送。", "Draft kept. Check the composer is empty and idle."))
      options.returnToWorkspace()
      return true
    } finally { filling = false }
  }

  async function invokeCore(action, payload = {}) {
    if (disposed || !payload || typeof payload !== "object" || typeof action !== "string") throw unsupported()
    if (action === "boot") {
      const subject = active
      const state = subject ? await subject.ctx.snapshot() : null
      if (subject !== active) throw changed()
      return {zh, mode: options.appearance().mode, state, page: "home", styles: options.styles}
    }
    if (action === "core.return") return options.returnToWorkspace()
    if (action === "core.settings" && ["examples","models","coop","research"].includes(payload.page)) return options.openSettings(payload.page)
    if (action === "core.current") return change(async () => {
      const directory = await options.current()
      if (!directory) throw noProject()
      return select(directory, true, options.currentName?.())
    })
    if (action === "core.choose") return change(async () => select(await pickFolder(say("选择项目文件夹", "Choose project folder")), true))
    if (action === "core.relocate") return change(relocate)
    const ctx = active?.ctx
    if (!ctx) throw noProject()
    if (switching || payload.projectId !== ctx.id) throw changed()
    if (action === "core.detach") return change(async () => {
      if (!await confirm(say("从工作台移除此项目？", "Remove project from this workbench?"),
        ctx.root + "\n" + say("保留文件夹、对话及研究记录。以后可重新选择文件夹。", "Files, conversations and records are kept. Choose this folder again to reconnect."))) return false
      await detach(stateDir, ctx.id)
      release()
      return true
    })
    await ctx.assertCurrent()
    if (action === "core.reveal") {
      shell.showItemInFolder(await ctx.file(payload.path))
      return true
    }
    if (action === "core.copy" && typeof payload.text === "string" && payload.text.length <= 2000000) {
      clipboard.writeText(payload.text)
      return true
    }
    if (action === "core.export" && typeof payload.text === "string" && /\.(?:md|txt|csv|json|tsv)$/i.test(payload.name)) return ctx.save(payload.name, payload.text)
    if (action === "core.fill") return fill(ctx, payload.text)
    if (action === "core.sample") {
      const target = path.join(ctx.root, "seedling.csv")
      if (!await ctx.confirm(say("把虚构示例放入当前项目？", "Add the fictional sample to this project?"),
        target + "\n" + say("只写入这一份示例 CSV，不覆盖已有文件，不会自动执行。", "Only this sample CSV will be written. No overwrites or automatic runs."))) return null
      const sample = await readFile(new URL("./seedling.csv", import.meta.url))
      await ctx.assertCurrent()
      await writeNewExportFile(target, sample)
      return "seedling.csv"
    }
    const prefix = action.split(".")[0]
    if (!Object.hasOwn(handlers, prefix)) throw unsupported()
    if (!ctx.allowLegacy && action === "ledger.preview") return {exists: false, digest: "", record: {entries: []}}
    if (!ctx.allowLegacy && action === "ledger.import") throw changed()
    const handler = action === "relay.drafts" || action === "relay.decide"
      ? await import("./drafts.mjs") : await handlers[prefix]()
    await ctx.assertCurrent()
    if (switching) throw changed()
    const input = {...payload, commandId: payload.commandId || randomUUID()}
    modifying++
    try {
      const run = () => handler.handle(action, input, ctx)
      const result = await (action === "ledger.import" ? withLegacyLock(run) : run())
      if (action === "relay.decide" && result === true) {
        const {decideStep} = await handlers.relay()
        await decideStep(ctx,payload.id,payload.accept).catch(()=>options.log?.("Failed to update the draft receipt"))
      }
      if (ctx !== active?.ctx) throw changed()
      return result
    } finally { modifying-- }
  }
  async function invoke(action, payload = {}) {
    const startedAt = Date.now()
    const ctx = active?.ctx
    let result
    let error
    try {
      result = await invokeCore(action, payload)
      return result
    } catch (cause) {
      error = cause
      throw cause
    } finally {
      if (ctx && ctx === active?.ctx && payload?.projectId === ctx.id && !options.backgroundOnly) {
        const observed = action.startsWith("ledger.") && Number.isInteger(result?.seq)
          ? {...result, changed:result.seq > payload.expectedSeq} : result
        const input = action === "relay.decide" && !error ? {...payload,commandId:"decision-"+payload.id+"-"+payload.accept} : payload
        await manualEvent(ctx,action,input,observed,startedAt,error).catch(() => options.log?.("Could not store workbench receipt"))
      }
    }
  }
  return {
    context: () => active?.ctx,
    project: () => active?.ctx.root,
    invoke, select: (directory, name) => change(() => select(directory, false, name)),
    dispose() { disposed = true; release() },
  }
}
