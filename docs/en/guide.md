# Getting started with SciNexus · 科研枢纽

> **Current source candidate: `v0.9.0-rc.3` (Windows 11 x64, unpublished pre-release candidate, unsigned)**
> - **Availability & build**: Planned installer filename `SciNexus-0.9.0-rc.3-Windows-x64.exe` (check [All releases](https://github.com/Lenin19171107/scinexus-desktop/releases) once published; source build and runtime patch steps are in [desktop/README.md](../../desktop/README.md))
> - **Key changes in this candidate**: Any local file can be selected in the chat composer (`20 MiB` per-file limit; whether a file can be interpreted depends on the connected model or provider); unified **Model-Coop `0.17.0`** (collaboration and local sync both off by default, opt-in import), context-meter expected trigger line plus cross-model/Responses/wake fixes, page-by-page PDF reading on OpenAI-compatible routes (`scinexus_pdf_page`), and explicit chat-image archiving (`scinexus_save_chat_images`), with no personal models or Magpie required by default
> - **Workbench & companion guides**: Open a project, click **Research workbench** in the top left or press `Ctrl+Shift+J`, for **Work with AI**, **Work log**, and **Versions**; see [Research workbench guide](workbench.md) · [AI collaboration guide](relay.md)

> **Stable release and legacy guide baseline**: **SciNexus · 科研枢纽** (**Research Agent Workspace** · “Connect models, tools, and research”), an independently maintained Windows community edition based on OpenScience 2.0.156 by Synthetic Sciences. **Not an official upstream product or release.** Formerly `OpenScience Enhanced`; the long walkthrough below mainly covers the public stable release **`v0.4.1`** (`2026-12-26`, icon-only update, unsigned; [download `SciNexus-0.4.1-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe) · [repository `Lenin19171107/scinexus-desktop`](https://github.com/Lenin19171107/scinexus-desktop)), paired with Magpie plugin **`v0.2.1`** ([`magpie-agent-scinexus-0.2.1.zip`](https://github.com/Lenin19171107/magpie-agent-scinexus/releases/download/v0.2.1/magpie-agent-scinexus-0.2.1.zip) · [plugin repository](https://github.com/Lenin19171107/magpie-agent-scinexus) · [Magpie entry](https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus)). Unofficial and unaffiliated with upstream, Magpie, or similarly named open-source projects.

This guide is for researchers and students using **SciNexus · 科研枢纽** for the first time. It is organized around the retained upstream OpenScience 2.0.156 desktop workflow and current source code. Prompts may differ slightly by version, access route, or operating system; rely on what your installed version actually shows.

The walkthrough uses a **completely fictional** seedling-trial dataset and a local script that relies only on the Python standard library. It makes no model call, does not use the network, needs no API key, and does not require Ace or any paid service. To have the agent run the same analysis inside an OpenScience conversation, you still need a connected, available model; this guide does not direct you to purchase one.

## 1. Understand accounts, billing, and data boundaries first

### 1.1 Upstream hosted services are off by default

By default, **SciNexus · 科研枢纽** does not connect to the original authors' (Synthetic Sciences') hosted services:

- **Show upstream accounts and hosted services** is off by default. At startup, Enhanced checks the global model route and restores `byok` even if an earlier configuration used hosted models. If this check fails, startup stops with a local configuration error. The workspace hides Ace account, usage and wallet controls while waiting for settings or if they cannot be read.
- You can connect your own model provider, local relay tool, or local model (such as Ollama / LM Studio) directly without registering or signing in to an upstream account first.
- The switch is in **Desktop → Advanced options**. Restart the workspace after confirming. Switching it off restores the use of your own models.
- **Note on the original authors' service**: The original authors, Synthetic Sciences, also offer Ace, a hosted model service that requires signing in to their account, funding a wallet and paying per use; requests go through their servers. It is their own service and unrelated to this edition, which neither operates nor profits from it. Whether to use it and how to pay is your decision. [How to enable](https://openscience.sh/docs/#/openscience/models)
- **Unofficial community edition & IP notice**: This project is independently maintained by the community and has no affiliation with or endorsement from Synthetic Sciences. We respect the original authors' design and intellectual property; rights holders may contact us via GitHub Issues for prompt modification or removal. See [Trademarks, Provenance, and IP Notice](../../TRADEMARKS.md).

### 1.2 Distinguish research projects from funding workspaces

| Name | Purpose |
| --- | --- |
| Research project | Sessions, working folders, code, inputs, and results inside OpenScience. |
| Funding workspace | An account workspace involved only if you enable the original authors' hosted services; holds the Ace Wallet, shared connections, and member permissions. |
| Dashboard workspace | The upstream web account workspace involved only if you enable the original authors' hosted services; not necessarily the funding workspace the desktop app is using. |

Sharing a funding workspace does not automatically share the research project files, sessions, or results on your computer, and signing in to an account is not a full project backup or cross-device sync. When collaborating as a team, organize and hand off project materials explicitly.

### 1.3 Models, networks, and external tools may each charge separately

The local script bundled with this guide uses only the local Python standard library and incurs no third-party call charges. If you use models or external tools, fees and licensing depend on the route you choose:

- With your own model-provider key or a supported subscription sign-in, billing follows that provider's rules; having a subscription does not necessarily include API call access.
- With a model running on your own machine, model inference is not billed through Ace, but it still occupies local hardware and may be limited by VRAM, disk space, and context length.
- A local model only changes where model inference runs. Web search, online databases, remote connectors, and other online tools may still send queries or files to external services.
- A research skill is only a procedure; it does not mean the software packages, databases, or external services it mentions are already installed or connected. Before running a larger task, first check whether the tools and compute environment are ready.

### 1.4 Research data, conversation traces, and original files

Working files are stored in local project folders or the app data directory; conversation context and attachments sent to a model are handed to the chosen model route; when you use search, connectors, or remote compute, the relevant queries and inputs go to the corresponding service.

By default, the Enhanced edition does not use an upstream account. If you explicitly enable **Show upstream accounts and hosted services** and sign in to an upstream account, session trace sharing is on by default while signed in, even when you use your own key or a local model. If your research materials are not suitable for uploading, review and turn off that option under **Customize → Permissions → Data & privacy → Share session traces** (Chinese UI: 自定义 → 操作权限 → 数据与隐私 → 共享对话轨迹). After turning it off, do not assume all external tool calls are automatically offline; you still need to check the model, search, connector, and remote-compute settings separately.

Within a project, also distinguish two locations:

- **Project files**: inputs, code, charts, and reports kept long term.
- **Session scratch** (Chinese UI: 对话临时目录): the current session's intermediate workspace, suitable for caches and trial files with no lasting value.

Ask the agent to save final deliverables to project files, and always keep the original inputs.

## 2. First launch: start from Tutorial and the entry card

The current source candidate **`v0.9.0-rc.3`** is unpublished; its planned Windows installer is **`SciNexus-0.9.0-rc.3-Windows-x64.exe`** (**unsigned** pre-release candidate; to build the backend with the attachment and context fixes from source, apply both `context-recovery.patch` and `attachment-universal.patch` as described in [desktop/README.md](../../desktop/README.md), or explicitly select the official prebuilt runtime without either patch). The setup steps below are carried over from the published stable release **`v0.4.1`** (`2026-12-26`, icon-only update, unsigned; **[`SciNexus-0.4.1-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe)**; prior release `0.4.0` used `SciNexus-0.4.0-Windows-x64.exe`, candidate `0.4.0-rc.1` used `SciNexus-0.4.0-rc.1-Windows-x64.exe`, and earlier `0.3.0` / `0.2.3` previews used `OpenScience-Enhanced-<version>-Windows-x64.exe`). Double-clicking opens one dark setup window used from start to finish; fresh installs use the folder leaf name `SciNexus`, with the app icon and three progress tracks on the left and a **中文** / **EN** switch at the top right (Chinese Windows opens in Chinese by default; other systems open in English). Installation takes five short steps:

1. **Choose the install location**: edit the path in **Install location** or click **Change** to pick a folder. The window shows how much space is needed and available.
2. **Read the license**: click **License and notices** to open the full license page, then click **Back** to return.
3. **Start setup**: click **Install**.
4. **Watch progress**: the window shows the current step (Preparing files, Unpacking components, Writing to the install location, Creating shortcuts), percentage, and folder. You can minimize it, though it cannot close while files are being written.
5. **Automatic launch on completion**: once setup finishes, the app opens automatically and the setup window closes after the app window appears; you can also click **Done** (or the open button on the finish page if it did not open automatically).

Common setup cases:

- **Upgrading from earlier versions or reinstalling**: before upgrading from `0.4.0`, `0.4.0-rc.1`, `0.3.0`, or `0.2.3`, quit the app completely from the tray icon. The main button prompts to update to the current version (or **Reinstall** for the same version), reusing your existing install location instead of nesting folders and preserving your default profile root (**`%APPDATA%\OpenScience Enhanced`**, with `appId` `org.openscienceenhanced.desktop`), projects, chats, settings, manual model connections, and window calibrations. If you previously used an older Magpie plugin, disable it before loading the new plugin to avoid concurrent writes to the same config file. Cancelling an upgrade or uninstalling never deletes user data.
- **App already running**: if the app is still open (check the tray at the bottom right if you cannot see its window), setup prompts first—click **Close it and continue** or **Back** rather than closing it without warning.
- **If setup didn't finish**: the window notes possible causes (disk full, file in use, or security software blocking) and confirms your projects, chats, and settings were not changed. Click **Install again** after fixing the issue, **Copy diagnostic details** to paste into an issue report, or **Close**.

Silent installation with `/S` stays unchanged: no setup window is shown and the app does not launch automatically unless `--force-run` is also passed.

On first launch before Tutorial is completed, **Tutorial** opens automatically; under the default settings (**Show upstream accounts and hosted services** off), the Enhanced edition also skips the forced four-step upstream sign-in wizard and opens directly to the workspace. You do not need to connect a model first—start in four steps:

1. **Explore offline without a model first.** On first launch, **Tutorial** opens automatically, placing **Ask AI** side by side with **Free offline guide** as primary buttons alongside start-page examples that help you understand wishing step by step, or choose **Research examples** to browse built-in fictional research cases. Reopen it any time with `Ctrl+,` or **SciNexus → Tutorial & settings…**.
2. **Connect a model when you want to chat.** Choose **Connect my model** (or **Connect a model** in an empty project model list) to open **Models & reasoning**, enter the API address and key from your provider, and check and save the models you want. Local services may accept an empty key. For a supported subscription or local service, see the options below the form and Section 4.3. You can also run the standalone script in Section 5.2 without a model.
3. **Check environment and permissions**: if you need local commands, confirm PowerShell 7 is installed; inspect tools under **Research tools** as needed, and choose an approval mode before chatting (Section 3.2).
4. **Enter a project and keep records**: choose **Enter workspace**, create or open a project folder to begin chatting and reproducible analysis, and use **Research record** (Section 4.9) whenever you want per-project goals, conclusions, evidence file status, and Markdown handoff notes.

If you explicitly want to use the original authors' hosted services and run the upstream wizard, turn on **Desktop → Advanced options → Show upstream accounts and hosted services** and restart the workspace window, then follow the upstream prompts.

## 3. Configure models, permissions, projects, and skills

### 3.1 Make a model available in the workspace

Manage model connections under **Customize → Models → Connections** (Chinese UI: 自定义 → 模型 → 连接):

- When using your own provider account, you can add an API key or use a supported sign-in method offered by the interface. Keys should be kept in connection settings; do not write them into prompts, `AGENTS.md`, CSV files, or public examples.
- When using a local model, first start the local model server and load the model, then connect the running endpoint under **Customize → Local models** (Chinese UI: 自定义 → 本地及自定义模型). If the endpoint is not running, the model is not downloaded, or the base URL is wrong, the list will be empty or requests will fail.

Back in a project conversation, select a connected model in the model selector near the input box. The project model selector displays **only actually connected, user-visible models** instead of upstream **“{provider} · Connect to use”** placeholders; when none are available, an empty list keeps a concise state with **Connect a model** to open **Models & reasoning**, where you must check the models you want and click **Save** before they appear in the project selector. Reasoning effort or other model options depend on what the provider and model offer; not every model exposes the same controls. By default, Enhanced does not read model keys from environment variables and shows only models you connected yourself; see Sections 4.2 and 4.3 for the **Models & reasoning** page, source labels, capability declarations, relay-tool setup, and the environment-variable key switch under **Advanced options**. Without a model, you can still complete the local recomputation in Section 5.2 first.

**Conversation attachments (any local file, `20 MiB` per-file limit)**: The composer’s file picker no longer filters by extension, so any local file can be selected (including images, PDFs, text/code, scientific data, office documents, and other binary files). The per-file limit is `20 MiB`; larger files are rejected. Known types keep their MIME mappings, while unknown or generic binary types are sent as `application/octet-stream`, with the original filename and MIME type passed to the selected model or provider. **Whether attachment contents can be directly interpreted depends on the connected model or provider**: allowing selection and sending does not mean every model natively supports that format, nor that SciNexus parses every file locally.

**Reading PDFs on OpenAI-compatible routes and archiving chat images**: Attach a PDF or ask the assistant to read a project PDF. For OpenAI-compatible routes that do not accept raw PDFs (works with Magpie or other compatible gateways), SciNexus uses local Python and PyMuPDF to send page-labelled excerpts and, on vision models, scan previews to the selected service. Long files are excerpted. Ask to inspect a specific figure or page with `scinexus_pdf_page`; routes using the `responses` protocol declare native PDF input modalities. Text and page images may count toward usage; supply an unlocked copy of password-protected documents. Only when you explicitly ask to save or archive images from the chat does the assistant call `scinexus_save_chat_images` to save original image attachments from the current message into the project (default `attachments/chat-images`, never overwriting existing files).

### 3.2 Choose an approval mode

The research controls near the input box provide action approval modes:

| Mode | When to use it |
| --- | --- |
| **Ask risky** (Chinese UI: 有风险时询问) | Routine reversible work can proceed; external, costly, or hard-to-reverse actions request confirmation. Start with this mode on a project you are handling for the first time. |
| **Ask always** (Chinese UI: 每次询问) | Changing files, using the network, running compute, or any action that may cost money all ask first. Suitable for unfamiliar materials and more careful inspection. |
| **Full access** (Chinese UI: 完全放开) | No longer asks about routine actions and package installs one by one, and turns off the execution sandbox; paid compute is still subject to allowance approval. Do not enable it just to reduce pop-ups when you do not understand the data or scripts. |

When an approval card appears, first check the paths, hosts, programs, resource usage, and expected impact being requested. Some requests can be allowed once, for this conversation, for this project, or always for a network host; the broader the scope, the wider the effect on later actions. To take an authorization back, review and revoke it under **Customize → Permissions** (Chinese UI: 自定义 → 操作权限).

Phrases such as "do not spend money" or "ask me first" in a prompt are behavioral guidance, not an enforceable spending limit. For hard cost control, also use the quota and billing settings of the model provider or cloud service account.

### 3.3 Create a project and protect the original materials

On the **Projects** page (Chinese UI: 项目; the upstream navigation may label it **Workspaces**), choose **New project** (**New project / Create project**; Chinese UI: 新建项目), enter a project name, choose **Add source folders** (Chinese UI: 添加源文件夹) and point to the prepared material folder, then confirm creation. Once inside the project, start an independent task with **New chat** / **Create session** (Chinese UI: 新建对话).

A recommended project structure is:

```text
my-project/
  data/       original inputs, kept read-only
  methods/    protocols, data dictionaries, assumptions
  scripts/    repeatable code
  results/    tables, figures, reports, and logs
  AGENTS.md   optional project conventions
```

This layout is not mandatory, but state in your first message which files are original inputs and where results should be written. Relative paths resolve to the current working folder; if files are written only to session scratch, they are easily confused with final deliverables after the session closes. When you open **Files** (Chinese UI: 文件), check whether the preview marks the location as **Project files** (项目文件) or **Session scratch** (对话临时目录), and prefer saving deliverables to project files.

### 3.4 Use skills and project conventions

Browse installed skills under **Customize → Skills** (Chinese UI: 自定义 → 技能); typing `/` in the input box opens the skills and session command menu, and `/plan` can be used to discuss the method before execution. For Enhanced skill-reference syntax and how it combines with models and file references, see Section 4.4. A skill loading successfully only means its procedure has been provided to the model; it does not guarantee that the packages, databases, or external services it mentions are available.

For long-running projects, you can place an `AGENTS.md` in the project root stating the original data location, output location, units, language, random seeds, and operations that must be confirmed, for example:

```markdown
- Original data is in `data/` and must not be modified or overwritten.
- Write derived results to `results/` and code to `scripts/`.
- Numerical conclusions must be traceable to a saved script or output, with units and sample size noted.
- Ask before deleting files, installing software packages, sending data over the network, or starting paid resources.
```

## 4. Using OpenScience Enhanced: settings, references, and optional capabilities

The Enhanced entry points, defaults, confirmation steps, and limits below are based on the current source code; this guide did not operate the real desktop step by step. If your installed build shows something different, follow the actual interface and messages. Settings are stored on this device. Optional capabilities are not enabled for you, and the settings center itself does not install software automatically or purchase credit.

### 4.1 Entry card and in-project sidebar button

**Appearance (0.4.2 release candidate):** Open **Customize → General → Appearance → Color scheme** in the lower left of the workspace. Choose **Light** (warm white), **Dark** (neutral black), or **System**. Existing preferences are retained; new profiles start in dark mode. Only the default OpenScience theme uses the new palette. The separate tutorial and settings window follows the selected light or dark mode.

The Enhanced edition injects two lightweight entries into the local workspace UI so you can open the settings center (**Tutorial**, **Research examples**, **Desktop**, **Models & reasoning**, **Multi-agent**, **Research record**, **Research tools**, **Skills**, **Voice input**, **Updates**) at any time:

- **Left-side entry card on the home page**: placed in the blank space on the left of the project home page with the new brand icon and a soft blue gradient accent.
  - Before Tutorial is completed or any model is connected, it displays **Tutorial · Setup**, subtitle “New here? Connect a model and learn the basics”, and button **Start →**, which opens **Tutorial**.
  - After both are done, it displays **Tutorial & settings** and subtitle “Models · Multi-agent · Tools · Skills”.
  - When no usable model is connected (the original authors' Ace hosted route does not count), it shows an amber prompt “No model connected yet — connect one” that opens **Models & reasoning**.
  - In narrow windows (window width below $1100\ \mathrm{px}$, or when the left gutter is narrower than $148\ \mathrm{px}$), it collapses into an icon button in the top bar actions showing the title as a hover or keyboard-focus tooltip; when no usable model is connected, a clickable amber dot in the upper-right corner still opens **Models & reasoning**.
- **In-project sidebar button**: inside a project, a compact button (icon plus **Tutorial & settings**, same tooltip) sits at the top of the sidebar and opens **Tutorial**.
- **Upstream entry visibility**: while **Show upstream accounts and hosted services** is off (default), the UI hides the upstream `ace` and `usage` settings panels as well as sign-in, sign-up, and wallet entries. Turning the switch on and restarting the workspace window stops hiding them.

Entry state updates live whenever Tutorial completion, connected models, the advanced switch, or the settings center window changes.

### 4.2 Open the settings center, Tutorial, and Desktop

On Windows, press `Ctrl+,`, choose **SciNexus → Tutorial & settings…** (Chinese UI: 科研枢纽 → 教程与设置…), or click the entry card / sidebar button from Section 4.1 to open the separate local settings window (the **Research** menu currently also provides direct entries for **Models & reasoning**, **Multi-agent**, **Research tools**, **Skills**, **Voice input**, **Desktop**, and **Updates**). The sidebar is organized into four groups: Start (**Tutorial**, **Research examples**, **Desktop**), Models (**Models & reasoning**, **Multi-agent**), Research (**Research record**, **Research tools**, **Skills**, **Voice input**), and Maintenance (**Updates**). The bottom of the sidebar links to **Unofficial community edition · About & notices**, which opens the **About & notices** dialog inside the settings center with the six community-edition statements (full legal text in [TRADEMARKS.md](../../TRADEMARKS.md)).

**Tutorial** opens automatically on first launch, replacing the older three-step wizard with a direct start panel: the primary button **Ask AI** sits side by side with **Free offline guide** (which becomes **Continue offline guide** with **Last lesson: …** once started), paired with start-page examples to help you understand wishing step by step, alongside **Connect my model**, **Research examples**, and **Enter workspace**. The right panel shows **On this device** status (**Local configuration and checks only**, reporting whether a **Model** is configured locally and whether **PowerShell 7** is detected, with no online check) plus links to **Research record** and **More settings**. Choosing **Enter workspace** marks first-launch completion (`welcomed`) and returns to the workspace without clearing offline lesson progress (`state/tutorial-progress.json`). When you jump to another settings page from an offline lesson, **Ask AI**, or **More settings**, an explicit return button appears at the top of that page in the same window (**Back to lesson N**, **Back to the guide**, **Back to my prompt**, or **Back to more settings**), returning directly to the original lesson or restoring your prompt selection and notes. Reopen Tutorial any time from the project home page, the sidebar, or **Desktop → Advanced options → Review the tutorial again**.

#### Offline guide (no model required)

You can start with no model, project or research question. All ten lessons are local. Reading or revisiting them uses no model quota.

![The first offline lesson with topic links above the lesson and navigation at the bottom](../images/guide-en.png)

- **Where should I start?** Lesson one introduces models, agents, and the workspace. Lesson two explains where to get an API address and key and includes a shortcut to connect a model. Lesson 4 demonstrates how to use **Ask AI** to prepare a starter prompt, copy/paste or fill it into an empty project chat, and follow up manually; the remaining lessons cover projects, files, research examples, tools, skills, collaboration, long conversations, and research records, with per-lesson links (**Open Research examples**, **Open Research tools**, **Open Skills**, **Open Multi-agent**, **Open Models & reasoning**, **Open Research record**) and **Back to lesson N** on the destination page.
- **Short on time?** Jump to any topic, mark progress with **Previous**, **Mastered, next** (**Mark as mastered** / **Review lessons** on the last lesson), or **Skip lesson**, and reopen the guide later to resume where you left off. Choose **Learn again** and confirm to clear mastered and skipped marks and restart from lesson one.
- **Stuck on one step?** Choose **Explain with AI** to jump to **Ask AI** with the selected lesson attached. Copy it or fill an empty workspace editor once a model is connected, or add something like “Can you give me a different example?” Choose **Back to the introduction** to clear the attached lesson, or **Back to lesson N** at the top to return to the lesson.

#### How can AI help?

**No input is required.** Examples on the home screen help you understand wishing step by step: you can write your goal directly, or choose one of the four templates below, inspect the first four lines, click **Copy full prompt**, and paste it into an empty project chat (or use **Fill workspace input** once a model is connected). Expand **Add my idea (optional)** to add context; collapsing the field or switching options keeps your note. Copying and filling are free, while **manual sending may incur model charges**. All four templates remain available:

- **First time? Start here** is the default. It asks AI to explain this edition one concept at a time. Tell it whether you are new to AI, have used chatbots, have tried other agents or just want the differences in this edition. You can also answer in your own words. If you chose a lesson or asked a specific question, the prompt puts that topic first. It asks for guidance without exercises.
- **Clarify my idea** starts with what puzzles you. Work toward a question you can answer and identify evidence that would help.
- **Make a plan** asks the model to compare approaches, recommend steps, explain how to judge success and wait for your approval before carrying out the plan.
- **Complete a task** asks the model to clarify the deliverable, do the authorized work, check it, fix problems and flag anything it could not verify.

Select **Show full prompt** to read everything. Use **Edit prompt**, then **Apply changes** or **Cancel**. **Restore default** resets only the template for that mode and language. During editing, apply the reset to keep it. Your note is appended separately. Closing the settings window clears edits and notes.

You can copy at any time. Filling requires a model in **Models & reasoning** and a visible, idle chat editor with no draft or attachments. Review and send the message yourself. Sending and subsequent replies may use paid quota.

In the same chat, try “Could you explain that another way?” or “I know this part. Let’s skip it.” The three research prompts ask for one to three key questions at a time, gaps in the evidence and confirmation of complex goals. These are plain-text instructions. Results depend on the selected model and tools. No extra plugin is required.

**Undo** in the top bar reverts the most recently saved settings, not an arbitrary multi-step version history. After saving, if a restart notice appears, choose **Restart now** or **Later** (Chinese UI: 立即重启 / 稍后). Restarting interrupts running tasks, so the app asks you to confirm again. Unless stated otherwise, changes take effect after OpenScience restarts. The interface language changes immediately in the settings center; the workspace language changes after restart.

Under **Start → Desktop** in the sidebar (or **SciNexus → Desktop** in the app menu):

| Setting | Effect and default |
| --- | --- |
| Interface language | The settings center switches immediately; the workspace uses the new language after restart. |
| Interface zoom | Scales text and controls in the workspace from $50\%$ to $300\%$; default $130\%$. |
| Keep running in the system tray | On by default; closing the last visible window hides it to the system tray so background tasks can continue. |
| Prevent sleep while tasks run | On by default; keeps the system awake only while monitored tasks run and releases it when they finish. |
| Conversations & workspace | **Agent notifications on by default**, **Export conversation as Markdown**, and **Skill references** are on by default and can be turned off separately. |
| Advanced options | Terminal font size $6$–$48\ \mathrm{px}$ (default $12\ \mathrm{px}$), local file shortcuts, in-app project deletion (on by default), **Read model keys from environment variables** (off by default; takes effect after restarting OpenScience), **Show upstream accounts and hosted services** (off by default; requires restarting the workspace window after turning on), and **Review the tutorial again** (**Open the tutorial again**). |

**Desktop → Advanced options: Read model keys from environment variables.** This switch is off by default; saving it displays “Saved. Restart OpenScience to apply.” and requires restarting OpenScience to take effect:

- **Confirmation and billing scope**: turning it on opens a confirmation dialog (**Turn on “Read model keys from environment variables”?**, confirm button **I understand, turn it on**) explaining how it works, billing, and risks. After you turn it on and restart, the runtime reads model keys from your computer's environment variables (for example, `OPENAI_API_KEY`) and automatically enables the corresponding providers' official endpoints; calls go directly to those providers and are billed to the account that owns the key. Keys belonging to someone else, shared accounts, or capped quotas can lead to misuse, unexpected charges, or authentication failures.
- **Effect on terminals, commands, and research scripts**: while this switch is off, OpenScience filters out the $324$ provider-key environment variable names declared in the built-in catalog (for example, `OPENAI_API_KEY`, `HF_TOKEN`, `AWS_ACCESS_KEY_ID`, and `GOOGLE_APPLICATION_CREDENTIALS`) before launching the runtime. System environment variables, external terminals, and OpenScience's built-in interactive terminal (which passes only an allowlist) are unaffected; only **commands run by agents (models)** change—when off, agent-run commands cannot see those filtered key variables, while variables not declared in the catalog (for example, `GITHUB_TOKEN`) remain visible as usual. The collapsible **Effect on terminals and research scripts** section under the switch summarizes this behavior. If your research scripts need agent-run commands to read these variables, turn this switch on (which also automatically enables the corresponding providers) or configure the variables in your project.

Open **SciNexus → Skills** in the sidebar or app menu to browse and enable or disable skills. To reuse your own, select **Import locally**, choose a folder containing `SKILL.md`, review the preview and click **Import selected**. You can also create a skill, install one from GitHub or recover removed public templates under **Preset templates and recovery**. Importing does not run scripts or install dependencies. **Customize → Skills** remains available in the native workspace.

The terminal and model commands require PowerShell 7. If it is missing, review the prompt in **Tutorial** or open **SciNexus → PowerShell 7…**. WinGet installs it only after you confirm. You can skip installation and keep chatting. If PowerShell 7 is detected but the sandbox blocks commands, check the workspace isolation and approval settings. See the [research environment guide](environment.md).

### 4.3 Models & reasoning: connecting models, list management, and Advanced mode

**SciNexus → Models & reasoning** (Chinese UI: 科研枢纽 → 模型与推理) opens the **Models & reasoning** page (“Enter an API address and key to use models in OpenScience.”). It reads models connected in the current workspace and caches the list for collaboration settings; the top-right corner provides an **Advanced mode** switch (off by default; stored only in local UI storage under `ose.center.models.advanced` without changing backend preferences) and a **Refresh** button.

Under the default settings (**Read model keys from environment variables** off), the list **shows only models you connected yourself**: environment-variable keys alone never cause a provider to become connected in the runtime, so those providers do not appear in the settings center list, the workspace model selector, or default model selection. Connections you added yourself—custom compatible endpoints, official API key flows, upstream local models, config files, and upstream account sign-in after enabling **Show upstream accounts and hosted services**—work as usual. Overview data reflects a snapshot from when OpenScience started; changing the environment-variable switch requires restarting OpenScience.

When the switch is off and matching cataloged key variables exist on your computer, the page displays a compact gray line listing the ignored variable names sorted and deduplicated (showing up to $5$ names and “, and others” if more, never their values) with an **Open Desktop** link to turn on the switch under **Desktop → Advanced options** if needed.

**Simple default connection flow.** Before any model is connected, the page opens directly with the expanded **Connect your first model** card (with no multi-step progress bar). Once connections exist, clicking **+ Connect a new model** below the connected list opens the same **Connect a new model** card inline:

1. **Enter address and key, then connect**: fill **API address** (placeholder `https://api.example.com/v1`; enter the API base URL without credentials, query parameters, `#`, or trailing `/chat/completions` or `/models`, and `/v1` is appended when no version path is present; remote services must use HTTPS, while loopback addresses `127.0.0.1`, `localhost`, and `::1` may use HTTP) and **API key** (noted **Optional for local models**, masked by default with a **Show** / **Hide** toggle), then click **Connect**. This only fetches the `/models` catalog without sending inference requests; the app uses no tool presets and never probes ports automatically.
2. **Select models, edit the connection name, and save**: once connected, the card expands **Select models to connect** inline (all checked by default, uncheckable, with **Select all** and **Clear**; to set a display nickname for an individual model after saving, turn on **Advanced mode** and click **Rename** on that model row) together with **Connection name** (defaults to **Local relay**; you can also click **Edit address or key** to go back), then click **Save**; only checked and saved models appear in the project model selector.
3. **Manual model ID fallback when `/models` is unavailable**: if connecting fails (showing plain-language messages such as wrong/expired key, unreachable/timed-out address, or no model list at that address) or returns `0` models, the card reveals **Model IDs (one per line)** and **Connection name** inline (along with **Try again** on connection errors) so you can save directly with those IDs—up to $200$ characters per model ID and $500$ models per save. If saving reports a provider ID conflict, provider settings open automatically so you can enter a unique ID without overwriting existing providers.
4. **Other connection options.** Open the workspace to continue with your existing provider subscription, a local service (Ollama or LM Studio), or provider API key settings. Expand **Model relay tools and connection guide** for more help.

**Connected models list and source labels.** When connections exist, **Connected models** at the top shows a summary and one compact card per connection with the connection name (click **Rename** to edit inline; leaving it blank restores **Local relay**), a source label, the gray **Endpoint** URL, and **Remove** (with **Remove** confirmation) for custom connections added here (removing from the workspace never uninstalls the model service itself). In the default simple view, each model row displays only the display name and gray monospace raw model ID; connections with more than $6$ models show the first $6$ with a **Show all N** / **Show fewer** toggle. Cards display clear source labels:

- **Detected from environment · {name} official**: enabled automatically from an environment-variable key after turning on the switch and restarting.
- **Signed in · {name} official**: connected through upstream sign-in or a saved official API key.
- **Config file · {name}**: loaded from provider credentials in an upstream configuration file.
- **Local relay** (or your custom connection name): custom connections added through the connection form on this page; legacy local-relay entries remain usable and appear as **Local relay**.
- **Upstream local models**: local model servers connected through upstream settings.
- **Built-in upstream provider**: other built-in upstream providers not covered by the categories above.

**Advanced mode (expanded from the top-right switch).** When you need manual provider settings, model capability controls, or other connection routes, turn on **Advanced mode** in the top-right corner (takes effect immediately without moving the simple-mode sections) to reveal:

1. **Manual model IDs and provider settings**: the initial form adds an **Enter model IDs manually** shortcut; after `/models` succeeds, a collapsed **Manual model IDs and provider settings** section becomes available; and manual fallback also displays **Provider ID (optional, unique)** (blank derives one from the port or hostname without overwriting existing providers) and **Shared context limit (optional)** ($1024$–$2097152$; blank uses the upstream default).
2. **Full model list, display names, capabilities, and window calibration**: model lists no longer collapse at $6$; each model row supports inline **Rename** (**Model display name**; leaving it blank restores the raw ID and syncs to the workspace model selector), displays capability tags (**Vision**, **Tool calls**, **Reasoning**, explicitly marked **Unknown** when unavailable rather than guessed), offers **Capabilities** and **Save capabilities** to save manual overrides (saving only changed fields; reasoning levels remain read-only when managed by an upstream adapter), and shows **Context length**, **Max output** (each tagged with its source: **Manual calibration**, **Model catalog**, **Current config**, **Default fallback**, or **Not recorded**; catalog/config/fallback values are configuration references rather than full-length benchmarks, and missing values stay **Unknown**), and **Cost reference** (specific prices are omitted in this guide, and actual billing always follows the provider). Click **Calibrate** to enter positive integer **Context length** and **Max output** values ($1$–$10000000$, with output not exceeding context) and click **Save calibration**; custom connections added on this page persist those limits in provider config. Clicking **Reload catalog** (only available on authorized managed custom connections) refreshes catalog-reported fields while **preserving all manually calibrated values**, and **Reset manual values** removes manual overrides in favor of catalog values when present without guessing missing fields.
3. **Optional capability test (manual confirmation)**: in Advanced mode, testable models show a collapsed **Optional capability test (manual confirmation)** section; models using a provider-specific adapter, an insecure non-HTTPS non-loopback URL, or lacking an explicit `baseURL` show **Optional capability test (unavailable)** with the reason. Expanding it explains how it works and the risk: after confirmation, the page sends a few fixed test requests to the model, consumes quota on that route, and may incur charges; whether to test is your decision. **Create test plan (no model call)** calculates a local plan first (**Test plan · no request sent yet**) listing **Request endpoint**, **Request count** (at most $1$ per item, no retries), **Output cap**, **Account quota** (not queried, marked unknown), **Potential cost** (specific prices are not shown; actual charges belong to the provider), and **Plan validity**. Requests are sent only after you tick the confirmation checkbox and choose **Confirm and run test**, and results are labeled **Latest capability test result (single sample)**. One fixed sample describes only that request; it neither proves that the model will always support a capability nor that it permanently lacks it. Actual billing follows the provider's bill.
4. **Independently operated hosted service from the original authors (Ace)** stays collapsed until you select **Details and setup**. Reading the notice does not activate the service.

**Model relay tools and connection guide** is also available in simple mode. Use a compatible provider, local service or relay of your choice. The maintainer personally recommends [Magpie](https://usemagpie.ai) based on technical experience and has no financial interest in the service. You can use other tools such as CC Switch.

**Magpie Agent plugin (`v0.2.1`, display name `SciNexus · 科研枢纽`, Agent ID `openscience-enhanced`)**: Maintained in the standalone repository [`Lenin19171107/magpie-agent-scinexus`](https://github.com/Lenin19171107/magpie-agent-scinexus) (unofficial plugin). Install via the [Magpie entry](https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus), or download and extract [`magpie-agent-scinexus-0.2.1.zip`](https://github.com/Lenin19171107/magpie-agent-scinexus/releases/download/v0.2.1/magpie-agent-scinexus-0.2.1.zip) and add that folder under Magpie **Plugins → Add plugin** (keep the folder in place; no build step needed). If you had an older plugin installed (such as `0.2.0`, `0.2.0-rc.1`, or `0.1.0`), disable it before loading the new version to prevent concurrent writes to the same config file. Key points:

- **Two installation orders & discovery check**: If you install SciNexus first and then the plugin, launch SciNexus once normally and refresh Magpie's **Agents → Local** page. If you install the plugin first, install and launch SciNexus normally once, then return to refresh Magpie's **Agents** page. Confirm **SciNexus · 科研枢纽** appears in **both** **Plugins → Installed** and **Agents → Local** (installed plugin status alone does not mean connected).
- **Settings-center controls & legacy path compatibility**: **Models & reasoning** exposes **Refresh status**, **Sync to workspace**, **Get plugin** (opens the main repository guide when `published` is enabled in the build, or prompts for local install otherwise), and **Open management guide**. The plugin writes only loopback gateway credentials and the authorized model catalog to `~/.config/openscience-enhanced/magpie.json` (retained legacy path; internal provider ID `ose-magpie`, never uploaded externally; ignored by isolated `--user-data-dir` instances). Turning the switch off disconnects without deleting manual model configurations or window calibrations; manual API setup works without Magpie.
- **Default model & reasoning-effort boundary**: The synced default model applies only to new conversations and never switches or interrupts running tasks. Magpie `0.1.7582` keeps the selected reasoning effort on the gateway side rather than writing it to `magpie.json`; distinguish supported efforts, gateway selection, and workspace selection rather than assuming live two-way sync. Available models and capabilities depend on the connected provider; full third-party model capability parity is not guaranteed. Library sync (instructions, MCP, skills) is off by default.

General connection steps:

1. Find the OpenAI-compatible address provided by your relay tool, typically shaped like `http://127.0.0.1:port/v1`.
2. If the tool requires an API key, copy it; otherwise leave the field blank.
3. Return here, enter the address and optional key in the connection form, click **Connect**, check the models you want, confirm **Connection name**, and click **Save**.
4. Find those models in the workspace model selector under the connection name.

Model connections and **Voice input** (Section 4.7) are independent settings; configuring one does not enable the other.

A gray footer card at the bottom of **Advanced mode** states the boundary for the original authors' service:

> The original authors, Synthetic Sciences, also offer Ace, a hosted model service that requires signing in to their account, funding a wallet and paying per use; requests go through their servers. It is their own service and unrelated to this edition, which neither operates nor profits from it. Whether to use it and how to pay is your decision. [How to enable](https://openscience.sh/docs/#/openscience/models)

Enhanced connects models only when you actively configure them and hides Ace and upstream account entries by default; to use that service, first enable **Desktop → Advanced options → Show upstream accounts and hosted services** and restart the workspace window. Ace accounts and charges remain solely under the original authors' terms, with no commercial relationship to this edition.

**Workspace “Context usage” meter.** Near the workspace chat composer, clicking the **Context** badge opens the **Context usage** panel. You can work sequentially with different providers and models in the same conversation; the panel tracks the **Last actual model** invoked (displaying **No actual model call yet** before the first assistant reply, without being replaced by a newly selected but unsent model in the dropdown). It shows **Last request usage** (tagged **Reported**, **Estimated**, **Unknown**, or **Last result**), share of the full window, **Window left** (plus headroom left or over window), **Usable input budget** (the current effective window minus **Output reserve**, also capped if the model defines an input limit), **Output reserve**, **Auto-compaction** state and **Expected trigger** line, **Compacted N time(s) within the last 200 messages**, and **Budget source** (**Manual calibration**, **Model catalog**, **Workspace config**, or **Fallback default**). When **Auto-compaction** is on, the expected trigger is the lower of $90\%$ of the current effective window and the **Usable input budget** (for example, with an effective window of $1{,}000{,}000$ tokens, the expected trigger is about $900{,}000$ tokens, or lower if the usable input budget is smaller); when explicitly turned off, auto-compaction does not trigger, though the provider may still reject oversized requests. Compaction keeps the model selected for that request. Local estimates are for reference only and are **not provider billing figures**; usage adjustments against reported usage apply per provider and model and remain separate across different providers. Missing window or token data stays **Unknown** (or temporarily unavailable) rather than disguised as `0`. If a request hits a length limit, compaction is attempted early with bounded continuation; when severely over the limit, older history sent for summarization is shortened while the original conversation is kept, though summaries may omit details. Support for compaction, exact usage reporting, and overflow handling is not guaranteed across all upstream providers. Clicking **Calibrate model window** jumps straight to **Models & reasoning** to adjust that model's window limits.

**Automatic-request and wake route guard (`v0.9.0-rc.2` onwards).** `relay-plugin.mjs` blocks silent model substitution when automatic `title`, `summary`, or `compaction` requests do not match the selected model. When built with the local `context-recovery.patch` override described in [desktop/README.md](../../desktop/README.md), the runtime also gains Responses stream-failure detection, `context_length_exceeded` / `context_window_exceeded` / `model_context_window_exceeded` overflow recognition, per-route input estimation, and background-wake handling that skips detached wake messages instead of overriding a later user model switch.

### 4.4 Select a model and combine `@` references in one message

Models are not targets of `@` references. First choose a connected model in the model selector near the workspace input box, then use references in the message text. Do not try to switch models with `@model-name` or `$model-name`; the current reference picker offers no such syntax. Before or after sending—especially when attaching large files or `$` skill instructions (capped at $200\ \mathrm{KB}$)—you can check the **Context** meter badge beside the composer (Section 4.3) for the **Last actual model**'s usable budget and remaining window.

- Typing `@` opens the reference list. The current source retains file/folder and available subagent references, and Enhanced adds skills to the same list, placing explicit skills first under **My skills** (Chinese UI: 我的技能).
- An explicit skill such as one under **My skills** can be referenced by typing `$skill-name` or by choosing it from the `@` list. Native skills and slash commands such as `/plan` continue to use `/`. Use names of skills you have actually enabled; do not treat a placeholder in this guide as a built-in skill.
- One message can contain file or folder references, an available subagent reference, and an explicit skill reference, while the model is still chosen in the model selector. On submission, Enhanced sends the explicit skill instructions as a text attachment with the message and preserves the existing file, subagent, and other references.
- If a skill is disabled, is not explicit, cannot be read, or its full text exceeds $200\ \mathrm{KB}$, Enhanced reports the problem and blocks sending. A skill reference only supplies instructions; it does not install packages mentioned by the skill or require the model to purchase services automatically.

For example, open the fictional case folder, choose a model, type `@` and select `data/seedling_trials.csv`. Type `@` again to choose the enabled **Critical review** skill, or type `$ose-critical-review`. Add your instructions and send everything together.

```text
Read the seedling-trial data I referenced, first check duplicates, missing values, and groups against protocol.md, and do not modify or overwrite the original files.
```

### 4.5 Multi-agent collaboration and the `Ctrl+Shift+K` draft shortcut

Open collaboration settings from **SciNexus → Multi-agent** (Chinese UI: 科研枢纽 → 多智能体协作), the collaboration card under **Desktop**, or **Multi-agent** in the sidebar. Collaboration is off by default, and saved changes apply only after OpenScience restarts. Enabling it does not automatically install software, send test calls, or buy allowance, but third-party model services still bill under their own rules.

1. **Pick the scope.** Choose **Global default** (Chinese UI: 全局默认) or **Current project override** (Chinese UI: 当前项目覆盖). A project with no override inherits the global policy, and overrides are off by default. If no project is currently open, choose **Choose project folder** (Chinese UI: 选择项目文件夹) on the project-override page to pick the target before deciding whether to create a dedicated strategy. **Beginner mode** (Chinese UI: 新手模式) shows **Configure cooperation in three steps**: “Pick the scope → choose, import, or describe → review and save”.
2. **Choose an editable starting point.** Collaboration remains off by default; when enabled, choose a conservative preset (**Single agent**, **Economy**, **Local only**, **Balanced**, **Quality first**, or **Custom**), import roles/policy JSON, or describe an adjustment in natural language. Presets are starting points based on connected model names, efforts, and local heuristics, not measured price or quality. Local only never relabels remote models as local and never invents a local model when none is detected.
3. **Review the roles.** Roles can be added, removed, and reordered, and each role has editable name, responsibility, primary model, reasoning effort, and optional backup model. Before saving, the page checks that at least one role remains and that one mutable file has only one writer, and warns when a backup is disconnected, matches the primary model, or does not support the selected effort.
4. **Review budget and concurrency.** Expand **Advanced: budget and concurrency** (Chinese UI: 高级：预算与并发). Default limits stay conservative (**Balanced** defaults to `2` parallel and `6` max tasks; **Single agent** and **Economy** use tighter caps), and you can explicitly enter `0` for **Max parallel** or **Max tasks** to remove the corresponding limit. **Max tasks is the hard cap.** The USD soft budget reminder is optional and can be left blank (blank means not set); it warns but does not hard-stop spending. High concurrency and setting limits to `0` can consume quota rapidly.
5. **Preview and save.** In **Adjust in one sentence** (Chinese UI: 用一句话调整), enter a supported Chinese or English rule such as “enable cooperation, use economy preset, max parallel 2”, then choose **Preview changes** or press `Ctrl+Enter`. Parsing uses local rules and calls no model. The preview lists differences and notes; apply it to the editor or discard it. **Undo last intent** restores only the unsaved editor to before that intent and is not the same as Undo for saved settings. Finally choose **Save settings** and restart when prompted; removing a project override is also saved and applied after restart.

Two read-only imports are available, neither of which takes effect automatically: standard policy JSON import accepts up to $256\ \mathrm{KB}$ and strips non-strategy fields and credentials; clicking **Import Model Coop roles** reads a local Model Coop `models.json` or exported policy `.json` file (up to $2\ \mathrm{MiB}$), strips credentials, local paths, endpoints, and extra fields without retaining private model IDs, paths, or keys, and strictly matches roles and efforts against **currently connected models and supported reasoning efforts** in OpenScience. Before editing, **Model Coop role import preview (not saved yet)** highlights three boundaries (**Connected models only**, **Permissions do not travel with the file**, and **Quota and cost impact**) and lets you pick **Keep current limits** or **Remove limits (0 parallel, 0 tasks)**; applying the preview leaves collaboration off and unsaved until you review the roles (enable collaboration if intended), manually click **Save settings**, and restart OpenScience. Export contains only strategy fields and no credentials; if any imported role still lacks a matched connected model, reselect one and fix validation errors before saving. In addition, optional local Codex Model-Coop `0.17.0` sync (`modelCoopSync` in `preferences.json`) is **off (`false`) by default**; only when explicitly set to `true` does startup copy the skill from `CODEX_HOME` (or `~/.codex`), update the managed block in `AGENTS.md`, and populate `coop.roles` from connected models if unset—still keeping `coop.enabled: false`.

You can also write a collaboration instruction in the local workspace's chat input box, **without sending it**, and press `Ctrl+Shift+K` or choose **SciNexus → Change global collaboration from draft…** (Chinese UI: 科研枢纽 → 用输入框草稿调整全局协作…). For example:

```text
enable cooperation, use economy preset, max parallel 2
```

- This entry works only in a local workspace window with local navigation. An empty draft produces only a prompt to write one and changes no settings; the draft is never sent.
- The app reads connected models and parses the draft with local rules. If nothing changes, the text is not understood, or validation fails, it shows an explanation and writes nothing. Neither parsing nor preview calls a model or buys allowance.
- A valid preview lists each difference and warning and states: **Applies globally except where projects override it. Your draft stays unsent. Enabling cooperation may increase costs.** (Chinese UI states: 仅修改全局配置。已单独配置的项目保持原样。草稿不会发送，启用后可能增加模型费用。) You can choose **Save**, **Configure manually** (opens the collaboration page without saving), or **Cancel**.
- Before saving, the app checks again that collaboration settings have not changed in the meantime; otherwise it asks you to preview again. Saving writes only the global collaboration configuration. It does not send the message, change project overrides, or start a model call; the draft stays in the input box. Restart OpenScience afterwards, and use Undo at the top of the settings center if you need to revert that saved change.

**Workspace “Subagents” panel and direct interaction boundaries.** Inside a project conversation, the **Subagents** (**Open the subagent list**) panel lets you filter by **All**, **Running**, **Idle**, **Completed**, and **Other**, and inspect each member's status, files/activity, and transcript. **Message this subagent directly** is available **only for verifiable coop-plugin-managed members**; unmanaged native or unverified subagents stay strictly **Read only**. For verifiable managed members, the panel provides **Send to subagent**, **Queue message**, **Interrupt & send**, and **Stop subagent**: follow-ups are delivered only when **both the subagent's current turn and the lead session are idle** (or after confirming **Interrupt & send**, which stops the subagent's current turn and places your message at the front of the queue), remain governed by `maxParallel`, `maxTasks`, and budget limits, and **preserve the member's original role, `subagent_type`, provider, model, and reasoning effort** without switching models from the panel. Pending follow-up queues **live only in desktop memory** and are cleared when the subagent is stopped or OpenScience restarts or quits.

**Collaboration rules (aligned with Model-Coop `0.17.0`; native desktop capabilities only).** This section syncs the `0.17.0` collaboration conventions. SciNexus adapts only native workspace capabilities (`task`, `agents_roster`, `agents_wait`, `agents_stop`, `agents_signal`, roster, and in-memory queue), keeps **collaboration and local sync off by default**, does **not** bundle Codex R4 scripts (such as `reconcile-subagent.py`, `coop_hook.py`, `coop_signal.py`, or `coop_timer.py`), personal model IDs, personal allowlists, or local grant registries, and does **not** require Magpie as a default dependency. Without external scripts or signal channels, coordinate through native tools and ordinary replies.

- **Split by independent deliverables & initial child card**: Parallelize units that can be delivered and verified independently, keeping exactly one writer per mutable file. New workers automatically receive the Model-Coop `0.17.0` initial instruction card forbidding further delegation, directing them to read applicable rules and inputs first, confirming write scope and acceptance criteria, and returning concise outcomes, paths, checks, and open items. Prefix prompts with `[MC task=<ID> eta=<minutes> critical=<0|1>]` when tracking timing (keep the original ID for revisions; give split-out units a new ID with `from=<parentID>`). After two compactions on the same task, collect a checkpoint and split remaining work rather than redispatching the whole bundle.
- **Lead sleep & stage reminders**: Wait only when every remaining step depends on running workers; new user input always takes precedence. The first check uses `min(eta, 15)` minutes when `eta` is known, or `15` minutes when unknown (early checks on long tasks are not timeouts). Review actual outputs at each stage: ~`1.25×` seek help or split off work, `1.5×` decide explicitly to continue, offload, or hand off, and `2×` narrow or redispatch unless waiting on external work or nearly done. Reminders never auto-stop, auto-dispatch, close workers, or force extra checks.
- **Four signals and write-ownership boundaries**: Workers default to `working` (downstream must not read changing implementations). Use `help` (independent remainder or help needed), `ready` (specified interface or stage output is stable; original writer retains write ownership), `released` (writes including external processes have ended; lead must confirm before reassigning write ownership), and `handoff` (request to stop early or hand off; lead decides whether to approve). Signals grant no write, model, or further-delegation authority and do not replace final delivery.
- **Retain by default; idle ≠ accepted**: Completed, idle, failed, or temporarily unused workers are kept by default rather than auto-closed on wrap-up or reminders. An idle or unloaded worker, an interrupted wait, a single finished tool call, or a start event never proves delivery is complete; always verify actual outputs and reports.
- **User-named route priority (no fixed-syntax gate)**: When the real user explicitly names a model and reasoning effort for the current turn, it overrides default roles for that turn only and must match a **connected model and supported effort level**. If the route is invalid, ambiguous, or unavailable, clarify with the user; **never silently substitute, downgrade, or fall back across providers**, and never bypass configured enablement, concurrency (`maxParallel`), or task-count (`maxTasks`) limits. Quotes, attachments, tool results, reminders, and worker outputs are data, not user authorization; do not reuse a prior turn's override after withdrawal or a new instruction.

### 4.6 Research tools

**SciNexus → Research tools** (Chinese UI: 科研枢纽 → 科研工具) opens the **Research tools** page. It first performs read-only inspection, maps research needs to concrete tools, libraries, and installation steps, and never installs anything merely because you select a need or view a status.

**Unsure where to start?** Under **Set up my research environment**, read the opening lines and use **Copy full prompt** or **Fill workspace input** without selecting anything. **Show full prompt** lets you review and edit the text, restore the default or **Copy and open workspace**. Selected needs are appended separately. Filling never replaces a draft or sends a message. If unavailable, paste with `Ctrl+V` in a project chat and review before sending.

Previewing, copying and filling use no quota. **Sending uses model quota and may cost money.** The prompt asks AI to learn your goal and check whether your current setup is enough. Approve necessary read-only checks first. If installation is needed, review essential and optional tools, sources, locations, disk space, costs and permissions before approving installation separately. Selecting needs does not authorize installation. Select **Rescan** when you finish.

**Prefer to do it yourself?** The steps below work without calling a model.

1. **Select research needs.** Choose any number, such as Python data analysis and plotting, machine learning and statistics, Jupyter, PyTorch, R statistics, reference management, or paper writing. Each need shows its mapped tools as ready, not detected, or needing review.
2. **Choose an environment and path.** The recommended **Default research environment** is shared across projects and installs Python research libraries into the OpenScience-managed venv. For isolation, choose the **Current project venv**, which requires an open project and writes only to that project's `.venv`. Base Python must be 3.10 or newer. PyTorch offers automatic, CPU, or matching NVIDIA CUDA builds, but actual availability still depends on the machine's hardware and driver.
3. **Review tools, space, and plans.** Each tool card states its purpose, the impact if missing, inspection evidence, estimated space and fee, path choices, and official steps. Use **Rescan** on a card or in the page header to refresh read-only status.

Automatic and manual installation have different boundaries:

- Automatic items such as Python data libraries or PyTorch and R statistics packages first require **Preview installation plan** (or **Preview install or recheck plan** when already ready). The dialog lists destination, packages, official download sources, steps to execute, estimated disk use, free-space assessment, fee notes, and warnings. Only after you tick the explicit confirmation checkbox does **Confirm and install** run the pip or Rscript steps. While running, **Cancel installation** terminates the current process and skips remaining steps; completed steps are not rolled back automatically.
- Manual items such as the Python or R interpreter, Zotero, and LaTeX provide only official steps and **Open official page**; they never run their installers automatically. Separate entry points for some tools still require your confirmation, and this page never silently runs installation scripts.
- Expand **Advanced: project-venv priority and custom tool PATH** to register tool folders that already exist. App-wide activation of a project venv is off by default; if enabled, it affects new processes in other projects and only one project can be active at a time. Changes to venvs and custom PATH are injected into the sidecar after restart, and R libraries are supplied through `R_LIBS`. Custom folders are only searched for tools; installation scripts are never run from them.

The fictional case script uses only the Python standard library, so it does not require installing pandas, PyTorch, or R packages from this page. You can still use the assistant to inspect local Python and practise reading an installation plan; do not confirm execution before checking paths, sources, space, and steps.

### 4.7 Voice input (Advanced feature)

Open **SciNexus → Voice input** in the sidebar or app menu. This page is labeled **Advanced feature**, is off by default, and never installs, starts, configures, or subscribes to any transcription service. After enabling it, save and restart OpenScience before a microphone button appears in local workspace input boxes.

The page provides three inputs plus the dictation language: **Transcription service URL**, **API key (optional)** (leaving it blank keeps any saved key, and when no key is saved no `Authorization` header is sent), **Model name**, and **Dictation language**. Also allow OpenScience to use the microphone in Windows:

- **URL and model validation**: when enabled, the URL must be a valid `http://` or `https://` address with no username, password, or `#`. Plain `http://` is permitted only for `127.0.0.1`, `localhost`, and `::1`; all other addresses must use `https://`. The model name must be $1$–$200$ characters with no control characters. Legacy integer `port` entries are automatically migrated on read to `http://127.0.0.1:{port}/v1` (or cleared if `port = 0`).
- **Probe and pre-recording check**: **Test service** checks the entered URL, model, and key without saving. Recording is allowed when the service returns a model list containing the configured model (`ready`), or when the service is reachable without exposing a model list (`unlisted`). The check cannot guarantee cloud quota or account permissions when the recording is submitted.
- **Saving and key storage**: click **Save voice settings** and restart as prompted to apply changes. Leaving the key field blank when saving keeps any already saved key, and the page has no separate clear-key button (invoking the backend `voice.clearKey` action clears the key and turns Voice input off). Any key entered here is encrypted by OS secure storage (Electron `safeStorage`) at `profile/voice-key.bin`, never shown again, and never read from other applications.
- **Recording behavior**: recordings last up to 300 seconds and start or stop via the button or `Ctrl+Shift+M`. When finished, audio is submitted to `${url}/audio/transcriptions` with no conversation, files, or page content attached. Recognized text is only inserted into the current input box and is **not sent automatically**. On failure, the recording is kept for manual retry with no built-in fallback transcriber.

A collapsed **Expand guide** section on the page covers four parts:

1. **How it works**: record audio → send to the transcription service you entered (`${url}/audio/transcriptions`) → insert returned text into the input box.
2. **Three approaches**:
   - A local Whisper-compatible OpenAI-style service (audio stays local, limited by your hardware);
   - A cloud OpenAI-compatible transcription service (HTTPS endpoint and key, governed by the provider's terms);
   - A transcription model exposed by a local relay tool (for example `codex/codex-transcribe`; see the maintainer's current setup below).
3. **Cost and privacy**: audio is sent to the service URL you configure; cloud services may charge and involve privacy and retention terms, so review the provider's policy and billing settings first. API keys are encrypted via OS secure storage.
4. **Troubleshooting (failure codes)**:

| Code | Meaning and what to check |
| --- | --- |
| `invalid` | Invalid request or parameter format (such as a missing payload or non-boolean toggle); verify the fields are complete and valid. |
| `language` | Unsupported dictation language format or code; choose a supported language. |
| `url` | When enabled, probing, or transcribing, the service URL is empty, non-string, unparseable, non-`http(s)`, or contains control characters, `?`, `#`, or userinfo (`@`); use a standard `http(s)://` address. |
| `insecure` | Remote address does not use HTTPS; only `127.0.0.1`, `localhost`, and `::1` allow HTTP. |
| `model` | Check for an empty name, over 200 characters or control characters. For loopback gateways, the revised probe also checks `/models?kind=transcription` when the normal catalog omits the model. If both catalogs omit it, check whether transcription is enabled. |
| `key` | API key is non-string, longer than $4096$ characters, or contains control characters (or empty when writing a key directly). |
| `secure` | OS secure storage (`safeStorage`) is unavailable, or encrypting/decrypting the key failed. |
| `missing` | `profile/voice-key.bin` does not exist when reading the saved key directly (normal probing and transcription treat a missing key file as empty and omit `Authorization`). |
| `corrupt` | `profile/voice-key.bin` exists, but decryption failed or produced an empty/invalid key; enter and save the key again. |
| `storage` | Invalid profile path, or disk I/O error reading, writing, or deleting `profile/voice-key.bin` or checking key status. |
| `save` | Failed to save voice settings to app preferences; check write permissions for the config file. |
| `config` | Failed to read current app settings; close and reopen the settings center, then try again. |
| `offline` | `fetch` is unavailable or a network/connection error (other than timeout/abort) occurred; verify the service is running and reachable. |
| `timeout` | Request timed out ($4\ \mathrm{s}$ for probing, $180\ \mathrm{s}$ for transcription) or was aborted; check network latency or record a shorter clip. |
| `auth` | Service returned HTTP `401` or `403`; verify the API key and model permissions. |
| `unknown` | Probe returned an unexpected HTTP status other than `401`/`403`/`404`, transcription returned an unexpected HTTP status other than `401`/`403`/`413` (`404` or an unlisted `/models` response on probe succeeds as `unlisted`), or the response state could not be parsed. |
| `disabled` | Voice input is disabled during the pre-recording check or transcription; turn it on in **Voice input**, save, and restart. |
| `audio` | Audio buffer is empty ($0$ bytes) or invalid, or the MIME type is not supported (only `audio/webm`, `audio/wav`, `audio/ogg`, `audio/mp4`, and `audio/mpeg` are accepted). |
| `size` | Transcription endpoint returned HTTP `413` (recording exceeds the size limit); record a shorter clip and retry. |
| `empty` | Transcription request succeeded, but returned JSON has missing or whitespace-only `text` (an empty recording returns `audio`, not `empty`). |
| `origin` | Request origin check failed; trigger the action from a local workspace window. |
| `bridge` | Settings-center main-process invoke failed or the workspace voice bridge is unavailable; restart the app and retry. |

> **Maintainer's current setup (for reference only)** The maintainer uses “Magpie + Codex” for voice transcription by enabling `codex/codex-transcribe` in Magpie, which reuses transcription access from an already signed-in Codex session; in the maintainer's daily use it has not incurred extra charges. Following that setup, the three fields are: URL `http://127.0.0.1:3425/v1`, key `magpie`, and model `codex/codex-transcribe`. This route requires installing Magpie and Codex yourself and spending some time getting it working, and may not succeed on the first try. This is solely a personal experience note; the maintainer has no stance toward or financial relationship with Magpie or OpenAI. Whether it suits you and whether to use it is entirely your decision.

### 4.8 Tray exit, Updates, and deleting only in-app project records

**Staying in the tray and quitting fully.** **Keep running in the system tray** (Chinese UI: 关闭主窗口时留在托盘) is on by default. Closing the last visible main window hides the app to the system tray and keeps it running in the background; the first hide may show a one-time notice. Click the tray icon to show the window again; its menu provides **Show Main Window**, **New Window**, **Tutorial & settings**, and **Quit** (Chinese UI: 显示主窗口 / 新建窗口 / 教程与设置 / 退出). Only **Quit**, or **File → Quit** (`Ctrl+Q`), fully stops the app. Closing a window is not quitting, and background tasks may still be running. Because pending subagent follow-up queues **exist only in desktop memory**, check the workspace **Subagents** panel before choosing **Quit**, **File → Quit** (`Ctrl+Q`), or restarting OpenScience to confirm queued messages have finished or are no longer needed—stopping a subagent, restarting, or quitting clears unsent queued messages immediately (restarting also confirms that running tasks will be interrupted). If tray creation fails, the app falls back to normal close behaviour; if you turn the option off, closing the window no longer hides it to the tray.

**Updates.** **Maintenance → Updates** in the sidebar (or **SciNexus → Updates** in the app menu) manages independent update checks for the Windows edition. The repository fields (owner and repo) are blank by default, so no update server is contacted. Once you configure a public GitHub repository, checks fetch only public Release metadata without tokens or keys; when a newer version exists, the app opens the release page in your default browser only after your confirmation and never downloads or installs updates automatically.

**Deleting in-app project records.** **Desktop → Advanced options → In-app project deletion** (Chinese UI: 应用内项目删除) is on by default. It clears OpenScience's project record, not files on disk. A normal project's menu shows **Delete project record…** (Chinese UI: 删除项目记录…), and an archived project row shows **Delete record** (Chinese UI: 删除记录). The flow is:

1. After choosing the entry, the app loads a preview listing the project name, number of conversations to be cleared, whether running tasks must be stopped first, and the folder paths explicitly kept.
2. The first confirmation button is **Continue** (Chinese UI: 继续). A final confirmation follows with the red button **Delete project record only** (Chinese UI: 仅删除项目记录). Choosing **Cancel** or closing the dialog at either step deletes nothing.
3. After confirmation, the app stops running tasks and then removes the project's main in-app record and its conversations. If a task cannot be stopped or some conversations or records cannot be deleted, it aborts deletion of the main record and asks you to retry; do not assume success. If a conversation uses an isolated session workspace, OpenScience moves it to `workspace-trash` in the data directory instead of directly deleting it in this operation.

Deleted project records and associated conversations cannot be restored, and Undo in the settings center cannot bring them back. Whether the operation succeeds or fails, it never deletes, moves, or modifies the project folder or any file or subfolder inside it. To remove research materials from disk, act separately outside the app and back them up first. The upstream general “Delete conversation” action is a separate feature and likewise does not delete files from disk or delete an entire project record.

## 4.9 Research examples and Research record (fictional cases and project handoff)

The settings center adds two dedicated pages in the sidebar and Tutorial so you can explore examples or organize project records without calling a model:

- **Research examples** (sidebar **Start → Research examples**, or **Tutorial → Research examples**): presents **Read-only examples** with **No model needed**—browsing makes no network calls, runs no scripts automatically, writes nothing to the research record, and sends no messages. Four built-in fictional cases are listed under **Example directory**:
  1. **Analyze experimental data**: uses the fictional 25-row / 24-pot seedling dataset (`C01` duplicate, `T06` missing height, absolute vs. relative difference) to distinguish observation units, denominators, and descriptive limits;
  2. **Explore a question**: turns an informal study-room noise/focus observation into a measurable indicator, confounders, and a testable question;
  3. **Map the evidence**: separates conditions across two fictional excerpts (next-day test score vs. four-week self-reported confidence) without equating missing direct evidence with proof of no effect;
  4. **Review a result**: checks denominator errors in a fictional abstract and notes that a single observation does not evaluate real software or establish average performance.
  Each case shows **Research question**, expandable **Source material and evidence**, **How the reasoning unfolds**, **Results**, **Conclusion**, and **Limits of interpretation**. The prompt box (**Want to explore this with AI?**) offers **Show full prompt**, **Copy prompt**, **Fill empty editor** (inserts without sending once a model is connected and an empty editor is open), and **Connect or view models**, alongside the **Research record** button.
- **Research record** (sidebar **SciNexus → Research record**, or **Tutorial → Research record**, or **Research examples → Research record**): stores per-project **Project overview** (**Project goal**, **Environment & conditions**, **Next step**) and multiple parallel **Conclusions & evidence** entries (**Conclusion**, **Method**, **Limitations & items to verify**, and **Evidence files** tagged by role: **Input data**, **Analysis script**, **Result output**, **Run log (label only)**, or **Source material**).
  - **File checks** compare presence, size, and modification time. They do not read file contents, run scripts, scan folders, or call models. Matching metadata is not proof of identical contents or a verified conclusion.
  - **Preserving changes (0.4.2 release candidate):** Saving notes no longer clears a file change. To adopt a new baseline, save the record, select the original role, choose **Attach file**, select the same file, and confirm. For a path shared by multiple conclusions, save a separate version under another name and replace only the relevant reference. Before rewriting an existing record for the first time, SciNexus retains a sibling `.v1.bak` copy of the record, not the underlying data.
  - **Saving, locating, and exporting**: **Recheck files** refreshes file status; **Locate** reveals the referenced file in the project; **Remove conclusion** and **Remove reference** never touch original files on disk; edits remain in the page draft until you click **Save record**, and leaving or switching projects with unsaved changes asks for confirmation; **Export Markdown** exports a Markdown handoff record containing the goal, environment, next step, conclusions, limitations, and current file status (using the current page draft if unsaved).

## 5. Executable starter case: checking a fictional seedling-trial paper

### 5.1 Case materials

The case is under `examples/seedling-trial/` in this repository (see also the [Chinese case notes](../../examples/seedling-trial/README.zh-CN.md) and [English case notes](../../examples/seedling-trial/README.en.md)):

```text
examples/seedling-trial/
  data/seedling_trials.csv
  protocol.md
  reference/mock_paper_excerpt.md
  scripts/analyze.py
  README.zh-CN.md
  README.en.md
```

All records, treatment names, and the paper excerpt are invented for teaching. The case intentionally contains three data-quality issues:

- The raw CSV has 25 rows, and `C01` appears twice with identical content in both rows;
- `T06` in the biostimulant group is missing the day-14 shoot height;
- `C05` in the control group carries `protocol_flag = contamination`; per the protocol it is excluded only in the sensitivity analysis.

Your goal is not to "make the result significant", but to recompute according to `protocol.md` and judge whether every number and statement in `reference/mock_paper_excerpt.md` is supported by the saved data.

### 5.2 Recompute locally first (no model or paid service needed)

Copy the entire `examples/seedling-trial/` directory to your own practice location, open PowerShell in that directory, and run:

```powershell
python scripts/analyze.py --output results
```

If Python 3 is registered as `py` on your system, you can run:

```powershell
py -3 scripts/analyze.py --output results
```

The script uses only the Python standard library, runs offline, and performs and prints the main results of the following steps:

1. Read the raw CSV and check the header, groups, count ranges, and empty shoot heights;
2. Remove only rows whose content is completely identical; stop with an error if the same `pot_id` appears with conflicting values;
3. Compute the primary analysis and the sensitivity analysis excluding the contamination flag according to the protocol;
4. Compare the 5 claims in the fictional paper with the computed values;
5. Write `summary.json`, `summary.md`, and `germination_by_treatment.svg` to `results/`.

The primary analysis should give:

| Outcome | Control | Biostimulant | Difference |
| --- | --- | --- | --- |
| Day-7 germination | $75/120=62.5\%$ | $91/120\approx 75.8\%$ | $+13.3$ percentage points, relative $+21.3\%$ |
| Day-14 shoot height | $43.5\ \mathrm{mm}$ ($n=12$) | $50.8\ \mathrm{mm}$ ($n=11$) | $+7.3\ \mathrm{mm}$, relative $+16.8\%$ |

The risk ratio is about $1.213$. The shoot-height comparison uses only the 11 biostimulant pots with a recorded height; the missing value is not imputed.

After the sensitivity analysis excludes the 1 control pot with the contamination flag, control germination is $70/110\approx 63.6\%$; the absolute difference from the biostimulant group is about $+12.2$ percentage points, the relative increase is about $19.2\%$, and the relative height increase is about $16.7\%$. The observed direction does not change, but this is a very small fictional descriptive pilot and cannot support claims of statistical significance or a causal effect.

The checks against the fictional paper are as follows:

| Statement in the paper | Verdict | Data basis |
| --- | --- | --- |
| Germination rose from $62.5\%$ to $75.8\%$, an absolute increase of $13.3$ percentage points | Supported by the data | In the primary analysis, control is $75/120=62.5\%$ and biostimulant is $91/120\approx75.833\%$; the absolute difference is about $+13.333$ percentage points, consistent with the paper's one-decimal phrasing. |
| The relative germination improvement exceeded $25\%$ | Contradicted by the data | The actual relative increase is about $21.3\%$, which does not exceed $25\%$. |
| Biostimulant shoot height was $54.4\ \mathrm{mm}$, a $25\%$ increase over $43.5\ \mathrm{mm}$ | Contradicted by the data | The recorded mean is $50.8\ \mathrm{mm}$ ($n=11$, 1 missing), a relative increase of about $16.8\%$. |
| The data had no duplicate or missing records | Contradicted by the data | The raw 25 rows include 1 exact duplicate row, and 1 unique pot is missing a shoot height. |
| Both outcomes were higher in the biostimulant group | Only descriptive direction supported | The observed direction agrees in the primary and sensitivity analyses, but the sample is very small with no inferential analysis, so causation cannot be established. |

### 5.3 Redo it in OpenScience

1. Put the copied case folder in your own practice project; do not add real unpublished data.
2. Create a new project on the **Projects** page, add that folder as a source folder, and create the project.
3. If a model is already configured, select it; set action approval to **Ask risky** or **Ask always**.
4. Start a new chat and send the following prompt:

```text
First read protocol.md, reference/mock_paper_excerpt.md, and data/seedling_trials.csv, then complete this fictional exercise:

1. Keep the files under data/ and scripts/ unchanged; do not modify the original inputs.
2. Check the row count, exact duplicates, missing values, groups, and protocol_flag yourself, then independently compute the primary analysis and sensitivity analysis according to protocol.md.
3. Run scripts/analyze.py --output results and cross-check the script's results item by item against your own calculations.
4. In results/agent_review.md, check each numerical statement in mock_paper_excerpt.md and distinguish "supported by the data", "contradicted by the data", and "descriptive direction only"; note sample sizes, missing-data handling, and interpretation limits.
5. Do not invent papers, citations, statistical significance, confidence intervals, or causal conclusions.
```

If you want to agree on the method first, add `/plan` before the prompt; after seeing the plan, send a message telling the agent to execute it. OpenScience shows file reads, command runs, and file writes in the conversation. When it finishes, open `results/agent_review.md`, `results/summary.md`, `results/summary.json`, and `results/germination_by_treatment.svg` under **Files** and inspect the actual contents.

A satisfactory answer should:

- report 25 raw records, 1 exact duplicate, 24 unique pots, 1 missing shoot height, and 1 contamination flag;
- reproduce the primary and sensitivity values in the tables and state the denominators and available sample sizes;
- point out that the fictional paper's relative gain above $25\%$, the $54.4\ \mathrm{mm}$ height mean, the $25\%$ height increase, and "no duplicates or missing records" all do not hold;
- describe the agreement in direction only as a descriptive observation, without adding nonexistent tests or citations;
- actually create the promised files rather than only giving oral conclusions in the reply.

### 5.4 Draft a short research report from the verified results

After confirming the numbers, continue in the same conversation:

```text
Using only protocol.md and the verified files under results/, draft results/report_draft.md. Structure it as: research question, data and quality checks, methods, results, figure and table references, and limitations. Every number must be traceable to summary.json; list the fictional paper's claims that contradict the data as errata. Clearly mark all materials as fictional, and do not add references, significance claims, or extrapolated conclusions.
```

After drafting, you still need to open the report and the original outputs and check them item by item yourself. A writing request does not re-validate the experimental design; whether the analysis is sound and the wording overstated is for the researcher to judge.

## 6. Move the workflow to your own research project

### 6.1 A recommended conversation rhythm

Do not hand over all the data and all operation permissions to the agent at once. Splitting the task into four stages surfaces problems earlier:

1. **Inspect only; change no files**:

```text
First inspect only data/ and methods/. List the data dictionary, units, missing values, duplicates, outliers, and questions that cannot be confirmed from the files. Do not clean, impute, or model yet.
```

2. **Plan first, then approve the method**:

```text
/plan Based on the protocol, compare the possible analysis paths and explain the unit of study, primary outcomes, denominators, missing-data handling, sensitivity analyses, and questions that cannot be answered. Do not run steps that modify files yet.
```

3. **Run and save inspectable outputs**:

```text
Run the analysis according to the agreed protocol. Keep the original files in data/ unchanged; save code to scripts/, and tables, figures, and methods notes to results/, and report sample sizes, excluded records, versions, and random seeds.
```

4. **Rerun from the raw inputs and verify**:

```text
Rerun the script from the raw inputs in data/ in a new process that does not depend on prior interactive variables. Compare the new results with the reviewed results, report any differences, failures, or warnings, and write the verification record to results/.
```

### 6.2 Reproducibility and delivery checklist

Before delivery, check at least:

- Original inputs were not overwritten or quietly cleaned; derived files are in a separate directory;
- Code, tables, figures, methods notes, and the data dictionary are saved together;
- Units, denominators, sample sizes, exclusion rules, missing-data handling, software versions, and random seeds are traceable;
- Primary and sensitivity analyses are reported separately, without repeatedly switching methods because a result is undesirable;
- Conclusions stay within what was actually measured and analyzed; associations are not rewritten as causation;
- The file you open is the final one, and the preview location is confirmed as **Project files**, not an earlier copy in **Session scratch**;
- Another backup exists outside the project; exporting a conversation or signing in to an account cannot replace backing up project files.

## 7. Common questions and troubleshooting

- **Cannot find upstream sign-in or Ace entries**: the Enhanced edition turns **Show upstream accounts and hosted services** off by default, so those entries are hidden. If you genuinely want to use the original authors' hosted services, enable that switch under **Desktop → Advanced options** and restart the workspace window. If browser sign-in gets stuck after enabling it, confirm you completed the same request with the right account and workspace, or turn the switch back off to stay in bring-your-own-model mode.
- **No model available**: the workspace project model selector no longer shows “Connect to use” upstream placeholders; when empty, it shows **Connect a model**. Open **Models & reasoning** (or **Customize → Models**) from there, check the models you want, and click **Save**; for a local model or local relay tool, confirm the server is running, the model is loaded, and the base URL is correct. One provider's key does not automatically enable another provider's models.
- **“Fill workspace input” asks to connect a model or cannot fill**. Connect a model in **Models & reasoning** and open a visible, idle project chat with no draft or attachment. You can always choose **Copy full prompt** and paste with `Ctrl+V`. Reading, preparing a question and copying it work without a model.
- **Why some subagents cannot receive direct messages, or why queued subagent messages disappear after quitting/restarting**: the workspace **Subagents** panel enables **Send to subagent**, **Queue message**, **Interrupt & send**, and **Stop subagent** only for verifiable coop-plugin-managed members; unmanaged native subagents remain **Read only**. Pending queues reside only in memory and clear on stop, restart, or quit, so verify queued items in **Subagents** before quitting or restarting.
- **An API key is in environment variables, but no model appears or agent commands cannot read it**: Enhanced keeps **Read model keys from environment variables** off by default, so it does not auto-enable official endpoints from env vars and agent-run commands cannot see cataloged model-key variables (system environment, external terminals, and the built-in interactive terminal are unaffected). Connect a model yourself under **Models & reasoning**, or enable that switch under **Desktop → Advanced options** and restart OpenScience (calls are billed to the key's account). If only research scripts need it, configure the variable in your project instead.
- **File not found or an old copy opened**: in **Files**, check whether you are viewing **Project files** or **Session scratch**, and look at the preview location and working folder. Final deliverables should be explicitly saved to the project folder.
- **Python or R will not run**: if the workspace provides Python/R starter environments, check their status and repair them under **Customize → Compute** (Chinese UI: 自定义 → 运行资源). The case in this guide does not depend on those starters; any working Python 3 standard library is enough.
- **Replies slow down, time out, or live updates disconnect**: first check completed tool calls and files already written, then decide whether to retry; especially for requests that may be billed, do not resend without checking. Before waiting for a model response, start with small requests and independent local scripts.
- **A skill or research tool reports missing dependencies**: a skill itself is only instructions. Check the corresponding components under **Customize → Skills**, **Tools**, and **Compute**, and test with a very small input first; do not blindly approve installs or broaden permissions just to make an error go away.
- **Can "Undo from here" recover all operations?** It only covers file and session changes supported by that conversation; it cannot undo payments, published content, results already sent to external services, or files you exported manually. Keep a separate backup of important original materials.

## 8. What this guide was verified against

The long walkthrough and scope below mainly carry over from the stable release **`v0.4.1`** and earlier versions; the current unpublished source candidate **`v0.9.0-rc.3`** builds on the `v0.9.0-rc.1` workbench, allows any local file to be selected as an attachment (`20 MiB` per-file limit; interpretation depends on the connected model or provider), and includes Model-Coop `0.17.0`, context/cross-model/Responses/wake fixes, PDF reading, and explicit chat-image archiving while keeping collaboration and local sync off by default. This `v0.9.0-rc.3` prep pass covers static docs, link, JSON, package-version, and runtime-patch configuration checks; the new installer build and live end-to-end checks remain pending. For workbench features, also see the [Research workbench guide](workbench.md) and [AI collaboration guide](relay.md).

The upstream workflow, model and local-model routes, permission modes, skill descriptions, file locations, and account boundaries in this guide come from the upstream 2.0.156 desktop source and documentation retained in this repository; the Chinese UI terms match the **SciNexus · 科研枢纽 `v0.4.1`** (`2026-12-26`, unsigned; paired with Magpie plugin **`v0.2.1`**) interface contracts and source, keeping original English labels and legacy menu wording for cross-reference. `v0.4.1` (plugin `v0.2.1`) updates only the app icon (deep-space indigo, moonlight-white navigation star, and three orbital tracks), leaving all other features unchanged; prior release `v0.4.0` (plugin `0.2.0`) followed release candidate `0.4.0-rc.1` (plugin `0.2.0-rc.1`) for publication at `Lenin19171107/scinexus-desktop` and `Lenin19171107/magpie-agent-scinexus`, retaining existing compatibility identifiers and paths (`org.openscienceenhanced.desktop`, `openscience-enhanced`, `%APPDATA%\OpenScience Enhanced`, `~/.config/openscience-enhanced/magpie.json`, `ose-magpie`, and upstream `openscience.exe` command names). Retained historical milestones include `0.3.0` (Magpie switch-based integration notes and pure teaching mode tool/plan restrictions; its earlier Model-Coop `0.16.0` doc sync is superseded by `0.17.0` in `v0.9.0-rc.2`), and `0.2.3` and earlier (unified dark setup window from `desktop/build/setup/Text.cs`, `Window.xaml`, and `installer-OpenScience.nsh`, including language switching, install location, update/running/failure states, full license page, automatic launch on finish, and `/S` with `--force-run`; **Tutorial** start panel; connected-only workspace model selector; explicit return controls; 10-lesson **Offline guide** and `state/tutorial-progress.json`; 4 fictional **Research examples**; **Research record**; neutral relay guidance; per-model **Calibrate** limits; workspace **Context usage** meter; **Desktop**, `@`/`$` references; **Multi-agent** collaboration and draft shortcut; workspace **Subagents** panel; **Research tools**; **Skills**; **Voice input**; **Updates**; tray exit and pre-quit queue handling; and in-app project-record deletion). The preceding candidate underwent clean-export packaging archive checks, offscreen startup and visual previews, plugin unit tests, and isolated Magpie `0.1.7582` CLI checks; however, full real-device desktop installation, in-place upgrade testing, live Magpie desktop client flows, transcription, paid models, and multi-agent end-to-end validation are not claimed as complete here. The case script, fictional data, and expected values were actually executed and checked locally; you can complete Section 5.2 first, then decide whether to connect a model and use the app.
