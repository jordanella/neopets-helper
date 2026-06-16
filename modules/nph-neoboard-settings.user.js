// ==UserScript==
// @name         Neopets Helper — Neoboard Settings Enhancements
// @namespace    neopets-helper
// @version      1.0.0
// @description  Streamlines Neoboard Settings with inline avatar picker (search, filter, sort), newest avatar display, and switchable post presets
// @author       heir_of_coltzan
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/settings/*
// @match        https://neopets.com/settings/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const NPH = window.NPH;
  if (!NPH) return;
  NPH.registerModule({
    id: 'neoboard-settings',
    name: 'Enhanced Neoboard Settings',
    description: 'Streamlines Neoboard Settings with inline avatar picker (search, filter, sort), newest avatar display, and switchable post presets',
    version: '1.0.0',
    author: 'jordanella',
    category: 'enhancements',
    tags: ['enhancements', 'avatars'],
    defaultEnabled: true,
    keys: ['nph:neoboard-settings-presets', 'nph:neoboard-settings-picker-prefs'],
    requires: { lib: '>=1.0.0' },
  });
  if (!NPH.isModuleEnabled('neoboard-settings')) return;

  // ─── Inject CSS (Vue-proof — lives outside #app) ──────────────────────────
  const style = document.createElement('style');
  style.id = 'nph-neoboard-settings-style';
  style.textContent = `
    /* Hide all settings-desc and input-desc entirely */
    #app .settings-desc,
    #app .input-desc {
      display: none !important;
    }

    /* Hide the first subsection (page intro text) */
    #app .settings-form .settings-subsection:first-child {
      display: none !important;
    }

    /* Hide redundant NeoHTML/NeoSignature labels */
    #app label[for='neohtml_desc'],
    #app label[for='neosig_desc'] {
      display: none !important;
    }

    /* Hide the avatar change button when picker is embedded */
    #avvie_btn.nph-hidden {
      display: none !important;
    }

    /* Hide the avatar popup */
    #SelectAvatarPopup.nph-hidden {
      display: none !important;
    }

    /* Inline avatar picker wrapper */
    #nph-avatar-wrapper {
      margin: 8px 0;
    }

    /* Controls bar */
    .nph-av-controls {
      display: flex;
      gap: 6px;
      margin-bottom: 8px;
      align-items: center;
      padding: 0 20px;
      box-sizing: border-box;
    }
    .nph-av-controls input[type="text"] {
      font-weight: normal !important;
      font-size: 13.3333px !important;
      height: 25px !important;
      box-sizing: border-box;
    }

    /* Tab buttons */
    .nph-av-tabs {
      display: flex;
      gap: 0;
    }
    .nph-av-tab {
      padding: 0 10px;
      font-family: inherit;
      font-size: 13.3333px;
      height: 25px;
      display: inline-flex;
      align-items: center;
      cursor: pointer;
      border: 1px solid #ccc;
      background: #eee;
      color: var(--nph-ui-text-muted);
    }
    .nph-av-tab:first-child { border-radius: 4px 0 0 4px; }
    .nph-av-tab:last-child { border-radius: 0 4px 4px 0; }
    .nph-av-tab + .nph-av-tab { border-left: none; }
    .nph-av-tab.active {
      background: var(--nph-ui-text-muted);
      color: #fff;
      border-color: var(--nph-ui-text-muted);
    }

    /* Sort controls */
    .nph-av-sort {
      display: flex;
      gap: 0;
    }
    .nph-av-sort-btn {
      padding: 0 8px;
      font-family: inherit;
      font-size: 13.3333px;
      height: 25px;
      display: inline-flex;
      align-items: center;
      cursor: pointer;
      border: 1px solid #ccc;
      background: #eee;
      color: var(--nph-ui-text-muted);
    }
    .nph-av-sort-btn:first-child { border-radius: 4px 0 0 4px; }
    .nph-av-sort-btn:last-child { border-radius: 0 4px 4px 0; }
    .nph-av-sort-btn + .nph-av-sort-btn { border-left: none; }
    .nph-av-sort-btn.active {
      background: var(--nph-ui-text-muted);
      color: #fff;
      border-color: var(--nph-ui-text-muted);
    }

    /* Scrollable avatar grid */
    #nph-inline-avatars {
      max-height: 350px;
      overflow-y: auto;
      border: none;
      border-top: 1px solid #ccc;
      border-bottom: 2px solid #ccc;
      padding: 8px;
      background: #fafafa;
      transition: max-height 0.2s ease;
    }

    /* Resize handle */
    #nph-resize-handle {
      height: 6px;
      cursor: ns-resize;
      background: #ddd;
      display: flex;
      align-items: center;
      justify-content: center;
      user-select: none;
    }
    #nph-resize-handle:hover,
    #nph-resize-handle.dragging {
      background: #bbb;
    }
    #nph-resize-handle::after {
      content: '';
      width: 30px;
      height: 2px;
      background: var(--nph-ui-text-dim);
      border-radius: 1px;
    }

    /* Single flat grid for all avatars */
    #nph-av-grid {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 6px;
    }

    /* Avatar items */
    #nph-av-grid .settings-av {
      cursor: pointer;
      text-align: center;
      padding: 4px;
      font-size: 13.3333px;
      border: 2px solid transparent;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #nph-av-grid .settings-av img {
      width: 50px;
      height: 50px;
    }
    #nph-av-grid .settings-av:hover {
      background: #e8e8e8;
    }
    #nph-av-grid .settings-av.selected-av {
      border-color: var(--nph-ui-color-info);
      background: #dbeaff;
    }

    /* Presets modal: window chrome + buttons come from NPH.ui.window and the
       .nph-ui-btn / .nph-ui-btn-group / .nph-ui-btn-danger palette atoms.
       The bespoke #nph-presets-overlay / .nph-modal-* rules were removed. */

    /* Preset list */
    .nph-preset-list {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .nph-preset-item {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 20px 8px 20px;
      border: 1px solid #e0e0e0;
      border-radius: 6px;
      margin-bottom: 6px;
      cursor: pointer;
    }
    .nph-preset-item:hover {
      background: #f5f5f5;
    }
    .nph-preset-item.selected {
      border-color: var(--nph-ui-text-muted);
      background: #f0f0f0;
    }
    .nph-preset-item img {
      width: 50px;
      height: 50px;
      margin-right: 10px;
    }
    .nph-preset-item img.nph-placeholder {
      filter: grayscale(100%);
      opacity: 0.3;
    }
    .nph-preset-info {
      flex: 1;
      min-width: 0;
    }
    .nph-preset-name {
      font-weight: bold;
      font-size: 13px;
    }
    .nph-preset-details {
      font-size: 11px;
      color: var(--nph-ui-text-muted);
      margin-top: 2px;
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 1px 8px;
    }
    .nph-preset-details .nph-detail-label {
      color: var(--nph-ui-text-dim);
      white-space: nowrap;
    }
    .nph-preset-details .nph-detail-value {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .nph-preset-empty {
      text-align: center;
      color: var(--nph-ui-text-dim);
      padding: 20px;
      font-size: 13px;
    }

    /* Save form */
    .nph-save-form {
      border: 1px solid #ddd;
      border-radius: 6px;
      padding: 10px;
      margin-top: 10px;
      background: #fafafa;
    }
    .nph-save-form label {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      margin: 4px 0;
      cursor: pointer;
    }
    .nph-save-form input[type="text"] {
      width: 100%;
      padding: 4px 8px;
      font-size: 13px;
      border: 1px solid #ccc;
      border-radius: 4px;
      margin-bottom: 8px;
      box-sizing: border-box;
    }
    .nph-save-form .nph-save-preview {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 8px 0;
      font-size: 12px;
      color: var(--nph-ui-text-muted);
    }
    .nph-save-form .nph-save-preview img {
      width: 50px;
      height: 50px;
    }

  `;
  document.head.appendChild(style);

  // ─── Snapshot & Cleanup ────────────────────────────────────────────────────
  let popupSnapshot = null;

  function cleanup() {
    const popup = document.getElementById('SelectAvatarPopup');
    const popupBody = popup?.querySelector('.popup-body__2020');

    // Restore popup body from snapshot (avatar elements are lost when Vue destroys our wrapper)
    if (popupBody && popupSnapshot) {
      popupBody.innerHTML = popupSnapshot;
    }

    // Remove our injected elements
    document.getElementById('nph-avatar-wrapper')?.remove();
    document.getElementById('nph-newest-avatar')?.remove();
    document.getElementById('nph-newest-label')?.remove();
    document.getElementById('nph-presets-btn')?.remove();

    // Restore popup & button visibility
    popup?.classList.remove('nph-hidden');
    document.getElementById('avvie_btn')?.classList.remove('nph-hidden');
  }

  // ─── Embed avatar picker inline & show newest ─────────────────────────────
  function embedAvatarPicker() {
    cleanup();
    if (document.getElementById('nph-inline-avatars')) return;

    const popup = document.getElementById('SelectAvatarPopup');
    const changeBtn = document.getElementById('avvie_btn');
    if (!popup || !changeBtn) return;

    const avatarItem = changeBtn.closest('.settings-item');
    if (!avatarItem) return;

    // ── Collect all avatars with metadata ────────────────────────────────────
    const popupBody = popup.querySelector('.popup-body__2020');
    if (!popupBody) return;

    // Snapshot popup HTML before we move anything (for restore on re-init)
    if (!popupSnapshot) {
      popupSnapshot = popupBody.innerHTML;
    }

    // The popup has: .settings-avatars (defaults), <p>Secret Avatars:</p>, .settings-avatars (secrets)
    const avatarGrids = popupBody.querySelectorAll('.settings-avatars');
    const allAvatars = []; // { el, name, type: 'default'|'secret', index }

    let idx = 0;
    avatarGrids.forEach((grid, gridIdx) => {
      const type = gridIdx === 0 ? 'default' : 'secret';
      grid.querySelectorAll('.settings-av').forEach(av => {
        const img = av.querySelector('img');
        const name = img ? img.alt : av.textContent.trim();
        av.title = name;
        av.dataset.nphType = type;
        av.dataset.nphIndex = idx;
        allAvatars.push({ el: av, name, type, index: idx });
        idx++;
      });
    });

    // ── Show "Newest" beside "Current Avatar" in a shared flex row ─────────
    const avatarPreview = document.getElementById('avatar_preview');
    const currentLabel = avatarItem.querySelector('label[for="avatar_preview"]');
    if (avatarPreview && currentLabel && !document.getElementById('nph-newest-avatar') && allAvatars.length) {
      const newest = allAvatars[allAvatars.length - 1];
      const newestImg = newest.el.querySelector('img');

      // Wrap current label+preview and newest label+preview in a flex row
      const row = document.createElement('div');
      row.style.cssText = 'display:flex; align-items:center; gap:16px; grid-column:1/-1;';

      // Fix the current avatar's tooltip — match src to avatar list for proper name
      const currentImg = avatarPreview.querySelector('img');
      if (currentImg) {
        const currentSrc = currentImg.src.replace(/^https?:/, '');
        const match = allAvatars.find(av => {
          const avImg = av.el.querySelector('img');
          return avImg && avImg.src.replace(/^https?:/, '') === currentSrc;
        });
        avatarPreview.title = match ? match.name : '';
        currentImg.alt = match ? match.name : 'Your Avatar';
      }

      // Current group
      const currentGroup = document.createElement('div');
      currentGroup.style.cssText = 'display:flex; align-items:center; gap:8px;';
      currentLabel.parentNode.insertBefore(row, currentLabel);
      currentGroup.appendChild(currentLabel);
      currentGroup.appendChild(avatarPreview);
      row.appendChild(currentGroup);

      // Newest group
      const newestGroup = document.createElement('div');
      newestGroup.id = 'nph-newest-avatar';
      newestGroup.style.cssText = 'display:flex; align-items:center; gap:8px;';

      const newestLabel = document.createElement('label');
      newestLabel.className = 'settings-label';
      newestLabel.style.cssText = 'width:auto; margin-left: 20px;';
      newestLabel.textContent = 'Newest Avatar:';

      const newestPreview = document.createElement('div');
      newestPreview.className = 'settings-ro';
      if (newestImg) {
        const img = document.createElement('img');
        img.src = newestImg.src;
        img.alt = newest.name;
        img.title = newest.name;
        img.height = 50;
        img.width = 50;
        newestPreview.appendChild(img);
      }

      newestGroup.appendChild(newestLabel);
      newestGroup.appendChild(newestPreview);
      row.appendChild(newestGroup);
    }

    // ── Build the picker UI ─────────────────────────────────────────────────
    const wrapper = document.createElement('div');
    wrapper.id = 'nph-avatar-wrapper';

    // State — restore from localStorage if available
    const PICKER_PREFS_KEY = 'nph:neoboard-settings-picker-prefs';
    const savedPrefs = (() => {
      try { return JSON.parse(localStorage.getItem(PICKER_PREFS_KEY)) || {}; }
      catch { return {}; }
    })();

    let activeTab = savedPrefs.tab || 'all';
    let sortBy = savedPrefs.sortBy || 'chrono';
    let sortDir = savedPrefs.sortDir || 'asc';
    let searchQuery = '';

    function savePickerPrefs() {
      localStorage.setItem(PICKER_PREFS_KEY, JSON.stringify({
        tab: activeTab, sortBy, sortDir,
      }));
    }

    // ── Controls row 1: tabs + sort ─────────────────────────────────────────
    const controlsRow1 = document.createElement('div');
    controlsRow1.className = 'nph-av-controls';

    // Tabs
    const tabsDiv = document.createElement('div');
    tabsDiv.className = 'nph-av-tabs';
    ['All', 'Default', 'Secret'].forEach(label => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nph-av-tab' + (label.toLowerCase() === activeTab ? ' active' : '');
      btn.textContent = label;
      btn.dataset.tab = label.toLowerCase();
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        tabsDiv.querySelectorAll('.nph-av-tab').forEach(b => b.classList.toggle('active', b === btn));
        savePickerPrefs();
        renderGrid();
      });
      tabsDiv.appendChild(btn);
    });
    controlsRow1.appendChild(tabsDiv);

    // Sort by
    const sortByDiv = document.createElement('div');
    sortByDiv.className = 'nph-av-sort';
    [['chrono', 'Date'], ['name', 'Name']].forEach(([val, label]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nph-av-sort-btn' + (val === sortBy ? ' active' : '');
      btn.textContent = label;
      btn.dataset.sort = val;
      btn.addEventListener('click', () => {
        sortBy = val;
        sortByDiv.querySelectorAll('.nph-av-sort-btn').forEach(b => b.classList.toggle('active', b === btn));
        savePickerPrefs();
        renderGrid();
      });
      sortByDiv.appendChild(btn);
    });
    controlsRow1.appendChild(sortByDiv);

    // Sort direction
    const sortDirDiv = document.createElement('div');
    sortDirDiv.className = 'nph-av-sort';
    [['asc', '\u2191'], ['desc', '\u2193']].forEach(([val, label]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nph-av-sort-btn' + (val === sortDir ? ' active' : '');
      btn.textContent = label;
      btn.dataset.dir = val;
      btn.addEventListener('click', () => {
        sortDir = val;
        sortDirDiv.querySelectorAll('.nph-av-sort-btn').forEach(b => b.classList.toggle('active', b === btn));
        savePickerPrefs();
        renderGrid();
      });
      sortDirDiv.appendChild(btn);
    });
    controlsRow1.appendChild(sortDirDiv);

    const searchWrap = document.createElement('div');
    searchWrap.style.cssText = 'position:relative; min-width:0; margin-right:auto;';

    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.className = 'settings-textbox';
    searchInput.placeholder = 'Search avatars...';
    searchInput.style.cssText = 'min-width:200px; padding-right:24px !important; box-sizing:border-box; margin:0 !important;';
    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value.toLowerCase();
      clearBtn.style.display = searchInput.value ? 'block' : 'none';
      renderGrid();
    });
    searchWrap.appendChild(searchInput);

    const clearBtn = document.createElement('span');
    clearBtn.textContent = '\u00d7';
    clearBtn.title = 'Clear search';
    clearBtn.style.cssText = 'position:absolute; right: 10px; top:50%; transform:translateY(-50%); cursor:pointer; font-size:16px; color:var(--nph-ui-text-dim); display:none; line-height:1;';
    clearBtn.addEventListener('click', () => {
      searchInput.value = '';
      searchQuery = '';
      clearBtn.style.display = 'none';
      searchInput.focus();
      renderGrid();
    });
    searchWrap.appendChild(clearBtn);

    controlsRow1.appendChild(searchWrap);

    const saveBtn = document.createElement('button');
    saveBtn.textContent = 'Save Avatar';
    saveBtn.className = 'settings-button';
    saveBtn.addEventListener('click', () => {
      const input = document.getElementById('userAv');
      if (input) input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    controlsRow1.appendChild(saveBtn);

    wrapper.appendChild(controlsRow1);

    // ── Scrollable grid area ────────────────────────────────────────────────
    const scrollArea = document.createElement('div');
    scrollArea.id = 'nph-inline-avatars';

    const grid = document.createElement('div');
    grid.id = 'nph-av-grid';
    scrollArea.appendChild(grid);
    wrapper.appendChild(scrollArea);

    // ── Draggable resize handle ─────────────────────────────────────────────
    const resizeHandle = document.createElement('div');
    resizeHandle.id = 'nph-resize-handle';
    resizeHandle.title = 'Drag to resize';
    wrapper.appendChild(resizeHandle);

    let dragging = false;
    let startY = 0;
    let startHeight = 0;
    let userHeight = null; // tracks user-dragged height

    resizeHandle.addEventListener('mousedown', (e) => {
      dragging = true;
      startY = e.clientY;
      startHeight = scrollArea.offsetHeight;
      scrollArea.style.transition = 'none';
      resizeHandle.classList.add('dragging');
      e.preventDefault();
    });

    document.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      userHeight = Math.max(100, startHeight + (e.clientY - startY));
      scrollArea.style.maxHeight = userHeight + 'px';
      scrollArea.style.minHeight = userHeight + 'px';
    });

    document.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      scrollArea.style.transition = '';
      resizeHandle.classList.remove('dragging');
    });

    // Double-click to reset to default
    resizeHandle.addEventListener('dblclick', () => {
      userHeight = null;
      scrollArea.style.maxHeight = '';
      scrollArea.style.minHeight = '';
    });

    // ── Render function ─────────────────────────────────────────────────────
    function renderGrid() {
      // Filter
      let filtered = allAvatars.filter(av => {
        if (activeTab !== 'all' && av.type !== activeTab) return false;
        if (searchQuery && !av.name.toLowerCase().includes(searchQuery)) return false;
        return true;
      });

      // Sort
      filtered.sort((a, b) => {
        let cmp;
        if (sortBy === 'name') {
          cmp = a.name.localeCompare(b.name);
        } else {
          cmp = a.index - b.index;
        }
        return sortDir === 'desc' ? -cmp : cmp;
      });

      // Clear all selections before re-rendering
      allAvatars.forEach(av => av.el.classList.remove('selected-av'));

      // Re-append elements in order
      grid.innerHTML = '';
      filtered.forEach(av => grid.appendChild(av.el));
    }

    renderGrid();

    // ── Insert into page ────────────────────────────────────────────────────
    const avatarSubsection = avatarItem.closest('.settings-subsection');
    if (avatarSubsection) {
      avatarSubsection.after(wrapper);
    } else {
      avatarItem.after(wrapper);
    }

    // Hide button & popup
    changeBtn.classList.add('nph-hidden');
    popup.classList.add('nph-hidden');

    // ── Add Presets button to "Customize Your Posts" section ─────────────
    // The subheaders live in the Vue-rendered #app subtree, which may not have
    // mounted yet at document-idle (see feedback_vue_mount_timing). Inject
    // immediately if the target h3 is already present; otherwise wait for it
    // via a short-lived, bounded MutationObserver and inject once it appears.
    addPresetsButton(allAvatars);
  }

  // Locate the "Customize Your Posts" subheader and append the Presets button.
  // Returns true if injected (or already present), false if the target h3 was
  // not found in the current DOM.
  function injectPresetsButton(allAvatars) {
    if (document.getElementById('nph-presets-btn')) return true;
    const allSubheaders = document.querySelectorAll('#app .settings-subheader h3');
    for (const h3 of allSubheaders) {
      if (h3.textContent.trim() === 'Customize Your Posts') {
        // The h3 is inside a <span> — make the span a flex row
        const span = h3.parentElement;
        if (span) {
          span.style.cssText = 'display:flex; align-items:center; max-width:100%; background: rgb(232, 232, 232); padding-right:20px;';
          h3.style.cssText = 'flex:1;';

          const presetsBtn = document.createElement('button');
          presetsBtn.id = 'nph-presets-btn';
          presetsBtn.type = 'button';
          presetsBtn.textContent = 'Presets';
          presetsBtn.className = 'settings-button';
          presetsBtn.addEventListener('click', () => openPresetsModal(allAvatars));
          span.appendChild(presetsBtn);
        }
        return true;
      }
    }
    return false;
  }

  function addPresetsButton(allAvatars) {
    // Fast path: subheader already rendered.
    if (injectPresetsButton(allAvatars)) return;
    // Vue hasn't rendered the "Customize Your Posts" subheader yet. Wait for
    // any subheader h3 to appear (bounded), then run the find+inject once.
    NPH.dom.waitFor('#app .settings-subheader h3', {
      predicate: () => Array.from(document.querySelectorAll('#app .settings-subheader h3'))
        .some(h3 => h3.textContent.trim() === 'Customize Your Posts'),
      timeout: 10000,
    }).then(() => injectPresetsButton(allAvatars)).catch(() => {});
  }

  // ─── Presets ───────────────────────────────────────────────────────────────
  const PRESETS_KEY = 'nph:neoboard-settings-presets';

  function loadPresets() {
    try { return JSON.parse(localStorage.getItem(PRESETS_KEY)) || []; }
    catch { return []; }
  }

  function savePresets(presets) {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
  }

  function getCurrentSettings() {
    const avatar = document.getElementById('userAv')?.value || '';
    const neohtml = document.getElementById('neohtml_id')?.value || '';
    const neosig = document.getElementById('neosignature_id')?.value || '';
    const avatarImg = document.querySelector('#avatar_preview img');
    const avatarSrc = avatarImg ? avatarImg.src : '';
    return { avatar, avatarSrc, neohtml, neosig };
  }

  function applyPreset(preset) {
    if (preset.avatar) {
      // Remove old selection, select new avatar, update hidden input
      const oldSelected = document.querySelector('.selected-av');
      if (oldSelected) oldSelected.classList.remove('selected-av');
      const avEl = document.getElementById(preset.avatar + 'Avvie');
      if (avEl) avEl.classList.add('selected-av');
      const avInput = document.getElementById('userAv');
      if (avInput) {
        avInput.value = preset.avatar;
        avInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    if (preset.neohtml !== null && preset.neohtml !== undefined) {
      const el = document.getElementById('neohtml_id');
      if (el) {
        el.value = preset.neohtml;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    if (preset.neosig !== null && preset.neosig !== undefined) {
      const el = document.getElementById('neosignature_id');
      if (el) {
        el.value = preset.neosig;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  }

  let _presetsWin = null;

  function openPresetsModal(allAvatars) {
    if (_presetsWin) { _presetsWin.close(); _presetsWin = null; }

    let selectedIdx = null;

    // Build the body content shell inside a flex column — list scrolls,
    // footer pinned at the bottom. Lives entirely inside NPH.ui.window's
    // body area so window chrome (titlebar, close, drag, resize) is free.
    const shell = document.createElement('div');
    shell.className = 'nph-ui-themed';
    shell.style.cssText = 'display:flex;flex-direction:column;height:100%;min-height:0;';

    const body = document.createElement('div');
    body.style.cssText = 'flex:1;min-height:0;overflow-y:auto;padding:12px 16px;';
    shell.appendChild(body);

    const footer = document.createElement('div');
    footer.style.cssText =
      'padding:10px 16px;border-top:1px solid var(--nph-ui-separator);'
      + 'display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;';
    shell.appendChild(footer);

    function makeFooterBtn(text, onClick) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nph-ui-btn nph-ui-btn-sm';
      btn.textContent = text;
      btn.addEventListener('click', onClick);
      return btn;
    }

    // Apply button group — palette btn-group atom strips inter-btn radii.
    const applyGroup = document.createElement('div');
    applyGroup.className = 'nph-ui-btn-group';

    const applyAllBtn = makeFooterBtn('Apply All', () => {
      const preset = getSelected();
      if (!preset) return;
      applyPreset(preset);
    });

    const applyAvatarBtn = makeFooterBtn('Avatar', () => {
      const preset = getSelected();
      if (!preset || !preset.avatar) return;
      applyPreset({ avatar: preset.avatar });
    });

    const applyHtmlBtn = makeFooterBtn('NeoHTML', () => {
      const preset = getSelected();
      if (!preset || preset.neohtml === null || preset.neohtml === undefined) return;
      applyPreset({ neohtml: preset.neohtml });
    });

    const applySigBtn = makeFooterBtn('Signature', () => {
      const preset = getSelected();
      if (!preset || preset.neosig === null || preset.neosig === undefined) return;
      applyPreset({ neosig: preset.neosig });
    });

    applyGroup.append(applyAllBtn, applyAvatarBtn, applyHtmlBtn, applySigBtn);

    // Confirmation helper — first click shows "Confirm?", second executes
    let pendingConfirm = null;
    function resetConfirm() {
      if (pendingConfirm) {
        pendingConfirm.btn.textContent = pendingConfirm.originalText;
        pendingConfirm = null;
      }
    }
    // Reset confirm state on any click outside the pending button
    shell.addEventListener('click', (e) => {
      if (pendingConfirm && e.target !== pendingConfirm.btn) resetConfirm();
    });

    function withConfirm(btn, originalText, action) {
      if (pendingConfirm && pendingConfirm.btn === btn) {
        resetConfirm();
        action();
      } else {
        resetConfirm();
        pendingConfirm = { btn, originalText };
        btn.textContent = 'Confirm?';
      }
    }

    const updateBtn = makeFooterBtn('Update', () => {
      if (selectedIdx === null) return;
      withConfirm(updateBtn, 'Update', () => {
        const presets = loadPresets();
        const current = getCurrentSettings();
        const old = presets[selectedIdx];
        presets[selectedIdx] = {
          name: old.name,
          ...(old.avatar !== undefined ? { avatar: current.avatar, avatarSrc: current.avatarSrc } : {}),
          ...(old.neohtml !== undefined ? { neohtml: current.neohtml } : {}),
          ...(old.neosig !== undefined ? { neosig: current.neosig } : {}),
        };
        savePresets(presets);
        renderList();
      });
    });

    const deleteBtn = makeFooterBtn('Delete', () => {
      if (selectedIdx === null) return;
      withConfirm(deleteBtn, 'Delete', () => {
        const presets = loadPresets();
        presets.splice(selectedIdx, 1);
        savePresets(presets);
        selectedIdx = null;
        renderList();
        updateFooterState();
      });
    });
    deleteBtn.classList.add('nph-ui-btn-danger');

    const saveNewBtn = makeFooterBtn('New Preset', () => {
      selectedIdx = null;
      updateFooterState();
      showSaveForm();
    });
    saveNewBtn.style.cssText = 'margin-left:auto;';

    footer.append(applyGroup, updateBtn, deleteBtn, saveNewBtn);

    _presetsWin = NPH.ui.window({
      id: 'nph-neoboard-presets',
      title: 'Neoboard Presets',
      width: 650,
      height: 520,
      minWidth: 480,
      minHeight: 320,
      resizable: true,
      closable: true,
      flushBody: true,  // shell handles its own padding
      onClose: function () { _presetsWin = null; },
    });
    _presetsWin.setContent(shell);

    function getSelected() {
      if (selectedIdx === null) return null;
      return loadPresets()[selectedIdx] || null;
    }

    function updateFooterState() {
      const preset = getSelected();
      const hasSelection = preset !== null;
      applyAllBtn.disabled = !hasSelection;
      applyAvatarBtn.disabled = !hasSelection || !preset.avatar;
      applyHtmlBtn.disabled = !hasSelection || preset.neohtml === null || preset.neohtml === undefined;
      applySigBtn.disabled = !hasSelection || preset.neosig === null || preset.neosig === undefined;
      updateBtn.disabled = !hasSelection;
      deleteBtn.disabled = !hasSelection;
    }

    // Helpers
    function avatarSrcByKey(key) {
      if (!key) return '';
      const match = allAvatars.find(av => av.el.id === key + 'Avvie');
      if (match) {
        const img = match.el.querySelector('img');
        return img ? img.src : '';
      }
      return '';
    }

    function avatarNameByKey(key) {
      if (!key) return '';
      const match = allAvatars.find(av => av.el.id === key + 'Avvie');
      return match ? match.name : key;
    }

    function avatarNameFromSrc(src) {
      if (!src) return '';
      const normalized = src.replace(/^https?:/, '');
      const match = allAvatars.find(av => {
        const img = av.el.querySelector('img');
        return img && img.src.replace(/^https?:/, '') === normalized;
      });
      return match ? match.name : '';
    }

    // Render preset list
    function renderList() {
      const presets = loadPresets();
      body.innerHTML = '';

      if (!presets.length) {
        body.innerHTML = '<div class="nph-preset-empty">Click "New Preset" to save your first preset!</div>';
        updateFooterState();
        return;
      }

      const list = document.createElement('ul');
      list.className = 'nph-preset-list';

      presets.forEach((preset, idx) => {
        const item = document.createElement('li');
        item.className = 'nph-preset-item' + (idx === selectedIdx ? ' selected' : '');

        item.addEventListener('click', () => {
          selectedIdx = (selectedIdx === idx) ? null : idx;
          list.querySelectorAll('.nph-preset-item').forEach((li, i) => {
            li.classList.toggle('selected', i === selectedIdx);
          });
          updateFooterState();
        });

        // Avatar thumbnail (placeholder if no avatar in preset)
        const src = preset.avatar ? (preset.avatarSrc || avatarSrcByKey(preset.avatar)) : '';
        const img = document.createElement('img');
        if (src) {
          img.src = src;
          img.alt = avatarNameByKey(preset.avatar);
        } else {
          img.src = '//images.neopets.com/neoboards/avatars/default.gif';
          img.alt = 'No avatar';
          img.className = 'nph-placeholder';
        }
        item.appendChild(img);

        // Info
        const info = document.createElement('div');
        info.className = 'nph-preset-info';

        const name = document.createElement('div');
        name.className = 'nph-preset-name';
        name.textContent = preset.name;
        info.appendChild(name);

        const details = document.createElement('div');
        details.className = 'nph-preset-details';

        function addDetail(label, value) {
          const l = document.createElement('span');
          l.className = 'nph-detail-label';
          l.textContent = label;
          const v = document.createElement('span');
          v.className = 'nph-detail-value';
          v.textContent = value;
          details.appendChild(l);
          details.appendChild(v);
        }

        if (preset.avatar) {
          addDetail('Avatar:', avatarNameByKey(preset.avatar));
        }
        if (preset.neohtml !== null && preset.neohtml !== undefined) {
          addDetail('NeoHTML:', preset.neohtml || '(empty)');
        }
        if (preset.neosig !== null && preset.neosig !== undefined) {
          addDetail('NeoSig:', preset.neosig || '(empty)');
        }
        info.appendChild(details);
        item.appendChild(info);
        list.appendChild(item);
      });

      body.appendChild(list);
      updateFooterState();
    }

    // Save form
    function showSaveForm() {
      body.innerHTML = '';
      const current = getCurrentSettings();

      const form = document.createElement('div');
      form.className = 'nph-save-form';

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.placeholder = 'Preset name...';
      form.appendChild(nameInput);

      const preview = document.createElement('div');
      preview.className = 'nph-save-preview';
      if (current.avatarSrc) {
        const img = document.createElement('img');
        img.src = current.avatarSrc;
        preview.appendChild(img);
      }
      const previewText = document.createElement('div');
      previewText.innerHTML = [
        current.avatar ? 'Avatar: ' + avatarNameFromSrc(current.avatarSrc) : '',
        current.neohtml ? 'NeoHTML: ' + current.neohtml : '',
        current.neosig ? 'NeoSig: ' + current.neosig : '',
      ].filter(Boolean).join('<br>');
      preview.appendChild(previewText);
      form.appendChild(preview);

      const includeAvatar = createCheckbox('Include Avatar', true);
      const includeHtml = createCheckbox('Include NeoHTML', true);
      const includeSig = createCheckbox('Include NeoSignature', true);
      form.appendChild(includeAvatar.label);
      form.appendChild(includeHtml.label);
      form.appendChild(includeSig.label);

      const btnRow = document.createElement('div');
      btnRow.style.cssText = 'display:flex; gap:8px; margin-top:10px; justify-content:flex-end;';

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'nph-ui-btn nph-ui-btn-sm';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', () => { selectedIdx = null; renderList(); });
      btnRow.appendChild(cancelBtn);

      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'nph-ui-btn nph-ui-btn-sm nph-ui-btn-primary';
      confirmBtn.textContent = 'Save Preset';
      confirmBtn.addEventListener('click', () => {
        const presetName = nameInput.value.trim();
        if (!presetName) { nameInput.focus(); return; }

        const preset = { name: presetName };
        if (includeAvatar.checkbox.checked) {
          preset.avatar = current.avatar;
          preset.avatarSrc = current.avatarSrc;
        }
        if (includeHtml.checkbox.checked) {
          preset.neohtml = current.neohtml;
        }
        if (includeSig.checkbox.checked) {
          preset.neosig = current.neosig;
        }

        const presets = loadPresets();
        presets.push(preset);
        savePresets(presets);
        selectedIdx = presets.length - 1;
        renderList();
      });
      btnRow.appendChild(confirmBtn);
      form.appendChild(btnRow);

      body.appendChild(form);
      nameInput.focus();
    }

    function createCheckbox(text, checked) {
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = checked;
      label.appendChild(checkbox);
      label.appendChild(document.createTextNode(text));
      return { label, checkbox };
    }

    renderList();
  }

  // ─── Init ─────────────────────────────────────────────────────────────────
  // SPA-aware: re-apply when navigating back to the neoboards tab
  function init() {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        embedAvatarPicker();
      });
    });
  }

  NPH.dom.waitFor('#userAv').then(init).catch(() => {});

  // Watch for Vue re-renders (tab switching destroys and recreates content)
  const appEl = document.getElementById('app');
  if (appEl) {
    NPH.dom.guardReinit({
      root: appEl,
      marker: '#userAv',
      injection: '#nph-inline-avatars',
      init,
    });
  }

})();
