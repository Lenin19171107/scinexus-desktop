const {contextBridge, ipcRenderer} = require("electron")
if (window.top === window && location.protocol === "file:") {
  let scheme = new URLSearchParams(location.search).get("scheme")
  const applyScheme = () => {
    if (document.documentElement) document.documentElement.dataset.colorScheme = scheme === "light" ? "light" : "dark"
  }
  document.addEventListener("DOMContentLoaded", applyScheme, {once: true})
  ipcRenderer.on("ose:appearance", (_event, mode) => {
    scheme = mode
    applyScheme()
  })
  ipcRenderer.on("ose:magpie-changed", () => {
    document.querySelector("[data-magpie-panel]")?.dispatchEvent(new Event("ose:magpie-changed"))
  })
  contextBridge.exposeInMainWorld("ose", {
    invoke: (action, payload) => ipcRenderer.invoke("ose:settings", action, payload),
    onPage: callback => {
      const listener = (_event, page) => callback(page)
      ipcRenderer.on("ose:page", listener)
      return () => ipcRenderer.removeListener("ose:page", listener)
    },
  })
}
