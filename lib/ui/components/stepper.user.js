// ==UserScript==
// @name         Neopets Helper — Stepper
// @namespace    neopets-helper
// @version      1.0.0
// @description  Numeric stepper component (NPH.ui.stepperHTML + bindSteppers). Clamped number input with optional −/+ buttons, unit suffix, keyboard ↑/↓ stepping, and hidden native spinners; consumed by SDB bulk qty and the settings var editor.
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

  initStepper(window.NPH);

  function initStepper(NPH) {

    // ─── Setup ───────────────────────────────────────────────────────────────
    if (!NPH || !NPH.ui) {
      console.warn('[NPH UI Stepper] NPH.ui not loaded — bailing');
      return;
    }

    // ─── Helpers ─────────────────────────────────────────────────────────────
    // Normalize a raw value to a finite number, falling back to `fallback`
    // when the parse fails. Never returns NaN.
    function toNum(raw, fallback) {
      var n = parseFloat(raw);
      return isFinite(n) ? n : fallback;
    }

    // Clamp `n` into [min, max] when those bounds are finite.
    function clamp(n, min, max) {
      if (isFinite(min) && n < min) n = min;
      if (isFinite(max) && n > max) n = max;
      return n;
    }

    // Snap to the nearest step from `min` (when finite), keeping the result
    // within bounds. Used after button/keyboard steps and on commit.
    function snap(n, min, step) {
      if (!isFinite(step) || step <= 0) return n;
      var base = isFinite(min) ? min : 0;
      var k = Math.round((n - base) / step);
      var snapped = base + k * step;
      // Avoid float dust (e.g. 0.30000000000000004) for typical px/int steps.
      return parseFloat(snapped.toFixed(6));
    }

    // ─── Stepper CSS ─────────────────────────────────────────────────────────
    // Segmented control built from the shared BUTTON tokens (not the input
    // tokens) so it matches a `.nph-ui-btn-group`: thick `--nph-ui-btn-border`
    // outline + hard tactile drop (`0 btn-shadow-y 0 btn-shadow-color`) around
    // the whole group, internal dividers in the same border, outer corners only.
    // The −/+ buttons take the active-button fill (`--nph-ui-window-header-bg/fg`)
    // so they read like `.is-active` buttons; the input is the middle segment.
    // Reset text-align so the legacy Neopets `BODY { text-align: center }`
    // cascade can't shove things around. Native spinners are hidden
    // unconditionally (Firefox textfield + WebKit pseudo removal).
    var STEPPER_CSS = ''
      + '.nph-ui-stepper {'
      + '  display: inline-flex; align-items: center; gap: 5px;'
      + '  text-align: left; flex-shrink: 0;'
      + '}'
      // The joined group owns the thick outline, radius and tactile drop.
      + '.nph-ui-stepper-group {'
      + '  display: inline-flex; align-items: stretch; overflow: hidden;'
      + '  border: var(--nph-ui-btn-border-width) solid var(--nph-ui-btn-border);'
      + '  border-radius: var(--nph-ui-btn-radius);'
      + '  box-shadow: 0 var(--nph-ui-btn-shadow-y) 0 var(--nph-ui-btn-shadow-color);'
      + '}'
      // Input is the middle segment — its own bg, borderless (group + dividers
      // provide the frame). Selector is scoped under .nph-ui-stepper to out-rank
      // any global `input[type=number]` rule so text-align:center sticks.
      + '.nph-ui-stepper .nph-ui-stepper-input {'
      + '  width: 48px; padding: 1px 4px; box-sizing: border-box;'
      + '  background: var(--nph-ui-input-bg);'
      + '  color: var(--nph-ui-input-fg);'
      + '  border: 0; border-radius: 0; outline: none;'
      + '  font-size: var(--nph-ui-fs-sm);'
      + '  font-variant-numeric: tabular-nums;'
      + '  text-align: center;'
      + '  -moz-appearance: textfield;' // hide Firefox spinners — we step ourselves
      + '}'
      + '.nph-ui-stepper-input:focus { outline: none; }'
      // Hide native step controls on the number input — keyboard + −/+ replace them.
      + '.nph-ui-stepper-input::-webkit-outer-spin-button,'
      + '.nph-ui-stepper-input::-webkit-inner-spin-button {'
      + '  -webkit-appearance: none; margin: 0;'
      + '}'
      // Buttons take the active-button (header) fill and stretch to group height;
      // a thick divider in the button border separates each from the input.
      + '.nph-ui-stepper-btn {'
      + '  flex: 0 0 auto; width: 20px; padding: 0;'
      + '  font: 600 13px/1 inherit; cursor: pointer; user-select: none;'
      + '  background: var(--nph-ui-window-header-bg);'
      + '  color: var(--nph-ui-window-header-fg);'
      + '  border: 0; border-radius: 0;'
      + '  display: inline-flex; align-items: center; justify-content: center;'
      + '}'
      + '.nph-ui-stepper-btn[data-stepper-dec] {'
      + '  border-right: var(--nph-ui-btn-border-width) solid var(--nph-ui-btn-border);'
      + '}'
      + '.nph-ui-stepper-btn[data-stepper-inc] {'
      + '  border-left: var(--nph-ui-btn-border-width) solid var(--nph-ui-btn-border);'
      + '}'
      + '.nph-ui-stepper-btn:hover:not(:disabled) { filter: brightness(1.1); }'
      + '.nph-ui-stepper-btn:disabled { opacity: .3; cursor: not-allowed; }'
      + '.nph-ui-stepper-unit {'
      + '  font-size: var(--nph-ui-fs-xs); color: var(--nph-ui-text-dim);'
      + '  text-transform: lowercase;'
      + '}';

    if (NPH.ui.injectCSS) NPH.ui.injectCSS('nph-ui-stepper-styles', STEPPER_CSS);

    // ─── NPH.ui.stepperHTML(opts) — HTML string ──────────────────────────────
    // Returns a `.nph-ui-stepper` wrapper around a clamped number input.
    //
    // opts:
    //   id:          string — value passed through as the input's data-stepper
    //                attribute; bindSteppers reports it back in onChange.
    //   value:       number — initial value (clamped to [min,max] / snapped).
    //   min, max:    number — bounds (optional; omit for unbounded on that side).
    //   step:        number — increment for buttons + keyboard (default 1).
    //   unit:        string — optional suffix label (e.g. 'px'); rendered after
    //                the input as a muted span and stamped on data-unit so the
    //                consumer can re-attach it when reading the value.
    //   showButtons: bool   — render −/+ buttons (default true).
    //   width:       number — optional px width override for the input.
    //   dataset:     object — extra { 'data-foo': 'bar' } attrs on the input.
    //   ariaLabel:   string — accessible name for the input.
    NPH.ui.stepperHTML = function (opts) {
      opts = opts || {};
      var min = opts.min;
      var max = opts.max;
      var step = isFinite(opts.step) && opts.step > 0 ? opts.step : 1;
      var showButtons = opts.showButtons !== false;

      // Normalize the seed value: number → clamp → snap → never NaN.
      var fallback = isFinite(min) ? min : 0;
      var val = clamp(snap(toNum(opts.value, fallback), min, step), min, max);

      var attrs = ''
        + ' class="nph-ui-stepper-input"'
        + ' type="number"'
        + ' value="' + val + '"'
        + ' data-stepper="' + (opts.id || '') + '"';
      if (isFinite(min)) attrs += ' min="' + min + '"';
      if (isFinite(max)) attrs += ' max="' + max + '"';
      attrs += ' step="' + step + '"';
      if (opts.unit) attrs += ' data-unit="' + opts.unit + '"';
      if (opts.ariaLabel) attrs += ' aria-label="' + opts.ariaLabel + '"';
      var styleParts = [];
      if (isFinite(opts.width)) styleParts.push('width:' + opts.width + 'px');
      if (styleParts.length) attrs += ' style="' + styleParts.join(';') + '"';
      if (opts.dataset) {
        for (var key in opts.dataset) {
          if (Object.prototype.hasOwnProperty.call(opts.dataset, key)) {
            attrs += ' ' + key + '="' + opts.dataset[key] + '"';
          }
        }
      }

      var decDisabled = isFinite(min) && val <= min ? ' disabled' : '';
      var incDisabled = isFinite(max) && val >= max ? ' disabled' : '';

      var html = '<span class="nph-ui-stepper">';
      html += '<span class="nph-ui-stepper-group">';
      if (showButtons) {
        html += '<button type="button" class="nph-ui-stepper-btn" data-stepper-dec'
          + decDisabled + ' aria-label="Decrease" tabindex="-1">−</button>';
      }
      html += '<input' + attrs + '>';
      if (showButtons) {
        html += '<button type="button" class="nph-ui-stepper-btn" data-stepper-inc'
          + incDisabled + ' aria-label="Increase" tabindex="-1">+</button>';
      }
      html += '</span>'; // .nph-ui-stepper-group
      if (opts.unit) {
        html += '<span class="nph-ui-stepper-unit">' + opts.unit + '</span>';
      }
      html += '</span>';
      return html;
    };

    // ─── NPH.ui.bindSteppers(container, onChange) ────────────────────────────
    // Wires every `.nph-ui-stepper` inside `container`:
    //   • −/+ buttons step by `step`, clamped to [min,max].
    //   • ↑/↓ keys step; Enter commits (clamp + snap).
    //   • blur clamps + snaps; empty → min (or 0 when unbounded).
    //   • button disabled state stays in sync at the bounds.
    // onChange(id, value, inputEl) fires after every committed change with the
    // normalized numeric value (never NaN). `id` is the input's data-stepper.
    NPH.ui.bindSteppers = function (container, onChange) {
      if (!container) return;
      container.querySelectorAll('.nph-ui-stepper').forEach(function (wrap) {
        var input = wrap.querySelector('.nph-ui-stepper-input');
        if (!input || input.dataset.stepperBound === '1') return;
        input.dataset.stepperBound = '1';

        var dec = wrap.querySelector('[data-stepper-dec]');
        var inc = wrap.querySelector('[data-stepper-inc]');

        function bounds() {
          return {
            min: input.min === '' ? NaN : parseFloat(input.min),
            max: input.max === '' ? NaN : parseFloat(input.max),
            step: (function () {
              var s = parseFloat(input.step);
              return isFinite(s) && s > 0 ? s : 1;
            })(),
          };
        }

        function syncButtons(val) {
          var b = bounds();
          if (dec) dec.disabled = isFinite(b.min) && val <= b.min;
          if (inc) inc.disabled = isFinite(b.max) && val >= b.max;
        }

        // Commit a numeric value: clamp → snap → write back → sync → notify.
        function commit(n) {
          var b = bounds();
          var val = clamp(snap(n, b.min, b.step), b.min, b.max);
          if (!isFinite(val)) val = isFinite(b.min) ? b.min : 0;
          if (String(val) !== input.value) input.value = String(val);
          syncButtons(val);
          if (onChange) onChange(input.dataset.stepper || '', val, input);
          return val;
        }

        function fallbackVal() {
          var b = bounds();
          return isFinite(b.min) ? b.min : 0;
        }

        // Read the input's current value as a number, falling back to min/0.
        function read() {
          var raw = input.value;
          if (raw === '' || raw == null) return fallbackVal();
          return toNum(raw, fallbackVal());
        }

        function stepBy(dir) {
          var b = bounds();
          commit(read() + dir * b.step);
        }

        if (dec) dec.addEventListener('click', function () { stepBy(-1); });
        if (inc) inc.addEventListener('click', function () { stepBy(1); });

        // Live input: re-clamp only when the typed value exceeds the bounds so
        // we don't fight the caret mid-keystroke; always notify with the
        // normalized value and keep buttons in sync.
        input.addEventListener('input', function () {
          var b = bounds();
          var raw = input.value;
          // Allow an empty field mid-edit without forcing a value in; report
          // the fallback so consumers stay consistent, but leave the box blank.
          if (raw === '' || raw == null) {
            syncButtons(fallbackVal());
            if (onChange) onChange(input.dataset.stepper || '', fallbackVal(), input);
            return;
          }
          var n = toNum(raw, NaN);
          if (!isFinite(n)) return; // partial input (e.g. '-') — wait
          var clamped = clamp(n, b.min, b.max);
          if (clamped !== n) input.value = String(clamped);
          syncButtons(clamped);
          if (onChange) onChange(input.dataset.stepper || '', clamped, input);
        });

        input.addEventListener('keydown', function (e) {
          if (e.key === 'ArrowUp') { e.preventDefault(); stepBy(1); }
          else if (e.key === 'ArrowDown') { e.preventDefault(); stepBy(-1); }
          else if (e.key === 'Enter') { e.preventDefault(); commit(read()); }
        });

        input.addEventListener('blur', function () {
          commit(read());
        });

        syncButtons(read());
      });
    };

    // ─── NPH.ui.syncStepper(input) ───────────────────────────────────────────
    // Re-evaluate a stepper's −/+ disabled state against the input's CURRENT
    // value + min/max. Use after changing input.value programmatically (e.g. a
    // settings "reset to default" that bypasses the input's own events) so a
    // button that was disabled at a limit is re-enabled when the new value
    // isn't at that limit — and vice-versa.
    NPH.ui.syncStepper = function (input) {
      if (!input) return;
      var wrap = input.closest('.nph-ui-stepper') || input.parentNode;
      if (!wrap) return;
      var dec = wrap.querySelector('[data-stepper-dec]');
      var inc = wrap.querySelector('[data-stepper-inc]');
      var min = input.min === '' ? NaN : parseFloat(input.min);
      var max = input.max === '' ? NaN : parseFloat(input.max);
      var val = parseFloat(input.value);
      if (!isFinite(val)) return;
      if (dec) dec.disabled = isFinite(min) && val <= min;
      if (inc) inc.disabled = isFinite(max) && val >= max;
    };

  } // end initStepper

})();
