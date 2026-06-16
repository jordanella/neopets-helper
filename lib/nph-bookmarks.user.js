// ==UserScript==
// @name         Neopets Helper — Bookmarks
// @namespace    neopets-helper
// @version      1.0.0
// @description  User-curated page bookmarks for NPH. A facade over the unified item model: bookmarks are category:'bookmark', origin:'user' items stored compactly and fed to the bar/search through the shared item-provider interface.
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

  var NPH = window.NPH;
  if (!NPH) { console.warn('[NPH Bookmarks] Shared library not loaded'); return; }

  // ─── Constants ─────────────────────────────────────────────────────────────

  var STORE_KEY = 'nph:bookmarks';       // compact array of bookmark records
  var LAST_FOLDER_KEY = 'nph:bookmarks:lastFolder'; // last-used folder for the capture form
  var DEFAULT_FOLDER = 'bookmarks';      // section tag used when no folder given
  var UNCATEGORIZED = '__uncategorized__'; // explicit "no folder" → tagless (renders directly on the bar)
  var DEFAULT_ICON = '☆';           // ☆ generic bookmark glyph fallback
  var NEW_FOLDER_SENTINEL = '__nph_new_folder__'; // <select> value for the "new folder…" option

  // Query params that are pure tracking noise — stripped during normalization.
  // Conservative list: only obvious analytics/referral keys, nothing functional.
  var TRACKING_PARAMS = [
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
    'fbclid', 'gclid', 'mc_cid', 'mc_eid', 'ref', 'ref_src',
  ];

  // ─── State ─────────────────────────────────────────────────────────────────

  var _changeListeners = [];

  // ─── Storage ───────────────────────────────────────────────────────────────

  function loadAll() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function saveAll(arr) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(arr)); }
    catch (e) { NPH.logError && NPH.logError('bookmarks.saveAll', e); }
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────

  function genId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return 'bm:' + window.crypto.randomUUID();
    }
    genId._n = (genId._n || 0) + 1;
    return 'bm:' + Date.now().toString(36) + '-' + genId._n.toString(36);
  }

  // Normalize a URL for dedupe/lookup. Rules:
  //   - resolve relative URLs against the current page
  //   - lowercase host, drop default ports
  //   - strip trailing slashes from the path (but keep a bare "/")
  //   - drop the fragment (#...)
  //   - drop obvious tracking query params; keep everything else (functional
  //     params like ?obj_id= or ?type= are meaningful on Neopets)
  //   - sort remaining query params for stable comparison
  // Returns a string; if parsing fails, falls back to the trimmed raw input.
  function normalizeUrl(url) {
    if (!url) return '';
    var raw = String(url).trim();
    var u;
    try { u = new URL(raw, window.location.href); }
    catch (e) { return raw.replace(/\/+$/, ''); }

    u.hash = '';

    if (u.searchParams && u.searchParams.toString()) {
      for (var i = 0; i < TRACKING_PARAMS.length; i++) u.searchParams.delete(TRACKING_PARAMS[i]);
      u.searchParams.sort();
    }

    var path = u.pathname.replace(/\/+$/, '');
    if (path === '') path = '/';

    var qs = u.searchParams.toString();
    return u.protocol + '//' + u.host + path + (qs ? '?' + qs : '');
  }

  function currentUrl() {
    // Prefer a path-relative form so bookmarks survive www/non-www and are
    // portable; normalizeUrl resolves it to an absolute normalized string.
    return window.location.href;
  }

  function emitChange(reason) {
    for (var i = 0; i < _changeListeners.length; i++) {
      try { _changeListeners[i](reason); } catch (e) { /* listener error */ }
    }
    // Let the bar + search refresh through the shared channels.
    try { window.dispatchEvent(new CustomEvent('nph:bookmarks-changed', { detail: { reason: reason } })); } catch (e) { /* */ }
    try { window.dispatchEvent(new Event('nph:update')); } catch (e) { /* */ }
  }

  // Last-used capture folder — persisted so the form defaults to wherever the
  // user last filed a bookmark (falls back to DEFAULT_FOLDER).
  function getLastFolder() {
    try { return localStorage.getItem(LAST_FOLDER_KEY) || DEFAULT_FOLDER; }
    catch (e) { return DEFAULT_FOLDER; }
  }
  function setLastFolder(folder) {
    try { if (folder) localStorage.setItem(LAST_FOLDER_KEY, folder); } catch (e) { /* */ }
  }

  // Title-Case a path segment for the name-default fallback.
  function titleCase(s) {
    return String(s || '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
      .replace(/\b\w/g, function (c) { return c.toUpperCase(); });
  }

  // Slugify a free-text folder name into a url-safe tag id:
  // lowercase, spaces→'-', strip anything that isn't [a-z0-9-], collapse dashes.
  function slugifyFolder(name) {
    return String(name || '').trim().toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-]/g, '')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  // Read the section/tag registry as a plain map ({} on failure or absence).
  function getCategories() {
    try {
      if (NPH.activities && typeof NPH.activities.getCategories === 'function') {
        return NPH.activities.getCategories() || {};
      }
    } catch (e) { /* */ }
    return {};
  }

  // Resolve a folder/tag id to a human label: registry label first, else a
  // humanized fallback (dashes/underscores → spaces, Title-Cased). Never returns
  // a raw lowercase id.
  function folderLabel(id) {
    if (!id) return '';
    var cats = getCategories();
    if (cats[id] && cats[id].label) return cats[id].label;
    return titleCase(id);
  }

  // Resolve a free-text folder entry (from the panel's add/edit prompts) to a
  // tag id. If it matches an existing section's id or label (case-insensitive),
  // reuse that id; otherwise slugify it, register a real section so it gets a
  // proper label + persistence, and return the slug. Empty → '' (caller decides).
  function resolveManualFolder(text) {
    var typed = String(text || '').trim();
    if (!typed) return '';
    var cats = getCategories();
    // Exact id match.
    if (cats[typed]) return typed;
    // Case-insensitive id or label match.
    var lower = typed.toLowerCase();
    var ids = Object.keys(cats);
    for (var i = 0; i < ids.length; i++) {
      var def = cats[ids[i]] || {};
      if (ids[i].toLowerCase() === lower || (def.label && def.label.toLowerCase() === lower)) return ids[i];
    }
    var slug = slugifyFolder(typed);
    if (!slug) return DEFAULT_FOLDER;
    if (cats[slug]) return slug; // slug collides with an existing tag — reuse it.
    try {
      if (NPH.activities && typeof NPH.activities.registerTag === 'function') {
        NPH.activities.registerTag(slug, { label: typed, order: 200, showInMenu: true });
      }
    } catch (e) { /* registry optional */ }
    return slug;
  }

  // Resolve a sensible default NAME for the current page. Page titles are
  // unusable on Neopets (do NOT use document.title), so:
  //   1. match the normalized URL against the activities registry → its label
  //   2. else derive a readable name from the URL path
  //   3. else '' (blank — caller leaves the field empty)
  function defaultName(url) {
    var norm = normalizeUrl(url);

    // 1. Activities registry match (clean labels like "Safety Deposit").
    try {
      if (NPH.activities && typeof NPH.activities.getAllItems === 'function') {
        var items = NPH.activities.getAllItems() || [];
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          if (it && it.url && normalizeUrl(it.url) === norm && it.label) return it.label;
        }
      }
    } catch (e) { /* fall through to path derivation */ }

    // 2. Derive from the URL path: last meaningful segment, sans .phtml.
    try {
      var u = new URL(norm, window.location.href);
      var segs = u.pathname.split('/').filter(Boolean);
      for (var s = segs.length - 1; s >= 0; s--) {
        var seg = segs[s].replace(/\.phtml$/i, '').replace(/\.[a-z0-9]+$/i, '');
        if (seg) return titleCase(seg);
      }
    } catch (e2) { /* fall through */ }

    // 3. Blank.
    return '';
  }

  // ─── Record Shape ──────────────────────────────────────────────────────────
  // A bookmark conforms to the unified item shape consumed by
  // NPH.activities.buildMenuSections / search. `key` mirrors `id` because the
  // activities renderer keys items by `key`; we keep `id` too for the public
  // API and namespaced-ID ordering space.

  function makeRecord(opts) {
    // An explicit UNCATEGORIZED folder → no section tag (renders directly on the
    // bar). A missing folder still defaults to DEFAULT_FOLDER (quick-add path).
    var uncategorized = opts.folder === UNCATEGORIZED;
    var folder = uncategorized ? null : (opts.folder || DEFAULT_FOLDER);
    var id = genId();
    return {
      id: id,
      key: id,                       // renderer keys by `key`
      origin: 'user',
      category: 'bookmark',
      tags: folder ? [{ tag: folder, order: opts.order != null ? opts.order : nextOrderInFolder(folder) }] : [],
      url: opts.url || '',
      label: opts.label || opts.url || 'Bookmark',
      icon: opts.icon || null,       // null → renderer falls back to a glyph
      img: opts.icon || null,        // mirror to `img` for the activities renderer
      note: opts.note || '',
      // Optional status source: a quick link can mirror an existing/external
      // detector key (cooldown/done). null → navigation-only (no tracking).
      trackKey: opts.trackKey || null,
      // Mark the tracked key (trackKey, else this record's key) done on click.
      markOnClick: opts.markOnClick || false,
      addedTs: Date.now(),
      showInMenu: true,
      showInActivities: true,
    };
  }

  // Next order value to append a new bookmark to the end of its folder.
  function nextOrderInFolder(folder) {
    var max = 0;
    var all = loadAll();
    for (var i = 0; i < all.length; i++) {
      var tags = all[i].tags || [];
      for (var t = 0; t < tags.length; t++) {
        if (tags[t].tag === folder && (tags[t].order || 0) > max) max = tags[t].order || 0;
      }
    }
    return max + 10;
  }

  // ─── Provider Records ──────────────────────────────────────────────────────
  // The provider yields records pre-ordered by tag order then addedTs so the
  // MVP ordering (per-record tags[].order) renders correctly even before plan
  // 07's sectionOverrides write path exists. The activities renderer's read
  // side prefers sectionOverrides[sectionId].order when present and falls back
  // to our per-record order otherwise, so this stays forward-compatible.

  function providerItems() {
    var all = loadAll();
    // Stable sort: primary tag order, then addedTs. We clone so the renderer's
    // in-place mutations (e.g. _tagOrder) never touch our stored array.
    return all.slice().sort(function (a, b) {
      var ao = (a.tags && a.tags[0] && a.tags[0].order) || 999;
      var bo = (b.tags && b.tags[0] && b.tags[0].order) || 999;
      if (ao !== bo) return ao - bo;
      return (a.addedTs || 0) - (b.addedTs || 0);
    }).map(function (r) {
      return {
        id: r.id,
        key: r.key || r.id,
        label: r.label,
        url: r.url,
        img: r.icon || r.img || null,
        icon: r.icon || null,
        trackKey: r.trackKey || null,
        markOnClick: r.markOnClick || false,
        note: r.note || '',
        origin: 'user',
        category: 'bookmark',
        tags: (r.tags || []).map(function (t) { return { tag: t.tag, order: t.order || 999 }; }),
        order: (r.tags && r.tags[0] && r.tags[0].order) || 999,
        addedTs: r.addedTs || 0,
        showInMenu: r.showInMenu !== false,
        showInActivities: r.showInActivities !== false,
      };
    });
  }

  // ─── Public API: NPH.bookmarks.* ───────────────────────────────────────────

  var bookmarks = {

    // add({ url, label, icon, folder, note }) → id (existing id if dupe).
    add: function (opts) {
      opts = opts || {};
      var url = opts.url || currentUrl();
      var norm = normalizeUrl(url);
      var all = loadAll();
      // Dedupe by normalized URL — return the existing id rather than duplicate.
      for (var i = 0; i < all.length; i++) {
        if (normalizeUrl(all[i].url) === norm) return all[i].id;
      }
      var rec = makeRecord({
        url: url,
        label: opts.label,
        icon: opts.icon,
        folder: opts.folder,
        note: opts.note,
        order: opts.order,
        trackKey: opts.trackKey,
        markOnClick: opts.markOnClick,
      });
      all.push(rec);
      saveAll(all);
      emitChange('add');
      return rec.id;
    },

    remove: function (id) {
      var all = loadAll();
      var idx = -1;
      for (var i = 0; i < all.length; i++) { if (all[i].id === id) { idx = i; break; } }
      if (idx === -1) return false;
      all.splice(idx, 1);
      saveAll(all);
      emitChange('remove');
      return true;
    },

    // Remove whichever bookmark matches the given (or current) URL.
    removeByUrl: function (url) {
      var norm = normalizeUrl(url || currentUrl());
      var all = loadAll();
      for (var i = 0; i < all.length; i++) {
        if (normalizeUrl(all[i].url) === norm) return bookmarks.remove(all[i].id);
      }
      return false;
    },

    // update(id, partial) — partial may set label/icon/note/url/folder/order.
    update: function (id, partial) {
      partial = partial || {};
      var all = loadAll();
      var rec = null;
      for (var i = 0; i < all.length; i++) { if (all[i].id === id) { rec = all[i]; break; } }
      if (!rec) return false;

      if (partial.label !== undefined) rec.label = partial.label;
      if (partial.icon !== undefined) { rec.icon = partial.icon || null; rec.img = rec.icon; }
      if (partial.note !== undefined) rec.note = partial.note || '';
      if (partial.trackKey !== undefined) rec.trackKey = partial.trackKey || null;
      if (partial.markOnClick !== undefined) rec.markOnClick = !!partial.markOnClick;
      if (partial.url !== undefined) rec.url = partial.url;

      // Folder move: replace the primary tag, preserving (or appending) order.
      // UNCATEGORIZED clears the tag entirely (quick link → directly on the bar).
      if (partial.folder === UNCATEGORIZED) {
        rec.tags = [];
      } else if (partial.folder !== undefined && partial.folder) {
        var order = partial.order != null
          ? partial.order
          : (rec.tags && rec.tags[0] && rec.tags[0].order) || nextOrderInFolder(partial.folder);
        rec.tags = [{ tag: partial.folder, order: order }];
      } else if (partial.order != null && rec.tags && rec.tags[0]) {
        rec.tags[0].order = partial.order;
      }

      saveAll(all);
      emitChange('update');
      return true;
    },

    // list({ folder }) — ordered records; folder filters by primary section tag.
    list: function (filter) {
      filter = filter || {};
      var items = providerItems();
      if (filter.folder) {
        items = items.filter(function (r) {
          return (r.tags || []).some(function (t) { return t.tag === filter.folder; });
        });
      }
      return items;
    },

    // has(url) — is the given (or current) page bookmarked?
    has: function (url) {
      var norm = normalizeUrl(url || currentUrl());
      var all = loadAll();
      for (var i = 0; i < all.length; i++) {
        if (normalizeUrl(all[i].url) === norm) return true;
      }
      return false;
    },

    // getByUrl(url) — the matching record (or null).
    getByUrl: function (url) {
      var norm = normalizeUrl(url || currentUrl());
      var all = loadAll();
      for (var i = 0; i < all.length; i++) {
        if (normalizeUrl(all[i].url) === norm) return all[i];
      }
      return null;
    },

    // folders() — distinct section tags in use, in first-seen order.
    folders: function () {
      var seen = {};
      var out = [];
      var all = loadAll();
      for (var i = 0; i < all.length; i++) {
        var tags = all[i].tags || [];
        for (var t = 0; t < tags.length; t++) {
          if (!seen[tags[t].tag]) { seen[tags[t].tag] = true; out.push(tags[t].tag); }
        }
      }
      if (out.indexOf(DEFAULT_FOLDER) === -1) out.unshift(DEFAULT_FOLDER);
      return out;
    },

    // reorder(folder, orderedIds) — MVP per-record ordering: rewrite each
    // bookmark's primary tag order to its index in the given id list. (The
    // cross-store sectionOverrides write path is plan 07 — not done here.)
    reorder: function (folder, orderedIds) {
      if (!orderedIds || !orderedIds.length) return false;
      var all = loadAll();
      var touched = false;
      for (var i = 0; i < orderedIds.length; i++) {
        for (var j = 0; j < all.length; j++) {
          if (all[j].id !== orderedIds[i]) continue;
          var tags = all[j].tags || [];
          var primary = tags[0];
          if (folder) {
            // Ensure the record carries the target folder as its primary tag.
            primary = null;
            for (var t = 0; t < tags.length; t++) { if (tags[t].tag === folder) { primary = tags[t]; break; } }
            if (!primary) { primary = { tag: folder, order: 0 }; all[j].tags = [primary]; }
          }
          if (primary) { primary.order = (i + 1) * 10; touched = true; }
        }
      }
      if (touched) { saveAll(all); emitChange('reorder'); }
      return touched;
    },

    // onChange(fn) → unsubscribe.
    onChange: function (fn) {
      if (typeof fn !== 'function') return function () {};
      _changeListeners.push(fn);
      return function () {
        var idx = _changeListeners.indexOf(fn);
        if (idx !== -1) _changeListeners.splice(idx, 1);
      };
    },

    // Exposed so plans 07/08 (and the management panel below) can consume the
    // same shaped records that flow into the registry provider.
    providerItems: providerItems,
    normalizeUrl: normalizeUrl,
    DEFAULT_FOLDER: DEFAULT_FOLDER,
    // Sentinel folder value meaning "no section" — pass as `folder` to add()/
    // update() to make a quick link tagless (renders directly on the bar).
    UNCATEGORIZED: UNCATEGORIZED,
    // Name-default resolver (activities label → URL-derived → blank). Exposed so
    // the capture form and any future surface share one source of truth.
    defaultName: defaultName,
    // Resolve a folder/section id to its human label (registry label → humanized
    // fallback). Exposed so search results show "Dailies", not the raw slug.
    folderLabel: folderLabel,
    // Resolve a free-text folder entry to a tag id, registering a real nav
    // section (with a proper label + order) when the name is new. Exposed so the
    // Navigation tab's in-tab add/edit files bookmarks into properly-labelled
    // sections — same contract as the capture form.
    resolveManualFolder: resolveManualFolder,
  };

  NPH.bookmarks = bookmarks;

  // ─── Provider Registration ─────────────────────────────────────────────────
  // Feed bookmark items into the unified renderer via the activities hook so
  // they flow through buildMenuSections (bar — plan 07) and search (plan 08)
  // on the SAME path as built-in items. We do not render the bar ourselves.

  if (NPH.activities && typeof NPH.activities.registerItemProvider === 'function') {
    NPH.activities.registerItemProvider(function () { return providerItems(); });
    // Register the 'bookmarks' folder as a nav section so it appears in the
    // browse/flyout surfaces with a friendly label (placed after games).
    if (typeof NPH.activities.registerTag === 'function') {
      NPH.activities.registerTag(DEFAULT_FOLDER, { label: 'Bookmarks', order: 150 });
    }
  } else {
    console.warn('[NPH Bookmarks] NPH.activities.registerItemProvider unavailable — bookmarks will not appear in bar/search');
  }

  // ─── Management Panel ──────────────────────────────────────────────────────

  var _panel = null;

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function iconHtml(rec) {
    if (rec.icon && /^https?:\/\//.test(rec.icon)) {
      return '<img src="' + escHtml(rec.icon) + '" alt="" style="width:16px;height:16px;object-fit:contain;">';
    }
    return '<span class="nph-ui-text-dim">' + escHtml(rec.icon || DEFAULT_ICON) + '</span>';
  }

  function renderPanelBody() {
    var folders = bookmarks.folders();
    var html = '<div class="nph-ui-themed nph-ui-pad nph-ui-stack">';

    // Add-manual row.
    html += '<div class="nph-ui-card" style="padding:10px;">'
      + '<div class="nph-ui-text-bold" style="margin-bottom:6px;">Add bookmark</div>'
      + '<div class="nph-ui-stack-sm">'
      + '<input class="nph-ui-input" data-bm="add-label" placeholder="Label" value="' + escHtml(document.title || '') + '">'
      + '<input class="nph-ui-input" data-bm="add-url" placeholder="URL" value="' + escHtml(currentUrl()) + '">'
      + '<input class="nph-ui-input" data-bm="add-folder" placeholder="Folder (default: bookmarks)">'
      + '<div class="nph-ui-row">'
      + '<button class="nph-ui-btn nph-ui-btn-primary" data-bm="add-go">Add</button>'
      + '</div></div></div>';

    // Live filter — narrows the rendered folder/row list IN PLACE (no re-render),
    // so typing here never moves the caret. Matched in bindPanel against each
    // row's pre-computed data-bm-haystack (label + url + note + folder label).
    html += '<input class="nph-ui-input" data-bm="filter" placeholder="Filter bookmarks…">';

    if (folders.length === 0 || bookmarks.list().length === 0) {
      html += '<div class="nph-ui-empty">No bookmarks yet. Use “Bookmark this page” (Alt+D) or add one above.</div>';
    }

    for (var f = 0; f < folders.length; f++) {
      var folder = folders[f];
      var rows = bookmarks.list({ folder: folder });
      if (rows.length === 0 && folder !== DEFAULT_FOLDER) continue;
      html += '<div class="nph-ui-stack-sm" data-bm-folder="' + escHtml(folder) + '">';
      html += '<div class="nph-ui-section-heading">' + escHtml(folderLabel(folder)) + ' <span class="nph-ui-text-dim">(' + rows.length + ')</span></div>';
      html += '<ul class="nph-reorder-list">';
      var folderLbl = folderLabel(folder);
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        // Pre-compute the searchable haystack (lowercased once) so the filter
        // handler does a single indexOf per row instead of re-stringing on every
        // keystroke. Covers label, url, note, and the folder's human label.
        var haystack = (String(r.label || '') + ' ' + String(r.url || '') + ' '
          + String(r.note || '') + ' ' + folderLbl).toLowerCase();
        html += '<li class="nph-reorder-item" data-bm-id="' + escHtml(r.id) + '"'
          + ' data-bm-haystack="' + escHtml(haystack) + '">'
          + '<span class="nph-reorder-grip">≡</span>'
          + '<span style="flex-shrink:0;">' + iconHtml(r) + '</span>'
          + '<span class="nph-reorder-label" title="' + escHtml(r.url) + '">' + escHtml(r.label)
          + (r.note ? ' <span class="nph-ui-text-dim nph-ui-text-xs">— ' + escHtml(r.note) + '</span>' : '')
          + '</span>'
          + '<button class="nph-ui-btn nph-ui-btn-bare nph-ui-btn-icon" data-bm-act="edit" title="Edit">✎</button>'
          + '<button class="nph-ui-btn nph-ui-btn-bare nph-ui-btn-icon" data-bm-act="del" title="Delete">✕</button>'
          + '</li>';
      }
      html += '</ul></div>';
    }

    html += '</div>';
    return html;
  }

  function bindPanel(bodyEl) {
    if (!bodyEl) return;

    // Add-manual.
    var addBtn = bodyEl.querySelector('[data-bm="add-go"]');
    if (addBtn) addBtn.addEventListener('click', function () {
      var label = (bodyEl.querySelector('[data-bm="add-label"]') || {}).value || '';
      var url = (bodyEl.querySelector('[data-bm="add-url"]') || {}).value || '';
      var folder = (bodyEl.querySelector('[data-bm="add-folder"]') || {}).value || '';
      if (!url.trim()) { NPH.ui && NPH.ui.showToast && NPH.ui.showToast('URL required', { type: 'error' }); return; }
      bookmarks.add({ url: url.trim(), label: label.trim(), folder: resolveManualFolder(folder.trim()) || undefined });
      refreshPanel();
    });

    // Live filter — narrows the ALREADY-RENDERED rows in place. We toggle each
    // row's display via its pre-computed data-bm-haystack and hide any folder
    // group left with no visible rows, WITHOUT re-rendering the list or the
    // input — so the caret never jumps. Debounced one frame to coalesce bursts.
    var filterInput = bodyEl.querySelector('[data-bm="filter"]');
    if (filterInput) {
      var _filterRaf = null;
      var applyFilter = function () {
        _filterRaf = null;
        var q = (filterInput.value || '').trim().toLowerCase();
        bodyEl.querySelectorAll('[data-bm-folder]').forEach(function (group) {
          var visibleCount = 0;
          group.querySelectorAll('.nph-reorder-item').forEach(function (row) {
            var match = !q || (row.getAttribute('data-bm-haystack') || '').indexOf(q) !== -1;
            row.style.display = match ? '' : 'none';
            if (match) visibleCount++;
          });
          // Hide a folder heading + list once all its rows are filtered out.
          group.style.display = visibleCount > 0 ? '' : 'none';
        });
      };
      filterInput.addEventListener('input', function () {
        if (_filterRaf != null) return;
        _filterRaf = (window.requestAnimationFrame || window.setTimeout)(applyFilter, 16);
      });
    }

    // Edit / delete (event-delegated).
    bodyEl.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-bm-act]');
      if (!btn) return;
      var li = btn.closest('[data-bm-id]');
      if (!li) return;
      var id = li.getAttribute('data-bm-id');
      var act = btn.getAttribute('data-bm-act');

      if (act === 'del') {
        bookmarks.remove(id);
        refreshPanel();
      } else if (act === 'edit') {
        openEdit(id);
      }
    });

    // Drag-reorder within each folder list (per-record order, MVP).
    if (NPH.ui && typeof NPH.ui.sortable === 'function') {
      bodyEl.querySelectorAll('.nph-reorder-list').forEach(function (list) {
        var folderWrap = list.closest('[data-bm-folder]');
        var folder = folderWrap ? folderWrap.getAttribute('data-bm-folder') : null;
        NPH.ui.sortable(list, {
          items: '.nph-reorder-item',
          onReorder: function (_el, items) {
            var ids = items.map(function (it) { return it.getAttribute('data-bm-id'); }).filter(Boolean);
            bookmarks.reorder(folder, ids);
          },
        });
      });
    }
  }

  // Inline edit: swap the row's label into editable inputs.
  function openEdit(id) {
    var rec = null;
    var all = loadAll();
    for (var i = 0; i < all.length; i++) { if (all[i].id === id) { rec = all[i]; break; } }
    if (!rec) return;

    var label = window.prompt('Label', rec.label);
    if (label === null) return;
    var curFolderId = (rec.tags && rec.tags[0] && rec.tags[0].tag) || DEFAULT_FOLDER;
    // Prompt with the human label; resolve the typed value back to a tag id
    // (matching an existing section by id/label, else slugify + register).
    var folder = window.prompt('Folder', folderLabel(curFolderId));
    if (folder === null) return;
    var note = window.prompt('Note', rec.note || '');
    if (note === null) return;

    var folderId = resolveManualFolder(folder.trim()) || curFolderId;
    bookmarks.update(id, { label: label.trim(), folder: folderId, note: note });
    refreshPanel();
  }

  function refreshPanel() {
    if (!_panel || !document.body.contains(_panel.el)) return;
    _panel.setContent(renderPanelBody());
    bindPanel(_panel.bodyEl);
  }

  function openPanel() {
    if (_panel && document.body.contains(_panel.el)) {
      _panel.bringToFront();
      refreshPanel();
      return;
    }
    _panel = NPH.ui.window({
      id: 'nph-bookmarks',
      title: 'Bookmarks',
      width: 380,
      height: 480,
      resizable: true,
      persistPosition: true,
      minimizable: true,
      closable: true,
    });
    _panel.setContent(renderPanelBody());
    bindPanel(_panel.bodyEl);
  }

  bookmarks.openPanel = openPanel;

  // ─── "Bookmark this page" Affordance ───────────────────────────────────────
  // The bar action (#nph-bar [data-bar-action="bookmark-page"]) and the alt+d
  // hotkey both call captureCurrent(): an unbookmarked page opens the capture
  // FORM popover (anchored above the bar); a bookmarked page is removed
  // immediately with an Undo toast. All host APIs are guarded.

  var _captureMenu = null;  // open capture-form popover handle (NPH.ui.menu), if any

  // Locate the bookmark-page bar action element to anchor the popover to.
  function barActionEl() {
    return document.querySelector('#nph-bar [data-bar-action="bookmark-page"]');
  }

  // Success toast routed through NPH.notify when available (so it lands in the
  // events log too), falling back to the lightweight ui toast.
  function notifySaved(name) {
    if (typeof NPH.notify === 'function') {
      NPH.notify('Bookmarked: ' + name, { source: 'bookmarks', type: 'success' });
    } else if (NPH.ui && NPH.ui.showToast) {
      NPH.ui.showToast('Bookmarked: ' + name, { type: 'success' });
    }
  }

  // Unified entry point — same behavior for the bar click AND the hotkey.
  function captureCurrent() {
    if (bookmarks.has(currentUrl())) {
      removeCurrentWithUndo();
    } else {
      openCaptureForm();
    }
  }

  // ── Remove + Undo ──
  // Snapshot the exact prior record before removing, then surface an Undo
  // affordance that re-adds it verbatim (same label/folder/note).
  function removeCurrentWithUndo() {
    var prior = bookmarks.getByUrl(currentUrl());
    if (!prior) return;
    // Clone the record so a later re-add isn't affected by any mutation.
    var snapshot = {
      url: prior.url,
      label: prior.label,
      icon: prior.icon || null,
      note: prior.note || '',
      folder: (prior.tags && prior.tags[0] && prior.tags[0].tag) || DEFAULT_FOLDER,
      order: (prior.tags && prior.tags[0] && prior.tags[0].order),
    };

    bookmarks.removeByUrl(currentUrl());

    function undo() {
      // Re-add only if it's still gone (avoid duplicating a re-bookmarked page).
      if (!bookmarks.has(snapshot.url)) {
        bookmarks.add(snapshot);
      }
    }

    // Prefer a toast with a clickable Undo action (renderer toast returns the
    // element so we can bind the handler). Log a silent record via NPH.notify
    // so the event still appears in the events feed without double-toasting.
    var toast = null;
    if (NPH.renderer && typeof NPH.renderer.showToast === 'function') {
      toast = NPH.renderer.showToast(
        '<div class="nph-toast-body" style="text-align:left;">Bookmark removed '
        + '<span class="nph-bm-undo" style="cursor:pointer;text-decoration:underline;margin-left:6px;font-weight:bold;">Undo</span>'
        + '</div>',
        { duration: 8000, accent: true }
      );
      if (toast) {
        var undoEl = toast.querySelector('.nph-bm-undo');
        if (undoEl) undoEl.addEventListener('click', function (e) {
          e.stopPropagation();
          undo();
          if (NPH.renderer && NPH.renderer.dismissToast) NPH.renderer.dismissToast(toast);
        });
      }
      if (typeof NPH.notify === 'function') {
        NPH.notify('Bookmark removed', { source: 'bookmarks', type: 'info', silent: true });
      }
    } else if (typeof NPH.notify === 'function') {
      NPH.notify('Bookmark removed', { source: 'bookmarks', type: 'info' });
    } else if (NPH.ui && NPH.ui.showToast) {
      NPH.ui.showToast('Bookmark removed', { type: 'info' });
    }
  }

  // ── Capture form popover ──
  // Anchored above the bar action (dropup style) via NPH.ui.menu's custom
  // `content`; if the anchor or menu factory is missing we fall back to a small
  // sensibly-positioned floating window. Cancel / Esc / click-away save NOTHING
  // (NPH.ui.menu owns outside-click + Escape dismissal; we save only on submit).
  function openCaptureForm() {
    // Prefer the unified "New quick link" editor from the Explore panel — same
    // form used for adding activities/shops/games/bookmarks. For a bookmark it
    // prefills URL=current page, Name=document.title, and defaults to the
    // Bookmarks folder. Fall back to the legacy capture popover only if the
    // activities-panel integration isn't present.
    if (NPH.activities && typeof NPH.activities.openItemEditor === 'function') {
      NPH.activities.openItemEditor(null, {
        category: 'bookmark',
        rerender: function () {
          if (NPH.activities.requestRenderMenu) NPH.activities.requestRenderMenu();
        },
      });
      return;
    }

    if (_captureMenu && _captureMenu.isOpen && _captureMenu.isOpen()) { _captureMenu.close(); return; }

    var url = currentUrl();
    var form = buildCaptureForm(url, function done() {
      if (_captureMenu && _captureMenu.close) _captureMenu.close();
      else if (_captureWin && _captureWin.close) _captureWin.close();
    });

    var anchor = barActionEl();
    if (anchor && NPH.ui && typeof NPH.ui.menu === 'function') {
      _captureMenu = NPH.ui.menu({
        anchor: anchor,
        position: 'above',
        flush: true,
        className: 'nph-bm-capture',
        content: form.el,
        onClose: function () { _captureMenu = null; },
      });
      form.focus();
    } else {
      openCaptureWindow(form);
    }
  }

  // Fallback: a small floating window when the bar anchor isn't present.
  var _captureWin = null;
  function openCaptureWindow(form) {
    if (!NPH.ui || typeof NPH.ui.window !== 'function') return;
    if (_captureWin && document.body.contains(_captureWin.el)) _captureWin.close();
    _captureWin = NPH.ui.window({
      id: 'nph-bookmark-capture',
      title: 'Bookmark this page',
      width: 320,
      height: 280,
      resizable: false,
      closable: true,
    });
    _captureWin.bodyEl.appendChild(form.el);
    form.focus();
  }

  // Build the capture form as a detached element. Returns { el, focus }.
  // onDone() is invoked after a successful save to close the host popover.
  function buildCaptureForm(url, onDone) {
    var wrap = document.createElement('div');
    // text-align:left reset (Neopets BODY{text-align:center} bleeds in) + themed
    // padding/stack. min-width via inline since Neopets strips it from <style>.
    wrap.className = 'nph-ui-themed nph-ui-stack-sm';
    wrap.style.cssText = 'text-align:left; padding:10px; min-width:240px;';

    var lastFolder = getLastFolder();

    // Build the picker from ALL registered nav sections (so a bookmark can be
    // filed into any existing activity folder — Dailies, Shops, etc.), listed by
    // LABEL and sorted by registry order. Sections with showInMenu === false are
    // hidden. We always inject `bookmarks` and the last-used folder so they're
    // selectable even before they're in the registry.
    var cats = getCategories();
    var optList = [];           // [{ id, label, order }]
    var seenIds = {};
    Object.keys(cats).forEach(function (id) {
      var def = cats[id] || {};
      if (def.showInMenu === false) return;
      seenIds[id] = true;
      optList.push({ id: id, label: def.label || titleCase(id), order: def.order != null ? def.order : 999 });
    });
    // Ensure DEFAULT_FOLDER ('bookmarks') and the last-used folder are present.
    [DEFAULT_FOLDER, lastFolder].forEach(function (id) {
      if (!id || seenIds[id]) return;
      seenIds[id] = true;
      optList.push({ id: id, label: folderLabel(id), order: id === DEFAULT_FOLDER ? 150 : 999 });
    });
    optList.sort(function (a, b) {
      if (a.order !== b.order) return a.order - b.order;
      return a.label.localeCompare(b.label);
    });
    if (!seenIds[lastFolder]) lastFolder = DEFAULT_FOLDER;

    var folderOptions = '';
    for (var i = 0; i < optList.length; i++) {
      var o = optList[i];
      folderOptions += '<option value="' + escHtml(o.id) + '"' + (o.id === lastFolder ? ' selected' : '') + '>' + escHtml(o.label) + '</option>';
    }
    folderOptions += '<option value="' + NEW_FOLDER_SENTINEL + '">+ new folder…</option>';

    wrap.innerHTML = ''
      + '<div class="nph-ui-text-bold">Bookmark this page</div>'
      + '<div class="nph-ui-field">'
      +   '<label class="nph-ui-label">Name</label>'
      +   '<input class="nph-ui-input" data-bm="name" placeholder="Name">'
      + '</div>'
      + '<div class="nph-ui-field">'
      +   '<label class="nph-ui-label">Folder</label>'
      +   '<select class="nph-ui-select" data-bm="folder">' + folderOptions + '</select>'
      +   '<input class="nph-ui-input" data-bm="new-folder" placeholder="New folder name" style="display:none;margin-top:4px;">'
      + '</div>'
      + '<div class="nph-ui-field">'
      +   '<label class="nph-ui-label">Note <span class="nph-ui-text-dim">(optional)</span></label>'
      +   '<input class="nph-ui-input" data-bm="note" placeholder="Note">'
      + '</div>'
      + '<div class="nph-ui-row" style="justify-content:flex-end;gap:6px;">'
      +   '<button class="nph-ui-btn nph-ui-btn-bare" data-bm="cancel" type="button">Cancel</button>'
      +   '<button class="nph-ui-btn nph-ui-btn-primary" data-bm="save" type="button">Save</button>'
      + '</div>';

    var nameInput = wrap.querySelector('[data-bm="name"]');
    var folderSel = wrap.querySelector('[data-bm="folder"]');
    var newFolderInput = wrap.querySelector('[data-bm="new-folder"]');
    var noteInput = wrap.querySelector('[data-bm="note"]');

    // Prefill the name per the name-default rule (editable; blank if unresolved).
    nameInput.value = defaultName(url);

    // "new folder…" reveals a free-text input.
    folderSel.addEventListener('change', function () {
      var isNew = folderSel.value === NEW_FOLDER_SENTINEL;
      newFolderInput.style.display = isNew ? '' : 'none';
      if (isNew) newFolderInput.focus();
    });

    // Resolve the chosen folder to a tag id. For an existing section the select
    // value IS the tag id (value=id, text=label), so we pass it straight through.
    // For "+ new folder…" we slugify the typed name into a url-safe id, register
    // it as a real section (so it carries a proper label + persists), and reuse
    // an existing tag if the slug collides.
    function resolveFolderId() {
      if (folderSel.value !== NEW_FOLDER_SENTINEL) {
        return folderSel.value || DEFAULT_FOLDER;
      }
      var typed = (newFolderInput.value || '').trim();
      if (!typed) return DEFAULT_FOLDER;
      var slug = slugifyFolder(typed) || DEFAULT_FOLDER;
      // Register the new section only if the slug doesn't already exist (reuse on
      // collision so we never clobber a built-in/existing section's label/order).
      try {
        var cats = getCategories();
        if (!cats[slug] && NPH.activities && typeof NPH.activities.registerTag === 'function') {
          NPH.activities.registerTag(slug, { label: typed, order: 200, showInMenu: true });
        }
      } catch (e) { /* registry optional — fall back to bare slug tag */ }
      return slug;
    }

    function save() {
      var folder = resolveFolderId();
      var name = (nameInput.value || '').trim();
      bookmarks.add({
        url: url,
        label: name || defaultName(url) || url,
        folder: folder,          // tag id — sets tags:[{ tag: folder, order }]
        note: (noteInput.value || '').trim(),
      });
      setLastFolder(folder);
      notifySaved(name || url);
      if (typeof onDone === 'function') onDone();
    }

    wrap.querySelector('[data-bm="save"]').addEventListener('click', save);
    wrap.querySelector('[data-bm="cancel"]').addEventListener('click', function () {
      if (typeof onDone === 'function') onDone(); // close without saving
    });

    // Enter anywhere in the form = Save (textarea-free, so no newline conflict).
    wrap.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); save(); }
    });

    return {
      el: wrap,
      focus: function () {
        // Focus + select the prefilled name so it's trivially overwritten.
        try { nameInput.focus(); nameInput.select(); } catch (e) { /* */ }
      },
    };
  }

  function registerBarAction() {
    if (typeof NPH.registerBarAction !== 'function') return;
    var marked = bookmarks.has(currentUrl());
    NPH.registerBarAction({
      id: 'bookmark-page',
      label: 'Bookmark',  // a11y label (hidden in icon display mode)
      icon: 'https://images.neopets.com/games/aaa/dailydare/2012/post/theme-icon.png',
      display: 'icon',    // large image icon, no text (marked state shown via title)
      order: 190,                            // just left of Explore (200)
      title: marked ? 'Remove bookmark for this page' : 'Bookmark this page',
      onClick: function () { captureCurrent(); },
      contextMenu: [
        { label: marked ? 'Remove bookmark' : 'Bookmark this page…', onClick: function () { captureCurrent(); } },
        '---',
        { label: 'Manage bookmarks…', onClick: function () { openPanel(); } },
      ],
    });
  }

  function registerHotkey() {
    if (!NPH.hotkeys || typeof NPH.hotkeys.register !== 'function') return;
    NPH.hotkeys.register({
      id: 'bookmarks.toggle',
      module: 'bookmarks',
      section: 'Bookmarks',
      label: 'Bookmark this page',
      description: 'Bookmark the current page (or remove it if already bookmarked)',
      defaultBinding: 'alt+d',
      handler: function () { captureCurrent(); },
    });
  }

  // Keep the bar action's filled/outline state in sync if another tab or the
  // panel mutates bookmarks.
  bookmarks.onChange(function () { registerBarAction(); });

  // ─── Module Registration ───────────────────────────────────────────────────

  NPH.registerModule({
    id: 'bookmarks',
    name: 'Bookmarks',
    description: 'Bookmark any page and organize links into folders. Bookmarks appear in the bar, browse window, and search.',
    version: '1.0.0',
    category: 'core',
    tags: ['core', 'navigation', 'bookmarks'],
    defaultEnabled: true,
    keys: [STORE_KEY, LAST_FOLDER_KEY],
    data: [
      { key: STORE_KEY, label: 'Bookmarks', type: 'data', description: 'User-curated page bookmarks (folders, labels, notes).' },
    ],
    requires: { lib: '>=1.0.0' },

    init: function () {
      if (!NPH.isModuleEnabled('bookmarks')) return;
      registerBarAction();
      registerHotkey();
    },
  });

})();
