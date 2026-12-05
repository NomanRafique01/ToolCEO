# Backend Architecture

<cite>
**Referenced Files in This Document**   
- [main.py](file://backend/main.py)
- [main_backend.py](file://backend/main_backend.py)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
- [sse_progress.py](file://backend/routers/sse_progress.py)
- [pdf_conversions.py](file://backend/routers/pdf_conversions.py)
- [pdf_tools.py](file://backend/routers/pdf_tools.py)
- [mobile_upload.py](file://backend/routers/mobile_upload.py)
- [pdf_engine.py](file://backend/converters/pdf_engine.py)
- [pdf_converter.py](file://backend/converters/pdf_converter.py)
- [platform_tools.py](file://backend/platform_tools.py)
- [router.py](file://backend/tools/archives/router.py)
- [engine.py](file://backend/tools/archives/engine.py)
- [splitter_router.py](file://backend/tools/documents/pdf_tools/splitter/router.py)
- [merger_router.py](file://backend/tools/documents/pdf_tools/merger/router.py)
- [compressor_router.py](file://backend/tools/documents/pdf_tools/compressor/router.py)
- [encrypt_router.py](file://backend/tools/documents/pdf_tools/encrypt/router.py)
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
ToolCEO’s Python backend is a FastAPI service that exposes document, image, archive, and mobile-transfer endpoints. It follows a router-engine architecture: HTTP routers validate requests and delegate heavy processing to separate engine modules. Long-running operations are submitted to a shared thread pool, tracked by an in-memory job registry, and reported to clients through Server-Sent Events. External tools such as PyMuPDF, LibreOffice, Pandoc, and 7-Zip are integrated through platform-aware discovery helpers.

The backend runs locally inside the ToolCEO desktop application, exposing a small HTTP API on a configurable host and port. It is designed for short-lived synchronous queries (page counts, thumbnails) and longer asynchronous file-processing jobs that stream progress and return binary outputs.

## Project Structure
The backend lives under `backend/` and is organized around four concerns:

| Area | Responsibility | Key files |
|---|---|---|
| Application entry point | Uvicorn startup, process isolation, global middleware, route aggregation | [main_backend.py](file://backend/main_backend.py), [main.py](file://backend/main.py) |
| Routers | HTTP request validation, input parsing, job creation, response formatting | [routers/*](file://backend/routers/), [tools/*/router.py](file://backend/tools/) |
| Engines | Business logic and external library integration | [converters/*](file://backend/converters/), [tools/*/engine.py](file://backend/tools/) |
| Job system | Thread-safe registry, background execution, progress tweening, cancellation | [jobs.py](file://backend/jobs.py), [job_executor.py](file://backend/job_executor.py) |

```mermaid
graph TB
    Client["Desktop Frontend or Mobile Client"]
    Uvicorn["Uvicorn Server<br/>main_backend.py"]
    App["FastAPI Application<br/>main.py"]
    Routers["Feature Routers<br/>PDF / Images / Archives / EBooks / Mobile"]
    JobSystem["Job Registry & Executor<br/>jobs.py + job_executor.py"]
    Engines["Engine Implementations<br/>PyMuPDF / Pandoc / LibreOffice / 7-Zip"]
    ExternalTools["External Tools<br/>LibreOffice / Pandoc / PyMuPDF / 7-Zip"]

    Client --> Uvicorn
    Uvicorn --> App
    App --> Routers
    Routers --> JobSystem
    Routers --> Engines
    Engines --> ExternalTools
    JobSystem --> Routers
```

**Diagram sources**
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [main.py:1-199](file://backend/main.py#L1-L199)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [pdf_engine.py:1-200](file://backend/converters/pdf_engine.py#L1-L200)
- [pdf_converter.py:1-200](file://backend/converters/pdf_converter.py#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

**Section sources**
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [main.py:1-199](file://backend/main.py#L1-L199)

## Core Components
The backend has five core architectural components:

1. **Application server**: `main_backend.py` starts Uvicorn with configurable host/port and applies Windows-specific connection-loss handling. `main.py` defines the FastAPI app, CORS middleware, health endpoints, and central router registration.
2. **Routers**: Each tool family owns its own FastAPI router. Some routers implement both synchronous responses and asynchronous job-based workflows.
3. **Engines**: Pure or semi-pure functions encapsulating business logic. They read bytes, call native libraries, spawn subprocesses, and return bytes.
4. **Job system**: A thread-safe in-memory registry tracks job state, progress, metadata, cancellation, and result payloads. A shared `ThreadPoolExecutor` executes long-running work.
5. **Platform tools**: Cross-platform helpers locate binaries, suppress console windows on Windows, and provide install guidance for required external tools.

**Section sources**
- [main.py:1-199](file://backend/main.py#L1-L199)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)

## Architecture Overview
The backend uses a layered request flow:

1. The client sends an HTTP request to a feature router.
2. The router validates inputs using FastAPI form/file validation and raises `HTTPException` for invalid data.
3. For fast operations, the router calls an engine directly and returns JSON or binary data.
4. For slow operations, the router creates a job, submits it to `job_executor`, and returns a `202 Accepted` response containing a `job_id`.
5. The frontend opens an SSE connection to `/api/progress/{job_id}` to receive periodic progress updates.
6. When the job finishes, the frontend downloads the binary output from `/api/download/{job_id}`.
7. Engines integrate external libraries or command-line tools and report progress back through the job registry.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Router as "Feature Router"
    participant Jobs as "Job Registry"
    participant Executor as "Thread Pool Executor"
    participant Engine as "Engine Implementation"
    participant SSE as "SSE Progress Endpoint"
    participant Download as "Download Endpoint"

    Client->>Router: "POST /api/<tool>"
    Router->>Jobs: "create_job()"
    Router-->>Client: "202 { job_id }"
    Router->>Executor: "submit(run_job)"
    Executor->>Engine: "execute conversion or processing"
    Engine->>Jobs: "set_progress(pct)"
    Client->>SSE: "GET /api/progress/{job_id}"
    SSE-->>Client: "data: { state, progress }"
    Engine-->>Jobs: "set_done(result, filename, media_type)"
    SSE-->>Client: "data: { state: done }"
    Client->>Download: "GET /api/download/{job_id}"
    Download-->>Client: "binary file"
```

**Diagram sources**
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Detailed Component Analysis

### Application Server and Central Router Aggregation
`main_backend.py` is the executable entry point. It ensures the backend package is importable, patches Windows subprocess behavior, imports the FastAPI app, and runs Uvicorn with defaults:
- Host: `TOOLCEO_HOST` environment variable, default `0.0.0.0`.
- Port: `TOOLCEO_PORT` environment variable or CLI `--port`, default `8765`.

`main.py` constructs the FastAPI application, enables CORS for all origins/methods/headers, registers startup exception handling for Windows asyncio transport errors, defines root and health endpoints, and aggregates every feature router under the `/api` prefix.

```mermaid
flowchart TD
    Start["Process start"] --> PathSetup["Add backend path"]
    PathSetup --> PatchWindows["Patch Windows subprocess behavior"]
    PatchWindows --> ImportApp["Import FastAPI app"]
    ImportApp --> RegisterMiddleware["Register CORS middleware"]
    RegisterMiddleware --> RegisterHealth["Register / and /health"]
    RegisterHealth --> RegisterRouters["Register feature routers under /api"]
    RegisterRouters --> RunServer["Run Uvicorn"]
```

**Diagram sources**
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [main.py:1-199](file://backend/main.py#L1-L199)

**Section sources**
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [main.py:1-199](file://backend/main.py#L1-L199)

### Router-Engine Architectural Pattern
The codebase consistently separates HTTP routing from business logic:

| Layer | Example | Responsibility |
|---|---|---|
| Router | [pdf_conversions.py](file://backend/routers/pdf_conversions.py), [pdf_tools.py](file://backend/routers/pdf_tools.py), [archives/router.py](file://backend/tools/archives/router.py) | Parse multipart/form-data, validate parameters, create jobs, format responses |
| Engine | [pdf_engine.py](file://backend/converters/pdf_engine.py), [pdf_converter.py](file://backend/converters/pdf_converter.py), [archives/engine.py](file://backend/tools/archives/engine.py) | Call PyMuPDF, Pandoc, LibreOffice, or archive utilities; return bytes |
| Platform helper | [platform_tools.py](file://backend/platform_tools.py) | Find binaries, run subprocesses silently, produce installation messages |

This pattern makes routers lightweight and engines testable independently. It also allows different tool families to reuse the same job-execution and SSE patterns while keeping their business logic isolated.

```mermaid
classDiagram
    class Router {
        "+parse_form_data()"
        "+validate_inputs()"
        "+create_job()"
        "+submit_to_executor()"
        "+return_json_or_bytes()"
    }

    class Engine {
        "+process(bytes) -> bytes"
        "+report_progress(pct)"
        "+check_cancelled()"
    }

    class JobRegistry {
        "+create_job() Job"
        "+set_progress(id, pct)"
        "+set_done(id, result, filename, media_type)"
        "+get_job_snapshot(id)"
        "+cancel_job(id)"
    }

    class ThreadPoolExecutor {
        "+submit(task)"
        "+max_workers"
    }

    Router --> JobRegistry : "creates and updates"
    Router --> ThreadPoolExecutor : "submits background work"
    ThreadPoolExecutor --> Engine : "executes task"
    Engine --> JobRegistry : "reports progress"
```

**Diagram sources**
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [pdf_engine.py:1-200](file://backend/converters/pdf_engine.py#L1-L200)
- [pdf_converter.py:1-200](file://backend/converters/pdf_converter.py#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [pdf_engine.py:1-200](file://backend/converters/pdf_engine.py#L1-L200)
- [pdf_converter.py:1-200](file://backend/converters/pdf_converter.py#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

### Job Management System
The job system is the backbone of async processing.

#### Job Data Model
Each job stores:
- Identifier
- State: pending, running, done, error
- Progress: integer percentage
- Result: raw bytes for completed jobs
- Suggested filename and MIME type
- Optional metadata such as destination directory and compression statistics
- Timestamps
- Cancellation event and flag

#### Thread-Safe Registry
The registry uses:
- A module-level dictionary for job storage
- An `RLock` for synchronized access
- A daemon monitor thread that gently increments visible progress for long native operations that cannot report fine-grained milestones
- A context manager that tweens progress from a start value toward a ceiling while wrapped work executes

```mermaid
flowchart TD
    Create["create_job()"] --> Store["Store Job in Thread-Safe Registry"]
    Store --> Submit["Submit Task to ThreadPoolExecutor"]
    Submit --> Running["Background Worker Runs Engine"]
    Running --> Progress["set_progress(pct)"]
    Progress --> Tween["Monitor Thread Tweens Progress"]
    Tween --> Running
    Running --> Done["set_done(result, filename, media_type)"]
    Running --> Error["set_error(message)"]
    Running --> Cancel["cancel_job() + set_cancelled()"]
```

**Diagram sources**
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

#### Background Execution
`job_executor.py` defines a shared `ThreadPoolExecutor`:
- Default worker count is derived from CPU count but bounded between 4 and 8.
- `TOOLCEO_MAX_PARALLEL_JOBS` can override the pool size.
- The design intentionally keeps the pool small because many jobs spend time in native libraries or external tools rather than pure Python computation.

#### SSE-Based Real-Time Progress Streaming
`sse_progress.py` provides:
- `GET /api/progress/{job_id}`: streams JSON events until the job reaches `done` or `error`.
- `POST /api/cancel/{job_id}`: cancels a running job.
- `GET /api/download/{job_id}`: returns the finished file, including a short wait loop to handle races between SSE completion and download requests.

```mermaid
sequenceDiagram
    participant SSE as "SSE Progress Endpoint"
    participant Registry as "Job Registry"
    participant Client as "Client"

    Client->>SSE: "GET /api/progress/{job_id}"
    SSE->>Registry: "get_job_snapshot(job_id)"
    Registry-->>SSE: "{ state, progress, metadata }"
    SSE-->>Client: "data: { state, progress }"
    alt Job still running
        SSE->>SSE: "sleep(0.25s)"
        SSE->>Registry: "get_job_snapshot(job_id)"
        Registry-->>SSE: "{ state, progress }"
        SSE-->>Client: "data: { state, progress }"
    else Job done or error
        SSE-->>Client: "close stream"
    end
```

**Diagram sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)

**Section sources**
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

### PDF Tools Router
The legacy PDF tools router combines several operations:
- Synchronous page count and thumbnail generation using PyMuPDF.
- Asynchronous merge, split, compress, rotate, watermark, extract, encrypt, and decrypt operations.
- Input validation raising `HTTPException` for missing files, invalid ranges, unsupported rotation angles, and malformed page lists.
- Job submission through the shared executor, with immediate `202 Accepted` responses.

It demonstrates the standard workflow:
1. Read uploaded file(s).
2. Validate form fields.
3. Create a job.
4. Submit engine function to the thread pool.
5. Return `job_id`.

**Section sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)

### PDF Conversion Router
The PDF conversions router handles higher-level document transformations:
- PDF to DOCX, HTML, TXT via Pandoc.
- PDF to images via PyMuPDF.
- DOCX and HTML to PDF via LibreOffice.
- Markdown to PDF via Pandoc.
- Multiple images combined into one PDF.

Each endpoint reads the upload, creates a job, submits a wrapper function that sets initial progress, invokes the converter, marks the job done, or catches exceptions and records an error.

**Section sources**
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [pdf_converter.py:1-200](file://backend/converters/pdf_converter.py#L1-L200)

### Dedicated PDF Tool Routers
Some PDF tools have been moved into dedicated submodules:

| Router | Purpose | Notes |
|---|---|---|
| Splitter | Page range splitting and auto-chunked ZIP splitting | Reuses the same job pattern; includes page-count and thumbnail helpers |
| Merger | Merge multiple ordered PDFs | Includes sync info endpoint for preview cards |
| Compressor | Structural compression with optional adaptive quality | Uses typed options and per-job progress callbacks |
| Encrypt | Password encryption, decryption, and ToolCEO Vault support | Returns structured JSON error responses for password and file issues |

```mermaid
flowchart TD
    Request["POST /api/pdf/<feature>"] --> Validate["Validate File(s) and Parameters"]
    Validate --> JobCreation["Create Job"]
    JobCreation --> Submit["Submit to Shared Thread Pool"]
    Submit --> EngineCall["Call Feature Engine"]
    EngineCall --> ProgressUpdate["Update Progress"]
    ProgressUpdate --> Completion["Mark Job Done or Error"]
    Completion --> Response["Return Job ID Immediately"]
```

**Diagram sources**
- [splitter_router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [merger_router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [compressor_router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [encrypt_router.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L200)

**Section sources**
- [splitter_router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [merger_router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [compressor_router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [encrypt_router.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L200)

### Archive Utilities Integration
The archives router integrates with a local 7-Zip Media Module through `tools.archives.engine`. It supports:
- Creating archives
- Extracting archives
- Inspecting archive metadata and contents
- Converting between archive formats
- Splitting and merging archives
- Protecting and unlocking archives
- Scanning duplicates and rebinding deduplicated entries

Progress callbacks and cancellation are passed through to the engine, allowing real-time feedback during potentially long archive operations.

```mermaid
flowchart TD
    Upload["Upload Archive or Files"] --> Router["Archives Router"]
    Router --> Engine["Archive Engine"]
    Engine --> Callback["Progress Callback"]
    Callback --> Registry["Job Registry"]
    Engine --> Result["Bytes + Filename + Media Type"]
    Result --> Registry
```

**Diagram sources**
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)
- [engine.py](file://backend/tools/archives/engine.py)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)

**Section sources**
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

### Mobile Upload Router
The mobile upload router is larger and more specialized. It manages:
- In-memory sessions with TTL
- Temporary upload directories
- Color, icon, and text sanitization
- Format detection for supported tools
- QR pairing and mobile transfer UI/API flows
- Mirror synchronization with the main job system

Its responsibilities extend beyond simple file conversion into device pairing, session management, and mobile-specific validation rules.

**Section sources**
- [mobile_upload.py:1-200](file://backend/routers/mobile_upload.py#L1-L200)

### External Processing Libraries
| Library | Role | Integration Point |
|---|---|---|
| PyMuPDF (`fitz`) | PDF reading, rendering, merging, splitting, compression | [pdf_engine.py](file://backend/converters/pdf_engine.py), [pdf_tools.py](file://backend/routers/pdf_tools.py), [splitter_router.py](file://backend/tools/documents/pdf_tools/splitter/router.py) |
| Pandoc | PDF-to-text/HTML/DOCX, Markdown-to-PDF | [pdf_converter.py](file://backend/converters/pdf_converter.py) |
| LibreOffice | DOCX/HTML-to-PDF | [pdf_converter.py](file://backend/converters/pdf_converter.py) |
| 7-Zip Media Module | Archive creation, extraction, inspection, conversion | [tools/archives/engine.py](file://backend/tools/archives/engine.py), [tools/archives/router.py](file://backend/tools/archives/router.py) |
| pikepdf | PDF encryption, decryption, and vault operations | [encrypt_router.py](file://backend/tools/documents/pdf_tools/encrypt/router.py) |

**Section sources**
- [pdf_engine.py:1-200](file://backend/converters/pdf_engine.py#L1-L200)
- [pdf_converter.py:1-200](file://backend/converters/pdf_converter.py#L1-L200)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)
- [encrypt_router.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L200)

## Dependency Analysis

```mermaid
graph LR
    MainBackend["main_backend.py"] --> MainApp["main.py"]
    MainApp --> Cors["CORS Middleware"]
    MainApp --> PdfConversions["routers/pdf_conversions.py"]
    MainApp --> PdfTools["routers/pdf_tools.py"]
    MainApp --> SseProgress["routers/sse_progress.py"]
    MainApp --> MobileUpload["routers/mobile_upload.py"]
    MainApp --> ArchivesRouter["tools/archives/router.py"]
    PdfConversions --> JobExecutor["job_executor.py"]
    PdfConversions --> JobStore["jobs.py"]
    PdfConversions --> PdfConverter["converters/pdf_converter.py"]
    PdfTools --> JobExecutor
    PdfTools --> JobStore
    PdfTools --> PdfEngine["converters/pdf_engine.py"]
    SseProgress --> JobStore
    ArchivesRouter --> JobExecutor
    ArchivesRouter --> JobStore
    ArchivesRouter --> ArchiveEngine["tools/archives/engine.py"]
    PdfConverter --> PlatformTools["platform_tools.py"]
    PdfEngine --> PlatformTools
```

**Diagram sources**
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [main.py:1-199](file://backend/main.py#L1-L199)
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [mobile_upload.py:1-200](file://backend/routers/mobile_upload.py#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [pdf_converter.py:1-200](file://backend/converters/pdf_converter.py#L1-L200)
- [pdf_engine.py:1-200](file://backend/converters/pdf_engine.py#L1-L200)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)

### Coupling and Cohesion
- Routers are loosely coupled to engines: they only depend on function signatures and the job registry.
- Engines are cohesive around specific file formats or libraries.
- The job system is centralized and reused across routers.
- Platform tools isolate OS-specific subprocess behavior.

### Potential Risks
- Shared mutable in-memory job store means jobs disappear when the process restarts.
- Large binary results stored in memory may increase RAM usage.
- Global process patching in `platform_tools.py` affects all subprocess calls.
- Duplicate routes between legacy and new routers require careful maintenance.

**Section sources**
- [main.py:1-199](file://backend/main.py#L1-L199)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)

## Performance Considerations
- **Thread pool sizing**: The default executor limits parallel jobs to prevent unrelated tools from blocking each other while leaving enough concurrency for native workloads. Tune via `TOOLCEO_MAX_PARALLEL_JOBS`.
- **In-memory job storage**: Simple and fast, but not durable across restarts and not suitable for very large result payloads without additional streaming or disk-backed storage.
- **Progress tweening**: The monitor thread and `smooth_progress` context manager improve perceived responsiveness during long native operations.
- **Subprocess isolation**: Silent subprocess flags avoid distracting console windows and reduce overhead on Windows.
- **Memory pressure**: Uploading many large files simultaneously increases memory use before engines process them.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Missing External Tools
When Pandoc, LibreOffice, Ghostscript, Tesseract, or other binaries are unavailable, converters raise runtime errors with platform-specific installation hints. Check:
- PATH configuration
- Installed ToolCEO modules
- Platform-specific installation commands

**Section sources**
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)
- [pdf_converter.py:1-200](file://backend/converters/pdf_converter.py#L1-L200)

### SSE Connection Errors on Windows
Windows asyncio transport can raise connection-reset errors when a client closes an SSE connection early. The backend patches the transport and adds an exception handler to suppress expected disconnect noise.

**Section sources**
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [main.py:1-60](file://backend/main.py#L1-L60)

### Job Not Found or Not Ready
If `/api/download/{job_id}` returns a 404:
- Verify the job reached `done` state via SSE.
- Check whether the job was cancelled or errored.
- Confirm the job has not expired due to process restart.

**Section sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)

### Invalid Request Inputs
Invalid forms, missing files, wrong rotation angles, bad page ranges, and unsupported formats typically raise `HTTPException` with status 422. Clients should inspect the response detail field.

**Section sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [compressor_router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [merger_router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)

### Encryption and Vault Errors
The encrypt router maps pikepdf exceptions and custom vault errors into structured JSON responses with explicit error codes such as incorrect password, invalid file, or wrong password.

**Section sources**
- [encrypt_router.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L200)

## Conclusion
ToolCEO’s backend follows a clear, extensible FastAPI architecture. Routers handle HTTP concerns, engines encapsulate domain logic, and the shared job system provides consistent async processing, progress tracking, and cancellation. External tools are integrated through platform-aware helpers, and the SSE progress pipeline gives clients reliable real-time feedback. The design balances simplicity with separation of concerns, making it straightforward to add new tool families while keeping the core request lifecycle predictable.