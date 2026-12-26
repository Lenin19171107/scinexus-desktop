import { examplesZh, examplesEn } from "./example-data.js";
import { chatOnly } from "../coop/guidance.mjs";
import { describeFillFailure, normalizeFillResult } from "./wishes.js";

const SVG_NS = "http://www.w3.org/2000/svg";

let instanceSerial = 0;
let lastSelectedId = "";

const COPY = {
  zh: {
    heading: "先读一份虚构研究，再决定怎么问",
    lede: "从目录选一个片段，看清研究问题、原始材料、推导过程和结论的边界。示例只读，无需模型，也不会联网请求、自动运行或发送消息。",
    readOnly: "只读虚构示例",
    noModel: "无需模型",
    research: "打开研究记录",
    directoryTitle: "示例目录",
    directoryLabel: "科研示例目录",
    directoryCount: (count) => `${count} 个虚构片段`,
    untitled: "未命名示例",
    emptyTitle: "暂时没有可读的示例",
    emptyBody: "示例数据尚未就绪。你仍可以打开研究记录，或先到模型页查看接入方式。",
    question: "研究问题",
    materialsTitle: "原始材料与证据",
    materialsHint: "点击条目展开虚构原始记录",
    noMaterials: "这个示例没有提供额外材料。",
    stepsTitle: "推导过程",
    noSteps: "这个示例没有提供推导步骤。",
    resultsTitle: "结果",
    noResults: "这个示例没有提供结果条目。",
    conclusionTitle: "结论",
    limitsTitle: "解释边界",
    limitsNote: "虚构示例，不是真实研究结论",
    missing: "本示例未填写这一项。",
    promptTitle: "想用 AI 继续探讨？",
    promptSub: "可以先复制提示词。接入模型后，也可以填入工作区的空白输入框。",
    promptLabel: "示例提示词",
    previewShow: "展开全文",
    previewHide: "收起全文",
    copy: "复制提示词",
    copying: "正在复制…",
    fill: "填入空白编辑器",
    filling: "正在填入…",
    models: "接入或查看模型",
    copied: "提示词已复制。粘贴到工作区后，请检查并手动发送。",
    copyFailed: "未能复制。已展开提示词，请选中正文手动复制。",
    fillSuccess: "已填入空白编辑器。请在工作区检查后再手动发送。",
    promptNote: "只复制提问方式，不附带示例数据。请检查后手动发送，模型服务可能收费。",
    counts: {
      materials: (count) => `${count} 份材料`,
      steps: (count) => `${count} 步推导`,
      results: (count) => `${count} 项结果`,
    },
    countsLabel: "示例包含",
  },
  en: {
    heading: "Read a fictional study before you ask",
    lede: "Choose a case from the directory to inspect its question, source material, reasoning, and limits. Examples are read-only and need no model; nothing goes online, runs automatically, or sends messages.",
    readOnly: "Read-only examples",
    noModel: "No model needed",
    research: "Research record",
    directoryTitle: "Example directory",
    directoryLabel: "Research example directory",
    directoryCount: (count) => `${count} fictional case${count === 1 ? "" : "s"}`,
    untitled: "Untitled example",
    emptyTitle: "No examples are available yet",
    emptyBody: "The example data is not ready. You can still open the research record or check how to connect a model.",
    question: "Research question",
    materialsTitle: "Source material and evidence",
    materialsHint: "Expand an item to read the fictional source record",
    noMaterials: "This example includes no extra source material.",
    stepsTitle: "How the reasoning unfolds",
    noSteps: "This example includes no reasoning steps.",
    resultsTitle: "Results",
    noResults: "This example includes no result items.",
    conclusionTitle: "Conclusion",
    limitsTitle: "Limits of interpretation",
    limitsNote: "Fictional example, not a real research finding",
    missing: "Not provided for this example.",
    promptTitle: "Want to explore this with AI?",
    promptSub: "Copy the prompt now, or connect a model and fill an empty workspace input.",
    promptLabel: "Example prompt",
    previewShow: "Show full prompt",
    previewHide: "Collapse prompt",
    copy: "Copy prompt",
    copying: "Copying…",
    fill: "Fill empty editor",
    filling: "Filling…",
    models: "Connect or view models",
    copied: "Prompt copied. Paste it into the workspace, review it, and send it yourself.",
    copyFailed: "Could not copy. The prompt is expanded; select the text and copy it manually.",
    fillSuccess: "Filled into the empty editor. Review it in the workspace before sending it yourself.",
    promptNote: "Only the prompt is included. Review it and send it yourself. Model charges may apply.",
    counts: {
      materials: (count) => `${count} material${count === 1 ? "" : "s"}`,
      steps: (count) => `${count} step${count === 1 ? "" : "s"}`,
      results: (count) => `${count} result${count === 1 ? "" : "s"}`,
    },
    countsLabel: "Example contains",
  },
};

function textOf(value) {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function normalizePairs(value, firstKey, secondKey) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => item && typeof item === "object")
    .map((item) => ({
      [firstKey]: textOf(item[firstKey]).trim(),
      [secondKey]: textOf(item[secondKey]).trim(),
    }))
    .filter((item) => item[firstKey] || item[secondKey]);
}

function normalizeExamples(value, copy) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const result = [];
  value.forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const id = textOf(raw.id).trim() || `example-${index + 1}`;
    if (seen.has(id)) return;
    seen.add(id);
    result.push({
      id,
      title: textOf(raw.title).trim() || copy.untitled,
      summary: textOf(raw.summary).trim(),
      question: textOf(raw.question).trim(),
      materials: normalizePairs(raw.materials, "title", "text"),
      steps: normalizePairs(raw.steps, "title", "text"),
      results: normalizePairs(raw.results, "label", "value"),
      conclusion: textOf(raw.conclusion).trim(),
      limits: textOf(raw.limits).trim(),
      prompt: textOf(raw.prompt).trim() ? chatOnly(copy === COPY.zh) + "\n\n" + textOf(raw.prompt).trim() : "",
    });
  });
  return result;
}

function makeElement(tag, options = {}, ...children) {
  const node = document.createElement(tag);
  if (options.className) node.className = options.className;
  if (options.id) node.id = options.id;
  if (options.text !== undefined) node.textContent = String(options.text);
  if (options.attrs) {
    for (const [name, value] of Object.entries(options.attrs)) {
      if (value === false || value === null || value === undefined) continue;
      node.setAttribute(name, value === true ? "" : String(value));
    }
  }
  if (options.dataset) {
    for (const [name, value] of Object.entries(options.dataset)) {
      if (value !== undefined && value !== null) node.dataset[name] = String(value);
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function icon(name) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

export function render(root, ctx) {
  if (!(root instanceof Element)) throw new Error("Examples requires a settings mount element.");
  const zh = Boolean(ctx?.zh);
  const copy = zh ? COPY.zh : COPY.en;
  const items = normalizeExamples(zh ? examplesZh : examplesEn, copy);
  const serial = ++instanceSerial;
  let selected = items.find((item) => item.id === lastSelectedId) || items[0] || null;
  let selectedId = selected?.id || "";
  if (selected) lastSelectedId = selectedId;

  let busy = "";
  let promptExpanded = false;
  let controls = null;
  let detail = null;
  let researchButton = null;
  const caseButtons = new Map();
  const directoryButtons = [];

  const page = makeElement("section", {
    className: "examples-page",
    attrs: { "aria-labelledby": `examples-heading-${serial}` },
  });

  function buildIntro() {
    researchButton = makeElement(
      "button",
      {
        className: "button examples-header-button",
        attrs: { type: "button" },
        dataset: { action: "research" },
      },
      icon("file-text"),
      makeElement("span", { text: copy.research }),
    );
    researchButton.addEventListener("click", () => ctx.go("research"));
    return makeElement(
      "header",
      { className: "examples-intro" },
      makeElement(
        "div",
        { className: "examples-intro-copy" },
        makeElement("h2", { id: `examples-heading-${serial}`, text: copy.heading }),
        makeElement("p", { className: "examples-lede", text: copy.lede }),
      ),
      makeElement(
        "div",
        { className: "examples-intro-side" },
        makeElement(
          "span",
          { className: "examples-pill is-primary" },
          icon("shield"),
          makeElement("span", { text: copy.readOnly }),
        ),
        makeElement(
          "span",
          { className: "examples-pill" },
          icon("cpu"),
          makeElement("span", { text: copy.noModel }),
        ),
        researchButton,
      ),
    );
  }

  function buildEmpty() {
    const models = makeElement(
      "button",
      {
        className: "button",
        attrs: { type: "button" },
        dataset: { action: "models" },
      },
      icon("cpu"),
      makeElement("span", { text: copy.models }),
    );
    models.addEventListener("click", () => ctx.go("models"));
    const research = makeElement(
      "button",
      {
        className: "button",
        attrs: { type: "button" },
        dataset: { action: "research" },
      },
      icon("file-text"),
      makeElement("span", { text: copy.research }),
    );
    research.addEventListener("click", () => ctx.go("research"));
    return makeElement(
      "section",
      { className: "examples-empty", attrs: { role: "status" } },
      makeElement(
        "span",
        { className: "examples-empty-icon", attrs: { "aria-hidden": "true" } },
        icon("file-text"),
      ),
      makeElement("h3", { text: copy.emptyTitle }),
      makeElement("p", { text: copy.emptyBody }),
      makeElement("div", { className: "examples-empty-actions" }, models, research),
    );
  }

  function buildDirectory() {
    const nav = makeElement("nav", {
      className: "examples-directory",
      attrs: { "aria-label": copy.directoryLabel },
    });
    nav.append(
      makeElement(
        "div",
        { className: "examples-directory-head" },
        makeElement("h3", { text: copy.directoryTitle }),
        makeElement("span", { className: "examples-directory-count", text: copy.directoryCount(items.length) }),
      ),
    );
    const list = makeElement("div", { className: "examples-list" });
    items.forEach((item, index) => {
      const button = makeElement(
        "button",
        {
          className: "examples-case-button",
          attrs: { type: "button", "aria-pressed": String(item.id === selectedId) },
          dataset: { exampleId: item.id },
        },
        makeElement(
          "span",
          { className: "examples-case-button-top" },
          makeElement("span", { className: "examples-case-button-title", text: item.title }),
          makeElement(
            "span",
            { className: "examples-case-button-arrow", attrs: { "aria-hidden": "true" } },
            icon("arrow-right"),
          ),
        ),
        item.summary
          ? makeElement("span", { className: "examples-case-button-summary", text: item.summary })
          : null,
      );
      button.addEventListener("click", () => selectCase(item.id));
      button.addEventListener("keydown", (event) => {
        if (busy || directoryButtons.length === 0) return;
        let nextIndex = null;
        if (event.key === "ArrowDown") nextIndex = (index + 1) % directoryButtons.length;
        else if (event.key === "ArrowUp") nextIndex = (index - 1 + directoryButtons.length) % directoryButtons.length;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = directoryButtons.length - 1;
        if (nextIndex === null || nextIndex === index) return;
        event.preventDefault();
        directoryButtons[nextIndex].focus();
      });
      caseButtons.set(item.id, button);
      directoryButtons.push(button);
      list.append(button);
    });
    nav.append(list);
    return nav;
  }

  function applyPromptExpanded() {
    if (!controls) return;
    controls.promptText.classList.toggle("is-expanded", promptExpanded);
    controls.previewButton.setAttribute("aria-expanded", String(promptExpanded));
    controls.previewLabel.textContent = promptExpanded ? copy.previewHide : copy.previewShow;
  }

  function clearStatus() {
    if (!controls) return;
    controls.status.hidden = true;
    controls.status.textContent = "";
    controls.status.dataset.tone = "info";
    delete controls.status.dataset.code;
    controls.modelsButton.classList.remove("is-attention");
  }

  function setStatus(tone, message, code = "") {
    if (!controls) return;
    controls.status.hidden = false;
    controls.status.dataset.tone = tone;
    if (code) controls.status.dataset.code = code;
    else delete controls.status.dataset.code;
    controls.status.textContent = message;
    controls.modelsButton.classList.toggle("is-attention", code === "no-model");
    if (typeof controls.status.scrollIntoView === "function") {
      controls.status.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }

  function syncInteractiveState() {
    if (researchButton) researchButton.disabled = Boolean(busy);
    for (const button of caseButtons.values()) button.disabled = Boolean(busy);
    if (!controls) return;
    const hasPrompt = Boolean(selected?.prompt);
    const locked = Boolean(busy);
    controls.previewButton.disabled = locked || !hasPrompt;
    controls.copyButton.disabled = locked || !hasPrompt;
    controls.fillButton.disabled = locked || !hasPrompt;
    controls.modelsButton.disabled = locked;
    controls.copyLabel.textContent = busy === "copy" ? copy.copying : copy.copy;
    controls.fillLabel.textContent = busy === "fill" ? copy.filling : copy.fill;
    controls.copyButton.setAttribute("aria-busy", String(busy === "copy"));
    controls.fillButton.setAttribute("aria-busy", String(busy === "fill"));
    controls.promptSection.setAttribute("aria-busy", String(locked));
  }

  function buildPrompt(item, prefix) {
    if (!item.prompt) return null;
    const promptId = `${prefix}-prompt-text`;
    const promptText = makeElement("pre", {
      className: "examples-prompt-text",
      id: promptId,
      text: item.prompt,
    });
    const previewLabel = makeElement("span", {
      className: "examples-action-label",
      text: promptExpanded ? copy.previewHide : copy.previewShow,
    });
    const previewButton = makeElement(
      "button",
      {
        className: "link-button examples-preview-toggle",
        attrs: {
          type: "button",
          "aria-expanded": String(promptExpanded),
          "aria-controls": promptId,
        },
        dataset: { action: "preview" },
      },
      previewLabel,
    );
    const copyLabel = makeElement("span", { className: "examples-action-label", text: copy.copy });
    const copyButton = makeElement(
      "button",
      {
        className: "button primary examples-action-button",
        attrs: { type: "button" },
        dataset: { action: "copy" },
      },
      icon("file-text"),
      copyLabel,
    );
    const fillLabel = makeElement("span", { className: "examples-action-label", text: copy.fill });
    const fillButton = makeElement(
      "button",
      {
        className: "button examples-action-button",
        attrs: { type: "button" },
        dataset: { action: "fill" },
      },
      icon("arrow-right"),
      fillLabel,
    );
    const modelsButton = makeElement(
      "button",
      {
        className: "button ghost examples-model-button",
        attrs: { type: "button" },
        dataset: { action: "models" },
      },
      icon("cpu"),
      makeElement("span", { text: copy.models }),
    );
    const status = makeElement("p", {
      className: "examples-status",
      attrs: { role: "status", "aria-live": "polite", "aria-atomic": "true", hidden: true },
      dataset: { tone: "info" },
    });
    const promptSection = makeElement(
      "section",
      {
        className: "examples-prompt",
        attrs: { "aria-labelledby": `${prefix}-prompt-title` },
      },
      makeElement(
        "div",
        { className: "examples-prompt-head" },
        makeElement(
          "div",
          { className: "examples-prompt-heading" },
          makeElement("h3", { id: `${prefix}-prompt-title`, text: copy.promptTitle }),
          makeElement("p", { className: "examples-prompt-sub", text: copy.promptSub }),
        ),
      ),
      makeElement(
        "div",
        { className: "examples-prompt-box" },
        makeElement(
          "div",
          { className: "examples-prompt-top" },
          makeElement("span", { className: "examples-prompt-label", text: copy.promptLabel }),
          previewButton,
        ),
        promptText,
      ),
      makeElement("div", { className: "examples-prompt-actions" }, copyButton, fillButton, modelsButton),
      makeElement("p", { className: "examples-prompt-note", text: copy.promptNote }),
      status,
    );
    promptText.classList.toggle("is-expanded", promptExpanded);
    previewButton.addEventListener("click", () => {
      if (busy) return;
      promptExpanded = !promptExpanded;
      applyPromptExpanded();
      if (!promptExpanded && controls) controls.promptText.scrollTop = 0;
    });
    copyButton.addEventListener("click", () => void copyPrompt());
    fillButton.addEventListener("click", () => void fillPrompt());
    modelsButton.addEventListener("click", () => ctx.go("models"));
    const promptControls = {
      promptSection,
      promptText,
      previewButton,
      previewLabel,
      copyButton,
      copyLabel,
      fillButton,
      fillLabel,
      modelsButton,
      status,
    };
    return { node: promptSection, controls: promptControls };
  }

  function buildCase(item) {
    const index = items.indexOf(item);
    const prefix = `example-${serial}-${index}`;
    const article = makeElement("article", {
      className: "examples-case",
      attrs: { "aria-labelledby": `${prefix}-title` },
      dataset: { exampleId: item.id },
    });

    const countParts = [];
    if (item.materials.length) countParts.push(copy.counts.materials(item.materials.length));
    if (item.steps.length) countParts.push(copy.counts.steps(item.steps.length));
    if (item.results.length) countParts.push(copy.counts.results(item.results.length));
    const header = makeElement(
      "header",
      { className: "examples-case-head" },
      makeElement("h2", { className: "examples-case-title", id: `${prefix}-title`, text: item.title }),
      item.summary ? makeElement("p", { className: "examples-case-summary", text: item.summary }) : null,
      countParts.length
        ? makeElement("p", { className: "examples-case-meta", text: countParts.join(" · ") })
        : null,
    );
    article.append(header);

    if (item.question) {
      article.append(
        makeElement(
          "section",
          {
            className: "examples-question",
            attrs: { "aria-labelledby": `${prefix}-question-title` },
          },
          makeElement(
            "span",
            { className: "examples-question-icon", attrs: { "aria-hidden": "true" } },
            icon("compass"),
          ),
          makeElement(
            "div",
            { className: "examples-question-copy" },
            makeElement("h3", { id: `${prefix}-question-title`, text: copy.question }),
            makeElement("p", { text: item.question }),
          ),
        ),
      );
    }

    const promptBuild = buildPrompt(item, prefix);
    controls = promptBuild?.controls || null;

    const materialNodes = item.materials.length
      ? item.materials.map((entry, materialIndex) =>
          makeElement(
            "details",
            { className: "examples-material" },
            makeElement(
              "summary",
              { className: "examples-material-summary" },
              makeElement(
                "span",
                { className: "examples-material-icon", attrs: { "aria-hidden": "true" } },
                icon("file-text"),
              ),
              makeElement("span", {
                className: "examples-material-title",
                text: entry.title || (zh ? `材料 ${materialIndex + 1}` : `Material ${materialIndex + 1}`),
              }),
            ),
            makeElement("p", { className: "examples-material-text", text: entry.text }),
          ),
        )
      : [makeElement("p", { className: "examples-empty-line", text: copy.noMaterials })];
    article.append(
      makeElement(
        "section",
        {
          className: "examples-section examples-materials",
          attrs: { "aria-labelledby": `${prefix}-materials-title` },
        },
        makeElement(
          "div",
          { className: "examples-section-head" },
          makeElement("h3", { id: `${prefix}-materials-title`, text: copy.materialsTitle }),
          item.materials.length
            ? makeElement("span", { className: "examples-section-hint", text: copy.materialsHint })
            : null,
        ),
        makeElement("div", { className: "examples-material-list" }, materialNodes),
      ),
    );

    const stepNodes = item.steps.length
      ? item.steps.map((entry, stepIndex) =>
          makeElement(
            "li",
            { className: "examples-step" },
            makeElement(
              "div",
              { className: "examples-step-body" },
              makeElement("h4", {
                className: "examples-step-title",
                text: entry.title || (zh ? `步骤 ${stepIndex + 1}` : `Step ${stepIndex + 1}`),
              }),
              entry.text ? makeElement("p", { className: "examples-step-text", text: entry.text }) : null,
            ),
          ),
        )
      : [makeElement("p", { className: "examples-empty-line", text: copy.noSteps })];
    article.append(
      makeElement(
        "section",
        {
          className: "examples-section examples-reasoning",
          attrs: { "aria-labelledby": `${prefix}-steps-title` },
        },
        makeElement("h3", { id: `${prefix}-steps-title`, text: copy.stepsTitle }),
        item.steps.length
          ? makeElement("ol", { className: "examples-steps" }, stepNodes)
          : stepNodes[0],
      ),
    );

    const resultNodes = item.results.length
      ? item.results.map((entry) =>
          makeElement(
            "div",
            { className: "examples-result" },
            makeElement("dt", { text: entry.label || copy.resultsTitle }),
            makeElement("dd", { text: entry.value || copy.missing }),
          ),
        )
      : [makeElement("p", { className: "examples-empty-line", text: copy.noResults })];
    article.append(
      makeElement(
        "section",
        {
          className: "examples-section examples-results-section",
          attrs: { "aria-labelledby": `${prefix}-results-title` },
        },
        makeElement("h3", { id: `${prefix}-results-title`, text: copy.resultsTitle }),
        item.results.length
          ? makeElement("dl", { className: "examples-results" }, resultNodes)
          : resultNodes[0],
      ),
    );

    article.append(
      makeElement(
        "section",
        {
          className: "examples-section examples-conclusion",
          attrs: { "aria-labelledby": `${prefix}-conclusion-title` },
        },
        makeElement("h3", { id: `${prefix}-conclusion-title`, text: copy.conclusionTitle }),
        makeElement(
          "div",
          { className: "examples-conclusion-body" },
          makeElement(
            "span",
            { className: "examples-conclusion-icon", attrs: { "aria-hidden": "true" } },
            icon("check"),
          ),
          makeElement("p", { className: "examples-conclusion-text", text: item.conclusion || copy.missing }),
        ),
      ),
    );

    article.append(
      makeElement(
        "section",
        {
          className: "examples-section examples-limits",
          attrs: { "aria-labelledby": `${prefix}-limits-title` },
        },
        makeElement(
          "div",
          { className: "examples-section-head" },
          makeElement("h3", { id: `${prefix}-limits-title`, text: copy.limitsTitle }),
          makeElement("span", { className: "examples-limits-note", text: copy.limitsNote }),
        ),
        makeElement(
          "div",
          { className: "examples-limits-body", attrs: { role: "note" } },
          makeElement(
            "span",
            { className: "examples-limits-icon", attrs: { "aria-hidden": "true" } },
            icon("alert"),
          ),
          makeElement("p", { text: item.limits || copy.missing }),
        ),
      ),
    );
    if (promptBuild) article.append(promptBuild.node);
    return article;
  }

  function renderDetail() {
    const next = buildCase(selected);
    if (detail?.parentNode) detail.replaceWith(next);
    detail = next;
    syncInteractiveState();
  }

  function selectCase(id) {
    if (busy || id === selectedId) return;
    const next = items.find((item) => item.id === id);
    if (!next) return;
    selected = next;
    selectedId = next.id;
    lastSelectedId = next.id;
    promptExpanded = false;
    controls = null;
    for (const [key, button] of caseButtons) {
      button.setAttribute("aria-pressed", String(key === id));
    }
    renderDetail();
    const study = root.querySelector(".examples-study");
    if (study && typeof study.scrollIntoView === "function") {
      study.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" });
    }
  }

  async function copyPrompt() {
    if (busy || !selected?.prompt) return;
    const text = selected.prompt;
    clearStatus();
    busy = "copy";
    syncInteractiveState();
    let copied = false;
    try {
      copied = await ctx.invoke("app.copyToolPrompt", { text });
    } catch {
      copied = false;
    }
    if (!root.isConnected) return;
    busy = "";
    syncInteractiveState();
    if (copied === true) {
      setStatus("success", copy.copied);
      return;
    }
    promptExpanded = true;
    applyPromptExpanded();
    if (controls) controls.promptText.scrollTop = 0;
    setStatus("error", copy.copyFailed);
  }

  async function fillPrompt() {
    if (busy || !selected?.prompt) return;
    const text = selected.prompt;
    clearStatus();
    busy = "fill";
    syncInteractiveState();
    let raw;
    try {
      raw = await ctx.invoke("app.fill-prompt", { text });
    } catch {
      raw = undefined;
    }
    if (!root.isConnected) return;
    busy = "";
    syncInteractiveState();
    const result = normalizeFillResult(raw);
    if (result.ok) {
      setStatus("success", copy.fillSuccess);
      return;
    }
    const feedback = describeFillFailure(result.code, zh);
    setStatus(feedback.tone, feedback.message, feedback.code);
  }

  page.append(buildIntro());
  if (!items.length) {
    page.append(buildEmpty());
    root.replaceChildren(page);
    return;
  }

  const directory = buildDirectory();
  detail = buildCase(selected);
  page.append(makeElement("div", { className: "examples-study" }, directory, detail));
  root.replaceChildren(page);
  syncInteractiveState();
}
