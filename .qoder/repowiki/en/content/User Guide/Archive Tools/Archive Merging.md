# Archive Merging

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/archives/engine.py)
- [router.py](file://backend/tools/archives/router.py)
- [archive_merger.js](file://frontend/tools/archives/archive_merger.js)
- [archive_merger.css](file://frontend/tools/archives/archive_merger.css)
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
ToolCEO’s Archive Merger consolidates multiple archive parts into one single archive while preserving directory structures and file metadata as represented by the underlying 7-Zip engine. It is primarily designed for reassembling split archives such as `.001`, `.002`, `.z01`, `.z02`, and similar multi-part sequences, but it also accepts any set of files or archives selected through the tool’s user interface.

The feature is fully local: files are processed on your machine via a FastAPI backend that delegates compression and extraction to 7-Zip. There are no uploads to external servers, no account requirements, and no network dependency once the application and optional Media Module are installed.

## Project Structure
Archive merging spans three main layers:

| Layer | Responsibility | Key Files |
|---|---|---|
| Frontend UI | File selection, drag-to-reorder queue, output format selection, progress display, and background job handling | `frontend/tools/archives/archive_merger.js`, `frontend/tools/archives/archive_merger.css` |
| Backend API | HTTP route, job submission, merge orchestration, SSE progress integration | `backend/tools/archives/router.py` |
| Merge Engine | Actual part sorting, extraction, repacking, temporary-file handling, and error mapping | `backend/tools/archives/engine.py` |

```mermaid
graph TB
    User["User"]
    ElectronUI["Electron / Browser UI"]
    MergerJS["archive_merger.js<br/>Queue + Settings + SSE"]
    FastAPI["FastAPI Router<br/>'/api/archives/merge'"]
    JobExecutor["Job Executor"]
    MergeEngine["engine.merge_archive()"]
    SevenZip["7-Zip Binary"]
    TempFS["Temporary Filesystem"]
    OutputArchive["Merged Archive Bytes"]

    User --> ElectronUI
    ElectronUI --> MergerJS
    MergerJS --> FastAPI
    FastAPI --> JobExecutor
    JobExecutor --> MergeEngine
    MergeEngine --> TempFS
    MergeEngine --> SevenZip
    SevenZip --> TempFS
    TempFS --> OutputArchive
    OutputArchive --> MergerJS
```

**Diagram sources**
- [archive_merger.js:1-633](file://frontend/tools/archives/archive_merger.js#L1-L633)
- [router.py:280-335](file://backend/tools/archives/router.py#L280-L335)
- [engine.py:607-690](file://backend/tools/archives/engine.py#L607-L690)

**Section sources**
- [README.md:1-200](file://README.md#L1-L200)
- [archive_merger.js:1-200](file://frontend/tools/archives/archive_merger.js#L1-L200)
- [router.py:280-335](file://backend/tools/archives/router.py#L280-L335)
- [engine.py:607-690](file://backend/tools/archives/engine.py#L607-L690)

## Core Components
The Archive Merger consists of four primary components:

1. **Frontend Queue Manager** — Maintains an ordered list of selected archive parts, supports adding more files, removing individual items, and dragging cards to reorder them.
2. **Merge Settings Panel** — Displays total file count and size, lets you choose the output format (`zip`, `7z`, `tar`), and optionally override the output filename.
3. **Backend Merge Route** — Accepts all uploaded parts, normalizes the output stem and format, creates a background job, and streams progress through Server-Sent Events.
4. **Merge Engine** — Sorts parts by filename, extracts the merged content through 7-Zip, repacks it into the requested format, and returns bytes with a safe filename and media type.

**Section sources**
- [archive_merger.js:201-633](file://frontend/tools/archives/archive_merger.js#L201-L633)
- [router.py:280-335](file://backend/tools/archives/router.py#L280-L335)
- [engine.py:607-690](file://backend/tools/archives/engine.py#L607-L690)

## Architecture Overview
The merge workflow follows a client-server pattern with asynchronous background execution:

```mermaid
sequenceDiagram
    participant User as "User"
    participant UI as "Archive Merger UI"
    participant FE as "archive_merger.js"
    participant BE as "FastAPI /archives/merge"
    participant JOB as "Job Executor"
    participant ENG as "merge_archive()"
    participant Z7 as "7-Zip"
    participant FS as "Temp Directory"

    User->>UI: Select multiple archive parts
    UI->>FE: Update queue and render strip
    User->>FE: Choose output format and click Merge
    FE->>BE: POST multipart/form-data
    BE->>JOB: Submit merge job
    JOB->>ENG: merge_archive(parts, stem, format)
    ENG->>FS: Write sorted parts to disk
    ENG->>Z7: Extract first part (multi-part sequence)
    Z7-->>ENG: Extracted contents
    ENG->>Z7: Repack into target format
    Z7-->>ENG: Final archive bytes
    ENG-->>JOB: Result bytes, filename, media type
    JOB-->>FE: SSE progress events
    FE-->>User: Progress bar → Download result
```

**Diagram sources**
- [archive_merger.js:450-633](file://frontend/tools/archives/archive_merger.js#L450-L633)
- [router.py:280-335](file://backend/tools/archives/router.py#L280-L335)
- [engine.py:607-690](file://backend/tools/archives/engine.py#L607-L690)

## Detailed Component Analysis

### Frontend Archive Merger Interface
The Archive Merger UI is built around a thumbnail card strip inside the drop zone. It provides:

- A toolbar showing the number of files and total size.
- An “Add File” button to select additional archives.
- A “Clear All” button to reset the queue.
- A scrollable card strip where each card shows:
  - An ordinal badge representing its position in the merge order.
  - The archive icon based on the detected format.
  - The file name and file size.
  - A remove button.
- Drag-to-reorder behavior with edge scrolling, hover highlights, and ordinal updates.
- A settings panel below the drop zone that appears when at least one file is queued.

#### Supported Output Formats in the UI
The settings panel exposes three output formats:

| Format Value | Label | Extension |
|---|---|---|
| `zip` | ZIP (.zip) | `.zip` |
| `7z` | 7Z (.7z) | `.7z` |
| `tar` | TAR (.tar) | `.tar` |

The extension shown next to the output filename input updates dynamically when you change the selected format.

#### Duplicate Prevention in the UI
The frontend prevents identical files from being added twice by using a deduplication key based on filename and file size. If you try to add a file already present in the queue, it is ignored silently.

#### Merge Submission Flow
When you click Merge:

1. The queue is cleared from memory.
2. The queue panel and thumbnail strip are removed from the DOM.
3. A `FormData` object is constructed containing:
   - All selected files under the field name `files`.
   - `output_filename`.
   - `output_format`.
4. The request is sent to `/api/archives/merge`.
5. On success, a Server-Sent Events connection is opened for the returned `job_id`.
6. Progress events update both the inline progress ring and the global background job bar.
7. When the job completes, the download is triggered and the UI resets.

```mermaid
flowchart TD
    Start(["User clicks Merge"]) --> Validate["Validate queue length >= 2"]
    Validate -->|Invalid| ShowHint["Show hint: add another file"]
    Validate -->|Valid| ClearUI["Clear queue and panels"]
    ClearUI --> BuildForm["Build FormData with files, name, format"]
    BuildForm --> Upload["POST /api/archives/merge"]
    Upload --> Response{"Upload successful?"}
    Response -->|No| Error["Show upload error"]
    Response -->|Yes| OpenSSE["Open EventSource for job progress"]
    OpenSSE --> Stream["Stream progress updates"]
    Stream --> Done{"Job state = done?"}
    Done -->|No| Stream
    Done -->|Yes| Download["Trigger download and reset UI"]
```

**Diagram sources**
- [archive_merger.js:450-633](file://frontend/tools/archives/archive_merger.js#L450-L633)

**Section sources**
- [archive_merger.js:1-200](file://frontend/tools/archives/archive_merger.js#L1-L200)
- [archive_merger.js:201-450](file://frontend/tools/archives/archive_merger.js#L201-L450)
- [archive_merger.js:450-633](file://frontend/tools/archives/archive_merger.js#L450-L633)
- [archive_merger.css:1-200](file://frontend/tools/archives/archive_merger.css#L1-L200)

### Backend Merge Route
The FastAPI router exposes a `/archives/merge` endpoint. Its responsibilities are:

- Reject empty file lists.
- Normalize the output format against supported formats; default to `zip` if invalid.
- Read every uploaded file into memory and collect `(bytes, filename)` tuples.
- Derive a clean output stem by stripping numeric part suffixes and known archive extensions.
- Submit a background merge job.
- Return a `job_id` immediately so the frontend can connect to SSE progress.

Important behaviors:

| Behavior | Detail |
|---|---|
| Input validation | Returns an error response if no files are provided. |
| Format normalization | Invalid formats fall back to `zip`. |
| Output stem cleanup | Removes trailing numeric suffixes like `.001` and common archive extensions before constructing the final filename. |
| Execution model | Uses the shared job executor rather than processing synchronously in the HTTP handler. |

```mermaid
flowchart TD
    Request["POST /archives/merge"] --> CheckFiles{"Files provided?"}
    CheckFiles -->|No| BadRequest["Return error response"]
    CheckFiles -->|Yes| NormalizeFormat["Normalize output format"]
    NormalizeFormat --> ReadParts["Read all uploaded parts"]
    ReadParts --> CleanStem["Clean output stem"]
    CleanStem --> SubmitJob["Submit background merge job"]
    SubmitJob --> ReturnJobId["Return job_id"]
```

**Diagram sources**
- [router.py:280-335](file://backend/tools/archives/router.py#L280-L335)

**Section sources**
- [router.py:280-335](file://backend/tools/archives/router.py#L280-L335)

### Merge Engine Implementation
The core merge logic lives in `merge_archive`. It implements a two-phase process:

1. **Extract phase** — Writes all parts to a temporary directory, sorts them by filename, extracts from the first part, and lets 7-Zip handle multi-part sequences automatically.
2. **Repack phase** — Packs the extracted contents into the requested output format using 7-Zip.

#### Part Sorting and Order Control
Part ordering is controlled by sorting the input list by filename in lowercase order. This means:

- `.001` comes before `.002`.
- `.z01` comes before `.z02`.
- Mixed naming schemes rely on standard string comparison.
- The user does not currently have explicit control over per-part sort rules beyond the order they appear in the submitted array; however, the engine re-sorts by filename, so the visible drag order affects presentation but not necessarily the internal merge order unless filenames differ only by case.

#### Temporary Files and Safety
All intermediate data is written to a temporary directory created with a `toolceo-merge-` prefix. Parts are copied to a subdirectory called `parts`, and extracted content goes into `extracted`. After reading the final archive, the temporary directory is cleaned up by Python’s context manager.

#### Output Generation
After extraction succeeds, the engine packs everything under the extracted directory into the requested format. If the resulting archive file does not exist or has zero size, a runtime error is raised.

```mermaid
flowchart TD
    Entry(["merge_archive(part_items, output_stem, output_format)"]) --> ValidateParts{"Parts provided?"}
    ValidateParts -->|No| ErrorEmpty["Raise ValueError"]
    ValidateParts -->|Yes| Find7Zip["Find 7-Zip executable"]
    Find7Zip --> LookupSpec["Lookup supported format spec"]
    LookupSpec --> TempDir["Create temporary directory"]
    TempDir --> WriteParts["Write all parts to 'parts' directory"]
    WriteParts --> SortParts["Sort parts by filename"]
    SortParts --> FirstPart["Select first part"]
    FirstPart --> Extract["Extract from first part"]
    Extract --> CheckExtracted{"Any files extracted?"}
    CheckExtracted -->|No| ErrorNoFiles["Raise RuntimeError"]
    CheckExtracted -->|Yes| Repack["Repack into target format"]
    Repack --> ValidateOutput{"Output file exists and non-empty?"}
    ValidateOutput -->|No| ErrorNoOutput["Raise RuntimeError"]
    ValidateOutput -->|Yes| ReturnResult["Return bytes, filename, media type"]
```

**Diagram sources**
- [engine.py:607-690](file://backend/tools/archives/engine.py#L607-L690)

**Section sources**
- [engine.py:607-690](file://backend/tools/archives/engine.py#L607-L690)

### Supported Input Formats and Behaviors
The merge operation does not validate the internal structure of each uploaded part before merging. Instead, it treats the inputs as archive parts and relies on 7-Zip to interpret them.

| Aspect | Current Behavior |
|---|---|
| Multi-part archive sequences | Supported through 7-Zip’s automatic multi-part detection when extracting from the first part. |
| Numeric suffixes | Recognized and stripped from output stems, both in the frontend helper and backend router. |
| Internal archive types | Not explicitly validated; 7-Zip must be able to open the first part as an archive. |
| Destination directory preservation | Directory structure is preserved by 7-Zip extraction and subsequent repacking. |
| File metadata | Metadata preservation depends on the archive format and 7-Zip implementation. |

Note: ToolCEO’s broader archive creation engine defines a larger set of supported formats, including `zip`, `tar`, `7z`, `tar.gz`, `tar.bz2`, `tar.xz`, `wim`, `iso`, and `rar`. However, the Archive Merger UI currently exposes only `zip`, `7z`, and `tar`.

**Section sources**
- [engine.py:1-40](file://backend/tools/archives/engine.py#L1-L40)
- [engine.py:607-690](file://backend/tools/archives/engine.py#L607-L690)
- [archive_merger.js:350-420](file://frontend/tools/archives/archive_merger.js#L350-L420)

### Conflict Resolution Strategy for Duplicate Filenames
The current merge implementation does not implement an explicit duplicate-filename conflict policy such as “keep newer,” “skip duplicates,” or “rename conflicting files.”

What happens instead:

- The frontend avoids adding duplicate entries based on filename plus size.
- The backend sorts parts by filename before writing them to the temporary directory.
- If two different parts resolve to the same normalized filename in the `parts` directory, later writes overwrite earlier ones because the code uses direct path assignment without collision handling.
- During repacking, 7-Zip receives a wildcard expansion of the extracted directory, so conflicts depend on how 7-Zip handles duplicate member paths during creation.

This differs from the general archive creation flow, which explicitly checks for duplicate archive member names and raises a `ValueError` when duplicates are detected.

| Scenario | Current Behavior |
|---|---|
| Two parts with different names | Both are included if their extracted paths differ. |
| Two parts with identical extracted paths | Overwrite semantics apply at the filesystem layer before repacking. |
| Explicit duplicate-policy configuration | Not available in the current merge UI. |

If you need deterministic conflict resolution, rename or organize source parts so their internal paths do not collide before merging.

**Section sources**
- [engine.py:607-690](file://backend/tools/archives/engine.py#L607-L690)
- [engine.py:730-820](file://backend/tools/archives/engine.py#L730-L820)

### Merge Order Controls
The user interface allows you to reorder files by dragging cards. However, the backend sorts parts by filename before merging. Therefore:

- Visual order helps you understand and verify which parts will be processed first.
- Actual merge order is determined by filename comparison.
- There is no separate backend option to disable filename-based sorting.

For predictable results:

- Name parts consistently, especially when using numeric suffixes.
- Verify the displayed ordinals match your intended sequence.
- Avoid relying solely on drag order when filenames may sort differently than expected.

**Section sources**
- [archive_merger.js:201-350](file://frontend/tools/archives/archive_merger.js#L201-L350)
- [engine.py:625-640](file://backend/tools/archives/engine.py#L625-L640)

## Dependency Analysis
The Archive Merger depends on several internal and external components:

```mermaid
graph LR
    ArchivesJS["archives.js<br/>Category Navigation"]
    MergerJS["archive_merger.js"]
    MergerCSS["archive_merger.css"]
    Router["router.py"]
    Engine["engine.py"]
    SevenZip["7-Zip Binary"]
    RAR["rar.exe"]
    ISO["pycdlib"]

    ArchivesJS --> MergerJS
    MergerJS --> Router
    Router --> Engine
    Engine --> SevenZip
    Engine --> RAR
    Engine --> ISO
```

**Diagram sources**
- [archives.js:1-176](file://frontend/scripts/archives.js#L1-L176)
- [archive_merger.js:1-633](file://frontend/tools/archives/archive_merger.js#L1-L633)
- [router.py:1-15](file://backend/tools/archives/router.py#L1-L15)
- [engine.py:1-40](file://backend/tools/archives/engine.py#L1-L40)

Key relationships:

| Dependency | Purpose |
|---|---|
| `archive_merger.js` | Handles user interaction, queue state, and SSE progress. |
| `archive_merger.css` | Styles the thumbnail strip, toolbar, cards, and merge panel. |
| `router.py` | Exposes `/archives/merge` and maps errors to job states. |
| `engine.py` | Implements `merge_archive`, format lookup, temporary-file handling, and 7-Zip calls. |
| 7-Zip | Performs extraction and repacking. |
| `rar.exe` | Used by other archive operations, not directly by merge. |
| `pycdlib` | Used for ISO creation, not directly by merge. |

**Section sources**
- [archives.js:1-176](file://frontend/scripts/archives.js#L1-L176)
- [archive_merger.js:1-633](file://frontend/tools/archives/archive_merger.js#L1-L633)
- [router.py:1-15](file://backend/tools/archives/router.py#L1-L15)
- [engine.py:1-40](file://backend/tools/archives/engine.py#L1-L40)

## Performance Considerations
Archive merging can be resource-intensive because it reads, extracts, and repacks potentially large archives.

### Memory Usage
- All uploaded parts are read into memory before being sent to the backend.
- The backend collects all parts into a list of `(bytes, filename)` tuples.
- The engine writes parts to disk and then reads the final archive back into memory.
- For very large merges, this can increase peak memory usage because parts exist in both browser memory and backend memory simultaneously.

Recommendations:

- Merge smaller batches when possible.
- Avoid selecting dozens of gigabytes of parts in a single operation if your system has limited RAM.
- Close other memory-heavy applications during large merges.

### Disk I/O
The engine uses temporary directories for:

- Writing parts.
- Extracting archive contents.
- Creating the final archive.

This means the operation requires enough free disk space to hold:

- All original parts.
- Extracted contents.
- The final archive.

Recommendations:

- Ensure sufficient free disk space on the drive hosting the temporary directory.
- Prefer faster storage such as SSDs for large merges.
- Avoid running other heavy disk operations concurrently.

### CPU and Compression
Repacking uses 7-Zip, which performs compression according to the target format. Some formats and compression levels are more CPU-intensive than others.

Recommendations:

- Use the default compression settings unless you specifically need higher compression.
- Monitor CPU usage during long merges.
- Cancel jobs if the system becomes unresponsive; cancellation support is implemented for 7-Zip subprocesses.

### Large-Scale Merge Scenarios
ToolCEO documents a maximum of 5,000 files and a 2 GB limit in the broader archive creation engine. While the merge engine itself does not enforce those exact limits in `merge_archive`, related safeguards apply elsewhere in the archive subsystem:

- Maximum file count guard in archive creation.
- Maximum total bytes guard in archive creation.
- Partial extraction warnings for formats that report non-zero exit codes but still produce usable content.

These limits are relevant when merging archives whose extracted contents approach similar thresholds.

**Section sources**
- [engine.py:1-40](file://backend/tools/archives/engine.py#L1-L40)
- [engine.py:607-690](file://backend/tools/archives/engine.py#L607-L690)
- [engine.py:820-900](file://backend/tools/archives/engine.py#L820-L900)
- [README.md:1-200](file://README.md#L1-L200)

## Troubleshooting Guide

### Common Errors and Causes

| Symptom | Likely Cause | Resolution |
|---|---|---|
| “No files provided” | You clicked Merge without adding any files. | Add at least two archive parts. |
| “7-Zip is unavailable. Install the Media Module first.” | The required Media Module is missing. | Install the Media Module through ToolCEO’s module system. |
| “No files found after merging parts” | Parts are corrupted, incomplete, or not valid multi-part archives. | Verify part integrity and use complete sequences. |
| “Failed to create merged archive” | Repacking produced no output or an empty file. | Retry with valid parts and sufficient disk space. |
| Upload fails before SSE starts | Network issue, wrong backend URL, or malformed request. | Check the backend service and retry. |
| Progress stalls near the end | Repacking is still running or the final archive write failed. | Wait briefly; cancel and retry if necessary. |

### Cancellation
Cancellation is supported for 7-Zip subprocesses. If a merge takes too long or you change your mind, the job can be cancelled through the shared job infrastructure.

### Verifying Merge Results
After downloading the merged archive:

1. Inspect its contents using the Archive Inspector tool.
2. Compare file counts and sizes with the original parts.
3. Verify that directory structure matches expectations.
4. If the archive is password-protected, test extraction with the correct password.

### Diagnostic Checklist
- Are all parts from the same split archive?
- Do the filenames follow a consistent sequence?
- Is the Media Module installed?
- Is there enough free disk space?
- Is there enough free RAM?
- Does the first part open successfully in another archive tool?

**Section sources**
- [router.py:280-335](file://backend/tools/archives/router.py#L280-L335)
- [engine.py:607-690](file://backend/tools/archives/engine.py#L607-L690)
- [engine.py:40-120](file://backend/tools/archives/engine.py#L40-L120)

## Conclusion
ToolCEO’s Archive Merger provides a focused, local-first way to consolidate multiple archive parts into a single archive. It preserves directory structure through 7-Zip’s extraction and repacking pipeline, offers a clear drag-to-reorder interface, and integrates with the app’s background job and progress system.

Its current design prioritizes reliability and simplicity over configurability:

- Supported UI output formats: `zip`, `7z`, `tar`.
- Merge order is visually editable but internally sorted by filename.
- Duplicate filename conflicts are not resolved through an explicit policy; avoid collisions by organizing inputs carefully.
- Performance scales with archive size, requiring adequate RAM, disk space, and CPU resources.

For most users, the Archive Merger is best suited for reassembling backup archives, combining partial downloads, and organizing distributed file collections where part filenames are consistent and meaningful.