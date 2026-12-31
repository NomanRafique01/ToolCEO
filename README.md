<p align="center">
  <img src="header.png" alt="ToolCEO — The all-in-one offline file conversion powerhouse for Windows." width="100%"/>
</p>

<h1 align="center">
  <img src="assets/title.svg" alt="ToolCEO" width="280"/>
</h1>

<p align="center">
  <strong>The all-in-one offline file conversion powerhouse for Windows.</strong><br/>
  <sub>234 tools for documents, images, audio, eBooks, archives, and custom workflows — every conversion runs 100% locally. No uploads, no accounts, no limits.</sub>
</p>

---

## Table of Contents

- [What is ToolCEO?](#what-is-toolceo)
- [Screenshots](#screenshots)
- [Quick Square](#quick-square)
- [Phone to ToolCEO Transfer](#phone-to-toolceo-transfer)
- [Beat Lab](#beat-lab)
- [Features](#features)
- [Why ToolCEO](#why-toolceo)
- [System Requirements](#system-requirements)
- [Tool Catalog](#tool-catalog)
- [Modular Engines](#modular-engines)
- [Download](#download)
- [Development](#development)
- [Local API](#local-api)
- [Roadmap](#roadmap)
- [FAQ](#faq)
- [Feedback](#feedback)
- [License](#license)

## What is ToolCEO?

**ToolCEO** is a local-first Windows desktop suite that brings **234 file conversion and utility tools** together in one fast, dark-themed application — covering Documents, Images, Audio, eBooks, Archives, and Custom Tools.

Powered by an Electron desktop shell and a bundled local FastAPI backend (`127.0.0.1`), every conversion runs **100% on your own hardware** with batch queues, live progress streaming, wireless Phone Transfer (QR Link), and on-demand modular engines — with zero cloud uploads, zero accounts, and zero telemetry.

## Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="assets/screenshots/01-dashboard.png" alt="ToolCEO Dashboard" width="100%"/><br/>
      <strong>Dashboard</strong>
    </td>
    <td width="50%" align="center">
      <img src="assets/screenshots/02-all-tools.png" alt="All Tools Directory" width="100%"/><br/>
      <strong>All Tools Directory</strong>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="assets/screenshots/03-features.png" alt="ToolCEO Features" width="100%"/><br/>
      <strong>Features</strong>
    </td>
    <td width="50%" align="center">
      <img src="assets/screenshots/04-modules.png" alt="Modular Engines" width="100%"/><br/>
      <strong>Modular Engines</strong>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="assets/screenshots/05-recent.png" alt="Recent Conversions" width="100%"/><br/>
      <strong>Recent Conversions</strong>
    </td>
    <td width="50%" align="center">
      <img src="assets/screenshots/06-about.png" alt="About ToolCEO" width="100%"/><br/>
      <strong>About ToolCEO</strong>
    </td>
  </tr>
</table>

## Quick Square

Right-click any supported file in Windows Explorer and launch **Quick Square** — a frameless, floating 3×3 overlay that adapts automatically to the file you selected without opening the full desktop window:

- **Context-aware 3×3 grid** — dynamically surfaces the 8 most relevant conversions and tools for **PDF**, **Word**, **PowerPoint**, **Images**, and **Audio** files around a central close tile
- **Zero-friction Explorer integration** — works directly from the Windows Explorer context menu (`Convert with ToolCEO`), supporting single files or multi-file batches
- **Instant local execution** — pick a tile to jump straight into the matching local converter with your selected files already loaded

### Screenshot

<p align="center">
  <img src="assets/screenshots/07-quick-square.png" alt="ToolCEO Quick Square — Floating 3x3 Overlay" width="100%"/><br/>
  <strong>Floating 3×3 Quick Square</strong>
</p>

---

### Demo

<p align="center">
  <img src="assets/quick-launch.gif" alt="Demo of Quick Square" width="100%"/><br/>
  <strong>Demo of Quick Square</strong>
</p>

## Phone to ToolCEO Transfer

Send files wirelessly from your phone straight into the active ToolCEO tool over local Wi-Fi — no cables, no cloud uploads, and no mobile app required:

- **Instant QR pairing** — scan the on-screen QR code with your phone camera to open a local transfer page hosted directly by ToolCEO on your LAN
- **Direct dropzone delivery** — photos, documents, audio, and archives sent from your phone land straight into the active tool's queue ready for conversion
- **100% local network transfer** — files travel directly between your phone and PC over local Wi-Fi and never touch an external server

### Screenshot

<p align="center">
  <img src="assets/screenshots/08-phone-transfer.png" alt="Phone to ToolCEO Transfer via QR Link" width="100%"/><br/>
  <strong>Phone to ToolCEO Transfer (QR Link)</strong>
</p>

---

### Demo

<p align="center">
  <img src="assets/phone-transfer.gif" alt="Demo of Phone to ToolCEO Transfer" width="100%"/><br/>
  <strong>Demo of Phone to ToolCEO Transfer</strong>
</p>

## Beat Lab

**Beat Lab** is ToolCEO's built-in offline audio remix and effects studio inside **Custom Tools** — transform any track locally with real-time waveform preview:

- **Speed, Pitch & BPM control** — fine-tune playback speed (`0.50x–2.00x`), pitch shift (`-12` to `+12` semitones), and target tempo (`60–200 BPM`)
- **Reverb & Multi-band EQ** — dial in room size, decay, wet/dry mix, damping, and sub-bass / bass tone shaping
- **Built-in presets & custom saves** — apply one-click styles or save your own custom preset locally, supporting MP3, WAV, FLAC, AAC, OGG, M4A, OPUS, and WMA

### Screenshot

<p align="center">
  <img src="assets/screenshots/09-beat-lab.png" alt="ToolCEO Beat Lab — Offline Audio Remix &amp; Effects Studio" width="100%"/><br/>
  <strong>Beat Lab (Custom Tools)</strong>
</p>

## Features

### Privacy by design
- **100% local processing** — a bundled FastAPI service runs on `127.0.0.1` and never talks to the internet; source files and outputs stay on your workstation
- **Zero telemetry** — no analytics, no crash reporting, no phone-home of any kind
- **No file size limits** — the only ceiling is your own disk and RAM

### Power-user workflow
- **Drag & drop anywhere** — drop files onto the window to instantly load them into the active tool
- **Clipboard paste** — load files straight from the clipboard with one click
- **Phone Transfer (QR Link)** — beam files wirelessly from your mobile phone straight into the active desktop tool via local Wi-Fi pairing
- **Batch queues** — convert many files at once with live per-file progress, drag-to-reorder support for image-to-PDF tools, and graceful handling of large queues
- **Background job engine** — conversions run in a worker pool with Server-Sent Events streaming frame-accurate progress from 0% to 100%, so the UI never freezes
- **Persistent state** — your selected files survive navigation between tools

### Organization
- **Instant search** — find any of the 234 tools from the header search bar, filtered by category
- **Favourites** — star the tools you use most for one-click access
- **Recent panel** — jump back into your last conversions
- **Dark native UI** — a polished Electron shell with a dashboard organized by tool family

### On-demand engines
- Heavy conversion engines (Office, OCR, eBook, and more) install only when you first need them, keeping the base installer lean — see [Modular Engines](#modular-engines)

### Auto-update
- **Automatic release checks** — checks GitHub Releases in the background and notifies you inside the **Updates** panel when a newer version is available
- **Resumable downloads** — streams the installer with live byte-level progress, automatically pauses and resumes if your connection drops, and detects offline-cached installers
- **One-click restart** — apply downloaded updates cleanly with a single restart prompt

## Why ToolCEO

Web converters force you to upload private documents to someone else's server, queue behind paywalls, and accept file-size limits. ToolCEO takes the opposite approach:

| | Online converters | **ToolCEO** |
|---|---|---|
| Where files are processed | Remote servers | **Your own hardware** |
| Privacy | Files leave your machine | **Zero uploads, zero telemetry** |
| File size limits | Almost always | **None** |
| Internet required | Yes | **No** |
| Accounts / sign-ups | Usually | **Never** |
| Batch processing | Paid tiers | **Built in, free** |
| Cost | Subscriptions | **Free and open source (MIT)** |

## System Requirements

| Component | Minimum | Recommended |
|---|---|---|
| OS | Windows 10 (x64) | Windows 11 (x64) |
| Processor | Intel Core i3 / AMD Ryzen 3 | Any modern quad-core |
| Memory | 4 GB RAM | 8 GB RAM for large batches |
| Storage | 1 GB free | 3 GB free with all optional modules |
| Network | Not required | Not required |

## Tool Catalog

All 234 tools work offline out of the box. Tools that need a heavy engine are marked in-app and unlock automatically once the matching [module](#modular-engines) is installed.

| Category | Tools | Breakdown |
|---|:---:|---|
| **Documents** | 55 | PDF Tools (8), PDF Conversions (7), Word (6), Excel (6), PowerPoint (6), Text (7), OpenDocument (7), CSV (8) |
| **Images** | 27 | JPG (8), PNG (7), WebP (7), SVG (4), Smart Compressor (1) |
| **Audio** | 59 | 56 cross-format conversions across 8 formats, plus 3 utility tools |
| **eBooks** | 42 | PDF, EPUB, MOBI, AZW3, FB2, TXT, RTF — 6 tools each |
| **Archives** | 48 | Create (10), Extract (12), ZIP / TAR / 7Z / TAR.GZ / RAR convert (4 each), Utilities (6) |
| **Custom Tools** | 3 | Slice Cutter, Long Screen Shot, Beat Lab |
| **Total available** | **234** | |

### Documents — 55 tools
The complete PDF suite: merge, split, compress, rotate, watermark, encrypt, decrypt, OCR, metadata, page thumbnails, and reorder — plus two-way conversions between PDF, DOCX, XLSX, PowerPoint (PPTX), HTML, Markdown, plain text, OpenDocument (ODT/ODS/ODP), and CSV.

### Images — 27 tools
Convert between JPG, PNG, WebP, and SVG in every direction, plus a smart batch compressor with quality control and a resizer for large queues.

### eBooks — 42 tools
Six tools for each of the seven major reading formats — PDF, EPUB, MOBI, AZW3, FB2, TXT, and RTF — covering conversion to and from every other format in the family.

### Archives — 48 tools
Create and extract ZIP, 7Z, TAR, TAR.GZ, and RAR archives; convert between archive formats; split and merge multi-part archives; and add password protection.

### Audio — 59 tools
Convert between eight audio formats in every direction, with Audio Trimmer, Audio Compressor, and Audio Recorder utility tools.

### Custom Tools — 3 tools
Slice Cutter, Long Screen Shot, and Beat Lab provide focused local utilities and creative workflows.

### Coming soon
- **Video** — transcoding between MP4, MKV, AVI, MOV, and more
- **Data** — CSV, JSON, XML, YAML, SQL transformations

## Modular Engines

Heavy processing engines are downloaded from the in-app **Modules** panel and cached locally for offline use. Each module installs with real-time percentage progress and is only fetched the first time a tool that needs it is used.

| Module | Purpose | Download size |
|---|---|---|
| **Office** | Advanced DOC/DOCX, XLS/XLSX, and PPT/PPTX conversion | ~318 MB |
| **OCR** | Text recognition for scanned PDFs and images | ~46 MB |
| **Document** | Pandoc-based Markdown, LaTeX, RTF, and EPUB compilation | ~43 MB |
| **eBook** | Calibre-based eBook transformation | ~281 MB |
| **Media** | Audio and video transcoding (coming soon) | ~43 MB |

Once downloaded, modules never need the internet again — everything stays cached on disk.

## Download

> **Recommended:** ToolCEO v2.0.3 is the latest stable release for Windows x64. Click its badge or the v2.0.3 table link to download the installer.

<p align="center">
  <a href="https://github.com/NomanRafique01/ToolCEO/releases/download/v2.0.3/ToolCEO-Setup-2.0.3.exe" title="Download ToolCEO v2.0.3 (Latest Stable)"><img src="assets/btn-download-v2.0.3.svg" alt="Download ToolCEO v2.0.3 (latest stable)" width="264" height="74" /></a>&nbsp;&nbsp;&nbsp;
  <a href="https://github.com/NomanRafique01/ToolCEO/releases/download/v2.0.2/ToolCEO.Setup.2.0.2.exe" title="Download ToolCEO v2.0.2"><img src="assets/btn-download-v2.0.2.svg" alt="Download ToolCEO v2.0.2" width="264" height="74" /></a><br />
  <a href="https://github.com/NomanRafique01/ToolCEO/releases/download/v2.0.1/ToolCEO-Setup-2.0.1.exe" title="Download ToolCEO v2.0.1"><img src="assets/btn-download-v2.0.1.svg" alt="Download ToolCEO v2.0.1" width="264" height="74" /></a>&nbsp;&nbsp;&nbsp;
  <a href="https://github.com/NomanRafique01/ToolCEO/releases/download/v_2.0.0/ToolCEO.Setup.2.0.0.exe" title="Download ToolCEO v2.0.0"><img src="assets/btn-download-v2.svg" alt="Download ToolCEO v2.0.0" width="264" height="74" /></a><br />
  <a href="https://github.com/NomanRafique01/ToolCEO/releases/download/v_1.0.0/ToolCEO.Setup.1.0.0.exe" title="Download ToolCEO v1.0.0"><img src="assets/btn-download-v1.svg" alt="Download ToolCEO v1.0.0" width="264" height="74" /></a>&nbsp;&nbsp;&nbsp;
  <a href="https://github.com/NomanRafique01/ToolCEO/releases/download/v1.0.0-beta.1/ToolCEO.Setup.1.0.0.exe" title="Download ToolCEO v1.0.0 Beta"><img src="assets/btn-download-beta.svg" alt="Download ToolCEO v1.0.0 Beta" width="264" height="74" /></a>
</p>

| Version | Release type | Target OS | Installer size | Direct download |
|:---|:---|:---:|---:|:---|
| **ToolCEO v2.0.3** | 🟢 **Latest Stable** (Recommended) | Windows 10 / 11 (x64) | ~239 MB | [**ToolCEO-Setup-2.0.3.exe**](https://github.com/NomanRafique01/ToolCEO/releases/download/v2.0.3/ToolCEO-Setup-2.0.3.exe) |
| **ToolCEO v2.0.2** | 🔵 **Previous Stable** | Windows 10 / 11 (x64) | ~250 MB | [**ToolCEO.Setup.2.0.2.exe**](https://github.com/NomanRafique01/ToolCEO/releases/download/v2.0.2/ToolCEO.Setup.2.0.2.exe) |
| **ToolCEO v2.0.1** | 🔵 **Version 2.0.1** | Windows 10 / 11 (x64) | ~206 MB | [**ToolCEO-Setup-2.0.1.exe**](https://github.com/NomanRafique01/ToolCEO/releases/download/v2.0.1/ToolCEO-Setup-2.0.1.exe) |
| **ToolCEO v2.0.0** | 🔵 **Version 2.0.0** | Windows 10 / 11 (x64) | ~206 MB | [**ToolCEO.Setup.2.0.0.exe**](https://github.com/NomanRafique01/ToolCEO/releases/download/v_2.0.0/ToolCEO.Setup.2.0.0.exe) |
| **ToolCEO v1.0.0** | 🔵 **Version 1.0** (Stable) | Windows 10 / 11 (x64) | ~196.5 MB | [**ToolCEO.Setup.1.0.0.exe**](https://github.com/NomanRafique01/ToolCEO/releases/download/v_1.0.0/ToolCEO.Setup.1.0.0.exe) |
| **ToolCEO Beta** | 🟡 **v1.0.0-beta.1** (Pre-release) | Windows 10 / 11 (x64) | ~196.0 MB | [**ToolCEO.Setup.1.0.0.exe**](https://github.com/NomanRafique01/ToolCEO/releases/download/v1.0.0-beta.1/ToolCEO.Setup.1.0.0.exe) |

The latest version is always available on the [releases page](https://github.com/NomanRafique01/ToolCEO/releases/latest). The Windows installer (`ToolCEO.Setup.*.exe`, ~250 MB) includes the full app with all 234 tools; optional conversion engines download on demand from inside the app.

## Development

### Prerequisites

- Node.js 18.0 or later
- Python 3.10 or later
- npm and pip

### Setup

```bash
# Clone and install frontend dependencies
git clone https://github.com/NomanRafique01/ToolCEO.git
cd ToolCEO
npm install

# Set up the Python backend
cd backend
python -m venv venv
source venv/bin/activate        # Windows: .\venv\Scripts\activate
pip install -r requirements.txt
cd ..

# Launch the app
npm start
```

### Project structure

```
ToolCEO/
├── electron/        # Desktop shell: window, IPC bridge, module runtime
├── frontend/        # UI: dashboard, tool panels, dropzone, styles
│   ├── scripts/     # Category renderers, navigation, search, favourites
│   └── tools/       # Per-tool client logic (documents, images, ebooks, archives)
├── backend/         # Local FastAPI service: routers, job queue, converters
│   ├── routers/     # PDF tools, conversions, SSE progress endpoints
│   └── tools/       # Conversion engines per file family
├── scripts/         # Build pipeline: icons, manifests, packaging
└── assets/          # App icons and installer resources
```

### Build

```bash
npm run build        # Windows x64 installer (NSIS)
```

The build pipeline generates icons, writes `build-info.json`, and packages the Electron shell together with the Python backend into a single installer.

## Local API

The backend exposes the following endpoints on `http://127.0.0.1:8765`. Long-running operations return a `job_id`, which you can poll through the progress stream and then download.

| Endpoint | Method | Input | Output |
|---|---|---|---|
| `/health` | `GET` | None | `{ "status": "ok" }` |
| `/api/pdf/merger/merge` | `POST` | `files: UploadFile[]` | `{ "job_id": "<uuid>" }` |
| `/api/pdf/split` | `POST` | `file: UploadFile`, `ranges: string` | `{ "job_id": "<uuid>" }` |
| `/api/pdf/compress` | `POST` | `file: UploadFile`, `quality: string` | `{ "job_id": "<uuid>" }` |
| `/api/progress/{job_id}` | `GET` | `job_id` (path) | `text/event-stream` |
| `/api/download/{job_id}` | `GET` | `job_id` (path) | Binary file stream |

The API is bound to localhost only and exists to serve the desktop UI — it is not reachable from other machines.

## Roadmap

| Phase | Milestone | Status |
|---|---|---|
| 1 | Core architecture: Electron shell, FastAPI daemon, SSE progress, base UI | ✅ Completed |
| 2 | Professional PDF suite: split, merge, compress, rotate, encrypt/decrypt, OCR | ✅ Completed |
| 3 | Document and Office conversions: PDF, Word, Excel, PowerPoint, HTML, text | ✅ Completed |
| 4 | Image tools: multi-format conversion, batch compression, resizing | ✅ Completed |
| 5 | On-demand modular engine runtime: download, extraction, and caching | ✅ Completed |
| 6 | Audio, video, and data tools | 🚧 Coming soon |

## FAQ

<details>
<summary><b>Is it really 100% offline?</b></summary>
Yes. All conversion runs through a local FastAPI service bound to <code>127.0.0.1</code>. The only network access in the entire app is the optional one-time download of conversion engines from the Modules panel — and even that is cached for offline use afterwards.
</details>

<details>
<summary><b>Do I need to install the modules?</b></summary>
Only for the tools that need them. The app tells you which module a locked tool requires and installs it with one click, showing real-time progress.
</details>

<details>
<summary><b>Are there file size limits?</b></summary>
No artificial limits. Practical limits are your disk space and RAM; the job queue is built to keep the UI responsive even with large batches.
</details>

<details>
<summary><b>Is ToolCEO free?</b></summary>
Yes — free and open source under the MIT License.
</details>

<details>
<summary><b>Which Windows versions are supported?</b></summary>
Windows 10 and Windows 11, 64-bit only.
</details>

## Feedback

Found a bug or have a feature request? Please open an issue on the [GitHub repository](https://github.com/NomanRafique01/ToolCEO/issues).

## License

ToolCEO is released under the MIT License — free to use, modify, and redistribute. See [LICENSE](LICENSE) for details.

---

<p align="center">
  <sub>Built by <a href="https://github.com/NomanRafique01">Noman Rafique</a></sub>
</p>
