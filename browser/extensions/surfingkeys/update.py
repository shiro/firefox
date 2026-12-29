#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.

"""Refresh the vendored Surfingkeys build in extension/.

Usage: update.py CHECKOUT [--rev REV] [--node-modules DIR]

CHECKOUT is an existing git clone of Surfingkeys. It is not modified: the
requested revision is exported to a temporary directory, patches/*.patch are
applied there, and the result is built with npm.
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
EXTENSION = HERE / "extension"
PATCHES = HERE / "patches"
METADATA = HERE / "upstream.json"
UPSTREAM_URL = "https://github.com/brookhong/Surfingkeys"

ADDON_ID = "surfingkeys@builtin"
EXTRA_PERMISSIONS = ["mozillaAddons"]
# This one turns container tabs on for every user as soon as the add-on starts.
DROPPED_PERMISSIONS = ["contextualIdentities"]
EXPERIMENT_APIS = {
    "surfingkeysNative": {
        "schema": "experiment-apis/schema.json",
        "parent": {
            "scopes": ["addon_parent"],
            "script": "experiment-apis/api.js",
            "events": ["startup"],
            "paths": [["surfingkeysNative"]],
        },
    }
}


def run(*args, **kwargs):
    print("+", " ".join(str(a) for a in args), flush=True)
    return subprocess.run([str(a) for a in args], check=True, **kwargs)


def output(*args, **kwargs):
    return subprocess.check_output([str(a) for a in args], text=True, **kwargs).strip()


def export(checkout, commit, dest):
    archive = dest.parent / "surfingkeys.tar"
    run("git", "-C", checkout, "archive", "-o", archive, commit)
    run("tar", "-xf", archive, "-C", dest)


def apply_patches(source):
    # A throwaway repository, so that git apply does not look for a parent one.
    run("git", "init", "-q", source)
    for patch in sorted(PATCHES.glob("*.patch")):
        run("git", "apply", "--whitespace=nowarn", patch, cwd=source)


def build(source, node_modules):
    if node_modules:
        # Copied, not linked: webpack writes resolved module paths to its output.
        shutil.copytree(node_modules, source / "node_modules", symlinks=True)
    else:
        env = dict(os.environ, PUPPETEER_SKIP_DOWNLOAD="1")
        run("npm", "install", "--no-audit", "--no-fund", cwd=source, env=env)
    run("npm", "run", "build:dev", cwd=source, env=dict(os.environ, browser="firefox"))
    return source / "dist" / "development" / "firefox"


def update_manifest(path):
    manifest = json.loads(path.read_text(encoding="utf-8"))
    manifest["browser_specific_settings"] = {"gecko": {"id": ADDON_ID}}
    manifest["experiment_apis"] = EXPERIMENT_APIS
    permissions = [p for p in manifest["permissions"] if p not in DROPPED_PERMISSIONS]
    manifest["permissions"] = permissions + [
        p for p in EXTRA_PERMISSIONS if p not in permissions
    ]
    path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", "utf-8")
    return manifest


def strip_trailing_whitespace(root):
    for path in root.rglob("*"):
        if path.suffix in {".js", ".css", ".html"}:
            lines = path.read_text(encoding="utf-8").split("\n")
            text = "\n".join(line.rstrip(" \t") for line in lines).rstrip("\n")
            path.write_text(text + "\n", "utf-8")


def name_modules(root):
    """Firefox checks that .js files parse as scripts, and .mjs files as modules."""
    sources = [p for p in root.rglob("*") if p.suffix in {".js", ".html"}]
    modules = [
        p
        for p in sources
        if p.suffix == ".js"
        and re.search(r"^export \{", p.read_text(encoding="utf-8"), re.M)
    ]
    for path in sources:
        text = path.read_text(encoding="utf-8")
        for module in modules:
            text = re.sub(
                rf"(['\"/]){re.escape(module.stem)}\.js\b",
                rf"\1{module.stem}.mjs",
                text,
            )
        path.write_text(text, "utf-8")
    for module in modules:
        module.rename(module.with_suffix(".mjs"))


def bundled_versions(source):
    package = json.loads((source / "package.json").read_text(encoding="utf-8"))
    versions = {}
    for name in sorted(package["dependencies"]):
        path = source / "node_modules" / name / "package.json"
        versions[name] = json.loads(path.read_text(encoding="utf-8"))["version"]
    return versions


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("checkout", type=Path)
    parser.add_argument("--rev", default="HEAD", help="revision to vendor")
    parser.add_argument(
        "--node-modules",
        type=Path,
        help="use this already installed node_modules instead of running npm install",
    )
    args = parser.parse_args()

    commit = output("git", "-C", args.checkout, "rev-parse", args.rev + "^{commit}")

    with tempfile.TemporaryDirectory(prefix="surfingkeys-") as tmp:
        source = Path(tmp) / "surfingkeys"
        source.mkdir()
        export(args.checkout, commit, source)
        apply_patches(source)
        dist = build(source, args.node_modules)
        manifest = update_manifest(dist / "manifest.json")
        shutil.copy(source / "LICENSE", dist / "LICENSE")
        strip_trailing_whitespace(dist)
        name_modules(dist)

        if EXTENSION.exists():
            shutil.rmtree(EXTENSION)
        shutil.copytree(dist, EXTENSION)
        shutil.copy(source / "LICENSE", HERE / "LICENSE")

        METADATA.write_text(
            json.dumps(
                {
                    "url": UPSTREAM_URL,
                    "commit": commit,
                    "version": manifest["version"],
                    "license": "MIT",
                    "bundled": bundled_versions(source),
                },
                indent=2,
            )
            + "\n",
            "utf-8",
        )

    print(f"Vendored Surfingkeys {manifest['version']} ({commit})")


if __name__ == "__main__":
    sys.exit(main())
