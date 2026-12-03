# Development Guide

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [package.json](file://package.json)
- [start.js](file://start.js)
- [scripts/build.js](file://scripts/build.js)
- [scripts/prebuild.js](file://scripts/prebuild.js)
- [scripts/build_backend.js](file://scripts/build_backend.js)
- [backend/main.py](file://backend/main.py)
- [backend/main_backend.py](file://backend/main_backend.py)
- [backend/requirements.txt](file://backend/requirements.txt)
- [backend/routers/pdf_tools.py](file://backend/routers/pdf_tools.py)
- [backend/tools/documents/pdf_tools/encrypt/router.py](file://backend/tools/documents/pdf_tools/encrypt/router.py)
- [backend/tools/documents/pdf_tools/encrypt/engine.py](file://backend/tools/documents/pdf_tools/encrypt/engine.py)
- [electron/main.js](file://electron/main.js)
- [frontend/scripts/modules.js](file://frontend/scripts/modules.js)
- [modules.json](file://modules.json)
- [build-info.json](file://build-info.json)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Development Environment Setup](#development-environment-setup)
4. [Build System](#build-system)
5. [Development Workflow](#development-workflow)
6. [Adding a New Tool](#adding-a-new-tool)
7. [Testing Strategy](#testing-strategy)
8. [Code Style and Contribution Guidelines](#code-style-and-contribution-guidelines)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)

## Introduction
ToolCEO is an offline, Windows-focused desktop application built with Electron and a local FastAPI backend. It provides 172 conversion tools for documents, images, eBooks, and archives. Processing runs locally on the user's machine; heavy optional engines are installed on demand as modules.

This guide explains how to set up the development environment, understand the project structure, run and build the application, add new tools following the router/engine pattern, test conversions, follow code style and commit conventions, and troubleshoot common issues.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)
- [README.md:120-200](file://README.md#L120-L200)

## Project Structure
ToolCEO is organized into clear layers:

| Area | Purpose | Key responsibilities |
|---|---|---|
| `electron/` | Desktop shell process | Single-instance lock, window lifecycle, file association, IPC bridge, backend process management, module runtime |
| `frontend/` | Renderer UI | Dashboard, navigation, search, category panels, per-tool client logic, CSS styles, splash/about screens |
| `backend/` | Local processing service | FastAPI server, routers, job queue, converters, tool engines, platform helpers |
| `scripts/` | Build and utility automation | Electron packaging, backend executable build, icon generation, AppX manifest fixes, prebuild tasks |
| `assets/` | Distribution assets | Icons, installer script, generated store and file icons |
| Root configuration files | Application metadata | Package scripts, app packaging config, module registry, build metadata |

```mermaid
graph TB
    User["User"] --> ElectronShell["Electron Shell<br/>electron/main.js"]
    ElectronShell --> FrontendUI["Renderer UI<br/>frontend/*"]
    ElectronShell --> BackendProcess["Local Backend Process<br/>backend/main_backend.py"]
    BackendProcess --> FastAPI["FastAPI App<br/>backend/main.py"]
    FastAPI --> Routers["Tool Routers<br/>backend/tools/*/router.py"]
    Routers --> Engines["Tool Engines<br/>backend/tools/*/engine.py"]
    Scripts["Build Scripts<br/>scripts/*"] --> Dist["Distribution Artifacts<br/>dist/*"]
    Assets["Assets<br/>assets/*"] --> Dist
```

**Diagram sources**
- [electron/main.js:1-120](file://electron/main.js#L1-L120)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/main_backend.py:1-59](file://backend/main_backend.py#L1-L59)
- [scripts/build.js:1-55](file://scripts/build.js#L1-L55)

**Section sources**
- [README.md:120-200](file://README.md#L120-L200)
- [package.json:1-107](file://package.json#L1-L107)

## Development Environment Setup

### Prerequisites
- Node.js 18 or later
- Python 3.10 or later
- npm and pip

The repository README specifies these versions explicitly. The Electron packaging uses Electron and electron-builder for NSIS and AppX targets.

**Section sources**
- [README.md:120-160](file://README.md#L120-L160)
- [package.json:1-107](file://package.json#L1-L107)

### Installing Dependencies

#### Install frontend dependencies
```bash
git clone https://github.com/NomanRafique01/ToolCEO.git
cd ToolCEO
npm install
```

#### Set up the Python backend
```bash
cd backend
python -m venv venv
source venv/bin/activate          # On Windows: .\venv\Scripts\activate
pip install -r requirements.txt
cd ..
```

#### Start the application
```bash
npm start
```

`npm start` runs `node start.js`, which launches the Electron main process with ToolCEO-specific environment flags.

**Section sources**
- [README.md:120-160](file://README.md#L120-L160)
- [package.json:1-30](file://package.json#L1-L30)
- [start.js:1-24](file://start.js#L1-L24)

### Python Environment Notes
- `scripts/build_backend.js` requires a preexisting Python virtual environment at `backend/venv`.
- The virtual environment must contain PyInstaller and the package dependencies from `backend/requirements.txt`.
- If no virtual environment exists under `backend/venv`, the script exits with an error rather than creating one automatically.
- The backend binary is produced at `engines/python/main_backend.exe` on Windows.

**Section sources**
- [scripts/build_backend.js:1-77](file://scripts/build_backend.js#L1-L77)
- [backend/requirements.txt:1-21](file://backend/requirements.txt#L1-L21)

## Build System

### High-level Build Flow
```mermaid
flowchart TD
    DevStart["Developer runs npm start"] --> ElectronLaunch["start.js launches Electron"]
    ElectronLaunch --> AppWindow["Electron main process starts"]
    AppWindow --> BackendCheck["Backend executable checked"]
    BackendCheck --> BackendRun["FastAPI backend starts on configured host/port"]
    Prebuild["Prebuild runs before npm run build"] --> ModulesReset["Reset modules.json"]
    Prebuild --> IconGen["Generate app icons"]
    Prebuild --> BuildInfo["Generate build-info.json"]
    Prebuild --> BackendRebuild["Rebuild backend if needed"]
    Build["npm run build"] --> ElectronBuilder["electron-builder packaging"]
    ElectronBuilder --> DistFolder["dist/featurephone-v<version>"]
```

**Diagram sources**
- [start.js:1-24](file://start.js#L1-L24)
- [scripts/prebuild.js:1-200](file://scripts/prebuild.js#L1-L200)
- [scripts/build.js:1-55](file://scripts/build.js#L1-L55)

### NPM Scripts

| Script | Description |
|---|---|
| `npm start` | Launches development mode through `start.js` |
| `npm run generate:icons` | Generates application icons and store assets |
| `npm run build:backend` | Builds the standalone Python backend |
| `npm run prebuild` | Runs `scripts/prebuild.js` |
| `npm run build` | Builds Windows NSIS and AppX artifacts using `scripts/build.js --win --x64` |
| `npm run prebuild:store` | Runs `scripts/prebuild.js` before Store builds |
| `npm run build:store` | Builds Store-targeted AppX package |
| `npm run postbuild:store` | Verifies AppX icons after Store build |
| `npm run predist` | Runs `scripts/prebuild.js` before distribution |
| `npm run dist` | Alias for building distribution artifacts |

**Section sources**
- [package.json:1-107](file://package.json#L1-L107)

### Prebuild Phase
`scripts/prebuild.js` runs automatically before builds and performs several setup tasks:

1. **Backend rebuild decision**: Rebuilds the Python backend if the executable is missing, forced via `REBUILD_BACKEND=1`, or backend/frontend/mobile source files are newer than the existing backend executable.
2. **Icon generation**: Invokes `scripts/generate_app_icons.js`.
3. **Module reset**: Resets every module in `modules.json` to `"not_installed"`.
4. **Build metadata**: Generates `build-info.json` and copies it into `frontend/build-info.json`.
5. **Database cleanup**: Attempts to wipe conversion history records and remove database files from known application data locations.

```mermaid
flowchart TD
    Start(["prebuild.js"]) --> CheckBackend["Should backend rebuild?"]
    CheckBackend -->|Yes| RunBackendBuild["Run scripts/build_backend.js"]
    CheckBackend -->|No| SkipBackend["Skip backend rebuild"]
    RunBackendBuild --> GenerateIcons["Generate app icons"]
    SkipBackend --> GenerateIcons
    GenerateIcons --> ResetModules["Reset modules.json status"]
    ResetModules --> WriteBuildInfo["Write build-info.json"]
    WriteBuildInfo --> ClearDB["Clear conversion history and DB files"]
    ClearDB --> End(["Prebuild complete"])
```

**Diagram sources**
- [scripts/prebuild.js:1-200](file://scripts/prebuild.js#L1-L200)

**Section sources**
- [scripts/prebuild.js:1-200](file://scripts/prebuild.js#L1-L200)
- [modules.json:1-29](file://modules.json#L1-L29)
- [build-info.json:1-5](file://build-info.json#L1-L5)

### Backend Packaging
`scripts/build_backend.js` compiles `backend/main_backend.py` directly into a PyInstaller executable. The previous specification file `backend/main_backend.spec` is no longer used.

Key behavior:

- Requires an existing virtual environment at `backend/venv`; otherwise exits immediately.
- Creates the output directory `engines/python/` if it does not exist.
- Calls PyInstaller with `--onefile --noconsole --name main_backend`.
- Adds collect-all directives for FastAPI, Uvicorn, Starlette, Pydantic, PDF libraries, image libraries, spreadsheet libraries, Office packages, archive libraries, and related dependencies.
- Registers hidden imports for the FastAPI application entry point (`main`) and its internal routers and tools packages.
- Sets `--paths` to include `backend/` so `import main` resolves correctly inside the bundled executable.
- Produces `engines/python/main_backend.exe` and reports its size when successful.

```mermaid
flowchart TD
    Start(["build_backend.js"]) --> CheckVenv["Check backend/venv/python.exe"]
    CheckVenv --> CreateDist["Create engines/python/ if missing"]
    CreateDist --> PyInstaller["Run PyInstaller on main_backend.py"]
    PyInstaller --> CollectDeps["Collect FastAPI, Uvicorn, PDF, Office, archive, and image libraries"]
    CollectDeps --> OutputExe["Produce engines/python/main_backend.exe"]
    OutputExe --> End(["Backend binary ready"])
```

**Diagram sources**
- [scripts/build_backend.js:1-77](file://scripts/build_backend.js#L1-L77)
- [backend/main_backend.py:1-59](file://backend/main_backend.py#L1-L59)

**Section sources**
- [scripts/build_backend.js:1-77](file://scripts/build_backend.js#L1-L77)
- [backend/main_backend.py:1-59](file://backend/main_backend.py#L1-L59)

### Electron Packaging
`scripts/build.js` wraps `electron-builder`:

- On Windows, sets `TEMP` and `TMP` to the user's local temporary directory to avoid NSIS include path failures.
- Overrides the output directory to `dist/featurephone-v<version>` unless explicitly provided.
- Delegates all packaging arguments to `electron-builder/cli.js`.

`package.json` configures:

- App ID, product name, and target platforms.
- NSIS installer settings including custom installer script inclusion.
- AppX metadata for Microsoft Store packaging.
- Extra resources such as `engines/`, `bin/`, icons, and build metadata.

**Section sources**
- [scripts/build.js:1-55](file://scripts/build.js#L1-L55)
- [package.json:1-107](file://package.json#L1-L107)

## Development Workflow

### Running the App
```bash
npm start
```

This command:

- Deletes `ELECTRON_RUN_AS_NODE` from the environment.
- Sets `TOOLCEO_CLEAN_ON_START=1`.
- Spawns Electron with inherited stdio so logs appear in the terminal.
- Exits the parent process when the Electron child exits.

The launcher passes all original arguments to Electron unchanged.

**Section sources**
- [start.js:1-24](file://start.js#L1-L24)

### Backend Lifecycle
The backend entry point is now `backend/main_backend.py`. When compiled or executed, it:

1. Adds `backend/` to `sys.path` so relative imports resolve.
2. Handles PyInstaller's frozen temp directory by inserting `_MEIPASS` first.
3. Installs a Windows-only asyncio transport workaround for SSE disconnections between Python 3.8–3.13.
4. Calls `platform_tools.ensure_silent_subprocess()` once the backend is ready.
5. Imports the FastAPI application object from `main`.
6. Starts Uvicorn bound to `127.0.0.1` by default, using port `8765` or the `TOOLCEO_PORT` environment variable.

The FastAPI application in `backend/main.py`:

- Includes all tool routers under `/api`.
- Provides health and root endpoints.
- Includes SSE progress endpoints through `routers/sse_progress`.

```mermaid
sequenceDiagram
    participant Dev as "Developer"
    participant NPM as "npm start"
    participant StartJS as "start.js"
    participant Electron as "Electron main.js"
    participant Backend as "main_backend.py"
    participant API as "FastAPI main.py"
    
    Dev->>NPM: npm start
    NPM->>StartJS: node start.js
    StartJS->>Electron: spawn(electron, args)
    Electron->>Backend: launch backend process
    Backend->>API: uvicorn.run(app)
    API-->>Electron: /health, /api/* endpoints
```

**Diagram sources**
- [start.js:1-24](file://start.js#L1-L24)
- [electron/main.js:1-120](file://electron/main.js#L1-L120)
- [backend/main_backend.py:1-59](file://backend/main_backend.py#L1-L59)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)

**Section sources**
- [backend/main_backend.py:1-59](file://backend/main_backend.py#L1-L59)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)

### Debugging Electron Processes
- Use the terminal where `npm start` was invoked to see Node and Electron logs.
- Inspect the Electron main process through Electron Developer Tools when enabled in the renderer.
- For backend debugging, modify logging in `backend/main_backend.py` or attach a debugger to the spawned backend process.
- Port selection can be controlled via `TOOLCEO_PORT`; the backend defaults to `127.0.0.1` rather than listening on all interfaces.

### Testing Conversion Engines
Conversion workflows generally follow a job-based model:

1. The frontend submits a conversion request.
2. The backend creates a job and returns a job identifier immediately.
3. A worker thread executes the engine function.
4. Progress is emitted via Server-Sent Events.
5. The frontend polls progress and downloads results when complete.

A representative flow appears in the PDF tools router, where jobs are submitted through a shared executor and handled asynchronously.

```mermaid
sequenceDiagram
    participant UI as "Frontend Tool Panel"
    participant API as "FastAPI Router"
    participant Jobs as "Job Store"
    participant Executor as "Job Executor"
    participant Engine as "Engine Function"
    
    UI->>API: Submit conversion
    API->>Jobs: Create job, return job_id
    API->>Executor: Submit background task
    Executor->>Engine: Run conversion
    Engine-->>Jobs: Update progress and result
    UI->>API: Poll /api/progress/{job_id}
    API-->>UI: SSE progress events
    UI->>API: Download result when done
```

**Diagram sources**
- [backend/routers/pdf_tools.py:98-126](file://backend/routers/pdf_tools.py#L98-L126)

**Section sources**
- [backend/routers/pdf_tools.py:1-150](file://backend/routers/pdf_tools.py#L1-L150)

## Adding a New Tool
ToolCEO follows a consistent router/engine pattern. Each tool has:

- A backend router that exposes HTTP endpoints.
- A backend engine that implements the actual conversion logic.
- Optional frontend files under `frontend/tools/<category>/<tool>/`.
- Registration in the backend application router if not already included through a grouped router.

### Step-by-Step Process

#### 1. Create the backend router
Place the router under `backend/tools/<category>/<tool>/router.py`. Define a FastAPI `APIRouter` with an appropriate prefix and tags. Return JSON responses or binary file responses depending on the operation.

Example reference:
- [backend/tools/documents/pdf_tools/encrypt/router.py](file://backend/tools/documents/pdf_tools/encrypt/router.py)

#### 2. Implement the backend engine
Place the conversion logic under `backend/tools/<category>/<tool>/engine.py`. Keep I/O minimal in routers and keep business logic in the engine. Handle input validation, error mapping, and in-memory processing where possible.

Example reference:
- [backend/tools/documents/pdf_tools/encrypt/engine.py](file://backend/tools/documents/pdf_tools/encrypt/engine.py)

#### 3. Register the router
If the tool is part of an existing grouped router, register it there. Otherwise, import and include it in `backend/main.py`.

Reference:
- [backend/main.py:133-192](file://backend/main.py#L133-L192)

#### 4. Add frontend UI
Create frontend files under `frontend/tools/<category>/<tool>/`:
- A JavaScript controller for UI behavior.
- A CSS file for styling.
- Wire the tool into the category script under `frontend/scripts/<category>.js` if needed.

#### 5. Update module manifests
If the tool requires a heavy optional engine, update:
- `modules.json` with module metadata.
- `frontend/scripts/modules.js` with UI definitions for the Modules page.
- Any tool availability checks in the frontend or backend.

References:
- [modules.json:1-29](file://modules.json#L1-L29)
- [frontend/scripts/modules.js:1-150](file://frontend/scripts/modules.js#L1-L150)

#### 6. Test the tool
- Verify the endpoint responds correctly through manual testing or API inspection.
- Confirm progress events work for long-running operations.
- Test error cases such as invalid files, unsupported formats, and missing optional modules.
- When running the backend independently, confirm it binds only to `127.0.0.1` unless modified.

**Section sources**
- [backend/tools/documents/pdf_tools/encrypt/router.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L200)
- [backend/tools/documents/pdf_tools/encrypt/engine.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L200)
- [backend/main.py:133-192](file://backend/main.py#L133-L192)
- [backend/main_backend.py:48-59](file://backend/main_backend.py#L48-L59)
- [modules.json:1-29](file://modules.json#L1-L29)
- [frontend/scripts/modules.js:1-150](file://frontend/scripts/modules.js#L1-L150)

## Testing Strategy

### Unit Tests
The repository contains example backend tests for eBook/PDF acceptance scenarios:

- [backend/tools/ebooks/utils/tests/create_test_pdf.py](file://backend/tools/ebooks/utils/tests/create_test_pdf.py)
- [backend/tools/ebooks/utils/tests/test_pdf_epub_acceptance.py](file://backend/tools/ebooks/utils/tests/test_pdf_epub_acceptance.py)

These show how to construct test fixtures and validate end-to-end conversion behavior.

**Section sources**
- [backend/tools/ebooks/utils/tests/create_test_pdf.py](file://backend/tools/ebooks/utils/tests/create_test_pdf.py)
- [backend/tools/ebooks/utils/tests/test_pdf_epub_acceptance.py](file://backend/tools/ebooks/utils/tests/test_pdf_epub_acceptance.py)

### Integration Tests
Integration testing should cover:

- Backend endpoint registration and response contracts.
- Job creation, progress updates, and completion.
- Binary download handling for converted files.
- Module availability checks and fallback behavior.
- The compiled backend entry point resolving imports through `main_backend.py`.

Recommended approach:

1. Build the backend through `npm run build:backend` or `npm run prebuild`.
2. Start the backend independently using the produced `engines/python/main_backend.exe`.
3. Send HTTP requests to `/api/*` endpoints.
4. Validate SSE progress streams.
5. Verify output file integrity and MIME types.

### Manual Testing Procedures
- Open ToolCEO and navigate to the relevant tool family.
- Drag and drop sample files into the active panel.
- Verify conversion options, progress feedback, and output location.
- Test edge cases: large files, locked PDFs, unsupported formats, and missing optional modules.
- Validate mobile transfer features where applicable.

[No sources needed since this section provides general guidance]

## Code Style and Contribution Guidelines

### Repository Conventions
The repository includes agent and skill documentation that emphasizes:

- Atomic commits using conventional formatting.
- Branch naming with prefixes such as `feat/`, `fix/`, and `phase/`.
- Phased planning and verification before implementation.
- Automated quality gates and anti-pattern audits.

While these files describe agent orchestration rather than strict team policy, they indicate the expected engineering workflow around planning, implementation, testing, and Git operations.

**Section sources**
- [AGENTS.md:1-47](file://AGENTS.md#L1-L47)

### Commit Conventions
Based on the referenced guidance:

- Use descriptive commit messages.
- Split changes into atomic commits across domains.
- Follow conventional commit prefixes when working with agent-assisted workflows.
- Use branch names that reflect feature, fix, or phase scope.

### Pull Request Process
Recommended steps:

1. Create a focused branch for a single change.
2. Ensure the backend builds and the Electron app starts.
3. Add or update tests where applicable.
4. Include manual testing evidence for UI or conversion changes.
5. Keep pull requests small and reviewable.
6. Address linting, build, and dependency issues before requesting review.

[No sources needed since this section summarizes general contribution practices]

## Troubleshooting Guide

### Dependency Conflicts

#### Symptom
Installing Python dependencies fails or the backend cannot start.

**Likely causes:**
- Wrong Python version.
- Missing virtual environment.
- Corrupted or incomplete `venv`.

**Resolution:**
- Ensure Python 3.10 or later.
- Recreate the backend virtual environment under `backend/venv`.
- Install `backend/requirements.txt` again.
- For the build script, ensure `backend/venv/Scripts/python.exe` exists; the script does not create the virtual environment automatically.

**Section sources**
- [README.md:120-160](file://README.md#L120-L160)
- [scripts/build_backend.js:1-77](file://scripts/build_backend.js#L1-L77)
- [backend/requirements.txt:1-21](file://backend/requirements.txt#L1-L21)

### Port Binding Problems

#### Symptom
Backend fails to start because the port is already in use.

**Likely causes:**
- Another ToolCEO instance is running.
- A previous backend process did not exit cleanly.
- Default port conflict.

**Resolution:**
- Kill stale Electron or backend processes.
- Change the port using `TOOLCEO_PORT`.
- Note that the backend entry point binds to `127.0.0.1`; host binding is not controlled by an environment variable in `main_backend.py`.

**Section sources**
- [backend/main_backend.py:48-59](file://backend/main_backend.py#L48-L59)

### Platform-Specific Build Failures

#### NSIS Temp Directory Errors on Windows
**Symptom:** NSIS cannot find temporary include files during Electron packaging.

**Cause:** The default TEMP/TMP location is unsuitable for the installer.

**Resolution:**
- Use `npm run build` instead of invoking `electron-builder` directly.
- `scripts/build.js` sets `TEMP` and `TMP` to the user's local temp directory on Windows.

**Section sources**
- [scripts/build.js:1-55](file://scripts/build.js#L1-L55)

#### Backend Executable Not Generated
**Symptom:** `engines/python/main_backend.exe` is missing or empty after build.

**Likely causes:**
- Missing `backend/venv/python.exe`.
- Missing PyInstaller or backend dependencies.
- Build invoked before creating or refreshing the virtual environment.

**Resolution:**
- Force a backend rebuild by setting `REBUILD_BACKEND=1`.
- Ensure `backend/venv/Scripts/python.exe` exists.
- Ensure `backend/requirements.txt` is satisfied in that virtual environment.
- Verify PyInstaller is installed in the selected Python environment.

**Section sources**
- [scripts/build_backend.js:1-77](file://scripts/build_backend.js#L1-L77)

#### Spec File Removed
**Symptom:** Build fails looking for `backend/main_backend.spec`.

**Likely causes:**
- Documentation still expects a separate `.spec` file.

**Resolution:**
- Remove references to `backend/main_backend.spec`; the build now invokes PyInstaller directly on `backend/main_backend.py`.
- If customizing collected modules, modify `scripts/build_backend.js` instead of editing a spec file.

**Section sources**
- [scripts/build_backend.js:1-77](file://scripts/build_backend.js#L1-L77)

#### Stale Build State or Database Locks
**Symptom:** Old module states, history data, or locked database files interfere with development.

**Resolution:**
- Run `npm run prebuild` to reset module states and regenerate build metadata.
- Close any running ToolCEO instances before deleting database files.
- Allow the prebuild script to attempt SQL wiping before unlinking files.

**Section sources**
- [scripts/prebuild.js:1-200](file://scripts/prebuild.js#L1-L200)
- [modules.json:1-29](file://modules.json#L1-L29)

#### No Electron Icon Branding in Development
**Symptom:** Taskbar shows the default Electron icon instead of ToolCEO's icon during development.

**Resolution:**
- The current development launcher simply spawns Electron without branding the executable.
- Icon branding through `rcedit` is no longer part of `start.js`.
- Distribution packaging may handle asset inclusion through `package.json.extraResources`.

**Section sources**
- [start.js:1-24](file://start.js#L1-L24)

## Conclusion
ToolCEO's development model separates concerns clearly: Electron owns the desktop shell, the renderer owns the UI, and the local FastAPI backend owns conversion logic. New contributors should begin with the documented prerequisites, install both Node.js and Python dependencies, run `npm start` for development, and use the provided scripts for building and packaging.

The backend lifecycle now begins from `backend/main_backend.py`, which bundles the FastAPI application and starts Uvicorn bound to `127.0.0.1`. The backend is compiled by `scripts/build_backend.js`, which works directly against `main_backend.py` rather than a separate PyInstaller spec file. Contributors maintaining the backend build should edit `scripts/build_backend.js` when collecting additional modules or hidden imports.

When adding new tools, follow the established router/engine pattern, keep backend routes lightweight, implement conversion logic in engines, wire frontend panels into the appropriate category, and update module manifests only when heavy optional engines are involved. Testing should combine unit tests for isolated logic, integration tests for backend workflows, and manual testing for end-user experience.

For persistent issues, inspect the build scripts, backend runtime configuration, and platform-specific packaging behavior. The repository's scripts and specifications are designed to reduce friction by automating backend packaging, icon generation, module state resets, and Electron distribution artifact creation.

[No sources needed since this section summarizes without analyzing specific files]