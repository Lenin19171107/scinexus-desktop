// Adds local-file actions to the project tree and the Files pane tree.
;(() => {
  'use strict';

  const reveal = window.__osReveal;
  if (!reveal ||
      reveal.version !== 1 ||
      typeof reveal.showContextMenu !== 'function' ||
      typeof reveal.available !== 'function' ||
      !reveal.available()) return;
  if (window.__osReveal_tree) return;
  window.__osReveal_tree = { version: 1 };

  const LOCALE = window.__oseLanguage === 'en' || (!window.__oseLanguage && reveal.language === 'en') ? 'en' : 'zh';
  const t = (zh, en) => LOCALE === 'en' ? en : zh;
  const TREE_ITEM = '.project-tree button[role="treeitem"]';
  const FILES_PANE = '.files-pane';
  const FILE_ROW = '.files-row--entry[data-file-entry]';
  const FILE_OPEN = '.files-row__open[data-file-row]';
  const ACTIVE_SOURCE = [
    '.files-workspace-switcher .files-workspace-switcher__tab.is-active',
    '.files-workspace-switcher [role="tab"][aria-selected="true"]',
  ].join(', ');
  const SOURCE_BUTTON = '.files-source__button[data-source-button]';
  const CRUMB = '.files-path [data-path-crumb]';

  const REMOTE_REASONS = {
    file: t(
      '该文件位于 Modal 云端卷，不在本机，无法使用本地文件操作。',
      'This file is on a Modal cloud volume, not on this computer; local file actions are unavailable.',
    ),
    directory: t(
      '该文件夹位于 Modal 云端卷，不在本机，无法使用本地文件操作。',
      'This folder is on a Modal cloud volume, not on this computer; local file actions are unavailable.',
    ),
  };

  function contextIds() {
    let context;
    try {
      context = typeof reveal.context === 'function' ? reveal.context() : undefined;
    } catch {
      context = undefined;
    }
    const ids = {};
    if (context && typeof context.sessionID === 'string' && context.sessionID) {
      ids.sessionID = context.sessionID;
    }
    if (context && typeof context.projectID === 'string' && context.projectID) {
      ids.projectID = context.projectID;
    }
    return ids;
  }

  function targetFor(path, kind, scope) {
    const target = { path, kind };
    if (scope) target.scope = scope;
    return Object.assign(target, contextIds());
  }

  function isAbsolutePath(value) {
    return typeof value === 'string' && /^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(value);
  }

  function absoluteHint(element) {
    if (!element) return '';
    const candidates = [
      element.absolute,
      typeof element.getAttribute === 'function' ? element.getAttribute('data-absolute') : null,
      typeof element.getAttribute === 'function' ? element.getAttribute('data-path') : null,
    ];
    for (const value of candidates) {
      if (isAbsolutePath(value)) return value;
    }
    return '';
  }

  function joinPath(root, relative) {
    const trailing = root.match(/[\\/]+$/);
    const prefix = root.replace(/[\\/]+$/, '');
    const separator = root.includes('/') ? '/' : '\\';
    const tail = relative.split(/[\\/]+/).filter(Boolean).join(separator);
    if (!prefix) return (trailing ? trailing[0].charAt(0) : separator) + tail;
    return prefix + separator + tail;
  }

  function sourceKind(pane) {
    const direct = pane.getAttribute('data-source-kind');
    if (direct) return direct;
    const source = pane.querySelector('.files-source[data-source-kind]');
    if (source) return source.getAttribute('data-source-kind');
    const active = pane.querySelector(ACTIVE_SOURCE);
    return active ? active.getAttribute('data-workspace-source') : '';
  }

  function connectedRoot(pane) {
    const active = pane.querySelector(ACTIVE_SOURCE);
    const activeSource = active ? active.getAttribute('data-workspace-source') : '';
    if (activeSource === 'connected') {
      const title = active.getAttribute('title') || '';
      if (isAbsolutePath(title)) return title;
    }
    const button = pane.querySelector(SOURCE_BUTTON);
    const title = button ? button.getAttribute('title') || '' : '';
    return isAbsolutePath(title) ? title : '';
  }

  function projectTreeTarget(item) {
    const relative = item.getAttribute('title') || '';
    if (!relative) return null;
    const path = absoluteHint(item) || relative;
    const expanded = (item.getAttribute('aria-expanded') || '').toLowerCase();
    const iconWrappers = item.querySelectorAll('[data-component="icon"]').length;
    const iconSvgs = item.querySelectorAll('svg').length;
    const kind = expanded === 'true' || expanded === 'false' ||
      iconWrappers >= 2 || iconSvgs >= 2
      ? 'directory'
      : 'file';
    return targetFor(path, kind, 'project');
  }

  function crumbParts(pane) {
    const parts = [];
    for (const crumb of pane.querySelectorAll(CRUMB)) {
      const value = (crumb.getAttribute('title') || crumb.textContent || '').trim();
      if (value) parts.push(value);
    }
    return parts;
  }

  function rightTreeTarget(row, pane) {
    const open = row.querySelector(FILE_OPEN);
    if (!open) return null;
    const name = row.getAttribute('data-file-entry') || open.getAttribute('data-file-row') || '';
    if (!name) return null;
    const kindValue = open.getAttribute('data-file-kind');
    const kind = kindValue === 'directory' ? 'directory' : kindValue === 'file' ? 'file' : '';
    if (!kind) return null;
    const relative = crumbParts(pane).concat(name).join('/');

    const hint = absoluteHint(open) || absoluteHint(row);
    if (hint) return targetFor(hint, kind);

    const source = sourceKind(pane);
    if (source === 'project') return targetFor(relative, kind, 'project');
    if (source === 'session') return targetFor(relative, kind, 'session');
    if (source === 'connected') {
      const root = connectedRoot(pane);
      if (root) return targetFor(joinPath(root, relative), kind);
      return targetFor(relative, kind, 'auto');
    }
    if (source === 'modal') return null;
    return null;
  }

  function remoteActions(kind) {
    const labels = reveal.labels || {};
    const reason = REMOTE_REASONS[kind] || REMOTE_REASONS.file;
    const definitions = kind === 'directory'
      ? [
          ['openFolder', labels.openFolder || t('在文件资源管理器中打开', 'Open in File Explorer')],
          ['copyPath', labels.copyPath || t('复制路径', 'Copy path')],
        ]
      : [
          ['reveal', labels.reveal || t('在文件资源管理器中显示', 'Reveal in File Explorer')],
          ['copyPath', labels.copyPath || t('复制路径', 'Copy path')],
          ['openDefault', labels.openDefault || t('用默认程序打开', 'Open with default app')],
        ];
    return definitions.map(([id, label]) => ({
      id,
      label,
      disabled: true,
      reason,
      run: async () => {},
    }));
  }

  function onContextMenu(event) {
    if (event.defaultPrevented || event.__osRevealHandled) return;
    const origin = event.target instanceof Element ? event.target : null;
    if (!origin) return;

    const projectItem = origin.closest(TREE_ITEM);
    if (projectItem) {
      const target = projectTreeTarget(projectItem);
      if (target) reveal.showContextMenu(event, target);
      return;
    }

    const pane = origin.closest(FILES_PANE);
    if (!pane) return;
    const row = origin.closest(FILE_ROW);
    if (!row || !pane.contains(row)) return;

    if (sourceKind(pane) === 'modal') {
      const open = row.querySelector(FILE_OPEN);
      const rawKind = open ? open.getAttribute('data-file-kind') : '';
      const kind = rawKind === 'directory' ? 'directory' : 'file';
      reveal.showContextMenu(event, remoteActions(kind));
      return;
    }

    const target = rightTreeTarget(row, pane);
    if (target) reveal.showContextMenu(event, target);
  }

  document.addEventListener('contextmenu', onContextMenu, true);
})();
