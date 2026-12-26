> **脱敏与边界提醒**：提交前请确认不包含 API 密钥、语音转写密钥、Synthetic Sciences 登录密钥、访问令牌、证书私钥、本机用户名、个人绝对路径、隐私配置（如 `preferences.json`、`voice-key.bin`、研究记录）或未公开的真实科研数据。本仓库为非官方社区版，遵循 `Apache-2.0`、`NOTICE` 与 `TRADEMARKS.md`。

## 中文说明（填写任意一语言部分即可）

### 改动摘要
<!-- 说明本 PR 解决的问题、改动内容与必要的取舍。 -->

### 关联 Issue
<!-- 例如：Closes #123（如无请留空或删去）。 -->

### 影响范围
- [ ] 桌面外壳与配置中心（`desktop/src/`）
- [ ] 安装器、打包或升级兼容（`desktop/build/`、`desktop/electron-builder.mjs`）
- [ ] 中英文界面文案或文档（`docs/zh-CN/`、`docs/en/`、`README*.md`）
- [ ] 示例、协作扩展或科研工具（`examples/`、`desktop/src/coop/`）
- [ ] 构建脚本或 CI（`desktop/script/`、`.github/`）
- [ ] 其他：

### 验证记录
<!-- 写明实际执行的命令与结果（例如 `npm ci`、`npm run dist`、隔离 `--user-data-dir` / `OSE_PROFILE` 检查、CI 运行链接）。未执行的检查请如实注明。 -->

### 提交前自检
- [ ] 改动聚焦单一主题，未夹带无关修改或擅自更改版本号、发布地址。
- [ ] 已清除所有密钥、个人路径、用户数据与未公开科研数据，示例仅使用虚构数据。
- [ ] 若修改了上游文件，已在文件头标注来源与改动说明；无法加注释的文件（如 JSON）已在 `NOTICE` 中登记。
- [ ] 若改动用户可见文案或文档，已同步保持简体中文与英文一致（含必要的 `CHANGELOG.md` 条目）。
- [ ] 保持默认自带密钥（BYOK）与上游托管/Ace 默认关闭，未引入自动触发的付费模型调用或静默安装。
- [ ] 未改动或覆盖已有用户配置目录与旧版发布产物。

---

> **Redaction & Scope Reminder**: Confirm this PR contains no API keys, speech transcription keys, Synthetic Sciences login keys, tokens, signing certificates, OS usernames, personal file paths, private profiles (`preferences.json`, `voice-key.bin`, research records), or unpublished research data. This unofficial community edition follows `Apache-2.0`, `NOTICE`, and `TRADEMARKS.md`.

## English Summary (Fill in either section)

### Summary
<!-- Describe the problem, the change, and any notable trade-offs. -->

### Related Issue
<!-- e.g., Closes #123 (leave blank or remove if not applicable). -->

### Area
- [ ] Desktop shell & settings center (`desktop/src/`)
- [ ] Installer, packaging, or upgrade compatibility (`desktop/build/`, `desktop/electron-builder.mjs`)
- [ ] Bilingual UI copy or docs (`docs/zh-CN/`, `docs/en/`, `README*.md`)
- [ ] Examples, collaboration extension, or research tools (`examples/`, `desktop/src/coop/`)
- [ ] Build scripts or CI (`desktop/script/`, `.github/`)
- [ ] Other:

### Verification
<!-- List the exact commands run and observed results (e.g., `npm ci`, `npm run dist`, isolated `--user-data-dir` / `OSE_PROFILE` checks, CI run link). Clearly note anything not run. -->

### Pre-submit Checklist
- [ ] Focused on one concern; no unrelated changes, version bumps, or invented release URLs.
- [ ] Free of secrets, personal paths, user profiles, and unpublished research data; examples use synthetic data only.
- [ ] Modified upstream files carry header notices; comment-free files (e.g., JSON) are registered in `NOTICE`.
- [ ] User-facing copy/docs stay aligned in Simplified Chinese and English (plus `CHANGELOG.md` when applicable).
- [ ] Default BYOK mode and opt-in upstream/Ace boundaries are preserved; no automatic paid model calls or silent installs.
- [ ] Existing user profile directories and previous release artifacts are untouched.
