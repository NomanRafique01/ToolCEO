# Duplicate File Detection

<cite>
**Referenced Files in This Document**   
- [README.md](file://README.md)
- [backend/tools/archives/engine.py](file://backend/tools/archives/engine.py)
- [backend/tools/archives/router.py](file://backend/tools/archives/router.py)
- [frontend/tools/archives/archive_duplicate.js](file://frontend/tools/archives/archive_duplicate.js)
- [frontend/tools/archives/archive_duplicate.css](file://frontend/tools/archives/archive_duplicate.css)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Scanning Algorithms and Data Model](#scanning-algorithms-and-data-model)
7. [Reporting Interface and Cleanup Actions](#reporting-interface-and-cleanup-actions)
8. [Customization Options](#customization-options)
9. [Practical Usage Scenarios](#practical-usage-scenarios)
10. [Performance Considerations](#performance-considerations)
11. [Troubleshooting Guide](#troubleshooting-guide)
12. [Conclusion](#conclusion)

## Introduction
ToolCEO’s Archive Duplicate Finder is a local, offline tool that scans archives for identical files and lets users remove redundant copies while preserving at least one copy per duplicate group. It is part of ToolCEO’s 48 archive tools and runs entirely on the user’s machine without uploading data to external servers.

The feature has two main phases:
- **Scanning:** The backend extracts the archive, computes SHA-256 hashes for every file, groups identical content, and returns duplicate groups with metadata such as file size, modification time, path, and estimated wasted space.
- **Cleanup:** The frontend presents duplicate groups, allows users to choose which copies to keep or delete, and then rebuilds a clean archive without the selected duplicates.

This document explains the scanning algorithms, reporting interface, customization options, practical examples, performance characteristics, and troubleshooting guidance.

## Project Structure
The duplicate detection feature spans three layers:
- **Frontend UI:** A dedicated panel inside `frontend/tools/archives/archive_duplicate.js`, styled by `archive_duplicate.css`.
- **Backend API:** FastAPI routes under `backend/tools/archives/router.py` expose `/api/archives/duplicates/scan` and `/api/archives/duplicates/rebind`.
- **Backend Engine:** Core logic for scanning and rebinding lives in `backend/tools/archives/engine.py`.

```mermaid
graph TB
    User["User"] --> FE["Frontend Panel<br/>archive_duplicate.js"]
    FE --> API["FastAPI Router<br/>router.py"]
    API --> ENG["Archive Engine<br/>engine.py"]
    ENG --> EXE["7-Zip / RAR"]
    ENG --> FS["Temporary Directory"]
    API --> SSE["Progress Endpoint"]
    FE --> SSE
    FE --> DL["Download Cleaned Archive"]
```

**Diagram sources**
- [frontend/tools/archives/archive_duplicate.js:140-200](file://frontend/tools/archives/archive_duplicate.js#L140-L200)
- [backend/tools/archives/router.py:445-520](file://backend/tools/archives/router.py#L445-L520)
- [backend/tools/archives/engine.py:1353-1626](file://backend/tools/archives/engine.py#L1353-L1626)

**Section sources**
- [README.md:1-200](file://README.md#L1-L200)
- [backend/tools/archives/router.py:1-30](file://backend/tools/archives/router.py#L1-L30)
- [frontend/tools/archives/archive_duplicate.js:1-30](file://frontend/tools/archives/archive_duplicate.js#L1-L30)

## Core Components
- **Duplicate Scanner (`scan_archive_duplicates`):** Extracts an archive into a temporary directory, unwraps nested `.tar` archives, walks all extracted files, computes SHA-256 hashes, groups identical files, and returns summary statistics plus duplicate groups.
- **Rebinding Engine (`rebind_archive_deduped`):** Extracts the archive again, deletes the user-selected duplicate paths, removes empty directories, and repacks the cleaned contents into a new archive.
- **Router Endpoints:**
  - `POST /archives/duplicates/scan`: Accepts an uploaded archive and returns duplicate scan results.
  - `POST /archives/duplicates/rebind`: Accepts an archive, selected paths to remove, optional output filename and format, and starts a background job that produces a cleaned archive.
- **Frontend Panel:** Renders metrics, duplicate groups, per-file keep/delete toggles, search filtering, automatic selection strategies, output naming, and cleanup submission.

**Section sources**
- [backend/tools/archives/engine.py:1353-1480](file://backend/tools/archives/engine.py#L1353-L1480)
- [backend/tools/archives/engine.py:1480-1626](file://backend/tools/archives/engine.py#L1480-L1626)
- [backend/tools/archives/router.py:445-520](file://backend/tools/archives/router.py#L445-L520)
- [frontend/tools/archives/archive_duplicate.js:140-200](file://frontend/tools/archives/archive_duplicate.js#L140-L200)
- [frontend/tools/archives/archive_duplicate.js:200-604](file://frontend/tools/archives/archive_duplicate.js#L200-L604)

## Architecture Overview
The duplicate detection workflow follows a client-server pattern where the Electron frontend calls a local FastAPI service running on `127.0.0.1`. Heavy work is delegated to the Python backend, which uses 7-Zip (and optionally RAR) through subprocesses.

```mermaid
sequenceDiagram
    participant UI as "Frontend Panel"
    participant API as "FastAPI Router"
    participant ENG as "Engine"
    participant SUB as "7-Zip / RAR"
    participant PROGRESS as "SSE Progress"

    UI->>API: POST /archives/duplicates/scan
    API->>ENG: scan_archive_duplicates(archive_bytes, filename)
    ENG->>SUB: extract archive
    SUB-->>ENG: extracted files
    ENG->>ENG: compute SHA-256, group duplicates
    ENG-->>API: duplicate_groups + summary
    API-->>UI: JSON result

    UI->>API: POST /archives/duplicates/rebind
    API->>ENG: rebind_archive_deduped(...)
    ENG->>SUB: extract + delete + repack
    ENG->>PROGRESS: emit percentage updates
    PROGRESS-->>UI: progress events
    API-->>UI: done event with cleaned archive filename
```

**Diagram sources**
- [frontend/tools/archives/archive_duplicate.js:156-200](file://frontend/tools/archives/archive_duplicate.js#L156-L200)
- [frontend/tools/archives/archive_duplicate.js:504-604](file://frontend/tools/archives/archive_duplicate.js#L504-L604)
- [backend/tools/archives/router.py:445-520](file://backend/tools/archives/router.py#L445-L520)
- [backend/tools/archives/engine.py:1353-1626](file://backend/tools/archives/engine.py#L1353-L1626)

## Detailed Component Analysis

### Backend Duplicate Scanner
The scanner performs these steps:
1. Validate input and locate 7-Zip.
2. Write the uploaded archive bytes into a temporary directory.
3. Extract the archive using 7-Zip.
4. If exactly one top-level `.tar` file is present, unwrap it into an inner directory.
5. Walk all extracted files, compute SHA-256 hashes, collect file metadata, and group entries by hash.
6. Build duplicate groups only when a hash appears two or more times and the file size is greater than zero.
7. Sort each group by path depth and length so the first copy is typically a shallower or shorter path.
8. Sort groups by wasted bytes descending.
9. Return summary fields such as total files, uncompressed bytes, duplicate group count, redundant file count, wasted bytes, and the groups themselves.

```mermaid
flowchart TD
    Start(["Start Scan"]) --> Validate["Validate archive bytes and find 7-Zip"]
    Validate --> TempDir["Create temporary extraction directory"]
    TempDir --> Extract["Extract archive with 7-Zip"]
    Extract --> CheckTar{"Top-level .tar found?"}
    CheckTar -->|Yes| Unwrap["Unwrap nested .tar"]
    CheckTar -->|No| Walk["Walk extracted files"]
    Unwrap --> Walk
    Walk --> Hash["Compute SHA-256 and collect metadata"]
    Hash --> Group["Group files by hash"]
    Group --> Filter{"Count >= 2 and size > 0?"}
    Filter -->|No| Skip["Skip non-duplicate"]
    Filter -->|Yes| BuildGroup["Build duplicate group"]
    BuildGroup --> SortGroups["Sort groups by wasted bytes"]
    Skip --> Next["Continue walking"]
    Next --> Walk
    SortGroups --> Result(["Return groups + summary"])
```

**Diagram sources**
- [backend/tools/archives/engine.py:1353-1480](file://backend/tools/archives/engine.py#L1353-L1480)

**Section sources**
- [backend/tools/archives/engine.py:1353-1480](file://backend/tools/archives/engine.py#L1353-L1480)

### Backend Rebinding Engine
The rebinding engine reconstructs a clean archive after the user selects which duplicate copies to remove:
1. Validate input and locate 7-Zip.
2. Detect target archive format from original filename or requested output format.
3. Normalize and sanitize the output filename.
4. Extract the archive into a temporary directory.
5. Unwrap nested `.tar` if needed.
6. Delete selected duplicate paths after validating they remain inside the extraction directory.
7. Remove empty directories left behind.
8. Repack contents into the target format:
   - For TAR.GZ/TAR.BZ2/TAR.XZ: create a `.tar`, then compress it.
   - For RAR: use `rar.exe` if available; otherwise fall back to ZIP.
   - For other formats: use 7-Zip with the appropriate type switch.
9. Verify the output archive exists and is non-empty.
10. Return cleaned archive bytes, safe output name, and media type.

```mermaid
flowchart TD
    Start(["Start Rebind"]) --> Detect["Detect output format"]
    Detect --> Extract["Extract archive"]
    Extract --> Unwrap{"Nested .tar?"}
    Unwrap -->|Yes| UnwrapTar["Unwrap .tar"]
    Unwrap -->|No| Delete["Delete selected duplicate paths"]
    UnwrapTar --> Delete
    Delete --> Sanitize["Remove empty directories"]
    Sanitize --> Pack["Repack into target format"]
    Pack --> ValidateOut{"Output exists and non-empty?"}
    ValidateOut -->|No| Fail["Raise error"]
    ValidateOut -->|Yes| Done(["Return cleaned archive"])
```

**Diagram sources**
- [backend/tools/archives/engine.py:1480-1626](file://backend/tools/archives/engine.py#L1480-L1626)

**Section sources**
- [backend/tools/archives/engine.py:1480-1626](file://backend/tools/archives/engine.py#L1480-L1626)

### Frontend Duplicate Panel
The frontend panel provides:
- A thumbnail showing the selected archive, its size, and a badge indicating whether duplicates were found.
- Metrics strip displaying duplicate sets, redundant files, recoverable space, and total scanned files.
- A toolbar with search filtering, automatic selection, and keep-all actions.
- Duplicate group cards showing file name, size, modification time, path, state label, and toggle buttons.
- An output configuration area with editable filename and live summary text.
- A submit action that sends selected deletion paths to the backend and streams progress via Server-Sent Events.

```mermaid
classDiagram
    class DuplicatePanel {
        +currentFile
        +scanData
        +deletePaths
        +outputStem
        +handleArchiveDuplicateFilePicked(file)
        +removeArchiveDuplicatePanel()
        +_showDuplicatePanel(file, data, color)
        +_renderGroupsHTML(groups)
        +_submitRebind(file, deletePaths, outputFilename, outputFormat)
    }

    class MetricsStrip {
        +duplicateSets
        +redundantFiles
        +recoverableSpace
        +totalFiles
    }

    class GroupCard {
        +groupId
        +fileSize
        +hashShort
        +files
        +toDeleteCount
    }

    class FileItem {
        +path
        +name
        +size
        +modified
        +stateLabel
        +toggleKeepOrRemove()
    }

    DuplicatePanel --> MetricsStrip : "renders"
    DuplicatePanel --> GroupCard : "renders"
    GroupCard --> FileItem : "contains"
```

**Diagram sources**
- [frontend/tools/archives/archive_duplicate.js:140-200](file://frontend/tools/archives/archive_duplicate.js#L140-L200)
- [frontend/tools/archives/archive_duplicate.js:200-604](file://frontend/tools/archives/archive_duplicate.js#L200-L604)

**Section sources**
- [frontend/tools/archives/archive_duplicate.js:140-200](file://frontend/tools/archives/archive_duplicate.js#L140-L200)
- [frontend/tools/archives/archive_duplicate.js:200-604](file://frontend/tools/archives/archive_duplicate.js#L200-L604)
- [frontend/tools/archives/archive_duplicate.css:1-200](file://frontend/tools/archives/archive_duplicate.css#L1-L200)

## Scanning Algorithms and Data Model

### Content Hashing
Duplicate detection is based on SHA-256 content hashing. Each file is read in 64 KiB chunks and hashed incrementally. Files are grouped by their resulting hash value. Empty files are excluded from duplicate groups.

This approach identifies files with identical content regardless of filename differences. It does not treat different filenames with identical content as distinct unless the user explicitly keeps both copies.

### Size Comparison
The implementation does not use size comparison as a separate deduplication filter. Instead, it reads every file and computes its full SHA-256 hash. Size information is included in the response for display and estimation purposes but is not used as a primary matching criterion.

### Metadata Analysis
Metadata collected during scanning includes:
- Relative path inside the extracted archive.
- Base filename.
- File size in bytes.
- Extension derived from the filename suffix.
- Modification time formatted as year-month-day hour-minute.

These values are exposed in the duplicate group entries and used by the frontend for sorting, display, and estimation of saved space.

### Duplicate Group Data Model
A duplicate group contains:
- `id`: Stable identifier for the group.
- `hash`: Shortened SHA-256 representation shown in the UI.
- `file_size`: Size of each identical file.
- `files_count`: Total number of copies in the group.
- `wasted_bytes`: Estimated wasted storage if all but one copy are removed.
- `files`: List of file entries with path, name, size, extension, and modification time.

Groups are sorted by `wasted_bytes` descending, so the most impactful duplicates appear first.

```mermaid
erDiagram
  DUPLICATE_GROUP {
    string id PK
    string hash_short
    int file_size
    int files_count
    long wasted_bytes
  }

  DUPLICATE_FILE_ENTRY {
    string path
    string name
    int size
    string ext
    string modified
  }

  DUPLICATE_GROUP ||--o{ DUPLICATE_FILE_ENTRY : "contains multiple copies"
```

**Diagram sources**
- [backend/tools/archives/engine.py:1431-1480](file://backend/tools/archives/engine.py#L1431-L1480)
- [frontend/tools/archives/archive_duplicate.js:309-360](file://frontend/tools/archives/archive_duplicate.js#L309-L360)

**Section sources**
- [backend/tools/archives/engine.py:1353-1480](file://backend/tools/archives/engine.py#L1353-L1480)
- [frontend/tools/archives/archive_duplicate.js:309-360](file://frontend/tools/archives/archive_duplicate.js#L309-L360)

## Reporting Interface and Cleanup Actions

### Scan Results Summary
After a successful scan, the UI shows:
- Number of duplicate sets.
- Number of redundant files.
- Recoverable space estimate.
- Total files scanned.
- A clean-state message when no duplicates are detected.

### Duplicate Groups Display
Each group card shows:
- Set number.
- Per-file size.
- Short SHA-256 tag.
- Number of copies found.
- Number marked for deletion.
- File rows with name, size, modification time, path, state label, and toggle button.

### Suggested Cleanup Actions
The interface supports several cleanup strategies:
- **Auto-select recommended cleanup:** Keeps the first copy of each duplicate group and marks remaining copies for deletion.
- **Keep all files:** Clears all deletion marks.
- **Per-file toggle:** Switches between Keep and Delete for individual files.
- **Search filter:** Filters visible duplicate entries by path.
- **Minimum-one-copy protection:** Prevents deleting all copies in a group; attempting this shows an error notification.
- **Output customization:** Allows editing the output filename and selecting the output format.
- **Rebuild clean archive:** Submits selected deletion paths to the backend and streams progress until the cleaned archive is ready for download.

```mermaid
sequenceDiagram
    participant User as "User"
    participant Panel as "Duplicate Panel"
    participant Backend as "Duplicates Rebind API"
    participant Engine as "Rebind Engine"

    User->>Panel: Click Keep 1st Copy
    Panel->>Panel: Mark duplicates except first copy
    User->>Panel: Edit output name/format
    User->>Panel: Click Bind without Duplicates
    Panel->>Backend: POST /archives/duplicates/rebind
    Backend->>Engine: Extract, delete selected paths, repack
    Engine-->>Backend: Progress updates
    Backend-->>Panel: SSE progress events
    Backend-->>Panel: Done with cleaned archive filename
    Panel-->>User: Show download prompt
```

**Diagram sources**
- [frontend/tools/archives/archive_duplicate.js:170-200](file://frontend/tools/archives/archive_duplicate.js#L170-L200)
- [frontend/tools/archives/archive_duplicate.js:469-604](file://frontend/tools/archives/archive_duplicate.js#L469-L604)
- [backend/tools/archives/router.py:494-520](file://backend/tools/archives/router.py#L494-L520)
- [backend/tools/archives/engine.py:1480-1626](file://backend/tools/archives/engine.py#L1480-L1626)

**Section sources**
- [frontend/tools/archives/archive_duplicate.js:200-604](file://frontend/tools/archives/archive_duplicate.js#L200-L604)
- [frontend/tools/archives/archive_duplicate.css:1-200](file://frontend/tools/archives/archive_duplicate.css#L1-L200)
- [backend/tools/archives/router.py:494-520](file://backend/tools/archives/router.py#L494-L520)

## Customization Options

### Sensitivity Levels
There is no explicit sensitivity slider or sensitivity setting in the current implementation. Duplicate detection is strict: files must have identical SHA-256 content to be considered duplicates. This means:
- Files with different content are never grouped together.
- Files with identical content are always grouped together.
- There is no fuzzy matching, similarity threshold, or approximate duplicate detection.

If future versions add sensitivity, it would likely affect how candidates are prefiltered before hashing, but the current code hashes every file directly.

### File Type Filtering
There is no built-in file type filter for duplicate detection. All files in the archive are scanned regardless of extension. Extensions are captured for icon rendering and metadata display, but they do not influence grouping.

### Exclusion Patterns
There is no exclusion pattern configuration in the duplicate detection UI or backend logic. The scanner walks all extracted files. To exclude files today, users would need to:
- Manually remove unwanted duplicates from the group before submitting.
- Preprocess the archive outside ToolCEO.
- Request a future enhancement to support exclusion patterns.

### Output Format and Naming
Users can customize:
- **Output filename:** Default is based on the original archive stem plus `_deduped` or `_no_duplicates`, depending on the flow.
- **Output format:** Defaults to the detected archive format; fallbacks exist for unsupported or missing formats.

**Section sources**
- [backend/tools/archives/engine.py:1353-1480](file://backend/tools/archives/engine.py#L1353-L1480)
- [backend/tools/archives/engine.py:1480-1626](file://backend/tools/archives/engine.py#L1480-L1626)
- [frontend/tools/archives/archive_duplicate.js:156-200](file://frontend/tools/archives/archive_duplicate.js#L156-L200)
- [frontend/tools/archives/archive_duplicate.js:469-604](file://frontend/tools/archives/archive_duplicate.js#L469-L604)

## Practical Usage Scenarios

### Finding Redundant Backups
Common scenarios include:
- Multiple backup folders containing identical project snapshots.
- Versioned archives where old versions contain unchanged assets.
- Exported reports duplicated across subfolders.

Workflow:
1. Drop the archive into the Archive Duplicate Finder.
2. Review duplicate groups ordered by wasted space.
3. Use Auto-select to keep the first copy of each group.
4. Inspect per-file paths to decide whether a deeper or shallower copy should be kept.
5. Submit to rebuild a clean archive.

### Optimizing Archive Sizes
When large binary files such as images, videos, datasets, or compiled assets are duplicated:
- The wasted-bytes calculation helps identify high-impact groups.
- Sorting groups by wasted bytes surfaces the largest savings first.
- Removing redundant copies reduces uncompressed storage usage and often reduces compressed archive size.

### Maintaining Clean Archive Collections
For collections of archives:
- Run duplicate detection on frequently updated archives.
- Keep consistent naming conventions so the first copy is usually the preferred version.
- Use the search filter to locate specific duplicate paths.
- Regularly rebinding archives prevents accumulation of redundant backups over time.

[No sources needed since this section provides practical guidance without analyzing specific files]

## Performance Considerations

### Time Complexity
The dominant operation is reading every file and computing SHA-256:
- Let `N` be the number of files.
- Let `C` be the total number of bytes across all files.
- Hashing cost is approximately `O(C)`.
- Grouping by hash is approximately `O(N)` average case using a hash map.
- Sorting duplicate groups is `O(G log G)`, where `G` is the number of duplicate groups.
- Sorting files within a group is `O(k log k)`, where `k` is the number of copies in that group.

In practice, scanning time scales with the total uncompressed size of the archive because every file is fully read.

### Space Complexity
- Temporary extraction directory holds all uncompressed files during scanning and rebinding.
- In-memory structures store file metadata and hash-to-files mappings.
- For very large archives, disk I/O and temporary storage can become the bottleneck.

### I/O and Process Management
- Extraction and repacking are performed by external 7-Zip or RAR processes.
- Progress is parsed from process output.
- Cancellation support is implemented for creation, extraction, conversion, and other jobs; duplicate scanning and rebinding integrate with the same infrastructure, though the scan endpoint currently returns synchronously after scanning.

### Recommendations for Large Archives
- Prefer smaller, well-organized archives instead of monolithic archives with deeply nested duplicates.
- Use Auto-select to quickly mark obvious redundant copies.
- Avoid keeping extremely large duplicate groups unless necessary.
- Monitor temporary disk space during rebinding, as the engine extracts, deletes, and repacks the archive.
- If repeated analysis is needed, consider maintaining a normalized archive structure so duplicate groups are predictable.

**Section sources**
- [backend/tools/archives/engine.py:1353-1480](file://backend/tools/archives/engine.py#L1353-L1480)
- [backend/tools/archives/engine.py:1480-1626](file://backend/tools/archives/engine.py#L1480-L1626)
- [backend/tools/archives/router.py:445-520](file://backend/tools/archives/router.py#L445-L520)

## Troubleshooting Guide

### Common Issues and Resolutions

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Scan fails with “Selected archive file is empty” | Uploaded file has no content | Select a valid non-empty archive. |
| Scan fails because 7-Zip is unavailable | Media Module not installed | Install the required Media Module so 7-Zip is available. |
| Cannot extract archive for duplicate scanning | Password-protected or corrupted archive | Provide correct password or repair the archive before scanning. |
| Could not extract archive contents to scan | Partial extraction produced no usable files | Try a different archive or repair it externally. |
| Rebinding produces empty or missing archive | Extraction or packing failed | Verify archive integrity and retry. |
| Cannot remove all copies | UI safety rule prevents deleting every copy in a group | Keep at least one copy per duplicate group. |
| RAR output falls back to ZIP | RAR executable not found | Install RAR or accept ZIP output. |

### Error Handling Paths
- **ValueError from backend:** Usually indicates invalid input, wrong password, or unsupported archive access. The router returns a 400 error.
- **General exceptions:** The router wraps them in a 500 error response.
- **Frontend errors:** Notifications and progress errors are shown in the drop zone.
- **Cancellation:** Background jobs support cancellation through the shared job executor and cancel endpoint.

**Section sources**
- [backend/tools/archives/engine.py:1353-1626](file://backend/tools/archives/engine.py#L1353-L1626)
- [backend/tools/archives/router.py:445-520](file://backend/tools/archives/router.py#L445-L520)
- [frontend/tools/archives/archive_duplicate.js:156-200](file://frontend/tools/archives/archive_duplicate.js#L156-L200)
- [frontend/tools/archives/archive_duplicate.js:409-448](file://frontend/tools/archives/archive_duplicate.js#L409-L448)

## Conclusion
ToolCEO’s duplicate file detection for archives is a straightforward, security-conscious, and user-controlled system. It relies on SHA-256 content hashing rather than fuzzy matching, ensuring that duplicate groups represent truly identical files. The frontend provides clear reporting, safe cleanup controls, and a guided workflow for rebuilding clean archives.

Current limitations include:
- No sensitivity settings.
- No file-type filtering.
- No exclusion patterns.
- Strict exact-content matching.

Future enhancements could add configurable sensitivity, file-type filters, exclusion rules, and more sophisticated candidate prefiltering for very large archives. Until then, the existing design offers reliable duplicate detection, transparent reporting, and safe cleanup for common archival maintenance tasks.

[No sources needed since this section summarizes without analyzing specific files]