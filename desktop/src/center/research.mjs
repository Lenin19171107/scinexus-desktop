import path from "node:path"
import {legacyAccess, withLegacyLock} from "../lab/projects.mjs"
import {
  ROLE_SET,
  ResearchError,
  buildMarkdown,
  canonicalDirectory,
  defaultRecord,
  fileStatus,
  inspectRecordFiles,
  isAbsoluteDirectoryPath,
  isRecordReferenced,
  normalizeRecord,
  normalizeRelativePath,
  readSavedProject,
  recordReferences,
  relativeFileInsideProject,
  resolveStateDir,
  sameFileMetadata,
  samePath,
  writeNewExportFile,
  writeSavedProject,
} from "./research-store.mjs"

const chosenProjects = new WeakMap()
const draftObservations = new WeakMap()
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

async function checkLegacy(stateDir, project, editing = false) {
  const access = await legacyAccess(stateDir, project)
  if (access === "unrelated") {
    throw new ResearchError("folder-reused", "项目路径已变更。为保护原记录，请在科研工作台重新关联。",
      "Folder binding changed. Reconnect the project in the research workbench.")
  }
  if (editing && access === "archive") {
    throw new ResearchError("migrated", "此记录已转入科研工作台，旧版只读。请在工作台继续编辑。",
      "This record was migrated. The archive is read-only; continue in the research workbench.")
  }
  return access
}

async function loadProject(ctx, project, stateDir = resolveStateDir(ctx)) {
  const readOnly = await checkLegacy(stateDir, project) === "archive"
  const saved = await readSavedProject(stateDir, project)
  const files = await inspectRecordFiles(project, saved.record, saved.baseline)
  draftObservations.delete(windowKey(ctx))
  return result(project, saved.record, files, {readOnly})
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

async function readDraft(ctx, stateDir, project, record) {
  await checkLegacy(stateDir, project)
  const saved = await readSavedProject(stateDir, project)
  const draft = draftObservations.get(windowKey(ctx))
  if (draft?.project === project && draft.stateDir === stateDir) {
    for (const relative of recordReferences(record)) {
      const first = draft.files.get(relative)
      if (first && !saved.baseline.has(relative)) saved.baseline.set(relative, first)
    }
  }
  return saved
}

async function confirmBaseline(ctx, dialog, project, stateDir, saved, record, status) {
  if (JSON.stringify(record) !== JSON.stringify(saved.record)) {
    throw new ResearchError("unsaved-record", "请先保存草稿，再重新关联以更换观察基线。",
      "Save the draft before reattaching to change the observation baseline.")
  }
  const linked = record.entries.filter((entry) => entry.files.some((file) => file.path === status.path))
  if (linked.length > 1) {
    throw new ResearchError("shared-baseline", "多条结论共用此路径，未更换基线。请将新版另存为新文件，只在需要更新的结论中关联。",
      "Several claims share this path. The baseline was kept. Save the new version under a different name and attach it only to the relevant claim.")
  }
  const options = {
    type: "question",
    buttons: [copy(ctx, "保留原基线", "Keep baseline"), copy(ctx, "采用新基线", "Adopt new baseline")],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    message: copy(ctx, "将当前文件状态用作新的观察基线？", "Use the current file metadata as the new baseline?"),
    detail: `${project}\n${status.path}\n${status.size} B · ${status.modified}\n\n` +
      copy(ctx, "仅更新大小、修改时间和存在状态，不比对内容。请重新核对相关结论。",
        "Only presence, size and modification time will be updated. Contents are not compared. Recheck the claim yourself."),
  }
  const win = dialogWindow(ctx)
  const choice = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
  if (choice.response !== 1) return false
  await resolveAllowedProject(ctx, project)
  const latest = await readSavedProject(stateDir, project)
  const current = await fileStatus(project, status.path)
  if (latest.source !== saved.source || !sameFileMetadata(current, status)) {
    throw new ResearchError("baseline-stale", "确认期间文件或记录有变化，未更换基线。请重新载入后再试。",
      "The file or record changed during confirmation. The baseline was kept. Reload and try again.")
  }
  latest.baseline.set(status.path, current)
  await withLegacyLock(async () => {
    await checkLegacy(stateDir, project, true)
    await writeSavedProject(stateDir, project, latest.record, [...latest.baseline.values()], latest.source)
  })
  return true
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
  const saved = await readDraft(ctx, stateDir, project, updated)
  const files = await inspectRecordFiles(project, updated, saved.baseline)
  const status = files.find((item) => item.path === relative)
  if (status.exists && !isRecordReferenced(saved.record, relative)) {
    const pending = new Map()
    const persisted = new Set(recordReferences(saved.record))
    for (const file of files) {
      if (!persisted.has(file.path)) pending.set(file.path, saved.baseline.get(file.path) ?? file)
    }
    draftObservations.set(windowKey(ctx), { stateDir, project, files: pending })
  } else if (alreadyPresent && status.exists && status.changed !== false && typeof api.dialog.showMessageBox === "function") {
    const adopted = await confirmBaseline(ctx, api.dialog, project, stateDir, saved, record, status)
    if (adopted) {
      status.changed = false
      return result(project, updated, files, { adoptedBaseline: relative })
    }
  }
  return result(project, updated, files)
}

async function refreshFiles(ctx, payload) {
  const { project, record, stateDir } = await parseRequest(ctx, payload)
  const saved = await readDraft(ctx, stateDir, project, record)
  const files = await inspectRecordFiles(project, record, saved.baseline)
  return result(project, record, files)
}

async function saveRecord(ctx, payload) {
  const { project, record, stateDir } = await parseRequest(ctx, payload)
  const saved = await readDraft(ctx, stateDir, project, record)
  const files = await inspectRecordFiles(project, record, saved.baseline)
  const previous = new Set(recordReferences(saved.record))
  const observations = []
  for (const status of files) {
    const baseline = saved.baseline.get(status.path)
    if (baseline) observations.push(baseline)
    else if (!previous.has(status.path)) {
      observations.push(status)
      status.changed = false
    }
  }
  await withLegacyLock(async () => {
    await checkLegacy(stateDir, project, true)
    await writeSavedProject(stateDir, project, record, observations, saved.source)
  })
  draftObservations.delete(windowKey(ctx))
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
  const saved = await readDraft(ctx, stateDir, project, record)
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
  const saved = await readDraft(ctx, stateDir, project, record)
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
