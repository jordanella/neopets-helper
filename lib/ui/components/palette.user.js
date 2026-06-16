// ==UserScript==
// @name         Neopets Helper — UI Palette
// @namespace    neopets-helper
// @version      1.0.0
// @description  Reusable UI primitives (atom CSS classes + composite factories) with component-scoped theme tokens. The single source of truth for NPH look-and-feel; modules should compose these instead of writing bespoke CSS.
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/*
// @match        https://neopets.com/*
// @exclude      https://www.neopets.com/trudydaily/game.phtml*
// @grant        none
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';

  // ─── Design system policy ────────────────────────────────────────────────
  //
  // Atoms (button, input, badge, dot, pill, link, text, layout helpers) are
  // pure CSS classes — compose them by writing
  //   <button class="nph-ui-btn nph-ui-btn-primary">Save</button>
  // No factory. The class is the contract.
  //
  // Composites (panel, modal, collapse, context-menu, dropdown, tabs,
  // alert, tooltip) ship a factory on NPH.ui that returns a live element
  // plus a small handle API (open/close/destroy/setTitle/…). The factory
  // always emits the canonical classes so theming works whether you use
  // it or hand-roll the markup.
  //
  // Theming: every primitive defines component-scoped tokens
  //   (e.g. --nph-ui-btn-bg)
  // that fall back to global tokens
  //   (e.g. var(--nph-ui-bg-hover))
  // Tweak a global to repaint everything; tweak a scoped token to restyle
  // one primitive only. Component tokens are surfaced in the settings
  // panel's "Components" group.

  initPalette(window.NPH);

  function initPalette(NPH) {

    NPH.ui = NPH.ui || {};
    var palette = NPH.ui.palette = NPH.ui.palette || {};

    // ─── Component-scoped token registry ───────────────────────────────────
    // Surfaced by the settings panel so users can override per-component
    // without editing CSS. Each entry: { prop, label, type, fallback }.
    // `fallback` is for the customizer preview only — actual fallback is
    // baked into the CSS rule with var(--scoped, var(--global)).

    palette.COMPONENT_TOKENS = [
      { group: 'Buttons', vars: [
        { prop: '--nph-ui-btn-bg',           label: 'Background',    type: 'color' },
        { prop: '--nph-ui-btn-fg',           label: 'Text',          type: 'color' },
        { prop: '--nph-ui-btn-border',       label: 'Border',        type: 'color' },
        { prop: '--nph-ui-btn-border-width', label: 'Border width',  type: 'text'  },
        { prop: '--nph-ui-btn-radius',       label: 'Radius',        type: 'text'  },
        { prop: '--nph-ui-btn-shadow-y',     label: 'Drop offset',   type: 'text'  },
        { prop: '--nph-ui-btn-shadow-color', label: 'Drop color',    type: 'color' },
      ]},
      { group: 'Inputs', vars: [
        { prop: '--nph-ui-input-bg',           label: 'Background',    type: 'color' },
        { prop: '--nph-ui-input-fg',           label: 'Text',          type: 'color' },
        { prop: '--nph-ui-input-border',       label: 'Border',        type: 'color' },
        { prop: '--nph-ui-input-border-width', label: 'Border width',  type: 'text'  },
        { prop: '--nph-ui-input-focus',        label: 'Focus border',  type: 'color' },
        { prop: '--nph-ui-input-radius',       label: 'Radius',        type: 'text'  },
      ]},
      { group: 'Cards', vars: [
        { prop: '--nph-ui-card-bg',     label: 'Background', type: 'color' },
        { prop: '--nph-ui-card-border', label: 'Border',     type: 'color' },
        { prop: '--nph-ui-card-radius', label: 'Radius',     type: 'text'  },
        { prop: '--nph-ui-card-pad',    label: 'Padding',    type: 'text'  },
      ]},
      { group: 'Panels', vars: [
        { prop: '--nph-ui-panel-bg',         label: 'Background',        type: 'color' },
        { prop: '--nph-ui-panel-header-bg',  label: 'Header background', type: 'color' },
        { prop: '--nph-ui-panel-border',     label: 'Border',            type: 'color' },
        { prop: '--nph-ui-panel-radius',     label: 'Radius',            type: 'text'  },
      ]},
      { group: 'Windows', vars: [
        { prop: '--nph-ui-window-border',    label: 'Border',            type: 'color' },
        { prop: '--nph-ui-window-header-bg', label: 'Header background', type: 'color' },
      ]},
      { group: 'Tabs', vars: [
        { prop: '--nph-ui-tab-fg',          label: 'Text',          type: 'color' },
        { prop: '--nph-ui-tab-fg-active',   label: 'Active text',   type: 'color' },
        { prop: '--nph-ui-tab-indicator',   label: 'Active accent', type: 'color' },
      ]},
      { group: 'Menus & dropdowns', vars: [
        { prop: '--nph-ui-menu-bg',     label: 'Background',  type: 'color' },
        { prop: '--nph-ui-menu-fg',     label: 'Text',        type: 'color' },
        { prop: '--nph-ui-menu-hover',  label: 'Hover',       type: 'color' },
        { prop: '--nph-ui-menu-border', label: 'Border',      type: 'color' },
      ]},
    ];

    // ─── CSS ───────────────────────────────────────────────────────────────

    var PALETTE_CSS = `

      /* ═══════════════════════════════════════════════════════════════
         CASCADE LAYERS
         Declaration sets the priority order across all NPH stylesheets:
         reset < base < utilities < overrides < unlayered. Every framework
         file that injects CSS should declare the same order at the top
         so additions land in the right slot regardless of load order.

         What goes where:
           reset      — element resets / Neopets-global counter-rules
           base       — element-default styling inside .nph-ui-themed
                        containers (the "drop in markup, get themed" layer)
           utilities  — composable utility classes (text, padding, etc.)
                        and component variants (-sm, -primary, etc.)
           overrides  — last-resort overrides; .nph-ui-raw lives here
           (unlayered)— legacy class rules during migration. Wins over
                        every named layer, so existing module CSS keeps
                        working until it's actively migrated.

         As we migrate panels, rules move into the appropriate layer; the
         unlayered pseudo-layer is the safety net during transition. */
      @layer reset, base, utilities, overrides;

      /* ═══════════════════════════════════════════════════════════════
         NPH UI PALETTE
         Component-scoped tokens default to global theme tokens. Defaults
         live at :root so user overrides (also at :root via inline style)
         actually cascade down into component rules. Variant rules that
         deliberately repaint a component still set tokens at the element
         level — that overrides :root by specificity, which is intended.
         ═══════════════════════════════════════════════════════════════ */

      /* Neopets ships its UI typefaces from its own CDN — use them so NPH
         reads as part of the site rather than tacked on. Cafeteria for
         display headings + window titles; Museo Sans Rounded as the body
         face inside NPH surfaces; Palanquin for tabs (h4 face on neopets.com). */
      @font-face {
        font-family: "TP Cafeteria";
        src: url("https://images.neopets.com/vending/fonts/cafeteria-black/cafeteria-black.otf") format("opentype");
        font-weight: 500;
        font-style: normal;
        font-display: swap;
      }
      /* Naming matches Neopets' site-wide template.css so the browser dedupes
         the font load on pages where Neopets already declares them. They split
         weights into separate families instead of one family with two weights. */
      @font-face {
        font-family: "MuseoSansRounded500";
        src: url("https://images.neopets.com/js/fonts/museosansrounded-500.woff") format("woff"),
             url("https://images.neopets.com/js/fonts/museosansrounded-500.ttf") format("truetype");
        font-style: normal;
        font-display: swap;
      }
      @font-face {
        font-family: "MuseoSansRounded700";
        src: url("https://images.neopets.com/js/fonts/museosansrounded-700.woff") format("woff"),
             url("https://images.neopets.com/js/fonts/museosansrounded-700.ttf") format("truetype");
        font-style: normal;
        font-display: swap;
      }
      @font-face {
        font-family: "Palanquin";
        src: url("https://images.neopets.com/js/fonts/Palanquin.ttf") format("truetype");
        font-style: normal;
        font-display: swap;
      }

      :root {
        /* Display font (Neopets-native heading face) — headings + window titles */
        --nph-ui-font-display: "TP Cafeteria", "Trebuchet MS", Verdana, sans-serif;
        /* Body font inside NPH surfaces. Applied on UI wrappers (panel, modal,
           card, window, float-win) so the wider Neopets page is unaffected.
           Matches Neopets template.css family name so the font load dedupes. */
        --nph-ui-font-body: "MuseoSansRounded500", "Segoe UI", Tahoma, Verdana, sans-serif;
        /* Bold body — Neopets splits weights into separate families, so true
           bold needs the 700 family name rather than just font-weight: 700. */
        --nph-ui-font-body-bold: "MuseoSansRounded700", "Segoe UI", Tahoma, Verdana, sans-serif;
        /* Tab font — Palanquin reads as a cleaner, more nav-like face than
           Cafeteria's heavier display style. Loaded via Google Fonts @import. */
        --nph-ui-font-tab: "Palanquin", "Segoe UI", Tahoma, sans-serif;

        /* Font-size scale — each step is an independent token. Users can
           override any single size without affecting the others, and presets
           can shape the scale arbitrarily (no implicit calc relationship). */
        --nph-ui-fs-xxs:  9px;
        --nph-ui-fs-xs:   10px;
        --nph-ui-fs-sm:   11px;
        --nph-ui-fs-md:   12px;
        --nph-ui-fs-lg:   13px;
        --nph-ui-fs-xl:   14px;
        --nph-ui-fs-2xl:  15px;
        --nph-ui-fs-3xl:  16px;
        --nph-ui-fs-4xl:  18px;

        /* Default theme — the baseline every preset is a diff from. Built-in
           presets in TB.PRESETS only declare the vars they override; an empty
           preset (or var not declared in any preset) falls through to these
           baseline values via the cascade. Light is the default aesthetic. */
        --nph-ui-bg:             #f8f8f8;
        --nph-ui-bg-hover:       #f2f2f2;
        --nph-ui-border:         #ccc;
        --nph-ui-text:           #333;
        --nph-ui-text-hover:     #111;
        --nph-ui-text-muted:     #777;
        --nph-ui-text-dim:       #999;
        --nph-ui-color-success:  #3a3;
        --nph-ui-color-info:     #3498db;
        --nph-ui-color-warning:  #c90;
        --nph-ui-color-error:    #c53030;
        --nph-ui-color-neutral:  #d0d0d0;
        /* Status-tint backgrounds — soft fills behind warn/error status
           chips (e.g. the module status badges in the settings panel). */
        --nph-ui-color-warn-bg:  rgba(220, 165, 50, .15);
        --nph-ui-color-error-bg: rgba(220, 50, 50, .15);
        --nph-ui-separator:      #ddd;
        --nph-ui-shadow:         rgba(0,0,0,.15);
        --nph-ui-checkbox:       #0078d4;
        --nph-ui-radius:         10px;
        --nph-ui-radius-md:      6px;
        --nph-ui-radius-sm:      4px;

        /* Cards */
        --nph-ui-card-bg:     var(--nph-ui-bg);
        --nph-ui-card-border: var(--nph-ui-border);
        --nph-ui-card-radius: var(--nph-ui-radius-md);
        --nph-ui-card-pad:    12px;

        /* Section padding — the canonical inset used by .nph-ui-pad and
           anywhere a "panel section" needs to align with the rest of the
           chrome. Horizontal dominant (20px) for clear edge inset, lighter
           vertical (8px) so stacked rows stay dense. One source of truth
           so rows and padded text bodies always line up. */
        --nph-ui-section-pad-x: 20px;
        --nph-ui-section-pad-y: 8px;

        /* Shared vertical padding for floating-menu item rows — the dropup
           (a.nph-link) and the context menu (.nph-ui-menu-item) both use this
           so their row heights match. Set to the larger of the two prior
           values (context menu's 6px). Each rule keeps its own horizontal pad. */
        --nph-ui-menu-item-pad-y: 6px;

        /* Panels */
        --nph-ui-panel-bg:        var(--nph-ui-bg);
        --nph-ui-panel-header-bg: var(--nph-ui-bg-hover);
        --nph-ui-panel-border:    var(--nph-ui-border);
        --nph-ui-panel-radius:    var(--nph-ui-radius-md);

        /* Buttons — strong border + shadow tied to --nph-ui-text so they read as
           the high-contrast "settings-button" Neopets aesthetic in every theme
           (near-black on light themes, near-white on dark themes), instead of
           tracking the muted --nph-ui-border. */
        --nph-ui-btn-bg:           var(--nph-ui-bg);
        --nph-ui-btn-fg:           var(--nph-ui-text);
        --nph-ui-btn-border:       var(--nph-ui-text);
        --nph-ui-btn-border-width: 2px;
        --nph-ui-btn-radius:       var(--nph-ui-radius-sm);
        /* Small-size padding is the framework default — the "-sm" variant
           is what every existing consumer reaches for, so we bake it in.
           Use .nph-ui-btn-lg / .nph-ui-input-lg to opt up. */
        --nph-ui-btn-pad-y:        3px;
        --nph-ui-btn-pad-x:        8px;
        --nph-ui-btn-shadow-y:     2px;
        --nph-ui-btn-shadow-color: var(--nph-ui-text);

        /* Inputs — idle state is a thin muted border (matches Neopets
           settings-textbox: 1px #D0D0D0). On focus the border darkens to
           --nph-ui-text and gains an inset outline so the edge reads as 2px
           without layout shift. */
        --nph-ui-input-bg:           var(--nph-ui-bg);
        --nph-ui-input-fg:           var(--nph-ui-text);
        --nph-ui-input-border:       var(--nph-ui-border);
        --nph-ui-input-border-width: 1px;
        --nph-ui-input-focus:        var(--nph-ui-text);
        --nph-ui-input-radius:       var(--nph-ui-radius-sm);

        /* Windows — Neopets brand chrome (yellow header on orange border).
           Surfaced as tokens so the tab indicator + button-group active state
           can mirror them and stay in sync with the window frame.
           bg-image carries an optional gradient (matches Neopets .nav-top__2020
           when auto-detect is on); pattern is the overlay texture on top.
           header-fg is the text colour for titles + primary-button labels —
           anything sitting directly on the chrome bg. */
        --nph-ui-window-border:           #faa819;
        --nph-ui-window-header-bg:        #fed123;
        --nph-ui-window-header-bg-image:  none;
        --nph-ui-window-header-pattern:   url("https://images.neopets.com/themes/h5/basic/images/pattern-basic.svg");
        --nph-ui-window-header-fg:        #111;

        /* Tabs */
        --nph-ui-tab-fg:        var(--nph-ui-text-muted);
        --nph-ui-tab-fg-active: var(--nph-ui-text-hover);
        --nph-ui-tab-indicator: var(--nph-ui-window-border);
        /* Tab row padding — vertical tracks the canonical section pad-y so the
           tab strip height stays on the same grid as padded sections; horizontal
           is the compact inter-tab pad (the first tab is widened to the full
           section inset in CSS so its label aligns with content below). */
        --nph-ui-tab-pad-y:     var(--nph-ui-section-pad-y);
        --nph-ui-tab-pad-x:     14px;

        /* Menus & dropdowns */
        --nph-ui-menu-bg:     var(--nph-ui-bg);
        --nph-ui-menu-fg:     var(--nph-ui-text);
        --nph-ui-menu-hover:  var(--nph-ui-bg-hover);
        --nph-ui-menu-border: var(--nph-ui-border);
      }

      /* ── Typography ─────────────────────────────────────────────────── */

      .nph-ui-h1, .nph-ui-h2, .nph-ui-h3 {
        margin: 0; color: var(--nph-ui-text-hover, var(--nph-ui-text));
        font-weight: 600; line-height: 1.25;
      }
      .nph-ui-h1 { font-size: var(--nph-ui-fs-4xl); letter-spacing: 0.2px; }
      .nph-ui-h2 { font-size: var(--nph-ui-fs-2xl); }
      .nph-ui-h3 { font-size: var(--nph-ui-fs-lg); text-transform: uppercase; letter-spacing: 0.6px; color: var(--nph-ui-text-muted); }

      /* Display heading — Neopets-native Cafeteria face. For section headers /
         collapses / panel titles where you want the UI to feel integrated
         rather than utilitarian. Sits alongside h1/h2/h3 as a font-family
         choice, not a size step. */
      .nph-ui-h-display {
        margin: 0;
        font-family: var(--nph-ui-font-display);
        font-size: var(--nph-ui-fs-3xl);
        font-weight: 500;
        line-height: 1.2;
        letter-spacing: 0.3px;
        text-transform: none;
        color: var(--nph-ui-text-hover, var(--nph-ui-text));
      }

      /* Body font is set on every framework surface that bypasses
         .nph-ui-themed inheritance (floating menus, tooltips, popovers,
         windows attached directly to document.body). Without this, those
         surfaces inherited the host page font — Neopets pages without a
         font-family on the body fall back to Times New Roman. */
      .nph-ui-body,
      .nph-ui-tooltip,
      .nph-ui-popover {
        font-family: var(--nph-ui-font-body);
      }

      .nph-ui-body      { font-size: var(--nph-ui-fs-lg); color: var(--nph-ui-text); line-height: 1.5; }
      .nph-ui-text-sm   { font-size: var(--nph-ui-fs-md); }
      .nph-ui-text-xs   { font-size: var(--nph-ui-fs-sm); }
      .nph-ui-text-xxs  { font-size: var(--nph-ui-fs-xs); }

      .nph-ui-text-dim     { color: var(--nph-ui-text-dim); }
      .nph-ui-text-muted   { color: var(--nph-ui-text-muted); }
      .nph-ui-text-success { color: var(--nph-ui-color-success); }
      .nph-ui-text-info    { color: var(--nph-ui-color-info); }
      .nph-ui-text-warn    { color: var(--nph-ui-color-warning); }
      .nph-ui-text-error   { color: var(--nph-ui-color-error); }

      .nph-ui-text-bold     { font-family: var(--nph-ui-font-body-bold); }
      .nph-ui-text-mono     { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
      .nph-ui-text-ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

      /* Section heading — the standard "this is a section title" look.
         Used by collapse-section titles, module-card names, and anywhere
         a heading needs to read as a section divider in display font.
         Single source of truth so consumers don't reinvent the type. */
      .nph-ui-heading {
        font-family: var(--nph-ui-font-display);
        font-size: var(--nph-ui-fs-2xl); font-weight: 500;
        letter-spacing: 0.3px;
      }

      /* Tab-style text — the typography .nph-ui-tab uses (Palanquin family,
         13px / 500 / 0.2px tracking), pulled out so any consumer that
         wants the same look without the tab's padding + bottom-border
         layout can apply this class instead. SSW shop-name links use it
         to read as compact in-table nav.
         color:inherit + text-decoration:none keep anchor elements from
         falling back to the browser's default blue + underline; the
         anchor-specific hover rule restores underline as the interactive
         affordance. */
      .nph-ui-text-tab {
        font-family: var(--nph-ui-font-tab);
        font-size: var(--nph-ui-fs-lg); font-weight: 500;
        letter-spacing: 0.2px;
        color: inherit;
        text-decoration: none;
      }
      a.nph-ui-text-tab:hover {
        color: var(--nph-ui-tab-fg-active);
        text-decoration: underline;
      }

      /* Section padding — drop on any container that should sit on the
         canonical inset grid (collapse bodies for text content, sub-cards,
         etc.). Row components like .nph-config-row use the same x-token
         directly so a row inside a non-padded body lines up with a padded
         sibling above it without nesting. */
      .nph-ui-pad { padding: var(--nph-ui-section-pad-y) var(--nph-ui-section-pad-x); }

      .nph-ui-link {
        color: inherit; text-decoration: none; cursor: pointer;
      }
      .nph-ui-link:hover { color: var(--nph-ui-text-hover); text-decoration: underline; }

      /* ── Layout helpers ─────────────────────────────────────────────── */

      .nph-ui-stack    { display: flex; flex-direction: column; gap: 8px; }
      .nph-ui-stack-sm { display: flex; flex-direction: column; gap: 4px; }
      .nph-ui-stack-lg { display: flex; flex-direction: column; gap: 16px; }

      .nph-ui-row      { display: flex; align-items: center; gap: 8px; }
      .nph-ui-row-between { display: flex; align-items: center; justify-content: space-between; gap: 8px; }

      .nph-ui-grid {
        display: grid; gap: 8px;
        grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      }

      .nph-ui-divider {
        height: 1px; width: 100%;
        background: var(--nph-ui-separator);
        border: 0; margin: 8px 0;
      }

      /* Inset note box — softly outlined surface used by modules for
         inline hints, action confirmations, etc. Resolves tokens inside
         any .nph-ui-themed scope. */
      .nph-ui-infobox {
        background: var(--nph-ui-bg-hover); border: 1px solid var(--nph-ui-border);
        border-radius: var(--nph-ui-radius-sm); padding: 4px 8px; margin: 4px 0;
      }

      .nph-ui-toolbar {
        display: flex; align-items: center; gap: 6px;
        /* Horizontal inset matches .nph-ui-pad (--nph-ui-section-pad-x) so
           toolbars line up with padded sections; vertical stays compact. */
        padding: 8px var(--nph-ui-section-pad-x);
        border-bottom: 1px solid var(--nph-ui-separator);
      }

      .nph-ui-empty {
        /* Pad on the canonical section grid (same vars as .nph-ui-pad) so the
           empty state lines up with sibling padded content. */
        padding: var(--nph-ui-section-pad-y) var(--nph-ui-section-pad-x); text-align: center;
        color: var(--nph-ui-text-dim); font-size: var(--nph-ui-fs-md);
      }

      /* Sticky Cafeteria-style heading for grouped lists (date groups,
         categories, etc.). Self-contained — the element IS the bar. For
         heading structures with siblings (chevron + title + meta, as in
         collapseHTML), apply the typography rules to the inner title and
         the sticky+bg+border to the outer wrapper directly. */
      .nph-ui-section-heading {
        padding: 8px 20px;
        font-family: var(--nph-ui-font-display);
        font-size: var(--nph-ui-fs-2xl); font-weight: 500;
        letter-spacing: 0.3px; text-transform: none;
        color: var(--nph-ui-text-hover);
        background: var(--nph-ui-bg-hover);
        border-bottom: 1px solid var(--nph-ui-separator);
        position: sticky; top: 0; z-index: 1;
      }

      /* ── List rows (clickable list items with separators) ──────────── */

      .nph-ui-list-row {
        display: flex; align-items: center; gap: 8px;
        padding: 5px 12px;
        cursor: pointer; user-select: none;
        transition: background .1s;
        border-bottom: 1px solid var(--nph-ui-separator);
      }
      .nph-ui-list-row:last-child { border-bottom: none; }
      .nph-ui-list-row:hover { background: var(--nph-ui-bg-hover); }
      .nph-ui-list-row.is-active { background: var(--nph-ui-bg-hover); }
      .nph-ui-list-row[hidden] { display: none; }

      /* ── Surface base ──────────────────────────────────────────────── */

      .nph-ui-surface {
        background: var(--nph-ui-bg);
        border: 1px solid var(--nph-ui-border);
        border-radius: var(--nph-ui-radius-md);
        color: var(--nph-ui-text);
        box-shadow: 0 2px 6px var(--nph-ui-shadow);
      }

      /* ── Cards ─────────────────────────────────────────────────────── */

      .nph-ui-card {
        background: var(--nph-ui-card-bg);
        border: 1px solid var(--nph-ui-card-border);
        border-radius: var(--nph-ui-card-radius);
        padding: var(--nph-ui-card-pad);
        color: var(--nph-ui-text);
        font-family: var(--nph-ui-font-body);
        display: flex; flex-direction: column; gap: 6px;
        /* Defend against Neopets old-layout body { text-align: center }. */
        text-align: left;
      }
      .nph-ui-card-elevated { box-shadow: 0 2px 8px var(--nph-ui-shadow); }
      .nph-ui-card-flat     { box-shadow: none; }
      .nph-ui-card-interactive { cursor: pointer; transition: border-color .12s, background .12s; }
      .nph-ui-card-interactive:hover { background: var(--nph-ui-bg-hover); }

      .nph-ui-card-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .nph-ui-card-title  { font-weight: 600; color: var(--nph-ui-text-hover); font-size: var(--nph-ui-fs-lg); }
      .nph-ui-card-body   { font-size: var(--nph-ui-fs-lg); color: var(--nph-ui-text); }
      .nph-ui-card-footer { display: flex; align-items: center; gap: 6px; margin-top: 4px; }

      /* ── Panels (in-flow surface with header/body) ─────────────────── */

      .nph-ui-panel {
        background: var(--nph-ui-panel-bg);
        border: 1px solid var(--nph-ui-panel-border);
        border-radius: var(--nph-ui-panel-radius);
        color: var(--nph-ui-text);
        font-family: var(--nph-ui-font-body);
        display: flex; flex-direction: column; overflow: hidden;
        /* Defend against Neopets old-layout body { text-align: center }. */
        text-align: left;
      }
      .nph-ui-panel-header {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 8px 12px;
        background: var(--nph-ui-panel-header-bg);
        border-bottom: 1px solid var(--nph-ui-separator);
        font-weight: 600; color: var(--nph-ui-text-hover); font-size: var(--nph-ui-fs-lg);
      }
      .nph-ui-panel-title    { display: flex; align-items: center; gap: 6px; }
      .nph-ui-panel-actions  { display: flex; align-items: center; gap: 4px; }
      .nph-ui-panel-body     { padding: 12px; }
      .nph-ui-panel-body-flush { padding: 0; }
      .nph-ui-panel-footer {
        padding: 8px 12px;
        border-top: 1px solid var(--nph-ui-separator);
        display: flex; align-items: center; justify-content: flex-end; gap: 6px;
      }

      /* ── Modal (overlay-centered) ──────────────────────────────────── */

      .nph-ui-modal-overlay {
        position: fixed; inset: 0; z-index: 95000;
        background: rgba(0,0,0,.5);
        display: flex; align-items: center; justify-content: center;
      }
      /* No-dim variant for command-palette / floaty-picker overlays that
         should feel lightweight and non-blocking (no darkened backdrop). */
      .nph-ui-modal-overlay-clear { background: transparent; }
      .nph-ui-modal {
        background: var(--nph-ui-bg);
        border: 1px solid var(--nph-ui-border);
        border-radius: var(--nph-ui-radius);
        box-shadow: 0 12px 40px var(--nph-ui-shadow);
        color: var(--nph-ui-text);
        font-family: var(--nph-ui-font-body);
        display: flex; flex-direction: column;
        max-width: 92vw; max-height: 90vh; min-width: 320px;
        overflow: hidden;
        /* Defend against Neopets old-layout body { text-align: center }. */
        text-align: left;
      }
      .nph-ui-modal-header {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 10px 16px;
        border-bottom: 1px solid var(--nph-ui-separator);
        font-weight: 600; color: var(--nph-ui-text-hover); font-size: var(--nph-ui-fs-xl);
      }
      .nph-ui-modal-body   { padding: 12px 16px; overflow-y: auto; flex: 1; }
      .nph-ui-modal-footer {
        padding: 10px 16px;
        border-top: 1px solid var(--nph-ui-separator);
        display: flex; align-items: center; justify-content: flex-end; gap: 6px;
      }
      .nph-ui-modal-close {
        background: transparent; border: 0; box-shadow: none;
        cursor: pointer;
        color: var(--nph-ui-text-muted); font-size: var(--nph-ui-fs-4xl); line-height: 1;
        padding: 4px 6px; border-radius: var(--nph-ui-radius-sm);
      }
      .nph-ui-modal-close:hover { color: var(--nph-ui-text-hover); background: var(--nph-ui-bg-hover); }

      /* Window atoms (.nph-ui-window*) live in lib/ui/components/window.user.js
         — that file owns both the factory and the CSS. Palette retains only
         the design tokens (--nph-ui-window-border / --nph-ui-window-header-bg)
         used by btn-primary / tab-active / collapse-header references. */

      /* ── Popover base (context menu, dropdown menu, tooltip) ───────── */

      .nph-ui-popover {
        position: absolute; z-index: 95001;
        background: var(--nph-ui-bg);
        border: 1px solid var(--nph-ui-border);
        border-radius: var(--nph-ui-radius-sm);
        box-shadow: 0 6px 20px var(--nph-ui-shadow);
        color: var(--nph-ui-text);
        font-family: var(--nph-ui-font-body);
        /* Defend against Neopets old-layout body { text-align: center }. */
        text-align: left;
      }

      /* ── Buttons ───────────────────────────────────────────────────── */

      .nph-ui-btn {
        display: inline-flex; align-items: center; justify-content: center; gap: 4px;
        padding: var(--nph-ui-btn-pad-y) var(--nph-ui-btn-pad-x);
        background: var(--nph-ui-btn-bg);
        color: var(--nph-ui-btn-fg);
        border: var(--nph-ui-btn-border-width) solid var(--nph-ui-btn-border);
        border-radius: var(--nph-ui-btn-radius);
        box-shadow: 0 var(--nph-ui-btn-shadow-y) 0 var(--nph-ui-btn-shadow-color);
        /* font-family is set explicitly (not inherited) because form controls
           reset their font, and legacy Neopets pages declare an UNLAYERED
           input/button font-family (Verdana) that beats our @layer base themed
           rule. Declaring it here on the unlayered atom (specificity 0,1,0) is
           what actually overrides that page default. */
        font-family: var(--nph-ui-font-body);
        font-size: var(--nph-ui-fs-sm); font-weight: 500; line-height: 1.2;
        cursor: pointer; user-select: none;
        transition: filter .12s, background .12s, color .12s;
      }
      /* Hover keeps the variant's own bg (filter does the brighten) but the
         plain button falls back to --nph-ui-bg-hover for a visible shift, since
         brightness(1.1) on a near-white default bg is barely perceptible. */
      .nph-ui-btn:hover:not(:disabled) { filter: brightness(1.1); background: var(--nph-ui-btn-bg-hover, var(--nph-ui-bg-hover)); }
      .nph-ui-btn:active:not(:disabled) {
        box-shadow: 0 calc(var(--nph-ui-btn-shadow-y) / 2) 0 var(--nph-ui-btn-shadow-color);
        transform: translateY(calc(var(--nph-ui-btn-shadow-y) / 2));
        filter: none;
      }
      .nph-ui-btn:disabled { opacity: .5; cursor: not-allowed; }
      .nph-ui-btn:focus-visible { outline: 2px solid var(--nph-ui-window-header-bg); outline-offset: 1px; }

      /* Anchors styled as buttons (a.nph-ui-btn): legacy Neopets ships a global
         A:Link, A:Visited { color } rule (specificity 0,1,1) that outranks the
         atom's plain .nph-ui-btn color (0,1,0) and tints the label with the page
         link color. Re-assert the fg token for every link state at higher
         specificity (0,2,1) so the button keeps its own text color. Reads the
         same --nph-ui-btn-fg token, so one rule covers all colored variants. */
      a.nph-ui-btn:link, a.nph-ui-btn:visited,
      a.nph-ui-btn:hover, a.nph-ui-btn:active, a.nph-ui-btn:focus {
        color: var(--nph-ui-btn-fg);
      }

      /* Flat variant — no drop shadow, thin border. For dense toolbars and
         places where the tactile chunk feels heavy. */
      .nph-ui-btn-flat {
        --nph-ui-btn-shadow-y: 0px;
        --nph-ui-btn-border-width: 1px;
      }

      /* .nph-ui-btn-sm removed — small sizing is now the default. The
         class name remains a harmless no-op if any legacy consumer is
         still applying it; new markup should drop it entirely. */
      .nph-ui-btn-lg { --nph-ui-btn-pad-y: 8px; --nph-ui-btn-pad-x: 16px; font-size: var(--nph-ui-fs-lg); }

      /* Colored variants only retint background + foreground; border + drop
         shadow inherit the default (--nph-ui-text) so they keep the same dark
         frame + tactile drop as plain and active buttons. */
      .nph-ui-btn-primary { --nph-ui-btn-bg: var(--nph-ui-window-header-bg); --nph-ui-btn-bg-hover: var(--nph-ui-window-header-bg); --nph-ui-btn-fg: var(--nph-ui-window-header-fg); }
      .nph-ui-btn-success { --nph-ui-btn-bg: var(--nph-ui-color-success); --nph-ui-btn-bg-hover: var(--nph-ui-color-success); --nph-ui-btn-fg: #fff; }
      .nph-ui-btn-info    { --nph-ui-btn-bg: var(--nph-ui-color-info);    --nph-ui-btn-bg-hover: var(--nph-ui-color-info);    --nph-ui-btn-fg: #fff; }
      .nph-ui-btn-danger  { --nph-ui-btn-bg: var(--nph-ui-color-error);   --nph-ui-btn-bg-hover: var(--nph-ui-color-error);   --nph-ui-btn-fg: #fff; }
      .nph-ui-btn-warn    { --nph-ui-btn-bg: var(--nph-ui-color-warning); --nph-ui-btn-bg-hover: var(--nph-ui-color-warning); --nph-ui-btn-fg: #111; }
      .nph-ui-btn-ghost   { --nph-ui-btn-bg: transparent; --nph-ui-btn-fg: var(--nph-ui-text); --nph-ui-btn-border: transparent; --nph-ui-btn-shadow-y: 0px; }
      .nph-ui-btn-ghost:hover:not(:disabled) { background: var(--nph-ui-bg-hover); }

      /* Strip every base button visual so a button can carry custom
         (or no) chrome. Use this as the base for any icon-only / close /
         dismiss / inline-text-styled <button> that should NOT inherit
         the framework's button look — composes with the specific class
         that adds whatever look IS wanted:
           <button class="nph-ui-btn-bare nph-feed-dismiss">×</button>
         Solves the "drop shadow leaking onto bare buttons" issue cleanly
         instead of every bare-button class manually resetting four props. */
      .nph-ui-btn-bare {
        background: transparent; border: 0; box-shadow: none;
        border-radius: 0; padding: 0;
      }
      .nph-ui-btn-bare:hover:not(:disabled) { filter: none; }

      .nph-ui-btn-icon {
        --nph-ui-btn-pad-y: 4px; --nph-ui-btn-pad-x: 4px;
        width: 24px; height: 24px;
        border-radius: 50%;
      }

      /* Button-group and active-state rules target both bare <button>
         children (themed-container path) AND the explicit .nph-ui-btn
         class (utility path) so consumers can use either model. The
         :is() group keeps the selectors readable; no specificity bump
         since each branch is one class/element. */
      .nph-ui-btn-group { display: inline-flex; }
      .nph-ui-btn-group > :is(button, .nph-ui-btn) {
        border-radius: 0; margin-left: calc(-1 * var(--nph-ui-btn-border-width));
      }
      .nph-ui-btn-group > :is(button, .nph-ui-btn):first-child {
        border-top-left-radius: var(--nph-ui-btn-radius);
        border-bottom-left-radius: var(--nph-ui-btn-radius);
        margin-left: 0;
      }
      .nph-ui-btn-group > :is(button, .nph-ui-btn):last-child {
        border-top-right-radius: var(--nph-ui-btn-radius);
        border-bottom-right-radius: var(--nph-ui-btn-radius);
      }
      .nph-ui-btn-group > :is(button, .nph-ui-btn).is-active {
        background: var(--nph-ui-window-header-bg); color: var(--nph-ui-window-header-fg);
        z-index: 1;
      }
      /* Solo toggle button (outside a btn-group) — same active treatment so
         filter buttons and mode toggles can be a plain <button> (inside
         .nph-ui-themed) or .nph-ui-btn with .is-active, instead of a
         separate atom. Active bg tracks --nph-ui-window-header-bg so
         toggled state matches both the window chrome and primary actions. */
      .nph-ui-themed button.is-active,
      .nph-ui-btn.is-active {
        --nph-ui-btn-bg: var(--nph-ui-window-header-bg);
        --nph-ui-btn-bg-hover: var(--nph-ui-window-header-bg);
        --nph-ui-btn-fg: var(--nph-ui-window-header-fg);
      }

      /* ── Inputs ────────────────────────────────────────────────────── */

      /* Padding + font default to small-size values — the "-sm" variant
         was effectively the framework default in every consumer. The
         .nph-ui-input-sm class is now a no-op alias; use .nph-ui-input-lg
         to opt up. */
      .nph-ui-input, .nph-ui-textarea, .nph-ui-select {
        display: block; width: 100%; box-sizing: border-box;
        padding: 3px 8px;
        background: var(--nph-ui-input-bg);
        color: var(--nph-ui-input-fg);
        border: var(--nph-ui-input-border-width) solid var(--nph-ui-input-border);
        border-radius: var(--nph-ui-input-radius);
        /* Explicit family (not 'inherit') — legacy Neopets pages set
           'input { font-family: ... }' globally and form controls don't
           inherit font from the page by default, so 'inherit' would still
           lose to the legacy global on cascade. Hard-binding to the body
           token keeps NPH inputs consistent across legacy + redesign. */
        font-size: var(--nph-ui-fs-sm); font-family: var(--nph-ui-font-body); line-height: 1.4;
        transition: border-color .12s, box-shadow .12s;
      }
      .nph-ui-input:focus, .nph-ui-textarea:focus, .nph-ui-select:focus {
        /* 1px border + 1px inset shadow = a continuous 2px focus band on
           the inside edge. box-shadow doesn't touch layout, border-color
           seams the outer 1px with the inner shadow. */
        box-shadow: inset 0 0 0 1px var(--nph-ui-input-focus);
        border-color: var(--nph-ui-input-focus);
        outline: 0;
      }
      /* Placeholder defense — Neopets ships an unlayered ::placeholder
         rule that beats anything in @layer base on the cascade, so we
         declare these unlayered too with a class-anchored selector that
         out-specifies the global. Covers both class-driven inputs
         (.nph-ui-input) and themed bare elements. font-size:inherit makes
         the placeholder track whatever size the input itself resolved to. */
      .nph-ui-input::placeholder,
      .nph-ui-textarea::placeholder,
      .nph-ui-themed input::placeholder,
      .nph-ui-themed textarea::placeholder {
        color: var(--nph-ui-text-dim);
        font-size: inherit;
        font-family: inherit;
      }
      /* Font defense — same cascade problem as the placeholder defense above:
         the legacy Neopets global 'input/select/textarea { font-family: ... }'
         is UNLAYERED, so it beats the @layer base themed rule regardless of
         specificity, and bare themed controls fall back to the host-page font
         (legacy vs HTML5 redesign render differently). Re-pin family + size
         UNLAYERED here so every NPH input/select/textarea renders the body
         font/size consistently. (The .nph-ui-input/-select/-textarea atom
         classes are already unlayered and unaffected.) */
      .nph-ui-themed input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="color"]):not([type="button"]):not([type="submit"]):not([type="reset"]),
      .nph-ui-themed textarea,
      .nph-ui-themed select {
        font-family: var(--nph-ui-font-body);
        font-size: var(--nph-ui-fs-sm);
      }
      /* .nph-ui-*-sm classes removed — small sizing is the default now.
         The padding-right bump for .nph-ui-select still needs to apply
         since the caret graphic eats horizontal space. */
      .nph-ui-textarea  { resize: vertical; min-height: 60px; font-family: var(--nph-ui-font-body); }
      /* Code-editor variant — monospace face, taller default surface, looser
         padding. Drop on any textarea that's a writing surface for code /
         CSS / JSON rather than free-form prose. */
      .nph-ui-textarea-code {
        font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
        min-height: 100px; padding: 8px; line-height: 1.5;
      }
      .nph-ui-select    { appearance: none; padding-right: 22px;
        background-image: linear-gradient(45deg, transparent 50%, currentColor 50%),
                          linear-gradient(135deg, currentColor 50%, transparent 50%);
        background-position: calc(100% - 14px) calc(50% - 2px), calc(100% - 9px) calc(50% - 2px);
        background-size: 5px 5px, 5px 5px;
        background-repeat: no-repeat;
      }

      .nph-ui-search {
        position: relative;
      }
      .nph-ui-search > .nph-ui-input { padding-left: 26px; }
      .nph-ui-search::before {
        content: "\\1F50D"; position: absolute; left: 7px; top: 50%;
        transform: translateY(-50%); font-size: var(--nph-ui-fs-sm); opacity: .55;
        pointer-events: none;
      }

      .nph-ui-field   { display: flex; flex-direction: column; gap: 4px; }
      .nph-ui-label   { font-size: var(--nph-ui-fs-sm); color: var(--nph-ui-text-muted); font-weight: 500; }
      .nph-ui-hint    { font-size: var(--nph-ui-fs-sm); color: var(--nph-ui-text-dim); line-height: 1.4; }
      .nph-ui-field-error { color: var(--nph-ui-color-error); }

      /* ── Checkbox / Radio / Switch ─────────────────────────────────── */

      .nph-ui-checkbox, .nph-ui-radio {
        appearance: none; -webkit-appearance: none;
        width: 14px; height: 14px;
        border: 1px solid var(--nph-ui-border);
        background: var(--nph-ui-bg);
        cursor: pointer; display: inline-block; vertical-align: middle;
        position: relative; flex-shrink: 0;
      }
      .nph-ui-checkbox { border-radius: 3px; }
      .nph-ui-radio    { border-radius: 50%; }
      .nph-ui-checkbox:checked, .nph-ui-radio:checked {
        background: var(--nph-ui-checkbox); border-color: var(--nph-ui-checkbox);
      }
      .nph-ui-checkbox:checked::after {
        content: "\\2713"; position: absolute; inset: 0;
        display: flex; align-items: center; justify-content: center;
        color: #fff; font-size: var(--nph-ui-fs-xs); font-weight: bold; line-height: 1;
      }
      .nph-ui-radio:checked::after {
        content: ""; position: absolute; inset: 3px;
        background: #fff; border-radius: 50%;
      }

      .nph-ui-switch {
        --w: 28px; --h: 16px;
        appearance: none; -webkit-appearance: none;
        position: relative; display: inline-block;
        width: var(--w); height: var(--h); flex-shrink: 0;
        background: var(--nph-ui-border);
        border-radius: 999px; cursor: pointer;
        transition: background .15s;
      }
      .nph-ui-switch::after {
        content: ""; position: absolute; top: 1px; left: 1px;
        width: calc(var(--h) - 2px); height: calc(var(--h) - 2px);
        background: #fff; border-radius: 50%;
        transition: transform .15s;
        box-shadow: 0 1px 2px rgba(0,0,0,.3);
      }
      .nph-ui-switch:checked { background: var(--nph-ui-checkbox); }
      .nph-ui-switch:checked::after { transform: translateX(calc(var(--w) - var(--h))); }

      /* Collapse atoms (.nph-ui-collapse*) + factory live in
         lib/ui/components/collapse.user.js (factory, HTML helper, click
         binder, and CSS all co-located there). */

      /* ── Tabs ──────────────────────────────────────────────────────── */

      .nph-ui-tabs {
        display: flex; align-items: stretch; gap: 0;
        /* No container padding — tab insets are now fully token-driven on the
           individual .nph-ui-tab (horizontal --nph-ui-tab-pad-x, vertical
           --nph-ui-tab-pad-y). The first tab is widened to the full section
           inset (--nph-ui-section-pad-x) via the :first-child rule so its
           label still aligns with the content margin below, while the rest of
           the strip keeps the compact horizontal pad (no extra width). */
        /* Inset shadow paints the separator line inside the box, so it
           doesn't add to the outer height. Prevents 1px overflow caused by
           the prior border-bottom + tab margin-bottom: -1px overlap trick
           getting clipped by overflow-x: auto. */
        box-shadow: inset 0 -1px 0 var(--nph-ui-separator);
        overflow-x: auto; scrollbar-width: thin;
      }
      .nph-ui-tab {
        /* Token-driven padding: vertical = section pad-y (matches the canonical
           inset grid), horizontal = the compact tab pad. The 1px optical bottom
           trim (7px vs 8px) is folded into the symmetric pad-y for simplicity. */
        padding: var(--nph-ui-tab-pad-y) var(--nph-ui-tab-pad-x);
        color: var(--nph-ui-tab-fg);
        background: transparent; border: 0; cursor: pointer;
        font-family: var(--nph-ui-font-tab);
        font-size: var(--nph-ui-fs-lg); font-weight: 500;
        letter-spacing: 0.2px;
        border-bottom: 3px solid transparent;
        border-radius: 0;
        box-shadow: none;
        white-space: nowrap;
        transition: color .12s, border-color .12s;
      }
      /* First tab carries the full section inset so its label lines up with the
         padded content below the tab bar; inter-tab spacing is unaffected. */
      .nph-ui-tabs > .nph-ui-tab:first-child { padding-left: var(--nph-ui-section-pad-x); }
      .nph-ui-tab:hover { color: var(--nph-ui-tab-fg-active); }
      .nph-ui-tab.is-active {
        color: var(--nph-ui-tab-fg-active);
        border-bottom-color: var(--nph-ui-tab-indicator);
      }
      .nph-ui-tab-panel { display: none; }
      .nph-ui-tab-panel.is-active { display: block; }

      /* Menu atoms (.nph-ui-menu*) + factory live in
         lib/ui/components/menu.user.js — palette retains only the design
         tokens (--nph-ui-menu-bg / -fg / -hover / -border) consumed there. */

      /* ── Tooltip ───────────────────────────────────────────────────── */

      .nph-ui-tooltip {
        position: absolute; z-index: 95500;
        max-width: 240px;
        padding: 5px 8px;
        background: var(--nph-ui-text);
        color: var(--nph-ui-bg);
        border-radius: var(--nph-ui-radius-sm);
        font-size: var(--nph-ui-fs-sm); line-height: 1.3;
        box-shadow: 0 3px 10px var(--nph-ui-shadow);
        pointer-events: none;
      }

      /* ── Alerts ────────────────────────────────────────────────────── */

      .nph-ui-alert {
        display: flex; align-items: flex-start; gap: 8px;
        padding: 8px 12px;
        border: 1px solid var(--nph-ui-border);
        border-left-width: 3px;
        border-radius: var(--nph-ui-radius-sm);
        background: var(--nph-ui-bg-hover);
        font-size: var(--nph-ui-fs-md); color: var(--nph-ui-text); line-height: 1.4;
      }
      .nph-ui-alert-success { border-left-color: var(--nph-ui-color-success); }
      .nph-ui-alert-info    { border-left-color: var(--nph-ui-color-info); }
      .nph-ui-alert-warn    { border-left-color: var(--nph-ui-color-warning); }
      .nph-ui-alert-error   { border-left-color: var(--nph-ui-color-error); }
      .nph-ui-alert-icon    { flex-shrink: 0; font-size: var(--nph-ui-fs-xl); line-height: 1.2; }
      .nph-ui-alert-body    { flex: 1; }
      .nph-ui-alert-title   { font-weight: 600; margin-bottom: 2px; color: var(--nph-ui-text-hover); }

      /* ── Indicators ────────────────────────────────────────────────── */

      .nph-ui-badge {
        display: inline-flex; align-items: center; justify-content: center;
        min-width: 16px; height: 16px; padding: 0 5px;
        background: var(--nph-ui-text); color: var(--nph-ui-bg);
        border-radius: 999px;
        font-size: var(--nph-ui-fs-xs); font-weight: 600; line-height: 1;
      }
      .nph-ui-badge-error   { background: var(--nph-ui-color-error);   color: #fff; }
      .nph-ui-badge-warn    { background: var(--nph-ui-color-warning); color: #111; }
      .nph-ui-badge-success { background: var(--nph-ui-color-success); color: #fff; }
      .nph-ui-badge-info    { background: var(--nph-ui-color-info);    color: #fff; }
      .nph-ui-badge-muted   { background: var(--nph-ui-border);        color: var(--nph-ui-text); }

      .nph-ui-pill {
        display: inline-flex; align-items: center; gap: 4px;
        padding: 3px 10px;
        background: var(--nph-ui-bg-hover);
        color: var(--nph-ui-text);
        border: 1px solid var(--nph-ui-border);
        border-radius: 999px;
        font-size: var(--nph-ui-fs-sm); font-weight: 500;
      }
      .nph-ui-pill-sm { padding: 2px 7px; font-size: var(--nph-ui-fs-xs); }

      /* .nph-ui-chip removed — filter / mode toggles now use .nph-ui-btn
         (optionally inside .nph-ui-btn-group). Pills are reserved for
         non-interactive info badges. */

      .nph-ui-dot {
        display: inline-block; width: 8px; height: 8px;
        border-radius: 50%; flex-shrink: 0;
        background: var(--nph-ui-text-dim);
      }
      .nph-ui-dot-none      { background: transparent; }
      .nph-ui-dot-success { background: var(--nph-ui-color-success); }
      .nph-ui-dot-info    { background: var(--nph-ui-color-info); }
      .nph-ui-dot-warn    { background: var(--nph-ui-color-warning); }
      .nph-ui-dot-error   { background: var(--nph-ui-color-error); }
      .nph-ui-dot-available { background: var(--nph-ui-color-success); box-shadow: 0 0 4px var(--nph-ui-color-success); }
      .nph-ui-dot-done      { background: var(--nph-ui-color-neutral); }
      .nph-ui-dot-cooldown  { background: var(--nph-ui-color-warning); }

      .nph-ui-tag {
        display: inline-block; padding: 2px 6px;
        background: var(--nph-ui-bg-hover); color: var(--nph-ui-text-muted);
        border-radius: 3px;
        font-size: var(--nph-ui-fs-xs); font-weight: 500;
        text-transform: lowercase; letter-spacing: .3px;
      }

      /* Keyboard hint chip — monospace + thin border. For showing shortcuts
         (Esc, Ctrl+K, ⇧↵) in toolbars, footers, and menu rows. */
      .nph-ui-kbd {
        display: inline-block;
        padding: 1px 5px;
        font-family: ui-monospace, "SF Mono", Consolas, Monaco, monospace;
        font-size: var(--nph-ui-fs-xs);
        color: var(--nph-ui-text-dim);
        background: var(--nph-ui-bg);
        border: 1px solid var(--nph-ui-border);
        border-radius: 3px;
        line-height: 1.4;
      }

      /* ── Progress / Loader ─────────────────────────────────────────── */

      .nph-ui-progress {
        width: 100%; height: 6px;
        background: var(--nph-ui-bg-hover);
        border-radius: 999px; overflow: hidden;
      }
      .nph-ui-progress-bar {
        height: 100%;
        background: var(--nph-ui-text);
        transition: width .2s ease-out;
      }

      .nph-ui-loader {
        display: inline-block; width: 14px; height: 14px;
        border: 2px solid var(--nph-ui-border);
        border-top-color: var(--nph-ui-text);
        border-radius: 50%;
        animation: nph-ui-spin 0.7s linear infinite;
      }
      @keyframes nph-ui-spin {
        to { transform: rotate(360deg); }
      }

      /* Quick fade-in for newly inserted overlays / popovers. Drop on any
         element to give it a 120ms opacity ramp on mount. */
      .nph-ui-fade-in { animation: nph-ui-fade-in .12s ease-out; }
      @keyframes nph-ui-fade-in { from { opacity: 0; } to { opacity: 1; } }

      /* ═══════════════════════════════════════════════════════════════
         BASE LAYER — element-default styling inside .nph-ui-themed
         ─────────────────────────────────────────────────────────────
         Markup written inside a .nph-ui-themed container is themed
         automatically. Authors can drop in semantic HTML — <button>,
         <input>, <h1>, <a>, <p> — and get framework typography, colors,
         and chrome without applying utility classes.

         Element selectors are wrapped in :where() so they have zero
         specificity. That means any class-based override (a variant
         class like .nph-ui-btn-primary, or a component class like
         .nph-ui-tab) wins on equal terms — no specificity arms race.

         Because this whole block sits in @layer base, all named-layer
         utilities AND any unlayered module CSS beat it. During
         migration, module-specific class rules stay unlayered and
         continue working unchanged.

         Server-rendered or raw Neopets content embedded inside a themed
         container can opt out by wrapping in .nph-ui-raw — see the
         @layer overrides block below. */
      @layer base {
        /* ── Container baseline ──
           The themed container itself sets sensible text defaults so
           descendants that don't carry typography classes inherit a
           usable font-size / color / line-height from us instead of
           from the surrounding Neopets page (which is typically a
           large serif body type that doesn't fit panel chrome). */
        .nph-ui-themed {
          font-family: var(--nph-ui-font-body);
          font-size: var(--nph-ui-fs-md);
          line-height: 1.4;
          color: var(--nph-ui-text);
          /* Neopets old-layout pages set body { text-align: center } globally
             and it cascades into every descendant that doesn't reset it. NPH
             surfaces refuse that decision so labels/headers/rows don't drift. */
          text-align: left;
        }

        /* ── Headings ── */
        .nph-ui-themed :where(h1, h2, h3, h4, h5, h6) {
          font-family: var(--nph-ui-font-display);
          font-size: var(--nph-ui-fs-2xl); font-weight: 500;
          letter-spacing: 0.3px;
          color: var(--nph-ui-text);
          margin: 0;
        }

        /* ── Body text ── */
        .nph-ui-themed :where(p) {
          margin: 0; line-height: 1.5; color: var(--nph-ui-text);
        }
        .nph-ui-themed :where(ul, ol) { margin: 0; padding-left: 20px; }
        .nph-ui-themed :where(li)     { line-height: 1.5; }
        .nph-ui-themed :where(code, kbd, samp) {
          font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
          font-size: 0.92em;
        }
        .nph-ui-themed :where(hr) {
          border: 0; border-top: 1px solid var(--nph-ui-separator); margin: 8px 0;
        }

        /* ── Anchors ── */
        .nph-ui-themed :where(a) {
          color: inherit;
          text-decoration: none;
        }
        .nph-ui-themed :where(a):hover {
          color: var(--nph-ui-text-hover);
          text-decoration: underline;
        }

        /* ── Form controls (text-like inputs, textareas, selects) ──
           Excludes native chrome inputs (checkbox/radio/range/file/color)
           — authors expect those to render native; opt-in to themed
           versions via dedicated utility classes when available. */
        .nph-ui-themed :where(input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="color"]):not([type="button"]):not([type="submit"]):not([type="reset"])),
        .nph-ui-themed :where(textarea),
        .nph-ui-themed :where(select) {
          display: block; width: 100%; box-sizing: border-box;
          padding: 3px 8px;
          background: var(--nph-ui-input-bg);
          color: var(--nph-ui-input-fg);
          border: var(--nph-ui-input-border-width) solid var(--nph-ui-input-border);
          border-radius: var(--nph-ui-input-radius);
          /* Pin font-family to the body token rather than 'font: inherit' —
             on legacy pages, an unlayered global 'input { font-family: ... }'
             beats anything in @layer base, so 'inherit' falls through to
             the legacy font. The atom class already pins family explicitly
             for unlayered consumers; this matches. */
          font-family: var(--nph-ui-font-body); font-size: var(--nph-ui-fs-sm); line-height: 1.4;
          transition: border-color .12s, box-shadow .12s;
        }
        .nph-ui-themed :where(input, textarea, select):focus {
          box-shadow: inset 0 0 0 1px var(--nph-ui-input-focus);
          border-color: var(--nph-ui-input-focus);
          outline: 0;
        }
        .nph-ui-themed :where(input, textarea)::placeholder {
          color: var(--nph-ui-text-dim);
          font-size: inherit; font-family: inherit;
        }
        .nph-ui-themed :where(select) {
          appearance: none; padding-right: 26px;
          background-image: linear-gradient(45deg, transparent 50%, currentColor 50%),
                            linear-gradient(135deg, currentColor 50%, transparent 50%);
          background-position: calc(100% - 14px) calc(50% - 2px),
                               calc(100% - 9px)  calc(50% - 2px);
          background-size: 5px 5px, 5px 5px;
          background-repeat: no-repeat;
        }
        .nph-ui-themed :where(textarea) {
          resize: vertical; min-height: 60px;
        }

        /* ── Buttons ──
           Type=button/submit/reset inputs share the look so authors can
           use whichever they prefer. Framework component classes that
           shouldn't look button-y (.nph-ui-tab, .nph-ui-modal-close,
           etc.) still win via either specificity or the unlayered tier. */
        .nph-ui-themed :where(button),
        .nph-ui-themed :where(input[type="button"], input[type="submit"], input[type="reset"]) {
          display: inline-flex; align-items: center; justify-content: center; gap: 4px;
          padding: var(--nph-ui-btn-pad-y) var(--nph-ui-btn-pad-x);
          background: var(--nph-ui-btn-bg);
          color: var(--nph-ui-btn-fg);
          border: var(--nph-ui-btn-border-width) solid var(--nph-ui-btn-border);
          border-radius: var(--nph-ui-btn-radius);
          box-shadow: 0 var(--nph-ui-btn-shadow-y) 0 var(--nph-ui-btn-shadow-color);
          font-size: var(--nph-ui-fs-sm); font-weight: 500; line-height: 1.2;
          cursor: pointer; user-select: none;
          transition: filter .12s, background .12s, color .12s;
        }
        .nph-ui-themed :where(button):hover:not(:disabled),
        .nph-ui-themed :where(input[type="button"], input[type="submit"], input[type="reset"]):hover:not(:disabled) {
          filter: brightness(1.1); background: var(--nph-ui-btn-bg-hover, var(--nph-ui-bg-hover));
        }
        .nph-ui-themed :where(button):disabled,
        .nph-ui-themed :where(input[type="button"], input[type="submit"], input[type="reset"]):disabled {
          opacity: .5; cursor: not-allowed;
        }
        .nph-ui-themed :where(button):focus-visible {
          outline: 2px solid var(--nph-ui-window-header-bg); outline-offset: 1px;
        }

        /* ── Tables ── */
        .nph-ui-themed :where(table) {
          width: 100%; border-collapse: collapse;
        }
        .nph-ui-themed :where(th) {
          font-family: var(--nph-ui-font-display);
          font-size: var(--nph-ui-fs-2xl); font-weight: 500; letter-spacing: 0.3px;
          color: var(--nph-ui-text); text-align: left;
          padding: var(--nph-ui-section-pad-y) var(--nph-ui-section-pad-x);
          border-bottom: 1px solid var(--nph-ui-border);
          background: transparent;
        }
        .nph-ui-themed :where(td) {
          padding: var(--nph-ui-section-pad-y) var(--nph-ui-section-pad-x);
          border-bottom: 1px solid var(--nph-ui-border);
          color: var(--nph-ui-text);
        }
      }

      /* ═══════════════════════════════════════════════════════════════
         SORTABLE — placeholder & section-placeholder atoms
         ─────────────────────────────────────────────────────────────
         Consumed by NPH.ui.sortable() factory's default placeholder
         classes. Both have the dashed text-coloured outline; the item
         variant matches the height of a list row, the section variant
         has a taller min-height for grouped reorder zones. */
      .nph-ui-sortable-placeholder {
        height: 34px;
        border: 2px dashed var(--nph-ui-text);
        border-radius: var(--nph-ui-radius-md);
        background: transparent;
        margin-bottom: 4px;
      }
      .nph-ui-sortable-section-placeholder {
        border: 2px dashed var(--nph-ui-text);
        border-radius: var(--nph-ui-radius-md);
        margin: 4px 0;
        min-height: 40px;
      }

      /* ═══════════════════════════════════════════════════════════════
         OVERRIDES LAYER — .nph-ui-raw opt-out for embedded content
         ─────────────────────────────────────────────────────────────
         Server-rendered Neopets fragments embedded inside a themed
         container (SDB Vue page in an iframe, auction templates, etc.)
         can wrap in .nph-ui-raw to escape the framework's element rules.
         all: revert-layer strips the styles applied by base; further
         consumer overrides (utilities, unlayered) still apply, so
         authors retain control when they want it. */
      @layer overrides {
        .nph-ui-raw,
        .nph-ui-raw * {
          all: revert-layer;
        }
      }
    `;

    // Inject the palette stylesheet. We do it inline (not via NPH.ui.injectCSS)
    // because this layer may load before nph-ui.user.js depending on order.
    (function injectPaletteCSS() {
      if (document.getElementById('nph-ui-palette-styles')) return;
      var style = document.createElement('style');
      style.id = 'nph-ui-palette-styles';
      style.textContent = PALETTE_CSS;
      (document.head || document.documentElement).appendChild(style);
    })();

    // ─── Helpers ───────────────────────────────────────────────────────────

    function el(tag, opts) {
      var n = document.createElement(tag);
      if (!opts) return n;
      if (opts.className) n.className = opts.className;
      if (opts.text != null) n.textContent = opts.text;
      if (opts.html != null) n.innerHTML = opts.html;
      if (opts.attrs) for (var k in opts.attrs) n.setAttribute(k, opts.attrs[k]);
      if (opts.style) for (var sk in opts.style) n.style[sk] = opts.style[sk];
      if (opts.on) for (var ek in opts.on) n.addEventListener(ek, opts.on[ek]);
      if (opts.children) opts.children.forEach(function (c) { if (c) n.appendChild(c); });
      return n;
    }

    function appendContent(parent, content) {
      if (content == null) return;
      if (typeof content === 'string') { parent.innerHTML = content; return; }
      if (content instanceof Node) { parent.appendChild(content); return; }
      if (Array.isArray(content)) { content.forEach(function (c) { appendContent(parent, c); }); return; }
    }

    palette._el = el;
    palette._appendContent = appendContent;

    // ─── Composite factories ───────────────────────────────────────────────
    // Each returns the root element with a small handle API hung off it.

    // Card — content container. Returns root element.
    //   opts: { title, body, footer, variant: 'elevated'|'flat', interactive, className, onClick }
    NPH.ui.card = function (opts) {
      opts = opts || {};
      var classes = ['nph-ui-card'];
      if (opts.variant === 'elevated') classes.push('nph-ui-card-elevated');
      if (opts.variant === 'flat')     classes.push('nph-ui-card-flat');
      if (opts.interactive)            classes.push('nph-ui-card-interactive');
      if (opts.className)              classes.push(opts.className);

      var root = el('div', { className: classes.join(' ') });
      if (opts.onClick) root.addEventListener('click', opts.onClick);

      if (opts.title) {
        var header = el('div', { className: 'nph-ui-card-header' });
        header.appendChild(el('div', { className: 'nph-ui-card-title', text: opts.title }));
        if (opts.headerActions) appendContent(
          el('div', { className: 'nph-ui-card-actions' }), opts.headerActions
        ) && header.appendChild(header.lastChild);
        root.appendChild(header);
      }
      if (opts.body != null) {
        var bodyEl = el('div', { className: 'nph-ui-card-body' });
        appendContent(bodyEl, opts.body);
        root.appendChild(bodyEl);
        root.body = bodyEl;
      }
      if (opts.footer != null) {
        var footEl = el('div', { className: 'nph-ui-card-footer' });
        appendContent(footEl, opts.footer);
        root.appendChild(footEl);
      }
      return root;
    };

    // Panel — in-flow surface with header + body.
    //   opts: { title, body, headerActions, flushBody, footer, className }
    //   returns: root with .body, .header, .setTitle(t)
    NPH.ui.panel = function (opts) {
      opts = opts || {};
      var root = el('div', { className: 'nph-ui-panel' + (opts.className ? ' ' + opts.className : '') });

      var header = el('div', { className: 'nph-ui-panel-header' });
      var titleEl = el('div', { className: 'nph-ui-panel-title', text: opts.title || '' });
      header.appendChild(titleEl);
      if (opts.headerActions) {
        var actions = el('div', { className: 'nph-ui-panel-actions' });
        appendContent(actions, opts.headerActions);
        header.appendChild(actions);
      }
      root.appendChild(header);

      var bodyEl = el('div', {
        className: 'nph-ui-panel-body' + (opts.flushBody ? ' nph-ui-panel-body-flush' : '')
      });
      appendContent(bodyEl, opts.body);
      root.appendChild(bodyEl);

      if (opts.footer != null) {
        var footEl = el('div', { className: 'nph-ui-panel-footer' });
        appendContent(footEl, opts.footer);
        root.appendChild(footEl);
      }

      root.header = header;
      root.body   = bodyEl;
      root.setTitle = function (t) { titleEl.textContent = t; };
      return root;
    };

    // Modal — overlay-centered surface with focus trap + ESC close.
    //   opts: { title, body, footer, onClose, closeOnBackdrop (default true) }
    //   returns: root with .open(), .close(), .body
    NPH.ui.modal = function (opts) {
      opts = opts || {};
      var overlay = el('div', { className: 'nph-ui-modal-overlay' });
      var modal   = el('div', { className: 'nph-ui-modal' });

      var header = el('div', { className: 'nph-ui-modal-header' });
      header.appendChild(el('div', { text: opts.title || '' }));
      var closeBtn = el('button', {
        className: 'nph-ui-modal-close', html: '&times;', attrs: { 'aria-label': 'Close' }
      });
      header.appendChild(closeBtn);
      modal.appendChild(header);

      var bodyEl = el('div', { className: 'nph-ui-modal-body' });
      appendContent(bodyEl, opts.body);
      modal.appendChild(bodyEl);

      if (opts.footer != null) {
        var footEl = el('div', { className: 'nph-ui-modal-footer' });
        appendContent(footEl, opts.footer);
        modal.appendChild(footEl);
      }

      overlay.appendChild(modal);

      function close() {
        if (!overlay.isConnected) return;
        overlay.remove();
        document.removeEventListener('keydown', onKey);
        if (opts.onClose) opts.onClose();
      }
      function onKey(e) { if (e.key === 'Escape') close(); }

      closeBtn.addEventListener('click', close);
      if (opts.closeOnBackdrop !== false) {
        overlay.addEventListener('click', function (e) {
          if (e.target === overlay) close();
        });
      }

      overlay.open = function () {
        document.body.appendChild(overlay);
        document.addEventListener('keydown', onKey);
        return overlay;
      };
      overlay.close = close;
      overlay.body  = bodyEl;
      overlay.setTitle = function (t) { header.firstChild.textContent = t; };
      return overlay;
    };

    // NPH.ui.collapse / collapseHTML / bindCollapses moved to
    // lib/ui/components/collapse.user.js (factory + HTML helper + CSS).
    // NPH.ui.menu / contextMenu / dropdown moved to
    // lib/ui/components/menu.user.js (factory + CSS + legacy aliases).

    // Tabs — header bar + matching panels.
    //   opts: { tabs: [{ id, label, content }], active, onChange }
    //   returns: { el, panels, setActive(id), getActive() }
    NPH.ui.tabs = function (opts) {
      opts = opts || {};
      var tabs = opts.tabs || [];
      var activeId = opts.active || (tabs[0] && tabs[0].id);

      var root = el('div', { className: 'nph-ui-tabs-root' });
      var bar  = el('div', { className: 'nph-ui-tabs' });
      var pane = el('div', { className: 'nph-ui-tab-panels' });

      var tabButtons = {};
      var tabPanels  = {};

      tabs.forEach(function (t) {
        var btn = el('button', {
          className: 'nph-ui-tab' + (t.id === activeId ? ' is-active' : ''),
          text: t.label, attrs: { 'data-tab': t.id, type: 'button' }
        });
        btn.addEventListener('click', function () { setActive(t.id); });
        bar.appendChild(btn);
        tabButtons[t.id] = btn;

        var panel = el('div', {
          className: 'nph-ui-tab-panel' + (t.id === activeId ? ' is-active' : ''),
          attrs: { 'data-tab-panel': t.id }
        });
        appendContent(panel, t.content);
        pane.appendChild(panel);
        tabPanels[t.id] = panel;
      });

      function setActive(id) {
        if (!tabButtons[id] || id === activeId) return;
        tabButtons[activeId] && tabButtons[activeId].classList.remove('is-active');
        tabPanels[activeId]  && tabPanels[activeId].classList.remove('is-active');
        tabButtons[id].classList.add('is-active');
        tabPanels[id].classList.add('is-active');
        activeId = id;
        if (opts.onChange) opts.onChange(id);
      }

      root.appendChild(bar);
      root.appendChild(pane);
      root.bar       = bar;
      root.panels    = tabPanels;
      root.setActive = setActive;
      root.getActive = function () { return activeId; };
      return root;
    };

    // Alert — inline message box.
    //   opts: { variant: 'info'|'success'|'warn'|'error', title, body, icon }
    NPH.ui.alert = function (opts) {
      opts = opts || {};
      var v = opts.variant || 'info';
      var defaultIcons = { info: 'ⓘ', success: '✓', warn: '⚠', error: '✕' };
      var root = el('div', { className: 'nph-ui-alert nph-ui-alert-' + v });
      root.appendChild(el('span', { className: 'nph-ui-alert-icon', text: opts.icon || defaultIcons[v] || 'ⓘ' }));
      var bodyWrap = el('div', { className: 'nph-ui-alert-body' });
      if (opts.title) bodyWrap.appendChild(el('div', { className: 'nph-ui-alert-title', text: opts.title }));
      if (opts.body != null) {
        var msg = el('div');
        appendContent(msg, opts.body);
        bodyWrap.appendChild(msg);
      }
      root.appendChild(bodyWrap);
      return root;
    };

    // Tooltip — attach a hover tooltip to an element.
    //   opts: { anchor, text, placement: 'top'|'bottom' (default 'top') }
    //   returns: { destroy() }
    NPH.ui.tooltip = function (opts) {
      opts = opts || {};
      if (!opts.anchor) return { destroy: function () {} };
      var tip = null;
      function show() {
        if (tip) return;
        tip = el('div', { className: 'nph-ui-tooltip', text: opts.text || '' });
        document.body.appendChild(tip);
        var rect = opts.anchor.getBoundingClientRect();
        var x = rect.left + rect.width / 2 - tip.offsetWidth / 2;
        var y = opts.placement === 'bottom'
          ? rect.bottom + 6
          : rect.top - tip.offsetHeight - 6;
        x = Math.max(4, Math.min(x, window.innerWidth - tip.offsetWidth - 4));
        tip.style.left = x + 'px';
        tip.style.top  = y + 'px';
      }
      function hide() { if (tip) { tip.remove(); tip = null; } }
      opts.anchor.addEventListener('mouseenter', show);
      opts.anchor.addEventListener('mouseleave', hide);
      opts.anchor.addEventListener('focus', show);
      opts.anchor.addEventListener('blur',  hide);
      return {
        destroy: function () {
          hide();
          opts.anchor.removeEventListener('mouseenter', show);
          opts.anchor.removeEventListener('mouseleave', hide);
          opts.anchor.removeEventListener('focus', show);
          opts.anchor.removeEventListener('blur',  hide);
        }
      };
    };

  } // end initPalette
})();
