> Part of the framework bundle — available whenever NPH is loaded.

`NPH.activities` is the registry behind the **Explore panel** and the **Quick Links bar**. Modules use it to add their own navigation entries (activities, quick links, shops, games) so they show up in the panel and bar alongside the built-in catalog, and to read/write per-activity tracking state.

Lives in [lib/nph-activities.user.js](../lib/nph-activities.user.js). The built-in catalog (the items shipped by default) lives in [lib/nph-content.user.js](../lib/nph-content.user.js); the panel/bar rendering lives in [lib/nph-activities-panel.user.js](../lib/nph-activities-panel.user.js).

> Tracking state (marking an activity done / on cooldown and reading its status) is covered in [nph-detectors-reference.md](nph-detectors-reference.md). This doc covers **registering** entries.

---

## Categories

Every item has a `category` that decides which **tab** of the Explore panel it lands in:

| Category | Tab | On the Quick Links bar? |
|---|---|---|
| `activity` | Activities | Yes (default) — dailies, freebies, timed events, wheels, quests |
| `quick-link` | Quick Links | Yes — the bar buttons; usually mirror an activity's tracked state via `trackKey` |
| `shop` | Shops | No (`showInMenu: false`) — browsable navigation only |
| `game` | Games | No — browsable; games carry trophy/score data |
| `bookmark` | Quick Links | Injected dynamically by the bookmarks module via an item provider |

---

## Section tags

Within a category, items are grouped by **section tags** (`dailies`, `freebies`, `timed`, `wheels`, `quests`, `shops`, …). An item declares its sections via the `tags` array; each entry is `{ tag, order }`, so one item can appear under multiple sections and the `order` sorts it within each. Tags are defined in [lib/nph-content.user.js](../lib/nph-content.user.js).

---

## Registering items

### `NPH.activities.registerItem(def)`

Register a single entry. Carries forward any existing tracking state for the key. Lives at [nph-activities.user.js:480](../lib/nph-activities.user.js#L480).

The **item definition** shape (only `key`, `label`, `url` are required):

| Field | Type | Default | |
|---|---|---|---|
| `key` | string | — | **Required.** Unique identity (e.g. `'ql:lab-ray'`). |
| `label` | string | — | **Required.** Display name. |
| `url` | string | — | **Required.** Target URL. |
| `category` | string | `'activity'` | `'activity'` \| `'quick-link'` \| `'shop'` \| `'game'` \| `'bookmark'`. |
| `tags` | array | `[]` | Section placements: `[{ tag, order }]`. |
| `trackKey` | string\|null | `null` | Read status from this key instead of `key` (see below). |
| `openMode` | string | `'tab'` | `'tab'` \| `'newtab'` \| `'window'` \| `'window-bare'`. |
| `img` | string\|null | `null` | Image used in status badges. |
| `showInMenu` | boolean | `true` | Show on the Quick Links bar. |
| `showInActivities` | boolean | `true` | Show in the Activities panel. |
| `hideWhenDone` | boolean | `false` | Hide from the bar once status is `done`. |
| `hideWhenDoneActivities` | boolean | `false` | Hide from the panel once `done`. |
| `markOnClick` | boolean | `false` | Clicking marks it done (no page detection needed). |
| `timeWindows` | array\|null | `null` | NST availability windows; renders `cooldown` outside them. |

```js
NPH.activities.registerItem({
  key: 'my-helper:daily',
  label: 'My Daily',
  url: '/my/path.phtml',
  category: 'activity',
  tags: [{ tag: 'dailies', order: 50 }],
  hideWhenDone: true,
});
```

### `NPH.activities.registerItemsBatch(fn)`

Wrap many `registerItem` calls so the registry persists once instead of per item. Lives at [nph-activities.user.js:551](../lib/nph-activities.user.js#L551).

### `NPH.activities.seedOnce(versionKey, signature, seedFn, opts?)`

Version-gated bulk registration — **the preferred way to seed a catalog.** Runs `seedFn` (which should batch its `registerItem` calls) only when `signature` differs from what was last seeded under `versionKey`; otherwise it's a no-op. Returns `true` if the seed ran, `false` if skipped. `opts.probeKey` lets it short-circuit if a known key is already present. Lives at [nph-activities.user.js:587](../lib/nph-activities.user.js#L587).

```js
NPH.activities.seedOnce(
  'nph:my-catalog',                               // version key (unique to your module)
  'v1|' + items.map(i => i.key).join(','),        // signature — bump to re-seed
  () => NPH.activities.registerItemsBatch(
    () => items.forEach(i => NPH.activities.registerItem(i))
  ),
  { probeKey: items[0] && items[0].key }
);
```

---

## `trackKey` — decoupling display from tracking

An item's `key` is its identity in the registry; its **tracked status** can come from a different key via `trackKey`. This lets a Quick Links button (`ql:bank-interest`) mirror the status of the activity a detector actually marks (`bank-interest`) without sharing an identity. The resolver is:

```js
NPH.activities.trackKeyOf(item); // => item.trackKey || item.key
```

Real example from the built-in catalog ([nph-content.user.js:121](../lib/nph-content.user.js#L121)):

```js
{ key: 'ql:bank-interest', label: 'Bank Interest', url: '/bank.phtml',
  category: 'quick-link', tags: [{ tag: 'dailies', order: 10 }],
  trackKey: 'bank-interest', openMode: 'window-bare' }
```

---

## Section tags

### `NPH.activities.registerTag(id, def)`

Register a section (alias: `registerCategory`). Lives at [nph-activities.user.js:603](../lib/nph-activities.user.js#L603).

| Field | Type | Default | |
|---|---|---|---|
| `label` | string | — | Display name (e.g. `"Dailies"`). |
| `order` | number | `99` | Section sort order; lower sorts earlier. |
| `defaultHideWhenDone` | boolean | `false` | Items in this section hide when done unless overridden. |
| `showInMenu` | boolean | `true` | Show the section on the Quick Links bar. |

```js
NPH.activities.registerTag('my-section', { label: 'My Section', order: 40 });
```

---

## Dynamic item providers

### `NPH.activities.registerItemProvider(fn)`

Register a function that returns an array of item records, evaluated on every menu build. Use this when entries are user-generated or change at runtime (this is how the bookmarks module injects quick links) rather than seeded once. Lives at [nph-activities.user.js:645](../lib/nph-activities.user.js#L645).

---

## Reading the registry

| Function | Returns | |
|---|---|---|
| `getItemDef(key)` (alias `getItem`) | `ItemDef \| null` | A single registered item. |
| `getAllItems()` | `ItemDef[]` | Every registered item. |
| `getCategories()` | `{ [id]: TagDef }` | All registered section tags. |

---

## Cross-tab sync

When any tab rewrites the consolidated registry, a `nph:update` event fires on `window`; the panel and bar re-render from the refreshed cache. Listen for it if you maintain your own view of the registry:

```js
window.addEventListener('nph:update', rerender);
```

> The panel UI also uses a large set of override / custom-item / collapse-state functions on `NPH.activities` (`setItemOverride`, `addCustomItem`, `setCollapseState`, …). Those back the settings UI and aren't part of the module-author contract — see [nph-activities.user.js](../lib/nph-activities.user.js) if you're extending the panel itself.
