# NPH Developer Guide

Build helper scripts for Neopets using the NPH framework. This guide covers the module template, available APIs, UI components, and common patterns.

> **Core version:** 1.0.0
> **Last updated:** 2026-06-16

---

## Prerequisites

The user installs **one userscript**: the framework bundle at
[`main/nph-neopets-helper.user.js`](../main/nph-neopets-helper.user.js). It is
assembled by [`bundle-framework.py`](../build/bundle-framework.py) from 28 source files under
[`lib/`](../lib/) and ships with everything modules expect at runtime:

- Core (`window.NPH`, storage, events, modules)
- UI palette, components (window / menu / collapse), and panels (settings,
  config, events, notifications, theme-bar)
- Notifications + Activities layers
- Page detectors, lookups, game-scores, search

A separate theme file is no longer required. The default bottom bar is built
into the bundle (`lib/ui/panels/theme-bar.user.js`). Custom themes can still
replace the renderer via `NPH.setRenderer()`.

**Optional add-ons** that users install separately:

- [`main/modules/nph-items.user.js`](../main/modules/nph-items.user.js) — the
  itemdb cache + page scanner. Modules that need price/rarity data should
  declare `requires: { modules: ['items'] }`.
- [`package/advantage/nph-auto.user.js`](../package/advantage/nph-auto.user.js)
  and [`nph-scheduler.user.js`](../package/advantage/nph-scheduler.user.js) —
  toolkits for automation modules. Out of the framework bundle so the
  framework itself stays `@grant none`.

Your modules — whether standalone in `main/modules/` or packaged in
`package/` — load at `document-idle`, find `window.NPH`, and register.

---

## Minimal Module Template

```javascript
// ==UserScript==
// @name         Neopets Helper — My Helper
// @namespace    neopets-helper
// @version      1.0.0
// @description  What this module does
// @author       Your Name
// @match        https://www.neopets.com/path/to/page.phtml*
// @match        https://neopets.com/path/to/page.phtml*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const NPH = window.NPH;
  if (!NPH) { console.warn('[NPH] Shared library not loaded'); return; }

  // ─── Register ──────────────────────────────────────────────────────────
  NPH.registerModule({
    id: 'my-helper',
    name: 'My Helper',
    description: 'What this module does',
    version: '1.0.0',
    category: 'helper',
    tags: ['helper'],
    defaultEnabled: true,
    keys: [],
    requires: { lib: '>=1.0.0' },

    init(api) {
      if (!NPH.isModuleEnabled('my-helper')) return;
      // ─── Your code here ────────────────────────────────────────────────
    },
  });

})();
```

### Key Points

- **Always check for NPH.** If the core isn't loaded, bail early with a console warning.
- **Put work in `init(api)`, not the IIFE body.** Core fires `init` after every entry in `requires.modules` is registered, enabled, and *itself* initialized — so by the time you run, your deps' `NPH.<name>` APIs are guaranteed published. See **Module init & dependency load order** below.
- **You can still run inline if you have no `requires.modules`.** A module with no `init` is treated as implicitly initialized once core finishes its first drain. The pattern above (move work into `init`) is the rule when you depend on another module's API surface.
- **Check `isModuleEnabled()` inside `init`.** Lets the user toggle your module off in Settings without uninstalling the script.
- **Use `@grant none`** unless you need cross-origin requests. This keeps your module in the page's JS context where `window.NPH` is directly accessible.
- **Use `@run-at document-idle`** so the DOM is ready. Only the framework bundle uses `document-start`.

---

## Module Registration Fields

```javascript
NPH.registerModule({
  id: 'unique-id',              // Required. Lowercase, hyphenated. Must be unique.
  name: 'Display Name',         // Required. Shown in Settings → Modules.
  description: 'One-liner',     // Shown when module row is expanded.
  version: '1.0.0',             // Semver. Shown in module details.
  category: 'helper',           // Primary category (also added to tags).
  tags: ['helper', 'game'],     // Tags for filtering in the modules list.
  defaultEnabled: true,         // Whether the module is on by default.
  keys: [],                     // localStorage keys used (for documentation).
  stores: [                     // IndexedDB stores this module needs (optional).
    {
      name: 'my-data',          //   Store name (unique across all modules).
      keyPath: 'id',            //   Primary key field (default 'id').
      autoIncrement: true,      //   Auto-generate keys (default true).
      indexes: [                //   Indexes for querying.
        'timestamp',            //     Simple: index name = field name.
        { name: 'by-type', keyPath: 'type', unique: false },  // Full form.
      ],
    },
  ],
  requires: {                   // Dependency constraints (optional).
    lib: '>=1.0.0',             //   Core version requirement.
    modules: [                  //   Required modules (optional).
      'other-module',           //     By id (any version).
      { id: 'foo', version: '>=1.0.0' }, // With version constraint.
    ],
  },
  config: [                     // Per-module settings (optional). See Config section.
    { key: 'myToggle', type: 'toggle', label: 'Enable feature', default: false },
  ],
  data: [                       // Data schema for Settings → Data browser (optional).
    { key: 'nph:my-cache', label: 'Price Cache', type: 'cache', description: 'Cached prices' },
  ],
  notifySources: {              // Friendly labels for the notification `source` slugs
    'my-events': 'My Events',   //   this module emits (optional). See Notifications.
  },

  // Lifecycle hooks (optional — used when registering via nph:register event):
  init(api) { /* called when module is enabled */ },
  destroy(api) { /* called when module is disabled */ },
});
```

### Config Types

Config fields are rendered automatically in Settings → Modules when the module row is expanded.

| Type | Fields | Rendered As |
|------|--------|-------------|
| `toggle` | `key`, `label`, `description?`, `default` | Checkbox |
| `number` | `key`, `label`, `description?`, `default`, `min?`, `max?`, `step?` | Number input |
| `text` | `key`, `label`, `description?`, `default`, `pattern?` | Text input |
| `select` | `key`, `label`, `description?`, `default`, `options` | Dropdown |
| `list` | `key`, `label`, `description?`, `default` | List of strings with add/remove UI |
| `section` | `label` | Visual separator in config panel (no key needed) |

Options for `select` can be strings (`['a', 'b']`) or objects (`[{ value: 'a', label: 'Alpha' }]`).

Additional config features:
- **`showWhen`**: Set to another config key to conditionally show this field only when that toggle is enabled.
- **`validate(value)`**: Function returning an error string if invalid, or falsy if valid. Note: `validate` functions are only available on the live module definition, not the serialized manifest.

Reading config values at runtime:

```javascript
// Preferred: use NPH.core helper
const cfg = NPH.core.getModuleConfig('my-helper');
const myToggle = cfg.myToggle !== undefined ? cfg.myToggle : false;

// Set a config value programmatically:
NPH.core.setModuleConfigValue('my-helper', 'myToggle', true);

// Reset all config for a module to defaults:
NPH.core.resetModuleConfig('my-helper');
```

Or if using the `init(api)` lifecycle:

```javascript
init(api) {
  const val = api.settings.get('myToggle'); // undefined if not set
  api.settings.set('myToggle', true);       // set a value
}
```

---

## Module init & dependency load order

The core treats `requires.modules` as a real load-order gate, not a warning.
Every module's `def.init(api)` waits until each declared dependency is
**registered, enabled, and already initialized**. If a dep isn't installed,
your `init` simply never fires (and the user gets a warning badge in Settings).
If a dep is installed but disabled, your `init` waits until they enable it —
then runs.

This eliminates the historical class of bugs where a downstream module's IIFE
body read `NPH.items.getItem(...)` before the items module had a chance to
publish its `NPH.items` API surface.

### Rules of thumb

1. **If you depend on another module's API, put your work in `init(api)`.**
   The IIFE body publishes your manifest; `init` runs once the framework can
   prove your deps are ready.

   ```javascript
   NPH.registerModule({
     id: 'my-helper',
     requires: { modules: ['items'] },

     init(api) {
       // NPH.items.* is guaranteed to be the real API here.
       const rec = await NPH.items.getItem('Blue Draik Egg');
       // ...
     },
   });
   ```

2. **Modules with no `init` are implicitly initialized** as soon as core
   finishes its first microtask drain. Provider modules (items, ui,
   notifications, activities, scheduler) work this way: they publish their
   `NPH.<name>` namespace synchronously in their IIFE and don't need an
   `init` of their own.

3. **For ad-hoc dep-gated code outside a `registerModule` call**, use
   `NPH.whenModulesReady`:

   ```javascript
   NPH.whenModulesReady(['items', 'notifications'], () => {
     // fires once both deps are initialized + enabled; waits indefinitely
     // (re-firing if the user enables them later) otherwise.
   });
   ```

   Useful for helper scripts that piggyback on the framework without owning
   a module of their own (e.g. a custom UI overlay that wants to consume
   `NPH.items`).

4. **Cycles are detected** at drain time. If module A requires B and B
   requires A, both get parked in `_brokenCycles` and surfaced as an error
   in Settings. Neither will ever `init`. Restructure to break the loop.

5. **Settings UI surfaces three states per module** so you can debug a
   dependency that's not firing:
   - **Pending** — registered, waiting on at least one dep
   - **Broken cycle** — parked due to a dependency cycle
   - **Initialized** — `init` has run (or no `init` was declared)

### When you'd still keep code in the IIFE body

If your module has no `requires.modules` (or only needs `lib`), running in the
IIFE body is fine — and faster, because you don't pay the microtask round-trip.
Most simple page helpers fit this shape.

---

## NPH API Reference

This guide covers the core surface inline. Larger subsystems have their own focused reference docs:

| Reference | Covers |
|---|---|
| [nph-dom-reference.md](nph-dom-reference.md) | `NPH.dom.*` — realm-aware DOM helpers for Vue/SPA pages and iframes |
| [nph-activities-reference.md](nph-activities-reference.md) | `NPH.activities.*` — registering Explore-panel activities, quick links, shops, games |
| [nph-detectors-reference.md](nph-detectors-reference.md) | Activity tracking — writing detectors, keys/`trackKey`, marking & reading status |
| [nph-notifications-reference.md](nph-notifications-reference.md) | `NPH.notify` and `NPH.logEvent` — toasts, the notification log, and the events store |
| [nph-hotkeys-reference.md](nph-hotkeys-reference.md) | `NPH.hotkeys.*` — declaring keyboard shortcuts and rebinding |
| [css-reference.md](css-reference.md) | Theme variables and `nph-ui-*` / `nph-*` CSS classes |

### Core Utilities

```javascript
NPH.version                    // '1.0.0' — current core version
NPH.getNST()                   // Date object in Neopets Standard Time (PST/PDT)
NPH.getNSTDate()               // 'YYYY-MM-DD' string in NST
NPH.formatNP(number)           // '1,234 NP' formatted string
NPH.daysBetween(dateA, dateB)  // Number of days between two dates
NPH.semverSatisfies(v, c)      // Check version against constraint ('>=1.0.0', '^2.0')
```

### Storage (localStorage)

```javascript
NPH.getEntry(key)              // Read JSON from localStorage (nph: prefix added)
NPH.setEntry(key, value)       // Write JSON to localStorage + dispatch nph:update event
```

### IndexedDB Storage (NPH.db)

Async storage layer for growing collections (event logs, inventories, caches). Modules declare stores in `registerModule({ stores: [...] })`. Core handles schema creation and upgrades automatically.

```javascript
// ─── Basic CRUD ──────────────────────────────────────────────────────────

await NPH.db.put('my-store', record)       // Insert or update. Returns key.
await NPH.db.add('my-store', record)       // Insert only (fails if key exists). Returns key.
await NPH.db.get('my-store', key)          // Get by primary key. Returns record or null.
await NPH.db.delete('my-store', key)       // Delete by primary key.
await NPH.db.clear('my-store')             // Delete all records in store.
await NPH.db.count('my-store')             // Count records. Accepts { index, range }.

// ─── Batch ───────────────────────────────────────────────────────────────

await NPH.db.putMany('my-store', records)  // Batch put in single transaction. Returns keys[].

// ─── Querying ────────────────────────────────────────────────────────────

// getAll — simple bulk read with optional index, range, limit, offset, direction
await NPH.db.getAll('events', {
  index: 'timestamp',
  direction: 'prev',          // 'next' (default) or 'prev'
  limit: 50,
  offset: 0,
});

// query — index lookup with JS filter function
await NPH.db.query('items', {
  index: 'image_id',
  range: NPH.db.range.only('bluedraik_egg'),
  filter: (rec) => rec.price > 1000,
  limit: 10,
  direction: 'next',
});

// ─── IDBKeyRange helpers ─────────────────────────────────────────────────

NPH.db.range.only(value)                   // Exact match
NPH.db.range.bound(lower, upper)           // Between lower and upper (inclusive)
NPH.db.range.lowerBound(value)             // >= value
NPH.db.range.upperBound(value)             // <= value

// ─── Change notifications ────────────────────────────────────────────────

// Subscribe to changes on a store (fires on put/add/delete/clear, cross-tab).
const unsub = NPH.db.onChange('my-store', (storeName) => {
  console.log(storeName, 'was updated');
});

// Subscribe to all stores:
NPH.db.onChange('*', (storeName) => { /* ... */ });

// Unsubscribe:
unsub();
```

### Event Logging (NPH.logEvent)

Append durable, reviewable records to the IndexedDB `events` store. Full reference — record shape, dedup rules, and when to log vs. notify — in **[nph-notifications-reference.md](nph-notifications-reference.md)**.

```javascript
NPH.logEvent({ source: 'fishing', type: 'catch', message: 'Caught: Old Boot' });
```

### DOM Helpers

```javascript
NPH.hasText('some text')       // true if page body contains the text
NPH.hasImg('partial/src')      // true if an img with matching src exists
NPH.hasButton('Button Text')   // true if a .btn-single__2020 with that text exists
NPH.observeFor(checkFn, cb)    // Run cb when checkFn() returns true (uses MutationObserver)
```

### Notifications

`NPH.notify(message, opts)` shows a toast and/or logs a persisted, cross-tab notification. Three modes — default (toast + logged), `silent: true` (logged only), `ephemeral: true` (toast only):

```javascript
NPH.notify('Caught a Titanic Giant Squid!', { type: 'success', source: 'fishing' });
NPH.notify('Grave Danger is now available', { source: 'tracker', ephemeral: true });
```

**Naming your `source`.** The `source` slug is the stable key used for muting and for
filtering in the events browser — keep it short and stable. It's also what those
surfaces *display*, resolved through `NPH.notifySourceLabel(source)`:

1. Built-in framework sources have curated labels.
2. If `source` matches an installed module's id, its manifest **name** is used.
3. Otherwise, a label declared in any module's **`notifySources`** manifest map wins.
4. Failing all that, the slug is Title-Cased (`my-events` → `My Events`).

So the simplest path is to emit with `source: '<your-module-id>'` and it shows your
module's name for free. If you use a custom slug (e.g. `'random-event'` from a module
named `random-event-logger`), declare it so it reads nicely:

```javascript
NPH.registerModule({
  id: 'random-event-logger',
  // ...
  notifySources: { 'random-event': 'Random events' },
});
```

Full reference — every option, live progress handles, `NPH.onNotify`, and the `NPH.core` management methods — in **[nph-notifications-reference.md](nph-notifications-reference.md)**. (Installed by the notifications module; null-check if your module can run without it.)

### Ready Queue

```javascript
// Wait for both lib + renderer to be ready:
NPH.ready(function () {
  // Safe to use NPH.renderer, NPH.ui, etc.
});

// Wait for lib only (no renderer needed):
NPH.ready(function () {
  // Safe to use NPH.getEntry, NPH.registerModule, etc.
}, { requireRenderer: false });
```

### Module Queries

```javascript
NPH.isModuleEnabled('module-id')  // Check if a module is enabled by the user
NPH.logError('source', error)     // Log an error (surfaced in Settings → Modules)
```

### NPH.core Methods

```javascript
// ── Module introspection ──
NPH.core.getModuleManifest(id)     // Get a module's persisted manifest
NPH.core.getAllModuleManifests()    // Get all known module manifests
NPH.core.isModuleActive(id)        // Check if a module registered in this page load
NPH.core.checkDependencies(manifest) // Returns array of warning strings
NPH.core.buildSettingsData()        // Build the data object for renderSettings()

// ── Module config helpers ──
NPH.core.getModuleConfig(moduleId)                  // Get config object for a module
NPH.core.setModuleConfigValue(moduleId, key, value) // Set a single config value
NPH.core.resetModuleConfig(moduleId)                // Reset all config to defaults
```

---

## Item / Price API

Items live in the **`nph-items`** module ([main/modules/nph-items.user.js](../main/modules/nph-items.user.js)) — a separate userscript install, **not** part of the framework bundle. This keeps the framework itself `@grant none` with zero cross-site URLs: users who don't install `nph-items` get a framework with no itemdb capability at all.

When installed, `nph-items` registers two modules:
- **`items`** — the data layer. Owns `NPH.items.*` API, the IndexedDB `items` store, and a page scanner that detects item images, fetches missing data from itemdb, and fires `nph:items-scanned` events. Other modules depend on this for cached price/rarity data.
- **`item-annotations`** — opt-out UI overlay. Subscribes to scan events and draws price/rarity/SDB badges. Can be disabled without disabling the items API.

**Declaring the dependency.** Modules that read item data should declare it so users get a clear warning if `nph-items` isn't installed:

```javascript
NPH.registerModule({
  id: 'my-helper',
  // ...
  requires: { lib: '>=1.0.0', modules: ['items'] },
});
```

### Setup

The fetch functions take a `gmXhr` argument (the caller's `GM_xmlhttpRequest`) because grants live at the userscript-header level — `nph-items` brings the grant for itself, and consumer modules bring it for their own calls:

```javascript
// ==UserScript==
// ...
// @grant        GM_xmlhttpRequest
// @connect      itemdb.com.br
// ==/UserScript==

(function () {
  // When using @grant, NPH lives on unsafeWindow:
  const NPH = typeof unsafeWindow !== 'undefined' ? unsafeWindow.NPH : window.NPH;
  if (!NPH) return;

  // ... register module ...
```

Call sites are null-safe via optional chaining, so modules degrade cleanly when `nph-items` is missing:

```javascript
const entry = await NPH.items?.getItem(name);
if (!entry) { /* items not installed, or cache miss */ }
```

### Fetch Functions

All fetch functions save results to IndexedDB automatically.

```javascript
// Batch fetch by item names → Promise<record[]>
NPH.items.fetchItems(['Blue Draik Egg', 'Red Codestone'], GM_xmlhttpRequest)
  .then(records => { /* array of item records */ });

// Single item fetch → Promise<record | null>
NPH.items.fetchItem('Blue Draik Egg', GM_xmlhttpRequest);

// Batch fetch by image IDs → Promise<record[]>
NPH.items.fetchItemsByImageId(['bluedraik_egg', 'red_codestone'], GM_xmlhttpRequest);

// Search with query syntax → Promise<{ content, page, totalResults, resultsPerPage }>
NPH.items.searchItemDB('Draik Egg', { limit: 10, sortBy: 'price' }, GM_xmlhttpRequest);
```

### Local Cache Lookup

These read from IndexedDB. All return Promises (async).

```javascript
// Look up a single item by name → Promise<record | null>
const item = await NPH.items.getItem('Blue Draik Egg');

// Look up by image_id → Promise<record | null>
const item = await NPH.items.getItemByImageId('bluedraik_egg');

// Look up multiple items by name → Promise<Map<name, record>>
const items = await NPH.items.getItems(['Blue Draik Egg', 'Red Codestone']);

// Check if a cached record is still fresh (default = user's configured TTL, currently 1 day)
NPH.items.isCachedPriceFresh(record, maxAgeDays);

// Save records to IndexedDB (accepts array of records or legacy map)
await NPH.items.saveItems(records);

// Convert itemdb API response to record array
const records = NPH.items.itemDBToRecords(apiResponseMap);
```

### Scan Events

The `items` module scans every Neopets page for item images on load and on DOM mutation. After each scan it fires a `CustomEvent` on `window`:

```javascript
window.addEventListener('nph:items-scanned', (e) => {
  const { phase, items } = e.detail;
  // phase: 'cached' (initial render from IDB) or 'fresh' (after itemdb fetch)
  // items: [{ element, imageUrl, imageFile, type, entry, itemName, ... }]
  for (const item of items) {
    if (item.entry) { /* react to detected item */ }
  }
});
```

This is how `item-annotations` draws badges, and how modules like SDB tracking can react to items the user has seen without owning their own scanner.

To trigger a manual scan after injecting DOM that the MutationObserver may miss:

```javascript
await NPH.items.scanNow();
```

### Item Record Shape

```javascript
{
  name: 'blue draik egg',      // Lowercase key (primary key in IndexedDB)
  displayName: 'Blue Draik Egg', // Original casing for display
  price: 1500000,              // Guide price in NP (null if unknown)
  ts: 1713456789000,           // Timestamp when cached
  rarity: 99,                  // Item rarity
  saleStatus: 'active',        // Sale status
  inflated: false,             // Whether price is flagged as inflated
  slug: 'blue-draik-egg',      // itemdb URL slug
  item_id: 12345,              // itemdb item ID
  image_id: 'bluedraik_egg',   // Neopets image filename (no extension)
  isNC: false,                 // Whether it's a Neocash item
  estVal: 1000,                // Estimated NP value (from Neopets)
}
```

---

## Safety Deposit Box (`showInSDB`)

To send the user to their Safety Deposit Box focused on an item or category, call **`NPH.showInSDB(opts)`**. Don't hand-roll a check against the SDB module — this one call routes for you:

- If the **`sdb-tracker`** module is installed and enabled, it opens that module's in-page browse panel (`NPH.sdb.openPanel`), pre-filtered.
- Otherwise it opens a floating window on the native `safetydeposit.phtml` page.

`showInSDB` is part of the framework bundle, so it's always available regardless of whether `sdb-tracker` is installed.

```javascript
// By item name — panel: exact:"…" ; native: obj_name=…
NPH.showInSDB({ name: 'Imposter Apple', title: 'SDB — Imposter Apple' });

// By category token — panel: cat:food ; native: mapped category id
NPH.showInSDB({ category: 'food' });

// Raw panel query (full panel syntax: cat:, tag:, r:, qty:, value:, exact:"…")
NPH.showInSDB({ search: 'cat:food r:>90' });
```

**Options** (all optional):

| Option | Purpose |
| --- | --- |
| `name` | Item name. Panel → `exact:"name"`; native → `obj_name=name`. |
| `search` | Raw panel query string. Overrides `name`/`category` for the panel. |
| `category` | Category token (`'food'`, `'toys'`, `'books'`, `'codestones'`…). Works for both the panel (`cat:token`) and the native page (mapped to its numeric category id). |
| `sort`, `tag` | Forwarded to the panel. |
| `url` | Explicit native fallback URL (overrides the `name`/`category` build). |
| `title`, `width`, `height`, `id` | Floating-window options — used only on the native-window fallback. |
| `fallback` | What to do when the panel isn't available. Default opens a floating window. Pass `false` (or `'none'`) for **panel-only** — nothing opens and it returns `false`, so callers that own a richer fallback can take over. |

**Returns** `true` only if the in-page panel was used; `false` otherwise (window opened, or panel unavailable with `fallback: false`).

The `fallback: false` mode lets a module keep its own fallback while still preferring the panel:

```javascript
// Try the in-page panel; if sdb-tracker isn't installed, fall through to our
// own handling (e.g. open in a new tab to keep the current page in place).
if (NPH.showInSDB({ search: 'cat:codestones', fallback: false })) return;
window.open('/safetydeposit.phtml?category=2', '_blank', 'noopener');
```

---

## UI Components

All UI components use CSS variables from the active theme, so they match the user's chosen appearance automatically.

### Toast (Simple)

```javascript
NPH.ui.showToast('Saved!');
NPH.ui.showToast('Error occurred', { duration: 5000, color: '#fff', background: '#c00' });
NPH.ui.showToast('Processing...', { persist: true, id: 'my-toast' }); // stays until removed
```

### Inject CSS

```javascript
NPH.ui.injectCSS('my-helper-styles', `
  .my-badge { font-size: 10px; color: var(--nph-text-muted); }
`);
```

### Button

```javascript
const btn = NPH.ui.createButton('Click Me', () => { /* handler */ }, {
  size: 'small',      // 'small' | 'medium' | 'large'
  variant: 'primary', // 'primary' | 'success' | 'danger' | 'accent'
  title: 'Tooltip',
  className: 'extra-class',
});
document.body.appendChild(btn);
```

### Status Badge, Data Row, Panel Section

Hand-write the markup — core owns the shared CSS classes:

```html
<span class="nph-status nph-status-success">Available</span>
<!-- Variants: nph-status-success | nph-status-warning | nph-status-error | nph-status-muted -->

<div class="nph-data-row">
  <span class="nph-data-label">Rarity</span>
  <span class="nph-data-value">99</span>
</div>

<div class="nph-panel-section">
  <div class="nph-panel-section-title">Section heading</div>
  <!-- body content -->
</div>
```

### Windows (Floating Panels, Game Overlays, Inline Containers)

`NPH.ui.window(opts)` is the single factory for any panel-shaped piece of UI —
a persistent game-helper overlay, a system floating window with an iframe
inside, or an inline-in-document container. You opt into exactly the features
you need; everything is off by default unless noted otherwise.

```javascript
const win = NPH.ui.window({
  // Identity
  id: 'my-window',                    // required for position persistence
  title: 'My Window',

  // Positioning — pick ONE shape:
  //   undefined          → centered (default for floating windows)
  //   'top-right' | 'top-left' | 'bottom-right' | 'bottom-left' | 'center'
  //   'inline'           → renders in document flow (no fixed positioning)
  //   { x: 100, y: 200 } → explicit pixel coords
  position: 'top-right',

  // Size
  width: 320,                          // number (px) or CSS string ('320px', 'auto', etc.)
  height: 400,
  minWidth: 280,                       // honored when resizable: true
  minHeight: 200,

  // Features (all opt-in for explicit control)
  draggable: true,                     // default true for floating, false for inline
  resizable: true,                     // adds a corner resize handle
  minimizable: true,                   // adds a minimize button to the title bar
  closable: true,                      // adds a close button (default true)
  persistPosition: true,               // saves position/size by `id` to localStorage

  // Appearance
  compact: false,                      // tighter padding + smaller body font
  flushBody: false,                    // drop body padding (good for iframes/canvases)

  // Initial content
  body: '<div>Initial content</div>',  // string or DOM Element

  // Callbacks
  onClose:    () => { /* cleanup */ },
  onMinimize: (isMinimized) => { /* react to state */ },
});

// Returned handle:
win.el            // root <div> (already mounted to document.body for floating)
win.bodyEl        // body container — append child elements or set innerHTML
win.titleEl       // the <span> holding the title text
win.setTitle('New Title');
win.setContent('<div>Updated content</div>');   // string or DOM Element
win.setURL('/water/fishing.phtml');             // load a Neopets page in an iframe
win.close();                                    // remove the window and call onClose
win.minimize();                                 // collapse the body
win.expand();                                   // restore from minimize
win.isMinimized();                              // boolean
win.bringToFront();                             // raise z-index above siblings
```

The window inherits theme colors automatically (Neopets basic chrome — yellow
title bar with pattern overlay, orange borders, Cafeteria title font, Museo
Sans Rounded body).

**Common shapes:**

```javascript
// Game-helper overlay panel (Time Tunnel, Mystery Pic, etc.)
NPH.ui.window({
  id: 'my-helper', title: 'My Helper', width: '240px',
  position: 'top-right',
  draggable: true, minimizable: true, closable: true, compact: true,
});

// System floating window with iframe (Settings, Shop Wizard, etc.)
const win = NPH.ui.window({
  id: 'lookup', title: 'Results', width: 500, height: 400,
  resizable: true, persistPosition: true, minimizable: true, closable: true,
});
win.setURL('/some-page.phtml');

// Inline container that sits in the page flow
const inlinePanel = NPH.ui.window({
  title: 'Inline section', position: 'inline', width: '100%',
});
someParent.appendChild(inlinePanel.el);
```

---

## CSS Classes & Variables

The framework ships a token + atom system you can compose without writing any
of your own CSS. The exhaustive list lives in
[`docs/css-reference.md`](css-reference.md); the summary below is enough to
get started.

### The `.nph-ui-themed` contract

Tokens (`var(--nph-*)`) only resolve **inside** a `.nph-ui-themed` ancestor.
Every NPH-rendered surface — windows, menus, modals, toasts, the bottom bar —
already applies it. If you're building your own panel from scratch, wrap the
root:

```html
<div class="nph-ui-themed nph-ui-pad">
  <!-- atoms inside here will pick up the active theme -->
</div>
```

### Typography atoms

`.nph-ui-text-sm` (12px), `-xs` (11px), `-xxs` (10px); colors:
`.nph-ui-text-dim`, `-muted`, `-accent`, `-success`, `-warn`, `-error`;
modifiers: `.nph-ui-text-bold`, `-mono`, `-ellipsis`. The display-font
heading is `.nph-ui-heading`.

### Layout atoms

`.nph-ui-pad` (canonical section inset), `.nph-ui-stack` / `-sm` / `-lg`
(vertical flex), `.nph-ui-row` / `.nph-ui-row-between` (horizontal flex),
`.nph-ui-grid`, `.nph-ui-divider`, `.nph-ui-infobox`, `.nph-ui-toolbar`,
`.nph-ui-empty`.

### Buttons

`.nph-ui-btn` + a variant: `-primary`, `-success`, `-danger`, `-warn`,
`-accent`, `-ghost`, `-flat`, `-bare`, `-icon`. Size step: `-lg`. Group
them inside `.nph-ui-btn-group` (use `.is-active` to mark the selected one).

### Inputs

`.nph-ui-input`, `.nph-ui-textarea`, `.nph-ui-select`, `.nph-ui-search`
(input with magnifier), `.nph-ui-checkbox`, `.nph-ui-radio`,
`.nph-ui-switch`. Group with `.nph-ui-field` + `.nph-ui-label` +
`.nph-ui-hint`.

### Helper-panel content

Owned by `lib/ui/components/core.user.js` and meant for use inside helper
panels — `.nph-panel-section` + `-title`, `.nph-data-row` +
`.nph-data-label` + `.nph-data-value`, `.nph-status` +
`.nph-status-success/-warning/-error/-muted`, `.nph-price-badge` +
`.nph-price-guide/-positive/-negative/-neutral/-unknown`.

### What the framework does NOT ship anymore

If you find old code referencing these, refactor:

- **`.nph-text-sm/-dim/-muted/-accent/...`** (no `-ui-`) — renamed to
  `.nph-ui-text-*`. The legacy 10px size lives as `.nph-ui-text-xxs`.
- **`.nph-mt-1/-mt-2/-mb-1/-separator/-divider/-infobox`** — removed.
  Use `.nph-ui-divider` / `.nph-ui-infobox`, or inline `style="margin-*"`
  for one-off spacing.
- **`.nph-input/-input-sm`** — renamed to `.nph-ui-input` (and the
  size variant was retired; the `-sm` alias is now a no-op).
- **`.nph-btn/-btn-sm/-md/-lg/-primary/...`** — renamed to `.nph-ui-btn*`.
- **`.nph-float-win/-header/-body/...`** — gone. The single floating-window
  factory is now `NPH.ui.window(opts)`, which emits `.nph-ui-window*`.
- **`.nph-context-menu`** — gone. `NPH.ui.menu(opts)` emits `.nph-ui-menu*`.
- **`.nph-collapse/-header/-title`** — replaced by `.nph-ui-collapse*` (via
  `NPH.ui.collapse` / `NPH.ui.collapseHTML`).

### Theme Variables

All atoms and surfaces use CSS custom properties. Reference them in injected
CSS or in the Custom CSS settings textarea:

```css
/* ── Core colors ── */
var(--nph-bg)              /* Panel background */
var(--nph-bg-hover)        /* Hover state background */
var(--nph-border)          /* Border color */
var(--nph-text)            /* Primary text */
var(--nph-text-hover)      /* Hover text */
var(--nph-text-muted)      /* Secondary text */
var(--nph-text-dim)        /* Tertiary text */
var(--nph-accent)          /* Accent color */
var(--nph-separator)       /* Divider lines */
var(--nph-shadow)          /* Box shadow color */
var(--nph-checkbox)        /* Checkbox accent */

/* ── Semantic status colors ── */
var(--nph-color-error)     /* Error/red */
var(--nph-color-warning)   /* Warning/yellow */
var(--nph-color-success)   /* Success/green */

/* ── Status dots ── */
var(--nph-dot-available)   /* Green status dot */
var(--nph-dot-done)        /* Grey done dot */
var(--nph-dot-cooldown)    /* Yellow cooldown dot */

/* ── Radius scale ── */
var(--nph-radius)          /* Default border radius */
var(--nph-radius-sm)       /* Small radius (4px) */
var(--nph-radius-md)       /* Medium radius (6px) */

/* ── Typography ── */
var(--nph-font-size)       /* Base font size */
```

---

## Common Patterns

### Pattern: Page-Specific Helper

Most modules target a specific page and add an overlay or modify the UI.

```javascript
// @match  https://www.neopets.com/games/pyramids/*

const NPH = window.NPH;
if (!NPH) return;

NPH.registerModule({ id: 'my-game', /* ... */ });
if (!NPH.isModuleEnabled('my-game')) return;

// Create an overlay panel
const panel = NPH.ui.window({
  id: 'my-game-panel',
  title: 'Game Advisor',
  position: 'top-right',
  draggable: true,
  minimizable: true,
  closable: true,
  compact: true,
});

// Read the page, compute advice, update panel
function update() {
  const state = readGameState();
  panel.setContent(renderAdvice(state));
}

// Watch for DOM changes (e.g., new cards dealt)
NPH.observeFor(() => document.querySelector('.game-card'), update);
```

### Pattern: Module with IndexedDB Store

```javascript
NPH.registerModule({
  id: 'my-tracker',
  name: 'My Tracker',
  version: '1.0.0',
  tags: ['tracker'],
  stores: [
    {
      name: 'my-tracker-log',
      indexes: ['timestamp', 'type'],
    },
  ],
  requires: { lib: '>=1.0.0' },
});

if (!NPH.isModuleEnabled('my-tracker')) return;

// Write a record
await NPH.db.put('my-tracker-log', {
  timestamp: new Date().toISOString(),
  type: 'visit',
  message: 'Visited the page',
});

// Read the last 20 entries, newest first
const recent = await NPH.db.getAll('my-tracker-log', {
  index: 'timestamp',
  direction: 'prev',
  limit: 20,
});

// Listen for changes (including from other tabs)
NPH.db.onChange('my-tracker-log', () => {
  console.log('Log updated!');
});
```

### Pattern: Floating Window for Results

```javascript
// Intercept a form submission and show results in a floating window
const form = document.querySelector('form[action="/some/action.phtml"]');
form.addEventListener('submit', (e) => {
  e.preventDefault();

  const win = NPH.ui.window({
    id: 'my-result-window',
    title: 'Results',
    width: 500,
    height: 400,
    resizable: true,
    persistPosition: true,
    minimizable: true,
    closable: true,
  });

  // Submit via iframe inside the floating window
  const formData = new FormData(form);
  const params = new URLSearchParams(formData);
  win.setURL(form.action + '?' + params.toString());
});
```

### Pattern: Module with User Config

```javascript
NPH.registerModule({
  id: 'my-helper',
  name: 'My Helper',
  version: '1.0.0',
  tags: ['helper'],
  config: [
    { type: 'section', label: 'Behavior' },
    { key: 'autoRefresh', type: 'toggle', label: 'Auto-refresh', default: false },
    { key: 'refreshInterval', type: 'number', label: 'Interval (seconds)',
      default: 30, min: 5, max: 300, showWhen: 'autoRefresh' },
    { type: 'section', label: 'Appearance' },
    { key: 'theme', type: 'select', label: 'Display mode', default: 'compact',
      options: [
        { value: 'compact', label: 'Compact' },
        { value: 'detailed', label: 'Detailed' },
      ] },
    { key: 'watchlist', type: 'list', label: 'Watched items', default: [] },
  ],
  requires: { lib: '>=1.0.0' },
});

if (!NPH.isModuleEnabled('my-helper')) return;

// Read config values via NPH.core
const cfg = NPH.core.getModuleConfig('my-helper');
const autoRefresh = cfg.autoRefresh ?? false;
const interval = cfg.refreshInterval ?? 30;
const watchlist = cfg.watchlist ?? [];
```

---

## Important Constraints

### Neopets CSS Limitations

Neopets strips certain CSS properties from `<style>` tags injected into the page:
- `position` (fixed, absolute, relative)
- `border-radius`
- `max-width`

**Workaround:** Use inline styles for these properties, or use `NPH.ui.injectCSS()` which appends to `<head>` where stripping doesn't occur. The NPH UI components handle this internally.

### `@grant` and `window.NPH`

When your module uses `@grant GM_xmlhttpRequest` (or any `@grant` other than `none`), the script runs in a sandbox. `window` refers to a wrapper, not the page's real window. To access NPH:

```javascript
const NPH = typeof unsafeWindow !== 'undefined' ? unsafeWindow.NPH : window.NPH;
```

### Module ID Conventions

- Use lowercase, hyphenated ids: `my-helper`, `shop-prices`, `quest-helper`
- Keep ids stable — they're used as localStorage keys and settings references
- Don't reuse ids from existing modules (check [main/modules/](../main/modules/) and [package/](../package/))

### IndexedDB Store Naming

- Prefix store names with your module id to avoid collisions: `my-tracker-log`, `my-tracker-stats`
- Reserved store names: `events` (declared by `lib/nph-events.user.js`, bundled with the framework), `items` (declared by the `nph-items` module) — do not redeclare these

### File Organization

| Directory | Purpose |
|-----------|---------|
| `main/build/` | Reference build tooling (not needed by users). `bundle-framework.py` concatenates `lib/` (in `SOURCES` order) into the bundle; `build-manifest.py` generates `main/manifest.json` from module `@version`/`@changelog` headers. Run from `main/build/`: `python bundle-framework.py`, `python build-manifest.py`. |
| `lib/` | Framework sources bundled by `build/bundle-framework.py` into `nph-neopets-helper.user.js`. Edit here, not in the bundle. |
| `lib/ui/components/` | Self-contained UI primitives — each owns its factory + CSS in one file (palette, core, window, menu, collapse). |
| `lib/ui/panels/` | Larger NPH-owned surfaces — settings, config, events browser, notifications panel, default theme-bar. |
| `main/nph-neopets-helper.user.js` | Built bundle. **Never edit directly** — re-run `python bundle-framework.py` (from `main/build/`) instead. |
| `main/modules/` | Stable user-installable modules (items, kadoatery, sdb, etc.). |
| `main/nph-repo.user.js` | Repo helper — install/update flow across the official modules. |
| `package/helpers/` | Stable helper userscripts (game solvers, watchers, codebreakers). |
| `package/enhancements/` | Stable page enhancements (timers, inventory, gallery sort). |
| `package/advantage/` | Optional automation toolkit and modules that depend on it (`nph-auto`, `nph-scheduler`, the auto-* helpers). Separate so the framework stays `@grant none`. |
| `package/alpha/` | Experimental/in-progress modules. May break across bundle versions. |
| `deprecated/` | Removed or superseded code retained for reference only. Do not load. |
