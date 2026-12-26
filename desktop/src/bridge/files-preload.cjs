if (process.platform === "win32" && window.top === window) {
  ipcRenderer.once("os-zh:files-init", (_event, generation) => {
    const invoke = async (action, target) => {
      try {
        return await ipcRenderer.invoke("os-zh:files:" + action, target)
      } catch {
        return { ok: false, code: "failed" }
      }
    }
    try {
      contextBridge.exposeInMainWorld("__osFiles", {
        version: 1,
        resolve: target => invoke("resolve", target),
        reveal: target => invoke("reveal", target),
        openDefault: target => invoke("open-default", target),
        copyPath: target => invoke("copy-path", target),
        openProject: target => invoke("open-project", target),
      })
      ipcRenderer.send("os-zh:files-ready", true, generation)
    } catch {
      ipcRenderer.send("os-zh:files-ready", false, generation)
    }
  })
}
