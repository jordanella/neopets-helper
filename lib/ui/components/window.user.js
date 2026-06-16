// ==UserScript==
// @name         Neopets Helper — Window Factory
// @namespace    neopets-helper
// @version      1.0.0
// @description  Floating + helper window factory (NPH.ui.window). Backs Settings, Explore, SSW, and module helper panels. Drag, resize, minimize, persist position.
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

  initWindow(window.NPH);

  function initWindow(NPH) {

    if (!NPH || !NPH.themeBase) {
      console.warn('[NPH UI] themeBase not loaded — bailing');
      return;
    }

    var TB = NPH.themeBase;

    // ─── Window CSS ────────────────────────────────────────────────────────
    // All styling for the .nph-ui-window* atoms — main chrome, header, body,
    // resize handle, plus the in-window scope overrides for nested atoms
    // (.nph-ui-collapse, native checkboxes). Co-located with the factory so
    // a single file owns "everything about NPH.ui.window".
    var WINDOW_CSS = ''
      + '.nph-ui-window {'
      + '  background: var(--nph-ui-bg);'
      + '  color: var(--nph-ui-text);'
      + '  border: 3px solid var(--nph-ui-window-border);'
      + '  border-radius: var(--nph-ui-radius);'
      + '  box-shadow: 0 8px 32px var(--nph-ui-shadow);'
      + '  font-family: var(--nph-ui-font-body);'
      + '  display: flex; flex-direction: column;'
      + '  overflow: hidden;'
      // Reset text-align — neopets old-layout pages set text-align:center on
      // body/td and it cascades into floating windows.
      + '  text-align: left;'
      + '}'
      // Position modes — driven by .is-* state classes set by the factory.
      + '.nph-ui-window.is-floating {'
      + '  position: fixed; z-index: 90000;'
      + '  min-width: 200px; min-height: 80px;'
      + '}'
      + '.nph-ui-window.is-inline { margin: 8px 0; }'
      // When minimized, the body collapses; the header alone remains visible.
      + '.nph-ui-window.is-minimized > .nph-ui-window-body,'
      + '.nph-ui-window.is-minimized > .nph-ui-window-resize { display: none; }'
      + '.nph-ui-window.is-minimized { min-height: 0; height: auto !important; }'

      + '.nph-ui-window-header {'
      + '  display: flex; align-items: center; justify-content: space-between; gap: 8px;'
      + '  padding: 8px 12px;'
      + '  background-color: var(--nph-ui-window-header-bg);'
      // Pattern layer on top, gradient/image layer below. Layer 2 fills the box
      // so a Neopets nav gradient picked up by auto-detect spans the full header.
      + '  background-image: var(--nph-ui-window-header-pattern), var(--nph-ui-window-header-bg-image);'
      + '  background-position: 0 center, 0 0;'
      + '  background-size: auto 58px, cover;'
      + '  background-repeat: repeat, no-repeat;'
      + '  border-bottom: 3px solid var(--nph-ui-window-border);'
      + '  user-select: none;'
      + '}'
      + '.nph-ui-window-header.is-draggable { cursor: grab; }'
      + '.nph-ui-window-header.is-draggable:active { cursor: grabbing; }'

      + '.nph-ui-window-title {'
      + '  flex: 1;'
      + '  font-family: var(--nph-ui-font-display);'
      + '  font-weight: 500; font-size: var(--nph-ui-fs-4xl); color: var(--nph-ui-window-header-fg);'
      + '  letter-spacing: 0.3px;'
      + '  text-align: left;'
      + '  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;'
      + '}'

      + '.nph-ui-window-controls { display: flex; gap: 4px; flex-shrink: 0; }'
      + '.nph-ui-window-btn {'
      + '  background: none; border: 0; box-shadow: none;'
      + '  cursor: pointer;'
      // Match window title / primary button text so the controls stay legible
      // against whatever header background the theme picks up.
      + '  color: var(--nph-ui-window-header-fg); font-size: var(--nph-ui-fs-3xl); line-height: 1;'
      + '  padding: 2px 6px; border-radius: var(--nph-ui-radius-sm);'
      + '  transition: filter .12s;'
      + '}'
      + '.nph-ui-window-btn:hover { filter: brightness(1.2); }'

      + '.nph-ui-window-body {'
      + '  flex: 1; overflow: auto;'
      + '  position: relative;'
      + '}'
      + '.nph-ui-window-body.is-flush {'
      + '  padding: 0; overflow: hidden;'
      + '  display: flex; flex-direction: column;'
      + '}'
      + '.nph-ui-window-body iframe { width: 100%; height: 100%; border: 0; display: block; }'

      + '.nph-ui-window-resize {'
      + '  position: absolute; bottom: 0; right: 0;'
      + '  width: 14px; height: 14px; cursor: nwse-resize;'
      + '}'
      + '.nph-ui-window-resize::after {'
      + '  content: ""; position: absolute; bottom: 3px; right: 3px;'
      + '  width: 8px; height: 8px;'
      + '  border-right: 2px solid var(--nph-ui-text-dim);'
      + '  border-bottom: 2px solid var(--nph-ui-text-dim);'
      + '}'

      // ── In-window scope overrides ──
      // Native checkbox — match the .nph-modal one that used to live in the
      // framework, since windows are now the only consumer.
      + '.nph-ui-window input[type="checkbox"] {'
      + '  accent-color: var(--nph-ui-checkbox); cursor: pointer;'
      + '  width: 14px; height: 14px; flex-shrink: 0;'
      + '}'
      // Collapse atoms inside a window get a flat, separator-only look —
      // drops the palette's bordered-box default in favor of float-window's
      // 20px gutter grid.
      + '.nph-ui-window .nph-ui-collapse {'
      + '  border: 0; border-radius: 0; background: transparent; overflow: visible;'
      + '}'
      + '.nph-ui-window .nph-ui-collapse-header {'
      + '  padding: 8px 20px 8px 12px;'
      + '  background: transparent;'
      + '  font-size: var(--nph-ui-fs-md); font-weight: 600; color: var(--nph-ui-text);'
      + '  gap: 4px;'
      + '}'
      + '.nph-ui-window .nph-ui-collapse-header:hover { background: var(--nph-ui-bg-hover); }'
      + '.nph-ui-window .nph-ui-collapse-chevron {'
      + '  font-size: var(--nph-ui-fs-sm); width: 12px; flex-shrink: 0;'
      + '}'
      + '.nph-ui-window .nph-ui-collapse-title { min-width: 0; }'
      + '.nph-ui-window .nph-ui-collapse-meta { flex-shrink: 0; }'
      // Strip the palette base's 8px 10px collapse-body padding inside
      // floating windows. The :not(.nph-ui-pad) escape hatch keeps the
      // window-scope rule from beating the .nph-ui-pad utility on
      // specificity — bodies that opt in via bodyClass:'nph-ui-pad' get the
      // canonical inset; everything else stays flush so rows can drop in.
      + '.nph-ui-window .nph-ui-collapse-body:not(.nph-ui-pad) { padding: 0; }'
      // Section variant — sticky Cafeteria header for grouped section lists.
      // Modifier class applied via collapseHTML({ headClass: 'nph-collapse-section' }).
      + '.nph-ui-window .nph-ui-collapse-header.nph-collapse-section {'
      + '  position: sticky; top: 0; z-index: 1;'
      // Top + bottom dividers so each section header reads as a bounded bar,
      // whether the section is open or closed (universal — survives any
      // group-wrapper nesting since the borders live on the header itself).
      + '  background: var(--nph-ui-bg-hover);'
      + '  border-top: 1px solid var(--nph-ui-separator);'
      + '  border-bottom: 1px solid var(--nph-ui-separator);'
      + '}'
      + '.nph-ui-window .nph-ui-collapse-header.nph-collapse-section .nph-ui-collapse-title {'
      + '  color: var(--nph-ui-text-hover);'
      + '}'
      + '.nph-ui-window .nph-ui-collapse-header.nph-collapse-section:hover .nph-ui-collapse-title {'
      + '  color: var(--nph-ui-text);'
      + '}';

    if (NPH.ui && NPH.ui.injectCSS) NPH.ui.injectCSS('nph-ui-window-styles', WINDOW_CSS);

  // ─── Window Factory ────────────────────────────────────────────────────
  // Single factory backing both "system floating windows" (Settings, Explore,
  // SSW) and helper panels (Time Tunnel, Mystery Pic, etc.). Modules opt into
  // exactly the features they need:
  //   - draggable / resizable / minimizable / closable
  //   - persistPosition (localStorage by id)
  //   - position: 'top-right'|'top-left'|'bottom-right'|'bottom-left'|'center'|
  //               'inline' | { x, y }     (undefined → centered for floating)
  //   - compact (smaller padding + font for dense helper UIs)
  //   - flushBody (drop body padding — useful for iframes / canvases)
  //   - body: string | Element (initial content)
  //   - title, width, height, minWidth, minHeight
  //   - onClose, onMinimize callbacks
  //
  // DOM emitted: .nph-ui-window > [.nph-ui-window-header > .nph-ui-window-title +
  //   .nph-ui-window-controls > .nph-ui-window-btn*] + .nph-ui-window-body
  //   [+ .nph-ui-window-resize]
  // State: .is-floating / .is-inline / .is-minimized; .nph-ui-window-header.is-draggable
  //
  // Returns a handle: { el, bodyEl, titleEl, setTitle, setContent, setURL,
  //   close, minimize, expand, isMinimized, bringToFront }.
  //
  // Old createFloatingWindow / createPanel / createHelperPanel are shims below.

  var WINDOW_POS_KEY = 'nph:float-window-pos';
  // Floating-window stack counter. The CSS rule sets the baseline at 90000;
  // this counter starts just above so the most recently focused window comes
  // forward without ever crossing the modal overlay (95000), search overlay
  // (95000), context menu (96000), toast (96500), or bar (100000). With
  // reasonable usage (tens of windows in a session) we never approach 95000.
  var windowZIndex = 90001;
  var WINDOW_STACK_OFFSET = 30; // px offset for stacking new windows
  var _windowAutoIdCounter = 0;

  function loadWindowPositions() {
    try { return JSON.parse(localStorage.getItem(WINDOW_POS_KEY)) || {}; } catch { return {}; }
  }
  function saveWindowPos(id, rect) {
    var all = loadWindowPositions();
    all[id] = rect;
    try { localStorage.setItem(WINDOW_POS_KEY, JSON.stringify(all)); } catch {}
  }

  // Global poll: bring the window containing the focused iframe to front.
  // blur/focus events only fire once per iframe focus change, so we poll.
  setInterval(function () {
    var active = document.activeElement;
    if (active && active.tagName === 'IFRAME') {
      var win = active.closest('.nph-ui-window');
      if (win && Number(win.style.zIndex) < windowZIndex) {
        windowZIndex++;
        win.style.zIndex = windowZIndex;
      }
    }
  }, 200);

  function _parsePx(v) {
    if (typeof v === 'number') return v;
    if (typeof v === 'string') {
      var n = parseFloat(v);
      return isNaN(n) ? null : n;
    }
    return null;
  }

  NPH.ui.window = function (opts) {
    opts = opts || {};

    var id = opts.id || ('nph-ui-window-auto-' + (++_windowAutoIdCounter));
    var position = opts.position;
    var isInline = position === 'inline';
    var isFloating = !isInline;

    var enableDrag      = isFloating && opts.draggable !== false;
    var enableResize    = !!opts.resizable;
    var enableMinimize  = !!opts.minimizable;
    var enableClose     = opts.closable !== false;
    var enablePersist   = isFloating && opts.persistPosition !== false && !!opts.id;

    // ── Build DOM ──
    var win = document.createElement('div');
    win.className = 'nph-ui-window ' + (isInline ? 'is-inline' : 'is-floating');
    if (opts.id) win.id = id;

    // ── Resolve position (floating only) ──
    if (isFloating) {
      var defaultW = _parsePx(opts.width) || 500;
      var defaultH = _parsePx(opts.height) || 400;

      var persisted = enablePersist ? loadWindowPositions()[id] : null;
      var initial = null;

      if (persisted) {
        initial = { left: persisted.x, top: persisted.y, w: persisted.w, h: persisted.h };
      } else if (typeof position === 'object' && position && ('x' in position || 'y' in position)) {
        initial = { left: position.x, top: position.y, w: defaultW, h: defaultH };
      } else if (typeof position === 'string') {
        var presetW = _parsePx(opts.width); // honor explicit width without forcing default
        var w = presetW || defaultW, h = _parsePx(opts.height) || defaultH;
        var presets = {
          'top-right':    { right: 10, top: 10, w: w, h: h },
          'top-left':     { left: 10, top: 10, w: w, h: h },
          'bottom-right': { right: 10, bottom: 10, w: w, h: h },
          'bottom-left':  { left: 10, bottom: 10, w: w, h: h },
          'center':       null,
        };
        initial = presets[position];
      }
      if (!initial) {
        // Center
        initial = {
          left: Math.round((window.innerWidth - defaultW) / 2),
          top:  Math.round((window.innerHeight - defaultH) / 2),
          w: defaultW, h: defaultH,
        };
      }

      // Always clamp so the titlebar stays grabbable — persisted positions
      // included, since a shrunk viewport or off-screen drag can leave a
      // saved window invisible with no way to recover from the UI.
      if ('left' in initial) initial.left = Math.max(0, Math.min(initial.left, window.innerWidth - 100));
      if ('top' in initial)  initial.top  = Math.max(0, Math.min(initial.top,  window.innerHeight - 50));

      // Stacking offset only for non-persisted positions — persisted ones
      // reflect a deliberate user placement and shouldn't drift on open.
      if (!persisted) {
        var existing = document.querySelectorAll('.nph-ui-window.is-floating');
        for (var ei = 0; ei < existing.length; ei++) {
          var er = existing[ei].getBoundingClientRect();
          if ('left' in initial && 'top' in initial
              && Math.abs(er.left - initial.left) < WINDOW_STACK_OFFSET
              && Math.abs(er.top - initial.top) < WINDOW_STACK_OFFSET) {
            initial.left += WINDOW_STACK_OFFSET;
            initial.top += WINDOW_STACK_OFFSET;
          }
        }
      }

      if ('left' in initial)   win.style.left   = initial.left + 'px';
      if ('right' in initial)  win.style.right  = initial.right + 'px';
      if ('top' in initial)    win.style.top    = initial.top + 'px';
      if ('bottom' in initial) win.style.bottom = initial.bottom + 'px';
      if (initial.w) win.style.width  = initial.w + 'px';
      if (initial.h) win.style.height = initial.h + 'px';

      windowZIndex++;
      win.style.zIndex = windowZIndex;
    } else {
      // Inline: honor width/height; otherwise let content size
      if (opts.width)  win.style.width  = typeof opts.width === 'number' ? opts.width + 'px' : opts.width;
      if (opts.height) win.style.height = typeof opts.height === 'number' ? opts.height + 'px' : opts.height;
    }

    // ── Header ──
    var header = document.createElement('div');
    header.className = 'nph-ui-window-header' + (enableDrag ? ' is-draggable' : '');

    var titleEl = document.createElement('span');
    titleEl.className = 'nph-ui-window-title';
    titleEl.textContent = opts.title || '';
    header.appendChild(titleEl);

    var controls = document.createElement('span');
    controls.className = 'nph-ui-window-controls';

    var iframe = null;

    function makeBtn(text, titleAttr, onClick) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'nph-ui-window-btn';
      b.textContent = text;
      b.title = titleAttr;
      b.addEventListener('mousedown', function (e) { e.stopPropagation(); });
      b.addEventListener('click', onClick);
      return b;
    }

    // Iframe-only nav (hidden until setURL)
    var backBtn = makeBtn('←', 'Back', function () {
      if (!iframe) return;
      try { iframe.contentWindow.history.back(); } catch { /* cross-origin */ }
    });
    backBtn.style.display = 'none';
    controls.appendChild(backBtn);

    var externalBtn = makeBtn('↗', 'Open in new tab', function () {
      if (!iframe) return;
      var url = iframe.src;
      try { url = iframe.contentWindow.location.href || url; } catch { /* cross-origin */ }
      if (url) window.open(url, '_blank');
    });
    externalBtn.style.display = 'none';
    controls.appendChild(externalBtn);

    var minimized = false;
    var savedHeight = null;
    var minBtn = null;

    function minimize() {
      if (minimized) return;
      minimized = true;
      win.classList.add('is-minimized');
      savedHeight = win.style.height;
      win.style.height = 'auto';
      if (minBtn) { minBtn.textContent = '+'; minBtn.title = 'Restore'; }
      if (opts.onMinimize) opts.onMinimize(true);
    }
    function expand() {
      if (!minimized) return;
      minimized = false;
      win.classList.remove('is-minimized');
      win.style.height = savedHeight || '';
      if (minBtn) { minBtn.textContent = '–'; minBtn.title = 'Minimize'; }
      if (opts.onMinimize) opts.onMinimize(false);
    }

    if (enableMinimize) {
      minBtn = makeBtn('–', 'Minimize', function () {
        if (minimized) expand(); else minimize();
      });
      controls.appendChild(minBtn);
    }

    function close() {
      document.removeEventListener('keydown', onKey);
      win.remove();
      if (opts.onClose) opts.onClose();
    }

    if (enableClose) {
      var closeBtn = makeBtn('×', 'Close', close);
      controls.appendChild(closeBtn);
    }

    header.appendChild(controls);

    // ── Body ──
    var body = document.createElement('div');
    body.className = 'nph-ui-window-body' + (opts.flushBody ? ' is-flush' : '');
    if (opts.compact) {
      body.style.padding = '6px 10px';
      body.style.fontSize = '11px';
    }
    if (opts.body) {
      if (typeof opts.body === 'string') body.innerHTML = opts.body;
      else if (opts.body.nodeType) body.appendChild(opts.body);
    }

    // ── Resize handle (floating + resizable only) ──
    var resizeHandle = null;
    if (enableResize && isFloating) {
      resizeHandle = document.createElement('div');
      resizeHandle.className = 'nph-ui-window-resize';
    }

    win.appendChild(header);
    win.appendChild(body);
    if (resizeHandle) win.appendChild(resizeHandle);

    // ── Bring to front + restore on interaction ──
    function bringToFront() {
      if (!isFloating) return;
      windowZIndex++;
      win.style.zIndex = windowZIndex;
      if (minimized) expand();
    }
    if (isFloating) win.addEventListener('mousedown', bringToFront);

    // ── Persist position helper ──
    function persistPos() {
      if (!enablePersist) return;
      var r = win.getBoundingClientRect();
      saveWindowPos(id, {
        x: Math.round(r.left), y: Math.round(r.top),
        w: Math.round(r.width), h: Math.round(r.height),
      });
    }

    // ── Iframe drag-blocker (prevents iframes from swallowing drag/resize
    // mousemoves). Covers BOTH the managed `iframe` (setURL path) AND any iframe
    // injected via setContent/raw HTML (the bar & Explore "float window" path) —
    // either will capture the pointer the moment the cursor crosses into it
    // mid-drag, freezing the parent's mousemove/mouseup and blocking resize.
    function _blockerTargets() {
      var out = [];
      if (iframe) out.push(iframe);
      if (body) {
        var found = body.querySelectorAll('iframe');
        for (var i = 0; i < found.length; i++) {
          if (out.indexOf(found[i]) === -1) out.push(found[i]);
        }
      }
      return out;
    }
    function addDragBlocker() {
      var t = _blockerTargets();
      for (var i = 0; i < t.length; i++) t[i].style.pointerEvents = 'none';
    }
    function removeDragBlocker() {
      var t = _blockerTargets();
      for (var i = 0; i < t.length; i++) t[i].style.pointerEvents = '';
    }

    // ── Drag ──
    if (enableDrag) {
      var dragX, dragY, startLeft, startTop;
      header.addEventListener('mousedown', function (e) {
        if (e.target.closest('.nph-ui-window-btn')) return;
        e.preventDefault();
        dragX = e.clientX; dragY = e.clientY;
        var rect = win.getBoundingClientRect();
        startLeft = rect.left; startTop = rect.top;
        // Promote to left/top positioning so drag math is simple
        win.style.right = 'auto';
        win.style.bottom = 'auto';
        win.style.left = startLeft + 'px';
        win.style.top  = startTop + 'px';
        addDragBlocker();

        function onMove(ev) {
          win.style.left = (startLeft + ev.clientX - dragX) + 'px';
          win.style.top  = (startTop + ev.clientY - dragY) + 'px';
        }
        function onUp() {
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
          removeDragBlocker();
          persistPos();
        }
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
    }

    // ── Resize ──
    if (enableResize && resizeHandle) {
      var minW = opts.minWidth || 280;
      var minH = opts.minHeight || 200;
      var rsX, rsY, rsW, rsH;
      resizeHandle.addEventListener('mousedown', function (e) {
        e.preventDefault();
        e.stopPropagation();
        rsX = e.clientX; rsY = e.clientY;
        var rect = win.getBoundingClientRect();
        rsW = rect.width; rsH = rect.height;
        addDragBlocker();
        function onMove(ev) {
          var newW = Math.max(minW, rsW + ev.clientX - rsX);
          var newH = Math.max(minH, rsH + ev.clientY - rsY);
          win.style.width  = newW + 'px';
          win.style.height = newH + 'px';
        }
        function onUp() {
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
          removeDragBlocker();
          persistPos();
        }
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
    }

    // Escape to close (only if closable)
    function onKey(e) {
      if (e.key === 'Escape' && document.body.contains(win) && enableClose) close();
    }
    document.addEventListener('keydown', onKey);

    // Mount (inline windows let the caller handle insertion)
    if (isFloating) document.body.appendChild(win);

    // ── Public API ──
    return {
      el: win,
      bodyEl: body,
      titleEl: titleEl,
      setTitle: function (s) { titleEl.textContent = s; },
      setContent: function (content) {
        iframe = null;
        backBtn.style.display = 'none';
        externalBtn.style.display = 'none';
        // setURL adds is-flush transiently for iframe content; honor the
        // caller's original opts.flushBody preference on every render so
        // module-owned layouts (flex column + overflow:hidden) survive.
        if (opts.flushBody) body.classList.add('is-flush');
        else body.classList.remove('is-flush');
        body.innerHTML = '';
        if (typeof content === 'string') body.innerHTML = content;
        else if (content && content.nodeType) body.appendChild(content);
      },
      setURL: function (url, urlOpts) {
        body.innerHTML = '';
        body.classList.add('is-flush');
        iframe = document.createElement('iframe');
        // Caller can opt into a "passive" iframe — NPH userscripts that match
        // the embedded URL should bail rather than inject their usual UI/handlers.
        if (urlOpts && urlOpts.passive) iframe.dataset.nphPassive = '1';
        iframe.src = url;
        body.appendChild(iframe);
        backBtn.style.display = '';
        externalBtn.style.display = '';
      },
      close: close,
      minimize: minimize,
      expand: expand,
      isMinimized: function () { return minimized; },
      bringToFront: bringToFront,
    };
  };

  } // end initWindow

})();
