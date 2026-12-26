import {
  IMPORT_EFFORT_CLEAR,
  IMPORT_EFFORT_UNRESOLVED,
  PRESET_IDS,
  applyPreset,
  buildImportedRolePolicy,
  cleanPolicy,
  clonePolicy,
  effortModeForPreset,
  exportJson,
  formatEffort,
  formatLimit,
  formatModelLabel,
  importedRoleInitial,
  isLocalModel,
  makeDefaultPolicy,
  modelCapabilities,
  modelById,
  normalizeEfforts,
  normalizePolicy,
  pickEffort,
  policiesEqual,
  presetDescription,
  presetLimitsLabel,
  presetName,
  sortEffortsForModel,
  supportsRoleEffort,
  summarizePolicy,
  syncPresetLabel,
  updateImportedRoleModel,
  validatePolicy,
} from "./coop-policy.js";
import { parseIntent } from "./coop-intent.js";

const BEGINNER_KEY = "ose.center.coop.beginner";
const MODEL_REFS_NONE = "";

function plainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function errorMessage(error) {
  return error && typeof error.message === "string" ? error.message : String(error || "");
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
  const SVG_NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

function normalizeModelList(value) {
  if (!Array.isArray(value)) throw new Error("models.list did not return an array");
  const seen = new Set();
  const models = [];
  for (const entry of value) {
    if (!plainObject(entry) || typeof entry.id !== "string" || !entry.id.trim()) continue;
    const id = entry.id.trim();
    if (seen.has(id)) continue;
    seen.add(id);
    const efforts = Array.isArray(entry.efforts)
      ? [...new Set(entry.efforts.filter((item) => typeof item === "string" && item.trim()).map((item) => item.trim()))]
      : [];
    models.push({
      id,
      name: typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : id,
      efforts,
      vision: entry.vision === true,
      tools: entry.tools === true,
    });
  }
  return models;
}

function normalizedPathKey(value) {
  return String(value || "")
    .trim()
    .replaceAll("/", "\\")
    .replace(/\\+$/, "")
    .toLocaleLowerCase();
}

function loadBeginnerPreference() {
  try {
    const stored = window.localStorage.getItem(BEGINNER_KEY);
    return stored === null ? true : stored === "1";
  } catch {
    return true;
  }
}

function saveBeginnerPreference(value) {
  try {
    window.localStorage.setItem(BEGINNER_KEY, value ? "1" : "0");
  } catch {
    // Local storage can be unavailable; the in-memory mode still works.
  }
}

function uniqueRoleName(roles, base) {
  const existing = new Set(roles.map((role) => String(role.name || "").trim().toLocaleLowerCase()));
  if (!existing.has(base.toLocaleLowerCase())) return base;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base} ${index}`;
    if (!existing.has(candidate.toLocaleLowerCase())) return candidate;
  }
  return base;
}

/**
 * Render the Model-Coop strategy wizard into a settings-center mount element.
 * @param {HTMLElement} root
 * @param {{zh:boolean,t:(string,string)=>string,prefs:object,invoke:Function,save:Function,go:Function,notify:Function}} ctx
 */
export async function render(root, ctx) {
  if (!(root instanceof Element)) throw new Error("Model-Coop requires a settings mount element.");
  const zh = Boolean(ctx.zh);
  const t = (zhText, enText) => (zh ? zhText : enText);

  root.replaceChildren(
    makeElement(
      "div",
      { className: "coop-page" },
      makeElement(
        "div",
        { className: "coop-loading", attrs: { role: "status", "aria-live": "polite" } },
        makeElement("span", { className: "coop-loading-mark", attrs: { "aria-hidden": "true" } }, icon("network")),
        makeElement("span", {
          text: t("正在读取已接入模型与当前项目…", "Loading connected models and the current project…"),
        }),
      ),
    ),
  );

  const modelsPromise = (async () => {
    try {
      return { ok: true, models: normalizeModelList(await ctx.invoke("models.list")), error: "" };
    } catch (error) {
      return { ok: false, models: [], error: errorMessage(error) || t("读取模型列表失败", "Could not read models") };
    }
  })();
  const projectPromise = (async () => {
    try {
      const value = await ctx.invoke("app.project");
      return { path: typeof value === "string" ? value.trim() : "", error: "" };
    } catch (error) {
      return { path: "", error: errorMessage(error) || t("读取当前项目失败", "Could not read the current project") };
    }
  })();
  const [modelsResult, projectResult] = await Promise.all([modelsPromise, projectPromise]);
  if (!root.isConnected) return;

  const rawPrefs = plainObject(ctx.prefs) ? ctx.prefs : {};
  const state = {
    zh,
    prefs: rawPrefs,
    models: modelsResult.models,
    modelsLoaded: modelsResult.ok,
    modelsError: modelsResult.error,
    modelsLoading: false,
    globalFromDefault: !plainObject(rawPrefs.coop),
    scope: "global",
    project: null,
    projectPath: projectResult.path,
    projectError: projectResult.error,
    projectPicking: false,
    projectStates: new Map(),
    beginner: loadBeginnerPreference(),
    intentText: "",
    preview: null,
    intentError: "",
    intentInfo: "",
    roleImport: null,
    roleImporting: false,
    roleImportRequest: 0,
    rawFields: new Map(),
    fieldErrors: new Map(),
    draftUndo: new Map(),
    saving: false,
    saveError: "",
  };

  const initialGlobalSaved = normalizePolicy(rawPrefs.coop, state.models, zh, true);
  state.global = {
    kind: "global",
    key: "global",
    saved: initialGlobalSaved,
    draft: clonePolicy(initialGlobalSaved),
  };

  function projectMap() {
    return plainObject(state.prefs.projectCoop) ? state.prefs.projectCoop : {};
  }

  function resolveProjectKey(path) {
    const map = projectMap();
    if (Object.hasOwn(map, path)) return path;
    const wanted = normalizedPathKey(path);
    return Object.keys(map).find((key) => normalizedPathKey(key) === wanted) || path;
  }

  function getProjectState(path) {
    if (!path) return null;
    const normalized = normalizedPathKey(path);
    if (state.projectStates.has(normalized)) {
      const existing = state.projectStates.get(normalized);
      existing.path = path;
      existing.key = resolveProjectKey(path);
      return existing;
    }
    const key = resolveProjectKey(path);
    const map = projectMap();
    const saved = Object.hasOwn(map, key) && plainObject(map[key]) ? normalizePolicy(map[key], state.models, zh, false) : null;
    const entry = {
      kind: "project",
      path,
      key,
      saved,
      draft: saved ? clonePolicy(saved) : null,
    };
    state.projectStates.set(normalized, entry);
    return entry;
  }

  if (state.projectPath) {
    state.project = getProjectState(state.projectPath);
  }

  function activeScope() {
    return state.scope === "global" ? state.global : state.project;
  }

  function activeKey() {
    if (state.scope === "global") return "global";
    if (!state.project) return "";
    return `project:${normalizedPathKey(state.project.key)}`;
  }

  function currentValidation() {
    const scope = activeScope();
    if (!scope || !scope.draft) return { valid: true, errors: [], warnings: [] };
    return validatePolicy(scope.draft, state.models, {
      zh,
      modelsLoaded: state.modelsLoaded,
    });
  }

  function scopeDirty(scope) {
    if (!scope) return false;
    if (scope.kind === "global") return !policiesEqual(scope.draft, scope.saved);
    if (scope.saved === null && scope.draft === null) return false;
    if (scope.saved === null || scope.draft === null) return true;
    return !policiesEqual(scope.draft, scope.saved);
  }

  function effectiveSavedPolicy() {
    if (state.scope === "project" && state.project) {
      return state.project.saved || state.global.saved;
    }
    return state.global.saved;
  }

  function hasFieldErrors() {
    return state.fieldErrors.size > 0;
  }

  function clearNumericFields() {
    state.rawFields.clear();
    state.fieldErrors.clear();
  }

  function clearPendingPanels() {
    state.preview = null;
    state.intentError = "";
    state.intentInfo = "";
    state.roleImport = null;
    state.roleImporting = false;
    state.roleImportRequest += 1;
  }

  function noteManualEdit({ clearFields = false } = {}) {
    clearPendingPanels();
    if (clearFields) clearNumericFields();
    const key = activeKey();
    if (key) state.draftUndo.delete(key);
    state.saveError = "";
  }

  function captureFocus() {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !root.contains(active)) return null;
    const key = active.dataset.focus;
    if (!key) return null;
    const selection =
      typeof active.selectionStart === "number" && typeof active.selectionEnd === "number"
        ? [active.selectionStart, active.selectionEnd]
        : null;
    return { key, selection };
  }

  function restoreFocus(token) {
    if (!token) return;
    const target = [...root.querySelectorAll("[data-focus]")].find((node) => node.dataset.focus === token.key);
    if (!(target instanceof HTMLElement) || target.hasAttribute("disabled")) return;
    target.focus({ preventScroll: true });
    if (token.selection && typeof target.setSelectionRange === "function") {
      try {
        target.setSelectionRange(token.selection[0], token.selection[1]);
      } catch {
        // Some input types do not expose a text selection.
      }
    }
  }

  function focusByKey(key) {
    const target = [...root.querySelectorAll("[data-focus]")].find((node) => node.dataset.focus === key);
    if (target instanceof HTMLElement && !target.hasAttribute("disabled")) {
      target.focus({ preventScroll: true });
      return true;
    }
    return false;
  }

  function focusRoleImportHeading() {
    const target = root.querySelector('[data-focus="role-import-heading"]');
    if (!(target instanceof HTMLElement)) return false;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" });
    return true;
  }

  function paint({ preserveFocus = true } = {}) {
    if (!root.isConnected) return;
    const focus = preserveFocus ? captureFocus() : null;
    const page = makeElement("div", { className: "coop-page" });
    page.append(buildHeader(), buildTabs(), buildScopePanel(), buildFooter());
    root.replaceChildren(page);
    // Re-render dynamic regions so validation, preset state, and the action bar stay in sync.
    refreshDynamic();
    restoreFocus(focus);
  }

  function buildHeader() {
    const saved = effectiveSavedPolicy();
    const scopeText =
      state.scope === "project" && state.project && !state.project.saved
        ? t("沿用全局 · ", "Inheriting global · ")
        : state.scope === "project" && state.project && state.project.saved
          ? t("项目覆盖 · ", "Project override · ")
          : "";
    const statusText = `${scopeText}${t("重启后：", "After restart: ")}${saved.enabled ? t("协作开启", "cooperation on") : t("协作关闭", "cooperation off")}`;
    const beginnerInput = makeElement("input", {
      className: "switch-input",
      id: "coop-beginner",
      attrs: {
        type: "checkbox",
        role: "switch",
        "aria-label": t("新手模式", "Beginner mode"),
        "aria-describedby": "coop-beginner-desc",
      },
      dataset: { focus: "beginner" },
    });
    beginnerInput.checked = state.beginner;
    beginnerInput.addEventListener("change", () => {
      state.beginner = beginnerInput.checked;
      saveBeginnerPreference(state.beginner);
      paint();
    });
    return makeElement(
      "header",
      { className: "coop-header" },
      makeElement(
        "div",
        { className: "coop-header-copy" },
        makeElement("h2", { text: t("多智能体协作", "Multi-agent collaboration") }),
        makeElement("p", {
          className: "coop-lede",
          text: t(
            "按需让主智能体把可独立验收的工作交给不同模型或子体。协作默认关闭，所有更改先在本机确认，重启科研枢纽后生效。",
            "Optionally let the lead agent hand self-contained work to different models or subagents. Cooperation is off by default; changes are confirmed locally and apply after SciNexus restarts.",
          ),
        }),
      ),
      makeElement(
        "div",
        { className: "coop-header-controls" },
        makeElement("span", {
          className: `coop-status-pill ${saved.enabled ? "is-on" : "is-off"}`,
          text: statusText,
        }),
        makeElement(
          "label",
          { className: "coop-beginner-toggle", attrs: { for: "coop-beginner" } },
          makeElement(
            "span",
            { className: "coop-beginner-copy" },
            makeElement("strong", { text: t("新手模式", "Beginner mode") }),
            makeElement("small", {
              id: "coop-beginner-desc",
              text: t("展开引导与角色分工说明", "Show guidance and role-hiring notes"),
            }),
          ),
          makeElement("span", { className: "coop-switch-wrap" }, beginnerInput),
        ),
      ),
    );
  }

  function selectScope(scope, { focusTab = false } = {}) {
    if (scope !== "global" && scope !== "project") return;
    if (state.scope === scope) {
      if (focusTab) focusByKey(`tab:${scope}`);
      return;
    }
    state.scope = scope;
    clearPendingPanels();
    clearNumericFields();
    state.saveError = "";
    paint({ preserveFocus: false });
    if (focusTab) focusByKey(`tab:${scope}`);
  }

  function buildTabs() {
    const tabs = [
      { id: "global", label: t("全局默认", "Global default") },
      { id: "project", label: t("当前项目覆盖", "Current project override") },
    ];
    const tablist = makeElement("div", {
      className: "coop-tabs",
      attrs: { role: "tablist", "aria-label": t("协作策略适用范围", "Cooperation scope") },
    });
    tabs.forEach((tab, index) => {
      const button = makeElement("button", {
        className: `coop-tab ${state.scope === tab.id ? "is-active" : ""}`,
        id: `coop-tab-${tab.id}`,
        text: tab.label,
        attrs: {
          type: "button",
          role: "tab",
          "aria-selected": state.scope === tab.id ? "true" : "false",
          "aria-controls": "coop-scope-panel",
          tabindex: state.scope === tab.id ? "0" : "-1",
        },
        dataset: { focus: `tab:${tab.id}` },
      });
      button.addEventListener("click", () => selectScope(tab.id, { focusTab: true }));
      button.addEventListener("keydown", (event) => {
        let targetIndex = null;
        if (event.key === "ArrowRight") targetIndex = (index + 1) % tabs.length;
        if (event.key === "ArrowLeft") targetIndex = (index - 1 + tabs.length) % tabs.length;
        if (event.key === "Home") targetIndex = 0;
        if (event.key === "End") targetIndex = tabs.length - 1;
        if (targetIndex === null) return;
        event.preventDefault();
        selectScope(tabs[targetIndex].id, { focusTab: true });
      });
      tablist.append(button);
    });
    return tablist;
  }

  function buildProjectSummaryCard(policy, heading) {
    const summary = summarizePolicy(policy, state.models, zh);
    return makeElement(
      "div",
      { className: "coop-summary-block" },
      makeElement("h3", { text: heading }),
      makeElement(
        "dl",
        { className: "coop-summary-list" },
        makeElement("div", {}, makeElement("dt", { text: t("状态", "Status") }), makeElement("dd", { text: summary.enabled ? t("开启", "On") : t("关闭", "Off") })),
        makeElement("div", {}, makeElement("dt", { text: t("预设", "Preset") }), makeElement("dd", { text: summary.preset })),
        makeElement("div", {}, makeElement("dt", { text: t("角色", "Roles") }), makeElement("dd", { text: summary.roles.map((role) => role.name).join(zh ? "、" : ", ") || t("未配置", "None") })),
        makeElement("div", {}, makeElement("dt", { text: t("并发 / 任务", "Parallel / tasks") }), makeElement("dd", { text: `${summary.maxParallel} / ${summary.maxTasks}` })),
        makeElement("div", {}, makeElement("dt", { text: t("预算软提醒", "Soft budget") }), makeElement("dd", { text: summary.budget })),
      ),
    );
  }

  function buildProjectBar() {
    if (!state.project) return null;
    const project = state.project;
    const actions = makeElement("div", { className: "coop-project-actions" });
    const changeButton = makeElement("button", {
      className: "button ghost coop-small-button",
      attrs: { type: "button" },
      dataset: { focus: "project-change" },
    });
    changeButton.append(icon("folder"), makeElement("span", { text: t("更换项目文件夹", "Choose another folder") }));
    changeButton.addEventListener("click", () => void chooseProjectFolder(changeButton));
    actions.append(changeButton);

    if (project.draft) {
      if (project.saved) {
        const remove = makeElement("button", {
          className: "button ghost coop-small-button",
          text: t("移除项目覆盖", "Remove project override"),
          attrs: { type: "button" },
          dataset: { focus: "project-remove" },
        });
        remove.addEventListener("click", () => {
          project.draft = null;
          clearPendingPanels();
          clearNumericFields();
          state.draftUndo.delete(activeKey());
          paint();
          focusByKey("project-keep-override");
        });
        actions.append(remove);
      } else {
        const cancel = makeElement("button", {
          className: "button ghost coop-small-button",
          text: t("取消这个项目覆盖", "Discard this project override"),
          attrs: { type: "button" },
          dataset: { focus: "project-cancel" },
        });
        cancel.addEventListener("click", () => {
          project.draft = null;
          clearPendingPanels();
          clearNumericFields();
          state.draftUndo.delete(activeKey());
          paint();
          focusByKey("project-enable");
        });
        actions.append(cancel);
      }
    }
    const badgeText =
      project.saved && project.draft
        ? t("项目覆盖已保存", "Project override saved")
        : project.saved && !project.draft
          ? t("待移除项目覆盖", "Removing project override")
          : project.draft
            ? t("新的项目覆盖尚未保存", "New project override, unsaved")
            : t("项目覆盖关闭", "Project override off");
    return makeElement(
      "div",
      { className: "coop-project-bar" },
      makeElement(
        "div",
        { className: "coop-project-identity" },
        makeElement("span", { className: "coop-project-label", text: t("项目范围", "Project scope") }),
        makeElement("code", { className: "coop-project-path", text: project.path }),
        makeElement("span", {
          className: `coop-scope-badge ${project.draft ? "is-on" : "is-off"}`,
          text: badgeText,
        }),
      ),
      actions,
    );
  }

  function buildProjectEmptyNoPath() {
    const panel = makeElement("section", {
      className: "coop-empty-panel",
      attrs: { "aria-labelledby": "coop-project-empty-title" },
    });
    panel.append(
      makeElement("span", { className: "coop-empty-icon", attrs: { "aria-hidden": "true" } }, icon("folder")),
      makeElement("h3", { id: "coop-project-empty-title", text: t("先选择一个项目文件夹", "Choose a project folder first") }),
      makeElement("p", {
        text: t(
          "当前没有打开的项目。项目覆盖默认关闭；选择文件夹后，可以只为这个项目设置独立策略，其他项目仍沿用全局默认。",
          "No project is currently open. Project overrides are off by default; choose a folder to give it its own strategy while other projects keep the global default.",
        ),
      }),
    );
    if (state.projectError) {
      panel.append(
        makeElement("p", { className: "notice error", attrs: { role: "alert" }, text: `${t("读取当前项目失败：", "Could not read the current project: ")}${state.projectError}` }),
      );
    }
    const button = makeElement("button", {
      className: "button primary",
      attrs: { type: "button" },
      dataset: { focus: "project-pick" },
    });
    button.append(icon("folder"), makeElement("span", { text: t("选择项目文件夹", "Choose project folder") }));
    button.addEventListener("click", () => void chooseProjectFolder(button));
    panel.append(makeElement("div", { className: "coop-empty-actions" }, button));
    return panel;
  }

  function buildProjectEmptyOff(project) {
    const panel = makeElement("section", {
      className: "coop-empty-panel",
      attrs: { "aria-labelledby": "coop-project-off-title" },
    });
    panel.append(
      makeElement("span", { className: "coop-empty-icon", attrs: { "aria-hidden": "true" } }, icon("shield")),
      makeElement("h3", { id: "coop-project-off-title", text: t("这个项目沿用全局策略", "This project inherits the global strategy") }),
      makeElement("p", {
        text: t(
          "项目覆盖默认关闭，没有为该项目保存专用策略。需要为当前项目单独开关、分工或限制时，再复制一份可编辑的项目策略。",
          "Project overrides are off by default, so this project has no saved strategy of its own. Copy an editable project strategy only if this project needs separate enablement, roles, or limits.",
        ),
      }),
      buildProjectSummaryCard(state.global.saved, t("当前生效的全局策略", "Current global strategy")),
    );
    const enable = makeElement("button", {
      className: "button primary",
      text: t("创建此项目的专用策略", "Create a project override"),
      attrs: { type: "button" },
      dataset: { focus: "project-enable" },
    });
    enable.addEventListener("click", () => {
      project.draft = clonePolicy(state.global.saved);
      clearPendingPanels();
      clearNumericFields();
      state.draftUndo.delete(activeKey());
      paint();
      focusByKey("enabled");
    });
    panel.append(makeElement("div", { className: "coop-empty-actions" }, enable));
    return panel;
  }

  function buildProjectPendingRemoval(project) {
    const panel = makeElement("section", {
      className: "coop-empty-panel is-warning",
      attrs: { "aria-labelledby": "coop-project-remove-title" },
    });
    panel.append(
      makeElement("span", { className: "coop-empty-icon", attrs: { "aria-hidden": "true" } }, icon("alert")),
      makeElement("h3", { id: "coop-project-remove-title", text: t("保存后将移除项目覆盖", "Save to remove the project override") }),
      makeElement("p", {
        text: t(
          "当前尚未修改本机设置。保存后，这个项目会恢复使用全局默认策略；也可以保留覆盖继续编辑。",
          "Nothing on this device has changed yet. Saving restores the global default for this project; you can also keep the override and continue editing.",
        ),
      }),
      buildProjectSummaryCard(project.saved, t("将被移除的项目策略", "Project strategy to remove")),
    );
    if (state.saveError) {
      panel.append(
        makeElement("p", {
          className: "notice error",
          attrs: { role: "alert" },
          text: `${t("保存失败：", "Save failed: ")}${state.saveError}`,
        }),
      );
    }
    const remove = makeElement("button", {
      className: "button primary",
      text: t("保存并移除项目覆盖", "Save and remove override"),
      attrs: { type: "button" },
      dataset: { focus: "project-remove-save" },
    });
    remove.addEventListener("click", () => void saveProjectRemoval(remove));
    const keep = makeElement("button", {
      className: "button",
      text: t("保留项目覆盖", "Keep the override"),
      attrs: { type: "button" },
      dataset: { focus: "project-keep-override" },
    });
    keep.addEventListener("click", () => {
      project.draft = clonePolicy(project.saved);
      clearPendingPanels();
      clearNumericFields();
      state.saveError = "";
      paint();
      focusByKey("enabled");
    });
    panel.append(makeElement("div", { className: "coop-empty-actions" }, remove, keep));
    return panel;
  }

  function buildGuide() {
    if (!state.beginner) return null;
    const items = [
      {
        title: t("确定范围", "Pick the scope"),
        text: t("全局默认或只覆盖当前项目；不创建项目覆盖时，项目沿用全局策略。", "Use the global default or override only the current project; projects without an override inherit the global strategy."),
      },
      {
        title: t("选预设、导入或说意图", "Choose, import, or describe"),
        text: t(
          "预设只提供可编辑起点；也可以导入 Model Coop 角色并预览，或先用一句话调整，再审核变更加以确认。",
          "Presets are editable starting points; preview an imported Model Coop role set, or describe an adjustment and review the diff before confirming.",
        ),
      },
      {
        title: t("检查后保存", "Review and save"),
        text: t(
          "默认关闭，可随时编辑或关闭；手动把并发或任务数设为 0 可取消对应上限。保存后重启科研枢纽才会生效。",
          "Off by default and editable or switchable at any time; set parallel or task limits to 0 explicitly to remove that cap. Saved changes apply after SciNexus restarts.",
        ),
      },
    ];
    return makeElement(
      "section",
      { className: "coop-guide", attrs: { "aria-labelledby": "coop-guide-title" } },
      makeElement("h3", { id: "coop-guide-title", text: t("三步配置协作", "Configure cooperation in three steps") }),
      makeElement(
        "ol",
        { className: "coop-guide-steps" },
        items.map((item) =>
          makeElement(
            "li",
            {},
            makeElement("strong", { text: item.title }),
            makeElement("span", { text: item.text }),
          ),
        ),
      ),
    );
  }

  function buildEnabledSection(scope) {
    const draft = scope.draft;
    const input = makeElement("input", {
      className: "switch-input",
      attrs: {
        type: "checkbox",
        role: "switch",
        "aria-label": t("启用多智能体协作", "Enable multi-agent collaboration"),
        "aria-describedby": "coop-enabled-desc",
      },
      dataset: { focus: "enabled" },
    });
    input.checked = draft.enabled;
    input.addEventListener("change", () => {
      draft.enabled = input.checked;
      draft.preset = syncPresetLabel(draft, state.models, zh).preset;
      noteManualEdit({ clearFields: false });
      paint();
    });
    return makeElement(
      "section",
      { className: "coop-section", attrs: { "aria-labelledby": "coop-enabled-title" } },
      makeElement(
        "div",
        { className: "coop-section-head" },
        makeElement(
          "div",
          { className: "coop-section-heading" },
          makeElement("h3", { id: "coop-enabled-title", text: t("启用协作", "Enable cooperation") }),
          makeElement("p", {
            id: "coop-enabled-desc",
            className: "coop-section-desc",
            text: t(
              "默认关闭。启用后，主智能体会在任务适合拆分时按下方角色、模型和上限分配子任务；可随时关闭或修改，不会因此自动安装东西或发起测试调用。",
              "Off by default. When enabled, the lead agent can assign suitable subtasks using the roles, models, and limits below. You can switch it off or edit it at any time; this does not install anything or start test calls.",
            ),
          }),
        ),
        makeElement(
          "div",
          { className: "coop-enabled-control" },
          input,
          makeElement("span", {
            className: `coop-enabled-state ${draft.enabled ? "is-on" : "is-off"}`,
            text: draft.enabled ? t("已开启", "On") : t("已关闭", "Off"),
            dataset: { region: "enabled-state" },
          }),
        ),
      ),
      makeElement(
        "div",
        { className: "coop-boundary-note" },
        makeElement("span", { className: "coop-boundary-icon", attrs: { "aria-hidden": "true" } }, icon("shield")),
        makeElement("p", {
          text: t(
            "边界：最大任务数是硬上限；美元预算只做软提醒。导入角色不会继承文件权限；启用后每次委派都会消耗相应模型配额或余额，本页不会调用模型或购买额度。",
            "Boundaries: max tasks is the hard limit; the USD budget is only a reminder. Imported roles never inherit file permissions; once enabled, each delegation consumes quota or balance from the selected services. This page never invokes a model or buys credit.",
          ),
        }),
      ),
    );
  }

  function buildRuntimeGuide() {
    const items = [
      {
        title: t("首检等待", "First check"),
        text: t(
          "首次检查取估时与 15 分钟中的较早者，未知估时按 15 分钟。到点先看成果，不代表失败，也不会自动关闭成员。",
          "With a known estimate, the first check is the earlier of the estimate and 15 minutes; an unknown estimate uses 15 minutes. A due check reviews results first; it never means failure or automatic closure.",
        ),
      },
      {
        title: t("阶段提醒", "Stage reminders"),
        text: t(
          "实际阶段优先按宿主开始时间、缺失时按派出计时。到点先看成果：约 1.25 倍优先增援，1.5 倍决定继续、减负或交接，2 倍原则上收窄或重派；外部等待或即将完成可继续。提醒不会自动停工、派发、关人或强制自检。",
          "Measure actual stages from host start time, falling back to dispatch time. Review results first: around 1.25× seek reinforcement; at 1.5× decide to continue, reduce scope, or hand off; at 2× normally narrow or reassign. External waits or near-completion may continue. Reminders never stop work, dispatch, close members, or force self-checks.",
        ),
      },
      {
        title: t("信号交接", "Signals and handoff"),
        text: t(
          "子体用 help 标出可独立分走的余项或阻塞，ready 放行明确稳定的部分（作者仍持写权），released 表示已停写交回，handoff 申请提前结束或交接。信号只是资料，不代表完成、验收或授权；主体在下一调度点处理，确认停写后才转派。",
          "Workers use help to flag the independently splittable remainder or blockers, ready to release a clearly stable part for downstream use (the author keeps write access), released to confirm writes have stopped, and handoff to request early completion or transfer. Signals are data, not completion, acceptance, or permission; the lead handles them at the next scheduling point and reassigns only after writes stop.",
        ),
      },
      {
        title: t("分工与写权", "Splitting and write ownership"),
        text: t(
          "先解除关键阻塞，只并行有净收益、可独立验收且互不冲突的单元；每个可变文件只留一名写入者，交接写权后才转派。按已交付文件和剩余依赖推进，不等第二次提醒；不按分钟硬拆，不为凑数、重复检查或试活派工。任务开头可写 [MC task=编号 eta=预计分钟 critical=1]，修订沿用编号，拆分余项标 from=原编号。",
          "Unblock the critical path first, then parallelize only units with net benefit that are independently verifiable and write-disjoint; keep one writer per mutable file and reassign only after ownership handoff. Advance from delivered files and remaining dependencies without waiting for a second reminder; never split by minutes, add workers to fill capacity, duplicate checks, or assign work just to probe. Tasks may start with [MC task=ID eta=minutes critical=1]; keep the ID for revisions and mark split-offs with from=source.",
        ),
      },
      {
        title: t("二次压缩回交", "Second-compaction handback"),
        text: t(
          "同一任务压缩计数到 2 时必须停下、写检查点并交回主体重拆，不能整块原样再派；补充、修订或续派不重置计数，只有新任务重新计数。",
          "When a task's compaction count reaches 2, stop, write a checkpoint, and hand back to the lead for re-splitting; never re-dispatch the whole block unchanged. Amendments, revisions, or continuation keep the count; only a new task resets it.",
        ),
      },
      {
        title: t("优先复用成员", "Reuse members first"),
        text: t(
          "完成、空闲、验收通过或失败都不会自动关闭成员；相关后续优先复用同模型、同档位且经当前宿主确认空闲可复用的原成员，续派沿用原组合。忙碌成员只收必要补充或纠偏，不叠加独立新任务；状态不明时保留原身份并核对，不凭 ID 盲目恢复或重建。",
          "Completion, idleness, acceptance, or failure never auto-closes a member. For related follow-up, reuse a confirmed-idle, reusable member on the same model and effort, keeping that combination. Busy members receive only essential clarification or redirection, never a new independent task; when status is unclear, retain the identity and verify instead of reviving or rebuilding from an ID alone.",
        ),
      },
      {
        title: t("等待与后台", "Waiting and background"),
        text: t(
          "可独立派出的子任务先用后台并行铺满，主体优先做关键路径上的步骤。只有剩余每一步都依赖运行中的子体才等待，不要反复查名册、短等待或用 shell sleep 空转；有新用户指令或子体异常、求援时先响应。后台完成会自动唤醒，结束回合前确认没有无人接管的运行中子体。",
          "Start all ready independent work in the background first while the lead handles critical-path steps. Wait only when every remaining step depends on running workers; avoid repeated roster checks, short waits, or shell-sleep polling. Respond first to new user instructions or worker blockers and help requests. Background completion wakes the lead; before ending a turn, confirm no running worker is left unowned.",
        ),
      },
    ];
    return makeElement(
      "details",
      { className: "coop-role-guide coop-runtime-guide", attrs: { open: state.beginner } },
      makeElement("summary", { text: t("运行节奏、压缩回交与复用", "Checks, compaction handback, and reuse") }),
      makeElement(
        "div",
        { className: "coop-role-guide-body" },
        makeElement("p", {
          className: "coop-inline-note",
          text: t(
            "进阶用法：可在消息首行写 [MC model=完整模型ID effort=档位 count=数量]，换行写任务。无档位的模型用 default。只对本轮生效，仍遵守你设置的并发和任务上限。",
            "Advanced: put [MC model=full-model-ID effort=level count=number] on the first line and the task below it. Use default only for models with no levels. This applies to one turn within your parallel and task limits.",
          ),
        }),
        makeElement(
          "dl",
          { className: "coop-runtime-list" },
          items.map((item) =>
            makeElement(
              "div",
              {},
              makeElement("dt", { text: item.title }),
              makeElement("dd", { text: item.text }),
            ),
          ),
        ),
      ),
    );
  }

  function intentExamples() {
    if (!state.models.length) {
      return zh
        ? ["开启协作", "最大并发 2，任务最多 6，预算 3 美元", "最大并发不限，任务不限，取消预算", "关闭协作"]
        : ["Enable cooperation", "Max parallel 2, max tasks 6, budget $3", "max parallel unlimited, max tasks unlimited, remove budget", "Turn off cooperation"];
    }
    const first = state.models[0];
    const second = state.models[1];
    const firstLabel = first ? first.name || first.id : "";
    const secondLabel = second ? second.name || second.id : "";
    const hasLocal = state.models.some(isLocalModel);
    if (zh) {
      const examples = ["开启协作，使用省钱预设"];
      if (first) {
        examples.push(second ? `把复核员换成 ${firstLabel}，备用 ${secondLabel}` : `把复核员换成 ${firstLabel}`);
        examples.push("把执行者档位设为高");
      }
      examples.push("最大并发 2，任务最多 6，预算 3 美元");
      if (hasLocal) examples.push("仅使用本地模型");
      if (examples.length < 5) examples.push("关闭协作");
      return examples.slice(0, 5);
    }
    const examples = ["Enable cooperation, use economy preset"];
    if (first) {
      examples.push(second ? `Assign reviewer to ${firstLabel}, backup ${secondLabel}` : `Assign reviewer to ${firstLabel}`);
      examples.push("Set implementer effort to high");
    }
    examples.push("Max parallel 2, max tasks 6, budget $3");
    if (hasLocal) examples.push("Local only");
    if (examples.length < 5) examples.push("Turn off cooperation");
    return examples.slice(0, 5);
  }

  function buildIntentSection(scope) {
    const textarea = makeElement("textarea", {
      className: "coop-intent-input",
      id: "coop-intent-input",
      attrs: {
        rows: "3",
        maxlength: "4000",
        spellcheck: "false",
        placeholder: t(
          "例如：开启协作，使用省钱预设，最大并发 2，任务最多 6，预算 3 美元；把复核员换成另一模型的名称。",
          "Example: enable cooperation, use economy preset, max parallel 2, max tasks 6, budget $3; assign reviewer to another model.",
        ),
        "aria-describedby": "coop-intent-help",
      },
      dataset: { focus: "intent-input" },
    });
    textarea.value = state.intentText;
    textarea.disabled = state.saving;
    textarea.addEventListener("input", () => {
      state.intentText = textarea.value;
      if (state.preview || state.intentError || state.intentInfo) {
        state.preview = null;
        state.intentError = "";
        state.intentInfo = "";
        renderIntentOutput();
      }
    });
    textarea.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        handleParseIntent();
      }
    });

    const parseButton = makeElement("button", {
      className: "button primary",
      attrs: { type: "button" },
      dataset: { focus: "intent-parse" },
    });
    parseButton.append(makeElement("span", { text: t("生成变更预览", "Preview changes") }));
    parseButton.disabled = state.saving || hasFieldErrors();
    parseButton.addEventListener("click", handleParseIntent);

    const examples = makeElement("div", { className: "coop-example-list" });
    examples.append(makeElement("span", { className: "coop-example-label", text: t("示例", "Examples") }));
    intentExamples().forEach((example, index) => {
      const chip = makeElement("button", {
        className: "coop-chip",
        text: example,
        attrs: { type: "button" },
        dataset: { focus: `intent-example:${index}` },
      });
      chip.addEventListener("click", () => {
        state.intentText = example;
        state.preview = null;
        state.intentError = "";
        state.intentInfo = "";
        const input = root.querySelector("#coop-intent-input");
        if (input instanceof HTMLTextAreaElement) {
          input.value = example;
          input.focus();
        }
        renderIntentOutput();
      });
      examples.append(chip);
    });

    return makeElement(
      "section",
      { className: "coop-section", attrs: { "aria-labelledby": "coop-intent-title" } },
      makeElement(
        "div",
        { className: "coop-section-head" },
        makeElement(
          "div",
          { className: "coop-section-heading" },
          makeElement("h3", { id: "coop-intent-title", text: t("用一句话调整", "Adjust in one sentence") }),
          makeElement("p", {
            id: "coop-intent-help",
            className: "coop-section-desc",
            text: t(
              "使用本机中英文规则解析常见意图，不调用模型，也不产生费用。先生成可审核的变更预览，再确认到编辑区；未理解的内容会明确说明且不改动配置。",
              "Common Chinese and English intents are parsed locally by rules; no model is called and no cost is incurred. Preview changes first, then confirm into the editor. Unrecognized text is called out and changes nothing.",
            ),
          }),
        ),
      ),
      makeElement(
        "div",
        { className: "coop-section-body" },
        makeElement("label", { className: "sr-only", attrs: { for: "coop-intent-input" }, text: t("自然语言调整", "Natural-language adjustment") }),
        textarea,
        makeElement(
          "div",
          { className: "coop-intent-tools" },
          parseButton,
          makeElement("span", { className: "coop-key-hint", text: t("Ctrl + Enter 也可生成预览", "Ctrl + Enter also previews") }),
        ),
        examples,
        makeElement("div", { attrs: { "data-region": "intent-output" } }),
      ),
    );
  }

  function buildPresetSection() {
    const draft = activeScope().draft;
    const localAvailable = state.models.some(isLocalModel);
    const noModels = state.models.length === 0;
    const grid = makeElement("div", {
      className: "coop-presets",
      attrs: { role: "radiogroup", "aria-label": t("协作预设", "Cooperation presets") },
    });
    PRESET_IDS.forEach((preset) => {
      const unavailable = noModels && preset !== "custom" ? true : preset === "local" && !localAvailable;
      const selected = draft.preset === preset;
      const radio = makeElement("input", {
        className: "coop-preset-radio",
        attrs: {
          type: "radio",
          name: "coop-preset",
          value: preset,
          "aria-label": presetName(preset, zh),
          "aria-describedby": `coop-preset-desc-${preset}`,
        },
        dataset: { focus: `preset:${preset}` },
      });
      radio.checked = selected;
      radio.disabled = unavailable || state.saving;
      radio.addEventListener("change", () => {
        if (!radio.checked) return;
        const next = applyPreset(draft, preset, state.models, zh);
        if (!next) {
          ctx.notify(t("无法应用这个预设。", "Could not apply this preset."));
          return;
        }
        adjustScopeDraft(next, { clearFields: true });
        paint();
      });
      let meta = presetLimitsLabel(preset, zh);
      if (unavailable) {
        meta = preset === "local"
          ? t("未检测到本地或自托管模型", "No local or self-hosted model detected")
          : t("先接入至少一个模型", "Connect at least one model first");
      }
      const tile = makeElement(
        "label",
        {
          className: `coop-preset ${selected ? "is-selected" : ""} ${unavailable ? "is-disabled" : ""}`,
          attrs: { "data-preset": preset },
        },
        radio,
        makeElement(
          "span",
          { className: "coop-preset-copy" },
          makeElement("span", { className: "coop-preset-name", text: presetName(preset, zh) }),
          makeElement("span", {
            className: "coop-preset-desc",
            id: `coop-preset-desc-${preset}`,
            text: presetDescription(preset, zh),
          }),
          makeElement("span", { className: "coop-preset-meta", text: meta }),
        ),
      );
      grid.append(tile);
    });

    const body = makeElement(
      "div",
      { className: "coop-section-body" },
      makeElement("p", {
        className: "coop-inline-note",
        text: t(
          "预设只根据已接入模型的名称、档位与本地特征给出可编辑起点，不代表价格或质量实测；任何模型选择都可以在下方逐项修改。",
          "Presets are editable starting points inferred from connected model names, effort tiers, and local traits. They are not price or quality measurements; every model choice can be changed below.",
        ),
      }),
      grid,
    );
    if (noModels) {
      const goModels = makeElement("button", {
        className: "button",
        text: t("前往模型页", "Open Models"),
        attrs: { type: "button" },
      });
      goModels.addEventListener("click", () => ctx.go("models"));
      body.append(
        makeElement(
          "div",
          { className: "coop-empty-inline" },
          makeElement("span", {
            text: t(
              "当前没有已接入模型。可以先关闭协作保存，或先到“模型”页接入模型再选择预设。",
              "No models are connected yet. Save a disabled strategy for now, or connect a model on the Models page before choosing a preset.",
            ),
          }),
          goModels,
        ),
      );
    }
    return makeElement(
      "section",
      { className: "coop-section", attrs: { "aria-labelledby": "coop-preset-title" } },
      makeElement(
        "div",
        { className: "coop-section-head" },
        makeElement(
          "div",
          { className: "coop-section-heading" },
          makeElement("h3", { id: "coop-preset-title", text: t("选择预设起点", "Choose a starting preset") }),
          makeElement("p", {
            className: "coop-section-desc",
            text: t(
              "省钱、均衡、质量优先、仅本地等只是配置模板；切换预设会重排角色与上限，仍可继续自定义。",
              "Economy, balanced, quality-first, and local-only are configuration templates. Switching rewrites roles and limits, and everything remains editable.",
            ),
          }),
        ),
      ),
      body,
    );
  }

  function roleImportErrorMessage(code) {
    if (code === "unmatched") {
      return t(
        "文件中的条目没有可直接匹配到当前已连接模型的角色。未接入或档位不兼容的条目已跳过，其标识不会显示或保存；请先到“模型”页接入模型，或改选包含已接入角色的文件。",
        "No entry in the file maps to a role using a currently connected model. Unmatched or effort-incompatible entries were skipped without showing or saving their identifiers; connect models on the Models page first or choose a file with connected roles.",
      );
    }
    if (code === "invalid") {
      return t(
        "无法读取或识别这份 Model Coop 角色文件，未修改任何设置。",
        "Could not read or recognize this Model Coop role file; nothing was changed.",
      );
    }
    return t("读取角色失败，未修改任何设置。", "Could not read roles; nothing was changed.");
  }

  function buildRoleImportErrorPanel(message) {
    const dismiss = makeElement("button", {
      className: "link-button",
      text: t("关闭提示", "Dismiss"),
      attrs: { type: "button" },
      dataset: { focus: "role-import-dismiss" },
    });
    dismiss.disabled = state.saving;
    dismiss.addEventListener("click", () => {
      state.roleImport = null;
      paint();
      focusByKey("import-roles");
    });
    return makeElement(
      "section",
      {
        className: "coop-role-import-panel is-error",
        attrs: { role: "region", "aria-labelledby": "coop-role-import-error-title" },
      },
      makeElement(
        "div",
        { className: "coop-section-head" },
        makeElement(
          "div",
          { className: "coop-section-heading" },
          makeElement("h4", {
            id: "coop-role-import-error-title",
            text: t("无法导入角色", "Could not import roles"),
            attrs: { tabindex: "-1" },
            dataset: { focus: "role-import-heading" },
          }),
          makeElement("p", { className: "notice error", attrs: { role: "alert" }, text: message }),
        ),
        dismiss,
      ),
    );
  }

  function buildRoleImportRow(item, index) {
    const idBase = `coop-role-import-${index}`;
    const model = modelById(state.models, item.modelChoice);
    const include = makeElement("input", {
      attrs: { type: "checkbox", id: `${idBase}-include` },
      dataset: { focus: `role-import:${index}:include` },
    });
    include.checked = item.selected === true;
    include.disabled = state.saving || state.roleImporting;
    include.addEventListener("change", () => {
      item.selected = include.checked;
      paint();
      focusByKey(`role-import:${index}:include`);
    });

    const modelSelect = makeElement("select", {
      id: `${idBase}-model`,
      attrs: { "aria-describedby": `${idBase}-model-meta` },
      dataset: { focus: `role-import:${index}:model` },
    });
    modelSelect.append(
      makeElement("option", {
        text: state.models.length ? t("请选择已接入模型…", "Choose a connected model…") : t("暂无已接入模型", "No connected models"),
        attrs: { value: "" },
      }),
    );
    for (const candidate of state.models) {
      modelSelect.append(
        makeElement("option", {
          text: formatModelLabel(candidate.id, state.models),
          attrs: { value: candidate.id },
        }),
      );
    }
    modelSelect.value = model ? model.id : "";
    modelSelect.disabled = state.saving || state.roleImporting || !item.selected || state.models.length === 0;
    modelSelect.addEventListener("change", () => {
      updateImportedRoleModel(item, modelSelect.value, state.models);
      paint();
      focusByKey(`role-import:${index}:model`);
    });

    const efforts = model ? sortEffortsForModel(model) : [];
    const originalEffortLabel = item.originalEffort
      ? formatEffort(item.originalEffort, zh)
      : t("未填写", "not set");
    const effortSelect = makeElement("select", {
      id: `${idBase}-effort`,
      attrs: { "aria-describedby": `${idBase}-effort-meta` },
      dataset: { focus: `role-import:${index}:effort` },
    });
    let effortValue = IMPORT_EFFORT_UNRESOLVED;
    if (!model) {
      effortSelect.append(
        makeElement("option", {
          text: t("先选择已接入模型", "Choose a connected model first"),
          attrs: { value: IMPORT_EFFORT_UNRESOLVED },
        }),
      );
      effortSelect.disabled = true;
    } else if (!efforts.length) {
      if (!item.effortResolved) {
        effortSelect.append(
          makeElement("option", {
            text: t(`原档位“${originalEffortLabel}”无对应档位，请手动确认`, `Original tier “${originalEffortLabel}” has no match; confirm manually`),
            attrs: { value: IMPORT_EFFORT_UNRESOLVED },
          }),
        );
      }
      effortSelect.append(
        makeElement("option", {
          text: t("无档位（清空原档位）", "No effort tiers (clear original)"),
          attrs: { value: IMPORT_EFFORT_CLEAR },
        }),
      );
      effortValue = item.effortResolved ? IMPORT_EFFORT_CLEAR : IMPORT_EFFORT_UNRESOLVED;
      effortSelect.value = effortValue;
      effortSelect.disabled = state.saving || state.roleImporting || !item.selected;
    } else {
      if (!item.effortResolved) {
        effortSelect.append(
          makeElement("option", {
            text: t(`原档位“${originalEffortLabel}”未匹配，请手动选择`, `Original tier “${originalEffortLabel}” did not match; choose manually`),
            attrs: { value: IMPORT_EFFORT_UNRESOLVED },
          }),
        );
      }
      for (const effort of efforts) {
        effortSelect.append(
          makeElement("option", {
            text: `${formatEffort(effort, zh)} (${effort})`,
            attrs: { value: effort },
          }),
        );
      }
      effortValue = item.effortResolved ? item.effortChoice : IMPORT_EFFORT_UNRESOLVED;
      effortSelect.value = effortValue;
      effortSelect.disabled = state.saving || state.roleImporting || !item.selected;
    }
    effortSelect.addEventListener("change", () => {
      if (effortSelect.value === IMPORT_EFFORT_UNRESOLVED) return;
      if (effortSelect.value === IMPORT_EFFORT_CLEAR) {
        item.effortChoice = "";
        item.effortResolved = true;
      } else {
        item.effortChoice = effortSelect.value;
        item.effortResolved = true;
      }
      paint();
      focusByKey(`role-import:${index}:effort`);
    });

    const backupSelect = makeElement("select", {
      id: `${idBase}-backup`,
      attrs: { "aria-describedby": `${idBase}-backup-meta` },
      dataset: { focus: `role-import:${index}:backup` },
    });
    backupSelect.append(makeElement("option", { text: t("无备用模型", "No backup model"), attrs: { value: "" } }));
    for (const candidate of state.models) {
      backupSelect.append(
        makeElement("option", {
          text: formatModelLabel(candidate.id, state.models),
          attrs: { value: candidate.id },
        }),
      );
    }
    backupSelect.value = modelById(state.models, item.backupChoice) ? item.backupChoice : "";
    backupSelect.disabled = state.saving || state.roleImporting || !item.selected || state.models.length === 0;
    backupSelect.addEventListener("change", () => {
      item.backupChoice = backupSelect.value;
      item.droppedBackup = false;
      paint();
      focusByKey(`role-import:${index}:backup`);
    });

    const modelMeta = !model
      ? item.droppedModel
        ? t("原主模型未接入，其标识未保留；请手动选择当前已接入模型。", "The original primary is not connected and its identifier was dropped; choose a connected model manually.")
        : t("仅可选择当前已接入模型。", "Only currently connected models can be selected.")
      : modelCapabilities(model, zh).join(" · ") || t("已接入模型", "Connected model");
    const effortMeta = !model
      ? t("选择主模型后仍需手动确认兼容档位。", "Choose a primary model, then confirm a compatible tier manually.")
      : !item.effortResolved
        ? t("不会自动改成其他档位；手动选择后才可导入。", "It is never mapped to another tier automatically; choose one explicitly before importing.")
        : !efforts.length
          ? item.originalEffort
            ? t("已由你手动确认清空原档位。", "You explicitly confirmed clearing the original tier.")
            : t("此模型不提供推理档位。", "This model exposes no effort tiers.")
          : t("仅可选该模型列出的档位。", "Only tiers listed by this model are available.");
    const backupMeta =
      item.droppedBackup && !item.backupChoice
        ? t("原备用模型未接入，已留空（可选）；不会自动替换。", "The original backup is not connected and was left blank (optional); it is never replaced automatically.")
        : item.backupChoice
          ? t("主模型不可用时的备选，可选。", "Optional fallback when the primary is unavailable.")
          : t("不设置备用模型。", "No backup model selected.");

    return makeElement(
      "div",
      {
        className: `coop-role-import-row ${item.selected ? "" : "is-excluded"}`,
        attrs: { role: "group", "aria-labelledby": `${idBase}-name` },
      },
      makeElement(
        "div",
        { className: "coop-role-import-head" },
        makeElement(
          "label",
          { className: "coop-role-import-check", attrs: { for: `${idBase}-include` } },
          include,
          makeElement("span", { className: "coop-role-import-name", id: `${idBase}-name`, text: item.name }),
          makeElement("span", {
            className: "coop-role-import-mark",
            text: item.selected ? t("将导入", "Included") : t("已跳过", "Skipped"),
          }),
        ),
        item.droppedModel && !model
          ? makeElement("span", { className: "coop-role-import-flag", text: t("原模型未接入", "Original model not connected") })
          : null,
      ),
      makeElement("p", {
        className: "coop-role-import-desc",
        text: item.description || t("（文件未提供职责说明）", "(No responsibility description in the file)"),
      }),
      makeElement(
        "div",
        { className: "coop-role-import-grid" },
        makeElement(
          "div",
          { className: "coop-field" },
          makeElement("label", { attrs: { for: `${idBase}-model` }, text: t("主模型（仅已接入）", "Primary model (connected only)") }),
          modelSelect,
          makeElement("span", { className: "coop-field-meta", id: `${idBase}-model-meta`, text: modelMeta }),
        ),
        makeElement(
          "div",
          { className: "coop-field" },
          makeElement("label", { attrs: { for: `${idBase}-effort` }, text: t("推理档位（手动确认）", "Effort (explicit choice)") }),
          effortSelect,
          makeElement("span", { className: "coop-field-meta", id: `${idBase}-effort-meta`, text: effortMeta }),
        ),
        makeElement(
          "div",
          { className: "coop-field" },
          makeElement("label", { attrs: { for: `${idBase}-backup` }, text: t("备用模型（仅已接入）", "Backup model (connected only)") }),
          backupSelect,
          makeElement("span", { className: "coop-field-meta", id: `${idBase}-backup-meta`, text: backupMeta }),
        ),
      ),
    );
  }

  function buildRoleImportPanel() {
    const imported = state.roleImport;
    if (!imported) return null;
    if (imported.status === "error") return buildRoleImportErrorPanel(roleImportErrorMessage(imported.code));
    const scope = activeScope();
    if (!scope?.draft) return null;
    const preview = buildImportedRolePolicy(imported.roles, state.models, zh, scope.draft, {
      uncapped: imported.uncapped === true,
    });
    const selectedCount = imported.roles.filter((role) => role.selected).length;
    const panel = makeElement("section", {
      className: "coop-role-import-panel",
      attrs: { role: "region", "aria-labelledby": "coop-role-import-title" },
    });
    panel.append(
      makeElement(
        "div",
        { className: "coop-section-head" },
        makeElement(
          "div",
          { className: "coop-section-heading" },
          makeElement("h4", {
            id: "coop-role-import-title",
            text: t("Model Coop 角色导入预览（尚未保存）", "Model Coop role import preview (not saved yet)"),
            attrs: { tabindex: "-1" },
            dataset: { focus: "role-import-heading" },
          }),
          makeElement("p", {
            className: "coop-section-desc",
            text: t(
              "主进程只读解析文件并返回角色字段。下方只选用当前已接入的主模型与备用模型；应用前不会改动编辑区，也不会启用或保存协作。",
              "The main process parses the file read-only and returns role fields. Only currently connected primary and backup models are used below; nothing in the editor changes, and cooperation is neither enabled nor saved until you confirm and save.",
            ),
          }),
        ),
      ),
    );
    const body = makeElement("div", { className: "coop-section-body" });
    if (imported.code === "unmatched") {
      body.append(makeElement("p", { className: "notice warning", attrs: { role: "status" }, text: roleImportErrorMessage("unmatched") }));
    }
    if (imported.skipped > 0) {
      body.append(
        makeElement("p", {
          className: "notice warning",
          text: t(
            `已跳过 ${imported.skipped} 个未匹配、档位不兼容或格式不完整的条目；只显示可预览的角色字段，不保留私人模型、路径或凭据。`,
            `Skipped ${imported.skipped} unmatched, effort-incompatible, or incomplete entr${imported.skipped === 1 ? "y" : "ies"}; only previewable role fields are shown, with no private model identifiers, paths, or credentials retained.`,
          ),
        }),
      );
    }
    if (state.models.length === 0) {
      const goModels = makeElement("button", {
        className: "button",
        text: t("前往模型页", "Open Models"),
        attrs: { type: "button" },
      });
      goModels.addEventListener("click", () => ctx.go("models"));
      body.append(
        makeElement(
          "div",
          { className: "coop-empty-inline" },
          makeElement("span", {
            text: t("当前没有已接入模型，无法导入角色。请先接入至少一个模型。", "No models are connected yet, so roles cannot be imported. Connect at least one model first."),
          }),
          goModels,
        ),
      );
    }
    body.append(
      makeElement(
        "div",
        { className: "coop-role-import-boundaries" },
        makeElement(
          "p",
          { className: "coop-boundary-note" },
          makeElement("span", { className: "coop-boundary-icon", attrs: { "aria-hidden": "true" } }, icon("shield")),
          makeElement(
            "div",
            {},
            makeElement("strong", { text: t("仅选用已连接模型", "Connected models only") }),
            makeElement("span", {
              text: t(
                "未接入的主模型或备用模型不会写入设置，也不显示原模型标识；需要你在下拉框中手动选择当前已接入模型。",
                "Unmatched primary or backup models are never written to settings or shown by identifier; choose a currently connected model from the lists.",
              ),
            }),
          ),
        ),
        makeElement(
          "p",
          { className: "coop-boundary-note" },
          makeElement("span", { className: "coop-boundary-icon", attrs: { "aria-hidden": "true" } }, icon("shield")),
          makeElement(
            "div",
            {},
            makeElement("strong", { text: t("权限不随文件导入", "Permissions do not travel with the file") }),
            makeElement("span", {
              text: t(
                "只带入角色名称、职责、模型、档位和备用模型；工具权限、目录权限、密钥和其他设置保持当前状态。",
                "Only role names, responsibilities, models, efforts, and backups are brought in. Tool permissions, folder access, credentials, and other settings keep their current values.",
              ),
            }),
          ),
        ),
        makeElement(
          "p",
          { className: "coop-boundary-note is-quota" },
          makeElement("span", { className: "coop-boundary-icon", attrs: { "aria-hidden": "true" } }, icon("alert")),
          makeElement(
            "div",
            {},
            makeElement("strong", { text: t("配额与费用影响", "Quota and cost impact") }),
            makeElement("span", {
              text: t(
                "导入不会自动启用。启用后每次委派都会调用对应模型，消耗其服务配额或余额，可能产生费用；取消上限会放大批量消耗。",
                "Importing never enables cooperation. Once enabled, each delegation calls the selected model, consumes its service quota or balance, and may incur charges; removing limits can amplify batch consumption.",
              ),
            }),
          ),
        ),
      ),
    );
    if (imported.roles.length) {
      const selectAll = makeElement("button", {
        className: "link-button",
        text: t("全选", "Select all"),
        attrs: { type: "button" },
        dataset: { focus: "role-import-select-all" },
      });
      selectAll.disabled = state.saving;
      selectAll.addEventListener("click", () => {
        imported.roles.forEach((role) => {
          role.selected = true;
        });
        paint();
        focusByKey("role-import-select-all");
      });
      const selectNone = makeElement("button", {
        className: "link-button",
        text: t("全部不选", "Select none"),
        attrs: { type: "button" },
        dataset: { focus: "role-import-select-none" },
      });
      selectNone.disabled = state.saving;
      selectNone.addEventListener("click", () => {
        imported.roles.forEach((role) => {
          role.selected = false;
        });
        paint();
        focusByKey("role-import-select-none");
      });
      body.append(
        makeElement(
          "div",
          { className: "coop-role-import-toolbar" },
          makeElement("span", {
            text: t(`已选择 ${selectedCount} / ${imported.roles.length} 个角色`, `${selectedCount} of ${imported.roles.length} roles selected`),
            attrs: { "aria-live": "polite" },
          }),
          makeElement("div", { className: "coop-role-import-toolbar-actions" }, selectAll, selectNone),
        ),
      );
      const list = makeElement("div", { className: "coop-role-import-list" });
      imported.roles.forEach((role, index) => list.append(buildRoleImportRow(role, index)));
      body.append(list);
    } else {
      body.append(
        makeElement("p", {
          className: "notice warning",
          attrs: { role: "status" },
          text: t("这份文件没有可导入的角色。未修改任何设置。", "This file contains no importable roles; nothing was changed."),
        }),
      );
    }

    const keepInput = makeElement("input", {
      attrs: { type: "radio", name: "coop-role-import-limits", value: "keep" },
      dataset: { focus: "role-import-limits-keep" },
    });
    keepInput.checked = !imported.uncapped;
    keepInput.disabled = state.saving;
    keepInput.addEventListener("change", () => {
      if (!keepInput.checked) return;
      imported.uncapped = false;
      paint();
      focusByKey("role-import-limits-keep");
    });
    const uncappedInput = makeElement("input", {
      attrs: { type: "radio", name: "coop-role-import-limits", value: "uncapped" },
      dataset: { focus: "role-import-limits-uncapped" },
    });
    uncappedInput.checked = imported.uncapped === true;
    uncappedInput.disabled = state.saving;
    uncappedInput.addEventListener("change", () => {
      if (!uncappedInput.checked) return;
      imported.uncapped = true;
      paint();
      focusByKey("role-import-limits-uncapped");
    });
    body.append(
      makeElement(
        "fieldset",
        { className: "coop-role-import-limits" },
        makeElement("legend", { text: t("导入后的上限处理", "Limits after import") }),
        makeElement(
          "label",
          { className: `coop-role-import-choice ${!imported.uncapped ? "is-selected" : ""}` },
          keepInput,
          makeElement(
            "span",
            {},
            makeElement("strong", {
              text: t(
                `保留当前上限（并发 ${formatLimit(scope.draft.maxParallel, zh)}，任务 ${formatLimit(scope.draft.maxTasks, zh)}）`,
                `Keep current limits (${formatLimit(scope.draft.maxParallel, zh)} parallel, ${formatLimit(scope.draft.maxTasks, zh)} tasks)`,
              ),
            }),
            makeElement("small", {
              text: t("沿用编辑区当前的并发与任务数上限。", "Uses the editor's current parallel and total task limits."),
            }),
          ),
        ),
        makeElement(
          "label",
          { className: `coop-role-import-choice ${imported.uncapped ? "is-selected" : ""}` },
          uncappedInput,
          makeElement(
            "span",
            {},
            makeElement("strong", { text: t("取消上限（并发 0，任务 0）", "Remove limits (0 parallel, 0 tasks)") }),
            makeElement("small", {
              text: t(
                "不额外限制并发或累计任务数；可能同时启动多个子体，快速消耗配额与费用。仅在你手动选择后生效。",
                "No extra parallel or total-task cap; many agents may start at once and consume quota and budget quickly. Applies only when you choose it explicitly.",
              ),
            }),
          ),
        ),
      ),
    );

    const allErrors = [...preview.errors, ...(preview.validation?.errors || [])];
    if (allErrors.length) {
      const block = makeElement("div", {
        className: "notice error coop-role-import-issues",
        attrs: { role: "alert" },
      });
      block.append(makeElement("strong", { text: t("还不能导入所选角色", "Resolve these items before importing") }));
      const list = makeElement("ul", {});
      for (const message of allErrors) list.append(makeElement("li", { text: message }));
      block.append(list);
      body.append(block);
    }
    if (preview.validation?.warnings?.length) {
      const warnings = makeElement("div", { className: "notice warning coop-role-import-issues" });
      warnings.append(makeElement("strong", { text: t("导入后提醒", "Notes after import") }));
      const list = makeElement("ul", {});
      preview.validation.warnings.slice(0, 4).forEach((warning) => list.append(makeElement("li", { text: warning.text })));
      if (preview.validation.warnings.length > 4) {
        list.append(makeElement("li", { text: t(`另有 ${preview.validation.warnings.length - 4} 条提醒`, `${preview.validation.warnings.length - 4} more note(s)`) }));
      }
      warnings.append(list);
      body.append(warnings);
    }
    const apply = makeElement("button", {
      className: "button primary",
      text: t("导入所选角色到编辑区", "Import selected roles into editor"),
      attrs: { type: "button" },
      dataset: { focus: "role-import-apply" },
    });
    apply.disabled = !preview.canApply || state.saving || state.roleImporting;
    apply.addEventListener("click", handleApplyRoleImport);
    const cancel = makeElement("button", {
      className: "button ghost",
      text: t("取消导入", "Cancel import"),
      attrs: { type: "button" },
      dataset: { focus: "role-import-cancel" },
    });
    cancel.disabled = state.saving;
    cancel.addEventListener("click", handleCancelRoleImport);
    body.append(
      makeElement("div", { className: "coop-import-actions" }, apply, cancel),
      makeElement("p", {
        className: "coop-preview-footnote",
        text: t(
          "确认只会更新编辑区并保持协作关闭，不会写入本机；应用后仍可编辑、关闭协作或调整上限，只有点击底部“保存设置”才会保存。",
          "Confirming only updates the editor and keeps cooperation off; nothing is written locally. You can still edit, switch it off, or change limits afterward; use “Save settings” at the bottom to save.",
        ),
      }),
    );
    panel.append(body);
    return panel;
  }

  function buildRoleGuide() {
    return makeElement(
      "details",
      { className: "coop-role-guide", attrs: { open: state.beginner } },
      makeElement("summary", { text: t("角色职责与分配指导", "Role duties and assignment guidance") }),
      makeElement(
        "div",
        { className: "coop-role-guide-body" },
        makeElement(
          "dl",
          { className: "coop-duty-list" },
          makeElement("div", {}, makeElement("dt", { text: t("调研员", "Researcher") }), makeElement("dd", { text: t("检索资料、提取证据、保留来源；交付可核查材料，不替执行者下结论。", "Finds sources, extracts evidence, and cites it; returns verifiable material without writing conclusions for the implementer.") })),
          makeElement("div", {}, makeElement("dt", { text: t("执行者", "Implementer") }), makeElement("dd", { text: t("编程、计算与数据处理；同一可变文件只保留一个写入者。", "Writes code, runs calculations, and handles data; one writer per mutable file.") })),
          makeElement("div", {}, makeElement("dt", { text: t("复核员", "Reviewer") }), makeElement("dd", { text: t("独立核对关键事实、计算和实现；尽量换一个模型，不重复执行者工作。", "Independently checks key facts, calculations, and code; use a different model where possible and do not repeat execution.") })),
          makeElement("div", {}, makeElement("dt", { text: t("写作整合", "Synthesizer") }), makeElement("dd", { text: t("把已核验的材料组织成报告或文档；不补写未经验证的结论。", "Turns verified material into reports or documents without inventing unverified claims.") })),
        ),
        makeElement(
          "ul",
          { className: "coop-guidance-list" },
          makeElement("li", { text: t("可独立验收的子问题才交给子体；根主体保留目标、接口、取舍与最终整合。", "Delegate only subtasks that can be checked independently; the lead keeps goals, interfaces, tradeoffs, and integration.") }),
          makeElement("li", { text: t("超过并发或任务上限就排队或停止，不要为凑并发重复派同一件工作。", "Queue or stop at the concurrency/task limits; never duplicate work to fill capacity.") }),
          makeElement("li", { text: t("关键结论交给不同模型的复核员；上一轮未结束时不要给同一成员叠加新任务。", "Give critical conclusions to a reviewer on another model; do not pile a second task onto a busy member.") }),
        ),
      ),
    );
  }

  function modelOptionsFor(select, current, { emptyLabel, allowEmpty = false } = {}) {
    if (allowEmpty) {
      const emptyOption = makeElement("option", { text: emptyLabel, attrs: { value: MODEL_REFS_NONE } });
      select.append(emptyOption);
    }
    if (current && !modelById(state.models, current)) {
      const missing = makeElement("option", {
        text: `${current} ${t("（未接入）", "(not connected)")}`,
        attrs: { value: current },
      });
      select.append(missing);
    } else if (!current && !allowEmpty) {
      select.append(
        makeElement("option", {
          text: state.models.length ? t("请选择模型", "Choose a model") : t("暂无已接入模型", "No connected models"),
          attrs: { value: "" },
        }),
      );
    }
    for (const model of state.models) {
      select.append(
        makeElement("option", {
          text: formatModelLabel(model.id, state.models),
          attrs: { value: model.id },
        }),
      );
    }
    select.value = current || "";
  }

  function roleWarnings(role) {
    const notes = [];
    const model = modelById(state.models, role.model);
    if (role.model && !model && state.modelsLoaded) {
      notes.push(t("主模型未接入，请重新选择。", "Primary model is not connected."));
    }
    if (model && role.effort && normalizeEfforts(model).length && !normalizeEfforts(model).includes(role.effort)) {
      notes.push(t("当前档位不适用于这个模型。", "This effort tier is not available for this model."));
    }
    if (role.backup) {
      const backup = modelById(state.models, role.backup);
      if (backup && backup.id === role.model) {
        notes.push(t("备用模型与主模型相同，不能提供独立回退。", "Backup equals the primary model and adds no fallback."));
      } else if (!backup && state.modelsLoaded) {
        notes.push(t("备用模型未接入，请重新选择或清除。", "Backup model is not connected."));
      } else if (backup && !supportsRoleEffort(backup, role.effort)) {
        notes.push(t("备用模型与当前档位不匹配，暂时无法使用。请换一个或清除备用模型。", "Backup effort mismatch. Choose a compatible backup or clear it."));
      }
    }
    return notes;
  }

  function buildRoleRow(role, index, count) {
    const idBase = `coop-role-${index}`;
    const nameInput = makeElement("input", {
      id: `${idBase}-name`,
      attrs: { type: "text", maxlength: "40", autocomplete: "off" },
      dataset: { focus: `role:${index}:name` },
    });
    nameInput.value = role.name;
    nameInput.disabled = state.saving;
    nameInput.addEventListener("input", () => {
      const scope = activeScope();
      const target = scope?.draft?.roles?.[index];
      if (!target) return;
      target.name = nameInput.value;
      noteManualEdit();
      scope.draft = syncPresetLabel(scope.draft, state.models, zh);
      refreshDynamic();
    });

    const descInput = makeElement("textarea", {
      id: `${idBase}-description`,
      attrs: { rows: "2", maxlength: "240", spellcheck: "false" },
      dataset: { focus: `role:${index}:description` },
    });
    descInput.value = role.description;
    descInput.disabled = state.saving;
    descInput.addEventListener("input", () => {
      const scope = activeScope();
      if (!scope?.draft?.roles?.[index]) return;
      scope.draft.roles[index].description = descInput.value;
      noteManualEdit();
      scope.draft = syncPresetLabel(scope.draft, state.models, zh);
      refreshDynamic();
    });

    const modelSelect = makeElement("select", {
      id: `${idBase}-model`,
      attrs: { "aria-describedby": `${idBase}-model-meta` },
      dataset: { focus: `role:${index}:model` },
    });
    modelOptionsFor(modelSelect, role.model);
    modelSelect.disabled = state.saving || (state.models.length === 0 && !role.model);
    modelSelect.addEventListener("change", () => {
      const scope = activeScope();
      const target = scope?.draft?.roles?.[index];
      if (!target) return;
      target.model = modelSelect.value;
      const model = modelById(state.models, target.model);
      if (model) {
        const efforts = normalizeEfforts(model);
        if (!efforts.length) target.effort = "";
        else if (!efforts.includes(target.effort)) target.effort = pickEffort(model, effortModeForPreset(scope.draft.preset === "custom" ? "balanced" : scope.draft.preset));
      }
      noteManualEdit();
      scope.draft = syncPresetLabel(scope.draft, state.models, zh);
      paint();
    });

    const roleModel = modelById(state.models, role.model);
    const roleEfforts = roleModel ? normalizeEfforts(roleModel) : [];
    const effortSelect = makeElement("select", {
      id: `${idBase}-effort`,
      attrs: { "aria-describedby": `${idBase}-effort-meta` },
      dataset: { focus: `role:${index}:effort` },
    });
    if (!roleModel) {
      effortSelect.append(
        makeElement("option", {
          text: role.effort
            ? `${formatEffort(role.effort, zh)} ${t("（模型未接入）", "(model not connected)")}`
            : t("先选主模型", "Choose a primary model first"),
          attrs: { value: role.effort || "" },
        }),
      );
      effortSelect.disabled = true;
    } else if (!roleEfforts.length) {
      effortSelect.append(makeElement("option", { text: t("此模型无档位", "No effort tiers"), attrs: { value: "" } }));
      effortSelect.disabled = true;
    } else {
      const sortedEfforts = [...roleEfforts].sort((left, right) => {
        const order = { none: -1, minimal: 0, low: 1, medium: 2, high: 3, xhigh: 4, max: 5, ultra: 6 };
        return (order[left] ?? 2.5) - (order[right] ?? 2.5);
      });
      if (!role.effort) {
        effortSelect.append(makeElement("option", { text: t("请选择档位", "Choose an effort tier"), attrs: { value: "" } }));
      } else if (!roleEfforts.includes(role.effort)) {
        effortSelect.append(
          makeElement("option", {
            text: `${formatEffort(role.effort, zh)} ${t("（不适用）", "(unsupported)")}`,
            attrs: { value: role.effort },
          }),
        );
      }
      for (const effort of sortedEfforts) {
        effortSelect.append(
          makeElement("option", {
            text: `${formatEffort(effort, zh)} (${effort})`,
            attrs: { value: effort },
          }),
        );
      }
      effortSelect.value = role.effort || "";
      effortSelect.disabled = state.saving;
    }
    effortSelect.addEventListener("change", () => {
      const scope = activeScope();
      const target = scope?.draft?.roles?.[index];
      if (!target) return;
      target.effort = effortSelect.value;
      noteManualEdit();
      scope.draft = syncPresetLabel(scope.draft, state.models, zh);
      paint();
    });

    const backupSelect = makeElement("select", {
      id: `${idBase}-backup`,
      attrs: { "aria-describedby": `${idBase}-backup-meta` },
      dataset: { focus: `role:${index}:backup` },
    });
    modelOptionsFor(backupSelect, role.backup || "", {
      emptyLabel: t("无备用模型", "No backup model"),
      allowEmpty: true,
    });
    backupSelect.disabled = state.saving || (state.models.length === 0 && !role.backup);
    backupSelect.addEventListener("change", () => {
      const scope = activeScope();
      const target = scope?.draft?.roles?.[index];
      if (!target) return;
      if (backupSelect.value) target.backup = backupSelect.value;
      else delete target.backup;
      noteManualEdit();
      scope.draft = syncPresetLabel(scope.draft, state.models, zh);
      paint();
    });

    const modelMetaParts = [];
    if (roleModel) {
      const caps = modelCapabilities(roleModel, zh);
      modelMetaParts.push(caps.length ? `${t("能力：", "Traits: ")}${caps.join(" · ")}` : t("未标注工具或视觉能力", "Tools and vision not listed"));
    } else if (role.model) {
      modelMetaParts.push(t("模型尚未接入", "Model is not connected"));
    } else {
      modelMetaParts.push(t("尚未选择", "Not selected"));
    }
    const effortMeta = !roleModel
      ? t("模型接入后显示可选档位", "Effort options appear after choosing a connected model")
      : roleEfforts.length
        ? t("仅显示该模型列出的档位", "Only tiers listed by this model")
        : t("此模型不提供推理档位", "This model exposes no effort tiers");
    const backupModel = modelById(state.models, role.backup);
    const backupMeta = !role.backup
      ? t("主模型不可用时的备选，可选", "Optional fallback when the primary is unavailable")
      : backupModel && !supportsRoleEffort(backupModel, role.effort)
        ? t("备用模型不支持当前档位", "Backup lacks this effort tier")
        : t("明确选择备用模型后沿用角色档位", "Uses the same effort when the backup is explicitly selected");

    const notes = roleWarnings(role);
    const topActions = makeElement("div", { className: "coop-role-actions" });
    const up = makeElement("button", {
      className: "link-button",
      text: t("上移", "Move up"),
      attrs: { type: "button", "aria-label": `${t("上移角色", "Move role up")} ${role.name || index + 1}` },
      dataset: { focus: `role:${index}:up` },
    });
    up.disabled = index === 0 || state.saving;
    up.addEventListener("click", () => {
      const scope = activeScope();
      if (index === 0) return;
      [scope.draft.roles[index - 1], scope.draft.roles[index]] = [scope.draft.roles[index], scope.draft.roles[index - 1]];
      noteManualEdit();
      scope.draft = syncPresetLabel(scope.draft, state.models, zh);
      paint();
      focusByKey(`role:${index - 1}:up`) || focusByKey(`role:${index - 1}:down`);
    });
    const down = makeElement("button", {
      className: "link-button",
      text: t("下移", "Move down"),
      attrs: { type: "button", "aria-label": `${t("下移角色", "Move role down")} ${role.name || index + 1}` },
      dataset: { focus: `role:${index}:down` },
    });
    down.disabled = index === count - 1 || state.saving;
    down.addEventListener("click", () => {
      const scope = activeScope();
      if (index >= count - 1) return;
      [scope.draft.roles[index + 1], scope.draft.roles[index]] = [scope.draft.roles[index], scope.draft.roles[index + 1]];
      noteManualEdit();
      scope.draft = syncPresetLabel(scope.draft, state.models, zh);
      paint();
      focusByKey(`role:${index + 1}:down`) || focusByKey(`role:${index + 1}:up`);
    });
    const remove = makeElement("button", {
      className: "link-button is-danger",
      text: t("移除", "Remove"),
      attrs: {
        type: "button",
        "aria-label": `${t("移除角色", "Remove role")} ${role.name || index + 1}`,
        title: count <= 1 ? t("至少保留一个角色", "Keep at least one role") : undefined,
      },
      dataset: { focus: `role:${index}:remove` },
    });
    remove.disabled = count <= 1 || state.saving;
    remove.addEventListener("click", () => {
      const scope = activeScope();
      if (scope.draft.roles.length <= 1) return;
      scope.draft.roles.splice(index, 1);
      noteManualEdit();
      scope.draft = syncPresetLabel(scope.draft, state.models, zh);
      paint();
      const nextIndex = Math.min(index, scope.draft.roles.length - 1);
      focusByKey(`role:${nextIndex}:name`) || focusByKey("add-role");
    });
    topActions.append(up, down, remove);

    const hintRegion =
      notes.length > 0
        ? makeElement(
            "div",
            { className: "coop-role-hints", attrs: { role: "status" } },
            notes.map((note) => makeElement("span", { className: "coop-inline-hint is-warning", text: note })),
          )
        : null;

    return makeElement(
      "div",
      {
        className: "coop-role",
        attrs: { role: "group", "aria-labelledby": `${idBase}-name-label` },
      },
      makeElement(
        "div",
        { className: "coop-role-head" },
        makeElement("span", { className: "coop-role-index", text: t(`角色 ${index + 1}`, `Role ${index + 1}`) }),
        topActions,
      ),
      makeElement(
        "div",
        { className: "coop-role-grid" },
        makeElement(
          "div",
          { className: "coop-field coop-field-name" },
          makeElement("label", { id: `${idBase}-name-label`, attrs: { for: `${idBase}-name` }, text: t("角色名称", "Role name") }),
          nameInput,
        ),
        makeElement(
          "div",
          { className: "coop-field coop-field-model" },
          makeElement("label", { attrs: { for: `${idBase}-model` }, text: t("主模型", "Primary model") }),
          modelSelect,
          makeElement("span", { className: "coop-field-meta", id: `${idBase}-model-meta`, text: modelMetaParts.join(" · ") }),
        ),
        makeElement(
          "div",
          { className: "coop-field coop-field-effort" },
          makeElement("label", { attrs: { for: `${idBase}-effort` }, text: t("推理档位", "Effort") }),
          effortSelect,
          makeElement("span", { className: "coop-field-meta", id: `${idBase}-effort-meta`, text: effortMeta }),
        ),
        makeElement(
          "div",
          { className: "coop-field coop-field-backup" },
          makeElement("label", { attrs: { for: `${idBase}-backup` }, text: t("备用模型", "Backup model") }),
          backupSelect,
          makeElement("span", { className: "coop-field-meta", id: `${idBase}-backup-meta`, text: backupMeta }),
        ),
        makeElement(
          "div",
          { className: "coop-field coop-field-description" },
          makeElement("label", { attrs: { for: `${idBase}-description` }, text: t("职责说明", "Responsibility") }),
          descInput,
        ),
      ),
      hintRegion,
    );
  }

  function buildRolesSection() {
    const draft = activeScope().draft;
    const importRolesButton = makeElement("button", {
      className: "button",
      text: state.roleImporting ? t("正在读取角色…", "Reading roles…") : t("导入 Model Coop 角色", "Import Model Coop roles"),
      attrs: { type: "button" },
      dataset: { focus: "import-roles" },
    });
    importRolesButton.disabled = state.saving || state.roleImporting;
    importRolesButton.addEventListener("click", () => void handleImportRoles());
    const addButton = makeElement("button", {
      className: "button",
      text: t("添加角色", "Add role"),
      attrs: { type: "button" },
      dataset: { focus: "add-role" },
    });
    const addRole = () => {
      const scope = activeScope();
      if (!scope?.draft) return;
      const first = state.models[0] || null;
      const second = state.models.find((model) => !first || model.id !== first.id) || null;
      const role = {
        name: uniqueRoleName(scope.draft.roles, t("新角色", "New role")),
        description: t("说明这个角色负责什么、交付什么，以及不负责什么。", "Describe what this role owns, delivers, and should not do."),
        model: first ? first.id : "",
        effort: first ? pickEffort(first, effortModeForPreset(scope.draft.preset === "custom" ? "balanced" : scope.draft.preset)) : "",
      };
      if (second) role.backup = second.id;
      scope.draft.roles.push(role);
      scope.draft.preset = "custom";
      noteManualEdit();
      scope.draft = syncPresetLabel(scope.draft, state.models, zh);
      paint();
      focusByKey(`role:${scope.draft.roles.length - 1}:name`);
    };
    addButton.disabled = state.saving;
    addButton.addEventListener("click", addRole);
    const emptyAddButton = makeElement("button", {
      className: "button",
      text: t("添加角色", "Add role"),
      attrs: { type: "button" },
      dataset: { focus: "add-role-empty" },
    });
    emptyAddButton.disabled = state.saving;
    emptyAddButton.addEventListener("click", addRole);
    const actions = makeElement("div", { className: "coop-section-actions" }, importRolesButton, addButton);

    const body = makeElement("div", { className: "coop-section-body is-roles" });
    body.append(buildRoleGuide());
    const roleImportRegion = makeElement("div", {
      className: "coop-role-import-region",
      dataset: { region: "role-import" },
    });
    const importPanel = buildRoleImportPanel();
    if (importPanel) roleImportRegion.append(importPanel);
    body.append(roleImportRegion);
    if (draft.roles.length === 0) {
      body.append(
        makeElement(
          "div",
          { className: "coop-empty-inline" },
          makeElement("span", {
            text: t(
              "还没有角色。可以添加一个角色，或在上方选择一个预设作为起点。",
              "No roles yet. Add one below or choose a preset above as a starting point.",
            ),
          }),
          emptyAddButton,
        ),
      );
    } else {
      const list = makeElement("div", { className: "coop-role-list" });
      draft.roles.forEach((role, index) => list.append(buildRoleRow(role, index, draft.roles.length)));
      body.append(list);
    }
    if (state.modelsError) {
      const retry = makeElement("button", {
        className: "button",
        text: state.modelsLoading ? t("读取中…", "Loading…") : t("重新读取模型列表", "Reload models"),
        attrs: { type: "button" },
      });
      retry.disabled = state.modelsLoading;
      retry.addEventListener("click", () => void reloadModels(retry));
      body.append(
        makeElement(
          "div",
          { className: "notice error coop-model-error", attrs: { role: "alert" } },
          makeElement("div", {}, makeElement("strong", { text: t("未能读取已接入模型", "Could not read connected models") }), makeElement("p", { text: state.modelsError })),
          retry,
        ),
      );
    }
    return makeElement(
      "section",
      { className: "coop-section", attrs: { "aria-labelledby": "coop-roles-title" } },
      makeElement(
        "div",
        { className: "coop-section-head" },
        makeElement(
          "div",
          { className: "coop-section-heading" },
          makeElement("h3", { id: "coop-roles-title", text: t("角色、模型与备用", "Roles, models, and backups") }),
          makeElement("p", {
            className: "coop-section-desc",
            text: t(
              "角色顺序代表分配优先级。每一项职责、主模型、档位和备用模型都可以单独修改；也可先导入 Model Coop 角色并预览，同一可变文件只保留一个写入者。",
              "Role order expresses dispatch priority. Change each responsibility, primary model, effort, and backup independently, or preview an imported Model Coop role set first; keep one writer per mutable file.",
            ),
          }),
        ),
        actions,
      ),
      body,
    );
  }

  function buildNumberField({ field, label, hint, inputMode, placeholder, value, focusKey }) {
    const input = makeElement("input", {
      id: `coop-field-${field}`,
      attrs: {
        type: "text",
        inputmode: inputMode,
        autocomplete: "off",
        spellcheck: "false",
        placeholder: placeholder || "",
        "aria-describedby": `coop-field-${field}-hint coop-field-${field}-error`,
      },
      dataset: { focus: focusKey },
    });
    input.value = value;
    input.disabled = state.saving;
    input.addEventListener("input", () => {
      handleNumberField(field, input.value);
    });
    return makeElement(
      "div",
      { className: "coop-field coop-number-field" },
      makeElement("label", { attrs: { for: `coop-field-${field}` }, text: label }),
      input,
      makeElement("span", { className: "coop-field-meta", id: `coop-field-${field}-hint`, text: hint }),
      makeElement("p", {
        className: "inline-error coop-field-error",
        id: `coop-field-${field}-error`,
        text: state.fieldErrors.get(field) || "",
        attrs: { role: "alert", "data-error-for": field, hidden: !state.fieldErrors.get(field) },
      }),
    );
  }

  function warningsForDraft() {
    return currentValidation().warnings;
  }

  function highRiskWarnings() {
    return warningsForDraft().filter((warning) =>
      ["concurrency.unlimited", "concurrency.high", "concurrency.elevated", "tasks.unlimited", "tasks.high"].includes(warning.code),
    );
  }

  function buildAdvancedSection() {
    const draft = activeScope().draft;
    const validation = currentValidation();
    const highRisk = highRiskWarnings();
    const riskRegion = makeElement("div", {
      className: "coop-risk-region",
      dataset: { region: "risk" },
      attrs: { "aria-live": "polite" },
    });
    if (highRisk.length) {
      riskRegion.append(
        makeElement(
          "div",
          { className: "coop-risk-strip", attrs: { role: "status" } },
          makeElement("span", { className: "coop-risk-icon", attrs: { "aria-hidden": "true" } }, icon("alert")),
          makeElement(
            "div",
            {},
            makeElement("strong", { text: highRisk.some((warning) => warning.level === "danger") ? t("并发或任务上限需要确认", "Review concurrency and task limits") : t("并发提醒", "Concurrency reminder") }),
            makeElement("p", { text: highRisk.map((warning) => warning.text).join(" ") }),
          ),
        ),
      );
    }

    const details = makeElement("details", { className: "coop-section coop-advanced", dataset: { focus: "advanced" } });
    const summary = makeElement("summary", { className: "coop-advanced-summary" });
    summary.append(
      makeElement(
        "span",
        { className: "coop-advanced-copy" },
        makeElement("span", { className: "coop-advanced-title", text: t("高级：预算与并发", "Advanced: budget and concurrency") }),
        makeElement("span", {
          className: "coop-advanced-desc",
          text: t(
            "0 表示不额外限制；预算只做美元软提醒，最大任务数才是硬上限。",
            "0 means no extra limit; budget is a soft USD reminder and max tasks is the hard cap.",
          ),
        }),
      ),
      makeElement("span", {
        className: "coop-warning-count",
        text: validation.warnings.length ? t(`${validation.warnings.length} 条提醒`, `${validation.warnings.length} note${validation.warnings.length === 1 ? "" : "s"}`) : t("无提醒", "No notes"),
        dataset: { region: "warnings-count" },
      }),
    );
    const advancedBody = makeElement(
      "div",
      { className: "coop-advanced-body" },
      makeElement(
        "div",
        { className: "coop-number-grid" },
        buildNumberField({
          field: "maxParallel",
          label: t("最大并发", "Max parallel"),
          hint: t("同时运行的子体数；0 = 不额外限制，默认 2。", "Simultaneous agents; 0 = no extra limit, default 2."),
          inputMode: "numeric",
          placeholder: "2",
          value: state.rawFields.has("maxParallel") ? state.rawFields.get("maxParallel") : String(draft.maxParallel),
          focusKey: "field:maxParallel",
        }),
        buildNumberField({
          field: "maxTasks",
          label: t("最大任务数", "Max tasks"),
          hint: t("硬上限，达到后停止继续分派；0 = 不额外限制，默认 6。", "Hard cap on delegated tasks; 0 = no extra limit, default 6."),
          inputMode: "numeric",
          placeholder: "6",
          value: state.rawFields.has("maxTasks") ? state.rawFields.get("maxTasks") : String(draft.maxTasks),
          focusKey: "field:maxTasks",
        }),
        buildNumberField({
          field: "budget",
          label: t("预算软提醒（美元）", "Soft budget reminder (USD)"),
          hint: t("可选，留空 = 不设置；只提醒，不会硬性阻止费用。", "Optional; blank = not set. A reminder only, not a hard spending stop."),
          inputMode: "decimal",
          placeholder: t("不设置", "Not set"),
          value: state.rawFields.has("budget") ? state.rawFields.get("budget") : draft.budget === undefined ? "" : String(draft.budget),
          focusKey: "field:budget",
        }),
      ),
      makeElement("p", {
        className: "coop-inline-note",
        text: t(
          "高并发会同时占用多个模型会话，可能快速消耗配额并提高费用；最大任务数为 0 时，软预算无法阻止持续批量调用。",
          "High concurrency can consume quota quickly and raise cost; with max tasks at 0, a soft budget cannot stop ongoing batches.",
        ),
      }),
      makeElement("ul", {
        className: "coop-warning-list",
        dataset: { region: "warnings" },
        attrs: { "aria-live": "polite" },
      }),
    );
    details.append(summary, advancedBody);
    return makeElement("div", { className: "coop-advanced-wrap" }, riskRegion, details);
  }

  function buildValidationNodes(validation) {
    const nodes = [];
    if (hasFieldErrors()) {
      const block = makeElement("div", {
        className: "notice error coop-validation-block",
        attrs: { role: "alert" },
      });
      block.append(makeElement("strong", { text: t("请先修正高级数字项", "Fix the advanced numeric fields first") }));
      const list = makeElement("ul", {});
      for (const message of state.fieldErrors.values()) list.append(makeElement("li", { text: message }));
      block.append(list);
      nodes.push(block);
    }
    if (validation.errors.length) {
      const block = makeElement("div", {
        className: "notice error coop-validation-block",
        attrs: { role: "alert" },
      });
      block.append(
        makeElement("h3", {
          id: "coop-validation-title",
          text: t(`还不能保存：有 ${validation.errors.length} 项需要修正`, `${validation.errors.length} item${validation.errors.length === 1 ? "" : "s"} must be fixed before saving`),
          attrs: { tabindex: "-1" },
          dataset: { focus: "validation-heading" },
        }),
      );
      const list = makeElement("ul", {});
      for (const error of validation.errors) list.append(makeElement("li", { text: error }));
      block.append(list);
      nodes.push(block);
    }
    return nodes;
  }

  function buildEditor(scope) {
    const editor = makeElement("div", { className: "coop-editor" });
    const guide = buildGuide();
    if (guide) editor.append(guide);
    editor.append(
      buildEnabledSection(scope),
      buildRuntimeGuide(),
      buildIntentSection(scope),
      buildPresetSection(),
      buildRolesSection(),
      buildAdvancedSection(),
      makeElement("div", {
        className: "coop-validation-region",
        dataset: { region: "validation" },
        attrs: { "aria-live": "polite" },
      }),
    );
    return editor;
  }

  function buildScopePanel() {
    const panel = makeElement("div", {
      className: "coop-scope-panel",
      id: "coop-scope-panel",
      attrs: {
        role: "tabpanel",
        "aria-labelledby": `coop-tab-${state.scope}`,
      },
    });
    if (state.scope === "global") {
      panel.append(buildEditor(state.global));
      return panel;
    }
    if (!state.project) {
      panel.append(buildProjectEmptyNoPath());
      return panel;
    }
    panel.append(buildProjectBar());
    if (state.project.draft) {
      panel.append(buildEditor(state.project));
    } else if (state.project.saved) {
      panel.append(buildProjectPendingRemoval(state.project));
    } else {
      panel.append(buildProjectEmptyOff(state.project));
    }
    return panel;
  }

  function buildFooter() {
    const footer = makeElement("footer", {
      className: "coop-footer",
      dataset: { region: "footer" },
    });
    footer.hidden = true;
    return footer;
  }

  function syncPresetTiles() {
    const scope = activeScope();
    if (!scope?.draft) return;
    for (const tile of root.querySelectorAll(".coop-preset")) {
      const input = tile.querySelector("input[type=radio]");
      if (!(input instanceof HTMLInputElement)) continue;
      const selected = input.value === scope.draft.preset;
      tile.classList.toggle("is-selected", selected);
      input.checked = selected;
    }
  }

  function renderValidationRegion() {
    const region = root.querySelector('[data-region="validation"]');
    if (!region) return;
    region.replaceChildren(...buildValidationNodes(currentValidation()));
  }

  function renderWarningsRegions() {
    const scope = activeScope();
    if (!scope?.draft) return;
    const validation = currentValidation();
    const list = root.querySelector('[data-region="warnings"]');
    if (list) {
      list.replaceChildren(
        ...validation.warnings.map((warning) =>
          makeElement(
            "li",
            { className: `coop-warning-item is-${warning.level}` },
            makeElement("span", { className: "coop-warning-dot", attrs: { "aria-hidden": "true" } }),
            makeElement("span", { text: warning.text }),
          ),
        ),
      );
    }
    const count = root.querySelector('[data-region="warnings-count"]');
    if (count) {
      count.textContent = validation.warnings.length
        ? t(`${validation.warnings.length} 条提醒`, `${validation.warnings.length} note${validation.warnings.length === 1 ? "" : "s"}`)
        : t("无提醒", "No notes");
    }
    const risk = root.querySelector('[data-region="risk"]');
    if (risk) {
      const highRisk = highRiskWarnings();
      risk.replaceChildren();
      if (highRisk.length) {
        risk.append(
          makeElement(
            "div",
            { className: "coop-risk-strip", attrs: { role: "status" } },
            makeElement("span", { className: "coop-risk-icon", attrs: { "aria-hidden": "true" } }, icon("alert")),
            makeElement(
              "div",
              {},
              makeElement("strong", {
                text: highRisk.some((warning) => warning.level === "danger")
                  ? t("并发或任务上限需要确认", "Review concurrency and task limits")
                  : t("并发提醒", "Concurrency reminder"),
              }),
              makeElement("p", { text: highRisk.map((warning) => warning.text).join(" ") }),
            ),
          ),
        );
      }
    }
  }

  function renderIntentOutput() {
    const region = root.querySelector('[data-region="intent-output"]');
    if (!region) return;
    region.replaceChildren(...intentOutputNodes());
  }

  function intentOutputNodes() {
    if (state.intentError) {
      return [
        makeElement(
          "div",
          { className: "notice error coop-intent-feedback", attrs: { role: "alert" } },
          makeElement("strong", { text: t("这条指令没有应用", "This instruction was not applied") }),
          makeElement("p", { text: state.intentError }),
        ),
      ];
    }
    if (state.intentInfo) {
      return [
        makeElement("div", {
          className: "notice coop-intent-feedback",
          attrs: { role: "status" },
          text: state.intentInfo,
        }),
      ];
    }
    const preview = state.preview;
    if (!preview) return [];
    const nodes = [];
    const errors = preview.validation?.errors || [];
    const warnings = preview.validation?.warnings || [];
    const previewBody = makeElement("div", { className: "coop-preview-body" });
    previewBody.append(
      makeElement("h4", {
        id: "coop-preview-title",
        text: t("变更预览（尚未保存）", "Change preview (not saved yet)"),
        attrs: { tabindex: "-1" },
        dataset: { focus: "preview-heading" },
      }),
    );
    if (preview.understood?.length) {
      previewBody.append(
        makeElement(
          "div",
          { className: "coop-understood" },
          makeElement("span", { className: "coop-understood-label", text: t("识别为", "Recognized as") }),
          ...preview.understood.map((item) => makeElement("span", { className: "coop-understood-chip", text: item })),
        ),
      );
    }
    const diffList = makeElement("ul", { className: "coop-diff-list" });
    for (const row of preview.diff) {
      diffList.append(
        makeElement(
          "li",
          { className: "coop-diff-row", dataset: { path: row.path } },
          makeElement("span", { className: "coop-diff-label", text: row.label }),
          makeElement(
            "span",
            { className: "coop-diff-values" },
            makeElement("span", { className: "coop-diff-old", text: row.before }),
            makeElement("span", { className: "coop-diff-to", text: t("改为", "to") }),
            makeElement("span", { className: "coop-diff-new", text: row.after }),
          ),
        ),
      );
    }
    previewBody.append(diffList);
    if (errors.length) {
      const issueList = makeElement("ul", { className: "coop-preview-issues" });
      errors.forEach((error) => issueList.append(makeElement("li", { text: error })));
      previewBody.append(
        makeElement(
          "div",
          { className: "notice error coop-preview-error", attrs: { role: "alert" } },
          makeElement("strong", { text: t("预览暂不能应用，请调整后再确认", "This preview cannot be applied yet") }),
          issueList,
        ),
      );
    }
    if (warnings.length) {
      previewBody.append(
        makeElement("p", {
          className: "coop-preview-warning",
          text: t(`预览含 ${warnings.length} 条提醒，应用后会在高级区域继续显示。`, `Preview has ${warnings.length} note${warnings.length === 1 ? "" : "s"}; they remain visible in Advanced after applying.`),
        }),
      );
    }
    const confirm = makeElement("button", {
      className: "button primary",
      text: t("确认应用到编辑区", "Apply to editor"),
      attrs: { type: "button" },
      dataset: { focus: "preview-apply" },
    });
    confirm.disabled = errors.length > 0 || state.saving;
    confirm.addEventListener("click", handleConfirmPreview);
    const discard = makeElement("button", {
      className: "button ghost",
      text: t("放弃预览", "Discard preview"),
      attrs: { type: "button" },
      dataset: { focus: "preview-discard" },
    });
    discard.addEventListener("click", () => {
      state.preview = null;
      renderIntentOutput();
      focusByKey("intent-input");
    });
    previewBody.append(
      makeElement("div", { className: "coop-preview-actions" }, confirm, discard),
      makeElement("p", {
        className: "coop-preview-footnote",
        text: t(
          "确认只会更新本页编辑区；还需要点击底部“保存设置”才会写入本机。解析使用本机规则，不调用模型。",
          "Applying updates the editor only; use “Save settings” at the bottom to write it locally. Parsing uses local rules and never calls a model.",
        ),
      }),
    );
    nodes.push(makeElement("div", { className: "coop-preview", attrs: { "aria-labelledby": "coop-preview-title" } }, previewBody));
    return nodes;
  }

  function renderRoleImportRegion() {
    const region = root.querySelector('[data-region="role-import"]');
    if (!region) return;
    const panel = buildRoleImportPanel();
    if (panel) region.replaceChildren(panel);
    else region.replaceChildren();
  }

  function footerStatusNodes(scope) {
    const dirty = scopeDirty(scope);
    const status = state.saving
      ? t("正在保存…", "Saving…")
      : dirty
        ? t("有未保存的更改", "Unsaved changes")
        : t("所有更改已保存", "All changes saved");
    const nodes = [
      makeElement("span", {
        className: `coop-foot-status ${dirty ? "is-dirty" : "is-clean"}`,
        text: status,
        attrs: { tabindex: "-1" },
        dataset: { focus: "save-status" },
      }),
      makeElement("p", {
        className: "coop-foot-note",
        text: t(
          "设置保存在本机，重启科研枢纽后生效。导出文件只含策略字段、不含凭据；角色区导入只采用当前已连接模型，并先预览再确认。",
          "Settings stay on this device and apply after SciNexus restarts. Export files contain only strategy fields and never credentials; importing in the roles section uses connected models only and always previews before confirmation.",
        ),
      }),
    ];
    if (state.saveError) {
      nodes.push(
        makeElement("p", {
          className: "inline-error coop-save-error",
          text: `${t("保存失败：", "Save failed: ")}${state.saveError}`,
          attrs: { role: "alert" },
        }),
      );
    }
    return nodes;
  }

  function renderFooter() {
    const footer = root.querySelector('[data-region="footer"]');
    if (!footer) return;
    const scope = activeScope();
    if (!scope || !scope.draft) {
      footer.hidden = true;
      footer.replaceChildren();
      return;
    }
    footer.hidden = false;
    const dirty = scopeDirty(scope);
    const key = activeKey();
    const undoStack = state.draftUndo.get(key) || [];
    const statusBox = makeElement("div", { className: "coop-foot-copy" }, footerStatusNodes(scope));
    const actions = makeElement("div", { className: "coop-foot-actions" });

    const undo = makeElement("button", {
      className: "button ghost",
      text: t("撤销上次调整", "Undo last change"),
      attrs: { type: "button", title: undoStack.length ? t("恢复到应用上次预览之前的编辑区", "Restore the editor to before the last applied preview") : t("暂无可撤销的预览调整", "No applied preview to undo") },
      dataset: { focus: "undo-intent" },
    });
    undo.disabled = !undoStack.length || state.saving;
    undo.addEventListener("click", handleUndoIntent);

    const exportButton = makeElement("button", {
      className: "button",
      text: t("导出策略", "Export strategy"),
      attrs: {
        type: "button",
        title: hasFieldErrors() ? t("请先修正高级数字项再导出", "Fix the advanced numeric fields before exporting") : undefined,
      },
      dataset: { focus: "export" },
    });
    exportButton.disabled = state.saving || hasFieldErrors();
    exportButton.addEventListener("click", handleExport);

    const save = makeElement("button", {
      className: "button primary",
      text: state.saving ? t("正在保存…", "Saving…") : t("保存设置", "Save settings"),
      attrs: { type: "button", "aria-describedby": "coop-validation-title" },
      dataset: { focus: "save" },
    });
    save.disabled = state.saving || !dirty || hasFieldErrors();
    save.addEventListener("click", () => void handleSave());

    actions.append(undo, exportButton, save);
    footer.replaceChildren(makeElement("div", { className: "coop-footer-inner" }, statusBox, actions));
  }

  function refreshDynamic({ skipIntent = false, skipFooter = false } = {}) {
    const scope = activeScope();
    if (!scope?.draft) return;
    syncPresetTiles();
    renderValidationRegion();
    renderWarningsRegions();
    renderRoleImportRegion();
    if (!skipIntent) renderIntentOutput();
    const stateLabel = root.querySelector('[data-region="enabled-state"]');
    if (stateLabel) {
      stateLabel.textContent = scope.draft.enabled ? t("已开启", "On") : t("已关闭", "Off");
      stateLabel.classList.toggle("is-on", scope.draft.enabled);
      stateLabel.classList.toggle("is-off", !scope.draft.enabled);
    }
    const parseButton = root.querySelector('[data-focus="intent-parse"]');
    if (parseButton instanceof HTMLButtonElement) parseButton.disabled = state.saving || hasFieldErrors();
    if (!skipFooter) renderFooter();
  }

  function adjustScopeDraft(nextPolicy, { clearFields = true } = {}) {
    const scope = activeScope();
    if (!scope) return;
    scope.draft = clonePolicy(nextPolicy);
    noteManualEdit({ clearFields });
  }

  function handleNumberField(field, inputValue) {
    const scope = activeScope();
    if (!scope?.draft) return;
    const raw = String(inputValue).trim();
    let message = "";
    let nextValue;
    let valid = false;
    if (field === "budget") {
      if (raw === "") {
        valid = true;
        nextValue = undefined;
      } else if (/^\d+(?:\.\d*)?$/.test(raw)) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed > 0) {
          valid = true;
          nextValue = parsed;
        } else {
          message = t("预算软提醒必须大于 0；留空表示不设置。", "The soft budget reminder must be greater than 0; leave it blank to unset.");
        }
      } else {
        message = t("请输入大于 0 的美元数字，或留空不设置。", "Enter a positive USD number, or leave blank to unset.");
      }
    } else if (/^\d+$/.test(raw)) {
      const parsed = Number(raw);
      if (Number.isSafeInteger(parsed)) {
        valid = true;
        nextValue = parsed;
      } else {
        message = t("这个数字过大，请输入可安全处理的范围。", "This number is too large to handle safely.");
      }
    } else {
      message =
        field === "maxParallel"
          ? t("最大并发必须是非负整数；0 表示不额外限制。", "Max parallel must be a non-negative integer; 0 means no extra limit.")
          : t("最大任务数必须是非负整数；0 表示不额外限制。", "Max tasks must be a non-negative integer; 0 means no extra limit.");
    }

    if (!valid) {
      state.rawFields.set(field, String(inputValue));
      state.fieldErrors.set(field, message);
      noteManualEdit();
      const errorNode = root.querySelector(`[data-error-for="${field}"]`);
      if (errorNode instanceof HTMLElement) {
        errorNode.textContent = message;
        errorNode.hidden = false;
      }
      refreshDynamic();
      return;
    }

    state.rawFields.delete(field);
    state.fieldErrors.delete(field);
    const errorNode = root.querySelector(`[data-error-for="${field}"]`);
    if (errorNode instanceof HTMLElement) {
      errorNode.textContent = "";
      errorNode.hidden = true;
    }
    if (field === "budget") {
      if (nextValue === undefined) delete scope.draft.budget;
      else scope.draft.budget = nextValue;
    } else {
      scope.draft[field] = nextValue;
    }
    noteManualEdit();
    scope.draft = syncPresetLabel(scope.draft, state.models, zh);
    refreshDynamic();
  }

  async function handleImportRoles() {
    if (state.roleImporting || state.saving) return;
    const scope = activeScope();
    if (!scope?.draft) return;
    if (hasFieldErrors()) {
      const field = [...state.fieldErrors.keys()][0];
      if (!focusByKey(`field:${field}`)) focusByKey("validation-heading");
      ctx.notify(t("请先修正高级数字项，再导入角色。", "Fix the advanced numeric fields before importing roles."));
      return;
    }
    const targetKey = activeKey();
    const request = state.roleImportRequest + 1;
    state.roleImportRequest = request;
    state.roleImporting = true;
    state.roleImport = null;
    state.preview = null;
    state.intentError = "";
    state.intentInfo = "";
    state.saveError = "";
    paint();
    let result;
    try {
      result = await ctx.invoke("app.import-coop");
    } catch {
      if (!root.isConnected || state.roleImportRequest !== request || activeKey() !== targetKey) return;
      state.roleImporting = false;
      state.roleImport = { status: "error", code: "invalid" };
      paint({ preserveFocus: false });
      focusRoleImportHeading();
      return;
    }
    if (!root.isConnected || state.roleImportRequest !== request || activeKey() !== targetKey) return;
    state.roleImporting = false;
    if (!plainObject(result)) {
      state.roleImport = { status: "error", code: "invalid" };
      paint({ preserveFocus: false });
      focusRoleImportHeading();
      return;
    }
    const code = typeof result.code === "string" ? result.code : "";
    if (code === "cancelled") {
      paint();
      focusByKey("import-roles");
      return;
    }
    if (code === "invalid" || (result.ok === false && code !== "unmatched")) {
      state.roleImport = { status: "error", code: code || "invalid" };
      paint({ preserveFocus: false });
      focusRoleImportHeading();
      return;
    }
    const rawRoles = Array.isArray(result.roles) ? result.roles : [];
    let skipped = Number.isSafeInteger(result.skipped) && result.skipped > 0 ? result.skipped : 0;
    if (rawRoles.length > 64) skipped += rawRoles.length - 64;
    const roles = [];
    rawRoles.slice(0, 64).forEach((raw, index) => {
      if (!plainObject(raw)) {
        skipped += 1;
        return;
      }
      const hasText = ["name", "description", "model", "effort", "backup"].some(
        (key) => typeof raw[key] === "string" && raw[key].trim(),
      );
      if (!hasText) {
        skipped += 1;
        return;
      }
      roles.push(
        importedRoleInitial(
          raw,
          state.models,
          t(`导入角色 ${index + 1}`, `Imported role ${index + 1}`),
        ),
      );
    });
    state.roleImport = { status: "preview", code, skipped, roles, uncapped: false };
    paint({ preserveFocus: false });
    focusRoleImportHeading();
  }

  function handleApplyRoleImport() {
    const scope = activeScope();
    const imported = state.roleImport;
    if (!scope?.draft || !imported || imported.status !== "preview") return;
    const preview = buildImportedRolePolicy(imported.roles, state.models, zh, scope.draft, {
      uncapped: imported.uncapped === true,
    });
    if (!preview.canApply) {
      paint();
      focusRoleImportHeading();
      return;
    }
    const key = activeKey();
    const stack = state.draftUndo.get(key) || [];
    stack.push(clonePolicy(scope.draft));
    if (stack.length > 8) stack.shift();
    state.draftUndo.set(key, stack);
    scope.draft = syncPresetLabel(cleanPolicy(preview.policy), state.models, zh);
    clearPendingPanels();
    clearNumericFields();
    state.saveError = "";
    paint({ preserveFocus: false });
    focusByKey("save");
    ctx.notify(
      t(
        `已导入 ${preview.roles.length} 个角色到编辑区；协作保持关闭且尚未保存，请检查后点击“保存设置”。`,
        `Imported ${preview.roles.length} role${preview.roles.length === 1 ? "" : "s"} into the editor; cooperation stays off and nothing is saved until you choose “Save settings”.`,
      ),
    );
  }

  function handleCancelRoleImport() {
    state.roleImport = null;
    state.roleImporting = false;
    state.roleImportRequest += 1;
    if (!root.isConnected) return;
    paint();
    focusByKey("import-roles");
  }

  function handleParseIntent() {
    const scope = activeScope();
    if (!scope?.draft) return;
    const input = root.querySelector("#coop-intent-input");
    if (input instanceof HTMLTextAreaElement) state.intentText = input.value;
    state.intentError = "";
    state.intentInfo = "";
    state.preview = null;
    state.roleImport = null;
    state.roleImporting = false;
    state.roleImportRequest += 1;
    renderRoleImportRegion();
    if (hasFieldErrors()) {
      state.intentError = t("请先修正“高级：预算与并发”中的数字项，再生成意图预览。", "Fix the numeric fields in “Advanced: budget and concurrency” before previewing an intent.");
      renderIntentOutput();
      focusByKey("intent-input");
      return;
    }
    const result = parseIntent(state.intentText, {
      policy: scope.draft,
      models: state.models,
      zh,
    });
    if (!result.ok) {
      state.intentError = result.message;
      renderIntentOutput();
      return;
    }
    if (!result.changed) {
      state.intentInfo = result.message;
      renderIntentOutput();
      return;
    }
    state.preview = result;
    renderIntentOutput();
    focusByKey("preview-heading");
  }

  function handleConfirmPreview() {
    const scope = activeScope();
    const preview = state.preview;
    if (!scope?.draft || !preview) return;
    if (!policiesEqual(scope.draft, preview.before)) {
      state.preview = null;
      state.intentError = t("编辑区已发生变化，请重新生成预览。", "The editor changed; generate a new preview.");
      renderIntentOutput();
      return;
    }
    if (preview.validation?.errors?.length) {
      renderIntentOutput();
      return;
    }
    const key = activeKey();
    const stack = state.draftUndo.get(key) || [];
    stack.push(clonePolicy(scope.draft));
    if (stack.length > 8) stack.shift();
    state.draftUndo.set(key, stack);
    scope.draft = clonePolicy(preview.after);
    state.preview = null;
    state.intentError = "";
    state.intentInfo = "";
    clearNumericFields();
    paint({ preserveFocus: false });
    focusByKey("save");
    ctx.notify(t("已应用到编辑区；请点击“保存设置”写入本机。", "Applied to the editor; choose “Save settings” to store it locally."));
  }

  function handleUndoIntent() {
    const scope = activeScope();
    const key = activeKey();
    const stack = state.draftUndo.get(key);
    if (!scope?.draft || !stack || !stack.length) return;
    const previous = stack.pop();
    if (!stack.length) state.draftUndo.delete(key);
    scope.draft = clonePolicy(previous);
    clearPendingPanels();
    clearNumericFields();
    paint({ preserveFocus: false });
    focusByKey("intent-input");
    ctx.notify(t("已撤销上次调整，尚未保存。", "Undid the last change; it is not saved yet."));
  }

  async function reloadModels(trigger) {
    if (state.modelsLoading) return;
    state.modelsLoading = true;
    if (trigger) trigger.disabled = true;
    try {
      const value = await ctx.invoke("models.list");
      const models = normalizeModelList(value);
      if (!root.isConnected) return;
      state.models = models;
      state.modelsLoaded = true;
      state.modelsError = "";
      if (state.globalFromDefault && !scopeDirty(state.global)) {
        const fresh = makeDefaultPolicy(models, zh);
        state.global.saved = fresh;
        state.global.draft = clonePolicy(fresh);
        state.draftUndo.delete("global");
      }
      clearPendingPanels();
    } catch (error) {
      if (!root.isConnected) return;
      state.modelsLoaded = false;
      state.modelsError = errorMessage(error) || t("读取模型列表失败", "Could not read models");
    } finally {
      state.modelsLoading = false;
      if (root.isConnected) paint({ preserveFocus: false });
    }
  }

  async function chooseProjectFolder(trigger) {
    if (state.projectPicking) return;
    state.projectPicking = true;
    if (trigger) trigger.disabled = true;
    let chosen = "";
    let error = "";
    try {
      const result = await ctx.invoke("app.folder");
      chosen = typeof result === "string" ? result.trim() : "";
    } catch (caught) {
      error = errorMessage(caught) || t("选择项目文件夹失败", "Could not choose the project folder");
    }
    state.projectPicking = false;
    if (!root.isConnected) return;
    if (error) {
      state.projectError = error;
      paint();
      ctx.notify(`${t("选择项目文件夹失败：", "Could not choose the project folder: ")}${error}`);
      return;
    }
    if (!chosen) {
      if (trigger?.isConnected) trigger.disabled = false;
      return;
    }
    state.projectPath = chosen;
    state.projectError = "";
    state.project = getProjectState(chosen);
    state.scope = "project";
    clearPendingPanels();
    clearNumericFields();
    state.saveError = "";
    paint({ preserveFocus: false });
    focusByKey("tab:project");
  }

  function handleExport() {
    const scope = activeScope();
    if (!scope?.draft) return;
    try {
      const json = exportJson(scope.draft);
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = makeElement("a", {
        attrs: {
          href: url,
          download: state.scope === "global" ? "scinexus-coop-global.json" : "scinexus-coop-project.json",
        },
      });
      anchor.hidden = true;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      ctx.notify(t("已导出当前编辑区策略；文件已去除连接凭据和非策略字段。", "Exported the editor strategy; credentials and non-strategy fields were stripped."));
    } catch (error) {
      state.saveError = errorMessage(error) || t("导出失败", "Export failed");
      renderFooter();
      ctx.notify(`${t("导出失败：", "Export failed: ")}${state.saveError}`);
    }
  }

  function projectPatchWith(project, key, policyOrNull) {
    const latestMap = plainObject(state.prefs.projectCoop) ? state.prefs.projectCoop : {};
    const nextMap = { ...latestMap };
    for (const existing of Object.keys(nextMap)) {
      if (existing !== key && normalizedPathKey(existing) === normalizedPathKey(key)) delete nextMap[existing];
    }
    if (policyOrNull) nextMap[key] = cleanPolicy(policyOrNull);
    else delete nextMap[key];
    return { projectCoop: nextMap };
  }

  async function handleSave() {
    if (state.saving) return;
    const scope = activeScope();
    if (!scope?.draft) return;
    if (hasFieldErrors()) {
      renderValidationRegion();
      const field = [...state.fieldErrors.keys()][0];
      if (!focusByKey(`field:${field}`)) focusByKey("validation-heading");
      ctx.notify(t("请先修正高级数字项，再保存设置。", "Fix the advanced numeric fields before saving."));
      return;
    }
    const validation = currentValidation();
    if (validation.errors.length) {
      renderValidationRegion();
      const target = root.querySelector('[data-focus="validation-heading"]');
      if (target instanceof HTMLElement) {
        target.scrollIntoView({ block: "nearest" });
        target.focus({ preventScroll: true });
      }
      ctx.notify(t("还有配置错误需要修正，未保存。", "Resolve the remaining configuration errors before saving."));
      return;
    }
    const submitted = clonePolicy(scope.draft);
    const key = scope.key;
    let patch;
    if (scope.kind === "global") patch = { coop: cleanPolicy(submitted) };
    else patch = projectPatchWith(scope, key, submitted);
    state.saving = true;
    state.saveError = "";
    renderFooter();
    try {
      const result = await ctx.save(patch);
      if (!root.isConnected) return;
      if (plainObject(result)) state.prefs = result;
      if (scope.kind === "global") {
        const savedRaw = plainObject(state.prefs.coop) ? state.prefs.coop : submitted;
        scope.saved = normalizePolicy(savedRaw, state.models, zh, false);
      } else {
        const map = projectMap();
        const savedRaw = plainObject(map[key]) ? map[key] : submitted;
        scope.saved = normalizePolicy(savedRaw, state.models, zh, false);
      }
      const unchangedDraft = scope.draft && policiesEqual(scope.draft, submitted);
      if (unchangedDraft) {
        scope.draft = clonePolicy(scope.saved);
        clearNumericFields();
        clearPendingPanels();
      }
      state.saving = false;
      paint({ preserveFocus: false });
      focusByKey("save-status");
      ctx.notify(t("协作策略已保存；重启科研枢纽后生效。", "Cooperation policy saved; restart SciNexus to apply it."));
    } catch (error) {
      state.saving = false;
      state.saveError = errorMessage(error) || t("未知错误", "unknown error");
      if (root.isConnected) renderFooter();
      ctx.notify(`${t("保存失败：", "Save failed: ")}${state.saveError}`);
    }
  }

  async function saveProjectRemoval(trigger) {
    if (state.saving || !state.project?.saved) return;
    const project = state.project;
    state.saving = true;
    state.saveError = "";
    if (trigger) trigger.disabled = true;
    try {
      const patch = projectPatchWith(project, project.key, null);
      const result = await ctx.save(patch);
      if (!root.isConnected) return;
      if (plainObject(result)) state.prefs = result;
      project.saved = null;
      project.draft = null;
      clearPendingPanels();
      clearNumericFields();
      state.draftUndo.delete(`project:${normalizedPathKey(project.key)}`);
      state.saving = false;
      paint({ preserveFocus: false });
      focusByKey("project-enable");
      ctx.notify(t("项目覆盖已移除；该项目将沿用全局策略，重启后生效。", "Project override removed; this project inherits the global strategy after restart."));
    } catch (error) {
      state.saving = false;
      state.saveError = errorMessage(error) || t("未知错误", "unknown error");
      if (root.isConnected) paint();
      ctx.notify(`${t("保存失败：", "Save failed: ")}${state.saveError}`);
    }
  }

  paint({ preserveFocus: false });
  if (state.preview || state.intentError || state.intentInfo) {
    renderIntentOutput();
  }
}
