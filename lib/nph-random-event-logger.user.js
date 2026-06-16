// ==UserScript==
// @name         Neopets Helper — Random Event Logger
// @namespace    neopets-helper
// @version      1.0.0
// @description  Logs random events, premium events, faerie quests, and avatar grants to the central event store
// @author       jordanella
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/*
// @match        https://neopets.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const NPH = window.NPH;
  if (!NPH) { console.warn('[NPH] Shared library not loaded'); return; }

  // ─── Config accessor ────────────────────────────────────────────────────────
  // Schema `default` is the single source of truth for both the settings panel
  // and runtime reads — an unsaved setting resolves to its declared default, so
  // there's no second hand-written fallback to drift out of sync.
  function getConfig(moduleId, key, fallback) {
    try {
      const s = JSON.parse(localStorage.getItem('nph:settings'));
      const ms = s && s.moduleSettings && s.moduleSettings[moduleId];
      return (ms && ms[key] !== undefined) ? ms[key] : fallback;
    } catch { return fallback; }
  }

  function makeCfg(moduleId, configArray) {
    const defaults = {};
    for (const c of (configArray || [])) {
      if (c && c.default !== undefined) defaults[c.key] = c.default;
    }
    return (key, fallback) => getConfig(
      moduleId, key, defaults[key] !== undefined ? defaults[key] : fallback);
  }

  const RE_CONFIG = [
    { key: 'notify', type: 'toggle', label: 'Notify on random events',
      description: 'Show a notification when a random event, premium event, faerie quest, or avatar grant is detected. Logging to the event store always happens regardless.',
      default: true },
  ];

  NPH.registerModule({
    id: 'random-event-logger',
    name: 'Random Event Logger',
    description: 'Detects and logs random events and avatar grants',
    version: '1.0.0',
    author: 'jordanella',
    category: 'helper',
    tags: ['helper'],
    defaultEnabled: true,
    keys: [],
    config: RE_CONFIG,
    // This module emits notifications under the 'random-event' source slug
    // (not its module id), so declare a friendly label for the events browser
    // + notification mute list. See NPH.notifySourceLabel.
    notifySources: { 'random-event': 'Random events' },
    requires: { lib: '>=1.0.0' },
  });

  if (!NPH.isModuleEnabled('random-event-logger')) return;

  const SOURCE = 'random-event';
  const cfg = makeCfg('random-event-logger', RE_CONFIG);

  // Human-readable toast titles per event type. The toast builder falls back to
  // the raw `source` slug for its title when none is given, so we ALWAYS pass an
  // explicit title — a notification must never surface as the literal
  // "random-event". `source` stays 'random-event' for the mute list / filtering.
  const TYPE_TITLES = {
    regular: 'Random Event',
    premium: 'Premium Event',
    'faerie-quest': 'Faerie Quest',
    avatar: 'Avatar Grant',
  };

  function extractBgImage(el) {
    if (!el) return null;
    const style = window.getComputedStyle(el);
    const bg = style.backgroundImage;
    const match = bg && bg.match(/url\(["']?(.+?)["']?\)/);
    if (!match) return null;
    const url = match[1];
    if (url.includes('%')) return null; // unresolved template variable
    return url;
  }

  function log(type, message, opts) {
    opts = opts || {};
    // Logging is unconditional — it's the universal, silent purpose of the module.
    NPH.logEvent({
      source: SOURCE,
      type: type,
      message: message,
      url: window.location.href,
      image: opts.image || null,
      icon: opts.icon || null,
      data: opts.data || null,
    });
    // The toast is opinionated (the site already shows the event on-page), so it's
    // user-controllable via the `notify` config — default on.
    if (cfg('notify', true)) {
      NPH.notify(message, {
        type: 'info',
        source: SOURCE,
        // Explicit title + group so the toast never falls back to the raw
        // 'random-event' source slug for its heading or grouped-bucket label.
        title: TYPE_TITLES[type] || 'Random Event',
        group: 'Random Events',
        url: window.location.href,
        image: opts.image || null,
      });
    }
  }

  // Regular events: div.randomEvent with div.copy
  const reContainers = document.querySelectorAll('div.randomEvent');
  for (const re of reContainers) {
    const copyEl = re.querySelector('div.copy');
    const message = copyEl ? copyEl.innerText.trim() : '';
    if (!message) continue;
    log('regular', message, {
      image: extractBgImage(re.querySelector('div.image150')) || extractBgImage(re.querySelector('div.image80')),
      data: { title: extractBgImage(re.querySelector('div.title')) },
    });
  }

  // Premium events: #shh_prem_bg
  const premiumEvent = document.getElementById('shh_prem_bg');
  if (premiumEvent) {
    const message = premiumEvent.innerText.trim();
    if (message) log('premium', message);
  }

  // Faerie Quest events: .pushdown with .inner_wrapper2
  const pushdowns = document.querySelectorAll('.pushdown');
  for (const pd of pushdowns) {
    const inner = pd.querySelector('.inner_wrapper2');
    const message = inner ? inner.innerText.trim() : '';
    if (!message) continue;
    log('faerie-quest', message);
  }

  // ─── Avatar grants ──────────────────────────────────────────────────────────
  // Avatar grants are the one shape that can appear *dynamically* on H5 redesign
  // pages — e.g. from an item-use result or a wheel resolving — so they're scanned
  // both once at idle and on later DOM insertions via the observer below. Regular
  // / premium / faerie events are server-rendered and stay one-shot above.
  //
  // Already-logged nodes/tables are tracked so a re-scan (observer firing after the
  // initial scan, or a render storm) never re-logs the same grant.
  const seenAvatarNodes = new WeakSet(); // modern [id^="avatarGrant"] elements
  const seenLegacyTables = new WeakSet(); // legacy "Something Has Happened" tables

  function scanAvatarGrants() {
    // Modern: [id^="avatarGrant"]
    for (const ag of document.querySelectorAll('[id^="avatarGrant"]')) {
      if (seenAvatarNodes.has(ag)) continue;
      const textEl = ag.querySelector('.avatarGrant-text__H5, [class*="avatarGrant-text"]');
      const message = textEl ? textEl.innerText.trim() : '';
      if (!message) continue;
      seenAvatarNodes.add(ag);
      log('avatar', message, {
        image: extractBgImage(ag.querySelector('.avatarGrant-icon__H5, [class*="avatarGrant-icon"]')),
      });
    }

    // Legacy: <table> with "Something Has Happened!" header and /neoboards/avatars/ image
    for (const img of document.querySelectorAll('img[src*="/neoboards/avatars/"]')) {
      const table = img.closest('table');
      if (!table || seenLegacyTables.has(table)) continue;
      if (!/Something Has Happened/i.test(table.textContent)) continue;
      seenLegacyTables.add(table);
      // Extract the message from the image's row minus the image cell, rather than
      // assuming it's the image cell's immediate nextElementSibling (brittle to layout).
      const imgCell = img.closest('td');
      const row = img.closest('tr');
      const message = row
        ? Array.from(row.querySelectorAll('td'))
            .filter((td) => td !== imgCell)
            .map((td) => td.innerText)
            .join(' ')
            .trim()
            .replace(/\s+/g, ' ')
        : '';
      if (!message) continue;
      log('avatar', message, {
        image: img.src,
        data: { legacy: true },
      });
    }
  }

  scanAvatarGrants();

  // ─── Dynamic avatar observer ────────────────────────────────────────────────
  // Cheap on the common path: inspects only addedNodes with a shallow signature
  // guard (no full-document scan per mutation), and coalesces bursts into a single
  // scan. No disconnect bound — the trigger (item use, wheel spin) can arrive long
  // after load. Only the avatar-grant signature wakes it; everything else bails.
  const AVATAR_SIGNATURE = '[id^="avatarGrant"], img[src*="/neoboards/avatars/"]';

  function nodeMaybeAvatar(node) {
    if (!node || node.nodeType !== 1) return false; // elements only
    if (node.id && node.id.indexOf('avatarGrant') === 0) return true;
    if (node.matches && node.matches(AVATAR_SIGNATURE)) return true;
    // shallow subtree check, scoped to just the inserted node
    return !!(node.querySelector && node.querySelector(AVATAR_SIGNATURE));
  }

  let scanScheduled = false;
  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    const run = () => { scanScheduled = false; scanAvatarGrants(); };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 500 });
    else setTimeout(run, 0);
  }

  const avatarObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (nodeMaybeAvatar(node)) { scheduleScan(); return; }
      }
    }
  });
  avatarObserver.observe(document.body, { childList: true, subtree: true });
})();
