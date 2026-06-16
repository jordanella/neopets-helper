// ==UserScript==
// @name         Neopets Helper — Kadoatery Helper
// @namespace    neopets-helper
// @version      1.0.0
// @description  Shows prices and one-click Shop Wizard links for the items Kadoaties are asking for
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/games/kadoatery/*
// @match        https://neopets.com/games/kadoatery/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // ─── Shared Library ──────────────────────────────────────────────────────────

  const NPH = window.NPH;
  if (!NPH) { console.warn('[NPH Kadoatery] Shared library not loaded'); return; }

  NPH.registerModule({
    id: 'kadoatery-helper',
    name: 'Kadoatery Helper',
    description: 'Shows prices and one-click Shop Wizard links for the items unfed Kadoaties are asking for',
    version: '1.0.0',
    author: 'jordanella',
    category: 'helper',
    tags: ['helper', 'price'],
    defaultEnabled: true,
    keys: [],
    requires: { lib: '>=1.0.0', modules: ['items'] },
    stores: [
      { name: 'kad-feeds', keyPath: 'kid',
        indexes: ['feeder', 'color', 'slot', 'firstSeen', 'fedTs', 'kadName'] },
    ],
    config: [
      { key: '_friends', type: 'section', label: 'Friends' },
      { key: 'friends', type: 'list', label: 'Friend usernames',
        description: 'Cells fed by these users get a highlighted background',
        placeholder: 'username',
        default: [] },
      { key: '_stats', type: 'section', label: 'Stats' },
      { key: 'enableStats', type: 'toggle', label: 'Log feed observations',
        description: 'Record each kad sighting and feed to a local database (click the 📊 button on the page to view stats)',
        default: true },
    ],
    // Deferred until `items` module is initialized — guarantees NPH.items
    // exists before main() touches it.
    init() { main(); },
  });

  if (!NPH.isModuleEnabled('kadoatery-helper')) return;

  const SDB_INV_KEY = 'nph:sdb-inventory';

  function getConfig(key, fallback) {
    try {
      const s = JSON.parse(localStorage.getItem('nph:settings'));
      const ms = s && s.moduleSettings && s.moduleSettings['kadoatery-helper'];
      return (ms && ms[key] !== undefined) ? ms[key] : fallback;
    } catch { return fallback; }
  }

  // ─── Find unfed Kadoatie items ────────────────────────────────────────────

  function findUnfedItems() {
    const results = [];
    const cells = document.querySelectorAll('td[align="center"][valign="top"]');

    for (const cell of cells) {
      if (cell.textContent.includes('Thanks,')) continue;
      if (!cell.textContent.includes('You should give it')) continue;

      const boldEls = cell.querySelectorAll('strong');
      const boldEl = boldEls[boldEls.length - 1];
      if (!boldEl) continue;

      const name = boldEl.textContent.trim();
      if (!name) continue;

      results.push({ name, boldEl, cell });
    }

    return results;
  }

  // ─── Cell observation (fed + unfed) ───────────────────────────────────────

  // Every kad cell in DOM order; index is the slot (0-based).
  function findAllKadCells() {
    const cells = document.querySelectorAll('td[align="center"][valign="top"]');
    const results = [];
    let slot = 0;
    for (const cell of cells) {
      const isFed = cell.textContent.includes('Thanks,');
      const isUnfed = cell.textContent.includes('You should give it');
      if (!isFed && !isUnfed) continue;
      results.push({ cell, slot, isFed, isUnfed });
      slot++;
    }
    return results;
  }

  // Pull the kid out of the feed link (process_kadoatie.phtml?kid=...).
  // Falls back to any numeric query param if the canonical name changes.
  function extractKid(cell) {
    const a = cell.querySelector('a[href*="kadoatie"]');
    if (!a) return null;
    const href = a.getAttribute('href') || '';
    const kidMatch = href.match(/[?&]kid=([^&#]+)/i);
    if (kidMatch) return kidMatch[1];
    const numMatch = href.match(/[?&](\w+)=(\d+)\b/);
    return numMatch ? numMatch[2] : null;
  }

  // Kad color = the first underscore-delimited segment of the kad image
  // filename (e.g. "yellow_kadoatie.gif" → "yellow").
  function extractColor(cell) {
    const img = cell.querySelector('img:not(.nph-kad-food-img)');
    if (!img) return null;
    const src = img.getAttribute('src') || img.src || '';
    const m = src.match(/\/([^\/]+)\.(?:gif|png|jpg|jpeg)$/i);
    if (!m) return null;
    return m[1].split('_')[0].toLowerCase();
  }

  // Kad's pet name — the first <b>/<strong> in the cell, before "is hungry"
  // or "is very sad" text.
  function extractKadName(cell) {
    const bold = cell.querySelector('b, strong');
    return bold ? bold.textContent.trim() : null;
  }

  // Feeder username from a fed cell. Prefer the userlookup link; fall back
  // to parsing "Thanks, NAME!" from the cell text.
  function extractFeeder(cell) {
    const a = cell.querySelector('a[href*="userlookup.phtml"]');
    if (a) {
      const href = a.getAttribute('href') || '';
      const m = href.match(/[?&]user=([^&#]+)/i);
      if (m) return decodeURIComponent(m[1]);
      const txt = a.textContent.trim();
      if (txt) return txt;
    }
    const m = cell.textContent.match(/Thanks,\s*([^!,\s][^!,]*?)\s*!/);
    return m ? m[1].trim() : null;
  }

  // ─── Friend / self highlight ──────────────────────────────────────────────

  const DEFAULT_FRIEND_BG = '#fddbff';
  const DEFAULT_SELF_BG = '#c7e6ff';

  function validHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) ? v : fallback;
  }

  function getFriendColor() {
    return validHex(getConfig('friendColor', DEFAULT_FRIEND_BG), DEFAULT_FRIEND_BG);
  }

  function getSelfColor() {
    return validHex(getConfig('selfColor', DEFAULT_SELF_BG), DEFAULT_SELF_BG);
  }

  // Best-effort detection of the logged-in player's username. The first
  // userlookup link outside a kad cell is the side-nav "Welcome, X" link.
  function detectUsername() {
    const links = document.querySelectorAll('a[href*="userlookup.phtml?user="]');
    for (const a of links) {
      if (a.closest('td[align="center"][valign="top"]')) continue;
      const href = a.getAttribute('href') || '';
      const m = href.match(/[?&]user=([^&#]+)/);
      if (m) return decodeURIComponent(m[1]);
    }
    return null;
  }

  function getSelfUsername() {
    const explicit = getConfig('selfUsername', '');
    if (explicit && String(explicit).trim()) return String(explicit).trim();
    return detectUsername();
  }

  function applyFeederHighlight(cell, feeder) {
    if (!feeder) return;
    const needle = feeder.toLowerCase();

    // Self takes precedence over the friends list.
    const self = getSelfUsername();
    if (self && self.toLowerCase() === needle) {
      cell.style.background = getSelfColor();
      cell.classList.add('nph-kad-self');
      return;
    }

    const friends = getConfig('friends', []);
    if (!Array.isArray(friends) || friends.length === 0) return;
    if (friends.some(f => String(f).trim().toLowerCase() === needle)) {
      cell.style.background = getFriendColor();
      cell.classList.add('nph-kad-friend');
    }
  }

  // ─── Feed-log persistence ─────────────────────────────────────────────────

  async function recordObservations() {
    if (!getConfig('enableStats', true)) return;
    if (!NPH.db) return;

    const now = Date.now();
    const cells = findAllKadCells();

    // Pull every existing record up front so we can stitch fed cells (which
    // carry no kid) to the matching snapshot at the same slot. IDB indexes
    // skip null values, so a `fedTs IS NULL` index query won't work — full
    // scan it is. The store stays small (~16 cells per page load), so this
    // is fine.
    let all = [];
    try { all = (await NPH.db.getAll('kad-feeds')) || []; }
    catch (_) { all = []; }
    const bySlot = new Map();
    for (const rec of all) {
      if (rec && rec.slot != null) {
        if (!bySlot.has(rec.slot)) bySlot.set(rec.slot, []);
        bySlot.get(rec.slot).push(rec);
      }
    }

    const writes = [];
    for (const c of cells) {
      const color = extractColor(c.cell);
      const kadName = extractKadName(c.cell);

      if (c.isUnfed) {
        const rawKid = extractKid(c.cell);
        if (!rawKid) continue;
        const boldEls = c.cell.querySelectorAll('strong');
        const itemEl = boldEls[boldEls.length - 1];
        const item = itemEl ? itemEl.textContent.trim() : null;

        // Upsert: keep the original firstSeen if we already have a matching
        // unfed record. If the existing record for this kid is already fed
        // (meaning kid is persistent across cycles), don't clobber it —
        // suffix the key so this cycle gets its own row.
        let existing = null;
        try { existing = await NPH.db.get('kad-feeds', rawKid); } catch (_) { /* */ }
        const kid = (existing && existing.fedTs) ? (rawKid + ':' + now) : rawKid;
        writes.push({
          kid,
          kadName,
          color,
          slot: c.slot,
          item,
          feeder: null,
          firstSeen: existing && !existing.fedTs && existing.firstSeen ? existing.firstSeen : now,
          fedTs: null,
          observedAt: now,
        });
      } else if (c.isFed) {
        const feeder = extractFeeder(c.cell);
        applyFeederHighlight(c.cell, feeder);
        if (!feeder) continue;

        // Fed cells still link to the kadoatie (just not the feed action),
        // so extractKid usually finds the same kid we stored on the unfed
        // snapshot. Look that up first — exact-key upsert, no stitching
        // needed.
        const kid = extractKid(c.cell);
        let existing = null;
        if (kid) {
          try { existing = await NPH.db.get('kad-feeds', kid); } catch (_) { /* */ }
        }

        if (existing) {
          writes.push(Object.assign({}, existing, {
            feeder,
            fedTs: existing.fedTs || now,
            observedAt: now,
          }));
          continue;
        }

        // No prior record for this kid (or kid couldn't be extracted).
        // Try to stitch by slot+kadName+color as a fallback.
        const candidates = (bySlot.get(c.slot) || []).filter(
          r => r.kadName === kadName && r.color === color
        );
        let match = candidates.find(r => r.fedTs == null);
        if (!match) {
          match = candidates.find(r =>
            (r.feeder || '').toLowerCase() === feeder.toLowerCase()
          );
        }

        if (match) {
          writes.push(Object.assign({}, match, {
            feeder,
            fedTs: match.fedTs || now,
            observedAt: now,
            // If the new lookup found a kid but the match doesn't have it,
            // adopt the kid going forward.
            kid: kid || match.kid,
          }));
        } else {
          // Last resort: synthesize. Content-derived key so refreshes upsert.
          const synthKid = kid || ('fed:' + c.slot
            + ':' + (kadName || '')
            + ':' + feeder.toLowerCase()
            + ':' + (color || ''));
          writes.push({
            kid: synthKid,
            kadName,
            color,
            slot: c.slot,
            item: null,
            feeder,
            firstSeen: now,
            fedTs: now,
            observedAt: now,
          });
        }
      }
    }

    if (writes.length === 0) return;
    try {
      if (typeof NPH.db.putMany === 'function') await NPH.db.putMany('kad-feeds', writes);
      else for (const w of writes) await NPH.db.put('kad-feeds', w);
    } catch (e) {
      console.warn('[NPH Kadoatery] Failed to persist observations:', e);
    }
  }

  // Friend highlight on every fed cell, run independent of stats logging so
  // it works even when stats are disabled.
  function highlightFriends() {
    const cells = document.querySelectorAll('td[align="center"][valign="top"]');
    for (const cell of cells) {
      if (!cell.textContent.includes('Thanks,')) continue;
      const feeder = extractFeeder(cell);
      applyFeederHighlight(cell, feeder);
    }
  }

  // ─── Stats viz ────────────────────────────────────────────────────────────

  function topN(map, n) {
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  }

  function fmtDate(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], {
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
  }

  function fmtNP(n) {
    if (n == null) return '—';
    return NPH.formatNP(n);
  }

  // Per-feeder aggregate, used by the user drill-down view.
  function aggregateFeeder(records, feeder, priceFor) {
    const needle = feeder.toLowerCase();
    const agg = {
      feeder, total: 0, spend: 0,
      colors: new Map(), items: new Map(), slots: new Map(),
      kads: new Map(),
      firstFed: null, lastFed: null,
      expensiveFeeds: [], // [{item, price, ts, kadName, color}]
    };
    for (const r of records) {
      if (!r || !r.feeder || r.feeder.toLowerCase() !== needle) continue;
      agg.total++;
      const price = priceFor(r.item);
      if (price) agg.spend += price;
      if (r.color)   agg.colors.set(r.color, (agg.colors.get(r.color) || 0) + 1);
      if (r.item)    agg.items.set(r.item,  (agg.items.get(r.item)  || 0) + 1);
      if (r.slot != null) agg.slots.set(r.slot, (agg.slots.get(r.slot) || 0) + 1);
      if (r.kadName) agg.kads.set(r.kadName, (agg.kads.get(r.kadName) || 0) + 1);
      const ts = r.fedTs || r.observedAt;
      if (ts) {
        if (agg.firstFed == null || ts < agg.firstFed) agg.firstFed = ts;
        if (agg.lastFed  == null || ts > agg.lastFed)  agg.lastFed  = ts;
      }
      if (r.item) {
        agg.expensiveFeeds.push({
          item: r.item, price: price || 0, ts,
          kadName: r.kadName, color: r.color,
        });
      }
    }
    agg.expensiveFeeds.sort((a, b) => b.price - a.price);
    return agg;
  }

  // Leaderboard categories. Pure functions on records + price lookup.
  function topFeeders(records, n) {
    const counts = new Map();
    for (const r of records) {
      if (!r || !r.feeder) continue;
      const k = r.feeder.toLowerCase();
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    // Preserve original casing for display.
    const display = new Map();
    for (const r of records) {
      if (r && r.feeder) display.set(r.feeder.toLowerCase(), r.feeder);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([k, v]) => ({ feeder: display.get(k) || k, count: v }));
  }

  function biggestSpenders(records, priceFor, n) {
    const totals = new Map();
    const display = new Map();
    for (const r of records) {
      if (!r || !r.feeder || !r.item) continue;
      const price = priceFor(r.item);
      if (!price) continue;
      const k = r.feeder.toLowerCase();
      totals.set(k, (totals.get(k) || 0) + price);
      display.set(k, r.feeder);
    }
    return [...totals.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([k, v]) => ({ feeder: display.get(k) || k, spend: v }));
  }

  function mostExpensiveFeeds(records, priceFor, n) {
    const list = [];
    for (const r of records) {
      if (!r || !r.item || !r.feeder) continue;
      const price = priceFor(r.item);
      if (!price) continue;
      list.push({
        item: r.item, price, feeder: r.feeder,
        kadName: r.kadName, color: r.color,
        ts: r.fedTs || r.observedAt,
      });
    }
    list.sort((a, b) => b.price - a.price);
    return list.slice(0, n);
  }

  function colorDistribution(records) {
    const counts = new Map();
    for (const r of records) {
      if (!r || !r.color) continue;
      counts.set(r.color, (counts.get(r.color) || 0) + 1);
    }
    return topN(counts, 999);
  }

  // ─── Friends config (read + write) ────────────────────────────────────────

  const SETTINGS_KEY = 'nph:settings';
  const MODULE_ID = 'kadoatery-helper';

  function getFriends() {
    const list = getConfig('friends', []);
    return Array.isArray(list) ? list.slice() : [];
  }

  function saveFriends(list) {
    saveModuleSetting('friends', list);
  }

  function saveFriendColor(hex) {
    saveModuleSetting('friendColor', hex);
  }

  function saveSelfColor(hex) {
    saveModuleSetting('selfColor', hex);
  }

  function saveModuleSetting(key, value) {
    let s;
    try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; }
    catch { s = {}; }
    if (!s.moduleSettings) s.moduleSettings = {};
    if (!s.moduleSettings[MODULE_ID]) s.moduleSettings[MODULE_ID] = {};
    s.moduleSettings[MODULE_ID][key] = value;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  }

  // ─── Stats window shell ───────────────────────────────────────────────────

  const STATS_STYLE = `
    .nph-kstats-root { padding:0; font:12px Calibri,Arial,sans-serif;
      color:var(--nph-ui-text); background:var(--nph-ui-bg);
      display:flex; flex-direction:column; height:100%; }
    .nph-kstats-header { display:flex; align-items:center; gap:6px;
      padding:8px 10px; border-bottom:1px solid var(--nph-ui-border); }
    .nph-kstats-tabs { display:flex; gap:4px; }
    .nph-kstats-tab { padding:4px 10px; cursor:pointer; border:1px solid var(--nph-ui-border);
      border-radius:3px; background:var(--nph-ui-bg); color:var(--nph-ui-text);
      font:inherit; }
    .nph-kstats-tab.active { background:var(--nph-ui-window-header-bg); color:var(--nph-ui-window-header-fg); border-color:var(--nph-ui-window-header-bg); }
    .nph-kstats-spacer { flex:1; }
    .nph-kstats-summary { font-size:11px; color:var(--nph-ui-text-dim); margin-right:8px; }
    .nph-kstats-iconbtn { padding:3px 8px; cursor:pointer; font-size:11px;
      background:transparent; color:var(--nph-ui-text-dim); border:1px solid var(--nph-ui-border);
      border-radius:3px; }
    .nph-kstats-iconbtn:hover { color:var(--nph-ui-text); }
    .nph-kstats-iconbtn.danger:hover { color:var(--nph-ui-color-error); border-color:var(--nph-ui-color-error); }
    .nph-kstats-body { flex:1; overflow:auto; padding:10px; }
    .nph-kstats-empty { padding:30px; text-align:center; color:var(--nph-ui-text-dim); }

    .nph-kstats-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
    .nph-kstats-card { border:1px solid var(--nph-ui-border); border-radius:4px;
      background:var(--nph-ui-bg-hover); padding:8px 10px; }
    .nph-kstats-card h3 { margin:0 0 6px; font-size:11px;
      text-transform:uppercase; letter-spacing:.5px; color:var(--nph-ui-text-dim);
      font-weight:600; }
    .nph-kstats-row { display:flex; align-items:baseline; gap:6px;
      padding:2px 0; border-bottom:1px dotted transparent; }
    .nph-kstats-row + .nph-kstats-row { border-top:1px dotted var(--nph-ui-border); }
    .nph-kstats-row .rank { width:18px; color:var(--nph-ui-text-dim); font-size:10px; text-align:right; }
    .nph-kstats-row .name { flex:1; min-width:0; overflow:hidden;
      text-overflow:ellipsis; white-space:nowrap; }
    .nph-kstats-row .val { font-weight:600; font-variant-numeric:tabular-nums; }
    .nph-kstats-row.clickable { cursor:pointer; }
    .nph-kstats-row.clickable:hover .name { color:var(--nph-ui-window-header-bg); text-decoration:underline; }
    .nph-kstats-row.clickable:hover { background:rgba(0,0,0,0.04); }
    .nph-kstats-row .sub { font-size:10px; color:var(--nph-ui-text-dim); }

    .nph-kstats-userhead { display:flex; align-items:center; gap:8px;
      padding-bottom:8px; margin-bottom:10px; border-bottom:1px solid var(--nph-ui-border); }
    .nph-kstats-userhead h2 { margin:0; font-size:16px; }
    .nph-kstats-userhead .meta { font-size:11px; color:var(--nph-ui-text-dim); }
    .nph-kstats-back { padding:3px 10px; cursor:pointer; font-size:11px;
      background:transparent; color:var(--nph-ui-text-dim); border:1px solid var(--nph-ui-border);
      border-radius:3px; }
    .nph-kstats-back:hover { color:var(--nph-ui-text); }

    .nph-kstats-userstats { display:grid; grid-template-columns:repeat(4, 1fr);
      gap:8px; margin-bottom:12px; }
    .nph-kstats-stat { border:1px solid var(--nph-ui-border); border-radius:4px;
      padding:6px 8px; background:var(--nph-ui-bg-hover); }
    .nph-kstats-stat .label { font-size:10px; text-transform:uppercase;
      color:var(--nph-ui-text-dim); }
    .nph-kstats-stat .value { font-size:16px; font-weight:600;
      font-variant-numeric:tabular-nums; }

    .nph-kstats-friends-form { display:flex; gap:6px; margin-bottom:10px; }
    .nph-kstats-friends-form input { flex:1; padding:4px 8px;
      background:var(--nph-ui-bg); color:var(--nph-ui-text);
      border:1px solid var(--nph-ui-border); border-radius:3px; font:inherit; }
    .nph-kstats-friends-form button { padding:4px 14px; cursor:pointer;
      background:var(--nph-ui-window-header-bg); color:var(--nph-ui-window-header-fg); border:0; border-radius:3px;
      font:inherit; }
    .nph-kstats-friend-row { display:flex; align-items:center; gap:8px;
      padding:5px 8px; border:1px solid var(--nph-ui-border); border-radius:3px;
      margin-bottom:4px; background:var(--nph-ui-bg-hover); }
    .nph-kstats-friend-row .name { flex:1; }
    .nph-kstats-friend-row .del { padding:2px 8px; cursor:pointer; font-size:11px;
      background:transparent; color:var(--nph-ui-color-error); border:1px solid var(--nph-ui-border);
      border-radius:3px; }
    .nph-kstats-friend-row .del:hover { background:var(--nph-ui-color-error); color:var(--nph-ui-window-header-fg); border-color:var(--nph-ui-color-error); }
    .nph-kstats-friends-empty { padding:20px; text-align:center;
      color:var(--nph-ui-text-dim); font-size:11px; }

    .nph-kstats-kads-toolbar { display:flex; gap:6px; align-items:center;
      margin-bottom:8px; }
    .nph-kstats-kads-toolbar input { flex:1; padding:4px 8px;
      background:var(--nph-ui-bg); color:var(--nph-ui-text);
      border:1px solid var(--nph-ui-border); border-radius:3px; font:inherit; }
    .nph-kstats-kads-toolbar .count { font-size:11px; color:var(--nph-ui-text-dim); }
    .nph-kstats-kads-table { width:100%; border-collapse:collapse;
      font-size:10px; font-variant-numeric:tabular-nums; }
    .nph-kstats-kads-table th { text-align:left; padding:4px 6px;
      font-weight:600; font-size:9px; text-transform:uppercase;
      letter-spacing:.5px; color:var(--nph-ui-text-dim);
      border-bottom:1px solid var(--nph-ui-border); background:var(--nph-ui-bg);
      cursor:pointer; user-select:none; position:sticky; top:0; }
    .nph-kstats-kads-table th:hover { color:var(--nph-ui-text); }
    .nph-kstats-kads-table th .arrow { display:inline-block; width:8px;
      color:var(--nph-ui-window-header-bg); margin-left:2px; }
    .nph-kstats-kads-table td { padding:3px 6px;
      border-bottom:1px solid var(--nph-ui-border); }
    .nph-kstats-kads-table tr:hover td { background:var(--nph-ui-bg-hover); }
    .nph-kstats-kads-table td.feeder { color:var(--nph-ui-window-header-bg); cursor:pointer; }
    .nph-kstats-kads-table td.feeder:hover { text-decoration:underline; }
    .nph-kstats-kads-table td.unfed { color:var(--nph-ui-text-dim); font-style:italic; }
    .nph-kstats-kads-table .ts { color:var(--nph-ui-text-dim); font-size:9px; }
  `;

  let statsStylesInjected = false;
  function injectStatsStyles() {
    if (statsStylesInjected) return;
    statsStylesInjected = true;
    NPH.ui.injectCSS('nph-kstats-styles', STATS_STYLE);
  }

  async function openStatsWindow() {
    injectStatsStyles();
    const win = NPH.ui.window({
      resizable: true,
      persistPosition: true,
      minimizable: true,
      closable: true,
      id: 'nph-kad-stats',
      title: 'Kadoatery Stats',
      width: 760,
      height: 600,
    });

    const root = document.createElement('div');
    root.className = 'nph-kstats-root';
    win.setContent(root);

    const state = {
      view: 'leaderboard',  // 'leaderboard' | 'user' | 'friends' | 'kads'
      selectedUser: null,
      records: [],
      prices: new Map(),    // lowercased item name → np value
      kadsSort: { col: 'fedTs', dir: 'desc' },
      kadsQuery: '',
    };

    async function loadAll() {
      try { state.records = (await NPH.db.getAll('kad-feeds')) || []; }
      catch { state.records = []; }
      const uniqueItems = new Set();
      for (const r of state.records) if (r && r.item) uniqueItems.add(r.item);
      await Promise.all([...uniqueItems].map(async (name) => {
        try {
          const entry = await NPH.items.getItem(name);
          if (entry && entry.price) state.prices.set(name.toLowerCase(), entry.price);
        } catch { /* */ }
      }));
    }

    const priceFor = (name) => name ? (state.prices.get(name.toLowerCase()) || 0) : 0;

    function navigate(view, user) {
      state.view = view;
      state.selectedUser = user || null;
      render();
    }

    function render() {
      root.innerHTML = '';
      root.appendChild(renderHeader());
      const body = document.createElement('div');
      body.className = 'nph-kstats-body';
      root.appendChild(body);

      if (state.view === 'leaderboard') renderLeaderboard(body);
      else if (state.view === 'user') renderUserView(body);
      else if (state.view === 'friends') renderFriendsView(body);
      else if (state.view === 'kads') renderKadsView(body);
    }

    function renderHeader() {
      const h = document.createElement('div');
      h.className = 'nph-kstats-header';

      const tabs = document.createElement('div');
      tabs.className = 'nph-kstats-tabs';
      const mkTab = (label, view) => {
        const b = document.createElement('button');
        b.className = 'nph-kstats-tab' + ((state.view === view || (view === 'leaderboard' && state.view === 'user')) ? ' active' : '');
        b.textContent = label;
        b.addEventListener('click', () => navigate(view));
        return b;
      };
      tabs.appendChild(mkTab('Leaderboard', 'leaderboard'));
      tabs.appendChild(mkTab('Kads', 'kads'));
      tabs.appendChild(mkTab('Friends', 'friends'));
      h.appendChild(tabs);

      const spacer = document.createElement('div');
      spacer.className = 'nph-kstats-spacer';
      h.appendChild(spacer);

      const summary = document.createElement('div');
      summary.className = 'nph-kstats-summary';
      const fedCount = state.records.filter(r => r.feeder).length;
      summary.textContent = state.records.length + ' records · ' + fedCount + ' feeds';
      h.appendChild(summary);

      const dump = document.createElement('button');
      dump.className = 'nph-kstats-iconbtn';
      dump.textContent = 'Dump JSON';
      dump.addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(state.records, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      });
      h.appendChild(dump);

      const clear = document.createElement('button');
      clear.className = 'nph-kstats-iconbtn danger';
      clear.textContent = 'Clear';
      clear.addEventListener('click', async () => {
        if (!confirm('Delete all ' + state.records.length + ' kad feed records?')) return;
        try { await NPH.db.clear('kad-feeds'); } catch (e) { console.warn(e); }
        state.records = [];
        state.prices = new Map();
        navigate('leaderboard');
      });
      h.appendChild(clear);

      return h;
    }

    function renderEmpty(body, msg) {
      const empty = document.createElement('div');
      empty.className = 'nph-kstats-empty';
      empty.textContent = msg;
      body.appendChild(empty);
    }

    function renderLeaderboardCard(title, rows, opts = {}) {
      const card = document.createElement('div');
      card.className = 'nph-kstats-card';
      const h = document.createElement('h3');
      h.textContent = title;
      card.appendChild(h);
      if (rows.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'nph-ui-text-xs nph-ui-text-dim';
        empty.style.padding = '4px 0';
        empty.textContent = opts.emptyMsg || 'No data yet.';
        card.appendChild(empty);
        return card;
      }
      rows.forEach((row, i) => {
        const el = document.createElement('div');
        el.className = 'nph-kstats-row' + (row.onClick ? ' clickable' : '');
        el.innerHTML = '<span class="rank">' + (i + 1) + '.</span>'
          + '<span class="name"></span>'
          + (row.sub ? '<span class="sub"></span>' : '')
          + '<span class="val"></span>';
        el.querySelector('.name').textContent = row.name;
        if (row.sub) el.querySelector('.sub').textContent = row.sub;
        el.querySelector('.val').textContent = row.value;
        if (row.onClick) el.addEventListener('click', row.onClick);
        card.appendChild(el);
      });
      return card;
    }

    function renderLeaderboard(body) {
      if (state.records.length === 0) {
        renderEmpty(body, 'No data yet. Visit the kadoatery a few times.');
        return;
      }

      const fedRecords = state.records.filter(r => r.feeder);

      const grid = document.createElement('div');
      grid.className = 'nph-kstats-grid';

      // Top feeders
      const feeders = topFeeders(fedRecords, 10).map(({ feeder, count }) => ({
        name: feeder,
        value: count + ' feeds',
        onClick: () => navigate('user', feeder),
      }));
      grid.appendChild(renderLeaderboardCard('Top feeders', feeders));

      // Biggest spenders
      const spenders = biggestSpenders(fedRecords, priceFor, 10).map(({ feeder, spend }) => ({
        name: feeder,
        value: fmtNP(spend),
        onClick: () => navigate('user', feeder),
      }));
      grid.appendChild(renderLeaderboardCard('Biggest spenders', spenders, {
        emptyMsg: 'No priced items observed yet.',
      }));

      // Most expensive feeds
      const expensive = mostExpensiveFeeds(fedRecords, priceFor, 10).map(e => ({
        name: e.item,
        sub: 'by ' + e.feeder + (e.color ? ' · ' + e.color : '') + (e.kadName ? ' · ' + e.kadName : ''),
        value: fmtNP(e.price),
        onClick: () => navigate('user', e.feeder),
      }));
      grid.appendChild(renderLeaderboardCard('Most expensive feeds', expensive, {
        emptyMsg: 'No priced feeds observed yet.',
      }));

      // Color distribution (all observations, not just fed)
      const colors = colorDistribution(state.records).slice(0, 10).map(([color, count]) => ({
        name: color,
        value: count + ' obs',
      }));
      grid.appendChild(renderLeaderboardCard('Kad colors observed', colors));

      body.appendChild(grid);
    }

    function renderUserView(body) {
      const feeder = state.selectedUser;
      const fedRecords = state.records.filter(r => r.feeder);
      const agg = aggregateFeeder(fedRecords, feeder, priceFor);

      const head = document.createElement('div');
      head.className = 'nph-kstats-userhead';
      const back = document.createElement('button');
      back.className = 'nph-kstats-back';
      back.textContent = '← Back';
      back.addEventListener('click', () => navigate('leaderboard'));
      head.appendChild(back);
      const title = document.createElement('div');
      title.style.cssText = 'flex:1;';
      title.innerHTML = '<h2 style="margin:0;"></h2><div class="meta"></div>';
      title.querySelector('h2').textContent = feeder;
      title.querySelector('.meta').textContent =
        'First: ' + fmtDate(agg.firstFed) + '  ·  Last: ' + fmtDate(agg.lastFed);
      head.appendChild(title);
      body.appendChild(head);

      if (agg.total === 0) {
        renderEmpty(body, 'No feeds recorded for this user yet.');
        return;
      }

      const stats = document.createElement('div');
      stats.className = 'nph-kstats-userstats';
      const mkStat = (label, value) => {
        const s = document.createElement('div');
        s.className = 'nph-kstats-stat';
        s.innerHTML = '<div class="label"></div><div class="value"></div>';
        s.querySelector('.label').textContent = label;
        s.querySelector('.value').textContent = value;
        return s;
      };
      stats.appendChild(mkStat('Total feeds', agg.total));
      stats.appendChild(mkStat('Total spend', fmtNP(agg.spend)));
      stats.appendChild(mkStat('Unique items', agg.items.size));
      stats.appendChild(mkStat('Unique kads', agg.kads.size));
      body.appendChild(stats);

      const grid = document.createElement('div');
      grid.className = 'nph-kstats-grid';

      const items = topN(agg.items, 10).map(([item, count]) => ({
        name: item,
        sub: priceFor(item) ? fmtNP(priceFor(item)) + ' each' : '',
        value: count + '×',
      }));
      grid.appendChild(renderLeaderboardCard('Top items fed', items));

      const colors = topN(agg.colors, 10).map(([color, count]) => ({
        name: color,
        value: count,
      }));
      grid.appendChild(renderLeaderboardCard('Kad colors fed', colors));

      const kads = topN(agg.kads, 10).map(([kad, count]) => ({
        name: kad,
        value: count,
      }));
      grid.appendChild(renderLeaderboardCard('Kads fed', kads));

      const slots = topN(agg.slots, 16).map(([slot, count]) => ({
        name: 'slot ' + slot,
        value: count,
      }));
      grid.appendChild(renderLeaderboardCard('Slot frequency', slots));

      const expensive = agg.expensiveFeeds.slice(0, 10).map(e => ({
        name: e.item,
        sub: (e.kadName || '') + (e.color ? ' · ' + e.color : ''),
        value: e.price ? fmtNP(e.price) : '—',
      }));
      grid.appendChild(renderLeaderboardCard('Most expensive feeds', expensive, {
        emptyMsg: 'No items with prices.',
      }));

      body.appendChild(grid);
    }

    function renderFriendsView(body) {
      const intro = document.createElement('div');
      intro.className = 'nph-ui-text-xs nph-ui-text-dim';
      intro.style.marginBottom = '8px';
      intro.textContent = 'Cells fed by these users get a highlighted background on the kadoatery page.';
      body.appendChild(intro);

      // ── Shared color-picker row builder ──
      function buildColorRow(labelText, getColor, saveColor, defaultColor) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex; align-items:center; gap:8px;'
          + ' margin-bottom:8px; padding:6px 8px;'
          + ' border:1px solid var(--nph-ui-border); border-radius:3px;'
          + ' background:var(--nph-ui-bg-hover);';

        const label = document.createElement('label');
        label.textContent = labelText;
        label.className = 'nph-ui-text-xs nph-ui-text-dim';
        label.style.minWidth = '96px';
        row.appendChild(label);

        const picker = document.createElement('input');
        picker.type = 'color';
        picker.value = getColor();
        picker.style.cssText = 'width:34px; height:22px; padding:0;'
          + ' border:1px solid var(--nph-ui-border); border-radius:3px;'
          + ' background:transparent; cursor:pointer;';
        row.appendChild(picker);

        const hex = document.createElement('input');
        hex.type = 'text';
        hex.value = getColor();
        hex.maxLength = 7;
        hex.style.cssText = 'width:80px; padding:3px 6px;'
          + ' background:var(--nph-ui-bg); color:var(--nph-ui-text);'
          + ' border:1px solid var(--nph-ui-border); border-radius:3px;'
          + ' font:inherit; font-family:monospace;';
        row.appendChild(hex);

        const swatch = document.createElement('span');
        swatch.style.cssText = 'flex:1; padding:3px 8px; font-size:11px;'
          + ' border-radius:3px; text-align:center; color:#000;';
        swatch.textContent = 'Preview';
        swatch.style.background = getColor();
        row.appendChild(swatch);

        const reset = document.createElement('button');
        reset.type = 'button';
        reset.textContent = 'Reset';
        reset.style.cssText = 'padding:3px 10px; cursor:pointer; font-size:11px;'
          + ' background:transparent; color:var(--nph-ui-text-dim);'
          + ' border:1px solid var(--nph-ui-border); border-radius:3px;';
        row.appendChild(reset);

        function apply(v, src) {
          if (!/^#[0-9a-fA-F]{6}$/.test(v)) return;
          saveColor(v.toLowerCase());
          if (src !== 'picker') picker.value = v;
          if (src !== 'hex') hex.value = v;
          swatch.style.background = v;
        }
        picker.addEventListener('input', () => apply(picker.value, 'picker'));
        hex.addEventListener('change', () => {
          let v = hex.value.trim();
          if (!v.startsWith('#')) v = '#' + v;
          if (/^#[0-9a-fA-F]{6}$/.test(v)) apply(v.toLowerCase(), 'hex');
          else hex.value = getColor();
        });
        reset.addEventListener('click', () => apply(defaultColor, ''));

        return row;
      }

      // ── You: username + self-highlight color ──
      const youRow = document.createElement('div');
      youRow.style.cssText = 'display:flex; align-items:center; gap:8px;'
        + ' margin-bottom:8px; padding:6px 8px;'
        + ' border:1px solid var(--nph-ui-border); border-radius:3px;'
        + ' background:var(--nph-ui-bg-hover);';
      const youLabel = document.createElement('label');
      youLabel.textContent = 'Your username';
      youLabel.className = 'nph-ui-text-xs nph-ui-text-dim';
      youLabel.style.minWidth = '96px';
      youRow.appendChild(youLabel);

      const detected = detectUsername();
      const youInput = document.createElement('input');
      youInput.type = 'text';
      youInput.value = getConfig('selfUsername', '') || '';
      youInput.placeholder = detected ? 'auto: ' + detected : 'username';
      youInput.style.cssText = 'flex:1; padding:3px 6px;'
        + ' background:var(--nph-ui-bg); color:var(--nph-ui-text);'
        + ' border:1px solid var(--nph-ui-border); border-radius:3px; font:inherit;';
      youInput.addEventListener('change', () => {
        saveModuleSetting('selfUsername', youInput.value.trim());
      });
      youRow.appendChild(youInput);

      const youHint = document.createElement('span');
      youHint.className = 'nph-ui-text-xs nph-ui-text-dim';
      youHint.textContent = detected ? '(auto-detected from page)' : '(could not auto-detect)';
      youRow.appendChild(youHint);

      body.appendChild(youRow);
      body.appendChild(buildColorRow('Your color', getSelfColor, saveSelfColor, DEFAULT_SELF_BG));
      body.appendChild(buildColorRow('Friend color', getFriendColor, saveFriendColor, DEFAULT_FRIEND_BG));

      const form = document.createElement('form');
      form.className = 'nph-kstats-friends-form';
      const input = document.createElement('input');
      input.type = 'text';
      input.placeholder = 'username';
      const addBtn = document.createElement('button');
      addBtn.type = 'submit';
      addBtn.textContent = 'Add';
      form.appendChild(input);
      form.appendChild(addBtn);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = input.value.trim();
        if (!v) return;
        const list = getFriends();
        if (list.some(f => f.toLowerCase() === v.toLowerCase())) {
          input.value = '';
          return;
        }
        list.push(v);
        saveFriends(list);
        input.value = '';
        renderFriendsList();
      });
      body.appendChild(form);

      const listEl = document.createElement('div');
      listEl.id = 'nph-kstats-friend-list';
      body.appendChild(listEl);

      function renderFriendsList() {
        listEl.innerHTML = '';
        const friends = getFriends();
        if (friends.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'nph-kstats-friends-empty';
          empty.textContent = 'No friends added yet.';
          listEl.appendChild(empty);
          return;
        }
        friends.forEach((name) => {
          const row = document.createElement('div');
          row.className = 'nph-kstats-friend-row';
          row.innerHTML = '<span class="name"></span><button type="button" class="del">Remove</button>';
          row.querySelector('.name').textContent = name;
          row.querySelector('.del').addEventListener('click', () => {
            const list = getFriends().filter(f => f.toLowerCase() !== name.toLowerCase());
            saveFriends(list);
            renderFriendsList();
          });
          listEl.appendChild(row);
        });
      }
      renderFriendsList();
      setTimeout(() => input.focus(), 30);
    }

    function renderKadsView(body) {
      if (state.records.length === 0) {
        renderEmpty(body, 'No data yet. Visit the kadoatery a few times.');
        return;
      }

      const toolbar = document.createElement('div');
      toolbar.className = 'nph-kstats-kads-toolbar';
      const search = document.createElement('input');
      search.type = 'text';
      search.placeholder = 'Filter by kid, name, color, item, feeder…';
      search.value = state.kadsQuery;
      const count = document.createElement('div');
      count.className = 'count';
      toolbar.appendChild(search);
      toolbar.appendChild(count);
      body.appendChild(toolbar);

      const tableWrap = document.createElement('div');
      tableWrap.style.cssText = 'border:1px solid var(--nph-ui-border); border-radius:4px; overflow:auto;';
      const table = document.createElement('table');
      table.className = 'nph-kstats-kads-table';

      const cols = [
        { key: 'kid',       label: 'Kid' },
        { key: 'kadName',   label: 'Name' },
        { key: 'color',     label: 'Color' },
        { key: 'slot',      label: 'Slot' },
        { key: 'item',      label: 'Item' },
        { key: 'price',     label: 'Price' },
        { key: 'feeder',    label: 'Fed by' },
        { key: 'fedTs',     label: 'Fed at' },
        { key: 'firstSeen', label: 'First seen' },
      ];

      const thead = document.createElement('thead');
      const headRow = document.createElement('tr');
      for (const c of cols) {
        const th = document.createElement('th');
        const arrow = state.kadsSort.col === c.key
          ? (state.kadsSort.dir === 'asc' ? '▲' : '▼')
          : '';
        th.innerHTML = '<span></span><span class="arrow"></span>';
        th.querySelector('span').textContent = c.label;
        th.querySelector('.arrow').textContent = arrow;
        th.addEventListener('click', () => {
          if (state.kadsSort.col === c.key) {
            state.kadsSort.dir = state.kadsSort.dir === 'asc' ? 'desc' : 'asc';
          } else {
            state.kadsSort.col = c.key;
            state.kadsSort.dir = 'desc';
          }
          render();
        });
        headRow.appendChild(th);
      }
      thead.appendChild(headRow);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      table.appendChild(tbody);
      tableWrap.appendChild(table);
      body.appendChild(tableWrap);

      function refresh() {
        tbody.innerHTML = '';
        const q = state.kadsQuery.trim().toLowerCase();
        let rows = state.records.slice();

        // Enrich with computed price for sorting
        for (const r of rows) r._price = priceFor(r.item);

        if (q) {
          rows = rows.filter(r => {
            return (r.kid && String(r.kid).toLowerCase().includes(q))
              || (r.kadName && r.kadName.toLowerCase().includes(q))
              || (r.color && r.color.toLowerCase().includes(q))
              || (r.item && r.item.toLowerCase().includes(q))
              || (r.feeder && r.feeder.toLowerCase().includes(q));
          });
        }

        const col = state.kadsSort.col;
        const dir = state.kadsSort.dir === 'asc' ? 1 : -1;
        rows.sort((a, b) => {
          let av = a[col], bv = b[col];
          // Push nulls/undefineds to the bottom regardless of direction
          if (av == null && bv == null) return 0;
          if (av == null) return 1;
          if (bv == null) return -1;
          if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
          return String(av).localeCompare(String(bv)) * dir;
        });

        count.textContent = rows.length + ' / ' + state.records.length;

        for (const r of rows) {
          const tr = document.createElement('tr');

          const tdKid = document.createElement('td');
          tdKid.textContent = r.kid || '';
          tdKid.style.cssText = 'max-width:140px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;';
          tdKid.title = r.kid || '';
          tr.appendChild(tdKid);

          const tdName = document.createElement('td');
          tdName.textContent = r.kadName || '';
          tr.appendChild(tdName);

          const tdColor = document.createElement('td');
          tdColor.textContent = r.color || '';
          tr.appendChild(tdColor);

          const tdSlot = document.createElement('td');
          tdSlot.textContent = r.slot != null ? r.slot : '';
          tr.appendChild(tdSlot);

          const tdItem = document.createElement('td');
          tdItem.textContent = r.item || '';
          tr.appendChild(tdItem);

          const tdPrice = document.createElement('td');
          tdPrice.textContent = r._price ? NPH.formatNP(r._price) : '';
          tr.appendChild(tdPrice);

          const tdFeeder = document.createElement('td');
          if (r.feeder) {
            tdFeeder.className = 'feeder';
            tdFeeder.textContent = r.feeder;
            tdFeeder.addEventListener('click', () => navigate('user', r.feeder));
          } else {
            tdFeeder.className = 'unfed';
            tdFeeder.textContent = 'unfed';
          }
          tr.appendChild(tdFeeder);

          const tdFed = document.createElement('td');
          tdFed.className = 'ts';
          tdFed.textContent = r.fedTs ? fmtDate(r.fedTs) : '';
          tr.appendChild(tdFed);

          const tdFirst = document.createElement('td');
          tdFirst.className = 'ts';
          tdFirst.textContent = r.firstSeen ? fmtDate(r.firstSeen) : '';
          tr.appendChild(tdFirst);

          tbody.appendChild(tr);
        }
      }

      let debounce;
      search.addEventListener('input', () => {
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          state.kadsQuery = search.value;
          refresh();
        }, 80);
      });

      refresh();
      setTimeout(() => search.focus(), 30);
    }

    // Initial load + render
    const loading = document.createElement('div');
    loading.className = 'nph-kstats-empty';
    loading.textContent = 'Loading…';
    root.appendChild(loading);
    await loadAll();
    render();
  }

  function addStatsButton() {
    if (document.getElementById('nph-kad-stats-btn')) return;

    // Anchor at the end of the main kadoatery content. cleanupPage() widens
    // the inner 813px div — append the link inside that so it sits below
    // the kad grid in the normal page flow.
    const content = document.querySelector('td.content');
    const inner = content && (
      content.querySelector(':scope > div[style*="width:100%"]')
      || content.querySelector(':scope > div[style*="813px"]')
      || content
    );
    if (!inner) return;

    const wrap = document.createElement('div');
    wrap.style.cssText = 'text-align:center; padding:10px 0; font-size:11px;';

    const link = document.createElement('a');
    link.id = 'nph-kad-stats-btn';
    link.href = '#';
    link.textContent = '📊 View feed stats';
    link.title = 'Kadoatery feed stats';
    link.style.cssText = 'color:var(--nph-ui-text-muted); text-decoration:none;';
    link.addEventListener('mouseenter', () => { link.style.textDecoration = 'underline'; });
    link.addEventListener('mouseleave', () => { link.style.textDecoration = 'none'; });
    link.addEventListener('click', (e) => { e.preventDefault(); openStatsWindow(); });

    wrap.appendChild(link);
    inner.appendChild(wrap);
  }

  // ─── Styles ───────────────────────────────────────────────────────────────

  function addStyles() {
    NPH.ui.injectCSS('nph-kad-styles', `
      /* ── Food image ────────────────────────────────── */

      img.nph-kad-food-img {
        border: 1px solid #000;
        background: #fff;
        max-width: 80px;
        max-height: 80px;
        vertical-align: middle;
        margin-left: 6px;
      }
      td a.nph-kad-link {
        vertical-align: middle;
        display: inline-block;
      }

      /* ── In-SDB indicator (outline avoids layout shift) ── */
      td.nph-kad-in-sdb {
        outline: 3px solid #2980b9;
        outline-offset: -3px;
      }

    `);
  }

  // ─── SDB inventory lookup ─────────────────────────────────────────────────

  function getSDBQuantity(itemName) {
    try {
      const raw = localStorage.getItem(SDB_INV_KEY);
      if (!raw) return 0;
      const inv = JSON.parse(raw);
      if (!inv || !inv.items) return 0;
      const needle = itemName.trim().toLowerCase();
      for (const id of Object.keys(inv.items)) {
        const entry = inv.items[id];
        if ((entry.name || '').trim().toLowerCase() === needle) {
          return entry.qty || 0;
        }
      }
    } catch (_) { /* */ }
    return 0;
  }

  // ─── Status indicator ─────────────────────────────────────────────────────

  function showStatus(msg, color) {
    return NPH.ui.showToast(msg, { id: 'nph-kad-status', color, persist: true });
  }

  function fadeStatus() {
    const el = document.getElementById('nph-kad-status');
    if (el) {
      setTimeout(() => { el.style.opacity = '0'; }, 3000);
      setTimeout(() => el.remove(), 3500);
    }
  }

  // ─── Food image (inserted next to the kad image) ──────────────────────────

  function renderItemImage(item, entry) {
    if (!entry || !entry.image_id) return;
    const cell = item.cell;
    const kadImg = cell.querySelector('img:not(.nph-kad-food-img)');
    if (!kadImg) return;

    const src = 'https://images.neopets.com/items/' + entry.image_id + '.gif';
    let img = cell.querySelector('img.nph-kad-food-img');
    if (img) {
      if (img.src !== src) img.src = src;
      return;
    }
    img = document.createElement('img');
    img.className = 'nph-kad-food-img';
    img.src = src;
    img.alt = item.name;
    img.title = item.name;

    // Insert *after* the link that wraps the kad image so the food image
    // isn't part of the feed-link click target (and item annotations can
    // attach its own handlers cleanly). Tag the link with a class so the
    // CSS rule above can give it matching vertical alignment.
    const kadLink = kadImg.closest('a');
    if (kadLink && kadLink.parentNode) {
      kadLink.classList.add('nph-kad-link');
      kadLink.insertAdjacentElement('afterend', img);
    } else {
      kadImg.insertAdjacentElement('afterend', img);
    }
  }

  // ─── Batch fetch uncached items from itemdb ────────────────────────────────

  async function fetchUncachedPrices(items) {
    const uncachedNames = [];
    for (const item of items) {
      const entry = await NPH.items.getItem(item.name);
      if (!entry || entry.price === undefined) {
        uncachedNames.push(item.name);
      }
    }

    if (uncachedNames.length === 0) return;

    const unique = [...new Set(uncachedNames)];
    try {
      await NPH.items.fetchItems(unique);
    } catch (err) {
      console.error('[NPH Kadoatery] Failed to fetch prices from itemdb:', err);
    }
  }

  // ─── Main ─────────────────────────────────────────────────────────────────

  function cleanupPage() {
    const content = document.querySelector('td.content');
    if (!content) return;

    // Hide the right-side ad/spacer div (160px floated-right placeholder).
    // Premium users don't have this div, so target it by its specific style.
    const adDiv = content.querySelector(':scope > div[style*="float: right"][style*="width: 160px"]')
                || content.querySelector(':scope > div[style*="float:right"][style*="width:160px"]');
    if (adDiv) adDiv.style.display = 'none';

    // Find and expand the main content div (the one with the kadoatery table)
    const secondDiv = content.querySelector(':scope > div[style*="width: 813px"]')
                   || content.querySelector(':scope > div[style*="width:813px"]');
    if (secondDiv) secondDiv.style.width = '100%';

    // Remove the intro paragraph text and <br> tags before the table
    if (secondDiv) {
      const strong = secondDiv.querySelector(':scope > strong');
      if (strong) strong.remove();
      // Remove loose text nodes and <br> tags before the first <div> child
      const children = [...secondDiv.childNodes];
      for (const node of children) {
        if (node.nodeType === Node.ELEMENT_NODE && (node.tagName === 'DIV' || node.tagName === 'TABLE')) break;
        if (node.nodeType === Node.TEXT_NODE || (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR')) {
          node.remove();
        }
      }
    }
  }

  async function main() {
    addStyles();
    cleanupPage();
    addStatsButton();

    // Friend highlighting + feed-log persistence run on all cells (fed +
    // unfed) and don't depend on the itemdb fetch loop below.
    highlightFriends();
    recordObservations().catch(e => console.warn('[NPH Kadoatery] stats error:', e));

    const items = findUnfedItems();
    if (items.length === 0) return;

    // Mark cells whose requested item is currently in the SDB (cached
    // localStorage read, no async needed).
    for (const item of items) {
      if (getSDBQuantity(item.name) > 0) {
        item.cell.classList.add('nph-kad-in-sdb');
      } else {
        item.cell.classList.remove('nph-kad-in-sdb');
      }
    }

    // Show cached food images immediately
    let allCached = true;
    for (const item of items) {
      const entry = await NPH.items.getItem(item.name);
      if (entry && entry.image_id) {
        renderItemImage(item, entry);
      } else {
        allCached = false;
      }
    }

    if (allCached) return;

    // Batch fetch uncached items from itemdb so the food image (and the
    // price/menu badges that item-annotations layers on top of it) can render
    showStatus(`Looking up ${items.length} items on itemdb…`, '#00bcd4');
    await fetchUncachedPrices(items);

    for (const item of items) {
      const entry = await NPH.items.getItem(item.name);
      if (entry) renderItemImage(item, entry);
    }

    showStatus(`Done — ${items.length} items priced`, '#2ecc40');
    fadeStatus();
  }
})();
