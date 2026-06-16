// ==UserScript==
// @name         Neopets Helper — UI
// @namespace    neopets-helper
// @version      1.0.0
// @description  UI components, theme base, shared CSS, and settings rendering for NPH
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

  initUI(window.NPH);

  function initUI(NPH) {

  // ─── Theme Base (shared rendering infrastructure for all themes) ──────────

  const TB = NPH.themeBase || {};
  NPH.themeBase = TB;

  // ── Constants ──

  // Each preset declares ONLY the vars it differs on from the baseline
  // defaults (defined in palette.user.js :root). When applied, the resolver
  // walks the extends chain root → leaf and produces a flat diff; applyTheme
  // sets just those inline on :root, so unchanged vars fall through the
  // cascade to the palette baseline. An empty `vars` is the baseline itself.
  // Built-in presets. `builtin: true` marks them as ship-with-the-script
  // and locks them from in-place "Update" edits — the user can still
  // Save-as-new from a builtin's current customisation. IDs are kept stable
  // (`light`, `dark-large`) for backwards compatibility with persisted
  // settings.theme values from before the rebrand.
  TB.PRESETS = {
    light: {
      label: 'Default',
      builtin: true,
      themeAware: true,
      vars: {}
    },
    'dark-large': {
      label: 'Default - Larger Text',
      builtin: true,
      themeAware: true,
      vars: {
        '--nph-ui-fs-xxs': '11px',
        '--nph-ui-fs-xs':  '12px',
        '--nph-ui-fs-sm':  '13px',
        '--nph-ui-fs-md':  '14px',
        '--nph-ui-fs-lg':  '15px',
        '--nph-ui-fs-xl':  '16px',
        '--nph-ui-fs-2xl': '17px',
        '--nph-ui-fs-3xl': '18px',
        '--nph-ui-fs-4xl': '20px',
      }
    },
  };
  TB.THEMES = TB.PRESETS;

  // Baseline defaults — must mirror palette.user.js :root for the same keys.
  // Used by resolvePresetVars to compute the "effective" var set for UI
  // display (settings customizer placeholders, reset-to-default behavior).
  // applyTheme itself does NOT consume this — it only sets preset diffs,
  // letting the palette stylesheet provide unchanged vars via the cascade.
  TB.BASELINE = {
    '--nph-ui-bg':            '#f8f8f8',
    '--nph-ui-bg-hover':      '#f2f2f2',
    '--nph-ui-border':        '#ccc',
    '--nph-ui-text':          '#333',
    '--nph-ui-text-hover':    '#111',
    '--nph-ui-text-muted':    '#777',
    '--nph-ui-text-dim':      '#999',
    '--nph-ui-color-success': '#3a3',
    '--nph-ui-color-info':    '#3498db',
    '--nph-ui-color-warning': '#c90',
    '--nph-ui-color-error':   '#c53030',
    '--nph-ui-color-neutral': '#d0d0d0',
    '--nph-ui-separator':     '#ddd',
    '--nph-ui-shadow':        'rgba(0,0,0,.15)',
    '--nph-ui-checkbox':      '#0078d4',
    '--nph-ui-radius':        '10px',
    '--nph-ui-radius-md':     '6px',
    '--nph-ui-radius-sm':     '4px',
    '--nph-ui-fs-xxs':     '9px',
    '--nph-ui-fs-xs':      '10px',
    '--nph-ui-fs-sm':      '11px',
    '--nph-ui-fs-md':      '12px',
    '--nph-ui-fs-lg':      '13px',
    '--nph-ui-fs-xl':      '14px',
    '--nph-ui-fs-2xl':     '15px',
    '--nph-ui-fs-3xl':     '16px',
    '--nph-ui-fs-4xl':     '18px',
  };

  // ── User-defined presets ─────────────────────────────────────────────────
  // Stored as { [id]: { label, vars } } in localStorage. Built-ins live in
  // TB.PRESETS (in code, can't be removed); user presets are mutable from
  // the Save / Update / Delete actions in the Appearance tab.
  TB.USER_PRESETS_KEY = 'nph:user-presets';
  TB.loadUserPresets = function () {
    try {
      var raw = localStorage.getItem(TB.USER_PRESETS_KEY);
      return raw ? (JSON.parse(raw) || {}) : {};
    } catch (e) {
      return {};
    }
  };
  TB.saveUserPresets = function (presets) {
    try { localStorage.setItem(TB.USER_PRESETS_KEY, JSON.stringify(presets || {})); }
    catch (e) {}
  };

  // Unified lookup — built-in wins on id collision (built-ins ship with the
  // script and can't be shadowed by a user preset of the same id).
  TB.getPreset = function (id) {
    if (TB.PRESETS[id]) return TB.PRESETS[id];
    return TB.loadUserPresets()[id] || null;
  };

  // Ordered list for the preset dropdown: builtins first (in declaration
  // order), then user-defined sorted by label.
  TB.listAllPresets = function () {
    var out = [];
    for (var bid in TB.PRESETS) {
      out.push({ id: bid, label: TB.PRESETS[bid].label, builtin: true });
    }
    var user = TB.loadUserPresets();
    var userIds = Object.keys(user).sort(function (a, b) {
      return (user[a].label || a).localeCompare(user[b].label || b);
    });
    for (var i = 0; i < userIds.length; i++) {
      out.push({ id: userIds[i], label: user[userIds[i]].label || userIds[i], builtin: false });
    }
    return out;
  };

  // Snapshot the *effective* theme (active preset vars + user overrides)
  // as a diff from BASELINE. Stored presets only carry the keys that
  // actually differ from absolute default — so a future tweak to the
  // baseline doesn't lock saved presets into stale values for inherited
  // tokens. Used by both Save-as-new and Update.
  TB.snapshotDiffFromBaseline = function (presetId, overrides) {
    var presetVars = TB.resolvePresetDiffs(presetId);
    var effective = {};
    for (var k in presetVars) effective[k] = presetVars[k];
    if (overrides) {
      for (var ok in overrides) {
        if (overrides[ok]) effective[ok] = overrides[ok];
      }
    }
    var diff = {};
    for (var ek in effective) {
      if (TB.BASELINE[ek] !== effective[ek]) diff[ek] = effective[ek];
    }
    return diff;
  };

  // Save current customisation as a new user preset. Slug the label for the
  // id; disambiguate against existing built-ins and user presets. Returns
  // the new id (caller usually sets settings.theme to it and clears
  // varOverrides). `themeAware` is the effective auto-detect state at save
  // time — baked in so the preset's intended behaviour persists.
  TB.savePresetAs = function (label, presetId, overrides, themeAware) {
    var slug = String(label || 'preset').trim().toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    if (!slug) slug = 'preset';
    var user = TB.loadUserPresets();
    var id = slug;
    var n = 2;
    while (TB.PRESETS[id] || user[id]) {
      id = slug + '-' + n;
      n++;
    }
    user[id] = {
      label: String(label).trim(),
      themeAware: !!themeAware,
      vars: TB.snapshotDiffFromBaseline(presetId, overrides),
    };
    TB.saveUserPresets(user);
    return id;
  };

  // Overwrite an existing user preset in-place. Built-ins are protected —
  // returns false rather than clobbering. The id stays the same; vars +
  // themeAware are re-snapshotted from the current customisation.
  TB.updatePreset = function (id, presetId, overrides, themeAware) {
    if (TB.PRESETS[id]) return false;
    var user = TB.loadUserPresets();
    if (!user[id]) return false;
    user[id].vars = TB.snapshotDiffFromBaseline(presetId, overrides);
    user[id].themeAware = !!themeAware;
    TB.saveUserPresets(user);
    return true;
  };

  TB.deleteUserPreset = function (id) {
    if (TB.PRESETS[id]) return false;
    var user = TB.loadUserPresets();
    if (!user[id]) return false;
    delete user[id];
    TB.saveUserPresets(user);
    return true;
  };

  // Walk the extends chain root → leaf and merge ONLY the preset diffs.
  // applyTheme uses this — sets exactly these inline on :root, lets the
  // palette stylesheet provide everything else. Handles both built-in and
  // user-defined presets; user presets typically have no extends (they're
  // flat snapshots) but the chain walker tolerates that.
  TB.resolvePresetDiffs = function (presetId) {
    var chain = [];
    var seen = {};
    var userPresets = null; // lazy — only loaded if presetId isn't a builtin
    var cur = presetId;
    while (cur && !seen[cur]) {
      var p = TB.PRESETS[cur];
      if (!p) {
        if (!userPresets) userPresets = TB.loadUserPresets();
        p = userPresets[cur];
      }
      if (!p) break;
      seen[cur] = true;
      chain.push(p);
      cur = p.extends;
    }
    if (chain.length === 0) chain.push(TB.PRESETS.light);
    var merged = {};
    for (var i = chain.length - 1; i >= 0; i--) {
      var v = chain[i].vars || {};
      for (var k in v) merged[k] = v[k];
    }
    return merged;
  };

  // Effective var set = BASELINE merged with the preset's diffs. Used by
  // the settings UI to display "what would this var resolve to if I clear
  // my override?" — i.e. the baseline value, unless the preset overrides it.
  TB.resolvePresetVars = function (presetId) {
    var diffs = TB.resolvePresetDiffs(presetId);
    var merged = {};
    for (var k in TB.BASELINE) merged[k] = TB.BASELINE[k];
    for (var k2 in diffs) merged[k2] = diffs[k2];
    return merged;
  };

  // Most colour vars are driven by the preset + auto-detect cascade and
  // don't need a UI knob. The few exposed here are the ones users most often
  // disagree with (chrome bg / fg / border + the brand accent + the surface
  // body bg/text) — per-prop overrides cascade above auto-detect so a user
  // can keep auto-detect for everything else.
  // Size knobs are number steppers (min/max guards) so it's impossible to
  // accidentally land on 0 or 200 and lock yourself out of the customizer.
  TB.VAR_GROUPS = [
    { title: 'Theme', vars: [
      { prop: '--nph-ui-window-header-bg',      label: 'Theme background color', hint: 'Window titles, primary buttons, bar',           type: 'color' },
      { prop: '--nph-ui-window-header-fg',      label: 'Theme text color',       hint: 'Title labels, primary button text',             type: 'color' },
      { prop: '--nph-ui-window-header-pattern', label: 'Theme pattern overlay',  hint: 'Image URL layered over theme background',       type: 'url'   },
      { prop: '--nph-ui-window-border',         label: 'Theme border',           hint: 'Window borders, bar top, tab indicator',        type: 'color' },
    ]},
    { title: 'Font Size', vars: [
      { prop: '--nph-ui-fs-xxs', label: 'XXS', hint: 'Badge counters, tiny tags',         type: 'size', min: 6, max: 28, step: 1, unit: 'px' },
      { prop: '--nph-ui-fs-xs',  label: 'XS',  hint: 'Hints, very small labels',          type: 'size', min: 6, max: 28, step: 1, unit: 'px' },
      { prop: '--nph-ui-fs-sm',  label: 'SM',  hint: 'Inputs, captions, secondary text',  type: 'size', min: 7, max: 28, step: 1, unit: 'px' },
      { prop: '--nph-ui-fs-md',  label: 'MD',  hint: 'Body text, panel rows, menus',      type: 'size', min: 8, max: 28, step: 1, unit: 'px' },
      { prop: '--nph-ui-fs-lg',  label: 'LG',  hint: 'Primary buttons, tabs, h3',         type: 'size', min: 8, max: 30, step: 1, unit: 'px' },
      { prop: '--nph-ui-fs-xl',  label: 'XL',  hint: 'Emphasised text, brand, alert icons', type: 'size', min: 9, max: 32, step: 1, unit: 'px' },
      { prop: '--nph-ui-fs-2xl', label: '2XL', hint: 'Modal titles, section headings, h2', type: 'size', min: 10, max: 34, step: 1, unit: 'px' },
      { prop: '--nph-ui-fs-3xl', label: '3XL', hint: 'Display headings, search inputs',    type: 'size', min: 10, max: 36, step: 1, unit: 'px' },
      { prop: '--nph-ui-fs-4xl', label: '4XL', hint: 'Window titles, h1, large icons',     type: 'size', min: 12, max: 40, step: 1, unit: 'px' },
    ]},
    { title: 'Content', vars: [
      { prop: '--nph-ui-bg',          label: 'Content background',      hint: 'Panel / card / menu background',                type: 'color' },
      { prop: '--nph-ui-text',        label: 'Content text',            hint: 'Body text inside panels',                       type: 'color' },
      { prop: '--nph-ui-bg-hover',    label: 'Hover / card background', hint: 'Row hover, card surface, ghost button hover',   type: 'color' },
      { prop: '--nph-ui-border',      label: 'Content border',          hint: 'Panel / card / input borders and dividers',     type: 'color' },
      { prop: '--nph-ui-text-hover',  label: 'Emphasised text',         hint: 'Headings, hover state, override indicator',     type: 'color' },
      { prop: '--nph-ui-text-muted',  label: 'Muted text',              hint: 'Secondary labels, captions',                    type: 'color' },
      { prop: '--nph-ui-text-dim',    label: 'Dim text',                hint: 'Hints, placeholders, very subtle text',         type: 'color' },
    ]},
    { title: 'Status', vars: [
      { prop: '--nph-ui-color-success', label: 'Success',  hint: 'Available / ready / OK indicators',           type: 'color' },
      { prop: '--nph-ui-color-info',    label: 'Info',     hint: 'Informational / in-progress / link accents',  type: 'color' },
      { prop: '--nph-ui-color-warning', label: 'Warning',  hint: 'Cooldown / soon / non-blocking alerts',       type: 'color' },
      { prop: '--nph-ui-color-error',   label: 'Error',    hint: 'Failures, destructive actions, blocking alerts', type: 'color' },
      { prop: '--nph-ui-color-neutral', label: 'Neutral',  hint: 'Done / completed / no-signal indicators',     type: 'color' },
      { prop: '--nph-ui-checkbox',      label: 'Checkbox', hint: 'Native checkbox / switch accent colour',      type: 'color' },
    ]},
    { title: 'Layout', vars: [
      { prop: '--nph-ui-radius',    label: 'Border radius (lg)', hint: 'Windows, modals',       type: 'size', min: 0, max: 24, step: 1, unit: 'px' },
      { prop: '--nph-ui-radius-md', label: 'Border radius (md)', hint: 'Panels, cards',         type: 'size', min: 0, max: 20, step: 1, unit: 'px' },
      { prop: '--nph-ui-radius-sm', label: 'Border radius (sm)', hint: 'Buttons, inputs, tags', type: 'size', min: 0, max: 16, step: 1, unit: 'px' },
      { prop: '--nph-ui-shadow',    label: 'Box shadow',         hint: 'Free-form CSS shadow on cards / floating windows', type: 'text' },
    ]}
  ];

  // ─── Module appearance-var registry ───────────────────────────────────────
  // Lets a module surface its OWN CSS custom properties in the Appearance tab.
  // A registered group is the same shape as a VAR_GROUPS entry:
  //   NPH.ui.registerAppearanceVars('my-module', {
  //     title: 'My Module',
  //     vars: [{ prop: '--nph-x', label: '…', type: 'color'|'size'|'text'|'url',
  //              hint, default, min, max, step, unit }]
  //   });
  // Contract: the module DEFINES its vars' defaults in its own :root CSS (so a
  // reset falls back to them) and USES them via var(--nph-x, …). Overrides ride
  // the existing settings.varOverrides → applyTheme plumbing — applyTheme already
  // setProperty()s arbitrary override props onto :root, so nothing else is
  // needed to apply them. `default` is an optional display fallback used only if
  // :root has no computed value yet. Re-registering the same (moduleId, title)
  // replaces it; registering live re-renders an open settings panel.
  TB.MODULE_VAR_GROUPS = TB.MODULE_VAR_GROUPS || [];
  NPH.ui = NPH.ui || {};
  NPH.ui.registerAppearanceVars = function (moduleId, def) {
    if (!moduleId || !def || !Array.isArray(def.vars) || !def.vars.length) return;
    var title = def.title || def.group || moduleId;
    for (var i = TB.MODULE_VAR_GROUPS.length - 1; i >= 0; i--) {
      if (TB.MODULE_VAR_GROUPS[i]._moduleId === moduleId && TB.MODULE_VAR_GROUPS[i].title === title) {
        TB.MODULE_VAR_GROUPS.splice(i, 1);
      }
    }
    TB.MODULE_VAR_GROUPS.push({ title: title, vars: def.vars.slice(), _moduleId: moduleId });
    try { if (NPH.core && NPH.core.requestRenderSettings) NPH.core.requestRenderSettings(); } catch (e) { /* panel not open */ }
  };
  // Built-in groups + any module-registered groups — the Appearance tab source.
  TB.getAppearanceGroups = function () {
    return TB.VAR_GROUPS.concat(TB.MODULE_VAR_GROUPS);
  };

  // ── Helpers ──

  // Tracks which CSS custom properties we've inline-set on :root. When the
  // active preset changes, we need to remove any props the previous preset
  // carried but the new one doesn't — otherwise the stale inline value beats
  // the palette's :root stylesheet default. Without this, switching from a
  // preset that overrides --nph-ui-fs-md back to one that doesn't leaves the
  // bumped font-size sticking.
  TB._appliedProps = TB._appliedProps || new Set();
  TB._detectedVars = TB._detectedVars || {};

  // Inspect the current Neopets page chrome and derive theme vars from it.
  // Returns an empty object if the nav scaffold isn't on the page (e.g. the
  // bundle is running on a page without the 2020 nav). Safe to call any time
  // after DOMContentLoaded.
  function _isTransparent(c) {
    return !c || c === 'transparent' || /^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)$/.test(c);
  }
  function _firstColorStop(gradient) {
    // Extract the first rgb(...)/rgba(...)/#hex inside a gradient string.
    // Neopets .nav-top__2020 uses linear-gradient; the visible solid color we
    // can use for non-gradient consumers (primary buttons, etc.) is the
    // first stop.
    if (!gradient) return null;
    var m = gradient.match(/rgba?\([^)]+\)|#[0-9a-f]{3,8}\b/i);
    return m ? m[0] : null;
  }
  TB.detectNeopetsTheme = function () {
    var out = {};
    var nav = document.querySelector('.nav-top__2020');
    if (nav) {
      var cs = getComputedStyle(nav);
      var bgImage = cs.backgroundImage;
      var hasGradient = bgImage && bgImage !== 'none';
      if (hasGradient) {
        out['--nph-ui-window-header-bg-image'] = bgImage;
      }
      // Prefer the element's background-color; if it's transparent (which it
      // is when Neopets uses a gradient), fall back to the gradient's first
      // colour stop so primary buttons + other solid-color consumers still
      // pick up the right palette.
      if (!_isTransparent(cs.backgroundColor)) {
        out['--nph-ui-window-header-bg'] = cs.backgroundColor;
      } else if (hasGradient) {
        var grad = _firstColorStop(bgImage);
        if (grad) out['--nph-ui-window-header-bg'] = grad;
      }
      if (!_isTransparent(cs.borderBottomColor)) {
        out['--nph-ui-window-border'] = cs.borderBottomColor;
      }
    }
    var pat = document.querySelector('.nav-top-pattern__2020');
    var patternImg = null;
    if (pat) {
      var pcs = getComputedStyle(pat);
      if (pcs.backgroundImage && pcs.backgroundImage !== 'none') {
        patternImg = pcs.backgroundImage;
      }
    }
    // No pattern element (or empty bg) — fall back to the nav-top's own
    // background-image as the pattern layer. On pages with the dedicated
    // pattern element we keep nav-top's image as the gradient layer; on
    // pages without it, promote that image to the pattern role so the
    // window title still picks up a recognisable Neopets texture.
    if (patternImg) {
      out['--nph-ui-window-header-pattern'] = patternImg;
    } else if (nav) {
      var navBg = getComputedStyle(nav).backgroundImage;
      if (navBg && navBg !== 'none') {
        out['--nph-ui-window-header-pattern'] = navBg;
      }
    }
    var navText = document.querySelector('.nav-text__2020');
    if (navText) {
      var ncs = getComputedStyle(navText);
      if (!_isTransparent(ncs.color)) {
        out['--nph-ui-window-header-fg'] = ncs.color;
      }
    }
    return out;
  };

  // Refresh the detection cache and re-apply the current theme so detected
  // vars are surfaced. Returns true if detection succeeded (got the anchor
  // var --nph-ui-window-header-bg), false otherwise. On failure, leaves the
  // previous _detectedVars untouched so the theme doesn't flash back to the
  // baseline mid-transition.
  // Compare two flat string→string maps for equality. Used by
  // refreshAutoDetect to short-circuit a no-change tick from the prefs-page
  // poll — same detection means no setSetting + no applyTheme call.
  function _sameDetected(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    var ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    for (var i = 0; i < ka.length; i++) {
      var k = ka[i];
      if (a[k] !== b[k]) return false;
    }
    return true;
  }

  TB.refreshAutoDetect = function () {
    var detected = TB.detectNeopetsTheme();
    if (!detected['--nph-ui-window-header-bg']) {
      return false;
    }
    // Idempotent: when nothing actually changed since the last call, skip
    // the persistence + applyTheme work. The /settings/* poll calls in
    // here twice a second; the no-op path needs to be cheap.
    if (_sameDetected(TB._detectedVars, detected)) return true;
    console.debug('[NPH AutoDetect] Detected:', detected);
    TB._detectedVars = detected;
    var core = NPH.core;
    if (core) {
      // Persist so subsequent page loads (including legacy pages without the
      // 2020 nav scaffold) can re-apply the same theme without re-sampling.
      if (core.setSetting) core.setSetting('detectedVars', detected);
      if (core.getSettings) {
        var s = core.getSettings();
        TB.applyTheme(s.theme, s.varOverrides);
      }
    }
    return true;
  };

  // Auto-detect wiring. Two modes:
  //   /settings/* — continuous low-frequency poll. MutationObserver is
  //     useless here because Neopets's theme picker swaps the chrome via a
  //     stylesheet / cascade change, not a DOM mutation we can hook. A
  //     500ms sample is plenty for "user clicked a theme, NPH updated
  //     visibly afterward." refreshAutoDetect is idempotent, so ticks
  //     where nothing changed are cheap (just a few getComputedStyle reads,
  //     no writes, no applyTheme).
  //   Anywhere else — one-shot detection on first run (no persisted
  //     detectedVars yet). Page chrome doesn't change live off /settings/*,
  //     so no polling needed; we just sample once after .nav-top__2020 is
  //     in the DOM.
  TB._detectionPollTimer = null;
  TB.shouldInstallNavTopObserver = function () {
    var s = (NPH.core && NPH.core.getSettings) ? NPH.core.getSettings() : {};
    var onPrefsPage = /^\/settings(\/|$)/.test(location.pathname);
    var hasDetected = s.detectedVars && Object.keys(s.detectedVars).length > 0;
    return onPrefsPage || !hasDetected;
  };
  TB.installNavTopObserver = function () {
    if (TB._autoDetectInstalled) return;
    if (!TB.shouldInstallNavTopObserver()) return;
    TB._autoDetectInstalled = true;

    var onPrefsPage = /^\/settings(\/|$)/.test(location.pathname);

    if (onPrefsPage) {
      console.debug('[NPH AutoDetect] Polling /settings/* for theme swaps');
      TB._detectionPollTimer = setInterval(function () {
        var s = NPH.core.getSettings();
        if (!s.autoDetectTheme) return;
        // Skip sampling while the tab is backgrounded — saves CPU on
        // prefs tabs left open in the background.
        if (document.visibilityState !== 'visible') return;
        TB.refreshAutoDetect();
      }, 500);
      return;
    }

    // First-run on a non-prefs page: wait for the chrome to mount, sample
    // once, done. 10s timeout — generous for Vue mount on slow pages.
    NPH.dom.waitFor('.nav-top__2020', { timeout: 10000 }).then(function () {
      if (!NPH.core.getSettings().autoDetectTheme) return;
      TB.refreshAutoDetect();
    }).catch(function () { /* no nav-top on this page */ });
  };

  TB.applyTheme = function (themeName, overrides) {
    const vars = TB.resolvePresetDiffs(TB.PRESETS[themeName] ? themeName : 'light');
    const root = document.documentElement;
    const core = NPH.core;
    const settings = (core && core.getSettings) ? core.getSettings() : {};
    // Detected vars live in settings (persisted), not in the in-memory cache,
    // so legacy pages without the 2020 nav scaffold still re-apply the last
    // successful detection. The cache is a freshness optimisation only.
    const detected = settings.autoDetectTheme
      ? (settings.detectedVars && Object.keys(settings.detectedVars).length
          ? settings.detectedVars
          : (TB._detectedVars || {}))
      : {};

    const nextProps = new Set(Object.keys(vars));
    for (var dk in detected) nextProps.add(dk);
    if (overrides) {
      for (const [prop, val] of Object.entries(overrides)) {
        if (val) nextProps.add(prop);
      }
    }

    // Drop props we previously set that the new preset/detect/overrides don't cover.
    TB._appliedProps.forEach(function (prop) {
      if (!nextProps.has(prop)) root.style.removeProperty(prop);
    });

    // Cascade order (lowest to highest priority): preset → detected → user override.
    for (const [prop, val] of Object.entries(vars)) root.style.setProperty(prop, val);
    for (const dprop in detected) root.style.setProperty(dprop, detected[dprop]);
    if (overrides) {
      for (const [prop, val] of Object.entries(overrides)) {
        if (val) root.style.setProperty(prop, val);
      }
    }

    TB._appliedProps = nextProps;
  };

  TB.normalizeHex = function (val) {
    if (!val) return '#000000';
    const s = val.trim();
    const m3 = s.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
    if (m3) return '#' + m3[1] + m3[1] + m3[2] + m3[2] + m3[3] + m3[3];
    if (/^#[0-9a-f]{6}$/i.test(s)) return s;
    return s;
  };

  TB.isHexColor = function (val) {
    return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test((val || '').trim());
  };

  TB._customStyleEl = null;
  TB.applyCustomCSS = function (css) {
    if (!TB._customStyleEl) {
      TB._customStyleEl = document.createElement('style');
      TB._customStyleEl.id = 'nph-custom-css';
      document.head.appendChild(TB._customStyleEl);
    }
    TB._customStyleEl.textContent = css || '';
  };

  // ── Site Modifications ────────────────────────────────────────────────────
  // Opt-in page tweaks surfaced under Settings → Appearance → Site Modifications.
  // A mod may carry `css` (injected into #nph-site-mods while enabled) and/or an
  // `init` hook (run ONCE to wire JS behaviour that reads
  // NPH.ui.isSiteModEnabled(id) live, so it needs no enable/disable churn).
  TB.SITE_MODS = TB.SITE_MODS || [];
  TB._siteModInited = TB._siteModInited || {};

  NPH.ui.registerSiteMod = function (def) {
    if (!def || !def.id) return;
    for (var i = TB.SITE_MODS.length - 1; i >= 0; i--) {
      if (TB.SITE_MODS[i].id === def.id) TB.SITE_MODS.splice(i, 1);
    }
    TB.SITE_MODS.push({
      id: def.id, label: def.label || def.id,
      hint: def.hint || def.description || '',
      css: def.css || '', default: !!def.default,
    });
    if (def.init && !TB._siteModInited[def.id]) {
      TB._siteModInited[def.id] = true;
      try { def.init(); } catch (e) { if (NPH.logError) NPH.logError('siteMod:init:' + def.id, e); }
    }
    NPH.ui.applySiteMods();
  };

  NPH.ui.getSiteMods = function () { return TB.SITE_MODS.slice(); };

  NPH.ui.isSiteModEnabled = function (id) {
    var settings = (NPH.core && NPH.core.getSettings) ? NPH.core.getSettings() : {};
    var state = settings.siteMods || {};
    for (var i = 0; i < TB.SITE_MODS.length; i++) {
      if (TB.SITE_MODS[i].id === id) {
        return (state[id] !== undefined) ? !!state[id] : TB.SITE_MODS[i].default;
      }
    }
    return !!state[id];
  };

  TB._siteModsStyleEl = null;
  NPH.ui.applySiteMods = function () {
    var css = '';
    for (var i = 0; i < TB.SITE_MODS.length; i++) {
      var m = TB.SITE_MODS[i];
      if (m.css && NPH.ui.isSiteModEnabled(m.id)) css += m.css + '\n';
    }
    if (!TB._siteModsStyleEl) {
      TB._siteModsStyleEl = document.createElement('style');
      TB._siteModsStyleEl.id = 'nph-site-mods';
      (document.head || document.documentElement).appendChild(TB._siteModsStyleEl);
    }
    TB._siteModsStyleEl.textContent = css;
  };

  TB.getShopkeeperImg = function (s) {
    var prefix = s.imgPrefix || 'shopkeepers';
    return 'https://images.neopets.com/' + prefix + '/w' + s.objType + '.gif';
  };

  // Track the open bar context menu so TB.dismissContextMenu can close it.
  // All consumers (activities-panel, SDB, neomail-messenger, lookups) have
  // been migrated to NPH.ui.menu, which manages its own dismissal — this
  // helper now only closes the bar's own menu.
  TB._barCtxMenu = null;

  TB.dismissContextMenu = function () {
    if (TB._barCtxMenu) { TB._barCtxMenu.close(); TB._barCtxMenu = null; }
  };

  // Shared context-menu opener for bar actions. Anchors above the bar item
  // (the bar lives flush with the bottom edge) so the menu rises into view
  // instead of clipping off-screen. items: [{ label, onClick }, '---', ...].
  TB.showBarContextMenu = function (anchorEl, items) {
    TB.dismissContextMenu();
    TB._barCtxMenu = NPH.ui.menu({
      anchor: anchorEl,
      position: 'above',
      flush: true,            // flatten bottom edge so it sits flush with bar
      items: items,
      onClose: function () { TB._barCtxMenu = null; },
    });
  };

  // ── Modal scaffold (call once during theme init) ──
  // Creates overlay + settings/shops/activities panels. Returns refs.
  // Stores them internally so themeBase render methods can use them.

  TB._panels = null;

  TB.createModals = function () {
    // Legacy — modals replaced by floating windows. Keep function so theme init doesn't break.
    TB._panels = {};
    return TB._panels;
  };

  // ── Modal state ──

  TB._settingsWin = null;
  TB._eventsWin = null;
  TB._settingsTab = 'modules';
  TB._browseWin = null;
  // Navigation is the default/first Explore tab (Wave 21 — the unified nav-bar
  // manager that folds in the old Bookmarks tab).
  TB._browseView = 'navigation';
  TB._eventsSearch = '';
  TB._eventsTypeFilter = null;
  TB._eventsSourceFilter = null;

  TB.hideAllPanels = function () {
    // Legacy — no-op, floating windows close themselves
  };

  TB.openSettings = function () {
    // Toggle: clicking the bar action a second time closes the window.
    if (TB._settingsWin && document.body.contains(TB._settingsWin.el)) {
      TB._settingsWin.close();
      return;
    }
    TB._settingsWin = NPH.ui.window({
      resizable: true,
      persistPosition: true,
      minimizable: true,
      closable: true,
      id: 'nph-settings',
      title: 'Settings',
      width: 700,
      height: 500,
      minWidth: 500,
      minHeight: 350,
      onClose: function () { TB._settingsWin = null; },
    });
    NPH.core.requestRenderSettings();
  };

  // Pure open/switch — never toggles closed. The bar's main Explore action
  // wraps this with toggle logic in its onClick; the context-menu entries
  // call this directly so they always switch in (or open to) a tab.
  TB.openBrowse = function (viewName) {
    var requested = viewName || TB._browseView || 'all';
    if (TB._browseWin && document.body.contains(TB._browseWin.el)) {
      if (TB._browseView !== requested) {
        TB._browseView = requested;
        TB._renderBrowse();
      }
      // Bring to front (and restore from minimize) without re-rendering.
      TB._browseWin.el.dispatchEvent(new MouseEvent('mousedown'));
      return;
    }
    TB._browseView = requested;
    TB._browseWin = NPH.ui.window({
      resizable: true,
      persistPosition: true,
      minimizable: true,
      closable: true,
      id: 'nph-browse',
      title: 'Explore',
      width: 900,
      height: 550,
      minWidth: 680,
      minHeight: 400,
      onClose: function () { TB._browseWin = null; },
    });
    TB._renderBrowse();
  };

  TB._renderBrowse = function () {
    if (!TB._browseWin) return;
    // All views route through requestRenderActivities which reads TB._browseView
    NPH.activities.requestRenderActivities();
  };

  // Convenience aliases
  TB.openActivities = function () { TB.openBrowse('activity'); };
  TB.openShops = function () { TB.openBrowse('shop'); };
  TB.openGames = function () { TB.openBrowse('game'); };

  TB.openEvents = function () {
    // Toggle: clicking the bar action a second time closes the window.
    if (TB._eventsWin && document.body.contains(TB._eventsWin.el)) {
      TB._eventsWin.close();
      return;
    }
    TB._eventsWin = NPH.ui.window({
      resizable: true,
      persistPosition: true,
      minimizable: true,
      closable: true,
      id: 'nph-events',
      title: 'Events',
      width: 700,
      height: 500,
      minWidth: 500,
      minHeight: 350,
      onClose: function () { TB._eventsWin = null; },
    });
    NPH.core.markNotificationsSeen();
    TB.renderEventsBrowser();
  };

  // ── Stubs for Activities/Shops (overridden by nph-activities.user.js) ──
  TB.renderActivities = function () {};
  TB.renderShops = function () {};
  TB.renderGames = function () {};

  // ── Shared render: Toasts ──

  TB.showToast = function (html, opts) {
    opts = opts || {};
    var duration = opts.duration !== undefined ? opts.duration : 5000;
    var accent = opts.accent || false;
    var container = document.getElementById('nph-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'nph-toast-container';
      document.body.appendChild(container);
    }
    var toast = document.createElement('div');
    toast.className = 'nph-toast' + (accent ? ' nph-toast-accent' : '');
    toast.innerHTML = html;
    container.appendChild(toast);

    requestAnimationFrame(function () { requestAnimationFrame(function () { toast.classList.add('visible'); }); });
    toast.addEventListener('click', function () { TB.dismissToast(toast); });

    if (duration > 0) {
      setTimeout(function () { TB.dismissToast(toast); }, duration);
    }
    return toast;
  };

  TB.dismissToast = function (toast) {
    if (!toast.parentNode) return;
    toast.classList.remove('visible');
    toast.classList.add('hiding');
    setTimeout(function () { toast.remove(); }, 300);
  };

  // ─── UI Components (used by helper scripts, independent of renderer) ──────

  NPH.ui = NPH.ui || {};

  NPH.ui.injectCSS = function (id, css) {
    if (document.getElementById(id)) return;
    const style = document.createElement('style');
    style.id = id;
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  };

  NPH.ui.showToast = function (msg, opts) {
    opts = opts || {};
    const id = opts.id || 'nph-toast';
    const duration = opts.duration || 3000;
    const color = opts.color || '#fff';
    const bg = opts.background || 'rgba(0,0,0,0.8)';

    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.style.cssText = 'position:fixed; bottom:10px; left:10px; padding:6px 12px;'
        + 'font-size:var(--nph-ui-fs-md); border-radius:6px; z-index:96500; font-family:sans-serif;'
        + 'transition:opacity 0.3s;';
      document.body.appendChild(el);
    }
    el.style.color = color;
    el.style.background = bg;
    el.style.opacity = '1';
    el.textContent = msg;

    if (opts.persist) return el;

    clearTimeout(el._nphFadeTimer);
    clearTimeout(el._nphRemoveTimer);
    el._nphFadeTimer = setTimeout(() => { el.style.opacity = '0'; }, duration);
    el._nphRemoveTimer = setTimeout(() => el.remove(), duration + 500);
    return el;
  };

  NPH.ui.createButton = function (label, onClick, opts) {
    opts = opts || {};
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    if (onClick) btn.addEventListener('click', onClick);

    // Emits palette button atoms. Small sizing is the framework default —
    // size: 'small' (or any unknown opts.size) renders bare; opt up with
    // 'large'. The old 'medium' step is gone alongside the retired -sm
    // class; callers who genuinely need it can use 'large'.
    const sizeClass = { small: '', medium: '', large: 'nph-ui-btn-lg' };
    const variantClass = {
      primary: 'nph-ui-btn-primary',
      success: 'nph-ui-btn-success',
      danger:  'nph-ui-btn-danger',
      accent:  'nph-ui-btn-accent',
    };

    btn.className = ('nph-ui-btn '
      + (sizeClass[opts.size] || '') + ' '
      + (variantClass[opts.variant] || 'nph-ui-btn-primary')).trim();

    if (opts.title) btn.title = opts.title;
    if (opts.className) btn.className += ' ' + opts.className;

    return btn;
  };

  // ─── showInSDB ───────────────────────────────────────────────────────────
  // One-call "open the Safety Deposit Box focused on X" for module authors.
  // Prefers the NPH SDB browse panel when the `sdb-tracker` module is enabled
  // (NPH.sdb.openPanel); otherwise falls back to a floating window on the
  // native safetydeposit.phtml page. Authors should never have to branch on
  // whether the SDB module is installed — call this and it routes for you.
  //
  //   NPH.showInSDB({ name: 'Imposter Apple', title: 'SDB — Imposter Apple' });
  //   NPH.showInSDB({ category: 'food' });
  //   NPH.showInSDB({ search: 'cat:food r:>90' });   // raw panel query
  //
  // opts (all optional):
  //   name      — item name. Panel → exact:"name"; native → obj_name=name.
  //   search    — raw panel query (overrides name/category for the panel).
  //   category  — category token ('food', 'toys', 'books'…). Panel → cat:token;
  //               native → mapped numeric category id (else falls back to 0/all).
  //   sort, tag — forwarded to the panel.
  //   url       — explicit native fallback URL (overrides name/category build).
  //   title, width, height, id — floating-window options (fallback only).
  //   fallback  — what to do when the panel is unavailable. Default opens a
  //               floating window. Pass `false` (or 'none') for "try the panel
  //               only" — nothing opens and it returns false, so callers that
  //               own a richer fallback (a new tab, a bespoke window) can take
  //               over. e.g. `if (NPH.showInSDB({search, fallback:false})) return;`
  // Returns true if the panel was used, false otherwise (window opened, or the
  // panel was unavailable and fallback was suppressed).

  // Token → native safetydeposit.phtml `category=` id. Tokens match the panel's
  // `cat:` substring syntax so a single `category` value works for both paths.
  var SDB_NATIVE_CAT = {
    food: 18, grooming: 10, groom: 10, toy: 5, toys: 5, book: 6, books: 6,
    codestone: 2, codestones: 2, battle: 11, battledome: 11, cure: 9, cures: 9,
    petpet: 4, paintbrush: 1, neohome: 7, magic: 12, clothes: 19, clothing: 19,
    special: 20,
  };

  NPH.showInSDB = function (opts) {
    opts = opts || {};

    var panelReady = NPH.isModuleEnabled && NPH.isModuleEnabled('sdb-tracker')
      && NPH.sdb && typeof NPH.sdb.openPanel === 'function';

    if (panelReady) {
      var search = opts.search;
      if (!search && opts.name) {
        search = 'exact:"' + String(opts.name).replace(/"/g, '\\"') + '"';
      }
      if (!search && opts.category != null) search = 'cat:' + opts.category;
      try {
        NPH.sdb.openPanel({ search: search, sort: opts.sort, tag: opts.tag });
        return true;
      } catch (e) {
        if (NPH.logError) NPH.logError('NPH.showInSDB.openPanel', e);
        // fall through to the native-window fallback below
      }
    }

    // Panel unavailable (or it threw). Callers with their own fallback pass
    // fallback:false to opt out of the generic window and handle it themselves.
    if (opts.fallback === false || opts.fallback === 'none') return false;

    var url = opts.url;
    if (!url) {
      var catId = 0;
      if (opts.category != null) {
        var mapped = SDB_NATIVE_CAT[String(opts.category).toLowerCase()];
        if (mapped != null) catId = mapped;
      }
      var objName = opts.name ? encodeURIComponent(opts.name) : '';
      url = '/safetydeposit.phtml?obj_name=' + objName + '&category=' + catId;
    }

    var win = NPH.ui.window({
      resizable: true,
      persistPosition: true,
      minimizable: true,
      closable: true,
      id: opts.id || 'nph-sdb-' + String(url).replace(/\W+/g, '-'),
      title: opts.title || 'Safety Deposit Box',
      width: opts.width || 700,
      height: opts.height || 500,
    });
    win.setURL(url);
    return false;
  };

  // ─── Helper-panel content atoms CSS ─────────────────────────────────────
  // Class-only contract: helpers hand-write the markup
  // (<div class="nph-data-row">, <span class="nph-status nph-status-success">,
  // <div class="nph-panel-section">) and core owns the shared styling.
  var CORE_ATOMS_CSS = ''
    + '.nph-panel-section { padding: 6px 0; border-bottom: 1px solid var(--nph-ui-separator); }'
    + '.nph-panel-section:last-child { border-bottom: none; }'
    + '.nph-panel-section-title {'
    + '  font-size: var(--nph-ui-fs-xs); text-transform: uppercase; letter-spacing: .06em;'
    + '  color: var(--nph-ui-text-muted); font-weight: 600; margin-bottom: 4px;'
    + '}'
    + '.nph-data-row {'
    + '  display: flex; align-items: center; justify-content: space-between;'
    + '  padding: 2px 0; font-size: var(--nph-ui-fs-md);'
    + '}'
    + '.nph-data-label { color: var(--nph-ui-text-muted); }'
    + '.nph-data-value { color: var(--nph-ui-text); font-weight: 500; }'
    + '.nph-status {'
    + '  display: inline-block; font-size: var(--nph-ui-fs-xs); font-weight: 600;'
    + '  padding: 2px 8px; border-radius: 10px;'
    + '}'
    + '.nph-status-success { background: var(--nph-ui-color-success); color: #fff; }'
    + '.nph-status-info { background: var(--nph-ui-color-info); color: #fff; }'
    + '.nph-status-warning { background: var(--nph-ui-color-warning); color: #fff; }'
    + '.nph-status-error { background: var(--nph-ui-color-error); color: #fff; }'
    + '.nph-status-muted { background: var(--nph-ui-bg-hover); color: var(--nph-ui-text-muted); }';
  NPH.ui.injectCSS('nph-ui-core-atoms', CORE_ATOMS_CSS);

  // NPH.ui.collapseHTML + NPH.ui.bindCollapses moved to
  // lib/ui/components/collapse.user.js (factory + HTML helper + CSS).

  // ─── Config Row HTML ────────────────────────────────────────────────────
  // Returns an HTML string for a single config field row.
  // Used by module config panels and the appearance tab for consistent rendering.
  //
  // cfgItem: { key, type, label, description, options, min, max, step, pattern, placeholder, default, showWhen }
  // value:   current resolved value
  // moduleId: string — used in data-cfg-module attribute
  // allConfig: array — full config array (for showWhen resolution)
  // modSettings: object — current settings for this module

  NPH.ui.configRowHTML = function (cfgItem, value, moduleId, allConfig, modSettings) {
    allConfig = allConfig || [];
    modSettings = modSettings || {};
    var cfgVal = value;

    var showWhenHidden = false;
    if (cfgItem.showWhen) {
      var depVal = modSettings[cfgItem.showWhen] !== undefined ? modSettings[cfgItem.showWhen] : false;
      if (!depVal) {
        for (var di = 0; di < allConfig.length; di++) {
          if (allConfig[di].key === cfgItem.showWhen) { depVal = allConfig[di].default || false; break; }
        }
      }
      if (!depVal) showWhenHidden = true;
    }

    var rowStyle = showWhenHidden ? ' style="display:none"' : '';
    var cfgAttrs = ' data-cfg-module="' + moduleId + '" data-cfg-key="' + cfgItem.key + '"';
    var descHtml = cfgItem.description ? '<div class="nph-config-desc">' + cfgItem.description + '</div>' : '';
    var html = '<div class="nph-config-row nph-ui-pad"' + rowStyle + ' data-show-when="' + (cfgItem.showWhen || '') + '">';

    if (cfgItem.type === 'toggle') {
      html += '<label>' + cfgItem.label + descHtml + '</label>'
        + '<input type="checkbox" class="nph-ui-checkbox" ' + (cfgVal ? 'checked' : '') + cfgAttrs + ' data-cfg-type="toggle">';
    } else if (cfgItem.type === 'number') {
      html += '<label>' + cfgItem.label + descHtml + '</label>'
        + '<input type="number" value="' + (cfgVal !== null && cfgVal !== undefined ? cfgVal : '') + '"' + cfgAttrs + ' data-cfg-type="number"'
        + (cfgItem.min !== undefined ? ' min="' + cfgItem.min + '"' : '')
        + (cfgItem.max !== undefined ? ' max="' + cfgItem.max + '"' : '')
        + (cfgItem.step !== undefined ? ' step="' + cfgItem.step + '"' : '') + '>';
    } else if (cfgItem.type === 'select' && cfgItem.options) {
      html += '<label>' + cfgItem.label + descHtml + '</label><select' + cfgAttrs + ' data-cfg-type="select">';
      for (var oi = 0; oi < cfgItem.options.length; oi++) {
        var opt = cfgItem.options[oi];
        var optVal = typeof opt === 'object' ? opt.value : opt;
        var optLabel = typeof opt === 'object' ? opt.label : opt;
        html += '<option value="' + optVal + '"' + (String(cfgVal) === String(optVal) ? ' selected' : '') + '>' + optLabel + '</option>';
      }
      html += '</select>';
    } else if (cfgItem.type === 'list') {
      var listItems = Array.isArray(cfgVal) ? cfgVal : (cfgItem.default || []);
      html += '<label>' + cfgItem.label + descHtml + '</label>';
      html += '<div class="nph-config-list" data-cfg-module="' + moduleId + '" data-cfg-key="' + cfgItem.key + '" data-cfg-type="list">';
      html += '<div class="nph-config-list-items">';
      for (var li = 0; li < listItems.length; li++) {
        html += '<span class="nph-config-list-item"><span class="nph-config-list-value">' + listItems[li] + '</span>'
          + '<span class="nph-config-list-remove" title="Remove">&times;</span></span>';
      }
      html += '</div><div class="nph-config-list-add">'
        + '<input type="text" placeholder="' + (cfgItem.placeholder || 'Add entry\u2026') + '">'
        + '<button class="nph-ui-btn-primary nph-config-list-add-btn" type="button">+</button></div></div>';
    } else {
      html += '<label>' + cfgItem.label + descHtml + '</label>'
        + '<input type="text" value="' + (cfgVal || '') + '"' + cfgAttrs + ' data-cfg-type="text"'
        + (cfgItem.pattern ? ' pattern="' + cfgItem.pattern + '"' : '') + '>';
    }
    html += '</div>';
    return html;
  };

  // ─── Sortable Factory ────────────────────────────────────────────────────
  // Wraps jQuery UI Sortable with a friendlier callback shape and lazy-loads
  // the jQuery UI deps from Neopets's CDN if they aren't already present.
  // Consumers handle persistence; the factory handles the drag mechanics.
  //
  // Usage:
  //   NPH.ui.sortable(listElement, {
  //     items:       '.my-row:not(.is-ghost)',   // jQuery UI items selector
  //     connectWith: '.my-row-list',              // optional — enables cross-list moves
  //     handle:      '.my-handle',                // optional — restrict drag start
  //     placeholder: 'nph-ui-sortable-placeholder', // default; palette atom
  //     onReorder: function (container, items) {
  //       // called after an in-list reorder; `items` is the new DOM order
  //     },
  //     onMove: function (item, fromContainer, toContainer, newIndex) {
  //       // called after a cross-list drop; `item` is the moved element
  //     },
  //   });
  //
  // Returns nothing. Fire-and-forget — sortable will initialize asynchronously
  // if jQuery UI needs to be loaded.

  var _sortableLoading = null;

  function _ensureSortable() {
    if (typeof jQuery !== 'undefined' && jQuery.fn && jQuery.fn.sortable) {
      return Promise.resolve();
    }
    if (_sortableLoading) return _sortableLoading;
    var deps = [
      'https://images.neopets.com/js/jquery.ui-1.8.23/ui/jquery.ui.widget.js',
      'https://images.neopets.com/js/jquery.ui-1.8.23/ui/jquery.ui.mouse.js',
      'https://images.neopets.com/js/jquery.ui-1.8.23/ui/jquery.ui.sortable.js',
    ];
    _sortableLoading = new Promise(function (resolve) {
      var loaded = 0;
      function next() {
        if (loaded >= deps.length) { resolve(); return; }
        var s = document.createElement('script');
        s.src = deps[loaded++];
        s.onload = next;
        document.head.appendChild(s);
      }
      next();
    });
    return _sortableLoading;
  }

  NPH.ui.sortable = function (element, opts) {
    opts = opts || {};
    if (!element || typeof jQuery === 'undefined') return;

    var $el = jQuery(element);
    var itemsSelector = opts.items;
    var crossMoveOccurred = false;

    var jqOpts = {
      items: itemsSelector,
      placeholder: opts.placeholder || 'nph-ui-sortable-placeholder',
      tolerance: opts.tolerance || 'pointer',
      opacity: opts.opacity != null ? opts.opacity : 0.7,
      cursor: opts.cursor || 'grabbing',
    };
    if (opts.connectWith) jqOpts.connectWith = opts.connectWith;
    if (opts.handle)      jqOpts.handle = opts.handle;
    if (opts.axis)        jqOpts.axis = opts.axis;

    if (opts.onMove) {
      jqOpts.receive = function (_e, ui) {
        crossMoveOccurred = true;
        var item = ui.item[0];
        var from = ui.sender ? ui.sender[0] : null;
        var to = element;
        var items = itemsSelector ? to.querySelectorAll(itemsSelector) : to.children;
        var newIndex = Array.prototype.indexOf.call(items, item);
        try { opts.onMove(item, from, to, newIndex); }
        catch (e) { if (NPH.logError) NPH.logError('NPH.ui.sortable.onMove', e); }
      };
    }

    if (opts.onReorder) {
      // jQuery UI has both `stop` (item dropped) and `update` (order changed).
      // We use `stop` so consumers can early-return for cross-list moves that
      // were already handled by `receive` above.
      jqOpts.stop = function () {
        if (crossMoveOccurred) { crossMoveOccurred = false; return; }
        var items = itemsSelector
          ? Array.from(element.querySelectorAll(itemsSelector))
          : Array.from(element.children);
        try { opts.onReorder(element, items); }
        catch (e) { if (NPH.logError) NPH.logError('NPH.ui.sortable.onReorder', e); }
      };
    }

    _ensureSortable().then(function () {
      // Re-check element still in document — caller may have re-rendered
      // while we were loading deps.
      if (!document.body.contains(element)) return;
      $el.sortable(jqOpts);
    });
  };


  // ═══════════════════════════════════════════════════════════════════════════
  } // end initUI

})();
