> Part of the framework bundle. `NPH.notify` / `NPH.onNotify` and the notification-management methods on `NPH.core` are installed by [lib/nph-notifications.user.js](../lib/nph-notifications.user.js); `NPH.logEvent` by [lib/nph-events.user.js](../lib/nph-events.user.js). If the notifications module isn't loaded, the `notify` functions won't exist — null-check before calling from a module that can run without it.

Two related but distinct systems:

- **Notifications** (`NPH.notify`) — transient, user-facing. Shows a toast and/or logs an entry that syncs across tabs and appears in the Notifications panel.
- **Events** (`NPH.logEvent`) — a durable IndexedDB log for things the user may want to review later (catches, prizes, errors, random events). Surfaced in the Events browser with filtering.

**Rule of thumb:** if the user can already see what happened on the page, it's an ephemeral notification. If it's a result they'd want to review after navigating away, `logEvent` it (and optionally also notify).

---

## `NPH.notify(message, opts?)`

Show a notification. Returns `null` for a plain notification, or a **live handle** when `opts.state` is set (see below). Lives at [nph-notifications.user.js:184](../lib/nph-notifications.user.js#L184).

Three display modes:

| Mode | Toast? | Logged? | Use case |
|---|---|---|---|
| Default | Yes (6s auto-dismiss) | Yes | Results worth reviewing later |
| `silent: true` | No | Yes | Background logging |
| `ephemeral: true` | Yes (until dismissed) | No | Status changes & reminders |

### Options

| Field | Type | Default | |
|---|---|---|---|
| `type` | string | `'info'` | `'info'` \| `'success'` \| `'warning'` \| `'error'`. |
| `source` | string | `null` | Stable slug — the key for filtering + per-source mute, and the value shown (humanized) in the events browser and mute list. See [Source labels](#source-labels). |
| `title` | string | `null` | Title line above the message. |
| `url` | string | `null` | Click navigates here. |
| `icon` | string | `null` | Emoji or image URL prefix. |
| `image` | string | `null` | Thumbnail (item art, RE icon). |
| `detail` | string | `null` | Expandable detail (shown in the Events/Notifications browser, not the toast). |
| `group` | string | `null` | Label used to summarise a burst of notifications. |
| `actions` | array | `null` | `[{ label, url }]` action links (shown in the browser). |
| `sticky` | boolean | `false` | Stay in the log until manually dismissed; suppresses auto-linger. |
| `silent` | boolean | `false` | Suppress the toast (still logs unless ephemeral). |
| `ephemeral` | boolean | `false` | Toast only; don't log to history. |
| `duration` | number | `6000` (logged) / `0` (ephemeral) | Toast auto-dismiss ms; `0` = until clicked. |
| `dedupe` | string | `null` | Skip if the same key fired within a 10s window (per-tab). |

```js
NPH.notify('Quest item found: Blue Draik Egg', {
  type: 'success',
  source: 'quest-helper',
  url: '/quests.phtml',
  icon: '🔍',
  detail: 'Cheapest: 1,200 NP',
  sticky: true,
  actions: [
    { label: 'Shop Wizard', url: '/market.phtml?type=0&criteria=exact&search_string=Blue+Draik+Egg' },
  ],
});

// Ephemeral status reminder — toast, no log entry:
NPH.notify('Grave Danger is now available', { ephemeral: true, source: 'my-helper' });
```

### Source labels

`source` is a **stable slug** — it's the key used for per-source muting and for the
events-browser source filter, so don't rename it casually. But it's also what those
surfaces *display*, humanized via:

```js
NPH.notifySourceLabel('random-event')   // → 'Random events'
NPH.notifySourceLabel('quest-helper')   // → 'Quest Helper'  (module name)
```

Resolution order:

1. **Built-in framework sources** (`tracked`, `tracker`, `reminder`, `bookmarks`,
   `sdb`, `repo`, `nph-core`) → curated labels.
2. **`source` === an installed module id** → that module's manifest `name`.
3. **A module's declared `notifySources`** map → its label for that slug.
4. **Title-Case** of the slug (`my-events` → `My Events`).

The easiest way to get a proper name is to emit with your **module id** as the source
(step 2 — free). If you need a custom slug, declare it in your manifest so the events
browser and mute list read nicely instead of Title-Casing it:

```js
NPH.registerModule({
  id: 'random-event-logger',
  // ...
  // Map each custom source slug this module emits to a friendly label:
  notifySources: { 'random-event': 'Random events' },
});

NPH.notify(message, { source: 'random-event', /* … */ });  // shows as “Random events”
```

`notifySources` is resolved from the persisted manifest, so labels work on any page —
even ones where the emitting module didn't run.

### Live entries & handles

Pass `opts.state` (`'queued'` \| `'running'` \| `'success'` \| `'error'`) to create a **live** entry for long-running work. `NPH.notify` then returns a handle ([nph-notifications.user.js:246](../lib/nph-notifications.user.js#L246)):

| Method | |
|---|---|
| `handle.update(partial)` | Patch fields in place (e.g. `{ progress: 60, message: '…' }`). Entering a terminal state auto-lingers then dismisses unless `sticky`. |
| `handle.cancel(reason?)` | Trigger cancellation; runs the `onCancel` handler if set, else dismisses. |
| `handle.dismiss()` | Remove immediately. |
| `handle.onCancel(fn)` | Register a cancel handler `fn({ reason, source, state })`. Pair with `cancellable: true`. |

```js
const h = NPH.notify('Caching prices…', { state: 'running', progress: 0, source: 'prices' });
h.update({ progress: 50 });
h.update({ state: 'success', message: 'Cached 42 items', progress: 100 });
```

### Listening & managing

```js
NPH.onNotify((entry, meta) => {
  // meta.kind: 'create' | 'update' | 'dismiss'
});

NPH.core.getUnseenCount();                    // unread count (for a badge)
NPH.core.markNotificationsSeen();             // mark all read
NPH.core.dismissNotification(id);             // dismiss one
NPH.core.clearNotifications();                // clear all
NPH.core.clearNotifications({ keepSticky: true });
```

A `nph:notifications-changed` event fires on `window` whenever the log changes (including cross-tab writes) — listen to refresh a badge or panel.

---

## `NPH.logEvent(entry)`

Append to the durable events store (IndexedDB `events`). Returns a Promise of the new record id, or `null` if deduplicated. Lives at [nph-events.user.js:49](../lib/nph-events.user.js#L49).

### Event record

| Field | Type | Default | |
|---|---|---|---|
| `source` | string | `null` | Module id. |
| `type` | string | `null` | Module-defined event type (`'catch'`, `'miss'`, `'error'`, …). |
| `message` | string | — | Human-readable description. |
| `timestamp` | string | `new Date().toISOString()` | ISO 8601. |
| `url` | string | `window.location.href` | Page the event happened on. |
| `image` | string | `null` | Thumbnail. |
| `icon` | string | `null` | Emoji or icon. |
| `detail` | string | `null` | Expandable detail in the browser. |
| `data` | object | `null` | Arbitrary structured payload. |

Events are **globally deduplicated**: if the most recent event has the same `source` + `message` + `url`, the duplicate is skipped. The store is indexed on `timestamp`, `source`, `type`, and `url` for filtering.

```js
NPH.logEvent({
  source: 'fishing',
  type: 'catch',
  message: 'Caught: Titanic Giant Squid',
  image: '//images.neopets.com/items/giant_squid.gif',
  detail: 'Fishing skill: 42',
  data: { item: 'Titanic Giant Squid', skill: 42 },
});
```

### What to log vs. notify

| Log (durable) | Ephemeral notify |
|---|---|
| Chance-encounter results ("Caught: …") | Status changes ("… is now available") |
| Prizes won, items found | Operational feedback ("Copied to clipboard") |
| Errors and failures | Data-update confirmations ("SDB updated: +5") |
| Random events | UI state changes |

A common pattern is to do both — log the durable record, then notify so the user sees it immediately:

```js
NPH.logEvent({ source: 'fishing', type: 'catch', message: 'Caught: ' + name, image });
NPH.notify('Caught: ' + name, { type: 'success', source: 'fishing', image });
```
