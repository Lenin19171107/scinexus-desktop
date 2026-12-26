async function installTerminalFont(fontSize) {
  if (!document.querySelector('script[type="module"][src="/assets/index-D3KqAsm3.js"]')) return false
  const { Terminal } = await import(new URL("/assets/ghostty-web-BvjDdKsP.js", location.origin).href)
  const prototype = Terminal?.prototype
  if (typeof prototype?.open !== "function") return false
  if (prototype.open.openscienceFont) return true
  const open = prototype.open
  function openTerminal(element) {
    if (element?.matches('[data-component="terminal"]') && this.options && !this.isOpen) {
      this.options.fontSize = fontSize
      this.options.fontFamily = 'ui-monospace, "SFMono-Regular", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace'
    }
    return open.call(this, element)
  }
  openTerminal.openscienceFont = true
  prototype.open = openTerminal
  return true
}
