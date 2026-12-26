const { app, BrowserWindow } = require("electron")
const fs = require("node:fs/promises")
const path = require("node:path")

const artworkDir = __dirname
const repoRoot = path.resolve(artworkDir, "..")
const outputs = {
  exportsDir: path.join(artworkDir, "exports"),
  winIcon: path.join(repoRoot, "desktop", "build", "icon.ico"),
  winPng: path.join(repoRoot, "desktop", "build", "icon.png"),
  runtimeIco: path.join(repoRoot, "desktop", "src", "runtime", "openscience.ico"),
  splashBrand: path.join(repoRoot, "desktop", "src", "splash", "brand.svg"),
  preview: path.join(artworkDir, "preview.png"),
  errorLog: path.join(artworkDir, "build-error.log"),
}
const fullSizes = [16, 20, 24, 32, 40, 48, 64, 128, 256, 512, 1024]
const icoSizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
const smallCutoff = 28
const tinyCutoff = 18

app.commandLine.appendSwitch("force-device-scale-factor", "1")
app.disableHardwareAcceleration()
app.on("window-all-closed", () => {})

const readSvg = (name) => fs.readFile(name, "utf8")

async function openRenderer() {
  const win = new BrowserWindow({
    width: 64,
    height: 64,
    show: false,
    frame: false,
    transparent: true,
    webPreferences: {
      offscreen: true,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  await win.loadURL("data:text/html;charset=utf-8,<meta charset=utf-8><title>SciNexus artwork renderer</title>")
  return win
}

async function renderSvg(win, svg, size) {
  const sizedSvg = svg
    .replace(/\swidth="[^"]*"/, "")
    .replace(/\sheight="[^"]*"/, "")
    .replace("<svg ", `<svg width="${size}" height="${size}" `)
  const source = Buffer.from(sizedSvg, "utf8").toString("base64")
  const result = await win.webContents.executeJavaScript(`(async () => {
    const size = ${size};
    const img = new Image();
    img.src = "data:image/svg+xml;base64,${source}";
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("SVG render failed"));
    });
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, size, size);
    const pixels = ctx.getImageData(0, 0, size, size).data;
    let binary = "";
    const step = 0x8000;
    for (let offset = 0; offset < pixels.length; offset += step) {
      binary += String.fromCharCode(...pixels.subarray(offset, offset + step));
    }
    return {
      png: canvas.toDataURL("image/png"),
      rgba: btoa(binary),
    };
  })()`)
  return {
    png: Buffer.from(result.png.slice(result.png.indexOf(",") + 1), "base64"),
    rgba: Buffer.from(result.rgba, "base64"),
    size,
  }
}

function encodeDib(rendered) {
  const { rgba, size } = rendered
  const header = Buffer.alloc(40)
  const xorSize = size * size * 4
  const maskRow = Math.ceil(size / 32) * 4
  const maskSize = maskRow * size
  header.writeUInt32LE(40, 0)
  header.writeInt32LE(size, 4)
  header.writeInt32LE(size * 2, 8)
  header.writeUInt16LE(1, 12)
  header.writeUInt16LE(32, 14)
  header.writeUInt32LE(0, 16)
  header.writeUInt32LE(xorSize + maskSize, 20)
  const pixels = Buffer.alloc(xorSize)
  const mask = Buffer.alloc(maskSize)
  for (let y = 0; y < size; y += 1) {
    const sourceRow = (size - 1 - y) * size * 4
    const targetRow = y * size * 4
    const maskTarget = y * maskRow
    for (let x = 0; x < size; x += 1) {
      const source = sourceRow + x * 4
      const target = targetRow + x * 4
      pixels[target] = rgba[source + 2]
      pixels[target + 1] = rgba[source + 1]
      pixels[target + 2] = rgba[source]
      pixels[target + 3] = rgba[source + 3]
      if (rgba[source + 3] === 0) mask[maskTarget + (x >> 3)] |= 0x80 >> (x & 7)
    }
  }
  return Buffer.concat([header, pixels, mask])
}

function encodeIco(renderedIcons) {
  const entries = renderedIcons.map((rendered) => {
    const payload = rendered.size === 256 ? rendered.png : encodeDib(rendered)
    return { size: rendered.size, payload }
  })
  const directory = Buffer.alloc(6)
  directory.writeUInt16LE(0, 0)
  directory.writeUInt16LE(1, 2)
  directory.writeUInt16LE(entries.length, 4)
  let offset = 6 + entries.length * 16
  const entryBuffers = entries.map(({ size, payload }) => {
    const entry = Buffer.alloc(16)
    entry.writeUInt8(size >= 256 ? 0 : size, 0)
    entry.writeUInt8(size >= 256 ? 0 : size, 1)
    entry.writeUInt8(0, 2)
    entry.writeUInt8(0, 3)
    entry.writeUInt16LE(1, 4)
    entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(payload.length, 8)
    entry.writeUInt32LE(offset, 12)
    offset += payload.length
    return entry
  })
  return Buffer.concat([directory, ...entryBuffers, ...entries.map((entry) => entry.payload)])
}

async function writePreview(win, icons) {
  const dataUrls = new Map(
    icons.map((icon) => [icon.size, `data:image/png;base64,${icon.png.toString("base64")}`]),
  )
  const columns = [
    [256],
    [128, 32],
    [64, 40, 16],
    [48, 24, 20],
  ]
  const cell = (px) => {
    const zoom = px <= 24 ? 4 : px <= 48 ? 2 : 1
    const shown = px * zoom
    return `<div class="cell"><div class="stage dark"><img src="${dataUrls.get(px)}" width="${shown}" height="${shown}" class="${zoom > 1 ? "pixel" : ""}" style="width:${shown}px;height:${shown}px"></div><div class="stage light"><img src="${dataUrls.get(px)}" width="${px}" height="${px}" style="width:${px}px;height:${px}px"></div><span>${px}px${zoom > 1 ? ` · ${zoom}× 像素放大` : ""}</span></div>`
  }
  const cols = columns.map((sizes) => `<div class="col">${sizes.map(cell).join("")}</div>`).join("")
  const html = `<!doctype html><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;padding:32px;background:#e8eaed;color:#16181d;font:14px/1.4 "Segoe UI",sans-serif}
    h1{font-size:22px;margin:0 0 4px}p{margin:0 0 24px;color:#4b5563}
    .cols{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;max-width:1416px;align-items:start}
    .col{display:flex;flex-direction:column;gap:14px}
    .cell{background:#ffffff;border:1px solid #d1d5db;border-radius:12px;padding:14px;display:flex;flex-direction:column;align-items:center;gap:10px}
    .stage{border-radius:10px;display:grid;place-items:center;min-width:136px;padding:14px}.dark{background:#1f2023}.light{background:#f3f4f6}
    img{display:block}.pixel{image-rendering:pixelated}span{font-weight:600;letter-spacing:.01em}
  </style><h1>SciNexus · 科研枢纽图标校样</h1><p>同一母题的深色 / 浅色背景实尺与放大检查</p><div class="cols">${cols}</div>`
  win.destroy()
  const sheet = new BrowserWindow({
    width: 1480,
    height: 1120,
    show: false,
    frame: false,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  await sheet.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  await new Promise((resolve) => setTimeout(resolve, 180))
  const capture = await sheet.webContents.capturePage()
  await fs.writeFile(outputs.preview, capture.toPNG())
  sheet.destroy()
}

app.whenReady().then(async () => {
  try {
    const fullSvg = await readSvg(path.join(artworkDir, "scinexus.svg"))
    const smallPath = path.join(artworkDir, "scinexus-small.svg")
    const smallSvg = await readSvg(smallPath).catch(() => fullSvg)
    const mediumSvg = await readSvg(path.join(artworkDir, "scinexus-24.svg")).catch(() => smallSvg)
    const icons = []
    for (const size of fullSizes) {
      const win = await openRenderer()
      const source = size <= tinyCutoff ? smallSvg : size <= smallCutoff ? mediumSvg : fullSvg
      const icon = await renderSvg(win, source, size)
      win.destroy()
      icons.push(icon)
    }
    await fs.mkdir(outputs.exportsDir, { recursive: true })
    for (const icon of icons) {
      await fs.writeFile(path.join(outputs.exportsDir, `scinexus-${icon.size}.png`), icon.png)
    }
    const largePng = icons.find((icon) => icon.size === 1024).png
    await fs.writeFile(outputs.winPng, largePng)
    await fs.writeFile(outputs.splashBrand, fullSvg)
    const ico = encodeIco(icons.filter((icon) => icoSizes.includes(icon.size)))
    await fs.writeFile(outputs.winIcon, ico)
    await fs.writeFile(outputs.runtimeIco, ico)
    await writePreview(await openRenderer(), icons)
    await fs.rm(outputs.errorLog, { force: true })
    app.exit(0)
  } catch (error) {
    await fs.appendFile(outputs.errorLog, `${error?.stack || error}\n`).catch(() => undefined)
    app.exit(1)
  }
})
