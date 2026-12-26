# Windows Setup Primer

> Audience: everyday researchers using **SciNexus · 科研枢纽** (Research Agent Workspace, formerly `OpenScience Enhanced`; **`v0.4.1`** release of `2026-12-26`, unsigned, [download installer](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe)) on Windows 11 x64. An independently maintained Windows community edition based on OpenScience 2.0.156 by Synthetic Sciences. Not an official upstream release.<br>
> This is a preparation and verification guide, not an automatic installer. Every external link is an official source and was checked on 2026-12-20.

Related: [Getting started](guide.md) · [Data and privacy](privacy.md) · [Trademarks & Notices](../../TRADEMARKS.md) · [简体中文](../zh-CN/environment.md)

The rule is simple: **install software only when a task needs it, confirm first, and skip it whenever possible.** Reading papers, drafting an outline, or running basic statistics does not require you to fill a PC with Python, R, Office, LaTeX, Docker, and GPU tools in advance. Let the actual task, project files, and error messages decide what is needed.

## 1. A thirty-second decision: install now or skip?

Before installing anything, answer four questions:

1. Can the current app, an existing environment, or a built-in browser tool already complete the task?
2. Is the software **explicitly required** by a file format, plugin, project instruction, or reproducible workflow, or does it only seem potentially useful someday?
3. Is there a lighter option, such as the app-managed Python/R starter environment, already licensed lab software, a university cluster, or cloud compute?
4. Are the source, version, license, cost, administrator rights, disk use, and removal path known?

If item 2 or 4 is unclear, do not install yet. Tell SciNexus or your lab administrator what is missing.

| What you need to do | Start with | Install local software only when | You can usually skip |
| --- | --- | --- | --- |
| Search literature, read PDFs, take notes, write Markdown | SciNexus with your chosen model and its reading/browser tools | You need an offline reference library, Word review, or a reference-manager plugin; then consider Zotero, Word, and similar tools | Local Python, R, LaTeX, Docker, and GPU tools |
| Clean data, run statistics, draw figures | After confirmation, enable the app-managed Python/R starter environment and check that it reports ready | The project already supplies a `.venv`, `renv.lock`, conda environment, or explicitly requires a separate interpreter | A second system Python/R, Anaconda, or GPU stack |
| Run project code, a terminal, and local compute jobs | PowerShell 7 (`pwsh`) for SciNexus’s terminal/commands; Git for Windows (Git Bash) separately for dedicated local compute jobs; VS Code is optional for editing | The project `README` explicitly requires Node.js, Playwright, another runtime, or compiling local extensions | Both can be skipped for ordinary chat; command tasks must pause until PowerShell 7 is ready and must not switch to legacy Windows PowerShell or CMD |
| Write Word documents, papers, reports, or slides | Markdown, editable project text, or software you already have | You must deliver editable `.docx`, handle complex tracked changes, or follow an institutional template; install licensed Microsoft 365/Word or LibreOffice after checking compatibility | If Markdown, plain text, or an existing PDF is sufficient |
| Compile LaTeX for a journal template | First verify that the current workspace can build locally; otherwise save the source for an authorized build environment | The task explicitly requires a local build; install MiKTeX **or** TeX Live and confirm `pdflatex` and `latexmk` are available | No GPU is needed, and no TeX install is needed if you do not compile |
| Process a scanned PDF | Test text extraction on a few pages first | Only if the PDF lacks a text layer and OCR is actually required; then consider Tesseract or OCRmyPDF | Searchable PDFs do not need OCR |
| Machine learning, deep learning, or local models | Run a small CPU baseline, use a hosted model, or use configured remote compute | For explicitly local GPU training or inference, check NVIDIA drivers, VRAM, and CUDA support; TensorFlow 2.11 and later require WSL2 or another official path for Windows GPU access | No local GPU stack is needed when you use hosted models or remote GPUs |
| Docker containers or Linux-only pipelines | First ask whether a connected SSH/Linux host or institutional cluster can run it | Only when the workflow truly depends on Docker images or a local WSL2 environment; install Docker Desktop and enable WSL2 | Ordinary Python/R analysis, writing, and literature work do not need Docker |
| Specialist GUI software for microscopy images, GIS, structures, etc. | Use the app viewer or a script when it can answer the question | Only when the protocol requires a particular GUI, plugin, or instrument export format; install Fiji, QGIS, ChimeraX, etc. after confirmation, and obtain commercial software through your institution | Do not install “just in case” as a substitute for a defined research need |

## 2. Software map: official entry points by category

This is a short map of common entry points, not a shopping list. **Install one item at a time only when the task requires it**, after completing the confirmation in section 3.

**First distinguish the two shells; they are not interchangeable:**

- **PowerShell 7 (`pwsh`)** is the shell used by SciNexus’s built-in terminal and command tasks. If it is missing, the Tutorial or Research tools page shows a prompt. You can choose **Skip for now** and continue ordinary chat, but command tasks pause until it is installed; the app **does not fall back to legacy Windows PowerShell 5.1 or `cmd.exe`**. Install it from Microsoft’s official guide, or select **Install PowerShell 7** in the prompt or **SciNexus → PowerShell 7…** (Chinese UI: “科研枢纽 → PowerShell 7…”; follow the menu brand label shown in your build) to let SciNexus assist after confirmation.
- **Git Bash** comes from Git for Windows and is required separately by the upstream dedicated POSIX scientific compute jobs. PowerShell 7 assistance neither installs nor replaces Git Bash; even when `pwsh` is ready, those jobs still require Git Bash, and PowerShell or CMD cannot run their generated POSIX scripts in its place.

### 2.1 General runtimes and development tools

| Software | When it is needed | Official entry point and check |
| --- | --- | --- |
| PowerShell 7 | SciNexus’s built-in terminal and command tasks require PowerShell 7.x (`pwsh`); handle a missing-install prompt first | [Official Microsoft installation guide](https://learn.microsoft.com/en-us/powershell/scripting/install/install-powershell-on-windows) · Let SciNexus assist, or install manually from Microsoft’s guide; choose **Check again** on Tutorial (**Rescan** on Research tools) after installation, then choose **Restart now** or restart SciNexus when prompted · Run `pwsh --version` in a new terminal; **do not fall back to legacy Windows PowerShell 5.1 or `cmd.exe`** |
| Git for Windows (provides Git Bash) | Upstream dedicated POSIX scientific compute jobs still require Git Bash; also install it for Git version control. PowerShell 7 assistance does not replace it | [Official download](https://git-scm.com/downloads/win) · [Official installation guide](https://git-scm.com/book/en/v2/Getting-Started-Installing-Git) · Run `git --version` in Git Bash; PowerShell 7, Windows PowerShell, and `cmd.exe` cannot replace Git Bash |
| Python (standalone) | The project explicitly requires a system or standalone interpreter and the app-managed starter is not suitable | [Official Windows downloads](https://www.python.org/downloads/windows/) · [Official Windows guide](https://docs.python.org/3/using/windows.html) · [venv documentation](https://docs.python.org/3/library/venv.html) · Check `python --version` and `sys.executable` |
| uv (optional) | The project uses it to manage Python environments or dependency locks, and the user agrees | [Official documentation](https://docs.astral.sh/uv/) · Check `uv --version`; it is not required to run the desktop app |
| R (standalone) | The project needs a separate R version or packages outside the app-managed starter | [Official CRAN Windows download](https://cran.r-project.org/bin/windows/base/) · [renv project environments](https://rstudio.github.io/renv/) · Check `Rscript --version` and `R.home()` |
| Visual Studio Code (optional) | You need a graphical code editor, debugger, or extensions | [Official download](https://code.visualstudio.com/download) · [Windows setup documentation](https://code.visualstudio.com/docs/setup/windows) · Check the version under About |
| Node.js / Playwright (optional) | Only when the project `README` explicitly requires a JavaScript/TypeScript runtime, frontend tests, or browser automation | [Official Node.js download](https://nodejs.org/en/download) · [Official Playwright installation](https://playwright.dev/docs/intro) · Check `node --version`, `npm --version`, and the project test command in the project environment; everyday use of the SciNexus desktop app does not require installing Node.js, Bun, or Electron separately |

**Do not treat “install standalone Python/R” as the default step.** The app-managed starter and the system interpreter are separate things. If the starter is sufficient, do not add Anaconda, Miniconda, multiple Python.org installers, and multiple R copies.

### 2.2 Documents, references, and typesetting

| Software | When it is needed | Official entry point and check |
| --- | --- | --- |
| Microsoft 365 / Word | You or your institution already have a license, and the task requires Word review, complex formatting, or `.docx` delivery | [Official Microsoft download and install instructions](https://support.microsoft.com/en-us/office/lifecycle/officeinstall/download-install-or-reinstall-microsoft-365-or-office-2024-on-a-pc-or-mac) · Install through your Microsoft account or institutional portal · Check licensing under File → Account |
| LibreOffice (optional) | You have no Microsoft license, or the task needs only basic text, spreadsheet, and presentation work and can tolerate compatibility checks | [Official download](https://www.libreoffice.org/download/) · Check the version under Help → About; inspect complex Word templates and equations page by page |
| MiKTeX **or** TeX Live | The task explicitly requires local LaTeX building, and the needed `pdflatex` compiler and `latexmk` build tool are available | [Official MiKTeX download](https://miktex.org/download) · [MiKTeX documentation](https://docs.miktex.org/) · [Official TeX Live network installer](https://tug.org/texlive/acquire-netinstall.html) · [CTAN: latexmk](https://ctan.org/pkg/latexmk) · Choose one, not both |
| Zotero (optional) | You need a desktop reference library, offline organization, citation plugins, or Word/LibreOffice collaboration | [Official download](https://www.zotero.org/download/) · [System requirements](https://www.zotero.org/support/system_requirements) · [Cloud storage plans and prices](https://www.zotero.org/storage) · Check the version under About |
| Tesseract / OCRmyPDF | The document truly has no text layer and a small sample shows that OCR is needed | [Official Tesseract manual](https://tesseract-ocr.github.io/tessdoc/) · [Official OCRmyPDF documentation](https://ocrmypdf.readthedocs.io/en/latest/) · Check `tesseract --version` or `ocrmypdf --version`, then inspect a sample of the recognized text |

Whether LaTeX can build inside the app depends on the current machine’s reported capability. If a local build cannot be verified on Windows, do not claim a PDF has been built. Preserve the `.tex` source, figures, and bibliography, then use a local tool or institutional build environment you are authorized to use.

### 2.3 System dependencies, containers, and local GPUs

| Component | When it is needed | Official entry point and check |
| --- | --- | --- |
| Docker Desktop + WSL2 | Only when the workflow explicitly uses Docker containers or must run Linux-only dependencies on Windows | [Official Docker Desktop Windows installation and requirements](https://docs.docker.com/desktop/setup/install/windows-install/) · [Official WSL installation guide](https://learn.microsoft.com/en-us/windows/wsl/install) · Check `docker version` and `wsl --version`; confirm before enabling virtualization, using administrator rights, or restarting; see section 7 for licensing and costs |
| Microsoft C++ Build Tools | Only when the official documentation of a Python/R package or project explicitly requires the MSVC compiler | [Official Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) · Select only the minimum workload required by that documentation; do not install the full Visual Studio suite by default |
| NVIDIA graphics driver | The PC has a compatible NVIDIA GPU and the task explicitly needs local GPU acceleration | [Official NVIDIA drivers](https://www.nvidia.com/en-us/drivers/) · After installation, run `nvidia-smi` in a new terminal; do not download drivers from third-party driver sites |
| CUDA Toolkit | When compiling custom CUDA, using specialist software that requires the Toolkit, or following official instructions that explicitly require it | [CUDA Toolkit](https://developer.nvidia.com/cuda-downloads) · [CUDA compatibility](https://docs.nvidia.com/deploy/cuda-compatibility/latest/) · [Windows installation guide](https://docs.nvidia.com/cuda/cuda-installation-guide-microsoft-windows/index.html) · A driver alone is not enough for every GPU workload, but not every GPU workload needs the full Toolkit |
| NVIDIA GPU inside WSL2 | When official guidance or an explicit choice requires a Linux GPU workflow inside WSL2 | [NVIDIA CUDA on WSL guide](https://docs.nvidia.com/cuda/wsl-user-guide/index.html) · Install the Windows driver first, then WSL2, then the Linux-side environment; verify each layer and do not mix Windows and WSL interpreters |
| AMD HIP / ROCm (matching hardware only) | The PC has an AMD GPU on the official supported list, and the task explicitly uses its officially supported Windows path | [Official AMD HIP SDK for Windows documentation](https://rocm.docs.amd.com/projects/install-on-windows/en/latest/) · Check GPU and framework compatibility first; do not install NVIDIA CUDA on an AMD machine |
| Ollama / LM Studio (optional) | You explicitly need to download and run model weights on this PC | [Official Ollama Windows documentation](https://docs.ollama.com/windows) · [Official LM Studio download](https://lmstudio.ai/download) · Check RAM/VRAM, disk space, model licenses, and whether the app can discover the local server; skip if a hosted model is acceptable |

Do not install CUDA only because an old tutorial says so. Follow official selectors and compatibility tables: [PyTorch official local installer selector](https://pytorch.org/get-started/locally/) and [TensorFlow official GPU installation guidance](https://www.tensorflow.org/install/pip). TensorFlow’s official documentation states that **2.10 was the last release with native Windows GPU support; starting with 2.11, use WSL2 or a CPU build/another officially supported path.** Therefore, do not promise an everyday user that “installing CUDA will make native Windows TensorFlow GPU work.”

### 2.4 Examples of specialist GUIs

Install [Fiji](https://imagej.net/software/fiji/downloads) for image processing, [QGIS](https://qgis.org/download/) for geographic information, or [ChimeraX](https://www.cgl.ucsf.edu/chimerax/download.html) for molecular structures only when a protocol, instrument format, or plugin truly requires it. Obtain instrument-vendor software, MATLAB, SPSS, GraphPad Prism, Origin, and similar commercial applications through your institution’s licensed portal or the vendor. Do not download them from cloud drives, forums, or “cracked” sites.

## 3. Confirm with the user before installing

Before either downloading a Windows installer or creating an app-managed Python/R starter or project dependency, show the user:

```text
Proposed software/package:
Task and why it is necessary:
Official source and version:
License, cost, and whether institutional authorization is required:
Scope of changes (software directories, PATH, drivers, virtualization, restart):
Expected disk/network use and time:
Alternatives if skipped, and how to uninstall or recover:
```

Confirmation rules:

- **Without confirmation, perform only read-only checks, comparisons, and preparation.** Do not run installers or approve package installation.
- **PowerShell 7 assistance.** Choosing **SciNexus → PowerShell 7…** (Chinese UI: “科研枢纽 → PowerShell 7…”; follow the menu brand label shown in your build) opens a native confirmation (**Agree and install**); only after confirmation does it install the stable `Microsoft.PowerShell` package from the official WinGet source. The Microsoft installer manages the install location, so do not promise that it always works without administrator rights or give a guaranteed fixed path. If WinGet is unavailable, it does not fall back to an old shell; it provides Microsoft’s official installation guide above for manual installation. After installation, the menu flow checks again automatically, or you can return to Tutorial or Research tools and choose **Check again** (**Rescan** on Research tools), then restart SciNexus when prompted. Choosing **Skip for now** when missing still allows ordinary chat, while command-dependent tasks remain paused.
- When the app asks you to confirm an environment change or package installation, read the package names, source, target environment, and whether the kernel will restart. Installation may restart the analysis environment and erase in-memory variables, so save outputs and scripts first.
- If a project lacks a package, ask first: what will be installed, why, into which environment, and who else is affected. Do not install into system Python, an administrator PowerShell, or the shared starter used by all local tools.
- Do not enable **Full access** mode or disable security protections just to save a click. If administrator rights, drivers, WSL, virtualization, or a restart are truly needed, stop and explain that separately.
- Install one small item at a time, verify it with a small sample or the vendor’s own check, and only then decide whether to continue.

## 4. Manual download and verification

1. **Enter through the official source only.** Type the vendor’s official domain manually or use a trusted bookmark. Do not click search ads, cloud-drive reposts, or “portable/cracked” versions. Confirm the product name, 64-bit Windows edition, publisher, and supported operating system.
2. **Check the source and signature.** For an `.exe`/`.msi` installer, right-click → Properties → Digital Signatures and confirm the signer matches the vendor. If Microsoft Defender SmartScreen or antivirus blocks the file, [do not disable security protections](https://learn.microsoft.com/en-us/windows/security/operating-system-security/virus-and-threat-protection/microsoft-defender-smartscreen/); stop and recheck the source and publisher.
3. **Compare a checksum only when the official page publishes one.** If the vendor publishes a SHA-256 value, run this in PowerShell:

   ```powershell
   Get-FileHash -Algorithm SHA256 -LiteralPath "$env:USERPROFILE\Downloads\installer.exe"
   ```

   Replace the filename at the end with the downloaded installer; the result must match the vendor’s published value. See the [official Get-FileHash documentation](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/get-filehash). If no official checksum is published, do not invent one or copy one from a third-party blog.
4. **Follow the official installation instructions.** Prefer a per-user installation when it meets the need; grant administrator rights only when the installer, driver, WSL, or container feature truly requires them. Do not install two equivalents together, such as MiKTeX and TeX Live, or Anaconda plus several standalone Pythons.
5. **Open a new terminal and verify.** “Installed” does not mean “available in the current environment.” Open a fresh PowerShell 7 (`pwsh`)/Windows Terminal session and run only the checks for what you installed. If Python is not installed, skip its checks: the current Python install manager may download a runtime the first time `python` starts.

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

   “Command not found” only means the command is not on the current PATH or is not installed. Do not install a pile of software just to silence errors. For `python` and `Rscript` in particular, verify that the printed interpreter path is the one you intended to use.
6. **Keep a record.** Note the version, official source, installation date, license/expiry date, and purpose in the project notes or lab software register. Before upgrading drivers, WSL, Docker, or a large environment, save your work and confirm that you can recover.

## 5. GPUs, system dependencies, and local versus cloud resources

Keep three choices separate: **where the model runs, where the computation runs, and which environment the code uses.** Using a hosted model does not require a local GPU; paying for a model service does not include unlimited cloud compute; switching chat models does not automatically stop a remote job.

| Option | Typical use | What you need | Limits and costs |
| --- | --- | --- | --- |
| Local CPU + app-managed starter | Literature work, writing code, small statistics and plots, CPU baselines | Windows 11 x64, the app, sufficient RAM and disk, PowerShell 7 for SciNexus terminal/commands, and Git Bash for local compute jobs | Limited by local CPU, memory, and disk; simple tasks do not need a GPU |
| Local NVIDIA GPU | Explicit local training/inference, CUDA acceleration, or a large local model | Compatible NVIDIA GPU, official driver, enough VRAM, and a framework/CUDA version chosen from official compatibility tables | Driver/framework/VRAM mismatches are common; local jobs use power and occupy the PC |
| WSL2 or Docker | Linux-only packages, containerized workflows, or the officially documented TensorFlow GPU path | Virtualization, WSL2/Docker Desktop, Linux-side dependencies; may need administrator rights and a restart | Uses significant disk and RAM; Windows and WSL/container environments do not automatically see each other |
| Hosted models or managed research tools | Model calls, search, or research services that do not need a local GPU | Network, account/login or key, permission to upload data | Data is sent to the provider; billing may be by token, subscription, or call volume; check terms and invoices |
| Cloud GPU / remote clusters (Modal, SSH, Slurm/PBS, etc.) | Training beyond local capacity, long jobs, or batch compute | Your own account/keys or host, connectivity test, staged inputs, and output retrieval | Depends on network, quotas, and upload limits; billed under provider terms; stopping chat does not cancel a job |

More specific GPU rules:

- Run a CPU baseline or small sample first, recording time, memory, and failures, before deciding whether a GPU is worthwhile. Do not install CUDA by default merely because a task is “machine learning.”
- The NVIDIA driver, CUDA Toolkit, and the CUDA runtime bundled with a framework are different layers. Most users should install only the driver, then choose a matching wheel using the [PyTorch official selector](https://pytorch.org/get-started/locally/) or TensorFlow’s official guidance. Install the full Toolkit only for custom CUDA compilation or when specialist software explicitly requires it.
- When using a Modal cloud GPU, the PC does not need CUDA, Docker, or a GPU driver. You do need to confirm which files are uploaded, which GPU is requested, the maximum duration, budget, and output destination; after completion, confirm that the job is cancelled or retained resources are released. See the [official Modal guide](https://modal.com/docs/guide) and [pricing](https://modal.com/pricing).

## 6. Do not mix project environments

On Windows, the most common failure is not “the package is missing,” but that `python`, `Rscript`, or a DLL actually came from another installation. Keep these layers separate:

| Layer | Purpose | Do not |
| --- | --- | --- |
| App-managed Python/R starter | Provides basic analysis after confirmation; several local tools may share its Python | Manually copy files into it, run administrator `pip install` into global/startup locations, or casually upgrade the same environment across projects |
| Project environment (`.venv`, uv, conda, `renv`, etc.) | Stores one project’s interpreter, dependencies, and locked versions for reproducibility | Copy project A’s environment into an incompatible project B, or overwrite an existing `.venv` or `renv.lock` |
| Windows system environment | Hosts system tools such as Git, editors, and Node; optionally standalone Python/R | Put research packages into system Python’s `site-packages`, or install several mysterious copies of the same interpreter |
| WSL2, containers, remote hosts | Isolate Linux dependencies or use external compute | Assume Windows paths, packages, and GPU drivers work identically inside a container or remote host |

Hard rules during work:

1. **If the project declares an environment, follow it.** When you see `.venv`, `pyproject.toml`, `requirements.txt`, `renv.lock`, conda files, or a `Dockerfile`, read the instructions and confirm the target before creating a second package manager or upgrading anything.
2. **Check the actual interpreter.** On Windows, `python` may point to the app-managed default, while `python3`, a specific `py` version, or an absolute path may select a different interpreter. Do not trust the command name alone: check `sys.executable`, `R.home()`, and package versions. The user terminal environment need not match the research chat’s Python/R kernel.
3. **Use one core environment per project.** Avoid stacking conda activations, global paths, and multiple Python copies in one terminal. If Anaconda/Miniconda already exists on the PC, record its path and purpose before deciding whether to use it; do not repeatedly install over it, overwrite it, or delete someone else’s environment.
4. **Leave evidence before changing an environment.** Save scripts, random seeds, dependency versions, inputs, and reviewed results. Adding or upgrading packages may restart the kernel, erase variables, and change numerical results. Prefer a new environment for upgrades, or rerun from scratch after changing a lockfile and compare results.
5. **Treat a shared environment as a shared baseline.** The app-managed starter may be used by several local tools, so casual upgrades can affect them all. Put project-specific dependencies in the project or in a separately approved environment.
6. **Never bypass confirmation with “Full access” mode.** It relaxes routine operations including package installation. The higher-impact steps in this primer still need an explicit pause and user consent.

## 7. Third-party costs and licensing

“Open source” or “downloadable” does not mean free for every organization, and prices and terms change. The rules and amounts below were checked on official pages on 2026-12-20; **always check each official website and rely on the official terms and actual invoice at purchase time.**

| Item | Possible cost | What to do first |
| --- | --- | --- |
| AI model APIs, subscriptions, or hosted tools | Billed by tokens, calls, plan, or institutional quota; often separate from compute | Check the provider’s official pricing, budget limit, and reimbursement rules; do not make purposeless paid test calls with real money |
| Modal, other GPU clouds, HPC clusters | Usually billed by resource, time, storage, or traffic; stopping chat does not stop billing | Estimate with a small pilot, set time and budget limits, confirm uploads and cleanup, and check billing plus leftover resources when done |
| Microsoft 365 / Word or commercial specialist software | Usually licensed per seat, subscription, or perpetual license; academic offers vary by institution | Prefer institutionally licensed copies; do not install from unauthorized sites or assume every student license is free |
| Docker Desktop | The [official Windows installation page](https://docs.docker.com/desktop/setup/install/windows-install/) currently states that paid subscriptions are required for larger enterprises (more than 250 employees OR more than USD 10 million in annual revenue) and that government entities also require a paid subscription; small businesses, personal use, education, and non-commercial open source have defined free scopes. See [Docker pricing](https://www.docker.com/pricing/) (subject to the official website) | Try remote Linux or an existing institutional container service first; if local installation is needed, have the user or institution confirm licensing |
| Anaconda distribution and services | The [official Terms of Service](https://www.anaconda.com/legal/terms/terms-of-service) limit free use, for example to personal non-commercial use, eligible academic/non-profit institutions, or for-profit organizations with 200 or fewer employees/contractors; it is not automatically free for every lab or company | Do not install it just because a tutorial recommends it; verify institutional eligibility first, or use the app-managed/project environment |
| Zotero cloud sync | Desktop reference management can be used locally; the [official storage page](https://www.zotero.org/storage) currently lists 300 MB free and 2 GB at USD 20/year, with higher paid tiers (subject to the official website) | If cross-device sync is unnecessary, keep a local library and back it up; if sync is needed, check the free quota and institutional plans |
| Data, model weights, cloud storage, and egress | Datasets or weights may have separate licenses; cloud storage, downloads, and egress may be metered | Check licenses, size, and free disk before downloading; confirm the local/cloud boundary and upload permission before handling sensitive data |

Local computation is not literally cost-free: hardware, electricity, time, and maintenance are resources. Usually, however, there is no third-party usage invoice for work on your own PC. The key rule is simple: do not create paid calls, cloud resources, or commercial license charges without confirmation.

## 8. One-page recap

- Reading papers, searching, and writing Markdown: **install nothing new at first**.
- Basic data analysis: confirm and use the app-managed Python/R starter; **do not install system Python/R by default**.
- Windows terminal and command tasks: prepare **PowerShell 7 (`pwsh`)**; if it is missing, you may choose **Skip for now** and continue ordinary chat, but command tasks pause and must not fall back to an old shell.
- Windows dedicated local compute jobs: separately prepare **Git for Windows (Git Bash)**; it is not equivalent to PowerShell 7.
- Word, LaTeX, OCR, Docker, local GPUs, and specialist GUIs: **install only when the task requires them and the user confirms**.
- For every installation: official source → check signature/checksum → least privilege → reopen the terminal and verify → record the version.
- Keep each project’s environment separate; distinguish local, app-managed, project, WSL/container, and cloud resources; do not mix interpreters or bypass confirmation.
