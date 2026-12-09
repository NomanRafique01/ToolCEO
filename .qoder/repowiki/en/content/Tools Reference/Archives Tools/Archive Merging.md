# Archive Merging

<cite>
**Referenced Files in This Document**   
- [engine.py](file://backend/tools/archives/engine.py)
- [router.py](file://backend/tools/archives/router.py)
- [archive_merger.js](file://frontend/tools/archives/archive_merger.js)
- [archive_merger.css](file://frontend/tools/archives/archive_merger.css)
- [README.md](file://README.md)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Supported Merge Operations and Formats](#supported-merge-operations-and-formats)
7. [Duplicate Handling and Deduplication](#duplicate-handling-and-deduplication)
8. [Frontend Interface and Workflow](#frontend-interface-and-workflow)
9. [Performance Considerations](#performance-considerations)
10. [Troubleshooting Guide](#troubleshooting-guide)
11. [Conclusion](#conclusion)

## Introduction
The archive merging feature combines multiple source archives into a single collection archive. It is part of the broader archive tool suite, which supports creating, extracting, converting, splitting, protecting, unlocking, inspecting, and cleaning archives. The implementation is local: files are processed by the embedded FastAPI backend using 7-Zip and optional RAR engines, with no network upload.

At a high level, the frontend collects one or more archive files from the user, lets them reorder and preview those files, and submits them to a background job. The backend extracts the parts, reassembles their contents, and packages the result into a requested output format. Separate duplicate-scanning and rebinding utilities allow users to identify and remove redundant files inside an archive after inspection.

**Section sources**
- [README.md:1-279](file://README.md#L1-L279)

## Project Structure
The archive merging feature spans three layers:

| Layer | Responsibility | Relevant files |
|---|---|---|
| Frontend UI | File selection, thumbnail queue, drag-to-reorder, output name and format configuration, progress display | [archive_merger.js](file://frontend/tools/archives/archive_merger.js), [archive_merger.css](file://frontend/tools/archives/archive_merger.css) |
| Backend API | HTTP routes for merge, split, convert, protect, unlock, duplicate scan, and duplicate removal | [router.py](file://backend/tools/archives/router.py) |
| Archive engine | Format detection, extraction, repacking, conversion, protection, unlocking, deduplication scanning, and re-packing | [engine.py](file://backend/tools/archives/engine.py) |

```mermaid
graph TB
    User["User"]
    FE_UI["Archive Merger UI<br/>archive_merger.js"]
    FE_CSS["Archive Merger Styles<br/>archive_merger.css"]
    FE_JOB["Background Job UI<br/>toolstate / progress"]
    API["FastAPI Router<br/>/archives/merge"]
    BG["Job Executor"]
    ENG["Archive Engine<br/>merge_archive()"]
    EXE_7Z["7-Zip Binary"]
    EXE_RAR["RAR Binary"]
    FS["Temporary Disk Storage"]

    User --> FE_UI
    FE_UI --> FE_CSS
    FE_UI --> FE_JOB
    FE_UI --> API
    API --> BG
    BG --> ENG
    ENG --> EXE_7Z
    ENG --> EXE_RAR
    ENG --> FS
```

**Diagram sources**
- [archive_merger.js:1-633](file://frontend/tools/archives/archive_merger.js#L1-L633)
- [archive_merger.css:1-513](file://frontend/tools/archives/archive_merger.css#L1-L513)
- [router.py:200-520](file://backend/tools/archives/router.py#L200-L520)
- [engine.py:607-755](file://backend/tools/archives/engine.py#L607-L755)

**Section sources**
- [archive_merger.js:1-633](file://frontend/tools/archives/archive_merger.js#L1-L633)
- [archive_merger.css:1-513](file://frontend/tools/archives/archive_merger.css#L1-L513)
- [router.py:200-520](file://backend/tools/archives/router.py#L200-L520)
- [engine.py:1-1626](file://backend/tools/archives/engine.py#L1-L1626)

## Core Components
The archive merging system has five main responsibilities:

1. **File ingestion and queue management:** Collect multiple archives, avoid duplicate file names plus sizes, and render a draggable card strip.
2. **Output configuration:** Let the user choose ZIP, 7Z, or TAR as the output format and optionally set a custom filename stem.
3. **Background processing:** Submit files through a FastAPI route, receive a job ID, and stream progress via Server-Sent Events.
4. **Backend merge logic:** Extract all parts, preserve directory structure, and repack into the selected format.
5. **Deduplication tools:** Scan an archive for SHA-256 duplicates and rebuild a cleaned archive after removing selected duplicate paths.

Key functions and endpoints include:

| Component | Symbol or Route | Purpose |
|---|---|---|
| Frontend queue handler | `handleArchiveMergerFilesPicked` | Adds new files, skips same-name-plus-size duplicates, updates thumbnails |
| Frontend submit | `_submitMerge` | Posts multipart form data to `/api/archives/merge` |
| Backend merge route | `POST /archives/merge` | Validates input, normalizes format, starts background job |
| Backend merge engine | `merge_archive` | Sorts parts, extracts first part, repacks into target format |
| Duplicate scanner | `scan_archive_duplicates` | Groups identical files by SHA-256 |
| Deduplicated rebuilder | `rebind_archive_deduped` | Removes selected duplicate paths and repacks |

**Section sources**
- [archive_merger.js:200-633](file://frontend/tools/archives/archive_merger.js#L200-L633)
- [router.py:200-520](file://backend/tools/archives/router.py#L200-L520)
- [engine.py:607-755](file://backend/tools/archives/engine.py#L607-L755)
- [engine.py:1353-1626](file://backend/tools/archives/engine.py#L1353-L1626)

## Architecture Overview
The merge workflow follows a layered request-processing pattern.

```mermaid
sequenceDiagram
    participant User as "User"
    participant UI as "Archive Merger UI"
    participant API as "FastAPI /archives/merge"
    participant Job as "Job Executor"
    participant Engine as "merge_archive()"
    participant SevenZip as "7-Zip"
    participant Output as "Merged Archive"

    User->>UI: Select multiple archive files
    UI->>UI: Render thumbnail strip + settings panel
    UI->>API: POST FormData(files, output_filename, output_format)
    API->>Job: Submit background merge job
    Job->>Engine: merge_archive(part_items, output_stem, output_format)
    Engine->>SevenZip: Extract first part into temp directory
    SevenZip-->>Engine: Extracted files
    Engine->>SevenZip: Repack extracted files into target format
    SevenZip-->>Engine: Merged archive bytes
    Engine-->>Job: Result bytes, filename, media type
    Job-->>API: Done state with download metadata
    API-->>UI: SSE progress events
    UI-->>User: Progress ring → download merged archive
```

**Diagram sources**
- [archive_merger.js:470-633](file://frontend/tools/archives/archive_merger.js#L470-L633)
- [router.py:300-370](file://backend/tools/archives/router.py#L300-L370)
- [engine.py:607-755](file://backend/tools/archives/engine.py#L607-L755)

**Section sources**
- [archive_merger.js:470-633](file://frontend/tools/archives/archive_merger.js#L470-L633)
- [router.py:300-370](file://backend/tools/archives/router.py#L300-L370)
- [engine.py:607-755](file://backend/tools/archives/engine.py#L607-L755)

## Detailed Component Analysis

### Backend Merge Engine
The core merge operation is implemented in `merge_archive`. It accepts a list of uploaded archive parts, sorts them by filename, writes them to a temporary directory, extracts the first part, and then repacks the resulting contents into the requested output format.

Important behaviors:

- **Input validation:** Raises a value error if no parts are provided.
- **Part ordering:** Parts are sorted case-insensitively by filename so `.001`, `.002`, etc., are processed in order.
- **Extraction strategy:** Uses the first part as the entry point for extraction. If nothing is extracted, it reports that the parts may be corrupted or incomplete.
- **Repacking strategy:** Uses 7-Zip’s archive command with the target format switch. For formats without a direct 7-Zip switch, the default ZIP behavior is used.
- **Progress mapping:** Progress is divided across writing parts, extracting, and repacking.
- **Output validation:** Fails if the final archive file does not exist or has zero size.

```mermaid
flowchart TD
    Start(["merge_archive called"]) --> ValidateParts["Validate part_items"]
    ValidateParts --> HasParts{"Parts provided?"}
    HasParts -->|No| RaiseError["Raise ValueError"]
    HasParts -->|Yes| ResolveFormat["Resolve supported format spec"]
    ResolveFormat --> SortParts["Sort parts by filename"]
    SortParts --> WriteParts["Write parts to temporary parts directory"]
    WriteParts --> FindFirst["Find first part file"]
    FindFirst --> Extract["Extract first part into temp directory"]
    Extract --> HasContent{"Extracted content exists?"}
    HasContent -->|No| RaiseEmpty["Raise RuntimeError about missing content"]
    HasContent -->|Yes| Repack["Repack extracted files into target format"]
    Repack --> ValidateOutput{"Output file exists and non-empty?"}
    ValidateOutput -->|No| RaiseBuild["Raise build failure"]
    ValidateOutput -->|Yes| ReturnResult["Return archive bytes, filename, media type"]
```

**Diagram sources**
- [engine.py:607-755](file://backend/tools/archives/engine.py#L607-L755)

**Section sources**
- [engine.py:607-755](file://backend/tools/archives/engine.py#L607-L755)

### Backend Merge Route
The `/archives/merge` endpoint validates the incoming files, normalizes the output format, cleans the output stem, and submits a background job.

Key behaviors:

- Requires at least one uploaded file.
- Accepts `output_filename` and `output_format`.
- Normalizes unsupported formats to ZIP.
- Cleans the output stem by stripping known archive extensions and numeric part suffixes such as `.001`.
- Submits a background job through the shared job executor.

```mermaid
sequenceDiagram
    participant Client as "Frontend"
    participant Router as "FastAPI router.merge"
    participant Store as "Job store"
    participant Executor as "job_executor"
    participant Worker as "_run_merge_job"

    Client->>Router: POST /archives/merge
    Router->>Router: Validate files and format
    Router->>Router: Clean output stem
    Router->>Store: Create background job
    Router->>Executor: Submit worker(job_id, parts, stem, format)
    Executor->>Worker: Run merge job
    Worker->>Worker: Call merge_archive(...)
    Worker-->>Executor: Set done or error
```

**Diagram sources**
- [router.py:300-370](file://backend/tools/archives/router.py#L300-L370)

**Section sources**
- [router.py:300-370](file://backend/tools/archives/router.py#L300-L370)

### Frontend Archive Merger UI
The frontend implements a multi-file archive merger UX modeled after the PDF merger. It manages a queue of files, renders a toolbar and thumbnail strip, supports drag-to-reorder, and shows a settings panel below the drop zone.

Main responsibilities:

- Maintains an internal queue of `{file, id}` entries.
- Renders a count pill, total size, Add File button, and Clear All button.
- Builds cards with ordinal position, archive icon, truncated filename, size badge, and remove button.
- Supports drag-to-reorder with edge scrolling, scroll locking during drag, and ordinal updates.
- Renders a merge panel with summary badge, output format selector, filename input, extension badge, and Merge button.
- Prevents merging fewer than two files.
- Submits a multipart form to `/api/archives/merge` and streams SSE progress.

```mermaid
flowchart TD
    FilesSelected["Multiple archive files selected"] --> QueueUpdate["Add to internal queue"]
    QueueUpdate --> RenderStrip["Render thumbnail strip"]
    RenderStrip --> RenderPanel["Render merge panel"]
    RenderPanel --> CanMerge{"Queue length >= 2?"}
    CanMerge -->|No| ShowHint["Show hint to add another file"]
    CanMerge -->|Yes| Configure["Configure output format and filename"]
    Configure --> ClickMerge["User clicks Merge"]
    ClickMerge --> Submit["POST FormData to /api/archives/merge"]
    Submit --> Progress["Stream SSE progress"]
    Progress --> Done["Download merged archive"]
```

**Diagram sources**
- [archive_merger.js:1-633](file://frontend/tools/archives/archive_merger.js#L1-L633)

**Section sources**
- [archive_merger.js:1-633](file://frontend/tools/archives/archive_merger.js#L1-L633)
- [archive_merger.css:1-513](file://frontend/tools/archives/archive_merger.css#L1-L513)

### Duplicate Scanning and Rebinding
While the merge operation itself does not perform content-based deduplication, the archive engine provides separate utilities for finding and removing duplicate files.

#### Duplicate Scanner
`scan_archive_duplicates`:

1. Extracts the archive into a temporary directory.
2. Unwraps nested `.tar` archives when present.
3. Walks every extracted file.
4. Computes SHA-256 hashes in 64 KiB chunks.
5. Groups files by hash.
6. Builds duplicate groups where at least two files share the same hash and have nonzero size.
7. Returns summary statistics, group IDs, file sizes, wasted bytes, and per-file metadata.

#### Deduplicated Rebuilder
`rebind_archive_deduped`:

1. Detects the original archive format.
2. Falls back to ZIP if RAR cannot be found.
3. Extracts the archive.
4. Unwraps nested `.tar` archives.
5. Deletes selected duplicate paths with path traversal checks.
6. Removes empty directories.
7. Repacks into the target format.

```mermaid
flowchart TD
    ScanStart["scan_archive_duplicates(archive_bytes)"] --> ExtractScan["Extract archive to temp directory"]
    ExtractScan --> UnwrapTar{"Nested .tar found?"}
    UnwrapTar -->|Yes| UnwrapInner["Extract inner tar"]
    UnwrapTar -->|No| HashLoop["Walk files and compute SHA-256"]
    UnwrapInner --> HashLoop
    HashLoop --> GroupByHash["Group files by hash"]
    GroupByHash --> BuildGroups["Build duplicate groups with wasted bytes"]
    BuildGroups --> ReturnScan["Return scan report"]

    RebindStart["rebind_archive_deduped(archive_bytes, delete_paths)"] --> ExtractRebind["Extract archive"]
    ExtractRebind --> UnwrapRebind{"Nested .tar found?"}
    UnwrapRebind -->|Yes| UnwrapInnerRebind["Extract inner tar"]
    UnwrapRebind -->|No| DeleteSelected["Delete selected duplicate paths"]
    UnwrapInnerRebind --> DeleteSelected
    DeleteSelected --> CleanDirs["Remove empty directories"]
    CleanDirs --> RepackClean["Repack clean archive"]
    RepackClean --> ReturnClean["Return cleaned archive"]
```

**Diagram sources**
- [engine.py:1353-1626](file://backend/tools/archives/engine.py#L1353-L1626)

**Section sources**
- [engine.py:1353-1626](file://backend/tools/archives/engine.py#L1353-L1626)

## Supported Merge Operations and Formats

### Current Merge Operation
The current merge endpoint is designed to combine multiple uploaded archive files into one output archive. Internally, it treats the inputs as parts to be extracted and repacked.

- **Input:** Multiple archive files.
- **Processing:** Extract the first part and repack its contents.
- **Output:** A single archive in the selected format.

This differs from a true cross-archive merge that would recursively open multiple different archive types and flatten or merge their internal file trees. In the current implementation, the most reliable behavior is achieved when the inputs are compatible parts of a split archive or archives whose top-level contents can be safely extracted and repacked.

### Supported Output Formats
The merge UI exposes these output formats:

| Format | Extension | Notes |
|---|---:|---|
| ZIP | `.zip` | Default fallback; broadly supported |
| 7Z | `.7z` | High compression, widely supported by 7-Zip |
| TAR | `.tar` | Uncompressed archive container |

The backend also recognizes additional archive formats in its general support table:

| Format | Extension | Media Type |
|---|---:|---|
| ZIP | `.zip` | `application/zip` |
| TAR | `.tar` | `application/x-tar` |
| 7Z | `.7z` | `application/x-7z-compressed` |
| TAR.GZ | `.tar.gz` | `application/gzip` |
| TAR.BZ2 | `.tar.bz2` | `application/x-bzip2` |
| TAR.XZ | `.tar.xz` | `application/x-xz` |
| WIM | `.wim` | `application/x-ms-wim` |
| ISO | `.iso` | `application/x-iso9660-image` |
| RAR | `.rar` | `application/vnd.rar` |

### Conversion Support Between Formats
The archive suite includes explicit conversion pairs between ZIP, TAR, 7Z, RAR, and compressed TAR variants. These conversions follow an extract-then-repack strategy and are separate from the merge endpoint.

Supported conversion examples include:

- ZIP to 7Z
- ZIP to TAR
- ZIP to RAR
- 7Z to ZIP
- 7Z to RAR
- TAR to ZIP
- TAR to RAR
- RAR to ZIP
- RAR to 7Z
- Compressed TAR variants to ZIP, 7Z, TAR, or RAR

**Section sources**
- [archive_merger.js:400-520](file://frontend/tools/archives/archive_merger.js#L400-L520)
- [engine.py:21-41](file://backend/tools/archives/engine.py#L21-L41)
- [engine.py:870-1050](file://backend/tools/archives/engine.py#L870-L1050)
- [router.py:200-280](file://backend/tools/archives/router.py#L200-L280)

## Duplicate Handling and Deduplication

### Duplicate Detection Strategy
The duplicate scanner uses SHA-256 hashing rather than relying only on file names or sizes. This means two files with the same name but different content are treated as distinct, while two files with different names but identical content are grouped as duplicates.

Algorithm characteristics:

| Step | Behavior | Complexity Implication |
|---|---|---|
| Extraction | Reads the entire archive into a temporary directory | I/O bound; depends on archive size |
| Traversal | Walks every extracted file | O(n) over files |
| Hashing | Streams each file in 64 KiB chunks | O(total uncompressed bytes) |
| Grouping | Stores file metadata in a dictionary keyed by hash | Memory proportional to number of unique files |
| Sorting | Sorts groups by wasted bytes and files within groups by path depth | Small overhead compared to hashing |

### Duplicate Groups
Each duplicate group contains:

- A group ID
- A short hash prefix
- File size
- Number of files in the group
- Wasted bytes calculated as `(count - 1) * file_size`
- List of file entries with path, name, size, extension, and modification time

### Conflict Resolution and Deduplication Options
There are two relevant behaviors:

1. **Frontend queue deduplication:** When adding files through the UI, files with the same name and size are skipped. This prevents accidentally uploading the same archive twice into the merge queue.
2. **Archive-level duplicate removal:** After scanning, users can select duplicate paths and rebuild the archive without those copies.

Important distinction:

- The **queue deduplication key** is `name::size`.
- The **archive duplicate scanner** uses SHA-256 content hashing.
- The **merge operation itself** does not perform content-based deduplication; it extracts and repacks.

### Recommended Deduplication Workflow
For consolidating backups or distributed datasets where duplicate files are expected:

1. Use the archive duplicate scanner on each archive or on a combined intermediate archive.
2. Review duplicate groups and wasted space.
3. Choose whether to keep one canonical copy and remove other duplicates.
4. Use the rebinding endpoint to produce a cleaned archive.
5. Optionally convert the cleaned archive into a preferred format.

**Section sources**
- [archive_merger.js:520-633](file://frontend/tools/archives/archive_merger.js#L520-L633)
- [engine.py:1353-1626](file://backend/tools/archives/engine.py#L1353-L1626)

## Frontend Interface and Workflow

### File Selection
Users can drop or paste multiple archive files into the active archive tool. The merger adds each file to an internal queue unless a file with the same name and size already exists.

### Thumbnail Strip
The thumbnail strip shows:

- Ordinal position badge
- Archive icon derived from the detected format label
- Truncated filename
- File size badge
- Remove button

A trailing “Add File” card makes it easy to append more archives without leaving the tool.

### Drag-to-Reorder
Drag-to-reorder supports:

- Visual dragging states
- Drop-target highlighting
- Edge scrolling inside the strip
- Main-content scroll locking during drag
- Ordinal badge updates after reordering

### Settings Panel
The merge panel appears below the hero card when there is at least one file. It displays:

- Summary badge showing file count and total size
- Hint message when fewer than two files are selected
- Output format dropdown
- Optional filename input
- Dynamic extension badge
- Disabled Merge button until at least two files are queued

### Submission and Progress
When the user clicks Merge:

1. The queue is cleared.
2. A multipart form is sent to `/api/archives/merge`.
3. The UI switches to a background job state.
4. SSE events update the progress bar and job status.
5. On success, the merged archive is downloaded.

```mermaid
flowchart TD
    DropZone["Drop zone"] --> FilePicker["File picker"]
    FilePicker --> Queue["Internal queue"]
    Queue --> ThumbStrip["Thumbnail strip"]
    ThumbStrip --> Settings["Settings panel"]
    Settings --> MergeButton["Merge button"]
    MergeButton --> Fetch["Fetch /archives/merge"]
    Fetch --> SSE["EventSource progress"]
    SSE --> Download["Download merged archive"]
```

**Diagram sources**
- [archive_merger.js:1-633](file://frontend/tools/archives/archive_merger.js#L1-L633)

**Section sources**
- [archive_merger.js:1-633](file://frontend/tools/archives/archive_merger.js#L1-L633)
- [archive_merger.css:1-513](file://frontend/tools/archives/archive_merger.css#L1-L513)

## Performance Considerations

### Memory and Disk Usage
The backend relies on temporary directories for:

- Inspection
- Extraction
- Splitting
- Merging
- Conversion
- Protection
- Unlocking
- Duplicate scanning
- Deduplicated rebinding

This means large archives can temporarily require disk space roughly equal to the extracted content plus the output archive. The process is I/O-bound and CPU-bound during decompression and recompression.

### Size Limits and Guards
The engine enforces several guards:

- Maximum file count for creation operations.
- Maximum total byte size for creation operations.
- Validation that uploaded files exist and are nonempty.
- Path traversal security checks after extraction.
- Partial extraction warnings handled for formats like DMG or ISO.

### Optimization Techniques
Existing optimizations include:

- Streaming hash computation in fixed-size chunks.
- Temporary directories that are automatically removed.
- Background jobs so the UI remains responsive.
- SSE progress reporting instead of blocking requests.
- Fallback ZIP handling when 7-Zip is unavailable for specific workflows.

### Recommendations for Large Archives
For very large merges or dataset consolidation:

- Prefer outputs in formats with good compression if storage efficiency matters (e.g., 7Z).
- Avoid chaining many conversion steps; convert once to the desired final format.
- Use duplicate scanning before merging when many inputs are likely to contain overlapping backups.
- Monitor available disk space because extraction and repacking create temporary copies.
- Use the dedicated conversion endpoints for full-format transformations rather than repeatedly merging and converting.

**Section sources**
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)
- [engine.py:500-881](file://backend/tools/archives/engine.py#L500-L881)
- [engine.py:1353-1626](file://backend/tools/archives/engine.py#L1353-L1626)

## Troubleshooting Guide

### Common Error Categories

| Symptom | Likely Cause | Resolution |
|---|---|---|
| No files provided | Empty upload to `/archives/merge` | Upload at least one archive file |
| Unsupported archive format | Unknown or invalid input | Use a supported archive format or convert first |
| Merge produced no content | Corrupted, incomplete, or incompatible parts | Verify parts belong together; try ZIP output |
| 7-Zip unavailable | Missing Media Module or 7-Zip binary | Install the required module or binary |
| Incorrect password | Encrypted archive supplied without correct password | Provide the correct password or unlock first |
| Cannot open file as archive | Damaged or unsupported archive | Inspect the archive first; re-create if needed |
| Duplicate archive path | Duplicate internal member path during creation | Rename conflicting files before archiving |
| Security violation | Unsafe traversal path in archive | Reject or sanitize the archive |
| Empty output after merge | Failed repack or missing parts | Check temporary output and retry with a smaller subset |

### Diagnostic Steps
1. **Inspect the archive:** Use the archive inspector to verify contents, encryption status, and format.
2. **Check for duplicates:** Run the duplicate scanner to see whether overlapping backups are inflating expected sizes.
3. **Try ZIP output:** ZIP is the most universally supported fallback format.
4. **Reduce input size:** Test with a small subset of archives to isolate corruption or incompatibility.
5. **Use conversion endpoints:** If you need to move between formats, use the explicit conversion routes rather than relying on merge behavior.

**Section sources**
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)
- [engine.py:201-500](file://backend/tools/archives/engine.py#L201-L500)
- [router.py:200-520](file://backend/tools/archives/router.py#L200-L520)

## Conclusion
The archive merging feature provides a practical way to combine multiple archive inputs into a single collection. Its current implementation focuses on reliable extraction and repacking through 7-Zip, with explicit support for ZIP, 7Z, and TAR as merge outputs, and broader conversion support across ZIP, TAR, 7Z, RAR, and compressed TAR variants.

For robust deduplication, users should combine the merge workflow with the duplicate scanner and rebinding utility. This separation keeps the merge operation simple and predictable while giving power users control over redundant file removal.

For large-scale consolidation tasks—such as combining project backups, aggregating distributed datasets, or merging user-generated content—the recommended approach is:

1. Inspect inputs.
2. Scan for duplicates.
3. Decide which copies to retain.
4. Remove duplicates where appropriate.
5. Merge or convert into a stable, widely supported output format.
6. Verify the final archive with the inspector.

[No sources needed since this section summarizes without analyzing specific files]