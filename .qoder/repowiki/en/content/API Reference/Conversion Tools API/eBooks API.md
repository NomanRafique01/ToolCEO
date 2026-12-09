# eBooks API

<cite>
**Referenced Files in This Document**
- [main.py](file://backend/main.py)
- [router.py](file://backend/tools/ebooks/router.py)
- [calibre_engine.py](file://backend/tools/ebooks/utils/calibre_engine.py)
- [pdf_epub_engine.py](file://backend/tools/ebooks/utils/pdf_epub_engine.py)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
- [sse_progress.py](file://backend/routers/sse_progress.py)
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
ToolCEO provides a single unified eBook conversion endpoint:

- **Method:** `POST`
- **Path:** `/api/ebooks/convert`
- **Purpose:** Convert an uploaded eBook file into another supported format using Calibre as the underlying engine, with optional custom semantic processing for PDF conversions.

The endpoint follows an asynchronous job model:

1. The client uploads a source file and specifies a target format.
2. The server immediately returns `202 Accepted` with a `job_id`.
3. The client polls `/api/progress/{job_id}` via Server-Sent Events to monitor progress.
4. Once the job reaches `done`, the client downloads the converted file from `/api/download/{job_id}`.

Supported formats are:

| Format | Description |
|---|---|
| `pdf` | Portable Document Format |
| `epub` | Open eBook standard |
| `mobi` | Kindle legacy eBook format |
| `azw3` | Amazon Kindle Format 8 |
| `fb2` | FictionBook 2 |
| `txt` | Plain text |
| `rtf` | Rich Text Format |

Every supported format can be converted to any other supported format, giving six-way conversion possibilities across these seven formats.

## Project Structure
The eBook conversion feature is implemented as a FastAPI router mounted under `/api`:

```mermaid
graph TB
    App["FastAPI application<br/>backend/main.py"] --> EbooksRouter["eBooks router<br/>backend/tools/ebooks/router.py"]
    EbooksRouter --> JobStore["Job store<br/>backend/jobs.py"]
    EbooksRouter --> Executor["Thread pool executor<br/>backend/job_executor.py"]
    EbooksRouter --> CalibreEngine["Calibre engine<br/>backend/tools/ebooks/utils/calibre_engine.py"]
    CalibreEngine --> PdfEpubEngine["PDF semantic engine<br/>backend/tools/ebooks/utils/pdf_epub_engine.py"]
    App --> ProgressRouter["Progress and download router<br/>backend/routers/sse_progress.py"]
```

**Diagram sources**
- [main.py:168-172](file://backend/main.py#L168-L172)
- [router.py:47-50](file://backend/tools/ebooks/router.py#L47-L50)
- [calibre_engine.py:320-380](file://backend/tools/ebooks/utils/calibre_engine.py#L320-L380)
- [sse_progress.py:1-25](file://backend/routers/sse_progress.py#L1-L25)

The route registration happens in the main application module, which includes the eBooks router under the `/api` prefix. The router itself does not contain Calibre implementation details; it delegates all conversion logic to `calibre_engine.py`.

**Section sources**
- [main.py:168-172](file://backend/main.py#L168-L172)
- [router.py:1-20](file://backend/tools/ebooks/router.py#L1-L20)

## Core Components

### Unified Conversion Endpoint
The endpoint accepts a multipart form with three fields:

| Field | Type | Required | Description |
|---|---|---:|---|
| `file` | File upload | Yes | Source eBook file. Its extension determines the input format. |
| `target_format` | String | Yes | Desired output format. Allowed values are `pdf`, `epub`, `mobi`, `azw3`, `fb2`, `txt`, and `rtf`. Leading dots are stripped. |
| `output_filename` | String or null | No | Optional desired filename. If omitted, the default is `<original-stem>.<target-format>`. Existing extensions are stripped before reuse. |

On success, the endpoint returns:

| Status | Response body | Meaning |
|---:|---|---|
| `202 Accepted` | `{"job_id": "<uuid>"}` | Conversion has been accepted and is running asynchronously. |
| `422 Unprocessable Entity` | Error detail | The requested conversion pair is unsupported. |

Example successful request:

```http
POST /api/ebooks/convert
Content-Type: multipart/form-data

file: document.pdf
target_format: epub
output_filename: my-book
```

Example response:

```json
{
  "job_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
}
```

**Section sources**
- [router.py:207-260](file://backend/tools/ebooks/router.py#L207-L260)

### Asynchronous Job Processing Model
When `/api/ebooks/convert` receives a valid request:

1. It reads the uploaded bytes into memory.
2. It derives the input format from the uploaded file extension.
3. It validates the source-to-target conversion pair.
4. It builds the final output filename.
5. It creates an in-memory job.
6. It submits `_run_job` to a thread-pool executor.
7. It immediately returns `202 Accepted`.

The background worker then performs the actual conversion.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Router as "eBooks router"
    participant Store as "Job store"
    participant Pool as "Thread pool"
    participant Engine as "Calibre engine"

    Client->>Router: POST /api/ebooks/convert
    Router->>Router: validate input and target format
    Router->>Store: create_job()
    Router->>Pool: submit _run_job(job_id, raw, ...)
    Router-->>Client: 202 {"job_id"}
    Pool->>Engine: run_conversion(input_path, output_path, target)
    Engine->>Engine: stream_progress(...)
    Engine-->>Pool: conversion complete
    Pool->>Store: set_done(result_bytes, filename, media_type)
```

**Diagram sources**
- [router.py:207-260](file://backend/tools/ebooks/router.py#L207-L260)
- [jobs.py:63-74](file://backend/jobs.py#L63-L74)
- [job_executor.py:18-29](file://backend/job_executor.py#L18-L29)

**Section sources**
- [router.py:207-260](file://backend/tools/ebooks/router.py#L207-L260)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

### SSE Progress and Download Endpoints
Two additional endpoints support the asynchronous workflow:

| Endpoint | Method | Purpose |
|---|---:|---|
| `/api/progress/{job_id}` | `GET` | Streams progress updates as Server-Sent Events. |
| `/api/download/{job_id}` | `GET` | Returns the finished conversion result once the job state is `done`. |
| `/api/cancel/{job_id}` | `POST` | Cancels a running job. |

SSE events have this structure:

| Field | Type | Description |
|---|---|---|
| `state` | String | One of `running`, `done`, or `error`. |
| `progress` | Integer | Value between `0` and `100`. |
| `filename` | String | Present when `state` is `done`. Suggested download filename. |
| `media_type` | String | Present when `state` is `done`. MIME type of the result. |
| `error` | String | Present when `state` is `error`. Human-readable error message. |

The download endpoint waits up to ten seconds for a completed result if the SSE completion event has arrived but the result is not yet available.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant SSE as "Progress SSE"
    participant Store as "Job store"
    participant Downloader as "Download endpoint"

    Client->>SSE: GET /api/progress/{job_id}
    loop Every ~0.25 seconds
        SSE->>Store: get_job_snapshot(job_id)
        Store-->>SSE: {state, progress, ...}
        SSE-->>Client: data: {...}
    end
    Note over Client,SSE: When state becomes "done", stop polling
    Client->>Downloader: GET /api/download/{job_id}
    Downloader->>Store: get_job_snapshot(include_result=true)
    Store-->>Downloader: {result, filename, media_type}
    Downloader-->>Client: Converted file bytes
```

**Diagram sources**
- [sse_progress.py:27-128](file://backend/routers/sse_progress.py#L27-L128)
- [jobs.py:76-110](file://backend/jobs.py#L76-L110)

**Section sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-110](file://backend/jobs.py#L1-L110)

### MIME Type Mapping
The eBooks router maps each supported output format to a MIME type returned by the download endpoint:

| Output format | MIME type |
|---|---|
| `epub` | `application/epub+zip` |
| `mobi` | `application/x-mobipocket-ebook` |
| `azw3` | `application/vnd.amazon.ebook` |
| `fb2` | `application/x-fictionbook+xml` |
| `txt` | `text/plain` |
| `rtf` | `application/rtf` |
| `pdf` | `application/pdf` |
| Unknown | `application/octet-stream` |

The MIME type is chosen at job completion time based on the normalized target format.

**Section sources**
- [router.py:57-68](file://backend/tools/ebooks/router.py#L57-L68)

### Temporary File Management
Each conversion job creates an isolated temporary directory under ToolCEO’s repo-local runtime directory:

- Runtime root: `.runtime/ebooks` relative to the backend package.
- Per-job directory: created with a `job_` prefix inside the runtime root.
- Input path: `<job_dir>/input.<extension>`.
- Output path: `<job_dir>/<output_filename>`.
- Calibre work directory: `<output_parent>/.calibre-runtime`, with separate `config`, `cache`, and `tmp` subdirectories.
- Cover images and intermediate EPUB files used by PDF-to-MOBI/AZW3 bridging are also written under Calibre’s work directory and cleaned up after use.

Temporary files are always deleted in a `finally` block, regardless of whether the conversion succeeds or fails.

```mermaid
flowchart TD
    Start["Conversion starts"] --> MkTemp["Create per-job temp directory"]
    MkTemp --> WriteInput["Write uploaded bytes to input file"]
    WriteInput --> LaunchEngine["Launch Calibre or semantic engine"]
    LaunchEngine --> Success{"Conversion succeeded?"}
    Success -->|Yes| ReadOutput["Read output bytes"]
    Success -->|No| MarkError["Mark job as error"]
    ReadOutput --> Finalize["Mark job done with filename and MIME type"]
    MarkError --> Cleanup["Delete temporary files"]
    Finalize --> Cleanup
    Cleanup --> End["Job cleanup complete"]
```

**Diagram sources**
- [router.py:83-206](file://backend/tools/ebooks/router.py#L83-L206)
- [calibre_engine.py:139-185](file://backend/tools/ebooks/utils/calibre_engine.py#L139-L185)

**Section sources**
- [router.py:83-206](file://backend/tools/ebooks/router.py#L83-L206)
- [calibre_engine.py:139-185](file://backend/tools/ebooks/utils/calibre_engine.py#L139-L185)

## Architecture Overview
The system separates concerns into four layers:

1. **HTTP layer:** FastAPI routers expose `/api/ebooks/convert`, `/api/progress/{job_id}`, `/api/download/{job_id}`, and `/api/cancel/{job_id}`.
2. **Job coordination layer:** `jobs.py` maintains in-memory job state, while `job_executor.py` provides a bounded thread pool.
3. **Conversion orchestration layer:** `router.py` handles request parsing, validation, filename construction, and lifecycle management.
4. **Engine layer:** `calibre_engine.py` implements Calibre integration and special-case optimization paths, delegating advanced PDF processing to `pdf_epub_engine.py`.

```mermaid
graph LR
    HTTP["FastAPI routes<br/>main.py + routers"] --> Orchestration["eBooks router<br/>router.py"]
    Orchestration --> Jobs["In-memory job registry<br/>jobs.py"]
    Orchestration --> Executor["ThreadPoolExecutor<br/>job_executor.py"]
    Orchestration --> Engine["Calibre engine<br/>calibre_engine.py"]
    Engine --> PDF["Semantic PDF engine<br/>pdf_epub_engine.py"]
    Engine --> Calibre["ebook-convert subprocess"]
    Jobs --> SSE["SSE progress + download<br/>sse_progress.py"]
```

**Diagram sources**
- [main.py:168-172](file://backend/main.py#L168-L172)
- [router.py:47-50](file://backend/tools/ebooks/router.py#L47-L50)
- [calibre_engine.py:320-380](file://backend/tools/ebooks/utils/calibre_engine.py#L320-L380)
- [sse_progress.py:27-128](file://backend/routers/sse_progress.py#L27-L128)

## Detailed Component Analysis

### eBook Conversion Router
The router is responsible for:

- Defining the `/ebooks` FastAPI router mounted under `/api`.
- Accepting multipart form submissions.
- Deriving input format from the uploaded file extension.
- Normalizing the target format by lowercasing and stripping leading dots.
- Validating the supported conversion matrix.
- Building the output filename.
- Submitting background work through the shared executor.
- Managing temporary directories and cleanup.
- Mapping output formats to MIME types.

It deliberately contains no Calibre-specific implementation. All Calibre calls go through `calibre_engine.run_conversion`, `stream_progress`, `validate_formats`, `cleanup_temp_files`, and `get_ebook_runtime_dir`.

#### Request Handling Flow
```mermaid
flowchart TD
    Receive["Receive POST /api/ebooks/convert"] --> ReadFile["Read uploaded file bytes"]
    ReadFile --> ParseFormat["Parse input format from file extension"]
    ParseFormat --> NormalizeTarget["Normalize target_format"]
    NormalizeTarget --> Validate["Validate supported conversion pair"]
    Validate --> BuildFilename["Build output_filename"]
    BuildFilename --> CreateJob["Create in-memory job"]
    CreateJob --> SubmitWorker["Submit _run_job to thread pool"]
    SubmitWorker --> ReturnAccepted["Return 202 Accepted with job_id"]
```

**Diagram sources**
- [router.py:207-260](file://backend/tools/ebooks/router.py#L207-L260)

**Section sources**
- [router.py:47-68](file://backend/tools/ebooks/router.py#L47-L68)
- [router.py:207-260](file://backend/tools/ebooks/router.py#L207-L260)

### Background Worker and Progress Tweening
The background worker `_run_job` performs five major steps:

1. Create a per-job temporary directory under the ebook runtime root.
2. Write uploaded bytes to `input.<extension>`.
3. Launch Calibre through `run_conversion`.
4. Stream Calibre progress and map it to a user-visible range.
5. Read the output file and mark the job done.
6. Clean up temporary files.

To avoid long periods where progress appears frozen—especially during large PDF conversions—the worker uses a tweening strategy:

- Calibre’s percentage is mapped from `0–100` to display range `5–89`.
- A background tween thread creeps the progress bar forward toward `89`.
- Tick intervals increase as progress approaches `89`:
  - Below `70`: fast movement.
  - `70–79`: medium movement.
  - `80–84`: slow movement.
  - `85–88`: very slow movement.
- When Calibre emits a real checkpoint, the tween stops, snaps to the real value, and restarts toward the ceiling.
- On completion, progress jumps to `95`, and `set_done` sets it to `100`.

This design improves perceived responsiveness without fabricating accurate conversion metrics.

```mermaid
flowchart TD
    Start["_run_job entry"] --> TempDir["Create job temp directory"]
    TempDir --> WriteInput["Write input file"]
    WriteInput --> Launch["Call run_conversion"]
    Launch --> Stream["Stream Calibre progress"]
    Stream --> Map["Map 0-100 → 5-89"]
    Map --> Tween["Start/stop tween thread"]
    Tween --> Checkpoint{"Real checkpoint received?"}
    Checkpoint -->|Yes| Snap["Snap to mapped checkpoint"]
    Checkpoint -->|No| ContinueTween["Continue creeping toward 89"]
    Snap --> Stream
    ContinueTween --> Stream
    Stream --> Done{"Conversion finished?"}
    Done -->|No| Stream
    Done -->|Yes| ReadOutput["Read output file"]
    ReadOutput --> SetDone["set_done(100, filename, mime)"]
    SetDone --> Cleanup["Cleanup temp files"]
```

**Diagram sources**
- [router.py:83-206](file://backend/tools/ebooks/router.py#L83-L206)

**Section sources**
- [router.py:83-206](file://backend/tools/ebooks/router.py#L83-L206)

### Calibre Engine Integration
The Calibre engine exposes the public API used by the router:

| Function | Responsibility |
|---|---|
| `get_calibre_binary()` | Locates the `ebook-convert` binary, preferring bundled binaries, then falling back to the system PATH. |
| `validate_formats(input_fmt, output_fmt)` | Raises `ValueError` when the conversion pair is unsupported. |
| `run_conversion(...)` | Chooses the appropriate conversion path and returns a process-like handle consumed by `stream_progress`. |
| `stream_progress(process)` | Parses Calibre stdout percentages and yields integer progress values. |
| `get_ebook_runtime_dir()` | Returns the writable `.runtime/ebooks` directory. |
| `cleanup_temp_files(*paths)` | Silently deletes specified files or directories. |

#### Supported Conversion Matrix
The engine defines explicit allowed targets per source format:

| Source | Allowed targets |
|---|---|
| `pdf` | `epub`, `mobi`, `azw3`, `fb2`, `txt`, `rtf` |
| `epub` | `pdf`, `mobi`, `azw3`, `fb2`, `txt`, `rtf` |
| `mobi` | `pdf`, `epub`, `azw3`, `fb2`, `txt`, `rtf` |
| `azw3` | `pdf`, `epub`, `mobi`, `fb2`, `txt`, `rtf` |
| `fb2` | `pdf`, `epub`, `mobi`, `txt`, `rtf`, `azw3` |
| `txt` | `pdf`, `epub`, `mobi`, `rtf`, `fb2`, `azw3` |
| `rtf` | `pdf`, `epub`, `mobi`, `txt`, `fb2`, `azw3` |

#### Special PDF Optimization Paths
Not every PDF conversion goes directly through Calibre:

| Path | Behavior |
|---|---|
| `pdf` → `epub` | Uses the semantic PDF engine instead of Calibre to preserve headings, lists, tables, code blocks, and inline styles. |
| `pdf` → `txt` | Uses the semantic PDF engine to reconstruct structured text rather than flattening table content. |
| `pdf` → `mobi` / `azw3` | Converts PDF to an intermediate EPUB using the semantic engine, then runs `ebook-convert` with Kindle-oriented options. |

For non-PDF conversions, Calibre’s `ebook-convert` subprocess is launched normally.

```mermaid
flowchart TD
    Input["run_conversion(input_path, target_format)"] --> Detect["Detect input and output formats"]
    Detect --> IsPdfEpub{"PDF → EPUB?"}
    IsPdfEpub -->|Yes| SemanticEpub["Use pdf_epub_engine.convert_pdf_to_epub"]
    IsPdfEpub -->|No| IsPdfTxt{"PDF → TXT?"}
    IsPdfTxt -->|Yes| SemanticTxt["Use pdf_epub_engine.convert_pdf_to_txt"]
    IsPdfTxt -->|No| IsPdfMobi{"PDF → MOBI/AZW3?"}
    IsPdfMobi -->|Yes| Bridge["Semantic EPUB → ebook-convert (Kindle profile)"]
    IsPdfMobi -->|No| Direct["Direct ebook-convert subprocess"]
    SemanticEpub --> AlreadyDone["_AlreadyDoneProcess sentinel"]
    SemanticTxt --> AlreadyDone
    Bridge --> AlreadyDone
    Direct --> Popen["subprocess.Popen handle"]
    AlreadyDone --> Stream["stream_progress yields 100"]
    Popen --> Stream
```

**Diagram sources**
- [calibre_engine.py:340-520](file://backend/tools/ebooks/utils/calibre_engine.py#L340-L520)

**Section sources**
- [calibre_engine.py:1-40](file://backend/tools/ebooks/utils/calibre_engine.py#L1-L40)
- [calibre_engine.py:139-185](file://backend/tools/ebooks/utils/calibre_engine.py#L139-L185)
- [calibre_engine.py:300-380](file://backend/tools/ebooks/utils/calibre_engine.py#L300-L380)
- [calibre_engine.py:340-520](file://backend/tools/ebooks/utils/calibre_engine.py#L340-L520)

### Semantic PDF Engine
The semantic PDF engine replaces Calibre’s default PDF processing for selected paths. It performs layout analysis and structural classification:

- Headings (`H1`, `H2`, `H3`)
- Paragraphs
- List items with nesting levels
- Code blocks
- Tables
- Images
- Horizontal rules
- Inline styling such as bold, italic, underline, strikethrough, subscript, and superscript

It uses layout analysis libraries to detect glyph positions, font sizes, indentation, and visual markers like bullets. It then serializes results into EPUB3 structures or plain text depending on the target.

This engine is especially important because Calibre’s default PDF converter tends to flatten tables and lose monospace formatting.

**Section sources**
- [pdf_epub_engine.py:1-60](file://backend/tools/ebooks/utils/pdf_epub_engine.py#L1-L60)

### Job Store and Background Progress Monitor
The job store maintains an in-memory dictionary of jobs protected by a lock. Each job tracks:

- `id`
- `state`: `pending`, `running`, `done`, or `error`
- `progress`: `0–100`
- `result`: output bytes when done
- `filename`: suggested download name
- `media_type`: MIME type
- `destination_dir`: optional destination metadata
- `error`: human-readable error message
- `created_at` and `updated_at`: monotonic timestamps
- `cancel_event` and `cancelled`: cancellation state

A background monitor thread keeps visible progress moving for long native operations that cannot report granular milestones. It increments progress by one every interval until it reaches `94`, preventing the UI from appearing stuck.

**Section sources**
- [jobs.py:1-110](file://backend/jobs.py#L1-L110)

### Thread Pool Executor
Long-running conversion jobs are executed through a shared `ThreadPoolExecutor`. The worker count is derived from CPU count, clamped between `4` and `8`, unless overridden by the `TOOLCEO_MAX_PARALLEL_JOBS` environment variable.

This avoids unbounded fanout while allowing enough parallelism for CPU-intensive or external-tool-bound conversions.

**Section sources**
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Dependency Analysis
The eBook conversion subsystem has clear directional dependencies:

```mermaid
graph TD
    Main["backend/main.py"] --> Router["tools/ebooks/router.py"]
    Router --> Jobs["backend/jobs.py"]
    Router --> Executor["backend/job_executor.py"]
    Router --> Calibre["tools/ebooks/utils/calibre_engine.py"]
    Calibre --> PdfEngine["tools/ebooks/utils/pdf_epub_engine.py"]
    Main --> Progress["routers/sse_progress.py"]
    Progress --> Jobs
```

Key relationships:

- `main.py` mounts both the eBooks router and the progress router under `/api`.
- `router.py` depends on `jobs.py`, `job_executor.py`, and `calibre_engine.py`.
- `calibre_engine.py` conditionally imports `pdf_epub_engine.py` only for PDF optimization paths.
- `sse_progress.py` reads from `jobs.py` but does not write to the conversion pipeline.
- There is no circular dependency among these modules.

**Diagram sources**
- [main.py:61-61](file://backend/main.py#L61-L61)
- [main.py:170-171](file://backend/main.py#L170-L171)
- [router.py:47-50](file://backend/tools/ebooks/router.py#L47-L50)
- [calibre_engine.py:358-375](file://backend/tools/ebooks/utils/calibre_engine.py#L358-L375)

**Section sources**
- [main.py:61-61](file://backend/main.py#L61-L61)
- [main.py:170-171](file://backend/main.py#L170-L171)
- [router.py:47-50](file://backend/tools/ebooks/router.py#L47-L50)
- [calibre_engine.py:358-375](file://backend/tools/ebooks/utils/calibre_engine.py#L358-L375)

## Performance Considerations
Several performance-related behaviors are built into the eBook conversion flow:

- **Asynchronous submission:** The HTTP handler returns immediately after accepting the job. Heavy conversion work runs in a background thread.
- **Bounded concurrency:** The thread pool limits concurrent conversions to prevent resource exhaustion.
- **Large PDF handling:** The semantic PDF engine avoids Calibre’s less capable default PDF conversion for `pdf → epub` and `pdf → txt`.
- **Intermediate file cleanup:** Temporary EPUBs and cover images created during `pdf → mobi`/`pdf → azw3` bridging are explicitly removed.
- **Progress responsiveness:** Tweening ensures the progress bar remains visually active even when Calibre emits sparse checkpoints.
- **Subprocess timeout:** Calibre conversions use a fixed timeout constant to bound execution time.

Operational recommendations:

- For very large PDFs, expect longer conversion times.
- Avoid submitting many large conversions simultaneously if disk I/O or Calibre resources become a bottleneck.
- Monitor `.runtime/ebooks` for temporary files if debugging storage growth.
- Use `TOOLCEO_MAX_PARALLEL_JOBS` to tune concurrency when deploying in constrained environments.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Unsupported Format Combination
If the requested conversion is not allowed, the router raises an HTTP `422` error.

Common causes:

- Invalid `target_format`.
- Missing or unrecognized file extension.
- Mismatched case or extra leading dot in `target_format`.

Resolution:

- Ensure `target_format` is one of `pdf`, `epub`, `mobi`, `azw3`, `fb2`, `txt`, or `rtf`.
- Ensure the uploaded file has a recognized extension matching its actual content.
- Review the supported conversion matrix in the Calibre engine.

**Section sources**
- [router.py:230-243](file://backend/tools/ebooks/router.py#L230-L243)
- [calibre_engine.py:310-340](file://backend/tools/ebooks/utils/calibre_engine.py#L310-L340)

### Calibre Binary Not Found
For conversions that require `ebook-convert`, the engine checks:

1. Bundled binary location under the platform-specific resources directory.
2. System PATH via `shutil.which`.

If neither is found, the engine raises a runtime error indicating that Calibre must be installed or the bundled binary must be placed under `resources/calibre/<platform>/`.

Resolution:

- Install Calibre so `ebook-convert` is available on PATH.
- Place the bundled binary in the expected platform directory.
- Verify the installation using the Calibre documentation.

**Section sources**
- [calibre_engine.py:300-320](file://backend/tools/ebooks/utils/calibre_engine.py#L300-L320)
- [calibre_engine.py:440-465](file://backend/tools/ebooks/utils/calibre_engine.py#L440-L465)

### Large PDF Conversions Appear Stuck
The UI may appear frozen near the end of a large PDF conversion because:

- Calibre emits sparse progress checkpoints.
- The tween ceiling is intentionally capped below `100` until completion.
- Near `89%`, tween ticks become slower to avoid jumping too quickly to completion.

Behavior:

- Real Calibre checkpoints snap the displayed progress.
- The tween thread keeps the bar moving until the engine reports completion.
- Final completion moves progress to `95`, then `100`.

Recommendation:

- Do not cancel repeatedly; allow the tween and Calibre to finish.
- For extremely large PDFs, consider converting to `txt` first for faster extraction, or reduce PDF complexity before conversion.

**Section sources**
- [router.py:105-165](file://backend/tools/ebooks/router.py#L105-L165)

### Job Not Found During Progress Polling
If the client polls `/api/progress/{job_id}` with an invalid or expired job ID, the SSE stream returns an error event stating that the job was not found.

Resolution:

- Verify that the `job_id` came from the initial `202 Accepted` response.
- Restart the conversion flow if the job has already been garbage-collected.

**Section sources**
- [sse_progress.py:27-65](file://backend/routers/sse_progress.py#L27-L65)

### Download Fails Before Completion
The download endpoint waits up to ten seconds for a completed result if the SSE completion event arrived before the result was stored.

If the job is still running or never completes, the endpoint returns `404` with a “not ready or not found” detail.

Resolution:

- Wait for the SSE event with `state: "done"` before downloading.
- Check the job state if the download endpoint returns an error.
- Inspect the `error` field if the job reached `error` state.

**Section sources**
- [sse_progress.py:90-128](file://backend/routers/sse_progress.py#L90-L128)
- [jobs.py:112-125](file://backend/jobs.py#L112-L125)

### Temporary Files Are Not Cleaned Up
Temporary files should be removed in the worker’s `finally` block. If they remain:

- Check whether the background thread crashed before reaching cleanup.
- Inspect `.runtime/ebooks` for leftover `job_*` directories.
- Confirm that the worker did not raise an exception outside the try/finally scope.

Best practice:

- Treat `.runtime/ebooks` as disposable runtime data.
- Implement periodic cleanup of orphaned job directories at the deployment level if necessary.

**Section sources**
- [router.py:198-206](file://backend/tools/ebooks/router.py#L198-L206)
- [calibre_engine.py:139-185](file://backend/tools/ebooks/utils/calibre_engine.py#L139-L185)

## Conclusion
ToolCEO’s eBook conversion API provides a clean, unified entry point for converting between seven common eBook formats. The design separates HTTP concerns, background job coordination, and Calibre integration, making the system easier to extend and debug.

Key takeaways:

- Use `POST /api/ebooks/convert` to start a conversion.
- Handle `202 Accepted` and poll `/api/progress/{job_id}` via SSE.
- Download the result from `/api/download/{job_id}` after receiving `state: "done"`.
- Respect the supported format matrix and MIME mappings.
- Account for large-file latency, Calibre availability, and temporary file cleanup.
- Prefer the semantic PDF engine paths for better structural fidelity when converting PDFs.