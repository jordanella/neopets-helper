// ==UserScript==
// @name         Neopets Helper — Iframe Bootstrap
// @namespace    neopets-helper
// @version      1.0.0
// @description  Page-bootstrap that runs inside iframes opened by NPH.ui.createFloatingWindow. Strips Neopets page chrome when the parent opts in via iframe.dataset.nphCleanup. Runs before window.NPH exists.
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

  // Opt-in: when rendered inside an iframe (e.g. a floating window) and the
  // parent stamps `iframe.dataset.nphCleanup = '1'` on the iframe element
  // before navigation, strip Neopets page chrome and reparent just the content
  // area into a clean wrapper. Default is RAW — the unmodified Neopets DOM
  // stays intact so Neopets's own page scripts (jQuery .updateNewsNotification,
  // bodyHeightAdjust2020, modal popups like #invDesc, etc.) keep working.

  if (window.self === window.top) return; // Top window — nothing to do.

  var nphCleanup = false;
  try {
    var fe = window.frameElement;
    nphCleanup = !!(fe && fe.dataset && fe.dataset.nphCleanup === '1');
  } catch { /* cross-origin frameElement; treat as not opted-in */ }

  var hideStyle = null;
  if (nphCleanup) {
    hideStyle = document.createElement('style');
    hideStyle.id = 'nph-iframe-hide';
    hideStyle.textContent =
      'body > *:not(script):not(style):not(link):not(#nph-iframe-hide) { visibility: hidden !important; }'
      + 'body { margin: 0 !important; padding: 8px !important; box-sizing: border-box !important;'
      + ' background: var(--nph-ui-bg, #fff) !important; font-family: Calibri, Arial, sans-serif !important; }';
    (document.head || document.documentElement).appendChild(hideStyle);
  }

  function iframeCleanup() {
    if (!nphCleanup) return; // Default — leave the page raw.
    var contentCell = document.querySelector('td.content');
    var container = document.querySelector('body > .container');
    var source = contentCell || container;

    if (!source) { hideStyle.remove(); return; }

    var wrapper = document.createElement('div');
    wrapper.id = 'nph-iframe-content';
    wrapper.style.cssText = 'margin:0; padding:20px; box-sizing:border-box;'
      + ' width:100%; min-height:100vh;'
      + ' background:var(--nph-ui-bg, #fff); font-family:Calibri, Arial, sans-serif;';

    while (source.firstChild) wrapper.appendChild(source.firstChild);

    for (var ci = document.body.children.length - 1; ci >= 0; ci--) {
      var child = document.body.children[ci];
      if (child.tagName === 'SCRIPT' || child.tagName === 'STYLE' || child.tagName === 'LINK') continue;
      child.remove();
    }

    document.body.style.margin = '0';
    document.body.style.padding = '0';
    document.body.appendChild(wrapper);

    // bodyHeightAdjust2020() expects these — leave hidden stubs
    var stubs = ['container__2020', 'footer__2020'];
    for (var si = 0; si < stubs.length; si++) {
      if (!document.getElementById(stubs[si])) {
        var stub = document.createElement('div');
        stub.id = stubs[si];
        stub.style.display = 'none';
        document.body.appendChild(stub);
      }
    }

    hideStyle.remove();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iframeCleanup, { once: true });
  } else {
    iframeCleanup();
  }

})();
