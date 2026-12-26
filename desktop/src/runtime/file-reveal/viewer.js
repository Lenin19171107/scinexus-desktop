// Adds file-reveal entry points to the right-pane file viewer and its file tabs.
;(() => {
  'use strict';

  const reveal = window.__osReveal;
  if (!reveal ||
      typeof reveal !== 'object' ||
      typeof reveal.available !== 'function' ||
      !reveal.available() ||
      typeof reveal.actionsFor !== 'function' ||
      typeof reveal.appendItems !== 'function' ||
      typeof reveal.showContextMenu !== 'function') return;
  if (window.__osReveal_viewer) return;
  window.__osReveal_viewer = { version: 1 };

  const LOCALE = window.__oseLanguage === 'en' || (!window.__oseLanguage && reveal.language === 'en') ? 'en' : 'zh';
  const t = (zh, en) => LOCALE === 'en' ? en : zh;
  const TOOLBAR_SELECTOR = '.atlas-file-toolbar';
  const CONTROLS_SELECTOR = '.atlas-file-controls';
  const IDENTITY_SELECTOR = '.atlas-file-identity';
  const NAME_SELECTOR = '.atlas-file-name';
  const LOCATION_SELECTOR = '.atlas-file-location';
  const FOLDERS_SELECTOR = '.atlas-file-folders';
  const TAB_RAIL_SELECTOR = '.inspector-tabs';
  const TAB_PAIR_SELECTOR = '.inspector-tab-pair';
  const FILE_TAB_PAIR_SELECTOR = '.inspector-tab-pair[data-kind="file"]';
  const TAB_BUTTON_SELECTOR = '.inspector-tab[role="tab"], button.inspector-tab, [role="tab"]';
  const MENU_SELECTOR = '[data-component="dropdown-menu-content"], [role="menu"]';
  const MENU_ITEM_SELECTOR = '[data-slot="dropdown-menu-item"], [role="menuitem"]';
  const TRIGGER_SELECTOR = '[data-slot="dropdown-menu-trigger"], [aria-haspopup="true"]';
  const FOLDER_ATTR = 'data-os-reveal-folder';
  const FOLDER_SLOT_ATTR = 'data-os-reveal-folder-slot';
  const FOLDER_SELECTOR = `[${FOLDER_ATTR}]`;
  const DEFAULT_LABEL = t('在文件资源管理器中显示', 'Reveal in File Explorer');
  const REASON_UNKNOWN_PATH = t(
    '无法确定此文件的路径，暂时不能定位文件。',
    'Could not determine the path of this file, so it cannot be revealed right now.',
  );
  const REASON_UNAVAILABLE = t(
    '暂时无法定位此文件，请稍后重试。',
    'This file cannot be revealed right now. Try again later.',
  );
  const REASON_NO_ACTION = t(
    '当前文件不支持在文件资源管理器中显示。',
    'This file cannot be revealed in File Explorer.',
  );
  const RELEVANT_NODE_SELECTOR = [
    TOOLBAR_SELECTOR,
    '.atlas-file-view',
    CONTROLS_SELECTOR,
    IDENTITY_SELECTOR,
    NAME_SELECTOR,
    LOCATION_SELECTOR,
    FOLDERS_SELECTOR,
    '[data-component="dropdown-menu-content"]',
    '[role="menu"]',
    TAB_RAIL_SELECTOR,
    TAB_PAIR_SELECTOR,
  ].join(',');

  const LOCATION_FAMILIES = [
    ['session', ['session scratch', 'session files', '对话临时目录', '对话文件']],
    ['project', ['project files', '项目文件']],
    ['connectedFile', ['connected file', '已连接文件']],
    ['connectedFolder', ['connected folder', '已连接文件夹']],
  ];

  const buttonStates = new WeakMap();
  const processedMenus = new WeakSet();
  let syncScheduled = false;
  let deferredSyncTimer = 0;

  function labelText() {
    const value = reveal.labels && reveal.labels.reveal;
    return typeof value === 'string' && value.trim() ? value.trim() : DEFAULT_LABEL;
  }

  function textOf(element) {
    return element && typeof element.textContent === 'string' ? element.textContent.trim() : '';
  }

  function attrOf(element, name) {
    return element && typeof element.getAttribute === 'function'
      ? (element.getAttribute(name) || '').trim()
      : '';
  }

  function setAttribute(element, name, value) {
    if (element.getAttribute(name) !== value) element.setAttribute(name, value);
  }

  function removeAttribute(element, name) {
    if (element.hasAttribute(name)) element.removeAttribute(name);
  }

  function originElement(event) {
    const target = event.target;
    if (!target) return null;
    if (target.nodeType === 1) return target;
    return target.parentElement || null;
  }

  function contextIds() {
    let context;
    try {
      context = typeof reveal.context === 'function' ? reveal.context() : undefined;
    } catch {
      context = undefined;
    }
    const ids = {};
    if (context && typeof context.sessionID === 'string' && context.sessionID.trim()) {
      ids.sessionID = context.sessionID.trim();
    }
    if (context && typeof context.projectID === 'string' && context.projectID.trim()) {
      ids.projectID = context.projectID.trim();
    }
    return ids;
  }

  function isAbsolutePath(value) {
    return typeof value === 'string' && /^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(value.trim());
  }

  function normalizeRelative(value) {
    let path = String(value || '').trim().replace(/\\/g, '/');
    while (path.startsWith('./')) path = path.slice(2);
    path = path.replace(/\/{2,}/g, '/');
    if (path.length > 1 && path.endsWith('/')) path = path.replace(/\/+$/, '');
    return path;
  }

  function normalizeCompare(value) {
    return String(value || '').trim().replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '').toLowerCase();
  }

  function hasSeparator(value) {
    const text = String(value || '').trim();
    if (!text || isAbsolutePath(text)) return false;
    return /[\\/]/.test(text);
  }

  function baseName(value) {
    const path = String(value || '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
    const index = path.lastIndexOf('/');
    return index >= 0 ? path.slice(index + 1) : path;
  }

  function joinPath(directory, name) {
    const dir = String(directory || '').trim();
    const file = String(name || '').trim();
    if (!dir) return file;
    if (!file) return dir;
    if (/[\\/]$/.test(dir)) return dir + file;
    const separator = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
    return dir + separator + file;
  }

  function firstTitleSegment(title) {
    const text = String(title || '').trim();
    if (!text) return '';
    const index = text.indexOf(' · ');
    return (index >= 0 ? text.slice(0, index) : text).trim();
  }

  function parseLocation(location) {
    const raw = String(location || '').trim();
    if (!raw) return null;
    let label = raw;
    let dir = '';
    const index = raw.indexOf(' · ');
    if (index >= 0) {
      label = raw.slice(0, index).trim();
      dir = raw.slice(index + 3).trim();
    } else {
      const match = /^(.*?)\s*·\s*(.*)$/.exec(raw);
      if (match) {
        label = match[1].trim();
        dir = match[2].trim();
      }
    }
    const lower = label.toLowerCase();
    let family = '';
    for (const [key, names] of LOCATION_FAMILIES) {
      if (names.includes(lower) || names.includes(label)) {
        family = key;
        break;
      }
    }
    if (!family && isAbsolutePath(dir)) family = 'connectedFile';
    return { raw, label, dir, family };
  }

  function scopeForLocation(location) {
    if (!location) return '';
    if (location.family === 'session') return 'session';
    if (location.family === 'project') return 'project';
    return '';
  }

  function fileTarget(path, scope) {
    const value = typeof path === 'string' ? path.trim() : '';
    if (!value) return null;
    const target = { path: value, kind: 'file' };
    if (scope) target.scope = scope;
    const ids = contextIds();
    if (ids.sessionID) target.sessionID = ids.sessionID;
    if (ids.projectID) target.projectID = ids.projectID;
    return target;
  }

  function targetSignature(target) {
    return [
      target.path,
      target.kind || '',
      target.scope || '',
      target.sessionID || '',
      target.projectID || '',
    ].join('\u0000');
  }

  function crumbTitles(identity) {
    const nav = identity.querySelector(FOLDERS_SELECTOR) ||
      (identity.closest ? identity.closest(TOOLBAR_SELECTOR)?.querySelector(FOLDERS_SELECTOR) : null);
    if (!nav) return [];
    const buttons = Array.from(nav.querySelectorAll('button, [role="button"]'));
    const titles = [];
    for (const button of buttons) {
      const title = attrOf(button, 'title') || attrOf(button, 'data-path');
      if (title) titles.push(title);
    }
    if (titles.length) return titles;
    let accumulated = '';
    for (const button of buttons) {
      const part = textOf(button);
      if (!part) continue;
      accumulated = accumulated ? `${accumulated}/${part}` : part;
      titles.push(accumulated);
    }
    return titles;
  }

  function tabRecords() {
    const pairs = document.querySelectorAll(`${TAB_RAIL_SELECTOR} ${FILE_TAB_PAIR_SELECTOR}`);
    const records = [];
    for (const pair of pairs) {
      const title = attrOf(pair, 'title');
      const inner = pair.querySelector(TAB_BUTTON_SELECTOR);
      const name = textOf(pair.querySelector('.inspector-tab__name')) ||
        attrOf(inner, 'aria-label') ||
        baseName(title);
      const active = pair.getAttribute('data-active') === 'true' ||
        pair.getAttribute('aria-selected') === 'true' ||
        Boolean(inner && (inner.getAttribute('aria-selected') === 'true' || inner.getAttribute('data-active') === 'true'));
      records.push({ pair, title, name, active });
    }
    return records;
  }

  function pickTabRecord(name, location, head) {
    const tabs = tabRecords();
    if (!tabs.length) return null;
    const wantedName = name || '';
    let candidates = wantedName
      ? tabs.filter(tab => tab.name === wantedName || baseName(tab.title) === wantedName)
      : tabs.filter(tab => tab.title || tab.name);
    if (!candidates.length) return null;
    const dir = location && location.dir &&
      (location.family === 'session' || location.family === 'project' ||
       location.family === 'connectedFile' || location.family === 'connectedFolder')
      ? normalizeCompare(location.dir)
      : '';
    if (dir) {
      const byDir = candidates.filter(tab => {
        const title = normalizeCompare(tab.title);
        if (!title) return false;
        return title === `${dir}/${normalizeCompare(wantedName)}` || title.startsWith(`${dir}/`);
      });
      if (byDir.length) candidates = byDir;
    } else if (head && hasSeparator(head)) {
      const want = normalizeCompare(head);
      const byHead = candidates.filter(tab => {
        const title = normalizeCompare(tab.title);
        return title === want || title.endsWith(`/${want}`) || want.endsWith(`/${title}`);
      });
      if (byHead.length) candidates = byHead;
    }
    return candidates.find(tab => tab.active) || candidates[0] || null;
  }

  function toolbarPathInfo(toolbar, allowTabs) {
    if (!toolbar) return null;
    const identity = toolbar.querySelector(IDENTITY_SELECTOR) || toolbar;
    const name = textOf(identity.querySelector(NAME_SELECTOR) || toolbar.querySelector(NAME_SELECTOR));
    const locationText = textOf(identity.querySelector(LOCATION_SELECTOR) || toolbar.querySelector(LOCATION_SELECTOR));
    const location = parseLocation(locationText);
    const identityTitle = attrOf(identity, 'title') || attrOf(toolbar, 'title');
    const head = firstTitleSegment(identityTitle);
    const headAbsolute = isAbsolutePath(head);
    const crumbs = crumbTitles(identity);
    const headFileName = headAbsolute || hasSeparator(head) ? baseName(head) : '';
    const fileName = name || headFileName;
    const tab = allowTabs ? pickTabRecord(fileName, location, head) : null;
    const tabTitle = tab ? tab.title : '';
    const fallbackName = fileName || (tabTitle ? baseName(tabTitle) : '');
    const locScope = scopeForLocation(location);

    if (headAbsolute) return { path: head, scope: '' };

    if (isAbsolutePath(tabTitle)) return { path: tabTitle, scope: '' };

    if (crumbs.length) {
      const last = crumbs[crumbs.length - 1];
      if (isAbsolutePath(last)) {
        return { path: fallbackName ? joinPath(last, fallbackName) : last, scope: '' };
      }
      if (last) {
        const relative = fallbackName ? joinPath(last, fallbackName) : last;
        return { path: normalizeRelative(relative), scope: locScope || 'project' };
      }
    }

    if (location && location.dir &&
        (location.family === 'connectedFile' || location.family === 'connectedFolder' || isAbsolutePath(location.dir)) &&
        fallbackName) {
      const joined = joinPath(location.dir, fallbackName);
      if (isAbsolutePath(joined)) return { path: joined, scope: '' };
      if (location.family === 'connectedFile' || location.family === 'connectedFolder') {
        return { path: normalizeRelative(joined), scope: 'auto' };
      }
    }

    if (head && !headAbsolute && hasSeparator(head)) {
      return { path: normalizeRelative(head), scope: locScope || 'auto' };
    }

    if (tabTitle && !isAbsolutePath(tabTitle) && hasSeparator(tabTitle)) {
      return { path: normalizeRelative(tabTitle), scope: locScope || 'auto' };
    }

    if (location && location.dir &&
        (location.family === 'session' || location.family === 'project') &&
        fallbackName) {
      return { path: normalizeRelative(joinPath(location.dir, fallbackName)), scope: location.family };
    }

    if (tabTitle && !isAbsolutePath(tabTitle)) {
      return { path: normalizeRelative(tabTitle), scope: locScope || 'auto' };
    }

    if (fallbackName) {
      return { path: normalizeRelative(fallbackName), scope: locScope || 'auto' };
    }

    return null;
  }

  function toolbarTarget(toolbar) {
    const info = toolbarPathInfo(toolbar, true);
    if (!info || !info.path) return null;
    return fileTarget(info.path, info.scope);
  }

  function inferScopeForRelative(relativePath, name) {
    const normalized = relativePath.toLowerCase();
    const fileName = (name || baseName(relativePath)).toLowerCase();
    const toolbars = Array.from(document.querySelectorAll(TOOLBAR_SELECTOR));
    const scopes = new Set();
    for (const toolbar of toolbars) {
      const info = toolbarPathInfo(toolbar, false);
      if (!info || !info.path) continue;
      const scope = info.scope === 'session' || info.scope === 'project' ? info.scope : '';
      const candidates = [info.path, normalizeRelative(info.path)];
      for (const candidate of candidates) {
        const value = String(candidate).replace(/\\/g, '/').toLowerCase();
        if (value === normalized || value.endsWith(`/${normalized}`)) return scope || 'auto';
      }
      if (scope && baseName(info.path).toLowerCase() === fileName) scopes.add(scope);
    }
    if (!scopes.size) {
      for (const toolbar of toolbars) {
        const location = parseLocation(textOf(toolbar.querySelector(LOCATION_SELECTOR)));
        const scope = scopeForLocation(location);
        const toolbarName = textOf(toolbar.querySelector(NAME_SELECTOR)).toLowerCase();
        if (scope && toolbarName === fileName) scopes.add(scope);
      }
    }
    return scopes.size === 1 ? Array.from(scopes)[0] : '';
  }

  function tabTarget(pair) {
    const title = attrOf(pair, 'title');
    const inner = pair.querySelector(TAB_BUTTON_SELECTOR);
    const name = textOf(pair.querySelector('.inspector-tab__name')) || attrOf(inner, 'aria-label');
    const raw = title || attrOf(inner, 'title') || name;
    if (!raw) return null;
    if (isAbsolutePath(raw)) return fileTarget(raw, '');
    const relative = normalizeRelative(raw);
    if (!relative) return null;
    const scope = inferScopeForRelative(relative, name);
    return fileTarget(relative, scope || 'auto');
  }

  function scheduleSync() {
    if (syncScheduled) return;
    syncScheduled = true;
    const run = () => {
      syncScheduled = false;
      runSync();
    };
    if (typeof queueMicrotask === 'function') queueMicrotask(run);
    else Promise.resolve().then(run);
  }

  function scheduleDeferredSync() {
    if (deferredSyncTimer) return;
    deferredSyncTimer = window.setTimeout(() => {
      deferredSyncTimer = 0;
      scheduleSync();
    }, 0);
  }

  function createFolderButton() {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'atlas-file-action os-reveal-folder-btn';
    button.setAttribute(FOLDER_ATTR, '');
    button.setAttribute('data-no-translate', '');
    button.setAttribute('translate', 'no');
    button.setAttribute('aria-label', labelText());
    button.setAttribute('title', labelText());
    button.disabled = true;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M6 14l1.45-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.48l-1.55 6A2 2 0 0 1 18.45 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2');
    svg.appendChild(path);
    button.appendChild(svg);
    return button;
  }

  function createFolderControl() {
    const slot = document.createElement('span');
    slot.className = 'os-reveal-folder-slot';
    slot.setAttribute(FOLDER_SLOT_ATTR, '');
    slot.setAttribute('data-no-translate', '');
    const button = createFolderButton();
    slot.appendChild(button);
    return { slot, button };
  }

  function folderSlot(button) {
    const parent = button && button.parentElement;
    if (parent && parent.hasAttribute && parent.hasAttribute(FOLDER_SLOT_ATTR)) return parent;
    return button;
  }

  function applyFolderState(button, disabled, title, reason) {
    const slot = folderSlot(button);
    if (button.disabled !== disabled) button.disabled = disabled;
    setAttribute(button, 'title', title || labelText());
    setAttribute(button, 'aria-label', labelText());
    if (disabled) {
      setAttribute(button, 'aria-disabled', 'true');
    } else {
      removeAttribute(button, 'aria-disabled');
    }
    if (disabled && reason) {
      setAttribute(button, 'data-reason', reason);
    } else {
      removeAttribute(button, 'data-reason');
    }
    if (slot !== button) {
      if (disabled && reason) setAttribute(slot, 'title', reason);
      else removeAttribute(slot, 'title');
    }
  }

  function refreshToolbarButton(button, toolbar) {
    let state = buttonStates.get(button);
    if (!state) {
      state = { toolbar, signature: null, token: 0, action: null };
      buttonStates.set(button, state);
    }
    state.toolbar = toolbar;
    let target = null;
    try {
      target = toolbarTarget(toolbar);
    } catch {
      target = null;
    }
    if (!target) {
      state.signature = '';
      state.action = null;
      state.token += 1;
      applyFolderState(button, true, REASON_UNKNOWN_PATH, REASON_UNKNOWN_PATH);
      return;
    }
    const signature = targetSignature(target);
    if (signature === state.signature) return;
    state.signature = signature;
    state.action = null;
    const token = ++state.token;
    applyFolderState(button, true, labelText(), '');
    let pending;
    try {
      pending = reveal.actionsFor(target);
    } catch (error) {
      pending = Promise.reject(error);
    }
    Promise.resolve(pending).then(actions => {
      if (state.token !== token || !button.isConnected || !toolbar.isConnected) return;
      const list = Array.isArray(actions) ? actions : [];
      const action = list.find(item => item && item.id === 'reveal') ||
        list.find(item => item && typeof item.run === 'function') ||
        null;
      if (!action) {
        state.action = null;
        applyFolderState(button, true, REASON_NO_ACTION, REASON_NO_ACTION);
        return;
      }
      if (action.disabled) {
        state.action = null;
        const reason = typeof action.reason === 'string' && action.reason.trim()
          ? action.reason.trim()
          : REASON_UNAVAILABLE;
        applyFolderState(button, true, reason, reason);
        return;
      }
      state.action = action;
      applyFolderState(button, false, labelText(), '');
    }).catch(() => {
      if (state.token !== token || !button.isConnected) return;
      state.action = null;
      applyFolderState(button, true, REASON_UNAVAILABLE, REASON_UNAVAILABLE);
    });
  }

  function isMenuTrigger(element) {
    return Boolean(element &&
      element.nodeType === 1 &&
      element.matches &&
      element.matches(TRIGGER_SELECTOR) &&
      !element.hasAttribute(FOLDER_ATTR) &&
      element.closest &&
      element.closest(TOOLBAR_SELECTOR));
  }

  function findMenuTrigger(controls) {
    if (!controls) return null;
    const slot = controls.querySelector('[data-slot="dropdown-menu-trigger"]');
    if (slot && !slot.hasAttribute(FOLDER_ATTR)) return slot;
    const labelled = Array.from(controls.querySelectorAll('button.atlas-file-action')).find(button => {
      if (button.hasAttribute(FOLDER_ATTR)) return false;
      const label = (attrOf(button, 'aria-label') || attrOf(button, 'title')).toLowerCase();
      return label === 'file actions' || label === '文件操作';
    });
    if (labelled) return labelled;
    return Array.from(controls.querySelectorAll('[aria-haspopup="true"]')).find(element =>
      !element.hasAttribute(FOLDER_ATTR)) || null;
  }

  function syncToolbar(toolbar) {
    if (!toolbar || !toolbar.isConnected) return;
    const controls = toolbar.querySelector(CONTROLS_SELECTOR);
    if (!controls) return;
    const trigger = findMenuTrigger(controls);
    const buttons = Array.from(toolbar.querySelectorAll(FOLDER_SELECTOR));
    let button = buttons.find(element => controls.contains(element)) || buttons[0] || null;
    if (!button) {
      const created = createFolderControl();
      button = created.button;
      if (trigger && trigger.parentNode) trigger.parentNode.insertBefore(created.slot, trigger);
      else controls.appendChild(created.slot);
    } else {
      const slot = folderSlot(button);
      if (trigger && trigger.parentNode) {
        if (slot.parentNode !== trigger.parentNode || slot.nextElementSibling !== trigger) {
          trigger.parentNode.insertBefore(slot, trigger);
        }
      } else if (slot.parentNode !== controls) {
        controls.appendChild(slot);
      }
      for (const extra of buttons) {
        if (extra === button) continue;
        const extraSlot = folderSlot(extra);
        if (extraSlot !== extra && extraSlot.parentNode) extraSlot.remove();
        extra.remove();
      }
    }
    refreshToolbarButton(button, toolbar);
  }

  function isViewerMenu(menu) {
    if (!menu || menu.nodeType !== 1 || !menu.isConnected) return false;
    if (menu.getAttribute('data-component') === 'dropdown-menu-content') return true;
    return Boolean(menu.querySelector('[data-slot="dropdown-menu-item"]'));
  }

  function viewerTriggerForMenu(menu) {
    const labelledBy = attrOf(menu, 'aria-labelledby');
    if (labelledBy) {
      const trigger = document.getElementById(labelledBy);
      if (trigger && isMenuTrigger(trigger)) return trigger;
    }
    const triggers = Array.from(document.querySelectorAll(`${TOOLBAR_SELECTOR} ${TRIGGER_SELECTOR}`)).filter(isMenuTrigger);
    if (menu.id) {
      const controlled = triggers.find(trigger => trigger.getAttribute('aria-controls') === menu.id);
      if (controlled) return controlled;
    }
    const label = attrOf(menu, 'aria-label').toLowerCase();
    if (label !== 'file actions' && label !== '文件操作') return null;
    const expanded = triggers.filter(trigger => trigger.getAttribute('aria-expanded') === 'true');
    return expanded.length === 1 ? expanded[0] : null;
  }

  function pickNativeTemplate(menu) {
    const items = Array.from(menu.querySelectorAll(MENU_ITEM_SELECTOR));
    return items.find(item => !item.hasAttribute('data-os-reveal-item')) || null;
  }

  function syncOpenMenus() {
    if (!document.body) return;
    const menus = document.querySelectorAll(MENU_SELECTOR);
    for (const menu of menus) {
      if (!isViewerMenu(menu) || processedMenus.has(menu)) continue;
      if (menu.hasAttribute('data-closed') || menu.getAttribute('data-expanded') === 'false') continue;
      const trigger = viewerTriggerForMenu(menu);
      if (!trigger) continue;
      if (trigger.getAttribute('aria-expanded') === 'false') continue;
      const toolbar = trigger.closest(TOOLBAR_SELECTOR);
      if (!toolbar) continue;
      const template = pickNativeTemplate(menu);
      if (!template) continue;
      const target = toolbarTarget(toolbar);
      if (!target) continue;
      processedMenus.add(menu);
      try {
        reveal.appendItems(menu, target, { template, separator: true });
      } catch {
        processedMenus.delete(menu);
      }
    }
  }

  function runSync() {
    for (const toolbar of document.querySelectorAll(TOOLBAR_SELECTOR)) syncToolbar(toolbar);
    syncOpenMenus();
  }

  function isRelevantMutation(records) {
    for (const record of records) {
      if (record.type === 'attributes') {
        const element = record.target;
        if (!element || element.nodeType !== 1) continue;
        if (element.closest && element.closest(FOLDER_SELECTOR)) continue;
        if (element.matches && element.matches(
          `${IDENTITY_SELECTOR}, ${NAME_SELECTOR}, ${LOCATION_SELECTOR}, ${FOLDERS_SELECTOR} button, ` +
          `${TAB_PAIR_SELECTOR}, .inspector-tab, .inspector-tab__name`
        )) return true;
        if (element.matches && element.matches(MENU_SELECTOR) && element.getAttribute('data-component') === 'dropdown-menu-content') {
          return true;
        }
        if (element.closest && element.closest(TOOLBAR_SELECTOR) &&
            element.matches && element.matches(TRIGGER_SELECTOR)) return true;
        continue;
      }
      if (record.type === 'characterData') {
        const parent = record.target.parentElement;
        if (parent && !(parent.closest && parent.closest(FOLDER_SELECTOR)) &&
            parent.closest && parent.closest(`${NAME_SELECTOR}, ${LOCATION_SELECTOR}, ${FOLDERS_SELECTOR}, .inspector-tab__name`)) {
          return true;
        }
        continue;
      }
      if (record.type === 'childList') {
        const target = record.target;
        const targetElement = target && target.nodeType === 1
          ? target
          : target && target.parentElement;
        const watched = targetElement && targetElement.closest &&
          targetElement.closest(`${CONTROLS_SELECTOR}, ${IDENTITY_SELECTOR}, ${FOLDERS_SELECTOR}, ${NAME_SELECTOR}, ${LOCATION_SELECTOR}, .inspector-tab__name`);
        for (const node of record.addedNodes) {
          if (node.nodeType !== 1) {
            if (watched) return true;
            continue;
          }
          if (node.hasAttribute && (node.hasAttribute(FOLDER_ATTR) || node.hasAttribute(FOLDER_SLOT_ATTR))) continue;
          if (node.matches && (node.matches(RELEVANT_NODE_SELECTOR) || node.querySelector(RELEVANT_NODE_SELECTOR))) return true;
          if (watched) return true;
        }
        for (const node of record.removedNodes) {
          if (node.nodeType !== 1) {
            if (watched) return true;
            continue;
          }
          if (node.hasAttribute && (node.hasAttribute(FOLDER_ATTR) || node.hasAttribute(FOLDER_SLOT_ATTR))) return true;
          if (node.matches && (node.matches(RELEVANT_NODE_SELECTOR) || node.querySelector(RELEVANT_NODE_SELECTOR))) return true;
          if (watched) return true;
        }
      }
    }
    return false;
  }

  function noteMenuIntent(event) {
    const origin = originElement(event);
    if (!origin || !origin.closest) return;
    const trigger = origin.closest(TRIGGER_SELECTOR);
    if (!trigger || trigger.hasAttribute(FOLDER_ATTR)) return;
    if (!trigger.closest(TOOLBAR_SELECTOR)) return;
    scheduleSync();
    scheduleDeferredSync();
  }

  function onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    noteMenuIntent(event);
  }

  function onKeyDown(event) {
    const key = event.key;
    if (key !== 'Enter' && key !== ' ' && key !== 'Spacebar' && key !== 'ArrowDown' && key !== 'ArrowUp') return;
    const origin = originElement(event);
    if (!origin || !origin.closest) return;
    if (origin.closest(FOLDER_SELECTOR)) return;
    noteMenuIntent(event);
  }

  function onClick(event) {
    const origin = originElement(event);
    if (!origin || !origin.closest) return;
    const folderButton = origin.closest(FOLDER_SELECTOR);
    if (folderButton) {
      if (folderButton.disabled) return;
      const state = buttonStates.get(folderButton);
      const action = state && state.action;
      if (!action || action.disabled || typeof action.run !== 'function') return;
      event.preventDefault();
      try {
        Promise.resolve(action.run()).catch(() => {});
      } catch {}
      return;
    }
    noteMenuIntent(event);
  }

  function onContextMenu(event) {
    if (event.__osRevealHandled) return;
    const origin = originElement(event);
    if (!origin || !origin.closest) return;
    const pair = origin.closest(FILE_TAB_PAIR_SELECTOR);
    if (!pair || !pair.closest(TAB_RAIL_SELECTOR)) return;
    if (pair.closest(FOLDER_SELECTOR)) return;
    const target = tabTarget(pair);
    if (!target) return;
    reveal.showContextMenu(event, target);
  }

  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('contextmenu', onContextMenu, true);

  if (typeof window.MutationObserver === 'function' && document.documentElement) {
    const observer = new window.MutationObserver(records => {
      if (isRelevantMutation(records)) scheduleSync();
    });
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['title', 'aria-expanded', 'aria-controls', 'aria-label', 'data-kind', 'aria-selected', 'data-active'],
    });
  }

  runSync();
})();
