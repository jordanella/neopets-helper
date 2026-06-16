# Neopets Helper (NPH)

A modular userscript suite for [Neopets](https://www.neopets.com). The **framework** is a single
userscript that adds a navigation/Explore bar, daily & activity tracking with automatic detection,
theming, a command palette, and a settings panel. **Modules** are optional userscripts you stack on
top for specific features — item price/rarity badges, Safety Deposit Box tools, game solvers, and
page enhancements. Install the framework, then add only the modules you want.

> Unofficial fan tool. Not affiliated with or endorsed by Neopets. Use at your own discretion.

---

## Privacy & safety

NPH is built to be auditable and to keep your data on your machine:

- **`@grant none`** — the framework bundle has no cross-origin capability. Its only network requests
  are **same-origin** to `neopets.com` (reading pages you're already on); fonts/scripts load from
  Neopets' own `images.neopets.com` CDN. **No third-party servers, no telemetry, no analytics.**
- **All data is local** — `localStorage` (keys prefixed `nph:`) and one IndexedDB store. No cookies
  are read or written; no account credentials are ever accessed.
- **No automation** — NPH never plays the game for you. Every action is triggered by a click; the
  core takes no autonomous account actions.

The full, citation-backed security review is in
[docs/nph-architectural-analysis.md](docs/nph-architectural-analysis.md).

---

## Install

**1. Install a userscript manager** — [Tampermonkey](https://www.tampermonkey.net/) or
[Violentmonkey](https://violentmonkey.github.io/) (Chrome, Firefox, Edge).

**2. Install the framework (required, first):**

- [**Neopets Helper** (framework bundle)](https://raw.githubusercontent.com/jordanella/neopets-helper/main/nph-neopets-helper.user.js)

Nothing else works without it. It ships the core, UI, settings, notifications, activity tracking,
and the default navigation bar.

**3. Add modules.** Two good ones to start with:

- [**Items + Annotations**](https://raw.githubusercontent.com/jordanella/neopets-helper/main/modules/nph-items.user.js) — scans pages for items and caches price/rarity/sale data from [itemdb](https://itemdb.com.br), then draws price, rarity, and SDB-count badges on detected items. Several other modules reuse its cached prices.
- [**Safety Deposit Box**](https://raw.githubusercontent.com/jordanella/neopets-helper/main/modules/nph-sdb.user.js) — tracks your SDB inventory and adds a floating browse panel (Alt+B) with per-row actions (move to inventory/gallery, donate, discard, trade, auction, …).

To browse and install the rest from inside Neopets — with "update available" notifications — add the
**Repository** updater, which puts a Repository tab in Settings → Modules:

- [**Module Repo Updater**](https://raw.githubusercontent.com/jordanella/neopets-helper/main/nph-repo.user.js)

Clicking any `.user.js` link above prompts your userscript manager to install it.

---

## Modules

Modules live in [`modules/`](modules/); the full catalog — versions, changelogs, dependencies — is
[`manifest.json`](manifest.json), which the Repository tab browses in-app. Beyond the two above:

- **Quick Stock Helper** — price / rarity / sale-status / SDB-count badges and compact rows on Quick Stock
- **Quest Log Quick Links** · **Kadoatery Helper** · **Pet Switcher** · **Pet Birthday on Quick Ref**
- Solvers: **Mysterious Negg Cave** · **Daily Puzzle**
- Enhancements: **Stamp Album** · **Gallery Sort** · **Training Status** · **Neoboard Settings** · **Fishing Vortex**

Each module declares its own dependencies; the framework enforces them and shows status in
Settings → Modules. Modules that show prices depend on the **Items + Annotations** module.

---

## Documentation

| Doc | For |
|---|---|
| [docs/developer-guide.md](docs/developer-guide.md) | Build a module: template, registration, APIs, UI components, patterns |
| [docs/nph-architectural-analysis.md](docs/nph-architectural-analysis.md) | Security/compliance review of the framework bundle |
| API references | [activities](docs/nph-activities-reference.md) · [detectors](docs/nph-detectors-reference.md) · [notifications & events](docs/nph-notifications-reference.md) · [hotkeys](docs/nph-hotkeys-reference.md) · [DOM helpers](docs/nph-dom-reference.md) · [CSS / theming](docs/css-reference.md) |
| [docs/manifest-schema.md](docs/manifest-schema.md) | Module/repository manifest shape + `@changelog` convention |

---

## Building from source

The framework bundle is **generated** — never edit `nph-neopets-helper.user.js` by hand. Edit the
sources under [`lib/`](lib/) and rebuild with the reference tooling in [`build/`](build/):

```sh
cd main/build
python bundle-framework.py     # lib/ → ../nph-neopets-helper.user.js
python build-manifest.py       # module headers → ../manifest.json
```

End users never need these scripts — they're included only so the repo is self-contained. See the
developer guide for conventions and the layered architecture.

---

## License

[GNU General Public License v3.0 or later](LICENSE). Neopets Helper is free software: you may
redistribute and/or modify it under the terms of the GPL as published by the Free Software
Foundation, either version 3 or (at your option) any later version. Distributed WITHOUT ANY
WARRANTY — see [LICENSE](LICENSE) for the full text.

## Issues

Report bugs or request modules at
[github.com/jordanella/neopets-helper/issues](https://github.com/jordanella/neopets-helper/issues).
