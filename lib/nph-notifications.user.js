// ==UserScript==
// @name         Neopets Helper — Notifications
// @namespace    neopets-helper
// @version      1.0.0
// @description  Persistent notification log with cross-tab sync, pruning, and toast dispatching for NPH.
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

  initNotifications(window.NPH);

  function initNotifications(NPH) {

    // ─── Constants ────────────────────────────────────────────────────────────

    var NOTIFY_LOG_KEY = 'nph:notification-log';
    var NOTIFY_META_KEY = 'nph:notification-meta';
    var SETTINGS_KEY = 'nph:settings';

    // Shared fallback thumbnail for toasts + the events browser when an entry
    // carries no image/icon. Exposed on NPH so the events panel uses the exact
    // same literal (keep these identical if ever changed).
    var NOTIF_PLACEHOLDER_IMG = 'https://images.neopets.com/ncmall/2012/history_capsule_adv/icons/capsule_available.png';
    NPH._notifPlaceholderImg = NOTIF_PLACEHOLDER_IMG;

    // Attribute-safe escaping for URLs interpolated into src="…"/href="…".
    function _attrEsc(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/"/g, '&quot;')
        .replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    // ─── State ────────────────────────────────────────────────────────────────

    var _pendingToasts = [];
    var _toastDebounce = null;
    var _notifyDedupeSet = new Set();
    var _liveSeq = 0;

    // Listeners array — take ownership of pre-registered listeners from the stub
    var _notifyListeners = NPH._notifyListeners || [];
    NPH._notifyListeners = _notifyListeners;

    // Live notifications — entries with `state` ('queued'/'running'/'success'/
    // 'error') are kept in memory so callers can update them in place via
    // their returned handle. Listeners are dispatched an `eventMeta` second
    // argument ({ kind: 'create'|'update'|'dismiss', changedFields, ... }) so
    // renderers can maintain a 1:1 DOM mirror with surgical updates. Once an
    // entry transitions to a terminal state ('success' or 'error') it
    // auto-removes from `_liveEntries` after `FINAL_LINGER_MS` so the
    // success ✓ flashes briefly before fading.
    var _liveEntries = new Map(); // id → entry
    var _liveHandles = new Map(); // id → handle
    var FINAL_LINGER_MS = 4500;
    var LIVE_STATES = ['queued', 'running', 'success', 'error'];
    function _isLiveState(s) {
      return s && LIVE_STATES.indexOf(s) >= 0;
    }
    function _isTerminalState(s) {
      return s === 'success' || s === 'error';
    }

    function _dispatchListeners(entry, eventMeta) {
      eventMeta = eventMeta || { kind: 'create' };
      for (var i = 0; i < _notifyListeners.length; i++) {
        try { _notifyListeners[i](entry, eventMeta); } catch (e) { /* ignore */ }
      }
    }

    // ─── Log Persistence ──────────────────────────────────────────────────────

    function _loadLog() {
      try {
        var raw = localStorage.getItem(NOTIFY_LOG_KEY);
        return raw ? JSON.parse(raw) : [];
      } catch (e) { return []; }
    }

    function _saveLog(log) {
      localStorage.setItem(NOTIFY_LOG_KEY, JSON.stringify(log));
    }

    function _loadMeta() {
      try {
        var raw = localStorage.getItem(NOTIFY_META_KEY);
        return raw ? JSON.parse(raw) : { seqId: 0, lastSeenTs: 0 };
      } catch (e) { return { seqId: 0, lastSeenTs: 0 }; }
    }

    function _saveMeta(meta) {
      localStorage.setItem(NOTIFY_META_KEY, JSON.stringify(meta));
    }

    function _nextId() {
      var meta = _loadMeta();
      meta.seqId++;
      _saveMeta(meta);
      return 'n-' + meta.seqId;
    }

    // ─── Pruning ──────────────────────────────────────────────────────────────

    function _getNotifyConfig() {
      try {
        var s = JSON.parse(localStorage.getItem(SETTINGS_KEY));
        var ms = s && s.moduleSettings && s.moduleSettings['nph-notifications'];
        return ms || {};
      } catch (e) { return {}; }
    }

    // Known emitters — sources that emit through NPH.notify across the
    // framework, surfaced in the settings mute list even before they've ever
    // logged an entry. The settings UI unions these with the distinct
    // `source` values actually observed in the log.
    var KNOWN_SOURCES = ['tracked', 'tracker', 'random-event', 'bookmarks', 'sdb', 'nph-core'];
    NPH._notifyKnownSources = KNOWN_SOURCES;

    // Distinct sources observed in the persisted log, unioned with the known
    // emitters above. Used by the Notifications settings surface to build the
    // per-source mute list. Returns sorted, de-duped strings.
    NPH._getObservedNotifySources = function () {
      var seen = {};
      var log = NPH.notifications || [];
      for (var i = 0; i < log.length; i++) {
        var s = log[i] && log[i].source;
        if (s) seen[s] = true;
      }
      for (var k = 0; k < KNOWN_SOURCES.length; k++) seen[KNOWN_SOURCES[k]] = true;
      return Object.keys(seen).sort();
    };

    // Friendly display label for a notification/event `source`. The raw slug
    // stays the stored value + the mute/filter key — this is DISPLAY ONLY.
    // Resolution order: built-in framework source → registered module name →
    // activity item label → Title-Cased slug. Shared by the events browser and
    // the settings mute list so the two never drift. Add new framework emitters
    // to SOURCE_LABELS; module-sourced notifications resolve via their manifest.
    // Sources emitted by the framework itself (the activities/notifications libs,
    // core) that aren't tied to a single module id. Module-emitted sources should
    // be named via the module's own `notifySources` manifest field instead — see
    // NPH.notifySourceLabel below and the random-event-logger for an example.
    var SOURCE_LABELS = {
      'tracked': 'Activity tracking',
      'tracker': 'Activity alerts',
      'reminder': 'Reminders',
      'bookmarks': 'Bookmarks',
      'sdb': 'Safety Deposit Box',
      'repo': 'Updates',
      'nph-core': 'System',
    };
    function _titleCaseSlug(src) {
      return String(src == null ? '' : src)
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, function (ch) { return ch.toUpperCase(); });
    }
    NPH.notifySourceLabel = function (src) {
      if (!src) return '';
      // 1. Built-in framework sources (the framework owns these slugs).
      if (SOURCE_LABELS[src]) return SOURCE_LABELS[src];
      try {
        if (NPH.core && typeof NPH.core.getAllModuleManifests === 'function') {
          // 2. A module's declared notifySources map { slug: label } — lets a
          //    module name a custom source slug that isn't its own module id.
          var mans = NPH.core.getAllModuleManifests();
          for (var i = 0; i < mans.length; i++) {
            var ns = mans[i] && mans[i].notifySources;
            if (ns && typeof ns === 'object' && ns[src]) return ns[src];
          }
        }
        // 3. Source === a module id → that module's display name.
        if (NPH.core && typeof NPH.core.getModuleManifest === 'function') {
          var man = NPH.core.getModuleManifest(src);
          if (man && man.name) return man.name;
        }
      } catch (e) {}
      // 4. Source === an activity item key → its item label.
      try {
        if (NPH.activities && typeof NPH.activities.getItemDef === 'function') {
          var def = NPH.activities.getItemDef(src);
          if (def && def.label) return def.label;
        }
      } catch (e) {}
      // 5. Title-Case the slug.
      return _titleCaseSlug(src);
    };

    // Per-source mute lookup. `mutedSources` is a map { source: true } in the
    // nph-notifications module config; a truthy entry suppresses display.
    function _isSourceMuted(source) {
      if (!source) return false;
      var cfg = _getNotifyConfig();
      var muted = cfg.mutedSources;
      return !!(muted && muted[source]);
    }
    NPH._isNotifySourceMuted = _isSourceMuted;

    function _pruneLog(log) {
      var cfg = _getNotifyConfig();
      var mode = cfg.retention || 'count';
      if (mode === 'all') return log;

      // Never auto-prune sticky undismissed entries
      var sticky = [];
      var rest = [];
      for (var i = 0; i < log.length; i++) {
        if (log[i].sticky && !log[i].dismissed) sticky.push(log[i]);
        else rest.push(log[i]);
      }

      if (mode === 'count') {
        var max = cfg.retentionCount || 500;
        if (rest.length > max) rest.splice(0, rest.length - max);
      } else if (mode === 'age') {
        var cutoff = Date.now() - ((cfg.retentionDays || 30) * 86400000);
        for (var j = rest.length - 1; j >= 0; j--) {
          if (rest[j].ts < cutoff) rest.splice(j, 1);
        }
      }

      return sticky.concat(rest);
    }

    // ─── In-Memory Cache ──────────────────────────────────────────────────────

    NPH.notifications = _loadLog();

    // ─── Public API ───────────────────────────────────────────────────────────
    // Replaces the thin stub from core with the real implementation.

    NPH.notify = function (message, opts) {
      opts = opts || {};

      // Dedupe check (applies to logged, ephemeral, and live)
      if (opts.dedupe) {
        if (_notifyDedupeSet.has(opts.dedupe)) return null;
        _notifyDedupeSet.add(opts.dedupe);
        setTimeout(function () { _notifyDedupeSet.delete(opts.dedupe); }, 10000);
      }

      var isLive = _isLiveState(opts.state);

      // Ephemeral toasts default to persistent (duration 0) unless configured otherwise.
      // Logged events default to 6s auto-dismiss on the toast.
      // Live entries don't use `duration` — they linger until terminal + FINAL_LINGER_MS.
      var defaultDuration;
      if (opts.duration !== undefined) {
        defaultDuration = opts.duration;
      } else if (opts.ephemeral) {
        var cfg = _getNotifyConfig();
        defaultDuration = cfg.ephemeralDuration !== undefined ? cfg.ephemeralDuration : 0;
      } else {
        defaultDuration = 6000;
      }

      var entry = {
        // Live entries get their own id namespace; logged get sequential; ephemeral get null
        id: isLive ? ('live-' + (++_liveSeq)) : (opts.ephemeral ? null : _nextId()),
        message: message,
        type: opts.type || 'info',
        source: opts.source || null,
        group: opts.group || null,
        title: opts.title || null,
        groupId: opts.groupId || null,
        ts: Date.now(),
        url: opts.url || null,
        icon: opts.icon || null,
        // Single item image; live ops swap it per status update (handle.update
        // ({ image })) to reflect the item currently being processed.
        image: opts.image || null,
        detail: opts.detail || null,
        sticky: opts.sticky || false,
        actions: opts.actions || null,
        silent: opts.silent || false,
        ephemeral: opts.ephemeral || false,
        duration: defaultDuration,
        // Live fields
        state: isLive ? opts.state : null,
        progress: opts.progress !== undefined ? opts.progress : null,
        cancellable: opts.cancellable || false,
        lingerMs: opts.lingerMs !== undefined ? opts.lingerMs : FINAL_LINGER_MS,
        // Log-only fields (not set by caller)
        read: false,
        dismissed: false,
      };

      // ── Live path ───────────────────────────────────────────────────────
      // Live entries don't persist to the log (transient progress).
      // Callers wanting a log record should call NPH.notify() again at
      // completion without a `state` field.
      if (isLive) {
        _liveEntries.set(entry.id, entry);
        var handle = _createHandle(entry);
        _liveHandles.set(entry.id, handle);
        _dispatchListeners(entry, { kind: 'create' });
        if (_isTerminalState(entry.state) && !entry.sticky) {
          handle._scheduleLinger();
        }
        return handle;
      }

      // ── Non-live path (existing behavior) ───────────────────────────────

      // Per-source mute: a muted source is LOGGED to history (the record still
      // exists) but its toast/display is suppressed. We force `silent` so the
      // toast queue below skips it. To honour "still log it", a muted entry is
      // also de-ephemeralized — ephemeral entries normally skip the log, so we
      // promote it to a real logged record (with a sequential id) so the
      // history shows what was silenced. Listeners still fire so badges/history
      // stay accurate. Caller `opts.silent` is honoured independently.
      if (entry.source && _isSourceMuted(entry.source)) {
        entry.silent = true;
        if (entry.ephemeral) {
          entry.ephemeral = false;
          if (entry.id == null) entry.id = _nextId();
        }
      }

      // Persist to log (unless ephemeral)
      if (!entry.ephemeral) {
        NPH.notifications.push(entry);
        var pruned = _pruneLog(NPH.notifications);
        NPH.notifications = pruned;
        _saveLog(pruned);
      }

      _dispatchListeners(entry, { kind: 'create' });

      // Queue toast (unless silent)
      if (!entry.silent) {
        _pendingToasts.push(entry);
        clearTimeout(_toastDebounce);
        _toastDebounce = setTimeout(_flushToasts, 1500);
      }

      return null;
    };

    NPH.onNotify = function (fn) {
      _notifyListeners.push(fn);
    };

    // ─── Live Entry Handle ────────────────────────────────────────────────
    // Returned by NPH.notify({ state: 'queued'|'running'|... }). Lets the
    // caller update the entry in place (progress, message, state), register
    // a cancellation handler, or dismiss it early. Methods are no-ops once
    // the entry has been dismissed/removed from the live map.

    function _createHandle(entry) {
      var id = entry.id;
      var cancelHandler = null;
      var lingerTimer = null;
      var handle;

      function _scheduleLinger() {
        if (lingerTimer) clearTimeout(lingerTimer);
        var ms = entry.lingerMs !== undefined ? entry.lingerMs : FINAL_LINGER_MS;
        lingerTimer = setTimeout(function () {
          var h = _liveHandles.get(id);
          if (h) h.dismiss();
        }, ms);
      }
      function _clearLinger() {
        if (lingerTimer) { clearTimeout(lingerTimer); lingerTimer = null; }
      }

      handle = {
        id: id,

        update: function (partial) {
          var existing = _liveEntries.get(id);
          if (!existing || !partial) return;
          var changed = [];
          var previousState = existing.state;
          for (var k in partial) {
            if (!Object.prototype.hasOwnProperty.call(partial, k)) continue;
            if (existing[k] !== partial[k]) {
              existing[k] = partial[k];
              changed.push(k);
            }
          }
          if (changed.length === 0) return;
          var meta = { kind: 'update', changedFields: changed };
          if (changed.indexOf('state') >= 0) meta.previousState = previousState;
          _dispatchListeners(existing, meta);

          // Terminal → linger then auto-dismiss (unless sticky)
          if (changed.indexOf('state') >= 0) {
            if (_isTerminalState(existing.state) && !existing.sticky) {
              _scheduleLinger();
            } else if (!_isTerminalState(existing.state)) {
              _clearLinger();
            }
          }
        },

        cancel: function (reason) {
          var existing = _liveEntries.get(id);
          if (!existing) return;
          var ctx = {
            reason: reason || 'user',
            source: existing.source,
            state: existing.state,
          };
          if (cancelHandler) {
            // Handler owns the response — it can update() to a terminal
            // state, update() the message to explain why it can't cancel,
            // or call dismiss() itself. The framework does NOT auto-dismiss
            // when a handler is registered, so handlers can keep the row
            // alive for in-flight operations that survive the cancel click.
            try { cancelHandler(ctx); } catch (e) { /* ignore */ }
          } else {
            // No handler → user wanted the row gone. Dismiss outright.
            handle.dismiss();
          }
        },

        dismiss: function () {
          var existing = _liveEntries.get(id);
          if (!existing) return;
          _liveEntries.delete(id);
          _liveHandles.delete(id);
          _clearLinger();
          _dispatchListeners(existing, { kind: 'dismiss' });
        },

        onCancel: function (fn) {
          cancelHandler = fn;
        },

        _scheduleLinger: _scheduleLinger,
      };

      return handle;
    }

    // ─── Live Entry Inspection ────────────────────────────────────────────
    // Renderers (and tests) can enumerate current live entries without
    // having to hold every handle returned from notify().

    NPH.getLiveEntries = function () {
      var out = [];
      _liveEntries.forEach(function (e) { out.push(e); });
      return out;
    };

    NPH.getLiveHandle = function (id) {
      return _liveHandles.get(id) || null;
    };

    // ─── Toast Rendering (tab-local) ──────────────────────────────────────────

    function _flushToasts() {
      if (_pendingToasts.length === 0) return;
      if (!NPH.renderer) { _pendingToasts.length = 0; return; }

      var items = _pendingToasts.splice(0);
      var TB = NPH.themeBase;

      // Unified renderer: an event toast is just an entry with autoDismissMs and
      // no live `state`. Both event + live toasts render as the same .nph-toast
      // card via showEntryToast. The legacy showToast HTML path is kept only as a
      // fallback for a custom renderer predating showEntryToast.
      var useEntry = typeof NPH.renderer.showEntryToast === 'function';

      if (items.length <= 5) {
        for (var i = 0; i < items.length; i++) {
          var n = items[i];
          if (useEntry) {
            n.autoDismissMs = n.duration;
            NPH.renderer.showEntryToast(n);
            continue;
          }
          var title = n.title || n.group || n.source || '';
          var imgSrc = n.image || n.icon || NOTIF_PLACEHOLDER_IMG;
          var html = '<div class="nph-toast-row">'
            +   '<span class="nph-toast-img-cell"><img class="nph-toast-img" src="' + _attrEsc(imgSrc) + '" alt=""></span>'
            +   '<div class="nph-toast-main">'
            +     (title ? '<div class="nph-toast-title">' + _attrEsc(title) + '</div>' : '')
            +     '<div class="nph-toast-body">' + _attrEsc(n.message) + '</div>'
            +   '</div>'
            + '</div>';
          if (n.url) {
            html = '<a href="' + _attrEsc(n.url) + '" style="color:inherit;text-decoration:none;display:block">' + html + '</a>';
          }
          NPH.renderer.showToast(html, { duration: n.duration });
        }
      } else {
        var grouped = {};
        for (var j = 0; j < items.length; j++) {
          var key = items[j].group || items[j].source || 'Other';
          grouped[key] = (grouped[key] || 0) + 1;
        }
        var parts = Object.entries(grouped).map(function (pair) {
          return '<span class="nph-toast-count">' + pair[1] + '</span> ' + _attrEsc(pair[0]);
        }).join(', ');
        var groupedMsg = items.length + ' new: ' + parts
          + ' <span class="nph-toast-see-all" style="cursor:pointer;text-decoration:underline;margin-left:4px">See all</span>';

        var card = useEntry
          ? NPH.renderer.showEntryToast({ title: 'Notifications', message: groupedMsg, autoDismissMs: 8000 })
          : NPH.renderer.showToast(
              '<div class="nph-toast-row">'
              +   '<span class="nph-toast-img-cell"><img class="nph-toast-img" src="' + _attrEsc(NOTIF_PLACEHOLDER_IMG) + '" alt=""></span>'
              +   '<div class="nph-toast-main">'
              +     '<div class="nph-toast-title">Notifications</div>'
              +     '<div class="nph-toast-body">' + groupedMsg + '</div>'
              +   '</div>'
              + '</div>',
              { duration: 8000 }
            );
        if (card && TB) {
          var seeAll = card.querySelector('.nph-toast-see-all');
          if (seeAll) seeAll.addEventListener('click', function (e) {
            e.stopPropagation();
            TB.openEvents();
            if (TB.dismissToast) TB.dismissToast(card);
          });
        }
      }
    }

    // ─── Cross-Tab Sync ───────────────────────────────────────────────────────
    // When another tab writes to the log, update our in-memory copy and badge.
    // Do NOT show toasts — the originating tab already handled that.

    window.addEventListener('storage', function (e) {
      if (e.key === NOTIFY_LOG_KEY) {
        NPH.notifications = _loadLog();
        // Notify listeners so badge/panel can update
        window.dispatchEvent(new CustomEvent('nph:notifications-changed'));
      }
    });

    // ─── Notification Management ──────────────────────────────────────────────

    function _getUnseenCount() {
      var meta = _loadMeta();
      var count = 0;
      for (var i = 0; i < NPH.notifications.length; i++) {
        if (NPH.notifications[i].ts > meta.lastSeenTs && !NPH.notifications[i].dismissed) count++;
      }
      return count;
    }

    function _markNotificationsSeen() {
      var meta = _loadMeta();
      meta.lastSeenTs = Date.now();
      _saveMeta(meta);
      window.dispatchEvent(new CustomEvent('nph:notifications-changed'));
    }

    function _dismissNotification(id) {
      for (var i = 0; i < NPH.notifications.length; i++) {
        if (NPH.notifications[i].id === id) {
          NPH.notifications[i].dismissed = true;
          break;
        }
      }
      _saveLog(NPH.notifications);
      window.dispatchEvent(new CustomEvent('nph:notifications-changed'));
    }

    function _clearNotifications(opts) {
      opts = opts || {};
      if (opts.keepSticky) {
        NPH.notifications = NPH.notifications.filter(function (e) { return e.sticky && !e.dismissed; });
      } else {
        NPH.notifications = [];
      }
      _saveLog(NPH.notifications);
      window.dispatchEvent(new CustomEvent('nph:notifications-changed'));
    }

    // ─── Install onto NPH.core ──────────────────────────────────────────────
    // NPH.core is created near the end of core's init. Use NPH.ready() to
    // ensure it exists before we install management functions.

    NPH.ready(function () {
      NPH.core.getUnseenCount = _getUnseenCount;
      NPH.core.markNotificationsSeen = _markNotificationsSeen;
      NPH.core.dismissNotification = _dismissNotification;
      NPH.core.clearNotifications = _clearNotifications;
    }, { requireRenderer: false });

    // ─── Flush Queued Messages ──────────────────────────────────────────────
    // Any calls to NPH.notify() that happened before this module loaded
    // were queued by the core stub. Replay them now through the real impl.
    // If the queued call was live (returned a deferred handle from the
    // stub), bind that deferred handle to the real handle so any buffered
    // .update()/.cancel()/.dismiss()/.onCancel() calls replay onto it.

    var queue = NPH._notifyQueue || [];
    NPH._notifyQueue = [];
    for (var qi = 0; qi < queue.length; qi++) {
      var item = queue[qi];
      var result = NPH.notify(item.message, item.opts);
      if (item.deferred && result && typeof item.deferred._bind === 'function') {
        item.deferred._bind(result);
      }
    }

    // ─── Module Registration ──────────────────────────────────────────────────

    NPH.registerModule({
      id: 'nph-notifications',
      name: 'Notifications',
      description: 'Persistent notification log with cross-tab sync. Configure toasts, retention, per-source mute, and browse history in the Notifications tab.',
      version: NPH.version,
      author: 'jordanella',
      category: 'core',
      tags: ['core'],
      defaultEnabled: true,
      config: [
        { key: 'detectorToasts', type: 'toggle', label: 'Tracking confirmation toasts',
          description: 'Show a brief "✓ tracked" toast the first time a detector marks an activity done or on cooldown this period. Off by default — opt in if you want a confirmation each time something is tracked.',
          default: false },
        { key: 'retention', type: 'select', label: 'Keep notifications',
          default: 'count',
          options: [
            { value: 'all', label: 'Forever' },
            { value: 'count', label: 'Last N entries' },
            { value: 'age', label: 'For N days' },
          ]},
        { key: 'retentionCount', type: 'number', label: 'Max entries',
          default: 500, min: 50, max: 10000, showWhen: 'retention' },
        { key: 'retentionDays', type: 'number', label: 'Max age (days)',
          default: 30, min: 1, max: 365, showWhen: 'retention' },
        { key: 'ephemeralDuration', type: 'select', label: 'Reminder toasts',
          description: 'How long "activity ready" toasts stay on screen',
          default: 0,
          options: [
            { value: 0, label: 'Until dismissed' },
            { value: 6000, label: '6 seconds' },
            { value: 10000, label: '10 seconds' },
            { value: 30000, label: '30 seconds' },
          ]},
      ],
      data: [
        { key: NOTIFY_LOG_KEY, label: 'Notification History',
          type: 'log', description: 'All logged notifications from modules' },
        { key: NOTIFY_META_KEY, label: 'Notification Metadata',
          type: 'config', description: 'Read cursor and sequence counter' },
      ],
    });

  } // end initNotifications

})();
