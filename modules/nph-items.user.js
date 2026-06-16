// ==UserScript==
// @name         Neopets Helper — Items + Annotations
// @namespace    neopets-helper
// @version      1.0.0
// @description  Shows each item's price, rarity, and how many you have in your Safety Deposit Box right on the item image, anywhere on Neopets — and supplies prices to other helpers. Two modules: Items (looks up & caches prices) and Annotations (draws the badges).
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/*
// @match        https://neopets.com/*
// @grant        GM_xmlhttpRequest
// @connect      itemdb.com.br
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // ─── Setup ─────────────────────────────────────────────────────────────────

  const NPH = typeof unsafeWindow !== 'undefined' ? unsafeWindow.NPH : window.NPH;
  if (!NPH) { console.warn('[NPH Items] Shared library not loaded'); return; }

  function getConfig(moduleId, key, fallback) {
    try {
      const s = JSON.parse(localStorage.getItem('nph:settings'));
      const ms = s && s.moduleSettings && s.moduleSettings[moduleId];
      return (ms && ms[key] !== undefined) ? ms[key] : fallback;
    } catch { return fallback; }
  }

  // Build a config accessor whose fallback is the schema `default` — making the
  // declared default in the module's config array the SINGLE source of truth for
  // both the settings UI and runtime reads (an unsaved setting can't resolve to
  // a different hand-written value). A call-site fallback is only used for keys
  // with no declared default.
  function makeCfg(moduleId, configArray) {
    const defaults = {};
    for (const c of (configArray || [])) {
      if (c && c.default !== undefined) defaults[c.key] = c.default;
    }
    return (key, fallback) => getConfig(
      moduleId, key, defaults[key] !== undefined ? defaults[key] : fallback);
  }

  // ════════════════════════════════════════════════════════════════════════════
  // ITEMS MODULE — data API + page scanner
  // ════════════════════════════════════════════════════════════════════════════

  // ─── Items: Module Registration ────────────────────────────────────────────

  // Config schema. Also the single source of truth for default VALUES: an
  // unsaved setting falls back to its declared `default` (see ITEMS_DEFAULTS
  // below), so the effective value always matches what the settings panel shows
  // — no second, hand-written fallback at the call site to drift out of sync.
  const ITEMS_CONFIG = [
    { key: '_scan', type: 'section', label: 'Page Scanning' },
    { key: 'minImageSize', type: 'number', label: 'Minimum image size to scan (px)',
      description: 'Images smaller than this (width or height) are ignored',
      default: 52, min: 0, max: 200 },
    { key: 'excludeSelectors', type: 'list', label: 'Exclude selectors',
      description: 'CSS selectors — items inside matching elements are skipped entirely (e.g. #arenacontainer)',
      placeholder: '#some-container',
      default: [] },
    { key: 'extraExcludedPages', type: 'list', label: 'Additional excluded pages',
      description: 'Page paths to skip scanning — supports * wildcards (e.g. /games/*)',
      placeholder: '/example.phtml',
      default: [] },
    { key: '_cache', type: 'section', label: 'Cache' },
    { key: 'cacheTtlDays', type: 'number', label: 'Cache TTL (days)',
      description: 'How long cached itemdb data stays fresh before being re-fetched',
      default: 1, min: 1, max: 30 },
    { key: '_pacing', type: 'section', label: 'itemdb Request Pacing' },
    { key: 'maxConcurrent', type: 'number', label: 'Max concurrent itemdb requests',
      description: 'How many itemdb HTTP requests may be in flight at once. Lower is gentler on the API.',
      default: 2, min: 1, max: 8 },
    { key: 'minIntervalMs', type: 'number', label: 'Minimum spacing between requests (ms)',
      description: 'Minimum delay between the START of one itemdb request and the next.',
      default: 350, min: 0, max: 5000 },
    { key: 'batchSize', type: 'number', label: 'Bulk request chunk size',
      description: 'Large name/image_id batches are split into chunks of this size, each sent as a separate paced request.',
      default: 50, min: 1, max: 500 },
  ];

  NPH.registerModule({
    id: 'items',
    name: 'Items',
    description: 'Looks up and remembers item prices and rarity so other features can show them. Required by Annotations, Safety Deposit Box, Quick Stock, and other price-aware modules.',
    version: '1.0.0',
    author: 'jordanella',
    category: 'core',
    tags: ['core', 'price', 'data'],
    defaultEnabled: true,
    keys: [],
    requires: { lib: '>=1.0.0' },
    stores: [
      { name: 'items', keyPath: 'name', autoIncrement: false, indexes: ['image_id', 'ts', 'item_id'] }
    ],
    config: ITEMS_CONFIG,
  });

  // Bail out of all items work if the user disabled the module. The API
  // is also gone in this case — dependent modules will get a registration-
  // time warning via their `requires: { modules: ['items'] }` declaration.
  if (!NPH.isModuleEnabled('items')) return;

  // ─── Items: Constants ──────────────────────────────────────────────────────

  const ITEMDB_API           = 'https://itemdb.com.br/api/v1';
  const ITEMS_URL_PATTERN    = 'images.neopets.com/items/';
  const SHARED_IMAGE_ID_PATTERN = /tradingcardback$/i;

  // Default excluded pages — always skipped regardless of config
  const DEFAULT_EXCLUDED_PATHS = [
    '/market.phtml*',
    '/auctions.phtml*',
    '/genie.phtml*',
    '/objects.phtml*',
    '/haggle.phtml*',
    '/winter/igloo.phtml*',
    '/halloween/garage.phtml*',
    '/browseshop.phtml*',
    '/island/tradingpost.phtml#/?type=browse*',
  ];

  // Default excluded selectors — items inside these are skipped.
  // Each entry: { selector, except? } — skip items inside selector UNLESS also inside except
  const DEFAULT_EXCLUDED_SELECTORS = [
    { selector: '#arenacontainer', except: '#bd_rewards' },
  ];

  // Schema defaults (ITEMS_CONFIG) are the single source of truth — see makeCfg.
  const itemsCfg = makeCfg('items', ITEMS_CONFIG);

  // ─── Items: Paced Request Queue ────────────────────────────────────────────

  // All itemdb GM_xmlhttpRequest traffic routes through `pacedXhr` so callers
  // (scanPage, SDB, any consumer) keep calling the items API exactly as before
  // while the underlying HTTP requests are transparently throttled.
  //
  // Two limits, both read from module config at dequeue time (guarded with
  // sensible defaults):
  //   • maxConcurrent  — max requests in flight simultaneously.
  //   • minIntervalMs  — minimum spacing between successive request STARTS.
  //
  // Mechanics: queued jobs sit in an array; the drainer pops a job only when
  // a concurrency slot is free AND minIntervalMs has elapsed since the last
  // start. If the interval hasn't elapsed it schedules a timer to retry the
  // drain when it will have. Each job's onload/onerror/onabort resolves or
  // rejects the same Promise the direct gmXhr call would have, so the callers'
  // existing parse/save logic is untouched.
  const PACE_DEFAULTS = { maxConcurrent: 2, minIntervalMs: 350, batchSize: 50 };

  const _paceQueue = [];
  let _paceInFlight = 0;
  let _paceLastStart = 0;
  let _paceTimer = null;

  function paceCfg(key) {
    const v = itemsCfg(key, PACE_DEFAULTS[key]);
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : PACE_DEFAULTS[key];
  }

  function drainPaceQueue() {
    if (_paceQueue.length === 0) return;

    const maxConcurrent = Math.max(1, paceCfg('maxConcurrent'));
    if (_paceInFlight >= maxConcurrent) return;

    const minInterval = paceCfg('minIntervalMs');
    const now = Date.now();
    const since = now - _paceLastStart;
    if (since < minInterval) {
      // Not enough spacing yet — schedule a single retry for when it elapses.
      if (_paceTimer === null) {
        _paceTimer = setTimeout(function () {
          _paceTimer = null;
          drainPaceQueue();
        }, minInterval - since);
      }
      return;
    }

    const job = _paceQueue.shift();
    _paceInFlight++;
    _paceLastStart = Date.now();

    let settled = false;
    function release() {
      if (settled) return;
      settled = true;
      _paceInFlight--;
      // A slot freed and/or the interval may now allow more starts.
      drainPaceQueue();
    }

    const opts = job.opts;
    const userOnload = opts.onload;
    const userOnerror = opts.onerror;
    const userOnabort = opts.onabort;

    const wrapped = Object.assign({}, opts, {
      onload: function (res) {
        try { if (userOnload) return userOnload(res); }
        finally { release(); }
      },
      onerror: function (err) {
        try { if (userOnerror) return userOnerror(err); }
        finally { release(); }
      },
      onabort: function (ev) {
        try { if (userOnabort) return userOnabort(ev); }
        finally { release(); }
      },
    });

    try {
      job.gmXhr(wrapped);
    } catch (e) {
      // Synchronous throw from gmXhr — surface via onerror semantics.
      release();
      if (userOnerror) userOnerror(e);
    }

    // Allow further starts on the next tick (respecting both limits).
    drainPaceQueue();
  }

  // Enqueue a GM_xmlhttpRequest options object for paced dispatch. The returned
  // Promise mirrors the callback the caller would normally pass — but since the
  // four fetch functions supply their own onload/onerror in `opts`, this just
  // schedules the request and the existing callbacks drive their Promises.
  function pacedXhr(gmXhr, opts) {
    // The transport is optional — default to this module's own
    // GM_xmlhttpRequest. The items library holds the @grant + @connect
    // itemdb.com.br, and fetchItems/etc. run in this closure, so consumers
    // (SDB, kadoatery, quickstock, …) can call them WITHOUT carrying the grant
    // or injecting their own xhr. Passing one explicitly still works.
    gmXhr = gmXhr || (typeof GM_xmlhttpRequest !== 'undefined' ? GM_xmlhttpRequest : null);
    if (!gmXhr) {
      if (opts && typeof opts.onerror === 'function') {
        opts.onerror(new Error('itemdb fetch unavailable — GM_xmlhttpRequest not granted'));
      }
      return;
    }
    _paceQueue.push({ gmXhr: gmXhr, opts: opts });
    drainPaceQueue();
  }

  // ─── Items: Data API (NPH.items.*) ─────────────────────────────────────────

  NPH.items = {};

  NPH.items.formatNP = NPH.formatNP;
  NPH.items.daysBetween = NPH.daysBetween;

  NPH.items.isCachedPriceFresh = function (entry, maxAgeDays) {
    if (!entry || !entry.ts) return false;
    if (entry.isNC === undefined || entry.image_id === undefined) return false;
    const ageMs = Date.now() - entry.ts;
    const ttl = maxAgeDays || itemsCfg('cacheTtlDays', 1);
    return ageMs < ttl * 24 * 60 * 60 * 1000;
  };

  // Convert itemdb API response into item records for the 'items' store.
  // Returns array of records (ready for putMany).
  NPH.items.itemDBToRecords = function (itemDataMap) {
    const records = [];
    const now = Date.now();
    for (const item of Object.values(itemDataMap)) {
      if (!item || !item.name) continue;
      records.push({
        name: item.name.toLowerCase(),
        displayName: item.name,
        price: item.price && item.price.value ? item.price.value : null,
        ts: now,
        rarity: item.rarity || null,
        saleStatus: item.saleStatus || null,
        inflated: item.price && item.price.inflated ? true : false,
        slug: item.slug || null,
        item_id: item.item_id || null,
        image_id: item.image_id || null,
        isNC: item.isNC || false,
        estVal: item.estVal || null,
        // Field names per itemdb's get-many-items API spec — `category`
        // and `description` are top-level on each item record. Lets the
        // SDB browse panel and item annotations show these immediately
        // without waiting for a page-side scrape.
        category: item.category || null,
        description: item.description || null,
      });
    }
    return records;
  };

  // Save item records to IndexedDB. Accepts array of records or a legacy
  // { [name]: entry } map for backward compatibility.
  NPH.items.saveItems = async function (recordsOrMap) {
    let records;
    if (Array.isArray(recordsOrMap)) {
      records = recordsOrMap;
    } else {
      records = [];
      for (const key in recordsOrMap) {
        const entry = recordsOrMap[key];
        records.push(Object.assign({}, entry, { name: entry.name ? entry.name.toLowerCase() : key }));
      }
    }
    if (records.length) await NPH.db.putMany('items', records);
  };

  // Look up a cached item by lowercase name. Returns record or null.
  NPH.items.getItem = function (name) {
    return NPH.db.get('items', name.toLowerCase());
  };

  // Look up a cached item by image_id. Returns record or null.
  NPH.items.getItemByImageId = async function (imageId) {
    if (!imageId) return null;
    const results = await NPH.db.query('items', {
      index: 'image_id',
      range: NPH.db.range.only(imageId.toLowerCase()),
      limit: 1,
    });
    return results[0] || null;
  };

  // Get multiple items by name. Returns Map<name, record>.
  NPH.items.getItems = async function (names) {
    const map = new Map();
    for (const n of names) {
      const rec = await NPH.db.get('items', n.toLowerCase());
      if (rec) map.set(n.toLowerCase(), rec);
    }
    return map;
  };

  // Split an array into chunks of at most `size`.
  function chunkArray(arr, size) {
    if (!(size >= 1)) size = PACE_DEFAULTS.batchSize;
    const out = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
  }

  // Issue one paced POST to /items/many for a single chunk, keyed by `field`
  // ('image_id' or 'name'). Resolves the saved record[] for that chunk; the
  // parse/save/error semantics match the original direct calls exactly.
  function fetchManyChunk(field, values, gmXhr) {
    const body = {};
    body[field] = values;
    return new Promise(function (resolve, reject) {
      pacedXhr(gmXhr, {
        method: 'POST',
        url: ITEMDB_API + '/items/many',
        headers: { 'Content-Type': 'application/json' },
        data: JSON.stringify(body),
        onload: async function (res) {
          if (res.status >= 200 && res.status < 300) {
            try {
              var records = NPH.items.itemDBToRecords(JSON.parse(res.responseText));
              await NPH.items.saveItems(records);
              resolve(records);
            } catch (e) {
              reject(new Error('Failed to parse itemdb response: ' + e.message));
            }
          } else {
            reject(new Error('itemdb returned ' + res.status));
          }
        },
        onerror: function (err) { reject(err); },
      });
    });
  }

  // Batch-fetch items from itemdb by image_id array.
  // gmXhr: the caller's GM_xmlhttpRequest (lib has @grant none — caller injects).
  // Returns: Promise<record[]> — saved to IndexedDB automatically.
  // Large arrays are split into `batchSize` chunks, each sent as a separate
  // paced request; the saved records from every chunk are merged into one
  // flat array so the return shape is identical to the single-request version.
  NPH.items.fetchItemsByImageId = function (imageIds, gmXhr) {
    if (!imageIds || imageIds.length === 0) return Promise.resolve([]);
    const chunks = chunkArray(imageIds, paceCfg('batchSize'));
    return Promise.all(chunks.map(function (c) {
      return fetchManyChunk('image_id', c, gmXhr);
    })).then(function (chunkResults) {
      return chunkResults.reduce(function (acc, recs) { return acc.concat(recs); }, []);
    });
  };

  // Batch-fetch items from itemdb by name array.
  // Returns: Promise<record[]> — saved to IndexedDB automatically.
  // Large arrays are split into `batchSize` chunks (one paced request each)
  // and the saved records merged, preserving the single-array return shape.
  NPH.items.fetchItems = function (names, gmXhr) {
    if (!names || names.length === 0) return Promise.resolve([]);
    const chunks = chunkArray(names, paceCfg('batchSize'));
    return Promise.all(chunks.map(function (c) {
      return fetchManyChunk('name', c, gmXhr);
    })).then(function (chunkResults) {
      return chunkResults.reduce(function (acc, recs) { return acc.concat(recs); }, []);
    });
  };

  // Fetch a single item from itemdb by name.
  // Returns: Promise<record | null> — saved to IndexedDB automatically.
  NPH.items.fetchItem = function (name, gmXhr) {
    return NPH.items.fetchItems([name], gmXhr).then(function (records) {
      return records.find(function (r) { return r.name === name.toLowerCase(); }) || null;
    });
  };

  // Search itemdb with the full query syntax.
  // query: search string (supports boolean operators, filters, exact match)
  // opts: { limit, page, sortBy, sortDir, category, type, rarity, price }
  // Returns: Promise<{ content: ItemData[], page, totalResults, resultsPerPage }>
  NPH.items.searchItemDB = function (query, opts, gmXhr) {
    opts = opts || {};
    var params = new URLSearchParams();
    params.set('s', query);
    if (opts.limit) params.set('limit', opts.limit);
    if (opts.page !== undefined) params.set('page', opts.page);
    if (opts.sortBy) params.set('sortBy', opts.sortBy);
    if (opts.sortDir) params.set('sortDir', opts.sortDir);
    if (opts.category) {
      var cats = Array.isArray(opts.category) ? opts.category : [opts.category];
      cats.forEach(function (c) { params.append('category[]', c); });
    }
    if (opts.type) {
      var types = Array.isArray(opts.type) ? opts.type : [opts.type];
      types.forEach(function (t) { params.append('type[]', t); });
    }
    if (opts.rarity) {
      if (opts.rarity[0] !== undefined) params.append('rarity[]', opts.rarity[0]);
      if (opts.rarity[1] !== undefined) params.append('rarity[]', opts.rarity[1]);
    }
    if (opts.price) {
      if (opts.price[0] !== undefined) params.append('price[]', opts.price[0]);
      if (opts.price[1] !== undefined) params.append('price[]', opts.price[1]);
    }

    return new Promise(function (resolve, reject) {
      pacedXhr(gmXhr, {
        method: 'GET',
        url: ITEMDB_API + '/search?' + params.toString(),
        onload: function (res) {
          if (res.status >= 200 && res.status < 300) {
            try {
              resolve(JSON.parse(res.responseText));
            } catch (e) {
              reject(new Error('Failed to parse itemdb search response: ' + e.message));
            }
          } else {
            reject(new Error('itemdb search returned ' + res.status));
          }
        },
        onerror: function (err) { reject(err); },
      });
    });
  };

  // ─── Items: Scanner Helpers ────────────────────────────────────────────────

  function extractImageFile(url) {
    const match = url.match(/images\.neopets\.com\/items\/([^/.]+)/);
    return match ? match[1] : null;
  }

  function pathMatchesPattern(path, pattern) {
    if (pattern.includes('*')) {
      const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
      return new RegExp('^' + escaped).test(path);
    }
    return path.startsWith(pattern);
  }

  function isExcludedPage() {
    const path = window.location.pathname;
    const fullPath = path + window.location.hash;
    if (DEFAULT_EXCLUDED_PATHS.some(p => pathMatchesPattern(p.includes('#') ? fullPath : path, p))) return true;

    const extra = itemsCfg('extraExcludedPages', []);
    const userPaths = Array.isArray(extra) ? extra : [];
    if (userPaths.some(p => pathMatchesPattern(p.includes('#') ? fullPath : path, p))) return true;
    return false;
  }

  function isExcludedBySelector(el) {
    for (const rule of DEFAULT_EXCLUDED_SELECTORS) {
      if (el.closest(rule.selector)) {
        if (rule.except && el.closest(rule.except)) continue;
        return true;
      }
    }
    const userSelectors = itemsCfg('excludeSelectors', []);
    if (Array.isArray(userSelectors)) {
      for (const sel of userSelectors) {
        try { if (el.closest(sel)) return true; } catch { /* invalid selector */ }
      }
    }
    return false;
  }

  // SDB row contexts (native SDB page + our floating browse panel) reliably
  // surface the item name in adjacent markup. Prefer name-based lookup there
  // so items that share a sprite still resolve to the right itemdb record;
  // image-id lookup is the fallback for everything else.
  function getSdbContextName(el) {
    if (!el || !el.closest) return null;

    // Native SDB page row: <tr> contains the back_to_inv input, name lives
    // in cells[1]'s <b>. Strip nested elements (rarity span, <br>) so trailing
    // markup doesn't leak into the name string.
    const tr = el.closest('tr');
    if (tr && tr.querySelector('input[name^="back_to_inv["]')) {
      const cells = tr.querySelectorAll('td');
      if (cells.length >= 2) {
        const b = cells[1].querySelector('b');
        if (b) {
          const txt = [...b.childNodes]
            .filter(n => n.nodeType === Node.TEXT_NODE)
            .map(n => n.textContent)
            .join('').trim();
          if (txt) return txt;
        }
      }
    }

    // SDB browse panel row: data-name on the row, .nph-sdbb-name as fallback.
    const browseRow = el.closest('.nph-sdbb-row');
    if (browseRow) {
      const dn = browseRow.getAttribute('data-name');
      if (dn) return dn;
      const nameEl = browseRow.querySelector('.nph-sdbb-name');
      const txt = nameEl && nameEl.textContent.trim();
      if (txt) return txt;
    }

    return null;
  }

  function guessItemName(el, imageFile) {
    if (imageFile && SHARED_IMAGE_ID_PATTERN.test(imageFile)) {
      // For shared image_ids: skip alt/title (they hold descriptions, not names).
      // Only trust explicit name attributes or nearby markup.
      let node = el;
      for (let i = 0; i < 3 && node; i++) {
        if (node.dataset && node.dataset.itemname) return node.dataset.itemname;
        if (node.dataset && node.dataset.name) return node.dataset.name;
        node = node.parentElement;
      }
      node = el.parentElement;
      for (let i = 0; i < 5 && node && node !== document.body; i++) {
        const nameEl = node.querySelector('.item-name');
        const nameText = nameEl && nameEl.textContent.trim();
        if (nameText) return nameText;
        const b = node.querySelector('b');
        const bText = b && [...b.childNodes]
          .filter(n => n.nodeType === Node.TEXT_NODE)
          .map(n => n.textContent)
          .join('').trim();
        if (bText) return bText;
        const qlLabel = node.querySelector('.ql-reward-label');
        const qlText = qlLabel && qlLabel.textContent.trim();
        if (qlText) return qlText;
        node = node.parentElement;
      }
      return null;
    }

    // Normal items: alt/title reliably hold the item name.
    let node = el;
    for (let i = 0; i < 3 && node; i++) {
      if (node.dataset && node.dataset.itemname) return node.dataset.itemname;
      if (node.dataset && node.dataset.name) return node.dataset.name;
      const alt = node.getAttribute ? node.getAttribute('alt') : null;
      if (alt) return alt;
      const title = node.getAttribute ? node.getAttribute('title') : null;
      if (title && !title.includes('\n')) return title;
      node = node.parentElement;
    }
    return null;
  }

  function findItemImages() {
    const results = [];
    const seen = new Set();

    // 1. <img> elements with item URLs
    const imgs = document.querySelectorAll(`img[src*="${ITEMS_URL_PATTERN}"]`);
    for (const img of imgs) {
      if (img.closest('.nph-item-scanned')) continue;
      if (img.closest('.nph-inv-price, .nph-margin-badge, .nph-jn-price')) continue;
      if (isExcludedBySelector(img)) continue;
      const url = img.src;
      const file = extractImageFile(url);
      if (!file || seen.has(img)) continue;
      seen.add(img);
      results.push({ element: img, imageUrl: url, imageFile: file, type: 'img' });
    }

    // 2. Elements with background-image containing item URLs
    const bgEls = document.querySelectorAll(`[style*="${ITEMS_URL_PATTERN}"]`);
    for (const el of bgEls) {
      if (el.closest('.nph-item-scanned')) continue;
      if (isExcludedBySelector(el)) continue;
      const style = el.getAttribute('style') || '';
      const match = style.match(/url\(['"]?((?:https?:)?\/\/[^'")\s]*images\.neopets\.com\/items\/[^'")\s]+)['"]?\)/);
      if (!match) continue;
      const url = match[1];
      const file = extractImageFile(url);
      if (!file || seen.has(el)) continue;
      seen.add(el);
      results.push({ element: el, imageUrl: url, imageFile: file, type: 'bg' });
    }

    return results;
  }

  // ─── Items: Scanner ────────────────────────────────────────────────────────

  // Re-evaluated on every scan (Vue SPAs change hash without reliable events).
  let restrictedMode = isExcludedPage();

  // Fires `nph:items-scanned` events as a CustomEvent on window. Detail:
  //   { phase: 'cached' | 'fresh', items: [...] }
  // Each item carries: { element, imageUrl, imageFile, type, entry, itemName,
  //                      isSharedImageId, restricted }
  // Subscribers (annotations, SDB analytics, etc.) read entry + itemName and
  // render/track however they like. The scanner does not own any DOM mutation.
  function fireScanEvent(phase, items) {
    window.dispatchEvent(new CustomEvent('nph:items-scanned', {
      detail: { phase, items },
    }));
  }

  async function scanPage() {
    restrictedMode = isExcludedPage();

    let items = findItemImages();
    if (items.length === 0) return;

    // Filter out undersized images (use background-size for bg elements)
    const minSize = itemsCfg('minImageSize', 50);
    if (minSize > 0) {
      items = items.filter(item => {
        const el = item.element;
        let w, h;
        if (item.type === 'bg') {
          const computed = window.getComputedStyle(el);
          const bgSize = computed.backgroundSize;
          const m = bgSize && bgSize.match(/([\d.]+)px\s*([\d.]+)px/);
          // If bg-size is auto/unset and element has no measurable size yet, allow it through
          w = m ? parseFloat(m[1]) : (el.offsetWidth || parseInt(computed.width) || Infinity);
          h = m ? parseFloat(m[2]) : (el.offsetHeight || parseInt(computed.height) || Infinity);
        } else {
          w = el.offsetWidth || el.width || 0;
          h = el.offsetHeight || el.height || 0;
        }
        const pass = w >= minSize && h >= minSize;
        if (el.closest && el.closest('.nph-toast, #nph-toast-container')) {
          console.log('[NPH Items][size] toast img', {
            w, h, minSize, pass,
            offsetWidth: el.offsetWidth, intrinsicWidth: el.width,
            rectW: el.getBoundingClientRect ? Math.round(el.getBoundingClientRect().width) : '?',
            src: el.src,
          });
        }
        return pass;
      });
      if (items.length === 0) return;
    }

    console.log('[NPH Items] Found', items.length, 'item images');

    // Resolve guessed names for shared image_id items (e.g. trading cards)
    // and SDB row contexts. SDB rows reliably expose the item name adjacent
    // to the image, and items can share sprites, so name-based lookup is more
    // authoritative than image-id there.
    for (const item of items) {
      item.isSharedImageId = SHARED_IMAGE_ID_PATTERN.test(item.imageFile);
      const sdbName = getSdbContextName(item.element);
      item.guessedName = sdbName
        ? sdbName
        : (item.isSharedImageId ? guessItemName(item.element, item.imageFile) : null);
      item.restricted = restrictedMode;
    }

    const namesToFetch = new Set();
    const imageIdsToFetch = new Set();

    // Phase 1: Look up cached data and determine what needs fetching.
    for (const item of items) {
      if (item.guessedName) {
        const entry = await NPH.items.getItem(item.guessedName);
        item.entry = entry;
        if (!entry || !NPH.items.isCachedPriceFresh(entry)) namesToFetch.add(item.guessedName);
      } else {
        const entry = await NPH.items.getItemByImageId(item.imageFile);
        item.entry = entry;
        if (!entry || !NPH.items.isCachedPriceFresh(entry)) imageIdsToFetch.add(item.imageFile.toLowerCase());
      }
      item.itemName = (item.entry && item.entry.displayName) || item.guessedName;
    }

    // Fire cached-phase event so subscribers can render immediately.
    fireScanEvent('cached', items);

    // Phase 2: Fetch stale/missing items by name and image_id in parallel.
    if (namesToFetch.size > 0 || imageIdsToFetch.size > 0) {
      try {
        await Promise.all([
          namesToFetch.size > 0
            ? NPH.items.fetchItems([...namesToFetch], GM_xmlhttpRequest)
            : Promise.resolve([]),
          imageIdsToFetch.size > 0
            ? NPH.items.fetchItemsByImageId([...imageIdsToFetch], GM_xmlhttpRequest)
            : Promise.resolve([]),
        ]);

        // Re-resolve entries with fresh data from IndexedDB
        for (const item of items) {
          const entry = item.guessedName
            ? await NPH.items.getItem(item.guessedName)
            : await NPH.items.getItemByImageId(item.imageFile);
          item.entry = entry;
          item.itemName = (entry && entry.displayName) || item.guessedName;
        }

        fireScanEvent('fresh', items);
      } catch (err) {
        console.warn('[NPH Items] itemdb fetch error:', err);
      }
    }

    console.log('[NPH Items] Scanned', items.length, 'items');
  }

  // Expose a manual trigger for callers that need it (e.g. after injecting
  // their own DOM that the MutationObserver may not catch fast enough).
  NPH.items.scanNow = scanPage;

  let scanTimeout = null;
  function debouncedScan() {
    if (scanTimeout) clearTimeout(scanTimeout);
    scanTimeout = setTimeout(() => scanPage(), 500);
  }

  function setupObserver() {
    const observer = new MutationObserver((mutations) => {
      let hasNewContent = false;
      for (const m of mutations) {
        if (m.addedNodes.length > 0) {
          for (const node of m.addedNodes) {
            if (node.nodeType === 1 && !node.classList?.contains('nph-item-scanned')) {
              hasNewContent = true;
              break;
            }
          }
        }
        if (hasNewContent) break;
      }
      if (hasNewContent) debouncedScan();
    });

    observer.observe(document.body, { childList: true, subtree: true });
  }

  // ─── Items: Init ───────────────────────────────────────────────────────────

  window.addEventListener('hashchange', () => debouncedScan());
  scanPage();
  setupObserver();

  // ════════════════════════════════════════════════════════════════════════════
  // ITEM ANNOTATIONS MODULE — draws badges in response to scan events
  // ════════════════════════════════════════════════════════════════════════════

  // ─── Annotations: Module Registration ──────────────────────────────────────

  // Config schema + single source of truth for default values (see makeCfg).
  const ANNO_CONFIG = [
    { key: '_badges', type: 'section', label: 'Badges' },
    { key: 'showPrice', type: 'toggle', label: 'Show price badge', default: true },
    { key: 'showRarity', type: 'toggle', label: 'Show rarity badge', default: true },
    { key: 'showSdb', type: 'toggle', label: 'Show SDB count badge', default: true },
    { key: 'showSaleStatus', type: 'toggle', label: 'Show ETS/HTS indicator', default: true },
    { key: '_clickActions', type: 'section', label: 'Click Actions' },
    { key: 'priceClick', type: 'select', label: 'Price click action',
      description: 'What opens when you click the price badge',
      default: 'sw',
      options: [
        { value: 'sw', label: 'Shop Wizard' },
        { value: 'ssw', label: 'Super Shop Wizard' },
        { value: 'tp', label: 'Trading Post' },
        { value: 'auction', label: 'Auction House' },
      ]},
    { key: 'priceShiftClick', type: 'select', label: 'Price shift+click action',
      default: 'ssw',
      options: [
        { value: 'none', label: 'None' },
        { value: 'sw', label: 'Shop Wizard' },
        { value: 'ssw', label: 'Super Shop Wizard' },
        { value: 'tp', label: 'Trading Post' },
        { value: 'auction', label: 'Auction House' },
      ]},
    { key: 'priceAltClick', type: 'select', label: 'Price alt+click action',
      default: 'tp',
      options: [
        { value: 'none', label: 'None' },
        { value: 'sw', label: 'Shop Wizard' },
        { value: 'ssw', label: 'Super Shop Wizard' },
        { value: 'tp', label: 'Trading Post' },
        { value: 'auction', label: 'Auction House' },
      ]},
    { key: '_unbuyable', type: 'section', label: 'Unbuyable Overrides' },
    { key: 'unbuyableOverride', type: 'toggle', label: 'Different click actions for unbuyables',
      description: 'Use separate click actions when item price exceeds the threshold below',
      default: false },
    { key: 'unbuyableThreshold', type: 'number', label: 'Unbuyable threshold (NP)',
      description: 'Items at or above this price use the unbuyable click actions',
      default: 999999, min: 1, max: 99999999, showWhen: 'unbuyableOverride' },
    { key: 'unbuyableClick', type: 'select', label: 'Unbuyable click action',
      default: 'tp', showWhen: 'unbuyableOverride',
      options: [
        { value: 'sw', label: 'Shop Wizard' },
        { value: 'ssw', label: 'Super Shop Wizard' },
        { value: 'tp', label: 'Trading Post' },
        { value: 'auction', label: 'Auction House' },
      ]},
    { key: 'unbuyableShiftClick', type: 'select', label: 'Unbuyable shift+click action',
      default: 'ssw', showWhen: 'unbuyableOverride',
      options: [
        { value: 'none', label: 'None' },
        { value: 'sw', label: 'Shop Wizard' },
        { value: 'ssw', label: 'Super Shop Wizard' },
        { value: 'tp', label: 'Trading Post' },
        { value: 'auction', label: 'Auction House' },
      ]},
    { key: 'unbuyableAltClick', type: 'select', label: 'Unbuyable alt+click action',
      default: 'auction', showWhen: 'unbuyableOverride',
      options: [
        { value: 'none', label: 'None' },
        { value: 'sw', label: 'Shop Wizard' },
        { value: 'ssw', label: 'Super Shop Wizard' },
        { value: 'tp', label: 'Trading Post' },
        { value: 'auction', label: 'Auction House' },
      ]},
    { key: '_filtering', type: 'section', label: 'Filtering' },
    { key: 'restrictSelectors', type: 'list', label: 'Restricted selectors',
      description: 'CSS selectors — items inside show only SDB + menu, no price/rarity (e.g. .offer-items)',
      placeholder: '.some-container',
      default: [] },
  ];

  NPH.registerModule({
    id: 'item-annotations',
    name: 'Item Annotations',
    description: 'Adds price, rarity, Safety Deposit Box count, and easy/hard-to-sell badges to items anywhere on Neopets.',
    version: '1.0.0',
    author: 'jordanella',
    category: 'helper',
    tags: ['helper', 'price', 'universal'],
    defaultEnabled: true,
    keys: [],
    requires: { lib: '>=1.0.0', modules: ['items'] },
    config: ANNO_CONFIG,
  });

  if (!NPH.isModuleEnabled('item-annotations')) return;

  // ─── Annotations: Appearance vars ──────────────────────────────────────────
  // Defaults live in :root so the framework's reset can fall back to them; the
  // badge code consumes them via var(). Overrides are applied to :root by the
  // framework automatically when edited from Settings → Appearance.
  var APPEARANCE_CSS = ':root {'
    + ' --nph-items-rarity-common: #aaaaaa;'
    + ' --nph-items-rarity-uncommon: #3498db;'
    + ' --nph-items-rarity-rare: #9b59b6;'
    + ' --nph-items-rarity-very-rare: #e67e22;'
    + ' --nph-items-rarity-ultra-rare: #e74c3c;'
    + ' --nph-items-rarity-super-rare: #f1c40f;'
    + ' --nph-items-rarity-mega-rare: #e74c3c;'
    + ' --nph-items-rarity-special: #ff69b4;'
    + ' --nph-items-badge-text: #ffffff;'
    + ' --nph-items-sale-ets: #2ecc40;'
    + ' --nph-items-sale-hts: #e74c3c;'
    + ' }';
  if (NPH.ui && NPH.ui.injectCSS) {
    NPH.ui.injectCSS('nph-items-appearance-vars', APPEARANCE_CSS);
  } else {
    var _styleEl = document.createElement('style');
    _styleEl.id = 'nph-items-appearance-vars';
    _styleEl.textContent = APPEARANCE_CSS;
    (document.head || document.documentElement).appendChild(_styleEl);
  }

  if (NPH.ui && NPH.ui.registerAppearanceVars) {
    NPH.ui.registerAppearanceVars('item-annotations', {
      title: 'Item Annotations',
      vars: [
        { prop: '--nph-items-rarity-common', label: 'Rarity — common', type: 'color', default: '#aaaaaa' },
        { prop: '--nph-items-rarity-uncommon', label: 'Rarity — uncommon', type: 'color', default: '#3498db' },
        { prop: '--nph-items-rarity-rare', label: 'Rarity — rare', type: 'color', default: '#9b59b6' },
        { prop: '--nph-items-rarity-very-rare', label: 'Rarity — very rare', type: 'color', default: '#e67e22' },
        { prop: '--nph-items-rarity-ultra-rare', label: 'Rarity — ultra rare', type: 'color', default: '#e74c3c' },
        { prop: '--nph-items-rarity-super-rare', label: 'Rarity — super rare', type: 'color', default: '#f1c40f' },
        { prop: '--nph-items-rarity-mega-rare', label: 'Rarity — mega rare', type: 'color', default: '#e74c3c' },
        { prop: '--nph-items-rarity-special', label: 'Rarity — special', type: 'color', default: '#ff69b4' },
        { prop: '--nph-items-badge-text', label: 'Badge text', type: 'color', default: '#ffffff' },
        { prop: '--nph-items-sale-ets', label: 'Sale — ETS (easy to sell)', type: 'color', default: '#2ecc40' },
        { prop: '--nph-items-sale-hts', label: 'Sale — HTS (hard to sell)', type: 'color', default: '#e74c3c' },
        // SDB count badge colours. The badge is drawn on item annotations, so its
        // appearance lives here for organisation; the SDB module owns the CSS
        // (:root defaults + .nph-sdb-badge usage of these vars).
        { prop: '--nph-sdb-badge-text', label: 'SDB badge text', type: 'color', default: '#ffffff' },
        { prop: '--nph-sdb-badge-bg', label: 'SDB badge background', type: 'color', default: '#3498db' },
      ],
    });
  }

  if (!NPH.lookups) {
    console.warn('[NPH Item Annotations] NPH.lookups not loaded — install or update the NPH framework bundle; badges will have no click behavior.');
  }

  // ─── Annotations: Constants ────────────────────────────────────────────────

  const SDB_KEY      = 'nph:sdb-inventory';
  const BADGE_MARKER = 'nph-item-scanned';
  const formatNP     = NPH.formatNP;
  const annoCfg      = makeCfg('item-annotations', ANNO_CONFIG);

  const DEFAULT_RESTRICTED_SELECTORS = [];

  // ─── Annotations: SDB Inventory Index ──────────────────────────────────────

  let sdbIndex = null; // { [image_file_lowercase]: qty }

  function buildSDBIndex() {
    try {
      const raw = localStorage.getItem(SDB_KEY);
      if (!raw) return;
      const inv = JSON.parse(raw);
      if (!inv || !inv.items) return;

      sdbIndex = {};
      for (const item of Object.values(inv.items)) {
        if (item.image) {
          const file = extractImageFile(item.image);
          if (file) {
            const key = file.toLowerCase();
            sdbIndex[key] = (sdbIndex[key] || 0) + item.qty;
          }
        }
      }
    } catch { sdbIndex = null; }
  }

  function getSDBCount(imageFile) {
    if (!sdbIndex || !imageFile) return 0;
    return sdbIndex[imageFile.toLowerCase()] || 0;
  }

  // ─── Annotations: Restriction Helpers ──────────────────────────────────────

  function isRestrictedBySelector(el) {
    // Trading post: restrict items in the lot being offered on (not your own inventory).
    // Detected by finding a preceding sibling <p> with "You are currently offering on..."
    if (window.location.pathname.startsWith('/island/tradingpost')) {
      let container = el.parentElement;
      while (container) {
        let sib = container.previousElementSibling;
        while (sib) {
          if (sib.tagName === 'P' && sib.textContent.includes('You are currently offering on')) {
            return true;
          }
          sib = sib.previousElementSibling;
        }
        container = container.parentElement;
      }
    }

    for (const rule of DEFAULT_RESTRICTED_SELECTORS) {
      if (el.closest(rule.selector)) {
        if (rule.except && el.closest(rule.except)) continue;
        return true;
      }
    }
    const userSelectors = annoCfg('restrictSelectors', []);
    if (Array.isArray(userSelectors)) {
      for (const sel of userSelectors) {
        try { if (el.closest(sel)) return true; } catch { /* invalid selector */ }
      }
    }
    return false;
  }

  // ─── Annotations: Badge Rendering ──────────────────────────────────────────

  function shortNP(n) {
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'K';
    return String(n);
  }

  function rarityColor(r) {
    if (r <= 74) return 'var(--nph-items-rarity-common)';
    if (r <= 84) return 'var(--nph-items-rarity-uncommon)';      // uncommon
    if (r <= 89) return 'var(--nph-items-rarity-rare)';          // rare
    if (r <= 94) return 'var(--nph-items-rarity-very-rare)';     // very rare
    if (r <= 99) return 'var(--nph-items-rarity-ultra-rare)';    // ultra rare
    if (r <= 110) return 'var(--nph-items-rarity-super-rare)';   // super rare
    if (r <= 179) return 'var(--nph-items-rarity-mega-rare)';    // mega rare
    if (r >= 180) return 'var(--nph-items-rarity-special)';      // special (retired, etc.)
    return 'var(--nph-items-rarity-common)';
  }

  function rarityLabel(r) {
    if (r <= 74) return 'Common';
    if (r <= 84) return 'Uncommon';
    if (r <= 89) return 'Rare';
    if (r <= 94) return 'Very Rare';
    if (r <= 99) return 'Ultra Rare';
    if (r <= 104) return 'Super Rare';
    if (r <= 110) return 'Mega Rare';
    if (r >= 180 && r < 200) return 'Retired';
    if (r >= 200 && r < 250) return 'Artifact';
    if (r === 500) return 'Special';
    return 'Rarity ' + r;
  }

  // WeakMap so wrappers GC when their elements leave the DOM.
  const wrappers = new WeakMap();

  function createWrapper(item) {
    let wrapper;
    if (item.type === 'img') {
      const el = item.element;
      wrapper = document.createElement('div');
      wrapper.className = BADGE_MARKER;
      wrapper.style.cssText = 'position:relative; display:inline-block; overflow:visible;';
      const parent = el.parentNode;
      parent.insertBefore(wrapper, el);
      wrapper.appendChild(el);
    } else {
      // Background-image elements: use the element itself as the wrapper.
      wrapper = item.element;
      wrapper.style.position = 'relative';
      wrapper.classList.add(BADGE_MARKER);
    }
    // Right-click anywhere on the item opens the lookup menu at the cursor.
    // Latest itemName/entry are stashed on the wrapper by renderBadges so the
    // handler picks up fresh scan data without rebinding each scan.
    wrapper.addEventListener('contextmenu', (e) => {
      if (!wrapper._nphItemName) return;
      if (!NPH.lookups || typeof NPH.lookups.openItemMenu !== 'function') return;
      e.preventDefault();
      e.stopPropagation();
      NPH.lookups.openItemMenu(wrapper._nphItemName, null, wrapper._nphEntry, {
        position: { x: e.clientX, y: e.clientY },
      });
    });
    return wrapper;
  }

  function renderBadges(wrapper, itemName, entry, sdbCount, itemEl, pageRestricted) {
    wrapper._nphItemName = itemName;
    wrapper._nphEntry = entry;
    wrapper.querySelectorAll('.nph-scan-badge').forEach(b => b.remove());

    // Per-element restriction: suppress price/rarity/ETS but keep SDB + menu
    const elRestricted = pageRestricted || (itemEl && isRestrictedBySelector(itemEl));

    const baseBadge = 'position:absolute; font-family:Calibri,Arial,sans-serif; font-size:9px; font-weight:bold;'
      + 'padding:1px 4px; z-index:100; line-height:1.3; pointer-events:auto; white-space:nowrap;'
      + 'color:var(--nph-items-badge-text); border-radius:999px; width:fit-content; height:fit-content; box-sizing:border-box;';

    // ── Price badge (bottom-right) — opens Shop Wizard in floating window ──
    if (!elRestricted && annoCfg('showPrice', true)) {
      const priceBadge = document.createElement('div');
      priceBadge.className = 'nph-scan-badge nph-scan-price';
      const isNC = entry && (entry.isNC || entry.rarity === 500);

      if (isNC) {
        const ncVal = entry.estVal || null;
        priceBadge.style.cssText = baseBadge + 'bottom:1px; right:1px; background:#9b59b6;';
        priceBadge.textContent = ncVal ? ncVal + ' NC' : 'NC';
        priceBadge.title = (ncVal ? ncVal + ' NC' : 'NC Item') + (itemName ? ' — ' + itemName : '');
      } else if (entry && entry.price !== null) {
        const priceBg = entry.inflated ? '#e74c3c' : '#2ecc40';
        priceBadge.style.cssText = baseBadge + `bottom:1px; right:1px; background:${priceBg}; cursor:pointer;`;
        priceBadge.textContent = shortNP(entry.price);
        priceBadge.title = formatNP(entry.price) + (entry.inflated ? ' — inflated' : '')
          + (itemName ? ' — click for Shop Wizard' : '');
      } else {
        priceBadge.style.cssText = baseBadge + 'bottom:1px; right:1px; background:#888; cursor:pointer;';
        priceBadge.textContent = '???';
        priceBadge.title = itemName ? 'Search Shop Wizard' : 'Unknown item';
      }

      if (itemName && !isNC) {
        const itemPrice = (entry && entry.price) || 0;
        priceBadge.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const useUnbuyable = annoCfg('unbuyableOverride', true)
            && itemPrice >= annoCfg('unbuyableThreshold', 999999);
          let actionKey;
          if (e.shiftKey) actionKey = useUnbuyable ? annoCfg('unbuyableShiftClick', 'ssw') : annoCfg('priceShiftClick', 'ssw');
          else if (e.altKey) actionKey = useUnbuyable ? annoCfg('unbuyableAltClick', 'auction') : annoCfg('priceAltClick', 'tp');
          else actionKey = useUnbuyable ? annoCfg('unbuyableClick', 'tp') : annoCfg('priceClick', 'sw');
          if (actionKey && actionKey !== 'none') NPH.lookups?.open(actionKey, itemName, { entry });
        });
      }
      wrapper.appendChild(priceBadge);
    }

    // ── Rarity badge / menu trigger (top-left) ──
    const showRarity = !elRestricted && annoCfg('showRarity', true) && entry && entry.rarity;
    if (showRarity || itemName) {
      const rarBadge = document.createElement('div');
      rarBadge.className = 'nph-scan-badge nph-scan-rarity';
      if (showRarity) {
        const rarBg = rarityColor(entry.rarity);
        rarBadge.style.cssText = baseBadge + `top:1px; left:1px; background:${rarBg}; cursor:pointer;`;
        rarBadge.textContent = 'r' + entry.rarity;
        rarBadge.title = 'Rarity ' + entry.rarity + ' — ' + rarityLabel(entry.rarity) + ' — click for menu';
      } else {
        // No rarity to show but we still need a menu trigger
        rarBadge.style.cssText = baseBadge + 'top:1px; left:1px; background:var(--nph-ui-bg); color:var(--nph-ui-text); border:1px solid var(--nph-ui-border); cursor:pointer;';
        rarBadge.textContent = '⋮';
        rarBadge.title = 'Item lookup menu';
      }
      if (itemName) {
        rarBadge.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          NPH.lookups?.toggleItemMenu(itemName, rarBadge, entry);
        });
      }
      wrapper.appendChild(rarBadge);
    }

    // ── Sale status dot (right, above price) ──
    if (!elRestricted && annoCfg('showSaleStatus', true) && entry && entry.saleStatus && entry.saleStatus.status && entry.saleStatus.status !== 'regular') {
      const status = entry.saleStatus.status.toUpperCase();
      const dot = document.createElement('div');
      dot.className = 'nph-scan-badge nph-scan-status';
      const sBg = status === 'ETS' ? 'var(--nph-items-sale-ets)' : 'var(--nph-items-sale-hts)';
      const tipParts = [status === 'ETS' ? 'Easy to Sell' : 'Hard to Sell'];
      if (entry.rarity) tipParts.push('Rarity ' + entry.rarity + ' — ' + rarityLabel(entry.rarity));
      dot.style.cssText = 'position:absolute; bottom:16px; right:2px; z-index:100; pointer-events:auto;'
        + `width:6px; height:6px; border-radius:50%; background:${sBg};`;
      dot.title = tipParts.join('\n');
      wrapper.appendChild(dot);
    }

    // ── SDB count badge (bottom-left) ──
    // Markup, styling, and click semantics are owned by NPH.sdb. We just
    // position the returned element and append it; nph-sdb's global handler
    // catches clicks before they reach us.
    if (annoCfg('showSdb', true) && itemName && NPH.sdb && typeof NPH.sdb.makeBadge === 'function') {
      const onSdbPage = window.location.pathname.startsWith('/safetydeposit');
      if (sdbCount > 0 && !onSdbPage) {
        // Pass the page's item art so a shift+click withdraw toast shows the
        // item (the SDB inventory cache is usually empty outside the panel).
        const sdbBadge = NPH.sdb.makeBadge({ name: itemName, qty: sdbCount });
        if (sdbBadge) {
          // Keep the nph-scan-badge class so clearAllBadges sweeps it.
          sdbBadge.classList.add('nph-scan-badge', 'nph-scan-sdb');
          // Page badges are tiny; override the default 10px down to match
          // the other badges in this row (rarity/price are 9px via baseBadge).
          sdbBadge.style.cssText += 'position:absolute; bottom:1px; left:1px;'
            + ' z-index:100; font-size:9px; padding:1px 4px;';
          wrapper.appendChild(sdbBadge);
        }
      }
    }
  }

  // ─── Annotations: Subscribe to scan events ─────────────────────────────────

  window.addEventListener('nph:items-scanned', (e) => {
    const { items } = e.detail;
    for (const item of items) {
      let wrapper = wrappers.get(item.element);
      if (!wrapper) {
        wrapper = createWrapper(item);
        wrappers.set(item.element, wrapper);
      }
      const sdbCount = getSDBCount(item.imageFile);
      renderBadges(wrapper, item.itemName, item.entry, sdbCount, item.element, item.restricted);
    }
  });

  // ─── Annotations: Init ─────────────────────────────────────────────────────

  buildSDBIndex();

})();
