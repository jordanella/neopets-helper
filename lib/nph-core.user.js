// ==UserScript==
// @name         Neopets Helper — Core
// @namespace    neopets-helper
// @version      1.0.0
// @description  Core framework: module system, settings, theme engine, UI utilities, and price API for Neopets
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/*
// @match        https://neopets.com/*
// @grant        none
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';

  if (window.NPH) return; // Already loaded

  const NPH_PREFIX = 'nph:';
  // Activity tracking entries (NPH.getEntry/setEntry) live under their own
  // namespace so an activity key can never collide with a structural store
  // (nph:settings, nph:activities, nph:bookmarks, nph:module:*, …).
  const STATUS_PREFIX = 'nph:status:';
  // Shared/detector caches (NPH.getCache/setCache), kept distinct from tracking
  // state and consumed by out-of-bundle modules via raw nph:cache:* keys.
  const CACHE_PREFIX = 'nph:cache:';
  const MODULE_PREFIX = 'nph:module:';
  const SETTINGS_KEY = 'nph:settings';

  const NPH = {};
  window.NPH = NPH;

  // ─── Version ────────────────────────────────────────────────────────────
  NPH.version = '2.6.0';

  // ─── Error Log ──────────────────────────────────────────────────────────
  // Captured errors from module init/destroy and ready callbacks.
  // Surfaced in the Modules settings tab so users can report issues.

  NPH.errors = [];

  NPH.logError = function (source, error) {
    const entry = {
      source: source,
      message: error?.message || String(error),
      stack: error?.stack || null,
      ts: Date.now(),
    };
    NPH.errors.push(entry);
    console.error(`[NPH] ${source}:`, error);
  };

  // ─── Ready Queue ────────────────────────────────────────────────────────
  // Scripts call NPH.ready(fn) to defer work until the library + renderer
  // are fully initialised. If already ready, fn fires on next microtask.
  // NPH.ready(fn, { requireRenderer: false }) fires as soon as the lib
  // is loaded (useful for registration-only scripts like detectors).

  let _libReady = false;
  let _rendererReady = false;
  const _readyQueue = [];

  function _flushReady() {
    for (let i = _readyQueue.length - 1; i >= 0; i--) {
      const entry = _readyQueue[i];
      const satisfied = entry.requireRenderer ? (_libReady && _rendererReady) : _libReady;
      if (satisfied) {
        _readyQueue.splice(i, 1);
        try { entry.fn(); }
        catch (e) { NPH.logError('ready callback', e); }
      }
    }
  }

  NPH.ready = function (fn, opts) {
    const requireRenderer = !opts || opts.requireRenderer !== false;
    const satisfied = requireRenderer ? (_libReady && _rendererReady) : _libReady;
    if (satisfied) {
      Promise.resolve().then(() => {
        try { fn(); }
        catch (e) { NPH.logError('ready callback', e); }
      });
    } else {
      _readyQueue.push({ fn, requireRenderer });
    }
  };

  // ─── Semver Helpers ──────────────────────────────────────────────────────
  // Minimal semver comparison for dependency checks.
  // Supports ">=1.2.0", "^2.0.0" (>=major, <next major), exact "1.0.0".

  function parseSemver(v) {
    const m = String(v).match(/^(\d+)\.(\d+)\.(\d+)/);
    return m ? [+m[1], +m[2], +m[3]] : [0, 0, 0];
  }

  function semverGte(version, required) {
    const v = parseSemver(version);
    const r = parseSemver(required);
    for (let i = 0; i < 3; i++) {
      if (v[i] > r[i]) return true;
      if (v[i] < r[i]) return false;
    }
    return true; // equal
  }

  function semverLt(version, required) {
    return !semverGte(version, required);
  }

  function semverSatisfies(version, constraint) {
    if (!constraint) return true;
    const c = String(constraint).trim();
    if (c.startsWith('>=')) return semverGte(version, c.slice(2));
    if (c.startsWith('^')) {
      const base = parseSemver(c.slice(1));
      const ceiling = [base[0] + 1, 0, 0].join('.');
      return semverGte(version, c.slice(1)) && semverLt(version, ceiling);
    }
    if (c.startsWith('>')) {
      const r = parseSemver(c.slice(1));
      const v = parseSemver(version);
      for (let i = 0; i < 3; i++) {
        if (v[i] > r[i]) return true;
        if (v[i] < r[i]) return false;
      }
      return false; // equal is not >
    }
    // Exact match
    return parseSemver(version).join('.') === parseSemver(c).join('.');
  }

  NPH.semverSatisfies = semverSatisfies;

  // ─── NST Utilities ───────────────────────────────────────────────────────

  NPH.getNST = function () {
    return new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  };

  NPH.getNSTDate = function () {
    const nst = NPH.getNST();
    const y = nst.getFullYear();
    const m = String(nst.getMonth() + 1).padStart(2, '0');
    const d = String(nst.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  // ─── Storage Layer ───────────────────────────────────────────────────────

  NPH.getEntry = function (key) {
    const raw = localStorage.getItem(STATUS_PREFIX + key);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
  };

  NPH.setEntry = function (key, entry) {
    localStorage.setItem(STATUS_PREFIX + key, JSON.stringify(entry));
    window.dispatchEvent(new CustomEvent('nph:update', { detail: { key, entry } }));
  };

  // ── Shared caches (nph:cache:*) ──
  // Distinct from tracking state: detector/shared caches (pet list, symol
  // timing, …) that out-of-bundle modules may also read via raw nph:cache:*.
  NPH.getCache = function (key) {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
  };

  NPH.setCache = function (key, value) {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(value));
  };

  // ─── IndexedDB Storage (NPH.db) ────────────────────────────────────────────
  // Async storage layer for growing collections (event logs, inventories, caches).
  // Modules declare stores in registerModule({ stores: [...] }). Core handles
  // schema creation/upgrades automatically.
  //
  // Usage:
  //   await NPH.db.put('random-events', { timestamp, url, type, message });
  //   await NPH.db.getAll('random-events', { index: 'timestamp', direction: 'prev', limit: 50 });
  //   await NPH.db.get('random-events', id);
  //   await NPH.db.delete('random-events', id);
  //   await NPH.db.clear('random-events');
  //   await NPH.db.count('random-events');

  const DB_NAME = 'nph';
  const DB_STORES_KEY = 'nph:db-stores'; // localStorage registry of known stores
  const _dbChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('nph-db') : null;
  const _dbListeners = []; // { store, fn } entries
  let _dbInstance = null;
  let _dbOpening = null;

  // Registry of store definitions: { name, keyPath, autoIncrement, indexes }
  function _getStoreRegistry() {
    try { return JSON.parse(localStorage.getItem(DB_STORES_KEY)) || {}; } catch { return {}; }
  }

  function _setStoreRegistry(registry) {
    localStorage.setItem(DB_STORES_KEY, JSON.stringify(registry));
  }

  // Register stores that a module needs. Called during registerModule().
  function _registerStores(stores) {
    if (!stores || !stores.length) return false;
    const registry = _getStoreRegistry();
    let changed = false;
    for (const def of stores) {
      const existing = registry[def.name];
      const entry = {
        name: def.name,
        keyPath: def.keyPath || 'id',
        autoIncrement: def.autoIncrement !== false,
        indexes: def.indexes || [],
      };
      // Check if store definition changed
      if (!existing || JSON.stringify(existing) !== JSON.stringify(entry)) {
        registry[def.name] = entry;
        changed = true;
      }
    }
    if (changed) {
      _setStoreRegistry(registry);
      // Invalidate cached DB connection so next access triggers upgrade
      if (_dbInstance) {
        _dbInstance.close();
        _dbInstance = null;
        _dbOpening = null;
      }
    }
    return changed;
  }

  // Drop store definitions from the registry. Used when a module is
  // disabled or its stores no longer apply. Does NOT delete the store
  // (or its data) from IndexedDB — re-enabling the module re-registers
  // the same name and the existing data is reachable again. The cached
  // DB connection stays valid because the live DB is a superset of the
  // shrunken registry; _openDB only forces an upgrade when the registry
  // claims a store the DB doesn't yet have.
  function _unregisterStores(stores) {
    if (!stores || !stores.length) return false;
    const registry = _getStoreRegistry();
    let changed = false;
    for (const def of stores) {
      if (registry[def.name]) {
        delete registry[def.name];
        changed = true;
      }
    }
    if (changed) _setStoreRegistry(registry);
    return changed;
  }

  // Open (or upgrade) the database based on the store registry.
  function _openDB() {
    // Validate the cached connection against the current registry. A
    // module that loads later (document-idle) may register new stores
    // *after* an earlier _openDB() call already resolved with the
    // pre-registration schema; in that case _registerStores' invalidation
    // raced against the in-flight open and the cached connection is
    // missing the new stores. Re-open so we pick up the upgrade.
    if (_dbInstance) {
      const registry = _getStoreRegistry();
      const allPresent = Object.keys(registry).every(function (n) {
        return _dbInstance.objectStoreNames.contains(n);
      });
      if (allPresent) return Promise.resolve(_dbInstance);
      _dbInstance.close();
      _dbInstance = null;
      _dbOpening = null;
    }
    if (_dbOpening) return _dbOpening;

    _dbOpening = new Promise(function (resolve, reject) {
      const registry = _getStoreRegistry();
      const storeNames = Object.keys(registry);

      // Wire onversionchange so a future upgrade in another tab can close
      // this connection instead of blocking. Without this, opening more
      // stores in tab A leaves tab B holding the old version forever.
      function attachVersionChange(db) {
        db.onversionchange = function () {
          db.close();
          if (_dbInstance === db) { _dbInstance = null; _dbOpening = null; }
          console.warn('[NPH] IndexedDB closed for upgrade by another tab');
        };
      }

      if (storeNames.length === 0) {
        // No stores declared yet — open at version 1 with no stores
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function () { /* nothing to create */ };
        req.onsuccess = function (e) { _dbInstance = e.target.result; attachVersionChange(_dbInstance); resolve(_dbInstance); };
        req.onerror = function (e) { _dbOpening = null; reject(e.target.error); };
        req.onblocked = function () {
          console.warn('[NPH] IndexedDB open blocked — close other Neopets tabs and reload.');
        };
        return;
      }

      // Determine if we need an upgrade by checking existing DB
      const probe = indexedDB.open(DB_NAME);
      probe.onsuccess = function (e) {
        const existing = e.target.result;
        const existingStores = Array.from(existing.objectStoreNames);
        const needsUpgrade = storeNames.some(function (name) {
          return !existingStores.includes(name);
        });

        if (!needsUpgrade) {
          // All stores exist — use this connection
          _dbInstance = existing;
          attachVersionChange(_dbInstance);
          resolve(_dbInstance);
          return;
        }

        // Need upgrade — close and reopen with version + 1
        const nextVersion = existing.version + 1;
        existing.close();

        const upgrade = indexedDB.open(DB_NAME, nextVersion);
        upgrade.onupgradeneeded = function (ev) {
          const db = ev.target.result;
          for (const name of storeNames) {
            if (db.objectStoreNames.contains(name)) continue;
            const def = registry[name];
            const store = db.createObjectStore(name, {
              keyPath: def.keyPath,
              autoIncrement: def.autoIncrement,
            });
            for (const idx of def.indexes) {
              const idxName = typeof idx === 'string' ? idx : idx.name;
              const idxKeyPath = typeof idx === 'string' ? idx : (idx.keyPath || idx.name);
              const idxOpts = typeof idx === 'string' ? {} : { unique: idx.unique || false, multiEntry: idx.multiEntry || false };
              if (!store.indexNames.contains(idxName)) {
                store.createIndex(idxName, idxKeyPath, idxOpts);
              }
            }
          }
        };
        upgrade.onsuccess = function (ev) { _dbInstance = ev.target.result; attachVersionChange(_dbInstance); resolve(_dbInstance); };
        upgrade.onerror = function (ev) { _dbOpening = null; reject(ev.target.error); };
        // Without this handler an upgrade blocked by another tab hangs
        // silently forever — every IDB caller awaits a promise that never
        // settles. Reject so callers see the failure and the user gets a
        // clear console message instead of a frozen UI.
        upgrade.onblocked = function () {
          console.error('[NPH] IndexedDB upgrade to v' + nextVersion
            + ' blocked by another tab. Close other Neopets tabs and reload.');
          _dbOpening = null;
          reject(new Error('IndexedDB upgrade blocked by another tab'));
        };
      };
      probe.onerror = function (e) { _dbOpening = null; reject(e.target.error); };
    });

    return _dbOpening;
  }

  function _notifyChange(storeName) {
    // Local listeners
    for (const entry of _dbListeners) {
      if (entry.store === storeName || entry.store === '*') {
        try { entry.fn(storeName); } catch (e) { /* ignore */ }
      }
    }
    // Cross-tab
    if (_dbChannel) {
      _dbChannel.postMessage({ type: 'db-update', store: storeName });
    }
  }

  // Cross-tab listener
  if (_dbChannel) {
    _dbChannel.onmessage = function (e) {
      if (e.data && e.data.type === 'db-update') {
        for (const entry of _dbListeners) {
          if (entry.store === e.data.store || entry.store === '*') {
            try { entry.fn(e.data.store); } catch (err) { /* ignore */ }
          }
        }
      }
    };
  }

  NPH.db = {
    // Register IndexedDB stores from framework-bundled lib files (events,
    // activities, etc.). Modules use `registerModule({ stores: [...] })`
    // instead — this is the lower-level path for libs that need their own
    // store without registering as a user-facing module. Same signature as
    // the internal `_registerStores`.
    defineStores: function (stores) { return _registerStores(stores); },

    // Insert or update a record. Returns the key.
    put: async function (storeName, record) {
      const db = await _openDB();
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.put(record);
        req.onsuccess = function () { _notifyChange(storeName); resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    },

    // Insert a record (fails if key exists). Returns the key.
    add: async function (storeName, record) {
      const db = await _openDB();
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.add(record);
        req.onsuccess = function () { _notifyChange(storeName); resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    },

    // Get a single record by primary key.
    get: async function (storeName, key) {
      const db = await _openDB();
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.get(key);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error); };
      });
    },

    // Get all records, optionally filtered by index/range/limit/direction.
    // Options: { index, range, limit, offset, direction ('next'|'prev') }
    getAll: async function (storeName, opts) {
      opts = opts || {};
      const db = await _openDB();
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const source = opts.index ? store.index(opts.index) : store;

        // Simple path: no offset, use getAll with range/limit
        if (!opts.offset && opts.direction !== 'prev') {
          const req = source.getAll(opts.range || null, opts.limit || undefined);
          req.onsuccess = function () { resolve(req.result); };
          req.onerror = function () { reject(req.error); };
          return;
        }

        // Cursor path: supports direction and offset
        const results = [];
        const direction = opts.direction || 'next';
        const limit = opts.limit || Infinity;
        const offset = opts.offset || 0;
        let skipped = 0;
        const req = source.openCursor(opts.range || null, direction);
        req.onsuccess = function (e) {
          const cursor = e.target.result;
          if (!cursor || results.length >= limit) { resolve(results); return; }
          if (skipped < offset) { skipped++; cursor.continue(); return; }
          results.push(cursor.value);
          cursor.continue();
        };
        req.onerror = function () { reject(req.error); };
      });
    },

    // Delete a record by primary key.
    delete: async function (storeName, key) {
      const db = await _openDB();
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.delete(key);
        req.onsuccess = function () { _notifyChange(storeName); resolve(); };
        req.onerror = function () { reject(req.error); };
      });
    },

    // Delete all records in a store.
    clear: async function (storeName) {
      const db = await _openDB();
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.clear();
        req.onsuccess = function () { _notifyChange(storeName); resolve(); };
        req.onerror = function () { reject(req.error); };
      });
    },

    // Count records in a store (optionally by index + range).
    count: async function (storeName, opts) {
      opts = opts || {};
      const db = await _openDB();
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const source = opts.index ? store.index(opts.index) : store;
        const req = source.count(opts.range || null);
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    },

    // Batch put multiple records in a single transaction. Returns array of keys.
    putMany: async function (storeName, records) {
      const db = await _openDB();
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const keys = [];
        for (const record of records) {
          const req = store.put(record);
          req.onsuccess = function () { keys.push(req.result); };
        }
        tx.oncomplete = function () { _notifyChange(storeName); resolve(keys); };
        tx.onerror = function () { reject(tx.error); };
      });
    },

    // Subscribe to changes on a store (or '*' for all). Returns unsubscribe fn.
    onChange: function (storeName, fn) {
      const entry = { store: storeName, fn: fn };
      _dbListeners.push(entry);
      return function () {
        const idx = _dbListeners.indexOf(entry);
        if (idx !== -1) _dbListeners.splice(idx, 1);
      };
    },

    // Query with index lookup + JS filter. Returns matching records.
    // Options:
    //   index:     string — index to query on (omit for primary key order)
    //   range:     IDBKeyRange — restrict the index range
    //   filter:    function(record) → bool — JS predicate applied after index lookup
    //   limit:     number — max records to return (applied after filter)
    //   offset:    number — skip this many matching records before collecting
    //   direction: 'next'|'prev' — cursor direction (default 'next')
    query: async function (storeName, opts) {
      opts = opts || {};
      const db = await _openDB();
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const source = opts.index ? store.index(opts.index) : store;
        const direction = opts.direction || 'next';
        const limit = opts.limit || Infinity;
        const offset = opts.offset || 0;
        const filter = opts.filter || null;
        const results = [];
        let skipped = 0;
        const req = source.openCursor(opts.range || null, direction);
        req.onsuccess = function (e) {
          const cursor = e.target.result;
          if (!cursor || results.length >= limit) { resolve(results); return; }
          if (filter && !filter(cursor.value)) { cursor.continue(); return; }
          if (skipped < offset) { skipped++; cursor.continue(); return; }
          results.push(cursor.value);
          cursor.continue();
        };
        req.onerror = function () { reject(req.error); };
      });
    },

    // Expose IDBKeyRange for building range queries
    range: typeof IDBKeyRange !== 'undefined' ? IDBKeyRange : null,
  };

  // Central Event Log (NPH.logEvent) and the `events` IDB store live in
  // lib/nph-events.user.js (concatenated immediately after this file by
  // bundle-framework.py). Activity storage functions (needsReset, getStatus, markDone,
  // markCompleted, markCooldown, markCooldownIfNotActive, incrementDaily)
  // are installed by lib/nph-activities.user.js.

  // ─── DOM Helpers ─────────────────────────────────────────────────────────

  NPH.hasText = function (text) {
    return document.body.innerText.includes(text);
  };

  NPH.hasImg = function (srcPart) {
    return !!document.querySelector(`img[src*="${srcPart}"]`);
  };

  NPH.hasButton = function (text) {
    const btns = document.querySelectorAll('.btn-single__2020');
    for (const btn of btns) {
      if (btn.textContent.includes(text)) return true;
    }
    return false;
  };

  NPH.observeFor = function (checkFn, callback) {
    if (checkFn()) { callback(); return; }
    const observer = new MutationObserver(() => {
      if (checkFn()) { callback(); observer.disconnect(); }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  };

  // ─── NPH.dom — realm-aware DOM helpers ───────────────────────────────────
  // Shared toolkit for module authors. All helpers accept an optional
  // `win` (or root document) so they work inside hidden iframes too.

  NPH.dom = {};

  // Wait for a selector to match (and optionally satisfy a predicate) using
  // MutationObserver. Resolves immediately if already present.
  //   opts.root      — element to observe (default: doc.body)
  //   opts.doc       — document to query against (default: window.document)
  //   opts.timeout   — ms before rejection (default: 10000; 0 = never)
  //   opts.predicate — extra check `(el) => bool`; element must also pass it
  NPH.dom.waitFor = function (selector, opts) {
    opts = opts || {};
    const doc = opts.doc || document;
    const root = opts.root || doc.body || doc.documentElement;
    const timeout = opts.timeout != null ? opts.timeout : 10000;
    const predicate = opts.predicate;
    function find() {
      const el = doc.querySelector(selector);
      if (!el) return null;
      if (predicate && !predicate(el)) return null;
      return el;
    }
    return new Promise((resolve, reject) => {
      const initial = find();
      if (initial) { resolve(initial); return; }
      const win = (doc.defaultView) || window;
      const Obs = win.MutationObserver || MutationObserver;
      let timer = null;
      const observer = new Obs(() => {
        const hit = find();
        if (hit) {
          observer.disconnect();
          if (timer) clearTimeout(timer);
          resolve(hit);
        }
      });
      observer.observe(root, { childList: true, subtree: true });
      if (timeout > 0) {
        timer = setTimeout(() => {
          observer.disconnect();
          reject(new Error('NPH.dom.waitFor: timeout for ' + selector));
        }, timeout);
      }
    });
  };

  // Wait for a Vue/React-style SPA root to actually mount. Polls because the
  // proof-of-mount markers are JS properties (window.app, root.__vue_app__)
  // that MutationObserver can't see. After mount, optionally waits for a
  // body-content marker to appear; emptyAfterMs lets callers resolve early
  // with `{ empty: true }` when mount succeeded but no rows hydrated.
  //   opts.appSelector  — root element selector (required, e.g. '#sdb-vue-app')
  //   opts.globalProp   — window prop that mount registers (default 'app';
  //                       pass null/'' to skip the window check)
  //   opts.appProp      — JS prop attached to the root by mount
  //                       (default '__vue_app__'; pass null/'' to skip)
  //   opts.readyMarker  — extra selector that must exist post-mount
  //   opts.timeout      — overall budget in ms (default 15000)
  //   opts.emptyAfterMs — if readyMarker still missing this long after mount,
  //                       resolve `{ empty: true }` instead of timing out
  NPH.dom.waitForMount = function (doc, opts) {
    doc = doc || document;
    opts = opts || {};
    const appSelector = opts.appSelector;
    if (!appSelector) return Promise.reject(new Error('NPH.dom.waitForMount: appSelector required'));
    const globalProp = opts.globalProp !== undefined ? opts.globalProp : 'app';
    const appProp = opts.appProp !== undefined ? opts.appProp : '__vue_app__';
    const readyMarker = opts.readyMarker || '';
    const timeout = opts.timeout != null ? opts.timeout : 15000;
    const emptyAfterMs = opts.emptyAfterMs != null ? opts.emptyAfterMs : 0;
    return new Promise((resolve, reject) => {
      const start = Date.now();
      let mountedAt = 0;
      const tick = () => {
        const now = Date.now();
        if (now - start > timeout) {
          reject(new Error('NPH.dom.waitForMount: timeout for ' + appSelector));
          return;
        }
        const win = doc.defaultView;
        const root = doc.querySelector(appSelector);
        const globalOk = !globalProp || !!(win && win[globalProp]);
        const appOk = !appProp || !!(root && root[appProp]);
        const mounted = !!(root && globalOk && appOk);
        if (mounted) {
          if (!mountedAt) mountedAt = now;
          const marker = readyMarker ? doc.querySelector(readyMarker) : true;
          if (marker) {
            const settle = () => resolve({ root, win, ready: true, empty: false });
            if (win && typeof win.requestAnimationFrame === 'function') {
              win.requestAnimationFrame(settle);
            } else {
              settle();
            }
            return;
          }
          if (emptyAfterMs && (now - mountedAt) > emptyAfterMs) {
            resolve({ root, win, ready: false, empty: true });
            return;
          }
        }
        setTimeout(tick, 50);
      };
      tick();
    });
  };

  // Re-run `init` whenever a Vue/SPA re-render destroys our injection but
  // leaves the underlying page marker in place. Used for tab switches where
  // the framework swaps subtrees without a navigation event. Returns the
  // MutationObserver so callers can disconnect on teardown.
  //   opts.root      — element to observe (required)
  //   opts.marker    — selector that proves the host page area exists
  //   opts.injection — selector that proves our content is present
  //   opts.init      — function to call when marker exists but injection doesn't
  //   opts.doc       — document for querying (default: window.document)
  NPH.dom.guardReinit = function (opts) {
    opts = opts || {};
    const root = opts.root;
    const marker = opts.marker;
    const injection = opts.injection;
    const init = opts.init;
    if (!root || !marker || !injection || typeof init !== 'function') {
      throw new Error('NPH.dom.guardReinit: root, marker, injection, init all required');
    }
    const doc = opts.doc || (root.ownerDocument) || document;
    const win = doc.defaultView || window;
    const Obs = win.MutationObserver || MutationObserver;
    const observer = new Obs(() => {
      if (doc.querySelector(marker) && !doc.querySelector(injection)) {
        init();
      }
    });
    observer.observe(root, { childList: true, subtree: true });
    return observer;
  };

  // Drive a v-model input/select/textarea by going through the prototype's
  // native value setter — Vue/React track this path, but a direct `el.value
  // = x` assignment can bypass their reactivity. Realm-aware: pulls the
  // setter from the iframe's own constructor so it matches the element.
  NPH.dom.setNativeValue = function (el, value, win) {
    const w = win || (el && el.ownerDocument && el.ownerDocument.defaultView) || window;
    try {
      const protoOf = (Ctor) => Ctor && Ctor.prototype;
      const proto =
        (w.HTMLInputElement && el instanceof w.HTMLInputElement)       ? protoOf(w.HTMLInputElement)
      : (w.HTMLSelectElement && el instanceof w.HTMLSelectElement)     ? protoOf(w.HTMLSelectElement)
      : (w.HTMLTextAreaElement && el instanceof w.HTMLTextAreaElement) ? protoOf(w.HTMLTextAreaElement)
      : null;
      if (proto) {
        const desc = Object.getOwnPropertyDescriptor(proto, 'value');
        if (desc && desc.set) { desc.set.call(el, value); return; }
      }
    } catch {}
    el.value = value;
  };

  // Realm-aware bubbling event dispatch. Use the iframe's own Event ctor so
  // event instanceof checks inside the iframe pass cleanly.
  NPH.dom.fireEvent = function (el, type, win) {
    const w = win || (el && el.ownerDocument && el.ownerDocument.defaultView) || window;
    try { el.dispatchEvent(new w.Event(type, { bubbles: true })); }
    catch { el.dispatchEvent(new Event(type, { bubbles: true })); }
  };

  // Visibility check that handles `position: fixed` (where offsetParent is
  // null even for fully-visible nodes — modal overlays, teleported popups).
  // Checks computed display/visibility AND that the box has non-zero area.
  NPH.dom.isVisibleIn = function (el, win) {
    if (!el || !el.isConnected) return false;
    const w = win || (el.ownerDocument && el.ownerDocument.defaultView) || window;
    try {
      const cs = w.getComputedStyle(el);
      if (cs.display === 'none') return false;
      if (cs.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return false;
      return true;
    } catch { return el.isConnected; }
  };

  // ─── Notification System ──────────────────────────────────────────────────
  // Persistent notification log with cross-tab sync and toast display.
  //
  // Modules call NPH.notify() to record events. Entries are persisted to
  // localStorage so they survive navigation and can be reviewed later.
  // Toasts are tab-local; the log is global across all open tabs.
  //
  // Usage:
  //   NPH.notify('Caught a Titanic Giant Squid!', { type: 'success', source: 'fishing' })
  //   NPH.notify('SDB updated: +5 items', { silent: true, source: 'sdb-tracker' })
  //   NPH.notify('Copied!', { ephemeral: true })
  //
  // Types: 'info' (default), 'success', 'warning', 'error'
  // Options:
  //   source:    string — module id (for grouping/filtering in the log)
  //   group:     string — group label for batching toasts (e.g. section name)
  //   duration:  number — toast display ms (default 6000, 0 = persistent until dismissed)
  //   silent:    bool   — log only, no toast (default false)
  //   ephemeral: bool   — toast only, not logged (default false). Tab-local.
  //   dedupe:    string — deduplication key; if same key is pending, skip
  //   url:       string — makes the entry clickable (navigates on click)
  //   icon:      string — short prefix for the log entry (emoji or char)
  //   detail:    string — expandable detail text (shown in log, not in toast)
  //   sticky:    bool   — stays in log until manually dismissed (never auto-pruned)
  //   actions:   array  — [{ label, url }] action buttons shown in the log panel

  // ─── Notification Stubs ───────────────────────────────────────────────────
  // Thin stubs that queue messages/listeners until nph-notifications.user.js
  // loads and replaces them with the real implementation.
  //
  // For live entries (opts.state set), the stub returns a deferred handle
  // that buffers .update()/.cancel()/.dismiss()/.onCancel() calls. When the
  // lib's queue flush creates the real handle, it calls deferred._bind(real)
  // to replay the buffered calls onto the real handle.

  var LIVE_STATE_NAMES = { queued: 1, running: 1, success: 1, error: 1 };

  NPH.notifications = [];
  NPH._notifyQueue = [];
  NPH._notifyListeners = [];

  function _createDeferredHandle() {
    var buffered = [];
    var real = null;
    var deferred = {
      id: null,
      update: function (p) { if (real) real.update(p); else buffered.push(['update', [p]]); },
      cancel: function (r) { if (real) real.cancel(r); else buffered.push(['cancel', [r]]); },
      dismiss: function () { if (real) real.dismiss(); else buffered.push(['dismiss', []]); },
      onCancel: function (fn) { if (real) real.onCancel(fn); else buffered.push(['onCancel', [fn]]); },
      _bind: function (h) {
        real = h;
        deferred.id = h.id;
        for (var i = 0; i < buffered.length; i++) {
          var b = buffered[i];
          try { h[b[0]].apply(h, b[1]); } catch (e) { /* ignore */ }
        }
        buffered.length = 0;
      },
    };
    return deferred;
  }

  NPH.notify = function (message, opts) {
    opts = opts || {};
    var isLive = opts.state && LIVE_STATE_NAMES[opts.state] === 1;
    if (!isLive) {
      NPH._notifyQueue.push({ message: message, opts: opts });
      return null;
    }
    var deferred = _createDeferredHandle();
    NPH._notifyQueue.push({ message: message, opts: opts, deferred: deferred });
    return deferred;
  };

  NPH.onNotify = function (fn) {
    NPH._notifyListeners.push(fn);
  };

  // ─── UI Provider System ───────────────────────────────────────────────────
  // Modules register UI providers to supply data for the sidebar/bar menu,
  // settings tabs, and modal panels. The tracker module is the primary provider.

  const _uiProviders = [];
  const _settingsTabProviders = [];

  NPH.registerUIProvider = function (provider) {
    _uiProviders.push(provider);
  };

  NPH.registerSettingsTab = function (tabDef) {
    // tabDef: { id, label, order, render(panel, data), bind(panel, data) }
    _settingsTabProviders.push(tabDef);
    _settingsTabProviders.sort((a, b) => (a.order || 50) - (b.order || 50));
  };

  // ─── Bar Action Registry ─────────────────────────────────────────────────
  // Modules register entries that the renderer paints into the bottom bar
  // (right-hand cluster, between the spacer and the NST clock). The default
  // theme registers Activities/Shops/Games/Events/Settings on init; modules
  // can slot in before/between/after using `order` (lower = further left).
  //
  // Action def:
  //   id:      string — unique; used as data-bar-action attribute + dedup key
  //   label:   string — visible button text
  //   order:   number — sort order (default 100). Built-ins use 200..240,
  //                     leaving 0..199 for "left of Activities" and 250+ for
  //                     "right of Settings".
  //   onClick: function(event) — invoked on click
  //   title:   string — optional tooltip
  //   icon:    string — optional. An emoji/glyph (e.g. '⚙') OR an image URL
  //                     (matched by /^(https?:|data:|\/)/). When set the renderer
  //                     draws the icon before the label; a URL renders as <img>,
  //                     anything else as glyph text. `label` is still required
  //                     and is used for the tooltip + aria-label.
  //   display: string — optional. How the action renders on the bar:
  //                     'icon'      — LARGER icon, no visible text (label kept
  //                                   as title + aria-label for a11y).
  //                     'icon-text' — icon + visible text label (current size).
  //                     'text'      — text label only, no icon.
  //                     When unset, defaults to 'icon-text' if `icon` is set,
  //                     else 'text'. The default renderer resolves this via
  //                     NPH.ui.resolveBarActionDisplay.
  //   iconOnly: bool  — DEPRECATED, kept for back-compat. Equivalent to
  //                     display:'icon' — hides the text label and shows the icon
  //                     alone, exposing `label` via title + aria-label. Prefer
  //                     `display:'icon'`. Ignored if `display` is set.
  //   badge:   bool   — if true, the renderer emits a sibling
  //                     `<span class="nph-notify-badge" data-bar-badge="<id>">`
  //                     that the registering module can update with a count.
  //                     The overlay anchors to the action box, so it sits over
  //                     the icon when iconOnly.
  //   contextMenu: [{ label, onClick(event) }, '---' (separator), ...]
  //                     — optional. If provided, right-clicking the bar item
  //                     opens this menu instead of the browser's default.

  const _barActions = [];

  function _sortBarActions() {
    _barActions.sort((a, b) => (a.order || 100) - (b.order || 100));
  }

  // Coalesce bursts of menu re-renders into a single paint. A catalog re-seed
  // (plan 09) fires ~70 `nph:update`s in one tick; without debouncing each one
  // would trigger a full buildMenuData() + innerHTML rebuild. We schedule one
  // render on the next animation frame (fallback setTimeout 0) and collapse all
  // requests in between into that single frame. Single-update latency stays
  // imperceptible (one rAF ≈ <16ms) and a final render is ALWAYS guaranteed
  // after any burst: the flag is only cleared inside the scheduled callback,
  // which itself does the paint — so the last requester in a tick still lands a
  // render. Public caller behavior is unchanged; only the timing is batched.
  var _rerenderMenuPending = false;

  function _doRerenderMenu() {
    if (NPH.renderer && _uiProviders.length > 0 && _uiProviders[0].getMenuData) {
      try { NPH.renderer.renderMenu(_uiProviders[0].getMenuData()); }
      catch (e) { NPH.logError('renderMenu', e); }
    }
  }

  function _rerenderMenu() {
    if (_rerenderMenuPending) return;
    _rerenderMenuPending = true;
    var schedule = (typeof requestAnimationFrame === 'function')
      ? requestAnimationFrame
      : function (cb) { return setTimeout(cb, 0); };
    schedule(function () {
      _rerenderMenuPending = false;
      _doRerenderMenu();
    });
  }

  NPH.registerBarAction = function (def) {
    if (!def || !def.id || !def.label || typeof def.onClick !== 'function') {
      NPH.logError('registerBarAction', new Error('def needs { id, label, onClick }'));
      return;
    }
    // De-dupe by id — a re-register replaces the existing entry. Lets a
    // module update its action def without leaking duplicates if its init
    // runs more than once (defensive; modules normally only init once).
    const existing = _barActions.findIndex(a => a.id === def.id);
    if (existing >= 0) _barActions.splice(existing, 1);
    _barActions.push(def);
    _sortBarActions();
    _rerenderMenu();
  };

  NPH.unregisterBarAction = function (id) {
    const i = _barActions.findIndex(a => a.id === id);
    if (i < 0) return;
    _barActions.splice(i, 1);
    _rerenderMenu();
  };

  NPH.getBarActions = function () { return _barActions.slice(); };

  // ─── Same-Origin Page Fetch ───────────────────────────────────────────────
  // Generic helper for modules that need to scrape another Neopets page
  // out-of-band (poll an inbox, follow a link, post a form). Same-origin
  // so plain fetch() works — no GM_xmlhttpRequest indirection needed, and
  // the browser sends the user's session cookie automatically.
  //
  // opts: { method='GET', body, headers, asDoc=true (parse as Document),
  //         referrer, referrerPolicy }
  // `referrer` and `referrerPolicy` are forwarded to fetch() so callers
  // can spoof the page-of-origin for endpoints that gate on Referer
  // (e.g. /process_neomessages.phtml rejects with "directed from the
  // wrong place" when Referer isn't a compose URL).
  // Returns: Promise<Document | string>. Rejects on non-2xx. Caller's
  // responsibility to detect login/PIN walls inside the parsed body.
  NPH.fetchPage = function (url, opts) {
    opts = opts || {};
    const method = opts.method || 'GET';
    const init = {
      method: method,
      credentials: 'same-origin',
      headers: opts.headers || {},
    };
    if (opts.referrer !== undefined) init.referrer = opts.referrer;
    if (opts.referrerPolicy !== undefined) init.referrerPolicy = opts.referrerPolicy;
    if (opts.body !== undefined) {
      // URLSearchParams stringifies cleanly and sets the right content
      // type when the caller passes a plain object.
      if (opts.body instanceof URLSearchParams || typeof opts.body === 'string') {
        init.body = opts.body;
        if (!init.headers['Content-Type']) {
          init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
        }
      } else {
        init.body = new URLSearchParams(opts.body);
        init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
      }
    }
    return fetch(url, init).then(function (res) {
      if (!res.ok) throw new Error('fetchPage ' + url + ' → ' + res.status);
      return res.text().then(function (text) {
        if (opts.asDoc === false) return text;
        return new DOMParser().parseFromString(text, 'text/html');
      });
    });
  };

  // ─── Misc Helpers ────────────────────────────────────────────────────────
  // Pure helpers used across the framework. Kept in core because lib/nph-ui
  // and lib/nph-search call formatNP — moving it into the items module would
  // force the framework bundle to depend on a separately-installed userscript.
  // Item-specific helpers (isCachedPriceFresh, itemdb fetch, IDB store reg)
  // live in main/modules/nph-items.user.js — the framework stays @grant none
  // and ships zero cross-site URLs.

  NPH.formatNP = function (n) {
    // Defensive: null/undefined/NaN come through for items with no
    // tradable price (item.price === null on itemdb). Render an em-dash
    // rather than crashing — callers don't all guard before passing.
    if (n == null || typeof n !== 'number' || !isFinite(n)) return '— NP';
    return n.toLocaleString() + ' NP';
  };

  NPH.daysBetween = function (dateA, dateB) {
    const a = new Date(dateA);
    const b = new Date(dateB);
    return Math.abs(Math.round((b - a) / (1000 * 60 * 60 * 24)));
  };

  // ─── Module Registration ─────────────────────────────────────────────────

  // Preserve install timestamp across re-registers (each page load triggers a
  // fresh registerModule call). Read any prior manifest and reuse its
  // dateAdded; for brand-new modules, stamp now.
  function getExistingDateAdded(id) {
    const raw = localStorage.getItem(MODULE_PREFIX + id);
    if (raw) {
      try {
        const existing = JSON.parse(raw);
        if (existing && typeof existing.dateAdded === 'number') return existing.dateAdded;
      } catch { /* fall through */ }
    }
    return Date.now();
  }

  /**
   * Register a module with NPH. Writes a manifest entry to localStorage under
   * `nph:module:<id>` and dispatches `nph:register` so the internal registry
   * picks it up.
   *
   * Manifest shape (per-module, persisted in localStorage):
   *   id:             string    — unique module id
   *   name:           string    — human-readable name
   *   description:    string    — short description (shown on module card)
   *   version:        string    — module semver, e.g. "1.2.0"
   *   author:         string
   *   category:       string    — legacy single-tag (helper/enhancement/...)
   *   tags:           string[]  — additive categorization; includes category
   *   config:         FieldDef[]— per-module settings schema (toggles, etc.)
   *   defaultEnabled: boolean   — initial enabled state for new installs
   *   keys:           string[]  — declared localStorage keys owned by module
   *   keyPrefixes:    string[]  — declared per-item key PREFIX families owned
   *                               by module (e.g. 'nph:sdb-'); a key matches if
   *                               it startsWith any entry
   *   requires:       Requires? — dependency schema (see below)
   *   data:           any?      — opaque module-supplied metadata
   *   stores:         StoreDef[]?— optional IndexedDB stores (internal path)
   *   dateAdded:      number    — unix ms of first registration (preserved)
   *   lastSeen:       number    — unix ms of most recent registration
   *
   * `requires` shape (all fields optional):
   *   lib:     string         — semver constraint on the framework (NPH.version)
   *   modules: (string | { id: string, version?: string })[]
   *                           — dependency list; string is shorthand for id-only,
   *                             object form adds an optional version constraint
   *
   * Constraint syntax handled by NPH.semverSatisfies: ">=x.y.z", "^x.y.z",
   * ">x.y.z", or exact "x.y.z".
   */
  NPH.registerModule = function (def) {
    // Build tags: include explicit tags + legacy category for backward compat
    const tags = def.tags ? def.tags.slice() : [];
    if (def.category && !tags.includes(def.category)) tags.push(def.category);
    const manifest = {
      id: def.id,
      name: def.name,
      description: def.description || '',
      version: def.version || '0.0.0',
      author: def.author || '',
      category: def.category || 'helper',
      tags: tags,
      config: def.config || [],
      defaultEnabled: def.defaultEnabled !== false,
      builtin: def.builtin === true,
      keys: def.keys || [],
      // Per-item PREFIX families this module owns (e.g. 'nph:sdb-'). A key is
      // attributed to the module if it exactly matches a `keys` entry OR
      // startsWith any `keyPrefixes` entry. See NPH.core.data ownership model.
      keyPrefixes: def.keyPrefixes || [],
      requires: def.requires || null,
      data: def.data || null,
      dateAdded: getExistingDateAdded(def.id),
      lastSeen: Date.now(),
    };
    localStorage.setItem(MODULE_PREFIX + def.id, JSON.stringify(manifest));
    window.dispatchEvent(new CustomEvent('nph:register', { detail: def }));
  };

  NPH.isModuleEnabled = function (id) {
    try {
      const settings = JSON.parse(localStorage.getItem(SETTINGS_KEY));
      const explicit = settings?.moduleEnabled?.[id];
      if (explicit !== undefined) return explicit;
    } catch { /* fall through */ }
    const raw = localStorage.getItem(MODULE_PREFIX + id);
    if (raw) {
      try { return JSON.parse(raw).defaultEnabled !== false; } catch { /* fall through */ }
    }
    return true;
  };

  // Item registry, category registry, buildMenuSections, and item override
  // helpers are installed by nph-tracker.user.js onto window.NPH.
  //
  // ─── Renderer Interface ──────────────────────────────────────────────────
  // Theme scripts implement this interface and register via NPH.setRenderer().
  // Core calls these methods with computed data — themes handle all DOM/CSS.

  NPH.renderer = null;

  NPH.setRenderer = function (impl) {
    // Never render the theme UI inside iframes (e.g. floating windows)
    if (window.self !== window.top) return;

    const required = ['init', 'renderMenu', 'renderSettings', 'renderActivities', 'renderShops', 'renderGames', 'showToast', 'dismissToast'];
    for (const method of required) {
      if (typeof impl[method] !== 'function') {
        console.error(`[NPH] Renderer missing required method: ${method}`);
        return;
      }
    }
    NPH.renderer = impl;
    window.dispatchEvent(new CustomEvent('nph:renderer-set'));
  };

  // ─── UI Stubs ───────────────────────────────────────────────────────────
  // Provided by nph-ui.user.js. Empty objects prevent errors if code
  // references them before the UI module loads.

  NPH.themeBase = NPH.themeBase || {};
  NPH.ui = NPH.ui || {};

  // ─── Settings ──────────────────────────────────────────────────────────────

  const DEFAULT_SETTINGS = {
    itemOverrides: {},
    customCategories: {},
    sectionOverrides: {},   // { sectionId: { label, order } } — overrides for built-in sections
    theme: 'light',
    // Theme-aware (auto-detect the live Neopets theme) defaults ON, matching
    // the default 'light' preset's `themeAware: true`. A fresh install /
    // post-clear / factory-reset state therefore auto-detects + applies the
    // Neopets theme (see TB.installNavTopObserver / TB.applyTheme) rather than
    // landing with theme-aware off.
    autoDetectTheme: true,
    // Last successful auto-detect sample. Persisted so we don't re-run
    // detection on every page load — only when the user toggles auto-detect
    // ON or changes their Neopets theme in preferences. Empty object = never
    // detected.
    detectedVars: {},
    varOverrides: {},
    customCSS: '',
    moduleEnabled: {},
    moduleSettings: {},
    notifications: true,
    siteMods: {}            // { siteModId: bool } — opt-in page tweaks (Appearance)
  };

  function loadSettings() {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    try {
      const s = JSON.parse(raw);
      return {
        itemOverrides: s.itemOverrides || {},
        customCategories: s.customCategories || {},
        sectionOverrides: s.sectionOverrides || {},
        theme: s.theme || 'light',
        // Default ON when the key is absent (fresh-ish saved object) so the
        // theme-aware default matches DEFAULT_SETTINGS / the default preset's
        // themeAware; only an explicit `false` keeps it off.
        autoDetectTheme: s.autoDetectTheme !== false,
        detectedVars: s.detectedVars || {},
        varOverrides: s.varOverrides || {},
        customCSS: s.customCSS || '',
        moduleEnabled: s.moduleEnabled || {},
        moduleSettings: s.moduleSettings || {},
        notifications: s.notifications !== false,
        siteMods: s.siteMods || {}
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings(settings) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }

  let currentSettings = loadSettings();

  // ─── Module Registry ───────────────────────────────────────────────────────

  const activeModules = new Map();
  const knownModules = new Map();

  function loadKnownModules() {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k.startsWith(MODULE_PREFIX)) {
        try {
          const manifest = JSON.parse(localStorage.getItem(k));
          // Backfill tags from category for old manifests written before tags existed
          if (!manifest.tags) {
            manifest.tags = manifest.category ? [manifest.category] : [];
          }
          if (!manifest.config) manifest.config = [];
          // Backfill dateAdded for manifests written before this field existed.
          // lastSeen is the best proxy we have; fall back to now if missing too.
          if (typeof manifest.dateAdded !== 'number') {
            manifest.dateAdded = typeof manifest.lastSeen === 'number' ? manifest.lastSeen : Date.now();
            localStorage.setItem(k, JSON.stringify(manifest));
          }
          knownModules.set(manifest.id, manifest);
        } catch { /* ignore corrupt entries */ }
      }
    }
  }

  function isModuleEnabled(id) {
    const explicit = currentSettings.moduleEnabled[id];
    const manifest = knownModules.get(id) || activeModules.get(id)?.def;
    return explicit !== undefined ? explicit : (manifest?.defaultEnabled !== false);
  }

  function createAPI(moduleId) {
    return {
      storage: {
        getEntry: (k) => NPH.getEntry(k),
        setEntry: (k, v) => NPH.setEntry(k, v),
        getCache: (k) => NPH.getCache(k),
        setCache: (k, v) => NPH.setCache(k, v),
        markCompleted: (k, d) => NPH.activities.markCompleted(k, d),
        markCooldown: (k, ms, d) => NPH.activities.markCooldown(k, ms, d),
        getStatus: (e) => NPH.activities.getStatus(e),
        needsReset: (e) => NPH.activities.needsReset(e),
        getNST: () => NPH.getNST(),
      },
      db: NPH.db,
      settings: {
        get(key) {
          const ms = currentSettings.moduleSettings[moduleId];
          return ms ? ms[key] : undefined;
        },
        set(key, value) {
          if (!currentSettings.moduleSettings[moduleId]) {
            currentSettings.moduleSettings[moduleId] = {};
          }
          currentSettings.moduleSettings[moduleId][key] = value;
          saveSettings(currentSettings);
        }
      },
    };
  }

  // ─── Deferred Init / Dependency Graph ────────────────────────────────────
  // A module's `def.init(api)` is only called once every entry in its
  // `requires.modules` list is (a) registered, (b) enabled, and (c) already
  // initialized. Modules whose deps are not yet satisfied sit in
  // `_pendingInit` and get re-checked by `_drainPending()` after any state
  // change (new registration, enable, disable). Cycles are detected on
  // every drain pass via DFS; cycle members are parked in `_brokenCycles`
  // and not retried.
  //
  // Public surface:
  //   NPH.whenModulesReady(deps, fn)  — ad-hoc gate for code outside
  //                                      registerModule (e.g. helper scripts
  //                                      that don't own a module).

  const _pendingInit = new Set();        // module ids waiting on deps
  const _brokenCycles = new Set();       // module ids parked due to a cycle
  const _moduleReadyListeners = [];      // { deps, fn } for NPH.whenModulesReady
  let _drainScheduled = false;

  // Drains run on a microtask. This matters because a module's IIFE
  // typically does its NPH.<name> = {...} API setup *after* calling
  // NPH.registerModule(...). If we drained synchronously inside the
  // register listener, a dependent module's init would fire before the
  // upstream module had finished publishing its API surface.
  function _scheduleDrain() {
    if (_drainScheduled) return;
    _drainScheduled = true;
    queueMicrotask(() => {
      _drainScheduled = false;
      _drainPending();
    });
  }

  function _depReason(depId, version) {
    const record = activeModules.get(depId);
    if (!record) return { ok: false, reason: 'module_missing', depId };
    if (!isModuleEnabled(depId)) return { ok: false, reason: 'module_disabled', depId };
    if (!record.initialized) return { ok: false, reason: 'module_pending', depId };
    if (version && !semverSatisfies(record.def.version || '0.0.0', version)) {
      return { ok: false, reason: 'module_version', depId };
    }
    return { ok: true };
  }

  function _depsSatisfied(def) {
    const req = def.requires;
    if (!req) return { ok: true };
    if (req.lib && !semverSatisfies(NPH.version, req.lib)) {
      return { ok: false, reason: 'lib' };
    }
    if (Array.isArray(req.modules)) {
      for (const dep of req.modules) {
        const depId = typeof dep === 'string' ? dep : dep.id;
        const depVersion = typeof dep === 'string' ? null : dep.version;
        const r = _depReason(depId, depVersion);
        if (!r.ok) return r;
      }
    }
    return { ok: true };
  }

  // DFS through `requires.modules` starting at `id`. Returns the cycle chain
  // (array of ids ending where it started) if one is found, or null.
  function _detectCycle(id, chain, visited) {
    chain = chain || [id];
    visited = visited || new Set([id]);
    const record = activeModules.get(id) || { def: knownModules.get(id) };
    const req = record?.def?.requires;
    if (!req || !Array.isArray(req.modules)) return null;
    for (const dep of req.modules) {
      const depId = typeof dep === 'string' ? dep : dep.id;
      if (depId === chain[0]) return chain.concat(depId);
      if (visited.has(depId)) continue;
      visited.add(depId);
      const found = _detectCycle(depId, chain.concat(depId), visited);
      if (found) return found;
    }
    return null;
  }

  // Attempt to init one module. Returns true if state advanced (initialized
  // or not-applicable); false if it remains pending.
  //
  // A module with no `def.init` is treated as implicitly initialized — its
  // API surface is built synchronously in its IIFE, so by the time the
  // microtask-deferred drain runs it is fully published. Modules with
  // `def.init` only initialize once their declared deps are themselves
  // initialized.
  function _tryInitModule(id) {
    if (_brokenCycles.has(id)) return false;
    const record = activeModules.get(id);
    if (!record) return false;
    if (record.initialized) return true;
    if (!isModuleEnabled(record.def.id)) {
      _pendingInit.delete(id);
      return true;
    }
    const check = _depsSatisfied(record.def);
    if (!check.ok) {
      _pendingInit.add(id);
      return false;
    }
    _pendingInit.delete(id);
    if (record.def.init) {
      try {
        record.def.init(record.api);
      } catch (e) {
        NPH.logError(`module:${id}:init`, e);
      }
    }
    record.initialized = true;
    window.dispatchEvent(new CustomEvent('nph:module-initialized', { detail: { id } }));
    return true;
  }

  // Re-evaluate every pending module until a pass produces no change.
  // After modules settle, fire any `whenModulesReady` listeners that are
  // now satisfied.
  function _drainPending() {
    let changed = true;
    while (changed) {
      changed = false;
      for (const id of [..._pendingInit]) {
        if (_tryInitModule(id)) changed = true;
      }
    }
    // Anything still pending — check for cycles. We only flag a cycle once;
    // members are removed from the pending set and parked in _brokenCycles.
    for (const id of [..._pendingInit]) {
      const cycle = _detectCycle(id);
      if (cycle) {
        const members = new Set(cycle);
        for (const memberId of members) {
          _brokenCycles.add(memberId);
          _pendingInit.delete(memberId);
        }
        NPH.logError(
          `module:${id}:dependency_cycle`,
          new Error(`Dependency cycle detected: ${cycle.join(' → ')}`)
        );
      }
    }
    _runModuleReadyListeners();
  }

  function _runModuleReadyListeners() {
    for (let i = _moduleReadyListeners.length - 1; i >= 0; i--) {
      const entry = _moduleReadyListeners[i];
      const allReady = entry.deps.every(depId => {
        const r = activeModules.get(depId);
        return r && r.initialized && isModuleEnabled(depId);
      });
      if (allReady) {
        _moduleReadyListeners.splice(i, 1);
        try { entry.fn(); }
        catch (e) { NPH.logError('whenModulesReady callback', e); }
      }
    }
  }

  // Public: defer fn until every named module is initialized + enabled.
  // If a dep is uninstalled or disabled the callback simply waits — it will
  // fire later if the user enables/installs the module. Useful for ad-hoc
  // dependent work outside a registerModule call.
  NPH.whenModulesReady = function (deps, fn) {
    const list = Array.isArray(deps) ? deps : [deps];
    const allReady = list.every(depId => {
      const r = activeModules.get(depId);
      return r && r.initialized && isModuleEnabled(depId);
    });
    if (allReady) {
      Promise.resolve().then(() => {
        try { fn(); }
        catch (e) { NPH.logError('whenModulesReady callback', e); }
      });
      return;
    }
    _moduleReadyListeners.push({ deps: list, fn });
  };

  function registerModule(def) {
    if (activeModules.has(def.id)) return;

    // Register IndexedDB stores declared by this module — but only when
    // the module is enabled. A disabled module's stores would otherwise
    // sit in the registry forever, forcing a (potentially blocked) DB
    // upgrade on every page load even though no code touches them.
    // Disabled-but-installed modules also self-heal: any prior registry
    // entry gets stripped, so toggling a module off in the NPH UI now
    // actually removes its DB footprint.
    if (def.stores) {
      if (isModuleEnabled(def.id)) _registerStores(def.stores);
      else _unregisterStores(def.stores);
    }

    const tags = def.tags ? def.tags.slice() : [];
    if (def.category && !tags.includes(def.category)) tags.push(def.category);
    const manifest = {
      id: def.id,
      name: def.name,
      description: def.description || '',
      version: def.version || '0.0.0',
      author: def.author || '',
      category: def.category || 'detector',
      tags: tags,
      config: def.config || [],
      defaultEnabled: def.defaultEnabled !== false,
      keys: def.keys || [],
      keyPrefixes: def.keyPrefixes || [],
      requires: def.requires || null,
      data: def.data || null,
      stores: def.stores || null,
      // Optional { sourceSlug: 'Friendly Label' } map so a module can name the
      // notification `source` values it emits — used by NPH.notifySourceLabel
      // (events browser + mute list) when the slug isn't the module id itself.
      notifySources: def.notifySources || null,
      dateAdded: getExistingDateAdded(def.id),
      lastSeen: Date.now(),
    };
    localStorage.setItem(MODULE_PREFIX + def.id, JSON.stringify(manifest));
    knownModules.set(def.id, manifest);

    const api = createAPI(def.id);
    const record = { def, api, initialized: false };
    activeModules.set(def.id, record);

    // Enqueue this module for init on the next microtask. Microtask
    // deferral matters because a module's IIFE typically publishes its
    // NPH.<name> API *after* calling registerModule — draining inline
    // would mean dependents init before the upstream API is visible.
    _pendingInit.add(def.id);
    _scheduleDrain();

    if (NPH.renderer) NPH.renderer.renderSettings(buildSettingsData());
  }

  function enableModule(id) {
    currentSettings.moduleEnabled[id] = true;
    saveSettings(currentSettings);
    const record = activeModules.get(id);
    // Re-register stores so the module's data layer is reachable again
    // (existing IDB rows are preserved; we never deleted them on disable).
    if (record && record.def.stores) _registerStores(record.def.stores);
    // Clear any prior cycle parking — the user may have just installed the
    // missing piece. Re-attempt init via the pending queue + drain.
    _brokenCycles.delete(id);
    if (record && !record.initialized) _pendingInit.add(id);
    _scheduleDrain();
  }

  function disableModule(id) {
    currentSettings.moduleEnabled[id] = false;
    saveSettings(currentSettings);
    _pendingInit.delete(id);
    _brokenCycles.delete(id);
    const record = activeModules.get(id);
    if (record && record.initialized) {
      try { if (record.def.destroy) record.def.destroy(record.api); }
      catch (e) { NPH.logError(`module:${id}:destroy`, e); }
      record.initialized = false;
    }
    // Drop the stores from the registry so the next page load doesn't
    // try (and possibly fail) to upgrade the DB on their behalf. Data
    // stays in IDB; re-enable wires it back up.
    if (record && record.def.stores) _unregisterStores(record.def.stores);
  }

  // ─── Dependency Checking ────────────────────────────────────────────────

  function checkDependencies(manifest) {
    const warnings = [];
    const req = manifest.requires;
    if (!req) return warnings;

    // Check lib version requirement
    if (req.lib && !semverSatisfies(NPH.version, req.lib)) {
      warnings.push({
        type: 'lib',
        message: `Requires NPH lib ${req.lib} (installed: ${NPH.version})`,
      });
    }

    // Check required modules are installed and enabled
    if (req.modules && Array.isArray(req.modules)) {
      for (const dep of req.modules) {
        const depId = typeof dep === 'string' ? dep : dep.id;
        const depVersion = typeof dep === 'string' ? null : dep.version;
        const depManifest = knownModules.get(depId);

        if (!depManifest) {
          warnings.push({
            type: 'module_missing',
            moduleId: depId,
            message: `Requires module "${depId}" which is not installed`,
          });
        } else if (!isModuleEnabled(depId)) {
          warnings.push({
            type: 'module_disabled',
            moduleId: depId,
            message: `Requires module "${depManifest.name || depId}" which is disabled`,
          });
        } else if (depVersion && !semverSatisfies(depManifest.version, depVersion)) {
          warnings.push({
            type: 'module_version',
            moduleId: depId,
            message: `Requires "${depManifest.name || depId}" ${depVersion} (installed: ${depManifest.version})`,
          });
        }
      }
    }

    return warnings;
  }

  function buildSettingsData() {
    const allModules = [...knownModules.values()].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    // Collect per-module errors from the error log
    const moduleErrors = {};
    for (const err of NPH.errors) {
      const match = err.source.match(/^module:([^:]+):/);
      if (match) {
        const id = match[1];
        if (!moduleErrors[id]) moduleErrors[id] = [];
        moduleErrors[id].push(err);
      }
    }
    // Collect per-module dependency warnings
    const depWarnings = {};
    for (const mod of allModules) {
      const warnings = checkDependencies(mod);
      if (warnings.length) depWarnings[mod.id] = warnings;
    }
    return {
      settings: currentSettings,
      errors: NPH.errors,
      modules: allModules.map(mod => {
        const record = activeModules.get(mod.id);
        return {
          ...mod,
          enabled: isModuleEnabled(mod.id),
          isActive: !!record,
          isInitialized: !!(record && record.initialized),
          isPending: _pendingInit.has(mod.id),
          isBrokenCycle: _brokenCycles.has(mod.id),
          errors: moduleErrors[mod.id] || [],
          depWarnings: depWarnings[mod.id] || [],
        };
      }),
      // Plugin tabs from activities panel and other providers
      pluginTabs: _settingsTabProviders,
    };
  }

  // ─── Core API ──────────────────────────────────────────────────────────────
  // Framework-only methods. The activities panel (nph-activities.user.js)
  // installs tracker-specific methods (getMenuSections, getTrackedKeys,
  // isItemVisible, getSectionSummary, toggleSidebar, etc.) onto NPH.core
  // when it loads.

  NPH.core = {
    getSettings: () => currentSettings,

    setSetting(key, value) {
      currentSettings[key] = value;
      saveSettings(currentSettings);
    },

    setVarOverride(prop, value) {
      currentSettings.varOverrides[prop] = value;
      saveSettings(currentSettings);
    },

    deleteVarOverride(prop) {
      delete currentSettings.varOverrides[prop];
      saveSettings(currentSettings);
    },

    toggleModule(id, enabled) {
      if (enabled) enableModule(id);
      else disableModule(id);
    },

    removeModule(id) {
      disableModule(id);
      localStorage.removeItem(MODULE_PREFIX + id);
      knownModules.delete(id);
      activeModules.delete(id);
      if (currentSettings.moduleEnabled[id] !== undefined) {
        delete currentSettings.moduleEnabled[id];
      }
      if (currentSettings.moduleSettings[id]) {
        delete currentSettings.moduleSettings[id];
      }
      saveSettings(currentSettings);
    },

    // Forget the remembered list of installed modules — every persisted
    // `nph:module:*` manifest EXCEPT those that registered this page load (still
    // in activeModules), which are kept so the current session isn't disrupted.
    // Settings are left untouched (module enable-state + per-module config live
    // under nph:settings), so a re-registering module keeps its configuration.
    clearModuleHistory() {
      var keep = {};
      activeModules.forEach(function (_rec, id) { keep[id] = true; });
      var manifestKeys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(MODULE_PREFIX) === 0) manifestKeys.push(k);
      }
      var removed = 0;
      for (var j = 0; j < manifestKeys.length; j++) {
        var id = manifestKeys[j].slice(MODULE_PREFIX.length);
        if (keep[id]) continue; // keep modules loaded on THIS page
        localStorage.removeItem(manifestKeys[j]);
        knownModules.delete(id);
        removed++;
      }
      return { removed: removed, kept: Object.keys(keep).length };
    },

    requestRenderSettings() {
      if (NPH.renderer) NPH.renderer.renderSettings(buildSettingsData());
    },

    // ── Module introspection (used by nph-ui for settings/config panels) ──
    getModuleManifest(id) { return knownModules.get(id) || null; },
    getAllModuleManifests() { return [...knownModules.values()]; },
    isModuleActive(id) { return activeModules.has(id); },
    isModuleInitialized(id) { return !!activeModules.get(id)?.initialized; },
    isModulePending(id) { return _pendingInit.has(id); },
    isModuleBrokenCycle(id) { return _brokenCycles.has(id); },
    checkDependencies(manifest) { return checkDependencies(manifest); },
    buildSettingsData() { return buildSettingsData(); },

    getModuleConfig(moduleId) {
      return (currentSettings.moduleSettings && currentSettings.moduleSettings[moduleId]) || {};
    },

    setModuleConfigValue(moduleId, key, value) {
      if (!currentSettings.moduleSettings) currentSettings.moduleSettings = {};
      if (!currentSettings.moduleSettings[moduleId]) currentSettings.moduleSettings[moduleId] = {};
      currentSettings.moduleSettings[moduleId][key] = value;
      saveSettings(currentSettings);
    },

    resetModuleConfig(moduleId) {
      if (currentSettings.moduleSettings) delete currentSettings.moduleSettings[moduleId];
      saveSettings(currentSettings);
    },

    // ── Framework key ownership ─────────────────────────────────────────────
    // Keys the LIBRARY (not modules) writes. These are never module-declared
    // but are NOT leaks. The owner label is the subsystem responsible.
    //   FRAMEWORK_KEYS      — exact key → subsystem
    //   FRAMEWORK_PREFIXES  — per-item PREFIX family → subsystem (startsWith)
    // Seeded from the Phase-0 writer grep. `nph:module:*` manifests and the
    // exact core keys are also covered via the data-layer resolution below.
    FRAMEWORK_KEYS: {
      'nph:settings': 'Core',
      'nph:db-stores': 'Core',
      'nph:activities': 'Activities',  // consolidated item-definition map (one key)
      'nph:categories': 'Activities',
      'nph:collapse': 'Activities',
      'nph:sidebar': 'Activities',
      'nph:defaults-version': 'Activities',
      'nph:builtin-seed-version': 'Activities',  // core items + games + shops seed gate
      'nph:notification-log': 'Notifications',
      'nph:notification-meta': 'Notifications',
      'nph:bookmarks': 'Bookmarks',
      'nph:bookmarks:lastFolder': 'Bookmarks',
      'nph:neofriends': 'Search',
      'nph:user-presets': 'Core (UI)',
      'nph:float-window-pos': 'Core (UI)',
      'nph:tour:done': 'Core (UI)',
    },
    FRAMEWORK_PREFIXES: {
      'nph:cache:': 'Core (cache)',   // detector/shared caches (e.g. pets, symol)
      'nph:module:': 'Core (manifests)',
      'nph:bookmarks:': 'Bookmarks',
      // Core scheduler (nph-scheduler.user.js): owns nph:scheduler:tasks (task
      // records) and nph:scheduler:driver (cross-tab lock). NOTE: collides with
      // the external automation module's nph:scheduler:* namespace until that
      // module is renamed by the maintainer — accepted collision (the core
      // takes the NPH.scheduler name; both currently map to 'Core' here).
      'nph:scheduler:': 'Core',
    },

    // ── Data introspection / management (used by the Data settings tab) ──
    // Zero-DOM helpers that surface everything NPH stores: raw localStorage
    // keys (declared + undeclared), IndexedDB stores, owner mapping, sizes,
    // and a versioned export/import bundle. The UI layer (settings.user.js)
    // renders on top of these — it never reaches into the registry directly.
    data: {
      // Schema stamp for the comprehensive export bundle. Bump `version`
      // only on incompatible shape changes; import validates this marker.
      BUNDLE_SCHEMA: 'nph-data-bundle',
      BUNDLE_VERSION: 1,

      // Byte size of a string using its UTF-16 storage footprint (matches
      // how browsers bill localStorage quota — 2 bytes per code unit).
      byteSize: function (str) {
        if (str == null) return 0;
        // localStorage bills ~2 bytes per UTF-16 code unit, matching how
        // browsers count quota. Good enough for the size accounting here.
        return String(str).length * 2;
      },

      // The registered IDB store definitions (name, keyPath, autoIncrement,
      // indexes). Reads the same localStorage registry the DB layer uses.
      getStoreRegistry: function () { return _getStoreRegistry(); },

      // List of registered store names.
      getStoreNames: function () { return Object.keys(_getStoreRegistry()); },

      // Build a key → owning-module map from declared `keys` + `data[].key`
      // across every known manifest. A key may legitimately map to more than
      // one module (rare); we record the first declarer and a list.
      getKeyOwners: function () {
        var owners = {};
        for (var i = 0; i < localStorage.length; i++) {
          var lk = localStorage.key(i);
          if (!lk || lk.indexOf(MODULE_PREFIX) !== 0) continue;
          var manifest;
          try { manifest = JSON.parse(localStorage.getItem(lk)); } catch (e) { continue; }
          if (!manifest || !manifest.id) continue;
          var declared = [];
          if (Array.isArray(manifest.keys)) declared = declared.concat(manifest.keys);
          if (Array.isArray(manifest.data)) {
            for (var d = 0; d < manifest.data.length; d++) {
              var dk = manifest.data[d] && manifest.data[d].key;
              if (dk) declared.push(dk);
            }
          }
          for (var k = 0; k < declared.length; k++) {
            var key = declared[k];
            if (!key) continue;
            if (!owners[key]) owners[key] = [];
            if (owners[key].indexOf(manifest.id) === -1) owners[key].push(manifest.id);
          }
        }
        return owners;
      },

      // Build an id → proper manifest `name` map (falls back to id when a
      // manifest has no name). Used by resolveOwner to surface module DATA keys
      // under the module's display name rather than its raw id.
      getModuleNames: function () {
        var names = {};
        for (var i = 0; i < localStorage.length; i++) {
          var lk = localStorage.key(i);
          if (!lk || lk.indexOf(MODULE_PREFIX) !== 0) continue;
          var manifest;
          try { manifest = JSON.parse(localStorage.getItem(lk)); } catch (e) { continue; }
          if (!manifest || !manifest.id) continue;
          names[manifest.id] = manifest.name || manifest.id;
        }
        return names;
      },

      // Build a PREFIX → owning-module(s) map from each manifest's declared
      // `keyPrefixes`. A localStorage key is attributed to the module if it
      // startsWith any of these prefixes (see resolveOwner).
      getKeyPrefixOwners: function () {
        var owners = {};
        for (var i = 0; i < localStorage.length; i++) {
          var lk = localStorage.key(i);
          if (!lk || lk.indexOf(MODULE_PREFIX) !== 0) continue;
          var manifest;
          try { manifest = JSON.parse(localStorage.getItem(lk)); } catch (e) { continue; }
          if (!manifest || !manifest.id || !Array.isArray(manifest.keyPrefixes)) continue;
          for (var p = 0; p < manifest.keyPrefixes.length; p++) {
            var pre = manifest.keyPrefixes[p];
            if (!pre) continue;
            if (!owners[pre]) owners[pre] = [];
            if (owners[pre].indexOf(manifest.id) === -1) owners[pre].push(manifest.id);
          }
        }
        return owners;
      },

      // Resolve a single nph:* key to its owner using the canonical resolution
      // order (returns { owner: string|null, ids: string[], framework: bool,
      // undeclared: bool, tracking?: bool }):
      //   1. module manifest key          → module PROPER name
      //   2. framework exact key          → subsystem label  (wins over modules)
      //   3. framework prefix match       → subsystem label  (wins over modules)
      //   4. exact module `keys`          → module PROPER name(s)
      //   5. module `keyPrefixes` match   → module PROPER name(s)
      //   6. bare activity-tracking key   → 'Activities Tracking' (tracking:true;
      //      a matching item-def exists in the consolidated nph:activities map)
      //   7. otherwise                    → undeclared
      // Framework ownership is resolved BEFORE module-declared keys so a key in
      // the framework map (e.g. nph:bookmarks, nph:scheduler:*) always reports
      // its framework subsystem even when a module also declares it. Genuine
      // module keys (not in the framework map) still resolve to the module.
      // `exactOwners`/`prefixOwners`/`nameMap` may be passed in to avoid re-scanning.
      resolveOwner: function (key, exactOwners, prefixOwners, registryMap, nameMap) {
        if (key === MODULE_PREFIX.slice(0, -1) || key.indexOf(MODULE_PREFIX) === 0) {
          // Module registration/manifest key — surface the module's PROPER name
          // (from the manifest) rather than the raw id or a generic label.
          var mName = null;
          try { var man = JSON.parse(localStorage.getItem(key)); mName = man && (man.name || man.id); }
          catch (e) { /* fall back below */ }
          if (!mName) mName = key.slice(MODULE_PREFIX.length) || 'Module';
          return { owner: mName, ids: [], framework: true, undeclared: false, manifest: true };
        }
        // FRAMEWORK_KEYS / FRAMEWORK_PREFIXES live on NPH.core (NOT on this
        // `data` sub-object), so reference them via NPH.core — `this.FRAMEWORK_*`
        // would be undefined here and throw. These are checked BEFORE module
        // declarations so the framework always wins for shared keys.
        var FK = NPH.core.FRAMEWORK_KEYS || {};
        var FP = NPH.core.FRAMEWORK_PREFIXES || {};
        if (Object.prototype.hasOwnProperty.call(FK, key)) {
          return { owner: FK[key], ids: [], framework: true, undeclared: false };
        }
        var fp;
        for (fp in FP) {
          if (Object.prototype.hasOwnProperty.call(FP, fp) && key.indexOf(fp) === 0) {
            return { owner: FP[fp], ids: [], framework: true, undeclared: false };
          }
        }
        // Translate module id(s) → proper manifest name(s) for the owner label;
        // keep the raw ids in `ids`. Falls back to the id when no name is known.
        var names = nameMap || this.getModuleNames();
        var labelFor = function (ids) {
          return ids.map(function (id) { return (names && names[id]) || id; }).join(', ');
        };
        var exact = exactOwners || this.getKeyOwners();
        if (exact[key] && exact[key].length) {
          return { owner: labelFor(exact[key]), ids: exact[key], framework: false, undeclared: false };
        }
        var prefixes = prefixOwners || this.getKeyPrefixOwners();
        var pk;
        for (pk in prefixes) {
          if (Object.prototype.hasOwnProperty.call(prefixes, pk) && key.indexOf(pk) === 0) {
            return { owner: labelFor(prefixes[pk]), ids: prefixes[pk], framework: false, undeclared: false };
          }
        }
        // Activity-tracking entry: markDone/markCompleted write nph:status:<key>
        // (via NPH.setEntry) for each registered activity, whose item-definition
        // lives in the consolidated `nph:activities` map (keyed by the bare
        // activity key). Attribute those to 'Activities Tracking' (a distinct
        // `tracking` group, separate from the Framework Activities subsystem) so
        // they leave Undeclared; orphans with no item-def stay undeclared.
        if (key.indexOf(STATUS_PREFIX) === 0) {
          var actKey = key.slice(STATUS_PREFIX.length);
          // Use the caller-supplied registry map when present (parsed once by
          // listLocalStorage); otherwise parse it here, guarded. A malformed
          // or "null" value must never reach hasOwnProperty as a non-object.
          var reg = registryMap;
          if (reg === undefined || reg === null) {
            try { reg = JSON.parse(localStorage.getItem('nph:activities') || '{}'); }
            catch (e) { reg = null; }
          }
          if (reg && typeof reg === 'object' && !Array.isArray(reg) &&
              Object.prototype.hasOwnProperty.call(reg, actKey)) {
            return { owner: 'Activities Tracking', ids: [], framework: true, undeclared: false, tracking: true };
          }
        }
        return { owner: null, ids: [], framework: false, undeclared: true };
      },

      // Map store name → owning module (from each manifest's `stores`).
      getStoreOwners: function () {
        var owners = {};
        for (var i = 0; i < localStorage.length; i++) {
          var lk = localStorage.key(i);
          if (!lk || lk.indexOf(MODULE_PREFIX) !== 0) continue;
          var manifest;
          try { manifest = JSON.parse(localStorage.getItem(lk)); } catch (e) { continue; }
          if (!manifest || !manifest.id || !Array.isArray(manifest.stores)) continue;
          for (var s = 0; s < manifest.stores.length; s++) {
            var name = manifest.stores[s] && manifest.stores[s].name;
            if (!name) continue;
            if (!owners[name]) owners[name] = [];
            if (owners[name].indexOf(manifest.id) === -1) owners[name].push(manifest.id);
          }
        }
        return owners;
      },

      // Enumerate ALL nph:* localStorage keys with metadata. `declaredKeys`
      // is the union of every manifest's declared keys/data — anything not in
      // it (and not an internal nph:module:* / nph:db-stores / nph:settings
      // key) is flagged undeclared (a possible storage leak).
      listLocalStorage: function () {
        // Pre-compute the owner maps once so each key resolves without an extra
        // full localStorage scan (resolveOwner accepts them as args). Each is
        // guarded so a malformed manifest can't abort the whole listing.
        var exactOwners, prefixOwners, nameMap;
        try { exactOwners = this.getKeyOwners(); } catch (e) { exactOwners = {}; }
        try { prefixOwners = this.getKeyPrefixOwners(); } catch (e) { prefixOwners = {}; }
        try { nameMap = this.getModuleNames(); } catch (e) { nameMap = {}; }
        // Parse the consolidated activity registry ONCE (guarded). Passing it
        // into resolveOwner avoids re-parsing a large map per key, and means a
        // corrupt/"null" value is handled in exactly one place.
        var registryMap = {};
        try {
          var reg = JSON.parse(localStorage.getItem('nph:activities') || '{}');
          if (reg && typeof reg === 'object' && !Array.isArray(reg)) registryMap = reg;
        } catch (e) { /* corrupt registry — treat as empty */ }
        var out = [];
        for (var i = 0; i < localStorage.length; i++) {
          var key = localStorage.key(i);
          if (!key || key.indexOf(NPH_PREFIX) !== 0) continue;
          // Per-key guard: a single malformed/unreadable value must NEVER break
          // the whole panel. On any failure, record the key defensively and
          // keep going.
          try {
            var raw = localStorage.getItem(key);
            var type = 'string';
            try {
              var parsed = JSON.parse(raw);
              type = parsed === null ? 'null'
                : Array.isArray(parsed) ? 'array'
                : typeof parsed === 'object' ? 'object'
                : typeof parsed;
            } catch (e) { type = 'string'; }
            var isModuleManifest = key.indexOf(MODULE_PREFIX) === 0;
            // Resolution order: module keys → module keyPrefixes → framework
            // exact → framework prefix → bare activity-tracking → undeclared.
            var res = this.resolveOwner(key, exactOwners, prefixOwners, registryMap, nameMap);
            out.push({
              key: key,
              owner: res.owner,
              owners: res.ids,
              type: type,
              bytes: this.byteSize(raw),
              length: raw ? raw.length : 0,
              undeclared: res.undeclared,
              tracking: !!res.tracking,
              isModuleManifest: isModuleManifest,
              internal: res.framework && !isModuleManifest && !res.tracking,
            });
          } catch (e) {
            out.push({
              key: key, owner: null, owners: [], type: 'string',
              bytes: 0, length: 0, undeclared: true,
              isModuleManifest: false, internal: false,
            });
          }
        }
        out.sort(function (a, b) { return b.bytes - a.bytes; });
        return out;
      },

      // Per-store stats: record count + estimated byte size (sampled if the
      // store is large — full JSON of every record would be costly). Async.
      getStoreStats: async function (name) {
        var def = _getStoreRegistry()[name] || null;
        var count = 0;
        try { count = await NPH.db.count(name); } catch (e) { count = -1; }
        // Estimate size: serialize up to SAMPLE records, average, multiply.
        var SAMPLE = 50;
        var bytes = 0;
        var sampled = 0;
        try {
          var sample = await NPH.db.getAll(name, { limit: SAMPLE });
          for (var i = 0; i < sample.length; i++) {
            bytes += this.byteSize(JSON.stringify(sample[i]));
            sampled++;
          }
        } catch (e) { /* leave bytes 0 */ }
        var estBytes = (sampled > 0 && count > 0)
          ? Math.round((bytes / sampled) * count)
          : bytes;
        return {
          name: name,
          def: def,
          indexes: def ? (def.indexes || []) : [],
          keyPath: def ? def.keyPath : null,
          count: count,
          estBytes: estBytes,
          estimated: count > sampled,
        };
      },

      // Browse a page of records from a store. opts: { limit, offset,
      // index, direction }. Returns the raw record array (paged).
      browseStore: function (name, opts) {
        return NPH.db.getAll(name, opts || {});
      },

      // Snapshot every nph:* localStorage key as a plain object.
      snapshotLocalStorage: function () {
        var data = {};
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (!k || k.indexOf(NPH_PREFIX) !== 0) continue;
          data[k] = localStorage.getItem(k); // keep raw string; preserves exact bytes
        }
        return data;
      },

      // Build a comprehensive, schema-stamped export bundle of ALL nph:*
      // localStorage AND every registered IDB store. Async (IDB reads).
      exportBundle: async function () {
        var bundle = {
          schema: this.BUNDLE_SCHEMA,
          version: this.BUNDLE_VERSION,
          libVersion: NPH.version,
          exportedAt: Date.now(),
          localStorage: this.snapshotLocalStorage(),
          stores: {},
        };
        var registry = _getStoreRegistry();
        var names = Object.keys(registry);
        for (var i = 0; i < names.length; i++) {
          var name = names[i];
          try {
            var records = await NPH.db.getAll(name, {});
            bundle.stores[name] = { def: registry[name], records: records };
          } catch (e) {
            bundle.stores[name] = { def: registry[name], records: [], error: String(e && e.message || e) };
          }
        }
        return bundle;
      },

      // Validate a parsed bundle's schema stamp. Returns { ok, reason }.
      validateBundle: function (bundle) {
        if (!bundle || typeof bundle !== 'object') return { ok: false, reason: 'Not an object' };
        if (bundle.schema !== this.BUNDLE_SCHEMA) {
          return { ok: false, reason: 'Missing/unknown schema stamp (expected "' + this.BUNDLE_SCHEMA + '")' };
        }
        if (typeof bundle.version !== 'number' || bundle.version > this.BUNDLE_VERSION) {
          return { ok: false, reason: 'Unsupported bundle version ' + bundle.version };
        }
        if (!bundle.localStorage || typeof bundle.localStorage !== 'object') {
          return { ok: false, reason: 'Bundle has no localStorage section' };
        }
        return { ok: true };
      },

      // Compute a dry-run diff of what importing `bundle` would change vs
      // the current state. Async (counts current store records).
      diffBundle: async function (bundle) {
        var lsAdd = [], lsOverwrite = [], lsUnchanged = [];
        var incoming = bundle.localStorage || {};
        Object.keys(incoming).forEach(function (k) {
          var cur = localStorage.getItem(k);
          if (cur === null) lsAdd.push(k);
          else if (cur === incoming[k]) lsUnchanged.push(k);
          else lsOverwrite.push(k);
        });
        var stores = [];
        var incomingStores = bundle.stores || {};
        var names = Object.keys(incomingStores);
        for (var i = 0; i < names.length; i++) {
          var name = names[i];
          var rec = incomingStores[name];
          var incomingCount = (rec && Array.isArray(rec.records)) ? rec.records.length : 0;
          var registered = !!_getStoreRegistry()[name];
          var currentCount = 0;
          if (registered) {
            try { currentCount = await NPH.db.count(name); } catch (e) { currentCount = -1; }
          }
          stores.push({
            name: name,
            incomingCount: incomingCount,
            currentCount: currentCount,
            registered: registered,
          });
        }
        return { lsAdd: lsAdd, lsOverwrite: lsOverwrite, lsUnchanged: lsUnchanged, stores: stores };
      },

      // Apply a validated bundle. opts:
      //   localStorage: bool (default true) — restore ls keys
      //   stores:       bool (default true) — restore IDB stores
      //   replaceStores: bool — clear each target store before restoring
      //                  (default true; false merges via put)
      // Only writes stores that are currently registered — never creates an
      // unregistered store (respects the registry/versioning model).
      importBundle: async function (bundle, opts) {
        opts = opts || {};
        var doLs = opts.localStorage !== false;
        var doStores = opts.stores !== false;
        var replace = opts.replaceStores !== false;
        var result = { lsWritten: 0, storesWritten: 0, storesSkipped: [], recordsWritten: 0 };
        if (doLs) {
          var incoming = bundle.localStorage || {};
          Object.keys(incoming).forEach(function (k) {
            localStorage.setItem(k, incoming[k]);
            result.lsWritten++;
          });
          // Reload settings so the running tab reflects restored prefs.
          currentSettings = loadSettings();
        }
        if (doStores) {
          var incomingStores = bundle.stores || {};
          var registry = _getStoreRegistry();
          var names = Object.keys(incomingStores);
          for (var i = 0; i < names.length; i++) {
            var name = names[i];
            if (!registry[name]) { result.storesSkipped.push(name); continue; }
            var records = (incomingStores[name] && incomingStores[name].records) || [];
            try {
              if (replace) await NPH.db.clear(name);
              if (records.length) {
                await NPH.db.putMany(name, records);
                result.recordsWritten += records.length;
              }
              result.storesWritten++;
            } catch (e) {
              result.storesSkipped.push(name);
            }
          }
        }
        if (doLs) {
          window.dispatchEvent(new CustomEvent('nph:update', { detail: { key: 'import', entry: null } }));
        }
        return result;
      },

      // Delete a single nph:* localStorage key.
      deleteLocalKey: function (key) {
        if (!key || key.indexOf(NPH_PREFIX) !== 0) return false;
        localStorage.removeItem(key);
        return true;
      },

      // Clear a single registered IDB store (guarded by registration check).
      clearStore: function (name) {
        if (!_getStoreRegistry()[name]) return Promise.resolve(false);
        return NPH.db.clear(name).then(function () { return true; });
      },

      // Clear everything owned by a module: its declared localStorage keys
      // and any registered stores it declared. Async (store clears). Does
      // NOT remove the module manifest or its config/settings entry.
      clearModule: async function (moduleId) {
        var manifest = knownModules.get(moduleId) || null;
        if (!manifest) {
          try { manifest = JSON.parse(localStorage.getItem(MODULE_PREFIX + moduleId)); } catch (e) { manifest = null; }
        }
        var cleared = { keys: 0, stores: 0 };
        if (!manifest) return cleared;
        var keys = [];
        if (Array.isArray(manifest.keys)) keys = keys.concat(manifest.keys);
        if (Array.isArray(manifest.data)) {
          for (var d = 0; d < manifest.data.length; d++) {
            var dk = manifest.data[d] && manifest.data[d].key;
            if (dk) keys.push(dk);
          }
        }
        for (var k = 0; k < keys.length; k++) {
          if (localStorage.getItem(keys[k]) !== null) { localStorage.removeItem(keys[k]); cleared.keys++; }
        }
        if (Array.isArray(manifest.stores)) {
          for (var s = 0; s < manifest.stores.length; s++) {
            var name = manifest.stores[s] && manifest.stores[s].name;
            if (name && _getStoreRegistry()[name]) {
              try { await NPH.db.clear(name); cleared.stores++; } catch (e) { /* ignore */ }
            }
          }
        }
        window.dispatchEvent(new CustomEvent('nph:update', { detail: { key: 'clear-module', entry: null } }));
        return cleared;
      },

      // Clear every nph:* localStorage key, leaving IndexedDB untouched.
      // This is a store-class wipe: it removes settings/theme, module config,
      // bookmarks, manifests — everything in localStorage under the nph:
      // prefix. Defaults re-seed on next load. Caller MUST export a backup
      // first — irreversible. Returns the count removed. Synchronous (LS only).
      clearAllLocalStorage: function () {
        var toRemove = [];
        for (var j = 0; j < localStorage.length; j++) {
          var k = localStorage.key(j);
          if (k && k.indexOf(NPH_PREFIX) === 0) toRemove.push(k);
        }
        for (var r = 0; r < toRemove.length; r++) localStorage.removeItem(toRemove[r]);
        window.dispatchEvent(new CustomEvent('nph:update', { detail: { key: 'clear-localstorage', entry: null } }));
        return { keysRemoved: toRemove.length };
      },

      // Clear every REGISTERED IndexedDB store, leaving localStorage untouched.
      // This is a store-class wipe of all IDB record data; the store
      // definitions/registry (held in localStorage) survive. Caller MUST
      // export a backup first — irreversible. Async; returns per-store results.
      clearAllStores: async function () {
        var names = Object.keys(_getStoreRegistry());
        var results = [];
        var cleared = 0;
        for (var i = 0; i < names.length; i++) {
          try {
            await NPH.db.clear(names[i]);
            results.push({ store: names[i], ok: true });
            cleared++;
          } catch (e) {
            results.push({ store: names[i], ok: false, error: String(e && e.message || e) });
          }
        }
        window.dispatchEvent(new CustomEvent('nph:update', { detail: { key: 'clear-indexeddb', entry: null } }));
        return { storesCleared: cleared, total: names.length, results: results };
      },

      // Factory reset: wipe every nph:* localStorage key and clear every
      // registered IDB store. Caller MUST export a backup first — this is
      // irreversible. Async.
      factoryReset: async function () {
        var registry = _getStoreRegistry();
        var names = Object.keys(registry);
        for (var i = 0; i < names.length; i++) {
          try { await NPH.db.clear(names[i]); } catch (e) { /* ignore */ }
        }
        var toRemove = [];
        for (var j = 0; j < localStorage.length; j++) {
          var k = localStorage.key(j);
          if (k && k.indexOf(NPH_PREFIX) === 0) toRemove.push(k);
        }
        for (var r = 0; r < toRemove.length; r++) localStorage.removeItem(toRemove[r]);
        return { keysRemoved: toRemove.length, storesCleared: names.length };
      },
    },

    // ── Activity scan (legacy / manual fallback) ──
    // The default catalog now self-registers on every page (detectors'
    // ensureRegistered), so this hidden-iframe scan is no longer required for
    // first run or upgrades. It is kept as a manual "force re-seed in another
    // realm" escape hatch: loading any Neopets page in the iframe runs the
    // same ensureRegistered path and writes the (same-origin) localStorage,
    // then dispatches nph:update to re-render this tab.
    // Returns a Promise that resolves when the scan is complete.
    scanActivities: function () {
      return new Promise(function (resolve) {
        var iframe = document.createElement('iframe');
        iframe.style.cssText = 'position:fixed;width:0;height:0;border:none;opacity:0;pointer-events:none;';
        document.body.appendChild(iframe);

        iframe.addEventListener('load', function () {
          // Page loaded — give scripts time to execute and write to localStorage
          setTimeout(function () {
            iframe.remove();
            // Trigger re-render in this tab
            window.dispatchEvent(new CustomEvent('nph:update', { detail: { key: 'scan', entry: null } }));
            resolve();
          }, 1500);
        });

        iframe.src = 'https://www.neopets.com/settings/general/';
      });
    },
  };

  // ─── Init ──────────────────────────────────────────────────────────────────

  loadKnownModules();

  // Mark lib as ready immediately (all APIs are available)
  _libReady = true;
  _flushReady();

  // Listen for module registrations immediately (helpers load at document-idle,
  // potentially before the renderer is ready)
  window.addEventListener('nph:register', (e) => registerModule(e.detail));

  function startUI() {
    NPH.renderer.init({
      settings: currentSettings,
    });

    // If a UI provider registered menu data, do the initial render
    if (_uiProviders.length > 0 && _uiProviders[0].getMenuData) {
      NPH.renderer.renderMenu(_uiProviders[0].getMenuData());
    }
  }

  // Wait for renderer (theme loads at document-idle, this runs at document-start)
  window.addEventListener('nph:renderer-set', () => {
    function onBodyReady() {
      _rendererReady = true;
      _flushReady();
      startUI();
      window.dispatchEvent(new CustomEvent('nph:renderer-ready'));

      // ── First-run detection ──
      // If no settings have been saved yet, this is a fresh install.
      // The default item/category catalog now self-registers on EVERY page
      // (see nph-detectors.user.js -> ensureRegistered), so a fresh install
      // already has its full menu on this very page \u2014 no settings visit and no
      // hidden-iframe scan required. We just welcome the user and nudge a
      // re-render so the bar picks up the freshly seeded catalog.
      if (!localStorage.getItem(SETTINGS_KEY)) {
        saveSettings(currentSettings); // mark as no longer first run

        NPH.notify('Welcome to Neopets Helper! Your nav bar is ready.', {
          type: 'success',
          source: 'nph-core',
          ephemeral: true,
          duration: 4000,
        });

        // Detectors (document-idle) may seed the catalog just after this
        // renderer-ready handler. Fire one deferred re-render so the bar
        // reflects the seeded items without waiting for the periodic refresh.
        if (NPH.activities && NPH.activities.registerItem) {
          setTimeout(function () {
            window.dispatchEvent(new CustomEvent('nph:update', { detail: { key: 'first-run', entry: null } }));
          }, 300);
        }
      }
    }

    // Defer until document.body exists (scripts run at document-start)
    if (document.body) {
      onBodyReady();
    } else {
      document.addEventListener('DOMContentLoaded', onBodyReady, { once: true });
    }
  }, { once: true });

})();
