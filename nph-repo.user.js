// ==UserScript==
// @name         Neopets Helper — Repository Updater
// @namespace    neopets-helper
// @version      1.0.0
// @description  Adds a Repository tab to Settings → Modules where you can browse, install, and update Neopets Helper modules — and get a heads-up when an update is available.
// @author       jordanella
// @homepageURL  https://github.com/jordanella/neopets-helper
// @match        https://www.neopets.com/*
// @match        https://neopets.com/*
// @grant        GM_xmlhttpRequest
// @connect      raw.githubusercontent.com
// @run-at       document-idle
// @changelog    1.0.0 (2026-06-16) — Initial public release: fetches the official manifest, surfaces module updates with a changelog + required-deps view, and adds a Repository settings tab.
// @requires-lib >=1.0.0
// ==/UserScript==

(function () {
  'use strict';

  // Tampermonkey sandbox: with @grant GM_xmlhttpRequest, this script's `window`
  // is isolated from the page. The framework bundle runs with @grant none and
  // assigns to the real page window, so we have to reach NPH through unsafeWindow.
  var W = (typeof unsafeWindow !== 'undefined') ? unsafeWindow : window;

  var MANIFEST_URL_DEFAULT = 'https://raw.githubusercontent.com/jordanella/neopets-helper/main/manifest.json';
  var CACHE_KEY = 'nph:repo:cache';
  var CACHE_TTL_MS = 60 * 60 * 1000;
  var MODULE_PREFIX = 'nph:module:';
  var SETTINGS_KEY = 'nph:settings';

  var _lastUpdates = {};
  var _badgeObserver = null;

  // ── Network ────────────────────────────────────────────────────────────

  function gmFetch(url) {
    return new Promise(function (resolve, reject) {
      if (typeof GM_xmlhttpRequest !== 'function') {
        reject(new Error('GM_xmlhttpRequest unavailable'));
        return;
      }
      GM_xmlhttpRequest({
        method: 'GET',
        url: url,
        headers: { 'Accept': 'application/json', 'Cache-Control': 'no-cache' },
        onload: function (res) {
          if (res.status >= 200 && res.status < 300) {
            try { resolve(JSON.parse(res.responseText)); }
            catch (e) { reject(new Error('Manifest parse failed: ' + e.message)); }
          } else {
            reject(new Error('Manifest fetch returned HTTP ' + res.status));
          }
        },
        onerror: function (err) { reject(err); },
      });
    });
  }

  // ── Cache ──────────────────────────────────────────────────────────────

  function loadCache() {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && parsed.manifest ? parsed : null;
    } catch (e) { return null; }
  }

  function saveCache(manifest) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        manifest: manifest, fetchedAt: Date.now(),
      }));
    } catch (e) { /* quota; ignore */ }
  }

  function cacheFresh(cache) {
    return !!(cache && (Date.now() - cache.fetchedAt) < CACHE_TTL_MS);
  }

  function cachedManifest() {
    var c = loadCache();
    return c ? c.manifest : null;
  }

  function getManifestUrl() {
    try {
      var settings = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      var ms = settings.moduleSettings && settings.moduleSettings['nph-repo'];
      if (ms && ms.manifestUrl) return ms.manifestUrl;
    } catch (e) { /* default below */ }
    return MANIFEST_URL_DEFAULT;
  }

  // ── Version comparison ─────────────────────────────────────────────────

  function getInstalledManifest(id) {
    try {
      var raw = localStorage.getItem(MODULE_PREFIX + id);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function getFrameworkVersion() {
    return (W.NPH && W.NPH.version) || '0.0.0';
  }

  // The framework bundle isn't a registerModule entry, so it has no
  // nph:module:<id> manifest — its installed version is NPH.version. We surface
  // it in the Repository tab as a synthetic catalog card (same chrome as
  // modules) built from manifest.framework, so framework updates show up and
  // can be downloaded like any module. Name/description aren't in the manifest's
  // framework entry, so they're supplied here.
  var FRAMEWORK_ID = 'nph-neopets-helper';
  function frameworkEntry(manifest) {
    var fw = manifest && manifest.framework;
    if (!fw || !fw.version) return null;
    return {
      id: FRAMEWORK_ID,
      isFramework: true,
      name: 'Neopets Helper (Framework)',
      description: 'The core framework every module needs — the navigation bar, daily/activity tracking, themes, search, and settings. Keep this up to date.',
      tags: ['framework', 'core', 'required'],
      category: 'framework',
      author: 'jordanella',
      latestVersion: fw.version,
      versions: fw.versions || [],
      downloadUrl: fw.downloadUrl,
    };
  }

  function findUpdates(manifest) {
    var out = {};
    if (!manifest) return out;
    var mods = Array.isArray(manifest.modules) ? manifest.modules : [];
    for (var i = 0; i < mods.length; i++) {
      var entry = mods[i];
      var installed = getInstalledManifest(entry.id);
      if (!installed || !installed.version) continue;
      if (W.NPH.semverSatisfies(entry.latestVersion, '>' + installed.version)) {
        out[entry.id] = {
          installedVersion: installed.version,
          latestVersion: entry.latestVersion,
          entry: entry,
        };
      }
    }
    // Framework: installed version is NPH.version (no per-module manifest).
    var fw = frameworkEntry(manifest);
    if (fw && W.NPH.semverSatisfies(fw.latestVersion, '>' + getFrameworkVersion())) {
      out[FRAMEWORK_ID] = {
        installedVersion: getFrameworkVersion(),
        latestVersion: fw.latestVersion,
        entry: fw,
      };
    }
    return out;
  }

  // ── Badge reveal ───────────────────────────────────────────────────────

  function applyBadges(updates) {
    _lastUpdates = updates || {};
    // Hide any stale reveals first
    document.querySelectorAll('[data-update-badge]').forEach(function (el) {
      el.style.display = 'none';
    });
    Object.keys(_lastUpdates).forEach(function (id) {
      document.querySelectorAll('[data-update-badge="' + id + '"]').forEach(function (el) {
        el.style.display = '';
      });
    });
  }

  function startBadgeObserver() {
    if (_badgeObserver) return;
    _badgeObserver = new MutationObserver(function () {
      ensureCheckButton();
      if (Object.keys(_lastUpdates).length) applyBadges(_lastUpdates);
    });
    _badgeObserver.observe(document.body, { childList: true, subtree: true });
  }

  function stopBadgeObserver() {
    if (_badgeObserver) { _badgeObserver.disconnect(); _badgeObserver = null; }
  }

  // ── Check-now button in the modules controls bar ───────────────────────

  function ensureCheckButton() {
    var controls = document.querySelector('.nph-modules-controls');
    if (!controls) return;
    if (controls.querySelector('[data-nph-repo-check]')) return;
    // Framework button — themed by --nph-ui-btn-* tokens, gap/flex/font
    // already provided by .nph-ui-btn. flex-shrink:0 keeps the button
    // from being squeezed by the search input growing in the toolbar.
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nph-ui-btn nph-ui-btn-sm';
    btn.style.flexShrink = '0';
    btn.dataset.nphRepoCheck = '1';
    btn.title = 'Force-refresh the GitHub manifest now';
    btn.innerHTML = '<span class="nph-repo-check-icon" style="display:inline-block;line-height:1">↻</span><span>Check now</span>';
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      onCheckClicked(btn);
    });
    controls.appendChild(btn);
  }

  function onCheckClicked(btn) {
    if (btn.dataset.busy === '1') return;
    btn.dataset.busy = '1';
    btn.disabled = true;
    // Spin the refresh glyph using the framework's existing nph-ui-spin
    // keyframe (palette-loaded globally) — no extra CSS injection needed.
    var icon = btn.querySelector('.nph-repo-check-icon');
    if (icon) icon.style.animation = 'nph-ui-spin 0.7s linear infinite';

    // Live notification — running → success/error. Lets the user see the
    // check fire even if they navigated away from the modules tab, and
    // routes through the same event log as every other framework job.
    var handle = (W.NPH && typeof W.NPH.notify === 'function')
      ? W.NPH.notify('Checking for updates…', {
          state: 'running',
          source: 'repo',
          group: 'Updates',
        })
      : null;

    refresh(true).then(function (updates) {
      var count = Object.keys(updates).length;
      var msg = count
        ? count + ' update' + (count === 1 ? '' : 's') + ' available'
        : 'All modules up to date';
      if (handle) handle.update({ state: 'success', message: msg });
    }).catch(function (e) {
      var msg = 'Update check failed: ' + (e && e.message ? e.message : 'unknown error');
      if (handle) handle.update({ state: 'error', message: msg });
    }).then(function () {
      btn.disabled = false;
      delete btn.dataset.busy;
      if (icon) icon.style.animation = '';
    });
  }

  // ── Helpers ────────────────────────────────────────────────────────────

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // The repo module no longer ships its own detail/compare window. The unified
  // module view (About / Manage / Changelog / Settings) is framework-owned and
  // exposed as NPH.ui.openModuleConfig — it renders for both installed and
  // catalog-only modules, pulling changelog/version data from NPH.repo.
  function openModuleView(id) {
    if (id && W.NPH.ui && typeof W.NPH.ui.openModuleConfig === 'function') {
      W.NPH.ui.openModuleConfig(id);
    }
  }

  function bindBadgeClicks() {
    document.addEventListener('click', function (e) {
      var badge = e.target && e.target.closest && e.target.closest('[data-update-badge]');
      if (!badge) return;
      var id = badge.dataset.updateBadge;
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      openModuleView(id);
    }, true);
  }

  // ── Available Modules settings tab ─────────────────────────────────────
  // A dedicated settings tab (registered via NPH.registerSettingsTab) that
  // lists every module in the catalog with its install/update state — the
  // discovery surface for not-yet-installed modules. Userscripts cannot
  // self-install another userscript, so each card's action is an anchor that
  // opens the module's downloadUrl in a new tab; the userscript manager then
  // takes over the install prompt (same pattern as the compare modal).
  //
  // Cards are rendered by the shared NPH.ui.moduleCard component (mode:
  // 'catalog'), the SAME renderer the installed Modules tab uses — one source of
  // truth for card chrome. The framework's installed-tab bind() handlers are
  // scoped to ".nph-modules-installed", so our catalog cards (which live in this
  // plugin tab's container, outside that wrapper) are never double-wired; this
  // tab attaches its own click → detail-window handler below.

  var _availStyleInjected = false;
  function injectAvailableStyles() {
    if (_availStyleInjected || document.getElementById('nph-repo-available-styles')) {
      _availStyleInjected = true;
      return;
    }
    _availStyleInjected = true;
    var css = [
      // Controls bar — own class (NOT .nph-modules-controls): the framework's
      // installed-Modules bind() globally hooks ".nph-modules-controls
      // .nph-ui-btn-group button", which would double-wire our filter buttons.
      '.nph-repo-controls{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;',
      'padding:8px 20px;border-bottom:1px solid var(--nph-ui-separator);',
      'position:sticky;top:0;z-index:2;background:var(--nph-ui-bg);}',
      '.nph-repo-controls input[data-repo-search-input]{flex:1 1 160px;min-width:120px;}',
      '.nph-repo-controls .nph-ui-btn-group{flex-shrink:0;}',
      // Card chrome (.nph-module-card*, .nph-repo-state, .nph-repo-reqnote) is
      // owned by the shared component NPH.ui.moduleCard. Here we only own the
      // catalog-tab-specific bits: the filter-hidden state + the empty row.
      '.nph-repo-available .nph-module-card[data-repo-hidden="1"]{display:none;}',
      '.nph-repo-empty{grid-column:1/-1;}',
    ].join('');
    var el = document.createElement('style');
    el.id = 'nph-repo-available-styles';
    el.textContent = css;
    (document.head || document.documentElement).appendChild(el);
  }

  // Per-entry install state vs what's actually in localStorage.
  function moduleState(entry) {
    // Framework is always installed (NPH is running); compare against NPH.version.
    if (entry.isFramework) {
      var fwv = getFrameworkVersion();
      if (W.NPH.semverSatisfies(entry.latestVersion, '>' + fwv)) {
        return { key: 'update', installedVersion: fwv };
      }
      return { key: 'installed', installedVersion: fwv };
    }
    var installed = getInstalledManifest(entry.id);
    if (!installed || !installed.version) return { key: 'available', installedVersion: null };
    if (W.NPH.semverSatisfies(entry.latestVersion, '>' + installed.version)) {
      return { key: 'update', installedVersion: installed.version };
    }
    return { key: 'installed', installedVersion: installed.version };
  }

  function renderAvailableCard(entry) {
    var st = moduleState(entry);

    // Surface (non-blocking) an unmet framework requirement so the user knows a
    // download may not initialize yet. The manager/framework still enforces.
    var latest = (entry.versions || []).find(function (v) { return v.version === entry.latestVersion; });
    var reqLib = latest && latest.requires && latest.requires.lib;
    var reqUnmet = reqLib && !W.NPH.semverSatisfies(getFrameworkVersion(), reqLib);
    var reqNote = reqUnmet
      ? 'Needs framework ' + reqLib + ' (have ' + getFrameworkVersion() + ')'
      : '';

    var haystack = [entry.name, entry.id, entry.author, entry.description,
      (entry.tags || []).join(' ')].join(' ').toLowerCase();

    // Shared card renderer (catalog mode) — same chrome as the Modules tab.
    return W.NPH.ui.moduleCard({
      id: entry.id,
      name: entry.name || entry.id,
      version: entry.latestVersion || '',
      description: entry.description || '',
      tags: entry.tags || [],
      author: entry.author,
      category: entry.category,
      installState: st.key,
      installedVersion: st.installedVersion,
      downloadUrl: entry.downloadUrl,
      reqNote: reqNote,
      haystack: haystack,
    }, { mode: 'catalog' });
  }

  function renderAvailableTab(panel) {
    injectAvailableStyles();
    panel.innerHTML =
      '<div class="nph-repo-available nph-ui-themed">'
      + '<div class="nph-repo-controls" data-repo-active-filter="all">'
      +   '<input data-repo-search-input type="text" placeholder="Search modules…">'
      +   '<div class="nph-ui-btn-group">'
      +     '<button class="is-active" data-repo-filter-value="all" type="button">All</button>'
      +     '<button data-repo-filter-value="available" type="button">Available</button>'
      +     '<button data-repo-filter-value="update" type="button">Updates</button>'
      +     '<button data-repo-filter-value="installed" type="button">Installed</button>'
      +   '</div>'
      +   '<button type="button" class="nph-ui-btn nph-ui-btn-sm" data-repo-refresh-btn style="flex-shrink:0">'
      +     '<span class="nph-repo-refresh-icon" style="display:inline-block;line-height:1">↻</span> Refresh'
      +   '</button>'
      +   '<span class="nph-ui-text-dim nph-ui-text-xs" data-repo-count style="margin-left:auto"></span>'
      + '</div>'
      + '<div class="nph-modules-grid" data-repo-grid>'
      +   '<div class="nph-ui-empty">Loading catalog…</div>'
      + '</div>'
      + '</div>';
  }

  function fillAvailableTab(panel, force) {
    var grid = panel.querySelector('[data-repo-grid]');
    if (!grid) return;
    getCatalog({ force: !!force }).then(function (manifest) {
      if (!grid.isConnected) return;
      var mods = (manifest && Array.isArray(manifest.modules)) ? manifest.modules.slice() : [];
      var fw = frameworkEntry(manifest);
      if (fw) mods.unshift(fw);   // framework rendered as a card too, pinned first below
      if (!mods.length) {
        grid.innerHTML = '<div class="nph-ui-empty">No modules in the catalog yet.</div>';
        updateAvailableCount(panel);
        return;
      }
      // Stable order: framework pinned first, then available → updates →
      // installed; name asc within a group.
      var order = { available: 0, update: 1, installed: 2 };
      var html = '';
      mods.sort(function (a, b) {
        if (!!a.isFramework !== !!b.isFramework) return a.isFramework ? -1 : 1;
        var sa = order[moduleState(a).key], sb = order[moduleState(b).key];
        if (sa !== sb) return sa - sb;
        return String(a.name || a.id).localeCompare(String(b.name || b.id));
      }).forEach(function (m) { html += renderAvailableCard(m); });
      grid.innerHTML = html;
      applyAvailableFilter(panel);
    }).catch(function (e) {
      if (!grid.isConnected) return;
      grid.innerHTML = '<div class="nph-ui-empty">Couldn’t load the catalog: '
        + escHtml(e && e.message || 'unknown error') + '</div>';
      updateAvailableCount(panel);
    });
  }

  function applyAvailableFilter(panel) {
    var controls = panel.querySelector('[data-repo-active-filter]');
    var filter = controls ? controls.getAttribute('data-repo-active-filter') : 'all';
    var input = panel.querySelector('[data-repo-search-input]');
    var q = input ? input.value.trim().toLowerCase() : '';
    var cards = panel.querySelectorAll('.nph-module-card');
    var shown = 0;
    cards.forEach(function (card) {
      var state = card.getAttribute('data-repo-state');
      // "Installed" means installed regardless of update status; "Updates" is the
      // subset that also has a newer version. So an update-state card shows under
      // BOTH Installed and Updates.
      var stateOk = filter === 'all'
        || state === filter
        || (filter === 'installed' && state === 'update');
      var qOk = !q || (card.getAttribute('data-repo-haystack') || '').indexOf(q) !== -1;
      var visible = stateOk && qOk;
      card.setAttribute('data-repo-hidden', visible ? '0' : '1');
      if (visible) shown++;
    });
    // Empty-state so a zero-match filter reads as "nothing here" rather than a
    // blank grid (which looked like the filter button was broken).
    var grid = panel.querySelector('[data-repo-grid]');
    if (grid) {
      var empty = grid.querySelector('.nph-repo-empty');
      if (cards.length && shown === 0) {
        if (!empty) {
          empty = document.createElement('div');
          empty.className = 'nph-ui-empty nph-repo-empty';
          grid.appendChild(empty);
        }
        empty.textContent = q
          ? 'No modules match your search.'
          : 'No ' + (filter === 'all' ? '' : filter + ' ') + 'modules.';
      } else if (empty) {
        empty.remove();
      }
    }
    updateAvailableCount(panel);
  }

  function updateAvailableCount(panel) {
    var countEl = panel.querySelector('[data-repo-count]');
    if (!countEl) return;
    var cards = panel.querySelectorAll('.nph-module-card');
    var shown = 0;
    cards.forEach(function (c) { if (c.getAttribute('data-repo-hidden') !== '1') shown++; });
    countEl.textContent = cards.length ? (shown + ' of ' + cards.length + ' shown') : '';
  }

  function bindAvailableTab(panel) {
    // Render runs first (paints the skeleton); kick the async catalog load now.
    fillAvailableTab(panel, false);

    var input = panel.querySelector('[data-repo-search-input]');
    if (input) input.addEventListener('input', function () { applyAvailableFilter(panel); });

    panel.querySelectorAll('[data-repo-filter-value]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        panel.querySelectorAll('[data-repo-filter-value]').forEach(function (b) { b.classList.remove('is-active'); });
        btn.classList.add('is-active');
        var controls = panel.querySelector('[data-repo-active-filter]');
        if (controls) controls.setAttribute('data-repo-active-filter', btn.getAttribute('data-repo-filter-value'));
        applyAvailableFilter(panel);
      });
    });

    var refreshBtn = panel.querySelector('[data-repo-refresh-btn]');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', function () {
        if (refreshBtn.dataset.busy === '1') return;
        refreshBtn.dataset.busy = '1';
        refreshBtn.disabled = true;
        var icon = refreshBtn.querySelector('.nph-repo-refresh-icon');
        if (icon) icon.style.animation = 'nph-ui-spin 0.7s linear infinite';
        var grid = panel.querySelector('[data-repo-grid]');
        if (grid) grid.innerHTML = '<div class="nph-ui-empty">Refreshing catalog…</div>';
        // force:true tries the network; on failure getCatalog falls back to the
        // existing cache (so a mock catalog survives a failed live fetch).
        getCatalog({ force: true }).then(function () {
          applyBadges(findUpdates(cachedManifest() || {}));
        }).catch(function () { /* fillAvailableTab surfaces errors */ })
          .then(function () {
            fillAvailableTab(panel, false);
            refreshBtn.disabled = false;
            delete refreshBtn.dataset.busy;
            if (icon) icon.style.animation = '';
          });
      });
    }

    // Card click → unified module view (framework-owned). Clicks on the
    // Get/Update anchor are ignored so the download link works normally.
    panel.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('[data-repo-get]')) return;
      var card = e.target.closest && e.target.closest('.nph-module-card');
      if (!card) return;
      // Card body → unified module view. The framework opens a read-only
      // About + Changelog view (config.user.js recognizes its id).
      openModuleView(card.getAttribute('data-module'));
    });
  }

  // ── Public refresh ─────────────────────────────────────────────────────

  function refresh(force) {
    var cache = force ? null : loadCache();
    var work = cacheFresh(cache)
      ? Promise.resolve(cache.manifest)
      : gmFetch(getManifestUrl()).then(function (m) { saveCache(m); return m; });
    return work.then(function (m) {
      var updates = findUpdates(m);
      applyBadges(updates);
      W.dispatchEvent(new CustomEvent('nph:update-available', {
        detail: { updates: updates, manifest: m },
      }));
      return updates;
    });
  }

  // ── Public catalog surface (NPH.repo) ──────────────────────────────────
  // The Available Modules browser (settings Modules tab) consumes this to
  // discover not-yet-installed modules. getCatalog() returns a Promise that
  // resolves to the parsed manifest — served from cache when fresh, otherwise
  // refetched. Offline-tolerant: if the network fails but a (possibly stale)
  // cache exists, it resolves to that rather than rejecting.
  function getCatalog(opts) {
    opts = opts || {};
    var force = !!opts.force;
    var cache = force ? null : loadCache();
    if (cacheFresh(cache)) return Promise.resolve(cache.manifest);
    return gmFetch(getManifestUrl()).then(function (m) {
      saveCache(m);
      return m;
    }).catch(function (err) {
      // Network failed — fall back to whatever we cached previously so the
      // browser still works offline. Only reject if we have nothing at all.
      var stale = cachedManifest();
      if (stale) return stale;
      throw err;
    });
  }

  // Synchronous best-effort read for callers that just want whatever is
  // already cached without triggering a fetch (returns null if nothing).
  function getCachedCatalog() { return cachedManifest(); }

  // Expose for manual triggering (e.g. a "Check now" button later)
  W.NPH_REPO = { refresh: refresh, getCache: cachedManifest };

  // Richer public surface. Attached to NPH when it's ready (see waitForNPH);
  // also mirrored here pre-registration so early callers can still reach it.
  var REPO_API = {
    getCatalog: getCatalog,
    getCachedCatalog: getCachedCatalog,
    refresh: refresh,
    getManifestUrl: getManifestUrl,
    CACHE_TTL_MS: CACHE_TTL_MS,
  };
  if (W.NPH) W.NPH.repo = REPO_API;

  // ── NPH registration ───────────────────────────────────────────────────

  function waitForNPH(cb) {
    if (W.NPH && W.NPH.registerModule) { cb(); return; }
    var n = 0;
    var t = setInterval(function () {
      if (W.NPH && W.NPH.registerModule) { clearInterval(t); cb(); }
      else if (++n > 100) { clearInterval(t); }
    }, 100);
  }

  waitForNPH(function () {
    // Publish the catalog surface so the settings Modules tab's Available
    // browser can discover modules even before this module's init runs.
    W.NPH.repo = REPO_API;

    // Register the Available Modules settings tab. Slots between Appearance and
    // Notifications (plugin-tab band); low order puts it first in that band.
    if (typeof W.NPH.registerSettingsTab === 'function') {
      W.NPH.registerSettingsTab({
        id: 'available',
        label: 'Repository',
        order: 60,
        beforeAppearance: true,
        render: renderAvailableTab,
        bind: bindAvailableTab,
      });
    }

    W.NPH.registerModule({
      id: 'nph-repo',
      name: 'Repository Updater',
      description: 'Browse, install, and update Neopets Helper modules from a Repository tab in Settings, with notifications when updates are available.',
      version: '1.0.0',
      author: 'jordanella',
      category: 'advantage',
      tags: ['repo'],
      defaultEnabled: true,
      keys: [CACHE_KEY],
      requires: { lib: '>=1.0.0' },
      config: [
        { key: '_repo', type: 'section', label: 'Repository' },
        { key: 'manifestUrl', type: 'text', label: 'Manifest URL', default: MANIFEST_URL_DEFAULT },
      ],
      init: function () {
        bindBadgeClicks();
        startBadgeObserver();
        ensureCheckButton();
        refresh(false).catch(function (e) {
          console.warn('[nph-repo] update check failed:', e && e.message);
        });
      },
      destroy: function () {
        stopBadgeObserver();
        // Hide any revealed badges + remove the check-now button so the
        // disabled module leaves a clean panel.
        document.querySelectorAll('[data-update-badge]').forEach(function (el) {
          el.style.display = 'none';
        });
        document.querySelectorAll('[data-nph-repo-check]').forEach(function (el) {
          el.remove();
        });
        _lastUpdates = {};
      },
    });
  });
})();
