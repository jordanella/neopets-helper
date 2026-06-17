// ==UserScript==
// @name         Neopets Helper — Default Bottom Bar Theme
// @namespace    neopets-helper
// @version      1.0.0
// @description  Default NPH renderer: bottom bar with dropup menu, NST clock, bar action registry. First of potentially many themes — replaceable via NPH.setRenderer().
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

  initThemeBar(window.NPH);

  function initThemeBar(NPH) {

    if (!NPH || !NPH.themeBase) {
      console.warn('[NPH UI] themeBase not loaded — bailing');
      return;
    }

    var TB = NPH.themeBase;

  // ─── Default Theme: Bottom Bar ──────────────────────────────────────────
  // Built-in renderer. A custom theme can call NPH.setRenderer() later to
  // replace this — last writer wins.
  // ═══════════════════════════════════════════════════════════════════════════

  const STYLES_BAR = `
    html { height: calc(100% - 39px) !important; }
    #nph-bar {
      position: fixed; bottom: 0; left: 0; right: 0; z-index: 100000;
      height: 36px;
      display: flex; align-items: center;
      /* Bar tracks the same chrome as primary buttons + window headers
         (header-bg + header-fg) so the whole NPH surface reads as one palette. */
      background: var(--nph-ui-window-header-bg);
      border-top: 3px solid var(--nph-ui-window-border);
      font-family: var(--nph-ui-font-body);
      font-size: var(--nph-ui-fs-md); color: var(--nph-ui-window-header-fg);
      padding: 0 8px;
      gap: 0;
    }

    div#superfooter { bottom: 39px !important; }
    div#superfooter .panel_shown { bottom: 20px !important; }

    div.premium-widget__2024 { bottom: 39px !important; }

    .nph-bar-brand {
      font-family: var(--nph-ui-font-display);
      font-weight: 500; font-size: var(--nph-ui-fs-xl); letter-spacing: 0.3px;
      color: var(--nph-ui-window-header-fg);
      padding: 0 10px; height: 100%;
      display: flex; align-items: center;
      white-space: nowrap; flex-shrink: 0;
      user-select: none; cursor: pointer;
      transition: filter .1s;
    }
    .nph-bar-brand:hover, .nph-bar-brand:focus {
      filter: brightness(1.15);
      outline: none;
    }
    .nph-bar-brand:focus-visible {
      outline: 2px solid var(--nph-ui-window-border);
      outline-offset: -2px;
    }

    .nph-bar-sep {
      width: 1px; height: 20px; background: var(--nph-ui-window-border); flex-shrink: 0;
    }

    /* ── Dropup trigger ──
       .nph-bar-item is purely a positioning container so the dropup (an
       absolutely-positioned child) anchors here. The visible button is the
       .nph-bar-trigger span inside — that's the only thing that gets the
       hover treatment, so brightness filter doesn't cascade into the dropup
       and rows inside the dropup keep their own a.nph-link:hover styling. */
    .nph-bar-item {
      position: relative;
      height: 100%;
    }
    .nph-bar-trigger {
      display: flex; align-items: center; gap: 6px;
      padding: 0 12px; height: 100%;
      cursor: pointer; color: var(--nph-ui-window-header-fg);
      background: var(--nph-ui-window-header-bg);
      transition: filter .1s; user-select: none;
      white-space: nowrap;
      font-family: var(--nph-ui-font-body);
      font-size: var(--nph-ui-fs-md); letter-spacing: 0.3px;
    }
    .nph-bar-trigger:hover { filter: brightness(1.1); }
    .nph-bar-item .nph-summary-dot {
      width: 6px; height: 6px; border-radius: 50%;
    }
    .nph-summary-dot.has-available { background: var(--nph-ui-color-success); box-shadow: 0 0 4px var(--nph-ui-color-success); }
    .nph-summary-dot.all-done { background: var(--nph-ui-color-neutral); }
    .nph-summary-dot.has-cooldown { background: var(--nph-ui-color-warning); }
    .nph-summary-dot.none { background: transparent; }

    /* ── Dropup panel ──
       Positioned a few px above the bar to clear the bar's 3px top border
       (was overlapping it). border-bottom omitted because the bar's coloured
       top border serves as the dropup's visual base edge. */
    .nph-dropup {
      display: none; position: absolute; bottom: calc(100% + 3px);
      left: 0; min-width: 220px; max-height: 70vh;
      overflow-y: auto; overflow-x: hidden;
      background: var(--nph-ui-bg);
      border: 1px solid var(--nph-ui-border);
      border-bottom: 0;
      border-radius: var(--nph-ui-radius) var(--nph-ui-radius) 0 0;
      box-shadow: 0 -4px 20px var(--nph-ui-shadow);
      /* No top padding so the sticky section header sits flush against the
         top edge of the dropup; bottom keeps a little breathing room. */
      padding: 0 0 6px;
      margin-bottom: 0;
    }
    .nph-dropup.visible { display: block; }

    /* ── Overflow "More ▾" dropup (plan 07 part 3) ──
       A normal .nph-bar-item placed at the end of the section row. Hidden by
       default (display:none via inline style toggled in JS) so it occupies no
       width until the collapse loop puts sections inside it. */
    .nph-bar-more .nph-bar-trigger { /* shares trigger chrome */ }
    /* Inside the More panel each collapsed section becomes a grouped block:
       its sticky header (reusing .nph-dropup-title chrome) + its item rows.
       The header sticks to the top of the scroll region so you keep context
       while scrolling a long combined list. position:sticky is NOT stripped by
       Neopets' <style> filter (only position:fixed/absolute/relative on some
       selectors are touched) — but to be safe we also re-assert it inline in JS
       where it matters. */
    .nph-dropup-group + .nph-dropup-group { margin-top: 2px; }
    .nph-dropup-group-head {
      position: -webkit-sticky; position: sticky; top: 0; z-index: 1;
    }

    /* Make any section's own header sticky within its scrollable dropup so long
       sections keep their title visible while scrolling. */
    .nph-dropup > .nph-dropup-title {
      position: -webkit-sticky; position: sticky; top: 0; z-index: 1;
    }

    /* ── Links inside dropups ── */
    a.nph-link {
      display: flex; align-items: center; gap: 8px; padding: var(--nph-ui-menu-item-pad-y) 14px;
      color: var(--nph-ui-text); text-decoration: none; transition: background .1s;
      font-family: var(--nph-ui-font-body);
      font-weight: normal; text-align: left; font-size: var(--nph-ui-fs-md);
    }
    a.nph-link:hover { background: var(--nph-ui-bg-hover); color: var(--nph-ui-text-hover); }

    /* Bar-dropup item bits — .nph-dot and .nph-count rules removed (now use
       .nph-ui-dot from the palette and text-color helpers via countTextClass). */
    .nph-link-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    /* Trophy badges for game items: tapered cup shape (rounded top, narrow base). */
    .nph-trophy {
      display: inline-block; width: 8px; height: 10px;
      border-radius: 4px 4px 1px 1px;
      vertical-align: middle; flex-shrink: 0;
    }
    .nph-trophy-gold        { background: #f1c40f; }
    .nph-trophy-silver      { background: #b0b6bd; }
    .nph-trophy-bronze      { background: #cd7f32; }
    .nph-trophy-placeholder { background: transparent; border: 1px solid var(--nph-ui-text-dim); opacity: .5; }

    /* Inline link to a game's competitive high-scores table. */
    .nph-game-hs-link {
      display: inline-block; padding: 0 4px;
      font-size: var(--nph-ui-fs-xxs); font-weight: 700; line-height: 1.2;
      border: 1px solid var(--nph-ui-border); border-radius: 3px;
      color: var(--nph-ui-text-muted); text-decoration: none;
    }
    .nph-game-hs-link:hover { color: var(--nph-ui-text); border-color: var(--nph-ui-text-muted); }

    /* ── Dropup header (plan 07 part 4) ──
       An intentional accented header: the bar's header-bg chrome reads as a
       banner, with an accent underline tying it to the palette. The dropup
       already crops to border-radius on its own container, and Neopets strips
       border-radius/position from <style> tags — but this header sits flush at
       the panel top so it needs no own radius. text-align reset to left per
       feedback_neopets_text_align_bleed. */
    .nph-dropup-title {
      padding: 8px 12px 7px;
      margin-bottom: 4px;
      background: var(--nph-ui-window-header-bg);
      color: var(--nph-ui-window-header-fg);
      border-bottom: 2px solid var(--nph-ui-window-border);
      text-align: left;
    }
    .nph-dropup-title-main {
      display: flex; align-items: center; gap: 8px;
      text-align: left;
    }
    .nph-dropup-title-main .nph-summary-dot {
      width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0;
    }
    .nph-dropup-title-text {
      flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis;
      white-space: nowrap;
      font-family: var(--nph-ui-font-display);
      font-size: var(--nph-ui-fs-2xl); font-weight: 500;
      letter-spacing: 0.3px;
    }
    /* Status summary line: "3 ready · 2 done", dot-coded. */
    .nph-dropup-summary {
      display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px;
      margin-top: 5px;
      font-family: var(--nph-ui-font-body);
      font-size: var(--nph-ui-fs-xs);
      color: var(--nph-ui-window-header-fg);
      opacity: 0.8; text-align: left;
    }
    .nph-dropup-summary-part {
      display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;
    }
    .nph-dropup-summary .nph-summary-dot {
      width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0;
    }

    /* ── Footer items (right side) ── */
    .nph-bar-spacer { flex: 1; }

    .nph-bar-action {
      display: flex; align-items: center; gap: 5px;
      padding: 0 10px; height: 100%;
      cursor: pointer; color: var(--nph-ui-window-header-fg);
      background: var(--nph-ui-window-header-bg);
      transition: filter .1s; user-select: none;
      font-family: var(--nph-ui-font-body);
      font-size: var(--nph-ui-fs-md); letter-spacing: 0.3px; white-space: nowrap;
    }
    .nph-bar-action:hover { filter: brightness(1.1); }

    /* -- Display modes (Wave 28) --
       Bar actions render in one of three modes, resolved from the action's
       display option (iconOnly:true maps to 'icon' for back-compat):
         is-icon      -> LARGER icon, NO text (label kept as title/aria-label)
         is-icon-text -> smaller icon (current size) + visible text label
         is-text      -> text label only, no icon
       is-icon-only is retained as an alias of is-icon so any older callers /
       the narrow-degrade path keep working unchanged. */

    /* icon mode: large icon, no label, tight side padding. */
    .nph-bar-action.is-icon,
    .nph-bar-action.is-icon-only { padding: 0 9px; gap: 0; }
    .nph-bar-action.is-icon .nph-bar-action-label,
    .nph-bar-action.is-icon-only .nph-bar-action-label { display: none; }

    /* text mode: no icon at all (defensive — text actions render no icon node). */
    .nph-bar-action.is-text .nph-bar-action-icon { display: none; }

    /* Icon glyph/image sizing. The glyph rides slightly larger than body text
       so emoji read clearly; images are constrained to the bar height. Icons are
       vertically centered + object-fit:contain so the larger size still fits the
       36px bar height. */
    .nph-bar-action-icon {
      display: inline-flex; align-items: center; justify-content: center;
      flex-shrink: 0; line-height: 1;
    }
    .nph-bar-action-glyph { font-size: var(--nph-ui-fs-lg); }
    img.nph-bar-action-icon {
      width: 16px; height: 16px; object-fit: contain; vertical-align: middle;
    }

    /* Larger icon for the icon-only display modes — ~22px image, proportionally
       larger glyph — still comfortably within the 36px bar height. */
    .nph-bar-action.is-icon img.nph-bar-action-icon,
    .nph-bar-action.is-icon-only img.nph-bar-action-icon {
      width: 22px; height: 22px;
    }
    .nph-bar-action.is-icon .nph-bar-action-glyph,
    .nph-bar-action.is-icon-only .nph-bar-action-glyph {
      font-size: var(--nph-ui-fs-2xl);
    }

    /* Clock cell — STABLE width so time updates never reflow neighbours.
       tabular-nums makes every digit the same advance width; a min-width sized
       to the widest rendered string ("NST 12:00:00 AM") + centered text keeps
       the cell from growing/shrinking as the seconds tick (variable-width
       digits/AM↔PM would otherwise shift the sep + actions to its left). */
    .nph-bar-nst {
      padding: 0 10px; font-size: var(--nph-ui-fs-sm); color: var(--nph-ui-window-header-fg);
      opacity: 0.7;
      white-space: nowrap; flex-shrink: 0; cursor: pointer; transition: opacity .15s;
      font-variant-numeric: tabular-nums;
      min-width: 125px; text-align: center;
    }
    .nph-bar-nst:hover { opacity: 1; }

    /* ── Empty state inside dropup ── */
    .nph-bar-empty {
      padding: 12px 14px; font-size: var(--nph-ui-fs-md); color: var(--nph-ui-text-muted); line-height: 1.5;
    }
    .nph-bar-empty a { text-decoration: underline; font-weight: bold; }
  `;

  // ── Item HTML helper ──

  var barEl;
  var _nstInterval = null;

  // ── Overflow state (plan 07 part 3) ──
  // _sectionDescriptors: per-render snapshot of each section (header + item
  //   rows HTML) so the "More" dropup can rebuild collapsed sections.
  // _barResizeObs: the single ResizeObserver watching barEl; torn down and
  //   rebuilt on each render so observers never leak across paints.
  // _overflowRaf: pending rAF handle so resize bursts coalesce into one pass.
  var _sectionDescriptors = [];
  var _barResizeObs = null;
  var _overflowRaf = 0;
  // Below this bar width, right-side actions collapse to icon-only so the
  // essential actions (Explore/Events/Settings) stay reachable.
  var NARROW_BAR_PX = 560;

  function renderItemHTML(item, trackedKeys) {
    var tk = NPH.activities.trackKeyOf(item);
    var isTracked = tk && (trackedKeys.has(tk) || item.markOnClick);
    var entry = isTracked ? NPH.getEntry(tk) : null;
    var status = isTracked ? NPH.activities.getStatus(entry) : 'none';
    var badge = '';
    var badgeClass = status;

    // Suppress status display but keep dot spacer
    if (item.hideStatus) {
      status = 'none';
      badge = '';
    }

    if (!item.hideStatus && item.timeWindows) {
      var tw = NPH.activities.getTimeWindowInfo(item.timeWindows);
      if (tw.inWindow && status !== 'done') {
        status = 'available';
      } else {
        status = 'cooldown';
        badge = NPH.activities.formatRemaining(tw.msUntilNext);
        var ms = tw.msUntilNext;
        if (ms > 60 * 60 * 1000) badgeClass = 'cd-far';
        else if (ms > 15 * 60 * 1000) badgeClass = 'cd-mid';
        else badgeClass = 'cd-soon';
        return '<a class="nph-link" href="' + _attr(item.url) + '" data-open-mode="' + _attr(item.openMode || 'tab') + '" data-title="' + _attr(item.label) + '" title="' + _attr(item.label) + '">'
          + '<span class="nph-ui-dot nph-ui-dot-' + status + '"></span>'
          + '<span class="nph-link-label">' + item.label + '</span>'
          + (badge ? '<span class="nph-ui-text-xs ' + NPH.ui.countTextClass(badgeClass) + '">' + badge + '</span>' : '')
          + '</a>';
      }
    }

    if (!item.hideStatus) {
      if (status === 'cooldown') {
        badge = NPH.activities.formatCooldown(entry) || 'wait';
        var remaining = entry && entry.cooldownUntil ? entry.cooldownUntil - Date.now() : 0;
        if (remaining > 60 * 60 * 1000) badgeClass = 'cd-far';
        else if (remaining > 15 * 60 * 1000) badgeClass = 'cd-mid';
        else badgeClass = 'cd-soon';
      } else if (status === 'done') {
        badge = 'done';
      } else if (entry && entry.maxCount > 1 && !NPH.activities.needsReset(entry)) {
        badge = entry.count + '/' + entry.maxCount;
      }
    }
    var markAttr = item.markOnClick ? ' data-mark-key="' + tk + '"' : '';
    var fetchAttr = item.fetchOnClick
      ? ' data-fetch-url="' + item.fetchOnClick.url + '" data-fetch-key="' + tk + '" data-fetch-label="' + item.label + '" data-fetch-max="' + (item.fetchOnClick.maxCount || 20) + '"'
      : '';
    return '<a class="nph-link" href="' + _attr(item.url) + '" data-open-mode="' + _attr(item.openMode || 'tab') + '" data-title="' + _attr(item.label) + '" title="' + _attr(item.label) + '"' + markAttr + fetchAttr + '>'
      + '<span class="nph-ui-dot nph-ui-dot-' + status + '"></span>'
      + '<span class="nph-link-label">' + item.label + '</span>'
      + (badge ? '<span class="nph-ui-text-xs ' + NPH.ui.countTextClass(badgeClass) + '">' + badge + '</span>' : '')
      + '</a>';
  }

  // ── Loose (uncategorized) bar button (Wave 26) ──
  // A section-less on-bar item rendered as a DIRECT clickable bar button (not a
  // dropup trigger). Reuses .nph-bar-item / .nph-bar-trigger chrome so it sits
  // visually among the section triggers, but clicking navigates per openMode
  // (handled by the delegated loose-click listener) instead of toggling a panel.
  // It still carries mark/fetch data-attrs so the existing delegated mark/fetch
  // handlers keep working for tracked loose items.
  function renderLooseButtonHTML(item, trackedKeys) {
    var tk = NPH.activities.trackKeyOf(item);
    var isTracked = tk && (trackedKeys.has(tk) || item.markOnClick);
    var entry = isTracked ? NPH.getEntry(tk) : null;
    var status = isTracked ? NPH.activities.getStatus(entry) : 'none';
    if (item.hideStatus) status = 'none';
    else if (item.timeWindows) {
      var tw = NPH.activities.getTimeWindowInfo(item.timeWindows);
      status = (tw.inWindow && status !== 'done') ? 'available' : (status === 'done' ? 'done' : 'cooldown');
    }
    var dotClass = status === 'available' ? 'has-available'
      : status === 'done' ? 'all-done'
      : status === 'cooldown' ? 'has-cooldown' : 'none';

    var markAttr = item.markOnClick ? ' data-mark-key="' + _attr(tk) + '"' : '';
    var fetchAttr = item.fetchOnClick
      ? ' data-fetch-url="' + _attr(item.fetchOnClick.url) + '" data-fetch-key="' + _attr(tk) + '" data-fetch-label="' + _attr(item.label) + '" data-fetch-max="' + (item.fetchOnClick.maxCount || 20) + '"'
      : '';

    return '<div class="nph-bar-item nph-bar-loose" data-loose-item="' + _attr(item.key || item.label) + '">'
      + '<span class="nph-bar-trigger" data-loose-url="' + _attr(item.url || '') + '"'
      + ' data-open-mode="' + _attr(item.openMode || 'tab') + '"' + markAttr + fetchAttr
      + ' data-title="' + _attr(item.label) + '" title="' + _attr(item.label) + '">'
      + '<span class="nph-summary-dot ' + dotClass + '"></span>'
      + _esc(item.label)
      + '</span>'
      + '</div>';
  }

  // Map the legacy nph-count status modifier to a palette text-color helper.
  // Status semantics: cd-far = far cooldown (least urgent), cd-mid = ~15-60 min,
  // cd-soon = imminent, done = task complete. Exposed on NPH.ui so the
  // activities/explore renderer (separate IIFE) can use the same mapping.
  NPH.ui.countTextClass = function (badgeClass) {
    if (badgeClass === 'done') return 'nph-ui-text-success';
    if (badgeClass === 'cd-far') return 'nph-ui-text-dim';
    if (badgeClass === 'cd-mid') return 'nph-ui-text-warn';
    if (badgeClass === 'cd-soon') return 'nph-ui-text-accent';
    return 'nph-ui-text-muted';
  };

  // ── Bar action (right-side) HTML (plan 07 part 2) ──
  // Renders one registry action: optional icon (glyph or image URL) + label,
  // with the icon-only collapse and the Events-style unread badge overlay.
  //
  // Badge correctness: the overlay is a sibling <span data-bar-badge="<id>">
  // inside the action box (which is position:relative whenever badge is set),
  // so it anchors to the box regardless of whether the icon, the label, or both
  // are showing. The registering module still updates it by data-bar-badge id —
  // unchanged from before — so Events' unread count keeps working over the icon.
  function _isIconUrl(s) { return /^(https?:|data:|\/\/|\/)/i.test(s); }

  // Resolve the effective display mode for a bar action (Wave 28).
  //   • explicit ba.display ('icon' | 'icon-text' | 'text') wins (validated)
  //   • legacy ba.iconOnly:true → 'icon'
  //   • otherwise default to 'icon-text' when an icon is present, else 'text'
  // 'icon' / 'icon-text' silently fall back to 'text' when there's no icon to
  // show (so a mis-registered icon-mode action still renders its label, not a
  // blank box). Exposed on NPH.ui so other themes/modules can reuse the mapping.
  // Built-in "Site Modifications" (Settings → Appearance). Registered once;
  // each reads its live enabled state so JS mods need no enable/disable churn.
  var _siteModsRegistered = false;
  function _registerBuiltinSiteMods() {
    if (_siteModsRegistered || !NPH.ui || !NPH.ui.registerSiteMod) return;
    _siteModsRegistered = true;

    NPH.ui.registerSiteMod({
      id: 'hide-footer',
      label: 'Hide page footer',
      hint: 'Hides the Neopets page footer (#footer__2020).',
      css: '#footer__2020, .footer__2020 { display: none !important; }',
      default: false,
    });

    NPH.ui.registerSiteMod({
      id: 'nav-search-helper',
      label: 'Nav search opens NPH search',
      hint: 'Makes the Neopets nav search icon open the NPH search palette instead of its default.',
      default: false,
      init: function () {
        // Capture-phase interceptor beats the icon's native onclick. It checks
        // the live enabled state each click, so toggling the mod takes effect
        // without re-binding or restoring the original handler.
        document.addEventListener('click', function (e) {
          if (!NPH.ui.isSiteModEnabled('nav-search-helper')) return;
          var icon = e.target && e.target.closest ? e.target.closest('.nav-search-icon__2020') : null;
          if (!icon) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          if (NPH.search && NPH.search.open) NPH.search.open();
        }, true);
      },
    });
  }

  function _resolveBarActionDisplay(ba) {
    var mode = ba.display;
    if (mode !== 'icon' && mode !== 'icon-text' && mode !== 'text') {
      mode = ba.iconOnly ? 'icon' : (ba.icon ? 'icon-text' : 'text');
    }
    if ((mode === 'icon' || mode === 'icon-text') && !ba.icon) mode = 'text';
    return mode;
  }
  NPH.ui.resolveBarActionDisplay = _resolveBarActionDisplay;

  function renderBarActionHTML(ba) {
    var mode = _resolveBarActionDisplay(ba);
    var iconOnly = (mode === 'icon');       // large icon, no visible label
    var showIcon = (mode !== 'text');       // icon present for icon + icon-text
    var showLabel = (mode !== 'icon');      // visible text for icon-text + text

    // Icon-only modes lean on title/aria-label for the (hidden) name.
    var titleText = iconOnly ? (ba.title || ba.label) : ba.title;
    var titleAttr = titleText ? ' title="' + _attr(titleText) + '"' : '';
    // position:relative anchors the badge overlay; icon mode tightens padding.
    var modeCls = iconOnly ? ' is-icon' : (mode === 'text' ? ' is-text' : ' is-icon-text');
    var cls = 'nph-bar-action' + modeCls;
    var styleAttr = ba.badge ? ' style="position:relative"' : '';
    var ariaAttr = iconOnly ? ' role="button" aria-label="' + _attr(ba.label) + '"' : '';

    var iconHtml = '';
    if (showIcon && ba.icon) {
      iconHtml = _isIconUrl(ba.icon)
        ? '<img class="nph-bar-action-icon" src="' + _attr(ba.icon) + '" alt="" aria-hidden="true">'
        : '<span class="nph-bar-action-icon nph-bar-action-glyph" aria-hidden="true">' + _esc(ba.icon) + '</span>';
    }
    // Keep the label out of the DOM in icon mode (we lean on aria-label there).
    // Otherwise render the visible text label.
    var labelHtml = showLabel
      ? '<span class="nph-bar-action-label">' + _esc(ba.label) + '</span>'
      : '';

    var badgeHtml = ba.badge
      ? '<span class="nph-notify-badge" data-bar-badge="' + _attr(ba.id) + '"></span>'
      : '';

    return '<div class="' + cls + '" data-bar-action="' + _attr(ba.id) + '"'
      + styleAttr + titleAttr + ariaAttr + '>'
      + iconHtml + labelHtml + badgeHtml + '</div>';
  }

  // ── Dropup-header summary line (plan 07 part 4) ──
  // Builds the "3 ready · 2 done · 1 waiting" line under the section title,
  // colour-coded with the same status-dot palette the bar already uses. Returns
  // '' when the section has nothing tracked (so plain link-only sections — e.g.
  // bookmarks — get no empty meta row). Counts come straight from
  // getSectionSummary; available/cooldown/done map to the dot palette classes.
  function _summaryLineHTML(summary) {
    if (!summary || summary.tracked === 0) return '';
    var parts = [];
    if (summary.available > 0) {
      parts.push('<span class="nph-dropup-summary-part">'
        + '<span class="nph-summary-dot has-available"></span>'
        + summary.available + ' ready</span>');
    }
    if (summary.cooldown > 0) {
      parts.push('<span class="nph-dropup-summary-part">'
        + '<span class="nph-summary-dot has-cooldown"></span>'
        + summary.cooldown + ' waiting</span>');
    }
    if (summary.done > 0) {
      parts.push('<span class="nph-dropup-summary-part">'
        + '<span class="nph-summary-dot all-done"></span>'
        + summary.done + ' done</span>');
    }
    if (!parts.length) return '';
    return '<div class="nph-dropup-summary">' + parts.join('') + '</div>';
  }

  // ── Section dropup header (extracted so the overflow "More" pass can rebuild
  // a collapsed section's header identically to its inline form). ──
  function _sectionHeaderHTML(section, summaryDot, itemCount, summaryLine) {
    // Display-only header: status dot + title. The dropup is purely
    // presentational now — all management lives in the Explore panel's Quick
    // Links tab (right-click a bar section → "Manage in Quick Links").
    return '<div class="nph-dropup-title">'
      + '<div class="nph-dropup-title-main">'
      + '<span class="nph-summary-dot ' + summaryDot + '"></span>'
      + '<span class="nph-dropup-title-text">' + section.title + '</span>'
      + '</div>'
      + summaryLine
      + '</div>';
  }

  // ── Logo launcher (plan 07 part 5) ──
  // The brand opens the primary launcher. plan 08 owns NPH.search.open;
  // guard so the bar degrades gracefully if it isn't present.
  function openLauncher() {
    if (NPH.search && NPH.search.open) NPH.search.open();
  }

  // ── openItemUrl (Wave 26) ──
  // Open a bar item's url honoring its openMode. Local to the bar (per task
  // constraint) to avoid a load-order dependency on a parallel NPH.activities
  // helper. Modes: 'tab' → same tab, 'newtab' → new browser tab, 'window' →
  // floating NPH.ui.window with an iframe. Falls back to same-tab nav.
  function openItemUrl(url, mode, title) {
    if (!url) return;
    if (mode === 'newtab') {
      window.open(url, '_blank');
      return;
    }
    if ((mode === 'window' || mode === 'window-bare') && NPH.ui && typeof NPH.ui.window === 'function') {
      var fw = NPH.ui.window({
        resizable: true,
        persistPosition: true,
        minimizable: true,
        closable: true,
        id: 'nph-bar-page',
        title: title || 'Page',
        width: 800,
        height: 600,
        minWidth: 400,
        minHeight: 300,
      });
      // 'window-bare' opts the iframe into the chrome-strip cleanup performed by
      // nph-iframe-bootstrap (it reads frameElement.dataset.nphCleanup at
      // document-start). 'window' leaves the full Neopets page intact.
      var bareAttr = mode === 'window-bare' ? 'data-nph-cleanup="1" ' : '';
      fw.setContent('<iframe ' + bareAttr + 'src="' + _attr(url) + '" style="width:100%;height:100%;border:none;background:#fff"></iframe>');
      return;
    }
    // Default + 'tab': navigate the current tab.
    location.href = url;
  }

  // Context menu for a bar item (direct loose button OR a dropup a.nph-link row).
  // Open behaviors via openItemUrl + a "Manage in Quick Links" entry. Anchored
  // above the bar element, flush, reusing the same chrome as section/action menus.
  // Opened from a right-click on a dropup row / loose item — positioned at the
  // CURSOR (not flush/snapped to the bar) and without item icons.
  function _showBarItemContextMenu(e, url, mode, title) {
    NPH.ui.menu({
      x: e.clientX, y: e.clientY,
      items: [
        { label: 'Open in current tab',     onClick: function () { openItemUrl(url, 'tab', title); } },
        { label: 'Open in new tab',         onClick: function () { openItemUrl(url, 'newtab', title); } },
        { label: 'Open in floating window', onClick: function () { openItemUrl(url, 'window', title); } },
        { label: 'Open in floating window (no chrome)', onClick: function () { openItemUrl(url, 'window-bare', title); } },
        '---',
        { label: 'Manage in Quick Links',   onClick: function () { TB.openBrowse('navigation'); } },
      ],
    });
  }

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function _attr(s) {
    return _esc(s).replace(/"/g, '&quot;');
  }

  // ════════════════════════════════════════════════════════════════════════
  // Bar overflow collapse (plan 07 part 3)
  // ════════════════════════════════════════════════════════════════════════
  // Strategy: after layout, measure the row. The brand, spacer, right-side bar
  // actions, separator and clock are always kept. When the section dropup
  // triggers overflow the available width, move the TRAILING section triggers
  // into a single "More ▾" dropup (rebuilt from _sectionDescriptors) until the
  // row fits. We also reserve the More trigger's own width up front so the loop
  // doesn't thrash by collapsing one too few then overflowing again.
  //
  // Runs:  • after every renderMenu (scheduled via rAF in _scheduleOverflow)
  //        • on ResizeObserver(barEl), debounced through the same rAF
  // Leak-safety: each render disconnects the previous observer before making a
  // new one; the rAF handle is cancelled before re-scheduling.

  function _scheduleOverflow() {
    if (_overflowRaf) cancelAnimationFrame(_overflowRaf);
    _overflowRaf = requestAnimationFrame(function () {
      _overflowRaf = 0;
      try { _applyOverflow(); }
      catch (err) { if (NPH.logError) NPH.logError('barOverflow', err); }
    });
  }

  function _setupResizeObserver() {
    // Tear down any prior observer so we never accumulate one per render.
    if (_barResizeObs) { try { _barResizeObs.disconnect(); } catch (e) {} _barResizeObs = null; }
    if (!barEl || typeof ResizeObserver === 'undefined') return;
    _barResizeObs = new ResizeObserver(function () { _scheduleOverflow(); });
    _barResizeObs.observe(barEl);
  }

  // Move every collapsed section back inline (used at the top of each pass so we
  // always measure the fully-expanded row, then collapse from a known state).
  function _resetOverflow() {
    if (!barEl) return;
    var moreItem = barEl.querySelector('[data-more-dropup]');
    var morePanel = barEl.querySelector('[data-more-panel]');
    if (moreItem) moreItem.style.display = 'none';
    if (morePanel) morePanel.innerHTML = '';
    barEl.querySelectorAll('[data-section-trigger]').forEach(function (el) {
      el.style.display = '';
    });
  }

  // Narrow-width degrade: below NARROW_BAR_PX, force right-side bar actions to
  // icon-only (drop labels) so Explore/Events/Settings stay reachable even when
  // sections are collapsing. Honour each action's own iconOnly: once true, never
  // re-show a label we were told to hide. Actions with no icon keep their label
  // (otherwise they'd vanish). Toggled by class so no re-render is needed.
  function _applyNarrowDegrade(barWidth) {
    var narrow = barWidth > 0 && barWidth < NARROW_BAR_PX;
    barEl.querySelectorAll('[data-bar-action]').forEach(function (el) {
      var hasIcon = !!el.querySelector('.nph-bar-action-icon');
      var label = el.querySelector('.nph-bar-action-label');
      // Already icon-only by registration (label absent) — leave as-is.
      if (!label) return;
      if (narrow && hasIcon) {
        el.classList.add('is-icon-only', 'is-narrow-collapsed');
        label.style.display = 'none';
        if (!el.getAttribute('title')) {
          el.setAttribute('title', label.textContent || '');
          el.setAttribute('data-narrow-title', '1');
        }
      } else if (el.classList.contains('is-narrow-collapsed')) {
        // Only undo the degrade WE applied (don't clobber registration intent).
        el.classList.remove('is-icon-only', 'is-narrow-collapsed');
        label.style.display = '';
        if (el.getAttribute('data-narrow-title')) {
          el.removeAttribute('title');
          el.removeAttribute('data-narrow-title');
        }
      }
    });
  }

  function _applyOverflow() {
    // Resilience: never throw if the bar isn't mounted or hasn't laid out yet.
    if (!barEl || !barEl.isConnected) return;
    var barWidth = barEl.clientWidth;
    if (!barWidth) { _scheduleOverflow(); return; } // zero-width → defer one frame

    // Start from a fully-expanded row so measurements are deterministic.
    _resetOverflow();
    _applyNarrowDegrade(barWidth);

    var moreItem = barEl.querySelector('[data-more-dropup]');
    var morePanel = barEl.querySelector('[data-more-panel]');
    var spacer = barEl.querySelector('.nph-bar-spacer');
    if (!moreItem || !morePanel || !spacer) return;

    var triggers = Array.prototype.slice.call(barEl.querySelectorAll('[data-section-trigger]'));
    if (!triggers.length) return;

    // ── Width budget ──
    // Width-sum model (NOT spacer.offsetLeft): the spacer is flex:1 and shrinks
    // to ~0 when the row overflows, which would make any position-based "where
    // does the section row end" read meaningless. Instead we sum intrinsic
    // widths. Everything that must stay = brand + sep + spacer(min 0) + every
    // child AFTER the spacer (bar actions, sep, clock). Available for sections =
    // barEl content width − those fixed costs. Section triggers and More are the
    // only flex items at content size, so offsetWidth is their intrinsic width.
    var contentW = barEl.clientWidth; // excludes border; padding is inside clientWidth
    var padW = 0;
    try {
      var cs = getComputedStyle(barEl);
      padW = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    } catch (e) {}
    contentW -= padW;

    var fixedW = 0;
    var kids = barEl.children;
    var pastSpacer = false;
    for (var k = 0; k < kids.length; k++) {
      var kid = kids[k];
      if (kid === spacer) { pastSpacer = true; continue; } // spacer min width = 0
      if (kid.hasAttribute('data-section-trigger') || kid === moreItem) continue; // collapsible
      // Brand/sep before spacer + everything after spacer = fixed cost.
      fixedW += kid.offsetWidth;
    }

    var avail = contentW - fixedW;

    // Sum of intrinsic widths of currently-inline section triggers, plus More's
    // own width when it's shown (reserved so we don't collapse one too few).
    function usedWidth() {
      var w = 0;
      for (var i = 0; i < triggers.length; i++) {
        if (triggers[i].style.display !== 'none') w += triggers[i].offsetWidth;
      }
      if (moreItem.style.display !== 'none') w += moreItem.offsetWidth;
      return w;
    }

    if (usedWidth() <= avail + 0.5) return; // fits expanded — nothing to collapse

    // Overflow: collapse trailing triggers into More until the row fits.
    // Reveal More first (reserving its width) so we don't collapse one too few.
    moreItem.style.display = '';
    var collapsedIds = [];
    var guard = triggers.length + 1;
    while (usedWidth() > avail + 0.5 && guard-- > 0) {
      // Find the last still-inline section trigger and hide it.
      var inline = triggers.filter(function (t) { return t.style.display !== 'none'; });
      if (!inline.length) break;
      var victim = inline[inline.length - 1];
      victim.style.display = 'none';
      collapsedIds.unshift(victim.getAttribute('data-section-trigger'));
    }

    if (!collapsedIds.length) {
      // Nothing actually collapsed (e.g. a single oversized trigger) — hide More
      // again so we don't show an empty launcher.
      moreItem.style.display = 'none';
      return;
    }

    // Build the More panel: each collapsed section as a grouped block (its
    // sticky header + item rows), in original order. Reuses renderItemHTML
    // output captured at render time, so status dots / badges / click targets
    // (data-mark-key, data-fetch-url) all work via the bar's existing delegated
    // handlers — no re-wiring needed.
    var descById = {};
    for (var d = 0; d < _sectionDescriptors.length; d++) descById[_sectionDescriptors[d].id] = _sectionDescriptors[d];
    var moreHtml = '';
    for (var c = 0; c < collapsedIds.length; c++) {
      var desc = descById[collapsedIds[c]];
      if (!desc) continue;
      moreHtml += '<div class="nph-dropup-group">'
        + '<div class="nph-dropup-group-head">' + desc.header + '</div>'
        + desc.items
        + '</div>';
    }
    morePanel.innerHTML = moreHtml;
  }

  // ── Register default renderer ──
  // A custom theme loaded later can call NPH.setRenderer() to replace this.

  NPH.ready(function () {

    NPH.setRenderer({

      init: function (coreState) {
        var style = document.createElement('style');
        style.id = 'nph-bar-styles';
        style.textContent = STYLES_BAR;
        document.head.appendChild(style);

        // Auto-detect uses persisted settings.detectedVars — no per-page-load
        // re-sampling. Detection only fires when the user toggles auto-detect
        // ON or when the nav-top mutation observer sees Neopets swap the page
        // chrome (e.g. via the preferences theme select). Seed the in-memory
        // cache so applyTheme has a fallback if settings.detectedVars is empty.
        TB._detectedVars = (coreState.settings.detectedVars && Object.keys(coreState.settings.detectedVars).length)
          ? Object.assign({}, coreState.settings.detectedVars)
          : (TB._detectedVars || {});
        TB.applyTheme(coreState.settings.theme, coreState.settings.varOverrides);
        TB.applyCustomCSS(coreState.settings.customCSS);
        _registerBuiltinSiteMods();
        if (NPH.ui.applySiteMods) NPH.ui.applySiteMods();
        // Watch .nav-top__2020 for Neopets-side theme swaps. Event-driven —
        // no polling. No-op when the element isn't on the current page.
        TB.installNavTopObserver();
        TB.createModals();
        TB.createLiveToastStack();

        barEl = document.createElement('div');
        barEl.id = 'nph-bar';
        document.body.appendChild(barEl);

        // Delegated mark-on-click
        barEl.addEventListener('click', function (e) {
          var link = e.target.closest('[data-mark-key]');
          if (link) NPH.activities.markCompleted(link.dataset.markKey);
        });

        // Delegated fetch-on-click (minigames)
        barEl.addEventListener('click', function (e) {
          var link = e.target.closest('[data-fetch-url]');
          if (link) {
            e.preventDefault();
            NPH.activities.handleFetchClick(link.dataset.fetchKey, link.dataset.fetchLabel, link.dataset.fetchUrl, parseInt(link.dataset.fetchMax) || 20);
          }
        });

        // Delegated openMode navigation (Wave 26) — owns navigation for any bar
        // item carrying data-open-mode: dropup a.nph-link rows AND direct loose
        // buttons. Honors openMode via openItemUrl so it works uniformly across
        // 'tab' / 'newtab' / 'window'. Skips fetch items (the fetch handler above
        // already preventDefaulted and runs its own flow). The mark-on-click
        // handler above runs independently, so marking still happens alongside
        // navigation. Loose-button url lives on data-loose-url (no href); dropup
        // rows use their href.
        barEl.addEventListener('click', function (e) {
          var el = e.target.closest('[data-open-mode]');
          if (!el) return;
          if (el.hasAttribute('data-fetch-url')) return; // fetch flow owns it
          e.preventDefault();
          // Close any open dropup so a window/newtab open doesn't leave it up.
          barEl.querySelectorAll('.nph-dropup.visible').forEach(function (d) { d.classList.remove('visible'); });
          var url = el.getAttribute('data-loose-url') || el.getAttribute('href') || '';
          openItemUrl(url, el.getAttribute('data-open-mode') || 'tab', el.getAttribute('data-title') || el.getAttribute('title') || '');
        });

        // Delegated context menu for bar items (Wave 26) — dropup a.nph-link rows
        // AND direct loose buttons. Open behaviors + "Manage in Quick Links".
        barEl.addEventListener('contextmenu', function (e) {
          var el = e.target.closest('a.nph-link[data-open-mode], [data-loose-item] [data-open-mode]');
          if (!el) return;
          e.preventDefault();
          e.stopPropagation();
          var url = el.getAttribute('data-loose-url') || el.getAttribute('href') || '';
          _showBarItemContextMenu(e, url, el.getAttribute('data-open-mode') || 'tab', el.getAttribute('data-title') || el.getAttribute('title') || '');
        });

        // Empty-bar-space context menu (Wave 26). Bound on barEl; fires only when
        // the right-click didn't land on a specific item/action/trigger (those
        // handlers stopPropagation, so this never double-fires). Offers at least
        // "Manage in Quick Links".
        barEl.addEventListener('contextmenu', function (e) {
          if (e.target.closest('[data-open-mode], [data-loose-item], [data-section-trigger], [data-bar-action], [data-dropup], a.nph-link')) return;
          e.preventDefault();
          NPH.ui.menu({ x: e.clientX, y: e.clientY, items: [
            { label: 'Manage in Quick Links', onClick: function () { TB.openBrowse('navigation'); } },
          ] });
        });

        // Click outside any dropup to close it
        document.addEventListener('click', function (e) {
          if (!e.target.closest('#nph-bar')) {
            barEl.querySelectorAll('.nph-dropup.visible').forEach(function (d) { d.classList.remove('visible'); });
          }
        });

        // Register the default theme's built-in bar actions. Modules can
        // slot in before/between/after by picking an order outside 200..240.
        // registerBarAction de-dupes by id, so this is safe to re-run if
        // init ever fires twice.
        //
        // Explore replaces the old separate Activities/Shops/Games buttons:
        //   left-click → toggle the panel (close if open, else open to the
        //                last-viewed tab; defaults to All on first open)
        //   right-click → context menu to jump straight to a specific tab
        NPH.registerBarAction({
          id: 'explore', label: 'Explore', order: 200, display: 'icon',
          icon: 'https://images.neopets.com/themes/h5/basic/images/journal-icon.png',
          title: 'Browse activities, shops, and games (right-click for tabs)',
          onClick: function () {
            if (TB._browseWin && document.body.contains(TB._browseWin.el)) {
              TB._browseWin.close();
            } else {
              TB.openBrowse(TB._browseView || 'all');
            }
          },
          // Tab list mirrors the current Explore tab set. Quick Links is the
          // curated nav set (internal view id stays 'navigation' for stability);
          // it's first + the default view. No "Bookmarks" tab — it folded into
          // Quick Links in Wave 21.
          contextMenu: [
            { label: 'Quick Links', onClick: function () { TB.openBrowse('navigation'); } },
            { label: 'Activities',  onClick: function () { TB.openBrowse('activity'); } },
            { label: 'Shops',       onClick: function () { TB.openBrowse('shop'); } },
            { label: 'Games',       onClick: function () { TB.openBrowse('game'); } },
          ],
        });
        NPH.registerBarAction({ id: 'events', label: 'Events', order: 230, display: 'icon',
          icon: 'https://images.neopets.com/themes/h5/basic/images/v2/calendar-icon.png',
          title: 'Activity feed & notifications',
          badge: true, onClick: function () { TB.openEvents(); } });
        NPH.registerBarAction({ id: 'settings', label: 'Settings', order: 240, display: 'icon',
          icon: 'https://images.neopets.com/themes/h5/basic/images/dailies-widget/dailieswidget-settings.png',
          title: 'Settings',
          onClick: function () { TB.openSettings(); } });
      },

      renderMenu: function (data) {
        // barEl is created in init(). Early nph:update events — a catalog
        // re-seed, or a module registering a bar action / provider before the
        // renderer's init has run — can reach _rerenderMenu() while barEl is
        // still undefined. Bail until the bar is mounted; init registers its own
        // bar actions, so it always triggers a full paint once barEl exists (and
        // any action/provider registered earlier is already stored, so nothing
        // is lost).
        if (!barEl) return;
        var sections = data.sections, trackedKeys = data.trackedKeys, nstTimeStr = data.nstTimeStr;
        // Section-less on-bar items (Wave 26) — rendered as direct bar buttons.
        // Fall back to the array's attached property if a caller passed only
        // `sections` (e.g. an older data shape).
        var looseItems = data.looseItems || (sections && sections.looseItems) || [];

        // Brand doubles as the primary launcher (plan 07 part 5). Clicking it
        // opens the search/command palette (owned by plan 08, exposed as
        // NPH.search.open). role=button + tabindex so it's keyboard reachable.
        var html = '<span class="nph-bar-brand" data-bar-launcher role="button" tabindex="0"'
          + ' title="Search \u00b7 Ctrl+K">\u2726 NPH</span>';
        html += '<div class="nph-bar-sep"></div>';

        var hasSections = false;

        // Section descriptors retained for the overflow collapse pass: the
        // "More ▾" dropup rebuilds each collapsed section's header + item rows
        // from these (no DOM scraping), so collapsed sections render identically
        // to inline ones. Reset on every render — never accumulates across paints.
        _sectionDescriptors = [];

        for (var si = 0; si < sections.length; si++) {
          var section = sections[si];
          if (section.showInMenu === false) continue;
          var visibleItems = section.items.filter(function (i) { return NPH.activities.isItemVisible(i); });
          if (visibleItems.length === 0) continue;

          var summary = NPH.activities.getSectionSummary(section, trackedKeys);
          var summaryDot = summary.tracked === 0 ? 'none' : 'all-done';
          if (summary.available > 0) summaryDot = 'has-available';

          var dropupItems = '';
          for (var ii = 0; ii < visibleItems.length; ii++) {
            if (NPH.activities.shouldHideCompleted(visibleItems[ii], section, trackedKeys)) continue;
            dropupItems += renderItemHTML(visibleItems[ii], trackedKeys);
          }

          // ── Dropup header (plan 07 part 4) ──
          // Intentional accented header: status dot + title, with an optional
          // status summary line ("3 ready · 2 done") driven by getSectionSummary
          // + the dot palette. Display-only (no Manage gear — that moved to the
          // Quick Links tab in Wave 22).
          // Token-driven; text-align reset on the header per the bleed feedback.
          var itemCount = visibleItems.length;
          var summaryLine = _summaryLineHTML(summary);
          var headerHtml = _sectionHeaderHTML(section, summaryDot, itemCount, summaryLine);

          // Stash for the overflow pass before appending the inline trigger.
          _sectionDescriptors.push({
            id: section.id,
            title: section.title,
            summaryDot: summaryDot,
            header: headerHtml,
            items: dropupItems,
          });

          html += '<div class="nph-bar-item" data-dropup="' + section.id + '"'
            + ' data-section-trigger="' + section.id + '">'
            + '<span class="nph-bar-trigger">'
            + '<span class="nph-summary-dot ' + summaryDot + '"></span>'
            + section.title
            + '</span>'
            + '<div class="nph-dropup" data-dropup-panel="' + section.id + '">'
            + headerHtml
            + dropupItems
            + '</div></div>';
          hasSections = true;
        }

        // ── Loose (uncategorized) direct buttons (Wave 26) ──
        // Rendered after the section triggers, in the order buildMenuSections
        // produced (honoring any '__uncategorized' sectionOverrides ordering).
        // Each is a single clickable button — clicking navigates per openMode.
        for (var li = 0; li < looseItems.length; li++) {
          var litem = looseItems[li];
          if (!NPH.activities.isItemVisible(litem)) continue;
          // Loose (direct-on-bar) items honor hide-when-done/cooldown too — the
          // synthetic loose bucket has no section object, so pass null.
          if (NPH.activities.shouldHideCompleted(litem, null, trackedKeys)) continue;
          html += renderLooseButtonHTML(litem, trackedKeys);
          hasSections = true;
        }

        // "More ▾" overflow dropup — always emitted at the END of the section
        // row (before the spacer). Starts hidden (display:none inline) and empty;
        // the post-render collapse pass fills + reveals it only when sections
        // don't fit. Kept in the DOM unconditionally so the collapse loop has a
        // stable target and ResizeObserver can re-expand without a full re-render.
        html += '<div class="nph-bar-item nph-bar-more" data-dropup="__more__"'
          + ' data-more-dropup style="display:none">'
          + '<span class="nph-bar-trigger">More ▾</span>'
          + '<div class="nph-dropup" data-dropup-panel="__more__" data-more-panel></div>'
          + '</div>';

        if (!hasSections) {
          // Defaults self-register on every page now (no settings visit
          // required), so an empty bar means the catalog is still seeding on
          // this load — a reload resolves it. Avoid the old "Run Setup" prompt.
          html += '<div class="nph-bar-empty">'
            + 'Setting up your menu… reload if it stays empty.'
            + '</div>';
        }

        html += '<div class="nph-bar-spacer"></div>';
        // Bar actions come from the registry (NPH.registerBarAction).
        // Default theme registers Activities/Shops/Games/Events/Settings
        // on init; modules can slot extra entries in via order.
        var barActions = NPH.getBarActions ? NPH.getBarActions() : [];
        for (var bai = 0; bai < barActions.length; bai++) {
          var ba = barActions[bai];
          html += renderBarActionHTML(ba);
        }
        html += '<div class="nph-bar-sep"></div>';
        html += '<span class="nph-bar-nst" title="Click to open clock \u00B7 Right-click for options">NST ' + nstTimeStr + '</span>';

        barEl.innerHTML = html;

        // ── Live NST clock (create once, not on every render) ──
        var nstEl = barEl.querySelector('.nph-bar-nst');
        if (nstEl && !_nstInterval) {
          _nstInterval = setInterval(function () {
            var now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
            var el = document.querySelector('.nph-bar-nst');
            if (el) el.textContent = 'NST ' + now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
          }, 1000);
        }

        // ── Logo launcher (plan 07 part 5) ──
        // The brand opens the primary launcher. plan 08 owns NPH.search.open;
        // guard so the bar degrades gracefully if search isn't loaded yet.
        var brandEl = barEl.querySelector('[data-bar-launcher]');
        if (brandEl) {
          brandEl.addEventListener('click', function () { openLauncher(); });
          brandEl.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLauncher(); }
          });
        }

        // ── Dropup toggle on click ──
        // The bar dropup is now purely presentational: section header + clickable
        // links. All menu management (reorder, pin/unpin, sections) moved to the
        // Explore panel's Quick Links tab (Wave 22). The in-bar Manage window was
        // removed.
        barEl.querySelectorAll('[data-dropup]').forEach(function (trigger) {
          trigger.addEventListener('click', function (e) {
            if (e.target.closest('a.nph-link')) return;
            var panel = trigger.querySelector('.nph-dropup');
            var wasVisible = panel.classList.contains('visible');
            barEl.querySelectorAll('.nph-dropup.visible').forEach(function (d) { d.classList.remove('visible'); });
            if (!wasVisible) panel.classList.add('visible');
          });
          // Right-clicking a section trigger jumps to the Quick Links tab where
          // bar membership + ordering are now managed (reuses TB.openBrowse with
          // the 'navigation' view id).
          trigger.addEventListener('contextmenu', function (e) {
            if (e.target.closest('a.nph-link')) return;
            e.preventDefault();
            e.stopPropagation();
            NPH.ui.menu({ x: e.clientX, y: e.clientY, items: [
              { label: 'Manage in Quick Links', onClick: function () { TB.openBrowse('navigation'); } },
            ] });
          });
        });

        // ── Footer actions: delegate to registry by data-bar-action ──
        function _findBarDef(id) {
          var actions = NPH.getBarActions ? NPH.getBarActions() : [];
          return actions.find(function (a) { return a.id === id; });
        }
        barEl.querySelectorAll('[data-bar-action]').forEach(function (el) {
          el.addEventListener('click', function (e) {
            e.stopPropagation();
            var def = _findBarDef(el.dataset.barAction);
            if (def && typeof def.onClick === 'function') {
              try { def.onClick(e); }
              catch (err) { NPH.logError('barAction:' + el.dataset.barAction, err); }
            }
          });
          el.addEventListener('contextmenu', function (e) {
            var def = _findBarDef(el.dataset.barAction);
            if (!def || !def.contextMenu || !def.contextMenu.length) return;
            e.preventDefault();
            e.stopPropagation();
            TB.showBarContextMenu(el, def.contextMenu);
          });
        });

        // ── Overflow collapse (plan 07 part 3) ──
        // Rebuild the ResizeObserver fresh each render (old one disconnected
        // inside _setupResizeObserver, so observers never leak), then schedule
        // the measure→collapse pass for after layout settles.
        _setupResizeObserver();
        _scheduleOverflow();
      },

      // Delegate shared rendering to themeBase
      renderSettings: function (data) { TB.renderSettings(data); },
      renderActivities: function (data) { TB.renderActivities(data); },
      renderShops: function (data) { TB.renderShops(data); },
      renderGames: function (data) { TB.renderGames(data); },
      showToast: function (html, opts) { return TB.showToast(html, opts); },
      dismissToast: function (toast) { TB.dismissToast(toast); },
      // Unified entry-based toast (image cell + title/body + auto-dismiss) —
      // shares the .nph-toast card + #nph-toast-container with live toasts.
      showEntryToast: function (entry) { return TB.showEntryToast(entry); },

    });

  }, { requireRenderer: false });

  } // end initThemeBar

})();
