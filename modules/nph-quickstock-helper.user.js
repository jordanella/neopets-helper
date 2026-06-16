// ==UserScript==
// @name         Neopets Helper — Quick Stock Helper
// @namespace    neopets-helper
// @version      1.0.0
// @description  Adds compact rows and inline item badges (price, rarity, sale status, SDB count) on Quick Stock
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/quickstock.phtml*
// @match        https://neopets.com/quickstock.phtml*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const NPH = window.NPH;
  if (!NPH) { console.warn('[NPH] Shared library not loaded'); return; }

  NPH.registerModule({
    id: 'quickstock-helper',
    name: 'Quick Stock Helper',
    description: 'Adds compact rows and inline item badges (price, rarity, sale status, SDB count) on Quick Stock',
    version: '1.0.0',
    author: 'jordanella',
    category: 'helper',
    tags: ['helper', 'price'],
    defaultEnabled: true,
    keys: [],
    requires: { lib: '>=1.0.0', modules: ['items'] },
    init() { boot(); },
  });

  if (!NPH.isModuleEnabled('quickstock-helper')) return;

  const SDB_KEY = 'nph:sdb-inventory';
  const formatNP = NPH.formatNP;

  // Vue mounts #quickstock-app and renders the form + table during page
  // parse, but with timing variance: depending on whether Vue is loaded
  // before or after document-idle, the form/rows may or may not exist
  // when this script first runs. Wait for both the form (named
  // "quickstock") and at least one populated body row before init.
  let form = null;
  function tryInit() {
    if (form) return true;
    const f = document.forms.quickstock;
    if (!f) return false;
    const hasRow = f.querySelector('.np-table-tbody .np-table-row td span');
    if (!hasRow) return false;
    form = f;
    init();
    return true;
  }

  function boot() {
    if (!tryInit()) {
      const bootObs = new MutationObserver(() => {
        if (tryInit()) bootObs.disconnect();
      });
      bootObs.observe(document.body, { childList: true, subtree: true });
    }
  }

  function init() {

  // ─── Compact row padding ──────────────────────────────────────────────────

  const compactStyle = document.createElement('style');
  compactStyle.textContent = `
    .quickstock-table td.py-3 { padding-top: 4px !important; padding-bottom: 4px !important; }
    .quickstock-table th.py-3 { padding-top: 6px !important; padding-bottom: 6px !important; }
    .quickstock-table td.px-4, .quickstock-table th.px-4 { padding-left: 8px !important; padding-right: 8px !important; }
  `;
  document.head.appendChild(compactStyle);

  // ─── Item badge helpers ───────────────────────────────────────────────────

  function shortNP(n) {
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'K';
    return String(n);
  }

  function rarityColor(r) {
    if (r <= 74) return '#aaa';
    if (r <= 84) return '#3498db';
    if (r <= 89) return '#9b59b6';
    if (r <= 94) return '#e67e22';
    if (r <= 99) return '#e74c3c';
    if (r <= 110) return '#f1c40f';
    if (r <= 179) return '#e74c3c';
    if (r >= 180) return '#ff69b4';
    return '#aaa';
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

  const badgeBase = 'display:inline-block; font-family:Calibri,Arial,sans-serif; font-size:9px; font-weight:bold;'
    + 'padding:1px 5px; line-height:1.3; white-space:nowrap; color:var(--nph-ui-window-header-fg); border-radius:999px;'
    + 'margin-left:6px; vertical-align:middle;';

  // Single reusable popup. createFloatingWindow always creates a new DOM
  // element, so without reuse a second click stacks another window with
  // the same id behind the first and the user sees nothing happen.
  let popupCtrl = null;

  function openOrReusePopup(windowTitle, url) {
    if (popupCtrl && document.body.contains(popupCtrl.el)) {
      popupCtrl.setTitle(windowTitle);
      popupCtrl.setURL(url);
      // Bring to front + restore from collapsed via the existing mousedown
      // handler attached inside createFloatingWindow.
      popupCtrl.el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      return;
    }
    popupCtrl = NPH.ui.window({
      resizable: true,
      persistPosition: true,
      minimizable: true,
      closable: true,
      id: 'nph-qs-popup',
      title: windowTitle,
      width: 700,
      height: 500,
      onClose: function () { popupCtrl = null; },
    });
    popupCtrl.setURL(url);
  }

  function createInlineBadge(text, bg, title, clickUrl, windowTitle) {
    const badge = document.createElement('span');
    badge.className = 'nph-qs-badge';
    badge.style.cssText = badgeBase + `background:${bg};` + (clickUrl ? 'cursor:pointer;' : '');
    badge.textContent = text;
    badge.title = title || '';
    if (clickUrl) {
      badge.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        // clickUrl may be a function (custom routing, e.g. NPH.showInSDB) or a
        // URL string opened in the shared popup window.
        if (typeof clickUrl === 'function') clickUrl();
        else openOrReusePopup(windowTitle || 'Shop Wizard', clickUrl);
      });
    }
    return badge;
  }

  function renderInlineBadges(nameCell, itemName, entry, sdbCount) {
    nameCell.querySelectorAll('.nph-qs-badge').forEach(b => b.remove());

    const nameSpan = nameCell.querySelector('span');
    const target = nameSpan || nameCell;
    const isNC = entry && (entry.isNC || entry.rarity === 500);

    // Price badge
    if (isNC) {
      const ncVal = entry.estVal || null;
      target.appendChild(createInlineBadge(
        ncVal ? ncVal + ' NC' : 'NC',
        '#9b59b6',
        (ncVal ? ncVal + ' NC' : 'NC Item') + ' — ' + itemName
      ));
    } else if (entry && entry.price !== null) {
      const priceBg = entry.inflated ? '#e74c3c' : '#2ecc40';
      target.appendChild(createInlineBadge(
        shortNP(entry.price),
        priceBg,
        formatNP(entry.price) + (entry.inflated ? ' — inflated' : '') + ' — click for Shop Wizard',
        '/shops/wizard.phtml?string=' + encodeURIComponent(itemName),
        'Shop Wizard — ' + itemName
      ));
    } else {
      target.appendChild(createInlineBadge(
        '???',
        '#888',
        'Search Shop Wizard',
        '/shops/wizard.phtml?string=' + encodeURIComponent(itemName),
        'Shop Wizard — ' + itemName
      ));
    }

    // Rarity badge
    if (entry && entry.rarity) {
      target.appendChild(createInlineBadge(
        'r' + entry.rarity,
        rarityColor(entry.rarity),
        'Rarity ' + entry.rarity + ' — ' + rarityLabel(entry.rarity)
      ));
    }

    // Sale status badge
    if (entry && entry.saleStatus && entry.saleStatus.status && entry.saleStatus.status !== 'regular') {
      const status = entry.saleStatus.status.toUpperCase();
      target.appendChild(createInlineBadge(
        status,
        status === 'ETS' ? '#2ecc40' : '#e74c3c',
        status === 'ETS' ? 'Easy to Sell' : 'Hard to Sell'
      ));
    }

    // SDB count badge — routes to the in-page SDB panel when sdb-tracker is
    // installed, else opens a floating window on the native SDB page.
    if (sdbCount > 0) {
      target.appendChild(createInlineBadge(
        'SDB: ' + sdbCount,
        '#3498db',
        sdbCount + ' in Safety Deposit Box — click to open',
        () => NPH.showInSDB({ name: itemName, title: 'Safety Deposit Box — ' + itemName })
      ));
    }
  }

  // ─── SDB index ────────────────────────────────────────────────────────────

  let sdbIndex = null;

  function buildSDBIndex() {
    try {
      const raw = localStorage.getItem(SDB_KEY);
      if (!raw) return;
      const inv = JSON.parse(raw);
      if (!inv || !inv.items) return;

      sdbIndex = {};
      for (const item of Object.values(inv.items)) {
        if (item.name) {
          const key = item.name.toLowerCase();
          sdbIndex[key] = (sdbIndex[key] || 0) + item.qty;
        }
      }
    } catch { sdbIndex = null; }
  }

  function getSDBCount(name) {
    if (!sdbIndex || !name) return 0;
    return sdbIndex[name.toLowerCase()] || 0;
  }

  // ─── Scan Quick Stock table for item names ────────────────────────────────

  function extractItemName(span) {
    // Walk only direct text nodes, ignoring .qs-count-badge / .nph-qs-badge children
    let name = '';
    for (const node of span.childNodes) {
      if (node.nodeType === 3) name += node.textContent;
    }
    return name.trim();
  }

  function getItemRows() {
    const rows = [];
    const tableRows = document.querySelectorAll('.quickstock-table .np-table-row');
    for (const tr of tableRows) {
      const firstTd = tr.querySelector('td');
      if (!firstTd) continue;
      const span = firstTd.querySelector('span');
      if (!span) continue;
      if (span.querySelector('strong')) continue; // skip Check All row
      const name = extractItemName(span);
      if (name) rows.push({ cell: firstTd, name });
    }
    return rows;
  }

  const fetchedNames = new Set();

  async function applyBadges() {
    const itemRows = getItemRows();
    for (const row of itemRows) {
      const entry = await NPH.items.getItem(row.name);
      const sdbCount = getSDBCount(row.name);
      renderInlineBadges(row.cell, row.name, entry, sdbCount);
    }
  }

  async function scanItems() {
    const itemRows = getItemRows();
    if (itemRows.length === 0) return;

    // Render from IndexedDB cache immediately
    await applyBadges();

    const namesToFetch = [];
    for (const row of itemRows) {
      const key = row.name.toLowerCase();
      if (fetchedNames.has(key)) continue;
      const entry = await NPH.items.getItem(row.name);
      if (!entry || !NPH.items.isCachedPriceFresh(entry)) {
        namesToFetch.push(row.name);
      }
      fetchedNames.add(key);
    }

    if (namesToFetch.length > 0) {
      try {
        await NPH.items.fetchItems(namesToFetch);
        await applyBadges();
      } catch (err) {
        console.warn('[NPH Quick Stock] itemdb fetch error:', err);
      }
    }
  }

  // ─── Entry Point ──────────────────────────────────────────────────────────

  buildSDBIndex();
  scanItems();

  // Vue re-renders the table on radio clicks; re-apply badges from memory.
  const tableContainer = document.getElementById('quickstock-table-container');
  if (tableContainer) {
    const observer = new MutationObserver(() => {
      clearTimeout(observer._t);
      observer._t = setTimeout(applyBadges, 50);
    });
    observer.observe(tableContainer, { childList: true, subtree: true });
  }

  } // end init()
})();
