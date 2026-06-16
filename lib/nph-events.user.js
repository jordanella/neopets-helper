// ==UserScript==
// @name         Neopets Helper — Central Event Log
// @namespace    neopets-helper
// @version      1.0.0
// @description  Unified event store. Modules call NPH.logEvent({ source, type, message, ... }) to record activity; entries go into the 'events' IDB store so an events browser UI can filter, search, and chart across modules.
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

  // ─── Setup ─────────────────────────────────────────────────────────────────

  const NPH = window.NPH;
  if (!NPH) { console.warn('[NPH Events] Core not loaded'); return; }

  // ─── Store Registration ────────────────────────────────────────────────────

  // The events store is registered here (not in any user-facing module) so it
  // exists unconditionally for any consumer that calls NPH.logEvent. Uses the
  // public NPH.db.defineStores API exposed by core for framework-bundled libs.
  NPH.db.defineStores([
    { name: 'events', indexes: ['timestamp', 'source', 'type', 'url'] }
  ]);

  // ─── Public API ────────────────────────────────────────────────────────────

  // Append a structured event to the central log.
  //
  // Usage:
  //   NPH.logEvent({
  //     source: 'fishing',          // module id
  //     type: 'catch',              // module-defined event type
  //     message: 'Caught: Old Boot',
  //     image: '//images.neopets.com/items/old_boot.gif',
  //     detail: 'Fishing skill: 42',
  //     url: window.location.href,
  //   });
  //
  // Deduplicates against the immediately-prior event (same source + message
  // + url) so a refresh/navigation doesn't double-log. Returns the new record
  // id, or null if deduped or if the write failed.
  NPH.logEvent = async function (entry) {
    const record = {
      timestamp: entry.timestamp || new Date().toISOString(),
      source: entry.source || null,
      type: entry.type || null,
      message: entry.message || '',
      url: entry.url || window.location.href,
      image: entry.image || null,
      icon: entry.icon || null,
      detail: entry.detail || null,
      data: entry.data || null,
    };

    // Deduplicate: skip if the most recent event has the same source + message + url
    try {
      const recent = await NPH.db.getAll('events', { direction: 'prev', limit: 1 });
      const last = recent[0];
      if (last && last.source === record.source && last.message === record.message && last.url === record.url) return null;
    } catch (e) { /* store may not be ready yet — proceed */ }

    try {
      const id = await NPH.db.add('events', record);
      console.log('[NPH] Event logged (' + record.source + '):', record.message);
      return id;
    } catch (e) {
      console.warn('[NPH] Failed to log event:', e);
      return null;
    }
  };

})();
