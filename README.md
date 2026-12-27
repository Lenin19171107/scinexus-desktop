> **SciNexus v0.8.0-rc.1** · [下载 Windows 11 x64 安装包 · 预发布，未签名](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.8.0-rc.1/SciNexus-0.8.0-rc.1-Windows-x64.exe) · [工作台指南](docs/zh-CN/workbench.md)
>
> 科研工作台：按 Ctrl+Shift+J 进入项目续接、数值核对、文献与报告。 此标签按留存应用归档还原源码。下方为此前稳定版介绍。

<img src="artwork/exports/scinexus-256.png" width="72" alt="SciNexus · 科研枢纽图标（星航·暮蓝 Starways Twilight）">

# SciNexus · 科研枢纽

**科研智能体工作台（Research Agent Workspace） · 连接模型、工具与研究**

**让每一位科研人都无门槛地使用上科研 Agent！**

把你常用的模型接到同一个科研工作台，从一句研究想法开始，整理证据、比较方案，留下能复查的研究记录。

**[下载 Windows 安装包（v0.4.1）](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe)** · **[最新发布页](https://github.com/Lenin19171107/scinexus-desktop/releases/latest)** · **[喜鹊插件仓库](https://github.com/Lenin19171107/magpie-agent-scinexus)** · **[使用教程](docs/zh-CN/guide.md)** · [English](README.en.md)

[科研环境指南](docs/zh-CN/environment.md) · [隐私与费用](docs/zh-CN/privacy.md) · [更新日志](CHANGELOG.md) · [构建说明](desktop/README.md) · [商标与声明](TRADEMARKS.md)

![SciNexus · 科研枢纽封面](artwork/scinexus-cover.svg)

> **v0.4.1 图标更新（星航·暮蓝 / Starways Twilight）**：主程序与配套喜鹊插件（`v0.2.1`）已换用新设计图标——深空靛蓝底色、中央月白四芒导航星与三条汇向中央的星际航道，连接模型、研究与工具；此前 `v0.4.0` 的 N 形标志保留于对应历史标签。
>
> 基于 Synthetic Sciences 的 [OpenScience 2.0.156](https://github.com/synthetic-sciences/openscience/tree/v2.0.156) 独立维护的 Windows 11 x64 社区衍生版，非上游官方产品（详见 [商标与来源声明](TRADEMARKS.md)），与同名开源项目无关联。`SciNexus-0.4.1-Windows-x64.exe` 暂未签名，Windows 可能提示未知发布者，运行前请核对发布页来源。

## 一分钟看懂能做什么 · 示例优先

![SciNexus 新手教程与本地示例（合成数据截图）](docs/images/welcome-zh.png)

1. **不接 API 密钥也能先看真实流程**：按 `Ctrl+,` 打开内置 **科研示例**（4 个虚构片段，展示一行重复数据如何影响萌发率统计；[查看示例](docs/images/examples-zh.png)）与 10 节 **离线入门** 短课（[预览第一课](docs/images/guide-zh.png)），或点 **向 AI 许愿** 生成纯文字首轮提问（不触发工具）。源码还附带只用 Python 标准库的 [虚构幼苗试验](examples/seedling-trial/README.zh-CN.md)，离线执行 `python scripts/analyze.py --output results` 即可复算。
2. **把结论与文件状态落成可复查记录**：在 **研究记录**（[查看研究记录](docs/images/research-zh.png)）按项目记录目标、结论、方法与局限并关联证据文件，对比文件大小与修改时间，一键导出 Markdown 交接文档（仅检查文件状态，不替代实验验证）。
3. **安装桌面端并接入自己的模型**：下载运行 [`SciNexus-0.4.1-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe)（[最新发布页](https://github.com/Lenin19171107/scinexus-desktop/releases/latest)）或按 [构建说明](desktop/README.md) 从源码构建。在 **模型与推理** 填入任意 OpenAI 兼容地址与密钥，或在工作区使用受支持的订阅与本地模型，无需上游账号；项目选择器只展示已接入且可见的模型。从 `OpenScience Enhanced` `0.1.x–0.3.0` 或早期 `SciNexus` 版本原地升级自动沿用原安装路径与 `%APPDATA%\OpenScience Enhanced` 中的项目、对话和配置。

## 喜鹊 Agent 插件接入（v0.2.1）

不使用喜鹊也能直接运行 SciNexus。如你已有 [喜鹊（Magpie）](https://usemagpie.ai)（维护者仅基于个人使用体验推荐，与喜鹊无商业或从属关系），可通过配套插件 [`Lenin19171107/magpie-agent-scinexus`](https://github.com/Lenin19171107/magpie-agent-scinexus)（`v0.2.1`）把已授权模型同步到本地工作台：

1. **先卸载旧版插件（如曾安装 `0.1.0`）**：先在喜鹊 **Agent** 页关闭 `OpenScience-增强版` 并断开，再到 **插件** 页移除旧版，避免共用标识冲突。
2. **通过喜鹊入口或安装包添加**：打开喜鹊社区插件入口 [`https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus`](https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus)（由 GitHub `magpie-plugin` topic 同步的非官方插件，非喜鹊官方背书），或下载 [`magpie-agent-scinexus-0.2.1.zip`](https://github.com/Lenin19171107/magpie-agent-scinexus/releases/download/v0.2.1/magpie-agent-scinexus-0.2.1.zip) 解压后在喜鹊 **插件 → 添加插件** 选择含 `package.json` 的目录（CLI 示例：`magpie plugin add "D:\Plugins\magpie-agent-scinexus"`）。
3. **开启并核对**：正常启动一次 SciNexus 后，在喜鹊 **Agent** 页开启 **`SciNexus · 科研枢纽`**（Agent ID `openscience-enhanced`）并选择模型，确认喜鹊 **插件 → 已安装** 与 **Agent → 本机** 两处均出现该条目（仅插件已安装不算接入成功）。

- 仅将回环网关地址、专属密钥与授权模型目录写入 `~/.config/openscience-enhanced/magpie.json`（内部提供商 ID `ose-magpie`），`--user-data-dir` 隔离启动不读取；默认模型仅作用于新对话，关闭开关不删手工模型与校准，喜鹊 `0.1.7582` 将所选推理档保存在网关侧，资源库同步默认关闭。

## 上游基线与 SciNexus 原创增量

| 能力维度 | 来自上游 OpenScience 2.0.156 | SciNexus 原创与增强增量 |
| --- | --- | --- |
| 桌面与安装体验 | 核心多轮研究对话、内置工具调用与安全审批/沙箱框架 | 原创「星航·暮蓝（Starways Twilight）」图标体系、深色单窗口安装与双语启动页、简体中文优先与英文切换、托盘驻留、缩放记忆、非破坏性项目删除与受保护路径拦截 |
| 无门槛入门与复查 | 直接进入工作区对话与文件读写 | 10 节离线入门、纯教学禁工具防触发、`向 AI 许愿`模板、4 个虚构科研示例、离线幼苗复算案例、研究记录与文件元数据重查 |
| 模型、隐私与隔离 | 上游账号体系与可选 Ace 托管服务 | 默认 BYOK（隐藏 Ace）、默认过滤 324 项环境变量密钥、通用 OpenAI 兼容接入、逐模型窗口校准、上下文用量指示、喜鹊 `v0.2.1` 联动 |
| 工具、终端与协作 | 原生子体与科研计算任务框架 | PowerShell 7 统一终端（不退回 PS 5.1/cmd）、10+ Windows 科研工具检测与确认制 `.venv`/`r-library`、可选 Model-Coop `0.16.0`（含 `Ctrl+Shift+K` 与受管子体控制）及语音听写 |

- **可选外部服务边界**：用户自选的云端/本地模型 API、服务商订阅、兼容语音转写服务、PyPI/PyTorch/CRAN 软件源，以及高级选项中手动开启后的原作者 [Ace 托管服务](https://openscience.sh/docs/#/openscience/models) 均属独立外部服务，按各自条款运行和计费。

<details>
<summary>预览多智能体协作与科研工具（合成数据演示）</summary>

以下动图使用合成数据展示本地配置界面，不含真实账号、项目或实际安装记录。

![协作设置](docs/images/coop-zh.gif)
![科研工具](docs/images/tools-zh.gif)

</details>

## 免费范围、兼容与验证边界

- **免费范围**：SciNexus 桌面端、全部离线课程、虚构示例、研究记录、科研环境检测与配套喜鹊插件均基于 `Apache-2.0` 免费开源，无订阅费、无加价抽成、无遥测数据上传；对话所接第三方模型、订阅（不一定含 API 额度）、语音转写及手动开启后的 Ace 各自独立计费。
- **升级与兼容性**：新装产品名与目录叶名为 `SciNexus`，同时保留 `appId`（`org.openscienceenhanced.desktop`）、原 npm 包名 `openscience-enhanced`、数据根目录 `%APPDATA%\OpenScience Enhanced`、喜鹊配置 `~/.config/openscience-enhanced/magpie.json`（`ose-magpie`）及上游 `openscience.exe` 命令名；从旧版升级保留数据，卸载不删用户数据，不设开机自启。
- **未签名与验证范围**：`SciNexus-0.4.1-Windows-x64.exe` 暂未进行代码签名（Windows SmartScreen 可能提示未知发布者）。`v0.4.1` 仅变更「星航·暮蓝（Starways Twilight）」图标及配套版本文件，沿用 `0.4.0` / `0.4.0-rc.1` 基线的独立构建、离屏启动与图文预览、插件单元测试（`node --test`）及喜鹊 `0.1.7582` CLI 隔离验证；真实桌面交互安装、旧版原地升级及真实付费模型端到端运行需结合本机环境核验。
- **命令与隐私提示**：若缺少沙箱后端导致命令被拒，请检查工作区隔离与审批设置（专用 POSIX 作业另需 Git Bash）；更新检查默认未配置仓库且不自动下载安装包；若主动开启上游账号并登录，使用未发表材料前请在 **自定义 → 操作权限 → 数据与隐私** 检查“共享对话轨迹”（上游登录后默认开启）。

## 文档、版本与贡献

[构建说明](desktop/README.md) · [使用教程](docs/zh-CN/guide.md) · [科研环境指南](docs/zh-CN/environment.md) · [隐私与费用](docs/zh-CN/privacy.md) · [更新日志](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md) · [安全说明](SECURITY.md) · [Apache 2.0](LICENSE) · [上游及第三方声明](NOTICE) · [商标与知识产权声明](TRADEMARKS.md)

请勿在问题反馈、截图或示例中包含 API 密钥、真实科研数据或未发表手稿。
