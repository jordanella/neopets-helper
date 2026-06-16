// ==UserScript==
// @name         Neopets Helper — Quest Log Quick Links
// @namespace    neopets-helper
// @version      1.0.0
// @description  Adds quick navigation links to quest log tasks based on quest type
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/questlog/*
// @match        https://neopets.com/questlog/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const NPH = window.NPH;
  if (!NPH) { console.warn('[NPH] Shared library not loaded'); return; }

  NPH.registerModule({
    id: 'questlog-links',
    name: 'Quest Log Quick Links',
    description: 'Adds quick navigation links to quest log tasks based on quest type',
    version: '1.0.0',
    author: 'jordanella',
    category: 'helper',
    tags: ['quest', 'helper', 'navigation'],
    defaultEnabled: true,
    keys: [],
    requires: { lib: '>=1.0.0' },
  });

  if (!NPH.isModuleEnabled('questlog-links')) return;

  // ─── SDB-aware link factory ────────────────────────────────────────────────
  // For category quests (feed/groom/play/read) we prefer to open the SDB
  // browse panel filtered to the relevant category — but only when the SDB
  // module is installed AND enabled. Otherwise the link falls back to the
  // native Safety Deposit Box page for that category (opened in a new tab so
  // the quest log stays put). The `cat:` filter is a case-insensitive
  // substring match against itemdb categories, so short tokens like `food`
  // also match "Foods", `groom` matches "Grooming", etc.
  //
  // Native category ids (verified against the live SDB category dropdown):
  //   Food = 18 · Grooming = 10 · Toys = 5 · Books = 6
  function sdbLink(label, catId, catToken) {
    return {
      label,
      url: '/safetydeposit.phtml?obj_name=&category=' + catId,
      panel: 'cat:' + catToken,
    };
  }

  // ─── Wheels ─────────────────────────────────────────────────────────────────
  // URLs match the canonical activity registry in lib/nph-detectors.user.js.
  // `win: true` opens the wheel in a floating window instead of navigating away.
  // `keepChrome: true` leaves the page intact (header/footer/sidebar) rather
  // than reparenting just the content cell — the Flash/Ruffle wheels and their
  // spin controls rely on surrounding page scripts, so culling the chrome
  // breaks them. They still open windowed; they're just not stripped.
  const WHEELS = {
    excitement:   { label: 'Wheel of Excitement',   url: '/faerieland/wheel.phtml',            win: true, keepChrome: true },
    knowledge:    { label: 'Wheel of Knowledge',    url: '/medieval/knowledge.phtml',          win: true, keepChrome: true },
    mediocrity:   { label: 'Wheel of Mediocrity',   url: '/prehistoric/mediocrity.phtml',      win: true, keepChrome: true },
    misfortune:   { label: 'Wheel of Misfortune',   url: '/halloween/wheel/index.phtml',       win: true, keepChrome: true },
    extravagance: { label: 'Wheel of Extravagance', url: '/desert/extravagance.phtml',         win: true, keepChrome: true },
    monotony:     { label: 'Wheel of Monotony',     url: '/prehistoric/monotony/monotony.phtml', win: true, keepChrome: true },
    starlight:    { label: 'Wheel of Starlight',    url: '/premium/wheel.phtml',               win: true, keepChrome: true },
  };

  // Resolve the specific wheel named in the quest text (title + description +
  // task). The daily-quest description spells it out, e.g.
  // "Spin the Wheel of Knowledge in Brightvale". If no specific wheel is
  // named, offer the three free, always-available wheels.
  function resolveWheel(text) {
    const t = text.toLowerCase();
    for (const key of Object.keys(WHEELS)) {
      if (t.includes(key)) return [WHEELS[key]];
    }
    return [WHEELS.excitement, WHEELS.knowledge, WHEELS.mediocrity];
  }

  // ─── Quest type → links, keyed by the category icon filename ────────────────
  // Each quest renders <div class="ql-quest-category"><img src=".../icons/
  // {Type}.png"></div>. The icon basename is a stable enum, so we key off it
  // instead of fuzzy-matching the title — no more false positives from words
  // like "read" inside "bread". Keys are the lowercased basename.
  //
  // Handlers receive the combined quest text (for cases like the wheel that
  // need to read which specific target the quest names). Unknown icons return
  // nothing and are intentionally skipped — we'd rather show no link than a
  // wrong one.
  const QUEST_TYPES = {
    // Feed/Play/Read/Groom: the SDB panel performs the action directly, so a
    // single SDB button is all that's needed (no separate Inventory link). It
    // opens pre-filtered to the relevant category; the button just reads
    // "Safety Deposit Box".
    feed:      () => [sdbLink('Safety Deposit Box', 18, 'food')],
    play:      () => [sdbLink('Safety Deposit Box', 5, 'toy')],   // "Play With a Pet" (toy)
    read:      () => [sdbLink('Safety Deposit Box', 6, 'book')],
    groom:     () => [sdbLink('Safety Deposit Box', 10, 'groom')],
    purchase:  () => [
      { label: 'Shops', explore: 'shop', url: '/shops/wizard.phtml' },
      { label: 'Healing Springs', url: '/faerieland/springs.phtml', win: true },
      { label: 'General Store', url: '/generalstore.phtml', title: 'Ever Stocked General Store', win: true },
    ],
    playgame:  () => [{ label: 'Games', explore: 'game', url: '/games/' }],
    spinwheel: (text) => resolveWheel(text),
    battle:    () => [{ label: 'Battledome', url: '/dome/index.phtml' }],   // Battle.png
    customise: () => [{ label: 'Customisation', url: '/customise/' }],      // Customise.png
    fishing:   () => [{ label: 'Fishing Vortex', url: '/water/fishing.phtml' }],  // Fishing.png
  };

  // "Visit NC Mall" and "Check out Popular NC Items" — icon may be NCMall.png
  // or TryOn.png and isn't reliably distinct between the two quests, so key
  // both names to one handler that splits on the title (only the popular
  // quest says "popular").
  // NC Mall is cross-origin (ncmall.neopets.com) — can't be chrome-culled and
  // may refuse framing, so these open in a new tab rather than a floating window.
  const ncMall = (text) => /popular/i.test(text)
    ? [{ label: 'Popular NC Items', url: 'https://ncmall.neopets.com/mall/search.phtml?type=popular_items&cat=54&page=1&limit=24' }]
    : [{ label: 'NC Mall', url: 'https://ncmall.neopets.com/mall/shop.phtml' }];
  QUEST_TYPES.ncmall = QUEST_TYPES.tryon = ncMall;

  function iconKey(quest) {
    const img = quest.querySelector('.ql-quest-category img');
    if (!img) return '';
    const src = img.getAttribute('src') || '';
    const m = src.match(/\/([^/]+)\.(?:png|gif|jpg|jpeg|svg)(?:\?|$)/i);
    return m ? m[1].toLowerCase() : '';
  }

  // ─── Styling (injected once) ────────────────────────────────────────────────
  function ensureStyles() {
    if (document.getElementById('nph-quest-links-style')) return;
    const style = document.createElement('style');
    style.id = 'nph-quest-links-style';
    style.textContent =
      // 48px left indent aligns the buttons with the quest text column (past
      // the category icon), matching the rest of the quest-log layout.
      '.nph-quest-links{display:flex;gap:6px;flex-wrap:wrap;margin-top:12px;padding-left:48px;}'
      + '.nph-quest-btn{white-space:nowrap;}';
    (document.head || document.documentElement).appendChild(style);
  }

  // ─── Tab scoping ─────────────────────────────────────────────────────────────
  // The NeoPass tab loads its own quests into the SAME #QuestLogQuests
  // container via retrieveQuests(3). We only want to annotate the player's own
  // Daily/Tutorial quests, so bail whenever the active tab is NeoPass.
  function isNeoPassTabActive() {
    const active = document.querySelector('.questlog-tabs .questlog-tab.tab-active');
    return !!active && /neopass/i.test(active.textContent || '');
  }

  // ─── Link rendering ──────────────────────────────────────────────────────────

  // Open the NPH Explore panel to a specific tab ('shop' | 'game' | ...).
  // Returns false if the panel isn't available so callers can fall back.
  function openExplore(tab) {
    const tb = NPH.themeBase;
    if (tb && typeof tb.openBrowse === 'function') { tb.openBrowse(tab); return true; }
    return false;
  }

  // Open a Neopets page in its own floating window, so multiple quest targets
  // can stay open side by side. Windows are tracked by a stable per-target key
  // (derived from the URL): re-clicking the same link focuses its existing
  // window instead of spawning a duplicate, while a different link opens a new
  // window alongside. The window factory's stacking offset keeps freshly opened
  // windows from landing exactly on top of one another.
  //
  // Setting `nphCleanup` before the iframe navigates lets nph-iframe-bootstrap
  // reparent just the page's content cell (no header/footer/sidebar) — this
  // works for same-origin pages (Healing Springs, the General Store). Links
  // marked `keepChrome` (the wheels) skip the flag and load the full page, so
  // their page scripts keep working. Cross-origin pages (NC Mall on
  // ncmall.neopets.com) load raw: the bootstrap doesn't run there and the
  // iframe may even be refused via X-Frame-Options. Falls back to a new tab if
  // the window component is unavailable. Optional link.width / link.height size
  // the window on first open.
  const floatWins = new Map(); // key → window handle

  function windowKey(link) {
    const seed = link.url || link.label || '';
    return 'nph-questlog-window-' + seed.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  }

  function openFloatingWindow(link) {
    if (!(NPH.ui && typeof NPH.ui.window === 'function')) {
      window.open(link.url, '_blank', 'noopener');
      return;
    }
    const key = windowKey(link);
    const existing = floatWins.get(key);
    if (existing && document.body.contains(existing.el)) {
      existing.setTitle(link.label);
      existing.bringToFront();
      return;
    }
    const floatWin = NPH.ui.window({
      id: key,
      title: link.label,
      width: link.width || 760,
      height: link.height || 720,
      minWidth: 420,
      minHeight: 400,
      resizable: true,
      minimizable: true,
      closable: true,
      draggable: true,
      persistPosition: true,
      flushBody: true,
      onClose: () => { floatWins.delete(key); },
    });
    floatWins.set(key, floatWin);
    const iframe = document.createElement('iframe');
    if (!link.keepChrome) iframe.dataset.nphCleanup = '1'; // strip chrome (same-origin only)
    iframe.style.cssText = 'width:100%;height:100%;border:none;background:#fff;display:block;';
    floatWin.setContent(iframe);                     // connect before navigating
    iframe.src = link.url;                           // now the cleanup flag is set
  }

  // Resolve a link descriptor to an action. Priority: floating window →
  // in-page Explore tab → in-page SDB panel → open the URL in a new tab (keeps
  // the quest log open).
  function runLink(link) {
    if (link.win) { openFloatingWindow(link); return; }
    if (link.explore && openExplore(link.explore)) return;
    // Try the in-page SDB panel; fallback:false means it stays a no-op when the
    // sdb-tracker module is absent, so we drop through to the new-tab open below
    // (which keeps the quest log page in place).
    if (link.panel && NPH.showInSDB({ search: link.panel, fallback: false })) return;
    if (link.url) window.open(link.url, '_blank', 'noopener');
  }

  function makeButton(link) {
    const onClick = (e) => { if (e && e.stopPropagation) e.stopPropagation(); runLink(link); };
    if (NPH.ui && typeof NPH.ui.createButton === 'function') {
      return NPH.ui.createButton(link.label, onClick, {
        variant: 'primary',
        className: 'nph-quest-btn',
        title: link.title || link.label,
      });
    }
    // Fallback if the shared UI button factory isn't available.
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nph-ui-btn nph-quest-btn';
    btn.textContent = link.label;
    btn.title = link.title || link.label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  function addLinksToQuests() {
    if (isNeoPassTabActive()) return;

    const root = document.getElementById('QuestLogQuests');
    if (!root) return;

    ensureStyles();

    for (const quest of root.querySelectorAll('.questlog-quest')) {
      // Already annotated.
      if (quest.querySelector('.nph-quest-links')) continue;

      // Skip completed quests — a non-disabled Claim button means the reward
      // is ready, so the player no longer needs a shortcut to the activity.
      const claim = quest.querySelector('.ql-claim');
      if (claim && !claim.disabled) continue;

      const key = iconKey(quest);
      const handler = QUEST_TYPES[key];
      if (!handler) continue; // unknown quest type → don't bother

      const titleEl = quest.querySelector('.ql-quest-title');
      const descEl = quest.querySelector('.ql-quest-description');
      const taskEl = quest.querySelector('.ql-task-description');
      const text = [titleEl, descEl, taskEl]
        .map((el) => (el ? el.textContent.trim() : ''))
        .join(' ');

      const links = handler(text);
      if (!links || !links.length) continue;

      const container = document.createElement('div');
      container.className = 'nph-quest-links';
      for (const link of links) container.appendChild(makeButton(link));

      // Insert after the task list, falling back to the details block.
      const taskList = quest.querySelector('.ql-tasks');
      if (taskList && taskList.parentNode) {
        taskList.parentNode.insertBefore(container, taskList.nextSibling);
      } else {
        const details = quest.querySelector('.ql-quest-details');
        if (details) details.appendChild(container);
      }
    }
  }

  // ─── Main ─────────────────────────────────────────────────────────────────────
  // The quest log loads (and swaps between tabs) asynchronously, so observe a
  // stable ancestor and re-run on changes. addLinksToQuests is idempotent and
  // cheap, so a coalesced re-run per animation frame is enough.
  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; addLinksToQuests(); });
  }

  schedule();

  const observerRoot = document.getElementById('QuestLogContent') || document.body;
  const observer = new MutationObserver(schedule);
  observer.observe(observerRoot, { childList: true, subtree: true });
})();
