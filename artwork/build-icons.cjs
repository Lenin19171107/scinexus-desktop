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
// 16 uses the tiny pixel art; 20–40 reuse the 24px source; 48+ uses the full master.
const tinyCutoff = 18
const compactCutoff = 40

app.commandLine.appendSwitch("force-device-scale-factor", "1")
app.disableHardwareAcceleration()
app.on("window-all-closed", () => {})

const readSvg = (name) => fs.readFile(name, "utf8")

// Resize only the root tag so viewBox alignment and stroke geometry stay intact.
function resizeSvg(svg, size) {
  const match = svg.match(/^((?:\uFEFF)?\s*)<svg\b([^>]*)>/)
  if (!match) throw new Error("SVG root element is missing")
  const attrs = match[2].replace(/\s(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/g, "")
  return `${match[1]}<svg${attrs} width="${size}" height="${size}">${svg.slice(match[0].length)}`
}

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
  const sizedSvg = resizeSvg(svg, size)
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

async function writePreview(icons) {
  const dataUrls = new Map(
    icons.map((icon) => [icon.size, `data:image/png;base64,${icon.png.toString("base64")}`]),
  )
  const image = (px, shown = px, pixel = false) =>
    `<img src="${dataUrls.get(px)}" width="${shown}" height="${shown}" alt=""${pixel ? ' class="pixel"' : ""} style="width:${shown}px;height:${shown}px">`
  const actualSizes = [
    [16, "16 像素稿"],
    [20, "24 像素稿"],
    [24, "24 像素稿"],
    [32, "24 中尺寸稿"],
    [40, "24 中尺寸稿"],
    [48, "主稿"],
    [64, "主稿"],
  ]
  const actualRows = actualSizes
    .map(
      ([px, source]) =>
        `<div class="size-row"><div class="size-meta"><strong>${px} px</strong><span>${source}</span></div><div class="stage dark spot">${image(px)}</div><div class="stage light spot">${image(px)}</div></div>`,
    )
    .join("")
  const zoomSizes = [
    [16, 8],
    [24, 6],
    [32, 4],
    [48, 3],
  ]
  const zoomCards = zoomSizes
    .map(
      ([px, scale]) =>
        `<div class="zoom-card"><div class="zoom-meta"><strong>${px} px</strong><span>${scale}×</span></div><div class="stage dark zoom-stage">${image(px, px * scale, true)}</div><div class="stage light zoom-stage">${image(px, px * scale, true)}</div></div>`,
    )
    .join("")
  const html = `<!doctype html><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;padding:28px 32px 24px;background:#e8eaed;color:#16181d;font:14px/1.4 "Segoe UI",sans-serif}
    h1{font-size:22px;line-height:1.25;margin:0 0 4px}p{margin:0;color:#4b5563}
    .legend{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 18px}.legend span{padding:4px 9px;border:1px solid #cbd2db;border-radius:999px;background:#f7f8fa;color:#3c4654;font-size:12px;font-weight:600}
    .cols{display:grid;grid-template-columns:0.98fr 1.12fr 1.16fr;gap:14px;align-items:start}
    .col{display:flex;flex-direction:column;gap:14px;min-width:0}
    .panel{min-width:0;background:#fff;border:1px solid #d1d5db;border-radius:12px;padding:14px}
    .panel-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:10px}
    .panel-head h2{font-size:14px;line-height:1.4;margin:0;color:#252b33}.panel-note{color:#687383;font-size:12px}
    .hero-stack,.pair,.size-list{display:flex;flex-direction:column;gap:8px}.hero-stack,.pair{gap:10px}
    .pair{flex-direction:row}.pair .stage{flex:1}
    .stage{border-radius:10px;display:grid;place-items:center;min-width:0}
    .dark{background:#10141b}.light{background:#f3f5f8}
    .hero-stage,.pair-stage{padding:14px}
    .size-row{display:grid;grid-template-columns:92px minmax(0,1fr) minmax(0,1fr);gap:8px;align-items:stretch}
    .size-meta{display:flex;flex-direction:column;justify-content:center;line-height:1.25}.size-meta strong{font-size:14px;color:#202730}.size-meta span{font-size:11.5px;color:#687383;margin-top:2px}
    .spot{padding:8px;min-height:72px}
    .zooms{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
    .zoom-card{min-width:0;padding:10px;border:1px solid #d6dce4;border-radius:10px;background:#fafbfc;display:flex;flex-direction:column;gap:8px}
    .zoom-meta{display:flex;align-items:baseline;justify-content:space-between;gap:8px}.zoom-meta strong{font-size:13px;color:#202730}.zoom-meta span{color:#687383;font-size:11.5px;font-weight:600}
    .zoom-stage{padding:8px}
    img{display:block}.pixel{image-rendering:pixelated}
  </style><h1>SciNexus · 科研枢纽图标校样</h1><p>深空靛蓝 · 月白导航星 · 三向星轨｜深 / 浅背景下真实尺寸与像素放大检查</p><div class="legend"><span>16 px → 16 像素稿</span><span>20 / 24 px → 24 像素稿</span><span>32–40 px → 24 中尺寸稿</span><span>48 px+ → 完整主稿</span></div><div class="cols"><div class="col"><section class="panel"><div class="panel-head"><h2>完整主稿</h2><span class="panel-note">256 px · 深 / 浅底</span></div><div class="hero-stack"><div class="stage dark hero-stage">${image(256)}</div><div class="stage light hero-stage">${image(256)}</div></div></section><section class="panel"><div class="panel-head"><h2>中号预览</h2><span class="panel-note">128 px · 实际尺寸</span></div><div class="pair"><div class="stage dark pair-stage">${image(128)}</div><div class="stage light pair-stage">${image(128)}</div></div></section></div><div class="col"><section class="panel"><div class="panel-head"><h2>真实尺寸</h2><span class="panel-note">深底 / 浅底</span></div><div class="size-list">${actualRows}</div></section></div><div class="col"><section class="panel"><div class="panel-head"><h2>像素放大</h2><span class="panel-note">整数倍 · 非平滑采样</span></div><div class="zooms">${zoomCards}</div></section></div></div>`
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
      const source = size <= tinyCutoff ? smallSvg : size <= compactCutoff ? mediumSvg : fullSvg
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
    await writePreview(icons)
    await fs.rm(outputs.errorLog, { force: true })
    app.exit(0)
  } catch (error) {
    await fs.appendFile(outputs.errorLog, `${error?.stack || error}\n`).catch(() => undefined)
    app.exit(1)
  }
})
