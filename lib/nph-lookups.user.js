// ==UserScript==
// @name         Neopets Helper — Lookups
// @namespace    neopets-helper
// @version      1.0.0
// @description  Shared lookup helpers (Shop Wizard, SSW, SDB, Auction, Trading Post, Pet/User lookup). Used by Item Annotations, the search palette, and any module that needs to look up an item, pet, or user.
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/*
// @match        https://neopets.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  (function (NPH) {
    if (NPH.lookups) return; // already installed (e.g. multiple bundles loaded)

    // ─── Action table ────────────────────────────────────────────────────────
    // `inline: true`  → opens in a same-origin floating window by default
    // `inline: false` → external site, always opens in a new tab
    // `passive: true` → tell other NPH scripts (matching this URL) to bail so
    //                   the raw page loads cleanly (used for SDB lookups).
    var ACTIONS = {
      sw: {
        label: 'Shop Wizard', icon: '🔍', inline: true,
        url: function (name) { return '/shops/wizard.phtml?string=' + encodeURIComponent(name); },
      },
      ssw: {
        label: 'Super Shop Wizard', icon: '✨', inline: true,
        url: function (name) { return '/market.phtml?type=wizard&string=' + encodeURIComponent(name); },
      },
      sdb: {
        label: 'Safety Deposit Box', icon: '📦', inline: true, passive: true,
        url: function (name) { return '/safetydeposit.phtml?obj_name=' + encodeURIComponent(name) + '&category=0'; },
      },
      tp: {
        label: 'Trading Post', icon: '🤝', inline: true,
        url: function (name) { return '/island/tradingpost.phtml?type=browse&criteria=item_exact&search_string=' + encodeURIComponent(name); },
      },
      auction: {
        label: 'Auction House', icon: '🔨', inline: true,
        url: function (name) { return '/genie.phtml?type=process_genie&criteria=exact&auctiongenie=' + encodeURIComponent(name).replace(/%20/g, '+'); },
      },
      itemdb: {
        label: 'ItemDB', icon: '📊', inline: false,
        url: function (name) { return 'https://itemdb.com.br/item/' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); },
      },
      jn: {
        label: 'JellyNeo', icon: '📖', inline: false,
        url: function (name) { return 'https://items.jellyneo.net/search/?name=' + encodeURIComponent(name) + '&name_type=3'; },
      },
      dti: {
        label: 'Dress to Impress', icon: '👗', inline: false,
        url: function (name, entry) { return 'https://impress.openneo.net/items/' + (entry && entry.item_id ? entry.item_id : 0) + '-' + name.replace(/ /g, '-'); },
      },
      search: {
        label: 'Search Neopets', icon: '🔎', inline: true,
        url: function (q) { return '/search.phtml?selected_type=&string=' + encodeURIComponent(q); },
      },
      petlookup: {
        label: 'Pet Lookup', icon: '🐾', inline: true,
        url: function (name) { return '/petlookup.phtml?pet=' + encodeURIComponent(name); },
      },
      userlookup: {
        label: 'User Lookup', icon: '👤', inline: true,
        url: function (name) { return '/userlookup.phtml?user=' + encodeURIComponent(name); },
      },
    };

    // ─── Floating window helper ──────────────────────────────────────────────
    function openFloat(opts) {
      var win = NPH.ui.window({
        resizable: true,
        persistPosition: true,
        minimizable: true,
        closable: true,
        id: opts.id,
        title: opts.title,
        width: opts.width || 700,
        height: opts.height || 500,
      });
      if (opts.url) win.setURL(opts.url, opts.urlOpts);
      else if (opts.content) win.setContent(opts.content);
      return win;
    }

    // ─── SSW ─────────────────────────────────────────────────────────────────
    // SSW has no standalone page — we recreate the form and call
    // /shops/ssw/ssw_query.php directly (same-origin). Each window gets a
    // unique id so multiple instances can run in parallel.

    var sswWinCounter = 0;
    var sswShopCounter = 0;
    var sswStylesInjected = false;

    // The window root is .nph-ui-themed, so the palette's @layer base
    // already styles table / th / td for free — width, border-collapse,
    // section-token padding, --nph-ui-font-display header typography,
    // border-bottom dividers, --nph-ui-text color. This stylesheet only adds
    // what's SSW-specific: column alignment, the price-column bold family,
    // row striping, and hover. .nph-ssw-results-table is a scope hook so
    // these rules don't bleed into other themed tables.
    function injectSSWStyles() {
      if (sswStylesInjected) return;
      sswStylesInjected = true;
      var css = ''
        // Owner col stays left-aligned (the palette default).
        + '.nph-ssw-results-table .nph-ssw-col-stock {'
        + '  text-align:center; font-variant-numeric:tabular-nums;'
        + '}'
        + '.nph-ssw-results-table .nph-ssw-col-price {'
        + '  text-align:right; font-variant-numeric:tabular-nums;'
        // Price uses the 700 family rather than font-weight — Neopets
        // ships split families, so font-weight alone synthesizes a
        // thinner-looking bold.
        + '  font-family:var(--nph-ui-font-body-bold);'
        + '}'
        // Row striping uses :nth-child so we don't track parity in JS.
        + '.nph-ssw-results-table tbody tr:nth-child(odd) td {'
        + '  background:var(--nph-ui-bg-hover);'
        + '}'
        + '.nph-ssw-results-table tbody tr:hover td {'
        + '  background:var(--nph-ui-bg-active, var(--nph-ui-bg-hover));'
        + '}';
      var style = document.createElement('style');
      style.id = 'nph-ssw-styles';
      style.textContent = css;
      (document.head || document.documentElement).appendChild(style);
    }

    // Parse the SSW response HTML into structured rows. Skips the header
    // row (it has no anchor) and is tolerant of cell-count drift.
    function parseSSWRows(html) {
      if (!html) return [];
      var doc = new DOMParser().parseFromString(html, 'text/html');
      var rows = [];
      doc.querySelectorAll('tr').forEach(function (tr) {
        var anchor = tr.querySelector('a[href*="browseshop.phtml"]');
        if (!anchor) return;
        var cells = tr.querySelectorAll('td');
        rows.push({
          owner: anchor.textContent.trim(),
          href:  anchor.getAttribute('href'),
          stock: cells[1] ? cells[1].textContent.trim() : '',
          price: cells[2] ? cells[2].textContent.trim() : '',
        });
      });
      return rows;
    }

    // Re-render parsed rows with NPH-controlled markup. `onShopClick`
    // receives (href, owner) for plain left-clicks — modifier clicks fall
    // through to the browser's default link behavior.
    function renderSSWResults(container, rows, onShopClick) {
      container.innerHTML = '';
      if (!rows.length) {
        var empty = document.createElement('div');
        empty.className = 'nph-ui-empty';
        empty.textContent = 'No results.';
        container.appendChild(empty);
        return;
      }
      var table = document.createElement('table');
      table.className = 'nph-ssw-results-table';

      var thead = document.createElement('thead');
      var hr = document.createElement('tr');
      [['owner', 'Owner'], ['stock', 'Stock'], ['price', 'Price']].forEach(function (pair) {
        var th = document.createElement('th');
        th.className = 'nph-ssw-col-' + pair[0];
        th.textContent = pair[1];
        hr.appendChild(th);
      });
      thead.appendChild(hr);
      table.appendChild(thead);

      var tbody = document.createElement('tbody');
      rows.forEach(function (row) {
        var tr = document.createElement('tr');

        var ownerTd = document.createElement('td');
        ownerTd.className = 'nph-ssw-col-owner';
        // Bare <a> inside .nph-ui-themed picks up the themed-anchor rule
        // (inherited colour + hover underline) and the cell's body font —
        // no .nph-ui-text-tab (that's nav chrome).
        var link = document.createElement('a');
        link.href = row.href;
        link.textContent = row.owner;
        link.addEventListener('click', function (ev) {
          if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button !== 0) return;
          ev.preventDefault();
          onShopClick(row.href, row.owner);
        });
        ownerTd.appendChild(link);

        var stockTd = document.createElement('td');
        stockTd.className = 'nph-ssw-col-stock';
        stockTd.textContent = row.stock;

        var priceTd = document.createElement('td');
        priceTd.className = 'nph-ssw-col-price';
        priceTd.textContent = row.price;

        tr.appendChild(ownerTd);
        tr.appendChild(stockTd);
        tr.appendChild(priceTd);
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      container.appendChild(table);
    }

    // Headless SSW query. Returns the raw API response (`{html, data, req}`).
    // Useful for price overlays, market analytics, anything that wants SSW data
    // without rendering the search panel.
    function sswQuery(itemName, opts) {
      opts = opts || {};
      var params = new URLSearchParams({
        q: itemName,
        priceOnly: opts.priceOnly ? '1' : '0',
        context: opts.area === 'gallery' ? '1' : '0',
        partial: opts.criteria === 'containing' ? '1' : '0',
        min_price: String(opts.minPrice || 0),
        max_price: String(opts.maxPrice || 0),
        lang: 'en',
        json: '1',
        cb: String(Date.now()),
      });
      return fetch('/shops/ssw/ssw_query.php?' + params.toString(), {
        credentials: 'same-origin',
        headers: { 'Accept': 'application/json' },
      }).then(function (r) { return r.text(); })
        .then(function (text) {
          try { return JSON.parse(text); }
          catch (e) { throw new Error('Non-JSON response (premium required?)'); }
        });
    }

    function openShopWindow(url, owner) {
      var id = 'nph-ssw-shop-' + (++sswShopCounter);
      return openFloat({ id: id, title: 'Shop' + (owner ? ' — ' + owner : ''), url: url, width: 760, height: 560 });
    }

    function openSSWWindow(itemName) {
      injectSSWStyles();
      var id = 'nph-ssw-' + (++sswWinCounter);
      var win = NPH.ui.window({
        resizable: true,
        persistPosition: true,
        minimizable: true,
        closable: true,
        flushBody: true,
        id: id,
        title: 'Super Shop Wizard' + (itemName ? ' — ' + itemName : ''),
        width: 480,
        height: 560,
      });

      // The window root provides background/color/font via .nph-ui-window
      // tokens already — we only declare the flex layout here.
      var root = document.createElement('div');
      // Opt into framework element-default theming — form controls + table
      // below render themed without needing per-element utility classes.
      root.className = 'nph-ui-themed';
      root.style.cssText = 'display:flex; flex-direction:column; height:100%;';

      // Form toolbar — same chrome pattern as other panel toolbars:
      // edge-to-edge border-bottom, padding from the section token, dense
      // vertical gap between rows. All form controls below come from the
      // palette utilities so colors/borders/focus rings track the theme.
      var form = document.createElement('form');
      form.className = 'nph-ui-pad';
      form.style.cssText = 'display:flex; flex-direction:column; gap:6px;'
        + 'border-bottom:1px solid var(--nph-ui-border);';

      // Form controls use the .nph-ui-input / .nph-ui-select atoms instead
      // of relying on .nph-ui-themed element defaults. The atom classes are
      // unlayered, so they beat legacy Neopets globals (`input { font: ... }`)
      // that otherwise win against anything in @layer base.
      var row1 = document.createElement('div');
      row1.style.cssText = 'display:flex; gap:6px;';
      var searchInput = document.createElement('input');
      searchInput.type = 'text';
      searchInput.className = 'nph-ui-input';
      searchInput.value = itemName || '';
      searchInput.placeholder = 'Item name';
      searchInput.style.flex = '1';
      var searchBtn = document.createElement('button');
      searchBtn.type = 'submit';
      searchBtn.className = 'nph-ui-btn-primary';
      searchBtn.textContent = 'Search';
      row1.appendChild(searchInput);
      row1.appendChild(searchBtn);

      var row2 = document.createElement('div');
      row2.style.cssText = 'display:flex; gap:6px;';
      var criteriaSelect = document.createElement('select');
      criteriaSelect.className = 'nph-ui-select';
      criteriaSelect.style.flex = '1';
      criteriaSelect.innerHTML = '<option value="exact">Identical to phrase</option>'
        + '<option value="containing">Containing phrase</option>';
      var areaSelect = document.createElement('select');
      areaSelect.className = 'nph-ui-select';
      areaSelect.style.flex = '1';
      areaSelect.innerHTML = '<option value="shop">In Shops</option>'
        + '<option value="gallery">In Galleries</option>';
      row2.appendChild(criteriaSelect);
      row2.appendChild(areaSelect);

      var row3 = document.createElement('div');
      row3.style.cssText = 'display:flex; gap:6px; align-items:center;';
      var priceLabel = document.createElement('span');
      priceLabel.className = 'nph-ui-text-xs nph-ui-text-dim';
      priceLabel.textContent = 'Price';
      var minPrice = document.createElement('input');
      minPrice.type = 'text';
      minPrice.className = 'nph-ui-input';
      minPrice.placeholder = 'Min';
      minPrice.style.width = '90px';
      var dash = document.createElement('span');
      dash.className = 'nph-ui-text-dim';
      dash.textContent = '–';
      var maxPrice = document.createElement('input');
      maxPrice.type = 'text';
      maxPrice.className = 'nph-ui-input';
      maxPrice.placeholder = 'Max';
      maxPrice.style.width = '90px';
      var priceOnlyWrap = document.createElement('label');
      priceOnlyWrap.className = 'nph-ui-text-xs nph-ui-text-dim';
      priceOnlyWrap.style.cssText = 'display:flex; align-items:center; gap:4px;'
        + 'margin-left:auto; cursor:pointer;';
      var priceOnly = document.createElement('input');
      priceOnly.type = 'checkbox';
      priceOnlyWrap.appendChild(priceOnly);
      priceOnlyWrap.appendChild(document.createTextNode('Price only'));
      row3.appendChild(priceLabel);
      row3.appendChild(minPrice);
      row3.appendChild(dash);
      row3.appendChild(maxPrice);
      row3.appendChild(priceOnlyWrap);

      form.appendChild(row1);
      form.appendChild(row2);
      form.appendChild(row3);

      // Status strip — matches the form's section inset; hidden until the
      // first search fires.
      var status = document.createElement('div');
      status.className = 'nph-ui-pad nph-ui-text-xs nph-ui-text-dim';
      status.style.cssText = 'border-bottom:1px solid var(--nph-ui-border); display:none;';

      // Results scroll container — no padding so row dividers run flush
      // to the panel edges. Cells provide their own inset via the
      // section-padding tokens (same source of truth as .nph-ui-pad).
      var results = document.createElement('div');
      results.className = 'nph-ssw-results';
      results.style.cssText = 'flex:1; overflow:auto;';

      root.appendChild(form);
      root.appendChild(status);
      root.appendChild(results);
      win.setContent(root);

      function setStatus(text) {
        if (text) { status.textContent = text; status.style.display = ''; }
        else      { status.style.display = 'none'; }
      }

      var searching = false;

      function search() {
        var q = searchInput.value.trim();
        if (!q || searching) return;
        searching = true;
        searchBtn.disabled = true;

        setStatus('Searching for "' + q + '"…');
        results.innerHTML = '<div class="nph-ui-empty">Loading…</div>';

        sswQuery(q, {
          area: areaSelect.value,
          criteria: criteriaSelect.value,
          minPrice: minPrice.value || 0,
          maxPrice: maxPrice.value || 0,
          priceOnly: priceOnly.checked,
        })
          .then(function (data) {
            var matched = data && data.req && data.req.item_name;
            setStatus('Searched for "' + q + '"' + (matched ? ' — matched "' + matched + '"' : ''));

            var errMsg = data && data.data && data.data.error;
            if (data && data.html) {
              // Parse the legacy SSW table and re-render with our own
              // markup — keeps the panel visually identical across legacy
              // and redesign hosts (raw `data.html` carries `tr.darkbg` /
              // `a.plink` / table chrome that picks up surrounding-page
              // styles we can't reach from inside the floating window).
              var rows = parseSSWRows(data.html);
              renderSSWResults(results, rows, openShopWindow);
              if (errMsg) {
                var e2 = document.createElement('div');
                e2.className = 'nph-ui-text-xs nph-ui-text-error';
                e2.style.padding = '6px 8px';
                e2.textContent = errMsg;
                results.prepend(e2);
              }
            } else if (errMsg) {
              results.innerHTML = '';
              var e3 = document.createElement('div');
              e3.className = 'nph-ui-text-error';
              e3.style.padding = '8px';
              e3.textContent = errMsg;
              results.appendChild(e3);
            } else {
              results.innerHTML = '<div class="nph-ui-empty">No results.</div>';
            }
          })
          .catch(function (err) {
            results.innerHTML = '';
            setStatus('');
            var e4 = document.createElement('div');
            e4.className = 'nph-ui-text-error';
            e4.style.padding = '8px';
            e4.textContent = 'Error: ' + (err && err.message ? err.message : String(err));
            results.appendChild(e4);
          })
          .then(function () {
            searching = false;
            searchBtn.disabled = false;
          });
      }

      form.addEventListener('submit', function (e) { e.preventDefault(); search(); });

      if (itemName) setTimeout(search, 30);
      setTimeout(function () { searchInput.focus(); }, 30);

      return win;
    }

    // ─── SDB ─────────────────────────────────────────────────────────────────
    // Prefer the NPH SDB browse panel (reads our locally-tracked inventory, no
    // network trip, stays in our UI). Falls back to the native SDB page in a
    // floating window with `passive: true` so other NPH scripts matching the
    // URL bail and the raw Vue page can mount cleanly.

    function openSDB(name, opts) {
      opts = opts || {};
      if (NPH.sdb && typeof NPH.sdb.openPanel === 'function') {
        // `exact:` operator does whole-name match (vs. the substring a bare
        // name would do). Quoted so spaces in the name don't split the value.
        var safe = String(name).replace(/"/g, '\\"');
        return NPH.sdb.openPanel({ search: 'exact:"' + safe + '"' });
      }
      return openFloat({
        id: 'nph-lookup-sdb',
        title: 'SDB — ' + name,
        url: '/safetydeposit.phtml?obj_name=' + encodeURIComponent(name) + '&category=0',
        urlOpts: { passive: true },
      });
    }

    // ─── Modifier → destination resolver ─────────────────────────────────────
    // Modules expose settings shaped like `{defaultOpen, shiftOpen, altOpen,
    // ctrlOpen}` with values 'current' | 'floating' | 'newtab'. This resolver
    // reads the click event and returns the destination string.
    function resolveWhere(event, settings) {
      settings = settings || {};
      if (event) {
        if (event.ctrlKey || event.metaKey) return settings.ctrlOpen || 'newtab';
        if (event.shiftKey) return settings.shiftOpen || 'floating';
        if (event.altKey) return settings.altOpen || 'floating';
      }
      return settings.defaultOpen || 'current';
    }

    // ─── Main dispatcher ─────────────────────────────────────────────────────
    // opts:
    //   where:    'current' | 'floating' | 'newtab'  — overrides the default
    //   newTab:   boolean  — shorthand for where='newtab'
    //   entry:    object  — passed to the URL builder (used by dti)
    //   sdbCount: number  — informational, not gating
    //   windowId: string  — override the floating window id (default: shared
    //                       per-action id, so re-clicks reuse the same window)
    function open(actionKey, query, opts) {
      opts = opts || {};
      var action = ACTIONS[actionKey];
      if (!action || !query) return null;

      // Resolve destination
      var where = opts.where;
      if (!where) {
        if (opts.newTab) where = 'newtab';
        else if (!action.inline) where = 'newtab';   // external links always newtab
        else where = 'floating';                      // inline default
      }

      // SSW has no standalone page — always route through the bespoke
      // floating window regardless of the requested `where`. The fallback
      // `action.url` for ssw points to /market.phtml?type=wizard which is
      // the *regular* Shop Wizard, so honoring where='current' or 'newtab'
      // would silently land the user on the wrong wizard.
      if (actionKey === 'ssw') {
        return openSSWWindow(query);
      }
      // SDB: panel-aware open unless explicitly opening in a tab/current
      if (actionKey === 'sdb' && where === 'floating') {
        return openSDB(query, { sdbCount: opts.sdbCount });
      }

      var url = action.url(query, opts.entry);

      if (where === 'newtab') return window.open(url, '_blank');
      if (where === 'current') { window.location.href = url; return null; }
      // floating
      return openFloat({
        id: opts.windowId || ('nph-lookup-' + actionKey),
        title: action.label + ' — ' + query,
        url: url,
        urlOpts: action.passive ? { passive: true } : undefined,
      });
    }

    // ─── Item context menu ───────────────────────────────────────────────────
    // The right-click submenu shown next to an item — lets the user pick which
    // lookup to fire. Lifted from item-annotations so other modules can use it.

    var activeMenu = null;     // NPH.ui.menu handle ({ el, close, ... })
    var activeAnchor = null;   // for toggleItemMenu sameness check

    function dismissMenu() {
      if (activeMenu) { activeMenu.close(); activeMenu = null; activeAnchor = null; }
    }

    // Open the item-lookup menu via NPH.ui.menu.
    // `entry` is the item DB record (price/rarity/isNC/item_id). DTI is added
    // when the item is NC and has an item_id.
    // `opts.position` (optional) — `{x, y}` viewport coords. When provided,
    // the menu opens at the cursor instead of being anchored to anchorEl.
    function openItemMenu(itemName, anchorEl, entry, opts) {
      dismissMenu();
      if (!itemName) return;
      opts = opts || {};

      var useCursor = !!(opts.position
        && typeof opts.position.x === 'number'
        && typeof opts.position.y === 'number');
      if (!useCursor && !anchorEl) return;

      var isNC = entry && (entry.isNC || entry.rarity === 500);
      var keys = ['sw', 'ssw', 'sdb', 'tp', 'auction', 'itemdb', 'jn'];
      if (isNC && entry && entry.item_id) keys.push('dti');

      var items = keys.map(function (key) {
        var action = ACTIONS[key];
        if (!action) return null;
        return {
          label: action.label,
          icon: action.icon,
          hint: action.inline ? null : '↗', // ↗ for external-link actions
          onClick: function (ev) {
            open(key, itemName, { newTab: ev.ctrlKey || ev.metaKey, entry: entry });
          },
        };
      }).filter(Boolean);

      var menuOpts = { items: items, onClose: function () {
        if (activeMenu && activeMenu.el && !document.body.contains(activeMenu.el)) {
          activeMenu = null; activeAnchor = null;
        }
      }};

      if (useCursor) {
        menuOpts.x = opts.position.x;
        menuOpts.y = opts.position.y;
      } else {
        menuOpts.anchor = anchorEl;
        menuOpts.position = 'left';   // opens to the left of the badge
      }

      activeMenu = NPH.ui.menu(menuOpts);
      activeAnchor = anchorEl;
      return activeMenu.el;
    }

    // Toggle helper: if the menu is currently anchored to the same element,
    // dismiss it; otherwise open. Lets badges act as a toggle without each
    // module maintaining its own open-state.
    function toggleItemMenu(itemName, anchorEl, entry) {
      if (activeAnchor === anchorEl && activeMenu) { dismissMenu(); return null; }
      return openItemMenu(itemName, anchorEl, entry);
    }

    // ─── Public API ──────────────────────────────────────────────────────────
    NPH.lookups = {
      actions: ACTIONS,
      open: open,
      openItemMenu: openItemMenu,
      toggleItemMenu: toggleItemMenu,
      dismissItemMenu: dismissMenu,
      resolveWhere: resolveWhere,
      ssw: {
        query: sswQuery,
        openWindow: openSSWWindow,
        openShop: openShopWindow,
      },
      sdb: {
        open: openSDB,
      },
    };
  })(window.NPH);
})();
