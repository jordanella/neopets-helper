> Part of the framework bundle — available whenever NPH is loaded.

`NPH.hotkeys` is a centralised keyboard-shortcut registry and dispatcher. Modules **declare** hotkeys with a default binding and a handler; the framework parses bindings, gates them by module-enabled state, dispatches on keydown, and lets the user rebind everything from **Settings → Hotkeys**. Modules never attach their own `keydown` listeners.

Lives in [lib/nph-hotkeys.user.js](../lib/nph-hotkeys.user.js).

---

## Registering a hotkey

### `NPH.hotkeys.register(def)`

Lives at [nph-hotkeys.user.js:215](../lib/nph-hotkeys.user.js#L215). Re-registering an id replaces the previous one (logs a warning).

| Field | Type | Default | |
|---|---|---|---|
| `id` | string | — | **Required.** Unique id; convention `'<module-id>.<action>'`. |
| `module` | string | — | **Required.** Module id (or `'core'`). The hotkey only fires while this module is enabled. |
| `handler` | `(e: KeyboardEvent) => void` | — | **Required.** Called with the original event when the chord fires. |
| `defaultBinding` | string\|null | `null` | Chord string (e.g. `'alt+b'`); `null` ships unbound. |
| `label` | string | `id` | Shown in the Hotkeys settings tab. |
| `description` | string | `''` | One-line hint under the label. |
| `section` | string | `module` | Grouping heading in settings; share a string across registrations to group them. |
| `allowInInputs` | boolean | `false` | Fire even while focus is in an input/textarea/select/contentEditable. |

```js
NPH.hotkeys.register({
  id: 'sdb-tracker.openBrowser',
  module: 'sdb-tracker',
  label: 'Open SDB browser',
  description: 'Opens the floating Safety Deposit Box browse window',
  defaultBinding: 'alt+b',
  handler: openPanel,
});
```

`register` warns and bails if `id`, `module`, or a callable `handler` is missing.

---

## Binding strings

A chord is modifiers + a key joined by `+`, e.g. `alt+b`, `ctrl+shift+k`, `meta+e`.

- **Modifiers** (case-insensitive, any order): `ctrl`/`control`, `alt`/`option`/`opt`, `shift`, `meta`/`cmd`/`command`/`win`/`super`.
- **Key** is the last token: a single character (`k`), a function key (`f1`), or an `e.key`/`e.code`-derived name (`enter`, `escape`, `arrowup`, `digit5`, `numpad0`).
- **Input is case-insensitive** (`Alt+B` == `alt+b`); stored **canonical** form is lowercase with modifiers ordered `ctrl → alt → shift → meta`.

**Ctrl ≈ Cmd:** a binding written as `ctrl+k` also fires on Mac Cmd+K — the dispatcher tries both a strict (`meta+…`) and loose (`ctrl+…`) match. A strictly `meta+…` binding fires only on Cmd.

---

## When a hotkey fires

On each keydown the dispatcher builds the active binding index and fires the first match whose conditions pass ([nph-hotkeys.user.js:170](../lib/nph-hotkeys.user.js#L170)):

1. The owning `module` is enabled (`'core'` always is).
2. Focus is **not** in an editable target — `<input>`, `<textarea>`, `<select>`, or `contentEditable` — unless the hotkey set `allowInInputs: true`.

At most one handler fires per event, and `preventDefault()` is called on a match.

```js
// The command palette needs to be reachable while typing, so it opts in:
NPH.hotkeys.register({
  id: 'search.open',
  module: 'core',
  label: 'Open command palette',
  defaultBinding: 'ctrl+k',
  allowInInputs: true,
  handler: () => toggleSearch(),
});
```

---

## Rebinding & conflicts

Users rebind from **Settings → Hotkeys**: click a binding field to capture a keypress (Backspace clears/disables, Escape cancels), or use Reset to revert to the default. The settings UI also flags conflicts — two enabled hotkeys on the same chord — in red.

These methods back that UI, but are available to any code:

| Function | Returns | |
|---|---|---|
| `getBinding(id)` | `string \| null` | The effective chord (user override or default). |
| `setBinding(id, chord)` | `boolean` | Set a user override; `false` if the chord won't parse. |
| `clearBinding(id)` | — | Revert to `defaultBinding`. |
| `disable(id)` | — | Explicitly unbind (distinct from clearing). |
| `unregister(id)` | — | Remove the registration entirely. |
| `list()` | `Entry[]` | All registrations, sorted by label within section. |
| `getConflicts()` | `{ [id]: id[] }` | Ids that share a chord with another active hotkey. |
| `canonicaliseChord(chord)` | `string \| null` | Normalise a chord string. |
| `chordFromEvent(e)` | `string \| null` | Derive a chord from a `KeyboardEvent` (the capture recorder). |
