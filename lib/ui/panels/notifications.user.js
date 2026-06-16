// ==UserScript==
// @name         Neopets Helper — Notifications Panel UI
// @namespace    neopets-helper
// @version      1.0.0
// @description  Live Toast Stack (in-place updatable toasts for queued/running/success/error operations) + Notification Panel (log browser). Reads from the NPH.notify queue.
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

  initNotificationsPanel(window.NPH);

  function initNotificationsPanel(NPH) {

    if (!NPH || !NPH.themeBase) {
      console.warn('[NPH UI] themeBase not loaded — bailing');
      return;
    }

    var TB = NPH.themeBase;

    // ─── Toast / Live-Toast CSS ──────────────────────────────────────────────
    // Owns both transient toasts (.nph-toast emitted by TB.showToast in core)
    // and the live-toast stack (#nph-live-toast-stack created below for
    // queued/running/success/error operations from NPH.notify({ state })).
    // Both surfaces attach directly to document.body so they don't inherit
    // .nph-ui-themed — explicit font fallback below.
    var TOAST_CSS = ''
      + '.nph-toast {'
      + '  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;'
      + '}'
      // ── Unified toast stack — BOTH one-shot event toasts (auto-dismiss) and
      // live/progress toasts (in-place updatable) render here as .nph-toast cards.
      + '#nph-toast-container {'
      + '  position: fixed; bottom: 66px; right: 16px; z-index: 96500;'
      + '  display: flex; flex-direction: column-reverse; gap: 8px;'
      + '  pointer-events: none;'
      + '  max-height: calc(100vh - 140px); overflow-y: auto; overflow-x: hidden;'
      + '  scrollbar-width: thin;'
      + '}'
      + '.nph-toast {'
      + '  pointer-events: auto;'
      + '  text-align: left;' /* defensive reset — Neopets legacy BODY{text-align:center} bleeds into body-mounted surfaces */
      + '  overflow: hidden;' /* clip the full-width header strip to the rounded top corners */
      + '  background: var(--nph-ui-bg);'
      // Clean dark border + hard bottom drop, identical to NPH buttons — no
      // intent-coloured side accent bars.
      + '  border: var(--nph-ui-btn-border-width) solid var(--nph-ui-btn-border);'
      /* Button-style hard bottom drop shadow + slight corner rounding (was a soft 0 4px 16px + radius-md). */
      + '  border-radius: var(--nph-ui-radius-sm);'
      + '  box-shadow: 0 var(--nph-ui-btn-shadow-y, 2px) 0 var(--nph-ui-btn-shadow-color);'
      + '  padding: 0;' /* outer padding lives on the .nph-toast-row */
      + '  max-width: 380px; min-width: 240px;'
      + '  font-size: var(--nph-ui-fs-md); color: var(--nph-ui-text); line-height: 1.4;'
      + '  opacity: 0; transform: translateX(20px);'
      + '  transition: opacity .25s, transform .25s;'
      + '  cursor: pointer;'
      + '}'
      + '.nph-toast.visible { opacity: 1; transform: translateX(0); }'
      + '.nph-toast.hiding { opacity: 0; transform: translateX(20px); }'
      // Layout: image on the left, then a column (title + body) to its right.
      // Title is a cafeteria-style heading LINE (display font / 600 / text-hover),
      // no longer a full-width strip.
      + '.nph-toast-row { display: flex; align-items: center; gap: var(--nph-ui-section-pad-x); padding: var(--nph-ui-section-pad-y) var(--nph-ui-section-pad-x) var(--nph-ui-section-pad-y) var(--nph-ui-section-pad-y); }'
      // Image cell — up to 50×50. The image is CONTAINED within it (large images
      // scale down, small images keep their natural size — no upscaling, no
      // stretching) and centred in the cell.
      + '.nph-toast-img-cell {'
      + '  position: relative;'
      + '  flex: 0 0 auto; width: 50px; height: 50px;'
      + '  display: flex; align-items: center; justify-content: center;'
      + '  overflow: hidden; border-radius: var(--nph-ui-radius-sm);'
      + '  background: var(--nph-ui-bg-hover);'
      + '}'
      // min-width/height:0 overrides the flex-item automatic minimum (min-content
      // = the image\'s intrinsic size), which would otherwise win over max-width
      // and let a large item image overflow the 50px cell (rendering clipped AND
      // reading its intrinsic width to size-based scanners). With it, the image
      // truly fits 50×50.
      + '.nph-toast-img { max-width: 100%; max-height: 100%; min-width: 0; min-height: 0; width: auto; height: auto; object-fit: contain; display: block; }'
      // Bottom-edge progress fill bar overlaid on the image cell (live ops).
      + '.nph-toast-prog {'
      + '  position: absolute; left: 0; right: 0; bottom: 0; height: 4px;'
      + '  background: rgba(0,0,0,0.28); z-index: 3;'
      + '}'
      + '.nph-toast-prog-bar {'
      + '  height: 100%; width: 0; background: var(--nph-ui-window-border);'
      + '  transition: width .25s ease;'
      + '}'
      + '.nph-toast-state-success .nph-toast-prog-bar { background: var(--nph-ui-color-success); }'
      + '.nph-toast-state-error   .nph-toast-prog-bar { background: var(--nph-ui-color-error); }'
      // State badge CENTERED over the image (spinner while running, ✓/✗ on
      // finish). Centred via calc offsets rather than a translate transform so
      // the running spinner's rotate animation doesn't fight the centering.
      // Fixed 20×20 across all states so the centre math holds for the spinner.
      + '.nph-toast-badge {'
      + '  position: absolute; top: calc(50% - 10px); left: calc(50% - 10px); z-index: 4;'
      + '  width: 20px; height: 20px; border-radius: 50%; box-sizing: border-box;'
      + '  display: flex; align-items: center; justify-content: center;'
      + '  font-size: 13px; line-height: 1;'
      + '  background: var(--nph-ui-bg); box-shadow: 0 0 0 1px var(--nph-ui-border);'
      + '}'
      + '.nph-toast-badge-success { color: var(--nph-ui-color-success); }'
      + '.nph-toast-badge-error   { color: var(--nph-ui-color-error); }'
      + '.nph-toast-badge-queued  { color: var(--nph-ui-text-muted); }'
      + '.nph-toast-badge-running {'
      + '  background: transparent; box-shadow: none;'
      + '  border: 2px solid var(--nph-ui-border); border-top-color: var(--nph-ui-text);'
      + '  animation: nph-toast-spin 0.8s linear infinite;'
      + '}'
      + '@keyframes nph-toast-spin { to { transform: rotate(360deg); } }'
      // Cancel ✕ for cancellable live ops — top-right of the card.
      + '.nph-toast-cancel {'
      + '  flex: 0 0 auto; align-self: flex-start;'
      + '  background: none; border: none; padding: 0 2px; margin: -2px -4px 0 0;'
      + '  color: var(--nph-ui-text-muted); cursor: pointer;'
      + '  font-size: var(--nph-ui-fs-lg); line-height: 1;'
      + '}'
      + '.nph-toast-cancel:hover { color: var(--nph-ui-text); }'
      + '.nph-toast-title-text, .nph-toast-body-text { display: inline; }'
      + '.nph-toast-main { flex: 1 1 auto; min-width: 0; }'
      + '.nph-toast-title {'
      + '  color: var(--nph-ui-text-hover); font-family: var(--nph-ui-font-display);'
      + '  font-weight: 600; font-size: var(--nph-ui-fs-2xl); letter-spacing: .02em;'
      + '  margin-bottom: 3px; line-height: 1.2;'
      + '}'
      + '.nph-toast-body { color: var(--nph-ui-text); word-wrap: break-word; }'
      + '.nph-toast-body .nph-toast-count {'
      + '  font-weight: 700; color: var(--nph-ui-color-success);'
      + '}'
      + '.nph-toast-body .nph-toast-section { display: inline; }'
      // (Intent left-accent bars + the legacy right-accent were removed — the
      // toast now uses one clean dark button-style border. The intent type still
      // drives the title/image content, just not a coloured edge.)
      // ── Live-toast stack — in-place updatable, persists until terminal ──
      + '#nph-live-toast-stack {'
      + '  position: fixed; bottom: 66px; right: 16px; z-index: 96500;'
      + '  display: flex; flex-direction: column-reverse; gap: 6px;'
      + '  pointer-events: none;'
      + '  max-height: calc(100vh - 140px);'
      + '  width: 320px;'
      + '  overflow-y: auto; overflow-x: hidden;'
      + '  scrollbar-width: thin;'
      + '}'
      + '.nph-live-toast {'
      + '  pointer-events: auto;'
      + '  text-align: left;' /* defensive reset — see .nph-toast note above */
      + '  background: var(--nph-ui-bg); border: 1px solid var(--nph-ui-border);'
      + '  border-left-width: 3px;' /* state accent bar lives on the left edge */
      + '  border-left-color: var(--nph-ui-border);'
      + '  border-radius: var(--nph-ui-radius-md); box-shadow: 0 4px 16px var(--nph-ui-shadow);'
      + '  padding: 8px 10px;'
      + '  font-size: var(--nph-ui-fs-md); color: var(--nph-ui-text); line-height: 1.4;'
      + '  opacity: 0; transform: translateX(20px);'
      + '  transition: opacity .25s, transform .25s, border-color .25s;'
      + '}'
      + '.nph-live-toast.visible { opacity: 1; transform: translateX(0); }'
      + '.nph-live-toast.hiding { opacity: 0; transform: translateX(20px); }'
      // Per-state left-accent — token-driven so the live stack speaks the same
      // visual language as the intent bars above. queued = muted, running =
      // brand/info accent, success/error = semantic tokens.
      + '.nph-live-state-queued  { border-left-color: var(--nph-ui-border); }'
      + '.nph-live-state-running { border-left-color: var(--nph-ui-window-border); }'
      + '.nph-live-state-success { border-left-color: var(--nph-ui-color-success); }'
      + '.nph-live-state-error   { border-left-color: var(--nph-ui-color-error); }'
      + '.nph-live-row { display: flex; align-items: flex-start; gap: 8px; }'
      + '.nph-live-icon-wrap {'
      + '  flex: 0 0 auto; width: 16px; height: 16px;'
      + '  display: flex; align-items: center; justify-content: center;'
      + '  margin-top: 1px;'
      + '}'
      + '.nph-live-icon { font-size: var(--nph-ui-fs-lg); line-height: 1; }'
      + '.nph-live-icon-success { color: var(--nph-ui-color-success); }'
      + '.nph-live-icon-error   { color: var(--nph-ui-color-error); }'
      + '.nph-live-icon-queued  { color: var(--nph-ui-text-muted); }'
      + '.nph-live-icon-running {'
      + '  width: 12px; height: 12px;'
      + '  border: 2px solid var(--nph-ui-border);'
      + '  border-top-color: var(--nph-ui-text);'
      + '  border-radius: 50%;'
      + '  animation: nph-live-spin 0.8s linear infinite;'
      + '}'
      + '@keyframes nph-live-spin { to { transform: rotate(360deg); } }'
      + '.nph-live-body { flex: 1 1 auto; min-width: 0; }'
      + '.nph-live-title {'
      + '  font-weight: 700; color: var(--nph-ui-text);'
      + '  font-size: var(--nph-ui-fs-md); line-height: 1.3;'
      + '  word-wrap: break-word;'
      + '}'
      + '.nph-live-msg {'
      + '  color: var(--nph-ui-text); word-wrap: break-word;'
      + '  margin-top: 2px; line-height: 1.35;'
      + '}'
      + '.nph-live-meta {'
      + '  display: flex; gap: 8px; margin-top: 2px;'
      + '  font-size: var(--nph-ui-fs-xs); color: var(--nph-ui-text-muted);'
      + '}'
      + '.nph-live-progress-label { font-variant-numeric: tabular-nums; }'
      + '.nph-live-progress {'
      + '  margin-top: 5px; height: 3px;'
      + '  background: var(--nph-ui-border);'
      + '  border-radius: 2px; overflow: hidden;'
      + '}'
      + '.nph-live-progress-bar {'
      + '  height: 100%; background: var(--nph-ui-text);'
      + '  transition: width .25s ease;'
      + '}'
      + '.nph-live-cancel {'
      + '  flex: 0 0 auto;'
      + '  background: none; border: none; padding: 0 2px;'
      + '  color: var(--nph-ui-text-muted); cursor: pointer;'
      + '  font-size: var(--nph-ui-fs-lg); line-height: 1;'
      + '}'
      + '.nph-live-cancel:hover { color: var(--nph-ui-text); }';

    if (NPH.ui && NPH.ui.injectCSS) NPH.ui.injectCSS('nph-ui-notifications-styles', TOAST_CSS);

  // ── Live Toast Stack ──
  // Renders an in-place, interactive toast for each live notification entry
  // (NPH.notify with opts.state set). Maintains a 1:1 DOM mirror against
  // `_liveEntries` in nph-notifications by listening for create/update/
  // dismiss event meta on NPH.onNotify. Stack is scrollable past a few
  // entries so long queues stay usable.

  TB._liveStackEl = null;
  TB._liveRows = {}; // id → DOM row

  // ── Unified toast card builder ───────────────────────────────────────────
  // ONE renderer for every toast. An "event" toast is just an entry with
  // autoDismissMs + no state; a "live" op carries state/progress/cancellable.
  var NOTIF_PLACEHOLDER_IMG = NPH._notifPlaceholderImg
    || 'https://images.neopets.com/ncmall/2012/history_capsule_adv/icons/capsule_available.png';

  function _toastAttr(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function _toastPct(progress) {
    if (progress == null) return null;
    if (typeof progress === 'number') return Math.max(0, Math.min(1, progress)) * 100;
    if (progress && typeof progress.done === 'number' && typeof progress.total === 'number' && progress.total > 0) {
      return (progress.done / progress.total) * 100;
    }
    return null;
  }
  function _toastBadgeGlyph(state) {
    if (state === 'success') return '✓';
    if (state === 'error') return '✗';
    if (state === 'queued') return '⋯';
    return ''; // running → CSS spinner, no glyph
  }

  // Image cell: one contained 50×50 image, plus an optional bottom progress
  // fill bar and a centered state badge for live ops. Live ops swap the image
  // per status update (handle.update({ image })) rather than overlaying several.
  TB._toastImageCellHTML = function (entry) {
    var src = entry.image || entry.icon || NOTIF_PLACEHOLDER_IMG;
    var inner = '<img class="nph-toast-img" src="' + _toastAttr(src) + '" alt="">';
    if (entry.state && entry.state !== 'info') {
      inner += '<span class="nph-toast-badge nph-toast-badge-' + entry.state + '">' + _toastBadgeGlyph(entry.state) + '</span>';
    }
    var pct = _toastPct(entry.progress);
    if (pct != null) {
      inner += '<span class="nph-toast-prog"><span class="nph-toast-prog-bar" style="width:' + pct.toFixed(1) + '%"></span></span>';
    }
    return '<span class="nph-toast-img-cell">' + inner + '</span>';
  };

  // Build a .nph-toast card element from an entry (live OR event).
  TB._buildToastCard = function (entry) {
    var card = document.createElement('div');
    card.className = 'nph-toast' + (entry.state ? ' nph-toast-state-' + entry.state : '');
    if (entry.id != null) card.setAttribute('data-toast-id', entry.id);

    // Title: explicit title → group → source; else promote the message.
    var title = entry.title || entry.group || entry.source || '';
    var body = title ? (entry.message || '') : '';
    if (!title) title = entry.message || '';

    // Cancellable live ops get a Cancel ✕ (wired to the handle). Event toasts
    // (no live `state` — tracked/ready/reminder, grouped summaries) get a plain
    // Dismiss ✕ so they can always be closed by hand. This matters most for
    // persistent event toasts (ephemeralDuration: 0 → no auto-dismiss timer),
    // which otherwise had no way to be removed. Non-cancellable LIVE rows keep
    // no button — they self-manage via linger/terminal, and a manual DOM
    // dismiss would orphan their _liveRows entry.
    var cancelBtn = entry.cancellable
      ? '<button class="nph-toast-cancel" data-live-cancel="' + _toastAttr(entry.id) + '" title="Cancel">✕</button>'
      : (!entry.state ? '<button class="nph-toast-cancel" data-toast-dismiss="1" title="Dismiss" aria-label="Dismiss">✕</button>' : '');

    var rowInner = TB._toastImageCellHTML(entry)
      + '<div class="nph-toast-main">'
      +   '<div class="nph-toast-title"><span class="nph-toast-title-text">' + _toastAttr(title) + '</span></div>'
      +   '<div class="nph-toast-body"><span class="nph-toast-body-text">' + _toastAttr(body) + '</span></div>'
      + '</div>'
      + cancelBtn;

    if (entry.url) {
      card.innerHTML = '<a href="' + _toastAttr(entry.url) + '" style="color:inherit;text-decoration:none;display:block">'
        + '<div class="nph-toast-row">' + rowInner + '</div></a>';
    } else {
      card.innerHTML = '<div class="nph-toast-row">' + rowInner + '</div>';
    }
    return card;
  };

  // Ensure the single shared stack exists (also created lazily by TB.showToast).
  TB._ensureToastStack = function () {
    var stack = document.getElementById('nph-toast-container');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'nph-toast-container';
      document.body.appendChild(stack);
    }
    TB._liveStackEl = stack;
    return stack;
  };

  TB._dismissCard = function (card) {
    if (!card || !card.parentNode) return;
    card.classList.remove('visible');
    card.classList.add('hiding');
    setTimeout(function () { if (card.parentNode) card.remove(); }, 300);
  };

  // Event toast: a one-shot card with auto-dismiss. Returns the element so a
  // caller (e.g. the grouped flush) can bind extra handlers like "See all".
  TB.showEntryToast = function (entry) {
    var stack = TB._ensureToastStack();
    var card = TB._buildToastCard(entry);
    stack.appendChild(card);
    requestAnimationFrame(function () { requestAnimationFrame(function () { card.classList.add('visible'); }); });
    var dur = entry.autoDismissMs;
    if (dur && dur > 0) setTimeout(function () { TB._dismissCard(card); }, dur);
    return card;
  };

  TB.createLiveToastStack = function () {
    var stack = TB._ensureToastStack();

    // Hydrate any live entries that already exist (lib loaded before stack).
    if (typeof NPH.getLiveEntries === 'function') {
      var existing = NPH.getLiveEntries();
      for (var i = 0; i < existing.length; i++) TB._renderLiveRow(existing[i]);
    }

    // Live create/update/dismiss arrive via NPH.onNotify with eventMeta; event
    // toasts render through TB.showEntryToast (debounced/grouped by the lib).
    NPH.onNotify(function (entry, eventMeta) {
      if (!entry || !entry.state) return; // event toasts go via showEntryToast
      var kind = eventMeta && eventMeta.kind;
      if (kind === 'create') TB._renderLiveRow(entry);
      else if (kind === 'update') TB._updateLiveRow(entry, eventMeta);
      else if (kind === 'dismiss') TB._removeLiveRow(entry);
    });

    // Delegated cancel clicks (any cancellable card in the shared stack).
    stack.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-live-cancel]');
      if (!btn) return;
      e.stopPropagation();
      var id = btn.getAttribute('data-live-cancel');
      var h = NPH.getLiveHandle && NPH.getLiveHandle(id);
      if (h) h.cancel('user');
    });

    // Delegated dismiss clicks (the plain ✕ on non-cancellable toasts). Just
    // removes the card from the DOM. preventDefault guards the case where the
    // card is wrapped in a URL <a> — clicking ✕ must not navigate.
    stack.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-toast-dismiss]');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      var card = btn.closest('.nph-toast');
      if (card) TB._dismissCard(card);
    });
  };

  TB._stateIconHTML = function (state) {
    if (state === 'running') return '<span class="nph-live-icon nph-live-icon-running" aria-label="running"></span>';
    if (state === 'success') return '<span class="nph-live-icon nph-live-icon-success" aria-label="success">✓</span>';
    if (state === 'error')   return '<span class="nph-live-icon nph-live-icon-error" aria-label="error">✗</span>';
    if (state === 'queued')  return '<span class="nph-live-icon nph-live-icon-queued" aria-label="queued">⋯</span>';
    return '<span class="nph-live-icon" aria-hidden="true"></span>';
  };

  TB._progressHTML = function (progress) {
    if (progress == null) return '';
    var pct;
    if (typeof progress === 'number') {
      pct = Math.max(0, Math.min(1, progress)) * 100;
    } else if (progress && typeof progress.done === 'number' && typeof progress.total === 'number' && progress.total > 0) {
      pct = (progress.done / progress.total) * 100;
    } else {
      return '';
    }
    return '<div class="nph-live-progress"><div class="nph-live-progress-bar" style="width:' + pct.toFixed(1) + '%"></div></div>';
  };

  TB._progressLabel = function (progress) {
    if (progress == null) return '';
    if (typeof progress === 'number') return Math.round(progress * 100) + '%';
    if (progress && typeof progress.done === 'number' && typeof progress.total === 'number') {
      return progress.done + '/' + progress.total;
    }
    return '';
  };

  TB._renderLiveRow = function (entry) {
    if (!TB._liveStackEl) return;
    if (TB._liveRows[entry.id]) {
      TB._updateLiveRow(entry, { changedFields: ['state', 'message', 'progress'] });
      return;
    }
    var card = TB._buildToastCard(entry);
    TB._liveStackEl.appendChild(card);
    TB._liveRows[entry.id] = card;
    requestAnimationFrame(function () { requestAnimationFrame(function () { card.classList.add('visible'); }); });
  };

  TB._updateLiveRow = function (entry, eventMeta) {
    var card = TB._liveRows[entry.id];
    if (!card) { TB._renderLiveRow(entry); return; }
    var changed = (eventMeta && eventMeta.changedFields) || ['state', 'message', 'progress'];

    // Re-render the image cell in place (badge + progress live there).
    function rerenderCell() {
      var cell = card.querySelector('.nph-toast-img-cell');
      if (!cell) return;
      var tmp = document.createElement('div');
      tmp.innerHTML = TB._toastImageCellHTML(entry);
      if (tmp.firstChild) cell.parentNode.replaceChild(tmp.firstChild, cell);
    }

    if (changed.indexOf('state') >= 0) {
      card.className = card.className.replace(/\bnph-toast-state-\S+/g, '').trim() + ' nph-toast-state-' + (entry.state || 'info');
      rerenderCell();
      // Can't cancel a finished op.
      if (entry.state === 'success' || entry.state === 'error') {
        var oldBtn = card.querySelector('[data-live-cancel]');
        if (oldBtn) oldBtn.remove();
      }
    } else if (changed.indexOf('progress') >= 0) {
      // Mutate the bar width in place so the CSS transition animates between
      // updates; only re-render the cell if the bar doesn't exist yet.
      var pct = _toastPct(entry.progress);
      var bar = card.querySelector('.nph-toast-prog-bar');
      if (pct != null) {
        if (bar) bar.style.width = pct.toFixed(1) + '%';
        else rerenderCell();
      } else {
        var prog = card.querySelector('.nph-toast-prog');
        if (prog) prog.remove();
      }
    }

    // Image swap (a batch advancing to the next item): mutate the <img> src in
    // place so the progress bar's smooth width transition isn't reset by a full
    // cell re-render.
    if (changed.indexOf('image') >= 0) {
      var imgEl = card.querySelector('.nph-toast-img-cell .nph-toast-img');
      if (imgEl) imgEl.src = entry.image || entry.icon || NOTIF_PLACEHOLDER_IMG;
      else rerenderCell();
    }

    if (changed.indexOf('message') >= 0) {
      var hasTitleSource = !!(entry.title || entry.group || entry.source);
      var bodyText = card.querySelector('.nph-toast-body-text');
      var titleText = card.querySelector('.nph-toast-title-text');
      if (hasTitleSource && bodyText) bodyText.textContent = entry.message;
      else if (titleText) titleText.textContent = entry.message;
    }

    if (changed.indexOf('cancellable') >= 0) {
      var existingBtn = card.querySelector('[data-live-cancel]');
      if (entry.cancellable && !existingBtn) {
        var rowEl = card.querySelector('.nph-toast-row');
        if (rowEl) rowEl.insertAdjacentHTML('beforeend',
          '<button class="nph-toast-cancel" data-live-cancel="' + _toastAttr(entry.id) + '" title="Cancel">✕</button>');
      } else if (!entry.cancellable && existingBtn) {
        existingBtn.remove();
      }
    }
  };

  TB._removeLiveRow = function (entry) {
    var card = TB._liveRows[entry.id];
    if (!card) return;
    delete TB._liveRows[entry.id];
    TB._dismissCard(card);
  };


  } // end initNotificationsPanel

})();
