// ==UserScript==
// @name         Neopets Helper — Mysterious Negg Cave Solver
// @namespace    neopets-helper
// @version      1.0.0
// @description  Automatically solves the Mysterious Negg Cave 3x3 puzzle
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/shenkuu/neggcave/*
// @match        https://neopets.com/shenkuu/neggcave/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const NPH = window.NPH;
  if (!NPH) { console.warn('[NPH] Shared library not loaded'); return; }

  NPH.registerModule({
    id: 'negg-cave',
    name: 'Mysterious Negg Cave Solver',
    description: 'Automatically solves the Mysterious Negg Cave 3x3 puzzle',
    version: '1.0.0',
    author: 'jordanella',
    category: 'helper',
    tags: ['helper', 'game', 'solver'],
    defaultEnabled: true,
    keys: [],
    requires: { lib: '>=1.0.0' },
  });

  if (!NPH.isModuleEnabled('negg-cave')) return;

  const clueContainer = document.getElementById('mnc_parch_clues');
  if (!clueContainer) return;

  // ─── Parse Clues ───────────────────────────────────────────────────────────

  function parseClues() {
    const tables = clueContainer.querySelectorAll('.mnc_clue_table');
    const clues = [];

    for (const table of tables) {
      const rows = table.querySelectorAll('tr');
      const grid = [];
      for (const row of rows) {
        const cells = row.querySelectorAll('td');
        const rowData = [];
        for (const cell of cells) {
          const div = cell.querySelector('.mnc_negg_clue_cell');
          if (!div) { rowData.push(null); continue; }
          const match = div.className.match(/mnc_negg_clue_s([0-2X])c([0-2X])/);
          if (!match) { rowData.push(null); continue; }
          const s = match[1] === 'X' ? -1 : parseInt(match[1]);
          const c = match[2] === 'X' ? -1 : parseInt(match[2]);
          rowData.push({ s, c });
        }
        grid.push(rowData);
      }
      clues.push(grid);
    }
    return clues;
  }

  // ─── Solver ────────────────────────────────────────────────────────────────

  // Grid is 3x3, each cell is { s: 0-2, c: 0-2 } or null (unfilled)
  // A clue cell with s=-1 means any shape, c=-1 means any color

  function cellMatches(gridCell, clueCell) {
    if (!clueCell || (clueCell.s === -1 && clueCell.c === -1)) return true;
    if (!gridCell) return true; // empty cell can accept any clue
    if (clueCell.s !== -1 && gridCell.s !== clueCell.s) return false;
    if (clueCell.c !== -1 && gridCell.c !== clueCell.c) return false;
    return true;
  }

  function cellConsistent(existing, clueCell) {
    // Check if placing clueCell info is consistent with existing cell
    if (!clueCell || (clueCell.s === -1 && clueCell.c === -1)) return true;
    if (!existing) return true;
    if (clueCell.s !== -1 && existing.s !== null && existing.s !== clueCell.s) return false;
    if (clueCell.c !== -1 && existing.c !== null && existing.c !== clueCell.c) return false;
    return true;
  }

  function mergeCell(existing, clueCell) {
    if (!clueCell || (clueCell.s === -1 && clueCell.c === -1)) return existing;
    const result = existing ? { s: existing.s, c: existing.c } : { s: null, c: null };
    if (clueCell.s !== -1) result.s = clueCell.s;
    if (clueCell.c !== -1) result.c = clueCell.c;
    return result;
  }

  function cloneGrid(grid) {
    return grid.map(row => row.map(cell => cell ? { s: cell.s, c: cell.c } : null));
  }

  function tryPlaceClue(grid, clue, startRow, startCol) {
    const newGrid = cloneGrid(grid);
    for (let r = 0; r < clue.length; r++) {
      for (let c = 0; c < clue[r].length; c++) {
        const gr = startRow + r;
        const gc = startCol + c;
        if (gr >= 3 || gc >= 3) return null;
        const clueCell = clue[r][c];
        if (!cellConsistent(newGrid[gr][gc], clueCell)) return null;
        newGrid[gr][gc] = mergeCell(newGrid[gr][gc], clueCell);
      }
    }
    return newGrid;
  }

  function getPlacementOffsets(clue) {
    const clueRows = clue.length;
    const clueCols = Math.max(...clue.map(r => r.length));
    const offsets = [];
    for (let r = 0; r <= 3 - clueRows; r++) {
      for (let c = 0; c <= 3 - clueCols; c++) {
        offsets.push([r, c]);
      }
    }
    return offsets;
  }

  function isGridValid(grid) {
    // Check no duplicate complete cells
    const seen = new Set();
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const cell = grid[r][c];
        if (cell && cell.s !== null && cell.c !== null) {
          const key = `${cell.s},${cell.c}`;
          if (seen.has(key)) return false;
          seen.add(key);
        }
      }
    }
    return true;
  }

  function gridSignature(grid) {
    let sig = '';
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) sig += grid[r][c].s + '' + grid[r][c].c + ',';
    }
    return sig;
  }

  // Enumerate EVERY valid completion of a (partially constrained) grid into `out`.
  // Each of the 9 shape-color combos is used exactly once.
  function collectCompletions(grid, out) {
    const used = new Set();
    const empties = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const cell = grid[r][c];
        if (cell && cell.s !== null && cell.c !== null) {
          used.add(`${cell.s},${cell.c}`);
        } else {
          empties.push([r, c]);
        }
      }
    }
    if (empties.length === 0) { out.push(cloneGrid(grid)); return; }

    const unused = [];
    for (let s = 0; s < 3; s++) {
      for (let c = 0; c < 3; c++) {
        if (!used.has(`${s},${c}`)) unused.push({ s, c });
      }
    }

    (function fill(idx, pool) {
      if (idx === empties.length) { out.push(cloneGrid(grid)); return; }
      const [r, c] = empties[idx];
      const cell = grid[r][c];
      for (let i = 0; i < pool.length; i++) {
        const combo = pool[i];
        if (cell) {
          if (cell.s !== null && cell.s !== combo.s) continue;
          if (cell.c !== null && cell.c !== combo.c) continue;
        }
        grid[r][c] = { s: combo.s, c: combo.c };
        fill(idx + 1, pool.filter((_, j) => j !== i));
      }
      grid[r][c] = cell;
    })(0, unused);
  }

  // Find ALL distinct complete grids consistent with the clues.
  // The clues frequently underdetermine the puzzle, so there can be several —
  // we surface them all and let the player pick the expected one.
  function findAllSolutions(clues) {
    // Sort clues largest first for better pruning
    const sorted = clues.slice().sort((a, b) => {
      const sizeA = a.length * Math.max(...a.map(r => r.length));
      const sizeB = b.length * Math.max(...b.map(r => r.length));
      return sizeB - sizeA;
    });

    const results = [];
    const seen = new Set();

    (function placeClues(grid, clueIdx) {
      if (clueIdx === sorted.length) {
        if (!isGridValid(grid)) return;
        const completions = [];
        collectCompletions(cloneGrid(grid), completions);
        for (const g of completions) {
          const sig = gridSignature(g);
          if (!seen.has(sig)) { seen.add(sig); results.push(g); }
        }
        return;
      }

      const clue = sorted[clueIdx];
      for (const [r, c] of getPlacementOffsets(clue)) {
        const newGrid = tryPlaceClue(grid, clue, r, c);
        if (newGrid && isGridValid(newGrid)) placeClues(newGrid, clueIdx + 1);
      }
    })([[null, null, null], [null, null, null], [null, null, null]], 0);

    return results;
  }

  // ─── Display Solution ───────────────────────────────────────────────────────

  function buildSolutionTable(solution) {
    const table = document.createElement('table');
    table.style.cssText = 'border-collapse:collapse;margin:0 auto;zoom:1.5;';
    for (let r = 0; r < 3; r++) {
      const tr = document.createElement('tr');
      for (let c = 0; c < 3; c++) {
        const cell = solution[r][c];
        const td = document.createElement('td');
        td.style.cssText = 'border:1px solid #000;padding:0;';
        const div = document.createElement('div');
        div.className = `mnc_negg_clue_cell mnc_negg_clue_s${cell.s}c${cell.c}`;
        td.appendChild(div);
        tr.appendChild(td);
      }
      table.appendChild(tr);
    }
    return table;
  }

  function displaySolutions(solutions) {
    // Preserve original clue elements
    const originalChildren = [...clueContainer.children];

    const cluesWrapper = document.createElement('div');
    cluesWrapper.style.display = 'none';
    for (const el of originalChildren) cluesWrapper.appendChild(el);

    const solutionWrapper = document.createElement('div');

    let idx = 0;

    // Alternative navigation (shown only when the clues allow more than one grid)
    const nav = document.createElement('div');
    nav.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:8px;margin-bottom:4px;font-size:11px;color:var(--nph-ui-text);';
    const prev = document.createElement('span');
    prev.textContent = '◀';
    prev.style.cssText = 'cursor:pointer;user-select:none;';
    const counter = document.createElement('span');
    const next = document.createElement('span');
    next.textContent = '▶';
    next.style.cssText = 'cursor:pointer;user-select:none;';
    nav.append(prev, counter, next);

    const tableHolder = document.createElement('div');

    function render() {
      const many = solutions.length > 1;
      nav.style.display = many ? 'flex' : 'none';
      counter.textContent = many ? `Option ${idx + 1} of ${solutions.length}` : '';
      tableHolder.replaceChildren(buildSolutionTable(solutions[idx]));
    }
    prev.addEventListener('click', () => { idx = (idx - 1 + solutions.length) % solutions.length; render(); });
    next.addEventListener('click', () => { idx = (idx + 1) % solutions.length; render(); });

    solutionWrapper.append(nav, tableHolder);
    render();

    // Toggle button
    let showingSolution = true;
    const toggleBtn = document.createElement('div');
    toggleBtn.textContent = 'Show Clues';
    toggleBtn.style.cssText = 'text-align:center;margin-bottom:6px;cursor:pointer;font-size:11px;color:var(--nph-ui-text);text-decoration:underline;';
    toggleBtn.addEventListener('click', () => {
      showingSolution = !showingSolution;
      solutionWrapper.style.display = showingSolution ? '' : 'none';
      cluesWrapper.style.display = showingSolution ? 'none' : '';
      toggleBtn.textContent = showingSolution ? 'Show Clues' : 'Show Solution';
    });

    clueContainer.replaceChildren(toggleBtn, solutionWrapper, cluesWrapper);
  }

  // ─── Run ───────────────────────────────────────────────────────────────────

  const clues = parseClues();
  const solutions = findAllSolutions(clues);

  if (solutions.length) {
    displaySolutions(solutions);
  } else {
    const panel = NPH.ui.window({      draggable: true,
      minimizable: true,
      closable: true,
      id: 'negg-cave-error',
      title: 'Negg Cave Solver',
      width: '220px',
      position: 'top-right',
      compact: true,
      body: '<div class="nph-ui-infobox"><span class="nph-ui-text-error">Could not solve puzzle.</span></div>',
    });
  }
})();
