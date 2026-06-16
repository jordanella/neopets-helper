> Part of the framework bundle — available whenever NPH is loaded.

Activity **tracking** is how NPH knows whether a daily/timed activity is `available`, on `cooldown`, or `done`, and surfaces that as status dots and "now available" reminders. State is keyed by an activity key and read back through `NPH.activities`. There are two ways state gets written:

- **Detectors** — page-load sniffers registered via `NPH.registerDetector` that recognise "you already did this" on a Neopets page and mark the matching key. The shipped catalog registers its detectors this way; your module can too.
- **Direct marking** — a feature module that tracks its own activity by calling `NPH.activities.mark*` directly (e.g. after an action it performs), no detector needed.

This mirrors the content/detectors split: [lib/nph-content.user.js](../lib/nph-content.user.js) owns the *item definitions* (labels, URLs, section tags), [lib/nph-detectors.user.js](../lib/nph-detectors.user.js) owns the *detection logic only*, joined by **key**. See registering items in [nph-activities-reference.md](nph-activities-reference.md).

Lives in [lib/nph-detectors.user.js](../lib/nph-detectors.user.js).

---

## Registering a detector

### `NPH.registerDetector(def)`

Returns the detector's `id`. Re-registering an existing `id` replaces it (last-wins) — that's the override path. Detectors are dispatched once the DOM is ready; registering from any module (even one that loads later) is fine.

| Field | Type | Default | |
|---|---|---|---|
| `path` | string \| string[] \| `(path, search) => bool` | — | **Required.** Which page(s) this runs on. |
| `detect` | `() => void` | — | **Required.** Runs when `path` matches; acts via the `mark*` helpers (no args, no return). |
| `key` | string\|null | `null` | The activity key this marks (must match a content item's `key`). `null` for utility scrapers that mark nothing by key. |
| `id` | string | `'<module>.<key>'` | Stable identity for replace/disable. |
| `module` | string | `'detectors'` | Owning module — the detector only dispatches while this module is enabled. |
| `continue` | boolean | `false` | If `true`, later matching detectors still run (default: stop after the first match). |
| `priority` | number | `0` | Higher runs first among matches. Ordering only — to *suppress* another detector use `replaces`/`disable`/a duplicate `id`. |
| `replaces` | string \| string[] | — | Detector id(s) to suppress while this one is active. |

```js
NPH.registerDetector({
  key: 'my-helper:daily',
  module: 'my-helper',
  path: '/my/path.phtml',
  detect: () => NPH.activities.markDone('my-helper:daily'),
});

// Replace a built-in with a more comprehensive detector:
NPH.registerDetector({
  id: 'my-helper.better-bank',
  key: 'bank-interest',
  module: 'my-helper',
  path: '/bank.phtml',
  detect: () => { /* … */ },
  replaces: 'detectors.bank-interest',   // suppress the shipped one
});
```

A registered detector's `key` automatically counts as tracked (its activity gets a status dot) as long as its `module` is enabled — no separate `keys` manifest needed.

**Companion API:**

| Function | |
|---|---|
| `NPH.unregisterDetector(id)` | Remove a registration. |
| `NPH.disableDetector(id)` / `NPH.enableDetector(id)` | Turn a detector off/on. **Persisted** (`nph:detectors:disabled`) and reloaded before dispatch, so a disable survives reloads. This is the user/explicit-override path; to suppress a built-in *from your own module*, prefer the declarative `replaces` field, which re-applies each load without persisting. |
| `NPH.isDetectorDisabled(id)` | Whether a detector is currently disabled. |
| `NPH.getDetectorsForKey(key)` | All registered detectors that mark a given activity key. |
| `NPH.getDetector(id)` / `NPH.listDetectors()` | Look up one / list all. |

**User control:** the activities-panel item editor shows a *Status detection* control per activity — a single "detect automatically" switch when one detector marks that key, or a per-detector list when several do (so a user can disable the built-in default and keep an improved module detector). It calls `disableDetector`/`enableDetector` directly.

### Replacing vs. disabling

`replaces` (or re-registering a built-in's `id`) is the right tool when **your module supersedes a default** — it's automatic and reverts when your module is disabled. `disableDetector` is for *turning detection off* with nothing taking its place. They're different axes: `replaces` decides *which* detector wins; disabling decides *whether* one runs.

---

## Built-in detectors

The shipped detectors are entries in the `DETECTORS` array in [lib/nph-detectors.user.js](../lib/nph-detectors.user.js#L99), registered through `NPH.registerDetector` with ids `detectors.<key>`. To add tracking for a built-in activity, add an entry there — **don't** create a standalone detector `.user.js` file (those are deprecated). Each entry has the shape:

| Field | Type | |
|---|---|---|
| `key` | string\|null | The activity key whose state this detector marks. |
| `path` | string \| string[] \| `(path, search) => bool` | Which page(s) this runs on. |
| `detect` | `() => void` | Runs when `path` matches. |
| `continue` | boolean | If `true`, later matching detectors still run. |

Inside the built-in file, `detect()` runs with the shared helpers in scope (`markDone`, `markCooldown`, `detectTimeWindow`, `hasText`, `hasImg`, …) plus `document`, `window`, `path`, and `search`. From an external module, call `NPH.activities.mark*` and read `window.location` yourself.

```js
// Simple daily — being on the page is proof it's done:
{ key: 'bank-interest', path: '/bank.phtml',
  detect: () => markDone('bank-interest') },

// Cooldown, gated on a DOM marker:
{ key: 'healing-springs', path: '/faerieland/springs.phtml',
  detect() {
    const leave = document.querySelector('button.btn-single__2020');
    if (leave && leave.textContent.includes('Leave the Healing Springs')) {
      markCooldown('healing-springs', 30 * 60 * 1000);
    }
  } },

// Time-windowed (NST hours):
{ key: 'snowager', path: '/winter/snowager.phtml',
  detect: () => detectTimeWindow('snowager', [
    { start: [6, 0], end: [7, 0] }, { start: [14, 0], end: [15, 0] }, { start: [22, 0], end: [23, 0] },
  ]) },
```

A dev-time check warns if a detector key has no matching content item, so keys can't silently drift ([nph-detectors.user.js:536](../lib/nph-detectors.user.js#L536)).

---

## Marking state

These live on `NPH.activities` and are **transition-gated** — they only surface a toast when the status genuinely changes, so re-running a detector on the same status is silent.

| Function | | |
|---|---|---|
| `markDone(key)` | [:283](../lib/nph-activities.user.js#L283) | Mark complete (`count: 1, maxCount: 1`). |
| `markCompleted(key, defaults?)` | [:292](../lib/nph-activities.user.js#L292) | Increment `count` up to `maxCount`; returns the entry. |
| `markCooldown(key, ms, defaults?)` | [:330](../lib/nph-activities.user.js#L330) | Cooldown ending `ms` from now; schedules a "now available" reminder. |
| `markCooldownUntil(key, ts, defaults?)` | [:312](../lib/nph-activities.user.js#L312) | Cooldown until an absolute timestamp. |
| `markCooldownIfNotActive(key, ms)` | [:334](../lib/nph-activities.user.js#L334) | No-op if a cooldown is already running. |
| `incrementDaily(key, maxCount)` | [:348](../lib/nph-activities.user.js#L348) | Bump a daily counter (resets at NST midnight); toast only on the final increment. |
| `markDailyComplete(key, maxCount)` | [:367](../lib/nph-activities.user.js#L367) | Jump straight to `maxCount` (site reports the cap was hit). |

```js
// From a feature module that owns its own activity:
NPH.activities.markDone('my-helper:daily');
NPH.activities.markCooldown('my-helper:timed', 6 * 60 * 60 * 1000); // 6h
```

---

## Reading status

```js
const entry  = NPH.getEntry('bank-interest');     // core localStorage read; null if never tracked
const status = NPH.activities.getStatus(entry);    // 'available' | 'cooldown' | 'done'

if (status === 'cooldown') {
  const remaining = NPH.activities.formatCooldown(entry); // e.g. '2h30m'
}
```

`getStatus(entry)` ([nph-activities.user.js:275](../lib/nph-activities.user.js#L275)) returns `'available'` when there's no entry, when the daily reset has passed (`needsReset`), or when a cooldown has expired; `'cooldown'` while `cooldownUntil` is in the future; `'done'` once `count >= maxCount`.

**Entry shape:**

```js
{
  count: number,            // completions so far
  maxCount: number,         // daily cap (1 for most dailies)
  lastCompleted: number,    // ms timestamp of last mark
  cooldownUntil: number,    // ms timestamp the cooldown ends (null = none)
  dayNST: 'YYYY-MM-DD',     // set by incrementDaily for the NST-midnight reset
}
```

Helpers: `needsReset(entry)`, `formatCooldown(entry)`, `formatRemaining(ms)`, `getTimeWindowInfo(timeWindows)`.

To display tracked status for a content item, resolve its key with `NPH.activities.trackKeyOf(item)` first (an item may point its tracking at a different key via `trackKey`) — see [nph-activities-reference.md](nph-activities-reference.md).
