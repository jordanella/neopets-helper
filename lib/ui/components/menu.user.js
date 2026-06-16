// ==UserScript==
// @name         Neopets Helper — Menu (context / dropdown / dropup)
// @namespace    neopets-helper
// @version      1.0.0
// @description  Unified floating-menu factory (NPH.ui.menu). One component for context menus, dropdowns, dropups, and popovers — anchor or coordinate positioning, optional flush edge, item list or custom content, recursive submenus.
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

  initMenu(window.NPH);

  function initMenu(NPH) {

    if (!NPH || !NPH.ui) {
      console.warn('[NPH UI Menu] NPH.ui not loaded — bailing');
      return;
    }

    // ─── Menu CSS ────────────────────────────────────────────────────────────
    // Atoms + variants + submenu reveal. Co-located with the factory so a
    // single file owns "everything about NPH.ui.menu".
    //
    // Variants:
    //   .is-flush-bottom — flatten bottom corners (dropup flush against bar)
    //   .is-flush-top    — flatten top corners (dropdown flush against header)
    //   .is-flush-left   — flatten left edge (right-side flyout)
    //   .is-flush-right  — flatten right edge (left-side flyout)
    var MENU_CSS = ''
      + '.nph-ui-menu {'
      // position:fixed makes the menu viewport-anchored — no scroll drift.
      // z-index sits ABOVE the bottom bar (100000) so context menus opened from
      // a bar dropup row render on top of the bar/dropup instead of behind it.
      + '  position: fixed; z-index: 100100;'
      + '  min-width: 160px;'
      + '  background: var(--nph-ui-menu-bg);'
      + '  color: var(--nph-ui-menu-fg);'
      + '  border: 1px solid var(--nph-ui-menu-border);'
      + '  border-radius: var(--nph-ui-radius-md);'
      + '  padding: 4px 0;'
      + '  font-family: var(--nph-ui-font-body);'
      + '  font-size: var(--nph-ui-fs-md);'
      // Neopets old-layout pages set body { text-align: center } globally and
      // it cascades into floating menus (appended to document.body). Reset to
      // left so item labels, titles, and hints don't drift center.
      + '  text-align: left;'
      + '  transition: background .1s;'
      + '}'
      + '.nph-ui-menu.is-flush-bottom { border-bottom-left-radius: 0; border-bottom-right-radius: 0; }'
      + '.nph-ui-menu.is-flush-top    { border-top-left-radius: 0;    border-top-right-radius: 0; }'
      + '.nph-ui-menu.is-flush-left   { border-top-left-radius: 0;    border-bottom-left-radius: 0; }'
      + '.nph-ui-menu.is-flush-right  { border-top-right-radius: 0;   border-bottom-right-radius: 0; }'
      + '.nph-ui-menu-title {'
      + '  padding: 6px 14px 4px;'
      + '  font-size: var(--nph-ui-fs-sm); text-transform: uppercase; letter-spacing: .04em;'
      + '  color: var(--nph-ui-text-muted); font-weight: 600;'
      + '}'
      + '.nph-ui-menu-item {'
      + '  display: flex; align-items: center; gap: 8px;'
      + '  padding: var(--nph-ui-menu-item-pad-y) 14px;'
      + '  font-size: var(--nph-ui-fs-md); color: var(--nph-ui-menu-fg);'
      + '  cursor: pointer; user-select: none;'
      + '  transition: background .1s;'
      + '}'
      + '.nph-ui-menu-item:hover {'
      + '  background: var(--nph-ui-menu-hover); color: var(--nph-ui-text-hover);'
      + '}'
      + '.nph-ui-menu-item.is-disabled {'
      + '  opacity: .5; cursor: not-allowed; pointer-events: none;'
      + '}'
      + '.nph-ui-menu-item-icon {'
      + '  width: 14px; text-align: center; flex-shrink: 0;'
      + '  font-size: var(--nph-ui-fs-xs); line-height: 1;'
      + '}'
      + '.nph-ui-menu-item-label { flex: 1; min-width: 0; }'
      + '.nph-ui-menu-item-hint {'
      + '  font-size: var(--nph-ui-fs-xxs); color: var(--nph-ui-text-dim); margin-left: auto;'
      + '  flex-shrink: 0;'
      + '}'
      + '.nph-ui-menu-sep {'
      + '  height: 1px; margin: 4px 0;'
      + '  background: var(--nph-ui-separator);'
      + '}'
      + '.nph-ui-menu-submenu::after {'
      + '  content: "\\25B8"; margin-left: auto; opacity: .6;'
      + '}'
      // Submenu — nested .nph-ui-menu inside a .nph-ui-menu-submenu item.
      // Reveals on hover or when the trigger has .is-open.
      + '.nph-ui-menu-item.nph-ui-menu-submenu { position: relative; }'
      + '.nph-ui-menu-item.nph-ui-menu-submenu > .nph-ui-menu {'
      + '  display: none;'
      + '  position: absolute; left: 100%; top: -4px;'
      + '  margin-left: 0;'
      + '}'
      + '.nph-ui-menu-item.nph-ui-menu-submenu:hover > .nph-ui-menu,'
      + '.nph-ui-menu-item.nph-ui-menu-submenu.is-open > .nph-ui-menu {'
      + '  display: block;'
      + '}'
      + '.nph-ui-menu-item.nph-ui-menu-submenu > .nph-ui-menu.flip-left {'
      + '  left: auto; right: 100%;'
      + '}';

    if (NPH.ui.injectCSS) NPH.ui.injectCSS('nph-ui-menu-styles', MENU_CSS);

    // ─── Factory ────────────────────────────────────────────────────────────
    // NPH.ui.menu(opts) — unified floating menu (context, dropdown, dropup,
    // popover). Owns chrome + positioning + dismissal lifecycle; content can
    // be a declarative items array OR arbitrary HTML/Element for richer
    // panels (e.g. the bar dropup). Consumers manage interactive content
    // independently — the menu just exposes close() + onClose.
    //
    // Positioning (one of):
    //   anchor: Element + position: 'below' | 'above' | 'right' | 'left' | 'auto' (default 'auto')
    //   x, y:   number coordinates (right-click context menus)
    //
    // Edge treatment:
    //   flush: true — flatten the edge touching the anchor (dropup flush against bar)
    //
    // Content (one of, in order of precedence):
    //   items:   [{ label, onClick, icon?, hint?, disabled?, submenu?, className? } | '---']
    //   content: string|Element — custom panel body (consumer-owned)
    //   title:   string — optional heading rendered above items/content
    //
    // Behavior:
    //   dismissOn: ['outside-click', 'escape', 'scroll'] — default ['outside-click','escape']
    //   onClose:   fn called after dismissal
    //
    // Returns: { el, bodyEl, close, isOpen, setContent }
    NPH.ui.menu = function (opts) {
      opts = opts || {};
      var menu = document.createElement('div');
      menu.className = 'nph-ui-menu' + (opts.className ? ' ' + opts.className : '');

      if (opts.title) {
        var titleEl = document.createElement('div');
        titleEl.className = 'nph-ui-menu-title';
        titleEl.textContent = opts.title;
        menu.appendChild(titleEl);
      }

      var bodyEl;

      // Recursive item renderer — top-level list AND nested submenus. Submenu
      // items get a nested .nph-ui-menu inside a .nph-ui-menu-submenu trigger;
      // the CSS above reveals it on hover or .is-open. Items with submenus
      // don't auto-close the parent menu (only leaf items do).
      function renderItems(container, items) {
        items.forEach(function (item) {
          if (item === '---' || (item && item.separator)) {
            var sep = document.createElement('div');
            sep.className = 'nph-ui-menu-sep';
            container.appendChild(sep);
            return;
          }
          if (!item || !item.label) return;
          var hasSubmenu = item.submenu && item.submenu.length > 0;
          var entry = document.createElement('div');
          var classes = 'nph-ui-menu-item' + (item.disabled ? ' is-disabled' : '');
          if (hasSubmenu) classes += ' nph-ui-menu-submenu';
          if (item.className) classes += ' ' + item.className;
          entry.className = classes;

          if (item.icon != null) {
            var iconEl = document.createElement('span');
            iconEl.className = 'nph-ui-menu-item-icon';
            iconEl.textContent = String(item.icon);
            entry.appendChild(iconEl);
          }
          var labelEl = document.createElement('span');
          labelEl.className = 'nph-ui-menu-item-label';
          labelEl.textContent = item.label;
          entry.appendChild(labelEl);
          if (item.hint != null) {
            var hintEl = document.createElement('span');
            hintEl.className = 'nph-ui-menu-item-hint';
            hintEl.textContent = String(item.hint);
            entry.appendChild(hintEl);
          }

          if (hasSubmenu) {
            var sub = document.createElement('div');
            sub.className = 'nph-ui-menu';
            renderItems(sub, item.submenu);
            entry.appendChild(sub);
          } else {
            entry.addEventListener('click', function (ev) {
              if (item.disabled) return;
              close();
              if (typeof item.onClick === 'function') {
                try { item.onClick(ev); }
                catch (err) { if (NPH.logError) NPH.logError('NPH.ui.menu item', err); }
              }
            });
          }
          container.appendChild(entry);
        });
      }

      if (opts.items && opts.items.length) {
        bodyEl = document.createElement('div');
        bodyEl.className = 'nph-ui-menu-body';
        renderItems(bodyEl, opts.items);
        menu.appendChild(bodyEl);
      } else if (opts.content != null) {
        bodyEl = document.createElement('div');
        bodyEl.className = 'nph-ui-menu-body';
        if (typeof opts.content === 'string') bodyEl.innerHTML = opts.content;
        else if (opts.content && opts.content.nodeType) bodyEl.appendChild(opts.content);
        menu.appendChild(bodyEl);
      }

      document.body.appendChild(menu);

      // ── Positioning ──
      var x, y;
      if (opts.anchor && opts.anchor.nodeType === 1) {
        var rect = opts.anchor.getBoundingClientRect();
        var menuW = menu.offsetWidth, menuH = menu.offsetHeight;
        var position = opts.position || 'auto';
        if (position === 'auto') {
          var spaceBelow = window.innerHeight - rect.bottom;
          position = spaceBelow < menuH + 8 ? 'above' : 'below';
        }
        if (position === 'below')      { x = rect.left;          y = rect.bottom + (opts.flush ? 0 : 4); }
        else if (position === 'above') { x = rect.left;          y = rect.top - menuH - (opts.flush ? 0 : 4); }
        else if (position === 'right') { x = rect.right + (opts.flush ? 0 : 4); y = rect.top; }
        else if (position === 'left')  { x = rect.left - menuW - (opts.flush ? 0 : 4); y = rect.top; }
        else                           { x = rect.left;          y = rect.bottom + 4; }

        if (opts.flush) {
          var flushClass = { below: 'is-flush-top', above: 'is-flush-bottom',
                             right: 'is-flush-left', left: 'is-flush-right' }[position];
          if (flushClass) menu.classList.add(flushClass);
        }
      } else if (typeof opts.x === 'number') {
        x = opts.x; y = opts.y || 0;
      } else if (opts.anchor && typeof opts.anchor.x === 'number') {
        // Legacy: anchor as a {x,y} bag (older contextMenu API)
        x = opts.anchor.x; y = opts.anchor.y;
      } else {
        x = 0; y = 0;
      }

      x = Math.max(4, Math.min(x, window.innerWidth  - menu.offsetWidth  - 4));
      y = Math.max(4, Math.min(y, window.innerHeight - menu.offsetHeight - 4));
      menu.style.left = x + 'px';
      menu.style.top  = y + 'px';

      // ── Lifecycle ──
      var open = true;
      var dismissOn = opts.dismissOn || ['outside-click', 'escape'];

      function close() {
        if (!open) return;
        open = false;
        if (dismissOn.indexOf('outside-click') !== -1) document.removeEventListener('mousedown', onDocClick, true);
        if (dismissOn.indexOf('escape') !== -1)        document.removeEventListener('keydown', onKey, true);
        if (dismissOn.indexOf('scroll') !== -1)        window.removeEventListener('scroll', onScroll, true);
        if (menu.isConnected) menu.remove();
        if (typeof opts.onClose === 'function') {
          try { opts.onClose(); }
          catch (err) { if (NPH.logError) NPH.logError('NPH.ui.menu onClose', err); }
        }
      }
      function onDocClick(ev) { if (!menu.contains(ev.target)) close(); }
      function onKey(ev)      { if (ev.key === 'Escape') close(); }
      function onScroll()     { close(); }

      // Defer listener registration so the click that opened the menu
      // doesn't immediately re-dismiss it.
      setTimeout(function () {
        if (dismissOn.indexOf('outside-click') !== -1) document.addEventListener('mousedown', onDocClick, true);
        if (dismissOn.indexOf('escape') !== -1)        document.addEventListener('keydown', onKey, true);
        if (dismissOn.indexOf('scroll') !== -1)        window.addEventListener('scroll', onScroll, true);
      }, 0);

      return {
        el: menu,
        bodyEl: bodyEl,
        close: close,
        isOpen: function () { return open; },
        setContent: function (newContent) {
          if (!bodyEl) return;
          bodyEl.innerHTML = '';
          if (typeof newContent === 'string') bodyEl.innerHTML = newContent;
          else if (newContent && newContent.nodeType) bodyEl.appendChild(newContent);
        },
      };
    };

    // ─── Legacy aliases ─────────────────────────────────────────────────────
    // Both delegate to NPH.ui.menu so consumers don't need to migrate
    // immediately. Old `{ anchor: {x,y} }` API is supported by the
    // factory's legacy positioning branch.
    NPH.ui.contextMenu = function (opts) {
      opts = opts || {};
      var position = opts.position;
      if (!position && opts.align) position = opts.align === 'top' ? 'above' : 'below';
      var handle = NPH.ui.menu({
        anchor: opts.anchor, position: position,
        items: opts.items,
      });
      handle.dismiss = handle.close;
      return handle;
    };

    NPH.ui.dropdown = function (opts) {
      opts = opts || {};
      if (!opts.trigger) return null;
      var open = null;
      function close() { if (open) { open.close(); open = null; } }
      function toggle(e) {
        e.preventDefault(); e.stopPropagation();
        if (open) { close(); return; }
        open = NPH.ui.menu({
          anchor: opts.trigger,
          position: opts.align === 'top' ? 'above' : opts.align === 'bottom' ? 'below' : 'auto',
          items: opts.items,
          onClose: function () { open = null; },
        });
      }
      opts.trigger.addEventListener('click', toggle);
      return { trigger: opts.trigger, close: close };
    };

  } // end initMenu

})();
