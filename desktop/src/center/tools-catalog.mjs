const MB = 1024 * 1024

export const CATALOG_VERSION = 1
export const PYTHON_MIN_MINOR = 10

export const PYTHON_URL = "https://www.python.org/downloads/windows/"
export const GIT_URL = "https://git-scm.com/downloads/win"
export const PWSH_URL = "https://learn.microsoft.com/powershell/scripting/install/installing-powershell-on-windows"
export const PANDOC_URL = "https://pandoc.org/installing.html"
export const POPPLER_URL = "https://github.com/oschwartz10612/poppler-windows/releases"
export const ZOTERO_URL = "https://www.zotero.org/download/"
export const BBT_URL = "https://retorque.re/zotero-better-bibtex/installation/"
export const MIKTEX_URL = "https://miktex.org/download"
export const TEXLIVE_URL = "https://www.tug.org/texlive/"
export const R_URL = "https://cran.r-project.org/bin/windows/base/"

export const TORCH_VARIANTS = {
  auto: {
    id: "auto",
    label: { zh: "自动选择", en: "Choose automatically" },
    description: {
      zh: "检测到 NVIDIA GPU 与较新驱动时使用 cu128，否则使用 cu126；没有 NVIDIA GPU 时使用 CPU 版。",
      en: "Uses cu128 with a recent NVIDIA driver, otherwise cu126 for NVIDIA GPUs, and CPU when no NVIDIA GPU is detected.",
    },
    indexUrl: "",
    sizeBytes: 0,
  },
  cpu: {
    id: "cpu",
    label: { zh: "CPU 版", en: "CPU build" },
    description: {
      zh: "在 CPU 上运行，不依赖 NVIDIA 驱动，安装体积最小。",
      en: "Runs on the CPU, needs no NVIDIA driver, and has the smallest footprint.",
    },
    indexUrl: "https://download.pytorch.org/whl/cpu",
    sizeBytes: 1600 * MB,
    sizeText: { zh: "约 1.2–2 GB", en: "about 1.2–2 GB" },
  },
  cu126: {
    id: "cu126",
    label: { zh: "CUDA 12.6（cu126）", en: "CUDA 12.6 (cu126)" },
    description: {
      zh: "适合较旧 NVIDIA 驱动的 CUDA 构建；需要受支持的 NVIDIA GPU 与驱动。",
      en: "CUDA build for older NVIDIA drivers; requires a supported NVIDIA GPU and driver.",
    },
    indexUrl: "https://download.pytorch.org/whl/cu126",
    sizeBytes: 7 * 1024 * MB,
    sizeText: { zh: "约 5.5–8 GB", en: "about 5.5–8 GB" },
  },
  cu128: {
    id: "cu128",
    label: { zh: "CUDA 12.8（cu128）", en: "CUDA 12.8 (cu128)" },
    description: {
      zh: "面向较新 NVIDIA 驱动（建议 570 或更高）的 CUDA 构建。",
      en: "CUDA build for recent NVIDIA drivers (version 570 or newer recommended).",
    },
    indexUrl: "https://download.pytorch.org/whl/cu128",
    sizeBytes: 7 * 1024 * MB,
    sizeText: { zh: "约 5.5–8 GB", en: "about 5.5–8 GB" },
  },
}

export const PYTHON_GROUPS = {
  "python-core": {
    id: "python-core",
    title: { zh: "Python 数据分析与绘图", en: "Python data analysis and plotting" },
    packages: ["numpy", "pandas", "scipy", "matplotlib", "seaborn", "openpyxl"],
    sizeBytes: 480 * MB,
    sizeText: { zh: "约 350–600 MB", en: "about 350–600 MB" },
    summary: {
      zh: "数组计算、表格处理、统计检验、出版级绘图与 Excel 读写。",
      en: "Arrays, tables, statistical tests, publication figures, and Excel files.",
    },
  },
  "python-ml": {
    id: "python-ml",
    title: { zh: "Python 机器学习与统计建模", en: "Python machine learning and statistical models" },
    packages: ["scikit-learn", "statsmodels"],
    sizeBytes: 280 * MB,
    sizeText: { zh: "约 200–350 MB", en: "about 200–350 MB" },
    summary: {
      zh: "经典机器学习流程、回归、时间序列与统计诊断。",
      en: "Classical machine learning, regression, time series, and diagnostics.",
    },
  },
  "python-notebook": {
    id: "python-notebook",
    title: { zh: "Jupyter 交互笔记本", en: "Jupyter notebooks" },
    packages: ["jupyterlab", "ipykernel", "nbformat"],
    sizeBytes: 300 * MB,
    sizeText: { zh: "约 200–350 MB", en: "about 200–350 MB" },
    summary: {
      zh: "分步运行实验、保存图表与可复现的分析记录。",
      en: "Run experiments step by step and keep figures and reproducible records.",
    },
  },
  pytorch: {
    id: "pytorch",
    title: { zh: "PyTorch 深度学习", en: "PyTorch deep learning" },
    packages: ["torch", "torchvision", "torchaudio"],
    sizeBytes: 1600 * MB,
    sizeText: { zh: "CPU 约 1.2–2 GB；CUDA 约 5.5–8 GB", en: "CPU 1.2–2 GB; CUDA 5.5–8 GB" },
    summary: {
      zh: "神经网络训练与推理；可选 CPU 或 NVIDIA CUDA 构建。",
      en: "Neural-network training and inference; CPU or NVIDIA CUDA builds.",
    },
  },
  "r-packages": {
    id: "r-packages",
    title: { zh: "R 统计与绘图包", en: "R statistics and plotting packages" },
    packages: ["ggplot2", "dplyr", "readr", "tidyr"],
    sizeBytes: 220 * MB,
    sizeText: { zh: "约 120–250 MB", en: "about 120–250 MB" },
    summary: {
      zh: "用 ggplot2 绘图，用 dplyr/readr/tidyr 整理与分析数据。",
      en: "Plot with ggplot2 and prepare or analyse data with dplyr, readr, and tidyr.",
    },
  },
}

const pythonEnvPaths = ({ defaultVenvPath, projectVenvPath }) => [
  {
    id: "default-venv",
    label: { zh: "默认科研环境（推荐）", en: "Default research environment (recommended)" },
    location: { zh: defaultVenvPath || "{tools}/venv", en: defaultVenvPath || "{tools}/venv" },
    pathKind: "default-venv",
    size: { zh: "随下方软件包累计", en: "Sum of the packages listed below" },
    steps: {
      zh: [
        "优先从已检测到的 Python 3.10+ 创建隔离的 venv；只写入 SciNexus 私有目录。",
        "仅安装所选科研需求中缺失的包，不改动系统 Python。",
        "完成后自动复查，并把该环境的 Python/Scripts 加入 sidecar 的 PATH（重启应用后生效）。",
      ],
      en: [
        "Creates an isolated venv from a detected Python 3.10+ without touching system Python.",
        "Installs only the missing packages for the selected research needs.",
        "Rechecks automatically and adds the environment to the sidecar PATH after restart.",
      ],
    },
  },
  {
    id: "project-venv",
    label: { zh: "当前项目 venv（高级、隔离）", en: "Current project venv (advanced, isolated)" },
    location: { zh: projectVenvPath || "{project}/.venv", en: projectVenvPath || "{project}/.venv" },
    pathKind: "project-venv",
    size: { zh: "随下方软件包累计；每个项目单独占用", en: "Sum of the packages below; stored separately for each project" },
    steps: {
      zh: [
        "需要在 SciNexus 中打开一个项目；包只装进该项目根目录的 .venv。",
        "可在“高级”中让 sidecar 优先使用该项目 venv；切换项目时按需更改。",
        "完成后自动复查项目环境，不改变默认科研环境。",
      ],
      en: [
        "Requires an open project; packages go only into .venv at the project root.",
        "Use Advanced to make the sidecar prefer this project venv; change it when switching projects.",
        "The project environment is rechecked without changing the default environment.",
      ],
    },
  },
]

const pythonPackagePaths = (paths, sizeText) =>
  paths.map((entry) => ({
    ...entry,
    size: { zh: sizeText.zh, en: sizeText.en },
  }))

export const NEEDS = [
  {
    id: "python-data",
    title: { zh: "数据分析与科研绘图", en: "Data analysis and scientific plotting" },
    description: {
      zh: "清洗表格、统计检验、批量绘图并导出可复现结果。",
      en: "Clean tables, run statistical tests, and produce reproducible figures.",
    },
    tools: ["python", "python-core"],
    automated: "python-core",
  },
  {
    id: "python-ml",
    title: { zh: "机器学习与统计建模", en: "Machine learning and statistical modelling" },
    description: {
      zh: "用 scikit-learn 与 statsmodels 做预测建模、回归和时间序列分析。",
      en: "Use scikit-learn and statsmodels for predictive models, regression, and time series.",
    },
    tools: ["python", "python-ml"],
    automated: "python-ml",
  },
  {
    id: "deep-learning",
    title: { zh: "深度学习与 GPU 训练", en: "Deep learning and GPU training" },
    description: {
      zh: "安装 PyTorch 的 CPU 或 NVIDIA CUDA 构建，用于神经网络训练与推理。",
      en: "Install CPU or NVIDIA CUDA PyTorch builds for neural-network training and inference.",
    },
    tools: ["python", "pytorch"],
    automated: "pytorch",
  },
  {
    id: "jupyter",
    title: { zh: "交互笔记本与实验记录", en: "Interactive notebooks and lab records" },
    description: {
      zh: "在 JupyterLab 中分步运行代码、展示图表并保存实验过程。",
      en: "Run code in steps, show figures, and preserve experiments in JupyterLab.",
    },
    tools: ["python", "python-notebook"],
    automated: "python-notebook",
  },
  {
    id: "references",
    title: { zh: "文献管理与批量引用", en: "Reference management and citation keys" },
    description: {
      zh: "用 Zotero 管理文献库，用 Better BibTeX 稳定导出 BibTeX/CSL 引用键。",
      en: "Manage references in Zotero and export stable BibTeX/CSL citation keys with Better BibTeX.",
    },
    tools: ["zotero", "bbt"],
    automated: null,
  },
  {
    id: "writing",
    title: { zh: "论文写作与格式转换", en: "Paper writing and format conversion" },
    description: {
      zh: "用 LaTeX 排版论文，用 Pandoc 在 Markdown、DOCX、PDF 等格式间转换。",
      en: "Typeset with LaTeX and convert between Markdown, DOCX, PDF, and other formats with Pandoc.",
    },
    tools: ["latex", "pandoc"],
    automated: null,
  },
  {
    id: "pdf-tools",
    title: { zh: "PDF 文本提取与页面渲染", en: "PDF text extraction and page rendering" },
    description: {
      zh: "用 Poppler 提取 PDF 文字与元数据，并把页面渲染成图片供检查。",
      en: "Extract PDF text and metadata and render pages to images with Poppler.",
    },
    tools: ["poppler"],
    automated: null,
  },
  {
    id: "statistics-r",
    title: { zh: "R 统计建模与绘图", en: "R statistics and plotting" },
    description: {
      zh: "用 R 与 ggplot2、dplyr、readr、tidyr 完成统计分析和可视化。",
      en: "Use R with ggplot2, dplyr, readr, and tidyr for analysis and visualization.",
    },
    tools: ["r", "r-packages"],
    automated: "r-packages",
  },
  {
    id: "reproducibility",
    title: { zh: "版本管理、终端与复现", en: "Version control, shell, and reproducibility" },
    description: {
      zh: "用 Git 记录代码版本；SciNexus的命令任务必须使用 PowerShell 7.x，未安装时普通对话仍可继续。",
      en: "Track code with Git; command tasks in SciNexus require PowerShell 7.x, while ordinary chat remains available if it is missing.",
    },
    tools: ["git", "pwsh"],
    automated: null,
  },
]

export const TOOLS = [
  {
    id: "python",
    category: "python",
    name: { zh: "Python 3.10+", en: "Python 3.10+" },
    purpose: {
      zh: "运行科研 Python 代码，并作为默认环境或项目 venv 的基础解释器。",
      en: "Runs research Python code and serves as the base interpreter for the default or project venv.",
    },
    impact: {
      zh: "缺少受支持的 Python 时，无法创建 venv，也无法安装任何 Python 科研库或 PyTorch。",
      en: "Without a supported Python, no venv can be created and no Python research library or PyTorch can be installed.",
    },
    automation: "manual",
    size: { zh: "约 120–180 MB", en: "about 120–180 MB" },
    fee: { zh: "免费、开放源代码；仅消耗下载流量", en: "Free and open source; download data only" },
    source: { label: "python.org", url: PYTHON_URL },
    links: [{ label: { zh: "打开 Python 官方下载页", en: "Open official Python downloads" }, url: PYTHON_URL }],
    paths: [
      {
        id: "python-official",
        label: { zh: "Windows 官方安装包", en: "Official Windows installer" },
        location: { zh: "默认安装位置；安装时勾选“Add python.exe to PATH”", en: "Default location; enable “Add python.exe to PATH”" },
        size: { zh: "约 120–180 MB", en: "about 120–180 MB" },
        fee: { zh: "免费", en: "Free" },
        steps: {
          zh: [
            "从 python.org 下载 Windows 官方安装包（Python 3.10 或更高，建议 3.12/3.13）。",
            "运行安装程序，勾选“Add python.exe to PATH”，保留 pip 与 venv 组件。",
            "重新打开终端回到本页点击“重新检测”；检测到后可继续安装科研库。",
          ],
          en: [
            "Download the official Windows installer from python.org (Python 3.10+, 3.12/3.13 recommended).",
            "Run the installer, enable “Add python.exe to PATH”, and keep pip and venv enabled.",
            "Reopen terminals, return here, and choose Rescan; package installation becomes available.",
          ],
        },
      },
    ],
  },
  {
    id: "python-core",
    category: "python",
    name: { zh: "Python 数据分析库", en: "Python data-analysis libraries" },
    purpose: {
      zh: "NumPy、pandas、SciPy、Matplotlib、seaborn 与 openpyxl：科研数据处理和绘图的基础组合。",
      en: "NumPy, pandas, SciPy, Matplotlib, seaborn, and openpyxl for research data work and plotting.",
    },
    impact: {
      zh: "缺少时，数值计算、表格清洗、统计检验、绘图和 Excel 读写会导入失败或无法复现。",
      en: "Without these, numerical work, table cleaning, statistical tests, plotting, and Excel I/O fail or cannot be reproduced.",
    },
    automation: "python-group",
    group: "python-core",
    size: { zh: "约 350–600 MB", en: "about 350–600 MB" },
    fee: { zh: "免费、开放源代码；仅消耗下载流量", en: "Free and open source; download data only" },
    source: { label: "PyPI", url: "https://pypi.org/" },
    links: [{ label: { zh: "PyPI 官方索引", en: "Official PyPI index" }, url: "https://pypi.org/" }],
    packages: PYTHON_GROUPS["python-core"].packages,
    pathMode: "python-env",
  },
  {
    id: "python-ml",
    category: "python",
    name: { zh: "Python 机器学习库", en: "Python machine-learning libraries" },
    purpose: {
      zh: "scikit-learn 与 statsmodels：经典机器学习、回归、分类、时间序列与统计诊断。",
      en: "scikit-learn and statsmodels for classical machine learning, regression, classification, time series, and diagnostics.",
    },
    impact: {
      zh: "缺少时，常用预测模型、交叉验证、统计回归与诊断流程无法运行。",
      en: "Without these, common predictive models, cross-validation, regression, and diagnostics cannot run.",
    },
    automation: "python-group",
    group: "python-ml",
    size: { zh: "约 200–350 MB", en: "about 200–350 MB" },
    fee: { zh: "免费、开放源代码；仅消耗下载流量", en: "Free and open source; download data only" },
    source: { label: "PyPI", url: "https://pypi.org/" },
    links: [{ label: { zh: "PyPI 官方索引", en: "Official PyPI index" }, url: "https://pypi.org/" }],
    packages: PYTHON_GROUPS["python-ml"].packages,
    pathMode: "python-env",
  },
  {
    id: "python-notebook",
    category: "python",
    name: { zh: "JupyterLab 与内核", en: "JupyterLab and kernel" },
    purpose: {
      zh: "JupyterLab、ipykernel 与 nbformat：分步实验、可视化输出和可复现笔记本。",
      en: "JupyterLab, ipykernel, and nbformat for stepwise experiments, visual output, and reproducible notebooks.",
    },
    impact: {
      zh: "缺少时，无法启动 JupyterLab，也不能把所选环境注册为稳定的笔记本内核。",
      en: "Without these, JupyterLab cannot start and the selected environment cannot be registered as a notebook kernel.",
    },
    automation: "python-group",
    group: "python-notebook",
    size: { zh: "约 200–350 MB", en: "about 200–350 MB" },
    fee: { zh: "免费、开放源代码；仅消耗下载流量", en: "Free and open source; download data only" },
    source: { label: "PyPI", url: "https://pypi.org/" },
    links: [{ label: { zh: "PyPI 官方索引", en: "Official PyPI index" }, url: "https://pypi.org/" }],
    packages: PYTHON_GROUPS["python-notebook"].packages,
    pathMode: "python-env",
  },
  {
    id: "pytorch",
    category: "python",
    name: { zh: "PyTorch（CPU / NVIDIA GPU）", en: "PyTorch (CPU / NVIDIA GPU)" },
    purpose: {
      zh: "安装 torch、torchvision、torchaudio，运行深度学习训练、推理与构图。",
      en: "Installs torch, torchvision, and torchaudio for deep-learning training, inference, and model work.",
    },
    impact: {
      zh: "缺少时，神经网络代码会导入失败；装成 CPU 版时 GPU 训练会退回 CPU 或报 CUDA 不可用。",
      en: "Without it, neural-network code cannot import; with a CPU build, GPU training falls back to CPU or reports CUDA unavailable.",
    },
    automation: "pytorch",
    group: "pytorch",
    size: { zh: "CPU 约 1.2–2 GB；CUDA 约 5.5–8 GB", en: "CPU 1.2–2 GB; CUDA 5.5–8 GB" },
    fee: { zh: "免费、开放源代码；仅消耗下载流量", en: "Free and open source; download data only" },
    source: { label: "download.pytorch.org", url: "https://download.pytorch.org/whl/" },
    links: [{ label: { zh: "PyTorch 官方安装选择器", en: "Official PyTorch installer selector" }, url: "https://pytorch.org/get-started/locally/" }],
    packages: PYTHON_GROUPS.pytorch.packages,
    pathMode: "python-env",
  },
  {
    id: "r",
    category: "r",
    name: { zh: "R 解释器", en: "R runtime" },
    purpose: {
      zh: "运行 R 脚本与统计包，是安装和使用 R 科研包的基础。",
      en: "Runs R scripts and statistical packages; required for R libraries.",
    },
    impact: {
      zh: "缺少 R 时，R 脚本、统计建模和 R 科研包都无法运行。",
      en: "Without R, R scripts, statistical modelling, and R packages cannot run.",
    },
    automation: "manual",
    size: { zh: "约 250–350 MB", en: "about 250–350 MB" },
    fee: { zh: "免费、开放源代码；仅消耗下载流量", en: "Free and open source; download data only" },
    source: { label: "CRAN", url: R_URL },
    links: [{ label: { zh: "打开 CRAN Windows 下载页", en: "Open CRAN Windows downloads" }, url: R_URL }],
    paths: [
      {
        id: "r-cran",
        label: { zh: "CRAN 官方 Windows 安装包", en: "Official CRAN Windows installer" },
        location: { zh: "默认安装目录（通常为 C:\\Program Files\\R\\R-x.y.z）", en: "Default location (usually C:\\Program Files\\R\\R-x.y.z)" },
        size: { zh: "约 250–350 MB", en: "about 250–350 MB" },
        fee: { zh: "免费", en: "Free" },
        steps: {
          zh: [
            "从 CRAN 的 Windows 页面下载与系统位数匹配的 R 安装包。",
            "运行安装程序，保留默认组件并完成安装。",
            "重新打开终端回到本页点击“重新检测”；R 包会自动装进 SciNexus 管理的独立 R 库。",
          ],
          en: [
            "Download the matching architecture installer from CRAN's Windows page.",
            "Run the installer with the default components.",
            "Reopen terminals and choose Rescan; R packages are installed into SciNexus's managed R library.",
          ],
        },
      },
    ],
  },
  {
    id: "r-packages",
    category: "r",
    name: { zh: "R 统计与绘图包", en: "R statistics and plotting packages" },
    purpose: {
      zh: "ggplot2、dplyr、readr、tidyr：数据整理、导入与出版级统计图表。",
      en: "ggplot2, dplyr, readr, and tidyr for data preparation, import, and publication-ready charts.",
    },
    impact: {
      zh: "缺少时，R 中常用的数据整理与 ggplot2 绘图代码会报找不到包。",
      en: "Without these, common R data-wrangling and ggplot2 code fails with missing-package errors.",
    },
    automation: "r-packages",
    group: "r-packages",
    size: { zh: "约 120–250 MB", en: "about 120–250 MB" },
    fee: { zh: "免费、开放源代码；仅消耗下载流量", en: "Free and open source; download data only" },
    source: { label: "CRAN", url: "https://cloud.r-project.org/" },
    links: [{ label: { zh: "CRAN 官方镜像", en: "Official CRAN mirror" }, url: "https://cloud.r-project.org/" }],
    packages: PYTHON_GROUPS["r-packages"].packages,
    pathMode: "r-library",
    installSteps: {
      zh: [
        "检测到 Rscript 后，由 R 官方 CRAN 源下载 Windows 二进制包。",
        "只写入 SciNexus 管理的独立 R 库，不改系统 R 库。",
        "完成后复查；该库会通过 R_LIBS 提供给 sidecar（重启应用后生效）。",
      ],
      en: [
        "Once Rscript is detected, R downloads Windows binaries from the official CRAN source.",
        "Writes only to SciNexus's managed R library, not the system R library.",
        "Rechecks and exposes the library to the sidecar through R_LIBS after restart.",
      ],
    },
  },
  {
    id: "zotero",
    category: "references",
    name: { zh: "Zotero 文献管理器", en: "Zotero reference manager" },
    purpose: {
      zh: "收集、整理和引用文献，保存 PDF、笔记与文献库。",
      en: "Collect, organize, and cite references, PDFs, notes, and libraries.",
    },
    impact: {
      zh: "缺少时，无法使用 Zotero 文献库界面、插件和 Word/LibreOffice 引用集成。",
      en: "Without it, Zotero's library interface, add-ons, and word-processor citation integration are unavailable.",
    },
    automation: "manual",
    size: { zh: "约 250–400 MB", en: "about 250–400 MB" },
    fee: { zh: "桌面版免费；在线同步与云存储为可选付费服务", en: "Desktop app is free; online sync/storage is an optional paid service" },
    source: { label: "zotero.org", url: ZOTERO_URL },
    links: [{ label: { zh: "打开 Zotero 官方下载页", en: "Open official Zotero downloads" }, url: ZOTERO_URL }],
    paths: [
      {
        id: "zotero-official",
        label: { zh: "官方桌面安装包（手动安装）", en: "Official desktop installer (manual)" },
        location: { zh: "默认安装位置；可在 Zotero 设置中更改数据目录", en: "Default install location; data directory is configurable in Zotero" },
        size: { zh: "约 250–400 MB", en: "about 250–400 MB" },
        fee: { zh: "桌面版免费", en: "Desktop app free" },
        steps: {
          zh: [
            "从 zotero.org 下载 Windows 安装包并运行；安装不需要付费账户。",
            "按需在 Zotero 中设置同步、翻译器或浏览器连接器；使用本地文献库无需购买云存储。",
            "安装后回到本页点击“重新检测”。",
          ],
          en: [
            "Download the Windows installer from zotero.org and run it; no paid account is required.",
            "Optionally configure sync, translators, or browser connectors; local libraries need no cloud storage.",
            "Return to this page and choose Rescan after installation.",
          ],
        },
      },
    ],
  },
  {
    id: "bbt",
    category: "references",
    name: { zh: "Better BibTeX（BBT）", en: "Better BibTeX (BBT)" },
    purpose: {
      zh: "Zotero 插件：固定引用键、导出 BibTeX/CSL JSON，并自动更新导出文件。",
      en: "Zotero add-on for stable citation keys, BibTeX/CSL JSON export, and automatic export updates.",
    },
    impact: {
      zh: "缺少时，LaTeX/文献引用键易变动，批量导出与自动更新需手工维护。",
      en: "Without it, citation keys can drift and batch export or automatic updates must be maintained by hand.",
    },
    automation: "manual",
    size: { zh: "约 5–10 MB", en: "about 5–10 MB" },
    fee: { zh: "免费、开放源代码", en: "Free and open source" },
    source: { label: "retorque.re", url: BBT_URL },
    links: [{ label: { zh: "打开 BBT 官方安装说明", en: "Open official BBT installation guide" }, url: BBT_URL }],
    paths: [
      {
        id: "bbt-xpi",
        label: { zh: "在 Zotero 内手动安装插件", en: "Install the add-on manually in Zotero" },
        location: { zh: "Zotero 配置目录的 extensions 中（由 Zotero 管理）", en: "Zotero profile extensions (managed by Zotero)" },
        size: { zh: "约 5–10 MB", en: "about 5–10 MB" },
        fee: { zh: "免费", en: "Free" },
        steps: {
          zh: [
            "先安装并至少启动一次 Zotero；插件加载和引用键设置都在 Zotero 界面内完成。",
            "从官方安装说明页下载 .xpi 文件，在 Zotero 的“工具 → 插件”中选择从文件安装并重启。",
            "在 Better BibTeX 设置中按需固定 citation key 规则，再回到本页点击“重新检测”。",
          ],
          en: [
            "Install Zotero and launch it once; add-on loading and citation-key settings happen in Zotero.",
            "Download the .xpi from the official installation page, use Tools → Add-ons → Install Add-on From File, then restart.",
            "Adjust citation-key rules in Better BibTeX if needed, then return here and choose Rescan.",
          ],
        },
      },
    ],
  },
  {
    id: "latex",
    category: "writing",
    name: { zh: "LaTeX 发行版", en: "LaTeX distribution" },
    purpose: {
      zh: "用 XeLaTeX/pdfLaTeX 排版论文，处理交叉引用、参考文献与中文排版。",
      en: "Typeset papers with XeLaTeX/pdfLaTeX, references, cross-references, and Chinese text.",
    },
    impact: {
      zh: "缺少时，.tex 无法编译为 PDF，Pandoc 也难以导出依赖 LaTeX 的 PDF。",
      en: "Without it, .tex files cannot compile to PDF and Pandoc cannot export LaTeX-based PDFs.",
    },
    automation: "manual",
    size: { zh: "轻量安装约 0.3–1 GB；完整发行版可占数 GB", en: "Light install 0.3–1 GB; a full distribution can use several GB" },
    fee: { zh: "免费、开放源代码；仅消耗下载流量", en: "Free and open source; download data only" },
    source: { label: "MiKTeX / TeX Live", url: MIKTEX_URL },
    links: [
      { label: { zh: "MiKTeX 官方下载", en: "Official MiKTeX downloads" }, url: MIKTEX_URL },
      { label: { zh: "TeX Live 官方网站", en: "Official TeX Live site" }, url: TEXLIVE_URL },
    ],
    paths: [
      {
        id: "miktex",
        label: { zh: "MiKTeX（较轻，按需装宏包）", en: "MiKTeX (lighter, on-demand packages)" },
        location: { zh: "默认安装位置；保留加入 PATH 的选项", en: "Default location; keep the option to add it to PATH" },
        size: { zh: "基础约 0.3–1 GB，宏包按需增加", en: "about 0.3–1 GB plus on-demand packages" },
        fee: { zh: "免费", en: "Free" },
        steps: {
          zh: [
            "从 miktex.org 下载 Windows 安装程序并完成安装；保留 xelatex、biber 等命令行组件。",
            "首次编译按需安装宏包；中文排版需 ctex 与可用中文字体，参考文献可按需装 biber/biblatex。",
            "若安装在非默认目录，在“高级”中添加其 bin\\x64 或 bin 目录，再点击“重新检测”。",
          ],
          en: [
            "Install from miktex.org and keep command-line components such as xelatex and biber.",
            "Packages install on demand; Chinese typesetting needs ctex and a Chinese font, plus biber/biblatex for bibliography.",
            "For a non-default location, add its bin\\x64 or bin directory under Advanced and choose Rescan.",
          ],
        },
      },
      {
        id: "texlive",
        label: { zh: "TeX Live（完整，体积较大）", en: "TeX Live (complete, larger)" },
        location: { zh: "通常为 C:\\texlive\\<年份>\\bin\\windows", en: "Usually C:\\texlive\\<year>\\bin\\windows" },
        size: { zh: "基础约 0.5–1.5 GB；完整安装约 5–8 GB", en: "basic about 0.5–1.5 GB; full about 5–8 GB" },
        fee: { zh: "免费", en: "Free" },
        steps: {
          zh: [
            "从 tug.org/texlive 获取 Windows 安装程序或 ISO，并按论文需求选择安装集合。",
            "保留 xelatex、latexmk、biber 等命令；如需中文，确认安装 ctex 与中文字体。",
            "若 bin\\windows 未进入 PATH，在“高级”中添加该目录，再点击“重新检测”。",
          ],
          en: [
            "Get the Windows installer or ISO from tug.org/texlive and choose collections for your writing needs.",
            "Keep xelatex, latexmk, and biber; for Chinese text, ensure ctex and a Chinese font are installed.",
            "If bin\\windows is not on PATH, add it under Advanced and choose Rescan.",
          ],
        },
      },
    ],
  },
  {
    id: "pandoc",
    category: "writing",
    name: { zh: "Pandoc 文档转换器", en: "Pandoc document converter" },
    purpose: {
      zh: "在 Markdown、LaTeX、DOCX、HTML、PDF（配合 LaTeX）和幻灯片等格式间转换。",
      en: "Converts among Markdown, LaTeX, DOCX, HTML, PDF (with LaTeX), slides, and more.",
    },
    impact: {
      zh: "缺少时，Markdown 到 DOCX/PDF、稿件格式转换与批量导出命令不可用。",
      en: "Without it, Markdown-to-DOCX/PDF conversion, manuscript conversion, and batch export are unavailable.",
    },
    automation: "manual",
    size: { zh: "约 100–180 MB", en: "about 100–180 MB" },
    fee: { zh: "免费、开放源代码；仅消耗下载流量", en: "Free and open source; download data only" },
    source: { label: "pandoc.org", url: PANDOC_URL },
    links: [{ label: { zh: "打开 Pandoc 官方安装说明", en: "Open official Pandoc installation guide" }, url: PANDOC_URL }],
    paths: [
      {
        id: "pandoc-msi",
        label: { zh: "官方 Windows 安装包", en: "Official Windows installer" },
        location: { zh: "默认安装位置；安装后重启终端", en: "Default location; reopen terminals after installing" },
        size: { zh: "约 100–180 MB", en: "about 100–180 MB" },
        fee: { zh: "免费", en: "Free" },
        steps: {
          zh: [
            "从 pandoc.org 下载 Windows 的 .msi 安装包并运行。",
            "保留“加入 PATH”选项（若安装器提供）；PDF 导出还需要 LaTeX 或其它 PDF 引擎。",
            "重新打开终端回到本页点击“重新检测”。",
          ],
          en: [
            "Download and run the Windows .msi from pandoc.org.",
            "Keep the add-to-PATH option when offered; PDF export also needs LaTeX or another PDF engine.",
            "Reopen terminals, return here, and choose Rescan.",
          ],
        },
      },
    ],
  },
  {
    id: "poppler",
    category: "pdf",
    name: { zh: "Poppler PDF 工具", en: "Poppler PDF tools" },
    purpose: {
      zh: "提供 pdftotext、pdftoppm、pdfinfo，用于提取 PDF 文本、元数据和渲染页面。",
      en: "Provides pdftotext, pdftoppm, and pdfinfo for PDF text, metadata, and rendered pages.",
    },
    impact: {
      zh: "缺少时，agent 无法直接读取论文 PDF 文字，也不能把 PDF 页面渲染成图片检查。",
      en: "Without it, agents cannot directly read paper text or render PDF pages to images for inspection.",
    },
    automation: "manual",
    size: { zh: "约 60–150 MB", en: "about 60–150 MB" },
    fee: { zh: "免费、开放源代码；仅消耗下载流量", en: "Free and open source; download data only" },
    source: { label: "poppler-windows releases", url: POPPLER_URL },
    links: [{ label: { zh: "打开 poppler-windows 发布页", en: "Open poppler-windows releases" }, url: POPPLER_URL }],
    paths: [
      {
        id: "poppler-portable",
        label: { zh: "解压便携版并加入自定义 PATH（手动）", en: "Extract a portable build and add it to custom PATH (manual)" },
        location: { zh: "例如 D:\\Tools\\poppler\\Library\\bin；随后在“高级”添加该目录", en: "e.g. D:\\Tools\\poppler\\Library\\bin; then add it under Advanced" },
        size: { zh: "约 60–150 MB", en: "about 60–150 MB" },
        fee: { zh: "免费", en: "Free" },
        steps: {
          zh: [
            "从 GitHub 的 poppler-windows 发布页下载由该维护者发布的 Windows 压缩包（这是社区预编译包，并非 Poppler 上游官方安装器）。",
            "解压到固定目录，确认其中包含 pdftotext.exe、pdftoppm.exe 与 pdfinfo.exe（通常在 Library\\bin）。",
            "在下方“高级 → 自定义工具 PATH”添加该 bin 目录；应用只把所选目录加入 sidecar PATH，不运行下载文件。",
            "点击“重新检测”确认三个命令均可用；若 PDF 工具来自 TeX/conda，也可添加已有的 bin 目录。",
          ],
          en: [
            "Download the Windows archive published by the maintainer on GitHub (a community build, not an upstream Poppler installer).",
            "Extract it to a stable folder and locate pdftotext.exe, pdftoppm.exe, and pdfinfo.exe (usually Library\\bin).",
            "Under Advanced → Custom tool PATH, add that bin folder; the app only prepends it to the sidecar PATH and does not run the downloaded files.",
            "Choose Rescan and confirm all three commands are available; an existing TeX/conda Poppler bin can be added instead.",
          ],
        },
      },
    ],
  },
  {
    id: "git",
    category: "tools",
    name: { zh: "Git 版本管理", en: "Git version control" },
    purpose: {
      zh: "记录代码与稿件历史、比较改动、管理分支和复现实验版本。",
      en: "Tracks code and manuscript history, compares changes, manages branches, and reproduces experiments.",
    },
    impact: {
      zh: "缺少时，无法使用本地版本历史、差异检查、分支与依赖 Git 的科研工具。",
      en: "Without it, local history, diff inspection, branches, and research tools that depend on Git are unavailable.",
    },
    automation: "manual",
    size: { zh: "约 100–300 MB", en: "about 100–300 MB" },
    fee: { zh: "免费、开放源代码；仅消耗下载流量", en: "Free and open source; download data only" },
    source: { label: "git-scm.com", url: GIT_URL },
    links: [{ label: { zh: "打开 Git for Windows 下载页", en: "Open Git for Windows downloads" }, url: GIT_URL }],
    paths: [
      {
        id: "git-windows",
        label: { zh: "Git for Windows 官方安装包", en: "Official Git for Windows installer" },
        location: { zh: "默认安装位置；保留“Git from the command line”选项", en: "Default location; keep “Git from the command line”" },
        size: { zh: "约 100–300 MB", en: "about 100–300 MB" },
        fee: { zh: "免费", en: "Free" },
        steps: {
          zh: [
            "从 git-scm.com 下载 Git for Windows 安装包并运行。",
            "保留把 Git 加入命令行的默认选项；是否加入资源管理器集成可自行选择。",
            "重新打开终端回到本页点击“重新检测”。",
          ],
          en: [
            "Download and run Git for Windows from git-scm.com.",
            "Keep the default option that adds Git to the command line; Explorer integration is optional.",
            "Reopen terminals, return here, and choose Rescan.",
          ],
        },
      },
    ],
  },
  {
    id: "pwsh",
    category: "tools",
    name: { zh: "PowerShell 7", en: "PowerShell 7" },
    purpose: {
      zh: "SciNexus统一用它运行终端命令和跨平台脚本；系统自带的 Windows PowerShell 5.1 不是受支持的替代项。",
      en: "SciNexus uses it for terminal commands and cross-platform scripts; built-in Windows PowerShell 5.1 is not a supported substitute.",
    },
    impact: {
      zh: "只接受 PowerShell 7.x。未安装或版本不符时，普通对话仍可继续，但需要执行命令的任务会暂停并提示先安装 PowerShell 7；不会回退到 Windows PowerShell 5.1 或旧版 pwsh。",
      en: "Only PowerShell 7.x is accepted. If it is missing or has a different major version, ordinary chat still works, but command tasks pause and ask you to install PowerShell 7 first; there is no fallback to Windows PowerShell 5.1 or older pwsh.",
    },
    automation: "manual",
    size: { zh: "约 250–350 MB", en: "about 250–350 MB" },
    fee: { zh: "免费、开放源代码；仅消耗下载流量", en: "Free and open source; download data only" },
    source: { label: "Microsoft Learn", url: PWSH_URL },
    links: [{ label: { zh: "打开 PowerShell 7 官方安装说明", en: "Open official PowerShell 7 install guide" }, url: PWSH_URL }],
    paths: [
      {
        id: "pwsh-shell-menu",
        label: { zh: "SciNexus菜单安装（推荐）", en: "SciNexus menu install (recommended)" },
        location: { zh: "应用顶部菜单：科研枢纽 → PowerShell 7…", en: "App menu: SciNexus → PowerShell 7…" },
        size: { zh: "由微软安装程序管理", en: "Managed by Microsoft's installer" },
        fee: { zh: "免费", en: "Free" },
        steps: {
          zh: [
            "在SciNexus顶部菜单选择“科研枢纽 → PowerShell 7…”，阅读原生确认框后确认。",
            "应用只从 WinGet 官方源安装 Microsoft.PowerShell 稳定版；若没有 WinGet，请按提示打开微软官方安装说明。",
            "安装位置由微软安装程序管理，不保证一定免管理员权限或固定路径。",
            "完成后按提示复检；如需重启SciNexus，请先保存正在处理的工作。",
          ],
          en: [
            "Choose “SciNexus → PowerShell 7…” from the SciNexus menu and confirm in the native dialog.",
            "The app installs stable Microsoft.PowerShell only from the official WinGet source; if WinGet is unavailable, follow the prompt to open Microsoft's official installation guide.",
            "Microsoft's installer manages the install location; administrator-free installation and a fixed path are not guaranteed.",
            "Recheck when prompted; if SciNexus asks to restart, save your work first.",
          ],
        },
      },
      {
        id: "pwsh-msi",
        label: { zh: "手动安装 Microsoft 官方 MSI", en: "Manual Microsoft MSI install" },
        location: { zh: "通常为 C:\\Program Files\\PowerShell\\7", en: "Usually C:\\Program Files\\PowerShell\\7" },
        size: { zh: "约 250–350 MB", en: "about 250–350 MB" },
        fee: { zh: "免费", en: "Free" },
        steps: {
          zh: [
            "从下方 Microsoft Learn 官方页面下载 PowerShell 7 的 Windows x64 MSI（或使用 Microsoft Store）。",
            "运行安装器；安装位置、管理员提示及 PATH 选项由微软安装程序决定。",
            "重新打开终端，确认 pwsh --version 显示 7.x；回到本页点击“重新检测”。",
          ],
          en: [
            "Download the Windows x64 MSI for PowerShell 7 from the official Microsoft Learn link below (or use Microsoft Store).",
            "Run the installer; Microsoft's installer controls the install location, elevation prompt, and PATH options.",
            "Reopen a terminal and confirm pwsh --version reports 7.x; then return here and choose Rescan.",
          ],
        },
      },
    ],
  },
]

export const NEEDS_BY_ID = new Map(NEEDS.map((need) => [need.id, need]))
export const TOOLS_BY_ID = new Map(TOOLS.map((tool) => [tool.id, tool]))
export const TORCH_BY_ID = new Map(Object.values(TORCH_VARIANTS).map((variant) => [variant.id, variant]))

export function normalizeToolsSettings(raw) {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}
  const needs = Array.isArray(input.needs)
    ? [...new Set(input.needs.filter((id) => typeof id === "string" && NEEDS_BY_ID.has(id)))]
    : []
  const customPaths = []
  const seen = new Set()
  for (const entry of Array.isArray(input.customPaths) ? input.customPaths : []) {
    if (typeof entry !== "string" || !entry.trim() || entry.includes("\0") || entry.length > 1024) continue
    const resolved = entry.trim()
    if (!isAbsolutePath(resolved)) continue
    const key = process.platform === "win32" ? resolved.toLowerCase() : resolved
    if (seen.has(key)) continue
    seen.add(key)
    customPaths.push(resolved)
    if (customPaths.length >= 32) break
  }
  const activeProjectVenv =
    typeof input.activeProjectVenv === "string" &&
    input.activeProjectVenv.trim() &&
    !input.activeProjectVenv.includes("\0") &&
    isAbsolutePath(input.activeProjectVenv.trim())
      ? input.activeProjectVenv.trim()
      : ""
  return {
    version: CATALOG_VERSION,
    needs,
    pythonEnv: input.pythonEnv === "project" ? "project" : "default",
    torch: TORCH_BY_ID.has(input.torch) ? input.torch : "auto",
    customPaths,
    activeProjectVenv,
  }
}

export function isAbsolutePath(value) {
  if (typeof value !== "string" || !value || value.includes("\0")) return false
  return /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("\\\\") || value.startsWith("/")
}

export function buildCatalog({ defaultVenvPath, projectVenvPath, rLibraryPath }) {
  const paths = pythonEnvPaths({ defaultVenvPath, projectVenvPath })
  return {
    version: CATALOG_VERSION,
    needs: NEEDS,
    tools: TOOLS.map((tool) => {
      if (tool.pathMode === "python-env") {
        const group = PYTHON_GROUPS[tool.group]
        return { ...tool, paths: pythonPackagePaths(paths, group.sizeText) }
      }
      if (tool.pathMode === "r-library") {
        return {
          ...tool,
          paths: [
            {
              id: "managed-r-library",
              label: { zh: "SciNexus 管理的 R 库（自动安装）", en: "SciNexus-managed R library (automated)" },
              location: { zh: rLibraryPath, en: rLibraryPath },
              size: { zh: tool.size.zh, en: tool.size.en },
              fee: tool.fee,
              steps: tool.installSteps,
            },
          ],
        }
      }
      return tool
    }),
    torch: Object.values(TORCH_VARIANTS),
  }
}

export function catalogLinks() {
  const links = new Set()
  for (const tool of TOOLS) {
    if (tool.source?.url) links.add(tool.source.url)
    for (const link of tool.links || []) links.add(link.url)
    for (const option of tool.paths || []) if (option.url) links.add(option.url)
  }
  return links
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return ""
  if (bytes >= 1024 ** 3) {
    const value = bytes / 1024 ** 3
    return `${value >= 10 ? Math.round(value) : value.toFixed(1)} GB`
  }
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${Math.round(bytes)} B`
}
