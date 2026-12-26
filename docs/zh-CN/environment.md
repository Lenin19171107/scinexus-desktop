# Windows 安装准备小册子

> 适用对象：使用 **SciNexus · 科研枢纽**（科研智能体工作台，原 `OpenScience 科研增强版`；`2026-12-26` 正式版 **`v0.4.1`**，未签名，[下载安装包](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe)）的普通科研用户，Windows 11 x64。基于 Synthetic Sciences 的 OpenScience 2.0.156 独立维护的 Windows 社区衍生版，非上游官方产品。<br>
> 本文是安装前的准备与核对指南，不自动下载或安装任何软件。所有外链均来自官方站点，已于 2026-12-20 核对。

相关阅读：[上手教程](guide.md) · [数据与隐私说明](privacy.md) · [商标与声明](../../TRADEMARKS.md) · [English](../en/environment.md)

这份小册子的原则是：**软件按需装，先确认，再安装；能跳过就不装。** 查文献、写提纲、做简单统计并不需要把 Python、R、Office、LaTeX、Docker 和 GPU 工具链一次装满。真正需要哪一项，再由具体任务、项目文件或错误信息决定。

## 1. 三十秒判断：这次要不要装

安装前先回答四个问题：

1. 当前软件、已有环境或浏览器内工具能否直接完成这项任务？
2. 是某个文件格式、插件、项目说明或可复现流程**明确要求**，还是只是看起来“以后可能用得上”？
3. 有没有更轻的选择，例如软件提供的 Python/R 初始环境、课题组已授权的软件、学校集群或云端计算？
4. 是否已经确认来源、版本、许可证、费用、管理员权限、磁盘占用和卸载办法？

只要第 2 或第 4 项不清楚，就先不装，把缺口告诉科研枢纽（SciNexus）或课题组管理员。

| 你要做的事 | 默认先用什么 | 什么时候才装本机软件 | 什么时候可以跳过 |
| --- | --- | --- | --- |
| 查文献、读 PDF、做笔记、写 Markdown | 科研枢纽（SciNexus）与所选模型；内置阅读/浏览器能力 | 需要离线文献库、Word 审阅或插件时，才考虑 Zotero、Word 等 | 不需要本机 Python、R、LaTeX、Docker 或 GPU |
| 数据清洗、统计、画图 | 经确认后启用软件内的 Python/R 初始环境，并先检查“就绪”状态 | 项目已有 `.venv`、`renv.lock`、conda 环境或明确要求独立解释器时 | 一般不需要另装系统 Python/R、Anaconda 或 GPU 组件 |
| 运行项目代码、终端和本地计算作业 | 科研枢纽终端/命令用 PowerShell 7（`pwsh`）；专用本地计算作业另需 Git for Windows（Git Bash）；编辑代码可选 VS Code | 项目 `README` 明确要求 Node.js、Playwright 或其他运行时；或任务确实需要编译本地扩展 | 只做普通对话时可以先跳过两者；命令任务在 PowerShell 7 就绪前应停下，不能改用旧版 Windows PowerShell 或 CMD |
| 写 Word 文档、论文、报告或幻灯片 | Markdown、软件内可编辑文本或已有办公软件 | 要交付可编辑 `.docx`、复杂修订或机构模板时，装已授权的 Microsoft 365/Word 或经兼容性检查后安装的 LibreOffice | 最终只要 Markdown、纯文本或已有 PDF 时 |
| 按期刊模板编译 LaTeX | 先确认工作区能否本地构建；否则保存源码并交由已授权的编译环境 | 任务明确要求本机编译时，才装 MiKTeX **或** TeX Live，并确认 `pdflatex` 与 `latexmk` | 不需要 GPU；不编译就不装 |
| 处理扫描版 PDF | 先取少量页面测试文本提取 | 只有缺少文本层、必须 OCR 时才考虑 Tesseract 或 OCRmyPDF | 普通可搜索 PDF 不需要 OCR |
| 机器学习、深度学习或本地模型 | 先用 CPU 小样本、云端模型或已连接的远程计算 | 明确要本机 GPU 训练/推理时，才核对 NVIDIA 驱动、显存、CUDA 兼容性；TensorFlow 2.11 起原生 Windows GPU 需改走 WSL2 或官方其他路径 | 用云端模型或远程 GPU 时，不需要本机 GPU 工具链 |
| Docker 容器、Linux 专用流程 | 先问能否用已连接的 SSH/Linux 主机或机构集群 | 流程确实依赖 Docker 镜像或 WSL2 本地环境时，才装 Docker Desktop 并启用 WSL2 | 普通 Python/R 分析、排版、查文献都不需要 Docker |
| 显微图像、GIS、结构可视化等专业软件 | 软件内查看器或脚本能完成时先用它 | 课题协议要求特定 GUI、插件或仪器导出格式时，才装 Fiji、QGIS、ChimeraX 等；商业软件先走单位授权渠道 | 不靠“先装上备用”来替代明确的科研需求 |

## 2. 软件地图：按类别找官方入口

下面只列常见入口，不是推荐清单。**一次只装任务真正需要的一项**，并在安装前完成第 3 节的确认。

**先分清两个 Shell，它们不能互相替代：**

- **PowerShell 7（`pwsh`）** 是科研枢纽（SciNexus）内置终端与命令任务使用的 Shell。缺失时，新手教程或科研工具页会提示；你可以先选择“暂不处理”并继续普通对话，但命令任务会停下等待安装，应用**不会回退到旧版 Windows PowerShell 5.1 或 `cmd.exe`**。可自行从微软官方说明安装，也可点击提示条中的“安装 PowerShell 7”或使用菜单“科研枢纽 → PowerShell 7…”（English UI: “SciNexus → PowerShell 7…”；以当前构建菜单品牌名为准）在确认后协助安装。
- **Git Bash** 来自 Git for Windows，是上游专用 POSIX 科研计算作业单独要求的 Shell。PowerShell 7 的协助安装不包含、也不替代 Git Bash；即使 `pwsh` 已就绪，这类作业仍需要 Git Bash，且不能用 PowerShell 或 CMD 执行其生成的 POSIX 脚本。

### 2.1 通用运行环境与开发工具

| 软件 | 何时需要 | 官方入口与核对点 |
| --- | --- | --- |
| PowerShell 7 | 科研枢纽内置终端和命令任务需要 PowerShell 7.x（`pwsh`）；缺失时先按软件提示处理 | [Microsoft 官方安装说明](https://learn.microsoft.com/zh-cn/powershell/scripting/install/install-powershell-on-windows) · 可让应用协助安装，或按官方说明手动安装；完成后在新手教程或科研工具页选择“重新检测”，并按提示点击“立即重启”或手动重启科研枢纽 · 新终端运行 `pwsh --version`；**不要用旧版 Windows PowerShell 5.1 或 `cmd.exe` 回退** |
| Git for Windows（提供 Git Bash） | 上游专用 POSIX 科研计算作业仍需要 Git Bash；也需要 Git 版本控制时安装。PowerShell 7 协助安装不代替它 | [官方下载](https://git-scm.com/downloads/win) · [官方安装说明](https://git-scm.com/book/en/v2/Getting-Started-Installing-Git) · 在 Git Bash 中运行 `git --version`；不能以 PowerShell 7、Windows PowerShell 或 `cmd.exe` 替代 Git Bash |
| Python（独立安装） | 项目明确要系统/独立解释器，且软件内初始环境不适用 | [Windows 官方下载](https://www.python.org/downloads/windows/) · [官方 Windows 使用指南](https://docs.python.org/3/using/windows.html) · [venv 文档](https://docs.python.org/3/library/venv.html) · 核对 `python --version` 与 `sys.executable` |
| uv（可选） | 项目要用它管理 Python 环境或依赖清单，且用户同意 | [官方文档](https://docs.astral.sh/uv/) · 核对 `uv --version`；它不是桌面版运行的必要组件 |
| R（独立安装） | 项目需要独立 R、特定版本或不属于软件初始环境的包 | [CRAN Windows 官方下载](https://cran.r-project.org/bin/windows/base/) · [renv 项目环境文档](https://rstudio.github.io/renv/) · 核对 `Rscript --version` 与 `R.home()` |
| Visual Studio Code（可选） | 需要图形代码编辑器、调试器或扩展时 | [官方下载](https://code.visualstudio.com/download) · [Windows 安装文档](https://code.visualstudio.com/docs/setup/windows) · 在“关于”中核对版本 |
| Node.js / Playwright（可选） | 只有项目 `README` 明确要求 JavaScript/TypeScript 运行时、前端测试或浏览器自动化时 | [Node.js 官方下载](https://nodejs.org/en/download) · [Playwright 官方安装文档](https://playwright.dev/docs/intro) · 分别在项目环境中核对 `node --version`、`npm --version` 和项目测试命令；科研枢纽（SciNexus）桌面版日常运行不需要另装 Node.js、Bun 或 Electron |

**别把“独立安装 Python/R”当作默认步骤。** 软件提供的初始环境与系统解释器是两套东西；前者足够时不要重复安装 Anaconda、Miniconda、Python.org 安装包和 R 的多个副本。

### 2.2 文档、文献与排版

| 软件 | 何时需要 | 官方入口与核对点 |
| --- | --- | --- |
| Microsoft 365 / Word | 机构或你已有许可证，且任务必须用 Word 修订、复杂排版或 `.docx` 交付 | [Microsoft 官方下载与安装说明](https://support.microsoft.com/en-us/office/lifecycle/officeinstall/download-install-or-reinstall-microsoft-365-or-office-2024-on-a-pc-or-mac) · 从 Microsoft 账户或单位授权门户安装 · 在“文件 → 账户”核对许可状态 |
| LibreOffice（可选） | 没有 Microsoft 授权，或任务只需基本文字处理、表格和演示，且能接受兼容性检查 | [官方下载](https://www.libreoffice.org/download/) · 用“帮助 → 关于”核对版本；复杂 Word 模板和公式务必逐页检查版式 |
| MiKTeX **或** TeX Live | 任务明确要求本机 LaTeX 编译，并确认需要的编译器 `pdflatex` 和构建工具 `latexmk` 可用 | [MiKTeX 官方下载](https://miktex.org/download) · [MiKTeX 文档](https://docs.miktex.org/) · [TeX Live 官方网络安装](https://tug.org/texlive/acquire-netinstall.html) · [CTAN: latexmk](https://ctan.org/pkg/latexmk) · 两者选一个，不叠加安装 |
| Zotero（可选） | 需要桌面文献库、离线整理、引文插件或与 Word/LibreOffice 协作时 | [官方下载](https://www.zotero.org/download/) · [系统要求](https://www.zotero.org/support/system_requirements) · [云存储套餐与价格](https://www.zotero.org/storage) · 在“关于”中核对版本 |
| Tesseract / OCRmyPDF | 文档确实没有文本层，且小样本测试证明需要 OCR 时才安装 | [Tesseract 官方手册](https://tesseract-ocr.github.io/tessdoc/) · [OCRmyPDF 官方文档](https://ocrmypdf.readthedocs.io/en/latest/) · 核对 `tesseract --version` 或 `ocrmypdf --version`，并人工抽查识别结果 |

LaTeX 是否能在软件内直接构建，要以当前机器显示的能力为准。若 Windows 上无法验证本机构建，不要承诺已生成 PDF；保留 `.tex` 源码、图片和参考文献，再交给你有权使用的本地工具或机构编译环境。

### 2.3 系统依赖、容器与本地 GPU

| 组件 | 何时需要 | 官方入口与核对点 |
| --- | --- | --- |
| Docker Desktop + WSL2 | 只有流程明确使用 Docker 容器，或必须在 Windows 上运行 Linux 专用依赖时才考虑 | [Docker Desktop Windows 安装与要求](https://docs.docker.com/desktop/setup/install/windows-install/) · [WSL 官方安装指南](https://learn.microsoft.com/en-us/windows/wsl/install) · 核对 `docker version`、`wsl --version`；启用虚拟化、管理员权限和重启前先取得确认，许可证与费用见第 7 节 |
| Microsoft C++ Build Tools | 某个 Python/R 包或项目官方文档明确要求 MSVC 编译器时才安装 | [官方 Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) · 只勾选官方要求的最小工作负载，不要顺手装整套 Visual Studio |
| NVIDIA 显卡驱动 | 本机确有兼容的 NVIDIA GPU，且任务明确要求本地 GPU 加速时 | [NVIDIA 官方驱动](https://www.nvidia.com/en-us/drivers/) · 安装后在新的终端运行 `nvidia-smi`；不要从第三方驱动站下载 |
| CUDA Toolkit | 编译自定义 CUDA、使用需要 Toolkit 的专业软件，或官方安装说明明确要求时 | [CUDA Toolkit](https://developer.nvidia.com/cuda-downloads) · [CUDA 兼容性说明](https://docs.nvidia.com/deploy/cuda-compatibility/latest/) · [Windows 安装指南](https://docs.nvidia.com/cuda/cuda-installation-guide-microsoft-windows/index.html) · 只装驱动通常不够执行 GPU 计算，但也不是所有 GPU 任务都要完整 Toolkit |
| WSL2 中的 NVIDIA GPU | 官方要求或明确选择在 WSL2 内运行 Linux GPU 工作流时 | [NVIDIA CUDA on WSL 指南](https://docs.nvidia.com/cuda/wsl-user-guide/index.html) · 先 Windows 驱动、再 WSL2、再 Linux 侧环境，逐层核对，不把 Windows 与 WSL 的解释器混用 |
| AMD HIP / ROCm（仅匹配硬件时） | 使用官方支持列表中的 AMD GPU，且任务明确依赖其官方 Windows 支持路径 | [AMD HIP SDK for Windows 官方文档](https://rocm.docs.amd.com/projects/install-on-windows/en/latest/) · 先查显卡与框架兼容性；不要为 AMD 机器安装 NVIDIA CUDA |
| Ollama / LM Studio（可选） | 明确需要在本机下载并运行大模型权重时 | [Ollama Windows 文档](https://docs.ollama.com/windows) · [LM Studio 官方下载](https://lmstudio.ai/download) · 核对内存/显存、磁盘、模型许可证和本地服务器是否可被软件发现；不需要本机模型时跳过 |

框架安装不要凭旧教程“先装 CUDA”。以官方选择器和兼容表为准：[PyTorch 官方本地安装选择器](https://pytorch.org/get-started/locally/)、[TensorFlow 官方 GPU 安装说明](https://www.tensorflow.org/install/pip)。TensorFlow 官方明确说明：**2.10 是最后一个支持原生 Windows GPU 的版本；从 2.11 起需要 WSL2，或使用 CPU 构建/官方列出的其他路径。** 因此不能向普通用户承诺“装完 CUDA 就能在 Windows 原生跑 TensorFlow GPU”。

### 2.4 专业 GUI 示例

[Fiji](https://imagej.net/software/fiji/downloads)（图像处理）、[QGIS](https://qgis.org/download/)（地理信息）、[ChimeraX](https://www.cgl.ucsf.edu/chimerax/download.html)（分子结构）等，只有在课题协议、仪器格式或插件确实要求时才安装。仪器厂商软件、MATLAB、SPSS、GraphPad Prism、Origin 等商业软件应通过单位授权门户或厂商渠道获取，不从网盘、论坛或“破解版”站点下载。

## 3. 用户确认后再安装

无论是下载一个 Windows 安装包，还是在软件里创建 Python/R 初始环境、安装项目依赖，都应先让用户看清以下内容：

```text
拟安装：
任务与必要性：
官方来源与版本：
许可证、费用及是否需要机构授权：
会改动的范围（软件目录、PATH、驱动、虚拟化、是否重启）：
预计磁盘/网络占用与耗时：
不安装时的替代方案，以及如何卸载或恢复：
```

确认规则：

- **未确认，只做只读检查、方案比较和准备步骤**，不运行安装器、不批准包安装。
- **PowerShell 7 协助安装。** 菜单“科研枢纽 → PowerShell 7…”（“SciNexus → PowerShell 7…”；以当前构建菜单品牌名为准）弹出原生确认（“同意并安装”）后，只从 WinGet 官方源安装 `Microsoft.PowerShell` 稳定版；安装位置由微软安装程序管理，不能承诺一定免管理员或总在某个固定路径。缺少 WinGet 时不会改走旧 Shell，而是提供上面的微软官方说明供手动安装。安装完成后，菜单流程会自动再次检测，也可回到新手教程或科研工具页点击“重新检测”并按提示重启科研枢纽；未就绪时选择“暂不处理”仍可继续普通对话，但依赖命令的任务应保持暂停。
- 软件内弹出环境变更或软件包安装确认时，先看包名、来源、作用环境和“是否重启内核”。安装可能重启分析环境并清空当前内存变量，先保存结果和脚本。
- 项目缺包时，先问“装什么、为什么、装到哪个环境、会影响谁”。不要把包装进系统 Python、管理员 PowerShell 或所有本地工具共用的初始环境。
- 不要为了省一步而开启“完全放开”模式或关闭安全防护。确实需要管理员权限、驱动、WSL、虚拟化或重启时，单独停下来向用户说明。
- 一次只装一个小项，用小样本或官方自检验证成功，再决定是否继续。

## 4. 手动下载与验证

1. **只从官方入口进入。** 手动输入或使用已收藏的厂商官方域名，不点击搜索结果广告、网盘转载或“绿色版”。先确认产品名、64 位 Windows 版本、发布者与支持的系统。
2. **检查文件来源和签名。** 对 `.exe`/`.msi` 安装包，可右键“属性 → 数字签名”，确认签名者和官方厂商一致。若 Windows Defender SmartScreen 或杀毒软件拦截，[不要关闭安全防护](https://learn.microsoft.com/en-us/windows/security/operating-system-security/virus-and-threat-protection/microsoft-defender-smartscreen/)；先停下核对来源和发布者。
3. **有官方校验值时再比对。** 若官网公布 SHA-256，可在 PowerShell 运行：

   ```powershell
   Get-FileHash -Algorithm SHA256 -LiteralPath "$env:USERPROFILE\Downloads\installer.exe"
   ```

   将最后的文件名换成实际安装包；结果必须与官方公布值一致。参考 [Get-FileHash 官方文档](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/get-filehash)。官网没有公布校验值时，不要自行编造或从第三方博客抄一个值。
4. **按官方说明安装。** 普通用户能完成时优先选择用户级安装；只有安装器、驱动或 WSL/容器确实需要时才给管理员权限。不要同时安装两个同类工具，例如 MiKTeX 与 TeX Live、Anaconda 与多个独立 Python。
5. **重新打开终端再验证。** “已安装”不等于“当前环境可用”；新开 PowerShell 7（`pwsh`）/Windows Terminal 会话，只运行已装软件的检查命令。未安装独立 Python 时跳过它的检查：新版 Python 安装管理器可能在首次启动 `python` 时自动下载运行时。

   ```powershell
   pwsh --version
   git --version
   python --version
   python -c "import sys; print(sys.executable)"
   py list
   Rscript --version
   Rscript -e "cat(R.home(), '\n')"
   uv --version
   node --version
   npm --version
   pdflatex --version
   latexmk -v
   tesseract --version
   ocrmypdf --version
   docker version
   wsl --version
   nvidia-smi
   ```

   某条命令报“找不到”只说明它不在当前 PATH，或尚未安装；不要为了消除报错而批量补装。对 `python` 与 `Rscript`，尤其要核对输出的解释器路径是否是你以为的那个。
6. **留下记录。** 在项目说明或实验室软件台账中记下版本、官方来源、安装日期、许可证/到期日和用途。升级驱动、WSL、Docker 或大型环境前先保存工作，并确认可以恢复。

## 5. GPU、系统依赖与本地/云端的区别

先把三个选择分开：**模型在哪里运行、计算在哪里运行、代码使用哪个环境。** 使用在线模型不要求本机有 GPU；购买某个模型服务也不包含无限云端计算；切换聊天模型不会自动停止远程作业。

| 方案 | 典型用途 | 需要准备什么 | 边界与成本 |
| --- | --- | --- | --- |
| 本机 CPU + 软件初始环境 | 日常读文献、写代码、小规模统计与画图、先跑基线 | Windows 11 x64、软件、足够内存和磁盘；科研枢纽终端/命令需 PowerShell 7，Windows 本地计算作业另需 Git Bash | 受本机内存、CPU、磁盘限制；简单任务不必上 GPU |
| 本机 NVIDIA GPU | 明确要求本机训练/推理、CUDA 加速或大型本地模型 | 兼容 NVIDIA 显卡、官方驱动、足够显存；按官方兼容表选择框架与 CUDA 版本 | 驱动/框架/显存不匹配是常见失败原因；电脑运行时耗电、占资源 |
| WSL2 或 Docker | Linux 专用包、容器化流程、或官方指定的 TensorFlow GPU 路径 | 虚拟化、WSL2/Docker Desktop、Linux 侧依赖；可能需要管理员权限和重启 | 占用较多磁盘和内存；Windows 与 WSL/容器内的环境互不自动可见 |
| 在线模型或托管的科研工具 | 不需要本机 GPU 的模型调用、检索或科研服务 | 网络、模型/服务账户、密钥或登录、数据上传授权 | 数据会发送给服务方；按 token、套餐或调用量计费，须查服务方账单与隐私条款 |
| 云端 GPU / 远程集群（如 Modal、SSH、Slurm/PBS） | 超出本机能力的训练、长时间作业或批量计算 | 用户自己的账户/密钥或主机、连接测试、输入文件、输出回传 | 依赖网络、配额和上传限制；按服务商规则计费；停止聊天不等于取消作业 |

更具体的 GPU 原则：

- 先跑 CPU 基线或小样本，记录时间、内存和失败原因，再决定是否值得用 GPU。不要因为“这是机器学习”就默认先装 CUDA。
- NVIDIA 驱动、CUDA Toolkit、框架自带的 CUDA 运行库不是同一个东西。多数用户先只装驱动，然后按 [PyTorch 官方选择器](https://pytorch.org/get-started/locally/) 或 TensorFlow 官方说明匹配版本；只有确实要编译自定义 CUDA 或专业软件明确要求时，才装完整 Toolkit。
- 使用 Modal 云 GPU 时，本机不需要装 CUDA、Docker 或 GPU 驱动；但需要你确认上传哪些文件、使用哪种 GPU、最长运行时间、预算和输出去向，完成后确认作业已取消或释放保留资源。可参考 [Modal 官方指南](https://modal.com/docs/guide) 与 [价格页](https://modal.com/pricing)。

## 6. 避免混用项目环境

Windows 上最常见的翻车不是“包没装”，而是 `python`、`Rscript` 或 DLL 实际来自另一套安装。请把环境分成清楚的层次：

| 层次 | 用途 | 不要做什么 |
| --- | --- | --- |
| 软件管理的 Python/R 初始环境 | 经确认后提供基础分析能力；本地工具可能共用其中的 Python | 不手工复制文件、不用管理员 `pip install` 往全局塞包、不在多个项目随意升级同一环境 |
| 项目环境（如 `.venv`、uv、conda、`renv`） | 保存一个项目的解释器、依赖和锁定版本，便于复现 | 不把项目 A 的环境复制给不兼容的项目 B；不覆盖项目已有 `.venv` 或 `renv.lock` |
| Windows 系统环境 | 安装 Git、编辑器、Node 等系统工具；可选独立 Python/R | 不把科研包装进系统 Python 的 `site-packages`；不装多个来源不明的同名解释器 |
| WSL2、容器、远程主机 | 隔离 Linux 依赖，或使用外部算力 | 不假设 Windows 路径、包和 GPU 驱动在容器/远程主机里同样可用 |

执行时的硬规则：

1. **项目已有声明，就跟项目走。** 看到 `.venv`、`pyproject.toml`、`requirements.txt`、`renv.lock`、conda 文件或 `Dockerfile`，先读说明并确认目标环境，不要另建第二套依赖管理器、也不要擅自升级。
2. **核对实际解释器。** Windows 上 `python` 可能指向软件管理的默认环境，而 `python3`、`py` 的某个版本或绝对路径可能指向另一个解释器。不要只看命令名字，要看 `sys.executable`、`R.home()` 和包版本。终端里的环境也不必等于科研对话的 Python/R 内核。
3. **一个项目一套核心环境。** 避免在同一终端里反复叠加 conda 激活、全局路径和多个 Python 副本。机器上已有 Anaconda/Miniconda 时，先记录路径与用途，再决定是否使用；不要反复安装、覆盖或直接删除别人的环境。
4. **改环境前先留证据。** 保存脚本、随机种子、依赖版本、输入数据和已审核结果。新增或升级包可能重启内核、清空变量并改变数值结果；需要升级时优先新建环境或在锁文件变更后从头重跑到一致结果。
5. **共享环境只做公共基线。** 软件管理的初始环境可能被多个本地工具共用，随意升级会影响其他工具。项目专用依赖放到项目或经确认的独立环境中。
6. **不靠“完全放开”绕过确认。** 那会同时放宽包安装等常规操作；本册要求的高风险步骤仍应停下来取得明确同意。

## 7. 第三方成本与授权

“开源”或“能下载”不等于对任何单位都免费；价格和条款也会调整。下面金额与规则是 2026-12-20 从官方页面核对到的当时信息，**具体以各自官网为准，并一律以下单前的官方条款和实际账单为准**。

| 项目 | 可能的费用 | 先做什么 |
| --- | --- | --- |
| AI 模型 API、订阅或托管工具 | 按 token、调用量、套餐或机构额度计费；可能与计算费用分开 | 确认所用模型/服务的官方价格页、预算上限和是否可报销；不要用真实付费调用做无目的测试 |
| Modal、其他 GPU 云、超算/集群 | 通常按资源、时长、存储或流量计费；停止聊天不等于停止计费 | 先小样本询价或估算，设置时间和预算上限，确认资源、输入上传和释放策略，作业结束核对账单与残留资源 |
| Microsoft 365 / Word 或商业专业软件 | 通常按席位、订阅或一次性许可证付费；学术优惠因机构而异 | 优先使用学校/公司已授权版本；不要从非授权站点安装，也不要假设“学生一定免费” |
| Docker Desktop | [官方文档](https://docs.docker.com/desktop/setup/install/windows-install/)当前写明：大型企业（超过 250 名员工或年营收超过 1000 万美元）商业使用需付费订阅，政府实体也需付费；小型企业、个人、教育及非商业开源有相应免费范围。详见 [Docker 定价](https://www.docker.com/pricing/)（以官网为准） | 先用远程 Linux 或单位已有容器服务；确需本机安装时，由用户或单位确认许可证 |
| Anaconda 发行版及其服务 | [官方服务条款](https://www.anaconda.com/legal/terms/terms-of-service)对免费使用范围有限制，例如个人非商业、符合条件的学术/非营利机构，或不超过 200 名员工/承包商的营利组织；不是“所有实验室/公司都免费” | 不要因为教程推荐就默认安装；先核对单位资格，或使用软件内环境/项目自带环境 |
| Zotero 云同步 | 桌面文献管理可本地使用；[官方存储页](https://www.zotero.org/storage)当前列出免费 300 MB，2 GB 为 USD 20/年，更高档位另计（以官网为准） | 不需要跨设备同步时只保留本地库并备份；需要同步时先看免费额度与机构方案 |
| 数据、模型权重、云存储与流量 | 数据集或权重可能有单独许可证；云存储、下载和出网可能计费 | 下载前确认许可证、大小和磁盘；处理敏感数据前确认本地/云端边界与上传授权 |

本地计算并非“完全没有成本”：电脑、电费、时间和维护也是资源，但在个人电脑上通常没有第三方按量账单。真正重要的是：不要未经确认产生付费调用、云资源或商业许可证费用。

## 8. 一页收尾

- 只读文献、查资料、写 Markdown：**先不装新软件**。
- 基础数据分析：先确认并使用软件管理的 Python/R 初始环境，**不默认装系统 Python/R**。
- Windows 终端和命令任务：准备 **PowerShell 7（`pwsh`）**；缺失时可先选择“暂不处理”并继续普通对话，但命令任务要停下等待安装，**不回退旧 Shell**。
- Windows 专用本地计算作业：另需 **Git for Windows（Git Bash）**，它不等同于 PowerShell 7。
- Word、LaTeX、OCR、Docker、本地 GPU、专业 GUI：**只有任务明确要求且用户确认后才装**。
- 每装一项：官方来源 → 核对签名/校验值 → 最小权限安装 → 重开终端验证 → 记录版本。
- 每个项目守住自己的环境；把本地、软件初始环境、项目环境、WSL/容器、云端资源分清，不混用解释器，不绕过确认。
