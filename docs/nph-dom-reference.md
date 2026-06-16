> **Added in:** core 1.0.0

`NPH.dom` is a small toolkit of realm-aware DOM helpers for modules that drive Neopets' Vue/SPA pages or operate inside hidden iframes. Every helper accepts an optional `win` (or `doc`) so the same code works against the current page, a child iframe, or a scheduler-managed offscreen frame.

Lives in [lib/nph-core.user.js](../lib/nph-core.user.js).

---

## Wait helpers

### `NPH.dom.waitFor(selector, opts?)`

Resolve when a selector matches (and optionally passes a predicate). Resolves immediately if already present; otherwise sets up a `MutationObserver`.

| Option | Default | |
|---|---|---|
| `root` | `doc.body` | Element to observe |
| `doc` | `document` | Document to query against |
| `timeout` | `10000` | ms before rejection; `0` = wait forever |
| `predicate` | — | `(el) => bool` — element must also pass this |

```js
// Wait for the avatar input to mount, then init the picker.
NPH.dom.waitFor('#userAv').then(init).catch(() => {});

// Wait for a form that also has at least one populated body row.
const form = await NPH.dom.waitFor('form[name="quickstock"]', {
  timeout: 0,
  predicate: (f) => !!f.querySelector('.np-table-tbody .np-table-row td span'),
});
```

---

### `NPH.dom.waitForMount(doc, opts)`

Wait for a Vue/SPA root to actually mount. Polls because the proof-of-mount markers are JS properties (`window.app`, `root.__vue_app__`) that `MutationObserver` can't see.

| Option | Default | |
|---|---|---|
| `appSelector` | **required** | Root element selector (e.g. `'#sdb-vue-app'`) |
| `globalProp` | `'app'` | `window` property that mount registers; pass `null` to skip |
| `appProp` | `'__vue_app__'` | JS prop attached to the root by mount; pass `null` to skip |
| `readyMarker` | — | Extra selector that must exist post-mount (e.g. a body row class) |
| `timeout` | `15000` | Overall budget in ms |
| `emptyAfterMs` | `0` | If `readyMarker` still missing this long after mount, resolve `{ empty: true }` instead of timing out |

Returns `Promise<{ root, win, ready, empty }>`.

```js
// Wait for the SDB Vue app, with a 4s tolerance for "really empty SDB".
const { root, win, empty } = await NPH.dom.waitForMount(document, {
  appSelector: '#sdb-vue-app',
  readyMarker: '.sdb-item-name',
  timeout: 15000,
  emptyAfterMs: 4000,
});
if (empty) return; // SDB has no items
```

The `emptyAfterMs` branch only fires when the framework markers are present (mount succeeded) but the body content hasn't rendered — letting callers distinguish "page broken" (timeout) from "page mounted with no rows" (`empty: true`).

---

## Re-init guard

### `NPH.dom.guardReinit(opts)`

Re-run `init` whenever a Vue/SPA re-render destroys your injection but leaves the underlying page marker in place. The use case is tab switches: the framework swaps the subtree without a navigation event, so your one-shot init never re-runs.

| Option | |
|---|---|
| `root` | Element to observe |
| `marker` | Selector that proves the host page area exists |
| `injection` | Selector that proves your content is present |
| `init` | Function to call when `marker` exists but `injection` doesn't |
| `doc` | Document for querying (default: `window.document`) |

Returns the `MutationObserver` so callers can disconnect on teardown.

```js
// Re-mount the avatar picker whenever the settings page swaps tabs.
NPH.dom.guardReinit({
  root: document.getElementById('app'),
  marker: '#userAv',
  injection: '#nph-inline-avatars',
  init: embedAvatarPicker,
});
```

---

## Form field helpers

### `NPH.dom.setNativeValue(el, value, win?)`

Drive a `v-model` input/select/textarea through the prototype's native value setter. A direct `el.value = x` can bypass Vue/React reactivity tracking on some builds — this helper goes through the framework-observed path. Realm-aware: pulls the setter from the element's own constructor so it works for elements inside iframes.

Supports `HTMLInputElement`, `HTMLSelectElement`, `HTMLTextAreaElement`. Falls back to `el.value = value` if no matching constructor is found.

```js
NPH.dom.setNativeValue(searchInput, 'kreludite', iframeWin);
NPH.dom.fireEvent(searchInput, 'input', iframeWin);
```

---

### `NPH.dom.fireEvent(el, type, win?)`

Dispatch a bubbling `Event` of the given type. Uses the iframe's own `Event` constructor when available, so `event instanceof iframeWin.Event` checks pass cleanly.

```js
NPH.dom.fireEvent(select, 'change', win);
```

**Common v-model pattern:** set the value, then fire both `input` and `change` — Vue text/number inputs listen to `input`; selects listen to `change`:

```js
NPH.dom.setNativeValue(el, value, win);
NPH.dom.fireEvent(el, 'input', win);
NPH.dom.fireEvent(el, 'change', win);
```

---

## Visibility

### `NPH.dom.isVisibleIn(el, win?)`

Visibility check that handles `position: fixed`. The naive `el.offsetParent !== null` check returns false for fixed-positioned nodes even when they're fully on-screen — modal overlays and teleported popups all hit this. This helper checks computed `display`/`visibility` AND that the bounding box has non-zero area.

```js
const popup = doc.querySelector('#sdb__popup');
if (NPH.dom.isVisibleIn(popup, iframeWin)) {
  // popup is rendered — safe to query its contents
}
```

---

## Realm awareness — why the `win` parameter exists

All helpers that touch an element take an optional `win` argument. When operating inside an iframe (scheduler tasks, the SDB browse panel's hidden driver iframe), passing the iframe's `window` ensures:

- `instanceof` checks match the iframe's own `HTMLInputElement` / `Event` constructors (cross-realm `instanceof` is false even for the same element kind).
- The native value setter pulled off the prototype matches the realm of the element it's being applied to.
- `MutationObserver` is constructed in the right realm so it can observe nodes in the iframe.

If you omit `win`, helpers fall back to the element's `ownerDocument.defaultView`, then to the global `window`. That works for same-realm calls; pass `win` explicitly when working with iframe content.
