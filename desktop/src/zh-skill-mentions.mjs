import { readFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { dynamicMentionContent, dynamicMentionList } from "./skills/operations.mjs"

const runtimeDir = fileURLToPath(new URL("./runtime/", import.meta.url))

function environmentProfile() {
  const fromEnv = process.env.OSE_PROFILE
  if (typeof fromEnv === "string" && path.isAbsolute(fromEnv)) return path.resolve(fromEnv)
  const configDir = process.env.OPENSCIENCE_CONFIG_DIR
  if (typeof configDir === "string" && path.isAbsolute(configDir)) return path.dirname(path.resolve(configDir))
  return ""
}

export function skillMentions({ home, ipcMain, workspaceSender, log, profile, configDir, stateDir, address } = {}) {
  void home
  const logger = typeof log === "function" ? log : () => {}
  const clients = new Map()

  function resolveValue(value) {
    try {
      return typeof value === "function" ? value() : value
    } catch {
      return undefined
    }
  }

  function context() {
    const configuredProfile = resolveValue(profile)
    const rootProfile =
      typeof configuredProfile === "string" && path.isAbsolute(configuredProfile)
        ? path.resolve(configuredProfile)
        : environmentProfile()
    const configuredConfig = resolveValue(configDir)
    const configuredState = resolveValue(stateDir)
    return {
      profile: rootProfile,
      configDir:
        typeof configuredConfig === "string" && configuredConfig.trim()
          ? configuredConfig
          : process.env.OPENSCIENCE_CONFIG_DIR || (rootProfile ? path.join(rootProfile, "config") : ""),
      stateDir:
        typeof configuredState === "string" && configuredState.trim()
          ? configuredState
          : rootProfile
            ? path.join(rootProfile, "state")
            : "",
      address,
    }
  }

  function allowed(event) {
    try {
      return Boolean(workspaceSender?.(event))
    } catch {
      return false
    }
  }

  async function list(event) {
    void event
    return dynamicMentionList(context())
  }

  async function content(event, name) {
    void event
    return dynamicMentionContent(context(), name)
  }

  function guard(handler) {
    return async (event, ...args) => {
      if (!allowed(event)) return { ok: false, code: "forbidden", message: "请在本地工作区使用技能引用。" }
      try {
        return await handler(event, ...args)
      } catch (error) {
        logger(`技能引用动态清单读取失败: ${error?.message || error}`)
        return { ok: false, code: "unavailable", message: "无法读取动态技能清单，请稍后重试。" }
      }
    }
  }

  ipcMain.handle("os-zh:skills:list", guard(list))
  ipcMain.handle("os-zh:skills:content", guard(content))

  function attach(contents) {
    if (clients.has(contents)) return
    const local = () => !contents.isDestroyed() && allowed({ sender: contents, senderFrame: contents.mainFrame })
    const initialize = () => {
      try {
        if (local()) contents.send("os-zh:skills-init")
      } catch {
        logger("技能引用桥接初始化失败")
      }
    }
    const onReady = async (event, ready) => {
      if (!allowed(event)) return
      if (!ready) return logger("技能引用桥接注入失败")
      logger("技能引用桥接已注入")
      for (const ext of ["css", "js"]) {
        const file = path.join(runtimeDir, `skill-mentions.${ext}`)
        try {
          const source = await readFile(file, "utf8")
          if (!clients.has(contents) || !local()) return
          if (ext === "css") await contents.insertCSS(source)
          else await contents.executeJavaScript(source)
          logger(ext === "css" ? "技能引用样式已注入" : "技能引用界面已注入")
        } catch (error) {
          logger(
            error?.code === "ENOENT"
              ? `缺少 runtime/skill-mentions.${ext}，已跳过技能引用资源`
              : `技能引用资源 skill-mentions.${ext} 注入失败`,
          )
        }
      }
    }
    const detach = () => {
      clients.delete(contents)
      if (contents.isDestroyed()) return
      try {
        contents.removeListener("dom-ready", initialize)
        contents.removeListener("destroyed", detach)
        contents.ipc.removeListener("os-zh:skills-ready", onReady)
      } catch {}
    }
    clients.set(contents, detach)
    contents.ipc.on("os-zh:skills-ready", onReady)
    contents.on("dom-ready", initialize)
    contents.once("destroyed", detach)
  }

  return {
    attach,
    dispose() {
      for (const detach of [...clients.values()]) detach()
      clients.clear()
      if (typeof ipcMain.removeHandler === "function") {
        ipcMain.removeHandler("os-zh:skills:list")
        ipcMain.removeHandler("os-zh:skills:content")
      }
    },
  }
}
