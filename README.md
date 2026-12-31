<div align="center">

<img src="./extension/icons/128.png" width="84" height="84" alt="Local Recorder icon"/>

# Local Recorder

**Record. Drop. Done.**  
An ultra-lightweight (~36 KB), 100% offline browser extension for recording screens, windows, tabs, or audio — with seekable MP4/WebM export, drag-out files, live audio meter, and instant PNG snapshots.

[English](README.md) · [简体中文](README.zh-CN.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg)](LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](#why-local-recorder)
[![Package Size](https://img.shields.io/badge/size-~36_KB-blue.svg)](#install-in-30-seconds)
[![100% Offline](https://img.shields.io/badge/network-connect--src_'none'-orange.svg)](#privacy--legal-boundaries)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshots/ui-preview-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="./docs/screenshots/ui-preview-en.png">
  <img alt="Local Recorder studio interface" src="./docs/screenshots/ui-preview-dark.png" width="100%">
</picture>

---

## Why Local Recorder?

Most browser screen recorders suffer from the same handful of frustrations: mandatory accounts, cloud uploads, 30+ MB WebAssembly bundles, `.webm` files whose progress bar can't seek (`Duration: Infinity`), silent recordings you only discover 20 minutes later, or lost footage when a tab closes.

**Local Recorder** strips everything down to the essentials — **zero npm runtime dependencies, zero servers, zero FFmpeg.wasm, ~36 KB zipped**:

- **One-click capture & high-contrast icon**: Easy to spot on both dark and light toolbars; live `REC` / `II` toolbar badge; `Alt+Shift+R` opens or focuses instantly.
- **Drag-out file card**: As soon as you stop recording, the clip auto-saves *and* appears as a draggable file card (`DownloadURL` in Chromium) — grab and drop it straight onto your Desktop, Explorer/Finder, chat apps, or video editor.
- **Seekable MP4 & WebM (no transcoding wait)**: Prefers native `video/mp4 (avc1/mp4a)` when supported, falls back to `VP9/Opus`, and patches the WebM EBML `Duration` header in `< 5 ms` with a 2.5 KB pure-JS header patcher (zero frame copying) so timeline scrubbing works everywhere.
- **Live audio level meter**: Real-time green pulse bar (`AnalyserNode`) shows immediately whether system/tab audio or microphone input is actually flowing — no more silent recordings. Gentle `DynamicsCompressorNode` keeps mixed mic + system audio balanced without echo.
- **3 simple quality presets + Audio Only**: `Lite (15fps / 1.5 Mbps)`, `Standard (30fps / 3.5 Mbps)`, `Smooth (60fps / 8 Mbps)`, or `Audio Only` (records mic directly without a screen picker when system audio is unchecked).
- **Pause / Resume + Instant PNG Snapshots**: Press `P` to pause/resume (paused time is excluded from recorded duration) and `S` to grab a full-resolution PNG snapshot during recording or from any preview frame.
- **Crash-recovery local disk vault (OPFS)**: Streams chunks to the browser's Origin Private File System so long sessions stay gentle on RAM and interrupted recordings can be recovered with one click on reopen.
- **Smart Tab Auto-Stop (Chromium)**: Click the toolbar icon on a video/lecture tab to bind it, then start recording — automatically stops and saves the moment the HTML5 video finishes playing while keeping sound audible.
- **Bilingual UI**: Instant `EN / 简体中文` toggle, auto-detected from your browser language.

---

## Browser Support

| Browser | Manual Screen / Window / Tab | Drag-Out Export | Seekable MP4 / WebM | Audio Meter & Pause | PNG Snap | Smart Tab Auto-Stop |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Chrome / Edge / Brave / Arc / Vivaldi / Opera** (Chromium 116+) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Firefox** (121+, using `manifest.firefox.json`) | ✅ | Save Copy | ✅ | ✅ | ✅ | — *(gracefully hidden)* |

---

## Install in 30 Seconds

### Chrome / Edge / Brave / Arc / Opera (Chromium)

1. Download the latest `local-recorder-v2.0.0-chrome-edge.zip` from [Releases](../../releases) and unzip it — **or** clone this repo and use the [`extension/`](./extension) folder directly.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode** → click **Load unpacked** → select the unzipped folder (the one containing `manifest.json`).
4. Pin **Local Recorder** to your toolbar (look for the matte-black minimal viewfinder icon with the crisp red REC dot).

### Firefox

1. Run `python build-package.py` (or grab `local-recorder-v2.0.0-firefox.zip` from Releases).
2. Open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → pick `manifest.json` from the unzipped Firefox package.

---

## Privacy & Legal Boundaries

- **Provably offline**: `recorder.html` enforces `Content-Security-Policy: connect-src 'none'`. The extension cannot open any network socket, upload recordings, or send analytics.
- **Minimal permissions**: No `<all_urls>` or blanket host permissions. Only `activeTab`, `scripting`, `tabCapture`, and `storage` (and only `storage` on Firefox).
- **DRM & Lawful Use**: Local Recorder respects browser DRM protections and never attempts to bypass encrypted media. Please use it only for personal study notes, software demos, and content you have permission to record, and comply with local copyright and call-recording consent laws.

---

## Development & Tests

Zero external dependencies — only Node.js (for running tests) and Python 3 (for reproducible ZIP builds):

```bash
# Run all unit tests (WebM EBML duration fixer, recording lifecycle, presets, drag-out, OPFS, course auto-stop)
node --test tests/webm-fix.test.cjs tests/recorder.test.cjs tests/course.test.cjs

# Build reproducible Chromium & Firefox ZIP packages in dist/
python build-package.py
```

## License

[MIT](LICENSE)
