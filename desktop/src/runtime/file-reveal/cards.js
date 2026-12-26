// Adds local-file actions to saved Result cards.
;(() => {
  'use strict';

  const reveal = window.__osReveal;
  if (!reveal ||
      reveal.version !== 1 ||
      typeof reveal.available !== 'function' ||
      !reveal.available() ||
      typeof reveal.actionsFor !== 'function' ||
      typeof reveal.appendItems !== 'function') return;
  if (window.__osReveal_cards) return;
  window.__osReveal_cards = { version: 1 };

  const LOCALE = window.__oseLanguage === 'en' || (!window.__oseLanguage && reveal.language === 'en') ? 'en' : 'zh';
  const t = (zh, en) => LOCALE === 'en' ? en : zh;
  const CARD_SELECTOR = '.artifact-card';
  const TRIGGER_SELECTOR = '[data-card-menu]';
  const MENU_SELECTOR = '.artifact-menu[role="menu"]';
  const ITEM_SELECTOR = 'button[role="menuitem"]';
  const ACTIVE_ARTIFACTS = '/file/artifact-store?state=active';
  const FETCH_TIMEOUT_MS = 8000;
  const CACHE_TTL_MS = 1500;
  const VIEWPORT_GAP = 6;
  const REASON_FETCH = t(
    '暂时无法读取此 Result 的源文件信息，请稍后重试。',
    'Could not read the source file information for this Result. Try again later.',
  );
  const REASON_UNRESOLVED = t(
    '无法确定此 Result 对应的源文件路径。',
    'Could not determine the source file path for this Result.',
  );
  const REASON_UNAVAILABLE = t(
    '此 Result 未记录可定位的源文件路径。',
    'This Result does not record a source file path that can be revealed.',
  );

  let generation = 0;
  let cache = null;
  let inFlight = null;
  let inFlightKey = '';
  let inFlightGeneration = -1;
  const watching = new WeakMap();

  function locationKey() {
    return `${window.location.origin}${window.location.pathname}${window.location.search}${window.location.hash}`;
  }

  function invalidateArtifacts() {
    generation += 1;
    cache = null;
    inFlight = null;
    inFlightKey = '';
    inFlightGeneration = -1;
  }

  function artifactEndpoint() {
    let basePath = '';
    try {
      const raw = document.documentElement?.dataset?.openscienceBasePath || '';
      const trimmed = String(raw).trim().replace(/^\/+|\/+$/g, '');
      if (trimmed) basePath = `/${trimmed}`;
    } catch {
      basePath = '';
    }
    const path = `${basePath}${ACTIVE_ARTIFACTS}`;
    try {
      return new URL(path, window.location.origin).href;
    } catch {
      return path;
    }
  }

  function artifactHeaders() {
    const headers = { Accept: 'application/json' };
    const ids = contextIds();
    if (ids.projectID) headers['x-openscience-project'] = ids.projectID;
    return headers;
  }

  function normalizeArtifact(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const current = raw.current;
    if (!current || typeof current !== 'object' || Array.isArray(current)) return null;
    if (typeof raw.id !== 'string' || !raw.id ||
        typeof raw.title !== 'string' ||
        typeof raw.projectID !== 'string' ||
        !Number.isFinite(raw.versionCount)) return null;
    if (!Number.isFinite(current.version) ||
        !Number.isFinite(current.createdAt) ||
        typeof current.sessionID !== 'string' ||
        typeof current.sourcePath !== 'string') return null;
    return {
      id: raw.id,
      projectID: raw.projectID,
      title: raw.title,
      versionCount: raw.versionCount,
      current: {
        version: current.version,
        createdAt: current.createdAt,
        sessionID: current.sessionID,
        sourcePath: current.sourcePath,
      },
    };
  }

  function fetchArtifacts() {
    const key = locationKey();
    const now = Date.now();
    if (cache && cache.key === key && now - cache.at < CACHE_TTL_MS) {
      return Promise.resolve(cache.items);
    }
    if (inFlight && inFlightKey === key && inFlightGeneration === generation) {
      return inFlight;
    }
    if (typeof window.fetch !== 'function') {
      return Promise.reject(new Error('fetch is unavailable'));
    }

    const requestGeneration = generation;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    const pending = window.fetch(artifactEndpoint(), {
      method: 'GET',
      headers: artifactHeaders(),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    }).then(async response => {
      if (!response || !response.ok) throw new Error('artifact list unavailable');
      const payload = await response.json();
      if (!Array.isArray(payload)) throw new Error('artifact list is invalid');
      const items = payload.map(normalizeArtifact).filter(Boolean);
      if (requestGeneration === generation) {
        cache = { key, at: Date.now(), items };
      }
      return items;
    }).finally(() => {
      window.clearTimeout(timer);
      if (inFlight === pending) {
        inFlight = null;
        inFlightKey = '';
        inFlightGeneration = -1;
      }
    });

    inFlight = pending;
    inFlightKey = key;
    inFlightGeneration = requestGeneration;
    return pending;
  }

  function prefetchArtifacts() {
    fetchArtifacts().catch(() => {});
  }

  function elementOf(value) {
    return value && value.nodeType === 1 && typeof value.closest === 'function' ? value : null;
  }

  function cardFromEvent(event) {
    const origin = elementOf(event.target);
    if (!origin) return null;
    const trigger = origin.closest(TRIGGER_SELECTOR);
    if (!trigger) return null;
    const card = trigger.closest(CARD_SELECTOR);
    return card && card.contains(trigger) ? card : null;
  }

  function cardMenu(card) {
    return card ? card.querySelector(MENU_SELECTOR) : null;
  }

  function textOf(element) {
    return element && typeof element.textContent === 'string' ? element.textContent.trim() : '';
  }

  function parseVersion(value) {
    const numbers = (value.match(/\d+/g) || []).map(Number);
    if (!numbers.length) return null;
    return {
      version: numbers[0],
      versionCount: numbers.length > 1 ? numbers[1] : 1,
    };
  }

  function dateLabel(timestamp) {
    try {
      return new Date(timestamp).toLocaleString();
    } catch {
      return '';
    }
  }

  function cardSnapshot(card) {
    const saved = card.querySelector('[data-card-saved]');
    return {
      title: textOf(card.querySelector('.artifact-card__name')),
      savedAt: saved ? saved.getAttribute('title') || '' : '',
      version: parseVersion(textOf(card.querySelector('.artifact-card__version'))),
    };
  }

  function matchArtifact(card, artifacts) {
    const snapshot = cardSnapshot(card);
    if (!snapshot.title) return null;
    const matches = artifacts.filter(artifact => {
      if (artifact.title !== snapshot.title) return false;
      if (snapshot.savedAt && dateLabel(artifact.current.createdAt) !== snapshot.savedAt) return false;
      if (snapshot.version) {
        if (artifact.current.version !== snapshot.version.version) return false;
        if (snapshot.version.versionCount !== null &&
            artifact.versionCount !== snapshot.version.versionCount) return false;
      }
      return true;
    });
    return matches.length === 1 ? matches[0] : null;
  }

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

  function targetFromArtifact(artifact) {
    const path = artifact.current.sourcePath;
    if (!path || !path.trim()) return { ok: false, reason: REASON_UNAVAILABLE };
    const target = { path, kind: 'file', scope: 'auto' };
    const ids = contextIds();
    const sessionID = artifact.current.sessionID || ids.sessionID;
    const projectID = artifact.projectID || ids.projectID;
    if (sessionID) target.sessionID = sessionID;
    if (projectID) target.projectID = projectID;
    return { ok: true, target };
  }

  async function resolveCardTarget(card) {
    let artifacts;
    try {
      artifacts = await fetchArtifacts();
    } catch {
      return { ok: false, reason: REASON_FETCH };
    }
    const artifact = matchArtifact(card, artifacts);
    if (!artifact) return { ok: false, reason: REASON_UNRESOLVED };
    return targetFromArtifact(artifact);
  }

  function disabledFileActions(reason) {
    const labels = reveal.labels || {};
    const definitions = [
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

  function templateForMenu(menu) {
    return menu.querySelector('button[role="menuitem"][data-action="open"]') ||
      menu.querySelector('button[role="menuitem"]:not(.artifact-menu__danger)') ||
      menu.querySelector(ITEM_SELECTOR);
  }

  function keepMenuInViewport(menu) {
    if (!menu || !menu.isConnected) return;
    const rect = menu.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;
    const width = window.innerWidth || document.documentElement.clientWidth || 0;
    const height = window.innerHeight || document.documentElement.clientHeight || 0;
    if (!width || !height) return;

    let left = Number.parseFloat(menu.style.left);
    let top = Number.parseFloat(menu.style.top);
    if (!Number.isFinite(left)) left = rect.left;
    if (!Number.isFinite(top)) top = rect.top;

    if (left + rect.width > width - VIEWPORT_GAP) {
      left = Math.max(VIEWPORT_GAP, width - VIEWPORT_GAP - rect.width);
    }
    if (left < VIEWPORT_GAP) left = VIEWPORT_GAP;

    const maxHeight = Math.max(80, height - VIEWPORT_GAP * 2);
    if (rect.height > maxHeight) {
      menu.style.maxHeight = `${maxHeight}px`;
      menu.style.overflowY = 'auto';
      top = VIEWPORT_GAP;
    } else if (top + rect.height > height - VIEWPORT_GAP) {
      top = Math.max(VIEWPORT_GAP, height - VIEWPORT_GAP - rect.height);
    }
    if (top < VIEWPORT_GAP) top = VIEWPORT_GAP;

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  async function decorateMenu(menu, card) {
    if (!menu || !card || menu.dataset.osRevealCards) return;
    menu.dataset.osRevealCards = 'pending';
    const template = templateForMenu(menu);

    let actions;
    try {
      const resolved = await resolveCardTarget(card);
      if (resolved.ok) {
        try {
          actions = await reveal.actionsFor(resolved.target);
        } catch {
          actions = null;
        }
        if (!Array.isArray(actions) || !actions.length) {
          actions = disabledFileActions(REASON_FETCH);
        }
      } else {
        actions = disabledFileActions(resolved.reason);
      }
    } catch {
      actions = disabledFileActions(REASON_FETCH);
    }

    if (!menu.isConnected || !card.contains(menu)) {
      delete menu.dataset.osRevealCards;
      return;
    }
    const options = { separator: true };
    if (template) options.template = template;
    try {
      reveal.appendItems(menu, actions, options);
      menu.dataset.osRevealCards = 'true';
      keepMenuInViewport(menu);
      Promise.resolve().then(() => keepMenuInViewport(menu));
    } catch {
      delete menu.dataset.osRevealCards;
    }
  }

  function observeCard(card) {
    const existing = cardMenu(card);
    if (existing) {
      void decorateMenu(existing, card);
      return;
    }
    if (watching.has(card)) return;

    let observer;
    let pollTimer;
    let expiryTimer;
    const cleanup = () => {
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
      if (expiryTimer !== undefined) window.clearTimeout(expiryTimer);
      if (observer) observer.disconnect();
      watching.delete(card);
    };
    const check = () => {
      const menu = cardMenu(card);
      if (!menu) return false;
      cleanup();
      void decorateMenu(menu, card);
      return true;
    };

    if (typeof window.MutationObserver === 'function') {
      observer = new window.MutationObserver(check);
      observer.observe(card, { childList: true, subtree: true });
    } else {
      pollTimer = window.setInterval(check, 16);
    }
    expiryTimer = window.setTimeout(cleanup, 1500);
    watching.set(card, cleanup);
  }

  function onPointerDown(event) {
    if (cardFromEvent(event)) prefetchArtifacts();
  }

  function onKeyDown(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (cardFromEvent(event)) prefetchArtifacts();
  }

  function onClick(event) {
    const card = cardFromEvent(event);
    if (!card) return;
    prefetchArtifacts();
    if (cardMenu(card)) return;
    observeCard(card);
  }

  window.addEventListener('openscience:artifacts-changed', invalidateArtifacts);
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('click', onClick, true);
})();
