# 商标、来源与知识产权声明（SciNexus · 科研枢纽）

本文档说明 **SciNexus · 科研枢纽**（展示描述：**科研智能体工作台 / Research Agent Workspace**；寓意：“连接模型、工具与研究”；原本地预览名：**OpenScience 科研增强版 / OpenScience Enhanced**；当前正式版 **`v0.4.0`**，2026-12-26，未签名 Windows 安装包 `SciNexus-0.4.0-Windows-x64.exe`；配套喜鹊插件 **`v0.2.0`**）在商标使用、品牌来源、兼容标识、开源许可及知识产权方面的原则与立场。

## 七项核心声明

1. **非官方社区衍生版身份**  
   基于 Synthetic Sciences 的 OpenScience 2.0.156 独立维护的 Windows 社区衍生版，非上游官方产品。本项目（独立仓库 `Lenin19171107/scinexus-desktop` 与配套喜鹊插件仓库 `Lenin19171107/magpie-agent-scinexus`，喜鹊入口 `https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus`）与 **Synthetic Sciences** 或 **喜鹊（Magpie）** 均不存在任何隶属、合作、代理或官方关联，也未获得任何一方的背书、赞助、认证或商标许可；喜鹊发现页收录不代表官方推荐或审核背书。

2. **上游名称、原子标志与界面设计的权利归属**  
   **OpenScience** 名称、原子标志（atomic mark）以及原版工作区界面设计均归 **Synthetic Sciences** 所有；**Magpie / 喜鹊** 名称与官方标志归其各自权利人所有。本项目文档、代码与界面中提及 “OpenScience”、“Synthetic Sciences” 或 “Magpie / 喜鹊”，仅用于客观说明衍生来源、协议兼容与插件接入关系，不对上述任何商标、商号、图形标志或设计权利提出主张，也不得被解读为获得商标使用授权。

3. **独立品牌名称说明（SciNexus · 科研枢纽）与同名开源项目区分**  
   本项目选用 **SciNexus · 科研枢纽** 作为独立展示名称，用于表达“连接模型、工具与研究”的定位。我们知悉 GitHub 及开源社区中已存在同名 “SciNexus” 开源库；商标数据库尚未完成全面核实，本项目**不主张对 “SciNexus” 或 “科研枢纽” 享有独占或注册商标权**，也不暗示与任何既有同名项目存在隶属或关联关系。本项目通过仓库全称（`Lenin19171107/scinexus-desktop`、`Lenin19171107/magpie-agent-scinexus`）及“科研智能体工作台 / Research Agent Workspace”描述进行清晰区分。

4. **品牌图标来源与历史记录**  
   - **原创图标资产**：本公开仓库的 `artwork/` 仅包含 SciNexus 原创图形（`scinexus.svg`、`scinexus-24.svg`、`scinexus-small.svg`、`scinexus-cover.svg` 及导出的 PNG/ICO 资产：深色银边圆角方块内含白银网络“N”形连线、蓝色枢纽与连接节点），不复用上游原子标志或喜鹊官方标志。
   - **历史说明**：早期本地预览（`0.1.0`–`0.3.0`）曾使用衍生自上游 `frontend/landing/public/favicon.svg` 的过渡图标；这些过渡稿件及上游 macOS 图标 `icon.icns` 均未纳入本公开仓库。

5. **保留的技术兼容标识不代表品牌背书**  
   为实现从 `0.3.0` / `0.2.3` 等旧版原地升级并保护既有用户数据与加密上下文，本项目在技术层保留以下兼容标识（仅作技术兼容用途，不代表官方关联）：
   - Windows `appId`：`org.openscienceenhanced.desktop`
   - 原 npm 内部包名：`openscience-enhanced`
   - 默认独立应用数据目录（`profile`）：`%APPDATA%\OpenScience Enhanced`
   - 喜鹊 Agent ID：`openscience-enhanced`
   - 喜鹊本地配置路径与内部提供商 ID：`~/.config/openscience-enhanced/magpie.json`、`ose-magpie`
   - 上游运行时与环境变量名：`openscience.exe`、`OPENSCIENCE_*`

6. **Apache-2.0 合规、Ace 服务独立性与权利人修改请求机制**  
   - 本项目依据 [Apache License 2.0](LICENSE)（第 6 条不授予一般商标使用权）对上游 [OpenScience 2.0.156](https://github.com/synthetic-sciences/openscience/tree/v2.0.156) 进行修改与衍生开发。我们完整保留上游 [LICENSE](LICENSE) 与 [NOTICE](NOTICE) 原文，并在 [NOTICE](NOTICE) 中按目录汇总改动、补充未列出的第三方依赖（Electron/Chromium、`electron-updater`、Zod），并在修改过的上游文件头标明来源；无注释 JSON 文件（如 `desktop/brand.json`、`desktop/src/splash/theme.json`）已在 [NOTICE](NOTICE) 单独登记。
   - Synthetic Sciences 独立运营其官方账号体系与 **Ace** 托管模型服务。本项目不参与 Ace 的运营、计费、代理或分成，默认不接入上游托管模型；是否开启上游账号入口或使用任何付费外部服务完全由用户自行决定。
   - 如 Synthetic Sciences 或任何相关权利人认为本项目的名称、图标、表述或内容存在混淆可能或权益关切并提出修改要求，我们承诺在核实后及时修改、替换或移除相关内容。**联系方式**：请通过 `Lenin19171107/scinexus-desktop` 的 **GitHub Issues** 提交商标或知识产权沟通事项（切勿在公开 Issue 中附带密钥或私人信息）；本项目当前未公开专门的联系邮箱。

7. **第三方内容的独立许可**  
   本项目所包含、引用或衔接的第三方开源库、字体、内置科研技能、外部模型服务、转接工具、语音转写服务及公共科研数据源，各自保留并受其原许可证、使用条款及隐私政策约束，详见 [NOTICE](NOTICE)。

---

# Trademarks, Provenance, and Intellectual Property Notice (SciNexus)

This document states the principles and commitments of **SciNexus** (Chinese: **科研枢纽**; display descriptor: **Research Agent Workspace / 科研智能体工作台**; meaning: "Connecting models, tools, and research"; previously previewed locally as **OpenScience Enhanced / OpenScience 科研增强版**; current formal release **`v0.4.0`**, 2026-12-26, unsigned Windows installer `SciNexus-0.4.0-Windows-x64.exe`; companion Magpie plugin **`v0.2.0`**) regarding trademarks, brand provenance, compatibility identifiers, open-source licensing, and intellectual property.

## Seven Core Statements

1. **Unofficial Community Edition**  
   An independently maintained Windows community edition based on OpenScience 2.0.156 by Synthetic Sciences. Not an official upstream release. This project (independent repositories: `Lenin19171107/scinexus-desktop` and companion plugin `Lenin19171107/magpie-agent-scinexus`; Magpie plugin entry: `https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus`) has no affiliation, partnership, agency, or official relationship with **Synthetic Sciences** or **Magpie**, and is not endorsed, sponsored, certified, or granted trademark rights by either party. Listing in Magpie discovery does not imply official endorsement or review.

2. **Ownership of Upstream Names, Marks, and UI Design**  
   The **OpenScience** name, atomic mark, and original workspace UI design belong to **Synthetic Sciences**. The **Magpie** name and official marks belong to their respective owners. Any mention of "OpenScience", "Synthetic Sciences", or "Magpie" in documentation, code, or UI is solely for factual provenance, protocol compatibility, and integration clarity. This project claims no rights over those marks, names, or designs, and nothing herein implies a trademark license.

3. **Independent Name (SciNexus) and Existing Same-Name Projects**  
   This project adopts **SciNexus** (**科研枢纽**) as its independent display name to convey connecting models, tools, and research. We acknowledge that other open-source repositories named "SciNexus" already exist elsewhere, and comprehensive trademark-registry clearance has not been completed; this project **claims no exclusive or registered trademark rights** in "SciNexus" or "科研枢纽" and implies no affiliation with any other project using a similar name. It is distinguished by its full repository names (`Lenin19171107/scinexus-desktop` and `Lenin19171107/magpie-agent-scinexus`) and its descriptor ("Research Agent Workspace").

4. **Brand Artwork Provenance and History**  
   - **Original artwork**: `artwork/` in this public repository contains only original SciNexus artwork (`scinexus.svg`, `scinexus-24.svg`, `scinexus-small.svg`, `scinexus-cover.svg`, and exported PNG/ICO assets: a dark silver-bordered rounded square featuring a white/silver network "N", blue hub, and connected nodes). It does not reuse the upstream atom mark or Magpie's official logo.
   - **History**: Earlier local previews (`0.1.0`-`0.3.0`) used transitional icons derived from upstream `frontend/landing/public/favicon.svg`; those transitional files and the upstream macOS `icon.icns` are excluded from this public repository.

5. **Preserved Technical Compatibility Identifiers**  
   To support in-place upgrades from `0.3.0` / `0.2.3` and protect existing user profiles and encryption contexts, the following technical identifiers are preserved strictly for compatibility (not endorsement):
   - Windows `appId`: `org.openscienceenhanced.desktop`
   - Original internal npm package name: `openscience-enhanced`
   - Default profile directory: `%APPDATA%\OpenScience Enhanced`
   - Magpie Agent ID: `openscience-enhanced`
   - Magpie config path and internal provider ID: `~/.config/openscience-enhanced/magpie.json`, `ose-magpie`
   - Upstream runtime and environment variable names: `openscience.exe`, `OPENSCIENCE_*`

6. **Apache-2.0 Compliance, Ace Service Independence, and Rights-Holder Requests**  
   - This project modifies and builds upon upstream [OpenScience 2.0.156](https://github.com/synthetic-sciences/openscience/tree/v2.0.156) under [Apache License 2.0](LICENSE) (Section 6 grants no general trademark rights). We preserve the verbatim upstream [LICENSE](LICENSE) and [NOTICE](NOTICE), document changes by directory plus omitted third-party dependencies (Electron/Chromium, `electron-updater`, Zod) in [NOTICE](NOTICE), mark modified upstream source files in their headers, and register comment-free JSON files (`desktop/brand.json`, `desktop/src/splash/theme.json`) in [NOTICE](NOTICE).
   - Synthetic Sciences independently operates its accounts and the **Ace** hosted model service. This project does not operate, bill, broker, or profit from Ace and leaves upstream hosted models disconnected by default; enabling upstream accounts or using paid external services is entirely the user's choice.
   - If Synthetic Sciences or any rightful owner requests changes to this project's name, icon, wording, or related materials, we will promptly update, replace, or remove them after verification. **Contact**: Please file a trademark or IP notice in **GitHub Issues** on `Lenin19171107/scinexus-desktop` (do not post private credentials or sensitive data in public issues). No separate public contact email is published at this time.

7. **Third-Party Content and Separate Licenses**  
   Third-party open-source libraries, fonts, bundled scientific skills, external model services, relay tools, speech transcription services, and public scientific data sources remain governed by their own licenses, terms of use, and privacy policies. See [NOTICE](NOTICE) for details.
