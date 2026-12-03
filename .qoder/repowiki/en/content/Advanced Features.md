# Advanced Features

<cite>
**Referenced Files in This Document**
- [main_backend.py](file://backend/main_backend.py)
- [sse_progress.py](file://backend/routers/sse_progress.py)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
- [platform_tools.py](file://backend/platform_tools.py)
- [vault_engine.py](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py)
- [main.js](file://electron/main.js)
- [preload.js](file://electron/preload.js)
- [database.js](file://electron/database.js)
- [vaultFileHandler.js](file://frontend/scripts/vaultFileHandler.js)
- [toolstate.js](file://frontend/scripts/toolstate.js)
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
This document explains ToolCEO's advanced and power-user features, focusing on:

- Real-time progress tracking through Server-Sent Events.
- Secure local vault handling for `.tceo` files.
- Platform detection, file associations, system dialogs, and shortcut management.
- Tool state persistence and background job coordination.
- Batch processing optimization techniques, memory management strategies, and performance tuning.
- Debugging capabilities, logging levels, and diagnostic information gathering.
- Enterprise deployment considerations, security hardening options, and integration with existing IT infrastructure.

ToolCEO is a desktop application that runs a single local FastAPI backend behind an Electron frontend. Processing stays on the user's machine; there are no remote tool servers by default. The build targets Windows NSIS packages and AppX manifests, while platform utilities also support macOS and Linux registration workflows.

All remaining tools route to the shared local backend at `http://127.0.0.1:8765`. The mobile transfer feature has been removed; the current architecture contains no mobile-upload routers, mobile session scripts, or separate phone-transfer server entry point.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)
- [package.json:1-30](file://package.json#L1-L30)

## Project Structure
The advanced feature surface spans four layers:

| Layer | Responsibility | Key files |
|---|---|---|
| Frontend UI | Tool panels, drag-and-drop, notifications, SSE consumers, vault unlock UI | `frontend/scripts/*.js`, `frontend/tools/**/*.js` |
| Electron shell | Single-instance lock, OS integration, IPC bridge, SQLite history, shortcuts | `electron/main.js`, `electron/preload.js`, `electron/database.js` |
| Backend API | FastAPI routers, job registry, thread pool, SSE streaming, download endpoint, Vault format engine | `backend/main.py`, `backend/routers/*.py`, `backend/jobs.py`, `backend/job_executor.py`, `backend/tools/.../vault_engine.py` |
| Host bootstrap and platform tools | Uvicorn launch loopback server, silent subprocess monkey patching, external binary discovery | `backend/main_backend.py`, `backend/platform_tools.py` |

```mermaid
graph TB
  UI["Frontend tool panels<br/>SSE consumer, vault UI"] --> Preload["Electron preload<br/>contextBridge API"]
  Preload --> Main["Electron main process<br/>OS integration, IPC, shortcuts"]
  Main --> Bootstrap["Backend bootstrap<br/>Uvicorn + port 8765"]
  Bootstrap --> Backend["FastAPI backend<br/>routers, jobs, executor"]
  Backend --> Jobs["In-memory job registry<br/>progress monitor"]
  Backend --> Engines["PDF, archive, vault engines"]
  Main --> History["SQLite conversion history<br/>WAL mode"]
```

**Diagram sources**
- [main_backend.py:1-59](file://backend/main_backend.py#L1-L59)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [main.js:1-200](file://electron/main.js#L1-L200)
- [preload.js:1-170](file://electron/preload.js#L1-L170)
- [database.js:1-172](file://electron/database.js#L1-L172)

**Section sources**
- [main_backend.py:1-59](file://backend/main_backend.py#L1-L59)
- [main.js:1-200](file://electron/main.js#L1-L200)
- [preload.js:1-170](file://electron/preload.js#L1-L170)
- [database.js:1-172](file://electron/database.js#L1-L172)

## Core Components
- **Local backend bootstrap**: `backend/main_backend.py` configures Python path resolution, applies a Windows asyncio transport fix, ensures silent subprocess creation, imports the FastAPI application, and launches Uvicorn on loopback `127.0.0.1:8765` unless overridden by `TOOLCEO_PORT`.
- **Server-Sent Events progress stream**: `/api/progress/{job_id}` streams job state and percentage until completion, error, or job removal.
- **Job result download**: `/api/download/{job_id}` returns bytes with a safe `Content-Disposition` header and built-in waiting for finalization.
- **Cancel endpoint**: `/api/cancel/{job_id}` calls cancellation logic and marks the job cancelled with an error state.
- **In-memory job registry**: Central `jobs.py` tracks pending, running, done, and error states with cancellation support and a background progress monitor.
- **Thread pool executor**: `ThreadPoolExecutor` runs heavy tools without blocking the event loop.
- **Vault engine**: Custom `.tceo` container format using PBKDF2, AES-256-CBC, zlib compression, noise interleaving, and SHA-256 integrity checks.
- **Platform tools**: Cross-platform subprocess hiding, external binary discovery, installation guidance, and module hints for Ghostscript, LibreOffice, Pandoc, and Tesseract.
- **Electron OS integration**: `.tceo` file association, single-instance routing, macOS `open-file`, Windows Squirrel shortcuts, Linux MIME/desktop registration.
- **IPC bridge**: Minimal allowlisted API surface from renderer to main process for secure operations.
- **Conversion history database**: Local SQLite database with WAL mode for fast concurrent reads/writes.

**Section sources**
- [main_backend.py:1-59](file://backend/main_backend.py#L1-L59)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [vault_engine.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L200)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)
- [main.js:1-200](file://electron/main.js#L1-L200)
- [preload.js:1-170](file://electron/preload.js#L1-L170)
- [database.js:1-172](file://electron/database.js#L1-L172)

## Architecture Overview
The end-to-end workflow for a long-running tool operation uses one local FastAPI backend instead of multiple isolated tool servers:

```mermaid
sequenceDiagram
    participant User as "User"
    participant Frontend as "Frontend Tool Panel"
    participant Backend as "FastAPI Router"
    participant Executor as "ThreadPoolExecutor"
    participant JobStore as "jobs.py Registry"
    participant SSE as "SSE Progress Stream"
    participant Download as "Download Endpoint"

    User->>Frontend: "Submit batch or single file"
    Frontend->>Backend: "POST /api/{tool} (upload + options)"
    Backend->>JobStore: "create_job()"
    Backend->>Executor: "submit(fn, job_id, filename, media_type)"
    Backend-->>Frontend: "202 Accepted {job_id}"

    Note over Executor,JobStore: "Background thread runs tool work"
    Executor->>JobStore: "set_progress(pct)"
    Executor->>JobStore: "set_done(result, filename, media_type)"

    Frontend->>SSE: "GET /api/progress/{job_id}"
    SSE-->>Frontend: "stream {state, progress, filename, media_type}"

    Frontend->>Download: "GET /api/download/{job_id}"
    Download-->>Frontend: "bytes + Content-Disposition"
    Frontend-->>User: "Show completed result"
```

**Diagram sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Detailed Component Analysis

### Local Backend Entry Point and Loopback Binding
The host bootstrap file is now `backend/main_backend.py`. On import it performs several initialization steps before launching the server:

1. Resolve the base directory and insert it into `sys.path` so relative imports resolve correctly.
2. Handle PyInstaller unpacked temporary directories when frozen.
3. On Windows versions affected by Python issue 10054, replace `asyncio`'s `_ProactorBasePipeTransport._call_connection_lost` with a safer implementation that handles socket shutdown failures during SSE client disconnects.
4. Import `platform_tools.ensure_silent_subprocess` and call it once at startup.
5. Import the FastAPI application from `main.py`.
6. Start Uvicorn bound to `host="127.0.0.1"` using the `TOOLCEO_PORT` environment variable, defaulting to port `8765`.

This replaces the former standalone backend spec entry points and centralizes all tool routes in one process. Security implications include binding only to the loopback interface by default and avoiding automatic internet-facing exposure.

```mermaid
flowchart TD
  Start(["Launch backend/main_backend.py"]) --> InitPath["Resolve base dir and add to sys.path"]
  InitPath --> FrozenCheck{"Frozen bundle?"}
  FrozenCheck -->|Yes| FixMEIPASS["Add _MEIPASS to sys.path"]
  FrozenCheck -->|No| PatchAsyncio{"Windows Python asyncio bug?"}
  FixMEIPASS --> PatchAsyncio
  PatchAsyncio -->|Yes| ApplyFix["Patch _ProactorBasePipeTransport"]
  PatchAsyncio -->|No| SilentSubprocess["Call ensure_silent_subprocess()"]
  ApplyFix --> SilentSubprocess
  SilentSubprocess --> ImportApp["import main.app"]
  ImportApp --> RunUvicorn["uvicorn.run(host=127.0.0.1, port=8765)"]
```

**Diagram sources**
- [main_backend.py:1-59](file://backend/main_backend.py#L1-L59)

**Section sources**
- [main_backend.py:1-59](file://backend/main_backend.py#L1-L59)

### Real-Time Progress Tracking via Server-Sent Events
The SSE router provides three primary endpoints:

| Endpoint | Purpose | Behavior |
|---|---|---|
| `GET /api/progress/{job_id}` | Streams live updates | Repeatedly polls the job store until terminal state, yielding JSON payloads including `state`, `progress`, `filename`, `media_type`, and optional stats such as `original_size`, `compressed_size`, `saved_percent`, and `destination_dir`. |
| `POST /api/cancel/{job_id}` | Cancels a running job | Calls `cancel_job` and `set_cancelled`, then returns whether cancellation occurred. |
| `GET /api/download/{job_id}` | Downloads finished output | Waits up to 10 seconds if the job exists but has not yet reached `done`, then returns raw bytes with a safe `Content-Disposition` header. |

Key implementation details:
- The SSE generator yields `text/event-stream` frames with `Cache-Control: no-cache` and `X-Accel-Buffering: no` headers to avoid reverse-proxy buffering.
- Missing jobs emit `{state: "error", error: "Job not found", progress: 0}` and close immediately.
- Error jobs attach an explicit `error` message.
- The cancel endpoint requires synchronous access to job mutation functions imported from `jobs`.
- The download endpoint normalizes filenames and selects appropriate extensions when none exist.
- Nonexistent or unfinished jobs return HTTP 404; unexpected exceptions become HTTP 500 responses.
- All paths except SSE use direct function imports rather than an async router dependency cycle.

```mermaid
flowchart TD
  Start(["GET /api/progress/{job_id}"]) --> Loop["Loop until terminal state"]
  Loop --> Snapshot["get_job_snapshot(job_id)"]
  Snapshot --> Found{"Job found?"}
  Found -->|No| ErrorEvent["Emit 'error' event<br/>and close stream"]
  Found -->|Yes| BuildPayload["Build payload:<br/>state, progress,<br/>filename, media_type,<br/>optional stats"]
  BuildPayload --> Emit["Emit SSE data frame"]
  Emit --> Terminal{"State is 'done' or 'error'?"}
  Terminal -->|Yes| CloseStream["Close stream"]
  Terminal -->|No| Wait["Sleep ~0.25s"]
  Wait --> Loop
  ErrorEvent --> End(["End"])
  CloseStream --> End
```

**Diagram sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

**Section sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

### Vault File Handler and Secure Local Storage
The `.tceo` vault is a high-security local container designed to permanently lock PDFs. It is not merely password protection; it scrambles the PDF header, interleaves deterministic noise, compresses the payload, encrypts it, and appends a checksum.

Vault container layout:
- Magic header identifying the format.
- Version byte.
- Salt and IV for key derivation and encryption.
- Optional encrypted hint data.
- Noise seed.
- Encrypted payload length and payload.
- SHA-256 checksum over preceding bytes.

Encryption flow:
1. Validate and sanitize the input PDF.
2. Scramble the PDF header signature.
3. Interleave random noise bytes using a seeded RNG.
4. Compress with zlib level 9.
5. Derive a key using PBKDF2 with a configurable iteration count.
6. Encrypt with AES-256-CBC and PKCS7 padding.
7. Assemble the header and compute a checksum.

Decryption flow:
1. Verify minimum size and magic header.
2. Compute and compare the checksum before revealing tampering details.
3. Parse version, salt, IV, hint data, noise seed, and payload length.
4. Derive the key and decrypt the payload.
5. Decompress, remove noise, restore the original PDF header, and validate.

Security properties:
- Tampered containers do not leak internal structure differences during decryption failures.
- Password hints are separately encrypted.
- Checksum verification prevents silent corruption.

```mermaid
flowchart TD
  Input["Input .tceo bytes"] --> CheckMagic["Verify magic header and minimum size"]
  CheckMagic --> Checksum["Compute checksum over header+payload"]
  Checksum --> ValidChecksum{"Checksum valid?"}
  ValidChecksum -->|No| WrongPassword["Raise wrong_password error"]
  ValidChecksum -->|Yes| Parse["Parse version, salt, IV, hint, noise seed, payload length"]
  Parse --> DeriveKey["Derive key with PBKDF2(password, salt)"]
  DeriveKey --> Decrypt["AES-256-CBC decrypt payload"]
  Decrypt --> Decompress["zlib decompress"]
  Decompress --> RemoveNoise["Remove interleaved noise bytes"]
  RemoveNoise --> RestoreHeader["Restore original PDF header"]
  RestoreHeader --> Output["Return decrypted PDF bytes"]
```

**Diagram sources**
- [vault_engine.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L200)

Frontend vault integration:
- The vault file handler listens for an IPC event from the Electron main process when a `.tceo` file is opened.
- It navigates to Documents → PDF Tools → Encrypt / Decrypt.
- It reads the file path via a preloaded IPC method, constructs a JavaScript `File` object, pushes an info notification, and calls the encrypt module's file picker handler.
- The encrypt module detects `.tceo` files and switches to the vault unlock tab.
- A `_handling` flag prevents double-handling repeated vault open events.

**Section sources**
- [vault_engine.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L200)
- [vaultFileHandler.js:1-159](file://frontend/scripts/vaultFileHandler.js#L1-L159)

### Platform Detection and Native OS Integration
ToolCEO integrates deeply with the operating system through the Electron main process.

#### Windows
- Uses Squirrel-style install/update/uninstall commands to create or remove Start Menu and Desktop shortcuts.
- Sets App User Model ID `com.nythris.toolceo` for taskbar grouping.
- Handles second-instance events so opening another `.tceo` file focuses the existing window.
- Scans command-line arguments for `.tceo` paths at cold startup.
- Shortcut generation uses a temporary VBS script invoked via `cscript //Nologo`.

#### macOS
- Listens for the `open-file` event triggered when a user double-clicks a registered file type.
- Prevents default behavior and forwards the file path to the renderer.

#### Linux
- Provides XDG paths under `~/.local/share` for MIME packages, applications, icons, and mimetypes.
- Defines constants for the `.tceo` MIME XML, desktop file, and icon destinations.
- The provided register script can be used to associate the MIME type, install icons, write a `.desktop` file, set the default handler, and refresh databases.

```mermaid
flowchart TD
  OS["Operating System"] --> DoubleClick["User double-clicks .tceo file"]
  DoubleClick --> Shell["OS shell resolver"]
  Shell --> Windows["Windows: registry + shortcuts"]
  Shell --> Mac["macOS: open-file event"]
  Shell --> Linux["Linux: MIME + .desktop file"]
  Windows --> MainProcess["Electron main process"]
  Mac --> MainProcess
  Linux --> MainProcess
  MainProcess --> Renderer["Renderer process"]
  Renderer --> VaultUI["Vault Unlock UI"]
```

**Diagram sources**
- [main.js:1-200](file://electron/main.js#L1-L200)

Shortcut management:
- On Windows, shortcuts are created during install/update and removed during uninstall using WScript-generated VBScript commands.
- Shortcuts point to the packaged executable with `ToolCEO – All-in-one offline file toolkit` as description text.
- The main process also defines constants for `.tceo` extension, MIME type `application/x-tceo`, ProgID `ToolCEO.VaultFile`, and file description.

System dialogs:
- The preload layer exposes save dialogs, directory selection, external URL opening, folder reveal, clipboard access, QR generation, network IP retrieval, firewall access requests, and module management APIs.

**Section sources**
- [main.js:1-200](file://electron/main.js#L1-L200)
- [preload.js:1-170](file://electron/preload.js#L1-L170)

### Tool State Persistence and Background Job Coordination
Tool state manages the active tool, background jobs, and user-facing notifications.

Key responsibilities:
- Active tool selection with optional switch guards.
- Background job map keyed by job ID or client ID.
- Deduplication of SSE connections per job.
- Notification suppression once a job is seen by the user.
- Cleanup of SSE connections when jobs are cleared.

Important behaviors:
- When a job transitions to a terminal state while the user is on the owning tool, the UI can defer notification until navigation occurs.
- Drag-and-drop and recent file state consumption are coordinated with background jobs.
- The sidebar hides duplicate progress bars when the active tool already shows its own progress UI.

```mermaid
classDiagram
  class ToolState {
    -_activeTool
    -_listeners
    -_switchGuard
    -_bgJobs
    -_bgSeq
    -_renderScheduled
    +setActiveTool(tool)
    +getActiveTool()
    +onToolChange(fn)
    +setBgJob(job)
    +getBgJob(jobId)
    +getBgJobForTool(toolId)
    +clearBgJob(idOrSilent, maybeSilent)
  }

  class JobRegistry {
    +create_job()
    +get_job_snapshot(job_id, include_result)
    +set_progress(job_id, pct)
    +set_done(job_id, result, filename, media_type)
    +set_error(job_id, message)
    +cancel_job(job_id)
    +set_cancelled(job_id)
  }

  ToolState --> JobRegistry : "tracks and mirrors"
```

**Diagram sources**
- [toolstate.js:1-200](file://frontend/scripts/toolstate.js#L1-L200)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)

**Section sources**
- [toolstate.js:1-200](file://frontend/scripts/toolstate.js#L1-L200)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)

### Batch Processing Optimization Techniques
Batch processing is supported across documents, images, archives, and other tool families. The shared optimization pattern is:

1. **Immediate acceptance**: Routers accept uploads, create a job, and return `202 Accepted` with a job ID.
2. **Threaded execution**: Heavy work is submitted to a shared `ThreadPoolExecutor`.
3. **Streaming progress**: The frontend subscribes to SSE and renders per-job progress.
4. **Result delivery**: Once the job reaches `done`, the frontend fetches the result.

Batch-specific optimizations:
- Splitting large PDFs into chunks produces ZIP outputs with multiple pages.
- Image compressor and archive routers can attach additional statistics such as original size, compressed size, and saved percentage.
- The background job coordinator suppresses redundant UI elements when the active tool owns the progress display.

Memory and concurrency considerations:
- The thread pool defaults to a bounded number of workers derived from CPU count, clamped between 4 and 8.
- Large batches should be monitored because each job may hold input bytes until completion.
- Some tools read uploaded files into memory before submitting background work.
- Mobile pairing is no longer part of the tool state mirroring logic because the mobile transfer subsystem was removed.

```mermaid
flowchart TD
  Upload["Upload multiple files"] --> Accept["Create job and return job_id"]
  Accept --> Submit["Submit heavy function to thread pool"]
  Submit --> Progress["set_progress increments"]
  Progress --> Monitor["Background monitor keeps progress alive"]
  Monitor --> Complete["set_done with result"]
  Complete --> Download["Frontend downloads result"]
```

**Diagram sources**
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)

**Section sources**
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [toolstate.js:1-200](file://frontend/scripts/toolstate.js#L1-L200)

### Memory Management Strategies
- Uploaded files are read into memory before being passed to backend functions.
- The job store holds job metadata and optionally the full result bytes for completed jobs.
- The SSE download endpoint explicitly wraps results in `bytes(job["result"])` to avoid returning memoryviews or bytearrays directly.
- The PDF thumbnail and page-count helpers open PDF objects and close them explicitly after use.
- The SQLite database uses WAL mode to reduce locking overhead and improve concurrent reads.
- The build wrapper avoids reusing old output directories on Windows to prevent file locks during builds.

Recommendations for large batches:
- Avoid launching many simultaneous heavy jobs beyond the configured worker limit.
- Prefer chunked operations where available, such as split-by-range or auto-chunked ZIP outputs.
- Clear completed jobs from the frontend when navigating away from tools to release references.

**Section sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [database.js:1-172](file://electron/database.js#L1-L172)
- [build.js:1-40](file://scripts/build.js#L1-L40)

### Performance Tuning Options
- **Parallel job concurrency**: Controlled by `TOOLCEO_MAX_PARALLEL_JOBS`; defaults to a small bounded range based on CPU count.
- **External tool silencing**: A global monkey patch ensures child processes on Windows do not spawn visible console windows. The same behavior is enforced once at backend bootstrap through `ensure_silent_subprocess`.
- **Module caching**: Optional engines are downloaded once and cached locally for offline reuse.
- **Database performance**: SQLite WAL mode and indexes improve conversion history queries.
- **Progress smoothing**: A background monitor nudges progress upward for long native phases that cannot report fine-grained milestones.
- **Loopback isolation**: The backend binds to `127.0.0.1` by default so it is not reachable from other machines without explicit forwarding.

Tuning guidance:
- Increase parallelism only if the workload is I/O-bound or CPU-bound across cores and the system has headroom.
- Keep progress polling intervals reasonable; the backend uses approximately 0.25-second polling for SSE.
- Use chunked splitting for very large PDFs instead of single-page operations where possible.
- Do not expose the backend port externally; rely on the Electron process and local IPC.

**Section sources**
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [database.js:1-172](file://electron/database.js#L1-L172)
- [main_backend.py:1-59](file://backend/main_backend.py#L1-L59)

### Debugging Capabilities, Logging Levels, and Diagnostics
Built-in diagnostic surfaces:

| Area | Diagnostic capability |
|---|---|
| Backend health | Root and `/health` endpoints expose service status and capability markers. |
| Job lifecycle | Job snapshots include state, progress, timestamps, error messages, cancellation flags, and optional statistics. |
| SSE stream | Errors return structured payloads; missing jobs emit an error event and close the stream. |
| Download endpoint | Unexpected exceptions are logged through Python's standard logger and wrapped in HTTP 500 responses. |
| Conversion history | SQLite records inputs, outputs, sizes, categories, timestamps, statuses, and error messages. |
| Electron IPC | The preload bridge exposes allowlisted channels; invalid or missing channels fail safely in the renderer. |
| Build artifacts | Build wrapper logs output directory and forwards electron-builder output. |
| Windows asyncio disconnects | The bootstrap patches `_ProactorBasePipeTransport._call_connection_lost` to handle normal SSE disconnection without unhandled callbacks. |

Recommended debugging workflow:
1. Confirm backend health with the root or health endpoint.
2. Inspect job state through SSE payloads and the job snapshot interface.
3. Check conversion history in the local SQLite database for successful or failed operations.
4. Review Electron IPC usage through the preload API surface.
5. For external tool failures, consult platform binary discovery messages and installation hints.
6. If SSE streams terminate unexpectedly on Windows, confirm that the backend bootstrap patch was applied successfully.

Logging levels:
- The codebase includes explicit logging for download failures and database initialization/cleanup.
- There is no centralized logger configuration shown in the referenced files; production deployments should add structured logging and log rotation around the FastAPI application and Electron main process.

**Section sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [database.js:1-172](file://electron/database.js#L1-L172)
- [build.js:1-40](file://scripts/build.js#L1-L40)
- [main_backend.py:1-59](file://backend/main_backend.py#L1-L59)

### Advanced Workflow Automation Patterns
Power-user automation patterns supported by the architecture:

- **Drag-and-drop pipeline**: Drop files onto the window to load them into the active tool instantly.
- **Clipboard paste**: Load files directly from the clipboard.
- **Background queues**: Submit many files and track per-file progress without freezing the UI.
- **Vault automation**: Open `.tceo` files from the file manager and automatically navigate to the vault unlock screen.
- **Module lifecycle**: Download and install optional engines with real-time progress events exposed through IPC.
- **Second-instance routing**: Launching ToolCEO again with a `.tceo` path focuses the existing window and forwards the file path instead of opening a duplicate application instance.

Keyboard and productivity enhancements:
- The repository does not define global keyboard shortcuts in the analyzed files. Productivity gains come from drag-and-drop, clipboard support, search, favorites, recent files, and streamlined vault workflows.
- Users can automate launches by associating `.tceo` files with ToolCEO and passing files via command line.

**Section sources**
- [vaultFileHandler.js:1-159](file://frontend/scripts/vaultFileHandler.js#L1-L159)
- [preload.js:1-170](file://electron/preload.js#L1-L170)
- [main.js:1-200](file://electron/main.js#L1-L200)

### Enterprise Deployment Considerations
Enterprise-focused guidance based on implemented capabilities:

| Area | Implementation | Guidance |
|---|---|---|
| Offline processing | Backend runs locally on loopback | Deploy ToolCEO inside isolated workstations or virtual desktop environments; avoid exposing port 8765 externally. |
| Telemetry | No analytics or phone-home documented | Retain this posture by avoiding third-party telemetry libraries. |
| File associations | Windows shortcuts and Linux MIME registration | Use the provided Linux script for user-scoped registration; adapt Windows provisioning through packaging or group policy. |
| External binaries | Platform tools provide install hints | Standardize Ghostscript, LibreOffice, Pandoc, and Tesseract installations according to organizational policies. |
| Module downloads | Optional engines downloaded on demand | Configure proxy or artifact repositories if outbound internet access is restricted. |
| Security hardening | Vault format with checksums, encryption, and header scrambling | Enforce strong passwords and restrict `.tceo` file access through OS-level permissions. |
| Auditing | Conversion history stored locally | Export or back up the SQLite database as part of compliance workflows. |
| Network exposure | Loopback-only binding | Do not forward port 8765 to public networks; restrict inbound connections through host firewalls. |
| Mobile scenarios | Phone Transfer removed | Migrate any prior workflows that relied on phone-beaming to direct local uploads or enterprise file-sync solutions. |

Security hardening options:
- Restrict filesystem permissions around the Electron user data directory containing the SQLite database.
- Disable or control outbound network access for the Electron process if module downloads are not required.
- Use OS account isolation so one user cannot read another user's `.tceo` files or conversion history.
- Treat vault passwords as secrets; avoid logging them or storing them in configuration files.
- Leave the backend bound to `127.0.0.1` and do not pass non-local bind addresses through environment variables unless intentionally scoped.

IT integration points:
- Command-line invocation with `.tceo` paths.
- Second-instance routing ensures a single active ToolCEO instance handles all file associations.
- Installer and package configuration support Windows NSIS and AppX packaging.
- External tool requirements follow standardized install messages per platform and module.

**Section sources**
- [main.js:1-200](file://electron/main.js#L1-L200)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)
- [preload.js:1-170](file://electron/preload.js#L1-L170)
- [main_backend.py:1-59](file://backend/main_backend.py#L1-L59)

## Dependency Analysis
High-level dependency relationships among advanced components:

```mermaid
graph LR
  MainBoot["backend/main_backend.py"] --> Uvicorn["uvicorn.run(loopback)"]
  Uvicorn --> MainPy["backend/main.py"]
  MainPy --> SSERouter["routers/sse_progress.py"]
  MainPy --> PdfRouter["routers/pdf_tools.py"]
  SSERouter --> Jobs["jobs.py"]
  PdfRouter --> Executor["job_executor.py"]
  PdfRouter --> Jobs
  Executor --> Jobs
  VaultEngine["tools/.../encrypt/vault_engine.py"] --> PdfEncrypt["encrypt tool"]
  MainJS["electron/main.js"] --> PreloadJS["electron/preload.js"]
  PreloadJS --> VaultHandler["frontend/scripts/vaultFileHandler.js"]
  VaultHandler --> EncryptJS["frontend/tools/.../encrypt/encrypt.js"]
  EncryptJS --> ToolState["frontend/scripts/toolstate.js"]
  MainJS --> DatabaseJS["electron/database.js"]
```

**Diagram sources**
- [main_backend.py:1-59](file://backend/main_backend.py#L1-L59)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [vault_engine.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L200)
- [main.js:1-200](file://electron/main.js#L1-L200)
- [preload.js:1-170](file://electron/preload.js#L1-L170)
- [vaultFileHandler.js:1-159](file://frontend/scripts/vaultFileHandler.js#L1-L159)
- [encrypt.js:1-200](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L1-L200)
- [toolstate.js:1-200](file://frontend/scripts/toolstate.js#L1-L200)
- [database.js:1-172](file://electron/database.js#L1-L172)

**Section sources**
- [main_backend.py:1-59](file://backend/main_backend.py#L1-L59)
- [main.js:1-200](file://electron/main.js#L1-L200)
- [vaultFileHandler.js:1-159](file://frontend/scripts/vaultFileHandler.js#L1-L159)

## Performance Considerations
- **Worker pool sizing**: Tune `TOOLCEO_MAX_PARALLEL_JOBS` based on CPU cores and workload type.
- **Progress polling**: SSE polls every ~0.25 seconds; reduce frontend redraw frequency if needed.
- **Large file handling**: Avoid holding many large uploads in memory simultaneously; prefer chunked or streamed operations where available.
- **External tools**: Ensure required binaries are installed to avoid repeated failure messages and installation prompts.
- **Database maintenance**: Periodically clear conversion history if audit retention policies require it.
- **Single backend process**: With all tools routed through the same loopback FastAPI backend, resource contention is easier to monitor but still depends on thread pool limits and per-job memory allocation.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:

| Symptom | Likely cause | Resolution |
|---|---|---|
| SSE stream closes immediately with error | Job ID not found | Verify the backend returned a valid `job_id` and that the backend is reachable on `http://127.0.0.1:8765`. |
| Download returns 404 | Job not ready, not found, or still running | Wait for SSE `done` event or retry after a short delay. |
| Vault unlock fails with wrong password | Incorrect password or tampered container | Re-enter the correct password; check file integrity. |
| External tool missing | Required binary not installed | Follow platform install hints or install the corresponding module. |
| Console window flashes on Windows | Child process spawned without silent flags | Ensure `platform_tools.ensure_silent_subprocess()` ran; it is called both at import and backend bootstrap. |
| `.tceo` file opens in browser or wrong app | Missing file association | Run the Linux registration script or verify Windows/macOS integration. |
| Conversion history not saving | SQLite not initialized or permission issue | Check Electron user data directory and database file permissions. |
| Backend exits on Windows SSE disconnect | Unpatched asyncio Proactor transport | Confirm `backend/main_backend.py` executed the patched `_call_connection_lost` behavior. |
| Phone Transfer option present but inactive | Outdated UI reference | Update tool definitions; the mobile upload feature has been removed from the backend and frontend. |
| Module download blocked | Proxy or firewall restriction | Configure enterprise proxy or disable outbound module downloads if not required. |

**Section sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [vault_engine.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L200)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)
- [register-tceo-linux.sh:1-117](file://scripts/register-tceo-linux.sh#L1-L117)
- [database.js:1-172](file://electron/database.js#L1-L172)
- [main_backend.py:1-59](file://backend/main_backend.py#L1-L59)

## Conclusion
ToolCEO's advanced features combine a responsive SSE-based progress system, a secure local vault format, deep OS integration, robust background job coordination, and modular engine support. All tool operations share one loopback FastAPI backend launched from `backend/main_backend.py`, removing previous assumptions about standalone backend specifications or isolated mobile transfer services. Power users benefit from drag-and-drop workflows, vault automation, batch processing, and local-only privacy. Enterprise operators can leverage file associations, scoped Linux registration, external binary management, loopback-only networking, and local auditing while maintaining strict security boundaries around sensitive vault files.