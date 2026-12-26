# 参与贡献（SciNexus · 科研枢纽）

> **版本与平台基线**：当前正式版为 **`SciNexus v0.4.1`**（2026-12-26，仅图标更新，未签名 Windows 11 x64 安装包 [`SciNexus-0.4.1-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe)），配套喜鹊 Agent 插件 **`v0.2.1`**（`magpie-agent-scinexus-0.2.1.zip`，入口：[`usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus`](https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus)）。

感谢你关注并参与 **SciNexus · 科研枢纽**（展示描述：**科研智能体工作台 / Research Agent Workspace**，原本地预览名 **OpenScience 科研增强版 / OpenScience Enhanced**）。这是一个基于 Synthetic Sciences 的 OpenScience 2.0.156 独立维护的 Windows 社区衍生版，非上游官方产品，面向中文优先、保留完整英文入口的科研工作流。

独立仓库：主仓库 [`Lenin19171107/scinexus-desktop`](https://github.com/Lenin19171107/scinexus-desktop)、喜鹊插件仓库 [`Lenin19171107/magpie-agent-scinexus`](https://github.com/Lenin19171107/magpie-agent-scinexus)。

---

## 1. 仓库结构与范围边界

科研问答模板分别存放在 [简体中文](desktop/src/center/prompts/zh-CN.js) 和 [英文](desktop/src/center/prompts/en.js) 文件中。请保持两份模板的字段一致。每个入口的开头应能独立阅读，首次提问要允许用户没有任何预填内容。可选想法和已勾选需求由 `tools-prompt.js` 在末尾附加。

本仓库聚焦 Windows 11 x64 桌面外壳、本地配置中心（含新手教程与离线入门、科研示例、桌面设置、模型与推理、多智能体协作、研究记录、科研工具、技能、语音输入、更新）、中文化与工作区入口、可选协作扩展与文档示例；不包含上游 CLI/服务源码，也不托管已发布的安装程序。

| 路径 | 内容说明 |
| --- | --- |
| `desktop/` | Electron 桌面外壳、品牌配置（`brand.json`）、构建配置（`package.json`、`electron-builder.mjs`）与辅助脚本（`script/`） |
| `desktop/src/` | 主进程（`main.mjs`）、独立档案（`profile.mjs`）、深色本地配置中心（`center/`，含新手教程与离线入门、科研示例、桌面设置、模型与推理、多智能体协作、研究记录、科研工具、技能、语音输入、更新）、工作区入口（`zh-entry.mjs`）、可选协作插件（`coop/`）、技能后台与公共模板（`skills/`）、Windows 终端启动器（`terminal/`）、启动页（`splash/`）、内置视觉引擎（`visual/`）及中文化运行时 |
| `artwork/` | 原创品牌图标主稿（`scinexus.svg`、`scinexus-24.svg`、`scinexus-small.svg`、`scinexus-cover.svg`）、导出的 PNG 资产与生成脚本（见 [artwork/README.md](artwork/README.md) 与 [TRADEMARKS.md](TRADEMARKS.md)） |
| `docs/zh-CN/`、`docs/en/` | 中英文上手教程与 Windows 科研环境指南 |
| `examples/seedling-trial/` | 完全虚构、可离线运行的 Python 标准库教学示例 |
| `.github/` | 双语 Issue 模板（缺陷、功能建议、安装/模型兼容与 `config.yml`）、PR 模板、Dependabot 与 Windows CI 工作流 |
| `LICENSE`、`NOTICE`、`TRADEMARKS.md`、`SECURITY.md` | Apache-2.0 许可证、上游/第三方声明、商标与品牌来源声明、安全边界与私密反馈说明 |
| `CHANGELOG.md` | 变更记录（见 [CHANGELOG.md](CHANGELOG.md)） |

## 2. 尊重商标、版权与上游服务边界

提交任何代码、文档或素材前，请确认遵守以下原则：

1. **尊重商标与知识产权**：必须遵守 [TRADEMARKS.md](TRADEMARKS.md)。**OpenScience** 名称、原子标志与原版界面设计归 **Synthetic Sciences** 所有，**Magpie / 喜鹊** 归其各自权利人所有；不得将本版图标或文案表述为官方产物或宣称获得商标背书，不得引入未获许可的第三方商标或受限资源，若权利人提出修改请求应积极配合调整。
2. **保留版权并标注上游修改文件**：本项目遵循 [LICENSE](LICENSE)（Apache License 2.0）与 [NOTICE](NOTICE)，完整保留 Synthetic Sciences 上游版权与全部第三方声明，并在 [NOTICE](NOTICE) 补充登记 Electron/Chromium、`electron-updater` 与 Zod。**修改任何上游文件时，必须在文件头明确标明修改来源与改动说明**；JSON 等无法写入注释的文件（如 `desktop/brand.json`、`desktop/src/splash/theme.json`），必须在 [NOTICE](NOTICE) 中单独登记。
3. **保留技术兼容标识**：改动打包、数据目录或喜鹊插件对接时，不得随意更改既有兼容标识（`appId` `org.openscienceenhanced.desktop`、原 npm 包名 `openscience-enhanced`、默认数据目录 `%APPDATA%\OpenScience Enhanced`、喜鹊 Agent ID `openscience-enhanced`、`~/.config/openscience-enhanced/magpie.json`、`ose-magpie` 以及上游运行时/环境变量名 `openscience.exe`、`OPENSCIENCE_*`）。
4. **默认 BYOK 与上游服务独立性**：本版默认以自带密钥（BYOK）模式运行，默认不接入原作者托管模型并隐藏上游账号与 Ace 入口，仅在用户主动开启「桌面设置 → 高级选项 → 显示上游账号与托管服务」时展示。不得提交绕过认证、破解付费墙或篡改第三方计费/许可规则的代码。
5. **禁止自动化付费测试**：脚本、检查与 PR 复现步骤不得在未经用户明确操作的情况下自动发起付费模型推理、云端计费任务或自动下载安装重型系统软件。

## 3. 脱敏与数据安全要求

提交代码、文档、示例、日志或截图前，必须彻底脱敏：

- **禁止提交机密与个人环境信息**：不得包含任何 API 密钥、喜鹊网关凭据、语音转写密钥、Synthetic Sciences 登录密钥、访问令牌、证书私钥（`.pfx`、`.p12`、`.pem`）、`.env*`、加密密钥文件（如 `voice-key.bin`）、本机用户名、个人绝对路径或私有工作区地址。
- **禁止提交用户数据与私人内容**：不得写入 `preferences.json`、`preferences.previous.json`、`models.json`、`state/models-meta.json`、`agents.json`、`events.jsonl`、`tutorial-progress.json`、`magpie.json`、`override.log`、`openscience-sidecar.log`、按项目保存的研究记录状态文件、个人技能、聊天记录或未公开的真实科研数据。
- **仅使用虚构示例数据**：教程、测试用例和示例目录（如 [examples/seedling-trial/README.zh-CN.md](examples/seedling-trial/README.zh-CN.md)）必须使用可公开的虚构数据与最小脱敏桩。
- **遵守忽略规则**：检查 `.gitignore` 覆盖临时文件、`.runtime/`、构建产物与本地日志后再发起改动。

## 4. 环境、构建与打包说明

- **构建基线**：Windows 11 x64、Node.js 24、npm、Python 3.11+ 与 Windows 自带 .NET Framework `csc.exe`。桌面端依赖安装（`npm ci`）、上游匹配的 Windows 运行时准备（`desktop/script/runtime.py` 校验 `v2.0.156` SHA-256）、PowerShell 7 启动器编译及 NSIS 打包说明，请查阅 **[desktop/README.md](desktop/README.md)**。
- `desktop/package.json` 中的主要脚本位于 `desktop/` 目录：`npm ci`、`npm run prepare-app`、`npm start`、`npm run dist`（`predist` 会先执行 `install-electron && npm run prepare-app`，再面向 `--win nsis --x64 --publish never` 打包）与 `npm run visual-libs`。
- 配套喜鹊 Agent 插件（`magpie-agent-scinexus`）在其仓库根执行 `node --test` 验证入口与元数据。
- `.github/workflows/windows-ci.yml` 用于 PR 与手动触发的 Windows 构建检查（默认不自动发布 Release）。未签名安装包可能会触发 SmartScreen 提示；切勿在 PR 中擅自修改版本号或填写未经验证的发布地址。

## 5. 如何提交问题与 Pull Request

### 提交 Issue

- 在提交前先搜索已有记录，避免重复。
- 请按模板填写：Bug 反馈使用 `.github/ISSUE_TEMPLATE/bug-report.md`，功能建议使用 `.github/ISSUE_TEMPLATE/feature-request.md`，安装/升级/模型与喜鹊兼容问题使用 `.github/ISSUE_TEMPLATE/install-and-model-compat.md`。
- 若涉及安全漏洞，**请勿提交公开 Issue**，请参阅 [SECURITY.md](SECURITY.md) 通过私密渠道反馈。

### 提交代码与文档改动

- 使用 `.github/pull_request_template.md` 填写变更摘要、影响范围与实际验证记录。
- **适合直接提交的改动**：有最小复现的 Bug 修复、Windows 11 兼容性修复、中英文界面/文档校对、脱敏虚构示例、公共技能模板改进。
- **先讨论再实现**：新增配置中心页面、修改冻结配置结构（`desktop/src/profile.mjs` 与 `desktop/src/center/` 约定）、改动 IPC/安全边界或引入新依赖前，请先开 Issue 说明问题与方案。
- **保持改动聚焦与双语一致**：单次 PR 聚焦一个主题；若修改面向用户的界面文案或说明，请同步保持简体中文与英文语义一致（配置中心页面名统一为：新手教程、科研示例、桌面设置、模型与推理、多智能体协作、研究记录、科研工具、技能、语音输入、更新），并按需更新 [CHANGELOG.md](CHANGELOG.md) 与 `docs/zh-CN/`、`docs/en/` 相关指南。
- **验证要求**：说明你在 Windows 11 x64（或独立隔离临时 `OSE_PROFILE` / `--user-data-dir`）下实际执行过的检查命令（例如改动脚本的 `node --check`、本地单元测试或构建脚本）与观测结果；不要编写仅宣称“已测试”的空话，也不要改动现有用户配置目录。

---

# Contributing to SciNexus

> **Version & Platform Baseline**: Current formal release is **`SciNexus v0.4.1`** (2026-12-26, icon-only update, unsigned Windows 11 x64 installer [`SciNexus-0.4.1-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe)) with companion Magpie Agent plugin **`v0.2.1`** (`magpie-agent-scinexus-0.2.1.zip`; entry: [`usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus`](https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus)).

Thank you for contributing to **SciNexus** (Chinese: **科研枢纽**; descriptor: **Research Agent Workspace**; previously previewed locally as **OpenScience Enhanced**). This is an independently maintained Windows community edition based on OpenScience 2.0.156 by Synthetic Sciences, not an official upstream release, with Simplified Chinese priority and full English support.

Independent repositories: desktop [`Lenin19171107/scinexus-desktop`](https://github.com/Lenin19171107/scinexus-desktop) and companion Magpie plugin [`Lenin19171107/magpie-agent-scinexus`](https://github.com/Lenin19171107/magpie-agent-scinexus).

---

## 1. Repository Layout and Scope

The research prompts live in separate [Simplified Chinese](desktop/src/center/prompts/zh-CN.js) and [English](desktop/src/center/prompts/en.js) files. Keep their fields aligned. Each opening should make sense on its own, and the first question should work without any user input. `tools-prompt.js` appends optional ideas and selected needs separately.

This repository covers the Windows 11 x64 Electron desktop shell, local settings center (Tutorial & offline guide, Research examples, Desktop, Models & reasoning, Multi-agent, Research record, Research tools, Skills, Voice input, and Updates), localization, workspace entry, optional collaboration extension, documentation, and synthetic examples. It does not host upstream CLI/server source code or published installers.

| Path | Purpose |
| --- | --- |
| `desktop/` | Electron desktop shell, brand config (`brand.json`), build configs (`package.json`, `electron-builder.mjs`), and helper scripts (`script/`) |
| `desktop/src/` | Main process (`main.mjs`), isolated profile (`profile.mjs`), dark-themed settings center (`center/`: Tutorial & offline guide, Research examples, Desktop, Models & reasoning, Multi-agent, Research record, Research tools, Skills, Voice input, Updates), workspace entry (`zh-entry.mjs`), optional collaboration plugin (`coop/`), skill backend & public templates (`skills/`), Windows terminal launcher (`terminal/`), splash screen (`splash/`), offline visual engine (`visual/`), and localization runtime |
| `artwork/` | Original brand artwork (`scinexus.svg`, `scinexus-24.svg`, `scinexus-small.svg`, `scinexus-cover.svg`), exported PNG assets, and generator script (see [artwork/README.md](artwork/README.md) and [TRADEMARKS.md](TRADEMARKS.md)) |
| `docs/zh-CN/`, `docs/en/` | Bilingual user guides and Windows research environment primers |
| `examples/seedling-trial/` | Fully synthetic, offline Python standard-library walkthrough |
| `.github/` | Bilingual issue templates (bug, feature, install/model compatibility, `config.yml`), PR template, Dependabot config, and Windows CI workflow |
| `LICENSE`, `NOTICE`, `TRADEMARKS.md`, `SECURITY.md` | Apache-2.0 license, upstream/third-party attributions, trademark/brand provenance notices, and security policy |
| `CHANGELOG.md` | Release and unreleased notes (see [CHANGELOG.md](CHANGELOG.md)) |

## 2. Trademarks, Copyright, and Upstream Service Boundaries

All contributions must respect these rules:

1. **Respect trademarks and intellectual property**: Follow [TRADEMARKS.md](TRADEMARKS.md). The **OpenScience** name, atomic mark, and original UI design belong to **Synthetic Sciences**, and **Magpie** belongs to its respective owners. Never present this edition as an official product or claim trademark endorsement, do not introduce unauthorized third-party trademarks or restricted assets, and cooperate promptly if a rights holder requests changes.
2. **Preserve copyright and mark modified upstream files**: Licensed under Apache License 2.0 ([LICENSE](LICENSE)), with verbatim upstream and supplemental third-party notices (Electron/Chromium, `electron-updater`, Zod) in [NOTICE](NOTICE). **Whenever you modify an upstream file, add a header notice stating provenance and summary**; register comment-free JSON files (such as `desktop/brand.json` and `desktop/src/splash/theme.json`) in [NOTICE](NOTICE).
3. **Preserve compatibility identifiers**: Do not break preserved technical identifiers when working on packaging, profiles, or Magpie integration: `appId` `org.openscienceenhanced.desktop`, internal npm name `openscience-enhanced`, default profile `%APPDATA%\OpenScience Enhanced`, Magpie Agent ID `openscience-enhanced`, `~/.config/openscience-enhanced/magpie.json`, `ose-magpie`, and upstream runtime/env names (`openscience.exe`, `OPENSCIENCE_*`).
4. **Default BYOK and upstream service independence**: Runs in BYOK mode by default, leaves upstream hosted models disconnected, and hides upstream sign-in and Ace entries unless explicitly enabled in **Desktop → Advanced options → Show upstream accounts and hosted services**. Do not submit changes that bypass authentication, paywalls, or third-party billing/licensing terms.
5. **No automatic paid calls**: Scripts, checks, and reproduction steps must not trigger paid model inference, cloud billing, or silent system software installations without explicit user action.

## 3. Sanitization and Privacy Requirements

Before committing code, documentation, examples, logs, or screenshots, verify that everything is sanitized:

- **Never include secrets or machine-specific details**: Strip all API keys, Magpie gateway credentials, speech transcription keys, Synthetic Sciences login keys, tokens, signing certificates (`.pfx`, `.p12`, `.pem`), `.env*` files, encrypted key blobs (`voice-key.bin`), local OS usernames, personal filesystem paths, and private endpoints.
- **Never include personal profiles or unpublished research**: Do not commit `preferences.json`, `preferences.previous.json`, `models.json`, `state/models-meta.json`, `agents.json`, `events.jsonl`, `tutorial-progress.json`, `magpie.json`, `override.log`, `openscience-sidecar.log`, per-project research record state files, private skills, conversation logs, or confidential research datasets.
- **Use synthetic data only**: Tutorials, fixtures, and examples (such as [examples/seedling-trial/README.en.md](examples/seedling-trial/README.en.md)) must rely strictly on synthetic mock data.
- **Honor `.gitignore`**: Keep `.runtime/`, build outputs, logs, and temporary files untracked.

## 4. Build and Packaging Instructions

- **Baseline toolchain**: Windows 11 x64, Node.js 24, npm, Python 3.11+, and Windows .NET Framework `csc.exe`. See **[desktop/README.md](desktop/README.md)** for dependency installation (`npm ci`), upstream runtime preparation (`desktop/script/runtime.py` downloads and SHA-256 verifies the `v2.0.156` Windows x64 runtime), PowerShell 7 launcher compilation, and NSIS packaging details.
- Key scripts in `desktop/package.json` (run inside `desktop/`): `npm ci`, `npm run prepare-app`, `npm start`, `npm run dist` (`predist` runs `install-electron && npm run prepare-app`, then packages `--win nsis --x64 --publish never`), and `npm run visual-libs`.
- Companion Magpie Agent plugin (`magpie-agent-scinexus`): run `node --test` at the plugin repo root.
- `.github/workflows/windows-ci.yml` runs PR and manually dispatched Windows CI checks without publishing releases. The installer is unsigned (SmartScreen warnings may appear); do not bump `version` fields or invent unverified release URLs in pull requests.

## 5. Submitting Issues and Pull Requests

### Opening Issues

- Search existing issues before opening a new one.
- Use `.github/ISSUE_TEMPLATE/bug-report.md` for bugs, `.github/ISSUE_TEMPLATE/feature-request.md` for feature proposals, and `.github/ISSUE_TEMPLATE/install-and-model-compat.md` for installer, upgrade, model, or Magpie compatibility reports.
- **Never open public issues for security vulnerabilities** — see [SECURITY.md](SECURITY.md) for private reporting guidance.

### Opening Pull Requests

- Fill out `.github/pull_request_template.md` with summary, area, and real verification notes.
- **Welcome changes**: Bug fixes with minimal reproductions, Windows 11 compatibility fixes, Simplified Chinese / English copy and doc updates, sanitized synthetic examples, and public skill template improvements.
- **Discuss larger changes first**: Open an issue before adding new settings center pages, altering the frozen preferences schema (`desktop/src/profile.mjs` and `desktop/src/center/`), changing IPC/security checks, or adding dependencies.
- **Keep scope tight and bilingual**: Keep one concern per PR. Update both Simplified Chinese and English user-facing strings/docs when behavior changes (keep consistent settings center page names: **Tutorial**, **Research examples**, **Desktop**, **Models & reasoning**, **Multi-agent**, **Research record**, **Research tools**, **Skills**, **Voice input**, **Updates**), and update [CHANGELOG.md](CHANGELOG.md) when user-visible behavior changes.
- **Report real verification**: State the exact checks you ran (such as `node --check`, isolated `OSE_PROFILE` / `--user-data-dir` checks, or local build scripts) and what you observed, without touching real user profiles.
