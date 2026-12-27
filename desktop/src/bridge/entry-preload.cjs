if (window.top === window && process.argv.includes("--ose-origin=" + location.origin)) {
  const { contextBridge, ipcRenderer, webFrame } = require("electron")
  const UPSTREAM_HIDE_CSS = `
html:not([data-os-entry-upstream-enabled="true"]) .settings-preferences-panel--ace,
html:not([data-os-entry-upstream-enabled="true"]) .settings-account-card,
html:not([data-os-entry-upstream-enabled="true"]) .usage-empty button,
html:not([data-os-entry-upstream-enabled="true"]) .models-routing__wallet,
html:not([data-os-entry-upstream-enabled="true"]) [data-model-reload],
html:not([data-os-entry-upstream-enabled="true"]) .desktop-onboarding__card[data-step="account"],
html:not([data-os-entry-upstream-enabled="true"]) .desktop-onboarding__card[data-step="ace"],
html:not([data-os-entry-upstream-enabled="true"]) .settings-nav__item:has([data-icon="sparkles"]),
html:not([data-os-entry-upstream-enabled="true"]) .settings-nav__item:has([data-icon="activity"]),
html:not([data-os-entry-upstream-enabled="true"]) .settings-nav__footer[aria-label*="Ace" i] {
  display: none !important;
}
`
  const hideUpstream = () => {
    try {
      const root = document.documentElement
      if (root && root.getAttribute("data-os-entry-upstream-enabled") !== "true") {
        root.setAttribute("data-os-entry-upstream-enabled", "false")
      }
    } catch {}
  }
  try {
    const inserted = webFrame.insertCSS(UPSTREAM_HIDE_CSS)
    if (inserted && typeof inserted.catch === "function") inserted.catch(() => {})
  } catch {}
  hideUpstream()
  try {
    document.addEventListener("readystatechange", hideUpstream, { once: true })
  } catch {}
  ipcRenderer.once("os-zh:entry-init", (_event, language) => {
    ipcRenderer.on("scinexus:progress", (_sender, detail) => {
      window.dispatchEvent(new CustomEvent("scinexus-progress", {detail}))
    })
    try {
      contextBridge.exposeInMainWorld("__osEntry", {
        version: 1,
        locale: language === "en" ? "en" : "zh",
        state: () => ipcRenderer.invoke("os-zh:entry-state"),
        open: page => ipcRenderer.invoke("os-zh:entry-open", page),
        onChange(callback) {
          const listener = () => callback()
          ipcRenderer.on("os-zh:entry-changed", listener)
          return () => ipcRenderer.removeListener("os-zh:entry-changed", listener)
        },
      })
      ipcRenderer.send("os-zh:entry-ready", true)
    } catch {
      ipcRenderer.send("os-zh:entry-ready", false)
    }
  })
}
