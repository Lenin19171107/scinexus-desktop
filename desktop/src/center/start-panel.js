const SVG_NS = "http://www.w3.org/2000/svg";
const BRAND_MARK_URL = new URL("../splash/brand.svg", import.meta.url).href;

let panelSerial = 0;

const COPY = {
  zh: {
    localName: ["科研", "枢纽"],
    descriptor: "科研智能体工作台 · 连接模型、工具与研究",
    tagline: "让每一位科研人都无门槛地使用上科研Agent！",
    lead: "第一次用？先看十节短课。已有经验？随时进入工作区。",
    startGuide: "免费离线入门",
    continueGuide: "继续离线入门",
    guideNoteStart: "无需模型，直接在应用内阅读。",
    guideNoteContinue: "从上次的离线进度继续。",
    lastLesson: (title) => `上次学到：${title}`,
    otherActions: "其他入口",
    models: "接入我的模型",
    examples: "科研示例",
    workspace: "进入工作区",
    assurancesLabel: "使用说明",
    assurances: [
      { icon: "shield", text: "软件免费开源，不强制订阅。" },
      { icon: "info", text: "离线阅读免费，第三方服务可能收费。" },
    ],
    statusRegion: "本机状态与更多入口",
    statusTitle: "本机状态",
    statusMeta: "仅本机配置与检测",
    modelTitle: "模型",
    shellTitle: "命令环境",
    modelStatus: (value) => {
      if (value === true) {
        return { tone: "local", label: "已配置模型，未验证连接", note: "可进入工作区，新建项目并选择模型。" };
      }
      if (value === false) {
        return { tone: "off", label: "尚未配置模型", note: "可以先看科研示例，想对话时再接入。" };
      }
      return { tone: "unknown", label: "模型状态未读取", note: "等待配置中心提供本机状态。" };
    },
    shellStatus: (value) => {
      if (value === true) {
        return { tone: "ok", label: "PowerShell 7 已检测到", note: "命令任务可使用该本机环境。" };
      }
      if (value === false) {
        return { tone: "warn", label: "PowerShell 7 未检测到", note: "普通对话仍可继续，命令任务会等待安装。" };
      }
      return { tone: "unknown", label: "PowerShell 7 状态未读取", note: "等待配置中心提供本机检测结果。" };
    },
    linksLabel: "研究记录与设置",
    research: "研究记录",
    wish: "向 AI 许愿",
    options: "更多设置",
  },
  en: {
    localName: null,
    descriptor: "Research Agent Workspace · Connecting models, tools, and research",
    tagline: "Making AI research agents accessible to every researcher!",
    lead: "New here? Explore ten short lessons. Already familiar? Go straight to the workspace.",
    startGuide: "Free offline guide",
    continueGuide: "Continue offline guide",
    guideNoteStart: "No model needed. Read at your own pace.",
    guideNoteContinue: "Resume from your saved offline progress.",
    lastLesson: (title) => `Last lesson: ${title}`,
    otherActions: "Other ways to start",
    models: "Connect my model",
    examples: "Research examples",
    workspace: "Enter workspace",
    assurancesLabel: "Good to know",
    assurances: [
      { icon: "shield", text: "Free and open source. No subscription required." },
      { icon: "info", text: "Read offline for free. Third-party services may charge." },
    ],
    statusRegion: "On-device status and more ways to start",
    statusTitle: "On this device",
    statusMeta: "Local configuration and checks only",
    modelTitle: "Model",
    shellTitle: "Command shell",
    modelStatus: (value) => {
      if (value === true) {
        return {
          tone: "local",
          label: "Configured, connection unverified",
          note: "Open a project in the workspace and select a model.",
        };
      }
      if (value === false) {
        return {
          tone: "off",
          label: "No model configured",
          note: "Explore examples first. Connect a model when you want to chat.",
        };
      }
      return { tone: "unknown", label: "Model status not read", note: "Waiting for the settings center to read local state." };
    },
    shellStatus: (value) => {
      if (value === true) {
        return { tone: "ok", label: "PowerShell 7 detected", note: "Command tasks can use this local environment." };
      }
      if (value === false) {
        return {
          tone: "warn",
          label: "PowerShell 7 not detected",
          note: "Ordinary chat still works; command tasks wait for installation.",
        };
      }
      return {
        tone: "unknown",
        label: "PowerShell 7 status not read",
        note: "Waiting for the settings center to read local checks.",
      };
    },
    linksLabel: "Research record and settings",
    research: "Research record",
    wish: "Ask AI",
    options: "More settings",
  },
};

function makeElement(tagName, className, text) {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeIcon(name) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (name === "bubble") {
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.7");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    const outline = document.createElementNS(SVG_NS, "path");
    outline.setAttribute(
      "d",
      "M4.5 5h15A1.5 1.5 0 0 1 21 6.5v8A1.5 1.5 0 0 1 19.5 16H11l-4.5 4v-4H4.5A1.5 1.5 0 0 1 3 14.5v-8A1.5 1.5 0 0 1 4.5 5Z",
    );
    const lines = document.createElementNS(SVG_NS, "path");
    lines.setAttribute("d", "M8 9h8M8 12.5h5.5");
    svg.append(outline, lines);
    return svg;
  }
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

function makeActionButton({ action, label, iconName, className, callback }) {
  const button = makeElement("button", className);
  button.setAttribute("type", "button");
  button.setAttribute("data-start-action", action);
  button.append(makeIcon(iconName), makeElement("span", "start-panel__button-label", label));
  button.addEventListener("click", () => {
    if (typeof callback === "function") callback();
  });
  return button;
}

function makeBrandLockup(copy, titleId) {
  const mark = makeElement("img", "start-panel__mark");
  for (const [name, value] of Object.entries({ alt: "", width: "56", height: "56", decoding: "async" })) {
    mark.setAttribute(name, value);
  }
  mark.addEventListener("error", () => { mark.hidden = true; }, { once: true });
  mark.setAttribute("src", BRAND_MARK_URL);

  const title = makeElement("h2", "start-panel__title");
  title.id = titleId;
  title.setAttribute("tabindex", "-1");
  title.setAttribute("translate", "no");
  const wordmark = makeElement("span", "start-panel__wordmark", "Sci");
  wordmark.append(makeElement("b", "", "Nexus"));
  title.append(wordmark);
  if (copy.localName) {
    const [lead, hub] = copy.localName;
    const localName = makeElement("span", "start-panel__local-name", lead);
    localName.append(makeElement("b", "", hub));
    title.append(" ", localName);
  }

  const identity = makeElement("div", "start-panel__identity");
  identity.append(title, makeElement("p", "start-panel__descriptor", copy.descriptor));
  const brand = makeElement("div", "start-panel__brand");
  brand.append(mark, identity);
  return brand;
}

export function createStartPanel({
  zh = true,
  guideButton = null,
  onModels,
  onExamples,
  onWorkspace,
  onResearch,
  onOptions,
  onWish,
} = {}) {
  const copy = zh === false ? COPY.en : COPY.zh;
  const serial = ++panelSerial;
  const titleId = `start-panel-title-${serial}`;
  const state = { model: null, shell: null, lesson: "", started: false };

  const root = makeElement("section", "start-panel");
  root.setAttribute("aria-labelledby", titleId);

  const intro = makeElement("div", "start-panel__intro");
  const head = makeElement("header", "start-panel__head");
  const brand = makeBrandLockup(copy, titleId);
  const tagline = makeElement("p", "start-panel__tagline", copy.tagline);
  const lead = makeElement("p", "start-panel__lead", copy.lead);
  head.append(brand, tagline, lead);

  let ownedGuideLabel = null;
  let guide;
  if (guideButton && guideButton.nodeType === 1) {
    guide = guideButton;
    guide.classList.add("button", "primary", "start-panel__guide");
    if (!guide.getAttribute("type")) guide.setAttribute("type", "button");
  } else {
    guide = makeElement("button", "button primary start-panel__guide");
    guide.setAttribute("type", "button");
    guide.setAttribute("data-offline-guide", "");
    guide.setAttribute("aria-haspopup", "dialog");
    guide.append(makeIcon("file-text"));
    ownedGuideLabel = makeElement("span", "start-panel__guide-label", copy.startGuide);
    guide.append(ownedGuideLabel);
  }

  function setGuideLabel(label) {
    if (ownedGuideLabel) {
      ownedGuideLabel.textContent = label;
    } else {
      const directText = Array.from(guide.childNodes || []).find(
        (node) => node.nodeType === 3 && (node.nodeValue || "").trim(),
      );
      if (directText) {
        directText.nodeValue = label;
      } else {
        const spans =
          typeof guide.querySelectorAll === "function" ? Array.from(guide.querySelectorAll("span")) : [];
        const textSpan = spans.find((span) => !(typeof span.querySelector === "function" && span.querySelector("svg")));
        if (textSpan) {
          textSpan.textContent = label;
        } else {
          ownedGuideLabel = makeElement("span", "start-panel__guide-label", label);
          guide.append(ownedGuideLabel);
        }
      }
    }
    if (guide.hasAttribute("aria-label")) guide.setAttribute("aria-label", label);
  }

  const wishButton = makeActionButton({
    action: "wish",
    label: copy.wish,
    iconName: "bubble",
    className: "button start-panel__wish",
    callback: onWish,
  });

  const launch = makeElement("div", "start-panel__launch");
  const launchCopy = makeElement("div", "start-panel__launch-copy");
  const guideNote = makeElement("p", "start-panel__guide-note", copy.guideNoteStart);
  guideNote.setAttribute("aria-live", "polite");
  const lessonLine = makeElement("p", "start-panel__lesson", "");
  lessonLine.setAttribute("aria-live", "polite");
  lessonLine.hidden = true;
  launchCopy.append(guideNote, lessonLine);
  launch.append(guide, wishButton, launchCopy);

  const secondary = makeElement("div", "start-panel__secondary");
  secondary.setAttribute("role", "group");
  secondary.setAttribute("aria-label", copy.otherActions);
  secondary.append(
    makeActionButton({
      action: "models",
      label: copy.models,
      iconName: "cpu",
      className: "button start-panel__secondary-button",
      callback: onModels,
    }),
    makeActionButton({
      action: "examples",
      label: copy.examples,
      iconName: "flask",
      className: "button start-panel__secondary-button",
      callback: onExamples,
    }),
    makeActionButton({
      action: "workspace",
      label: copy.workspace,
      iconName: "folder",
      className: "button start-panel__secondary-button",
      callback: onWorkspace,
    }),
  );

  const assurances = makeElement("ul", "start-panel__assurances");
  assurances.setAttribute("aria-label", copy.assurancesLabel);
  for (const assurance of copy.assurances) {
    const item = makeElement("li", "start-panel__assurance");
    item.append(makeIcon(assurance.icon), makeElement("span", "", assurance.text));
    assurances.append(item);
  }
  intro.append(head, launch, secondary, assurances);

  const side = makeElement("aside", "start-panel__side");
  side.setAttribute("aria-label", copy.statusRegion);
  const sideHead = makeElement("div", "start-panel__side-head");
  sideHead.append(
    makeElement("h3", "start-panel__side-title", copy.statusTitle),
    makeElement("span", "start-panel__side-meta", copy.statusMeta),
  );

  function createStatusRow(key, term) {
    const row = makeElement("div", "start-panel__status");
    row.setAttribute("data-status", key);
    row.setAttribute("data-tone", "unknown");
    const dt = makeElement("dt", "");
    const dot = makeElement("span", "start-panel__status-dot");
    dot.setAttribute("aria-hidden", "true");
    dt.append(dot, makeElement("span", "", term));
    const dd = makeElement("dd", "");
    dd.setAttribute("aria-live", "polite");
    const label = makeElement("span", "start-panel__status-label", "");
    const note = makeElement("span", "start-panel__status-note", "");
    dd.append(label, note);
    row.append(dt, dd);
    return { row, label, note };
  }

  const modelRow = createStatusRow("model", copy.modelTitle);
  const shellRow = createStatusRow("shell", copy.shellTitle);
  const statusList = makeElement("dl", "start-panel__status-list");
  statusList.append(modelRow.row, shellRow.row);

  const links = makeElement("nav", "start-panel__links");
  links.setAttribute("aria-label", copy.linksLabel);
  links.append(
    makeActionButton({
      action: "research",
      label: copy.research,
      iconName: "file-text",
      className: "link-button start-panel__link",
      callback: onResearch,
    }),
    makeActionButton({
      action: "options",
      label: copy.options,
      iconName: "sliders",
      className: "link-button start-panel__link",
      callback: onOptions,
    }),
  );

  side.append(sideHead, statusList, links);
  root.append(intro, side);

  function render() {
    const started = state.started === true;
    setGuideLabel(started ? copy.continueGuide : copy.startGuide);
    guideNote.textContent = started ? copy.guideNoteContinue : copy.guideNoteStart;
    const showLesson = started && Boolean(state.lesson);
    lessonLine.hidden = !showLesson;
    lessonLine.textContent = showLesson ? copy.lastLesson(state.lesson) : "";

    const modelInfo = copy.modelStatus(state.model);
    modelRow.row.setAttribute("data-tone", modelInfo.tone);
    modelRow.label.textContent = modelInfo.label;
    modelRow.note.textContent = modelInfo.note;

    const shellInfo = copy.shellStatus(state.shell);
    shellRow.row.setAttribute("data-tone", shellInfo.tone);
    shellRow.label.textContent = shellInfo.label;
    shellRow.note.textContent = shellInfo.note;
  }

  function update(next = {}) {
    const patch = next && typeof next === "object" ? next : {};
    if (Object.prototype.hasOwnProperty.call(patch, "model")) {
      state.model = typeof patch.model === "boolean" ? patch.model : null;
    }
    if (Object.prototype.hasOwnProperty.call(patch, "shell")) {
      state.shell = typeof patch.shell === "boolean" ? patch.shell : null;
    }
    if (Object.prototype.hasOwnProperty.call(patch, "lesson")) {
      state.lesson = typeof patch.lesson === "string" ? patch.lesson.trim() : "";
    }
    if (Object.prototype.hasOwnProperty.call(patch, "started")) {
      state.started = patch.started === true;
    }
    render();
  }

  update({});
  return { root, update };
}
