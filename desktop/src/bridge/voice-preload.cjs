if (process.platform === "win32" && window.top === window) {
  ipcRenderer.once("os-zh:voice-init", (_event, config) => {
    if (!config || config.enabled !== true) return
    try {
      contextBridge.exposeInMainWorld("__osVoice", {
        version: 2,
        config: {
          enabled: true,
          locale: config.locale === "en" ? "en" : "zh",
          shortcut: config.shortcut,
          maxSeconds: config.maxSeconds,
        },
        check() {
          return ipcRenderer.invoke("os-zh:voice-check").catch(() => ({ ok: false, code: "bridge" }))
        },
        transcribe(audio, mimeType) {
          return ipcRenderer.invoke("os-zh:transcribe", audio, mimeType)
            .catch(() => ({ ok: false, code: "bridge" }))
        },
      })
      ipcRenderer.send("os-zh:voice-ready", true)
    } catch {
      ipcRenderer.send("os-zh:voice-ready", false)
    }
  })
}
