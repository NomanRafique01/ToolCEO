# Technical Architecture

<cite>
**Referenced Files in This Document**   
- [package.json](file://package.json)
- [start.js](file://start.js)
- [electron/main.js](file://electron/main.js)
- [electron/preload.js](file://electron/preload.js)
- [electron/database.js](file://electron/database.js)
- [backend/main.py](file://backend/main.py)
- [backend/main_backend.py](file://backend/main_backend.py)
- [backend/jobs.py](file://backend/jobs.py)
- [backend/job_executor.py](file://backend/job_executor.py)
- [backend/routers/sse_progress.py](file://backend/routers/sse_progress.py)
- [backend/tools/documents/pdf_tools/extractor/router.py](file://backend/tools/documents/pdf_tools/extractor/router.py)
- [backend/tools/documents/pdf_tools/compressor/router.py](file://backend/tools/documents/pdf_tools/compressor/router.py)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Troubleshooting Guide](#troubleshooting-guide)
9. [Conclusion](#conclusion)

## Introduction
ToolCEO is a hybrid desktop application that separates user interface and system integration from heavy computational work:

- **Electron main process**: owns the operating system, file association, window lifecycle, native dialogs, local SQLite history database, and secure IPC surface for the renderer.
- **Renderer process**: runs the web-based UI, communicates with Electron through a restricted preload API, and calls the Python backend over HTTP.
- **Python FastAPI backend**: runs as a separate child process and hosts the tool routers, job registry, background executor, and progress download endpoints.

This architecture keeps CPU-heavy PDF, image, document, archive, and ebook operations out of the JavaScript event loop while preserving responsive UI updates through asynchronous jobs and Server-Sent Events.

## Project Structure
The repository follows a clear multi-layer structure:

| Layer | Directory | Responsibility |
|---|---|---|
| Package manifest | `package.json` | Declares Electron entry point, dependencies, build configuration, and packaging resources |
| App launcher | `start.js` | Launches Electron and injects environment variables |
| Desktop shell | `electron/` | Main process, preload bridge, and SQLite history |
| Web UI | `frontend/` | HTML, CSS, and browser-side tool scripts |
| Backend service | `backend/` | FastAPI app, routers, tools, job registry, and executor |
| Build and platform helpers | `scripts/`, `assets/` | Icons, installer scripts, and platform-specific setup |

```mermaid
graph TB
  subgraph "Desktop Process"
    EMain["electron/main.js"]
    EPreload["electron/preload.js"]
    EDB["electron/database.js"]
  end

  subgraph "Browser Renderer"
    FMain["frontend/scripts/main.js"]
    FUI["Tool UI Scripts"]
  end

  subgraph "Python Backend"
    BApp["backend/main.py"]
    BRouterSSE["backend/routers/sse_progress.py"]
    BJobs["backend/jobs.py"]
    BExecutor["backend/job_executor.py"]
    BTech["tool router engines"]
  end

  EMain --> EPreload
  EPreload --> FUI
  FMain --> FUI
  FUI -->|"HTTP /api/*"| BApp
  BApp --> BRouterSSE
  BApp --> BTech
  BTech --> BJobs
  BTech --> BExecutor
  FUI -->|"IPC via preload"| EMain
  EMain --> EDB
```

**Diagram sources**
- [package.json:1-108](file://package.json#L1-L108)
- [start.js:1-50](file://start.js#L1-L50)
- [electron/main.js:1-200](file://electron/main.js#L1-L200)
- [electron/preload.js:1-170](file://electron/preload.js#L1-L170)
- [electron/database.js:1-172](file://electron/database.js#L1-L172)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [backend/jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [package.json:1-108](file://package.json#L1-L108)
- [start.js:1-50](file://start.js#L1-L50)

## Core Components
ToolCEO’s runtime consists of six core components:

| Component | File | Purpose |
|---|---|---|
| Electron main process | `electron/main.js` | Window management, single-instance lock, file associations, native dialogs, subprocess control, and IPC handlers |
| Preload bridge | `electron/preload.js` | Allowlisted IPC and environment constants such as backend URL and port |
| Local history database | `electron/database.js` | SQLite conversion history with WAL mode |
| FastAPI application | `backend/main.py` | CORS middleware, health endpoint, and router registration |
| Background job registry | `backend/jobs.py` | Thread-safe in-memory job state, cancellation, and smooth progress tweening |
| Job executor | `backend/job_executor.py` | Fixed-size thread pool for long-running tool logic |
| Progress and download API | `backend/routers/sse_progress.py` | SSE streaming, cancellation, and result download |
| Tool routers | `backend/tools/*/router.py` | Per-tool HTTP contracts and validation |
| Tool engines | `backend/tools/*/engine.py` | Per-tool business logic and file processing |

**Section sources**
- [electron/main.js:1-200](file://electron/main.js#L1-L200)
- [electron/preload.js:1-170](file://electron/preload.js#L1-L170)
- [electron/database.js:1-172](file://electron/database.js#L1-L172)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Architecture Overview
ToolCEO uses three cooperating processes:

1. **Electron main process** starts on launch, optionally spawns or connects to the Python backend, owns OS-level features, and exposes a minimal renderer API.
2. **Renderer process** renders the web UI, manages user interactions, and calls backend APIs using the configured localhost address.
3. **Python FastAPI backend** runs independently, hosts tool routers, executes jobs in a bounded thread pool, and streams progress through SSE.

```mermaid
sequenceDiagram
  participant User as "User"
  participant Renderer as "Renderer UI"
  participant Preload as "Preload Bridge"
  participant Main as "Electron Main"
  participant DB as "SQLite History"
  participant Backend as "FastAPI Backend"
  participant Executor as "Job Thread Pool"
  participant Engine as "Tool Engine"

  User->>Renderer: "Start conversion"
  Renderer->>Backend: "POST /api/tool/submit"
  Backend->>Executor: "Submit background job"
  Executor->>Engine: "Run tool logic"
  Engine->>Backend: "Update job progress"
  Backend-->>Renderer: "SSE progress events"
  Engine-->>Backend: "Return output bytes"
  Backend-->>Renderer: "Download finished result"
  Renderer->>Preload: "Save file or open folder"
  Preload->>Main: "IPC dialog or shell call"
  Main->>DB: "Record conversion history"
  Main-->>Renderer: "History updated"
```

**Diagram sources**
- [electron/preload.js:1-170](file://electron/preload.js#L1-L170)
- [electron/database.js:1-172](file://electron/database.js#L1-L172)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [backend/jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

### Separation of Concerns
- **Electron owns desktop integration**: file associations, `.tceo` vault handling, single-instance behavior, native dialogs, firewall prompts, QR generation, clipboard access, and shell operations.
- **Renderer owns presentation**: navigation, drop zones, previews, status UI, search, and module download/install UX.
- **Python owns computation**: format parsing, compression, conversion, encryption, extraction, and archive operations using native libraries.
- **Local persistence is isolated**: conversion history lives in Electron’s SQLite database; backend job state is intentionally in-memory.

**Section sources**
- [electron/main.js:1-200](file://electron/main.js#L1-L200)
- [electron/preload.js:1-170](file://electron/preload.js#L1-L170)
- [electron/database.js:1-172](file://electron/database.js#L1-L172)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)

## Detailed Component Analysis

### Electron Main Process
The main process initializes the Electron application, enforces single-instance locking, handles `.tceo` file association across platforms, captures cold-start and second-instance paths, and bridges renderer requests into native operations. It also owns the backend process lifecycle and provides IPC handlers for saving files, opening folders, generating QR codes, and managing modules.

Key responsibilities:
- Single-instance lock and second-instance routing
- `.tceo` file path extraction from command-line arguments
- macOS `open-file` event handling
- Native dialog and shell integration
- Renderer IPC allowlisting through preload
- Optional backend process coordination

```mermaid
flowchart TD
  Start["Application startup"] --> Lock["Request single-instance lock"]
  Lock --> IsLocked{"Lock acquired?"}
  IsLocked -->|No| Quit["Quit ghost instance"]
  IsLocked -->|Yes| ParseArgs["Parse argv for .tceo path"]
  ParseArgs --> Events["Register OS and Electron events"]
  Events --> Ready["Create main window"]
  Ready --> IPC["Expose IPC channels"]
  IPC --> FileOpen["Handle .tceo file open"]
  FileOpen --> NativeOps["Native dialogs, shell, backend calls"]
```

**Diagram sources**
- [electron/main.js:1-200](file://electron/main.js#L1-L200)

**Section sources**
- [electron/main.js:1-200](file://electron/main.js#L1-L200)

### Preload Bridge and Renderer Contract
The preload script defines the public surface exposed to the renderer. It does not expose Node APIs directly. Instead, it wraps IPC channels under `toolceo`, `electronAPI`, and `toolceoConfig`.

Important contract details:
- `toolceo`: file reading, clipboard access, QR generation, network IP retrieval, firewall access, vault file subscription, and app-close handshake.
- `electronAPI`: module download and install lifecycle, history database operations, and shell helpers.
- `toolceoConfig.backendUrl`: defaults to `http://127.0.0.1:8765`.
- All renderer-to-main communication goes through explicit channel names.

```mermaid
classDiagram
  class Preload {
    +exposeInMainWorld("toolceo")
    +exposeInMainWorld("electronAPI")
    +exposeInMainWorld("toolceoConfig")
  }

  class ToolceApi {
    +invoke(channel, ...args)
    +saveToDownloads(filename, base64Data)
    +saveFileAs(filename, base64Data, meta)
    +selectDirectory(options)
    +openPath(filePath)
    +openExternal(url)
    +readLocalFile(filePath)
    +generateQrCode(text, options)
    +getNetworkIp()
    +requestFirewallAccess()
  }

  class ElectronApi {
    +readModulesJson()
    +writeModulesJson(moduleId, status)
    +startModuleDownload(params)
    +cancelModuleDownload()
    +resumeModuleDownload()
    +startModuleInstall(params)
    +onModuleDownloadProgress(cb)
    +onModuleInstallComplete(cb)
    +addConversion(data)
    +getAllConversions()
  }

  class Config {
    +backendPort: number
    +backendUrl: string
  }

  Preload --> ToolceApi : "exposes"
  Preload --> ElectronApi : "exposes"
  Preload --> Config : "exports"
```

**Diagram sources**
- [electron/preload.js:1-170](file://electron/preload.js#L1-L170)

**Section sources**
- [electron/preload.js:1-170](file://electron/preload.js#L1-L170)

### Local SQLite Database Layer
The Electron history database stores conversion records locally using `better-sqlite3`. It enables WAL mode to improve concurrent read performance and avoids blocking writes during reads.

Database characteristics:
- Path: `<userData>/toolceo_history.db`
- Table: `conversions`
- Fields include original and output filenames, formats, output path, size, category, timestamp, status, and error message.
- Index: `idx_conversions_converted_at` for recent-first queries.
- Operations: add, query, delete, clear, close, and delete-with-WAL-shm cleanup.

```mermaid
erDiagram
  CONVERSIONS {
    integer id PK
    text original_filename
    text input_format
    text output_filename
    text output_format
    text output_path
    integer file_size_bytes
    text category
    datetime converted_at
    text status
    text error_message
  }
```

**Diagram sources**
- [electron/database.js:1-172](file://electron/database.js#L1-L172)

**Section sources**
- [electron/database.js:1-172](file://electron/database.js#L1-L172)

### FastAPI Application and Router Registry
The FastAPI application centralizes cross-origin request handling, health checking, exception filtering for common Windows socket disconnects, and router registration. Each tool family registers its own router under `/api`, keeping routes modular.

Design highlights:
- CORS allows all origins for development convenience.
- Health endpoint returns capability markers used by the desktop client.
- Tool routers are imported and included by feature group rather than one monolithic controller.
- Shared progress and download endpoints live in their own router.

**Section sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)

### Job Management System
The job system is an in-memory, thread-safe registry used by all backend tools.

State model:
- States: pending, running, done, error.
- Progress: integer percentage from 0 to 100.
- Result: optional output bytes returned by the download endpoint.
- Metadata: filename, media type, destination directory, and optional compression statistics.
- Cancellation: uses a threading event so long-running tools can check `is_cancelled`.

Concurrency model:
- A global `RLock` protects all mutations and snapshots.
- A daemon monitor thread increments visible progress for long native phases that do not emit granular updates.
- A `smooth_progress` context manager creates a background tick thread that increments progress at intervals until completion or cancellation.

```mermaid
stateDiagram-v2
  [*] --> Pending
  Pending --> Running : "create_job + set_progress"
  Running --> Running : "set_progress"
  Running --> Done : "set_done"
  Running --> Error : "set_error or cancel_job"
  Error --> Error : "cancelled flag set"
  Done --> [*]
```

**Diagram sources**
- [backend/jobs.py:1-225](file://backend/jobs.py#L1-L225)

**Section sources**
- [backend/jobs.py:1-225](file://backend/jobs.py#L1-L225)

### Background Execution Model
Long-running tool functions run through a shared `ThreadPoolExecutor`. The worker count is computed from available CPUs but constrained to a small bounded range. Tools can configure parallelism through `TOOLCEO_MAX_PARALLEL_JOBS`.

Execution pattern:
1. Request handler validates input.
2. Handler creates a job and submits a wrapper function to the executor.
3. Wrapper updates progress and calls the engine.
4. On success, the wrapper sets the final result and metadata.
5. On failure, the wrapper records an error state.

```mermaid
flowchart TD
  Submit["Router receives request"] --> Validate["Validate form and file"]
  Validate --> CreateJob["Create in-memory job"]
  CreateJob --> SubmitPool["Submit to ThreadPoolExecutor"]
  SubmitPool --> RunWrapper["Background wrapper function"]
  RunWrapper --> UpdateProgress["Update progress"]
  UpdateProgress --> CallEngine["Call tool engine"]
  CallEngine --> Success{"Success?"}
  Success -->|Yes| SetDone["Set result and metadata"]
  Success -->|No| SetError["Set error state"]
  SetDone --> End["Client downloads via /download/{job_id}"]
  SetError --> End
```

**Diagram sources**
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/tools/documents/pdf_tools/compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [backend/tools/documents/pdf_tools/extractor/router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)

**Section sources**
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

### Router and Engine Pattern
Each tool follows a consistent split:

| Layer | File pattern | Responsibility |
|---|---|---|
| Router | `tools/<family>/<tool>/router.py` | HTTP route definition, parameter validation, upload handling, job submission, and JSON responses |
| Engine | `tools/<family>/<tool>/engine.py` | Pure business logic: parsing, transformation, compression, extraction, encryption, and output assembly |
| Shared infrastructure | `jobs.py`, `job_executor.py`, `sse_progress.py` | Job state, thread execution, progress streaming, and download delivery |

Example flows:

#### PDF Compressor
- `POST /api/pdf/compressor/info` returns page count, file size, and thumbnail.
- `POST /api/pdf/compressor/compress` submits a background job and returns `job_id`.
- The compressor engine applies structural compression and optional JPEG re-encoding.

#### PDF Image Extractor
- `POST /api/pdf/extractor/info` validates the PDF and returns preview information.
- `POST /api/pdf/extractor/extract` submits a background job that produces a ZIP of extracted images.
- Special `NO_IMAGES:` error messages allow the frontend to show informational feedback instead of red errors.

```mermaid
sequenceDiagram
  participant Frontend as "Frontend Tool Script"
  participant Router as "Tool Router"
  participant Executor as "ThreadPoolExecutor"
  participant Engine as "Tool Engine"
  participant Registry as "Job Registry"
  participant SSE as "Progress Download Router"

  Frontend->>Router: "Submit conversion"
  Router->>Registry: "create_job()"
  Router->>Executor: "submit(_run_job)"
  Executor->>Engine: "Execute business logic"
  Engine->>Registry: "set_progress(...)"
  Registry-->>SSE: "get_job_snapshot()"
  SSE-->>Frontend: "Stream progress"
  Engine-->>Registry: "set_done(result, filename, media_type)"
  SSE-->>Frontend: "Final state with filename"
  Frontend->>SSE: "GET /api/download/{job_id}"
  SSE-->>Frontend: "Binary result"
```

**Diagram sources**
- [backend/tools/documents/pdf_tools/compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [backend/tools/documents/pdf_tools/extractor/router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [backend/jobs.py:1-225](file://backend/jobs.py#L1-L225)

**Section sources**
- [backend/tools/documents/pdf_tools/compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [backend/tools/documents/pdf_tools/extractor/router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)

### Backend Startup and Process Lifecycle
The backend entry point supports both frozen and normal Python environments, fixes Windows asyncio connection-loss exceptions, reads the port from environment variables or CLI arguments, and starts Uvicorn.

Startup flow:
1. Resolve `sys.path` for frozen builds.
2. Patch Windows Proactor transport connection loss.
3. Import the FastAPI application.
4. Determine host and port.
5. Run the server.

```mermaid
flowchart TD
  Entry["main_backend.py"] --> PathFix["Adjust sys.path for PyInstaller"]
  PathFix --> WinFix["Patch Windows asyncio connection loss"]
  WinFix --> ImportApp["Import FastAPI app"]
  ImportApp --> ReadEnv["Read TOOLCEO_HOST and TOOLCEO_PORT"]
  ReadEnv --> RunUvicorn["uvicorn.run(app, host, port)"]
```

**Diagram sources**
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

**Section sources**
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

## Dependency Analysis
ToolCEO has clear process and module boundaries:

```mermaid
graph LR
  Pkg["package.json"] --> Launcher["start.js"]
  Launcher --> Electron["electron/main.js"]
  Electron --> Preload["electron/preload.js"]
  Preload --> Renderer["Renderer UI"]
  Renderer --> Backend["backend/main.py"]
  Backend --> Routers["Tool routers"]
  Routers --> Jobs["backend/jobs.py"]
  Routers --> Executor["backend/job_executor.py"]
  Routers --> Engines["Tool engines"]
  Electron --> Db["electron/database.js"]
```

**Diagram sources**
- [package.json:1-108](file://package.json#L1-L108)
- [start.js:1-50](file://start.js#L1-L50)
- [electron/main.js:1-200](file://electron/main.js#L1-L200)
- [electron/preload.js:1-170](file://electron/preload.js#L1-L170)
- [electron/database.js:1-172](file://electron/database.js#L1-L172)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

Coupling observations:
- The renderer depends only on the preload bridge and the backend HTTP API.
- Tool routers depend on shared job and executor modules, reducing duplication.
- Tool engines are the most tightly coupled layer because they implement format-specific logic.
- Electron and backend have no direct import relationship; they communicate through IPC and HTTP.

**Section sources**
- [package.json:1-108](file://package.json#L1-L108)
- [backend/main.py:1-199](file://backend/main.py#L1-L199)

## Performance Considerations
- **Bounded concurrency**: The job executor caps worker threads to avoid unbounded fanout. Default sizing balances responsiveness with throughput.
- **Non-blocking UI**: Long-running tasks run in Python threads, preventing renderer freezes.
- **Progress smoothing**: The monitor thread and `smooth_progress` context manager keep progress visible even when native libraries do not report fine-grained milestones.
- **WAL-mode SQLite**: Reduces read/write contention for conversion history.
- **Memory-sensitive outputs**: Large binary results are kept in memory until downloaded; this simplifies the download race but increases peak memory use for large archives or batch conversions.
- **CORS and health checks**: Development-friendly CORS settings should be tightened before production exposure. The health endpoint includes a capability marker that can help clients detect stale backends.

Recommendations:
- Stream very large outputs where possible instead of holding complete result bytes in memory.
- Add job TTL and garbage collection for completed jobs to prevent unbounded growth of the in-memory registry.
- Rate-limit SSE connections per process if multiple heavy tools are launched concurrently.
- Pin backend port and bind to `127.0.0.1` in production to avoid exposing the internal API.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Backend Connectivity
Symptoms:
- Renderer cannot reach the backend.
- Port conflicts with another ToolCEO process.

Checks:
- Confirm `toolceoConfig.backendUrl` matches the running backend.
- Check `TOOLCEO_PORT` and `TOOLCEO_HOST`.
- Use the backend root and health endpoints to verify availability.

Relevant implementation:
- Backend default port and host resolution.
- Health endpoint returning capability data.

**Section sources**
- [electron/preload.js:150-170](file://electron/preload.js#L150-L170)
- [backend/main_backend.py:40-68](file://backend/main_backend.py#L40-L68)
- [backend/main.py:140-170](file://backend/main.py#L140-L170)

### Job Not Found or Stalled
Symptoms:
- SSE stream reports “Job not found”.
- Progress appears stuck.

Checks:
- Verify the job ID from the initial submit response.
- Inspect job state and error fields.
- Ensure the tool engine called `set_progress` or `set_done`.
- Confirm cancellation did not move the job to an error state.

Relevant implementation:
- SSE event generator and missing-job handling.
- In-memory registry snapshot and monitor thread.

**Section sources**
- [backend/routers/sse_progress.py:20-80](file://backend/routers/sse_progress.py#L20-L80)
- [backend/jobs.py:40-120](file://backend/jobs.py#L40-L120)

### Download Failures
Symptoms:
- Browser returns a generic download error.
- Filename contains unexpected characters.

Checks:
- Confirm job state is `done`.
- Inspect `media_type` and `filename`.
- Review Content-Disposition fallback behavior for non-ASCII filenames.

Relevant implementation:
- Download endpoint waits briefly for finishing jobs.
- Safe filename encoding and fallback extensions.

**Section sources**
- [backend/routers/sse_progress.py:82-128](file://backend/routers/sse_progress.py#L82-L128)

### Electron IPC Issues
Symptoms:
- Renderer cannot save files or open folders.
- Module download or history events are missing.

Checks:
- Verify preload bridge exposes the expected method.
- Confirm the corresponding IPC channel exists in the main process.
- Check that subscription callbacks are properly removed on teardown.

Relevant implementation:
- Preload API surface for file, shell, module, and history operations.

**Section sources**
- [electron/preload.js:1-170](file://electron/preload.js#L1-L170)

### Database Errors
Symptoms:
- Conversion history fails to insert or clear.
- Database file deletion leaves residual WAL files.

Checks:
- Ensure the database is initialized before use.
- Validate inserted field values.
- Confirm WAL and SHM files are cleaned up after deletion.

Relevant implementation:
- Initialization, prepared statements, vacuum, and WAL/shm cleanup.

**Section sources**
- [electron/database.js:1-172](file://electron/database.js#L1-L172)

## Conclusion
ToolCEO’s architecture cleanly separates concerns across three layers:

- **Electron** provides desktop integration, secure IPC, and local persistence.
- **The renderer** delivers the interactive UI without performing heavy computations.
- **The Python backend** isolates CPU-intensive work behind structured HTTP interfaces.

The router/engine pattern makes each tool self-contained and testable. The thread-safe job registry, bounded executor, and SSE progress pipeline provide a predictable contract for long-running operations. For future scalability, the design can evolve toward streamed outputs, persistent job storage, stricter backend binding, and controlled resource limits while preserving the current separation between desktop shell and computational backend.