# NPH Architecture & Safety Review

> **Version reviewed:** 1.0.0 &nbsp;·&nbsp; **Last updated:** 2026-06-16
> **Audit scope:** the framework bundle **only** — the 28 sources under [`main/lib/`](../lib/) that `bundle-framework.py` concatenates into `main/nph-neopets-helper.user.js`. Helper modules (`main/modules/`) and add-on packages (`package/`) are **separate userscripts, out of scope** for this review; they declare their own `@grant`/`@connect` at install time. Claims below were re-verified against the source on 2026-06-16 (see *Auditor's Quick-Start* for the file:line evidence).

---

## Executive Summary

Neopets Helper (NPH) is a userscript framework providing module registration, settings, theme rendering, activity tracking, hotkeys, scheduling, lookups, and UI utilities for the Neopets website. It ships as a single concatenated bundle (`main/nph-neopets-helper.user.js`) assembled by [`bundle-framework.py`](../build/bundle-framework.py) from **28 sources** under [`main/lib/`](../lib/), organized as a layered stack: **Core** (pure framework, zero DOM) → **events / scheduler / hotkeys** (core primitives) → **UI palette + components + panels** → **lookups / notifications** → **content / activities** → **late layers** (detectors, random-event logger, game scores, search). Helper modules are separate userscripts that register with the bundle and receive a sandboxed API.

The whole bundle is **`@grant none`**. It performs **same-origin** requests to `neopets.com` only (page reads + user-clicked actions), loads fonts/scripts from the first-party `images.neopets.com` CDN, and makes **zero cross-origin XHR/API calls** — all itemdb/price-fetch code lives in the out-of-bundle `nph-items` module. The framework does **not** automate gameplay: every page interaction traces to a user event handler. Automation lives in opt-in add-ons under `package/advantage/` (out of scope here).

The core enforces module dependency load order — declared `requires.modules` are real init-time gates — and detectors are a pluggable registry (`NPH.registerDetector`) rather than a static array.

---

## Auditor's Quick-Start

This section is the efficient path for a reviewer checking `main/lib` for compliance / malicious behavior: the verified verdicts with citations, then a per-file triage map.

### Verified verdicts (re-checked 2026-06-16)

| Question | Verdict | Key evidence (`main/lib`) |
|---|---|---|
| **Cross-origin network / exfiltration?** | **None.** Zero cross-origin XHR/fetch/beacon/WebSocket. | Only 3 `fetch()` calls, all **same-origin** `neopets.com`: `nph-core.user.js:1021` (`fetchPage`), `nph-activities.user.js:383` (user-clicked minigame), `nph-lookups.user.js:232` (Shop Wizard SSW). No `sendBeacon`/`WebSocket`/`EventSource` anywhere. |
| **External resources loaded?** | First-party CDN only. | jQuery-UI scripts (`ui/components/core.user.js:1105`) and `@font-face` fonts (`palette.user.js:141`) from `images.neopets.com`. Third-party sites (itemdb, JellyNeo, DTI) appear only as `window.open` link builders (`nph-lookups.user.js:47`), never fetched. |
| **itemdb / price code in the bundle?** | **No — moved out.** | `grep itemdb main/lib` → only comments + link-builders; all fetch/cache logic is in the separate `nph-items` module (`nph-core.user.js:1034` documents this). |
| **Dynamic code execution (`eval`/`Function`)?** | **None.** | No `eval`, `new Function`, or string-arg timers in `main/lib`. |
| **HTML-injection (XSS) surface?** | Closed as of 1.0.0. | All `innerHTML` sinks now use controlled templates with escaped data (`escHtml`/`escHtmlD`/`_toastAttr`/`_attrEsc`) or `textContent`; iframes built via DOM, not string interpolation. See *Injection surface* below for the exact sinks and escapers. |
| **Credentials / PII captured?** | **None.** | No `document.cookie` access anywhere; no reads of password/username/auth fields. `.value` reads are limited to NPH's own config/editor inputs. |
| **Persistence?** | Local only. | `localStorage` (`nph:*` keys) + one IndexedDB store (`nph` DB → `events`). Cross-tab sync is notification-only via `BroadcastChannel`. Full key map below. |
| **Gameplay automation / autonomous account actions?** | **None.** | No `.submit()`, no autonomous navigation/clicks. Synthetic events occur only in the onboarding tour. `nph-scheduler` fires registered callbacks on a timer — it does **not** itself inject iframes or act on pages. Same-origin requests (minigame fetch-on-click, score-sync iframes) are **user-initiated** from click handlers. |
| **Injection match scope?** | neopets.com only. | Bundle `@match` is `*.neopets.com/*`. |

### Per-file triage map (`main/lib`, 28 sources, all `@grant none`)

Columns flag where to look: **Net** = makes/holds a same-origin request; **Inject** = writes `innerHTML`/builds DOM from data; **Store** = owns localStorage/IDB keys; **iframe** = creates iframes; **CDN** = pulls a first-party asset.

| File | Net | Inject | Store | iframe | CDN | Notes for auditor |
|---|:--:|:--:|:--:|:--:|:--:|---|
| `nph-iframe-bootstrap` | | | | | | Runs *inside* NPH-opened iframes only; opt-in DOM chrome-strip via `dataset.nphCleanup`. Removes/reparents nodes, no network. |
| `nph-core` | ✓ | | ✓ | ✓ | | `fetchPage` (same-origin GET/POST helper), settings-reload iframe, storage layer, module registry, `BroadcastChannel('nph-db')`. |
| `nph-events` | | | ✓ | | | Defines the `events` IDB store + `logEvent`. |
| `nph-scheduler` | | | ✓ | | | Timer + cross-tab driver election; fires registered callbacks. No page actions, no iframes. |
| `nph-hotkeys` | | | ✓ | | | Keydown dispatcher; bindings in `nph:settings`. |
| `ui/components/palette` | | | | | ✓ | `@font-face` from images.neopets.com; design tokens/atoms. |
| `ui/components/core` | | ✓ | ✓ | | ✓ | UI factories + `injectCSS`; loads jQuery-UI sortable scripts from CDN; `NPH.showInSDB`. |
| `ui/components/window` | | ✓ | ✓ | ✓ | | Floating-window factory; `setURL`/`setContent` load caller-supplied (same-origin) iframes; window-position storage. |
| `ui/components/menu` · `collapse` · `module-card` · `stepper` · `tour` | | ✓ | | | | Pure UI factories; `tour` dispatches synthetic events for its own spotlight steps. |
| `ui/panels/settings` · `config` · `events` · `notifications` · `theme-bar` | | ✓ | ✓ | | | Render settings/config/event/toast/bar UI from manifests + settings (escaped). `settings`/`events` create user-clicked download/upload links. |
| `nph-lookups` | ✓ | ✓ | | | | Same-origin SSW query; builds external lookup links opened via `window.open`. |
| `nph-notifications` | | ✓ | ✓ | | | Persistent log + toast dispatch (escaped); `BroadcastChannel`/`storage` cross-tab sync. |
| `nph-content` | | | | | | Pure data (activity/shop/game catalog). |
| `nph-activities` | ✓ | ✓ | ✓ | | | Registry + tracking state; `handleFetchClick` does a **user-clicked** same-origin minigame fetch. |
| `nph-activities-panel` | | ✓ | ✓ | ✓ | | Browse UI + item editor; user-clicked floating iframes + a user-clicked hidden score-sync iframe. |
| `nph-bookmarks` | | ✓ | ✓ | | | User bookmark records. |
| `nph-detectors` | | | ✓ | | | Page-read → `markDone`/`markCooldown` only. Never clicks/submits. Registry + disabled-id store. |
| `nph-random-event-logger` | | | | | | Reads page event text → `logEvent`/`notify` (now escaped at the sink). |
| `nph-game-scores` | | | ✓ | | | Reads score/trophy DOM → localStorage. |
| `nph-search` | ✓ | ✓ | ✓ | | | Search bar; same-origin lookups; results escaped via `escHtml`. |

### Injection surface (detail)

Every HTML string the bundle injects is built from controlled sources (hardcoded templates, module manifests, settings) with data fields escaped at the sink, or assembled via DOM APIs / `textContent`:

- Toasts escape `title`/`body`/`message`/`url` via `_toastAttr` (`ui/panels/notifications.user.js:294`) and `_attrEsc` (`nph-notifications.user.js:432`).
- Settings/events/search escape with `escHtmlD` / `escHtml`.
- Module-config list values use `textContent` (`ui/panels/config.user.js:430`); floating-window iframes are built as DOM elements with `.src` set programmatically (`nph-activities-panel.user.js:1089, 1373`) — no attribute interpolation.

There is **no** `eval`, `new Function`, string-argument timer, `document.write`, or `javascript:` URL construction in `main/lib`. `DOMParser` is used only to parse same-origin fetch responses, queried via `querySelector` (never re-injected) — `nph-core.user.js:1025`, `nph-lookups.user.js:138`.

---

## Architecture Overview

### Stack

```
+---------------------------------------------------------------+
|  Helper modules (main/modules/*.user.js, package/**/*.user.js)|  Game helpers, price
|  @run-at document-idle                                        |  tools, page detectors
+---------------------------------------------------------------+
|  Bundle: main/nph-neopets-helper.user.js (built from lib/)    |  @run-at document-start
|                                                               |
|  ┌─────────────────────────────────────────────────────────┐  |
|  │ Late layers                                             │  |  Game Scores + Search
|  │ nph-detectors · nph-random-event-logger ·               │  |  DOM-gated by bundle-framework.py;
|  │ nph-game-scores · nph-search                            │  |  detectors self-defers
|  └─────────────────────────────────────────────────────────┘  |
|  ┌─────────────────────────────────────────────────────────┐  |
|  │ Content / Activities / Bookmarks                        │  |  Item registry, browse
|  │ nph-content + nph-activities + nph-activities-panel +   │  |  UI, daily/cooldown,
|  │ nph-bookmarks                                           │  |  user bookmarks
|  └─────────────────────────────────────────────────────────┘  |
|  ┌─────────────────────────────────────────────────────────┐  |
|  │ Lookups + Notifications                                 │  |  Pet/inventory readers,
|  │ lib/nph-lookups + nph-notifications                     │  |  toasts + persistent log
|  └─────────────────────────────────────────────────────────┘  |
|  ┌─────────────────────────────────────────────────────────┐  |
|  │ UI layer                                                │  |  Atoms, factories,
|  │  • components: palette · core · window · menu · collapse │  |  panels, default theme
|  │    · module-card · stepper · tour                       │  |
|  │  • panels: settings · config · events · notifications   │  |
|  │    · theme-bar (registers renderer LAST)                │  |
|  └─────────────────────────────────────────────────────────┘  |
|  ┌─────────────────────────────────────────────────────────┐  |
|  │ Core primitives                                         │  |  events (IDB log),
|  │ lib/nph-events · nph-scheduler · nph-hotkeys            │  |  timer, keydown dispatch
|  └─────────────────────────────────────────────────────────┘  |
|  ┌─────────────────────────────────────────────────────────┐  |
|  │ Core framework                                          │  |  Modules, storage,
|  │ lib/nph-core                  ← window.NPH, ZERO DOM    │  |  NPH.db, semver,
|  │                               ← deferred-init graph     │  |  NST, ready queue
|  └─────────────────────────────────────────────────────────┘  |
|  ┌─────────────────────────────────────────────────────────┐  |
|  │ Iframe bootstrap                                        │  |  Page-chrome stripper
|  │ lib/nph-iframe-bootstrap      ← MUST be first           │  |  for NPH-opened iframes
|  └─────────────────────────────────────────────────────────┘  |
+---------------------------------------------------------------+
```

The build banner between each concatenated section makes the boundary visible in the shipped bundle. Each layer is wrapped in its own IIFE so concatenation preserves isolation.

### Why the UI layer was split

Until 2.3, the UI was one monolithic `nph-ui.user.js` file. The current layout was reached by aggressively decomposing along **component ownership**: each UI primitive owns its factory **and** its CSS in a single file under `lib/ui/components/`, and each NPH-owned panel does the same under `lib/ui/panels/`. The previous catch-all `lib/ui/components/css.user.js` was deleted; the only globally shared CSS is the palette (tokens + atoms). Consumers of the old `TB.STYLES_SHARED` / `TB.injectSharedStyles` mechanism were retired alongside it.

### Load Order & Timing

The bundle runs at `document-start`. Sources concatenate in the order listed in `bundle-framework.py`. Inside the bundle:

1. **`nph-iframe-bootstrap`** runs first — it strips page chrome inside NPH-opened iframes before anything else touches the DOM.
2. **`nph-core`** creates `window.NPH`, installs storage / module-registry / NST utilities, the `NPH.db` IndexedDB wrapper, sets up the ready queue and the deferred-init drain.
3. **`nph-events`** registers the `events` IDB store and replaces the core's `NPH.logEvent` stub.
4. **`nph-scheduler`** installs `NPH.scheduler` (timer + cross-tab driver election) — before consumers (activities/notifications) so they can register handlers on load.
5. **`nph-hotkeys`** installs the `NPH.hotkeys` registry + keydown dispatcher.
6. **UI layer** loads in order: palette → core (theme base + factories) → window → menu → collapse → module-card → stepper → tour → settings panel → config panel → events panel → notifications panel → **theme-bar (registers renderer LAST)**.
7. **`nph-lookups`** + **`nph-notifications`** install their APIs.
8. **`nph-content`** publishes data, then **`nph-activities`** (registry + state + logic), then **`nph-activities-panel`** (the consumer UI), then **`nph-bookmarks`** (a bookmark item-provider over the unified model).
9. **`nph-detectors`** / **`nph-random-event-logger`** / **`nph-game-scores`** / **`nph-search`** are the late layers. game-scores, random-event-logger, and search need a parsed DOM, so bundle-framework.py wraps their bodies in a `DOMContentLoaded` gate even though their `@run-at` is `document-start`. **`nph-detectors`** is *not* gated: it must define `NPH.registerDetector` at `document-start` so peer module userscripts can register detectors, and it self-defers its own dispatch to DOM-ready internally (see the detector registry).
10. **User modules** load at `document-idle`, call `NPH.registerModule()`, and either run inline (no `requires.modules`) or wait for the deferred-init gate (see below).

The bundle has no internal polling. Every layer just reads `window.NPH` synchronously; ordering is guaranteed by concatenation.

### Global Namespace: `window.NPH`

All inter-script communication goes through a single global object. This is the correct pattern for userscripts — ES modules and bundlers aren't available across multiple installed userscripts. The guard `if (window.NPH) return;` prevents double-initialization.

Key namespaces on `window.NPH`:

| Namespace | Purpose |
|-----------|---------|
| `NPH.version` | Semver string for dependency checks |
| `NPH.core` | Framework API (settings, module toggle, render requests, module introspection, dep-graph queries) |
| `NPH.renderer` | Theme-provided rendering interface |
| `NPH.themeBase` (TB) | Shared rendering infrastructure (modal scaffold, settings/config/events renderers) |
| `NPH.ui` | UI factory + utilities — `window`, `menu`, `collapse`, `card`, `createButton`, `createPriceBadge`, `createStatusBadge`, `createDataRow`, `injectCSS`, `showToast` |
| `NPH.ui.palette` | Component-token registry surfaced in Settings → Appearance |
| `NPH.db` | IndexedDB async CRUD with cross-tab `BroadcastChannel` sync |
| `NPH.dom` | Realm-aware DOM helpers (`waitFor`, `setNativeValue`, …) for SPA/iframe pages |
| `NPH.errors` / `NPH.logError` | Error log array surfaced in Settings |
| `NPH.scheduler` | Durable cross-tab timer (fires registered callbacks); no page actions |
| `NPH.hotkeys` | Keyboard-shortcut registry + dispatcher |
| `NPH.activities` | Item registry + tracking (`registerItem`, `markDone`, `getStatus`, `needsReset`, …) |
| `NPH.registerDetector` / `disableDetector` / … | Pluggable detector registry (status tracking) |
| `NPH.bookmarks` | User bookmark records (provider over the unified item model) |
| `NPH.lookups` / `NPH.showInSDB` | Lookup-link builders (Shop Wizard/SSW/SDB/itemdb/JellyNeo/DTI) + SDB router |
| `NPH.notify` / `NPH.logEvent` | Toast/log dispatch + durable event store writer |
| `NPH.search` / `NPH.ui.tour` | Command palette + onboarding tour |
| `NPH.items` | itemdb price cache + scanner — installed by the **separate** `nph-items` module, **not** the bundle |
| `NPH.whenModulesReady` | Ad-hoc gate: defer a callback until named modules are initialized + enabled |

---

## Core Framework Breakdown (`nph-core.user.js`)

The core is a pure logic/API layer with **zero DOM manipulation and zero CSS**. All rendering is delegated to nph-ui.

### 1. Ready Queue

Two-phase readiness system. Scripts call `NPH.ready(fn)` to defer work until both the library and renderer are initialized. `NPH.ready(fn, { requireRenderer: false })` fires as soon as the lib loads — used by registration-only scripts that draw no UI.

**Safety:** Callbacks are wrapped in try/catch; failures are logged via `NPH.logError()` without breaking other callbacks.

### 2. Semver Utilities

Minimal semver parser supporting `>=`, `^`, `>`, and exact match constraints. Used by `checkDependencies()` to validate module requirements against the installed core version and other modules.

**Safety:** Pure functions with no side effects. Malformed version strings fall back to `[0, 0, 0]`.

### 3. NST Utilities

Converts the current time to Neopets Standard Time (America/Los_Angeles timezone). Used by activity tracking to determine daily resets.

### 4. Storage Layer

Dual-backend persistence:

- **localStorage** — Thin wrapper with JSON serialization (`getEntry`/`setEntry` with `nph:` prefix). `setEntry()` dispatches a `nph:update` custom event so other scripts can react to state changes.
- **IndexedDB** — `NPH.db` provides async CRUD operations against the `nph` database with cross-tab synchronization via `BroadcastChannel`.

**Safety:** All reads are wrapped in try/catch. localStorage is scoped by the `nph:` prefix. No cookies, no external storage, no cross-origin data. Activity-specific storage functions (`markDone`, `markCompleted`, `markCooldown`, `getStatus`, `needsReset`) are installed by the Activities layer — not present in core.

### 5. Central Event Log

`NPH.logEvent()` writes structured entries to the IndexedDB `events` store. These entries are browsable via the events browser UI provided by nph-ui.

### 6. Notification Stubs

Core provides `NPH.notify()` and `NPH.onNotify()` as queue-and-forward stubs. Early callers' messages are queued until nph-notifications loads and replaces the stub with the real implementation, at which point the queue is flushed. This ensures no messages are lost regardless of script load order.

### 7. DOM Helpers

Simple query utilities: `hasText()`, `hasImg()`, `hasButton()`, `observeFor()`. The latter creates a `MutationObserver` that disconnects after the first match.

**Safety:** Read-only DOM queries. `observeFor` auto-disconnects to prevent memory leaks.

### 8. UI Provider System

Extension points for the Activities layer and other providers to register menu data sources and settings tabs. `registerUIProvider()` accepts provider definitions with data callbacks. `registerSettingsTab()` accepts tab definitions with `render()` and `bind()` callbacks.

### 9. Same-origin page fetch (`NPH.fetchPage`)

`NPH.fetchPage(url, opts)` ([nph-core.user.js:998](../lib/nph-core.user.js#L998)) is a small helper for reading or posting to **same-origin** `neopets.com` pages with `credentials: 'same-origin'`, returning a `DOMParser`-parsed document for scraping. It is the only general network primitive in core.

**Safety:**
- **`@grant none`** — the bundle cannot make cross-origin requests at all; `fetchPage` is same-origin by construction and ships no cross-site URLs.
- **No itemdb / price code in the bundle.** All itemdb price-fetch + caching (the old `items` store, batch/search lookups, the `GM_xmlhttpRequest`-bearing calls) moved out to the **separate** `nph-items` module ([nph-core.user.js:1034](../lib/nph-core.user.js#L1034) documents this). `main/lib` references itemdb only as a `window.open` lookup-link builder in `nph-lookups`. An auditor checking for external price APIs should confirm they find none in `main/lib`.

### 10. Module Registration

`NPH.registerModule(def)` persists a module manifest to localStorage and dispatches `nph:register`. `NPH.isModuleEnabled(id)` checks user settings, falling back to the module's `defaultEnabled` value.

Manifest fields:
- `id`, `name`, `description`, `version` — identity
- `category`, `tags` — classification for filtering
- `config` — schema for per-module settings (rendered in Settings)
- `defaultEnabled` — whether the module is on by default
- `keys` — localStorage keys this module uses (for data browser)
- `requires` — dependency constraints (`{ lib: '>=1.0.0', modules: [...] }`)
- `data` — schema for browsable stored data (displayed in Settings)
- `stores` — IndexedDB store declarations (auto-registered/deregistered with the module's enabled state)
- `init(api)` / `destroy(api)` — lifecycle hooks. `init` is deferred until deps are ready (see next section).

### 10a. Deferred Init & Dependency Graph

The core enforces `requires.modules` as a real load-order gate. Every module's `def.init(api)` waits until each declared dependency is **registered, enabled, and itself initialized**. Modules whose deps aren't yet satisfied are parked in `_pendingInit` and re-checked after every state change (new registration, enable, disable). Dependency cycles are detected via DFS on every drain pass and parked in `_brokenCycles` so they don't retry forever.

```
registerModule(def)
   │
   ▼
   activeModules.set(id, record)   ──► dispatch 'nph:register'
   _pendingInit.add(id)
   _scheduleDrain()                 ──► queueMicrotask(_drainPending)
                                          │
                                          ▼
                                     for each pending id:
                                       _depsSatisfied? → fire def.init(api)
                                                       → record.initialized = true
                                                       → dispatch 'nph:module-initialized'
                                       else            → stays in _pendingInit
                                     detect cycles via DFS
                                     fire whenModulesReady listeners that now match
```

**Why the microtask deferral matters.** Most modules publish their `NPH.<name>` API surface *after* `NPH.registerModule(...)` inside the same IIFE. A synchronous drain would race the upstream API surface; the microtask pushes the drain past the end of the registering script's IIFE so the API is fully published before anyone reads it.

**Modules without `def.init`** are treated as implicitly initialized once the first drain runs — so existing provider modules (items, ui, notifications, scheduler, activities) keep working without migration.

**Public surface.** Modules use `def.init(api)` to opt into deferral. Helper scripts that don't own a module use `NPH.whenModulesReady(deps, fn)` for ad-hoc dep-gated work; the callback fires once (and waits indefinitely if a dep isn't installed, re-firing if the user later enables it).

**Surfaced in Settings.** `core.getAllModuleManifests()` now returns three boolean flags per module — `isPending`, `isBrokenCycle`, `isInitialized` — which the Modules tab renders as badges (`lib/ui/panels/settings.user.js`).

### 11. Renderer Interface

Themes implement a renderer with required methods: `init`, `renderMenu`, `renderSettings`, `renderActivities`, `renderShops`, `showToast`, `dismissToast`. The core validates all methods are present before accepting the renderer via `NPH.setRenderer()`.

### 12. NPH.core API

Public API object installed onto `window.NPH.core`:

- **Settings management:** `getSettings`, `setSetting`
- **Module lifecycle:** `toggleModule`, `removeModule`
- **Module introspection:** `getModuleManifest`, `getAllModuleManifests`, `isModuleActive`, `checkDependencies`, `buildSettingsData`, `getModuleConfig`, `setModuleConfigValue`, `resetModuleConfig`
- **Render requests:** `requestRenderSettings`
- **Activity scanning:** `scanActivities`

These APIs allow the UI layer to operate without closure access to core internals.

### 13. Init Sequence

On load, core: loads known module manifests from localStorage, marks `_libReady`, begins listening for `nph:register` events, and waits for `nph:renderer-ready` before calling `startUI()`.

---

## UI Layer Breakdown (`lib/ui/`)

The UI is composed of small files under [`lib/ui/components/`](../lib/ui/components/) and [`lib/ui/panels/`](../lib/ui/panels/). Each file owns a single concern and ships both its JavaScript *and* its CSS, so adding/removing a UI primitive is a one-file diff. Files concatenate in the order set by `bundle-framework.py`; `NPH.themeBase` (aliased as `TB` everywhere) is the shared object every layer extends rather than replaces.

### Design principles

- **Ownership.** Each component (window, menu, collapse) and each NPH-owned panel (settings, config, events, notifications, theme-bar) owns its JS factory **and** its CSS in one file.
- **Atoms in the palette, composition in the consumer.** Layout primitives and design tokens live in [`palette.user.js`](../lib/ui/components/palette.user.js); composition rules (e.g. `.nph-ui-window .nph-ui-collapse-header { ... }`) live in the **outer** component's file (in this case `window.user.js`), not in the inner component's file.
- **No central CSS pile.** The previous `lib/ui/components/css.user.js` catch-all and the `TB.STYLES_SHARED` / `TB.injectSharedStyles` machinery were removed; each component/panel calls `NPH.ui.injectCSS('<unique-id>', CSS)` to inject its own styles once.
- **No legacy aliases.** When an atom is renamed (e.g. `.nph-text-dim` → `.nph-ui-text-dim`), the old class is removed and consumers are refactored. Visible breakage > silent drift.

### Component layer (`lib/ui/components/`)

| File | What it owns |
|---|---|
| `palette.user.js` | Design tokens (`--nph-*`, component-scoped tokens), the `.nph-ui-themed` contract, and all atom classes (typography, layout, buttons, inputs, cards, panels, modals, tabs, popover). Also exposes `NPH.ui.card(opts)` factory + the `palette.COMPONENT_TOKENS` registry surfaced in Settings → Appearance. |
| `core.user.js` | `NPH.themeBase` (5 built-in themes, `applyTheme` / `applyCustomCSS` / `normalizeHex`, `VAR_GROUPS`), modal scaffold, jQuery-UI-style sortable helper, and the factory family `NPH.ui.injectCSS` / `showToast` / `createButton` / `createPriceBadge` / `createStatusBadge` / `createDataRow` / `configRowHTML`. Also owns the **helper-panel content atoms** (`.nph-panel-section`, `.nph-data-row`, `.nph-price-*`, `.nph-status`) that those factories emit. |
| `window.user.js` | `NPH.ui.window(opts)` — the single floating/inline/game-overlay window factory. Owns `.nph-ui-window*` atoms plus scope overrides for collapses inside windows. Legacy `createFloatingWindow` / `createPanel` / `createHelperPanel` survive here as thin shims. |
| `menu.user.js` | `NPH.ui.menu(opts)` — unified factory for context menus, dropdowns, dropups, and popovers. Emits `.nph-ui-menu*`. Legacy `contextMenu` / `dropdown` shims. |
| `collapse.user.js` | `NPH.ui.collapse(opts)` (factory), `NPH.ui.collapseHTML(opts)` (HTML helper for templates), `NPH.ui.bindCollapses(root)` (click binder). Emits `.nph-ui-collapse*`. |

### Panels layer (`lib/ui/panels/`)

| File | What it owns |
|---|---|
| `settings.user.js` | `TB.renderSettings` — the settings window with Modules / Data / Appearance tabs (plus dynamically-registered plugin tabs from activities/items). All `.nph-settings-*` / `.nph-modules-*` / `.nph-module-card-*` / `.nph-theme-*` / `.nph-var-*` / `.nph-css-*` / `.nph-data-key-*` / `.nph-error-*` CSS lives here. |
| `config.user.js` | `TB.openModuleConfig` — floating per-module config panel. Owns `.nph-config-*` CSS. |
| `events.user.js` | `TB.renderEventsBrowser` — IDB events log UI. Owns `.nph-feed-row*` + `.nph-events-*` CSS. |
| `notifications.user.js` | Notification panel + live toast stack (multi-toast rendering, sticky entries). Owns `.nph-toast` + `.nph-live-*` CSS. |
| `theme-bar.user.js` | The default bottom-bar renderer + game scores chrome. Registered last via `NPH.ready({ requireRenderer: false })` → `NPH.setRenderer()`. A custom theme loaded at `document-idle` can call `NPH.setRenderer()` again to replace it (last writer wins). |

**Safety.** Windows load content via `iframe.src` for same-origin Neopets URLs only. Position persistence uses localStorage. All HTML is concatenated from controlled sources (module manifests, settings objects) — never from external input. Toast factories sanitize external `image` URLs by routing them through `injectCSS` ID gating.

---

## Notification System Breakdown (`nph-notifications.user.js`)

Standalone notification layer that replaces the core's stub implementation.

### Key Features

- **Persistent log** in localStorage with configurable retention (count limit, age limit, or keep all)
- **Cross-tab sync** via `storage` events — all tabs see new entries; only the originating tab shows the toast
- **Toast batching** with 1500ms debounce and deduplication (10s window)
- **Pruning** that never auto-removes sticky entries
- **Rich entry fields:** `url` (clickable), `icon`, `detail` (expandable), `sticky` (manual dismiss required), `actions` (button links)
- **Three notification modes:**
  - **Default** — shows toast in originating tab + logs to persistent history
  - **Silent** (`silent: true`) — logs only, no toast. For background event recording.
  - **Ephemeral** (`ephemeral: true`) — toast only, not persisted. Tab-local transient feedback.

### Integration

- Replaces `NPH.notify()` stub, takes ownership of `NPH._notifyListeners` array, flushes queued messages
- Toast rendering references `NPH.renderer` and `NPH.themeBase`
- Management functions installed onto `NPH.core` via `NPH.ready()`: `getUnseenCount`, `markNotificationsSeen`, `dismissNotification`, `clearNotifications`
- Registers itself as a module with config schema (retention settings) and data schema

**Safety:** No external network calls. All data stays in localStorage. Notification listeners are called in try/catch. Pruning preserves sticky entries.

---

## Activities Layer Breakdown (`nph-activities.user.js`)

Item registry, activity tracking, and the unified browse UI.

### Activity Storage

Functions for daily/cooldown-based activity tracking: `needsReset`, `getStatus`, `markDone`, `markCompleted`, `markCooldown`, `incrementDaily`. Includes a fetch-on-click handler for minigames (Coconut Shy, etc.).

### Item & Category Registry

- `registerItem`, `registerTag`, `getItemDef`, `getAllItems`, `buildMenuSections`
- Item override helpers for user customization
- Built-in items covering navigation links and Neopian shops
- Tab filtering, collapse/sidebar state persistence

### Logic Helpers

Visibility, status, and time calculation functions: `isItemVisible`, `shouldHideCompleted`, `getSectionSummary`, `formatRemaining`, `getTimeWindowInfo`, `getItemStatusInfo`.

### Theme Overrides

`installThemeOverrides` checks `NPH.themeBase.openSettings` as a sentinel to detect whether nph-ui has fully loaded. Falls back to listening for `nph:renderer-ready` if nph-ui isn't ready yet.

### Unified Item Browser

`renderItemView` provides the main browse UI with search, filters, drag-to-reorder (jQuery UI sortable), context menus, and section summaries.

### Availability Notifications

`checkAvailabilityChanges` monitors timed items and sends toast notifications (with debouncing) when activities become available.

### NPH.core Extensions

Installs additional methods onto `NPH.core`: `getMenuSections`, `getTrackedKeys`, `isItemVisible`, `toggleSidebar`, `setItemOverride`, `setSectionOverride`, `requestRenderMenu`, `requestRenderActivities`, `requestRenderShops`, `requestRenderGames`.

### UI Provider & Settings Registration

Registers as a UI provider (supplying `getMenuData` and `getActivitiesData`) and registers a "Reset" settings tab. Runs a render loop (initial render, `nph:update` listener, 30-second periodic re-render).

---

## Modules

Standalone `.user.js` files that run at `document-idle`. Each module:

1. Calls `NPH.registerModule(def)` with its manifest
2. If it has `requires.modules`, puts its work in `init(api)` so core's deferred-init drain can gate it on deps being ready
3. If it has no `requires.modules`, can do work in the IIFE body directly
4. Checks `NPH.isModuleEnabled(id)` before activating
5. Can declare `destroy(api)` for clean teardown when disabled

The repository organizes modules by stability + concern:

- **`main/modules/`** — stable, user-installable modules shipped via [`main/nph-repo.user.js`](../main/nph-repo.user.js). Includes `nph-items` (price scanner + cache, a soft dependency for many other modules), kadoatery, sdb, neomail messenger, etc.
- **`package/helpers/`** — stable game solvers and watchers (codebreakers, mystery-pic, foodclub, neoquest, etc.).
- **`package/enhancements/`** — stable page enhancements (timers, inventory, gallery-sort).
- **`package/advantage/`** — opt-in automation toolkit (`nph-auto`, `nph-scheduler`) plus the auto-* helpers that depend on it. Kept out of the framework bundle so the framework itself stays `@grant none`.
- **`package/alpha/`** — experimental, may break across bundle versions.

---

## Security & Rule Compliance Assessment

### What NPH Does NOT Do

| Concern | Status |
|---------|--------|
| **Automate gameplay** | Core modules do not auto-click, auto-submit, or auto-navigate. |
| **Send user data externally** | No cross-origin requests at all (`@grant none`). No credentials, pet data, or account info leaves the browser. The only network traffic is same-origin `neopets.com`. |
| **Modify game state autonomously** | No automation. The bundle is read-only overlays + navigation; any state-changing request (user-clicked minigame fetch, score-sync iframe) fires from a user event handler, never on a timer. |
| **Use cookies or tracking** | All persistence is `localStorage` (`nph:` prefix) + IndexedDB (`nph` database). No `document.cookie` access, no analytics, no telemetry. |
| **Inject into other sites** | Bundle `@match` is exclusively `*.neopets.com/*`. |
| **Eval / load remote code** | No `eval`/`new Function`/string-timers. Only first-party `images.neopets.com` scripts (jQuery-UI) + fonts are loaded. |

### Data Flow

```
User's Browser (localStorage nph:* + IndexedDB 'nph')
  | read/write
  v
NPH bundle (window.NPH)  --- BroadcastChannel ('nph-db', scheduler) ---> Other tabs
  | same-origin fetch / iframe (user-initiated)
  v
www.neopets.com  (page reads, user-clicked actions)   images.neopets.com (fonts, jQuery-UI)
```

No arrow leaves the neopets.com origin. (Cross-origin price lookups live in the out-of-bundle `nph-items` module, not shown.)

### localStorage Keys Used (verified `main/lib`, 2026-06-16)

All keys are prefixed with `nph:`. None hold credentials or PII.

| Key | Owner | Contents |
|---|---|---|
| `nph:settings` | core | preferences, module enable/disable, theme/CSS, hotkey bindings |
| `nph:module:<id>` | core | module manifests (metadata + config *schema*, no values) |
| `nph:db-stores` | core | registry of declared IDB stores (metadata) |
| `nph:status:<key>` | core | activity tracking state (count, lastCompleted, cooldownUntil) |
| `nph:cache:<key>` | core | shared detector caches (pet list, timings) |
| `nph:activities` · `nph:categories` | activities | item registry + section tags |
| `nph:collapse` · `nph:sidebar` | activities | panel collapse / sidebar state |
| `nph:builtin-seed-version` · `nph:defaults-version` | activities | one-time seed gates |
| `nph:bookmarks` · `nph:bookmarks:lastFolder` | bookmarks | user bookmark records + last folder |
| `nph:notification-log` · `nph:notification-meta` | notifications | log history + read cursor |
| `nph:detectors:disabled` | detectors | user-disabled detector ids |
| `nph:scheduler:tasks` · `nph:scheduler:driver` | scheduler | task queue + cross-tab driver lock |
| `nph:neofriends` | search | cached friend list for autocomplete |
| `nph:user-presets` · `nph:float-window-pos` · `nph:tour:done` | ui | theme presets, window positions, tour-done flag |

### IndexedDB Stores

Database name: `nph`. The bundle defines exactly **one** store:
- `events` — central event log written by `NPH.logEvent()`

(The `items` price-cache store is created by the out-of-bundle `nph-items` module, not the bundle.) Cross-tab sync via `BroadcastChannel`.

### Permissions Model

| Script | @grant | @connect | Why |
|--------|--------|----------|-----|
| `main/nph-neopets-helper.user.js` (the bundle — **this review**) | `none` | -- | Entire framework (all 28 `main/lib` sources). No grant → no cross-origin capability; same-origin neopets.com only. |
| *Out of scope:* `main/modules/*`, `package/**` | varies | varies | Separate userscripts. e.g. `nph-items` declares `GM_xmlhttpRequest` + `@connect itemdb.com.br` for price lookups; automation lives in `package/advantage/`. Each declares its grant at its own header, visible to the user at install. |

**The framework bundle has no cross-origin capability** — it ships `@grant none`, so it physically cannot reach a non-neopets origin via `GM_xmlhttpRequest`, and its own `fetch` calls are all same-origin. Any cross-origin traffic on a user's install comes from explicitly-installed add-on modules whose grant + connect are declared in their own headers.

---

## Architecture Quality

### Strengths

1. **Pure logic core.** The core has zero DOM manipulation and zero CSS — it is exclusively a framework for storage, modules, settings, and events. This makes it testable and stable independent of any rendering concerns.
2. **Clean four-layer separation.** Core (framework) -> UI (rendering) -> Notifications (messaging) -> Activities (tracking) with well-defined contracts between layers.
3. **Queue-and-forward pattern.** Core's notification stubs queue messages so early callers never lose data regardless of script load order. The real implementation replaces the stub and flushes the queue.
4. **Defensive error handling.** All module lifecycle calls, ready callbacks, and UI provider calls are wrapped in try/catch. Errors are logged and surfaced in the UI without breaking the framework.
5. **Sandboxed module API.** Modules receive a scoped `api` object rather than direct access to settings or storage internals.
6. **Self-describing modules.** The manifest system (config schema, data schema, dependency declarations) enables the settings UI to be generated automatically.
7. **Theme-agnostic rendering.** The default renderer lives in nph-ui but can be replaced by any theme calling `NPH.setRenderer()` (last writer wins). The core never touches DOM.
8. **Graceful degradation.** If nph-activities isn't installed, core and UI still work. If nph-notifications isn't installed, core queues messages silently. Missing dependencies produce warnings, not crashes.
9. **Dual-backend persistence.** localStorage for simple key-value data, IndexedDB for structured/queryable data (the `events` log), with cross-tab sync via BroadcastChannel.
10. **Module introspection APIs.** `NPH.core` exposes `getModuleManifest`, `getAllModuleManifests`, `isModuleActive`, `checkDependencies`, `buildSettingsData`, `getModuleConfig`, `setModuleConfigValue`, and `resetModuleConfig` so the UI layer operates through public APIs without closure access.

### Design Decisions Worth Noting

- **Concatenated bundle, not multi-script.** The framework ships as one userscript built by `bundle-framework.py`. Layers communicate via `window.NPH` extension, in concatenation order — no inter-script polling needed (the old `waitForNPH` pattern is gone from `lib/`). Add-on modules outside the bundle still discover `window.NPH` synchronously since the bundle loads at `document-start` and they load at `document-idle`.
- **Component ownership.** Each UI primitive owns its factory + CSS in one file; the old monolithic CSS pile (`lib/ui/components/css.user.js` + `TB.STYLES_SHARED` / `TB.injectSharedStyles`) was removed in favor of per-component `NPH.ui.injectCSS('<id>', CSS)` calls.
- **Microtask-deferred init drain.** Module IIFEs typically register first, then publish their `NPH.<name>` API surface. A synchronous drain would race the upstream API; the microtask deferral pushes the drain past the end of the registering IIFE so dependents see fully-published APIs.
- **String HTML concatenation** in render functions instead of DOM API or templating. This is a pragmatic choice for userscripts — no build step beyond simple concatenation, no dependencies. The values concatenated are from controlled sources (module manifests, settings objects), not external/user input.
- **CSS in JS strings** rather than separate `.css` files. Necessary for userscripts — there's no way to bundle `.css` files alongside `.user.js`. Shared CSS uses tokens (`var(--nph-*)`) and composable atoms (`.nph-ui-*`).
- **No transpilation.** The code uses modern JS (const/let, arrow functions, template literals, Map, spread) but avoids features requiring polyfills. All target browsers (Chrome/Firefox with Tampermonkey/Greasemonkey/Violentmonkey) support these natively.
