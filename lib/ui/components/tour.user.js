// ==UserScript==
// @name         Neopets Helper — Tour
// @namespace    neopets-helper
// @version      1.0.0
// @description  Spotlight tour engine (NPH.ui.tour) + the first-run onboarding walkthrough. Dims the page with a movable cutout over the feature being described, with an anchored popover card (Back/Next/Skip, keyboard navigation). Auto-starts once for new installs; replayable via command search ("Show tutorial").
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

  initTour(window.NPH);

  function initTour(NPH) {

    // ─── Setup ───────────────────────────────────────────────────────────────
    if (!NPH || !NPH.ui) {
      console.warn('[NPH UI Tour] NPH.ui not loaded — bailing');
      return;
    }

    var DONE_KEY = 'nph:tour:done';

    // ─── Tour CSS ────────────────────────────────────────────────────────────
    // The root sits above the bar (100000) and context menus (100100) so the
    // dim covers all NPH chrome; spotlit elements show through the cutout
    // because the dim is the hole's outward box-shadow, not a covering layer.
    var CSS = ''
      + '.nph-tour-root { position: fixed; inset: 0; z-index: 100240; pointer-events: none; text-align: left; }'
      + '.nph-tour-catcher { position: absolute; inset: 0; pointer-events: auto; }'
      + '.nph-tour-hole {'
      + '  position: absolute; pointer-events: none; border-radius: 10px;'
      + '  box-shadow: 0 0 0 2px var(--nph-ui-color-info), 0 0 0 200vmax rgba(0, 0, 0, 0.55);'
      + '  transition: top .28s ease, left .28s ease, width .28s ease, height .28s ease;'
      + '}'
      // Centered (target-less) steps keep the full-page dim but drop the ring.
      + '.nph-tour-hole.is-center { box-shadow: 0 0 0 200vmax rgba(0, 0, 0, 0.55); }'

      + '.nph-tour-pop {'
      + '  position: absolute; pointer-events: auto; width: 340px; max-width: calc(100vw - 24px);'
      + '  box-sizing: border-box; text-align: left;'
      + '  font-family: var(--nph-ui-font-body);'
      + '  background: var(--nph-ui-bg); color: var(--nph-ui-text);'
      + '  border: 1px solid var(--nph-ui-border); border-radius: var(--nph-ui-radius);'
      + '  box-shadow: var(--nph-ui-shadow); padding: 14px 16px 12px;'
      + '  transition: top .28s ease, left .28s ease;'
      + '}'
      + '.nph-tour-pop.is-pulse { animation: nph-tour-pulse .3s ease; }'
      + '@keyframes nph-tour-pulse { 50% { transform: scale(1.03); } }'
      // Arrow: a rotated square poking out of the edge facing the target.
      + '.nph-tour-pop::before {'
      + '  content: ""; position: absolute; width: 10px; height: 10px; display: none;'
      + '  background: var(--nph-ui-bg); left: var(--nph-tour-arrow-x, 50%);'
      + '}'
      + '.nph-tour-pop[data-arrow="below"]::before {'
      + '  display: block; top: -6px; transform: translateX(-50%) rotate(45deg);'
      + '  border-left: 1px solid var(--nph-ui-border); border-top: 1px solid var(--nph-ui-border);'
      + '}'
      + '.nph-tour-pop[data-arrow="above"]::before {'
      + '  display: block; bottom: -6px; transform: translateX(-50%) rotate(45deg);'
      + '  border-right: 1px solid var(--nph-ui-border); border-bottom: 1px solid var(--nph-ui-border);'
      + '}'

      + '.nph-tour-title {'
      + '  font-family: var(--nph-ui-font-display); font-size: var(--nph-ui-fs-3xl); font-weight: 500;'
      + '  letter-spacing: 0.3px; line-height: 1.2; margin: 0 24px 6px 0; color: var(--nph-ui-text-hover);'
      + '}'
      + '.nph-tour-body { font-size: var(--nph-ui-fs-md); line-height: 1.5; }'
      + '.nph-tour-body b { color: var(--nph-ui-text-hover); }'
      + '.nph-tour-x {'
      + '  position: absolute; top: 8px; right: 8px; padding: 2px 4px; line-height: 1;'
      + '  background: none; border: none; cursor: pointer;'
      + '  color: var(--nph-ui-text-dim); font-size: var(--nph-ui-fs-xl);'
      + '}'
      + '.nph-tour-x:hover { color: var(--nph-ui-text-hover); }'

      + '.nph-tour-footer { display: flex; align-items: center; gap: 10px; margin-top: 12px; }'
      + '.nph-tour-skip {'
      + '  background: none; border: none; padding: 0; cursor: pointer; white-space: nowrap;'
      + '  color: var(--nph-ui-text-dim); font-size: var(--nph-ui-fs-sm);'
      + '}'
      + '.nph-tour-skip:hover { color: var(--nph-ui-text-muted); text-decoration: underline; }'
      + '.nph-tour-dots { display: flex; gap: 4px; flex: 1; justify-content: center; flex-wrap: wrap; }'
      + '.nph-tour-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--nph-ui-border); }'
      + '.nph-tour-dot.is-past { background: var(--nph-ui-text-dim); }'
      + '.nph-tour-dot.is-on { background: var(--nph-ui-color-info); }'
      + '.nph-tour-nav { display: flex; gap: 6px; }';

    NPH.ui.injectCSS('nph-tour-styles', CSS);

    // ─── Helpers ─────────────────────────────────────────────────────────────

    // Poll `test` until it returns truthy or `timeoutMs` elapses. Resolves with
    // the truthy value or null — never rejects, so callers can chain blindly.
    function waitFor(test, timeoutMs, intervalMs) {
      return new Promise(function (resolve) {
        var t0 = Date.now();
        (function poll() {
          var v = null;
          try { v = test(); } catch (e) { /* tolerate transient errors */ }
          if (v) return resolve(v);
          if (Date.now() - t0 >= (timeoutMs || 4000)) return resolve(null);
          setTimeout(poll, intervalMs || 120);
        })();
      });
    }

    // Visible bounding rect, or null when the element is missing/zero-size —
    // a single "can this be spotlit?" predicate.
    function rectOf(el) {
      if (!el || !el.getBoundingClientRect || !el.isConnected) return null;
      var r = el.getBoundingClientRect();
      if (!r || (r.width <= 0 && r.height <= 0)) return null;
      return r;
    }

    function setBox(el, left, top, w, h) {
      el.style.left = left + 'px';
      el.style.top = top + 'px';
      el.style.width = w + 'px';
      el.style.height = h + 'px';
    }

    function intersectRect(a, b) {
      var left = Math.max(a.left, b.left);
      var top = Math.max(a.top, b.top);
      var right = Math.min(a.right, b.right);
      var bottom = Math.min(a.bottom, b.bottom);
      if (right - left < 2 || bottom - top < 2) return null;
      return { left: left, top: top, right: right, bottom: bottom, width: right - left, height: bottom - top };
    }

    // ─── Engine: NPH.ui.tour(opts) ───────────────────────────────────────────
    // opts.steps: [{ title, body (html), target (selector | fn → el | absent
    //   for a centered card), before (async, arrange UI), after (cleanup when
    //   leaving the step in either direction), pad, targetTimeout, nextLabel,
    //   clamp (selector — spotlight only the part of the target inside this
    //   element, for tall content clipped by a scrolling window) }]
    // opts.cleanup(reason): final teardown after the last step's `after`.
    // opts.onClose(reason): 'done' | 'skipped' | 'stopped'.
    // A step whose target never resolves is skipped silently in the direction
    // of travel — a missing module must never strand the tour.

    var _active = null;

    NPH.ui.tour = function (opts) {
      if (_active) return _active;
      var steps = (opts.steps || []).slice();
      if (!steps.length || !document.body) return null;

      var idx = -1;
      var seq = 0;            // stale-async guard: bump on every transition
      var alive = true;
      var curStep = null;
      var curTarget = null;   // spotlit element (null for centered steps)
      var lastRect = null;
      var missedAt = 0;       // when the target disappeared mid-step
      var reresolving = false;
      var raf = null;

      // ── DOM scaffold ──
      var root = document.createElement('div');
      root.className = 'nph-tour-root';
      root.innerHTML = ''
        + '<div class="nph-tour-catcher"></div>'
        + '<div class="nph-tour-hole is-center"></div>'
        + '<div class="nph-tour-pop" role="dialog" aria-modal="true" aria-label="Tutorial">'
        +   '<button type="button" class="nph-tour-x" aria-label="Close tour">✕</button>'
        +   '<div class="nph-tour-title"></div>'
        +   '<div class="nph-tour-body"></div>'
        +   '<div class="nph-tour-footer">'
        +     '<button type="button" class="nph-tour-skip">Skip tour</button>'
        +     '<div class="nph-tour-dots"></div>'
        +     '<div class="nph-tour-nav">'
        +       '<button type="button" class="nph-ui-btn nph-tour-back">Back</button>'
        +       '<button type="button" class="nph-ui-btn nph-ui-btn-primary nph-tour-next">Next</button>'
        +     '</div>'
        +   '</div>'
        + '</div>';
      var catcher = root.querySelector('.nph-tour-catcher');
      var hole = root.querySelector('.nph-tour-hole');
      var pop = root.querySelector('.nph-tour-pop');

      // Contain every pointer event: document-level handlers (the bar's
      // outside-click dropup dismissal, window focus juggling) must never see
      // clicks that belong to the tour.
      ['mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu'].forEach(function (t) {
        root.addEventListener(t, function (e) { e.stopPropagation(); });
      });

      catcher.addEventListener('click', function () {
        pop.classList.remove('is-pulse');
        // Force a reflow so re-adding the class restarts the animation.
        void pop.offsetWidth;
        pop.classList.add('is-pulse');
      });
      pop.addEventListener('animationend', function () { pop.classList.remove('is-pulse'); });

      pop.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) return;
        if (b.classList.contains('nph-tour-next')) nextAction();
        else if (b.classList.contains('nph-tour-back')) backAction();
        else if (b.classList.contains('nph-tour-skip') || b.classList.contains('nph-tour-x')) finish('skipped');
      });

      function onKey(e) {
        if (e.key === 'Escape') {
          e.preventDefault(); e.stopPropagation();
          finish('skipped');
          return;
        }
        // Don't hijack typing if the user somehow has an input focused.
        var t = e.target;
        if (t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return;
        // Enter on a focused tour button should activate that button natively.
        if (e.key === 'Enter' && t && t.closest && t.closest('.nph-tour-pop button')) return;
        if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); nextAction(); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); backAction(); }
      }
      // Capture phase so Escape closes the tour, not a spotlit window.
      document.addEventListener('keydown', onKey, true);

      // Target steps re-track via the frame loop (their rects move on resize);
      // centered cards have no rect to watch, so re-center them explicitly.
      function onResize() {
        if (!alive || !curStep || curStep.target) return;
        applyGeometry(null, curStep);
        positionPop(null, curStep);
      }
      window.addEventListener('resize', onResize);

      document.body.appendChild(root);

      // ── Geometry ──

      function holePad(step) {
        return (step && step.pad !== undefined) ? step.pad : 8;
      }

      function applyGeometry(rect, step) {
        if (!rect) {
          hole.classList.add('is-center');
          setBox(hole, window.innerWidth / 2, window.innerHeight / 2, 0, 0);
        } else {
          hole.classList.remove('is-center');
          var pad = holePad(step);
          setBox(hole, rect.left - pad, rect.top - pad, rect.width + pad * 2, rect.height + pad * 2);
        }
      }

      function positionPop(rect, step) {
        var vw = window.innerWidth, vh = window.innerHeight;
        var pw = pop.offsetWidth, ph = pop.offsetHeight;
        var margin = 12, gap = 16;
        if (!rect) {
          pop.removeAttribute('data-arrow');
          pop.style.left = Math.max(margin, (vw - pw) / 2) + 'px';
          pop.style.top = Math.max(margin, (vh - ph) / 2 - 40) + 'px';
          return;
        }
        var pad = holePad(step);
        var top, arrow;
        if (rect.bottom + pad + gap + ph + margin <= vh) {
          top = rect.bottom + pad + gap;
          arrow = 'below';
        } else {
          top = rect.top - pad - gap - ph;
          arrow = 'above';
        }
        if (top < margin) top = margin;
        var cx = rect.left + rect.width / 2;
        var left = Math.min(Math.max(cx - pw / 2, margin), Math.max(margin, vw - pw - margin));
        pop.setAttribute('data-arrow', arrow);
        pop.style.setProperty('--nph-tour-arrow-x', Math.min(Math.max(cx - left, 18), pw - 18) + 'px');
        pop.style.left = left + 'px';
        pop.style.top = top + 'px';
      }

      // Follow the target between frames: fixed-position chrome rarely moves,
      // but windows can be dragged and the viewport resized mid-step. If the
      // target leaves the DOM (window closed under us), try to re-resolve it;
      // give up after a grace period and advance rather than strand the tour.
      function tick() {
        if (!alive) return;
        if (curStep) {
          if (curStep.target && curTarget && !curTarget.isConnected) {
            if (!missedAt) missedAt = Date.now();
            if (!reresolving) {
              reresolving = true;
              var mySeq = seq;
              resolveTarget(curStep, 600).then(function (el) {
                reresolving = false;
                if (!alive || mySeq !== seq) return;
                if (el) { curTarget = el; missedAt = 0; }
              });
            }
            if (missedAt && Date.now() - missedAt > 2500) {
              missedAt = 0;
              nextAction();
            }
          } else {
            var r = curStep.target ? stepRect(curStep, curTarget) : null;
            if (curStep.target && r) {
              if (!lastRect || Math.abs(r.left - lastRect.left) > 0.5 || Math.abs(r.top - lastRect.top) > 0.5
                || Math.abs(r.width - lastRect.width) > 0.5 || Math.abs(r.height - lastRect.height) > 0.5) {
                lastRect = r;
                applyGeometry(r, curStep);
                positionPop(r, curStep);
              }
            }
          }
        }
        raf = requestAnimationFrame(tick);
      }

      // ── Step lifecycle ──

      // The rect the spotlight should frame: the target's, optionally cut down
      // to its visible portion inside `step.clamp`.
      function stepRect(step, el) {
        var r = rectOf(el);
        if (!r) return null;
        if (step && step.clamp) {
          var c = rectOf(document.querySelector(step.clamp));
          if (c) r = intersectRect(r, c);
        }
        return r;
      }

      function resolveTarget(step, timeoutMs) {
        if (!step.target) return Promise.resolve(null);
        return waitFor(function () {
          var el = (typeof step.target === 'function') ? step.target() : document.querySelector(step.target);
          return stepRect(step, el) ? el : null;
        }, timeoutMs || step.targetTimeout || 4000);
      }

      function renderPop(step) {
        pop.querySelector('.nph-tour-title').innerHTML = step.title || '';
        pop.querySelector('.nph-tour-body').innerHTML = step.body || '';
        var dots = '';
        for (var i = 0; i < steps.length; i++) {
          dots += '<span class="nph-tour-dot' + (i === idx ? ' is-on' : (i < idx ? ' is-past' : '')) + '"></span>';
        }
        pop.querySelector('.nph-tour-dots').innerHTML = dots;
        var back = pop.querySelector('.nph-tour-back');
        back.style.display = idx === 0 ? 'none' : '';
        var next = pop.querySelector('.nph-tour-next');
        next.textContent = step.nextLabel || (idx === steps.length - 1 ? 'Finish' : 'Next');
        try { next.focus({ preventScroll: true }); } catch (e) {}
      }

      function showStep(i, dir) {
        if (!alive) return;
        if (i >= steps.length) { finish('done'); return; }
        if (i < 0) i = 0;
        var mySeq = ++seq;
        var leaving = curStep;
        curStep = null;        // freeze the tick loop during the transition
        missedAt = 0;
        if (leaving && leaving !== steps[i] && typeof leaving.after === 'function') {
          try { leaving.after(); } catch (e) { console.warn('[NPH Tour] after() failed', e); }
        }
        idx = i;
        var step = steps[i];
        // If arranging the UI takes a beat (window opening, toast rendering),
        // collapse to a full dim rather than leaving the ring on stale geometry.
        var slowTimer = setTimeout(function () {
          if (alive && mySeq === seq) applyGeometry(null, step);
        }, 350);
        Promise.resolve()
          .then(function () { return step.before ? step.before() : null; })
          .catch(function (e) { console.warn('[NPH Tour] before() failed', e); })
          .then(function () {
            if (!alive || mySeq !== seq) { clearTimeout(slowTimer); return; }
            return resolveTarget(step).then(function (el) {
              clearTimeout(slowTimer);
              if (!alive || mySeq !== seq) return;
              if (step.target && !el) {
                // Unresolvable (module off, layout changed) — skip silently.
                if (typeof step.after === 'function') {
                  try { step.after(); } catch (e) {}
                }
                showStep(i + (dir < 0 ? -1 : 1), dir);
                return;
              }
              curTarget = el;
              lastRect = el ? stepRect(step, el) : null;
              applyGeometry(lastRect, step);
              renderPop(step);
              positionPop(lastRect, step);
              curStep = step;
            });
          });
      }

      function nextAction() {
        if (idx >= steps.length - 1) finish('done');
        else showStep(idx + 1, +1);
      }
      function backAction() {
        if (idx > 0) showStep(idx - 1, -1);
      }

      function finish(reason) {
        if (!alive) return;
        alive = false;
        seq++;
        if (curStep && typeof curStep.after === 'function') {
          try { curStep.after(); } catch (e) {}
        }
        if (typeof opts.cleanup === 'function') {
          try { opts.cleanup(reason); } catch (e) { console.warn('[NPH Tour] cleanup failed', e); }
        }
        if (raf) cancelAnimationFrame(raf);
        document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('resize', onResize);
        root.remove();
        _active = null;
        if (typeof opts.onClose === 'function') {
          try { opts.onClose(reason); } catch (e) {}
        }
      }

      raf = requestAnimationFrame(tick);
      showStep(0, +1);

      var handle = {
        stop: function () { finish('stopped'); },
        next: nextAction,
        back: backAction,
      };
      _active = handle;
      return handle;
    };

    // ─── Onboarding content ──────────────────────────────────────────────────
    // Built fresh per run so the open/close bookkeeping starts clean. The tour
    // drives the UI itself (opens windows, switches tabs, fires a demo toast)
    // and puts everything back the way it found it.

    function buildOnboarding() {
      var TB = NPH.themeBase || {};
      var st = {
        browseOpened: false,
        settingsOpened: false,
        prevSettingsTab: null,
        toastCard: null,
        prevToasts: [],
        navMenu: null,
      };

      function browseIsOpen() {
        return !!(TB._browseWin && TB._browseWin.el && document.body.contains(TB._browseWin.el));
      }
      function settingsIsOpen() {
        return !!(TB._settingsWin && TB._settingsWin.el && document.body.contains(TB._settingsWin.el));
      }
      // openBrowse is pure open/switch; openSettings is a toggle, so guard it.
      function ensureBrowse(view) {
        if (typeof TB.openBrowse !== 'function') return;
        if (!browseIsOpen()) st.browseOpened = true;
        TB.openBrowse(view);
      }
      function ensureSettings(tab) {
        if (typeof TB.openSettings !== 'function') return;
        if (st.prevSettingsTab === null) st.prevSettingsTab = TB._settingsTab || 'modules';
        TB._settingsTab = tab;
        if (settingsIsOpen()) {
          if (NPH.core && NPH.core.requestRenderSettings) NPH.core.requestRenderSettings();
        } else {
          st.settingsOpened = true;
          TB.openSettings();
        }
      }
      function closeDropups() {
        document.querySelectorAll('#nph-bar .nph-dropup.visible').forEach(function (d) {
          d.classList.remove('visible');
        });
      }
      function dismissDemoToast() {
        if (st.toastCard && typeof TB._dismissCard === 'function') TB._dismissCard(st.toastCard);
        st.toastCard = null;
      }
      // Pick a Quick Links card to demo the context menu on — prefer a tracked
      // item (only those expose the "hide when done" toggles); fall back to the
      // first ordinary card.
      function pickNavCard() {
        var cards = document.querySelectorAll('#nph-browse .nph-reorder-item[data-activity-key]');
        var fallback = null;
        for (var i = 0; i < cards.length; i++) {
          var c = cards[i];
          if (c.classList.contains('is-ghost') || c.classList.contains('is-hidden')) continue;
          var r = c.getBoundingClientRect();
          if (r.width <= 0 && r.height <= 0) continue;
          if (!fallback) fallback = c;
          var dot = c.querySelector('.nph-ui-dot');
          if (dot && !dot.classList.contains('nph-ui-dot-none')) return c; // tracked
        }
        return fallback;
      }
      // Open the card's REAL right-click menu by replaying a contextmenu event
      // (so the items are the genuine panel menu, never a hand-kept copy) and
      // capture the returned handle for clean teardown.
      function openNavMenu(card) {
        if (!card || typeof NPH.ui.menu !== 'function') return Promise.resolve(null);
        try { card.scrollIntoView({ block: 'center' }); } catch (e) {}
        var real = NPH.ui.menu;
        NPH.ui.menu = function (o) { var h = real(o); st.navMenu = h; return h; };
        try {
          var r = card.getBoundingClientRect();
          card.dispatchEvent(new MouseEvent('contextmenu', {
            bubbles: true, cancelable: true,
            clientX: Math.round(r.left + Math.min(40, r.width / 2)),
            clientY: Math.round(r.top + r.height / 2),
          }));
        } catch (e) { /* fall through to fallback target */ }
        finally { NPH.ui.menu = real; }
        return waitFor(function () {
          return (st.navMenu && st.navMenu.el && st.navMenu.el.isConnected) ? st.navMenu : null;
        }, 1500);
      }
      function closeNavMenu() {
        if (st.navMenu && typeof st.navMenu.close === 'function') {
          try { st.navMenu.close(); } catch (e) {}
        }
        st.navMenu = null;
      }
      function restoreWindows() {
        closeDropups();
        closeNavMenu();
        if (st.browseOpened && browseIsOpen()) TB._browseWin.close();
        st.browseOpened = false;
        if (st.settingsOpened && settingsIsOpen()) TB._settingsWin.close();
        st.settingsOpened = false;
        if (st.prevSettingsTab !== null) TB._settingsTab = st.prevSettingsTab;
        st.prevSettingsTab = null;
      }

      var steps = [
        {
          title: 'Welcome to Neopets Helper ✦',
          body: 'Looks like this is your first run! Here\'s a quick look around at what just got added to your Neopets — it takes about a minute, and you can bail out any time.',
          nextLabel: 'Show me around',
        },
        {
          target: '#nph-bar',
          pad: 4,
          title: 'The bar',
          body: 'This is home base. It sits quietly at the bottom of every page, and everything NPH does starts here.',
        },
        {
          target: '#nph-bar [data-bar-launcher]',
          title: 'Command search',
          body: 'Click the logo — or press <b>Ctrl+K</b> anywhere — to search everything at once: pages, activities, bookmarks, items, and settings.',
        },
        {
          before: function () {
            var trig = document.querySelector('#nph-bar [data-section-trigger]');
            if (trig && !document.querySelector('#nph-bar .nph-dropup.visible')) trig.click();
            return waitFor(function () {
              return document.querySelector('#nph-bar .nph-dropup.visible');
            }, 1500);
          },
          target: function () {
            return document.querySelector('#nph-bar .nph-dropup.visible')
              || document.querySelector('#nph-bar [data-section-trigger]');
          },
          after: closeDropups,
          title: 'Activity tracking',
          body: 'Bar sections collect your activities and quietly track what\'s done, ready, or on cooldown as you play. NPH never plays for you — it just keeps score so you don\'t have to.',
        },
        {
          before: function () {
            var msg = 'Modules send these when something deserves your attention — a quest match, a restock, an ability coming off cooldown.';
            // Render the card directly: the notify pipeline's grouping
            // debounce (~1.5s) reads as a stall mid-tour.
            if (typeof TB.showEntryToast === 'function') {
              st.toastCard = TB.showEntryToast({
                title: 'A demo notification',
                message: msg,
                type: 'info',
                autoDismissMs: 0,
              });
            } else if (typeof NPH.notify === 'function') {
              st.prevToasts = Array.prototype.slice.call(
                document.querySelectorAll('#nph-toast-container .nph-toast')
              );
              NPH.notify(msg, { ephemeral: true, duration: 0, type: 'info', title: 'A demo notification' });
            }
          },
          target: function () {
            if (st.toastCard && st.toastCard.isConnected) return st.toastCard;
            var cards = document.querySelectorAll('#nph-toast-container .nph-toast');
            for (var i = 0; i < cards.length; i++) {
              if (st.prevToasts.indexOf(cards[i]) === -1) {
                st.toastCard = cards[i];
                return cards[i];
              }
            }
            return null;
          },
          // Generous only for the NPH.notify fallback path (debounced ~1.5s).
          targetTimeout: 6000,
          after: dismissDemoToast,
          title: 'Notifications',
          body: 'That toast is real — this is how NPH gets your attention. You control which sources get to speak (and which stay muted) in Settings.',
        },
        {
          target: '#nph-bar [data-bar-action="events"]',
          title: 'The events log',
          body: 'Notifications are also logged here, so nothing is lost if you step away. The badge counts what you haven\'t seen yet.',
        },
        {
          before: function () {
            ensureBrowse('navigation');
            return waitFor(function () { return document.getElementById('nph-browse'); }, 3000);
          },
          target: '#nph-browse',
          pad: 6,
          title: 'Explore',
          body: 'Your launchpad: Quick Links plus every activity, shop, and game NPH knows about, organized into tabs.',
        },
        {
          target: '#nph-bar [data-bar-action="bookmark-page"]',
          title: 'Bookmarks',
          body: 'Found a page you\'ll come back to? Bookmark it with this button (or <b>Alt+D</b>). Bookmarks land in Explore\'s Quick Links and show up in command search.',
        },
        {
          before: function () {
            ensureBrowse('navigation');
            return waitFor(function () { return document.getElementById('nph-browse'); }, 3000);
          },
          target: '#nph-browse',
          pad: 6,
          title: 'Make it yours',
          body: 'Almost everything in here can be rearranged — drag a row to reorder it, or drag it into another folder. NPH remembers your layout.',
        },
        {
          before: function () {
            ensureBrowse('navigation');
            return waitFor(function () {
              return document.querySelector('#nph-browse .nph-reorder-item[data-activity-key]');
            }, 3000).then(function () {
              return openNavMenu(pickNavCard());
            });
          },
          // The live menu when we managed to open it; otherwise fall back to a
          // card (or the whole window) so the step still teaches the feature.
          target: function () {
            if (st.navMenu && st.navMenu.el && st.navMenu.el.isConnected) return st.navMenu.el;
            return document.querySelector('#nph-browse .nph-reorder-item[data-activity-key]')
              || document.getElementById('nph-browse');
          },
          pad: 6,
          after: closeNavMenu,
          title: 'Tidy up when done',
          body: 'Right-click any quick link for more options. Tracked dailies can <b>hide themselves once they\'re done</b> — from the bar, the panel, or both — so only what\'s left to do stays in view. You can also hide or remove a link outright. Hidden by default, surprisingly handy.',
        },
        {
          before: function () {
            ensureSettings('modules');
            return waitFor(function () { return document.getElementById('nph-settings'); }, 3000);
          },
          target: '#nph-settings',
          pad: 6,
          title: 'Modules',
          body: 'Every feature is a module you can switch on or off independently. Many have their own settings — click a module\'s card to configure it.',
        },
        {
          before: function () {
            ensureSettings('appearance');
            return waitFor(function () { return document.querySelector('#nph-settings .nph-appearance-sticky'); }, 3000);
          },
          target: '#nph-settings .nph-appearance-sticky',
          title: 'Appearance presets',
          body: 'Pick a theme preset here — or tweak things to taste and snapshot your own with <b>New</b>.',
        },
        {
          before: function () {
            ensureSettings('appearance');
            return waitFor(function () { return document.querySelector('#nph-settings .nph-appearance-groups'); }, 3000);
          },
          target: '#nph-settings .nph-appearance-groups',
          clamp: '#nph-settings',
          title: 'Fine-tuning',
          body: 'Open a group to adjust individual colors, font sizes, and spacing. Changes apply live, and any knob can be reset on its own.',
        },
        {
          before: function () {
            ensureSettings('hotkeys');
            return waitFor(function () { return document.querySelector('#nph-settings [data-plugin-tab="hotkeys"].is-active'); }, 3000);
          },
          target: '#nph-settings [data-plugin-tab="hotkeys"].is-active',
          clamp: '#nph-settings',
          title: 'Hotkeys',
          body: 'Every shortcut you\'ve met — <b>Ctrl+K</b>, <b>Alt+D</b>, and any that modules add — can be rebound here to whatever feels right.',
        },
        {
          before: function () {
            ensureSettings('data');
            return waitFor(function () { return document.querySelector('#nph-settings .nph-ui-tab-panel.is-active .nph-data-search-bar'); }, 3000);
          },
          target: function () {
            var bar = document.querySelector('#nph-settings .nph-ui-tab-panel.is-active .nph-data-search-bar');
            return bar ? bar.closest('.nph-ui-tab-panel') : null;
          },
          clamp: '#nph-settings',
          title: 'Your data',
          body: 'Everything NPH stores stays in your browser — nothing leaves it. Browse, export, or clear any of it right here.',
        },
        {
          before: restoreWindows,
          title: 'That\'s the tour!',
          body: 'Replay it anytime — press <b>Ctrl+K</b> and search for "tutorial". Have fun out there. ✦',
          nextLabel: 'Finish',
        },
      ];

      return {
        steps: steps,
        cleanup: function () {
          dismissDemoToast();
          restoreWindows();
        },
      };
    }

    NPH.ui.tour.startOnboarding = function () {
      var built = buildOnboarding();
      return NPH.ui.tour({
        steps: built.steps,
        cleanup: built.cleanup,
        onClose: function () {
          // Finished or skipped, either way the user has met the tour.
          try { localStorage.setItem(DONE_KEY, String(Date.now())); } catch (e) {}
        },
      });
    };

    // ─── First-run trigger + replay entry ────────────────────────────────────
    // Top-level window only: the scheduler runs pages in hidden iframes and
    // the bar/tour have no business there.
    if (window.self !== window.top) return;

    waitFor(function () { return document.getElementById('nph-bar'); }, 30000, 250).then(function (bar) {
      if (!bar) return;

      // Replay entry in command search. nph-search loads after this component
      // (and is DOM-ready gated), so poll for its API rather than assuming it.
      waitFor(function () {
        return (NPH.search && typeof NPH.search.registerSource === 'function') ? NPH.search : null;
      }, 30000, 500).then(function (search) {
        if (!search) return;
        // NOT kind 'action': the search palette's Actions group renders only
        // its own verb rows (buildActionRows) — indexed 'action' entries are
        // never shown. A fresh kind gets a real group slot.
        search.registerSource({
          kind: 'help',
          label: 'Help',
          provider: function () {
            return [{
              id: 'tour:onboarding',
              label: 'Show tutorial',
              sublabel: 'Replay the onboarding tour',
              haystack: 'show tutorial tour onboarding walkthrough guide help intro',
              weight: 2,
              action: function () { NPH.ui.tour.startOnboarding(); },
            }];
          },
        });
      });

      var done = null;
      try { done = localStorage.getItem(DONE_KEY); } catch (e) {}
      if (done) return;
      // Let the bar and panels settle before dimming the page.
      setTimeout(function () { NPH.ui.tour.startOnboarding(); }, 1500);
    });
  }
})();
