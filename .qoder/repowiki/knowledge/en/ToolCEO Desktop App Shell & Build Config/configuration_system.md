# Configuration System

ToolCEO uses a simple, environment-variable-driven configuration approach with no dedicated config file format or framework. Configuration is layered across the Node launcher, Electron main process, Python FastAPI backend, and frontend renderer.

## Approach

- **No config files**: There are no YAML/JSON/TOML config files consumed at runtime by the app logic. The only JSON files (`build-info.json`, `modules.json`) are build-time artifacts copied into the package via electron-builder's `extraResources`.
- **Environment variables** are the primary mechanism for overriding defaults.
- **Platform-specific paths** (Windows `%APPDATA%`, Linux `~/.local/share`, macOS user data) determine where persistent state lives.
- **Electron builder config** in `package.json`'s `build` section drives packaging behavior rather than runtime configuration.
- **Mobile transfer capability has been fully removed** from both runtime configuration and launch paths: no mobile router, no firewall rules, no QR/network IPC handlers, no `mobile_transfer_api`, and no `scripts/mobile*` assets remain.

## Key Files

- `start.js` — Node launcher that sets `TOOLCEO_CLEAN_ON_START=1` before spawning Electron and strips `ELECTRON_RUN_AS_NODE`.
- `electron/main.js` — Main Electron process; reads env vars to configure backend port, manual-backend mode, engine paths, and module cleanup; spawns uvicorn bound to `127.0.0.1`.
- `backend/main_backend.py` — Python FastAPI server entrypoint; binds strictly to host `127.0.0.1`; reads `TOOLCEO_PORT`.
- `backend/platform_tools.py` — Resolves engine directories from `TOOLCEO_USER_ENGINES_PATH` and `TOOLCEO_ENGINES_PATH`.
- `backend/job_executor.py` — Reads `TOOLCEO_MAX_PARALLEL_JOBS`.
- `scripts/build_backend.js` — Resolves Python interpreter via `TOOLCEO_PYTHON`.
- `frontend/index.html` — Injects `window.TOOLCEO_BACKEND_URL` / `window.TOOLCEO_BACKEND_PORT` from a `toolceoConfig` object populated by the main process.
- `frontend/splash.html` — Splash screen showing version `v2.0.0`.
- `package.json` — Holds `build` config for electron-builder (app ID, targets, extra resources).
- `build-info.json` — Build metadata injected by CI (buildId, timestamp, date).
- `modules.json` — Module registry shipped as an extra resource.

## Architecture and Conventions

### Environment Variables

All overridable settings follow the `TOOLCEO_*` prefix convention:

| Variable | Default | Used By | Purpose |
|---|---:|---|---|
| `TOOLCEO_PORT` | `8765` | `electron/main.js`, `backend/main_backend.py` | Backend HTTP port |
| `TOOLCEO_MANUAL_BACKEND` | unset | `electron/main.js` | Skip auto-spawn of embedded backend |
| `TOOLCEO_CLEAN_ON_START` | unset | `electron/main.js`, `start.js` | Clean temp dirs on launch |
| `TOOLCEO_RESET_MODULES_ON_START` | unset | `electron/main.js` | Reset modules on launch |
| `TOOLCEO_USER_ENGINES_PATH` | resolved per platform | `electron/main.js`, `backend/platform_tools.py` | User-level engines directory |
| `TOOLCEO_ENGINES_PATH` | resolved per platform | `electron/main.js`, `backend/platform_tools.py` | Bundled engines directory |
| `TOOLCEO_MAX_PARALLEL_JOBS` | unset | `backend/job_executor.py` | Max concurrent conversion jobs |
| `TOOLCEO_PYTHON` | `py` (Windows) / `python3` (other) | `scripts/build_backend.js` | Python interpreter path |
| `XDG_DATA_HOME` | `~/.local/share` (Linux) | `electron/main.js` | Linux MIME/desktop registration root |

Note: `TOOLCEO_HOST` has been removed — the backend now binds exclusively to `127.0.0.1`.

The main process forwards `TOOLCEO_PORT`, `TOOLCEO_ENGINES_PATH`, and `TOOLCEO_USER_ENGINES_PATH` to the spawned backend process as its environment (around line 824–827 of `electron/main.js`).

### Hard-Located Backend Binding

The backend always binds to loopback-only: `uvicorn.run(app, host="127.0.0.1", port=port, ...)` in `backend/main_backend.py`, and the Electron dev spawn additionally passes `--host 127.0.0.1` when launching uvicorn directly. Frontend constructs `const BACKEND_URL = \`http://127.0.0.1:${BACKEND_PORT}\`` (line 720 of `electron/main.js`) regardless of how it started the backend.

### Runtime Config Object

The main process exposes a small `toolceoConfig` object to the renderer (in `frontend/index.html`), which contains `backendPort` and `backendUrl`. Frontend scripts fall back to `http://127.0.0.1:8765` if this is absent.

### Platform-Specific Defaults

- Windows: app data under `%APPDATA%` / `%LOCALAPPDATA%`; `.tceo` file association via `reg add`.
- Linux: XDG-based registration under `~/.local/share/mime` and `~/.local/share/applications`.
- macOS: handled via `app.on('open-file')` and `Info.plist` (referenced in comments).

### Mobile Transfer Removal

The following mobile-related configuration surface is gone:
- No `mobile_upload` router in the backend.
- No `mobile_transfer_api` endpoint exposed.
- No Windows firewall rule managed by `allow-firewall.bat` (file deleted).
- No `main_backend.spec` PyInstaller spec (deleted).
- No `frontend/mobile/` directory and no `scripts/mobile*` asset scripts.
- No QR code generation, network discovery, or firewall IPC handlers in Electron.
- Version string in `frontend/splash.html` remains `v2.0.0`.

### Build-Time vs Runtime Separation

`build-info.json` and `modules.json` are not runtime configuration sources — they are packaged as extra resources by electron-builder (`package.json` `build.extraResources`) and consumed at runtime from disk. Their contents are generated by CI/build scripts, not edited manually.

## Conventions and Constraints

- **Naming convention**: All tunable runtime settings use the uppercase `TOOLCEO_*` environment variable prefix (observed consistently across Electron main, backend Python, and build scripts).
- **Boolean env flags**: Values like `TOOLCEO_MANUAL_BACKEND`, `TOOLCEO_CLEAN_ON_START`, `TOOLCEO_RESET_MODULES_ON_START` are compared against the string `'1'` (see `electron/main.js` lines around 724–727, 772, 1429, 1905).
- **Backend URL propagation**: The renderer does not hardcode the backend URL; it reads `window.TOOLCEO_BACKEND_URL` / `window.TOOLCEO_BACKEND_PORT` set by `index.html`, which derives them from `window.toolceoConfig` or falls back to `127.0.0.1:8765`.
- **Engine path precedence**: `TOOLCEO_USER_ENGINES_PATH` takes priority over `TOOLCEO_ENGINES_PATH` when locating external engines (`backend/platform_tools.py`).
- **Loopback-only binding**: Production backend binds to `127.0.0.1` unconditionally; Electron dev-mode spawning adds an explicit `--host 127.0.0.1` argument; no `TOOLCEO_HOST` variable is consulted.
- **Single-instance lock**: The app enforces one running instance via `app.requestSingleInstanceLock()` in `electron/main.js`; second instances quit immediately.
- **SQLite persistence**: Conversion history is stored in `toolceo_history.db` under `app.getPath('userData')` with WAL journaling enabled (`electron/database.js`).
- **Build output isolation**: `scripts/build.js` forces a versioned `dist/featurephone-v<X.Y.Z>/` output folder on Windows to avoid file-lock conflicts with running instances.

There is no secret management system, feature flag service, or centralized config schema validator in this codebase.