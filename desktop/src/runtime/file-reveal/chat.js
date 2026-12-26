// Adds local-file actions to chat markdown file links and inline code paths.
;(() => {
  'use strict';

  const reveal = window.__osReveal;
  if (!reveal ||
      typeof reveal.showContextMenu !== 'function' ||
      typeof reveal.available !== 'function' ||
      !reveal.available()) return;
  if (window.__osReveal_chat) return;
  window.__osReveal_chat = { version: 1 };

  const FILE_LINK = '[data-file-link="true"][data-file-path]';

  function routePath() {
    const raw = window.location && typeof window.location.pathname === 'string'
      ? window.location.pathname
      : '';
    let base = document.documentElement?.dataset?.openscienceBasePath || '';
    if (base === '/') return raw.startsWith('/') ? raw.slice(1) : raw;
    if (base) {
      if (base.endsWith('/')) base = base.slice(0, -1);
      if (raw === base) return '';
      if (raw.startsWith(base + '/')) return raw.slice(base.length + 1);
    }
    return raw.replace(/^\/+/, '');
  }

  function currentSessionID() {
    const match = /^[^/]+\/session\/([^/]+)\/?$/.exec(routePath());
    if (!match) return undefined;
    let id;
    try {
      id = decodeURIComponent(match[1]);
    } catch {
      return undefined;
    }
    return id && id !== 'new' ? id : undefined;
  }

  function onContextMenu(event) {
    if (event.defaultPrevented || event.__osRevealHandled) return;

    const target = event.target;
    const origin = target && typeof target.closest === 'function'
      ? target
      : target && target.parentElement;
    if (!origin || typeof origin.closest !== 'function') return;

    const link = origin.closest(FILE_LINK);
    if (!link) return;
    const path = link.getAttribute('data-file-path');
    if (!path) return;

    const api = window.__osReveal;
    if (!api ||
        typeof api.showContextMenu !== 'function' ||
        typeof api.available !== 'function' ||
        !api.available()) return;

    const destination = { path, scope: 'auto' };
    const sessionID = currentSessionID();
    if (sessionID) destination.sessionID = sessionID;
    api.showContextMenu(event, destination);
  }

  document.addEventListener('contextmenu', onContextMenu, true);
})();
