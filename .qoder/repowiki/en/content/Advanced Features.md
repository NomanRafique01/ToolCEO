# Advanced Features

<cite>
**Referenced Files in This Document**
- [main.py](file://backend/main.py)
- [sse_progress.py](file://backend/routers/sse_progress.py)
- [pdf_tools.py](file://backend/routers/pdf_tools.py)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
- [platform_tools.py](file://backend/platform_tools.py)
- [vault_engine.py](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py)
- [main.js](file://electron/main.js)
- [preload.js](file://electron/preload.js)
- [database.js](file://electron/database.js)
- [vaultFileHandler.js](file://frontend/scripts/vaultFileHandler.js)
- [documents.js](file://frontend/scripts/documents.js)
- [encrypt.js](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js)
- [toolstate.js](file://frontend/scripts/toolstate.js)
- [build.js](file://scripts/build.js)
- [register-tceo-linux.sh](file://scripts/register-tceo-linux.sh)
- [package.json](file://package.json)
- [README.md](file://README.md)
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
This document explains ToolCEO’s advanced and power-user features, focusing on:

- Real-time progress tracking through Server-Sent Events.
- Secure local vault handling for `.tceo` files.
- Platform detection, file associations, system dialogs, and shortcut management.
- Tool state persistence and background job coordination.
- Batch processing, memory considerations, and performance tuning.
- Debugging, logging, and diagnostics.
- Automation patterns, productivity shortcuts, enterprise deployment, security hardening, and IT integration.

ToolCEO is a desktop application that runs a local FastAPI backend and an Electron frontend. Processing stays on the user’s machine; there are no uploads to remote servers by default. The installer targets Windows, while Linux registration scripts and cross-platform platform utilities are also present.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)
- [package.json:1-30](file://package.json#L1-L30)

## Project Structure
The advanced feature surface spans four layers:

| Layer | Responsibility | Key files |
|---|---|---|
| Frontend UI | Tool panels, drag-and-drop, notifications, SSE consumers, vault unlock UI | `frontend/scripts/*.js`, `frontend/tools/**/*.js` |
| Electron shell | Single-instance lock, OS integration, IPC bridge, SQLite history, shortcuts | `electron/main.js`, `electron/preload.js`, `electron/database.js` |
| Backend API | FastAPI routers, job registry, thread pool, SSE streaming, download endpoint | `backend/main.py`, `backend/routers/*.py`, `backend/jobs.py`, `backend/job_executor.py` |
| Tools & engines | PDF, images, archives, vault encryption, platform binary discovery | `backend/tools/**`, `backend/platform_tools.py` |

```mermaid
graph TB
  UI["Frontend tool panels<br/>SSE consumer, vault UI"] --> Preload["Electron preload<br/>contextBridge API"]
  Preload --> Main["Electron main process<br/>OS integration, IPC, shortcuts"]
  Main --> Backend["FastAPI backend<br/>routers, jobs, executor"]
  Backend --> Jobs["In-memory job registry<br/>progress monitor"]
  Backend --> Engines["PDF, archive, vault engines"]
  Main --> History["SQLite conversion history<br/>WAL mode"]
```

**Diagram sources**
- [main.py:1-199](file://backend/main.py#L1-L199)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [main.js:1-200](file://electron/main.js#L1-L200)
- [preload.js:1-170](file://electron/preload.js#L1-L170)
- [database.js:1-172](file://electron/database.js#L1-L172)

**Section sources**
- [main.py:1-199](file://backend/main.py#L1-L199)
- [main.js:1-200](file://electron/main.js#L1-L200)
- [preload.js:1-170](file://electron/preload.js#L1-L170)
- [database.js:1-172](file://electron/database.js#L1-L172)

## Core Components
- **Server-Sent Events progress stream**: `/api/progress/{job_id}` streams job state, percentage, filename, media type, and optional compression statistics until completion or error.
- **Job result download**: `/api/download/{job_id}` returns bytes with a safe `Content-Disposition` header and built-in waiting for finalization.
- **In-memory job registry**: Central `jobs.py` tracks pending, running, done, and error states with cancellation support and a background progress monitor.
- **Thread pool executor**: `ThreadPoolExecutor` runs heavy tools without blocking the event loop.
- **Vault engine**: Custom `.tceo` container format using PBKDF2, AES-256-CBC, zlib compression, noise interleaving, and SHA-256 integrity checks.
- **Platform tools**: Cross-platform subprocess hiding, external binary discovery, and installation guidance.
- **Electron OS integration**: `.tceo` file association, single-instance routing, macOS `open-file`, Windows Squirrel shortcuts, Linux MIME/desktop registration.
- **IPC bridge**: Minimal allowlisted API surface from renderer to main process for secure operations.
- **Conversion history database**: Local SQLite database with WAL mode for fast concurrent reads/writes.

**Section sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [vault_engine.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L200)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)
- [main.js:1-200](file://electron/main.js#L1-L200)
- [preload.js:1-170](file://electron/preload.js#L1-L170)
- [database.js:1-172](file://electron/database.js#L1-L172)

## Architecture Overview
The end-to-end workflow for a long-running tool operation:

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
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Detailed Component Analysis

### Real-Time Progress Tracking via Server-Sent Events
The SSE router provides two primary endpoints:

| Endpoint | Purpose | Behavior |
|---|---|---|
| `GET /api/progress/{job_id}` | Streams live updates | Polls the job store every ~0.25 seconds until `done` or `error`. Returns JSON payloads including state, progress, filename, media type, and optional stats like original size, compressed size, saved percent, and destination directory. |
| `POST /api/cancel/{job_id}` | Cancels a running job | Calls cancel logic and marks the job cancelled with an error state. |
| `GET /api/download/{job_id}` | Downloads finished output | Waits up to 10 seconds if the job exists but has not yet reached `done`, then returns raw bytes with a safe `Content-Disposition` header. |

Key implementation details:
- The SSE generator yields text/event-stream frames with `Cache-Control: no-cache` and `X-Accel-Buffering: no` headers to avoid reverse-proxy buffering.
- Error responses include a structured `state: "error"` and human-readable message.
- The download endpoint normalizes filenames and selects appropriate extensions when none exist.
- Nonexistent or unfinished jobs return HTTP 404.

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
- It reads the file path via a preloaded IPC method, constructs a JavaScript `File` object, pushes an info notification, and calls the encrypt module’s file picker handler.
- The encrypt module detects `.tceo` files and switches to the vault unlock tab.

**Section sources**
- [vault_engine.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L200)
- [vaultFileHandler.js:1-159](file://frontend/scripts/vaultFileHandler.js#L1-L159)
- [encrypt.js:1-200](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L1-L200)

### Platform Detection and Native OS Integration
ToolCEO integrates deeply with the operating system through the Electron main process.

#### Windows
- Uses Squirrel-style install/update/uninstall commands to create or remove Start Menu and Desktop shortcuts.
- Sets an App User Model ID for taskbar grouping.
- Handles second-instance events so opening another `.tceo` file focuses the existing window.
- Scans command-line arguments for `.tceo` paths at startup.

#### macOS
- Listens for the `open-file` event triggered when a user double-clicks a registered file type.
- Prevents default behavior and forwards the file path to the renderer.

#### Linux
- Provides a script that registers the `.tceo` MIME type, installs icons, writes a `.desktop` file, sets the default handler, and refreshes databases.
- The main process defines XDG paths under `~/.local/share` for MIME packages, applications, and icons.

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
- [register-tceo-linux.sh:1-117](file://scripts/register-tceo-linux.sh#L1-L117)

Shortcut management:
- On Windows, shortcuts are created using WScript during install/update and removed during uninstall.
- Electron-builder configuration enables desktop and Start Menu shortcuts.

System dialogs:
- The preload layer exposes save dialogs, directory selection, external URL opening, folder reveal, clipboard access, QR generation, network IP retrieval, firewall access requests, and module management APIs.

**Section sources**
- [main.js:1-200](file://electron/main.js#L1-L200)
- [preload.js:1-170](file://electron/preload.js#L1-L170)
- [register-tceo-linux.sh:1-117](file://scripts/register-tceo-linux.sh#L1-L117)
- [package.json:30-108](file://package.json#L30-L108)

### Tool State Persistence and Background Job Coordination
Tool state manages the active tool, background jobs, and user-facing notifications.

Key responsibilities:
- Active tool selection with optional switch guards.
- Background job map keyed by job ID or client ID.
- Deduplication of SSE connections per job.
- Notification suppression once a job is seen by the user.
- Automatic mirroring of real backend jobs to paired mobile sessions.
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
- Mobile pairing mirrors job state so users can initiate conversions from phones and see results on desktop.

Memory and concurrency considerations:
- The thread pool defaults to a bounded number of workers derived from CPU count, clamped between 4 and 8.
- Large batches should be monitored because each job may hold input bytes until completion.
- Some tools read uploaded files into memory before submitting background work.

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
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)

**Section sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [toolstate.js:1-200](file://frontend/scripts/toolstate.js#L1-L200)

### Memory Management Strategies
- Uploaded files are read into memory before being passed to backend functions.
- The job store holds job metadata and optionally the full result bytes for completed jobs.
- The SSE download endpoint returns plain bytes rather than memoryviews or bytearrays.
- The PDF thumbnail and page-count helpers open PDF objects and close them explicitly after use.
- The SQLite database uses WAL mode to reduce locking overhead and improve concurrent reads.
- The build wrapper avoids reusing old output directories on Windows to prevent file locks during builds.

Recommendations for large batches:
- Avoid launching many simultaneous heavy jobs beyond the configured worker limit.
- Prefer chunked operations where available, such as split-by-range or auto-chunked ZIP outputs.
- Clear completed jobs from the frontend when navigating away from tools to release references.

**Section sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [database.js:1-172](file://electron/database.js#L1-L172)
- [build.js:1-55](file://scripts/build.js#L1-L55)

### Performance Tuning Options
- **Parallel job concurrency**: Controlled by `TOOLCEO_MAX_PARALLEL_JOBS`; defaults to a small bounded range based on CPU count.
- **External tool silencing**: A global monkey patch ensures child processes on Windows do not spawn visible console windows.
- **Module caching**: Optional engines are downloaded once and cached locally for offline reuse.
- **Database performance**: SQLite WAL mode and indexes improve conversion history queries.
- **Progress smoothing**: A background monitor nudges progress upward for long native phases that cannot report fine-grained milestones.

Tuning guidance:
- Increase parallelism only if the workload is I/O-bound or CPU-bound across cores and the system has headroom.
- Keep progress polling intervals reasonable; the backend uses approximately 0.25-second polling for SSE.
- Use chunked splitting for very large PDFs instead of single-page operations where possible.

**Section sources**
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [database.js:1-172](file://electron/database.js#L1-L172)

### Debugging Capabilities, Logging Levels, and Diagnostics
Built-in diagnostic surfaces:

| Area | Diagnostic capability |
|---|---|
| Backend health | Root and `/health` endpoints expose service status and capability markers. |
| Job lifecycle | Job snapshots include state, progress, timestamps, error messages, cancellation flags, and optional statistics. |
| SSE stream | Errors return structured payloads; missing jobs emit an error event and close the stream. |
| Download endpoint | Unexpected exceptions are logged and wrapped in HTTP 500 responses. |
| Conversion history | SQLite records inputs, outputs, sizes, categories, timestamps, statuses, and error messages. |
| Electron IPC | The preload bridge exposes allowlisted channels; invalid or missing channels fail safely in the renderer. |
| Build artifacts | Build wrapper logs output directory and forwards electron-builder output. |

Recommended debugging workflow:
1. Confirm backend health with the root or health endpoint.
2. Inspect job state through SSE payloads and the job snapshot interface.
3. Check conversion history in the local SQLite database for successful or failed operations.
4. Review Electron IPC usage through the preload API surface.
5. For external tool failures, consult platform binary discovery messages and installation hints.

Logging levels:
- The codebase includes explicit logging for download failures and database initialization/cleanup.
- There is no centralized logger configuration shown in the referenced files; production deployments should add structured logging and log rotation around the FastAPI application and Electron main process.

**Section sources**
- [main.py:1-199](file://backend/main.py#L1-L199)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [database.js:1-172](file://electron/database.js#L1-L172)
- [build.js:1-55](file://scripts/build.js#L1-L55)

### Advanced Workflow Automation Patterns
Power-user automation patterns supported by the architecture:

- **Drag-and-drop pipeline**: Drop files onto the window to load them into the active tool instantly.
- **Clipboard paste**: Load files directly from the clipboard.
- **Phone Transfer**: Pair with a mobile device and beam files into the active desktop tool.
- **Background queues**: Submit many files and track per-file progress without freezing the UI.
- **Vault automation**: Open `.tceo` files from the file manager and automatically navigate to the vault unlock screen.
- **Module lifecycle**: Download and install optional engines with real-time progress events exposed through IPC.

Keyboard and productivity enhancements:
- The repository does not define global keyboard shortcuts in the analyzed files. Productivity gains come from drag-and-drop, clipboard support, search, favorites, recent files, and streamlined vault workflows.
- Users can automate launches by associating `.tceo` files with ToolCEO and passing files via command line.

**Section sources**
- [README.md:120-200](file://README.md#L120-L200)
- [vaultFileHandler.js:1-159](file://frontend/scripts/vaultFileHandler.js#L1-L159)
- [preload.js:1-170](file://electron/preload.js#L1-L170)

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

Security hardening options:
- Restrict filesystem permissions around the Electron user data directory containing the SQLite database.
- Disable or control outbound network access for the Electron process if module downloads are not required.
- Use OS account isolation so one user cannot read another user’s `.tceo` files or conversion history.
- Treat vault passwords as secrets; avoid logging them or storing them in configuration files.

IT integration points:
- Command-line invocation with `.tceo` paths.
- Second-instance routing ensures a single active ToolCEO instance handles all file associations.
- Firewall access request API surface is exposed for mobile transfer scenarios.
- Installer and package configuration support Windows NSIS and AppX packaging.

**Section sources**
- [main.js:1-200](file://electron/main.js#L1-L200)
- [register-tceo-linux.sh:1-117](file://scripts/register-tceo-linux.sh#L1-L117)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)
- [preload.js:1-170](file://electron/preload.js#L1-L170)
- [package.json:30-108](file://package.json#L30-L108)

## Dependency Analysis
High-level dependency relationships among advanced components:

```mermaid
graph LR
  MainPy["backend/main.py"] --> SSERouter["routers/sse_progress.py"]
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
- [main.py:1-199](file://backend/main.py#L1-L199)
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
- [main.py:1-199](file://backend/main.py#L1-L199)
- [main.js:1-200](file://electron/main.js#L1-L200)
- [vaultFileHandler.js:1-159](file://frontend/scripts/vaultFileHandler.js#L1-L159)

## Performance Considerations
- **Worker pool sizing**: Tune `TOOLCEO_MAX_PARALLEL_JOBS` based on CPU cores and workload type.
- **Progress polling**: SSE polls every ~0.25 seconds; reduce frontend redraw frequency if needed.
- **Large file handling**: Avoid holding many large uploads in memory simultaneously; prefer chunked or streamed operations where available.
- **External tools**: Ensure required binaries are installed to avoid repeated failure messages and installation prompts.
- **Database maintenance**: Periodically clear conversion history if audit retention policies require it.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:

| Symptom | Likely cause | Resolution |
|---|---|---|
| SSE stream closes immediately with error | Job ID not found | Verify the backend returned a valid `job_id` and that the backend is reachable. |
| Download returns 404 | Job not ready, not found, or still running | Wait for SSE `done` event or retry after a short delay. |
| Vault unlock fails with wrong password | Incorrect password or tampered container | Re-enter the correct password; check file integrity. |
| External tool missing | Required binary not installed | Follow platform install hints or install the corresponding module. |
| Console window flashes on Windows | Child process spawned without silent flags | Ensure platform tools monkey-patch subprocess creation. |
| `.tceo` file opens in browser or wrong app | Missing file association | Run the Linux registration script or verify Windows/macOS integration. |
| Conversion history not saving | SQLite not initialized or permission issue | Check Electron user data directory and database file permissions. |

**Section sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [vault_engine.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L200)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)
- [register-tceo-linux.sh:1-117](file://scripts/register-tceo-linux.sh#L1-L117)
- [database.js:1-172](file://electron/database.js#L1-L172)

## Conclusion
ToolCEO’s advanced features combine a responsive SSE-based progress system, a secure local vault format, deep OS integration, robust background job coordination, and modular engine support. Power users benefit from drag-and-drop workflows, vault automation, batch processing, and local-only privacy. Enterprise operators can leverage file associations, scoped Linux registration, external binary management, and local auditing while maintaining strict security boundaries around sensitive vault files.

[No sources needed since this section summarizes without analyzing specific files]