// ==UserScript==
// @name         Neopets Helper — Activities Tracking
// @namespace    neopets-helper
// @version      1.0.0
// @description  Activity timer tracking detectors for the Neopets Helper. Per-page gating happens at runtime via the DETECTORS table (see "Detection Mode" section); narrow @match patterns aren't needed because this file is bundle-only (bundle-framework.py strips this header anyway).
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/*
// @match        https://neopets.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // ─── Shared Library (provided by lib/nph-lib.user.js) ───────────────────────

  const NPH = window.NPH;
  if (!NPH) { console.warn('[NPH Detectors] Shared library not loaded'); return; }

  const path = window.location.pathname;
  const search = window.location.search;

  const { setCache, hasText, hasImg, hasButton, observeFor } = NPH;
  const { markDone, markCooldown, markCooldownIfNotActive, markCooldownUntilIfNotActive,
          incrementDaily, markDailyComplete } = NPH.activities;

  // ─── Detector Registry ──────────────────────────────────────────────────────
  // Detectors are declared via NPH.registerDetector and dispatched once the DOM
  // is ready, rather than dispatched inline from a static array. This makes them
  // pluggable: a module can add its own detector, suppress a built-in by id
  // (`replaces`), or disable one at runtime. Built-ins below register themselves
  // through this same API, so there's a single dispatch path.
  //
  // Public API (assigned to NPH so external module userscripts can call it):
  //   registerDetector(def) -> id   def: { id?, key?, module?, path, detect,
  //                                          continue?, priority?, replaces? }
  //   unregisterDetector(id) · disableDetector(id) · enableDetector(id)
  //   getDetector(id) · listDetectors() · getDetectorTrackedKeys()
  //
  // Dispatch is deferred (a tick after DOM-ready, so peer document-idle scripts
  // get to register first) and re-runs additively when the registry changes
  // after the first pass — so a detector registered by a later-loading module,
  // or re-enabled at runtime, still fires on the current page.
  const _detectors = new Map();   // id -> normalized def (Map preserves insertion order)
  const _disabled = new Set();    // ids explicitly disabled at runtime
  const _ranIds = new Set();      // ids whose detect() already ran this page load
  let _dispatched = false;
  let _redispatchScheduled = false;

  const DISABLED_KEY = 'nph:detectors:disabled';   // persisted disabled detector ids
  function _loadDisabled() {
    try {
      const raw = localStorage.getItem(DISABLED_KEY);
      if (raw) JSON.parse(raw).forEach(function (id) { _disabled.add(id); });
    } catch (e) { /* ignore corrupt */ }
  }
  function _saveDisabled() {
    try { localStorage.setItem(DISABLED_KEY, JSON.stringify(Array.from(_disabled))); }
    catch (e) { /* ignore quota/serialization */ }
  }
  _loadDisabled();   // before any dispatch, so user-disabled detectors stay off

  function _normalizeDetector(def, fallbackIndex) {
    if (!def || typeof def.detect !== 'function') {
      if (NPH.logError) NPH.logError('registerDetector', new Error('detector needs a detect() function'));
      return null;
    }
    if (def.path == null) {
      if (NPH.logError) NPH.logError('registerDetector', new Error('detector "' + (def.id || def.key) + '" needs a path'));
      return null;
    }
    const key = def.key != null ? def.key : null;
    const module = def.module || 'detectors';
    const id = def.id || (module + '.' + (key || ('detector-' + (fallbackIndex != null ? fallbackIndex : _detectors.size))));
    return {
      id: id,
      key: key,
      module: module,
      path: def.path,
      detect: def.detect,
      continue: !!def.continue,
      priority: typeof def.priority === 'number' ? def.priority : 0,
      replaces: def.replaces == null ? [] : (Array.isArray(def.replaces) ? def.replaces.slice() : [def.replaces]),
    };
  }

  NPH.registerDetector = function (def) {
    const d = _normalizeDetector(def);
    if (!d) return null;
    _detectors.set(d.id, d);                 // id-keyed: re-registering replaces (last-wins)
    if (_dispatched) _scheduleRedispatch();
    return d.id;
  };

  NPH.unregisterDetector = function (id) { _detectors.delete(id); };

  // disable/enable persist — this is a user/explicit override (the item editor
  // toggle writes here) that must survive reloads, and is loaded back into
  // `_disabled` before the first dispatch. Developers suppressing a built-in
  // from their own module should prefer the declarative `replaces` field, which
  // re-applies on every load without persisting anything.
  NPH.disableDetector = function (id) {
    if (_disabled.has(id)) return;
    _disabled.add(id); _saveDisabled();
    if (_dispatched) _scheduleRedispatch();
  };
  NPH.enableDetector = function (id) {
    if (!_disabled.delete(id)) return;
    _saveDisabled();
    if (_dispatched) _scheduleRedispatch();
  };
  NPH.isDetectorDisabled = function (id) { return _disabled.has(id); };
  NPH.getDetector = function (id) { return _detectors.get(id) || null; };
  NPH.listDetectors = function () { return Array.from(_detectors.values()); };
  // Detectors that mark a given activity key — drives the item editor's
  // adaptive detection UI (single toggle for one, a list when several).
  NPH.getDetectorsForKey = function (key) {
    if (!key) return [];
    return Array.from(_detectors.values()).filter(function (d) { return d.key === key; });
  };

  // Keys that should count as "tracked": every registered detector with a key
  // whose owning module is enabled. NPH.activities.getTrackedKeys() unions this,
  // so a module's detectors contribute without a duplicate `keys` manifest.
  NPH.getDetectorTrackedKeys = function () {
    const out = new Set();
    _detectors.forEach(function (d) {
      if (d.key && NPH.isModuleEnabled(d.module)) out.add(d.key);
    });
    return out;
  };

  // Resolve the dispatchable set: drop disabled detectors, drop any id named in
  // an active detector's `replaces`, drop detectors whose module is disabled.
  // Higher priority first; equal priority keeps registration order.
  function _resolveActive() {
    const replaced = new Set();
    _detectors.forEach(function (d) {
      if (_disabled.has(d.id) || !NPH.isModuleEnabled(d.module)) return;
      d.replaces.forEach(function (rid) { replaced.add(rid); });
    });
    const active = [];
    _detectors.forEach(function (d) {
      if (_disabled.has(d.id) || replaced.has(d.id) || !NPH.isModuleEnabled(d.module)) return;
      active.push(d);
    });
    active.sort(function (a, b) { return b.priority - a.priority; });
    return active;
  }

  function _matchPath(d) {
    if (typeof d.path === 'string') return path === d.path;
    if (Array.isArray(d.path)) return d.path.includes(path);
    if (typeof d.path === 'function') {
      try { return !!d.path(path, search); } catch (e) { return false; }
    }
    return false;
  }

  function _safeDetect(d) {
    try { d.detect(); }
    catch (e) { if (NPH.logError) NPH.logError('detector:' + d.id, e); }
  }

  // initial: honor the `continue`/stop chain across the full resolved set.
  // re-dispatch: additive — run only matching detectors that haven't run yet,
  // so late registrations fire without re-running (and re-observing) built-ins.
  function runDetectors(initial) {
    _dispatched = true;
    const active = _resolveActive();
    for (const d of active) {
      if (!initial && _ranIds.has(d.id)) continue;
      if (_matchPath(d)) {
        _ranIds.add(d.id);
        _safeDetect(d);
        if (initial && !d.continue) break;
      }
    }
  }

  function _scheduleRedispatch() {
    if (_redispatchScheduled) return;
    _redispatchScheduled = true;
    queueMicrotask(function () { _redispatchScheduled = false; runDetectors(false); });
  }

  function _scheduleInitialDispatch() {
    // setTimeout(0) after DOM-ready gives peer @run-at document-idle userscripts
    // a chance to register their detectors before the first (stop-chain) pass.
    function go() { setTimeout(function () { runDetectors(true); }, 0); }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', go, { once: true });
    } else {
      go();
    }
  }

  // ─── Shared Detection Helpers ──────────────────────────────────────────────

  function detectWheel(key, cooldownMs, backButtonText) {
    function mark() {
      // Route through the canonical mark helpers so the notify hook fires
      // (state-transition gated). markCooldownIfNotActive no-ops when a cooldown
      // is already running; markDone covers no-cooldown wheels.
      if (cooldownMs) markCooldownIfNotActive(key, cooldownMs);
      else markDone(key);
    }

    const shade = document.getElementById('wheel-popup-shade');
    if (shade) {
      if (shade.style.display === 'block' || getComputedStyle(shade).display === 'block') {
        mark(); return;
      }
      const obs = new MutationObserver(() => {
        if (shade.style.display === 'block' || getComputedStyle(shade).display === 'block') {
          mark(); obs.disconnect();
        }
      });
      obs.observe(shade, { attributes: true, attributeFilter: ['style', 'class'] });
      return;
    }

    if (backButtonText && hasButton(backButtonText)) {
      mark();
    }
  }

  function detectTimeWindow(key, windows) {
    const nst = NPH.getNST();
    const nowMin = nst.getHours() * 60 + nst.getMinutes();

    let inWindow = false;
    for (const w of windows) {
      const startMin = w.start[0] * 60 + w.start[1];
      const endMin = w.end[0] * 60 + w.end[1];
      if (nowMin >= startMin && nowMin < endMin) { inWindow = true; break; }
    }

    if (inWindow) {
      markDone(key);
    } else {
      const sorted = windows.map(w => w.start[0] * 60 + w.start[1]).sort((a, b) => a - b);
      let nextStart = sorted.find(s => s > nowMin);
      let minsUntil;
      if (nextStart !== undefined) {
        minsUntil = nextStart - nowMin;
      } else {
        minsUntil = (1440 - nowMin) + sorted[0];
      }
      markCooldownIfNotActive(key, minsUntil * 60 * 1000);
    }
  }

  function markFreebiesLimit() {
    markDone('money-tree');
    markDone('second-hand-shoppe');
    markDone('rubbish-dump');
  }

  // ─── Detector Config ───────────────────────────────────────────────────────
  // Each entry: { key, path, detect() }
  //   key      — storage key (used for registration; null for utility detectors)
  //   path     — string, string[], or (path, search) => boolean
  //   detect   — runs when path matches
  //   continue — if true, don't stop after this detector (allow later ones to run)

  const DETECTORS = [

    // ── Dailies (visit = done) ───────────────────────────────────────────────

    { key: 'bank-interest', path: '/bank.phtml',
      detect: () => markDone('bank-interest') },

    { key: 'lab-ray', path: '/lab.phtml',
      detect: () => markDone('lab-ray') },

    { key: 'petpet-lab', path: '/petpetlab.phtml',
      detect: () => markDone('petpet-lab') },

    { key: 'trudys-surprise', path: '/trudys_surprise.phtml',
      detect: () => markDone('trudys-surprise') },

    { key: 'tombola', path: '/island/tombola.phtml',
      detect: () => markDone('tombola') },

    { key: 'fruit-machine', path: '/desert/fruit/index.phtml',
      detect: () => markDone('fruit-machine') },

    { key: 'tdmbgpop', path: '/faerieland/tdmbgpop.phtml',
      detect: () => markDone('tdmbgpop') },

    { key: 'anchor-management', path: '/pirates/anchormanagement.phtml',
      detect: () => markDone('anchor-management') },

    { key: 'forgotten-shore', path: '/pirates/forgottenshore.phtml',
      detect: () => markDone('forgotten-shore') },

    { key: 'apple-bobbing', path: '/halloween/applebobbing.phtml',
      detect: () => markDone('apple-bobbing') },

    { key: 'haunted-woods-hunt', path: '/halloween/haunted_woods_hunt.phtml',
      detect: () => markDone('haunted-woods-hunt') },

    { key: 'dark-cave', path: '/magma/darkcave.phtml',
      detect: () => markDone('dark-cave') },

    { key: 'deserted-tomb', path: '/worlds/geraptiku/tomb.phtml',
      detect: () => markDone('deserted-tomb') },

    { key: 'grumpy-king', path: '/medieval/grumpyking.phtml',
      detect: () => markDone('grumpy-king') },

    { key: 'wise-king', path: '/medieval/wiseking.phtml',
      detect: () => markDone('wise-king') },

    { key: 'kiko-pop', path: (p) => p.startsWith('/worlds/kiko/kpop'),
      detect: () => markDone('kiko-pop') },

    { key: 'moltara-quarry', path: '/magma/quarry.phtml',
      detect: () => markDone('moltara-quarry') },

    { key: 'rich-slorg', path: (p, s) => p === '/shop_of_offers.phtml' && s.includes('slorg_payout'),
      detect: () => markDone('rich-slorg') },

    { key: 'daily-puzzle', path: (p) => p.startsWith('/community'),
      detect: () => markDone('daily-puzzle') },

    { key: 'coincidence', path: '/space/coincidence.phtml',
      detect: () => markDone('coincidence') },

    { key: 'tyrannian-tickets', path: '/prehistoric/ticketbooth.phtml',
      detect: () => markDone('tyrannian-tickets') },

    { key: 'quest-log', path: (p) => p.startsWith('/questlog'),
      detect: () => markDone('quest-log') },

    // ── Dailies (DOM-based detection) ────────────────────────────────────────

    { key: 'giant-omelette', path: '/prehistoric/omelette.phtml',
      detect: () => observeFor(() => hasText('You approach the massive omelette'), () => markDone('giant-omelette')) },

    { key: 'giant-jelly', path: '/jelly/jelly.phtml',
      detect: () => { if (hasButton('Back to Jelly World')) markDone('giant-jelly'); } },

    { key: 'council-chamber', path: '/altador/council.phtml',
      detect() {
        if (!hasImg('altador_closeup')) return;
        const nst = NPH.getNST();
        const nstOffset = Date.now() - nst.getTime();
        const nextReset = new Date(nst);
        nextReset.setHours(0, 26, 0, 0);
        if (nextReset <= nst) nextReset.setDate(nextReset.getDate() + 1);
        const nextResetLocal = nextReset.getTime() + nstOffset;
        markCooldownUntilIfNotActive('council-chamber', nextResetLocal);
      } },

    { key: 'lunar-temple', path: (p, s) => p === '/shenkuu/lunar/' && s.includes('show=puzzle'),
      detect: () => markDone('lunar-temple') },

    { key: 'negg-cave', path: (p) => p.startsWith('/shenkuu/neggcave'),
      detect: () => markDone('negg-cave') },

    { key: 'guess-marrow', path: '/medieval/guessmarrow.phtml',
      detect: () => {
        // Competition already won or already guessed today
        if (hasText("Sorry, today's competition has already been won")) { markDone('guess-marrow'); return; }
        if (hasText("Sorry, you have had your guess for today")) { markDone('guess-marrow'); return; }
        // Arrived via form submission (POST) — user just guessed
        const nav = performance.getEntriesByType('navigation')[0];
        if (nav && nav.type === 'navigate' && document.referrer.includes('/medieval/guessmarrow.phtml')) {
          markDone('guess-marrow');
        }
      } },

    { key: 'cheeseroller', path: '/medieval/cheeseroller.phtml',
      detect: () => { if (hasImg('cheese_maker_no.gif')) markDone('cheeseroller'); } },

    { key: 'faerie-crossword', path: '/games/crossword/crossword.phtml',
      detect: () => markDone('faerie-crossword') },

    { key: 'faerie-caverns', path: '/faerieland/caverns/index.phtml',
      detect: () => { if (document.getElementById('watchAdsIconCaverns')) markDone('faerie-caverns'); } },

    // ── Timed Cooldowns ──────────────────────────────────────────────────────

    { key: 'healing-springs', path: '/faerieland/springs.phtml',
      detect() {
        const leaveBtn = document.querySelector('button.btn-single__2020');
        if (leaveBtn && leaveBtn.textContent.includes('Leave the Healing Springs')) {
          markCooldown('healing-springs', 30 * 60 * 1000);
        }
      } },

    { key: 'coltzans-shrine', path: '/desert/shrine.phtml',
      detect() {
        if (!document.querySelector('input.btn-single__2020[value="Back to the Lost Desert"]')) return;
        const thirteenHours = Date.now() + 13 * 60 * 60 * 1000;
        const nst = NPH.getNST();
        const nstOffset = Date.now() - nst.getTime();
        const nextReset = new Date(nst);
        nextReset.setHours(0, 26, 0, 0);
        if (nextReset <= nst) nextReset.setDate(nextReset.getDate() + 1);
        const nextResetLocal = nextReset.getTime() + nstOffset;
        markCooldownUntilIfNotActive('coltzans-shrine', Math.min(thirteenHours, nextResetLocal));
      } },

    { key: 'test-your-strength', path: '/halloween/strtest/index.phtml',
      detect() {
        if (hasText('already played this game within the last')) {
          markCooldown('test-your-strength', 6 * 60 * 60 * 1000);
        } else {
          markCooldownIfNotActive('test-your-strength', 6 * 60 * 60 * 1000);
        }
      } },

    { key: 'buried-treasure',
      path: (p) => p.startsWith('/pirates/buriedtreasure'),
      detect() {
        const waitMatch = document.body.innerText.match(/wait another (\d+) minutes/);
        if (waitMatch) {
          markCooldown('buried-treasure', parseInt(waitMatch[1]) * 60 * 1000);
          return;
        }
        if (search && /\?\d+,\d+/.test(search)) {
          markCooldown('buried-treasure', 3 * 60 * 60 * 1000);
        }
      } },

    { key: 'grave-danger',
      path: (p) => p.startsWith('/halloween/gravedanger'),
      detect() {
        function parseGDTime(text) {
          let ms = 0;
          const h = text.match(/(\d+)\s*hour/);
          const m = text.match(/(\d+)\s*minute/);
          const s = text.match(/(\d+)\s*second/);
          if (h) ms += parseInt(h[1]) * 3600000;
          if (m) ms += parseInt(m[1]) * 60000;
          if (s) ms += parseInt(s[1]) * 1000;
          return ms;
        }
        // Avatar hunting mode: use a 10-min refresh cooldown instead of the real timer
        const avatarMode = (() => {
          try {
            const s = JSON.parse(localStorage.getItem('nph:settings'));
            return s?.moduleSettings?.detectors?.graveAvatarMode || false;
          } catch { return false; }
        })();
        observeFor(
          () => {
            const el = document.getElementById('gdRemaining');
            if (!el) return false;
            const ms = parseGDTime(el.textContent);
            if (ms > 0) {
              markCooldown('grave-danger', avatarMode ? 10 * 60 * 1000 : ms);
              return true;
            }
            return false;
          },
          () => {}
        );
      } },

    { key: 'symol-hole', path: '/medieval/symolhole.phtml',
      detect() {
        try {
          const cached = NPH.getCache('symol-timing');
          if (!cached) return;
          const nst = NPH.getNST();
          const nowSecs = nst.getMinutes() * 60 + nst.getSeconds();
          const windowStart = cached.startMin * 60 + cached.startSec;
          const windowEnd = cached.endMin * 60 + cached.endSec;
          if (nowSecs >= windowStart && nowSecs <= windowEnd) {
            markDone('symol-hole');
          } else {
            const secsUntil = nowSecs < windowStart
              ? windowStart - nowSecs
              : (3600 - nowSecs) + windowStart;
            markCooldownIfNotActive('symol-hole', secsUntil * 1000);
          }
        } catch {}
      } },

    // ── Time-Windowed Activities ─────────────────────────────────────────────

    { key: 'snowager', path: '/winter/snowager.phtml',
      detect: () => detectTimeWindow('snowager', [
        { start: [6, 0], end: [7, 0] }, { start: [14, 0], end: [15, 0] }, { start: [22, 0], end: [23, 0] },
      ]) },

    { key: 'deadly-dice', path: '/worlds/deadlydice.phtml',
      detect: () => detectTimeWindow('deadly-dice', [{ start: [0, 0], end: [1, 0] }]) },

    // ── Wheels ───────────────────────────────────────────────────────────────

    { key: 'wheel-of-excitement', path: '/faerieland/wheel.phtml',
      detect: () => detectWheel('wheel-of-excitement', 2 * 60 * 60 * 1000) },

    { key: 'wheel-of-knowledge', path: '/medieval/knowledge.phtml',
      detect: () => detectWheel('wheel-of-knowledge', null, 'Return to Brightvale') },

    { key: 'wheel-of-mediocrity', path: '/prehistoric/mediocrity.phtml',
      detect: () => detectWheel('wheel-of-mediocrity', 40 * 60 * 1000) },

    { key: 'wheel-of-misfortune', path: '/halloween/wheel/index.phtml',
      detect: () => detectWheel('wheel-of-misfortune', 2 * 60 * 60 * 1000) },

    { key: 'wheel-of-extravagance', path: '/desert/extravagance.phtml',
      detect: () => detectWheel('wheel-of-extravagance', null, 'Back to the Lost Desert') },

    { key: 'wheel-of-monotony', path: '/prehistoric/monotony/monotony.phtml',
      detect: () => detectWheel('wheel-of-monotony', null, 'Back to the Tyrannian Plateau') },

    { key: 'wheel-of-starlight', path: '/premium/wheel.phtml',
      detect: () => detectWheel('wheel-of-starlight', null) },

    // ── Scratchcards ─────────────────────────────────────────────────────────

    { key: 'scratchcard-ice-caves',
      path: ['/winter/process_kiosk.phtml', '/winter/kiosk.phtml'],
      detect() {
        if (path === '/winter/process_kiosk.phtml') markCooldown('scratchcard-ice-caves', 6 * 60 * 60 * 1000);
        else markCooldownIfNotActive('scratchcard-ice-caves', 6 * 60 * 60 * 1000);
      } },

    { key: 'scratchcard-desert',
      path: ['/desert/sc/process_kiosk.phtml', '/desert/sc/kiosk.phtml'],
      detect() {
        if (path === '/desert/sc/process_kiosk.phtml') markCooldown('scratchcard-desert', 4 * 60 * 60 * 1000);
        else markCooldownIfNotActive('scratchcard-desert', 4 * 60 * 60 * 1000);
      } },

    { key: 'scratchcard-haunted',
      path: ['/halloween/process_scratch.phtml', '/halloween/scratch.phtml'],
      detect() {
        if (path === '/halloween/process_scratch.phtml') markCooldown('scratchcard-haunted', 2 * 60 * 60 * 1000);
        else markCooldownIfNotActive('scratchcard-haunted', 2 * 60 * 60 * 1000);
      } },

    { key: 'scratchcard-space-faerie',
      path: (p) => p.startsWith('/premium/sc'),
      detect() {
        // Premium weekly scratchcard. We don't yet have a separate process URL
        // sample, so any visit that lands inside /premium/sc starts a cooldown
        // if there isn't already one running. The card resets weekly at NST
        // midnight on Friday, so anchor the cooldown to the upcoming Friday
        // rather than rolling a flat 7 days from the visit time.
        const nst = NPH.getNST();
        const nstOffset = Date.now() - nst.getTime();
        const nextReset = new Date(nst);
        nextReset.setHours(0, 0, 0, 0);
        let daysUntilFriday = (5 - nextReset.getDay() + 7) % 7; // 5 = Friday
        if (daysUntilFriday === 0) daysUntilFriday = 7;          // already Friday → next Friday
        nextReset.setDate(nextReset.getDate() + daysUntilFriday);
        const nextResetLocal = nextReset.getTime() + nstOffset;
        markCooldownUntilIfNotActive('scratchcard-space-faerie', nextResetLocal);
      } },

    // ── Freebies Limit (shared across Money Tree / Second-Hand / Rubbish Dump) ──

    { key: 'money-tree', path: '/takedonation_new.phtml',
      detect: () => { if (hasButton('Oh well... Try Again')) markFreebiesLimit(); } },

    { key: 'second-hand-shoppe', path: '/thriftshoppe/take_donation.phtml',
      detect: () => { if (hasImg('thrift_lose.gif')) markFreebiesLimit(); } },

    // ── Repeatable Daily Activities (20 plays per NST day) ───────────────────

    { key: 'neopian-lottery', path: '/games/lottery.phtml',
      detect() {
        // Only increment on form submission (POST back from purchase)
        const fromPost = document.referrer.includes('/games/lottery.phtml');
        if (fromPost) incrementDaily('neopian-lottery', 20);
        // If no buy form exists, the daily limit is already reached → force to cap.
        if (!document.querySelector('form[action*="lottery"]')) {
          markDailyComplete('neopian-lottery', 20);
        }
      } },

    { key: 'coconut-shy', path: '/halloween/process_cocoshy.phtml',
      detect() {
        // Also handle direct visits to the process page
        if (!document.referrer.includes('process_cocoshy')) incrementDaily('coconut-shy', 20);
      } },

    { key: 'cork-gun', path: '/halloween/process_corkgun.phtml',
      detect() {
        if (!document.referrer.includes('process_corkgun')) incrementDaily('cork-gun', 20);
      } },

    { key: 'bagatelle', path: '/halloween/process_bagatelle.phtml',
      detect() {
        if (!document.referrer.includes('process_bagatelle')) incrementDaily('bagatelle', 20);
      } },

    // ── Training ─────────────────────────────────────────────────────────────

    // Shared detector for all three training schools — reads "Time till course
    // finishes" from the status page and uses the earliest pet's countdown.
    ...(function () {
      function detectTrainingSchool(key) {
        return function () {
          const rows = document.querySelectorAll('table[width="500"] tr');
          let earliestMs = Infinity;
          for (const row of rows) {
            const text = row.textContent;
            const match = text.match(/Time till course finishes\s*:[\s\S]*?(?:(\d+)\s*hrs?,?)?\s*(?:(\d+)\s*minutes?,?)?\s*(?:(\d+)\s*seconds?)/);
            if (match) {
              const h = parseInt(match[1]) || 0;
              const m = parseInt(match[2]) || 0;
              const s = parseInt(match[3]) || 0;
              const ms = (h * 3600 + m * 60 + s) * 1000;
              if (ms > 0 && ms < earliestMs) earliestMs = ms;
            }
          }
          if (earliestMs < Infinity) markCooldown(key, earliestMs);
        };
      }
      return [
        { key: 'swashbuckling-academy', path: '/pirates/academy.phtml',
          detect: detectTrainingSchool('swashbuckling-academy') },
        { key: 'island-training', path: '/island/training.phtml',
          detect: detectTrainingSchool('island-training') },
        { key: 'ninja-training', path: '/island/fight_training.phtml',
          detect: detectTrainingSchool('ninja-training') },
      ];
    })(),

    // ── Quests ───────────────────────────────────────────────────────────────

    { key: 'jhudoras-bluff', path: '/faerieland/darkfaerie.phtml',
      detect: () => observeFor(
        () => /You have completed.*Dark Faerie Quest.*Congratulations!/.test(document.body.innerText),
        () => markCooldown('jhudoras-bluff', 12 * 60 * 60 * 1000)
      ) },

    { key: 'illusens-glade', path: '/medieval/earthfaerie.phtml',
      detect: () => observeFor(
        () => /You have completed.*Illusen's Quest.*Congratulations!/.test(document.body.innerText),
        () => markCooldown('illusens-glade', 12 * 60 * 60 * 1000)
      ) },

    // ── Shops ────────────────────────────────────────────────────────────────

    { key: 'igloo-garage', path: '/winter/igloo.phtml?stock=1',
      detect: () => observeFor(
        () => hasText('cannot get any more items from the Igloo Garage Sale'),
        () => markDone('igloo-garage')
      ) },

    // ── Utility (non-tracking) ───────────────────────────────────────────────

    { key: null, path: '/quickref.phtml', continue: true,
      detect() {
        const pets = [];
        const thumbs = document.querySelectorAll('#nav img[id$="_thumb"]');
        for (const img of thumbs) {
          const name = img.getAttribute('alt');
          const bg = img.style.backgroundImage.replace(/^url\(['"]?/, '').replace(/['"]?\)$/, '');
          if (name) pets.push({ name, image: bg || null });
        }
        if (pets.length) setCache('pets', pets);
      } },
  ];

  // ─── Module Registration (always runs) ──────────────────────────────────────

  NPH.registerModule({
    id: 'detectors',
    name: 'Built-in Detectors',
    description: 'Tracks dailies, cooldowns, and activity completion',
    version: '1.0.0',
    author: 'jordanella',
    category: 'core',
    tags: ['core', 'detector', 'dailies', 'timed', 'wheels'],
    defaultEnabled: true,
    keys: DETECTORS.map(d => d.key).filter(Boolean),
    config: [
      { key: 'graveAvatarMode', type: 'toggle', label: 'Grave Danger: Avatar hunting mode',
        description: 'Refresh every 10 min instead of waiting for the full cooldown',
        default: false },
      { key: 'reminders', type: 'toggle', label: 'Activity-ready reminders',
        description: 'Fire a notification when a tracked activity\'s cooldown elapses',
        default: false },
    ],
    requires: { lib: '>=1.0.0' },
    description: 'Tracks dailies, cooldowns, and activity completion. Requires the Activities Panel for item registry and status display.',
  });

  // Guard: activities panel must be loaded (provides registerItem, markDone, etc.)
  if (!NPH.activities.registerItem) {
    console.warn('[NPH Detectors] Activities Panel (nph-activities.user.js) not loaded — detectors disabled');
    return;
  }

  // ─── Catalog ownership (plan 18) ───────────────────────────────────────────
  // Item metadata + section tags moved to NPH.content (ACTIVITIES + TAGS) and are
  // seeded by the activities layer's built-in seed (nph:builtin-seed-version).
  // This file is detection LOGIC only now. The only contract back to content is
  // the `key`: a detector's markDone/markCooldown updates the row whose key it
  // names. Dev-time integrity check — warn (never throw) if a detector key has no
  // matching content item, so a typo during the split can't silently track an
  // invisible row. Cheap one-time scan.
  (function validateKeyJoin() {
    try {
      const content = (NPH.content && NPH.content.ACTIVITIES) || [];
      if (!content.length) return; // content not loaded (shouldn't happen in-bundle)
      const known = new Set(content.map((it) => it.key));
      const missing = DETECTORS.map((d) => d.key).filter((k) => k && !known.has(k));
      if (missing.length) {
        console.warn('[NPH Detectors] %d detector key(s) have no NPH.content item — '
          + 'they track but never render: %s', missing.length, missing.join(', '));
      }
    } catch (e) { /* non-fatal */ }
  })();

  // ─── Register the built-ins through the registry ───────────────────────────
  // The static DETECTORS table above is now just the built-in catalog; each entry
  // is registered like any other detector. Ids are `detectors.<key>` (or an index
  // for the keyless utility scrapers), so a third party can target one by id to
  // replace or disable it.
  DETECTORS.forEach(function (d, i) {
    NPH.registerDetector({
      id: 'detectors.' + (d.key || ('util-' + i)),
      key: d.key || null,
      module: 'detectors',
      path: d.path,
      detect: d.detect,
      continue: d.continue,
    });
  });

  // ─── Detection Mode: dispatch once the DOM is ready ────────────────────────
  _scheduleInitialDispatch();

})();
