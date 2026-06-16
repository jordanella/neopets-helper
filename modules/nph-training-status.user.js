// ==UserScript==
// @name         Neopets Helper — Training Status
// @namespace    neopets-helper
// @version      1.0.0
// @description  Visual progress bars for training stats on all training school status pages
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/pirates/academy.phtml*
// @match        https://neopets.com/pirates/academy.phtml*
// @match        https://www.neopets.com/island/training.phtml*
// @match        https://neopets.com/island/training.phtml*
// @match        https://www.neopets.com/island/fight_training.phtml*
// @match        https://neopets.com/island/fight_training.phtml*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const NPH = window.NPH;
  if (!NPH) { console.warn('[NPH] Shared library not loaded'); return; }

  NPH.registerModule({
    id: 'training-status',
    name: 'Training Status',
    description: 'Visual progress bars for training stats on all training school status pages',
    version: '1.0.0',
    author: 'jordanella',
    category: 'helper',
    tags: ['helper', 'training'],
    defaultEnabled: true,
    keys: ['nph:training-status:pinned'],
    requires: { lib: '>=1.0.0' },
  });

  if (!NPH.isModuleEnabled('training-status')) return;

  // Only run on the status page
  const params = new URLSearchParams(window.location.search);
  if (params.get('type') !== 'status') return;

  // ─── School config ──────────────────────────────────────────────────────────

  const SCHOOLS = {
    academy: {
      levelMax: 40,
      statCap: 2,
      hpCap: 2,
      tiers: [10, 20, 30],
    },
    training: {
      levelMax: 250,
      statCap: 2,
      hpCap: 3,
      tiers: [20, 40, 80, 100, 120, 150, 200],
    },
    fight: {
      levelMax: 750,
      statCap: 2,
      hpCap: 3,
      tiers: [],
    },
  };

  const path = window.location.pathname;
  let school, processFile;

  if (path.includes('academy.phtml')) {
    school = SCHOOLS.academy;
    processFile = 'process_academy.phtml';
  } else if (path.includes('fight_training.phtml')) {
    school = SCHOOLS.fight;
    processFile = 'process_fight_training.phtml';
  } else if (path.includes('training.phtml')) {
    school = SCHOOLS.training;
    processFile = 'process_training.phtml';
  } else {
    return;
  }

  const STAT_BAR_MAX = Math.max(school.statCap, school.hpCap) * school.levelMax;
  const PIN_KEY = 'nph:training-status:pinned';

  function getPinned() {
    try { return JSON.parse(localStorage.getItem(PIN_KEY)) || []; } catch { return []; }
  }
  function setPinned(list) { localStorage.setItem(PIN_KEY, JSON.stringify(list)); }
  function isPinned(name) { return getPinned().includes(name); }
  function togglePin(name) {
    const list = getPinned();
    const idx = list.indexOf(name);
    if (idx >= 0) list.splice(idx, 1); else list.push(name);
    setPinned(list);
    return idx < 0; // returns new pinned state
  }

  // ─── Parse ──────────────────────────────────────────────────────────────────

  function parsePet(statCell, headerTd) {
    const text = statCell.textContent;
    const img  = statCell.querySelector('img');
    const hdr  = headerTd?.textContent || '';

    const lvl = parseInt(text.match(/Lvl\s*:\s*(\d+)/)?.[1]) || 0;
    const str = parseInt(text.match(/Str\s*:\s*(\d+)/)?.[1]) || 0;
    const def = parseInt(text.match(/Def\s*:\s*(\d+)/)?.[1]) || 0;
    const mov = parseInt(text.match(/Mov\s*:\s*(\d+)/)?.[1]) || 0;
    const hpM = text.match(/Hp\s*:\s*(\d+)\s*\/\s*(\d+)/);
    const hpCur = hpM ? parseInt(hpM[1]) : 0;
    const hpMax = hpM ? parseInt(hpM[2]) : 0;

    const study = hdr.match(/currently studying (\w+)/i);
    const nameMatch = hdr.match(/^(\S+)/);

    return { lvl, str, def, mov, hpCur, hpMax, imgSrc: img?.src,
             name: nameMatch ? nameMatch[1] : null,
             studying: study ? study[1].toLowerCase() : null };
  }

  // ─── Bar helpers ────────────────────────────────────────────────────────────

  const BAR_H  = 10;
  const BAR_R  = BAR_H / 2;

  // Token-driven surfaces. Fills/tracks/stripes are painted via classes below
  // so they re-theme with the rest of the suite. The two-tone striped fills use
  // color-mix against the base token so a single token drives both bands.
  //
  // Tokens resolve at :root, but the cards render straight into the Neopets
  // page; the stack root carries `.nph-ui-themed` (token scope + the
  // text-align:left reset for the Neopets `body{text-align:center}` bleed).
  // Fallback hexes are kept inline for the rare case the lib loads token-less.
  // Animated stripe keyframes are injected into <head> (Neopets strips many
  // declarations from inline <style>, but keyframes survive in head styles).
  NPH.ui.injectCSS('training-status-bars', `
    @keyframes nph-bar-march {
      from { background-position: 0 0; }
      to   { background-position: 11.31px 0; }
    }

    /* ── Card surfaces ── */
    .nph-train-card {
      border: 1px solid var(--nph-ui-card-border, #ddd);
      border-radius: var(--nph-ui-radius, 10px);
      background: var(--nph-ui-card-bg, #fff);
      box-shadow: 0 1px 4px var(--nph-ui-shadow, rgba(0,0,0,.08));
      overflow: hidden;
    }
    .nph-train-card.is-ready { border-color: var(--nph-ui-color-success, #3a3); }
    .nph-train-header {
      display: flex; align-items: center; gap: 8px;
      padding: 8px 14px;
      background: var(--nph-ui-bg-hover, #f8f8f8);
      border-bottom: 1px solid var(--nph-ui-separator, #eee);
      font: 13px/1 var(--nph-ui-font-body-bold);
      color: var(--nph-ui-text, #333);
    }
    /* Pet name reads as the card title — Neopets-native Cafeteria display face. */
    .nph-train-name {
      font-family: var(--nph-ui-font-display);
      font-size: var(--nph-ui-fs-3xl, 16px);
      font-weight: 500;
      line-height: 1.1;
      letter-spacing: 0.3px;
      color: var(--nph-ui-text-hover, #111);
    }
    .nph-train-footer {
      display: flex; gap: 16px;
      padding: 8px 14px;
      background: var(--nph-ui-bg-hover, #f8f8f8);
      border-top: 1px solid var(--nph-ui-separator, #eee);
    }
    .nph-train-timer { font: 11px/1 var(--nph-ui-font-body); color: var(--nph-ui-text-muted, #666); }
    .nph-train-pin {
      cursor: pointer; font-size: 14px; line-height: 13px; vertical-align: middle;
      color: var(--nph-ui-text-dim, #ccc);
    }
    .nph-train-pin.is-pinned { color: var(--nph-ui-window-header-bg, #f0c040); }
    .nph-train-item-img {
      border: 1px solid var(--nph-ui-card-border, #ddd);
      border-radius: var(--nph-ui-radius-md, 6px);
      background: var(--nph-ui-card-bg, #fff);
    }

    /* ── Badges + stat labels ── */
    /* No 'bold' keyword: --nph-ui-font-body-bold IS MuseoSansRounded700, whose
       @font-face is registered at weight normal. Asking for bold on top would
       synthesize faux-bold over the already-bold face, so we let the 700 family
       carry the weight (same convention as the palette's .nph-ui-text-bold). */
    .nph-train-badge, .nph-train-label {
      font: 10px/18px var(--nph-ui-font-body-bold);
      border-radius: 9px;
    }
    .nph-train-badge { padding: 0 8px; color: #fff; }
    .nph-train-badge.is-success { background: var(--nph-ui-color-success, #3a3); }
    .nph-train-badge.is-info    { background: var(--nph-ui-color-info, #42a5f5); }
    .nph-train-badge.is-warning { background: var(--nph-ui-color-warning, #c90); }
    .nph-train-badge.is-error   { background: var(--nph-ui-color-error, #c53030); }
    .nph-train-badge.is-muted   { background: var(--nph-ui-text-muted, #bbb); }

    /* Stat label badge — sits left of each bar; link variant = startable course,
       active = currently studying, muted (default) = unavailable. */
    .nph-train-label {
      display: inline-block; width: 32px; text-align: center;
      text-decoration: none; color: #fff;
      background: var(--nph-ui-text-muted, #bbb);
    }
    .nph-train-label.is-active { background: var(--nph-ui-color-success, #3a3); }
    /* color:#fff here (two classes) outranks Neopets' global a:link rule, which
       otherwise tints the startable-course link text with the page link color. */
    .nph-train-label.is-link {
      background: var(--nph-ui-color-info, #42a5f5); cursor: pointer; color: #fff;
    }
    .nph-train-label.is-link:hover {
      background: color-mix(in srgb, var(--nph-ui-color-info, #1e88e5) 80%, #000);
    }

    /* Action buttons (Complete / Pay / Cancel / Withdraw) now use the shared
       .nph-ui-btn palette atoms — no bespoke button CSS here anymore. */

    /* ── Progress bars ── */
    .nph-train-bar-row { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
    .nph-train-bar {
      position: relative; flex: 1; height: ${BAR_H}px;
      border-radius: ${BAR_R}px; overflow: hidden;
      background: var(--nph-ui-border, #e0e0e0);
    }
    /* Capped bars show a striped "over-cap" zone past the cap marker */
    .nph-train-bar.is-capped {
      background: repeating-linear-gradient(-45deg,
        var(--nph-ui-separator, #ccc), var(--nph-ui-separator, #ccc) 3px,
        var(--nph-ui-border, #bbb) 3px, var(--nph-ui-border, #bbb) 6px);
    }
    .nph-train-capzone {
      position: absolute; left: 0; top: 0; bottom: 0;
      background: var(--nph-ui-border, #e0e0e0); border-radius: ${BAR_R}px;
    }
    .nph-train-tier { position: absolute; top: 0; bottom: 0; width: 2px; background: rgba(0,0,0,0.15); }
    .nph-train-fill {
      position: absolute; left: 0; top: 0; bottom: 0;
      border-radius: ${BAR_R}px;
      background: var(--nph-ui-color-success, #66bb6a);
    }
    .nph-train-fill.is-over { background: var(--nph-ui-color-error, #e74c3c); }
    .nph-train-fill.is-active {
      background: repeating-linear-gradient(-45deg,
        var(--nph-ui-color-success, #66bb6a), var(--nph-ui-color-success, #66bb6a) 4px,
        color-mix(in srgb, var(--nph-ui-color-success, #57a85d) 82%, #000) 4px,
        color-mix(in srgb, var(--nph-ui-color-success, #57a85d) 82%, #000) 8px);
      background-size: 11.31px 100%;
      animation: nph-bar-march 0.6s linear infinite;
    }
    .nph-train-val {
      min-width: 24px; font: 11px/1 var(--nph-ui-font-body-bold);
      text-align: left; color: var(--nph-ui-text, #444);
    }
    /* Over-cap value text uses the danger token (matches the over-cap bar fill). */
    .nph-train-val.is-over { color: var(--nph-ui-color-error, #e74c3c); }
  `);

  function barRow(label, opts) {
    // fillColor/overColor are now token-driven via CSS classes; callers may
    // still pass them but they're intentionally ignored here.
    const { value, max, capAt, active, highlight, tiers, suffix, courseUrl } = opts;

    const row = document.createElement('div');
    row.className = 'nph-train-bar-row';

    // Label badge — link variant when a course can be started, active when the
    // pet is currently studying this stat, muted otherwise.
    const lbl = document.createElement(courseUrl ? 'a' : 'span');
    lbl.className = 'nph-train-label';
    if (courseUrl) {
      lbl.href = courseUrl;
      const fullNames = { Lvl: 'Level', Str: 'Strength', Def: 'Defence', Mov: 'Agility', HP: 'Endurance' };
      lbl.title = 'Start ' + (fullNames[label] || label) + ' course';
      lbl.classList.add('is-link');
    } else if (highlight) {
      lbl.classList.add('is-active');
    }
    lbl.textContent = label;
    row.appendChild(lbl);

    // Bar container
    const bar = document.createElement('div');
    const hasCap = capAt !== undefined;
    const over = hasCap && value >= capAt;
    const valPct = Math.min(value / max * 100, 100);
    bar.className = 'nph-train-bar' + (hasCap ? ' is-capped' : '');

    // Cap zone
    if (hasCap) {
      const capPct = Math.min(capAt / max * 100, 100);
      const capZone = document.createElement('div');
      capZone.className = 'nph-train-capzone';
      capZone.style.width = capPct + '%';
      bar.appendChild(capZone);
    }

    // Tier lines — behind fill
    if (tiers) {
      for (const t of tiers) {
        const pct = t / max * 100;
        if (pct >= 100) continue;
        const line = document.createElement('div');
        line.className = 'nph-train-tier';
        line.style.left = pct + '%';
        bar.appendChild(line);
      }
    }

    // Fill — nested pill (animated stripes when actively training)
    const fill = document.createElement('div');
    fill.className = 'nph-train-fill'
      + (active ? ' is-active' : (over ? ' is-over' : ''));
    fill.style.width = valPct + '%';
    bar.appendChild(fill);

    row.appendChild(bar);

    // Value text — error-colored bold when over cap
    const val = document.createElement('span');
    val.className = 'nph-train-val' + (over ? ' is-over' : '');
    val.textContent = value + (suffix || '');
    row.appendChild(val);

    return row;
  }

  // ─── Render pet card ────────────────────────────────────────────────────────

  function parseSecondsRemaining(courseCell, studying) {
    if (!studying || !courseCell) return null;
    // Strip the struck-through original time (shown when a fortune cookie reduces the duration)
    // and any inline <style> blocks, so the regex hits the actual remaining time.
    const clone = courseCell.cloneNode(true);
    clone.querySelectorAll('.strikethrough, style').forEach(el => el.remove());
    const text = clone.textContent?.trim();
    if (!text) return null;
    const m = text.match(/Time till course finishes\s*:[\s\S]*?(?:(\d+)\s*hrs?,?)?\s*(?:(\d+)\s*minutes?,?)?\s*(?:(\d+)\s*seconds?)/);
    if (!m) return null;
    return (parseInt(m[1]) || 0) * 3600 + (parseInt(m[2]) || 0) * 60 + (parseInt(m[3]) || 0);
  }

  function formatCountdown(totalSec) {
    if (totalSec <= 0) return 'Complete!';
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const parts = [];
    if (h) parts.push(h + 'h');
    if (m) parts.push(m + 'm');
    parts.push(String(s).padStart(2, '0') + 's');
    return parts.join(' ');
  }

  // ─── Complete-course handler ────────────────────────────────────────────────
  // Submit the form into a floating-window iframe, then refresh the pet card
  // from the status page so the user can start a new course without a refresh.

  function wireCompleteForm(form, pet, card) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const frameName = 'nph-train-complete-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
      const win = NPH.ui.window({
        resizable: true,
        persistPosition: true,
        minimizable: true,
        closable: true,
        id: 'nph-training-complete',
        title: 'Course Complete — ' + (pet.name || ''),
        width: 600,
        height: 500,
      });
      win.bodyEl.innerHTML = '';
      win.bodyEl.classList.remove('nph-float-html');
      const iframe = document.createElement('iframe');
      iframe.name = frameName;
      iframe.style.cssText = 'width:100%; height:100%; border:0;';
      win.bodyEl.appendChild(iframe);

      form.target = frameName;
      form.submit();

      iframe.addEventListener('load', () => refreshPetCard(pet, card), { once: true });
    });
  }

  async function refreshPetCard(pet, oldCard) {
    try {
      const resp = await fetch(window.location.href, { credentials: 'same-origin' });
      const html = await resp.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const newTable = doc.querySelector('table[width="500"]');
      if (!newTable) return;

      const trs = newTable.querySelectorAll('tr');
      for (let i = 0; i < trs.length; i++) {
        const headerTd = trs[i].querySelector('td[bgcolor="#efefef"]');
        if (!headerTd) continue;
        const dataRow = trs[i + 1];
        if (!dataRow) { i++; continue; }
        const cells = dataRow.querySelectorAll('td');
        if (cells.length < 1) { i++; continue; }

        const updated = parsePet(cells[0], headerTd);
        if (updated.name === pet.name) {
          Object.assign(pet, updated);
          const entry = petData.find((p) => p.pet === pet);
          if (entry) entry.courseCell = cells[1];
          const newCard = renderPet(pet, cells[1]);
          cards.set(pet.name, newCard);
          oldCard.replaceWith(newCard);
          return;
        }
        i++;
      }
    } catch (err) {
      console.warn('[NPH] Training status refresh failed:', err);
    }
  }

  function renderPet(pet, courseCell) {
    const card = document.createElement('div');
    card.className = 'nph-train-card';

    // Header
    const header = document.createElement('div');
    header.className = 'nph-train-header';

    const petName = document.createElement('span');
    petName.className = 'nph-train-name';
    petName.textContent = pet.name || 'Unknown';
    header.appendChild(petName);

    // Pin star
    const pinned = isPinned(pet.name);
    const star = document.createElement('span');
    star.setAttribute('data-nph-pin', '');
    star.className = 'nph-train-pin' + (pinned ? ' is-pinned' : '');
    star.textContent = pinned ? '\u2605' : '\u2606';
    star.title = pinned ? 'Unpin pet' : 'Pin to top';
    star.addEventListener('click', () => {
      togglePin(pet.name);
      reorder();
    });
    header.appendChild(star);

    // Spacer pushes badges right
    const spacer = document.createElement('span');
    spacer.style.cssText = 'flex:1;';
    header.appendChild(spacer);

    // Detect course state
    const completeForm = courseCell?.querySelector('input[name="type"][value="complete"]')?.closest('form');
    const payForm = courseCell?.querySelector('input[name="type"][value="pay"]')?.closest('form');
    const cancelForm = courseCell?.querySelector('input[name="type"][value="cancel"]')?.closest('form');
    const courseComplete = !!completeForm;
    const awaitingPayment = !!payForm;
    const secs = parseSecondsRemaining(courseCell, pet.studying);

    // Live countdown (if actively training)
    if (secs !== null) {
      const timer = document.createElement('span');
      timer.className = 'nph-train-timer';
      let remaining = secs;
      timer.innerHTML = '&#9719; ' + formatCountdown(remaining);
      const iv = setInterval(() => {
        remaining--;
        if (remaining <= 0) {
          clearInterval(iv);
          // Ready border + stop bar march animation
          card.classList.add('is-ready');
          const activeFill = card.querySelector('.nph-train-fill.is-active');
          if (activeFill) { activeFill.classList.remove('is-active'); }
          // Replace timer + badge with a complete button
          timer.remove();
          badge.remove();
          const form = document.createElement('form');
          form.action = processFile;
          form.method = 'post';
          form.style.cssText = 'margin:0; padding:0;';
          form.innerHTML = '<input type="hidden" name="type" value="complete">'
            + '<input type="hidden" name="pet_name" value="' + (pet.name || '') + '">';
          const btn = document.createElement('input');
          btn.type = 'submit';
          btn.value = 'Complete Course!';
          btn.className = 'nph-ui-btn nph-ui-btn-success';
          form.appendChild(btn);
          header.appendChild(form);
          wireCompleteForm(form, pet, card);
        } else {
          timer.innerHTML = '&#9719; ' + formatCountdown(remaining);
        }
      }, 1000);
      header.appendChild(timer);
    }

    // Status badge
    const badge = document.createElement('span');
    badge.className = 'nph-train-badge';
    if (courseComplete) {
      card.classList.add('is-ready');
      completeForm.style.cssText = 'margin:0; padding:0;';
      const completeBtn = completeForm.querySelector('input[type="submit"]');
      completeBtn.value = 'Complete Course!';
      completeBtn.className = 'nph-ui-btn nph-ui-btn-success';
      header.appendChild(completeForm);
      wireCompleteForm(completeForm, pet, card);
    } else {
      if (awaitingPayment) {
        badge.textContent = 'Awaiting Payment';
        badge.classList.add('is-warning');

        // Compact Cancel button to the left of the Awaiting Payment
        // badge — same form Neopets generates, just restyled to match
        // the badge size and inserted into the header instead of the
        // payment footer.
        if (cancelForm) {
          const cancelBtn = cancelForm.querySelector('input[type="submit"]');
          cancelForm.style.cssText = 'margin:0; padding:0; display:inline;';
          cancelBtn.className = 'nph-ui-btn';
          header.appendChild(cancelForm);
        }
      } else if (pet.studying) {
        const name = pet.studying.charAt(0).toUpperCase() + pet.studying.slice(1);
        badge.textContent = 'Training ' + name;
        badge.classList.add('is-info');
      } else if (pet.lvl > school.levelMax) {
        badge.textContent = 'Over Limit';
        badge.classList.add('is-error');
      } else {
        badge.textContent = 'Idle';
        badge.classList.add('is-muted');
      }
      header.appendChild(badge);
    }
    card.appendChild(header);

    // Body
    const container = document.createElement('div');
    container.style.cssText = 'display:flex; gap:16px; padding:12px 14px; align-items:center;';

    if (pet.imgSrc) {
      const img = document.createElement('img');
      img.src = pet.imgSrc;
      img.width = 150; img.height = 150;
      img.style.cssText = 'border:0; flex-shrink:0; border-radius:var(--nph-ui-radius,10px);';
      container.appendChild(img);
    }

    const bars = document.createElement('div');
    bars.style.cssText = 'flex:1; min-width:0;';

    const statCap = school.statCap * pet.lvl;
    const hpCap   = school.hpCap * pet.lvl;

    // Course URL helper
    const canStart = !pet.studying && pet.name && pet.lvl <= school.levelMax;
    function courseUrl(courseType) {
      if (!canStart) return undefined;
      return processFile + '?type=start&course_type=' + courseType + '&pet_name=' + encodeURIComponent(pet.name);
    }

    // Level bar
    bars.appendChild(barRow('Lvl', {
      value: pet.lvl,
      max: school.levelMax,
      highlight: pet.studying === 'level',
      active: pet.studying === 'level',
      tiers: school.tiers,
      courseUrl: courseUrl('Level'),
    }));

    // Stat bars
    const statDefs = [
      { val: pet.str, label: 'Str', key: 'strength', course: 'Strength', cap: statCap },
      { val: pet.def, label: 'Def', key: 'defence',  course: 'Defence',  cap: statCap },
      { val: pet.mov, label: 'Mov', key: 'movement', course: 'Agility',  cap: statCap },
      { val: pet.hpMax, label: 'HP',  key: 'endurance', course: 'Endurance', cap: hpCap },
    ];

    for (const s of statDefs) {
      bars.appendChild(barRow(s.label, {
        value: s.val,
        max: STAT_BAR_MAX,
        capAt: s.cap,
        highlight: pet.studying === s.key,
        active: pet.studying === s.key,
        courseUrl: courseUrl(s.course),
      }));
    }

    container.appendChild(bars);
    card.appendChild(container);

    // Payment footer (enrolled but not yet paid)
    if (awaitingPayment) {
      const footer = document.createElement('div');
      footer.className = 'nph-train-footer';

      // Left column — buttons (under pet image)
      const btnCol = document.createElement('div');
      btnCol.className = 'nph-train-btncol';
      btnCol.style.cssText = 'width:150px; flex-shrink:0; display:flex; gap:6px; justify-content:center; align-items:center;';

      const payBtn = payForm.querySelector('input[type="submit"]');
      payBtn.className = 'nph-ui-btn nph-ui-btn-success';
      btnCol.appendChild(payForm);

      // Right column — item images overlapping upward into the bars area
      // Items can be in a table (academy) or loose in the td (island/ninja)
      const itemImgs = courseCell.querySelectorAll('img[src*="images.neopets.com/items/"]');

      // Collect item names (coalesce duplicates → qty 2). Same name-
      // extraction logic as the image renderer below.
      const itemEntries = [];
      const itemIndex = new Map(); // lowercased name → entry
      for (const src of itemImgs) {
        const name = (src.alt
          || src.closest('td')?.nextElementSibling?.querySelector('b')?.textContent?.trim()
          || src.previousElementSibling?.textContent?.trim()
          || '').trim();
        if (!name) continue;
        const lc = name.toLowerCase();
        if (itemIndex.has(lc)) {
          itemIndex.get(lc).qty += 1;
        } else {
          const entry = { name, qty: 1 };
          itemIndex.set(lc, entry);
          itemEntries.push(entry);
        }
      }

      // Publish the parsed payment requirements as neutral page facts on
      // the footer. This module does NO SDB automation itself — it just
      // surfaces "this pet owes these items for this course." An optional
      // add-on (the SDB power patch) reads these attributes to offer a
      // one-click "Withdraw All". With no add-on installed, nothing reads
      // them and the footer is purely informational.
      if (itemEntries.length > 0) {
        const courseName = pet.studying
          ? pet.studying.charAt(0).toUpperCase() + pet.studying.slice(1)
          : 'course';
        footer.dataset.nphPet = pet.name || '';
        footer.dataset.nphCourse = courseName;
        try { footer.dataset.nphItems = JSON.stringify(itemEntries); } catch (_) { /* ignore */ }
      }

      footer.appendChild(btnCol);

      if (itemImgs.length > 0) {
        const itemCol = document.createElement('div');
        itemCol.style.cssText = 'flex:1; display:flex; gap:6px; flex-wrap:wrap; margin-top:-35px;';
        for (const src of itemImgs) {
          const img = document.createElement('img');
          img.src = src.src;
          img.width = 55; img.height = 55;
          // Try adjacent <b> (academy table layout), or preceding <b> sibling (island loose layout)
          img.title = src.alt
            || src.closest('td')?.nextElementSibling?.querySelector('b')?.textContent?.trim()
            || src.previousElementSibling?.textContent?.trim()
            || '';
          img.className = 'nph-train-item-img';
          itemCol.appendChild(img);
        }
        footer.appendChild(itemCol);
      }

      card.appendChild(footer);
    }

    return card;
  }

  // ─── Apply to page ──────────────────────────────────────────────────────────

  const table = document.querySelector('table[width="500"]');
  if (!table) return;

  const stack = document.createElement('div');
  // `.nph-ui-themed` brings the token scope into reach AND applies the
  // text-align:left reset that defeats Neopets' global body{text-align:center}.
  // It also sets the shared `--nph-ui-font-body` family on the surface, which
  // the injected card CSS consumes — no bespoke font token needed.
  stack.className = 'nph-ui-themed';
  stack.style.cssText = 'display:flex; flex-direction:column; gap:12px; max-width:700px; margin:0 auto;';

  const petData = [];
  const trs = table.querySelectorAll('tr');
  for (let i = 0; i < trs.length; i++) {
    const headerTd = trs[i].querySelector('td[bgcolor="#efefef"]');
    if (!headerTd) continue;

    const dataRow = trs[i + 1];
    if (!dataRow) continue;

    const cells = dataRow.querySelectorAll('td');
    if (cells.length < 1) continue;

    petData.push({ pet: parsePet(cells[0], headerTd), courseCell: cells[1] });
    i++;
  }

  // Rendered cards keyed by pet name for reordering
  const cards = new Map();
  for (const { pet, courseCell } of petData) {
    cards.set(pet.name, renderPet(pet, courseCell));
  }

  function reorder() {
    const pins = getPinned();
    const sorted = [...petData].sort((a, b) => {
      const ap = pins.includes(a.pet.name) ? 1 : 0;
      const bp = pins.includes(b.pet.name) ? 1 : 0;
      if (ap !== bp) return bp - ap;
      return b.pet.lvl - a.pet.lvl;
    });
    for (const { pet } of sorted) {
      const card = cards.get(pet.name);
      // Update star state
      const star = card.querySelector('[data-nph-pin]');
      const pinned = pins.includes(pet.name);
      if (star) {
        star.textContent = pinned ? '\u2605' : '\u2606';
        star.classList.toggle('is-pinned', pinned);
        star.title = pinned ? 'Unpin pet' : 'Pin to top';
      }
      stack.appendChild(card); // moves existing node to new position
    }
  }

  reorder();
  table.replaceWith(stack);
})();
