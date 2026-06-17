// ==UserScript==
// @name         Neopets Helper — Pet Birthday on Quick Ref
// @namespace    neopets-helper
// @version      1.1.0
// @description  Calculates and displays each pet's birthday from their age on the Quick Reference page, caches exact birthdays from pet lookup pages
// @author       heir_of_coltzan
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/quickref.phtml*
// @match        https://neopets.com/quickref.phtml*
// @match        https://www.neopets.com/petlookup.phtml*
// @match        https://neopets.com/petlookup.phtml*
// @run-at       document-idle
// ==/UserScript==

// How it works:
// - On the quick reference page, registers your pets in localStorage and displays
//   their birthdays. If a cached exact date exists, it's used directly. Otherwise,
//   estimates it by subtracting the age from today's date in NST, prefixed with "~"
//   to indicate it's approximate (day-precision ages can be off by up to 1 day).
//   Ages in hours are precise enough to cache without visiting the lookup page.
// - On pet lookup pages, scrapes the exact birthday (e.g. "15th January (Y28)")
//   and caches it — but only for pets already registered via quickref (i.e. your
//   own pets). Other pets' lookups are ignored.

(function () {
  'use strict';

  // Optional: registers with NPH suite for toggle/management. No dependency — runs standalone.
  const NPH = window.NPH;
  if (NPH) {
    NPH.registerModule({
      id: 'pet-birthday',
      name: 'Pet Birthday on Quick Ref',
      description: 'Calculates and displays each pet\'s birthday from their age on the Quick Reference page',
      version: '1.1.0',
    author: 'jordanella',
      category: 'enhancements',
      tags: ['enhancements', 'pets'],
      defaultEnabled: true,
      keys: ['nph:pet-birthday-cache'],
      data: [
        { key: 'nph:pet-birthday-cache', label: 'Pet Birthday Cache', type: 'cache',
          description: 'Cached exact/estimated pet birthdays, keyed by pet name (lowercased)' },
      ],
      requires: { lib: '>=1.0.0' },
    });
    if (!NPH.isModuleEnabled('pet-birthday')) return;
  }

  const STORAGE_KEY = 'nph:pet-birthday-cache';

  function getCache() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    } catch { return {}; }
  }

  function setCache(cache) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  }

  function daySuffix(day) {
    if (day % 10 === 1 && day !== 11) return 'st';
    if (day % 10 === 2 && day !== 12) return 'nd';
    if (day % 10 === 3 && day !== 13) return 'rd';
    return 'th';
  }

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  // --- Pet Lookup Page: scrape exact birthday and cache it ---
  if (location.pathname === '/petlookup.phtml') {
    const params = new URLSearchParams(location.search);
    const petName = params.get('pet');
    if (!petName) return;

    const cache = getCache();
    const key = petName.toLowerCase();

    // Only cache if this pet was registered from quickref (key exists) and not already cached
    if (!(key in cache) || cache[key]) return;

    // Birthday format on lookup: "15th January (Y28)"
    const pageText = document.querySelector('td.content')?.textContent || '';
    const bdayMatch = pageText.match(/Birthday:\s*(\d+)\w+\s+(\w+)\s+\(Y(\d+)\)/);
    if (!bdayMatch) return;

    const day = parseInt(bdayMatch[1], 10);
    const monthStr = bdayMatch[2];
    const neopianYear = parseInt(bdayMatch[3], 10);
    const realYear = neopianYear + 1998;

    const monthIndex = monthNames.findIndex(m => m.toLowerCase() === monthStr.toLowerCase());
    if (monthIndex === -1) return;

    const dateStr = `${monthNames[monthIndex]} ${day}${daySuffix(day)}, ${realYear}`;
    cache[key] = dateStr;
    setCache(cache);
    return;
  }

  // --- Quick Reference Page: show birthdays ---
  const cache = getCache();
  const petTables = document.querySelectorAll('table.pet_stats');

  // Register all pets with empty keys so lookup pages know which pets are ours
  for (const table of petTables) {
    const contentModule = table.closest('.contentModule');
    const nameLink = contentModule?.querySelector('.contentModuleHeader a, .contentModuleHeaderAlt a');
    const name = nameLink?.textContent?.trim();
    if (name && !(name.toLowerCase() in cache)) {
      cache[name.toLowerCase()] = '';
    }
  }
  setCache(cache);

  for (const table of petTables) {
    const contentModule = table.closest('.contentModule');
    const nameLink = contentModule?.querySelector('.contentModuleHeader a, .contentModuleHeaderAlt a');
    const petName = nameLink?.textContent?.trim();

    const rows = table.querySelectorAll('tr');
    let ageRow = null;

    for (const row of rows) {
      const th = row.querySelector('th.sf');
      if (th && th.textContent.trim() === 'Age:') {
        ageRow = row;
        break;
      }
    }

    if (!ageRow) continue;

    const ageTd = ageRow.querySelector('td.sf');
    if (!ageTd) continue;

    // Check cache first
    const cached = petName && cache[petName.toLowerCase()];
    let dateStr;
    let approximate = false;

    if (cached) {
      dateStr = cached;
    } else {
      // Fall back to approximation from age
      const ageText = ageTd.textContent.trim();
      const match = ageText.match(/([\d,]+)\s+(days?|hours?)/);
      if (!match) continue;

      const value = parseInt(match[1].replace(/,/g, ''), 10);
      const unit = match[2];

      const now = new Date();
      const nstNow = new Date(now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));

      let birthday;
      if (unit.startsWith('hour')) {
        birthday = new Date(nstNow.getTime() - value * 60 * 60 * 1000);
      } else {
        birthday = new Date(nstNow.getTime() - value * 24 * 60 * 60 * 1000);
        approximate = true;
      }

      const day = birthday.getDate();
      dateStr = `${monthNames[birthday.getMonth()]} ${day}${daySuffix(day)}, ${birthday.getFullYear()}`;

      // Cache exact birthdays calculated from hours
      if (!approximate && petName) {
        cache[petName.toLowerCase()] = dateStr;
        setCache(cache);
      }
    }

    const newRow = document.createElement('tr');
    const newTh = document.createElement('th');
    newTh.className = 'sf';
    newTh.textContent = 'Birthday:';
    const newTd = document.createElement('td');
    newTd.className = 'sf';
    newTd.innerHTML = `<b>${approximate ? '~' : ''}${dateStr}</b>`;

    newRow.appendChild(newTh);
    newRow.appendChild(newTd);
    ageRow.after(newRow);
  }
})();
