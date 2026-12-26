const SVG_NS = "http://www.w3.org/2000/svg";

let instanceSerial = 0;

const PAGE_TARGETS = {
  agent: { page: "examples", zh: "去科研示例", en: "Open Research examples" },
  tools: { page: "tools", zh: "去科研工具", en: "Open Research tools" },
  skills: { page: "skills", zh: "去技能", en: "Open Skills" },
  team: { page: "coop", zh: "去多智能体协作", en: "Open Multi-agent" },
  context: { page: "models", zh: "去模型与推理", en: "Open Models & reasoning" },
  results: { page: "research", zh: "去研究记录", en: "Open Research record" },
};

const COPY = {
  zh: {
    title: "离线入门",
    subtitle: "阅读不需要模型。点「让 AI 讲解本课」只会准备提问，不会自动发送。",
    close: "关闭",
    closeAria: "关闭离线入门",
    sidebar: "课程列表",
    lessonList: "离线入门课程",
    progress: "学习进度",
    progressBar: "已掌握课程",
    masteredCount: (mastered, total) => `已掌握 ${mastered} / ${total}`,
    skippedCount: (skipped) => `已跳过 ${skipped}`,
    done: "已掌握",
    skipped: "已跳过",
    stepsTitle: "入门要点",
    tipLabel: "小提示",
    prev: "上一课",
    masterNext: "已掌握，下一课",
    masterFinish: "标记为已掌握",
    review: "回看课程",
    skip: "跳过本课",
    skipDone: "已跳过本课",
    ask: "让 AI 讲解本课",
    models: "去接入模型",
    modelStatus: "模型配置",
    modelOn: "已配置，未测试",
    modelOff: "尚未接入",
    shellStatus: "PowerShell 7",
    shellOn: "已就绪",
    shellOff: "未检测到",
    unknown: "未知",
    reset: "重新学习",
    resetConfirm: "重新学习会清空已掌握和已跳过的记录，并从第一课开始。",
    cancel: "取消",
    confirmReset: "确认重新学习",
    completeTitle: "离线入门已完成",
    lastTitle: "已读到最后一课",
    complete: (mastered, skipped) => `已掌握 ${mastered} 课，跳过 ${skipped} 课。可以回看任意一课，或重新学习。`,
    saveError: "进度未能保存，可继续阅读。",
    retry: "重试保存",
    retrying: "正在保存…",
    empty: "暂无课程。",
    untitled: "未命名课程",
    announce: (index, total, title, status) => `第 ${index + 1} 课，共 ${total} 课：${title}${status ? `，${status}` : ""}`,
  },
  en: {
    title: "Offline guide",
    subtitle: "Read without a model. Explain with AI prepares a question for you to review and send.",
    close: "Close",
    closeAria: "Close offline guide",
    sidebar: "Lesson list",
    lessonList: "Offline guide lessons",
    progress: "Progress",
    progressBar: "Mastered lessons",
    masteredCount: (mastered, total) => `${mastered} of ${total} mastered`,
    skippedCount: (skipped) => `${skipped} skipped`,
    done: "Mastered",
    skipped: "Skipped",
    stepsTitle: "Steps",
    tipLabel: "Tip",
    prev: "Previous",
    masterNext: "Mastered, next",
    masterFinish: "Mark as mastered",
    review: "Review lessons",
    skip: "Skip lesson",
    skipDone: "Lesson skipped",
    ask: "Explain with AI",
    models: "Connect a model",
    modelStatus: "Model setup",
    modelOn: "Configured, untested",
    modelOff: "Not connected",
    shellStatus: "PowerShell 7",
    shellOn: "Ready",
    shellOff: "Not detected",
    unknown: "Unknown",
    reset: "Learn again",
    resetConfirm: "Learning again clears mastered and skipped marks and starts from the first lesson.",
    cancel: "Cancel",
    confirmReset: "Confirm reset",
    completeTitle: "Offline guide complete",
    lastTitle: "You’ve reached the last lesson",
    complete: (mastered, skipped) => `${mastered} mastered, ${skipped} skipped. Review any lesson or start over.`,
    saveError: "Progress wasn't saved. You can keep reading.",
    retry: "Retry saving",
    retrying: "Saving…",
    empty: "No lessons available.",
    untitled: "Untitled lesson",
    announce: (index, total, title, status) => `Lesson ${index + 1} of ${total}: ${title}${status ? `, ${status}` : ""}`,
  },
};

function createNode(tagName, className, text) {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createIcon(name) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "og-icon");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return { svg, use };
}

function createControl(action, label, iconName, className) {
  const button = createNode("button", className);
  button.type = "button";
  button.dataset.ogAction = action;
  const icon = createIcon(iconName);
  const labelNode = createNode("span", "og-btn-label", label);
  button.append(icon.svg, labelNode);
  return { button, labelNode, use: icon.use };
}

function setControl(control, label, iconName) {
  control.labelNode.textContent = label;
  if (iconName) control.use.setAttribute("href", `#i-${iconName}`);
}

function setControlAction(control, action) {
  control.button.dataset.ogAction = action;
}

function textOf(value) {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function normalizeLessons(lessons) {
  const result = [];
  const seen = new Set();
  if (!Array.isArray(lessons)) return result;
  for (const raw of lessons) {
    if (!raw || typeof raw !== "object") continue;
    const id = typeof raw.id === "string" ? raw.id : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      title: textOf(raw.title),
      intro: textOf(raw.intro),
      steps: Array.isArray(raw.steps) ? raw.steps.map(textOf) : [],
      tip: textOf(raw.tip),
    });
  }
  return result;
}

function focusElement(element) {
  if (!element || typeof element.focus !== "function") return;
  try {
    element.focus({ preventScroll: true });
  } catch {
    element.focus();
  }
}

export function createOfflineGuide({
  zh = true,
  lessons = [],
  initial = {},
  onSave,
  onModels,
  onAsk,
  onNavigate,
  ready,
} = {}) {
  const copy = zh === false ? COPY.en : COPY.zh;
  const items = normalizeLessons(lessons);
  const serial = ++instanceSerial;
  const titleId = `og-title-${serial}`;
  const subtitleId = `og-subtitle-${serial}`;
  const lessonTitleId = `og-lesson-title-${serial}`;
  const stepsTitleId = `og-steps-title-${serial}`;
  const confirmTextId = `og-confirm-text-${serial}`;
  const order = new Map(items.map((lesson, index) => [lesson.id, index]));
  const firstId = items[0]?.id ?? null;
  const lastId = items[items.length - 1]?.id ?? null;
  const rawInitial = initial && typeof initial === "object" ? initial : {};
  const doneIds = new Set();
  const skippedIds = new Set();

  for (const id of Array.isArray(rawInitial.done) ? rawInitial.done : []) {
    if (order.has(id)) doneIds.add(id);
  }
  for (const id of Array.isArray(rawInitial.skipped) ? rawInitial.skipped : []) {
    if (order.has(id) && !doneIds.has(id)) skippedIds.add(id);
  }

  const initialCurrent = order.has(rawInitial.current) ? rawInitial.current : firstId;

  const state = {
    current: initialCurrent,
    done: doneIds,
    skipped: skippedIds,
  };

  let resetConfirm = false;
  let saveSequence = 0;
  let saveFailed = false;
  let savePending = false;
  let relatedAction = null;

  const dialog = document.createElement("dialog");
  dialog.className = "og-dialog";
  dialog.dataset.ogDialog = "";
  dialog.setAttribute("aria-labelledby", titleId);
  dialog.setAttribute("aria-describedby", subtitleId);

  const shell = createNode("div", "og-shell");

  const headingMark = createNode("span", "og-mark");
  headingMark.setAttribute("aria-hidden", "true");
  headingMark.append(createIcon("compass").svg);
  const headingCopy = createNode("div", "og-heading-copy");
  const titleNode = createNode("h2", "og-title", copy.title);
  titleNode.id = titleId;
  const subtitleNode = createNode("p", "og-subtitle", copy.subtitle);
  subtitleNode.id = subtitleId;
  headingCopy.append(titleNode, subtitleNode);
  const heading = createNode("div", "og-heading");
  heading.append(headingMark, headingCopy);
  const closeControl = createControl("close", copy.close, "x", "og-btn og-btn-quiet og-close");
  closeControl.button.setAttribute("aria-label", copy.closeAria);
  closeControl.button.title = copy.closeAria;
  const header = createNode("header", "og-header");
  header.append(heading, closeControl.button);

  const progressTop = createNode("div", "og-progress-top");
  const progressMastered = createNode("div", "og-progress-mastered");
  const progressSkipped = createNode("span", "og-progress-skipped");
  progressTop.append(progressMastered, progressSkipped);
  const progressBar = document.createElement("progress");
  progressBar.className = "og-progress-bar";
  progressBar.setAttribute("aria-label", copy.progressBar);
  progressBar.max = Math.max(1, items.length);
  progressBar.value = 0;
  const progressLabel = createNode("span", "og-progress-label og-sr-only", copy.progress);
  const progressBox = createNode("div", "og-progress");
  progressBox.append(progressTop, progressBar, progressLabel);

  const lessonList = createNode("ol", "og-lesson-list");
  const lessonControls = new Map();
  items.forEach((lesson, index) => {
    const item = createNode("li");
    const button = createNode("button", "og-lesson");
    button.type = "button";
    button.dataset.ogAction = "select";
    button.dataset.lessonId = lesson.id;
    const indexNode = createNode("span", "og-lesson-index", String(index + 1).padStart(2, "0"));
    indexNode.setAttribute("aria-hidden", "true");
    const labelNode = createNode("span", "og-lesson-label", lesson.title || copy.untitled);
    const stateNode = createNode("span", "og-lesson-state");
    stateNode.hidden = true;
    button.append(indexNode, labelNode, stateNode);
    button.addEventListener("click", () => selectLesson(lesson.id));
    item.append(button);
    lessonList.append(item);
    lessonControls.set(lesson.id, { button, stateNode, labelNode });
  });
  const lessonNav = createNode("nav", "og-lesson-nav");
  lessonNav.setAttribute("aria-label", copy.lessonList);
  lessonNav.append(lessonList);
  const sidebar = createNode("aside", "og-sidebar");
  sidebar.setAttribute("aria-label", copy.sidebar);
  sidebar.append(progressBox, lessonNav);

  const completeIcon = createNode("span", "og-complete-icon");
  completeIcon.setAttribute("aria-hidden", "true");
  completeIcon.append(createIcon("check").svg);
  const completeTitle = createNode("strong", "og-complete-title", copy.completeTitle);
  const completeText = createNode("p", "og-complete-text");
  const completeCopy = createNode("div", "og-complete-copy");
  completeCopy.append(completeTitle, completeText);
  const completeBanner = createNode("div", "og-complete");
  completeBanner.hidden = true;
  completeBanner.setAttribute("role", "status");
  completeBanner.append(completeIcon, completeCopy);

  const emptyNode = createNode("p", "og-empty", copy.empty);
  emptyNode.hidden = true;
  const lessonTitle = createNode("h3", "og-lesson-title");
  lessonTitle.id = lessonTitleId;
  lessonTitle.tabIndex = -1;
  const detailState = createNode("span", "og-detail-state");
  detailState.hidden = true;
  const lessonHead = createNode("div", "og-lesson-head");
  lessonHead.append(lessonTitle, detailState);
  const introNode = createNode("p", "og-intro");
  const stepsTitle = createNode("h4", "og-steps-title", copy.stepsTitle);
  stepsTitle.id = stepsTitleId;
  const stepsList = createNode("ol", "og-steps");
  stepsList.setAttribute("aria-labelledby", stepsTitleId);
  const stepsSection = createNode("section", "og-steps-section");
  stepsSection.append(stepsTitle, stepsList);
  const tipIcon = createNode("span", "og-tip-icon");
  tipIcon.setAttribute("aria-hidden", "true");
  tipIcon.append(createIcon("info").svg);
  const tipCopy = createNode("div", "og-tip-copy");
  const tipLabel = createNode("strong", "og-tip-label", copy.tipLabel);
  const tipText = createNode("p", "og-tip-text");
  tipCopy.append(tipLabel, tipText);
  const tipNode = createNode("div", "og-tip");
  tipNode.setAttribute("role", "note");
  tipNode.append(tipIcon, tipCopy);

  const readyDot = createNode("span", "og-ready-dot");
  readyDot.setAttribute("aria-hidden", "true");
  const readyLabel = createNode("span", "og-ready-label");
  const readyValue = createNode("strong", "og-ready-value");
  const readyChip = createNode("div", "og-ready");
  readyChip.hidden = true;
  readyChip.append(readyDot, readyLabel, readyValue);
  const contextActions = createNode("div", "og-context-actions");
  const contextBar = createNode("div", "og-context");
  contextBar.append(readyChip, contextActions);

  const contentInner = createNode("div", "og-content-inner");
  contentInner.append(completeBanner, emptyNode, lessonHead, contextBar, introNode, stepsSection, tipNode);
  const contentNode = createNode("div", "og-content");
  contentNode.append(contentInner);
  const mainNode = createNode("section", "og-main");
  mainNode.setAttribute("aria-labelledby", lessonTitleId);
  mainNode.append(contentNode);
  const body = createNode("div", "og-body");
  body.append(sidebar, mainNode);

  const saveCopy = createNode("span", "og-save-copy");
  saveCopy.append(createIcon("alert").svg);
  const saveText = createNode("span", "og-save-text");
  saveCopy.append(saveText);
  const retryControl = createControl("retry-save", copy.retry, "refresh", "og-btn og-btn-retry");
  const saveAlert = createNode("div", "og-save-alert");
  saveAlert.hidden = true;
  saveAlert.setAttribute("role", "alert");
  saveAlert.append(saveCopy, retryControl.button);

  const resetControl = createControl("reset", copy.reset, "refresh", "og-btn og-btn-quiet og-reset");
  const askControl = createControl("ask", copy.ask, "file-text", "og-btn og-btn-secondary");
  const relatedControl = createControl("navigate", "", "arrow-up-right", "og-btn og-btn-accent og-related");
  relatedControl.button.hidden = true;
  contextActions.append(askControl.button, relatedControl.button);
  const prevControl = createControl("prev", copy.prev, "arrow-left", "og-btn og-btn-secondary");
  const skipControl = createControl("skip", copy.skip, "chevron-right", "og-btn og-btn-secondary");
  const extraReviewControl = createControl("review", copy.review, "compass", "og-btn og-btn-quiet og-review");
  extraReviewControl.button.hidden = true;
  const primaryControl = createControl("master", copy.masterNext, "check", "og-btn og-btn-primary");
  primaryControl.button.dataset.ogPrimary = "";
  const footerMain = createNode("div", "og-footer-main");
  footerMain.append(
    prevControl.button,
    skipControl.button,
    extraReviewControl.button,
    primaryControl.button,
  );
  const footerRow = createNode("div", "og-footer-row");
  footerRow.append(resetControl.button, footerMain);

  const confirmText = createNode("span", "og-confirm-text", copy.resetConfirm);
  confirmText.id = confirmTextId;
  const confirmLabel = createNode("span", "og-confirm-copy");
  confirmLabel.append(confirmText);
  const cancelResetControl = createControl("cancel-reset", copy.cancel, "x", "og-btn og-btn-quiet");
  const confirmResetControl = createControl("confirm-reset", copy.confirmReset, "refresh", "og-btn og-btn-warning");
  const confirmActions = createNode("div", "og-confirm-actions");
  confirmActions.append(cancelResetControl.button, confirmResetControl.button);
  const confirmBar = createNode("div", "og-confirm");
  confirmBar.hidden = true;
  confirmBar.setAttribute("role", "group");
  confirmBar.setAttribute("aria-labelledby", confirmTextId);
  confirmBar.append(confirmLabel, confirmActions);

  const footer = createNode("footer", "og-footer");
  footer.append(saveAlert, footerRow, confirmBar);

  const liveRegion = createNode("span", "og-sr-only");
  liveRegion.setAttribute("role", "status");
  liveRegion.setAttribute("aria-live", "polite");
  liveRegion.setAttribute("aria-atomic", "true");

  shell.append(header, body, footer, liveRegion);
  dialog.append(shell);

  function serialize() {
    const done = [];
    const skipped = [];
    for (const lesson of items) {
      if (state.done.has(lesson.id)) done.push(lesson.id);
      else if (state.skipped.has(lesson.id)) skipped.push(lesson.id);
    }
    return { current: state.current, done, skipped };
  }

  function currentIndex() {
    return order.has(state.current) ? order.get(state.current) : -1;
  }

  function currentLesson() {
    const index = currentIndex();
    return index < 0 ? null : items[index];
  }

  function hasProgress() {
    return state.done.size > 0 || state.skipped.size > 0 || (state.current !== firstId && state.current !== null);
  }

  function relatedTargetFor(lessonId) {
    if (lessonId === "models") {
      const label = ready?.model ? (zh ? "查看模型" : "View models") : copy.models;
      if (typeof onModels === "function") {
        return { action: "models", page: "models", label, icon: "cpu", run: () => onModels() };
      }
      if (typeof onNavigate === "function") {
        return { action: "navigate", page: "models", label, icon: "cpu", run: () => onNavigate("models", "models") };
      }
      return null;
    }
    const target = PAGE_TARGETS[lessonId];
    if (!target) return null;
    const label = zh ? target.zh : target.en;
    if (typeof onNavigate === "function") {
      return {
        action: "navigate",
        page: target.page,
        label,
        icon: "arrow-up-right",
        run: () => onNavigate(target.page, lessonId),
      };
    }
    if (target.page === "models" && typeof onModels === "function") {
      return { action: "navigate", page: "models", label, icon: "arrow-up-right", run: () => onModels() };
    }
    return null;
  }

  function updateReadyStatus(lessonId) {
    const kind = lessonId === "models" ? "model" : lessonId === "tools" ? "shell" : "";
    if (!kind) {
      readyChip.hidden = true;
      delete readyChip.dataset.ogReady;
      delete readyChip.dataset.state;
      readyLabel.textContent = "";
      readyValue.textContent = "";
      return;
    }
    const status = ready?.[kind] === true ? "on" : ready?.[kind] === false ? "off" : "unknown";
    readyChip.hidden = false;
    readyChip.dataset.ogReady = kind;
    readyChip.dataset.state = status;
    if (kind === "model") {
      readyLabel.textContent = copy.modelStatus;
      readyValue.textContent = status === "on" ? copy.modelOn : status === "off" ? copy.modelOff : copy.unknown;
    } else {
      readyLabel.textContent = copy.shellStatus;
      readyValue.textContent = status === "on" ? copy.shellOn : status === "off" ? copy.shellOff : copy.unknown;
    }
  }

  function renderSaveState() {
    saveAlert.hidden = !saveFailed;
    saveText.textContent = saveFailed ? copy.saveError : "";
    retryControl.labelNode.textContent = saveFailed && savePending ? copy.retrying : copy.retry;
  }

  function renderFooter() {
    const hasCurrent = Boolean(currentLesson());
    footerRow.hidden = resetConfirm || !hasCurrent;
    confirmBar.hidden = !resetConfirm;
  }

  function render() {
    const mastered = state.done.size;
    const skipped = state.skipped.size;
    progressBar.max = Math.max(1, items.length);
    progressBar.value = mastered;
    progressMastered.textContent = copy.masteredCount(mastered, items.length);
    progressSkipped.textContent = copy.skippedCount(skipped);

    for (const lesson of items) {
      const control = lessonControls.get(lesson.id);
      const status = state.done.has(lesson.id) ? "done" : state.skipped.has(lesson.id) ? "skipped" : "";
      if (lesson.id === state.current) control.button.setAttribute("aria-current", "step");
      else control.button.removeAttribute("aria-current");
      if (status) {
        control.button.dataset.state = status;
        control.stateNode.hidden = false;
        control.stateNode.dataset.state = status;
        control.stateNode.textContent = status === "done" ? copy.done : copy.skipped;
      } else {
        delete control.button.dataset.state;
        control.stateNode.hidden = true;
        delete control.stateNode.dataset.state;
        control.stateNode.textContent = "";
      }
    }

    const lesson = currentLesson();
    dialog.dataset.ogCurrent = state.current ?? "";
    if (!lesson) {
      emptyNode.hidden = false;
      completeBanner.hidden = true;
      lessonHead.hidden = true;
      contextBar.hidden = true;
      readyChip.hidden = true;
      delete readyChip.dataset.ogReady;
      delete readyChip.dataset.state;
      relatedControl.button.hidden = true;
      setControlAction(relatedControl, "navigate");
      delete relatedControl.button.dataset.ogPage;
      relatedAction = null;
      introNode.hidden = true;
      stepsSection.hidden = true;
      tipNode.hidden = true;
      resetControl.button.disabled = true;
      askControl.button.disabled = true;
      extraReviewControl.button.hidden = true;
      delete extraReviewControl.button.dataset.ogAction;
      setControl(primaryControl, copy.masterNext, "check");
      setControlAction(primaryControl, "master");
      renderFooter();
      renderSaveState();
      return;
    }

    const index = currentIndex();
    const isLast = index === items.length - 1;
    const isDone = state.done.has(lesson.id);
    const isSkipped = state.skipped.has(lesson.id);
    const doneLast = isLast && lesson.id === lastId && isDone;
    const skippedLast = isLast && lesson.id === lastId && isSkipped && !isDone;
    const status = isDone ? "done" : isSkipped ? "skipped" : "";
    const statusLabel = isDone ? copy.done : isSkipped ? copy.skipped : "";

    emptyNode.hidden = true;
    lessonHead.hidden = false;
    lessonTitle.textContent = lesson.title || copy.untitled;
    detailState.hidden = !status;
    if (status) {
      detailState.dataset.state = status;
      detailState.textContent = statusLabel;
    } else {
      delete detailState.dataset.state;
      detailState.textContent = "";
    }
    introNode.hidden = !lesson.intro;
    introNode.textContent = lesson.intro;
    stepsSection.hidden = lesson.steps.length === 0;
    stepsList.replaceChildren();
    lesson.steps.forEach((step, stepIndex) => {
      const item = createNode("li", "og-step");
      const number = createNode("span", "og-step-num", String(stepIndex + 1));
      number.setAttribute("aria-hidden", "true");
      const text = createNode("span", "og-step-text", step);
      item.append(number, text);
      stepsList.append(item);
    });
    tipNode.hidden = !lesson.tip;
    tipText.textContent = lesson.tip;
    completeBanner.hidden = !doneLast;
    completeTitle.textContent = mastered + skipped === items.length ? copy.completeTitle : copy.lastTitle;
    completeText.textContent = doneLast ? copy.complete(mastered, skipped) : "";

    contextBar.hidden = false;
    askControl.button.disabled = false;
    updateReadyStatus(lesson.id);
    const target = relatedTargetFor(lesson.id);
    if (target) {
      relatedControl.button.hidden = false;
      setControl(relatedControl, target.label, target.icon);
      setControlAction(relatedControl, target.action);
      relatedControl.button.dataset.ogPage = target.page;
      relatedAction = target.run;
    } else {
      relatedControl.button.hidden = true;
      setControlAction(relatedControl, "navigate");
      delete relatedControl.button.dataset.ogPage;
      relatedAction = null;
    }
    prevControl.button.disabled = index <= 0;
    skipControl.button.disabled = isSkipped;
    skipControl.button.hidden = doneLast;
    setControl(skipControl, isSkipped ? copy.skipDone : copy.skip, "chevron-right");
    extraReviewControl.button.hidden = !skippedLast;
    if (skippedLast) {
      setControlAction(extraReviewControl, "review");
      setControl(extraReviewControl, copy.review, "compass");
    } else {
      delete extraReviewControl.button.dataset.ogAction;
    }
    if (doneLast) {
      setControlAction(primaryControl, "review");
      setControl(primaryControl, copy.review, "compass");
    } else if (isLast) {
      setControlAction(primaryControl, "master");
      setControl(primaryControl, copy.masterFinish, "check");
    } else {
      setControlAction(primaryControl, "master");
      setControl(primaryControl, copy.masterNext, "check");
    }
    resetControl.button.disabled = !hasProgress();
    renderFooter();
    renderSaveState();
  }

  function persist() {
    if (typeof onSave !== "function") return;
    const sequence = ++saveSequence;
    const snapshot = serialize();
    savePending = true;
    renderSaveState();
    let pending;
    try {
      pending = onSave(snapshot);
    } catch (error) {
      pending = Promise.reject(error);
    }
    Promise.resolve(pending).then(
      () => {
        if (sequence !== saveSequence) return;
        savePending = false;
        saveFailed = false;
        renderSaveState();
      },
      () => {
        if (sequence !== saveSequence) return;
        savePending = false;
        saveFailed = true;
        renderSaveState();
      },
    );
  }

  function announceCurrent() {
    const lesson = currentLesson();
    if (!lesson) {
      liveRegion.textContent = copy.empty;
      return;
    }
    const status = state.done.has(lesson.id) ? copy.done : state.skipped.has(lesson.id) ? copy.skipped : "";
    liveRegion.textContent = copy.announce(currentIndex(), items.length, lesson.title || copy.untitled, status);
  }

  function resetContentScroll() {
    contentNode.scrollTop = 0;
  }

  function focusLessonTitle() {
    resetContentScroll();
    focusElement(lessonTitle);
  }

  function revealCurrentLesson() {
    const control = lessonControls.get(state.current);
    focusLessonTitle();
    if (control?.button && typeof control.button.scrollIntoView === "function") {
      control.button.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    announceCurrent();
  }

  function selectLesson(id) {
    if (!order.has(id)) return;
    resetConfirm = false;
    state.current = id;
    render();
    resetContentScroll();
    persist();
    announceCurrent();
  }

  function previousLesson() {
    const index = currentIndex();
    if (index <= 0) return;
    resetConfirm = false;
    state.current = items[index - 1].id;
    render();
    persist();
    revealCurrentLesson();
  }

  function skipLesson() {
    const lesson = currentLesson();
    const index = currentIndex();
    if (!lesson || state.skipped.has(lesson.id)) return;
    resetConfirm = false;
    state.done.delete(lesson.id);
    state.skipped.add(lesson.id);
    if (index < items.length - 1) state.current = items[index + 1].id;
    render();
    persist();
    revealCurrentLesson();
  }

  function reviewLessons() {
    if (!firstId) return;
    resetConfirm = false;
    state.current = firstId;
    render();
    persist();
    revealCurrentLesson();
  }

  function primaryAction() {
    const lesson = currentLesson();
    const index = currentIndex();
    if (!lesson) return;
    const doneLast = index === items.length - 1 && lesson.id === lastId && state.done.has(lesson.id);
    if (doneLast) {
      reviewLessons();
      return;
    }
    resetConfirm = false;
    state.skipped.delete(lesson.id);
    state.done.add(lesson.id);
    if (index < items.length - 1) state.current = items[index + 1].id;
    render();
    persist();
    revealCurrentLesson();
  }

  function beginReset() {
    if (resetConfirm || !hasProgress()) return;
    resetConfirm = true;
    renderFooter();
    focusElement(cancelResetControl.button);
  }

  function cancelReset({ restoreFocus = true } = {}) {
    if (!resetConfirm) return;
    resetConfirm = false;
    renderFooter();
    if (restoreFocus) focusElement(resetControl.button);
  }

  function confirmReset() {
    if (!resetConfirm) return;
    resetConfirm = false;
    state.current = firstId;
    state.done.clear();
    state.skipped.clear();
    render();
    persist();
    if (firstId) revealCurrentLesson();
  }

  function retrySave() {
    if (!saveFailed || savePending) return;
    persist();
  }

  function closeDialog() {
    if (resetConfirm) {
      resetConfirm = false;
      renderFooter();
    }
    if (typeof dialog.close === "function" && (dialog.open || dialog.hasAttribute("open"))) {
      dialog.close();
    } else if (dialog.hasAttribute("open")) {
      dialog.removeAttribute("open");
      dialog.dispatchEvent(new Event("close"));
    }
  }

  function closeThen(callback) {
    closeDialog();
    if (typeof callback === "function") callback();
  }

  closeControl.button.addEventListener("click", closeDialog);
  resetControl.button.addEventListener("click", beginReset);
  cancelResetControl.button.addEventListener("click", () => cancelReset());
  confirmResetControl.button.addEventListener("click", confirmReset);
  retryControl.button.addEventListener("click", retrySave);
  prevControl.button.addEventListener("click", previousLesson);
  skipControl.button.addEventListener("click", skipLesson);
  extraReviewControl.button.addEventListener("click", reviewLessons);
  primaryControl.button.addEventListener("click", primaryAction);
  askControl.button.addEventListener("click", () => {
    const lesson = currentLesson();
    if (!lesson) return;
    closeThen(() => {
      if (typeof onAsk === "function") onAsk(lesson.id);
    });
  });
  relatedControl.button.addEventListener("click", () => {
    const run = relatedAction;
    if (typeof run !== "function") return;
    closeThen(run);
  });
  dialog.addEventListener("cancel", (event) => {
    if (!resetConfirm) return;
    event.preventDefault();
    cancelReset();
  });
  dialog.addEventListener("update-readiness", () => {
    updateReadyStatus(state.current);
    if (state.current !== "models") return;
    const target = relatedTargetFor(state.current);
    if (target) setControl(relatedControl, target.label, target.icon);
  });
  dialog.addEventListener("close", () => {
    if (resetConfirm) {
      resetConfirm = false;
      renderFooter();
    }
  });

  render();
  const initialControl = lessonControls.get(state.current);
  if (initialControl) initialControl.button.setAttribute("autofocus", "");
  return dialog;
}
