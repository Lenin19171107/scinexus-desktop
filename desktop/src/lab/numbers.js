const TARGETS = ["relative_change", "difference", "comparison_value", "reference_value", "ratio"];
const OPS = [">", ">=", "<", "<=", "==", "!="];

export async function render(container, api) {
  const zh = api?.zh !== false;
  const say = (chinese, english) => (zh ? chinese : english);
  const root = document.createElement("section");
  root.className = "numbers-view";
  root.dataset.numbersRoot = "1";
  container.replaceChildren(root);

  let disposed = false;
  const alive = () => !disposed && !api.signal?.aborted;
  const ui = {
    data: null,
    error: "",
    notice: "",
    viewingRun: null,
    activeCheckId: "",
    scope: "primary",
    busy: false,
    openBuilder: false,
    builderDraft: null,
    openRaw: false,
    openHistory: true,
  };

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === "className") node.className = value;
      else if (key === "text") node.textContent = String(value);
      else if (key === "dataset") Object.assign(node.dataset, value);
      else if (key === "on") {
        for (const [event, handler] of Object.entries(value)) node.addEventListener(event, handler);
      } else node.setAttribute(key, value === true ? "" : String(value));
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function button(label, className, onClick, attrs = {}) {
    const { children = null, disabled = false, ...rest } = attrs;
    return el("button", {
      type: "button",
      className,
      disabled: Boolean(ui.busy || disabled),
      on: {
        click: (event) => onClick?.(event.currentTarget),
      },
      ...rest,
    }, label || children);
  }

  function format(value, decimals) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "—";
    const output = value.toFixed(decimals);
    return /^-0(?:\.0+)?$/.test(output) ? output.slice(1) : output;
  }

  function withUnit(value, decimals, unit) {
    const number = format(value, decimals);
    if (number === "—") return number;
    if (!unit) return number;
    if (unit === "%") return `${number}%`;
    if (unit === "倍" || unit === "ratio") return `${number}×`;
    if (unit === "无量纲" || unit === "unitless") return number;
    return zh && /^[\u4e00-\u9fff]/.test(unit) ? `${number} ${unit}` : `${number} ${unit}`;
  }

  function precise(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "—";
    const output = value.toFixed(6);
    return /^-0(?:\.0+)?$/.test(output) ? output.slice(1) : output;
  }

  function adoptState(state, preferredRun = null) {
    ui.data = state;
    ui.viewingRun = preferredRun || state.latestRun || null;
    const available = new Set((ui.viewingRun?.checks || []).map((item) => item.checkId));
    if (!available.has(ui.activeCheckId)) {
      ui.activeCheckId = ui.viewingRun?.checks?.[0]?.checkId || state.checks?.[0]?.id || "";
    }
    ui.scope = "primary";
  }

  async function perform(trigger, task, { builder = false } = {}) {
    if (ui.busy) return;
    ui.busy = true;
    ui.error = "";
    ui.notice = "";
    if (builder) ui.openBuilder = true;
    if (trigger) trigger.disabled = true;
    try {
      await task();
    } catch (error) {
      if (!alive()) return;
      ui.error = error?.message || String(error);
      if (builder) ui.openBuilder = true;
    } finally {
      ui.busy = false;
      if (alive()) paint();
    }
  }

  async function load() {
    try {
      const state = await api.call("numbers.get", {});
      if (!alive()) return;
      adoptState(state);
      ui.error = "";
    } catch (error) {
      if (!alive()) return;
      ui.error = error?.message || String(error);
    }
    if (alive()) paint();
  }

  function noticeBox(kind, text, extra = null) {
    return el(
      "div",
      {
        className: `numbers-message numbers-message-${kind}`,
        role: kind === "error" ? "alert" : kind === "warning" ? "status" : "status",
      },
      el("span", { className: "numbers-message-mark", "aria-hidden": "true", text: kind === "ok" ? "✓" : kind === "error" ? "!" : "i" }),
      el("p", { text }),
      extra,
    );
  }

  function datasetSummaryText(item) {
    return `${item.fileName} · ${item.uniqueRows}/${item.rawRows} ${say("观测/行", "unique/rows")}`;
  }

  function buildToolbar(data) {
    const { dataset } = data;
    const selector = el("select", { id: "numbers-dataset", "aria-label": say("当前数值数据快照", "Current numeric dataset snapshot") });
    for (const item of data.datasets) {
      const option = el("option", {
        value: item.id,
        text: `${item.id === "builtin-seedling" ? say("内置虚构试点", "Bundled fictional pilot") : item.name} · ${item.uniqueRows}/${item.rawRows} ${say("观测/行", "unique/rows")}`,
      });
      if (item.id === dataset.id) option.selected = true;
      selector.append(option);
    }
    selector.disabled = ui.busy || data.datasets.length < 2;
    selector.addEventListener("change", () => {
      void perform(null, async () => {
        const state = await api.call("numbers.setDataset", { id: selector.value });
        ui.activeCheckId = "";
        ui.builderDraft = null;
        adoptState(state);
        ui.notice = say("已切换数据快照；旧复算仍保留在留存记录。", "Dataset snapshot switched; earlier runs remain in history.");
      });
    });
    const importButton = button(say("导入项目内 CSV", "Import project CSV"), "numbers-button", () =>
      perform(null, async () => {
        const result = await api.call("numbers.importCsv", {});
        if (result?.cancelled) return;
        ui.activeCheckId = "";
        ui.builderDraft = null;
        adoptState(result.state);
        ui.notice = say("已读取 CSV 并留存快照；原文件未改动。", "CSV read and snapshot retained; the original file was not changed.");
      }),
    );
    const pilotButton = button(say("打开离线试点", "Open offline pilot"), "numbers-button", () =>
      perform(null, async () => {
        const state = await api.call("numbers.loadPilot", {});
        ui.activeCheckId = "";
        ui.builderDraft = null;
        adoptState(state);
        ui.notice = say("已打开虚构幼苗试点；数据仅作离线演示。", "Opened the fictional seedling pilot for offline demonstration only.");
      }),
    );
    const recomputeButton = button(
      say("重新复算并留存", "Recompute and retain"),
      "primary numbers-button",
      () =>
        perform(null, async () => {
          if (data.dataset?.conflicts?.length) {
            throw new Error(say("请先修正同一标识对应不同记录的问题；不能自行挑选其中一行。", "Resolve conflicting rows sharing one identifier first; no row is chosen for you."));
          }
          const result = await api.call("numbers.recompute", {});
          ui.builderDraft = null;
          ui.viewingRun = result.run;
          ui.activeCheckId = result.run.checks[0]?.checkId || "";
          ui.scope = "primary";
          ui.data = result.state;
          ui.notice = say("已完成本地复算并留存这条记录；原声明与 CSV 均未改动。", "Local recomputation finished and this run was retained; the original statement and CSV were not changed.");
        }),
      { disabled: ui.busy || !data.checks.length },
    );

    return el(
      "div",
      { className: "numbers-toolbar panel" },
      el(
        "div",
        { className: "numbers-dataset-block" },
        el("label", { for: "numbers-dataset", text: say("数据快照", "Dataset snapshot") }),
        el("div", { className: "row numbers-dataset-line" }, selector, el("span", { className: "badge", text: dataset.source === "pilot" ? say("虚构离线试点", "Fictional offline pilot") : say("项目内 CSV 快照", "Project CSV snapshot") })),
        el(
          "p",
          { className: "numbers-provenance" },
          dataset.source === "pilot" ? say("随内置提供，非真实实验；仅有数据，无预存答案。", "Bundled teaching data, not a real experiment; data only, no stored answers.") : dataset.origin,
        ),
        el("p", { className: "numbers-digest", title: dataset.digest, text: `SHA-256 ${dataset.digest.slice(0, 16)}… · ${dataset.rows.length} ${say("行数据", "data rows")}` }),
      ),
      el("div", { className: "numbers-actions" }, recomputeButton, importButton, pilotButton),
    );
  }

  function buildQuality(data) {
    const { dataset } = data;
    const duplicates = dataset.duplicates || [];
    const conflicts = dataset.conflicts || [];
    return el(
      "section",
      { className: "panel numbers-quality", "aria-label": say("输入口径与去重", "Input scope and deduplication") },
      el("h3", { text: say("输入口径与去重", "Input scope and deduplication") }),
      el(
        "p",
        { className: "numbers-summary-line" },
        el("span", {}, el("strong", { text: String(dataset.rawRows) }), say(" 条有数据行", " data rows")),
        el("span", { className: "numbers-separator", text: "→" }),
        el("span", {}, say("去除 ", "removed "), el("strong", { text: String(dataset.duplicateCount ?? duplicates.length) }), say(" 条精确重复", " exact duplicates")),
        el("span", { className: "numbers-separator", text: "→" }),
        el("span", {}, el("strong", { text: String(dataset.uniqueRows) }), say(" 个独立观测", " unique observations")),
      ),
      el("p", {
        className: "numbers-hint",
        text: dataset.keyColumn
          ? say(`每条观测以 ${dataset.keyColumn} 标识；只去除整行完全相同且保留首次出现的重复，不因某项空白删除整行。`, `Each observation is identified by ${dataset.keyColumn}; only exact duplicate rows are removed, keeping the first. A blank outcome never drops the row.`)
          : say("未识别到标识列；仅去除整行相同的精确重复，不因某项空白删除整行。", "No identifier column detected; only exact duplicate rows are removed. A blank outcome never drops the row."),
      }),
      conflicts.length
        ? noticeBox(
            "error",
            say("同一标识对应不同记录，复算已阻止；不会自动选取其中一行。", "Conflicting rows share an identifier; recomputation is blocked and no row is chosen automatically."),
            el(
              "ul",
              { className: "numbers-list compact" },
              conflicts.map((item) =>
                el("li", {
                  text: item.kind === "blank_key"
                    ? say(`第 ${item.line} 行：标识为空`, `Line ${item.line}: blank identifier`)
                    : say(`第 ${item.line} 行与第 ${item.keptLine} 行同标识“${item.key}”但内容不同`, `Line ${item.line} and line ${item.keptLine} share “${item.key}” with different content`),
                }),
              ),
            ),
          )
        : null,
      duplicates.length
        ? el(
            "ul",
            { className: "numbers-list numbers-duplicate-list" },
            duplicates.map((item) =>
              el("li", {
                text: say(
                  `第 ${item.line} 行${item.key ? `（${item.key}）` : ""}与第 ${item.keptLine} 行完全相同：去重保留第 ${item.keptLine} 行；原始行仍在下方快照可查。`,
                  `Line ${item.line}${item.key ? ` (${item.key})` : ""} exactly duplicates line ${item.keptLine}: the first is kept for analysis; the raw row remains visible below.`,
                ),
              }),
            ),
          )
        : null,
    );
  }

  function verdictInfo(status) {
    if (status === "matched") return { className: "is-ok", label: say("数值上一致", "Numerically consistent") };
    if (status === "mismatch") return { className: "is-bad", label: say("与声明不符", "Inconsistent with statement") };
    return { className: "is-warn", label: say("无法判定", "Undetermined") };
  }

  function operandText(operand, isZh) {
    return isZh ? operand.descriptionZh : operand.description;
  }

  function valuesList(rows) {
    return rows.length ? rows.map((row) => row.key || `#${row.line}`).join("、") : "—";
  }

  function collectMissing(scopeResult) {
    const found = [];
    const seen = new Set();
    for (const [role, group] of [[say("参考组", "reference"), scopeResult.result.reference], [say("比较组", "comparison"), scopeResult.result.comparison]]) {
      for (const [partName, part] of [[say("分子", "numerator"), group.numerator], [say("分母", "denominator"), group.denominator]]) {
        for (const row of [...part.missing, ...part.invalid]) {
          const id = `${row.line}:${part.column}:${row.status}`;
          if (seen.has(id)) continue;
          seen.add(id);
          found.push({ ...row, role, partName, column: part.column });
        }
      }
    }
    return found;
  }

  function buildScopeView(runResult, scopeName) {
    const scope = runResult[scopeName];
    const derived = scope.result;
    const ref = derived.reference;
    const cmp = derived.comparison;
    const decimals = runResult.decimals;
    const metricUnit = runResult.metricUnit;
    const differenceUnit = metricUnit === "%" ? say("个百分点", "pp") : metricUnit;
    const missing = collectMissing(scope);
    const claim = scope.claim;
    const verdict = verdictInfo(claim.status);
    const valueText = claim.valueRaw === null ? "—" : withUnit(claim.valueRaw, Math.max(decimals, 4), claim.target === "ratio" ? "×" : claim.target === "difference" ? differenceUnit : claim.target === "relative_change" ? "%" : metricUnit);
    const thresholdText = withUnit(claim.threshold, decimals, claim.target === "ratio" ? "×" : claim.target === "difference" ? differenceUnit : claim.target === "relative_change" ? "%" : metricUnit);

    const metricTable = el(
      "div",
      { className: "numbers-table-scroll" },
      el(
        "table",
        { className: "numbers-table numbers-result-table" },
        el(
          "thead",
          {},
          el("tr", {}, el("th", { scope: "col", text: say("复算项目", "Recomputed quantity") }), el("th", { scope: "col", text: `${say("参考组", "Reference")} ${runResult.reference}` }), el("th", { scope: "col", text: `${say("比较组", "Comparison")} ${runResult.comparison}` })),
        ),
        el(
          "tbody",
          {},
          el("tr", {}, el("th", { scope: "row", text: `${runResult.metricLabel}（${metricUnit}）` }), el("td", { className: "numbers-emphasis", text: withUnit(ref.raw, decimals, metricUnit) }), el("td", { className: "numbers-emphasis", text: withUnit(cmp.raw, decimals, metricUnit) })),
          el("tr", {}, el("th", { scope: "row", text: say("分子 ÷ 分母", "Numerator ÷ denominator") }), el("td", { text: `${format(ref.numerator.value, Number.isInteger(ref.numerator.value) ? 0 : 4)} ÷ ${format(ref.denominator.value, Number.isInteger(ref.denominator.value) ? 0 : 4)}` }), el("td", { text: `${format(cmp.numerator.value, Number.isInteger(cmp.numerator.value) ? 0 : 4)} ÷ ${format(cmp.denominator.value, Number.isInteger(cmp.denominator.value) ? 0 : 4)}` })),
          el("tr", {}, el("th", { scope: "row", text: say("参与观测", "Observations") }), el("td", { text: `${ref.rows} ${say("行", "rows")}` }), el("td", { text: `${cmp.rows} ${say("行", "rows")}` })),
        ),
      ),
    );

    const derivedGrid = el(
      "dl",
      { className: "numbers-derived" },
      el("div", {}, el("dt", { text: say("绝对差", "Absolute difference") }), el("dd", { text: withUnit(derived.differenceRaw, decimals, differenceUnit) })),
      el("div", {}, el("dt", { text: say("相对变化", "Relative change") }), el("dd", { text: withUnit(derived.relativeRaw, decimals, "%") })),
      el("div", {}, el("dt", { text: say("比值", "Ratio") }), el("dd", { text: withUnit(derived.ratioRaw, decimals, "×") })),
    );

    const claimBox = el(
      "div",
      { className: `numbers-claim ${verdict.className}` },
      el("div", { className: "numbers-claim-head" }, el("strong", { text: say("阈值声明比较", "Threshold claim comparison") }), el("span", { className: `numbers-verdict ${verdict.className}`, text: verdict.label })),
      el("blockquote", { text: `“${runResult.claimText}”` }),
      el("p", {
        className: "numbers-decision",
        text:
          claim.status === "unavailable"
            ? say("所需复算值不可得，不能判定声明；不会用缺失值补数或推定分母。", "The required value is unavailable, so the claim cannot be judged. No value or denominator is imputed.")
            : say(
                `程序按未舍入值比较：${valueText} ${claim.operator} ${thresholdText} → ${claim.unroundedComparison ? "成立" : "不成立"}。这里只展示到 ${Math.max(decimals, 4)} 位，判定不用显示舍入值。`,
                `Compared by the program on unrounded values: ${valueText} ${claim.operator} ${thresholdText} → ${claim.unroundedComparison ? "true" : "false"}. Displayed to ${Math.max(decimals, 4)} places only; display rounding is not used for the verdict.`,
              ),
      }),
      el("p", { className: "numbers-hint", text: say("原声明或判断仅作只读对照，不自动改写、不自动生成新结论。", "The original statement is a read-only reference; it is never rewritten or turned into a new claim automatically.") }),
    );

    function formulaCard(roleLabel, group) {
      const raw = group.raw;
      return el(
        "li",
        {},
        el("strong", { text: `${roleLabel} ${group === ref ? runResult.reference : runResult.comparison}` }),
        el("span", { text: `：${say("分子", "numerator")} ${operandText(group.numerator, zh)} = ${group.numerator.ok ? format(group.numerator.value, Number.isInteger(group.numerator.value) ? 0 : 4) : "—"}；${say("分母", "denominator")} ${operandText(group.denominator, zh)} = ${group.denominator.ok ? format(group.denominator.value, Number.isInteger(group.denominator.value) ? 0 : 4) : "—"}；(${say("分子", "numerator")} ÷ ${say("分母", "denominator")}) × ${format(runResult.scale, 1)} = ${withUnit(raw, decimals, metricUnit)}。` }),
      );
    }

    const process = el(
      "div",
      { className: "numbers-process" },
      el("h4", { text: say("复算过程与缺失处理", "Recomputation and missing values") }),
      el("ol", { className: "numbers-steps" }, formulaCard(say("参考组", "Reference"), ref), formulaCard(say("比较组", "Comparison"), cmp), el("li", { text: say(`差值 = 比较组 − 参考组 = ${withUnit(derived.differenceRaw, decimals, differenceUnit)}；相对变化 = 差值 ÷ 参考组 × 100% = ${withUnit(derived.relativeRaw, decimals, "%")}；参考组为 0 时不计算相对变化与比值。`, `Difference = comparison − reference = ${withUnit(derived.differenceRaw, decimals, differenceUnit)}; relative change = difference ÷ reference × 100% = ${withUnit(derived.relativeRaw, decimals, "%")}. Relative change and ratio are undefined for a zero reference.`) })),
      missing.length
        ? el(
            "div",
            { className: "numbers-missing" },
            el("strong", { text: say("缺失或无效项（行未删除）", "Missing or invalid items (rows retained)") }),
            el(
              "ul",
              { className: "numbers-list compact" },
              missing.map((item) =>
                el("li", {
                  text: say(
                    `${item.role}${item.partName}，第 ${item.line} 行${item.key ? `（${item.key}）` : ""}，列 ${item.column}：${item.status === "invalid" ? `无效数值“${item.raw}”` : "空白/缺失"}。该行仍在快照中；按上方运算决定跳过或阻止本指标，不当作 0，不影响它参与的其他指标。`,
                    `${item.partName} in ${item.role}, line ${item.line}${item.key ? ` (${item.key})` : ""}, column ${item.column}: ${item.status === "invalid" ? `invalid value “${item.raw}”` : "blank/missing"}. The row stays in the snapshot; the selected operation skips or blocks this metric, never substitutes zero, and leaves other outcomes unaffected.`,
                  ),
                }),
              ),
            ),
          )
        : null,
    );

    function locatorGroup(label, group) {
      const rowsMap = new Map();
      const numeratorName = group.numerator.column || say("行数", "rows");
      const denominatorName = group.denominator.column || say("行数", "rows");
      function add(part, columnName) {
        for (const row of [...part.rows, ...part.missing, ...part.invalid]) {
          const entry = rowsMap.get(row.line) || { line: row.line, key: row.key, values: [] };
          const status = row.status === "used" ? "" : row.status === "invalid" ? say("无效", "invalid") : say("空白/缺失", "blank/missing");
          const display = row.raw === "" ? "∅" : row.raw;
          const text = `${columnName} = ${display}${status ? `（${status}）` : ""}`;
          if (!entry.values.includes(text)) entry.values.push(text);
          rowsMap.set(row.line, entry);
        }
      }
      add(group.numerator);
      add(group.denominator);
      const entries = [...rowsMap.values()].sort((left, right) => left.line - right.line);
      return el(
        "div",
        { className: "numbers-locator-group" },
        el("h4", { text: `${label} ${group === ref ? runResult.reference : runResult.comparison} · ${group.rows} ${say("行", "rows")}` }),
        group.numerator.column || group.denominator.column
          ? el(
              "div",
              { className: "numbers-table-scroll" },
              el(
                "table",
                { className: "numbers-table numbers-locator-table" },
                el("thead", {}, el("tr", {}, el("th", { scope: "col", text: say("原始行", "Raw line") }), el("th", { scope: "col", text: say("标识", "Identifier") }), el("th", { scope: "col", text: say("取值与状态", "Value and status") }))),
                el("tbody", {}, entries.map((entry) => el("tr", {}, el("td", { className: "numbers-mono", text: String(entry.line) }), el("td", { className: "numbers-mono", text: entry.key || "—" }), el("td", { text: entry.values.join("；") })))),
              ),
            )
          : el("p", { className: "numbers-hint", text: say(`使用全部 ${group.rows} 行计数；逐行见下方原始快照。`, `Counts all ${group.rows} rows; inspect each line in the raw snapshot below.`) }),
      );
    }

    const locatorCount = ref.rows + cmp.rows;
    const locator = el(
      "details",
      { className: "numbers-locators", open: locatorCount <= 24 },
      el("summary", { text: say(`输入行定位 · ${locatorCount} 个组内观测`, `Input row locations · ${locatorCount} in-group observations`) }),
      el("p", { className: "numbers-hint", text: say("行号对应当前数据快照（含表头计为第 1 行、空行也占行号）；去重行与敏感性排除行不会计入此分组。", "Line numbers refer to the retained data snapshot (header is line 1; blank physical lines still advance numbering). Duplicate and sensitivity-excluded rows do not contribute here.") }),
      el("div", { className: "numbers-locator-columns" }, locatorGroup(say("参考组", "Reference"), ref), locatorGroup(say("比较组", "Comparison"), cmp)),
    );

    return el("div", { className: "numbers-scope" }, claimBox, metricTable, derivedGrid, process, locator);
  }

  function buildResult(data) {
    if (!data.checks.length) {
      return el("section", { className: "panel numbers-empty-result" }, el("h3", { text: say("当前数据还没有核对项", "No checks for this dataset yet") }), el("p", { text: say("展开下方“添加自定义核对”以定义分子、分母、单位与阈值；或打开内置离线试点恢复示例。", "Use Add a custom check below to define a numerator, denominator, unit, and threshold; or open the bundled pilot to restore the example.") }));
    }
    const run = ui.viewingRun;
    if (!run) {
      return el("section", { className: "panel numbers-empty-result" }, el("h3", { text: say("尚未生成复算记录", "No retained run yet") }), el("p", { text: say("核对口径已定义；点击“重新复算并留存”。本页不会执行表达式或脚本。", "The check is defined; choose Recompute and retain. This page never executes expressions or scripts.") }));
    }
    const runResult = run.checks.find((item) => item.checkId === ui.activeCheckId) || run.checks[0];
    if (!runResult) return null;
    const tabs = el(
      "div",
      { className: "numbers-check-tabs", role: "group", "aria-label": say("核对项目", "Checks") },
      run.checks.map((item) => {
        const verdict = verdictInfo(item.primary.claim.status);
        const selected = item.checkId === runResult.checkId;
        const removeCurrent = data.checks.some((check) => check.id === item.checkId);
        return button(
          "",
          `numbers-check-tab ${selected ? "is-active" : ""}`,
          () => {
            ui.activeCheckId = item.checkId;
            ui.scope = "primary";
            paint();
          },
          {
            "aria-pressed": selected ? "true" : "false",
            children: [el("span", { className: "numbers-check-title", text: item.title }), el("span", { className: `numbers-check-state ${verdict.className}`, text: verdict.label })],
          },
        );
      }),
    );
    const removeCheck = data.checks.find((check) => check.id === runResult.checkId)
      ? button(say("移除此核对", "Remove check"), "numbers-button numbers-quiet-danger", (trigger) =>
          perform(trigger, async () => {
            const state = await api.call("numbers.removeCheck", { id: runResult.checkId });
            ui.activeCheckId = "";
            adoptState(state);
            ui.notice = say("已移除核对项目；历史复算仍保留，可反查。", "The check was removed; retained runs remain available for lookup.");
          }),
        )
      : null;
    const scopes = runResult.sensitivity
      ? el(
          "div",
          { className: "numbers-scope-tabs", role: "group", "aria-label": say("分析口径", "Analysis scope") },
          button(say(`主分析 · ${runResult.primary.scopeRows} 个观测`, `Primary · ${runResult.primary.scopeRows} observations`), `numbers-scope-tab ${ui.scope === "primary" ? "is-active" : ""}`, () => {
            ui.scope = "primary";
            paint();
          }, { "aria-pressed": ui.scope === "primary" ? "true" : "false" }),
          button(say(`敏感性 · ${runResult.sensitivity.scopeRows} 个观测（排除 ${runResult.excludedRows.length} 行）`, `Sensitivity · ${runResult.sensitivity.scopeRows} observations (${runResult.excludedRows.length} excluded)`), `numbers-scope-tab ${ui.scope === "sensitivity" ? "is-active" : ""}`, () => {
            ui.scope = "sensitivity";
            paint();
          }, { "aria-pressed": ui.scope === "sensitivity" ? "true" : "false" }),
        )
      : el("p", { className: "numbers-hint", text: say("此核对未声明敏感性排除规则，只有主分析。", "No sensitivity exclusion rule was declared, so only the primary scope is shown.") });
    const activeScope = runResult.sensitivity && ui.scope === "sensitivity" ? "sensitivity" : "primary";
    const sensitivityRule = runResult.exclusion
      ? el("p", {
          className: "numbers-scope-note",
          text: activeScope === "sensitivity"
            ? say(`当前为敏感性口径：仅排除 ${runResult.exclusion.column} = ${runResult.exclusion.equals} 的 ${runResult.excludedRows.length} 行${runResult.excludedRows.length ? `（${runResult.excludedRows.map((row) => `第 ${row.line} 行 ${row.key || ""}`).join("、")}）` : ""}；其他指标仍按各自声明计算。`, `Sensitivity scope: only ${runResult.excludedRows.length} row(s) with ${runResult.exclusion.column} = ${runResult.exclusion.equals} are excluded${runResult.excludedRows.length ? ` (${runResult.excludedRows.map((row) => `line ${row.line} ${row.key || ""}`).join(", ")})` : ""}; other outcomes keep their own rules.`)
            : say(`主分析保留全部去重观测；${runResult.exclusion.column} = ${runResult.exclusion.equals} 仅在敏感性口径排除。`, `Primary keeps all unique observations; ${runResult.exclusion.column} = ${runResult.exclusion.equals} is excluded only in the sensitivity scope.`),
        })
      : null;
    const actions = el(
      "div",
      { className: "numbers-result-actions" },
      button(say("复制为结论草稿", "Copy as claim draft"), "numbers-button", (trigger) =>
        perform(trigger, async () => {
          const response = await api.call("numbers.draft", { runId: run.id });
          await api.call("core.copy", { text: response.text });
          ui.notice = say("已复制含公式、判定与行号的 Markdown 草稿；尚未写入任何结论。", "Copied a Markdown draft with formulas, verdicts, and line locations; nothing was written to a claim.");
        }),
      ),
      button(say("前往结论与证据", "Open Claims"), "numbers-button", () => {
        api.go("claims", {});
      }),
      button(say("导出复算记录 Markdown", "Export run as Markdown"), "numbers-button", (trigger) =>
        perform(trigger, async () => {
          const response = await api.call("numbers.export", { runId: run.id });
          if (!response?.saved) return;
          ui.notice = say(`已另存为 ${response.saved}；未覆盖现有文件。`, `Saved as ${response.saved}; no existing file was overwritten.`);
        }),
      ),
      removeCheck,
    );
    return el(
      "div",
      { className: "numbers-result-area" },
      run.dataset.id !== data.dataset.id
        ? noticeBox("warning", say(`正在反查历史快照 ${run.dataset.name} 的留存记录；上方当前数据与原始表仍是 ${data.dataset.name}。`, `Inspecting a retained run for ${run.dataset.name}; the active dataset and raw table above remain ${data.dataset.name}.`))
        : null,
      tabs,
      el(
        "section",
        { className: "panel numbers-result", "aria-label": runResult.title },
        el(
          "header",
          { className: "numbers-result-head" },
          el("div", {}, el("h3", { text: runResult.metricLabel }), el("p", { className: "numbers-unit", text: say(`单位 ${runResult.metricUnit} · 显示 ${runResult.decimals} 位小数 · 原值与归属见下表`, `Unit ${runResult.metricUnit} · ${runResult.decimals} display decimal place(s) · raw inputs below`) })),
          el("span", { className: "badge", text: `${runResult.comparison} − ${runResult.reference}` }),
        ),
        scopes,
        sensitivityRule,
        buildScopeView(runResult, activeScope),
        actions,
      ),
    );
  }

  function uniqueValues(dataset, column) {
    const values = [];
    const seen = new Set();
    for (const row of dataset.rows) {
      const value = String(row.values[column] ?? "").trim();
      if (!value || seen.has(value)) continue;
      seen.add(value);
      values.push(value);
      if (values.length >= 80) break;
    }
    return values;
  }

  function numericColumns(dataset) {
    return dataset.headers.filter((column) => {
      const samples = dataset.rows.slice(0, 30).map((row) => row.values[column]).filter((value) => String(value ?? "").trim() !== "");
      return samples.length > 0 && samples.some((value) => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(String(value).trim()));
    });
  }

  function buildBuilder(data) {
    const { dataset } = data;
    const columns = dataset.headers;
    const numeric = numericColumns(dataset);
    const groupDefault = columns.find((column) => /treatment|group|arm|condition|组|处理/i.test(column)) || columns[0];
    const groupValues = uniqueValues(dataset, groupDefault);
    const numColumnDefault = numeric.find((column) => column !== groupDefault) || columns[0];
    const denColumnDefault = numeric.find((column) => column !== numColumnDefault) || columns[0];
    const draft = ui.builderDraft || {};
    function field(labelText, control, hint = "") {
      return el("label", { className: "numbers-field" }, el("span", { text: labelText }), control, hint ? el("small", { text: hint }) : null);
    }
    function select(name, options, value, onChange = null) {
      const node = el("select", { name });
      for (const item of options) {
        const option = typeof item === "object" ? el("option", { value: item.value, text: item.label }) : el("option", { value: item, text: item });
        if (String(value ?? "") === String(typeof item === "object" ? item.value : item)) option.selected = true;
        node.append(option);
      }
      if (onChange) node.addEventListener("change", () => onChange(node));
      return node;
    }
    function input(name, value, attrs = {}) {
      return el("input", { name, type: "text", value: value ?? "", autocomplete: "off", ...attrs });
    }
    const metricDraft = draft.metric || {};
    const numDraft = metricDraft.numerator || {};
    const denDraft = metricDraft.denominator || {};
    const claimDraft = draft.claim || {};
    const titleInput = input("title", draft.title || "", { maxlength: "120", required: true, placeholder: say("例如：相对萌发改善是否超过 25%？", "e.g. Is relative germination improvement above 25%?") });
    const labelInput = input("metricLabel", metricDraft.label || "", { maxlength: "80", placeholder: say("例如：萌发率", "e.g. Germination") });
    const groupSelect = select("groupBy", columns, draft.groupBy || groupDefault);
    const referenceSelect = select("reference", uniqueValues(dataset, draft.groupBy || groupDefault), draft.reference || groupValues[0] || "");
    const comparisonSelect = select("comparison", uniqueValues(dataset, draft.groupBy || groupDefault), draft.comparison || groupValues[1] || groupValues[0] || "");
    groupSelect.addEventListener("change", () => {
      const values = uniqueValues(dataset, groupSelect.value);
      for (const target of [referenceSelect, comparisonSelect]) {
        const selected = target.value;
        target.replaceChildren(...values.map((value) => el("option", { value, text: value })));
        target.value = values.includes(selected) ? selected : values[0] || "";
      }
      if (comparisonSelect.value === referenceSelect.value && values.length > 1) comparisonSelect.value = values[1];
    });
    const numOpSelect = select("numOp", ["sum", "sum_valid", "count_valid", "count_nonempty", "count_rows"], numDraft.op || "sum");
    const numColumnSelect = select("numColumn", columns, numDraft.column || numColumnDefault);
    const denOpSelect = select("denOp", ["sum", "count_valid", "count_nonempty", "count_rows"], denDraft.op || "sum");
    const denColumnSelect = select("denColumn", columns, denDraft.column || denColumnDefault);
    const scaleInput = el("input", { name: "scale", type: "number", value: metricDraft.scale ?? 100, step: "any", min: "0" });
    const unitInput = input("metricUnit", metricDraft.unit ?? "%", { maxlength: "30" });
    const decimalsInput = el("input", { name: "decimals", type: "number", value: draft.display?.decimals ?? 1, min: "0", max: "8", step: "1", required: true });
    const excludeColumnSelect = select("excludeColumn", [{ value: "", label: say("不设置敏感性排除", "No sensitivity exclusion") }, ...columns], draft.exclusion?.column || "");
    const excludeValueInput = input("excludeValue", draft.exclusion?.equals || "", { maxlength: "160", placeholder: say("仅在此列等于该值时排除", "Exclude only when this column equals this value") });
    const statementInput = input("statement", claimDraft.text || "", { maxlength: "240", required: true, placeholder: say("例如：相对萌发改善超过 25%", "e.g. Relative germination improvement exceeds 25%") });
    const targetSelect = select("target", [
      { value: "relative_change", label: say("相对变化（%）", "Relative change (%)") },
      { value: "difference", label: say("绝对差（同指标单位；百分比为百分点）", "Difference (metric unit; percentage points for %)") },
      { value: "comparison_value", label: say("比较组复算值（同指标单位）", "Comparison group value (metric unit)") },
      { value: "reference_value", label: say("参考组复算值（同指标单位）", "Reference group value (metric unit)") },
      { value: "ratio", label: say("比值（倍／倍数）", "Ratio (fold)") },
    ], claimDraft.target || "relative_change");
    const operatorSelect = select("operator", OPS, claimDraft.operator || ">");
    const thresholdInput = el("input", { name: "threshold", type: "number", value: claimDraft.threshold ?? 25, step: "any", required: true });

    const form = el(
      "form",
      { className: "numbers-builder-form", novalidate: true },
      el(
        "fieldset",
        {},
        el("legend", { text: say("这次核对是什么", "What is being checked") }),
        el("div", { className: "numbers-fields" }, field(say("核对名称", "Check name"), titleInput), field(say("指标名称", "Outcome label"), labelInput), field(say("指标单位", "Outcome unit"), unitInput, say("如 %、mm；缩放只做单位倍数。", "e.g. %, mm; scaling is a unit factor.")), field(say("缩放倍数", "Scale factor"), scaleInput, say("百分率通常填 100；均值填 1。", "Use 100 for percentages; 1 for means.")), field(say("显示小数位", "Display decimals"), decimalsInput, say("判定仍使用未舍入值。", "Verdicts still use unrounded values."))),
      ),
      el(
        "fieldset",
        {},
        el("legend", { text: say("通用分子 ÷ 分母", "Generic numerator ÷ denominator") }),
        el("p", { className: "numbers-hint", text: say("全部数值求和：任一缺失即使指标不可得；可用数值求和：跳过缺失；计数有效值：只计可解析数字；计数非空：只计非空文本；计数行：每组行数。缺失行始终保留，计数行忽略列选择。", "Sum all: any missing blocks this metric. Sum available: skip missing. Count valid: numeric values only. Count non-empty: nonblank text only. Count rows: group size. Missing rows are always retained; row counts ignore column choices.") }),
        el("div", { className: "numbers-fields" }, field(say("分子运算", "Numerator operation"), numOpSelect), field(say("分子列", "Numerator column"), numColumnSelect), field(say("分母运算", "Denominator operation"), denOpSelect), field(say("分母列", "Denominator column"), denColumnSelect)),
      ),
      el(
        "fieldset",
        {},
        el("legend", { text: say("分组、方向与敏感性", "Grouping, direction, and sensitivity") }),
        el("div", { className: "numbers-fields" }, field(say("分组列", "Group column"), groupSelect), field(say("参考组（减数／分母基线）", "Reference group (baseline)"), referenceSelect), field(say("比较组（被减数）", "Comparison group"), comparisonSelect), field(say("敏感性可选排除列", "Optional sensitivity column"), excludeColumnSelect), field(say("排除值", "Excluded value"), excludeValueInput)),
        el("p", { className: "numbers-hint", text: say("绝对差 = 比较组 − 参考组；相对变化 = 绝对差 ÷ 参考组 × 100%。排除只作用于敏感性口径；主分析保留全部去重观测。", "Difference = comparison − reference; relative change = difference ÷ reference × 100%. Exclusions affect only sensitivity; primary keeps every unique observation.") }),
      ),
      el(
        "fieldset",
        {},
        el("legend", { text: say("要比较的数值声明", "Numeric statement to compare") }),
        el("div", { className: "numbers-fields" }, field(say("声明原文或待核判断", "Original statement or expectation"), statementInput), field(say("比较对象", "Value to compare"), targetSelect), field(say("比较符号", "Operator"), operatorSelect), field(say("阈值", "Threshold"), thresholdInput)),
        el("p", { className: "numbers-hint", text: say("阈值单位随比较对象自动确定：相对变化用 %，比值用倍，绝对差沿用指标单位（指标为 % 时称百分点）。程序不解析自然语言，也不会自动修改声明。", "The threshold unit follows the selected value: % for relative change, fold for ratio, and the metric unit for difference (percentage points when the metric is %). Natural language is not parsed and the statement is never edited.") }),
      ),
      el(
        "div",
        { className: "numbers-builder-actions" },
        el("button", { type: "submit", className: "primary numbers-button", disabled: ui.busy, text: say("保存并复算", "Save and recompute") }),
        button(say("清空", "Clear"), "numbers-button", () => {
          ui.builderDraft = null;
          ui.openBuilder = false;
          paint();
        }, { disabled: ui.busy }),
      ),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const scale = Number(scaleInput.value);
      const decimals = Number(decimalsInput.value);
      const threshold = Number(thresholdInput.value);
      const spec = {
        title: titleInput.value.trim(),
        groupBy: groupSelect.value,
        reference: referenceSelect.value,
        comparison: comparisonSelect.value,
        metric: {
          label: labelInput.value.trim(),
          numerator: { op: numOpSelect.value, column: numColumnSelect.value },
          denominator: { op: denOpSelect.value, column: denColumnSelect.value },
          scale,
          unit: unitInput.value.trim(),
        },
        exclusion: excludeColumnSelect.value ? { column: excludeColumnSelect.value, equals: excludeValueInput.value.trim() } : null,
        claim: { text: statementInput.value.trim(), target: targetSelect.value, operator: operatorSelect.value, threshold },
        display: { decimals },
      };
      ui.builderDraft = spec;
      const submit = form.querySelector('button[type="submit"]');
      void perform(submit, async () => {
        const added = await api.call("numbers.addCheck", { spec });
        const result = await api.call("numbers.recompute", {});
        ui.builderDraft = null;
        ui.openBuilder = false;
        ui.viewingRun = result.run;
        ui.activeCheckId = added.checkId || result.run.checks[0]?.checkId || "";
        ui.scope = "primary";
        ui.data = result.state;
        ui.notice = say("已保存自定义核对并复算；如含敏感性规则，可切换两种口径。", "Custom check saved and recomputed; switch scopes if a sensitivity rule was declared.");
      }, { builder: true });
    });
    return el(
      "details",
      { className: "panel numbers-builder", open: ui.openBuilder, on: { toggle: (event) => { ui.openBuilder = event.currentTarget.open; } } },
      el("summary", { text: say("添加自定义核对", "Add a custom check") }),
      el("p", { className: "numbers-hint", text: say("定义可重复计算的分数、均值、计数或其派生值；仅做固定算术，不执行公式脚本、不读取项目外文件、不调用模型。", "Define a repeatable fraction, mean, count, or derived value. Only fixed arithmetic is performed: no scripts, no files outside the project snapshot, and no model calls.") }),
      form,
    );
  }

  function buildRaw(data, activeRunResult, activeScope) {
    const { dataset } = data;
    const removed = new Set((dataset.duplicates || []).map((item) => item.line));
    const used = new Set();
    const excluded = new Set();
    if (activeRunResult) {
      const scope = activeRunResult[activeScope];
      for (const group of [scope.result.reference, scope.result.comparison]) {
        for (const part of [group.numerator, group.denominator]) {
          for (const row of [...part.rows, ...part.missing, ...part.invalid]) used.add(row.line);
        }
      }
      if (activeScope === "sensitivity") for (const row of activeRunResult.excludedRows) excluded.add(row.line);
    }
    return el(
      "details",
      { className: "panel numbers-raw", open: ui.openRaw, on: { toggle: (event) => { ui.openRaw = event.currentTarget.open; } } },
      el("summary", { text: say(`原始数据快照 · ${dataset.rows.length} 行 × ${dataset.headers.length} 列`, `Raw data snapshot · ${dataset.rows.length} rows × ${dataset.headers.length} columns`) }),
      el("p", { className: "numbers-hint", text: say("这是导入时留存的只读快照；标色仅帮助反查当前口径。单元格一律按普通文本显示，不执行其中的公式或命令。", "This is the read-only snapshot retained on import; tinting only helps locate the active scope. Cells are plain text and never execute formulas or commands.") }),
      el(
        "div",
        { className: "numbers-table-scroll numbers-raw-scroll", tabindex: "0", role: "region", "aria-label": say("原始 CSV 快照表", "Raw CSV snapshot table") },
        el(
          "table",
          { className: "numbers-table numbers-raw-table" },
          el("thead", {}, el("tr", {}, el("th", { scope: "col", text: say("行", "Line") }), el("th", { scope: "col", text: say("分析状态", "Analysis status") }), ...dataset.headers.map((header) => el("th", { scope: "col", text: header })))),
          el(
            "tbody",
            {},
            dataset.rows.map((row) => {
              const rowClass = removed.has(row.line) ? "is-removed" : excluded.has(row.line) ? "is-excluded" : used.has(row.line) ? "is-used" : "";
              const status = removed.has(row.line) ? say("精确重复·不纳入", "Duplicate · excluded") : excluded.has(row.line) ? say("敏感性排除", "Sensitivity exclusion") : used.has(row.line) ? say("当前口径参与", "In active scope") : say("保留未参与", "Retained · not used");
              return el("tr", { className: rowClass }, el("th", { scope: "row", className: "numbers-mono", text: String(row.line) }), el("td", { className: "numbers-row-status", text: status }), ...dataset.headers.map((header) => el("td", { text: String(row.values[header] ?? "") || "∅" })));
            }),
          ),
        ),
      ),
    );
  }

  function buildHistory(data) {
    const list = data.runSummaries || [];
    return el(
      "details",
      { className: "panel numbers-history", open: ui.openHistory, on: { toggle: (event) => { ui.openHistory = event.currentTarget.open; } } },
      el("summary", { text: say(`留存与反查 · ${list.length} 条复算记录`, `Retention and lookup · ${list.length} retained run(s)`) }),
      el("p", { className: "numbers-hint", text: say("每次复算按当时数据快照、核对口径与未舍入数值留存，独立于后续修改；选择旧记录只查看，不覆盖新结果。最多保留最近 40 条。", "Each run is retained with its dataset snapshot digest, check definition, and raw numeric values, independently of later changes. Viewing an old run never overwrites newer results. Up to 40 recent runs are kept.") }),
      list.length
        ? el(
            "div",
            { className: "numbers-history-list" },
            list.map((item) => {
              const active = ui.viewingRun?.id === item.id;
              return button(
                "",
                `numbers-history-row ${active ? "is-active" : ""}`,
                (trigger) =>
                  perform(trigger, async () => {
                    const response = await api.call("numbers.getRun", { id: item.id });
                    ui.viewingRun = response.run;
                    ui.activeCheckId = response.run.checks[0]?.checkId || "";
                    ui.scope = "primary";
                    ui.notice = response.run.dataset.id === data.dataset?.id
                      ? say("正在查看留存记录；上方口径若无变化则仍是最新可用复算。", "Viewing a retained run; if the definition is unchanged it is still the latest available computation.")
                      : say("正在反查另一份数据快照的留存记录；上方当前数据未改变。", "Inspecting a retained run for another dataset snapshot; the active dataset was not changed.");
                  }),
                {
                  "aria-pressed": active ? "true" : "false",
                  children: [
                    el("span", { className: "numbers-history-time", text: new Date(item.at).toLocaleString(zh ? "zh-CN" : "en-US", { hour12: false }) }),
                    el("span", { className: "numbers-history-main", text: `${item.datasetName} · ${item.firstTitle}${item.checkCount > 1 ? ` +${item.checkCount - 1}` : ""}` }),
                    el("span", { className: "numbers-history-meta", text: `${item.uniqueRows}/${item.rawRows} ${say("观测/行", "obs/rows")} · sha256:${item.digest.slice(0, 8)} · ${item.id.slice(0, 12)}…` }),
                  ],
                },
              );
            }),
          )
        : el("p", { className: "numbers-empty-inline", text: say("还没有留存记录。点击“重新复算并留存”生成第一条结果。", "No retained runs yet. Choose Recompute and retain to create the first result.") }),
    );
  }

  function paint() {
    if (!alive()) return;
    if (!ui.data) {
      root.replaceChildren(
        ui.error
          ? noticeBox("error", ui.error, button(say("重试读取", "Retry"), "numbers-button", () => void load()))
          : el("div", { className: "panel numbers-loading", role: "status", text: say("正在读取数值核对留存…", "Loading retained numeric checks…") }),
      );
      return;
    }
    const data = ui.data;
    const content = [];
    if (ui.error) content.push(noticeBox("error", ui.error));
    if (ui.notice) content.push(noticeBox("ok", ui.notice));
    if (data.isStale && data.latestRun && data.checks.length) {
      content.push(noticeBox("warning", say("当前数据或核对口径已变化，上次留存可能已过期；请重新复算。旧记录仍保留在下方。", "The dataset or check definition changed, so the last retained run may be stale. Recompute; old runs remain below.")));
    }
    content.push(buildToolbar(data));
    content.push(buildQuality(data));
    content.push(buildResult(data));
    content.push(buildBuilder(data));
    const activeRunResult = ui.viewingRun?.dataset?.id === data.dataset?.id
      ? ui.viewingRun.checks.find((item) => item.checkId === ui.activeCheckId) || ui.viewingRun.checks[0] || null
      : null;
    const activeScope = activeRunResult?.sensitivity && ui.scope === "sensitivity" ? "sensitivity" : "primary";
    content.push(buildRaw(data, activeRunResult, activeScope));
    content.push(buildHistory(data));
    content.push(el("p", { className: "numbers-footnote", text: say("本地描述性复算 · 不执行公式或脚本 · 不调用模型 · 不自动修改原文、原 CSV 或研究记录", "Local descriptive recomputation · no formula or script execution · no model calls · original wording, CSV, and research records are never auto-edited") }));
    root.replaceChildren(...content);
  }

  if (!api?.state?.id && api?.state) {
    root.replaceChildren(noticeBox("warning", say("请先在主壳选择或打开一个本地项目，再使用数值核对。", "Choose or open a local project in the workspace shell before using numeric checks.")));
    return () => {
      disposed = true;
    };
  }
  paintLoading();
  await load();

  function paintLoading() {
    root.replaceChildren(el("div", { className: "panel numbers-loading", role: "status", text: say("正在读取数值核对留存…", "Loading retained numeric checks…") }));
  }

  return () => {
    disposed = true;
  };
}
