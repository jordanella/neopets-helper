// ==UserScript==
// @name         Neopets Helper — Collapse
// @namespace    neopets-helper
// @version      1.0.0
// @description  Collapsible section component (NPH.ui.collapse + collapseHTML + bindCollapses). Accordion-style chevron toggle with optional title/meta; consumed by settings panels, browse views, helper panels.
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

  initCollapse(window.NPH);

  function initCollapse(NPH) {

    if (!NPH || !NPH.ui) {
      console.warn('[NPH UI Collapse] NPH.ui not loaded — bailing');
      return;
    }

    // ─── Collapse CSS ────────────────────────────────────────────────────────
    // Base atom: bordered box with .nph-ui-collapse-header (cursor toggle) +
    // .nph-ui-collapse-body (display:none until .is-open is set on the root).
    // Scope overrides live with their consumer (e.g. window.user.js drops the
    // border for collapses inside floating windows).
    var COLLAPSE_CSS = ''
      + '.nph-ui-collapse {'
      + '  border: 1px solid var(--nph-ui-border);'
      + '  border-radius: var(--nph-ui-radius-sm);'
      + '  background: var(--nph-ui-bg);'
      + '  overflow: hidden;'
      + '}'
      + '.nph-ui-collapse-header {'
      + '  display: flex; align-items: center; gap: 6px;'
      + '  padding: 6px 10px;'
      + '  background: var(--nph-ui-bg-hover);'
      + '  cursor: pointer; user-select: none;'
      + '  font-size: var(--nph-ui-fs-md); font-weight: 500; color: var(--nph-ui-text);'
      + '}'
      + '.nph-ui-collapse-header:hover { color: var(--nph-ui-text-hover); }'
      + '.nph-ui-collapse-chevron {'
      + '  display: inline-block; transition: transform .15s;'
      + '  color: var(--nph-ui-text-dim); font-size: var(--nph-ui-fs-xs);'
      + '}'
      + '.nph-ui-collapse.is-open > .nph-ui-collapse-header > .nph-ui-collapse-chevron {'
      + '  transform: rotate(90deg);'
      + '}'
      + '.nph-ui-collapse-title { flex: 1; }'
      + '.nph-ui-collapse-meta  { color: var(--nph-ui-text-dim); font-size: var(--nph-ui-fs-sm); }'
      + '.nph-ui-collapse-body  { display: none; }'
      + '.nph-ui-collapse.is-open > .nph-ui-collapse-body { display: block; }';

    if (NPH.ui.injectCSS) NPH.ui.injectCSS('nph-ui-collapse-styles', COLLAPSE_CSS);

    // ─── NPH.ui.collapse(opts) — Element factory ─────────────────────────────
    // opts: { title, meta, body, open, onToggle }
    // returns: root element with .open(), .close(), .toggle() methods
    NPH.ui.collapse = function (opts) {
      opts = opts || {};
      var root = document.createElement('div');
      root.className = 'nph-ui-collapse' + (opts.open ? ' is-open' : '');

      var header = document.createElement('div');
      header.className = 'nph-ui-collapse-header';

      var chevron = document.createElement('span');
      chevron.className = 'nph-ui-collapse-chevron';
      chevron.innerHTML = '&#x25B8;';
      header.appendChild(chevron);

      var titleEl = document.createElement('span');
      titleEl.className = 'nph-ui-collapse-title';
      titleEl.textContent = opts.title || '';
      header.appendChild(titleEl);

      if (opts.meta) {
        var metaEl = document.createElement('span');
        metaEl.className = 'nph-ui-collapse-meta';
        metaEl.textContent = opts.meta;
        header.appendChild(metaEl);
      }

      var bodyEl = document.createElement('div');
      bodyEl.className = 'nph-ui-collapse-body';
      if (typeof opts.body === 'string') bodyEl.innerHTML = opts.body;
      else if (opts.body && opts.body.nodeType) bodyEl.appendChild(opts.body);

      root.appendChild(header);
      root.appendChild(bodyEl);

      function toggle() {
        var wasOpen = root.classList.toggle('is-open');
        if (opts.onToggle) opts.onToggle(wasOpen);
      }
      header.addEventListener('click', toggle);

      root.body = bodyEl;
      root.toggle = toggle;
      root.open   = function () { if (!root.classList.contains('is-open')) toggle(); };
      root.close  = function () { if (root.classList.contains('is-open'))  toggle(); };
      return root;
    };

    // ─── NPH.ui.collapseHTML(opts) — HTML string variant ─────────────────────
    // Same shape as NPH.ui.collapse but returns an HTML string instead of an
    // Element. Used by panel renderers that build a single innerHTML pass.
    //
    // opts:
    //   id:        string — unique section identifier (used in data-collapse attribute)
    //   title:     string — section header text (HTML allowed)
    //   meta:      string — optional right-aligned meta text (e.g. count)
    //   body:      string — inner HTML content
    //   open:      bool   — initial state (default false)
    //   headClass: string — extra classes on the header element
    //   bodyClass: string — extra classes on the body element. Body carries
    //                       NO padding by default — pass 'nph-ui-pad' to
    //                       opt into the canonical section inset.
    NPH.ui.collapseHTML = function (opts) {
      opts = opts || {};
      var openClass = opts.open ? ' is-open' : '';
      // Section-variant collapses get the .nph-ui-heading utility on the
      // title so the display-font size/weight/tracking comes from one source.
      var isSection = opts.headClass && opts.headClass.indexOf('nph-collapse-section') >= 0;
      var titleExtra = (isSection ? ' nph-ui-heading' : '') + (opts.titleClass ? ' ' + opts.titleClass : '');
      return '<div class="nph-ui-collapse' + openClass + '" data-collapse="' + (opts.id || '') + '">'
        + '<div class="nph-ui-collapse-header' + (opts.headClass ? ' ' + opts.headClass : '') + '">'
        + '<span class="nph-ui-collapse-chevron">▸</span>'
        + '<span class="nph-ui-collapse-title' + titleExtra + '">' + (opts.title || '') + '</span>'
        + (opts.meta ? '<span class="nph-ui-collapse-meta">' + opts.meta + '</span>' : '')
        + '</div>'
        + '<div class="nph-ui-collapse-body' + (opts.bodyClass ? ' ' + opts.bodyClass : '') + '">' + (opts.body || '') + '</div>'
        + '</div>';
    };

    // ─── NPH.ui.bindCollapses(container, onToggle) ───────────────────────────
    // Binds click handlers on all .nph-ui-collapse sections inside a container.
    // Optional onToggle(id, isOpen, sectionEl) callback fires after each toggle.
    NPH.ui.bindCollapses = function (container, onToggle) {
      container.querySelectorAll('.nph-ui-collapse-header').forEach(function (hdr) {
        hdr.addEventListener('click', function () {
          var section = hdr.closest('.nph-ui-collapse');
          if (!section) return;
          section.classList.toggle('is-open');
          var isOpen = section.classList.contains('is-open');
          var id = section.dataset.collapse || '';
          if (onToggle) onToggle(id, isOpen, section);
        });
      });
    };

  } // end initCollapse

})();
