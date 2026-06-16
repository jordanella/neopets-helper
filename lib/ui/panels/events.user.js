// ==UserScript==
// @name         Neopets Helper — Events Browser Panel
// @namespace    neopets-helper
// @version      1.0.0
// @description  Events Browser UI (TB.renderEventsBrowser). Filter / search / display entries from the 'events' IndexedDB store.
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

  initEventsPanel(window.NPH);

  function initEventsPanel(NPH) {

    if (!NPH || !NPH.themeBase) {
      console.warn('[NPH UI] themeBase not loaded — bailing');
      return;
    }

    var TB = NPH.themeBase;

    // Shared fallback thumbnail. Sourced from nph-notifications' export when
    // available; the inline literal is the identical fallback (keep in sync
    // with NOTIF_PLACEHOLDER_IMG in lib/nph-notifications.user.js).
    var NOTIF_PLACEHOLDER_IMG = NPH._notifPlaceholderImg
      || 'https://images.neopets.com/ncmall/2012/history_capsule_adv/icons/capsule_available.png';

    // ─── Events Browser CSS ─────────────────────────────────────────────────
    // Owns the .nph-events-* surface and the shared .nph-feed-row base. The
    // feed-row family used to be shared with the notify panel (now removed);
    // events is the sole consumer, but the name persists.
    var EVENTS_CSS = ''
      // Feed row (shared base for event rows)
      + '.nph-feed-row {'
      + '  display: flex; gap: 10px; padding: 8px 14px;'
      + '  border-bottom: 1px solid var(--nph-ui-separator);'
      + '  transition: background .1s;'
      + '}'
      + '.nph-feed-row:last-child { border-bottom: none; }'
      + '.nph-feed-row:hover { background: var(--nph-ui-bg-hover); }'
      + '.nph-feed-row.is-sticky { border-left: 3px solid var(--nph-ui-text-hover); padding-left: 11px; }'
      + '.nph-feed-img {'
      + '  flex-shrink: 0; border-radius: var(--nph-ui-radius-sm);'
      + '  object-fit: contain; background: var(--nph-ui-bg-hover);'
      + '}'
      + '.nph-feed-body { flex: 1; min-width: 0; }'
      + '.nph-feed-msg {'
      + '  color: var(--nph-ui-text); font-size: var(--nph-ui-fs-md); line-height: 1.4;'
      + '  word-wrap: break-word;'
      + '}'
      + '.nph-feed-detail {'
      + '  font-size: var(--nph-ui-fs-sm); color: var(--nph-ui-text-muted); margin-top: 4px;'
      + '  padding: 4px 8px; background: var(--nph-ui-bg-hover);'
      + '  border-radius: var(--nph-ui-radius-sm); white-space: pre-wrap; display: none;'
      + '}'
      + '.nph-feed-detail.open { display: block; }'
      + '.nph-feed-actions { display: flex; gap: 4px; margin-top: 4px; }'
      + '.nph-feed-dismiss {'
      + '  flex-shrink: 0; background: none; border: none; box-shadow: none;'
      + '  color: var(--nph-ui-text-dim); cursor: pointer; font-size: var(--nph-ui-fs-xl);'
      + '  padding: 0 2px; line-height: 1; opacity: 0; transition: opacity .15s, color .1s;'
      + '}'
      + '.nph-feed-row:hover .nph-feed-dismiss { opacity: 1; }'
      + '.nph-feed-dismiss:hover { color: var(--nph-ui-text); }'
      // Events Browser surface (extends feed-row)
      + '.nph-events-search { flex: 1; min-width: 140px; }'
      + '.nph-events-source-select { cursor: pointer; }'
      + '.nph-events-body { overflow-y: auto; flex: 1; padding: 0; }'
      + '.nph-events-row { padding: 8px 20px; cursor: default; }'
      + '.nph-events-img { width: 48px; height: 48px; border-radius: var(--nph-ui-radius-md); }'
      + '.nph-events-footer {'
      + '  padding: 8px 20px; border-top: 1px solid var(--nph-ui-separator);'
      + '  display: flex; justify-content: space-between; align-items: center;'
      + '  font-size: var(--nph-ui-fs-sm); color: var(--nph-ui-text-dim); flex-shrink: 0;'
      + '}';

    if (NPH.ui && NPH.ui.injectCSS) NPH.ui.injectCSS('nph-ui-events-styles', EVENTS_CSS);

  // ── Shared render: Events Browser ──

  TB.renderEventsBrowser = function () {
    var win = TB._eventsWin;
    if (!win || !document.body.contains(win.el)) return;
    var panel = win.bodyEl;
    var prevEvBody = panel.querySelector('.nph-events-body');
    var savedEvScroll = prevEvBody ? prevEvBody.scrollTop : 0;
    var log = NPH.notifications;
    var search = TB._eventsSearch.toLowerCase();
    var typeFilter = TB._eventsTypeFilter;
    var sourceFilter = TB._eventsSourceFilter;

    // Collect all types and sources for filter dropdowns
    var allTypes = {};
    var allSources = {};
    for (var ci = 0; ci < log.length; ci++) {
      if (log[ci].type) allTypes[log[ci].type] = true;
      if (log[ci].source) allSources[log[ci].source] = true;
    }

    // Filter
    var filtered = [];
    for (var i = 0; i < log.length; i++) {
      var n = log[i];
      if (n.dismissed) continue;
      if (typeFilter && n.type !== typeFilter) continue;
      if (sourceFilter && n.source !== sourceFilter) continue;
      if (search) {
        var haystack = (n.message + ' ' + (n.source || '') + ' ' + (n.detail || '')).toLowerCase();
        if (haystack.indexOf(search) === -1) continue;
      }
      filtered.push(n);
    }

    // Sort: sticky first, then newest first
    filtered.sort(function (a, b) {
      if (a.sticky && !b.sticky) return -1;
      if (!a.sticky && b.sticky) return 1;
      return b.ts - a.ts;
    });

    // Group by date
    var groups = [];
    var currentGroup = null;
    for (var gi = 0; gi < filtered.length; gi++) {
      var d = new Date(filtered[gi].ts);
      var dateKey = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      var now = new Date();
      var todayKey = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
      var yesterday = new Date(now - 86400000);
      var yesterdayKey = yesterday.getFullYear() + '-' + String(yesterday.getMonth() + 1).padStart(2, '0') + '-' + String(yesterday.getDate()).padStart(2, '0');
      var label = dateKey === todayKey ? 'Today'
        : dateKey === yesterdayKey ? 'Yesterday'
        : d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

      if (!currentGroup || currentGroup.label !== label) {
        currentGroup = { label: label, items: [] };
        groups.push(currentGroup);
      }
      currentGroup.items.push(filtered[gi]);
    }

    // Build HTML
    var html = '<div class="nph-ui-themed nph-browse-content">';

    // Toolbar: search + filters
    html += '<div class="nph-ui-toolbar">';
    html += '<input class="nph-events-search" type="text" placeholder="Search events\u2026" value="' + (TB._eventsSearch || '') + '">';

    // Type filter group
    var typeList = Object.keys(allTypes).sort();
    if (typeList.length > 1) {
      html += '<div class="nph-ui-btn-group">';
      html += '<button class="' + (!typeFilter ? 'is-active' : '') + '" data-etype="">all</button>';
      for (var ti = 0; ti < typeList.length; ti++) {
        html += '<button class="' + (typeFilter === typeList[ti] ? 'is-active' : '') + '" data-etype="' + typeList[ti] + '">' + typeList[ti] + '</button>';
      }
      html += '</div>';
    }

    // Friendly source label (shared resolver: framework map → module name →
    // activity label → Title-Case), escaped for innerHTML. The raw slug stays
    // the <option> value + filter key; only the displayed text is humanized.
    function evSourceLabel(src) {
      var s = (typeof NPH.notifySourceLabel === 'function') ? NPH.notifySourceLabel(src) : src;
      return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    // Source dropdown
    var sourceList = Object.keys(allSources).sort();
    if (sourceList.length > 1) {
      html += '<select class="nph-events-source-select">';
      html += '<option value="">All sources</option>';
      for (var si = 0; si < sourceList.length; si++) {
        html += '<option value="' + sourceList[si] + '"' + (sourceFilter === sourceList[si] ? ' selected' : '') + '>' + evSourceLabel(sourceList[si]) + '</option>';
      }
      html += '</select>';
    }
    html += '</div>';

    // Body
    html += '<div class="nph-events-body">';

    if (filtered.length === 0) {
      html += '<div class="nph-ui-empty">No events match your filters</div>';
    }

    for (var gri = 0; gri < groups.length; gri++) {
      var grp = groups[gri];
      html += '<div class="nph-ui-section-heading">' + grp.label + ' (' + grp.items.length + ')</div>';

      for (var ni = 0; ni < grp.items.length; ni++) {
        var ev = grp.items[ni];
        var rowClass = 'nph-feed-row nph-events-row' + (ev.sticky ? ' is-sticky' : '');

        html += '<div class="' + rowClass + '" data-event-id="' + (ev.id || '') + '">';
        // Always show a thumbnail: logged image, then icon, then the shared
        // placeholder (kept identical to nph-notifications' NOTIF_PLACEHOLDER_IMG).
        var evImg = ev.image || ev.icon || NOTIF_PLACEHOLDER_IMG;
        html += '<img class="nph-feed-img nph-events-img" src="' + evImg + '" alt="">';
        html += '<div class="nph-feed-body">';

        html += '<div class="nph-feed-msg">' + ev.message + '</div>';

        // Meta: source + type badge + time
        var time = new Date(ev.ts);
        var timeStr = String(time.getHours()).padStart(2, '0') + ':' + String(time.getMinutes()).padStart(2, '0');
        var metaParts = [];
        if (ev.source) metaParts.push(evSourceLabel(ev.source));
        metaParts.push(ev.type);
        metaParts.push(timeStr);
        html += '<div class="nph-ui-text-xxs nph-ui-text-dim" style="margin-top:2px">' + metaParts.join(' \u00B7 ') + '</div>';

        // Detail (expandable) — includes URL as a link if present
        var detailParts = [];
        if (ev.url) detailParts.push('<a href="' + ev.url + '">Found on: ' + ev.url + '</a>');
        if (ev.detail) detailParts.push(ev.detail);
        if (detailParts.length > 0) {
          html += '<div class="nph-feed-detail" data-detail="' + (ev.id || '') + '">' + detailParts.join('\n') + '</div>';
        }

        if (ev.actions && ev.actions.length > 0) {
          html += '<div class="nph-feed-actions">';
          for (var ai = 0; ai < ev.actions.length; ai++) {
            html += '<a class="nph-ui-btn nph-ui-btn-primary" href="' + ev.actions[ai].url + '">' + ev.actions[ai].label + '</a>';
          }
          html += '</div>';
        }

        html += '</div>'; // content
        html += '<button class="nph-feed-dismiss" data-dismiss-event="' + (ev.id || '') + '" title="Dismiss">\u2715</button>';
        html += '</div>'; // row
      }
    }

    html += '</div>'; // body

    // Footer
    html += '<div class="nph-events-footer">'
      + '<span>' + filtered.length + ' of ' + log.filter(function (e) { return !e.dismissed; }).length + ' events</span>'
      + '<div style="display:flex;gap:6px">'
      + '<button class="nph-ui-btn-primary" data-action="export-events">Export</button>'
      + '<button class="nph-ui-btn-danger" data-action="clear-events">Clear All</button>'
      + '</div></div>';

    html += '</div>'; // close nph-browse-content
    win.setContent(html);
    panel = win.bodyEl;

    // Restore scroll position
    var newEvBody = panel.querySelector('.nph-events-body');
    if (newEvBody) newEvBody.scrollTop = savedEvScroll;

    // Search
    var searchInput = panel.querySelector('.nph-events-search');
    var searchDebounce;
    searchInput.addEventListener('input', function () {
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(function () {
        TB._eventsSearch = searchInput.value;
        TB.renderEventsBrowser();
      }, 200);
    });
    searchInput.focus();

    // Type pills
    panel.querySelectorAll('[data-etype]').forEach(function (pill) {
      pill.addEventListener('click', function () {
        TB._eventsTypeFilter = pill.dataset.etype || null;
        TB.renderEventsBrowser();
      });
    });

    // Source dropdown
    var sourceSelect = panel.querySelector('.nph-events-source-select');
    if (sourceSelect) {
      sourceSelect.addEventListener('change', function () {
        TB._eventsSourceFilter = sourceSelect.value || null;
        TB.renderEventsBrowser();
      });
    }

    // Detail expand
    panel.querySelectorAll('.nph-feed-row[data-event-id]').forEach(function (row) {
      row.addEventListener('click', function (e) {
        if (e.target.closest('a') || e.target.closest('button')) return;
        var detail = row.querySelector('.nph-feed-detail');
        if (detail) detail.classList.toggle('open');
      });
    });

    // Dismiss
    panel.querySelectorAll('.nph-feed-dismiss[data-dismiss-event]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var id = btn.dataset.dismissEvent;
        if (id) NPH.core.dismissNotification(id);
        TB.renderEventsBrowser();
      });
    });

    // Export
    var exportBtn = panel.querySelector('[data-action="export-events"]');
    if (exportBtn) {
      exportBtn.addEventListener('click', function () {
        var data = JSON.stringify(NPH.notifications, null, 2);
        var blob = new Blob([data], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url; a.download = 'nph-events.json'; a.click();
        URL.revokeObjectURL(url);
      });
    }

    // Clear
    var clearBtn = panel.querySelector('[data-action="clear-events"]');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        if (!confirm('Clear all events? Sticky events will be kept.')) return;
        NPH.core.clearNotifications({ keepSticky: true });
        TB.renderEventsBrowser();
      });
    }
  };

  } // end initEventsPanel

})();
