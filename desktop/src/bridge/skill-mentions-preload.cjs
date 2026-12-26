if (process.platform === "win32" && window.top === window) {
  ipcRenderer.once("os-zh:skills-init", () => {
    try {
      contextBridge.exposeInMainWorld("__osSkillMentions", {
        version: 1,
        list: () => ipcRenderer.invoke("os-zh:skills:list"),
        content: name => ipcRenderer.invoke("os-zh:skills:content", name),
      })
      ipcRenderer.send("os-zh:skills-ready", true)
    } catch {
      ipcRenderer.send("os-zh:skills-ready", false)
    }
  })
}
