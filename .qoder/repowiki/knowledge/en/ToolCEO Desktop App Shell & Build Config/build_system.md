## Overview

ToolCEO is a cross-platform Electron desktop app that ships two artifacts: the Electron shell (built with `electron-builder`) and an embedded Python FastAPI backend (built with `PyInstaller`). The build pipeline is orchestrated by Node scripts in `scripts/`, invoked from `package.json` npm scripts, with versioning coming from `package.json`. Version has been reverted to `2.0.0`.

## Build stages

### Stage 1 — Prebuild (`npm run prebuild` / `node scripts/prebuild.js`)
Runs automatically before every `npm run build`. It performs five tasks:

1. **Backend rebuild check**: Compares mtime of `engines/python/main_backend.exe` against source trees under `backend/{main.py, main_backend.py, routers/, tools/}` and `frontend/mobile/`; if any are newer or the exe is missing, it invokes `scripts/build_backend.js`. An explicit `REBUILD_BACKEND=1` env var forces a rebuild.
2. **Icon generation**: Runs `scripts/generate_app_icons.js`, which derives transparent PNGs, multi-resolution Windows ICO files (16–256 px), and Microsoft Store/AppX tile assets from `assets/New Icon.png` using Jimp.
3. **Module registry reset**: Rewrites `modules.json` so every module's `status` field becomes `"not_installed"`, ensuring a fresh install state per build.
4. **Build metadata generation**: Writes `build-info.json` at repo root and `frontend/build-info.json` containing `buildId` (`build-<epoch_ms>`), `buildTimestamp`, and ISO `buildDate`.
5. **Dev data cleanup**: Wipes `toolceo_history.db` (and `-wal`/`-shm` siblings) across Windows `%APPDATA%`/`%LOCALAPPDATA%`, macOS `~/Library/Application Support`, and Linux `~/.config` locations; also removes `last_installed_build.json` so the next launch runs clean-install logic.

### Stage 2 — Backend packaging (`scripts/build_backend.js`)
Bootstraps a Python environment for the backend:

- Resolves the Python interpreter via `TOOLCEO_PYTHON` env var, otherwise falls back to `venv/backend/venv/bin/python` (or `Scripts\python.exe` on Windows); if no venv exists and `TOOLCEO_PYTHON` is unset, it creates one via `python -m venv`.
- Installs `backend/requirements.txt` plus `pyinstaller==6.22.2` (pinned).
- Invokes `PyInstaller --clean --noconfirm --distpath engines/python --workpath backend/build main_backend.spec`.
- Validates that `engines/python/main_backend.exe` (Windows) or `main_backend` (Unix) was produced and has non-zero size.

**Change:** With mobile transfer fully removed, the `main_backend.spec` file and related mobile-transfer hidden imports are gone. The spec now bundles only the document/audio/image conversion tool stacks (`tools/`, `routers/`, `converters/`, `frontend/mobile/` copied into dist). Icons originate from `assets/New Icon.png` rather than mobile QR assets.

### Stage 3 — Electron packaging (`scripts/build.js` → `electron-builder`)
The default `npm run build` executes `node scripts/build.js --win --x64`.

Key behaviors of `scripts/build.js`:
- On Windows, sets `TEMP`/`TMP` to `%LOCALAPPDATA%\Temp` to avoid `makensis` failures with paths under `C:\Windows\TEMP`.
- Defaults args to `--win --x64` when none are supplied.
- Overrides `directories.output` unless the caller already specified `--config.directories.output`; the default output folder is `dist/featurephone-v<version>/`, where `<version>` is read from `package.json`.
- Spawns `electron-builder/cli.js` directly rather than through npx.

**Runtime change (build-adjacent):** The Electron preload/runtime no longer spawns the backend with a `--port` flag and no longer opens/firewalls external TCP ports. The launcher binds only to loopback `127.0.0.1` and drops all QR code, Windows firewall rule, and network-interaction IPC handlers that previously exposed `mobile_transfer_api` to a remote mobile client.

### Stage 4 — Store builds
- `npm run build:store` → `node scripts/build.js --win appx`
- `prebuild:store` runs the same prebuild step.
- `postbuild:store` runs `scripts/verify-appx-icons.js` to validate AppX icon assets.

## Packaging configuration (`package.json#build`)

- **Targets**: NSIS installer and AppX (Microsoft Store) on Windows only.
- **App identity**: `com.nythris.toolceo`, product name `ToolCEO`, AppX publisher `CN=E0E92099-0173-4976-BD98-C12569B9D850`.
- **NSIS options**: non-one-click installer, user-writable install directory, delete app data on uninstall, desktop/start menu shortcuts named "ToolCEO", custom header/icon from `assets/installer.nsh`.
- **Extra resources** bundled into the app: `engines/python/**` (the PyInstaller backend), `bin/`, plus copies of `modules.json`, `build-info.json`, and `icon.ico` to the app root.
- **Files included**: `frontend/**`, `electron/**`, `assets/**`, `bin/**`, `resources/**`, `build-info.json`, `package.json`.
- **asarUnpack**: `node_modules/adm-zip/**` kept unpacked because it must be readable at runtime.
- **AppX manifest hook**: `appxManifestCreated` points to `scripts/fix-appx-manifest.js` for post-generation customization.

## Versioning strategy

Version is declared once in `package.json` (`"version": "2.0.0"`) and consumed by `scripts/build.js` to derive the output directory name `dist/featurephone-v<version>/`. Build-time provenance is separate from the package version: `build-info.json` contains a monotonically increasing `buildId` and `buildTimestamp` generated at prebuild time. Splash page title references this static version as well.

## Artifacts produced

| Artifact | Producer | Output location |
|---|---|---|
| `engines/python/main_backend.exe` | PyInstaller (via `scripts/build_backend.js`) | `engines/python/` |
| Windows NSIS installer | electron-builder | `dist/featurephone-v<version>/` |
| Windows AppX package | electron-builder | `dist/featurephone-v<version>/` |
| `build-info.json` (root + frontend copy) | `scripts/prebuild.js` | repo root & `frontend/` |
| Generated icons (PNG/ICO/AppX tiles) | `scripts/generate_app_icons.js` | `assets/`, `frontend/assets/`, `assets/appx/` |
| Cleaned `modules.json` | `scripts/prebuild.js` | repo root |

## Conventions observed

- All build tooling lives under `scripts/` and is invoked exclusively from `package.json` npm scripts — there are no Makefiles or shell-based top-level entry points.
- Backend builds are cached by file-mtime comparison; they are not rebuilt unless sources changed or `REBUILD_BACKEND=1` is set.
- The backend binary path `engines/python/main_backend.exe` is treated as a generated artifact that is checked into the repo (mtime-driven rebuild). The `shouldRebuildBackend()` function treats its absence as requiring a rebuild.
- Icons originate from a single source `assets/New Icon.png`; downstream formats are derived programmatically — no hand-edited PNG/ICO variants should be committed.
- Module installation state is always reset to `"not_installed"` at build time; per-user install state is tracked separately in `last_installed_build.json` and `toolceo_history.db` under platform-specific app data directories.
- Cross-platform paths are handled conditionally inside the scripts rather than via a shared build framework (e.g., `process.platform === 'win32'` checks for Python venv layout, temp dir handling, executable suffix).
- No Dockerfile, CI configuration, or cross-compilation targets were found in this snapshot; the configured electron-builder targets are Windows-only (`--win`).
- Mobile transfer capability has been entirely removed from the build: `backend/main_backend.spec`, `scripts/allow-firewall.bat`, and the entire `frontend/mobile/` directory are no longer part of the packaging tree, eliminating both the `mobile_upload` router and the `mobile_transfer_api` surface.