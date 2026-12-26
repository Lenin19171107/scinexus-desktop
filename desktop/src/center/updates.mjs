import { readFileSync } from "node:fs"

export const APP_VERSION = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version
export const RUNTIME_VERSION = "2.0.156"
export const DEFAULT_UPDATES = Object.freeze({
  owner: "",
  repo: "",
  checkOnStartup: true,
})

function readBrandConfig() {
  let source = {}
  try {
    const parsed = JSON.parse(readFileSync(new URL("../../brand.json", import.meta.url), "utf8"))
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) source = parsed
  } catch {
    source = {}
  }
  const text = (value) => (typeof value === "string" ? value.trim() : "")
  const name = text(source.name).replace(/[^A-Za-z0-9._-]/g, "") || "SciNexus"
  const chineseName = text(source.chineseName) || "科研枢纽"
  return Object.freeze({
    name,
    chineseName,
    displayName: `${name} ${chineseName}`,
    published: source.published === true,
    owner: text(source.owner),
    repository: text(source.repository),
  })
}

export const BRAND = readBrandConfig()

const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/
const VERSION_PATTERN = /^v?(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/
const INSTALLED_VERSION_PATTERN = /^v?(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-([0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*))?$/
const REQUEST_TIMEOUT = 15000
const MAX_RELEASE_NOTES = 12000
const MAX_RELEASE_NAME = 200

let cachedResult = null
let settingsRevision = 0
const activeChecks = new Map()

export function normalizeUpdates(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {}
  return {
    owner: typeof source.owner === "string" ? source.owner.trim() : "",
    repo: typeof source.repo === "string" ? source.repo.trim() : "",
    checkOnStartup: typeof source.checkOnStartup === "boolean" ? source.checkOnStartup : DEFAULT_UPDATES.checkOnStartup,
  }
}

export function channelInfo(value) {
  const updates = normalizeUpdates(value)
  if (!updates.owner && !updates.repo) {
    return { state: "unconfigured", field: "", updates }
  }
  if (!OWNER_PATTERN.test(updates.owner)) {
    return { state: "invalid", field: "owner", updates }
  }
  if (!REPO_PATTERN.test(updates.repo) || updates.repo === "." || updates.repo === "..") {
    return { state: "invalid", field: "repo", updates }
  }
  return { state: "configured", field: "", updates }
}

export function parseStableVersion(value) {
  if (typeof value !== "string") return null
  const tag = value.trim()
  const match = VERSION_PATTERN.exec(tag)
  if (!match) return null
  const [, major, minor, patch] = match
  const parts = [Number(major), Number(minor), Number(patch)]
  return { tag, version: parts.join("."), parts }
}

export function compareVersions(left, right) {
  const first = Array.isArray(left) ? left : parseStableVersion(left)?.parts
  const second = Array.isArray(right) ? right : parseStableVersion(right)?.parts
  if (!first || !second) throw new Error("Cannot compare unrecognized versions")
  for (let index = 0; index < 3; index += 1) {
    if (first[index] !== second[index]) return first[index] > second[index] ? 1 : -1
  }
  return 0
}

export function buildReleasePageUrl(value, tag) {
  const info = channelInfo(value)
  const parsed = parseStableVersion(tag)
  if (info.state !== "configured" || !parsed) throw new Error("Invalid release channel or tag")
  const { owner, repo } = info.updates
  const url = new URL(`https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/tag/${encodeURIComponent(parsed.tag)}`)
  if (url.protocol !== "https:" || url.hostname !== "github.com" || url.port) {
    throw new Error("Invalid release page URL")
  }
  return url.href
}

// 主仓库接入指南来自品牌配置；未配置或配置无效时返回未配置，由界面给出本地安装说明。
export function mainRepositoryGuide(source = BRAND) {
  if (source?.published !== true) return { configured: false, url: "" }
  const owner = typeof source?.owner === "string" ? source.owner.trim() : ""
  const repository = typeof source?.repository === "string" ? source.repository.trim() : ""
  if (!owner || !repository) return { configured: false, url: "" }
  if (!OWNER_PATTERN.test(owner) || !REPO_PATTERN.test(repository) || repository === "." || repository === "..") {
    return { configured: false, url: "" }
  }
  const url = new URL(`https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`)
  if (url.protocol !== "https:" || url.hostname !== "github.com" || url.port || url.username || url.password) {
    return { configured: false, url: "" }
  }
  return { configured: true, url: url.href }
}

function parseInstalledVersion(value) {
  if (typeof value !== "string") return null
  const match = INSTALLED_VERSION_PATTERN.exec(value.trim())
  if (!match) return null
  const [, major, minor, patch, prerelease = ""] = match
  return { parts: [Number(major), Number(minor), Number(patch)], prerelease }
}

function localize(ctx, zh, en) {
  let language
  try {
    language = ctx.settings?.()?.language
  } catch {
    language = ""
  }
  return language === "en" ? en : zh
}

function scopeFor(ctx, updates) {
  return JSON.stringify([
    typeof ctx.profile === "string" ? ctx.profile : "",
    updates.owner.toLowerCase(),
    updates.repo.toLowerCase(),
  ])
}

function publicState(ctx, settingsOverride) {
  let settings
  if (settingsOverride && typeof settingsOverride === "object") {
    settings = settingsOverride
  } else {
    try {
      settings = ctx.settings?.() || {}
    } catch {
      settings = {}
    }
  }
  const info = channelInfo(settings.updates)
  const scope = scopeFor(ctx, info.updates)
  const result = info.state === "configured" && cachedResult?.scope === scope ? cachedResult.result : null
  return {
    appVersion: APP_VERSION,
    runtimeVersion: RUNTIME_VERSION,
    profile: typeof ctx.profile === "string" ? ctx.profile : "",
    updates: info.updates,
    channelState: info.state,
    invalidField: info.field,
    result,
  }
}

function cleanSingleLine(value, limit) {
  if (typeof value !== "string") return ""
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit)
}

function cleanNotes(value) {
  if (typeof value !== "string") return { notes: "", notesTruncated: false }
  const cleaned = value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim()
  if (cleaned.length <= MAX_RELEASE_NOTES) return { notes: cleaned, notesTruncated: false }
  return {
    notes: `${cleaned.slice(0, MAX_RELEASE_NOTES).trimEnd()}\n…`,
    notesTruncated: true,
  }
}

function checkedAtNow() {
  return new Date().toISOString()
}

function errorResult(reason, extra = {}) {
  return { status: "error", reason, checkedAt: checkedAtNow(), ...extra }
}

function parseRelease(data, updates) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return errorResult("invalid-response")
  if (data.draft === true || data.prerelease === true) return errorResult("unsupported-release")
  const parsed = parseStableVersion(data.tag_name)
  if (!parsed) return errorResult("unsupported-release")

  const installed = parseInstalledVersion(APP_VERSION)
  if (!installed) return errorResult("invalid-response")
  const comparison = compareVersions(parsed.parts, installed.parts)
  const relation = comparison !== 0 ? comparison : installed.prerelease ? 1 : 0
  const { notes, notesTruncated } = cleanNotes(data.body)
  let publishedAt = ""
  if (typeof data.published_at === "string") {
    const timestamp = Date.parse(data.published_at)
    if (Number.isFinite(timestamp)) publishedAt = new Date(timestamp).toISOString()
  }
  return {
    status: relation > 0 ? "available" : "current",
    relation: relation > 0 ? "newer" : relation === 0 ? "same" : "older",
    checkedAt: checkedAtNow(),
    release: {
      version: parsed.version,
      tag: parsed.tag,
      name: cleanSingleLine(data.name, MAX_RELEASE_NAME) || parsed.tag,
      notes,
      notesTruncated,
      publishedAt,
      pageUrl: buildReleasePageUrl(updates, parsed.tag),
    },
  }
}

function redirectFailure(error) {
  const detail = `${error?.message || ""} ${error?.cause?.message || ""}`.toLowerCase()
  return detail.includes("redirect")
}

async function fetchLatestRelease(updates) {
  if (typeof fetch !== "function") return errorResult("network")
  const { owner, repo } = updates
  const endpoint = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT)
  try {
    let response
    try {
      response = await fetch(endpoint, {
        method: "GET",
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": `${BRAND.name}/${APP_VERSION}`,
        },
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
      })
    } catch (error) {
      if (error?.name === "AbortError") return errorResult("timeout")
      return errorResult(redirectFailure(error) ? "redirected" : "network")
    }

    const status = Number(response.status)
    if (status === 404) return errorResult("not-found", { httpStatus: 404 })
    const remaining = response.headers?.get?.("x-ratelimit-remaining")
    if (status === 429 || (status === 403 && remaining === "0")) {
      return errorResult("rate-limit", { httpStatus: status })
    }
    if (status === 403) return errorResult("forbidden", { httpStatus: 403 })
    if (!response.ok) return errorResult("http", { httpStatus: status })

    let data
    try {
      data = await response.json()
    } catch (error) {
      return errorResult(error?.name === "AbortError" ? "timeout" : "invalid-response")
    }
    return parseRelease(data, updates)
  } finally {
    clearTimeout(timer)
  }
}

async function checkConfigured(ctx, updates) {
  const scope = scopeFor(ctx, updates)
  if (activeChecks.has(scope)) return activeChecks.get(scope)
  const revision = settingsRevision
  const pending = (async () => {
    const result = await fetchLatestRelease(updates)
    if (revision === settingsRevision) cachedResult = { scope, result }
    return result
  })()
  activeChecks.set(scope, pending)
  try {
    return await pending
  } finally {
    activeChecks.delete(scope)
  }
}

export async function checkOnStartup(ctx) {
  let info
  try {
    info = channelInfo(ctx.settings?.().updates)
  } catch {
    return errorResult("startup-failed")
  }
  if (info.state === "unconfigured") return { status: "unconfigured", checkedAt: "" }
  if (info.state === "invalid") return { status: "invalid-channel", checkedAt: "" }
  if (!info.updates.checkOnStartup) return { status: "disabled", checkedAt: "" }

  let result
  try {
    result = await checkConfigured(ctx, info.updates)
  } catch {
    return errorResult("startup-failed")
  }
  if (result.status === "available" && typeof ctx.notifyUpdate === "function") {
    try {
      await ctx.notifyUpdate(result.release.version)
    } catch {
      // A failed notification must not turn a successful metadata check into an update error.
    }
  }
  return result
}

async function saveChannel(ctx, payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error(localize(ctx, "更新渠道设置格式不正确。", "The update channel settings are invalid."))
  }
  const proposed = normalizeUpdates(payload.updates && typeof payload.updates === "object" ? payload.updates : payload)
  const info = channelInfo(proposed)
  if (info.state === "invalid" && info.field === "owner") {
    throw new Error(localize(
      ctx,
      "GitHub 用户名或组织名只能包含字母、数字和连字符，须以字母或数字开头和结尾，最长 39 个字符。",
      "The GitHub owner must contain only letters, numbers and hyphens, start and end with a letter or number, and be at most 39 characters.",
    ))
  }
  if (info.state === "invalid") {
    throw new Error(localize(
      ctx,
      "仓库名只能包含字母、数字、点、下划线和连字符，最长 100 个字符，且不能是 . 或 ..。",
      "The repository name must contain only letters, numbers, dots, underscores and hyphens, be at most 100 characters, and cannot be . or ..",
    ))
  }
  const saved = await ctx.save({ updates: proposed })
  settingsRevision += 1
  cachedResult = null
  return publicState(ctx, saved)
}

async function openReleasePage(ctx, payload) {
  if (!payload || typeof payload !== "object" || payload.confirmed !== true) {
    throw new Error(localize(
      ctx,
      "请先阅读更新和恢复说明并明确确认，再打开下载页。",
      "Read the update and recovery guidance and confirm explicitly before opening the download page.",
    ))
  }
  const state = publicState(ctx)
  if (state.channelState === "unconfigured") {
    throw new Error(localize(ctx, "尚未配置更新渠道。", "No update channel is configured."))
  }
  if (state.channelState !== "configured") {
    throw new Error(localize(ctx, "当前更新渠道无效，请先修正并保存。", "The current update channel is invalid. Correct and save it first."))
  }
  const result = state.result
  if (!result || result.status !== "available" || !result.release) {
    throw new Error(localize(ctx, "当前没有已确认的新版本，请重新检查更新。", "There is no confirmed update available. Check again."))
  }
  if (payload.version !== result.release.version || payload.tag !== result.release.tag) {
    throw new Error(localize(ctx, "更新信息已变化，请重新检查并确认。", "The update information changed. Check again and confirm the new version."))
  }
  const url = buildReleasePageUrl(state.updates, result.release.tag)
  if (url !== result.release.pageUrl) {
    throw new Error(localize(ctx, "发布页地址与已检查的频道不一致，已取消打开。", "The release page does not match the checked channel. Opening was cancelled."))
  }

  let activeShell
  try {
    const electron = await import("electron")
    activeShell = electron?.shell || electron?.default?.shell
  } catch {
    activeShell = null
  }
  if (typeof activeShell?.openExternal !== "function") {
    throw new Error(localize(ctx, "无法调用系统浏览器打开下载页，请手动复制页面地址。", "Could not open the download page in your browser. Copy the page address manually."))
  }
  try {
    await activeShell.openExternal(url, { activate: true })
  } catch {
    throw new Error(localize(ctx, "默认浏览器未能打开下载页，请手动复制页面地址。", "The default browser could not open the download page. Copy the page address manually."))
  }
  return { opened: true, url }
}

export async function handle(action, payload, ctx) {
  if (action === "updates.state") return publicState(ctx)
  if (action === "updates.save") return saveChannel(ctx, payload)
  if (action === "updates.check") {
    const info = channelInfo(ctx.settings().updates)
    if (info.state === "unconfigured") {
      return { ...publicState(ctx), result: { status: "unconfigured", checkedAt: "" } }
    }
    if (info.state === "invalid") {
      return { ...publicState(ctx), result: { status: "invalid-channel", checkedAt: "" } }
    }
    const result = await checkConfigured(ctx, info.updates)
    return { ...publicState(ctx), result }
  }
  if (action === "updates.openDownload") return openReleasePage(ctx, payload)
  throw new Error(localize(ctx, "不支持的更新操作。", "Unsupported update action."))
}
