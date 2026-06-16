// ==UserScript==
// @name         Neopets Helper — Module Card
// @namespace    neopets-helper
// @version      1.0.0
// @description  Shared module-card renderer (NPH.ui.moduleCard). One markup + CSS for both the installed Modules tab (mode:'installed') and the repo Repository tab (mode:'catalog'); the two differ only in their action slot + a few attributes.
// @author       jordanella (https://github.com/jordanella/neopets-helper)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @match        https://www.neopets.com/*
// @match        https://neopets.com/*
// @grant        none
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';

  initModuleCard(window.NPH);

  function initModuleCard(NPH) {
    if (!NPH || !NPH.ui) {
      console.warn('[NPH UI ModuleCard] NPH.ui not loaded — bailing');
      return;
    }

    function escHtml(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    function escAttr(s) { return escHtml(s).replace(/"/g, '&quot;'); }

    function relativeTime(ms) {
      var diff = Date.now() - ms;
      if (diff < 0) return 'in the future';
      var sec = Math.floor(diff / 1000);
      if (sec < 60) return 'just now';
      var min = Math.floor(sec / 60);
      if (min < 60) return min + 'm ago';
      var hr = Math.floor(min / 60);
      if (hr < 24) return hr + 'h ago';
      var days = Math.floor(hr / 24);
      if (days < 30) return days + 'd ago';
      var months = Math.floor(days / 30);
      if (months < 12) return months + 'mo ago';
      return Math.floor(months / 12) + 'y ago';
    }

    // ─── Shared card CSS ─────────────────────────────────────────────────────
    // Owns the card chrome for BOTH tabs (the grid + controls stay with their
    // owners). Card is cursor:pointer in both modes (installed → config window,
    // catalog → detail window).
    var CARD_CSS = ''
      + '.nph-modules-grid {'
      + '  display: grid;'
      + '  grid-template-columns: repeat(auto-fill, minmax(325px, 1fr));'
      + '  gap: 8px;'
      + '  padding: var(--nph-ui-section-pad-y) var(--nph-ui-section-pad-x);'
      + '}'
      + '.nph-module-card {'
      + '  display: flex; flex-direction: column; gap: 6px;'
      + '  padding: 10px 12px;'
      + '  background: var(--nph-ui-bg-hover);'
      + '  border: 1px solid var(--nph-ui-border);'
      + '  border-radius: var(--nph-ui-radius-md);'
      + '  cursor: pointer; transition: background .15s, border-color .15s;'
      + '  user-select: none; min-width: 0;'
      + '}'
      + '.nph-module-card:hover { border-color: var(--nph-ui-text-muted); }'
      + '.nph-module-card-header { display: flex; align-items: center; gap: 8px; min-width: 0; }'
      + '.nph-module-card-header .nph-module-name {'
      + '  flex: 1; min-width: 0;'
      + '  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;'
      + '}'
      + '.nph-module-card-header .nph-module-version {'
      + '  font-size: var(--nph-ui-fs-sm); color: var(--nph-ui-text-muted); flex-shrink: 0;'
      + '}'
      + '.nph-module-card .nph-module-check { margin-left: auto; flex-shrink: 0; }'
      + '.nph-module-card-desc {'
      + '  font-size: var(--nph-ui-fs-md); color: var(--nph-ui-text-muted); line-height: 1.4;'
      + '  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;'
      + '  overflow: hidden;'
      + '}'
      + '.nph-module-card-tags { display: flex; gap: 3px; flex-wrap: wrap; }'
      + '.nph-module-card-meta {'
      + '  display: flex; align-items: center; justify-content: space-between; gap: 8px;'
      + '  font-size: var(--nph-ui-fs-xs); color: var(--nph-ui-text-dim); margin-top: 2px;'
      + '}'
      + '.nph-module-card-meta-text {'
      + '  flex: 1; min-width: 0;'
      + '  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;'
      + '}'
      // Catalog-mode small state text (e.g. "✓ Installed v1.2.0").
      + '.nph-repo-state { font-size: var(--nph-ui-fs-xs); color: var(--nph-ui-text-dim); flex-shrink: 0; }'
      + '.nph-repo-reqnote { font-size: var(--nph-ui-fs-xs); color: var(--nph-ui-color-warning); }';

    if (NPH.ui.injectCSS) NPH.ui.injectCSS('nph-ui-module-card-styles', CARD_CSS);

    // ─── Helpers shared by both modes ────────────────────────────────────────
    function tagsHtml(tags) {
      if (!tags || !tags.length) return '';
      var t = '';
      for (var i = 0; i < tags.length; i++) t += '<span class="nph-ui-tag">' + escHtml(tags[i]) + '</span>';
      return '<div class="nph-module-card-tags">' + t + '</div>';
    }
    function descHtmlOf(desc) {
      return desc ? '<div class="nph-module-card-desc">' + escHtml(desc) + '</div>' : '';
    }

    // ─── Installed mode ──────────────────────────────────────────────────────
    // `m` carries pre-resolved fields from the settings wrapper:
    //   errors[], depWarnings[], isBrokenCycle, isPending, enabled,
    //   deps:[{id,label,version,ok,linkable}], dateAdded, lastSeen, builtin.
    function renderInstalled(m) {
      var hasErrors = m.errors && m.errors.length > 0;
      var hasDepWarn = m.depWarnings && m.depWarnings.length > 0;
      var needsAttention = hasErrors || m.isBrokenCycle || (m.isPending && m.enabled) || hasDepWarn;

      var statusBadges = '';
      if (hasErrors) statusBadges += '<span class="nph-module-badge nph-badge-error" title="' + m.errors.length + ' error(s)">&#9888;</span>';
      if (m.isBrokenCycle) {
        statusBadges += '<span class="nph-module-badge nph-badge-error" title="Dependency cycle">&#8634;</span>';
      } else if (m.isPending && m.enabled) {
        statusBadges += '<span class="nph-module-badge nph-badge-warn" title="Waiting on dependencies">&#8987;</span>';
      } else if (hasDepWarn) {
        statusBadges += '<span class="nph-module-badge nph-badge-warn" title="Missing dependency">&#8226;</span>';
      }
      var detailLines = '';
      if (hasErrors) {
        for (var dei = 0; dei < m.errors.length; dei++) {
          var em = m.errors[dei] && m.errors[dei].message ? m.errors[dei].message : String(m.errors[dei]);
          detailLines += '<div class="nph-status-line nph-status-err">' + escHtml(em) + '</div>';
        }
      }
      if (m.isBrokenCycle) detailLines += '<div class="nph-status-line nph-status-err">Dependency cycle &mdash; cannot initialize</div>';
      if (hasDepWarn) {
        for (var dwi = 0; dwi < m.depWarnings.length; dwi++) {
          detailLines += '<div class="nph-status-line nph-status-warn">' + escHtml(m.depWarnings[dwi].message) + '</div>';
        }
      }
      var statusHtml = '';
      if (statusBadges) {
        statusHtml = '<span class="nph-module-status" tabindex="0">' + statusBadges
          + (detailLines ? '<span class="nph-ui-popover nph-module-status-detail">' + detailLines + '</span>' : '')
          + '</span>';
      }

      // Dependency view (pre-resolved by the wrapper).
      var depsHtml = '';
      var deps = m.deps || [];
      if (deps.length) {
        var depItems = '';
        for (var rdi = 0; rdi < deps.length; rdi++) {
          var dep = deps[rdi];
          var inner = dep.linkable
            ? '<button type="button" class="nph-module-dep-link" data-dep-link="' + escAttr(dep.id) + '">' + escHtml(dep.label) + '</button>'
            : escHtml(dep.label);
          depItems += '<span class="nph-module-dep ' + (dep.ok ? 'nph-module-dep-ok' : 'nph-module-dep-missing') + '">'
            + (dep.ok ? '&#10003;' : '&#10007;') + ' ' + inner
            + (dep.version ? ' <span class="nph-ui-text-dim">' + escHtml(dep.version) + '</span>' : '')
            + '</span>';
        }
        depsHtml = '<div class="nph-module-deps"><span class="nph-module-deps-title">Requires</span>' + depItems + '</div>';
      }

      var metaParts = [];
      if (typeof m.dateAdded === 'number' && m.dateAdded > 0) metaParts.push('Added ' + relativeTime(m.dateAdded));
      if (typeof m.lastSeen === 'number' && m.lastSeen > 0) metaParts.push('Active ' + relativeTime(m.lastSeen));
      if (m.author) metaParts.push('by ' + m.author);
      var metaText = escHtml(metaParts.join(' · '));
      // Update affordance: hidden until the repo module reveals it (applyBadges).
      var updateBadgeHtml = '<button type="button" class="nph-ui-btn nph-ui-btn-sm nph-ui-btn-primary" data-update-badge="' + m.id + '" style="display:none" title="Update available">&#8593; Update</button>';

      return '<div class="nph-module-card" data-card-mode="installed" data-module="' + escAttr(m.id) + '"'
        + ' data-description="' + escAttr(m.description || '') + '"'
        + ' data-enabled="' + (m.enabled ? 'true' : 'false') + '"'
        + ' data-category="' + escAttr(m.category || '') + '"'
        + ' data-name="' + escAttr(m.name || '') + '"'
        + ' data-tags="' + escAttr((m.tags && m.tags.length ? m.tags.join(' ') : '')) + '"'
        + ' data-author="' + escAttr(m.author || '') + '"'
        + ' data-attention="' + (needsAttention ? 'true' : 'false') + '"'
        + ' data-date-added="' + (typeof m.dateAdded === 'number' ? m.dateAdded : 0) + '"'
        + ' data-last-seen="' + (typeof m.lastSeen === 'number' ? m.lastSeen : 0) + '"'
        + '>'
        + '<div class="nph-module-card-header">'
        +   '<span class="nph-module-name nph-ui-heading">' + escHtml(m.name) + '</span>'
        +   '<span class="nph-module-version nph-ui-text-mono">' + (m.version ? 'v' + escHtml(m.version) : '') + '</span>'
        +   (m.builtin ? '<span class="nph-ui-tag" title="Bundled with the framework">Built-in</span>' : '')
        +   statusHtml
        +   '<input type="checkbox" class="nph-module-check nph-ui-checkbox" ' + (m.enabled ? 'checked' : '') + ' data-module-toggle="' + escAttr(m.id) + '">'
        + '</div>'
        + descHtmlOf(m.description)
        + tagsHtml(m.tags)
        + depsHtml
        + '<div class="nph-module-card-meta">'
        +   '<span class="nph-module-card-meta-text">' + metaText + '</span>'
        +   updateBadgeHtml
        + '</div>'
        + '</div>';
    }

    // ─── Catalog mode ────────────────────────────────────────────────────────
    // `m`: { id,name,version(latest),description,tags,author,category,
    //        installState:'available'|'update'|'installed', installedVersion,
    //        downloadUrl, reqNote, haystack }.
    function renderCatalog(m) {
      var metaParts = [];
      if (m.author) metaParts.push('by ' + m.author);
      if (m.category) metaParts.push(m.category);
      var metaText = escHtml(metaParts.join(' · '));

      var action;
      if (m.installState === 'installed') {
        action = '<span class="nph-repo-state">&#10003; Installed v' + escHtml(m.installedVersion) + '</span>';
      } else if (m.installState === 'update') {
        action = '<a href="' + escAttr(m.downloadUrl) + '" target="_blank" rel="noopener"'
          + ' class="nph-ui-btn nph-ui-btn-sm nph-ui-btn-primary" data-repo-get="' + escAttr(m.id) + '">'
          + 'Update &#8594; v' + escHtml(m.version) + '</a>'
          + '<span class="nph-repo-state">installed v' + escHtml(m.installedVersion) + '</span>';
      } else {
        action = '<a href="' + escAttr(m.downloadUrl) + '" target="_blank" rel="noopener"'
          + ' class="nph-ui-btn nph-ui-btn-sm nph-ui-btn-primary" data-repo-get="' + escAttr(m.id) + '">Get</a>';
      }

      var reqHtml = m.reqNote ? '<div class="nph-repo-reqnote">' + escHtml(m.reqNote) + '</div>' : '';

      return '<div class="nph-module-card" data-card-mode="catalog" data-module="' + escAttr(m.id) + '"'
        + ' data-repo-state="' + escAttr(m.installState || 'available') + '"'
        + ' data-repo-haystack="' + escAttr(m.haystack || '') + '"'
        + ' data-name="' + escAttr(m.name || '') + '"'
        + ' data-author="' + escAttr(m.author || '') + '"'
        + ' data-category="' + escAttr(m.category || '') + '"'
        + '>'
        + '<div class="nph-module-card-header">'
        +   '<span class="nph-module-name nph-ui-heading">' + escHtml(m.name || m.id) + '</span>'
        +   '<span class="nph-module-version nph-ui-text-mono">' + (m.version ? 'v' + escHtml(m.version) : '') + '</span>'
        + '</div>'
        + descHtmlOf(m.description)
        + tagsHtml(m.tags)
        + reqHtml
        + '<div class="nph-module-card-meta">'
        +   '<span class="nph-module-card-meta-text">' + metaText + '</span>'
        +   action
        + '</div>'
        + '</div>';
    }

    // ─── Public: NPH.ui.moduleCard(model, opts) ──────────────────────────────
    // Returns an HTML string. opts.mode: 'installed' (default) | 'catalog'.
    // Pure render — consumers wire their own events (the two tabs handle clicks
    // differently: installed → config window, catalog → detail window).
    NPH.ui.moduleCard = function (model, opts) {
      model = model || {};
      var mode = (opts && opts.mode) || 'installed';
      return mode === 'catalog' ? renderCatalog(model) : renderInstalled(model);
    };

  } // end initModuleCard

})();
