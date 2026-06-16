// ==UserScript==
// @name         Neopets Helper — Gallery Sort
// @namespace    neopets-helper
// @version      1.0.0
// @description  Drag-and-drop reordering for gallery items on the rank page with multi-select and swap mode
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/gallery/index.phtml*
// @match        https://neopets.com/gallery/index.phtml*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  var NPH = window.NPH;
  if (!NPH) { console.warn('[NPH] Shared library not loaded'); return; }

  NPH.registerModule({
    id: 'gallery-sort',
    name: 'Gallery Sort',
    description: 'Drag-and-drop reordering for gallery items on the rank page',
    version: '1.0.0',
    author: 'jordanella',
    category: 'helper',
    tags: ['helper', 'gallery'],
    defaultEnabled: true,
    keys: [],
    requires: { lib: '>=1.0.0' },
  });

  if (!NPH.isModuleEnabled('gallery-sort')) return;

  // Only run on the rank view
  var params = new URLSearchParams(window.location.search);
  if (params.get('dowhat') !== 'rank') return;

  var form = document.getElementById('gallery_form');
  if (!form) return;

  var rankInputs = form.querySelectorAll('input.glry_rank');
  if (!rankInputs.length) return;

  // ── Parse items from existing table ──
  var items = [];
  rankInputs.forEach(function (input) {
    var rankTd = input.closest('td');
    if (!rankTd) return;
    var nameMatch = input.name.match(/rank_arr\[(\d+)\]/);
    if (!nameMatch) return;
    var itemId = nameMatch[1];
    var rankRow = rankTd.closest('tr');
    var colIndex = Array.prototype.indexOf.call(rankRow.children, rankTd);
    var imgSrc = '', imgTitle = '', itemName = '', qty = '';
    var row = rankRow;
    while (row && row.previousElementSibling) {
      row = row.previousElementSibling;
      var cells = row.children;
      if (cells.length <= colIndex) continue;
      var cell = cells[colIndex];
      var qtyFont = cell.querySelector('font.textcolor');
      if (qtyFont && qtyFont.textContent.match(/Qty:/)) qty = qtyFont.textContent;
      var img = cell.querySelector('img.itemimg');
      if (img) {
        imgSrc = img.src;
        imgTitle = img.title;
        var nameEl = cell.querySelector('b.textcolor');
        if (nameEl) itemName = nameEl.textContent;
        break;
      }
    }
    items.push({ id: itemId, name: itemName, imgSrc: imgSrc, imgTitle: imgTitle, qty: qty, input: input });
  });

  if (!items.length) return;

  var table = form.querySelector('table');
  if (!table) return;

  // ── State ──
  var selected = new Set();    // Set of itemId strings
  var lastClickedIndex = -1;   // for shift-click range
  var swapMode = false;
  var contextTarget = null;    // card element right-clicked on

  // ── Toolbar ──
  var toolbar = document.createElement('div');
  toolbar.style.cssText = 'display:flex; justify-content:center; align-items:center; gap:12px; padding:8px 0; font-size:13px;';

  var modeLabel = document.createElement('label');
  modeLabel.style.cssText = 'display:flex; align-items:center; gap:4px; cursor:pointer; user-select:none;';
  var modeCheckbox = document.createElement('input');
  modeCheckbox.type = 'checkbox';
  modeCheckbox.style.cursor = 'pointer';
  modeCheckbox.addEventListener('change', function () { swapMode = modeCheckbox.checked; updateModeIndicator(); });
  modeLabel.appendChild(modeCheckbox);
  modeLabel.appendChild(document.createTextNode('Swap Mode'));
  toolbar.appendChild(modeLabel);

  var modeIndicator = document.createElement('span');
  modeIndicator.style.cssText = 'padding:2px 8px; border-radius:3px; font-size:11px; font-weight:bold;';
  toolbar.appendChild(modeIndicator);

  var selectAllBtn = document.createElement('button');
  selectAllBtn.type = 'button';
  selectAllBtn.textContent = 'Select All';
  selectAllBtn.style.cssText = 'padding:2px 8px; cursor:pointer; font-size:12px;';
  selectAllBtn.addEventListener('click', function () {
    items.forEach(function (item) { selected.add(item.id); });
    renderSelection();
  });
  toolbar.appendChild(selectAllBtn);

  var clearSelBtn = document.createElement('button');
  clearSelBtn.type = 'button';
  clearSelBtn.textContent = 'Clear Selection';
  clearSelBtn.style.cssText = 'padding:2px 8px; cursor:pointer; font-size:12px;';
  clearSelBtn.addEventListener('click', function () {
    selected.clear();
    lastClickedIndex = -1;
    renderSelection();
  });
  toolbar.appendChild(clearSelBtn);

  var selCount = document.createElement('span');
  selCount.style.cssText = 'font-size:11px; color:var(--nph-ui-text-dim);';
  toolbar.appendChild(selCount);

  function updateModeIndicator() {
    if (swapMode) {
      modeIndicator.textContent = 'SWAP';
      modeIndicator.style.background = '#ffeeba';
      modeIndicator.style.color = '#856404';
    } else {
      modeIndicator.textContent = 'INSERT';
      modeIndicator.style.background = '#d4edda';
      modeIndicator.style.color = '#155724';
    }
  }
  updateModeIndicator();

  // ── Grid container ──
  var container = document.createElement('div');
  container.id = 'nph-gallery-sort';
  container.style.cssText = 'display:grid; grid-template-columns:repeat(4, 130px); gap:8px; justify-content:center; padding:8px 0; position:relative;';

  // ── Build cards ──
  var cardMap = {}; // itemId -> card element
  items.forEach(function (item, index) {
    var card = document.createElement('div');
    card.className = 'nph-gallery-card';
    card.dataset.itemId = item.id;
    card.dataset.index = index;
    card.draggable = true;
    card.style.cssText = [
      'width:130px', 'text-align:center', 'padding:8px',
      'border:2px solid #ccc', 'background:#fff', 'cursor:grab',
      'user-select:none', 'position:relative', 'box-sizing:border-box',
    ].join(';');

    var img = document.createElement('img');
    img.src = item.imgSrc;
    img.title = item.imgTitle;
    img.style.cssText = 'width:80px; height:80px; border:1px solid #000; pointer-events:none;';
    card.appendChild(img);

    var nameDiv = document.createElement('div');
    nameDiv.style.cssText = 'font-size:11px; font-weight:bold; margin:4px 0 2px; line-height:1.2; pointer-events:none;';
    nameDiv.textContent = item.name;
    card.appendChild(nameDiv);

    var qtyDiv = document.createElement('div');
    qtyDiv.style.cssText = 'font-size:10px; color:var(--nph-ui-text-dim); margin-bottom:4px; pointer-events:none;';
    qtyDiv.textContent = item.qty;
    card.appendChild(qtyDiv);

    var rankLabel = document.createElement('div');
    rankLabel.className = 'nph-rank-label';
    rankLabel.style.cssText = 'font-size:10px; color:var(--nph-ui-text-muted); pointer-events:none;';
    rankLabel.textContent = '#' + (index + 1);
    card.appendChild(rankLabel);

    cardMap[item.id] = card;
    container.appendChild(card);
  });

  // ── Drop indicator line ──
  var dropIndicator = document.createElement('div');
  dropIndicator.style.cssText = [
    'position:absolute', 'width:3px', 'background:var(--nph-ui-color-info)', 'pointer-events:none',
    'display:none', 'z-index:100', 'top:0', 'height:100%',
  ].join(';');
  container.appendChild(dropIndicator);

  // ── Insert into DOM ──
  table.parentNode.insertBefore(toolbar, table);
  table.parentNode.insertBefore(container, table);
  table.style.display = 'none';

  var submitArea = document.createElement('div');
  submitArea.style.cssText = 'text-align:center; padding:12px 0;';
  var newSubmitBtn = document.createElement('input');
  newSubmitBtn.type = 'submit';
  newSubmitBtn.value = 'Submit Rankings';
  newSubmitBtn.className = 'save_rank1';
  newSubmitBtn.style.cssText = 'padding:6px 20px; font-size:14px; cursor:pointer;';
  submitArea.appendChild(newSubmitBtn);
  container.parentNode.insertBefore(submitArea, container.nextSibling);

  // ── Context menu ──
  var ctxMenu = document.createElement('div');
  ctxMenu.style.cssText = [
    'position:fixed', 'background:#fff', 'border:1px solid #ccc', 'box-shadow:2px 2px 6px rgba(0,0,0,0.2)',
    'z-index:10000', 'display:none', 'min-width:140px', 'font-size:13px',
  ].join(';');

  function makeMenuItem(label, action) {
    var item = document.createElement('div');
    item.textContent = label;
    item.style.cssText = 'padding:6px 12px; cursor:pointer; white-space:nowrap;';
    item.addEventListener('mouseenter', function () { item.style.background = '#e8e8e8'; });
    item.addEventListener('mouseleave', function () { item.style.background = ''; });
    item.addEventListener('click', function () {
      hideContextMenu();
      action();
    });
    ctxMenu.appendChild(item);
    return item;
  }

  makeMenuItem('Insert Before', function () {
    if (!contextTarget || !selected.size) return;
    moveSelectedRelativeTo(contextTarget.dataset.itemId, 'before');
  });
  makeMenuItem('Insert After', function () {
    if (!contextTarget || !selected.size) return;
    moveSelectedRelativeTo(contextTarget.dataset.itemId, 'after');
  });
  makeMenuItem('Swap With Selection', function () {
    if (!contextTarget || !selected.size) return;
    swapWithTarget(contextTarget.dataset.itemId);
  });

  document.body.appendChild(ctxMenu);

  function hideContextMenu() { ctxMenu.style.display = 'none'; }
  document.addEventListener('click', hideContextMenu);
  document.addEventListener('scroll', hideContextMenu, true);

  // ── Helper: get ordered array of card elements ──
  function getCards() {
    return Array.prototype.slice.call(container.querySelectorAll('.nph-gallery-card'));
  }

  function getCardIds() {
    return getCards().map(function (c) { return c.dataset.itemId; });
  }

  function getItemIndex(itemId) {
    return getCardIds().indexOf(itemId);
  }

  // ── Selection rendering ──
  function renderSelection() {
    getCards().forEach(function (card) {
      if (selected.has(card.dataset.itemId)) {
        card.style.borderColor = 'var(--nph-ui-color-info)';
        card.style.background = '#e3f2fd';
      } else {
        card.style.borderColor = '#ccc';
        card.style.background = '#fff';
      }
    });
    selCount.textContent = selected.size ? selected.size + ' selected' : '';
  }

  // ── Update rank values ──
  function updateRanks() {
    var cards = getCards();
    cards.forEach(function (card, index) {
      var itemId = card.dataset.itemId;
      var item = items.find(function (i) { return i.id === itemId; });
      if (item) {
        item.input.value = index + 1;
        item.input.setAttribute('data-new_rank', 'y');
      }
      card.dataset.index = index;
      var label = card.querySelector('.nph-rank-label');
      if (label) label.textContent = '#' + (index + 1);
    });
  }

  // ── Move selected items relative to a target ──
  function moveSelectedRelativeTo(targetId, position) {
    if (selected.has(targetId) && position !== 'swap') return; // can't insert before/after self

    var ids = getCardIds();
    var selectedIds = ids.filter(function (id) { return selected.has(id); });
    var remaining = ids.filter(function (id) { return !selected.has(id); });

    var targetIdx = remaining.indexOf(targetId);
    if (targetIdx === -1) return; // target was also selected

    var insertIdx = position === 'after' ? targetIdx + 1 : targetIdx;

    // Splice selected items into the remaining array
    var args = [insertIdx, 0].concat(selectedIds);
    Array.prototype.splice.apply(remaining, args);

    // Reorder DOM
    remaining.forEach(function (id) {
      container.appendChild(cardMap[id]);
    });

    updateRanks();
  }

  // ── Swap: selected items trade places with a contiguous block at target ──
  function swapWithTarget(targetId) {
    if (selected.has(targetId)) return;

    var ids = getCardIds();
    var selectedIds = ids.filter(function (id) { return selected.has(id); });
    if (!selectedIds.length) return;

    var targetIdx = ids.indexOf(targetId);

    // Collect a contiguous block of unselected items at the target, same size as selection
    var unselectedAtTarget = [];
    // Start from targetIdx, grab up to selectedIds.length unselected items
    for (var i = targetIdx; i < ids.length && unselectedAtTarget.length < selectedIds.length; i++) {
      if (!selected.has(ids[i])) unselectedAtTarget.push(ids[i]);
    }

    // Build new order by replacing selected positions with target block and vice versa
    var selectedPositions = [];
    var targetPositions = [];
    ids.forEach(function (id, idx) {
      if (selectedIds.indexOf(id) !== -1) selectedPositions.push(idx);
      if (unselectedAtTarget.indexOf(id) !== -1) targetPositions.push(idx);
    });

    // Simple swap: put target items where selected were, selected where target were
    var newIds = ids.slice();
    for (var s = 0; s < selectedIds.length && s < selectedPositions.length; s++) {
      if (s < unselectedAtTarget.length && s < targetPositions.length) {
        newIds[selectedPositions[s]] = unselectedAtTarget[s];
        newIds[targetPositions[s]] = selectedIds[s];
      }
    }

    newIds.forEach(function (id) {
      container.appendChild(cardMap[id]);
    });

    updateRanks();
  }

  // ── Click selection (Ctrl, Shift) ──
  container.addEventListener('click', function (e) {
    var card = e.target.closest('.nph-gallery-card');
    if (!card) return;

    var itemId = card.dataset.itemId;
    var currentIndex = getItemIndex(itemId);

    if (e.shiftKey && lastClickedIndex !== -1) {
      // Range select
      var ids = getCardIds();
      var start = Math.min(lastClickedIndex, currentIndex);
      var end = Math.max(lastClickedIndex, currentIndex);
      if (!e.ctrlKey && !e.metaKey) selected.clear();
      for (var i = start; i <= end; i++) {
        selected.add(ids[i]);
      }
    } else if (e.ctrlKey || e.metaKey) {
      // Toggle individual
      if (selected.has(itemId)) {
        selected.delete(itemId);
      } else {
        selected.add(itemId);
      }
    } else {
      // Plain click — select just this one
      selected.clear();
      selected.add(itemId);
    }

    lastClickedIndex = currentIndex;
    renderSelection();
  });

  // ── Context menu ──
  container.addEventListener('contextmenu', function (e) {
    var card = e.target.closest('.nph-gallery-card');
    if (!card) return;
    e.preventDefault();
    contextTarget = card;

    // If right-clicked card is not in selection, make it the only selection target reference
    // but don't change selection — the menu acts on selection relative to this card

    ctxMenu.style.display = 'block';
    ctxMenu.style.left = e.clientX + 'px';
    ctxMenu.style.top = e.clientY + 'px';

    // Clamp to viewport
    var rect = ctxMenu.getBoundingClientRect();
    if (rect.right > window.innerWidth) ctxMenu.style.left = (window.innerWidth - rect.width - 4) + 'px';
    if (rect.bottom > window.innerHeight) ctxMenu.style.top = (window.innerHeight - rect.height - 4) + 'px';
  });

  // ── Drag and Drop (native HTML5) ──
  var draggedIds = [];

  container.addEventListener('dragstart', function (e) {
    var card = e.target.closest('.nph-gallery-card');
    if (!card) return;

    // If dragging an unselected card, select only it
    if (!selected.has(card.dataset.itemId)) {
      selected.clear();
      selected.add(card.dataset.itemId);
      renderSelection();
    }

    draggedIds = getCardIds().filter(function (id) { return selected.has(id); });

    // Ghost image: show count badge
    var ghost = card.cloneNode(true);
    ghost.style.cssText = card.style.cssText + '; position:absolute; top:-9999px; left:-9999px; opacity:0.8;';
    if (draggedIds.length > 1) {
      var badge = document.createElement('div');
      badge.textContent = draggedIds.length;
      badge.style.cssText = [
        'position:absolute', 'top:-6px', 'right:-6px', 'background:var(--nph-ui-color-info)', 'color:var(--nph-ui-window-header-fg)',
        'border-radius:50%', 'width:20px', 'height:20px', 'line-height:20px',
        'text-align:center', 'font-size:11px', 'font-weight:bold',
      ].join(';');
      ghost.appendChild(badge);
    }
    document.body.appendChild(ghost);
    e.dataTransfer.setDragImage(ghost, 65, 50);
    setTimeout(function () { document.body.removeChild(ghost); }, 0);

    e.dataTransfer.effectAllowed = 'move';

    // Dim dragged items
    draggedIds.forEach(function (id) {
      cardMap[id].style.opacity = '0.3';
    });
  });

  container.addEventListener('dragover', function (e) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';

    var card = e.target.closest('.nph-gallery-card');
    if (!card || draggedIds.indexOf(card.dataset.itemId) !== -1) {
      dropIndicator.style.display = 'none';
      return;
    }

    if (swapMode) {
      // Highlight swap target
      getCards().forEach(function (c) {
        if (draggedIds.indexOf(c.dataset.itemId) === -1) {
          c.style.outline = '';
        }
      });
      card.style.outline = '2px solid #ff9800';
      dropIndicator.style.display = 'none';
    } else {
      // Show insert indicator
      var rect = card.getBoundingClientRect();
      var containerRect = container.getBoundingClientRect();
      var midX = rect.left + rect.width / 2;
      var insertBefore = e.clientX < midX;

      dropIndicator.style.display = 'block';
      dropIndicator.style.height = rect.height + 'px';
      dropIndicator.style.top = (rect.top - containerRect.top) + 'px';
      if (insertBefore) {
        dropIndicator.style.left = (rect.left - containerRect.left - 2) + 'px';
      } else {
        dropIndicator.style.left = (rect.right - containerRect.left) + 'px';
      }
    }
  });

  container.addEventListener('dragleave', function (e) {
    var card = e.target.closest('.nph-gallery-card');
    if (card) card.style.outline = '';
  });

  container.addEventListener('drop', function (e) {
    e.preventDefault();
    dropIndicator.style.display = 'none';

    var card = e.target.closest('.nph-gallery-card');
    if (!card || draggedIds.indexOf(card.dataset.itemId) !== -1) {
      restoreDragOpacity();
      return;
    }

    card.style.outline = '';

    if (swapMode) {
      swapWithTarget(card.dataset.itemId);
    } else {
      // Determine insert before or after based on drop position
      var rect = card.getBoundingClientRect();
      var midX = rect.left + rect.width / 2;
      var position = e.clientX < midX ? 'before' : 'after';
      moveSelectedRelativeTo(card.dataset.itemId, position);
    }

    restoreDragOpacity();
  });

  container.addEventListener('dragend', function () {
    dropIndicator.style.display = 'none';
    restoreDragOpacity();
    // Clear outlines
    getCards().forEach(function (c) { c.style.outline = ''; });
  });

  function restoreDragOpacity() {
    draggedIds.forEach(function (id) {
      cardMap[id].style.opacity = '1';
    });
    draggedIds = [];
  }

  // ── Initial rank update ──
  updateRanks();
  renderSelection();
})();
