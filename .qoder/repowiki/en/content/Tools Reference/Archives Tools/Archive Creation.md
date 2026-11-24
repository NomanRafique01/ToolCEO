# Archive Creation

<cite>
**Referenced Files in This Document**   
- [README.md](file://README.md)
- [backend/tools/archives/router.py](file://backend/tools/archives/router.py)
- [backend/tools/archives/engine.py](file://backend/tools/archives/engine.py)
- [backend/jobs.py](file://backend/jobs.py)
- [backend/job_executor.py](file://backend/job_executor.py)
- [backend/platform_tools.py](file://backend/platform_tools.py)
- [frontend/tools/archives/archive_create.js](file://frontend/tools/archives/archive_create.js)
- [frontend/tools/archives/archive_create.css](file://frontend/tools/archives/archive_create.css)
- [frontend/scripts/archives.js](file://frontend/scripts/archives.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Supported Formats and Backend Engine](#supported-formats-and-backend-engine)
7. [Frontend Interface](#frontend-interface)
8. [Job-Based Processing Model](#job-based-processing-model)
9. [Security Considerations](#security-considerations)
10. [Practical Examples](#practical-examples)
11. [Troubleshooting Guide](#troubleshooting-guide)
12. [Performance Considerations](#performance-considerations)
13. [Conclusion](#conclusion)

## Introduction
This document explains the archive creation feature in ToolCEO: how users create archives from multiple files and folders, which formats are supported, how the backend integrates with 7-Zip and optional RAR tools, and how the frontend presents file selection, format options, output naming, progress tracking, and cancellation. It also covers error handling for unsupported formats or missing system dependencies, path validation to prevent directory traversal attacks, and practical workflows such as creating password-protected ZIP archives, preserving relative folder paths inside the archive, and compressing large folder structures.

ToolCEO is described as an offline file conversion tool that runs a local FastAPI service on `127.0.0.1`, processes data locally, and supports background jobs with Server-Sent Events (SSE) progress streaming. The Archives category includes create, extract, convert, split, merge, protect, and duplicate utilities.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)

## Project Structure
The archive creation feature spans three layers:

- **Frontend**: Electron-hosted web UI under `frontend/tools/archives/` handles user interaction, file picking, thumbnails, format selection, and SSE progress.
- **Backend API**: FastAPI router under `backend/tools/archives/router.py` exposes `/archives/create`, `/archives/cancel/{job_id}`, and related endpoints.
- **Engine**: `backend/tools/archives/engine.py` performs the actual archive work by invoking 7-Zip via `subprocess`, with special handling for ISO and RAR.
- **Jobs and Executor**: `backend/jobs.py` tracks job state and progress; `backend/job_executor.py` provides a bounded thread pool.
- **Platform Tools**: `backend/platform_tools.py` locates external binaries and configures subprocess behavior so child processes run silently on Windows.

```mermaid
graph TB
    FE_UI["Frontend Archive Create UI<br/>archive_create.js"]
    FE_CSS["Archive Create Styles<br/>archive_create.css"]
    FE_NAV["Archives Category Navigation<br/>archives.js"]
    API_CREATE["FastAPI /archives/create<br/>router.py"]
    JOB_STORE["In-Memory Job Store<br/>jobs.py"]
    EXECUTOR["ThreadPoolExecutor<br/>job_executor.py"]
    ENGINE["Archive Engine<br/>engine.py"]
    PLATFORM["Platform Binary Discovery<br/>platform_tools.py"]
    SEVENZIP["7-Zip Media Module Binary"]
    RAREXE["Optional rar.exe"]

    FE_UI --> API_CREATE
    FE_CSS --> FE_UI
    FE_NAV --> FE_UI
    API_CREATE --> JOB_STORE
    API_CREATE --> EXECUTOR
    EXECUTOR --> ENGINE
    ENGINE --> PLATFORM
    ENGINE --> SEVENZIP
    ENGINE --> RAREXE
```

**Diagram sources**
- [frontend/tools/archives/archive_create.js:1-120](file://frontend/tools/archives/archive_create.js#L1-L120)
- [frontend/tools/archives/archive_create.css:1-60](file://frontend/tools/archives/archive_create.css#L1-L60)
- [frontend/scripts/archives.js:1-40](file://frontend/scripts/archives.js#L1-L40)
- [backend/tools/archives/router.py:1-40](file://backend/tools/archives/router.py#L1-L40)
- [backend/jobs.py:1-60](file://backend/jobs.py#L1-L60)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/tools/archives/engine.py:1-60](file://backend/tools/archives/engine.py#L1-L60)
- [backend/platform_tools.py:1-40](file://backend/platform_tools.py#L1-L40)

**Section sources**
- [frontend/tools/archives/archive_create.js:1-60](file://frontend/tools/archives/archive_create.js#L1-L60)
- [frontend/tools/archives/archive_create.css:1-60](file://frontend/tools/archives/archive_create.css#L1-L60)
- [frontend/scripts/archives.js:1-40](file://frontend/scripts/archives.js#L1-L40)
- [backend/tools/archives/router.py:1-40](file://backend/tools/archives/router.py#L1-L40)
- [backend/jobs.py:1-60](file://backend/jobs.py#L1-L60)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/tools/archives/engine.py:1-60](file://backend/tools/archives/engine.py#L1-L60)
- [backend/platform_tools.py:1-40](file://backend/platform_tools.py#L1-L40)

## Core Components
- **Archive creation endpoint**: Accepts uploaded files, archive format, optional output filename, and optional relative path mapping. Returns a job ID immediately.
- **Archive engine**: Validates inputs, constructs 7-Zip commands, streams progress from stdout, supports cancellation, and returns archive bytes plus suggested filename and media type.
- **Job store**: Tracks job state (`pending`, `running`, `done`, `error`), numeric progress, result payload, filename, media type, destination directory, cancellation event, and timestamps.
- **Job executor**: Runs long-running operations in a bounded thread pool whose worker count defaults between 4 and 8 based on CPU count and an optional environment variable.
- **Frontend create panel**: Shows selected files as draggable cards with thumbnails, derives a suggested output filename, allows editing the name, and submits through `FormData`.
- **Progress and cancellation**: Frontend opens an SSE stream to `/api/progress/{job_id}`, updates the UI ring, and posts to `/archives/cancel/{job_id}` when the user cancels.

**Section sources**
- [backend/tools/archives/router.py:40-120](file://backend/tools/archives/router.py#L40-L120)
- [backend/tools/archives/engine.py:60-160](file://backend/tools/archives/engine.py#L60-L160)
- [backend/jobs.py:1-120](file://backend/jobs.py#L1-L120)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [frontend/tools/archives/archive_create.js:220-529](file://frontend/tools/archives/archive_create.js#L220-L529)

## Architecture Overview
The archive creation flow follows a clear request → job → engine → external binary pipeline.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend Archive Create"
    participant API as "FastAPI /archives/create"
    participant Jobs as "Job Store"
    participant Pool as "ThreadPoolExecutor"
    participant Engine as "Archive Engine"
    participant Z7 as "7-Zip Binary"

    User->>FE: Select files and choose archive format
    FE->>API: POST /archives/create with FormData
    API->>Jobs: create_job()
    API-->>FE: { job_id }
    API->>Pool: submit(_run_job)
    Pool->>Engine: create_archive(items, format, output_name, progress_cb, cancel_event)
    Engine->>Z7: Run compression command
    Z7-->>Engine: stdout progress lines
    Engine->>Jobs: set_progress(job_id, pct)
    Jobs-->>FE: SSE events with progress/state
    Engine-->>API: result bytes, filename, media_type
    API->>Jobs: set_done(job_id, result, filename, media_type)
    FE-->>User: Download created archive
```

**Diagram sources**
- [backend/tools/archives/router.py:40-120](file://backend/tools/archives/router.py#L40-L120)
- [backend/tools/archives/engine.py:60-160](file://backend/tools/archives/engine.py#L60-L160)
- [backend/jobs.py:60-160](file://backend/jobs.py#L60-L160)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [frontend/tools/archives/archive_create.js:430-529](file://frontend/tools/archives/archive_create.js#L430-L529)

**Section sources**
- [backend/tools/archives/router.py:40-120](file://backend/tools/archives/router.py#L40-L120)
- [backend/tools/archives/engine.py:60-160](file://backend/tools/archives/engine.py#L60-L160)
- [backend/jobs.py:60-160](file://backend/jobs.py#L60-L160)
- [frontend/tools/archives/archive_create.js:430-529](file://frontend/tools/archives/archive_create.js#L430-L529)

## Detailed Component Analysis

### Archive Creation Endpoint
The `/archives/create` endpoint:
- Accepts multiple uploaded files.
- Accepts `archive_format` as a form field.
- Accepts an optional `output_filename`.
- Accepts an optional JSON list of `relative_paths` that maps each upload to a path used inside the archive.
- Builds items as `(bytes, name)` tuples.
- Creates a job and submits `_run_job` to the shared executor.
- Returns HTTP 202 with `{ job_id }`.

Error handling:
- Invalid `relative_paths` JSON is treated as an empty list.
- If index is out of bounds, the upload filename is used instead.
- Missing or invalid archive format will be handled by the engine; the endpoint itself delegates errors to the job store.

**Section sources**
- [backend/tools/archives/router.py:40-120](file://backend/tools/archives/router.py#L40-L120)

### Archive Engine
The engine centralizes archive logic. For creation, it:
- Resolves the appropriate executable or library depending on format.
- Validates input size and item count where relevant.
- Constructs 7-Zip command-line arguments using `find_7zip()` and `get_subprocess_kwargs()`.
- Streams progress by parsing percentage tokens from 7-Zip’s stdout.
- Raises `ArchiveCancelled` when the job cancellation event is set.
- Converts process exit codes and stderr-like stdout messages into Python exceptions or warnings.
- Returns `(result_bytes, filename, media_type)`.

Key behaviors:
- 7-Zip is the primary creation mechanism for ZIP, TAR, 7Z, WIM, and compressed TAR variants.
- ISO creation uses a separate code path because 7-Zip cannot create ISO images.
- RAR creation uses `rar.exe` when available.
- Password protection during creation is supported for formats backed by 7-Zip or RAR through dedicated protect/unlock routes and engine functions.

**Section sources**
- [backend/tools/archives/engine.py:1-160](file://backend/tools/archives/engine.py#L1-L160)
- [backend/platform_tools.py:1-40](file://backend/platform_tools.py#L1-L40)

### Job Store and Progress Monitor
The job store is an in-memory registry protected by a reentrant lock. Each job has:
- A UUID `id`.
- `state`: pending, running, done, or error.
- `progress`: integer 0–100.
- `result`: output bytes for completed jobs.
- `filename` and `media_type` for downloads.
- Optional metadata such as `destination_dir`, sizes, and saved percent.
- `cancel_event`: a threading event used by engines to stop work.
- Timestamps for monitoring.

A background monitor increments visible progress for long native phases that do not report granular milestones, capping progress at 94% until completion.

**Section sources**
- [backend/jobs.py:1-120](file://backend/jobs.py#L1-L120)

### Job Executor
The executor creates a `ThreadPoolExecutor` with a default worker count derived from `os.cpu_count()` and clamped between 4 and 8. An environment variable `TOOLCEO_MAX_PARALLEL_JOBS` can override this. All archive jobs run in these threads, allowing cancellation and progress updates while keeping unrelated tools responsive.

**Section sources**
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

### Frontend Create Panel
The create panel:
- Renders a scrollable thumbnail strip for selected files.
- Supports drag-to-reorder.
- Shows badges for directories, PDFs, images, ebooks, archives, and generic files.
- Derives a suggested output filename from the first file and selected format.
- Allows editing the output filename before submission.
- Submits files as `FormData` with fields:
  - `files`
  - `archive_format`
  - `output_filename`
  - `relative_paths`

After submission:
- The panel is removed.
- A progress ring is shown.
- An SSE stream connects to `/api/progress/{job_id}`.
- On success, the download helper is invoked.
- On error, an error message is shown.
- Cancellation closes the stream, calls `/archives/cancel/{job_id}`, removes the panel, and shows a notification.

**Section sources**
- [frontend/tools/archives/archive_create.js:220-529](file://frontend/tools/archives/archive_create.js#L220-L529)

### Frontend Styles
The CSS defines:
- Drop zone behavior when thumbnails are present.
- Scrollable thumb strip with GPU-friendly scrolling.
- Card layout with ordinal badges, drag hints, hover effects, and theme colors.
- Thumbnail frames for images, PDFs, ebook badges, archive icons, and folder indicators.
- Custom scrollbar styling tied to the active tool color.

These styles make large batches of files easier to inspect and reorder before compression.

**Section sources**
- [frontend/tools/archives/archive_create.css:1-200](file://frontend/tools/archives/archive_create.css#L1-L200)

### Archives Category Navigation
The archives navigation module registers archive-related tools, highlights the selected card, and routes ZIP files to the extractor. It also contains SVG icons for create, extract, convert, and utility tools, including the “Files to ZIP”, “Files to TAR”, “Files to 7Z”, “Folder to ZIP”, “Files to RAR”, “Files to TAR.GZ/BZ2/XZ”, and “Files to WIM” entries.

**Section sources**
- [frontend/scripts/archives.js:1-176](file://frontend/scripts/archives.js#L1-L176)

## Supported Formats and Backend Engine
The engine declares supported formats through a configuration structure:

| Format | Suffix | Media Type | Notes |
|---|---|---|---|
| ZIP | `.zip` | `application/zip` | Created via 7-Zip |
| TAR | `.tar` | `application/x-tar` | Created via 7-Zip |
| 7Z | `.7z` | `application/x-7z-compressed` | Created via 7-Zip |
| TAR.GZ | `.tar.gz` | `application/gzip` | Uses 7-Zip with tar wrapper |
| TAR.BZ2 | `.tar.bz2` | `application/x-bzip2` | Uses 7-Zip with tar wrapper |
| TAR.XZ | `.tar.xz` | `application/x-xz` | Uses 7-Zip with tar wrapper |
| WIM | `.wim` | `application/x-ms-wim` | Created via 7-Zip |
| ISO | `.iso` | `application/x-iso9660-image` | Not created via 7-Zip; handled separately |
| RAR | `.rar` | `application/vnd.rar` | Not created via 7-Zip; handled via `rar.exe` |

Important details:
- Compressed TAR variants use a `wrapper` flag indicating they should be built through tar-style processing rather than plain 7-Zip archive creation.
- ISO creation is explicitly separated because 7-Zip cannot create ISO images.
- RAR creation is separated because it requires `rar.exe`.
- The maximum number of input items is capped at 5000, and total archive byte checks exist in extraction and inspection paths.
- Compression levels are controlled by 7-Zip command-line parameters constructed by the engine; the public create route does not expose a user-facing compression-level parameter.

**Section sources**
- [backend/tools/archives/engine.py:12-40](file://backend/tools/archives/engine.py#L12-L40)

## Frontend Interface
The frontend interface centers around the archive create tool family. Available tool IDs include:
- `archive-files-zip`
- `archive-files-tar`
- `archive-files-tar-gz`
- `archive-files-tar-bz2`
- `archive-files-7z`
- `archive-folder-zip`
- `archive-folder-7z`
- `archive-files-rar`
- `archive-files-tar-xz`
- `archive-files-wim`

Each maps to a backend format:
- File-based tools support ZIP, TAR, TAR.GZ, TAR.BZ2, 7Z, RAR, TAR.XZ, and WIM.
- Folder-based tools currently map to ZIP and 7Z.

The UI:
- Accepts single files or whole folders through `webkitRelativePath`.
- Deduplicates files by resolved file path.
- Generates thumbnails for PDFs and images.
- Renders archive and folder badges for non-previewable types.
- Lets users reorder items before compression.
- Automatically appends the correct extension if the user omits it.

```mermaid
flowchart TD
    Start(["User opens archive create tool"]) --> Pick["Pick files or folder"]
    Pick --> Thumbnails["Resolve thumbnails and badges"]
    Thumbnails --> Queue["Render draggable queue"]
    Queue --> Name["Edit output filename"]
    Name --> Submit["Submit FormData"]
    Submit --> SSE["Open SSE progress stream"]
    SSE --> Running{"Progress < 100?"}
    Running -->|Yes| Update["Update progress ring and bar"]
    Update --> Running
    Running -->|No| Done{"State is done?"}
    Done -->|Yes| Download["Show download"]
    Done -->|No| Error["Show error"]
```

**Diagram sources**
- [frontend/tools/archives/archive_create.js:220-529](file://frontend/tools/archives/archive_create.js#L220-L529)

**Section sources**
- [frontend/tools/archives/archive_create.js:1-120](file://frontend/tools/archives/archive_create.js#L1-L120)
- [frontend/tools/archives/archive_create.js:220-529](file://frontend/tools/archives/archive_create.js#L220-L529)

## Job-Based Processing Model
Archive creation uses a job-based model:

1. **Submission**: The frontend posts files and receives a `job_id`.
2. **Background execution**: `_run_job` runs in a thread pool worker.
3. **Progress updates**: The engine calls the progress callback, which writes to the job store.
4. **Streaming**: The frontend listens to SSE events and updates the UI without freezing.
5. **Completion**: The job is marked done with result bytes, filename, and media type.
6. **Cancellation**: The frontend sends a cancel request; the engine detects the cancellation event and raises `ArchiveCancelled`.

```mermaid
classDiagram
    class Job {
        +string id
        +string state
        +int progress
        +bytes result
        +string filename
        +string media_type
        +string destination_dir
        +string error
        +float created_at
        +float updated_at
        +Event cancel_event
        +bool cancelled
    }

    class JobStore {
        +create_job() Job
        +set_progress(job_id, pct) void
        +set_done(job_id, result, filename, media_type) void
        +set_error(job_id, message) void
        +cancel_job(job_id) bool
        +is_cancelled(job_id) bool
        +set_cancelled(job_id) void
    }

    class ThreadPoolExecutor {
        +submit(task, *args) void
    }

    class ArchiveEngine {
        +create_archive(items, format, output_name, progress_cb, cancel_event) tuple
    }

    JobStore --> Job : "stores"
    ThreadPoolExecutor --> ArchiveEngine : "executes"
    ArchiveEngine --> JobStore : "updates progress and state"
```

**Diagram sources**
- [backend/jobs.py:1-120](file://backend/jobs.py#L1-L120)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/tools/archives/engine.py:60-160](file://backend/tools/archives/engine.py#L60-L160)

**Section sources**
- [backend/jobs.py:1-120](file://backend/jobs.py#L1-L120)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/tools/archives/router.py:40-120](file://backend/tools/archives/router.py#L40-L120)
- [frontend/tools/archives/archive_create.js:430-529](file://frontend/tools/archives/archive_create.js#L430-L529)

## Security Considerations
The archive engine applies several security controls:

- **Input path validation**: Before adding files to an archive, relative names are normalized and validated. Empty names, absolute paths, null bytes, `.` segments, `..` segments, and Windows drive-letter prefixes are rejected.
- **Extraction path validation**: After extracting archives, the engine walks the extracted tree and verifies every resolved file path stays inside the intended destination directory.
- **ISO creation separation**: Because 7-Zip cannot create ISO images, ISO handling is isolated from the main 7-Zip creation path.
- **Binary discovery safety**: External binary lookup uses platform-specific helpers rather than untrusted user input.
- **Silent subprocess execution**: On Windows, subprocesses are launched without console windows to avoid leaking UI artifacts and reduce attack surface from unexpected interactive prompts.

For directory traversal prevention during extraction, the engine raises a security violation error if any extracted file escapes the target directory. During creation, unsafe member names are rejected early.

**Section sources**
- [backend/tools/archives/engine.py:60-120](file://backend/tools/archives/engine.py#L60-L120)
- [backend/tools/archives/engine.py:300-480](file://backend/tools/archives/engine.py#L300-L480)
- [backend/platform_tools.py:1-80](file://backend/platform_tools.py#L1-L80)

## Practical Examples

### Creating a ZIP Archive from Multiple Files
Steps:
1. Open the “Files to ZIP” tool.
2. Drag or select multiple files.
3. Optionally edit the suggested output filename.
4. Click “Create ZIP archive”.
5. Wait for the progress ring to reach completion.
6. Download the resulting ZIP file.

Behavior:
- Each selected file is added to the archive.
- The relative path mapping is taken from `filePath(item.file)`, which prefers `webkitRelativePath` for folder picks and falls back to `file.name`.
- The backend stores items as `(bytes, name)` pairs and passes them to the engine.

**Section sources**
- [frontend/tools/archives/archive_create.js:220-529](file://frontend/tools/archives/archive_create.js#L220-L529)
- [backend/tools/archives/router.py:80-120](file://backend/tools/archives/router.py#L80-L120)

### Creating a Password-Protected ZIP Archive
Password protection is provided through a dedicated protect endpoint rather than the basic create endpoint:
1. Use the archive protect workflow.
2. Upload an existing archive.
3. Provide a password.
4. Choose ZIP as the output format.
5. Optionally enable header encryption.
6. Start the job and wait for completion.

Notes:
- ZIP uses AES-256 via 7-Zip.
- Header encryption is more strongly associated with 7Z, but the protect route accepts both formats.
- Unprotecting is supported through the unlock endpoint.

**Section sources**
- [backend/tools/archives/router.py:320-420](file://backend/tools/archives/router.py#L320-L420)

### Organizing Files with Relative Paths Inside the Archive
When a folder is selected:
- Each file carries a `webkitRelativePath` representing its location inside the selected folder.
- The frontend serializes all queued items’ file paths into `relative_paths`.
- The backend maps each upload to the corresponding path, falling back to the upload filename when no mapping exists.

Result:
- Folder structure is preserved inside the archive according to the relative paths supplied by the browser.

**Section sources**
- [frontend/tools/archives/archive_create.js:1-60](file://frontend/tools/archives/archive_create.js#L1-L60)
- [frontend/tools/archives/archive_create.js:220-340](file://frontend/tools/archives/archive_create.js#L220-L340)
- [backend/tools/archives/router.py:80-120](file://backend/tools/archives/router.py#L80-L120)

### Compressing Large Folder Structures
Recommended approach:
- Use a folder picker rather than selecting many individual files.
- Prefer 7Z or ZIP for broad compatibility.
- Monitor the SSE progress ring; the UI remains responsive because the backend runs in a thread pool.
- Cancel the operation if needed.

Constraints:
- The engine caps input items at 5000.
- Very large archives may take significant time and disk space.
- Unsupported formats or missing binaries will surface as job errors.

**Section sources**
- [backend/tools/archives/engine.py:24-40](file://backend/tools/archives/engine.py#L24-L40)
- [frontend/tools/archives/archive_create.js:430-529](file://frontend/tools/archives/archive_create.js#L430-L529)

## Troubleshooting Guide

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Backend reports 7-Zip is unavailable | Media Module or 7-Zip binary is missing | Install the required module through ToolCEO or install the Media Module as documented by the application. |
| RAR creation fails | `rar.exe` is not installed | Install RAR or choose another supported format such as ZIP or 7Z. |
| ISO creation does not produce expected results | ISO creation is handled separately from 7-Zip | Use the ISO-specific code path or convert after creation if necessary. |
| Incorrect password error | Wrong password supplied to inspect, extract, protect, or unlock | Verify the password and retry. |
| Unsupported archive error | Input is not a valid archive or is corrupted | Validate the source file and try again. |
| Directory traversal error during extraction | Archive contains malicious paths escaping the destination | Do not extract untrusted archives directly into important directories; rely on the built-in validation. |
| Progress freezes near a middle value | Long native phase does not emit granular progress | The job monitor smooths progress up to 94%; wait for completion or cancel if needed. |
| Cancellation does not stop immediately | External process termination is cooperative | Allow a short delay; the engine terminates the subprocess and raises `ArchiveCancelled`. |

**Section sources**
- [backend/tools/archives/engine.py:60-160](file://backend/tools/archives/engine.py#L60-L160)
- [backend/jobs.py:100-225](file://backend/jobs.py#L100-L225)
- [backend/tools/archives/router.py:40-120](file://backend/tools/archives/router.py#L40-L120)

## Performance Considerations
- **Thread pool sizing**: Default workers are between 4 and 8, balancing parallel native operations against contention. Tune with `TOOLCEO_MAX_PARALLEL_JOBS`.
- **Process I/O**: A daemon reader thread drains 7-Zip stdout so the main thread can poll cancellation every 100 milliseconds.
- **Large queues**: The UI batches thumbnail resolution to keep rendering smooth.
- **Memory**: Uploaded files are read into memory before being passed to the backend; very large batches increase RAM usage.
- **Compression speed vs ratio**: Users cannot select a custom compression level through the create route; the engine uses 7-Zip defaults per format. Higher compression may slow down large archives.

[No sources needed since this section provides general guidance]

## Conclusion
ToolCEO’s archive creation feature combines a clean frontend experience with a robust backend engine. Users can create ZIP, TAR, 7Z, TAR.GZ, TAR.BZ2, TAR.XZ, WIM, ISO, and RAR archives from multiple files and folders. The backend relies on 7-Zip for most formats, with ISO and RAR handled through separate code paths. Jobs run in a bounded thread pool, progress is streamed through SSE, and cancellation is supported. Security controls validate archive member names and extracted file paths to prevent directory traversal. For password protection, dedicated protect and unlock endpoints provide AES-256 workflows for ZIP, 7Z, and RAR.

[No sources needed since this section summarizes without analyzing specific files]