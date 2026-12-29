# 更新日志（SciNexus · 科研枢纽）

本文件记录 **SciNexus · 科研枢纽**（原 **OpenScience 科研增强版 / OpenScience Enhanced**）面向 **Windows 11 x64** 的变更。当前稳定版为 **`0.4.1`**（2026-12-26，未进行代码签名），当前源码候选版为 **`0.9.0-rc.3`**（本地预发布候选，尚未公开发布、未签名）；`0.9.0-rc.2`、`0.9.0-rc.1`、`0.8.0-rc.1`、`0.4.2-rc.1`、`0.4.0`、`0.4.0-rc.1` 与 `0.1.0`–`0.3.0` 的历史记录保留在下方。

本项目衍生自 Synthetic Sciences 的 OpenScience `v2.0.156`（`Apache-2.0`，见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)），完整保留上游版权、第三方署名与知识产权声明（见 [TRADEMARKS.md](TRADEMARKS.md)）。自 `0.1.2` 起默认以自带密钥（BYOK）模式运行，默认隐藏上游账号登录与 Ace 托管入口，需要时可在高级选项中显式开启。

---

## [0.9.0-rc.3] · 预发布候选（未发布 / Unreleased）

- **任意本地文件附件，不设固定应用层大小上限**：新增 `desktop/script/attachment-universal.patch`，将对话输入框附件选择从扩展名白名单放开为 `*/*`，允许选择任意本地文件；已知扩展名继续映射对应 MIME，未知或通用二进制类型回退为 `application/octet-stream` 并保留原文件名。应用层不再用固定 `20 MiB`（`MAX_ATTACHMENT_BYTES = Infinity`）拦截文件，实际可上传大小由本机内存、传输链路、接口协议和服务商限制决定；后端不再将非文本二进制附件的 base64 传输按提示词长度计数，避免普通二进制文件在到达服务商前被误拒。**能否直接解析附件内容取决于所接入的模型或服务商**；允许选择和发送不代表每个模型原生支持该格式，也不代表本应用在本地解析所有文件。
- **本地运行时默认应用两份补丁**：`runtime.py` 在固定上游 `v2.0.156` 源码上依次应用 `context-recovery.patch` 与 `attachment-universal.patch`，并将两份补丁的合并摘要写入 `runtime-build.json` 的 `patch_sha256`；非严格构建失败时会回退到官方预编译运行时，显式选择官方运行时也使用该包，二者均不含这两个补丁。构建说明同步更新于 [desktop/README.md](desktop/README.md)。
- **版本号与公共文档**：`desktop/package.json` 与 `desktop/package-lock.json` 更新为 `0.9.0-rc.3`；中英文首页、上手教程与构建文档同步当前候选版安装包名、任意本地文件附件与无固定应用层大小上限说明，并重申 SciNexus 是基于上游 `v2.0.156` 独立维护的社区衍生版，**不是上游官方产品**，与上游无隶属或背书关系。
- **Any local file as a chat attachment without a fixed app-level size cap**: Adds `desktop/script/attachment-universal.patch`, changing the composer’s attachment picker from an extension allowlist to `*/*` so any local file can be selected. Known extensions keep their MIME mappings; unknown or generic binary files fall back to `application/octet-stream` while retaining the original filename. The app no longer rejects files at a fixed `20 MiB` (`MAX_ATTACHMENT_BYTES = Infinity`) threshold; actual limits come from local memory, transport, protocol, and provider behavior. The backend also stops counting base64 transport of non-text binary attachments as prompt tokens so ordinary binary uploads are not rejected before reaching the provider. **Whether attachment contents can be interpreted depends on the connected model or provider**; being able to select and send a file does not mean every model natively supports that format or that this app parses every file locally.
- **Both runtime patches applied by default**: `runtime.py` applies `context-recovery.patch` and `attachment-universal.patch` in order to the pinned upstream `v2.0.156` source, recording a combined digest of both patches in `runtime-build.json` as `patch_sha256`; non-strict build failures fall back to the official prebuilt runtime, and explicit selection uses that runtime too, neither including either patch. Build steps are updated in [desktop/README.md](desktop/README.md).
- **Version and public docs**: Updates `desktop/package.json` and `desktop/package-lock.json` to `0.9.0-rc.3`; syncs the bilingual homepages, getting-started guides, and build docs with the current candidate installer name, arbitrary local-file attachment support, and the absence of a fixed app-level size cap, and restates that SciNexus is an independently maintained community edition derived from upstream `v2.0.156`, **not an official upstream product**, with no affiliation or endorsement from upstream.

## [0.9.0-rc.2] · 预发布候选（未发布 / Unreleased）

- **Model-Coop `0.17.0` 对齐与默认关闭策略**：多智能体协作默认保持关闭（`coop.enabled: false`），新增的本机 Codex Model-Coop 同步默认关闭（`modelCoopSync: false`），仅在用户于 `preferences.json` 中显式开启时运行（`desktop/src/model-coop-sync.mjs`、`desktop/src/profile.mjs`、`desktop/src/main.mjs`）；新派子体附加 Model-Coop `0.17.0` 首段须知卡（`desktop/src/coop/index.mjs`）。不内置个人模型 ID、白名单或将喜鹊（Magpie）作为默认依赖。
- **上下文用量与跨模型压缩修复**：`context-usage.mjs` 与 `context-meter.js` 按“上次实际模型”统计用量与预算，展示 **预计触发线**（开启自动压缩时取有效窗口 $90\%$ 与可用输入预算中较低者；关闭时隐藏），并更新中英文提示文案。新增 `desktop/script/context-recovery.patch`（`runtime.py` 支持可选本地覆盖 `.runtime/openscience-responses.exe`），覆盖 Responses API 路由与流失败识别、`context_length_exceeded` / `context_window_exceeded` / `model_context_window_exceeded` 超限识别、按当前渠道模型独立校正的输入估算、超长压缩有界摘录；`relay-plugin.mjs` 拦截 `title`、`summary`、`compaction` 等内部自动请求的静默换模。
- **附件保存与 PDF 读取**：新增 `desktop/src/coop/attachment-export.mjs`（`scinexus_save_chat_images`，仅在用户明确要求时将当前消息原始图片附件保存至项目内且不覆盖已有文件，单消息最多 `50` 张、单图上限 `32 MiB`）与 `desktop/src/coop/pdf-input.mjs`（`scinexus_pdf_page`，在 `@ai-sdk/openai-compatible` 路由上通过本机 Python + PyMuPDF 按页提取文本与可选扫描页预览，兼容各类 OpenAI 兼容网关）；`models.mjs` 在 `protocol: "responses"` 时声明原生 PDF 输入模态。
- **后台唤醒与模型切换修复**：`context-recovery.patch` 更新 `wake.ts` 与 `task.ts`，跳过带有 `openscience.wake` 标记或历史 `<task id=` 封套的后台任务唤醒消息，避免其覆盖用户之后切换的新主模型。
- **回环转写目录回退与忙会话提示**：`zh-voice.mjs` 在回环网关默认 `/models` 未列出转写模型时回退查询 `/models?kind=transcription`；`zh-literals.json` 补充 `Send prompt failed` 与会话繁忙提示（保留草稿，等待或手动停止后再发送）。
- **构建说明**：默认 `npm run dist` 仍打包上游 `v2.0.156` 预编译后端；如需包含 `context-recovery.patch` 中的跨模型、Responses 与唤醒修复，请按 [desktop/README.md](desktop/README.md) 从干净的上游 `v2.0.156` 源码构建本地覆盖文件。
- **Model-Coop `0.17.0` alignment & opt-in defaults**: Multi-agent collaboration defaults to off (`coop.enabled: false`), and optional local Codex Model-Coop sync defaults to off (`modelCoopSync: false`, opt-in via `preferences.json`; `desktop/src/model-coop-sync.mjs`, `desktop/src/profile.mjs`, `desktop/src/main.mjs`). New workers receive the Model-Coop `0.17.0` initial instruction card (`desktop/src/coop/index.mjs`). No personal model IDs, allowlists, or Magpie dependencies are required by default.
- **Context usage & cross-model compaction fixes**: `context-usage.mjs` and `context-meter.js` track the last actual model used, display the **Expected trigger** line (lower of $90\%$ of the effective window and usable input budget when auto-compaction is on; hidden when off), and refine bilingual meter labels. Adds `desktop/script/context-recovery.patch` (loaded via optional `.runtime/openscience-responses.exe` override in `runtime.py`) for Responses API routing and stream failure detection, `context_length_exceeded` / `context_window_exceeded` / `model_context_window_exceeded` overflow detection, per-route input estimation, and bounded excerpted history for oversized compaction; `relay-plugin.mjs` blocks silent model substitution on automatic `title`, `summary`, and `compaction` requests.
- **Attachment archiving & PDF input**: Adds `desktop/src/coop/attachment-export.mjs` (`scinexus_save_chat_images`, saves current message original image attachments into the project without overwriting, up to `50` images / `32 MiB` each when explicitly requested) and `desktop/src/coop/pdf-input.mjs` (`scinexus_pdf_page`, uses local Python + PyMuPDF to extract page-labelled text and optional scan previews on `@ai-sdk/openai-compatible` routes, not limited to Magpie); `models.mjs` declares native PDF input modalities for `protocol: "responses"`.
- **Background wake & model-switch fixes**: `context-recovery.patch` updates `wake.ts` and `task.ts` to skip detached background task wake messages (`openscience.wake` marker or legacy `<task id=` envelope) when inheriting the user-selected model, keeping the captured lead model only as fallback for empty legacy sessions.
- **Loopback transcription catalog fallback & busy-session copy**: `zh-voice.mjs` falls back to `/models?kind=transcription` on loopback gateways when a transcription model is absent from `/models`; `zh-literals.json` translates `Send prompt failed` and active-run busy errors (draft preserved until finished or stopped).
- **Build note**: Stock `npm run dist` bundles the prebuilt upstream `v2.0.156` backend; build `.runtime/openscience-responses.exe` with `desktop/script/context-recovery.patch` per [desktop/README.md](desktop/README.md) to include the backend context, Responses, and wake fixes.

## [0.9.0-rc.1](https://github.com/Lenin19171107/scinexus-desktop/releases/tag/v0.9.0-rc.1) · 预发布 / Pre-release

- 保留手动工作台，增加对话内科研工具、项目授权、暂停与接手。AI 草稿需手动采纳，安装单独确认，独立审查不接受代理授权。
- 增加折叠回执、受控文件备份与回滚、按会话的用量限制和按需读取的喜鹊应用统计。详见 [协作指南](docs/zh-CN/relay.md)。
- Keep the manual workbench, delegate bounded actions from chat, take over runs and approve drafts yourself. Inspect receipts, restore tracked files, or set usage guardrails. See the [collaboration guide](docs/en/relay.md).

## [0.8.0-rc.1](https://github.com/Lenin19171107/scinexus-desktop/releases/tag/v0.8.0-rc.1) · 预发布 / Pre-release

- 0.5：项目侧栏和 `Ctrl+Shift+J` 打开独立科研工作台。版本记录、项目记忆、任务回执与成果索引保留原对话和磁盘原件。
- 0.6：文件摘要、原文摘录、数值复算及用户单独授权的独立审查。默认不审查、不传材料。
- 0.7：可复用的本地两组率比较、参数矩阵、预检、确认后续跑、只读交接与按需提醒。
- 0.8：只读题录导入、PDF 页级依据、筛选版本与领域模板；可导出 Word 周报、PPTX、离线 HTML 和 Markdown。
- Introduces a project workbench, evidence checks, repeatable local workflows, PDF references and report exports. [English guide](docs/en/workbench.md) · [中文教程](docs/zh-CN/workbench.md)

## [0.4.2-rc.1](https://github.com/Lenin19171107/scinexus-desktop/releases/tag/v0.4.2-rc.1) · 预发布 / Pre-release

- 默认工作区主题改为暖白与中性黑，保留配色方案、跟随系统、其他主题和缩放选择。启动页与「教程与设置」窗口跟随工作区明暗。The default workspace uses warm white and neutral black without resetting theme, system-following, or zoom preferences.
- 研究记录的文字编辑不再重置引用文件的观察基线。文件状态只说明元数据变化，不代表已核对内容。Saving notes now preserves file baselines; metadata checks are explicitly distinguished from content verification.
- 修正新消息打断等待时，仍在运行的子任务丢失计时提醒的问题。New user input interrupts the wait without losing active workers' timers.

## [0.4.1] - 2026-12-26

- **换装「星航·暮蓝（Starways Twilight）」原创图标（仅本次图标改动）**：主程序与配套喜鹊插件统一采用深空靛蓝底色、中央月白四芒导航星与三条汇向中央的星际航道（连接模型、研究与工具三颗星点，呼应仓库封面构图）；同步更新 `artwork/` 原稿（`scinexus.svg`、`scinexus-24.svg`、`scinexus-small.svg`）、`artwork/exports/scinexus-*.png`、`artwork/preview.png`、`desktop/build/icon.{png,ico}`、`desktop/src/runtime/openscience.ico` 与 `desktop/src/splash/brand.svg`（此前 `v0.4.0` 使用的 N 形标志保留于 Git 标签 `v0.4.0`）。
- **同步桌面端 `v0.4.1` 与喜鹊插件 `v0.2.1` 发布包与链接**：Windows 11 x64 安装包更新为 [`SciNexus-0.4.1-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe)（[最新发布页](https://github.com/Lenin19171107/scinexus-desktop/releases/latest)，未进行代码签名），配套喜鹊插件仓库 [`Lenin19171107/magpie-agent-scinexus`](https://github.com/Lenin19171107/magpie-agent-scinexus) 同步发布 `v0.2.1`（[`magpie-agent-scinexus-0.2.1.zip`](https://github.com/Lenin19171107/magpie-agent-scinexus/releases/download/v0.2.1/magpie-agent-scinexus-0.2.1.zip)，入口 [`https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus`](https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus)）；主程序兼容标识、安全边界与功能逻辑保持不变，不宣称已完成全部实机桌面升级或真实付费模型实测。
- **更新对外首页与日志**：在 [README.md](README.md) 与 [README.en.md](README.en.md) 同步 `v0.4.1` / `v0.2.1` 版本、下载链接及「星航·暮蓝（Starways Twilight）」图标说明。

## [0.4.0] - 2026-12-26

- **主仓库首版公开发布（`Lenin19171107/scinexus-desktop` `v0.4.0`）**：Windows 11 x64 安装包为 [`SciNexus-0.4.0-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.0/SciNexus-0.4.0-Windows-x64.exe)（[最新发布页](https://github.com/Lenin19171107/scinexus-desktop/releases/latest)）；当前包**未进行代码签名**，Windows 可能提示未知发布者，运行前请核对发布页来源。
- **配套喜鹊 Agent 插件 `v0.2.0`**：独立插件仓库 [`Lenin19171107/magpie-agent-scinexus`](https://github.com/Lenin19171107/magpie-agent-scinexus) 对应版本 `v0.2.0`（压缩包 [`magpie-agent-scinexus-0.2.0.zip`](https://github.com/Lenin19171107/magpie-agent-scinexus/releases/download/v0.2.0/magpie-agent-scinexus-0.2.0.zip)），并提供喜鹊社区插件入口 [`https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus`](https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus)（非喜鹊官方背书；如曾安装 `0.1.0`，升级前请先在喜鹊关闭并移除旧版）。
- **更新中英文首页与入口结构**：精简重构 [README.md](README.md) 与 [README.en.md](README.en.md)，在首屏放置直达 EXE 下载、最新发布页、喜鹊插件仓库与使用教程的对称链接，采用“示例优先”导览并保留上游来源、免费范围与未签名提示。
- **保留兼容路径与诚实验证边界**：继续沿用 `org.openscienceenhanced.desktop`、`openscience-enhanced`、`%APPDATA%\OpenScience Enhanced`、`~/.config/openscience-enhanced/magpie.json`（`ose-magpie`）及上游 `openscience.exe` 命令/运行时名；沿用 `0.4.0-rc.1` 基线的独立构建、离屏启动/截图、插件单元测试及喜鹊 `0.1.7582` CLI 隔离验证记录，不宣称已完成全部实机桌面升级或真实付费模型端到端实测。

## [0.4.0-rc.1] - 未发布（本地候选）

- **独立品牌升级为「SciNexus · 科研枢纽」**：启用中文名 **科研枢纽**、英文名 **SciNexus**（寓意“连接模型、工具与研究”，对外展示描述“科研智能体工作台 / Research Agent Workspace”），规划独立双仓库 `Lenin19171107/scinexus-desktop`（主程序）与 `Lenin19171107/magpie-agent-scinexus`（喜鹊插件），并标注与同名开源项目无关联；新增 `SciNexus` 图标与封面路径规范（`artwork/exports/scinexus-256.png`、`artwork/scinexus-cover.svg`），Windows 11 x64 新装目标目录叶名为 `SciNexus`，候选安装包命名为 `SciNexus-0.4.0-rc.1-Windows-x64.exe`（本地未签名候选，暂未公开发布）。
- **配套喜鹊 Agent 插件进入 `0.2.0-rc.1` 候选**：喜鹊内 Agent 显示名更新为 **`SciNexus · 科研枢纽`**，插件版本规划为 `0.2.0-rc.1`（尚未公开或上架喜鹊发现页，支持本地文件夹加载；升级时需先在喜鹊关闭并移除旧版 `0.1.0`）。
- **保留原地升级与全部技术兼容标识**：保留 `appId`（`org.openscienceenhanced.desktop`）、原 npm 内部名称 `openscience-enhanced`、档案与默认数据目录 `%APPDATA%\OpenScience Enhanced`、喜鹊 Agent ID `openscience-enhanced`、本地配置 `~/.config/openscience-enhanced/magpie.json`（内部提供商 ID `ose-magpie`）及上游 `openscience.exe` 命令/运行时名，确保旧版原地升级后既有项目、对话、模型与科研记录继续可用。
- **重写主仓库中英文首页并同步文档定位**：精简并重构 [README.md](README.md) 与 [README.en.md](README.en.md)，突出一分钟快速上手、上游 `OpenScience 2.0.156` 与原创增量对照、免费范围、喜鹊本地安装指引及未发布/未实机验证边界声明。

## [0.3.0] - 未发布

- **喜鹊 Agent 插件本地接入（插件 `0.1.0`，本地待发布）**：支持通过喜鹊 Agent 页开关管理本机回环网关接入与目录同步（尚未上架插件市场，用户可手动本地添加插件）。网关专用凭据仅保存在用户本机 `~/.config/openscience-enhanced/magpie.json`（内部提供商 ID `ose-magpie`，不向外上传；隔离 `--user-data-dir` 实例不读取该文件）。关闭开关仅判定为断开，不会删除已有手工模型配置与校准；不承诺第三方模型的全部能力。
- **纯教学模式收紧工具与 `plan` 加载**：在纯教学模式中禁止工具调用，并减少重复加载 `plan`。
- **（历史记录，已由 `v0.9.0-rc.2` 的 `0.17.0` 取代）同步 Model-Coop `0.16.0` 协作规则文档**：更新计时说明公式（首次检查取 `min(eta, 15)` 分钟、未知 `15` 分钟，`1.25×/1.5×/2×` 阶段提醒，`60` 秒合并最多 `12` 项与峰值 `≥ 3` 剩余 `≤ 1/3` 尾段分流），补充 `help` / `ready` / `released` / `handoff` 四种信号、按独立交付拆分（单写权与 `from` 来源标记）、空闲不等于验收，以及用户当轮精确指令 `[MC model=完整模型ID effort=档位 count=数量]`（单独首行、下行须有正文、`effort=default` 仅限无档位模型、绑定本轮数量且不绕过 `maxParallel`/`maxTasks` 上限）；明确桌面仅适配原生能力，不包含 Codex R4 与个人白名单。

## [0.2.3] - 未发布

- **修复安装窗口首次启动跨线程异常**：在 `desktop/build/setup/Program.cs` 中将初始化时的 `MeasureFolder` 磁盘空间异步检测延后至 `Dispatcher.BeginInvoke(DispatcherPriority.Loaded, ...)` 执行，避免 `Application.Run` 建立 UI 同步上下文前恢复引起跨线程异常并退回原生 NSIS 安装页。

## [0.2.2] - 未发布

- **单一深色安装窗口与固定全名显示**：使用一个自绘深色安装窗口（`OpenScience-增强版 安装程序` / `OpenScience-Enhanced Setup`）贯穿选择、安装到完成全流程（窗口启动不了时退回 NSIS 原生页面）。左侧显示图标与随进度点亮的三条轨道，右上角支持切换 **中文** / **EN**，点击 **许可与声明** 可阅读完整文本并 **返回**；安装界面和启动页固定显示 `OpenScience-Enhanced` 与 `OpenScience-增强版` 全名，不再单独出现 OpenScience。
- **安装、更新、重新安装、运行检测与失败处理**：首页支持编辑 **安装位置**（或点 **更改**）并显示空间需求，提供 **立即安装**；检测到旧版本时显示 **更新到 0.2.2**，同版本时显示 **重新安装**，默认沿用原位置并保留项目、对话和设置（若已装较新版本则提示将换回 `0.2.2`）。检测到 **OpenScience-增强版 正在运行** 时先提示选择 **关闭它并继续安装** 或 **返回**，不会未询问直接关闭。安装中显示步骤、百分比与位置且支持最小化，写入文件期间不可关闭；完成后自动打开应用并关闭安装窗口（也可点击 **完成** 或 **打开 OpenScience-增强版**）。未完成时显示 **安装没有完成**（原有项目、对话和设置不改动），提供 **重新安装**、**关闭** 与 **复制诊断信息**。
- **静默安装保持不变**：保留 `/S` 静默参数，不显示窗口且不自动启动，仅在额外传入 `--force-run` 时启动应用。

## [0.2.1] - 未发布

- **首页新手教程强化向 AI 许愿引导**：在 **新手教程** 启动首页直接呈现「向 AI 许愿，从一句话开始」三步引导、首句示例与 **复制入门提示词**、**查看或修改提示词**、**看许愿示范** 入口，并保留 **向 AI 许愿** 入口；复制与预览不调用模型，仍需手动粘贴并发送，发送后按所选第三方或本地模型路线规则计费。
- **项目模型选择器仅显示实际接入模型**：工作区项目对话的模型选择器过滤未接入的“连接后可用”推荐占位，只展示用户实际已接入的模型；尚未接入任何模型时仅显示一行提示与 **去接入模型** 按钮，点击直达本地 **模型与推理** 页（需在页内勾选模型并保存后才会出现在选择器中）。

## [0.2.0] - 未发布

- **新手中心重构与独立入口**：重设欢迎页启动面板，去除旧三步引导，以 **离线入门**（区分 **免费离线入门** / **继续离线入门**）为主入口并只读展示本机模型配置与 PowerShell 7 检测状态，同时提供 **接入我的模型**、**科研示例**、**进入工作区** 及 **研究记录**、**向 AI 许愿**、**更多设置** 入口；支持同窗口返回与未应用更改确认，离线入门进度与模型就绪状态相互独立。
- **新增「科研示例」与「研究记录」配置页**：新增 **科研示例** 页在本地只读浏览虚构示例与本地复算路径（不读取用户数据、不调用模型，可选复制或填入空白编辑器且不自动发送）；新增 **研究记录** 页在单个选定项目内记录目标、环境、结论、方法、局限、下一步与关联项目内文件相对路径及元数据，按项目隔离保存于应用本机 `state/` 目录并支持文件定位与导出 Markdown 交接记录（不读取科研文件内容、不执行脚本、不扫描目录、不覆盖原始材料，也不隐含脚本已执行或结论已验证）。
- **模型与中立边界**：保持模型仅主动接入，默认隐藏原作者 Ace 托管服务并明示独立付费与无利益关系，转接工具说明保留在模型页可展开的中性指南中。增强功能代码开源免费、离线入门与本机虚构示例不调用模型；第三方模型、订阅、在线工具与托管服务仍各自按服务商规则计费。

## [0.1.6] - 未发布

- 新手教程新增十节中英文离线入门课。无需接入模型，可选课、跳过、标记已掌握或重新学习。进度保存在本机，独立于首启设置。
- 默认选中“第一次使用？从这里开始”。提示词请 AI 先了解使用经验再讲解，也可从某一课生成针对该课的提问。复制和填入后都由用户手动发送。

## [0.1.5] - 未发布

- 新手教程和科研工具默认展示四行真实提示词，不填写或不勾选也能复制和填入全文。补充想法默认收起。
- 中英文模板按研究阶段引导问答，区分理清思路、制定方案、交付任务和环境配置。支持编辑与恢复默认，修改只在当前设置窗口内生效。

## [0.1.4] - 未发布

- 新手教程提供“帮我理清思路”“帮我制定方案”“帮我完成任务”。自由许愿可留空，切换时保留想法，支持预览、复制和填入。超长时提示精简，不截断用户输入。
- 中英文提示词引导模型按回答追问、解释取舍、核对复杂需求，在授权范围内执行并验证。科研环境引导先判断是否需要安装。

## [0.1.3] - 未发布

- 接入模型时读取服务目录提供的窗口、输出上限和推理档位。已授权连接在启动时尝试更新。高级模式可逐模型校准，手动值优先。缺失的能力标为未知。
- 工作区按上次实际模型显示上下文用量、可用预算、输出预留和自动压缩状态。压缩次数来自最近 200 条消息。主会话和子会话各自使用配套运行时的压缩机制。
- 多智能体协作支持从本机 Model Coop 配置预览并选择角色。保留原模型和档位，按任务计时、合并提醒，同一任务第二次压缩后提示交回检查点并拆分余项。协作默认关闭，导入不会自动开启，也不会带入密钥或工具权限。
- 右上角可查找子体、查看活动、结果和涉及文件。可向受管子体排队发送指令，或确认中断再续派。待发队列只保存在内存中，退出前请确认投递情况。
- 新手教程和科研工具页提供可复制、可填入对话的提示词。填入时保留草稿，用户确认发送后才调用模型。
- Windows 单文件安装向导采用深色界面，支持更改安装位置，交互安装成功后自动启动。保留桌面与开始菜单快捷方式。

## [0.1.2] - 未发布

- **新图标与启动页配色更新**：在 `artwork/` 采用基于原版黑底白色原子并加上银色渐变描边与右下角科技蓝折角的区分图标（含 24 px / 16 px 小尺寸像素稿，旧版 `0.1.0–0.1.1` 青绿图标归档至 `artwork/archive/0.1.1-verdigris/`）；同步更新 `desktop/build/icon.*`、`desktop/src/runtime/openscience.ico` 与 `desktop/src/splash/brand.svg`，并将启动页（`desktop/src/splash/`）配色统一为中性深灰加科技蓝。
- **配置中心深色重设计**：`desktop/src/center/` 统一采用中性深灰背景与科技蓝强调色的深色设计令牌（`base.css`、`color-scheme: dark`），统一正文、标题与说明字号层级，全面重设导航与卡片布局，原“首次使用引导”统一更名为“新手教程”。
- **新手教程入口卡片**：新增 `desktop/src/zh-entry.mjs`、`bridge/entry-preload.cjs` 与 `runtime/entry-card.*`，在工作区项目首页左侧与项目内侧栏顶部提供「新手教程」与「教程与设置」入口卡片/按钮，未接入可用模型时显示提醒，并实时响应配置状态变化。
- **默认 BYOK 与「显示上游账号与托管服务」高级开关**：首次启动默认写入 `billing.llm = "byok"` 以不接入原作者托管模型，并自动跳过强制账号登录引导；默认隐藏工作区中的上游账号登录、注册、钱包、Ace 与用量入口；在配置中心「桌面设置 → 高级选项」新增默认关闭的「显示上游账号与托管服务」开关，开启前弹出风险与费用说明确认框并提示重启生效。
- **模型接入通用化、自定义命名与简洁首屏**：`desktop/src/center/models.*` 移除专用转接器预设与地址/密钥预填，默认以简洁表单直接填写通用 OpenAI 兼容地址和 API 密钥并连接；连接成功后选择模型、连接名和备注并保存，服务不提供 `/models` 时可展开手动模型 ID，高级模式再显示能力、提供商和其他接入设置。支持对任意连接读取 `/models` 能力元数据（读不到标为「未知」），并将连接名与模型备注同步至工作区模型选择器；保留对已有配置条目的兼容展示与转接工具通用接入说明。
- **语音转写服务通用化**：`desktop/src/zh-voice.mjs`、`center/voice.*` 与 `runtime/voice-input.js` 去除固定端口与专用服务绑定，改为配置任意兼容语音转写服务的 URL（本机回环允许 `http`，其余要求 `https`）、可选密钥与模型名，增加配置探测与更完整的错误提示码，并支持将旧版配置中的 `port` 自动迁移至 `url` 与 `model`。
- **集成服务说明汉化**：`desktop/src/zh-literals.json` 为「账号与密钥」中 13 项第三方集成补齐整句中文说明，并收窄通用的 `Read {0}` 模式，修复 Google Drive 说明被拆成中英混杂半句的问题；更新页中文统一使用「GitHub 用户名或组织名」。
- **默认不读取环境变量中的模型密钥**：新增 `desktop/src/provider-env.mjs`（固定版本运行时内置目录声明的提供商密钥变量名）。在 `main.mjs` 启动运行时前按偏好 `providerEnvKeys`（默认关闭）过滤这些变量，电脑上已有的 `OPENAI_API_KEY` 等变量不会再让任何提供商被自动接入；配置中心「桌面设置 → 高级选项」新增「读取环境变量中的模型密钥」开关，打开前需确认，重启后生效。「模型与推理」页的提供商标签改为按来源显示（环境变量自动检测、已授权、配置文件、本地转接等），并在有变量被忽略时提示变量名。关闭时，智能体执行的命令也看不到被过滤的变量。
- **声明与文档合规完善**：新增中英文 [TRADEMARKS.md](TRADEMARKS.md) 阐述六项非官方社区版与知识产权声明；在 [NOTICE](NOTICE) 补充「本版修改说明」按目录概述改动并单独登记无注释 JSON 文件 `desktop/src/splash/theme.json`；配置中心侧栏底部、新手教程页及模型页分别补充非官方社区版声明、「关于与声明」弹窗及原作者 Ace 服务独立说明。

## [0.1.1] - 未发布

- 科研工具页新增 AI 安装引导。可以直接复制提示词，也可以先选需求再复制。回到项目对话后，由你粘贴并发送。页面会提示模型额度和潜在费用，并保留不调用模型的本地安装流程。
- 提示词请 AI 先问清用途，区分必备和可选工具，解释来源、空间和权限，等你确认方案后再协助安装和验证。
- 更新页从应用包读取版本号，回退说明随当前版本同步。

## [0.1.0] - 未发布

### 基础架构与隔离档案

- **独立 Windows 桌面应用标识与档案隔离**：`desktop/package.json`、`desktop/electron-builder.mjs` 与 `desktop/src/profile.mjs` 将应用标识为 `OpenScience Enhanced`（`org.openscienceenhanced.desktop`），通过 `OSE_PROFILE`、`OPENSCIENCE_CONFIG_DIR`、`OSE_COOP_DIR` 与 `XDG_*` 变量隔离配置与数据目录，并在 `profile/preferences.json` 实现原子保存、字段校验与上一版撤销（`preferences.previous.json`）。
- **Windows 11 x64 构建与打包基础**：配置 `--win nsis --x64`（`--publish never`）用户级安装与桌面/开始菜单快捷方式；`desktop/script/runtime.py` 按 SHA-256 校验获取配套的 `v2.0.156` Windows x64 运行时；打包附带 `LICENSE`、`NOTICE`、视觉引擎许可证，并启用 Cookie 加密与禁用 `NODE_OPTIONS` / `--inspect` 的 Electron Fuses。
- **独立品牌图标与启动页**：在 `artwork/` 绘制独立的“开放式研究门”青绿矢量图标及多尺寸 PNG / ICO，并在 `desktop/src/splash/` 提供中英双语启动页与主题令牌。

### 中文化与桌面功能增强

- **双语界面与桌面控件**：`desktop/src/zh-override.mjs`、`zh-desktop.mjs`、`zh-ui.mjs`、`zh-session.mjs` 与 `runtime/` 提供简体中文优先、英文可选的菜单、托盘图标/菜单、后台运行通知、缩放持久化（`stateDir/ui-zoom.json`）、防休眠控制与 Markdown 会话导出。
- 终端与模型命令统一使用 PowerShell 7。首次使用时若缺少它，可以确认后由 WinGet 安装。全局规则禁止回退到 Windows PowerShell 5.1 或 cmd。专用 POSIX 计算作业仍由 Git Bash 处理。
- **安全项目删除**：`desktop/src/zh-project-delete.mjs` 与 `runtime/project-delete.js` 仅清理应用内项目/会话记录，删除前提供明确的二次确认，保留磁盘上的项目文件夹与全部文件不被移入回收站或删除。
- **双语文件定位与路径保护**：`desktop/src/zh-files.mjs` 与 `runtime/file-reveal/` 支持工作区与对话临时目录内文件的定位、系统默认打开、复制路径与打开项目文件夹，并对受保护的系统及增强版档案目录实施访问拦截。
- **可选语音听写**：`desktop/src/zh-voice.mjs`、`bridge/voice-preload.cjs`、`runtime/voice-input.js` 与 `center/voice.*` 默认关闭（端口为 `0`），由用户在设置中心显式开启并填写端口；密钥使用 Electron `safeStorage` 加密存于 `profile/voice-key.bin`，录音前校验本地 `/v1/models` 中的 `codex/codex-transcribe`，转写文本仅插入输入框。

### 本地设置中心与可选扩展

- **本地设置中心框架**：`desktop/src/center/`（`index.html`、`app.js`、`base.css`、`window.mjs`、`preload.cjs`）以无内联脚本的沙箱 CSP 窗口提供首次使用引导、桌面设置、语言切换、撤销与重启提示。
- **多智能体协作（Model-Coop，默认关闭）**：`desktop/src/center/coop*.js`、`coop.css`、`desktop/src/draft-policy.mjs`（草稿快捷调整 `Ctrl+Shift+K`）与 `desktop/src/coop/` 提供全局与项目级覆盖策略、预设、并发/任务数上限、可选美元软预算提醒、备用模型、JSON 导入/导出（导入剥离额外字段并支持重映射）、防停滞监控与子体名册状态（`stateDir/agents.json`、`events.jsonl`、`zh-agents.mjs`）。
- **模型与推理配置**：`desktop/src/center/models.*` 管理已接入服务商、推理档位与 `profile/models.json` 原子缓存；提供明确由用户手动触发的 `chat` / `tools` / `vision` 最小测试，不发起任何自动付费请求。
- **科研环境助手**：`desktop/src/center/tools*.*` 检测 Windows 下的 Python、Git、PowerShell 7、Pandoc、Poppler、R、MiKTeX、TeX Live、Zotero 与 Better BibTeX，支持按科研需求生成确认后再执行的隔离虚拟环境与安装计划，并通过 `environment()` 为 sidecar 注入隔离的 `PATH`、`VIRTUAL_ENV` 与 `R_LIBS`。
- 六个公共技能模板覆盖需求访谈、复述、文献证据梳理、独立复核、协作交接与实验方案。支持导入、管理和通过 `@` 在同一条消息中引用技能与指令。
- **更新检查（默认未配置仓库）**：`desktop/src/center/updates.mjs` 与 `updates.js` 支持手动或启动时查询指定 GitHub 仓库的最新稳定版元数据；默认 `owner` 与 `repo` 为空，不在 Windows 上自动下载或覆盖安装。

### 文档与离线教学示例

- **双语文档**：新增 [docs/zh-CN/guide.md](docs/zh-CN/guide.md)、[docs/en/guide.md](docs/en/guide.md) 上手教程，[docs/zh-CN/environment.md](docs/zh-CN/environment.md)、[docs/en/environment.md](docs/en/environment.md) Windows 科研软件与环境隔离指南，以及 `docs/images/` 欢迎页双语截图/GIF。
- **虚构离线示例**：新增 `examples/seedling-trial/`（[中文说明](examples/seedling-trial/README.zh-CN.md) / [English](examples/seedling-trial/README.en.md)），包含完全虚构的 CSV 数据、试验方案、模拟论文摘录与仅依赖 Python 标准库的本地复算脚本 `scripts/analyze.py`。

---

# Changelog (SciNexus · 科研枢纽)

This file tracks changes in **SciNexus · 科研枢纽** (formerly **OpenScience Enhanced** / **OpenScience 科研增强版**) for **Windows 11 x64**. Current stable version is **`0.4.1`** (2026-12-26, unsigned), and the current source candidate is **`0.9.0-rc.3`** (local pre-release candidate, unpublished, unsigned); historical records for `0.9.0-rc.2`, `0.9.0-rc.1`, `0.8.0-rc.1`, `0.4.2-rc.1`, `0.4.0`, `0.4.0-rc.1`, and `0.1.0`–`0.3.0` are preserved below.

Derived from Synthetic Sciences' OpenScience `v2.0.156` under `Apache-2.0` (see [LICENSE](LICENSE) and [NOTICE](NOTICE)), this edition preserves upstream copyright notices, third-party attributions, and trademark/IP notices (see [TRADEMARKS.md](TRADEMARKS.md)). Since `0.1.2`, it runs in BYOK mode by default with upstream sign-in and Ace hosted entries hidden unless explicitly enabled in advanced settings.

---

## [0.4.1] - 2026-12-26

- **Starways Twilight (星航·暮蓝) icon refresh (icon-only release)**: Adopted a deep-space indigo backdrop, a moon-white four-point guiding star, and three converging interstellar routes connecting models, research, and tools across the desktop app and companion Magpie plugin; updated `artwork/` sources (`scinexus.svg`, `scinexus-24.svg`, `scinexus-small.svg`), `artwork/exports/scinexus-*.png`, `artwork/preview.png`, `desktop/build/icon.{png,ico}`, `desktop/src/runtime/openscience.ico`, and `desktop/src/splash/brand.svg` (the earlier `v0.4.0` N-mark remains preserved under Git tag `v0.4.0`).
- **Aligned desktop `v0.4.1` and Magpie plugin `v0.2.1` release links**: Updated the Windows 11 x64 installer link to [`SciNexus-0.4.1-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe) ([Latest Release](https://github.com/Lenin19171107/scinexus-desktop/releases/latest), unsigned) and companion Magpie plugin [`Lenin19171107/magpie-agent-scinexus`](https://github.com/Lenin19171107/magpie-agent-scinexus) to `v0.2.1` ([`magpie-agent-scinexus-0.2.1.zip`](https://github.com/Lenin19171107/magpie-agent-scinexus/releases/download/v0.2.1/magpie-agent-scinexus-0.2.1.zip); discovery URL unchanged at [`https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus`](https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus)). Core app behavior, compatibility identifiers, and unverified live-desktop/paid-model boundaries remain unchanged.
- **Updated bilingual homepages**: Synced [README.md](README.md) and [README.en.md](README.en.md) with `v0.4.1` / `v0.2.1` versions, download links, and Starways Twilight icon notes.

## [0.4.0] - 2026-12-26

- **First public release (`Lenin19171107/scinexus-desktop` `v0.4.0`)**: Targets Windows 11 x64 installer [`SciNexus-0.4.0-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.0/SciNexus-0.4.0-Windows-x64.exe) ([Latest Release](https://github.com/Lenin19171107/scinexus-desktop/releases/latest)); the installer remains **unsigned**, so Windows may warn about an unknown publisher—verify the release source before running.
- **Companion Magpie Agent plugin `v0.2.0`**: Paired with [`Lenin19171107/magpie-agent-scinexus`](https://github.com/Lenin19171107/magpie-agent-scinexus) `v0.2.0` ([`magpie-agent-scinexus-0.2.0.zip`](https://github.com/Lenin19171107/magpie-agent-scinexus/releases/download/v0.2.0/magpie-agent-scinexus-0.2.0.zip)) and community discovery entry [`https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus`](https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus) (unofficial community plugin, not endorsed by Magpie; disable and remove legacy `0.1.0` in Magpie first).
- **Refreshed bilingual homepages**: Rewrote [README.md](README.md) and [README.en.md](README.en.md) with matching top-screen links to the direct EXE download, latest release page, Magpie plugin repository, and user guides, using an example-first flow while preserving provenance, free-scope, and unsigned notices.
- **Compatibility & verification boundaries preserved**: Retains `org.openscienceenhanced.desktop`, `openscience-enhanced`, `%APPDATA%\OpenScience Enhanced`, `~/.config/openscience-enhanced/magpie.json` (`ose-magpie`), and upstream `openscience.exe` command/runtime names; keeps `0.4.0-rc.1` baseline clean-export build, off-screen preview, plugin unit-test, and isolated Magpie `0.1.7582` CLI check scope without claiming full live-desktop upgrade or paid-model end-to-end verification.

## [0.4.0-rc.1] - Unreleased (Local RC)

- **Rebranded to "SciNexus · 科研枢纽"**: Adopted English name **SciNexus** and Chinese name **科研枢纽** (meaning "Connecting models, tools, and research"; public tagline "Research Agent Workspace / 科研智能体工作台"), with planned standalone repositories `Lenin19171107/scinexus-desktop` (desktop app) and `Lenin19171107/magpie-agent-scinexus` (Magpie plugin) clearly distinguished from unrelated same-name open-source projects. Defined `SciNexus` icon and cover asset paths (`artwork/exports/scinexus-256.png`, `artwork/scinexus-cover.svg`), fresh Windows 11 x64 install folder leaf `SciNexus`, and target candidate installer `SciNexus-0.4.0-rc.1-Windows-x64.exe` (local unsigned candidate, unpublished).
- **Companion Magpie Agent plugin `0.2.0-rc.1` RC alignment**: Updated the Magpie Agent display name to **`SciNexus · 科研枢纽`** for plugin candidate `0.2.0-rc.1` (not yet public or listed in Magpie Discover; loaded locally from folder after turning off and removing legacy `0.1.0`).
- **Preserved in-place upgrades and compatibility identifiers**: Retained `appId` (`org.openscienceenhanced.desktop`), internal npm package name `openscience-enhanced`, default profile `%APPDATA%\OpenScience Enhanced`, Magpie Agent ID `openscience-enhanced`, local integration path `~/.config/openscience-enhanced/magpie.json` (internal provider ID `ose-magpie`), and upstream `openscience.exe` command/runtime names so upgrades from `0.1.x–0.3.0` preserve existing projects, chats, models, and records.
- **Refreshed main repository homepages**: Rewrote [README.md](README.md) and [README.en.md](README.en.md) for concise outreach, highlighting the one-minute quick start, upstream `OpenScience 2.0.156` vs. original increments, free scope, local Magpie setup, and explicit unreleased/unverified-live boundaries.

## [0.3.0] - Unreleased

- **Local Magpie Agent plugin integration (plugin `0.1.0`, local / unreleased)**: Adds switch-managed loopback gateway connection and catalog sync from Magpie's Agent page (not yet listed in the marketplace; users can add the plugin locally). Gateway-dedicated credentials live only on the user's machine at `~/.config/openscience-enhanced/magpie.json` (internal provider ID `ose-magpie`, never uploaded externally; ignored by isolated `--user-data-dir` instances). Turning the switch off disconnects without deleting manual model configurations or calibrations; full third-party model capability parity is not guaranteed.
- **Pure teaching mode restricts tools and `plan` loading**: Disables tool calls in pure teaching mode and reduces repeated `plan` loading.
- **(Historical, superseded by `0.17.0` in `v0.9.0-rc.2`) Sync Model-Coop `0.16.0` collaboration rules in docs**: Updates the timing formula (first check at `min(eta, 15)` min or `15` min when unknown, `1.25×/1.5×/2×` staged review, `60` s merge up to `12` items, and tail-triage hint at peak `≥ 3` with remaining `≤ 1/3`); documents `help`, `ready`, `released`, and `handoff` signals, splitting by independent deliverables (one writer per file, `from` lineage), idle ≠ accepted, and the per-turn exact directive `[MC model=<full model ID> effort=<level> count=<number>]` (own first line, task body on next line, `effort=default` only for models without effort levels, bound to turn count without bypassing `maxParallel`/`maxTasks` limits); states that desktop adapts native capabilities only, without Codex R4 or personal allowlists.

## [0.2.3] - Unreleased

- **Fix setup window startup cross-thread crash**: Deferred the initial `MeasureFolder` async disk-space check in `desktop/build/setup/Program.cs` via `Dispatcher.BeginInvoke(DispatcherPriority.Loaded, ...)` so it does not resume off the UI thread before `Application.Run` installs WPF's synchronization context and fall back to native NSIS pages.

## [0.2.2] - Unreleased

- **Single dark setup window & fixed full product name**: Replaced the multi-page installer UI with a single dark setup window (`OpenScience-Enhanced Setup` / `OpenScience-增强版 安装程序`) used from selection through completion (falling back to native NSIS pages if the setup window fails to start). The left side shows the app icon and three progress tracks, the top right switches between **中文** and **EN**, and **License and notices** opens the full text with **Back**; both the setup window and splash screen always show the full `OpenScience-Enhanced` and `OpenScience-增强版` names rather than plain "OpenScience".
- **Install, update, reinstall, running-app, and failure handling**: Ready view lets users edit **Install location** (or click **Change**), shows space usage, and provides **Install**; existing older installs show **Update to 0.2.2** and same-version installs show **Reinstall**, keeping the previous folder along with projects, chats, and settings (or noting a switch back to `0.2.2` if a newer version is installed). When **OpenScience-Enhanced is open**, setup prompts **Close it and continue** or **Back** rather than closing it without notice. During setup, steps, percentage, and folder are shown with minimize enabled and closing disabled while writing files; on finish, the app opens automatically and setup closes itself (or offers **Done** / **Open OpenScience-Enhanced**). On failure (**Setup didn't finish**), existing projects, chats, and settings remain unchanged, with **Install again**, **Close**, and **Copy diagnostic details**.
- **Silent installation unchanged**: Keeps `/S` behavior with no window shown and no automatic launch unless `--force-run` is passed.

## [0.2.1] - Unreleased

- **Prominent prompt-wishing guide on the start screen**: Highlights "Ask AI in your own words" directly on the **Tutorial** start screen with three steps, a sample opening line, **Copy starter prompt**, **Review or edit prompt**, and **See an example**, alongside the **Ask AI** entry; previewing and copying make no model calls, and manual sending remains billed under the chosen third-party or local model route's own terms.
- **Connected-only workspace model selector**: Filters the project chat model selector to display only user-connected models (removing unconfigured "Connect to use" recommendation placeholders); when no models are connected, shows a single-line notice with **Connect a model** opening local **Models & reasoning** (models appear after being checked and saved there).

## [0.2.0] - Unreleased

- **Redesigned Tutorial start view**: Replaced the old three-step welcome layout with a direct start panel centered on **Offline guide** (**Free offline guide** / **Continue offline guide**) and local-only Model and PowerShell 7 readiness indicators, alongside **Connect my model**, **Research examples**, **Enter workspace**, **Research record**, **Ask AI for a prompt**, and **More settings**; supports returning within the same window with unsaved-edit confirmation and keeps offline lesson progress separate from setup readiness.
- **New Research examples and Research record pages**: Added **Research examples** to inspect local fabricated studies and offline walkthrough paths read-only without model calls (with optional prompt copy or fill into an empty editor, never auto-sending), and **Research record** to record multiple project entries (goal, environment, claims, methods, limitations, next steps, and linked project-relative file metadata) saved per project under local `state/` with file reveal and Markdown handoff export—without reading file contents, executing scripts, scanning directories, overwriting original materials, or implying execution or verification.
- **Opt-in models & neutral boundaries**: Keeps models opt-in with upstream Ace entries hidden by default (explicitly noting independent billing and no financial relationship) and relay-tool notes under collapsible neutral guidance. While the Enhanced code is free and open source and the Offline guide and local fabricated examples make no model calls, third-party models, subscriptions, online tools, and hosted services remain governed by their own pricing and billing terms.

## [0.1.6] - Unreleased

- Tutorial includes ten offline lessons in English and Simplified Chinese. Jump to a topic, skip it, mark it as mastered or start over. Progress stays on this device, separately from the first-launch setting.
- **First time? Start here** asks the model to tailor its guidance to your experience. You can also prepare a question about one lesson. Review and send the prompt yourself after copying or filling it.

## [0.1.5] - Unreleased

- Tutorial and Research tools show four lines of the actual prompt. Copy or fill the full text without typing or selecting needs. The optional idea field starts collapsed.
- Separate English and Chinese templates guide research questions, planning, delivery and environment setup. Edit or restore individual prompts for the current settings window.

## [0.1.4] - Unreleased

- Tutorial now offers **Clarify my idea**, **Make a plan** and **Complete a task**. Add an optional idea, switch modes without losing it, and preview, copy or fill the prompt. Overlong input stays editable.
- Prompts in both languages guide follow-up questions, trade-offs, confirmation of complex goals and verification of authorized work. Research tools first asks whether any installation is necessary.

## [0.1.2] - Unreleased

- **Updated icon & splash palette**: Adopted a differentiated icon in `artwork/` built on the original white atom on a black background with a silver gradient stroke and a tech-blue bottom-right corner fold (including 24 px / 16 px pixel-hinted variants, while archiving the `0.1.0-0.1.1` verdigris icon set under `artwork/archive/0.1.1-verdigris/`); regenerated `desktop/build/icon.*`, `desktop/src/runtime/openscience.ico`, and `desktop/src/splash/brand.svg`, and updated the splash screen (`desktop/src/splash/`) to neutral dark gray with tech blue.
- **Dark-mode settings center redesign**: Unified `desktop/src/center/` on fixed dark design tokens with neutral dark gray surfaces and tech-blue accents (`base.css`, `color-scheme: dark`), standardized typography hierarchy and card layouts, and renamed the onboarding tab from first-run guidance to **Tutorial** (**新手教程**).
- **Tutorial entry cards**: Added `desktop/src/zh-entry.mjs`, `bridge/entry-preload.cjs`, and `runtime/entry-card.*` to show **Tutorial** / **Tutorial & settings** entry cards on the project home screen and project sidebar with live model-connection reminders and state updates.
- **Default BYOK & "Show upstream account and hosted services" toggle**: Writes `billing.llm = "byok"` on first launch so the original authors' hosted models are not connected by default, skips forced account onboarding, and hides upstream sign-in, registration, wallet, Ace, and usage entries in the workspace; added an opt-in **Show upstream account and hosted services** toggle under **Desktop → Advanced options** with a confirmation dialog and restart notice.
- **Generic model connections, custom naming & a simple first screen**: Removed dedicated relay-tool presets and prefilled URLs/keys from `desktop/src/center/models.*`. The default view now starts with a compact OpenAI-compatible address and API-key form. After connection, users select models, a connection name, and optional display names before saving. If `/models` is unavailable, manual model IDs can be expanded, while capabilities, provider details, and other connection methods remain in Advanced mode. The page still reads `/models` capability metadata for any connection (showing **Unknown** when unavailable), syncs connection and model display names to the workspace model selector, and preserves compatibility with existing entries and generic relay-tool guidance.
- **Generic speech transcription service**: Replaced fixed-port binding in `desktop/src/zh-voice.mjs`, `center/voice.*`, and `runtime/voice-input.js` with a generic transcription service URL (`http` allowed for loopback only; `https` required otherwise), optional key, and model name, added configuration probing with detailed error codes, and added automatic migration from legacy `port` settings.
- **Trademark, provenance & compliance notices**: Added bilingual [TRADEMARKS.md](TRADEMARKS.md) covering six unofficial-edition and IP statements; added the "Modifications in this edition" section to [NOTICE](NOTICE) with a directory-level summary and explicit registration for comment-free `desktop/src/splash/theme.json`; added the **About & notices** dialog in the settings center sidebar, unofficial-edition notices in **Tutorial**, and independent explanations of the original authors' Ace service.

## [0.1.1] - Unreleased

- Research tools now offers a setup prompt with or without selected tasks. Copy it locally, then paste and send it in a project chat when ready. The page explains model usage and possible charges. Local setup remains available without AI.
- The prompt asks AI to clarify your goals, separate required and optional tools, explain sources, space and permissions, and wait for approval before helping install and verify them.
- The update page now reads the version from the app package and uses it in rollback instructions.

## [0.1.0] - Unreleased

### Foundation, Packaging & Profile Isolation

- **Isolated Windows app profile**: `desktop/package.json`, `desktop/electron-builder.mjs`, and `desktop/src/profile.mjs` establish the `OpenScience Enhanced` identity (`org.openscienceenhanced.desktop`), isolate configuration/data paths via `OSE_PROFILE`, `OPENSCIENCE_CONFIG_DIR`, `OSE_COOP_DIR`, and `XDG_*`, and support atomic `profile/preferences.json` writes with single-step undo (`preferences.previous.json`).
- **Windows 11 x64 packaging & runtime verification**: Configured `--win nsis --x64` (`--publish never`) per-user NSIS installer settings; `desktop/script/runtime.py` downloads and SHA-256 verifies the matching `v2.0.156` Windows x64 runtime; bundles `LICENSE`, `NOTICE`, and visual engine licenses with cookie-encryption and Electron security fuses (`enableNodeOptionsEnvironmentVariable: false`, `enableNodeCliInspectArguments: false`).
- **Original brand artwork & splash**: Added self-authored open-research-gate teal SVG/PNG/ICO assets in `artwork/` and a bilingual splash screen with theme tokens in `desktop/src/splash/`.

### Localization & Desktop Enhancements

- **Bilingual UI & desktop shell**: `desktop/src/zh-override.mjs`, `zh-desktop.mjs`, `zh-ui.mjs`, `zh-session.mjs`, and `runtime/` add Simplified Chinese priority with full English switching, localized menus and tray controls, background-running alerts, persistent zoom (`stateDir/ui-zoom.json`), sleep prevention, and Markdown conversation export.
- The terminal and all model commands require PowerShell 7. Users can approve installation with WinGet. Global instructions prohibit falling back to Windows PowerShell 5.1 or cmd. Dedicated POSIX compute jobs still use Git Bash.
- **Non-destructive project deletion**: `desktop/src/zh-project-delete.mjs` and `runtime/project-delete.js` remove only in-app project/session records behind an explicit two-step confirmation, leaving project folders and files untouched on disk.
- **Bilingual file reveal & protection**: `desktop/src/zh-files.mjs` and `runtime/file-reveal/` provide workspace/scratch file reveal, default-app opening, path copying, and project-folder opening while protecting sensitive profile and system directories.
- **Opt-in voice dictation**: `desktop/src/zh-voice.mjs`, `bridge/voice-preload.cjs`, `runtime/voice-input.js`, and `center/voice.*` default to off (`port: 0`), store API keys encrypted with Electron `safeStorage` (`profile/voice-key.bin`), verify `/v1/models` (`codex/codex-transcribe`) before microphone capture, and insert transcribed text into the composer only.

### Local Settings Center & Optional Extensions

- **Settings center shell**: `desktop/src/center/` (`index.html`, `app.js`, `base.css`, `window.mjs`, `preload.cjs`) delivers a sandboxed, inline-script-free CSP window with first-run onboarding, desktop settings, language switching, undo, and restart prompts.
- **Model-Coop collaboration (opt-in)**: `desktop/src/center/coop*.js`, `coop.css`, `desktop/src/draft-policy.mjs` (`Ctrl+Shift+K` draft helper), and `desktop/src/coop/` add global and per-project policies, presets, parallel/task caps, optional USD soft budget reminders, backup models, sanitized JSON import/export with model remapping, stall watchdog alerts, and subagent roster state (`stateDir/agents.json`, `events.jsonl`, `zh-agents.mjs`).
- **Models & reasoning configuration**: `desktop/src/center/models.*` manage connected providers, reasoning efforts, atomic `profile/models.json` caching, and explicit user-triggered `chat` / `tools` / `vision` checks with zero automatic paid calls.
- **Research environment helper**: `desktop/src/center/tools*.*` detect Windows tools (`Python`, `Git`, `PowerShell 7`, `Pandoc`, `Poppler`, `R`, `MiKTeX`, `TeX Live`, `Zotero`, `Better BibTeX`), prepare confirmation-gated isolated venv / project `.venv` install plans, and export isolated `PATH`, `VIRTUAL_ENV`, and `R_LIBS` to the sidecar.
- Six public skills cover needs interviews, request restatement, evidence maps, critical review, collaboration handoffs and experiment planning. Import and manage skills, then use `@` to include them alongside instructions in a single message.
- **Update metadata check**: `desktop/src/center/updates.mjs` and `updates.js` support opt-in GitHub latest-release metadata checks with `owner` and `repo` left unconfigured by default and no automatic Windows installer downloads.

### Documentation & Offline Synthetic Example

- **Bilingual guides**: Added [docs/zh-CN/guide.md](docs/zh-CN/guide.md), [docs/en/guide.md](docs/en/guide.md), [docs/zh-CN/environment.md](docs/zh-CN/environment.md), [docs/en/environment.md](docs/en/environment.md), and bilingual welcome screenshots/GIFs under `docs/images/`.
- **Synthetic offline walkthrough**: Added `examples/seedling-trial/` ([zh-CN](examples/seedling-trial/README.zh-CN.md) / [en](examples/seedling-trial/README.en.md)) with synthetic trial CSV data, protocol, mock paper excerpt, and a Python standard-library `scripts/analyze.py` verifier.
