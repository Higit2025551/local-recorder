#!/usr/bin/env python3
"""Build reproducible Chromium and Firefox release ZIP packages for Local Recorder."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parent
EXT = ROOT / "extension"
DIST = ROOT / "dist"

COMMON_FILES = (
    "background.js",
    "course-source.js",
    "i18n.js",
    "opfs-store.js",
    "recorder.css",
    "recorder.html",
    "recorder.js",
    "webm-fix.js",
    "icons/16.png",
    "icons/32.png",
    "icons/48.png",
    "icons/128.png",
)


def write_zip(out_path: Path, manifest_src: Path, include_files: tuple[str, ...]) -> tuple[int, str]:
    DIST.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        def add_bytes(arcname: str, data: bytes) -> None:
            info = zipfile.ZipInfo(arcname, date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            zf.writestr(info, data)

        add_bytes("manifest.json", manifest_src.read_bytes())
        for rel in include_files:
            add_bytes(rel, (EXT / rel).read_bytes())

    raw = out_path.read_bytes()
    return len(raw), hashlib.sha256(raw).hexdigest()


def main() -> None:
    manifest = json.loads((EXT / "manifest.json").read_text(encoding="utf-8"))
    version = manifest["version"]

    chromium_zip = DIST / f"local-recorder-v{version}-chrome-edge.zip"
    c_size, c_sha = write_zip(chromium_zip, EXT / "manifest.json", COMMON_FILES)

    firefox_files = tuple(f for f in COMMON_FILES if f != "course-source.js")
    firefox_zip = DIST / f"local-recorder-v{version}-firefox.zip"
    f_size, f_sha = write_zip(firefox_zip, EXT / "manifest.firefox.json", firefox_files)

    print(f"Chromium package: {chromium_zip.name} ({c_size:,} bytes) sha256={c_sha[:16]}...")
    print(f"Firefox  package: {firefox_zip.name} ({f_size:,} bytes) sha256={f_sha[:16]}...")


if __name__ == "__main__":
    main()
