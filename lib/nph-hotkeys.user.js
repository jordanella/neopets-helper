// ==UserScript==
// @name         Neopets Helper — Hotkeys
// @namespace    neopets-helper
// @version      1.0.0
// @description  Centralised hotkey registry + dispatcher. Modules declare hotkeys; the lib parses, gates by module-enabled state, and dispatches.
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

  initHotkeys(window.NPH);

  function initHotkeys(NPH) {
    if (!NPH) { console.warn('[NPH Hotkeys] NPH not loaded — bailing'); return; }

    // ─── Registry ────────────────────────────────────────────────────────────
    // Key = registration id (e.g. 'sdb-tracker.openBrowser').
    // Value = the full registration object as passed to register().
    var registry = new Map();

    // ─── Storage ─────────────────────────────────────────────────────────────
    // User-overridden bindings live on settings.hotkeyBindings:
    //   { [id]: 'Ctrl+K' }   — user override
    //   { [id]: null }       — explicitly disabled
    //   key absent           — use defaultBinding
    function getUserBinding(id) {
      var s = (NPH.core && NPH.core.getSettings) ? NPH.core.getSettings() : {};
      var hb = s && s.hotkeyBindings;
      if (!hb || !(id in hb)) return undefined; // no entry
      return hb[id]; // string or null
    }
    function setUserBinding(id, chord) {
      var s = (NPH.core && NPH.core.getSettings) ? NPH.core.getSettings() : {};
      var hb = Object.assign({}, s && s.hotkeyBindings);
      hb[id] = chord;
      NPH.core.setSetting('hotkeyBindings', hb);
    }
    function clearUserBinding(id) {
      var s = (NPH.core && NPH.core.getSettings) ? NPH.core.getSettings() : {};
      var hb = Object.assign({}, s && s.hotkeyBindings);
      if (!(id in hb)) return;
      delete hb[id];
      NPH.core.setSetting('hotkeyBindings', hb);
    }

    // Effective binding for a registration. Returns a canonical chord string
    // (e.g. "ctrl+k") or null if the action is unbound (either by absent
    // default or explicit user disable).
    function effectiveBinding(reg) {
      var override = getUserBinding(reg.id);
      if (override === null) return null; // explicit disable
      if (typeof override === 'string') return canonicaliseChord(override);
      return canonicaliseChord(reg.defaultBinding);
    }

    // ─── Chord parsing ──────────────────────────────────────────────────────
    // Adapted from the matcher in lib/nph-search.user.js. Modifiers are
    // case-insensitive and can appear in any order; the key segment is the
    // last `+`-separated token. Storage form: lowercase, modifiers in
    // ctrl→alt→shift→meta order, then key — e.g. "ctrl+shift+k".
    var MODIFIER_TOKENS = { ctrl: 'ctrl', control: 'ctrl', alt: 'alt', option: 'alt', opt: 'alt', shift: 'shift', meta: 'meta', cmd: 'meta', command: 'meta', win: 'meta', super: 'meta' };

    function parseChord(chord) {
      if (!chord) return null;
      var parts = String(chord).toLowerCase().split('+').map(function (s) { return s.trim(); }).filter(Boolean);
      if (parts.length === 0) return null;
      var key = parts.pop();
      var mods = { ctrl: false, alt: false, shift: false, meta: false };
      for (var i = 0; i < parts.length; i++) {
        var m = MODIFIER_TOKENS[parts[i]];
        if (!m) return null; // unknown modifier
        mods[m] = true;
      }
      return { mods: mods, key: key };
    }

    function canonicaliseChord(chord) {
      var p = parseChord(chord);
      if (!p) return null;
      var out = [];
      if (p.mods.ctrl)  out.push('ctrl');
      if (p.mods.alt)   out.push('alt');
      if (p.mods.shift) out.push('shift');
      if (p.mods.meta)  out.push('meta');
      out.push(p.key);
      return out.join('+');
    }

    // Build the canonical chord string for a keyboard event so we can do a
    // single Map lookup against the dispatch table. "ctrl" matches Ctrl OR
    // Meta (Cmd) so Mac users don't have to reconfigure — Ctrl-bound
    // hotkeys fire on either key. On macOS, Option+letter produces a
    // special character (Option+K → '˚') rather than the letter, so we
    // also derive a fallback key from e.code (KeyK / Digit5 / …) and emit
    // a second canonical chord for the dispatcher to try.
    function chordsFromEvent(e) {
      var key = (e.key || '').toLowerCase();
      var fromCode = null;
      if (e.code) {
        if (e.code.indexOf('Key') === 0) fromCode = e.code.slice(3).toLowerCase();
        else if (e.code.indexOf('Digit') === 0) fromCode = e.code.slice(5);
      }
      // Two flavours of the primary modifier — one treating Ctrl/Meta as
      // distinct (strict), one treating Ctrl as either (loose). The strict
      // form lets explicit "meta+x" bindings only fire on Cmd; the loose
      // form lets "ctrl+x" bindings fire on either.
      var keys = fromCode && fromCode !== key ? [key, fromCode] : [key];
      var primaryFlavours = [];
      if (e.ctrlKey && !e.metaKey) primaryFlavours.push('ctrl');
      if (!e.ctrlKey && e.metaKey) primaryFlavours.push('meta');
      if (e.ctrlKey && e.metaKey)  primaryFlavours.push('ctrl', 'meta');
      if (!e.ctrlKey && !e.metaKey) primaryFlavours.push(null);
      // For "loose" matching, treat Ctrl-only and Meta-only events as
      // matching either "ctrl" or "meta" bindings of equivalent shape.
      // The dispatcher tries each in turn.
      var out = [];
      for (var pf = 0; pf < primaryFlavours.length; pf++) {
        var primary = primaryFlavours[pf];
        for (var ki = 0; ki < keys.length; ki++) {
          var k = keys[ki];
          if (!k) continue;
          var parts = [];
          if (primary === 'ctrl') parts.push('ctrl');
          if (e.altKey) parts.push('alt');
          if (e.shiftKey) parts.push('shift');
          if (primary === 'meta') parts.push('meta');
          parts.push(k);
          out.push(parts.join('+'));
          // Also produce the loose ctrl-matches-meta form: if the user
          // pressed Cmd (meta), also try "ctrl+x" lookup so a "ctrl+k"
          // binding fires on Mac without rebinding.
          if (primary === 'meta') {
            var loose = [];
            loose.push('ctrl');
            if (e.altKey) loose.push('alt');
            if (e.shiftKey) loose.push('shift');
            loose.push(k);
            out.push(loose.join('+'));
          }
        }
      }
      return out;
    }

    // ─── Editable-target guard ──────────────────────────────────────────────
    // Default behaviour: hotkeys don't fire when focus is in an editable
    // element (input, textarea, select, contentEditable). Each registration
    // can opt into firing-everywhere via allowInInputs: true (used by Escape-
    // style global escapes that always need to work).
    function isEditableTarget(target) {
      if (!target) return false;
      var tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (target.isContentEditable) return true;
      return false;
    }

    // ─── Dispatch ───────────────────────────────────────────────────────────
    // Single document keydown listener — every keypress walks one Map lookup
    // per canonical-chord variant the event could match. Cost is well under
    // a microsecond per keypress; the listener is installed once at lib init
    // and never removed.
    function dispatch(e) {
      // Modifier-only events (the user just pressed Ctrl with no other key)
      // can't match anything — bail fast.
      var key = (e.key || '').toLowerCase();
      if (key === 'control' || key === 'alt' || key === 'shift' || key === 'meta') return;

      // Build the index keyed by canonical chord. We rebuild on each
      // dispatch rather than caching — registrations are typically a few
      // dozen and binding lookups are O(1), so the map is cheap. If this
      // ever becomes hot, cache and invalidate on register/setBinding.
      var byChord = new Map();
      registry.forEach(function (reg) {
        var bind = effectiveBinding(reg);
        if (!bind) return;
        // Last-registered wins on collision; dispatch logs a conflict warning
        // via getConflicts() — surfaced in the settings UI.
        byChord.set(bind, reg);
      });

      var chords = chordsFromEvent(e);
      for (var i = 0; i < chords.length; i++) {
        var reg = byChord.get(chords[i]);
        if (!reg) continue;
        if (!isModuleActive(reg.module)) continue;
        if (!reg.allowInInputs && isEditableTarget(e.target)) continue;
        try {
          reg.handler(e);
        } catch (err) {
          console.error('[NPH Hotkeys] Handler for ' + reg.id + ' threw:', err);
        }
        e.preventDefault();
        return; // dispatch at most one handler per event
      }
    }

    function isModuleActive(moduleId) {
      if (!moduleId || moduleId === 'core') return true;
      if (typeof NPH.isModuleEnabled === 'function') return NPH.isModuleEnabled(moduleId);
      return true;
    }

    document.addEventListener('keydown', dispatch);

    // ─── Public API ──────────────────────────────────────────────────────────
    NPH.hotkeys = {
      register: function (def) {
        if (!def || !def.id) { console.warn('[NPH Hotkeys] register() needs an id'); return; }
        if (!def.module) { console.warn('[NPH Hotkeys] register() needs a module id ("core" for framework hotkeys)'); return; }
        if (typeof def.handler !== 'function') { console.warn('[NPH Hotkeys] register(' + def.id + ') needs a handler'); return; }
        if (registry.has(def.id)) {
          console.warn('[NPH Hotkeys] re-registering ' + def.id + ' — last wins');
        }
        registry.set(def.id, {
          id: def.id,
          module: def.module,
          // Display-only grouping in the settings tab. Defaults to module
          // id; modules can opt into a friendlier label ("SDB" vs
          // "sdb-tracker") or share a section across registrations.
          section: def.section || def.module,
          label: def.label || def.id,
          description: def.description || '',
          defaultBinding: def.defaultBinding || null,
          allowInInputs: !!def.allowInInputs,
          handler: def.handler,
        });
      },
      unregister: function (id) { registry.delete(id); },
      list: function () {
        // Snapshot for the settings UI. Within-section sort is by label here;
        // section ordering is the caller's responsibility because the
        // *display* label can differ from the section id (the settings tab
        // resolves module ids to manifest names before sorting).
        var out = [];
        registry.forEach(function (reg) {
          out.push({
            id: reg.id,
            module: reg.module,
            section: reg.section,
            label: reg.label,
            description: reg.description,
            defaultBinding: canonicaliseChord(reg.defaultBinding),
            userBinding: getUserBinding(reg.id),
            effectiveBinding: effectiveBinding(reg),
            allowInInputs: reg.allowInInputs,
          });
        });
        out.sort(function (a, b) { return a.label.localeCompare(b.label); });
        return out;
      },
      getBinding: function (id) {
        var reg = registry.get(id);
        return reg ? effectiveBinding(reg) : null;
      },
      setBinding: function (id, chord) {
        var canonical = canonicaliseChord(chord);
        if (!canonical) {
          console.warn('[NPH Hotkeys] setBinding(' + id + ', ' + chord + ') — unparsable chord');
          return false;
        }
        setUserBinding(id, canonical);
        return true;
      },
      clearBinding: function (id) { clearUserBinding(id); },
      disable: function (id) { setUserBinding(id, null); },
      // Detect conflicts: any two enabled registrations resolving to the same
      // canonical chord. Used by the settings UI to flag rows.
      getConflicts: function () {
        var byChord = {};
        registry.forEach(function (reg) {
          if (!isModuleActive(reg.module)) return;
          var bind = effectiveBinding(reg);
          if (!bind) return;
          (byChord[bind] = byChord[bind] || []).push(reg.id);
        });
        var conflicts = {};
        for (var chord in byChord) {
          if (byChord[chord].length > 1) {
            for (var i = 0; i < byChord[chord].length; i++) {
              conflicts[byChord[chord][i]] = byChord[chord];
            }
          }
        }
        return conflicts;
      },
      // Expose the parser + canonicaliser for the settings UI's record-key
      // input (which needs to convert a captured KeyboardEvent into a
      // canonical chord string).
      canonicaliseChord: canonicaliseChord,
      chordFromEvent: function (e) {
        var chords = chordsFromEvent(e);
        return chords[0] || null;
      },
    };

    // ─── Settings Tab ────────────────────────────────────────────────────────
    // Lists every registered hotkey grouped by module, with an editable
    // record-key input per row. Clicking the input focuses it into "press a
    // key" mode; the next keydown captures the chord. Backspace clears,
    // Escape cancels without changing. The Reset button reverts to the
    // registration's defaultBinding.
    function injectStyles() {
      if (!NPH.ui || !NPH.ui.injectCSS) return;
      NPH.ui.injectCSS('nph-hotkeys-styles', [
        '.nph-hotkeys-empty { padding: 16px 20px; color: var(--nph-ui-text-dim); font-size: var(--nph-ui-fs-md); }',
        // Sticky filter row pinned to the top of the tab content area so
        // the search input stays reachable while scrolling through long
        // hotkey lists. Background fills behind it so scrolled rows don\'t
        // peek through. Mirrors the Appearance tab\'s sticky preset bar.
        '.nph-hotkeys-toolbar {',
        '  position: sticky; top: 0; z-index: 5;',
        '  padding: 8px 20px;',
        '  background: var(--nph-ui-bg);',
        '  border-bottom: 1px solid var(--nph-ui-separator);',
        '}',
        '.nph-hotkeys-search { width: 100%; }',
        '.nph-hotkeys-group-title { padding: 8px 20px 4px; color: var(--nph-ui-text-muted); }',
        '.nph-hotkey-row {',
        '  display: flex; align-items: center; gap: 8px;',
        '  padding: 6px 20px;',
        '  border-bottom: 1px solid var(--nph-ui-separator);',
        '}',
        '.nph-hotkey-row:last-child { border-bottom: none; }',
        '.nph-hotkey-label-stack { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }',
        '.nph-hotkey-label { color: var(--nph-ui-text); font-size: var(--nph-ui-fs-md); }',
        '.nph-hotkey-hint { color: var(--nph-ui-text-dim); font-size: var(--nph-ui-fs-xs); line-height: 1.3; }',
        '.nph-hotkey-input {',
        '  flex: 0 0 160px;',
        '  font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;',
        '  font-size: var(--nph-ui-fs-sm);',
        '  text-align: center; cursor: pointer;',
        '}',
        '.nph-hotkey-input.is-capturing {',
        '  border-color: var(--nph-ui-text);',
        '  background: var(--nph-ui-bg-hover);',
        '}',
        '.nph-hotkey-input.is-unbound { color: var(--nph-ui-text-dim); font-style: italic; }',
        '.nph-hotkey-input.is-conflict { border-color: var(--nph-ui-color-error); }',
        '.nph-hotkey-conflict {',
        '  color: var(--nph-ui-color-error); font-size: var(--nph-ui-fs-xs);',
        '  font-weight: 600;',
        '}',
      ].join('\n'));
    }

    // Resolve a section id to its display label. The library defaults the
    // section to the module id when a module doesn't opt in; this helper
    // upgrades that to the friendly module name pulled from the
    // `nph:module:<id>` manifest. Explicit non-module section strings
    // (e.g. `section: 'Tools'`) pass through unchanged. The reserved
    // 'core' bucket is special-cased so framework hotkeys read as "Core"
    // instead of the raw key.
    function resolveSectionLabel(sectionId) {
      if (sectionId === 'core') return 'Core';
      try {
        var raw = localStorage.getItem('nph:module:' + sectionId);
        if (raw) {
          var manifest = JSON.parse(raw);
          if (manifest && manifest.name) return manifest.name;
        }
      } catch (e) { /* fall through to raw id */ }
      return sectionId;
    }

    function formatChordDisplay(chord) {
      if (!chord) return 'Unbound';
      // Prettify: title-case each part, join with " + "
      return chord.split('+').map(function (p) {
        if (p === 'ctrl') return 'Ctrl';
        if (p === 'alt') return 'Alt';
        if (p === 'shift') return 'Shift';
        if (p === 'meta') return 'Cmd';
        if (p.length === 1) return p.toUpperCase();
        return p.charAt(0).toUpperCase() + p.slice(1);
      }).join(' + ');
    }

    function renderTab(container) {
      injectStyles();
      var entries = NPH.hotkeys.list();
      if (entries.length === 0) {
        container.innerHTML = '<div class="nph-hotkeys-empty">No hotkeys registered yet. Modules declare hotkeys via NPH.hotkeys.register() — they appear here once registered.</div>';
        return;
      }
      var conflicts = NPH.hotkeys.getConflicts();
      // Group by section. Default section = module id; modules can opt into
      // a friendlier label via the `section` field on register().
      var groups = {};
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        (groups[e.section] = groups[e.section] || []).push(e);
      }
      // Section order: Core pinned to the top (it's the framework's own
      // hotkeys and always belongs at the head of the list), then everything
      // else alphabetised by its *resolved* display label — so a module that
      // shows up as "Safety Deposit Box" sorts at S, not at 's' for the raw
      // 'sdb-tracker' id.
      var sectionIds = Object.keys(groups).sort(function (a, b) {
        if (a === 'core') return -1;
        if (b === 'core') return 1;
        return resolveSectionLabel(a).localeCompare(resolveSectionLabel(b));
      });
      // Sticky filter row + scrollable list. The filter matches case-
      // insensitively across the rendered label, description, section
      // display label, and the canonical/pretty binding string — i.e.
      // typing "ctrl+k" or just "open" both narrow the list.
      var html = '<div class="nph-hotkeys-toolbar">'
        + '<input type="text" class="nph-ui-input nph-hotkeys-search"'
        + ' placeholder="Filter hotkeys…" data-hotkeys-search>'
        + '</div>';
      for (var mi = 0; mi < sectionIds.length; mi++) {
        var sid = sectionIds[mi];
        var sectionLabel = resolveSectionLabel(sid);
        html += '<div class="nph-hotkeys-group" data-section="' + escapeAttr(sid) + '">';
        html += '<div class="nph-hotkeys-group-title nph-ui-heading">' + escapeHtml(sectionLabel) + '</div>';
        var rows = groups[sid];
        for (var ri = 0; ri < rows.length; ri++) {
          var row = rows[ri];
          var inConflict = !!conflicts[row.id];
          var displayVal = formatChordDisplay(row.effectiveBinding);
          var inputClass = 'nph-ui-input nph-hotkey-input'
            + (row.effectiveBinding ? '' : ' is-unbound')
            + (inConflict ? ' is-conflict' : '');
          // Pre-compute the searchable haystack so the input handler can do
          // a single indexOf per row instead of re-stringing on every
          // keystroke. Lowercased once at render.
          var haystack = (row.label + ' ' + (row.description || '') + ' '
            + sectionLabel + ' ' + (row.effectiveBinding || '') + ' '
            + displayVal).toLowerCase();
          html += '<div class="nph-hotkey-row" data-hotkey-id="' + escapeAttr(row.id)
            + '" data-haystack="' + escapeAttr(haystack) + '">'
            + '<div class="nph-hotkey-label-stack">'
            + '<span class="nph-hotkey-label">' + escapeHtml(row.label) + '</span>'
            + (row.description ? '<span class="nph-hotkey-hint">' + escapeHtml(row.description) + '</span>' : '')
            + (inConflict ? '<span class="nph-hotkey-conflict">Conflicts with: '
                + escapeHtml(conflicts[row.id].filter(function (x) { return x !== row.id; }).join(', '))
                + '</span>' : '')
            + '</div>'
            + '<input type="text" readonly value="' + escapeAttr(displayVal) + '" class="' + inputClass + '" data-hotkey-input>'
            + '<button class="nph-ui-btn nph-ui-btn-sm" data-hotkey-action="reset" title="Reset to default">↺</button>'
            + '<button class="nph-ui-btn nph-ui-btn-sm nph-ui-btn-danger" data-hotkey-action="disable" title="Disable this hotkey">×</button>'
            + '</div>';
        }
        html += '</div>'; // .nph-hotkeys-group
      }
      container.innerHTML = html;
    }

    function bindTab(container) {
      // Live filter — case-insensitive substring match against the haystack
      // each row pre-computed at render. Empty input shows everything;
      // sections whose rows are all hidden collapse so the heading doesn't
      // float alone.
      var searchInput = container.querySelector('[data-hotkeys-search]');
      if (searchInput) {
        var applyFilter = function () {
          var q = (searchInput.value || '').trim().toLowerCase();
          var groups = container.querySelectorAll('.nph-hotkeys-group');
          groups.forEach(function (group) {
            var visibleCount = 0;
            group.querySelectorAll('.nph-hotkey-row').forEach(function (row) {
              var match = !q || (row.dataset.haystack || '').indexOf(q) !== -1;
              row.style.display = match ? '' : 'none';
              if (match) visibleCount++;
            });
            group.style.display = visibleCount > 0 ? '' : 'none';
          });
        };
        searchInput.addEventListener('input', applyFilter);
      }

      container.querySelectorAll('.nph-hotkey-row').forEach(function (row) {
        var id = row.dataset.hotkeyId;
        var input = row.querySelector('[data-hotkey-input]');
        var capturing = false;

        function refreshDisplay() {
          var bind = NPH.hotkeys.getBinding(id);
          input.value = formatChordDisplay(bind);
          input.classList.toggle('is-unbound', !bind);
        }

        input.addEventListener('focus', function () {
          capturing = true;
          input.classList.add('is-capturing');
          input.value = 'Press a key…';
        });
        input.addEventListener('blur', function () {
          if (capturing) {
            capturing = false;
            input.classList.remove('is-capturing');
            refreshDisplay();
          }
        });
        input.addEventListener('keydown', function (e) {
          if (!capturing) return;
          // Escape cancels capture.
          if (e.key === 'Escape') {
            e.preventDefault();
            input.blur();
            return;
          }
          // Backspace clears the binding (sets to explicit null).
          if (e.key === 'Backspace' || e.key === 'Delete') {
            e.preventDefault();
            NPH.hotkeys.disable(id);
            input.blur();
            // Full re-render so the conflict state across other rows
            // refreshes if this binding had been in conflict.
            if (NPH.core && NPH.core.requestRenderSettings) NPH.core.requestRenderSettings();
            return;
          }
          // Modifier-only keypresses don't count — wait for the key.
          var key = (e.key || '').toLowerCase();
          if (key === 'control' || key === 'alt' || key === 'shift' || key === 'meta') return;
          e.preventDefault();
          var chord = NPH.hotkeys.chordFromEvent(e);
          if (chord) NPH.hotkeys.setBinding(id, chord);
          input.blur();
          if (NPH.core && NPH.core.requestRenderSettings) NPH.core.requestRenderSettings();
        });

        var resetBtn = row.querySelector('[data-hotkey-action="reset"]');
        if (resetBtn) resetBtn.addEventListener('click', function () {
          NPH.hotkeys.clearBinding(id);
          if (NPH.core && NPH.core.requestRenderSettings) NPH.core.requestRenderSettings();
        });
        var disableBtn = row.querySelector('[data-hotkey-action="disable"]');
        if (disableBtn) disableBtn.addEventListener('click', function () {
          NPH.hotkeys.disable(id);
          if (NPH.core && NPH.core.requestRenderSettings) NPH.core.requestRenderSettings();
        });
      });
    }

    function escapeHtml(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[c];
      });
    }
    function escapeAttr(s) { return escapeHtml(s); }

    if (typeof NPH.registerSettingsTab === 'function') {
      NPH.registerSettingsTab({
        id: 'hotkeys',
        label: 'Hotkeys',
        order: 200,
        render: renderTab,
        bind: bindTab,
      });
    } else {
      // nph-core hasn't loaded yet — defer until it has. The bundle order
      // should make this unreachable, but the standalone load path needs it.
      window.addEventListener('nph:core-ready', function () {
        if (typeof NPH.registerSettingsTab === 'function') {
          NPH.registerSettingsTab({ id: 'hotkeys', label: 'Hotkeys', order: 200, render: renderTab, bind: bindTab });
        }
      }, { once: true });
    }
  }
})();
