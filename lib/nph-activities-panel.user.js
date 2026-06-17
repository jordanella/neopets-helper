// ==UserScript==
// @name         Neopets Helper — Activities Panel
// @namespace    neopets-helper
// @version      1.0.0
// @description  Activities/Shops/Games browse panel UI for the NPH framework. Consumes NPH.activities.* (registry + state + helpers exposed by nph-activities.user.js); owns rendering, drag-reorder, item editor dialog, and the Data Management settings tab.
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

  initActivitiesPanel(window.NPH);

  function initActivitiesPanel(NPH) {

    if (!NPH || !NPH.activities) {
      console.warn('[NPH Activities Panel] nph-activities.user.js not loaded — bailing');
      return;
    }

    // ─── Constants (mirror of activities's keys used by moved code) ──────────
    var SETTINGS_KEY = 'nph:settings';

    // ─── Activities Panel CSS ─────────────────────────────────────────────
    // Owned here so the panel ships its complete definition in one place.
    // Loaded after the palette so these win cleanly.
    var ACTIVITIES_PANEL_CSS = ''
      + '.nph-activities-body { overflow-y: auto; flex: 1; padding: 0; }'
      + '.nph-section-nav-hidden { font-weight: 400; text-transform: none; letter-spacing: 0; }'
      + '.nph-banner-card {'
      + '  position: relative; display: block; border-radius: var(--nph-ui-radius); overflow: hidden;'
      + '  border: 1px solid var(--nph-ui-border); transition: border-color .15s;'
      + '  text-decoration: none; width: 200px; height: 120px;'
      + '}'
      + '.nph-banner-card:hover { border-color: var(--nph-ui-text-hover); }'
      + '.nph-banner-card img {'
      + '  width: 100%; height: 100%; object-fit: cover; display: block;'
      + '  filter: brightness(0.7); transition: filter .15s;'
      + '}'
      + '.nph-banner-card:hover img { filter: brightness(0.85); }'
      + '.nph-banner-card .nph-banner-label {'
      + '  position: absolute; bottom: 0; left: 0; right: 0;'
      + '  padding: 8px 12px;'
      + '  background: linear-gradient(transparent, rgba(0,0,0,.7));'
      + '  color: #fff; font-weight: 600; font-size: var(--nph-ui-fs-xl);'
      + '  text-shadow: 0 1px 3px rgba(0,0,0,.6);'
      + '}'
      + '.nph-banner-card .nph-banner-placeholder {'
      + '  width: 100%; height: 100%; display: flex; align-items: center; justify-content: center;'
      + '  background: linear-gradient(135deg, var(--nph-ui-bg-hover) 0%, var(--nph-ui-border) 100%);'
      + '  color: var(--nph-ui-text-muted); font-size: 28px;' /* placeholder glyph — outside the scale */
      + '}'
      + '.nph-banner-card .nph-activity-status {'
      + '  position: absolute; top: 8px; right: 8px;'
      + '  padding: 3px 8px; border-radius: 12px; font-size: var(--nph-ui-fs-xs); font-weight: 700;'
      + '  text-shadow: none; line-height: 1.3;'
      + '}'
      + '.nph-banner-card.is-done { opacity: 0.45; }'
      + '.nph-banner-card.is-done:hover { opacity: 0.7; }'
      + '.nph-banner-card.is-hidden { opacity: 0.3; outline: 2px dashed var(--nph-ui-text-dim); }'
      + '.nph-banner-card.is-hidden:hover { opacity: 0.5; }'
      + '.nph-banner-card.is-ghost { opacity: 0.15; pointer-events: none; filter: grayscale(1); }'
      + '.st-available { background: var(--nph-ui-color-success); color: #fff; }'
      + '.st-cooldown { background: rgba(0,0,0,.6); color: var(--nph-ui-color-warning); }'
      + '.st-done { background: rgba(0,0,0,.6); color: #999; }'
      + '.st-none { display: none; }'
      + '.nph-reorder-list { list-style: none; margin: 0; padding: 0; }'
      // Empty section in reorder mode (e.g. the synthetic "Uncategorized"
      // bucket): jQuery UI can\'t drop onto a zero-height list, so give it a
      // visible min-height drop zone with a hint. Once a drag enters, the
      // sortable placeholder fills it and the :empty rule stops matching.
      + '.nph-reorder-active .nph-reorder-list:empty {'
      + '  min-height: 48px; margin: 6px 10px; position: relative;'
      + '  border: 1px dashed var(--nph-ui-border); border-radius: var(--nph-ui-radius-sm);'
      + '}'
      + '.nph-reorder-active .nph-reorder-list:empty::after {'
      + '  content: "Drop here to remove from section"; position: absolute; inset: 0;'
      + '  display: flex; align-items: center; justify-content: center; text-align: center;'
      + '  color: var(--nph-ui-text-dim); font-size: var(--nph-ui-fs-xs); pointer-events: none;'
      + '}'
      + '.nph-reorder-item {'
      + '  display: flex; align-items: center; gap: 10px; padding: 8px 10px;'
      + '  border-bottom: 1px solid var(--nph-ui-separator);'
      + '  background: var(--nph-ui-bg); user-select: none;'
      + '  font-size: var(--nph-ui-fs-md); color: var(--nph-ui-text);'
      + '}'
      + '.nph-reorder-item:hover { background: var(--nph-ui-bg-hover); }'
      + '.nph-reorder-item:active { cursor: grabbing; }'
      + '.nph-reorder-item.is-ghost { opacity: 0.15; cursor: default; filter: grayscale(1); }'
      + '.nph-reorder-grip { color: var(--nph-ui-text-dim); font-size: var(--nph-ui-fs-xl); flex-shrink: 0; }'
      + '.nph-reorder-label { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }'
      + '.nph-reorder-item.is-done { opacity: 0.45; }'
      + '.nph-reorder-item.is-done:hover { opacity: 0.7; }'
      + '.nph-reorder-item.is-hidden { opacity: 0.3; border-bottom-style: dashed; }'
      + '.nph-reorder-item.is-hidden:hover { opacity: 0.5; }'
      + '.nph-item-link, .nph-item-link:link, .nph-item-link:visited {'
      + '  display: flex; align-items: center; gap: 10px; flex: 1;'
      + '  text-decoration: none !important; color: var(--nph-ui-text) !important;'
      + '  font-weight: normal !important; font-size: var(--nph-ui-fs-md) !important;'
      + '}'
      + '.nph-item-link:hover { color: var(--nph-ui-text-hover) !important; }'
      + '.nph-sortable-section { margin: 0; }'
      + '.nph-browse-content {'
      + '  display: flex; flex-direction: column; height: 100%;'
      + '  text-align: left;'
      + '}'
      + '.nph-browse-content * { text-align: inherit; }'
      // Game-view toolbar: allow wrapping, and force the filter set onto its own
      // second row via flex-basis:100%. Keeps the action row (search + New /
      // Reorder / Sync) tidy on one line instead of the old single-row crush.
      + '.nph-game-toolbar { flex-wrap: wrap; row-gap: 8px; }'
      + '.nph-game-filters {'
      + '  flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 6px;'
      + '}'
      // Trophy chips: compact text buttons (Gold / Silver / Bronze / None).
      + '.nph-trophy-filter button { padding: 4px 10px; line-height: 1.2; }'
      // Compact selects so the two filter dropdowns don\'t hog the row.
      + '.nph-game-filters .nph-game-filter { max-width: 170px; }'
      + '.nph-show-hidden {'
      + '  display: flex; align-items: center; gap: 6px; font-size: var(--nph-ui-fs-sm);'
      + '  color: var(--nph-ui-text-muted); cursor: pointer; user-select: none;'
      + '  padding: 4px 10px; border-radius: 20px; transition: color .15s;'
      + '}'
      + '.nph-show-hidden:hover { color: var(--nph-ui-text); }'
      + '.nph-show-hidden input { cursor: pointer; }'
      // Wave 22: removed the residual Wave-1 `.nph-nav-section-head` rule. The
      // Quick Links tab renders through the shared collapseHTML path now (same
      // section chrome/padding as the catalog tabs), so it had no effect and only
      // risked drifting the Quick Links layout away from the other tabs.
      + '.nph-sortable-section.is-hidden { opacity: 0.45; }'
      + '.nph-sortable-section.is-hidden:hover { opacity: 0.7; }';
    if (NPH.ui && NPH.ui.injectCSS) NPH.ui.injectCSS('nph-activities-panel-styles', ACTIVITIES_PANEL_CSS);

    // ─── Theme Rendering (override core stubs) ────────────────────────────────
    // Install the real renderActivities/renderShops onto themeBase.
    // These are tracker-specific rendering that the core only stubs out.

    // (Neopian shop tags + shop items are now seeded with the rest of the
    // built-in catalog in nph-activities, under nph:builtin-seed-version, so
    // shops register regardless of whether this browse panel is enabled. This
    // module just renders them from the registry.)

    function installThemeOverrides() {
      var TB = NPH.themeBase;
      if (!TB) return;

      TB.SHOP_LINKS = NPH.content.SHOPS;
      TB.getSectionsForTab = NPH.activities.getSectionsForTab;

      // Explore tab set. All tabs — including Quick Links — render through the one
      // renderItemView path (Wave 21b); the Quick Links tab is a curated nav-set
      // view layered onto that shared collapse+reorder render. Quick Links is
      // first (default); the old standalone "Bookmarks" tab was folded into it.
      // NOTE: the user-facing label is "Quick Links" but the internal view id
      // stays 'navigation' for stability — it's persisted in TB._browseView,
      // dispatched by renderItemView, and saved in viewPrefs. Renaming the id
      // would break those, so only the label changes.
      var VIEW_DEFS = [
        { id: 'navigation', label: 'Quick Links' },
        { id: 'all', label: 'All' },
        { id: 'activity', label: 'Activities' },
        { id: 'shop', label: 'Shops' },
        { id: 'game', label: 'Games' },
      ];

      function viewTabsHTML(activeView) {
        var h = '<div class="nph-ui-tabs">';
        for (var i = 0; i < VIEW_DEFS.length; i++) {
          var vd = VIEW_DEFS[i];
          h += '<div class="nph-ui-tab' + (activeView === vd.id ? ' is-active' : '') + '" data-view="' + vd.id + '">' + vd.label + '</div>';
        }
        h += '</div>';
        return h;
      }

      function bindViewTabs(container) {
        container.querySelectorAll('.nph-ui-tab[data-view]').forEach(function (tab) {
          tab.addEventListener('click', function () {
            var newView = tab.dataset.view;
            if (newView === TB._browseView) return;
            TB._browseView = newView;
            TB._renderBrowse();
          });
        });
      }

      // ── Unified Item View Renderer ──────────────────────────────────────────
      // Renders a filtered view of the item registry into a floating window.
      // viewName: 'activities', 'shops', 'games', etc.
      // win: floating window reference (from createFloatingWindow)
      // data: { sections, trackedKeys } from NPH.activities.buildActivitiesData()

      function renderItemView(viewName, win, data) {
        if (!win || !document.body.contains(win.el)) return;
        // The old standalone "Bookmarks" tab folded into Navigation (Wave 21).
        // Any caller still requesting it (e.g. a legacy bar context-menu entry)
        // lands on the unified Navigation tab.
        if (viewName === 'bookmark') { viewName = 'navigation'; TB._browseView = 'navigation'; }
        // Navigation now renders through THIS standard path (Wave 21b). It is a
        // curated view: same collapse-browse + reorder-toggle as the catalog
        // tabs, but its item source is the NAV SET (bookmarks, on-bar items, and
        // items with an explicit showInMenu override) rather than the full
        // catalog. `isNav` gates the nav-specific bits below (membership filter,
        // per-item on-bar flag, "Remove from nav" action). All sections are in
        // scope, exactly like the 'all' tab.
        var isNav = viewName === 'navigation';
        var allSections = data.sections, trackedKeys = data.trackedKeys;
        var viewTags = NPH.activities.getSectionsForTab(allSections, isNav ? 'quick-link' : viewName);

        // Quick Links membership (plan 19): the Quick Links tab is now a straight
        // CATEGORY view — an item belongs iff it's a quick link (category
        // 'quick-link' built-ins/mirrors, or 'bookmark' user links). Catalog
        // items (activity/shop/game) live in their own tabs and never appear here.
        // showInMenu still controls whether a given quick link is on the bar (the
        // ☆ pin / dimmed-off-bar treatment below).
        function isNavMember(it) {
          return NPH.activities.isQuickLink(it);
        }
        // Nav "hidden" axis — the rows the "Show hidden" toggle reveals. This is
        // INDEPENDENT of bar membership: an item OFF the bar (showInMenu === false)
        // still shows in the panel (with a ☆ pin) — being off the bar does NOT
        // hide it from the panel. A nav row is hidden from the PANEL only when the
        // user explicitly hides it (showInActivities === false) OR it's tracked,
        // done, and flagged hideWhenDoneActivities — exactly the axis the catalog
        // tabs use.
        function isNavHiddenItem(it, trackedKeysSet) {
          if (it.showInActivities === false) return true;
          if (it.hideWhenDoneActivities) {
            var info = NPH.activities.getItemStatusInfo(it, trackedKeysSet);
            // "Hide when done" hides whenever the item isn't actionable now —
            // both done AND on cooldown (incl. a closed time-window) — so
            // cooldown-reset items hide while waiting, not just daily ones.
            if (info.status === 'done' || info.status === 'cooldown') return true;
          }
          return false;
        }
        // ── Per-view persistent filter state ──
        var stateKey = '_view_' + viewName;
        if (!TB[stateKey]) {
          // Load persisted prefs from settings
          var savedPrefs = (NPH.activities.getSettings().viewPrefs || {})[viewName] || {};
          TB[stateKey] = {
            filters: savedPrefs.filters ? new Set(savedPrefs.filters) : new Set(['available', 'cooldown', 'done', 'none']),
            showHidden: !!savedPrefs.showHidden,
            search: '',
            collapsed: {},
            gameFilters: savedPrefs.gameFilters
              // Drop the retired 'untracked' tier from any persisted selection —
              // it no longer exists, and leaving it in a non-empty Set would
              // filter every game out.
              ? { trophy: new Set((savedPrefs.gameFilters.trophy || []).filter(function (t) { return t !== 'untracked'; })),
                  highscore: savedPrefs.gameFilters.highscore || 'all',
                  sort: savedPrefs.gameFilters.sort || 'default' }
              : { trophy: new Set(), highscore: 'all', sort: 'default' },
          };
        }
        var vs = TB[stateKey];
        var filters = vs.filters;
        var search = vs.search.toLowerCase();
        var reorderMode = !!vs.reorderMode;

        function saveViewPrefs() {
          var settings = NPH.activities.getSettings();
          if (!settings.viewPrefs) settings.viewPrefs = {};
          var prefs = {
            filters: Array.from(vs.filters),
            showHidden: !!vs.showHidden,
          };
          if (vs.gameFilters) prefs.gameFilters = { trophy: Array.from(vs.gameFilters.trophy), highscore: vs.gameFilters.highscore, sort: vs.gameFilters.sort };
          settings.viewPrefs[viewName] = prefs;
          if (NPH.core.setSetting) NPH.core.setSetting('viewPrefs', settings.viewPrefs);
          else localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        }

        var prevBody = win.bodyEl.querySelector('.nph-activities-body');
        var scrollTop = prevBody ? prevBody.scrollTop : 0;

        // Re-render helper — calls the right requestRender based on viewName
        function rerender() {
          if (viewName === 'shop') NPH.activities.requestRenderShops();
          else if (viewName === 'game') NPH.activities.requestRenderGames && NPH.activities.requestRenderGames();
          else NPH.activities.requestRenderActivities();
        }

        // ── Count hidden items ──
        // Catalog: showInActivities === false. Nav: panel-hidden (showInActivities)
        // OR done-hidden members (only over the nav set) — off-bar items are NOT
        // counted as hidden — so "Show hidden (N)" matches what the toggle reveals.
        var hiddenCount = 0;
        for (var ai = 0; ai < viewTags.length; ai++) {
          var sec = allSections.find(function (s) { return s.id === viewTags[ai]; });
          if (sec) for (var aj = 0; aj < sec.items.length; aj++) {
            var hcItem = sec.items[aj];
            if (isNav) {
              if (isNavMember(hcItem) && isNavHiddenItem(hcItem, trackedKeys)) hiddenCount++;
            } else if (hcItem.showInActivities === false) {
              hiddenCount++;
            }
          }
        }

        // .nph-ui-themed opts into the palette's @layer base element
        // styling — bare <button>, <input>, <select> inside the renderer
        // pick up framework chrome automatically. The class lives on this
        // renderer's own wrapper because it overwrites win.bodyEl entirely
        // each render, so the outer setContent wrapper from _renderBrowse
        // doesn't survive.
        var html = '<div class="nph-ui-themed nph-browse-content">';

        // ── View Tabs ──
        html += viewTabsHTML(viewName);

        // ── Toolbar ──
        // Bookmarks aren't tracked — no status to filter on — but the Navigation
        // tab can still contain tracked catalog items, so it gets the SAME
        // ready/cooldown/done status filter group as the All/Activities tabs
        // (Wave 23). The filters simply no-op on untracked rows (bookmarks),
        // which always count as 'available'/'none'.
        var showStatusFilters = viewName === 'all' || viewName === 'activity' || isNav;
        html += '<div class="nph-ui-toolbar nph-activities-toolbar' + (viewName === 'game' ? ' nph-game-toolbar' : '') + '">';

        // Search
        html += '<input class="nph-view-search" style="flex:1;min-width:140px" type="text" placeholder="Search\u2026" value="' + (vs.search || '').replace(/"/g, '&quot;') + '">';

        // Status filter button group (only for views with tracking)
        if (showStatusFilters) {
          var filterDefs = [
            { key: 'available', label: 'Ready' },
            { key: 'cooldown', label: 'Cooldown' },
            { key: 'done', label: 'Done' },
          ];
          html += '<div class="nph-ui-btn-group">';
          for (var fi = 0; fi < filterDefs.length; fi++) {
            var f = filterDefs[fi];
            html += '<button class="' + (filters.has(f.key) ? 'is-active' : '') + '" data-filter="' + f.key + '">' + f.label + '</button>';
          }
          html += '</div>';
        }

        // Game-specific filters (trophy, highscore, sort). Built into a separate
        // string and appended to the toolbar's SECOND row (.nph-game-filters)
        // below, so they wrap onto their own line instead of crowding the action
        // row.
        var gameFiltersHtml = '';
        if (viewName === 'game') {
          var gameFilters = vs.gameFilters || { trophy: new Set(), highscore: 'all', sort: 'default' };
          var trophySet = gameFilters.trophy;

          // Trophy filter (multi-select). Only games that actually HAVE a trophy
          // to award participate — see the filter logic below. The four tiers
          // answer the two real questions: "None" = trophy available but not yet
          // earned (still outstanding); Bronze/Silver = earned but upgradeable;
          // Gold = maxed. Games with no trophy at all never match any tier.
          var trophyDefs = [
            { key: 'gold', label: 'Gold' },
            { key: 'silver', label: 'Silver' },
            { key: 'bronze', label: 'Bronze' },
            { key: 'none', label: 'None', title: 'Has a trophy you haven\'t earned yet' },
          ];
          gameFiltersHtml += '<div class="nph-ui-btn-group nph-trophy-filter">';
          for (var ti = 0; ti < trophyDefs.length; ti++) {
            var td = trophyDefs[ti];
            gameFiltersHtml += '<button class="' + (trophySet.has(td.key) ? 'is-active' : '') + '" data-trophy-filter="' + td.key + '" title="' + (td.title || td.label) + '">' + td.label + '</button>';
          }
          gameFiltersHtml += '</div>';

          // Highscore filter
          gameFiltersHtml += '<select class="nph-game-filter" data-game-filter="highscore" title="Score table">';
          gameFiltersHtml += '<option value="all"' + (gameFilters.highscore === 'all' ? ' selected' : '') + '>Score: All</option>';
          gameFiltersHtml += '<option value="has-score"' + (gameFilters.highscore === 'has-score' ? ' selected' : '') + '>Has Score Table</option>';
          gameFiltersHtml += '<option value="no-score"' + (gameFilters.highscore === 'no-score' ? ' selected' : '') + '>No Score Table</option>';
          gameFiltersHtml += '<option value="scored"' + (gameFilters.highscore === 'scored' ? ' selected' : '') + '>Scored (has entry)</option>';
          gameFiltersHtml += '<option value="unscored"' + (gameFilters.highscore === 'unscored' ? ' selected' : '') + '>Not Yet Scored</option>';
          gameFiltersHtml += '</select>';

          // Sort selector. 'default' falls back to the per-section tag order.
          // 'tracked-first' bubbles trophy/score games to the top so games
          // with no progression sit at the bottom of each section.
          gameFiltersHtml += '<select class="nph-game-filter" data-game-filter="sort" title="Sort">';
          gameFiltersHtml += '<option value="default"' + (gameFilters.sort === 'default' ? ' selected' : '') + '>Sort: Default</option>';
          gameFiltersHtml += '<option value="tracked-first"' + (gameFilters.sort === 'tracked-first' ? ' selected' : '') + '>Trophy/Score First</option>';
          gameFiltersHtml += '<option value="alpha"' + (gameFilters.sort === 'alpha' ? ' selected' : '') + '>A → Z</option>';
          gameFiltersHtml += '<option value="score-desc"' + (gameFilters.sort === 'score-desc' ? ' selected' : '') + '>My Score (high → low)</option>';
          gameFiltersHtml += '<option value="trophy-tier"' + (gameFilters.sort === 'trophy-tier' ? ' selected' : '') + '>Trophy Tier</option>';
          gameFiltersHtml += '</select>';
        }

        // Hidden toggle — catalog tabs AND the Quick Links tab. On the Quick Links
        // tab "hidden" means panel-hidden (showInActivities:false, via "Hide from
        // panel") or done-hidden rows (hideWhenDoneActivities) — NOT off-bar items,
        // which always stay listed (with a ☆ pin). The toggle reveals hidden rows.
        html += '<label class="nph-show-hidden"><input type="checkbox" ' + (vs.showHidden ? 'checked' : '') + '> Show hidden' + (hiddenCount ? ' (' + hiddenCount + ')' : '') + '</label>';

        // Collapse all + Reorder + New item
        var allCollapsed = viewTags.length > 0 && viewTags.every(function (id) { return !!vs.collapsed[id]; });
        html += '<button data-action="collapse-all">' + (allCollapsed ? 'Expand All' : 'Collapse All') + '</button>';
        if (isNav) {
          // Quick Links toolbar: the SAME "+ New" button the catalog tabs use
          // (opens the unified editor as a new quick link, section defaulting to
          // Bookmarks) plus the reorder toggle. The Quick Links tab IS the
          // bookmark-management surface now, so the old Add/Manage-bookmarks
          // buttons are gone.
          html += '<button data-action="nav-new-quicklink">+ New</button>';
          html += '<button class="' + (reorderMode ? 'is-active' : '') + '" data-action="toggle-reorder">' + (reorderMode ? 'Done' : 'Reorder') + '</button>';
        } else if (viewName === 'bookmark') {
          // Bookmarks are browse-and-launch only here. CRUD (add/edit/reorder)
          // lives in the dedicated bookmarks panel, NOT the activity item editor
          // (whose New/Edit dropdown only knows activity/shop/game). Both buttons
          // route to the same public opener; guarded in case the bookmarks module
          // isn't loaded.
          html += '<button data-action="bookmark-new">+ New</button>';
          html += '<button data-action="bookmark-manage">Manage…</button>';
        } else {
          html += '<button data-action="new-item-toolbar">+ New</button>';
          html += '<button class="' + (reorderMode ? 'is-active' : '') + '" data-action="toggle-reorder">' + (reorderMode ? 'Done' : 'Reorder') + '</button>';
          // Sync is a game-view action; lives on the action row next to New/Reorder.
          if (viewName === 'game') html += '<button data-action="sync-scores" title="Sync scores & trophies from your account">⟳ Sync</button>';
        }
        // Game view: second toolbar row — the filter chips/selects wrap onto
        // their own line (.nph-game-filters has flex-basis:100%) so the action
        // row above stays clean.
        if (viewName === 'game' && gameFiltersHtml) {
          html += '<div class="nph-game-filters">' + gameFiltersHtml + '</div>';
        }
        html += '</div>';

        // ── Body ──
        html += '<div class="nph-activities-body' + (reorderMode ? ' nph-reorder-active' : '') + '">';
        var totalVisible = 0;
        var renderedSections = []; // track visible sections for reorder

        // Quick Links: surface tagless ("uncategorized") items. A quick link with
        // no section renders directly on the bar but otherwise has no section row
        // here, so it would be invisible in this tab. Synthesize a trailing
        // "Uncategorized" section from the loose bucket so those items stay
        // visible + manageable. Nav-only; catalog tabs are unaffected.
        var LOOSE_SECTION_ID = '__uncategorized__';
        var looseSection = null;
        var renderTags = viewTags;
        if (isNav) {
          var looseSrc = (allSections.looseItems || []);
          // Show the bucket whenever it has items, OR always in reorder mode so
          // there's an empty drop target to drag an item OUT of its section
          // (dropping here clears the item's section tag → directly on the bar).
          if (looseSrc.length || reorderMode) {
            looseSection = {
              id: LOOSE_SECTION_ID, title: 'Uncategorized',
              order: 999999, showInMenu: true, isCustom: false,
              items: looseSrc.slice(),
            };
            renderTags = viewTags.concat([LOOSE_SECTION_ID]);
          }
        }

        for (var si2 = 0; si2 < renderTags.length; si2++) {
          var sectionId = renderTags[si2];
          var section = sectionId === LOOSE_SECTION_ID
            ? looseSection
            : allSections.find(function (s) { return s.id === sectionId; });
          if (!section) continue;

          // Split items into active (matching tab category) and ghost (other
          // categories). Navigation never ghosts — every nav-set member across
          // all categories is a first-class row — so isFiltered is false for it.
          var isFiltered = !isNav && viewName !== 'all';
          var activeItems = [];
          var ghostItems = [];

          for (var fi2 = 0; fi2 < section.items.length; fi2++) {
            var candidate = section.items[fi2];
            if (isNav) {
              // Navigation: source = nav set only. Apply the SAME status filter
              // and Show-hidden machinery as the catalog tabs (Wave 23). The nav
              // "hidden" axis = off-bar members OR done-hidden rows; when Show
              // hidden is off they're excluded, when on they're listed (dimmed).
              if (!isNavMember(candidate)) continue;
              if (isNavHiddenItem(candidate, trackedKeys) && !vs.showHidden) continue;
              if (search && candidate.label.toLowerCase().indexOf(search) === -1) continue;
              var navInfo = NPH.activities.getItemStatusInfo(candidate, trackedKeys);
              var navStatus = (navInfo.status === 'none') ? 'available' : navInfo.status;
              if (!filters.has(navStatus)) continue;
              activeItems.push(candidate);
              continue;
            }
            // Quick links (category 'quick-link'/'bookmark') are panel-only via
            // the Quick Links tab + the bar — never in catalog tabs. Built-in
            // quick links MIRROR activities (same labels + section tags), so
            // without this guard they'd fall through to the ghost split below
            // and render as dimmed duplicate rows next to their catalog original.
            // Symmetric to the nav branch's isNavMember filter above.
            if (NPH.activities.isQuickLink(candidate)) continue;
            var isHidden = candidate.showInActivities === false;
            if (isHidden && !vs.showHidden) continue;
            if (search && candidate.label.toLowerCase().indexOf(search) === -1) continue;
            var cInfo = NPH.activities.getItemStatusInfo(candidate, trackedKeys);
            var effectiveStatus = (cInfo.status === 'none') ? 'available' : cInfo.status;
            if (!filters.has(effectiveStatus)) continue;

            // Game-specific filters
            if (viewName === 'game' && vs.gameFilters) {
              var gd = candidate.gameData || {};
              var gf = vs.gameFilters;

              // Trophy filter — only games that actually HAVE a trophy to award
              // participate (empty selection = show all). This is what makes the
              // tiers useful: "None" means a trophy is available but unearned
              // (still outstanding), Bronze/Silver are earned-but-upgradeable,
              // Gold is maxed. Games with no trophy table never match any tier,
              // so they don't pollute the "None" view.
              if (gf.trophy && gf.trophy.size > 0) {
                if (!gd.hasTrophy) continue;
                if (!gf.trophy.has(gd.trophy || 'none')) continue;
              }

              // Highscore filter. "Not Yet Scored" only means games that HAVE a
              // score table but no entry yet — never games that can't be scored
              // at all (no score table). "Scored" implies a table by definition.
              if (gf.highscore !== 'all') {
                if (gf.highscore === 'has-score' && !gd.hasScore) continue;
                if (gf.highscore === 'no-score' && gd.hasScore) continue;
                if (gf.highscore === 'scored' && !gd.highscore) continue;
                if (gf.highscore === 'unscored' && (!gd.hasScore || gd.highscore)) continue;
              }
            }

            if (isFiltered && candidate.category !== viewName) {
              ghostItems.push(candidate);
            } else {
              activeItems.push(candidate);
            }
          }


          // Keep the synthetic Uncategorized bucket rendered while reordering even
          // when empty, so it stays a valid drop target for un-filing items.
          var keepEmpty = sectionId === LOOSE_SECTION_ID && reorderMode;
          if (activeItems.length === 0 && !keepEmpty) continue;
          totalVisible += activeItems.length;

          // Merge active + ghost by _tagOrder for display (ghosts interleaved at their natural position)
          var allItemsInSection = activeItems.concat(ghostItems);
          allItemsInSection.sort(function (a, b) { return (a._tagOrder || 999) - (b._tagOrder || 999); });

          // Game-view sort overrides — applied on top of _tagOrder. We only
          // re-sort the active items (ghosts stay in their natural position).
          if (viewName === 'game' && vs.gameFilters && vs.gameFilters.sort && vs.gameFilters.sort !== 'default' && !reorderMode) {
            var TROPHY_RANK = { gold: 0, silver: 1, bronze: 2, none: 3 };
            var sortMode = vs.gameFilters.sort;
            allItemsInSection.sort(function (a, b) {
              var ag = a.gameData || {}, bg = b.gameData || {};
              if (sortMode === 'tracked-first') {
                var aTracked = ag.hasTrophy || ag.hasScore ? 0 : 1;
                var bTracked = bg.hasTrophy || bg.hasScore ? 0 : 1;
                if (aTracked !== bTracked) return aTracked - bTracked;
                return (a._tagOrder || 999) - (b._tagOrder || 999);
              }
              if (sortMode === 'alpha') {
                return (a.label || '').localeCompare(b.label || '');
              }
              if (sortMode === 'score-desc') {
                var as = ag.highscore || -1, bs = bg.highscore || -1;
                if (bs !== as) return bs - as;
                return (a.label || '').localeCompare(b.label || '');
              }
              if (sortMode === 'trophy-tier') {
                var ar = TROPHY_RANK[ag.trophy || 'none'];
                var br = TROPHY_RANK[bg.trophy || 'none'];
                if (ar !== br) return ar - br;
                return (a.label || '').localeCompare(b.label || '');
              }
              return 0;
            });
          }
          // Track only active items for reorder purposes. The synthetic
          // "Uncategorized" bucket is not a real section, so it never joins the
          // section-reorder set (it can't be dragged or written to overrides).
          if (sectionId !== LOOSE_SECTION_ID) {
            renderedSections.push({ id: sectionId, order: section.order, items: activeItems });
          }

          var isCollapsed = !!vs.collapsed[sectionId];
          // The "(hidden from Quick Links)" tag is a Quick Links concern only —
          // catalog tabs are pure browsers and don't surface nav-membership state.
          var isNavHidden = isNav && section.showInMenu === false;
          var sectionTitleHtml = section.title
            + (isNavHidden ? ' <span class="nph-section-nav-hidden nph-ui-text-xxs nph-ui-text-dim">(hidden from Quick Links)</span>' : '');
          var sectionMeta = activeItems.length + ' item' + (activeItems.length !== 1 ? 's' : '');

          // Build item list body
          var sectionBody = '<ul class="nph-reorder-list">';
          for (var ii2 = 0; ii2 < allItemsInSection.length; ii2++) {
            var item = allItemsInSection[ii2];
            var isGhost = isFiltered && item.category !== viewName;
            var itemClass = 'nph-reorder-item';
            // Navigation: off-bar members (showInMenu === false) OR done-hidden
            // rows are the "dimmed" state. Catalog tabs: showInActivities === false
            // is the dim state.
            var itemOffBar = isNav && item.showInMenu === false;
            var itemNavHidden = isNav && isNavHiddenItem(item, trackedKeys);
            if (isGhost) itemClass += ' is-ghost';
            else if (itemNavHidden) itemClass += ' is-hidden';
            else if (!isNav && item.showInActivities === false) itemClass += ' is-hidden';

            // Compute status dot + badge (matching nav bar format)
            var dotHtml = item.key ? '<span class="nph-ui-dot nph-ui-dot-none"></span>' : '';
            var badgeHtml = '';
            if (!item.hideStatus && item.key) {
              var tk = NPH.activities.trackKeyOf(item);
              var isTracked = trackedKeys.has(tk) || item.markOnClick;
              var entry = isTracked ? NPH.getEntry(tk) : null;
              var status = isTracked ? NPH.activities.getStatus(entry) : 'none';
              var badge = '';
              var badgeClass = status;

              if (item.timeWindows) {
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
                }
              } else if (status === 'cooldown') {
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

              if (!isGhost && !item.hideStatus && status === 'done') itemClass += ' is-done';
              dotHtml = '<span class="nph-ui-dot nph-ui-dot-' + status + '"></span>';
              if (badge) badgeHtml = '<span class="nph-ui-text-xs ' + NPH.ui.countTextClass(badgeClass) + '">' + badge + '</span>';
            }

            // Game data display: trophy slot (owned tier coloured, placeholder
            // outlined when game has a trophy table but user hasn't earned
            // one), score + ranking, and a high-scores link for games that
            // have a competitive table.
            var gameInfoHtml = '';
            if (viewName === 'game' && item.gameData) {
              var gdi = item.gameData;
              var parts = [];
              if (gdi.highscore) parts.push(gdi.highscore.toLocaleString());
              if (gdi.ranking) parts.push(gdi.ranking);
              var hsLinkHtml = '';
              if (gdi.hasScore && gdi.scoreIds && gdi.scoreIds.length) {
                hsLinkHtml = '<a class="nph-game-hs-link" href="/highscores.phtml?game_id=' + gdi.scoreIds[0]
                  + '" title="View high scores" onclick="event.stopPropagation()">#</a>';
              }
              var trophyHtml = '';
              if (gdi.trophy && gdi.trophy !== 'none') {
                trophyHtml = '<span class="nph-trophy nph-trophy-' + gdi.trophy + '" title="' + gdi.trophy + ' trophy"></span>';
              } else if (gdi.hasTrophy) {
                trophyHtml = '<span class="nph-trophy nph-trophy-placeholder" title="No trophy yet"></span>';
              }
              var bodyHtml = parts.length ? parts.join(' · ') : '';
              if (trophyHtml || bodyHtml || hsLinkHtml) {
                gameInfoHtml = '<span class="nph-game-info" style="margin-left:auto;font-size:var(--nph-ui-fs-xs);opacity:0.85;white-space:nowrap;display:inline-flex;align-items:center;gap:4px">'
                  + trophyHtml + (bodyHtml ? '<span>' + bodyHtml + '</span>' : '') + hsLinkHtml + '</span>';
              }
            }

            var rowTrackKey = NPH.activities.trackKeyOf(item);
            var markAttr = !isGhost && item.markOnClick ? ' data-mark-key="' + rowTrackKey + '"' : '';
            var fetchAttr = !isGhost && item.fetchOnClick
              ? ' data-fetch-url="' + item.fetchOnClick.url + '" data-fetch-key="' + rowTrackKey + '" data-fetch-label="' + item.label + '" data-fetch-max="' + (item.fetchOnClick.maxCount || 20) + '"'
              : '';

            var itemOpenMode = item.openMode || 'tab';
            var targetAttr = itemOpenMode === 'newtab' ? ' target="_blank"' : '';
            // Both window modes route through the data-open-window click handler;
            // 'window-bare' additionally flags the iframe for chrome stripping.
            var windowAttr = (itemOpenMode === 'window' || itemOpenMode === 'window-bare')
              ? ' data-open-window="1"' + (itemOpenMode === 'window-bare' ? ' data-window-bare="1"' : '')
              : '';

            if (reorderMode) {
              sectionBody += '<li class="' + itemClass + '" data-activity-key="' + item.key + '" data-section-id="' + sectionId + '">'
                + '<span class="nph-reorder-grip">\u2261</span>'
                + dotHtml
                + '<span class="nph-reorder-label">' + item.label + '</span>'
                + badgeHtml
                + gameInfoHtml
                + '</li>';
            } else {
              sectionBody += '<li class="' + itemClass + '"' + markAttr + fetchAttr + windowAttr + ' data-activity-key="' + item.key + '" data-section-id="' + sectionId + '">'
                + '<a class="nph-item-link" href="' + item.url + '"' + targetAttr + '>'
                + dotHtml
                + '<span class="nph-reorder-label">' + item.label + '</span>'
                + badgeHtml
                + gameInfoHtml
                + '</a>'
                + '</li>';
            }
          }
          sectionBody += '</ul>';

          html += NPH.ui.collapseHTML({
            id: sectionId,
            title: sectionTitleHtml,
            meta: sectionMeta,
            body: sectionBody,
            open: !isCollapsed,
            headClass: 'nph-collapse-section',
          });
        }

        if (totalVisible === 0) {
          html += '<div class="nph-ui-empty">' + (isNav
            ? 'Nothing in your Quick Links yet. Add items from the Activities / Shops / Games tabs (right-click → “Copy to Quick Links”), or use “+ New” above to add a quick link.'
            : 'No items match your filters') + '</div>';
        }

        html += '</div>'; // close nph-activities-body
        html += '</div>'; // close nph-browse-content
        win.setContent(html);

        var container = win.bodyEl;
        var newBody = container.querySelector('.nph-activities-body');
        if (newBody) newBody.scrollTop = scrollTop;

        // ── Event bindings ──

        // View tabs
        bindViewTabs(container);

        // Collapse all toggle
        var collapseAllBtn = container.querySelector('[data-action="collapse-all"]');
        if (collapseAllBtn) {
          collapseAllBtn.addEventListener('click', function () {
            var anyOpen = renderTags.some(function (id) { return !vs.collapsed[id]; });
            for (var ci3 = 0; ci3 < renderTags.length; ci3++) {
              vs.collapsed[renderTags[ci3]] = anyOpen;
            }
            rerender();
          });
        }

        // New item toolbar button
        var newItemToolbarBtn = container.querySelector('[data-action="new-item-toolbar"]');
        if (newItemToolbarBtn) {
          newItemToolbarBtn.addEventListener('click', function () {
            NPH.activities.openItemEditor(null, { rerender: rerender });
          });
        }

        // Bookmark view: "+ New" and "Manage…" both open the dedicated
        // bookmarks panel (the public opener), which owns all bookmark CRUD.
        function openBookmarksPanel() {
          if (NPH.bookmarks && typeof NPH.bookmarks.openPanel === 'function') {
            NPH.bookmarks.openPanel();
          } else if (NPH.ui && NPH.ui.showToast) {
            NPH.ui.showToast('Bookmarks module not available', { type: 'error' });
          }
        }
        var bookmarkManageBtn = container.querySelector('[data-action="bookmark-manage"]');
        if (bookmarkManageBtn) bookmarkManageBtn.addEventListener('click', openBookmarksPanel);
        var bookmarkNewBtn = container.querySelector('[data-action="bookmark-new"]');
        if (bookmarkNewBtn) bookmarkNewBtn.addEventListener('click', openBookmarksPanel);

        // Quick Links toolbar "+ New": open the unified editor as a new quick
        // link (category 'bookmark'), section defaulting to Bookmarks. After a
        // write the editor's rerender re-renders both the bar and this panel.
        function navRerenderAndBar() { NPH.activities.requestRenderMenu(); rerender(); }
        var navNewBtn = container.querySelector('[data-action="nav-new-quicklink"]');
        if (navNewBtn) navNewBtn.addEventListener('click', function () {
          NPH.activities.openItemEditor(null, { category: 'bookmark', rerender: navRerenderAndBar });
        });

        // Sync scores button — loads scores + trophies pages in hidden iframes,
        // surfacing a live progress notification across the two stages.
        var syncBtn = container.querySelector('[data-action="sync-scores"]');
        if (syncBtn) {
          syncBtn.addEventListener('click', function () {
            if (syncBtn.dataset.busy) return;
            syncBtn.dataset.busy = '1';
            // Live progress notification (two stages: scores → trophies). Lingers
            // briefly on success, then auto-dismisses.
            var syncHandle = (typeof NPH.notify === 'function')
              ? NPH.notify('Syncing game scores…', {
                  state: 'running', source: 'tracker', group: 'Games',
                  progress: { done: 0, total: 2 },
                })
              : null;
            syncBtn.disabled = true;
            syncBtn.textContent = 'Syncing\u2026';

            function restoreBtn() {
              syncBtn.disabled = false;
              delete syncBtn.dataset.busy;
              syncBtn.textContent = '⟳ Sync';
            }

            function loadHidden(url, cb) {
              var iframe = document.createElement('iframe');
              iframe.style.cssText = 'position:fixed;width:0;height:0;border:none;opacity:0;pointer-events:none;';
              document.body.appendChild(iframe);
              var done = false;
              function finish() { if (done) return; done = true; iframe.remove(); cb(); }
              iframe.addEventListener('load', function () { setTimeout(finish, 2000); });
              // Safety net — never let a stuck/blocked iframe hang the sync.
              setTimeout(finish, 15000);
              iframe.src = url;
            }

            // Load scores first, then trophies, then rerender
            loadHidden('https://www.neopets.com/mygamescores.phtml', function () {
              if (syncHandle) syncHandle.update({ message: 'Scores synced — fetching trophies…', progress: { done: 1, total: 2 } });
              loadHidden('https://www.neopets.com/prizes.phtml', function () {
                if (syncHandle) syncHandle.update({ state: 'success', message: 'Scores & trophies synced', progress: { done: 2, total: 2 } });
                else if (NPH.ui && NPH.ui.showToast) NPH.ui.showToast('Scores & trophies synced', { type: 'success' });
                restoreBtn();
                rerender();
              });
            });
          });
        }

        // Reorder toggle
        var reorderBtn = container.querySelector('[data-action="toggle-reorder"]');
        if (reorderBtn) {
          reorderBtn.addEventListener('click', function () {
            vs.reorderMode = !vs.reorderMode;
            rerender();
          });
        }

        // ── Drag-reorder (jQuery UI Sortable via NPH.ui.sortable factory) ──
        if (reorderMode) {
          var body = container.querySelector('.nph-activities-body');
          if (body) {
            // Step 1: Mark each .nph-ui-collapse as a sortable section
            body.querySelectorAll('.nph-ui-collapse[data-collapse]').forEach(function (el) {
              el.classList.add('nph-sortable-section');
              el.dataset.section = el.dataset.collapse;
            });

            // Step 2: Item sortable on each reorder list (with cross-section moves)
            //
            // Persist the section's item order as the authoritative ID list:
            // setSectionOverride(secId, 'order', [...ids]). IDs are read straight
            // off data-activity-key, so bookmark bm:<uuid> ids and activity keys
            // interleave naturally in one array. This reorder-on-the-tab path is
            // now the sole writer of section `order` (the bar's in-window Manage UI
            // was removed in Wave 22).
            function sectionIdOfList(listEl) {
              var wrapper = listEl.closest('.nph-sortable-section');
              return wrapper ? wrapper.dataset.section : null;
            }
            function persistItemOrder(listEl, secId) {
              if (!secId) return;
              var ids = [];
              listEl.querySelectorAll('.nph-reorder-item:not(.is-ghost)[data-activity-key]').forEach(function (row) {
                ids.push(row.dataset.activityKey);
              });
              NPH.activities.setSectionOverride(secId, 'order', ids);
            }
            body.querySelectorAll('.nph-reorder-list').forEach(function (grid) {
              NPH.ui.sortable(grid, {
                items: '.nph-reorder-item:not(.is-ghost)',
                connectWith: '.nph-reorder-list',
                onMove: function (card, from, to) {
                  // Cross-section move: rewrite the card's section tags so the
                  // item belongs to the destination section, then persist BOTH
                  // affected sections' authoritative ID lists.
                  var cardKey = card.dataset.activityKey;
                  var oldSecId = card.dataset.sectionId;
                  var newSecId = to ? sectionIdOfList(to) : null;
                  if (cardKey && newSecId && oldSecId !== newSecId) {
                    // Resolve current tags from overrides → item def → provider
                    // record. Provider items (e.g. bookmarks, bm:<uuid>) have no
                    // getItemDef entry, so fall back to their live section record
                    // so cross-section drag re-files them too (an itemOverride
                    // `tags` value overrides the bookmark's own folder in the merge).
                    var itemDef = NPH.activities.getItemDef(cardKey);
                    var existingOverrides = (NPH.activities.getSettings().itemOverrides || {})[cardKey] || {};
                    var providerItem = null;
                    for (var pasi = 0; pasi < allSections.length && !providerItem; pasi++) {
                      providerItem = allSections[pasi].items.find(function (it) { return it.key === cardKey; });
                    }
                    var mergedTags = existingOverrides.tags
                      || (itemDef && itemDef.tags)
                      || (providerItem && providerItem.tags)
                      || [];
                    var newTags = mergedTags.filter(function (t) { return t.tag !== oldSecId; });
                    // Dropping into the synthetic "Uncategorized" bucket means NO
                    // section — leave tags empty so the item renders directly on
                    // the bar, rather than tagging it with the bucket's pseudo-id.
                    if (newSecId !== LOOSE_SECTION_ID
                        && !newTags.some(function (t) { return t.tag === newSecId; })) {
                      newTags.push({ tag: newSecId });
                    }
                    NPH.activities.setItemOverride(cardKey, 'tags', newTags);
                    card.dataset.sectionId = newSecId;
                  }
                  if (from) persistItemOrder(from, sectionIdOfList(from));
                  if (to) persistItemOrder(to, sectionIdOfList(to));

                  // Persist to nav menu but don't rerender — sortable already moved the DOM
                  NPH.activities.requestRenderMenu();
                },
                onReorder: function (container) {
                  persistItemOrder(container, sectionIdOfList(container));

                  // Persist to nav menu but don't rerender the panel — sortable already moved the DOM
                  NPH.activities.requestRenderMenu();
                },
              });
            });

            // Step 3: Section sortable on the body (no cross-list — sections only reorder within body)
            var wrappers = body.querySelectorAll('.nph-sortable-section');
            if (wrappers.length > 1) {
              NPH.ui.sortable(body, {
                items: '.nph-sortable-section',
                handle: '.nph-ui-collapse-header',
                placeholder: 'nph-ui-sortable-section-placeholder',
                onReorder: function (_container, sorted) {
                  for (var wi = 0; wi < sorted.length; wi++) {
                    NPH.activities.setSectionOverride(sorted[wi].dataset.section, 'sectionOrder', (wi + 1) * 10);
                  }
                  NPH.activities.requestRenderMenu();
                  rerender();
                },
              });
            }
          }

          // Prevent card navigation in reorder mode
          container.querySelectorAll('.nph-banner-card').forEach(function (card) {
            card.addEventListener('click', function (e) { e.preventDefault(); });
          });
        }

        // Section collapse/expand via reusable component
        NPH.ui.bindCollapses(container, function (secId, isOpen) {
          vs.collapsed[secId] = !isOpen;
        });

        // Section right-click context menu
        container.querySelectorAll('.nph-ui-collapse-header').forEach(function (hdr) {
          var section = hdr.closest('.nph-ui-collapse');
          if (!section || !section.dataset.collapse) return;

          hdr.addEventListener('contextmenu', function (e) {
            e.preventDefault();
            TB.dismissContextMenu();

            var secId = section.dataset.collapse;
            var sec = allSections.find(function (s) { return s.id === secId; });
            if (!sec) return;
            var navHidden = sec.showInMenu === false;
            var secIdx = renderedSections.findIndex(function (s) { return s.id === secId; });
            var canMoveUp = secIdx > 0;
            var canMoveDown = secIdx < renderedSections.length - 1;

            function rerenderAndPersist() { NPH.activities.requestRenderMenu(); rerender(); }

            var items = [
              { label: '+ New Section\u2026', onClick: function () {
                var name = prompt('New section name:');
                if (!name || !name.trim()) return;
                name = name.trim();
                var newId = 'custom-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
                NPH.activities.addCustomCategory(newId, name, 99);
                rerenderAndPersist();
              }},
              { label: '+ New Item\u2026', onClick: function () {
                NPH.activities.openItemEditor(null, { sectionId: secId, rerender: rerender });
              }},
              '---',
            ];
            if (canMoveUp) items.push({ label: '\u2191 Move Up', onClick: function () {
              var swapSec = renderedSections[secIdx - 1];
              var myOrder = renderedSections[secIdx].order;
              var theirOrder = swapSec.order;
              if (myOrder === theirOrder) theirOrder = myOrder + 1;
              NPH.activities.setSectionOverride(secId, 'sectionOrder', theirOrder);
              NPH.activities.setSectionOverride(swapSec.id, 'sectionOrder', myOrder);
              rerenderAndPersist();
            }});
            if (canMoveDown) items.push({ label: '\u2193 Move Down', onClick: function () {
              var swapSec = renderedSections[secIdx + 1];
              var myOrder = renderedSections[secIdx].order;
              var theirOrder = swapSec.order;
              if (myOrder === theirOrder) theirOrder = myOrder - 1;
              NPH.activities.setSectionOverride(secId, 'sectionOrder', theirOrder);
              NPH.activities.setSectionOverride(swapSec.id, 'sectionOrder', myOrder);
              rerenderAndPersist();
            }});
            if (canMoveUp || canMoveDown) items.push('---');
            // Section bar-membership toggle is a Quick Links concern only \u2014 the
            // catalog tabs (Activities/Shops/Games) are pure browsers now, so we
            // don't surface nav-membership wording on their section menus.
            if (isNav) {
              items.push({
                label: (navHidden ? '\u2713 ' : '') + 'Hide from Quick Links',
                onClick: function () {
                  NPH.activities.setSectionOverride(secId, 'showInMenu', navHidden ? true : false);
                  rerenderAndPersist();
                },
              });
              items.push('---');
            }
            items.push({ label: 'Rename Section\u2026', onClick: function () {
              var newName = prompt('Rename section:', sec.title);
              if (!newName || !newName.trim()) return;
              NPH.activities.setSectionOverride(secId, 'label', newName.trim());
              rerenderAndPersist();
            }});
            items.push({ label: 'Delete Section', onClick: function () {
              if (!confirm('Delete section "' + sec.title + '"? Items will return to their default sections.')) return;
              NPH.activities.deleteSection(secId);
              rerenderAndPersist();
            }});

            NPH.ui.menu({ x: e.clientX, y: e.clientY, items: items });
          });
        });

        // Search (debounced)
        var searchInput = container.querySelector('.nph-view-search');
        if (searchInput) {
          var searchTimer = null;
          searchInput.addEventListener('input', function () {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(function () {
              vs.search = searchInput.value;
              rerender();
            }, 300);
          });
          searchInput.focus();
          searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length);
        }

        // Category dropdown


        // Status pills
        container.querySelectorAll('button[data-filter]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var fk = btn.dataset.filter;
            if (filters.has(fk)) {
              filters.delete(fk);
              if (fk === 'available') filters.delete('none');
            } else {
              filters.add(fk);
              if (fk === 'available') filters.add('none');
            }
            // Ensure at least one filter is active
            if (!filters.has('available') && !filters.has('cooldown') && !filters.has('done')) {
              filters.add('available'); filters.add('cooldown'); filters.add('done'); filters.add('none');
            }
            vs.filters = filters;
            saveViewPrefs();
            rerender();
          });
        });

        // Game trophy filter buttons (multi-select toggle)
        container.querySelectorAll('[data-trophy-filter]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            if (!vs.gameFilters) vs.gameFilters = { trophy: new Set(), highscore: 'all' };
            if (!(vs.gameFilters.trophy instanceof Set)) vs.gameFilters.trophy = new Set();
            var val = btn.dataset.trophyFilter;
            if (vs.gameFilters.trophy.has(val)) {
              vs.gameFilters.trophy.delete(val);
            } else {
              vs.gameFilters.trophy.add(val);
            }
            saveViewPrefs();
            rerender();
          });
        });

        // Game highscore filter dropdown
        container.querySelectorAll('.nph-game-filter').forEach(function (sel) {
          sel.addEventListener('change', function () {
            var filterName = sel.dataset.gameFilter;
            if (!vs.gameFilters) vs.gameFilters = { trophy: 'all', highscore: 'all' };
            vs.gameFilters[filterName] = sel.value;
            saveViewPrefs();
            rerender();
          });
        });

        // Show hidden checkbox
        var showHiddenCb = container.querySelector('.nph-show-hidden input');
        if (showHiddenCb) {
          showHiddenCb.addEventListener('change', function () {
            vs.showHidden = showHiddenCb.checked;
            saveViewPrefs();
            rerender();
          });
        }

        // Fetch-on-click: intercept clicks on minigame cards
        container.querySelectorAll('[data-fetch-url]').forEach(function (card) {
          card.addEventListener('click', function (e) {
            e.preventDefault();
            NPH.activities.handleFetchClick(card.dataset.fetchKey, card.dataset.fetchLabel, card.dataset.fetchUrl, parseInt(card.dataset.fetchMax) || 20);
          });
        });

        // Open-in-window: load URL in floating iframe window
        container.querySelectorAll('[data-open-window]').forEach(function (card) {
          var link = card.querySelector('a');
          if (!link) return;
          link.addEventListener('click', function (e) {
            e.preventDefault();
            var url = link.href;
            var label = card.querySelector('.nph-reorder-label');
            var title = label ? label.textContent : 'Page';
            var fw = NPH.ui.window({
              resizable: true,
              persistPosition: true,
              minimizable: true,
              closable: true,
              id: 'nph-page-' + (card.dataset.activityKey || 'view'),
              title: title,
              width: 800,
              height: 600,
              minWidth: 400,
              minHeight: 300,
            });
            // Build the iframe via DOM (not an HTML string) so the URL can't
            // break out of the src attribute. data-window-bare flags it into
            // nph-iframe-bootstrap's chrome strip (read via dataset.nphCleanup).
            var cardFrame = document.createElement('iframe');
            if (card.dataset.windowBare) cardFrame.dataset.nphCleanup = '1';
            cardFrame.style.cssText = 'width:100%;height:100%;border:none;background:#fff';
            fw.setContent(cardFrame);
            cardFrame.src = url;
            // Mark done if markOnClick
            var mk = card.dataset.markKey;
            if (mk) { NPH.activities.markDone(mk); window.dispatchEvent(new Event('nph:update')); }
          });
        });

        // Right-click context menu for items
        container.querySelectorAll('.nph-reorder-item[data-activity-key]').forEach(function (card) {
          card.addEventListener('contextmenu', function (e) {
            e.preventDefault();
            TB.dismissContextMenu();

            var key = card.dataset.activityKey;
            var currentSecId = card.dataset.sectionId;
            var actItem = null;
            for (var asi = 0; asi < allSections.length; asi++) {
              actItem = allSections[asi].items.find(function (it) { return it.key === key; });
              if (actItem) break;
            }
            if (!actItem) return;

            // ── Quick Links (Navigation) tab context menu (Wave 23) ──
            // Mirrors the catalog item menu (✓-prefixed toggles), nav-flavored:
            //   • Hide/Show on nav bar      → showInMenu              (replaces the
            //                                  old "Remove from nav bar"; same effect
            //                                  as the ★ pin)
            //   • Hide from nav bar when done  → hideWhenDoneMenu       (tracked only)
            //   • Hide from panel when done    → hideWhenDoneActivities (tracked only)
            //   • Remove quick link         → drop from the nav SET entirely
            //                                  (bookmark → delete; catalog item →
            //                                  clear nav placement)
            // plus Open / Edit (bookmark vs catalog item).
            if (isNav) {
              var navIsBookmark = actItem.category === 'bookmark';
              var navOnBar = actItem.showInMenu !== false;
              // Tracked = has a detector key or markOnClick (only tracked items have
              // a "done" state, so the when-done toggles are tracked-only).
              var navIsTracked = !!(actItem.key && (trackedKeys.has(NPH.activities.trackKeyOf(actItem)) || actItem.markOnClick));
              var navHideWhenDoneMenu = !!actItem.hideWhenDoneMenu;
              var navHideWhenDonePanel = !!actItem.hideWhenDoneActivities;
              var navHideFromPanel = actItem.showInActivities === false;
              function navRerenderAndBar2() { NPH.activities.requestRenderMenu(); rerender(); }

              // Remove from nav SET: bookmark → NPH.bookmarks.remove; catalog item
              // → delete its showInMenu override AND drop its id from this section's
              // sectionOverrides[sec].order so it has no nav placement left.
              function navRemoveFromSet() {
                if (navIsBookmark) {
                  if (NPH.bookmarks && NPH.bookmarks.remove) NPH.bookmarks.remove(key);
                } else {
                  // Clear the explicit showInMenu override.
                  var s = NPH.activities.getSettings();
                  var ov = (s.itemOverrides || {})[key];
                  if (ov && Object.prototype.hasOwnProperty.call(ov, 'showInMenu')) {
                    delete ov.showInMenu;
                    if (NPH.core && NPH.core.setSetting) NPH.core.setSetting('itemOverrides', s.itemOverrides);
                    else localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
                  }
                  // Drop the id from every section's authoritative order list so it
                  // loses its nav placement (returns to catalog-only ordering).
                  var secOvs = (NPH.activities.getSettings().sectionOverrides) || {};
                  for (var so in secOvs) {
                    var ordArr = secOvs[so] && secOvs[so].order;
                    if (Array.isArray(ordArr) && ordArr.indexOf(key) !== -1) {
                      NPH.activities.setSectionOverride(so, 'order', ordArr.filter(function (id) { return id !== key; }));
                    }
                  }
                }
                navRerenderAndBar2();
              }

              var navMenu = [];
              // Open-behaviour group (overrides the item's default openMode for
              // this click): current tab / new tab / floating window.
              var navOpenItems = openBehaviourMenuItems(actItem.url, actItem.label);
              for (var noi = 0; noi < navOpenItems.length; noi++) navMenu.push(navOpenItems[noi]);
              if (navOpenItems.length) navMenu.push('---');
              if (navIsBookmark) {
                navMenu.push({ label: 'Edit…', onClick: function () { navEditBookmark(key, navRerenderAndBar2); } });
              } else {
                navMenu.push({ label: 'Edit…', onClick: function () { NPH.activities.openItemEditor(key, { rerender: rerender }); } });
              }
              navMenu.push('---');
              // On-bar toggle (same effect as the ★ pin). Replaces "Remove from
              // nav bar"; shows "Show on nav bar" when currently off the bar.
              navMenu.push({ label: navOnBar ? 'Hide from nav bar' : 'Show on nav bar', onClick: function () {
                NPH.activities.setItemOverride(key, 'showInMenu', navOnBar ? false : true);
                navRerenderAndBar2();
              }});
              // When-done toggles — tracked items only (they alone have a done state).
              if (navIsTracked) {
                navMenu.push({ label: (navHideWhenDoneMenu ? '✓ ' : '') + 'Hide from nav bar when done', onClick: function () {
                  NPH.activities.setItemOverride(key, 'hideWhenDoneMenu', !navHideWhenDoneMenu);
                  navRerenderAndBar2();
                }});
                navMenu.push({ label: (navHideWhenDonePanel ? '✓ ' : '') + 'Hide from panel when done', onClick: function () {
                  NPH.activities.setItemOverride(key, 'hideWhenDoneActivities', !navHideWhenDonePanel);
                  navRerenderAndBar2();
                }});
              }
              // Hide from the Quick Links PANEL — independent of bar membership;
              // same showInActivities axis the catalog tabs use. Revealed by
              // "Show hidden". (Off-bar items are NOT auto-hidden from the panel.)
              navMenu.push({ label: (navHideFromPanel ? '✓ ' : '') + 'Hide from panel', onClick: function () {
                NPH.activities.setItemOverride(key, 'showInActivities', navHideFromPanel ? true : false);
                navRerenderAndBar2();
              }});
              navMenu.push('---');
              // Remove from the nav SET entirely.
              navMenu.push({ label: 'Remove quick link', onClick: function () {
                if (navIsBookmark && !confirm('Delete bookmark "' + (actItem.label || key) + '"?')) return;
                navRemoveFromSet();
              }});
              NPH.ui.menu({ x: e.clientX, y: e.clientY, items: navMenu });
              return;
            }

            var isHiddenAct = actItem.showInActivities === false;
            var isTrackable = !!(actItem.key && (trackedKeys.has(NPH.activities.trackKeyOf(actItem)) || actItem.markOnClick));
            var hideDoneAct = !!actItem.hideWhenDoneActivities;
            var hideStatus = !!actItem.hideStatus;

            function rerenderAndPersist() { NPH.activities.requestRenderMenu(); rerender(); }

            // \u2500\u2500 Quick Links membership (Wave 22) \u2500\u2500
            // The catalog tabs (Activities/Shops/Games) are pure browsers. Bar /
            // section-organisation actions moved to the Quick Links tab; the only
            // nav-set action here is a single "Copy to Quick Links" toggle.
            //
            // Plan 19: a catalog item is "in Quick Links" when a mirror quick-link
            // entry ('ql:'+key, trackKey\u2192key) exists and isn't trimmed. Copy CREATES
            // that mirror; Remove deletes it. (Built-in tracked activities ship with
            // their mirror already, so they read as in-Quick-Links by default.)
            var mirrorKey = 'ql:' + key;
            var mirrorDeleted = !!(NPH.activities.getItemOverrides(mirrorKey) || {}).deleted;
            var inQuickLinks = !!NPH.activities.getItemDef(mirrorKey) && !mirrorDeleted;

            // Copy to Quick Links: create (or un-trim) the mirror entry \u2014 a real
            // quick-link that links to the same URL and mirrors this item's status
            // via trackKey. Shows in the Quick Links tab + on the bar.
            function copyToQuickLinks() {
              if (NPH.activities.getItemDef(mirrorKey)) {
                // A trimmed built-in mirror \u2014 just clear its deleted flag.
                NPH.activities.setItemOverride(mirrorKey, 'deleted', false);
              } else {
                var secTag = (actItem.tags && actItem.tags[0] && actItem.tags[0].tag) || '';
                NPH.activities.addCustomItem({
                  key: mirrorKey,
                  label: actItem.label,
                  url: actItem.url,
                  category: 'quick-link',
                  tags: secTag ? [{ tag: secTag, order: 999 }] : [],
                  trackKey: key,
                  markOnClick: !!actItem.markOnClick,
                  fetchOnClick: actItem.fetchOnClick || null,
                  timeWindows: actItem.timeWindows || null,
                });
              }
              rerenderAndPersist();
            }

            // Remove from Quick Links: delete the mirror entry (deleteItem handles
            // both a custom mirror and a built-in one via the persistent `deleted`
            // override). The catalog item itself is untouched.
            function removeFromQuickLinks() {
              NPH.activities.deleteItem(mirrorKey);
              rerenderAndPersist();
            }

            var items = [];
            // Open-behaviour group (overrides the item's default openMode for
            // this click): current tab / new tab / floating window.
            var catOpenItems = openBehaviourMenuItems(actItem.url, actItem.label);
            for (var coi = 0; coi < catOpenItems.length; coi++) items.push(catOpenItems[coi]);
            if (catOpenItems.length) items.push('---');
            items.push({ label: 'Edit\u2026', onClick: function () { NPH.activities.openItemEditor(key, { rerender: rerender }); } });
            items.push('---');
            // Single Quick Links toggle (no bar/section-org actions here anymore).
            if (inQuickLinks) {
              items.push({ label: 'Remove from Quick Links', onClick: removeFromQuickLinks });
            } else {
              items.push({ label: 'Copy to Quick Links', onClick: copyToQuickLinks });
            }
            items.push('---');
            // Activities-panel-only toggles (NOT bar membership).
            if (isTrackable) {
              items.push({ label: (hideStatus ? '\u2713 ' : '') + 'Hide status tracking', onClick: function () {
                NPH.activities.setItemOverride(key, 'hideStatus', !hideStatus);
                rerenderAndPersist();
              }});
            }
            items.push({ label: (isHiddenAct ? '\u2713 ' : '') + 'Hide from Activities', onClick: function () {
              NPH.activities.setItemOverride(key, 'showInActivities', isHiddenAct ? true : false);
              rerenderAndPersist();
            }});
            if (isTrackable) {
              items.push({ label: (hideDoneAct ? '\u2713 ' : '') + 'Hide from Activities when done', onClick: function () {
                NPH.activities.setItemOverride(key, 'hideWhenDoneActivities', !hideDoneAct);
                rerenderAndPersist();
              }});
            }
            items.push('---');
            items.push({ label: 'Delete Item', onClick: function () {
              if (!confirm('Delete "' + actItem.label + '"?')) return;
              NPH.activities.deleteItem(key);
              rerenderAndPersist();
            }});

            NPH.ui.menu({ x: e.clientX, y: e.clientY, items: items });
          });
        });
      }


      // In-tab bookmark edit routes through the unified item editor
      // (NPH.activities.openItemEditor) rather than native prompt() chains.
      // (Adding a quick link is now the toolbar "+ New" → openItemEditor.)
      // Edit a bookmark through the unified item editor. The editor loads the
      // bm: record (via providerItems) and saves via NPH.bookmarks.update.
      function navEditBookmark(id, after) {
        if (!NPH.bookmarks || typeof NPH.bookmarks.update !== 'function') return;
        NPH.activities.openItemEditor(id, {
          rerender: function () {
            NPH.activities.requestRenderMenu();
            if (typeof after === 'function') after();
          },
        });
      }

      // ── View wrappers ──────────────────────────────────────────────────────

      // All view renders go through the shared browse window using the active tab.
      // Navigation is the default tab (Wave 21) when none is set.
      TB.renderActivities = function (data) {
        var view = TB._browseView || 'navigation';
        renderItemView(view, TB._browseWin, data);
      };

      TB.renderShops = function (data) {
        renderItemView('shop', TB._browseWin, data || { sections: NPH.activities.buildMenuSections(NPH.activities.getSettings()), trackedKeys: NPH.activities.getTrackedKeys() });
      };

      TB.renderGames = function (data) {
        renderItemView('game', TB._browseWin, data || { sections: NPH.activities.buildMenuSections(NPH.activities.getSettings()), trackedKeys: NPH.activities.getTrackedKeys() });
      };
    }

    // Install theme overrides once themeBase is fully loaded (by nph-ui).
    // Check for a real method (not just the empty stub from core).
    if (NPH.themeBase && NPH.themeBase.openSettings) {
      installThemeOverrides();
    } else {
      // nph-ui hasn't loaded yet — wait for renderer-ready as a fallback,
      // which fires after the theme calls setRenderer (and nph-ui will be loaded by then).
      window.addEventListener('nph:renderer-ready', installThemeOverrides, { once: true });
    }

    // (The standalone "Reset" settings tab was removed — reset/clear is handled
    // by the Data tab: per-module Reset-to-defaults, Clear all localStorage /
    // IndexedDB, and Factory reset.)

    // ─── Open an item URL with an explicit mode ──────────────────────────────
    // mode: 'current'  → same tab (location.href)
    //       'newtab'   → new browser tab
    //       'window' / 'float' → floating NPH window with an iframe of the url
    //       'window-bare' → floating window with Neopets chrome stripped
    // Mirrors the bar/panel click behaviour but lets a context-menu entry
    // override the item's default openMode for a single click.
    NPH.activities.openItemUrl = function (url, mode, title) {
      if (!url) return;
      if (mode === 'newtab') {
        window.open(url, '_blank');
      } else if (mode === 'window' || mode === 'float' || mode === 'window-bare') {
        if (NPH.ui && typeof NPH.ui.window === 'function') {
          var fw = NPH.ui.window({
            resizable: true, persistPosition: true, minimizable: true, closable: true,
            id: 'nph-open-' + url.replace(/[^a-z0-9]+/gi, '-').slice(0, 40),
            title: title || 'Page',
            width: 800, height: 600, minWidth: 400, minHeight: 300,
          });
          // Build the iframe via DOM (not an HTML string) so the URL can't break
          // out of the src attribute. 'window-bare' opts into nph-iframe-bootstrap's
          // chrome strip (it reads frameElement.dataset.nphCleanup at document-start).
          var modeFrame = document.createElement('iframe');
          if (mode === 'window-bare') modeFrame.dataset.nphCleanup = '1';
          modeFrame.style.cssText = 'width:100%;height:100%;border:none;background:#fff';
          fw.setContent(modeFrame);
          modeFrame.src = url;
        } else {
          window.open(url, '_blank');
        }
      } else {
        // 'current' (default)
        window.location.href = url;
      }
    };

    // Returns the three open-behaviour menu entries for an item URL, or [] when
    // there's no URL. Used by both catalog and Quick Links item context menus.
    function openBehaviourMenuItems(url, title) {
      if (!url) return [];
      return [
        { label: 'Open in current tab', onClick: function () { NPH.activities.openItemUrl(url, 'current', title); } },
        { label: 'Open in new tab', onClick: function () { NPH.activities.openItemUrl(url, 'newtab', title); } },
        { label: 'Open in floating window', onClick: function () { NPH.activities.openItemUrl(url, 'window', title); } },
        { label: 'Open in floating window (no chrome)', onClick: function () { NPH.activities.openItemUrl(url, 'window-bare', title); } },
      ];
    }

    // ─── Item Editor Dialog ──────────────────────────────────────────────────

    var _editorWin = null;

    // Opens a floating window to create or edit an item.
    // opts.sectionId — pre-filled section for new items
    // opts.rerender  — callback to re-render the current view
    NPH.activities.openItemEditor = function (itemKey, opts) {
      opts = opts || {};
      var isNew = !itemKey;
      var isCustom = itemKey && NPH.activities.isCustomItem(itemKey);

      function escAttr(s) { return String(s == null ? '' : s).replace(/"/g, '&quot;'); }
      function escHtml(s) {
        return String(s == null ? '' : s)
          .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      }

      // ── Resolve the item being edited ──────────────────────────────────────
      // Bookmark records live in nph:bookmarks (NOT the registry), so for a bm:
      // id we load the record from the bookmarks provider; otherwise from the
      // activities registry (def + overrides).
      var item = {};
      var bmRecord = null;
      if (itemKey) {
        var looksBookmark = String(itemKey).indexOf('bm:') === 0;
        if (looksBookmark && NPH.bookmarks && typeof NPH.bookmarks.providerItems === 'function') {
          var all = NPH.bookmarks.providerItems() || [];
          for (var bi = 0; bi < all.length; bi++) {
            if (all[bi].id === itemKey || all[bi].key === itemKey) { bmRecord = all[bi]; break; }
          }
        }
        if (bmRecord) {
          item = {
            label: bmRecord.label || '',
            url: bmRecord.url || '',
            note: bmRecord.note || '',
            trackKey: bmRecord.trackKey || '',
            category: 'bookmark',
            tags: bmRecord.tags || [],
          };
        } else {
          var def = NPH.activities.getItemDef(itemKey) || {};
          var ov = NPH.activities.getItemOverrides(itemKey);
          item = { ...def, ...ov };
        }
      }

      // ── Defaults for new items ─────────────────────────────────────────────
      var DEFAULT_BM_FOLDER = (NPH.bookmarks && NPH.bookmarks.DEFAULT_FOLDER) || 'bookmarks';
      var presetCategory = opts.category || null;
      if (isNew) {
        item.label = '';
        item.url = '';
        item.key = '';
        item.note = '';
        item.category = presetCategory || 'activity';
        item.tags = opts.sectionId ? [{ tag: opts.sectionId, order: 999 }] : [];
        item.markOnClick = false;
        item.openMode = 'tab';

        // New quick link (bookmark): preset URL → current page, Name →
        // defaultName(url), and default the section to the bookmarks folder
        // (so a new quick link lands in Bookmarks unless changed).
        if (item.category === 'bookmark') {
          item.url = window.location.href;
          // Prefill the Name with the current page TITLE (the natural label for
          // a page quick link); fall back to defaultName(url) if there's no title.
          var pageTitle = (document.title || '').trim();
          item.label = pageTitle || ((NPH.bookmarks && typeof NPH.bookmarks.defaultName === 'function')
            ? (NPH.bookmarks.defaultName(item.url) || '') : '');
          if (!opts.sectionId) item.tags = [{ tag: DEFAULT_BM_FOLDER, order: 999 }];
        }
      }
      var openMode = item.openMode || 'tab';
      // Storage backing (plan 19): bookmark-backed = an existing bookmark record
      // OR a new user quick link ("+ New Quick Link", presetCategory 'bookmark').
      // These save to the nph:bookmarks store; everything else is registry-backed.
      // Field visibility (Note / Entry Key) keys off the backing, not the category.
      var isBookmarkBacked = !!bmRecord || (isNew && presetCategory === 'bookmark');
      // Display category: both 'quick-link' (registry) and 'bookmark' (store) items
      // present as "Quick Link" in the picker.
      var category = NPH.activities.isQuickLink(item) ? 'quick-link' : (item.category || 'activity');
      var isBookmark = isBookmarkBacked;

      // ── Section single-select (filtered to the active category) ────────────
      // An item now belongs to AT MOST ONE section. The control is a <select>
      // with a "None" option, one option per section of the active category,
      // and a trailing "+ New section…" sentinel that prompts to create one.
      var allSections = NPH.activities.getMenuSections();
      // Current section = first tag (single-section model).
      var currentSection = (item.tags && item.tags[0] && item.tags[0].tag) || '';

      var NEW_SECTION_SENTINEL = '__new_section__';

      // Returns the inner <option> HTML for the section select, filtered to `cat`
      // via getSectionsForTab. `selected` is the section id to pre-select.
      function buildSectionOptions(cat, selected) {
        var allowedSet = {};
        if (cat === 'quick-link') {
          // Quick links can be filed into ANY on-bar section, not just sections
          // that already hold one. Offer every section that isn't hidden from the
          // bar — this excludes the shop-*/game-letter grouping sections
          // (registered showInMenu:false).
          for (var q = 0; q < allSections.length; q++) {
            if (allSections[q].showInMenu !== false) allowedSet[allSections[q].id] = true;
          }
        } else {
          var allowed = NPH.activities.getSectionsForTab(allSections, cat) || [];
          for (var a = 0; a < allowed.length; a++) allowedSet[allowed[a]] = true;
        }
        var out = '<option value=""' + (!selected ? ' selected' : '') + '>— None (uncategorized) —</option>';
        var sawSelected = false;
        for (var s = 0; s < allSections.length; s++) {
          var sec = allSections[s];
          if (!allowedSet[sec.id]) continue;
          var isSel = sec.id === selected;
          if (isSel) sawSelected = true;
          out += '<option value="' + escAttr(sec.id) + '"' + (isSel ? ' selected' : '') + '>'
            + escHtml(sec.title) + '</option>';
        }
        // Preserve a selected section that isn't in the filtered list (e.g. a
        // freshly created folder not yet surfaced as a tab section).
        if (selected && !sawSelected) {
          out += '<option value="' + escAttr(selected) + '" selected>' + escHtml(selected) + '</option>';
        }
        out += '<option value="' + NEW_SECTION_SENTINEL + '">+ New section…</option>';
        return out;
      }

      // ── Status-detection control (adaptive) ────────────────────────────────
      // Map this entry to the detector(s) that mark its status, keyed by its
      // tracking key (trackKey || key). One detector → a single "detect
      // automatically" switch; several → per-detector switches, so a user can
      // disable the built-in default while keeping an improved module detector
      // (the module-supersedes-default case where the author didn't use
      // `replaces`). No detectors → the section is omitted. Toggles apply
      // immediately (detector enable/disable is global registry state, persisted
      // — not an item override), so they're wired outside the Save button.
      var detectKey = item.trackKey || item.key || '';
      var detectors = (typeof NPH.getDetectorsForKey === 'function') ? NPH.getDetectorsForKey(detectKey) : [];
      function detectorLabel(d) { return (d.module && d.module !== 'detectors') ? d.module : 'Built-in'; }
      function detectionRow(d, withName) {
        return '<label style="display:flex;align-items:center;gap:6px">'
          + '<input type="checkbox" data-detector="' + escAttr(d.id) + '"' + (NPH.isDetectorDisabled(d.id) ? '' : ' checked') + '> '
          + (withName
              ? escHtml(detectorLabel(d)) + ' <span style="opacity:.55;font-size:var(--nph-ui-fs-sm)">' + escHtml(d.id) + '</span>'
              : 'Detect completion automatically')
          + '</label>';
      }
      var detectionHtml = '';
      if (detectors.length) {
        var detRows = detectors.length === 1
          ? detectionRow(detectors[0], false)
          : '<div style="opacity:.75;font-size:var(--nph-ui-fs-sm)">Multiple detectors track this activity — turn off the ones you don’t want.</div>'
            + detectors.map(function (d) { return detectionRow(d, true); }).join('');
        detectionHtml = '<div data-group="detection" style="border-top:1px solid var(--nph-ui-border,#333);padding-top:8px;margin-top:2px;display:flex;flex-direction:column;gap:6px">'
          + '<div style="font-weight:bold">Status detection</div>' + detRows + '</div>';
      }

      // .nph-ui-themed opts in to palette element-default styling so the
      // bare <input> / <select> / <button> markup below renders themed.
      var html = '<div class="nph-ui-themed" style="padding:14px;font-family:Calibri,Arial,sans-serif;font-size:var(--nph-ui-fs-lg);color:var(--nph-ui-text,#ccc);display:flex;flex-direction:column;gap:10px">'
        // 1. Name
        + '<label>Name<input data-field="label" value="' + escAttr(item.label) + '" style="width:100%;margin-top:2px"></label>'
        // 2. URL
        + '<label>URL<input data-field="url" value="' + escAttr(item.url) + '" style="width:100%;margin-top:2px"></label>'
        // 3. Category
        + '<label>Category<select data-field="category" style="width:100%;margin-top:2px">'
        + '<option value="activity"' + (category === 'activity' ? ' selected' : '') + '>Activity</option>'
        + '<option value="shop"' + (category === 'shop' ? ' selected' : '') + '>Shop</option>'
        + '<option value="game"' + (category === 'game' ? ' selected' : '') + '>Game</option>'
        + '<option value="quick-link"' + (category === 'quick-link' ? ' selected' : '') + '>Quick Link</option>'
        + '</select></label>'
        // 4. Section (single-select, filtered to category)
        + '<label data-group="sections">Section'
        + '<select data-field="section" style="width:100%;margin-top:2px">'
        + buildSectionOptions(category, currentSection) + '</select></label>'
        // 5. Note (bookmark only)
        + '<label data-group="note"' + (isBookmark ? '' : ' style="display:none"') + '>Note'
        + '<textarea data-field="note" rows="2" style="width:100%;margin-top:2px;resize:vertical">' + escHtml(item.note) + '</textarea></label>'
        // 6. Entry Key — this entry's unique identity (non-bookmark only).
        + '<label data-group="key"' + (isBookmark ? ' style="display:none"' : '') + '>Entry Key'
        + '<input data-field="key" value="' + escAttr(item.key) + '" style="width:100%;margin-top:2px"></label>'
        // 6b. Tracking Key — status source, available for EVERY item type incl.
        // quick links. Set to an existing or external detector key to MIRROR its
        // tracking (cooldown/done): lets duplicate entries share one status, or an
        // entry follow a detector defined elsewhere (e.g. a separate userscript).
        // Blank → tracks the entry key (for quick links that means no tracking).
        + '<label data-group="trackKey">Tracking Key'
        + '<input data-field="trackKey" value="' + escAttr(item.trackKey || '') + '" placeholder="detector key to mirror (blank = none)" style="width:100%;margin-top:2px"></label>'
        // 7. Default Behaviour group
        + '<div data-group="behaviour" style="border-top:1px solid var(--nph-ui-border,#333);padding-top:8px;margin-top:2px;display:flex;flex-direction:column;gap:8px">'
        + '<div style="font-weight:bold">Default Behaviour</div>'
        + '<label>Opens in<select data-field="openMode" style="width:100%;margin-top:2px">'
        + '<option value="tab"' + (openMode === 'tab' ? ' selected' : '') + '>Same tab</option>'
        + '<option value="newtab"' + (openMode === 'newtab' ? ' selected' : '') + '>New tab</option>'
        + '<option value="window"' + (openMode === 'window' ? ' selected' : '') + '>Float window</option>'
        + '<option value="window-bare"' + (openMode === 'window-bare' ? ' selected' : '') + '>Float window (no chrome)</option>'
        + '</select></label>'
        + '<label data-group="markOnClick" style="display:flex;align-items:center;gap:6px">'
        + '<input type="checkbox" data-field="markOnClick"' + (item.markOnClick ? ' checked' : '') + '> Mark done on click</label>'
        + '</div>'
        // 7b. Status detection (adaptive; empty string when no detectors)
        + detectionHtml
        // 8. Save / Cancel
        + '<div style="display:flex;gap:8px;margin-top:4px">'
        + '<button class="nph-ui-btn-primary" data-action="save-item">Save</button>'
        + '<button data-action="cancel-item">Cancel</button>'
        + '</div></div>';

      function titleFor(isNewFlag, isBmFlag) {
        if (isBmFlag) return isNewFlag ? 'New Quick Link' : 'Edit Quick Link';
        return isNewFlag ? 'New Item' : 'Edit Item';
      }

      // Create or reuse editor window
      if (!_editorWin || !document.body.contains(_editorWin.el)) {
        _editorWin = NPH.ui.window({
          resizable: true,
          persistPosition: true,
          minimizable: true,
          closable: true,
          id: 'nph-item-editor',
          title: titleFor(isNew, isBookmark),
          width: 340,
          height: 520,
          minWidth: 300,
          minHeight: 360,
        });
      } else {
        _editorWin.setTitle(titleFor(isNew, isBookmark));
      }
      _editorWin.setContent(html);
      var ctr = _editorWin.bodyEl;

      var labelInput = ctr.querySelector('[data-field="label"]');
      var keyInput = ctr.querySelector('[data-field="key"]');
      var categorySel = ctr.querySelector('[data-field="category"]');

      // Auto-generate key from label for new (non-bookmark) items, only while
      // the key field is untouched.
      var keyTouched = !isNew;
      if (keyInput) keyInput.addEventListener('input', function () { keyTouched = true; });
      if (labelInput) labelInput.addEventListener('input', function () {
        // Registry-backed items get an auto entry key from the label; bookmark-
        // backed quick links have no entry-key field.
        if (!keyTouched && keyInput && !isBookmarkBacked) {
          keyInput.value = 'user-' + labelInput.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        }
      });

      // ── Category live-update ───────────────────────────────────────────────
      // Switching the category re-filters the Sections list and toggles the
      // bookmark-only Note field + non-bookmark Tracking Key / Mark-done-on-click
      // — all without reopening the window.
      var sectionSel = ctr.querySelector('[data-field="section"]');
      // Tracks the last real (non-sentinel) selection so we can revert if the
      // user cancels the "+ New section…" prompt.
      var lastSection = currentSection || '';

      function applyCategory() {
        var cat = categorySel.value;
        // Field visibility (Note / Entry Key) follows the storage backing, which is
        // fixed per item — switching the category picker doesn't change it.
        var bm = isBookmarkBacked;

        // Rebuild the section options for the new category. Keep the current
        // selection if it's still valid; for a quick link default to the
        // bookmarks folder, otherwise default to None.
        var keep = sectionSel ? sectionSel.value : '';
        if (keep === NEW_SECTION_SENTINEL) keep = lastSection;
        if (bm && !keep) keep = DEFAULT_BM_FOLDER;
        if (sectionSel) {
          sectionSel.innerHTML = buildSectionOptions(cat, keep);
          lastSection = sectionSel.value === NEW_SECTION_SENTINEL ? lastSection : sectionSel.value;
        }

        // Toggle field visibility.
        var noteGroup = ctr.querySelector('[data-group="note"]');
        var keyGroup = ctr.querySelector('[data-group="key"]');
        var trackKeyGroup = ctr.querySelector('[data-group="trackKey"]');
        var markGroup = ctr.querySelector('[data-group="markOnClick"]');
        if (noteGroup) noteGroup.style.display = bm ? '' : 'none';
        if (keyGroup) keyGroup.style.display = bm ? 'none' : '';
        // Tracking Key + Mark-done-on-click apply to every item type, incl. quick
        // links (a quick link can mirror a detector and/or mark it on click).
        if (trackKeyGroup) trackKeyGroup.style.display = '';
        if (markGroup) markGroup.style.display = 'flex';

        _editorWin.setTitle(titleFor(isNew, bm));
      }
      categorySel.addEventListener('change', applyCategory);

      // "+ New section…" sentinel: prompt for a name, create the section
      // (a bookmark folder for quick links, else a custom nav category),
      // then select it.
      if (sectionSel) {
        sectionSel.addEventListener('change', function () {
          if (sectionSel.value !== NEW_SECTION_SENTINEL) {
            lastSection = sectionSel.value;
            return;
          }
          var name = prompt('New section name:');
          if (!name || !name.trim()) { sectionSel.value = lastSection; return; }
          name = name.trim();
          var cat = categorySel.value;
          var newId;
          if (isBookmarkBacked && NPH.bookmarks && NPH.bookmarks.resolveManualFolder) {
            // Bookmark-backed quick link: register/resolve a bookmark folder.
            newId = NPH.bookmarks.resolveManualFolder(name) || '';
          } else {
            newId = 'custom-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
            NPH.activities.addCustomCategory(newId, name, 99);
          }
          if (!newId) { sectionSel.value = lastSection; return; }
          // Refresh sections cache and rebuild options with the new section selected.
          allSections = NPH.activities.getMenuSections();
          sectionSel.innerHTML = buildSectionOptions(cat, newId);
          lastSection = sectionSel.value;
        });
      }

      // Status-detection toggles — apply immediately (global, persisted state),
      // independent of the Save button.
      var detBoxes = ctr.querySelectorAll('[data-detector]');
      for (var dbi = 0; dbi < detBoxes.length; dbi++) {
        detBoxes[dbi].addEventListener('change', function () {
          var id = this.getAttribute('data-detector');
          if (this.checked) NPH.enableDetector(id); else NPH.disableDetector(id);
        });
      }

      // Cancel
      ctr.querySelector('[data-action="cancel-item"]').addEventListener('click', function () {
        _editorWin.el.remove();
      });

      // Save — branch on category.
      ctr.querySelector('[data-action="save-item"]').addEventListener('click', function () {
        var label = (labelInput.value || '').trim();
        if (!label) { NPH.ui.showToast('Name is required', { type: 'error' }); return; }
        var url = (ctr.querySelector('[data-field="url"]').value || '').trim();
        // Tracking Key + Mark-done-on-click apply to all item types (incl. quick
        // links), so read them before the category branch.
        var trackKeyField = (ctr.querySelector('[data-field="trackKey"]').value || '').trim();
        var markOnClick = !!ctr.querySelector('[data-field="markOnClick"]').checked;
        var cat = categorySel.value;

        // Single selected section (or '' for None / the "+ New section…"
        // sentinel which should never reach save as a real value).
        var selectedSection = sectionSel ? sectionSel.value : '';
        if (selectedSection === NEW_SECTION_SENTINEL) selectedSection = lastSection || '';

        if (isBookmarkBacked) {
          // ── Bookmark save path: nph:bookmarks API, NOT the registry. ───────
          if (!NPH.bookmarks || typeof NPH.bookmarks.add !== 'function') {
            NPH.ui.showToast('Bookmarks module not available', { type: 'error' });
            return;
          }
          var note = (ctr.querySelector('[data-field="note"]').value || '');
          // Folder = the selected section, resolved through resolveManualFolder
          // (id passes through; free text registers a nav section). Empty →
          // the API default folder.
          // None selected → explicit "uncategorized" so the quick link has NO
          // section tag and renders directly on the bar, instead of silently
          // landing in the default Bookmarks folder.
          var rawFolder = selectedSection || '';
          var folder;
          if (rawFolder) {
            folder = (NPH.bookmarks.resolveManualFolder && NPH.bookmarks.resolveManualFolder(rawFolder)) || rawFolder;
          } else {
            folder = NPH.bookmarks.UNCATEGORIZED;
          }

          if (bmRecord) {
            NPH.bookmarks.update(itemKey, { label: label, url: url || undefined, folder: folder, note: note, trackKey: trackKeyField, markOnClick: markOnClick });
          } else {
            NPH.bookmarks.add({ url: url || window.location.href, label: label || undefined, folder: folder, note: note, trackKey: trackKeyField || undefined, markOnClick: markOnClick });
          }
        } else {
          // ── Registry save path (activities / shops / games). ───────────────
          // (markOnClick + trackKeyField read above, shared with the bookmark path.)
          var newKey = (keyInput.value || '').trim();
          var newOpenMode = ctr.querySelector('[data-field="openMode"]').value;

          // Single section → at most one tag. None ('') → no tags (item shows
          // directly on the bar, no dropup).
          // Preserve the item's existing in-section order on EDIT so changing its
          // behaviour/label doesn't bump it to the end. Only a NEW item, or one
          // MOVED to a different section, takes the append slot (999) — matching
          // the section order-array append-guard below.
          var keptOrder = 999;
          if (!isNew && selectedSection && selectedSection === currentSection
              && item.tags && item.tags[0] && item.tags[0].order != null) {
            keptOrder = item.tags[0].order;
          }
          var newTags = selectedSection ? [{ tag: selectedSection, order: keptOrder }] : [];

          var fields = {
            label: label, url: url, category: cat,
            tags: newTags, markOnClick: markOnClick, openMode: newOpenMode,
            trackKey: trackKeyField || null,
          };

          if (isNew) {
            if (!newKey) newKey = 'user-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
            var baseKey = newKey;
            var suffix = 2;
            while (NPH.activities.getItemDef(newKey)) { newKey = baseKey + '-' + suffix++; }
            fields.key = newKey;
            NPH.activities.addCustomItem(fields);
          } else if (newKey && newKey !== itemKey) {
            // Key changed — delete old, create new custom item.
            NPH.activities.deleteItem(itemKey);
            fields.key = newKey;
            NPH.activities.addCustomItem(fields);
          } else if (isCustom) {
            NPH.activities.updateCustomItem(itemKey, fields);
          } else {
            for (var f in fields) NPH.activities.setItemOverride(itemKey, f, fields[f]);
          }

          // Place into the destination section's authoritative order list. On
          // EDIT, only APPEND if the id isn't already in that section's order
          // (otherwise leave its position untouched — re-appending would jump
          // it to the end). New items always append.
          if (selectedSection) {
            var saveKey = fields.key || (newKey && newKey !== itemKey ? newKey : itemKey);
            if (saveKey) {
              var secOv = (NPH.activities.getSettings().sectionOverrides || {})[selectedSection] || {};
              var order = Array.isArray(secOv.order) ? secOv.order.slice() : [];
              if (order.indexOf(saveKey) === -1) {
                order.push(saveKey);
                NPH.activities.setSectionOverride(selectedSection, 'order', order);
              }
            }
          }
        }

        _editorWin.el.remove();
        NPH.activities.requestRenderMenu();
        if (opts.rerender) opts.rerender();
      });
    };

    // Render request methods
    NPH.activities.requestRenderMenu = function () {
      if (NPH.renderer) NPH.renderer.renderMenu(NPH.activities.buildMenuData());
    };

    NPH.activities.requestRenderActivities = function () {
      if (NPH.renderer) NPH.renderer.renderActivities(NPH.activities.buildActivitiesData());
    };

    NPH.activities.requestRenderShops = function () {
      if (NPH.renderer) NPH.renderer.renderShops(NPH.activities.buildActivitiesData());
    };

    NPH.activities.requestRenderGames = function () {
      if (NPH.renderer) NPH.renderer.renderGames(NPH.activities.buildActivitiesData());
    };

    // ─── Render Loop ─────────────────────────────────────────────────────────
    // The render loop starts only after the renderer is ready.

    function startRenderLoop() {
      // Initial render
      NPH.renderer.renderMenu(NPH.activities.buildMenuData());

      // Re-render on activity updates
      window.addEventListener('nph:update', function () {
        NPH.renderer.renderMenu(NPH.activities.buildMenuData());
        NPH.activities.checkAvailabilityChanges(false);
      });

      // Periodic re-render (cooldown timers, time windows)
      setInterval(function () {
        NPH.renderer.renderMenu(NPH.activities.buildMenuData());
        NPH.activities.checkAvailabilityChanges(false);
      }, 30000);

      // Initial availability snapshot (delayed to let detectors register)
      setTimeout(function () { NPH.activities.checkAvailabilityChanges(true); }, 1500);
    }

    // Wait for renderer-ready event
    if (NPH.renderer) {
      // Renderer already loaded
      startRenderLoop();
    } else {
      window.addEventListener('nph:renderer-ready', function () {
        startRenderLoop();
      }, { once: true });
    }

  } // end initActivitiesPanel

})();
