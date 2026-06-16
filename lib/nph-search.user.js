// ==UserScript==
// @name         Neopets Helper — Search
// @namespace    neopets-helper
// @version      1.0.0
// @description  Universal search bar in the NPH nav bar. Find activities, shops, games, items in your SDB, and run quick searches (Shop Wizard, SSW, Auction, Trading Post, Pet/User lookup, Neopets search).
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

  (function (NPH) {

    var OPEN_OPTIONS = [
      { value: 'current',  label: 'Current window' },
      { value: 'floating', label: 'Floating window' },
      { value: 'newtab',   label: 'New tab' },
    ];

    var ITEM_ACTION_OPTIONS = [
      { value: 'sw',      label: 'Shop Wizard' },
      { value: 'ssw',     label: 'Super Shop Wizard' },
      { value: 'tp',      label: 'Trading Post' },
      { value: 'auction', label: 'Auction House' },
      { value: 'sdb',     label: 'Safety Deposit Box' },
    ];

    // Shift/Alt variants additionally allow 'none' so users can disable a
    // modifier action entirely (matches the item-annotations badge config).
    var ITEM_ACTION_OPTIONS_OPT = [{ value: 'none', label: 'None' }].concat(ITEM_ACTION_OPTIONS);

    NPH.registerModule({
      id: 'search',
      name: 'Search',
      description: 'Universal search bar in the nav bar. Press the hotkey or click the search box to look up activities, items, pets, users, or run a Shop Wizard / SSW / Auction / Trading Post search.',
      version: '1.0.0',
      author: 'jordanella',
      category: 'core',
      tags: ['core', 'search', 'navigation'],
      defaultEnabled: true,
      builtin: true,
      requires: { lib: '>=1.0.0' },
      config: [
        { key: '_clickBehavior', type: 'section', label: 'Click Behavior — Where' },
        { key: 'defaultOpen', type: 'select', label: 'Default click', default: 'current', options: OPEN_OPTIONS },
        { key: 'shiftOpen',   type: 'select', label: 'Shift+click',  default: 'floating', options: OPEN_OPTIONS },
        { key: 'altOpen',     type: 'select', label: 'Alt+click',    default: 'floating', options: OPEN_OPTIONS },
        // Ctrl+click is fixed to new-tab (browser convention) — not configurable.

        // Item-specific action picks: when the user clicks an *item* row, which
        // lookup runs (Shop Wizard, SSW, Trading Post, Auction, SDB). Composes
        // with the where-config above — e.g. shift+click on an item row runs
        // `itemShiftClick` in `shiftOpen` destination.
        { key: '_itemActions', type: 'section', label: 'Click Behavior — Item Actions' },
        { key: 'itemClick',      type: 'select', label: 'Item click action',      default: 'sw',  options: ITEM_ACTION_OPTIONS },
        { key: 'itemShiftClick', type: 'select', label: 'Item shift+click action', default: 'ssw', options: ITEM_ACTION_OPTIONS_OPT },
        { key: 'itemAltClick',   type: 'select', label: 'Item alt+click action',   default: 'tp',  options: ITEM_ACTION_OPTIONS_OPT },
        { key: '_results', type: 'section', label: 'Results' },
        { key: 'groupCap', type: 'number', label: 'Max results per group',
          default: 8, min: 3, max: 30 },
        { key: 'minItemQuery', type: 'number', label: 'Min characters for item search',
          description: 'Item-name fuzzy matching only runs once the query reaches this length.',
          default: 3, min: 1, max: 10 },
      ],
    });

    if (!NPH.isModuleEnabled('search')) return;

    // ─── Config ──────────────────────────────────────────────────────────────

    function getCfg(key, fallback) {
      try {
        var s = JSON.parse(localStorage.getItem('nph:settings'));
        var ms = s && s.moduleSettings && s.moduleSettings['search'];
        return (ms && ms[key] !== undefined) ? ms[key] : fallback;
      } catch (e) { return fallback; }
    }

    function clickSettings() {
      return {
        defaultOpen: getCfg('defaultOpen', 'current'),
        shiftOpen:   getCfg('shiftOpen',   'floating'),
        altOpen:     getCfg('altOpen',     'floating'),
        ctrlOpen:    'newtab',
      };
    }

    // ─── Styles ──────────────────────────────────────────────────────────────

    function injectStyles() {
      if (document.getElementById('nph-search-styles')) return;
      // Overlay / panel / row chrome (group header, list row, empty, pills,
      // kbd hints) come from the shared nph-ui-* palette layer. The rules
      // below are the search-specific bits: the white-bg input row that hugs
      // the panel top, the scroll container's custom thin scrollbar, the icon
      // box, the hover-faded kebab.
      var css = ''
        + '.nph-search-input-row {'
        + '  display:flex; align-items:center; gap:8px; padding:10px 14px;'
        + '  background:#fff;'
        + '  border-bottom:1px solid var(--nph-ui-separator);'
        + '}'
        + '.nph-search-input-row .nph-search-icon { opacity:.5; font-size:var(--nph-ui-fs-xl); }'
        + '.nph-search-input {'
        + '  flex:1; min-width:0; background:transparent; border:0; outline:0;'
        + '  color:var(--nph-ui-text); font:var(--nph-ui-fs-xl) var(--nph-ui-font-body);'
        + '}'
        + '.nph-search-input::placeholder { color:var(--nph-ui-text-dim); }'

        + '.nph-search-results { flex:1; overflow-y:auto; padding:4px 0; }'
        + '.nph-search-results::-webkit-scrollbar { width:6px; }'
        + '.nph-search-results::-webkit-scrollbar-thumb { background:var(--nph-ui-border); border-radius:3px; }'

        // Row icon box (28x28 rounded tile holding emoji or item thumb)
        + '.nph-search-row-icon {'
        + '  width:28px; height:28px; flex-shrink:0;'
        + '  display:flex; align-items:center; justify-content:center;'
        + '  background:var(--nph-ui-bg-hover); border-radius:4px;'
        + '  font-size:var(--nph-ui-fs-3xl); overflow:hidden;'
        + '}'
        + '.nph-search-row-icon img { width:100%; height:100%; object-fit:contain; }'
        + '.nph-search-row-body { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }'

        // The SDB badge (right side of item rows) is owned by NPH.sdb — styles
        // and click behavior live there. We just emit the markup via badgeHTML.
        // Hover-faded kebab — only on item rows.
        + '.nph-search-row-more {'
        + '  font-size:var(--nph-ui-fs-3xl); line-height:1; padding:2px 4px;'
        + '  cursor:pointer; flex-shrink:0; user-select:none;'
        + '  color:var(--nph-ui-text-dim); opacity:.35;'
        + '  border-radius:3px; transition:opacity .1s, background .1s;'
        + '}'
        + '.nph-search-row:hover .nph-search-row-more { opacity:.85; }'
        + '.nph-search-row-more:hover {'
        + '  opacity:1; background:var(--nph-ui-bg); color:var(--nph-ui-text);'
        + '}'

        + '.nph-search-footer {'
        + '  display:flex; align-items:center; gap:14px; padding:6px 14px;'
        + '  border-top:1px solid var(--nph-ui-separator);'
        + '  font-size:var(--nph-ui-fs-xs); color:var(--nph-ui-text-dim);'
        + '}'
        ;
      var style = document.createElement('style');
      style.id = 'nph-search-styles';
      style.textContent = css;
      (document.head || document.documentElement).appendChild(style);
    }

    // ─── Launcher ──────────────────────────────────────────────────────────────
    // The search palette is opened by:
    //   • NPH.search.open() — the public launcher (plan 07 wires the ✦ NPH brand
    //     logo to call it; another agent owns that wiring in theme-bar).
    //   • the keyboard hotkey registered in initHotkey() below (ctrl+k default).
    // We no longer self-inject a 🔍 button into #nph-bar — the brand logo IS the
    // front door now, and the hotkey is the guaranteed-reachable opener.

    // ─── Hotkey ──────────────────────────────────────────────────────────────
    // Ctrl+K toggles the palette via NPH.hotkeys. The palette is the one front
    // door now (the bar button is gone), so this binding is allowInInputs:true —
    // it must reach the user even while another field is focused.
    //
    // Escape-to-close is intentionally NOT a registered hotkey. Two reasons:
    //   1. Escape is universally understood as "dismiss" — making it user-
    //      rebindable would just add a configuration knob nobody wants.
    //   2. The Hotkeys settings tab uses Escape to cancel chord capture, so
    //      the user couldn't actually remap a "press Escape to do something
    //      else" binding even if they wanted to.
    // Instead, a small document listener active only while the palette is
    // open watches for Escape and closes — see initHotkey below.

    function initHotkey() {
      if (!NPH.hotkeys) {
        console.warn('[NPH Search] NPH.hotkeys unavailable — hotkey not bound');
        return;
      }
      NPH.hotkeys.register({
        id: 'search.open',
        module: 'core',
        label: 'Open command palette',
        description: 'Opens (or closes) the floating search / command palette',
        // ctrl+k is the canonical default chord; the binding is now user-editable
        // through the registered NPH.hotkeys entry (Hotkeys settings tab), not a
        // per-module config field.
        defaultBinding: 'ctrl+k',
        // The palette is the one front door — let ctrl+k reach it even while a
        // field is focused, so it's truly guaranteed-reachable.
        allowInInputs: true,
        handler: function () {
          if (openState) closeSearch();
          else openSearch('');
        },
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && openState) closeSearch();
      });
    }

    // ─── Index ───────────────────────────────────────────────────────────────

    var cachedEntries = null;
    var cachedAt = 0;
    var CACHE_TTL = 30000; // 30s — search re-opens within this window reuse the index

    function invalidateIndex() { cachedEntries = null; }
    window.addEventListener('nph:items-changed', invalidateIndex);
    window.addEventListener('nph:sdb-indexed', invalidateIndex);

    // ─── Source registration ─────────────────────────────────────────────────
    // Sources are candidate-entry providers. Each has a `kind` (groups results
    // and slots into GROUP_ORDER), a base `weight` multiplier applied to every
    // entry it returns (entries may still set their own per-entry weight), and a
    // `provider` fn that returns index entries — SYNC (array) or ASYNC (a
    // Promise resolving to an array). Async providers are awaited off the
    // critical path: buildIndex never blocks on them; their results fold into
    // the live index on resolve (and re-render any open palette).
    //
    // Built-in sources (activities/shops/games + SDB) are registered below via
    // the same API, so there's exactly one merge path.

    var registeredSources = [];

    function registerSource(def) {
      if (!def || typeof def.provider !== 'function') {
        console.warn('[NPH Search] registerSource() needs a { provider } fn');
        return function () {};
      }
      var src = {
        kind: def.kind || 'action',
        label: def.label || def.kind || '',
        weight: (typeof def.weight === 'number') ? def.weight : 1,
        provider: def.provider,
      };
      registeredSources.push(src);
      // Register a group label/order slot for new kinds (built-in kinds already
      // have stable slots in GROUP_ORDER/GROUP_LABELS — don't reorder those).
      ensureGroupSlot(src.kind, src.label);
      invalidateIndex();
      // A live palette should pick up a newly-registered source immediately.
      if (openState) runQuery(openState.input.value);
      return function unregister() {
        var i = registeredSources.indexOf(src);
        if (i !== -1) registeredSources.splice(i, 1);
        invalidateIndex();
      };
    }

    // Normalize one raw entry from a source into the canonical index shape,
    // applying the source's base weight and deriving a haystack when absent.
    function normalizeEntry(raw, src) {
      if (!raw || !raw.label) return null;
      var kind = raw.kind || src.kind;
      var haystack = raw.haystack;
      if (!haystack) {
        haystack = (raw.label + ' ' + (raw.sublabel || '')).toLowerCase();
      }
      var weight = (typeof raw.weight === 'number') ? raw.weight : 1;
      return {
        id: raw.id || (kind + ':' + raw.label),
        kind: kind,
        label: raw.label,
        sublabel: raw.sublabel || '',
        url: raw.url || null,
        icon: raw.icon || null,
        action: (typeof raw.action === 'function') ? raw.action : null,
        actionKey: raw.actionKey || null,
        haystack: haystack,
        // Base source weight multiplies the entry weight so a source can bias
        // its whole group up/down without touching every entry.
        weight: weight * (src.weight || 1),
        sdbQty: raw.sdbQty,
        meta: raw.meta,
      };
    }

    // Run all registered sources. Sync results land in `entries` immediately;
    // async (Promise) results are collected and folded into the cached index
    // when they resolve, without blocking the build.
    function runSources(entries) {
      for (var i = 0; i < registeredSources.length; i++) {
        var src = registeredSources[i];
        var out;
        try { out = src.provider(); }
        catch (e) { continue; }
        if (out && typeof out.then === 'function') {
          foldAsyncSource(out, src);
          continue;
        }
        appendEntries(entries, out, src);
      }
    }

    function appendEntries(entries, list, src) {
      if (!list || !list.length) return;
      for (var j = 0; j < list.length; j++) {
        var e = normalizeEntry(list[j], src);
        if (e) entries.push(e);
      }
    }

    // Await an async source off the critical path. On resolve we splice its
    // entries into the cached index (if still valid) and re-render any open
    // palette so the rows appear without the user re-typing.
    function foldAsyncSource(promise, src) {
      promise.then(function (list) {
        if (!list || !list.length) return;
        // Cache may have been invalidated/rebuilt since the build that kicked
        // this off; only fold in if we still have a live cache to append to.
        if (!cachedEntries) return;
        appendEntries(cachedEntries, list, src);
        if (openState) runQuery(openState.input.value);
      }).catch(function (err) {
        console.warn('[NPH Search] async source "' + src.kind + '" failed:', err);
      });
    }

    function buildIndex() {
      var entries = [];

      // Registry items: activities / shops / games
      try {
        if (typeof NPH.activities.getAllItems === 'function') {
          var cats = (typeof NPH.activities.getCategories === 'function') ? NPH.activities.getCategories() : {};
          var items = NPH.activities.getAllItems();
          for (var i = 0; i < items.length; i++) {
            var item = items[i];
            if (!item || !item.label) continue;
            // Resolve tag keys to their human-readable labels (e.g.
            // "daily" → "Daily Activities") from the categories registry,
            // falling back to the raw key when a tag isn't registered.
            var tagKeys = (item.tags || []).map(function (t) { return t.tag || t; });
            var tagLabels = tagKeys.map(function (k) {
              return (cats[k] && cats[k].label) || k;
            });
            entries.push({
              id: 'reg:' + item.key,
              kind: item.category || 'activity',
              label: item.label,
              sublabel: tagLabels.length ? tagLabels.join(', ') : '',
              url: item.url,
              icon: item.img || null,
              actionKey: null,
              // Haystack keeps both keys and labels so users can still
              // search by either ("daily" or "Daily Activities").
              haystack: (item.label + ' ' + tagKeys.join(' ') + ' ' + tagLabels.join(' ')).toLowerCase(),
              weight: 10,
            });
          }
        }
      } catch (e) { /* ignore */ }

      // SDB items: small, in-memory list of names + qty. Enriched with price
      // when the item-cache lookup map is loaded (see ensureItemCache); when
      // not loaded, sublabel falls back to qty-only and re-renders later.
      try {
        var raw = localStorage.getItem('nph:sdb-inventory');
        if (raw) {
          var inv = JSON.parse(raw);
          if (inv && inv.items) {
            var seen = {};
            Object.keys(inv.items).forEach(function (k) {
              var it = inv.items[k];
              if (!it || !it.name) return;
              var nameLower = String(it.name).toLowerCase();
              if (seen[nameLower]) return;
              seen[nameLower] = true;
              var qty = it.qty || 1;
              var cached = lookupCachedByName(nameLower);
              var sublabel;
              if (cached && cached.p !== null && cached.p !== undefined && typeof NPH.formatNP === 'function') {
                sublabel = NPH.formatNP(cached.p);
              } else if (cached && (cached.r === 500 || cached.isNC)) {
                sublabel = 'NC';
              } else {
                sublabel = 'no price cached';
              }
              entries.push({
                id: 'sdb:' + nameLower,
                kind: 'item',
                label: it.name,
                sublabel: sublabel,
                url: null,
                icon: it.image || null,
                actionKey: null,
                haystack: nameLower,
                weight: 8,
                sdbQty: qty,
                meta: {
                  name: it.name,
                  source: 'sdb',
                  qty: qty,
                  price: cached ? cached.p : null,
                  image_id: cached ? cached.i : null,
                  rarity: cached ? cached.r : null,
                  isNC: cached ? cached.isNC : false,
                },
              });
            });
          }
        }
      } catch (e) { /* ignore */ }

      // Merge registered sources (bookmarks, settings, future NeoFriends, …).
      // Sync sources append now; async ones fold in on resolve via foldAsyncSource.
      runSources(entries);

      return entries;
    }

    function getIndex() {
      var now = Date.now();
      if (cachedEntries && (now - cachedAt) < CACHE_TTL) return cachedEntries;
      cachedEntries = buildIndex();
      cachedAt = now;
      return cachedEntries;
    }

    // ─── Scoring ─────────────────────────────────────────────────────────────

    function escapeRegex(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

    function score(entry, query) {
      var q = query.toLowerCase();
      var h = entry.haystack;
      if (!h.indexOf) return -1;
      if (h.indexOf(q) === -1) return -1;
      var label = entry.label.toLowerCase();
      var base = entry.weight || 0;
      if (label === q) return base + 1000;
      if (label.indexOf(q) === 0) return base + 500;
      try {
        var wb = new RegExp('\\b' + escapeRegex(q));
        if (wb.test(label)) return base + 200;
      } catch (e) { /* invalid regex from query — ignore */ }
      if (label.indexOf(q) !== -1) return base + 100;
      // tag-only match
      return base + 50;
    }

    function pickMatches(entries, query, cap) {
      var scored = [];
      for (var i = 0; i < entries.length; i++) {
        var s = score(entries[i], query);
        if (s > 0) scored.push({ entry: entries[i], score: s });
      }
      scored.sort(function (a, b) { return b.score - a.score; });
      // Group + per-group cap
      var byKind = {};
      for (var j = 0; j < scored.length; j++) {
        var e = scored[j].entry;
        if (!byKind[e.kind]) byKind[e.kind] = [];
        if (byKind[e.kind].length < cap) byKind[e.kind].push(e);
      }
      return byKind;
    }

    // ─── Action rows ─────────────────────────────────────────────────────────
    // Always shown at the bottom of the results (when query is non-empty), one
    // row per verb with the current query interpolated.

    var ACTION_VERBS = ['sw', 'ssw', 'sdb', 'tp', 'auction', 'search', 'petlookup', 'userlookup'];

    function buildActionRows(query) {
      if (!query) return [];
      var actions = NPH.lookups.actions;
      var rows = [];
      ACTION_VERBS.forEach(function (key) {
        var a = actions[key];
        if (!a) return;
        rows.push({
          id: 'action:' + key,
          kind: 'action',
          label: a.label + ' — "' + query + '"',
          sublabel: '',
          icon: a.icon,
          actionKey: key,
          query: query,
        });
      });
      return rows;
    }

    // ─── Result rendering ────────────────────────────────────────────────────

    // Group display order + labels. Built-in kinds have fixed slots. New kinds
    // registered via registerSource are appended through ensureGroupSlot (which
    // keeps `action` pinned last so quick-action rows always sit at the bottom).
    var GROUP_ORDER = ['activity', 'shop', 'game', 'bookmark', 'neofriend', 'item', 'setting', 'action'];
    var GROUP_LABELS = {
      activity:  'Activities',
      shop:      'Shops',
      game:      'Games',
      bookmark:  'Bookmarks',
      neofriend: 'NeoFriends',
      item:      'Items',
      setting:   'Settings',
      action:    'Actions',
    };

    // Ensure a kind has a group slot + label. Unknown kinds are inserted just
    // before 'action' (so actions stay last); known kinds keep their position.
    function ensureGroupSlot(kind, label) {
      if (!kind) return;
      if (!GROUP_LABELS[kind]) GROUP_LABELS[kind] = label || kind;
      if (GROUP_ORDER.indexOf(kind) === -1) {
        var at = GROUP_ORDER.indexOf('action');
        if (at === -1) GROUP_ORDER.push(kind);
        else GROUP_ORDER.splice(at, 0, kind);
      }
    }

    function escHtml(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function renderRow(row, index) {
      var iconHtml;
      if (row.icon && /^https?:\/\//.test(row.icon)) {
        iconHtml = '<img src="' + escHtml(row.icon) + '" alt="">';
      } else {
        iconHtml = escHtml(row.icon || '·');
      }
      var sublabel = row.sublabel
        ? '<div class="nph-ui-text-xs nph-ui-text-dim nph-ui-text-ellipsis">' + escHtml(row.sublabel) + '</div>'
        : '';

      // SDB badge — when this row represents an item we own. NPH.sdb owns
      // markup, styling, and click semantics; we just include its HTML.
      var rightSlot = '';
      if (row.sdbQty && row.sdbQty > 0 && NPH.sdb && typeof NPH.sdb.badgeHTML === 'function') {
        rightSlot += NPH.sdb.badgeHTML({ name: row.label, qty: row.sdbQty });
      }

      // Ellipsis ⋮ — only on item rows. Opens the same full lookup menu as
      // right-clicking the row. Faded by default, brightens on row hover.
      if (row.kind === 'item') {
        rightSlot += '<span class="nph-search-row-more" data-search-action="more"'
          + ' title="More actions (or right-click row)">⋮</span>';
      }

      return '<div class="nph-search-row nph-ui-list-row" role="option" data-row-index="' + index + '">'
        + '<div class="nph-search-row-icon">' + iconHtml + '</div>'
        + '<div class="nph-search-row-body">'
        +   '<div class="nph-ui-text-ellipsis">' + escHtml(row.label) + '</div>'
        +   sublabel
        + '</div>'
        + rightSlot
        + '</div>';
    }

    function renderResultsHTML(byKind, actionRows, hasQuery) {
      var html = '';
      var flatRows = [];

      GROUP_ORDER.forEach(function (kind) {
        var rows = kind === 'action' ? actionRows : (byKind[kind] || []);
        if (!rows || rows.length === 0) return;
        html += '<div class="nph-search-group">';
        html += '<div class="nph-ui-section-heading">' + escHtml(GROUP_LABELS[kind]) + '</div>';
        rows.forEach(function (row) {
          var idx = flatRows.length;
          flatRows.push(row);
          html += renderRow(row, idx);
        });
        html += '</div>';
      });

      if (flatRows.length === 0) {
        if (hasQuery) {
          html = '<div class="nph-ui-empty">No matches.</div>';
        } else {
          html = '<div class="nph-ui-empty">'
            + 'Start typing to search activities, items, and quick actions.'
            + '<div class="nph-ui-text-xs" style="margin-top:8px;">Try <code>draik egg</code>, <code>kadoatery</code>, or a username.</div>'
            + '</div>';
        }
      }

      return { html: html, rows: flatRows };
    }

    // ─── Search overlay ──────────────────────────────────────────────────────

    var openState = null;

    function openSearch(initialQuery) {
      injectStyles();
      if (openState) {
        openState.input.focus();
        return;
      }

      var overlay = document.createElement('div');
      overlay.className = 'nph-ui-modal-overlay nph-ui-modal-overlay-clear nph-ui-fade-in';
      overlay.innerHTML = ''
        + '<div class="nph-ui-modal nph-search-panel" role="dialog" aria-label="Search"'
        + ' style="width:min(640px,92vw);max-height:80vh;">'
        + '  <div class="nph-search-input-row">'
        + '    <span class="nph-search-icon">🔍</span>'
        + '    <input type="text" class="nph-search-input" placeholder="Search activities, items, run a search…" autocomplete="off">'
        + '    <span class="nph-ui-kbd">ESC</span>'
        + '  </div>'
        + '  <div class="nph-search-results" role="listbox"></div>'
        + '  <div class="nph-search-footer">'
        + '    <span><span class="nph-ui-kbd">↑</span><span class="nph-ui-kbd">↓</span> navigate</span>'
        + '    <span><span class="nph-ui-kbd">↵</span> open</span>'
        + '    <span><span class="nph-ui-kbd">⇧</span>+<span class="nph-ui-kbd">↵</span> floating</span>'
        + '    <span><span class="nph-ui-kbd">⌃</span>+<span class="nph-ui-kbd">↵</span> new tab</span>'
        + '  </div>'
        + '</div>';

      var panel = overlay.querySelector('.nph-search-panel');
      var input = overlay.querySelector('.nph-search-input');
      var resultsEl = overlay.querySelector('.nph-search-results');

      openState = {
        overlay: overlay,
        panel: panel,
        input: input,
        resultsEl: resultsEl,
        selectedIndex: 0,
        flatRows: [],
      };

      input.value = initialQuery || '';

      // Dismissal: click outside panel, Esc (global handler)
      overlay.addEventListener('mousedown', function (e) {
        if (e.target === overlay) closeSearch();
      });

      var inputDebounce = null;
      input.addEventListener('input', function () {
        clearTimeout(inputDebounce);
        inputDebounce = setTimeout(function () { runQuery(input.value); }, 60);
      });
      input.addEventListener('keydown', handleSearchKey);

      resultsEl.addEventListener('mousemove', function (e) {
        var row = e.target.closest('.nph-search-row');
        if (!row) return;
        var idx = parseInt(row.getAttribute('data-row-index'), 10);
        if (!isNaN(idx) && idx !== openState.selectedIndex) {
          setSelected(idx);
        }
      });
      resultsEl.addEventListener('click', function (e) {
        // Clicks on the SDB badge are caught upstream by NPH.sdb's capture-
        // phase handler and never reach this listener.

        // Ellipsis: open the full lookup menu instead of activating the row.
        var moreBtn = e.target.closest('[data-search-action="more"]');
        if (moreBtn) {
          e.preventDefault();
          e.stopPropagation();
          var mr = moreBtn.closest('.nph-search-row');
          var mi = parseInt(mr && mr.getAttribute('data-row-index'), 10);
          if (isNaN(mi)) return;
          var mrow = openState.flatRows[mi];
          if (!mrow || !NPH.lookups || typeof NPH.lookups.openItemMenu !== 'function') return;
          NPH.lookups.openItemMenu(mrow.label, moreBtn, mrow.meta, {
            position: { x: e.clientX, y: e.clientY },
          });
          return;
        }

        var row = e.target.closest('.nph-search-row');
        if (!row) return;
        var idx = parseInt(row.getAttribute('data-row-index'), 10);
        if (isNaN(idx)) return;
        activateRow(openState.flatRows[idx], e);
      });

      // Right-click on an item row → open the same full lookup menu the
      // ellipsis exposes. Suppress browser context menu only when we're on
      // an item row (everything else gets default browser behavior).
      resultsEl.addEventListener('contextmenu', function (e) {
        var row = e.target.closest('.nph-search-row');
        if (!row) return;
        var idx = parseInt(row.getAttribute('data-row-index'), 10);
        if (isNaN(idx)) return;
        var rowData = openState.flatRows[idx];
        if (!rowData || rowData.kind !== 'item') return;
        if (!NPH.lookups || typeof NPH.lookups.openItemMenu !== 'function') return;
        e.preventDefault();
        // Pop the menu at the cursor for right-click — feels natural,
        // matches what browser context menus do.
        var anchor = row.querySelector('[data-search-action="more"]') || row;
        NPH.lookups.openItemMenu(rowData.label, anchor, rowData.meta, {
          position: { x: e.clientX, y: e.clientY },
        });
      });

      document.body.appendChild(overlay);
      setTimeout(function () { input.focus(); }, 10);
      // Kick off the item-cache load now so it's ready by the time the user
      // types a query (first open: ~200–500ms in the background; subsequent
      // opens hit the in-memory array immediately).
      ensureItemCache();
      runQuery(input.value);
    }

    function closeSearch() {
      if (!openState) return;
      openState.overlay.remove();
      openState = null;
    }

    // Query-generation counter: each runQuery call increments it. Async tasks
    // (the in-memory item-cache load) check that their generation is still
    // current before mutating the open state, so fast typing doesn't render
    // stale results.
    var queryGen = 0;

    // ─── Item cache in-memory index ──────────────────────────
    // The price cache (IndexedDB 'items' store) can hold ~80k records. To
    // support substring matching without a per-keystroke IDB scan, walk the
    // store once on first search open and keep a compact in-memory array.
    // Memory: ~4–6 MB. Query: ~5ms substring scan over 80k.
    //
    // Staleness: items written to the cache mid-session (by item-annotations
    // itemdb fetches) don't appear until reload. Acceptable for a search UI.

    var itemCacheArr = null;       // Array<{n, l, p, i, r, isNC}>
    var itemCacheByName = null;    // map: lowercased name → entry (for SDB enrichment)
    var itemCachePromise = null;

    function lookupCachedByName(nameLower) {
      return (itemCacheByName && itemCacheByName[nameLower]) || null;
    }

    function ensureItemCache() {
      if (itemCacheArr) return Promise.resolve(itemCacheArr);
      if (itemCachePromise) return itemCachePromise;
      if (!NPH.db || typeof NPH.db.getAll !== 'function') return Promise.resolve(null);

      itemCachePromise = NPH.db.getAll('items').then(function (rows) {
        var arr = [];
        var byName = {};
        if (rows && rows.length) {
          for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            if (!r || !r.name) continue;
            var entry = {
              n: String(r.name).toLowerCase(),
              l: r.displayName || r.name,
              p: (r.price !== undefined ? r.price : null),
              i: r.image_id || null,
              r: (r.rarity !== undefined ? r.rarity : null),
              isNC: !!r.isNC,
            };
            arr.push(entry);
            byName[entry.n] = entry;
          }
        }
        itemCacheArr = arr;
        itemCacheByName = byName;
        itemCachePromise = null;
        // SDB rows built before the cache loaded didn't have prices — wipe
        // the static index so the next buildIndex picks up the enrichment,
        // and re-render the open search so the user sees them now.
        invalidateIndex();
        if (openState) runQuery(openState.input.value);
        return arr;
      }).catch(function (err) {
        console.warn('[NPH Search] item cache load failed:', err);
        itemCachePromise = null;
        return null;
      });
      return itemCachePromise;
    }

    // Substring scan with scoring: exact > prefix > word-boundary > substring.
    // For 80k items: ~5ms.
    function searchItemCache(query, limit) {
      if (!itemCacheArr) return [];
      var q = String(query || '').toLowerCase();
      if (!q) return [];
      var hits = [];
      for (var i = 0; i < itemCacheArr.length; i++) {
        var e = itemCacheArr[i];
        var n = e.n;
        var idx = n.indexOf(q);
        if (idx === -1) continue;
        var s;
        if (n === q) s = 1000;
        else if (idx === 0) s = 500;
        else if (n.charAt(idx - 1) === ' ') s = 200;
        else s = 100;
        hits.push({ entry: e, score: s });
      }
      hits.sort(function (a, b) { return b.score - a.score; });
      return hits.slice(0, limit).map(function (h) { return h.entry; });
    }

    function makeItemRowFromCache(e) {
      var icon = e.i ? 'https://images.neopets.com/items/' + e.i + '.gif' : null;
      var sublabel;
      if (e.p !== null && e.p !== undefined) {
        sublabel = (typeof NPH.formatNP === 'function' ? NPH.formatNP(e.p) : String(e.p) + ' NP');
      } else if (e.r === 500 || e.isNC) {
        sublabel = 'NC';
      } else {
        sublabel = 'no price cached';
      }
      return {
        id: 'cache:' + e.n,
        kind: 'item',
        label: e.l,
        sublabel: sublabel,
        icon: icon,
        haystack: e.n,
        weight: 6,
        meta: { name: e.n, displayName: e.l, price: e.p, image_id: e.i, rarity: e.r, isNC: e.isNC },
      };
    }

    function runQuery(query) {
      if (!openState) return;
      var q = String(query || '').trim();
      var cap = Math.max(3, getCfg('groupCap', 8));
      var minItemQuery = getCfg('minItemQuery', 3);
      var gen = ++queryGen;

      var byKind = {};
      var actionRows = [];

      if (q) {
        var entries = getIndex();
        // Don't surface SDB item-name matches until query is "specific enough"
        // (avoids surfacing huge match lists for one-letter queries).
        if (q.length < minItemQuery) {
          entries = entries.filter(function (e) { return e.kind !== 'item'; });
        }
        byKind = pickMatches(entries, q, cap);
        actionRows = buildActionRows(q);
      }

      var out = renderResultsHTML(byKind, actionRows, !!q);
      openState.resultsEl.innerHTML = out.html;
      openState.flatRows = out.rows;
      openState.selectedIndex = 0;
      if (out.rows.length > 0) setSelected(0);

      // Async pass: substring-search the in-memory item cache. First call
      // kicks off the IDB walk; subsequent calls hit the in-memory array.
      if (q.length >= minItemQuery) {
        ensureItemCache().then(function (arr) {
          if (gen !== queryGen || !openState) return;   // stale or search closed
          if (!arr) return;                              // cache load failed
          var hits = searchItemCache(q, cap + 5);
          if (hits.length === 0) return;

          // Dedupe against rows already shown (SDB items, registry items)
          var seenLabels = {};
          openState.flatRows.forEach(function (r) {
            if (r && r.label) seenLabels[r.label.toLowerCase()] = true;
          });

          var newItemRows = [];
          for (var i = 0; i < hits.length && newItemRows.length < cap; i++) {
            var lbl = String(hits[i].l).toLowerCase();
            if (seenLabels[lbl]) continue;
            seenLabels[lbl] = true;
            newItemRows.push(makeItemRowFromCache(hits[i]));
          }

          if (newItemRows.length === 0) return;

          // Merge with the existing Items group, re-render, preserve selection
          var prevSelectedId = openState.flatRows[openState.selectedIndex] && openState.flatRows[openState.selectedIndex].id;
          var mergedByKind = {};
          Object.keys(byKind).forEach(function (k) { mergedByKind[k] = byKind[k].slice(); });
          mergedByKind.item = (mergedByKind.item || []).concat(newItemRows);

          var out2 = renderResultsHTML(mergedByKind, actionRows, true);
          openState.resultsEl.innerHTML = out2.html;
          openState.flatRows = out2.rows;
          var newIdx = 0;
          if (prevSelectedId) {
            for (var k = 0; k < out2.rows.length; k++) {
              if (out2.rows[k].id === prevSelectedId) { newIdx = k; break; }
            }
          }
          if (out2.rows.length > 0) setSelected(newIdx);
        });
      }
    }

    function setSelected(idx) {
      if (!openState) return;
      var rows = openState.resultsEl.querySelectorAll('.nph-search-row');
      if (rows.length === 0) return;
      idx = Math.max(0, Math.min(idx, rows.length - 1));
      rows.forEach(function (r) {
        r.setAttribute('aria-selected', 'false');
        r.classList.remove('is-active');
      });
      var row = rows[idx];
      row.setAttribute('aria-selected', 'true');
      row.classList.add('is-active');
      openState.selectedIndex = idx;
      // Scroll into view
      var rEl = openState.resultsEl;
      var rTop = row.offsetTop;
      var rBot = rTop + row.offsetHeight;
      if (rTop < rEl.scrollTop) rEl.scrollTop = rTop - 4;
      else if (rBot > rEl.scrollTop + rEl.clientHeight) rEl.scrollTop = rBot - rEl.clientHeight + 4;
    }

    function handleSearchKey(e) {
      if (!openState) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelected(openState.selectedIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelected(openState.selectedIndex - 1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        var row = openState.flatRows[openState.selectedIndex];
        if (row) activateRow(row, e);
      } else if (e.key === 'Home') {
        e.preventDefault();
        setSelected(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setSelected(openState.flatRows.length - 1);
      }
    }

    // ─── Row activation ──────────────────────────────────────────────────────

    function activateRow(row, event) {
      if (!row) return;

      // Callback rows (e.g. settings entries) invoke their action instead of
      // navigating a URL. Checked first so an `action` fn always wins, and so
      // such rows never fall through to the URL-navigation branch below.
      if (typeof row.action === 'function') {
        try { row.action(event); }
        catch (e) { console.warn('[NPH Search] row action failed:', e); }
        closeSearch();
        return;
      }

      var where = NPH.lookups.resolveWhere(event, clickSettings());

      if (row.kind === 'action') {
        // Action rows always go through NPH.lookups (handles SSW/SDB specials)
        NPH.lookups.open(row.actionKey, row.query, { where: where });
        closeSearch();
        return;
      }

      if (row.kind === 'item') {
        // Action is config-driven: itemClick by default, itemShiftClick on
        // shift, itemAltClick on alt. Either modifier set to 'none' is a
        // no-op (search stays open). Ctrl+click uses the default action in
        // a new tab (where=newtab via resolveWhere).
        var actionKey;
        if (event && event.shiftKey)      actionKey = getCfg('itemShiftClick', 'ssw');
        else if (event && event.altKey)   actionKey = getCfg('itemAltClick',   'tp');
        else                              actionKey = getCfg('itemClick',      'sw');
        if (actionKey === 'none') return;
        NPH.lookups.open(actionKey, row.label, { where: where, entry: row.meta });
        closeSearch();
        return;
      }

      // Registry items (activity / shop / game): navigation rows
      if (row.url) {
        if (where === 'newtab') {
          window.open(row.url, '_blank');
        } else if (where === 'floating') {
          NPH.ui.window({
            resizable: true,
            persistPosition: true,
            minimizable: true,
            closable: true,
            id: 'nph-search-open-' + row.id,
            title: row.label,
            width: 900, height: 600,
          }).setURL(row.url);
        } else {
          window.location.href = row.url;
        }
      }
      closeSearch();
    }

    // ─── Built-in registered sources ─────────────────────────────────────────
    // Activities/shops/games + SDB stay inline in buildIndex (hot path, item
    // cache, SDB enrichment). The newer sources below register through the
    // public API — proving the extension point and keeping them out of the
    // hardcoded core.

    // Bookmarks (origin-based "Bookmarks" group). Backed by NPH.bookmarks: one
    // entry per bookmark, sublabel = folder · note. Subscribed to onChange so a
    // bookmark add/remove/edit rebuilds the index.
    function bookmarkSourceEntries() {
      if (!NPH.bookmarks) return [];
      var list;
      try {
        list = (typeof NPH.bookmarks.providerItems === 'function')
          ? NPH.bookmarks.providerItems()
          : (typeof NPH.bookmarks.list === 'function' ? NPH.bookmarks.list() : []);
      } catch (e) { return []; }
      if (!list || !list.length) return [];
      var entries = [];
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        if (!r || !r.label) continue;
        // sublabel = folder label + note (whichever exist), so searching a
        // folder name or a note surfaces the bookmark too.
        var folderTag = (r.tags && r.tags[0] && r.tags[0].tag) || '';
        var folderLabel = folderTag
          ? ((NPH.bookmarks.folderLabel && NPH.bookmarks.folderLabel(folderTag)) || folderTag)
          : '';
        var sub = [folderLabel, r.note].filter(Boolean).join(' · ');
        entries.push({
          id: 'bm:' + (r.id || r.key || r.url || r.label),
          kind: 'bookmark',
          label: r.label,
          sublabel: sub,
          url: r.url || null,
          icon: r.icon || r.img || '☆',
          // Haystack folds in folder + note so they're searchable as well.
          haystack: (r.label + ' ' + folderLabel + ' ' + (r.note || '')).toLowerCase(),
          weight: 9,
        });
      }
      return entries;
    }

    function registerBookmarkSource() {
      if (!NPH.bookmarks) return;  // bookmarks module disabled/absent — no-op
      registerSource({
        kind: 'bookmark',
        label: 'Bookmarks',
        weight: 1,
        provider: bookmarkSourceEntries,
      });
      // Rebuild when bookmarks change so add/remove/edit is reflected live.
      if (typeof NPH.bookmarks.onChange === 'function') {
        NPH.bookmarks.onChange(function () { refreshIndex(); });
      }
    }

    // Module settings. Enumerate every installed module manifest and emit one
    // entry per *real* config item (skipping `section` header markers). Selecting
    // a row opens that module's config window via TB.openModuleConfig.
    function settingSourceEntries() {
      if (!NPH.core || typeof NPH.core.getAllModuleManifests !== 'function') return [];
      var TB = NPH.themeBase;
      if (!TB || typeof TB.openModuleConfig !== 'function') return [];
      var manifests;
      try { manifests = NPH.core.getAllModuleManifests() || []; }
      catch (e) { return []; }

      var entries = [];
      for (var m = 0; m < manifests.length; m++) {
        var man = manifests[m];
        if (!man || !man.id) continue;
        var modName = man.name || man.id;
        var moduleId = man.id;
        var cfg = man.config || [];

        // Always emit a top-level entry for the module itself, so searching the
        // module name jumps straight to its config window even when it declares
        // no individual config items.
        entries.push(makeSettingEntry(moduleId, modName, modName,
          'Open ' + modName + ' settings',
          (man.description || '').toLowerCase()));

        for (var c = 0; c < cfg.length; c++) {
          var item = cfg[c];
          if (!item || item.type === 'section' || !item.label) continue;
          entries.push(makeSettingEntry(
            moduleId,
            modName + ' · ' + item.label,
            modName,
            item.description || '',
            (item.label + ' ' + (item.description || '') + ' ' + (item.key || '')).toLowerCase()
          ));
        }
      }
      return entries;
    }

    function makeSettingEntry(moduleId, label, modName, sublabel, extraHaystack) {
      return {
        id: 'setting:' + moduleId + ':' + label,
        kind: 'setting',
        label: label,
        sublabel: sublabel,
        icon: '⚙',
        // Searchable by module name + the config label/description/key.
        haystack: (label + ' ' + modName + ' ' + (sublabel || '') + ' ' + (extraHaystack || '')).toLowerCase(),
        weight: 7,
        action: function () {
          var TB = NPH.themeBase;
          if (TB && typeof TB.openModuleConfig === 'function') TB.openModuleConfig(moduleId);
        },
      };
    }

    function registerSettingSource() {
      if (!NPH.core || typeof NPH.core.getAllModuleManifests !== 'function') return;
      registerSource({
        kind: 'setting',
        label: 'Settings',
        weight: 1,
        provider: settingSourceEntries,
      });
    }

    // NeoFriends. The list lives on /neofriends.phtml; each friend row carries a
    // hidden <input name="username_N" value="user"> (the most layout-robust
    // anchor) with the display name in the row's 3rd cell. We scrape on visit and
    // upsert into a cache — the page is range-paginated, so visiting different
    // ranges accumulates the full list. Selecting a result opens the friend's
    // user lookup. Selectors verified against ref/neofriends.html.
    var NEOFRIENDS_KEY = 'nph:neofriends';

    function loadNeoFriends() {
      try {
        var obj = JSON.parse(localStorage.getItem(NEOFRIENDS_KEY) || 'null');
        return (obj && obj.users) ? obj : { users: {}, updated: 0 };
      } catch (e) { return { users: {}, updated: 0 }; }
    }

    function saveNeoFriends(data) {
      try { localStorage.setItem(NEOFRIENDS_KEY, JSON.stringify(data)); }
      catch (e) { /* quota — ignore */ }
    }

    // Upsert whatever friends are visible on the current /neofriends.phtml view.
    function scrapeNeoFriends() {
      if (!/\/neofriends\.phtml/i.test(location.pathname)) return;
      var inputs = document.querySelectorAll('input[type="hidden"][name^="username_"]');
      if (!inputs.length) return;
      var data = loadNeoFriends();
      var changed = false;
      for (var i = 0; i < inputs.length; i++) {
        var user = (inputs[i].value || '').trim();
        if (!user) continue;
        var name = '';
        var row = inputs[i].closest('tr');
        if (row) {
          // Row cells: [VIP, NeoFriend(username), Name, Action, Age, Gender, Status, Del]
          var tds = row.querySelectorAll('td');
          if (tds.length >= 3) name = (tds[2].textContent || '').trim();
        }
        var key = user.toLowerCase();
        var prev = data.users[key];
        if (!prev || prev.user !== user || prev.name !== name) {
          data.users[key] = { user: user, name: name };
          changed = true;
        }
      }
      if (changed) {
        data.updated = Date.now();
        saveNeoFriends(data);
        if (NPH.search && typeof NPH.search.refresh === 'function') NPH.search.refresh();
      }
    }

    function neoFriendSourceEntries() {
      var data = loadNeoFriends();
      var keys = Object.keys(data.users || {});
      var out = [];
      for (var i = 0; i < keys.length; i++) {
        var f = data.users[keys[i]];
        if (!f || !f.user) continue;
        out.push({
          id: 'neofriend:' + f.user,
          kind: 'neofriend',
          label: f.user,
          sublabel: f.name || '',
          icon: '👤',
          haystack: (f.user + ' ' + (f.name || '')).toLowerCase(),
          weight: 8,
          url: '/userlookup.phtml?user=' + encodeURIComponent(f.user),
        });
      }
      return out;
    }

    function registerNeoFriendsSource() {
      registerSource({
        kind: 'neofriend',
        label: 'NeoFriends',
        weight: 1,
        provider: neoFriendSourceEntries,
      });
    }

    // ─── Public API: NPH.search.* ────────────────────────────────────────────

    function refreshIndex() {
      invalidateIndex();
      // Pre-warm so the next open is instant; also re-render any live palette.
      cachedEntries = buildIndex();
      cachedAt = Date.now();
      if (openState) runQuery(openState.input.value);
    }

    NPH.search = NPH.search || {};
    // open(query?) — the public launcher (plan 07's brand logo calls this).
    NPH.search.open = function (query) { openSearch(query || ''); };
    NPH.search.close = function () { closeSearch(); };
    // registerSource(def) — add a candidate source; returns an unregister fn.
    NPH.search.registerSource = registerSource;
    // refresh() — rebuild the index (bookmark change, external data update, …).
    NPH.search.refresh = refreshIndex;

    // ─── Init ────────────────────────────────────────────────────────────────

    injectStyles();
    initHotkey();
    // No bar-button injection: the ✦ NPH brand logo (plan 07, theme-bar) is the
    // launcher and calls NPH.search.open(); the hotkey is the fallback opener.
    registerBookmarkSource();
    registerSettingSource();
    registerNeoFriendsSource();
    scrapeNeoFriends();  // refresh the friends cache when on /neofriends.phtml
  })(window.NPH);
})();
