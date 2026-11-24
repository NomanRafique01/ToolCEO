## Systems in use

This repository has two independent dependency surfaces:

1. **Node/Electron** — managed via `package.json` with `npm`/`node_modules`. The Electron app shell and build tooling live at the repo root.
2. **Python backend** — declared as flat `requirements.txt` under `backend/`, consumed by the PyInstaller-packaged FastAPI server.

There is no vendored third-party code, no private registry configuration, no `go.mod`/`pyproject.toml`/`Pipfile`, and no lockfile for either surface.

## Node dependencies (`package.json`)

- Runtime deps: `adm-zip`, `better-sqlite3`, `fuse.js`, `qrcode`.
- Dev deps: `electron` (pinned to `latest`), `electron-builder ^26.0.0`, `jimp ^1.6.1`.
- A `package-lock.json` exists at the repo root, but it is not committed to version control per `.gitignore` line `node_modules/` (lockfile presence vs. commit status should be verified; only the directory exclusion is confirmed).
- `electron-builder` is configured with `npmRebuild: false`, meaning native modules are expected to be prebuilt or already installed at pack time rather than rebuilt during packaging.
- `asarsUnpack` explicitly unpacks `node_modules/adm-zip/**`, indicating a runtime need to access its contents from disk inside the ASAR archive.
- Build scripts (`scripts/build.js`, `scripts/build_backend.js`, `scripts/prebuild.js`) orchestrate Electron packaging and backend bundling; they are the entry points invoked by `npm run build` / `dist` / `prebuild`.

## Python dependencies (`backend/requirements.txt`)

Flat list of ~20 packages including FastAPI, Uvicorn, PyMuPDF, Pillow, pikepdf, pdfplumber, pandas, openpyxl, beautifulsoup4, lxml, python-pptx, cairosvg, pycryptodome, cryptography, etc. There is no `pipenv`, `poetry`, `Pipfile.lock`, or `requirements.in`/`requirements.txt` pinning strategy beyond bare package names — versions are resolved from PyPI at install time.

## Bundled non-package-manager assets

The Electron build ships additional non-npm binaries through `extraResources` in `package.json`:
- `engines/python/**` and `engines/rar/**` — bundled Python interpreter and RAR engine.
- `bin/**` — arbitrary prebuilt binaries shipped into the packaged app.
These are not declared as npm/pip dependencies; they are copied verbatim into the installer.

## Conventions observed

- Third-party Node dependencies are pinned with caret ranges (`^0.6.0`, `^13.0.3`, `^7.5.0`, `^1.5.4`, `^26.0.0`, `^1.6.1`); `electron` is an exception and uses the `latest` tag, which allows unbounded major upgrades unless overridden by the lockfile.
- Python dependencies have no version pins in `backend/requirements.txt`; all resolution is left to pip's default resolver against PyPI.
- No private registry, no `PYPIURL`/`PIP_INDEX_URL`, no `.npmrc`, no `GOPRIVATE`, no vendor directories are present in the snapshot.
- Native modules (`better-sqlite3`, `adm-zip`) are treated specially by the build pipeline (ASAR unpacking, disabled rebuilds) rather than being handled by a dedicated patch script.

## Rules enforced by the codebase

- `electron-builder` will skip postinstall rebuilds (`npmRebuild: false`), so installing dependencies on a fresh clone requires compatible prebuilt binaries matching the host platform.
- `adm-zip` must remain unpacked from the ASAR archive because the application reads its files directly from disk at runtime (`asarUnpack` rule).
- Only the following paths are included in the packaged Electron app, excluding everything else from `node_modules` and source trees: `frontend/**/*`, `electron/**/*`, `assets/**/*`, `bin/**/*`, `resources/**/*`, `build-info.json`, `package.json` (the `files` array in `package.json#build`).
- `node_modules/` is excluded from Git tracking (`.gitignore`).