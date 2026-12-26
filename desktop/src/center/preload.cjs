const {contextBridge, ipcRenderer} = require("electron")
if (window.top === window && location.protocol === "file:") {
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
