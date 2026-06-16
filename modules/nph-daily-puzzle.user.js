// ==UserScript==
// @name         Neopets Helper — Daily Puzzle Helper
// @namespace    neopets-helper
// @version      1.0.0
// @description  Fetches today's Daily Puzzle answer from JellyNeo and shows it on the page
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/community/*
// @match        https://neopets.com/community/*
// @grant        GM_xmlhttpRequest
// @connect      www.jellyneo.net
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const NPH = (typeof unsafeWindow !== 'undefined') ? unsafeWindow.NPH : window.NPH;
  if (!NPH) { console.warn('[NPH] Shared library not loaded'); return; }

  NPH.registerModule({
    id: 'daily-puzzle',
    name: 'Daily Puzzle Helper',
    description: 'Fetches today\'s Daily Puzzle answer from JellyNeo and shows it on the page',
    version: '1.0.0',
    author: 'jordanella',
    category: 'helper',
    tags: ['helper', 'solver'],
    defaultEnabled: true,
    keys: [],
    requires: { lib: '>=1.0.0' },
  });

  if (!NPH.isModuleEnabled('daily-puzzle')) return;

  const form = document.querySelector('.puzzlepoll-container form');
  if (!form) return;

  GM_xmlhttpRequest({
    method: 'GET',
    url: 'https://www.jellyneo.net/?go=dailypuzzle',
    onload(res) {
      const doc = new DOMParser().parseFromString(res.responseText, 'text/html');
      const answerEl = doc.querySelector('strong.text-blue');

      const answerText = answerEl ? answerEl.textContent.trim() : null;

      const hint = document.createElement('div');
      hint.className = 'medText pollquestion';
      hint.style.color = 'red';
      hint.textContent = answerText || 'Could not fetch answer.';

      const question = document.querySelector('.dailypoll-left-content .question');
      if (question) {
        question.after(hint);
      } else {
        form.appendChild(hint);
      }

      if (answerText) {
        const options = form.querySelectorAll('select[name="trivia_response"] option');
        for (const opt of options) {
          if (opt.textContent.trim() === answerText) {
            opt.style.color = 'red';
            break;
          }
        }
      }
    },
    onerror() {
      const hint = document.createElement('div');
      hint.className = 'medText';
      hint.textContent = 'Failed to load answer from JellyNeo.';
      form.appendChild(hint);
    }
  });
})();
