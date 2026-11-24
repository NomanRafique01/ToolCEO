# Core Concepts

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [modules.json](file://modules.json)
- [backend/main.py](file://backend/main.py)
- [backend/main_backend.py](file://backend/main_backend.py)
- [backend/jobs.py](file://backend/jobs.py)
- [backend/job_executor.py](file://backend/job_executor.py)
- [backend/routers/sse_progress.py](file://backend/routers/sse_progress.py)
- [backend/routers/pdf_tools.py](file://backend/routers/pdf_tools.py)
- [backend/routers/pdf_conversions.py](file://backend/routers/pdf_conversions.py)
- [electron/main.js](file://electron/main.js)
- [frontend/scripts/main.js](file://frontend/scripts/main.js)
- [frontend/scripts/dropzone.js](file://frontend/scripts/dropzone.js)
- [frontend/scripts/toolstate.js](file://frontend/scripts/toolstate.js)
- [frontend/scripts/navigation.js](file://frontend/scripts/navigation.js)
- [frontend/scripts/modules.js](file://frontend/scripts/modules.js)
- [frontend/scripts/moduleDownload.js](file://frontend/scripts/moduleDownload.js)
- [frontend/scripts/searchEngine.js](file://frontend/scripts/searchEngine.js)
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
ToolCEO is a hybrid desktop application that provides 172 offline file conversion and manipulation tools for Windows. The frontend is an Electron-based web interface, while the backend is a local FastAPI service running on the machine. All conversions are designed to run locally with no data uploads, no accounts, and no internet requirement for normal tool usage. Heavy processing engines such as Office, OCR, Pandoc, Calibre, and media tools are not included by default; they are installed on demand through a module manifest so the base installation stays lean.

The user experience centers on drag-and-drop file ingestion, immediate tool selection, background job execution with real-time progress, and one-click download of results. Organization features include category navigation, favorites, recent history, and a Fuse.js-powered search engine that works entirely offline inside the browser.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)

## Project Structure
ToolCEO is organized into four main layers:

| Layer | Responsibility | Key Paths |
|---|---|---|
| Desktop shell | Process lifecycle, single-instance lock, file association, IPC bridge, module installer | `electron/main.js` |
| Frontend UI | Dashboard, tool cards, drop zone, SSE progress bar, favorites, recent panel, search | `frontend/` |
| Backend API | FastAPI server, routers per tool family, job registry, SSE streaming, downloads | `backend/` |
| Conversion engines | Python modules invoked by routers (PyMuPDF, LibreOffice, Pandoc, Calibre, external tools) | `backend/tools/**`, `backend/converters/**` |

```mermaid
graph TB
    User["User"]
    Electron["Electron Main Process<br/>electron/main.js"]
    Renderer["Browser Renderer<br/>frontend/scripts/main.js"]
    DropZone["Drop Zone<br/>frontend/scripts/dropzone.js"]
    ToolState["Background Job State<br/>frontend/scripts/toolstate.js"]
    Search["Search Engine<br/>frontend/scripts/searchEngine.js"]
    ModulesUI["Modules UI<br/>frontend/scripts/modules.js"]
    ModuleInstaller["Module Installer UI<br/>frontend/scripts/moduleDownload.js"]
    FastAPI["FastAPI Server<br/>backend/main.py"]
    Router["Tool Routers<br/>backend/routers/*"]
    Executor["Thread Pool Executor<br/>backend/job_executor.py"]
    Jobs["Job Registry<br/>backend/jobs.py"]
    Progress["SSE Progress<br/>backend/routers/sse_progress.py"]
    Engine["Conversion Engines<br/>backend/tools / converters"]
    Disk["Local Disk"]

    User --> Electron
    Electron --> Renderer
    Renderer --> DropZone
    Renderer --> Search
    Renderer --> ModulesUI
    ModulesUI --> ModuleInstaller
    DropZone --> ToolState
    ToolState --> FastAPI
    FastAPI --> Router
    Router --> Executor
    Executor --> Jobs
    Executor --> Engine
    Progress --> Jobs
    Renderer --> Progress
    Progress --> Disk
    ModuleInstaller --> Electron
    Electron --> Disk
```

**Diagram sources**
- [electron/main.js:1-200](file://electron/main.js#L1-L200)
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)
- [frontend/scripts/dropzone.js:1-60](file://frontend/scripts/dropzone.js#L1-L60)
- [frontend/scripts/toolstate.js:1-60](file://frontend/scripts/toolstate.js#L1-L60)
- [frontend/scripts/searchEngine.js:1-30](file://frontend/scripts/searchEngine.js#L1-L30)
- [frontend/scripts/modules.js:1-30](file://frontend/scripts/modules.js#L1-L30)
- [frontend/scripts/moduleDownload.js:1-40](file://frontend/scripts/moduleDownload.js#L1-L40)
- [backend/main.py:1-80](file://backend/main.py#L1-L80)
- [backend/routers/sse_progress.py:1-30](file://backend/routers/sse_progress.py#L1-L30)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/jobs.py:1-40](file://backend/jobs.py#L1-L40)

**Section sources**
- [README.md:120-200](file://README.md#L120-L200)
- [electron/main.js:1-60](file://electron/main.js#L1-L60)
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)
- [backend/main.py:1-40](file://backend/main.py#L1-L40)

## Core Components
ToolCEO’s architecture can be understood through six core concepts:

1. **Hybrid desktop runtime**: Electron owns the window, process isolation, and IPC. The Python backend runs as a separate process exposing a local HTTP API.
2. **Router-engine separation**: Routers define HTTP endpoints and validation. Engines contain business logic and invoke native libraries or subprocesses.
3. **On-demand modular engines**: A JSON manifest describes optional heavy modules. The UI offers download and install flows controlled by Electron.
4. **Background job system**: Long-running work is submitted to a thread pool, tracked by an in-memory job registry, and exposed via SSE.
5. **Real-time progress pipeline**: The frontend connects to `/api/progress/{job_id}`, updates the UI, and finally fetches `/api/download/{job_id}` when the job completes.
6. **Discovery and organization**: Tools are indexed at runtime, searchable with fuzzy matching, starable as favorites, and recorded in recent history.

**Section sources**
- [backend/main.py:80-199](file://backend/main.py#L80-L199)
- [backend/routers/pdf_tools.py:1-40](file://backend/routers/pdf_tools.py#L1-L40)
- [backend/routers/pdf_conversions.py:1-40](file://backend/routers/pdf_conversions.py#L1-L40)
- [modules.json:1-29](file://modules.json#L1-L29)
- [frontend/scripts/modules.js:1-40](file://frontend/scripts/modules.js#L1-L40)
- [frontend/scripts/moduleDownload.js:1-60](file://frontend/scripts/moduleDownload.js#L1-L60)
- [frontend/scripts/searchEngine.js:1-40](file://frontend/scripts/searchEngine.js#L1-L40)

## Architecture Overview
The application follows a layered request lifecycle:

```mermaid
sequenceDiagram
    participant User as "User"
    participant Renderer as "Renderer UI"
    participant DropZone as "Drop Zone"
    participant ToolState as "Tool State"
    participant FastAPI as "FastAPI Server"
    participant Router as "Tool Router"
    participant Executor as "ThreadPoolExecutor"
    participant Jobs as "Job Registry"
    participant Engine as "Conversion Engine"
    participant Progress as "SSE Progress"
    participant Browser as "Browser Download"

    User->>Renderer: Drag files onto window
    Renderer->>DropZone: Dispatch drop event
    DropZone->>ToolState: Set active tool and job metadata
    ToolState->>FastAPI: POST upload + parameters
    FastAPI->>Router: Route to tool endpoint
    Router->>Jobs: Create job
    Router->>Executor: Submit background task
    Executor->>Engine: Run conversion
    Engine->>Jobs: Update progress
    Engine->>Jobs: Mark done or error
    Renderer->>Progress: Connect SSE stream
    Progress-->>Renderer: Stream state and percentage
    Renderer->>FastAPI: GET download result
    FastAPI-->>Browser: File bytes with Content-Disposition
```

**Diagram sources**
- [frontend/scripts/dropzone.js:1-80](file://frontend/scripts/dropzone.js#L1-L80)
- [frontend/scripts/toolstate.js:1-120](file://frontend/scripts/toolstate.js#L1-L120)
- [backend/routers/pdf_tools.py:40-120](file://backend/routers/pdf_tools.py#L40-L120)
- [backend/routers/pdf_conversions.py:40-120](file://backend/routers/pdf_conversions.py#L40-L120)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/jobs.py:40-120](file://backend/jobs.py#L40-L120)
- [backend/routers/sse_progress.py:30-128](file://backend/routers/sse_progress.py#L30-L128)

## Detailed Component Analysis

### Hybrid Desktop Runtime
The Electron main process handles operating-system integration: single-instance locking, `.tceo` vault file association, clipboard and drag-and-drop bridging, and IPC for module installation. It does not perform conversions itself; it launches or communicates with the local FastAPI backend and exposes platform-specific capabilities to the renderer.

Key responsibilities:
- Single-instance enforcement.
- Cold-start file path extraction.
- Second-instance forwarding.
- macOS open-file handling.
- Shortcut creation and removal during install/update/uninstall.
- IPC for vault file opening and module operations.

```mermaid
flowchart TD
    Start["App Launch"] --> CheckLock["Check Single-Instance Lock"]
    CheckLock -->|Locked| QuitGhost["Quit Ghost Instance"]
    CheckLock -->|Not Locked| ParseArgs["Parse CLI Arguments"]
    ParseArgs --> DetectTceo["Detect .tceo Path"]
    DetectTceo --> Ready["Wait for Window Ready"]
    Ready --> OpenFile["Open Vault File"]
    OpenFile --> IPCBridge["IPC Bridge to Renderer"]
```

**Diagram sources**
- [electron/main.js:1-120](file://electron/main.js#L1-L120)

**Section sources**
- [electron/main.js:1-200](file://electron/main.js#L1-L200)

### Backend API and Routing
The FastAPI application registers many routers under `/api`. Each router represents a tool family or capability: PDF tools, PDF conversions, eBook conversion, DOCX/PPTX/XLSX/TXT/ODT/CSV converters, image compressors and convertors, archives, mobile upload, and SSE progress.

Important design points:
- CORS middleware allows the renderer to call the local backend.
- Health and root endpoints expose status and capability markers.
- Tool routers create jobs and return `202 Accepted` immediately.
- Long-running work runs off the async event loop.
- Sub-routers keep each tool self-contained while being mounted centrally.

```mermaid
classDiagram
    class FastAPI_App {
        +title
        +version
        +middleware
        +startup_handler()
        +root()
        +health()
        +include_router()
    }

    class PdfToolsRouter {
        +page_count()
        +thumbnail()
        +merge()
        +split()
        +compress()
        +rotate()
    }

    class PdfConversionsRouter {
        +pdf_to_docx()
        +pdf_to_html()
        +pdf_to_txt()
        +pdf_to_images()
        +docx_to_pdf()
        +html_to_pdf()
        +md_to_pdf()
        +images_to_pdf()
    }

    class SseProgressRouter {
        +stream_progress(job_id)
        +cancel_job_endpoint(job_id)
        +download_result(job_id)
    }

    FastAPI_App --> PdfToolsRouter : "mounts /api/pdf*"
    FastAPI_App --> PdfConversionsRouter : "mounts /api/convert*"
    FastAPI_App --> SseProgressRouter : "mounts /api/progress*, /api/cancel*, /api/download*"
```

**Diagram sources**
- [backend/main.py:80-199](file://backend/main.py#L80-L199)
- [backend/routers/pdf_tools.py:1-60](file://backend/routers/pdf_tools.py#L1-L60)
- [backend/routers/pdf_conversions.py:1-60](file://backend/routers/pdf_conversions.py#L1-L60)
- [backend/routers/sse_progress.py:1-60](file://backend/routers/sse_progress.py#L1-L60)

**Section sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/routers/pdf_tools.py:1-120](file://backend/routers/pdf_tools.py#L1-L120)
- [backend/routers/pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

### Modular Engine System
Heavy engines are declared in `modules.json`. The frontend renders them as installable modules with names, descriptions, target engines, sizes, and download URLs. Status is loaded from Electron IPC when available, otherwise from the local manifest.

Module categories visible in the codebase:
- Office module for advanced document conversions.
- OCR module for scanned PDF and image text recognition.
- Document module for Pandoc-based markup and eBook compilation.
- eBook module for Calibre-based format transformation.
- Media module for audio/video transcoding and archive utilities.

```mermaid
flowchart TD
    Manifest["modules.json"]
    ModulesUI["Modules Page"]
    ModuleList["Module Cards"]
    StatusLoader["Load Module Status"]
    ElectronIPC["Electron IPC"]
    DownloadPanel["Download/Install Panel"]
    FileSystem["Cached Module ZIP"]

    Manifest --> StatusLoader
    ElectronIPC --> StatusLoader
    StatusLoader --> ModuleList
    ModuleList --> DownloadPanel
    DownloadPanel --> ElectronIPC
    ElectronIPC --> FileSystem
```

**Diagram sources**
- [modules.json:1-29](file://modules.json#L1-L29)
- [frontend/scripts/modules.js:1-120](file://frontend/scripts/modules.js#L1-L120)
- [frontend/scripts/moduleDownload.js:1-120](file://frontend/scripts/moduleDownload.js#L1-L120)

**Section sources**
- [modules.json:1-29](file://modules.json#L1-L29)
- [frontend/scripts/modules.js:1-200](file://frontend/scripts/modules.js#L1-L200)
- [frontend/scripts/moduleDownload.js:1-200](file://frontend/scripts/moduleDownload.js#L1-L200)
- [README.md:160-220](file://README.md#L160-L220)

### Background Job Execution and SSE Streaming
Every long-running conversion creates a job object, submits it to a shared thread pool, and returns the job ID. The frontend opens an SSE connection to poll progress until the job reaches a terminal state. Once completed, the frontend requests the binary result.

```mermaid
flowchart TD
    Start["POST conversion endpoint"] --> CreateJob["Create Job"]
    CreateJob --> Submit["Submit to ThreadPoolExecutor"]
    Submit --> Running["Job State = running"]
    Running --> ProgressUpdate["Set Progress"]
    ProgressUpdate --> Running
    Running --> Done["Set Done or Error"]
    Done --> SSEStream["SSE Streams Final State"]
    SSEStream --> Download["GET Download Result"]
    Download --> Response["Return File Bytes"]
```

**Diagram sources**
- [backend/routers/pdf_tools.py:80-160](file://backend/routers/pdf_tools.py#L80-L160)
- [backend/routers/pdf_conversions.py:60-140](file://backend/routers/pdf_conversions.py#L60-L140)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/jobs.py:60-160](file://backend/jobs.py#L60-L160)
- [backend/routers/sse_progress.py:30-128](file://backend/routers/sse_progress.py#L30-L128)

**Section sources**
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

### Request Lifecycle from Drag-and-Drop to Download
This flow shows how a typical PDF conversion moves from user interaction to a downloadable file.

```mermaid
sequenceDiagram
    participant User as "User"
    participant DropZone as "Drop Zone"
    participant ToolState as "Tool State"
    participant Router as "PDF Conversions Router"
    participant Executor as "Job Executor"
    participant Jobs as "Job Store"
    participant SSE as "SSE Progress"
    participant Download as "Download Endpoint"

    User->>DropZone: Drop PDF
    DropZone->>ToolState: Select conversion tool
    ToolState->>Router: Upload file and target format
    Router->>Jobs: Create job
    Router->>Executor: Submit conversion
    Executor->>Jobs: Update progress
    ToolState->>SSE: Subscribe to progress
    SSE-->>ToolState: Running with percentage
    Executor->>Jobs: Mark done with filename and MIME type
    ToolState->>Download: Fetch finished result
    Download-->>ToolState: Return file bytes
    ToolState->>User: Trigger browser download
```

**Diagram sources**
- [frontend/scripts/dropzone.js:1-120](file://frontend/scripts/dropzone.js#L1-L120)
- [frontend/scripts/toolstate.js:60-180](file://frontend/scripts/toolstate.js#L60-L180)
- [backend/routers/pdf_conversions.py:60-158](file://backend/routers/pdf_conversions.py#L60-L158)
- [backend/routers/sse_progress.py:30-128](file://backend/routers/sse_progress.py#L30-L128)

**Section sources**
- [frontend/scripts/dropzone.js:1-200](file://frontend/scripts/dropzone.js#L1-L200)
- [frontend/scripts/toolstate.js:1-200](file://frontend/scripts/toolstate.js#L1-L200)
- [backend/routers/pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)

### Relationship Between Routers and Engines
Routers are HTTP interfaces. Engines are business logic modules. For example, `backend/routers/pdf_tools.py` validates input, creates jobs, and calls functions from `backend/converters/pdf_engine.py` or tool-specific engines like the splitter. Similarly, `backend/routers/pdf_conversions.py` delegates to `backend/converters/pdf_converter.py`.

Design implications:
- Validation and HTTP concerns stay in routers.
- Format-specific logic stays in converters or tool engines.
- Routers share a common executor and job store.
- New formats can be added by creating a new router without changing the FastAPI bootstrap.

```mermaid
graph LR
    Client["Frontend"]
    Router["Router<br/>HTTP contract"]
    Validator["Input Validation"]
    JobStore["Job Store"]
    Executor["Thread Pool"]
    Converter["Converter or Engine"]
    Output["Result Bytes"]

    Client --> Router
    Router --> Validator
    Validator --> JobStore
    Router --> Executor
    Executor --> Converter
    Converter --> JobStore
    JobStore --> Client
```

**Diagram sources**
- [backend/routers/pdf_tools.py:40-120](file://backend/routers/pdf_tools.py#L40-L120)
- [backend/routers/pdf_conversions.py:40-120](file://backend/routers/pdf_conversions.py#L40-L120)
- [backend/jobs.py:40-160](file://backend/jobs.py#L40-L160)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [backend/routers/pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [backend/routers/pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)

### Privacy Model
ToolCEO’s privacy model is explicit:
- The backend binds to a local address and is intended for local use.
- Source files and outputs remain on the local disk.
- No telemetry, analytics, or phone-home behavior is part of the described architecture.
- Offline operation is supported except for downloading optional modules.

The health endpoint includes a capability marker used by the desktop shell to detect whether the backend is ready. The README emphasizes zero uploads, zero telemetry, no size limits beyond local hardware, and no internet requirement.

**Section sources**
- [backend/main.py:120-160](file://backend/main.py#L120-L160)
- [README.md:20-120](file://README.md#L20-L120)

### Tool Discovery, Favorites, Recent History, and Search
Tool discovery is primarily client-side:
- Category renderers populate tool cards.
- Navigation swaps the explore grid between dashboard, categories, modules, favorites, recent, archives, all tools, and about pages.
- Search uses Fuse.js with synonym mapping, keyword enrichment, and weighted fields.
- Favorites and recent history are wired into the UI boot sequence.

```mermaid
flowchart TD
    Boot["Frontend Bootstrap"] --> Navigation["Navigation"]
    Boot --> SearchInit["Initialize Search Index"]
    Boot --> HeaderSearch["Header Search"]
    Boot --> DropZoneInit["Drop Zone"]
    Boot --> QuickConvert["Quick Convert"]
    Boot --> NotificationBanner["Notification Banner"]
    Boot --> ModulePanel["Module Download Panel"]
    Boot --> Favorites["Favorites"]
    Boot --> History["History Tracker"]
    Boot --> RecentWidget["Recent Widget"]

    SearchInit --> SearchIndex["Fuse.js Tool Index"]
    HeaderSearch --> SearchIndex
    Navigation --> Categories["Category Renderers"]
    Categories --> ToolCards["Tool Cards"]
```

**Diagram sources**
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)
- [frontend/scripts/navigation.js:1-120](file://frontend/scripts/navigation.js#L1-L120)
- [frontend/scripts/searchEngine.js:1-120](file://frontend/scripts/searchEngine.js#L1-L120)

**Section sources**
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)
- [frontend/scripts/navigation.js:1-200](file://frontend/scripts/navigation.js#L1-L200)
- [frontend/scripts/searchEngine.js:1-200](file://frontend/scripts/searchEngine.js#L1-L200)

## Dependency Analysis
The following diagram maps runtime dependencies across processes and modules.

```mermaid
graph TB
    Electron["electron/main.js"]
    FrontMain["frontend/scripts/main.js"]
    DropZone["frontend/scripts/dropzone.js"]
    ToolState["frontend/scripts/toolstate.js"]
    Nav["frontend/scripts/navigation.js"]
    Search["frontend/scripts/searchEngine.js"]
    Modules["frontend/scripts/modules.js"]
    ModDL["frontend/scripts/moduleDownload.js"]
    FastAPI["backend/main.py"]
    PyBackend["backend/main_backend.py"]
    RouterPDF["backend/routers/pdf_tools.py"]
    RouterConv["backend/routers/pdf_conversions.py"]
    RouterSSE["backend/routers/sse_progress.py"]
    Executor["backend/job_executor.py"]
    Jobs["backend/jobs.py"]
    Manifest["modules.json"]

    Electron --> FrontMain
    FrontMain --> DropZone
    FrontMain --> Nav
    FrontMain --> Search
    FrontMain --> Modules
    Modules --> ModDL
    DropZone --> ToolState
    ToolState --> FastAPI
    FastAPI --> RouterPDF
    FastAPI --> RouterConv
    FastAPI --> RouterSSE
    RouterPDF --> Executor
    RouterConv --> Executor
    Executor --> Jobs
    ModDL --> Manifest
    PyBackend --> FastAPI
```

**Diagram sources**
- [electron/main.js:1-60](file://electron/main.js#L1-L60)
- [frontend/scripts/main.js:1-45](file://frontend/scripts/main.js#L1-L45)
- [frontend/scripts/dropzone.js:1-60](file://frontend/scripts/dropzone.js#L1-L60)
- [frontend/scripts/toolstate.js:1-60](file://frontend/scripts/toolstate.js#L1-L60)
- [frontend/scripts/navigation.js:1-60](file://frontend/scripts/navigation.js#L1-L60)
- [frontend/scripts/searchEngine.js:1-30](file://frontend/scripts/searchEngine.js#L1-L30)
- [frontend/scripts/modules.js:1-60](file://frontend/scripts/modules.js#L1-L60)
- [frontend/scripts/moduleDownload.js:1-60](file://frontend/scripts/moduleDownload.js#L1-L60)
- [backend/main.py:1-60](file://backend/main.py#L1-L60)
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [backend/routers/pdf_tools.py:1-40](file://backend/routers/pdf_tools.py#L1-L40)
- [backend/routers/pdf_conversions.py:1-40](file://backend/routers/pdf_conversions.py#L1-L40)
- [backend/routers/sse_progress.py:1-40](file://backend/routers/sse_progress.py#L1-L40)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/jobs.py:1-40](file://backend/jobs.py#L1-L40)
- [modules.json:1-29](file://modules.json#L1-L29)

**Section sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)

## Performance Considerations
Several performance patterns are visible:

- **Background execution**: Long-running conversions run in a thread pool rather than blocking the async event loop.
- **Controlled parallelism**: The worker count is derived from CPU cores but clamped to a small range because many jobs spend time in native libraries or subprocesses.
- **Smooth progress**: A background monitor increments job progress while native phases may not report granular milestones, preventing the UI from appearing frozen.
- **Immediate response**: Endpoints return `202 Accepted` with a job ID before starting work.
- **Streaming progress**: SSE avoids polling latency and keeps the UI responsive.
- **Memory-bound output**: Completed jobs store result bytes in memory until downloaded. Large batch jobs therefore depend on available RAM and disk-backed temporary storage used by underlying engines.
- **Module caching**: Optional modules are downloaded once and cached locally, avoiding repeated network access.

Recommended operational considerations:
- Use `TOOLCEO_MAX_PARALLEL_JOBS` to tune concurrency when many large conversions run simultaneously.
- Monitor free disk space because large inputs, intermediate files, and ZIP outputs can consume significant storage.
- Be aware that the current job registry is in-memory; restarting the backend clears queued jobs.
- Avoid converting extremely large batches without considering RAM pressure from result buffering.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and their architectural context:

| Issue | Likely Cause | Resolution Guidance |
|---|---|---|
| SSE connection closes unexpectedly on Windows | Python asyncio Proactor transport raises connection reset errors when clients disconnect first | The backend patches `_ProactorBasePipeTransport._call_connection_lost` and suppresses expected WinError 10054 cases |
| Backend refuses older instances | Health endpoint includes capability markers used by the desktop shell | Restart the app or ensure only one backend instance listens on the configured port |
| Module download fails offline | Module installer requires internet access for initial download | Connect to the internet or use an already-installed module cache |
| Conversion appears stuck at low progress | Native library or subprocess phase does not emit fine-grained progress | The progress monitor smooths values up to a ceiling while the job runs |
| Download returns not found | Job still running, failed, or expired | Wait for SSE completion or retry after successful completion |
| Too much CPU or memory pressure | Too many concurrent heavy conversions | Reduce `TOOLCEO_MAX_PARALLEL_JOBS` or process smaller batches |

**Section sources**
- [backend/main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [backend/main.py:1-40](file://backend/main.py#L1-L40)
- [backend/jobs.py:40-120](file://backend/jobs.py#L40-L120)
- [backend/routers/sse_progress.py:30-128](file://backend/routers/sse_progress.py#L30-L128)
- [frontend/scripts/moduleDownload.js:120-220](file://frontend/scripts/moduleDownload.js#L120-L220)

## Conclusion
ToolCEO’s architecture separates user experience, HTTP routing, business logic, and platform integration into clear layers. The Electron frontend provides a fast, interactive UI. The FastAPI backend manages local processing through routers and engines. Heavy modules are installed on demand from a manifest, keeping the base installation lightweight. Background jobs and SSE streaming deliver a responsive experience even for long conversions. The privacy model prioritizes local processing, while discovery, favorites, recent history, and search provide a practical workflow for users managing large numbers of tools. Memory management relies on in-memory job buffers and controlled thread-pool concurrency, making batch scale dependent on local hardware resources.

[No sources needed since this section summarizes without analyzing specific files]