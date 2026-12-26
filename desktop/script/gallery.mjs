import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(SCRIPT_DIR, '..');
const CENTER_DIR = path.join(DESKTOP_DIR, 'src', 'center');
const DEFAULT_OUT_DIR = path.resolve(DESKTOP_DIR, '..', 'docs', 'images');
const VIRTUAL_ORIGIN = 'https://center.ose.invalid';
const CENTER_FILES = ['index.html', 'app.js', 'base.css'];
const PAGE_NAMES = [
  'welcome',
  'examples',
  'research',
  'desktop',
  'models',
  'coop',
  'tools',
  'skills',
  'voice',
  'updates',
];
const OPTIONAL_PAGE_STYLES = new Set(['voice.css', 'updates.css']);
const LANGUAGES = ['zh', 'en'];
const ALLOWED_PREF_KEYS = [
  'language',
  'welcomed',
  'upstreamServices',
  'tray',
  'preventSleep',
  'exportMarkdown',
  'notificationsDefaultOn',
  'projectDelete',
  'skillMentions',
  'fileReveal',
  'ui',
  'voice',
  'coop',
  'projectCoop',
  'tools',
  'updates',
];

const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
  ['.ico', 'image/x-icon'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.ttf', 'font/ttf'],
  ['.otf', 'font/otf'],
]);

const PYTHON_GIF_ENCODER = String.raw`
import json
import sys
from pathlib import Path

from PIL import Image


def main():
    manifest_path = Path(sys.argv[1])
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    target = (int(manifest["width"]), int(manifest["height"]))
    frames = []
    durations = []

    for entry in manifest["frames"]:
        image = Image.open(entry["path"]).convert("RGB")
        if image.size != target:
            image = image.resize(target, Image.Resampling.LANCZOS)
        frames.append(image)
        durations.append(int(entry["duration_ms"]))

    if not frames:
        raise RuntimeError("No frames supplied for GIF encoding")

    sample_indexes = sorted({
        0,
        len(frames) // 2,
        len(frames) - 1,
        *range(0, len(frames), max(1, len(frames) // 8)),
    })
    sample_width = 320
    sample_height = max(1, round(target[1] * sample_width / target[0]))
    strips = []
    for index in sample_indexes:
        strips.append(
            frames[index].resize((sample_width, sample_height), Image.Resampling.LANCZOS)
        )
    sample = Image.new("RGB", (sample_width, sample_height * len(strips)))
    for index, strip in enumerate(strips):
        sample.paste(strip, (0, index * sample_height))
    palette = sample.quantize(
        colors=256,
        method=Image.Quantize.MEDIANCUT,
        dither=Image.Dither.NONE,
    )

    quantized = []
    merged_durations = []
    for image, duration in zip(frames, durations):
        frame = image.quantize(palette=palette, dither=Image.Dither.NONE)
        if quantized and frame.tobytes() == quantized[-1].tobytes():
            merged_durations[-1] += duration
            continue
        quantized.append(frame)
        merged_durations.append(duration)

    output_path = Path(manifest["output"])
    quantized[0].save(
        output_path,
        format="GIF",
        save_all=True,
        append_images=quantized[1:],
        duration=merged_durations,
        loop=0,
        optimize=True,
        disposal=1,
    )

    with Image.open(output_path) as check:
        frame_count = getattr(check, "n_frames", 1)
        info = {
            "width": check.width,
            "height": check.height,
            "frames": frame_count,
            "bytes": output_path.stat().st_size,
        }
    print(json.dumps(info))


if __name__ == "__main__":
    main()
`;

const OVERLAY_CSS = String.raw`
#ose-gallery-demo {
  all: initial !important;
  position: fixed !important;
  left: calc(clamp(204px, 22vw, 236px) + (100vw - clamp(204px, 22vw, 236px)) / 2) !important;
  right: auto !important;
  bottom: 3px !important;
  z-index: 2147483647 !important;
  display: block !important;
  width: max-content !important;
  height: auto !important;
  max-width: none !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  background: none !important;
  box-shadow: none !important;
  transform: translateX(-50%) !important;
  opacity: 1 !important;
  filter: none !important;
  overflow: visible !important;
  pointer-events: none !important;
  user-select: none !important;
}

#ose-gallery-demo .ose-gallery-demo-pill {
  display: flex !important;
  align-items: center !important;
  gap: 6px !important;
  box-sizing: border-box !important;
  white-space: nowrap !important;
  padding: 4px 9px 4px 8px !important;
  border-radius: 999px !important;
  background: #ffffff !important;
  color: #1d2939 !important;
  border: 1px solid #98a2b3 !important;
  box-shadow: 0 6px 16px rgba(16, 24, 40, 0.16) !important;
  font: 600 11px/1.3 "Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "PingFang SC", sans-serif !important;
  letter-spacing: 0.01em !important;
}

#ose-gallery-demo .ose-gallery-demo-dot {
  display: block !important;
  width: 6px !important;
  height: 6px !important;
  border-radius: 50% !important;
  background: #2e90fa !important;
  flex: 0 0 auto !important;
}

#ose-gallery-cursor {
  all: initial !important;
  position: fixed !important;
  left: 0 !important;
  top: 0 !important;
  width: 100vw !important;
  height: 100vh !important;
  z-index: 2147483646 !important;
  display: block !important;
  overflow: visible !important;
  pointer-events: none !important;
}

#ose-gallery-cursor .ose-gallery-cursor-tip {
  pointer-events: none !important;
  filter: drop-shadow(0 2px 3px rgba(16, 24, 40, 0.35)) !important;
}

#ose-gallery-cursor .ose-gallery-cursor-tip path {
  fill: #101828 !important;
  stroke: #ffffff !important;
  stroke-width: 1.5 !important;
  stroke-linejoin: round !important;
}

#ose-gallery-cursor .ose-gallery-cursor-ring {
  fill: rgba(46, 144, 250, 0.16) !important;
  stroke: #1570ef !important;
  stroke-width: 2px !important;
  opacity: 0 !important;
  pointer-events: none !important;
}

#ose-gallery-cursor .ose-gallery-cursor-ring.press {
  opacity: 1 !important;
}
`;

class GalleryError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GalleryError';
  }
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function roundToTen(milliseconds) {
  return Math.max(30, Math.round(milliseconds / 10) * 10);
}

function parseList(value) {
  return value
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function printHelp() {
  console.log(`SciNexus offline gallery renderer

Usage:
  node script/gallery.mjs [options]

Options:
  --pages <list>       Comma list from ${PAGE_NAMES.join(',')} (default: all)
  --langs <list>       Comma list from zh,en (default: both)
  --formats <list>     Comma list from png,gif (default: both)
  --out <dir>          Output directory (default: ../docs/images)
  --width <px>         Static viewport width (default: 1200)
  --height <px>        Static viewport height (default: 800)
  --scale <n>          Static device scale factor (default: 2)
  --gif-width <px>     GIF viewport/output width (default: 1200)
  --gif-height <px>    GIF viewport/output height (default: 800)
  --gif-scale <n>      GIF capture scale before downsample (default: 1.5)
  --chrome <path>      Local Chrome/Chromium executable
  --check              Check center files and headless Chrome
  --engine-check       Check only headless Chrome/CDP
  --allow-missing      Skip pages whose module file is missing
  --allow-console      Do not fail on page console errors
  --verbose            Print page calls and diagnostics
  --keep-temp          Keep the temporary profile/frames
  --help               Show this help

The renderer serves src/center files to a fresh temporary headless Chrome profile
through an in-process CDP route. Every other http(s) request is blocked. No live
browser, app instance, profile, or network endpoint is read or controlled.`);
}

function parseArgs(argv) {
  const options = {
    pages: [...PAGE_NAMES],
    langs: [...LANGUAGES],
    formats: ['png', 'gif'],
    outDir: DEFAULT_OUT_DIR,
    width: 1200,
    height: 800,
    scale: 2,
    gifWidth: 1200,
    gifHeight: 800,
    gifScale: 1.5,
    chrome: process.env.CHROME_PATH || '',
    check: false,
    engineCheck: false,
    allowMissing: false,
    allowConsole: false,
    verbose: false,
    keepTemp: false,
    help: false,
  };

  const numericKeys = new Map([
    ['--width', ['width', 320, 4096]],
    ['--height', ['height', 240, 4096]],
    ['--scale', ['scale', 1, 3]],
    ['--gif-width', ['gifWidth', 320, 2048]],
    ['--gif-height', ['gifHeight', 240, 2048]],
    ['--gif-scale', ['gifScale', 1, 2]],
  ]);

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const next = () => {
      index += 1;
      if (index >= argv.length) {
        throw new GalleryError(`Missing value after ${argument}`);
      }
      return argv[index];
    };

    if (argument === '--help' || argument === '-h') {
      options.help = true;
    } else if (argument === '--check') {
      options.check = true;
    } else if (argument === '--engine-check') {
      options.engineCheck = true;
    } else if (argument === '--allow-missing') {
      options.allowMissing = true;
    } else if (argument === '--allow-console') {
      options.allowConsole = true;
    } else if (argument === '--verbose') {
      options.verbose = true;
    } else if (argument === '--keep-temp') {
      options.keepTemp = true;
    } else if (argument === '--pages') {
      options.pages = parseList(next());
    } else if (argument === '--langs') {
      options.langs = parseList(next());
    } else if (argument === '--formats') {
      options.formats = parseList(next()).flatMap((item) =>
        item === 'all' ? ['png', 'gif'] : [item],
      );
    } else if (argument === '--out') {
      options.outDir = path.resolve(next());
    } else if (argument === '--chrome') {
      options.chrome = path.resolve(next());
    } else if (numericKeys.has(argument)) {
      const [key, minimum, maximum] = numericKeys.get(argument);
      const value = Number(next());
      if (!Number.isFinite(value) || value < minimum || value > maximum) {
        throw new GalleryError(
          `${argument} must be a number between ${minimum} and ${maximum}`,
        );
      }
      options[key] = value;
    } else {
      throw new GalleryError(`Unknown option: ${argument}`);
    }
  }

  for (const page of options.pages) {
    if (!PAGE_NAMES.includes(page)) {
      throw new GalleryError(`Unsupported page "${page}". Choose from ${PAGE_NAMES.join(', ')}`);
    }
  }
  for (const language of options.langs) {
    if (!LANGUAGES.includes(language)) {
      throw new GalleryError(
        `Unsupported language "${language}". Choose from ${LANGUAGES.join(', ')}`,
      );
    }
  }
  for (const format of options.formats) {
    if (!['png', 'gif'].includes(format)) {
      throw new GalleryError(`Unsupported format "${format}". Choose png or gif`);
    }
  }
  options.pages = [...new Set(options.pages)];
  options.langs = [...new Set(options.langs)];
  options.formats = [...new Set(options.formats)];
  if (options.pages.length === 0 || options.langs.length === 0 || options.formats.length === 0) {
    throw new GalleryError('Page, language, and format lists cannot be empty');
  }
  return options;
}

function locateChrome(explicitPath) {
  const candidates = [
    explicitPath,
    process.env.CHROME_PATH,
    process.env.EDGE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new GalleryError(
    'No local Chrome/Chromium found. Pass --chrome <path> or set CHROME_PATH.',
  );
}

function locatePython() {
  const candidates = [process.env.PYTHON, 'python', 'python3'].filter(Boolean);
  for (const candidate of candidates) {
    const probe = spawnSync(
      candidate,
      ['-c', 'import PIL, sys; sys.stdout.write(PIL.__version__)'],
      { encoding: 'utf8', windowsHide: true },
    );
    if (probe.status === 0) {
      return { command: candidate, pillow: probe.stdout.trim() };
    }
  }
  throw new GalleryError(
    'Python with Pillow is required only for GIF encoding. Install Pillow locally or generate PNG with --formats png.',
  );
}

async function findMissingCenterFiles(pages = []) {
  const missing = [];
  for (const file of CENTER_FILES) {
    const absolute = path.join(CENTER_DIR, file);
    const present = await stat(absolute).then(
      (info) => info.isFile(),
      () => false,
    );
    if (!present) {
      missing.push(`src/center/${file}`);
    }
  }
  return { missing, pages };
}

async function pathExists(target) {
  return stat(target).then(
    () => true,
    () => false,
  );
}

class CdpPipe {
  constructor(child) {
    this.child = child;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();
    this.closed = false;
    this.stderr = '';
    this.writeStream = child.stdio[3];
    this.readStream = child.stdio[4];

    if (!this.writeStream || !this.readStream) {
      throw new GalleryError('Chrome remote-debugging pipe descriptors are unavailable');
    }

    child.stderr?.on('data', (chunk) => {
      if (this.stderr.length < 30000) {
        this.stderr += chunk.toString('utf8');
      }
    });
    child.on('exit', (code, signal) => {
      this.fail(
        new GalleryError(
          `Headless Chrome exited (${signal || code || 'unknown'}). ${this.stderr.trim().slice(-1200)}`,
        ),
      );
    });
    child.on('error', (error) => this.fail(error));
    this.writeStream.on('error', (error) => this.fail(error));
    this.readStream.on('error', (error) => this.fail(error));

    let buffered = Buffer.alloc(0);
    this.readStream.on('data', (chunk) => {
      buffered = Buffer.concat([buffered, chunk]);
      let boundary = buffered.indexOf(0);
      while (boundary !== -1) {
        const raw = buffered.subarray(0, boundary).toString('utf8');
        buffered = buffered.subarray(boundary + 1);
        if (raw.trim()) {
          this.handleMessage(raw);
        }
        boundary = buffered.indexOf(0);
      }
    });
  }

  handleMessage(raw) {
    let message;
    try {
      message = JSON.parse(raw);
    } catch (error) {
      this.fail(new GalleryError(`Invalid CDP message: ${error.message}`));
      return;
    }

    if (Object.prototype.hasOwnProperty.call(message, 'id')) {
      const pending = this.pending.get(message.id);
      if (!pending) {
        return;
      }
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) {
        pending.reject(
          new GalleryError(
            `${pending.method}: ${message.error.message || JSON.stringify(message.error)}`,
          ),
        );
      } else {
        pending.resolve(message.result || {});
      }
      return;
    }

    for (const listener of [...this.listeners]) {
      try {
        const result = listener(message);
        if (result && typeof result.catch === 'function') {
          result.catch(() => {});
        }
      } catch {
        // A listener is isolated so one page event cannot stop the CDP reader.
      }
    }
  }

  on(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  send(method, params = {}, sessionId = undefined, timeoutMs = 45000) {
    if (this.closed) {
      return Promise.reject(new GalleryError(`CDP connection is closed before ${method}`));
    }
    const id = this.nextId;
    this.nextId += 1;
    const message = { id, method, params };
    if (sessionId) {
      message.sessionId = sessionId;
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new GalleryError(`CDP timeout after ${timeoutMs} ms: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      this.writeStream.write(`${JSON.stringify(message)}\0`);
    });
  }

  fail(error) {
    if (this.closed) {
      return;
    }
    this.closed = true;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  async close() {
    if (!this.closed) {
      try {
        await Promise.race([this.send('Browser.close', {}, undefined, 1500), delay(1600)]);
      } catch {
        // Browser.close commonly closes the pipe before replying.
      }
    }
    if (this.child.exitCode === null) {
      await Promise.race([
        new Promise((resolve) => this.child.once('exit', resolve)),
        delay(1800),
      ]);
    }
    if (this.child.exitCode === null && this.child.pid) {
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/PID', String(this.child.pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
        });
      } else {
        try {
          this.child.kill('SIGKILL');
        } catch {
          // Ignore a process that exited between checks.
        }
      }
    }
    this.closed = true;
    this.writeStream?.destroy();
    this.readStream?.destroy();
  }
}

class ChromeEngine {
  constructor(cdp, profileDir) {
    this.cdp = cdp;
    this.profileDir = profileDir;
  }

  static async launch(chromePath, profileDir) {
    const args = [
      '--headless=new',
      '--remote-debugging-pipe',
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-background-mode',
      '--disable-component-update',
      '--disable-component-extensions-with-background-pages',
      '--disable-sync',
      '--disable-extensions',
      '--disable-default-apps',
      '--disable-client-side-phishing-detection',
      '--disable-domain-reliability',
      '--disable-breakpad',
      '--disable-crash-reporter',
      '--disable-features=Translate,OptimizationHints,MediaRouter,AutofillServerCommunication,CertificateTransparencyComponentUpdater,InterestFeedContentSuggestions,CalculateNativeWinOcclusion',
      '--metrics-recording-only',
      '--safebrowsing-disable-auto-update',
      '--no-pings',
      '--dns-prefetch-disable',
      '--host-resolver-rules=MAP * ~NOTFOUND',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-color-profile=srgb',
      '--disable-lcd-text',
      '--lang=zh-CN',
      '--window-size=1200,800',
      'about:blank',
    ];
    const child = spawn(chromePath, args, {
      stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const cdp = new CdpPipe(child);
    try {
      await cdp.send('Browser.getVersion', {}, undefined, 20000);
    } catch (error) {
      await cdp.close();
      throw new GalleryError(
        `Unable to start headless Chrome through the offline pipe: ${error.message}`,
      );
    }
    return new ChromeEngine(cdp, profileDir);
  }

  async createPage({ centerDir = CENTER_DIR, verbose = false } = {}) {
    const { targetId } = await this.cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await this.cdp.send('Target.attachToTarget', {
      targetId,
      flatten: true,
    });
    const page = new PageSession(this, targetId, sessionId, centerDir, verbose);
    await page.initialize();
    return page;
  }

  close() {
    return this.cdp.close();
  }
}

class PageSession {
  constructor(engine, targetId, sessionId, centerDir, verbose) {
    this.engine = engine;
    this.targetId = targetId;
    this.sessionId = sessionId;
    this.centerDir = path.resolve(centerDir);
    this.runtimeDir = path.resolve(centerDir, '..', 'runtime');
    this.splashDir = path.resolve(centerDir, '..', 'splash');
    this.verbose = verbose;
    this.listeners = new Map();
    this.waiters = new Set();
    this.exceptions = [];
    this.consoleErrors = [];
    this.logErrors = [];
    this.blockedRequests = [];
    this.missingFiles = [];
    this.securityErrors = [];
    this.closed = false;

    this.disconnect = engine.cdp.on((message) => {
      if (message.sessionId === this.sessionId) {
        this.handleEvent(message);
      }
    });
    this.on('Fetch.requestPaused', (params) => this.serveRequest(params));
  }

  on(method, listener) {
    if (!this.listeners.has(method)) {
      this.listeners.set(method, new Set());
    }
    this.listeners.get(method).add(listener);
    return () => this.listeners.get(method)?.delete(listener);
  }

  handleEvent(message) {
    const parameters = message.params || {};
    if (message.method === 'Runtime.exceptionThrown') {
      const details = parameters.exceptionDetails || {};
      const text =
        details.exception?.description || details.text || 'Unhandled runtime exception';
      this.exceptions.push(text);
    } else if (message.method === 'Runtime.consoleAPICalled' && parameters.type === 'error') {
      const text = (parameters.args || [])
        .map((argument) => argument.value ?? argument.description ?? '')
        .filter(Boolean)
        .join(' ');
      if (text) {
        this.consoleErrors.push(text);
      }
    } else if (message.method === 'Log.entryAdded') {
      const entry = parameters.entry || {};
      if (entry.level === 'error') {
        const source = entry.url ? ` (${entry.url})` : '';
        if (!String(entry.url || '').includes('favicon.ico')) {
          this.logErrors.push(`${entry.text || 'Browser log error'}${source}`);
        }
      }
    }

    for (const waiter of [...this.waiters]) {
      if (waiter.method !== message.method) {
        continue;
      }
      if (waiter.predicate && !waiter.predicate(parameters)) {
        continue;
      }
      clearTimeout(waiter.timer);
      this.waiters.delete(waiter);
      waiter.resolve(parameters);
    }

    const handlers = this.listeners.get(message.method);
    if (handlers) {
      for (const listener of [...handlers]) {
        Promise.resolve()
          .then(() => listener(parameters))
          .catch((error) => {
            if (!this.closed) {
              this.exceptions.push(`Event handler ${message.method}: ${error.message}`);
            }
          });
      }
    }
  }

  waitFor(method, predicate = null, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const waiter = {
        method,
        predicate,
        resolve,
        timer: setTimeout(() => {
          this.waiters.delete(waiter);
          reject(new GalleryError(`Timed out waiting for ${method}`));
        }, timeoutMs),
      };
      this.waiters.add(waiter);
    });
  }

  async initialize() {
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Log.enable');
    await this.send('Network.enable');
    await this.send('Fetch.enable', {
      patterns: [{ urlPattern: '*', requestStage: 'Request' }],
    });
  }

  send(method, params = {}) {
    return this.engine.cdp.send(method, params, this.sessionId);
  }

  async serveRequest(params) {
    const request = params.request || {};
    const requestUrl = request.url || '';
    const requestId = params.requestId;
    if (!requestId) {
      return;
    }

    let parsed;
    try {
      parsed = new URL(requestUrl);
    } catch {
      parsed = null;
    }

    if (!parsed || parsed.origin !== VIRTUAL_ORIGIN || request.method !== 'GET') {
      this.blockedRequests.push(requestUrl);
      await this.send('Fetch.failRequest', {
        requestId,
        errorReason: 'BlockedByClient',
      }).catch(() => {});
      return;
    }

    if (parsed.pathname === '/__gallery__/overlay.css') {
      await this.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: 200,
        responseHeaders: [
          { name: 'Content-Type', value: 'text/css; charset=utf-8' },
          { name: 'Cache-Control', value: 'no-store' },
        ],
        body: Buffer.from(OVERLAY_CSS).toString('base64'),
      });
      if (this.verbose) {
        console.log('  [gallery] /__gallery__/overlay.css');
      }
      return;
    }

    let baseDir = this.centerDir;
    let relativePath = '';
    let prefix = '';
    try {
      const pathname = decodeURIComponent(parsed.pathname);
      if (pathname === '/center' || pathname === '/center/') {
        baseDir = this.centerDir;
        relativePath = 'index.html';
        prefix = '/center/';
      } else if (pathname.startsWith('/center/')) {
        baseDir = this.centerDir;
        relativePath = pathname.slice('/center/'.length);
        prefix = '/center/';
      } else if (pathname === '/coop/guidance.mjs') {
        baseDir = path.resolve(this.centerDir, '..', 'coop');
        relativePath = 'guidance.mjs';
        prefix = '/coop/';
      } else if (pathname.startsWith('/runtime/')) {
        baseDir = this.runtimeDir;
        relativePath = pathname.slice('/runtime/'.length);
        prefix = '/runtime/';
      } else if (pathname.startsWith('/splash/')) {
        baseDir = this.splashDir;
        relativePath = pathname.slice('/splash/'.length);
        prefix = '/splash/';
      } else if (pathname === '/favicon.ico') {
        await this.send('Fetch.fulfillRequest', {
          requestId,
          responseCode: 204,
          responseHeaders: [],
          body: '',
        }).catch(() => {});
        return;
      } else {
        this.missingFiles.push(pathname);
        await this.send('Fetch.fulfillRequest', {
          requestId,
          responseCode: 404,
          responseHeaders: [{ name: 'Content-Type', value: 'text/plain; charset=utf-8' }],
          body: Buffer.from(`Unsupported local gallery path: ${pathname}`).toString('base64'),
        }).catch(() => {});
        return;
      }
    } catch {
      this.securityErrors.push(requestUrl);
      await this.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: 400,
        responseHeaders: [{ name: 'Content-Type', value: 'text/plain; charset=utf-8' }],
        body: Buffer.from('Bad request path').toString('base64'),
      }).catch(() => {});
      return;
    }

    const absolutePath = path.resolve(baseDir, relativePath);
    const outside = path.relative(baseDir, absolutePath);
    if (outside.startsWith('..') || path.isAbsolute(outside)) {
      this.securityErrors.push(requestUrl);
      await this.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: 403,
        responseHeaders: [{ name: 'Content-Type', value: 'text/plain; charset=utf-8' }],
        body: Buffer.from('Forbidden').toString('base64'),
      }).catch(() => {});
      return;
    }

    try {
      const body = await readFile(absolutePath);
      const extension = path.extname(absolutePath).toLowerCase();
      const contentType = MIME_TYPES.get(extension) || 'application/octet-stream';
      await this.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: 200,
        responseHeaders: [
          { name: 'Content-Type', value: contentType },
          { name: 'Cache-Control', value: 'no-store' },
        ],
        body: body.toString('base64'),
      });
      if (this.verbose) {
        console.log(`  [local] ${parsed.pathname}`);
      }
    } catch (error) {
      if (error?.code !== 'ENOENT' && error?.code !== 'EISDIR') {
        throw error;
      }
      if (
        error?.code === 'ENOENT' &&
        prefix === '/center/' &&
        OPTIONAL_PAGE_STYLES.has(relativePath)
      ) {
        await this.send('Fetch.fulfillRequest', {
          requestId,
          responseCode: 200,
          responseHeaders: [
            { name: 'Content-Type', value: 'text/css; charset=utf-8' },
            { name: 'Cache-Control', value: 'no-store' },
          ],
          body: '',
        }).catch(() => {});
        return;
      }
      const displayPath = `${prefix}${relativePath}`;
      this.missingFiles.push(displayPath);
      await this.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: 404,
        responseHeaders: [{ name: 'Content-Type', value: 'text/plain; charset=utf-8' }],
        body: Buffer.from(`Missing local center file: ${displayPath}`).toString('base64'),
      }).catch(() => {});
    }
  }

  async navigate(url) {
    const loaded = this.waitFor('Page.loadEventFired', null, 25000);
    const result = await this.send('Page.navigate', { url });
    if (result.errorText) {
      throw new GalleryError(`Navigation failed for ${url}: ${result.errorText}`);
    }
    await loaded;
  }

  async evaluate(expression) {
    const response = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (response.exceptionDetails) {
      const details = response.exceptionDetails;
      const message =
        details.exception?.description || details.text || 'Evaluation threw an exception';
      throw new GalleryError(message);
    }
    return response.result?.value;
  }

  async close() {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.disconnect();
    for (const waiter of this.waiters) {
      clearTimeout(waiter.timer);
    }
    this.waiters.clear();
    await this.engine.cdp
      .send('Target.closeTarget', { targetId: this.targetId })
      .catch(() => {});
  }
}

async function buildToolsSnapshot(language) {
  const project = 'X:\\OSE-Demo\\membrane-dynamics';
  const profileRoot = 'X:\\OSE-Demo\\profile';
  const toolsRoot = `${profileRoot}\\tools`;
  const rLibrary = `${toolsRoot}\\r-library`;
  const defaultVenvDir = `${toolsRoot}\\venv`;
  const projectVenvDir = `${project}\\.venv`;
  const basePython = 'X:\\OSE-Demo\\Python\\python.exe';
  const defaultPython = `${defaultVenvDir}\\Scripts\\python.exe`;
  const projectPython = `${projectVenvDir}\\Scripts\\python.exe`;
  const toolsSettings = {
    version: 1,
    needs: ['python-data', 'references', 'reproducibility'],
    pythonEnv: 'default',
    torch: 'auto',
    customPaths: [],
    activeProjectVenv: '',
  };

  let catalogModule;
  let catalog;
  try {
    catalogModule = await import(
      pathToFileURL(path.join(CENTER_DIR, 'tools-catalog.mjs')).href
    );
    catalog = catalogModule.buildCatalog({
      defaultVenvPath: defaultVenvDir,
      projectVenvPath: projectVenvDir,
      rLibraryPath: rLibrary,
    });
    if (
      !catalog ||
      !catalogModule.PYTHON_GROUPS ||
      !catalogModule.PYTHON_GROUPS['python-core'] ||
      !catalogModule.PYTHON_GROUPS['r-packages'] ||
      !Array.isArray(catalog.tools)
    ) {
      return null;
    }
  } catch {
    return null;
  }

  const envInfo = {
    kind: 'default-venv',
    path: defaultVenvDir,
    executable: defaultPython,
    version: '3.12.7',
    project: null,
  };
  const versions = {
    'python-core': ['2.1.3', '2.2.3', '1.15.1', '3.9.2', '0.13.2', '3.1.5'],
    'python-ml': ['1.6.1', '0.14.4'],
    'python-notebook': ['4.3.4', '6.29.5', '5.10.4'],
  };
  const pythonGroup = (id) => {
    const definition = catalogModule.PYTHON_GROUPS[id];
    const packages = {};
    const presentVersions = versions[id] || [];
    definition.packages.forEach((name, index) => {
      const version = presentVersions[index] || null;
      packages[name] = { present: Boolean(version), version };
    });
    const missing = definition.packages.filter((name) => !packages[name].present);
    const presentCount = definition.packages.length - missing.length;
    return {
      status: missing.length ? (presentCount ? 'partial' : 'missing') : 'ok',
      version: presentVersions.join(', ') || null,
      packageCount: definition.packages.length,
      presentCount,
      packages,
      missing,
      environment: envInfo,
      error: null,
    };
  };
  const missingGroup = (id, extra = {}) => {
    const definition = catalogModule.PYTHON_GROUPS[id];
    const packages = {};
    for (const name of definition.packages) {
      packages[name] = { present: false, version: null };
    }
    return {
      status: 'missing',
      version: null,
      packageCount: definition.packages.length,
      presentCount: 0,
      packages,
      missing: [...definition.packages],
      environment: envInfo,
      error: null,
      ...extra,
    };
  };

  const detectedTools = {
    python: {
      status: 'ok',
      version: '3.12.7',
      executable: basePython,
      prefixArgs: [],
      supported: true,
      minimum: '3.10+',
      candidates: [
        {
          path: basePython,
          prefixArgs: [],
          detected: true,
          version: '3.12.7',
          supported: true,
          error: null,
        },
      ],
    },
    'python-core': pythonGroup('python-core'),
    'python-ml': pythonGroup('python-ml'),
    'python-notebook': pythonGroup('python-notebook'),
    pytorch: missingGroup('pytorch', {
      torchVariant: null,
      cudaAvailable: null,
    }),
    r: { status: 'missing', version: null, executable: null },
    'r-packages': missingGroup('r-packages', {
      library: rLibrary,
      error: 'Rscript not found',
    }),
    zotero: {
      status: 'ok',
      version: '7.0.15',
      executable: 'X:\\OSE-Demo\\Zotero\\zotero.exe',
    },
    bbt: {
      status: 'ok',
      version: '7.0.15',
      profilesFound: 1,
      matchedProfiles: ['X:\\OSE-Demo\\Zotero\\Profiles\\demo'],
      zoteroDetected: true,
    },
    latex: {
      status: 'partial',
      version: '2025',
      engine: 'xelatex',
      commands: {
        xelatex: { found: true, ok: true, path: 'X:\\OSE-Demo\\TeX\\xelatex.exe', version: '2025' },
        pdflatex: { found: true, ok: true, path: 'X:\\OSE-Demo\\TeX\\pdflatex.exe', version: '2025' },
        biber: { found: false, ok: false, path: null, version: null },
        latexmk: { found: true, ok: true, path: 'X:\\OSE-Demo\\TeX\\latexmk.exe', version: '4.85' },
      },
      extras: {},
      missing: ['biber'],
    },
    pandoc: {
      status: 'ok',
      version: '3.6.4',
      executable: 'X:\\OSE-Demo\\Pandoc\\pandoc.exe',
      error: null,
    },
    poppler: {
      status: 'ok',
      version: '24.08.0',
      executable: 'X:\\OSE-Demo\\Poppler\\pdftotext.exe',
    },
    git: {
      status: 'ok',
      version: '2.47.1',
      executable: 'X:\\OSE-Demo\\Git\\cmd\\git.exe',
      error: null,
    },
    pwsh: {
      status: 'ok',
      version: '7.5.4',
      executable: 'X:\\OSE-Demo\\PowerShell\\7\\pwsh.exe',
      error: null,
    },
  };

  const summary = { ok: 0, partial: 0, missing: 0, unknown: 0, total: catalog.tools.length };
  for (const tool of catalog.tools) {
    const status = detectedTools[tool.id]?.status;
    if (Object.prototype.hasOwnProperty.call(summary, status)) {
      summary[status] += 1;
    }
  }

  const defaultVenv = {
    path: defaultVenvDir,
    exists: true,
    usable: true,
    ready: true,
    python: defaultPython,
    version: '3.12.7',
    pipVersion: '25.0',
    error: null,
    project: null,
    kind: 'default-venv',
  };
  const projectVenv = {
    path: projectVenvDir,
    exists: true,
    usable: true,
    ready: true,
    python: projectPython,
    version: '3.12.7',
    pipVersion: '25.0',
    error: null,
    project,
    kind: 'project-venv',
  };
  const detection = {
    scannedAt: '2026-12-20T01:30:00.000Z',
    platform: 'win32',
    tools: detectedTools,
    environments: {
      root: toolsRoot,
      defaultVenv,
      projectVenv,
      activeProjectVenv: null,
      active: { ...envInfo },
      basePython: {
        status: 'ok',
        version: '3.12.7',
        executable: basePython,
        supported: true,
        minimum: '3.10+',
      },
      rLibrary: { path: rLibrary, exists: false },
      customPaths: [],
      gpu: {
        status: 'ok',
        present: true,
        gpus: [{ name: 'Demo GPU 12 GB', memoryMb: 12288, driver: '570.12' }],
        driverVersion: '570.12',
        recommended: 'cu128',
        executable: 'X:\\OSE-Demo\\NVIDIA\\nvidia-smi.exe',
        detail: null,
      },
    },
    summary,
    project,
    settings: toolsSettings,
  };
  return {
    catalog,
    detection,
    settings: toolsSettings,
    jobs: { activeJob: null, lastJob: null },
    project,
    profileRoot,
    language,
  };
}

function buildSyntheticModelsOverview(zh) {
  const relayName = zh ? '合成模型连接（示例）' : 'Synthetic model relay (demo)';
  const legacyName = zh ? '喜鹊连接器' : 'Magpie connector';
  const relayURL = 'https://relay.demo.invalid/v1';
  const legacyURL = 'http://127.0.0.1:49998/v1';
  const common = {
    cost: null,
    costKnown: false,
    npm: '',
    managed: true,
    removable: true,
    supportsEffortEdit: true,
    testable: true,
    testUnsupportedReason: '',
  };
  return {
    ok: true,
    generatedAt: '2026-12-20T01:30:00.000Z',
    providers: [
      {
        id: 'demo-relay',
        name: relayName,
        baseURL: relayURL,
        kind: 'custom',
        managed: true,
        removable: true,
        modelCount: 2,
      },
      {
        id: 'demo-magpie-legacy',
        name: legacyName,
        baseURL: legacyURL,
        kind: 'magpie',
        managed: true,
        removable: true,
        modelCount: 1,
      },
    ],
    models: [
      {
        id: 'demo-relay/demo-aurora-2-pro',
        providerId: 'demo-relay',
        providerName: relayName,
        modelId: 'demo-aurora-2-pro',
        apiModelId: 'demo-aurora-2-pro',
        name: zh ? '合成极光 Pro（示例备注）' : 'Synthetic Aurora Pro (demo alias)',
        efforts: ['low', 'medium', 'high', 'xhigh'],
        effortsKnown: true,
        vision: true,
        visionKnown: true,
        tools: true,
        toolsKnown: true,
        reasoning: true,
        reasoningKnown: true,
        context: 128000,
        contextKnown: true,
        output: 16384,
        outputKnown: true,
        baseURL: relayURL,
        kind: 'custom',
        modalities: { input: ['text', 'image'], output: ['text'] },
        ...common,
      },
      {
        id: 'demo-relay/demo-unknown-model',
        providerId: 'demo-relay',
        providerName: relayName,
        modelId: 'demo-unknown-model',
        apiModelId: 'demo-unknown-model',
        name: 'demo-unknown-model',
        efforts: [],
        effortsKnown: false,
        vision: false,
        visionKnown: false,
        tools: false,
        toolsKnown: false,
        reasoning: false,
        reasoningKnown: false,
        context: null,
        contextKnown: false,
        output: null,
        outputKnown: false,
        baseURL: relayURL,
        kind: 'custom',
        modalities: { input: ['text'], output: ['text'] },
        ...common,
      },
      {
        id: 'demo-magpie-legacy/demo-local-model',
        providerId: 'demo-magpie-legacy',
        providerName: legacyName,
        modelId: 'demo-local-model',
        apiModelId: 'demo-local-model',
        name: zh ? '旧版兼容模型（示例）' : 'Legacy-compatible model (demo)',
        efforts: ['low', 'medium'],
        effortsKnown: true,
        vision: false,
        visionKnown: true,
        tools: false,
        toolsKnown: true,
        reasoning: false,
        reasoningKnown: true,
        context: 8192,
        contextKnown: true,
        output: 2048,
        outputKnown: true,
        baseURL: legacyURL,
        kind: 'magpie',
        modalities: { input: ['text'], output: ['text'] },
        ...common,
      },
    ],
  };
}

function buildSyntheticModelsDiscovery() {
  return {
    ok: true,
    baseURL: 'https://relay.demo.invalid/v1',
    connector: 'custom',
    metadataAvailable: true,
    models: [
      {
        id: 'demo-aurora-2-pro',
        name: 'demo-aurora-2-pro',
        vision: true,
        visionKnown: true,
        tools: true,
        toolsKnown: true,
        efforts: ['low', 'medium', 'high'],
        effortsKnown: true,
        reasoning: true,
        reasoningKnown: true,
        context: 128000,
        contextKnown: true,
        output: 16384,
        outputKnown: true,
      },
      {
        id: 'demo-unknown-model',
        name: 'demo-unknown-model',
        vision: null,
        visionKnown: false,
        tools: null,
        toolsKnown: false,
        efforts: null,
        effortsKnown: false,
        reasoning: null,
        reasoningKnown: false,
        context: null,
        contextKnown: false,
        output: null,
        outputKnown: false,
      },
    ],
  };
}

function buildSyntheticSkills(zh) {
  const text = (zhText, enText) => (zh ? zhText : enText);
  const templateLabel = (zhText, enText) => ({ zh: zhText, en: enText });
  return {
    ok: true,
    skills: [
      {
        name: 'demo-evidence-map',
        description: text(
          '合成示例：把检索记录、证据表与初步结论整理成可核查的文献地图。',
          'Synthetic demo: organize search logs, evidence tables, and preliminary findings into a verifiable map.',
        ),
        summary: text('文献证据梳理（合成示例）', 'Evidence mapping (synthetic demo)'),
        category: text('文献调研', 'Literature'),
        tags: [text('文献', 'literature'), text('证据', 'evidence'), 'demo'],
        origin: 'user',
        enabled: true,
        internal: false,
        disabledBy: '',
        permissionAction: 'allow',
        catalogStatus: 'ok',
        recommended: true,
        lockReason: '',
        canToggle: true,
        editable: true,
        removable: true,
        template: null,
      },
      {
        name: 'demo-repro-check',
        description: text(
          '合成示例：逐项核对数据、脚本与结果，列出可复现性问题。',
          'Synthetic demo: check data, scripts, and results item by item and list reproducibility issues.',
        ),
        summary: text('可复现性检查（合成示例）', 'Reproducibility check (synthetic demo)'),
        category: text('质量控制', 'Quality'),
        tags: [text('复现', 'reproducibility'), text('复核', 'review'), 'demo'],
        origin: 'default',
        enabled: true,
        internal: false,
        disabledBy: '',
        permissionAction: 'allow',
        catalogStatus: 'ok',
        recommended: false,
        lockReason: '',
        canToggle: true,
        editable: false,
        removable: false,
        template: {
          label: templateLabel('合成模板：复现检查', 'Demo template: Reproducibility check'),
          summary: templateLabel('用于演示预置模板标签。', 'Used to demonstrate preset template labels.'),
          aliases: ['demo', 'repro'],
          order: 10,
        },
      },
      {
        name: 'demo-data-audit',
        description: text(
          '合成示例：检查表格字段、缺失值和单位标注，输出待确认清单。',
          'Synthetic demo: inspect table fields, missing values, and units, then return a checklist.',
        ),
        summary: text('数据表检查（合成示例）', 'Data table audit (synthetic demo)'),
        category: text('数据处理', 'Data'),
        tags: [text('数据', 'data'), text('表格', 'tables'), 'demo'],
        origin: 'installed',
        enabled: false,
        internal: false,
        disabledBy: '',
        permissionAction: 'allow',
        catalogStatus: 'ok',
        recommended: false,
        lockReason: '',
        canToggle: true,
        editable: false,
        removable: true,
        template: null,
      },
      {
        name: 'demo-project-locked',
        description: text(
          '合成示例：由当前项目设置停用的技能，用于展示锁定状态。',
          'Synthetic demo: disabled by the current project settings to demonstrate the locked state.',
        ),
        summary: text('项目锁定示例', 'Project-locked demo'),
        category: text('项目', 'Project'),
        tags: ['demo', text('项目', 'project')],
        origin: 'project',
        enabled: false,
        internal: false,
        disabledBy: 'project',
        permissionAction: 'allow',
        catalogStatus: 'ok',
        recommended: false,
        lockReason: 'project',
        canToggle: false,
        editable: false,
        removable: false,
        template: null,
      },
    ],
    templates: [
      {
        name: 'demo-template-evidence',
        label: templateLabel('合成模板：证据地图', 'Demo template: Evidence map'),
        summary: templateLabel('用于展示模板区（合成示例）。', 'A synthetic entry for the templates panel.'),
        aliases: ['demo', 'evidence'],
        order: 10,
        present: true,
        enabled: true,
        lockReason: '',
      },
      {
        name: 'demo-template-repro',
        label: templateLabel('合成模板：复现检查', 'Demo template: Reproducibility check'),
        summary: templateLabel('用于展示可恢复模板（合成示例）。', 'A restorable synthetic template entry.'),
        aliases: ['demo', 'repro'],
        order: 20,
        present: false,
        enabled: false,
        lockReason: '',
      },
    ],
  };
}

function buildSyntheticUpdates(zh, appVersion, runtimeVersion) {
  const updates = {
    owner: 'synthetic-demo',
    repo: 'ose-enhanced-demo',
    checkOnStartup: true,
  };
  return {
    appVersion,
    runtimeVersion,
    profile: 'X:\\OSE-Demo\\profile',
    updates,
    channelState: 'configured',
    invalidField: '',
    result: {
      status: 'available',
      relation: 'newer',
      checkedAt: '2026-12-20T01:30:00.000Z',
      release: {
        version: '0.2.0',
        tag: 'v0.2.0',
        name: zh ? '合成示例：早期预览' : 'Synthetic demo: earlier preview',
        notes: zh
          ? '这是一条完全虚构的发布说明，仅用于离线截图演示。\n- 合成条目 A\n- 合成条目 B'
          : 'This is entirely fictional release text for offline gallery rendering.\n- Synthetic item A\n- Synthetic item B',
        notesTruncated: false,
        publishedAt: '2026-12-18T08:00:00.000Z',
        pageUrl:
          'https://github.com/synthetic-demo/ose-enhanced-demo/releases/tag/v0.2.0',
      },
    },
  };
}

async function buildDemoState(language, pageName) {
  const zh = language === 'zh';
  const project = 'X:\\OSE-Demo\\membrane-dynamics';
  const folder = 'X:\\OSE-Demo\\references';
  const workspaceName = zh ? '膜蛋白动力学（示例）' : 'Membrane Dynamics (demo)';
  const policy = {
    enabled: pageName === 'coop' || pageName === 'tools',
    preset: 'balanced',
    roles: [
      {
        name: zh ? '调研员' : 'Researcher',
        description: zh
          ? '检索文献与资料、提取证据并标注来源；只提交可核查的材料。'
          : 'Searches sources, extracts evidence, and records citations; returns verifiable material only.',
        model: 'demo/aurora-2-fast',
        effort: 'medium',
        backup: 'demo/orion-reason',
      },
      {
        name: zh ? '执行者' : 'Implementer',
        description: zh
          ? '实现代码、运行计算或处理数据；对同一可变文件只保留一个写入者。'
          : 'Writes code, runs calculations, or processes data; one writer per mutable file.',
        model: 'demo/aurora-2-pro',
        effort: 'high',
        backup: 'demo/orion-lite',
      },
      {
        name: zh ? '复核员' : 'Reviewer',
        description: zh
          ? '独立核对事实、计算与实现，优先使用不同模型；不重复执行者的工作。'
          : 'Independently checks facts, calculations, and implementations with a different model when possible.',
        model: 'demo/orion-reason',
        effort: 'high',
        backup: 'demo/aurora-2-fast',
      },
      {
        name: zh ? '写作整合' : 'Synthesizer',
        description: zh
          ? '把已核验的材料组织为文档或报告；不改写未经验证的结论。'
          : 'Turns verified material into documents or reports without inventing unverified conclusions.',
        model: 'demo/aurora-2-pro',
        effort: 'medium',
        backup: 'demo/orion-reason',
      },
    ],
    maxParallel: 2,
    maxTasks: 6,
    budget: 12,
  };
  const models = [
    {
      id: 'demo/aurora-2-pro',
      name: 'Aurora 2 Pro',
      efforts: ['low', 'medium', 'high', 'xhigh'],
      vision: true,
      tools: true,
    },
    {
      id: 'demo/aurora-2-fast',
      name: 'Aurora 2 Fast',
      efforts: ['low', 'medium', 'high'],
      vision: false,
      tools: true,
    },
    {
      id: 'demo/orion-reason',
      name: 'Orion Reason',
      efforts: ['medium', 'high', 'xhigh'],
      vision: true,
      tools: true,
    },
    {
      id: 'demo/orion-lite',
      name: 'Orion Lite',
      efforts: ['low', 'medium', 'high'],
      vision: false,
      tools: true,
    },
    {
      id: 'local/tide-8b',
      name: 'Tide 8B (Local)',
      efforts: [''],
      vision: false,
      tools: false,
    },
  ];
  let appVersion = '0.4.0';
  let runtimeVersion = '2.0.156';
  try {
    const updatesModule = await import(
      pathToFileURL(path.join(CENTER_DIR, 'updates.mjs')).href
    );
    appVersion = updatesModule.APP_VERSION || appVersion;
    runtimeVersion = updatesModule.RUNTIME_VERSION || runtimeVersion;
  } catch {
    // Keep the known baseline when the updates module is unavailable.
  }
  const updatesSnapshot = buildSyntheticUpdates(zh, appVersion, runtimeVersion);
  const prefs = {
    language,
    welcomed: pageName !== 'welcome',
    upstreamServices: false,
    tray: true,
    preventSleep: true,
    exportMarkdown: true,
    notificationsDefaultOn: true,
    projectDelete: true,
    skillMentions: true,
    fileReveal: true,
    ui: { zoom: 1.3, terminalFontSize: 12 },
    voice: {
      enabled: false,
      language: zh ? 'zh' : 'en',
      url: 'http://127.0.0.1:49999/v1',
      model: 'demo/transcribe-small',
    },
    coop: policy,
    projectCoop: { [project]: structuredClone(policy) },
    tools: {
      version: 1,
      needs: ['python-data', 'references', 'reproducibility'],
      pythonEnv: 'default',
      torch: 'auto',
      customPaths: [],
      activeProjectVenv: '',
    },
    updates: structuredClone(updatesSnapshot.updates),
  };
  const toolsSnapshot = await buildToolsSnapshot(language);
  return {
    prefs,
    models,
    modelsOverview: buildSyntheticModelsOverview(zh),
    modelsDiscovery: buildSyntheticModelsDiscovery(),
    skillsData: buildSyntheticSkills(zh),
    voiceKey: { available: true, stored: false, readable: false },
    updatesSnapshot,
    toolsSnapshot,
    shell: {
      ready: true,
      version: '7.5.4',
      executable: 'X:\\OSE-Demo\\PowerShell\\7\\pwsh.exe',
      winget: true,
      restart: false,
    },
    demo: {
      project,
      folder,
      workspaceName,
      language,
      createdBy: 'gallery.mjs synthetic demo state',
    },
  };
}

function buildInitScript({ state, language, pageName, cursor }) {
  const boot = JSON.stringify({
    prefs: state.prefs,
    models: state.models,
    modelsOverview: state.modelsOverview,
    modelsDiscovery: state.modelsDiscovery,
    skillsData: state.skillsData,
    voiceKey: state.voiceKey,
    updatesSnapshot: state.updatesSnapshot,
    toolsSnapshot: state.toolsSnapshot,
    shell: state.shell,
    demo: state.demo,
    language,
    pageName,
    cursor,
    allowedKeys: ALLOWED_PREF_KEYS,
  });

  return `(() => {
  'use strict';
  const boot = ${boot};
  const zh = boot.language === 'zh';
  const clone = (value) => value === undefined ? undefined : structuredClone(value);
  const gallery = window.__OSE_GALLERY__ = {
    page: boot.pageName,
    language: boot.language,
    calls: [],
    fallbackActions: [],
    restartRequested: false,
    closeRequested: false,
    workspaceRequested: false,
    undoDepth: 0,
  };
  let current = clone(boot.prefs);
  const history = [];
  const pageListeners = new Set();
  const allowedKeys = new Set(boot.allowedKeys);
  const modelsOverview = clone(boot.modelsOverview);
  let skillsData = clone(boot.skillsData);
  const updatesState = clone(boot.updatesSnapshot);
  const voiceKey = clone(boot.voiceKey);

  const savePrefs = (patch) => {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new TypeError('prefs.save expects an object patch');
    }
    for (const key of Object.keys(patch)) {
      if (!allowedKeys.has(key)) {
        throw new Error('gallery: unsupported preference key ' + key);
      }
    }
    history.push(clone(current));
    if (history.length > 20) history.shift();
    current = { ...current, ...clone(patch) };
    gallery.undoDepth = history.length;
    return clone(current);
  };

  function voiceSnapshot() {
    const source = current.voice && typeof current.voice === 'object' ? current.voice : {};
    return {
      enabled: source.enabled === true,
      language: typeof source.language === 'string' && source.language ? source.language : 'zh',
      url: typeof source.url === 'string' ? source.url : '',
      model: typeof source.model === 'string' ? source.model : '',
    };
  }

  function updateUpdatesChannelState() {
    const source = current.updates && typeof current.updates === 'object' ? current.updates : {};
    const owner = typeof source.owner === 'string' ? source.owner.trim() : '';
    const repo = typeof source.repo === 'string' ? source.repo.trim() : '';
    updatesState.updates = {
      owner,
      repo,
      checkOnStartup: source.checkOnStartup !== false,
    };
    if (!owner && !repo) {
      updatesState.channelState = 'unconfigured';
      updatesState.invalidField = '';
    } else if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(owner)) {
      updatesState.channelState = 'invalid';
      updatesState.invalidField = 'owner';
    } else if (!/^[A-Za-z0-9._-]{1,100}$/.test(repo) || repo === '.' || repo === '..') {
      updatesState.channelState = 'invalid';
      updatesState.invalidField = 'repo';
    } else {
      updatesState.channelState = 'configured';
      updatesState.invalidField = '';
    }
  }

  function createSkillContent(entry) {
    const tags = Array.isArray(entry.tags) ? entry.tags : [];
    const nl = String.fromCharCode(10);
    const description = entry.description || entry.summary || 'Synthetic demo skill.';
    const lines = [
      '---',
      'name: ' + entry.name,
      'description: ' + JSON.stringify(entry.description || ''),
      'summary: ' + JSON.stringify(entry.summary || ''),
      'category: ' + JSON.stringify(entry.category || ''),
      'tags: [' + tags.map((tag) => JSON.stringify(tag)).join(', ') + ']',
      '---',
      '',
      '# ' + entry.name,
      '',
      description,
    ];
    const body = ['# ' + entry.name, '', description].join(nl);
    return {
      content: lines.join(nl) + nl,
      document: {
        parsed: true,
        code: '',
        name: entry.name,
        description: entry.description || '',
        summary: entry.summary || '',
        category: entry.category || '',
        tags: clone(tags),
        body,
        extraKeys: [],
        issues: [],
      },
    };
  }

  function parseSkillDocument(content) {
    const blank = {
      parsed: false,
      code: 'missing_frontmatter',
      name: '',
      description: '',
      summary: '',
      category: '',
      tags: [],
      body: '',
      extraKeys: [],
      issues: ['missing_frontmatter'],
    };
    if (typeof content !== 'string') return blank;
    const nl = String.fromCharCode(10);
    const lines = content.split(nl);
    if ((lines[0] || '').trim() !== '---') return blank;
    let end = -1;
    for (let index = 1; index < lines.length; index += 1) {
      if ((lines[index] || '').trim() === '---') {
        end = index;
        break;
      }
    }
    if (end < 0) return blank;
    const fields = {};
    for (let index = 1; index < end; index += 1) {
      const line = lines[index] || '';
      const separator = line.indexOf(':');
      if (separator <= 0) continue;
      const key = line.slice(0, separator).trim();
      const raw = line.slice(separator + 1).trim();
      let value = raw;
      if (raw.startsWith('"') && raw.endsWith('"')) {
        try {
          value = JSON.parse(raw);
        } catch {}
      } else if (raw.startsWith('[') && raw.endsWith(']')) {
        const inner = raw.slice(1, -1).trim();
        value = inner
          ? inner
              .split(',')
              .map((item) => item.trim().replace(/^["']|["']$/g, ''))
              .filter(Boolean)
          : [];
      }
      fields[key] = value;
    }
    const body = lines.slice(end + 1).join(nl).trim();
    const tags = Array.isArray(fields.tags) ? fields.tags : [];
    const issues = [];
    if (!fields.description) issues.push('missing_description');
    if (!body) issues.push('empty_body');
    return {
      parsed: issues.length === 0,
      code: issues[0] || '',
      name: typeof fields.name === 'string' ? fields.name : '',
      description: typeof fields.description === 'string' ? fields.description : '',
      summary: typeof fields.summary === 'string' ? fields.summary : '',
      category: typeof fields.category === 'string' ? fields.category : '',
      tags,
      body,
      extraKeys: Object.keys(fields).filter(
        (key) => ['name', 'description', 'summary', 'category', 'tags'].indexOf(key) < 0,
      ),
      issues,
    };
  }

  const known = {
    'app.modelReady': () => gallery.modelReady ?? false,
    'app.copyToolPrompt': ({ text }) => {
      gallery.copied = text;
      return true;
    },
    'app.fill-prompt': ({ text }) => {
      if (!gallery.modelReady) return { ok: false, code: 'no-model' };
      gallery.filled = text;
      return { ok: true };
    },
    'research.load': () => ({
      ok: true, project: 'X:/OSE-Demo/seedling-trial',
      record: {
        goal: zh ? '核对虚构样本中的重复行' : 'Check a synthetic dataset for duplicates',
        environment: 'Python 3.12',
        next: zh ? '复核缺失值的处理方法' : 'Review the handling of missing values',
        entries: [{
          claim: zh ? '25 行中有 24 个独立编号' : '25 rows contain 24 distinct IDs',
          method: zh ? '按编号分组，再逐列比对' : 'Group by ID and compare all columns',
          limitations: zh ? '虚构示例，仅供演示' : 'Illustrative data only',
          files: [{ path: 'data/seedling_trials.csv', role: 'input' }],
        }],
      },
      files: [{ path: 'data/seedling_trials.csv', exists: true, size: 1240, modified: '2026-01-02T10:00:00Z', changed: false }],
    }),
    'app.lessonProgress': () => clone(gallery.lessonProgress || {current: 'agent', done: [], skipped: []}),
    'app.saveLessonProgress': (progress) => {
      gallery.lessonProgress = clone(progress);
      return clone(progress);
    },
    'prefs.get': () => clone(current),
    'prefs.save': (patch) => {
      const saved = savePrefs(patch);
      if (patch && Object.prototype.hasOwnProperty.call(patch, 'updates')) {
        updateUpdatesChannelState();
      }
      return saved;
    },
    'prefs.undo': () => {
      if (history.length) {
        current = history.pop();
        gallery.undoDepth = history.length;
      }
      updateUpdatesChannelState();
      return clone(current);
    },
    'app.restart': () => {
      gallery.restartRequested = true;
      return true;
    },
    'app.close': () => {
      gallery.closeRequested = true;
      return true;
    },
    'app.project': () => boot.demo.project,
    'app.folder': () => boot.demo.folder,
    'shell.status': () => clone(boot.shell),
    'app.workspace': () => {
      gallery.workspaceRequested = true;
      return undefined;
    },
    'app.upstream': (payload) => {
      const enabled = payload && typeof payload === 'object' ? payload.enabled : undefined;
      if (typeof enabled !== 'boolean') {
        return { ok: false, code: 'invalid' };
      }
      savePrefs({ upstreamServices: enabled });
      return { ok: true, upstreamServices: enabled, restart: true };
    },
    'models.list': () => clone(boot.models),
    'app.magpie-guide': () => ({configured:false, url:""}),
    'models.magpie-status': () => ({ok:true, connected:false, count:0, code:"disconnected"}),
    'models.overview': () => boot.pageName === 'welcome' && !gallery.modelReady
      ? { ...clone(modelsOverview), models: [], providers: [] }
      : clone(modelsOverview),
    'models.discover': () => clone(boot.modelsDiscovery),
    'models.rename': (payload) => {
      const providerId =
        payload && typeof payload === 'object' && typeof payload.providerId === 'string'
          ? payload.providerId
          : '';
      const provider = modelsOverview.providers.find((item) => item.id === providerId);
      if (!provider) return { ok: false, code: 'not-found' };
      const requestedName =
        payload && typeof payload.name === 'string' ? payload.name.trim() : '';
      if (payload && typeof payload.modelId === 'string' && payload.modelId) {
        const model = modelsOverview.models.find(
          (item) =>
            item.providerId === providerId &&
            (item.modelId === payload.modelId ||
              item.id === payload.modelId ||
              item.id === providerId + '/' + payload.modelId),
        );
        if (!model) return { ok: false, code: 'not-found' };
        const fallback = model.modelId || model.id;
        const nextName = requestedName || fallback;
        model.name = nextName;
        return { ok: true, providerId, modelId: fallback, name: nextName };
      }
      const fallback =
        provider.kind === 'magpie' || provider.kind === 'custom'
          ? boot.language === 'zh'
            ? '本地转接'
            : 'Local relay'
          : provider.id;
      const nextName = requestedName || fallback;
      provider.name = nextName;
      for (const model of modelsOverview.models) {
        if (model.providerId === providerId) model.providerName = nextName;
      }
      return { ok: true, providerId, name: nextName };
    },
    'skills.list': () => clone(skillsData),
    'skills.content': (payload) => {
      const name =
        payload && typeof payload === 'object' && typeof payload.name === 'string'
          ? payload.name
          : '';
      const entry = skillsData.skills.find((item) => item.name === name);
      if (!entry) return { ok: false, code: 'not_found' };
      const generated = createSkillContent(entry);
      return {
        ok: true,
        name: entry.name,
        content: generated.content,
        origin: entry.origin,
        editable: entry.editable,
        removable: entry.removable,
        document: generated.document,
      };
    },
    'skills.parse': (payload) => {
      if (
        !payload ||
        typeof payload !== 'object' ||
        typeof payload.content !== 'string' ||
        payload.content.includes(String.fromCharCode(0))
      ) {
        return { ok: false, code: 'invalid' };
      }
      return { ok: true, document: parseSkillDocument(payload.content) };
    },
    'skills.toggle': (payload) => {
      const name =
        payload && typeof payload === 'object' && typeof payload.name === 'string'
          ? payload.name
          : '';
      const enabled =
        payload && typeof payload === 'object' && typeof payload.enabled === 'boolean'
          ? payload.enabled
          : false;
      const entry = skillsData.skills.find((item) => item.name === name);
      if (!entry) return { ok: false, code: 'not_found' };
      if (entry.canToggle !== true) {
        return { ok: false, code: 'locked', reason: entry.lockReason };
      }
      entry.enabled = enabled;
      return { ok: true, name, enabled, disabled: [] };
    },
    'skills.save': (payload) => {
      const name =
        payload && typeof payload === 'object' && typeof payload.name === 'string'
          ? payload.name.trim()
          : '';
      if (!name) return { ok: false, code: 'invalid_name' };
      return { ok: true, name, created: true, updated: false };
    },
    'skills.remove': (payload) => {
      const name =
        payload && typeof payload === 'object' && typeof payload.name === 'string'
          ? payload.name
          : '';
      const index = skillsData.skills.findIndex((item) => item.name === name);
      if (index < 0) return { ok: false, code: 'not_found' };
      const entry = skillsData.skills[index];
      if (!entry.removable) return { ok: false, code: 'not_removable' };
      skillsData.skills.splice(index, 1);
      return { ok: true, name, origin: entry.origin };
    },
    'skills.restoreTemplate': (payload) => {
      const name =
        payload && typeof payload === 'object' && typeof payload.name === 'string'
          ? payload.name
          : '';
      return { ok: true, name, restored: true };
    },
    'skills.install': (payload) => ({
      ok: true,
      url: payload && typeof payload.url === 'string' ? payload.url : '',
      installed: [],
      rejected: [],
      warnings: [],
    }),
    'skills.importScan': () => ({ ok: true, items: [] }),
    'skills.importApply': () => ({ ok: true, applied: [], failed: [], warnings: [] }),
    'voice.status': () => ({ ok: true, voice: voiceSnapshot(), key: clone(voiceKey) }),
    'voice.save': (payload) => {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return { ok: false, code: 'invalid' };
      }
      const enabled = payload.enabled === true;
      const language =
        typeof payload.language === 'string' && payload.language.trim()
          ? payload.language.trim()
          : 'zh';
      const url = typeof payload.url === 'string' ? payload.url.trim() : '';
      const model = typeof payload.model === 'string' ? payload.model.trim() : '';
      if (enabled && !url) return { ok: false, code: 'url' };
      if (enabled && !model) return { ok: false, code: 'model' };
      if (typeof payload.apiKey === 'string' && payload.apiKey.trim()) {
        voiceKey.stored = true;
        voiceKey.readable = true;
      }
      savePrefs({ voice: { enabled, language, url, model } });
      return {
        ok: true,
        changed: true,
        voice: voiceSnapshot(),
        key: clone(voiceKey),
      };
    },
    'voice.probe': (payload) => {
      const voice = voiceSnapshot();
      const url =
        payload && typeof payload.url === 'string' ? payload.url.trim() : voice.url;
      const model =
        payload && typeof payload.model === 'string' ? payload.model.trim() : voice.model;
      if (!url) return { ok: false, code: 'url' };
      if (!model) return { ok: false, code: 'model' };
      return { ok: true, code: 'ready' };
    },
    'voice.clearKey': () => {
      voiceKey.stored = false;
      voiceKey.readable = false;
      const next = voiceSnapshot();
      savePrefs({ voice: { ...next, enabled: false } });
      return {
        ok: true,
        changed: true,
        voice: { ...next, enabled: false },
        key: clone(voiceKey),
      };
    },
    'updates.state': () => clone(updatesState),
    'updates.save': (payload) => {
      const raw =
        payload && typeof payload === 'object'
          ? payload.updates && typeof payload.updates === 'object'
            ? payload.updates
            : payload
          : {};
      const next = {
        owner: typeof raw.owner === 'string' ? raw.owner.trim() : '',
        repo: typeof raw.repo === 'string' ? raw.repo.trim() : '',
        checkOnStartup: raw.checkOnStartup !== false,
      };
      savePrefs({ updates: next });
      updatesState.result = null;
      updateUpdatesChannelState();
      return clone(updatesState);
    },
    'updates.check': () => {
      if (updatesState.channelState === 'unconfigured') {
        updatesState.result = { status: 'unconfigured', checkedAt: '' };
      } else if (updatesState.channelState === 'invalid') {
        updatesState.result = { status: 'invalid-channel', checkedAt: '' };
      } else {
        updatesState.result = clone(boot.updatesSnapshot.result);
      }
      return clone(updatesState);
    },
    'updates.openDownload': (payload) => {
      if (!payload || payload.confirmed !== true) {
        throw new Error('Synthetic update download requires confirmation');
      }
      const result = updatesState.result;
      if (!result || !result.release) {
        throw new Error('No synthetic update is available');
      }
      return { opened: true, url: result.release.pageUrl };
    },
    'tools.overview': () => {
      if (!boot.toolsSnapshot) throw new Error('gallery: tools snapshot unavailable');
      gallery.toolsOverviewCount = (gallery.toolsOverviewCount || 0) + 1;
      if (gallery.toolsOverviewCount === 1) {
        return clone(boot.toolsSnapshot);
      }
      return new Promise((resolve) => {
        setTimeout(() => resolve(clone(boot.toolsSnapshot)), 450);
      });
    },
    'tools.scan': () => {
      if (!boot.toolsSnapshot) throw new Error('gallery: tools snapshot unavailable');
      return new Promise((resolve) => {
        setTimeout(() => resolve(clone(boot.toolsSnapshot)), 450);
      });
    },
    'tools.save': (payload) => {
      const incoming = payload && payload.tools;
      if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
        throw new TypeError('tools.save expects a tools object');
      }
      const previous = current.tools && typeof current.tools === 'object' ? current.tools : {};
      const saved = savePrefs({ tools: { ...previous, ...clone(incoming) } });
      return { settings: clone(saved.tools) };
    },
    'tools.job': () => ({ job: null }),
    'tools.cancel': () => ({ job: null }),
  };

  const invoke = async (action, payload) => {
    const name = String(action);
    const record = { action: name, at: Math.round(performance.now()) };
    gallery.calls.push(record);
    if (Object.prototype.hasOwnProperty.call(known, name)) {
      return known[name](payload);
    }
    record.fallback = true;
    gallery.fallbackActions.push(name);
    const lower = name.toLowerCase();
    if (lower.endsWith('.list')) return [];
    if (lower.endsWith('.get')) return {};
    if (
      lower.endsWith('.status') ||
      lower.endsWith('.inspect') ||
      lower.endsWith('.scan') ||
      lower.endsWith('.check') ||
      lower.endsWith('.detect') ||
      lower.endsWith('.environment')
    ) {
      return { ok: true, synthetic: true, items: [] };
    }
    return { ok: true, synthetic: true };
  };

  window.ose = Object.freeze({
    invoke: (action, payload) =>
      new Promise((resolve, reject) => {
        queueMicrotask(() => {
          Promise.resolve()
            .then(() => invoke(action, payload))
            .then(resolve, reject);
        });
      }),
    onPage: (callback) => {
      if (typeof callback === 'function') {
        pageListeners.add(callback);
        return () => pageListeners.delete(callback);
      }
      return () => {};
    },
  });

  const onReady = (callback) => {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', callback, { once: true });
    } else {
      callback();
    }
  };

  const ensureOverlayStyle = () => new Promise((resolve) => {
    if (document.getElementById('ose-gallery-overlay-style')) {
      resolve();
      return;
    }
    const link = document.createElement('link');
    link.id = 'ose-gallery-overlay-style';
    link.rel = 'stylesheet';
    link.href = '/__gallery__/overlay.css';
    link.addEventListener('load', resolve, { once: true });
    link.addEventListener('error', resolve, { once: true });
    (document.head || document.documentElement).appendChild(link);
  });

  const installBadge = () => {
    if (document.getElementById('ose-gallery-demo')) return;
    const host = document.createElement('div');
    host.id = 'ose-gallery-demo';
    host.setAttribute('aria-hidden', 'true');
    const pill = document.createElement('span');
    pill.className = 'ose-gallery-demo-pill';
    const dot = document.createElement('span');
    dot.className = 'ose-gallery-demo-dot';
    const label = document.createElement('span');
    label.textContent = boot.language === 'zh'
      ? '合成示例 · 虚构数据'
      : 'Synthetic demo · Fictional data';
    pill.append(dot, label);
    host.appendChild(pill);
    document.documentElement.appendChild(host);
  };

  const installCursor = () => {
    if (document.getElementById('ose-gallery-cursor')) return;
    const svgNamespace = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNamespace, 'svg');
    svg.id = 'ose-gallery-cursor';
    svg.setAttribute('aria-hidden', 'true');
    const ring = document.createElementNS(svgNamespace, 'circle');
    ring.setAttribute('class', 'ose-gallery-cursor-ring');
    ring.setAttribute('cx', '-100');
    ring.setAttribute('cy', '-100');
    ring.setAttribute('r', '13');
    const tip = document.createElementNS(svgNamespace, 'g');
    tip.setAttribute('class', 'ose-gallery-cursor-tip');
    tip.setAttribute('transform', 'translate(-120 -120)');
    const arrow = document.createElementNS(svgNamespace, 'path');
    arrow.setAttribute('d', 'M3.5 2.5L3.5 18.8L8.2 14.7L11.3 21.2L14.1 19.9L11.0 13.5L17.2 13.1Z');
    tip.appendChild(arrow);
    svg.append(ring, tip);
    document.documentElement.appendChild(svg);

    window.__oseGalleryCursor = {
      move: (x, y) => {
        tip.setAttribute('transform', 'translate(' + (x - 3.5) + ' ' + (y - 2.5) + ')');
      },
      press: (x, y) => {
        ring.setAttribute('cx', String(x));
        ring.setAttribute('cy', String(y));
        ring.classList.add('press');
      },
      release: () => {
        ring.classList.remove('press');
      },
    };
  };

  onReady(async () => {
    await ensureOverlayStyle();
    installBadge();
    if (boot.cursor) installCursor();
  });
})();`;
}

async function pngInfo(buffer) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(signature)) {
    throw new GalleryError('Captured screenshot is not a valid PNG');
  }
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

async function gifInfo(buffer) {
  if (buffer.length < 13 || !/^GIF8[79]a$/.test(buffer.subarray(0, 6).toString('ascii'))) {
    throw new GalleryError('Encoded animation is not a valid GIF');
  }
  return {
    width: buffer.readUInt16LE(6),
    height: buffer.readUInt16LE(8),
  };
}

async function writeAtomic(targetPath, buffer) {
  await mkdir(path.dirname(targetPath), { recursive: true });
  const temporary = `${targetPath}.${process.pid}.tmp`;
  try {
    await writeFile(temporary, buffer);
    await rm(targetPath, { force: true });
    await rename(temporary, targetPath);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

async function settleUi(page, { delayMs = 120, animationMs = 700 } = {}) {
  await page
    .evaluate(`(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const finite = document.getAnimations().filter((animation) => {
        try {
          const timing = animation.effect && animation.effect.getComputedTiming
            ? animation.effect.getComputedTiming()
            : null;
          return !timing || Number.isFinite(timing.endTime);
        } catch {
          return false;
        }
      });
      await Promise.race([
        Promise.allSettled(finite.map((animation) => animation.finished)),
        new Promise((resolve) => setTimeout(resolve, ${animationMs})),
      ]);
    })()`)
    .catch(() => {});
  if (delayMs > 0) {
    await delay(delayMs);
  }
}

async function waitForAsyncUi(page, timeoutMs = 1800) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const busy = await page.evaluate(`(() => {
      const text = (document.body && document.body.innerText) || '';
      return Boolean(document.querySelector('[aria-busy="true"]')) ||
        /(?:正在(?:加载|检测|读取|保存|应用|刷新|检查)|Loading|Inspecting|Saving|Applying|Checking)/i.test(text);
    })()`);
    if (!busy) {
      return;
    }
    await delay(60);
  }
}

async function waitForPageReady(page, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let snapshot = { ready: false, textLength: 0, controls: 0, preview: '', loadingText: false };
  while (Date.now() < deadline) {
    if (page.exceptions.length) {
      throw new GalleryError(`Page script failed: ${page.exceptions[0]}`);
    }
    snapshot = await page.evaluate(`(() => {
      const body = document.body;
      if (!body) return { ready: false, textLength: 0, controls: 0, preview: '', loadingText: false };
      const text = (body.innerText || '').trim();
      const busy = Boolean(document.querySelector('#app.boot, [aria-busy="true"]'));
      const loadingText = /(?:正在(?:加载|检测|读取|载入|准备|检查|载入中)|Loading|Inspecting|Checking|Please wait)/i.test(text);
      const controls = body.querySelectorAll('button,a,input,select,textarea,[role="button"],summary').length;
      return {
        ready: text.length >= 24 && (controls > 0 || text.length >= 80) && !busy && !loadingText,
        textLength: text.length,
        controls,
        loadingText,
        preview: text.slice(0, 180).replace(/\s+/g, ' '),
      };
    })()`);
    if (snapshot.ready) {
      break;
    }
    await delay(60);
  }
  if (!snapshot.ready) {
    throw new GalleryError(
      `Center page did not finish rendering (text=${snapshot.textLength}, controls=${snapshot.controls}, loading=${snapshot.loadingText}, preview="${snapshot.preview}")`,
    );
  }
  await page.evaluate(`(async () => {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  })()`);
  await settleUi(page, { delayMs: 260, animationMs: 650 });
}

async function assertOverlayReady(page, cursor, contextLabel) {
  const deadline = Date.now() + 1500;
  let snapshot = { badge: false, style: false, cursor: !cursor };
  while (Date.now() < deadline) {
    snapshot = await page.evaluate(`(() => {
      const badge = document.getElementById('ose-gallery-demo');
      const pill = badge && badge.querySelector('.ose-gallery-demo-pill');
      const cursorSvg = document.getElementById('ose-gallery-cursor');
      return {
        badge: Boolean(pill && badge.textContent.trim()),
        style: Boolean(
          pill &&
          getComputedStyle(badge).position === 'fixed' &&
          getComputedStyle(pill).display === 'flex'
        ),
        cursor: ${cursor ? 'Boolean(cursorSvg && getComputedStyle(cursorSvg).position === \"fixed\")' : 'true'},
      };
    })()`);
    if (snapshot.badge && snapshot.style && snapshot.cursor) {
      return;
    }
    await delay(60);
  }
  throw new GalleryError(
    `${contextLabel}: gallery demo label or cursor overlay did not render (${JSON.stringify(snapshot)})`,
  );
}

function assertPageClean(page, options, contextLabel) {
  const problems = [];
  if (page.exceptions.length) {
    problems.push(`exceptions: ${page.exceptions.join(' | ')}`);
  }
  if (page.missingFiles.length) {
    problems.push(`missing local files: ${[...new Set(page.missingFiles)].join(', ')}`);
  }
  if (page.blockedRequests.length) {
    problems.push(`blocked network requests: ${[...new Set(page.blockedRequests)].join(', ')}`);
  }
  if (page.securityErrors.length) {
    problems.push(`blocked path escapes: ${page.securityErrors.join(', ')}`);
  }
  if (!options.allowConsole) {
    if (page.consoleErrors.length) {
      problems.push(`console errors: ${page.consoleErrors.join(' | ')}`);
    }
    if (page.logErrors.length) {
      problems.push(`browser log errors: ${page.logErrors.join(' | ')}`);
    }
  }
  if (problems.length) {
    throw new GalleryError(`${contextLabel}: ${problems.join('; ')}`);
  }
}

async function openCenterPage(engine, options, { pageName, language, width, height, scale, cursor }) {
  const page = await engine.createPage({ centerDir: CENTER_DIR, verbose: options.verbose });
  try {
    await page.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: scale,
      mobile: false,
      screenWidth: width,
      screenHeight: height,
    });
    await page.send('Emulation.setLocaleOverride', {
      locale: language === 'zh' ? 'zh-CN' : 'en-US',
    });
    await page.send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: 'light' },
        { name: 'prefers-reduced-motion', value: 'no-preference' },
      ],
    });

    const state = await buildDemoState(language, pageName);
    const source = buildInitScript({ state, language, pageName, cursor });
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source });
    await page.navigate(`${VIRTUAL_ORIGIN}/center/index.html?page=${encodeURIComponent(pageName)}&version=${encodeURIComponent(state.updatesSnapshot.appVersion)}`);
    await waitForPageReady(page);
    await assertOverlayReady(page, cursor, `${pageName}-${language}`);
    return page;
  } catch (error) {
    await page.close();
    throw error;
  }
}

async function captureScreenshot(page) {
  const { data } = await page.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false,
    optimizeForSpeed: false,
  });
  if (!data) {
    throw new GalleryError('Chrome returned an empty screenshot');
  }
  return Buffer.from(data, 'base64');
}

class GifRecorder {
  constructor(page, { width, height, frameDir }) {
    this.page = page;
    this.width = width;
    this.height = height;
    this.frameDir = frameDir;
    this.frames = [];
    this.cursor = { x: Math.round(width * 0.73), y: Math.round(height * 0.8) };
  }

  async capture() {
    const endedAt = Date.now();
    const buffer = await captureScreenshot(this.page);
    const hash = createHash('sha1').update(buffer).digest('hex');
    if (this.frames.length) {
      const previous = this.frames[this.frames.length - 1];
      const elapsed = clamp(endedAt - previous.endedAt, 30, 2400);
      previous.durationMs += elapsed;
      previous.endedAt = endedAt;
      if (previous.hash === hash) {
        return;
      }
    }
    this.frames.push({ buffer, hash, durationMs: 0, endedAt });
  }

  finish(tailHoldMs = 1100) {
    if (this.frames.length) {
      this.frames[this.frames.length - 1].durationMs += tailHoldMs;
    }
  }

  async writeFrames() {
    await mkdir(this.frameDir, { recursive: true });
    const entries = [];
    for (let index = 0; index < this.frames.length; index += 1) {
      const file = path.join(this.frameDir, `frame-${String(index).padStart(4, '0')}.png`);
      await writeFile(file, this.frames[index].buffer);
      entries.push({
        path: file,
        duration_ms: roundToTen(clamp(this.frames[index].durationMs, 30, 4000)),
      });
    }
    return entries;
  }
}

async function setCursor(page, x, y) {
  await page.evaluate(`window.__oseGalleryCursor && window.__oseGalleryCursor.move(${Number(x)},${Number(y)})`);
}

async function cursorPress(page, x, y) {
  await page.evaluate(`window.__oseGalleryCursor && window.__oseGalleryCursor.press(${Number(x)},${Number(y)})`);
}

async function cursorRelease(page) {
  await page.evaluate(`window.__oseGalleryCursor && window.__oseGalleryCursor.release()`);
}

async function mouseMove(page, x, y, buttons = 0) {
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x,
    y,
    button: 'none',
    buttons,
    pointerType: 'mouse',
  });
}

async function mousePress(page, x, y) {
  await page.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    buttons: 1,
    clickCount: 1,
    pointerType: 'mouse',
  });
}

async function mouseRelease(page, x, y) {
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x,
    y,
    button: 'left',
    buttons: 0,
    clickCount: 1,
    pointerType: 'mouse',
  });
}

async function movePointer(recorder, targetX, targetY, steps = 10) {
  const start = { ...recorder.cursor };
  const deltaX = targetX - start.x;
  const deltaY = targetY - start.y;
  if (Math.abs(deltaX) < 2 && Math.abs(deltaY) < 2) {
    await mouseMove(recorder.page, targetX, targetY);
    return;
  }
  for (let step = 1; step <= steps; step += 1) {
    const progress = step / steps;
    const eased =
      progress < 0.5
        ? 4 * progress * progress * progress
        : 1 - Math.pow(-2 * progress + 2, 3) / 2;
    const x = Math.round(start.x + deltaX * eased);
    const y = Math.round(start.y + deltaY * eased);
    recorder.cursor = { x, y };
    await setCursor(recorder.page, x, y);
    await mouseMove(recorder.page, x, y);
    await recorder.capture();
    await delay(12);
  }
  recorder.cursor = { x: Math.round(targetX), y: Math.round(targetY) };
}

async function resolveTarget(page, spec) {
  const payload = JSON.stringify(spec);
  return page.evaluate(`(() => {
    const spec = ${payload};
    const rendered = (element) => {
      if (!element) return false;
      const rect = element.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return false;
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      return true;
    };
    const enabled = (element) => !(element.disabled || element.getAttribute('aria-disabled') === 'true');
    const label = (element) => {
      const raw = element.innerText || element.getAttribute('aria-label') || element.getAttribute('title') || element.value || '';
      return String(raw).replace(/\\s+/g, ' ').trim();
    };
    const clickable = (element) => {
      if (!element) return null;
      if (rendered(element)) return element;
      if (element.matches('input[type="checkbox"],input[type="radio"]')) {
        const direct = element.id ? document.querySelector('label[for="' + CSS.escape(element.id) + '"]') : null;
        if (direct && rendered(direct)) return direct;
        const parent = element.closest('label');
        if (parent && rendered(parent)) return parent;
        const wrapping = element.parentElement && element.parentElement.closest('label');
        if (wrapping && rendered(wrapping)) return wrapping;
      }
      return null;
    };
    const regex = spec.text ? new RegExp(spec.text, spec.flags || 'i') : null;
    const groups = [];
    if (spec.primary && spec.primary.length) groups.push(spec.primary);
    if (spec.selectors && spec.selectors.length) groups.push(spec.selectors);
    if (spec.fallback && spec.fallback.length) groups.push(spec.fallback);
    const index = Number.isInteger(spec.index) ? spec.index : 0;
    let globalIndex = 0;

    for (const selectors of groups) {
      for (const selector of selectors) {
        let matches;
        try {
          matches = [...document.querySelectorAll(selector)];
        } catch {
          continue;
        }
        for (const original of matches) {
          const element = clickable(original);
          if (!element || !enabled(original) || !enabled(element)) continue;
          const text = label(element) || label(original);
          if (regex && !regex.test(text)) continue;
          if (globalIndex < index) {
            globalIndex += 1;
            continue;
          }
          let rect = element.getBoundingClientRect();
          const centerX = rect.left + rect.width / 2;
          const centerY = rect.top + rect.height / 2;
          if (centerX < 8 || centerX > innerWidth - 8 || centerY < 8 || centerY > innerHeight - 8) {
            element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
            return { pendingScroll: true };
          }
          const result = {
            x: Math.round(rect.left + rect.width / 2),
            y: Math.round(rect.top + rect.height / 2),
            left: Math.round(rect.left),
            top: Math.round(rect.top),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            tag: element.tagName.toLowerCase(),
            type: element.getAttribute('type') || '',
            text: text.slice(0, 160),
            scrolled: false,
          };
          if (original.matches && original.matches('input[type="range"]')) {
            const min = original.min === '' ? 0 : Number(original.min);
            const max = original.max === '' ? 100 : Number(original.max);
            const value = Number(original.value);
            result.range = {
              min,
              max,
              value,
              ratio: max > min ? (value - min) / (max - min) : 0,
            };
          }
          if (original.matches && original.matches('input[type="number"]')) {
            result.number = { value: Number(original.value), min: original.min, max: original.max };
          }
          return result;
        }
      }
    }
    return null;
  })()`);
}

async function captureScrollFrames(recorder, { maxFrames = 16, frameDelay = 28 } = {}) {
  let previous = '';
  let moved = false;
  let stable = 0;
  for (let frame = 0; frame < maxFrames; frame += 1) {
    await delay(frameDelay);
    await recorder.capture();
    const sample = JSON.stringify(
      await recorder.page.evaluate(`(() => {
        const view = document.querySelector('.page-view');
        const root = document.scrollingElement || document.documentElement;
        return [
          view ? { top: Math.round(view.scrollTop), left: Math.round(view.scrollLeft) } : null,
          root ? { top: Math.round(root.scrollTop), left: Math.round(root.scrollLeft) } : null,
        ];
      })()`),
    );
    if (previous) {
      if (sample !== previous) {
        moved = true;
        stable = 0;
      } else {
        stable += 1;
      }
    }
    if ((moved && stable >= 2) || (!moved && frame >= 6)) {
      break;
    }
    previous = sample;
  }
}

async function resolveTargetForRecorder(recorder, spec) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const target = await resolveTarget(recorder.page, spec);
    if (!target?.pendingScroll) {
      return target;
    }
    await captureScrollFrames(recorder);
  }
  throw new GalleryError(
    `Could not scroll target into view: ${spec.name || JSON.stringify(spec.selectors || spec.text || spec.primary || spec.fallback)}`,
  );
}

async function clickResolved(recorder, target, { captureAfter = true } = {}) {
  const { page } = recorder;
  if (target.scrolled) {
    await mouseMove(page, target.x, target.y);
    await setCursor(page, target.x, target.y);
    recorder.cursor = { x: target.x, y: target.y };
    await delay(160);
    await recorder.capture();
  } else {
    await movePointer(recorder, target.x, target.y);
  }

  await cursorPress(page, target.x, target.y);
  await mousePress(page, target.x, target.y);
  await recorder.capture();
  await delay(70);

  await cursorRelease(page);
  await mouseRelease(page, target.x, target.y);
  await delay(90);
  if (captureAfter) {
    await recorder.capture();
  }
  await waitForAsyncUi(page);
  await settleUi(page, { delayMs: 150, animationMs: 650 });
  if (captureAfter) {
    await recorder.capture();
  }
}

async function clickFirst(recorder, specs, options = {}) {
  for (const spec of specs) {
    const target = await resolveTargetForRecorder(recorder, spec);
    if (!target) {
      continue;
    }
    if (options.verbose) {
      console.log(`    click: ${spec.name || spec.text || 'target'} -> ${target.tag} "${target.text}"`);
    }
    await clickResolved(recorder, target, options);
    return target;
  }
  return null;
}

async function hoverFirst(recorder, specs, options = {}) {
  for (const spec of specs) {
    const target = await resolveTargetForRecorder(recorder, spec);
    if (!target) {
      continue;
    }
    if (target.scrolled) {
      await mouseMove(recorder.page, target.x, target.y);
      await setCursor(recorder.page, target.x, target.y);
      recorder.cursor = { x: target.x, y: target.y };
      await delay(180);
      await recorder.capture();
    } else {
      await movePointer(recorder, target.x, target.y);
    }
    await delay(220);
    await recorder.capture();
    if (options.verbose) {
      console.log(`    hover: ${spec.name || spec.text || 'target'} -> ${target.tag} "${target.text}"`);
    }
    return target;
  }
  return null;
}

async function dragRange(recorder, spec, options = {}) {
  const target = await resolveTargetForRecorder(recorder, { ...spec, selectors: spec.selectors || ['input[type="range"]'] });
  if (!target || !target.range) {
    return null;
  }
  const { page } = recorder;
  const ratio = target.range.ratio;
  const nextRatio = ratio > 0.82 ? 0.68 : clamp(ratio + 0.2, 0.12, 0.76);
  const trackLeft = target.left + 7;
  const trackWidth = Math.max(10, target.width - 14);
  const startX = Math.round(trackLeft + trackWidth * ratio);
  const endX = Math.round(trackLeft + trackWidth * nextRatio);
  const y = target.y;

  if (target.scrolled) {
    await setCursor(page, startX, y);
    await mouseMove(page, startX, y);
    recorder.cursor = { x: startX, y };
    await delay(180);
    await recorder.capture();
  } else {
    await movePointer(recorder, startX, y);
  }
  await cursorPress(page, startX, y);
  await mousePress(page, startX, y);
  await recorder.capture();
  await delay(60);

  const distance = endX - startX;
  const steps = 8;
  for (let step = 1; step <= steps; step += 1) {
    const progress = step / steps;
    const eased = 1 - Math.pow(1 - progress, 3);
    const x = Math.round(startX + distance * eased);
    recorder.cursor = { x, y };
    await setCursor(page, x, y);
    await mouseMove(page, x, y, 1);
    await recorder.capture();
    await delay(18);
  }
  await cursorRelease(page);
  await mouseRelease(page, endX, y);
  await delay(140);
  await recorder.capture();
  await settleUi(page, { delayMs: 140, animationMs: 500 });
  await recorder.capture();
  if (options.verbose) {
    console.log(`    range: ${ratio.toFixed(2)} -> ${nextRatio.toFixed(2)}`);
  }
  return target;
}

async function pressKey(page, key, code, keyCode, modifiers = 0) {
  await page.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    key,
    code,
    modifiers,
    windowsVirtualKeyCode: keyCode,
    nativeVirtualKeyCode: keyCode,
  });
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    modifiers,
    windowsVirtualKeyCode: keyCode,
    nativeVirtualKeyCode: keyCode,
  });
}

async function replaceTextValue(recorder, spec, value, options = {}) {
  const target = await resolveTargetForRecorder(recorder, spec);
  if (!target) {
    return null;
  }
  const { page } = recorder;
  if (options.verbose) {
    console.log(`    type: ${spec.name || 'text input'} -> ${JSON.stringify(String(value))} (was "${target.text}")`);
  }
  await clickResolved(recorder, target, { captureAfter: false });
  await pressKey(page, 'a', 'KeyA', 65, 2);
  await delay(100);
  const selection = await page.evaluate(`(() => {
    const active = document.activeElement;
    if (!active || typeof active.value !== 'string') return null;
    return { value: active.value, start: active.selectionStart, end: active.selectionEnd };
  })()`);
  if (!selection || selection.start !== 0 || selection.end !== selection.value.length) {
    await page.evaluate(`(() => {
      const active = document.activeElement;
      if (active && typeof active.select === 'function') active.select();
    })()`);
    await delay(70);
  }
  await recorder.capture();
  await page.send('Input.insertText', { text: String(value) });
  await delay(130);
  await recorder.capture();
  await settleUi(page, { delayMs: 130, animationMs: 450 });
  await recorder.capture();
  return target;
}

async function chooseSelect(recorder, optionPattern, options = {}) {
  const selection = await recorder.page.evaluate(`(() => {
    const regex = new RegExp(${JSON.stringify(optionPattern)}, 'i');
    const visible = (element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 2 && rect.height > 2 && style.display !== 'none' && style.visibility !== 'hidden';
    };
    for (const select of [...document.querySelectorAll('select')]) {
      if (!visible(select) || select.disabled) continue;
      const index = [...select.options].findIndex((option) => regex.test(option.textContent || option.label || ''));
      if (index < 0) continue;
      select.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const rect = select.getBoundingClientRect();
      return {
        x: Math.round(rect.left + rect.width / 2),
        y: Math.round(rect.top + rect.height / 2),
        index,
        current: select.selectedIndex,
        text: select.options[index].textContent,
      };
    }
    return null;
  })()`);
  if (!selection) {
    return null;
  }
  await movePointer(recorder, selection.x, selection.y);
  await mousePress(recorder.page, selection.x, selection.y);
  await mouseRelease(recorder.page, selection.x, selection.y);
  await delay(80);
  await pressKey(recorder.page, 'Home', 'Home', 36);
  for (let count = 0; count < selection.index; count += 1) {
    await pressKey(recorder.page, 'ArrowDown', 'ArrowDown', 40);
  }
  await pressKey(recorder.page, 'Enter', 'Enter', 13);
  await delay(150);
  await recorder.capture();
  await settleUi(recorder.page, { delayMs: 140, animationMs: 500 });
  await recorder.capture();
  if (options.verbose) {
    console.log(`    select: ${selection.text}`);
  }
  return selection;
}

function localizedPattern(language, zh, en) {
  return language === 'zh' ? zh : en;
}

async function runWelcomeScenario(recorder, language, verbose) {
  for (const selector of ['[data-offline-guide]', '[data-lesson-id="models"]']) {
    const clicked = await clickFirst(recorder, [{ name: 'welcome-guide', selectors: [selector] }], { verbose });
    if (!clicked) throw new GalleryError(`welcome (${language}): missing ${selector}`);
    await delay(550);
    await recorder.capture();
  }
}

async function runCoopScenario(recorder, language, verbose) {
  const selectedPreset = await clickFirst(
    recorder,
    [
      {
        name: 'coop-quality-preset',
        selectors: ['.coop-preset'],
        text: localizedPattern(language, '质量优先', 'Quality first'),
      },
    ],
    { verbose },
  );
  if (!selectedPreset) {
    throw new GalleryError(`coop (${language}): no Quality first preset control found`);
  }
  await delay(360);
  await recorder.capture();
  const presetState = await recorder.page.evaluate(`(() => {
    const checked = document.querySelector('.coop-preset input[type="radio"]:checked');
    return checked ? checked.value : '';
  })()`);
  if (presetState !== 'quality') {
    throw new GalleryError(`coop (${language}): preset click did not select quality (got "${presetState}")`);
  }

  const advanced = await clickFirst(
    recorder,
    [
      {
        name: 'coop-advanced',
        selectors: ['.coop-advanced > summary'],
      },
    ],
    { verbose },
  );
  if (!advanced) {
    throw new GalleryError(`coop (${language}): advanced budget and concurrency disclosure not found`);
  }
  await delay(160);
  await recorder.capture();

  const edited = await replaceTextValue(
    recorder,
    {
      name: 'coop-max-parallel',
      selectors: ['#coop-field-maxParallel'],
    },
    '2',
    { verbose },
  );
  if (!edited) {
    throw new GalleryError(`coop (${language}): max parallel text field not found after opening Advanced`);
  }
  const editedState = await recorder.page.evaluate(`(() => {
    const field = document.querySelector('#coop-field-maxParallel');
    const checked = document.querySelector('.coop-preset input[type="radio"]:checked');
    return { value: field ? field.value : '', preset: checked ? checked.value : '' };
  })()`);
  if (editedState.value !== '2' || editedState.preset !== 'custom') {
    throw new GalleryError(
      `coop (${language}): editing max parallel did not produce the expected custom policy (${JSON.stringify(editedState)})`,
    );
  }

  const saveSpecs = [
    {
      name: 'coop-save',
      primary: ['button.primary'],
      fallback: ['button', 'input[type="button"]', 'input[type="submit"]'],
      text: localizedPattern(
        language,
        '^(保存|应用|保存并应用|应用更改|保存设置|保存策略|确认|完成)(\\s|$)',
        '^(Save|Apply|Save and apply|Apply changes|Save settings|Save policy|Confirm|Done)(\\s|$)',
      ),
    },
  ];
  const saved = await clickFirst(recorder, saveSpecs, { verbose });
  if (!saved) {
    throw new GalleryError(`coop (${language}): enabled Save settings action not found`);
  }
  await delay(360);
  await recorder.capture();
  const saveState = await recorder.page.evaluate(`(() => {
    const calls = window.__OSE_GALLERY__ && Array.isArray(window.__OSE_GALLERY__.calls)
      ? window.__OSE_GALLERY__.calls.map((call) => call.action)
      : [];
    const status = document.querySelector('[data-focus="save-status"]');
    return { calls, status: status ? status.textContent.trim() : '' };
  })()`);
  if (!saveState.calls.includes('prefs.save')) {
    throw new GalleryError(`coop (${language}): Save settings did not write synthetic preferences (${JSON.stringify(saveState)})`);
  }
}

async function runToolsScenario(recorder, language, verbose) {
  let actions = 0;
  const scanSpecs = [
    {
      name: 'tools-check',
      primary: ['button.primary'],
      fallback: ['button', 'input[type="button"]', 'input[type="submit"]'],
      text: localizedPattern(
        language,
        '^(重新检测|重新检查|检测环境|检查环境|一键检测|开始检测|检测|检查|重新扫描|扫描|刷新|应用更改|应用|保存设置|保存|验证)(\\s|$)',
        '^(Check again|Re-check|Check environment|Check|Scan|Rescan|Refresh|Apply changes|Apply|Save settings|Save|Verify)(\\s|$)',
      ),
    },
    {
      name: 'tools-any-primary',
      primary: ['button.primary'],
      fallback: [],
    },
  ];
  const scanClicked = await clickFirst(recorder, scanSpecs, { verbose });
  if (scanClicked) {
    actions += 1;
  }

  const toggleSpecs = [
    {
      name: 'tools-toggle',
      selectors: [
        'input[type="checkbox"]:not(:checked)',
        '[role="switch"][aria-checked="false"]',
        '[role="switch"]',
        'input[type="checkbox"]',
      ],
      index: 0,
    },
    {
      name: 'tools-radio',
      selectors: ['input[type="radio"]'],
      index: 0,
    },
  ];
  const toggled = await clickFirst(recorder, toggleSpecs, { verbose });
  if (toggled) {
    actions += 1;
  }

  if (toggled) {
    const saveSpecs = [
      {
        name: 'tools-save',
        primary: ['button.primary'],
        fallback: ['button', 'input[type="button"]', 'input[type="submit"]'],
        text: localizedPattern(
          language,
          '^(保存|应用|保存并应用|应用更改|保存设置|确认|完成)(\\s|$)',
          '^(Save|Apply|Save and apply|Apply changes|Save settings|Confirm|Done)(\\s|$)',
        ),
      },
    ];
    if (await clickFirst(recorder, saveSpecs, { verbose })) {
      actions += 1;
    }
  }

  if (actions === 0) {
    throw new GalleryError(
      `tools (${language}): no scan/check, toggle, or save control found; update the final page selectors`,
    );
  }
  await delay(420);
  await recorder.capture();
}

async function runGifScenario(pageName, recorder, language, verbose) {
  await setCursor(recorder.page, recorder.cursor.x, recorder.cursor.y);
  await mouseMove(recorder.page, recorder.cursor.x, recorder.cursor.y);
  await recorder.capture();
  await delay(760);

  if (pageName === 'welcome') {
    await runWelcomeScenario(recorder, language, verbose);
  } else if (pageName === 'examples' || pageName === 'research') {
    const selector = pageName === 'examples' ? '.examples-results' : '[data-research-file]';
    await recorder.page.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center', behavior: 'smooth' })`);
    await captureScrollFrames(recorder);
    await recorder.capture();
  } else if (pageName === 'coop') {
    await runCoopScenario(recorder, language, verbose);
  } else if (pageName === 'tools') {
    await runToolsScenario(recorder, language, verbose);
  } else {
    throw new GalleryError(`No GIF scenario for ${pageName}`);
  }
}

async function encodeGif(recorder, outputPath, python, temporaryRoot) {
  const frameDir = recorder.frameDir;
  const frames = await recorder.writeFrames();
  const temporaryGif = `${outputPath}.${process.pid}.tmp.gif`;
  const manifestPath = path.join(temporaryRoot, `manifest-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
  const manifest = {
    width: recorder.width,
    height: recorder.height,
    output: temporaryGif,
    frames,
  };
  await writeFile(manifestPath, JSON.stringify(manifest), 'utf8');
  const encoderPath = path.join(temporaryRoot, 'encode_gif.py');
  const result = spawnSync(python.command, [encoderPath, manifestPath], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status !== 0) {
    await rm(temporaryGif, { force: true }).catch(() => {});
    throw new GalleryError(
      `Pillow failed to encode ${path.basename(outputPath)}: ${(result.stderr || result.stdout || result.error?.message || '').trim()}`,
    );
  }
  try {
    const summaryLine = result.stdout.trim().split(/\r?\n/).filter(Boolean).pop();
    let summary;
    try {
      summary = JSON.parse(summaryLine);
    } catch {
      throw new GalleryError(`Unexpected Pillow output for ${path.basename(outputPath)}: ${result.stdout}`);
    }
    const gifBuffer = await readFile(temporaryGif);
    const header = await gifInfo(gifBuffer);
    if (
      header.width !== recorder.width ||
      header.height !== recorder.height ||
      summary.frames < 2
    ) {
      throw new GalleryError(
        `GIF validation failed for ${path.basename(outputPath)}: ${JSON.stringify({ header, summary })}`,
      );
    }
    await mkdir(path.dirname(outputPath), { recursive: true });
    await rm(outputPath, { force: true });
    await rename(temporaryGif, outputPath);
    return summary;
  } catch (error) {
    await rm(temporaryGif, { force: true }).catch(() => {});
    throw error;
  }
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.round(bytes / 1024)} KB`;
}

async function logPageDiagnostics(page, options, label) {
  let calls = [];
  try {
    calls = await page.evaluate('window.__OSE_GALLERY__ ? window.__OSE_GALLERY__.calls : []');
  } catch {
    calls = [];
  }
  const fallback = calls.filter((call) => call.fallback).map((call) => call.action);
  if (fallback.length) {
    console.warn(
      `  [warn] ${label}: synthetic bridge fallback used for ${[...new Set(fallback)].join(', ')}`,
    );
  }
  if (options.verbose) {
    console.log(`  [calls] ${label}: ${calls.map((call) => call.action).join(', ') || '(none)'}`);
  }
}

async function renderStatic(engine, options, { pageName, language, targetPath }) {
  const page = await openCenterPage(engine, options, {
    pageName,
    language,
    width: options.width,
    height: options.height,
    scale: options.scale,
    cursor: false,
  });
  try {
    assertPageClean(page, options, `${pageName}-${language} (static)`);
    const buffer = await captureScreenshot(page);
    const info = await pngInfo(buffer);
    const expectedWidth = Math.round(options.width * options.scale);
    const expectedHeight = Math.round(options.height * options.scale);
    if (info.width !== expectedWidth || info.height !== expectedHeight) {
      throw new GalleryError(
        `Unexpected PNG size ${info.width}x${info.height}; expected ${expectedWidth}x${expectedHeight}`,
      );
    }
    await writeAtomic(targetPath, buffer);
    if (pageName === 'welcome') {
      await page.evaluate(`(async () => {
        document.querySelector('[data-offline-guide]').click()
        for (let index = 0; index < 120; index++) {
          if (document.querySelector('[data-lesson-id="models"]')) {
            await document.fonts.ready
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            return
          }
          await new Promise(resolve => requestAnimationFrame(resolve))
        }
        throw new Error("Offline lessons did not appear")
      })()`)
      assertPageClean(page, options, `guide-${language}`)
      await writeAtomic(path.join(options.outDir, `guide-${language}.png`), await captureScreenshot(page))
    }
    await logPageDiagnostics(page, options, `${pageName}-${language} png`);
    console.log(
      `  png  ${path.basename(targetPath)}  ${info.width}x${info.height}  ${formatBytes(buffer.length)}`,
    );
  } catch (error) {
    await logPageDiagnostics(page, options, `${pageName}-${language} png (failed)`).catch(() => {});
    throw error;
  } finally {
    await page.close();
  }
}

async function renderGif(engine, options, { pageName, language, targetPath, temporaryRoot, python }) {
  const page = await openCenterPage(engine, options, {
    pageName,
    language,
    width: options.gifWidth,
    height: options.gifHeight,
    scale: options.gifScale,
    cursor: true,
  });
  const frameDir = path.join(
    temporaryRoot,
    'frames',
    `${pageName}-${language}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  );
  const recorder = new GifRecorder(page, {
    width: options.gifWidth,
    height: options.gifHeight,
    frameDir,
  });
  try {
    await runGifScenario(pageName, recorder, language, options.verbose);
    assertPageClean(page, options, `${pageName}-${language} (gif)`);
    recorder.finish(1200);
    const summary = await encodeGif(recorder, targetPath, python, temporaryRoot);
    await logPageDiagnostics(page, options, `${pageName}-${language} gif`);
    console.log(
      `  gif  ${path.basename(targetPath)}  ${summary.width}x${summary.height}  ${summary.frames} frames  ${formatBytes(summary.bytes)}`,
    );
  } catch (error) {
    await logPageDiagnostics(page, options, `${pageName}-${language} gif (failed)`).catch(() => {});
    throw error;
  } finally {
    await page.close();
    await rm(frameDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }).catch(() => {});
  }
}

async function engineCheck(options, chromePath, temporaryRoot) {
  const profileDir = path.join(temporaryRoot, 'engine-check-profile');
  await mkdir(profileDir, { recursive: true });
  const engine = await ChromeEngine.launch(chromePath, profileDir);
  try {
    const version = await engine.cdp.send('Browser.getVersion');
    const page = await engine.createPage({ centerDir: CENTER_DIR, verbose: options.verbose });
    try {
      const userAgent = await page.evaluate('navigator.userAgent');
      console.log(`Chrome: ${chromePath}`);
      console.log(`Browser: ${version.product}`);
      console.log(`Headless user agent: ${userAgent}`);
    } finally {
      await page.close();
    }
  } finally {
    await engine.close();
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  if (options.engineCheck) {
    const chromePath = locateChrome(options.chrome);
    const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'ose-gallery-engine-'));
    try {
      await engineCheck(options, chromePath, temporaryRoot);
    } finally {
      if (!options.keepTemp) {
        await rm(temporaryRoot, {
          recursive: true,
          force: true,
          maxRetries: 6,
          retryDelay: 120,
        }).catch(() => {});
      } else {
        console.log(`Temporary directory kept: ${temporaryRoot}`);
      }
    }
    return;
  }

  const missing = (await findMissingCenterFiles(options.pages)).missing;
  const chromePath = locateChrome(options.chrome);
  if (options.check) {
    console.log(`Chrome: ${chromePath}`);
    if (missing.length) {
      console.log(`Center files not ready: ${missing.join(', ')}`);
      process.exitCode = 2;
      return;
    }
    console.log('Center files: index.html, app.js, base.css present');
    const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'ose-gallery-check-'));
    try {
      await engineCheck(options, chromePath, temporaryRoot);
    } finally {
      if (!options.keepTemp) {
        await rm(temporaryRoot, {
          recursive: true,
          force: true,
          maxRetries: 6,
          retryDelay: 120,
        }).catch(() => {});
      }
    }
    return;
  }

  if (missing.length) {
    throw new GalleryError(
      `Center source is not ready (${missing.join(', ')}). Run --check to inspect, or run this script after the center files land.`,
    );
  }

  const selectedPages = [];
  const skipped = [];
  for (const pageName of options.pages) {
    const hasModule =
      pageName === 'welcome' ||
      pageName === 'desktop' ||
      (await pathExists(path.join(CENTER_DIR, `${pageName}.js`)));
    if (options.allowMissing && !hasModule) {
      skipped.push(pageName);
    } else {
      selectedPages.push(pageName);
    }
  }
  if (!selectedPages.length) {
    throw new GalleryError('No selected center pages are available yet');
  }

  const needsGif = options.formats.includes('gif');
  const python = needsGif ? locatePython() : null;
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'ose-gallery-'));
  const profileDir = path.join(temporaryRoot, 'chrome-profile');
  await mkdir(profileDir, { recursive: true });
  await mkdir(options.outDir, { recursive: true });
  if (python) {
    await writeFile(path.join(temporaryRoot, 'encode_gif.py'), PYTHON_GIF_ENCODER, 'utf8');
  }

  console.log(`Center: ${CENTER_DIR}`);
  console.log(`Output: ${options.outDir}`);
  if (skipped.length) {
    console.log(`Skipped (module not present): ${skipped.join(', ')}`);
  }
  if (options.formats.includes('png')) {
    console.log(
      `Static PNG: ${options.width}x${options.height} @${options.scale}x (${Math.round(options.width * options.scale)}x${Math.round(options.height * options.scale)})`,
    );
  }
  if (needsGif) {
    console.log(
      `GIF: ${options.gifWidth}x${options.gifHeight} viewport, ${options.gifScale}x capture, Pillow ${python.pillow}`,
    );
  }

  let engine = null;
  try {
    engine = await ChromeEngine.launch(chromePath, profileDir);
    for (const pageName of selectedPages) {
      for (const language of options.langs) {
        if (options.formats.includes('png')) {
          const target = path.join(options.outDir, `${pageName}-${language}.png`);
          await renderStatic(engine, options, { pageName, language, targetPath: target });
        }
        if (needsGif) {
          const target = path.join(options.outDir, `${pageName}-${language}.gif`);
          await renderGif(engine, options, {
            pageName,
            language,
            targetPath: target,
            temporaryRoot,
            python,
          });
        }
      }
    }
  } finally {
    if (engine) {
      await engine.close();
    }
    if (!options.keepTemp) {
      await rm(temporaryRoot, {
        recursive: true,
        force: true,
        maxRetries: 8,
        retryDelay: 120,
      }).catch((error) => {
        console.warn(`Temporary cleanup incomplete: ${error.message}`);
      });
    } else {
      console.log(`Temporary directory kept: ${temporaryRoot}`);
    }
  }
  console.log('Gallery render complete.');
}

main().catch((error) => {
  console.error(error instanceof GalleryError ? error.message : error.stack || error);
  process.exitCode = 1;
});
