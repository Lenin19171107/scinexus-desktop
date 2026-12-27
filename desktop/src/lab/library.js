const SVG_NS = "http://www.w3.org/2000/svg";

const RECORD_TYPES = {
  "article-journal": ["期刊论文", "Journal article"],
  article: ["论文/预印本", "Article / preprint"],
  book: ["专著", "Book"],
  chapter: ["章节", "Book chapter"],
  "paper-conference": ["会议论文", "Conference paper"],
  thesis: ["学位论文", "Thesis"],
  report: ["报告", "Report"],
  webpage: ["网页", "Web page"],
  dataset: ["数据集", "Dataset"],
  manuscript: ["手稿", "Manuscript"],
  document: ["文档", "Document"],
  preprint: ["预印本", "Preprint"],
  patent: ["专利", "Patent"],
  other: ["其他", "Other"],
};

const RELATION_KINDS = {
  supports: ["支持", "Supports"],
  contradicts: ["相悖/反驳", "Contradicts"],
  "uses-data": ["使用同一数据", "Uses the same data"],
  follows: ["后续工作", "Follow-up"],
  related: ["相关", "Related"],
};

const ANNOTATION_KINDS = {
  excerpt: ["页级摘录", "Page excerpt"],
  note: ["批注/笔记", "Note"],
  variant: ["异文/对照", "Variant"],
  ocr: ["人工转录（OCR）", "Manual transcription (OCR)"],
};

const DECISION_LABELS = {
  pending: ["待筛选", "Pending"],
  include: ["纳入", "Include"],
  exclude: ["排除", "Exclude"],
  maybe: ["待定", "Maybe"],
};

function h(doc, tag, props = {}, ...children) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "attrs") {
      for (const [name, attrValue] of Object.entries(value)) {
        if (attrValue !== undefined && attrValue !== null && attrValue !== false) node.setAttribute(name, attrValue === true ? "" : String(attrValue));
      }
    } else if (key === "on") {
      for (const [event, listener] of Object.entries(value)) node.addEventListener(event, listener);
    } else if (key === "props") Object.assign(node, value);
    else if (value === true) node.setAttribute(key, "");
    else node.setAttribute(key, String(value));
  }
  const append = (child) => {
    if (child === undefined || child === null || child === false) return;
    if (Array.isArray(child)) {
      child.forEach(append);
      return;
    }
    node.append(child instanceof doc.defaultView.Node ? child : doc.createTextNode(String(child)));
  };
  children.forEach(append);
  return node;
}

function svgEl(doc, tag, attrs = {}, ...children) {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== undefined && value !== null && value !== false) node.setAttribute(key, String(value));
  }
  for (const child of children) if (child) node.append(child);
  return node;
}

function splitLines(value) {
  return String(value ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function truncate(value, length) {
  const text = String(value ?? "");
  return text.length > length ? `${text.slice(0, Math.max(1, length - 1))}…` : text;
}

export async function render(container, api) {
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  const zh = api.zh === true;
  const t = (cn, en) => (zh ? cn : en);
  let disposed = false;
  const abort = () => { disposed = true; };
  if (api.signal) api.signal.addEventListener("abort", abort, { once: true });

  const view = {
    data: null,
    loading: true,
    busy: "",
    error: "",
    notice: null,
    selectedId: typeof api.params?.id === "string" ? api.params.id : "",
    protocolId: "",
    protocolEditing: false,
    protocolDraft: null,
    resetDetailsOnLoad: false,
    refreshProtocolDefaults: false,
    preferredAttachmentId: "",
    mergeConfirm: "",
    mergePrimaryId: "",
    rightTab: "screen",
    rightTabs: { done: false },
    leftOpen: true,
    rightOpen: true,
    panel: "",
    query: "",
    filter: "all",
    decisionFilter: "all",
    manualDraft: {
      title: "", authors: "", year: "", type: "article-journal", containerTitle: "",
      DOI: "", ISBN: "", URL: "", abstract: "", tags: "",
    },
    pasteText: "",
    selectedAttachmentId: "",
    pageNumber: 1,
    page: null,
    noteDraft: { kind: "excerpt", quote: "", note: "", charStart: null, charEnd: null },
    noteBinding: null,
    relationDraft: { toId: "", kind: "supports", annotationId: "", note: "" },
    relationFocusId: "",
    screenDecision: "pending",
    screenReason: "",
    screenCode: "",
    extractDraft: {},
  };

  const root = h(doc, "div", { class: "lib-page" });
  container.replaceChildren(root);

  function msg(error) {
    if (!error) return "";
    return typeof error.message === "string" && error.message ? error.message : String(error);
  }

  function typeLabel(type) {
    const pair = RECORD_TYPES[type];
    return pair ? t(pair[0], pair[1]) : type || t("文献", "Document");
  }

  function relationLabel(kind) {
    const pair = RELATION_KINDS[kind];
    return pair ? t(pair[0], pair[1]) : kind;
  }

  function annotationLabel(kind) {
    const pair = ANNOTATION_KINDS[kind];
    return pair ? t(pair[0], pair[1]) : kind;
  }

  function decisionLabel(value) {
    const pair = DECISION_LABELS[value] || DECISION_LABELS.pending;
    return t(pair[0], pair[1]);
  }

  function formatTime(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    try {
      return new Intl.DateTimeFormat(zh ? "zh-CN" : "en", { dateStyle: "medium", timeStyle: "short" }).format(date);
    } catch {
      return date.toLocaleString();
    }
  }

  function activeRecords() {
    return (view.data?.records || []).filter((record) => !record.mergedInto);
  }

  function selectedRecord() {
    return activeRecords().find((record) => record.id === view.selectedId) || null;
  }

  function selectedProtocol() {
    return (view.data?.protocols || []).find((protocol) => protocol.id === view.protocolId) || null;
  }

  function selectedAttachment() {
    const record = selectedRecord();
    return record?.attachments.find((attachment) => attachment.id === view.selectedAttachmentId) || null;
  }

  function groupsFor(recordId) {
    return (view.data?.duplicateGroups || []).filter((group) => group.ids.includes(recordId));
  }

  function decisionFor(protocolId, recordId) {
    return (view.data?.screening || []).find((item) => item.protocolId === protocolId && item.recordId === recordId) || null;
  }

  function currentDomain() {
    const domains = view.data?.domains || [];
    return domains.find((domain) => domain.id === view.data?.domain) || domains[0] || { id: "general", fields: [] };
  }

  function domainName(id) {
    const domain = (view.data?.domains || []).find((item) => item.id === id);
    return domain ? t(domain.zh, domain.en) : id;
  }

  function protocolName(protocol) {
    return t(`协议 v${protocol.version}`, `Protocol v${protocol.version}`);
  }

  function defaultProtocolDraft(base = null) {
    if (base) {
      return {
        question: base.question || "",
        query: base.query || "",
        timeRange: base.timeRange || "",
        inclusion: (base.inclusion || []).join("\n"),
        exclusion: (base.exclusion || []).join("\n"),
        extractionFields: (base.extractionFields || []).join("\n"),
      };
    }
    return {
      question: "",
      query: "",
      timeRange: "",
      inclusion: "",
      exclusion: "",
      extractionFields: currentDomain().fields.map((field) => t(field.zh, field.en)).join("\n"),
    };
  }

  function blankNote() {
    return { kind: "excerpt", quote: "", note: "", charStart: null, charEnd: null };
  }

  function syncScreeningDraft() {
    const protocol = selectedProtocol();
    const record = selectedRecord();
    const current = protocol && record ? decisionFor(protocol.id, record.id) : null;
    view.screenDecision = current?.decision || "pending";
    view.screenReason = current?.reason || "";
    view.screenCode = current?.reasonCode || "";
  }

  function updateRelationTarget() {
    const record = selectedRecord();
    const others = activeRecords().filter((item) => item.id !== record?.id);
    if (!others.some((item) => item.id === view.relationDraft.toId)) view.relationDraft.toId = others[0]?.id || "";
    const notes = (view.data?.annotations || []).filter((item) => record && item.canonicalRecordId === record.id && item.anchorStatus === "valid");
    if (!notes.some((item) => item.id === view.relationDraft.annotationId)) view.relationDraft.annotationId = "";
  }

  function resetSelectionDetails() {
    const record = selectedRecord();
    const preferred = view.preferredAttachmentId;
    view.preferredAttachmentId = "";
    view.page = null;
    view.noteDraft = blankNote();
    view.noteBinding = null;
    view.mergeConfirm = "";
    view.mergePrimaryId = "";
    view.attachmentId = "";
    view.selectedAttachmentId = record?.attachments.find((attachment) => attachment.id === preferred)?.id
      || record?.attachments.find((attachment) => !attachment.externalOnly)?.id
      || record?.attachments[0]?.id || "";
    view.pageNumber = 1;
    view.extractDraft = {};
    view.relationFocusId = "";
    updateRelationTarget();
    syncScreeningDraft();
  }

  function applyLoaded(next, options = {}) {
    const previousId = view.selectedId;
    const previousProtocol = view.protocolId;
    view.data = next;
    view.loading = false;
    const active = activeRecords();
    let nextId = view.selectedId;
    if (!active.some((record) => record.id === nextId)) {
      const archived = next.records.find((record) => record.id === nextId);
      const canonical = archived?.mergedInto && active.some((record) => record.id === archived.mergedInto)
        ? archived.mergedInto : active[0]?.id || "";
      nextId = canonical;
    }
    let nextProtocol = view.protocolId;
    if (!next.protocols.some((protocol) => protocol.id === nextProtocol)) {
      nextProtocol = next.activeProtocolId || next.protocols.at(-1)?.id || "";
    }
    view.selectedId = nextId;
    view.protocolId = nextProtocol;
    const changed = options.resetDetails || view.resetDetailsOnLoad || nextId !== previousId || nextProtocol !== previousProtocol;
    view.resetDetailsOnLoad = false;
    if (options.initial || changed) resetSelectionDetails();
    else updateRelationTarget();
    if (options.initial || view.refreshProtocolDefaults) {
      if (!view.protocolEditing) view.protocolDraft = defaultProtocolDraft(null);
      view.refreshProtocolDefaults = false;
    }
  }

  async function reloadData() {
    const next = await api.call("library.get", {});
    if (disposed || api.signal?.aborted) return;
    applyLoaded(next, {});
  }

  function announce(message) {
    const live = root.querySelector(".lib-live");
    if (live) live.textContent = message || "";
  }

  function markBusy(label) {
    root.setAttribute("aria-busy", "true");
    root.dataset.busy = "true";
    for (const node of root.querySelectorAll("button, select, input, textarea")) node.disabled = true;
    announce(label ? `${label}…` : "");
  }

  async function run(label, action, payload, applyResult) {
    if (view.busy) return;
    view.busy = label;
    view.error = "";
    view.notice = null;
    markBusy(label);
    try {
      const result = await api.call(action, { ...(payload || {}), revision: view.data?.revision });
      if (disposed || api.signal?.aborted) return;
      if (result?.cancelled) {
        view.notice = { tone: "muted", text: t("已取消，没有更改。", "Cancelled; nothing was changed.") };
        return;
      }
      if (result?.ok === false) {
        view.notice = { tone: "warn", text: result.message || t("操作未完成。", "The action did not complete.") };
        return;
      }
      const keepCustomNotice = applyResult ? applyResult(result) === false : false;
      if (!keepCustomNotice && result?.message) view.notice = { tone: "info", text: result.message };
      await reloadData();
    } catch (error) {
      if (!disposed && !api.signal?.aborted) view.error = msg(error);
    } finally {
      view.busy = "";
      if (!disposed && !api.signal?.aborted && root.isConnected) {
        paint({ preserveScroll: true });
        announce(view.error || view.notice?.text || "");
      }
    }
  }

  function button(label, onClick, options = {}) {
    return h(doc, "button", {
      type: "button",
      class: `lib-btn${options.primary ? " primary" : ""}${options.danger ? " danger" : ""}${options.ghost ? " lib-btn--ghost" : ""}${options.small ? " lib-btn--small" : ""}${options.extra ? ` ${options.extra}` : ""}`,
      text: label,
      attrs: {
        "aria-pressed": options.pressed === undefined ? undefined : String(options.pressed),
        "aria-expanded": options.expanded === undefined ? undefined : String(options.expanded),
        title: options.title,
        "aria-label": options.ariaLabel,
      },
      on: { click: onClick },
    });
  }

  function badge(tone, label) {
    return h(doc, "span", { class: `lib-badge lib-badge--${tone}`, text: label });
  }

  function selectBox(options, value, onChange, ariaLabel) {
    const node = h(doc, "select", { class: "lib-select", attrs: { "aria-label": ariaLabel || "" }, on: { change: onChange } });
    for (const option of options) {
      node.append(h(doc, "option", { text: option.label, attrs: { value: option.value } }));
    }
    node.value = value;
    if (node.value !== value) node.value = options[0]?.value ?? "";
    return node;
  }

  function textInput(value, onInput, options = {}) {
    const node = h(doc, "input", {
      class: "lib-input",
      type: options.type || "text",
      attrs: {
        placeholder: options.placeholder,
        "aria-label": options.label,
        autocomplete: "off",
        min: options.min,
        max: options.max,
        step: options.step,
        list: options.list,
        inputmode: options.inputmode,
      },
      on: onInput ? { input: onInput } : {},
    });
    node.value = value ?? "";
    return node;
  }

  function textArea(value, onInput, options = {}) {
    const node = h(doc, "textarea", {
      class: `lib-input lib-textarea${options.mono ? " lib-mono" : ""}`,
      attrs: {
        rows: options.rows || 3,
        placeholder: options.placeholder,
        "aria-label": options.label,
        autocomplete: "off",
        spellcheck: options.spellcheck === false ? "false" : undefined,
      },
      on: onInput ? { input: onInput } : {},
    });
    node.value = value ?? "";
    return node;
  }

  function field(label, control, hint) {
    return h(doc, "label", { class: "lib-field" },
      h(doc, "span", { class: "lib-label", text: label }),
      control,
      hint ? h(doc, "small", { class: "lib-hint", text: hint }) : null,
    );
  }

  function emptyState(title, body, action) {
    return h(doc, "div", { class: "lib-empty" },
      h(doc, "h3", { text: title }),
      h(doc, "p", { class: "lib-muted", text: body }),
      action || null,
    );
  }

  function recordHasFullText(record) {
    return record.attachments.some((attachment) => !attachment.externalOnly && attachment.coverage === "full-text" && !attachment.readFailed && !attachment.drift && !attachment.missing);
  }

  function recordIsMetadataOnly(record) {
    return !record.attachments.some((attachment) => !attachment.externalOnly);
  }

  function recordNeedsAction(record) {
    return record.attachments.some((attachment) => !attachment.externalOnly && (attachment.readFailed || attachment.missing || attachment.drift || attachment.ocrPages?.length > 0));
  }

  function recordStatusBadges(record) {
    if (!record.attachments.length) return [badge("muted", t("仅题录", "Metadata only"))];
    if (recordIsMetadataOnly(record)) return [badge("muted", t("题录 · Zotero 附件引用未读", "Metadata · Zotero reference unread"))];
    const result = [];
    if (recordHasFullText(record)) result.push(badge("ok", t("有全文", "Full text")));
    else if (recordNeedsAction(record) && record.attachments.some((attachment) => attachment.readFailed || attachment.missing || attachment.drift)) result.push(badge("bad", t("附件需处理", "Attachment needs attention")));
    else if (record.attachments.some((attachment) => attachment.coveredPages?.length)) result.push(badge("warn", t("部分页文本", "Partial page text")));
    else result.push(badge("muted", t("附件已连接 · 未提取", "Linked · not extracted")));
    if (record.attachments.some((attachment) => attachment.ocrPages?.length)) result.push(badge("warn", t("OCR 缺口", "OCR gap")));
    return result;
  }

  function attachmentStatus(attachment) {
    if (attachment.externalOnly) return { tone: "muted", label: t("Zotero 引用 · 未读原件", "Zotero reference · original unread") };
    if (attachment.missing) return { tone: "bad", label: t("文件缺失", "File missing") };
    if (attachment.drift) return { tone: "warn", label: t("内容已变化 · 待确认", "File changed · review needed") };
    if (attachment.readFailed) return { tone: "bad", label: attachment.readErrorCode === "not-pdf" ? t("非有效 PDF / 已损坏", "Not a valid PDF / damaged") : t("读取失败 · 未缓存为无证据", "Read failed · not cached as empty") };
    if (attachment.coverage === "full-text") return { tone: "ok", label: t("全文（全部页文本）", "Full text (all pages)") };
    if (attachment.pages && attachment.ocrPages?.length && !attachment.coveredPages?.length) return { tone: "warn", label: t("扫描/无文本层 · OCR 缺口", "Scanned / no text layer · OCR gap") };
    if (attachment.pages && attachment.coveredPages?.length) return { tone: attachment.ocrPages?.length ? "warn" : "info", label: attachment.ocrPages?.length ? t("部分全文 · 有 OCR 缺口", "Partial full text · OCR gap") : t("部分页已读取", "Some pages read") };
    if (attachment.pages) return { tone: "muted", label: t("已检查 · 暂无提取文本", "Checked · no extracted text") };
    return { tone: "muted", label: t("已连接 · 尚未提取", "Linked · not extracted yet") };
  }

  function matchesFilter(record, filter) {
    if (filter === "full") return recordHasFullText(record);
    if (filter === "metadata") return recordIsMetadataOnly(record);
    if (filter === "needs") return recordNeedsAction(record);
    if (filter === "duplicates") return groupsFor(record.id).length > 0;
    return true;
  }

  function filteredRecords() {
    const query = view.query.trim().toLowerCase();
    return activeRecords().filter((record) => {
      if (!matchesFilter(record, view.filter)) return false;
      if (view.decisionFilter !== "all" && view.protocolId) {
        const decision = decisionFor(view.protocolId, record.id)?.decision || "pending";
        if (decision !== view.decisionFilter) return false;
      }
      if (!query) return true;
      const haystack = [
        record.title, record.containerTitle, record.DOI, record.ISBN, record.PMID, record.year,
        record.abstract, ...(record.tags || []), ...(record.authors || []).flatMap((author) => [author.family, author.given, author.literal]),
      ].join(" ").toLowerCase();
      return haystack.includes(query);
    });
  }

  function selectRecordState(id) {
    if (!activeRecords().some((record) => record.id === id)) return;
    view.selectedId = id;
    resetSelectionDetails();
  }

  function onSearchOrFilterChange() {
    const visible = filteredRecords();
    if (visible.length && !visible.some((record) => record.id === view.selectedId)) {
      selectRecordState(visible[0].id);
    }
    refreshMainOnly();
    refreshRightOnly();
  }

  function buildToolbar() {
    const importCsl = button(t("导入 CSL JSON…", "Import CSL JSON…"), () => {
      void run(t("导入 CSL JSON", "Importing CSL JSON"), "library.importCSL", { pick: true }, (result) => {
        if (result.addedIds?.[0]) {
          view.selectedId = result.addedIds[0];
          view.resetDetailsOnLoad = true;
          view.rightTab = "screen";
        }
        view.panel = "";
        if (result.ok !== false) {
          view.notice = { tone: "info", text: result.message };
          return false;
        }
      });
    }, { primary: true });
    const importZotero = button(t("读取本机 Zotero（只读）", "Read local Zotero (read-only)"), () => {
      void run(t("读取本机 Zotero", "Reading local Zotero"), "library.importZotero", {}, (result) => {
        if (result.ok === false) {
          view.notice = { tone: "warn", text: result.message };
          return false;
        }
        if (result.addedIds?.[0]) {
          view.selectedId = result.addedIds[0];
          view.resetDetailsOnLoad = true;
          view.rightTab = "screen";
        }
        view.notice = { tone: result.attachmentReferences ? "warn" : "info", text: result.message };
        return false;
      });
    }, { title: t("仅在手动点击后访问 127.0.0.1:23119，不写 Zotero 原库", "Contacts only 127.0.0.1:23119 after your click; never writes to Zotero") });
    const manual = button(t("手工题录…", "Manual item…"), () => {
      view.panel = view.panel === "manual" ? "" : "manual";
      paint({ preserveScroll: true });
    }, { pressed: view.panel === "manual", expanded: view.panel === "manual" });
    const paste = button(t("粘贴 CSL JSON…", "Paste CSL JSON…"), () => {
      view.panel = view.panel === "paste" ? "" : "paste";
      paint({ preserveScroll: true });
    }, { pressed: view.panel === "paste", expanded: view.panel === "paste" });
    const refresh = button(t("刷新", "Refresh"), () => { void refreshQuiet(); }, { ghost: true });
    return h(doc, "div", { class: "lib-toolbar" },
      h(doc, "div", { class: "lib-toolbar__actions" }, importCsl, importZotero, manual, paste, refresh),
      h(doc, "div", { class: "lib-toolbar__views" },
        button(view.leftOpen ? t("收起馆藏栏", "Hide library sidebar") : t("显示馆藏栏", "Show library sidebar"), () => {
          view.leftOpen = !view.leftOpen;
          paint({ preserveScroll: true });
        }, { ghost: true, small: true, expanded: view.leftOpen, title: t("按需收起馆藏与筛选", "Fold collections and filters when you need reading width") }),
        button(view.rightOpen ? t("收起摘录栏", "Hide notes sidebar") : t("显示摘录栏", "Show notes sidebar"), () => {
          view.rightOpen = !view.rightOpen;
          paint({ preserveScroll: true });
        }, { ghost: true, small: true, expanded: view.rightOpen, title: t("按需收起筛选与摘录", "Fold screening and annotations when reading") }),
      ),
    );
  }

  function buildImportPanel() {
    if (view.panel === "paste") {
      const area = textArea(view.pasteText, (event) => { view.pasteText = event.target.value; }, {
        rows: 8, mono: true, spellcheck: false,
        label: t("粘贴 CSL JSON", "Paste CSL JSON"),
        placeholder: t('[\n  {"type":"article-journal","title":"示例题名","DOI":"10.1000/example"}\n]', '[{"type":"article-journal","title":"Example title","DOI":"10.1000/example"}]'),
      });
      const form = h(doc, "form", {
        class: "lib-import-form",
        on: {
          submit: (event) => {
            event.preventDefault();
            void run(t("导入 CSL JSON", "Importing CSL JSON"), "library.importCSL", { text: view.pasteText }, (result) => {
              view.pasteText = "";
              view.panel = "";
              if (result.addedIds?.[0]) {
                view.selectedId = result.addedIds[0];
                view.resetDetailsOnLoad = true;
              }
              view.notice = { tone: "info", text: result.message };
              return false;
            });
          },
        },
      }, field(t("CSL JSON 条目数组", "CSL JSON item array"), area, t("只读解析，不会上传或改写来源；单次最多 5000 条、8 MB。", "Parsed locally; nothing is uploaded or rewritten. Up to 5000 items and 8 MB per import.")),
        h(doc, "div", { class: "lib-form-actions" },
          h(doc, "button", { class: "lib-btn primary", type: "submit", text: t("导入题录", "Import metadata") }),
          button(t("取消", "Cancel"), () => { view.panel = ""; paint({ preserveScroll: true }); }, { ghost: true }),
        ));
      return h(doc, "section", { class: "lib-import-panel" }, h(doc, "h3", { text: t("粘贴 CSL JSON 题录", "Paste CSL JSON metadata") }), form);
    }
    if (view.panel === "manual") {
      const draft = view.manualDraft;
      const bind = (key) => (event) => { draft[key] = event.target.value; };
      const typeSelect = selectBox(Object.entries(RECORD_TYPES).map(([value, pair]) => ({ value, label: t(pair[0], pair[1]) })), draft.type, (event) => { draft.type = event.target.value; }, t("文献类型", "Item type"));
      const form = h(doc, "form", {
        class: "lib-import-form lib-manual-form",
        on: {
          submit: (event) => {
            event.preventDefault();
            void run(t("添加手工题录", "Adding manual item"), "library.addManual", { ...draft }, (result) => {
              view.manualDraft = { title: "", authors: "", year: "", type: "article-journal", containerTitle: "", DOI: "", ISBN: "", URL: "", abstract: "", tags: "" };
              view.panel = "";
              view.selectedId = result.id;
              view.resetDetailsOnLoad = true;
              view.notice = { tone: "info", text: result.message };
              return false;
            });
          },
        },
      },
      h(doc, "div", { class: "lib-form-grid" },
        field(t("题名 *", "Title *"), textInput(draft.title, bind("title"), { placeholder: t("手工录入题名", "Enter the title") })),
        field(t("作者（分号分隔）", "Authors (semicolon separated)"), textInput(draft.authors, bind("authors"), { placeholder: t("例如：张三；李四", "e.g. Zhang San; Li Si") })),
        field(t("年份", "Year"), textInput(draft.year, bind("year"), { type: "text", inputmode: "numeric", placeholder: "2026" })),
        field(t("类型", "Type"), typeSelect),
        field(t("期刊/会议/出处", "Journal / proceedings / source"), textInput(draft.containerTitle, bind("containerTitle"))),
        field("DOI", textInput(draft.DOI, bind("DOI"), { placeholder: "10.1000/…" })),
        field("ISBN", textInput(draft.ISBN, bind("ISBN"))),
        field("URL", textInput(draft.URL, bind("URL"))),
        field(t("关键词（逗号分隔）", "Tags (comma separated)"), textInput(draft.tags, bind("tags"))),
      ),
      field(t("摘要（可选；不会当作全文）", "Abstract (optional; never treated as full text)"), textArea(draft.abstract, bind("abstract"), { rows: 3 })),
      h(doc, "div", { class: "lib-form-actions" },
        h(doc, "button", { class: "lib-btn primary", type: "submit", text: t("添加题录", "Add metadata item") }),
        button(t("取消", "Cancel"), () => { view.panel = ""; paint({ preserveScroll: true }); }, { ghost: true }),
      ));
      return h(doc, "section", { class: "lib-import-panel" }, h(doc, "h3", { text: t("手工添加文献题录", "Add a metadata item manually") }), form);
    }
    return null;
  }

  function buildLeft() {
    const records = activeRecords();
    const filters = [
      ["all", t("全部馆藏", "All records")],
      ["full", t("有全文", "Full text")],
      ["metadata", t("仅题录/仅引用", "Metadata only")],
      ["needs", t("附件或 OCR 待处理", "Attachment / OCR issues")],
      ["duplicates", t("重复候选", "Duplicate candidates")],
    ];
    const filterList = h(doc, "div", { class: "lib-collections", attrs: { role: "group", "aria-label": t("馆藏集合", "Library collections") } });
    for (const [value, label] of filters) {
      const count = records.filter((record) => matchesFilter(record, value)).length;
      filterList.append(h(doc, "button", {
        type: "button",
        class: "lib-collection-btn",
        attrs: { "aria-pressed": String(view.filter === value) },
        on: {
          click: () => {
            view.filter = value;
            const visible = filteredRecords();
            if (visible.length && !visible.some((record) => record.id === view.selectedId)) selectRecordState(visible[0].id);
            paint({ preserveScroll: true });
          },
        },
      }, h(doc, "span", { text: label }), h(doc, "span", { class: "lib-count", text: String(count) })));
    }
    const search = textInput(view.query, (event) => {
      view.query = event.target.value;
      onSearchOrFilterChange();
    }, { type: "search", label: t("搜索题名、作者、DOI 或标签", "Search title, author, DOI, or tag"), placeholder: t("搜索题名、作者、DOI…", "Search title, author, DOI…") });
    const decisions = [{ value: "all", label: t("全部筛选状态", "All screening states") }, ...Object.entries(DECISION_LABELS).map(([value, pair]) => ({ value, label: t(pair[0], pair[1]) }))];
    const decisionSelect = selectBox(decisions, view.decisionFilter, (event) => {
      view.decisionFilter = event.target.value;
      onSearchOrFilterChange();
    }, t("按协议筛选状态过滤", "Filter by protocol decision"));
    decisionSelect.disabled = !selectedProtocol();
    const clear = button(t("清除条件", "Clear filters"), () => {
      view.query = "";
      view.filter = "all";
      view.decisionFilter = "all";
      paint({ preserveScroll: true });
    }, { ghost: true, small: true });
    return h(doc, "aside", { class: "lib-left", attrs: { "aria-label": t("馆藏与筛选", "Library and filters") } },
      h(doc, "div", { class: "lib-left-head" },
        h(doc, "h3", { text: t("馆藏与筛选", "Library & filters") }),
        h(doc, "p", { class: "lib-muted lib-small-text", text: t("只读导入来源；本页只写当前项目的私有文献库。", "Sources are read-only; this page writes only to the project’s private library.") }),
      ),
      filterList,
      h(doc, "div", { class: "lib-filter-group" },
        field(t("查找", "Find"), search),
        field(t("QCA / 筛选状态", "Screening decision"), decisionSelect),
        clear,
      ),
      h(doc, "div", { class: "lib-left-foot" },
        h(doc, "p", { class: "lib-hint", text: t("没有 Zotero 也可使用 CSL JSON、手工题录和项目内 PDF。", "No Zotero needed: CSL JSON, manual metadata, and project PDFs work locally.") }),
      ),
    );
  }

  function buildRecordList() {
    const visible = filteredRecords();
    const all = activeRecords();
    if (!all.length) {
      return emptyState(
        t("文献库还是空的", "Your library is empty"),
        t("从项目内 CSL JSON、手工题录或经你手动开启的本机 Zotero 只读接口导入题录。PDF 在水印摘要后单独关联。", "Import metadata from project CSL JSON, a manual item, or the local Zotero read-only API you explicitly invoke. PDFs are linked separately after metadata import."),
        h(doc, "div", { class: "lib-form-actions" },
          button(t("导入 CSL JSON…", "Import CSL JSON…"), () => { view.panel = "paste"; paint({ preserveScroll: true }); }, { primary: true }),
          button(t("手工题录…", "Manual item…"), () => { view.panel = "manual"; paint({ preserveScroll: true }); }),
        ),
      );
    }
    if (!visible.length) {
      return emptyState(
        t("没有符合当前条件的文献", "No records match these filters"),
        t("清除搜索或筛选条件后再看；原记录没有被删除。", "Clear the search or filters to see them again; no records were deleted."),
        button(t("清除条件", "Clear filters"), () => {
          view.query = "";
          view.filter = "all";
          view.decisionFilter = "all";
          paint({ preserveScroll: true });
        }),
      );
    }
    const list = h(doc, "div", { class: "lib-records", attrs: { "aria-label": t("文献列表", "Library records") } });
    const limited = visible.slice(0, 120);
    for (const record of limited) {
      const group = groupsFor(record.id)[0];
      const decision = view.protocolId ? decisionFor(view.protocolId, record.id)?.decision : "";
      const selected = record.id === view.selectedId;
      const authors = record.authors?.[0] ? truncate(record.authors[0].literal || [record.authors[0].given, record.authors[0].family].filter(Boolean).join(" "), 40) : t("作者未填", "No author");
      const row = h(doc, "button", {
        type: "button",
        class: "lib-record",
        attrs: { "aria-current": selected ? "true" : undefined, "aria-label": `${record.title}, ${authors}${record.year ? `, ${record.year}` : ""}` },
        on: { click: () => { selectRecordState(record.id); paint({ preserveScroll: false }); } },
      },
      h(doc, "span", { class: "lib-record-main" },
        h(doc, "strong", { class: "lib-record-title", text: record.title || t("（无题名）", "(Untitled)") }),
        h(doc, "small", { class: "lib-record-sub", text: [authors, record.year, record.containerTitle].filter(Boolean).join(" · ") }),
      ),
      h(doc, "span", { class: "lib-record-badges" },
        ...recordStatusBadges(record),
        group ? badge(group.kind === "exact" ? "info" : "warn", t("待去重", "Duplicate review")) : null,
        decision && decision !== "pending" ? badge(decision === "include" ? "ok" : decision === "exclude" ? "bad" : "warn", decisionLabel(decision)) : null,
      ));
      list.append(row);
    }
    return h(doc, "div", { class: "lib-list-block" },
      h(doc, "div", { class: "lib-list-summary" },
        h(doc, "span", { text: t(`显示 ${limited.length} / 匹配 ${visible.length} 条（馆藏 ${all.length} 条）`, `Showing ${limited.length} of ${visible.length} matches (${all.length} in library)`) }),
      ),
      list,
      visible.length > limited.length ? h(doc, "p", { class: "lib-hint", text: t("列表最多渲染 120 条，请用搜索或筛选缩小范围。", "The list renders at most 120 rows; narrow it with search or filters.") }) : null,
    );
  }

  function buildDuplicateBlock(record, group) {
    const conflict = group.kind !== "exact";
    const peers = group.records.filter((item) => item.id !== record.id);
    const confirming = view.mergeConfirm === group.id && view.mergePrimaryId === record.id;
    const body = h(doc, "div", { class: `lib-duplicate ${conflict ? "lib-duplicate--warn" : "lib-duplicate--info"}` },
      h(doc, "div", { class: "lib-section-title" },
        h(doc, "h3", { text: t("去重候选", "Duplicate review") }),
        badge(conflict ? "warn" : "info", t(group.reasonZh, group.reasonEn)),
      ),
      h(doc, "ul", { class: "lib-peer-list" },
        ...peers.map((peer) => h(doc, "li", {},
          h(doc, "span", { text: truncate(peer.title, 120) }),
          h(doc, "small", { class: "lib-muted", text: [peer.year, peer.DOI ? `DOI ${peer.DOI}` : t("无 DOI", "No DOI")].filter(Boolean).join(" · ") }),
        )),
      ),
    );
    if (confirming) {
      body.append(
        h(doc, "p", { class: "lib-warning-text", text: conflict
          ? t("此组含不同 DOI/ISBN 或仅为相近候选。确认后会合并到当前主记录：主记录保留，其他标识符与原记录仍可核查；不会写 Zotero 或改动 PDF。", "This group has differing DOIs/ISBNs or is only a similar candidate. Confirming merges into this primary record: the main record stays, while alternate identifiers and archived records remain auditable. Zotero and PDFs are untouched.")
          : t("将把这一组同文献的题录、来源和附件汇总到当前主记录；原记录仍保留在内置去重历史中，可追溯。", "This merges the group’s sources and attachments into the current primary record; original records stay archived in the built-in audit trail.") }),
        h(doc, "div", { class: "lib-form-actions" },
          button(t("确认合并", "Confirm merge"), () => {
            void run(t("合并重复文献", "Merging duplicate records"), "library.merge", {
              ids: group.ids, primaryId: record.id, confirmConflict: conflict,
            }, (result) => {
              view.selectedId = result.primaryId;
              view.mergeConfirm = "";
              view.resetDetailsOnLoad = true;
              view.notice = { tone: conflict ? "warn" : "info", text: result.message };
              return false;
            });
          }, { primary: true }),
          button(t("取消", "Cancel"), () => { view.mergeConfirm = ""; paint({ preserveScroll: true }); }, { ghost: true }),
        ),
      );
    } else {
      body.append(h(doc, "div", { class: "lib-form-actions" },
        button(t("合并重复…", "Merge duplicates…"), () => {
          view.mergeConfirm = group.id;
          view.mergePrimaryId = record.id;
          paint({ preserveScroll: true });
        }),
        button(t("不是重复", "Not duplicates"), () => {
          void run(t("标记不是重复", "Marking as not duplicates"), "library.dismissDuplicate", { ids: group.ids });
        }, { ghost: true, small: true }),
      ));
    }
    return body;
  }

  function buildMetadataDetails(record) {
    const rows = [];
    const add = (label, value) => { if (value) rows.push(h(doc, "div", { class: "lib-meta-row" }, h(doc, "dt", { text: label }), h(doc, "dd", { text: value }))); };
    add(t("类型", "Type"), typeLabel(record.type));
    add("DOI", record.DOI);
    add("ISBN", record.ISBN);
    add("PMID", record.PMID);
    add(t("出版方", "Publisher"), record.publisher);
    add(t("卷/期/页", "Volume / issue / pages"), [record.volume, record.issue, record.pages].filter(Boolean).join(" · "));
    add("URL", record.URL);
    add(t("关键词", "Tags"), (record.tags || []).join(", "));
    const sources = record.sources.map((source) => {
      const kind = source.kind === "zotero-local" ? "Zotero local" : source.kind === "manual" ? t("手工题录", "Manual") : "CSL JSON";
      return [kind, source.sourceId ? `#${source.sourceId}` : "", source.label, formatTime(source.importedAt)].filter(Boolean).join(" · ");
    });
    if (sources.length) add(t("来源记录", "Source records"), sources.join(" | "));
    return h(doc, "details", { class: "lib-meta" },
      h(doc, "summary", { text: t("题录与摘要（作者摘要不是全文）", "Metadata and abstract (an abstract is not full text)") }),
      rows.length ? h(doc, "dl", { class: "lib-meta-list" }, ...rows) : h(doc, "p", { class: "lib-muted", text: t("没有更多题录字段。", "No further metadata fields.") }),
      record.abstract ? h(doc, "section", { class: "lib-abstract" }, h(doc, "h4", { text: t("作者摘要 / 插录摘要 · 非全文证据", "Author/imported abstract · not full-text evidence") }), h(doc, "p", { text: record.abstract })) : null,
      record.note ? h(doc, "section", { class: "lib-abstract" }, h(doc, "h4", { text: t("导入备注", "Imported note") }), h(doc, "p", { text: record.note })) : null,
    );
  }

  async function reloadForPage() {
    const next = await api.call("library.get", {});
    if (disposed || api.signal?.aborted) return;
    applyLoaded(next, {});
  }

  async function readPageFor(attachment, refresh = false) {
    if (view.busy) return;
    const record = selectedRecord();
    if (!record || !attachment) return;
    const pageNumber = Number(view.pageNumber);
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1) {
      view.error = t("请输入大于 0 的整数页码。", "Enter a whole page number greater than 0.");
      paint({ preserveScroll: true });
      return;
    }
    const label = t("正在读取页文本", "Reading page text");
    view.busy = label;
    view.error = "";
    view.notice = null;
    view.noteBinding = null;
    markBusy(label);
    try {
      const result = await api.call("library.readPage", {
        revision: view.data.revision, recordId: record.id, attachmentId: attachment.id, pageNumber, refresh,
      });
      if (disposed || api.signal?.aborted) return;
      view.page = { ...result, recordId: record.id, attachmentId: attachment.id };
      view.selectedAttachmentId = attachment.id;
      if (result.status === "unavailable") {
        view.error = result.message || t("此页暂不可读取。", "This page is currently unavailable.");
      } else if (result.status === "ocr-needed") {
        view.notice = { tone: "warn", text: t("这一页没有可提取的嵌入文本，可能是扫描件。已标为 OCR 缺口，未把它当作“无证据”；可在右侧保存人工转录。", "This page has no extractable embedded text and may be scanned. It is marked as an OCR gap, not “no evidence”; you can save a manual transcription on the right.") };
      }
      await reloadForPage();
    } catch (error) {
      if (!disposed && !api.signal?.aborted) view.error = msg(error);
    } finally {
      view.busy = "";
      if (!disposed && !api.signal?.aborted && root.isConnected) {
        paint({ preserveScroll: true });
        announce(view.error || view.notice?.text || t("页面文本已读取。", "Page text loaded."));
      }
    }
  }

  async function readFullTextFor(attachment) {
    if (view.busy) return;
    const record = selectedRecord();
    if (!record || !attachment) return;
    const label = t("正在逐页读取全文", "Reading full text page by page");
    view.busy = label;
    view.error = "";
    view.notice = null;
    markBusy(label);
    try {
      const result = await api.call("library.readFullText", { revision: view.data.revision, recordId: record.id, attachmentId: attachment.id });
      if (disposed || api.signal?.aborted) return;
      if (result.status === "unavailable") {
        view.error = result.message || t("正文读取失败，失败页未缓存。", "Full-text reading failed; failed pages were not cached.");
      } else if (result.message) {
        view.notice = { tone: result.status === "ocr-needed" || result.status === "partial" || result.truncated ? "warn" : "info", text: result.message };
      }
      await reloadForPage();
    } catch (error) {
      if (!disposed && !api.signal?.aborted) view.error = msg(error);
    } finally {
      view.busy = "";
      if (!disposed && !api.signal?.aborted && root.isConnected) {
        paint({ preserveScroll: true });
        announce(view.error || view.notice?.text || t("全文读取完成。", "Full-text reading complete."));
      }
    }
  }

  function buildReader(record, attachment) {
    if (!attachment) return null;
    const status = attachmentStatus(attachment);
    const wrap = h(doc, "section", { class: "lib-reader", attrs: { "aria-label": t("页面文本", "Page text") } });
    wrap.append(h(doc, "div", { class: "lib-section-title" },
      h(doc, "h3", { text: t("页面文本（非版式预览）", "Page text (not a layout preview)") }),
      badge(status.tone, status.label),
    ));
    if (attachment.externalOnly) {
      wrap.append(h(doc, "p", { class: "lib-muted", text: t("这是 Zotero 附件引用，只读取到条目引用，未读原库文件。点击上方“关联项目 PDF…”显式选择本项目内的 PDF 后，才能读取文本和建立页级锚点。", "This is a Zotero attachment reference; only the reference was read, not the original library file. Use “Link project PDF…” above to explicitly choose a PDF in this project before reading text or anchoring pages.") }));
      return wrap;
    }
    const attOptions = record.attachments.map((item) => ({ value: item.id, label: `${item.name}${item.externalOnly ? t("（仅引用）", " (reference only)") : ""}` }));
    const attSelect = selectBox(attOptions, attachment.id, (event) => {
      view.selectedAttachmentId = event.target.value;
      view.page = null;
      view.noteBinding = null;
      view.noteDraft = blankNote();
      view.pageNumber = 1;
      paint({ preserveScroll: true });
    }, t("选择附件", "Choose attachment"));
    const pageInput = textInput(String(view.pageNumber || ""), (event) => { view.pageNumber = Number(event.target.value); }, {
      type: "number", min: 1, max: attachment.pages || undefined, label: t("页码", "Page number"), placeholder: t("页码", "Page"),
    });
    pageInput.value = String(view.pageNumber || "");
    const actions = h(doc, "div", { class: "lib-reader-controls" },
      (record.attachments.length > 1 ? field(t("附件", "Attachment"), attSelect) : null),
      h(doc, "div", { class: "lib-reader-nav" },
        field(t("页码", "Page"), pageInput),
        button(t("读取本页", "Read page"), () => { void readPageFor(attachment, false); }, { primary: true }),
        button(t("重新提取", "Re-extract"), () => { void readPageFor(attachment, true); }, { ghost: true, small: true, title: t("忽略本页缓存，重读当前文件", "Ignore the cached page and re-read the current file") }),
        button(t("读取全文", "Read full text"), () => { void readFullTextFor(attachment); }, { title: t("由用户点击后逐页读取嵌入文本；不调用模型", "Reads embedded text page by page only after your click; never calls a model") }),
      ),
    );
    wrap.append(actions);
    if (attachment.versions?.length) {
      wrap.append(h(doc, "p", { class: "lib-hint", text: t(`此附件已重新关联 ${attachment.versions.length} 次；旧版本页锚不自动迁移。`, `This attachment has been relinked ${attachment.versions.length} time(s); old page anchors are not migrated automatically.`) }));
    }
    const page = view.page && view.page.attachmentId === attachment.id ? view.page : null;
    if (!page) {
      wrap.append(h(doc, "p", { class: "lib-muted lib-small-text", text: t("点击“读取本页”查看嵌入文本，或“读取全文”逐页检查。提取失败不会显示为无证据，也不会缓存失败结果。", "Choose “Read page” for embedded text, or “Read full text” to inspect every page. A failed extraction is never shown as empty evidence or cached as such.") }));
      return wrap;
    }
    const pageBadge = page.status === "ok"
      ? badge("ok", t(`嵌入文本 · 第 ${page.pageNumber}/${page.pages} 页`, `Embedded text · page ${page.pageNumber}/${page.pages}`))
      : page.status === "ocr-needed"
        ? badge("warn", t(`无可提取文本 · 第 ${page.pageNumber}/${page.pages} 页`, `No extractable text · page ${page.pageNumber}/${page.pages}`))
        : badge("bad", t("本页不可读取", "Page unavailable"));
    wrap.append(h(doc, "div", { class: "lib-page-meta" }, pageBadge));
    if (page.status === "ok") {
      const pre = h(doc, "pre", { class: "lib-page-text", tabindex: "0", attrs: { "aria-label": t(`第 ${page.pageNumber} 页嵌入文本，可选择原文建立锚点`, `Embedded text of page ${page.pageNumber}; select text to anchor an excerpt`) }, text: page.text });
      wrap.append(
        pre,
        h(doc, "div", { class: "lib-form-actions" },
          button(t("摘录所选文字", "Excerpt selected text"), () => {
            const selection = win.getSelection?.();
            if (!selection || !selection.rangeCount) {
              view.notice = { tone: "info", text: t("请先在页文本中选择一段原文，再点击摘录。", "Select a passage in the page text first, then choose Excerpt.") };
              paint({ preserveScroll: true });
              return;
            }
            const range = selection.getRangeAt(0);
            if (range.collapsed || !pre.contains(range.startContainer) || !pre.contains(range.endContainer)) {
              view.notice = { tone: "info", text: t("所选内容不在当前页文本中，或还没有选择文字。", "The selection is empty or outside the current page text.") };
              paint({ preserveScroll: true });
              return;
            }
            const prefix = doc.createRange();
            prefix.selectNodeContents(pre);
            prefix.setEnd(range.startContainer, range.startOffset);
            const start = prefix.toString().length;
            const quote = range.toString();
            if (!quote.trim()) return;
            view.noteBinding = { attachmentId: attachment.id, attachmentName: attachment.name, pageNumber: page.pageNumber, digest: page.digest };
            view.noteDraft = { kind: "excerpt", quote, note: "", charStart: start, charEnd: start + quote.length };
            view.rightTab = "notes";
            paint({ preserveScroll: true });
            queueMicrotask(() => {
              const noteInput = root.querySelector(".lib-note-note");
              noteInput?.focus?.({ preventScroll: true });
            });
          }),
          h(doc, "span", { class: "lib-hint", text: t("只保存你选中的摘录与说明；不会自动上传或发送。", "Only your selected excerpt and note are stored; nothing is uploaded or sent.") }),
        ),
      );
    } else if (page.status === "ocr-needed") {
      wrap.append(
        h(doc, "div", { class: "lib-ocr-gap" },
          h(doc, "p", { text: t("未提取到这一页的嵌入文本。可能是扫描页或空页；原文页仍可人工阅读。OCR 识别尚未运行，人工转录会作为单独类型的页级锚点保存，不改写“嵌入文本”。", "No embedded text was extracted from this page. It may be a scanned or empty page; the original page can still be read manually. OCR has not run, and manual transcription is stored as a separate page-anchor kind without rewriting embedded text.") }),
          button(t("为本页录入人工转录", "Add manual transcription for this page"), () => {
            view.noteBinding = { attachmentId: attachment.id, attachmentName: attachment.name, pageNumber: page.pageNumber, digest: page.digest };
            view.noteDraft = { kind: "ocr", quote: "", note: "", charStart: null, charEnd: null };
            view.rightTab = "notes";
            paint({ preserveScroll: true });
          }, { primary: true }),
        ),
      );
    } else {
      wrap.append(h(doc, "p", { class: "lib-alert lib-alert--bad", attrs: { role: "alert" }, text: page.message || t("本页读取失败，未缓存为无证据。", "This page could not be read and was not cached as empty evidence.") }));
    }
    return wrap;
  }

  function buildMain() {
    const record = selectedRecord();
    const main = h(doc, "main", { class: "lib-main", attrs: { "aria-label": t("文献与正文", "Library and reading") } });
    if (!view.data || view.loading) {
      main.append(h(doc, "p", { class: "lib-muted", text: t("正在读取项目文献库…", "Loading project library…") }));
      return main;
    }
    if (!activeRecords().length && !view.query) {
      main.append(buildRecordList());
      return main;
    }
    main.append(buildRecordList());
    if (!record) return main;
    const group = groupsFor(record.id)[0];
    const article = h(doc, "article", { class: "lib-record-detail", attrs: { "aria-label": t("文献详情", "Record details") } });
    article.append(
      h(doc, "header", { class: "lib-record-heading" },
        h(doc, "h2", { class: "lib-record-name", text: record.title || t("（无题名）", "(Untitled)") }),
        h(doc, "p", { class: "lib-record-byline", text: [record.authors.map((author) => author.literal || [author.given, author.family].filter(Boolean).join(" ")).filter(Boolean).join("; "), record.year, record.containerTitle].filter(Boolean).join(" · ") || t("作者与出处未填写", "No authors or source filled") }),
        h(doc, "div", { class: "lib-badge-row" }, badge("muted", typeLabel(record.type)), ...recordStatusBadges(record), group ? badge(group.kind === "exact" ? "info" : "warn", t("待去重确认", "Duplicate review pending")) : null),
      ),
      buildMetadataDetails(record),
    );
    if (group) article.append(buildDuplicateBlock(record, group));
    const attachmentsSection = h(doc, "section", { class: "lib-attachments" },
      h(doc, "div", { class: "lib-section-title" },
        h(doc, "h3", { text: t("附件与全文", "Attachments & full text") }),
        button(t("添加项目 PDF…", "Link project PDF…"), () => {
          void run(t("关联项目 PDF", "Linking project PDF"), "library.attach", { recordId: record.id, pick: true }, (result) => {
            if (result.cancelled) return false;
            view.preferredAttachmentId = result.attachmentId;
            view.page = null;
            view.noteBinding = null;
            view.resetDetailsOnLoad = true;
            view.notice = { tone: result.readFailed ? "warn" : "info", text: result.message };
            return false;
          });
        }, { primary: !record.attachments.length }),
      ),
    );
    if (!record.attachments.length) {
      attachmentsSection.append(h(doc, "p", { class: "lib-muted", text: t("仅题录：没有关联 PDF，也没有可引用全文。可先阅读摘要，但摘要不当作全文证据。", "Metadata only: no PDF is linked and there is no full-text evidence. The abstract can be read, but it is not treated as full text.") }));
    } else {
      const list = h(doc, "div", { class: "lib-attach-list" });
      for (const attachment of record.attachments) {
        const status = attachmentStatus(attachment);
        const info = attachment.externalOnly
          ? t("Zotero 只读引用；未读取、复制或移动原件。", "Read-only Zotero reference; the original was not read, copied, or moved.")
          : attachment.pages
            ? t(`共 ${attachment.pages} 页 · 已读文本 ${attachment.coveredPages.length} 页 · OCR 缺口 ${attachment.ocrPages.length} 页 · 失败 ${attachment.failedPages.length} 页`, `${attachment.pages} pages · ${attachment.coveredPages.length} with text · ${attachment.ocrPages.length} OCR gaps · ${attachment.failedPages.length} failed`)
            : t("尚未提取文本；原文件只读。", "Text not extracted yet; original file is read-only.");
        const item = h(doc, "div", { class: `lib-attach${attachment.id === view.selectedAttachmentId ? " is-current" : ""}` },
          h(doc, "div", { class: "lib-attach-main" },
            h(doc, "div", { class: "lib-attach-title" }, h(doc, "strong", { text: attachment.name }), badge(status.tone, status.label)),
            attachment.relativePath ? h(doc, "code", { class: "lib-relative-path", text: attachment.relativePath }) : null,
            h(doc, "small", { class: "lib-muted", text: info }),
          ),
          h(doc, "div", { class: "lib-form-actions" },
            button(attachment.externalOnly ? t("关联项目 PDF…", "Link project PDF…") : t("重新关联…", "Relink…"), () => {
              void run(t("重新关联 PDF", "Relinking PDF"), "library.attach", { recordId: record.id, attachmentId: attachment.id, pick: true }, (result) => {
                if (result.cancelled) return false;
                view.preferredAttachmentId = result.attachmentId;
                view.page = null;
                view.noteBinding = null;
                view.noteDraft = blankNote();
                view.resetDetailsOnLoad = true;
                view.notice = { tone: result.readFailed ? "warn" : "info", text: result.message };
                return false;
              });
            }, { small: true, ghost: true }),
          ),
        );
        list.append(item);
      }
      attachmentsSection.append(list);
      attachmentsSection.append(h(doc, "p", { class: "lib-hint", text: t("重新关联会按内容摘要建立新版本；原摘录和页码留在旧版本，不会自动绑定到新 PDF。", "Relinking creates a new version keyed by content digest; old excerpts and page numbers stay with the old version and never rebind automatically.") }));
    }
    article.append(attachmentsSection);
    const attachment = selectedAttachment();
    if (attachment) article.append(buildReader(record, attachment));
    main.append(article);
    return main;
  }

  function extractDraftKey(protocolId, recordId, domainId, fieldKey) {
    return `${protocolId}|${recordId}|${domainId}|${fieldKey}`;
  }

  function extractionValue(protocolId, recordId, domainId, fieldKey) {
    const key = extractDraftKey(protocolId, recordId, domainId, fieldKey);
    if (Object.prototype.hasOwnProperty.call(view.extractDraft, key)) return view.extractDraft[key];
    return (view.data.extractions || []).find((entry) => entry.protocolId === protocolId && entry.recordId === recordId && entry.domain === domainId && entry.field === fieldKey)?.value || "";
  }

  function buildProtocolSection() {
    const protocols = view.data.protocols || [];
    const protocol = selectedProtocol();
    const section = h(doc, "section", { class: "lib-protocol" });
    section.append(h(doc, "div", { class: "lib-section-title" }, h(doc, "h3", { text: t("冻结筛选协议", "Frozen screening protocol") }), badge("muted", t(`已冻结 ${protocols.length} 版`, `${protocols.length} frozen`))));
    if (protocols.length) {
      const select = selectBox(protocols.slice().reverse().map((item) => ({
        value: item.id, label: `${protocolName(item)} · ${formatTime(item.frozenAt)}`,
      })), view.protocolId, (event) => {
        view.protocolId = event.target.value;
        view.protocolEditing = false;
        view.protocolDraft = defaultProtocolDraft(selectedProtocol());
        syncScreeningDraft();
        paint({ preserveScroll: true });
      }, t("选择筛选协议版本", "Choose protocol version"));
      section.append(field(t("查看的冻结版本", "Frozen version to view"), select, t("每个版本独立计数；改标准会派生新版本，不覆盖旧版。", "Each version is counted separately. Editing criteria creates a new version and never overwrites an old one.")));
    }
    if (view.protocolEditing) {
      const draft = view.protocolDraft || (view.protocolDraft = defaultProtocolDraft(protocol));
      const bind = (key, rows) => (event) => { draft[key] = event.target.value; };
      const form = h(doc, "form", {
        class: "lib-protocol-form",
        on: {
          submit: (event) => {
            event.preventDefault();
            void run(t("冻结新协议版本", "Freezing new protocol version"), "library.freezeProtocol", { protocol: { ...draft } }, (result) => {
              view.protocolId = result.protocol.id;
              view.protocolEditing = false;
              view.protocolDraft = defaultProtocolDraft(result.protocol);
              view.resetDetailsOnLoad = true;
              view.notice = { tone: "info", text: result.message };
              return false;
            });
          },
        },
      },
      field(t("研究问题 *", "Review question *"), textInput(draft.question, bind("question"), { placeholder: t("这次筛选要回答什么？", "What question should this screening answer?") })),
      field(t("检索式", "Search query"), textArea(draft.query, bind("query"), { rows: 2, mono: true, spellcheck: false })),
      field(t("时间范围", "Time range"), textInput(draft.timeRange, bind("timeRange"), { placeholder: t("例如：2015–2026", "e.g. 2015–2026") })),
      field(t("纳入标准（每行一条）", "Inclusion criteria (one per line)"), textArea(draft.inclusion, bind("inclusion"), { rows: 3, label: t("纳入标准", "Inclusion criteria") })),
      field(t("排除标准（每行一条）", "Exclusion criteria (one per line)"), textArea(draft.exclusion, bind("exclusion"), { rows: 3, label: t("排除标准", "Exclusion criteria") })),
      field(t("计划提取字段（每行一项）", "Planned extraction fields (one per line)"), textArea(draft.extractionFields, bind("extractionFields"), { rows: 3, label: t("计划提取字段", "Planned extraction fields") })),
      h(doc, "div", { class: "lib-form-actions" },
        h(doc, "button", { class: "lib-btn primary", type: "submit", text: protocols.length ? t("冻结为新版本", "Freeze as new version") : t("冻结协议 v1", "Freeze protocol v1") }),
        button(t("取消", "Cancel"), () => {
          view.protocolEditing = false;
          view.protocolDraft = defaultProtocolDraft(protocol);
          paint({ preserveScroll: true });
        }, { ghost: true }),
      ));
      section.append(h(doc, "p", { class: "lib-hint", text: t("冻结后不可修改本版。下次修改会保存为 v2、v3…，旧版标准、筛选理由和计数仍可回看。", "A frozen version cannot be edited. Later changes become v2, v3… while old criteria, reasons, and counts remain available.") }), form);
    } else if (protocol) {
      const block = h(doc, "div", { class: "lib-protocol-read" },
        h(doc, "div", { class: "lib-badge-row" }, badge("info", protocolName(protocol)), badge("muted", t("已冻结，只读", "Frozen, read-only")), badge("muted", `${formatTime(protocol.frozenAt)} · ${domainName(protocol.domainAtFreeze)}`)),
        h(doc, "h4", { text: protocol.question }),
        protocol.query ? h(doc, "p", { class: "lib-pre-line" }, h(doc, "strong", { text: t("检索式：", "Query: ") }), protocol.query) : null,
        protocol.timeRange ? h(doc, "p", {}, h(doc, "strong", { text: t("时间范围：", "Time range: ") }), protocol.timeRange) : null,
        h(doc, "div", { class: "lib-two-lists" },
          h(doc, "div", {}, h(doc, "strong", { text: t("纳入", "Include") }), protocol.inclusion.length ? h(doc, "ul", {}, ...protocol.inclusion.map((line) => h(doc, "li", { text: line }))) : h(doc, "p", { class: "lib-muted", text: t("未设置", "None") })),
          h(doc, "div", {}, h(doc, "strong", { text: t("排除", "Exclude") }), protocol.exclusion.length ? h(doc, "ul", {}, ...protocol.exclusion.map((line) => h(doc, "li", { text: line }))) : h(doc, "p", { class: "lib-muted", text: t("未设置", "None") })),
        ),
        protocol.extractionFields.length ? h(doc, "p", { class: "lib-hint", text: t("计划提取：", "Planned extraction: ") + protocol.extractionFields.join("；") }) : null,
        h(doc, "div", { class: "lib-form-actions" },
          button(t("基于此版新建版本…", "Start a new version from this…"), () => {
            view.protocolEditing = true;
            view.protocolDraft = defaultProtocolDraft(protocol);
            paint({ preserveScroll: true });
          }),
        ),
      );
      section.append(block);
    } else {
      section.append(h(doc, "p", { class: "lib-muted", text: t("尚未冻结筛选协议。先写问题与纳排标准；冻结后才能记录逐条决定并保留可追溯计数。", "No protocol is frozen yet. Define the question and eligibility criteria first; only frozen versions can record decisions and auditable counts.") }),
        button(t("编写筛选协议…", "Write a screening protocol…"), () => {
          view.protocolEditing = true;
          view.protocolDraft = defaultProtocolDraft(null);
          paint({ preserveScroll: true });
        }, { primary: true }));
    }
    return section;
  }

  function buildCountsTable() {
    const protocols = view.data.protocols || [];
    if (!protocols.length) return null;
    const table = h(doc, "table", { class: "lib-counts" });
    table.append(h(doc, "caption", { text: t("各冻结版本计数（由筛选账本实时汇总）", "Counts per frozen version (computed from the decision ledger)") }),
      h(doc, "thead", {}, h(doc, "tr", {}, ...["版本", "纳入", "排除", "待定", "待筛选"].map((label, index) => h(doc, "th", { attrs: { scope: "col" }, text: t(label, ["Version", "Include", "Exclude", "Maybe", "Pending"][index]) })))),
    );
    const body = h(doc, "tbody");
    for (const protocol of protocols.slice().reverse()) {
      const count = view.data.protocolCounts?.[protocol.id] || {};
      const row = h(doc, "tr", { class: protocol.id === view.protocolId ? "is-current" : "" },
        h(doc, "th", { attrs: { scope: "row" }, text: `v${protocol.version}` }),
        h(doc, "td", { text: String(count.include || 0) }), h(doc, "td", { text: String(count.exclude || 0) }),
        h(doc, "td", { text: String(count.maybe || 0) }), h(doc, "td", { text: String(count.pending || 0) }),
      );
      body.append(row);
    }
    table.append(body);
    const details = h(doc, "details", { class: "lib-count-details" }, h(doc, "summary", { text: t("查看排除理由分布与去重计数", "Show exclusion reasons and duplicate counts") }));
    for (const protocol of protocols.slice().reverse()) {
      const count = view.data.protocolCounts?.[protocol.id] || {};
      const reasons = Object.entries(count.reasons || {});
      details.append(h(doc, "div", { class: "lib-reason-summary" }, h(doc, "strong", { text: protocolName(protocol) }),
        reasons.length ? h(doc, "ul", {}, ...reasons.map(([reason, total]) => h(doc, "li", { text: `${reason} × ${total}` }))) : h(doc, "p", { class: "lib-muted", text: t("尚无排除理由。", "No exclusion reasons yet.") }),
      ));
    }
    const summary = view.data.summary;
    details.append(h(doc, "p", { class: "lib-hint", text: t(`已归档重复 ${summary.archivedDuplicates} 条；待确认重复组 ${summary.pendingDuplicateGroups} 组（候选冗余 ${summary.pendingDuplicateExtra} 条）。去重归档不计入当前版本逐条决定。`, `${summary.archivedDuplicates} archived duplicates; ${summary.pendingDuplicateGroups} duplicate groups pending (${summary.pendingDuplicateExtra} redundant candidates). Archived duplicates are excluded from per-version active-record decisions.`) }));
    table.append(details);
    return table;
  }

  function buildScreeningPanel() {
    const protocol = selectedProtocol();
    const record = selectedRecord();
    const wrap = h(doc, "div", { class: "lib-screen" });
    const domainOptions = (view.data.domains || []).map((domain) => ({ value: domain.id, label: t(domain.zh, domain.en) }));
    wrap.append(field(t("领域字段包（只切换表单，不改历史）", "Domain field pack (form only; history preserved)"), selectBox(domainOptions, view.data.domain, (event) => {
      const domain = event.target.value;
      view.extractDraft = {};
      void run(t("切换领域字段包", "Changing domain field pack"), "library.setDomain", { domain }, (result) => {
        view.refreshProtocolDefaults = true;
        view.notice = { tone: "info", text: result.message };
        return false;
      });
    }, t("领域字段包", "Domain field pack")), t("切换只改变当前表单字段；已有协议版本、筛选理由、批注和提取历史不会被改写。", "Switching only changes the current form; frozen protocols, screening reasons, annotations, and extraction history are not rewritten.")));
    wrap.append(buildProtocolSection());
    wrap.append(buildScreenDecisionCard(protocol));
    wrap.append(buildCountsTable());
    wrap.append(buildExtractionCard(protocol, record));
    return wrap;
  }

  function buildScreenDecisionCard(protocol) {
    const record = selectedRecord();
    const card = h(doc, "section", { class: "lib-decision" });
    card.append(h(doc, "div", { class: "lib-section-title" }, h(doc, "h3", { text: t("当前文献的筛选决定", "Screening decision for this record") }), badge(protocol ? "info" : "muted", protocol ? `v${protocol.version}` : t("未冻结", "No protocol"))));
    if (!protocol || !record) {
      card.append(h(doc, "p", { class: "lib-muted", text: t("选择文献并冻结一个协议版本后，才能保存纳入、排除或待定。", "Choose a record and freeze a protocol version before saving include, exclude, or maybe decisions.") }));
      return card;
    }
    const decisionSelect = selectBox(Object.entries(DECISION_LABELS).map(([value, pair]) => ({ value, label: t(pair[0], pair[1]) })), view.screenDecision, (event) => {
      view.screenDecision = event.target.value;
      paint({ preserveScroll: true });
    }, t("筛选决定", "Screening decision"));
    card.append(field(t(`决定（${protocolName(protocol)}）`, `Decision (${protocolName(protocol)})`), decisionSelect));
    if (view.screenDecision === "exclude") {
      const criteria = protocol.exclusion || [];
      const knownCode = criteria.some((_, index) => view.screenCode === `criterion-${index + 1}`);
      const custom = view.screenCode === "custom" || (!knownCode && view.screenCode !== "");
      const options = [{ value: "", label: t("选择排除标准（或写自定义理由）", "Choose an exclusion criterion (or write a custom reason)") },
        ...criteria.map((line, index) => ({ value: `criterion-${index + 1}`, label: truncate(line, 90) })),
        { value: "custom", label: t("自定义理由", "Custom reason") }];
      const reasonInput = textInput(view.screenReason, (event) => {
        view.screenReason = event.target.value;
        view.screenCode = "custom";
      }, { label: t("排除理由 *", "Exclusion reason *"), placeholder: t("写明不符合哪条标准或材料为何被排除", "State which criterion or why the material is excluded") });
      const criterionSelect = selectBox(options, custom ? "custom" : knownCode ? view.screenCode : "", (event) => {
        view.screenCode = event.target.value;
        if (view.screenCode.startsWith("criterion-")) {
          const index = Number(view.screenCode.slice("criterion-".length)) - 1;
          view.screenReason = criteria[index] || "";
          reasonInput.value = view.screenReason;
        }
      }, t("排除标准", "Exclusion criterion"));
      card.append(
        field(t("引用冻结版本的排除标准", "Use a frozen exclusion criterion"), criterionSelect),
        field(t("排除理由（排除时必填）", "Exclusion reason (required to exclude)"), reasonInput),
      );
    }
    card.append(h(doc, "div", { class: "lib-form-actions" },
      button(t("保存筛选决定", "Save screening decision"), () => {
        void run(t("保存筛选决定", "Saving screening decision"), "library.screen", {
          protocolId: protocol.id, recordId: record.id, decision: view.screenDecision,
          reason: view.screenDecision === "exclude" ? view.screenReason : "",
          reasonCode: view.screenDecision === "exclude" ? (view.screenCode || (view.screenReason ? "custom" : "")) : "",
        }, (result) => {
          if (result.decision) {
            view.screenDecision = result.decision.decision;
            view.screenReason = result.decision.reason || "";
            view.screenCode = result.decision.reasonCode || "";
          }
          if (result.message) view.notice = { tone: "info", text: result.message };
          return false;
        });
      }, { primary: true }),
    ));
    return card;
  }

  function buildExtractionCard(protocol, record) {
    const card = h(doc, "section", { class: "lib-extraction" });
    const domain = currentDomain();
    card.append(h(doc, "div", { class: "lib-section-title" }, h(doc, "h3", { text: t("提取字段", "Extraction fields") }), badge("muted", t(domain.zh, domain.en))));
    if (!protocol || !record) {
      card.append(h(doc, "p", { class: "lib-muted", text: t("选择文献并冻结一个协议版本后，可保存当前领域字段值；旧值会留在历史中。", "Choose a record and freeze a protocol version to save values for the current domain fields; old values stay in history.") }));
      return card;
    }
    const values = {};
    for (const item of domain.fields) {
      const value = extractionValue(protocol.id, record.id, domain.id, item.key);
      values[item.key] = value;
      const control = textInput(value, (event) => {
        values[item.key] = event.target.value;
        view.extractDraft[extractDraftKey(protocol.id, record.id, domain.id, item.key)] = event.target.value;
      }, { label: t(item.zh, item.en), placeholder: t("找不到时留空，不猜填", "Leave blank if not found; do not guess") });
      card.append(field(t(item.zh, item.en), control));
    }
    card.append(h(doc, "div", { class: "lib-form-actions" },
      button(t("保存当前协议与领域的字段", "Save fields for this protocol and domain"), () => {
        void run(t("保存提取字段", "Saving extraction fields"), "library.extractValues", {
          protocolId: protocol.id, recordId: record.id, values: { ...values },
        }, (result) => {
          if (result.ok !== false) {
            for (const key of Object.keys(values)) delete view.extractDraft[extractDraftKey(protocol.id, record.id, domain.id, key)];
          }
          view.notice = { tone: "info", text: result.message };
          return false;
        });
      }, { primary: true }),
    ));
    const saved = (view.data.extractions || []).filter((entry) => entry.recordId === record.id);
    if (saved.length) {
      const details = h(doc, "details", { class: "lib-extraction-history" },
        h(doc, "summary", { text: t(`查看该文献的提取值历史（${saved.length} 项）`, `View extraction history for this record (${saved.length} items)`) }),
      );
      for (const entry of saved) {
        const label = zh ? entry.labelZh || entry.field : entry.labelEn || entry.field;
        const protocolForEntry = view.data.protocols.find((item) => item.id === entry.protocolId);
        const earlier = (entry.history || []).map((old) => old.value || t("（空）", "(blank)")).join(" → ");
        details.append(h(doc, "div", { class: "lib-history-entry" },
          h(doc, "strong", { text: `${label} · ${domainName(entry.domain)} · ${protocolForEntry ? `v${protocolForEntry.version}` : t("旧协议", "older protocol")}` }),
          h(doc, "p", { text: entry.value || t("未找到（当前留空）", "Not found (blank)") }),
          earlier ? h(doc, "small", { class: "lib-muted", text: t("历史：", "History: ") + earlier }) : null,
          h(doc, "small", { class: "lib-muted", text: formatTime(entry.updatedAt) }),
        ));
      }
      card.append(details);
    }
    return card;
  }

  function currentNotes(record) {
    return (view.data.annotations || []).filter((annotation) => record && (annotation.canonicalRecordId === record.id || annotation.recordId === record.id)).slice().reverse();
  }

  function buildNotesPanel() {
    const record = selectedRecord();
    const panel = h(doc, "div", { class: "lib-notes-panel" });
    const binding = view.noteBinding;
    const draft = view.noteDraft;
    const kindSelect = selectBox(Object.entries(ANNOTATION_KINDS).map(([value, pair]) => ({ value, label: t(pair[0], pair[1]) })), draft.kind, (event) => {
      draft.kind = event.target.value;
      if (draft.kind === "note") {
        draft.charStart = null;
        draft.charEnd = null;
      }
      paint({ preserveScroll: true });
    }, t("批注类型", "Annotation kind"));
    const bindingBadge = binding
      ? badge("info", t(`绑定 ${binding.attachmentName} · 第 ${binding.pageNumber} 页`, `Bound to ${binding.attachmentName} · page ${binding.pageNumber}`))
      : draft.kind === "note"
        ? badge("muted", t("未绑定页（文献级批注）", "Unanchored (record-level note)"))
        : badge("warn", t("尚未绑定页", "No page bound"));
    const quoteLabel = draft.kind === "excerpt" ? t("原文摘录 *", "Excerpt text *")
      : draft.kind === "variant" ? t("异文/另一版本原文 *", "Variant text *")
        : draft.kind === "ocr" ? t("人工转录文本（与嵌入文本分开）", "Manual transcription (separate from embedded text)")
          : t("相关原文（可选）", "Quoted text (optional)");
    const quoteArea = textArea(draft.quote, (event) => { draft.quote = event.target.value; }, { rows: 4, label: quoteLabel, placeholder: draft.kind === "ocr" ? t("手工录入扫描页原文；不会覆盖提取文本层", "Type the scanned passage manually; the embedded text layer is not overwritten") : t("从页面选择后自动带入，也可粘贴原文", "Filled from a page selection or paste a passage"), spellcheck: false });
    const noteArea = textArea(draft.note, (event) => { draft.note = event.target.value; }, { rows: 3, label: t("批注 / 解释", "Note / explanation"), placeholder: t("这段原文支持、反驳或缺少什么？", "What does this passage support, contradict, or leave unresolved?"), extra: "" });
    noteArea.classList.add("lib-note-note");
    const form = h(doc, "form", {
      class: "lib-note-form",
      on: {
        submit: (event) => {
          event.preventDefault();
          if (!record) return;
          const anchoredKind = draft.kind !== "note";
          if (anchoredKind && !binding) {
            view.notice = { tone: "info", text: t("请先在中间读取一页，再摘录或保存人工转录。", "Read a page in the center before excerpting or saving a manual transcription.") };
            paint({ preserveScroll: true });
            return;
          }
          const payload = {
            recordId: record.id, kind: draft.kind, quote: draft.quote, note: draft.note,
            ...(binding ? { attachmentId: binding.attachmentId, digest: binding.digest, pageNumber: binding.pageNumber, charStart: draft.charStart, charEnd: draft.charEnd, sectionTitle: t(`第 ${binding.pageNumber} 页`, `Page ${binding.pageNumber}`) } : {}),
          };
          void run(t("保存批注", "Saving annotation"), "library.addAnnotation", payload, (result) => {
            view.noteDraft = blankNote();
            view.noteBinding = null;
            view.rightTab = "notes";
            view.notice = { tone: "info", text: result.message };
            return false;
          });
        },
      },
    },
    h(doc, "div", { class: "lib-section-title" }, h(doc, "h3", { text: t("新增页级摘录或批注", "Add a page excerpt or note") }), bindingBadge),
    field(t("类型", "Kind"), kindSelect),
    binding ? h(doc, "div", { class: "lib-form-actions" },
      button(t("取消页绑定", "Remove page binding"), () => {
        view.noteBinding = null;
        view.noteDraft.charStart = null;
        view.noteDraft.charEnd = null;
        view.noteDraft.kind = "note";
        paint({ preserveScroll: true });
      }, { ghost: true, small: true }),
      h(doc, "span", { class: "lib-hint", text: t("保存时绑定此附件摘要与页码；重新关联后会保留旧摘录但不自动迁移。", "Saving binds this digest and page; relinking keeps the old excerpt but never migrates it automatically.") }),
    ) : null,
    field(quoteLabel, quoteArea),
    field(t("批注 / 说明", "Note / explanation"), noteArea),
    h(doc, "div", { class: "lib-form-actions" },
      h(doc, "button", { class: "lib-btn primary", type: "submit", text: draft.kind === "note" ? t("保存批注", "Save note") : t("保存页级锚点", "Save page anchor"), disabled: !record }),
    ));
    panel.append(form);
    const notes = currentNotes(record);
    panel.append(h(doc, "div", { class: "lib-section-title" }, h(doc, "h3", { text: t("已保存摘录与批注", "Saved excerpts and notes") }), badge("muted", String(notes.length))));
    if (!notes.length) {
      panel.append(h(doc, "p", { class: "lib-muted", text: t("暂无批注。原文摘录会显示页码和锚点版本；页码失效时原摘录仍保留。", "No annotations yet. Excerpts show page numbers and anchor versions; if a page anchor becomes stale, the original excerpt remains.") }));
      return panel;
    }
    for (const annotation of notes) {
      const anchorTone = annotation.anchorStatus === "valid" ? "ok" : annotation.anchorStatus === "unanchored" ? "muted" : "warn";
      const anchorLabel = annotation.anchorStatus === "valid"
        ? t(`当前版本第 ${annotation.pageNumber} 页`, `Current version · page ${annotation.pageNumber}`)
        : annotation.anchorStatus === "unanchored"
          ? t("未绑定页", "No page anchor")
          : annotation.anchorStatus === "out-of-range"
            ? t("页码超出当前版本，旧摘录已保留", "Page out of range in current version; old excerpt kept")
            : t("旧附件版本，摘录已保留；未自动绑定新版", "Old attachment version; excerpt preserved, not rebound");
      const sourceAtt = annotation.attachmentId ? activeRecords().find((item) => item.id === (view.data.records.find((rec) => rec.id === annotation.recordId)?.mergedInto || annotation.recordId))?.attachments.find((attachment) => attachment.id === annotation.attachmentId) : null;
      const item = h(doc, "article", { class: "lib-note" },
        h(doc, "div", { class: "lib-note-head" }, badge("info", annotationLabel(annotation.kind)), badge(anchorTone, anchorLabel), annotation.pageNumber ? badge("muted", t(`p.${annotation.pageNumber}`, `p.${annotation.pageNumber}`)) : null),
        annotation.quote ? h(doc, "blockquote", { class: "lib-quote", text: annotation.quote }) : null,
        annotation.note ? h(doc, "p", { class: "lib-note-text", text: annotation.note }) : null,
        h(doc, "small", { class: "lib-muted", text: [annotation.attachmentName, formatTime(annotation.updatedAt), annotation.charStart !== null ? t(`字符 ${annotation.charStart}–${annotation.charEnd}`, `chars ${annotation.charStart}–${annotation.charEnd}`) : ""].filter(Boolean).join(" · ") }),
        annotation.anchorStale ? h(doc, "p", { class: "lib-hint", text: t("旧页码不会指向重新关联后的新 PDF。可读取新版本并在原文页重新建立摘录。", "The old page number is not pointed at the relinked PDF. Read the new version to establish a new excerpt on its page.") }) : null,
        annotation.anchorStatus === "valid" && sourceAtt && !sourceAtt.externalOnly ? h(doc, "div", { class: "lib-form-actions" },
          button(t("用作结论依据", "Use as claim evidence"), () => {
            void api.go("claims", {
              path: sourceAtt.relativePath,
              source: {
                id: annotation.id, digest: annotation.attachmentDigest,
                locator: [record.title, record.DOI, "p. " + annotation.pageNumber, annotation.id].filter(Boolean).join(" · ").slice(0, 2000),
              },
            });
          }, { small: true }),
          button(t("在原页定位", "Locate on page"), () => {
            view.selectedAttachmentId = sourceAtt.id;
            view.pageNumber = annotation.pageNumber;
            view.rightTab = "notes";
            void readPageFor(sourceAtt, false);
          }, { small: true, ghost: true }),
        ) : null,
      );
      panel.append(item);
    }
    return panel;
  }

  function truncateTitle(title, length = 14) {
    const str = String(title || "");
    return str.length > length ? `${str.slice(0, length - 1)}…` : str;
  }

  function buildGraph(relations) {
    const records = new Map(activeRecords().map((record) => [record.id, record]));
    const involved = new Set();
    for (const relation of relations) {
      if (records.has(relation.fromCanonicalId)) involved.add(relation.fromCanonicalId);
      if (records.has(relation.toCanonicalId)) involved.add(relation.toCanonicalId);
    }
    const nodes = [...involved].slice(0, 16);
    const positions = new Map();
    const center = { x: 160, y: 95 };
    const radiusX = 118;
    const radiusY = 65;
    nodes.forEach((id, index) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * index) / Math.max(nodes.length, 1);
      positions.set(id, { x: center.x + Math.cos(angle) * radiusX, y: center.y + Math.sin(angle) * radiusY });
    });
    const svg = svgEl(doc, "svg", { viewBox: "0 0 320 190", class: "lib-graph", role: "img", "aria-label": t("文献关系图；边可返回来源", "Literature relation graph; edges return to their sources") });
    for (const relation of relations) {
      const from = positions.get(relation.fromCanonicalId);
      const to = positions.get(relation.toCanonicalId);
      if (!from || !to) continue;
      const edge = svgEl(doc, "line", {
        x1: from.x, y1: from.y, x2: to.x, y2: to.y, class: `lib-graph-edge${relation.id === view.relationFocusId ? " is-focused" : ""}`,
        tabindex: "0", role: "button", "aria-label": t(`关系：${relationLabel(relation.kind)}；定位来源文献`, `Relation: ${relationLabel(relation.kind)}; locate source record`),
      }, svgEl(doc, "title", {}, `${relationLabel(relation.kind)}${relation.note ? ` · ${relation.note}` : ""}`));
      const activate = () => { void locateRelationSource(relation); };
      edge.addEventListener("click", activate);
      edge.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); activate(); } });
      svg.append(edge);
    }
    for (const id of nodes) {
      const position = positions.get(id);
      const record = records.get(id);
      const node = svgEl(doc, "circle", {
        cx: position.x, cy: position.y, r: 18,
        class: `lib-graph-node${id === view.selectedId ? " is-selected" : ""}`,
        tabindex: "0", role: "button", "aria-label": `${record.title}; ${t("选择这条文献", "select this record")}`,
      }, svgEl(doc, "title", {}, `${record.title}${record.year ? ` (${record.year})` : ""}`));
      const choose = () => { selectRecordState(id); paint({ preserveScroll: true }); };
      node.addEventListener("click", choose);
      node.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(); } });
      svg.append(node);
      const label = svgEl(doc, "text", { x: position.x, y: position.y + 4, class: "lib-graph-label", "aria-hidden": "true" });
      label.textContent = truncateTitle(record.title, 7);
      svg.append(label);
    }
    return { svg, nodesCount: nodes.length, totalCount: involved.size };
  }

  async function locateRelationSource(relation) {
    if (view.busy) return;
    const record = activeRecords().find((item) => item.id === relation.fromCanonicalId)
      || view.data.records.find((item) => item.id === relation.fromRecordId);
    if (!record) {
      view.notice = { tone: "warn", text: t("来源记录已不可用，关系仍保留在馆藏中。", "The source record is unavailable; the relation remains in the library.") };
      paint({ preserveScroll: true });
      return;
    }
    selectRecordState(record.id);
    view.relationFocusId = relation.id;
    const annotation = relation.annotationId ? (view.data.annotations || []).find((item) => item.id === relation.annotationId) : null;
    if (annotation) {
      view.rightTab = "notes";
      if (annotation.anchorStatus === "valid") {
        const attachment = record.attachments.find((item) => item.id === annotation.attachmentId);
        if (attachment && !attachment.externalOnly) {
          view.selectedAttachmentId = attachment.id;
          view.pageNumber = annotation.pageNumber;
          await readPageFor(attachment, false);
          return;
        }
      }
      view.notice = { tone: "warn", text: t("该关系的来源页锚属于旧附件版本或已缺失；已定位到来源文献并保留原摘录，未自动绑定新版页码。", "This relation’s source page anchor belongs to an old attachment version or is missing. The source record and original excerpt were located without automatically binding a new page.") };
      paint({ preserveScroll: true });
      return;
    }
    view.rightTab = "notes";
    view.notice = { tone: "info", text: t("已定位到关系来源文献；这条关系没有页级原文锚点。", "Located the source record; this relation has no page-level source anchor.") };
    paint({ preserveScroll: true });
  }

  function buildRelationsPanel() {
    const record = selectedRecord();
    const panel = h(doc, "div", { class: "lib-relations-panel" });
    const allRelations = view.data.relations || [];
    const related = allRelations.filter((relation) => record && (relation.fromCanonicalId === record.id || relation.toCanonicalId === record.id));
    const recordsMap = new Map(view.data.records.map((item) => [item.id, item]));
    const graph = buildGraph(related.length ? related : allRelations);
    panel.append(h(doc, "div", { class: "lib-section-title" }, h(doc, "h3", { text: t("文献关系", "Literature relations") }), badge("muted", String(allRelations.length))));
    if (!allRelations.length) {
      panel.append(h(doc, "p", { class: "lib-muted", text: t("还没有关系。可在下方把当前文献与其他文献相连，并附上页级批注作为来源。", "No relations yet. Link this record to another below and attach a page-level note as the source.") }));
    } else {
      panel.append(graph.svg);
      if (graph.totalCount > graph.nodesCount) panel.append(h(doc, "p", { class: "lib-hint", text: t("图中仅显示前 16 条相关文献；下表为全部关系。", "The graph shows the first 16 involved records; the list below includes every relation.") }));
      panel.append(h(doc, "p", { class: "lib-hint", text: t("点击连线或下方“定位来源”返回来源文献；有页锚时同时打开对应页。", "Click an edge or “Locate source” below to return to the source record; an attached page anchor opens that page too.") }));
    }
    if (record) {
      updateRelationTarget();
      const others = activeRecords().filter((item) => item.id !== record.id);
      if (!others.length) {
        panel.append(h(doc, "p", { class: "lib-muted", text: t("至少需要两条有效文献才能建立关系。", "At least two active records are needed to create a relation.") }));
      } else {
        const targetSelect = selectBox(others.map((item) => ({ value: item.id, label: truncate(`${item.title}${item.year ? ` (${item.year})` : ""}`, 90) })), view.relationDraft.toId, (event) => { view.relationDraft.toId = event.target.value; }, t("关系目标文献", "Target record"));
        const kindSelect = selectBox(Object.entries(RELATION_KINDS).map(([value, pair]) => ({ value, label: t(pair[0], pair[1]) })), view.relationDraft.kind, (event) => { view.relationDraft.kind = event.target.value; }, t("关系类型", "Relation kind"));
        const validNotes = currentNotes(record).filter((item) => item.anchorStatus === "valid");
        const sourceSelect = selectBox([{ value: "", label: t("不附页级锚点（仅记录说明）", "No page anchor (note only)") }, ...validNotes.map((annotation) => ({
          value: annotation.id, label: t(`p.${annotation.pageNumber || "–"} · ${annotationLabel(annotation.kind)} · ${truncate(annotation.quote || annotation.note, 46)}`, `p.${annotation.pageNumber || "–"} · ${annotationLabel(annotation.kind)} · ${truncate(annotation.quote || annotation.note, 46)}`),
        }))], view.relationDraft.annotationId, (event) => { view.relationDraft.annotationId = event.target.value; }, t("来源页级批注", "Source page-level annotation"));
        const noteInput = textInput(view.relationDraft.note, (event) => { view.relationDraft.note = event.target.value; }, { label: t("关系说明", "Relation note"), placeholder: t("说明支持/反驳了什么；有页锚时可选", "Explain what supports or contradicts what; optional when a page anchor is attached") });
        const form = h(doc, "form", {
          class: "lib-relation-form",
          on: {
            submit: (event) => {
              event.preventDefault();
              void run(t("保存文献关系", "Saving relation"), "library.addRelation", {
                fromRecordId: record.id, toRecordId: view.relationDraft.toId, kind: view.relationDraft.kind,
                annotationId: view.relationDraft.annotationId || "", note: view.relationDraft.note,
              }, (result) => {
                view.relationFocusId = result.id;
                view.relationDraft.annotationId = "";
                view.relationDraft.note = "";
                view.rightTab = "relations";
                view.notice = { tone: "info", text: result.message };
                return false;
              });
            },
          },
        },
        h(doc, "h4", { text: t("添加关系", "Add relation") }),
        h(doc, "p", { class: "lib-hint", text: t(`来源：${truncate(record.title, 80)}`, `From: ${truncate(record.title, 80)}`) }),
        field(t("关联到", "To"), targetSelect),
        field(t("关系", "Kind"), kindSelect),
        field(t("来源页级批注（可选）", "Source page-level annotation (optional)"), sourceSelect),
        field(t("关系说明", "Relation note"), noteInput),
        h(doc, "div", { class: "lib-form-actions" }, h(doc, "button", { class: "lib-btn primary", type: "submit", text: t("保存关系", "Save relation") })),
      );
        panel.append(form);
      }
    }
    if (allRelations.length) {
      const list = h(doc, "div", { class: "lib-relation-list" });
      for (const relation of allRelations.slice().reverse()) {
        const from = recordsMap.get(relation.fromCanonicalId || relation.fromRecordId) || recordsMap.get(relation.fromRecordId);
        const to = recordsMap.get(relation.toCanonicalId || relation.toRecordId) || recordsMap.get(relation.toRecordId);
        const annotation = relation.annotationId ? view.data.annotations.find((item) => item.id === relation.annotationId) : null;
        const item = h(doc, "article", { class: `lib-relation${relation.id === view.relationFocusId ? " is-focused" : ""}` },
          h(doc, "div", { class: "lib-relation-head" }, badge("info", relationLabel(relation.kind)), annotation ? badge(annotation.anchorStatus === "valid" ? "ok" : "warn", annotation.anchorStatus === "valid" ? t(`来源页 p.${annotation.pageNumber}`, `Source page p.${annotation.pageNumber}`) : t("来源锚已过期", "Stale source anchor")) : badge("muted", t("未附页锚", "No page anchor"))),
          h(doc, "p", { class: "lib-relation-text" }, h(doc, "strong", { text: truncate(from?.title || relation.fromRecordId, 60) }), " → ", h(doc, "strong", { text: truncate(to?.title || relation.toRecordId, 60) })),
          relation.note ? h(doc, "p", { class: "lib-small-text", text: relation.note }) : null,
          annotation ? h(doc, "blockquote", { class: "lib-quote lib-quote--small", text: annotation.quote || annotation.note }) : null,
          h(doc, "div", { class: "lib-form-actions" },
            button(t("定位来源", "Locate source"), () => { void locateRelationSource(relation); }, { small: true }),
            h(doc, "small", { class: "lib-muted", text: formatTime(relation.createdAt) }),
          ),
        );
        list.append(item);
      }
      panel.append(list);
    }
    return panel;
  }

  function buildRight() {
    const record = selectedRecord();
    const right = h(doc, "aside", { class: "lib-right", attrs: { "aria-label": t("摘录、协议与关系", "Annotations, protocols and relations") } });
    const tabs = [
      ["screen", t("筛选与字段", "Screening & fields")],
      ["notes", t("摘录与批注", "Excerpts & notes")],
      ["relations", t("关系网络", "Relations")],
    ];
    const tabBar = h(doc, "div", { class: "lib-tabs", attrs: { role: "tablist", "aria-label": t("文献工作区面板", "Library work panels") } });
    for (const [key, label] of tabs) {
      const count = key === "notes" && record ? currentNotes(record).length : key === "relations" && record ? (view.data.relations || []).filter((relation) => relation.fromCanonicalId === record.id || relation.toCanonicalId === record.id).length : null;
      tabBar.append(h(doc, "button", {
        type: "button", role: "tab", class: "lib-tab", text: count ? `${label} ${count}` : label,
        attrs: { "aria-selected": String(view.rightTab === key), "aria-controls": "lib-right-panel", id: `lib-tab-${key}` },
        on: { click: () => { view.rightTab = key; paint({ preserveScroll: true }); } },
      }));
    }
    right.append(tabBar);
    const host = h(doc, "div", { class: "lib-tab-panel", id: "lib-right-panel", attrs: { role: "tabpanel", "aria-labelledby": `lib-tab-${view.rightTab}` } });
    if (!record) {
      host.append(h(doc, "p", { class: "lib-muted", text: t("选择或导入一条文献后，这里显示协议、摘录和关系。", "Select or import a record to see protocols, excerpts, and relations here.") }));
      right.append(host);
      return right;
    }
    if (view.rightTab === "screen") host.append(buildScreeningPanel());
    else if (view.rightTab === "notes") host.append(buildNotesPanel());
    else host.append(buildRelationsPanel());
    right.append(host);
    return right;
  }

  function captureScroll() {
    const main = root.querySelector(".lib-main");
    const right = root.querySelector(".lib-right");
    const pre = root.querySelector(".lib-page-text");
    return { main: main?.scrollTop || 0, right: right?.scrollTop || 0, pre: pre?.scrollTop || 0 };
  }

  function restoreScroll(saved, preserve) {
    if (!preserve) return;
    const main = root.querySelector(".lib-main");
    const right = root.querySelector(".lib-right");
    const pre = root.querySelector(".lib-page-text");
    if (main) main.scrollTop = saved.main;
    if (right) right.scrollTop = saved.right;
    if (pre) pre.scrollTop = saved.pre;
  }

  function refreshMainOnly() {
    const old = root.querySelector(".lib-main");
    if (!old) return;
    old.replaceWith(buildMain());
  }

  function refreshRightOnly() {
    const old = root.querySelector(".lib-right");
    if (!old) return;
    old.replaceWith(buildRight());
  }

  function paint(options = {}) {
    if (disposed || !root.isConnected) return;
    const preserve = options.preserveScroll === true;
    const savedScroll = preserve ? captureScroll() : null;
    root.replaceChildren();
    root.setAttribute("aria-busy", view.busy ? "true" : "false");
    root.dataset.busy = view.busy ? "true" : "false";
    root.append(h(doc, "p", { class: "lib-live lib-sr", attrs: { role: "status", "aria-live": "polite" } }));
    if (view.loading) {
      root.append(h(doc, "div", { class: "lib-loading", text: t("正在读取文献库…", "Loading library…") }));
      return;
    }
    if (!view.data) {
      root.append(h(doc, "div", { class: "lib-empty" },
        h(doc, "h3", { text: t("文献页暂时不可用", "The literature page is unavailable") }),
        h(doc, "p", { class: "lib-alert lib-alert--bad", attrs: { role: "alert" }, text: view.error || t("无法读取当前项目的文献库。", "Could not read this project’s library.") }),
        button(t("重试", "Retry"), () => { void loadInitial(); }, { primary: true }),
      ));
      return;
    }
    root.append(buildToolbar());
    if (view.error) root.append(h(doc, "p", { class: "lib-alert lib-alert--bad", attrs: { role: "alert" }, text: view.error }));
    if (view.notice) root.append(h(doc, "p", { class: `lib-alert lib-alert--${view.notice.tone || "info"}`, attrs: { role: view.notice.tone === "warn" ? "status" : "status" }, text: view.notice.text }));
    const panel = buildImportPanel();
    if (panel) root.append(panel);
    const left = buildLeft();
    const main = buildMain();
    const right = buildRight();
    if (!view.leftOpen) left.hidden = true;
    if (!view.rightOpen) right.hidden = true;
    const layout = h(doc, "div", {
      class: "lib-layout",
      dataset: { left: view.leftOpen ? "open" : "closed", right: view.rightOpen ? "open" : "closed" },
    }, left, main, right);
    root.append(layout, h(doc, "p", { class: "lib-footnote lib-hint", text: t("文献与正文只写入当前项目的私有库；阅读 Zotero/CSL 原文件不会改写它们。", "The library and reading state are written only to this project’s private store; source Zotero/CSL files are never rewritten.") }));
    restoreScroll(savedScroll, preserve);
  }

  async function refreshQuiet() {
    if (view.busy) return;
    view.busy = t("刷新文献库", "Refreshing library");
    view.error = "";
    markBusy(view.busy);
    try {
      await reloadData();
    } catch (error) {
      if (!disposed && !api.signal?.aborted) view.error = msg(error);
    } finally {
      view.busy = "";
      if (!disposed && !api.signal?.aborted && root.isConnected) paint({ preserveScroll: true });
    }
  }

  async function loadInitial() {
    view.loading = true;
    view.error = "";
    paint();
    try {
      const next = await api.call("library.get", {});
      if (disposed || api.signal?.aborted) return;
      applyLoaded(next, { initial: true });
    } catch (error) {
      if (!disposed && !api.signal?.aborted) {
        view.data = null;
        view.loading = false;
        view.error = msg(error);
      }
    }
    if (!disposed && !api.signal?.aborted && root.isConnected) paint();
  }

  try {
    await loadInitial();
  } catch (error) {
    if (!disposed) {
      view.loading = false;
      view.error = error?.message || String(error);
      view.data = null;
      if (root.isConnected) paint();
    }
  }

  return function cleanup() {
    disposed = true;
    if (api.signal) api.signal.removeEventListener("abort", abort);
  };
}
