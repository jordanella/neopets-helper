// ==UserScript==
// @name         Neopets Helper — Apple Bobbing Quick Links
// @namespace    neopets-helper
// @version      1.0.0
// @description  Adds SDB Imposter Apple search and Quick Stock buttons on the Apple Bobbing page
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/halloween/applebobbing.phtml*
// @match        https://neopets.com/halloween/applebobbing.phtml*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const NPH = window.NPH;
  if (!NPH) { console.warn('[NPH] Shared library not loaded'); return; }

  NPH.registerModule({
    id: 'apple-bobbing-links',
    name: 'Apple Bobbing Quick Links',
    description: 'Adds SDB Imposter Apple search and Quick Stock buttons on the Apple Bobbing page',
    version: '1.0.0',
    author: 'jordanella',
    category: 'helper',
    tags: ['helper', 'dailies'],
    defaultEnabled: true,
    keys: [],
    requires: { lib: '>=1.0.0' },
  });

  if (!NPH.isModuleEnabled('apple-bobbing-links')) return;

  const bobBg = document.querySelector('#bob_bg');
  if (!bobBg) return;

  const buttons = [
    {
      label: 'SDB: Imposter Apple',
      image: 'https://images.neopets.com/items/spf_imposter_apple.gif',
      title: 'SDB — Imposter Apple',
      onClick: () => NPH.showInSDB({ name: 'Imposter Apple', title: 'SDB — Imposter Apple' }),
    },
    {
      label: 'Quick Stock',
      image: 'https://images.neopets.com/themes/h5/birthday/images/quickstock-icon.png',
      title: 'Quick Stock',
      url: '/quickstock.phtml',
    },
  ];

  const container = document.createElement('div');
  container.style.cssText = 'margin-top: 12px; text-align: center; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 11px;';

  const wrapper = document.createElement('div');
  wrapper.style.cssText = 'display: flex; justify-content: center; gap: 12px; flex-wrap: wrap;';

  for (const btn of buttons) {
    const col = document.createElement('div');
    col.style.cssText = 'display: flex; flex-direction: column; align-items: center; gap: 4px;';

    const link = document.createElement('a');
    link.href = '#';
    link.title = btn.title;
    link.style.cssText = 'display: inline-block; width: 50px; height: 50px; border-radius: 6px; border: 2px solid var(--nph-ui-window-border); overflow: hidden; transition: border-color .15s; cursor: pointer;';
    link.addEventListener('mouseenter', () => link.style.borderColor = '#f0d060');
    link.addEventListener('mouseleave', () => link.style.borderColor = 'var(--nph-ui-window-border)');
    link.addEventListener('click', (e) => {
      e.preventDefault();
      if (btn.onClick) { btn.onClick(); return; }
      const win = NPH.ui.window({
        resizable: true,
        persistPosition: true,
        minimizable: true,
        closable: true,
        id: 'apple-bobbing-' + btn.url.replace(/\W/g, '-'),
        title: btn.title,
        width: 700,
        height: 500,
      });
      win.setURL(btn.url);
    });

    const img = document.createElement('img');
    img.src = btn.image;
    img.alt = btn.label;
    img.style.cssText = 'width: 100%; height: 100%; object-fit: cover;';
    link.appendChild(img);

    const label = document.createElement('span');
    label.textContent = btn.label;
    label.style.cssText = 'color: #ccc; white-space: nowrap;';

    col.appendChild(link);
    col.appendChild(label);
    wrapper.appendChild(col);
  }

  container.appendChild(wrapper);

  bobBg.parentNode.insertBefore(container, bobBg.nextSibling);
})();
