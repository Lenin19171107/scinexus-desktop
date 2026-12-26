---
name: 安装与模型兼容 / Install & Model Compatibility
about: 报告安装/升级兼容、SmartScreen 提示、模型接入或喜鹊插件联动问题 / Report install/upgrade, SmartScreen, model connection, or Magpie plugin compatibility issues
title: "[Compat] "
labels: ["compatibility"]
---

> **脱敏提醒**：提交前请务必删除 API 密钥、喜鹊网关凭据、语音转写密钥、上游登录密钥、访问令牌、本机用户名、个人绝对路径、`preferences.json`、`magpie.json` 原文、`voice-key.bin` 及未公开的真实科研数据。

## 中文反馈（填写任意一语言部分即可）

### 问题类型
- [ ] 全新安装（`SciNexus-0.4.1-Windows-x64.exe`）
- [ ] 原地升级（从 `0.4.0` / `0.4.0-rc.1` / `0.3.0` / `0.2.3` 或更早预览升级）
- [ ] 卸载、快捷方式或数据目录兼容（`%APPDATA%\OpenScience Enhanced` / `org.openscienceenhanced.desktop`）
- [ ] 模型连接 / 窗口校准 / 上下文上限 / 推理档位
- [ ] 喜鹊 Agent 插件联动（`v0.2.1` / `openscience-enhanced` / `ose-magpie`）

### 环境信息
- **桌面端版本与来源**：`SciNexus v0.4.1`（2026-12-26，未签名） / 旧版本 / 源码构建
- **喜鹊插件版本与顺序（如相关）**：`magpie-agent-scinexus v0.2.1`（`magpie-agent-scinexus-0.2.1.zip`） / 喜鹊版本 / 先装工作台还是先装插件
- **Windows 版本**：Windows 11 x64（可附内部版本号）
- **模型路线（如相关）**：自带 API 密钥 / 订阅登录 / 本地模型 / OpenAI 兼容转接地址 / 喜鹊插件（`ose-magpie`） / 上游托管（如已手动开启）

### 现象与预期
<!-- 安装问题请说明是否出现主安装窗口还是退回原生备用页、是否触发未签名 SmartScreen 提示、安装路径与旧数据是否保留。模型/喜鹊问题请说明插件在「插件 → 已安装」与「Agent → 本机」是否均可见、开关与默认模型行为及是否影响手工连接。 -->

### 复现步骤
1.
2.
3.

### 脱敏诊断信息
<!-- 可粘贴安装失败页“复制诊断信息”的脱敏文本，或 `override.log` / `logs/openscience-sidecar.log` 相关片段；切勿粘贴 `~/.config/openscience-enhanced/magpie.json` 中的密钥或任何个人路径。 -->

---

> **Redaction Reminder**: Remove all API keys, Magpie gateway credentials, transcription keys, upstream login keys, tokens, OS usernames, personal paths, `preferences.json`, raw `magpie.json`, `voice-key.bin`, and unpublished research data before submitting.

## English Report (Fill in either section)

### Category
- [ ] Clean install (`SciNexus-0.4.1-Windows-x64.exe`)
- [ ] In-place upgrade (from `0.4.0` / `0.4.0-rc.1` / `0.3.0` / `0.2.3` or earlier preview)
- [ ] Uninstall, shortcuts, or profile compatibility (`%APPDATA%\OpenScience Enhanced` / `org.openscienceenhanced.desktop`)
- [ ] Model connection / context window calibration / reasoning effort
- [ ] Magpie Agent plugin integration (`v0.2.1` / `openscience-enhanced` / `ose-magpie`)

### Environment
- **Desktop version & source**: `SciNexus v0.4.1` (2026-12-26, unsigned) / older version / built from source
- **Magpie plugin & order (if relevant)**: `magpie-agent-scinexus v0.2.1` (`magpie-agent-scinexus-0.2.1.zip`) / Magpie version / desktop-first or plugin-first
- **OS**: Windows 11 x64 (add build number if relevant)
- **Model route (if relevant)**: Direct API key / Subscription sign-in / Local model / OpenAI-compatible relay / Magpie plugin (`ose-magpie`) / Upstream hosted (if manually enabled)

### Observed vs. expected
<!-- For installer issues, note whether the main setup window or native fallback page appeared, any unsigned SmartScreen warning, install path, and whether legacy data stayed intact. For Magpie/model issues, note visibility under both Plugins → Installed and Agents → Local, toggle/default-model behavior, and whether manual connections stayed intact. -->

### Steps to reproduce
1.
2.
3.

### Redacted diagnostics
<!-- Paste redacted text from "Copy diagnostic details" on the setup failure page, or relevant lines from `override.log` / `logs/openscience-sidecar.log`. Never paste keys from `~/.config/openscience-enhanced/magpie.json` or personal file paths. -->
