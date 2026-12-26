import path from "node:path"
import {
  ROLE_SET,
  ResearchError,
  buildMarkdown,
  canonicalDirectory,
  defaultRecord,
  inspectRecordFiles,
  isAbsoluteDirectoryPath,
  isRecordReferenced,
  normalizeRecord,
  normalizeRelativePath,
  readSavedProject,
  relativeFileInsideProject,
  resolveStateDir,
  samePath,
  writeNewExportFile,
  writeSavedProject,
} from "./research-store.mjs"

const chosenProjects = new WeakMap()
const fallbackWindow = {}

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function isZh(ctx) {
  try {
    return ctx?.settings?.()?.language !== "en"
  } catch {
    return true
  }
}

function copy(ctx, zh, en) {
  return isZh(ctx) ? zh : en
}

function fail(ctx, error) {
  if (error instanceof ResearchError) {
    return {
      ok: false,
      code: error.code,
      message: isZh(ctx) ? error.zh : error.en,
    }
  }
  return {
    ok: false,
    code: "failed",
    message: copy(ctx, "操作未完成，请稍后重试。", "The operation did not complete. Try again."),
  }
}

function cancelled(ctx, zh, en) {
  return fail(ctx, new ResearchError("cancelled", zh, en))
}

function windowKey(ctx) {
  const win = ctx?.win
  return win && (typeof win === "object" || typeof win === "function") ? win : fallbackWindow
}

function dialogWindow(ctx) {
  const win = ctx?.win
  if (!win || typeof win !== "object") return undefined
  if (typeof win.isDestroyed === "function" && win.isDestroyed()) {
    throw new ResearchError(
      "window-unavailable",
      "设置窗口已关闭，无法打开系统选择对话框。",
      "The settings window has closed, so the system dialog cannot be opened.",
    )
  }
  return win
}

async function nativeApi(ctx) {
  let electron
  try {
    electron = await import("electron")
  } catch {
    electron = undefined
  }
  const injected = isObject(ctx?.native) ? ctx.native : {}
  return {
    dialog: ctx?.dialog ?? injected.dialog ?? electron?.dialog ?? electron?.default?.dialog,
    shell: ctx?.shell ?? injected.shell ?? electron?.shell ?? electron?.default?.shell,
  }
}

function rawCurrentProject(ctx) {
  let value
  try {
    value = ctx?.project?.()
  } catch {
    value = ""
  }
  if (typeof value !== "string" || !value.trim()) return ""
  return value
}

function result(project, record, files, extra = {}) {
  return { ok: true, project, record, files, ...extra }
}

async function loadProject(ctx, project, stateDir = resolveStateDir(ctx)) {
  const saved = await readSavedProject(stateDir, project)
  const files = await inspectRecordFiles(project, saved.record, saved.baseline)
  return result(project, saved.record, files)
}

async function loadCurrent(ctx) {
  const raw = rawCurrentProject(ctx)
  if (!raw) return result("", defaultRecord(), [])
  const project = await canonicalDirectory(raw)
  return await loadProject(ctx, project)
}

async function chooseProject(ctx) {
  const api = await nativeApi(ctx)
  if (typeof api.dialog?.showOpenDialog !== "function") {
    throw new ResearchError(
      "dialog-unavailable",
      "当前环境无法打开系统文件夹选择对话框。",
      "The system folder picker is unavailable in this environment.",
    )
  }
  const options = {
    title: copy(ctx, "选择科研记录所在的项目文件夹", "Choose the project folder for this research record"),
    properties: ["openDirectory", "createDirectory"],
  }
  const win = dialogWindow(ctx)
  let picked
  try {
    picked = win ? await api.dialog.showOpenDialog(win, options) : await api.dialog.showOpenDialog(options)
  } catch {
    throw new ResearchError(
      "dialog-failed",
      "系统文件夹选择对话框未能完成。",
      "The system folder picker could not be completed.",
    )
  }
  const selected = Array.isArray(picked?.filePaths) ? picked.filePaths[0] : ""
  if (picked?.canceled || !selected) {
    return cancelled(ctx, "已取消选择项目文件夹，记录未更改。", "Project folder selection was cancelled; the record was not changed.")
  }
  const project = await canonicalDirectory(selected)
  const stateDir = resolveStateDir(ctx)
  chosenProjects.set(windowKey(ctx), project)
  return await loadProject(ctx, project, stateDir)
}

async function resolveAllowedProject(ctx, rawProject) {
  if (typeof rawProject !== "string" || !rawProject.trim()) {
    throw new ResearchError(
      "invalid-project",
      "请先选择项目文件夹，或传入当前项目目录。",
      "Choose a project folder first, or pass the current project directory.",
    )
  }
  if (!isAbsoluteDirectoryPath(rawProject)) {
    throw new ResearchError(
      "invalid-project",
      "项目目录无效：需要绝对目录路径。",
      "Invalid project directory: an absolute directory path is required.",
    )
  }
  const candidate = await canonicalDirectory(rawProject)
  const currentRaw = rawCurrentProject(ctx)
  if (currentRaw) {
    try {
      const current = await canonicalDirectory(currentRaw)
      if (samePath(candidate, current)) return candidate
    } catch {
      // A previously chosen project can still be used if the workspace project is unavailable.
    }
  }
  const chosen = chosenProjects.get(windowKey(ctx))
  if (chosen && samePath(candidate, chosen)) return candidate
  throw new ResearchError(
    "project-not-allowed",
    "只能操作当前项目，或本窗口刚刚由用户选择的项目目录。请重新选择项目。",
    "Only the current project or a project folder just chosen by the user in this window can be used. Choose the project again.",
  )
}

function requireObject(payload) {
  return isObject(payload) ? payload : null
}

async function parseRequest(ctx, payload) {
  const input = requireObject(payload)
  if (!input) throw new ResearchError(
    "invalid-payload",
    "请求格式无效：必须提供项目与记录数据。",
    "Invalid request: project and record data are required.",
  )
  const project = await resolveAllowedProject(ctx, input.project)
  const record = normalizeRecord(input.record)
  const stateDir = resolveStateDir(ctx)
  return { input, project, record, stateDir }
}

async function attachFile(ctx, payload) {
  const { input, project, record, stateDir } = await parseRequest(ctx, payload)
  if (!Number.isSafeInteger(input.index) || input.index < 0 || input.index >= record.entries.length) {
    throw new ResearchError(
      "invalid-index",
      "要关联文件的位置无效：请先创建或选择一条存在的结论与证据。",
      "The target entry for this file is invalid. Create or choose an existing claim and evidence entry first.",
    )
  }
  if (typeof input.role !== "string" || !ROLE_SET.has(input.role)) {
    throw new ResearchError(
      "invalid-role",
      "文件角色无效：只能是输入、脚本、输出、日志或来源。",
      "Invalid file role: use input, script, output, log, or source.",
    )
  }
  const saved = await readSavedProject(stateDir, project)
  const api = await nativeApi(ctx)
  if (typeof api.dialog?.showOpenDialog !== "function") {
    throw new ResearchError(
      "dialog-unavailable",
      "当前环境无法打开系统文件选择对话框。",
      "The system file picker is unavailable in this environment.",
    )
  }
  const options = {
    title: copy(ctx, "选择项目目录内已有的关联文件", "Choose an existing file inside the project"),
    defaultPath: project,
    properties: ["openFile"],
  }
  const win = dialogWindow(ctx)
  let picked
  try {
    picked = win ? await api.dialog.showOpenDialog(win, options) : await api.dialog.showOpenDialog(options)
  } catch {
    throw new ResearchError(
      "dialog-failed",
      "系统文件选择对话框未能完成。",
      "The system file picker could not be completed.",
    )
  }
  const selected = Array.isArray(picked?.filePaths) ? picked.filePaths[0] : ""
  if (picked?.canceled || !selected) {
    return cancelled(ctx, "已取消选择文件，记录未更改。", "File selection was cancelled; the record was not changed.")
  }
  const relative = await relativeFileInsideProject(project, selected)
  const entry = record.entries[input.index]
  const alreadyPresent = entry.files.some((file) => file.path === relative && file.role === input.role)
  const updated = alreadyPresent
    ? record
    : normalizeRecord({
        ...record,
        entries: record.entries.map((item, index) =>
          index === input.index
            ? { ...item, files: [...item.files, { path: relative, role: input.role }] }
            : item,
        ),
      })
  const files = await inspectRecordFiles(project, updated, saved.baseline)
  return result(project, updated, files)
}

async function refreshFiles(ctx, payload) {
  const { project, record, stateDir } = await parseRequest(ctx, payload)
  const saved = await readSavedProject(stateDir, project)
  const files = await inspectRecordFiles(project, record, saved.baseline)
  return result(project, record, files)
}

async function saveRecord(ctx, payload) {
  const { project, record, stateDir } = await parseRequest(ctx, payload)
  const inspected = await inspectRecordFiles(project, record, new Map())
  const files = inspected.map((status) => ({ ...status, changed: false }))
  await writeSavedProject(stateDir, project, record, files)
  return result(project, record, files)
}

async function revealReference(ctx, payload) {
  const { input, project, record, stateDir } = await parseRequest(ctx, payload)
  const relative = normalizeRelativePath(input.path)
  if (!isRecordReferenced(record, relative)) {
    throw new ResearchError(
      "not-referenced",
      "只能定位当前记录中已引用且位于项目目录内的文件。",
      "Only a file referenced by this record and located inside the project can be revealed.",
    )
  }
  const saved = await readSavedProject(stateDir, project)
  const files = await inspectRecordFiles(project, record, saved.baseline)
  const status = files.find((item) => item.path === relative)
  if (!status?.exists) {
    throw new ResearchError(
      "not-found",
      "该引用文件当前不存在或不可访问，无法在文件夹中定位。",
      "The referenced file does not exist or is unavailable, so it cannot be revealed in its folder.",
    )
  }
  const api = await nativeApi(ctx)
  if (typeof api.shell?.showItemInFolder !== "function") {
    throw new ResearchError(
      "reveal-unavailable",
      "当前环境无法在文件资源管理器中定位该文件。",
      "The system file manager is unavailable in this environment.",
    )
  }
  const fullPath = path.join(project, ...relative.split("/"))
  try {
    const shown = await api.shell.showItemInFolder(fullPath)
    if (shown === false) throw new Error("not shown")
  } catch {
    throw new ResearchError(
      "reveal-failed",
      "文件资源管理器未能定位该文件。",
      "The file could not be revealed in the system file manager.",
    )
  }
  return result(project, record, files)
}

async function exportRecord(ctx, payload) {
  const { input, project, record, stateDir } = await parseRequest(ctx, payload)
  if (input.language !== "zh" && input.language !== "en") {
    throw new ResearchError(
      "invalid-language",
      "导出语言无效：只能使用简体中文（zh）或英文（en）。",
      "Invalid export language: use zh for Simplified Chinese or en for English.",
    )
  }
  const language = input.language
  const saved = await readSavedProject(stateDir, project)
  const files = await inspectRecordFiles(project, record, saved.baseline)
  const api = await nativeApi(ctx)
  if (typeof api.dialog?.showSaveDialog !== "function") {
    throw new ResearchError(
      "dialog-unavailable",
      "当前环境无法打开系统保存对话框。",
      "The system save dialog is unavailable in this environment.",
    )
  }
  const defaultName = language === "zh" ? "科研交接记录.md" : "research-handoff.md"
  const options = {
    title: copy(ctx, "导出 Markdown 科研交接记录", "Export research handoff record as Markdown"),
    defaultPath: path.join(project, defaultName),
    filters: [{ name: language === "zh" ? "Markdown 文档" : "Markdown document", extensions: ["md"] }],
    properties: ["createDirectory"],
  }
  const win = dialogWindow(ctx)
  let picked
  try {
    picked = win ? await api.dialog.showSaveDialog(win, options) : await api.dialog.showSaveDialog(options)
  } catch {
    throw new ResearchError(
      "dialog-failed",
      "系统保存对话框未能完成。",
      "The system save dialog could not be completed.",
    )
  }
  if (picked?.canceled || typeof picked?.filePath !== "string" || !picked.filePath.trim()) {
    return cancelled(ctx, "已取消导出，未写入任何文件。", "Export was cancelled; no file was written.")
  }
  const markdown = buildMarkdown(record, files, language)
  const exported = await writeNewExportFile(picked.filePath, markdown)
  return result(project, record, files, { exported })
}

export async function handle(action, payload, ctx) {
  try {
    switch (action) {
      case "research.load":
        return await loadCurrent(ctx)
      case "research.choose":
        return await chooseProject(ctx)
      case "research.attach":
        return await attachFile(ctx, payload)
      case "research.refresh":
        return await refreshFiles(ctx, payload)
      case "research.save":
        return await saveRecord(ctx, payload)
      case "research.reveal":
        return await revealReference(ctx, payload)
      case "research.export":
        return await exportRecord(ctx, payload)
      default:
        throw new ResearchError(
          "unknown-action",
          "不支持的研究记录操作。",
          "Unsupported research record action.",
        )
    }
  } catch (error) {
    return fail(ctx, error)
  }
}
