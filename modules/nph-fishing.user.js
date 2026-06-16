// ==UserScript==
// @name         Neopets Helper — Fishing Vortex Helper
// @namespace    neopets-helper
// @version      1.0.0
// @description  Opens fishing results in a floating window instead of navigating away
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/water/fishing.phtml
// @match        https://neopets.com/water/fishing.phtml
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const NPH = window.NPH;
  if (!NPH) { console.warn('[NPH] Shared library not loaded'); return; }

  NPH.registerModule({
    id: 'fishing',
    name: 'Fishing Vortex Helper',
    description: 'Opens fishing results in a floating window instead of navigating away',
    version: '1.0.0',
    author: 'jordanella',
    category: 'helper',
    tags: ['helper'],
    defaultEnabled: true,
    keys: [],
    requires: { lib: '>=1.0.0' },
  });

  if (!NPH.isModuleEnabled('fishing')) return;

  // Bail entirely when the scheduler is driving this page in an iframe —
  // the form interceptor below redirects submission into a nested floating
  // window, which breaks the scheduler's waitForLoad cycle.
  try {
    if (window.frameElement && window.frameElement.dataset && window.frameElement.dataset.nphScheduler) return;
  } catch (_) { /* cross-origin frameElement is fine, fall through */ }

  // ─── Extra cleanup when rendered inside an iframe ──────────────────────
  // Must run before the form check — the result page has no form, so the
  // script would bail early and never reach this code otherwise.
  if (window.self !== window.top) {
    const hideSelectors = ['a[href="/water/fishing.phtml"]', '.page-title__2020', '#navsub-buffer__2020'];

    function hideMatches() {
      for (const sel of hideSelectors) {
        for (const el of document.querySelectorAll(sel)) {
          el.style.display = 'none';
        }
      }
    }

    function centerParagraphs() {
      for (const p of document.querySelectorAll('p')) {
        p.style.textAlign = 'center';
      }
    }

    function onMutation() {
      hideMatches();
      centerParagraphs();
    }

    onMutation();
    new MutationObserver(onMutation).observe(document.body, { childList: true, subtree: true });

    // Log fishing result to events (wait for content to load)
    function tryLogResult() {
      const text = document.body.innerText;
      if (!text.includes('You reel in')) return false;

      // Case 1: caught an item (.item-single__2020 with item name in next <b>)
      const itemDiv = document.querySelector('.item-single__2020');
      if (itemDiv) {
        const itemEl = document.querySelector('.item-single__2020 + p b, .item-single__2020 ~ p b');
        const itemName = itemEl ? itemEl.textContent.trim().replace(/!$/, '') : 'something';
        const bgMatch = window.getComputedStyle(itemDiv).backgroundImage.match(/url\(["']?(.+?)["']?\)/);
        const itemImg = bgMatch ? bgMatch[1] : null;
        const skillMatch = text.match(/fishing skill increases to (\d+)/i);

        NPH.logEvent({
          source: 'fishing',
          type: 'catch',
          message: 'Caught: ' + itemName,
          image: itemImg,
          detail: skillMatch ? 'Fishing skill: ' + skillMatch[1] : null,
          data: { item: itemName, skill: skillMatch ? parseInt(skillMatch[1]) : null },
        });
        NPH.notify('Caught: ' + itemName, {
          type: 'success',
          source: 'fishing',
          image: itemImg,
          detail: skillMatch ? 'Fishing skill: ' + skillMatch[1] : null,
        });
        return true;
      }

      // Case 2: caught nothing
      if (text.includes('Nothing!')) {
        NPH.logEvent({
          source: 'fishing',
          type: 'miss',
          message: 'Caught nothing',
        });
        NPH.notify('Fishing: caught nothing', {
          type: 'info',
          source: 'fishing',
        });
        return true;
      }

      return false;
    }

    if (!tryLogResult()) {
      const resultObs = new MutationObserver(() => {
        if (tryLogResult()) resultObs.disconnect();
      });
      resultObs.observe(document.body, { childList: true, subtree: true });
    }
  }

  // Find the fishing form — button text varies depending on state
  const fishBtn = document.querySelector('form[action="/water/fishing.phtml"] input[type="submit"]');
  if (!fishBtn) return;

  const form = fishBtn.closest('form');

  // ─── Intercept form submission → open in floating window ──────────────
  let currentFishWin = null;

  form.addEventListener('submit', (e) => {
    e.preventDefault();

    // Close any existing result window first
    if (currentFishWin) {
      try { currentFishWin.close(); } catch (_) {}
    }

    const win = NPH.ui.window({
      resizable: true,
      persistPosition: true,
      minimizable: true,
      closable: true,
      flushBody: true,
      id: 'fishing-result',
      title: 'Fishing Vortex',
      width: 700,
      height: 500,
      onClose: () => { currentFishWin = null; form.target = ''; },
    });
    currentFishWin = win;

    // Create a named iframe inside the floating window body
    win.bodyEl.innerHTML = '';
    const iframe = document.createElement('iframe');
    iframe.name = 'nph-fishing-frame';
    iframe.style.cssText = 'width:100%; height:100%; border:none;';
    win.bodyEl.appendChild(iframe);

    // Target the form at our iframe and resubmit
    form.target = 'nph-fishing-frame';
    form.submit();
  });

})();
