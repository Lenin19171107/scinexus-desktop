import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, statSync } from "node:fs"
import path from "node:path"
import {
  NEEDS_BY_ID,
  PYTHON_GROUPS,
  TOOLS_BY_ID,
  TORCH_BY_ID,
  formatBytes,
  isAbsolutePath,
  normalizeToolsSettings,
} from "./tools-catalog.mjs"
import {
  checkTorchVariant,
  detectAll,
  detectGpu,
  detectPythonBase,
  detectR,
  detectRPackages,
  diskInfo,
  inspectVenv,
  probePythonPackages,
  runCommand,
} from "./tools-detect.mjs"

const IS_WINDOWS = process.platform === "win32"
const PLAN_TTL_MS = 15 * 60 * 1000
const MAX_PLANS = 24
const MAX_JOBS = 12
const MAX_LOG_LINES = 240
const MAX_LOG_LINE_LENGTH = 1200
const MB = 1024 * 1024
const VENV_OVERHEAD = 35 * MB

const plans = new Map()
const jobs = new Map()
let activeJobId = null
let activeProcess = null

export class ToolInputError extends Error {
  constructor(code, zh, en) {
    super(en)
    this.name = "ToolInputError"
    this.code = code
    this.zh = zh
    this.en = en
  }
}

function text(zh, en) {
  return { zh, en }
}

function nowIso() {
  return new Date().toISOString()
}

function pathKey(value) {
  const resolved = path.resolve(value)
  return IS_WINDOWS ? resolved.toLowerCase() : resolved
}

function isDirectory(dir) {
  try {
    return statSync(dir).isDirectory()
  } catch {
    return false
  }
}

function targetPythonPath(venvDir) {
  return path.join(venvDir, IS_WINDOWS ? "Scripts" : "bin", IS_WINDOWS ? "python.exe" : "python")
}

function targetLabel(target) {
  return target === "project"
    ? text("当前项目 venv", "Current project venv")
    : text("默认科研环境", "Default research environment")
}

function normalizeTarget(target) {
  return target === "project" ? "project" : "default"
}

function shellPreviewArg(value) {
  const stringValue = String(value)
  if (!/[\s"'&|<>^]/.test(stringValue)) return stringValue
  return `"${stringValue.replace(/"/g, '\\"')}"`
}

function commandPreview(file, args) {
  return [file, ...args].map(shellPreviewArg).join(" ")
}

function cleanChildEnv(baseEnv, stripKeys = []) {
  const child = { ...baseEnv }
  const drop = new Set(stripKeys.map((key) => key.toUpperCase()))
  for (const key of Object.keys(child)) {
    if (drop.has(key.toUpperCase())) delete child[key]
  }
  return child
}

function prunePlans() {
  const current = Date.now()
  for (const [id, record] of plans) {
    if (record.expiresAt <= current || record.used) plans.delete(id)
  }
  while (plans.size > MAX_PLANS) {
    const oldest = [...plans.entries()].sort((left, right) => left[1].createdMs - right[1].createdMs)[0]
    if (!oldest) break
    plans.delete(oldest[0])
  }
}

function trimJobs() {
  if (jobs.size <= MAX_JOBS) return
  const finished = [...jobs.values()]
    .filter((job) => job.status !== "running")
    .sort((left, right) => Date.parse(right.endedAt || right.startedAt) - Date.parse(left.endedAt || left.startedAt))
  while (jobs.size > MAX_JOBS && finished.length) {
    const remove = finished.pop()
    if (remove) jobs.delete(remove.id)
  }
}

function resolveTarget({ profile, project, target }) {
  if (!profile || !isAbsolutePath(profile)) {
    throw new ToolInputError("PROFILE_INVALID", "用户配置目录无效，无法定位科研环境。", "The user profile directory is invalid.")
  }
  const profileRoot = path.resolve(profile)
  const normalizedTarget = normalizeTarget(target)
  if (normalizedTarget === "project") {
    const projectRoot = typeof project === "string" && isAbsolutePath(project) ? path.resolve(project) : ""
    if (!projectRoot || !isDirectory(projectRoot)) {
      return {
        ok: false,
        target: normalizedTarget,
        reason: text(
          "尚未打开有效项目。请先在 OpenScience 中打开项目，再选择项目 venv；或改用默认科研环境。",
          "No valid project is open. Open a project in OpenScience before choosing a project venv, or use the default environment.",
        ),
      }
    }
    return {
      ok: true,
      target: normalizedTarget,
      profileRoot,
      projectRoot,
      toolsRoot: path.join(profileRoot, "tools"),
      venvPath: path.join(projectRoot, ".venv"),
      label: targetLabel(normalizedTarget),
      backingDir: projectRoot,
    }
  }
  const toolsRoot = path.join(profileRoot, "tools")
  return {
    ok: true,
    target: normalizedTarget,
    profileRoot,
    projectRoot: typeof project === "string" && isAbsolutePath(project) ? path.resolve(project) : "",
    toolsRoot,
    venvPath: path.join(toolsRoot, "venv"),
    label: targetLabel(normalizedTarget),
    backingDir: profileRoot,
  }
}

function spaceInfo(destination, estimatedBytes, fee, diskFreePath = destination) {
  const disk = diskInfo(diskFreePath)
  const sufficient = disk.freeBytes == null ? null : disk.freeBytes >= estimatedBytes
  const estimate = formatBytes(estimatedBytes)
  const spaceUnknown = disk.freeBytes == null
    ? text(
        `无法确认目标磁盘的可用空间，空间是否足够未知，安装可能因磁盘不足失败。`,
        `Available space on the target drive could not be confirmed, so whether there is enough room is unknown and installation may fail for lack of disk space.`,
      )
    : sufficient
      ? text(
          `当前可用空间高于估算，但实际下载量、传递依赖、解包或编译临时文件可能使占用更大；磁盘或系统临时目录空间不足时仍可能失败。`,
          `Current free space exceeds the estimate, but actual downloads, transitive dependencies, unpacking, or compilation temporary files may use more space; installation can still fail if the drive or system temporary folder runs out of room.`,
        )
      : text(
          `目标磁盘可用空间低于估算，安装很可能因磁盘不足失败；请先释放空间或改选其它位置。`,
          `Free space on the target drive is below the estimate, so installation will likely fail for lack of disk space; free space or choose another location first.`,
        )
  return {
    estimatedBytes,
    estimatedText: estimate,
    freeBytes: disk.freeBytes,
    freeText: disk.freeBytes == null ? "" : formatBytes(disk.freeBytes),
    sufficient,
    fee,
    note: text(
      `约 ${estimate} 是含常见依赖的粗略预计，不是预留或保证值；以下载量和实际安装结果为准，安装不使用付费服务。`,
      `About ${estimate} is a rough estimate including common dependencies, not a reservation or guarantee; downloads and installed files determine actual use. No paid service is used.`,
    ),
    risk: spaceUnknown,
  }
}

function insufficientSpaceWarning(space) {
  if (space.sufficient !== false) return []
  return [
    text(
      `目标磁盘可用空间约 ${space.freeText}，低于估算需求 ${space.estimatedText}。请先释放空间或改选其它环境路径。`,
      `Only about ${space.freeText} is free on the target drive, below the estimated ${space.estimatedText}. Free space or choose another environment path first.`,
    ),
  ]
}

function basePlan({
  id,
  task,
  target,
  needId = null,
  title,
  summary,
  reason = text("", ""),
  scope = text("", ""),
  sourceNote = null,
  skipNote = text(
    "取消或关闭确认框不会下载、创建目录或运行安装命令；现有环境保持不变，可继续使用其他功能，依赖这些组件的需求可能暂时不可用。",
    "Cancelling or closing the confirmation dialog downloads nothing, creates no folders, and runs no install command. The current environment stays unchanged and other features remain available, but needs that depend on these components may remain unavailable.",
  ),
  status,
  steps = [],
  packages = [],
  downloadsFrom = [],
  destination,
  space,
  warnings = [],
  affectedTools = [],
  blocker = null,
}) {
  const createdMs = Date.now()
  return {
    id: id || randomUUID(),
    task,
    needId,
    target,
    title,
    summary,
    reason,
    scope,
    sourceNote,
    skipNote,
    status,
    steps,
    packages,
    downloadsFrom,
    destination,
    space,
    warnings,
    affectedTools,
    blocker,
    createdAt: new Date(createdMs).toISOString(),
    expiresAt: new Date(createdMs + PLAN_TTL_MS).toISOString(),
    createdMs,
  }
}

function publicPlan(record) {
  const plan = record.plan
  const copy = { ...plan, steps: plan.steps.map((step) => ({ ...step })), warnings: plan.warnings.map((item) => ({ ...item })), downloadsFrom: plan.downloadsFrom.map((item) => ({ ...item })) }
  delete copy.createdMs
  delete copy.actions
  return copy
}

function registerPlan(record) {
  prunePlans()
  if (record.plan.status === "ready") plans.set(record.plan.id, record)
  return publicPlan(record)
}

function formatPackageList(packages) {
  return packages.join("、")
}

function pythonPrepare({ resolvedTarget, basePython, venvState, env }) {
  const steps = []
  const actions = []
  const warnings = []
  if (!venvState.exists) {
    if (!basePython.supported) {
      return {
        blocked: {
          code: "PYTHON_MISSING",
          manualToolId: "python",
          title: text("需要先安装受支持的 Python", "Install a supported Python first"),
          detail: text(
            "未检测到 Python 3.10 或更高版本。请按 Python 工具卡中的手动步骤安装官方发行版，再重新检测。",
            "Python 3.10 or newer was not detected. Follow the manual steps on the Python tool card, then rescan.",
          ),
        },
        steps,
        actions,
        warnings,
        venvWasCreated: false,
      }
    }
    const pythonArgs = [...(basePython.prefixArgs || []), "-m", "venv", resolvedTarget.venvPath]
    const createStep = {
      id: "create-venv",
      kind: "venv",
      title: text(`创建${resolvedTarget.target === "project" ? "项目" : "默认"} venv`, `Create ${resolvedTarget.target === "project" ? "project" : "default"} venv`),
      detail: text(
        `使用检测到的 Python ${basePython.version} 在 ${resolvedTarget.venvPath} 创建隔离环境；不会改动基础 Python。`,
        `Creates an isolated environment at ${resolvedTarget.venvPath} from detected Python ${basePython.version}; the base Python is unchanged.`,
      ),
      command: commandPreview(basePython.executable, pythonArgs),
    }
    steps.push(createStep)
    actions.push({
      type: "spawn",
      file: basePython.executable,
      args: pythonArgs,
      cwd: path.dirname(resolvedTarget.venvPath),
      mkdirs: [path.dirname(resolvedTarget.venvPath)],
      envStrip: ["PYTHONHOME", "PYTHONPATH", "VIRTUAL_ENV", "PYTHONSTARTUP"],
      setEnv: { PYTHONNOUSERSITE: "1" },
    })
  } else if (!venvState.ready) {
    return {
      blocked: {
        code: "VENV_INCOMPLETE",
        title: text("目标 venv 已存在但不完整", "The target venv exists but is incomplete"),
        detail: text(
          `检测到 ${resolvedTarget.venvPath} 已存在，但缺少可用的 Python 或 pip。为避免破坏已有数据，应用不会自动删除或覆盖；请先手动修复或移走该目录后再重新计划。`,
          `${resolvedTarget.venvPath} exists but does not have a working Python/pip. To avoid deleting existing data, the app will not clear it; repair or move it manually, then create a new plan.`,
        ),
      },
      steps,
      actions,
      warnings,
      venvWasCreated: false,
    }
  }
  return {
    blocked: null,
    steps,
    actions,
    warnings,
    venvWasCreated: !venvState.exists,
    targetPython: venvState.python || targetPythonPath(resolvedTarget.venvPath),
  }
}

function pipInstallStep({ groupId, packages, targetPython, venvPath, variant = null, forceReinstall = false }) {
  const variantInfo = variant ? TORCH_BY_ID.get(variant) : null
  const indexUrl = variantInfo?.indexUrl || "https://pypi.org/simple"
  const args = [
    "-m",
    "pip",
    "--isolated",
    "--disable-pip-version-check",
    "--no-input",
    "install",
    "--prefer-binary",
    "--no-cache-dir",
    "--index-url",
    indexUrl,
  ]
  if (forceReinstall) args.push("--force-reinstall")
  args.push(...packages)
  const groupTitle = variant
    ? variant === "cpu"
      ? text("安装 PyTorch（CPU 版）", "Install PyTorch (CPU build)")
      : text(`安装 PyTorch（${variantInfo.label.zh}）`, `Install PyTorch (${variantInfo.label.en})`)
    : text(`安装 ${PYTHON_GROUPS[groupId].title.zh}`, `Install ${PYTHON_GROUPS[groupId].title.en}`)
  const sourceZh = variant
    ? `PyTorch 官方索引 ${variant}（${indexUrl}）`
    : `PyPI 官方索引（${indexUrl}）`
  const sourceEn = variant
    ? `PyTorch index ${variant} (${indexUrl})`
    : `PyPI index (${indexUrl})`
  const isDefaultVenv = path.basename(path.dirname(path.resolve(venvPath))) === "tools" && path.basename(path.resolve(venvPath)) === "venv"
  const envNameZh = isDefaultVenv ? "默认科研环境" : `${path.basename(path.dirname(path.resolve(venvPath)))} 项目 venv`
  const envNameEn = isDefaultVenv ? "the default research environment" : `the ${path.basename(path.dirname(path.resolve(venvPath)))} project venv`
  return {
    step: {
      id: `pip-${groupId}${forceReinstall ? "-replace" : ""}`,
      kind: "pip",
      title: groupTitle,
      detail: text(
        `在${envNameZh}中安装：${formatPackageList(packages)}。来源：${sourceZh}${forceReinstall ? "；将替换现有 PyTorch 构建及其依赖。" : "。"}`,
        `Installs ${packages.join(", ")} into ${envNameEn} from the official ${sourceEn}${forceReinstall ? "; replaces the existing PyTorch build and its dependencies." : "."}`,
      ),
      command: commandPreview(targetPython, args),
      packages: [...packages],
      source: indexUrl,
    },
    action: {
      type: "spawn",
      file: targetPython,
      args,
      cwd: venvPath,
      envStrip: [
        "PYTHONHOME",
        "PYTHONPATH",
        "VIRTUAL_ENV",
        "PYTHONSTARTUP",
        "PIP_INDEX_URL",
        "PIP_EXTRA_INDEX_URL",
        "PIP_TRUSTED_HOST",
        "PIP_CONFIG_FILE",
        "PIP_REQUIREMENTS_FILE",
      ],
      setEnv: { PYTHONUNBUFFERED: "1", PYTHONIOENCODING: "utf-8", PIP_DISABLE_PIP_VERSION_CHECK: "1" },
    },
  }
}

async function inspectTargetPackages(venvState, packages, env) {
  if (!venvState.ready) {
    return {
      ok: false,
      packages: Object.fromEntries(packages.map((name) => [name, null])),
      error: "venv not created",
    }
  }
  return probePythonPackages({ path: venvState.python, prefixArgs: [] }, packages, env)
}

async function createPythonGroupPlan({ need, resolvedTarget, context }) {
  const groupIds = need?.automated && PYTHON_GROUPS[need.automated] && need.automated !== "pytorch" && need.automated !== "r-packages"
    ? [need.automated]
    : []
  const groups = groupIds.map((id) => PYTHON_GROUPS[id])
  const allPackages = [...new Set(groups.flatMap((group) => group.packages))]
  const basePython = await detectPythonBase({ customPaths: context.customPaths, env: context.env })
  const venvState = existsSync(resolvedTarget.venvPath)
    ? await inspectVenv(resolvedTarget.venvPath, context.env)
    : { exists: false, usable: false, ready: false, python: targetPythonPath(resolvedTarget.venvPath), version: null, error: null }
  if (existsSync(resolvedTarget.venvPath) && !isDirectory(resolvedTarget.venvPath)) {
    const space = spaceInfo(resolvedTarget.venvPath, groups.reduce((sum, group) => sum + group.sizeBytes, 0), text("免费（仅下载流量）", "Free (download data only)"))
    return registerPlan({
      plan: basePlan({
        task: "need",
        needId: need.id,
        target: resolvedTarget.target,
        title: text("无法准备目标环境", "Cannot prepare the target environment"),
        summary: text("目标路径已被非目录文件占用。", "The target path is occupied by a non-directory file."),
        status: "blocked",
        destination: resolvedTarget.venvPath,
        space,
        blocker: {
          code: "TARGET_NOT_DIRECTORY",
          title: text("目标路径不是目录", "Target path is not a directory"),
          detail: text(
            `${resolvedTarget.venvPath} 已存在但不是目录。请手动移走该文件或改用其它环境位置。`,
            `${resolvedTarget.venvPath} exists but is not a directory. Move it manually or choose another environment location.`,
          ),
        },
      }),
      actions: [],
      projectAtPlan: context.projectRoot,
    })
  }
  const prepare = pythonPrepare({ resolvedTarget, basePython, venvState, env: context.env })
  const steps = [...prepare.steps]
  const actions = [...prepare.actions]
  let warnings = [...prepare.warnings]
  if (prepare.blocked) {
    const estimatedBytes = groups.reduce((sum, group) => sum + group.sizeBytes, 0) + VENV_OVERHEAD
    const space = spaceInfo(resolvedTarget.venvPath, estimatedBytes, text("免费（仅下载流量）", "Free (download data only)"))
    return registerPlan({
      plan: basePlan({
        task: "need",
        needId: need?.id || null,
        target: resolvedTarget.target,
        title: text("需要先处理前置条件", "A prerequisite is needed first"),
        summary: prepare.blocked.title,
        status: "blocked",
        destination: resolvedTarget.venvPath,
        space,
        blocker: prepare.blocked,
        affectedTools: groups.map((group) => group.id),
      }),
      actions: [],
      projectAtPlan: context.projectRoot,
      customPaths: context.customPaths,
    })
  }
  const probeNames = allPackages
  const probe = venvState.ready
    ? await probePythonPackages({ path: venvState.python, prefixArgs: [] }, probeNames, context.env)
    : { ok: false, packages: Object.fromEntries(probeNames.map((name) => [name, null])), error: null }
  if (venvState.ready && !probe.ok) {
    warnings.push(text(
      `无法读取目标环境中的已安装包（${probe.error || "检查失败"}）；计划将按全部缺失处理并重试安装。`,
      `Could not read installed packages in the target environment (${probe.error || "probe failed"}); the plan will treat all as missing and install them.`,
    ))
  }
  const missingGroups = []
  for (const group of groups) {
    const missing = group.packages.filter((name) => !probe.ok || typeof probe.packages?.[name] !== "string")
    if (missing.length) missingGroups.push({ group, missing })
  }
  const targetPython = prepare.targetPython || targetPythonPath(resolvedTarget.venvPath)
  if (missingGroups.length) {
    const downloads = new Set()
    for (const { group, missing } of missingGroups) {
      const { step, action } = pipInstallStep({
        groupId: group.id,
        packages: missing,
        targetPython,
        venvPath: resolvedTarget.venvPath,
      })
      steps.push(step)
      actions.push(action)
      downloads.add("https://pypi.org/simple")
    }
    const packages = [...new Set(missingGroups.flatMap((item) => item.missing))]
    const estimatedBytes = groups.reduce((sum, group) => sum + group.sizeBytes, 0) + (prepare.venvWasCreated ? VENV_OVERHEAD : 0)
    const space = spaceInfo(resolvedTarget.venvPath, estimatedBytes, text("免费（仅下载流量）", "Free (download data only)"))
    warnings.push(...insufficientSpaceWarning(space))
    return registerPlan({
      plan: basePlan({
        task: "need",
        needId: need?.id || null,
        target: resolvedTarget.target,
        title: text("安装缺失的 Python 科研依赖", "Install missing Python research packages"),
        summary: text(
          `${resolvedTarget.label.zh}（${resolvedTarget.venvPath}）${prepare.venvWasCreated ? "尚不存在，将先创建；随后" : ""}安装 ${groups.length} 组需求中缺失的 ${packages.length} 个包。`,
          `${resolvedTarget.label.en} (${resolvedTarget.venvPath}) ${prepare.venvWasCreated ? "does not exist yet and will be created first; then " : ""}installs ${packages.length} missing package${packages.length === 1 ? "" : "s"} for ${groups.length} selected group${groups.length === 1 ? "" : "s"}.`,
        ),
        reason: text(
          `为了满足所选科研需求“${need?.title?.zh || groups[0]?.title?.zh || "Python 科研依赖"}”：${groups.map((group) => group.summary?.zh || group.title?.zh).filter(Boolean).join("；")}。当前 ${resolvedTarget.label.zh} 缺少其中列出的 ${packages.length} 个 Python 包；安装后它们才能在隔离环境中使用。`,
          `To support the selected research need “${need?.title?.en || groups[0]?.title?.en || "Python research packages"}”: ${groups.map((group) => group.summary?.en || group.title?.en).filter(Boolean).join("; ")}. The ${resolvedTarget.label.en} is missing the ${packages.length} listed Python package${packages.length === 1 ? "" : "s"}; they become available in the isolated environment only after installation.`,
        ),
        scope: text(
          `只在目标虚拟环境 ${resolvedTarget.venvPath} 内${prepare.venvWasCreated ? "先创建环境，再" : ""}安装所列包以及 pip 自动解析的传递依赖，可能更新该环境内的依赖版本；不修改系统 Python、其他 venv 或项目文件。`,
          `Writes only inside the target virtual environment ${resolvedTarget.venvPath}: ${prepare.venvWasCreated ? "creates it first, then " : ""}installs the listed packages and transitive dependencies resolved by pip, which may update dependency versions in that environment. System Python, other venvs, and project files are not changed.`,
        ),
        sourceNote: text(
          "使用固定的 PyPI 官方索引；命令启用 pip 隔离模式并清除下载相关环境变量，不读取 pip 配置、用户镜像或额外索引源。实际 wheel 由 PyPI 指向的发布者提供。",
          "Uses the fixed official PyPI index. pip runs isolated with download-related environment variables cleared, so pip configuration, user mirrors, and extra index sources are not used. Actual wheels come from their publishers as referenced by PyPI.",
        ),
        status: "ready",
        steps,
        packages,
        downloadsFrom: [...downloads].map((url) => ({ label: "PyPI 官方索引", url })),
        destination: resolvedTarget.venvPath,
        space,
        warnings,
        affectedTools: groups.map((group) => group.id),
      }),
      actions,
      projectAtPlan: context.projectRoot,
      customPaths: context.customPaths,
    })
  }
  if (!steps.length) {
    const estimatedBytes = prepare.venvWasCreated ? VENV_OVERHEAD : 0
    const space = spaceInfo(resolvedTarget.venvPath, estimatedBytes, text("免费（仅下载流量）", "Free (download data only)"))
    return registerPlan({
      plan: basePlan({
        task: "need",
        needId: need?.id || null,
        target: resolvedTarget.target,
        title: text("所选 Python 依赖已就绪", "Selected Python packages are ready"),
        summary: text(
          `${resolvedTarget.label.zh}已包含该需求所需的全部 Python 包，无需安装。`,
          `${resolvedTarget.label.en} already contains every required Python package; nothing needs installing.`,
        ),
        status: "noop",
        destination: resolvedTarget.venvPath,
        space,
        affectedTools: groups.map((group) => group.id),
      }),
      actions: [],
      projectAtPlan: context.projectRoot,
      customPaths: context.customPaths,
    })
  }
  return registerPlan({
    plan: basePlan({
      task: "need",
      needId: need?.id || null,
      target: resolvedTarget.target,
      title: text("环境可创建，依赖需在创建后复查", "Environment can be created; packages need a post-create check"),
      summary: text("当前计划只包含创建 venv。", "The current plan only creates the venv."),
      reason: text(
        `当前无法确认科研包是否已安装，但${resolvedTarget.label.zh}尚未就绪；先创建隔离环境，之后再复查并按需安装包。`,
        `Installed research packages could not be confirmed and the ${resolvedTarget.label.en} is not ready yet, so this plan first creates the isolated environment and leaves package installation for a later check.`,
      ),
      scope: text(
        `只在 ${resolvedTarget.venvPath} 创建虚拟环境及其自带 pip；此计划不安装第三方科研包，不修改基础 Python、其他 venv 或项目源码。`,
        `Creates only the virtual environment and its bundled pip at ${resolvedTarget.venvPath}. This plan installs no third-party research packages and changes no base Python, other venvs, or project sources.`,
      ),
      sourceNote: text(
        `无需从网络下载：使用本机检测到的 Python ${basePython.version}（${basePython.executable}）创建环境。`,
        `No network download: the environment is created from the detected local Python ${basePython.version} (${basePython.executable}).`,
      ),
      status: "ready",
      steps,
      destination: resolvedTarget.venvPath,
      space: spaceInfo(resolvedTarget.venvPath, VENV_OVERHEAD, text("免费（仅下载流量）", "Free (download data only)")),
      warnings,
      affectedTools: ["python"],
    }),
    actions,
    projectAtPlan: context.projectRoot,
    customPaths: context.customPaths,
  })
}

async function probeTorchRuntime(python, env) {
  const script = [
    "import json",
    "out = {'ok': False}",
    "try:",
    "    import torch",
    "    cuda_build = torch.version.cuda",
    "    available = bool(torch.cuda.is_available())",
    "    out = {'ok': True, 'version': torch.__version__, 'cudaBuild': cuda_build, 'cudaAvailable': available, 'deviceCount': int(torch.cuda.device_count()) if available else 0}",
    "except Exception as error:",
    "    out = {'ok': False, 'error': str(error)[:300]}",
    "print('__OSE_TORCH__' + json.dumps(out))",
  ].join("\n")
  const result = await runCommand(python, ["-B", "-c", script], { timeout: 20000, env })
  if (!result.stdout.includes("__OSE_TORCH__")) {
    return { ok: false, error: result.error || result.stderr?.split("\n")[0] || "torch probe failed" }
  }
  const line = result.stdout.split("\n").find((item) => item.startsWith("__OSE_TORCH__"))
  try {
    return JSON.parse(line.slice("__OSE_TORCH__".length))
  } catch {
    return { ok: false, error: "invalid torch probe output" }
  }
}

function flavorFromRuntime(runtime) {
  if (!runtime?.ok) return null
  if (runtime.cudaBuild) {
    const digits = String(runtime.cudaBuild).replace(/[^0-9]/g, "")
    if (digits) return `cu${digits}`
  }
  return "cpu"
}

async function createPytorchPlan({ need, resolvedTarget, context, requestedVariant }) {
  const gpu = await detectGpu({ customPaths: context.customPaths, env: context.env })
  const variant = checkTorchVariant(requestedVariant || "auto", gpu)
  const variantInfo = TORCH_BY_ID.get(variant)
  const group = PYTHON_GROUPS.pytorch
  const basePython = await detectPythonBase({ customPaths: context.customPaths, env: context.env })
  const venvState = existsSync(resolvedTarget.venvPath)
    ? await inspectVenv(resolvedTarget.venvPath, context.env)
    : { exists: false, usable: false, ready: false, python: targetPythonPath(resolvedTarget.venvPath), version: null, error: null }
  const estimatedBytes = variantInfo.sizeBytes + (venvState.exists ? 0 : VENV_OVERHEAD)
  const fee = text("免费（仅下载流量）", "Free (download data only)")
  if (existsSync(resolvedTarget.venvPath) && !isDirectory(resolvedTarget.venvPath)) {
    return registerPlan({
      plan: basePlan({
        task: "need",
        needId: need?.id || null,
        target: resolvedTarget.target,
        title: text("无法准备目标环境", "Cannot prepare the target environment"),
        summary: text("目标路径已被非目录文件占用。", "The target path is occupied by a non-directory file."),
        status: "blocked",
        destination: resolvedTarget.venvPath,
        space: spaceInfo(resolvedTarget.venvPath, estimatedBytes, fee),
        blocker: {
          code: "TARGET_NOT_DIRECTORY",
          title: text("目标路径不是目录", "Target path is not a directory"),
          detail: text(
            `${resolvedTarget.venvPath} 已存在但不是目录。请手动移走该文件或改用其它环境位置。`,
            `${resolvedTarget.venvPath} exists but is not a directory. Move it manually or choose another environment location.`,
          ),
        },
      }),
      actions: [],
      projectAtPlan: context.projectRoot,
    })
  }
  const prepare = pythonPrepare({ resolvedTarget, basePython, venvState, env: context.env })
  const steps = [...prepare.steps]
  const actions = [...prepare.actions]
  const warnings = [...prepare.warnings]
  if (prepare.blocked) {
    const space = spaceInfo(resolvedTarget.venvPath, estimatedBytes, fee)
    return registerPlan({
      plan: basePlan({
        task: "need",
        needId: need?.id || null,
        target: resolvedTarget.target,
        title: text("需要先处理前置条件", "A prerequisite is needed first"),
        summary: prepare.blocked.title,
        status: "blocked",
        destination: resolvedTarget.venvPath,
        space,
        blocker: prepare.blocked,
        affectedTools: ["pytorch"],
      }),
      actions: [],
      projectAtPlan: context.projectRoot,
    })
  }
  if (variant !== "cpu" && !gpu.present) {
    warnings.push(text(
      "未检测到可用的 NVIDIA GPU 或驱动。仍可安装 GPU 构建，但在驱动就绪前 torch.cuda.is_available() 可能为 False；也可改选 CPU 版。",
      "No usable NVIDIA GPU/driver was detected. The GPU build can still be installed, but torch.cuda.is_available() may remain False until a driver is ready; the CPU build is an alternative.",
    ))
  }
  let existing = { ok: false, packages: {} }
  let runtime = null
  if (venvState.ready) {
    existing = await probePythonPackages({ path: venvState.python, prefixArgs: [] }, group.packages, context.env)
    if (existing.ok && existing.packages.torch) {
      runtime = await probeTorchRuntime(venvState.python, context.env)
    }
  }
  const installedFlavor = flavorFromRuntime(runtime) || (existing.packages?.torch ? (() => {
    const version = existing.packages.torch
    if (/\+cu(\d+)/i.test(version)) return `cu${/\+cu(\d+)/i.exec(version)[1]}`
    if (/\+cpu/i.test(version)) return "cpu"
    return "unknown"
  })() : null)
  const allPresent = group.packages.every((name) => existing.ok && Boolean(existing.packages?.[name]))
  if (allPresent && installedFlavor === variant) {
    if (variant !== "cpu" && runtime?.ok && runtime.cudaAvailable === false) {
      const space = spaceInfo(resolvedTarget.venvPath, 0, fee)
      return registerPlan({
        plan: basePlan({
          task: "need",
          needId: need?.id || null,
          target: resolvedTarget.target,
          title: text("PyTorch 已安装，但 CUDA 当前不可用", "PyTorch is installed, but CUDA is unavailable"),
          summary: text(
            "目标环境中的 PyTorch 是 GPU 构建，但 torch.cuda.is_available() 返回 False。安装/重装包无法代替驱动修复；请先更新或修复 NVIDIA 驱动后复查。",
            "The target PyTorch is a GPU build, but torch.cuda.is_available() returned False. Reinstalling packages does not replace a driver repair; update or repair the NVIDIA driver and rescan.",
          ),
          status: "blocked",
          destination: resolvedTarget.venvPath,
          space,
          warnings: [text("AMD/Intel GPU 请按 PyTorch 官方选择器选择对应的 wheel 索引。", "For AMD/Intel GPUs, choose the matching wheel index in PyTorch's official selector.")],
          blocker: {
            code: "CUDA_UNAVAILABLE",
            title: text("需要先修复 NVIDIA 驱动", "Repair the NVIDIA driver first"),
            detail: text(
              "PyTorch 安装已就绪，阻塞来自 CUDA 驱动/设备不可用。请检查 NVIDIA 驱动与显卡后重新检测；不需要重复安装同一个包。",
              "The PyTorch installation is present; the blocker is the CUDA driver/device. Check the NVIDIA driver and GPU, then rescan instead of reinstalling the same build.",
            ),
          },
          affectedTools: ["pytorch"],
        }),
        actions: [],
        projectAtPlan: context.projectRoot,
      })
    }
    if (runtime && !runtime.ok) {
      warnings.push(text(
        `PyTorch 包已存在，但导入检查失败（${runtime.error || "未知错误"}）；计划将按同一构建重装后再复查。`,
        `PyTorch packages exist, but an import check failed (${runtime.error || "unknown error"}); the plan will reinstall the same build and recheck.`,
      ))
    } else {
      const space = spaceInfo(resolvedTarget.venvPath, 0, fee)
      return registerPlan({
        plan: basePlan({
          task: "need",
          needId: need?.id || null,
          target: resolvedTarget.target,
          title: text("PyTorch 已就绪", "PyTorch is ready"),
          summary: text(
            `${resolvedTarget.label.zh}已有匹配的 ${variantInfo.label.zh} 构建（${existing.packages.torch}），无需安装。`,
            `${resolvedTarget.label.en} already has the matching ${variantInfo.label.en} build (${existing.packages.torch}); nothing needs installing.`,
          ),
          status: "noop",
          destination: resolvedTarget.venvPath,
          space,
          affectedTools: ["pytorch"],
        }),
        actions: [],
        projectAtPlan: context.projectRoot,
      })
    }
  }
  const targetPython = prepare.targetPython || targetPythonPath(resolvedTarget.venvPath)
  const replace = Boolean(existing.ok && existing.packages?.torch && installedFlavor !== variant)
  const forceReinstall = replace || Boolean(runtime && !runtime.ok)
  if (replace) {
    warnings.push(text(
      `目标环境已有 PyTorch（${existing.packages.torch}，构建 ${installedFlavor === "unknown" ? "无法识别" : installedFlavor}）；将替换为 ${variant} 构建。其它非 PyTorch 包不删除。`,
      `The target already has PyTorch (${existing.packages.torch}, build ${installedFlavor || "unknown"}); it will be replaced with the ${variant} build. Other non-PyTorch packages are kept.`,
    ))
  }
  if (variant !== "cpu" && runtime?.ok && runtime.cudaAvailable === false && installedFlavor === variant) {
    warnings.push(text("GPU 构建已在目标环境，但当前 CUDA 不可用；先修复驱动再复查。", "The GPU build is present, but CUDA is currently unavailable; fix the driver before rescanning."))
  }
  const { step, action } = pipInstallStep({
    groupId: "pytorch",
    packages: group.packages,
    targetPython,
    venvPath: resolvedTarget.venvPath,
    variant,
    forceReinstall,
  })
  steps.push(step)
  actions.push(action)
  const space = spaceInfo(resolvedTarget.venvPath, estimatedBytes, fee)
  warnings.push(...insufficientSpaceWarning(space))
  return registerPlan({
    plan: basePlan({
      task: "need",
      needId: need?.id || null,
      target: resolvedTarget.target,
      title: text("安装 PyTorch", "Install PyTorch"),
      summary: text(
        `${resolvedTarget.label.zh}（${resolvedTarget.venvPath}）${prepare.venvWasCreated ? "尚不存在，将先创建；随后" : ""}安装 ${variantInfo.label.zh}（torch、torchvision、torchaudio）。`,
        `${resolvedTarget.label.en} (${resolvedTarget.venvPath}) ${prepare.venvWasCreated ? "does not exist yet and will be created first; then " : ""}installs ${variantInfo.label.en} (torch, torchvision, torchaudio).`,
      ),
      reason: text(
        `为了满足所选科研需求“${need?.title?.zh || "深度学习与 GPU 训练"}”，需要在 ${resolvedTarget.label.zh} 使用 PyTorch ${variantInfo.label.zh}；当前环境未安装匹配构建${forceReinstall ? "，或现有构建需要替换/修复" : ""}。`,
        `To support the selected research need “${need?.title?.en || "Deep learning and GPU training"}”, the ${resolvedTarget.label.en} needs PyTorch ${variantInfo.label.en}; the matching build is not installed${forceReinstall ? ", or the existing build needs replacement/repair" : ""}.`,
      ),
      scope: text(
        `只在目标虚拟环境 ${resolvedTarget.venvPath} 内${prepare.venvWasCreated ? "先创建环境，再" : ""}安装或更新 PyTorch 构建及 pip 解析的依赖；不安装或修改 NVIDIA 驱动、系统 Python 或其他 venv。`,
        `Writes only inside the target virtual environment ${resolvedTarget.venvPath}: ${prepare.venvWasCreated ? "creates it first, then " : ""}installs or updates the PyTorch build and dependencies resolved by pip. NVIDIA drivers, system Python, and other venvs are not installed or changed.`,
      ),
      sourceNote: text(
        "使用固定的 PyTorch 官方 wheel 索引；pip 以隔离模式运行并清除下载相关环境变量，不读取 pip 配置、用户镜像或额外索引源。",
        "Uses the fixed official PyTorch wheel index. pip runs isolated with download-related environment variables cleared, so pip configuration, user mirrors, and extra index sources are not used.",
      ),
      status: "ready",
      steps,
      packages: [...group.packages],
      downloadsFrom: [{ label: `PyTorch 官方索引（${variant}）`, url: variantInfo.indexUrl }],
      destination: resolvedTarget.venvPath,
      space,
      warnings,
      affectedTools: ["pytorch"],
    }),
    actions,
    projectAtPlan: context.projectRoot,
    customPaths: context.customPaths,
  })
}

async function createVenvPlan({ resolvedTarget, context }) {
  const venvState = existsSync(resolvedTarget.venvPath)
    ? await inspectVenv(resolvedTarget.venvPath, context.env)
    : { exists: false, usable: false, ready: false, python: targetPythonPath(resolvedTarget.venvPath), version: null, error: null }
  const fee = text("免费（仅下载流量）", "Free (download data only)")
  const estimatedBytes = VENV_OVERHEAD
  const space = spaceInfo(resolvedTarget.venvPath, estimatedBytes, fee)
  if (venvState.ready) {
    return registerPlan({
      plan: basePlan({
        task: "venv",
        target: resolvedTarget.target,
        title: text("venv 已就绪", "The venv is ready"),
        summary: text(
          `${resolvedTarget.label.zh}已存在且可用：${resolvedTarget.venvPath}（Python ${venvState.version}）。`,
          `${resolvedTarget.label.en} already exists and works: ${resolvedTarget.venvPath} (Python ${venvState.version}).`,
        ),
        status: "noop",
        destination: resolvedTarget.venvPath,
        space: spaceInfo(resolvedTarget.venvPath, 0, fee),
        affectedTools: ["python"],
      }),
      actions: [],
      projectAtPlan: context.projectRoot,
    })
  }
  if (existsSync(resolvedTarget.venvPath) && !isDirectory(resolvedTarget.venvPath)) {
    return registerPlan({
      plan: basePlan({
        task: "venv",
        target: resolvedTarget.target,
        title: text("目标路径不是目录", "Target path is not a directory"),
        summary: text("请手动移走占用路径的文件。", "Move the file occupying the path manually."),
        status: "blocked",
        destination: resolvedTarget.venvPath,
        space,
        blocker: {
          code: "TARGET_NOT_DIRECTORY",
          title: text("目标路径不是目录", "Target path is not a directory"),
          detail: text(`${resolvedTarget.venvPath} 不是目录。`, `${resolvedTarget.venvPath} is not a directory.`),
        },
      }),
      actions: [],
      projectAtPlan: context.projectRoot,
    })
  }
  const basePython = await detectPythonBase({ customPaths: context.customPaths, env: context.env })
  const prepare = pythonPrepare({ resolvedTarget, basePython, venvState, env: context.env })
  if (prepare.blocked) {
    return registerPlan({
      plan: basePlan({
        task: "venv",
        target: resolvedTarget.target,
        title: text("需要先处理前置条件", "A prerequisite is needed first"),
        summary: prepare.blocked.title,
        status: "blocked",
        destination: resolvedTarget.venvPath,
        space,
        blocker: prepare.blocked,
        affectedTools: ["python"],
      }),
      actions: [],
      projectAtPlan: context.projectRoot,
    })
  }
  return registerPlan({
    plan: basePlan({
      task: "venv",
      target: resolvedTarget.target,
      title: text(`创建${resolvedTarget.target === "project" ? "项目" : "默认"} venv`, `Create ${resolvedTarget.target === "project" ? "project" : "default"} venv`),
      summary: text(
        `将使用 Python ${basePython.version} 在 ${resolvedTarget.venvPath} 创建隔离环境；完成后自动复查。`,
        `Creates an isolated environment at ${resolvedTarget.venvPath} with Python ${basePython.version}, then rechecks it.`,
      ),
      reason: text(
        `准备${resolvedTarget.label.zh}，让后续 Python 科研包写入隔离环境，而不改动基础 Python。`,
        `Prepares the ${resolvedTarget.label.en} so later Python research packages can be installed in isolation without changing the base Python.`,
      ),
      scope: text(
        `只在 ${resolvedTarget.venvPath} 创建虚拟环境及其自带 pip；不安装第三方科研包、不下载外部包，不修改基础 Python、其他 venv 或项目源码。`,
        `Creates only the virtual environment and its bundled pip at ${resolvedTarget.venvPath}. No third-party research packages are installed, no external packages are downloaded, and the base Python, other venvs, and project sources are unchanged.`,
      ),
      sourceNote: text(
        `无需从网络下载：使用本机检测到的 Python ${basePython.version}（${basePython.executable}）创建环境。`,
        `No network download: the environment is created from the detected local Python ${basePython.version} (${basePython.executable}).`,
      ),
      status: "ready",
      steps: prepare.steps,
      destination: resolvedTarget.venvPath,
      space,
      warnings: [
        text(
          resolvedTarget.target === "project"
            ? "项目 venv 默认不加入 sidecar PATH；创建成功后可在“高级”中启用。"
            : "默认科研环境会在重启应用后加入 sidecar PATH。",
          resolvedTarget.target === "project"
            ? "A project venv is not added to the sidecar PATH by default; enable it under Advanced after creation."
            : "The default research environment is added to the sidecar PATH after restarting the app.",
        ),
      ],
      affectedTools: ["python"],
    }),
    actions: prepare.actions,
    projectAtPlan: context.projectRoot,
    customPaths: context.customPaths,
  })
}

async function createRPlan({ context, profile }) {
  const rLibrary = path.join(path.resolve(profile), "tools", "r-library")
  const group = PYTHON_GROUPS["r-packages"]
  const fee = text("免费（仅下载流量）", "Free (download data only)")
  const estimatedBytes = group.sizeBytes
  const space = spaceInfo(rLibrary, estimatedBytes, fee)
  const r = await detectR({ customPaths: context.customPaths, env: context.env })
  if (r.status !== "ok") {
    return registerPlan({
      plan: basePlan({
        task: "r-packages",
        target: "default",
        title: text("需要先安装 R", "Install R first"),
        summary: text("未检测到可用的 Rscript，无法安全地安装 R 包。", "No working Rscript was detected, so R packages cannot be installed safely."),
        status: "blocked",
        destination: rLibrary,
        space,
        blocker: {
          code: "R_MISSING",
          manualToolId: "r",
          title: text("未检测到 R 解释器", "R runtime not detected"),
          detail: text(
            "请按 R 工具卡中的手动步骤从 CRAN 安装 R，保留 Rscript 在 PATH，然后重新检测。",
            "Install R manually from CRAN using the steps on the R tool card, keep Rscript on PATH, then rescan.",
          ),
        },
        affectedTools: ["r-packages"],
      }),
      actions: [],
      projectAtPlan: context.projectRoot,
    })
  }
  const installed = await detectRPackages({ r, rLibrary, env: context.env })
  if (installed.status === "unknown") {
    return registerPlan({
      plan: basePlan({
        task: "r-packages",
        target: "default",
        title: text("无法读取 R 包状态", "Could not read R package status"),
        summary: text("Rscript 可以运行，但包列表检查失败；请先在终端手动确认 R 环境。", "Rscript starts, but listing installed packages failed; check the R environment manually first."),
        status: "blocked",
        destination: rLibrary,
        space,
        blocker: {
          code: "R_PROBE_FAILED",
          manualToolId: "r",
          title: text("R 包检查失败", "R package probe failed"),
          detail: text(installed.error || "Rscript 返回错误。", installed.error || "Rscript returned an error."),
        },
        affectedTools: ["r-packages"],
      }),
      actions: [],
      projectAtPlan: context.projectRoot,
    })
  }
  if (!installed.missing.length) {
    return registerPlan({
      plan: basePlan({
        task: "r-packages",
        target: "default",
        title: text("R 统计包已就绪", "R packages are ready"),
        summary: text("系统 R 库或管理库中已包含 ggplot2、dplyr、readr、tidyr，无需安装。", "ggplot2, dplyr, readr, and tidyr are already available in R; nothing needs installing."),
        status: "noop",
        destination: rLibrary,
        space: spaceInfo(rLibrary, 0, fee),
        affectedTools: ["r-packages"],
      }),
      actions: [],
      projectAtPlan: context.projectRoot,
    })
  }
  const script = [
    "a <- commandArgs(trailingOnly=TRUE)",
    "lib <- a[1]",
    "pkgs <- a[-1]",
    "dir.create(lib, recursive=TRUE, showWarnings=FALSE)",
    "if (!dir.exists(lib)) stop('cannot create R library')",
    "n <- suppressWarnings(as.integer(parallel::detectCores(logical=FALSE)))",
    "if (is.na(n) || n < 1L) n <- 1L",
    "install.packages(pkgs, lib=lib, repos='https://cloud.r-project.org', dependencies=NA, Ncpus=max(1L, n - 1L))"
  ].join("; ")
  const args = ["--vanilla", "-e", script, rLibrary, ...installed.missing]
  const step = {
    id: "r-install",
    kind: "r",
    title: text("从 CRAN 安装缺失的 R 包", "Install missing R packages from CRAN"),
    detail: text(
      `使用 ${r.executable} 从官方 CRAN 源安装：${installed.missing.join("、")}。只写入 ${rLibrary}，不修改系统 R 库。`,
      `Uses ${r.executable} to install ${installed.missing.join(", ")} from the official CRAN mirror into ${rLibrary}; system R libraries are unchanged.`,
    ),
    command: `Rscript --vanilla -e "<CRAN 安装脚本>" ${shellPreviewArg(rLibrary)} ${installed.missing.join(" ")}`,
    packages: [...installed.missing],
    source: "https://cloud.r-project.org",
  }
  const warnings = [...insufficientSpaceWarning(space)]
  if (installed.presentCount > 0) {
    warnings.push(text(
      `${group.packages.length - installed.missing.length} 个包已在现有 R 库中找到，只安装缺失项。`,
      `${group.packages.length - installed.missing.length} package(s) are already available in R; only missing ones are installed.`,
    ))
  }
  return registerPlan({
    plan: basePlan({
      task: "r-packages",
      target: "default",
      title: text("安装 R 统计与绘图包", "Install R statistics and plotting packages"),
      summary: text(
        `将从 CRAN 官方源安装 ${installed.missing.length} 个缺失包到 ${rLibrary}。`,
        `Installs ${installed.missing.length} missing package(s) from the official CRAN mirror into ${rLibrary}.`,
      ),
      reason: text(
        `为了使用 R 统计建模与绘图（${group.summary.zh}），当前 R 库缺少 ${installed.missing.join("、")}，因此需要安装这些包。`,
        `To use R statistics and plotting (${group.summary.en}), the inspected R libraries are missing ${installed.missing.join(", ")}, so these packages need installing.`,
      ),
      scope: text(
        `只写入科研枢纽管理的 R 库 ${rLibrary}，并安装所列包及 R 解析的运行依赖；不修改系统、个人 R 库或项目文件。部分包可能依赖本机编译工具，缺失时安装可能失败。`,
        `Writes only into SciNexus's managed R library ${rLibrary} and installs the listed packages plus runtime dependencies resolved by R. System or personal R libraries and project files are unchanged. Some packages may need local compilation tools and can fail without them.`,
      ),
      sourceNote: text(
        "固定使用 CRAN 官方镜像 https://cloud.r-project.org；R 以 --vanilla 启动并清除用户配置环境变量，不读取 .Rprofile、预配置的 repos 镜像或额外来源。",
        "Uses the fixed official CRAN mirror https://cloud.r-project.org. R starts with --vanilla and user configuration environment variables cleared, so .Rprofile, preconfigured repos mirrors, and extra sources are not used.",
      ),
      status: "ready",
      steps: [step],
      packages: [...installed.missing],
      downloadsFrom: [{ label: "CRAN 官方镜像", url: "https://cloud.r-project.org" }],
      destination: rLibrary,
      space,
      warnings,
      affectedTools: ["r-packages"],
    }),
    actions: [
      {
        type: "spawn",
        file: r.executable,
        args,
        cwd: path.dirname(rLibrary),
        mkdirs: [rLibrary, path.dirname(rLibrary)],
        envStrip: ["R_PROFILE_USER", "R_ENVIRON_USER", "R_LIBS_USER", "R_LIBS_SITE"],
        setEnv: { R_LIBS: rLibrary, R_DEFAULT_PACKAGES: "datasets,utils,grDevices,graphics,stats,methods" },
      },
    ],
    projectAtPlan: context.projectRoot,
    customPaths: context.customPaths,
  })
}

export async function createPlan({
  payload = {},
  profile,
  project = "",
  settings = {},
  env = process.env,
} = {}) {
  const normalized = normalizeToolsSettings(settings?.tools)
  const task = typeof payload.task === "string" ? payload.task : "need"
  const projectRoot = typeof project === "string" && isAbsolutePath(project) ? path.resolve(project) : ""
  let need = null
  let target = normalizeTarget(payload.target || "default")
  if (task === "need") {
    const needId = typeof payload.needId === "string" ? payload.needId : ""
    need = NEEDS_BY_ID.get(needId)
    if (!need) throw new ToolInputError("NEED_INVALID", "未选择有效的科研需求。", "Select a valid research need.")
    if (!need.automated) {
      throw new ToolInputError(
        "NEED_MANUAL",
        "该需求包含需要手动安装的应用或插件，请按工具卡中的官方步骤操作。",
        "This need requires manual app/add-on installation; follow the official steps on the tool cards.",
      )
    }
  } else if (!["venv", "r-packages"].includes(task)) {
    throw new ToolInputError("TASK_INVALID", "不支持的安装任务。", "Unsupported installation task.")
  }
  const context = {
    customPaths: normalized.customPaths,
    env,
    projectRoot,
    settings: normalized,
  }
  if (task === "r-packages") {
    return createRPlan({ context, profile })
  }
  const resolvedTarget = resolveTarget({ profile, project: projectRoot, target })
  if (!resolvedTarget.ok) {
    const fee = text("免费（仅下载流量）", "Free (download data only)")
    const destination = task === "venv" ? "project/.venv" : "project/.venv"
    return registerPlan({
      plan: basePlan({
        task,
        needId: need?.id || null,
        target,
        title: text("需要先打开项目", "Open a project first"),
        summary: resolvedTarget.reason,
        status: "blocked",
        destination,
        space: spaceInfo(profile || ".", 0, fee),
        blocker: {
          code: "NO_PROJECT",
          title: text("尚未打开项目", "No project is open"),
          detail: resolvedTarget.reason,
        },
      }),
      actions: [],
      projectAtPlan: "",
    })
  }
  if (task === "venv") return createVenvPlan({ resolvedTarget, context })
  if (need.automated === "pytorch") {
    return createPytorchPlan({
      need,
      resolvedTarget,
      context,
      requestedVariant: typeof payload.torchVariant === "string" ? payload.torchVariant : normalized.torch,
    })
  }
  if (need.automated === "r-packages") return createRPlan({ context, profile })
  return createPythonGroupPlan({ need, resolvedTarget, context })
}

function appendLog(job, stream, rawLine) {
  const clean = String(rawLine)
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
    .trimEnd()
  if (!clean.trim()) return
  const line = `[${stream}] ${clean.slice(0, MAX_LOG_LINE_LENGTH)}`
  job.logs.push(line)
  if (job.logs.length > MAX_LOG_LINES) job.logs.splice(0, job.logs.length - MAX_LOG_LINES)
}

function spawnStep(action, job, ctx) {
  return new Promise((resolve) => {
    let child
    try {
      for (const dir of action.mkdirs || []) mkdirSync(dir, { recursive: true })
      if (action.cwd) mkdirSync(action.cwd, { recursive: true })
      const childEnv = cleanChildEnv(ctx.env, action.envStrip || [])
      Object.assign(childEnv, action.setEnv || {})
      child = spawn(action.file, action.args, {
        cwd: action.cwd && isDirectory(action.cwd) ? action.cwd : ctx.profileRoot,
        env: childEnv,
        windowsHide: true,
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
      })
    } catch (error) {
      resolve({ code: null, signal: null, error: String(error?.message || error) })
      return
    }
    activeProcess = { jobId: job.id, child, pid: child.pid }
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      if (activeProcess?.jobId === job.id) activeProcess = null
      resolve(value)
    }
    const attach = (stream, label) => {
      let pending = ""
      stream.setEncoding("utf8")
      stream.on("data", (chunk) => {
        pending += chunk
        const pieces = pending.split(/\r\n|\n|\r/)
        pending = pieces.pop() || ""
        for (const piece of pieces) appendLog(job, label, piece)
        if (pending.length > 8000) {
          appendLog(job, label, pending)
          pending = ""
        }
      })
      stream.on("end", () => {
        if (pending) appendLog(job, label, pending)
        pending = ""
      })
    }
    if (child.stdout) attach(child.stdout, "stdout")
    if (child.stderr) attach(child.stderr, "stderr")
    child.once("error", (error) => finish({ code: null, signal: null, error: String(error?.message || error) }))
    child.once("close", (code, signal) => finish({ code: typeof code === "number" ? code : null, signal: signal || null, error: null }))
  })
}

function killProcessTree(jobId) {
  const active = activeProcess && activeProcess.jobId === jobId ? activeProcess : null
  if (!active?.child) return
  if (IS_WINDOWS) {
    try {
      const killer = spawn("taskkill", ["/PID", String(active.pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      })
      killer.once("error", () => {
        try {
          active.child.kill()
        } catch {}
      })
      return
    } catch {}
  }
  try {
    active.child.kill("SIGTERM")
  } catch {}
}

async function runJob(record, job, ctx) {
  let unexpected = null
  try {
    for (let index = 0; index < record.actions.length; index++) {
      if (job.cancelRequested) break
      const action = record.actions[index]
      const step = job.steps[index]
      const stepState = step
      job.currentStep = index
      stepState.status = "running"
      stepState.startedAt = nowIso()
      const started = Date.now()
      let outcome = { code: 0, signal: null, error: null }
      if (action.type === "mkdir") {
        try {
          mkdirSync(action.path, { recursive: true })
        } catch (error) {
          outcome = { code: null, signal: null, error: String(error?.message || error) }
        }
      } else if (action.type === "spawn") {
        outcome = await spawnStep(action, job, ctx)
      } else {
        outcome = { code: null, signal: null, error: "unknown action" }
      }
      stepState.endedAt = nowIso()
      stepState.durationMs = Date.now() - started
      stepState.exitCode = outcome.code
      if (job.cancelRequested) {
        stepState.status = "cancelled"
        break
      }
      if (outcome.error || outcome.code !== 0) {
        stepState.status = "failed"
        job.error = {
          code: "STEP_FAILED",
          stepId: step.id,
          stepTitle: step.title,
          exitCode: outcome.code,
          message: outcome.error || `process exited with code ${outcome.code}`,
        }
        break
      }
      stepState.status = "succeeded"
    }
    if (job.cancelRequested) {
      job.status = "cancelled"
      job.error = null
    } else if (job.error) {
      job.status = "failed"
    } else {
      job.status = "succeeded"
    }
    job.endedAt = nowIso()
    if (job.status === "succeeded") {
      try {
        let latest = null
        try {
          latest = ctx.latestSettings ? ctx.latestSettings() : null
        } catch {}
        const effectiveTools = normalizeToolsSettings(latest?.tools || ctx.toolsSettings)
        const fresh = await detectAll({
          profile: ctx.profileRoot,
          project: record.projectAtPlan,
          toolsSettings: effectiveTools,
          customPaths: record.customPaths || effectiveTools.customPaths,
          env: ctx.env,
        })
        const affected = {}
        for (const toolId of record.plan.affectedTools || []) {
          const result = fresh.tools?.[toolId]
          if (!result) continue
          affected[toolId] = {
            status: result.status,
            version: result.version || null,
            missing: Array.isArray(result.missing) ? result.missing : [],
            presentCount: result.presentCount,
            packageCount: result.packageCount,
            torchVariant: result.torchVariant || null,
          }
        }
        job.recheck = {
          ok: true,
          scannedAt: fresh.scannedAt,
          tools: affected,
          summary: fresh.summary,
        }
      } catch (error) {
        job.recheck = { ok: false, error: String(error?.message || error) }
      }
    }
  } catch (error) {
    unexpected = error
    job.status = job.cancelRequested ? "cancelled" : "failed"
    job.error = job.error || { code: "EXECUTION_ERROR", message: String(error?.message || error) }
    job.endedAt = nowIso()
  } finally {
    if (activeJobId === job.id) activeJobId = null
    if (activeProcess?.jobId === job.id) activeProcess = null
    if (unexpected) appendLog(job, "host", String(unexpected?.message || unexpected))
    trimJobs()
  }
}

function snapshotJob(job) {
  if (!job) return null
  return {
    id: job.id,
    planId: job.planId,
    title: job.title,
    task: job.task,
    destination: job.destination,
    summary: job.summary,
    status: job.status,
    startedAt: job.startedAt,
    endedAt: job.endedAt,
    currentStep: job.currentStep,
    steps: job.steps.map((step) => ({ ...step })),
    logs: job.logs.slice(),
    error: job.error ? { ...job.error } : null,
    recheck: job.recheck ? JSON.parse(JSON.stringify(job.recheck)) : null,
    cancelling: Boolean(job.cancelRequested && job.status === "running"),
  }
}

export function hasInstallDisclosure(plan) {
  const localized = (value) =>
    Boolean(value && typeof value === "object" && typeof value.zh === "string" && value.zh.trim() && typeof value.en === "string" && value.en.trim())
  return Boolean(
    plan &&
    localized(plan.reason) &&
    localized(plan.scope) &&
    localized(plan.sourceNote) &&
    localized(plan.skipNote) &&
    localized(plan.space?.risk) &&
    localized(plan.space?.note) &&
    typeof plan.destination === "string" && plan.destination.trim(),
  )
}

export function startPlan({
  planId,
  confirmed,
  profile,
  project = "",
  settings = {},
  getSettings,
  env = process.env,
} = {}) {
  if (confirmed !== true) {
    throw new ToolInputError(
      "CONFIRM_REQUIRED",
      "需要用户明确勾选确认后才能运行安装。",
      "Explicit user confirmation is required before installation can run.",
    )
  }
  if (typeof planId !== "string" || !planId) {
    throw new ToolInputError("PLAN_REQUIRED", "缺少安装计划编号。", "Missing installation plan id.")
  }
  prunePlans()
  const record = plans.get(planId)
  if (!record) {
    throw new ToolInputError(
      "PLAN_EXPIRED",
      "安装计划不存在或已过期，请重新生成并确认。",
      "The installation plan is missing or expired; prepare and confirm a new one.",
    )
  }
  if (record.plan.status !== "ready" || !record.actions.length) {
    plans.delete(planId)
    throw new ToolInputError("PLAN_NOT_READY", "该计划无需执行或尚未就绪。", "This plan is not ready to execute.")
  }
  if (!hasInstallDisclosure(record.plan)) {
    plans.delete(planId)
    throw new ToolInputError(
      "PLAN_INCOMPLETE",
      "安装计划缺少执行前的缘由、来源、范围或空间说明；未运行任何命令，请重新预览并确认。",
      "The installation plan is missing its pre-install reason, source, scope, or space disclosure. No command was run; preview and confirm a new plan.",
    )
  }
  if (activeJobId) {
    const running = jobs.get(activeJobId)
    if (running && running.status === "running") {
      throw new ToolInputError(
        "JOB_BUSY",
        "已有安装任务正在运行，请等待完成或先取消它。",
        "Another installation is already running; wait for it or cancel it first.",
      )
    }
    activeJobId = null
  }
  record.used = true
  plans.delete(planId)
  const job = {
    id: randomUUID(),
    planId: record.plan.id,
    title: record.plan.title,
    task: record.plan.task,
    destination: record.plan.destination,
    summary: record.plan.summary,
    status: "running",
    startedAt: nowIso(),
    endedAt: null,
    currentStep: -1,
    steps: record.plan.steps.map((step) => ({
      id: step.id,
      kind: step.kind,
      title: step.title,
      detail: step.detail,
      command: step.command,
      status: "pending",
      startedAt: null,
      endedAt: null,
      durationMs: null,
      exitCode: null,
    })),
    logs: [],
    error: null,
    recheck: null,
    cancelRequested: false,
  }
  jobs.set(job.id, job)
  activeJobId = job.id
  trimJobs()
  const ctx = {
    profileRoot: path.resolve(profile),
    toolsSettings: normalizeToolsSettings(settings?.tools),
    latestSettings: typeof getSettings === "function" ? getSettings : null,
    env,
  }
  void runJob(record, job, ctx)
  return snapshotJob(job)
}

export function getJob(jobId) {
  const job = typeof jobId === "string" ? jobs.get(jobId) : null
  if (!job) throw new ToolInputError("JOB_NOT_FOUND", "找不到该安装任务。", "Installation job was not found.")
  return snapshotJob(job)
}

export function cancelJob(jobId) {
  const job = typeof jobId === "string" ? jobs.get(jobId) : null
  if (!job) throw new ToolInputError("JOB_NOT_FOUND", "找不到该安装任务。", "Installation job was not found.")
  if (job.status !== "running") return snapshotJob(job)
  job.cancelRequested = true
  killProcessTree(job.id)
  return snapshotJob(job)
}

export function recentJobs() {
  const active = activeJobId ? snapshotJob(jobs.get(activeJobId)) : null
  const completed = [...jobs.values()]
    .filter((job) => job.status !== "running")
    .sort((left, right) => Date.parse(right.endedAt || right.startedAt) - Date.parse(left.endedAt || left.startedAt))
  return {
    activeJob: active,
    lastJob: completed.length ? snapshotJob(completed[0]) : null,
  }
}

export function hasActiveJob() {
  const job = activeJobId ? jobs.get(activeJobId) : null
  return Boolean(job && job.status === "running")
}

export function clearInstallState() {
  plans.clear()
  jobs.clear()
  activeJobId = null
  activeProcess = null
}
