# 安全政策（SciNexus · 科研枢纽）

> **当前正式版**：**`SciNexus v0.4.1`**（2026-12-26，仅图标更新，Windows 11 x64，**未签名**；安装包：[`SciNexus-0.4.1-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe)）；配套喜鹊 Agent 插件 **`v0.2.1`**（`magpie-agent-scinexus-0.2.1.zip`，入口：[`usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus`](https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus)）。基于 Synthetic Sciences 的 OpenScience 2.0.156 独立维护的 Windows 社区衍生版，非上游官方产品。

## 1. 私密报告安全漏洞

**请勿在公开 Issue、PR 或讨论中发布任何可利用的安全漏洞细节、密钥或个人隐私信息。**

- **首选私密渠道**：请在对应 GitHub 仓库使用 **Security → Report a vulnerability** 私密提交：
  - 桌面端：`https://github.com/Lenin19171107/scinexus-desktop/security/advisories/new`
  - 喜鹊 Agent 插件：`https://github.com/Lenin19171107/magpie-agent-scinexus/security/advisories/new`
- **无公开安全邮箱**：本项目**当前未公开专门的安全联系邮箱**；请勿向未核实或臆造的邮箱地址发送敏感报告。若目标仓库尚未启用 GitHub 私密安全公告，请先开启或仅提交不含可利用细节与隐私信息的提示性联系请求。
- **仅属于上游 `OpenScience 2.0.156` 运行时本身的安全问题**：请直接向原作者 **Synthetic Sciences** 提交（GitHub Security Advisory：`https://github.com/synthetic-sciences/OpenScience/security/advisories/new`；若 6 个工作日内未获回复，其上游 `SECURITY.md` 载明的联系邮箱为 `security@syntheticsciences.ai`）。**请勿将 SciNexus 桌面外壳或插件自身的问题发往上游邮箱。**

### 建议附带的信息（务必脱敏）

- 受影响组件与版本（桌面端 `v0.4.1` / 源码提交 / 喜鹊插件 `v0.2.1` / Windows 11 构建号）。
- 最小复现步骤、预期行为、实际影响以及脱敏后的日志片段（如 `override.log` 或 `logs/openscience-sidecar.log`）。
- **切勿附带**：API 密钥、语音转写密钥、喜鹊网关凭据、上游登录密钥、`voice-key.bin`、`preferences.json`、个人绝对路径、用户名或未公开科研数据。

本项目由个人/社区独立维护，会尽力评估并跟进修复，但不承诺商业级响应 SLA。

## 2. 支持的版本

| 版本 | 状态 | 安全修复 |
| --- | --- | --- |
| `SciNexus v0.4.1`（Windows 11 x64，正式版，未签名） | 当前支持（2026-12-26） | 通过后续版本修复 |
| `magpie-agent-scinexus v0.2.1`（喜鹊插件，正式版） | 当前支持（2026-12-26） | 通过后续版本修复 |
| `SciNexus v0.4.0` / `magpie-agent-scinexus v0.2.0`（此前正式版） | 已由新版替代 | 请升级至 `v0.4.1` / `v0.2.1`（仅图标更新） |
| `0.4.0-rc.1` / `0.2.0-rc.1`（历史本地候选） | 已由正式版替代 | 请升级至 `v0.4.1` / `v0.2.1` |
| `OpenScience Enhanced 0.1.0`–`0.3.0`（历史本地预览） | 已停止维护 | 不再单独回移修复 |
| 上游 `OpenScience 2.0.156` 运行时二进制 | 固定版本（`runtime.py` SHA-256 校验） | 依赖上游发布与本版升级 |

## 3. 安全模型与实际边界

SciNexus 是在本机运行的科研智能体工作台，可执行终端命令、读写授权工作区文件并访问你配置的网络服务。

- **Windows 尚无系统级执行沙箱**：与上游 `OpenScience 2.0.156` 一致，macOS（Seatbelt）与 Linux（bubblewrap）以外的 **Windows 平台目前没有内置执行沙箱后端**。工作区中的权限审批提示属于操作确认机制，**不是**操作系统隔离边界；处理不可信代码或陌生项目时，请使用虚拟机或容器。
- **未签名安装包**：当前 `v0.4.1` Windows 安装包（`SciNexus-0.4.1-Windows-x64.exe`）**未进行 Authenticode 代码签名**，Windows SmartScreen 可能提示未知发布者。运行前请确认下载自官方 Release 并核对校验信息。
- **验证范围说明**：本项目发布前的构建检查主要覆盖依赖安装、打包归档、离屏启动、插件单元测试与隔离 CLI 验证，不代表已完成全部真实桌面、旧版原地升级或真实付费模型场景的实机验证。
- **本地回环与进程加固**：
  - 本地 sidecar 服务仅绑定 `127.0.0.1` 并校核来源，不面向公网暴露。
  - 打包产物通过 Electron Fuses 禁用 `runAsNode`、`NODE_OPTIONS` 与 CLI 调试参数，并启用 Cookie 加密（`enableCookieEncryption: true`）；`desktop/src/launch-guard.mjs` 在打包态启动最早期拒绝调试开关。
  - 喜鹊插件（`v0.2.1`）仅向 `~/.config/openscience-enhanced/magpie.json`（提供商 ID `ose-magpie`）写入回环网关地址、专属网关凭据与授权模型目录；使用 `--user-data-dir` 的隔离实例不会读取该文件。
- **默认 BYOK 与环境变量过滤**：
  - 「显示上游账号与托管服务」默认关闭，启动时强制校核并切回 `byok` 路由。
  - `providerEnvKeys` 默认关闭，启动运行时前过滤内置目录声明的 324 个提供商密钥环境变量名，避免无意读取环境密钥并计费。
- **凭据存储差异（如实披露）**：
  - 语音转写密钥通过 Electron `safeStorage` 加密保存在 `voice-key.bin`；转写地址仅对回环地址（`127.0.0.1`、`localhost`、`::1`）允许 `http://`，其余必须为 `https://`。
  - 模型 API 密钥沿用上游本地配置管理，**SciNexus 未在其上额外增加独立的 `safeStorage` 加密层**。
- **兼容数据目录**：为保留 `0.3.0` / `0.2.3` 等旧版配置与加密上下文，默认继续复用 `%APPDATA%\OpenScience Enhanced`（`appId` 为 `org.openscienceenhanced.desktop`）；卸载默认不删除用户数据。
- **应用更新检查**：默认未配置更新仓库（`owner`/`repo` 留空），不发起联网检查；手动配置公开 GitHub 仓库后仅作只读元信息查询，不携带令牌，也不自动下载或静默安装。

## 4. 超出安全边界的范围

- Windows 执行沙箱缺失（已知上游平台限制，需自行使用容器或 VM 隔离不可信代码）。
- 用户自行开启的远程/反向代理暴露或自行修改配置文件导致的风险。
- 用户主动接入的第三方模型服务商、语音转写服务、外部 MCP 服务器、公共科研数据源、软件源（PyPI/PyTorch/CRAN）及主动开启的 Synthetic Sciences Ace 托管服务的数据处理与计费行为。

---

# Security Policy (SciNexus)

> **Current release**: **`SciNexus v0.4.1`** (2026-12-26, icon-only update, Windows 11 x64, **unsigned**; installer: [`SciNexus-0.4.1-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe)); companion Magpie Agent plugin **`v0.2.1`** (`magpie-agent-scinexus-0.2.1.zip`; entry: [`usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus`](https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus)). An independently maintained Windows community edition based on OpenScience 2.0.156 by Synthetic Sciences. Not an official upstream release.

## 1. Reporting a Vulnerability Privately

**Do not disclose exploitable security details, credentials, or personal data in public issues, pull requests, or discussions.**

- **Preferred private channel**: Use GitHub Private Vulnerability Reporting (**Security → Report a vulnerability**) in the relevant repository:
  - Desktop app: `https://github.com/Lenin19171107/scinexus-desktop/security/advisories/new`
  - Companion Magpie Agent plugin: `https://github.com/Lenin19171107/magpie-agent-scinexus/security/advisories/new`
- **No public security email**: **No separate public security email address is published at this time**; do not send sensitive reports to unverified or invented addresses. If private vulnerability reporting is not yet enabled on a repository, open only a minimal non-exploitable contact note requesting a private channel.
- **Upstream `OpenScience 2.0.156` runtime-only vulnerabilities**: Report directly to **Synthetic Sciences** via `https://github.com/synthetic-sciences/OpenScience/security/advisories/new` (their upstream `SECURITY.md` also lists `security@syntheticsciences.ai` if you do not hear back within six business days). **Do not send SciNexus-specific desktop or plugin issues to the upstream address.**

### What to include (redacted)

- Affected component and version (`v0.4.1` / source commit / Magpie plugin `v0.2.1` / Windows 11 build).
- Minimal reproduction steps, expected vs. actual impact, and redacted log excerpts (e.g., `override.log` or `logs/openscience-sidecar.log`).
- **Never include**: API keys, transcription keys, Magpie gateway credentials, upstream login keys, `voice-key.bin`, `preferences.json`, personal absolute paths, OS usernames, or unpublished research data.

This is an independently maintained community project; reports are reviewed on a best-effort basis with no guaranteed response SLA.

## 2. Supported Versions

| Version | Status | Security fixes |
| --- | --- | --- |
| `SciNexus v0.4.1` (Windows 11 x64, formal release, unsigned) | Supported (2026-12-26) | Fixed in subsequent releases |
| `magpie-agent-scinexus v0.2.1` (Magpie plugin, formal release) | Supported (2026-12-26) | Fixed in subsequent releases |
| `SciNexus v0.4.0` / `magpie-agent-scinexus v0.2.0` (prior release) | Superseded | Upgrade to `v0.4.1` / `v0.2.1` (icon-only update) |
| `0.4.0-rc.1` / `0.2.0-rc.1` (historical local RC) | Superseded | Upgrade to `v0.4.1` / `v0.2.1` |
| `OpenScience Enhanced 0.1.0`–`0.3.0` (earlier local previews) | Superseded | No separate backports |
| Upstream `OpenScience 2.0.156` runtime binary | Pinned (`runtime.py` SHA-256 verified) | Follows upstream fixes & runtime bumps |

## 3. Security Model and Actual Boundaries

SciNexus runs locally on Windows and can execute shell commands, read/write project files, and contact configured network services.

- **No OS execution sandbox on Windows**: Matching upstream `OpenScience 2.0.156`, **Windows does not yet have an execution-sandbox backend** (unlike macOS Seatbelt or Linux bubblewrap). Permission prompts confirm actions but are **not** an isolation boundary; use a VM or container for untrusted code.
- **Unsigned installer**: The `v0.4.1` installer (`SciNexus-0.4.1-Windows-x64.exe`) is **not Authenticode-signed**; Windows SmartScreen may warn about an unknown publisher. Download only from the official release and verify its source and checksum before running.
- **Verification scope**: Pre-release checks primarily covered dependency installation, packaging, archive inspection, offscreen startup, plugin unit tests, and isolated CLI checks; they do not imply exhaustive real-machine verification across every interactive Windows installer, in-place upgrade, or paid model workflow.
- **Local loopback and shell hardening**:
  - The local sidecar binds only to `127.0.0.1` and is not built for remote exposure.
  - Electron Fuses disable `runAsNode`, `NODE_OPTIONS`, and CLI inspect flags while enabling `enableCookieEncryption: true`; `desktop/src/launch-guard.mjs` rejects debugger switches early in packaged builds.
  - The companion Magpie plugin (`v0.2.1`) writes only the loopback gateway URL, dedicated gateway key, and authorized model catalog to `~/.config/openscience-enhanced/magpie.json` (provider ID `ose-magpie`); isolated `--user-data-dir` launches do not read it.
- **Default BYOK and env-var filtering**:
  - Upstream accounts and hosted services default to off, and startup enforces `byok` billing mode.
  - `providerEnvKeys` defaults to `false`, filtering the 324 declared provider environment variable names before starting the runtime.
- **Credential storage disclosure**:
  - Voice transcription API keys are encrypted via Electron `safeStorage` in `voice-key.bin`; `http://` is permitted only for loopback hosts (`127.0.0.1`, `localhost`, `::1`), and `https://` is required otherwise.
  - Model API keys follow upstream local configuration management; **SciNexus does not add a separate `safeStorage` encryption layer on top of them**.
- **Preserved compatibility paths**: To retain `0.3.0` / `0.2.3` user data and encryption context, default profile storage stays at `%APPDATA%\OpenScience Enhanced` (`appId`: `org.openscienceenhanced.desktop`); uninstall leaves user data intact by default.
- **Update checks**: Unconfigured by default (`owner`/`repo` empty), making no network requests; when pointed at a public GitHub repo, checks send only read-only metadata requests with no token and do not auto-download or auto-install.

## 4. Out of Scope

- Missing OS execution sandboxing on Windows (known upstream platform limitation).
- Risk from user-configured remote exposure/reverse proxies or user-modified configuration files.
- Data handling and billing of user-selected third-party model providers, voice transcription services, external MCP servers, public scientific APIs, package indexes (PyPI/PyTorch/CRAN), or opted-in Synthetic Sciences Ace hosted services.
