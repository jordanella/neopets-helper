// ==UserScript==
// @name         Neopets Helper — Activities
// @namespace    neopets-helper
// @version      1.0.0
// @description  Activity navigation, item registry, and menu sections for NPH. Tracking is optional via detectors.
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

  initActivities(window.NPH);

  function initActivities(NPH) {

    // ─── Constants ────────────────────────────────────────────────────────────

    var SETTINGS_KEY = 'nph:settings';
    var MODULE_PREFIX = 'nph:module:';
    var REGISTRY_KEY = 'nph:activities';     // consolidated item-definition map { [key]: def }
    var CATEGORIES_KEY = 'nph:categories';
    var COLLAPSE_KEY = 'nph:collapse';
    var SIDEBAR_KEY = 'nph:sidebar';

    // ─── Consolidated Item-Definition Store ───────────────────────────────────
    // The item REGISTRY (definitions only — NOT tracking state) lives in a single
    // localStorage key `nph:activities` holding a keyed map { [key]: def }. This
    // replaces the former hundreds of `nph:activity:<key>` keys. STATUS/tracking
    // state is separate: NPH.setEntry/getEntry namespace it under `nph:status:<key>`
    // (see STATUS_PREFIX in nph-core), so an activity key can never collide with a
    // structural store. Mirrors the bookmarks single-store pattern.
    //
    //   - In-memory cache `_registry` loaded ONCE at init; getAllItems/getItemDef
    //     read it synchronously (no async ripple).
    //   - Registry writes are rare, so we persist via READ-MERGE-WRITE (re-read
    //     the store, apply the change, write back) to survive cross-tab races.
    //   - A `storage` listener for REGISTRY_KEY refreshes the cache + fires
    //     nph:update when another tab mutates the registry.
    //   - Seeding (hundreds of items via registerDefaults) batches: callers set
    //     `_batchDepth` so each registerItem only updates the cache, and a single
    //     flush persists the whole map once.

    var _registry = null;       // in-memory map { [key]: def }; null until loaded
    var _batchDepth = 0;        // >0 ⇒ defer persistence (batch seeding)
    var _batchDirty = false;    // a registerItem mutated the cache during a batch

    function _readRegistryRaw() {
      try {
        var raw = localStorage.getItem(REGISTRY_KEY);
        var obj = raw ? JSON.parse(raw) : {};
        return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : {};
      } catch (e) { return {}; }
    }

    function _writeRegistryRaw(map) {
      try { localStorage.setItem(REGISTRY_KEY, JSON.stringify(map)); }
      catch (e) { if (NPH.logError) NPH.logError('activities.writeRegistry', e); }
    }

    function _loadRegistry() {
      if (_registry !== null) return _registry;
      _registry = _readRegistryRaw();
      return _registry;
    }

    // Persist the cache via read-merge-write: re-read the on-disk map, overlay
    // the keys we know about, write back. Keeps a concurrent tab's adds intact.
    function _persistRegistry() {
      var disk = _readRegistryRaw();
      var cache = _loadRegistry();
      for (var k in cache) {
        if (Object.prototype.hasOwnProperty.call(cache, k)) disk[k] = cache[k];
      }
      _writeRegistryRaw(disk);
      // Adopt the merged result so the cache reflects any concurrent additions.
      _registry = disk;
    }

    // Refresh the cache from disk (cross-tab storage event).
    function _refreshRegistry() {
      _registry = _readRegistryRaw();
    }

    // Batch helper: run fn with persistence deferred, flush once at the end.
    function _runBatch(fn) {
      _batchDepth++;
      try { fn(); }
      finally {
        _batchDepth--;
        if (_batchDepth === 0 && _batchDirty) {
          _batchDirty = false;
          _persistRegistry();
        }
      }
    }

    // Cross-tab sync: when another tab rewrites the consolidated registry, drop
    // the stale cache and repaint. Mirrors the bookmarks store's reactivity.
    try {
      window.addEventListener('storage', function (e) {
        if (e && e.key === REGISTRY_KEY) {
          _refreshRegistry();
          try { window.dispatchEvent(new Event('nph:update')); } catch (e2) { /* */ }
        }
      });
    } catch (e) { /* storage events optional */ }

    // Load the registry eagerly so the in-memory cache is warm before any
    // consumer reads it. (No legacy migration: defaults re-seed into the
    // consolidated store on first load via the detector ensureRegistered probe.)
    _loadRegistry();

    // Establish the public namespace before any NPH.activities.X assignment.
    // Stage 1A (further down) re-uses the same `NPH.activities = NPH.activities || {}`
    // idiom; the eager initialization here is what lets the storage functions
    // below assign directly to NPH.activities.* during this file's IIFE run.
    NPH.activities = NPH.activities || {};

    // ─── Detector-Alert Surfacing (state-transition gated) ───────────────────
    // Single choke point so all ~56 detectors emit a uniform "tracked" toast
    // when they mark an activity — without editing detectors one-by-one. The
    // crux is STATE-TRANSITION GATING: visiting /bank.phtml repeatedly must
    // produce exactly ONE toast, not one per page load. Each mark helper
    // snapshots the PRIOR entry (via NPH.getEntry) BEFORE mutating, then calls
    // _notifyTracked(key, prevEntry, kind). We re-derive the prior status from
    // that snapshot and only surface a genuine transition:
    //   - kind 'done':     available → done   (first completion this period)
    //   - kind 'cooldown': (no active cooldown) → new active cooldown
    // If the item was already done / already on an active cooldown, we emit
    // NOTHING. All surfacing routes through NPH.notify (the single choke point).

    var NOTIFY_SETTINGS_KEY = 'nph:settings';

    function _detectorToastsEnabled() {
      // Default OFF — gated by the `detectorToasts` key on the nph-notifications
      // module config (reachable via the per-module config window). Confirmation
      // toasts on every track are noisy, so only an explicit `true` enables them.
      // Keep this default in sync with the schema default in nph-notifications.
      try {
        var s = JSON.parse(localStorage.getItem(NOTIFY_SETTINGS_KEY));
        var ms = s && s.moduleSettings && s.moduleSettings['nph-notifications'];
        if (ms && ms.detectorToasts === true) return true;
      } catch (e) { /* default off */ }
      return false;
    }

    function _priorStatus(prevEntry) {
      // Mirror getStatus() but against the PRE-mutation snapshot. A missing or
      // reset-eligible entry reads as 'available'; an active cooldown as
      // 'cooldown'; a maxed count as 'done'.
      if (!prevEntry || !prevEntry.lastCompleted) return 'available';
      if (NPH.activities.needsReset(prevEntry)) return 'available';
      if (prevEntry.cooldownUntil && Date.now() < prevEntry.cooldownUntil) return 'cooldown';
      if (prevEntry.count >= prevEntry.maxCount) return 'done';
      return 'available';
    }

    function _notifyTracked(key, prevEntry, kind) {
      if (!_detectorToastsEnabled()) return;
      if (typeof NPH.notify !== 'function') return;

      var prior = _priorStatus(prevEntry);

      // Transition gate: bail when there is no real available→done / new-cooldown
      // change. Repeated page loads land here (prior already 'done'/'cooldown')
      // and emit nothing.
      if (kind === 'cooldown') {
        // A new cooldown only counts as a transition when one wasn't already
        // active. (markCooldownIfNotActive early-returns before calling us when
        // a cooldown is live, so this is belt-and-suspenders for markCooldown.)
        if (prior === 'cooldown') return;
      } else {
        // 'done' transition: only fire from available. Already-done → silent.
        if (prior !== 'available') return;
      }

      var def = (typeof NPH.activities.getItemDef === 'function')
        ? NPH.activities.getItemDef(key) : null;
      var label = (def && def.label) || key;
      var img = (def && def.img) || null;

      try {
        NPH.notify(label + ' tracked', {
          source: 'tracked',
          type: 'success',
          image: img,
          ephemeral: true,
          dedupe: 'tracked:' + key,
        });
      } catch (e) { /* never let surfacing break tracking */ }
    }

    // ─── Notification Reminders (NPH.scheduler consumer) ─────────────────────
    // Finishes plan 02 part 3 — when a tracked activity goes on cooldown and the
    // "Activity-ready reminders" toggle is on, schedule a one-shot reminder via
    // the CORE scheduler that fires NPH.notify('<label> is ready') once the
    // cooldown elapses (driven by the scheduler's single driver tab, so it fires
    // once across N open tabs and survives navigation). Marking done / clearing a
    // cooldown cancels the pending reminder. ALL scheduler/notify calls are
    // guarded — load order and module-disabled states vary.

    function reminderId(key) { return 'reminder:' + key; }

    function remindersEnabled() {
      try {
        var cfg = (NPH.core && typeof NPH.core.getModuleConfig === 'function')
          ? NPH.core.getModuleConfig('detectors') : null;
        return !!(cfg && cfg.reminders);
      } catch (e) { return false; }
    }

    // Schedule (or replace, via the stable id) a ready-reminder for `key` at the
    // given cooldown-elapsed timestamp. No-op if reminders are off or the
    // scheduler isn't present.
    function scheduleReminder(key, cooldownUntil) {
      if (!key || typeof cooldownUntil !== 'number') return;
      if (!NPH.scheduler || typeof NPH.scheduler.at !== 'function') return;
      if (!remindersEnabled()) return;
      try {
        NPH.scheduler.at('activity-reminder', cooldownUntil, { key: key }, { id: reminderId(key) });
      } catch (e) { /* never let reminder scheduling break tracking */ }
    }

    // Cancel any pending ready-reminder for `key` (e.g. marked done, or its
    // cooldown was cleared). No-op if the scheduler isn't present.
    function cancelReminder(key) {
      if (!key) return;
      if (!NPH.scheduler || typeof NPH.scheduler.cancel !== 'function') return;
      try { NPH.scheduler.cancel(reminderId(key)); } catch (e) {}
    }

    // The handler the scheduler invokes when a reminder is due. Looks the item
    // up for its label/image and surfaces a toast. Registered once at init.
    if (NPH.scheduler && typeof NPH.scheduler.registerHandler === 'function') {
      try {
        NPH.scheduler.registerHandler('activity-reminder', function (payload) {
          var key = payload && payload.key;
          if (!key || !NPH.notify) return;
          var def = (typeof NPH.activities.getItemDef === 'function')
            ? NPH.activities.getItemDef(key) : null;
          var label = (def && def.label) || key;
          var img = (def && def.img) || null;
          try {
            NPH.notify(label + ' is ready', {
              source: 'reminder',
              type: 'info',
              image: img,
            });
          } catch (e) { /* notify may not be ready in this load order */ }
        });
      } catch (e) { /* scheduler optional */ }
    }

    // ─── Activity Storage Functions ──────────────────────────────────────────
    // These are installed directly onto NPH.activities because detectors and
    // themes already reference NPH.activities.markDone, NPH.activities.getStatus, etc.
    // Core lib provides: NPH.getEntry, NPH.setEntry, NPH.getNST, NPH.getNSTDate

    NPH.activities.needsReset = function (entry) {
      if (!entry || !entry.lastCompleted) return true;
      var now = Date.now();
      if (entry.cooldownUntil) return now >= entry.cooldownUntil;
      var nst = NPH.getNST();
      var todayMidnight = new Date(nst);
      todayMidnight.setHours(0, 0, 0, 0);
      return entry.lastCompleted < todayMidnight.getTime();
    };

    NPH.activities.getStatus = function (entry) {
      if (!entry || !entry.lastCompleted) return 'available';
      if (NPH.activities.needsReset(entry)) return 'available';
      if (entry.cooldownUntil && Date.now() < entry.cooldownUntil) return 'cooldown';
      if (entry.count >= entry.maxCount) return 'done';
      return 'available';
    };

    NPH.activities.markDone = function (key) {
      var prev = NPH.getEntry(key);
      NPH.setEntry(key, { count: 1, maxCount: 1, lastCompleted: Date.now(), cooldownUntil: null });
      // Cooldown cleared → no longer pending a ready-reminder.
      cancelReminder(key);
      _notifyTracked(key, prev, 'done');
    };

    // Richer version: supports defaults merging, increments count, preserves existing entry fields
    NPH.activities.markCompleted = function (key, defaults) {
      var prev = NPH.getEntry(key);
      var entry = NPH.getEntry(key);
      if (!entry) entry = { count: 0, maxCount: 1, cooldownUntil: null, ...defaults };
      if (NPH.activities.needsReset(entry)) { entry.count = 0; entry.cooldownUntil = null; }
      entry.count = Math.min(entry.count + 1, entry.maxCount);
      entry.lastCompleted = Date.now();
      NPH.setEntry(key, entry);
      // Only a real available→done transition surfaces (e.g. count just hit
      // maxCount for the first time this period).
      if (entry.count >= entry.maxCount) _notifyTracked(key, prev, 'done');
      return entry;
    };

    // Set a cooldown that ends at an ABSOLUTE timestamp, rather than "now + N ms"
    // like markCooldown. For activities whose reset is a fixed wall-clock moment
    // (next NST midnight, the upcoming Friday, a server-reported remaining time)
    // rather than a fixed duration from the visit. Same increment + transition-
    // gated toast + ready-reminder scheduling as markCooldown — so detectors that
    // used to hand-roll `setEntry(...)` get the notify hook + reminder for free.
    NPH.activities.markCooldownUntil = function (key, cooldownUntilTs, defaults) {
      var prev = NPH.getEntry(key);
      var entry = NPH.getEntry(key);
      if (!entry) entry = { count: 0, maxCount: 1, cooldownUntil: null, ...defaults };
      if (NPH.activities.needsReset(entry)) entry.count = 0;
      entry.count = Math.min(entry.count + 1, entry.maxCount);
      entry.lastCompleted = Date.now();
      entry.cooldownUntil = cooldownUntilTs;
      NPH.setEntry(key, entry);
      // New cooldown set → schedule a ready-reminder for when it elapses (the
      // stable id makes a fresh cooldown replace any prior pending reminder).
      scheduleReminder(key, entry.cooldownUntil);
      _notifyTracked(key, prev, 'cooldown');
      return entry;
    };

    // Duration form — thin wrapper over markCooldownUntil so both paths share the
    // increment + notify + reminder logic in one place.
    NPH.activities.markCooldown = function (key, cooldownMs, defaults) {
      return NPH.activities.markCooldownUntil(key, Date.now() + cooldownMs, defaults);
    };

    NPH.activities.markCooldownIfNotActive = function (key, ms) {
      var existing = NPH.getEntry(key);
      if (existing && existing.cooldownUntil && existing.cooldownUntil > Date.now()) return;
      NPH.activities.markCooldown(key, ms);
    };

    // Absolute-timestamp variant of markCooldownIfNotActive — no-op when a
    // cooldown is already running, else cooldown until the given timestamp.
    NPH.activities.markCooldownUntilIfNotActive = function (key, cooldownUntilTs, defaults) {
      var existing = NPH.getEntry(key);
      if (existing && existing.cooldownUntil && existing.cooldownUntil > Date.now()) return;
      NPH.activities.markCooldownUntil(key, cooldownUntilTs, defaults);
    };

    NPH.activities.incrementDaily = function (key, maxCount) {
      var now = Date.now();
      var todayNST = NPH.getNSTDate();
      var existing = NPH.getEntry(key);
      var count = 1;
      if (existing && existing.dayNST === todayNST) {
        count = Math.min((existing.count || 0) + 1, maxCount);
      }
      NPH.setEntry(key, { count: count, maxCount: maxCount, lastCompleted: now, cooldownUntil: null, dayNST: todayNST });
      // Surface only when this increment is what reached the daily cap (the
      // available→done transition); earlier plays of a multi-count daily stay
      // silent until the last one completes.
      if (count >= maxCount) _notifyTracked(key, existing, 'done');
    };

    // Force a daily counter straight to its cap — for when the site reports the
    // limit is already reached (e.g. no buy form left) rather than counting an
    // individual play. Fires the available→done transition toast if it wasn't
    // already done this NST day; a no-op toast otherwise (transition-gated).
    NPH.activities.markDailyComplete = function (key, maxCount) {
      var existing = NPH.getEntry(key);
      var todayNST = NPH.getNSTDate();
      NPH.setEntry(key, { count: maxCount, maxCount: maxCount, lastCompleted: Date.now(), cooldownUntil: null, dayNST: todayNST });
      _notifyTracked(key, existing, 'done');
    };

    // ─── Fetch-on-Click Handler ─────────────────────────────────────────────
    // For minigames that return URL-encoded results (Coconut Shy, Cork Gun,
    // Bagatelle). Fetches the process URL, parses the response, shows a
    // floating window with the result, and increments the daily counter.

    var _fetchWin = null; // reuse a single floating window

    NPH.activities.handleFetchClick = function (key, label, url, maxCount) {
      // Fetch the process URL (same-origin, cookies sent automatically)
      fetch(url, { credentials: 'same-origin' }).then(function (res) {
        return res.text();
      }).then(function (text) {
        var params = new URLSearchParams(text.trim());
        var error = params.get('error') || '';
        var success = params.get('success') || '0';
        var totalnp = params.get('totalnp') || '';
        var points = params.get('points') || '0';

        // Increment daily counter
        NPH.activities.incrementDaily(key, maxCount);
        var entry = NPH.getEntry(key);
        var count = entry ? entry.count : 1;

        // Check if we hit the daily limit
        var atLimit = error && (
          error.toLowerCase().includes('no more') ||
          error.toLowerCase().includes("you've had") ||
          error.toLowerCase().includes('let somebody else')
        );
        if (atLimit) {
          var todayNST = NPH.getNSTDate();
          NPH.setEntry(key, { count: maxCount, maxCount: maxCount, lastCompleted: Date.now(), cooldownUntil: null, dayNST: todayNST });
          count = maxCount;
        }

        // Build result HTML
        var resultHTML = '<div class="nph-ui-themed" style="padding:16px; font-family:Calibri,Arial,sans-serif; color:var(--nph-ui-text,#ccc);">'
          + '<div style="font-size:var(--nph-ui-fs-2xl); font-weight:bold; margin-bottom:10px;">' + label + '</div>'
          + '<div style="font-size:var(--nph-ui-fs-lg); margin-bottom:8px; color:var(--nph-ui-text-dim,#999);">'
          + 'Play ' + count + ' / ' + maxCount + '</div>';

        if (error) {
          resultHTML += '<div style="margin:10px 0; padding:10px; background:var(--nph-ui-bg-hover,#252540);'
            + ' border-radius:var(--nph-ui-radius,6px); font-size:var(--nph-ui-fs-lg);">' + error + '</div>';
        }

        if (parseInt(points) > 0) {
          resultHTML += '<div style="margin:6px 0; font-size:var(--nph-ui-fs-lg); color:var(--nph-ui-color-success,#2ecc40);">'
            + 'Points: ' + parseInt(points).toLocaleString() + '</div>';
        }

        if (totalnp) {
          resultHTML += '<div style="margin:6px 0; font-size:var(--nph-ui-fs-md); color:var(--nph-ui-text-dim,#999);">'
            + 'NP on hand: ' + parseInt(totalnp).toLocaleString() + ' NP</div>';
        }

        // Play Again button (unless at limit)
        if (!atLimit) {
          resultHTML += '<div style="margin-top:14px;">'
            + '<button class="nph-ui-btn-primary" data-action="play-again">Play Again</button>'
            + '</div>';
        }

        resultHTML += '</div>';

        // Reuse or create the floating window
        if (_fetchWin && document.body.contains(_fetchWin.el)) {
          _fetchWin.setTitle(label + ' (' + count + '/' + maxCount + ')');
          _fetchWin.setContent(resultHTML);
        } else {
          _fetchWin = NPH.ui.window({
            resizable: true,
            persistPosition: true,
            minimizable: true,
            closable: true,
            id: 'nph-minigame',
            title: label + ' (' + count + '/' + maxCount + ')',
            width: 300,
            height: 240,
            minWidth: 240,
            minHeight: 180,
          });
          _fetchWin.setContent(resultHTML);
        }

        // Bind play again
        var playBtn = _fetchWin.bodyEl.querySelector('[data-action="play-again"]');
        if (playBtn) {
          playBtn.addEventListener('click', function () {
            NPH.activities.handleFetchClick(key, label, url, maxCount);
          });
        }

        // Trigger menu re-render
        window.dispatchEvent(new Event('nph:update'));

      }).catch(function (err) {
        console.error('[NPH] Fetch-on-click failed:', err);
        NPH.ui.showToast('Failed to load ' + label, { type: 'error' });
      });
    };

    // ─── Item & Category Registry ────────────────────────────────────────────
    // Items register themselves with full display metadata. Core reads from
    // localStorage to build the menu dynamically.

    NPH.activities.registerItem = function (def) {
      var cache = _loadRegistry();

      var tags = (def.tags && Array.isArray(def.tags))
        ? def.tags.map(function (t) { return { tag: t.tag, order: t.order || 999 }; })
        : [];

      var item = {
        key: def.key,
        label: def.label,
        url: def.url || '',
        img: def.img || null,
        category: def.category || 'activity',
        // origin: 're-seed guard' axis ('default' | 'user'). Built-ins and
        // anything registered without an explicit origin are 'default', so a
        // future re-seed (plan 09) can update them while leaving user-created
        // items (origin:'user') untouched.
        origin: def.origin === 'user' ? 'user' : 'default',
        tags: tags,
        order: (tags.length > 0 ? tags[0].order : def.order) || 999,
        // trackKey decouples STATUS from identity: an item's tracking/cooldown is
        // resolved against trackKey (falls back to key). Lets two entries in
        // different sections mirror one tracked key, or a menu entry mirror an
        // external detector's key. null → self-track on `key`. See trackKeyOf().
        trackKey: def.trackKey || null,
        hideWhenDone: def.hideWhenDone || false,
        showInMenu: def.showInMenu !== false,
        showInActivities: def.showInActivities !== false,
        timeWindows: def.timeWindows || null,
        markOnClick: def.markOnClick || false,
        fetchOnClick: def.fetchOnClick || null,
        openMode: def.openMode || 'tab',
        gameData: def.gameData || null,
      };
      // Preserve tracking state (lastCompleted, cooldownUntil, count) and user-set
      // gameData carried on the PRIOR registry def for this key. (Tracking state
      // proper lives in `nph:status:<key>` entries; these mirrored fields, if any
      // legacy def had them, are preserved verbatim for backward compatibility.)
      var prev = cache[def.key];
      if (prev) {
        if (prev.lastCompleted) item.lastCompleted = prev.lastCompleted;
        if (prev.cooldownUntil) item.cooldownUntil = prev.cooldownUntil;
        if (prev.count !== undefined) item.count = prev.count;
        if (prev.maxCount !== undefined) item.maxCount = prev.maxCount;
        // Merge gameData: user-set values override defaults, scoreIds are unioned
        if (prev.gameData && item.gameData) {
          var defScoreIds = item.gameData.scoreIds || [];
          item.gameData = Object.assign({}, item.gameData, prev.gameData);
          // Union scoreIds from defaults + stored
          if (defScoreIds.length) {
            var merged = item.gameData.scoreIds || [];
            for (var sii = 0; sii < defScoreIds.length; sii++) {
              if (merged.indexOf(defScoreIds[sii]) === -1) merged.push(defScoreIds[sii]);
            }
            item.gameData.scoreIds = merged;
          }
        } else if (prev.gameData) {
          item.gameData = prev.gameData;
        }
      }

      cache[item.key] = item;
      // Within a batch (e.g. registerDefaults' full re-seed) only touch the
      // cache and mark dirty; the batch wrapper flushes ONCE. Outside a batch,
      // persist immediately via read-merge-write.
      if (_batchDepth > 0) _batchDirty = true;
      else _persistRegistry();
    };

    // Batch entry point so the seed performs a SINGLE persist instead of N
    // localStorage writes. registerDefaults wraps its loop in this.
    NPH.activities.registerItemsBatch = function (fn) {
      _runBatch(fn);
    };

    // Cheap, stable, dependency-free 32-bit string hash (djb2-xor).
    function _djb2(str) {
      var h = 5381;
      for (var i = 0; i < str.length; i++) h = ((h << 5) + h) ^ str.charCodeAt(i);
      return (h >>> 0).toString(36);
    }

    /**
     * Version-gated, batched bulk registration. Run `seedFn` (a loop of
     * registerItem calls) at most ONCE per catalog version: the registry
     * (nph:activities) is the persistent cache, so on subsequent loads — when
     * `signature` is unchanged and the registry is still populated — the whole
     * seed is skipped instead of re-registering everything. When it does run, it
     * runs inside registerItemsBatch (a single persist). This is the recommended
     * pattern for any module that bulk-registers items (official catalog or a
     * third-party module outside the content store): you get caching + batching
     * for free.
     *
     * @param {string}   versionKey  localStorage key holding the last-seeded hash
     *                               (use a 'nph:<id>-seed-version' name).
     * @param {string|*} signature   anything representing the catalog; when it
     *                               changes (add/remove/reorder, or a bumped
     *                               epoch prefix), the seed re-runs. Strings are
     *                               hashed as-is; non-strings are JSON-stringified.
     * @param {Function} seedFn      registers the items (called inside a batch).
     * @param {Object}  [opts]
     * @param {string}  [opts.probeKey] an item key expected to exist after a
     *                               successful seed; if the version matches but
     *                               this key is missing (registry cleared), the
     *                               seed re-runs anyway.
     * @returns {boolean} true if it seeded this call, false if skipped (cached).
     */
    NPH.activities.seedOnce = function (versionKey, signature, seedFn, opts) {
      opts = opts || {};
      if (!versionKey || typeof seedFn !== 'function') return false;
      var sig = typeof signature === 'string' ? signature : JSON.stringify(signature || '');
      var hash = _djb2(sig);
      var stored = null;
      try { stored = localStorage.getItem(versionKey); } catch (e) {}
      var probeKey = opts.probeKey;
      var cached = stored === hash
        && (!probeKey || (typeof NPH.activities.getItemDef === 'function' && NPH.activities.getItemDef(probeKey)));
      if (cached) return false;
      _runBatch(seedFn);
      try { localStorage.setItem(versionKey, hash); } catch (e) {}
      return true;
    };

    NPH.activities.registerTag = function (id, def) {
      var cats = NPH.activities.getCategories();
      cats[id] = {
        label: def.label,
        order: def.order || 99,
        defaultHideWhenDone: def.defaultHideWhenDone || false,
        showInMenu: def.showInMenu !== undefined ? def.showInMenu : true,
      };
      localStorage.setItem(CATEGORIES_KEY, JSON.stringify(cats));
    };

    // Backward compat alias
    NPH.activities.registerCategory = NPH.activities.registerTag;

    NPH.activities.getCategories = function () {
      try {
        var raw = localStorage.getItem(CATEGORIES_KEY);
        return raw ? JSON.parse(raw) : {};
      } catch (e) { return {}; }
    };

    NPH.activities.getItemDef = function (key) {
      var cache = _loadRegistry();
      return cache[key] || null;
    };

    NPH.activities.getAllItems = function () {
      return Object.values(_loadRegistry());
    };

    // ─── Item Providers ──────────────────────────────────────────────────────
    // buildMenuSections consumes a PROVIDER LIST rather than scanning
    // nph:activity:* directly. Each provider is a function returning an array
    // of item-shaped records (same shape registerItem produces). The built-in
    // registry (getAllItems) is the first provider; a future bookmarks module
    // (plan 06) registers its own provider via registerItemProvider so its
    // items flow through the same renderer/ordering path. IDs from any provider
    // may be arbitrary strings (e.g. bm:<uuid>) — the renderer keys items by
    // their own `key` and does not assume they are activity keys.

    var _itemProviders = [];

    NPH.activities.registerItemProvider = function (fn) {
      if (typeof fn === 'function' && _itemProviders.indexOf(fn) === -1) {
        _itemProviders.push(fn);
      }
    };

    // Built-in registry is always the first provider.
    NPH.activities.registerItemProvider(function () {
      return NPH.activities.getAllItems();
    });

    // Gather item records from every registered provider, in registration order.
    function collectProvidedItems() {
      var items = [];
      for (var pi = 0; pi < _itemProviders.length; pi++) {
        var produced;
        try { produced = _itemProviders[pi](); }
        catch (e) { produced = null; }
        if (produced && produced.length) {
          for (var ii = 0; ii < produced.length; ii++) items.push(produced[ii]);
        }
      }
      return items;
    }

    NPH.activities.buildMenuSections = function (settings) {
      settings = settings || {};
      var allItems = collectProvidedItems();
      var registeredCats = NPH.activities.getCategories();
      var customCats = settings.customCategories || {};
      var sectionOverrides = settings.sectionOverrides || {};
      var categories = { ...registeredCats, ...customCats };
      var itemOverrides = settings.itemOverrides || {};

      var sections = {};
      // Loose bucket (Wave 26): on-bar items that carry NO section tags. Instead
      // of synthesizing a category-named section for them (old behavior), we keep
      // them out of the section dropups and surface them so the bar can render
      // each as a DIRECT clickable button. Off-bar (showInMenu:false) tagless
      // items still fall back to a category section so they remain manageable in
      // the Quick Links / panel surfaces.
      var looseItems = [];

      function ensureSection(tagId) {
        if (sections[tagId]) return;
        var catDef = categories[tagId] || { label: tagId, order: 99 };
        var secOverride = sectionOverrides[tagId] || {};
        // Section *sort position* lives on `sectionOrder` (a number). The
        // separate `order` field carries the section's authoritative item-ID
        // list (an Array — see buildMenuSections map() below) and is never read
        // as a sort index.
        var secSortOverride = secOverride.sectionOrder;
        sections[tagId] = {
          id: tagId,
          title: secOverride.label || catDef.label,
          ...catDef,
          order: secSortOverride !== undefined ? secSortOverride : catDef.order,
          showInMenu: (secOverride.showInMenu !== undefined ? secOverride.showInMenu : catDef.showInMenu) !== false,
          isCustom: !!customCats[tagId],
          items: [],
        };
      }

      for (var idx = 0; idx < allItems.length; idx++) {
        var item = allItems[idx];
        var overrides = itemOverrides[item.key] || {};
        if (overrides.deleted) continue;
        var merged = { ...item, ...overrides };

        // Resolve tags: use overridden tags if present, else item tags
        var tags = merged.tags;
        var hasTags = tags && Array.isArray(tags) && tags.length > 0;

        // Normalize category to a tab name (stale items may have section names as category)
        // 'bookmark' (user quick links) and 'quick-link' (built-in/registry quick
        // links, plan 19) are valid categories — tolerate them so they aren't
        // silently coerced to 'activity'.
        var TAB_CATS = ['activity', 'shop', 'game', 'bookmark', 'quick-link'];
        if (TAB_CATS.indexOf(merged.category) === -1) {
          merged.category = 'activity';
        }

        // Section-less items (Wave 26):
        //   • on-bar  (showInMenu !== false) → loose bucket → rendered as a
        //     DIRECT bar button (no dropup). Robust to tags:[] or absent tags.
        //   • off-bar (showInMenu === false) → keep the legacy category-section
        //     fallback so they're still grouped for management surfaces.
        if (!hasTags) {
          if (merged.showInMenu !== false) {
            looseItems.push({ ...merged, _tagOrder: merged.order || 999 });
            continue;
          }
          tags = [{ tag: merged.category || 'dailies', order: merged.order || 999 }];
        }

        // Place item into every section matching its tags
        for (var ti = 0; ti < tags.length; ti++) {
          var tagEntry = tags[ti];
          var tagId = tagEntry.tag;
          if ((sectionOverrides[tagId] || {}).deleted) continue;
          ensureSection(tagId);
          // Clone item with tag-specific order for this section
          var sectionItem = { ...merged, _tagOrder: tagEntry.order || 999 };
          sections[tagId].items.push(sectionItem);
        }
      }

      // Include empty custom categories so they show up for item assignment
      for (var cid in customCats) {
        if ((sectionOverrides[cid] || {}).deleted) continue;
        ensureSection(cid);
      }

      // Order loose (uncategorized, on-bar) items. They share the same bar row
      // as section triggers; honor an explicit ordering override stored under the
      // synthetic '__uncategorized__' section id when present, else fall back to
      // _tagOrder / addedTs like a regular section. NOTE: the id is
      // '__uncategorized__' (trailing underscores) — it MUST match
      // LOOSE_SECTION_ID in the panel and UNCATEGORIZED in nph-bookmarks, which
      // are what the reorder write side keys the override under. A mismatch here
      // silently drops every loose-bucket reorder.
      var looseOrderList = (sectionOverrides['__uncategorized__'] || {}).order;
      var looseOrderIndex = null;
      if (looseOrderList && Array.isArray(looseOrderList)) {
        looseOrderIndex = {};
        for (var li = 0; li < looseOrderList.length; li++) {
          if (looseOrderIndex[looseOrderList[li]] === undefined) looseOrderIndex[looseOrderList[li]] = li;
        }
      }
      looseItems.sort(function (a, b) {
        if (a.pinned && !b.pinned) return -1;
        if (!a.pinned && b.pinned) return 1;
        if (looseOrderIndex) {
          var ai = looseOrderIndex[a.key];
          var bi = looseOrderIndex[b.key];
          var aListed = ai !== undefined;
          var bListed = bi !== undefined;
          if (aListed && bListed) return ai - bi;
          if (aListed) return -1;
          if (bListed) return 1;
        }
        if ((a._tagOrder || 999) !== (b._tagOrder || 999)) {
          return (a._tagOrder || 999) - (b._tagOrder || 999);
        }
        return (a.addedTs || 0) - (b.addedTs || 0);
      });

      var result = Object.values(sections)
        .sort(function (a, b) { return (a.order || 99) - (b.order || 99); })
        .map(function (s) {
          // Section-authoritative ordering (read side): when the override layer
          // carries an explicit `order` array of item IDs for this section,
          // honor it. IDs may come from ANY provider and be arbitrary strings
          // (e.g. bm:<uuid>); unknown IDs are simply absent from the section's
          // items and are ignored. Items not present in the list fall to the
          // end, sorted by their existing _tagOrder / addedTs. (The WRITE path
          // that maintains this array lives in both reorder surfaces: the bar's
          // Manage UI and the activities panel's item sortable.)
          var orderList = (sectionOverrides[s.id] || {}).order;
          var orderIndex = null;
          if (orderList && Array.isArray(orderList)) {
            orderIndex = {};
            for (var oi = 0; oi < orderList.length; oi++) {
              if (orderIndex[orderList[oi]] === undefined) orderIndex[orderList[oi]] = oi;
            }
          }
          return {
            ...s,
            items: s.items.sort(function (a, b) {
              if (a.pinned && !b.pinned) return -1;
              if (!a.pinned && b.pinned) return 1;
              if (orderIndex) {
                var ai = orderIndex[a.key];
                var bi = orderIndex[b.key];
                var aListed = ai !== undefined;
                var bListed = bi !== undefined;
                // Listed items lead, in the override's order; unlisted items
                // trail and fall back to their existing ordering below.
                if (aListed && bListed) return ai - bi;
                if (aListed) return -1;
                if (bListed) return 1;
              }
              if ((a._tagOrder || 999) !== (b._tagOrder || 999)) {
                return (a._tagOrder || 999) - (b._tagOrder || 999);
              }
              return (a.addedTs || 0) - (b.addedTs || 0);
            }),
          };
        });

      // Attach loose items to the returned array (a non-index property) so every
      // existing caller that treats the return value as a plain section array is
      // unaffected, while bar/data builders can read result.looseItems.
      result.looseItems = looseItems;
      return result;
    };

    // ─── Item Override Helpers ───────────────────────────────────────────────

    NPH.activities.setItemOverride = function (key, field, value) {
      var settings = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      if (!settings.itemOverrides) settings.itemOverrides = {};
      if (!settings.itemOverrides[key]) settings.itemOverrides[key] = {};
      settings.itemOverrides[key][field] = value;
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    };

    NPH.activities.getItemOverrides = function (key) {
      try {
        var settings = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
        return (settings.itemOverrides || {})[key] || {};
      } catch (e) { return {}; }
    };

    NPH.activities.addCustomCategory = function (id, label, order) {
      var settings = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      if (!settings.customCategories) settings.customCategories = {};
      settings.customCategories[id] = { label: label, order: order || 99 };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      NPH.activities.registerCategory(id, settings.customCategories[id]);
    };

    NPH.activities.removeCustomCategory = function (id) {
      var settings = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      if (settings.customCategories) delete settings.customCategories[id];
      // Strip deleted section from all item overrides
      if (settings.itemOverrides) {
        for (var key in settings.itemOverrides) {
          var ov = settings.itemOverrides[key];
          if (ov.category === id) delete ov.category;
          if (ov.tags && Array.isArray(ov.tags)) {
            ov.tags = ov.tags.filter(function (t) { return t.tag !== id; });
            if (ov.tags.length === 0) delete ov.tags;
          }
          // Clean up empty override objects
          if (Object.keys(ov).length === 0) delete settings.itemOverrides[key];
        }
      }
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    };

    // ─── Built-in Items (ACTIVITIES) ─────────────────────────────────────────

    // ACTIVITIES moved to lib/nph-content.user.js — alias keeps the
    // registration loop below unchanged.
    var ACTIVITIES = (NPH.content && NPH.content.ACTIVITIES) || [];
    // Plan 19: Quick Links (the bar) are their own catalog (category 'quick-link')
    // — nav shortcuts + mirrors of tracked activities. Seeded alongside ACTIVITIES.
    var QUICK_LINKS = (NPH.content && NPH.content.QUICK_LINKS) || [];

    // Section tag taxonomy now lives in NPH.content.TAGS (plan 18) — a single
    // source for navigation + activity flyout sections (dailies/timed/…, formerly
    // registered by nph-detectors) + the Neopian shop sub-sections. Registered
    // eagerly here every page (registerTag is idempotent); game LETTER sections
    // are registered separately below from GAME_LETTER_SECTIONS.
    // Default order groups: activities (10-49) → navigation (50) → shops (60+) → games (100+)
    var CONTENT_TAGS = (NPH.content && NPH.content.TAGS) || {};
    for (var _tagId in CONTENT_TAGS) {
      if (Object.prototype.hasOwnProperty.call(CONTENT_TAGS, _tagId)) {
        NPH.activities.registerTag(_tagId, CONTENT_TAGS[_tagId]);
      }
    }

    // ─── Built-in catalog (core items + games + shops) ─────────────────────────
    // From lib/nph-content.user.js. Declared here because the seed signature
    // below uses their keys.
    var GAMES = (NPH.content && NPH.content.GAMES) || [];
    var GAME_LETTER_SECTIONS = (NPH.content && NPH.content.GAME_LETTER_SECTIONS) || [];
    // Register the alphabetical game sections as tags with their proper labels
    // ("0 – 9", "A – C", …) so the Games tab shows those instead of the raw key
    // (game-num, game-abc). Hidden from the bar (showInMenu:false), like shops.
    for (var _gls = 0; _gls < GAME_LETTER_SECTIONS.length; _gls++) {
      var _gsec = GAME_LETTER_SECTIONS[_gls];
      NPH.activities.registerTag(_gsec.id, { label: _gsec.label, order: _gsec.order, showInMenu: false });
    }
    var getGameSection = (NPH.content && NPH.content.getGameSection) || function () { return 'game-abc'; };
    var GAME_SCORE_IDS = (NPH.content && NPH.content.GAME_SCORE_IDS) || {};
    var NO_SCORE_IDS   = (NPH.content && NPH.content.NO_SCORE_IDS) || [];
    var SHOPS = (NPH.content && NPH.content.SHOPS) || [];

    // Seed ALL built-in content (core items + games + Neopian shops) ONCE per
    // catalog version, under ONE key (nph:activities is the cache thereafter).
    // Bump the 'v1' epoch for a label/url change a key-only signature won't catch.
    var _builtinSig = 'v6|'  // v6: default openMode reset — activities/quick-links open in the current tab (no more window-bare); Qasan Expellibox stays newtab. v5: section reorg — 8-tag taxonomy (wheels+scratchcards merged, npcost/battledome/account/storage/economy/social retired; pets + navigation added)
      + ACTIVITIES.map(function (it) { return it.key || ''; }).join(',')
      + '|' + QUICK_LINKS.map(function (it) { return it.key || ''; }).join(',')
      + '|' + GAMES.map(function (g) { return g.key || ''; }).join(',')
      + '|' + SHOPS.map(function (sd) { return sd.objType || sd.name || ''; }).join(',');
    NPH.activities.seedOnce('nph:builtin-seed-version', _builtinSig, function () {
      for (var ci = 0; ci < ACTIVITIES.length; ci++) {
        NPH.activities.registerItem(ACTIVITIES[ci]);
      }
      for (var qli = 0; qli < QUICK_LINKS.length; qli++) {
        NPH.activities.registerItem(QUICK_LINKS[qli]);
      }
      // Games sort ALPHABETICALLY by proper label within each letter section.
      // The within-section sort in buildMenuSections keys off each item's tag
      // `order` (_tagOrder); the curated g.order values track KEY order, not
      // label order (e.g. "Wheel of Knowledge"/game-knowledge-wheel, "Alien
      // Vending Machine"/game-vending-machine), so derive a per-game order from
      // its label's alphabetical rank (case-insensitive, localeCompare). This
      // is games-scoped: activities/shops keep their own curated tag orders.
      var _gameLabelRank = {};
      GAMES.slice()
        .sort(function (a, b) {
          return String(a.label || '').localeCompare(String(b.label || ''), undefined, { sensitivity: 'base' });
        })
        .forEach(function (g2, idx) { _gameLabelRank[g2.key] = (idx + 1) * 10; });
      for (var gi = 0; gi < GAMES.length; gi++) {
        var g = GAMES[gi];
        var gameTag = getGameSection(g.label);
        var gameOrder = _gameLabelRank[g.key];
        var defaultScoreIds = GAME_SCORE_IDS[g.key] || null;
        var hasTrophy = !!defaultScoreIds;
        var hasScore = false;
        if (defaultScoreIds) {
          for (var si2 = 0; si2 < defaultScoreIds.length; si2++) {
            if (NO_SCORE_IDS.indexOf(parseInt(defaultScoreIds[si2], 10)) === -1) { hasScore = true; break; }
          }
        }
        NPH.activities.registerItem({
          key: g.key,
          label: g.label,
          url: g.url,
          category: 'game',
          // Catalog-only: games are browsed in the Games tab, never seeded onto
          // the bar / into Quick Links. Filtered by showInActivities in the
          // catalog (still visible there); excluded from the bar + nav set by
          // showInMenu:false. The user opts a game in via "Copy to Quick Links".
          showInMenu: false,
          tags: [{ tag: gameTag, order: gameOrder }],
          gameData: { trophy: 'none', highscore: null, scoreIds: defaultScoreIds, hasScore: hasScore, hasTrophy: hasTrophy },
        });
      }
      for (var shi = 0; shi < SHOPS.length; shi++) {
        var sd = SHOPS[shi];
        var shopUrl = sd.url || ('/objects.phtml?type=shop&obj_type=' + sd.objType);
        var shopPrefix = sd.imgPrefix || 'shopkeepers';
        var shopImg = sd.img || ('https://images.neopets.com/' + shopPrefix + '/w' + sd.objType + '.gif');
        var shopKey = sd.objType ? ('shop-' + sd.objType) : ('shop-' + sd.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
        NPH.activities.registerItem({
          key: shopKey,
          label: sd.name,
          category: 'shop',
          url: shopUrl,
          img: shopImg,
          // Catalog-only (see games note above): browsable in the Shops tab,
          // never seeded onto the bar / into Quick Links.
          showInMenu: false,
          tags: [{ tag: sd.tag, order: (shi + 1) * 10 }],
        });
      }
    }, { probeKey: (ACTIVITIES[0] && ACTIVITIES[0].key) || (GAMES[0] && GAMES[0].key) });

    // User-created custom items — always reconciled (cheap; they change
    // independently of the catalog version). Batched = a single persist.
    (function () {
      try {
        var s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
        var ci2 = s.customItems || {};
        var ckeys = Object.keys(ci2);
        if (!ckeys.length) return;
        if (typeof NPH.activities.registerItemsBatch === 'function') {
          NPH.activities.registerItemsBatch(function () {
            for (var ck = 0; ck < ckeys.length; ck++) NPH.activities.registerItem(ci2[ckeys[ck]]);
          });
        } else {
          for (var k in ci2) NPH.activities.registerItem(ci2[k]);
        }
      } catch (e) { /* skip corrupt */ }
    })();

    // ─── Tab Filtering ─────────────────────────────────────────────────────────
    // Tabs filter items by category (activity/shop/game).
    // Sections within tabs are derived from items' tags.
    // Nav bar shows ALL items grouped by section tags regardless of category.

    // Helper: get section IDs that have items matching a tab category. The
    // 'quick-link' tab matches BOTH quick-link and bookmark items (plan 19).
    function getSectionsForTab(allSections, tabName) {
      var sectionIds = [];
      for (var si = 0; si < allSections.length; si++) {
        var sec = allSections[si];
        var hasItems = tabName === 'all' || sec.items.some(function (item) {
          return tabName === 'quick-link' ? isQuickLink(item) : item.category === tabName;
        });
        if (hasItems) sectionIds.push(sec.id);
      }
      return sectionIds;
    }

    // ─── Settings Access Helpers ─────────────────────────────────────────────
    // The tracker reads/writes settings via NPH.core once it exists,
    // or directly from localStorage as a fallback during init.

    function getSettings() {
      if (NPH.core && NPH.core.getSettings) return NPH.core.getSettings();
      try {
        var raw = localStorage.getItem(SETTINGS_KEY);
        return raw ? JSON.parse(raw) : {};
      } catch (e) { return {}; }
    }

    // ─── Collapse / Sidebar State ────────────────────────────────────────────

    function loadCollapseState() {
      try { return JSON.parse(localStorage.getItem(COLLAPSE_KEY)) || {}; } catch (e) { return {}; }
    }

    function saveCollapseState(state) {
      localStorage.setItem(COLLAPSE_KEY, JSON.stringify(state));
    }

    var sidebarExpanded = localStorage.getItem(SIDEBAR_KEY) !== 'collapsed';

    // ─── Logic Helpers ───────────────────────────────────────────────────────

    function isItemVisible(item) {
      return item.showInMenu !== false;
    }

    // Effective tracking key for an item: status (tracked-state, cooldown, done)
    // is resolved against trackKey, falling back to the entry key. Decouples a
    // menu entry's identity from the status it displays — so duplicate entries
    // can share one tracked key, and entries can mirror an external detector key.
    function trackKeyOf(item) { return (item && (item.trackKey || item.key)) || ''; }

    // Quick Links (plan 19): the bar renders these. Two backing types — built-in/
    // registry quick-links (category 'quick-link') and user bookmarks (category
    // 'bookmark') — both count as quick links. Catalog items (activity/shop/game)
    // are NOT quick links and never render on the bar.
    function isQuickLink(item) {
      return !!item && (item.category === 'quick-link' || item.category === 'bookmark');
    }

    function shouldHideCompleted(item, section, trackedKeys) {
      // Per-item override (hideWhenDoneMenu) wins over item def, which wins over category default
      var hide = item.hideWhenDoneMenu !== undefined ? item.hideWhenDoneMenu
        : item.hideWhenDone !== undefined ? item.hideWhenDone
        : ((section && section.defaultHideWhenDone) || false);
      if (!hide) return false;
      var tk = trackKeyOf(item);
      var isTracked = tk && (trackedKeys.has(tk) || item.markOnClick);
      // Time-window items have an availability cycle even with no tracked entry.
      if (!isTracked && !item.timeWindows) return false;
      var entry = isTracked ? NPH.getEntry(tk) : null;
      var status = isTracked ? NPH.activities.getStatus(entry) : 'available';
      if (item.timeWindows) {
        var tw = getTimeWindowInfo(item.timeWindows);
        status = (tw.inWindow && status !== 'done') ? 'available' : (status === 'done' ? 'done' : 'cooldown');
      }
      // Hide once the item isn't actionable right now: completed for the period
      // ('done') OR waiting out a cooldown / closed time-window ('cooldown').
      // Only 'available' stays visible. This makes "hide when done" work for
      // cooldown-reset items, not just daily/maxCount ones.
      return status === 'done' || status === 'cooldown';
    }

    function getSectionSummary(section, trackedKeys) {
      var available = 0, done = 0, cooldown = 0, tracked = 0;
      for (var i = 0; i < section.items.length; i++) {
        var item = section.items[i];
        if (!isItemVisible(item)) continue;
        if (item.hideStatus) continue;
        var tk = trackKeyOf(item);
        var hasDetector = tk && (trackedKeys.has(tk) || item.markOnClick);
        var hasTimeWindow = !!item.timeWindows;
        if (!hasDetector && !hasTimeWindow) continue;
        tracked++;
        var entry = hasDetector ? NPH.getEntry(tk) : null;
        var status = hasDetector ? NPH.activities.getStatus(entry) : 'available';
        if (hasTimeWindow) {
          var tw = getTimeWindowInfo(item.timeWindows);
          if (tw.inWindow && status !== 'done') {
            status = 'available';
          } else {
            status = 'cooldown';
          }
        }
        if (status === 'done') done++;
        else if (status === 'cooldown') cooldown++;
        else available++;
      }
      return { available: available, done: done, cooldown: cooldown, tracked: tracked };
    }

    function formatRemaining(ms) {
      if (ms <= 0) return '';
      var hours = Math.floor(ms / (60 * 60 * 1000));
      var minutes = Math.floor((ms % (60 * 60 * 1000)) / (60 * 1000));
      if (hours > 0) return hours + 'h' + (minutes > 0 ? minutes + 'm' : '');
      if (minutes > 0) return minutes + 'm';
      return '<1m';
    }

    function formatCooldown(entry) {
      if (!entry || !entry.cooldownUntil) return '';
      return formatRemaining(entry.cooldownUntil - Date.now());
    }

    function getTimeWindowInfo(timeWindows) {
      var nst = NPH.getNST();
      var nowMin = nst.getHours() * 60 + nst.getMinutes();

      var sorted = timeWindows.map(function (w) {
        var sParts = w.start.split(':').map(Number);
        var eParts = w.end.split(':').map(Number);
        return { startMin: sParts[0] * 60 + sParts[1], endMin: eParts[0] * 60 + eParts[1] };
      }).sort(function (a, b) { return a.startMin - b.startMin; });

      for (var i = 0; i < sorted.length; i++) {
        var w = sorted[i];
        if (nowMin >= w.startMin && nowMin < w.endMin) {
          var nextAfter = sorted.find(function (s) { return s.startMin > w.endMin - 1; });
          var minsUntilNext;
          if (nextAfter) {
            minsUntilNext = nextAfter.startMin - nowMin;
          } else {
            minsUntilNext = (1440 - nowMin) + sorted[0].startMin;
          }
          return { inWindow: true, msUntilNext: minsUntilNext * 60 * 1000 };
        }
      }

      var nextStart = sorted.find(function (s) { return s.startMin > nowMin; });
      var minsUntil;
      if (nextStart) {
        minsUntil = nextStart.startMin - nowMin;
      } else {
        minsUntil = (1440 - nowMin) + sorted[0].startMin;
      }

      return { inWindow: false, msUntilNext: minsUntil * 60 * 1000 };
    }

    function getItemStatusInfo(item, trackedKeys) {
      var tk = trackKeyOf(item);
      var isTracked = tk && (trackedKeys.has(tk) || item.markOnClick);
      var entry = isTracked ? NPH.getEntry(tk) : null;
      var status = isTracked ? NPH.activities.getStatus(entry) : 'none';
      var badgeText = '';

      if (item.timeWindows) {
        var tw = getTimeWindowInfo(item.timeWindows);
        if (tw.inWindow && status !== 'done') {
          status = 'available';
        } else {
          status = 'cooldown';
          badgeText = formatRemaining(tw.msUntilNext);
        }
      } else if (status === 'cooldown') {
        badgeText = formatCooldown(entry) || 'wait';
      }

      return { status: status, badgeText: badgeText };
    }

    // ─── Dynamic Menu Sections ───────────────────────────────────────────────

    function getMenuSections() {
      return NPH.activities.buildMenuSections(getSettings());
    }

    function getTrackedKeys() {
      var tracked = new Set();
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k.startsWith(MODULE_PREFIX)) continue;
        try {
          var manifest = JSON.parse(localStorage.getItem(k));
          if (NPH.isModuleEnabled(manifest.id) && manifest.keys) {
            for (var j = 0; j < manifest.keys.length; j++) {
              tracked.add(manifest.keys[j]);
            }
          }
        } catch (e) { /* skip corrupt */ }
      }
      // Union keys contributed by the detector registry (NPH.registerDetector),
      // so a module's detectors count as tracked without a duplicate `keys`
      // manifest. Set membership dedupes against the manifest scan above.
      if (typeof NPH.getDetectorTrackedKeys === 'function') {
        try { NPH.getDetectorTrackedKeys().forEach(function (key) { tracked.add(key); }); }
        catch (e) { /* registry not ready */ }
      }
      return tracked;
    }

    // ─── Data Builders ───────────────────────────────────────────────────────

    function buildMenuData() {
      var nst = NPH.getNST();
      var sections = getMenuSections();
      // Plan 19: the bar renders Quick Links ONLY. Keep quick-link/bookmark items,
      // drop sections left empty; the catalog (activity/shop/game) lives in the
      // panel. buildMenuSections is shared with the panel tabs, so we filter here
      // (the bar-specific data builder) rather than at the source.
      var barSections = [];
      for (var si = 0; si < sections.length; si++) {
        var sec = sections[si];
        var qlItems = (sec.items || []).filter(isQuickLink);
        if (qlItems.length) barSections.push(Object.assign({}, sec, { items: qlItems }));
      }
      var barLoose = (sections.looseItems || []).filter(isQuickLink);
      barSections.looseItems = barLoose;
      return {
        sections: barSections,
        // Section-less on-bar items (Wave 26) — rendered by the bar as direct
        // buttons. Mirrored off the sections array's attached property.
        looseItems: barLoose,
        trackedKeys: getTrackedKeys(),
        expanded: sidebarExpanded,
        collapseState: loadCollapseState(),
        nstTimeStr: nst.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }),
      };
    }

    function buildActivitiesData() {
      return {
        settings: getSettings(),
        sections: getMenuSections(),
        trackedKeys: getTrackedKeys(),
      };
    }

    // ─── Availability Notification Logic ─────────────────────────────────────

    var knownAvailable = new Set();
    var toastDebounceTimer = null;
    var pendingNewlyAvailable = [];

    function getAvailableItems() {
      var trackedKeys = getTrackedKeys();
      var available = new Set();
      if (trackedKeys.size === 0) return available;

      var allSecs = getMenuSections();
      for (var ai = 0; ai < allSecs.length; ai++) {
        var section = allSecs[ai];
        if (!section) continue;
        for (var ii = 0; ii < section.items.length; ii++) {
          var item = section.items[ii];
          if (!isItemVisible(item)) continue;
          if (item.notify === false) continue;
          var info = getItemStatusInfo(item, trackedKeys);
          if (info.status === 'available') available.add(item.key);
        }
      }
      return available;
    }

    function getItemLabel(key) {
      var sections = getMenuSections();
      for (var si = 0; si < sections.length; si++) {
        for (var ii = 0; ii < sections[si].items.length; ii++) {
          if (sections[si].items[ii].key === key) return sections[si].items[ii].label;
        }
      }
      return key;
    }

    function getSectionForKey(key) {
      var sections = getMenuSections();
      for (var si = 0; si < sections.length; si++) {
        for (var ii = 0; ii < sections[si].items.length; ii++) {
          if (sections[si].items[ii].key === key) return sections[si].title;
        }
      }
      return null;
    }

    function getItemUrl(key) {
      var sections = getMenuSections();
      for (var si = 0; si < sections.length; si++) {
        for (var ii = 0; ii < sections[si].items.length; ii++) {
          if (sections[si].items[ii].key === key) return sections[si].items[ii].url || null;
        }
      }
      return null;
    }

    function flushPendingToasts() {
      if (pendingNewlyAvailable.length === 0) return;
      var settings = getSettings();
      if (!settings.notifications || !NPH.renderer) { pendingNewlyAvailable.length = 0; return; }

      var items = pendingNewlyAvailable.splice(0);

      if (items.length <= 5) {
        for (var i = 0; i < items.length; i++) {
          var label = getItemLabel(items[i]);
          var sectionTitle = getSectionForKey(items[i]);
          var url = getItemUrl(items[i]);
          NPH.notify(label + ' is now available', {
            source: 'tracker',
            group: sectionTitle || 'Activity',
            dedupe: items[i],
            ephemeral: true,
            url: url,
          });
        }
      } else {
        var bySec = {};
        for (var j = 0; j < items.length; j++) {
          var sec = getSectionForKey(items[j]) || 'Other';
          bySec[sec] = (bySec[sec] || 0) + 1;
        }
        var parts = Object.entries(bySec).map(function (pair) {
          return pair[1] + ' ' + pair[0];
        }).join(', ');

        NPH.notify(items.length + ' activities now available: ' + parts, {
          source: 'tracker',
          group: 'Activities Ready',
          dedupe: 'tracker-batch',
          ephemeral: true,
        });
      }
    }

    function checkAvailabilityChanges(isInitial) {
      var current = getAvailableItems();

      if (isInitial) {
        current.forEach(function (key) { knownAvailable.add(key); });
        return;
      }

      current.forEach(function (key) {
        if (!knownAvailable.has(key)) {
          knownAvailable.add(key);
          pendingNewlyAvailable.push(key);
        }
      });
      knownAvailable.forEach(function (key) {
        if (!current.has(key)) knownAvailable.delete(key);
      });

      if (pendingNewlyAvailable.length > 0) {
        clearTimeout(toastDebounceTimer);
        toastDebounceTimer = setTimeout(flushPendingToasts, 2000);
      }
    }

    // ════════════════════════════════════════════════════════════════════════════
    // ─── Public API: NPH.activities.* ─────────────────────────────────────────
    // ════════════════════════════════════════════════════════════════════════════
    // Stable contract consumed by the bar (lib/nph-ui.user.js), the activities
    // panel (lib/nph-activities-panel.user.js), and any future custom theme.
    //
    // This block exposes the *registry + state + logic* half of the contract.
    // The panel lib adds the *UI integration* half (openItemEditor, request-
    // render hooks, custom-item CRUD) at its end. By the time any consumer
    // calls into NPH.activities.*, both halves are attached.
    //
    // Legacy aliases on NPH.* and NPH.core.* are preserved below for any
    // existing callers; new code should target NPH.activities.* exclusively.

    NPH.activities = NPH.activities || {};

    // ── Registry ──
    NPH.activities.getItem           = NPH.activities.getItemDef;
    // ── State (per-key activity tracking) ──
    // ── Menu / View Builders ──
    NPH.activities.buildMenuData        = buildMenuData;
    NPH.activities.buildActivitiesData  = buildActivitiesData;
    NPH.activities.getMenuSections      = getMenuSections;
    NPH.activities.getTrackedKeys       = getTrackedKeys;
    NPH.activities.getSectionsForTab    = getSectionsForTab;

    // ── Item State Helpers (for renderers) ──
    NPH.activities.isItemVisible       = isItemVisible;
    NPH.activities.shouldHideCompleted = shouldHideCompleted;
    NPH.activities.getSectionSummary   = getSectionSummary;
    NPH.activities.formatRemaining     = formatRemaining;
    NPH.activities.formatCooldown      = formatCooldown;
    NPH.activities.getTimeWindowInfo   = getTimeWindowInfo;
    NPH.activities.getItemStatusInfo   = getItemStatusInfo;
    NPH.activities.trackKeyOf          = trackKeyOf;
    NPH.activities.isQuickLink         = isQuickLink;

    // (Item-override / custom-category mutations defined below as part of the
    // moved Core API Extensions + Custom Item CRUD blocks.)

    // ── UI State (sidebar / collapse) ──
    // sidebarExpanded is a closure-local var so it needs accessor pairs.
    NPH.activities.getSidebarExpanded = function () { return sidebarExpanded; };
    NPH.activities.setSidebarExpanded = function (b) { sidebarExpanded = !!b; };
    NPH.activities.loadCollapseState  = loadCollapseState;
    NPH.activities.saveCollapseState  = saveCollapseState;

    // ── Settings ──
    NPH.activities.getSettings = getSettings;

    // ── Availability checks (called by the panel's render loop) ──
    NPH.activities.checkAvailabilityChanges = checkAvailabilityChanges;


    // ════════════════════════════════════════════════════════════════════════════
    // ─── Public API: NPH.activities.* (mutations + registration hooks) ───────
    // ════════════════════════════════════════════════════════════════════════════
    // The blocks below were moved here from lib/nph-activities-panel.user.js as
    // part of the contract consolidation. They register a UI-data provider and
    // expose mutation methods (setItemOverride, addCustomItem, etc.) directly on
    // NPH.activities. The panel consumes these via NPH.activities.* like any
    // other consumer.
    // ─── UI Provider Registration ────────────────────────────────────────────

    NPH.registerUIProvider({
      getMenuData: function () {
        return NPH.activities.buildMenuData();
      },
      getActivitiesData: function () {
        return NPH.activities.buildActivitiesData();
      },
    });

    // ─── Core API Extensions ─────────────────────────────────────────────────
    // Install tracker-specific methods onto NPH.core so themes and other
    // modules can access them through the standard API surface.

    if (!NPH.core) NPH.core = {};

    // Logic helpers
    // Sidebar / collapse state
    NPH.activities.toggleSidebar = function () {
      NPH.activities.setSidebarExpanded(!NPH.activities.getSidebarExpanded());
      localStorage.setItem(SIDEBAR_KEY, NPH.activities.getSidebarExpanded() ? 'expanded' : 'collapsed');
      var menuEl = document.getElementById('nph-menu');
      if (menuEl) menuEl.classList.toggle('collapsed', !NPH.activities.getSidebarExpanded());
      if (NPH.renderer) NPH.renderer.renderMenu(NPH.activities.buildMenuData());
    };

    NPH.activities.setCollapseState = function (sectionId, isCollapsed) {
      var state = NPH.activities.loadCollapseState();
      if (isCollapsed) { state[sectionId] = true; }
      else { delete state[sectionId]; }
      NPH.activities.saveCollapseState(state);
    };

    // Item/section override methods (operate on current settings)
    NPH.activities.setItemOverride = function (key, prop, value) {
      var settings = NPH.activities.getSettings();
      if (!settings.itemOverrides) settings.itemOverrides = {};
      if (!settings.itemOverrides[key]) settings.itemOverrides[key] = {};
      settings.itemOverrides[key][prop] = value;
      if (NPH.core.setSetting) {
        NPH.core.setSetting('itemOverrides', settings.itemOverrides);
      } else {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      }
    };

    NPH.activities.clearItemOverrides = function (key) {
      var settings = NPH.activities.getSettings();
      if (settings.itemOverrides) delete settings.itemOverrides[key];
      if (NPH.core.setSetting) {
        NPH.core.setSetting('itemOverrides', settings.itemOverrides || {});
      } else {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      }
    };

    NPH.activities.setSectionOverride = function (sectionId, prop, value) {
      var settings = NPH.activities.getSettings();
      if (!settings.sectionOverrides) settings.sectionOverrides = {};
      if (!settings.sectionOverrides[sectionId]) settings.sectionOverrides[sectionId] = {};
      settings.sectionOverrides[sectionId][prop] = value;
      if (NPH.core.setSetting) {
        NPH.core.setSetting('sectionOverrides', settings.sectionOverrides);
      } else {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      }
    };

    NPH.activities.clearSectionOverrides = function (sectionId) {
      var settings = NPH.activities.getSettings();
      if (settings.sectionOverrides) delete settings.sectionOverrides[sectionId];
      if (NPH.core.setSetting) {
        NPH.core.setSetting('sectionOverrides', settings.sectionOverrides || {});
      } else {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      }
    };

    NPH.activities.addCustomCategory = function (id, label, order) {
      var settings = NPH.activities.getSettings();
      if (!settings.customCategories) settings.customCategories = {};
      settings.customCategories[id] = { label: label, order: order || 99 };
      if (NPH.core.setSetting) {
        NPH.core.setSetting('customCategories', settings.customCategories);
      } else {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      }
      NPH.activities.registerCategory(id, settings.customCategories[id]);
    };

    NPH.activities.removeCustomCategory = function (id) {
      var settings = NPH.activities.getSettings();
      if (settings.customCategories) delete settings.customCategories[id];
      if (settings.sectionOverrides) delete settings.sectionOverrides[id];
      // Strip deleted section's tag from all item overrides
      if (settings.itemOverrides) {
        for (var key in settings.itemOverrides) {
          var ov = settings.itemOverrides[key];
          if (ov.category === id) delete ov.category;
          if (ov.tags && Array.isArray(ov.tags)) {
            ov.tags = ov.tags.filter(function (t) { return t.tag !== id; });
            if (ov.tags.length === 0) delete ov.tags;
          }
          if (Object.keys(ov).length === 0) delete settings.itemOverrides[key];
        }
      }
      if (NPH.core.setSetting) {
        NPH.core.setSetting('customCategories', settings.customCategories || {});
        NPH.core.setSetting('sectionOverrides', settings.sectionOverrides || {});
        NPH.core.setSetting('itemOverrides', settings.itemOverrides || {});
      } else {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      }
    };

    // Unified delete: works for both custom and built-in sections
    NPH.activities.deleteSection = function (id) {
      var settings = NPH.activities.getSettings();
      // Strip this section's tag from all item overrides
      if (settings.itemOverrides) {
        for (var key in settings.itemOverrides) {
          var ov = settings.itemOverrides[key];
          if (ov.category === id) delete ov.category;
          if (ov.tags && Array.isArray(ov.tags)) {
            ov.tags = ov.tags.filter(function (t) { return t.tag !== id; });
            if (ov.tags.length === 0) delete ov.tags;
          }
          if (Object.keys(ov).length === 0) delete settings.itemOverrides[key];
        }
      }
      // Remove from customCategories if applicable
      if (settings.customCategories && settings.customCategories[id]) {
        delete settings.customCategories[id];
      }
      // Mark section as deleted (persists across page loads for built-in sections)
      if (!settings.sectionOverrides) settings.sectionOverrides = {};
      if (!settings.sectionOverrides[id]) settings.sectionOverrides[id] = {};
      settings.sectionOverrides[id].deleted = true;
      if (NPH.core.setSetting) {
        NPH.core.setSetting('customCategories', settings.customCategories || {});
        NPH.core.setSetting('sectionOverrides', settings.sectionOverrides);
        NPH.core.setSetting('itemOverrides', settings.itemOverrides || {});
      } else {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      }
    };

    // ─── Custom Item CRUD ─────────────────────────────────────────────────────

    NPH.activities.isCustomItem = function (key) {
      var settings = NPH.activities.getSettings();
      return !!(settings.customItems && settings.customItems[key]);
    };

    NPH.activities.addCustomItem = function (def) {
      var settings = NPH.activities.getSettings();
      if (!settings.customItems) settings.customItems = {};
      settings.customItems[def.key] = def;
      NPH.activities.registerItem(def);
      if (NPH.core.setSetting) NPH.core.setSetting('customItems', settings.customItems);
      else localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    };

    NPH.activities.updateCustomItem = function (key, updates) {
      var settings = NPH.activities.getSettings();
      if (!settings.customItems || !settings.customItems[key]) return;
      var item = settings.customItems[key];
      for (var p in updates) item[p] = updates[p];
      NPH.activities.registerItem(item);
      if (NPH.core.setSetting) NPH.core.setSetting('customItems', settings.customItems);
      else localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    };

    // Unified delete: works for both custom and built-in items
    NPH.activities.deleteItem = function (key) {
      if (NPH.activities.isCustomItem(key)) {
        NPH.activities.removeCustomItem(key);
      } else {
        NPH.activities.setItemOverride(key, 'deleted', true);
      }
    };

    NPH.activities.removeCustomItem = function (key) {
      var settings = NPH.activities.getSettings();
      if (settings.customItems) delete settings.customItems[key];
      if (settings.itemOverrides) delete settings.itemOverrides[key];
      // Remove the item definition from the consolidated registry (cache + disk).
      var cache = _loadRegistry();
      if (Object.prototype.hasOwnProperty.call(cache, key)) {
        delete cache[key];
        // Read-merge-write but with an explicit delete of this key on disk too.
        var disk = _readRegistryRaw();
        delete disk[key];
        for (var ck in cache) {
          if (Object.prototype.hasOwnProperty.call(cache, ck)) disk[ck] = cache[ck];
        }
        _writeRegistryRaw(disk);
        _registry = disk;
      }
      if (NPH.core.setSetting) {
        NPH.core.setSetting('customItems', settings.customItems || {});
        NPH.core.setSetting('itemOverrides', settings.itemOverrides || {});
      } else {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      }
    };


  } // end initActivities

})();
