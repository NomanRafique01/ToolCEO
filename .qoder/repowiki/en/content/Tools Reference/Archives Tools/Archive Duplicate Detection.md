# Archive Duplicate Detection

<cite>
**Referenced Files in This Document**   
- [engine.py](file://backend/tools/archives/engine.py)
- [router.py](file://backend/tools/archives/router.py)
- [archive_duplicate.js](file://frontend/tools/archives/archive_duplicate.js)
- [archive_duplicate.css](file://frontend/tools/archives/archive_duplicate.css)
- [archives.js](file://frontend/scripts/archives.js)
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
This document explains the archive duplicate detection and cleanup feature that finds redundant files inside archives, lets users review and select which copies to remove, and rebuilds a cleaned archive while preserving directory structure. It covers:

- How the scanning algorithm identifies duplicates by comparing file contents with SHA-256 hashes.
- How the backend safely extracts archives, computes hashes, groups duplicates, and reports summary statistics.
- How the frontend presents duplicate groups, lets users keep or remove specific files, previews differences through metadata, and initiates the rebind operation.
- How the rebind process reconstructs a new archive after removing selected paths.
- Practical usage patterns for backup deduplication, cross-archive optimization, and audit workflows.
- Performance characteristics, hash collision handling, accuracy versus speed trade-offs, and guidance for large archives.

The feature is part of the Archives tool family and runs locally through a FastAPI backend backed by 7-Zip (and optionally RAR).

## Project Structure
The archive duplicate feature spans three main layers:

| Layer | Responsibility | Key Files |
|---|---|---|
| Frontend UI | Dropzone integration, scan progress, duplicate group panel, selection controls, output naming, and rebind job initiation | `frontend/tools/archives/archive_duplicate.js`, `frontend/tools/archives/archive_duplicate.css`, `frontend/scripts/archives.js` |
| Backend API | HTTP endpoints for scanning and rebinding, plus background job execution | `backend/tools/archives/router.py` |
| Engine Logic | Archive extraction, nested tar unwrapping, content hashing, duplicate grouping, deletion, repacking | `backend/tools/archives/engine.py` |

```mermaid
graph TB
    User["User"]
    FE_UI["Frontend Duplicate Panel<br/>archive_duplicate.js"]
    FE_CSS["Duplicate Styles<br/>archive_duplicate.css"]
    FE_NAV["Archives Navigation<br/>archives.js"]
    BE_API["FastAPI Router<br/>router.py"]
    BE_ENGINE["Archive Engine<br/>engine.py"]
    EXE_7Z["7-Zip Binary"]
    EXE_RAR["RAR Binary"]
    FS["Temporary Filesystem"]

    User --> FE_UI
    FE_UI --> FE_CSS
    FE_NAV --> FE_UI
    FE_UI --> BE_API
    BE_API --> BE_ENGINE
    BE_ENGINE --> EXE_7Z
    BE_ENGINE --> EXE_RAR
    BE_ENGINE --> FS
```

**Diagram sources**
- [archive_duplicate.js:1-200](file://frontend/tools/archives/archive_duplicate.js#L1-L200)
- [archive_duplicate.css:1-200](file://frontend/tools/archives/archive_duplicate.css#L1-L200)
- [archives.js:317-381](file://frontend/scripts/archives.js#L317-L381)
- [router.py:440-520](file://backend/tools/archives/router.py#L440-L520)
- [engine.py:1340-1625](file://backend/tools/archives/engine.py#L1340-L1625)

**Section sources**
- [archive_duplicate.js:1-200](file://frontend/tools/archives/archive_duplicate.js#L1-L200)
- [archive_duplicate.css:1-200](file://frontend/tools/archives/archive_duplicate.css#L1-L200)
- [archives.js:317-381](file://frontend/scripts/archives.js#L317-L381)
- [router.py:440-520](file://backend/tools/archives/router.py#L440-L520)
- [engine.py:1340-1625](file://backend/tools/archives/engine.py#L1340-L1625)
- [README.md:1-200](file://README.md#L1-L200)

## Core Components

### Scanning Algorithm
The scanner performs these steps:

1. Validates the uploaded archive bytes.
2. Locates the installed 7-Zip binary.
3. Writes the archive into a temporary directory.
4. Extracts all files from the archive into a working directory.
5. Unwraps a single nested `.tar` when present, so formats like `.tar.gz` are scanned at the inner file level.
6. Walks every extracted file.
7. Computes SHA-256 over the full file content using streaming reads.
8. Records path, filename, size, extension, and modification time for each file.
9. Groups files by hash.
10. Builds duplicate groups where two or more non-empty files share the same hash.
11. Sorts each group so logically “top-level” or shorter-path copies appear first.
12. Sorts groups by wasted space descending.
13. Returns summary counts and per-group details.

```mermaid
flowchart TD
    Start(["Start Scan"]) --> Validate["Validate archive bytes"]
    Validate --> Locate["Locate 7-Zip executable"]
    Locate --> TempDir["Create temporary extraction directory"]
    TempDir --> Extract["Extract archive with 7-Zip"]
    Extract --> CheckNested{"Single nested .tar?"}
    CheckNested -->|Yes| UnwrapTar["Unwrap nested .tar"]
    CheckNested -->|No| WalkFiles["Walk extracted files"]
    UnwrapTar --> WalkFiles
    WalkFiles --> HashFile["Compute SHA-256 for each file"]
    HashFile --> GroupByHash["Group files by hash"]
    GroupByHash --> FilterGroups["Keep only groups with >= 2 non-empty files"]
    FilterGroups --> SortGroups["Sort files within groups<br/>Sort groups by wasted bytes"]
    SortGroups --> Return["Return scan result with groups and summary"]
```

**Diagram sources**
- [engine.py:1353-1479](file://backend/tools/archives/engine.py#L1353-L1479)

**Section sources**
- [engine.py:1353-1479](file://backend/tools/archives/engine.py#L1353-L1479)

### Duplicate Data Model
The scan result exposes:

| Field | Meaning |
|---|---|
| `filename` | Original archive name. |
| `archive_format` | Detected format such as `zip`, `rar`, `7z`, `tar.gz`. |
| `total_files` | Total number of files extracted and scanned. |
| `total_uncompressed_bytes` | Sum of uncompressed sizes across all scanned files. |
| `duplicate_groups_count` | Number of distinct duplicate sets. |
| `duplicate_files_count` | Total redundant files across all groups. |
| `wasted_bytes` | Estimated recoverable storage if one copy per group is kept. |
| `groups` | Array of duplicate groups. |

Each group contains:

| Field | Meaning |
|---|---|
| `id` | Stable group identifier. |
| `hash` | First 12 characters of the SHA-256 hash. |
| `file_size` | Size shared by all files in the group. |
| `files_count` | Number of copies in this group. |
| `wasted_bytes` | Redundant space for this group. |
| `files` | Ordered list of duplicate file entries. |

Each file entry contains:

| Field | Meaning |
|---|---|
| `path` | Relative archive path using forward slashes. |
| `name` | Filename. |
| `size` | File size in bytes. |
| `ext` | Lowercase extension without dot. |
| `modified` | Human-readable modification timestamp. |

**Section sources**
- [engine.py:1353-1479](file://backend/tools/archives/engine.py#L1353-L1479)

### Rebind Operation
The rebind operation reconstructs an archive after removing selected duplicate paths:

1. Validates input archive bytes.
2. Detects original archive format.
3. Determines target output format, falling back to ZIP when RAR is unavailable.
4. Creates a temporary workspace.
5. Extracts the original archive.
6. Unwraps nested `.tar` archives.
7. Deletes selected duplicate paths after validating they remain inside the extraction directory.
8. Removes empty directories left behind.
9. Repacks remaining files into the target archive format.
10. Returns the cleaned archive bytes, safe output filename, and media type.

```mermaid
flowchart TD
    Start(["Start Rebind"]) --> Validate["Validate archive bytes"]
    Validate --> DetectFormat["Detect target format"]
    DetectFormat --> TempWorkspace["Create temporary workspace"]
    TempWorkspace --> Extract["Extract original archive"]
    Extract --> UnwrapNested{"Single nested .tar?"}
    UnwrapNested -->|Yes| Unwrap["Unwrap nested .tar"]
    UnwrapNested -->|No| DeleteSelected["Delete selected duplicate paths"]
    Unwrap --> DeleteSelected
    DeleteSelected --> SanitizePaths["Normalize and validate paths"]
    SanitizePaths --> RemoveEmptyDirs["Remove empty directories"]
    RemoveEmptyDirs --> Repack["Repack into target archive format"]
    Repack --> Output["Return cleaned archive bytes and metadata"]
```

**Diagram sources**
- [engine.py:1480-1625](file://backend/tools/archives/engine.py#L1480-L1625)

**Section sources**
- [engine.py:1480-1625](file://backend/tools/archives/engine.py#L1480-L1625)

## Architecture Overview
The feature uses a request-driven frontend-to-backend flow. Scanning is synchronous because it returns the full duplicate dataset immediately. Rebinding is asynchronous because it can be expensive; it creates a background job and reports progress through the shared job system.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "archive_duplicate.js"
    participant API as "router.py"
    participant ENG as "engine.py"
    participant JOB as "Job Executor"
    participant FS as "Temporary Files"
    participant EXE as "7-Zip / RAR"

    User->>FE: "Drop archive into Duplicate Finder"
    FE->>API: "POST /api/archives/duplicates/scan"
    API->>ENG: "scan_archive_duplicates(archive_bytes, filename)"
    ENG->>FS: "Write archive to temp directory"
    ENG->>EXE: "Extract archive"
    EXE-->>ENG: "Extracted files"
    ENG->>ENG: "Compute SHA-256 and group duplicates"
    ENG-->>API: "Scan result with groups"
    API-->>FE: "JSON response"
    FE->>FE: "Render duplicate groups and selection UI"

    User->>FE: "Click Bind without Duplicates"
    FE->>API: "POST /api/archives/duplicates/rebind"
    API->>JOB: "Submit rebind job"
    JOB->>ENG: "rebind_archive_deduped(...)"
    ENG->>FS: "Extract, delete selected paths, repack"
    ENG->>EXE: "Run 7-Zip / RAR"
    EXE-->>ENG: "Cleaned archive"
    ENG-->>JOB: "Result bytes, filename, media type"
    JOB-->>FE: "Job completed"
```

**Diagram sources**
- [archive_duplicate.js:145-200](file://frontend/tools/archives/archive_duplicate.js#L145-L200)
- [archive_duplicate.js:527-542](file://frontend/tools/archives/archive_duplicate.js#L527-L542)
- [router.py:450-520](file://backend/tools/archives/router.py#L450-L520)
- [engine.py:1353-1625](file://backend/tools/archives/engine.py#L1353-L1625)

## Detailed Component Analysis

### Backend Scanning Endpoint
The `/api/archives/duplicates/scan` endpoint accepts a multipart upload containing the archive file. It reads the entire file into memory, calls the engine’s duplicate scanner, and returns either the scan result or an error JSON object.

Key behaviors:

- Input validation occurs inside the engine.
- Errors become HTTP 400 for user-caused issues such as empty uploads.
- Unexpected exceptions become HTTP 500 responses.
- The endpoint does not perform background processing; the scan returns directly.

```mermaid
sequenceDiagram
    participant Client as "Frontend"
    participant Router as "router.py"
    participant Engine as "engine.py"

    Client->>Router: "POST /api/archives/duplicates/scan"
    Router->>Router: "Read uploaded file"
    Router->>Engine: "scan_archive_duplicates(bytes, filename)"
    Engine-->>Router: "Scan result"
    Router-->>Client: "200 OK with JSON"
    Router-->>Client: "400 on ValueError"
    Router-->>Client: "500 on unexpected exception"
```

**Diagram sources**
- [router.py:450-462](file://backend/tools/archives/router.py#L450-L462)
- [engine.py:1353-1479](file://backend/tools/archives/engine.py#L1353-L1479)

**Section sources**
- [router.py:450-462](file://backend/tools/archives/router.py#L450-L462)
- [engine.py:1353-1479](file://backend/tools/archives/engine.py#L1353-L1479)

### Backend Rebind Endpoint
The `/api/archives/duplicates/rebind` endpoint starts the deduplication rebuild as a background job. It parses the list of paths to delete, submits a worker job, and returns a job ID immediately.

Key behaviors:

- `delete_paths` defaults to an empty list.
- Invalid JSON is treated as an empty list rather than failing the request.
- Progress and completion are handled by the shared job store and executor.
- Cancellation and errors follow the existing archive job pattern.

```mermaid
sequenceDiagram
    participant Client as "Frontend"
    participant Router as "router.py"
    participant JobStore as "Job Store"
    participant Executor as "Job Executor"
    participant Engine as "engine.py"

    Client->>Router: "POST /api/archives/duplicates/rebind"
    Router->>Router: "Parse delete_paths JSON"
    Router->>Executor: "Submit _run_rebind_job"
    Executor->>JobStore: "set_progress(5)"
    Executor->>Engine: "rebind_archive_deduped(...)"
    Engine-->>Executor: "Cleaned archive bytes"
    Executor->>JobStore: "set_done(result, filename, media_type)"
    Router-->>Client: "202 Accepted with job_id"
```

**Diagram sources**
- [router.py:494-520](file://backend/tools/archives/router.py#L494-L520)
- [engine.py:1480-1625](file://backend/tools/archives/engine.py#L1480-L1625)

**Section sources**
- [router.py:494-520](file://backend/tools/archives/router.py#L494-L520)
- [engine.py:1480-1625](file://backend/tools/archives/engine.py#L1480-L1625)

### Frontend Duplicate Panel
The frontend component manages:

- File selection and dropzone integration.
- Thumbnail display with duplicate count badge.
- Scan progress overlay.
- Duplicate group rendering.
- Per-file keep/remove toggles.
- Quick actions to keep the first copy or restore all files.
- Output filename input.
- Rebind request submission.

Important implementation notes:

- The backend URL is hardcoded to the local development server address.
- Scan data is cached in module state until the panel is removed.
- Default selection marks all copies after the first file in each group for removal.
- Deleted paths are stored in a `Set` to avoid duplicates.
- The panel inserts itself after the drop zone and removes itself on teardown.

```mermaid
flowchart TD
    Pick["File picked"] --> ShowScanning["Show scanning progress"]
    ShowScanning --> CallScan["POST /api/archives/duplicates/scan"]
    CallScan --> ParseResponse{"Response OK?"}
    ParseResponse -->|No| ShowError["Show scan error"]
    ParseResponse -->|Yes| CacheData["Cache scan data"]
    CacheData --> DefaultSelection["Default: keep first copy per group"]
    DefaultSelection --> RenderThumb["Render thumbnail with duplicate badge"]
    RenderThumb --> RenderPanel["Render duplicate panel"]
    RenderPanel --> UserActions["Toggle keep/remove, filter, rename output"]
    UserActions --> SubmitRebind["POST /api/archives/duplicates/rebind"]
```

**Diagram sources**
- [archive_duplicate.js:145-200](file://frontend/tools/archives/archive_duplicate.js#L145-L200)
- [archive_duplicate.js:200-381](file://frontend/tools/archives/archive_duplicate.js#L200-L381)
- [archive_duplicate.js:527-542](file://frontend/tools/archives/archive_duplicate.js#L527-L542)

**Section sources**
- [archive_duplicate.js:145-200](file://frontend/tools/archives/archive_duplicate.js#L145-L200)
- [archive_duplicate.js:200-381](file://frontend/tools/archives/archive_duplicate.js#L200-L381)
- [archive_duplicate.js:527-542](file://frontend/tools/archives/archive_duplicate.js#L527-L542)

### Frontend Styling
The CSS defines:

- Dropzone state when a duplicate file is loaded.
- Thumbnail card layout, hover behavior, and remove button.
- Duplicate panel container with slide-up animation.
- Compact metrics strip for duplicate set count, redundant file count, recoverable space, and total scanned files.
- Search box, action buttons, group cards, file items, toggle buttons, and binding dock.
- Theme variables for accent color, danger color, success color, and warning color.

The styling follows the dark glassmorphism approach used elsewhere in the application.

**Section sources**
- [archive_duplicate.css:1-200](file://frontend/tools/archives/archive_duplicate.css#L1-L200)

### Archives Tool Registration
The archives navigation module registers the duplicate finder tool under the Utilities category. It provides:

- A human-readable label.
- A description indicating duplicate file discovery.
- A tool identifier.
- Dropzone hint text for the duplicate tool.

**Section sources**
- [archives.js:317-381](file://frontend/scripts/archives.js#L317-L381)

## Dependency Analysis
The following diagram shows how the components depend on each other:

```mermaid
graph LR
    FE_DUP["archive_duplicate.js"] --> FE_CSS["archive_duplicate.css"]
    FE_NAV["archives.js"] --> FE_DUP
    FE_DUP --> BE_ROUTER["router.py"]
    BE_ROUTER --> BE_ENGINE["engine.py"]
    BE_ENGINE --> EXE_7ZIP["7-Zip"]
    BE_ENGINE --> EXE_RAR["RAR"]
    BE_ENGINE --> FS_TEMP["Temp Directory"]
```

**Diagram sources**
- [archive_duplicate.js:1-200](file://frontend/tools/archives/archive_duplicate.js#L1-L200)
- [archive_duplicate.css:1-200](file://frontend/tools/archives/archive_duplicate.css#L1-L200)
- [archives.js:317-381](file://frontend/scripts/archives.js#L317-L381)
- [router.py:440-520](file://backend/tools/archives/router.py#L440-L520)
- [engine.py:1340-1625](file://backend/tools/archives/engine.py#L1340-L1625)

### Coupling Observations
- The frontend depends on a fixed backend URL, which may need environment configuration for deployment scenarios.
- The router imports engine functions directly, keeping the API layer thin.
- The engine encapsulates 7-Zip/RAR orchestration, temporary filesystem handling, and duplicate logic.
- The duplicate feature shares infrastructure with other archive operations through the job executor and progress system.

**Section sources**
- [archive_duplicate.js:1-200](file://frontend/tools/archives/archive_duplicate.js#L1-L200)
- [router.py:440-520](file://backend/tools/archives/router.py#L440-L520)
- [engine.py:1340-1625](file://backend/tools/archives/engine.py#L1340-L1625)

## Performance Considerations

### Memory Usage
- The frontend sends the complete archive file to the backend during scanning.
- The backend reads the entire archive into memory before extracting it.
- Extraction happens into a temporary directory, so disk I/O dominates rather than holding all extracted files in RAM simultaneously.
- Hash computation streams 64 KiB chunks, avoiding loading entire files into memory.

Implications:

- Very large archives consume both client-side and server-side memory proportional to the archive size.
- For multi-gigabyte archives, ensure sufficient RAM and disk space for temporary extraction.

### CPU Usage
- SHA-256 hashing is linear in total uncompressed file size.
- Duplicate grouping uses a dictionary keyed by hash, making lookup and grouping efficient.
- Sorting duplicate groups by wasted bytes adds logarithmic overhead relative to the number of groups.

### Accuracy vs Speed Trade-offs
Current implementation prioritizes accuracy by hashing full file contents. Alternatives could include:

- Pre-filtering by exact size and modification time before hashing.
- Using faster but weaker checksums for initial filtering and SHA-256 only for confirmed candidates.
- Parallelizing hash computation across files.

These changes would improve speed but require careful design to preserve correctness and avoid false positives.

### Hash Collision Handling
- SHA-256 collisions are extremely unlikely in practice.
- The implementation does not perform a secondary byte-for-byte comparison within a group.
- If cryptographic collision resistance matters for your threat model, consider adding a final content comparison step for files sharing the same hash.

### Large Archive Guidance
For very large archives:

- Prefer deduplicating one archive at a time.
- Use the default “keep first copy” strategy unless you have a reason to preserve a different copy.
- Monitor temporary disk space during extraction and repacking.
- Avoid running multiple heavy archive jobs simultaneously on constrained systems.
- If repeated audits are needed, consider caching scan results based on archive fingerprint, though this is outside the current implementation.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Issues

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Scan fails with empty archive error | Uploaded archive has zero bytes. | Select a valid archive file. |
| Scan reports 7-Zip unavailable | Media Module or 7-Zip binary is missing. | Install the required Media Module or archive engine. |
| Scan cannot extract archive | Archive is damaged, encrypted incorrectly, or unsupported. | Verify archive integrity, password, and format. |
| Rebind fails because RAR is unavailable | Target format is RAR and RAR executable is missing. | Let the engine fall back to ZIP or install RAR support. |
| Selected file is not removed | Path normalization or security check rejected the path. | Ensure selected paths come from the scan result and use normalized forward-slash paths. |
| Empty output archive produced | Extraction or repacking failed. | Inspect logs and retry with a smaller or less corrupted archive. |

### Error Handling Summary

| Layer | Behavior |
|---|---|
| Frontend | Displays scan errors in the drop zone and propagates network failures. |
| Router | Converts `ValueError` into HTTP 400 and wraps unexpected exceptions in HTTP 500. |
| Engine | Raises descriptive errors for missing binaries, empty archives, failed extractions, and invalid outputs. |
| Background Job | Marks jobs as cancelled, errored, or done according to the shared job system. |

**Section sources**
- [router.py:450-462](file://backend/tools/archives/router.py#L450-L462)
- [router.py:494-520](file://backend/tools/archives/router.py#L494-L520)
- [engine.py:1353-1479](file://backend/tools/archives/engine.py#L1353-L1479)
- [engine.py:1480-1625](file://backend/tools/archives/engine.py#L1480-L1625)

## Conclusion
The archive duplicate detection and cleanup feature provides a practical, local-first workflow for identifying and removing redundant files inside archives. It uses accurate SHA-256 content hashing, safe temporary extraction, explicit user selection, and a structured rebind process that preserves archive hierarchy. The frontend gives users clear feedback, quick selection options, and control over the output archive name and format.

For most users, the recommended workflow is:

1. Drop an archive into the Duplicate Finder.
2. Review detected duplicate groups and their recoverable space.
3. Keep the desired copy and remove redundant copies.
4. Name the cleaned output archive.
5. Run the rebind operation to produce a deduplicated archive.

For large-scale or sensitive environments, consider extending the implementation with pre-filtering, parallel hashing, collision verification, configurable backend URLs, and persistent scan caches.

[No sources needed since this section summarizes without analyzing specific files]