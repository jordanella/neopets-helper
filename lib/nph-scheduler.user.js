// ==UserScript==
// @name         Neopets Helper — Core Scheduler
// @namespace    neopets-helper
// @version      1.0.0
// @description  Core NPH.scheduler timing primitive: durable, cross-tab deferred-task scheduling (one-shot + interval) for notification reminders, refreshes, and any module's "do this later" need. Timing/deferral only — NO account actions and NO hidden-iframe dispatch (that stays in the external automation module).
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

  // ─── Constants ─────────────────────────────────────────────────────────────
  var TASKS_KEY  = 'nph:scheduler:tasks';    // durable task records (map id → record)
  var DRIVER_KEY = 'nph:scheduler:driver';   // cross-tab driver-election lock
  var DRIVER_TTL = 60 * 1000;                // a driver lock older than this is stale; TICK_MS must stay < DRIVER_TTL with headroom
  var TICK_MS    = 15 * 1000;                // single own timer cadence
  var MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;  // a due task whose handler never registers is dropped after this

  var TAB_ID = Math.random().toString(36).slice(2, 10) + '-' + Date.now().toString(36);

  // ─── Boot ──────────────────────────────────────────────────────────────────
  // @run-at document-start means NPH may not be assigned yet; poll briefly so
  // the scheduler is available before consumers (activities/notifications) load.
  if (window.NPH) { attach(window.NPH); return; }
  var attempts = 0;
  var poll = setInterval(function () {
    if (window.NPH) { clearInterval(poll); attach(window.NPH); return; }
    if (++attempts > 100) clearInterval(poll);
  }, 50);

  function attach(NPH) {
    if (!NPH) return;
    if (NPH.scheduler && NPH.scheduler._loaded) return;

    // ─── Registered handlers (functions can't be persisted) ──────────────────
    // Modules register a handler by key on load; the scheduler invokes it when
    // a task with that handlerKey is due. A due task with no registered handler
    // WAITS (re-checked next tick) until the owning module loads — or is dropped
    // once it exceeds MAX_AGE_MS (a dead task whose handler never appears).
    var handlers = Object.create(null);

    // ─── Storage helpers (read-merge-write, like the registry/bookmarks) ─────
    function readJSON(k) {
      try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; }
      catch (e) { return null; }
    }
    function writeJSON(k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
    }

    // Tasks persist as a map { [id]: record }. Read fresh each time so a task
    // scheduled in another tab is visible to this tab's driver.
    function readTasks() {
      var t = readJSON(TASKS_KEY);
      return (t && typeof t === 'object') ? t : Object.create(null);
    }
    function writeTasks(map) { writeJSON(TASKS_KEY, map); }

    // ─── Driver lock ─────────────────────────────────────────────────────────
    // Reused from the external scheduler's proven election pattern: a single
    // heartbeat record in localStorage; a lock older than DRIVER_TTL is stale
    // and any tab may claim it. Exactly one tab executes due tasks at a time.
    var bc = (typeof BroadcastChannel !== 'undefined') ? new BroadcastChannel('nph-core-scheduler') : null;

    function readDriver()  { return readJSON(DRIVER_KEY); }
    function writeDriver(o) { writeJSON(DRIVER_KEY, o); }
    function amDriver() {
      var d = readDriver();
      return !!(d && d.tabId === TAB_ID && (Date.now() - d.ts) < DRIVER_TTL);
    }
    function tryClaimDriver() {
      var d = readDriver();
      if (!d || (Date.now() - d.ts) >= DRIVER_TTL) {
        writeDriver({ tabId: TAB_ID, ts: Date.now() });
        if (bc) bc.postMessage({ type: 'driver-claim', tabId: TAB_ID });
        return true;
      }
      if (d.tabId === TAB_ID) { writeDriver({ tabId: TAB_ID, ts: Date.now() }); return true; }
      return false;
    }

    // Release the lock on navigation/close so another open tab takes over
    // promptly instead of waiting out the TTL.
    window.addEventListener('pagehide', function () {
      var d = readDriver();
      if (d && d.tabId === TAB_ID) {
        try { localStorage.removeItem(DRIVER_KEY); } catch (e) {}
        if (bc) bc.postMessage({ type: 'driver-release', tabId: TAB_ID });
      }
    });
    if (bc) {
      bc.addEventListener('message', function (msg) {
        if (msg && msg.data && msg.data.type === 'driver-release') tryClaimDriver();
      });
    }

    function logErr(where, e) {
      if (typeof NPH.logError === 'function') { try { NPH.logError(where, e); return; } catch (_) {} }
      console.error('[NPH scheduler] ' + where, e);
    }

    // ─── Scheduling internals ────────────────────────────────────────────────
    // Idempotent upsert: same id replaces the prior record (read-merge-write).
    function upsert(record) {
      var map = readTasks();
      map[record.id] = record;
      writeTasks(map);
      return record;
    }

    function makeId(handlerKey) {
      return handlerKey + ':' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    }

    // ─── Tick: only the driver tab executes due tasks ────────────────────────
    function tick() {
      // Always refresh / try to claim the driver lock; non-driver tabs return
      // here (they still schedule/cancel via the public API, just don't fire).
      tryClaimDriver();
      if (!amDriver()) return;

      var map = readTasks();
      var now = Date.now();
      var changed = false;

      for (var id in map) {
        if (!Object.prototype.hasOwnProperty.call(map, id)) continue;
        var rec = map[id];
        if (!rec || typeof rec.runAt !== 'number') { delete map[id]; changed = true; continue; }
        if (now < rec.runAt) continue; // not due yet

        var fn = handlers[rec.handlerKey];
        if (typeof fn !== 'function') {
          // Handler not registered yet — WAIT (re-check next tick), unless the
          // task has aged past MAX_AGE_MS, in which case it's dead → drop it.
          var createdAt = (typeof rec.createdAt === 'number') ? rec.createdAt : rec.runAt;
          if (now - createdAt > MAX_AGE_MS) { delete map[id]; changed = true; }
          continue;
        }

        try { fn(rec.payload); }
        catch (e) { logErr('handler ' + rec.handlerKey + ' (' + id + ')', e); }

        if (rec.type === 'interval' && typeof rec.intervalMs === 'number' && rec.intervalMs > 0) {
          // Reschedule the next run. Step forward from the missed runAt so a
          // tab that was closed across several intervals doesn't burst-fire;
          // it fires once now and the next runAt is the upcoming boundary.
          var next = rec.runAt + rec.intervalMs;
          while (next <= now) next += rec.intervalMs;
          rec.runAt = next;
          changed = true;
        } else {
          delete map[id]; // one-shot: remove after firing
          changed = true;
        }
      }

      if (changed) writeTasks(map);
    }

    setInterval(tick, TICK_MS);
    // First sweep shortly after load so a reminder already due at page open
    // fires promptly rather than waiting a full TICK_MS.
    setTimeout(tick, 2000);

    // ─── Public API ──────────────────────────────────────────────────────────
    NPH.scheduler = NPH.scheduler || {};

    // registerHandler(handlerKey, fn) — modules register on load.
    NPH.scheduler.registerHandler = function (handlerKey, fn) {
      if (!handlerKey || typeof fn !== 'function') return false;
      handlers[handlerKey] = fn;
      // A task for this key may already be due — sweep immediately (if driver)
      // so a reminder set on a prior page fires as soon as its owner loads.
      try { tick(); } catch (e) { logErr('post-register tick', e); }
      return true;
    };

    // at(handlerKey, runAtTs, payload, { id? }) — one-shot at an absolute time.
    NPH.scheduler.at = function (handlerKey, runAtTs, payload, opts) {
      if (!handlerKey || typeof runAtTs !== 'number' || !isFinite(runAtTs)) return null;
      opts = opts || {};
      var id = opts.id || makeId(handlerKey);
      return upsert({
        id: id,
        handlerKey: handlerKey,
        type: 'once',
        runAt: runAtTs,
        intervalMs: null,
        payload: (payload != null ? payload : null),
        createdAt: Date.now(),
      }).id;
    };

    // in(handlerKey, delayMs, payload, { id? }) — one-shot after a delay.
    NPH.scheduler.in = function (handlerKey, delayMs, payload, opts) {
      var d = (typeof delayMs === 'number' && isFinite(delayMs)) ? delayMs : 0;
      return NPH.scheduler.at(handlerKey, Date.now() + Math.max(0, d), payload, opts);
    };

    // every(handlerKey, intervalMs, payload, { id }) — recurring. First run is
    // one interval out; reschedules itself after each fire.
    NPH.scheduler.every = function (handlerKey, intervalMs, payload, opts) {
      if (!handlerKey || typeof intervalMs !== 'number' || !isFinite(intervalMs) || intervalMs <= 0) return null;
      opts = opts || {};
      var id = opts.id || makeId(handlerKey);
      return upsert({
        id: id,
        handlerKey: handlerKey,
        type: 'interval',
        runAt: Date.now() + intervalMs,
        intervalMs: intervalMs,
        payload: (payload != null ? payload : null),
        createdAt: Date.now(),
      }).id;
    };

    // cancel(id) — remove a task by id (no-op if absent).
    NPH.scheduler.cancel = function (id) {
      if (!id) return false;
      var map = readTasks();
      if (!Object.prototype.hasOwnProperty.call(map, id)) return false;
      delete map[id];
      writeTasks(map);
      return true;
    };

    // list() — snapshot of current task records (introspection / Data tab).
    NPH.scheduler.list = function () {
      var map = readTasks();
      var out = [];
      for (var id in map) {
        if (Object.prototype.hasOwnProperty.call(map, id)) out.push(map[id]);
      }
      return out;
    };

    NPH.scheduler.amDriver = amDriver;
    NPH.scheduler.tabId = TAB_ID;
    NPH.scheduler._loaded = true;
  }
})();
