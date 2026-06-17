// ==UserScript==
// @name         Neopets Helper — Settings Panel
// @namespace    neopets-helper
// @version      1.0.0
// @description  Settings window (TB.renderSettings + Modules / Data / Appearance tabs).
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

  initSettingsPanel(window.NPH);

  function initSettingsPanel(NPH) {

    if (!NPH || !NPH.themeBase) {
      console.warn('[NPH UI] themeBase not loaded — bailing');
      return;
    }

    var TB = NPH.themeBase;

    // ─── Settings Panel CSS ───────────────────────────────────────────────
    // Owned here so the settings window ships its complete definition in
    // one place. Loaded after the palette so these win cleanly when the
    // same atoms apply.
    var SETTINGS_CSS = ''
      + '.nph-settings-body { overflow-y: auto; flex: 1; padding: 0; }'
      + '.nph-settings-body .nph-ui-tabs { padding: 0 20px; flex-shrink: 0; }'
      + '/* ── Appearance tab ── */'
      + '.nph-theme-select-row { display: flex; align-items: center; gap: 10px; }'
      + '.nph-theme-select-row label { font-size: var(--nph-ui-fs-md); color: var(--nph-ui-text); }'
      + '.nph-theme-select { flex: 1; }'
      // Single-row preset bar: dropdown takes available width, action
      // buttons and the Theme Aware toggle pack tight to the right.
      // flex-wrap as a safety net for very narrow panel widths.
      + '.nph-preset-row {'
      + '  display: flex; align-items: center; gap: 6px; flex-wrap: wrap;'
      + '}'
      + '.nph-preset-row .nph-theme-select { flex: 1 1 140px; min-width: 100px; }'
      + '.nph-preset-aware {'
      + '  display: inline-flex; align-items: center; gap: 4px;'
      + '  font-size: var(--nph-ui-fs-sm); color: var(--nph-ui-text); cursor: pointer;'
      + '  white-space: nowrap;'
      + '}'
      // Sticky banner — the preset row pins to the top of the Appearance
      // tab so it's always reachable while scrolling through the colour
      // groups below. Background fills behind it so scrolled content
      // doesn't peek through. NOT a collapsible — just a flat header +
      // controls block.
      + '.nph-appearance-sticky {'
      + '  position: sticky; top: 0; z-index: 5;'
      + '  background: var(--nph-ui-bg);'
      + '  border-bottom: 1px solid var(--nph-ui-separator);'
      + '  display: flex; flex-direction: column; gap: 6px;'
      + '}'
      + '.nph-appearance-sticky-title {'
      + '  margin: 0;'
      + '}'
      + '.nph-var-color {'
      + '  width: 28px; height: 22px; border: 1px solid var(--nph-ui-border);'
      + '  border-radius: var(--nph-ui-radius-sm); padding: 0; cursor: pointer; background: none; flex-shrink: 0;'
      + '}'
      + '.nph-var-color::-webkit-color-swatch-wrapper { padding: 1px; }'
      + '.nph-var-color::-webkit-color-swatch { border: none; border-radius: 2px; }'
      + '.nph-var-text { width: 80px; }'
      // The size stepper (input + "px" unit) is the shared NPH.ui.stepper
      // component (.nph-ui-stepper*), styled by lib/ui/components/stepper.user.js.
      // Row layout — label + hint stacked on the left, input + reset on the right.
      + '.nph-var-row { align-items: flex-start; }'
      + '.nph-var-label-stack { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }'
      + '.nph-var-label-stack label { font-size: var(--nph-ui-fs-md); color: var(--nph-ui-text); }'
      + '.nph-var-hint {'
      + '  font-size: var(--nph-ui-fs-xs); color: var(--nph-ui-text-dim); line-height: 1.3;'
      + '}'
      // (No left-border indicator on overridden rows — the always-visible reset
      // affordance already signals a modified row.)
      + '.nph-var-reset {'
      + '  background: none; border: none; box-shadow: none;'
      + '  color: var(--nph-ui-text-dim); cursor: pointer;'
      + '  font-size: var(--nph-ui-fs-lg); padding: 2px 4px; border-radius: var(--nph-ui-radius-sm);'
      + '  visibility: hidden; flex-shrink: 0;'
      + '}'
      // Always-visible when overridden so it reads as the row's reset affordance.
      + '.nph-var-reset.has-override {'
      + '  visibility: visible; color: var(--nph-ui-text-hover);'
      + '}'
      + '.nph-var-reset:hover { background: var(--nph-ui-bg-hover); color: var(--nph-ui-text); }'
      + '/* ── Modules tab (card grid) ── */'
      // Card chrome (.nph-modules-grid + .nph-module-card*) is owned by the
      // shared component ui/components/module-card.user.js (NPH.ui.moduleCard),
      // so it stays consistent across the Modules and Repository tabs.
      + '/* Modules controls bar (search + filter chips + sort) */'
      + '.nph-modules-controls {'
      + '  display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px;'
      + '  padding: 8px 20px; border-bottom: 1px solid var(--nph-ui-separator);'
      + '  position: sticky; top: 0; z-index: 2; background: var(--nph-ui-bg);'
      + '}'
      + '.nph-modules-controls input[data-search="modules"] { flex: 1 1 160px; min-width: 120px; }'
      + '.nph-modules-controls select { flex-shrink: 0; max-width: 140px; }'
      + '.nph-modules-controls .nph-ui-btn-group { flex-shrink: 0; }'
      + '.nph-modules-controls .nph-modules-sortdir { flex-shrink: 0; padding: 2px 8px; }'
      // Keep the attention checkbox label inline with the rest of the bar
      // (the controls row is flex-wrap; the label only wraps when there is no
      // room, never on its own forced line).
      + '.nph-modules-controls .nph-preset-aware { flex: 0 0 auto; }'
      + '/* ── Data browser tab ── */'
      + '.nph-data-key-row {'
      + '  display: flex; align-items: center; justify-content: space-between; gap: 8px;'
      + '}'
      + '.nph-data-key-info { flex: 1; min-width: 0; }'
      + '.nph-data-key-label { font-size: var(--nph-ui-fs-sm); color: var(--nph-ui-text); }'
      + '.nph-data-key-meta { white-space: nowrap; }'
      + '.nph-data-key-actions { display: flex; gap: 4px; flex-shrink: 0; }'
      + '.nph-data-actions-bar {'
      + '  display: flex; gap: 8px; padding: 8px 20px; flex-wrap: wrap;'
      + '  border-bottom: 1px solid var(--nph-ui-separator);'
      + '}'
      + '.nph-data-summary {'
      + '  display: flex; flex-wrap: wrap; gap: 6px 16px; padding: 10px 20px;'
      + '  border-bottom: 1px solid var(--nph-ui-separator);'
      + '  font-size: var(--nph-ui-fs-sm); color: var(--nph-ui-text-muted);'
      + '}'
      + '.nph-data-summary b { color: var(--nph-ui-text); font-weight: 600; }'
      + '.nph-data-owner { font-size: var(--nph-ui-fs-xxs); color: var(--nph-ui-text-dim); }'
      // Panel-specific: positioning (margin) + scroll/wrap. Surface chrome
      // (bg/border/radius/pad) comes from .nph-ui-infobox; mono face from
      // .nph-ui-text-mono — both applied in the markup.
      + '.nph-data-json {'
      + '  margin: 4px 20px 8px; max-height: 240px; overflow: auto;'
      + '  font-size: var(--nph-ui-fs-xs); white-space: pre-wrap; word-break: break-word;'
      + '}'
      + '.nph-data-store-controls {'
      + '  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;'
      + '  padding: 6px 0;'
      + '}'
      + '.nph-data-store-controls input { flex: 1 1 140px; min-width: 100px; }'
      + '.nph-data-pageinfo { font-size: var(--nph-ui-fs-xs); color: var(--nph-ui-text-dim); white-space: nowrap; }'
      // Panel-specific: positioning (margin) + tighter pad. Surface chrome
      // (bg/border/radius) comes from .nph-ui-infobox, applied in markup.
      + '.nph-data-import-preview { margin: 8px 20px; padding: 10px; font-size: var(--nph-ui-fs-sm); }'
      + '.nph-data-import-preview .nph-data-import-line { padding: 1px 0; }'
      + '.nph-data-import-preview .nph-data-import-actions { display: flex; gap: 8px; margin-top: 8px; }'
      + '/* ── Data tab: nested sub-tabs + grouped browser ── */'
      + '.nph-data-subtabs { padding: 6px 20px 0; }'
      + '.nph-data-subpanel { display: none; }'
      + '.nph-data-subpanel.is-active { display: block; }'
      + '.nph-data-search-bar {'
      + '  display: flex; align-items: center; gap: 8px; padding: 8px 20px;'
      + '  flex-wrap: nowrap;'
      + '  position: sticky; top: 0; z-index: 2; background: var(--nph-ui-bg);'
      + '  border-bottom: 1px solid var(--nph-ui-separator);'
      + '}'
      + '.nph-data-search-bar input { flex: 1 1 auto; min-width: 80px; }'
      // Clear-all button stays on the search-bar line (never wraps below it).
      + '.nph-data-search-bar > .nph-ui-btn { flex-shrink: 0; white-space: nowrap; }'
      + '.nph-data-search-count { font-size: var(--nph-ui-fs-xs); color: var(--nph-ui-text-dim); white-space: nowrap; }'
      // .nph-data-groups is a plain container — collapse
      // sections stack flush like the Explore Activities tab. The between-section
      // separator is the universal border-top on .nph-collapse-section headers
      // (in window.user.js), so no per-tab divider rule is needed here.
      // Undeclared group: text-coloured info border so it reads as the
      // most-actionable section even when collapsed.
      + '.nph-data-group.is-undeclared > .nph-ui-collapse {'
      + '  border-color: var(--nph-ui-color-info);'
      + '}'
      + '.nph-data-group.is-undeclared > .nph-ui-collapse > .nph-ui-collapse-header {'
      + '  color: var(--nph-ui-color-info);'
      + '}'
      // Group body inset (collapse bodies carry no padding by default).
      + '.nph-data-group .nph-ui-collapse-body { padding: 4px 0; }'
      // Hidden rows during search filtering.
      + '.nph-data-key-wrap.is-filtered-out { display: none; }'
      + '.nph-data-group.is-filtered-out { display: none; }'
      + '/* ── Error detail rows (expanded under the error alert) ── */'
      + '.nph-error-expand { cursor: pointer; text-decoration: underline; font-weight: 400; margin-left: 4px; }'
      + '.nph-error-details { padding: 6px 20px 10px; border-bottom: 1px solid var(--nph-ui-separator); }'
      + '.nph-error-entry { padding: 2px 0; font-family: monospace; }'
      + '.nph-error-source { color: var(--nph-ui-color-error); font-weight: 600; }'
      + '.nph-error-message { color: var(--nph-ui-text); }'
      // Status-column badges (small circle next to a module name). Layout is
      // panel-specific; the status-tint backgrounds use the shared
      // --nph-ui-color-*-bg tokens from the palette :root.
      + '.nph-module-badge {'
      + '  font-size: var(--nph-ui-fs-sm); width: 16px; height: 16px; display: inline-flex;'
      + '  align-items: center; justify-content: center; border-radius: 50%; flex-shrink: 0;'
      + '}'
      + '.nph-badge-error { color: var(--nph-ui-color-error); background: var(--nph-ui-color-error-bg); }'
      + '.nph-badge-warn { color: var(--nph-ui-color-warning); background: var(--nph-ui-color-warn-bg); font-size: var(--nph-ui-fs-3xl); }'
      + '/* ── Status column + hover detail ── */'
      + '.nph-module-status {'
      + '  display: inline-flex; align-items: center; gap: 3px; flex-shrink: 0; position: relative;'
      + '}'
      // Surface chrome (bg/border/radius/shadow/colour/text-align) comes from
      // .nph-ui-popover, applied in markup. Panel-specific: default-hidden +
      // anchored positioning under the status badge + sizing/wrap.
      + '.nph-module-status-detail {'
      + '  display: none; top: 100%; right: 0;'
      + '  margin-top: 4px; min-width: 200px; max-width: 320px;'
      + '  padding: 8px 10px;'
      + '  font-size: var(--nph-ui-fs-xs); line-height: 1.4;'
      + '  white-space: normal;'
      + '}'
      + '.nph-module-status:hover .nph-module-status-detail,'
      + '.nph-module-status:focus-within .nph-module-status-detail { display: block; }'
      + '.nph-module-status-detail .nph-status-line { padding: 1px 0; }'
      + '.nph-module-status-detail .nph-status-err { color: var(--nph-ui-color-error); }'
      + '.nph-module-status-detail .nph-status-warn { color: var(--nph-ui-color-warning); }'
      + '/* ── Dependency view on a card ── */'
      + '.nph-module-deps {'
      + '  display: flex; flex-direction: column; gap: 2px; margin-top: 2px;'
      + '  font-size: var(--nph-ui-fs-xs);'
      + '}'
      + '.nph-module-deps-title {'
      + '  font-size: var(--nph-ui-fs-xxs); text-transform: uppercase; letter-spacing: .04em;'
      + '  color: var(--nph-ui-text-dim);'
      + '}'
      + '.nph-module-dep { display: inline-flex; align-items: center; gap: 4px; }'
      + '.nph-module-dep-ok { color: var(--nph-ui-text-muted); }'
      + '.nph-module-dep-missing { color: var(--nph-ui-color-warning); }'
      + '.nph-module-dep-link {'
      // box-shadow:none + border:none strip the themed-button chrome (the 2px
      // drop shadow read as a stray "button bottom" under the dep name); this
      // is a plain inline text link, underlined only on hover.
      + '  cursor: pointer; text-decoration: none; color: inherit; background: none;'
      + '  border: none; box-shadow: none; border-radius: 0; padding: 0; font: inherit;'
      + '}'
      + '.nph-module-dep-link:hover { text-decoration: underline; }'
      + '/* ── Notifications tab ── */'
      + '.nph-notif-actions {'
      + '  display: flex; flex-wrap: wrap; gap: 8px;'
      + '  padding: var(--nph-ui-section-pad-y) var(--nph-ui-section-pad-x);'
      + '  border-bottom: 1px solid var(--nph-ui-separator);'
      + '}'
      + '.nph-notif-section { padding: 4px 20px 12px; }'
      + '.nph-notif-sources { display: flex; flex-direction: column; gap: 0; }'
      + '.nph-notif-source-row {'
      + '  display: flex; align-items: center; gap: 8px; padding: 6px 0;'
      + '  border-bottom: 1px solid var(--nph-ui-separator); text-align: left;'
      + '}'
      + '.nph-notif-source-row:last-child { border-bottom: none; }'
      + '.nph-notif-source-name {'
      + '  flex: 1; min-width: 0; font-size: var(--nph-ui-fs-md); color: var(--nph-ui-text);'
      + '  font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;'
      + '}'
      + '.nph-notif-source-count {'
      + '  font-size: var(--nph-ui-fs-xs); color: var(--nph-ui-text-dim); white-space: nowrap;'
      + '}'
      + '.nph-notif-stub-note {'
      + '  font-size: var(--nph-ui-fs-xs); color: var(--nph-ui-text-dim);'
      + '  line-height: 1.4; padding-top: 2px;'
      + '}';
    if (NPH.ui && NPH.ui.injectCSS) NPH.ui.injectCSS('nph-settings-styles', SETTINGS_CSS);

  // ── Shared render: Settings ──

  TB.renderSettings = function (data) {
    var win = TB._settingsWin;
    if (!win || !document.body.contains(win.el)) return;
    var panel = win.bodyEl;
    // Preserve scroll position across re-renders
    var prevBody = panel.querySelector('.nph-settings-body');
    var savedScroll = prevBody ? prevBody.scrollTop : 0;
    // Save expanded data browser modules
    var expandedDataModules = new Set();
    panel.querySelectorAll('.nph-ui-collapse.is-open').forEach(function (el) {
      if (el.dataset.collapse) expandedDataModules.add(el.dataset.collapse);
    });
    var settings = data.settings, modules = data.modules;
    var pluginTabs = data.pluginTabs || [];
    var core = NPH.core;
    var tab = TB._settingsTab;
    var hasModules = modules.length > 0;

    // If current tab is a plugin tab that's no longer registered, fall back to first available
    var validTabs = ['modules', 'data', 'appearance', 'notifications'].concat(pluginTabs.map(function (t) { return t.id; }));
    if (validTabs.indexOf(tab) === -1 && pluginTabs.length > 0) tab = pluginTabs[0].id;
    else if (validTabs.indexOf(tab) === -1) tab = 'modules';

    // ── Notifications tab markup ──
    // Self-contained renderer for the Notifications surface. Reads the
    // nph-notifications module config (schema is the source of truth) and the
    // observed-source list from the notifications lib. All writes go through
    // NPH.core.setModuleConfigValue; mute enforcement lives in NPH.notify.
    var NOTIF_MODULE_ID = 'nph-notifications';
    function notifEsc(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    function notifEscAttr(s) { return notifEsc(s).replace(/"/g, '&quot;'); }
    function renderNotificationsTab() {
      var cfg = (core && core.getModuleConfig) ? (core.getModuleConfig(NOTIF_MODULE_ID) || {}) : {};
      function cfgVal(key, dflt) {
        return cfg[key] !== undefined ? cfg[key] : dflt;
      }

      var out = '';

      // ── History entry points ──
      out += '<div class="nph-notif-actions">'
        + '<button class="nph-ui-btn nph-ui-btn-primary" data-notif-action="history" title="Open the events / notification history browser">View history</button>'
        + '<button class="nph-ui-btn nph-ui-btn-danger" data-notif-action="clear" title="Clear all notification history">Clear</button>'
        + '<button class="nph-ui-btn" data-notif-action="clear-keep-sticky" title="Clear history but keep pinned/sticky entries">Clear (keep sticky)</button>'
        + '</div>';

      // ── General preferences ──
      var detectorToasts = cfgVal('detectorToasts', true);
      var retention = cfgVal('retention', 'count');
      var retentionCount = cfgVal('retentionCount', 500);
      var retentionDays = cfgVal('retentionDays', 30);
      var ephemeralDuration = cfgVal('ephemeralDuration', 0);

      var prefsBody = '';
      // Detector toasts
      prefsBody += '<div class="nph-config-row nph-ui-pad">'
        + '<label>Tracking confirmation toasts'
        + '<div class="nph-config-desc">Show a brief "tracked" toast the first time a detector marks an activity done or on cooldown this period</div>'
        + '</label>'
        + '<input type="checkbox" class="nph-ui-checkbox" data-notif-cfg="detectorToasts" data-notif-type="toggle"' + (detectorToasts ? ' checked' : '') + '>'
        + '</div>';
      // Retention mode
      prefsBody += '<div class="nph-config-row nph-ui-pad">'
        + '<label>Keep notifications</label>'
        + '<select data-notif-cfg="retention" data-notif-type="select">'
        +   '<option value="all"' + (retention === 'all' ? ' selected' : '') + '>Forever</option>'
        +   '<option value="count"' + (retention === 'count' ? ' selected' : '') + '>Last N entries</option>'
        +   '<option value="age"' + (retention === 'age' ? ' selected' : '') + '>For N days</option>'
        + '</select>'
        + '</div>';
      // Retention count (min/max validation)
      prefsBody += '<div class="nph-config-row nph-ui-pad" data-notif-show-when="count"' + (retention === 'count' ? '' : ' style="display:none"') + '>'
        + '<label>Max entries<div class="nph-config-desc">Between 50 and 10000</div></label>'
        + '<input type="number" data-notif-cfg="retentionCount" data-notif-type="number" min="50" max="10000" step="50" value="' + notifEscAttr(retentionCount) + '">'
        + '</div>';
      // Retention days (min/max validation)
      prefsBody += '<div class="nph-config-row nph-ui-pad" data-notif-show-when="age"' + (retention === 'age' ? '' : ' style="display:none"') + '>'
        + '<label>Max age (days)<div class="nph-config-desc">Between 1 and 365</div></label>'
        + '<input type="number" data-notif-cfg="retentionDays" data-notif-type="number" min="1" max="365" step="1" value="' + notifEscAttr(retentionDays) + '">'
        + '</div>';
      // Ephemeral duration
      prefsBody += '<div class="nph-config-row nph-ui-pad">'
        + '<label>Reminder / one-shot toast duration<div class="nph-config-desc">How long "activity ready" toasts stay on screen</div></label>'
        + '<select data-notif-cfg="ephemeralDuration" data-notif-type="select">'
        +   '<option value="0"' + (String(ephemeralDuration) === '0' ? ' selected' : '') + '>Until dismissed</option>'
        +   '<option value="6000"' + (String(ephemeralDuration) === '6000' ? ' selected' : '') + '>6 seconds</option>'
        +   '<option value="10000"' + (String(ephemeralDuration) === '10000' ? ' selected' : '') + '>10 seconds</option>'
        +   '<option value="30000"' + (String(ephemeralDuration) === '30000' ? ' selected' : '') + '>30 seconds</option>'
        + '</select>'
        + '</div>';
      out += NPH.ui.collapseHTML({ id: 'notif-prefs', title: 'Preferences', body: prefsBody, open: true, headClass: 'nph-collapse-section' });

      // ── Per-source mute ──
      var muted = (cfg.mutedSources && typeof cfg.mutedSources === 'object') ? cfg.mutedSources : {};
      var sources = (typeof NPH._getObservedNotifySources === 'function') ? NPH._getObservedNotifySources() : [];
      // Count observed entries per source for the meta hint.
      var counts = {};
      var log = NPH.notifications || [];
      for (var li = 0; li < log.length; li++) {
        var ls = log[li] && log[li].source;
        if (ls) counts[ls] = (counts[ls] || 0) + 1;
      }
      // Resolve a raw source key to a human display name via the shared
      // NPH.notifySourceLabel helper (built-in source map → module manifest →
      // activity label → Title-Case), so the mute list and the events browser
      // stay in sync. The underlying key stays the mute-map key.
      function notifSourceName(src) {
        if (typeof NPH.notifySourceLabel === 'function') return NPH.notifySourceLabel(src);
        return String(src == null ? '' : src)
          .replace(/[-_]+/g, ' ')
          .replace(/\b\w/g, function (ch) { return ch.toUpperCase(); });
      }
      var srcBody = '';
      if (!sources.length) {
        srcBody = '<div class="nph-ui-empty">No notification sources observed yet.</div>';
      } else {
        srcBody += '<div class="nph-notif-sources">';
        for (var si = 0; si < sources.length; si++) {
          var src = sources[si];
          var isMuted = !!muted[src];
          var c = counts[src] || 0;
          srcBody += '<div class="nph-notif-source-row">'
            + '<span class="nph-notif-source-name">' + notifEsc(notifSourceName(src)) + '</span>'
            + '<span class="nph-notif-source-count">' + (c ? c + ' logged' : 'no entries yet') + '</span>'
            + '<label class="nph-preset-aware" title="Mute toasts from this source (still logged to history)">'
            +   '<input type="checkbox" data-notif-mute="' + notifEscAttr(src) + '"' + (isMuted ? ' checked' : '') + '> Mute'
            + '</label>'
            + '</div>';
        }
        srcBody += '</div>';
        srcBody += '<div class="nph-notif-stub-note" style="padding-top:8px">Muted sources are still recorded in history — only their toast is suppressed.</div>';
      }
      out += NPH.ui.collapseHTML({ id: 'notif-sources', title: 'Mute Sources', body: '<div class="nph-notif-section">' + srcBody + '</div>', open: true, headClass: 'nph-collapse-section' });

      return out;
    }

    var html = '<div class="nph-ui-themed nph-browse-content"><div class="nph-ui-tabs">';

    // Tab order: Modules > [plugin tabs w/ beforeAppearance, e.g. Repository] >
    // Appearance > [other plugin tabs, e.g. Hotkeys] > Notifications > Data.
    // A plugin tab opts into the pre-Appearance slot via `beforeAppearance:true`.
    function pluginTabBtn(pt) {
      return '<button type="button" class="nph-ui-tab ' + (tab === pt.id ? 'is-active' : '') + '" data-tab="' + pt.id + '">' + pt.label + '</button>';
    }
    html += '<button type="button" class="nph-ui-tab ' + (tab === 'modules' ? 'is-active' : '') + '" data-tab="modules">Modules' + (hasModules ? ' (' + modules.length + ')' : '') + '</button>';

    for (var ptiA = 0; ptiA < pluginTabs.length; ptiA++) {
      if (pluginTabs[ptiA].beforeAppearance) html += pluginTabBtn(pluginTabs[ptiA]);
    }

    html += '<button type="button" class="nph-ui-tab ' + (tab === 'appearance' ? 'is-active' : '') + '" data-tab="appearance">Appearance</button>';

    for (var pti = 0; pti < pluginTabs.length; pti++) {
      if (!pluginTabs[pti].beforeAppearance) html += pluginTabBtn(pluginTabs[pti]);
    }

    html += '<button type="button" class="nph-ui-tab ' + (tab === 'notifications' ? 'is-active' : '') + '" data-tab="notifications">Notifications</button>'
      + '<button type="button" class="nph-ui-tab ' + (tab === 'data' ? 'is-active' : '') + '" data-tab="data">Data</button>'
      + '</div><div class="nph-settings-body">';

    // Plugin tab content containers
    for (var pti2 = 0; pti2 < pluginTabs.length; pti2++) {
      html += '<div class="nph-ui-tab-panel ' + (tab === pluginTabs[pti2].id ? 'is-active' : '') + '" data-plugin-tab="' + pluginTabs[pti2].id + '"></div>';
    }
    // Modules tab
    html += '<div class="nph-ui-tab-panel ' + (tab === 'modules' ? 'is-active' : '') + '">';

    // Error banner (if any modules have errors)
    var totalErrors = (data.errors || []).length;
    if (totalErrors > 0) {
      html += '<div class="nph-ui-alert nph-ui-alert-error" style="margin:8px 20px">'
        + '<span class="nph-ui-alert-icon">&#9888;</span> '
        + '<span>' + totalErrors + ' error' + (totalErrors > 1 ? 's' : '') + ' detected'
        + '<span class="nph-error-expand" data-toggle="nph-error-details"> (show)</span></span>'
        + '</div>';
      html += '<div class="nph-error-details" id="nph-error-details" style="display:none">';
      for (var ei = 0; ei < data.errors.length; ei++) {
        var err = data.errors[ei];
        html += '<div class="nph-error-entry nph-ui-text-xxs nph-ui-text-muted">'
          + '<span class="nph-error-source">' + err.source + '</span>: '
          + '<span class="nph-error-message">' + err.message + '</span>'
          + '</div>';
      }
      html += '</div>';
    }

    // View preferences for the Modules tab, persisted under
    // settings.viewPrefs.modules: { sortField, sortDir, attention }.
    // Always categorized + card view (no group/density prefs). The Available
    // browser was moved out to a dedicated tab owned by the repo module, so the
    // settings Modules tab only shows the installed (grouped) view.
    var modPrefs = (settings.viewPrefs && settings.viewPrefs.modules) || {};
    var MOD_SORT_FIELDS = { name: 1, 'date-added': 1, 'last-seen': 1, category: 1 };
    var modSortField = MOD_SORT_FIELDS[modPrefs.sortField] ? modPrefs.sortField : 'name';
    var modSortDir = modPrefs.sortDir === 'desc' ? 'desc' : 'asc';
    var MOD_FILTERS = { all: 1, enabled: 1, disabled: 1, attention: 1 };
    var modFilter = MOD_FILTERS[modPrefs.filter] ? modPrefs.filter : 'all';

    if (hasModules) {
      html += '<div class="nph-modules-installed">';

      // Controls bar. Search input + filter btn-group + sort field select +
      // direction toggle keep the exact data-* wiring the listeners depend on.
      // Modules are always categorized + card view (no group/density controls).
      function modSortOpt(val, label) {
        return '<option value="' + val + '"' + (modSortField === val ? ' selected' : '') + '>' + label + '</option>';
      }
      function modFilterBtn(val, label, title) {
        return '<button' + (modFilter === val ? ' class="is-active"' : '')
          + ' data-filter-value="' + val + '" type="button"'
          + (title ? ' title="' + title + '"' : '') + '>' + label + '</button>';
      }
      html += '<div class="nph-modules-controls" data-modules-filter="' + modFilter + '"'
        + ' data-modules-sort="' + modSortField + '" data-modules-sortdir="' + modSortDir + '">'
        + '<input data-search="modules" placeholder="Filter by name, tag, or author\u2026" type="text">'
        + '<div class="nph-ui-btn-group">'
        +   modFilterBtn('all', 'All')
        +   modFilterBtn('enabled', 'Enabled')
        +   modFilterBtn('disabled', 'Disabled')
        +   modFilterBtn('attention', 'Attention', 'Modules with an update available, errors, or unmet dependencies')
        + '</div>'
        + '<select class="nph-modules-sort-select" title="Sort by">'
        +   modSortOpt('name', 'Name')
        +   modSortOpt('date-added', 'Date added')
        +   modSortOpt('last-seen', 'Last active')
        +   modSortOpt('category', 'Category')
        + '</select>'
        + '<button type="button" class="nph-ui-btn nph-modules-sortdir" title="Sort direction" data-sortdir="' + modSortDir + '">'
        +   (modSortDir === 'desc' ? '\u2193' : '\u2191')
        + '</button>'
        + '</div>';

      // Installed-id lookup for the dependency view's satisfied/missing state.
      var installedIds = {};
      for (var mii = 0; mii < modules.length; mii++) installedIds[modules[mii].id] = modules[mii];

      // ── Single installed-module card → shared NPH.ui.moduleCard renderer ──
      // Builds a normalized model (resolving dependency state against the
      // installed/enabled set) and delegates markup to the shared component so
      // the Modules and Repository tabs render identical card chrome.
      function renderModuleCard(mod) {
        var deps = [];
        var reqMods = mod.requires && Array.isArray(mod.requires.modules) ? mod.requires.modules : [];
        for (var rdi = 0; rdi < reqMods.length; rdi++) {
          var dep = reqMods[rdi];
          var depId = typeof dep === 'string' ? dep : dep.id;
          var depInstalled = installedIds[depId];
          deps.push({
            id: depId,
            label: depInstalled ? (depInstalled.name || depId) : depId,
            version: typeof dep === 'string' ? null : dep.version,
            ok: !!depInstalled && depInstalled.enabled,
            linkable: !!depInstalled,
          });
        }
        return NPH.ui.moduleCard({
          id: mod.id,
          name: mod.name,
          version: mod.version,
          description: mod.description || '',
          tags: mod.tags || [],
          author: mod.author,
          category: mod.category,
          builtin: mod.builtin,
          enabled: mod.enabled,
          dateAdded: mod.dateAdded,
          lastSeen: mod.lastSeen,
          errors: mod.errors || [],
          depWarnings: mod.depWarnings || [],
          isBrokenCycle: mod.isBrokenCycle,
          isPending: mod.isPending,
          deps: deps,
        }, { mode: 'installed' });
      }

      var gridClass = 'nph-modules-grid';

      {
        // Flat list: a single grid of every installed module card (no
        // category/section grouping). Sorting + filtering operate over this
        // one grid; the controls bar above drives order/visibility.
        html += '<div class="' + gridClass + '">';
        for (var fci = 0; fci < modules.length; fci++) html += renderModuleCard(modules[fci]);
        html += '</div>';
      }

      html += '</div>'; // .nph-modules-installed
    } else {
      html += '<div class="nph-ui-empty">No modules installed. Install helper scripts to see them here.</div>';
    }
    html += '</div>';

    // ── Notifications tab — discoverable home for notification controls ──
    // Surfaces the nph-notifications module config (detector toasts,
    // retention mode + count/age with validation, ephemeral duration) plus a
    // per-source mute list derived from observed log sources, and entry points
    // into the Events history browser. Config reads/writes route through
    // NPH.core.getModuleConfig / setModuleConfigValue so the schema stays the
    // single source of truth; mute enforcement lives in NPH.notify.
    html += '<div class="nph-ui-tab-panel ' + (tab === 'notifications' ? 'is-active' : '') + '">';
    html += renderNotificationsTab();
    html += '</div>';

    // ── Data tab — comprehensive storage manager ──
    // Raw localStorage browser (declared + undeclared), IndexedDB store
    // inspection, size accounting, export-everything bundle, import with
    // preview/dry-run, and guarded clearing. Heavy logic lives in
    // NPH.core.data (zero-DOM); this layer is presentational + wiring.
    html += '<div class="nph-ui-tab-panel ' + (tab === 'data' ? 'is-active' : '') + '">';

    var DATA = (core && core.data) || null;
    if (!DATA) {
      html += '<div class="nph-ui-empty">Data introspection unavailable (core too old).</div>';
    } else {
      var escHtmlD = function (s) {
        return String(s == null ? '' : s)
          .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      };
      var fmtBytes = function (n) {
        if (n == null || isNaN(n)) return '—';
        if (n < 1024) return n + ' B';
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
        return (n / (1024 * 1024)).toFixed(2) + ' MB';
      };

      var lsEntries = DATA.listLocalStorage();
      var lsTotal = 0;
      var undeclaredCount = 0;
      // Largest single consumer (key) for the summary strip.
      var largestKey = null, largestBytes = -1;
      for (var li = 0; li < lsEntries.length; li++) {
        lsTotal += lsEntries[li].bytes;
        if (lsEntries[li].undeclared) undeclaredCount++;
        if (lsEntries[li].bytes > largestBytes) { largestBytes = lsEntries[li].bytes; largestKey = lsEntries[li].key; }
      }
      var storeNames = DATA.getStoreNames();
      var storeOwners = DATA.getStoreOwners();
      var dataRegistry = DATA.getStoreRegistry();

      // Active Data sub-tab, persisted under settings.viewPrefs.data.subtab.
      var dataPrefs = (settings.viewPrefs && settings.viewPrefs.data) || {};
      var dataSubtab = dataPrefs.subtab === 'indexeddb' ? 'indexeddb' : 'localstorage';

      // Build a label for a module owner id (manifest name when installed).
      function ownerLabelFor(id) {
        var m = modules.find(function (x) { return x.id === id; });
        return m ? m.name : id;
      }

      // ─────────────────────────────────────────────────────────────────────
      // Persistent header (above the sub-tabs): summary strip + global tools.
      // These apply regardless of which sub-tab is active, so they live here.
      // ─────────────────────────────────────────────────────────────────────

      // ── Top action bar (global tools) ──
      html += '<div class="nph-data-actions-bar">'
        + '<button class="nph-ui-btn nph-ui-btn-primary" data-action="export-everything" title="Bundle all Local Storage + Database Records into one versioned JSON">Export everything</button>'
        + '<button class="nph-ui-btn" data-action="export-all-data" title="Export all nph:* Local Storage only">Export Local Storage</button>'
        + '<button class="nph-ui-btn" data-action="export-all-idb" title="Export all registered Database Records (IndexedDB stores) only">Export Database Records</button>'
        + '<button class="nph-ui-btn" data-action="import-bundle" title="Import a previously exported bundle (with preview)">Import…</button>'
        + '<button class="nph-ui-btn" data-action="clear-module-history" title="Forget the remembered list of installed modules (keeps your settings; currently-loaded modules stay).">Forget installed modules</button>'
        + '<button class="nph-ui-btn nph-ui-btn-danger" data-action="clear-all-caches" title="Clear declared cache keys">Clear caches</button>'
        + '<button class="nph-ui-btn nph-ui-btn-danger" data-action="factory-reset" title="Wipe ALL NPH data (backup exported first)">Factory reset</button>'
        + '<input type="file" accept="application/json,.json" data-import-file style="display:none">'
        + '</div>';

      // ── Size accounting summary (totals + largest consumer) ──
      html += '<div class="nph-data-summary">'
        + '<span>Local Storage: <b>' + fmtBytes(lsTotal) + '</b> (' + lsEntries.length + ' keys)</span>'
        + '<span>Database Records: <b data-idb-total>…</b> (' + storeNames.length + ' stores)</span>'
        + '<span>Undeclared keys: <b>' + undeclaredCount + '</b></span>'
        + (largestKey ? '<span>Largest: <b class="nph-ui-text-mono" title="' + escHtmlD(largestKey) + '">' + escHtmlD(largestKey) + '</b> (' + fmtBytes(largestBytes) + ')</span>' : '')
        + '</div>';

      // Mount point for the import preview/diff (populated on demand)
      html += '<div data-import-mount></div>';

      // ─────────────────────────────────────────────────────────────────────
      // Nested sub-tabs: localStorage / IndexedDB. Standard nph-ui-tabs
      // styling; active sub-tab persisted in viewPrefs.data.subtab.
      // ─────────────────────────────────────────────────────────────────────
      html += '<div class="nph-ui-tabs nph-data-subtabs" data-data-subtabs>'
        + '<button type="button" class="nph-ui-tab ' + (dataSubtab === 'localstorage' ? 'is-active' : '') + '" data-data-subtab="localstorage">Local Storage (' + lsEntries.length + ')</button>'
        + '<button type="button" class="nph-ui-tab ' + (dataSubtab === 'indexeddb' ? 'is-active' : '') + '" data-data-subtab="indexeddb">Database Records (' + storeNames.length + ')</button>'
        + '</div>';

      // ===================================================================
      // localStorage sub-panel — keys grouped by owning module, search box,
      // lazy/collapsed group bodies. The body HTML for each group is stashed
      // in NPH.__nphDataLazyLS (rendered into the collapse on first expand)
      // so the initial DOM stays light even at 581+ keys.
      // ===================================================================
      function lsKeyRowHtml(ent) {
        var ownerLabel = ent.owner ? escHtmlD(ent.owner) : (ent.undeclared ? 'unknown' : '—');
        var flagHtml = ent.undeclared ? '<span class="nph-ui-badge nph-ui-badge-warn" style="margin-left:6px" title="Not declared by any module manifest — possible storage leak">undeclared</span>' : '';
        var ownerAttr = (ent.owner || (ent.undeclared ? 'unknown' : '')) + '';
        // data-* on the wrapper feed the in-memory search filter.
        return '<div class="nph-data-key-wrap"'
          + ' data-key="' + escHtmlD(ent.key) + '"'
          + ' data-owner="' + escHtmlD(ownerAttr) + '"'
          + ' data-type="' + escHtmlD(ent.type) + '">'
          + '<div class="nph-data-key-row nph-ui-pad">'
          + '<div class="nph-data-key-info">'
          +   '<div class="nph-data-key-label nph-ui-text-mono">' + escHtmlD(ent.key) + flagHtml + '</div>'
          +   '<div class="nph-data-owner">' + ownerLabel + ' · ' + escHtmlD(ent.type) + '</div>'
          + '</div>'
          + '<span class="nph-data-key-meta nph-ui-text-xxs nph-ui-text-muted">' + fmtBytes(ent.bytes) + '</span>'
          + '<div class="nph-data-key-actions">'
          +   '<button class="nph-ui-btn" data-action="view-key" data-data-key="' + escHtmlD(ent.key) + '" title="View JSON">View</button>'
          +   '<button class="nph-ui-btn nph-ui-btn-primary" data-action="export-key" data-data-key="' + escHtmlD(ent.key) + '" title="Export this key">Export</button>'
          +   (ent.isModuleManifest || ent.internal ? '' : '<button class="nph-ui-btn nph-ui-btn-danger" data-action="delete-key" data-data-key="' + escHtmlD(ent.key) + '" title="Delete this key">Delete</button>')
          + '</div>'
          + '</div>'
          + '<div class="nph-data-json nph-ui-infobox nph-ui-text-mono" data-json-for="' + escHtmlD(ent.key) + '" style="display:none"></div>'
          + '</div>';
      }

      // Bucket keys by owning module id. Undeclared keys go into a synthetic
      // '__undeclared' group; internal/manifest keys into '__framework'.
      var lsGroups = {};   // id → { label, bytes, keys: [ent...], undeclared:bool }
      function ensureLsGroup(id, label, isUndeclared) {
        if (!lsGroups[id]) lsGroups[id] = { id: id, label: label, bytes: 0, keys: [], undeclared: !!isUndeclared };
        return lsGroups[id];
      }
      for (var lg = 0; lg < lsEntries.length; lg++) {
        var e2 = lsEntries[lg];
        var g;
        if (e2.undeclared) {
          g = ensureLsGroup('__undeclared', 'Undeclared', true);
        } else if (e2.tracking) {
          // Bare per-activity tracking keys (resolveOwner tracking:true).
          g = ensureLsGroup('__tracking', 'Activities Tracking', false);
        } else if (e2.isModuleManifest) {
          g = ensureLsGroup('__modules', 'Module Data', false);
        } else if (e2.internal || !e2.owners.length) {
          g = ensureLsGroup('__framework', 'Framework', false);
        } else {
          // Primary owner = first declarer.
          var oid0 = e2.owners[0];
          g = ensureLsGroup(oid0, ownerLabelFor(oid0), false);
        }
        g.bytes += e2.bytes;
        g.keys.push(e2);
      }
      // Lazy body store on NPH so the click handler (added later) can inject.
      var lsLazy = (NPH.__nphDataLazyLS = {});

      // Group order: Undeclared first (most actionable) → per-module data
      // groups (by size desc) → Activities Tracking → Module Data → Framework.
      // System groups sort by an explicit rank so the tail stays fixed; the
      // per-module groups (rank 0) fall back to size-descending between them.
      var LS_GROUP_RANK = { '__undeclared': -1, '__tracking': 1, '__modules': 2, '__framework': 3 };
      var lsGroupIds = Object.keys(lsGroups).sort(function (a, b) {
        var ra = LS_GROUP_RANK[a] || 0;
        var rb = LS_GROUP_RANK[b] || 0;
        if (ra !== rb) return ra - rb;
        return lsGroups[b].bytes - lsGroups[a].bytes;
      });

      html += '<div class="nph-data-subpanel ' + (dataSubtab === 'localstorage' ? 'is-active' : '') + '" data-data-subpanel="localstorage">';
      html += '<div class="nph-data-search-bar">'
        + '<input type="text" class="nph-ui-input" data-data-search="localstorage" placeholder="Search keys, owner, or type…">'
        + '<span class="nph-data-search-count" data-data-search-count="localstorage"></span>'
        + '<button class="nph-ui-btn nph-ui-btn-danger" data-action="clear-all-localstorage" title="Remove every nph:* Local Storage key — including settings, theme, module config and bookmarks (Database Records untouched)">Clear all Local Storage</button>'
        + '</div>';
      if (!lsEntries.length) {
        html += '<div class="nph-ui-empty">No nph:* localStorage keys.</div>';
      } else {
        html += '<div class="nph-data-groups" data-data-grouproot="localstorage">';
        for (var lgi = 0; lgi < lsGroupIds.length; lgi++) {
          var gid = lsGroupIds[lgi];
          var grp = lsGroups[gid];
          var collId = 'nphls-' + gid.replace(/[^a-z0-9_]+/gi, '-');
          // Build + stash the body; render it inline only if this section was
          // open before the re-render (preserve expand state), else lazy.
          var bodyHtml = '';
          for (var gk = 0; gk < grp.keys.length; gk++) bodyHtml += lsKeyRowHtml(grp.keys[gk]);
          lsLazy[collId] = bodyHtml;
          var wasOpen = expandedDataModules.has(collId);
          var titleHtml = escHtmlD(grp.label)
            + (grp.undeclared ? ' <span class="nph-ui-badge nph-ui-badge-warn">actionable</span>' : '');
          html += '<div class="nph-data-group' + (grp.undeclared ? ' is-undeclared' : '') + '"'
            + ' data-group-id="' + escHtmlD(gid) + '">'
            + NPH.ui.collapseHTML({
                id: collId,
                title: titleHtml,
                meta: grp.keys.length + ' · ' + fmtBytes(grp.bytes),
                // Lazy: empty until first expand unless restoring an open state.
                body: '<div data-lazy-body="' + collId + '">' + (wasOpen ? bodyHtml : '') + '</div>',
                open: wasOpen,
                headClass: 'nph-collapse-section',
              })
            + '</div>';
        }
        html += '</div>'; // .nph-data-groups
      }

      html += '</div>'; // .nph-data-subpanel localstorage

      // ===================================================================
      // IndexedDB sub-panel — stores grouped by owning module, search box
      // (filters by store + index name). Store inspection controls (browse /
      // page / filter / export / clear) preserved exactly.
      // ===================================================================
      function storeSectionHtml(sname) {
        var sdef = dataRegistry[sname] || {};
        var sowner = storeOwners[sname] ? storeOwners[sname].join(', ') : '—';
        var idxList = (sdef.indexes || []).map(function (ix) {
          return typeof ix === 'string' ? ix : (ix && ix.name) || '';
        }).filter(Boolean);
        var storeBody = ''
          + '<div class="nph-ui-pad nph-ui-text-sm nph-ui-text-muted">'
          +   'Owner: <span style="color:var(--nph-ui-text)">' + escHtmlD(sowner) + '</span>'
          +   ' · keyPath: <span class="nph-ui-text-mono">' + escHtmlD(sdef.keyPath || 'id') + '</span>'
          +   ' · records: <b data-store-count="' + escHtmlD(sname) + '">…</b>'
          +   ' · est. size: <b data-store-size="' + escHtmlD(sname) + '">…</b>'
          +   (idxList.length ? ' · indexes: <span class="nph-ui-text-mono">' + escHtmlD(idxList.join(', ')) + '</span>' : '')
          + '</div>'
          + '<div class="nph-ui-pad">'
          +   '<div class="nph-data-store-controls">'
          +     '<input type="text" class="nph-ui-input" placeholder="Filter (substring of JSON)…" data-store-filter="' + escHtmlD(sname) + '">'
          +     '<button class="nph-ui-btn" data-action="store-prev" data-store="' + escHtmlD(sname) + '">Prev</button>'
          +     '<button class="nph-ui-btn" data-action="store-next" data-store="' + escHtmlD(sname) + '">Next</button>'
          +     '<span class="nph-data-pageinfo" data-store-page="' + escHtmlD(sname) + '"></span>'
          +   '</div>'
          +   '<div class="nph-data-json nph-ui-infobox nph-ui-text-mono" data-store-records="' + escHtmlD(sname) + '" style="display:none"></div>'
          +   '<div class="nph-data-key-actions" style="margin-top:6px">'
          +     '<button class="nph-ui-btn" data-action="store-browse" data-store="' + escHtmlD(sname) + '" title="Load first page">Browse</button>'
          +     '<button class="nph-ui-btn nph-ui-btn-primary" data-action="export-store" data-store="' + escHtmlD(sname) + '" title="Export this store to JSON">Export</button>'
          +     '<button class="nph-ui-btn nph-ui-btn-danger" data-action="clear-store" data-store="' + escHtmlD(sname) + '" title="Clear this store">Clear</button>'
          +   '</div>'
          + '</div>';
        // data-* on the wrapper feed the IDB search filter (store + index names).
        return '<div class="nph-data-key-wrap" data-store-name="' + escHtmlD(sname) + '"'
          + ' data-store-indexes="' + escHtmlD(idxList.join(' ')) + '">'
          + NPH.ui.collapseHTML({
              id: '__nph_store_' + sname,
              title: escHtmlD(sname),
              meta: '',
              body: storeBody,
              open: expandedDataModules.has('__nph_store_' + sname),
              headClass: 'nph-collapse-section',
            })
          + '</div>';
      }

      // Bucket stores by owning module ('__unowned' fallback).
      var idbGroups = {}; // id → { label, names: [] }
      function ensureIdbGroup(id, label) {
        if (!idbGroups[id]) idbGroups[id] = { id: id, label: label, names: [] };
        return idbGroups[id];
      }
      for (var sni = 0; sni < storeNames.length; sni++) {
        var snm = storeNames[sni];
        var owns = storeOwners[snm] || [];
        if (owns.length) ensureIdbGroup(owns[0], ownerLabelFor(owns[0])).names.push(snm);
        else ensureIdbGroup('__unowned', 'Unowned stores').names.push(snm);
      }
      var idbGroupIds = Object.keys(idbGroups).sort(function (a, b) {
        if (a === '__unowned') return 1;
        if (b === '__unowned') return -1;
        return idbGroups[a].label.toLowerCase().localeCompare(idbGroups[b].label.toLowerCase());
      });

      html += '<div class="nph-data-subpanel ' + (dataSubtab === 'indexeddb' ? 'is-active' : '') + '" data-data-subpanel="indexeddb">';
      html += '<div class="nph-data-search-bar">'
        + '<input type="text" class="nph-ui-input" data-data-search="indexeddb" placeholder="Search store or index names…">'
        + '<span class="nph-data-search-count" data-data-search-count="indexeddb"></span>'
        + '<button class="nph-ui-btn nph-ui-btn-danger" data-action="clear-all-indexeddb" title="Clear every registered Database Records store (Local Storage untouched)">Clear all Database Records</button>'
        + '</div>';
      if (!storeNames.length) {
        html += '<div class="nph-ui-empty">No registered IndexedDB stores.</div>';
      } else {
        html += '<div class="nph-data-groups" data-data-grouproot="indexeddb">';
        for (var igi = 0; igi < idbGroupIds.length; igi++) {
          var igid = idbGroupIds[igi];
          var igrp = idbGroups[igid];
          var igColl = 'nphidb-' + igid.replace(/[^a-z0-9_]+/gi, '-');
          var igBody = '';
          for (var gns = 0; gns < igrp.names.length; gns++) igBody += storeSectionHtml(igrp.names[gns]);
          // Any inner store open → keep group open so it stays visible.
          var groupHasOpen = expandedDataModules.has(igColl);
          for (var gns2 = 0; gns2 < igrp.names.length; gns2++) {
            if (expandedDataModules.has('__nph_store_' + igrp.names[gns2])) { groupHasOpen = true; break; }
          }
          html += '<div class="nph-data-group" data-group-id="' + escHtmlD(igid) + '">'
            + NPH.ui.collapseHTML({
                id: igColl,
                title: escHtmlD(igrp.label),
                meta: igrp.names.length + ' store(s)',
                body: igBody,
                open: groupHasOpen,
                headClass: 'nph-collapse-section',
              })
            + '</div>';
        }
        html += '</div>'; // .nph-data-groups
      }
      html += '</div>'; // .nph-data-subpanel indexeddb
    }
    html += '</div>';

    // Appearance tab
    html += '<div class="nph-ui-tab-panel ' + (tab === 'appearance' ? 'is-active' : '') + '">';

    // Preset Settings section — preset picker, Update/New/Remove, and
    // Theme Aware toggle all share one row. Buttons that can't apply to
    // the current preset (Update / Remove on built-ins) render disabled
    // rather than hidden so the row stays a stable shape.
    var allPresets = TB.listAllPresets();
    var activeThemeId = TB.getPreset(settings.theme) ? settings.theme : 'light';
    var activePreset = TB.getPreset(activeThemeId);
    var activeIsBuiltin = !!(activePreset && activePreset.builtin);
    var presetThemeAware = activePreset && activePreset.themeAware !== false; // default true on legacy presets without the flag
    var hasVarOverride = settings.varOverrides && Object.keys(settings.varOverrides).length > 0;
    var hasThemeAwareDelta = !!settings.autoDetectTheme !== presetThemeAware;
    var hasPendingChange = hasVarOverride || hasThemeAwareDelta;
    var canUpdate = !activeIsBuiltin && hasPendingChange;
    var canRemove = !activeIsBuiltin;

    var themeBody = '<div class="nph-preset-row">'
      + '<select id="nph-theme-select" class="nph-ui-select nph-theme-select"'
      + ' aria-label="Preset">';
    for (var pi = 0; pi < allPresets.length; pi++) {
      var p = allPresets[pi];
      var isActive = activeThemeId === p.id;
      // When the user has any overrides, the active preset reads as
      // "Custom · X" in the dropdown to signal divergence. Picking another
      // option clears overrides, so the prefix disappears.
      var optLabel = (isActive && hasPendingChange) ? 'Custom · ' + p.label : p.label;
      themeBody += '<option value="' + p.id + '"' + (isActive ? ' selected' : '') + '>'
        + optLabel + '</option>';
    }
    themeBody += '</select>'
      + '<button class="nph-ui-btn" data-preset-action="update"'
      + (canUpdate ? '' : ' disabled')
      + ' title="' + (activeIsBuiltin
          ? 'Built-in presets are locked. Use New to save your customisation.'
          : (hasPendingChange ? 'Overwrite this preset with the current customisation'
                              : 'No pending overrides to fold in'))
      + '">Update</button>'
      + '<button class="nph-ui-btn nph-ui-btn-primary" data-preset-action="new"'
      + ' title="Snapshot current customisation as a new preset">New</button>'
      + '<button class="nph-ui-btn nph-ui-btn-danger" data-preset-action="remove"'
      + (canRemove ? '' : ' disabled')
      + ' title="' + (activeIsBuiltin
          ? 'Built-in presets cannot be removed.'
          : 'Remove this user preset')
      + '">Remove</button>'
      + '</div>';
    // Sticky banner. Not a collapsible — Preset Settings is always visible
    // at the top of the Appearance tab; the colour-group collapsibles
    // below scroll independently underneath it.
    html += '<div class="nph-appearance-sticky nph-ui-pad">'
      + themeBody
      + '</div>';
    html += '<div class="nph-appearance-groups">';

    // Override rows. Each input is pre-populated with the current effective
    // value (override -> auto-detect -> preset diff -> baseline) so users see
    // what they're editing. Size knobs are guarded number steppers; colour
    // knobs use the native picker with a text fallback for gradient/named
    // values. Resetting a single prop just clears its override — auto-detect
    // / preset cascade reasserts itself.
    var overrides = settings.varOverrides || {};
    var rootCs = getComputedStyle(document.documentElement);
    function effectiveValue(prop) {
      var override = overrides[prop];
      if (override) return override;
      var computed = rootCs.getPropertyValue(prop).trim();
      return computed || '';
    }
    function colorToHex(c) {
      if (!c) return null;
      c = c.trim();
      if (/^#[0-9a-f]{6}$/i.test(c)) return c.toLowerCase();
      var m3 = c.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
      if (m3) return ('#' + m3[1] + m3[1] + m3[2] + m3[2] + m3[3] + m3[3]).toLowerCase();
      var rgb = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
      if (rgb) {
        var hx = function (n) { var h = parseInt(n,10).toString(16); return h.length<2 ? '0'+h : h; };
        return '#' + hx(rgb[1]) + hx(rgb[2]) + hx(rgb[3]);
      }
      return null;
    }
    // Strip the `url(...)` wrapper (with or without quotes) so the input shows
    // the raw href the user can edit. Returns the input untouched if it doesn't
    // look wrapped — handles already-bare URLs the same way.
    function unwrapCssUrl(v) {
      if (!v) return '';
      var m = String(v).trim().match(/^url\(\s*(['"]?)(.*?)\1\s*\)$/i);
      return m ? m[2] : v;
    }
    // Re-wrap on commit so the stored override is a valid CSS background-image
    // value. Empty stays empty (commitOverride treats that as "clear").
    function wrapCssUrl(v) {
      if (!v) return '';
      var trimmed = String(v).trim();
      if (!trimmed) return '';
      if (/^url\(/i.test(trimmed)) return trimmed;
      return 'url("' + trimmed.replace(/"/g, '\\"') + '")';
    }
    // Built-in groups + any module-registered appearance groups.
    var appearanceGroups = (typeof TB.getAppearanceGroups === 'function') ? TB.getAppearanceGroups() : TB.VAR_GROUPS;
    for (var gi = 0; gi < appearanceGroups.length; gi++) {
      var group = appearanceGroups[gi];
      var groupBody = '';
      var groupOverrideCount = 0;
      // The Theme group hosts the Theme Aware toggle at the top of its body —
      // it's the switch that decides whether the chrome colours below get
      // overwritten by detection from Neopets's own page chrome. Treated
      // like any other pending override: a divergence from the active
      // preset's themeAware flag flags the row as overridden and counts
      // toward the group's override badge.
      if (group.title === 'Theme') {
        var awareRowClass = 'nph-config-row nph-ui-pad nph-var-row'
          + (hasThemeAwareDelta ? ' is-overridden' : '');
        if (hasThemeAwareDelta) groupOverrideCount++;
        groupBody += '<div class="' + awareRowClass + '" data-key="autoDetectTheme">'
          + '<div class="nph-var-label-stack">'
          + '<label for="nph-auto-detect-theme">Theme aware</label>'
          + '<div class="nph-var-hint">Automatically detect and match the active Neopets theme</div>'
          + '</div>'
          + '<input type="checkbox" id="nph-auto-detect-theme" class="nph-auto-detect-toggle"'
          + (settings.autoDetectTheme ? ' checked' : '') + '>'
          + '<button class="nph-var-reset ' + (hasThemeAwareDelta ? 'has-override' : '') + '"'
          + ' data-key="autoDetectTheme" title="Reset to preset default" aria-label="Reset">↺</button>'
          + '</div>';
      }
      for (var vi = 0; vi < group.vars.length; vi++) {
        var vd = group.vars[vi];
        var currentVal = effectiveValue(vd.prop) || vd.default || '';
        var overrideVal = overrides[vd.prop] || '';
        var hasOverride = !!overrideVal;
        if (hasOverride) groupOverrideCount++;
        var rowClass = 'nph-config-row nph-ui-pad nph-var-row' + (hasOverride ? ' is-overridden' : '');
        var hintHtml = vd.hint ? '<div class="nph-var-hint">' + vd.hint + '</div>' : '';
        var inputHtml;
        if (vd.type === 'size') {
          var num = parseInt(currentVal, 10);
          if (isNaN(num)) num = vd.min || 0;
          if (num < vd.min) num = vd.min;
          if (num > vd.max) num = vd.max;
          // Shared NPH.ui stepper with −/+ buttons. (Native spinners are hidden
          // by the component, so showButtons must be true or there are no
          // controls.) The live-preview handler below targets
          // .nph-ui-stepper-input and reads data-var / data-unit, stamped via dataset.
          inputHtml = NPH.ui.stepperHTML({
            value: num,
            min: vd.min,
            max: vd.max,
            step: vd.step || 1,
            unit: vd.unit || 'px',
            showButtons: true,
            width: 56,
            ariaLabel: vd.label,
            dataset: { 'data-var': vd.prop },
          });
        } else if (vd.type === 'color') {
          var hexFromEffective = colorToHex(currentVal);
          var picker = hexFromEffective
            ? '<input type="color" class="nph-var-color" value="' + hexFromEffective + '" data-var="' + vd.prop + '">'
            : '';
          inputHtml = picker
            + '<input type="text" class="nph-var-text nph-ui-text-mono" value="' + currentVal + '" data-var="' + vd.prop + '" style="width:' + (hexFromEffective ? '90' : '160') + 'px">';
        } else if (vd.type === 'url') {
          // Display the raw URL, but mark the input so the commit handler
          // re-wraps it as url("...") before storing.
          inputHtml = '<input type="text" class="nph-var-text nph-ui-text-mono" value="' + unwrapCssUrl(currentVal) + '" data-var="' + vd.prop + '" data-css-url="1">';
        } else {
          inputHtml = '<input type="text" class="nph-var-text nph-ui-text-mono" value="' + currentVal + '" data-var="' + vd.prop + '">';
        }
        groupBody += '<div class="' + rowClass + '" data-var="' + vd.prop + '">'
          + '<div class="nph-var-label-stack">'
          + '<label>' + vd.label + '</label>'
          + hintHtml
          + '</div>'
          + inputHtml
          + '<button class="nph-var-reset ' + (hasOverride ? 'has-override' : '') + '" data-var="' + vd.prop + '" title="Reset to default" aria-label="Reset">\u21BA</button>'
          + '</div>';
      }
      var groupMeta = groupOverrideCount > 0 ? groupOverrideCount + ' override' + (groupOverrideCount > 1 ? 's' : '') : '';
      html += NPH.ui.collapseHTML({ id: 'app-' + group.title.toLowerCase().replace(/\s+/g, '-'), title: group.title, meta: groupMeta, body: groupBody, open: false, headClass: 'nph-collapse-section' });
    }

    // Site Modifications — opt-in page tweaks (hide elements, override clicks).
    var siteMods = (NPH.ui && NPH.ui.getSiteMods) ? NPH.ui.getSiteMods() : [];
    if (siteMods.length) {
      var smState = settings.siteMods || {};
      var smBody = '';
      for (var smi = 0; smi < siteMods.length; smi++) {
        var sm = siteMods[smi];
        var smOn = (smState[sm.id] !== undefined) ? !!smState[sm.id] : sm.default;
        smBody += '<div class="nph-config-row nph-ui-pad nph-var-row" data-site-mod="' + sm.id + '">'
          + '<div class="nph-var-label-stack">'
          + '<label>' + sm.label + '</label>'
          + (sm.hint ? '<div class="nph-var-hint">' + sm.hint + '</div>' : '')
          + '</div>'
          + '<input type="checkbox" class="nph-site-mod-toggle" data-site-mod="' + sm.id + '"' + (smOn ? ' checked' : '') + '>'
          + '</div>';
      }
      html += NPH.ui.collapseHTML({ id: 'app-site-modifications', title: 'Site Modifications', body: smBody, open: false, headClass: 'nph-collapse-section' });
    }

    // (Component colour tokens removed — colours come from the active preset
    // and the auto-detect layer; per-prop user overrides still win via the
    // cascade in applyTheme, so customising one colour is done by setting it
    // in localStorage's nph:settings.varOverrides directly for now.)

    // Custom CSS section
    var cssBody = '<textarea class="nph-ui-textarea nph-ui-textarea-code" placeholder="/* Override any style */&#10;#nph-menu {&#10;  top: 40%;&#10;}">' + (settings.customCSS || '') + '</textarea>'
      + '<div class="nph-ui-text-xxs nph-ui-text-dim" style="margin-top:4px">Target #nph-menu, .nph-link, .nph-ui-collapse-header.nph-collapse-section, .nph-flyout, etc.</div>';
    html += NPH.ui.collapseHTML({ id: 'app-css', title: 'Custom CSS', body: cssBody, open: !!(settings.customCSS), headClass: 'nph-collapse-section', bodyClass: 'nph-ui-pad' });
    html += '</div>'; // end .nph-appearance-groups

    html += '</div>';

    html += '</div>'; // end body
    html += '</div>'; // end nph-browse-content
    win.setContent(html);
    panel = win.bodyEl;

    // Restore scroll position
    var newBody = panel.querySelector('.nph-settings-body');
    if (newBody) newBody.scrollTop = savedScroll;

    // Render plugin tab contents into their containers
    for (var pti3 = 0; pti3 < pluginTabs.length; pti3++) {
      var ptab = pluginTabs[pti3];
      var ptContainer = panel.querySelector('[data-plugin-tab="' + ptab.id + '"]');
      if (ptContainer && ptab.render) {
        try { ptab.render(ptContainer, data); }
        catch (e) { NPH.logError('settingsTab:' + ptab.id + ':render', e); }
      }
    }

    // Bind plugin tab events
    for (var pti4 = 0; pti4 < pluginTabs.length; pti4++) {
      var ptab2 = pluginTabs[pti4];
      var ptContainer2 = panel.querySelector('[data-plugin-tab="' + ptab2.id + '"]');
      if (ptContainer2 && ptab2.bind) {
        try { ptab2.bind(ptContainer2, data); }
        catch (e) { NPH.logError('settingsTab:' + ptab2.id + ':bind', e); }
      }
    }

    // Bind events
    panel.querySelectorAll('.nph-browse-content > .nph-ui-tabs > .nph-ui-tab[data-tab]').forEach(function (tabEl) {
      tabEl.addEventListener('click', function () { TB._settingsTab = tabEl.dataset.tab; core.requestRenderSettings(); });
    });

    // ── Notifications tab wiring ──
    // Config inputs write straight to the nph-notifications module config via
    // setModuleConfigValue (schema owns defaults). Number inputs clamp to
    // their declared min/max so a bad value never reaches the pruner.
    // Retention select toggles the count/age rows in place. Mute toggles flip
    // a key in the mutedSources map. History actions call the existing
    // core.clearNotifications / TB.openEvents APIs.
    function notifClampNumber(input) {
      var min = input.min !== '' ? Number(input.min) : -Infinity;
      var max = input.max !== '' ? Number(input.max) : Infinity;
      var v = Number(input.value);
      if (isNaN(v)) return null;
      if (v < min) v = min;
      if (v > max) v = max;
      input.value = String(v);
      return v;
    }
    panel.querySelectorAll('[data-notif-cfg]').forEach(function (input) {
      var type = input.dataset.notifType;
      var key = input.dataset.notifCfg;
      var evType = (type === 'toggle' || type === 'select') ? 'change' : 'input';
      var debounce;
      input.addEventListener(evType, function () {
        var commit = function () {
          var val;
          if (type === 'toggle') val = input.checked;
          else if (type === 'number') {
            val = notifClampNumber(input);
            if (val === null) return; // empty/invalid — wait for a real value
          } else val = input.value;
          core.setModuleConfigValue(NOTIF_MODULE_ID, key, val);
          // Retention mode toggles which number row is visible.
          if (key === 'retention') {
            var nPanel = input.closest('.nph-ui-tab-panel');
            if (nPanel) nPanel.querySelectorAll('[data-notif-show-when]').forEach(function (row) {
              row.style.display = (row.dataset.notifShowWhen === val) ? '' : 'none';
            });
          }
        };
        clearTimeout(debounce);
        debounce = setTimeout(commit, (type === 'number') ? 300 : 0);
      });
      // Re-clamp on blur so a left-out-of-range value snaps even without a
      // further keystroke.
      if (type === 'number') {
        input.addEventListener('blur', function () {
          var v = notifClampNumber(input);
          if (v !== null) core.setModuleConfigValue(NOTIF_MODULE_ID, key, v);
        });
      }
    });
    panel.querySelectorAll('[data-notif-mute]').forEach(function (input) {
      input.addEventListener('change', function () {
        var src = input.dataset.notifMute;
        var cfg = core.getModuleConfig(NOTIF_MODULE_ID) || {};
        var muted = (cfg.mutedSources && typeof cfg.mutedSources === 'object')
          ? Object.assign({}, cfg.mutedSources) : {};
        if (input.checked) muted[src] = true;
        else delete muted[src];
        core.setModuleConfigValue(NOTIF_MODULE_ID, 'mutedSources', muted);
      });
    });
    panel.querySelectorAll('[data-notif-action]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var action = btn.dataset.notifAction;
        if (action === 'history') {
          if (TB.openEvents) TB.openEvents();
        } else if (action === 'clear') {
          if (!confirm('Clear all notification history? This cannot be undone.')) return;
          if (core.clearNotifications) core.clearNotifications();
        } else if (action === 'clear-keep-sticky') {
          if (core.clearNotifications) core.clearNotifications({ keepSticky: true });
        }
      });
    });
    // Re-evaluate every card's "Requires" dependency rows against the CURRENT
    // enabled state (cards keep data-enabled in sync on toggle). Purely
    // surgical: flips the ✓/✗ glyph + ok/missing colour on installed-dep rows
    // and the card's data-attention — never re-renders, so collapse + scroll
    // state survive. Version mismatches aren't recomputed here (they refresh on
    // reload); satisfied == installed && enabled, matching the render.
    function refreshModuleDeps() {
      var enabledMap = {};
      // Scope to installed cards only — the Repository (catalog) tab reuses
      // .nph-module-card but has no toggles/deps and must stay untouched.
      panel.querySelectorAll('.nph-modules-installed .nph-module-card[data-module]').forEach(function (c) {
        enabledMap[c.dataset.module] = c.dataset.enabled === 'true';
      });
      panel.querySelectorAll('.nph-modules-installed .nph-module-card').forEach(function (card) {
        card.querySelectorAll('.nph-module-dep').forEach(function (dep) {
          var link = dep.querySelector('[data-dep-link]');
          if (!link) return; // not-installed dependency — always missing, unchanged
          var ok = enabledMap[link.dataset.depLink] === true;
          dep.classList.toggle('nph-module-dep-ok', ok);
          dep.classList.toggle('nph-module-dep-missing', !ok);
          // Leading text node is the "✓ " / "✗ " glyph.
          if (dep.firstChild && dep.firstChild.nodeType === 3) {
            dep.firstChild.nodeValue = ok ? '✓ ' : '✗ ';
          }
        });
        // The red ✗ row is the visual cue; also keep data-attention in sync so
        // the "Needs attention" filter stays correct (preserve error-driven
        // attention — only the dependency contribution is recomputed live).
        var hasMissing = !!card.querySelector('.nph-module-dep.nph-module-dep-missing');
        var hasError = !!card.querySelector('.nph-badge-error');
        card.dataset.attention = (hasError || hasMissing) ? 'true' : 'false';
      });
    }
    panel.querySelectorAll('.nph-modules-installed [data-module-toggle]').forEach(function (input) {
      input.addEventListener('change', function (e) {
        e.stopPropagation();
        var id = input.dataset.moduleToggle;
        core.toggleModule(id, input.checked);
        // Sync this card's data-enabled so the dep re-eval + active filter see it.
        var card = panel.querySelector('.nph-modules-installed .nph-module-card[data-module="' + id + '"]');
        if (card) card.dataset.enabled = input.checked ? 'true' : 'false';
        refreshModuleDeps();
        applyModulesView(panel);
      });
    });
    // Module row click → open config panel (installed cards only; the catalog
    // tab wires its own click → detail window).
    panel.querySelectorAll('.nph-modules-installed .nph-module-card').forEach(function (row) {
      row.addEventListener('click', function (e) {
        if (e.target.closest('.nph-module-check')) return;
        TB.openModuleConfig(row.dataset.module);
      });
    });
    // Error details toggle
    panel.querySelectorAll('.nph-error-expand').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = panel.querySelector('#nph-error-details');
        if (!target) return;
        var isOpen = target.style.display !== 'none';
        target.style.display = isOpen ? 'none' : '';
        btn.textContent = isOpen ? ' (show)' : ' (hide)';
      });
    });
    var themeSelect = panel.querySelector('.nph-theme-select');
    if (themeSelect) {
      themeSelect.addEventListener('change', function () {
        var newId = themeSelect.value;
        core.setSetting('theme', newId);
        core.setSetting('varOverrides', {});
        // Switching preset inherits the new preset's themeAware setting —
        // each preset can ship its intended auto-detect default, and a
        // switch reflects that default in the active state.
        var newPreset = TB.getPreset(newId);
        if (newPreset) {
          core.setSetting('autoDetectTheme', newPreset.themeAware !== false);
        }
        var s = core.getSettings();
        TB.applyTheme(s.theme, s.varOverrides);
        core.requestRenderSettings();
      });
    }

    // Preset action buttons (Update / New / Remove). Each snapshots /
    // mutates user presets via TB.* helpers, then re-renders so the
    // dropdown and Custom prefix reflect the new state. Save / Update fold
    // both the colour overrides AND the current autoDetectTheme setting
    // into the saved preset.
    panel.querySelectorAll('[data-preset-action]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var action = btn.dataset.presetAction;
        var s = core.getSettings();
        var presetId = s.theme;
        var overrides = s.varOverrides || {};
        var themeAware = !!s.autoDetectTheme;
        if (action === 'update') {
          if (!TB.updatePreset(presetId, presetId, overrides, themeAware)) return;
          // The user preset now subsumes the overrides — clear them so the
          // "Custom · " prefix goes away and the picker shows a clean state.
          core.setSetting('varOverrides', {});
          var s2 = core.getSettings();
          TB.applyTheme(s2.theme, s2.varOverrides);
          core.requestRenderSettings();
        } else if (action === 'new') {
          var name = prompt('Name for the new preset:', '');
          if (!name || !name.trim()) return;
          var newId = TB.savePresetAs(name.trim(), presetId, overrides, themeAware);
          core.setSetting('theme', newId);
          core.setSetting('varOverrides', {});
          var s3 = core.getSettings();
          TB.applyTheme(s3.theme, s3.varOverrides);
          core.requestRenderSettings();
        } else if (action === 'remove') {
          var preset = TB.getPreset(presetId);
          var label = preset ? preset.label : presetId;
          if (!confirm('Remove preset "' + label + '"? This cannot be undone.')) return;
          if (!TB.deleteUserPreset(presetId)) return;
          // Fall back to the default built-in. Keep overrides intact so
          // the customisation isn't lost on accidental removal.
          core.setSetting('theme', 'light');
          var s4 = core.getSettings();
          TB.applyTheme(s4.theme, s4.varOverrides);
          core.requestRenderSettings();
        }
      });
    });
    var autoDetectToggle = panel.querySelector('.nph-auto-detect-toggle');
    if (autoDetectToggle) {
      autoDetectToggle.addEventListener('change', function () {
        core.setSetting('autoDetectTheme', autoDetectToggle.checked);
        var s = core.getSettings();
        // Always re-apply so toggling OFF removes any inline detected vars
        // and lets the preset baseline cascade back through.
        TB.applyTheme(s.theme, s.varOverrides);
        // Toggling ON: one-shot sample of the current page chrome. If we're
        // not on the settings page the chrome won't change under us anyway,
        // so no observer or retry loop is needed — the sample either lands
        // or silently keeps the previous detection.
        if (autoDetectToggle.checked && typeof TB.refreshAutoDetect === 'function') {
          TB.refreshAutoDetect();
        }
        // Surgical update (like the var-reset path): no full re-render, so the
        // open/closed accordion + scroll position survive. Theme detection may
        // have rewritten the chrome colour vars — refresh every var-row input —
        // then update the Theme-aware row's override state + the group badge,
        // and the preset dropdown's Custom prefix.
        refreshAllVarRows();
        updateThemeAwareRow();
        updateCustomPrefix();
      });
    }

    // Site Modifications toggles — persist enabled state + (re)apply. No
    // re-render needed: CSS mods inject immediately; JS mods read live state.
    panel.querySelectorAll('.nph-site-mod-toggle').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var s = core.getSettings();
        var sm = Object.assign({}, s.siteMods || {});
        sm[cb.dataset.siteMod] = cb.checked;
        core.setSetting('siteMods', sm);
        if (NPH.ui.applySiteMods) NPH.ui.applySiteMods();
      });
    });

    // Re-read the cascade into every CSS-var row input (steppers / colour /
    // text) without re-rendering. Used after a theme-detect toggle that may
    // shift many chrome colours at once.
    function refreshAllVarRows() {
      panel.querySelectorAll('.nph-var-row[data-var]').forEach(function (row) {
        var prop = row.getAttribute('data-var');
        if (prop) refreshRowValue(prop);
      });
    }
    // Recompute the Theme-aware row's "overridden" state (its default is the
    // active preset's themeAware flag) and reflect it on the row class, the
    // reset button, and the Theme group's override-count badge — mirroring
    // what a full re-render would have produced.
    function updateThemeAwareRow() {
      var row = panel.querySelector('.nph-var-row[data-key="autoDetectTheme"]');
      if (!row) return;
      var s = core.getSettings();
      var preset = TB.getPreset(s.theme);
      var presetAware = !(preset && preset.themeAware === false);
      var delta = !!s.autoDetectTheme !== presetAware;
      row.classList.toggle('is-overridden', delta);
      var resetBtn = row.querySelector('.nph-var-reset[data-key="autoDetectTheme"]');
      if (resetBtn) resetBtn.classList.toggle('has-override', delta);
      // Update the enclosing Theme group's override-count meta in place.
      var collapse = row.closest('.nph-ui-collapse');
      var metaEl = collapse && collapse.querySelector('.nph-ui-collapse-header > .nph-ui-collapse-meta');
      if (metaEl) {
        var count = collapse.querySelectorAll('.nph-var-row.is-overridden').length;
        metaEl.textContent = count > 0 ? count + ' override' + (count > 1 ? 's' : '') : '';
      }
    }
    // Patch the preset dropdown's "Custom · " prefix in place rather than
    // re-rendering the panel. Setter/clearer code below uses this.
    function updateCustomPrefix() {
      var sel = panel.querySelector('.nph-theme-select');
      if (!sel) return;
      var presetId = sel.value;
      var preset = TB.getPreset(presetId);
      if (!preset) return;
      var hasAny = Object.keys(core.getSettings().varOverrides || {}).length > 0;
      var activeOpt = sel.querySelector('option[value="' + presetId + '"]');
      if (activeOpt) {
        activeOpt.textContent = hasAny ? 'Custom · ' + preset.label : preset.label;
      }
    }
    // After a reset, the row's stored override is gone — the input still
    // shows the override value. Patch it to whatever the cascade now resolves
    // to (auto-detect / preset diff / palette baseline).
    function refreshRowValue(prop) {
      var row = panel.querySelector('.nph-var-row[data-var="' + prop + '"]');
      if (!row) return;
      var effective = getComputedStyle(document.documentElement).getPropertyValue(prop).trim();
      var stepInput = row.querySelector('.nph-ui-stepper-input');
      var textInput = row.querySelector('input.nph-var-text');
      var colorInput = row.querySelector('input.nph-var-color');
      if (stepInput) {
        var n = parseInt(effective, 10);
        if (!isNaN(n)) {
          stepInput.value = String(n);
          // The value changed under the stepper's feet — re-evaluate its −/+
          // disabled state so a button that was disabled at a limit re-enables
          // when the default isn't at that limit (and vice-versa).
          if (NPH.ui && typeof NPH.ui.syncStepper === 'function') NPH.ui.syncStepper(stepInput);
        }
      }
      if (textInput) {
        textInput.value = textInput.dataset.cssUrl === '1' ? unwrapCssUrl(effective) : effective;
      }
      if (colorInput) {
        var hex = (typeof colorToHex === 'function') ? colorToHex(effective) : null;
        if (hex) colorInput.value = hex;
      }
    }
    // Shared "apply or clear" routine — used by all three input variants.
    // No re-render: just inline-update the row class, the reset button, and
    // the dropdown's custom-prefix. Keeps input focus + accordion state
    // intact while the user is mid-edit.
    function commitOverride(prop, val) {
      var row = panel.querySelector('.nph-var-row[data-var="' + prop + '"]');
      var resetBtn = row && row.querySelector('.nph-var-reset');
      if (!val) {
        core.deleteVarOverride(prop);
        // Remove the inline property we set on :root while editing — otherwise
        // the stale inline value lingers, the cascade never falls back to the
        // theme/preset default, and refreshRowValue re-reads the old value.
        document.documentElement.style.removeProperty(prop);
        var s = core.getSettings();
        TB.applyTheme(s.theme, s.varOverrides);
      } else {
        core.setVarOverride(prop, val);
        document.documentElement.style.setProperty(prop, val);
      }
      if (row) row.classList.toggle('is-overridden', !!val);
      if (resetBtn) resetBtn.classList.toggle('has-override', !!val);
      updateCustomPrefix();
    }
    // Free-form text inputs (Shadow, fallback for non-hex colour values, URL).
    panel.querySelectorAll('input.nph-var-text').forEach(function (input) {
      var debounce;
      input.addEventListener('input', function () {
        clearTimeout(debounce);
        debounce = setTimeout(function () {
          var prop = input.dataset.var;
          var val = input.value.trim();
          if (input.dataset.cssUrl === '1') val = wrapCssUrl(val);
          commitOverride(prop, val);
        }, 300);
      });
    });
    // Number steppers (radius + font sizes). The shared NPH.ui stepper owns
    // clamping to the declared min/max (so users can't lock themselves out by
    // typing 0 / 9999) and guarantees a finite value; we debounce the commit
    // and append the unit before storing for the live preview.
    var stepDebounce;
    NPH.ui.bindSteppers(panel, function (_id, value, input) {
      var prop = input.dataset.var;
      var unit = input.dataset.unit || 'px';
      clearTimeout(stepDebounce);
      stepDebounce = setTimeout(function () {
        commitOverride(prop, value + unit);
      }, 200);
    });
    // Native colour pickers. Mirror the value into the sibling text input
    // so the hex stays in sync.
    panel.querySelectorAll('input.nph-var-color').forEach(function (input) {
      input.addEventListener('input', function () {
        var prop = input.dataset.var;
        var hex = input.value;
        var row = input.closest('.nph-var-row');
        var textInput = row && row.querySelector('.nph-var-text');
        if (textInput) textInput.value = hex;
        commitOverride(prop, hex);
      });
    });
    panel.querySelectorAll('.nph-var-reset').forEach(function (btn) {
      btn.addEventListener('click', function () {
        // The Theme aware row isn't a CSS-var override — it's a top-level
        // setting whose "default" is the active preset's themeAware flag.
        // Reset means: snap autoDetectTheme back to that preset default,
        // re-apply, and re-render so the row's override class + the dropdown
        // Custom prefix update together.
        if (btn.dataset.key === 'autoDetectTheme') {
          var s = core.getSettings();
          var preset = TB.getPreset(s.theme);
          var presetDefault = preset && preset.themeAware !== false;
          core.setSetting('autoDetectTheme', presetDefault);
          var s2 = core.getSettings();
          TB.applyTheme(s2.theme, s2.varOverrides);
          if (presetDefault && typeof TB.refreshAutoDetect === 'function') {
            TB.refreshAutoDetect();
          }
          core.requestRenderSettings();
          return;
        }
        var prop = btn.dataset.var;
        commitOverride(prop, '');
        // Patch just this row's input to the newly-resolved cascade value
        // (auto-detect / preset / baseline). Avoids the full panel re-render
        // that would wipe scroll position and collapsed-section state.
        refreshRowValue(prop);
      });
    });
    var textarea = panel.querySelector('.nph-ui-textarea-code');
    if (textarea) {
      var debounceTimer;
      textarea.addEventListener('input', function () {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(function () {
          core.setSetting('customCSS', textarea.value);
          TB.applyCustomCSS(textarea.value);
        }, 400);
      });
    }
    // ── Modules view: combined search + enable/disable chips + sort +
    //    attention filter + per-group visibility/counts ──
    // Filtering hides individual cards via display:none. Sorting reorders
    // cards WITHIN each grid (one grid in flat mode, one per group in grouped
    // mode), so grouped cards never jump out of their section. Empty groups
    // collapse-hide and their live count reflects visible cards.
    function moduleCardMatches(row, query, filterMode) {
      var enabled = row.dataset.enabled === 'true';
      if (filterMode === 'enabled' && !enabled) return false;
      if (filterMode === 'disabled' && enabled) return false;
      if (filterMode === 'attention') {
        // Attention = an update is available (the repo module reveals the
        // update button) OR the card has errors / unmet dependencies.
        var badge = row.querySelector('[data-update-badge]');
        var hasUpdate = !!(badge && badge.style.display !== 'none');
        if (row.dataset.attention !== 'true' && !hasUpdate) return false;
      }
      if (!query) return true;
      // Search matches name + tags + author.
      var name = (row.dataset.name || '').toLowerCase();
      var tags = (row.dataset.tags || '').toLowerCase();
      var author = (row.dataset.author || '').toLowerCase();
      return name.indexOf(query) !== -1 || tags.indexOf(query) !== -1 || author.indexOf(query) !== -1;
    }
    // Compare two cards by field, ascending; the caller negates for 'desc'.
    function compareModuleField(a, b, field) {
      if (field === 'date-added') return (+a.dataset.dateAdded || 0) - (+b.dataset.dateAdded || 0);
      if (field === 'last-seen') return (+a.dataset.lastSeen || 0) - (+b.dataset.lastSeen || 0);
      if (field === 'category') {
        var ca = (a.dataset.category || '').toLowerCase();
        var cb = (b.dataset.category || '').toLowerCase();
        if (ca !== cb) return ca.localeCompare(cb);
      }
      // 'name' field, and tiebreaker for category.
      return (a.dataset.name || '').toLowerCase().localeCompare((b.dataset.name || '').toLowerCase());
    }
    function sortModuleGrid(grid, field, dir) {
      var sign = dir === 'desc' ? -1 : 1;
      var rows = Array.prototype.slice.call(grid.querySelectorAll('.nph-module-card'));
      rows.sort(function (a, b) {
        return sign * compareModuleField(a, b, field);
      });
      rows.forEach(function (row) { grid.appendChild(row); });
    }
    function applyModulesView(panel) {
      var controls = panel.querySelector('.nph-modules-controls');
      if (!controls) return;
      var searchInput = controls.querySelector('input[data-search="modules"]');
      var query = searchInput ? searchInput.value.toLowerCase().trim() : '';
      var filterMode = controls.dataset.modulesFilter || 'all';
      var sortField = controls.dataset.modulesSort || 'name';
      var sortDir = controls.dataset.modulesSortdir === 'desc' ? 'desc' : 'asc';

      // Visibility pass (every card in the flat grid).
      panel.querySelectorAll('.nph-modules-installed .nph-module-card').forEach(function (row) {
        row.style.display = moduleCardMatches(row, query, filterMode) ? '' : 'none';
      });

      // Sort pass — single flat grid.
      panel.querySelectorAll('.nph-modules-installed .nph-modules-grid').forEach(function (grid) {
        sortModuleGrid(grid, sortField, sortDir);
      });
    }

    // ── Search filtering (items + modules) ──
    panel.querySelectorAll('input[data-search]').forEach(function (input) {
      input.addEventListener('input', function () {
        var query = input.value.toLowerCase().trim();
        var target = input.dataset.search; // 'items' or 'modules'
        if (target === 'items') {
          panel.querySelectorAll('.nph-items-row').forEach(function (row) {
            var label = (row.querySelector('.nph-items-row-label') || {}).textContent || '';
            row.style.display = (!query || label.toLowerCase().indexOf(query) !== -1) ? '' : 'none';
          });
          // Hide empty section headers
          panel.querySelectorAll('.nph-items-section-header').forEach(function (hdr) {
            var rows = panel.querySelectorAll('.nph-items-row[data-key]');
            var hasVisible = false;
            var inSection = false;
            for (var r = 0; r < rows.length; r++) {
              // Simple check: section header precedes its rows
              if (rows[r].previousElementSibling === hdr || inSection) {
                inSection = true;
                if (rows[r].style.display !== 'none') { hasVisible = true; break; }
                // Stop at next section header
                if (rows[r].nextElementSibling && rows[r].nextElementSibling.classList.contains('nph-items-section-header')) break;
              }
            }
            hdr.style.display = (!query || hasVisible) ? '' : 'none';
          });
        } else if (target === 'modules') {
          applyModulesView(panel);
        }
      });
    });
    // ── Modules controls: filter btn-group + sort dropdown ──
    // Target the buttons by element since the markup now uses bare
    // <button> inside the .nph-ui-btn-group (themed-container path).
    panel.querySelectorAll('.nph-modules-controls .nph-ui-btn-group button').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var controls = btn.closest('.nph-modules-controls');
        if (!controls) return;
        controls.querySelectorAll('.nph-ui-btn-group button').forEach(function (c) { c.classList.remove('is-active'); });
        btn.classList.add('is-active');
        controls.dataset.modulesFilter = btn.dataset.filterValue || 'all';
        setModulePref('filter', controls.dataset.modulesFilter);
        applyModulesView(panel);
      });
    });
    // ── Modules view prefs (sort field / dir / attention) — persisted ──
    // Stored under settings.viewPrefs.modules. Sort + attention are pure
    // visibility/order passes — no re-render needed.
    function setModulePref(key, value) {
      var s = core.getSettings();
      var vp = s.viewPrefs || {};
      var mp = vp.modules || {};
      mp[key] = value;
      vp.modules = mp;
      core.setSetting('viewPrefs', vp);
    }
    // Default sort direction per field (intuitive): text fields ascend,
    // recency fields descend (newest/most-recent first).
    var MOD_SORT_DEFAULT_DIR = { name: 'asc', category: 'asc', 'date-added': 'desc', 'last-seen': 'desc' };
    function setSortDirUI(controls, dir) {
      controls.dataset.modulesSortdir = dir;
      var toggle = controls.querySelector('.nph-modules-sortdir');
      if (toggle) {
        toggle.dataset.sortdir = dir;
        toggle.textContent = dir === 'desc' ? '↓' : '↑';
      }
    }
    panel.querySelectorAll('.nph-modules-sort-select').forEach(function (sel) {
      sel.addEventListener('change', function () {
        var controls = sel.closest('.nph-modules-controls');
        if (!controls) return;
        var field = sel.value;
        controls.dataset.modulesSort = field;
        // Switch to the field's intuitive default direction.
        var dir = MOD_SORT_DEFAULT_DIR[field] || 'asc';
        setSortDirUI(controls, dir);
        setModulePref('sortField', field);
        setModulePref('sortDir', dir);
        applyModulesView(panel);
      });
    });
    panel.querySelectorAll('.nph-modules-sortdir').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var controls = btn.closest('.nph-modules-controls');
        if (!controls) return;
        var dir = controls.dataset.modulesSortdir === 'desc' ? 'asc' : 'desc';
        setSortDirUI(controls, dir);
        setModulePref('sortDir', dir);
        applyModulesView(panel);
      });
    });
    // ── Dependency link: jump to the required module's card ──
    panel.querySelectorAll('.nph-modules-installed .nph-module-dep-link').forEach(function (link) {
      link.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation(); // don't open the host card's config window
        var depId = link.dataset.depLink;
        var target = panel.querySelector('.nph-modules-installed .nph-module-card[data-module="' + (depId || '').replace(/"/g, '\\"') + '"]');
        if (!target) return;
        // Open the section if collapsed, scroll into view, and flash a border.
        var collapse = target.closest('.nph-ui-collapse');
        if (collapse && !collapse.classList.contains('is-open')) collapse.classList.add('is-open');
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.style.transition = 'border-color .2s';
        var prevBorder = target.style.borderColor;
        target.style.borderColor = 'var(--nph-ui-text-hover)';
        setTimeout(function () { target.style.borderColor = prevBorder; }, 900);
      });
    });

    // Apply persisted module view state (attention filter + per-group sort)
    // on initial render. The Available browser was moved out to a dedicated
    // repo-module tab — settings only renders the installed (grouped) view.
    if (panel.querySelector('.nph-modules-installed')) applyModulesView(panel);

    // ── Data tab: expand/collapse module data ──
    NPH.ui.bindCollapses(panel);

    // ── Data tab: sub-tab switching (localStorage / IndexedDB) ──
    // Persisted under settings.viewPrefs.data.subtab so the choice survives a
    // re-render. Toggling is a pure visibility pass (no full re-render) — the
    // two sub-panels are both in the DOM.
    function setDataSubtab(value) {
      var s = core.getSettings();
      var vp = s.viewPrefs || {};
      var dp = vp.data || {};
      dp.subtab = value;
      vp.data = dp;
      core.setSetting('viewPrefs', vp);
    }
    panel.querySelectorAll('[data-data-subtabs] [data-data-subtab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var val = btn.getAttribute('data-data-subtab');
        var bar = btn.closest('[data-data-subtabs]');
        if (bar) bar.querySelectorAll('[data-data-subtab]').forEach(function (b) {
          b.classList.toggle('is-active', b === btn);
        });
        panel.querySelectorAll('[data-data-subpanel]').forEach(function (p) {
          p.classList.toggle('is-active', p.getAttribute('data-data-subpanel') === val);
        });
        setDataSubtab(val);
      });
    });

    // ── Data tab: lazy localStorage group bodies ──
    // Group key rows are stashed in NPH.__nphDataLazyLS and injected into the
    // collapse body only on first expand, so the initial DOM stays light at
    // 581+ keys. The key-action listeners are added (later) AFTER this via a
    // delegated handler, so freshly-injected rows are covered.
    var lsLazyStore = NPH.__nphDataLazyLS || {};
    panel.querySelectorAll('[data-data-grouproot="localstorage"] .nph-data-group .nph-ui-collapse-header')
      .forEach(function (hdr) {
        hdr.addEventListener('click', function () {
          var section = hdr.closest('.nph-ui-collapse');
          if (!section || !section.classList.contains('is-open')) return;
          var id = section.dataset.collapse || '';
          var holder = section.querySelector('[data-lazy-body="' + id + '"]');
          if (holder && !holder.firstChild && lsLazyStore[id]) {
            holder.innerHTML = lsLazyStore[id];
          }
        });
      });

    // ── Data tab: in-memory search filters (debounced, cross-group reveal) ──
    // localStorage: filter key wraps by key / owner / type. Matching groups
    // are force-expanded (and lazily materialised) so matches are visible
    // across collapsed sections; empty groups hide while a query is active.
    function filterLocalStorage(q) {
      q = (q || '').toLowerCase().trim();
      var root = panel.querySelector('[data-data-grouproot="localstorage"]');
      var countEl = panel.querySelector('[data-data-search-count="localstorage"]');
      if (!root) { if (countEl) countEl.textContent = ''; return; }
      var matches = 0;
      root.querySelectorAll('.nph-data-group').forEach(function (group) {
        var id = group.querySelector('.nph-ui-collapse') &&
                 group.querySelector('.nph-ui-collapse').dataset.collapse;
        // Ensure body is materialised so we can read/filter its rows.
        if (q && id && lsLazyStore[id]) {
          var holder = group.querySelector('[data-lazy-body="' + id + '"]');
          if (holder && !holder.firstChild) holder.innerHTML = lsLazyStore[id];
        }
        var coll = group.querySelector('.nph-ui-collapse');
        var groupMatches = 0;
        group.querySelectorAll('.nph-data-key-wrap').forEach(function (wrap) {
          var hay = (wrap.dataset.key || '') + ' ' + (wrap.dataset.owner || '') + ' ' + (wrap.dataset.type || '');
          var hit = !q || hay.toLowerCase().indexOf(q) !== -1;
          wrap.classList.toggle('is-filtered-out', !hit);
          if (hit) groupMatches++;
        });
        matches += groupMatches;
        if (q) {
          group.classList.toggle('is-filtered-out', groupMatches === 0);
          if (groupMatches > 0 && coll) coll.classList.add('is-open');
        } else {
          group.classList.remove('is-filtered-out');
        }
      });
      if (countEl) countEl.textContent = q ? (matches + ' match' + (matches === 1 ? '' : 'es')) : '';
    }

    // IndexedDB: filter store wraps by store name + index names.
    function filterIndexedDB(q) {
      q = (q || '').toLowerCase().trim();
      var root = panel.querySelector('[data-data-grouproot="indexeddb"]');
      var countEl = panel.querySelector('[data-data-search-count="indexeddb"]');
      if (!root) { if (countEl) countEl.textContent = ''; return; }
      var matches = 0;
      root.querySelectorAll('.nph-data-group').forEach(function (group) {
        var coll = group.querySelector(':scope > .nph-ui-collapse');
        var groupMatches = 0;
        group.querySelectorAll('.nph-data-key-wrap[data-store-name]').forEach(function (wrap) {
          var hay = (wrap.dataset.storeName || '') + ' ' + (wrap.dataset.storeIndexes || '');
          var hit = !q || hay.toLowerCase().indexOf(q) !== -1;
          wrap.classList.toggle('is-filtered-out', !hit);
          if (hit) groupMatches++;
        });
        matches += groupMatches;
        if (q) {
          group.classList.toggle('is-filtered-out', groupMatches === 0);
          if (groupMatches > 0 && coll) coll.classList.add('is-open');
        } else {
          group.classList.remove('is-filtered-out');
        }
      });
      if (countEl) countEl.textContent = q ? (matches + ' match' + (matches === 1 ? '' : 'es')) : '';
    }

    (function wireDataSearch() {
      var lsSearch = panel.querySelector('[data-data-search="localstorage"]');
      var idbSearch = panel.querySelector('[data-data-search="indexeddb"]');
      function debounced(fn) {
        var t;
        return function () {
          var self = this;
          clearTimeout(t);
          t = setTimeout(function () { fn.call(self); }, 180);
        };
      }
      if (lsSearch) lsSearch.addEventListener('input', debounced(function () { filterLocalStorage(lsSearch.value); }));
      if (idbSearch) idbSearch.addEventListener('input', debounced(function () { filterIndexedDB(idbSearch.value); }));
    })();

    // ── Data tab: comprehensive storage manager handlers ──
    // Shared download helper (reused by every export below).
    function nphDownloadJSON(obj, filename) {
      var text = (typeof obj === 'string') ? obj : JSON.stringify(obj, null, 2);
      var blob = new Blob([text], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
    }
    var DATAH = (core && core.data) || null;

    // Per-store paging cursor state (offset per store, page size).
    var STORE_PAGE = 50;
    var storeOffsets = {};

    function renderStorePage(name, records) {
      var box = panel.querySelector('[data-store-records="' + name + '"]');
      var info = panel.querySelector('[data-store-page="' + name + '"]');
      if (!box) return;
      box.style.display = '';
      if (!records.length) {
        box.textContent = '(no records on this page)';
      } else {
        try { box.textContent = JSON.stringify(records, null, 2); }
        catch (e) { box.textContent = '[unserializable records]'; }
      }
      if (info) {
        var off = storeOffsets[name] || 0;
        info.textContent = (off + 1) + '–' + (off + records.length);
      }
    }

    function loadStorePage(name) {
      if (!DATAH) return;
      var off = storeOffsets[name] || 0;
      var filterEl = panel.querySelector('[data-store-filter="' + name + '"]');
      var q = filterEl ? filterEl.value.trim().toLowerCase() : '';
      var opts = { limit: STORE_PAGE, offset: off };
      var p;
      if (q) {
        // Filter via NPH.db.query with a JS predicate over the JSON string.
        p = NPH.db.query(name, {
          limit: STORE_PAGE,
          offset: off,
          filter: function (rec) {
            try { return JSON.stringify(rec).toLowerCase().indexOf(q) !== -1; }
            catch (e) { return false; }
          },
        });
      } else {
        p = DATAH.browseStore(name, opts);
      }
      p.then(function (records) { renderStorePage(name, records); })
       .catch(function (e) { NPH.ui.showToast('Browse failed: ' + (e && e.message || e)); });
    }

    // Lazy-fill store counts + estimated sizes + IDB grand total.
    if (DATAH) {
      (function fillStoreStats() {
        var names = DATAH.getStoreNames();
        var idbTotal = 0;
        var pending = names.length;
        var totalEl = panel.querySelector('[data-idb-total]');
        if (!pending && totalEl) { totalEl.textContent = '0 B'; return; }
        names.forEach(function (name) {
          DATAH.getStoreStats(name).then(function (stats) {
            var cEl = panel.querySelector('[data-store-count="' + name + '"]');
            var sEl = panel.querySelector('[data-store-size="' + name + '"]');
            if (cEl) cEl.textContent = stats.count < 0 ? 'error' : String(stats.count);
            if (sEl) sEl.textContent = (stats.estimated ? '~' : '') + fmtBytesH(stats.estBytes);
            idbTotal += (stats.estBytes || 0);
          }).catch(function () {}).then(function () {
            pending--;
            if (pending <= 0 && totalEl) totalEl.textContent = '~' + fmtBytesH(idbTotal);
          });
        });
      })();
    }
    function fmtBytesH(n) {
      if (n == null || isNaN(n)) return '—';
      if (n < 1024) return n + ' B';
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
      return (n / (1024 * 1024)).toFixed(2) + ' MB';
    }

    // localStorage per-key actions (view / export / delete) — delegated on the
    // panel so lazily-injected group rows are covered without re-binding.
    function findJsonBox(key) {
      var all = panel.querySelectorAll('[data-json-for]');
      for (var i = 0; i < all.length; i++) if (all[i].getAttribute('data-json-for') === key) return all[i];
      return null;
    }
    // The panel (window body) element PERSISTS across re-renders — its
    // innerHTML is replaced but the node is not. Bind this delegated handler
    // exactly once so it doesn't accumulate / double-fire each render. It
    // re-resolves DATAH fresh on each click so it stays valid.
    if (!panel.__nphDataKeyDelegated) {
      panel.__nphDataKeyDelegated = true;
      panel.addEventListener('click', function (ev) {
        var btn = ev.target.closest && ev.target.closest('[data-action]');
        if (!btn || !panel.contains(btn)) return;
        var action = btn.getAttribute('data-action');
        var D = (core && core.data) || null;
        if (action === 'view-key') {
          var key = btn.dataset.dataKey;
          var box = findJsonBox(key);
          if (!box) return;
          if (box.style.display !== 'none' && box.textContent) {
            box.style.display = 'none'; box.textContent = '';
            btn.textContent = 'View';
            return;
          }
          var raw = localStorage.getItem(key);
          var pretty = raw;
          try { pretty = JSON.stringify(JSON.parse(raw), null, 2); } catch (e) { /* keep raw */ }
          box.textContent = pretty == null ? '(empty)' : pretty;
          box.style.display = '';
          btn.textContent = 'Hide';
        } else if (action === 'export-key') {
          var ek = btn.dataset.dataKey;
          var eraw = localStorage.getItem(ek);
          if (eraw == null) { NPH.ui.showToast('No data for ' + ek); return; }
          nphDownloadJSON(eraw, ek.replace(/[:\/]/g, '_') + '.json');
          NPH.ui.showToast('Exported ' + ek);
        } else if (action === 'delete-key') {
          var dk = btn.dataset.dataKey;
          if (!confirm('Delete localStorage key "' + dk + '"? This cannot be undone.')) return;
          if (D) D.deleteLocalKey(dk); else localStorage.removeItem(dk);
          core.requestRenderSettings();
          NPH.ui.showToast('Deleted ' + dk);
        }
      });
    }

    // Export localStorage only (kept from the old "Export All")
    var exportAllBtn = panel.querySelector('[data-action="export-all-data"]');
    if (exportAllBtn) {
      exportAllBtn.addEventListener('click', function () {
        var allData = {};
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (k && k.indexOf('nph:') === 0) {
            try { allData[k] = JSON.parse(localStorage.getItem(k)); }
            catch (e2) { allData[k] = localStorage.getItem(k); }
          }
        }
        nphDownloadJSON(allData, 'nph-localstorage-export.json');
        NPH.ui.showToast('Exported all NPH Local Storage');
      });
    }

    // Export Database Records only — every registered IndexedDB store's
    // records as JSON. Mirrors the localStorage export; reads all stores via
    // the same introspection the per-store export uses.
    var exportIdbBtn = panel.querySelector('[data-action="export-all-idb"]');
    if (exportIdbBtn && DATAH) {
      exportIdbBtn.addEventListener('click', function () {
        exportIdbBtn.disabled = true;
        var names = DATAH.getStoreNames();
        var out = { stores: {} };
        var chain = Promise.resolve();
        names.forEach(function (name) {
          chain = chain.then(function () {
            return DATAH.browseStore(name, {}).then(function (records) {
              out.stores[name] = { count: records.length, records: records };
            }).catch(function (e) {
              out.stores[name] = { count: 0, records: [], error: String(e && e.message || e) };
            });
          });
        });
        chain.then(function () {
          nphDownloadJSON(out, 'nph-database-records-export.json');
          NPH.ui.showToast('Exported all NPH Database Records (' + names.length + ' store' + (names.length === 1 ? '' : 's') + ')');
        }).catch(function (e) {
          NPH.ui.showToast('Export failed: ' + (e && e.message || e));
        }).then(function () { exportIdbBtn.disabled = false; });
      });
    }

    // Export EVERYTHING — comprehensive schema-stamped bundle (LS + IDB)
    var exportEverythingBtn = panel.querySelector('[data-action="export-everything"]');
    if (exportEverythingBtn && DATAH) {
      exportEverythingBtn.addEventListener('click', function () {
        exportEverythingBtn.disabled = true;
        DATAH.exportBundle().then(function (bundle) {
          var stamp = new Date().toISOString().slice(0, 10);
          nphDownloadJSON(bundle, 'nph-bundle-' + stamp + '.json');
          NPH.ui.showToast('Exported full bundle');
        }).catch(function (e) {
          NPH.ui.showToast('Export failed: ' + (e && e.message || e));
        }).then(function () { exportEverythingBtn.disabled = false; });
      });
    }

    // Import — trigger the hidden file input
    var importBtn = panel.querySelector('[data-action="import-bundle"]');
    var importFile = panel.querySelector('[data-import-file]');
    var importMount = panel.querySelector('[data-import-mount]');
    if (importBtn && importFile) {
      importBtn.addEventListener('click', function () { importFile.value = ''; importFile.click(); });
    }
    if (importFile && DATAH) {
      importFile.addEventListener('change', function () {
        var file = importFile.files && importFile.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          var bundle;
          try { bundle = JSON.parse(reader.result); }
          catch (e) { NPH.ui.showToast('Not valid JSON'); return; }
          var v = DATAH.validateBundle(bundle);
          if (!v.ok) { NPH.ui.showToast('Invalid bundle: ' + v.reason); return; }
          DATAH.diffBundle(bundle).then(function (diff) {
            renderImportPreview(bundle, diff);
          });
        };
        reader.readAsText(file);
      });
    }

    function renderImportPreview(bundle, diff) {
      if (!importMount) return;
      var storeLines = diff.stores.map(function (s) {
        var note = !s.registered ? ' (SKIPPED — store not registered)'
          : (' — ' + s.currentCount + ' current → ' + s.incomingCount + ' incoming');
        return '<div class="nph-data-import-line">store <b>' + s.name + '</b>' + note + '</div>';
      }).join('');
      var html = '<div class="nph-data-import-preview nph-ui-infobox">'
        + '<div class="nph-ui-heading" style="margin-bottom:6px">Import preview (dry run)</div>'
        + '<div class="nph-data-import-line">From lib v' + (bundle.libVersion || '?')
        +   ', exported ' + (bundle.exportedAt ? new Date(bundle.exportedAt).toLocaleString() : '?') + '</div>'
        + '<div class="nph-data-import-line">Local Storage: <b>' + diff.lsAdd.length + '</b> new, '
        +   '<b>' + diff.lsOverwrite.length + '</b> overwritten, '
        +   diff.lsUnchanged.length + ' unchanged</div>'
        + storeLines
        + '<div class="nph-data-import-line nph-ui-text-dim nph-ui-text-xs" style="margin-top:6px">'
        +   'A backup of your current state is exported automatically before anything is written.</div>'
        + '<div class="nph-data-import-actions">'
        +   '<button class="nph-ui-btn nph-ui-btn-primary" data-action="import-apply">Back up + Import</button>'
        +   '<button class="nph-ui-btn" data-action="import-cancel">Cancel</button>'
        + '</div>'
        + '</div>';
      importMount.innerHTML = html;
      var applyBtn = importMount.querySelector('[data-action="import-apply"]');
      var cancelBtn = importMount.querySelector('[data-action="import-cancel"]');
      if (cancelBtn) cancelBtn.addEventListener('click', function () { importMount.innerHTML = ''; });
      if (applyBtn) {
        applyBtn.addEventListener('click', function () {
          if (!confirm('Import this bundle? Overwrites ' + diff.lsOverwrite.length
            + ' Local Storage key(s) and rewrites ' + diff.stores.filter(function (s) { return s.registered; }).length
            + ' store(s). A backup is exported first.')) return;
          applyBtn.disabled = true;
          // BACK UP CURRENT STATE FIRST (never silently clobber).
          DATAH.exportBundle().then(function (backup) {
            var stamp = new Date().toISOString().replace(/[:.]/g, '-');
            nphDownloadJSON(backup, 'nph-backup-before-import-' + stamp + '.json');
            return DATAH.importBundle(bundle, {});
          }).then(function (result) {
            importMount.innerHTML = '';
            core.requestRenderSettings();
            NPH.ui.showToast('Imported: ' + result.lsWritten + ' keys, '
              + result.storesWritten + ' store(s)'
              + (result.storesSkipped.length ? ' (' + result.storesSkipped.length + ' skipped)' : ''));
          }).catch(function (e) {
            applyBtn.disabled = false;
            NPH.ui.showToast('Import failed: ' + (e && e.message || e));
          });
        });
      }
    }

    // Clear all caches (kept — declared cache keys across manifests)
    var clearModHistBtn = panel.querySelector('[data-action="clear-module-history"]');
    if (clearModHistBtn) {
      clearModHistBtn.addEventListener('click', function () {
        if (!confirm('Forget the remembered list of installed modules?\n\nModules currently loaded on this page are kept. Any others — removed/old scripts, or modules that only run on other pages — are forgotten, and reappear automatically when you next visit a page where they run.\n\nYour settings and module configuration are NOT touched.')) return;
        var res = core.clearModuleHistory();
        core.requestRenderSettings();
        NPH.ui.showToast('Forgot ' + res.removed + ' module(s); kept ' + res.kept + ' loaded here.');
      });
    }

    var clearCachesBtn = panel.querySelector('[data-action="clear-all-caches"]');
    if (clearCachesBtn) {
      clearCachesBtn.addEventListener('click', function () {
        if (!confirm('Clear all module cache data? This cannot be undone.')) return;
        var cleared = 0;
        for (var dmi3 = 0; dmi3 < modules.length; dmi3++) {
          var mdata = modules[dmi3].data;
          if (!mdata) continue;
          for (var dki3 = 0; dki3 < mdata.length; dki3++) {
            if (mdata[dki3].type === 'cache') {
              localStorage.removeItem(mdata[dki3].key);
              cleared++;
            }
          }
        }
        core.requestRenderSettings();
        NPH.ui.showToast('Cleared ' + cleared + ' cache(s)');
      });
    }

    // Factory reset — backup first, then wipe everything
    var factoryBtn = panel.querySelector('[data-action="factory-reset"]');
    if (factoryBtn && DATAH) {
      factoryBtn.addEventListener('click', function () {
        if (!confirm('FACTORY RESET: wipe ALL Neopets Helper data (every Local Storage key + every Database Records store)?\n\nA backup is exported first, but this cannot be undone otherwise.')) return;
        if (!confirm('Are you absolutely sure? This removes all modules, settings, and stored data.')) return;
        factoryBtn.disabled = true;
        DATAH.exportBundle().then(function (backup) {
          var stamp = new Date().toISOString().replace(/[:.]/g, '-');
          nphDownloadJSON(backup, 'nph-backup-before-reset-' + stamp + '.json');
          return DATAH.factoryReset();
        }).then(function (res) {
          NPH.ui.showToast('Factory reset: ' + res.keysRemoved + ' keys, ' + res.storesCleared + ' store(s) cleared. Reload to finish.');
          // Force a re-render; most state is gone so the panel resets.
          core.requestRenderSettings();
        }).catch(function (e) {
          factoryBtn.disabled = false;
          NPH.ui.showToast('Reset failed: ' + (e && e.message || e));
        });
      });
    }

    // Clear all localStorage (store-class wipe) — backup first, then wipe
    // every nph:* key. Leaves IndexedDB untouched. The confirm spells out
    // that settings/theme, module config and bookmarks go too (defaults
    // re-seed), so it doesn't read as a harmless cache clear.
    var clearAllLsBtn = panel.querySelector('[data-action="clear-all-localstorage"]');
    if (clearAllLsBtn && DATAH) {
      clearAllLsBtn.addEventListener('click', function () {
        if (!confirm('Clear ALL Local Storage? This removes every Neopets Helper Local Storage key — including your settings/theme, module config and bookmarks (defaults re-seed afterwards). Your Database Records are KEPT.\n\nA backup is exported first, but this cannot be undone otherwise.')) return;
        if (!confirm('Are you absolutely sure? All settings, module configuration and bookmarks will be wiped. Database Records are left untouched.')) return;
        clearAllLsBtn.disabled = true;
        // BACK UP CURRENT STATE FIRST (never destroy without a backup).
        DATAH.exportBundle().then(function (backup) {
          var stamp = new Date().toISOString().replace(/[:.]/g, '-');
          nphDownloadJSON(backup, 'nph-backup-before-clear-localstorage-' + stamp + '.json');
          var res = DATAH.clearAllLocalStorage();
          core.requestRenderSettings();
          NPH.ui.showToast('Cleared all Local Storage: ' + res.keysRemoved + ' key(s). Reload to finish.');
        }).catch(function (e) {
          clearAllLsBtn.disabled = false;
          NPH.ui.showToast('Clear failed: ' + (e && e.message || e));
        });
      });
    }

    // Clear all IndexedDB (store-class wipe) — backup first, then clear every
    // registered store. Leaves localStorage untouched. Async (IDB clears).
    var clearAllIdbBtn = panel.querySelector('[data-action="clear-all-indexeddb"]');
    if (clearAllIdbBtn && DATAH) {
      clearAllIdbBtn.addEventListener('click', function () {
        if (!confirm('Clear ALL Database Records? This empties every registered Neopets Helper store (all record data). Your Local Storage — settings, theme, module config and bookmarks — is KEPT.\n\nA backup is exported first, but this cannot be undone otherwise.')) return;
        if (!confirm('Are you absolutely sure? Every Database Records store will be emptied. Local Storage is left untouched.')) return;
        clearAllIdbBtn.disabled = true;
        // BACK UP CURRENT STATE FIRST (never destroy without a backup).
        DATAH.exportBundle().then(function (backup) {
          var stamp = new Date().toISOString().replace(/[:.]/g, '-');
          nphDownloadJSON(backup, 'nph-backup-before-clear-indexeddb-' + stamp + '.json');
          return DATAH.clearAllStores();
        }).then(function (res) {
          core.requestRenderSettings();
          NPH.ui.showToast('Cleared all Database Records: ' + res.storesCleared + ' of ' + res.total + ' store(s).');
        }).catch(function (e) {
          clearAllIdbBtn.disabled = false;
          NPH.ui.showToast('Clear failed: ' + (e && e.message || e));
        });
      });
    }

    // IndexedDB store: browse / page / filter
    panel.querySelectorAll('[data-action="store-browse"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var name = btn.dataset.store;
        storeOffsets[name] = 0;
        loadStorePage(name);
      });
    });
    panel.querySelectorAll('[data-action="store-next"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var name = btn.dataset.store;
        storeOffsets[name] = (storeOffsets[name] || 0) + STORE_PAGE;
        loadStorePage(name);
      });
    });
    panel.querySelectorAll('[data-action="store-prev"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var name = btn.dataset.store;
        storeOffsets[name] = Math.max(0, (storeOffsets[name] || 0) - STORE_PAGE);
        loadStorePage(name);
      });
    });
    panel.querySelectorAll('[data-store-filter]').forEach(function (inp) {
      var deb;
      inp.addEventListener('input', function () {
        clearTimeout(deb);
        deb = setTimeout(function () {
          var name = inp.getAttribute('data-store-filter');
          storeOffsets[name] = 0;
          loadStorePage(name);
        }, 300);
      });
    });

    // IndexedDB store: export (full store to JSON)
    panel.querySelectorAll('[data-action="export-store"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!DATAH) return;
        var name = btn.dataset.store;
        btn.disabled = true;
        DATAH.browseStore(name, {}).then(function (records) {
          nphDownloadJSON({ store: name, count: records.length, records: records }, 'nph-store-' + name + '.json');
          NPH.ui.showToast('Exported store "' + name + '" (' + records.length + ')');
        }).catch(function (e) {
          NPH.ui.showToast('Export failed: ' + (e && e.message || e));
        }).then(function () { btn.disabled = false; });
      });
    });

    // IndexedDB store: clear (guarded)
    panel.querySelectorAll('[data-action="clear-store"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!DATAH) return;
        var name = btn.dataset.store;
        if (!confirm('Clear all records in store "' + name + '"? This cannot be undone.')) return;
        DATAH.clearStore(name).then(function (ok) {
          if (!ok) { NPH.ui.showToast('Store not registered — nothing cleared'); return; }
          core.requestRenderSettings();
          NPH.ui.showToast('Cleared store "' + name + '"');
        }).catch(function (e) {
          NPH.ui.showToast('Clear failed: ' + (e && e.message || e));
        });
      });
    });
  };

  } // end initSettingsPanel

})();
