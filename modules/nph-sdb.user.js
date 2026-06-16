// ==UserScript==
// @name         Neopets Helper — Safety Deposit Box
// @namespace    neopets-helper
// @version      1.0.0
// @description  Keeps track of what's in your Safety Deposit Box and adds a searchable browse panel (Alt+B) so you can find items fast and send them to your inventory, gallery, shop, trades, auctions, or a friend — without paging through the SDB.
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

  const NPH = window.NPH;
  if (!NPH) { console.warn('[NPH SDB] Shared library not loaded'); return; }

  // Bail BEFORE registerModule in iframes that are driven by / owned by the
  // parent window, so this module never registers, inits, or runs main() there.
  // All SDB actions are driven from the source window (the parent reads/clicks
  // the iframe's raw Vue page), so the iframe genuinely doesn't need the
  // tracker — and running it would double-count the storage decrement. Doing
  // this before registerModule is also what stops the TDZ cascade: if we
  // register first, init()/main() get scheduled and then fire against consts
  // the IIFE never reached because it bailed.
  //   - `nph_managed=1` on the URL — the browse panel's automated driver iframe.
  //   - `data-nph-passive="1"` on our parent iframe element — a view-only
  //     window opened via NPH.ui.window (e.g. the item-annotations SDB lookup),
  //     which wants the raw Vue page without our injection.
  // Anything else (real user navigation into an iframe) gets the full treatment.
  if (window.self !== window.top) {
    try {
      if (new URLSearchParams(window.location.search).get('nph_managed') === '1') return;
    } catch { /* fall through and run normally */ }
    try {
      if (window.frameElement && window.frameElement.dataset
          && window.frameElement.dataset.nphPassive === '1') return;
    } catch { /* cross-origin frameElement throws — fall through */ }
  }

  // ─── URL state + item-id cache — HOISTED above registerModule ───────────────
  // These module-level consts must be initialized BEFORE registerModule, because
  // the deferred init()/the NPH.sdb action API can run code (main, the action
  // drain, itemKey) that reads them — if that runs before the original (later)
  // declaration line, it hits the temporal dead zone ("Cannot access
  // 'sdbPageOffset' / '_itemIdMap' before initialization"). They have no
  // dependencies, so declaring them first is safe.
  // (`sdbPage` prefix avoids colliding with the browse panel's own
  // currentSearch / currentSort state further down in this merged module.)
  const params = new URLSearchParams(window.location.search);
  const sdbPageOffset = parseInt(params.get('offset'), 10) || 0;
  const sdbPageCategory = params.get('category') || '';
  const sdbPageSearch = params.get('obj_name') || '';
  const isFullView = sdbPageCategory === '0' && sdbPageSearch === '';
  const _itemIdMap = {}; // name.toLowerCase() → String(item_id)

  // Config schema + single source of truth for default values (see sdbCfg).
  const SDB_CONFIG = [
    { key: 'hotkey', type: 'toggle', label: 'Enable Alt+B hotkey to open the browse panel', default: true },
    { key: 'defaultBarAction', type: 'select', label: 'SDB bar icon — click action',
      description: 'What a normal click on the SDB bar icon does (right-click always offers both).',
      default: 'panel',
      options: [
        { value: 'panel', label: 'Open SDB browse panel' },
        { value: 'navigate', label: 'Go to Safety Deposit Box page' },
      ]},
  ];

  NPH.registerModule({
    id: 'sdb-tracker',
    name: 'Safety Deposit Box',
    description: 'Keeps track of what\'s in your Safety Deposit Box and adds a searchable browse panel (Alt+B) to find items fast and send them to your inventory, gallery, shop, trades, auctions, or a friend — without paging through the SDB.',
    version: '1.0.0',
    author: 'jordanella',
    category: 'helper',
    tags: ['sdb', 'inventory', 'tracker', 'browse', 'price'],
    defaultEnabled: true,
    // All self-state lives under the nph:sdb- family (inventory, browse tags/
    // views/view, last-neofriend, last-auction, price pacing, debug flag).
    keyPrefixes: ['nph:sdb-'],
    requires: { lib: '>=1.0.0', modules: ['items'] },
    config: SDB_CONFIG,
    // Deferred until `items` is initialized. main() drives the page-mode
    // dispatch (inventory/quickstock/usershop/sdb) and every branch ends
    // up calling NPH.items.* helpers.
    // Defer main() to a microtask so it always runs AFTER this IIFE has
    // finished initializing its top-level consts (STORAGE_KEY, sdbPageOffset,
    // _itemIdMap, …). The framework normally calls init() on a microtask
    // already, but an older bundle may still init synchronously during
    // registerModule — in which case running main() inline would touch those
    // consts in the temporal dead zone ("Cannot access … before initialization").
    init() { queueMicrotask(main); },
  });

  if (!NPH.isModuleEnabled('sdb-tracker')) return;

  // ─── Config reader ──────────────────────────────────────────────────────────
  // Schema defaults (SDB_CONFIG) are the single source of truth: an unsaved
  // setting falls back to its declared `default`, not a separate hand-written
  // value, so runtime reads always match the settings UI.
  function sdbGetConfig(key, fallback) {
    try {
      const s = JSON.parse(localStorage.getItem('nph:settings'));
      const ms = s && s.moduleSettings && s.moduleSettings['sdb-tracker'];
      return (ms && ms[key] !== undefined) ? ms[key] : fallback;
    } catch { return fallback; }
  }
  const SDB_DEFAULTS = {};
  for (const c of SDB_CONFIG) { if (c && c.default !== undefined) SDB_DEFAULTS[c.key] = c.default; }
  function sdbCfg(key) {
    return sdbGetConfig(key, SDB_DEFAULTS[key] !== undefined ? SDB_DEFAULTS[key] : undefined);
  }

  // ─── Inject themed CSS ──────────────────────────────────────────────────────

  NPH.ui.injectCSS('nph-sdb-styles', [
    // SDB badge colours — user-tunable via Settings → Appearance → Item
    // Annotations (the badge is drawn on annotations, so the pickers live there;
    // this module owns the defaults + the .nph-sdb-badge usage below).
    ':root { --nph-sdb-badge-text: #ffffff; --nph-sdb-badge-bg: #3498db; }',
    '.nph-sdb-price { font-size:10px; margin-top:2px; line-height:1.3; }',
    '.nph-sdb-price-value { color:var(--nph-ui-color-success); font-weight:bold; }',
    '.nph-sdb-price-total { color:var(--nph-ui-text-dim); font-size:9px; }',
    '.nph-sdb-badge-in { font-size:9px; font-weight:bold; color:var(--nph-ui-color-warning); margin-top:2px; }',
    '.nph-sdb-badge-out { font-size:9px; font-weight:bold; color:var(--nph-ui-color-success); margin-top:2px; }',
    '.nph-sdb-shop-panel { text-align:center; margin:6px 0; font-size:12px; font-family:sans-serif; }',
  ].join('\n'));

  // (SDB badge colours are surfaced under Settings → Appearance → Item
  // Annotations — registered by the items module since the badge is drawn on
  // annotations. This module owns the CSS: the :root defaults + .nph-sdb-badge
  // usage of --nph-sdb-badge-text / --nph-sdb-badge-bg.)

  // ─── Constants ──────────────────────────────────────────────────────────────

  // All persisted localStorage keys for this module, centralized now that the
  // tracker and browse panel are one file (the 'nph:sdb-' prefix family is
  // declared in registerModule.keyPrefixes).
  const STORAGE_KEY            = 'nph:sdb-inventory';         // tracked SDB inventory snapshot
  const DEBUG_KEY              = 'nph:sdb-debug';             // '1' = driver debug overlay/logs
  const TAGS_KEY               = 'nph:sdb-browse-tags';       // { [lowerName]: ['tag1', 'tag2'] }
  const VIEWS_KEY              = 'nph:sdb-browse-views';      // { [viewName]: {search, category, tag, sort} }
  const VIEW_KEY               = 'nph:sdb-browse-view';       // last-applied saved view name
  const COLS_KEY               = 'nph:sdb-browse-cols';       // hidden optional columns
  const NEOFRIEND_KEY          = 'nph:sdb-last-neofriend';    // last gift recipient
  const AUCTION_KEY            = 'nph:sdb-last-auction';      // last auction params
  const PRICE_FETCH_PACING_KEY = 'nph:sdb-price-next-allowed'; // itemdb fetch pacing gate

  // ─── URL State ──────────────────────────────────────────────────────────────
  // (params / sdbPageOffset / sdbPageCategory / sdbPageSearch / isFullView are
  // hoisted to the top of the IIFE, above registerModule — see note there.)

  // ─── Storage Helpers ────────────────────────────────────────────────────────

  function loadInventory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : { items: {}, lastIndexed: null, totalItems: 0, totalQty: 0 };
    } catch { return { items: {}, lastIndexed: null, totalItems: 0, totalQty: 0 }; }
  }

  function saveInventory(inv) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(inv));
  }

  // ─── Page Scraping ──────────────────────────────────────────────────────────
  // The new SDB is a Vue app. Neopets server-renders the initial HTML
  // including the table, the totals row, AND `<div id="sdb-vue-app"
  // data-v-app="">` — so neither the DOM structure nor the data-v-app
  // attribute proves Vue has actually mounted yet. Two markers Vue can't
  // pre-render into SSR:
  //   1. `window.app` — the createApp() result that safetydeposit.inc
  //      registers components on (window.app.component('sdb-action-sheet',…)).
  //   2. `#sdb-vue-app.__vue_app__` — the Vue-3-internal reference Vue
  //      attaches to the root DOM node during .mount().
  // Both are JS properties, so MutationObserver can't see them — we poll.
  // After both appear we sleep one frame so any post-mount async work
  // (component setup, drawer teleport target, etc.) has a chance to settle.

  // Delegates to NPH.dom.waitForMount with SDB-specific markers. Returns
  // the legacy shape `{ app, totals, win, empty, rowCount }` so existing
  // callers stay unchanged. `.sdb-header-totals` is SSR'd so by the time
  // mount resolves it's always present; we just re-query it for the result.
  function waitForSdbVueMount(doc, timeoutMs, emptyAfterMs) {
    doc = doc || document;
    return NPH.dom.waitForMount(doc, {
      appSelector: '#sdb-vue-app',
      readyMarker: '.sdb-item-name',
      timeout: timeoutMs || 15000,
      emptyAfterMs: emptyAfterMs || 4000,
    }).then((res) => ({
      app: res.root,
      totals: doc.querySelector('.sdb-header-totals'),
      win: res.win,
      empty: res.empty,
      rowCount: doc.querySelectorAll('.sdb-item-name').length,
    })).catch((err) => {
      if (err && /timeout/i.test(err.message)) throw new Error('SDB Vue mount timeout');
      throw err;
    });
  }

  // Match the desktop per-row checkbox: id="sdb-chk-{N}" (the mobile twin is
  // "sdb-chk-mobile-{N}" — same id integer, used by Vue for label/checkbox
  // pairing on the mobile layout). The desktop checkbox lives in the
  // dedicated select column and is the one our scrape walks.
  function rowItemId(row) {
    if (!row) return 0;
    const chk = row.querySelector('input.sdb-item-checkbox[id^="sdb-chk-"]:not([id*="mobile"])');
    if (!chk) return 0;
    const m = chk.id.match(/^sdb-chk-(\d+)$/);
    return m ? parseInt(m[1], 10) : 0;
  }

  function sdbRowQuery() {
    // Loosened from `tr.sdb-row-odd, tr.sdb-row-even` — those modifier
    // classes are Vue-applied stripe state, not load-bearing markers. The
    // production build may rename them. Every real item row sits in
    // .sdb-table tbody and carries an `sdb-chk-{id}` checkbox, which the
    // rowItemId helper requires anyway — so any non-item rows in tbody
    // (separators, empty-state placeholders) get filtered out downstream.
    return '.sdb-table tbody tr';
  }

  function scrapeCurrentPage(doc) {
    doc = doc || document;
    const items = [];
    const rows = doc.querySelectorAll(sdbRowQuery());

    for (const row of rows) {
      const id = rowItemId(row);
      if (!id) continue;

      const nameEl = row.querySelector('.sdb-item-name');
      const name = nameEl ? nameEl.textContent.trim() : '';

      const qtyEl = row.querySelector('.sdb-qty-cell');
      const qty = qtyEl ? parseInt(qtyEl.textContent.trim().replace(/,/g, ''), 10) : 0;

      const img = row.querySelector('.sdb-item-img');
      const image = img ? img.src : '';

      // .sdb-item-meta renders as "Type: Brightvale Motes" — strip the label
      // prefix so the stored value matches the legacy schema (`item.type`).
      let type = '';
      const metaEl = row.querySelector('.sdb-item-meta');
      if (metaEl) type = metaEl.textContent.trim().replace(/^Type\s*:\s*/i, '');

      // Description + rarity aren't in the row's collapsed view — only the
      // "View Details" expansion shows them (.sdb-item-rarity-text). Leave
      // blank; updateInventory's backfill keeps any previously-scraped value
      // since we never overwrite a non-empty field with an empty one.
      items.push({ id, name, qty, type, image, description: '', rarity: '' });
    }

    return items;
  }

  function getPageStats(doc) {
    doc = doc || document;
    // .sdb-header-totals: <span>Items: <strong>1390</strong></span>
    //                    <span>Qty:   <strong>2175</strong></span>
    const totals = doc.querySelector('.sdb-header-totals');
    if (!totals) return { totalItems: 0, totalQty: 0 };
    const strongs = totals.querySelectorAll('strong');
    const parseN = (el) => el ? parseInt(el.textContent.trim().replace(/,/g, ''), 10) || 0 : 0;
    return { totalItems: parseN(strongs[0]), totalQty: parseN(strongs[1]) };
  }

  // Returns the total page count from `.sdb-pagination-jump-total` ("/ 47").
  // 0 means we couldn't read it (use scrape-until-empty as a fallback).
  function getTotalPages(doc) {
    doc = doc || document;
    const el = doc.querySelector('.sdb-pagination-jump-total');
    if (!el) return 0;
    const m = el.textContent.match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 0;
  }

  // Locate the "Display per page N" <select> in `.sdb-filters`. The toolbar
  // hosts three identically-classed `.sdb-select` elements (category,
  // display-per-page, sort), so we identify by the option set instead of
  // by position — option positions are an SSR detail that could shift.
  function findDisplayPerPageSelect(doc) {
    const candidates = doc.querySelectorAll('.sdb-filters select, select.sdb-select');
    for (const sel of candidates) {
      const vals = new Set(Array.from(sel.options).map(o => o.value));
      if (vals.has('30') && vals.has('60') && vals.has('90')) return sel;
    }
    return null;
  }

  // Locate the category <select>. Same toolbar trio — identified by the
  // presence of an empty-value "All" option (categories use numeric values
  // like "15"/"19" and string values like "favorites"; only the category
  // dropdown has an empty-string option labelled "All").
  function findCategorySelect(doc) {
    const candidates = doc.querySelectorAll('.sdb-filters select, select.sdb-select');
    for (const sel of candidates) {
      const opts = Array.from(sel.options);
      const hasAllOpt = opts.some(o => o.value === '' && /^all$/i.test((o.textContent || '').trim()));
      // Make sure it's NOT the display-per-page select (which doesn't have an
      // empty-value option anyway, but belt-and-braces).
      const vals = new Set(opts.map(o => o.value));
      if (hasAllOpt && !(vals.has('30') && vals.has('60') && vals.has('90'))) return sel;
    }
    return null;
  }

  // Resolve a stored `item.type` to the SDB category dropdown's `value`
  // via `sdbDataCache.categories` (labels match the type strings 1:1 for
  // top-level categories). Returns null when no clean match exists
  // (sub-categories like "Brightvale Motes" rolling up to "Special" don't
  // get a direct mapping and we fall back to no pre-filter).
  function resolveCategoryValueForType(type) {
    if (!type) return null;
    if (!sdbDataCache || !Array.isArray(sdbDataCache.categories)) return null;
    const lc = String(type).toLowerCase();
    const match = sdbDataCache.categories.find(c => c.label && c.label.toLowerCase() === lc);
    return match ? match.value : null;
  }

  // Set the category filter to a known value (or '' for All). Cheap when
  // already set; waits for the table repaint when changing. Returns the
  // value that was previously selected so callers can restore at end.
  async function setCategoryFilter(doc, win, value) {
    const sel = findCategorySelect(doc);
    if (!sel) return null;
    const prev = sel.value;
    if (prev === String(value)) return prev;
    const beforeName = (doc.querySelector('.sdb-table tbody tr .sdb-item-name') || {}).textContent || '';
    setNativeValue(sel, String(value), win);
    fireEvt(sel, 'change', win);
    fireEvt(sel, 'input', win);
    await waitForFirstRowChange(doc, beforeName, 6000);
    await wait(150);
    return prev;
  }

  // ─── Item key helper (item_id from cache, fallback to name) ─────────────────
  // (_itemIdMap is hoisted to the top of the IIFE, above registerModule.)

  async function buildItemIdMap(names) {
    for (const name of names) {
      const lc = name.toLowerCase();
      if (_itemIdMap[lc]) continue;
      const entry = await NPH.items.getItem(name);
      if (entry && entry.item_id) {
        _itemIdMap[lc] = String(entry.item_id);
      }
    }
  }

  function itemKey(name) {
    return _itemIdMap[name.toLowerCase()] || name.toLowerCase();
  }

  // ─── Deposit Helper (shared by Quick Stock + Inventory) ─────────────────────

  // Pull the image filename (e.g. "nerkmid_lesser") out of an item image
  // URL so it can be used as a stable global identifier — the same item
  // always uses the same sprite, regardless of which page surfaced it.
  function extractImageId(url) {
    if (!url) return '';
    const m = url.match(/items\/([^/.]+)/);
    return m ? m[1].toLowerCase() : '';
  }

  // Resolve which key in inv.items currently holds this item. Lookup
  // priority, strongest first:
  //   1. SDB id — the per-row checkbox id (`sdb-chk-<id>`) on the Vue SDB
  //      page is unique per stored row and we recorded it during the scrape.
  //   2. image_id — every page that shows an item shares the same sprite
  //      filename. Inventory deposits capture this from the modal so the
  //      deposited entry can be matched against later SDB scrapes even
  //      when name resolution differs.
  //   3. itemKey(name) — uses the cached global item_id when known.
  //   4. Case-insensitive stored-name scan — covers the cross-session
  //      drift case where an entry was stored before its item_id was
  //      cached.
  // Returns null if the item isn't tracked yet.
  function findExistingKey(inv, name, id, imageId) {
    if (id) {
      for (const k in inv.items) {
        if (inv.items[k] && inv.items[k].id === id) return k;
      }
    }
    if (imageId) {
      for (const k in inv.items) {
        const it = inv.items[k];
        if (it && extractImageId(it.image) === imageId) return k;
      }
    }
    if (name) {
      const preferred = itemKey(name);
      if (inv.items[preferred]) return preferred;
      const lc = name.toLowerCase();
      for (const k in inv.items) {
        const it = inv.items[k];
        if (it && it.name && it.name.toLowerCase() === lc) return k;
      }
    }
    return null;
  }

  // `meta` is optional enriched data captured from a deposit source
  // (currently the inventory modal — image, description, type, rarity).
  // Populated fields tighten matching (image_id) and richer-fill new or
  // sparsely-populated entries so a later SDB scrape isn't writing the
  // first complete copy.
  function depositItemByName(inv, name, count, meta) {
    meta = meta || {};
    const imageId = meta.image ? extractImageId(meta.image) : '';
    const existingKey = findExistingKey(inv, name, null, imageId);
    if (existingKey) {
      const item = inv.items[existingKey];
      item.qty += count;
      // Backfill any field the existing entry hasn't seen yet.
      if (meta.image && !item.image) item.image = meta.image;
      if (meta.description && !item.description) item.description = meta.description;
      if (meta.type && !item.type) item.type = meta.type;
      if (meta.rarity && !item.rarity) item.rarity = meta.rarity;
      inv.totalQty = (inv.totalQty || 0) + count;
    } else {
      const key = itemKey(name);
      inv.items[key] = {
        id: 0,
        name,
        qty: count,
        type: meta.type || '',
        image: meta.image || '',
        description: meta.description || '',
        rarity: meta.rarity || '',
      };
      inv.totalQty = (inv.totalQty || 0) + count;
      inv.totalItems = (inv.totalItems || 0) + 1;
    }
    return true;
  }

  // ─── Update Stored Inventory ────────────────────────────────────────────────

  function updateInventory(pageItems) {
    const inv = loadInventory();
    const stats = getPageStats();

    // Use findExistingKey (id → image_id → itemKey → case-insensitive name)
    // before falling back to itemKey for new entries. Without this, an entry
    // originally stored under the lowercased-name fallback (because
    // _itemIdMap hadn't resolved yet) gets a parallel item_id-keyed copy on
    // the next scrape — visible in the browse panel as a duplicate row.
    for (const item of pageItems) {
      const imageId = item.image ? extractImageId(item.image) : '';
      const key = findExistingKey(inv, item.name, item.id, imageId) || itemKey(item.name);
      inv.items[key] = { ...item };
    }

    inv.lastIndexed = Date.now();
    inv.totalItems = stats.totalItems || inv.totalItems;
    inv.totalQty = stats.totalQty || inv.totalQty;

    saveInventory(inv);
    return inv;
  }

  // ─── Price Lookups ──────────────────────────────────────────────────────────

  function lookupPrice(itemName) {
    return NPH.items.getItem(itemName);
  }

  // ─── UI Rendering ───────────────────────────────────────────────────────────

  const formatNP = NPH.formatNP;

  async function renderPrices(pageItems) {
    const rows = document.querySelectorAll(sdbRowQuery());
    let pageTotal = 0;
    let pricedCount = 0;

    for (const row of rows) {
      const id = rowItemId(row);
      if (!id) continue;

      const item = pageItems.find(i => i.id === id);
      if (!item) continue;

      // Skip non-tradable items: itemdb returns price=null for them, so
      // multiplication produces NaN and formatNP would crash on null.
      const priceEntry = await lookupPrice(item.name);
      if (priceEntry && typeof priceEntry.price === 'number' && priceEntry.price > 0) {
        const totalValue = priceEntry.price * item.qty;
        pageTotal += totalValue;
        pricedCount++;

        // .sdb-item-info wraps the name/qty/meta column — same column the
        // legacy renderer dropped badges into. Drop any previous render
        // first; Vue may have re-mounted this row since the last pass.
        const info = row.querySelector('.sdb-item-info');
        if (!info) continue;
        const old = info.querySelector('.nph-sdb-price');
        if (old) old.remove();

        const badge = document.createElement('div');
        badge.className = 'nph-sdb-price';
        badge.innerHTML = `<span class="nph-sdb-price-value">itemdb: ${formatNP(priceEntry.price)}</span>`
          + (item.qty > 1 ? `<br><span class="nph-sdb-price-total">Total: ${formatNP(totalValue)}</span>` : '');
        info.appendChild(badge);
      }
    }

    return { pageTotal, pricedCount };
  }

  async function exportCSV(inv) {
    const rows = [['ID', 'Name', 'Qty', 'Type', 'Rarity', 'Price', 'Total Value', 'Description']];

    const sorted = Object.values(inv.items).sort((a, b) => a.id - b.id);
    for (const item of sorted) {
      const entry = await lookupPrice(item.name);
      const price = entry ? entry.price : '';
      const total = entry ? entry.price * item.qty : '';
      rows.push([
        item.id,
        `"${(item.name || '').replace(/"/g, '""')}"`,
        item.qty,
        `"${(item.type || '').replace(/"/g, '""')}"`,
        `"${(item.rarity || '').replace(/"/g, '""')}"`,
        price,
        total,
        `"${(item.description || '').replace(/"/g, '""')}"`,
      ]);
    }

    const csv = rows.map(r => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sdb-inventory-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ─── User Shop: SDB Cross-Reference ──────────────────────────────────────

  function isUserShopPage() {
    return window.location.pathname === '/browseshop.phtml';
  }

  function scrapeUserShopItems() {
    const items = [];
    // Each item is in a <td> with a buy link containing obj_info_id
    const cells = document.querySelectorAll('td[width="120"]');

    for (const cell of cells) {
      const buyLink = cell.querySelector('a[href*="obj_info_id="]');
      if (!buyLink) continue;

      const idMatch = buyLink.href.match(/obj_info_id=(\d+)/);
      if (!idMatch) continue;

      const id = parseInt(idMatch[1], 10);

      // Item name is in a <b> tag (first one that's not inside the link)
      const bTags = cell.querySelectorAll('b');
      let name = '';
      for (const b of bTags) {
        // The name <b> is a direct child of the cell, not inside the <a>
        if (!b.closest('a')) {
          name = b.textContent.trim();
          break;
        }
      }

      // Parse price from "Cost : X NP" text
      const costMatch = cell.textContent.match(/Cost\s*:\s*([\d,]+)\s*NP/);
      const cost = costMatch ? parseInt(costMatch[1].replace(/,/g, ''), 10) : null;

      // Parse stock from "X in stock"
      const stockMatch = cell.textContent.match(/(\d+)\s+in stock/);
      const stock = stockMatch ? parseInt(stockMatch[1], 10) : null;

      items.push({ id, name, cost, stock, cell });
    }

    return items;
  }

  function renderUserShopSDBCheck(shopItems, inv, enabled) {
    // Build lookup: name (lowercase) → SDB item, and id → SDB item
    const sdbByName = {};
    const sdbById = {};
    for (const item of Object.values(inv.items)) {
      sdbByName[item.name.toLowerCase()] = item;
      sdbById[item.id] = item;
    }

    let inSDB = 0;
    let notInSDB = 0;

    for (const shopItem of shopItems) {
      // Match by ID first, then by name
      const sdbItem = sdbById[shopItem.id] || sdbByName[shopItem.name.toLowerCase()];

      // Remove any previous badges
      const oldBadge = shopItem.cell.querySelector('.nph-sdb-badge');
      if (oldBadge) oldBadge.remove();

      if (!enabled) continue;

      const badge = document.createElement('div');
      badge.className = 'nph-sdb-badge';

      if (sdbItem) {
        inSDB++;
        badge.className += ' nph-sdb-badge-in';
        badge.textContent = `IN SDB (\u00d7${sdbItem.qty})`;
        // Dim items already in SDB
        shopItem.cell.style.opacity = '0.4';
      } else {
        notInSDB++;
        badge.className += ' nph-sdb-badge-out';
        badge.textContent = 'NOT IN SDB';
        shopItem.cell.style.opacity = '';
      }

      shopItem.cell.appendChild(badge);
    }

    return { inSDB, notInSDB };
  }

  function runUserShopMode() {
    const inv = loadInventory();
    const storedCount = Object.keys(inv.items).length;
    const shopItems = scrapeUserShopItems();

    if (shopItems.length === 0) return;

    console.log(`[NPH SDB] User shop: ${shopItems.length} items found, ${storedCount} SDB items tracked`);

    // Add toggle button
    const hr = document.querySelector('hr[noshade]');
    if (!hr) return;

    const panel = document.createElement('div');
    panel.className = 'nph-sdb-shop-panel';

    let active = false;

    const toggleBtn = NPH.ui.createButton(`Check SDB (${storedCount} items tracked)`, () => {
      active = !active;
      const stats = renderUserShopSDBCheck(shopItems, inv, active);
      updateButton(active ? stats : { inSDB: 0, notInSDB: 0 });
    }, { size: 'medium', variant: 'primary' });

    function updateButton(stats) {
      if (active) {
        toggleBtn.textContent = `SDB Check ON \u2014 ${stats.inSDB} owned, ${stats.notInSDB} needed`;
        toggleBtn.className = 'nph-ui-btn nph-ui-btn-success';
      } else {
        toggleBtn.textContent = `Check SDB (${storedCount} items tracked)`;
        toggleBtn.className = 'nph-ui-btn nph-ui-btn-primary';
      }
    }

    if (storedCount === 0) {
      toggleBtn.textContent = 'SDB Check (no data \u2014 reindex SDB first)';
      toggleBtn.className = 'nph-ui-btn nph-ui-btn-primary';
      toggleBtn.style.opacity = '0.5';
      toggleBtn.disabled = true;
    }

    panel.appendChild(toggleBtn);
    hr.parentNode.insertBefore(panel, hr.nextSibling);
  }

  // ─── Main ───────────────────────────────────────────────────────────────────

  // ─── Analytics ───────────────────────────────────────────────────────────────
  // Analytics is a panel VIEW (alongside Compact / Comfortable / Grid), not a
  // separate window — it renders buildAnalyticsHtml() from the panel's shared
  // `filtered` list so search + filters drive it. See renderPanel().

  // Coarse Neopets rarity → tier label, for the rarity value breakdown.
  function rarityTier(r) {
    if (r == null) return 'Unknown';
    if (r >= 500) return 'Special (NC)';
    if (r >= 180) return 'Retired (180+)';
    if (r >= 101) return 'r101–179';
    if (r >= 95)  return 'Very rare (95–100)';
    if (r >= 90)  return 'Rare (90–94)';
    if (r >= 85)  return 'Uncommon (85–89)';
    if (r >= 1)   return 'Common (1–84)';
    return 'r' + r;
  }

  // Build the analytics dashboard for a filtered item list. Pure: depends only
  // on its inputs. `filtered` is the panel's post-filter list (priced AND
  // unpriced — value stats use the priced subset, counts use everything).
  // `valuedTotal` = full priced-item count; `totalStored` = full SDB item count.
  function buildAnalyticsHtml(filtered, valuedTotal, totalStored, searchValue) {
    const esc = escapeHtml, escA = escapeAttr, fmt = formatNP;
    const valued = filtered.filter(v => v && v.price > 0);
    const totalMatching = filtered.length;

    if (valued.length === 0) {
      return '<div class="nph-ui-empty">'
        + (totalMatching
            ? totalMatching.toLocaleString() + ' matching item(s) have no price yet — browse / index your SDB so itemdb can price them.'
            : 'No items match this filter.')
        + '</div>';
    }

    const totalValue = valued.reduce((s, v) => s + (v.stackValue || 0), 0);
    const totalQty = filtered.reduce((s, v) => s + (v.qty || 0), 0);

    // ── KPI maths ──
    const avg = Math.round(totalValue / valued.length);
    const stackVals = valued.map(v => v.stackValue).sort((a, b) => a - b);
    const mid = Math.floor(stackVals.length / 2);
    const median = stackVals.length % 2
      ? stackVals[mid]
      : Math.round((stackVals[mid - 1] + stackVals[mid]) / 2);
    const HIGH_VALUE = 1e6;
    const valuables = valued.filter(v => v.price >= HIGH_VALUE).length;
    const sortedByStack = [...valued].sort((a, b) => b.stackValue - a.stackValue);
    const highest = sortedByStack[0];
    let acc = 0, paretoCount = 0;
    for (const v of sortedByStack) { acc += v.stackValue; paretoCount++; if (acc >= totalValue * 0.8) break; }
    const paretoPct = Math.round((paretoCount / valued.length) * 100);

    // ── generic value breakdown ── keyFn → string | string[] (multi-key for tags)
    function breakdown(keyFn) {
      const map = {};
      for (const v of valued) {
        let keys = keyFn(v);
        if (!Array.isArray(keys)) keys = [keys];
        for (let k of keys) {
          k = k || 'Uncategorized';
          if (!map[k]) map[k] = { value: 0, count: 0 };
          map[k].value += v.stackValue;
          map[k].count += 1;
        }
      }
      return Object.keys(map)
        .map(k => ({ name: k, value: map[k].value, count: map[k].count }))
        .sort((a, b) => b.value - a.value);
    }

    // ── renderers ──
    function kpi(label, value, sub) {
      return '<div class="nph-ui-card nph-sdb-anl-kpi">'
        + '<div class="nph-sdb-anl-kpi-label">' + esc(label) + '</div>'
        + '<div class="nph-sdb-anl-kpi-value">' + value + '</div>'
        + (sub ? '<div class="nph-sdb-anl-kpi-sub">' + sub + '</div>' : '')
        + '</div>';
    }

    function card(title, body, spanFull) {
      return '<div class="nph-ui-card nph-sdb-anl-card' + (spanFull ? ' nph-sdb-anl-span2' : '') + '">'
        + '<div class="nph-ui-heading nph-sdb-anl-card-h">' + esc(title) + '</div>'
        + body + '</div>';
    }

    function barCard(title, rows, spanFull) {
      const TOP = 10;
      let shown = rows.slice(0, TOP);
      if (rows.length > TOP) {
        const tail = rows.slice(TOP);
        shown = shown.concat([{
          name: 'Other (' + tail.length + ')',
          value: tail.reduce((s, r) => s + r.value, 0),
          count: tail.reduce((s, r) => s + r.count, 0),
        }]);
      }
      const maxV = shown[0] ? shown[0].value : 1;
      let body = rows.length ? '' : '<div class="nph-ui-empty">No data</div>';
      for (const c of shown) {
        const pct = totalValue ? Math.round((c.value / totalValue) * 100) : 0;
        const barPct = Math.max(1, (c.value / maxV) * 100);
        body += '<div class="nph-sdb-anl-cat-row">'
          + '<span class="nph-sdb-anl-cat-name" title="' + escA(c.name) + '">' + esc(c.name) + '</span>'
          + '<span class="nph-sdb-anl-bar-wrap"><span class="nph-sdb-anl-bar" style="width:' + barPct.toFixed(1) + '%;"></span></span>'
          + '<span class="nph-sdb-anl-cat-val">' + fmt(c.value) + ' <span class="nph-ui-text-dim" style="font-family:var(--nph-ui-font-body);">(' + pct + '%)</span></span>'
          + '<span class="nph-sdb-anl-cat-count">' + c.count.toLocaleString() + '</span>'
          + '</div>';
      }
      return card(title, body, spanFull);
    }

    // Compact item row (rank · thumb · name · value). Used by top-N + biggest-stack lists.
    function itemRow(item, rank, valText) {
      const sdbUrl = '/safetydeposit.phtml?obj_name=' + encodeURIComponent(item.name) + '&category=0';
      const img = item.image ? '<img src="' + escA(item.image) + '" alt="">' : '';
      return '<div class="nph-sdb-anl-top-row">'
        + '<span class="nph-sdb-anl-top-rank">' + rank + '.</span>'
        + '<span class="nph-sdb-anl-top-img">' + img + '</span>'
        + '<span class="nph-sdb-anl-top-name"><a href="' + sdbUrl + '">' + esc(item.name) + '</a></span>'
        + '<span class="nph-sdb-anl-top-val">' + valText + '</span>'
        + '</div>';
    }
    function topCard(title, items, valKey, spanFull) {
      let body = '';
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const val = valKey === 'price' ? it.price : it.stackValue;
        const qtyBadge = (valKey === 'stackValue' && it.qty > 1)
          ? ' <span class="nph-sdb-anl-top-qty">x' + it.qty + '</span>' : '';
        body += itemRow(it, i + 1, fmt(val) + qtyBadge);
      }
      return card(title, body, spanFull);
    }

    // ── value distribution buckets ──
    const buckets = [
      { label: '< 1k',       min: 0,   max: 1e3,      count: 0 },
      { label: '1k – 10k',   min: 1e3, max: 1e4,      count: 0 },
      { label: '10k – 100k', min: 1e4, max: 1e5,      count: 0 },
      { label: '100k – 1m',  min: 1e5, max: 1e6,      count: 0 },
      { label: '1m+',        min: 1e6, max: Infinity, count: 0 },
    ];
    for (const v of valued) for (const b of buckets) { if (v.stackValue >= b.min && v.stackValue < b.max) { b.count++; break; } }
    const maxBucket = buckets.reduce((m, b) => Math.max(m, b.count), 1);
    function distCard(spanFull) {
      let body = '';
      for (const b of buckets) {
        const pct = (b.count / maxBucket) * 100;
        body += '<div class="nph-sdb-anl-bucket-row">'
          + '<span class="nph-sdb-anl-bucket-label">' + b.label + '</span>'
          + '<span class="nph-sdb-anl-bucket-bar-wrap"><span class="nph-sdb-anl-bucket-bar" style="width:' + pct.toFixed(1) + '%;"></span></span>'
          + '<span class="nph-sdb-anl-bucket-count">' + b.count.toLocaleString() + '</span>'
          + '</div>';
      }
      body += '<div class="nph-sdb-anl-pareto">Top <b>' + paretoPct + '%</b> of priced items ('
        + paretoCount.toLocaleString() + ') account for <b>80%</b> of value — '
        + (paretoPct <= 20 ? 'heavily concentrated.' : paretoPct <= 40 ? 'moderately concentrated.' : 'fairly even.')
        + '</div>';
      return card('Stack Value Distribution', body, spanFull);
    }

    // ── quantity / overstock ──
    function qtyCard(spanFull) {
      const singles = filtered.filter(v => (v.qty || 0) === 1).length;
      const stacks = totalMatching - singles;
      const biggest = [...filtered].sort((a, b) => (b.qty || 0) - (a.qty || 0)).slice(0, 8);
      let body = '<div class="nph-sdb-anl-qsummary">'
        +   '<span><b>' + singles.toLocaleString() + '</b> singles</span>'
        +   '<span><b>' + stacks.toLocaleString() + '</b> stacks</span>'
        +   '<span><b>' + totalQty.toLocaleString() + '</b> total qty</span>'
        + '</div>'
        + '<div class="nph-sdb-anl-subh">Biggest stacks</div>';
      for (let i = 0; i < biggest.length; i++) {
        body += itemRow(biggest[i], i + 1, 'x' + (biggest[i].qty || 0).toLocaleString());
      }
      return card('Quantity & Overstock', body, spanFull);
    }

    // ── assemble ──
    let html = '<div class="nph-sdb-anl nph-ui-stack-lg">';

    const isFiltered = !!(searchValue && searchValue.trim());
    if (isFiltered || totalMatching !== totalStored) {
      html += '<div class="nph-sdb-anl-filter-strip">Showing <b>' + totalMatching.toLocaleString() + '</b> of '
        + totalStored.toLocaleString() + ' items'
        + (isFiltered ? ' matching <code>' + esc(searchValue) + '</code>' : '')
        + '</div>';
    }

    // KPI grid
    html += '<div class="nph-ui-grid nph-sdb-anl-kpis">'
      + kpi('Estimated Value', fmt(totalValue), valued.length.toLocaleString() + ' priced items')
      + kpi('Items', totalMatching.toLocaleString(), totalQty.toLocaleString() + ' total quantity')
      + kpi('Priced Coverage', Math.round((valued.length / Math.max(1, totalMatching)) * 100) + '%',
            valued.length.toLocaleString() + ' / ' + totalMatching.toLocaleString())
      + kpi('Average Value', fmt(avg), 'per priced item')
      + kpi('Median Value', fmt(median), 'per priced item')
      + kpi('Highest Item', highest ? fmt(highest.stackValue) : '—', highest ? esc(highest.name) : '')
      + kpi('Valuables', valuables.toLocaleString(), '≥ ' + fmt(HIGH_VALUE) + ' each')
      + kpi('Concentration', 'Top ' + paretoPct + '%', paretoCount.toLocaleString() + ' items = 80% value')
      + '</div>';

    // Single 2-column section grid; full-width cards (.span2) stretch across
    // both columns, so auto-flow lays the cards out as:
    //   Category (full) · Rarity | Distribution · Tag (full) ·
    //   Top Unit | Top Stack · Quantity & Overstock (full) · Export (full)
    html += '<div class="nph-sdb-anl-sections">';
    html += barCard('Value by Category', breakdown(v => v.type || v.category), true);
    html += barCard('Value by Rarity', breakdown(v => rarityTier(v.rarity)));
    html += distCard();
    html += barCard('Value by Tag', breakdown(v => { const t = getTagsFor(v.name); return (t && t.length) ? t : ['(untagged)']; }), true);
    html += topCard('Top by Unit Price', [...valued].sort((a, b) => b.price - a.price).slice(0, 10), 'price');
    html += topCard('Top by Stack Value', sortedByStack.slice(0, 10), 'stackValue');
    html += qtyCard(true);
    html += card('Export',
      '<div class="nph-sdb-anl-export-row">'
      + '<div class="nph-ui-text-dim nph-sdb-anl-export-note">Download your full SDB inventory (all tracked items) as CSV.</div>'
      + '<button class="nph-ui-btn nph-ui-btn-sm" data-sdbb-action="export" title="Download all tracked items as CSV">Export CSV</button>'
      + '</div>', true);
    html += '</div>';

    html += '</div>';
    return html;
  }

  // ─── Removal Tracking ────────────────────────────────────────────────────────

  function getItemNameFromRow(row) {
    if (!row) return null;
    const nameEl = row.querySelector('.sdb-item-name');
    return nameEl ? nameEl.textContent.trim() : null;
  }

  function removeFromStorage(name, removeQty, id) {
    const inv = loadInventory();
    const key = findExistingKey(inv, name, id);
    if (!key) return;
    const item = inv.items[key];

    item.qty -= removeQty;
    if (item.qty <= 0) {
      delete inv.items[key];
      inv.totalItems = Math.max(0, (inv.totalItems || 0) - 1);
    }

    inv.totalQty = Math.max(0, (inv.totalQty || 0) - removeQty);
    saveInventory(inv);
  }

  function bulkRemoveFromStorage(removals) {
    const inv = loadInventory();
    let totalRemoved = 0;
    let itemsDeleted = 0;

    for (const r of removals) {
      const key = findExistingKey(inv, r.name, r.id);
      if (!key) continue;
      const item = inv.items[key];

      item.qty -= r.qty;
      totalRemoved += r.qty;
      if (item.qty <= 0) {
        delete inv.items[key];
        itemsDeleted++;
      }
    }

    inv.totalQty = Math.max(0, (inv.totalQty || 0) - totalRemoved);
    inv.totalItems = Math.max(0, (inv.totalItems || 0) - itemsDeleted);
    saveInventory(inv);
  }

  function hookRemovalTracking() {
    // Vue SDB no longer ships an HTML form-submit. The bulk-action drawer
    // collects per-row (qty + action) pairs and posts them via fetch when
    // `.sdb-drawer-confirm-btn` is clicked. Every action — Inventory, Shop,
    // Gallery, Donate, Discard, Trading Post, Neofriend, Auction, pet:equip,
    // pet:read — removes the listed qty from the SDB, so they all drive the
    // same storage decrement. We track at click time (not on fetch response)
    // for the same reasons the old click hook did: we know exactly what the
    // UI was about to submit, and the fetch payload shape isn't documented.
    //
    // Drift risk if a submit fails server-side (PIN wrong, validation
    // error): the local count gets decremented and the SDB doesn't. The
    // user resyncs via Auto-Index in that case — same as the pre-Vue era.
    function handleBulkConfirm() {
      // Read the page-wide drawer action; it applies to any row that has
      // a qty > 0 but no per-row action of its own. Universal-only — the
      // drawer never has pet:equip/pet:read/etc. (see safetydeposit.inc).
      const drawerSelect = document.querySelector('.sdb-drawer .sdb-action-select');
      const drawerAction = drawerSelect ? drawerSelect.value : '';

      const removals = [];
      const rows = document.querySelectorAll(sdbRowQuery());
      for (const row of rows) {
        const stepper = row.querySelector('.np-stepper-input');
        if (!stepper) continue;
        const qty = parseInt(stepper.value, 10);
        if (!qty || qty <= 0) continue;

        const rowSelect = row.querySelector('.sdb-action-select');
        const rowAction = rowSelect ? rowSelect.value : '';
        const action = rowAction || drawerAction;
        if (!action) continue;

        const id = rowItemId(row);
        const name = getItemNameFromRow(row);
        if (!id && !name) continue;
        removals.push({ id, name, qty, action });
      }

      if (removals.length > 0) {
        bulkRemoveFromStorage(removals);
        console.log('[NPH SDB] tracked', removals.length, 'drawer submission(s)');
      }
    }

    document.addEventListener('click', function (e) {
      const btn = e.target.closest('.sdb-drawer-confirm-btn');
      if (!btn || btn.disabled) return;
      handleBulkConfirm();
    });
  }

  // ─── Quick Stock Deposit Tracking ────────────────────────────────────────────

  function isQuickStockPage() {
    return window.location.pathname === '/quickstock.phtml';
  }

  function extractQuickStockItemName(span) {
    let name = '';
    for (const node of span.childNodes) {
      if (node.nodeType === 3) name += node.textContent;
    }
    return name.trim();
  }

  function waitForQuickStockForm() {
    // Vue mounts #quickstock-app and renders the form + table during page
    // parse, but the form/rows may not exist when our script runs at
    // document-idle (timing varies with how Vue is loaded). Wait for the
    // named form AND at least one populated body row before continuing.
    return NPH.dom.waitFor('form[name="quickstock"]', {
      timeout: 0,
      predicate: (f) => !!f.querySelector('.np-table-tbody .np-table-row td span'),
    });
  }

  async function runQuickStockMode() {
    const form = await waitForQuickStockForm();

    // Quickstock is a Vue SPA that re-renders the table on every radio
    // click and submits via fetch (POST to process_quickstock.php with a
    // JSON body keyed by objId, not by name). To track deposits reliably:
    //
    //   1. Build (and keep current) a map of objId → item name from the
    //      rendered rows. The submit payload only carries objIds.
    //   2. Wrap window.fetch so we see the actual deposit list at submit
    //      time — listening on the form's `submit` event would also fire
    //      when the user cancels the discard/donate confirm popup, which
    //      would record deposits that never happened.

    // Vue prefixes each radio with one of: qs_oii_np_, qs_oii_nc_,
    // qs_item_, qs_cash_ — followed by the objId/cashObjId. Match all.
    const RADIO_NAME_RE = /^(?:qs_oii_(?:np|nc)|qs_item|qs_cash)_(\d+)$/;

    const oiiToName = new Map();
    const oiiToCount = new Map();

    function buildOiiMap() {
      const rows = form.querySelectorAll('.np-table-tbody .np-table-row');
      for (const row of rows) {
        const span = row.querySelector('td span');
        if (!span || span.querySelector('strong')) continue; // skip Check All
        const name = extractQuickStockItemName(span);
        if (!name) continue;
        const radio = row.querySelector('input[type="radio"]');
        if (!radio) continue;
        const m = radio.name.match(RADIO_NAME_RE);
        if (!m) continue;
        const objId = m[1];
        oiiToName.set(objId, name);
        let count = 1;
        const badge = span.querySelector('.qs-count-badge');
        if (badge) {
          const cm = badge.textContent.match(/(\d+)/);
          if (cm) count = parseInt(cm[1], 10);
        }
        oiiToCount.set(objId, count);
      }
    }

    buildOiiMap();

    // Vue replaces table contents on every change. Keep the map in sync;
    // the user may not actually submit until much later, by which time
    // many re-renders will have happened.
    const tableContainer = document.getElementById('quickstock-table-container');
    if (tableContainer) {
      let mt;
      const obs = new MutationObserver(() => {
        clearTimeout(mt);
        mt = setTimeout(buildOiiMap, 100);
      });
      obs.observe(tableContainer, { childList: true, subtree: true });
    }

    // Resolve name → itemdb item_id up front so depositItemByName can
    // tighten matching by image_id at submit time (no network in the hot
    // path). Same two-pass pattern as the inventory flow.
    const allNames = Array.from(new Set(oiiToName.values()));
    await buildItemIdMap(allNames);

    const missing = allNames.filter(n => !_itemIdMap[n.toLowerCase()]);
    if (missing.length > 0 && NPH.items?.fetchItems) {
      try {
        await NPH.items.fetchItems(missing);
        await buildItemIdMap(missing);
      } catch (e) {
        console.warn('[NPH SDB] itemdb prefetch failed:', e);
      }
    }

    // Server-side cap. Neopets only processes the first N items in the
    // submitted payload (items + cashItems combined, in order); any beyond
    // that are silently dropped. We mirror the same cap so we don't credit
    // SDB inventory for items that never actually arrived.
    const QUICKSTOCK_SERVER_CAP = 70;

    function captureDepositsFromBody(body) {
      let payload;
      try {
        payload = typeof body === 'string' ? JSON.parse(body) : null;
      } catch { return; }
      if (!payload) return;

      // Concatenate in the same order Neopets walks them, then truncate
      // to the cap BEFORE filtering by action — overflow rows are dropped
      // server-side regardless of which action they had.
      const allInOrder = [].concat(payload.items || [], payload.cashItems || []);
      const processed = allInOrder.slice(0, QUICKSTOCK_SERVER_CAP);
      if (allInOrder.length > QUICKSTOCK_SERVER_CAP) {
        console.log('[NPH SDB] quickstock payload had', allInOrder.length,
          'items; dropping', allInOrder.length - QUICKSTOCK_SERVER_CAP,
          'past the', QUICKSTOCK_SERVER_CAP, '-item server cap');
      }

      const deposits = [];
      for (const it of processed) {
        if (it.action !== 'deposit') continue;
        // Production payload uses `oii` (matches the qs_oii_np_<n> radio
        // names). Fall back to objId/cashObjId in case the page ever
        // ships a payload shape closer to the dev reference template.
        const raw = it.oii != null ? it.oii
          : it.objId != null ? it.objId
          : it.cashObjId != null ? it.cashObjId
          : null;
        if (raw == null) continue;
        const objId = String(raw);
        const name = oiiToName.get(objId);
        if (!name) {
          console.warn('[NPH SDB] quickstock deposit: no name in map for oii', objId,
            '(known oiis:', Array.from(oiiToName.keys()).slice(0, 5), '…)');
          continue;
        }
        const count = oiiToCount.get(objId) || 1;
        deposits.push({ name, count });
      }
      if (deposits.length === 0) return;

      const inv = loadInventory();
      let updated = 0;
      for (const { name, count } of deposits) {
        if (depositItemByName(inv, name, count)) updated += count;
      }
      if (updated > 0) {
        saveInventory(inv);
        console.log('[NPH SDB] tracked', deposits.length, 'quickstock deposit(s),', updated, 'item(s) added');
      }
    }

    // Wrap fetch in *page context* via an injected <script> tag and bridge
    // back via CustomEvent. Going through `unsafeWindow.fetch` directly is
    // unreliable across userscript engines (sandbox boundaries, function
    // Xray-wrapping); a page-context script eliminates all of that.
    window.addEventListener('nph:quickstock-submit', function (e) {
      console.log('[NPH SDB] quickstock-submit event received, body length=',
        e.detail && e.detail.body ? String(e.detail.body).length : 0);
      try { captureDepositsFromBody(e.detail && e.detail.body); }
      catch (err) { console.warn('[NPH SDB] quickstock event handler failed:', err); }
    });

    if (!document.getElementById('nph-quickstock-fetch-hook')) {
      const s = document.createElement('script');
      s.id = 'nph-quickstock-fetch-hook';
      s.textContent = `
        (function () {
          if (window.__nphQuickstockFetchWrapped) {
            console.log('[NPH SDB hook] fetch already wrapped, skipping');
            return;
          }
          window.__nphQuickstockFetchWrapped = true;
          var origFetch = window.fetch;
          window.fetch = function (input, init) {
            try {
              var url = typeof input === 'string' ? input : (input && input.url) || '';
              var method = (init && init.method) || (input && input.method) || 'GET';
              if (url.indexOf('process_quickstock') !== -1
                  && method.toUpperCase() === 'POST'
                  && init && typeof init.body === 'string') {
                console.log('[NPH SDB hook] intercepting POST to', url);
                window.dispatchEvent(new CustomEvent('nph:quickstock-submit', {
                  detail: { body: init.body }
                }));
              }
            } catch (e) { console.warn('[NPH SDB hook] intercept error:', e); }
            return origFetch.apply(this, arguments);
          };
          console.log('[NPH SDB hook] page-context fetch wrap installed');
        })();
      `;
      (document.head || document.documentElement).appendChild(s);
    }
  }

  // ─── Inventory Deposit Tracking ──────────────────────────────────────────────

  function isInventoryPage() {
    return window.location.pathname === '/inventory.phtml';
  }

  function depositToSDB(name, qty, meta) {
    const inv = loadInventory();
    if (depositItemByName(inv, name, qty, meta)) {
      saveInventory(inv);
    }
  }

  // Pull the image, description, and rarity out of the open inventory
  // modal at submit time. The modal is fully populated by then because
  // Neopets fills it on item-img click, before the user picks the action
  // and clicks Submit.
  function readInventoryModalMeta() {
    const meta = {};
    const modalImg = document.getElementById('invItemImg');
    if (modalImg) {
      const style = modalImg.style.backgroundImage || '';
      const m = style.match(/url\(["']?([^"')]+)/);
      if (m) {
        // Normalise protocol-relative // URLs to absolute https.
        meta.image = m[1].startsWith('//') ? 'https:' + m[1] : m[1];
      }
    }
    const descEl = document.getElementById('invItemDesc');
    if (descEl) meta.description = descEl.textContent.trim();
    // Rarity sits in the inv-itemStat-grid: pairs of label / number. Walk
    // them and pick out the one labelled "Rarity".
    const grid = document.querySelector('.inv-itemStat-grid');
    if (grid) {
      const cells = grid.children;
      for (let i = 0; i < cells.length - 1; i++) {
        if (cells[i].classList.contains('inv-itemStat')
          && /rarity/i.test(cells[i].textContent || '')) {
          const next = cells[i + 1];
          if (next) meta.rarity = (next.textContent || '').trim();
          break;
        }
      }
    }
    return meta;
  }

  async function runInventoryMode() {
    // Pre-build item_id map from all visible inventory items, then top up
    // the local cache from itemdb for anything we don't know yet — same
    // strategy as runQuickStockMode so deposits from either page resolve
    // to the right SDB entry without a network round-trip at submit time.
    const invItems = document.querySelectorAll('.item-img[data-itemname]');
    const allNames = [];
    for (const el of invItems) {
      const name = el.getAttribute('data-itemname');
      if (name) allNames.push(name);
    }
    await buildItemIdMap(allNames);
    const missing = allNames.filter(n => !_itemIdMap[n.toLowerCase()]);
    if (missing.length > 0 && NPH.items?.fetchItems) {
      try {
        await NPH.items.fetchItems(missing);
        await buildItemIdMap(missing);
      } catch (e) {
        console.warn('[NPH SDB] itemdb prefetch failed:', e);
      }
    }

    let selectedItem = null;

    // Capture the selected item when a grid item is clicked (opens the popup)
    document.addEventListener('click', function (e) {
      const itemImg = e.target.closest('.item-img[data-itemname]');
      if (itemImg) {
        const isStacked = document.querySelector('#invDisplay[data-stack="1"]') !== null;
        selectedItem = {
          name: itemImg.getAttribute('data-itemname'),
          qty: isStacked ? parseInt(itemImg.getAttribute('data-itemquantity'), 10) || 1 : 1,
        };
        return;
      }

      // Intercept SDB deposit submit via event delegation. Read the modal
      // for image / description / rarity so the new SDB entry isn't just
      // a name+qty stub — image_id in particular lets findExistingKey
      // match the same item later regardless of which key it lands under.
      const submitDiv = e.target.closest('.invitem-submit');
      if (submitDiv) {
        const select = document.querySelector('form[name="item_form"] select[name="action"]');
        if (!select || select.value !== 'safetydeposit') return;
        if (!selectedItem || !selectedItem.name) return;
        depositToSDB(selectedItem.name, selectedItem.qty, readInventoryModalMeta());
      }
    });
  }

  // ─── Main ───────────────────────────────────────────────────────────────────

  function isSDBPage() {
    return window.location.pathname === '/safetydeposit.phtml';
  }

  async function main() {
    // Inventory page — track deposits to SDB
    if (isInventoryPage()) {
      await runInventoryMode();
      return;
    }

    // Quick Stock page — track deposits only
    if (isQuickStockPage()) {
      await runQuickStockMode();
      return;
    }

    // User shop page — run cross-reference mode instead
    if (isUserShopPage()) {
      runUserShopMode();
      return;
    }

    // Everything below is SDB-page-only: scrape, summary panel, removal hooks.
    // Without this guard the panel inserts itself before the first hr[noshade]
    // on any Neopets page that has one.
    if (!isSDBPage()) return;

    // Wire the drawer-confirm click listener FIRST, before any of the awaits
    // below. Iframe-driven actions (sdb-browse) click the confirm button
    // within a few hundred ms of iframe load, which is well before this
    // script finishes its scrape + price + render chain. Without early
    // registration the click sails past, the drawer submits server-side,
    // but localStorage never gets decremented.
    hookRemovalTracking();

    // Wait for Vue to mount + first render the table before scraping. The
    // initial HTML is server-rendered, but Vue may swap nodes during
    // hydration — scraping mid-hydration races against the DOM swap.
    try { await waitForSdbVueMount(document); }
    catch (e) { console.warn('[NPH SDB]', e.message); return; }

    const pageItems = scrapeCurrentPage();

    console.log(`[NPH SDB] Scraped ${pageItems.length} items from page (offset ${sdbPageOffset})`);

    if (pageItems.length === 0) return;

    // Build item_id map for all items on this page
    await buildItemIdMap(pageItems.map(i => i.name));

    // Stub any new items so the price-catchup loop fills them in over
    // time without inline fetches on every page visit.
    await ensurePriceStubs(pageItems);

    // Render price badges
    const { pageTotal } = await renderPrices(pageItems);

    // Update stored inventory with current page data (passive indexing)
    const updatedInv = updateInventory(pageItems);

    // (Removal tracking was hooked at the top of main() so it's ready
    // before iframe-driven removes that fire shortly after page load.)

    const storedCount = Object.keys(updatedInv.items).length;
    console.log(`[NPH SDB] Tracking ${storedCount} unique items. Page value: ${pageTotal} NP`);
  }

  // main() is called from def.init above, gated on the `items` module.

  // ─── BEGIN: SDB Browse Panel (originally sdb-browse.user.js) ─────────────


  // ─── Constants ──────────────────────────────────────────────────────────────
  // (Storage keys + formatNP are centralized in the tracker section above.)

  // Layout constants used by the CSS below — declared up here because
  // injectCSS runs synchronously when the module loads, before the panel
  // state block further down would otherwise initialise them (TDZ error).
  const ROW_H_COMPACT = 26;
  const ROW_H_COMFORTABLE = 76;
  const COMFORTABLE_IMG = 64;

  // ─── CSS ────────────────────────────────────────────────────────────────────

  NPH.ui.injectCSS('nph-sdb-browse-styles', [
    '.nph-sdbb-toolbar { display:flex; gap:6px; align-items:center; padding:8px;',
    '  border-bottom:1px solid var(--nph-ui-border); flex-wrap:wrap; text-align:left; }',
    '.nph-sdbb-search-wrap { flex:1; min-width:120px; position:relative; display:flex; }',
    // Background / border / radius / font come from .nph-ui-input + .nph-ui-input-sm.
    // We only override the layout bits: flex into the toolbar, and extend the
    // right padding to make room for the clear-X overlay below.
    '.nph-sdbb-search { flex:1; min-width:0; padding:3px 22px 3px 8px; }',
    // Hidden while the field is empty (placeholder is showing); appears the
    // moment the user types so it never advertises a no-op clear.
    '.nph-sdbb-search-clear {',
    '  position:absolute; right:4px; top:50%; transform:translateY(-50%);',
    '  width:16px; height:16px; padding:0; line-height:14px; font-size:14px;',
    '  background:transparent; border:none; cursor:pointer;',
    '  color:var(--nph-ui-text-dim); opacity:.6; border-radius:50%;',
    '}',
    '.nph-sdbb-search-clear:hover { opacity:1; color:var(--nph-ui-text); background:var(--nph-ui-border); }',
    '.nph-sdbb-search:placeholder-shown + .nph-sdbb-search-clear { display:none; }',
    '.nph-sdbb-footer {',
    '  flex:0 0 auto; position:relative;',
    '  display:flex; align-items:center; gap:12px;',
    // Right padding accounts for the reserved scrollbar gutter (~15px) on
    // .nph-sdbb-scroll plus the 10px row padding, so "Value:" lines up with
    // the right edge of the Stack column above.
    '  padding:6px 25px 6px 12px; font-size:var(--nph-ui-fs-sm);',
    '  border-top:1px solid var(--nph-ui-border);',
    '  background:var(--nph-ui-bg); color:var(--nph-ui-text);',
    '}',
    // Museo 700 at normal weight (matches .nph-ui-text-bold) rather than
    // synthetically bolding the Museo 500 body font.
    '.nph-sdbb-footer b { color:var(--nph-ui-text-dim); font-family:var(--nph-ui-font-body-bold); margin-right:2px; }',
    '.nph-sdbb-footer-counts { font-variant-numeric:tabular-nums; text-align:left; }',
    '.nph-sdbb-footer-right { margin-left:auto; display:flex; align-items:center; gap:4px; }',
    '.nph-sdbb-footer-sep { color:var(--nph-ui-text-dim); opacity:.5; }',
    '.nph-sdbb-footer-dim { color:var(--nph-ui-text-dim); }',
    '.nph-sdbb-footer .nph-sdbb-total { color:var(--nph-ui-color-success); font-family:var(--nph-ui-font-body-bold); }',
    // Tracked-items count, overlaid in the footer center. Right-click
    // exposes auto-index + clear-data options; surfaced visually rather
    // than as a link so its destructive option (clear) is one extra click
    // away rather than a misclick on a prominent button.
    '.nph-sdbb-footer-tracked {',
    '  position:absolute; left:50%; top:50%; transform:translate(-50%, -50%);',
    '  font-size:var(--nph-ui-fs-sm); color:var(--nph-ui-text-dim);',
    '  cursor:context-menu; user-select:none; white-space:nowrap;',
    '}',
    '.nph-sdbb-footer-tracked:hover { color:var(--nph-ui-text); }',
    '.nph-sdbb-footer-tracked b { color:var(--nph-ui-text); font-family:var(--nph-ui-font-body-bold); }',
    // Panel layout uses flushBody:true on NPH.ui.window — the body already
    // arrives as a flex-column with overflow:hidden and zero padding, so
    // toolbars stay pinned and only the inner scroll container scrolls.
    // scrollbar-gutter:stable reserves space for the scrollbar even when the
    // content fits, so the footer's right edge lines up with the stack
    // column whether or not the list is currently scrolling.
    '.nph-sdbb-scroll { flex:1; min-height:0; overflow:auto; scrollbar-gutter:stable; }',
    // Column header sits above the scroll container as its own toolbar row
    // (no sticky positioning needed). Right padding compensates for the
    // reserved scrollbar gutter on .nph-sdbb-scroll so the Stack column's
    // header lines up with the Stack column inside scrolled rows — same
    // 10 row padding + 15 scrollbar gutter math the footer uses.
    '.nph-sdbb-header {',
    // Typography (font family + size + weight + tracking) comes from the
    // .nph-ui-heading utility composed in markup; only layout + color +
    // border survive here.
    '  flex:0 0 auto;',
    '  display:flex; align-items:center; gap:6px; padding:6px 25px 6px 10px;',
    '  border-bottom:1px solid var(--nph-ui-border);',
    '  background:var(--nph-ui-bg);',
    '  color:var(--nph-ui-text); user-select:none; text-align:left;',
    '}',
    '.nph-sdbb-h { cursor:pointer; }',
    '.nph-sdbb-h:hover { color:var(--nph-ui-text-hover); }',
    '.nph-sdbb-h.is-sorted { color:var(--nph-ui-border); }',
    // Grid view: the column header has nothing to align to (cells are image
    // tiles), so its labels collapse to inline sort buttons and the inline
    // row-actions spacer is dropped.
    '.nph-sdbb-view-grid .nph-sdbb-header { gap:14px; padding:8px 12px; }',
    '.nph-sdbb-view-grid .nph-sdbb-header .nph-sdbb-h { flex:0 0 auto; min-width:0; max-width:none; text-align:left; }',
    '.nph-sdbb-view-grid .nph-sdbb-h-actions { display:none; }',
    '.nph-sdbb-list { padding:0; margin:0; list-style:none; font-size:12px; }',
    // Virt host gives the scroller a phantom height matching the total
    // content height; rows are absolute-positioned at their offsets.
    '.nph-sdbb-virt-host { position:relative; font-size:12px; }',
    // Each row is absolutely-positioned inside the virt-host so we can
    // mount/unmount only the visible slice.
    '.nph-sdbb-row { position:absolute; left:0; right:0;',
    '  border-bottom:1px solid var(--nph-ui-separator); background:var(--nph-ui-bg); }',
    '.nph-sdbb-row-head { display:flex; align-items:center; gap:6px; padding:4px 10px; }',
    '.nph-sdbb-row-head:hover { background:var(--nph-ui-bg-hover); }',
    // Pending state: row is disabled while a remove iframe is in flight.
    // Reduced opacity tells the user something is happening; pointer-events
    // off blocks any link/menu inside the row.
    '.nph-sdbb-row.is-pending { opacity:.5; pointer-events:none; }',
    '.nph-sdbb-row.is-pending .nph-sdbb-row-head { cursor:wait; }',
    // Image column — hidden in compact, visible in comfortable. Header and
    // rows both reserve a slot of identical size so the qty column starts
    // at the same x-coordinate in comfortable.
    '.nph-sdbb-view-compact .nph-sdbb-img-cell { display:none; }',
    // Header image cell is pure horizontal spacing — width + margin only,
    // no height/background/border, so the header row stays compact.
    '.nph-sdbb-view-comfortable .nph-sdbb-img-cell {',
    '  flex:0 0 ' + COMFORTABLE_IMG + 'px;',
    '  width:' + COMFORTABLE_IMG + 'px;',
    '  margin-right:8px;',
    '}',
    // Visual treatment + sizing only on actual row image cells. The
    // height pins the row image to a square; header doesn't need it.
    '.nph-sdbb-view-comfortable .nph-sdbb-row .nph-sdbb-img-cell {',
    '  height:' + COMFORTABLE_IMG + 'px;',
    '  background:var(--nph-ui-bg); border:1px solid var(--nph-ui-border);',
    '  border-radius:3px;',
    '  display:inline-flex; align-items:center; justify-content:center;',
    '  overflow:hidden;',
    '}',
    // Image fills its wrapper cell. object-fit applies to the img element.
    '.nph-sdbb-view-comfortable .nph-sdbb-row-img {',
    '  max-width:100%; max-height:100%; object-fit:contain; display:block;',
    '}',
    '.nph-sdbb-view-comfortable .nph-sdbb-row-img-placeholder {',
    '  font-size:18px; font-weight:700; color:var(--nph-ui-text-dim);',
    '  background:var(--nph-ui-bg-hover);',
    '}',
    // Comfortable rows are taller — pad row head so the thumbnail sits
    // with breathing room above and below.
    '.nph-sdbb-view-comfortable .nph-sdbb-row-head {',
    '  padding:6px 10px; min-height:' + COMFORTABLE_IMG + 'px;',
    '}',
    // ── Grid (gallery) view ──────────────────────────────────────────────
    // Image-only tiles with a corner qty badge. Cells flow in a CSS grid
    // (not the virtualized absolute-positioned row list), so the virt-host
    // becomes the grid container while in grid view.
    '.nph-sdbb-view-grid .nph-sdbb-virt-host {',
    '  display:grid; grid-template-columns:repeat(auto-fill, minmax(80px, 1fr));',
    '  gap:6px; padding:8px;',
    '}',
    '.nph-sdbb-grid-cell {',
    '  position:relative; aspect-ratio:1; padding:4px;',
    '  background:var(--nph-ui-bg); border:1px solid var(--nph-ui-border);',
    '  border-radius:4px; cursor:pointer;',
    '  display:flex; align-items:center; justify-content:center; overflow:hidden;',
    '}',
    '.nph-sdbb-grid-cell:hover { background:var(--nph-ui-bg-hover); }',
    '.nph-sdbb-grid-cell.is-pending { opacity:.5; pointer-events:none; cursor:wait; }',
    '.nph-sdbb-grid-cell.is-bulk-selected {',
    '  border-color:var(--nph-ui-window-header-bg);',
    '  box-shadow:0 0 0 1px var(--nph-ui-window-header-bg) inset;',
    '}',
    '.nph-sdbb-grid-img { max-width:100%; max-height:100%; object-fit:contain; display:block; }',
    '.nph-sdbb-grid-img-placeholder {',
    '  font-size:24px; font-family:var(--nph-ui-font-body-bold); color:var(--nph-ui-text-dim);',
    '}',
    '.nph-sdbb-grid-qty {',
    '  position:absolute; top:2px; right:2px;',
    '  background:rgba(0,0,0,0.72); color:#fff;',
    '  font-size:10px; font-family:var(--nph-ui-font-body-bold); line-height:1.4;',
    '  padding:0 5px; border-radius:8px;',
    '  font-variant-numeric:tabular-nums; pointer-events:none;',
    '}',
    // Expanded grid cell spans the full row width and switches to the
    // shared row-head column layout (image · name · cat · rarity · qty · price).
    '.nph-sdbb-grid-cell.is-expanded {',
    '  grid-column:1 / -1; aspect-ratio:auto;',
    '  display:block; padding:0; cursor:default; align-items:stretch;',
    '}',
    '.nph-sdbb-grid-cell.is-expanded .nph-sdbb-row-head {',
    '  display:flex; align-items:center; gap:6px; padding:6px 10px;',
    '}',
    '.nph-sdbb-grid-cell.is-expanded .nph-sdbb-img-cell {',
    '  flex:0 0 ' + COMFORTABLE_IMG + 'px; width:' + COMFORTABLE_IMG + 'px; height:' + COMFORTABLE_IMG + 'px;',
    '  background:var(--nph-ui-bg); border:1px solid var(--nph-ui-border); border-radius:3px;',
    '  display:inline-flex; align-items:center; justify-content:center; overflow:hidden;',
    '}',
    '.nph-sdbb-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis;',
    '  white-space:nowrap; text-align:left; }',
    // In comfortable view the name cell stacks: title on top, description
    // (italic, dim, 2-line clamp) below. Override the base ellipsis rules
    // so the wrapper itself doesn't truncate — the inner pieces do.
    '.nph-sdbb-view-comfortable .nph-sdbb-row-head .nph-sdbb-name {',
    '  display:flex; flex-direction:column; justify-content:center;',
    '  gap:2px; white-space:normal; overflow:hidden;',
    '}',
    '.nph-sdbb-name-title {',
    '  display:block; width:100%;',
    '  white-space:nowrap; overflow:hidden; text-overflow:ellipsis;',
    '}',
    '.nph-sdbb-name-desc {',
    '  display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical;',
    '  overflow:hidden;',
    '  font-family:var(--nph-ui-font-body);',  // keep desc in body font (name uses the tab font)
    '  font-size:var(--nph-ui-fs-sm); font-weight:400; font-style:italic; line-height:1.35;',
    '  color:var(--nph-ui-text-dim);',
    '}',
    '.nph-sdbb-name a { color:inherit; text-decoration:none; }',
    '.nph-sdbb-name a:hover { text-decoration:underline; }',
    // Row-scoped typography: every column's display style for actual data
    // rows (comfortable, compact, and expanded grid cells — all wrap
    // contents in .nph-sdbb-row-head). The header bar doesn't use
    // .nph-sdbb-row-head, so these rules never reach it — it stays clean
    // and inherits the .nph-ui-heading typography from its own class.
    '.nph-sdbb-row-head .nph-sdbb-name { color:var(--nph-ui-text); font-weight:500; font-size:var(--nph-ui-fs-lg); font-family:var(--nph-ui-font-tab); }',
    '.nph-sdbb-row-head .nph-sdbb-qty { color:var(--nph-ui-text); font-family:var(--nph-ui-font-body-bold); }',
    '.nph-sdbb-row-head .nph-sdbb-cat { font-size:var(--nph-ui-fs-sm); color:var(--nph-ui-text-dim); }',
    '.nph-sdbb-row-head .nph-sdbb-rarity { font-size:10px; color:var(--nph-ui-text-dim); }',
    '.nph-sdbb-row-head .nph-sdbb-price-unit { font-size:var(--nph-ui-fs-sm); color:var(--nph-ui-text); }',
    // Museo 700 at normal weight (matches .nph-ui-text-bold) rather than
    // synthetically bolding the Museo 500 body font with font-weight:600.
    '.nph-sdbb-row-head .nph-sdbb-price-stack { font-size:var(--nph-ui-fs-sm); font-family:var(--nph-ui-font-body-bold);',
    // Semantic green for "available value" — references the framework's
    // status palette via --nph-ui-color-success so theme swaps follow.
    '  color:var(--nph-ui-color-success); }',
    // Column classes carry LAYOUT ONLY — width, alignment, overflow,
    // tabular-num. They're shared between the header bar (which uses
    // .nph-ui-heading typography from markup) and the row cells (which
    // pick up their typography from the .nph-sdbb-row-head scoped rules
    // further down). Mixing typography in here would leak into the header
    // and override the heading utility on specificity / direct-property
    // beating inherited.
    // text-align is set explicitly on every column — Neopets pages contain
    // inherited rules like `td { text-align:center }` that otherwise leak
    // into our table. Qty sits between rarity and price (both right-aligned)
    // so it reads as part of the numeric cluster.
    '.nph-sdbb-qty { min-width:40px; text-align:center; font-variant-numeric:tabular-nums; }',
    // Inline per-row action buttons (Actions / Withdraw) at the row\'s right edge,
    // using the framework .nph-ui-btn styling. Fixed-width cell + matching
    // .nph-sdbb-h-actions header spacer keep the columns aligned. Padding is
    // tightened via the button\'s own CSS vars so it fits the 26px compact row.
    '.nph-sdbb-row-actions { flex:0 0 132px; display:flex; gap:4px; justify-content:flex-end; margin-left:4px; }',
    '.nph-sdbb-row-actions .nph-ui-btn { --nph-ui-btn-pad-y:1px; --nph-ui-btn-pad-x:7px; font-size:var(--nph-ui-fs-xs); }',
    '.nph-sdbb-cat { min-width:130px; max-width:130px;',
    '  overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-align:center; }',
    '.nph-sdbb-rarity { min-width:48px; text-align:center; font-variant-numeric:tabular-nums; }',
    // Museo 700 at normal weight (matches .nph-ui-text-bold) rather than
    // synthetically bolding the Museo 500 body font with font-weight:700.
    '.nph-sdbb-rarity-badge {',
    '  display:inline-block; padding:1px 5px; border-radius:8px;',
    '  font-size:9px; font-family:var(--nph-ui-font-body-bold); color:#fff; line-height:1.4;',
    '  font-variant-numeric:tabular-nums;',
    '}',
    '.nph-sdbb-rarity-badge.nph-sdbb-rarity-text {',
    '  background:transparent; color:var(--nph-ui-text-dim);',
    '  border:1px solid var(--nph-ui-border);',
    '}',
    '.nph-sdbb-price-unit { min-width:70px; text-align:right; font-variant-numeric:tabular-nums; }',
    '.nph-sdbb-price-stack { min-width:70px; text-align:right; font-variant-numeric:tabular-nums; }',
    '.nph-sdbb-empty { padding:24px; text-align:center; color:var(--nph-ui-text-dim); }',
    '.nph-sdbb-empty a { color:var(--nph-ui-window-header-bg); text-decoration:underline; cursor:pointer; }',
    '.nph-sdbb-empty a:hover { color:var(--nph-ui-text); }',
    '.nph-sdbb-chips { margin-left:6px; display:inline-flex; gap:3px; vertical-align:middle; }',
    // Popover lives at document.body — outside any NPH-themed container —
    // so Neopets's legacy `label`/`input` rules (serif fonts, label padding,
    // !important resets) leak in. Setting the font on the root forces
    // sans-serif inheritance, and child selectors are scoped under
    // `.nph-sdbb-popover` for extra specificity over the page's `.body label`.
    '.nph-sdbb-popover {',
    '  position:fixed; z-index:200000; width:240px; max-height:340px;',
    '  display:flex; flex-direction:column;',
    '  background:var(--nph-ui-bg); color:var(--nph-ui-text);',
    '  border:1px solid var(--nph-ui-border); border-radius:var(--nph-ui-radius);',
    '  box-shadow:0 4px 16px rgba(0,0,0,.4);',
    '  font:11px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;',
    '  text-align:left;',
    '}',
    '.nph-sdbb-popover * { box-sizing:border-box; }',
    '.nph-sdbb-popover .nph-sdbb-popover-search { padding:6px 8px;',
    '  border-bottom:1px solid var(--nph-ui-separator); }',
    '.nph-sdbb-popover .nph-sdbb-popover-search input {',
    '  width:100%; box-sizing:border-box; font:inherit; padding:3px 6px;',
    '  background:var(--nph-ui-bg); color:var(--nph-ui-text);',
    '  border:1px solid var(--nph-ui-border); border-radius:3px;',
    '}',
    '.nph-sdbb-popover .nph-sdbb-popover-actions { display:flex; gap:8px;',
    '  padding:4px 8px; border-bottom:1px solid var(--nph-ui-separator); }',
    '.nph-sdbb-popover .nph-sdbb-popover-actions button {',
    '  background:none; border:none; color:var(--nph-ui-border);',
    '  cursor:pointer; padding:2px 4px; font:inherit; font-size:10px;',
    '}',
    '.nph-sdbb-popover .nph-sdbb-popover-actions button:hover { text-decoration:underline; }',
    '.nph-sdbb-popover .nph-sdbb-popover-list { overflow-y:auto; flex:1; }',
    '.nph-sdbb-popover .nph-sdbb-popover-item {',
    '  display:flex; align-items:center; gap:6px;',
    '  padding:3px 8px; margin:0;',
    '  cursor:pointer; user-select:none; text-align:left;',
    '  font:inherit; color:var(--nph-ui-text);',
    '}',
    '.nph-sdbb-popover .nph-sdbb-popover-item:hover { background:var(--nph-ui-bg-hover); }',
    '.nph-sdbb-popover .nph-sdbb-popover-item input { margin:0; flex:0 0 auto; }',
    '.nph-sdbb-popover .nph-sdbb-popover-item span { flex:1; min-width:0;',
    '  overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }',
    '.nph-sdbb-popover .nph-sdbb-popover-item .nph-sdbb-popover-count {',
    '  flex:0 0 auto; color:var(--nph-ui-text-dim); font-size:10px;',
    '  font-variant-numeric:tabular-nums; padding-left:6px;',
    '}',
    '.nph-sdbb-chip {',
    '  display:inline-block; padding:0 5px; font-size:9px; font-weight:600;',
    '  line-height:1.5; border-radius:8px;',
    '  background:var(--nph-ui-bg); color:var(--nph-ui-text-dim);',
    '  border:1px solid var(--nph-ui-border);',
    '}',

    // ── Always-visible bulk controls ────────────────────────────────────
    // Every row carries a checkbox + (− N +) qty stepper on the left rail.
    // Qty drives both the bulk submit (when row is checked) AND the
    // row's right-click actions (regardless of check state). The footer
    // action bar appears whenever at least one row is checked.
    // Fixed width so the row's bulk controls take a known slot the
    // header's master checkbox spacer can mirror exactly. Recompute when
    // adjusting the stepper button / qty input sizes below.
    // 13 (chk) + 3 (chk margin) + 2 (gap) + 18 (−) + 2 (gap) + 32 (input)
    // + 2 (gap) + 18 (+) + 6 (right padding) = 96px.
    '.nph-sdbb-bulk-cell {',
    '  display:inline-flex; align-items:center; gap:2px;',
    '  flex:0 0 96px; width:96px; padding-right:6px;',
    '  box-sizing:border-box;',
    '}',
    // Header variant: same width, master checkbox only.
    '.nph-sdbb-bulk-cell-head {',
    '  display:inline-flex; align-items:center;',
    '  flex:0 0 96px; width:96px; padding-right:6px;',
    '  box-sizing:border-box;',
    '}',
    '.nph-sdbb-bulk-cell-head .nph-sdbb-bulk-chk { margin-left:0; }',
    '.nph-sdbb-bulk-chk {',
    '  margin:0 3px 0 0; cursor:pointer; width:13px; height:13px;',
    '  accent-color: var(--nph-ui-window-header-bg);',
    '}',
    // The qty stepper (input + −/+ buttons) is the shared NPH.ui.stepper
    // component (.nph-ui-stepper*), styled + native-spinner-hidden by
    // lib/ui/components/stepper.user.js. No bespoke qty/step CSS lives here.
    // Subtle row highlight when selected for a bulk action — strong enough
    // to scan but not so loud it competes with the pending / expanded states.
    '.nph-sdbb-row.is-bulk-selected {',
    '  background:var(--nph-ui-bg-hover);',
    '  box-shadow:inset 3px 0 0 var(--nph-ui-window-header-bg);',
    '}',
    '.nph-sdbb-row.is-bulk-selected .nph-sdbb-row-head:hover {',
    '  background:var(--nph-ui-bg-hover);',
    '}',

    // Footer action bar — replaces the regular footer's stats line when
    // bulk-mode has a selection. Lives at the bottom of the panel body
    // alongside the existing footer container.
    '.nph-sdbb-bulk-bar {',
    '  flex:0 0 auto; display:flex; align-items:center; gap:8px;',
    '  padding:6px 12px; font-size:11px;',
    '  border-top:1px solid var(--nph-ui-border);',
    '  background:var(--nph-ui-bg-hover); color:var(--nph-ui-text);',
    '}',
    // Three-region layout: left (count) + center (action) + right (submit).
    // Equal spacers flanking the center cluster keep the action picker
    // visually centered regardless of how wide the side clusters get.
    '.nph-sdbb-bulk-bar .nph-sdbb-bulk-side {',
    '  display:flex; align-items:center; gap:6px;',
    '}',
    '.nph-sdbb-bulk-bar .nph-sdbb-bulk-side-right { justify-content:flex-end; }',
    '.nph-sdbb-bulk-bar .nph-sdbb-bulk-center {',
    '  display:inline-flex; align-items:center; gap:6px;',
    '  white-space:nowrap;',
    '}',
    '.nph-sdbb-bulk-bar .nph-sdbb-bulk-count {',
    '  font-weight:700; color:var(--nph-ui-window-header-bg);',
    '  font-variant-numeric:tabular-nums;',
    '}',
    '.nph-sdbb-bulk-bar select.nph-sdbb-bulk-action {',
    '  font-size:11px; padding:3px 8px;',
    '  background:var(--nph-ui-bg); color:var(--nph-ui-text);',
    '  border:1px solid var(--nph-ui-border); border-radius:3px;',
    '}',
    '.nph-sdbb-bulk-bar .nph-sdbb-bulk-spacer { flex:1; }',
    // Submit gets a pill-rounded shape (matches the toolbar pills' radius)
    // with the accent fill for visual weight — it\'s the primary CTA.
    '.nph-sdbb-bulk-bar .nph-sdbb-bulk-submit {',
    '  font-size:11px; font-weight:700;',
    '  padding:4px 14px; cursor:pointer;',
    '  background:var(--nph-ui-window-header-bg); color:var(--nph-ui-bg);',
    '  border:1px solid var(--nph-ui-window-header-bg); border-radius:16px;',
    '  transition:filter .15s, opacity .15s;',
    '}',
    '.nph-sdbb-bulk-bar .nph-sdbb-bulk-submit:hover:not(:disabled) {',
    '  filter:brightness(.92);',
    '}',
    '.nph-sdbb-bulk-bar .nph-sdbb-bulk-submit:disabled {',
    '  opacity:.45; cursor:not-allowed;',
    '}',

    // ── Action / Neofriend / Auction dialogs ────────────────────────────
    // Shared styling so the three popups feel like part of the SDB panel
    // (matching the toolbar's tight label / 11px field / pill-ish button
    // aesthetic) instead of generic grey form scaffolding.
    '.nph-sdbb-dialog {',
    '  padding:14px; color:var(--nph-ui-text);',
    '  font:12px Calibri,Arial,sans-serif;',
    '}',
    '.nph-sdbb-dialog-row { display:block; margin-bottom:10px; }',
    '.nph-sdbb-dialog-label {',
    '  display:block; margin-bottom:3px;',
    '  font-size:10px; text-transform:uppercase; letter-spacing:.05em;',
    '  color:var(--nph-ui-text-dim);',
    '}',
    // Dialog inputs/selects use the framework component classes (.nph-ui-input /
    // .nph-ui-select); we only force full-width to fill the dialog rows (the
    // narrow qty input overrides this with an inline width).
    '.nph-sdbb-dialog .nph-ui-input,',
    '.nph-sdbb-dialog .nph-ui-select { display:block; width:100%; box-sizing:border-box; }',
    '.nph-sdbb-dialog-checkbox-row {',
    '  display:flex; align-items:center; gap:8px; margin:10px 0 14px;',
    '  font-size:12px; color:var(--nph-ui-text);',
    '}',
    '.nph-sdbb-dialog-item-card {',
    '  text-align:center; margin-bottom:14px;',
    '  padding-bottom:12px; border-bottom:1px solid var(--nph-ui-separator);',
    '}',
    '.nph-sdbb-dialog-item-img {',
    '  width:96px; height:96px; object-fit:contain; display:block;',
    '  margin:0 auto;',
    '  background:var(--nph-ui-bg); border:1px solid var(--nph-ui-border);',
    '  border-radius:4px;',
    '}',
    // Header-styled item name; spacing from the image lives here (margin-top)
    // rather than on the image, so the gap belongs to the heading.
    '.nph-sdbb-dialog-item-name {',
    '  margin-top:10px;',
    '  font-family:var(--nph-ui-font-display); font-weight:600;',
    '  font-size:var(--nph-ui-fs-2xl); letter-spacing:.02em;',
    '  color:var(--nph-ui-text-hover, var(--nph-ui-text));',
    '}',
    '.nph-sdbb-dialog-item-qty {',
    '  font-size:11px; color:var(--nph-ui-text-dim); margin-top:2px;',
    '}',
    // Make the `hidden` attribute actually hide — the dialog\'s display:grid /
    // display:block class rules otherwise override the UA [hidden] style, which
    // left the pet grid + qty row always visible regardless of the JS toggle.
    '.nph-sdbb-dialog [hidden] { display:none !important; }',
    // Pet grid for grouped pet actions (Read to / Equip / …). Scrollable so a
    // player with many pets stays in a compact area instead of a huge dropdown.
    '.nph-sdbb-pet-grid {',
    '  display:grid; grid-template-columns:repeat(auto-fill, minmax(100px, 1fr));',
    '  gap:6px; max-height:280px; overflow-y:auto;',
    '  margin:4px 0 12px; padding:6px;',
    '  background:var(--nph-ui-bg-hover); border:1px solid var(--nph-ui-border); border-radius:4px;',
    '}',
    '.nph-sdbb-pet-cell {',
    '  display:flex; flex-direction:column; align-items:center; gap:5px;',
    '  padding:8px 5px; cursor:pointer; text-align:center;',
    '  background:var(--nph-ui-bg); color:var(--nph-ui-text);',
    '  border:1px solid var(--nph-ui-border); border-radius:4px;',
    '  font:600 11px Calibri,Arial,sans-serif;',
    '}',
    '.nph-sdbb-pet-cell:hover { background:var(--nph-ui-bg-hover); border-color:var(--nph-ui-text-muted, var(--nph-ui-text-dim)); }',
    '.nph-sdbb-pet-cell.is-selected {',
    '  border-color:var(--nph-ui-window-header-bg);',
    '  box-shadow:inset 0 0 0 1px var(--nph-ui-window-header-bg);',
    '  background:var(--nph-ui-bg-hover);',
    '}',
    '.nph-sdbb-pet-img {',
    '  width:80px; height:80px; object-fit:contain; border-radius:3px;',
    '  background:var(--nph-ui-bg-hover); box-sizing:border-box;',
    '}',
    '.nph-sdbb-pet-img-ph {',
    '  display:flex; align-items:center; justify-content:center;',
    '  color:var(--nph-ui-text-dim); font-size:26px; border:1px solid var(--nph-ui-border);',
    '}',
    '.nph-sdbb-pet-name { width:100%; line-height:1.2; word-break:break-word; }',
    '.nph-sdbb-dialog-summary {',
    '  font-size:11px; color:var(--nph-ui-text); line-height:1.5;',
    '  background:var(--nph-ui-bg); border:1px solid var(--nph-ui-border);',
    '  border-radius:3px; padding:8px 10px; margin:6px 0 14px;',
    '}',
    '.nph-sdbb-dialog-summary b { color:var(--nph-ui-text); }',
    // Neofriend picker — single-select. Click a name (or type one); long
    // neofriend lists are searchable by name via the filter box.
    '.nph-sdbb-dialog-nf-filter { margin-bottom:4px; }',
    '.nph-sdbb-dialog-nf-list {',
    '  margin:0; padding:0; list-style:none;',
    '  max-height:160px; overflow-y:auto;',
    '  background:var(--nph-ui-bg-hover); border:1px solid var(--nph-ui-border);',
    '  border-radius:3px;',
    '}',
    '.nph-sdbb-dialog-nf-list li { display:block; }',
    '.nph-sdbb-dialog-nf-list li[hidden] { display:none; }',
    '.nph-sdbb-dialog-nf-pick {',
    '  display:block; width:100%; text-align:left;',
    '  padding:4px 8px; cursor:pointer; background:transparent;',
    '  border:0; border-bottom:1px solid var(--nph-ui-separator);',
    '  font-size:11px; color:var(--nph-ui-text); font:inherit;',
    '}',
    '.nph-sdbb-dialog-nf-list li:last-child .nph-sdbb-dialog-nf-pick { border-bottom:none; }',
    '.nph-sdbb-dialog-nf-pick:hover { background:var(--nph-ui-bg); }',
    '.nph-sdbb-dialog-nf-pick.is-selected {',
    '  background:var(--nph-ui-accent,#3498db); color:#fff; font-weight:bold;',
    '}',
    '.nph-sdbb-dialog-nf-empty {',
    '  padding:8px 10px; font-size:11px; font-style:italic;',
    '  color:var(--nph-ui-text-dim);',
    '  background:var(--nph-ui-bg); border:1px solid var(--nph-ui-border);',
    '  border-radius:3px;',
    '}',
    '.nph-sdbb-dialog-nf-noresults {',
    '  padding:8px 10px; font-size:11px; font-style:italic;',
    '  color:var(--nph-ui-text-dim); text-align:center;',
    '}',
    '.nph-sdbb-dialog-footer {',
    '  display:flex; gap:8px; justify-content:flex-end;',
    '  margin-top:6px; padding-top:12px;',
    '  border-top:1px solid var(--nph-ui-separator);',
    '}',
    // Dialog buttons now use the framework component classes (.nph-ui-btn /
    // .nph-ui-btn-primary) — no bespoke button CSS.

    // ── Analytics dashboard (in-panel view) ──────────────────────────────
    // Lives inside .nph-sdbb-scroll; the scroll container handles overflow.
    '.nph-sdbb-anl-scroll { padding:0; }',
    '.nph-sdb-anl { padding:14px; font-size:12px; color:var(--nph-ui-text); box-sizing:border-box; text-align:left; }',
    '.nph-sdb-anl b { font-family:var(--nph-ui-font-body-bold); font-weight:normal; }',

    // KPI grid + tiles (built on .nph-ui-grid / .nph-ui-card). Fixed 4-up
    // grid (no dynamic minmax sizing); collapses to 2-up on narrow widths.
    '.nph-sdb-anl-kpis { grid-template-columns:repeat(4, minmax(0, 1fr)); }',
    '@media (max-width:560px) { .nph-sdb-anl-kpis { grid-template-columns:repeat(2, minmax(0, 1fr)); } }',
    '.nph-sdb-anl-kpi { padding:10px 12px; display:flex; flex-direction:column; gap:2px; }',
    '.nph-sdb-anl-kpi-label { font-size:10px; text-transform:uppercase; letter-spacing:.05em; color:var(--nph-ui-text-dim); }',
    '.nph-sdb-anl-kpi-value { font-size:var(--nph-ui-fs-xl); font-family:var(--nph-ui-font-body-bold); color:var(--nph-ui-color-success); line-height:1.2; }',
    '.nph-sdb-anl-kpi-sub { font-size:10px; color:var(--nph-ui-text-dim); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }',

    // Section cards
    '.nph-sdb-anl-card { padding:12px 14px; }',
    '.nph-sdb-anl-card-h { font-size:var(--nph-ui-fs-xl); margin-bottom:8px; color:var(--nph-ui-text-hover, var(--nph-ui-text)); }',
    '.nph-sdb-anl-subh { font-size:10px; text-transform:uppercase; letter-spacing:.05em; color:var(--nph-ui-text-dim); margin:10px 0 4px; }',

    // Breakdown bar rows
    '.nph-sdb-anl-cat-row { display:grid; grid-template-columns:minmax(64px, 96px) 1fr auto auto; gap:8px; align-items:center; padding:3px 0; font-size:11px; }',
    '.nph-sdb-anl-cat-name { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; text-align:left; }',
    '.nph-sdb-anl-bar-wrap { display:block; background:var(--nph-ui-bg); border-radius:3px; height:10px; overflow:hidden; min-width:24px; }',
    '.nph-sdb-anl-bar { display:block; height:100%; background:linear-gradient(90deg, var(--nph-ui-window-header-bg), var(--nph-ui-color-success)); border-radius:3px; }',
    '.nph-sdb-anl-cat-val { text-align:right; font-family:var(--nph-ui-font-body-bold); color:var(--nph-ui-color-success); white-space:nowrap; }',
    '.nph-sdb-anl-cat-count { text-align:right; color:var(--nph-ui-text-dim); white-space:nowrap; min-width:28px; }',

    // Value distribution buckets
    '.nph-sdb-anl-bucket-row { display:grid; grid-template-columns:88px 1fr 56px; gap:8px; align-items:center; padding:3px 0; font-size:11px; }',
    '.nph-sdb-anl-bucket-label { color:var(--nph-ui-text-dim); font-variant-numeric:tabular-nums; text-align:left; }',
    '.nph-sdb-anl-bucket-bar-wrap { display:block; }',
    '.nph-sdb-anl-bucket-bar { display:block; background:var(--nph-ui-window-header-bg); height:14px; border-radius:3px; min-width:2px; }',
    '.nph-sdb-anl-bucket-count { text-align:right; font-family:var(--nph-ui-font-body-bold); }',
    '.nph-sdb-anl-pareto { margin-top:10px; padding:8px 10px; background:var(--nph-ui-bg-hover); border-left:3px solid var(--nph-ui-window-header-bg); border-radius:4px; font-size:11px; line-height:1.5; text-align:left; }',

    // Quantity / overstock summary line
    '.nph-sdb-anl-qsummary { display:flex; gap:14px; flex-wrap:wrap; font-size:11px; color:var(--nph-ui-text-dim); margin-bottom:4px; }',
    '.nph-sdb-anl-qsummary b { color:var(--nph-ui-color-success); font-size:var(--nph-ui-fs-lg); }',

    // Section grid: 2 columns by default; cards tagged .nph-sdb-anl-span2
    // stretch the full width. Collapses to a single column on narrow widths.
    '.nph-sdb-anl-sections { display:grid; grid-template-columns:1fr 1fr; gap:14px; align-items:start; }',
    '.nph-sdb-anl-span2 { grid-column:1 / -1; }',
    '@media (max-width:680px) { .nph-sdb-anl-sections { grid-template-columns:1fr; } }',

    // Top / biggest-stack item rows
    '.nph-sdb-anl-top-row { display:flex; align-items:center; gap:8px; padding:4px 0; border-bottom:1px solid var(--nph-ui-separator); }',
    '.nph-sdb-anl-top-row:last-child { border-bottom:none; }',
    '.nph-sdb-anl-top-rank { color:var(--nph-ui-text-dim); width:20px; text-align:right; font-variant-numeric:tabular-nums; }',
    '.nph-sdb-anl-top-img { width:28px; height:28px; flex:0 0 28px; display:flex; align-items:center; justify-content:center; }',
    '.nph-sdb-anl-top-img img { max-width:28px; max-height:28px; }',
    '.nph-sdb-anl-top-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }',
    '.nph-sdb-anl-top-name a { color:var(--nph-ui-text); text-decoration:none; }',
    '.nph-sdb-anl-top-name a:hover { text-decoration:underline; }',
    '.nph-sdb-anl-top-qty { color:var(--nph-ui-text-dim); font-size:10px; }',
    '.nph-sdb-anl-top-val { font-family:var(--nph-ui-font-body-bold); color:var(--nph-ui-color-success); white-space:nowrap; }',

    // Export card (full-width): note on the left, button on the right
    '.nph-sdb-anl-export-row { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }',
    '.nph-sdb-anl-export-note { font-size:11px; margin:0; }',

    // Filter-impact strip above the KPIs
    '.nph-sdb-anl-filter-strip { font-size:11px; color:var(--nph-ui-text-dim); padding:6px 10px; background:var(--nph-ui-bg-hover); border:1px solid var(--nph-ui-border); border-radius:6px; }',
    '.nph-sdb-anl-filter-strip b { color:var(--nph-ui-text); }',
    '.nph-sdb-anl-filter-strip code { font-family:monospace; font-size:11px; background:var(--nph-ui-bg); padding:1px 4px; border-radius:3px; border:1px solid var(--nph-ui-border); color:var(--nph-ui-text); }',
  ].join('\n'));

  // ─── Storage Read ───────────────────────────────────────────────────────────
  // loadInventory() already defined above by the tracker section.

  // Custom tags — separate storage key so they survive an SDB inventory clear.
  function loadTags() {
    try { return JSON.parse(localStorage.getItem(TAGS_KEY)) || {}; }
    catch { return {}; }
  }
  function saveTags(tags) {
    localStorage.setItem(TAGS_KEY, JSON.stringify(tags));
  }
  function getTagsFor(name) {
    return tagsByName[name.toLowerCase()] || [];
  }
  function setTagsFor(name, list) {
    const k = name.toLowerCase();
    if (!list || list.length === 0) delete tagsByName[k];
    else tagsByName[k] = list.slice().sort();
    saveTags(tagsByName);
  }
  function allKnownTags() {
    const set = new Set();
    for (const list of Object.values(tagsByName)) {
      for (const t of list) set.add(t);
    }
    return [...set].sort();
  }

  // Saved views — bundles of {search, category, tag, sort}.
  function loadViews() {
    try { return JSON.parse(localStorage.getItem(VIEWS_KEY)) || {}; }
    catch { return {}; }
  }
  function saveViews(views) {
    localStorage.setItem(VIEWS_KEY, JSON.stringify(views));
  }

  // ─── Panel State ────────────────────────────────────────────────────────────

  let panelWin = null;
  // Sort state. `key` is one of: name | qty | category | rarity | price | stack.
  // `dir` is 'asc' or 'desc'. Headers cycle asc → desc → asc on repeated clicks.
  let currentSort = { key: 'name', dir: 'asc' };
  let currentSearch = '';       // single source of truth for search/filter syntax
  let currentTag = '';          // tag filter, '' = all
  let currentView = '';         // name of currently-loaded saved view (informational only)

  // Always-visible bulk controls. Each row carries a checkbox + qty
  // stepper (- N +); the qty persists across re-renders independent of
  // selection state, so right-click actions can use the same number the
  // user just adjusted. "Bulk mode" is implicit: the action bar appears
  // whenever ≥1 row is checked. submittingBulk locks the UI while the
  // bulk action is in flight so re-clicks don't double-queue.
  const bulkSelection = new Set();       // rowKey
  const rowQtyByKey = new Map();         // rowKey → number (last-set qty)
  let bulkAction = 'inventory';
  let submittingBulk = false;

  // Bulk-bar actions contributed by add-ons (mirrors the per-row
  // `extraRowActions` registry). The base ships none — the universal moves
  // are hardcoded; this is purely a seam for add-ons (e.g. the power patch's
  // "Give Selected to Neofriends"). Each def: { value, label, handler(ctx) }.
  // The dropdown renders an option after the universal actions; on submit the
  // matching value dispatches to handler(ctx) with the selected entries and
  // lifecycle helpers, and the handler owns the rest of the flow.
  const bulkActions = [];
  function registerBulkAction(def) {
    if (!def || typeof def.value !== 'string' || typeof def.handler !== 'function') return false;
    if (bulkActions.some(a => a.value === def.value)) return false;
    bulkActions.push({
      value: def.value,
      label: def.label ? String(def.label) : def.value,
      handler: def.handler,
    });
    return true;
  }

  function getRowQty(k, maxQty) {
    const max = Math.max(1, parseInt(maxQty, 10) || 1);
    const v = rowQtyByKey.get(k);
    if (typeof v !== 'number' || v < 1) return 1;
    return Math.min(v, max);
  }

  function setRowQty(k, v, maxQty) {
    const max = Math.max(1, parseInt(maxQty, 10) || 1);
    let n = parseInt(v, 10);
    if (isNaN(n) || n < 1) n = 1;
    if (n > max) n = max;
    rowQtyByKey.set(k, n);
    return n;
  }

  // Sync a live row's qty input value + the disabled state of its −/+
  // buttons after the row's qty changes. Mutates the existing DOM in
  // place so we don't re-render (preserves focus + caret).
  function updateRowStepperUI(target, qty, max) {
    if (!target) return;
    const input = target.querySelector('[data-sdbb-bulk-qty]');
    if (input && input.value !== String(qty)) input.value = String(qty);
    syncStepperButtons(target, qty, max);
  }
  function syncStepperButtons(target, qty, max) {
    if (!target) return;
    const dec = target.querySelector('[data-sdbb-bulk-dec]');
    const inc = target.querySelector('[data-sdbb-bulk-inc]');
    if (dec) dec.disabled = qty <= 1;
    if (inc) inc.disabled = qty >= max;
  }

  // Surgical update — toggle a row's selection without re-rendering the
  // panel. Re-rendering would re-mount every visible row's <img>, which
  // makes item-annotations re-scan each one. The only DOM that actually
  // changes when you tick a checkbox is: this row's class + checkbox,
  // the header master checkbox state, and the footer bulk action bar.
  function setBulkSelection(target, on) {
    if (!target) return;
    const k = target.dataset.key;
    if (!k) return;
    if (on) {
      bulkSelection.add(k);
      if (!rowQtyByKey.has(k)) rowQtyByKey.set(k, 1);
    } else {
      bulkSelection.delete(k);
    }
    target.classList.toggle('is-bulk-selected', on);
    const chk = target.querySelector('[data-sdbb-bulk-chk]');
    if (chk && chk.checked !== on) chk.checked = on;
    refreshMasterCheckboxDom();
    refreshBulkBarDom();
  }

  // Select all currently-visible rows. Same surgical treatment — for
  // every row currently in the DOM, flip its state in place; rows outside
  // the virtualized window keep their selection in the Set and will render
  // correctly the next time they're scrolled in.
  function selectAllVisible() {
    if (!virtState || !virtState.rows) return;
    for (const r of virtState.rows) {
      const k = rowKey(r);
      bulkSelection.add(k);
      if (!rowQtyByKey.has(k)) rowQtyByKey.set(k, 1);
    }
    if (panelWin && panelWin.bodyEl) {
      panelWin.bodyEl.querySelectorAll('.nph-sdbb-row, .nph-sdbb-grid-cell').forEach((el) => {
        const k = el.dataset.key;
        if (!k || !bulkSelection.has(k)) return;
        el.classList.add('is-bulk-selected');
        const chk = el.querySelector('[data-sdbb-bulk-chk]');
        if (chk) chk.checked = true;
      });
    }
    refreshMasterCheckboxDom();
    refreshBulkBarDom();
  }

  // Clear every selected row. Surgical update — same rationale.
  function clearBulkSelectionAndRefresh() {
    bulkSelection.clear();
    if (panelWin && panelWin.bodyEl) {
      panelWin.bodyEl.querySelectorAll('.nph-sdbb-row.is-bulk-selected, .nph-sdbb-grid-cell.is-bulk-selected').forEach((el) => {
        el.classList.remove('is-bulk-selected');
        const chk = el.querySelector('[data-sdbb-bulk-chk]');
        if (chk) chk.checked = false;
      });
    }
    refreshMasterCheckboxDom();
    refreshBulkBarDom();
  }

  // Pure: returns the bulk-bar HTML for the current selection, or empty
  // string when there's nothing selected (bar shouldn't render).
  function buildBulkBarHtml() {
    if (bulkSelection.size === 0) return '';
    const selCount = bulkSelection.size;
    let selQty = 0;
    for (const k of bulkSelection) selQty += rowQtyByKey.get(k) || 1;
    let html = '<div class="nph-sdbb-bulk-bar">';
    html += '<div class="nph-sdbb-bulk-side">';
    html += '<span class="nph-sdbb-bulk-count">' + selCount + '</span>';
    html += '<span>selected · qty <b data-sdbb-bulk-totalqty>' + selQty + '</b></span>';
    html += '</div>';
    html += '<span class="nph-sdbb-bulk-spacer"></span>';
    html += '<label class="nph-sdbb-bulk-center">Action:'
      + ' <select class="nph-sdbb-bulk-action" data-sdbb-bulk-action'
      + (submittingBulk ? ' disabled' : '') + '>';
    for (const a of UNIVERSAL_ACTIONS) {
      html += '<option value="' + escapeAttr(a.value) + '"'
        + (bulkAction === a.value ? ' selected' : '') + '>'
        + escapeHtml(a.label) + '</option>';
    }
    // Add-on bulk actions (e.g. the power patch's "Give Selected to Neofriends").
    for (const b of bulkActions) {
      html += '<option value="' + escapeAttr(b.value) + '"'
        + (bulkAction === b.value ? ' selected' : '') + '>'
        + escapeHtml(b.label) + '</option>';
    }
    html += '</select></label>';
    html += '<span class="nph-sdbb-bulk-spacer"></span>';
    html += '<div class="nph-sdbb-bulk-side nph-sdbb-bulk-side-right">';
    html += '<button class="nph-sdbb-bulk-submit" data-sdbb-bulk-submit'
      + (submittingBulk ? ' disabled' : '') + '>'
      + (submittingBulk ? 'Submitting…' : ('Submit (' + selCount + ')'))
      + '</button>';
    html += '</div>';
    html += '</div>';
    return html;
  }

  // Parse a single-root HTML string into an Element (used so we can do
  // node-level replaceWith without re-parsing the rest of the panel).
  function htmlToElement(html) {
    const t = document.createElement('template');
    t.innerHTML = String(html || '').trim();
    return t.content.firstElementChild;
  }

  // Insert, replace, or remove the bulk bar to match current selection
  // state. Rebinds handlers after a swap so they're live on the new DOM.
  function refreshBulkBarDom() {
    if (!panelWin || !panelWin.bodyEl) return;
    const root = panelWin.bodyEl;
    const existing = root.querySelector('.nph-sdbb-bulk-bar');
    const html = buildBulkBarHtml();
    if (!html) {
      if (existing) existing.remove();
      return;
    }
    const node = htmlToElement(html);
    if (existing) existing.replaceWith(node);
    else {
      const footer = root.querySelector('.nph-sdbb-footer');
      if (footer) footer.insertAdjacentElement('afterend', node);
      else root.appendChild(node);
    }
    bindBulkBarHandlers(root);
  }

  // (Re)bind bulk-bar controls. Idempotent — called both on full render
  // and after surgical bar swaps.
  function bindBulkBarHandlers(root) {
    const bulkActionSel = root.querySelector('[data-sdbb-bulk-action]');
    if (bulkActionSel) {
      bulkActionSel.addEventListener('change', () => {
        bulkAction = bulkActionSel.value;
      });
    }
    const bulkSubmitBtn = root.querySelector('[data-sdbb-bulk-submit]');
    if (bulkSubmitBtn) {
      bulkSubmitBtn.addEventListener('click', () => submitBulkSelection());
    }
  }

  // Update the header master checkbox to reflect current selection-vs-
  // visible state. Mutates just the existing input's attrs — no remount.
  function refreshMasterCheckboxDom() {
    if (!panelWin || !panelWin.bodyEl) return;
    const master = panelWin.bodyEl.querySelector('[data-sdbb-bulk-master]');
    if (!master) return;
    const visibleKeys = (virtState && Array.isArray(virtState.rows))
      ? virtState.rows.map(rowKey) : [];
    let visibleSelected = 0;
    for (const k of visibleKeys) if (bulkSelection.has(k)) visibleSelected++;
    const allChecked = visibleKeys.length > 0 && visibleSelected === visibleKeys.length;
    const someChecked = visibleSelected > 0 && !allChecked;
    master.checked = allChecked;
    master.indeterminate = someChecked;
    master.disabled = visibleKeys.length === 0;
    master.title = bulkSelection.size > 0
      ? 'Click to clear ' + bulkSelection.size + ' selected'
      : (visibleKeys.length > 0
          ? 'Click to select all ' + visibleKeys.length + ' visible'
          : 'No rows visible');
  }

  // Update the bulk-bar's "N selected · qty M" counts without re-rendering
  // the whole panel. Used by the qty input's `input` event so typing a new
  // qty doesn't clobber the input's focus / cursor position.
  function updateBulkBarCounts() {
    if (!panelWin || !panelWin.bodyEl) return;
    const countEl = panelWin.bodyEl.querySelector('.nph-sdbb-bulk-count');
    if (!countEl) return;
    let selQty = 0;
    for (const k of bulkSelection) selQty += rowQtyByKey.get(k) || 1;
    countEl.textContent = String(bulkSelection.size);
    const qtyB = panelWin.bodyEl.querySelector('.nph-sdbb-bulk-bar [data-sdbb-bulk-totalqty]');
    if (qtyB) qtyB.textContent = String(selQty);
    const submitBtn = panelWin.bodyEl.querySelector('[data-sdbb-bulk-submit]');
    if (submitBtn && !submittingBulk) submitBtn.textContent = 'Submit (' + bulkSelection.size + ')';
  }

  // Submit the current bulk selection via NPH.sdb.action(). Locks the UI
  // while in flight, then clears the selection and re-renders against
  // the updated local cache.
  async function submitBulkSelection() {
    if (submittingBulk) return;
    if (bulkSelection.size === 0) return;
    const action = bulkAction;
    const cacheItems = cache && cache.items ? cache.items : [];
    const entries = [];
    for (const k of bulkSelection) {
      const item = cacheItems.find(x => rowKey(x) === k);
      if (!item) continue;
      const qty = getRowQty(k, item.qty);
      entries.push({ name: item.name, qty, itemId: item.id || 0 });
    }
    if (entries.length === 0) return;

    // Add-on bulk action: hand the selection + lifecycle helpers to the
    // handler and let it own the flow (it may pop a dialog first, so we do
    // NOT lock the UI or clear the selection here — the handler does, via
    // ctx, only once it actually proceeds).
    const customBulk = bulkActions.find(b => b.value === action);
    if (customBulk) {
      const keys = entries.map(e => String(e.name || '').toLowerCase() + '#' + (e.itemId || 0));
      try {
        customBulk.handler({
          entries: entries.map(e => ({ name: e.name, qty: e.qty, itemId: e.itemId })),
          setPending: (on) => { setRowsPending(keys, !!on); renderPanel(); },
          finish: () => { bulkSelection.clear(); refreshCache().then(renderPanel); },
        });
      } catch (e) {
        console.warn('[NPH SDB] bulk action handler failed:', e);
      }
      return;
    }

    submittingBulk = true;

    const totalQty = entries.reduce((s, e) => s + e.qty, 0);
    const verb = actionLabel(action);
    const summary = totalQty + ' item' + (totalQty === 1 ? '' : 's');
    const wantKey = (e) => String(e.name || '').toLowerCase() + '#' + (e.itemId || 0);
    const wantKeys = new Set(entries.map(wantKey));

    // Item art for the toast image cell. The single image advances to the item
    // currently being processed as the batch proceeds (imageFor); the initial
    // image is the first item so the queued toast isn't a bare placeholder.
    const imageByName = new Map();
    for (const e of entries) {
      const ci = getCachedItemByKey(wantKey(e));
      if (ci && ci.image) imageByName.set(String(e.name || '').toLowerCase(), ci.image);
    }
    const firstImage = entries.length ? (imageByName.get(String(entries[0].name || '').toLowerCase()) || null) : null;

    // Lock every row in the batch — desync guard parity with the per-row
    // actions that flow through runSdbAction. Cleared in the finally-arm.
    setRowsPending(wantKeys, true);
    renderPanel();

    try {
      await NPH.sdb.runWithProgress({
        summary, group: verb, source: 'sdb', totalPairs: entries.length,
        image: firstImage,
        imageFor: (r) => imageByName.get(String((r && r.name) || '').toLowerCase()) || null,
        cancelPredicate: (e) => e.action === action && wantKeys.has(wantKey(e)),
        progressMessage: (r) => r.qty + ' × ' + r.name
          + (r.ok ? ' ✓' : (r.notFound ? ' (not in SDB)' : ' ✗')),
        summarizeResults: (results) => {
          const okRs = results.filter(r => r.ok);
          const notFoundRs = results.filter(r => r.notFound);
          const failedRs = results.filter(r => !r.ok && !r.notFound);
          const okQty = okRs.reduce((s, r) => s + (r.qty || 0), 0);
          if (failedRs.length === 0 && notFoundRs.length === 0) {
            return { state: 'success', message: okQty + ' × ' + verb };
          }
          const parts = [];
          if (okQty > 0) parts.push(okQty + ' ' + verb);
          if (notFoundRs.length > 0) parts.push(notFoundRs.length + ' not in SDB');
          if (failedRs.length > 0) parts.push(failedRs.length + ' failed');
          return {
            state: failedRs.length > 0 ? 'error' : 'success',
            message: parts.join(' · '),
          };
        },
        run: (onProgress) => NPH.sdb.action(action, entries, { onProgress }),
      });
    } catch (err) {
      console.warn('[NPH SDB] bulk submit failed:', err);
    }
    setRowsPending(wantKeys, false);
    submittingBulk = false;
    bulkSelection.clear();

    await refreshCache();
    renderPanel();
  }

  // Category filter lives entirely inside `currentSearch` as a `cat:` token
  // — the popover and the toolbar button both read/write it through these
  // helpers so the search box stays canonical.
  function getSelectedCategories() {
    const m = currentSearch.match(/(?:^|\s)cat:("[^"]*"|\S+)/i);
    if (!m) return [];
    let v = m[1];
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    return v.split(',').map(s => s.trim()).filter(Boolean);
  }
  function setSelectedCategories(values) {
    if (!values || !values.length) {
      currentSearch = stripOperator(currentSearch, 'cat');
    } else {
      // setOperator quotes when needed — works even when values contain
      // spaces (e.g. "Battle Magic"), because comma-joining produces a
      // single token that the tokenizer keeps intact under quotes.
      setOperator('cat', values.join(','));
      return; // setOperator already calls renderPanel
    }
    currentView = '';
    renderPanel();
  }

  // Session-cached snapshot of decorated items + lookup keys. Populated once
  // by refreshCache() on panel open and after a remove completes; renders
  // filter/sort over this in-memory array instead of hitting IndexedDB on
  // every keystroke.
  let cache = null;
  let tagsByName = loadTags();

  // Rows currently mid-action (remove iframe in flight) — locked from
  // further interaction until finish() unwinds. Survives re-renders.
  const pendingKeys = new Set();
  function rowKey(it) {
    return (it.name || '').toLowerCase() + '#' + (it.id || 0);
  }

  // Most recent tag the user added via Edit tags…  Lives in memory only so
  // a fresh panel session starts clean — see the row context menu's quick
  // tag/untag entry below. Updated whenever editTags() applies at least
  // one new tag.
  let lastTag = '';

  // ─── Virtualization + view mode ──────────────────────────────────────────
  // View mode controls row appearance and layout. Comfortable shows a 64×64
  // thumbnail with the item name on top and description (italic, dim) below;
  // compact is a single-line text-only row. Both use absolute-positioned
  // virtualized rows with O(n) offset computation.
  let view = (() => {
    const v = localStorage.getItem(VIEW_KEY);
    // 'analytics' is intentionally NOT restorable — it's a deliberate per-session
    // switch, so the panel always reopens on a list view.
    if (v === 'compact' || v === 'comfortable' || v === 'grid') return v;
    return 'comfortable';
  })();

  // Cached offsets/totalHeight for the current filtered list — recomputed
  // when the filtered list or view changes.
  let virtState = { rows: null, offsets: null, totalHeight: 0 };

  // Row expand/detail state (comfortable + grid expanded forms):
  //   expandedKeys         — rowKeys whose detail panel is open (survives re-render)
  //   detailHtmlByKey      — cached built detail HTML per rowKey (avoid rebuild)
  //   expandedHeightByKey  — measured expanded heights per rowKey (virt offsets)
  // Cleared when the underlying data changes so the next expand rebuilds clean.
  const expandedKeys = new Set();
  const detailHtmlByKey = new Map();
  const expandedHeightByKey = new Map();

  function rowBaseHeight() {
    return view === 'comfortable' ? ROW_H_COMFORTABLE : ROW_H_COMPACT;
  }

  // Cumulative top offsets for an array of rows. offsets[i] is the top of
  // row i; offsets[rows.length] is the total content height.
  function computeRowOffsets(rows) {
    const offsets = new Array(rows.length + 1);
    offsets[0] = 0;
    const baseH = rowBaseHeight();
    for (let i = 0; i < rows.length; i++) {
      offsets[i + 1] = offsets[i] + baseH;
    }
    return offsets;
  }

  // Returns [first, last] inclusive indices of rows whose vertical range
  // intersects [scrollTop, scrollTop+viewHeight]. Adds a small buffer above
  // and below so fast scrolls don't show blank space at the edges.
  function visibleRange(offsets, scrollTop, viewHeight) {
    const n = offsets.length - 1;
    if (n === 0) return [0, -1];
    // Binary search: first i where offsets[i+1] > scrollTop
    let lo = 0, hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (offsets[mid + 1] <= scrollTop) lo = mid + 1; else hi = mid;
    }
    const first = lo;
    // Binary search: last i where offsets[i] < scrollTop + viewHeight
    lo = first; hi = n - 1;
    const bottom = scrollTop + viewHeight;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (offsets[mid] < bottom) lo = mid; else hi = mid - 1;
    }
    const last = lo;
    const buffer = 5;
    return [Math.max(0, first - buffer), Math.min(n - 1, last + buffer)];
  }

  // Re-seeds virtState for a new filtered list, sets the phantom-host
  // height, and renders whichever rows are currently visible.
  function updateVirtualization(rows) {
    if (!panelWin) return;
    const host = panelWin.bodyEl.querySelector('[data-virt-host]');
    if (!host) return;

    // Grid view isn't virtualized — cells flow in a CSS grid (image-only
    // tiles are cheap), so render them all and let the layout handle sizing.
    if (view === 'grid') {
      virtState.rows = rows;
      virtState.offsets = null;
      virtState.totalHeight = 0;
      host.style.height = '';
      let html = '';
      for (const it of rows) html += renderGridCell(it);
      host.innerHTML = html;
      return;
    }

    const offsets = computeRowOffsets(rows);
    virtState.rows = rows;
    virtState.offsets = offsets;
    virtState.totalHeight = offsets[rows.length];
    host.style.height = virtState.totalHeight + 'px';
    renderVirtualWindow();
  }

  // Renders just the rows in the visible window into the host, replacing
  // whatever was there before. Each row is absolute-positioned at its
  // pre-computed offset.
  function renderVirtualWindow() {
    if (!panelWin || !virtState.rows) return;
    // Grid view renders all cells up front (no scroll-windowing).
    if (view === 'grid') return;
    const host = panelWin.bodyEl.querySelector('[data-virt-host]');
    const scroll = panelWin.bodyEl.querySelector('.nph-sdbb-scroll');
    if (!host || !scroll) return;

    const headerEl = panelWin.bodyEl.querySelector('.nph-sdbb-header');
    const headerH = headerEl ? headerEl.offsetHeight : 0;

    // host.offsetTop relative to scroll container — sticky header sits
    // above it in flow, so we subtract its height from scrollTop to get
    // the offset within the host.
    const scrollTop = Math.max(0, scroll.scrollTop - headerH);
    const viewH = scroll.clientHeight;
    const [first, last] = visibleRange(virtState.offsets, scrollTop, viewH);

    let html = '';
    for (let i = first; i <= last; i++) {
      html += renderRow(virtState.rows[i], virtState.offsets[i]);
    }
    host.innerHTML = html;
  }

  // ─── Data Layer ─────────────────────────────────────────────────────────────
  // The entire inventory is loaded once into `cache` on panel open. Renders
  // then filter/sort that in-memory array — keystroke search no longer hits
  // IndexedDB. refreshCache() is called again after a successful remove so
  // qty + stack value stay accurate.

  async function refreshCache() {
    const inv = loadInventory();
    const rawItems = Object.values(inv.items);
    let invDirty = false;

    // Top up the global itemdb cache for any storage entry that's still
    // missing an image / category / description — typical for items first
    // added via quickstock, where the page UI exposes none of those.
    //
    // Fetch criterion uses `field === undefined` (not just falsy) so we
    // distinguish "never written under the current schema" from "itemdb
    // returned null for this item." The first case is worth a refetch;
    // the second isn't (itemdb really doesn't have the data, refetching
    // wastes a roundtrip for the same null result).
    //
    // Bounded so a freshly-opened panel doesn't slam itemdb on a multi-
    // thousand-item inventory; the rest get filled on subsequent opens.
    if (NPH.items?.fetchItems) {
      const namesToFetch = new Set();
      for (const it of rawItems) {
        if (it.image && it.type && it.description) continue;
        const cached = await NPH.items.getItem(it.name);
        if (!cached
            || cached.image_id === undefined
            || cached.category === undefined
            || cached.description === undefined) {
          namesToFetch.add(it.name);
          if (namesToFetch.size >= 200) break;
        }
      }
      if (namesToFetch.size > 0) {
        try {
          console.log('[NPH SDB Browse] Enriching ' + namesToFetch.size
            + ' items from itemdb…');
          const records = await NPH.items.fetchItems([...namesToFetch]);
          console.log('[NPH SDB Browse] itemdb returned '
            + (records ? records.length : 0) + ' records.');
        } catch (e) {
          console.warn('[NPH SDB Browse] itemdb fetch failed:', e);
        }
      }
    }

    // One IDB read per item, batched in parallel. Done once per session
    // (or per refresh). Heavy for large inventories but only happens here.
    const decorated = await Promise.all(rawItems.map(async (it) => {
      const entry = await NPH.items.getItem(it.name);

      // Enrichment: synthesise missing storage fields from the cached
      // itemdb entry. Image URL comes from image_id; category + description
      // are now stored in the itemdb cache too (see itemDBToRecords). All
      // three back-fill the loaded inv so the next session starts with
      // them, and the dirty flag triggers a single localStorage write at
      // the end.
      const entryImage = (entry && entry.image_id)
        ? 'https://images.neopets.com/items/' + entry.image_id + '.gif'
        : '';
      if (entryImage && !it.image) { it.image = entryImage; invDirty = true; }
      if (entry && entry.category && !it.type) { it.type = entry.category; invDirty = true; }
      if (entry && entry.description && !it.description) { it.description = entry.description; invDirty = true; }

      const price = entry && entry.price ? entry.price : 0;
      const qty = it.qty || 0;
      // Numeric rarity comes from itemdb when we have it; the SDB scrape
      // captures things like "retired" / "specials" / "artifact" that don't
      // map to a number.
      const rarity = entry && typeof entry.rarity === 'number' ? entry.rarity : null;
      const rarityText = it.rarity || (entry && entry.rarity && typeof entry.rarity !== 'number' ? String(entry.rarity) : '');
      return {
        name: it.name || '',
        qty,
        id: it.id || 0,
        // Storage takes precedence for SDB-scraped fields (most authoritative
        // in their domain); itemdb fills in for items the user has only
        // seen via deposit flows that lack richer markup.
        type: it.type || (entry && entry.category) || '',
        price,
        stackValue: price * qty,
        rarity,
        rarityText,
        image: it.image || entryImage,
        description: it.description || (entry && entry.description) || '',
        slug: entry && entry.slug || '',
        saleStatus: entry && entry.saleStatus || '',
        estVal: entry && entry.estVal != null ? entry.estVal : null,
        isNC: !!(entry && entry.isNC),
        inflated: !!(entry && entry.inflated),
      };
    }));

    // Persist any backfilled image URLs so the next session starts with
    // them populated (and so non-panel readers — e.g. SDB scrape merging
    // — see the enriched data too).
    if (invDirty) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(inv)); }
      catch {}
    }

    // Build the set of distinct categories (item.type) plus a count of how
    // many items live in each — surfaced as `(N)` next to the popover
    // checkboxes so the user sees the distribution before clicking.
    const categoryCounts = {};
    for (const it of decorated) {
      if (it.type) categoryCounts[it.type] = (categoryCounts[it.type] || 0) + 1;
    }

    cache = {
      items: decorated,
      categories: Object.keys(categoryCounts).sort(),
      categoryCounts,
      totalItems: decorated.length,
      totalQty: inv.totalQty || 0,
      lastIndexed: inv.lastIndexed,
    };
  }

  // ─── Search Query Parser ────────────────────────────────────────────────────
  // Bare tokens match name/category/tag (the existing free-text behavior).
  // `key:value` tokens add typed predicates. Supported keys:
  //   name|n, cat|c, tag|t       — text contains (use quotes for spaces)
  //   r|rarity, qty|q,
  //   value|v, price|p           — numeric, supports `N`, `N-M`, `>N`,
  //                                `<N`, `>=N`, `<=N`
  // Tokens are ANDed. Examples:
  //   "books r:90-99"            → name/cat/tag matches "books" AND rarity 90-99
  //   "cat:\"Battle Magic\" qty:>5"
  //   "r:>=180"                  → retired+special tier

  function tokenize(input) {
    const re = /\s*((?:[A-Za-z]+:)?(?:"[^"]*"|\S+))/g;
    const out = [];
    let m;
    while ((m = re.exec(input))) out.push(m[1]);
    return out;
  }

  function parseNumericPredicate(raw) {
    // Returns a function (n: number|null) => boolean, or null if unparsable.
    let m;
    if ((m = raw.match(/^(>=|<=|>|<)\s*(-?\d+(?:\.\d+)?)$/))) {
      const op = m[1];
      const v = parseFloat(m[2]);
      return (n) => {
        if (n == null) return false;
        if (op === '>') return n > v;
        if (op === '<') return n < v;
        if (op === '>=') return n >= v;
        if (op === '<=') return n <= v;
        return false;
      };
    }
    if ((m = raw.match(/^(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)$/))) {
      const lo = parseFloat(m[1]);
      const hi = parseFloat(m[2]);
      return (n) => n != null && n >= lo && n <= hi;
    }
    if ((m = raw.match(/^(-?\d+(?:\.\d+)?)$/))) {
      const v = parseFloat(m[1]);
      return (n) => n === v;
    }
    return null;
  }

  const KEY_ALIASES = {
    n: 'name', name: 'name',
    e: 'exact', eq: 'exact', exact: 'exact',
    c: 'cat', cat: 'cat', category: 'cat',
    t: 'tag', tag: 'tag',
    r: 'rarity', rarity: 'rarity',
    q: 'qty', qty: 'qty', quantity: 'qty',
    v: 'value', value: 'value',
    p: 'price', price: 'price',
  };

  function parseQuery(input) {
    const predicates = [];
    if (!input || !input.trim()) return predicates;

    for (let tok of tokenize(input)) {
      // Leading `-` negates the whole token: `-bag`, `-cat:books`, etc.
      let negate = false;
      if (tok.length > 1 && tok.startsWith('-')) {
        negate = true;
        tok = tok.slice(1);
      }

      let pred = null;
      const colonIdx = tok.indexOf(':');
      if (colonIdx > 0) {
        const rawKey = tok.slice(0, colonIdx).toLowerCase();
        const key = KEY_ALIASES[rawKey];
        if (key) {
          let val = tok.slice(colonIdx + 1);
          if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
          pred = makePredicate(key, val);
        }
      }
      if (!pred) {
        let val = tok;
        if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
        pred = makeFreeTextPredicate(val);
      }

      predicates.push(negate ? ((it) => !pred(it)) : pred);
    }
    return predicates;
  }

  function makeFreeTextPredicate(raw) {
    // `|` inside a free-text token is OR. `book|map` matches name OR cat OR
    // tag containing book OR containing map.
    if (raw.includes('|')) {
      const parts = raw.split('|').map(s => s.trim()).filter(Boolean);
      if (parts.length > 1) {
        const subs = parts.map(makeFreeTextPredicate);
        return (it) => subs.some(p => p(it));
      }
    }
    const q = raw.toLowerCase();
    return (it) => {
      if (it.name.toLowerCase().includes(q)) return true;
      if (it.type && it.type.toLowerCase().includes(q)) return true;
      for (const t of getTagsFor(it.name)) if (t.toLowerCase().includes(q)) return true;
      return false;
    };
  }

  function makePredicate(key, raw) {
    // `|` at the value level OR's the alternatives — works for every key.
    // `r:>=180|<=10` matches super-rare or very-common; `tag:keep|gift`
    // matches either tag; `cat:books|foods` is equivalent to the
    // comma-separated form.
    if (raw.includes('|')) {
      const parts = raw.split('|').map(s => s.trim()).filter(Boolean);
      if (parts.length > 1) {
        const subs = parts.map(p => makePredicate(key, p));
        return (it) => subs.some(p => p(it));
      }
    }
    if (key === 'name') {
      const q = raw.toLowerCase();
      return (it) => it.name.toLowerCase().includes(q);
    }
    if (key === 'exact') {
      // Case-insensitive whole-name match. Use quotes around values with
      // spaces: `exact:"Mag Codestone"`. Pipe-separated values OR together
      // (same as other operators) so `exact:"Apple"|"Pear"` shows both.
      const q = raw.toLowerCase();
      return (it) => it.name && it.name.toLowerCase() === q;
    }
    if (key === 'cat') {
      // Comma-separated values are OR'd. Each value is a case-insensitive
      // substring match against item.type. Used by both manually-typed
      // `cat:foo,bar` and the popover (which writes a comma list whenever
      // any boxes are checked).
      const values = raw.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      if (!values.length) return () => true;
      return (it) => {
        if (!it.type) return false;
        const t = it.type.toLowerCase();
        return values.some(v => t.includes(v));
      };
    }
    if (key === 'tag') {
      const q = raw.toLowerCase();
      return (it) => getTagsFor(it.name).some(t => t.toLowerCase().includes(q));
    }
    if (key === 'rarity' || key === 'qty' || key === 'value' || key === 'price') {
      const num = parseNumericPredicate(raw);
      if (!num) return () => false; // unparsable numeric → match nothing
      const accessor =
        key === 'rarity' ? (it) => it.rarity :
        key === 'qty'    ? (it) => it.qty :
        key === 'value'  ? (it) => it.stackValue :
                           (it) => it.price;
      return (it) => num(accessor(it));
    }
    return () => true;
  }

  // Pure: applies the current filter/sort state to the cached items array.
  function applyFilters(items) {
    let out = items;

    const predicates = parseQuery(currentSearch);
    if (predicates.length) {
      out = out.filter(it => predicates.every(p => p(it)));
    }
    // (Category filtering is handled by the `cat:` predicate emitted by the
    // popover into currentSearch; no separate state to apply here.)
    if (currentTag) {
      out = out.filter(it => getTagsFor(it.name).includes(currentTag));
    }

    out = out.slice(); // don't mutate cache
    const dir = currentSort.dir === 'desc' ? -1 : 1;
    out.sort((a, b) => {
      let cmp = 0;
      switch (currentSort.key) {
        case 'qty':      cmp = a.qty - b.qty; break;
        case 'category': cmp = (a.type || '').localeCompare(b.type || ''); break;
        case 'rarity':
          // Always push null rarities to the end, regardless of direction.
          if (a.rarity == null && b.rarity == null) cmp = 0;
          else if (a.rarity == null) return 1;
          else if (b.rarity == null) return -1;
          else cmp = a.rarity - b.rarity;
          break;
        case 'price':    cmp = a.price - b.price; break;
        case 'stack':    cmp = a.stackValue - b.stackValue; break;
        case 'name':
        default:         cmp = a.name.localeCompare(b.name); break;
      }
      return cmp * dir;
    });
    return out;
  }

  // Renders a single row at an absolute top offset within the virt-host.
  // `topOffset` is the precomputed Y position; pass 0 (or omit) for legacy
  // callers, but inside virtualization we always pass the real offset.
  function renderRow(it, topOffset) {
    // Unit price and stack value as their own columns. Both always populated
    // when the item is priced — for qty=1 they're equal, but the Stack column
    // still shows the number so the columns stay aligned.
    const priceHtml = '<span class="nph-sdbb-price-unit">'
      + (it.price ? formatNP(it.price) : '') + '</span>';
    const stackHtml = '<span class="nph-sdbb-price-stack">'
      + (it.price ? formatNP(it.stackValue) : '') + '</span>';

    // Tag chips are rendered only in the expanded detail block — keeping
    // them out of the row head means the row stays a fixed height (the
    // virtualization assumes that) and the bottom border can't be pushed
    // out of view by a long chip list.
    const catHtml = '<span class="nph-sdbb-cat" title="' + escapeAttr(it.type || '') + '">'
      + escapeHtml(it.type || '') + '</span>';

    let rarityHtml = '<span class="nph-sdbb-rarity"></span>';
    if (it.rarity != null) {
      const c = rarityColor(it.rarity);
      rarityHtml = '<span class="nph-sdbb-rarity">'
        + '<span class="nph-sdbb-rarity-badge" style="background:' + c + '">'
        + 'r' + it.rarity + '</span></span>';
    }

    // Image cell only rendered in comfortable mode — emitting an <img> in
    // compact (even with display:none) leaves it in the DOM, where the
    // item-scanner script picks it up and decorates it. The header's own
    // image-cell spacer is hidden via the view class so columns still
    // line up across modes.
    // Wrap the <img> in a sizing/spacing cell so item-annotations doesn't see
    // our chrome margin attributed to the image element itself when it places
    // overlay badges. The wrapper gets the box (size, border, margin); the
    // <img> just fills it.
    let imgHtml = '';
    if (view === 'comfortable') {
      if (it.image) {
        imgHtml = '<span class="nph-sdbb-img-cell">'
          + '<img class="nph-sdbb-row-img" src="' + escapeAttr(it.image) + '" alt="" loading="lazy">'
          + '</span>';
      } else {
        imgHtml = '<span class="nph-sdbb-img-cell nph-sdbb-row-img-placeholder"'
          + ' title="No image stored">?</span>';
      }
    }

    // Comfortable view stacks the description under the name (italic, dim,
    // 2-line clamp). Compact stays single-line. The wrapper class swap is
    // handled in CSS via the view-mode class on the panel body.
    const nameCellHtml = view === 'comfortable'
      ? '<span class="nph-sdbb-name">'
        + '<span class="nph-sdbb-name-title">' + escapeHtml(it.name) + '</span>'
        + (it.description
            ? '<span class="nph-sdbb-name-desc">' + escapeHtml(it.description) + '</span>'
            : '')
        + '</span>'
      : '<span class="nph-sdbb-name">' + escapeHtml(it.name) + '</span>';

    const k = rowKey(it);
    const isPending = pendingKeys.has(k);
    const isSelected = bulkSelection.has(k);
    const rowClass = 'nph-sdbb-row'
      + (isPending ? ' is-pending' : '')
      + (isSelected ? ' is-bulk-selected' : '');
    const topStyle = (topOffset || topOffset === 0)
      ? 'top:' + topOffset + 'px;' : '';

    // Always-visible bulk controls — checkbox + (− N +) qty stepper.
    // Qty persists across re-renders via rowQtyByKey and is read by both
    // the bulk submit AND the row's right-click context menu, so adjusting
    // the stepper without checking the box still drives the qty for a
    // single-item action.
    const stepperQty = getRowQty(k, it.qty);
    // Qty stepper via the shared NPH.ui component (guarded: SDB is out-of-bundle,
    // so NPH.ui may not have loaded the stepper yet on a cold start). We keep
    // the SDB-specific data-* hooks (data-sdbb-bulk-qty / -dec / -inc) on the
    // emitted nodes so the existing delegated click/input/change handlers in
    // bindPanel still drive rowQtyByKey + clamping; the component just owns the
    // markup + native-spinner-hiding CSS.
    const stepperHtml = (NPH.ui && NPH.ui.stepperHTML)
      ? NPH.ui.stepperHTML({
          value: stepperQty,
          min: 1,
          max: it.qty,
          step: 1,
          showButtons: true,
          width: 32,
          ariaLabel: 'Quantity for action',
          dataset: {
            'data-sdbb-bulk-qty': '',
            'title': 'Quantity for action (used by Submit AND right-click actions)',
          },
        })
      : ''; // no stepper if the component isn't loaded — checkbox-only fallback
    // Stamp the SDB hooks the bulk handlers look for via closest(): the
    // component emits generic data-stepper-dec/-inc, so add the SDB aliases.
    const bulkStepperHtml = stepperHtml
      .replace('data-stepper-dec', 'data-stepper-dec data-sdbb-bulk-dec')
      .replace('data-stepper-inc', 'data-stepper-inc data-sdbb-bulk-inc');
    const bulkCellHtml = '<span class="nph-sdbb-bulk-cell" data-sdbb-bulk-cell>'
      + '<input type="checkbox" class="nph-sdbb-bulk-chk" data-sdbb-bulk-chk'
      + (isSelected ? ' checked' : '')
      + ' aria-label="Select for bulk action">'
      + bulkStepperHtml
      + '</span>';

    return '<div class="' + rowClass + '" data-name="' + escapeAttr(it.name)
      + '" data-key="' + escapeAttr(k) + '" data-qty="' + it.qty
      + '" data-id="' + (it.id || 0) + '" style="' + topStyle + '">'
      + '<div class="nph-sdbb-row-head">'
      + bulkCellHtml
      + imgHtml
      + nameCellHtml
      + catHtml
      + rarityHtml
      + '<span class="nph-sdbb-qty">' + it.qty + '</span>'
      + priceHtml
      + stackHtml
      + '<span class="nph-sdbb-row-actions">'
      +   '<button class="nph-ui-btn" data-sdbb-row-actions title="Actions for this item">Actions</button>'
      +   '<button class="nph-ui-btn nph-ui-btn-danger" data-sdbb-row-take1 title="Withdraw the dialed quantity to your inventory">Withdraw</button>'
      + '</span>'
      + '</div>'
      + '</div>';
  }

  // Grid view cell. Collapsed = image with qty badge; expanded = same
  // row-head structure as comfortable view, spanning the full grid row,
  // with the lazy detail block appended by attachDetail().
  function renderGridCell(it) {
    const k = rowKey(it);
    const isExpanded = expandedKeys.has(k);
    const isPending = pendingKeys.has(k);
    const isSelected = bulkSelection.has(k);
    const cls = 'nph-sdbb-grid-cell'
      + (isExpanded ? ' is-expanded' : '')
      + (isPending ? ' is-pending' : '')
      + (isSelected ? ' is-bulk-selected' : '');
    const dataAttrs = ' data-name="' + escapeAttr(it.name)
      + '" data-key="' + escapeAttr(k) + '" data-qty="' + it.qty + '"';

    if (isExpanded) {
      // Reuse renderRow's body content shape so CSS styling carries over
      // (image cell, name/cat/rarity/qty/price/stack). renderRow itself
      // wraps in nph-sdbb-row with absolute positioning, which doesn't
      // belong inside the grid container — so we rebuild the inner row-head
      // here directly.
      const imgInner = it.image
        ? '<img class="nph-sdbb-row-img" src="' + escapeAttr(it.image) + '" alt="" loading="lazy">'
        : '?';
      const imgCellClass = 'nph-sdbb-img-cell'
        + (it.image ? '' : ' nph-sdbb-row-img-placeholder');
      const imgHtml = '<span class="' + imgCellClass + '"'
        + (it.image ? '' : ' title="No image stored"') + '>' + imgInner + '</span>';
      const catHtml = '<span class="nph-sdbb-cat" title="' + escapeAttr(it.type || '') + '">'
        + escapeHtml(it.type || '') + '</span>';
      let rarityHtml = '<span class="nph-sdbb-rarity"></span>';
      if (it.rarity != null) {
        const c = rarityColor(it.rarity);
        rarityHtml = '<span class="nph-sdbb-rarity">'
          + '<span class="nph-sdbb-rarity-badge" style="background:' + c + '">'
          + 'r' + it.rarity + '</span></span>';
      }
      const priceHtml = '<span class="nph-sdbb-price-unit">'
        + (it.price ? formatNP(it.price) : '') + '</span>';
      const stackHtml = '<span class="nph-sdbb-price-stack">'
        + (it.price ? formatNP(it.stackValue) : '') + '</span>';

      return '<div class="' + cls + '"' + dataAttrs + '>'
        + '<div class="nph-sdbb-row-head">'
        + imgHtml
        + '<span class="nph-sdbb-name">' + escapeHtml(it.name) + '</span>'
        + catHtml
        + rarityHtml
        + '<span class="nph-sdbb-qty">' + it.qty + '</span>'
        + priceHtml
        + stackHtml
        + '</div>'
        + '</div>';
    }

    // Collapsed grid cell: image + corner qty badge.
    const imgHtml = it.image
      ? '<img class="nph-sdbb-grid-img" src="' + escapeAttr(it.image) + '" alt="" loading="lazy">'
      : '<span class="nph-sdbb-grid-img-placeholder">?</span>';
    const titleAttr = ' title="' + escapeAttr(it.name)
      + (it.qty > 1 ? ' ×' + it.qty : '') + '"';
    return '<div class="' + cls + '"' + dataAttrs + titleAttr + '>'
      + imgHtml
      + '<span class="nph-sdbb-grid-qty">' + it.qty + '</span>'
      + '</div>';
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  }
  function escapeAttr(s) { return escapeHtml(s); }

  // Mirrors the tier ramp from item-scanner.user.js so the badge here reads
  // the same as the on-page item annotations.
  function rarityColor(r) {
    if (r <= 74) return '#999';
    if (r <= 84) return '#3498db';     // uncommon
    if (r <= 89) return '#9b59b6';     // rare
    if (r <= 94) return '#e67e22';     // very rare
    if (r <= 99) return '#e74c3c';     // ultra rare
    if (r <= 110) return '#f1c40f';    // super rare
    if (r <= 179) return '#e74c3c';    // mega rare
    if (r >= 180) return '#ff69b4';    // special / retired
    return '#999';
  }

  // ─── Column Headers ─────────────────────────────────────────────────────────
  // Layout mirrors the row head exactly so columns line up. Click cycles the
  // sort direction (asc → desc), right-click opens a column filter menu.

  // Each header cell maps to the matching row cell's CSS class so widths
  // stay aligned. `op` is the search operator the right-click menu writes.
  // Column order mirrors the native SDB (image → name → type → rarity → qty),
  // with our extra price/stack columns trailing.
  const COLUMNS = [
    { key: 'name',     label: 'Name',     cellClass: 'nph-sdbb-name',        op: 'name' },
    { key: 'category', label: 'Category', cellClass: 'nph-sdbb-cat',         op: 'cat' },
    { key: 'rarity',   label: 'Rarity',   cellClass: 'nph-sdbb-rarity',      op: 'rarity' },
    { key: 'qty',      label: 'Qty',      cellClass: 'nph-sdbb-qty',         op: 'qty' },
    { key: 'price',    label: 'Price',    cellClass: 'nph-sdbb-price-unit',  op: 'price' },
    { key: 'stack',    label: 'Stack',    cellClass: 'nph-sdbb-price-stack', op: 'value' },
  ];

  // ─── Column visibility ──────────────────────────────────────────────────────
  // Name + Qty always show; the rest are hideable from the Columns dropdown.
  // Persisted as a list of HIDDEN keys; applied via CSS that hides each column's
  // shared cellClass in BOTH the header and the rows.
  const TOGGLEABLE_COLS = ['category', 'rarity', 'price', 'stack'];
  let hiddenCols = (() => {
    try {
      var arr = JSON.parse(localStorage.getItem(COLS_KEY)) || [];
      return new Set(arr.filter(function (k) { return TOGGLEABLE_COLS.indexOf(k) >= 0; }));
    } catch { return new Set(); }
  })();
  function saveHiddenCols() {
    try { localStorage.setItem(COLS_KEY, JSON.stringify(Array.from(hiddenCols))); } catch {}
  }
  function colCellClass(key) {
    const c = COLUMNS.find(x => x.key === key);
    return c ? c.cellClass : null;
  }
  let _colStyleEl = null;
  function applyColumnVisibility() {
    let css = '';
    hiddenCols.forEach(function (key) {
      const cls = colCellClass(key);
      if (cls) css += '.' + cls + ' { display:none !important; }\n';
    });
    if (!_colStyleEl) {
      _colStyleEl = document.createElement('style');
      _colStyleEl.id = 'nph-sdbb-col-style';
      (document.head || document.documentElement).appendChild(_colStyleEl);
    }
    _colStyleEl.textContent = css;
  }

  // Columns dropdown — a category-style checklist popover for the hideable cols.
  let columnsPopoverEl = null;
  function dismissColumnsPopover() {
    if (!columnsPopoverEl) return;
    columnsPopoverEl.remove();
    columnsPopoverEl = null;
    document.removeEventListener('mousedown', _columnsOutside, true);
  }
  function _columnsOutside(e) {
    if (columnsPopoverEl && !columnsPopoverEl.contains(e.target)
        && !e.target.closest('[data-sdbb-cols-toggle]')) {
      dismissColumnsPopover();
    }
  }
  function showColumnsPopover(anchor) {
    if (columnsPopoverEl) { dismissColumnsPopover(); return; }
    const pop = document.createElement('div');
    pop.className = 'nph-sdbb-popover';
    let h = '<div class="nph-sdbb-popover-list">';
    for (const key of TOGGLEABLE_COLS) {
      const col = COLUMNS.find(c => c.key === key);
      if (!col) continue;
      const visible = !hiddenCols.has(key);
      h += '<label class="nph-sdbb-popover-item">'
        + '<input type="checkbox" data-col-key="' + key + '"' + (visible ? ' checked' : '') + '>'
        + '<span>' + escapeHtml(col.label) + '</span>'
        + '</label>';
    }
    h += '</div>';
    pop.innerHTML = h;
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.min(r.left, window.innerWidth - 200) + 'px';
    pop.style.top = (r.bottom + 4) + 'px';
    columnsPopoverEl = pop;
    pop.addEventListener('change', (e) => {
      const cb = e.target.closest('[data-col-key]');
      if (!cb) return;
      const key = cb.dataset.colKey;
      if (cb.checked) hiddenCols.delete(key); else hiddenCols.add(key);
      saveHiddenCols();
      applyColumnVisibility();
      const btn = panelWin && panelWin.bodyEl.querySelector('[data-sdbb-cols-toggle]');
      if (btn) btn.classList.toggle('is-active', hiddenCols.size > 0);
    });
    setTimeout(() => document.addEventListener('mousedown', _columnsOutside, true), 0);
  }

  function renderHeaderRow() {
    let h = '<div class="nph-sdbb-header nph-ui-heading">';
    // Bulk-cell header slot — same fixed width as the row's bulk-cell.
    // Holds the master checkbox: indeterminate when some-but-not-all
    // currently-visible rows are selected, checked when all visible are
    // selected, unchecked when none. Click semantics: any selection →
    // clear all; no selection → select all visible.
    const visibleKeys = (virtState && Array.isArray(virtState.rows))
      ? virtState.rows.map(rowKey) : [];
    let visibleSelected = 0;
    for (const k of visibleKeys) if (bulkSelection.has(k)) visibleSelected++;
    const allChecked = visibleKeys.length > 0 && visibleSelected === visibleKeys.length;
    const someChecked = visibleSelected > 0 && !allChecked;
    const masterTitle = bulkSelection.size > 0
      ? 'Click to clear ' + bulkSelection.size + ' selected'
      : (visibleKeys.length > 0
          ? 'Click to select all ' + visibleKeys.length + ' visible'
          : 'No rows visible');
    h += '<span class="nph-sdbb-bulk-cell-head" aria-hidden="false">'
      + '<input type="checkbox" class="nph-sdbb-bulk-chk" data-sdbb-bulk-master'
      + (allChecked ? ' checked' : '')
      + (someChecked ? ' data-sdbb-bulk-indet="1"' : '')
      + (visibleKeys.length === 0 ? ' disabled' : '')
      + ' title="' + escapeAttr(masterTitle) + '"'
      + ' aria-label="Select all visible">'
      + '</span>';
    // Image column spacer — sized to match row thumbnails. Visibility is
    // controlled by the view class on the scroll container so the
    // header and rows hide/show this together.
    h += '<span class="nph-sdbb-img-cell" aria-hidden="true"></span>';
    for (const col of COLUMNS) {
      const isActive = currentSort.key === col.key;
      const indicator = isActive
        ? (currentSort.dir === 'desc' ? ' ▼' : ' ▲')
        : '';
      h += '<span class="nph-sdbb-h ' + col.cellClass + (isActive ? ' is-sorted' : '')
        + '" data-col="' + col.key + '" title="Click to sort, right-click to filter">'
        + escapeHtml(col.label) + indicator + '</span>';
    }
    // Trailing spacer matching the rows' inline action buttons so columns align.
    h += '<span class="nph-sdbb-row-actions nph-sdbb-h-actions" aria-hidden="true"></span>';
    h += '</div>';
    return h;
  }

  // Apply the master checkbox's indeterminate state — must be a JS property,
  // can't be set via HTML attribute. Called after the header is in DOM.
  function syncMasterCheckboxState() {
    if (!panelWin || !panelWin.bodyEl) return;
    const master = panelWin.bodyEl.querySelector('[data-sdbb-bulk-master]');
    if (!master) return;
    master.indeterminate = master.hasAttribute('data-sdbb-bulk-indet');
  }

  function onHeaderClick(col) {
    // Cycle: clicking the active column flips direction; clicking a new
    // column starts at asc.
    if (currentSort.key === col.key) {
      currentSort = { key: col.key, dir: currentSort.dir === 'asc' ? 'desc' : 'asc' };
    } else {
      currentSort = { key: col.key, dir: 'asc' };
    }
    currentView = '';
    renderPanel();
  }

  // ─── Search-Operator Helpers ────────────────────────────────────────────────
  // Column right-clicks compose into the existing search query. setOperator
  // strips any existing tokens for the same key, then appends the new one
  // so the search box stays the single source of truth.

  function stripOperator(query, key) {
    // Strip tokens like `key:value`, `key:"quoted value"`, case-insensitive.
    // Naive but good enough — we control the input grammar.
    const re = new RegExp('(?:^|\\s)' + key + ':(?:"[^"]*"|\\S+)', 'gi');
    return query.replace(re, '').replace(/\s{2,}/g, ' ').trim();
  }

  function setOperator(key, value) {
    let q = stripOperator(currentSearch, key);
    if (value) {
      const needsQuotes = /\s/.test(value);
      const tok = key + ':' + (needsQuotes ? '"' + value + '"' : value);
      q = q ? q + ' ' + tok : tok;
    }
    currentSearch = q;
    currentView = '';
    renderPanel();
  }

  function clearOperator(key) {
    currentSearch = stripOperator(currentSearch, key);
    currentView = '';
    renderPanel();
  }

  // ─── Category Popover (Excel-style multi-select) ────────────────────────────
  // Anchored under the toolbar button. Search box at top filters the visible
  // items; "All" / "None" toggle bulk selection; live applies on each click.

  let categoryPopoverEl = null;

  function dismissCategoryPopover() {
    if (categoryPopoverEl) {
      categoryPopoverEl.remove();
      categoryPopoverEl = null;
    }
  }

  function showCategoryPopover(anchor) {
    if (categoryPopoverEl) {
      // Toggle off if already open.
      dismissCategoryPopover();
      return;
    }
    if (!cache || !cache.categories.length) return;

    const pop = document.createElement('div');
    pop.className = 'nph-sdbb-popover';
    pop.innerHTML = ''
      + '<div class="nph-sdbb-popover-search"><input type="text" placeholder="Filter list…"></div>'
      + '<div class="nph-sdbb-popover-actions">'
      +   '<button data-pop-action="all">Select all</button>'
      +   '<button data-pop-action="none">Clear</button>'
      + '</div>'
      + '<div class="nph-sdbb-popover-list"></div>';

    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.min(r.left, window.innerWidth - 260) + 'px';
    pop.style.top = (r.bottom + 4) + 'px';

    const listEl = pop.querySelector('.nph-sdbb-popover-list');
    const searchEl = pop.querySelector('input');

    // All checkbox state and toggles route through the `cat:` operator in
    // currentSearch (single source of truth). Comparison is case-insensitive
    // so a popover-written exact name still round-trips against any case
    // a user might have typed manually.

    // After every renderPanel() the original anchor element is replaced, so
    // we re-query by the selector that matches the *kind* of anchor the
    // user opened from. Without this, the popover always jumps to the
    // toolbar button even when opened from the column header right-click.
    const reanchorSelector = anchor.matches('[data-col="category"]')
      ? '[data-col="category"]'
      : '[data-sdbb-cat-toggle]';

    function repositionPopover() {
      const newAnchor = panelWin && panelWin.bodyEl.querySelector(reanchorSelector);
      if (newAnchor && categoryPopoverEl) {
        const nr = newAnchor.getBoundingClientRect();
        categoryPopoverEl.style.left = Math.min(nr.left, window.innerWidth - 260) + 'px';
        categoryPopoverEl.style.top = (nr.bottom + 4) + 'px';
      }
    }

    function renderList(filterText) {
      const q = (filterText || '').toLowerCase();
      const cats = cache.categories.filter(c => !q || c.toLowerCase().includes(q));
      const selectedSet = new Set(getSelectedCategories().map(s => s.toLowerCase()));
      let h = '';
      for (const cat of cats) {
        const checked = selectedSet.has(cat.toLowerCase()) ? ' checked' : '';
        const count = (cache.categoryCounts && cache.categoryCounts[cat]) || 0;
        h += '<label class="nph-sdbb-popover-item">'
          + '<input type="checkbox" data-cat="' + escapeAttr(cat) + '"' + checked + '>'
          + '<span>' + escapeHtml(cat) + '</span>'
          + '<span class="nph-sdbb-popover-count">' + count + '</span>'
          + '</label>';
      }
      if (!cats.length) h = '<div class="nph-ui-empty">No matches</div>';
      listEl.innerHTML = h;
      listEl.querySelectorAll('input[type=checkbox]').forEach((cb) => {
        cb.addEventListener('change', () => {
          const cat = cb.dataset.cat;
          // Pull current selection, mutate it, write back. Comparing by
          // lowercase lets us swap any pre-existing case variant for the
          // exact name so the search stays clean.
          const selected = getSelectedCategories();
          const without = selected.filter(s => s.toLowerCase() !== cat.toLowerCase());
          if (cb.checked) without.push(cat);
          setSelectedCategories(without);
          repositionPopover();
        });
      });
    }

    renderList('');

    searchEl.addEventListener('input', () => renderList(searchEl.value));
    setTimeout(() => searchEl.focus(), 0);

    pop.querySelectorAll('[data-pop-action]').forEach((b) => {
      b.addEventListener('click', () => {
        // Operate on the *currently visible* list so typing a query and
        // hitting Select All / Clear scopes the action to those matches —
        // matches Excel's filter behaviour.
        const q = (searchEl.value || '').toLowerCase();
        const visible = cache.categories.filter(c => !q || c.toLowerCase().includes(q));
        const visibleLower = new Set(visible.map(c => c.toLowerCase()));
        const selected = getSelectedCategories();
        let next;
        if (b.dataset.popAction === 'all') {
          // Keep anything previously selected outside the visible list,
          // add the visible names (de-duped, case-insensitive).
          const kept = selected.filter(s => !visibleLower.has(s.toLowerCase()));
          next = kept.concat(visible);
        } else {
          next = selected.filter(s => !visibleLower.has(s.toLowerCase()));
        }
        setSelectedCategories(next);
        renderList(searchEl.value);
        repositionPopover();
      });
    });

    function dismiss(ev) {
      if (!pop.contains(ev.target) && ev.target !== anchor && !anchor.contains(ev.target)) {
        document.removeEventListener('mousedown', dismiss);
        dismissCategoryPopover();
      }
    }
    setTimeout(() => document.addEventListener('mousedown', dismiss), 0);

    categoryPopoverEl = pop;
  }

  // ─── Header Right-Click Menu ────────────────────────────────────────────────
  // Each column gets actions tailored to its data. Numeric columns get a
  // "Filter range…" prompt that accepts the operator grammar (e.g. `90-99`,
  // `>=180`); text columns get list-of-values pickers when sensible. All
  // actions write into the existing search/category/tag state so there's
  // one source of truth.

  function showHeaderMenu(e, col) {
    // Category column gets the Excel-style checkbox popover instead of a
    // flat menu — same surface as the toolbar button so the two filter
    // entry points behave identically.
    if (col.key === 'category') {
      const headerEl = e.target.closest('.nph-sdbb-h') || e.target;
      showCategoryPopover(headerEl);
      return;
    }

    // Build the NPH.ui.menu items array — onClick wraps the local action.
    const items = [];
    items.push({ label: 'Sort ascending', onClick: () => { currentSort = { key: col.key, dir: 'asc' }; currentView = ''; renderPanel(); } });
    items.push({ label: 'Sort descending', onClick: () => { currentSort = { key: col.key, dir: 'desc' }; currentView = ''; renderPanel(); } });
    items.push('---');

    if (col.key === 'name') {
      items.push({
        label: 'Filter name…',
        onClick: () => {
          const cur = (currentSearch.match(/(?:^|\s)name:("[^"]*"|\S+)/i) || [])[1] || '';
          const cleanCur = cur.replace(/^"|"$/g, '');
          const v = prompt('Filter by name (substring):', cleanCur);
          if (v === null) return;
          if (!v) clearOperator('name'); else setOperator('name', v);
        },
      });
      items.push({ label: 'Clear name filter', onClick: () => clearOperator('name') });
    } else {
      const numKey = col.op; // qty | rarity | price
      const numLabel = col.label.toLowerCase();
      items.push({
        label: 'Filter ' + numLabel + ' range…',
        onClick: () => {
          const v = prompt('Filter ' + numLabel + ' (e.g. 90-99, >=10, <500):', '');
          if (v === null || !v.trim()) return;
          setOperator(numKey, v.trim());
        },
      });
      items.push({ label: 'Clear ' + numLabel + ' filter', onClick: () => clearOperator(numKey) });
    }

    NPH.ui.menu({ x: e.clientX, y: e.clientY, items: items });
  }

  function renderPanel() {
    if (!panelWin || !document.body.contains(panelWin.el)) return;
    if (!cache) {
      panelWin.setContent('<div class="nph-sdbb-empty">Loading…</div>');
      return;
    }

    // Preserve scroll position across the setContent. Most renders are
    // triggered by lightweight state changes (bulk select, qty stepper,
    // tag toggle) where snapping to the top is jarring — the user was
    // mid-list interacting with a specific row. Callers that legitimately
    // want a top-of-list view after re-render (e.g. switching density)
    // can scroll the new scroll-container to 0 themselves after this call.
    const prevScroll = panelWin.bodyEl
      ? panelWin.bodyEl.querySelector('.nph-sdbb-scroll')
      : null;
    const savedScrollTop = prevScroll ? prevScroll.scrollTop : 0;

    const filtered = applyFilters(cache.items);
    const lastDate = cache.lastIndexed ? new Date(cache.lastIndexed).toLocaleString() : 'Never';
    const views = loadViews();
    const viewNames = Object.keys(views).sort();
    const tagOptions = allKnownTags();

    // Footer stats — total stack value plus item/qty counts across the
    // filtered view. Items without cached prices contribute zero; the
    // priced-row count tells the user how complete the figure is.
    let totalValue = 0;
    let pricedCount = 0;
    let filteredQty = 0;
    for (const it of filtered) {
      filteredQty += it.qty;
      if (it.price) { totalValue += it.stackValue; pricedCount++; }
    }
    const isFiltered = filtered.length !== cache.totalItems;

    let html = '';

    // ── Toolbar row 1: search + sort + stats ──
    html += '<div class="nph-sdbb-toolbar">';
    html += '<span class="nph-sdbb-search-wrap">';
    html += '<input class="nph-ui-input nph-ui-input-sm nph-sdbb-search" type="text" placeholder="Search… (try cat:books r:90-99 qty:>5)"'
      + ' title="Bare words match name/category/tag.\n'
      + 'Key:value operators: name:, exact: (whole-name match), cat:, tag:, r: (rarity), qty:, value:, price:\n'
      + 'Numeric ranges: r:90-99, qty:>5, value:>=10000\n'
      + 'OR within a value: book|map, r:>=180|<=10\n'
      + 'Negate with leading -: -cat:books, -tag:keep, -bag\n'
      + 'Quote multi-word values: cat:&quot;Battle Magic&quot;"'
      + ' value="' + escapeAttr(currentSearch) + '">';
    html += '<button type="button" class="nph-sdbb-search-clear" data-sdbb-search-clear'
      + ' title="Clear search" aria-label="Clear search">×</button>';
    html += '</span>';
    // View picker — segmented button group so all modes are equally
    // discoverable. Active button shows the current view; clicking a non-
    // active button switches.
    const viewOptions = [
      { key: 'comfortable', label: 'Comfortable', title: 'Rows with thumbnail' },
      { key: 'compact',     label: 'Compact',     title: 'Text-only rows' },
      { key: 'grid',        label: 'Grid',        title: 'Image gallery; click to expand' },
      { key: 'analytics',   label: 'Analytics',   title: 'Value breakdowns, distributions & insights for the current filter' },
    ];
    html += '<div class="nph-ui-btn-group">';
    for (const v of viewOptions) {
      html += '<button class="nph-ui-btn nph-ui-btn-sm' + (view === v.key ? ' is-active' : '') + '"'
        + ' data-sdbb-action="set-view" data-view="' + v.key + '"'
        + ' title="' + escapeAttr(v.title) + '">'
        + v.label + '</button>';
    }
    html += '</div>';
    html += '</div>';

    // ── Toolbar row 2: category + tag + view selector ──
    html += '<div class="nph-sdbb-toolbar">';
    // Excel-style multi-select. The button label is derived from the `cat:`
    // operator inside currentSearch — that's the single source of truth.
    const selectedCats = getSelectedCategories();
    const catCount = selectedCats.length;
    const catLabel = catCount === 0
      ? 'Categories: All'
      : catCount === 1
        ? 'Category: ' + selectedCats[0]
        : 'Categories: ' + catCount + ' selected';
    html += '<button class="nph-ui-btn nph-ui-btn-sm nph-sdbb-cat-btn' + (catCount > 0 ? ' is-active' : '') + '"'
      + ' data-sdbb-cat-toggle title="Click to pick categories">'
      + escapeHtml(catLabel) + ' ▾</button>';

    html += '<select class="nph-ui-select nph-ui-select-sm" data-sdbb-tag style="width:auto;flex:1;min-width:140px">';
    html += '<option value=""' + (!currentTag ? ' selected' : '') + '>Tag: All</option>';
    for (const t of tagOptions) {
      html += '<option value="' + escapeAttr(t) + '"' + (currentTag === t ? ' selected' : '') + '>'
        + escapeHtml(t) + '</option>';
    }
    html += '</select>';

    html += '<select class="nph-ui-select nph-ui-select-sm" data-sdbb-view style="width:auto;flex:1;min-width:140px">';
    html += '<option value=""' + (!currentView ? ' selected' : '') + '>View: ' + (viewNames.length ? 'Default' : 'None saved') + '</option>';
    for (const v of viewNames) {
      html += '<option value="' + escapeAttr(v) + '"' + (currentView === v ? ' selected' : '') + '>'
        + escapeHtml(v) + '</option>';
    }
    html += '</select>';
    if (currentView) {
      html += '<button class="nph-ui-btn nph-ui-btn-sm" data-sdbb-action="edit-view"'
        + ' title="Manage the loaded view">Edit View ▾</button>';
    } else {
      html += '<button class="nph-ui-btn nph-ui-btn-sm" data-sdbb-action="save-view"'
        + ' title="Save current filters as a named view">Save View</button>';
    }
    html += '<button class="nph-ui-btn nph-ui-btn-sm nph-sdbb-cols-btn' + (hiddenCols.size ? ' is-active' : '') + '"'
      + ' data-sdbb-cols-toggle title="Show or hide columns">Columns ▾</button>';
    html += '</div>';

    // Wrap header + list in a scroll container so the toolbars above stay
    // pinned to the top of the floating window. Sticky column header still
    // works — it sticks to the top of this scroll container.
    // Column header sits above the scroll container as a third control
    // row — keeps it always visible without sticky positioning, and reads
    // as part of the panel's chrome rather than the list. Density class
    // is hoisted to the panel body (set after setContent) so descendant
    // selectors still reach both header and rows.
    if (view === 'analytics') {
      // Analytics view — the dashboard, built from the SAME filtered list as the
      // row views. No column header / virtualized list; search + filters drive it.
      html += '<div class="nph-sdbb-scroll nph-sdbb-anl-scroll">';
      html += buildAnalyticsHtml(
        filtered,
        cache.items.filter(x => x && x.price > 0).length,
        cache.items.length,
        currentSearch);
      html += '</div>';
    } else {
      html += renderHeaderRow();
      html += '<div class="nph-sdbb-scroll">';
      if (filtered.length === 0) {
        html += '<div class="nph-sdbb-empty">';
        html += cache.totalItems === 0
          ? 'No SDB data yet — navigate through your Safety Deposit Box or click '
            + '<a href="#" data-sdbb-empty-autoindex>here</a>'
            + ' to automatically index it.'
          : 'No items match your filters.';
        html += '</div>';
      } else {
        // Virtualization scaffold — host's height equals total content
        // height, rows inside are absolute-positioned at their offsets.
        // updateVirtualization() populates it after setContent.
        html += '<div class="nph-sdbb-virt-host" data-virt-host></div>';
      }
      html += '</div>';
    }

    // ── Footer: native-SDB-style item/qty counts + total value ──
    // Mirrors the "Items: X | Qty: Y" header on the real SDB page. Shows
    // filtered-vs-total when a filter is active so the user can see both
    // their slice and the overall pool. Total value sits to the right.
    const itemsText = isFiltered
      ? filtered.length.toLocaleString() + ' / ' + cache.totalItems.toLocaleString()
      : cache.totalItems.toLocaleString();
    const qtyText = isFiltered
      ? filteredQty.toLocaleString() + ' / ' + cache.totalQty.toLocaleString()
      : cache.totalQty.toLocaleString();
    html += '<div class="nph-sdbb-footer">';
    html += '<span class="nph-sdbb-footer-counts" title="Last indexed: ' + escapeAttr(lastDate) + '">'
      + '<b>Items:</b> ' + itemsText
      + ' <span class="nph-sdbb-footer-sep">|</span> '
      + '<b>Qty:</b> ' + qtyText
      + '</span>';
    html += '<span class="nph-sdbb-footer-tracked" data-sdbb-tracked-menu'
      + ' title="Right-click for indexing options">'
      + 'Tracked Items: <b>' + cache.totalItems.toLocaleString() + '</b></span>';
    html += '<span class="nph-sdbb-footer-right">';
    if (pricedCount > 0) {
      html += '<b>Value:</b> <span class="nph-sdbb-total">' + formatNP(totalValue) + '</span>';
    }
    html += '</span>';
    html += '</div>';

    // Bulk action bar — appears whenever ≥1 row is checked (no separate
    // "bulk mode" — the checkbox column is always on; selection itself
    // is the mode). Action select offers the 5 universal SDB actions
    // (mirrors the real SDB drawer's option set). Submit drains through
    // NPH.sdb.action(action, entries) which feeds the existing batch
    // pipeline.
    html += buildBulkBarHtml();

    panelWin.setContent(html);
    // Apply the master checkbox's indeterminate state (HTML-attribute
    // path can't express it — must set the JS property after the input
    // is in DOM).
    syncMasterCheckboxState();
    // Make the float body a flex column so toolbars sit at top and the
    // scroll container fills the remaining space. Density class lives
    // here too (header is outside the scroll now, so the class needs a
    // shared ancestor of both header and rows). Class is idempotent.
    if (panelWin && panelWin.bodyEl) {
      const body = panelWin.bodyEl;
      body.classList.add('nph-sdbb-body');
      body.classList.remove(
        'nph-sdbb-view-compact',
        'nph-sdbb-view-comfortable',
        'nph-sdbb-view-grid',
        'nph-sdbb-view-analytics',
      );
      body.classList.add('nph-sdbb-view-' + view);
    }
    bindEvents();
    // Populate the virtual list now that the scaffold exists in the DOM.
    if (filtered.length > 0) updateVirtualization(filtered);
    // Restore scroll position last — after updateVirtualization mounts
    // the rows, since assigning scrollTop only sticks once the scroll
    // container has scrollable content.
    if (savedScrollTop) {
      const newScroll = panelWin.bodyEl.querySelector('.nph-sdbb-scroll');
      if (newScroll) newScroll.scrollTop = savedScrollTop;
    }
  }

  function bindEvents() {
    if (!panelWin) return;
    const root = panelWin.bodyEl;

    const search = root.querySelector('.nph-sdbb-search');
    if (search) {
      let timer = null;
      search.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          currentSearch = search.value;
          currentView = ''; // any manual filter change exits the named view
          renderPanel();
        }, 150);
      });
      // Keep focus when re-rendering: position cursor at end
      search.focus();
      try { search.setSelectionRange(search.value.length, search.value.length); } catch {}
    }

    const searchClear = root.querySelector('[data-sdbb-search-clear]');
    if (searchClear && search) {
      searchClear.addEventListener('click', () => {
        search.value = '';
        currentSearch = '';
        currentView = '';
        renderPanel();
      });
    }

    const sortSel = root.querySelector('[data-sdbb-sort]');
    if (sortSel) sortSel.addEventListener('change', () => {
      currentSort = sortSel.value; currentView = ''; renderPanel();
    });

    const catBtn = root.querySelector('[data-sdbb-cat-toggle]');
    if (catBtn) catBtn.addEventListener('click', () => showCategoryPopover(catBtn));

    const colsBtn = root.querySelector('[data-sdbb-cols-toggle]');
    if (colsBtn) colsBtn.addEventListener('click', (e) => { e.stopPropagation(); showColumnsPopover(colsBtn); });
    // Re-apply hidden-column CSS each render (the style element persists, but a
    // fresh panel mount or column change needs it reasserted).
    applyColumnVisibility();

    const tagSel = root.querySelector('[data-sdbb-tag]');
    if (tagSel) tagSel.addEventListener('change', () => {
      currentTag = tagSel.value; currentView = ''; renderPanel();
    });

    const viewSel = root.querySelector('[data-sdbb-view]');
    if (viewSel) viewSel.addEventListener('change', () => loadView(viewSel.value));

    root.querySelectorAll('[data-sdbb-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.sdbbAction;
        if (action === 'save-view') saveCurrentView();
        else if (action === 'edit-view') showEditViewMenu(btn);
        else if (action === 'set-view') {
          const next = btn.dataset.view;
          if (next && next !== view
              && (next === 'compact' || next === 'comfortable' || next === 'grid' || next === 'analytics')) {
            view = next;
            // Analytics is per-session only — don't persist it as the view to
            // reopen on; keep the last list view in VIEW_KEY.
            if (next !== 'analytics') localStorage.setItem(VIEW_KEY, view);
            // Detail layout depends on view (image included or not, left
            // padding to align under the name column) — drop the cached
            // HTML and measured heights so the next expand rebuilds clean.
            detailHtmlByKey.clear();
            expandedHeightByKey.clear();
            renderPanel();
          }
        }
        else if (action === 'export') exportCSV(loadInventory());
      });
    });

    // Bulk-bar controls (action select, Submit) — wired by the shared
    // bindBulkBarHandlers helper that surgical bar swaps also use, so
    // we don't have two definitions of the same handler logic.
    bindBulkBarHandlers(root);

    // Header master checkbox — replaces the old Select-all-visible + Clear
    // buttons. Click semantics: any selection (visible or not) → clear all;
    // no selection → select all currently-visible. Handles native check
    // events (the input also fires a `change` event whose default bubble
    // would land in the row's delegated change handler if we let it).
    const masterChk = root.querySelector('[data-sdbb-bulk-master]');
    if (masterChk) {
      masterChk.addEventListener('change', (e) => {
        e.stopPropagation();
        if (submittingBulk) {
          // Reset the master's visible state without re-rendering rows.
          refreshMasterCheckboxDom();
          return;
        }
        if (bulkSelection.size > 0) {
          clearBulkSelectionAndRefresh();
        } else {
          selectAllVisible();
        }
      });
    }

    const trackedEl = root.querySelector('[data-sdbb-tracked-menu]');
    if (trackedEl) {
      trackedEl.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        showTrackedMenu(e);
      });
    }

    const emptyAutoIndex = root.querySelector('[data-sdbb-empty-autoindex]');
    if (emptyAutoIndex) {
      emptyAutoIndex.addEventListener('click', (e) => {
        e.preventDefault();
        autoIndexAll();
      });
    }

    root.querySelectorAll('.nph-sdbb-h[data-col]').forEach((h) => {
      const col = COLUMNS.find(c => c.key === h.dataset.col);
      if (!col) return;
      h.addEventListener('click', () => onHeaderClick(col));
      h.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        showHeaderMenu(e, col);
      });
    });

    // Row events use delegation on the scroll container — virtualization
    // mounts/unmounts row DOM as the user scrolls, so per-row listeners
    // would constantly leak. The container persists across renders.
    const scrollEl = root.querySelector('.nph-sdbb-scroll');
    if (scrollEl) {
      scrollEl.addEventListener('contextmenu', (e) => {
        // Right-click works on virtualized rows AND grid cells — both
        // carry the data-name/data-qty/data-key attrs that showRowMenu
        // expects.
        const target = e.target.closest('.nph-sdbb-row, .nph-sdbb-grid-cell');
        if (!target || e.target.closest('a')) return;
        e.preventDefault();
        if (target.classList.contains('is-pending')) return;
        showRowMenu(e, target.dataset.name, parseInt(target.dataset.qty, 10) || 0, target.dataset.key);
      });

      scrollEl.addEventListener('click', (e) => {
        if (e.button !== 0) return;

        // Bulk-cell +/- buttons live INSIDE the row but should NOT trigger
        // expand/select. Handle them before the input/button guard skips
        // back out so we can intercept the dec/inc explicitly.
        const decBtn = e.target.closest('[data-sdbb-bulk-dec]');
        const incBtn = e.target.closest('[data-sdbb-bulk-inc]');
        if (decBtn || incBtn) {
          const target = (decBtn || incBtn).closest('.nph-sdbb-row, .nph-sdbb-grid-cell');
          if (!target) return;
          const k = target.dataset.key;
          const max = parseInt(target.dataset.qty, 10) || 1;
          const cur = getRowQty(k, max);
          const next = decBtn ? cur - 1 : cur + 1;
          const clamped = setRowQty(k, next, max);
          updateRowStepperUI(target, clamped, max);
          updateBulkBarCounts();
          return;
        }

        // Inline row buttons — handled here, BEFORE the button guard below.
        // Actions → the per-row action picker; Take 1 → withdraw one to inventory.
        const actBtn = e.target.closest('[data-sdbb-row-actions]');
        const take1Btn = e.target.closest('[data-sdbb-row-take1]');
        if (actBtn || take1Btn) {
          const target = (actBtn || take1Btn).closest('.nph-sdbb-row, .nph-sdbb-grid-cell');
          if (!target || target.classList.contains('is-pending')) return;
          const itemName = target.dataset.name;
          const key = target.dataset.key;
          const currentQty = parseInt(target.dataset.qty, 10) || 0;
          const itemId = parseInt(target.dataset.id, 10) || 0;
          if (actBtn) showSdbActionPicker(itemName, currentQty, key, itemId);
          else runRemove(itemName, getRowQty(key, currentQty), key, itemId);
          return;
        }

        if (e.target.closest('a, button, input, select')) return;
        // Comfortable/compact rows: click the row-head bar to toggle.
        const head = e.target.closest('.nph-sdbb-row-head');
        if (head) {
          // The row-head can sit either inside a virtualized .nph-sdbb-row
          // OR inside an expanded .nph-sdbb-grid-cell — handle both as
          // "the expandable container."
          const target = head.closest('.nph-sdbb-row, .nph-sdbb-grid-cell');
          if (!target || target.classList.contains('is-pending')) return;
          toggleRowExpanded(target);
          return;
        }
        // Grid view collapsed cell: click anywhere on the tile to expand.
        // The row-head branch above handles the already-expanded case, so
        // here we only need to catch a fresh click on the image tile.
        const cell = e.target.closest('.nph-sdbb-grid-cell');
        if (cell && !cell.classList.contains('is-expanded') && !cell.classList.contains('is-pending')) {
          toggleRowExpanded(cell);
        }
      });

      // Bulk-cell delegated handlers: checkbox toggles selection, qty
      // input updates rowQtyByKey on each keystroke (focus is preserved
      // because we don't re-render — we mutate the live bar text only).
      scrollEl.addEventListener('change', (e) => {
        const chk = e.target.closest('[data-sdbb-bulk-chk]');
        if (chk) {
          const target = chk.closest('.nph-sdbb-row, .nph-sdbb-grid-cell');
          if (!target) return;
          setBulkSelection(target, chk.checked);
        }
      });
      scrollEl.addEventListener('input', (e) => {
        const qtyInput = e.target.closest('[data-sdbb-bulk-qty]');
        if (qtyInput) {
          const target = qtyInput.closest('.nph-sdbb-row, .nph-sdbb-grid-cell');
          if (!target) return;
          const k = target.dataset.key;
          const max = parseInt(target.dataset.qty, 10) || 1;
          const clamped = setRowQty(k, qtyInput.value, max);
          // Only push value back if clamping actually changed it — avoids
          // wrecking the caret while the user is mid-keystroke.
          if (String(clamped) !== qtyInput.value) qtyInput.value = String(clamped);
          // Keep the live ± enable state in sync.
          syncStepperButtons(target, clamped, max);
          updateBulkBarCounts();
        }
      });

      // Recompute the visible window on every scroll. rAF coalesces bursts
      // so we render at most once per frame.
      let scrollScheduled = false;
      scrollEl.addEventListener('scroll', () => {
        if (scrollScheduled) return;
        scrollScheduled = true;
        requestAnimationFrame(() => {
          scrollScheduled = false;
          renderVirtualWindow();
        });
      });
    }
  }

  // ─── Row Detail (lazy) ──────────────────────────────────────────────────────

  function toggleRowExpanded(row) {
    const k = row.dataset.key;
    if (row.classList.contains('is-expanded')) {
      expandedKeys.delete(k);
    } else {
      expandedKeys.add(k);
    }
    // Recompute layout — virtualized modes re-flow row offsets, grid mode
    // re-renders the host so the cell switches between tile and full-width
    // expanded forms. updateVirtualization handles both via its `view`
    // branch.
    if (virtState.rows) updateVirtualization(virtState.rows);
  }

  function attachDetail(row) {
    if (row.querySelector('.nph-sdbb-detail')) return; // already attached
    const k = row.dataset.key;
    const it = cache && cache.items.find(x => rowKey(x) === k);
    if (!it) return;

    const detail = document.createElement('div');
    detail.className = 'nph-sdbb-detail';
    detail.innerHTML = detailHtmlByKey.get(k) || buildDetailHTML(it);
    detailHtmlByKey.set(k, detail.innerHTML);
    row.appendChild(detail);

    // Grid cells are laid out by CSS Grid, not absolute offsets — content
    // height changes flow naturally, so we skip the virt offset reflow.
    if (!row.classList.contains('nph-sdbb-row')) return;

    // Measure the actual detail height — the estimate is just for the very
    // first expand. Once we have a real number, reflow virt offsets so the
    // next row sits flush against this row's bottom border (no phantom gap).
    const measured = detail.offsetHeight;
    if (measured > 0 && expandedHeightByKey.get(k) !== measured) {
      expandedHeightByKey.set(k, measured);
      if (virtState.rows) {
        const offsets = computeRowOffsets(virtState.rows);
        virtState.offsets = offsets;
        virtState.totalHeight = offsets[virtState.rows.length];
        const host = panelWin && panelWin.bodyEl.querySelector('[data-virt-host]');
        if (host) host.style.height = virtState.totalHeight + 'px';
        // Reposition any rows below this one without rebuilding the whole
        // window — cheaper and avoids the recursion of re-attaching detail.
        const idx = virtState.rows.findIndex(r => rowKey(r) === k);
        if (idx >= 0 && host) {
          const visibleRows = host.querySelectorAll('.nph-sdbb-row');
          visibleRows.forEach((el) => {
            const rk = el.dataset.key;
            const rowIdx = virtState.rows.findIndex(r => rowKey(r) === rk);
            if (rowIdx > idx) el.style.top = virtState.offsets[rowIdx] + 'px';
          });
        }
      }
    }
  }

  function buildDetailHTML(it) {
    const parts = [];

    // In comfortable + grid views the expanded row already shows the
    // thumbnail, so omit the detail-block image — otherwise the same
    // sprite appears twice. Compact mode has no row thumbnail, so the
    // detail image stays.
    if (view === 'compact' && it.image) {
      parts.push('<img class="nph-sdbb-detail-img" src="' + escapeAttr(it.image) + '" alt="' + escapeAttr(it.name) + '">');
    }

    let body = '<div class="nph-sdbb-detail-body">';
    if (it.description) {
      body += '<div class="nph-sdbb-detail-desc">' + escapeHtml(it.description) + '</div>';
    }

    const meta = [];
    if (it.type) meta.push('<span><b>Category:</b> ' + escapeHtml(it.type) + '</span>');
    if (it.rarity != null) meta.push('<span><b>Rarity:</b> r' + it.rarity + '</span>');
    if (it.price) meta.push('<span><b>Price:</b> ' + formatNP(it.price) + (it.inflated ? ' <i>(inflated)</i>' : '') + '</span>');
    if (it.qty > 1) meta.push('<span><b>Stack:</b> ' + formatNP(it.stackValue) + '</span>');
    if (it.estVal != null) meta.push('<span><b>Est. Val:</b> ' + formatNP(it.estVal) + '</span>');
    if (it.isNC) meta.push('<span><b>NC</b></span>');
    const tags = getTagsFor(it.name);
    if (tags.length) {
      const chips = tags.map(t => '<span class="nph-sdbb-chip">' + escapeHtml(t) + '</span>').join('');
      meta.push('<span><b>Tags:</b> ' + chips + '</span>');
    }
    if (meta.length) {
      body += '<div class="nph-sdbb-detail-meta">' + meta.join('') + '</div>';
    }

    const enc = encodeURIComponent(it.name);
    const auctionEnc = enc.replace(/%20/g, '+');
    const links = [
      '<a href="/safetydeposit.phtml?obj_name=' + enc + '&category=0">Open in SDB</a>',
      '<a href="/shops/wizard.phtml?string=' + enc + '" target="_blank">Shop Wizard</a>',
      '<a href="/island/tradingpost.phtml?type=browse&criteria=item_exact&search_string=' + enc + '" target="_blank">Trading Post</a>',
      '<a href="/genie.phtml?type=process_genie&criteria=exact&auctiongenie=' + auctionEnc + '" target="_blank">Auction House</a>',
      '<a href="https://items.jellyneo.net/search/?name=' + enc + '&name_type=3" target="_blank">Jellyneo</a>',
    ];
    if (it.slug) links.push('<a href="https://itemdb.com.br/item/' + encodeURIComponent(it.slug) + '" target="_blank">itemdb</a>');
    body += '<div class="nph-sdbb-detail-links">' + links.join('') + '</div>';

    body += '</div>';
    parts.push(body);
    return parts.join('');
  }

  // ─── Saved Views ────────────────────────────────────────────────────────────

  function loadView(name) {
    if (!name) {
      // Default = reset to a fresh slate. Search box clears so the user
      // isn't stuck staring at an old query they thought they'd left behind.
      currentView = '';
      currentSearch = '';
      renderPanel();
      return;
    }
    const views = loadViews();
    const v = views[name];
    if (!v) return;
    currentSearch = v.search || '';
    currentTag = v.tag || '';
    // Legacy: views saved before column-header sort stored a string.
    // Map old keys (incl. 'value' → 'stack') to the new {key,dir} shape.
    if (typeof v.sort === 'string') {
      const legacyKey = v.sort === 'value' ? 'stack' : v.sort;
      currentSort = { key: legacyKey || 'name', dir: 'asc' };
    } else if (v.sort && v.sort.key) {
      currentSort = { key: v.sort.key, dir: v.sort.dir === 'desc' ? 'desc' : 'asc' };
    } else {
      currentSort = { key: 'name', dir: 'asc' };
    }
    currentView = name;
    renderPanel();
  }

  function saveCurrentView() {
    const name = prompt('Save current filters as view name:', currentView || '');
    if (!name) return;
    const views = loadViews();
    views[name] = {
      search: currentSearch,
      tag: currentTag,
      sort: currentSort,
    };
    saveViews(views);
    currentView = name;
    renderPanel();
  }

  function overwriteCurrentView() {
    if (!currentView) return;
    const views = loadViews();
    views[currentView] = {
      search: currentSearch,
      tag: currentTag,
      sort: currentSort,
    };
    saveViews(views);
    renderPanel();
  }

  function renameCurrentView() {
    if (!currentView) return;
    const newName = prompt('Rename view "' + currentView + '" to:', currentView);
    if (newName === null) return;
    const trimmed = newName.trim();
    if (!trimmed || trimmed === currentView) return;
    const views = loadViews();
    if (views[trimmed] && !confirm('A view named "' + trimmed + '" already exists. Overwrite?')) return;
    views[trimmed] = views[currentView];
    delete views[currentView];
    saveViews(views);
    currentView = trimmed;
    renderPanel();
  }

  function showEditViewMenu(anchor) {
    if (!currentView) return;
    NPH.ui.menu({
      anchor: anchor,
      position: 'below',
      items: [
        { label: 'Save (overwrite "' + currentView + '")', onClick: overwriteCurrentView },
        { label: 'Save as new view…', onClick: saveCurrentView },
        { label: 'Rename…',           onClick: renameCurrentView },
        '---',
        { label: 'Delete…',           onClick: deleteCurrentView }, // already prompts for confirm
      ],
    });
  }

  function deleteCurrentView() {
    if (!currentView) return;
    if (!confirm('Delete view "' + currentView + '"?')) return;
    const views = loadViews();
    delete views[currentView];
    saveViews(views);
    currentView = '';
    renderPanel();
  }

  // ─── Per-Row Context Menu ───────────────────────────────────────────────────

  function showRowMenu(e, itemName, currentQty, key) {
    if (NPH.themeBase && NPH.themeBase.dismissContextMenu) NPH.themeBase.dismissContextMenu();

    const existingTags = getTagsFor(itemName);
    const tagsLabel = existingTags.length ? ' (' + existingTags.join(', ') + ')' : '';

    // Pull the row's item id off its data-key — applyRemoveToStorage and
    // postSdbAction both want it for unambiguous targeting when two stacks
    // share a display name. rowKey is "<lowercase name>#<sdb id>".
    const hashIdx = key ? key.lastIndexOf('#') : -1;
    const itemId = hashIdx >= 0 ? (parseInt(key.slice(hashIdx + 1), 10) || 0) : 0;

    // Pick up the qty the user dialed in on the row's stepper. Defaults to
    // 1 if untouched. All quick-action labels show this qty.
    const rowQty = getRowQty(key, currentQty);

    const items = [
      { label: 'Open in SDB', onClick: () => window.open('/safetydeposit.phtml?obj_name=' + encodeURIComponent(itemName) + '&category=0', '_blank') },
      '---',
      { label: 'Move ' + rowQty + ' to Inventory', onClick: () => runRemove(itemName, rowQty, key, itemId) },
      { label: 'Move all to Inventory (' + currentQty + ')', onClick: () => runRemove(itemName, currentQty, key, itemId) },
      '---',
      { label: 'Put ' + rowQty + ' into Shop',    onClick: () => runSdbAction(itemName, rowQty, 'shop',    key, itemId) },
      { label: 'Put ' + rowQty + ' into Gallery', onClick: () => runSdbAction(itemName, rowQty, 'gallery', key, itemId) },
      { label: 'Donate ' + rowQty,                onClick: () => runSdbAction(itemName, rowQty, 'donate',  key, itemId) },
      { label: 'Discard ' + rowQty,               onClick: () => runSdbAction(itemName, rowQty, 'discard', key, itemId) },
      '---',
      { label: 'Other action…', onClick: () => showSdbActionPicker(itemName, currentQty, key, itemId) },
      '---',
    ];

    // Quick-tag entry only shows when there's a session lastTag. Label
    // flips between Tag/Untag based on whether the item already has it,
    // so a misclick can be reversed with the same menu item.
    if (lastTag) {
      const has = existingTags.some(t => t.toLowerCase() === lastTag.toLowerCase());
      const verb = has ? 'Untag' : 'Tag as';
      items.push({ label: verb + ' "' + lastTag + '"', onClick: () => quickTagToggle(itemName) });
    }
    items.push({ label: 'Edit tags' + tagsLabel + '…', onClick: () => editTags(itemName) });
    items.push({ label: 'Lookup on Shop Wizard', onClick: () => window.open('/shops/wizard.phtml?string=' + encodeURIComponent(itemName), '_blank') });

    NPH.ui.menu({ x: e.clientX, y: e.clientY, items: items });
  }

  // ─── Action Picker ──────────────────────────────────────────────────────────
  // Single-item dispatcher for the actions not surfaced as quick entries on
  // the row menu (Trading Post, Neofriend, Auction, per-pet Equip/Read).
  // Options come from `discoverItemActions(name, itemId)` which scrapes
  // the row's actual `.sdb-action-select` from the iframe — books only see
  // `pet:read:*`, equippables only see `pet:equip:*`, untradables don't see
  // tradingpost/auction, etc. Cached per itemId so reopening is instant.
  // Picker renders immediately with a "Loading…" select while discovery
  // is in flight; replaces it on resolve.

  // Look up an item record from the panel cache by row key. Returns the
  // record or null. Used by the action dialogs to surface the item image.
  function getCachedItemByKey(k) {
    if (!cache || !cache.items) return null;
    return cache.items.find(x => rowKey(x) === k) || null;
  }

  // Pet actions are one-shot — they consume one stack, not N. Disable the
  // qty input and pin to 1 so the UI mirrors what the iframe will do. Any
  // pet:<verb>:<pet> action is single-shot (read/equip/use/feed/…).
  function isPetAction(value) {
    return typeof value === 'string' && value.indexOf('pet:') === 0;
  }

  // Friendly heading for a grouped pet-action verb (pet:read: → "Read to…").
  const PET_GROUP_PREFIX = '__petgrp__';
  function petVerbLabel(prefix) {
    if (prefix === 'pet:read:') return 'Read to…';
    if (prefix === 'pet:equip:') return 'Equip…';
    if (prefix === 'pet:use:') return 'Use on…';
    if (prefix === 'pet:feed:') return 'Feed…';
    const m = /^pet:([^:]+):$/.exec(prefix);
    return m ? (m[1].charAt(0).toUpperCase() + m[1].slice(1) + '…') : 'Pet action…';
  }

  // HTML snippet for the item card at the top of any action dialog.
  // image (96px), name, and `× qty in SDB` so users can confirm the
  // target before submitting.
  function itemCardHtml(name, image, qty) {
    const imgHtml = image
      ? '<img class="nph-sdbb-dialog-item-img" src="' + escapeAttr(image) + '" alt="">'
      : '<div class="nph-sdbb-dialog-item-img"></div>';
    return '<div class="nph-sdbb-dialog-item-card">'
      + imgHtml
      + '<div class="nph-sdbb-dialog-item-name">' + escapeHtml(name) + '</div>'
      + (qty != null
          ? '<div class="nph-sdbb-dialog-item-qty">× ' + qty + ' in SDB</div>'
          : '')
      + '</div>';
  }

  // Per-row action registry — the single dispatch path for any picker action
  // that needs a custom interface rather than going straight to runSdbAction.
  //
  // Each def: { value, handler(ctx), label?, showWhen?(serverValues[]) }.
  //   - `value`     unique; matched against the picker's selected option.
  //   - `handler`   receives ctx { itemName, imageUrl, currentQty, key, itemId,
  //                 qty, actionTitle } and owns its entire flow. The picker
  //                 closes before it runs.
  //   - `label`     OPTIONAL. When set, the picker renders a dropdown option
  //                 for it. Omit it for handler-only registrations whose value
  //                 is already a server-provided option (neofriend/auction/
  //                 tradingpost) — we just want to intercept those, not add a
  //                 duplicate entry.
  //   - `showWhen`  OPTIONAL gate on the server-offered action values for the
  //                 item (e.g. multi-gift only when 'neofriend' is offered).
  const extraRowActions = [];
  function registerRowAction(def) {
    if (!def || typeof def.value !== 'string' || typeof def.handler !== 'function') return false;
    if (extraRowActions.some(a => a.value === def.value)) return false;
    extraRowActions.push({
      value: def.value,
      label: def.label ? String(def.label) : null,
      handler: def.handler,
      showWhen: typeof def.showWhen === 'function' ? def.showWhen : null,
    });
    return true;
  }

  // The base's own custom-interface actions, registered through the same path.
  // Handler-only (no label) — these values already appear in the picker from
  // the server's per-row option list; we just claim their dispatch. (The
  // referenced dialog/helper functions are hoisted declarations, so calling
  // registerRowAction here before they appear textually is fine — the
  // handlers only run when the user submits, long after load.)
  registerRowAction({
    value: 'tradingpost',
    handler: (ctx) => { runSdbAction(ctx.itemName, ctx.qty, 'tradingpost', ctx.key, ctx.itemId); },
  });
  registerRowAction({
    value: 'neofriend',
    handler: (ctx) => {
      const { itemName, imageUrl, currentQty, key } = ctx;
      // One item, one neofriend, one gift — a single native transaction.
      showNeofriendDialog(function (recipient) {
        if (!recipient) return;
        if (currentQty < 1) {
          alert('Not enough stock: ' + itemName + ' is no longer in your SDB.');
          return;
        }
        const items = {}; items[itemName] = 1;
        const summary = '1 gift · ' + itemName + ' → ' + recipient;
        const lcName = String(itemName).toLowerCase();

        // Lock the source row while the gift is in flight — same desync
        // guard runSdbAction gives the universal actions. Unlock on settle;
        // refreshCache + renderPanel reconciles the qty so the row re-renders
        // in its post-gift state.
        setRowsPending([key], true);
        NPH.sdb.runWithProgress({
          summary, group: 'Gift', source: 'sdb', totalPairs: 1, image: imageUrl || null,
          cancelPredicate: (e) => e.action === 'neofriend' && String(e.name || '').toLowerCase() === lcName,
          progressMessage: (r) => r.name + ' → ' + r.recipient + (r.ok ? ' ✓' : ' ✗'),
          summarizeResults: (rs) => {
            const ok = rs.filter(r => r.ok).length;
            return ok
              ? { state: 'success', message: 'Gift sent' }
              : { state: 'error', message: 'Gift failed' };
          },
          run: (onProgress) => NPH.sdb.action('neofriend', items, { recipient, onProgress }),
        }).then(
          () => { setRowsPending([key], false); refreshCache().then(renderPanel); },
          () => { setRowsPending([key], false); },
        );
      }, { itemName, imageUrl, currentQty });
    },
  });
  registerRowAction({
    value: 'auction',
    handler: (ctx) => {
      showAuctionDialog(function (params) {
        if (!params) return;
        runSdbAction(ctx.itemName, ctx.qty, 'auction', ctx.key, ctx.itemId, params);
      }, { itemName: ctx.itemName, imageUrl: ctx.imageUrl, currentQty: ctx.currentQty });
    },
  });

  function showSdbActionPicker(itemName, currentQty, key, itemId) {
    const cacheItem = getCachedItemByKey(key);
    const imageUrl = cacheItem ? cacheItem.image : '';
    // Pre-fill qty with the row's stepper value so adjustments the user
    // made before opening the picker carry through.
    const initialQty = getRowQty(key, currentQty);

    const win = NPH.ui.window({
      resizable: true,
      persistPosition: true,
      minimizable: true,
      closable: true,
      id: 'nph-sdb-action-picker',
      title: 'Action',
      width: 360,
      height: 380,
      minWidth: 320,
      minHeight: 240,
    });

    const body = document.createElement('div');
    body.className = 'nph-sdbb-dialog';
    body.innerHTML = ''
      + itemCardHtml(itemName, imageUrl, currentQty)
      + '<label class="nph-sdbb-dialog-row">'
      + '<span class="nph-sdbb-dialog-label">Action</span>'
      + '<select class="nph-ui-select nph-sdbb-pick-action" disabled>'
      + '<option value="" disabled selected>Loading available actions…</option>'
      + '</select>'
      + '</label>'
      + '<div class="nph-sdbb-pet-grid" data-pet-grid hidden></div>'
      + '<label class="nph-sdbb-dialog-row" data-qty-row>'
      + '<span class="nph-sdbb-dialog-label">Quantity</span>'
      + '<input type="number" class="nph-ui-input nph-sdbb-pick-qty" style="width:120px"'
      + ' value="' + initialQty + '" min="1" max="' + currentQty + '">'
      + '</label>'
      + '<div class="nph-sdbb-dialog-footer">'
      + '<button class="nph-ui-btn" data-pick="cancel">Cancel</button>'
      + '<button class="nph-ui-btn nph-ui-btn-primary" data-pick="submit" disabled>Submit</button>'
      + '</div>';
    win.setContent(body);

    const selectEl = body.querySelector('.nph-sdbb-pick-action');
    const qtyEl = body.querySelector('.nph-sdbb-pick-qty');
    const submitBtn = body.querySelector('[data-pick="submit"]');
    const gridEl = body.querySelector('[data-pet-grid]');
    const qtyRow = body.querySelector('[data-qty-row]');

    // Pet name → image, from the detector pet cache (sync). Missing → placeholder.
    const petImageMap = (() => {
      const map = {};
      try {
        const pc = (NPH.getCache && NPH.getCache('pets')) || [];
        for (const p of pc) if (p && p.name) map[String(p.name).toLowerCase()] = p.image || '';
      } catch {}
      return map;
    })();
    // sentinel value → { prefix, pets:[{petName,value,label}] }, set once actions resolve.
    let groupData = {};
    // The pet chosen from the grid (when a grouped verb is selected). Dispatched
    // on Submit — clicking a pet only SELECTS it, it doesn't auto-execute.
    let selectedPet = null;

    function renderPetGrid(grp) {
      gridEl.innerHTML = grp.pets.map(p => {
        const img = petImageMap[String(p.petName).toLowerCase()];
        const imgHtml = img
          ? '<img class="nph-sdbb-pet-img" src="' + escapeAttr(img) + '" alt="" loading="lazy">'
          : '<span class="nph-sdbb-pet-img nph-sdbb-pet-img-ph">?</span>';
        return '<button type="button" class="nph-sdbb-pet-cell" data-pet-value="' + escapeAttr(p.value) + '"'
          + ' data-pet-label="' + escapeAttr(p.label) + '" title="' + escapeAttr(p.label) + '">'
          + imgHtml
          + '<span class="nph-sdbb-pet-name">' + escapeHtml(p.petName) + '</span>'
          + '</button>';
      }).join('');
    }

    // Quantity only matters for the bulk move actions (inventory/shop/gallery/
    // donate/discard); everything else is single-item or collects its own
    // params. Gifting is one item to one neofriend — no quantity prompt.
    // Submit stays disabled for a pet group until a pet is picked from the grid.
    function actionUsesQty(action) {
      return isUniversalAction(action);
    }
    function updateSubmitEnabled() {
      submitBtn.disabled = groupData[selectEl.value] ? !selectedPet : false;
    }
    function onActionChange() {
      selectedPet = null;
      const action = selectEl.value;
      const grp = groupData[action];
      // Pet grid: only for grouped pet verbs.
      if (grp) { renderPetGrid(grp); gridEl.hidden = false; }
      else gridEl.hidden = true;
      // Quantity box: only for quantity-consuming actions.
      if (qtyRow) qtyRow.hidden = grp ? true : !actionUsesQty(action);
      if (!grp) syncQtyEnableForAction();
      updateSubmitEnabled();
    }

    // Clicking a pet SELECTS it (highlight); execution waits for Submit.
    gridEl.addEventListener('click', (ev) => {
      const cell = ev.target.closest('[data-pet-value]');
      if (!cell) return;
      gridEl.querySelectorAll('.is-selected').forEach(c => c.classList.remove('is-selected'));
      cell.classList.add('is-selected');
      selectedPet = { value: cell.dataset.petValue, label: cell.dataset.petLabel };
      updateSubmitEnabled();
    });

    const cleanup = () => {
      try { win.close(); } catch {}
      document.removeEventListener('keydown', onKey);
    };
    function onKey(ev) {
      if (ev.key === 'Escape') cleanup();
      else if (ev.key === 'Enter' && document.activeElement !== selectEl) submit();
    }
    function submit() {
      if (submitBtn.disabled) return;
      let action = selectEl.value;
      // The chosen option's visible text is the server's own wording for this
      // action ("Read to Pikachu", "Use", …) — far better as the toast title
      // than reconstructing it from the raw `pet:use:…` value.
      let actionTitle = (selectEl.selectedOptions && selectEl.selectedOptions[0])
        ? selectEl.selectedOptions[0].textContent.trim() : '';
      // A grouped pet verb: dispatch the pet picked from the grid. Submit stays
      // disabled until one is chosen, so selectedPet is set here.
      if (groupData[action]) {
        if (!selectedPet) return;
        action = selectedPet.value;
        actionTitle = selectedPet.label;
      }
      // Registered action — the base's own custom interfaces (Trading Post /
      // Give to Neofriend / Auction) and any add-on action (e.g. multi-gift)
      // all dispatch here: close the picker, hand the handler the item
      // context + resolved qty, and let it own the rest. Everything else
      // (universal moves + pet actions) falls through to runSdbAction.
      const reg = extraRowActions.find(ra => ra.value === action);
      if (reg) {
        const qtyRaw = parseInt(qtyEl.value, 10);
        const wantQty = (!qtyRaw || qtyRaw <= 0) ? 1 : qtyRaw;
        const finalQty = isPetAction(action) ? 1 : Math.min(wantQty, currentQty);
        cleanup();
        try {
          reg.handler({ itemName, imageUrl, currentQty, key, itemId, qty: finalQty, actionTitle });
        } catch (e) {
          console.warn('[NPH SDB] row action handler failed:', e);
        }
        return;
      }
      const qty = parseInt(qtyEl.value, 10);
      if (!action || !qty || qty <= 0) { cleanup(); return; }
      const finalQty = isPetAction(action) ? 1 : Math.min(qty, currentQty);
      cleanup();
      runSdbAction(itemName, finalQty, action, key, itemId, undefined, actionTitle);
    }

    // Pet actions ignore qty — pin to 1 and disable the input so the UI
    // reflects what'll actually be sent. Flips back when the user picks
    // a non-pet action.
    function syncQtyEnableForAction() {
      if (isPetAction(selectEl.value)) {
        qtyEl.value = '1';
        qtyEl.disabled = true;
        qtyEl.title = 'Pet actions are single-shot — qty is fixed at 1';
      } else {
        qtyEl.disabled = false;
        qtyEl.title = '';
      }
    }
    selectEl.addEventListener('change', onActionChange);

    document.addEventListener('keydown', onKey);
    body.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-pick]');
      if (!btn) return;
      if (btn.dataset.pick === 'cancel') cleanup();
      else if (btn.dataset.pick === 'submit') submit();
    });

    // Resolve the per-item action list. Hits the cache instantly for
    // re-opens; otherwise drives the iframe to scrape the row and
    // additionally surfaces the server-truth qty (see discoverItemActions).
    discoverItemActions(itemName, itemId).then(({ options, qty }) => {
      if (!body.isConnected) return;

      // Server-truth qty sync — if the iframe trip exposed a fresh qty
      // and it disagrees with what we opened the picker with, reconcile
      // the local store, clamp the picker's qty input, and refresh the
      // item card display. Skipped silently when the discover call hit
      // the cache (qty === null) so we don't blow away a known-good
      // local value with stale assumptions.
      if (qty != null && qty !== currentQty) {
        sdbDbg('picker qty sync', { itemName, was: currentQty, now: qty });
        syncItemQtyFromServer(key, itemId, qty);
        currentQty = qty;
        qtyEl.max = String(currentQty);
        if (parseInt(qtyEl.value, 10) > currentQty) qtyEl.value = String(currentQty);
        const qtyDisplay = body.querySelector('.nph-sdbb-dialog-item-qty');
        if (qtyDisplay) {
          if (currentQty > 0) qtyDisplay.textContent = '× ' + currentQty + ' in SDB';
          else qtyDisplay.remove();
        }
        // Re-render the open panel so the row that the picker came
        // from shows the corrected qty too.
        try { renderPanel(); } catch (_) { /* ignore */ }
      }

      if (!options || options.length === 0) {
        selectEl.innerHTML = '<option value="" disabled selected>No actions available for this item</option>';
        return;
      }

      // Group pet:<verb>:<pet> actions by verb. A verb with ≥2 pets collapses
      // to ONE "Read to… (N pets)" entry that opens a pet grid; a lone pet, or
      // a non-pet action, stays a normal option. This keeps the dropdown short
      // for players with many pets.
      const petGroups = {};
      const flat = [];
      for (const o of options) {
        const m = /^pet:([^:]+):(.+)$/.exec(o.value);
        if (m) {
          const prefix = 'pet:' + m[1] + ':';
          (petGroups[prefix] = petGroups[prefix] || []).push({ petName: m[2], value: o.value, label: o.label });
        } else {
          flat.push(o);
        }
      }
      groupData = {};
      let optsHtml = flat.map(o =>
        '<option value="' + escapeAttr(o.value) + '">' + escapeHtml(o.label) + '</option>'
      ).join('');
      for (const prefix in petGroups) {
        const pets = petGroups[prefix];
        if (pets.length >= 2) {
          const sentinel = PET_GROUP_PREFIX + prefix;
          groupData[sentinel] = { prefix, pets };
          optsHtml += '<option value="' + escapeAttr(sentinel) + '">'
            + escapeHtml(petVerbLabel(prefix)) + ' (' + pets.length + ' pets)</option>';
        } else {
          optsHtml += '<option value="' + escapeAttr(pets[0].value) + '">'
            + escapeHtml(pets[0].label) + '</option>';
        }
      }
      // Registry actions that render their own dropdown option (label set) —
      // e.g. the power patch's "Give to Multiple Neofriends". Handler-only
      // registrations (no label, like the native neofriend/auction/tradingpost
      // dispatch) are skipped here since their option already comes from the
      // server list. `showWhen` gates visibility on the server-offered actions
      // (the multi-gift action only shows when the item is giftable).
      const serverValues = options.map(o => o.value);
      for (const ra of extraRowActions) {
        if (!ra.label) continue;
        if (ra.showWhen && !ra.showWhen(serverValues)) continue;
        optsHtml += '<option value="' + escapeAttr(ra.value) + '">' + escapeHtml(ra.label) + '</option>';
      }
      selectEl.innerHTML = optsHtml;
      selectEl.disabled = false;
      submitBtn.disabled = false;
      onActionChange();
      try { qtyEl.focus(); qtyEl.select(); } catch {}
    });
  }

  // ─── Recipient & Auction Param Dialogs ──────────────────────────────────
  // Show the same recipient widgets the SDB modal would (neofriend select
  // populated from window.__sdbData.neofriends + free-text fallback) but
  // collect first so we have the data ready when the iframe modal opens.
  // For multi-recipient gifting, the free-text accepts comma-separated
  // usernames; we collapse the select's value into the free-text list at
  // submit. Persists the last submitted value to localStorage so common
  // recipients are one-keystroke.

  function getNeofriendsList() {
    return (sdbDataCache && Array.isArray(sdbDataCache.neofriends)) ? sdbDataCache.neofriends : [];
  }

  // Collect a SINGLE recipient username. Calls `cb(recipient)` with the
  // chosen username on submit, `cb(null)` on cancel. One item, one gift,
  // one neofriend — there is no multi-recipient path here. Pre-fills with
  // the last-used recipient.
  //
  // `opts` (optional) supplies item context for the item card at the top:
  //   { itemName, imageUrl, currentQty }
  function showNeofriendDialog(cb, opts) {
    opts = opts || {};
    const win = NPH.ui.window({
      resizable: true,
      persistPosition: true,
      minimizable: true,
      closable: true,
      id: 'nph-sdb-neofriend-dialog',
      title: 'Give to Neofriend',
      width: 380,
      height: 520,
      minWidth: 320,
      minHeight: 360,
    });

    const neofriends = getNeofriendsList();
    let lastRecipient = '';
    try {
      // Stored value may be a legacy comma list — take the first name.
      lastRecipient = (localStorage.getItem(NEOFRIEND_KEY) || '').split(',')[0].trim();
    } catch {}

    const nfItemsHtml = neofriends.map(n => {
      const lc = n.toLowerCase();
      return '<li data-nf-name="' + escapeAttr(lc) + '">'
        + '<button type="button" class="nph-sdbb-dialog-nf-pick" data-nf-pick'
        + ' value="' + escapeAttr(n) + '">' + escapeHtml(n) + '</button></li>';
    }).join('');

    const itemCard = opts.itemName
      ? itemCardHtml(opts.itemName, opts.imageUrl || '', opts.currentQty)
      : '';

    const body = document.createElement('div');
    body.className = 'nph-sdbb-dialog';
    const nfBlock = neofriends.length
      ? '<input type="text" class="nph-ui-input nph-sdbb-dialog-nf-filter"'
        + ' data-nf-filter placeholder="Filter neofriends…">'
        + '<ul class="nph-sdbb-dialog-nf-list" data-nf-list>' + nfItemsHtml + '</ul>'
        + '<div class="nph-sdbb-dialog-nf-noresults" data-nf-noresults hidden>No matches.</div>'
      : '<div class="nph-sdbb-dialog-nf-empty">No neofriends loaded — type a name below.</div>';
    body.innerHTML = ''
      + itemCard
      + '<div class="nph-sdbb-dialog-row">'
      + '<span class="nph-sdbb-dialog-label">Pick from Neofriends</span>'
      + nfBlock
      + '</div>'
      + '<label class="nph-sdbb-dialog-row">'
      + '<span class="nph-sdbb-dialog-label">Recipient</span>'
      + '<input type="text" class="nph-ui-input" data-nf-input'
      + ' placeholder="username"'
      + ' value="' + escapeAttr(lastRecipient) + '">'
      + '</label>'
      + '<div class="nph-sdbb-dialog-summary" data-nf-summary></div>'
      + '<div class="nph-sdbb-dialog-footer">'
      + '<button class="nph-ui-btn" data-dlg-cancel>Cancel</button>'
      + '<button class="nph-ui-btn nph-ui-btn-primary" data-dlg-submit>Submit</button>'
      + '</div>';
    win.setContent(body);

    const filterEl = body.querySelector('[data-nf-filter]');
    const listEl = body.querySelector('[data-nf-list]');
    const noResultsEl = body.querySelector('[data-nf-noresults]');
    const inputEl = body.querySelector('[data-nf-input]');
    const summaryEl = body.querySelector('[data-nf-summary]');
    const cancelBtn = body.querySelector('[data-dlg-cancel]');
    const submitBtn = body.querySelector('[data-dlg-submit]');

    // The recipient is whatever's in the text input (a username can't
    // contain a comma, so a stray one just gets trimmed off).
    function getRecipient() {
      return inputEl.value.split(',')[0].trim();
    }

    // Filter the visible neofriends (case-insensitive substring).
    function applyFilter() {
      if (!listEl) return;
      const q = filterEl ? filterEl.value.trim().toLowerCase() : '';
      let visible = 0;
      for (const li of listEl.children) {
        const name = li.getAttribute('data-nf-name') || '';
        const show = !q || name.includes(q);
        li.hidden = !show;
        if (show) visible++;
      }
      if (noResultsEl) noResultsEl.hidden = visible !== 0;
    }

    // Highlight the list row matching the current input value (if any).
    function syncListSelection() {
      if (!listEl) return;
      const lc = getRecipient().toLowerCase();
      for (const li of listEl.children) {
        const btn = li.querySelector('[data-nf-pick]');
        if (btn) btn.classList.toggle('is-selected', (li.getAttribute('data-nf-name') || '') === lc);
      }
    }

    function renderSummary() {
      const recipient = getRecipient();
      let invalid = false;
      let html = '';
      if (!recipient) {
        invalid = true;
        html = '<div class="nph-ui-text-dim" style="font-style:italic;">'
          + 'Pick or type one neofriend.</div>';
      } else if (typeof opts.currentQty === 'number' && opts.currentQty < 1) {
        invalid = true;
        html = '<div style="color:var(--nph-ui-color-error,#e74c3c);font-weight:700;">'
          + '⚠ This item is no longer in your SDB.</div>';
      } else {
        const what = opts.itemName ? escapeHtml(opts.itemName) : 'this item';
        html = '<div>Gifting <b>' + what + '</b> to <b>' + escapeHtml(recipient) + '</b>.</div>';
      }
      summaryEl.innerHTML = html;
      submitBtn.disabled = invalid;
      syncListSelection();
    }
    applyFilter();
    renderSummary();
    inputEl.addEventListener('input', renderSummary);

    if (filterEl) {
      filterEl.addEventListener('input', applyFilter);
    }
    if (listEl) {
      // Clicking a name fills the recipient input (single-select).
      listEl.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-nf-pick]');
        if (!btn) return;
        ev.preventDefault();
        inputEl.value = btn.value;
        renderSummary();
        inputEl.focus();
      });
    }

    const done = (ok) => {
      let recipient = null;
      if (ok) {
        recipient = getRecipient();
        if (!recipient) {
          try { win.close(); } catch {}
          document.removeEventListener('keydown', onKey);
          cb(null);
          return;
        }
        try { localStorage.setItem(NEOFRIEND_KEY, recipient); } catch {}
      }
      try { win.close(); } catch {}
      document.removeEventListener('keydown', onKey);
      cb(recipient);
    };
    function onKey(ev) {
      if (ev.key === 'Escape') done(false);
      else if (ev.key === 'Enter' && document.activeElement !== filterEl && !submitBtn.disabled) {
        done(true);
      }
    }
    document.addEventListener('keydown', onKey);
    cancelBtn.addEventListener('click', () => done(false));
    submitBtn.addEventListener('click', () => {
      if (submitBtn.disabled) return;
      done(true);
    });
    setTimeout(() => {
      try {
        const target = filterEl || inputEl;
        target.focus();
        if (target === inputEl) target.select();
      } catch {}
    }, 0);
  }

  // Collect the four auction params. Pre-fills with the last-used values.
  // `opts.itemName` / `opts.imageUrl` / `opts.currentQty` populate the item
  // card at the top — omit for a generic dialog (not used today; auction
  // is solo-only).
  function showAuctionDialog(cb, opts) {
    opts = opts || {};
    const win = NPH.ui.window({
      resizable: true,
      persistPosition: true,
      minimizable: true,
      closable: true,
      id: 'nph-sdb-auction-dialog',
      title: 'Put Up for Auction',
      width: 380,
      height: 540,
      minWidth: 320,
      minHeight: 400,
    });

    let last = { startPrice: '', minIncrement: '', lengthHours: '1', neofriendsOnly: false };
    try {
      const raw = localStorage.getItem(AUCTION_KEY);
      if (raw) Object.assign(last, JSON.parse(raw) || {});
    } catch {}

    const lengthOptions = [1, 2, 3, 4, 6, 9, 12, 18, 24, 48]
      .map(h => '<option value="' + h + '"' + (String(last.lengthHours) === String(h) ? ' selected' : '') + '>'
        + (h === 1 ? 'One Hour'
            : h === 2 ? 'Two Hours'
            : h === 3 ? 'Three Hours'
            : h === 4 ? 'Four Hours'
            : h === 6 ? 'Six Hours'
            : h === 9 ? 'Nine Hours'
            : h === 12 ? 'Twelve Hours'
            : h === 18 ? 'Eighteen Hours'
            : h === 24 ? 'One Day'
            : 'Two Days')
        + '</option>')
      .join('');

    const itemCard = opts.itemName
      ? itemCardHtml(opts.itemName, opts.imageUrl || '', opts.currentQty)
      : '';

    const body = document.createElement('div');
    body.className = 'nph-sdbb-dialog';
    body.innerHTML = ''
      + itemCard
      + '<label class="nph-sdbb-dialog-row">'
      + '<span class="nph-sdbb-dialog-label">Start Price (NP)</span>'
      + '<input type="number" class="nph-ui-input" data-au-start min="1" max="50000000"'
      + ' value="' + escapeAttr(last.startPrice || '') + '"></label>'
      + '<label class="nph-sdbb-dialog-row">'
      + '<span class="nph-sdbb-dialog-label">Min. Increment (NP)</span>'
      + '<input type="number" class="nph-ui-input" data-au-inc min="1"'
      + ' value="' + escapeAttr(last.minIncrement || '') + '"></label>'
      + '<label class="nph-sdbb-dialog-row">'
      + '<span class="nph-sdbb-dialog-label">Auction Length</span>'
      + '<select class="nph-ui-select" data-au-len>'
      + lengthOptions + '</select></label>'
      + '<label class="nph-sdbb-dialog-checkbox-row">'
      + '<input type="checkbox" data-au-nfonly' + (last.neofriendsOnly ? ' checked' : '') + '>'
      + ' Neofriends Only</label>'
      + '<div class="nph-sdbb-dialog-footer">'
      + '<button class="nph-ui-btn" data-dlg-cancel>Cancel</button>'
      + '<button class="nph-ui-btn nph-ui-btn-primary" data-dlg-submit>Submit</button>'
      + '</div>';
    win.setContent(body);

    const startEl = body.querySelector('[data-au-start]');
    const incEl = body.querySelector('[data-au-inc]');
    const lenEl = body.querySelector('[data-au-len]');
    const nfEl = body.querySelector('[data-au-nfonly]');
    const cancelBtn = body.querySelector('[data-dlg-cancel]');
    const submitBtn = body.querySelector('[data-dlg-submit]');

    const done = (ok) => {
      let params = null;
      if (ok) {
        const startPrice = parseInt(startEl.value, 10);
        const minIncrement = parseInt(incEl.value, 10);
        const lengthHours = parseInt(lenEl.value, 10);
        const neofriendsOnly = !!nfEl.checked;
        if (!startPrice || startPrice < 1 || !minIncrement || minIncrement < 1 || !lengthHours) {
          alert('Auction needs a positive Start Price, Min. Increment, and length.');
          return;
        }
        params = { startPrice, minIncrement, lengthHours, neofriendsOnly };
        try { localStorage.setItem(AUCTION_KEY, JSON.stringify(params)); } catch {}
      }
      document.removeEventListener('keydown', onKey);
      try { win.close(); } catch {}
      cb(params);
    };
    function onKey(ev) {
      if (ev.key === 'Escape') done(false);
      else if (ev.key === 'Enter') done(true);
    }
    document.addEventListener('keydown', onKey);
    cancelBtn.addEventListener('click', () => done(false));
    submitBtn.addEventListener('click', () => done(true));
    setTimeout(() => { try { startEl.focus(); startEl.select(); } catch {} }, 0);
  }

  // ─── Tracked-Items Footer Menu + Auto-Index ─────────────────────────────
  // Right-click on the footer "Tracked Items" count opens this. Two options:
  // run auto-index (walks the SDB pages in a hidden iframe), or wipe the
  // local cache.

  let autoIndexState = { running: false, cancelled: false };

  function showTrackedMenu(e) {
    if (NPH.themeBase && NPH.themeBase.dismissContextMenu) NPH.themeBase.dismissContextMenu();

    const inv = loadInventory();
    const lastDate = inv.lastIndexed ? new Date(inv.lastIndexed).toLocaleString() : 'never';

    const indexLabel = autoIndexState.running
      ? 'Indexing in progress…'
      : 'Auto-index all SDB pages…';

    NPH.ui.menu({
      x: e.clientX, y: e.clientY,
      items: [
        { label: indexLabel, disabled: autoIndexState.running, onClick: autoIndexAll },
        { label: 'Clear all tracked data…', onClick: () => {
          if (confirm('Clear all SDB tracking data?\n\nThis wipes the local cache only — your actual SDB is untouched.')) {
            saveInventory({ items: {}, lastIndexed: null, totalItems: 0, totalQty: 0 });
            refreshCache().then(renderPanel);
          }
        }},
        { label: 'Last indexed: ' + lastDate, disabled: true },
      ],
    });
  }

  // Walks SDB pages in the persistent iframe, scraping each. Drives
  // pagination by clicking `.sdb-pagination-next` — the Vue page doesn't
  // expose page URLs reliably (the pagination buttons are buttons, not
  // links). Wipes existing tracking up-front so stale entries (items
  // removed outside our tracker) don't linger after a full re-index.
  // Tags persist — they live in their own storage key. Cancel button on
  // the toast flips a flag the loop checks between pages.
  // ─── Price Catch-up (deferred itemdb fetch) ─────────────────────────────
  // Indexing a full SDB writes hundreds-to-thousands of items in one go.
  // Fetching prices for all of them inline against itemdb's `get-many`
  // endpoint blows past the rate limit fast. Instead we:
  //   1. Write a stub record `{ name, image_id, ts: 0, price: null }` to
  //      the global items store for any scraped item we don't already
  //      have. The `ts: 0` sentinel marks it as "needs lookup".
  //   2. A background tick (running in every open tab) periodically
  //      scoops up to PRICE_FETCH_BATCH stubs at a time and posts them
  //      to itemdb. Successful fetches overwrite the stub with the real
  //      record (ts > 0). Items itemdb doesn't return get `ts: now,
  //      price: null` so we don't keep retrying them.
  //   3. Cross-tab pacing via a localStorage timestamp. Cooldown after a
  //      batch is proportional to batch size:
  //          cooldown = (batchSize / PRICE_FETCH_BATCH) * INTERVAL_MS
  //      So small ad-hoc backfills (a few items) flow near-realtime,
  //      while a full re-index naturally throttles to ~90/min sustained.
  //   4. Visibility-gated: hidden tabs don't tick (no point spending
  //      itemdb quota for a tab no one's looking at; once focused, the
  //      next tick picks up where we left off).

  const PRICE_FETCH_INTERVAL_MS = 60000;
  const PRICE_FETCH_BATCH = 90;

  function _priceNextAllowed() {
    try { return parseInt(localStorage.getItem(PRICE_FETCH_PACING_KEY) || '0', 10) || 0; }
    catch { return 0; }
  }
  function _setPriceNextAllowed(ts) {
    try { localStorage.setItem(PRICE_FETCH_PACING_KEY, String(ts)); } catch {}
  }

  // Active catch-up session — a single live notification that updates
  // across batch ticks until the stub queue drains, then settles. New
  // sessions spawn after a full drain when fresh stubs appear.
  // Shape: { handle, processed }
  let _catchupSession = null;

  async function _countUnresolvedStubs() {
    try {
      return await NPH.db.count('items', {
        index: 'ts',
        range: NPH.db.range.upperBound(0),
      });
    } catch { return 0; }
  }

  function _finalizeCatchupSession() {
    if (!_catchupSession) return;
    const session = _catchupSession;
    _catchupSession = null;
    session.handle.update({
      state: 'success',
      progress: { done: session.processed, total: Math.max(session.processed, 1) },
      message: 'Resolved ' + session.processed + ' price' + (session.processed === 1 ? '' : 's'),
    });
  }

  // Write `{ ts: 0 }` stubs for any scraped item not already in the
  // global `items` store with a non-zero ts. Existing real records are
  // left untouched.
  async function ensurePriceStubs(items) {
    if (!items || items.length === 0) return;
    if (!NPH.items?.saveItems || !NPH.items?.getItem) return;
    const stubs = [];
    for (const item of items) {
      if (!item || !item.name) continue;
      const existing = await NPH.items.getItem(item.name);
      if (existing && existing.ts && existing.ts > 0) continue;
      stubs.push({
        name: item.name.toLowerCase(),
        displayName: item.name,
        image_id: item.image ? extractImageId(item.image) : (item.image_id || null),
        price: null,
        ts: 0,
        item_id: existing && existing.item_id || null,
      });
    }
    if (stubs.length > 0) await NPH.items.saveItems(stubs);
  }

  async function priceCatchupTick() {
    if (typeof document !== 'undefined' && document.visibilityState && document.visibilityState !== 'visible') return;
    if (!NPH.items?.fetchItems || !NPH.db) return;

    // Cross-tab pacing — whichever tab ticks after the cooldown wins.
    if (Date.now() < _priceNextAllowed()) return;

    // Find up to PRICE_FETCH_BATCH unresolved records (ts === 0).
    let stubs;
    try {
      stubs = await NPH.db.query('items', {
        index: 'ts',
        range: NPH.db.range.upperBound(0),
        limit: PRICE_FETCH_BATCH,
      });
    } catch (err) {
      sdbDbg('price catchup: query failed', err && err.message);
      return;
    }
    if (!stubs || stubs.length === 0) {
      // Queue drained — finalize any session that was running.
      _finalizeCatchupSession();
      return;
    }

    // Claim the pacing slot BEFORE the fetch so a failure (network drop,
    // itemdb 429) still spaces the next attempt and we don't thrash.
    const cooldown = Math.max(1000, (stubs.length / PRICE_FETCH_BATCH) * PRICE_FETCH_INTERVAL_MS);
    _setPriceNextAllowed(Date.now() + cooldown);

    // Spin up a session notification if this is the first batch in a
    // catch-up run. Total = current batch + everything still queued
    // behind it (we count once at session start; new arrivals during
    // the session expand total naturally as remaining grows).
    if (!_catchupSession && NPH.notify) {
      const totalRemaining = await _countUnresolvedStubs();
      const initialTotal = Math.max(totalRemaining, stubs.length);
      const handle = NPH.notify(initialTotal + ' price' + (initialTotal === 1 ? '' : 's') + ' to resolve', {
        state: 'running',
        source: 'sdb',
        group: 'Item Prices',
        progress: { done: 0, total: initialTotal },
        // Can't safely cancel itemdb fetches mid-flight, and there's no
        // useful "stop catching up" action — the queue just sits there
        // either way. Skip the ✕ to keep the toast non-interactive.
        cancellable: false,
      });
      _catchupSession = { handle: handle, processed: 0 };
    }

    const names = stubs.map(s => s.displayName || s.name);
    sdbDbg('price catchup: fetching', names.length, 'items, cooldown', Math.round(cooldown), 'ms');

    let fetched;
    try { fetched = await NPH.items.fetchItems(names); }
    catch (err) {
      sdbDbg('price catchup: fetch failed', err && err.message);
      return; // Pacing already set; next tick retries after cooldown.
    }

    // Mark "not found on itemdb" stubs as resolved-but-empty so we don't
    // retry them indefinitely. fetchItems auto-saves whatever itemdb
    // returned; we just need to seal the misses.
    const returned = new Set((fetched || []).map(r => r.name && r.name.toLowerCase()).filter(Boolean));
    const sealed = [];
    for (const s of stubs) {
      if (returned.has(s.name)) continue;
      sealed.push({
        name: s.name,
        displayName: s.displayName || s.name,
        image_id: s.image_id || null,
        price: null,
        ts: Date.now(),
        item_id: s.item_id || null,
      });
    }
    if (sealed.length > 0 && NPH.items?.saveItems) {
      try { await NPH.items.saveItems(sealed); } catch (err) { sdbDbg('price catchup: seal failed', err && err.message); }
    }

    // Update the session notification with the new progress count. If
    // remaining hit zero on this batch, finalize immediately rather
    // than waiting for the next tick to see the empty queue.
    if (_catchupSession) {
      _catchupSession.processed += stubs.length;
      const remaining = await _countUnresolvedStubs();
      if (remaining === 0) {
        _finalizeCatchupSession();
      } else {
        const total = _catchupSession.processed + remaining;
        _catchupSession.handle.update({
          progress: { done: _catchupSession.processed, total: total },
          message: remaining + ' price' + (remaining === 1 ? '' : 's') + ' remaining',
        });
      }
    }
  }

  // Start the catch-up loop. One immediate tick to drain any leftover
  // stubs from prior sessions, then a steady interval.
  setTimeout(() => { priceCatchupTick(); }, 2000);
  setInterval(priceCatchupTick, PRICE_FETCH_INTERVAL_MS);
  // Resume promptly when the tab regains focus (interval may have idled
  // through a hidden window).
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') priceCatchupTick();
    });
  }

  function autoIndexAll() {
    if (autoIndexState.running) return;
    if (!confirm('Auto-index will scan all SDB pages and replace your current tracking data.\n\nThis may take a minute or two depending on inventory size. Continue?')) {
      return;
    }

    autoIndexState.running = true;
    autoIndexState.cancelled = false;

    const REQUEST_DELAY = 400;

    // Live notification — starts running immediately (no drainer queue
    // to wait on). Progress bar fills in once we know totalPages.
    // Cancel handler flips autoIndexState.cancelled so the page-walk
    // loop exits at its next iteration boundary; the handler does NOT
    // dismiss the toast (the async work owns the terminal transition).
    const handle = NPH.notify ? NPH.notify('Indexing SDB…', {
      state: 'running',
      source: 'sdb',
      group: 'Index SDB',
      cancellable: true,
    }) : null;

    if (handle && typeof handle.onCancel === 'function') {
      handle.onCancel(() => {
        autoIndexState.cancelled = true;
        handle.update({
          message: 'Cancelling…',
          cancellable: false,
        });
      });
    }

    // Wipe upfront. We rebuild from scrape, so a partial index after cancel
    // still represents real SDB state — just incomplete.
    saveInventory({ items: {}, lastIndexed: null, totalItems: 0, totalQty: 0 });

    (async () => {
      let pagesScanned = 0;
      let itemsFound = 0;
      let totalPages = 0;
      let error = null;

      try {
        await withSdbIframe(async () => {
          const frame = ensureSdbIframe();
          await navigateSdbIframe('/safetydeposit.phtml?nph_managed=1');
          const doc = frame.contentDocument || (frame.contentWindow && frame.contentWindow.document);
          if (!doc) throw new Error('iframe document inaccessible');

          await waitForSdbVueMount(doc, 15000);

          // Warm sdbDataCache while we're here — the action picker uses it.
          if (frame.contentWindow && frame.contentWindow.__sdbData) {
            sdbDataCache = frame.contentWindow.__sdbData;
          }

          // Bump display-per-page to 90 — drops a typical 1390-item box from
          // 47 to 16 pages, ~3× fewer pagination clicks/renders to walk.
          // No-op if the dropdown isn't present, already at 90, or the page
          // doesn't repaint in time.
          const dpp = findDisplayPerPageSelect(doc);
          const win = frame.contentWindow;
          if (dpp && dpp.value !== '90') {
            const before = dpp.value;
            const firstNameEl = doc.querySelector('.sdb-table tbody tr .sdb-item-name');
            const beforeName = firstNameEl ? firstNameEl.textContent.trim() : '';
            sdbDbg('autoIndex bumping display-per-page', before, '→ 90');
            setNativeValue(dpp, '90', win);
            fireEvt(dpp, 'change', win);
            fireEvt(dpp, 'input', win);
            // Wait for Vue to repaint the table with the new page size.
            // First-row name will change because we're now showing 3× as
            // many rows ordered identically. Cap with a soft timeout — if
            // it doesn't repaint, just proceed at whatever size we had.
            await waitForFirstRowChange(doc, beforeName, 6000);
            await wait(150);
          }

          totalPages = getTotalPages(doc);
          if (!totalPages) {
            // .sdb-pagination-jump-total wasn't readable (single page, or the
            // SDB markup shifted) — without a denominator the progress bar can
            // never fill. Estimate pages from total item count ÷ page size so
            // the bar has a real total; the update loop's Math.max self-corrects
            // if the estimate runs short.
            const stats0 = getPageStats(doc);
            const pageSize = (dpp && parseInt(dpp.value, 10))
              || doc.querySelectorAll('.sdb-table tbody tr').length || 0;
            if (stats0.totalItems && pageSize) totalPages = Math.ceil(stats0.totalItems / pageSize);
          }
          sdbDbg('autoIndex initial', {
            url: (frame.contentWindow && frame.contentWindow.location.href) || null,
            totalPages,
            hasTable: !!doc.querySelector('.sdb-table'),
            hasTbody: !!doc.querySelector('.sdb-table tbody'),
            rawTrCount: doc.querySelectorAll('.sdb-table tbody tr').length,
            anyItemName: doc.querySelectorAll('.sdb-item-name').length,
            anyCheckbox: doc.querySelectorAll('input.sdb-item-checkbox').length,
            // If `#nph-iframe-content` exists the framework's strip ran
            // despite our opt-out — the most likely root cause if rows
            // are missing. Should always be false when nphRaw works.
            frameworkStripped: !!doc.querySelector('#nph-iframe-content'),
            firstRowHTML: (() => {
              const t = doc.querySelector('.sdb-table tbody tr');
              return t ? t.outerHTML.slice(0, 400) : null;
            })(),
            bodyClass: doc.body && doc.body.className,
            // Read the iframe element's attrs back from outside, so we can
            // confirm the opt-out flag still on the element at scrape time.
            iframeNphRaw: frame.dataset.nphRaw,
            iframeAttrNphRaw: frame.getAttribute('data-nph-raw'),
          });

          while (!autoIndexState.cancelled) {
            const items = scrapeCurrentPage(doc);
            const stats = getPageStats(doc);
            sdbDbg('autoIndex page', {
              page: pagesScanned + 1,
              itemsScraped: items.length,
              rawTrCount: doc.querySelectorAll('.sdb-table tbody tr').length,
              stats,
              firstItemName: items[0] && items[0].name,
            });

            if (items.length > 0) {
              // Resolve item_ids for any new names we haven't cached yet —
              // matches the on-page flow so we don't end up with parallel
              // name-keyed + id-keyed copies of the same item.
              await buildItemIdMap(items.map((i) => i.name));
              // Write stubs for items not yet in the global items store
              // so the background price-catchup picks them up — avoids
              // hammering itemdb inline during a full SDB walk.
              await ensurePriceStubs(items);

              const cur = loadInventory();
              for (const item of items) {
                const imageId = item.image ? extractImageId(item.image) : '';
                const key = findExistingKey(cur, item.name, item.id, imageId) || itemKey(item.name);
                cur.items[key] = { ...item };
              }
              cur.lastIndexed = Date.now();
              if (stats.totalItems) cur.totalItems = stats.totalItems;
              if (stats.totalQty) cur.totalQty = stats.totalQty;
              saveInventory(cur);
              itemsFound += items.length;
            }

            pagesScanned++;
            if (handle) {
              // Never let done exceed total (estimate could run short) — that
              // would push the bar past 100%. Math.max keeps it monotonic and
              // bounded so the fill tracks real progress.
              const totalEst = totalPages ? Math.max(totalPages, pagesScanned) : 0;
              const totalPart = totalEst ? ' of ' + totalEst : '';
              handle.update({
                message: 'Page ' + pagesScanned + totalPart + ' · ' + itemsFound + ' items',
                progress: totalEst ? { done: pagesScanned, total: totalEst } : null,
              });
            }

            // Stop conditions: explicit cap, empty page, or no next button.
            if (totalPages && pagesScanned >= totalPages) break;
            if (items.length === 0) break;

            const nextBtn = doc.querySelector('.sdb-pagination-next');
            if (!nextBtn || nextBtn.disabled || nextBtn.hasAttribute('disabled')) break;

            // Capture a marker for the current page so we can detect when
            // Vue has actually swapped to the next page's row set.
            const firstNameEl = doc.querySelector('.sdb-table tbody tr .sdb-item-name');
            const beforeName = firstNameEl ? firstNameEl.textContent.trim() : '';

            nextBtn.click();

            // Wait for the table to repaint with a different first row.
            await waitForFirstRowChange(doc, beforeName, 10000);
            await wait(REQUEST_DELAY);
          }
        });
      } catch (err) {
        error = err;
      }

      autoIndexState.running = false;

      if (handle) {
        if (error) {
          handle.update({
            state: 'error',
            message: 'Indexing failed: ' + (error.message || String(error)),
            cancellable: false,
          });
        } else if (autoIndexState.cancelled) {
          handle.update({
            state: 'error',
            message: 'Cancelled — saved ' + itemsFound + ' items from ' + pagesScanned + ' page(s)',
            cancellable: false,
          });
        } else {
          handle.update({
            state: 'success',
            message: 'Indexed ' + itemsFound + ' items from ' + pagesScanned + ' page(s)',
            cancellable: false,
          });
        }
      }

      refreshCache().then(renderPanel);
      // Kick the catchup loop now so the user starts seeing prices fill
      // in promptly rather than waiting for the next 60s interval tick.
      // Pacing token still applies so this is safe against other tabs.
      priceCatchupTick();
    })();
  }

  // Poll the iframe table until its first row's name changes (Vue has
  // swapped pages) or the timeout elapses. Cheaper than wiring per-page
  // MutationObservers and good enough for the auto-index loop's cadence.
  function waitForFirstRowChange(doc, beforeName, timeoutMs) {
    return new Promise((resolve) => {
      const start = Date.now();
      const tick = () => {
        const el = doc.querySelector('.sdb-table tbody tr .sdb-item-name');
        const now = el ? el.textContent.trim() : '';
        if (now && now !== beforeName) { resolve(); return; }
        if (Date.now() - start > timeoutMs) { resolve(); return; }
        setTimeout(tick, 80);
      };
      tick();
    });
  }

  // Same idea as waitForFirstRowChange but watches the row count instead.
  // For operations like display-per-page bumps where the first row stays
  // put but more rows append below it, first-row-change never fires.
  function waitForRowCountChange(doc, beforeCount, timeoutMs) {
    return new Promise((resolve) => {
      const start = Date.now();
      const tick = () => {
        const now = doc.querySelectorAll('.sdb-item-name').length;
        if (now !== beforeCount) { resolve(); return; }
        if (Date.now() - start > timeoutMs) { resolve(); return; }
        setTimeout(tick, 80);
      };
      tick();
    });
  }

  function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

  // Comma-separated tag editor — simplest UI that lets the user add+remove
  // multiple tags at once. Empty input clears all tags for the item.
  function editTags(itemName) {
    const before = getTagsFor(itemName);
    const beforeSet = new Set(before.map(s => s.toLowerCase()));
    const raw = prompt('Tags for "' + itemName + '" (comma-separated):', before.join(', '));
    if (raw === null) return;
    const list = raw.split(',').map(s => s.trim()).filter(Boolean);
    // Remember the newest tag added so the row menu can offer a one-click
    // apply to other items in this session.
    const added = list.filter(t => !beforeSet.has(t.toLowerCase()));
    if (added.length) lastTag = added[added.length - 1];
    setTagsFor(itemName, list);
    renderPanel();
  }

  // Quick toggle for the most-recently-added tag. If the item already has
  // it (e.g. accidental click), remove it. Otherwise add it. lastTag stays
  // pinned so the user can keep stamping the same tag down the list.
  function quickTagToggle(itemName) {
    if (!lastTag) return;
    const current = getTagsFor(itemName);
    const idx = current.findIndex(t => t.toLowerCase() === lastTag.toLowerCase());
    if (idx >= 0) {
      const next = current.slice();
      next.splice(idx, 1);
      setTagsFor(itemName, next);
    } else {
      setTagsFor(itemName, current.concat([lastTag]));
    }
    renderPanel();
  }

  // ─── Action Constants ───────────────────────────────────────────────────────
  // The Vue SDB exposes two action groups (see safetydeposit.inc):
  //   - UNIVERSAL_ACTIONS: surfaced by both the per-row `.sdb-action-select`
  //     AND the page-wide drawer's apply-to-all picker. These are guaranteed
  //     available on every item, regardless of type.
  //   - NON_UNIVERSAL_ACTIONS / pet:equip / pet:read: only ever appear in
  //     the per-row picker, and which ones the server populates depends on
  //     item type (books get :read, wearables/equipment get :equip, etc.).
  // Our row context menu shows the union; if the user picks an action the
  // server didn't offer for the item, postSdbAction surfaces the rejection
  // ("not offered for this item") instead of attempting the click.

  const UNIVERSAL_ACTIONS = [
    { value: 'inventory', label: 'Move to Inventory' },
    { value: 'shop',      label: 'Put into Shop' },
    { value: 'gallery',   label: 'Put into Gallery' },
    { value: 'donate',    label: 'Donate' },
    { value: 'discard',   label: 'Discard' },
  ];

  const NON_UNIVERSAL_ACTIONS = [
    { value: 'tradingpost', label: 'List on Trading Post' },
    { value: 'neofriend',   label: 'Give to Neofriend' },
    { value: 'auction',     label: 'Put up for Auction' },
  ];

  function actionLabel(action) {
    for (const a of UNIVERSAL_ACTIONS) if (a.value === action) return a.label;
    for (const a of NON_UNIVERSAL_ACTIONS) if (a.value === action) return a.label;
    if (action && action.indexOf('pet:equip:') === 0) return 'Equip ' + action.slice('pet:equip:'.length);
    if (action && action.indexOf('pet:read:')  === 0) return 'Read to ' + action.slice('pet:read:'.length);
    if (action && action.indexOf('pet:use:')   === 0) return 'Use ' + action.slice('pet:use:'.length);
    // Generic pet:<verb>:<arg> fallback so a new server action never surfaces as
    // a raw "pet:foo:bar" key in the toast title.
    const petM = action && action.match(/^pet:([^:]+):(.+)$/);
    if (petM) return petM[1].charAt(0).toUpperCase() + petM[1].slice(1) + ' ' + petM[2];
    return action || '';
  }

  function isUniversalAction(action) {
    return UNIVERSAL_ACTIONS.some(a => a.value === action);
  }

  // ─── Action Queue + Drain-time Batching ──────────────────────────────────────
  // Context-menu actions go through this queue rather than calling
  // postSdbAction directly. When the drainer picks the next slice of
  // work, it snapshots whatever's pending and aggregates: ops sharing the
  // same universal action (Inventory/Shop/Gallery/Donate/Discard) collapse
  // into a single bulk-drawer submit (one POST, one modal cycle for all
  // of them). Non-universal ops (Trading Post / Neofriend / Auction /
  // pet:*) and lone universal ops fall through to per-item postSdbAction.
  //
  // Each enqueue returns a per-item promise that resolves with that
  // specific item's outcome — runSdbAction's toast/storage bookkeeping
  // doesn't have to know whether the item rode a batch or a solo flow.

  const pendingSdbActions = []; // entries: { name, qty, action, itemId, resolve, reject, handle, cancelled }
  let actionDrainInFlight = false;
  let drainScheduled = false;
  // Tracks handle → wrapped entry so the cancel handler can locate an
  // entry even after the drainer has snapshotted it out of
  // pendingSdbActions but before its dispatcher has actually fired.
  const sdbEntryByHandle = new Map();

  // Grace window between the first enqueue in a batch and the drainer
  // taking its first snapshot. Lets rapid clicks that span more than one
  // sync tick still batch into a single bulk-drawer submit. Cancellation
  // is no longer gated by this window — entries remain cancellable right
  // up until their dispatcher is about to fire the HTTP call.
  const DRAIN_DEBOUNCE_MS = 600;

  function _scheduleDrain() {
    if (actionDrainInFlight || drainScheduled) return;
    drainScheduled = true;
    setTimeout(() => { drainScheduled = false; drainSdbActions(); }, DRAIN_DEBOUNCE_MS);
  }

  function _claimEntryForDispatch(entry) {
    // Called by each dispatcher just before it fires the network call.
    // Returns false if the entry was cancelled while waiting (in which
    // case the dispatcher should skip it and resolve with {cancelled}).
    if (entry.cancelled) {
      if (!entry._settled) {
        entry._settled = true;
        try { entry.resolve({ ok: false, cancelled: true }); } catch (_) { /* ignore */ }
      }
      if (entry.handle) sdbEntryByHandle.delete(entry.handle);
      return false;
    }
    if (entry.handle) {
      // cancellable:false strips the ✕ button — past this point we'd need
      // an AbortController to honor a cancel and SDB actions aren't set
      // up for that yet.
      try { entry.handle.update({ state: 'running', cancellable: false }); } catch (_) { /* ignore */ }
    }
    return true;
  }

  function _finalizeEntryDispatch(entry, outcome) {
    // Called after the dispatcher resolves an entry. Ensures the handle
    // lookup map doesn't leak and marks the entry as settled.
    entry._settled = true;
    if (entry.handle) sdbEntryByHandle.delete(entry.handle);
    if (outcome) entry._outcome = outcome; // for debugging
  }

  function enqueueSdbAction(entry) {
    return new Promise((resolve, reject) => {
      const wrapped = Object.assign({}, entry, { resolve, reject });
      pendingSdbActions.push(wrapped);
      if (wrapped.handle) sdbEntryByHandle.set(wrapped.handle, wrapped);
      sdbDbg('enqueue action', { name: entry.name, action: entry.action, depth: pendingSdbActions.length });
      _scheduleDrain();
    });
  }

  async function drainSdbActions() {
    if (actionDrainInFlight) return;
    actionDrainInFlight = true;
    try {
      while (pendingSdbActions.length > 0) {
        // Snapshot the whole pending list — anything that arrives mid-
        // batch will be picked up on the next loop iteration. The
        // snapshot is just for batching analysis; entries remain
        // cancellable until their dispatcher actually fires (see
        // _claimEntryForDispatch).
        const snapshot = pendingSdbActions.splice(0, pendingSdbActions.length);

        // Two buckets:
        //   - universalGroups: bulk drawer can apply ONE action to many
        //     items in one server round-trip (inventory/shop/donate/…).
        //   - soloEntries: everything else, one server round-trip each
        //     (auction, neofriend gift, pet:equip, pet:read).
        const universalGroups = new Map(); // action → entries[]
        const soloEntries = [];
        for (const e of snapshot) {
          if (isUniversalAction(e.action)) {
            const list = universalGroups.get(e.action) || [];
            list.push(e);
            universalGroups.set(e.action, list);
          } else {
            soloEntries.push(e);
          }
        }

        // Universal: ≥2 → bulk drawer; 1 → solo.
        for (const [action, entries] of universalGroups) {
          if (entries.length >= 2) {
            sdbDbg('drain: batching universal', { action, count: entries.length });
            await runBulkBatch(action, entries);
          } else {
            await runSoloEntry(entries[0]);
          }
        }
        // Anything else: per-item.
        for (const e of soloEntries) await runSoloEntry(e);
      }
    } finally {
      actionDrainInFlight = false;
      // If anything trickled in while we were exiting the loop, schedule
      // another drain — via the same debounce path so tail entries still
      // get a cancellation grace window.
      if (pendingSdbActions.length > 0) _scheduleDrain();
    }
  }

  // Build the rowKey used by applyRemove/applyClear from a queue entry.
  // Format must match rowKey({ name, id }) — "<lowercase name>#<id>".
  function entryRowKey(entry) {
    return String(entry.name || '').toLowerCase() + '#' + (entry.itemId || 0);
  }

  // Apply the per-entry storage side-effect of an outcome. Most actions
  // (Inventory/Shop/Donate/Discard/gift/auction) remove qty from the SDB, so
  // we decrement on `ok`. Pet actions are NOT uniformly destructive — read/eat
  // consume the item but groom/play do not — so postSdbAction reads the row's
  // authoritative remaining qty afterward and hands it back as
  // `outcome.remainingQty`. When present we reconcile to that exact value
  // instead of guessing a decrement. `notFound` means the SDB never saw the
  // item, so we wipe the entry to stay consistent with reality.
  // Called from the drainer so all entry points (runSdbAction's solo
  // wrapper, submitBulkSelection, external NPH.sdb.action) share the same
  // bookkeeping — no chance of one path forgetting to apply.
  function applyEntryOutcome(entry, outcome) {
    if (!outcome) return;
    const k = entryRowKey(entry);
    if (outcome.ok) {
      if (typeof outcome.remainingQty === 'number') {
        syncItemQtyFromServer(k, entry.itemId, outcome.remainingQty);
      } else {
        applyRemoveToStorage(k, entry.qty);
      }
    } else if (outcome.notFound) {
      applyClearFromStorage(k);
    }
  }

  async function runSoloEntry(entry) {
    // Last chance to cancel — claim flips state to 'running' and locks
    // out the ✕ button. If the entry was cancelled while waiting in the
    // drainer's local buckets, claim resolves it with {cancelled} and we
    // bail without touching the network.
    if (!_claimEntryForDispatch(entry)) return;
    try {
      const result = await postSdbAction(entry.name, entry.qty, entry.action, entry.itemId, entry.params);
      applyEntryOutcome(entry, result);
      entry.resolve(result);
      _finalizeEntryDispatch(entry, result);
    } catch (err) {
      entry.reject(err);
      _finalizeEntryDispatch(entry, null);
    }
  }

  async function runBulkBatch(action, entries) {
    // Filter cancelled entries before claiming the rest. Cancelled
    // entries get resolved here so their toasts settle even though the
    // batch never sees them.
    const live = [];
    for (const e of entries) {
      if (!_claimEntryForDispatch(e)) continue;
      live.push(e);
    }
    if (live.length === 0) return;
    if (live.length === 1) { await runSoloEntryAlreadyClaimed(live[0]); return; }

    let outcomes;
    try { outcomes = await postSdbBatch(action, live); }
    catch (err) {
      for (const e of live) {
        e.reject(err);
        _finalizeEntryDispatch(e, null);
      }
      return;
    }
    // postSdbBatch returns one outcome per input entry, in the same order.
    for (let i = 0; i < live.length; i++) {
      const outcome = outcomes[i] || { ok: false, error: 'batch outcome missing' };
      applyEntryOutcome(live[i], outcome);
      live[i].resolve(outcome);
      _finalizeEntryDispatch(live[i], outcome);
    }
  }

  // Same as runSoloEntry but assumes the caller already claimed the entry
  // (so we don't double-flip state from 'running' back through claim).
  async function runSoloEntryAlreadyClaimed(entry) {
    try {
      const result = await postSdbAction(entry.name, entry.qty, entry.action, entry.itemId, entry.params);
      applyEntryOutcome(entry, result);
      entry.resolve(result);
      _finalizeEntryDispatch(entry, result);
    } catch (err) {
      entry.reject(err);
      _finalizeEntryDispatch(entry, null);
    }
  }

  // ─── Persistent SDB Iframe + FIFO queue ─────────────────────────────────────
  // One off-screen iframe pinned to `/safetydeposit.phtml?nph_managed=1` for
  // the lifetime of the panel. All action dispatch + auto-index ops funnel
  // through `withSdbIframe` so they serialize — Vue's reactivity makes it
  // very easy to clobber yourself otherwise. Mirrors the inventory module's
  // `withIframe` queue (nph-inventory.user.js:802-810).

  let sdbIframe = null;
  let sdbIframeQueue = Promise.resolve();
  let sdbDataCache = null; // window.__sdbData snapshot (categories, pets, …)

  // Debug surface: OFF by default now that the driver is stable on the
  // production markup. When enabled (`NPH.sdbDebug(true)`), the iframe is
  // mounted on-screen (top-right) and postSdbAction logs every step. The
  // setting persists in localStorage 'nph:sdb-debug' ('1' = on, '0' or
  // missing = off).
  function isSdbDebug() {
    try {
      return localStorage.getItem(DEBUG_KEY) === '1';
    } catch { return false; }
  }
  function sdbDbg(...args) {
    if (isSdbDebug()) console.log('[NPH SDB Browse]', ...args);
  }
  NPH.sdbDebug = function (on) {
    try { localStorage.setItem(DEBUG_KEY, on ? '1' : '0'); } catch {}
    // Re-style any existing iframe so the change is visible immediately.
    if (sdbIframe) applySdbIframeStyle(sdbIframe);
    console.log('[NPH SDB Browse] debug', on ? 'ON' : 'off');
  };

  function applySdbIframeStyle(iframe) {
    if (isSdbDebug()) {
      // 1100px keeps us above the 1024px mobile breakpoint so the iframe
      // renders the desktop layout (sdb-col-select checkbox + native
      // <select> action picker) — the same DOM our driver targets in
      // production. Width-collapsing the iframe to fit a sidebar in debug
      // mode silently flipped it to mobile, which has a different
      // checkbox placement and a custom action-sheet trigger button.
      iframe.style.cssText = 'position:fixed; top:40px; right:20px;'
        + ' width:1100px; height:720px; max-width:calc(100vw - 40px);'
        + ' border:2px solid #00f; background:#fff;'
        + ' z-index:300000; opacity:1;'
        + ' box-shadow:0 8px 24px rgba(0,0,0,.5);';
      iframe.removeAttribute('aria-hidden');
    } else {
      // Larger than 1×1 so Vue's responsive layout sees a real viewport;
      // breakpoint at 1024px decides desktop vs mobile and we want desktop.
      iframe.style.cssText = 'position:fixed; left:-10000px; top:-10000px;'
        + ' width:1280px; height:768px; border:0; opacity:0;';
      iframe.setAttribute('aria-hidden', 'true');
    }
  }

  function withSdbIframe(fn) {
    const run = () => Promise.resolve().then(fn);
    const next = sdbIframeQueue.then(run, run);
    // Swallow rejections in the chain itself so one failure doesn't poison
    // every subsequent op; callers still get the rejection from `next`.
    sdbIframeQueue = next.catch(() => null);
    return next;
  }

  function ensureSdbIframe() {
    if (sdbIframe && document.body.contains(sdbIframe)) return sdbIframe;
    const iframe = document.createElement('iframe');
    // Opt out of nph-core's iframe content-extraction. Without this the
    // framework strips body children (preserving only scripts/styles/links)
    // and reparents `td.content` into `#nph-iframe-content` — which moves
    // `#sdb-vue-app` out of its expected position, leaving Vue's <script>
    // tags executing into a torn-down DOM and the app never mounting.
    // Belt-and-braces: dataset assignment is the documented path (matches
    // nph-inventory), setAttribute is a redundancy in case dataset is
    // somehow clobbered before the iframe's document-start fires.
    iframe.dataset.nphRaw = '1';
    iframe.setAttribute('data-nph-raw', '1');
    sdbDbg('ensureSdbIframe created', {
      datasetNphRaw: iframe.dataset.nphRaw,
      attrNphRaw: iframe.getAttribute('data-nph-raw'),
    });
    applySdbIframeStyle(iframe);
    document.body.appendChild(iframe);
    sdbIframe = iframe;
    return iframe;
  }

  // Navigate the iframe to a URL and wait for the post-blank `load`. Cycling
  // through about:blank first means setting src to the same final URL still
  // fires a load event (otherwise it'd be a no-op).
  function navigateSdbIframe(url, timeoutMs) {
    return new Promise((resolve, reject) => {
      const frame = ensureSdbIframe();
      let settled = false;
      const finish = (err) => {
        if (settled) return;
        settled = true;
        frame.removeEventListener('load', onLoad);
        if (err) reject(err); else resolve(frame);
      };
      const onLoad = () => {
        try {
          const here = frame.contentWindow && frame.contentWindow.location.href;
          if (here && here.indexOf('about:blank') === 0) return;
        } catch { /* cross-origin somehow; treat as done */ }
        finish(null);
      };
      frame.addEventListener('load', onLoad);
      setTimeout(() => finish(new Error('iframe nav timeout')), timeoutMs || 20000);
      frame.src = 'about:blank';
      setTimeout(() => { frame.src = url; }, 0);
    });
  }

  // Lazily warm `window.__sdbData` so the action picker can populate pet
  // sub-options without a per-open round trip. Cached after first read;
  // refresh by clearing `sdbDataCache` (resync from Auto-Index, etc.).
  function ensureSdbData() {
    if (sdbDataCache) return Promise.resolve(sdbDataCache);
    return ensureSdbReady().then(() => sdbDataCache);
  }

  // Ensure the persistent iframe is parked on /safetydeposit.phtml with Vue
  // mounted. Cheap when already there; navigates + waits otherwise. Public
  // entry — acquires the iframe queue. Used by openPanel for warm-up so
  // the first action doesn't pay nav latency, and by callers that just
  // need __sdbData or the live DOM. Returns { frame, doc, win, empty }.
  function ensureSdbReady() {
    return withSdbIframe(() => doEnsureSdbLoaded());
  }

  // Inner half of ensureSdbReady. Does NOT acquire the queue — call from
  // within an existing withSdbIframe block. Splits the queue-acquisition
  // concern away from the navigation/wait logic so postSdbAction can
  // bundle "make sure we're loaded" + "drive a search" + "fire the
  // action" inside one queue slice.
  //
  // Fast-path for reuse: when the iframe is already parked on
  // /safetydeposit.phtml with `window.app` + `#sdb-vue-app.__vue_app__`
  // already in place, we don't re-run the full `waitForSdbVueMount`
  // (whose row-count gate can spend its empty-budget for nothing if a
  // modal is briefly covering the table, or after a search filtered the
  // row count to zero). We're about to re-search anyway, so the row
  // population for the next action is on the search path's clock, not
  // the mount-wait's.
  // True once we've bumped the iframe's display-per-page select to 90 for
  // its current page lifetime. Resets when the iframe re-navigates (next
  // fresh load defaults back to 30). Tracked so we don't pay the repaint
  // budget on every solo action — once it's at 90 it stays at 90 until
  // the user reloads the iframe.
  let displayPerPageEnsured90 = false;

  // Bump the iframe's "Display per page" to 90 if it isn't already. Cheap
  // when already at 90; skips the wait altogether. Lazy — called from
  // doEnsureSdbLoaded so every entry path (panel-open warm, solo action,
  // bulk batch, auto-index) benefits.
  // Returns true ONLY when it actually widened the page (30/60 → 90), so a
  // caller that just missed a row knows a retry at the larger size is worth it.
  // Returns false when already at 90 or there's no dropdown (a retry wouldn't
  // surface more rows).
  async function ensureDisplayPerPage90(doc, win) {
    if (displayPerPageEnsured90) return false;
    const dpp = findDisplayPerPageSelect(doc);
    if (!dpp) return false;
    if (dpp.value === '90') { displayPerPageEnsured90 = true; return false; }
    const beforeCount = doc.querySelectorAll('.sdb-item-name').length;
    const currentDpp = parseInt(dpp.value, 10) || 30;
    // If the page isn't even full at the current size, the SDB has fewer
    // items than currentDpp total — bumping to 90 won't add rows, so the
    // row-count signal we'd normally wait on can't fire. Short budget.
    const waitBudget = beforeCount < currentDpp ? 500 : 6000;
    sdbDbg('bumping display-per-page', dpp.value, '→ 90', { beforeCount, waitBudget });
    setNativeValue(dpp, '90', win);
    fireEvt(dpp, 'change', win);
    fireEvt(dpp, 'input', win);
    await waitForRowCountChange(doc, beforeCount, waitBudget);
    await wait(150);
    displayPerPageEnsured90 = true;
    return true;
  }

  async function doEnsureSdbLoaded() {
    const frame = ensureSdbIframe();
    const win = frame.contentWindow;
    const doc = frame.contentDocument || (win && win.document);
    let path = '';
    try { path = win && win.location.pathname; }
    catch { /* cross-origin? unlikely on same-origin SDB */ }

    if (path === '/safetydeposit.phtml' && doc) {
      const app = doc.querySelector('#sdb-vue-app');
      if (win && win.app && app && app.__vue_app__) {
        const rowCount = doc.querySelectorAll('.sdb-item-name').length;
        sdbDbg('doEnsureSdbLoaded fast-path (already mounted)', { rowCount });
        if (win.__sdbData) sdbDataCache = win.__sdbData;
        // NB: page size is NOT bumped here — solo/bulk actions search by item
        // name, which narrows to a handful of rows that fit at the default
        // size. The 90/page widening is paid lazily only on a row miss (see
        // searchAndLocateRow); indexing does its own bump on its own path.
        return { frame, doc, win, empty: rowCount === 0, rowCount };
      }
    }

    if (path !== '/safetydeposit.phtml') {
      sdbDbg('iframe needs nav; current path:', path || '(none)');
      // Fresh navigation — the new page defaults back to 30/page, so the
      // 90/page flag has to be reset before ensureDisplayPerPage90 below.
      displayPerPageEnsured90 = false;
      await navigateSdbIframe('/safetydeposit.phtml?nph_managed=1');
    } else {
      sdbDbg('iframe on /safetydeposit.phtml but Vue not yet mounted; waiting');
    }
    const doc2 = frame.contentDocument || (frame.contentWindow && frame.contentWindow.document);
    if (!doc2) throw new Error('iframe document inaccessible');
    const info = await waitForSdbVueMount(doc2, 15000);
    const win2 = frame.contentWindow;
    if (win2 && win2.__sdbData) sdbDataCache = win2.__sdbData;
    // Page size left at default — widened lazily on a row miss (see above).
    return { frame, doc: doc2, win: win2, empty: info.empty, rowCount: info.rowCount };
  }

  // Drive the in-page search box. The Vue search input applies a filter
  // client-side (or refetches) when the search button is clicked — we set
  // the value via the native prototype setter (Vue v-model listens on
  // `input`), then click `.sdb-search-btn` and wait for the row list to
  // visibly settle. Returns when (a) row count changes, (b) first-row
  // name changes, or (c) the wait budget elapses (we still proceed — the
  // search may have produced the same row set we already had).
  async function searchInIframe(doc, win, term, timeoutMs) {
    timeoutMs = timeoutMs || 5000;
    const input = doc.querySelector('.sdb-search-input');
    const btn = doc.querySelector('.sdb-search-btn');
    if (!input) return { ok: false, error: '.sdb-search-input not found' };

    const firstNameEl = doc.querySelector('.sdb-table tbody tr .sdb-item-name');
    const beforeName = firstNameEl ? firstNameEl.textContent.trim() : '';
    const beforeCount = doc.querySelectorAll('.sdb-item-name').length;

    sdbDbg('search →', term, '(before: count=' + beforeCount + ' first="' + beforeName + '")');
    setNativeValue(input, term, win);
    fireEvt(input, 'input', win);
    fireEvt(input, 'change', win);
    if (btn) btn.click();

    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      await wait(80);
      const nf = doc.querySelector('.sdb-table tbody tr .sdb-item-name');
      const nfName = nf ? nf.textContent.trim() : '';
      const nc = doc.querySelectorAll('.sdb-item-name').length;
      if (nfName !== beforeName || nc !== beforeCount) {
        // One settle tick for any final reactive bindings.
        await wait(150);
        sdbDbg('search settled (count=' + nc + ' first="' + nfName + '")');
        return { ok: true };
      }
    }
    sdbDbg('search wait timed out — proceeding with current rows');
    return { ok: true, warning: 'no visible change (filter may produce same rows)' };
  }

  // Search for `name` and locate its row. Default page size (30) is enough for
  // the overwhelming majority of items — the name search narrows to one (or a
  // few) matching rows. Only when the row is genuinely missed (a common-substring
  // name like "Apple"/"Negg" can match more items than fit on a page) do we widen
  // to 90/page and retry ONCE — so the costly page-size bump is paid only when it
  // actually buys us something, not on every solo action. Returns
  // { ok, row } | { ok:false, error } | { ok:false, notFound:true, error }.
  async function searchAndLocateRow(doc, win, name, id) {
    let sr = await searchInIframe(doc, win, name, 5000);
    if (!sr.ok) return { ok: false, error: sr.error };
    let row = await waitForRow(doc, name, id, 4000);
    if (!row && await ensureDisplayPerPage90(doc, win)) {
      sdbDbg('row missed at default page size — widened to 90/page, retrying', name);
      sr = await searchInIframe(doc, win, name, 5000);
      if (!sr.ok) return { ok: false, error: sr.error };
      row = await waitForRow(doc, name, id, 4000);
    }
    if (!row) return { ok: false, notFound: true, error: 'item not found in SDB' };
    return { ok: true, row };
  }

  function getSdbPets() {
    return ensureSdbData().then((d) => (d && Array.isArray(d.pets)) ? d.pets : []);
  }

  // Per-item action discovery — scrape what the SDB actually offers for
  // a specific row's `.sdb-action-select`. The full action set varies by
  // item type (books get `pet:read:*`, equippables get `pet:equip:*`,
  // tradables get tradingpost/auction, etc.), so a static union is wrong.
  // We search the iframe, locate the row, read the row's <option> values,
  // and cache per-itemId for the session. Subsequent picker opens for
  // the same item are zero-latency. Cache key is itemId only — itemdb id
  // collisions across stacks are vanishingly rare and the per-row picker
  // options depend on item identity, not stack quantity.
  const itemActionsCache = new Map(); // itemId → [{ value, label }]
  const itemActionsInFlight = new Map(); // itemId → Promise

  function discoverItemActions(name, itemId) {
    // Cache hit — return options only. `qty` is intentionally null here
    // because we didn't trip the iframe and so have no fresh server
    // truth to surface; callers should treat null as "no sync info."
    if (itemId && itemActionsCache.has(itemId)) {
      return Promise.resolve({ options: itemActionsCache.get(itemId), qty: null });
    }
    if (itemId && itemActionsInFlight.has(itemId)) {
      return itemActionsInFlight.get(itemId);
    }
    const promise = withSdbIframe(async () => {
      sdbDbg('discoverItemActions', { name, itemId });
      let ready;
      try { ready = await doEnsureSdbLoaded(); }
      catch (e) { return { error: 'SDB page failed to load: ' + (e && e.message) }; }
      const { doc, win } = ready;

      // Dismiss any leftover modal before search-driving the page.
      await dismissSdbModalIn(doc, win);

      const located = await searchAndLocateRow(doc, win, name, itemId);
      if (!located.ok) return { error: located.error };
      const row = located.row;

      const select = row.querySelector('.sdb-action-select');
      if (!select) return { error: 'per-row action select missing' };

      const opts = Array.from(select.options)
        .filter(o => o.value && o.value !== '')
        .map(o => ({ value: o.value, label: (o.textContent || '').trim() || o.value }));

      // Sync opportunity: we already have the row in hand, so scrape
      // the server-truth qty out of the stepper's max attribute. The
      // picker uses this to clamp the qty input correctly AND we feed
      // it back into the local inventory cache so the panel stays in
      // sync with the server without a full re-scrape.
      let qty = null;
      const stepper = row.querySelector('.np-stepper-input');
      if (stepper) {
        const parsed = parseInt(stepper.max, 10);
        if (isFinite(parsed) && parsed >= 0) qty = parsed;
      }

      return { options: opts, qty: qty };
    }).then(
      (result) => {
        if (itemId) itemActionsInFlight.delete(itemId);
        if (result && result.options) {
          if (itemId) itemActionsCache.set(itemId, result.options);
          return { options: result.options, qty: result.qty != null ? result.qty : null };
        }
        return { options: [], qty: null };
      },
      (err) => {
        if (itemId) itemActionsInFlight.delete(itemId);
        sdbDbg('discoverItemActions failed', err && err.message);
        return { options: [], qty: null };
      },
    );
    if (itemId) itemActionsInFlight.set(itemId, promise);
    return promise;
  }

  // Thin shims over NPH.dom — kept as local names so existing callsites
  // (60+ throughout this file) don't churn. The realm-aware setter/dispatch
  // patterns themselves now live in lib/nph-core.user.js. Function form so
  // they hoist; earlier helpers in this file call them.
  function setNativeValue(el, value, win) { return NPH.dom.setNativeValue(el, value, win); }
  function fireEvt(el, type, win) { return NPH.dom.fireEvent(el, type, win); }

  // ─── Vue field helper ───────────────────────────────────────────────────
  // setNativeValue + input/change events is the standard pattern for
  // most Vue v-model bindings, BUT some components (np-stepper is the
  // worst offender) don't propagate programmatic value sets into their
  // internal ref — even though the visible input reads the new value,
  // the modal that opens off it reads qty=1 because Vue still thinks
  // qty=1. So we:
  //   1. Try the prototype-setter path (cheap, works for plain inputs).
  //   2. Yield + settle, then re-read .value to verify the DOM took.
  //   3. If verification fails OR the caller knows Vue-ref propagation
  //      matters (opts.viaButtons), fall back to clicking +/- buttons
  //      to coerce the value through Vue's own handlers — those always
  //      update the ref correctly because that's the path real users
  //      take.
  // Returns { ok, finalValue, method } so callers can branch on the
  // outcome (log, retry, mark the entry as failed).
  async function setVueField(el, value, win, opts) {
    opts = opts || {};
    const target = String(value);

    if (!opts.viaButtons) {
      setNativeValue(el, target, win);
      fireEvt(el, 'input', win);
      fireEvt(el, 'change', win);
      const settleMs = opts.settleMs != null ? opts.settleMs : 30;
      if (settleMs > 0) await wait(settleMs);
      if (String(el.value) === target) {
        return { ok: true, finalValue: el.value, method: 'native' };
      }
    }

    // Fallback / explicitly requested button path. Locate +/- in the
    // stepper component surrounding the input. Try the documented np-
    // stepper structure first, then a generic "two buttons flanking
    // the input" heuristic for forward compat if class names change.
    const root = el.closest('.np-stepper') || el.parentElement;
    if (!root) return { ok: false, finalValue: el.value, method: 'no-root' };

    let plus = root.querySelector('.np-stepper-plus, [data-action="increment"], [aria-label*="ncrement" i]');
    let minus = root.querySelector('.np-stepper-minus, [data-action="decrement"], [aria-label*="ecrement" i]');
    if (!plus || !minus) {
      const buttons = Array.from(root.querySelectorAll('button'));
      for (const b of buttons) {
        const t = (b.textContent || '').trim();
        if (!plus && (t === '+' || t === '+')) plus = b;
        else if (!minus && (t === '-' || t === '−' || t === '–' || t === '—')) minus = b;
      }
    }
    if (!plus || !minus) return { ok: false, finalValue: el.value, method: 'no-buttons' };

    const targetNum = parseInt(target, 10);
    if (!isFinite(targetNum)) return { ok: false, finalValue: el.value, method: 'non-numeric' };

    // Click toward the target, capped well above any realistic qty so a
    // runaway diff (stale read, max=0 component) can't lock the loop.
    const MAX_CLICKS = 500;
    let clicks = 0;
    while (clicks < MAX_CLICKS) {
      const current = parseInt(el.value, 10);
      if (!isFinite(current)) break;
      if (current === targetNum) break;
      const btn = current < targetNum ? plus : minus;
      if (btn.disabled) break; // hit min/max — can't go further
      btn.click();
      clicks++;
      // Tiny yield so Vue can process before the next click. Without
      // this, rapid synchronous clicks can be coalesced by some Vue
      // builds and only register the last one.
      await wait(8);
    }

    return {
      ok: String(el.value) === target,
      finalValue: el.value,
      method: 'buttons',
      clicks: clicks,
    };
  }

  // Fill the Give-to-Neofriend modal's recipient field. Form (see
  // give-to-friend.html) has a `.np-select` populated with the user's
  // neofriends AND a `.np-input` free-text fallback for off-list usernames.
  // Strategy: if the recipient matches a neofriend option exactly, use the
  // select (cleaner UX, matches how the user would do it); otherwise type
  // into the free-text input. Confirm starts disabled (`np-button-disabled`)
  // and Vue flips it once either input is non-empty.
  function fillNeofriendModal(modal, win, params) {
    const recipient = params && typeof params.recipient === 'string' ? params.recipient.trim() : '';
    if (!recipient) return { ok: false, error: 'neofriend action requires params.recipient' };
    const stack = modal.querySelector('.sdb-recipient-stack');
    if (!stack) return { ok: false, error: 'neofriend recipient form not found' };
    const sel = stack.querySelector('select.np-select, select');
    const txt = stack.querySelector('input.np-input, input[type="text"]');

    if (!txt) return { ok: false, error: 'neofriend recipient input not found' };

    // The text input is what the submission actually reads — the select
    // is just a neofriend picker that would normally populate the input
    // via Vue when the user clicks an option. Setting the select value
    // programmatically doesn't reliably trigger that binding, so we
    // always type into the input directly. If the recipient is also in
    // the dropdown we set it too for visual parity; otherwise clear it.
    const matchedOpt = sel
      ? Array.from(sel.options).find(o => o.value === recipient || o.value.toLowerCase() === recipient.toLowerCase())
      : null;
    if (matchedOpt) {
      sdbDbg('neofriend fill: matched select option', matchedOpt.value);
      setNativeValue(sel, matchedOpt.value, win);
      fireEvt(sel, 'change', win);
      fireEvt(sel, 'input', win);
    } else if (sel) {
      // Clear select so only the input is live in case Vue cares.
      setNativeValue(sel, '', win);
      fireEvt(sel, 'change', win);
    }

    sdbDbg('neofriend fill: typing recipient into input', recipient);
    setNativeValue(txt, recipient, win);
    fireEvt(txt, 'input', win);
    fireEvt(txt, 'change', win);

    return { ok: true };
  }

  // Fill the Put-up-for-Auction modal (auction.html). Form has, in order:
  //   - Start Price <input type="number">
  //   - Min Increment <input type="number">
  //   - Auction Length <select> with option values "1","2","3","4","6","9",
  //     "12","18","24","48" (hours)
  //   - Neofriends Only <input type="checkbox">
  // Confirm is enabled by default but the server rejects bad/empty input,
  // so we validate up front to avoid sending requests that'll bounce.
  function fillAuctionModal(modal, win, params) {
    params = params || {};
    const startPrice = parseInt(params.startPrice, 10);
    const minIncrement = parseInt(params.minIncrement, 10);
    const lengthHours = parseInt(params.lengthHours, 10);
    const neofriendsOnly = !!params.neofriendsOnly;
    if (!startPrice || startPrice < 1) return { ok: false, error: 'auction requires params.startPrice (>= 1)' };
    if (!minIncrement || minIncrement < 1) return { ok: false, error: 'auction requires params.minIncrement (>= 1)' };
    if (!lengthHours) return { ok: false, error: 'auction requires params.lengthHours' };

    const form = modal.querySelector('.sdb-auction-form');
    if (!form) return { ok: false, error: 'auction form not found' };
    const rows = form.querySelectorAll('.sdb-auction-row');
    if (rows.length < 4) return { ok: false, error: 'auction form structure unexpected' };

    const priceInput = rows[0].querySelector('input[type="number"]');
    const incInput = rows[1].querySelector('input[type="number"]');
    const lenSelect = rows[2].querySelector('select');
    const nfOnly = rows[3].querySelector('input[type="checkbox"]');
    if (!priceInput || !incInput || !lenSelect || !nfOnly) {
      return { ok: false, error: 'auction form fields not all located' };
    }

    setNativeValue(priceInput, String(startPrice), win);
    fireEvt(priceInput, 'input', win);
    fireEvt(priceInput, 'change', win);

    setNativeValue(incInput, String(minIncrement), win);
    fireEvt(incInput, 'input', win);
    fireEvt(incInput, 'change', win);

    // Validate length value exists in the select; otherwise default to
    // whichever option matches the requested hours (no near-miss matching).
    const lengthVal = String(lengthHours);
    const hasOpt = Array.from(lenSelect.options).some(o => o.value === lengthVal);
    if (!hasOpt) return { ok: false, error: 'auction length must be one of: 1,2,3,4,6,9,12,18,24,48 hours' };
    setNativeValue(lenSelect, lengthVal, win);
    fireEvt(lenSelect, 'change', win);
    fireEvt(lenSelect, 'input', win);

    if (nfOnly.checked !== neofriendsOnly) {
      nfOnly.click(); // native click flips checked + fires Vue's @change
    }
    sdbDbg('auction fill: ' + startPrice + ' NP / +' + minIncrement + ' / ' + lengthHours + 'h / nfOnly=' + neofriendsOnly);
    return { ok: true };
  }

  function isVisibleIn(el, win) { return NPH.dom.isVisibleIn(el, win); }

  // Best-effort modal dismissal. The confirmation popup (`#sdb__popup`)
  // can linger after a successful action — either the server-ack path
  // doesn't auto-close it or the close is gated on another tick — and
  // while it's up its `.popup-shade` overlay swallows clicks aimed at the
  // search box / row controls behind it, so the next postSdbAction looks
  // like "nothing fires". Try the in-popup close affordances in order:
  //   1. `.popup-exit` (the red X in the popup header — primary close UI).
  //   2. Escape keydown on document (Neopets popups generally listen).
  //   3. Click the popup-shade backdrop (typical "click outside to close").
  // Resolves whether or not dismissal succeeds — we surface state via the
  // returned boolean so callers can decide if they want to retry.
  async function dismissSdbModalIn(doc, win) {
    const m = doc.querySelector('#sdb__popup');
    if (!isVisibleIn(m, win)) return true; // already gone

    sdbDbg('dismissing stuck modal');
    // 1. Click the popup's red X close button.
    const xBtn = m.querySelector('.popup-exit');
    if (xBtn) {
      try { xBtn.click(); } catch {}
      for (let i = 0; i < 30; i++) {
        if (!isVisibleIn(doc.querySelector('#sdb__popup'), win)) return true;
        await wait(40);
      }
    }
    // 2. Send Escape.
    try {
      const ev = new (win.KeyboardEvent || KeyboardEvent)('keydown', {
        key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true,
      });
      doc.dispatchEvent(ev);
    } catch {}
    for (let i = 0; i < 20; i++) {
      if (!isVisibleIn(doc.querySelector('#sdb__popup'), win)) return true;
      await wait(40);
    }
    // 3. Click the backdrop shade.
    const shade = doc.querySelector('#navpopupshade__2020, .sdb-popup-shade, .nav-popup-shade__2020');
    if (shade) {
      try { shade.click(); } catch {}
      for (let i = 0; i < 20; i++) {
        if (!isVisibleIn(doc.querySelector('#sdb__popup'), win)) return true;
        await wait(40);
      }
    }
    sdbDbg('modal dismissal failed — popup still visible after all attempts');
    return false;
  }

  // `wait(ms)` is declared down in the auto-index section. Function
  // declarations hoist, so it's available here too.

  // Poll the iframe for the target row to appear after a filter nav. The
  // initial server-rendered HTML carries it, but if Vue re-paints (e.g.
  // because we navigated to an identical URL and only Vue's router moved
  // state) we have to wait for the new row set to settle.
  function findRowFor(doc, name, id) {
    if (id) {
      const chk = doc.getElementById('sdb-chk-' + id);
      if (chk) return chk.closest('tr');
    }
    if (name) {
      const rows = doc.querySelectorAll(sdbRowQuery());
      const lc = name.toLowerCase();
      for (const row of rows) {
        const nameEl = row.querySelector('.sdb-item-name');
        if (nameEl && nameEl.textContent.trim().toLowerCase() === lc) return row;
      }
      // Single-row filter result with no exact name match (rare; usually a
      // capitalisation drift) — take the only row as a best effort.
      if (rows.length === 1) return rows[0];
    }
    return null;
  }

  async function waitForRow(doc, name, id, timeoutMs) {
    const start = Date.now();
    timeoutMs = timeoutMs || 8000;
    while (Date.now() - start < timeoutMs) {
      const row = findRowFor(doc, name, id);
      if (row) return row;
      await wait(80);
    }
    return null;
  }

  // Drive the new SDB Vue UI to dispatch a single (item, qty, action). Runs
  // serialised through `withSdbIframe`. Returns { ok, error?, notFound? }.
  //
  // Single-item context-menu actions always go through the PER-ROW select.
  // The checkbox is mutually exclusive with per-row mode: ticking it puts
  // the row in the *bulk* path (drawer's bulkAction applies to all checked
  // rows, per-row select is disabled). Reserved for a future multi-select
  // feature.
  //
  // Sequence:
  //   1. Ensure iframe is loaded + Vue mounted (reuses live page).
  //   2. Type the item name into `.sdb-search-input` + click search btn.
  //   3. Locate the target row by `#sdb-chk-{id}` (preferred) or name.
  //   4. Set `.np-stepper-input` (per-row qty for this action).
  //   5. Set the row's `.sdb-action-select` (the per-row assignment).
  //      DO NOT touch the checkbox — that flips us into bulk mode and
  //      disables the select we just set.
  //   6. Wait for `.sdb-drawer-confirm-btn` to be stably enabled (the
  //      drawer surfaces the per-row assignment count and arms confirm).
  //   7. Click confirm.
  //
  // PIN handling stub: if `window.__sdbData.pinRequired` is true we refuse.
  //
  // `params` (optional) holds action-specific extra inputs:
  //   neofriend:   { recipient: 'username' }
  //   auction:     { startPrice, minIncrement, lengthHours, neofriendsOnly }
  // For tradingpost we short-circuit out of the iframe path entirely —
  // confirming TP redirects the SDB to its lot-setup page, which would
  // tear down our iframe state and is downstream-multi-page; we open it
  // in a new tab and let the user finish manually.
  function postSdbAction(name, qty, action, id, params) {
    if (action === 'tradingpost') {
      try {
        window.open('/safetydeposit.phtml?obj_name=' + encodeURIComponent(name)
          + '&category=0', '_blank', 'noopener,noreferrer');
      } catch {}
      return Promise.resolve({
        ok: false,
        passthrough: true,
        error: 'Trading Post opened in a new tab — finish there',
      });
    }
    return withSdbIframe(async () => {
      sdbDbg('postSdbAction start', { name, qty, action, id, params });

      let ready;
      try { ready = await doEnsureSdbLoaded(); }
      catch (e) {
        sdbDbg('ensure loaded failed', e && e.message);
        return { ok: false, error: 'SDB page failed to load' };
      }
      const { frame, doc, win } = ready;
      sdbDbg('iframe ready', {
        url: (win && win.location && win.location.href) || null,
        empty: ready.empty,
        rowCount: ready.rowCount,
        frameworkStripped: !!doc.querySelector('#nph-iframe-content'),
        iframeNphRaw: frame.dataset.nphRaw,
      });

      if (sdbDataCache && sdbDataCache.pinRequired) {
        sdbDbg('refused: pinRequired');
        return { ok: false, error: 'SDB is PIN-protected — bulk actions unavailable' };
      }

      // Defensively dismiss any leftover confirmation modal from a prior
      // action. Its popup-shade overlay swallows clicks behind it, so a
      // stuck modal makes search-box clicks and per-row interactions look
      // like no-ops.
      await dismissSdbModalIn(doc, win);

      // Filter via the in-page search box (no nav). The Vue page may carry
      // residual search state from the previous action — re-typing the
      // current term replaces whichever filter was there.
      const located = await searchAndLocateRow(doc, win, name, id);
      if (!located.ok) {
        if (located.notFound) sdbDbg('row not found for', name, id);
        return located.notFound
          ? { ok: false, notFound: true, error: located.error }
          : { ok: false, error: located.error };
      }
      const row = located.row;

      const stepper = row.querySelector('.np-stepper-input');
      if (!stepper) return { ok: false, error: 'qty stepper missing on row' };

      const maxQty = parseInt(stepper.max, 10) || qty;
      const finalQty = Math.min(qty, maxQty);
      if (finalQty <= 0) return { ok: false, error: 'qty must be > 0' };
      sdbDbg('stepper max=' + maxQty + ' → finalQty=' + finalQty);

      // Make sure the row's checkbox is NOT ticked — ticking it activates
      // the bulk path (drawer's bulkAction overrides per-row, per-row
      // select gets disabled). If a previous action left it checked,
      // toggle it off before we set anything else.
      const chk = row.querySelector('.sdb-col-select input.sdb-item-checkbox')
        || row.querySelector('input.sdb-item-checkbox[id^="sdb-chk-"]:not([id*="mobile"])');
      if (chk && chk.checked) {
        sdbDbg('unchecking row checkbox (was in bulk mode from prior op)');
        chk.click();
      }

      // Set the stepper qty via the +/- button path. Prototype-setter
      // pretends to work (DOM value reflects N) but the modal opens
      // with qty=1 because Vue's underlying ref didn't update — buttons
      // go through Vue's own handler, which is the only reliable way.
      sdbDbg('setting stepper →', finalQty);
      const stepperSet = await setVueField(stepper, finalQty, win, { viaButtons: true });
      if (!stepperSet.ok) {
        sdbDbg('stepper set failed', stepperSet);
        return { ok: false, error: 'qty set failed (got ' + stepperSet.finalValue + ', wanted ' + finalQty + ')' };
      }

      // Per-row action assignment — the only action select we touch.
      const rowSelect = row.querySelector('.sdb-action-select');
      if (!rowSelect) return { ok: false, error: 'per-row action select missing' };
      const rowOpt = Array.from(rowSelect.options).find(o => o.value === action);
      if (!rowOpt) {
        sdbDbg('per-row options:', Array.from(rowSelect.options).map(o => o.value));
        return { ok: false, error: '"' + actionLabel(action) + '" not offered for this item' };
      }
      sdbDbg('setting per-row select →', action);
      setNativeValue(rowSelect, action, win);
      fireEvt(rowSelect, 'change', win);
      fireEvt(rowSelect, 'input', win);

      // Donate/Discard pop a native `confirm()` in the iframe. Suppress.
      const originalConfirm = (() => {
        try { return win.confirm; } catch { return null; }
      })();
      try { win.confirm = function () { return true; }; } catch {}

      // Two-stage submit:
      //   - Stage 1: setting the per-row select either opens `#sdb__popup`
      //     directly (per-row path) OR enables `.sdb-drawer-confirm-btn`
      //     whose click then opens `#sdb__popup` (bulk path). Race them
      //     so we don't care which the production page uses.
      //   - Stage 2: click the green "Confirm" button inside `#sdb__popup`.
      //     That's the action that actually commits — the drawer button
      //     was only a gate. The modal's confirm button is the source of
      //     truth (confirm.html); previously polling for the drawer's
      //     enable bit reported "never enabled" because in per-row mode
      //     the drawer's confirm stays disabled and only the modal opens.
      let stage = null;
      let drawerBtn = null;
      for (let i = 0; i < 100; i++) {
        const modal = doc.querySelector('#sdb__popup');
        if (isVisibleIn(modal, win)) { stage = 'modal'; break; }
        const db = doc.querySelector('.sdb-drawer-confirm-btn');
        if (db && !db.disabled) { stage = 'drawer'; drawerBtn = db; break; }
        await wait(50);
      }

      if (stage === 'drawer') {
        sdbDbg('drawer confirm enabled — clicking to advance to modal');
        await wait(200); // post-transition settle
        drawerBtn.click();
      } else if (stage === 'modal') {
        sdbDbg('modal opened directly from per-row select change');
      } else {
        // Neither appeared. Dump what state Vue thinks we're in.
        const assignedSelects = Array.from(doc.querySelectorAll('.sdb-table tbody tr .sdb-action-select'))
          .filter(s => s.value && s.value !== '');
        const assignedSteppers = Array.from(doc.querySelectorAll('.sdb-table tbody tr .np-stepper-input'))
          .filter(i => parseInt(i.value, 10) > 0);
        const modalEl = doc.querySelector('#sdb__popup');
        sdbDbg('neither drawer-confirm nor modal appeared', {
          drawerBtnPresent: !!doc.querySelector('.sdb-drawer-confirm-btn'),
          drawerBtnDisabled: (doc.querySelector('.sdb-drawer-confirm-btn') || {}).disabled,
          modalPresent: !!modalEl,
          modalVisible: isVisibleIn(modalEl, win),
          rowsWithAction: assignedSelects.length,
          rowsWithQty: assignedSteppers.length,
          ourRowStepperVal: row.querySelector('.np-stepper-input') && row.querySelector('.np-stepper-input').value,
          ourRowSelectVal: row.querySelector('.sdb-action-select') && row.querySelector('.sdb-action-select').value,
        });
        try { win.confirm = originalConfirm; } catch {}
        return { ok: false, error: 'no submit affordance appeared' };
      }

      // Stage 2: wait for the modal to materialise (already there if we
      // came via stage='modal'; else just clicked the drawer button).
      let modal = null;
      for (let i = 0; i < 100; i++) {
        const m = doc.querySelector('#sdb__popup');
        if (isVisibleIn(m, win)) { modal = m; break; }
        await wait(50);
      }
      if (!modal) {
        sdbDbg('confirmation modal #sdb__popup never appeared');
        try { win.confirm = originalConfirm; } catch {}
        return { ok: false, error: 'confirmation modal did not appear' };
      }

      // Modal slide-in / fade — settle one extra tick.
      await wait(200);

      // Find the green Confirm button inside the popup footer. Match
      // primarily by text — confirm.html shows two green buttons could
      // exist (Cancel is yellow and Confirm is green, so green alone is
      // fine here, but during the success state it becomes "OK", which
      // is also green — we explicitly want "Confirm" right now).
      const modalConfirm = Array.from(modal.querySelectorAll('.popup-footer__2020 button, .popup-footer__2020 .np-button'))
        .find(b => /^confirm$/i.test((b.textContent || '').trim()))
        || modal.querySelector('.popup-footer__2020 .button-green__2020');
      if (!modalConfirm) {
        sdbDbg('modal confirm button not located', {
          modalHTMLSnippet: modal.outerHTML.slice(0, 400),
        });
        try { win.confirm = originalConfirm; } catch {}
        return { ok: false, error: 'modal confirm button not found' };
      }

      // Per-action modal filling (neofriend recipient / auction params).
      // Sets the form inputs Vue's reactivity needs to clear Confirm's
      // disabled state. If the params are missing/invalid we surface the
      // problem early instead of clicking a still-disabled button.
      if (action === 'neofriend') {
        const r = fillNeofriendModal(modal, win, params);
        if (!r.ok) {
          try { win.confirm = originalConfirm; } catch {}
          return { ok: false, error: r.error };
        }
      } else if (action === 'auction') {
        const r = fillAuctionModal(modal, win, params);
        if (!r.ok) {
          try { win.confirm = originalConfirm; } catch {}
          return { ok: false, error: r.error };
        }
      }

      // Wait for the confirm button to ENABLE (the form-fill we just did
      // should cause Vue to flip `disabled` off). 1.5s budget — typical
      // reactive flush is one tick.
      if (modalConfirm.disabled) {
        for (let i = 0; i < 30; i++) {
          await wait(50);
          if (!modalConfirm.disabled) break;
        }
        if (modalConfirm.disabled) {
          sdbDbg('modal confirm still disabled after fill', { action });
          try { win.confirm = originalConfirm; } catch {}
          return { ok: false, error: 'modal confirm did not enable (form may be incomplete)' };
        }
      }

      sdbDbg('clicking modal confirm');
      modalConfirm.click();

      // After Confirm, the modal stays open and re-renders to a success
      // state (ok-dismiss.html): header same, body becomes "X moved to
      // your inventory." (or analogous for shop/donate/discard/…), footer
      // becomes a single green "OK" button. Wait for THAT specific
      // transition — we must observe the OK button before treating the
      // action as committed. Catching "popup briefly invisible" or any
      // other shortcut leads to a phantom success because Vue can hide
      // the popup mid-transition for a frame or two while replacing its
      // body, and the SDB hasn't actually processed anything yet.
      //
      // Treats success as: saw OK button → clicked OK → modal actually
      // left the DOM/visibility. Anything else (no OK button observed,
      // OK click didn't dismiss the popup, etc.) is an error and we do
      // NOT decrement local storage.
      let outcome = null;
      const SUBMIT_BUDGET_MS = 15000;
      const startWait = Date.now();
      while (Date.now() - startWait < SUBMIT_BUDGET_MS) {
        await wait(80);
        const popup = doc.querySelector('#sdb__popup');
        // Only care whether the OK button is present — modal "not visible"
        // is NOT a success signal here. If Vue briefly hides the popup
        // during the body swap, we just keep polling until either OK
        // appears or we time out.
        if (!isVisibleIn(popup, win)) continue;
        const okBtn = Array.from(popup.querySelectorAll('.popup-footer__2020 button, .popup-footer__2020 .np-button'))
          .find(b => /^ok$/i.test((b.textContent || '').trim()));
        if (!okBtn) continue;

        sdbDbg('success state detected — clicking OK');
        okBtn.click();

        // Now wait for the popup to ACTUALLY close. A 2.5s budget after
        // OK; if it doesn't leave the DOM in that window, something else
        // is wrong (network in-flight, server error transitioning the
        // body again, etc.) and we surface the error so storage stays
        // consistent with the SDB.
        let closed = false;
        const closeStart = Date.now();
        while (Date.now() - closeStart < 2500) {
          await wait(40);
          if (!isVisibleIn(doc.querySelector('#sdb__popup'), win)) { closed = true; break; }
        }
        if (closed) {
          // Small post-close settle so the next queued action starts
          // against a fully-cleaned-up DOM (search box reachable, no
          // residual shade overlay, Vue's reactive flush done).
          await wait(150);
          outcome = { ok: true, reason: 'ok-clicked-and-modal-closed' };
        } else {
          sdbDbg('OK clicked but popup did not close within budget');
          outcome = { ok: false, error: 'OK click did not dismiss popup' };
        }
        break;
      }
      if (!outcome) {
        sdbDbg('post-confirm wait timed out — OK button never appeared', {
          popupStillUp: isVisibleIn(doc.querySelector('#sdb__popup'), win),
          popupBodySnippet: ((doc.querySelector('#sdb__popup .popup-body__2020') || {}).textContent || '').slice(0, 200),
        });
        outcome = { ok: false, error: 'submit timeout (no OK confirmation seen)' };
      }
      try { win.confirm = originalConfirm; } catch {}
      sdbDbg('result', outcome);

      // Pet actions aren't uniformly destructive — read/eat consume the item
      // but groom/play leave it in the SDB. Rather than assume a decrement,
      // read the row's authoritative remaining qty (the stepper's `max`, which
      // reflects SDB stock) straight from the post-action DOM and hand it back
      // so storage reconciles to truth. The row re-renders in place after the
      // action, so a fresh id lookup gives the updated value; if it's gone
      // (item depleted) we leave remainingQty unset and the caller falls back
      // to the normal decrement.
      if (outcome.ok && isPetAction(action)) {
        try {
          // Poll briefly for the re-rendered row — a non-destructive action
          // leaves it in place but Vue may swap the node for a tick. If it
          // never reappears the item was consumed to 0; leave remainingQty
          // unset so the caller decrements.
          let remaining = NaN;
          if (id) {
            for (let i = 0; i < 6; i++) {
              const chk = doc.querySelector('#sdb-chk-' + id);
              const freshRow = chk ? chk.closest('tr') : null;
              const s = freshRow ? freshRow.querySelector('.np-stepper-input') : null;
              if (s) { remaining = parseInt(s.max, 10); break; }
              await wait(80);
            }
          }
          if (Number.isFinite(remaining) && remaining >= 0) {
            outcome.remainingQty = remaining;
            sdbDbg('post-pet-action qty read', { name, id, action, remaining });
          } else {
            sdbDbg('post-pet-action qty read: row gone or unreadable — decrement fallback', { name, id });
          }
        } catch (e) {
          sdbDbg('post-pet-action qty read failed', e && e.message);
        }
      }

      // Defensive: if anything went sideways and the popup is still open,
      // force-dismiss before returning so the next queued action's search
      // isn't blocked by the shade. No-op in the happy path because the
      // popup is already gone.
      await dismissSdbModalIn(doc, win);
      return outcome;
    });
  }

  // Drive the bulk drawer to submit many items in one server round-trip.
  // Used by the drainer when ≥2 queued ops share the same universal
  // action (Inventory / Shop / Gallery / Donate / Discard). Returns an
  // array of per-entry outcomes in the same order as `entries`.
  //
  // Per-entry search strategy (no pagination):
  //   1. Ensure iframe loaded + dismiss any stale modal.
  //   2. For each entry: search the in-page search box → wait for the
  //      target row → tick its checkbox + set its stepper qty. Items
  //      whose search returns nothing are recorded as `notFound`.
  //   3. After all matched entries are checked, the bulk drawer has
  //      selectedCount === matched.length (Vue tracks selection by item
  //      id, not by current visibility — checks persist across searches).
  //   4. Set the drawer's `<select>` to our action, click drawer Confirm,
  //      wait for the confirmation modal, click its Confirm, wait for
  //      the OK success state, click OK, wait for popup to leave.
  //   5. Storage decrement for each matched entry on success; notFound
  //      entries get `{ok:false, notFound:true}` so callers can
  //      reconcile local cache.
  //
  // Trade-off vs the prior pagination approach: per-entry search costs N
  // small filter cycles up front, but avoids walking pages that don't
  // contain any targets, and is the same mechanism the solo flow uses
  // (which we know works). Reliability > raw speed.
  function postSdbBatch(action, entries) {
    return withSdbIframe(async () => {
      sdbDbg('postSdbBatch start', { action, count: entries.length });

      const outcomes = new Array(entries.length);
      const recordOutcome = (entry, outcome) => {
        const idx = entries.indexOf(entry);
        if (idx >= 0 && !outcomes[idx]) outcomes[idx] = outcome;
      };

      let ready;
      try { ready = await doEnsureSdbLoaded(); }
      catch (e) {
        sdbDbg('batch: ensure loaded failed', e && e.message);
        const err = { ok: false, error: 'SDB page failed to load' };
        for (const e2 of entries) recordOutcome(e2, err);
        return outcomes.map((o) => o || { ok: false, error: 'unprocessed' });
      }
      const { doc, win } = ready;

      if (sdbDataCache && sdbDataCache.pinRequired) {
        const err = { ok: false, error: 'SDB is PIN-protected — bulk actions unavailable' };
        for (const e2 of entries) recordOutcome(e2, err);
        return outcomes;
      }

      await dismissSdbModalIn(doc, win);

      // Category filtering is driven PER-CLUSTER inside the selection phase
      // below (group entries by category → filter → paginate → tick by id
      // probe), so there's no single up-front pre-filter. `categoryChanged`
      // tells the finally to reset the iframe's filter back to All afterward.
      let categoryChanged = false;

      const originalConfirm = (() => {
        try { return win.confirm; } catch { return null; }
      })();
      try { win.confirm = function () { return true; }; } catch {}

      const matched = []; // entries we successfully checked + qty-set
      try {
        // Tick one row's checkbox (+ set qty when >1) and record it as matched.
        // Selection is by item id and persists across the iframe's filter/page
        // changes — the same property the per-entry path already relied on — so
        // ticks accumulate across clusters into one final bulk submit.
        async function tickEntryRow(row, entry) {
          const chk = row.querySelector('.sdb-col-select input.sdb-item-checkbox')
            || row.querySelector('input.sdb-item-checkbox[id^="sdb-chk-"]:not([id*="mobile"])');
          if (!chk) { recordOutcome(entry, { ok: false, error: 'row checkbox not found' }); return; }
          if (!chk.checked) chk.click();
          // Checking the box auto-fills the stepper to 1 — only touch it when the
          // caller wants more than 1 of this stack.
          if (entry.qty > 1) {
            const stepper = row.querySelector('.np-stepper-input');
            if (stepper) {
              const maxQty = parseInt(stepper.max, 10) || entry.qty;
              const finalQty = Math.min(entry.qty, maxQty);
              // Button-path set so Vue's qty ref propagates into the batch payload.
              const r = await setVueField(stepper, finalQty, win, { viaButtons: true });
              if (!r.ok) sdbDbg('batch stepper set failed', { name: entry.name, ...r });
            }
          }
          matched.push(entry);
        }

        // ── Partition entries into category clusters + an ungrouped remainder ──
        // An entry joins a cluster when its cached `.type` maps cleanly to an SDB
        // category; otherwise it falls to the per-entry search path.
        const clusters = new Map();   // catValue → entry[]
        const ungrouped = [];
        for (const entry of entries) {
          let catValue = null;
          if (cache && Array.isArray(cache.items)) {
            const it = cache.items.find(x =>
              (entry.itemId && x.id === entry.itemId)
              || (!entry.itemId && x.name && entry.name && x.name.toLowerCase() === entry.name.toLowerCase()));
            if (it && it.type) catValue = resolveCategoryValueForType(it.type);
          }
          if (catValue) {
            if (!clusters.has(catValue)) clusters.set(catValue, []);
            clusters.get(catValue).push(entry);
          } else {
            ungrouped.push(entry);
          }
        }

        // ── Each multi-entry cluster: filter → widen → paginate → tick by probe ──
        // No per-item search inside a cluster: filter to its category, widen to
        // 90/page, then walk the pages ticking each entry's row via a cheap
        // #sdb-chk-{id} lookup. Turns "withdraw 8 codestones" into one category
        // filter + a short page walk instead of 8 searches. Lone members defer
        // to the per-entry path (a category sweep isn't worth it for one item).
        for (const [catValue, clusterEntries] of clusters) {
          if (clusterEntries.length < 2) { ungrouped.push(...clusterEntries); continue; }
          const prev = await setCategoryFilter(doc, win, catValue);
          if (prev === null) { ungrouped.push(...clusterEntries); continue; } // no dropdown — fall back
          categoryChanged = true;
          // A category change may reset page size — re-check + widen to 90.
          displayPerPageEnsured90 = false;
          await ensureDisplayPerPage90(doc, win);

          const remaining = new Map();
          for (const e of clusterEntries) {
            remaining.set((e.name || '').toLowerCase() + '#' + (e.itemId || 0), e);
          }
          const totalPages = getTotalPages(doc) || 1;
          sdbDbg('batch: cluster', { catValue, entries: clusterEntries.length, totalPages });
          for (let page = 1; page <= totalPages && remaining.size; page++) {
            for (const [key, entry] of Array.from(remaining)) {
              const row = findRowFor(doc, entry.name, entry.itemId);
              if (row) { await tickEntryRow(row, entry); remaining.delete(key); }
            }
            if (!remaining.size || page >= totalPages) break;
            const nextBtn = doc.querySelector('.sdb-pagination-next');
            if (!nextBtn || nextBtn.disabled || nextBtn.hasAttribute('disabled')) break;
            const firstNameEl = doc.querySelector('.sdb-table tbody tr .sdb-item-name');
            const beforeName = firstNameEl ? firstNameEl.textContent.trim() : '';
            nextBtn.click();
            await waitForFirstRowChange(doc, beforeName, 10000);
            await wait(150);
          }
          // Anything still unmatched after walking the category's pages isn't in
          // the SDB (sold/gifted since the cache snapshot).
          for (const entry of remaining.values()) {
            sdbDbg('batch: cluster miss', entry.name, entry.itemId);
            recordOutcome(entry, { ok: false, notFound: true, error: 'item not found in SDB' });
          }
        }

        // Reset to All before per-entry fallback searches so their queries
        // aren't narrowed by the last cluster's category.
        if (categoryChanged) { await setCategoryFilter(doc, win, ''); displayPerPageEnsured90 = false; }

        // ── Ungrouped (no category) + lone cluster members → per-entry search ──
        for (const entry of ungrouped) {
          const located = await searchAndLocateRow(doc, win, entry.name, entry.itemId);
          if (!located.ok) {
            if (located.notFound) sdbDbg('batch: not found', entry.name, entry.itemId);
            recordOutcome(entry, located.notFound
              ? { ok: false, notFound: true, error: located.error }
              : { ok: false, error: located.error || 'search failed' });
            continue;
          }
          await tickEntryRow(located.row, entry);
        }

        if (matched.length === 0) {
          sdbDbg('batch: no items matched — nothing to submit');
          // outcomes already populated with per-entry notFound/errors above.
        } else {
          sdbDbg('batch: ' + matched.length + ' items checked; submitting bulk');

          // Set the drawer's bulk action.
          let drawerSelect = null;
          for (let i = 0; i < 80; i++) {
            drawerSelect = doc.querySelector('.sdb-drawer .sdb-action-select');
            if (drawerSelect) break;
            await wait(50);
          }
          if (!drawerSelect) {
            const err = { ok: false, error: 'bulk drawer did not appear' };
            for (const e of matched) recordOutcome(e, err);
          } else {
            sdbDbg('batch: setting drawer action →', action);
            setNativeValue(drawerSelect, action, win);
            fireEvt(drawerSelect, 'change', win);
            fireEvt(drawerSelect, 'input', win);

            // Wait for drawer confirm stably enabled.
            let drawerBtn = null;
            let stable = 0;
            for (let i = 0; i < 100; i++) {
              const btn = doc.querySelector('.sdb-drawer-confirm-btn');
              if (btn && !btn.disabled) {
                stable++;
                if (stable >= 2) { drawerBtn = btn; break; }
              } else stable = 0;
              await wait(50);
            }
            if (!drawerBtn) {
              const err = { ok: false, error: 'drawer confirm not enabled' };
              for (const e of matched) recordOutcome(e, err);
            } else {
              await wait(200);
              sdbDbg('batch: clicking drawer confirm');
              drawerBtn.click();

              // Wait for modal popup.
              let modal = null;
              for (let i = 0; i < 100; i++) {
                const m = doc.querySelector('#sdb__popup');
                if (isVisibleIn(m, win)) { modal = m; break; }
                await wait(50);
              }
              if (!modal) {
                const err = { ok: false, error: 'confirmation modal did not appear' };
                for (const e of matched) recordOutcome(e, err);
              } else {
                await wait(200);

                const modalConfirm = Array.from(modal.querySelectorAll('.popup-footer__2020 button, .popup-footer__2020 .np-button'))
                  .find(b => /^confirm$/i.test((b.textContent || '').trim()))
                  || modal.querySelector('.popup-footer__2020 .button-green__2020');
                if (!modalConfirm) {
                  const err = { ok: false, error: 'modal confirm button not found' };
                  for (const e of matched) recordOutcome(e, err);
                } else {
                  sdbDbg('batch: clicking modal confirm');
                  modalConfirm.click();

                  // Wait for OK success state → click → wait for close.
                  let success = false;
                  const submitStart = Date.now();
                  while (Date.now() - submitStart < 20000) {
                    await wait(80);
                    const popup = doc.querySelector('#sdb__popup');
                    if (!isVisibleIn(popup, win)) continue;
                    const okBtn = Array.from(popup.querySelectorAll('.popup-footer__2020 button, .popup-footer__2020 .np-button'))
                      .find(b => /^ok$/i.test((b.textContent || '').trim()));
                    if (!okBtn) continue;
                    sdbDbg('batch: success state — clicking OK');
                    okBtn.click();
                    const closeStart = Date.now();
                    while (Date.now() - closeStart < 2500) {
                      await wait(40);
                      if (!isVisibleIn(doc.querySelector('#sdb__popup'), win)) { success = true; break; }
                    }
                    if (success) await wait(200); // post-close settle
                    break;
                  }

                  const result = success
                    ? { ok: true, reason: 'bulk-ok-clicked' }
                    : { ok: false, error: 'bulk submit timeout' };
                  for (const e of matched) recordOutcome(e, result);
                }
              }
            }
          }
        }
      } finally {
        try { win.confirm = originalConfirm; } catch {}
        await dismissSdbModalIn(doc, win);
        // Reset the category filter to All so a subsequent solo action's search
        // isn't silently narrowed by our per-cluster filtering.
        if (categoryChanged) {
          try {
            sdbDbg('batch: resetting category filter → All');
            await setCategoryFilter(doc, win, '');
            displayPerPageEnsured90 = false;
          } catch (e) { sdbDbg('batch: category reset failed', e && e.message); }
        }
      }

      // Defensive fill.
      for (let i = 0; i < outcomes.length; i++) {
        if (!outcomes[i]) outcomes[i] = { ok: false, error: 'unprocessed' };
      }
      sdbDbg('postSdbBatch done', {
        action, count: entries.length,
        succeeded: outcomes.filter(o => o.ok).length,
      });
      return outcomes;
    });
  }


  // ─── Remove Action ──────────────────────────────────────────────────────────
  // Thin wrapper around postSdbAction that does the panel-side bookkeeping:
  // pending-row lock, optimistic decrement on success, reconciliation on
  // not-found, and toast. `runRemove` maps to `action='inventory'` — qty
  // leaves SDB, lands in inventory.

  // Look up the currently-rendered row DOM for a given row key. Used by
  // the pending-state toggle so we can flip the lock class without a
  // full re-render. Builds the attribute selector with escaped quotes
  // since item names can contain arbitrary characters.
  function findLiveRow(key) {
    if (!panelWin || !panelWin.bodyEl) return null;
    const safe = String(key).replace(/[\\"]/g, '\\$&');
    return panelWin.bodyEl.querySelector('.nph-sdbb-row[data-key="' + safe + '"]');
  }

  // Toggle the per-row lock for a batch of keys. `pendingKeys` is the
  // source of truth — re-renders re-apply the is-pending class from it
  // (see makeRowHead / makeGridCell) — but we also flip the live DOM so
  // the lock is visible without waiting for the next render. Used by the
  // gift paths (single + bulk) and any other multi-row action that drives
  // its own runWithProgress instead of going through runSdbAction.
  function setRowsPending(keys, on) {
    for (const k of keys) {
      if (on) pendingKeys.add(k);
      else pendingKeys.delete(k);
      const lr = findLiveRow(k);
      if (lr) {
        if (on) lr.classList.add('is-pending');
        else lr.classList.remove('is-pending');
      }
    }
  }

  // Decrement an item's qty in nph:sdb-inventory directly, given a row
  // key. Used after a successful iframe-driven remove because
  // sdb-tracker's click hook isn't reliable in iframes (some userscript
  // managers don't run scripts in iframes; even when they do, there's a
  // race against the iframe's scrape overwriting our update). Doing the
  // bookkeeping here makes the panel self-sufficient.
  function applyRemoveToStorage(key, qty) {
    if (!key || !qty || qty <= 0) return false;
    let inv;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      inv = JSON.parse(raw);
    } catch { return false; }
    if (!inv || !inv.items) return false;

    // rowKey = "<lowercase name>#<sdb id>" — split it back out.
    const hashIdx = key.lastIndexOf('#');
    const targetName = hashIdx >= 0 ? key.slice(0, hashIdx) : key;
    const targetId = hashIdx >= 0 ? parseInt(key.slice(hashIdx + 1), 10) : 0;

    let foundKey = null;
    if (targetId) {
      for (const k in inv.items) {
        if (inv.items[k] && inv.items[k].id === targetId) { foundKey = k; break; }
      }
    }
    if (!foundKey && targetName) {
      for (const k in inv.items) {
        const it = inv.items[k];
        if (it && it.name && it.name.toLowerCase() === targetName) { foundKey = k; break; }
      }
    }
    if (!foundKey) return false;

    const item = inv.items[foundKey];
    const removed = Math.min(qty, item.qty);
    item.qty -= removed;
    if (item.qty <= 0) {
      delete inv.items[foundKey];
      inv.totalItems = Math.max(0, (inv.totalItems || 0) - 1);
    }
    inv.totalQty = Math.max(0, (inv.totalQty || 0) - removed);

    localStorage.setItem(STORAGE_KEY, JSON.stringify(inv));
    return true;
  }

  // Wipe an item entry entirely. Used when the SDB-side filter returns
  // no matching row for it — the item isn't really in the SDB anymore
  // (probably removed in another session), so the panel's local cache
  // is stale and should be reconciled to empty.
  function applyClearFromStorage(key) {
    if (!key) return false;
    let inv;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      inv = JSON.parse(raw);
    } catch { return false; }
    if (!inv || !inv.items) return false;

    const hashIdx = key.lastIndexOf('#');
    const targetName = hashIdx >= 0 ? key.slice(0, hashIdx) : key;
    const targetId = hashIdx >= 0 ? parseInt(key.slice(hashIdx + 1), 10) : 0;

    let foundKey = null;
    if (targetId) {
      for (const k in inv.items) {
        if (inv.items[k] && inv.items[k].id === targetId) { foundKey = k; break; }
      }
    }
    if (!foundKey && targetName) {
      for (const k in inv.items) {
        const it = inv.items[k];
        if (it && it.name && it.name.toLowerCase() === targetName) { foundKey = k; break; }
      }
    }
    if (!foundKey) return false;

    const item = inv.items[foundKey];
    inv.totalQty = Math.max(0, (inv.totalQty || 0) - (item.qty || 0));
    inv.totalItems = Math.max(0, (inv.totalItems || 0) - 1);
    delete inv.items[foundKey];

    localStorage.setItem(STORAGE_KEY, JSON.stringify(inv));
    return true;
  }

  // Set an item's qty to a known server-truth value (versus the delta-
  // based applyRemoveToStorage). Called from discoverItemActions when
  // the iframe trip surfaces a qty that differs from local cache —
  // takes the opportunity to reconcile rather than ignore the drift.
  // Returns true if the local store changed.
  function syncItemQtyFromServer(key, itemId, qty) {
    let inv;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      inv = JSON.parse(raw);
    } catch { return false; }
    if (!inv || !inv.items) return false;

    let foundKey = null;
    if (itemId) {
      for (const k in inv.items) {
        if (inv.items[k] && inv.items[k].id === itemId) { foundKey = k; break; }
      }
    }
    if (!foundKey && key) {
      const hashIdx = key.lastIndexOf('#');
      const lcName = hashIdx >= 0 ? key.slice(0, hashIdx) : key;
      for (const k in inv.items) {
        const it = inv.items[k];
        if (it && it.name && it.name.toLowerCase() === lcName) { foundKey = k; break; }
      }
    }
    if (!foundKey) return false;

    const it = inv.items[foundKey];
    const oldQty = it.qty || 0;
    if (oldQty === qty) return false;
    if (qty <= 0) {
      delete inv.items[foundKey];
      inv.totalItems = Math.max(0, (inv.totalItems || 0) - 1);
      inv.totalQty = Math.max(0, (inv.totalQty || 0) - oldQty);
    } else {
      it.qty = qty;
      inv.totalQty = Math.max(0, (inv.totalQty || 0) + (qty - oldQty));
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(inv));
    return true;
  }

  function runSdbAction(itemName, qty, action, key, itemId, params, actionTitle) {
    if (!itemName || !qty || qty <= 0 || !action) return;
    key = key || (String(itemName).toLowerCase() + '#' + (itemId || 0));
    if (pendingKeys.has(key)) return; // already running for this row

    pendingKeys.add(key);
    const liveRow = findLiveRow(key);
    if (liveRow) liveRow.classList.add('is-pending');

    // Prefer the caller-supplied menu-option label (the server's own wording);
    // fall back to our static map for actions dispatched without it.
    const verb = actionTitle || actionLabel(action);
    // Append the recipient (for neofriend gifts) to the title so the user
    // can tell multiple in-flight gifts apart.
    const verbSuffix = (action === 'neofriend' && params && params.recipient)
      ? ' → ' + params.recipient : '';
    const title = verb + verbSuffix;
    const baseMsg = qty + ' × ' + itemName;

    // Item art for the toast image cell (the progress bar overlays it). The
    // persisted SDB inventory carries an image per item — the same record the
    // badge qty comes from — and is available off-panel (unlike the transient
    // browse `cache`). Resolve it by name from there.
    let itemImage = null;
    const _inv = loadInventory();
    if (_inv && _inv.items) {
      const lcName = String(itemName || '').toLowerCase();
      for (const k in _inv.items) {
        const it = _inv.items[k];
        if (it && String(it.name || '').toLowerCase() === lcName && it.image) { itemImage = it.image; break; }
      }
    }
    console.log('[NPH SDB][img] notify image →', itemImage, '| item:', itemName);

    // Live notification — starts queued so the user can cancel before the
    // drainer picks the entry up. The drainer flips state to 'running'
    // when it snapshots; .then below flips to 'success'/'error'.
    const handle = (typeof NPH !== 'undefined' && NPH.notify) ? NPH.notify(baseMsg, {
      state: 'queued',
      source: 'sdb',
      group: title,
      image: itemImage,
      cancellable: true,
    }) : null;

    const entry = { name: itemName, qty, action, itemId, params, handle };

    if (handle && typeof handle.onCancel === 'function') {
      handle.onCancel(() => {
        // Look up the wrapped entry by handle. The map keeps it
        // reachable whether it's still in pendingSdbActions (pre-
        // snapshot) or already moved into the drainer's local buckets
        // (post-snapshot, pre-dispatch). If the lookup misses, the
        // dispatcher already claimed the entry and the HTTP call is
        // in flight — too late to cancel.
        const wrapped = sdbEntryByHandle.get(handle);
        if (!wrapped) {
          // Truly in flight — leave the toast alive (don't change state)
          // so it'll naturally transition to success/error when the
          // network call returns.
          handle.update({ message: 'Already in flight — ' + baseMsg });
          return;
        }

        wrapped.cancelled = true;
        sdbEntryByHandle.delete(handle);

        // Splice from pendingSdbActions if still there. Post-snapshot
        // entries aren't in this array — the dispatcher's claim check
        // will skip them when it tries to run.
        const idx = pendingSdbActions.indexOf(wrapped);
        if (idx >= 0) pendingSdbActions.splice(idx, 1);

        pendingKeys.delete(key);
        const lr = findLiveRow(key);
        if (lr) lr.classList.remove('is-pending');

        if (!wrapped._settled) {
          wrapped._settled = true;
          try { wrapped.resolve({ ok: false, cancelled: true }); } catch (_) { /* ignore */ }
        }
        handle.update({ state: 'error', message: 'Cancelled: ' + baseMsg });
      });
    }

    enqueueSdbAction(entry).then(
      (result) => {
        // Storage decrement/reconciliation already happened in the
        // drainer (applyEntryOutcome) so all action paths — solo, bulk,
        // and external NPH.sdb.action — share one decrement path. Here
        // we just handle UI bookkeeping: pending lock, notification, refresh.
        pendingKeys.delete(key);
        const lr = findLiveRow(key);
        if (lr) lr.classList.remove('is-pending');

        if (result && result.cancelled) return; // onCancel already finalised the toast

        if (result && result.ok) {
          if (handle) handle.update({ state: 'success', message: baseMsg });
          refreshCache().then(renderPanel);
        } else if (result && result.notFound) {
          if (handle) handle.update({ state: 'error', message: itemName + ' not in SDB — cleared local entry' });
          refreshCache().then(renderPanel);
        } else {
          if (handle) handle.update({ state: 'error', message: ((result && result.error) || 'failed') + ' — ' + itemName });
        }
      },
      (err) => {
        pendingKeys.delete(key);
        const lr = findLiveRow(key);
        if (lr) lr.classList.remove('is-pending');
        console.warn('[NPH SDB Browse] postSdbAction failed:', err);
        if (handle) handle.update({ state: 'error', message: ((err && err.message) || 'failed') + ' — ' + itemName });
      },
    );
  }

  function runRemove(itemName, qty, key, itemId) {
    runSdbAction(itemName, qty, 'inventory', key, itemId);
  }

  // ─── Panel Open/Close ───────────────────────────────────────────────────────

  // `opts` (all optional): { search, sort, tag }. When the panel is
  // already open we just apply the new state and re-render. Programmatic
  // callers (e.g. `NPH.sdb.openPanel({ search: 'cat:Codestones' })`) get
  // the panel in their desired view without having to chase the toolbar.
  async function openPanel(opts) {
    // Toggle behavior is preserved only for the no-args case (the bar
    // action's click path). When opts are provided we treat it as "open
    // panel in this state", which is what programmatic callers want
    // even if the panel is already open.
    const hasOpts = opts && typeof opts === 'object' && (
      'search' in opts || 'sort' in opts || 'tag' in opts
    );

    if (panelWin && document.body.contains(panelWin.el)) {
      if (hasOpts) {
        applyFilterState(opts);
        return;
      }
      panelWin.close();
      return;
    }

    panelWin = NPH.ui.window({
      resizable: true,
      persistPosition: true,
      minimizable: true,
      closable: true,
      flushBody: true,
      id: 'nph-sdb-browse',
      title: 'Safety Deposit Box',
      width: 560,
      height: 560,
      minWidth: 360,
      minHeight: 280,
      onClose: function () { panelWin = null; },
    });

    // Eager-load the iframe in parallel with the IndexedDB read. Most
    // panel sessions end up firing at least one action; warming the
    // iframe now means the first action skips the ~1–2s Vue boot. The
    // promise rides on the iframe queue so subsequent postSdbAction
    // calls block on it cleanly. Errors here are non-fatal — actions
    // try again under their own queue slice.
    ensureSdbReady().then(
      (r) => sdbDbg('panel-open eager warm OK', { empty: r && r.empty, rowCount: r && r.rowCount }),
      (e) => sdbDbg('panel-open eager warm failed', e && e.message),
    );

    // Apply opts BEFORE the first render so the initial layout already
    // shows the requested state instead of flashing the previous view.
    if (hasOpts) applyFilterState(opts, { skipRender: true });

    // Show "Loading…" placeholder while we hit IndexedDB. For large SDBs
    // this can take a moment — better than a blank panel.
    renderPanel();
    await refreshCache();
    tagsByName = loadTags();
    renderPanel();
  }

  function closePanel() {
    if (panelWin && document.body.contains(panelWin.el)) {
      panelWin.close();
    }
  }

  // Apply a filter/sort/tag bundle to the panel's state. `opts.search` and
  // `opts.tag` accept null/empty-string to clear. `opts.sort` is
  // `{ key, dir }` validated against the known sortable keys. Re-renders
  // the panel unless `skipRender: true` (used during open when the first
  // renderPanel() call follows the apply).
  function applyFilterState(opts, options) {
    opts = opts || {};
    options = options || {};
    if ('search' in opts) currentSearch = typeof opts.search === 'string' ? opts.search : '';
    if ('tag' in opts) currentTag = typeof opts.tag === 'string' ? opts.tag : '';
    if (opts.sort && typeof opts.sort === 'object') {
      const validKeys = ['name', 'qty', 'category', 'rarity', 'price', 'stack'];
      const validDirs = ['asc', 'desc'];
      const key = validKeys.indexOf(opts.sort.key) >= 0 ? opts.sort.key : currentSort.key;
      const dir = validDirs.indexOf(opts.sort.dir) >= 0 ? opts.sort.dir : currentSort.dir;
      currentSort = { key, dir };
    }
    // Setting any filter invalidates the "saved view loaded" badge.
    currentView = '';
    if (!options.skipRender) renderPanel();
  }

  // ─── Public API: NPH.sdb ─────────────────────────────────────────────────
  // Single namespace for other modules / userscripts to drive the SDB
  // module. Backwards-compat aliases (`NPH.openSDBBrowse`, `NPH.sdbRemoveOne`,
  // `NPH.sdbDebug`) stay registered below so existing callers keep working.

  // Normalize the user-facing `items` arg into [{ name, qty, itemId? }].
  function normalizeActionItems(items) {
    if (Array.isArray(items)) {
      return items
        .filter(it => it && it.name && it.qty > 0)
        .map(it => ({ name: String(it.name), qty: Math.max(1, parseInt(it.qty, 10) || 0), itemId: it.itemId || 0 }));
    }
    if (items && typeof items === 'object') {
      const out = [];
      for (const k of Object.keys(items)) {
        const qty = Math.max(1, parseInt(items[k], 10) || 0);
        if (qty > 0) out.push({ name: String(k), qty, itemId: 0 });
      }
      return out;
    }
    return [];
  }

  // Look up the local SDB inventory cache to resolve itemId when the
  // caller didn't supply one. Lets `NPH.sdb.action('inventory', { 'Mag
  // Codestone': 1 })` find the right stack without forcing the caller to
  // pass id integers.
  function resolveItemIds(entries) {
    const inv = loadInventory();
    for (const entry of entries) {
      if (entry.itemId) continue;
      const k = findExistingKey(inv, entry.name);
      if (k && inv.items[k] && inv.items[k].id) entry.itemId = inv.items[k].id;
    }
    return entries;
  }

  // Public action dispatcher. Each entry is enqueued onto the drainer;
  // entries sharing the same universal action end up in a single
  // bulk-drawer submit. Resolves with one result per input entry
  // (in input order), shaped { name, qty, ok, error?, notFound? }.
  // Normalize `params.recipients` into a deduped list of unique usernames.
  // Accepts:
  //   { recipient: 'user' }            → ['user']
  //   { recipients: ['a', 'b', 'a'] }  → ['a', 'b']   (case-insensitive dedup)
  //   { recipients: 'a, b, a' }        → ['a', 'b']
  // Duplicate names collapse — each unique recipient receives one gift
  // transaction; nobody gets the same item twice in one batch.
  function normalizeRecipients(params) {
    if (!params) return [];
    let raw = [];
    if (typeof params.recipients === 'string') {
      raw = params.recipients.split(',');
    } else if (Array.isArray(params.recipients)) {
      raw = params.recipients;
    } else if (typeof params.recipient === 'string') {
      raw = [params.recipient];
    }
    const seen = new Set();
    const out = [];
    for (const s of raw) {
      const t = String(s || '').trim();
      if (!t) continue;
      const lc = t.toLowerCase();
      if (seen.has(lc)) continue;
      seen.add(lc);
      out.push(t);
    }
    return out;
  }

  function sdbApiAction(action, items, params) {
    if (!action || typeof action !== 'string') {
      return Promise.reject(new Error('action must be a string (e.g. "inventory", "shop", "pet:equip:Capsworth")'));
    }
    const entries = resolveItemIds(normalizeActionItems(items));
    if (entries.length === 0) {
      return Promise.resolve([]);
    }

    // Optional progress hook. Fires once per resolved entry with the
    // per-entry result, the running done-count, and the total count.
    // Lets aggregate callers drive a live notification's progress bar
    // (e.g. "5 / 12 gifts sent").
    const onProgress = params && typeof params.onProgress === 'function'
      ? params.onProgress : null;
    let progressDone = 0;
    function notifyProgress(result, total) {
      progressDone++;
      if (!onProgress) return;
      try { onProgress(result, progressDone, total); } catch (_) { /* ignore */ }
    }

    // Neofriend is strict 1:1 — one gift, one recipient, qty 1 per item.
    // Only the first recipient is honored, and each gift is its own qty=1
    // server transaction (the SDB neofriend modal is locked to qty=1 per
    // submit anyway: a programmatic stepper bump doesn't propagate into
    // the modal's qty payload, so the server only ever sees 1).
    if (action === 'neofriend') {
      const recipients = normalizeRecipients(params);
      if (recipients.length === 0) {
        return Promise.reject(new Error('neofriend action requires params.recipient'));
      }
      const recipient = recipients[0];
      const total = entries.length;
      const promises = entries.map(e =>
        enqueueSdbAction({
          name: e.name, qty: 1, action: 'neofriend',
          itemId: e.itemId, params: { recipient },
        }).then(
          (r) => {
            const result = Object.assign({ name: e.name, qty: 1, recipient }, r || { ok: false, error: 'no result' });
            notifyProgress(result, total);
            return result;
          },
          (err) => {
            const result = { name: e.name, qty: 1, recipient, ok: false, error: (err && err.message) || 'failed' };
            notifyProgress(result, total);
            return result;
          },
        )
      );
      return Promise.all(promises);
    }

    const total = entries.length;
    const promises = entries.map(e =>
      enqueueSdbAction({ name: e.name, qty: e.qty, action, itemId: e.itemId, params })
        .then(
          (r) => {
            const result = Object.assign({ name: e.name, qty: e.qty }, r || { ok: false, error: 'no result' });
            notifyProgress(result, total);
            return result;
          },
          (err) => {
            const result = { name: e.name, qty: e.qty, ok: false, error: (err && err.message) || 'failed' };
            notifyProgress(result, total);
            return result;
          },
        )
    );
    return Promise.all(promises);
  }

  // ─── Public Badge ───────────────────────────────────────────────────────────
  // Single source of truth for "this item is in your SDB" affordances. Owns
  // markup, styling, tooltip, and click behavior. The capture-phase listener
  // below catches clicks before any consumer can see them — consumers (item
  // annotations on page images, the search palette, etc.) just emit the
  // markup and never touch click logic.

  let sdbBadgeStylesInjected = false;
  function injectSdbBadgeStyles() {
    if (sdbBadgeStylesInjected) return;
    sdbBadgeStylesInjected = true;
    const style = document.createElement('style');
    style.id = 'nph-sdb-badge-styles';
    style.textContent =
      '.nph-sdb-badge {'
      + ' display:inline-block; box-sizing:border-box;'
      + ' font-family:Calibri,Arial,sans-serif;'
      + ' font-size:10px; font-weight:bold; line-height:1.3;'
      + ' padding:1px 6px; border-radius:999px;'
      + ' background:var(--nph-sdb-badge-bg); color:var(--nph-sdb-badge-text);'
      + ' cursor:pointer; user-select:none; white-space:nowrap;'
      + '}'
      + '.nph-sdb-badge:hover { background:var(--nph-ui-color-info); }';
    (document.head || document.documentElement).appendChild(style);
  }

  function sdbBadgeTitle(qty) {
    return qty + ' in Safety Deposit Box — click to open';
  }

  function makeBadge(opts) {
    if (!opts || !opts.name) return null;
    injectSdbBadgeStyles();
    const qty = opts.qty || 0;
    const span = document.createElement('span');
    span.className = 'nph-sdb-badge';
    span.dataset.sdbName = opts.name;
    span.dataset.sdbQty = String(qty);
    span.title = sdbBadgeTitle(qty);
    span.textContent = qty;
    return span;
  }

  function badgeHTML(opts) {
    if (!opts || !opts.name) return '';
    injectSdbBadgeStyles();
    const qty = opts.qty || 0;
    return '<span class="nph-sdb-badge"'
      + ' data-sdb-name="' + escapeAttr(opts.name) + '"'
      + ' data-sdb-qty="' + qty + '"'
      + ' title="' + escapeAttr(sdbBadgeTitle(qty)) + '">' + qty + '</span>';
  }

  // Global capture-phase handler — fires before any consumer's click listener,
  // so consumers don't have to special-case the badge or call into us.
  document.addEventListener('click', function (e) {
    const t = e.target;
    if (!t || !t.closest) return;
    const badge = t.closest('.nph-sdb-badge');
    if (!badge) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    const name = badge.dataset.sdbName;
    if (!name) return;
    // exact: + quoted name ensures whole-name match even with spaces.
    const safe = String(name).replace(/"/g, '\\"');
    openPanel({ search: 'exact:"' + safe + '"' });
  }, true);

  // ─── Public API ─────────────────────────────────────────────────────────────

  NPH.sdb = {
    /**
     * Build an SDB badge as a DOM element. The click handler is wired
     * internally (opens the browse panel) — consumers append and forget.
     * Style with extra inline styles or classes if positioning/sizing is
     * needed.
     * @param {{ name: string, qty: number }} opts
     * @returns {HTMLElement|null}
     */
    makeBadge: makeBadge,

    /**
     * Build an SDB badge as an HTML string for innerHTML-emission consumers.
     * Identical markup to makeBadge; clicks dispatch through the same global
     * handler. Caller is responsible for sanitizing `opts.name` if it isn't
     * already trusted (we escape it here for the data-sdb-name attribute).
     * @param {{ name: string, qty: number }} opts
     * @returns {string}
     */
    badgeHTML: badgeHTML,

    /**
     * Register an extra action in the per-row action picker (the dropdown
     * the browse panel opens for an item). Lets add-ons surface their own
     * flows alongside the native actions without the base knowing anything
     * about them. The base renders the option and, on submit, closes the
     * picker and calls `handler(ctx)`.
     *
     * @param {{
     *   value: string,                       // unique option value
     *   label: string,                       // visible dropdown text
     *   handler: (ctx: {itemName, imageUrl, currentQty, key, itemId}) => void,
     *   showWhen?: (serverValues: string[]) => boolean,  // gate visibility on
     *     // the server-offered actions for this item (e.g. only when giftable)
     * }} def
     * @returns {boolean} true if registered (false if invalid or a dup value)
     */
    registerRowAction: registerRowAction,

    /**
     * Register an extra action in the browse panel's bulk bar (shown when ≥1
     * row is checked). Parallel to registerRowAction but for multi-item
     * selections. The bulk dropdown renders an option after the universal
     * actions; on submit the handler receives the selected items and owns the
     * flow (it may open its own dialog before acting).
     *
     * @param {{
     *   value: string,    // unique option value
     *   label: string,    // visible dropdown text
     *   handler: (ctx: {
     *     entries: Array<{name: string, qty: number, itemId: number}>,
     *     setPending: (on: boolean) => void,  // lock/unlock the selected rows
     *     finish: () => void,                 // clear selection + refresh panel
     *   }) => void,
     * }} def
     * @returns {boolean} true if registered (false if invalid or dup value)
     */
    registerBulkAction: registerBulkAction,

    /**
     * Enqueue one or more SDB actions. Entries sharing a universal action
     * (inventory/shop/gallery/donate/discard) are batched into one server
     * round-trip; everything else falls through to the per-item flow.
     *
     * @param {string} action  Action value: 'inventory' | 'shop' |
     *   'gallery' | 'donate' | 'discard' | 'tradingpost' | 'neofriend' |
     *   'auction' | 'pet:equip:Pet' | 'pet:read:Pet'.
     * @param {Object|Array} items  Either `{ "Item Name": qty, ... }` or
     *   `[{ name, qty, itemId? }, ...]`. itemId resolves from the local
     *   SDB cache when omitted.
     * @param {Object} [params]  Action params. `neofriend` requires
     *   `{ recipient }` — a SINGLE username, qty fixed at 1 (one item, one
     *   recipient, one transaction; multi-recipient/qty fan-out is not part
     *   of this module). `auction` takes
     *   `{ startPrice, minIncrement, lengthHours, neofriendsOnly }`.
     *   Aggregate callers may also pass `{ onProgress }`.
     * @returns {Promise<Array<{name, qty, ok, error?, notFound?}>>}
     */
    action: sdbApiAction,

    /**
     * Cancel any queued SDB entries that match `predicate` and haven't yet
     * been claimed by a dispatcher (i.e. the HTTP call hasn't fired).
     * Matched entries are spliced from the queue and resolved with
     * `{ ok: false, cancelled: true }`. Entries already in flight are
     * untouched — they'll complete naturally.
     *
     * Intended for aggregate callers (e.g. a "Withdraw all" button) that
     * own a single notification toast whose ✕ should cancel a group of
     * underlying enqueues. The predicate receives the wrapped entry
     * `{ name, qty, action, itemId, params, ... }`.
     *
     * @param {(entry: Object) => boolean} predicate
     * @returns {number} count of entries cancelled
     */
    cancelPending: function (predicate) {
      if (typeof predicate !== 'function') return 0;
      let count = 0;
      for (let i = pendingSdbActions.length - 1; i >= 0; i--) {
        const e = pendingSdbActions[i];
        if (!predicate(e)) continue;
        e.cancelled = true;
        if (e.handle) sdbEntryByHandle.delete(e.handle);
        pendingSdbActions.splice(i, 1);
        if (!e._settled) {
          e._settled = true;
          try { e.resolve({ ok: false, cancelled: true }); } catch (_) { /* ignore */ }
        }
        count++;
      }
      return count;
    },

    /**
     * Wrap an SDB action call in a live progress notification. Handles
     * the queued→running flip, per-entry progress ticks, and cancel
     * wiring through `cancelPending`. Caller supplies the `run` function
     * (which receives an `onProgress` callback to pass to `NPH.sdb.action`),
     * a `cancelPredicate` for what entries to splice on ✕, and a
     * `summarizeResults` to produce the terminal state/message from the
     * action's resolved results array.
     *
     * @param {{
     *   summary: string,                       // initial toast message
     *   group?: string,                        // toast title (default: 'SDB')
     *   source?: string,                       // notification source id
     *   totalPairs?: number,                   // total for the progress bar
     *   cancelPredicate?: (entry) => boolean,  // entries this batch owns (for cancel ✕)
     *   progressMessage?: (result, done, total) => string|null,
     *   summarizeResults: (results) => { state: 'success'|'error', message: string },
     *   run: (onProgress) => Promise<results>, // wraps the actual NPH.sdb.action call
     * }} opts
     * @returns {Promise<results>} the resolved results array from `run()`
     */
    runWithProgress: function (opts) {
      const run = opts.run;
      // No notification framework available — degrade to a plain run.
      if (typeof NPH.notify !== 'function') {
        return run(function () {});
      }

      const summary = opts.summary || '';
      const group = opts.group || 'SDB';
      const source = opts.source || 'sdb';
      const totalPairs = opts.totalPairs || 0;
      const cancelPredicate = opts.cancelPredicate;
      const progressMessage = opts.progressMessage || function (r) {
        return (r && r.name ? r.name : '') + (r && r.ok ? ' ✓' : ' ✗');
      };
      const summarizeResults = opts.summarizeResults || function (rs) {
        const ok = (rs || []).filter(function (r) { return r && r.ok; }).length;
        return { state: ok === (rs || []).length ? 'success' : 'error', message: ok + ' / ' + (rs || []).length };
      };

      // Auto-resolve item art from the persisted SDB inventory by name (built
      // lazily, once). Lets every bulk caller — training withdraw-all, etc. —
      // show item icons in the toast WITHOUT wiring its own imageFor.
      let _invImg = null;
      function resolveInvImage(name) {
        if (!name) return null;
        if (!_invImg) {
          _invImg = new Map();
          try {
            const inv = loadInventory();
            if (inv && inv.items) for (const k in inv.items) {
              const it = inv.items[k];
              if (it && it.name && it.image) _invImg.set(String(it.name).toLowerCase(), it.image);
            }
          } catch (e) { /* ignore */ }
        }
        return _invImg.get(String(name).toLowerCase()) || null;
      }

      const handle = NPH.notify(summary, {
        state: 'queued',
        source: source,
        group: group,
        // Item art for the toast image cell. A single `image` (live ops advance
        // it per status update via `imageFor`); the progress bar overlays it.
        image: opts.image || null,
        progress: totalPairs > 0 ? { done: 0, total: totalPairs } : null,
        cancellable: !!cancelPredicate,
      });

      let cancelled = false;
      let runningTimer = setTimeout(function () {
        runningTimer = null;
        if (cancelled) return;
        handle.update({ state: 'running', cancellable: false });
      }, 600);

      if (cancelPredicate && typeof handle.onCancel === 'function') {
        handle.onCancel(function () {
          const n = NPH.sdb && NPH.sdb.cancelPending
            ? NPH.sdb.cancelPending(cancelPredicate) : 0;
          if (n > 0) {
            cancelled = true;
            if (runningTimer) { clearTimeout(runningTimer); runningTimer = null; }
            handle.update({
              state: 'error',
              message: 'Cancelled (' + n + ' of ' + (totalPairs || n) + ')',
            });
            if (typeof opts.onCancel === 'function') {
              try { opts.onCancel(n); } catch (_) { /* ignore */ }
            }
          } else {
            handle.update({ message: 'Already in flight — ' + summary });
          }
        });
      }

      return run(function (r, done, total) {
        if (cancelled) return;
        const msg = progressMessage(r, done, total);
        const partial = {
          progress: { done: done, total: total },
          message: msg != null ? msg : '',
        };
        // Advance the toast image to the item just processed. An explicit
        // imageFor wins; otherwise auto-resolve from the inventory by name. Only
        // set it when found so we never blank back to the placeholder mid-batch.
        const im = (typeof opts.imageFor === 'function')
          ? opts.imageFor(r, done, total)
          : resolveInvImage(r && r.name);
        if (im) partial.image = im;
        handle.update(partial);
      }).then(function (results) {
        if (runningTimer) { clearTimeout(runningTimer); runningTimer = null; }
        if (!cancelled) {
          const term = summarizeResults(results);
          handle.update({
            state: term.state || 'success',
            message: term.message || '',
            cancellable: false,
          });
        }
        return results;
      }, function (err) {
        if (runningTimer) { clearTimeout(runningTimer); runningTimer = null; }
        if (!cancelled) {
          handle.update({
            state: 'error',
            message: 'Failed: ' + ((err && err.message) || String(err)),
            cancellable: false,
          });
        }
        throw err;
      });
    },

    /**
     * Open the browse panel. Optional `opts` pre-applies filter state:
     * `{ search?: string, sort?: { key, dir }, tag?: string }`. Search
     * accepts the panel's full query syntax (e.g. `'cat:Codestones r:>90'`).
     * Calling on an already-open panel with opts re-applies the state
     * instead of toggling it closed.
     */
    openPanel: openPanel,

    /** Close the browse panel if it's open. */
    closePanel: closePanel,

    /**
     * Apply filter/sort/tag to the open panel; opens it first if needed.
     * @param {{search?, sort?, tag?}} opts
     */
    applyFilters: function (opts) {
      if (!panelWin || !document.body.contains(panelWin.el)) {
        return openPanel(opts);
      }
      applyFilterState(opts || {});
    },

    /**
     * Snapshot of the locally-tracked SDB inventory. Read-only — mutate
     * via the SDB itself, not by editing this. Same shape as the
     * `nph:sdb-inventory` localStorage entry.
     * @returns {{items: Object, totalItems: number, totalQty: number, lastIndexed: number|null}}
     */
    getInventory: function () { return loadInventory(); },

    /** Toggle the debug overlay + console logs. */
    debug: function (on) { return NPH.sdbDebug(on); },
  };

  // Backwards-compat aliases — existing callers (item-annotations, etc.)
  // still use these direct entry points. They route through the namespace.
  NPH.openSDBBrowse = openPanel;
  NPH.sdbRemoveOne = function (itemName, qty) {
    if (!itemName) return;
    runRemove(itemName, qty || 1, String(itemName).toLowerCase());
  };

  // ─── Bar Action ─────────────────────────────────────────────────────────────
  // Register a "SDB" entry in the bottom bar's right-hand cluster. order=150
  // lands it between any user actions (0..199) and the framework built-ins
  // (Activities=200, Shops=210, …), so it sits to the left of Activities.
  // Deferred via NPH.ready in case this module loads before the framework is
  // done bootstrapping the renderer.

  NPH.ready(function () {
    if (typeof NPH.registerBarAction !== 'function') return;
    // Normal click follows the configured default; right-click always offers
    // both the floating panel and a navigation to the SDB page.
    const goToSdbPage = () => { window.location.href = '/safetydeposit.phtml'; };
    NPH.registerBarAction({
      id: 'sdb',
      label: 'SDB',
      icon: 'https://images.neopets.com/themes/h5/grey/images/safetydeposit-icon.png',
      display: 'icon',
      order: 150,
      title: 'Safety Deposit Box',
      onClick: () => { (sdbCfg('defaultBarAction') === 'navigate' ? goToSdbPage : openPanel)(); },
      contextMenu: [
        { label: 'Open SDB Panel', onClick: openPanel },
        { label: 'Go to Safety Deposit Box', onClick: goToSdbPage },
      ],
    });
  }, { requireRenderer: false });

  // ─── Hotkey ─────────────────────────────────────────────────────────────────
  // Module-gated via NPH.hotkeys — Alt+B opens the floating panel by default,
  // user-rebindable from the Hotkeys settings tab. The editable-target guard
  // is the lib default, fixing the previous behaviour where Alt+B fired mid-
  // typing in any input on the page.

  if (NPH.hotkeys) {
    NPH.hotkeys.register({
      id: 'sdb-tracker.openBrowser',
      module: 'sdb-tracker',
      label: 'Open SDB browser',
      description: 'Opens the floating Safety Deposit Box browse window',
      defaultBinding: 'alt+b',
      handler: openPanel,
    });
  } else {
    console.warn('[NPH SDB] NPH.hotkeys unavailable — hotkey not bound');
  }


})();
