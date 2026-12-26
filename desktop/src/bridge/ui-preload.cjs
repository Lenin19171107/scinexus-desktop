if (process.platform === "win32" && window.top === window &&
    process.argv.includes("--os-zh-ui=" + location.origin)) {
  const { contextBridge, ipcRenderer } = require("electron")
  try {
    const installed = contextBridge.executeInMainWorld({
      func: () => {
        if (window.__openscienceUiCodex) return true
        __OPENSCIENCE_UI_SOURCE__
        return window.__openscienceUiCodex === true
      },
    })
    ipcRenderer.send("os-zh:ui-ready", installed)
  } catch {
    ipcRenderer.send("os-zh:ui-ready", false)
  }
}
