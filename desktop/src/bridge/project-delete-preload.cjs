if (process.platform === "win32" && window.top === window) {
  ipcRenderer.once("os-zh:project-delete-init", () => {
    try {
      contextBridge.exposeInMainWorld("__osProjectDelete", {
        version: 1,
        list: () => ipcRenderer.invoke("os-zh:project-delete:list"),
        preview: projectID => ipcRenderer.invoke("os-zh:project-delete:preview", projectID),
        remove: projectID => ipcRenderer.invoke("os-zh:project-delete:remove", projectID),
      })
      ipcRenderer.send("os-zh:project-delete-ready", true)
    } catch {
      ipcRenderer.send("os-zh:project-delete-ready", false)
    }
  })
}
