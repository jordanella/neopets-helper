// ==UserScript==
// @name         Neopets Helper — Game Scores & Trophies
// @namespace    neopets-helper
// @version      1.0.0
// @description  Reads high scores and trophies, updating game metadata in localStorage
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

  // ─── Setup ─────────────────────────────────────────────────────────────────

  var NPH = window.NPH; // May be null inside iframes (core skips init there)
  var path = window.location.pathname;

  // Standalone install is @match-narrowed to mygamescores / prizes, but when
  // bundled into the framework (bundle-framework.py concatenates this into the bundle)
  // we run on every Neopets page. Gate before the localStorage scan so we
  // don't pay that cost on irrelevant pages.
  var isGameScoresPage = path.indexOf('/mygamescores.phtml') !== -1;
  var isPrizesPage = path.indexOf('/prizes.phtml') !== -1;
  if (!isGameScoresPage && !isPrizesPage) return;

  // Support both normal page and iframe-reparented content
  var pageRoot = document.querySelector('td.content') || document.querySelector('#nph-iframe-content') || document;

  // ─── State ─────────────────────────────────────────────────────────────────

  // Lookup tables built from registered game items. The item REGISTRY now lives
  // in the consolidated nph:activities map (read via NPH.activities.getAllItems
  // / getItemDef), so the resolved value is the bare item KEY, not a storage
  // key. Populated by the "Build Lookups" pass below, then read by the Run:
  // blocks (which round-trip the def through getItemDef + registerItem).
  var allGameKeys = [];       // all item keys for game items
  var scoreIdToKey = {};      // scoreId → item key (from previous syncs)
  var urlGameIdToKey = {};    // game_id from URL → item key
  var nameToKey = {};         // exact lowercase label → item key
  var normNameToKey = {};     // normalized label → item key

  // ─── Helpers ───────────────────────────────────────────────────────────────

  function normName(s) {
    return s.toLowerCase()
      .replace(/^the\s+/, '')
      .replace(/[''!:.,\-]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Resolve a gamescores/trophy ID to an item key
  function resolveById(id) {
    return scoreIdToKey[id] || urlGameIdToKey[id] || null;
  }

  // Resolve by name with fuzzy matching → item key
  function resolveByName(name) {
    var lower = name.toLowerCase();
    if (nameToKey[lower]) return nameToKey[lower];
    var norm = normName(name);
    if (normNameToKey[norm]) return normNameToKey[norm];
    // Fuzzy: containment or shared-prefix matching
    var bestKey = null;
    var bestLen = 0;
    for (var key in normNameToKey) {
      if (key.length < 4) continue;
      // Either contains the other
      if (norm.indexOf(key) !== -1 || key.indexOf(norm) !== -1) {
        if (key.length > bestLen) { bestKey = key; bestLen = key.length; }
        continue;
      }
      // Shared prefix: "pyramid bonus" ↔ "pyramids" → shared prefix "pyramid"
      var shorter = norm.length < key.length ? norm : key;
      var longer = norm.length < key.length ? key : norm;
      if (shorter.length >= 5 && longer.indexOf(shorter.substring(0, shorter.length - 1)) === 0) {
        if (shorter.length > bestLen) { bestKey = key; bestLen = shorter.length; }
      }
    }
    return bestKey ? normNameToKey[bestKey] : null;
  }

  // ─── Build Lookups ─────────────────────────────────────────────────────────

  // Read registered game items from the consolidated registry and populate the
  // lookup tables defined in State above. Values are bare item keys.
  var _allItems = [];
  try {
    if (NPH.activities && typeof NPH.activities.getAllItems === 'function') {
      _allItems = NPH.activities.getAllItems() || [];
    }
  } catch (e) { _allItems = []; }

  for (var i = 0; i < _allItems.length; i++) {
    var item = _allItems[i];
    if (!item || item.category !== 'game' || !item.key) continue;
    var ik = item.key;
    allGameKeys.push(ik);

    // URL game_id lookup
    if (item.url) {
      var urlMatch = item.url.match(/game_id=(\d+)/);
      if (urlMatch) urlGameIdToKey[urlMatch[1]] = ik;
    }

    // Previously stored scoreIds
    if (item.gameData && item.gameData.scoreIds) {
      for (var si = 0; si < item.gameData.scoreIds.length; si++) {
        scoreIdToKey[item.gameData.scoreIds[si]] = ik;
      }
    }
    // Legacy single scoreId
    if (item.gameData && item.gameData.scoreId) {
      scoreIdToKey[item.gameData.scoreId] = ik;
    }

    // Name lookups
    if (item.label) {
      nameToKey[item.label.toLowerCase()] = ik;
      normNameToKey[normName(item.label)] = ik;
    }
  }

  // ─── Run: High Scores (mygamescores.phtml) ─────────────────────────────────

  if (isGameScoresPage) {
    var rows = pageRoot.querySelectorAll('table tr');
    var updated = 0;
    var matched = {};  // track which storage keys we already matched (avoid duplicates)

    for (var r = 1; r < rows.length; r++) {
      var cells = rows[r].querySelectorAll('td');
      if (cells.length < 3) continue;

      var link = cells[0].querySelector('a');
      if (!link) continue;
      var href = link.getAttribute('href') || '';
      var idMatch = href.match(/game_id=(\d+)/);
      if (!idMatch) continue;
      var gameId = idMatch[1];

      var scoreText = cells[1].textContent.trim();
      var scoreMatch = scoreText.match(/([\d,]+)\s*Points/);
      var score = scoreMatch ? parseInt(scoreMatch[1].replace(/,/g, ''), 10) : null;

      var rankText = cells[2].textContent.trim();
      var ranking = rankText.replace(/\s*\(advance at.*$/, '').trim();

      var gameName = (link.textContent || '').trim();

      // Find matching game item (bare item key)
      var storageKey = resolveById(gameId);
      if (!storageKey) storageKey = resolveByName(gameName);
      if (!storageKey) continue;

      try {
        var entry = NPH.activities.getItemDef(storageKey);
        if (!entry) continue;
        if (!entry.gameData) entry.gameData = {};

        // Store as scores array
        if (!entry.gameData.scores) entry.gameData.scores = [];
        // Remove existing entry for this scoreId
        entry.gameData.scores = entry.gameData.scores.filter(function (s) { return s.id !== gameId; });
        entry.gameData.scores.push({ id: gameId, name: gameName, score: score, ranking: ranking });

        // Store scoreIds array for future lookups
        if (!entry.gameData.scoreIds) entry.gameData.scoreIds = [];
        if (entry.gameData.scoreIds.indexOf(gameId) === -1) {
          entry.gameData.scoreIds.push(gameId);
        }

        // Keep legacy fields updated with the best score
        var best = entry.gameData.scores.reduce(function (a, b) { return (b.score || 0) > (a.score || 0) ? b : a; });
        entry.gameData.highscore = best.score;
        entry.gameData.ranking = best.ranking;

        // Clean up old single scoreId
        delete entry.gameData.scoreId;

        // Persist back into the consolidated registry via the public API.
        NPH.activities.registerItem(entry);
        if (!matched[storageKey]) { updated++; matched[storageKey] = true; }
      } catch (e) { /* skip corrupt */ }
    }

    console.log('[NPH Game Scores] Updated %d game scores', updated);
    if (updated > 0 && NPH && NPH.ui && NPH.ui.showToast) {
      NPH.ui.showToast('Updated ' + updated + ' game scores', { type: 'success' });
    }
  }

  // ─── Run: Trophies (prizes.phtml) ──────────────────────────────────────────

  if (isPrizesPage) {
    // Trophy images: //images.neopets.com/trophies/{id}_{tier}.gif
    // Tier: 1 = gold, 2 = silver, 3 = bronze
    // Alt text contains game name: "Runner-up at Tyranu Evavu!!" or "CHAMPION!!!"
    var TIER_MAP = { '1': 'gold', '2': 'silver', '3': 'bronze' };

    var imgs = pageRoot.querySelectorAll('img');
    var trophyUpdated = 0;

    for (var ti = 0; ti < imgs.length; ti++) {
      var img = imgs[ti];
      var src = img.getAttribute('src') || '';

      // Stop at pet prizes (different image path)
      if (src.indexOf('games/trophies/') !== -1) break;

      var trophyMatch = src.match(/trophies\/(\d+)_(\d)\.gif/);
      if (!trophyMatch) continue;

      var trophyId = trophyMatch[1];
      var tier = TIER_MAP[trophyMatch[2]] || 'bronze';

      // Try to resolve by stored scoreId first
      var trophyKey = resolveById(trophyId);

      // Fall back to alt text name matching
      if (!trophyKey) {
        var alt = (img.getAttribute('alt') || '').trim();
        // Alt format: "Runner-up at X!!" or "Third place at X!!" or "X CHAMPION!!!"
        var nameFromAlt = alt
          .replace(/\s*CHAMPION[!]*$/i, '')
          .replace(/^Runner-up at\s*/i, '')
          .replace(/^Third place at\s*/i, '')
          .replace(/[!]+$/, '')
          .trim();
        if (nameFromAlt) trophyKey = resolveByName(nameFromAlt);
      }

      if (!trophyKey) continue;

      try {
        var tEntry = NPH.activities.getItemDef(trophyKey);
        if (!tEntry) continue;
        if (!tEntry.gameData) tEntry.gameData = {};
        tEntry.gameData.trophy = tier;
        // Also store the trophyId for future reference
        if (!tEntry.gameData.scoreIds) tEntry.gameData.scoreIds = [];
        if (tEntry.gameData.scoreIds.indexOf(trophyId) === -1) {
          tEntry.gameData.scoreIds.push(trophyId);
        }
        // Persist back into the consolidated registry via the public API.
        NPH.activities.registerItem(tEntry);
        trophyUpdated++;
      } catch (e) { /* skip corrupt */ }
    }

    console.log('[NPH Game Scores] Updated %d trophies', trophyUpdated);
    if (trophyUpdated > 0 && NPH && NPH.ui && NPH.ui.showToast) {
      NPH.ui.showToast('Updated ' + trophyUpdated + ' trophies', { type: 'success' });
    }
  }

})();
