# SciNexus · 科研枢纽 桌面版：构建与调试 / Desktop: Build and Debugging

> **当前源码 / Current source** · `0.9.0-rc.3` · `npm run dist` → `dist/SciNexus-0.9.0-rc.3-Windows-x64.exe`（未签名 / unsigned）。下文的 0.4.1 是稳定版历史说明。For the stable build, check out `v0.4.1`.

### 对话附件 / Conversation attachments

对话输入框的文件选择器不再按扩展名过滤，可选择任意本地文件（包括图片、PDF、文本/代码、科研数据、常见办公文档及其他二进制文件）。应用层不再设置固定文件大小上限；实际可上传大小由本机内存、桌面传输能力、接口协议和所接入模型或服务商决定。已知类型沿用对应 MIME，未知或通用二进制类型回退为 `application/octet-stream`。附件会按原文件名和 MIME 类型发送，后端也不再按非文本二进制附件的 base64 传输长度误计提示词。**附件内容能否被直接解析取决于所接入的模型或服务商**，不能把“允许选择/发送”误解为每个模型都原生支持该格式，也不代表本应用在本地解析了所有文件。

The composer’s file picker no longer filters by extension, so any local file can be selected (including images, PDFs, text/code, scientific data, common office documents, and other binary files). The per-file limit remains `20 MiB`, and larger files are rejected; known types keep their MIME mappings, while unknown or generic binary types fall back to `application/octet-stream`. Attachments are sent with their original filename and MIME type, and the backend no longer counts base64 transport of non-text binary attachments as prompt tokens. **Whether attachment contents can be directly interpreted depends on the connected model or provider**; allowing selection or sending does not mean every model natively supports that format, nor that this app parses every file locally.

### 构建带跨模型压缩的运行时 / Build the runtime with cross-model compaction

**中文**

本轮的上下文恢复改动位于 [context-recovery.patch](script/context-recovery.patch)（覆盖后端上下文压缩、重试、唤醒、提供商错误/Responses 处理、前端 `session-context` 及相关测试，不含用户配置），任意本地文件附件改动位于 [attachment-universal.patch](script/attachment-universal.patch)（覆盖附件选择器、MIME 回退、非文本二进制 token 计数及相关测试，不含用户配置）。`npm run prepare-app`、`npm start` 与 `npm run dist` 默认调用 [`script/runtime.py`](script/runtime.py)，自动完成以下步骤：

- **固定上游源码与校验**：下载 OpenScience **`v2.0.156`** 源码包（`openscience-2.0.156.tar.gz`，<https://github.com/synthetic-sciences/openscience/archive/refs/tags/v2.0.156.tar.gz>），校验 SHA-256 `f81017eece8d760cd249fcc0dcbaa380072f815d0bd653d9c3baa42684880d4e` 后缓存到 `.runtime/`。解压到临时目录时校验条目路径均位于 `openscience-2.0.156/` 下且不含 `..`。
- **Bun `1.3.14` 校验与准备**：依次检查缓存的 `.runtime\bun-1.3.14\bun.exe` 与 `PATH` 中的 `bun`（均校验 `--version` 为 `1.3.14`）；Windows 上未找到时自动下载 `bun-windows-x64.zip`（<https://github.com/oven-sh/bun/releases/download/bun-v1.3.14/bun-windows-x64.zip>），校验 SHA-256 `0a0620930b6675d7ba440e81f4e0e00d3cfbe096c4b140d3fff02205e9e18922` 并复核版本号（非 Windows 需在 `PATH` 预装 Bun `1.3.14`）。
- **补丁应用与构建**：需要 `PATH` 中的 `git`。在临时源码目录依次对 `script/context-recovery.patch` 与 `script/attachment-universal.patch` 执行 `git apply --check` 与 `git apply`，设置 `OPENSCIENCE_CHANNEL=local`、`OPENSCIENCE_VERSION=2.0.156`，执行 `bun install --frozen-lockfile`，按需运行补丁测试，然后执行 `bun run --cwd backend/cli build --target=windows-x64`，原子替换 `.runtime\openscience.exe` 并写入溯源记录 `.runtime\runtime-build.json`（含 `version`、`mode`、`binary_sha256`；`patched` 模式另含两份补丁合并摘要 `patch_sha256`、`source_sha256`、`bun_version` 与 `checks`）。
- **缓存复用**：当 `.runtime\runtime-build.json` 的 `mode` 为 `patched`，且 `version`、`source_sha256`、`bun_version`、`patch_sha256` 与 `.runtime\openscience.exe` 的 `binary_sha256` 均匹配时，直接复用缓存。
- **默认回退与严格/CI 模式**：非严格模式下若补丁构建失败，`runtime.py` 会打印警告并回退下载官方预编译运行时（`openscience-windows-x64.zip`，SHA-256 `7f8834215399c1d5655588983788457ac4da8871e1469de197d7ccf155ea70e8`，记录 `mode: "official"`），**不含 `context-recovery.patch` 与 `attachment-universal.patch`**。传入 `--strict` 或设置 `OPENSCIENCE_RUNTIME_STRICT`（真值：`1`、`true`、`yes`、`on`）时直接失败、不回退。Windows CI（`../.github/workflows/windows-ci.yml`）默认设置 `OPENSCIENCE_RUNTIME_STRICT=1` 与 `OPENSCIENCE_RUNTIME_TESTS=1`，预装 Bun `1.3.14`，并校验 `.runtime/runtime-build.json` 的 `mode: "patched"`、`version`、`checks: true`、`patch_sha256` 与 `binary_sha256`。
- **测试与官方回退命令**：设置 `OPENSCIENCE_RUNTIME_TESTS`（真值同上）时，会运行 5 个后端测试（`./test/session/responses-overflow.test.ts`、`./test/session/wake.test.ts`、`./test/session/compaction.test.ts`、`./test/session/retry.test.ts`、`./test/session/compaction-edge.test.ts`）和 2 个前端测试（`./src/pages/session-context.test.ts`、`./src/components/prompt-attachment.test.ts`）。`OPENSCIENCE_RUNTIME` 可设为 `patched`（默认）或 `official`。

**English**

The context-recovery changes live in [context-recovery.patch](script/context-recovery.patch) (covering backend compaction, retry, wake, provider error/Responses handling, frontend `session-context`, and related tests, with no user profiles or private config), and the arbitrary-local-file attachment changes live in [attachment-universal.patch](script/attachment-universal.patch) (covering the attachment picker, MIME fallback, non-text binary token counting, and related tests, with no user profiles or private config). `npm run prepare-app`, `npm start`, and `npm run dist` run [`script/runtime.py`](script/runtime.py) by default:

- **Pinned upstream source & verification**: Downloads the OpenScience **`v2.0.156`** source archive (`openscience-2.0.156.tar.gz`, <https://github.com/synthetic-sciences/openscience/archive/refs/tags/v2.0.156.tar.gz>), verifies SHA-256 `f81017eece8d760cd249fcc0dcbaa380072f815d0bd653d9c3baa42684880d4e`, caches it in `.runtime/`, and extracts it into a temporary directory while enforcing that every member stays under `openscience-2.0.156/` with no `..` segments.
- **Pinned Bun `1.3.14` verification**: Checks cached `.runtime\bun-1.3.14\bun.exe`, then `bun` on `PATH` (requiring `--version` to equal `1.3.14`). On Windows, if missing, it downloads `bun-windows-x64.zip` (<https://github.com/oven-sh/bun/releases/download/bun-v1.3.14/bun-windows-x64.zip>), verifies SHA-256 `0a0620930b6675d7ba440e81f4e0e00d3cfbe096c4b140d3fff02205e9e18922`, and re-checks the reported version (on non-Windows, Bun `1.3.14` must be on `PATH`).
- **Patching & build**: Requires `git` on `PATH`. Runs `git apply --check` and `git apply` with `script/context-recovery.patch` and `script/attachment-universal.patch` in the temporary source tree, sets `OPENSCIENCE_CHANNEL=local` and `OPENSCIENCE_VERSION=2.0.156`, runs `bun install --frozen-lockfile`, optionally runs the patch tests, builds `backend/cli` with `--target=windows-x64`, atomically installs `.runtime\openscience.exe`, and writes provenance to `.runtime\runtime-build.json` (`version`, `mode`, `binary_sha256`, plus the combined `patch_sha256`, `source_sha256`, `bun_version`, and `checks` in `patched` mode).
- **Cache reuse**: Reuses the cached binary when `.runtime\runtime-build.json` reports `mode: "patched"` and `version`, `source_sha256`, `bun_version`, `patch_sha256`, and the `.runtime\openscience.exe` `binary_sha256` all match.
- **Fallback & strict/CI behavior**: Without strict mode, if the patched build fails, `runtime.py` warns and falls back to the official prebuilt runtime (`openscience-windows-x64.zip`, SHA-256 `7f8834215399c1d5655588983788457ac4da8871e1469de197d7ccf155ea70e8`, stamped `mode: "official"`), **without** `context-recovery.patch` or `attachment-universal.patch`. Pass `--strict` or set `OPENSCIENCE_RUNTIME_STRICT` (truthy: `1`, `true`, `yes`, `on`) to fail instead of falling back. Windows CI (`../.github/workflows/windows-ci.yml`) sets `OPENSCIENCE_RUNTIME_STRICT=1` and `OPENSCIENCE_RUNTIME_TESTS=1`, installs Bun `1.3.14`, and verifies `.runtime/runtime-build.json` (`mode: "patched"`, `version`, `checks: true`, `patch_sha256`, and `binary_sha256`).
- **Tests & official runtime option**: Setting `OPENSCIENCE_RUNTIME_TESTS` (same truthy values) runs five backend tests (`./test/session/responses-overflow.test.ts`, `./test/session/wake.test.ts`, `./test/session/compaction.test.ts`, `./test/session/retry.test.ts`, `./test/session/compaction-edge.test.ts`) and two frontend tests (`./src/pages/session-context.test.ts`, `./src/components/prompt-attachment.test.ts`). `OPENSCIENCE_RUNTIME` accepts `patched` (default) or `official`.

```powershell
# 忽略缓存并严格重建带补丁的运行时 / Force strict rebuild of the patched runtime
npm run runtime:rebuild

# 严格构建并同时运行补丁测试 / Strict rebuild with patch tests
$env:OPENSCIENCE_RUNTIME_TESTS = '1'
npm run runtime:rebuild

# 直接切换为官方预编译运行时（不含补丁） / Switch to the official prebuilt runtime (no patch)
npm run runtime:official
```

`npm run runtime:rebuild` 对应 `python script/runtime.py --rebuild --strict`；`npm run runtime:official` 对应 `python script/runtime.py --official`。 / `npm run runtime:rebuild` runs `python script/runtime.py --rebuild --strict`; `npm run runtime:official` runs `python script/runtime.py --official`.

## 1. 产品与来源 / Product and Provenance

**中文**  
**科研枢纽（SciNexus，展示名：`SciNexus · 科研枢纽`；科研智能体工作台，寓意“连接模型、工具与研究”）**原名 `OpenScience 科研增强版` / `OpenScience Enhanced`；`2026-12-26` Windows 11 x64 正式版本为 **`v0.4.1`**（仅图标更新，未签名，[下载 `SciNexus-0.4.1-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe) · [主仓库 `Lenin19171107/scinexus-desktop`](https://github.com/Lenin19171107/scinexus-desktop)），配套喜鹊 Agent 插件 **`v0.2.1`**（[`magpie-agent-scinexus-0.2.1.zip`](https://github.com/Lenin19171107/magpie-agent-scinexus/releases/download/v0.2.1/magpie-agent-scinexus-0.2.1.zip) · [插件仓库 `Lenin19171107/magpie-agent-scinexus`](https://github.com/Lenin19171107/magpie-agent-scinexus) · [喜鹊入口](https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus)），许可证 Apache-2.0。基于 Synthetic Sciences 的 OpenScience 2.0.156 独立维护的 Windows 社区衍生版，**不是上游官方产品**（上游源码：<https://github.com/synthetic-sciences/openscience/tree/v2.0.156>）。仓库根目录的 `LICENSE`、`NOTICE` 与 `TRADEMARKS.md`（`desktop` 的上一级）包含完整许可、第三方声明与商标/来源说明，打包时随应用分发。此前正式版为 `0.4.0` / `0.2.0`（`v0.4.1` / `v0.2.1` 仅更新应用图标），历史候选版为 `0.4.0-rc.1` / `0.2.0-rc.1`；本版不配置自动发布。

**English**  
**SciNexus · 科研枢纽** (**Research Agent Workspace**; “Connect models, tools, and research”), formerly `OpenScience Enhanced`, is released for Windows 11 x64 as **`v0.4.1`** (`2026-12-26`, icon-only update, unsigned; [download `SciNexus-0.4.1-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe) · [repository `Lenin19171107/scinexus-desktop`](https://github.com/Lenin19171107/scinexus-desktop)), paired with Magpie Agent plugin **`v0.2.1`** ([`magpie-agent-scinexus-0.2.1.zip`](https://github.com/Lenin19171107/magpie-agent-scinexus/releases/download/v0.2.1/magpie-agent-scinexus-0.2.1.zip) · [plugin repository `Lenin19171107/magpie-agent-scinexus`](https://github.com/Lenin19171107/magpie-agent-scinexus) · [Magpie entry](https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus)), under Apache-2.0. An independently maintained Windows community edition based on OpenScience 2.0.156 by Synthetic Sciences. **Not an official upstream product or release** (upstream source: <https://github.com/synthetic-sciences/openscience/tree/v2.0.156>). The repository-root `LICENSE`, `NOTICE`, and `TRADEMARKS.md` (the parent directory of `desktop`) contain the full license, third-party notices, and trademark/provenance notices and are bundled with the app. Prior release was `0.4.0` / `0.2.0` (`v0.4.1` / `v0.2.1` updates only the app icon), and prior candidates were `0.4.0-rc.1` / `0.2.0-rc.1`; no automated publishing is configured.

## 2. 环境与依赖 / Requirements and Dependencies

**中文**

- 在 Windows 11 x64 上使用 Node.js 24 与 npm、Python 3.11 或更高版本（命令 `python`）、`git`（用于应用 `context-recovery.patch` 与 `attachment-universal.patch`）、系统自带的 .NET Framework `v4.0.30319` C# 编译器 `csc.exe`，以及 Bun `1.3.14`（可在 `PATH` 预装，Windows 上缺失时由 `script/runtime.py` 自动下载并校验）。构建以 Node.js 24、Python 3.13 和 Bun `1.3.14` 验证。
- 在 `desktop` 目录执行 `npm ci`。首次执行可能需要联网下载 npm 依赖、固定上游源码、Bun `1.3.14`（或回退时的官方运行时）。
- 运行时依赖：`electron-updater 6.8.9`、`zod 4.1.8`。
- 开发与视觉库依赖：`electron 44.5.1`、`electron-builder 26.15.3`、`d3 7.9.2`、`katex 0.19.1`、`mermaid 12.4.1`、`molstar 5.13.1`、`plotly.js-dist-min 4.3.1`、`three 0.187.0`。
- `script/runtime.py` 默认下载固定上游源码 `openscience-2.0.156.tar.gz`（SHA-256 `f81017eece8d760cd249fcc0dcbaa380072f815d0bd653d9c3baa42684880d4e`），校验 Bun `1.3.14`（Windows 下载包 `bun-windows-x64.zip`，SHA-256 `0a0620930b6675d7ba440e81f4e0e00d3cfbe096c4b140d3fff02205e9e18922`），应用 `script/context-recovery.patch` 与 `script/attachment-universal.patch` 构建 `desktop\.runtime\openscience.exe` 并写入 `.runtime\runtime-build.json`。非严格模式构建失败或显式指定 `--official` / `OPENSCIENCE_RUNTIME=official` 时，下载并校验官方预编译包 `openscience-windows-x64.zip`（`v2.0.156`，SHA-256 `7f8834215399c1d5655588983788457ac4da8871e1469de197d7ccf155ea70e8`）缓存到 `.runtime/`。

**English**

- Use Windows 11 x64, Node.js 24 with npm, Python 3.11 or later (the `python` command), `git` (to apply `context-recovery.patch` and `attachment-universal.patch`), the built-in .NET Framework `v4.0.30319` C# compiler `csc.exe`, and Bun `1.3.14` (either on `PATH` or auto-downloaded and verified on Windows by `script/runtime.py`). The build environment uses Node.js 24, Python 3.13, and Bun `1.3.14`.
- Run `npm ci` in `desktop`. The first run may need network access for npm packages, the pinned upstream source, and Bun `1.3.14` (or the official fallback runtime).
- Runtime dependencies: `electron-updater 6.8.9`, `zod 4.1.8`.
- Development and visual-library dependencies: `electron 44.5.1`, `electron-builder 26.15.3`, `d3 7.9.2`, `katex 0.19.1`, `mermaid 12.4.1`, `molstar 5.13.1`, `plotly.js-dist-min 4.3.1`, `three 0.187.0`.
- By default, `script/runtime.py` downloads the pinned upstream source `openscience-2.0.156.tar.gz` (SHA-256 `f81017eece8d760cd249fcc0dcbaa380072f815d0bd653d9c3baa42684880d4e`), verifies Bun `1.3.14` (Windows archive `bun-windows-x64.zip`, SHA-256 `0a0620930b6675d7ba440e81f4e0e00d3cfbe096c4b140d3fff02205e9e18922`), applies `script/context-recovery.patch` and `script/attachment-universal.patch`, builds `desktop\.runtime\openscience.exe`, and records `.runtime\runtime-build.json`. When a non-strict patched build fails or `--official` / `OPENSCIENCE_RUNTIME=official` is set, it downloads and verifies the official prebuilt archive `openscience-windows-x64.zip` (`v2.0.156`, SHA-256 `7f8834215399c1d5655588983788457ac4da8871e1469de197d7ccf155ea70e8`) into `.runtime/`.

## 3. PowerShell 7 与内置终端 / PowerShell 7 and the Built-in Terminal

**中文**  
内置终端与模型命令固定使用 PowerShell 7，不回退到 Windows PowerShell 5.1 或 `cmd.exe`。构建时 `script/build-shell.mjs` 调用系统自带的 `csc.exe`，将 `src/terminal/launcher.cs` 编译为 `src/terminal/bin/pwsh.exe`（唯一产物）。应用仅使用检测到的 PowerShell 7，探测覆盖 PATH、微软商店 `WindowsApps` 别名及标准安装位置。

未检测到 PowerShell 7 时，配置中心会给出提示与安装/复检入口，也可从菜单“科研增强 → PowerShell 7…”（英文界面为“Research → PowerShell 7…”；以当前构建显示的菜单品牌名为准）进入。经用户确认后，仅通过 WinGet 官方源安装 Microsoft.PowerShell 稳定版；没有 WinGet 时显示微软官方安装说明。安装位置由微软安装程序管理，是否需要管理员权限取决于系统环境。安装后请按提示复检并重启科研枢纽（SciNexus）。可以跳过安装并继续普通对话，但需要执行命令的任务会明确停下，等待 PowerShell 7。上游专门的 POSIX 科研计算作业仍单独要求 Git Bash。微软官方说明：<https://learn.microsoft.com/zh-cn/powershell/scripting/install/install-powershell-on-windows>。

**English**  
The built-in terminal and model commands use PowerShell 7 only and do not fall back to Windows PowerShell 5.1 or `cmd.exe`. At build time, `script/build-shell.mjs` invokes the built-in `csc.exe` to compile `src/terminal/launcher.cs` into `src/terminal/bin/pwsh.exe` (the only output). The app uses only a detected PowerShell 7, probing `PATH`, the Microsoft Store `WindowsApps` alias, and standard installation locations.

When PowerShell 7 is missing, the app's settings center shows a notice with install and recheck actions; the same flow is available from the menu `科研增强 → PowerShell 7…` (`Research → PowerShell 7…` in English; follow the menu brand label shown in your build). After user confirmation, it installs stable Microsoft.PowerShell from the official WinGet source only; without WinGet, it shows Microsoft's official installation guidance. Microsoft's installer controls the installation location, and administrator rights depend on the system environment. After installing, recheck and restart SciNexus as prompted. The user may skip installation and continue ordinary conversations, but tasks that run commands stop clearly and wait for PowerShell 7. Dedicated POSIX scientific computing jobs inherited from upstream still require Git Bash separately. Microsoft documentation: <https://learn.microsoft.com/zh-cn/powershell/scripting/install/install-powershell-on-windows>.

## 4. 源码运行 / Run from Source

在 `desktop` 目录执行 / From the `desktop` directory:

```powershell
npm ci
npm start
```

**中文**  
`prestart` 会自动执行 `npm run prepare-app`：`python script/runtime.py` 默认基于固定上游源码与 `context-recovery.patch`、`attachment-universal.patch` 构建或复用带补丁的运行时（非严格模式下失败会回退到官方预编译运行时；可改用 `npm run runtime:rebuild` 强制严格重建，或 `npm run runtime:official` 切换官方运行时）；`node script/build-visual-libs.mjs --if-missing` 在 `src/visual/lib` 缺少 `manifest.json` 或 `licenses/` 时从 `node_modules` 生成离线视觉库与清单；`node script/build-shell.mjs` 构建终端启动器；`node script/bridges.mjs` 生成并语法检查 `src/workspace-preload.cjs`；`node script/installer-license.mjs` 根据仓库根目录的 `LICENSE` 与社区版声明生成 `build/installer-license.txt` 与 `build/installer-license-utf16le.txt`；`node script/build-setup.mjs` 使用 Windows 自带的 .NET Framework 4.8 和 C# 编译器编译 `build/setup` 中的安装窗口（无需另装 SDK）。也可单独运行 `npm run prepare-app`、`npm run preview-setup`（离屏输出安装窗口各页 PNG，不弹窗），或运行 `npm run visual-libs` 强制重建视觉库。`npm start` 启动 Electron，从 `desktop\.runtime\openscience.exe` 在随机本机回环端口启动 sidecar（`serve --port <port> --print-logs`），通过 `/global/health` 健康检查后加载工作区。

**English**  
`prestart` runs `npm run prepare-app` automatically: `python script/runtime.py` builds or reuses the patched OpenScience runtime from the pinned upstream source and `context-recovery.patch` + `attachment-universal.patch` by default (falling back to the official prebuilt runtime unless strict mode is set; use `npm run runtime:rebuild` for a forced strict rebuild or `npm run runtime:official` for the official prebuilt runtime); `node script/build-visual-libs.mjs --if-missing` builds the offline visual libraries and manifest from `node_modules` when `manifest.json` or `licenses/` is missing under `src/visual/lib`; `node script/build-shell.mjs` builds the terminal launcher; `node script/bridges.mjs` generates and syntax-checks `src/workspace-preload.cjs`; `node script/installer-license.mjs` writes `build/installer-license.txt` and `build/installer-license-utf16le.txt` from the repository-root `LICENSE` and community-edition notices; and `node script/build-setup.mjs` compiles the setup window under `build/setup` using the .NET Framework 4.8 and C# compiler shipped with Windows (no extra SDK required). You can also run `npm run prepare-app` alone, `npm run preview-setup` to render off-screen PNG previews of each setup page without opening a window, or `npm run visual-libs` to force a rebuild of the visual libraries. `npm start` launches Electron, which starts the sidecar from `desktop\.runtime\openscience.exe` on a random loopback port (`serve --port <port> --print-logs`) and loads the workspace after the `/global/health` check passes.

## 5. 调试与日志 / Debugging and Logs

**中文**

- 为兼容旧版数据与配置，默认配置根目录仍为 **`%APPDATA%\OpenScience Enhanced`**（包含 `config\`、`state\`（含离线入门进度与按项目隔离的研究记录等本地状态）、`data\`、`preferences.json` 及上一版 `preferences.previous.json`），不随新展示名自动迁移或改名。喜鹊接入配置仍使用 `~/.config/openscience-enhanced/magpie.json`（内部提供商 ID `ose-magpie`，隔离 `--user-data-dir` 实例不读取该文件）。调试时建议用独立目录隔离：

  ```powershell
  npm start -- --user-data-dir=C:\path\to\debug-profile
  ```

- sidecar 的 stdout/stderr 写入 `<userData>\logs\openscience-sidecar.log`；开发运行同时在终端回显，启动失败时会打印日志末尾。每次启动轮转日志，保留前 5 次运行的 `openscience-sidecar.prev.log`、`openscience-sidecar.prev.2.log` … `openscience-sidecar.prev.5.log`。正常安装版在 Windows 也使用配置目录下的 `logs`。
- 本地中文覆盖、桥接与配置中心错误日志写入 `<userData>\override.log`（超过 512 KB 时自动清空重写）。
- 打包版会拒绝调试器、远程调试、V8 标志及子进程包装类开关，并通过 Electron fuse 关闭 `NODE_OPTIONS`、命令行 `--inspect` 和 `ELECTRON_RUN_AS_NODE`；菜单中的重新加载与开发者工具仅在未打包运行提供。调试请使用 `npm start`。

**English**

- For compatibility with earlier releases, the default profile root remains **`%APPDATA%\OpenScience Enhanced`** (containing `config\`, `state\` including offline guide progress and per-project research records, `data\`, `preferences.json`, and the previous version `preferences.previous.json`) and is not derived from the new display name. Magpie integration config likewise remains at `~/.config/openscience-enhanced/magpie.json` (internal provider ID `ose-magpie`; ignored by isolated `--user-data-dir` instances). Use a separate profile for debugging:

  ```powershell
  npm start -- --user-data-dir=C:\path\to\debug-profile
  ```

- The sidecar's stdout/stderr is written to `<userData>\logs\openscience-sidecar.log`; development runs also echo it to the terminal, and a failed startup prints the tail of the log. Logs rotate on each start, keeping the previous five runs as `openscience-sidecar.prev.log`, `openscience-sidecar.prev.2.log`, … `openscience-sidecar.prev.5.log`. A normally installed Windows app also uses `logs` under its profile directory.
- Local Chinese override, bridge, and settings-center log entries are written to `<userData>\override.log` (truncated automatically above 512 KB).
- Packaged builds refuse debugger, remote-debugging, V8-flag, and child-process wrapper switches, and disable `NODE_OPTIONS`, CLI `--inspect`, and `ELECTRON_RUN_AS_NODE` through Electron fuses. The menu's reload and developer tools are available only in unpackaged runs. Use `npm start` for debugging.

## 6. 打包 / Packaging

在 `desktop` 目录执行 / From the `desktop` directory:

```powershell
npm ci
npm run dist
```

Electron 44 采用按需下载。打包前 `predist` 先执行依赖自带的 `install-electron`，准备与锁文件版本一致的 Windows 运行文件。首次下载需要联网。

Electron 44 downloads its binaries on demand. The `predist` step runs the bundled `install-electron` command to prepare the pinned Windows runtime. The first download needs network access.

**中文**  
`predist` 会自动再次执行 `install-electron && npm run prepare-app`。`npm run dist` 执行 `electron-builder --win nsis --x64 --config electron-builder.mjs --publish never`（仅本地打包，不自动发布），产物输出到 `desktop\dist`。正式版 `v0.4.1` 安装包为 **[`SciNexus-0.4.1-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe)**（未签名；此前正式版 `0.4.0` 使用 `SciNexus-0.4.0-Windows-x64.exe`，候选版 `0.4.0-rc.1` 使用 `SciNexus-0.4.0-rc.1-Windows-x64.exe`，历史 `0.3.0` / `0.2.3` 本地预览包沿用 `OpenScience-Enhanced-<version>-Windows-x64.exe`）。

- **品牌与兼容标识**：`desktop/electron-builder.mjs` 从 `desktop/brand.json` 读取并随包打包品牌配置（`appId: brand.windowsId`、`productName`/`executableName: brand.name`）。新装展示产品名与安装目录叶名为 `SciNexus`（显示 `SciNexus · 科研枢纽`），同时保留全部既有技术兼容标识：`appId` 为 `org.openscienceenhanced.desktop`、原 npm 内部包名为 `openscience-enhanced`、默认配置根为 `%APPDATA%\OpenScience Enhanced`、喜鹊 Agent ID 为 `openscience-enhanced`、喜鹊配置路径为 `~/.config/openscience-enhanced/magpie.json`（提供商 ID `ose-magpie`），并保留上游运行时名 `openscience.exe` 与 `OPENSCIENCE_CONFIG_DIR` 等环境变量；`asar: true`，`src/visual/lib/**` 解包到 `app.asar.unpacked`。从 `0.4.0`、`0.4.0-rc.1`、`0.3.0`、`0.2.3` 等旧版升级时沿用原安装位置并保留项目、对话、设置、手工模型配置与校准（旧版喜鹊插件需先停用再加载新版）。打包产物仅以本机构建、归档检查及离屏验证为准，不宣称已完成全部实机桌面或远端 CI 验证。
- 安装界面与 NSIS：自写安装窗口源码位于 `desktop/build/setup`（C# 5 + XAML，基于 Windows 自带的 .NET Framework 4.8），由 `desktop/script/build-setup.mjs` 调用系统自带的 C# 编译器构建（无需另装 SDK）；运行 `npm run preview-setup` 可离屏输出各页 PNG 预览而不弹窗。NSIS 默认按用户安装（`oneClick:false`、`perMachine:false`），创建桌面与开始菜单快捷方式，卸载时保留用户数据，支持 `zh_CN` 与 `en_US`；交互安装通过单一安装窗口贯穿选择、安装与完成并在成功后自动启动应用，窗口启动不了时由 `build/installer-OpenScience.nsh` 退回读取 `build/installer-license-utf16le.txt` 的 NSIS 原生页面（静默安装 `/S` 保持无窗口且默认不启动）。致谢：安装窗口的设计做法参考了 `microsoft/microsoft-ui-xaml`、`bloxstraplabs/bloxstrap` 与 `lepoco/wpfui`（均为 MIT 许可；只参考做法，未复制代码）。
- `extraResources`：`.runtime\openscience.exe` → `resources\sidecar\openscience.exe`；`src\terminal\bin`（含 `pwsh.exe`）→ `resources\terminal`；`src\coop` 的 `*.mjs`、`*.md` → `resources\coop`，`node_modules\zod` → `resources\coop\node_modules\zod`；`LICENSE`、`NOTICE`、`TRADEMARKS.md` → `resources` 根目录。

**English**  
`predist` runs `install-electron && npm run prepare-app` automatically. `npm run dist` runs `electron-builder --win nsis --x64 --config electron-builder.mjs --publish never` (local build only, no automated publishing), writing to `desktop\dist`. The `v0.4.1` release installer is **[`SciNexus-0.4.1-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe)** (unsigned; prior release `0.4.0` used `SciNexus-0.4.0-Windows-x64.exe`, candidate `0.4.0-rc.1` used `SciNexus-0.4.0-rc.1-Windows-x64.exe`, and historical `0.3.0` / `0.2.3` local previews used `OpenScience-Enhanced-<version>-Windows-x64.exe`).

- **Brand & compatibility identifiers**: `desktop/electron-builder.mjs` reads and bundles `desktop/brand.json` (`appId: brand.windowsId`, `productName`/`executableName: brand.name`). Fresh installs use product name and folder leaf name `SciNexus` (displaying `SciNexus · 科研枢纽`), while keeping existing technical compatibility identifiers intact: `appId` `org.openscienceenhanced.desktop`, internal npm package name `openscience-enhanced`, default profile root `%APPDATA%\OpenScience Enhanced`, Magpie Agent ID `openscience-enhanced`, Magpie config path `~/.config/openscience-enhanced/magpie.json` (provider ID `ose-magpie`), and upstream runtime/env names such as `openscience.exe` and `OPENSCIENCE_CONFIG_DIR`; `asar: true`, with `src/visual/lib/**` unpacked into `app.asar.unpacked`. Upgrading from `0.4.0`, `0.4.0-rc.1`, `0.3.0`, or `0.2.3` reuses the previous install location and preserves projects, chats, settings, manual model connections, and calibrations (disable older Magpie plugin versions before loading the new one). Verification covers local builds, archive checks, and offscreen checks—full real-device desktop and remote CI validation are not claimed here.
- Setup window & NSIS: The setup window source in `desktop/build/setup` (C# 5 + XAML targeting .NET Framework 4.8) is compiled by `desktop/script/build-setup.mjs` using the .NET Framework 4.8 and C# compiler shipped with Windows (no extra SDK needed); `npm run preview-setup` renders off-screen PNG previews for each page without opening a window. NSIS defaults to per-user installation (`oneClick:false`, `perMachine:false`), creates desktop and Start menu shortcuts, preserves user data on uninstall, and supports `zh_CN` and `en_US`. Interactive setup uses one setup window from selection through completion and launches the app automatically after setup finishes; if the setup window fails to start, `build/installer-OpenScience.nsh` falls back to native NSIS pages displaying `build/installer-license-utf16le.txt` (silent `/S` installation stays windowless and does not auto-launch by default). Acknowledgment: the setup window's design draws on `microsoft/microsoft-ui-xaml`, `bloxstraplabs/bloxstrap`, and `lepoco/wpfui` (all MIT-licensed; reference only, with no code copied).
- `extraResources`: `.runtime\openscience.exe` → `resources\sidecar\openscience.exe`; `src\terminal\bin` (including `pwsh.exe`) → `resources\terminal`; `src\coop` `*.mjs`/`*.md` → `resources\coop` and `node_modules\zod` → `resources\coop\node_modules\zod`; `LICENSE`, `NOTICE`, and `TRADEMARKS.md` → the `resources` root.

## 7. Windows 代码签名 / Windows Code Signing

**中文**  
默认本地打包不签名：`OPENSCIENCE_DESKTOP_SIGNED` 不为 `true` 时，使用 `forceCodeSigning:false` 与 `signExecutable:false`，生成未签名 NSIS 安装包。设置 `OPENSCIENCE_DESKTOP_SIGNED=true` 启用 Microsoft Artifact Signing（`azureSignOptions`），此时以下四个环境变量必须全部非空，否则构建失败：

```text
WINDOWS_SIGNING_ENDPOINT
WINDOWS_SIGNING_ACCOUNT
WINDOWS_SIGNING_PROFILE
WINDOWS_SIGNING_PUBLISHER
```

`WINDOWS_SIGNING_PUBLISHER` 是证书发布者名称。签名覆盖可执行文件及 `.dll`/`.node`，文件摘要与时间戳摘要均为 SHA-256，RFC 3161 时间戳为 `http://timestamp.acs.microsoft.com`。实际签名还需要可用的签名服务账号与凭据；本目录的配置只读取上述四个环境变量。

**English**  
Local packaging is unsigned by default: unless `OPENSCIENCE_DESKTOP_SIGNED` is `true`, the build uses `forceCodeSigning:false` and `signExecutable:false`, producing an unsigned NSIS installer. Setting `OPENSCIENCE_DESKTOP_SIGNED=true` enables Microsoft Artifact Signing (`azureSignOptions`); all four environment variables below must then be non-empty, or the build fails:

```text
WINDOWS_SIGNING_ENDPOINT
WINDOWS_SIGNING_ACCOUNT
WINDOWS_SIGNING_PROFILE
WINDOWS_SIGNING_PUBLISHER
```

`WINDOWS_SIGNING_PUBLISHER` is the certificate publisher name. Signing covers executables and `.dll`/`.node` files, with SHA-256 for both file and timestamp digests and the RFC 3161 timestamp `http://timestamp.acs.microsoft.com`. Actual signing also requires a usable signing-service account and credentials; the configuration in this directory reads only the four environment variables above.
