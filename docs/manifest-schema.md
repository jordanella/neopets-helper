# NPH Manifest Reference

Two related manifest shapes power the module system:

1. **Per-module manifest** — written to `localStorage` under `nph:module:<id>` by `NPH.registerModule`. Internal record of what's installed locally.
2. **Repository manifest** — `manifest.json` at the publish root (`main/`). Read by the optional repo module to surface available updates and new modules.

---

## Per-module manifest (localStorage)

Source of truth: [lib/nph-core.user.js](../lib/nph-core.user.js) :: `NPH.registerModule`.

```jsonc
{
  "id": "nph-example",            // unique module id
  "name": "Example Module",       // shown in modules panel
  "description": "Short blurb.",  // shown on the module card
  "version": "1.2.0",             // semver
  "author": "name",
  "category": "helper",           // legacy single-tag
  "tags": ["helper", "items"],    // additive categorization
  "config": [],                   // per-module settings schema
  "defaultEnabled": true,         // initial enabled state for new installs
  "keys": ["nph:example:state"],  // declared localStorage keys
  "requires": {
    "lib": ">=1.0.0",
    "modules": [
      "nph-other",
      { "id": "nph-sdb", "version": ">=1.0.0" }
    ]
  },
  "data": null,                   // opaque module-supplied metadata
  "stores": null,                 // optional IndexedDB stores
  "dateAdded": 1750000000000,     // unix ms, first registration (preserved)
  "lastSeen":  1750100000000      // unix ms, most recent registration
}
```

### `requires` constraint syntax

Handled by `NPH.semverSatisfies`:

- `">=x.y.z"` — at least version x.y.z
- `"^x.y.z"`  — compatible with x.y.z (same major)
- `">x.y.z"`  — strictly greater than x.y.z
- `"x.y.z"`   — exact match

---

## Repository manifest (`manifest.json`)

Generated at the publish root by `build/build-manifest.py` (see below). Read by the optional repo module (`nph-repo.user.js`) to surface "update available" badges in the modules panel and to list new modules the user could install. The repo module is the only NPH module with external network permission.

```jsonc
{
  "schemaVersion": 1,
  "framework": {
    "version": "1.0.0",
    "downloadUrl": "https://raw.githubusercontent.com/<user>/<repo>/main/nph-neopets-helper.user.js",
    "versions": [
      {
        "version": "1.0.0",
        "date": "2026-06-05",
        "changes": ["Module dateAdded capture.", "Manifest schema docs."]
      }
    ]
  },
  "modules": [
    {
      "id": "nph-example",
      "name": "Example Module",
      "description": "Short blurb shown on the install card.",
      "tags": ["helper", "items"],
      "downloadUrl": "https://raw.githubusercontent.com/<user>/<repo>/main/modules/nph-example.user.js",
      "latestVersion": "1.2.0",
      "versions": [
        {
          "version": "1.2.0",
          "date": "2026-06-01",
          "changes": [
            "Add filtering by tag.",
            "Fix race on init."
          ],
          "requires": {
            "lib": ">=1.0.0",
            "modules": [{ "id": "nph-sdb", "version": ">=1.0.0" }]
          }
        },
        {
          "version": "1.1.0",
          "date": "2026-05-20",
          "changes": ["Initial public release."],
          "requires": { "lib": ">=1.0.0" }
        }
      ]
    }
  ]
}
```

### Field notes

- `schemaVersion` — bump when the manifest shape changes incompatibly.
- `framework.downloadUrl` — points at the bundled `nph-neopets-helper.user.js` at the publish root.
- `modules[].downloadUrl` — raw `.user.js` URL; Tampermonkey intercepts and prompts to install.
- `modules[].versions[]` — ordered newest → oldest. The compare modal walks this list between the installed and latest versions to assemble the changelog.
- `modules[].versions[].requires` — version-scoped, so dependency requirements can change between releases without rewriting history.

---

## Source convention (`@changelog` in userscript headers)

The repo `manifest.json` is **generated** by `build/build-manifest.py` (run from `main/build/`: `python build-manifest.py`) from per-module userscript headers. Each module declares its own changelog inline so the change is authored next to the code it describes:

```js
// ==UserScript==
// @name         Example Module
// @namespace    neopets-helper
// @version      1.2.0
// @description  Short blurb shown on the install card.
// @author       jordanella
// @changelog    1.2.0 (2026-06-05) — Added filtering by tag. Fixed init race.
// @changelog    1.1.0 (2026-05-20) — Initial public release.
// @requires-lib >=1.0.0
// @requires-mod nph-sdb >=1.0.0
// @match        https://www.neopets.com/*
// @grant        none
// ==/UserScript==
```

Rules:

- `@version` is the current released version — must equal the newest `@changelog` line's version.
- `@changelog` lines are ordered newest → oldest. Format: `VERSION (YYYY-MM-DD) — sentence. sentence.` (em-dash or hyphen both accepted; sentences split on `. `).
- `@requires-lib` is a semver constraint on `NPH.version` (the framework).
- `@requires-mod <id> <constraint>` is repeatable; one line per module dependency. Use just `@requires-mod <id>` for an id-only dependency (no version pin).
- The harvester applies `@requires-*` to the **latest** version entry only. Older versions in the changelog don't carry their own requires.

Semver bump discipline (informal but consistent):

- **patch** — bugfix only, no behavior change.
- **minor** — new feature, new setting, or backward-compatible UI change.
- **major** — breaks a stored data shape, removes a setting, or otherwise breaks user state.

---

## Wiring

| Surface              | Reads                                       | Writes                                  |
|----------------------|---------------------------------------------|-----------------------------------------|
| `NPH.registerModule` | —                                           | `nph:module:<id>` (per-module manifest) |
| Modules panel UI     | `nph:module:<id>` entries via `knownModules`| —                                       |
| Repo module          | `manifest.json` (HTTP)                      | `nph:repo:cache` (optional cache)       |
| Compare modal        | both                                        | —                                       |

Constraint mismatches surfaced in the compare modal use `NPH.semverSatisfies` on the installed framework/module version vs. the new release's `requires.*` constraints.
