#!/usr/bin/env python3
"""Generate manifest.json from per-module userscript headers.

Reference tooling — end users do NOT need this; it regenerates the module
catalog the in-app Repository tab reads. Run from this folder:
`python build-manifest.py` (paths resolve from the script's own location, so
`python main/build/build-manifest.py` from the repo root works too).

Reads every `modules/nph-*.user.js` plus the top-level `nph-*.user.js`
(including the framework bundle `nph-neopets-helper.user.js`) in main/, parses
each script's UserScript metadata block, and emits a single `manifest.json`
(in main/) describing the latest version, changelog, and dependency
requirements of each. The shape is documented in `../docs/manifest-schema.md`.

Source convention (per module):
  // @version       1.2.0
  // @description   Short blurb.
  // @changelog     1.2.0 (2026-06-05) — Added X. Fixed Y.
  // @changelog     1.1.0 (2026-05-20) — Initial.
  // @requires-lib  >=2.3.0
  // @requires-mod  nph-scheduler >=1.0.0

The module id and tags are sniffed from the `NPH.registerModule({ id, tags })`
call inside the file (best-effort regex). If id parsing fails, the script
warns and skips that module.
"""

from __future__ import annotations

import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

# This script lives in main/build/; the scripts it scans (and the manifest it
# writes) live in main/, which is also the published repo root (branch `main`).
ROOT = Path(__file__).resolve().parent
MAIN = ROOT.parent
MODULES_DIR = MAIN / "modules"
FRAMEWORK_PATH = MAIN / "nph-neopets-helper.user.js"
OUT = MAIN / "manifest.json"

SCHEMA_VERSION = 1
REPO_BASE = "https://raw.githubusercontent.com/jordanella/neopets-helper/main"

HEADER_RE = re.compile(
    r"^//\s*==UserScript==\s*\n(.*?)^//\s*==/UserScript==\s*\n",
    re.DOTALL | re.MULTILINE,
)
DIRECTIVE_RE = re.compile(r"^//\s*@(\S+)\s*(.*?)\s*$")
CHANGELOG_RE = re.compile(r"^(\S+)\s*\(([^)]+)\)\s*[—-]\s*(.+)$")
ID_RE = re.compile(
    r"NPH\.registerModule\s*\(\s*\{[^}]*?\bid\s*:\s*['\"]([^'\"]+)['\"]",
    re.DOTALL,
)
TAGS_RE = re.compile(
    r"NPH\.registerModule\s*\(\s*\{[^}]*?\btags\s*:\s*\[([^\]]*)\]",
    re.DOTALL,
)


def parse_header(text: str) -> tuple[dict, list[tuple[str, str]]]:
    """Return (single-value-fields, ordered-list-of-(key, value) pairs)."""
    m = HEADER_RE.search(text)
    if not m:
        return {}, []
    body = m.group(1)
    fields: dict[str, str] = {}
    pairs: list[tuple[str, str]] = []
    repeatable = {"match", "exclude", "require", "grant", "connect",
                  "changelog", "requires-mod"}
    for line in body.splitlines():
        dm = DIRECTIVE_RE.match(line)
        if not dm:
            continue
        key, value = dm.group(1), dm.group(2)
        pairs.append((key, value))
        if key not in repeatable:
            fields[key] = value
    return fields, pairs


def parse_changelogs(pairs: list[tuple[str, str]]) -> list[dict]:
    out: list[dict] = []
    for key, value in pairs:
        if key != "changelog":
            continue
        cm = CHANGELOG_RE.match(value)
        if not cm:
            print(f"  warn: unparseable @changelog line: {value!r}", file=sys.stderr)
            continue
        version, date, notes = cm.group(1), cm.group(2), cm.group(3)
        # Split on `. ` to make change list; strip trailing period
        notes = notes.rstrip(".")
        changes = [s.strip() for s in re.split(r"\.\s+", notes) if s.strip()]
        out.append({"version": version, "date": date, "changes": changes})
    return out


def parse_requires(pairs: list[tuple[str, str]], fields: dict) -> dict | None:
    out: dict = {}
    lib = fields.get("requires-lib")
    mods: list = []
    for key, value in pairs:
        if key != "requires-mod":
            continue
        parts = value.split(None, 1)
        if not parts:
            continue
        if len(parts) == 1:
            mods.append(parts[0])
        else:
            mods.append({"id": parts[0], "version": parts[1]})
    if lib:
        out["lib"] = lib
    if mods:
        out["modules"] = mods
    return out or None


def parse_tags(text: str) -> list[str]:
    m = TAGS_RE.search(text)
    if not m:
        return []
    return [
        t.strip().strip("'\"")
        for t in m.group(1).split(",")
        if t.strip().strip("'\"")
    ]


def build_module_entry(path: Path) -> dict | None:
    text = path.read_text(encoding="utf-8")
    fields, pairs = parse_header(text)
    id_match = ID_RE.search(text)
    if not id_match:
        print(f"  skip: {path.name} — no NPH.registerModule({{ id: ... }}) found",
              file=sys.stderr)
        return None
    mid = id_match.group(1)

    versions = parse_changelogs(pairs)
    requires = parse_requires(pairs, fields)
    if requires and versions:
        versions[0]["requires"] = requires

    header_version = fields.get("version", "0.0.0")
    if versions and versions[0]["version"] != header_version:
        print(
            f"  warn: {path.name}: @version ({header_version}) does not match "
            f"newest @changelog ({versions[0]['version']})",
            file=sys.stderr,
        )

    rel = path.relative_to(MAIN).as_posix()
    return {
        "id": mid,
        "name": fields.get("name", mid),
        "description": fields.get("description", ""),
        "tags": parse_tags(text),
        "downloadUrl": f"{REPO_BASE}/{rel}",
        "latestVersion": header_version,
        "versions": versions,
    }


def build_framework_entry() -> dict | None:
    if not FRAMEWORK_PATH.exists():
        return None
    text = FRAMEWORK_PATH.read_text(encoding="utf-8")
    fields, pairs = parse_header(text)
    return {
        "version": fields.get("version", "0.0.0"),
        "downloadUrl": f"{REPO_BASE}/{FRAMEWORK_PATH.name}",
        "versions": parse_changelogs(pairs),
    }


def build() -> None:
    manifest: dict = {
        "schemaVersion": SCHEMA_VERSION,
        "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "framework": build_framework_entry(),
        "modules": [],
    }
    seen: set[Path] = set()
    # Top-level modules alongside the framework bundle (e.g. nph-repo.user.js).
    for path in sorted(MAIN.glob("nph-*.user.js")):
        if path == FRAMEWORK_PATH:
            continue
        entry = build_module_entry(path)
        if entry:
            manifest["modules"].append(entry)
            seen.add(path)
    # Curated modules inside modules/.
    if MODULES_DIR.exists():
        for path in sorted(MODULES_DIR.glob("nph-*.user.js")):
            if path in seen:
                continue
            entry = build_module_entry(path)
            if entry:
                manifest["modules"].append(entry)
    OUT.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8",
                   newline="\n")
    print(f"wrote {OUT.relative_to(MAIN)} "
          f"({len(manifest['modules'])} modules)")


if __name__ == "__main__":
    try:
        build()
    except SystemExit as e:
        print(f"manifest build failed: {e}", file=sys.stderr)
        raise
