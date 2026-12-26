if (process.platform === "win32" && window.top === window) {
  ipcRenderer.once("os-zh:agents-init", (_event, language) => {
    try {
      contextBridge.exposeInMainWorld("__osAgents", {
        version: 2,
        locale: language === "zh" ? "zh" : "en",
        get: id => ipcRenderer.invoke("os-zh:agents-get", id).catch(() => null),
        list: id => ipcRenderer.invoke("os-zh:agents-list", id).catch(() => []),
        snapshot: parent => ipcRenderer.invoke("os-zh:workers", parent),
        detail: (parent, child) => ipcRenderer.invoke("os-zh:workers", parent, child),
        control: (parent, child, action) => ipcRenderer.invoke("os-zh:worker-control", parent, child, action),
        context: id => ipcRenderer.invoke("os-zh:context", id),
        onChange(callback) {
          const listener = () => callback()
          ipcRenderer.on("os-zh:agents-changed", listener)
          return () => ipcRenderer.removeListener("os-zh:agents-changed", listener)
        },
      })
      ipcRenderer.send("os-zh:agents-ready", true)
    } catch {
      ipcRenderer.send("os-zh:agents-ready", false)
    }
  })
}
