const {contextBridge, ipcRenderer} = require("electron")

if (window.top === window && location.protocol === "file:") {
  contextBridge.exposeInMainWorld("lab", {
    invoke: (action, payload) => ipcRenderer.invoke("scinexus:lab", action, payload),
    onChange(callback) {
      const listener = (_event, change) => callback(change)
      ipcRenderer.on("scinexus:lab-change", listener)
      return () => ipcRenderer.removeListener("scinexus:lab-change", listener)
    },
  })
}
