# Archive Creation

<cite>
**Referenced Files in This Document**   
- [engine.py](file://backend/tools/archives/engine.py)
- [router.py](file://backend/tools/archives/router.py)
- [archive_create.js](file://frontend/tools/archives/archive_create.js)
- [archive_create.css](file://frontend/tools/archives/archive_create.css)
- [archives.js](file://frontend/scripts/archives.js)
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
This document explains ToolCEO’s archive creation functionality. It covers how users create archives from files and folders, the supported formats (ZIP, TAR, 7Z, RAR, plus related TAR variants), how the user interface works, and how the backend creates archives.

Important current capability boundary:
- The active “Create” workflow currently accepts files and folders and produces an archive through the backend.
- Compression level and password protection are not exposed as options in the current Create UI. Password protection is implemented by a separate Protect tool; basic ZIP compression-level handling exists only for the fallback Python ZIP implementation.

## Project Structure
Archive creation spans three main layers:

- Frontend UI layer:
  - `frontend/tools/archives/archive_create.js` implements the drag-and-drop file picker, thumbnail preview, queue management, output filename editing, background job submission, progress streaming, and download result presentation.
  - `frontend/tools/archives/archive_create.css` styles the drop zone, thumbnail strip, cards, add/remove controls, and the archive creation panel.
  - `frontend/scripts/archives.js` registers archive category tools and provides icons and routing helpers used by the Explore view.
  - `frontend/scripts/toolstate.js` manages active tool state and background job tracking.

- Backend API layer:
  - `backend/tools/archives/router.py` exposes FastAPI endpoints under `/api/archives`, including `/create`, `/extract`, `/inspect`, and cancellation. It receives uploads and dispatches long-running jobs.

- Backend engine layer:
  - `backend/tools/archives/engine.py` performs the actual archive work using 7-Zip, a local RAR binary when available, or a built-in Python ZIP fallback. It also inspects archives, extracts them, converts between formats, splits/merges archives, and protects/unlocks archives.

```mermaid
graph TB
    User["User"] --> FE_Create["Frontend<br/>archive_create.js / CSS"]
    FE_Create --> FE_ToolState["Frontend toolstate.js"]
    FE_Create --> BE_Router["Backend router.py<br/>POST /api/archives/create"]
    BE_Router --> BE_Job["Job executor<br/>background worker"]
    BE_Job --> BE_Engine["Engine engine.py<br/>7-Zip / RAR / ZIP"]
    BE_Engine --> OS["OS 7-Zip / rar.exe"]
    BE_Router --> SSE["Progress stream<br/>/api/progress/{job_id}"]
    FE_Create --> SSE
    SSE --> FE_Create
```

**Diagram sources**
- [archive_create.js:300-529](file://frontend/tools/archives/archive_create.js#L300-L529)
- [router.py:82-104](file://backend/tools/archives/router.py#L82-L104)
- [engine.py:788-905](file://backend/tools/archives/engine.py#L788-L905)

**Section sources**
- [archive_create.js:1-120](file://frontend/tools/archives/archive_create.js#L1-L120)
- [archive_create.css:1-120](file://frontend/tools/archives/archive_create.css#L1-L120)
- [archives.js:1-60](file://frontend/scripts/archives.js#L1-L60)
- [toolstate.js:1-60](file://frontend/scripts/toolstate.js#L1-L60)
- [router.py:1-20](file://backend/tools/archives/router.py#L1-L20)
- [engine.py:1-40](file://backend/tools/archives/engine.py#L1-L40)

## Core Components

### Supported Formats
The engine declares supported archive formats with suffixes, MIME types, and 7-Zip type switches:

| Format | Suffix | MIME Type | Notes |
|---|---|---|---|
| ZIP | `.zip` | `application/zip` | Created via 7-Zip; Python ZIP fallback supports compression levels. |
| TAR | `.tar` | `application/x-tar` | Created via 7-Zip. |
| 7Z | `.7z` | `application/x-7z-compressed` | Created via 7-Zip. |
| RAR | `.rar` | `application/vnd.rar` | Created via local `rar.exe`, not 7-Zip. |
| TAR.GZ | `.tar.gz` | `application/gzip` | Two-step: tar then gzip wrapper. |
| TAR.BZ2 | `.tar.bz2` | `application/x-bzip2` | Two-step: tar then bzip2 wrapper. |
| TAR.XZ | `.tar.xz` | `application/x-xz` | Two-step: tar then xz wrapper. |
| WIM | `.wim` | `application/x-ms-wim` | Created via 7-Zip. |
| ISO | `.iso` | `application/x-iso9660-image` | Not created by 7-Zip; handled separately. |

The frontend maps tool identifiers to these format names, including ZIP, TAR, TAR.GZ, TAR.BZ2, 7Z, RAR, TAR.XZ, and WIM.

**Section sources**
- [engine.py:14-35](file://backend/tools/archives/engine.py#L14-L35)
- [archive_create.js:9-28](file://frontend/tools/archives/archive_create.js#L9-L28)

### Archive Creation Engine
The core function is `create_archive`. Its responsibilities include:

- Validating the requested format.
- Materializing uploaded items into bytes and relative paths.
- Enforcing safety limits:
  - Maximum number of files: 5,000.
  - Maximum total input size: 2 GB.
- Sanitizing member paths to prevent unsafe archive traversal.
- Writing inputs to a temporary directory.
- Using 7-Zip for most formats.
- Using a dedicated RAR path for RAR archives.
- Handling TAR-family formats through a tar wrapper step.
- Returning archive bytes, a safe filename, and a media type.

For ZIP without 7-Zip, the Python `zipfile` module is used as a fallback, mapping a numeric compression level to stored vs deflated compression and a Python compresslevel.

```mermaid
flowchart TD
    Start(["Create archive request"]) --> ValidateFormat["Validate archive format"]
    ValidateFormat --> Materialize["Materialize uploaded items"]
    Materialize --> Limits{"Within limits?<br/>≤ 5,000 files<br/>≤ 2 GB total"}
    Limits -->|No| ErrorLimit["Raise validation error"]
    Limits -->|Yes| SafeNames["Sanitize archive member paths"]
    SafeNames --> DuplicateCheck{"Duplicate path?"}
    DuplicateCheck -->|Yes| ErrorDup["Raise duplicate path error"]
    DuplicateCheck -->|No| WriteTemp["Write inputs to temp directory"]
    WriteTemp --> IsRAR{"Format is RAR?"}
    IsRAR -->|Yes| RarPath["Use rar.exe"]
    IsRAR -->|No| IsISO{"Format is ISO?"}
    IsISO -->|Yes| IsoPath["Use ISO creation path"]
    IsISO -->|No| IsZipFallback{"7-Zip unavailable and ZIP?"}
    IsZipFallback -->|Yes| ZipFallback["Python zipfile fallback"]
    IsZipFallback -->|No| SevenZip["Use 7-Zip"]
    SevenZip --> Wrapper{"TAR wrapper needed?"}
    Wrapper -->|Yes| TarFirst["Create payload.tar first"]
    TarFirst --> Compress["Compress to target format"]
    Wrapper -->|No| Compress
    ZipFallback --> Done(["Return archive bytes, name, MIME"])
    RarPath --> Done
    IsoPath --> Done
    Compress --> OutputCheck{"Output file created?"}
    OutputCheck -->|No| ErrorEmpty["Error: archive not produced"]
    OutputCheck -->|Yes| Done
```

**Diagram sources**
- [engine.py:788-905](file://backend/tools/archives/engine.py#L788-L905)

**Section sources**
- [engine.py:788-905](file://backend/tools/archives/engine.py#L788-L905)

### Backend API Router
The `/api/archives/create` endpoint:

- Accepts multiple uploaded files.
- Accepts `archive_format` and optional `output_filename`.
- Accepts `relative_paths` as JSON so the frontend can preserve folder structure.
- Builds a list of `(bytes, name)` tuples.
- Creates a background job.
- Submits `_run_job`, which calls `create_archive`.
- Returns a `job_id` immediately.

Background job completion updates progress and stores the final archive result. Cancellation and errors are mapped to job states.

```mermaid
sequenceDiagram
    participant FE as "Frontend archive_create.js"
    participant API as "FastAPI router.py"
    participant JOB as "Background job"
    participant ENG as "Engine engine.py"
    participant OUT as "Progress store"

    FE->>API: POST /api/archives/create<br/>files + format + output_filename
    API->>JOB: Submit _run_job(job_id, items, format, filename)
    JOB->>ENG: create_archive(items, format, filename, progress, cancel_event)
    ENG-->>JOB: Bytes, filename, media_type or error
    JOB->>OUT: set_done(result, filename, media_type)
    API-->>FE: {job_id}
    FE->>OUT: Subscribe to /api/progress/{job_id}
    OUT-->>FE: Progress updates
    OUT-->>FE: Done or error result
```

**Diagram sources**
- [router.py:82-104](file://backend/tools/archives/router.py#L82-L104)
- [router.py:19-35](file://backend/tools/archives/router.py#L19-L35)
- [engine.py:788-905](file://backend/tools/archives/engine.py#L788-L905)

**Section sources**
- [router.py:19-35](file://backend/tools/archives/router.py#L19-L35)
- [router.py:82-104](file://backend/tools/archives/router.py#L82-L104)

### Frontend Workflow
The Create UI workflow is:

1. **Select tool:** The user chooses a Create tool such as “Files to ZIP”, “Files to 7Z”, “Files to RAR”, “Folder to ZIP”, or “Folder to 7Z”.
2. **Drag and drop or browse:** Files or folders are added to the drop zone.
3. **Preview thumbnails:** PDF pages are rendered, images use object URLs, archives and ebook-like files show badges, and folder entries show a folder icon.
4. **Manage queue:** Users can remove items, reorder them by drag-and-drop, and add more files.
5. **Set output name:** A suggested output filename is generated from the first file and selected format.
6. **Submit:** Files are sent via `FormData`, a background job is started, and progress is streamed.
7. **Result:** On success, a download prompt appears; on failure, an error is shown.

Key behaviors:

- Folder browsing is enabled for tool IDs starting with `archive-folder-`.
- File deduplication uses `webkitRelativePath` or file name.
- Thumbnails are resolved concurrently in batches of four to keep the UI responsive.
- Background jobs are tracked through `toolstate.js`, including SSE connections, progress, and cancellation.

```mermaid
flowchart TD
    PickTool["User selects Create tool"] --> DropZone["Drop files or click Add files"]
    DropZone --> Picker{"Folder tool?"}
    Picker -->|Yes| WebkitDir["Enable webkitdirectory"]
    Picker -->|No| MultipleFiles["Enable multiple file selection"]
    WebkitDir --> ResolveThumbs["Resolve thumbnails in batches"]
    MultipleFiles --> ResolveThumbs
    ResolveThumbs --> Queue["Render thumbnail strip and queue"]
    Queue --> EditName["Edit output filename"]
    EditName --> Submit["Submit FormData to /api/archives/create"]
    Submit --> SSE["Subscribe to progress stream"]
    SSE --> Result{"Done or error?"}
    Result -->|Done| Download["Show download prompt"]
    Result -->|Error| ShowError["Show error message"]
```

**Diagram sources**
- [archive_create.js:200-529](file://frontend/tools/archives/archive_create.js#L200-L529)
- [toolstate.js:1-120](file://frontend/scripts/toolstate.js#L1-L120)

**Section sources**
- [archive_create.js:200-529](file://frontend/tools/archives/archive_create.js#L200-L529)
- [archive_create.css:200-380](file://frontend/tools/archives/archive_create.css#L200-L380)
- [archives.js:1-60](file://frontend/scripts/archives.js#L1-L60)
- [toolstate.js:1-120](file://frontend/scripts/toolstate.js#L1-L120)

## Architecture Overview
The system follows a layered architecture:

- **Presentation layer:** HTML/CSS and JavaScript render the archive creation interface, manage the file queue, and handle user interactions.
- **Application layer:** The FastAPI router validates requests, coordinates background jobs, and exposes progress and cancellation endpoints.
- **Domain/processing layer:** The engine encapsulates archive creation logic, security checks, format support, and integration with external binaries.

```mermaid
classDiagram
    class ArchiveCreateUI {
        +handleArchiveFilesPicked(files)
        +submit()
        +openPicker()
        +removeArchiveCreatePanel()
        +isArchiveCreateTool(toolId)
    }

    class ToolState {
        +setActiveTool(tool)
        +getActiveTool()
        +setBgJob(job)
        +getBgJob(jobId)
        +clearBgJob(jobIdOrSilent)
    }

    class ArchiveRouter {
        +create(files, archive_format, output_filename, relative_paths)
        +cancel(job_id)
    }

    class ArchiveEngine {
        +create_archive(items, archive_format, output_name, progress, cancel_event, compression_level)
        +inspect_archive(archive_bytes, filename, password)
        +extract_archive(archive_bytes, original_filename, output_name, password, progress, cancel_event, destination_dir)
    }

    ArchiveCreateUI --> ToolState : "tracks background job"
    ArchiveCreateUI --> ArchiveRouter : "HTTP POST"
    ArchiveRouter --> ArchiveEngine : "calls"
```

**Diagram sources**
- [archive_create.js:200-529](file://frontend/tools/archives/archive_create.js#L200-L529)
- [toolstate.js:1-120](file://frontend/scripts/toolstate.js#L1-L120)
- [router.py:82-104](file://backend/tools/archives/router.py#L82-L104)
- [engine.py:788-905](file://backend/tools/archives/engine.py#L788-L905)

## Detailed Component Analysis

### Frontend Archive Creation UI
Responsibilities:

- Maintains a queue of items with file objects, optional thumbnails, and blob URLs.
- Renders a scrollable thumbnail strip with ordinal badges, filenames, sizes, and remove buttons.
- Supports drag-to-reorder within the queue.
- Detects folder-based selections and displays folder-style thumbnails.
- Generates a suggested output filename based on the first file and selected format.
- Submits files and metadata to the backend.
- Streams progress and shows download or error results.

Memory management:

- Image thumbnails use `URL.createObjectURL`; URLs are revoked when items are removed or the panel is torn down.
- Thumbnail resolution is batched to avoid overwhelming the browser.

User experience:

- Scanning animation shows during the first batch of files.
- Progress bar reflects backend progress.
- Cancelation emits a global event that cancels the SSE connection and clears the job.

**Section sources**
- [archive_create.js:29-120](file://frontend/tools/archives/archive_create.js#L29-L120)
- [archive_create.js:200-529](file://frontend/tools/archives/archive_create.js#L200-L529)
- [archive_create.css:1-120](file://frontend/tools/archives/archive_create.css#L1-L120)
- [archive_create.css:200-380](file://frontend/tools/archives/archive_create.css#L200-L380)

### Backend Archive Creation Job
Responsibilities:

- Wraps `create_archive` in a background job.
- Updates progress at startup, completion, and cancellation points.
- Converts exceptions into job errors.

Cancellation:

- If a job has a cancel event, the engine raises `ArchiveCancelled`, which the job handler maps to a cancelled job state.

**Section sources**
- [router.py:19-35](file://backend/tools/archives/router.py#L19-L35)

### Archive Engine Security and Safety
Safety features include:

- Member name normalization and validation:
  - Backslashes are normalized to forward slashes.
  - Empty paths, null bytes, absolute paths, dot segments, and Windows drive-like prefixes are rejected.
- Duplicate member path detection.
- Maximum file count limit.
- Maximum total input size limit.
- Temporary directories for inputs and outputs.
- Path traversal validation during extraction paths.

Error handling:

- Wrong password and unsupported archive errors are surfaced as user-friendly messages.
- Partial extraction warnings are handled where useful content may still exist.
- Missing 7-Zip is reported clearly, with a ZIP fallback available.

**Section sources**
- [engine.py:48-76](file://backend/tools/archives/engine.py#L48-L76)
- [engine.py:325-500](file://backend/tools/archives/engine.py#L325-L500)
- [engine.py:788-905](file://backend/tools/archives/engine.py#L788-L905)

### Compression Level Settings
Current behavior:

- The Create UI does not expose a compression level option.
- `create_archive` accepts a `compression_level` parameter with a default of `6`, but this parameter is not passed by the router or frontend.
- For the Python ZIP fallback:
  - Level `0` means no compression (`ZIP_STORED`).
  - Levels `1-2` map to low compression.
  - Levels `3-6` map to medium compression.
  - Levels `≥7` map to maximum compression.
- For 7-Zip and RAR paths, the current engine code does not translate `compression_level` into explicit command-line flags.

Recommendation if compression control is added later:

- Expose a compression slider in the UI.
- Map user-facing settings to backend values.
- For 7-Zip/RAR, pass appropriate compression flags.
- Validate supported combinations per format.

**Section sources**
- [engine.py:788-846](file://backend/tools/archives/engine.py#L788-L846)

### Password Protection Options
Current behavior:

- The Create tool does not ask for a password.
- The engine includes password-aware inspection, extraction, protect, and unlock functions, but they are not part of the standard Create flow.
- RAR creation passes `-hp{password}` for header encryption when protecting, indicating strong encryption support in the protect path.

How to create encrypted archives today:

- Use the separate Protect tool to encrypt an existing archive.
- Use the Extract tool with a password to inspect or extract protected archives.

If password protection were added to Create:

- Add password and confirm-password fields.
- Validate minimum length and reject empty passwords.
- Pass the password to the backend.
- Apply format-specific encryption flags.
- Warn about performance impact and compatibility.

**Section sources**
- [engine.py:199-316](file://backend/tools/archives/engine.py#L199-L316)
- [engine.py:1065-1226](file://backend/tools/archives/engine.py#L1065-L1226)

### File Inclusion and Exclusion Patterns
Current behavior:

- The Create UI accepts all files dropped into it or selected through the file picker.
- There is no built-in pattern-based inclusion or exclusion syntax such as glob patterns, ignore lists, or extension filters.
- Folder-based creation preserves `webkitRelativePath`, so folder structure is retained.

Potential future design:

- Add an include filter section with allowed extensions.
- Add an exclude filter section with patterns like `*.log`, `node_modules/**`, or `temp/*`.
- Normalize patterns against relative paths.
- Provide live counts of included/excluded files.
- Keep performance in mind: filtering should be fast and avoid reading large file contents unless necessary.

**Section sources**
- [archive_create.js:200-529](file://frontend/tools/archives/archive_create.js#L200-L529)
- [engine.py:788-905](file://backend/tools/archives/engine.py#L788-L905)

### Examples

#### Example 1: Create a ZIP archive from multiple files
- Select “Files to ZIP”.
- Drag files or click “Add files”.
- Optionally edit the output filename.
- Click “Create ZIP archive”.
- Wait for the progress bar to complete.
- Download the resulting ZIP file.

#### Example 2: Create a 7Z archive from a folder
- Select “Folder to 7Z”.
- Choose a folder through the directory picker.
- Review the folder thumbnail strip.
- Confirm the output filename.
- Create the archive and download it.

#### Example 3: Create an encrypted RAR archive
- Current Create UI does not accept a password.
- Create a RAR archive first using “Files to RAR”.
- Then use the Protect tool to apply password protection.
- Alternatively, use the Extract tool with a password to verify protected archives.

#### Example 4: Set compression ratio
- Current Create UI does not expose compression ratio.
- ZIP compression level mapping exists internally for the Python ZIP fallback.
- To adjust compression later, add a UI control and pass the value to `create_archive`.

#### Example 5: Handle large file collections
- Limit: up to 5,000 files.
- Limit: up to 2 GB total input size.
- Large collections benefit from:
  - Avoiding unnecessary previews.
  - Batching thumbnail resolution.
  - Streaming progress.
  - Using efficient formats like 7Z or TAR.GZ depending on content.

**Section sources**
- [engine.py:36-37](file://backend/tools/archives/engine.py#L36-L37)
- [engine.py:788-846](file://backend/tools/archives/engine.py#L788-L846)
- [archive_create.js:200-529](file://frontend/tools/archives/archive_create.js#L200-L529)

## Dependency Analysis

```mermaid
graph LR
    FE_JS["frontend/tools/archives/archive_create.js"] --> FE_CSS["frontend/tools/archives/archive_create.css"]
    FE_JS --> FE_TOOLSTATE["frontend/scripts/toolstate.js"]
    FE_JS --> FE_ARCHIVES["frontend/scripts/archives.js"]
    FE_JS --> BE_ROUTER["backend/tools/archives/router.py"]
    BE_ROUTER --> BE_ENGINE["backend/tools/archives/engine.py"]
    BE_ENGINE --> EXTERNAL["7-Zip / rar.exe"]
```

**Diagram sources**
- [archive_create.js:1-20](file://frontend/tools/archives/archive_create.js#L1-L20)
- [archive_create.css:1-40](file://frontend/tools/archives/archive_create.css#L1-L40)
- [archives.js:1-40](file://frontend/scripts/archives.js#L1-L40)
- [router.py:1-20](file://backend/tools/archives/router.py#L1-L20)
- [engine.py:1-20](file://backend/tools/archives/engine.py#L1-L20)

Coupling and cohesion observations:

- The frontend module is cohesive around the Create tool workflow but depends on shared progress, notification, and tool-state utilities.
- The backend router is thin and focused on HTTP coordination.
- The engine contains most domain logic, including format support, process execution, and security validation.
- External dependency risk: 7-Zip or `rar.exe` must be installed for full functionality.

**Section sources**
- [archive_create.js:1-28](file://frontend/tools/archives/archive_create.js#L1-L28)
- [router.py:1-20](file://backend/tools/archives/router.py#L1-L20)
- [engine.py:1-40](file://backend/tools/archives/engine.py#L1-L40)

## Performance Considerations

### Bulk Operations
- The engine enforces a maximum of 5,000 files and 2 GB total input size.
- Large inputs are written to temporary directories before compression.
- Background processing prevents blocking the UI thread.

### Memory Management
- Frontend image thumbnails use object URLs and revoke them when removed or when the panel is destroyed.
- Thumbnail resolution is batched to avoid memory spikes.
- Backend reads uploads into memory for the job; consider chunked upload strategies if supporting very large single-file archives in the future.

### Progress Responsiveness
- 7-Zip stdout is read in a background thread to avoid pipe blocking.
- Progress polling occurs every 100 ms to balance responsiveness and CPU usage.
- RAR progress parsing tracks “Adding … OK” lines and percentage lines.

### I/O Bound Work
- Archive creation writes many small files to disk temporarily.
- Compression is CPU-bound and delegated to native binaries.
- Nested tar handling adds extra I/O steps for compressed tar families.

Optimization recommendations:

- Avoid generating thumbnails for very large collections when possible.
- Allow users to skip preview generation for bulk operations.
- Consider streaming uploads instead of loading entire files into memory when the platform supports it.
- Reuse temporary directories carefully and ensure cleanup even on cancellation.

**Section sources**
- [engine.py:90-160](file://backend/tools/archives/engine.py#L90-L160)
- [engine.py:325-500](file://backend/tools/archives/engine.py#L325-L500)
- [archive_create.js:200-529](file://frontend/tools/archives/archive_create.js#L200-L529)

## Troubleshooting Guide

Common issues and resolutions:

| Issue | Likely Cause | Resolution |
|---|---|---|
| Upload fails | Network error or server unavailable | Check backend availability and retry. |
| Archive creation error | Invalid format, too many files, or too much data | Reduce file count below 5,000 and total size below 2 GB. |
| Duplicate path error | Multiple inputs resolve to the same archive member path | Rename inputs or place them in different folders. |
| 7-Zip unavailable | Media Module or 7-Zip not installed | Install the required Media Module or 7-Zip binary. |
| Incorrect password | Wrong or missing password for protected archive | Use the correct password or unlock the archive first. |
| Cannot open file as archive | Damaged or unsupported archive | Verify archive integrity and format. |
| No output file produced | Compression failed or binary returned no output | Retry with fewer files or a simpler format. |
| Progress stream disconnected | Server restarted or network issue | Refresh and reattempt the operation. |

Diagnostic guidance:

- Use the Archive Inspector tool to inspect metadata, compression method, encryption status, and entries.
- Use the Extract tool with a password to validate whether an archive is readable.
- Check backend logs for detailed errors when the UI shows generic failure messages.

**Section sources**
- [engine.py:110-160](file://backend/tools/archives/engine.py#L110-L160)
- [engine.py:199-316](file://backend/tools/archives/engine.py#L199-L316)
- [engine.py:788-905](file://backend/tools/archives/engine.py#L788-L905)
- [router.py:82-104](file://backend/tools/archives/router.py#L82-L104)

## Conclusion
ToolCEO’s archive creation workflow provides a modern, interactive interface for creating archives from files and folders. It supports ZIP, TAR, 7Z, RAR, and related TAR variants through a robust backend powered by 7-Zip and RAR binaries. While the current Create UI does not expose compression levels or password protection, those capabilities exist in the engine and other tools. For best results with large collections, rely on the built-in limits, background processing, and progress feedback, and consider using the Protect and Inspector tools for encryption and verification workflows.