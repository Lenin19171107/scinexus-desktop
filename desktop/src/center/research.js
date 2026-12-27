const SVG_NS = "http://www.w3.org/2000/svg";
const ROLE_IDS = ["input", "script", "output", "log", "source"];
const ROLE_SET = new Set(ROLE_IDS);

let instanceSerial = 0;

const COPY = {
  zh: {
    title: "研究记录",
    lede: "按项目记录目标、结论与证据。点“保存记录”保存在本机，或导出一份交接文档。",
    loadingTitle: "正在读取研究记录",
    loadingBody: "正在读取当前项目的研究记录…",
    noProjectTitle: "选择一个项目开始记录",
    noProjectBody:
      "研究记录按项目隔离保存。选择一个项目文件夹；本页只保存你填写的内容与引用文件状态，不会读取文件内容或修改项目原始材料。",
    loadErrorTitle: "无法读取研究记录",
    errorCodeLabel: "错误代码",
    startNote: "空白记录：先写下一个目标，再添加结论并关联证据文件。",
    actions: {
      choose: "选择项目",
      choosing: "正在选择…",
      refresh: "重查文件",
      refreshing: "正在重查…",
      save: "保存记录",
      saving: "正在保存…",
      export: "导出 Markdown",
      exporting: "正在导出…",
      attach: "关联文件",
      attaching: "选择文件中…",
      reveal: "定位",
      revealing: "定位中…",
      addEntry: "添加结论",
      addFirst: "添加第一条结论",
      retry: "重试",
      chooseOther: "选择其他项目",
      removeEntry: "移除结论",
      removeFile: "移除引用",
    },
    project: { label: "项目" },
    overview: {
      title: "项目概览",
      hint: "写清目标、环境和下一步；导出交接记录时会一并带上。",
      goal: "项目目标",
      goalPlaceholder: "要回答什么研究问题？",
      environment: "环境与条件",
      environmentPlaceholder: "软件、模型、数据或实验条件…",
      next: "下一步",
      nextPlaceholder: "接下来做什么，或等谁确认？",
    },
    entries: {
      title: "结论与证据",
      count: (n) => `${n} 条结论`,
      itemLabel: (n) => `结论 ${n}`,
      hint: "每条结论写清方法、证据和限制；多条结论可以并列保留。",
      emptyTitle: "还没有结论",
      emptyBody: "先添加一条结论，再补充方法、限制和证据文件。每条结论都可以单独引用项目内文件。",
      addFirst: "添加第一条结论",
    },
    fields: {
      claim: "结论",
      claimPlaceholder: "你得到了什么判断？",
      method: "方法",
      methodPlaceholder: "怎么得到这个结论？",
      limitations: "限制与待核实项",
      limitationsPlaceholder: "哪些前提、缺口或结果仍待检查？",
    },
    evidence: {
      title: "证据文件",
      count: (n) => `${n} 个引用`,
      empty: "尚未关联证据文件。选择角色后点“关联文件”。",
      hint: "仅关联项目内文件。要更换观察基线，先保存记录，再选原角色，点“关联文件”重选同一文件并确认。",
      bannerTitle: "文件状态不等同于已验证",
      bannerBody:
        "只比较文件是否存在、大小和修改时间，不读取内容或判断运行结果。保存草稿保留原观察基线；新路径记录首次观察。多条结论共用同一路径时，换版请另存为新文件。",
      roleLabel: "角色",
    },
    roles: {
      input: "输入数据",
      script: "分析脚本",
      output: "结果输出",
      log: "运行日志",
      source: "参考资料",
      logOption: "运行日志（仅标注）",
    },
    file: {
      present: "存在",
      changed: "元数据有变化",
      missing: "找不到",
      unknown: "状态未知",
      presentDetail: "项目内可定位",
      missingDetail: "文件缺失或不可访问；保存时保留原观察基线。",
      unknownDetail: "尚未返回此文件的状态；可点“重查文件”。",
      changedPrefix: "与观察基线不同，未比对内容",
      unchangedSuffix: "元数据与基线相同，未比对内容",
      noBaseline: "尚无观察基线，未比对内容",
      factsSeparator: " · ",
      logNote: "仅按文件角色标注，不推断执行结果或验证状态。",
      locateTitle: "在项目中定位此文件",
      removeTitle: "从研究记录移除这个引用；不会删除原文件",
    },
    summary: {
      references: (n) => `引用 ${n}`,
      present: (n) => `存在 ${n}`,
      changed: (n) => `元数据有变化 ${n}`,
      missing: (n) => `找不到 ${n}`,
      unknown: (n) => `状态未知 ${n}`,
    },
    dock: {
      clean: "尚未改动",
      saved: "已保存",
      dirty: "有未保存的更改",
      saving: "正在保存…",
      noteClean: "保存只写入研究记录，不修改项目原始材料。",
      noteDirty: "保存前仅保留在当前页面；离开时会先确认。",
      noteSaving: "正在把当前记录写入本机…",
      saveDisabled: "没有未保存的更改。",
      saveHint: "保存到本机；不会修改项目原始文件。",
      exportHint: "导出 Markdown 交接记录；有未保存更改时会导出当前页面草稿。",
    },
    notices: {
      savedTitle: "研究记录已保存",
      savedBody: "已写入本机。保存不更换已有基线，也不比对文件内容。",
      savedConcurrentTitle: "已保存提交的版本",
      savedConcurrentBody: "保存期间页面又有新修改，当前内容仍未保存。",
      exportedTitle: "交接记录已导出",
      exportedBody: "已包含当前记录、待核实项、下一步与文件状态。",
      exportedDirtyBody: "导出的文件包含当前页面草稿；研究记录本身仍有未保存的更改。",
      exportedPathLabel: "保存位置",
      refreshTitle: "文件状态已重查",
      attachTitle: "已关联证据文件",
      attachBody: (index, names) =>
        `已加入第 ${index + 1} 条结论：${names}。尚未自动保存，确认后点“保存记录”。`,
      attachNoChange: "没有新增文件引用；记录保持原样。",
      adoptedTitle: "已更新观察基线",
      adoptedBody: (path) => `${path}：已采用当前元数据，未比对内容。请重新核对相关结论。`,
      attachItem: (path, role) => `${path}（${role}）`,
      attachSeparator: "、",
      chooseCancelled: "已取消选择项目。",
      attachCancelled: "已取消选择文件。",
      exportCancelled: "已取消导出。",
      refreshCancelled: "已取消重查。",
      revealCancelled: "已取消定位。",
      saveCancelled: "已取消保存。",
      entryAdded: (n) => `已添加结论 ${n}，尚未保存。`,
      entryRemoved: (n) => `已移除结论 ${n}，尚未保存。`,
      fileRemoved: (path) => `已从记录移除引用：${path}。原文件不会被删除。`,
      projectChosen: (path) => `已载入项目：${path}`,
      loaded: "研究记录已载入。",
      noProject: "尚未选择项目。",
      revealed: (path) => `已定位文件：${path}。`,
      refreshEmpty: "当前没有引用文件可重查。",
    },
    refreshSummary(summary) {
      if (summary.total === 0) return "已重查：当前没有引用文件。";
      const parts = [];
      if (summary.present) parts.push(`${summary.present} 个存在`);
      if (summary.changed) parts.push(`${summary.changed} 个元数据有变化`);
      if (summary.missing) parts.push(`${summary.missing} 个找不到`);
      if (summary.unknown) parts.push(`${summary.unknown} 个状态未知`);
      return `已重查 ${summary.total} 个引用文件：${parts.join("，")}。`;
    },
    errors: {
      load: "无法读取研究记录",
      choose: "无法选择项目",
      refresh: "无法重查文件状态",
      attach: "无法关联文件",
      reveal: "无法定位文件",
      export: "无法导出交接记录",
      save: "保存失败",
      fallback: "操作没有完成，请重试。",
      invalidResponse: "返回的数据不完整，请重试。",
      projectMismatch: "返回的项目与当前项目不一致，请重查或重新载入。",
      loadFallback: "没有收到研究记录。",
      refreshFallback: "未能重查文件状态。",
      attachFallback: "未能关联文件。",
      revealFallback: "未能定位文件。",
      exportFallback: "未能导出交接记录。",
      saveFallback: "未能保存研究记录。",
    },
    confirm: {
      leave: "研究记录有未保存的更改。离开将放弃这些更改，确定离开吗？",
      switchProject: "当前研究记录有未保存的更改。切换项目会放弃这些更改，确定继续吗？",
      removeEntry: (n) => `结论 ${n} 包含内容或证据引用。移除后这些尚未保存的内容将丢失，确定移除吗？`,
    },
  },
  en: {
    title: "Research record",
    lede: "Record goals, claims and evidence for a project. Save locally or export a handoff document.",
    loadingTitle: "Loading research record",
    loadingBody: "Loading the research record for this project…",
    noProjectTitle: "Choose a project to start a record",
    noProjectBody:
      "Research records are stored separately for each project. Choose a project folder; this page stores only what you enter and referenced file status—it does not read file contents or change original project materials.",
    loadErrorTitle: "Could not load the research record",
    errorCodeLabel: "Error code",
    startNote: "Empty record: start with a goal, then add a conclusion and attach evidence files.",
    actions: {
      choose: "Choose project",
      choosing: "Choosing…",
      refresh: "Recheck files",
      refreshing: "Rechecking…",
      save: "Save record",
      saving: "Saving…",
      export: "Export Markdown",
      exporting: "Exporting…",
      attach: "Attach file",
      attaching: "Choosing file…",
      reveal: "Locate",
      revealing: "Locating…",
      addEntry: "Add conclusion",
      addFirst: "Add first conclusion",
      retry: "Retry",
      chooseOther: "Choose another project",
      removeEntry: "Remove conclusion",
      removeFile: "Remove reference",
    },
    project: { label: "Project" },
    overview: {
      title: "Project overview",
      hint: "Capture the goal, setting, and next step; Markdown handoff exports include them.",
      goal: "Project goal",
      goalPlaceholder: "What research question are you answering?",
      environment: "Environment & conditions",
      environmentPlaceholder: "Software, models, data, or lab conditions…",
      next: "Next step",
      nextPlaceholder: "What comes next, or whose confirmation is needed?",
    },
    entries: {
      title: "Conclusions & evidence",
      count: (n) => `${n} conclusion${n === 1 ? "" : "s"}`,
      itemLabel: (n) => `Conclusion ${n}`,
      hint: "For each conclusion, state the method, evidence, and limitations; keep as many conclusions as the project needs.",
      emptyTitle: "No conclusions yet",
      emptyBody:
        "Add a conclusion first, then fill in the method, limitations, and evidence files. Each conclusion can reference project files independently.",
      addFirst: "Add first conclusion",
    },
    fields: {
      claim: "Conclusion",
      claimPlaceholder: "What claim or finding did you reach?",
      method: "Method",
      methodPlaceholder: "How did you reach this conclusion?",
      limitations: "Limitations & items to verify",
      limitationsPlaceholder: "What assumptions, gaps, or results still need checking?",
    },
    evidence: {
      title: "Evidence files",
      count: (n) => `${n} reference${n === 1 ? "" : "s"}`,
      empty: "No evidence files attached yet. Choose a role, then Attach file.",
      hint: "Project files only. To change a baseline, save the record, choose the original role, then use Attach file to select the same file and confirm.",
      bannerTitle: "File status is not verification",
      bannerBody:
        "Only presence, size and modification time are compared. Contents and run outcomes are not checked. Saving keeps existing baselines and records the first observation for new paths. For paths shared across claims, save a new version under a different name.",
      roleLabel: "Role",
    },
    roles: {
      input: "Input data",
      script: "Analysis script",
      output: "Result output",
      log: "Run log",
      source: "Source material",
      logOption: "Run log (label only)",
    },
    file: {
      present: "Found",
      changed: "Metadata changed",
      missing: "Missing",
      unknown: "Status unknown",
      presentDetail: "Available in this project",
      missingDetail: "Missing or unavailable. Saving keeps the original observation baseline.",
      unknownDetail: "No status was returned for this file yet; choose Recheck files.",
      changedPrefix: "Differs from baseline; contents not compared",
      unchangedSuffix: "Metadata matches baseline; contents not compared",
      noBaseline: "No observation baseline; contents not compared",
      factsSeparator: " · ",
      logNote: "Labeled by file role only; does not infer execution results or verification status.",
      locateTitle: "Locate this file in the project",
      removeTitle: "Remove this reference from the research record; the original file is not deleted",
    },
    summary: {
      references: (n) => `References ${n}`,
      present: (n) => `Found ${n}`,
      changed: (n) => `Metadata changed ${n}`,
      missing: (n) => `Missing ${n}`,
      unknown: (n) => `Unknown ${n}`,
    },
    dock: {
      clean: "No changes yet",
      saved: "Saved",
      dirty: "Unsaved changes",
      saving: "Saving…",
      noteClean: "Saving only writes the research record and leaves original project materials untouched.",
      noteDirty: "Kept only on this page until saved; leaving asks for confirmation.",
      noteSaving: "Writing the current record to this computer…",
      saveDisabled: "There are no unsaved changes.",
      saveHint: "Save to this computer; original project files are not changed.",
      exportHint: "Export a Markdown handoff record. If there are unsaved changes, the current page draft is exported.",
    },
    notices: {
      savedTitle: "Research record saved",
      savedBody: "Saved locally. Saving keeps existing baselines and does not compare file contents.",
      savedConcurrentTitle: "Submitted version saved",
      savedConcurrentBody: "New edits were made while saving; the current page still has unsaved changes.",
      exportedTitle: "Handoff record exported",
      exportedBody: "It includes the current record, items to verify, next step, and file status.",
      exportedDirtyBody: "The exported file includes the current page draft; the research record itself still has unsaved changes.",
      exportedPathLabel: "Saved to",
      refreshTitle: "File status rechecked",
      attachTitle: "Evidence file attached",
      attachBody: (index, names) =>
        `Added to conclusion ${index + 1}: ${names}. Not saved automatically—review it, then choose Save record.`,
      attachNoChange: "No new file reference was added; the record is unchanged.",
      adoptedTitle: "Observation baseline updated",
      adoptedBody: (path) => `${path}: current metadata adopted. Contents were not compared. Recheck the claim yourself.`,
      attachItem: (path, role) => `${path} (${role})`,
      attachSeparator: ", ",
      chooseCancelled: "Project selection cancelled.",
      attachCancelled: "File selection cancelled.",
      exportCancelled: "Export cancelled.",
      refreshCancelled: "Recheck cancelled.",
      revealCancelled: "Locate cancelled.",
      saveCancelled: "Save cancelled.",
      entryAdded: (n) => `Conclusion ${n} added. Not saved yet.`,
      entryRemoved: (n) => `Conclusion ${n} removed. Not saved yet.`,
      fileRemoved: (path) => `Reference removed from the record: ${path}. The original file was not deleted.`,
      projectChosen: (path) => `Loaded project: ${path}`,
      loaded: "Research record loaded.",
      noProject: "No project selected.",
      revealed: (path) => `Located file: ${path}.`,
      refreshEmpty: "There are no referenced files to recheck.",
    },
    refreshSummary(summary) {
      if (summary.total === 0) return "Rechecked: there are no referenced files yet.";
      const parts = [];
      if (summary.present) parts.push(`${summary.present} found`);
      if (summary.changed) parts.push(`${summary.changed} with metadata changes`);
      if (summary.missing) parts.push(`${summary.missing} missing`);
      if (summary.unknown) parts.push(`${summary.unknown} unknown`);
      return `Rechecked ${summary.total} referenced file${summary.total === 1 ? "" : "s"}: ${parts.join(", ")}.`;
    },
    errors: {
      load: "Could not load the research record",
      choose: "Could not choose a project",
      refresh: "Could not recheck file status",
      attach: "Could not attach a file",
      reveal: "Could not locate the file",
      export: "Could not export the handoff record",
      save: "Save failed",
      fallback: "The action did not finish. Try again.",
      invalidResponse: "The returned data was incomplete. Try again.",
      projectMismatch: "The returned project does not match the current project. Recheck files or load the record again.",
      loadFallback: "No research record was returned.",
      refreshFallback: "File status could not be rechecked.",
      attachFallback: "The file could not be attached.",
      revealFallback: "The file could not be located.",
      exportFallback: "The handoff record could not be exported.",
      saveFallback: "The research record could not be saved.",
    },
    confirm: {
      leave: "The research record has unsaved changes. Leaving will discard them. Leave anyway?",
      switchProject: "The research record has unsaved changes. Switching projects will discard them. Continue?",
      removeEntry: (n) => `Conclusion ${n} has content or evidence references. Removing it will discard those unsaved changes. Remove it?`,
    },
  },
};

function el(tag, options = {}, ...children) {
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
  for (const child of children.flat(Infinity)) {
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

function errorMessage(error) {
  if (error && typeof error.message === "string" && error.message.trim()) return error.message.trim();
  return error ? String(error).trim() : "";
}

function stringValue(value) {
  return typeof value === "string" ? value : "";
}

function emptyRecord() {
  return { goal: "", environment: "", next: "", entries: [] };
}

function normalizeFile(raw) {
  if (!raw || typeof raw !== "object") return null;
  const path = stringValue(raw.path);
  if (!path) return null;
  return { path, role: ROLE_SET.has(raw.role) ? raw.role : "source" };
}

function normalizeRecord(raw) {
  if (!raw || typeof raw !== "object") return emptyRecord();
  const entries = [];
  if (Array.isArray(raw.entries)) {
    for (const item of raw.entries) {
      if (!item || typeof item !== "object") continue;
      const files = [];
      if (Array.isArray(item.files)) {
        for (const rawFile of item.files) {
          const file = normalizeFile(rawFile);
          if (file) files.push(file);
        }
      }
      entries.push({
        claim: stringValue(item.claim),
        method: stringValue(item.method),
        limitations: stringValue(item.limitations),
        files,
      });
    }
  }
  return {
    goal: stringValue(raw.goal),
    environment: stringValue(raw.environment),
    next: stringValue(raw.next),
    entries,
  };
}

function normalizeStatuses(raw) {
  const map = new Map();
  if (!Array.isArray(raw)) return map;
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const path = stringValue(item.path);
    if (!path) continue;
    const status = {
      path,
      exists: item.exists === true ? true : item.exists === false ? false : null,
    };
    if (typeof item.size === "number" && Number.isFinite(item.size) && item.size >= 0) status.size = item.size;
    if (typeof item.modified === "string" && item.modified) status.modified = item.modified;
    if (item.changed === true) status.changed = true;
    else if (item.changed === false) status.changed = false;
    map.set(path, status);
  }
  return map;
}

function serializeRecord(record) {
  return JSON.stringify(normalizeRecord(record));
}

function fileKey(file) {
  return `${file.role}\u0000${file.path}`;
}

function isBlankRecord(record) {
  return (
    record.goal.trim() === "" &&
    record.environment.trim() === "" &&
    record.next.trim() === "" &&
    record.entries.length === 0
  );
}

function parseSuccess(result) {
  if (!result || typeof result !== "object" || result.ok !== true) return null;
  if (typeof result.project !== "string") return null;
  if (!result.record || typeof result.record !== "object") return null;
  return {
    project: result.project,
    readOnly: result.readOnly === true,
    record: normalizeRecord(result.record),
    files: normalizeStatuses(result.files),
    exported: stringValue(result.exported),
  };
}

function isCancelled(result) {
  return Boolean(result && (result.code === "cancelled" || result.code === "canceled"));
}

/**
 * Render the per-project research record editor into the settings page mount.
 * @param {HTMLElement} root
 * @param {{zh:boolean,go:Function,invoke:Function,notify:Function,beforeLeave?:Function}} ctx
 */
export async function render(root, ctx) {
  if (!(root instanceof Element)) throw new Error("Research record requires a settings mount element.");
  if (!ctx || typeof ctx.invoke !== "function") throw new Error("Research record requires a settings context.");

  const zh = Boolean(ctx.zh);
  const copy = zh ? COPY.zh : COPY.en;
  const lang = zh ? "zh-CN" : "en-US";
  const serial = ++instanceSerial;
  const sizeFormat = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  const dateFormat = new Intl.DateTimeFormat(lang, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const state = {
    phase: "loading",
    project: "",
    draft: emptyRecord(),
    saved: emptyRecord(),
    files: new Map(),
    roles: [],
    busy: null,
    notice: null,
    loadFailure: null,
    everSaved: false,
  };

  const page = el("div", {
    className: "research-page",
    attrs: { "data-research-page": "", "data-research-phase": "loading", lang },
  });
  const live = el("span", {
    className: "sr-only",
    attrs: {
      "data-research-live": "",
      role: "status",
      "aria-live": "polite",
      "aria-atomic": "true",
    },
  });

  root.replaceChildren(page, live);

  function notifyUser(message) {
    if (typeof ctx.notify !== "function") return;
    try {
      ctx.notify(message);
    } catch {
      // Local status and live-region feedback remain available.
    }
  }

  function announce(message) {
    const text = String(message || "").trim();
    if (!text) return;
    live.textContent = "";
    live.textContent = text;
  }

  function isDirty() {
    return serializeRecord(state.draft) !== serializeRecord(state.saved);
  }

  function busyKind() {
    return state.busy ? state.busy.kind : "";
  }

  function isBusy(kind, index, path) {
    if (!state.busy) return false;
    if (state.busy.kind !== kind) return false;
    if (index !== undefined && state.busy.index !== index) return false;
    if (path !== undefined && state.busy.path !== path) return false;
    return true;
  }

  function actionDisabled(kind, index, path) {
    if (state.busy) return true;
    if (kind === "save" && !isDirty()) return true;
    return false;
  }

  function actionLabel(kind, index) {
    if (kind === "choose") return busyKind() === "choose" ? copy.actions.choosing : copy.actions.choose;
    if (kind === "refresh") return busyKind() === "refresh" ? copy.actions.refreshing : copy.actions.refresh;
    if (kind === "save") return busyKind() === "save" ? copy.actions.saving : copy.actions.save;
    if (kind === "export") return busyKind() === "export" ? copy.actions.exporting : copy.actions.export;
    if (kind === "attach") return isBusy("attach", index) ? copy.actions.attaching : copy.actions.attach;
    return copy.actions[kind] || kind;
  }

  function actionButton({ kind, label, iconName, className = "", focusKey, entryIndex, filePath, title, ariaLabel, primary = false }) {
    const button = el("button", {
      className: `button research-button ${primary ? "primary" : ""} ${className}`.trim(),
      attrs: { type: "button" },
      dataset: { researchAction: kind },
    });
    if (label !== undefined) button.append(el("span", { className: "research-button-label", text: label }));
    if (iconName) button.prepend(icon(iconName));
    if (focusKey) button.dataset.focus = focusKey;
    if (entryIndex !== undefined) button.dataset.entryIndex = String(entryIndex);
    if (filePath !== undefined) button.dataset.filePath = filePath;
    if (title) button.title = title;
    if (ariaLabel) button.setAttribute("aria-label", ariaLabel);
    button.disabled = actionDisabled(kind, entryIndex, filePath);
    if (isBusy(kind, entryIndex, filePath)) button.setAttribute("aria-busy", "true");
    return button;
  }

  function inlineButton({ kind, label, iconName, className = "", focusKey, entryIndex, filePath, title, ariaLabel }) {
    const button = el("button", {
      className: `research-inline-button ${className}`.trim(),
      attrs: { type: "button" },
      dataset: { researchAction: kind },
    });
    if (iconName) button.append(icon(iconName));
    button.append(el("span", { text: label }));
    if (focusKey) button.dataset.focus = focusKey;
    if (entryIndex !== undefined) button.dataset.entryIndex = String(entryIndex);
    if (filePath !== undefined) button.dataset.filePath = filePath;
    if (title) button.title = title;
    if (ariaLabel) button.setAttribute("aria-label", ariaLabel);
    button.disabled = actionDisabled(kind, entryIndex, filePath);
    if (isBusy(kind, entryIndex, filePath)) button.setAttribute("aria-busy", "true");
    return button;
  }

  function roleLabel(role) {
    return copy.roles[role] || copy.roles.source;
  }

  function formatBytes(size) {
    if (size < 1024) return `${Math.round(size)} B`;
    if (size < 1024 * 1024) return `${sizeFormat.format(size / 1024)} KB`;
    if (size < 1024 * 1024 * 1024) return `${sizeFormat.format(size / (1024 * 1024))} MB`;
    return `${sizeFormat.format(size / (1024 * 1024 * 1024))} GB`;
  }

  function formatModified(value) {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return value;
    return dateFormat.format(parsed);
  }

  function statusFor(path) {
    const status = state.files.get(path);
    if (!status || status.exists === null) {
      return {
        key: "unknown",
        label: copy.file.unknown,
        tone: "muted",
        detail: copy.file.unknownDetail,
        canReveal: false,
        title: "",
      };
    }
    if (status.exists === false) {
      return {
        key: "missing",
        label: copy.file.missing,
        tone: "danger",
        detail: copy.file.missingDetail,
        canReveal: false,
        title: "",
      };
    }
    const facts = [];
    if (typeof status.size === "number") facts.push(formatBytes(status.size));
    if (status.modified) facts.push(formatModified(status.modified));
    const factsText = facts.join(copy.file.factsSeparator);
    if (status.changed === true) {
      return {
        key: "changed",
        label: copy.file.changed,
        tone: "warning",
        detail: [copy.file.changedPrefix, factsText].filter(Boolean).join(copy.file.factsSeparator),
        canReveal: true,
        title: status.modified || "",
      };
    }
    const detail = [factsText || copy.file.presentDetail, status.changed === false ? copy.file.unchangedSuffix : copy.file.noBaseline]
      .filter(Boolean)
      .join(copy.file.factsSeparator);
    return {
      key: "present",
      label: copy.file.present,
      tone: "present",
      detail,
      canReveal: true,
      title: status.modified || "",
    };
  }

  function summarizeFiles() {
    const paths = [];
    const seen = new Set();
    for (const entry of state.draft.entries) {
      for (const file of entry.files) {
        if (seen.has(file.path)) continue;
        seen.add(file.path);
        paths.push(file.path);
      }
    }
    const summary = { total: paths.length, present: 0, changed: 0, missing: 0, unknown: 0 };
    for (const path of paths) {
      const key = statusFor(path).key;
      if (key === "present") summary.present += 1;
      else if (key === "changed") summary.changed += 1;
      else if (key === "missing") summary.missing += 1;
      else summary.unknown += 1;
    }
    return summary;
  }

  function alignRoleChoices() {
    const next = [];
    for (let index = 0; index < state.draft.entries.length; index += 1) {
      const current = state.roles[index];
      if (ROLE_SET.has(current)) {
        next.push(current);
        continue;
      }
      const files = state.draft.entries[index].files;
      const last = files.length ? files[files.length - 1] : null;
      next.push(last && ROLE_SET.has(last.role) ? last.role : "input");
    }
    state.roles = next;
  }

  function defaultRolesFor(record) {
    return record.entries.map((entry) => {
      const last = entry.files.length ? entry.files[entry.files.length - 1] : null;
      return last && ROLE_SET.has(last.role) ? last.role : "input";
    });
  }

  function snapshotRecord() {
    return normalizeRecord(state.draft);
  }

  function draftStatusView() {
    if (busyKind() === "save") {
      return { tone: "saving", label: copy.dock.saving, note: copy.dock.noteSaving };
    }
    if (isDirty()) {
      return { tone: "dirty", label: copy.dock.dirty, note: copy.dock.noteDirty };
    }
    if (state.everSaved) {
      return { tone: "saved", label: copy.dock.saved, note: copy.dock.noteClean };
    }
    return { tone: "clean", label: copy.dock.clean, note: copy.dock.noteClean };
  }

  function saveDisabled() {
    return Boolean(state.busy) || !state.project || !isDirty();
  }

  function saveTitle() {
    if (!state.busy && state.project && !isDirty()) return copy.dock.saveDisabled;
    return copy.dock.saveHint;
  }

  function renderBanner() {
    const slot = page.querySelector("[data-research-banner-slot]");
    if (!slot) return;
    slot.replaceChildren();
    const notice = state.notice;
    if (!notice) {
      slot.hidden = true;
      return;
    }
    slot.hidden = false;
    const iconName =
      notice.tone === "error" || notice.tone === "warning"
        ? "alert"
        : notice.tone === "success"
          ? "check"
          : "info";
    const body = el("div", { className: "research-banner-body" },
      el("strong", { className: "research-banner-title", text: notice.title }),
      notice.message ? el("p", { className: "research-banner-message", text: notice.message }) : null,
      notice.detail ? el("code", { className: "research-banner-detail", text: notice.detail, attrs: { title: notice.detail } }) : null,
      notice.code ? el("code", { className: "research-banner-code", text: `${copy.errorCodeLabel}: ${notice.code}` }) : null,
    );
    const banner = el("div", {
      className: `research-banner research-banner--${notice.tone}`,
      dataset: { tone: notice.tone },
      attrs: {
        "data-research-banner": "",
        role: notice.tone === "error" ? "alert" : null,
      },
    }, el("span", { className: "research-banner-icon", attrs: { "aria-hidden": "true" } }, icon(iconName)), body);
    slot.append(banner);
  }

  function syncChrome() {
    const dirty = isDirty();
    page.dataset.dirty = dirty ? "true" : "false";
    page.dataset.busy = state.busy ? state.busy.kind : "idle";
    page.dataset.phase = state.phase;
    page.dataset.projectState = state.project ? "selected" : "none";

    const view = draftStatusView();
    const status = page.querySelector("[data-research-save-status]");
    if (status) {
      status.dataset.tone = view.tone;
      const label = status.querySelector("[data-research-save-label]");
      const note = status.querySelector("[data-research-save-note]");
      if (label) label.textContent = view.label;
      if (note) note.textContent = view.note;
    }

    const save = page.querySelector('[data-research-action="save"]');
    if (save) {
      save.disabled = saveDisabled();
      save.title = saveTitle();
      if (busyKind() === "save") save.setAttribute("aria-busy", "true");
      else save.removeAttribute("aria-busy");
      const saveLabel = save.querySelector(".research-button-label");
      if (saveLabel) saveLabel.textContent = actionLabel("save");
    }

    const startNote = page.querySelector("[data-research-start-note]");
    if (startNote) startNote.hidden = !(isBlankRecord(state.draft) && !state.everSaved);
  }

  function findFocus(key) {
    if (!key) return null;
    return [...page.querySelectorAll("[data-focus]")].find((node) => node.dataset.focus === key) || null;
  }

  function focusByKey(key, { reveal = false } = {}) {
    const target = findFocus(key);
    if (!(target instanceof HTMLElement) || target.disabled) return false;
    try {
      target.focus({ preventScroll: !reveal });
    } catch {
      target.focus();
    }
    if (reveal && typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    return true;
  }

  function captureFocus() {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !page.contains(active)) return null;
    const key = active.dataset.focus;
    if (!key) return null;
    const selection =
      typeof active.selectionStart === "number" && typeof active.selectionEnd === "number"
        ? [active.selectionStart, active.selectionEnd]
        : null;
    return { key, selection };
  }

  function restoreFocus(token) {
    const target = token ? findFocus(token.key) : null;
    if (!(target instanceof HTMLElement) || target.disabled) return;
    try {
      target.focus({ preventScroll: true });
    } catch {
      return;
    }
    if (token.selection && typeof target.setSelectionRange === "function") {
      try {
        target.setSelectionRange(token.selection[0], token.selection[1]);
      } catch {
        // Some controls do not expose a text selection.
      }
    }
  }

  function buildHeader() {
    return el("header", { className: "research-header" },
      el("div", { className: "research-header-main" },
        el("span", { className: "research-mark", attrs: { "aria-hidden": "true" } }, icon("file-text")),
        el("div", { className: "research-header-copy" },
          el("h2", { text: copy.title }),
          el("p", { className: "research-lede", text: copy.lede }),
        ),
      ),
    );
  }

  function buildLoading() {
    return el("section", {
      className: "research-state research-state--loading",
      attrs: { "data-research-loading": "", role: "status", "aria-live": "polite" },
    },
      el("span", { className: "research-state-icon", attrs: { "aria-hidden": "true" } }, icon("file-text")),
      el("div", { className: "research-state-copy" },
        el("h3", { text: copy.loadingTitle }),
        el("p", { text: copy.loadingBody }),
      ),
    );
  }

  function buildLoadError() {
    const failure = state.loadFailure || {};
    const actions = el("div", { className: "research-state-actions" },
      actionButton({
        kind: "retry-load",
        label: copy.actions.retry,
        iconName: "refresh",
        className: "research-primary-button",
        focusKey: "retry-load",
        primary: true,
      }),
      actionButton({
        kind: "choose",
        label: actionLabel("choose"),
        iconName: "folder",
        className: "research-action-button",
        focusKey: "choose-project-error",
      }),
    );
    return el("section", {
      className: "research-state is-error",
      attrs: { "data-research-state": "load-error", role: "alert" },
    },
      el("span", { className: "research-state-icon", attrs: { "aria-hidden": "true" } }, icon("alert")),
      el("div", { className: "research-state-copy" },
        el("h3", { text: copy.loadErrorTitle }),
        el("p", { text: failure.message || copy.errors.loadFallback }),
        failure.code ? el("code", { className: "research-state-code", text: `${copy.errorCodeLabel}: ${failure.code}` }) : null,
        actions,
      ),
    );
  }

  function buildNoProject() {
    return el("section", {
      className: "research-state research-state--empty",
      attrs: { "data-research-state": "no-project" },
    },
      el("span", { className: "research-state-icon", attrs: { "aria-hidden": "true" } }, icon("folder")),
      el("div", { className: "research-state-copy" },
        el("h3", { text: copy.noProjectTitle }),
        el("p", { text: copy.noProjectBody }),
        el("div", { className: "research-state-actions" },
          actionButton({
            kind: "choose",
            label: actionLabel("choose"),
            iconName: "folder",
            className: "research-primary-button",
            focusKey: "choose-project-empty",
            primary: true,
          }),
        ),
      ),
    );
  }

  function buildStartNote() {
    return el("div", { className: "research-start-note", attrs: { "data-research-start-note": "", role: "note" } },
      el("span", { className: "research-start-note-icon", attrs: { "aria-hidden": "true" } }, icon("info")),
      el("span", { text: copy.startNote }),
    );
  }

  function buildProjectBar() {
    return el("section", { className: "research-project-bar", attrs: { "aria-label": copy.project.label } },
      el("div", { className: "research-project-identity" },
        el("span", { className: "research-project-icon", attrs: { "aria-hidden": "true" } }, icon("folder")),
        el("div", { className: "research-project-copy" },
          el("span", { className: "research-project-label", text: copy.project.label }),
          el("code", {
            className: "research-project-path",
            text: state.project,
            attrs: { "data-research-project-path": "", title: state.project },
          }),
        ),
      ),
      el("div", { className: "research-project-actions" },
        actionButton({
          kind: "choose",
          label: actionLabel("choose"),
          iconName: "folder",
          className: "research-small-button",
          focusKey: "project-choose",
        }),
        actionButton({
          kind: "refresh",
          label: actionLabel("refresh"),
          iconName: "refresh",
          className: "research-small-button",
          focusKey: "project-refresh",
        }),
      ),
    );
  }

  function buildTextField({ field, index, value, label, placeholder, className, focusKey }) {
    const textarea = el("textarea", {
      attrs: {
        rows: 2,
        placeholder,
        spellcheck: "false",
        autocomplete: "off",
        "data-focus": focusKey,
        ...(index === undefined
          ? { "data-research-field": field }
          : { "data-research-entry-field": field, "data-entry-index": String(index) }),
      },
    });
    textarea.value = value;
    return el("label", { className: `field research-field ${className}`.trim() },
      el("span", { className: "research-field-label", text: label }),
      textarea,
    );
  }

  function buildOverview() {
    const overview = copy.overview;
    return el("section", { className: "research-section research-overview", attrs: { "aria-label": overview.title } },
      el("div", { className: "research-section-head" },
        el("div", { className: "research-section-heading" },
          el("h3", { text: overview.title }),
          el("p", { text: overview.hint }),
        ),
      ),
      el("div", { className: "research-overview-grid" },
        buildTextField({
          field: "goal",
          value: state.draft.goal,
          label: overview.goal,
          placeholder: overview.goalPlaceholder,
          className: "research-field--goal",
          focusKey: "goal",
        }),
        buildTextField({
          field: "environment",
          value: state.draft.environment,
          label: overview.environment,
          placeholder: overview.environmentPlaceholder,
          className: "research-field--environment",
          focusKey: "environment",
        }),
        buildTextField({
          field: "next",
          value: state.draft.next,
          label: overview.next,
          placeholder: overview.nextPlaceholder,
          className: "research-field--next",
          focusKey: "next",
        }),
      ),
    );
  }

  function buildEvidenceSummary() {
    const summary = summarizeFiles();
    const chips = [];
    if (summary.total > 0) {
      chips.push(el("span", { className: "research-summary-chip", dataset: { tone: "present" }, text: copy.summary.references(summary.total) }));
      if (summary.present) chips.push(el("span", { className: "research-summary-chip", dataset: { tone: "present" }, text: copy.summary.present(summary.present) }));
      if (summary.changed) chips.push(el("span", { className: "research-summary-chip", dataset: { tone: "warning" }, text: copy.summary.changed(summary.changed) }));
      if (summary.missing) chips.push(el("span", { className: "research-summary-chip", dataset: { tone: "danger" }, text: copy.summary.missing(summary.missing) }));
      if (summary.unknown) chips.push(el("span", { className: "research-summary-chip", dataset: { tone: "muted" }, text: copy.summary.unknown(summary.unknown) }));
    }
    return el("div", {
      className: "research-evidence-banner",
      attrs: { "data-research-evidence-summary": "", role: "note" },
    },
      el("div", { className: "research-evidence-banner-copy" },
        el("span", { className: "research-evidence-banner-icon", attrs: { "aria-hidden": "true" } }, icon("info")),
        el("div", { className: "research-evidence-banner-text" },
          el("strong", { className: "research-evidence-banner-title", text: copy.evidence.bannerTitle }),
          el("p", { className: "research-evidence-banner-body", text: copy.evidence.bannerBody }),
        ),
      ),
      chips.length
        ? el("div", { className: "research-evidence-counts", attrs: { "data-research-evidence-counts": "", "aria-label": copy.summary.references(summary.total) } }, ...chips)
        : null,
    );
  }

  function buildRoleSelect(index) {
    const selected = ROLE_SET.has(state.roles[index]) ? state.roles[index] : "input";
    const select = el("select", {
      className: "research-role-select",
      attrs: {
        "data-research-role-select": "",
        "data-entry-index": String(index),
        "data-focus": `entry:${index}:role`,
        "aria-label": `${copy.evidence.roleLabel} · ${copy.entries.itemLabel(index + 1)}`,
      },
    });
    for (const role of ROLE_IDS) {
      const option = el("option", {
        text: role === "log" ? copy.roles.logOption : copy.roles[role],
        attrs: { value: role },
      });
      if (role === selected) option.selected = true;
      select.append(option);
    }
    select.value = selected;
    return el("label", { className: "research-role-field" },
      el("span", { className: "research-role-label", text: copy.evidence.roleLabel }),
      select,
    );
  }

  function buildFileItem(index, file) {
    const status = statusFor(file.path);
    const logNote = file.role === "log"
      ? el("span", { className: "research-file-log-note", text: copy.file.logNote })
      : null;
    const actions = el("div", { className: "research-file-actions" });
    if (status.canReveal) {
      const revealKey = `reveal:${index}:${file.path}`;
      actions.append(
        actionButton({
          kind: "reveal",
          label: isBusy("reveal", index, file.path) ? copy.actions.revealing : copy.actions.reveal,
          iconName: "arrow-up-right",
          className: "research-file-button",
          focusKey: revealKey,
          entryIndex: index,
          filePath: file.path,
          title: copy.file.locateTitle,
        }),
      );
    }
    actions.append(
      inlineButton({
        kind: "remove-file",
        label: copy.actions.removeFile,
        iconName: "x",
        className: "research-remove-file",
        entryIndex: index,
        filePath: file.path,
        title: copy.file.removeTitle,
        ariaLabel: `${copy.actions.removeFile}: ${file.path}`,
      }),
    );
    return el("li", {
      className: "research-file",
      attrs: { "data-research-file": "", title: status.title || null },
      dataset: {
        path: file.path,
        role: file.role,
        fileStatus: status.key,
        entryIndex: String(index),
      },
    },
      el("div", { className: "research-file-head" },
        el("span", { className: "research-role-chip", dataset: { role: file.role }, text: roleLabel(file.role) }),
        el("code", { className: "research-file-path", text: file.path, attrs: { title: file.path } }),
      ),
      el("div", { className: "research-file-foot" },
        el("div", { className: "research-file-status" },
          el("span", { className: "research-file-state", dataset: { tone: status.tone }, text: status.label }),
          el("span", { className: "research-file-detail", text: status.detail }),
          logNote,
        ),
        actions,
      ),
    );
  }

  function buildEntry(index, entry) {
    const fields = copy.fields;
    const evidence = copy.evidence;
    const roleSelect = buildRoleSelect(index);
    const attachKey = `entry:${index}:attach`;
    const attachButton = actionButton({
      kind: "attach",
      label: actionLabel("attach", index),
      iconName: "folder",
      className: "research-small-button research-attach-button",
      focusKey: attachKey,
      entryIndex: index,
    });
    const fileNodes = entry.files.map((file) => buildFileItem(index, file));
    const evidenceBody = fileNodes.length
      ? el("ul", { className: "research-files", attrs: { "data-research-files": "" } }, ...fileNodes)
      : el("p", { className: "research-evidence-empty", attrs: { "data-research-files-empty": "" }, text: evidence.empty });

    return el("article", {
      className: "research-entry",
      attrs: { "data-research-entry": "", "aria-label": copy.entries.itemLabel(index + 1) },
      dataset: { entryIndex: String(index) },
    },
      el("header", { className: "research-entry-head" },
        el("span", { className: "research-entry-number", text: copy.entries.itemLabel(index + 1) }),
        inlineButton({
          kind: "remove-entry",
          label: copy.actions.removeEntry,
          iconName: "x",
          className: "is-danger research-remove-entry",
          entryIndex: index,
          ariaLabel: `${copy.actions.removeEntry} ${index + 1}`,
        }),
      ),
      el("div", { className: "research-entry-fields" },
        buildTextField({
          field: "claim",
          index,
          value: entry.claim,
          label: fields.claim,
          placeholder: fields.claimPlaceholder,
          className: "research-field--claim",
          focusKey: `entry:${index}:claim`,
        }),
        buildTextField({
          field: "method",
          index,
          value: entry.method,
          label: fields.method,
          placeholder: fields.methodPlaceholder,
          className: "research-field--method",
          focusKey: `entry:${index}:method`,
        }),
        buildTextField({
          field: "limitations",
          index,
          value: entry.limitations,
          label: fields.limitations,
          placeholder: fields.limitationsPlaceholder,
          className: "research-field--limitations",
          focusKey: `entry:${index}:limitations`,
        }),
      ),
      el("div", { className: "research-evidence", attrs: { "data-research-evidence": "" } },
        el("div", { className: "research-evidence-head" },
          el("div", { className: "research-evidence-heading" },
            el("h4", { className: "research-evidence-title", text: evidence.title }),
            el("span", { className: "research-evidence-count", text: evidence.count(entry.files.length) }),
          ),
          el("div", { className: "research-attach-controls" },
            roleSelect,
            attachButton,
          ),
        ),
        el("p", { className: "research-evidence-hint", text: evidence.hint }),
        evidenceBody,
      ),
    );
  }

  function buildEntriesSection() {
    const entries = state.draft.entries;
    const addButton = actionButton({
      kind: "add-entry",
      label: copy.actions.addEntry,
      className: "research-small-button research-add-entry",
      focusKey: "entries-add",
    });
    const emptyAdd = actionButton({
      kind: "add-entry",
      label: copy.actions.addFirst,
      className: "research-small-button research-add-first",
      focusKey: "entries-empty-add",
    });
    return el("section", {
      className: "research-section research-entries-section",
      attrs: { "aria-label": copy.entries.title, "data-research-entries-section": "" },
    },
      el("div", { className: "research-section-head" },
        el("div", { className: "research-section-heading" },
          el("div", { className: "research-section-title-row" },
            el("h3", { text: copy.entries.title }),
            el("span", { className: "research-entries-count", text: copy.entries.count(entries.length) }),
          ),
          el("p", { text: copy.entries.hint }),
        ),
        addButton,
      ),
      buildEvidenceSummary(),
      entries.length
        ? el("div", { className: "research-entries", attrs: { "data-research-entries": "" } }, entries.map((entry, index) => buildEntry(index, entry)))
        : el("div", { className: "research-empty", attrs: { "data-research-entries-empty": "" } },
            el("span", { className: "research-empty-icon", attrs: { "aria-hidden": "true" } }, icon("layers")),
            el("div", { className: "research-empty-copy" },
              el("h4", { text: copy.entries.emptyTitle }),
              el("p", { text: copy.entries.emptyBody }),
            ),
            emptyAdd,
          ),
    );
  }

  function buildDock() {
    const view = draftStatusView();
    const status = el("div", {
      className: "research-draft-status",
      dataset: { tone: view.tone },
      attrs: { "data-research-save-status": "" },
    },
      el("span", { className: "research-status-dot", attrs: { "aria-hidden": "true" } }),
      el("div", { className: "research-status-copy", attrs: { tabindex: "-1", "data-focus": "save-status" } },
        el("strong", { className: "research-status-label", text: view.label, attrs: { "data-research-save-label": "" } }),
        el("span", { className: "research-status-note", text: view.note, attrs: { "data-research-save-note": "" } }),
      ),
    );
    const actions = el("div", { className: "research-dock-actions" },
      actionButton({
        kind: "export",
        label: actionLabel("export"),
        iconName: "arrow-up-right",
        className: "research-dock-button research-export-button",
        focusKey: "export",
        title: copy.dock.exportHint,
      }),
      actionButton({
        kind: "save",
        label: actionLabel("save"),
        iconName: "check",
        className: "research-dock-button research-save-button",
        focusKey: "save",
        title: saveTitle(),
        primary: true,
      }),
    );
    return el("footer", {
      className: "research-dock",
      attrs: { "data-research-dock": "" },
    }, status, actions);
  }

  function buildPageNodes() {
    const nodes = [buildHeader()];
    const bannerSlot = el("div", { className: "research-banner-slot", attrs: { "data-research-banner-slot": "" } });
    bannerSlot.hidden = true;
    nodes.push(bannerSlot);
    if (state.phase === "loading") {
      nodes.push(buildLoading());
      return nodes;
    }
    if (state.phase === "error") {
      nodes.push(buildLoadError());
      return nodes;
    }
    if (!state.project) {
      nodes.push(buildNoProject());
      return nodes;
    }
    if (state.readOnly) {
      const note = document.createElement("p");
      note.textContent = zh ? "只读存档 · 已迁移到科研工作台。按 Ctrl+Shift+J 继续编辑新版本。" :
        "Read-only archive · Open the research workbench (Ctrl+Shift+J) to edit the new version.";
      nodes.push(note);
    } else nodes.push(buildStartNote());
    nodes.push(buildProjectBar(), buildDock(), buildOverview(), buildEntriesSection());
    return nodes;
  }

  function paint({ preserveFocus = true, focusKey = "", revealFocus = false } = {}) {
    const token = preserveFocus ? captureFocus() : null;
    page.replaceChildren(...buildPageNodes());
    renderBanner();
    syncChrome();
    if (state.readOnly) {
      for (const field of page.querySelectorAll("textarea, input")) field.readOnly = true;
      for (const control of page.querySelectorAll("select, [data-research-action]")) {
        if (control.matches("select") || ["save", "attach", "add-entry", "remove-entry", "remove-file"].includes(control.dataset.researchAction)) control.disabled = true;
      }
    }
    if (focusKey) focusByKey(focusKey, { reveal: revealFocus });
    else restoreFocus(token);
  }

  async function invoke(action, payload) {
    try {
      const result = payload === undefined ? await ctx.invoke(action) : await ctx.invoke(action, payload);
      if (!result || typeof result !== "object") {
        return { ok: false, code: "invalid-response", message: copy.errors.invalidResponse };
      }
      return result;
    } catch (error) {
      const rawCode = error && typeof error.code === "string" ? error.code.trim() : "";
      const message = errorMessage(error);
      const code = rawCode || (message.toLowerCase() === "cancelled" || message.toLowerCase() === "canceled" ? "cancelled" : "");
      return { ok: false, code, message };
    }
  }

  function failureMessage(result, fallback) {
    return result && typeof result.message === "string" && result.message.trim()
      ? result.message.trim()
      : fallback;
  }

  function failureCode(result) {
    return result && typeof result.code === "string" ? result.code.trim() : "";
  }

  function setError(title, message, code = "") {
    state.notice = { tone: "error", title, message, code, clearOnEdit: false };
  }

  function reportFailure(title, result, fallback) {
    const message = failureMessage(result, fallback);
    const code = failureCode(result);
    setError(title, message, code);
    notifyUser(`${title}${zh ? "：" : ": "}${message}${code ? ` (${code})` : ""}`);
  }

  function applyLoadSuccess(parsed) {
    state.phase = "ready";
    state.busy = null;
    state.notice = null;
    state.loadFailure = null;
    state.everSaved = false;
    state.project = parsed.project;
    state.readOnly = parsed.readOnly;
    if (!state.project) {
      state.draft = emptyRecord();
      state.saved = emptyRecord();
      state.files = new Map();
      state.roles = [];
      return;
    }
    state.draft = normalizeRecord(parsed.record);
    state.saved = normalizeRecord(parsed.record);
    state.files = parsed.files;
    state.roles = defaultRolesFor(state.draft);
  }

  function chooseFocusKey() {
    if (state.phase === "error") return "choose-project-error";
    if (!state.project) return "choose-project-empty";
    return "project-choose";
  }

  function confirmLeave() {
    if (!root.isConnected || !isDirty()) return true;
    return window.confirm(copy.confirm.leave);
  }

  if (typeof ctx.beforeLeave === "function") {
    try {
      ctx.beforeLeave(confirmLeave, isDirty);
    } catch {
      // Navigation guard registration is best-effort; the page still protects in-page switches.
    }
  }

  async function loadRecord() {
    if (state.busy) return;
    state.phase = "loading";
    state.busy = { kind: "load" };
    state.loadFailure = null;
    state.notice = null;
    paint({ preserveFocus: false });
    const result = await invoke("research.load");
    if (!root.isConnected) return;
    state.busy = null;
    if (result.ok === true) {
      const parsed = parseSuccess(result);
      if (!parsed) {
        state.phase = "error";
        state.loadFailure = { message: copy.errors.invalidResponse, code: failureCode(result) };
        paint({ preserveFocus: false, focusKey: "retry-load" });
        return;
      }
      applyLoadSuccess(parsed);
      paint({ preserveFocus: false, focusKey: state.project ? "goal" : "choose-project-empty" });
      announce(state.project ? copy.notices.loaded : copy.notices.noProject);
      return;
    }
    state.phase = "error";
    state.loadFailure = {
      message: failureMessage(result, copy.errors.loadFallback),
      code: failureCode(result),
    };
    paint({ preserveFocus: false, focusKey: "retry-load" });
    announce(copy.errors.load);
  }

  async function chooseProject() {
    if (state.busy) return;
    if (isDirty() && !window.confirm(copy.confirm.switchProject)) return;
    state.busy = { kind: "choose" };
    state.notice = null;
    paint();
    const result = await invoke("research.choose");
    if (!root.isConnected) return;
    state.busy = null;
    if (result.ok === true) {
      const parsed = parseSuccess(result);
      if (!parsed) {
        reportFailure(copy.errors.choose, { code: failureCode(result), message: copy.errors.invalidResponse }, copy.errors.fallback);
        paint({ preserveFocus: false, focusKey: chooseFocusKey() });
        announce(copy.errors.invalidResponse);
        return;
      }
      applyLoadSuccess(parsed);
      paint({ preserveFocus: false, focusKey: state.project ? "goal" : "choose-project-empty" });
      announce(state.project ? copy.notices.projectChosen(state.project) : copy.notices.noProject);
      return;
    }
    if (isCancelled(result)) {
      paint({ preserveFocus: false, focusKey: chooseFocusKey() });
      announce(copy.notices.chooseCancelled);
      return;
    }
    reportFailure(copy.errors.choose, result, copy.errors.fallback);
    paint({ preserveFocus: false, focusKey: chooseFocusKey() });
    announce(failureMessage(result, copy.errors.fallback));
  }

  function applyServerDraft(parsed, submitted, submittedSignature, mode, index) {
    if (parsed.project !== state.project) return false;
    const unchanged = serializeRecord(state.draft) === submittedSignature;
    state.files = parsed.files;
    if (unchanged) {
      state.draft = normalizeRecord(parsed.record);
      alignRoleChoices();
      return true;
    }
    if (mode === "attach" && Number.isInteger(index)) {
      const oldEntry = submitted.entries[index];
      const newEntry = parsed.record.entries[index];
      const currentEntry = state.draft.entries[index];
      if (oldEntry && newEntry && currentEntry) {
        const oldKeys = new Set(oldEntry.files.map(fileKey));
        for (const file of newEntry.files) {
          if (oldKeys.has(fileKey(file))) continue;
          if (!currentEntry.files.some((existing) => fileKey(existing) === fileKey(file))) {
            currentEntry.files.push({ path: file.path, role: file.role });
          }
        }
      }
      alignRoleChoices();
    }
    return false;
  }

  async function refreshFiles() {
    if (state.busy || !state.project) return;
    const submitted = snapshotRecord();
    const submittedSignature = serializeRecord(submitted);
    state.busy = { kind: "refresh" };
    state.notice = null;
    paint();
    const result = await invoke("research.refresh", { project: state.project, record: submitted });
    if (!root.isConnected) return;
    state.busy = null;
    if (result.ok !== true) {
      if (isCancelled(result)) {
        paint({ preserveFocus: false, focusKey: "project-refresh" });
        announce(copy.notices.refreshCancelled);
        return;
      }
      reportFailure(copy.errors.refresh, result, copy.errors.refreshFallback);
      paint({ preserveFocus: false, focusKey: "project-refresh" });
      announce(failureMessage(result, copy.errors.refreshFallback));
      return;
    }
    const parsed = parseSuccess(result);
    if (!parsed || parsed.project !== state.project) {
      const message = parsed ? copy.errors.projectMismatch : copy.errors.invalidResponse;
      setError(copy.errors.refresh, message, failureCode(result));
      notifyUser(`${copy.errors.refresh}${zh ? "：" : ": "}${message}`);
      paint({ preserveFocus: false, focusKey: "project-refresh" });
      announce(message);
      return;
    }
    applyServerDraft(parsed, submitted, submittedSignature, "refresh");
    const summary = summarizeFiles();
    const message = copy.refreshSummary(summary);
    state.notice = {
      tone: summary.missing || summary.changed ? "warning" : "info",
      title: copy.notices.refreshTitle,
      message,
      code: "",
      clearOnEdit: true,
    };
    paint({ preserveFocus: false, focusKey: "project-refresh" });
    announce(message);
  }

  async function attachFile(index) {
    if (state.busy || !state.project) return;
    const entry = state.draft.entries[index];
    if (!entry) return;
    const role = ROLE_SET.has(state.roles[index]) ? state.roles[index] : "input";
    const submitted = snapshotRecord();
    const submittedSignature = serializeRecord(submitted);
    state.busy = { kind: "attach", index };
    state.notice = null;
    paint();
    const result = await invoke("research.attach", {
      project: state.project,
      record: submitted,
      index,
      role,
    });
    if (!root.isConnected) return;
    state.busy = null;
    if (result.ok !== true) {
      if (isCancelled(result)) {
        paint({ preserveFocus: false, focusKey: `entry:${index}:attach` });
        announce(copy.notices.attachCancelled);
        return;
      }
      reportFailure(copy.errors.attach, result, copy.errors.attachFallback);
      paint({ preserveFocus: false, focusKey: `entry:${index}:attach` });
      announce(failureMessage(result, copy.errors.attachFallback));
      return;
    }
    const parsed = parseSuccess(result);
    if (!parsed || parsed.project !== state.project || !parsed.record.entries[index]) {
      const message =
        parsed && parsed.project !== state.project
          ? copy.errors.projectMismatch
          : copy.errors.invalidResponse;
      setError(copy.errors.attach, message, failureCode(result));
      notifyUser(`${copy.errors.attach}${zh ? "：" : ": "}${message}`);
      paint({ preserveFocus: false, focusKey: `entry:${index}:attach` });
      announce(message);
      return;
    }
    const oldFiles = submitted.entries[index] ? submitted.entries[index].files : [];
    const oldKeys = new Set(oldFiles.map(fileKey));
    const added = parsed.record.entries[index].files.filter((file) => !oldKeys.has(fileKey(file)));
    applyServerDraft(parsed, submitted, submittedSignature, "attach", index);
    let message;
    if (result.adoptedBaseline) {
      message = copy.notices.adoptedBody(result.adoptedBaseline);
    } else if (added.length) {
      const names = added
        .map((file) => copy.notices.attachItem(file.path, roleLabel(file.role)))
        .join(copy.notices.attachSeparator);
      message = copy.notices.attachBody(index, names);
    } else {
      message = copy.notices.attachNoChange;
    }
    state.notice = {
      tone: "info",
      title: result.adoptedBaseline ? copy.notices.adoptedTitle : copy.notices.attachTitle,
      message,
      code: "",
      clearOnEdit: false,
    };
    paint({ preserveFocus: false, focusKey: `entry:${index}:attach` });
    announce(message);
    if (added.length) notifyUser(message);
  }

  async function revealFile(index, path) {
    if (state.busy || !state.project) return;
    const entry = state.draft.entries[index];
    if (!entry || !entry.files.some((file) => file.path === path)) return;
    if (!statusFor(path).canReveal) return;
    const submitted = snapshotRecord();
    const submittedSignature = serializeRecord(submitted);
    const revealKey = `reveal:${index}:${path}`;
    state.busy = { kind: "reveal", index, path };
    state.notice = null;
    paint();
    const result = await invoke("research.reveal", {
      project: state.project,
      record: submitted,
      path,
    });
    if (!root.isConnected) return;
    state.busy = null;
    if (result.ok !== true) {
      if (isCancelled(result)) {
        paint({ preserveFocus: false, focusKey: revealKey });
        announce(copy.notices.revealCancelled);
        return;
      }
      reportFailure(copy.errors.reveal, result, copy.errors.revealFallback);
      paint({ preserveFocus: false, focusKey: revealKey });
      announce(failureMessage(result, copy.errors.revealFallback));
      return;
    }
    const parsed = parseSuccess(result);
    if (!parsed || parsed.project !== state.project) {
      const message = parsed ? copy.errors.projectMismatch : copy.errors.invalidResponse;
      setError(copy.errors.reveal, message, failureCode(result));
      notifyUser(`${copy.errors.reveal}${zh ? "：" : ": "}${message}`);
      paint({ preserveFocus: false, focusKey: revealKey });
      announce(message);
      return;
    }
    applyServerDraft(parsed, submitted, submittedSignature, "reveal");
    const nextFocusKey = statusFor(path).canReveal ? revealKey : `entry:${index}:attach`;
    paint({ preserveFocus: false, focusKey: nextFocusKey });
    announce(copy.notices.revealed(path));
  }

  async function exportRecord() {
    if (state.busy || !state.project) return;
    const submitted = snapshotRecord();
    const submittedSignature = serializeRecord(submitted);
    state.busy = { kind: "export" };
    state.notice = null;
    paint();
    const result = await invoke("research.export", {
      project: state.project,
      record: submitted,
      language: zh ? "zh" : "en",
    });
    if (!root.isConnected) return;
    state.busy = null;
    if (result.ok !== true) {
      if (isCancelled(result)) {
        paint({ preserveFocus: false, focusKey: "export" });
        announce(copy.notices.exportCancelled);
        return;
      }
      reportFailure(copy.errors.export, result, copy.errors.exportFallback);
      paint({ preserveFocus: false, focusKey: "export" });
      announce(failureMessage(result, copy.errors.exportFallback));
      return;
    }
    const parsed = parseSuccess(result);
    if (!parsed || parsed.project !== state.project) {
      const message = parsed ? copy.errors.projectMismatch : copy.errors.invalidResponse;
      setError(copy.errors.export, message, failureCode(result));
      notifyUser(`${copy.errors.export}${zh ? "：" : ": "}${message}`);
      paint({ preserveFocus: false, focusKey: "export" });
      announce(message);
      return;
    }
    applyServerDraft(parsed, submitted, submittedSignature, "export");
    const stillDirty = isDirty();
    const message = stillDirty ? copy.notices.exportedDirtyBody : copy.notices.exportedBody;
    state.notice = {
      tone: "success",
      title: copy.notices.exportedTitle,
      message,
      detail: parsed.exported ? `${copy.notices.exportedPathLabel}${zh ? "：" : ": "}${parsed.exported}` : "",
      code: "",
      clearOnEdit: true,
    };
    paint({ preserveFocus: false, focusKey: "export" });
    announce(`${copy.notices.exportedTitle}${zh ? "：" : ": "}${message}`);
    notifyUser(copy.notices.exportedTitle);
  }

  async function saveRecord() {
    if (state.busy || !state.project || !isDirty()) return;
    const submitted = snapshotRecord();
    const submittedSignature = serializeRecord(submitted);
    state.busy = { kind: "save" };
    state.notice = null;
    paint();
    const result = await invoke("research.save", { project: state.project, record: submitted });
    if (!root.isConnected) return;
    state.busy = null;
    if (result.ok !== true) {
      if (isCancelled(result)) {
        paint({ preserveFocus: false, focusKey: "save" });
        announce(copy.notices.saveCancelled);
        return;
      }
      reportFailure(copy.errors.save, result, copy.errors.saveFallback);
      paint({ preserveFocus: false, focusKey: "save" });
      announce(failureMessage(result, copy.errors.saveFallback));
      return;
    }
    const parsed = parseSuccess(result);
    if (!parsed || parsed.project !== state.project) {
      const message = parsed ? copy.errors.projectMismatch : copy.errors.invalidResponse;
      setError(copy.errors.save, message, failureCode(result));
      notifyUser(`${copy.errors.save}${zh ? "：" : ": "}${message}`);
      paint({ preserveFocus: false, focusKey: "save" });
      announce(message);
      return;
    }
    const currentMatchesSubmitted = serializeRecord(state.draft) === submittedSignature;
    state.saved = normalizeRecord(parsed.record);
    state.files = parsed.files;
    state.everSaved = true;
    if (currentMatchesSubmitted) {
      state.draft = normalizeRecord(parsed.record);
      alignRoleChoices();
    }
    const stillDirty = isDirty();
    if (stillDirty) {
      const message = copy.notices.savedConcurrentBody;
      state.notice = {
        tone: "warning",
        title: copy.notices.savedConcurrentTitle,
        message,
        code: "",
        clearOnEdit: false,
      };
      notifyUser(`${copy.notices.savedConcurrentTitle}${zh ? "：" : ": "}${message}`);
      paint({ preserveFocus: false, focusKey: "save" });
      announce(message);
      return;
    }
    const message = copy.notices.savedBody;
    state.notice = {
      tone: "success",
      title: copy.notices.savedTitle,
      message,
      code: "",
      clearOnEdit: true,
    };
    paint({ preserveFocus: false, focusKey: "save-status" });
    announce(`${copy.notices.savedTitle}${zh ? "：" : ": "}${message}`);
    notifyUser(copy.notices.savedTitle);
  }

  function addEntry() {
    if (state.busy || !state.project) return;
    state.draft.entries.push({ claim: "", method: "", limitations: "", files: [] });
    state.roles.push("input");
    if (state.notice && state.notice.clearOnEdit) state.notice = null;
    const index = state.draft.entries.length - 1;
    paint({ preserveFocus: false, focusKey: `entry:${index}:claim`, revealFocus: true });
    announce(copy.notices.entryAdded(index + 1));
  }

  function removeEntry(index) {
    if (state.busy || !state.project) return;
    const entry = state.draft.entries[index];
    if (!entry) return;
    const hasContent =
      entry.claim.trim() !== "" ||
      entry.method.trim() !== "" ||
      entry.limitations.trim() !== "" ||
      entry.files.length > 0;
    if (hasContent && !window.confirm(copy.confirm.removeEntry(index + 1))) return;
    alignRoleChoices();
    state.draft.entries.splice(index, 1);
    state.roles.splice(index, 1);
    if (state.notice && state.notice.clearOnEdit) state.notice = null;
    const nextIndex = Math.min(index, state.draft.entries.length - 1);
    const focusKey = nextIndex >= 0 ? `entry:${nextIndex}:claim` : "entries-add";
    paint({ preserveFocus: false, focusKey, revealFocus: true });
    announce(copy.notices.entryRemoved(index + 1));
  }

  function removeFileReference(index, path) {
    if (state.busy || !state.project) return;
    const entry = state.draft.entries[index];
    if (!entry) return;
    const position = entry.files.findIndex((file) => file.path === path);
    if (position < 0) return;
    entry.files.splice(position, 1);
    if (state.notice && state.notice.clearOnEdit) state.notice = null;
    paint({ preserveFocus: false, focusKey: `entry:${index}:attach` });
    announce(copy.notices.fileRemoved(path));
  }

  function onInput(event) {
    const target = event.target;
    if (!(target instanceof HTMLTextAreaElement)) return;
    if (target.matches("[data-research-field]")) {
      const field = target.dataset.researchField;
      if (field !== "goal" && field !== "environment" && field !== "next") return;
      state.draft[field] = target.value;
    } else if (target.matches("[data-research-entry-field]")) {
      const index = Number(target.dataset.entryIndex);
      const field = target.dataset.researchEntryField;
      const entry = state.draft.entries[index];
      if (!entry || !Number.isInteger(index)) return;
      if (field !== "claim" && field !== "method" && field !== "limitations") return;
      entry[field] = target.value;
    } else {
      return;
    }
    if (state.notice && state.notice.clearOnEdit) {
      state.notice = null;
      renderBanner();
    }
    syncChrome();
  }

  function onChange(event) {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement) || !target.matches("[data-research-role-select]")) return;
    const index = Number(target.dataset.entryIndex);
    if (!Number.isInteger(index) || index < 0 || index >= state.draft.entries.length) return;
    if (ROLE_SET.has(target.value)) state.roles[index] = target.value;
  }

  function onClick(event) {
    const target = event.target instanceof Element ? event.target.closest("[data-research-action]") : null;
    if (!(target instanceof HTMLButtonElement) || !page.contains(target) || target.disabled) return;
    const action = target.dataset.researchAction;
    if (action === "retry-load") {
      void loadRecord();
      return;
    }
    if (action === "choose") {
      void chooseProject();
      return;
    }
    if (action === "refresh") {
      void refreshFiles();
      return;
    }
    if (action === "save") {
      void saveRecord();
      return;
    }
    if (action === "export") {
      void exportRecord();
      return;
    }
    if (action === "add-entry") {
      addEntry();
      return;
    }
    const index = target.dataset.entryIndex === undefined ? NaN : Number(target.dataset.entryIndex);
    if (!Number.isInteger(index) || index < 0) return;
    if (action === "remove-entry") {
      removeEntry(index);
      return;
    }
    if (action === "attach") {
      void attachFile(index);
      return;
    }
    const path = target.dataset.filePath;
    if (typeof path !== "string") return;
    if (action === "remove-file") {
      removeFileReference(index, path);
      return;
    }
    if (action === "reveal") {
      void revealFile(index, path);
    }
  }

  page.addEventListener("input", onInput);
  page.addEventListener("change", onChange);
  page.addEventListener("click", onClick);

  state.phase = "loading";
  page.dataset.researchInstance = String(serial);
  paint({ preserveFocus: false });
  await loadRecord();
}
