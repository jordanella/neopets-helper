// ==UserScript==
// @name         Neopets Helper — Module Config Panel
// @namespace    neopets-helper
// @version      1.0.0
// @description  Per-module configuration panel (TB.openModuleConfig). Renders a floating window with each module's declared config items.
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

  initConfigPanel(window.NPH);

  function initConfigPanel(NPH) {

    if (!NPH || !NPH.themeBase) {
      console.warn('[NPH UI] themeBase not loaded — bailing');
      return;
    }

    var TB = NPH.themeBase;

    // ─── Config CSS ──────────────────────────────────────────────────────────
    // .nph-config-row — used in both settings module-expand AND inside this
    // panel. The base flex row + label layout is here; the panel-scoped
    // variants (separator borders, wider inputs, top-aligned label) follow.
    var CONFIG_CSS = ''
      + '.nph-config-row {'
      // Layout only — compose .nph-ui-pad in markup for the section inset.
      + '  display: flex; align-items: center; gap: 8px;'
      + '}'
      + '.nph-config-row label {'
      + '  flex: 1; font-size: var(--nph-ui-fs-md); color: var(--nph-ui-text); cursor: pointer;'
      + '}'
      + '.nph-config-row .nph-config-desc {'
      + '  font-size: var(--nph-ui-fs-xs); color: var(--nph-ui-text-dim); margin-top: 1px;'
      + '}'
      // Palette atoms (.nph-ui-input, .nph-ui-select) default to width:100%;
      // scope-override them inside config rows so labels keep room.
      + '.nph-config-row input[type="number"],'
      + '.nph-config-row input[type="text"] { width: 70px; }'
      + '.nph-config-row select { width: auto; max-width: 140px; cursor: pointer; }'
      + '.nph-config-row input:invalid,'
      + '.nph-config-row input.nph-invalid {'
      + '  border-color: var(--nph-ui-color-error); background: rgba(220, 50, 50, .06);'
      + '}'
      // ── List config type ──
      + '.nph-config-list-row { flex-wrap: wrap; }'
      + '.nph-config-list-row > label { width: 100%; flex: none; }'
      + '.nph-config-list { width: 100%; margin-top: 4px; }'
      + '.nph-config-list-items {'
      + '  display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 4px; min-height: 0;'
      + '}'
      + '.nph-config-list-item {'
      + '  display: inline-flex; align-items: center; gap: 4px;'
      + '  background: var(--nph-ui-bg-hover); color: var(--nph-ui-text);'
      + '  border: 1px solid var(--nph-ui-border); border-radius: var(--nph-ui-radius-sm);'
      + '  padding: 2px 6px; font-size: var(--nph-ui-fs-sm); line-height: 1.4;'
      + '}'
      + '.nph-config-list-remove {'
      + '  cursor: pointer; color: var(--nph-ui-text-dim); font-size: var(--nph-ui-fs-lg); line-height: 1;'
      + '}'
      + '.nph-config-list-remove:hover { color: var(--nph-ui-color-error); }'
      + '.nph-config-list-add { display: flex; gap: 4px; }'
      + '.nph-config-list-add input { flex: 1; }'
      // ── Config panel (floating-window wrapper for per-module config) ──
      + '.nph-config-panel {'
      + '  padding: 12px 16px; box-sizing: border-box;'
      + '  display: flex; flex-direction: column; gap: 0;'
      + '}'
      + '.nph-config-panel .nph-module-warnings,'
      + '.nph-config-panel .nph-module-errors { margin: 4px 0; }'
      // Section label above config fields
      + '.nph-config-panel .nph-config-section-label {'
      + '  font-size: var(--nph-ui-fs-xs); text-transform: uppercase; letter-spacing: .08em;'
      + '  color: var(--nph-ui-text-muted); font-weight: 600; margin-bottom: 6px;'
      + '}'
      // Rows inside the panel get a separator + flex-start. Padding comes
      // from .nph-ui-pad composed in markup.
      + '.nph-config-panel .nph-config-row {'
      + '  border-bottom: 1px solid var(--nph-ui-separator);'
      + '  align-items: flex-start;'
      + '}'
      + '.nph-config-panel .nph-config-row:last-of-type { border-bottom: none; }'
      // Label column always left, flush top
      + '.nph-config-panel .nph-config-row label { padding-top: 1px; }'
      // Inputs stretch a bit wider in the panel
      + '.nph-config-panel .nph-config-row input[type="number"] { width: 80px; }'
      + '.nph-config-panel .nph-config-row input[type="text"] { width: 110px; }'
      + '.nph-config-panel .nph-config-row select { max-width: 140px; }'
      // List type rows
      + '.nph-config-panel .nph-config-list-row {'
      + '  border-bottom: 1px solid var(--nph-ui-separator);'
      + '}'
      + '.nph-config-panel .nph-config-list-row:last-of-type { border-bottom: none; }'
      // Checkbox: right-column, top-aligned to match label baseline
      + '.nph-config-panel input[type="checkbox"] {'
      + '  accent-color: var(--nph-ui-checkbox); cursor: pointer;'
      + '  width: 14px; height: 14px; flex-shrink: 0; margin-top: 2px;'
      + '}'
      // Manage Module section: a wrap row of action buttons.
      + '.nph-module-manage { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }'
      + '.nph-module-manage .nph-ui-btn, .nph-module-manage a.nph-ui-btn, .nph-module-manage .nph-ui-btn-primary, .nph-module-manage .nph-ui-btn-danger { flex: 0 0 auto; }'
      + '.nph-module-reqnote { width: 100%; font-size: var(--nph-ui-fs-xs); color: var(--nph-ui-color-warning); margin-bottom: 6px; }'
      // Changelog entries (shared shape with the old repo detail window).
      + '.nph-cfg-clog-v { margin-bottom: 10px; }'
      + '.nph-cfg-clog-v:last-child { margin-bottom: 0; }'
      + '.nph-cfg-clog-v ul { margin: 4px 0 0 18px; padding: 0; font-size: 12px; }';

    if (NPH.ui && NPH.ui.injectCSS) NPH.ui.injectCSS('nph-ui-config-styles', CONFIG_CSS);

    // ── Small local helpers ──
    function escHtml(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    function escAttr(s) { return escHtml(s).replace(/"/g, '&quot;'); }

    // Changelog markup from a manifest entry's version list (newest first as
    // authored). When `sinceVersion` is set, only newer entries are shown.
    function renderChangelog(versions, sinceVersion) {
      var list = (versions || []).slice();
      if (sinceVersion) {
        list = list.filter(function (v) { return NPH.semverSatisfies(v.version, '>' + sinceVersion); });
      }
      var out = '';
      for (var i = 0; i < list.length; i++) {
        var v = list[i];
        var lis = (v.changes || []).map(function (c) { return '<li>' + escHtml(c) + '</li>'; }).join('');
        out += '<div class="nph-cfg-clog-v">'
          + '<div><strong>v' + escHtml(v.version) + '</strong>'
          + (v.date ? ' <span class="nph-ui-text-dim nph-ui-text-xs">' + escHtml(v.date) + '</span>' : '')
          + '</div>'
          + (lis ? '<ul>' + lis + '</ul>' : '')
          + '</div>';
      }
      return out || '<div class="nph-ui-text-dim nph-ui-text-sm">No changelog entries available.</div>';
    }

  // ── Module Config Panel (floating window) ──
  // Opens a standalone config panel for a specific module.
  // All config changes happen here without re-rendering the settings modal.

  TB._moduleConfigPanel = null;

  TB.openModuleConfig = function (moduleId) {
    // Close any existing config panel
    if (TB._moduleConfigPanel) { TB._moduleConfigPanel.remove(); TB._moduleConfigPanel = null; }

    var manifest = NPH.core.getModuleManifest(moduleId);
    // Catalog entry (changelog / latest version / download URL) — optional;
    // present only when the repo module is installed and has a cached catalog.
    var catalog = (NPH.repo && typeof NPH.repo.getCachedCatalog === 'function') ? NPH.repo.getCachedCatalog() : null;
    var entry = (catalog && Array.isArray(catalog.modules))
      ? catalog.modules.filter(function (m) { return m.id === moduleId; })[0] : null;

    // The framework bundle isn't a registerModule entry and isn't in
    // catalog.modules — it lives at catalog.framework, and its installed version
    // is NPH.version. Synthesize an entry so it renders an About + Changelog
    // (+ Update) view like a module, minus the enable/disable/remove/settings
    // affordances it can't support. (id matches nph-repo's FRAMEWORK_ID.)
    var FRAMEWORK_ID = 'nph-neopets-helper';
    var isFramework = (moduleId === FRAMEWORK_ID);
    if (isFramework) {
      var fw = catalog && catalog.framework;
      entry = {
        id: FRAMEWORK_ID,
        name: 'Neopets Helper (Framework)',
        description: 'The core framework every module needs — the navigation bar, daily/activity tracking, themes, search, and settings.',
        author: 'jordanella',
        latestVersion: fw ? fw.version : (NPH.version || null),
        downloadUrl: fw ? fw.downloadUrl : null,
        versions: (fw && fw.versions) || [],
      };
      manifest = null;
    }
    if (!manifest && !entry) return;

    var installed = isFramework ? true : !!manifest;
    var isActive = isFramework ? true : (installed && NPH.core.isModuleActive(moduleId));
    var enabled = isFramework ? true : (installed && NPH.isModuleEnabled(moduleId));
    var name = isFramework ? entry.name : (manifest ? manifest.name : (entry.name || moduleId));
    var description = (isFramework ? entry.description : (manifest ? manifest.description : entry.description)) || '';
    var author = isFramework ? entry.author : (manifest ? manifest.author : entry.author);
    var installedVersion = isFramework ? (NPH.version || null) : (manifest ? manifest.version : null);
    var latestVersion = entry ? entry.latestVersion : null;
    var downloadUrl = entry ? entry.downloadUrl : null;
    var updateAvailable = !!installedVersion && !!latestVersion
      && NPH.semverSatisfies(latestVersion, '>' + installedVersion);

    // Build content. .nph-ui-themed lights up element-default styling
    // from the palette's @layer base — semantic markup inside the panel
    // (inputs, headings, buttons) renders themed without per-element
    // classes. Existing .nph-config-row / .nph-ui-* class rules still
    // win (unlayered beats base) so legacy markup is unaffected.
    var html = '<div class="nph-ui-themed nph-config-panel" style="padding:0; gap:0">';

    // About section
    var aboutBody = '<div class="nph-ui-text-sm nph-ui-text-dim" style="line-height:1.4;margin-bottom:4px">' + escHtml(description) + '</div>';
    var verBits = [];
    if (installed) {
      verBits.push('v' + escHtml(installedVersion) + (isActive ? '' : ' \u00B7 not loaded on this page'));
      if (updateAvailable) verBits.push('latest v' + escHtml(latestVersion));
    } else {
      verBits.push('latest v' + escHtml(latestVersion || '?') + ' \u00B7 not installed');
    }
    if (author) verBits.push(escHtml(author));
    var lastSeenText = '';
    if (installed && manifest && manifest.lastSeen && !isActive) {
      var ageDays = Math.floor((Date.now() - manifest.lastSeen) / (24 * 60 * 60 * 1000));
      if (ageDays > 0) lastSeenText = ' \u00B7 last seen ' + ageDays + 'd ago';
    }
    aboutBody += '<div class="nph-ui-text-xs nph-ui-text-dim">' + verBits.join(' \u00B7 ') + lastSeenText + '</div>';

    if (installed && manifest) {
      // Dependency warnings
      var depWarnings = NPH.core.checkDependencies(manifest);
      if (depWarnings.length > 0) {
        aboutBody += '<div class="nph-module-warnings">';
        for (var wi = 0; wi < depWarnings.length; wi++) {
          aboutBody += '<div class="nph-dep-warning">\u26A0 ' + escHtml(depWarnings[wi].message) + '</div>';
        }
        aboutBody += '</div>';
      }
      // Errors
      var modErrors = NPH.errors.filter(function (e) { return e.source.indexOf('module:' + moduleId + ':') === 0; });
      if (modErrors.length > 0) {
        aboutBody += '<div class="nph-module-errors">';
        for (var ei = 0; ei < modErrors.length; ei++) {
          aboutBody += '<div class="nph-module-error">\u2717 ' + escHtml(modErrors[ei].message) + '</div>';
        }
        aboutBody += '</div>';
      }
    }

    html += NPH.ui.collapseHTML({ id: 'cfg-about', title: 'About', body: aboutBody, open: true, headClass: 'nph-collapse-section', bodyClass: 'nph-ui-pad' });

    // \u2500\u2500 Manage Module \u2500\u2500
    var hasConfig = installed && manifest && !!(manifest.config && manifest.config.length > 0);
    var canReset = hasConfig && NPH.core && typeof NPH.core.resetModuleConfig === 'function';
    var manageBody = '';
    // Non-blocking note when the catalog's latest needs a newer framework.
    var latestEntry = entry && (entry.versions || []).filter(function (v) { return v.version === latestVersion; })[0];
    var reqLib = latestEntry && latestEntry.requires && latestEntry.requires.lib;
    if (reqLib && !NPH.semverSatisfies(NPH.version || '0.0.0', reqLib)) {
      manageBody += '<div class="nph-module-reqnote">\u26A0 Needs framework ' + escHtml(reqLib) + ' (have ' + escHtml(NPH.version || '?') + ')</div>';
    }
    var manageBtns = '';
    if (isFramework) {
      // The framework can't be enabled/disabled/removed and has no config — only
      // offer an update download when a newer bundle is in the catalog.
      manageBtns += (updateAvailable && downloadUrl)
        ? '<a class="nph-ui-btn nph-ui-btn-primary" href="' + escAttr(downloadUrl) + '" target="_blank" rel="noopener">Update → v' + escHtml(latestVersion) + '</a>'
        : '<span class="nph-ui-text-dim nph-ui-text-sm">You’re on the latest version.</span>';
    } else if (!installed) {
      manageBtns += downloadUrl
        ? '<a class="nph-ui-btn nph-ui-btn-primary" href="' + escAttr(downloadUrl) + '" target="_blank" rel="noopener">Install</a>'
        : '<span class="nph-ui-text-dim nph-ui-text-sm">No download URL available in the catalog.</span>';
    } else {
      if (updateAvailable && downloadUrl) {
        manageBtns += '<a class="nph-ui-btn nph-ui-btn-primary" href="' + escAttr(downloadUrl) + '" target="_blank" rel="noopener">Update \u2192 v' + escHtml(latestVersion) + '</a>';
      }
      manageBtns += '<button type="button" class="nph-ui-btn" data-action="toggle-enabled">' + (enabled ? 'Disable' : 'Enable') + '</button>';
      if (canReset) manageBtns += '<button type="button" class="nph-ui-btn" data-action="reset-config">Reset data</button>';
      if (!manifest.builtin) manageBtns += '<button type="button" class="nph-ui-btn-danger" data-action="remove-module">Remove Module</button>';
    }
    manageBody += '<div class="nph-module-manage">' + manageBtns + '</div>';
    html += NPH.ui.collapseHTML({ id: 'cfg-manage', title: 'Manage Module', body: manageBody, open: true, headClass: 'nph-collapse-section', bodyClass: 'nph-ui-pad' });

    // \u2500\u2500 Changelog (only when catalog data exists). Open when an update is
    // available or the module isn't installed yet; collapsed otherwise.
    if (entry && Array.isArray(entry.versions) && entry.versions.length) {
      html += NPH.ui.collapseHTML({
        id: 'cfg-changelog', title: 'Changelog',
        body: renderChangelog(entry.versions),
        open: (updateAvailable || !installed),
        headClass: 'nph-collapse-section', bodyClass: 'nph-ui-pad',
      });
    }

    // Settings — config fields grouped by section markers (installed only).
    if (hasConfig) {
      var modSettings = NPH.core.getModuleConfig(moduleId);

      // Split config into groups: each 'section' type starts a new group
      var cfgGroups = [{ label: 'Settings', fields: [] }];
      for (var ci = 0; ci < manifest.config.length; ci++) {
        var cfg = manifest.config[ci];
        if (cfg.type === 'section') {
          cfgGroups.push({ label: cfg.label, fields: [] });
        } else {
          cfgGroups[cfgGroups.length - 1].fields.push(cfg);
        }
      }

      for (var cgi = 0; cgi < cfgGroups.length; cgi++) {
        var cfgGroup = cfgGroups[cgi];
        if (cfgGroup.fields.length === 0) continue;

        var cfgBody = '';
        for (var cfi = 0; cfi < cfgGroup.fields.length; cfi++) {
          var cfgItem = cfgGroup.fields[cfi];
          var cfgVal = modSettings[cfgItem.key] !== undefined ? modSettings[cfgItem.key] : cfgItem.default;

          // showWhen: render all fields but hide dependent ones via CSS
          var showWhenHidden = false;
          if (cfgItem.showWhen) {
            var depVal = modSettings[cfgItem.showWhen] !== undefined ? modSettings[cfgItem.showWhen] : false;
            if (!depVal) {
              for (var di = 0; di < manifest.config.length; di++) {
                if (manifest.config[di].key === cfgItem.showWhen) { depVal = manifest.config[di].default || false; break; }
              }
            }
            if (!depVal) showWhenHidden = true;
          }

          var rowStyle = showWhenHidden ? ' style="display:none"' : '';
          var cfgAttrs = ' data-cfg-module="' + moduleId + '" data-cfg-key="' + cfgItem.key + '"';
          var descHtml = cfgItem.description ? '<div class="nph-config-desc">' + cfgItem.description + '</div>' : '';

          cfgBody += '<div class="nph-config-row nph-ui-pad"' + rowStyle + ' data-show-when="' + (cfgItem.showWhen || '') + '">';

          if (cfgItem.type === 'toggle') {
            cfgBody += '<label>' + cfgItem.label + descHtml + '</label>'
              + '<input type="checkbox" class="nph-ui-checkbox" ' + (cfgVal ? 'checked' : '') + cfgAttrs + ' data-cfg-type="toggle">';
          } else if (cfgItem.type === 'number') {
            cfgBody += '<label>' + cfgItem.label + descHtml + '</label>'
              + '<input type="number" value="' + (cfgVal !== null && cfgVal !== undefined ? cfgVal : '') + '"' + cfgAttrs + ' data-cfg-type="number"'
              + (cfgItem.min !== undefined ? ' min="' + cfgItem.min + '"' : '')
              + (cfgItem.max !== undefined ? ' max="' + cfgItem.max + '"' : '')
              + (cfgItem.step !== undefined ? ' step="' + cfgItem.step + '"' : '') + '>';
          } else if (cfgItem.type === 'select' && cfgItem.options) {
            cfgBody += '<label>' + cfgItem.label + descHtml + '</label><select' + cfgAttrs + ' data-cfg-type="select">';
            for (var oi = 0; oi < cfgItem.options.length; oi++) {
              var opt = cfgItem.options[oi];
              var optVal = typeof opt === 'object' ? opt.value : opt;
              var optLabel = typeof opt === 'object' ? opt.label : opt;
              cfgBody += '<option value="' + optVal + '"' + (String(cfgVal) === String(optVal) ? ' selected' : '') + '>' + optLabel + '</option>';
            }
            cfgBody += '</select>';
          } else if (cfgItem.type === 'list') {
            var listItems = Array.isArray(cfgVal) ? cfgVal : (cfgItem.default || []);
            cfgBody += '<label>' + cfgItem.label + descHtml + '</label>';
            cfgBody += '<div class="nph-config-list" data-cfg-module="' + moduleId + '" data-cfg-key="' + cfgItem.key + '" data-cfg-type="list">';
            cfgBody += '<div class="nph-config-list-items">';
            for (var li = 0; li < listItems.length; li++) {
              cfgBody += '<span class="nph-config-list-item"><span class="nph-config-list-value">' + listItems[li] + '</span>'
                + '<span class="nph-config-list-remove" title="Remove">&times;</span></span>';
            }
            cfgBody += '</div><div class="nph-config-list-add">'
              + '<input type="text" placeholder="' + (cfgItem.placeholder || 'Add entry\u2026') + '">'
              + '<button class="nph-ui-btn-primary nph-config-list-add-btn" type="button">+</button></div></div>';
          } else {
            cfgBody += '<label>' + cfgItem.label + descHtml + '</label>'
              + '<input type="text" value="' + (cfgVal || '') + '"' + cfgAttrs + ' data-cfg-type="text"'
              + (cfgItem.pattern ? ' pattern="' + cfgItem.pattern + '"' : '') + '>';
          }
          cfgBody += '</div>';
        }

        html += NPH.ui.collapseHTML({ id: 'cfg-' + cfgGroup.label.toLowerCase().replace(/\s+/g, '-'), title: cfgGroup.label, body: cfgBody, open: true, headClass: 'nph-collapse-section' });
      }
    }

    // (Reset / Remove / Enable-Disable now live in the Manage Module section.)
    html += '</div>'; // .nph-config-panel

    // Create the floating window
    var win = NPH.ui.window({
      resizable: true,
      persistPosition: true,
      minimizable: true,
      closable: true,
      id: 'nph-module-config-' + moduleId,
      title: name,
      width: 520,
      height: 480,
      minWidth: 320,
      minHeight: 240,
      onClose: function () { TB._moduleConfigPanel = null; },
    });
    win.setContent(html);
    var panel = { bodyEl: win.bodyEl, remove: win.close };

    TB._moduleConfigPanel = panel;

    // ── Bind config handlers ──
    NPH.ui.bindCollapses(panel.bodyEl);

    // Enable / Disable the module in place, then re-render to reflect the new
    // state (and refresh the Modules tab card if the settings panel is open).
    var toggleBtn = panel.bodyEl.querySelector('[data-action="toggle-enabled"]');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', function () {
        NPH.core.toggleModule(moduleId, !enabled);
        if (NPH.core.requestRenderSettings) NPH.core.requestRenderSettings();
        TB.openModuleConfig(moduleId);
      });
    }

    // Config inputs (toggle, number, select, text)
    panel.bodyEl.querySelectorAll('[data-cfg-module][data-cfg-type]').forEach(function (input) {
      if (input.dataset.cfgType === 'list') return; // handled separately
      var evType = (input.dataset.cfgType === 'toggle' || input.dataset.cfgType === 'select') ? 'change' : 'input';
      var debounce;

      input.addEventListener(evType, function () {
        var cfgKey = input.dataset.cfgKey;
        var val;
        if (input.dataset.cfgType === 'toggle') val = input.checked;
        else if (input.dataset.cfgType === 'number') val = input.value !== '' ? Number(input.value) : null;
        else if (input.dataset.cfgType === 'select') val = input.value;
        else val = input.value;

        clearTimeout(debounce);
        debounce = setTimeout(function () {
          NPH.core.setModuleConfigValue(moduleId, cfgKey, val);

          // Toggle showWhen visibility
          if (input.dataset.cfgType === 'toggle') {
            panel.bodyEl.querySelectorAll('[data-show-when="' + cfgKey + '"]').forEach(function (row) {
              row.style.display = input.checked ? '' : 'none';
            });
          }
        }, input.dataset.cfgType === 'toggle' || input.dataset.cfgType === 'select' ? 0 : 300);
      });
    });

    // List config
    panel.bodyEl.querySelectorAll('[data-cfg-type="list"]').forEach(function (listEl) {
      var parentRow = listEl.closest('.nph-config-row');
      if (parentRow) parentRow.classList.add('nph-config-list-row');
      var cfgKey = listEl.dataset.cfgKey;
      var itemsContainer = listEl.querySelector('.nph-config-list-items');
      var addInput = listEl.querySelector('.nph-config-list-add input');
      var addBtn = listEl.querySelector('.nph-config-list-add-btn');

      function readListValues() {
        var vals = [];
        itemsContainer.querySelectorAll('.nph-config-list-value').forEach(function (v) { vals.push(v.textContent); });
        return vals;
      }
      function saveList(vals) {
        NPH.core.setModuleConfigValue(moduleId, cfgKey, vals);
      }
      function addItem(value) {
        var v = value.trim();
        if (!v || readListValues().indexOf(v) >= 0) return;
        var tag = document.createElement('span');
        tag.className = 'nph-config-list-item';
        // textContent (not innerHTML) for the user-entered value — no injection.
        var valSpan = document.createElement('span');
        valSpan.className = 'nph-config-list-value';
        valSpan.textContent = v;
        var rmSpan = document.createElement('span');
        rmSpan.className = 'nph-config-list-remove';
        rmSpan.title = 'Remove';
        rmSpan.textContent = '×';
        tag.appendChild(valSpan);
        tag.appendChild(rmSpan);
        itemsContainer.appendChild(tag);
        addInput.value = '';
        saveList(readListValues());
      }
      addBtn.addEventListener('click', function () { addItem(addInput.value); });
      addInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addItem(addInput.value); } });
      itemsContainer.addEventListener('click', function (e) {
        if (e.target.classList.contains('nph-config-list-remove')) {
          e.target.closest('.nph-config-list-item').remove();
          saveList(readListValues());
        }
      });
    });

    // Reset-to-defaults button — clears saved config so each field falls back
    // to its schema default, then re-renders the panel (re-opening replaces the
    // existing window) so inputs reflect the restored defaults.
    var resetBtn = panel.bodyEl.querySelector('[data-action="reset-config"]');
    if (resetBtn && NPH.core && typeof NPH.core.resetModuleConfig === 'function') {
      resetBtn.addEventListener('click', function () {
        if (!confirm('Reset "' + manifest.name + '" to default settings?\n\nClears all saved config for this module.')) return;
        NPH.core.resetModuleConfig(moduleId);
        TB.openModuleConfig(moduleId); // re-render with defaults
        if (NPH.ui && NPH.ui.showToast) NPH.ui.showToast('Reset ' + manifest.name + ' to defaults');
      });
    }

    // Remove module button (only rendered for non-builtin modules)
    var removeBtn = panel.bodyEl.querySelector('[data-action="remove-module"]');
    if (removeBtn) {
      removeBtn.addEventListener('click', function () {
        if (!confirm('Remove "' + manifest.name + '"?\n\nClears manifest and settings. If the script is still installed, it will re-register on next page load.')) return;
        NPH.core.removeModule(moduleId);
        panel.remove();
        TB._moduleConfigPanel = null;
        NPH.core.requestRenderSettings();
        NPH.activities.requestRenderMenu();
        NPH.ui.showToast('Removed ' + manifest.name);
      });
    }
  };

  // Public alias so other scripts (e.g. the standalone repo module) can open
  // the unified module view by id without reaching into NPH.themeBase.
  NPH.ui.openModuleConfig = function (moduleId) { return TB.openModuleConfig(moduleId); };

  } // end initConfigPanel

})();
