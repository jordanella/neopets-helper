#!/usr/bin/env python3
"""Bundle the NPH framework scripts in lib/ into a single userscript.

Reference tooling — end users do NOT need this; it only rebuilds the shipped
bundle from source. Run from this folder: `python bundle-framework.py` (it
resolves all paths from its own location, so `python main/build/bundle-framework.py`
from the repo root works too). Outputs go up one level into main/.

Reads (in fixed order):
  lib/nph-iframe-bootstrap.user.js       (page-bootstrap; runs before NPH exists)
  lib/nph-core.user.js
  lib/nph-events.user.js                 (registers 'events' IDB store, exposes NPH.logEvent)
  lib/nph-scheduler.user.js              (core NPH.scheduler timing primitive; before consumers register handlers)
  lib/nph-hotkeys.user.js                (NPH.hotkeys registry + dispatcher + settings tab)
  lib/ui/components/palette.user.js      (atoms + design tokens)
  lib/ui/components/core.user.js         (theme base, modal scaffold, NPH.ui factories)
  lib/ui/components/window.user.js       (NPH.ui.window — floating + helper window factory)
  lib/ui/components/menu.user.js         (NPH.ui.menu — context / dropdown / dropup unified)
  lib/ui/components/collapse.user.js     (NPH.ui.collapse / collapseHTML / bindCollapses)
  lib/ui/components/stepper.user.js      (NPH.ui.stepperHTML / bindSteppers)
  lib/ui/panels/settings.user.js         (TB.renderSettings + Modules/Data/Appearance tabs)
  lib/ui/panels/config.user.js           (TB.openModuleConfig — per-module config panel)
  lib/ui/panels/events.user.js           (TB.renderEventsBrowser — events log UI)
  lib/ui/panels/notifications.user.js    (Notification Panel + Live Toast Stack UI)
  lib/ui/panels/theme-bar.user.js        (default bottom-bar theme — registers renderer)
  lib/nph-lookups.user.js
  lib/nph-notifications.user.js
  lib/nph-content.user.js                (assigns NPH.content.* — pure data)
  lib/nph-activities.user.js             (registry + state + logic; exposes NPH.activities.*)
  lib/nph-activities-panel.user.js       (panel/render UI; consumes NPH.activities.*)
  lib/nph-bookmarks.user.js              (NPH.bookmarks facade + item-provider over the unified model)
  lib/nph-detectors.user.js
  lib/nph-random-event-logger.user.js    (logs random events / avatar grants to the events store; DOM-ready gated)
  lib/nph-game-scores.user.js
  lib/nph-search.user.js

SOURCES entries are paths relative to lib/. Subfolders are walked freely;
the build doesn't care about directory structure, only the listed order.

Strips each file's `// ==UserScript== ... // ==/UserScript==` block, prepends
a single unified header, and writes the result to:
  ../nph-neopets-helper.user.js   (i.e. main/nph-neopets-helper.user.js)

Each source file is wrapped in its own IIFE, so concatenation preserves
isolation between layers. nph-iframe-bootstrap runs first inside iframes
to strip page chrome before any other script touches the DOM; core then
synchronously assigns window.NPH, and every subsequent IIFE just reads it.

The detectors layer is a special case: it runs at @run-at document-idle in
its source form, but the framework runs at document-start. Build wraps the
detectors IIFE in a DOMContentLoaded gate so its DOM queries see a parsed
document.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

# This script lives in main/build/; the artifacts it builds live in main/.
ROOT = Path(__file__).resolve().parent
MAIN = ROOT.parent
LIB = MAIN / "lib"
OUT = MAIN / "nph-neopets-helper.user.js"

SOURCES = [
    "nph-iframe-bootstrap.user.js",        # MUST be first — runs before NPH exists
    "nph-core.user.js",
    "nph-events.user.js",                  # right after core — registers 'events' store + NPH.logEvent
    "nph-scheduler.user.js",               # core NPH.scheduler timing primitive — after core, BEFORE consumers (activities/notifications) so they can registerHandler / schedule on load
    "nph-hotkeys.user.js",                 # framework hotkey registry — must precede any module that calls NPH.hotkeys.register
    "ui/components/palette.user.js",       # atoms + design tokens
    "ui/components/core.user.js",          # theme base, modal scaffold, NPH.ui factories, sortable
    "ui/components/window.user.js",        # NPH.ui.window factory
    "ui/components/menu.user.js",          # NPH.ui.menu (context / dropdown / dropup)
    "ui/components/collapse.user.js",      # NPH.ui.collapse / collapseHTML / bindCollapses
    "ui/components/module-card.user.js",   # NPH.ui.moduleCard — shared card for Modules + Repository tabs
    "ui/components/stepper.user.js",       # NPH.ui.stepperHTML / bindSteppers
    "ui/components/tour.user.js",          # NPH.ui.tour spotlight engine + first-run onboarding
    "ui/panels/settings.user.js",          # TB.renderSettings + Modules/Data/Appearance tabs
    "ui/panels/config.user.js",            # TB.openModuleConfig per-module config panel
    "ui/panels/events.user.js",            # TB.renderEventsBrowser
    "ui/panels/notifications.user.js",     # Notification Panel + Live Toast Stack UI
    "ui/panels/theme-bar.user.js",         # default bottom-bar theme — registers renderer LAST
    "nph-lookups.user.js",
    "nph-notifications.user.js",
    "nph-content.user.js",                 # MUST precede nph-activities — assigns NPH.content.*
    "nph-activities.user.js",              # exposes NPH.activities.* (registry + state + logic)
    "nph-activities-panel.user.js",        # MUST follow nph-activities — consumes NPH.activities.*
    "nph-bookmarks.user.js",               # MUST follow nph-activities — registers a bookmark item-provider; needs core+ui+activities
    "nph-detectors.user.js",
    "nph-random-event-logger.user.js",     # MUST follow nph-events (NPH.logEvent) + nph-notifications (NPH.notify); queries DOM → DOM-ready gated
    "nph-game-scores.user.js",
    "nph-search.user.js",
]

# Files whose IIFE bodies should be wrapped in a DOMContentLoaded gate. Match
# against basename (Path(name).name) so the set stays readable regardless of
# whether the source lives at lib/ root or in a subfolder.
# nph-detectors is NOT gated: it must define NPH.registerDetector at document-start
# so peer module userscripts can register detectors. Its own dispatch self-defers
# to DOM-ready internally (see _scheduleInitialDispatch).
DOM_READY_SOURCES = {"nph-random-event-logger.user.js", "nph-game-scores.user.js", "nph-search.user.js"}

VERSION = "1.1.0"

HEADER = f"""// ==UserScript==
// @name         Neopets Helper
// @namespace    neopets-helper
// @version      {VERSION}
// @changelog    1.0.0 (2026-06-16) — First public release.
// @description  Bundled framework: core, UI toolkit, notifications, activity registry, activity detectors, and game-scores ingest. Required by all NPH modules.
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/*
// @match        https://neopets.com/*
// @grant        none
// @run-at       document-start
// ==/UserScript==
"""

HEADER_BLOCK = re.compile(
    r"^//\s*==UserScript==.*?^//\s*==/UserScript==\s*\n",
    re.DOTALL | re.MULTILINE,
)


def strip_header(source: str, filename: str) -> str:
    match = HEADER_BLOCK.search(source)
    if not match:
        raise SystemExit(f"{filename}: no // ==UserScript== ... ==/UserScript== block found")
    return source[match.end():].lstrip("\n")


def gate_on_dom_ready(body: str) -> str:
    """Wrap a layer body so its IIFEs only run once the DOM is parsed.

    The framework runs at document-start; layers that query the DOM (detectors)
    need to defer until DOMContentLoaded.
    """
    indented = "\n".join("    " + line if line else "" for line in body.splitlines())
    return (
        "// gate: framework runs at document-start, this layer needs DOM ready\n"
        "(function () {\n"
        "  function __nphRun() {\n"
        f"{indented}\n"
        "  }\n"
        "  if (document.readyState === 'loading') {\n"
        "    document.addEventListener('DOMContentLoaded', __nphRun);\n"
        "  } else {\n"
        "    __nphRun();\n"
        "  }\n"
        "})();\n"
    )


def build() -> None:
    parts: list[str] = [HEADER]
    for name in SOURCES:
        path = LIB / name
        if not path.exists():
            raise SystemExit(f"missing source: {path}")
        body = strip_header(path.read_text(encoding="utf-8"), name).rstrip() + "\n"
        # Single source of truth for the framework version: inject VERSION into
        # the runtime `NPH.version` assignment so the bundle header and the
        # constant code reads can never drift apart (they did once — left at an
        # old value while the header moved, breaking update checks).
        if Path(name).name == "nph-core.user.js":
            body, n = re.subn(
                r"NPH\.version\s*=\s*'[^']*';",
                f"NPH.version = '{VERSION}';",
                body,
                count=1,
            )
            if n != 1:
                raise SystemExit("nph-core.user.js: NPH.version assignment not found for injection")
        if Path(name).name in DOM_READY_SOURCES:
            body = gate_on_dom_ready(body)
        # Banner uses the relative path so reviewers can trace each bundle
        # section back to its source file (root or subfolder).
        banner = (
            f"\n// ─── {name} "
            + "─" * max(0, 70 - len(name))
            + "\n\n"
        )
        parts.append(banner)
        parts.append(body)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("".join(parts), encoding="utf-8", newline="\n")

    size = OUT.stat().st_size
    print(f"wrote {OUT.relative_to(MAIN)} ({size:,} bytes, {len(SOURCES)} sources)")


if __name__ == "__main__":
    try:
        build()
    except SystemExit as e:
        print(f"build failed: {e}", file=sys.stderr)
        raise
