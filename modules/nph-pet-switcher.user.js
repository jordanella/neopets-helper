// ==UserScript==
// @name         Neopets Helper — Pet Switcher
// @namespace    neopets-helper
// @version      1.0.0
// @description  Shows pet avatars on daily activity pages to quickly switch the active pet
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/water/fishing.phtml
// @match        https://neopets.com/water/fishing.phtml
// @match        https://www.neopets.com/desert/shrine.phtml
// @match        https://neopets.com/desert/shrine.phtml
// @match        https://www.neopets.com/medieval/turmaculus.phtml
// @match        https://neopets.com/medieval/turmaculus.phtml
// @match        https://www.neopets.com/medieval/symolhole.phtml
// @match        https://neopets.com/medieval/symolhole.phtml
// @match        https://www.neopets.com/games/crossword/index.phtml
// @match        https://neopets.com/games/crossword/index.phtml
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const NPH = window.NPH;
  if (!NPH) { console.warn('[NPH] Shared library not loaded'); return; }

  NPH.registerModule({
    id: 'pet-switcher',
    name: 'Pet Switcher',
    description: 'Shows pet avatars on daily activity pages to quickly switch the active pet',
    version: '1.0.0',
    author: 'jordanella',
    category: 'helper',
    tags: ['helper'],
    defaultEnabled: true,
    keys: [],
    requires: { lib: '>=1.0.0' },
  });

  if (!NPH.isModuleEnabled('pet-switcher')) return;

  // Skip when rendered inside an iframe (e.g. floating window result pages)
  if (window.self !== window.top) return;

  // Find the main form on the page
  const form = document.querySelector('.container form') || document.querySelector('.content form');
  if (!form) return;

  // ─── Build pet switcher UI ────────────────────────────────────────────
  const container = document.createElement('div');
  container.style.cssText = 'margin-top: 12px; text-align: center; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 13px;';

  // Cross-module read: 'nph:cache:pets' is a shared cache owned/written elsewhere; we only read it here.
  const raw = localStorage.getItem('nph:cache:pets');
  if (raw) {
    try {
      const pets = JSON.parse(raw);
      const wrapper = document.createElement('div');
      wrapper.style.cssText = 'display: flex; justify-content: center; gap: 8px; flex-wrap: wrap;';

      for (const pet of pets) {
        const link = document.createElement('a');
        link.href = '#';
        link.title = pet.name;
        link.style.cssText = 'display: inline-block; width: 50px; height: 50px; border-radius: 50%; border: 2px solid #ccc; overflow: hidden; transition: border-color .15s; cursor: pointer;';
        link.addEventListener('mouseenter', () => link.style.borderColor = '#f0d060');
        link.addEventListener('mouseleave', () => link.style.borderColor = '#ccc');
        link.addEventListener('click', (e) => {
          e.preventDefault();
          const url = '/process_changepet.phtml?close=true&new_active_pet=' + encodeURIComponent(pet.name);

          // Show a small fixed toast while the request completes
          const toast = document.createElement('div');
          toast.style.cssText = 'position:fixed; top:50%; left:50%; transform:translate(-50%,-50%); z-index:200000; padding:10px 20px; background:var(--nph-ui-bg-hover,#252540); color:var(--nph-ui-text-hover,#fff); border:1px solid var(--nph-ui-border,#444); border-radius:6px; font:600 13px Calibri,Arial,sans-serif; box-shadow:0 4px 16px rgba(0,0,0,.4);';
          toast.textContent = 'Switching to ' + pet.name + '…';
          document.body.appendChild(toast);

          fetch(url).then(() => toast.remove()).catch(() => toast.remove());
        });

        if (pet.image) {
          const img = document.createElement('img');
          img.src = pet.image.startsWith('//') ? 'https:' + pet.image : pet.image;
          img.alt = pet.name;
          img.style.cssText = 'width: 100%; height: 100%; object-fit: cover;';
          link.appendChild(img);
        } else {
          link.textContent = pet.name.charAt(0).toUpperCase();
          link.style.cssText += 'display: flex; align-items: center; justify-content: center; background: #3a3d50; color: #ccc; font-weight: 600; font-size: 18px; text-decoration: none;';
        }

        wrapper.appendChild(link);
      }

      container.appendChild(wrapper);
    } catch {
      container.innerHTML = 'Pet data corrupted. <a href="/quickref.phtml" style="color: #f0d060;">Visit Quick Ref</a> to refresh.';
    }
  } else {
    container.innerHTML = 'No pet data cached. <a href="/quickref.phtml" style="color: #f0d060;">Visit Quick Ref</a> to cache your pets.';
  }

  form.parentNode.insertBefore(container, form);
})();
