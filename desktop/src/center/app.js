const ICON_URL = new URL("../splash/brand.svg", import.meta.url).href;
import { WISH_CASES, getWishPrompt, normalizeFillResult, describeFillFailure } from "./wishes.js";
import { createPromptEditor } from "./prompt-editor.js";
import { createStartPanel } from "./start-panel.js";
import lessonsZh from "./prompts/lessons-zh-CN.js";
import lessonsEn from "./prompts/lessons-en.js";

const SVG_NS = "http://www.w3.org/2000/svg";

const PAGE_DEFS = [
  { id: "welcome", group: "start", icon: "compass" },
  { id: "examples", group: "start", icon: "flask" },
  { id: "desktop", group: "start", icon: "monitor" },
  { id: "models", group: "model", icon: "cpu" },
  { id: "coop", group: "model", icon: "network" },
  { id: "research", group: "research", icon: "file-text" },
  { id: "tools", group: "research", icon: "wrench" },
  { id: "skills", group: "research", icon: "layers" },
  { id: "voice", group: "research", icon: "mic" },
  { id: "updates", group: "maintenance", icon: "refresh" },
];

const PAGE_META = new Map(PAGE_DEFS.map((page) => [page.id, page]));
const NAV_GROUPS = ["start", "model", "research", "maintenance"];
const DEFAULT_UI = { zoom: 1.3, terminalFontSize: 12 };
const RESTART_EXEMPT = new Set(["welcomed"]);

const NOTICES = {
  zh: [
    "SciNexus · 科研枢纽是基于 Synthetic Sciences 的 OpenScience 2.0.156 独立维护的 Windows 社区衍生版，非上游官方产品。",
    "本项目是非官方社区版，与 OpenScience 原作者 Synthetic Sciences 无隶属关系，也未获其背书。",
    "OpenScience 名称、原子标志和原版界面设计归 Synthetic Sciences 所有，本项目仅为说明来源而提及，不主张任何权利。",
    "本项目基于 Apache-2.0 许可修改，保留原 LICENSE 和 NOTICE，并标明了改动的文件。",
    "原作者的 Ace 服务由其独立运营，本项目不参与，也不从中获益。",
    "我们尊重原作者的设计和知识产权。权利人提出要求时，我们会及时修改名称、图标或相关内容。",
    "第三方内容各自遵守其许可。",
  ],
  en: [
    "SciNexus is an independently maintained Windows community edition based on OpenScience 2.0.156 by Synthetic Sciences. It is not an official upstream release.",
    "This project is an unofficial community edition. It is not affiliated with or endorsed by Synthetic Sciences, the original author of OpenScience.",
    "The OpenScience name, atom mark, and original interface design belong to Synthetic Sciences. This project mentions them only to indicate provenance and claims no rights to them.",
    "This project is modified under the Apache-2.0 license. The original LICENSE and NOTICE are retained, and modified files are identified.",
    "The original author's Ace service is operated independently by Synthetic Sciences. This project does not participate in it or profit from it.",
    "We respect the original author's design and intellectual property. If a rights holder asks, we will promptly change the name, icon, or related content.",
    "Third-party content remains subject to its own license.",
  ],
};

const STRINGS = {
  zh: {
    lang: "zh-CN",
    productName: "SciNexus · 科研枢纽",
    pages: {
      welcome: "新手教程",
      examples: "科研示例",
      research: "研究记录",
      desktop: "桌面设置",
      coop: "多智能体协作",
      models: "模型与推理",
      tools: "科研工具",
      skills: "技能",
      voice: "语音输入",
      updates: "更新",
      unavailable: "设置页不可用",
    },
    groups: { start: "开始", model: "模型", research: "科研能力", maintenance: "维护" },
    shell: {
      skip: "跳到主要内容",
      sidebarLabel: "设置导航",
      navLabel: "设置导航",
      edition: "科研枢纽",
      local: "本地设置",
      sidebarNote: "更改会保存在本机，重启 SciNexus 后生效。",
      undo: "撤销",
      undoBusy: "正在撤销…",
      undoTitle: "撤销上次更改",
      restartChip: "重启以应用",
      close: "关闭",
      closeTitle: "关闭配置中心",
      footerMeta: "更改保存在本机",
      restartText: "设置已保存。重新启动 SciNexus 后，新的桌面设置与语言会在工作区生效。",
      later: "稍后",
      restartNow: "立即重启",
      restarting: "正在重启…",
      ready: "所有更改已保存",
      saved: "已保存",
      saving: "正在保存…",
      saveError: "保存失败，请重试",
      loadUnavailable: "未能读取本地设置",
      undoDone: "已撤销上次更改。",
      undoUnavailable: "没有可撤销的更改。",
      undoFailed: "无法撤销上次更改：",
      restartFailed: "无法重新启动 SciNexus：",
      closeFailed: "无法关闭配置中心：",
      loadErrorTitle: "无法读取本地设置",
      loadErrorBody: "配置中心没有拿到本机配置，因此暂时不能保存更改。请检查主进程连接后重试。",
      retry: "重试",
      loading: "正在载入本地设置…",
      langGroup: "界面语言",
      langZh: "中文",
      langEn: "EN",
      langZhAria: "简体中文",
      langEnAria: "English",
      aboutLink: "非官方社区版 · 关于与声明",
      aboutTitle: "关于与声明",
      aboutSubtitle: "SciNexus · 科研枢纽 · 非官方社区版（原名 OpenScience 科研增强版）",
      aboutZhHeading: "中文",
      aboutEnHeading: "English",
      aboutFootnote: "完整法律文本见仓库根目录的 TRADEMARKS.md。",
      aboutClose: "关闭",
    },
    shellPrompt: {
      missingTitle: "需要 PowerShell 7",
      restartTitle: "PowerShell 7 已就绪，重启后生效",
      badgeRequired: "环境要求",
      badgeRestart: "需重启",
      missingBody: "命令任务及其交互终端需要 PowerShell 7；普通对话仍可继续，命令任务会停下等待安装。",
      restartBody: (label) => `${label} 已检测到。重启 SciNexus 后，终端和命令任务将使用它。`,
      wingetNote: "确认后由 WinGet 从微软官方源安装 Microsoft.PowerShell 稳定版；安装位置由微软安装程序管理。",
      noWingetNote: "未检测到可用的 WinGet。请按微软官方说明手动安装 PowerShell 7，完成后回到这里重新检测。",
      guideLabel: "打开微软官方安装说明",
      guideUrl: "https://learn.microsoft.com/zh-cn/powershell/scripting/install/install-powershell-on-windows",
      install: "安装 PowerShell 7",
      installBusy: "正在请求确认并安装…",
      installWorking: "请按系统提示确认或完成安装；期间请勿重复操作。",
      installMissing: "尚未检测到可用的 PowerShell 7。普通对话仍可继续，命令任务会继续等待安装。",
      installFailed: "安装操作未能完成。请重新检测，或按微软官方说明手动安装。",
      recheck: "重新检测",
      checking: "正在检测…",
      checkingStatus: "正在重新检测 PowerShell 7…",
      checkFailed: "暂时无法重新检测 PowerShell 7，请稍后再试。",
      skip: "暂不处理",
      skipAria: "暂不处理 PowerShell 7 安装；普通对话仍可继续",
      restart: "立即重启",
      restartBusy: "正在请求重启…",
      restartWorking: "请按系统提示确认是否立即重启。",
      restartFailed: "暂时无法重启 SciNexus，请手动退出后重新打开。",
      later: "稍后",
      laterAria: "稍后重启；暂时继续当前会话",
    },
    errors: {
      moduleTitle: "这一页暂未就绪",
      moduleBody: (name) => `无法载入「${name}」设置模块。其他设置仍可正常使用。`,
      unknownTitle: "找不到这个设置页",
      unknownBody: "请求的页面不在配置中心内。你可以返回桌面设置继续操作。",
      renderTitle: "这一页载入时出错",
      renderBody: (name) => `「${name}」暂时无法显示。可以重试，其他设置不受影响。`,
      details: "技术信息",
      retry: "重试",
      desktop: "前往桌面设置",
    },
    welcome: {
      noticeLine: "非官方社区版，与 OpenScience 原作者无隶属关系。",
      noticeLink: "〔关于与声明〕",
      wish: {
        heading: "向 AI 许愿",
        lead: "选一个开头，复制或填入项目对话。发送后回答 AI 的追问，随时补充或调整目标。",
        badge: "只填不发送",
        choicesLabel: "希望 AI 怎么帮你",
        ideaLabel: "补充我的想法（可选）",
        ideaAdded: "已附上我的想法",
        hideIdea: "收起补充内容",
        ideaPlaceholder: "比如，我有个想法，但不知道怎么判断它是否可行。",
        promptLabel: "展开完整提示词",
        collapse: "收起提示词",
        tooLong: (count) => `提示词超出长度限制，请再精简 ${count} 个字符。也可以把详细材料留到对话里补充。`,
        costBadge: "发送后可能收费",
        costNote: "复制和填入免费。请在工作区检查后手动发送。",
        fill: "直接填入工作区",
        filling: "正在填入…",
        copy: "复制完整提示词",
        copying: "正在复制…",
        modelLink: "去接入模型",
        copySuccess: "提示词已复制。请到工作区输入框粘贴，检查后再手动发送。",
        copyFailed: "复制失败，请手动选中上面的提示词复制。",
        fillSuccess: "已填入工作区输入框。请检查内容后再手动发送。",
        fillError: "未能填入工作区输入框。请复制提示词，在工作区手动粘贴。",
      },
      optionTitle: "按你的节奏，选配能力。",
      optionBody: "不必现在决定。每项能力都在对应设置页中单独确认或调整，未确认前不会替你开启。",
      coopBadge: "选配",
      coopTitle: "多智能体协作",
      coopBody: "让主智能体把可独立完成的子任务交给不同模型或子体，适合并行检索、交叉复核与分工写作。",
      coopHowTitle: "从哪里开启",
      coopHow: "左侧「多智能体协作」页 → 确认角色分工、并发与任务数 → 保存并重启工作区。",
      coopCostTitle: "边界与费用",
      coopCost: "任务数上限是硬限制，预算只是可选的美元软提醒。第三方模型服务仍按其自身规则计费。",
      coopButton: "打开协作设置",
      optionsLabel: "其他可选配置",
      options: [
        { page: "models", icon: "cpu", title: "模型与推理", desc: "查看已接入的模型、推理档位与可用能力。" },
        { page: "tools", icon: "wrench", title: "科研工具", desc: "按需查看本机科研工具与实验环境。" },
        { page: "skills", icon: "layers", title: "技能", desc: "浏览、启用或管理可复用的科研技能。" },
        { page: "voice", icon: "mic", title: "语音输入", desc: "选配语音转写；是否开启与相关参数在语音页配置。" },
        { page: "updates", icon: "refresh", title: "更新", desc: "查看应用更新与相关维护选项。" },
      ],
    },
    desktop: {
      preamble: "调整窗口、界面与工作区行为。更改会立即保存到本机；除另有说明外，重启 SciNexus 后生效。",
      coop: {
        badge: "选配",
        title: "多智能体协作",
        statusOn: "当前已开启",
        statusOff: "当前未开启",
        body: "协作是选配功能：可让主智能体把独立子任务分给不同模型或子体，并按项目控制并发、任务数与预算软提醒。是否开启只在「多智能体协作」页确认，保存后重启生效。",
        button: "前往协作设置",
      },
      display: {
        title: "语言与界面",
        desc: "切换配置中心和工作区的语言，并调整整体阅读尺度。",
      },
      language: {
        title: "界面语言",
        desc: "配置中心会立即切换；工作区在重启 SciNexus 后使用新语言。",
        zh: "简体中文",
        en: "English",
      },
      zoom: {
        title: "界面缩放",
        desc: "整体缩放工作区中的文字与控件（50%–300%，默认 130%）。",
        reset: "恢复默认",
      },
      window: {
        title: "窗口与后台",
        desc: "决定关闭主窗口或任务持续运行时，SciNexus 如何留驻。",
      },
      tray: {
        title: "关闭主窗口时留在托盘",
        desc: "隐藏到系统托盘，让后台任务继续运行；需要完全退出时，从托盘菜单选择“退出”。",
      },
      preventSleep: {
        title: "任务运行时防止系统挂起",
        desc: "检测到工作区有任务运行时保持系统唤醒，任务结束后自动解除。",
      },
      workspace: {
        title: "对话与工作区",
        desc: "按需开启通知、导出和技能引用这些日常增强。",
      },
      notifications: {
        title: "默认开启智能体通知",
        desc: "新会话默认接收智能体通知；仍可在工作区中按会话单独调整。",
      },
      exportMarkdown: {
        title: "导出对话为 Markdown",
        desc: "在“文件”菜单中显示“导出当前对话为 Markdown…”。",
      },
      skillMentions: {
        title: "技能引用",
        desc: "在输入框中使用 $技能名、斜杠命令或选择器引用技能，并把技能说明一并附加到消息。",
      },
      advanced: {
        title: "高级选项",
        desc: "终端字号、文件操作、上游服务与新手教程。",
      },
      terminal: {
        title: "终端字号",
        desc: "调整工作区内嵌终端的文字大小（6–48 px，默认 12 px）。",
        reset: "恢复默认",
      },
      fileReveal: {
        title: "本地文件快捷操作",
        desc: "为本地文件提供打开、在资源管理器中显示和复制路径等操作入口。",
      },
      projectDelete: {
        title: "应用内项目删除",
        desc: "启用受控的项目删除入口；操作前会展示影响范围并要求确认，请谨慎使用。",
      },
      providerEnvKeys: {
        title: "读取环境变量中的模型密钥",
        desc: "默认只显示你在「模型与推理」页面亲手接入的模型。开启后，运行时会读取电脑环境变量里的模型密钥（例如 OPENAI_API_KEY），自动启用对应提供商的官方接口；调用会从该密钥所属账号计费。属于高级功能，由你自行决定。",
        confirmTitle: "开启「读取环境变量中的模型密钥」？",
        confirmBody:
          "开启并重启后，运行时会读取电脑环境变量里的模型密钥（例如 OPENAI_API_KEY），自动启用对应提供商的官方接口。这些调用会直接发往对应服务商，并从该密钥所属账号计费，可能产生费用。",
        confirmExtra:
          "风险：环境中的密钥会被自动使用；如果包含他人、共用或额度有限的密钥，可能导致误用、扣费或认证失败。关闭时智能体执行的命令也看不到这些变量；更改需重启 SciNexus 后生效。",
        impactSummary: "对终端和研究脚本的影响",
        impactBody:
          "关闭时，智能体执行的命令也看不到这些模型密钥变量（例如 OPENAI_API_KEY、HF_TOKEN）。如果你的研究脚本需要通过命令读取它们，可以打开此开关（会同时自动启用对应提供商），或在项目里自行配置。系统和外部终端不受影响。",
        confirmAccept: "我已了解，开启",
        confirmCancel: "取消",
        savedRestart: "已保存，重启 SciNexus 后生效",
        failed: "无法保存环境变量模型密钥设置。",
      },
      upstream: {
        title: "显示上游账号与托管服务",
        desc: "默认关闭。开启后恢复原作者的账号登录入口、Ace 和用量面板。",
        confirmTitle: "开启上游账号与托管服务？",
        confirmBody:
          "原作者 Synthetic Sciences 另提供 Ace 托管模型服务，需注册登录其账号、给钱包充值并按量付费，请求经原作者服务器转发。这是原作者自己的服务，与 SciNexus 无关，本项目不参与运营、不获益；用不用、怎么付费请自行决定。",
        confirmLink: "了解如何启用",
        confirmLinkUrl: "https://openscience.sh/docs/#/openscience/models",
        confirmUse: "在 SciNexus 中需要先打开「显示上游账号与托管服务」才能使用。",
        confirmExtra: "开启后会恢复原作者的账号登录入口、Ace 和用量面板，需要重启工作区窗口才生效。",
        confirmAccept: "我已了解，开启",
        confirmCancel: "取消",
        savedRestart: "已保存。重启工作区窗口后生效。",
        failed: "无法切换上游账号与托管服务。",
        codePrefix: "错误代码：",
        unknownCode: "操作失败，请稍后重试。",
      },
      replay: {
        title: "重新查看新手教程",
        desc: "再次打开新手教程的欢迎与选配说明；不会改变其他设置。",
        button: "重新打开新手教程",
      },
      errors: {
        save: "保存失败，已恢复原值。",
        uiSave: "保存失败，已恢复原值。",
      },
      footnote: "更改会自动保存在本机；需要时可用顶部的“撤销”回退上次保存。",
    },
  },
  en: {
    lang: "en",
    productName: "SciNexus",
    pages: {
      welcome: "Tutorial",
      examples: "Research examples",
      research: "Research record",
      desktop: "Desktop",
      coop: "Multi-agent",
      models: "Models & reasoning",
      tools: "Research tools",
      skills: "Skills",
      voice: "Voice input",
      updates: "Updates",
      unavailable: "Settings unavailable",
    },
    groups: { start: "Start", model: "Models", research: "Research", maintenance: "Maintenance" },
    shell: {
      skip: "Skip to main content",
      sidebarLabel: "Settings navigation",
      navLabel: "Settings navigation",
      edition: "Research Agent Workspace",
      local: "Local settings",
      sidebarNote: "Changes stay on this device. Restart SciNexus to apply them.",
      undo: "Undo",
      undoBusy: "Undoing…",
      undoTitle: "Undo last change",
      restartChip: "Restart to apply",
      close: "Close",
      closeTitle: "Close settings center",
      footerMeta: "Changes saved on this device",
      restartText: "Settings saved. Restart SciNexus to apply the new desktop settings and language in the workspace.",
      later: "Later",
      restartNow: "Restart now",
      restarting: "Restarting…",
      ready: "All changes saved",
      saved: "Saved",
      saving: "Saving…",
      saveError: "Couldn't save. Please try again.",
      loadUnavailable: "Local settings unavailable",
      undoDone: "Last change undone.",
      undoUnavailable: "There is no change to undo.",
      undoFailed: "Couldn't undo the last change: ",
      restartFailed: "Couldn't restart SciNexus: ",
      closeFailed: "Couldn't close the settings center: ",
      loadErrorTitle: "Couldn't read local settings",
      loadErrorBody: "The settings center didn't receive the local configuration, so changes can't be saved yet. Check the main-process connection and try again.",
      retry: "Try again",
      loading: "Loading local settings…",
      langGroup: "Interface language",
      langZh: "中文",
      langEn: "EN",
      langZhAria: "简体中文",
      langEnAria: "English",
      aboutLink: "Unofficial community edition · About & notices",
      aboutTitle: "About & notices",
      aboutSubtitle: "SciNexus · Unofficial community edition (formerly OpenScience Enhanced)",
      aboutZhHeading: "中文",
      aboutEnHeading: "English",
      aboutFootnote: "Full legal text: TRADEMARKS.md in the repository root.",
      aboutClose: "Close",
    },
    shellPrompt: {
      missingTitle: "PowerShell 7 is required",
      restartTitle: "PowerShell 7 is ready — restart to use it",
      badgeRequired: "Environment requirement",
      badgeRestart: "Restart required",
      missingBody: "Command tasks and their terminals require PowerShell 7. Ordinary chat still works; command tasks pause until it is installed.",
      restartBody: (label) => `${label} was detected. Restart SciNexus to use it in terminals and command tasks.`,
      wingetNote: "After you confirm, WinGet installs Microsoft.PowerShell Stable from Microsoft's official source. Microsoft's installer manages the install location.",
      noWingetNote: "WinGet isn't available. Install PowerShell 7 manually with Microsoft's official guide, then return here and check again.",
      guideLabel: "Open Microsoft's official install guide",
      guideUrl: "https://learn.microsoft.com/en-us/powershell/scripting/install/install-powershell-on-windows",
      install: "Install PowerShell 7",
      installBusy: "Waiting for confirmation…",
      installWorking: "Confirm or complete the installation in the system prompt; don't start it again while it runs.",
      installMissing: "PowerShell 7 still wasn't detected. Ordinary chat remains available; command tasks will keep waiting for installation.",
      installFailed: "Installation couldn't be completed. Check again, or install manually with Microsoft's official guide.",
      recheck: "Check again",
      checking: "Checking…",
      checkingStatus: "Checking for PowerShell 7 again…",
      checkFailed: "Couldn't check PowerShell 7 right now. Try again shortly.",
      skip: "Skip for now",
      skipAria: "Skip PowerShell 7 setup for now; ordinary chat remains available",
      restart: "Restart now",
      restartBusy: "Requesting restart…",
      restartWorking: "Confirm or cancel the restart in the system prompt.",
      restartFailed: "Couldn't restart SciNexus. Quit and reopen it manually.",
      later: "Later",
      laterAria: "Restart later and continue the current session",
    },
    errors: {
      moduleTitle: "This page isn't ready yet",
      moduleBody: (name) => `The “${name}” settings module couldn't be loaded. Other settings remain available.`,
      unknownTitle: "This settings page wasn't found",
      unknownBody: "The requested page isn't part of the settings center. Return to Desktop settings to continue.",
      renderTitle: "This page failed to load",
      renderBody: (name) => `“${name}” can't be displayed right now. Try again; other settings are unaffected.`,
      details: "Technical details",
      retry: "Try again",
      desktop: "Go to Desktop settings",
    },
    welcome: {
      noticeLine: "Unofficial community edition, not affiliated with the original OpenScience authors.",
      noticeLink: "〔About & notices〕",
      wish: {
        heading: "How can AI help?",
        lead: "Choose an opening, copy or fill it into a project chat and send it. Answer follow-ups and adjust the goal as you go.",
        badge: "Fills only, never sends",
        choicesLabel: "How you’d like AI to help",
        ideaLabel: "Add my idea (optional)",
        ideaAdded: "My idea is included",
        hideIdea: "Hide my notes",
        ideaPlaceholder: "I have an idea but I’m not sure how to tell if it’s feasible.",
        promptLabel: "Show full prompt",
        collapse: "Collapse prompt",
        tooLong: (count) => `Shorten the prompt by ${count} more character${count === 1 ? "" : "s"}. You can add details in the chat.`,
        costBadge: "Sending may cost money",
        costNote: "Copy and fill for free. Review before sending.",
        fill: "Fill workspace input",
        filling: "Filling…",
        copy: "Copy full prompt",
        copying: "Copying…",
        modelLink: "Connect a model",
        copySuccess: "Prompt copied. Paste it into the workspace input, review it, then send it yourself.",
        copyFailed: "Couldn't copy. Select the prompt above and copy it manually.",
        fillSuccess: "Filled into the workspace input. Review it, then send it yourself.",
        fillError: "Couldn't fill the workspace input. Copy the prompt and paste it in manually.",
      },
      optionTitle: "Add capabilities at your own pace.",
      optionBody: "Nothing needs to be decided now. Each capability is confirmed or adjusted on its own settings page and stays off until you choose it.",
      coopBadge: "Optional",
      coopTitle: "Multi-agent collaboration",
      coopBody: "Lets a lead agent hand self-contained subtasks to different models or subagents for parallel search, cross-checking, and divided writing.",
      coopHowTitle: "Where to enable it",
      coopHow: "Sidebar → Collaboration → confirm roles, concurrency, and task limits → save and restart the workspace.",
      coopCostTitle: "Limits and cost",
      coopCost: "The task limit is a hard cap; the budget is an optional USD soft reminder. Third-party model services still bill under their own terms.",
      coopButton: "Open collaboration settings",
      optionsLabel: "Other optional settings",
      options: [
        { page: "models", icon: "cpu", title: "Models & reasoning", desc: "Review connected models, reasoning efforts, and available capabilities." },
        { page: "tools", icon: "wrench", title: "Research tools", desc: "Review local scientific tools and experiment environments as needed." },
        { page: "skills", icon: "layers", title: "Skills", desc: "Browse, enable, or manage reusable research skills." },
        { page: "voice", icon: "mic", title: "Voice input", desc: "Optional speech transcription; enable it and adjust related parameters on the Voice page." },
        { page: "updates", icon: "refresh", title: "Updates", desc: "Check app updates and related maintenance options." },
      ],
    },
    desktop: {
      preamble: "Adjust window, display, and workspace behavior. Changes save to this device immediately and take effect after restarting SciNexus unless noted.",
      coop: {
        badge: "Optional",
        title: "Multi-agent collaboration",
        statusOn: "Currently on",
        statusOff: "Currently off",
        body: "Collaboration is optional: a lead agent can delegate self-contained subtasks to different models or subagents, with per-project concurrency, task limits, and a soft budget reminder. Enable it only on the Collaboration page; changes take effect after restart.",
        button: "Open collaboration settings",
      },
      display: {
        title: "Language & display",
        desc: "Switch the settings center and workspace language, and tune overall reading scale.",
      },
      language: {
        title: "Interface language",
        desc: "The settings center updates immediately; the workspace uses the new language after SciNexus restarts.",
        zh: "简体中文",
        en: "English",
      },
      zoom: {
        title: "Interface zoom",
        desc: "Scale text and controls across the workspace (50%–300%, default 130%).",
        reset: "Reset",
      },
      window: {
        title: "Window & background",
        desc: "Decide how SciNexus stays available when the window closes or tasks keep running.",
      },
      tray: {
        title: "Keep running in the system tray",
        desc: "Hide to the system tray when the main window closes so background tasks can continue; choose Quit from the tray menu to exit fully.",
      },
      preventSleep: {
        title: "Prevent sleep while tasks run",
        desc: "Keep the system awake while monitored tasks are running and release it automatically when they finish.",
      },
      workspace: {
        title: "Conversations & workspace",
        desc: "Turn on everyday enhancements for notifications, exports, and skill references.",
      },
      notifications: {
        title: "Agent notifications on by default",
        desc: "New sessions enable agent notifications by default; you can still change this per session in the workspace.",
      },
      exportMarkdown: {
        title: "Export conversation as Markdown",
        desc: "Show “Export current conversation as Markdown…” in the File menu.",
      },
      skillMentions: {
        title: "Skill references",
        desc: "Reference skills in the composer with $skill-name, slash commands, or the picker, and attach their instructions to the message.",
      },
      advanced: {
        title: "Advanced options",
        desc: "Terminal size, file actions, upstream services, and the tutorial.",
      },
      terminal: {
        title: "Terminal font size",
        desc: "Adjust the text size in the workspace terminal (6–48 px, default 12 px).",
        reset: "Reset",
      },
      fileReveal: {
        title: "Local file shortcuts",
        desc: "Add actions for local files such as open, reveal in File Explorer, and copy path.",
      },
      projectDelete: {
        title: "In-app project deletion",
        desc: "Enable a guarded project deletion entry. It previews the impact and asks for confirmation; use with care.",
      },
      providerEnvKeys: {
        title: "Read model keys from environment variables",
        desc: "By default, only models you connected yourself on the Models & reasoning page are shown. When on, the runtime reads model keys from your computer's environment variables (for example, OPENAI_API_KEY) and automatically enables the corresponding providers' official endpoints; calls are billed to the account that owns the key. This is an advanced feature—whether to use it is your decision.",
        confirmTitle: "Turn on “Read model keys from environment variables”?",
        confirmBody:
          "After you turn this on and restart, the runtime reads model keys from your computer's environment variables (for example, OPENAI_API_KEY) and automatically enables the corresponding providers' official endpoints. Calls go directly to the providers and are billed to the account that owns the key, and may incur charges.",
        confirmExtra:
          "Risk: keys in your environment will be used automatically, which could lead to misuse, charges, or failed authentication if they belong to someone else, are shared, or have limited quota. When off, commands run by agents also cannot see these variables. A restart of SciNexus is required.",
        impactSummary: "Effect on terminals and research scripts",
        impactBody:
          "When this is off, commands run by agents also cannot see these model-key variables (for example, OPENAI_API_KEY or HF_TOKEN). If your research scripts need them in commands, turn this switch on (it also automatically enables the corresponding providers) or configure the variables in your project. System and external terminal environments are unaffected.",
        confirmAccept: "I understand, turn it on",
        confirmCancel: "Cancel",
        savedRestart: "Saved. Restart SciNexus to apply.",
        failed: "Couldn't save the environment model key setting.",
      },
      upstream: {
        title: "Show upstream accounts and hosted services",
        desc: "Off by default. When on, restores the original author's account sign-in entry, Ace, and usage panels.",
        confirmTitle: "Turn on upstream accounts and hosted services?",
        confirmBody:
          "The original authors, Synthetic Sciences, also offer Ace, a hosted model service that requires signing in to their account, funding a wallet and paying per use; requests go through their servers. It is their own service and unrelated to SciNexus, which neither operates nor profits from it. Whether to use it and how to pay is your decision.",
        confirmLink: "How to enable",
        confirmLinkUrl: "https://openscience.sh/docs/#/openscience/models",
        confirmUse: "In SciNexus, first turn on “Show upstream accounts and hosted services” to use it.",
        confirmExtra:
          "Turning this on restores the original author's account sign-in entry, Ace, and usage panels. Restart the workspace window for it to take effect.",
        confirmAccept: "I understand, turn it on",
        confirmCancel: "Cancel",
        savedRestart: "Saved. Restart the workspace window to apply.",
        failed: "Couldn't change upstream accounts and hosted services.",
        codePrefix: "Error code: ",
        unknownCode: "The action failed. Try again shortly.",
      },
      replay: {
        title: "Review the tutorial again",
        desc: "Open the tutorial's welcome and optional-feature overview again without changing other settings.",
        button: "Open the tutorial again",
      },
      errors: {
        save: "Couldn't save. The previous value was restored.",
        uiSave: "Couldn't save. The previous value was restored.",
      },
      footnote: "Changes save on this device automatically. Use Undo in the top bar to revert the last save.",
    },
  },
};

const boot = document.getElementById("app");
const shellTemplate = document.getElementById("shell-template");

let prefs = {};
let baseline = {};
let loaded = false;
let loadError = null;
let ready = false;
let shell = null;
let navButtons = new Map();
let navGroupLabels = new Map();

let currentPage = "desktop";
let route = { page: currentPage };
let leaveGuard;
let unsavedInput;
let currentStyle = null;
let renderSequence = 0;
let pendingRoute = null;
let pageRequested = false;
let saveQueue = Promise.resolve();
let pendingWrites = 0;
let saveState = { kind: "ready", detail: "" };
let shellPromptSerial = 0;
let wishSerial = 0;
const wishDraft = { kind: WISH_CASES[0].id, idea: "", lessonId: "" };
let shellPromptDismissed = false;
let shellInstallActive = false;
const shellPromptRefreshers = new Set();
let confirmResolver = null;

let restartNeeded = false;
let restartDismissed = false;
let restartBusy = false;
let undoBusy = false;
let closeBusy = false;
let languageBusy = false;
let retryingLoad = false;

function h(tag, options = {}, ...children) {
  const node = document.createElement(tag);
  if (options.className) node.className = options.className;
  if (options.id) node.id = options.id;
  if (options.text !== undefined) node.textContent = String(options.text);
  if (options.dataset) {
    for (const [key, value] of Object.entries(options.dataset)) node.dataset[key] = String(value);
  }
  if (options.attrs) {
    for (const [key, value] of Object.entries(options.attrs)) {
      if (value === false || value === null || value === undefined) continue;
      node.setAttribute(key, value === true ? "" : String(value));
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function svgElement(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function icon(name, extraClass = "") {
  const node = svgElement("svg", {
    class: extraClass ? `icon ${extraClass}` : "icon",
    "aria-hidden": "true",
    focusable: "false",
  });
  const use = svgElement("use");
  use.setAttribute("href", `#i-${name}`);
  node.append(use);
  return node;
}

function makeBrandBadge(className) {
  const badge = h("span", { className });
  const image = h("img", { attrs: { alt: "", width: "32", height: "32", decoding: "async" } });
  const fallback = icon("compass");
  fallback.hidden = true;
  image.addEventListener(
    "error",
    () => {
      image.hidden = true;
      fallback.hidden = false;
    },
    { once: true },
  );
  image.src = ICON_URL;
  badge.append(image, fallback);
  return badge;
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function deepClone(value) {
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item)).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value)
      .sort()
      .filter((key) => value[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

function errorMessage(error) {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  return raw.replace(/\s+/g, " ").trim().slice(0, 280);
}

function withDetail(base, error) {
  const detail = errorMessage(error);
  return detail ? `${base} ${detail}` : base;
}

function languageOf(value = prefs) {
  return value && value.language === "en" ? "en" : "zh";
}

function isZh(value = prefs) {
  return languageOf(value) === "zh";
}

function texts(value = prefs) {
  return isZh(value) ? STRINGS.zh : STRINGS.en;
}

function boolPref(value, key) {
  return typeof value?.[key] === "boolean" ? value[key] : key !== "welcomed";
}

function normalizePage(raw) {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

function readRoutePage() {
  try {
    return normalizePage(new URLSearchParams(window.location.search).get("page"));
  } catch {
    return "";
  }
}

function updateHistory(page, { replace = false } = {}) {
  try {
    const url = new URL(window.location.href);
    if (page) url.searchParams.set("page", page);
    else url.searchParams.delete("page");
    const state = route.page === page ? route : { page };
    if (replace) window.history.replaceState(state, "", url.href);
    else window.history.pushState(state, "", url.href);
  } catch (error) {
    console.warn("[center] Unable to update the page URL.", error);
  }
}

function invokeRaw(action, payload) {
  const api = window.ose;
  if (!api || typeof api.invoke !== "function") {
    return Promise.reject(new Error("window.ose.invoke is unavailable"));
  }
  return Promise.resolve().then(() => api.invoke(action, payload));
}

function replacePrefs(next) {
  if (!isRecord(next)) throw new Error("The main process did not return a complete settings object.");
  for (const key of Object.keys(prefs)) {
    if (!Object.prototype.hasOwnProperty.call(next, key)) delete prefs[key];
  }
  Object.assign(prefs, next);
}

function differsFromBaseline() {
  if (!loaded) return false;
  const keys = new Set([...Object.keys(baseline), ...Object.keys(prefs)]);
  for (const key of keys) {
    if (RESTART_EXEMPT.has(key)) continue;
    if (canonical(prefs[key]) !== canonical(baseline[key])) return true;
  }
  return false;
}

function updateRestartState() {
  const next = differsFromBaseline();
  if (next && !restartNeeded) restartDismissed = false;
  if (!next) restartDismissed = false;
  restartNeeded = next;
  syncShell();
}

function uiSnapshot(value = prefs) {
  const raw = isRecord(value?.ui) ? value.ui : {};
  const zoomRaw = typeof raw.zoom === "number" && Number.isFinite(raw.zoom) ? raw.zoom : DEFAULT_UI.zoom;
  const termRaw =
    typeof raw.terminalFontSize === "number" && Number.isFinite(raw.terminalFontSize)
      ? raw.terminalFontSize
      : DEFAULT_UI.terminalFontSize;
  const zoom = Math.round(Math.min(3, Math.max(0.5, zoomRaw)) * 100) / 100;
  const terminalFontSize = Math.round(Math.min(48, Math.max(6, termRaw)));
  return { zoom, terminalFontSize };
}

function setSaveState(kind, detail = "") {
  saveState = { kind, detail };
  renderSaveStatus();
}

function renderSaveStatus() {
  if (!shell) return;
  const S = texts();
  if (!loaded) {
    shell.saveStatus.dataset.state = "error";
    shell.saveStatus.textContent = S.shell.loadUnavailable;
    return;
  }
  let message = S.shell.ready;
  if (saveState.kind === "saving") message = S.shell.saving;
  else if (saveState.kind === "saved") message = S.shell.saved;
  else if (saveState.kind === "error") {
    message = saveState.detail ? `${S.shell.saveError} ${saveState.detail}` : S.shell.saveError;
  }
  shell.saveStatus.dataset.state = saveState.kind;
  shell.saveStatus.textContent = message;
}

function pageTitleText() {
  const S = texts();
  if (currentPage && PAGE_META.has(currentPage)) return S.pages[currentPage];
  return S.pages.unavailable;
}

function buildShell() {
  const fragment = shellTemplate.content.cloneNode(true);
  boot.className = "app-shell";
  boot.replaceChildren(fragment);
  boot.removeAttribute("role");
  boot.removeAttribute("aria-live");
  boot.removeAttribute("aria-busy");

  const query = (selector) => boot.querySelector(selector);
  shell = {
    root: boot,
    sidebar: query(".sidebar"),
    brandImage: query(".brand-img"),
    brandEdition: query(".brand-edition"),
    nav: query("#primary-nav"),
    langGroup: query(".lang-switch"),
    langButtons: [...boot.querySelectorAll(".lang-option")],
    localLabel: query(".sidebar-status span:last-child"),
    sidebarNote: query(".sidebar-note"),
    aboutLink: query("#about-link"),
    aboutDialog: query("#about-dialog"),
    aboutClose: query("[data-about-close]"),
    heading: query("#page-heading"),
    crumbParent: query(".crumb-parent"),
    crumbSep: query(".crumb-sep"),
    crumbCurrent: query(".crumb-current"),
    undoButton: query("#undo-button"),
    undoLabel: query("#undo-button span"),
    restartChip: query("#restart-chip"),
    restartChipLabel: query("#restart-chip span"),
    closeButton: query("#close-button"),
    closeLabel: query("#close-button span"),
    restartBanner: query("#restart-banner"),
    restartText: query("#restart-text"),
    restartLater: query("#restart-later"),
    restartNow: query("#restart-now"),
    main: query("#main-content"),
    pageRoot: query("#page-root"),
    saveStatus: query("#save-status"),
    footerMeta: query(".statusbar-meta"),
    toastRegion: query("#toast-region"),
    confirmDialog: query("#confirm-dialog"),
    confirmTitle: query("#confirm-dialog [data-confirm='title']"),
    confirmLead: query("#confirm-dialog-lead"),
    confirmUse: query("#confirm-dialog [data-confirm='use']"),
    confirmExtra: query("#confirm-dialog-extra"),
    confirmClose: query("[data-confirm-close]"),
    confirmCancel: query("[data-confirm-cancel]"),
    confirmAccept: query("[data-confirm-accept]"),
  };

  buildNavigation();
  wireShell();
  syncShell();
}

function buildNavigation() {
  shell.nav.replaceChildren();
  navButtons = new Map();
  navGroupLabels = new Map();
  for (const group of NAV_GROUPS) {
    const label = h("p", { className: "nav-group-label" });
    navGroupLabels.set(group, label);
    shell.nav.append(label);
    for (const page of PAGE_DEFS.filter((item) => item.group === group)) {
      const button = h("button", {
        className: "nav-item",
        attrs: { type: "button", "data-page": page.id },
      });
      button.append(icon(page.icon), h("span", { className: "nav-text" }));
      button.addEventListener("click", () => go(page.id));
      navButtons.set(page.id, button);
      shell.nav.append(button);
    }
  }
}

function wireShell() {
  shell.undoButton.addEventListener("click", () => void undoLastChange());
  shell.closeButton.addEventListener("click", () => void closeCenter());
  shell.restartNow.addEventListener("click", () => void requestRestart());
  shell.restartChip.addEventListener("click", () => void requestRestart());
  shell.restartLater.addEventListener("click", () => {
    restartDismissed = true;
    updateChromeState();
    if (!shell.restartChip.hidden) shell.restartChip.focus();
  });
  for (const button of shell.langButtons) {
    button.addEventListener("click", () => void changeLanguage(button.dataset.lang));
  }
  if (shell.aboutLink) {
    shell.aboutLink.setAttribute("aria-haspopup", "dialog");
    shell.aboutLink.addEventListener("click", () => openAboutDialog());
  }
  if (shell.aboutDialog) {
    shell.aboutClose?.addEventListener("click", () => {
      if (shell.aboutDialog.open) shell.aboutDialog.close();
    });
    shell.aboutDialog.addEventListener("click", (event) => {
      if (event.target === shell.aboutDialog) shell.aboutDialog.close();
    });
  }
  if (shell.confirmDialog) {
    shell.confirmAccept?.addEventListener("click", () => settleConfirm(true));
    shell.confirmCancel?.addEventListener("click", () => settleConfirm(false));
    shell.confirmClose?.addEventListener("click", () => settleConfirm(false));
    shell.confirmDialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      settleConfirm(false);
    });
    shell.confirmDialog.addEventListener("click", (event) => {
      if (event.target === shell.confirmDialog) settleConfirm(false);
    });
    shell.confirmDialog.addEventListener("close", () => {
      if (!confirmResolver) return;
      const resolve = confirmResolver;
      confirmResolver = null;
      resolve(shell.confirmDialog.returnValue === "confirm");
    });
  }
  const failBrandImage = () => {
    if (shell.brandImage) shell.brandImage.hidden = true;
  };
  if (shell.brandImage) {
    shell.brandImage.addEventListener("error", failBrandImage, { once: true });
    if (shell.brandImage.complete && shell.brandImage.naturalWidth === 0) failBrandImage();
  }
}

function renderShellText() {
  if (!shell) return;
  const S = texts();
  const lang = languageOf(prefs);
  document.documentElement.lang = S.lang;
  document.title = `${pageTitleText()} · ${S.productName}`;

  const skip = document.querySelector("[data-boot-skip]");
  if (skip) skip.textContent = S.shell.skip;

  shell.sidebar.setAttribute("aria-label", S.shell.sidebarLabel);
  shell.nav.setAttribute("aria-label", S.shell.navLabel);
  shell.brandEdition.textContent = S.shell.edition;
  shell.localLabel.textContent = S.shell.local;
  shell.sidebarNote.textContent = S.shell.sidebarNote;
  if (shell.aboutLink) shell.aboutLink.textContent = S.shell.aboutLink;
  const pageMeta = PAGE_META.get(currentPage);
  const groupName = pageMeta ? S.groups[pageMeta.group] || "" : "";
  shell.crumbParent.textContent = groupName;
  shell.crumbParent.hidden = !groupName;
  shell.crumbSep.hidden = !groupName;
  shell.crumbCurrent.textContent = pageTitleText();

  for (const [group, label] of navGroupLabels) label.textContent = S.groups[group];
  for (const [id, button] of navButtons) {
    button.querySelector(".nav-text").textContent = S.pages[id] || id;
    if (id === currentPage) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }

  shell.langGroup.setAttribute("aria-label", S.shell.langGroup);
  for (const button of shell.langButtons) {
    const isEn = button.dataset.lang === "en";
    button.textContent = isEn ? S.shell.langEn : S.shell.langZh;
    button.setAttribute("aria-label", isEn ? S.shell.langEnAria : S.shell.langZhAria);
    button.setAttribute("aria-pressed", String(button.dataset.lang === lang));
  }

  shell.undoLabel.textContent = undoBusy ? S.shell.undoBusy : S.shell.undo;
  shell.undoButton.setAttribute("aria-label", S.shell.undoTitle);
  shell.undoButton.title = S.shell.undoTitle;
  shell.closeLabel.textContent = S.shell.close;
  shell.closeButton.setAttribute("aria-label", S.shell.closeTitle);
  shell.closeButton.title = S.shell.closeTitle;
  shell.restartChipLabel.textContent = S.shell.restartChip;
  shell.restartText.textContent = S.shell.restartText;
  shell.restartLater.textContent = S.shell.later;
  shell.restartNow.textContent = restartBusy ? S.shell.restarting : S.shell.restartNow;
  shell.footerMeta.textContent = S.shell.footerMeta;
  renderAboutDialog();
}

function renderAboutDialog() {
  const dialog = shell?.aboutDialog;
  if (!dialog) return;
  const A = texts().shell;
  const set = (key, value) => {
    const node = dialog.querySelector(`[data-about="${key}"]`);
    if (node) node.textContent = value;
  };
  set("title", A.aboutTitle);
  set("subtitle", A.aboutSubtitle);
  set("zhHeading", A.aboutZhHeading);
  set("enHeading", A.aboutEnHeading);
  set("footnote", A.aboutFootnote);
  const fill = (key, items) => {
    const list = dialog.querySelector(`[data-about="${key}"]`);
    if (!list) return;
    list.replaceChildren(...items.map((text) => h("li", { text })));
  };
  fill("zhList", NOTICES.zh);
  fill("enList", NOTICES.en);
  if (shell.aboutClose) {
    shell.aboutClose.setAttribute("aria-label", A.aboutClose);
    shell.aboutClose.title = A.aboutClose;
  }
}

function openAboutDialog() {
  const dialog = shell?.aboutDialog;
  if (!dialog) return;
  renderAboutDialog();
  if (dialog.open) return;
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
  const body = dialog.querySelector(".dialog-body");
  if (body) body.scrollTop = 0;
  if (shell.aboutClose) shell.aboutClose.focus({ preventScroll: true });
}

function fillConfirmCopy(copy) {
  const dialog = shell?.confirmDialog;
  if (!dialog) return;
  const U = copy || texts().desktop.upstream;
  const zh = isZh();
  if (shell.confirmTitle) shell.confirmTitle.textContent = U.confirmTitle || "";
  if (shell.confirmLead) {
    if (U.confirmLink && U.confirmLinkUrl) {
      const link = h("a", {
        className: "dialog-link",
        text: U.confirmLink,
        attrs: { href: U.confirmLinkUrl, target: "_blank", rel: "noopener noreferrer" },
      });
      const linkGroup = h(
        "span",
        { className: "link-bracket" },
        document.createTextNode(zh ? "〔" : "["),
        link,
        document.createTextNode(zh ? "〕" : "]"),
      );
      shell.confirmLead.replaceChildren(
        document.createTextNode(`${U.confirmBody} `),
        linkGroup,
      );
    } else {
      shell.confirmLead.textContent = U.confirmBody || "";
    }
  }
  if (shell.confirmUse) {
    const useText = U.confirmUse || "";
    shell.confirmUse.textContent = useText;
    shell.confirmUse.hidden = !useText;
  }
  if (shell.confirmExtra) {
    const extraText = U.confirmExtra || "";
    shell.confirmExtra.textContent = extraText;
    shell.confirmExtra.hidden = !extraText;
  }
  if (shell.confirmCancel) shell.confirmCancel.textContent = U.confirmCancel || (zh ? "取消" : "Cancel");
  if (shell.confirmAccept) shell.confirmAccept.textContent = U.confirmAccept || "";
  if (shell.confirmClose) {
    const cancelLabel = U.confirmCancel || (zh ? "取消" : "Cancel");
    shell.confirmClose.setAttribute("aria-label", cancelLabel);
    shell.confirmClose.title = cancelLabel;
  }
}

function openConfirmDialog(copy) {
  const dialog = shell?.confirmDialog;
  if (!dialog) return Promise.resolve(false);
  if (dialog.open) settleConfirm(false);
  fillConfirmCopy(copy);
  return new Promise((resolve) => {
    confirmResolver = resolve;
    dialog.returnValue = "";
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    if (shell.confirmCancel) shell.confirmCancel.focus({ preventScroll: true });
  });
}

function settleConfirm(accepted) {
  const dialog = shell?.confirmDialog;
  if (!dialog) return;
  const resolve = confirmResolver;
  confirmResolver = null;
  if (dialog.open) {
    dialog.returnValue = accepted ? "confirm" : "cancel";
    if (typeof dialog.close === "function") dialog.close(dialog.returnValue);
    else dialog.removeAttribute("open");
  }
  if (resolve) resolve(Boolean(accepted));
}

function updateChromeState() {
  if (!shell) return;
  shell.undoButton.disabled = !loaded || undoBusy;
  shell.undoButton.setAttribute("aria-busy", String(undoBusy));
  shell.closeButton.disabled = closeBusy;
  shell.closeButton.setAttribute("aria-busy", String(closeBusy));
  for (const button of shell.langButtons) {
    button.disabled = !loaded || languageBusy;
    button.setAttribute("aria-pressed", String(button.dataset.lang === languageOf(prefs)));
  }
  shell.restartNow.disabled = restartBusy;
  shell.restartLater.disabled = restartBusy;
  shell.restartChip.disabled = restartBusy;

  const showBanner = loaded && restartNeeded && !restartDismissed;
  shell.restartBanner.hidden = !showBanner;
  shell.restartChip.hidden = !(loaded && restartNeeded && restartDismissed);
  if (shell.undoButton.disabled && document.activeElement === shell.undoButton) {
    shell.main.focus({ preventScroll: true });
  }
}

function syncShell() {
  if (!shell) return;
  renderShellText();
  updateChromeState();
  renderSaveStatus();
}

function notify(message, kind = "info") {
  if (!shell || !shell.toastRegion) return;
  const text = String(message ?? "").trim();
  if (!text) return;
  const toast = h(
    "div",
    { className: "toast", dataset: { kind: kind === "error" ? "error" : "info" } },
    icon(kind === "error" ? "alert" : "check"),
    h("span", { text }),
  );
  while (shell.toastRegion.children.length >= 4) shell.toastRegion.firstElementChild?.remove();
  shell.toastRegion.append(toast);
  window.setTimeout(() => {
    toast.remove();
  }, 4200);
}

function createContext() {
  const zh = isZh();
  const sequence = renderSequence;
  return {
    zh,
    t: (zhText, enText) => (zh ? zhText : enText),
    prefs,
    invoke: invokeFromPage,
    save: savePrefs,
    go: (page) => {
      if (sequence === renderSequence && page !== currentPage) navigate(page);
    },
    beforeLeave: (guard, dirty) => {
      if (sequence !== renderSequence) return;
      leaveGuard = guard;
      unsavedInput = dirty;
    },
    notify: (message) => notify(message),
  };
}

async function invokeFromPage(action, payload) {
  const result = await invokeRaw(action, payload);
  if (!/^(?:prefs|app|shell)\./.test(String(action))) {
    try {
      const latest = await invokeRaw("prefs.get");
      if (loaded && isRecord(latest)) {
        replacePrefs(latest);
        updateRestartState();
      }
    } catch (error) {
      console.warn("[center] Unable to refresh settings after a page action.", error);
    }
  }
  return result;
}

function enqueueWrite(task) {
  const result = saveQueue.then(task, task);
  saveQueue = result.catch(() => undefined);
  return result;
}

function savePrefs(patch) {
  if (!loaded) {
    return Promise.reject(new Error(texts().shell.loadErrorTitle));
  }
  if (!isRecord(patch)) {
    return Promise.reject(new Error("Settings changes must be a plain object."));
  }
  return enqueueWrite(async () => {
    pendingWrites += 1;
    setSaveState("saving");
    try {
      const previousLanguage = languageOf(prefs);
      const focusWasInPage = Boolean(shell && shell.pageRoot.contains(document.activeElement));
      const result = await invokeRaw("prefs.save", patch);
      if (!isRecord(result)) {
        throw new Error("The main process did not return the complete settings object.");
      }
      replacePrefs(result);
      const languageChanged = languageOf(prefs) !== previousLanguage;
      updateRestartState();
      if (languageChanged) await renderCurrentPage({ focus: focusWasInPage });
      setSaveState("saved");
      return prefs;
    } catch (error) {
      setSaveState("error", errorMessage(error));
      throw error;
    } finally {
      pendingWrites = Math.max(0, pendingWrites - 1);
      renderSaveStatus();
    }
  });
}

async function undoLastChange() {
  if (!loaded || undoBusy || !canLeave()) return;
  undoBusy = true;
  renderShellText();
  updateChromeState();
  try {
    await enqueueWrite(async () => {
      pendingWrites += 1;
      setSaveState("saving");
      try {
        const previousLanguage = languageOf(prefs);
        const focusWasInPage = Boolean(shell && shell.pageRoot.contains(document.activeElement));
        const result = await invokeRaw("prefs.undo");
        if (!isRecord(result)) {
          throw new Error("The main process did not return the complete settings object.");
        }
        replacePrefs(result);
        const languageChanged = languageOf(prefs) !== previousLanguage;
        updateRestartState();
        if (languageChanged) await renderCurrentPage({ focus: focusWasInPage });
        else await renderCurrentPage({ focus: false });
        setSaveState("ready");
      } catch (error) {
        setSaveState("error", errorMessage(error));
        throw error;
      } finally {
        pendingWrites = Math.max(0, pendingWrites - 1);
        renderSaveStatus();
      }
    });
    notify(texts().shell.undoDone);
  } catch (error) {
    const S = texts();
    const detail = errorMessage(error);
    const noHistory =
      /no\s+(?:changes\s+to\s+undo|previous|previous\s+version|undo|history)|nothing\s+to\s+undo|没有.*(?:撤销|上一)|无可撤销/i.test(
        detail,
      );
    setSaveState("ready");
    notify(noHistory ? S.shell.undoUnavailable : withDetail(S.shell.undoFailed, error), "error");
  } finally {
    undoBusy = false;
    renderShellText();
    updateChromeState();
  }
}

async function requestRestart() {
  if (restartBusy || !canLeave()) return;
  restartBusy = true;
  renderShellText();
  updateChromeState();
  try {
    await saveQueue;
    await invokeRaw("app.restart");
  } catch (error) {
    notify(withDetail(texts().shell.restartFailed, error), "error");
  } finally {
    restartBusy = false;
    if (shell) syncShell();
  }
}

async function closeCenter() {
  if (closeBusy) return;
  closeBusy = true;
  updateChromeState();
  try {
    await saveQueue;
    await invokeRaw("app.close");
  } catch (error) {
    notify(withDetail(texts().shell.closeFailed, error), "error");
  } finally {
    closeBusy = false;
    if (shell) updateChromeState();
  }
}

async function changeLanguage(language) {
  if (language !== "zh" && language !== "en") return;
  if (!loaded || languageBusy || languageOf(prefs) === language || !canLeave()) return;
  languageBusy = true;
  updateChromeState();
  try {
    await savePrefs({ language });
  } catch (error) {
    const S = texts();
    notify(withDetail(S.shell.saveError, error), "error");
  } finally {
    languageBusy = false;
    if (shell) updateChromeState();
  }
}

function removeStyleLink(link) {
  if (!link) return;
  if (currentStyle === link) currentStyle = null;
  link.remove();
}

function clearPageStyle() {
  if (currentStyle) currentStyle.remove();
  currentStyle = null;
}

function attachPageStyle(pageId, sequence) {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = new URL(`./${pageId}.css`, import.meta.url).href;
  link.dataset.pageStyle = pageId;
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => finish(false), 1800);
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (!link.isConnected) {
        resolve(false);
        return;
      }
      if (ok && sequence === renderSequence) {
        currentStyle = link;
        resolve(true);
      } else {
        link.remove();
        resolve(false);
      }
    };
    link.addEventListener("load", () => finish(true), { once: true });
    link.addEventListener("error", () => finish(false), { once: true });
    document.head.append(link);
  });
}

function showLoadingState() {
  const S = texts();
  const status = h(
    "div",
    { className: "page-skeleton", attrs: { role: "status", "aria-label": S.shell.loading } },
    h("span", { className: "sr-only", text: S.shell.loading }),
    h("div", { className: "skeleton-line is-title", attrs: { "aria-hidden": "true" } }),
    h("div", { className: "skeleton-line", attrs: { "aria-hidden": "true" } }),
    h("div", { className: "skeleton-line is-short", attrs: { "aria-hidden": "true" } }),
    h("div", { className: "skeleton-card", attrs: { "aria-hidden": "true" } }),
    h("div", { className: "skeleton-card", attrs: { "aria-hidden": "true" } }),
  );
  shell.pageRoot.replaceChildren(status);
}

function buildStatePanel({ title, body, error, isError = false, actions = [], iconName = "file-text" }) {
  const S = texts();
  const panel = h("section", {
    className: isError ? "state-panel is-error" : "state-panel",
    attrs: { role: isError ? "alert" : "region" },
  });
  panel.append(
    h("span", { className: "state-icon" }, icon(iconName)),
    h("h2", { text: title }),
    h("p", { className: "muted", text: body }),
  );
  if (actions.length) {
    const actionRow = h("div", { className: "state-actions" });
    for (const action of actions) {
      const button = h("button", {
        className: action.primary ? "button primary" : "button",
        text: action.label,
        attrs: { type: "button" },
      });
      button.addEventListener("click", action.onClick);
      actionRow.append(button);
    }
    panel.append(actionRow);
  }
  if (error) {
    const details = h("details");
    details.append(h("summary", { text: S.errors.details }), h("pre", { text: errorMessage(error) }));
    panel.append(details);
  }
  return panel;
}

function showLoadFailure() {
  clearPageStyle();
  renderSequence += 1;
  const S = texts();
  const panel = buildStatePanel({
    title: S.shell.loadErrorTitle,
    body: S.shell.loadErrorBody,
    error: loadError,
    isError: true,
    actions: [
      {
        label: S.shell.retry,
        primary: true,
        onClick: () => void retryPreferences(),
      },
    ],
    iconName: "alert",
  });
  shell.pageRoot.replaceChildren(panel);
}

function showUnavailablePage(pageId, error, kind = "missing") {
  clearPageStyle();
  const S = texts();
  const known = PAGE_META.has(pageId);
  const label = known ? S.pages[pageId] : pageId;
  const title = kind === "unknown" ? S.errors.unknownTitle : S.errors.moduleTitle;
  const body = kind === "unknown" ? S.errors.unknownBody : S.errors.moduleBody(label);
  const panel = buildStatePanel({
    title,
    body,
    error,
    isError: false,
    actions: [
      {
        label: S.errors.desktop,
        primary: true,
        onClick: () => go("desktop"),
      },
      known
        ? {
            label: S.errors.retry,
            onClick: () => void renderCurrentPage({ focus: true }),
          }
        : null,
    ].filter(Boolean),
    iconName: "file-text",
  });
  shell.pageRoot.replaceChildren(panel);
}

function showRenderError(pageId, error) {
  clearPageStyle();
  const S = texts();
  const label = PAGE_META.has(pageId) ? S.pages[pageId] : pageId;
  const panel = buildStatePanel({
    title: S.errors.renderTitle,
    body: S.errors.renderBody(label),
    error,
    isError: true,
    actions: [
      {
        label: S.errors.retry,
        primary: true,
        onClick: () => void renderCurrentPage({ focus: true }),
      },
      {
        label: S.errors.desktop,
        onClick: () => go("desktop"),
      },
    ],
    iconName: "alert",
  });
  shell.pageRoot.replaceChildren(panel);
}

function focusMain() {
  if (!shell) return;
  shell.pageRoot.scrollTop = 0;
  shell.main.scrollTop = 0;
  shell.main.focus({ preventScroll: true });
}

async function renderCurrentPage({ focus = false } = {}) {
  const sequence = ++renderSequence;
  leaveGuard = undefined;
  unsavedInput = undefined;
  const pageId = currentPage;
  clearPageStyle();
  showLoadingState();

  if (!PAGE_META.has(pageId)) {
    showUnavailablePage(pageId, null, "unknown");
    if (focus) focusMain();
    return;
  }

  let module;
  const builtInRenderer = pageId === "welcome" ? renderWelcome : pageId === "desktop" ? renderDesktop : null;
  if (builtInRenderer) {
    module = { render: builtInRenderer };
  } else {
    const stylePromise = attachPageStyle(pageId, sequence);
    try {
      const moduleUrl = new URL(`./${pageId}.js`, import.meta.url).href;
      const [imported] = await Promise.all([import(moduleUrl), stylePromise]);
      module = imported;
    } catch (error) {
      if (sequence !== renderSequence) return;
      renderSequence += 1;
      const orphanStyle = shell.pageRoot.ownerDocument.querySelector(`link[data-page-style="${pageId}"]`);
      orphanStyle?.remove();
      clearPageStyle();
      showUnavailablePage(pageId, error, "missing");
      if (focus) focusMain();
      return;
    }
    if (sequence !== renderSequence) return;
  }

  if (!module || typeof module.render !== "function") {
    showUnavailablePage(
      pageId,
      new Error(`The module ./${pageId}.js does not export render(root, ctx).`),
      "invalid",
    );
    if (focus) focusMain();
    return;
  }

  const mount = h("div", { className: "page-mount", dataset: { page: pageId } });
  shell.pageRoot.replaceChildren(...(route.back ? [returnControl(), mount] : [mount]));
  const pageContext = createContext();
  try {
    const rendering = module.render(mount, pageContext);
    if (pageId === "tools") attachToolsShellPrompt(mount, pageContext);
    if (pageId === "welcome") {
      const slot = mount.querySelector('[data-shell-prompt-host="welcome"]');
      if (slot) mountShellPrompt(slot, pageContext);
    }
    await rendering;
    if (pageId === "tools") attachToolsShellPrompt(mount, pageContext);
  } catch (error) {
    if (sequence !== renderSequence) return;
    showRenderError(pageId, error);
    if (focus) focusMain();
    return;
  }
  if (sequence !== renderSequence) return;
  if (focus) focusMain();
  if (route.restoring && route.section !== "guide") {
    const trigger = [...mount.querySelectorAll("[data-start-action], [data-option-page]")].find(button =>
      (button.dataset.startAction || button.dataset.optionPage) === route.trigger);
    const target = trigger || (route.section === "wish" ? mount.querySelector(".wish-expand") : null);
    target?.focus({ preventScroll: true });
    shell.main.scrollTop = route.scroll || 0;
  }
}

function canLeave() {
  return !leaveGuard || leaveGuard() !== false;
}

function navigate(page, next = {}, trigger = "") {
  if (!canLeave()) return;
  const from = { ...route, scroll: shell.main.scrollTop, restoring: true };
  const active = document.activeElement;
  from.trigger = trigger || active?.dataset.startAction || active?.dataset.optionPage || "";
  if (from.section === "wish") {
    from.expanded = shell.pageRoot.querySelector(".wish-expand")?.getAttribute("aria-expanded") === "true";
    from.notes = shell.pageRoot.querySelector(".wish-idea")?.hidden === false;
  }
  route = from;
  updateHistory(currentPage, { replace: true });
  route = { page, ...next, back: from };
  go(page, { approved: true });
}

function returnLabel(target) {
  const zh = isZh();
  if (target.section === "guide") {
    const position = lessonsZh.findIndex(item => item.id === target.lessonId) + 1;
    return position ? (zh ? `返回第 ${position} 课` : `Back to lesson ${position}`) : (zh ? "返回离线入门" : "Back to the guide");
  }
  if (target.section === "wish") return zh ? "返回我的提问" : "Back to my prompt";
  if (target.section === "options") return zh ? "返回更多设置" : "Back to more settings";
  const label = texts().pages[target.page];
  return zh ? "返回" + label : "Back to " + label;
}

function returnControl() {
  const target = route.back;
  const button = h("button", { className: "button ghost return-link", attrs: { type: "button", "data-return": "" } },
    icon("arrow-left"), returnLabel(target));
  button.addEventListener("click", () => {
    if (!canLeave()) return;
    route = target;
    go(target.page, { replace: true, approved: true });
  });
  return button;
}

function go(rawPage, options = {}) {
  const page = normalizePage(rawPage);
  if (!page) return;
  pageRequested = true;
  if (!ready) {
    pendingRoute = page;
    return;
  }
  const { replace = false, updateUrl = true, focus = true } = options;
  if (!options.approved) {
    if (!canLeave()) return;
    route = { page };
  }
  const samePage = page === currentPage;
  if (updateUrl) updateHistory(page, { replace: replace || samePage });
  currentPage = page;
  syncShell();
  if (!loaded) {
    showLoadFailure();
    return;
  }
  void renderCurrentPage({ focus });
}

async function retryPreferences() {
  if (retryingLoad) return;
  retryingLoad = true;
  renderSequence += 1;
  clearPageStyle();
  showLoadingState();
  try {
    const result = await invokeRaw("prefs.get");
    if (!isRecord(result)) throw new Error("The main process did not return a complete settings object.");
    replacePrefs(result);
    baseline = deepClone(prefs);
    loaded = true;
    loadError = null;
    restartNeeded = false;
    restartDismissed = false;
    if (!pageRequested) {
      const defaultPage = prefs.welcomed === true ? "desktop" : "welcome";
      if (defaultPage !== currentPage) {
        currentPage = defaultPage;
        updateHistory(currentPage, { replace: true });
      }
    }
    syncShell();
    await renderCurrentPage({ focus: true });
  } catch (error) {
    loadError = error;
    loaded = false;
    showLoadFailure();
  } finally {
    retryingLoad = false;
  }
}

function registerOnPage() {
  const api = window.ose;
  if (!api || typeof api.onPage !== "function") return;
  try {
    api.onPage((request) => {
      const page = normalizePage(typeof request === "string" ? request : request?.page);
      if (!page) return;
      pageRequested = true;
      if (!ready) pendingRoute = page;
      else go(page, { focus: true });
    });
  } catch (error) {
    console.warn("[center] Unable to subscribe to page navigation.", error);
  }
}

function handlePopState() {
  if (!ready) return;
  if (!canLeave()) {
    updateHistory(currentPage);
    return;
  }
  const page = readRoutePage() || (prefs.welcomed === true ? "desktop" : "welcome");
  route = window.history.state?.page === page ? window.history.state : { page };
  go(page, { updateUrl: false, focus: true, approved: true });
}

/* PowerShell 7 readiness prompt */

function shellStateOf(value) {
  if (!isRecord(value) || typeof value.ready !== "boolean") return null;
  return {
    ready: value.ready,
    version: typeof value.version === "string" ? value.version.trim() : "",
    executable: typeof value.executable === "string" ? value.executable.trim() : "",
    winget: value.winget === true,
    restart: value.restart === true,
  };
}

function shellVersionLabel(state) {
  const version = state.version.trim();
  if (!version) return "PowerShell 7";
  if (/^powershell\b/i.test(version)) return version;
  return `PowerShell ${version.replace(/^v(?=\d)/i, "")}`;
}

function focusAfterShellPrompt(slot) {
  const target =
    slot.closest(".tools-page")?.querySelector("#tools-heading") ||
    slot.closest(".welcome")?.querySelector(".start-panel__title") ||
    shell?.main;
  if (target && typeof target.focus === "function") target.focus({ preventScroll: true });
}

function broadcastShellPromptRefresh(excluded = null) {
  for (const entry of [...shellPromptRefreshers]) {
    if (!entry.slot.isConnected) {
      shellPromptRefreshers.delete(entry);
      continue;
    }
    if (entry !== excluded) void entry.refresh();
  }
}

function dismissAllShellPrompts() {
  shellPromptDismissed = true;
  for (const entry of [...shellPromptRefreshers]) entry.dismiss();
}

function mountShellPrompt(slot, ctx) {
  if (!slot || slot.dataset.shellPromptActive === "1") return;
  if (shellPromptDismissed) {
    slot.hidden = true;
    return;
  }
  const copy = (ctx.zh ? STRINGS.zh : STRINGS.en).shellPrompt;
  let active = true;
  let busy = "";
  let state = null;
  let message = null;
  let kind = "";
  let renderedWinget = null;
  let refs = null;

  function cleanup() {
    if (!active) return;
    active = false;
    shellPromptRefreshers.delete(controller);
    if (slot.dataset.shellPromptActive === "1") delete slot.dataset.shellPromptActive;
  }

  function hide() {
    if (slot.isConnected) {
      if (slot.contains(document.activeElement)) focusAfterShellPrompt(slot);
      slot.replaceChildren();
      slot.hidden = true;
    }
    refs = null;
    kind = "";
    renderedWinget = null;
    message = null;
  }

  function dismiss() {
    hide();
    cleanup();
  }

  function focusStatus() {
    if (!refs?.status || refs.status.hidden) return;
    refs.status.tabIndex = -1;
    refs.status.focus({ preventScroll: true });
  }

  function restoreFocusAfterWork(action, focusWasInside) {
    if (!focusWasInside || !refs || !slot.isConnected) return;
    const current = document.activeElement;
    if (current !== document.body && !slot.contains(current)) return;
    if (!refs.status.hidden) {
      focusStatus();
      return;
    }
    const actionButton = action ? refs.buttons[action] : null;
    const target =
      actionButton && !actionButton.disabled && actionButton.isConnected ? actionButton : refs.title;
    if (target && typeof target.focus === "function") target.focus({ preventScroll: true });
  }

  function makeButton({ action, label, variant = "", iconName = "", ariaLabel = "", onClick }) {
    const button = h("button", {
      className: `button shell-prompt-button ${variant}`.trim(),
      attrs: {
        type: "button",
        "data-shell-action": action,
        ...(ariaLabel ? { "aria-label": ariaLabel } : {}),
      },
    });
    if (iconName) button.append(icon(iconName));
    const labelNode = h("span", { text: label });
    button.append(labelNode);
    button.addEventListener("click", onClick);
    return { button, labelNode };
  }

  function buildCard(nextKind, winget) {
    const hadFocus = slot.contains(document.activeElement);
    const titleId = `shell-prompt-title-${++shellPromptSerial}`;
    const title = h("h3", {
      className: "shell-prompt-title",
      text: nextKind === "restart" ? copy.restartTitle : copy.missingTitle,
      attrs: { id: titleId, tabindex: "-1" },
    });
    const badge = h("span", {
      className: "shell-prompt-badge",
      text: nextKind === "restart" ? copy.badgeRestart : copy.badgeRequired,
    });
    const status = h("p", {
      className: "shell-prompt-status",
      attrs: { role: "status", "aria-live": "polite", "aria-atomic": "true", tabindex: "-1" },
    });
    status.hidden = true;
    const copyNode = h(
      "div",
      { className: "shell-prompt-copy" },
      h("div", { className: "shell-prompt-heading" }, title, badge),
    );
    const actions = h("div", { className: "shell-prompt-actions" });

    if (nextKind === "restart") {
      copyNode.append(h("p", { className: "shell-prompt-body", text: copy.restartBody(shellVersionLabel(state)) }));
      copyNode.append(status);
      const restartAction = makeButton({
        action: "restart",
        label: copy.restart,
        variant: "primary",
        iconName: "restart",
        onClick: () => void handleRestart(),
      });
      const laterAction = makeButton({
        action: "later",
        label: copy.later,
        variant: "ghost",
        ariaLabel: copy.laterAria,
        onClick: dismissAllShellPrompts,
      });
      actions.append(restartAction.button, laterAction.button);
      refs = {
        kind: nextKind,
        title,
        status,
        buttons: { restart: restartAction.button, later: laterAction.button },
        labels: { restart: restartAction.labelNode },
      };
    } else {
      copyNode.append(h("p", { className: "shell-prompt-body", text: copy.missingBody }));
      const note = h("p", { className: "shell-prompt-note" });
      if (winget) {
        note.textContent = copy.wingetNote;
      } else {
        note.append(
          document.createTextNode(copy.noWingetNote),
          " ",
          h("a", {
            className: "shell-prompt-guide",
            text: copy.guideLabel,
            attrs: { href: copy.guideUrl, target: "_blank", rel: "noopener noreferrer" },
          }),
        );
      }
      copyNode.append(note, status);
      const installAction = winget
        ? makeButton({
            action: "install",
            label: copy.install,
            variant: "primary",
            iconName: "terminal",
            onClick: () => void handleInstall(),
          })
        : null;
      const recheckAction = makeButton({
        action: "recheck",
        label: copy.recheck,
        iconName: "refresh",
        onClick: () => void checkStatus({ manual: true }),
      });
      const skipAction = makeButton({
        action: "skip",
        label: copy.skip,
        variant: "ghost",
        ariaLabel: copy.skipAria,
        onClick: dismissAllShellPrompts,
      });
      if (installAction) actions.append(installAction.button);
      actions.append(recheckAction.button, skipAction.button);
      refs = {
        kind: nextKind,
        title,
        status,
        buttons: {
          ...(installAction ? { install: installAction.button } : {}),
          recheck: recheckAction.button,
          skip: skipAction.button,
        },
        labels: {
          ...(installAction ? { install: installAction.labelNode } : {}),
          recheck: recheckAction.labelNode,
        },
      };
    }

    const section = h(
      "section",
      {
        className: nextKind === "restart" ? "shell-prompt is-restart" : "shell-prompt",
        dataset: { shellKind: nextKind },
        attrs: { "aria-labelledby": titleId },
      },
      h("span", { className: "shell-prompt-icon" }, icon("terminal")),
      copyNode,
      actions,
    );
    refs.section = section;
    kind = nextKind;
    renderedWinget = nextKind === "missing" ? winget : null;
    slot.replaceChildren(section);
    slot.hidden = false;
    updateControls();
    if (hadFocus) {
      if (!status.hidden && status.textContent) focusStatus();
      else title.focus({ preventScroll: true });
    }
  }

  function updateControls() {
    if (!refs) return;
    const effectiveBusy = busy || (shellInstallActive && refs.kind === "missing" ? "install" : "");
    refs.section.setAttribute("aria-busy", String(Boolean(effectiveBusy)));
    const workingText =
      effectiveBusy === "install"
        ? copy.installWorking
        : effectiveBusy === "check"
          ? copy.checkingStatus
          : effectiveBusy === "restart"
            ? copy.restartWorking
            : "";
    const text = workingText || message?.text || "";
    refs.status.hidden = !text;
    refs.status.textContent = text;
    refs.status.dataset.tone = workingText || !message ? "info" : message.tone;
    if (refs.kind === "missing") {
      if (refs.buttons.install) {
        refs.buttons.install.disabled = Boolean(effectiveBusy);
        refs.labels.install.textContent = effectiveBusy === "install" ? copy.installBusy : copy.install;
      }
      refs.buttons.recheck.disabled = Boolean(effectiveBusy);
      refs.labels.recheck.textContent = effectiveBusy === "check" ? copy.checking : copy.recheck;
      refs.buttons.skip.disabled = Boolean(effectiveBusy);
    } else {
      refs.buttons.restart.disabled = Boolean(effectiveBusy);
      refs.labels.restart.textContent = effectiveBusy === "restart" ? copy.restartBusy : copy.restart;
      refs.buttons.later.disabled = Boolean(effectiveBusy);
    }
  }

  function update() {
    if (!active) return;
    if (!slot.isConnected) {
      cleanup();
      return;
    }
    if (shellPromptDismissed || !state || (state.ready && !state.restart)) {
      hide();
      return;
    }
    const nextKind = state.ready && state.restart ? "restart" : "missing";
    const nextWinget = nextKind === "missing" ? state.winget : false;
    if (!refs || kind !== nextKind || (nextKind === "missing" && renderedWinget !== nextWinget)) {
      buildCard(nextKind, nextWinget);
    } else {
      updateControls();
    }
  }

  async function checkStatus({ manual = false } = {}) {
    if (!active || busy) return;
    const focusWasInside = manual && slot.contains(document.activeElement);
    busy = "check";
    if (manual) {
      message = null;
      updateControls();
      if (focusWasInside) focusStatus();
    }
    try {
      const parsed = shellStateOf(await ctx.invoke("shell.status"));
      slot.dispatchEvent(new CustomEvent("shell-ready", { detail: parsed?.ready ?? null }));
      if (!active || !slot.isConnected) {
        cleanup();
        return;
      }
      busy = "";
      if (!parsed) {
        state = null;
        hide();
        return;
      }
      state = parsed;
      if (manual) message = null;
      update();
      restoreFocusAfterWork("recheck", focusWasInside);
    } catch {
      if (!active || !slot.isConnected) {
        cleanup();
        return;
      }
      busy = "";
      if (!state) {
        hide();
        return;
      }
      if (manual) message = { tone: "error", text: copy.checkFailed };
      update();
      restoreFocusAfterWork("recheck", focusWasInside);
    }
  }

  async function handleInstall() {
    if (!active || busy || shellInstallActive) return;
    const focusWasInside = slot.contains(document.activeElement);
    busy = "install";
    shellInstallActive = true;
    message = null;
    updateControls();
    if (focusWasInside) focusStatus();
    let result;
    let failed = false;
    try {
      result = await ctx.invoke("shell.install");
    } catch {
      failed = true;
    }
    shellInstallActive = false;
    busy = "";
    if (!active || !slot.isConnected) {
      cleanup();
      broadcastShellPromptRefresh();
      return;
    }
    const parsed = failed ? null : shellStateOf(result);
    if (parsed) {
      state = parsed;
      message = parsed.ready ? null : { tone: "info", text: copy.installMissing };
    } else {
      message = { tone: "error", text: copy.installFailed };
    }
    update();
    broadcastShellPromptRefresh(controller);
    restoreFocusAfterWork("install", focusWasInside);
  }

  async function handleRestart() {
    if (!active || busy) return;
    const focusWasInside = slot.contains(document.activeElement);
    busy = "restart";
    message = null;
    updateControls();
    if (focusWasInside) focusStatus();
    try {
      await ctx.invoke("app.restart");
      if (!active || !slot.isConnected) {
        cleanup();
        return;
      }
      busy = "";
      update();
      restoreFocusAfterWork("restart", focusWasInside);
    } catch {
      if (!active || !slot.isConnected) {
        cleanup();
        return;
      }
      busy = "";
      message = { tone: "error", text: copy.restartFailed };
      update();
      restoreFocusAfterWork("restart", focusWasInside);
    }
  }

  const controller = {
    slot,
    refresh: () => checkStatus({ manual: false }),
    dismiss,
  };
  slot.dataset.shellPromptActive = "1";
  shellPromptRefreshers.add(controller);
  void checkStatus({ manual: false });
}

function attachToolsShellPrompt(mount, ctx) {
  if (!mount.isConnected || mount.querySelector('[data-shell-prompt-host="tools"]')) return false;
  const page = mount.querySelector(".tools-page");
  if (!page && !mount.querySelector(".tools-head")) return false;
  const anchor = page
    ? page.querySelector(":scope > .tools-alert") ||
      page.querySelector(":scope > .tools-status") ||
      page.querySelector(":scope > .tools-head")
    : null;
  const slot = h("div", {
    className: "shell-prompt-slot",
    dataset: { shellPromptHost: "tools" },
  });
  slot.hidden = true;
  if (anchor && anchor.parentNode === page) anchor.after(slot);
  else if (page) page.prepend(slot);
  else mount.prepend(slot);
  mountShellPrompt(slot, ctx);
  return true;
}

/* Welcome page */

function buildWishPanel(ctx, lessons, guideButton) {
  const zh = ctx.zh;
  const W = (zh ? STRINGS.zh : STRINGS.en).welcome.wish;
  const serial = ++wishSerial;
  const promptId = `wish-prompt-${serial}`;
  const noteId = `wish-note-${serial}`;
  const fieldName = `wish-example-${serial}`;
  let mode = "";
  const lessonFocus = h("span");
  const clearLesson = h("button", {
    className: "prompt-link",
    text: zh ? "回到通用入门" : "Back to the introduction",
    attrs: { type: "button" },
  });
  const lessonBar = h("div", { className: "wish-prompt-meta wish-lesson" }, lessonFocus, clearLesson);
  clearLesson.addEventListener("click", () => {
    wishDraft.lessonId = "";
    clearStatus();
    sync();
    inputs.get("learn").focus();
  });

  const idea = h("textarea", {
    id: `wish-idea-${serial}`,
    className: "wish-idea",
    attrs: { rows: 2, placeholder: W.ideaPlaceholder, autocomplete: "off", hidden: true, "aria-label": W.ideaLabel, "aria-describedby": noteId },
  });
  idea.value = wishDraft.idea;
  const preview = h("div", { className: "wish-preview" });
  const promptText = h("p", {
    className: "wish-prompt-text prompt-excerpt",
    attrs: { id: promptId },
  });
  const editor = createPromptEditor(zh, () => {
    clearStatus();
    sync();
    revealWork();
  });
  ctx.beforeLeave(() => !editor.editing || window.confirm(zh
    ? "提示词还在编辑中。要放弃未应用的更改并离开吗？"
    : "Leave and discard your unapplied prompt edits?"), () => editor.editing);
  const expand = h("button", {
    className: "prompt-link wish-expand",
    attrs: { type: "button", "aria-controls": promptId, "aria-expanded": "false" },
  });
  const supplement = h("button", {
    className: "prompt-link wish-supplement",
    attrs: { type: "button", "aria-controls": idea.id, "aria-expanded": "false" },
  });
  let expanded = false;
  preview.append(promptText, editor.root);
  function revealWork() {
    preview.parentElement?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }
  expand.addEventListener("click", () => {
    expanded = !expanded;
    promptText.scrollTop = 0;
    sync();
    revealWork();
  });
  supplement.addEventListener("click", () => {
    idea.hidden = !idea.hidden;
    sync();
    revealWork();
    if (!idea.hidden) idea.focus({ preventScroll: true });
  });
  idea.addEventListener("input", () => {
    wishDraft.idea = idea.value;
    clearStatus();
    sync();
  });
  const statusLine = h("p", {
    className: "wish-status",
    attrs: { role: "status", "aria-live": "polite", "aria-atomic": "true" },
  });
  statusLine.hidden = true;

  const fillLabel = h("span");
  const fillButton = h(
    "button",
    {
      className: "button primary wish-fill-button",
      attrs: {
        type: "button",
        "data-wish-action": "fill",
        "aria-describedby": `${promptId} ${noteId}`,
      },
    },
    fillLabel,
    icon("arrow-right"),
  );
  const copyButton = h("button", {
    className: "button wish-copy-button",
    attrs: {
      type: "button",
      "data-wish-action": "copy",
      "aria-describedby": `${promptId} ${noteId}`,
    },
  });
  const modelButton = h("button", {
    className: "wish-model-link",
    text: W.modelLink,
    attrs: { type: "button", "data-wish-action": "models" },
  });

  const inputs = new Map();
  const choices = h("fieldset", {
    className: "wish-choices",
    attrs: { "aria-label": W.choicesLabel },
  });
  for (const item of WISH_CASES) {
    const title = zh ? item.title.zh : item.title.en;
    const summary = zh ? item.summary.zh : item.summary.en;
    const input = h("input", {
      attrs: { type: "radio", name: fieldName, value: item.id },
    });
    const label = h(
      "label",
      { className: "wish-choice", attrs: { "data-wish-choice": item.id } },
      input,
      h(
        "span",
        { className: "wish-choice-copy" },
        h("span", { className: "wish-choice-title" }, icon(item.icon), h("span", { text: title })),
        h("span", { className: "wish-choice-desc", text: summary }),
      ),
    );
    input.checked = item.id === wishDraft.kind;
    input.addEventListener("change", () => {
      if (!input.checked || mode) return;
      wishDraft.kind = item.id;
      promptText.scrollTop = 0;
      clearStatus();
      sync();
    });
    inputs.set(item.id, input);
    choices.append(label);
  }

  const panel = h(
    "section",
    {
      className: "wish-panel",
      attrs: { "aria-labelledby": `wish-heading-${serial}`, "data-wish-panel": "" },
    },
    h(
      "div",
      { className: "wish-head" },
      h("span", { className: "wish-icon", attrs: { "aria-hidden": "true" } }, icon("compass")),
      h(
        "div",
        { className: "wish-head-copy" },
        h("h3", { id: `wish-heading-${serial}`, text: W.heading }),
        h("p", { className: "wish-lead", text: W.lead }),
      ),
      h("span", { className: "wish-badge", text: W.badge }),
    ),
    h(
      "div",
      { className: "wish-body" },
      choices,
      h(
        "div",
        { className: "wish-work" },
        lessonBar,
        preview,
        h("div", { className: "wish-prompt-meta" }, expand, supplement),
        idea,
        h("div", { className: "wish-actions" }, fillButton, copyButton, modelButton),
        statusLine,
        h(
          "p",
          { className: "wish-note", attrs: { id: noteId } },
          h("span", { className: "wish-cost" }, icon("info"), h("span", { text: W.costBadge })),
          h("span", { text: W.costNote }),
        ),
      ),
    ),
  );

  function clearStatus() {
    statusLine.hidden = true;
    statusLine.textContent = "";
    delete statusLine.dataset.tone;
    modelButton.classList.remove("is-attention");
  }

  function setStatus(tone, message) {
    statusLine.hidden = false;
    statusLine.dataset.tone = tone || "info";
    statusLine.textContent = message;
    if (statusLine.isConnected) statusLine.scrollIntoView({ block: "nearest", behavior: "instant" });
  }

  function sync() {
    const busy = Boolean(mode) || editor.editing;
    for (const item of WISH_CASES) {
      const input = inputs.get(item.id);
      const active = item.id === wishDraft.kind;
      input.checked = active;
      input.disabled = busy;
      const label = input.closest(".wish-choice");
      label.classList.toggle("is-selected", active);
      label.classList.toggle("is-disabled", busy);
    }
    const lesson = wishDraft.kind === "learn" && lessons.find((item) => item.id === wishDraft.lessonId);
    lessonBar.hidden = !lesson;
    clearLesson.disabled = busy;
    guideButton.disabled = busy;
    if (lesson) lessonFocus.textContent = lesson.title;
    const text = getWishPrompt(wishDraft.kind, zh, wishDraft.idea, lesson);
    if (promptText.textContent !== text) promptText.textContent = text;
    editor.root.hidden = !expanded;
    editor.sync(wishDraft.kind, text, Boolean(mode));
    promptText.hidden = editor.editing;
    promptText.classList.toggle("prompt-excerpt", !expanded);
    promptText.tabIndex = expanded ? 0 : -1;
    expand.textContent = expanded ? W.collapse : W.promptLabel;
    expand.setAttribute("aria-expanded", String(expanded));
    expand.disabled = busy;
    supplement.textContent = idea.hidden ? (wishDraft.idea.trim() ? W.ideaAdded : W.ideaLabel) : W.hideIdea;
    supplement.setAttribute("aria-expanded", String(!idea.hidden));
    supplement.disabled = busy;
    modelButton.disabled = busy;
    const excess = text.length - 4096;
    idea.readOnly = busy;
    idea.setAttribute("aria-invalid", String(excess > 0));
    if (excess > 0) setStatus("warn", W.tooLong(excess));
    fillButton.disabled = busy || excess > 0;
    copyButton.disabled = busy || excess > 0;
    fillLabel.textContent = mode === "filling" ? W.filling : W.fill;
    copyButton.textContent = mode === "copying" ? W.copying : W.copy;
    panel.setAttribute("aria-busy", String(Boolean(mode)));
  }

  async function copyPrompt() {
    if (mode) return;
    const text = promptText.textContent;
    mode = "copying";
    clearStatus();
    sync();
    try {
      const copied = await ctx.invoke("app.copyToolPrompt", { text });
      if (!panel.isConnected) return;
      if (copied !== true) throw new Error("copy not confirmed");
      mode = "";
      sync();
      setStatus("success", W.copySuccess);
    } catch {
      if (!panel.isConnected) return;
      mode = "";
      expanded = true;
      sync();
      revealWork();
      setStatus("error", W.copyFailed);
    }
  }

  async function fillPrompt() {
    if (mode) return;
    const text = promptText.textContent;
    mode = "filling";
    clearStatus();
    sync();
    try {
      const raw = await ctx.invoke("app.fill-prompt", { text });
      if (!panel.isConnected) return;
      const result = normalizeFillResult(raw);
      mode = "";
      sync();
      if (result.ok) {
        setStatus("success", W.fillSuccess);
        return;
      }
      const feedback = describeFillFailure(result.code, zh);
      setStatus(feedback.tone, feedback.message);
      if (feedback.code === "no-model") modelButton.classList.add("is-attention");
    } catch {
      if (!panel.isConnected) return;
      mode = "";
      sync();
      setStatus("error", W.fillError);
    }
  }

  fillButton.addEventListener("click", () => void fillPrompt());
  copyButton.addEventListener("click", () => void copyPrompt());
  modelButton.addEventListener("click", () => {
    clearStatus();
    ctx.go("models");
  });
  sync();
  return {
    panel,
    ask(lessonId) {
      if (mode || editor.editing) return;
      wishDraft.kind = "learn";
      wishDraft.lessonId = lessonId;
      expanded = false;
      promptText.scrollTop = 0;
      clearStatus();
      sync();
      panel.scrollIntoView({ block: "nearest", behavior: "instant" });
      expand.focus({ preventScroll: true });
    },
  };
}

function renderWelcome(root, ctx) {
  const { zh } = ctx;
  const words = texts().welcome;
  const lessons = zh ? lessonsZh : lessonsEn;
  const wrap = h("section", { className: "welcome", attrs: { "aria-label": texts().pages.welcome } });
  const guideButton = h("button", { className: "button primary", attrs: { type: "button", "aria-haspopup": "dialog", "data-offline-guide": "" } },
    icon("file-text"), zh ? "离线入门" : "Offline guide");
  const shellSlot = h("div", { className: "shell-prompt-slot", dataset: { shellPromptHost: "welcome" }, attrs: { hidden: true } });
  const about = h("button", { className: "welcome-notice-link", text: words.noticeLink, attrs: { type: "button", "aria-haspopup": "dialog" } });
  about.addEventListener("click", openAboutDialog);
  const disclaimer = h("p", { className: "welcome-disclaimer" }, words.noticeLine, " ", about);
  const ready = { model: null, shell: null };
  let progress = { current: "agent", done: [], skipped: [] };
  let readFailed = false;
  let leaving = false;
  let dialog;
  const lessonNumber = id => lessons.findIndex(item => item.id === id) + 1;

  function updateStart() {
    if (dialog?.open) dialog.dispatchEvent(new Event("update-readiness"));
    const index = lessonNumber(progress.current);
    const started = index > 1 || progress.done.length > 0 || progress.skipped.length > 0;
    start.update({ ...ready, started, lesson: lessons[index - 1]?.title || "" });
  }

  async function enterWorkspace() {
    if (leaving) return;
    leaving = true;
    try {
      if (!prefs.welcomed) await ctx.save({ welcomed: true });
      if (wrap.isConnected) await ctx.invoke("app.workspace");
    } catch (error) {
      ctx.notify(withDetail(zh ? "暂时无法进入工作区，请重试。" : "Could not enter the workspace. Try again.", error));
    } finally {
      leaving = false;
    }
  }

  function openSection(section, lessonId = "") {
    const trigger = section === "wish" ? "wish" : "options";
    navigate("welcome", { section, lessonId }, trigger);
  }

  const start = createStartPanel({
    zh, guideButton,
    onModels: () => ctx.go("models"),
    onExamples: () => ctx.go("examples"),
    onWorkspace: enterWorkspace,
    onResearch: () => ctx.go("research"),
    onOptions: () => openSection("options"),
    onWish: () => openSection("wish"),
  });

  const progressReady = ctx.invoke("app.lessonProgress").then(initial => {
    progress = initial;
    if (wrap.isConnected) updateStart();
  }).catch(() => { readFailed = true; });
  void ctx.invoke("app.modelReady").then(result => {
    ready.model = typeof result === "boolean" ? result : null;
    if (wrap.isConnected) updateStart();
  }).catch(() => {});
  shellSlot.addEventListener("shell-ready", event => {
    ready.shell = event.detail;
    updateStart();
  });
  if (shellPromptDismissed) {
    ctx.invoke("shell.status").then(value => {
      ready.shell = shellStateOf(value)?.ready ?? null;
      if (wrap.isConnected) updateStart();
    }).catch(() => {});
  }

  async function showGuide(id) {
    if (guideButton.disabled || dialog?.open || guideButton.getAttribute("aria-busy") === "true") return;
    guideButton.setAttribute("aria-busy", "true");
    try {
      const [{ createOfflineGuide }] = await Promise.all([import("./offline-guide.js"), progressReady]);
      if (!wrap.isConnected) return;
      if (readFailed) ctx.notify(zh ? "未能读取进度，仍可从第一课开始。" : "Progress unavailable. You can still read the lessons.");
      const initial = lessonNumber(id) ? { ...progress, current: id } : progress;
      let current = initial.current;
      const visit = (page, lessonId = current) => {
        route = { ...route, section: "guide", lessonId };
        ctx.go(page);
      };
      dialog = createOfflineGuide({
        zh, lessons, initial, ready,
        onSave: async value => {
          current = value.current;
          progress = value;
          updateStart();
          await ctx.invoke("app.saveLessonProgress", value);
          readFailed = false;
        },
        onModels: () => visit("models"),
        onNavigate: visit,
        onAsk: lessonId => {
          route = { ...route, section: "guide", lessonId };
          openSection("wish", lessonId);
        },
      });
      const opened = dialog;
      opened.addEventListener("close", () => {
        opened.remove();
        if (wrap.isConnected && dialog === opened && route.section === "guide") {
          route = { page: "welcome" };
          updateHistory("welcome", { replace: true });
          guideButton.focus({ preventScroll: true });
        }
      }, { once: true });
      wrap.append(dialog);
      dialog.showModal();
    } catch (error) {
      ctx.notify(withDetail(zh ? "离线入门未能打开。" : "Could not open the offline guide.", error));
    } finally {
      guideButton.removeAttribute("aria-busy");
    }
  }
  guideButton.addEventListener("click", () => void showGuide());
  if (route.section === "wish") {
    const wishes = buildWishPanel(ctx, lessons, guideButton);
    wrap.append(wishes.panel);
    if (route.lessonId && lessonNumber(route.lessonId) && !route.restoring) wishes.ask(route.lessonId);
    if (route.expanded) wrap.querySelector(".wish-expand")?.click();
    if (route.notes) wrap.querySelector(".wish-supplement")?.click();
  } else if (route.section === "options") {
    const list = h("div", { className: "option-list", attrs: { "aria-label": words.optionsLabel } });
    const extra = { page: "coop", icon: "network", title: words.coopTitle, desc: words.coopBody };
    for (const option of [...words.options, extra]) {
      const button = h("button", { className: "option-row", attrs: { type: "button", "data-option-page": option.page } },
        h("span", { className: "option-icon" }, icon(option.icon)),
        h("span", { className: "option-copy" }, h("strong", { text: option.title }), h("small", { text: option.desc })),
        icon("chevron-right", "option-chevron"));
      button.addEventListener("click", () => ctx.go(option.page));
      list.append(button);
    }
    wrap.append(h("div", { className: "options-heading" }, h("h2", { text: words.optionTitle }), h("p", { text: words.optionBody })), list);
  } else {
    const introduction = getWishPrompt("learn", zh, wishDraft.idea);
    const prepare = h("button", { className: "button", text: zh ? "查看或修改提示词" : "Review or edit prompt", attrs: { type: "button", "data-start-action": "intro" } });
    const copy = h("button", { className: "button primary", text: zh ? "复制入门提示词" : "Copy starter prompt", attrs: { type: "button", "data-copy-intro": "" } });
    prepare.addEventListener("click", () => {
      wishDraft.kind = "learn";
      wishDraft.lessonId = "";
      navigate("welcome", { section: "wish", expanded: true }, "intro");
    });
    copy.disabled = introduction.length > 4096;
    copy.addEventListener("click", async () => {
      copy.disabled = true;
      try {
        if (await ctx.invoke("app.copyToolPrompt", { text: introduction }) !== true) throw new Error();
        ctx.notify(words.wish.copySuccess);
      } catch {
        ctx.notify(zh ? "复制失败。点「查看或修改提示词」手动复制。" : "Open the prompt to select and copy it manually.");
      } finally {
        copy.disabled = false;
      }
    });
    const demo = h("button", { className: "prompt-link wish-demo", text: zh ? "看许愿示范" : "See an example", attrs: { type: "button", "aria-haspopup": "dialog", "data-wish-demo": "" } });
    demo.addEventListener("click", () => void showGuide("chat"));
    const actions = zh ? ["说出愿望", "回答 AI 的追问", "确认下一步"] : ["State your goal", "Answer follow-ups", "Agree on a plan"];
    const sample = h("section", { className: "intro-sample", attrs: { "aria-labelledby": "wish-intro-title" } },
      h("div", { className: "wish-demo-heading" },
        h("h3", { id: "wish-intro-title" }, icon("compass"), zh ? "向 AI 许愿，从一句话开始" : "Ask AI in your own words"),
        demo),
      h("p", { className: "wish-demo-lead", text: zh
        ? "在项目对话里直接说你想做什么。还没想清楚？让 AI 一次问你一个问题。"
        : "Tell AI your goal in the project chat. Unsure? Ask for one question at a time." }),
      h("ol", { className: "wish-steps" }, actions.map((label, index) =>
        h("li", {}, h("span", { text: String(index + 1), attrs: { "aria-hidden": "true" } }), label))),
      h("p", { className: "wish-demo-example", text: zh ? "第一次使用，可以这样说" : "Try this opening line" }),
      h("blockquote", { text: introduction.split("\n").filter(Boolean)[1] ?? introduction }),
      h("div", { className: "wish-actions" }, copy, prepare,
        h("span", { className: "wish-demo-cost", text: words.wish.costBadge })),
      h("p", { className: "wish-demo-note", text: wishDraft.idea.trim()
        ? (zh ? "全文包含你补充的想法，请先查看。复制后回到项目对话，按 Ctrl+V 粘贴，检查后发送。" : "The full text includes your note. Review it, paste it into the project chat with Ctrl+V and send it yourself.")
        : (zh ? "不用填写。复制后回到项目对话，按 Ctrl+V 粘贴，检查后手动发送。" : "No input required. Paste into a project chat with Ctrl+V, review, then send it yourself.") }));
    wrap.append(start.root, sample, shellSlot, disclaimer);
  }
  root.append(wrap);
  updateStart();
  if (route.section === "guide") void showGuide(route.lessonId);
}

/* Desktop settings page */

function renderDesktop(root, ctx) {
  const zh = ctx.zh;
  const S = zh ? STRINGS.zh : STRINGS.en;
  const D = S.desktop;
  const wrap = h("div", { className: "desktop-page" });

  wrap.append(h("p", { className: "desktop-preamble", text: D.preamble }));

  // Optional collaboration callout
  const coopTitle = h("h2", { className: "coop-callout-title", attrs: { id: "desktop-coop-title" } });
  coopTitle.append(document.createTextNode(D.coop.title), h("span", { className: "badge", text: D.coop.badge }));
  const coopEnabled = isRecord(ctx.prefs.coop) && typeof ctx.prefs.coop.enabled === "boolean" ? ctx.prefs.coop.enabled : null;
  if (coopEnabled !== null) {
    coopTitle.append(
      h("span", {
        className: `badge ${coopEnabled ? "is-on" : "is-off"}`,
        text: coopEnabled ? D.coop.statusOn : D.coop.statusOff,
      }),
    );
  }
  const coopOpen = h("button", { className: "button primary", attrs: { type: "button" } });
  coopOpen.append(h("span", { text: D.coop.button }), icon("arrow-right"));
  coopOpen.addEventListener("click", () => ctx.go("coop"));
  const callout = h(
    "section",
    { className: "coop-callout", attrs: { "aria-labelledby": "desktop-coop-title" } },
    h("span", { className: "coop-callout-icon" }, icon("network")),
    h("div", { className: "coop-callout-copy" }, coopTitle, h("p", { text: D.coop.body })),
    coopOpen,
  );
  wrap.append(callout);

  function buildSection(iconName, title, desc, key) {
    const headingId = `desktop-${key}-heading`;
    const section = h("section", {
      className: "settings-group",
      attrs: { "aria-labelledby": headingId },
    });
    const header = h(
      "div",
      { className: "group-header" },
      h("span", { className: "group-icon" }, icon(iconName)),
      h(
        "div",
        { className: "group-title-wrap" },
        h("h2", { text: title, attrs: { id: headingId } }),
        h("p", { text: desc }),
      ),
    );
    const body = h("div", { className: "group-body" });
    section.append(header, body);
    return { section, body };
  }

  function makeRowBase(id, title, desc, { label = true } = {}) {
    const row = h("div", { className: "setting-row" });
    const copy = h("div", { className: "setting-copy" });
    const titleId = `${id}-title`;
    const descId = `${id}-desc`;
    const titleNode = h(label ? "label" : "span", {
      className: "setting-title",
      text: title,
      attrs: label ? { id: titleId, for: id } : { id: titleId },
    });
    const descNode = h("p", { className: "setting-desc", text: desc, attrs: { id: descId } });
    const errorNode = h("p", { className: "inline-error", attrs: { role: "alert" }, hidden: true });
    copy.append(titleNode, descNode, errorNode);
    row.append(copy);
    return { row, copy, error: errorNode, titleId, descId };
  }

  function clearRowError(errorNode) {
    errorNode.hidden = true;
    errorNode.textContent = "";
  }

  function showRowError(errorNode, message) {
    errorNode.textContent = message;
    errorNode.hidden = false;
  }

  function makeToggle(key, copyText) {
    const id = `desktop-${key}`;
    const base = makeRowBase(id, copyText.title, copyText.desc, { label: true });
    const input = h("input", {
      className: "switch-input",
      attrs: {
        id,
        type: "checkbox",
        role: "switch",
        "aria-describedby": base.descId,
      },
    });
    input.checked = boolPref(ctx.prefs, key);
    base.row.append(input);
    input.addEventListener("change", async () => {
      if (input.disabled) return;
      const wanted = input.checked;
      const previous = boolPref(ctx.prefs, key);
      if (wanted === previous) return;
      clearRowError(base.error);
      input.disabled = true;
      base.row.setAttribute("aria-busy", "true");
      try {
        const next = await ctx.save({ [key]: wanted });
        if (!input.isConnected) return;
        input.checked = boolPref(next, key);
      } catch (error) {
        if (!input.isConnected) return;
        input.checked = previous;
        showRowError(base.error, withDetail(D.errors.save, error));
      } finally {
        if (input.isConnected) {
          input.disabled = false;
          base.row.removeAttribute("aria-busy");
        }
      }
    });
    return base.row;
  }

  function makeProviderEnvToggle() {
    const P = D.providerEnvKeys;
    const id = "desktop-provider-env-keys";
    const base = makeRowBase(id, P.title, P.desc, { label: true });
    base.row.classList.add("setting-row-wide");
    const statusNode = h("p", {
      className: "inline-status",
      attrs: { role: "status", "aria-live": "polite", hidden: true },
    });
    const impactDetails = h(
      "details",
      { className: "setting-more" },
      h("summary", { text: P.impactSummary }),
      h("p", { className: "setting-more-body", text: P.impactBody }),
    );
    base.copy.insertBefore(impactDetails, base.error);
    base.copy.insertBefore(statusNode, impactDetails);
    const input = h("input", {
      className: "switch-input",
      attrs: {
        id,
        type: "checkbox",
        role: "switch",
        "aria-describedby": base.descId,
      },
    });
    input.checked = ctx.prefs.providerEnvKeys === true;
    base.row.append(input);
    let busy = false;

    function clearStatus() {
      statusNode.hidden = true;
      statusNode.textContent = "";
    }

    async function applyProviderEnvKeys(wanted, previous) {
      if (busy) return;
      busy = true;
      clearRowError(base.error);
      clearStatus();
      input.disabled = true;
      base.row.setAttribute("aria-busy", "true");
      try {
        const next = await ctx.save({ providerEnvKeys: wanted });
        if (!input.isConnected) return;
        input.checked = next.providerEnvKeys === true;
        updateRestartState();
        statusNode.textContent = P.savedRestart;
        statusNode.hidden = false;
      } catch (error) {
        if (!input.isConnected) return;
        input.checked = previous;
        showRowError(base.error, withDetail(P.failed, error));
      } finally {
        busy = false;
        if (input.isConnected) {
          input.disabled = false;
          base.row.removeAttribute("aria-busy");
          if (document.activeElement === document.body || document.activeElement === shell?.main) {
            input.focus({ preventScroll: true });
          }
        }
      }
    }

    input.addEventListener("change", async () => {
      if (busy || input.disabled) return;
      const wanted = input.checked;
      const previous = ctx.prefs.providerEnvKeys === true;
      if (wanted === previous) return;
      clearRowError(base.error);
      clearStatus();
      if (wanted) {
        input.checked = previous;
        const confirmed = await openConfirmDialog(P);
        if (!confirmed) {
          if (input.isConnected) {
            input.checked = previous;
            input.focus({ preventScroll: true });
          }
          return;
        }
        if (!input.isConnected) return;
        input.checked = true;
        await applyProviderEnvKeys(true, false);
      } else {
        await applyProviderEnvKeys(false, previous);
      }
    });

    return base.row;
  }

  function makeUpstreamToggle() {
    const U = D.upstream;
    const id = "desktop-upstream";
    const base = makeRowBase(id, U.title, U.desc, { label: true });
    const statusNode = h("p", {
      className: "inline-status",
      attrs: { role: "status", "aria-live": "polite" },
      hidden: true,
    });
    base.copy.insertBefore(statusNode, base.error);
    const input = h("input", {
      className: "switch-input",
      attrs: {
        id,
        type: "checkbox",
        role: "switch",
        "aria-describedby": base.descId,
      },
    });
    input.checked = ctx.prefs.upstreamServices === true;
    base.row.append(input);
    let busy = false;

    function clearStatus() {
      statusNode.hidden = true;
      statusNode.textContent = "";
    }

    async function applyUpstream(wanted, previous) {
      if (busy) return;
      busy = true;
      clearRowError(base.error);
      clearStatus();
      input.disabled = true;
      base.row.setAttribute("aria-busy", "true");
      try {
        const result = await ctx.invoke("app.upstream", { enabled: wanted });
        if (!isRecord(result)) throw new Error(U.unknownCode);
        if (result.ok !== true) {
          const code = typeof result.code === "string" ? result.code.trim() : "";
          throw new Error(code ? `${U.codePrefix}${code}` : U.unknownCode);
        }
        const saved = typeof result.upstreamServices === "boolean" ? result.upstreamServices : wanted;
        if (input.isConnected) input.checked = saved;
        let refreshed = false;
        try {
          const latest = await invokeRaw("prefs.get");
          if (isRecord(latest)) {
            replacePrefs(latest);
            refreshed = true;
          }
        } catch (error) {
          console.warn("[center] Unable to refresh settings after app.upstream.", error);
        }
        if (!refreshed || typeof ctx.prefs.upstreamServices !== "boolean") {
          ctx.prefs.upstreamServices = saved;
        }
        updateRestartState();
        if (!input.isConnected) return;
        input.checked = ctx.prefs.upstreamServices === true;
        statusNode.textContent = U.savedRestart;
        statusNode.hidden = false;
      } catch (error) {
        if (!input.isConnected) return;
        input.checked = previous;
        showRowError(base.error, withDetail(U.failed, error));
      } finally {
        busy = false;
        if (input.isConnected) {
          input.disabled = false;
          base.row.removeAttribute("aria-busy");
          if (document.activeElement === document.body || document.activeElement === shell?.main) {
            input.focus({ preventScroll: true });
          }
        }
      }
    }

    input.addEventListener("change", async () => {
      if (busy || input.disabled) return;
      const wanted = input.checked;
      const previous = ctx.prefs.upstreamServices === true;
      if (wanted === previous) return;
      clearRowError(base.error);
      clearStatus();
      if (wanted) {
        input.checked = previous;
        const confirmed = await openConfirmDialog();
        if (!confirmed) {
          if (input.isConnected) {
            input.checked = previous;
            input.focus({ preventScroll: true });
          }
          return;
        }
        if (!input.isConnected) return;
        await applyUpstream(true, false);
      } else {
        await applyUpstream(false, previous);
      }
    });

    return base.row;
  }

  const stack = h("div", { className: "settings-stack" });

  // Language and display
  const displaySection = buildSection("sliders", D.display.title, D.display.desc, "display");
  const languageBase = makeRowBase("desktop-language", D.language.title, D.language.desc, { label: true });
  const languageSelect = h("select", {
    attrs: {
      id: "desktop-language",
      "aria-describedby": languageBase.descId,
    },
  });
  languageSelect.append(
    h("option", { text: D.language.zh, attrs: { value: "zh" } }),
    h("option", { text: D.language.en, attrs: { value: "en" } }),
  );
  languageSelect.value = languageOf(ctx.prefs);
  languageBase.row.append(
    h("div", { className: "setting-control" }, h("div", { className: "select-wrap" }, languageSelect)),
  );
  languageSelect.addEventListener("change", async () => {
    const wanted = languageSelect.value;
    const previous = languageOf(ctx.prefs);
    if (wanted === previous) return;
    clearRowError(languageBase.error);
    languageSelect.disabled = true;
    languageBase.row.setAttribute("aria-busy", "true");
    try {
      await ctx.save({ language: wanted });
    } catch (error) {
      if (!languageSelect.isConnected) return;
      languageSelect.value = previous;
      showRowError(languageBase.error, withDetail(D.errors.save, error));
    } finally {
      if (languageSelect.isConnected) {
        languageSelect.disabled = false;
        languageBase.row.removeAttribute("aria-busy");
        languageSelect.value = languageOf(ctx.prefs);
      }
    }
  });

  const uiRows = {};
  let uiBusy = false;

  function syncUiAvailability() {
    for (const row of Object.values(uiRows)) row.setDisabled(uiBusy);
  }

  async function commitUi(changes, sourceRow) {
    if (uiBusy) return;
    const previous = uiSnapshot(ctx.prefs);
    const candidate = { ...previous, ...changes };
    if (canonical(previous) === canonical(candidate)) {
      for (const row of Object.values(uiRows)) {
        row.clearError();
        row.setValue(row.read(previous));
      }
      return;
    }
    uiBusy = true;
    syncUiAvailability();
    for (const row of Object.values(uiRows)) row.clearError();
    try {
      const next = await ctx.save({ ui: candidate });
      if (!root.isConnected) return;
      const saved = uiSnapshot(next);
      for (const row of Object.values(uiRows)) row.setValue(row.read(saved));
    } catch (error) {
      if (!root.isConnected) return;
      for (const row of Object.values(uiRows)) row.setValue(row.read(previous));
      sourceRow.showError(withDetail(D.errors.uiSave, error));
    } finally {
      uiBusy = false;
      if (root.isConnected) syncUiAvailability();
    }
  }

  function makeRangeRow({ key, copyText, min, max, step, defaultValue, read, write, format }) {
    const id = `desktop-${key}`;
    const base = makeRowBase(id, copyText.title, copyText.desc, { label: true });
    const input = h("input", {
      className: "range-input",
      attrs: {
        id,
        type: "range",
        min: String(min),
        max: String(max),
        step: String(step),
        "aria-describedby": base.descId,
      },
    });
    const output = h("output", { className: "range-value", attrs: { for: id } });
    const reset = h("button", {
      className: "range-reset",
      text: copyText.reset,
      attrs: { type: "button" },
    });
    const control = h("div", { className: "range-control" }, input, output, reset);
    base.row.append(h("div", { className: "setting-control" }, control));
    let display = defaultValue;

    function setValue(next) {
      display = next;
      const text = format(next);
      input.value = String(next);
      input.setAttribute("aria-valuetext", text);
      output.textContent = text;
      reset.disabled = uiBusy || next === defaultValue;
    }

    const api = {
      read(snapshot) {
        return read(snapshot);
      },
      write(nextDisplay) {
        return write(nextDisplay);
      },
      setValue,
      setDisabled(disabled) {
        input.disabled = disabled;
        reset.disabled = disabled || display === defaultValue;
      },
      clearError() {
        clearRowError(base.error);
      },
      showError(message) {
        showRowError(base.error, message);
      },
    };
    uiRows[key] = api;
    setValue(read(uiSnapshot(ctx.prefs)));

    input.addEventListener("input", () => {
      display = Number(input.value);
      const text = format(display);
      input.setAttribute("aria-valuetext", text);
      output.textContent = text;
      reset.disabled = uiBusy || display === defaultValue;
      clearRowError(base.error);
    });
    input.addEventListener("change", () => {
      void commitUi({ [key]: api.write(Number(input.value)) }, api);
    });
    reset.addEventListener("click", () => {
      void commitUi({ [key]: api.write(defaultValue) }, api);
    });
    return base.row;
  }

  const zoomRow = makeRangeRow({
    key: "zoom",
    copyText: D.zoom,
    min: 50,
    max: 300,
    step: 1,
    defaultValue: 130,
    read: (snapshot) => Math.round(snapshot.zoom * 100),
    write: (percent) => Math.round(Math.min(300, Math.max(50, percent))) / 100,
    format: (value) => `${value}%`,
  });
  displaySection.body.append(languageBase.row, zoomRow);
  stack.append(displaySection.section);

  // Window and background
  const windowSection = buildSection("monitor", D.window.title, D.window.desc, "window");
  windowSection.body.append(makeToggle("tray", D.tray), makeToggle("preventSleep", D.preventSleep));
  stack.append(windowSection.section);

  // Conversations and workspace
  const workspaceSection = buildSection("layers", D.workspace.title, D.workspace.desc, "workspace");
  workspaceSection.body.append(
    makeToggle("notificationsDefaultOn", D.notifications),
    makeToggle("exportMarkdown", D.exportMarkdown),
    makeToggle("skillMentions", D.skillMentions),
  );
  stack.append(workspaceSection.section);

  // Advanced details
  const advanced = h("details", { className: "advanced-details" });
  const advancedSummary = document.createElement("summary");
  advancedSummary.append(
    h("span", { className: "advanced-summary-icon" }, icon("sliders")),
    h(
      "span",
      { className: "advanced-summary-text" },
      h("span", { className: "advanced-summary-title", text: D.advanced.title }),
      h("span", { className: "advanced-summary-desc", text: D.advanced.desc }),
    ),
  );
  const advancedBody = h("div", { className: "advanced-body" });
  const terminalRow = makeRangeRow({
    key: "terminalFontSize",
    copyText: D.terminal,
    min: 6,
    max: 48,
    step: 1,
    defaultValue: 12,
    read: (snapshot) => snapshot.terminalFontSize,
    write: (size) => Math.round(Math.min(48, Math.max(6, size))),
    format: (value) => `${value} px`,
  });
  const replayBase = makeRowBase("desktop-replay", D.replay.title, D.replay.desc, { label: false });
  const replayButton = h("button", {
    className: "button setting-action",
    text: D.replay.button,
    attrs: { type: "button", "aria-describedby": replayBase.descId },
  });
  replayBase.row.append(replayButton);
  let replayBusy = false;
  replayButton.addEventListener("click", async () => {
    if (replayBusy) return;
    replayBusy = true;
    replayButton.disabled = true;
    clearRowError(replayBase.error);
    replayBase.row.setAttribute("aria-busy", "true");
    try {
      await ctx.save({ welcomed: false });
      ctx.go("welcome");
    } catch (error) {
      if (!replayButton.isConnected) return;
      replayBusy = false;
      replayButton.disabled = false;
      replayBase.row.removeAttribute("aria-busy");
      showRowError(replayBase.error, withDetail(D.errors.save, error));
    }
  });
  advancedBody.append(
    terminalRow,
    makeToggle("fileReveal", D.fileReveal),
    makeToggle("projectDelete", D.projectDelete),
    makeProviderEnvToggle(),
    makeUpstreamToggle(),
    replayBase.row,
  );
  advanced.append(advancedSummary, advancedBody);
  stack.append(advanced);

  wrap.append(stack);
  wrap.append(
    h(
      "p",
      { className: "desktop-footnote" },
      icon("shield"),
      h("span", { text: D.footnote }),
    ),
  );
  root.append(wrap);
}

/* Boot */

async function bootApp() {
  if (!shellTemplate) throw new Error("The settings center shell template is missing.");
  registerOnPage();

  const routeFromUrl = readRoutePage();
  try {
    const result = await invokeRaw("prefs.get");
    if (!isRecord(result)) throw new Error("The main process did not return a complete settings object.");
    prefs = {};
    replacePrefs(result);
    baseline = deepClone(prefs);
    loaded = true;
    loadError = null;
  } catch (error) {
    loaded = false;
    loadError = error;
    prefs = {};
    baseline = {};
  }

  const requestedPage = normalizePage(pendingRoute) || routeFromUrl;
  if (requestedPage) pageRequested = true;
  currentPage = requestedPage || (prefs.welcomed === true ? "desktop" : "welcome");
  if (!currentPage) currentPage = "desktop";
  route = { page: currentPage };
  buildShell();
  ready = true;
  updateHistory(currentPage, { replace: true });
  restartNeeded = differsFromBaseline();
  syncShell();

  if (!loaded) {
    showLoadFailure();
    return;
  }
  await renderCurrentPage({ focus: false });
}

window.addEventListener("popstate", handlePopState);
window.addEventListener("beforeunload", event => {
  if (!unsavedInput?.()) return;
  event.preventDefault();
  event.returnValue = false;
});

void bootApp().catch((error) => {
  console.error("[center] Failed to start.", error);
  if (boot) {
    boot.className = "boot";
    const retry = h("button", { className: "button primary", text: texts().shell.retry, attrs: { type: "button" } });
    retry.addEventListener("click", () => window.location.reload());
    const panel = h(
      "div",
      { className: "state-panel is-error", attrs: { role: "alert" } },
      h("span", { className: "state-icon" }, icon("alert")),
      h("h2", { text: texts().shell.loadErrorTitle }),
      h("p", { className: "muted", text: errorMessage(error) }),
      h("div", { className: "state-actions" }, retry),
    );
    boot.replaceChildren(panel);
  }
});
