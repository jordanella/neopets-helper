# Neopets Helper — CSS Reference

What's available to target from **Settings → Appearance → Custom CSS** and from
module-injected styles. This file is descriptive only — see the developer guide
for how to author CSS from inside a module.

> **Bundle version:** 1.0.0
> **Last updated:** 2026-06-16

---

## Tokens (CSS custom properties)

Every visual surface is driven by CSS variables set on `:root`. Override them
in **Settings → Appearance → Variable Editor** for a persistent change, or
inside the Custom CSS textarea to scope per-theme.

### Colors

| Token | Purpose | Default (Dark) |
|---|---|---|
| `--nph-bg` | Surface background | `#2c2f3e` |
| `--nph-bg-hover` | Hover/secondary surface | `#3a3d50` |
| `--nph-border` | Surface border | `#445` |
| `--nph-text` | Primary text | `#ccc` |
| `--nph-text-hover` | Text on hover/highlight | `#fff` |
| `--nph-text-muted` | Section titles, secondary | `#888` |
| `--nph-text-dim` | Tertiary text (hints, meta) | `#666` |
| `--nph-accent` | Active tabs, highlights | `#f0d060` |
| `--nph-separator` | Divider/border lines | `#3a3d50` |
| `--nph-checkbox` | Checkbox/switch accent | `#5b5` |
| `--nph-shadow` | Box-shadow color (use rgba) | `rgba(0,0,0,.4)` |

### Status

| Token | Purpose | Default (Dark) |
|---|---|---|
| `--nph-dot-available` | Activity available indicator | `#5b5` |
| `--nph-dot-done` | Activity completed indicator | `#444` |
| `--nph-dot-cooldown` | Activity on cooldown indicator | `#da5` |
| `--nph-color-error` | Error text, badges, borders | `#e55` |
| `--nph-color-warning` | Warning text, badges | `#da5` |
| `--nph-color-success` | Success text, badges | `#2ecc40` |

### Layout

| Token | Purpose | Default |
|---|---|---|
| `--nph-radius` | Large radius (panels, modals, cards) | `10px` |
| `--nph-radius-md` | Medium radius (inputs, toasts) | `6px` |
| `--nph-radius-sm` | Small radius (tags, badges, buttons) | `4px` |
| `--nph-font-size` | Base body font size | `13px` |

### Component-scoped tokens

Atoms expose narrower tokens for surgical theming. Each falls back to a global
token so you can repaint at either layer.

| Component | Tokens (each `--nph-ui-<name>-<prop>`) |
|---|---|
| Buttons | `bg`, `fg`, `border`, `border-width`, `radius`, `shadow-y`, `shadow-color` |
| Inputs | `bg`, `fg`, `border`, `border-width`, `focus`, `radius` |
| Cards | `bg`, `border`, `radius`, `pad` |
| Panels | `bg`, `header-bg`, `border`, `radius` |
| Windows | `border`, `header-bg` |
| Tabs | `fg`, `fg-active`, `indicator` |
| Menus | `bg`, `fg`, `hover`, `border` |

The full list with labels is in `lib/ui/components/palette.user.js`
(`palette.COMPONENT_TOKENS`); these are surfaced in
**Settings → Appearance → Components**.

---

## `.nph-ui-themed` — the token scope

Tokens resolve **inside any `.nph-ui-themed` ancestor**. NPH-rendered surfaces
(modals, windows, menus, popovers, the bottom bar) already apply this class to
their root. If you write a custom panel and want the tokens to resolve, wrap
the root in `.nph-ui-themed`. All `.nph-ui-*` atoms below assume they live
inside a themed scope.

---

## Atoms

These ship in `lib/ui/components/palette.user.js`. Compose them in markup —
they have no factory.

### Typography

| Class | Effect |
|---|---|
| `.nph-ui-body` | Body type (var-driven font-size, primary text) |
| `.nph-ui-text-sm` | 12px |
| `.nph-ui-text-xs` | 11px |
| `.nph-ui-text-xxs` | 10px |
| `.nph-ui-text-dim` | `color: var(--nph-text-dim)` |
| `.nph-ui-text-muted` | `color: var(--nph-text-muted)` |
| `.nph-ui-text-accent` | `color: var(--nph-accent)` |
| `.nph-ui-text-success` | `color: var(--nph-color-success)` |
| `.nph-ui-text-warn` | `color: var(--nph-color-warning)` |
| `.nph-ui-text-error` | `color: var(--nph-color-error)` |
| `.nph-ui-text-bold` | `font-weight: 600` |
| `.nph-ui-text-mono` | UI monospace font stack |
| `.nph-ui-text-ellipsis` | Truncate with `…` |
| `.nph-ui-text-tab` | Tab typography (display font, 13px / 500 / .2px) |
| `.nph-ui-heading` | Section heading (display font, 15px / 500 / .3px) |
| `.nph-ui-h-display` | Display-font run (use on a span inside body text) |
| `.nph-ui-link` | Accent-colored link with hover affordance |

### Layout

| Class | Effect |
|---|---|
| `.nph-ui-pad` | Canonical section inset (`var(--nph-ui-section-pad-*)`) |
| `.nph-ui-stack` | Vertical flex column, 8px gap |
| `.nph-ui-stack-sm` / `-lg` | 4px / 16px gap variants |
| `.nph-ui-row` | Horizontal flex row, 8px gap, vertically centered |
| `.nph-ui-row-between` | Row with `space-between` justify |
| `.nph-ui-grid` | Auto-fill grid, 220px minmax |
| `.nph-ui-divider` | 1px horizontal separator |
| `.nph-ui-infobox` | Bordered info surface for inline hints |
| `.nph-ui-toolbar` | Inline toolbar (row + bottom border + 12px pad) |
| `.nph-ui-empty` | Centered "nothing here" copy |
| `.nph-ui-section-heading` | Sticky group header (date groups, categories) |
| `.nph-ui-list-row` | Hoverable list row with bottom separator |
| `.nph-ui-surface` | Generic bordered/rounded surface |

### Buttons

| Class | Effect |
|---|---|
| `.nph-ui-btn` | Base button (compose with a variant) |
| `.nph-ui-btn-lg` | Larger size step |
| `.nph-ui-btn-primary` / `-success` / `-danger` / `-warn` / `-accent` | Color variants |
| `.nph-ui-btn-ghost` | Transparent, theme-tinted |
| `.nph-ui-btn-flat` | No shadow / chrome |
| `.nph-ui-btn-bare` | Unstyled (use when you need a `<button>` without chrome) |
| `.nph-ui-btn-icon` | Square icon button |
| `.nph-ui-btn-group` | Inline-flex group; rounds endcaps, supports `.is-active` |

### Inputs

| Class | Effect |
|---|---|
| `.nph-ui-input` / `-textarea` / `-select` | Themed form controls |
| `.nph-ui-search` | Input wrapper with magnifier icon, padding-left |
| `.nph-ui-field` | Vertical label/input/hint group |
| `.nph-ui-label` | Field label typography |
| `.nph-ui-hint` | Sub-field hint text |
| `.nph-ui-field-error` | Error-colored hint |
| `.nph-ui-checkbox` / `.nph-ui-radio` | Themed check/radio replacements |
| `.nph-ui-switch` | Slide toggle |

### Cards, panels, modals

| Class | Effect |
|---|---|
| `.nph-ui-card` | Generic card surface |
| `.nph-ui-card-elevated` / `-flat` / `-interactive` | Shadow / no-shadow / clickable variants |
| `.nph-ui-card-header` / `-title` / `-body` / `-footer` | Card subparts |
| `.nph-ui-panel` | Static panel chrome (header + body + optional footer) |
| `.nph-ui-panel-header` / `-title` / `-actions` / `-body` / `-footer` | Subparts |
| `.nph-ui-panel-body-flush` | Drops body padding (iframes, canvases) |
| `.nph-ui-modal-overlay` | Modal backdrop (use the factory in most cases) |
| `.nph-ui-modal` / `-header` / `-body` / `-footer` / `-close` | Modal subparts |
| `.nph-ui-popover` | Anchored popover surface |

### Tabs

| Class | Effect |
|---|---|
| `.nph-ui-tabs` | Tab bar container |
| `.nph-ui-tab` | Individual tab (add `.is-active` for the selected one) |
| `.nph-ui-tab-panel` | Tab content panel |

### Status

| Class | Effect |
|---|---|
| `.st-available` | Green success background (used on `.nph-activity-status`) |
| `.st-cooldown` | Dark overlay + warning text |
| `.st-done` | Dark overlay + muted text |
| `.st-none` | Hidden |

---

## Composite components

These ship as factories on `NPH.ui` and emit the canonical classes above.
Reach for the factory if you want behavior (drag, resize, position
persistence, ARIA, etc.); reach for the atoms if you just want the look.

| Factory | What it emits | Defined in |
|---|---|---|
| `NPH.ui.window(opts)` | `.nph-ui-window*` chrome (floating / game overlay / inline) | `lib/ui/components/window.user.js` |
| `NPH.ui.menu(opts)` | `.nph-ui-menu*` (context menus, dropdowns, dropups, popovers) | `lib/ui/components/menu.user.js` |
| `NPH.ui.collapse(opts)` | `.nph-ui-collapse*` (collapsible section with chevron + meta) | `lib/ui/components/collapse.user.js` |
| `NPH.ui.collapseHTML(opts)` | HTML string variant for collapse (used inside templates) | same |
| `NPH.ui.bindCollapses(root)` | Wire click handlers on `.nph-ui-collapse-header` inside a root | same |
| `NPH.ui.card(opts)` | `.nph-ui-card*` surface | `lib/ui/components/palette.user.js` |
| `NPH.ui.createButton(...)` | `.nph-ui-btn` with variant/size | `lib/ui/components/core.user.js` |
| `NPH.ui.createPriceBadge(...)` | `.nph-price-*` (helper-panel atom) | core.user.js |
| `NPH.ui.createStatusBadge(...)` | `.nph-status` + `.nph-status-*` | core.user.js |
| `NPH.ui.createDataRow(...)` | `.nph-data-row` + label/value spans | core.user.js |

---

## Helper-panel content atoms

Owned by `lib/ui/components/core.user.js` alongside the factories that emit
them. Available without invoking the factory — use the classes directly inside
helper-panel bodies.

| Class | Effect |
|---|---|
| `.nph-panel-section` | Padded block with bottom separator (last child drops the rule) |
| `.nph-panel-section-title` | Uppercase muted section heading |
| `.nph-data-row` | Flex row with label/value layout |
| `.nph-data-label` | Muted label half |
| `.nph-data-value` | Primary value half |
| `.nph-price-badge` | Container for price info |
| `.nph-price-guide` | Muted guide-price label |
| `.nph-price-positive` / `-negative` / `-neutral` / `-unknown` | Margin indicators |
| `.nph-status` | Base status pill |
| `.nph-status-success` / `-warning` / `-error` / `-muted` | Pill variants |

---

## Where bespoke chrome lives

Some surfaces still ship bespoke (non-`nph-ui-`) classes that are owned by a
specific panel rather than the palette. They're scoped tightly enough that
they're unlikely to collide; theme them only if you're customizing that
specific surface.

| Owner file | Class prefix | Surface |
|---|---|---|
| `lib/ui/panels/settings.user.js` | `.nph-settings-*`, `.nph-modules-*`, `.nph-module-card-*`, `.nph-theme-*`, `.nph-var-*`, `.nph-css-*`, `.nph-data-key-*`, `.nph-error-*` | Settings window content |
| `lib/ui/panels/notifications.user.js` | `.nph-toast`, `.nph-live-*` | Toast + live toast stack |
| `lib/ui/panels/events.user.js` | `.nph-feed-row*`, `.nph-events-*` | Events browser + feed rows |
| `lib/ui/panels/config.user.js` | `.nph-config-row*`, `.nph-config-list*`, `.nph-config-panel*` | Per-module config panel |
| `lib/ui/panels/theme-bar.user.js` | `#nph-bar`, `.nph-bar-*`, `.nph-dropup*`, `.nph-link*`, `.nph-trophy-*`, `.nph-game-hs-*` | Default bottom bar |
| `lib/nph-activities-panel.user.js` | `.nph-banner-card*`, `.nph-reorder-*`, `.nph-sortable-section`, `.nph-browse-content`, `.nph-show-hidden`, `.nph-item-link`, `.st-*` | Activities/Shops/Games browse panel |

---

## Recipes

### Move the bottom bar to the top

```css
#nph-bar {
  top: 0; bottom: auto;
  border-top: none;
  border-bottom: 1px solid var(--nph-border);
}
html { height: calc(100% - 37px) !important; margin-top: 37px; }
```

### Bigger status dots in nav links

```css
.nph-dot { width: 12px; height: 12px; }
```

### Hide the NST clock

```css
.nph-bar-nst { display: none; }
```

### Custom font on every NPH surface

`.nph-ui-themed` is the one selector applied to every NPH-managed surface —
target it (and the menu/popover/tooltip surfaces that intentionally render
outside themed roots) to repaint everything in one rule:

```css
.nph-ui-themed,
.nph-ui-menu,
.nph-ui-popover,
.nph-ui-tooltip {
  font-family: "Comic Sans MS", cursive;
}
```

### Wider floating windows

```css
.nph-ui-window { min-width: 600px; }
```

### Brighter error red across all themes

```css
:root { --nph-color-error: #ff4444; }
```

### Themed surface in your own markup

```html
<div class="nph-ui-themed nph-ui-pad">
  <div class="nph-ui-heading">My helper</div>
  <div class="nph-ui-stack-sm">
    <div class="nph-ui-row-between">
      <span class="nph-ui-text-muted">Status</span>
      <span class="nph-ui-text-success">Ready</span>
    </div>
    <div class="nph-ui-divider"></div>
    <button class="nph-ui-btn nph-ui-btn-primary">Run</button>
  </div>
</div>
```
