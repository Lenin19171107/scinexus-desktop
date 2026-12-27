import path from "node:path"
import { normalizeRelativePath } from "../center/research-store.mjs"

const GROUPS_KEY = "results_groups"
const SIDECAR_TIMEOUT_MS = 2000
const MAX_GROUP_LENGTH = 80
const MAX_ITEM_COUNT = 2000
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/
const ROLE_PRIORITY = Object.freeze({
  output: 5,
  script: 4,
  input: 3,
  log: 2,
  source: 1,
})
const STATUS_PRIORITY = Object.freeze({
  missing: 5,
  changed: 4,
  unavailable: 3,
  unverified: 2,
  verified: 1,
})
const ALLOWED_STATUSES = new Set(Object.keys(STATUS_PRIORITY))
const ALLOWED_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"])
const ARTIFACT_ID_PATTERN = /^art_[A-Za-z0-9_-]+$/

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function isZh(ctx) {
  if (typeof ctx?.zh === "boolean") return ctx.zh
  try {
    return ctx?.settings?.()?.language !== "en"
  } catch {
    return true
  }
}

function say(zh, zhText, enText) {
  return zh ? zhText : enText
}

function safeString(value) {
  return typeof value === "string" ? value.trim() : ""
}

function shortHash(value) {
  const clean = safeString(value)
  return clean ? clean.slice(0, 8) : ""
}

function formatTimestamp(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return new Date(value).toISOString()
  }
  if (typeof value === "string" && value.trim()) return value.trim()
  return ""
}

function parseLoopbackOrigin(address) {
  if (typeof address !== "string" || !address.trim()) return null
  try {
    const parsed = new URL(address.trim())
    if (parsed.protocol !== "http:") return null
    if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) return null
    if (parsed.username || parsed.password) return null
    return parsed.origin
  } catch {
    return null
  }
}

function normalizeGroupName(value, zh) {
  if (value === undefined || value === null) return ""
  if (typeof value !== "string") {
    throw new Error(say(zh, "逻辑分组名称必须是文本。", "Group name must be a string."))
  }
  const trimmed = value.trim()
  if (!trimmed) return ""
  if (trimmed.length > MAX_GROUP_LENGTH) {
    throw new Error(
      say(
        zh,
        `逻辑分组名称不能超过 ${MAX_GROUP_LENGTH} 个字符。`,
        `Group name must be at most ${MAX_GROUP_LENGTH} characters.`,
      ),
    )
  }
  if (CONTROL_CHAR_PATTERN.test(trimmed)) {
    throw new Error(
      say(zh, "逻辑分组名称不能包含控制字符。", "Group name cannot contain control characters."),
    )
  }
  return trimmed
}

function sanitizeRelativeInput(value, zh) {
  try {
    return normalizeRelativePath(value)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(message || say(zh, "文件路径无效。", "Invalid relative file path."))
  }
}

function isAbsoluteAnyPlatform(value) {
  return (
    /^[A-Za-z]:[\\/]/.test(value) ||
    value.startsWith("/") ||
    value.startsWith("\\\\") ||
    path.posix.isAbsolute(value) ||
    path.win32.isAbsolute(value)
  )
}

function toProjectRelative(rawPath, root) {
  if (typeof rawPath !== "string" || !rawPath.trim()) return null
  const trimmed = rawPath.trim()
  if (!isAbsoluteAnyPlatform(trimmed)) {
    try {
      return normalizeRelativePath(trimmed)
    } catch {
      return null
    }
  }
  if (typeof root !== "string" || !root.trim()) return null
  const isWinPath = /^[A-Za-z]:[\\/]/.test(root) || /^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.startsWith("\\\\")
  const pathImpl = isWinPath ? path.win32 : path.posix
  const normalizedRoot = pathImpl.resolve(root)
  const normalizedTarget = pathImpl.resolve(trimmed)
  const rootCompare = isWinPath ? normalizedRoot.toLowerCase() : normalizedRoot
  const targetCompare = isWinPath ? normalizedTarget.toLowerCase() : normalizedTarget
  if (targetCompare === rootCompare) return null
  const rel = pathImpl.relative(normalizedRoot, normalizedTarget)
  if (!rel || rel === ".." || rel.startsWith(`..${pathImpl.sep}`) || pathImpl.isAbsolute(rel)) {
    return null
  }
  try {
    return normalizeRelativePath(rel)
  } catch {
    return null
  }
}

async function readSavedGroups(ctx) {
  const raw = await ctx.read(GROUPS_KEY, { version: 1, groups: {} })
  if (!isObject(raw) || !isObject(raw.groups)) return {}
  const clean = {}
  for (const [key, value] of Object.entries(raw.groups)) {
    if (typeof value !== "string") continue
    const trimmed = value.trim()
    if (!trimmed || trimmed.length > MAX_GROUP_LENGTH || CONTROL_CHAR_PATTERN.test(trimmed)) continue
    try {
      clean[normalizeRelativePath(key)] = trimmed
    } catch {
      // ignore corrupted legacy keys without touching disk
    }
  }
  return clean
}

async function fetchSidecarJson(origin, route, root, timeoutMs = SIDECAR_TIMEOUT_MS) {
  const url = `${origin}${route}`
  const headers = {
    Accept: "application/json",
  }
  if (typeof root === "string" && root.trim()) {
    headers["x-openscience-directory"] = encodeURIComponent(root)
  }
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "error",
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) {
      return { ok: false, kind: "http", status: response.status }
    }
    const text = await response.text()
    try {
      const data = JSON.parse(text)
      return { ok: true, status: response.status, data }
    } catch {
      return { ok: false, kind: "parse", status: response.status }
    }
  } catch (error) {
    const name = error instanceof Error ? error.name : ""
    if (name === "TimeoutError" || name === "AbortError") {
      return { ok: false, kind: "timeout", status: 0 }
    }
    return { ok: false, kind: "network", status: 0 }
  }
}

function describeFetchFailure(result, label, zh) {
  if (result.kind === "timeout") {
    return say(
      zh,
      `${label}请求超时，已退回本地文件与账本模式。`,
      `${label} timed out; fell back to local ledger/file mode.`,
    )
  }
  if (result.kind === "http") {
    return say(
      zh,
      `${label}不可用（HTTP ${result.status}）。`,
      `${label} unavailable (HTTP ${result.status}).`,
    )
  }
  if (result.kind === "parse") {
    return say(
      zh,
      `${label}返回内容无法解析。`,
      `${label} returned an invalid JSON payload.`,
    )
  }
  return say(
    zh,
    `${label}连接失败，已退回本地文件与账本模式。`,
    `${label} is unreachable; fell back to local ledger/file mode.`,
  )
}

function pickHigherRole(current, candidate) {
  if (!candidate) return current
  if (!current) return candidate
  const curRank = ROLE_PRIORITY[current] ?? 0
  const nextRank = ROLE_PRIORITY[candidate] ?? 0
  return nextRank > curRank ? candidate : current
}

function pickWorseStatus(current, candidate) {
  const next = ALLOWED_STATUSES.has(candidate) ? candidate : "unverified"
  if (!current) return next
  return (STATUS_PRIORITY[next] ?? 0) > (STATUS_PRIORITY[current] ?? 0) ? next : current
}

function formatSourceLabel(sources, zh) {
  const list = []
  if (sources.has("flows")) list.push(say(zh, "本地工作流", "Local workflow"))
  if (sources.has("ledger")) list.push(say(zh, "账本", "Ledger"))
  if (sources.has("store")) list.push(say(zh, "版本库", "Store"))
  if (sources.has("discovered")) list.push(say(zh, "成果发现", "Discovered"))
  if (sources.has("provenance")) list.push(say(zh, "溯源", "Provenance"))
  return list.join(" · ")
}

function formatRunLabel(run) {
  if (!run) return ""
  const label = safeString(run.label)
  const id = safeString(run.id)
  if (label && id) return `${label} (${shortHash(id)})`
  return label || id
}

function createEntry(relPath) {
  return {
    path: relPath,
    title: "",
    role: "",
    kind: "",
    storeVersion: "",
    ledgerDigest: "",
    provenanceHash: "",
    run: "",
    runGroup: "",
    executionId: "",
    quality: "",
    status: "",
    claimIds: new Set(),
    withdrawnClaimIds: new Set(),
    sources: new Set(),
    locators: new Set(),
    storeArtifact: null,
    discovered: null,
    provenanceNodes: [],
    provenanceRuns: [],
  }
}

function ensureEntry(map, relPath) {
  let entry = map.get(relPath)
  if (!entry) {
    entry = createEntry(relPath)
    map.set(relPath, entry)
  }
  return entry
}

function indexProvenance(graph, root, map, skippedCounter) {
  if (!isObject(graph)) return
  const nodes = Array.isArray(graph.nodes) ? graph.nodes : []
  const edges = Array.isArray(graph.edges) ? graph.edges : []
  const runsById = new Map()
  const artifactPathsByNodeId = new Map()

  for (const node of nodes) {
    if (!isObject(node) || typeof node.id !== "string") continue
    if (node.kind === "run") {
      runsById.set(node.id, node)
    } else if (node.kind === "artifact" && typeof node.path === "string" && node.path.trim()) {
      const rel = toProjectRelative(node.path, root)
      if (!rel) {
        skippedCounter.count += 1
        continue
      }
      artifactPathsByNodeId.set(node.id, rel)
      const entry = ensureEntry(map, rel)
      entry.sources.add("provenance")
      if (!entry.title && safeString(node.label)) entry.title = safeString(node.label)
      if (!entry.kind && safeString(node.artifactType)) entry.kind = safeString(node.artifactType)
      if (!entry.provenanceHash && safeString(node.contentHash)) entry.provenanceHash = safeString(node.contentHash)
      entry.provenanceNodes.push(node)
    }
  }

  const attachRun = (rel, run) => {
    const entry = ensureEntry(map, rel)
    entry.sources.add("provenance")
    if (!entry.provenanceRuns.some((item) => item.id === run.id)) {
      entry.provenanceRuns.push(run)
    }
  }

  for (const edge of edges) {
    if (!isObject(edge) || edge.relation !== "produced") continue
    const run = runsById.get(edge.from)
    const rel = artifactPathsByNodeId.get(edge.to)
    if (run && rel) attachRun(rel, run)
  }

  for (const run of runsById.values()) {
    const outputs = run.provenance?.outputs?.items
    if (!Array.isArray(outputs)) continue
    for (const output of outputs) {
      if (!isObject(output)) continue
      const raw = typeof output.path === "string" ? output.path : output.path?.value
      if (typeof raw !== "string") continue
      const rel = toProjectRelative(raw, root)
      if (rel) attachRun(rel, run)
    }
  }
}

function latestRun(runs) {
  if (!runs.length) return null
  return [...runs].sort((left, right) => {
    const a = safeString(right.recordedAt)
    const b = safeString(left.recordedAt)
    return a.localeCompare(b)
  })[0]
}

function formatVersion(entry) {
  if (entry.storeVersion) return entry.storeVersion
  if (entry.provenanceHash) return `sha256:${shortHash(entry.provenanceHash)}`
  if (entry.ledgerDigest) return `sha256:${shortHash(entry.ledgerDigest)}`
  return ""
}

function collectStateEvidences(state, map, root) {
  const claims = Array.isArray(state?.claims) ? state.claims : []
  for (const claim of claims) {
    if (!isObject(claim) || typeof claim.id !== "string") continue
    const withdrawn = Boolean(claim.withdrawn)
    const files = Array.isArray(claim.files) ? claim.files : []
    for (const ev of files) {
      if (!isObject(ev)) continue
      const rel = toProjectRelative(ev.path, root)
      if (!rel) continue
      const entry = ensureEntry(map, rel)
      if (withdrawn) {
        entry.withdrawnClaimIds.add(claim.id)
        continue
      }
      entry.sources.add("ledger")
      entry.claimIds.add(claim.id)
      entry.role = pickHigherRole(entry.role, safeString(ev.role))
      entry.status = pickWorseStatus(entry.status, safeString(ev.status))
      if (!entry.ledgerDigest && safeString(ev.digest)) entry.ledgerDigest = safeString(ev.digest)
      if (safeString(ev.locator)) entry.locators.add(safeString(ev.locator))
    }
  }
}

function collectSidecarArtifacts(artifactList, map, root, skippedCounter) {
  if (!Array.isArray(artifactList)) return
  for (const item of artifactList) {
    if (!isObject(item)) continue
    const rel = toProjectRelative(item.path, root)
    if (!rel) {
      skippedCounter.count += 1
      continue
    }
    const entry = ensureEntry(map, rel)
    entry.sources.add("discovered")
    entry.discovered = item
    if (!entry.title && safeString(item.name)) entry.title = safeString(item.name)
    if (!entry.kind && safeString(item.kind)) entry.kind = safeString(item.kind)
  }
}

function collectArtifactStore(storeList, map, root, skippedCounter) {
  if (!Array.isArray(storeList)) return
  for (const artifact of storeList) {
    if (!isObject(artifact)) continue
    const current = isObject(artifact.current) ? artifact.current : null
    const rel = toProjectRelative(current?.sourcePath, root)
    if (!rel) {
      skippedCounter.count += 1
      continue
    }
    const entry = ensureEntry(map, rel)
    entry.sources.add("store")
    entry.storeArtifact = artifact
    if (safeString(artifact.title)) entry.title = safeString(artifact.title)
    if (!entry.kind && safeString(artifact.kind)) entry.kind = safeString(artifact.kind)
    if (current) {
      const verNum = Number.isInteger(current.version) && current.version > 0 ? `v${current.version}` : safeString(current.id)
      const digest = shortHash(current.sha256)
      entry.storeVersion = digest ? `${verNum} (${digest})` : verNum
      if (safeString(current.captureQuality)) entry.quality = safeString(current.captureQuality)
      if (safeString(current.executionID)) entry.executionId = safeString(current.executionID)
    }
  }
}

async function flowOutputs(ctx, gaps, zh) {
  const records = new Map()
  try {
    const {listRuns} = await import("./flows.mjs")
    for (const run of await listRuns(ctx)) {
      if (run.status !== "completed") continue
      for (const output of run.outputs) {
        const relative = toProjectRelative(output, ctx.root)
        if (relative && !records.has(relative)) records.set(relative, run)
      }
    }
  } catch {
    gaps.push(say(zh, "未能读取本地工作流收据。", "Could not read the local workflow receipts."))
  }
  await ctx.assertCurrent?.()
  return records
}

async function handleList(ctx) {
  const zh = isZh(ctx)
  const gaps = []
  const skippedCounter = { count: 0 }
  const map = new Map()
  await ctx.assertCurrent?.()

  const [state, savedGroups] = await Promise.all([ctx.snapshot(), readSavedGroups(ctx)])
  const root = ctx.root
  collectStateEvidences(state, map, root)
  for (const [relative, run] of await flowOutputs(ctx, gaps, zh)) {
    const entry = ensureEntry(map, relative)
    entry.sources.add("flows")
    entry.role ||= "output"
    entry.executionId = run.id
    entry.workflow = run.title + " · " + run.id
  }

  const origin = parseLoopbackOrigin(ctx.address)
  if (ctx.boundSince) {
    gaps.push(say(zh, "目录已重新绑定，仅展示本账本的关联文件，不自动纳入旧目录的服务记录。",
      "Folder rebound. Only ledger references are shown; server history from the previous folder is excluded."))
  } else if (!origin) {
    gaps.push(
      say(
        zh,
        "未配置有效的本机回环服务地址，已退回账本与本地分组模式。",
        "No valid loopback sidecar address configured; showing ledger and local groups only.",
      ),
    )
  } else {
    const [discoveredRes, storeRes, provRes] = await Promise.all([
      fetchSidecarJson(origin, "/file/artifacts", root),
      fetchSidecarJson(origin, "/file/artifact-store?state=active", root),
      fetchSidecarJson(origin, "/provenance", root),
    ])
    await ctx.assertCurrent?.()
    if (discoveredRes.ok) {
      collectSidecarArtifacts(discoveredRes.data, map, root, skippedCounter)
    } else {
      gaps.push(describeFetchFailure(discoveredRes, say(zh, "上游成果列表", "Upstream artifacts"), zh))
    }
    if (storeRes.ok) {
      collectArtifactStore(storeRes.data, map, root, skippedCounter)
    } else {
      gaps.push(describeFetchFailure(storeRes, say(zh, "不可变版本库", "Artifact store"), zh))
    }
    if (provRes.ok) {
      indexProvenance(provRes.data, root, map, skippedCounter)
    } else {
      gaps.push(describeFetchFailure(provRes, say(zh, "来源与溯源图", "Provenance graph"), zh))
    }
  }

  if (skippedCounter.count > 0) {
    gaps.push(
      say(
        zh,
        `已忽略 ${skippedCounter.count} 条超出当前项目范围或路径无效的上游记录。`,
        `Skipped ${skippedCounter.count} upstream entries outside the project or with invalid paths.`,
      ),
    )
  }

  const allItems = []
  const groupSet = new Set()
  for (const entry of map.values()) {
    if (entry.claimIds.size === 0 && entry.sources.size === 0) continue
    const latest = latestRun(entry.provenanceRuns)
    const runLabel = formatRunLabel(latest) || entry.executionId
    const autoRunGroup = latest?.id ? `run:${shortHash(latest.id)}` : entry.executionId ? `run:${shortHash(entry.executionId)}` : ""
    const customGroup = savedGroups[entry.path] ?? ""
    const group = customGroup || entry.workflow || autoRunGroup
    if (group) groupSet.add(group)

    const quality = entry.quality || (entry.ledgerDigest ? "unknown" : "unverified")
    const status = entry.status || "unverified"
    const role = entry.role || entry.kind || ""
    const title = entry.title || path.posix.basename(entry.path)
    const version = formatVersion(entry)
    const source = formatSourceLabel(entry.sources, zh)
    const claimIds = [...entry.claimIds].sort()

    allItems.push({
      path: entry.path,
      title: String(title),
      role: String(role),
      group: String(group),
      version: String(version),
      run: String(runLabel),
      source: String(source),
      quality: String(quality),
      status: String(status),
      claimIds,
    })
  }

  allItems.sort((left, right) => {
    const groupCmp = left.group.localeCompare(right.group)
    if (groupCmp !== 0) return groupCmp
    return left.path.localeCompare(right.path)
  })

  const items = allItems.slice(0, MAX_ITEM_COUNT)
  if (allItems.length > MAX_ITEM_COUNT) {
    gaps.push(
      say(
        zh,
        `成果数量超过 ${MAX_ITEM_COUNT}，已截断显示前 ${MAX_ITEM_COUNT} 项。`,
        `More than ${MAX_ITEM_COUNT} items found; showing the first ${MAX_ITEM_COUNT}.`,
      ),
    )
  }
  if (items.length === 0) {
    gaps.push(
      say(
        zh,
        "当前项目尚未登记结论证据，也未发现已捕获的上游成果。",
        "No linked ledger evidence or captured upstream artifacts were found in this project.",
      ),
    )
  } else if (origin && !items.some((item) => item.run)) {
    gaps.push(
      say(
        zh,
        "当前未捕获到成果对应的运行记录。",
        "No execution run records were captured for these results.",
      ),
    )
  }

  return {
    items,
    gaps,
    groups: [...groupSet].sort(),
  }
}

async function handleGroup(payload, ctx) {
  const zh = isZh(ctx)
  if (!isObject(payload)) {
    throw new Error(say(zh, "参数无效：缺少分组请求。", "Invalid payload: grouping request is required."))
  }
  const relPath = sanitizeRelativeInput(payload.path, zh)
  const groupName = normalizeGroupName(payload.group, zh)
  await ctx.assertCurrent?.()
  const groups = await readSavedGroups(ctx)
  if (groupName) {
    groups[relPath] = groupName
  } else {
    delete groups[relPath]
  }
  await ctx.assertCurrent?.()
  await ctx.write(GROUPS_KEY, { version: 1, groups })
  return true
}

async function probeSingleFile(relPath, ctx, zh) {
  if (typeof ctx.file !== "function") {
    return { state: "unknown", line: say(zh, "磁盘状态：未校验（无单文件校验器）。", "Disk state: unverified (no file checker).") }
  }
  try {
    await ctx.file(relPath)
    return { state: "exists", line: say(zh, "磁盘状态：项目内存在该普通文件（未重算全文哈希）。", "Disk state: regular file exists inside project (bytes not re-hashed).") }
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : ""
    if (code === "ENOENT") {
      return { state: "missing", line: say(zh, "磁盘状态：当前项目路径下缺失该文件。", "Disk state: file is missing at the project path.") }
    }
    if (code === "EACCES" || code === "EPERM") {
      return { state: "unavailable", line: say(zh, "磁盘状态：无权限读取该文件。", "Disk state: permission denied while checking file.") }
    }
    return { state: "unavailable", line: say(zh, "磁盘状态：无法确认（非普通文件或路径受限）。", "Disk state: unavailable (not a regular file or restricted path).") }
  }
}

async function handleDetail(payload, ctx) {
  const zh = isZh(ctx)
  if (!isObject(payload)) {
    throw new Error(say(zh, "参数无效：缺少文件路径。", "Invalid payload: file path is required."))
  }
  const relPath = sanitizeRelativeInput(payload.path, zh)
  await ctx.assertCurrent?.()

  const [state, savedGroups, diskStatus] = await Promise.all([
    ctx.snapshot(),
    readSavedGroups(ctx),
    probeSingleFile(relPath, ctx, zh),
  ])
  const root = ctx.root
  const lines = []
  const gaps = []

  lines.push(say(zh, `路径：${relPath}`, `Path: ${relPath}`))
  if (savedGroups[relPath]) {
    lines.push(say(zh, `逻辑分组：${savedGroups[relPath]}（仅索引，未移动原件）`, `Logical group: ${savedGroups[relPath]} (index only; file not moved)`))
  }
  lines.push(diskStatus.line)
  const workflow = (await flowOutputs(ctx, gaps, zh)).get(relPath)
  if (workflow) {
    lines.push(say(zh, "完成收据：" + workflow.title, "Completed run: " + workflow.title) + " · " + workflow.id)
    lines.push(say(zh, "输入：" , "Input: ") + workflow.inputs.join(", "))
  }
  if (diskStatus.state === "missing") {
    gaps.push(say(zh, "文件已缺失；保留历史基线，未自动清除。", "File is missing; historical baseline is retained."))
  } else if (diskStatus.state === "unavailable") {
    gaps.push(say(zh, "当前无法读取该文件状态。", "File state is currently unavailable."))
  }

  const claims = Array.isArray(state?.claims) ? state.claims : []
  const activeRefs = []
  const withdrawnRefs = []
  for (const claim of claims) {
    if (!isObject(claim) || !Array.isArray(claim.files)) continue
    for (const ev of claim.files) {
      if (!isObject(ev)) continue
      const evRel = toProjectRelative(ev.path, root)
      if (evRel !== relPath) continue
      const record = { claim, ev }
      if (claim.withdrawn) withdrawnRefs.push(record)
      else activeRefs.push(record)
    }
  }

  if (activeRefs.length === 0 && withdrawnRefs.length === 0) {
    lines.push(say(zh, "账本关联：尚未被任何结论引用。", "Ledger links: not referenced by any claim."))
  } else {
    for (const { claim, ev } of activeRefs) {
      const status = safeString(ev.status) || "unverified"
      const role = safeString(ev.role) || "unknown"
      const digestText = safeString(ev.digest) ? `sha256:${shortHash(ev.digest)}` : say(zh, "未记录摘要", "no digest")
      const locator = safeString(ev.locator)
      lines.push(
        say(
          zh,
          `关联结论：${claim.id}（r${claim.revision ?? 1}）· 角色=${role} · 状态=${status} · 基线=${digestText}${locator ? ` · 定位=${locator}` : ""}`,
          `Linked claim: ${claim.id} (r${claim.revision ?? 1}) · role=${role} · status=${status} · baseline=${digestText}${locator ? ` · locator=${locator}` : ""}`,
        ),
      )
    }
    if (withdrawnRefs.length > 0) {
      lines.push(
        say(
          zh,
          `历史已撤回结论引用：${withdrawnRefs.map((r) => r.claim.id).join(", ")}`,
          `Withdrawn historical claim references: ${withdrawnRefs.map((r) => r.claim.id).join(", ")}`,
        ),
      )
    }
  }

  const origin = parseLoopbackOrigin(ctx.address)
  if (ctx.boundSince) {
    gaps.push(say(zh, "目录重新绑定后，未沿用旧路径的服务历史。", "Server history for the old path is not inherited."))
    return {lines, gaps}
  }
  if (!origin) {
    gaps.push(
      say(
        zh,
        "未配置有效的本机回环服务地址，未能读取上游版本与溯源详情。",
        "No valid loopback sidecar address configured; skipped upstream version and provenance lookup.",
      ),
    )
    return { lines, gaps }
  }

  const encodedPath = encodeURIComponent(relPath)
  const [storeRes, lineageRes, gitRes] = await Promise.all([
    fetchSidecarJson(origin, "/file/artifact-store?state=active", root),
    fetchSidecarJson(origin, `/file/lineage?path=${encodedPath}`, root),
    fetchSidecarJson(origin, `/file/provenance?path=${encodedPath}`, root),
  ])
  await ctx.assertCurrent?.()

  let matchedArtifact = null
  if (storeRes.ok && Array.isArray(storeRes.data)) {
    matchedArtifact = storeRes.data.find(
      (item) => isObject(item) && isObject(item.current) && toProjectRelative(item.current.sourcePath, root) === relPath,
    )
  } else if (!storeRes.ok) {
    gaps.push(describeFetchFailure(storeRes, say(zh, "不可变版本库", "Artifact store"), zh))
  }

  if (matchedArtifact && typeof matchedArtifact.id === "string" && ARTIFACT_ID_PATTERN.test(matchedArtifact.id)) {
    const detailRes = await fetchSidecarJson(origin, `/file/artifact-store/${matchedArtifact.id}`, root)
    await ctx.assertCurrent?.()
    if (detailRes.ok && isObject(detailRes.data)) {
      const detail = detailRes.data
      const versions = Array.isArray(detail.versions) ? detail.versions : []
      lines.push(
        say(
          zh,
          `不可变版本库：${detail.id} · 共 ${versions.length || detail.versionCount || 1} 个版本 · 捕获质量=${detail.current?.captureQuality ?? "unknown"}`,
          `Artifact store: ${detail.id} · ${versions.length || detail.versionCount || 1} version(s) · capture=${detail.current?.captureQuality ?? "unknown"}`,
        ),
      )
      for (const ver of versions.slice(0, 10)) {
        if (!isObject(ver)) continue
        const at = formatTimestamp(ver.createdAt)
        lines.push(
          say(
            zh,
            `版本 v${ver.version ?? "?"}：${ver.id ?? ""} · sha256:${shortHash(ver.sha256)} · 会话=${ver.sessionID ?? "未返回"}${at ? ` · ${at}` : ""}`,
            `Version v${ver.version ?? "?"}: ${ver.id ?? ""} · sha256:${shortHash(ver.sha256)} · session=${ver.sessionID ?? "not returned"}${at ? ` · ${at}` : ""}`,
          ),
        )
      }
      if (isObject(detail.execution)) {
        const exec = detail.execution
        lines.push(
          say(
            zh,
            `最近固化执行：${exec.id ?? ""} · 状态=${exec.status ?? "unknown"} · 质量=${exec.captureQuality ?? "unknown"}${exec.model ? ` · 模型=${exec.model}` : ""}`,
            `Captured execution: ${exec.id ?? ""} · status=${exec.status ?? "unknown"} · capture=${exec.captureQuality ?? "unknown"}${exec.model ? ` · model=${exec.model}` : ""}`,
          ),
        )
      }
    } else if (!detailRes.ok) {
      gaps.push(describeFetchFailure(detailRes, say(zh, "版本详情", "Artifact version detail"), zh))
    }
  } else if (storeRes.ok) {
    gaps.push(
      say(
        zh,
        "该文件尚未存入上游不可变版本库。",
        "This file has not been saved to the upstream immutable artifact store.",
      ),
    )
  }

  if (lineageRes.ok && isObject(lineageRes.data)) {
    const runs = Array.isArray(lineageRes.data.runs) ? lineageRes.data.runs : []
    const messages = Array.isArray(lineageRes.data.messages) ? lineageRes.data.messages : []
    if (runs.length === 0) {
      gaps.push(say(zh, "未捕获到生成该文件的运行记录。", "No execution runs were captured for this file."))
    } else {
      for (const run of runs.slice(0, 10)) {
        if (!isObject(run)) continue
        const at = formatTimestamp(run.recordedAt)
        lines.push(
          say(
            zh,
            `运行来源：${run.label || run.id} · 工具=${run.tool ?? "unknown"} · 状态=${run.status ?? "未返回"}${run.sessionID ? ` · 会话=${run.sessionID}` : ""}${at ? ` · ${at}` : ""}`,
            `Run provenance: ${run.label || run.id} · tool=${run.tool ?? "unknown"} · status=${run.status ?? "not returned"}${run.sessionID ? ` · session=${run.sessionID}` : ""}${at ? ` · ${at}` : ""}`,
          ),
        )
      }
    }
    if (messages.length > 0) {
      const summary = messages
        .slice(0, 5)
        .filter((msg) => isObject(msg) && msg.sessionID && msg.messageID)
        .map((msg) => `${msg.sessionID}/${msg.messageID}`)
        .join(", ")
      if (summary) {
        lines.push(say(zh, `关联消息：${summary}`, `Linked messages: ${summary}`))
      }
    }
  } else if (!lineageRes.ok) {
    gaps.push(describeFetchFailure(lineageRes, say(zh, "溯源链路", "Artifact lineage"), zh))
  }

  if (gitRes.ok && isObject(gitRes.data)) {
    const git = gitRes.data
    const commitSha = safeString(git.commit?.sha)
    lines.push(
      say(
        zh,
        `Git 状态：${git.status ?? "local"}${git.branch ? ` · 分支=${git.branch}` : ""}${commitSha ? ` · 提交=${shortHash(commitSha)}` : ""}`,
        `Git status: ${git.status ?? "local"}${git.branch ? ` · branch=${git.branch}` : ""}${commitSha ? ` · commit=${shortHash(commitSha)}` : ""}`,
      ),
    )
  } else if (!gitRes.ok) {
    gaps.push(describeFetchFailure(gitRes, say(zh, "Git 来源", "Git provenance"), zh))
  }

  return { lines, gaps }
}

export async function handle(action, payload, ctx) {
  const zh = isZh(ctx)
  if (!ctx || typeof ctx.snapshot !== "function" || typeof ctx.read !== "function" || typeof ctx.write !== "function") {
    throw new Error(say(zh, "运行上下文不完整。", "Runtime context is incomplete."))
  }
  if (action === "results.list") return handleList(ctx)
  if (action === "results.group") return handleGroup(payload, ctx)
  if (action === "results.detail") return handleDetail(payload, ctx)
  throw new Error(say(zh, `不支持的操作：${String(action)}`, `Unsupported action: ${String(action)}`))
}
