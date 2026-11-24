# Archives Tools

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/archives/engine.py)
- [router.py](file://backend/tools/archives/router.py)
- [archives.js](file://frontend/scripts/archives.js)
- [archive_create.js](file://frontend/tools/archives/archive_create.js)
- [archive_extract.js](file://frontend/tools/archives/archive_extract.js)
- [archive_splitter.js](file://frontend/tools/archives/archive_splitter.js)
- [archive_merger.js](file://frontend/tools/archives/archive_merger.js)
- [archive_protect.js](file://frontend/tools/archives/archive_protect.js)
- [archive_duplicate.js](file://frontend/tools/archives/archive_duplicate.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Supported Formats and Operations](#supported-formats-and-operations)
7. [Security and Password Features](#security-and-password-features)
8. [Performance and Large-Archive Behavior](#performance-and-large-archive-behavior)
9. [Dependency Model](#dependency-model)
10. [Practical Usage Scenarios](#practical-usage-scenarios)
11. [Troubleshooting Guide](#troubleshooting-guide)
12. [Conclusion](#conclusion)

## Introduction
The archive management tools provide a complete workflow for creating, extracting, converting, splitting, merging, protecting, unlocking, and deduplicating archives. The system supports ZIP, TAR, 7Z, RAR, WIM, ISO, GZ, BZ2, XZ, CAB, and DMG formats through a layered architecture:

- **Frontend tool modules** render the user interface, collect files, show progress, and submit jobs to the backend.
- **Backend FastAPI router** exposes HTTP endpoints under `/api/archives`.
- **Engine layer** executes external processing engines, primarily 7-Zip and WinRAR CLI, with a Python fallback for basic ZIP operations when the engine is unavailable.
- **Job executor** runs long-running tasks asynchronously and tracks progress, cancellation, and completion.

This documentation focuses on how these pieces work together, what operations are supported, how security is handled, and how large or complex archives are processed safely.

## Project Structure
The archive feature is split across three main layers:

| Layer | Location | Responsibility |
|---|---|---|
| Frontend tool registry and navigation | `frontend/scripts/archives.js` | Defines archive tool cards, categories, icons, and routing helpers such as programmatic ZIP extraction routing. |
| Per-tool frontend logic | `frontend/tools/archives/*.js` | Implements UI state, file picking, settings panels, progress bars, background job synchronization, and download handling. |
| Backend API and engine | `backend/tools/archives/router.py`, `backend/tools/archives/engine.py` | Exposes REST endpoints, validates input, starts background jobs, calls 7-Zip/WinRAR, and returns payloads or directory results. |

```mermaid
graph TB
    FE_Archives["frontend/scripts/archives.js<br/>Tool registry and routing"] --> FE_Create["frontend/tools/archives/archive_create.js"]
    FE_Archives --> FE_Extract["frontend/tools/archives/archive_extract.js"]
    FE_Archives --> FE_Split["frontend/tools/archives/archive_splitter.js"]
    FE_Archives --> FE_Merge["frontend/tools/archives/archive_merger.js"]
    FE_Archives --> FE_Protect["frontend/tools/archives/archive_protect.js"]
    FE_Archives --> FE_Duplicate["frontend/tools/archives/archive_duplicate.js"]

    FE_Create --> BE_Router["backend/tools/archives/router.py"]
    FE_Extract --> BE_Router
    FE_Split --> BE_Router
    FE_Merge --> BE_Router
    FE_Protect --> BE_Router
    FE_Duplicate --> BE_Router

    BE_Router --> BE_Engine["backend/tools/archives/engine.py"]
    BE_Engine --> SevenZip["7-Zip executable"]
    BE_Engine --> WinRar["WinRAR rar.exe"]
    BE_Engine --> PyZip["Python zipfile fallback"]
    BE_Engine --> PyCdlib["pycdlib (ISO creation)"]
```

**Diagram sources**
- [archives.js:1-176](file://frontend/scripts/archives.js#L1-L176)
- [archive_create.js:1-200](file://frontend/tools/archives/archive_create.js#L1-L200)
- [archive_extract.js:1-200](file://frontend/tools/archives/archive_extract.js#L1-L200)
- [archive_splitter.js:1-200](file://frontend/tools/archives/archive_splitter.js#L1-L200)
- [archive_merger.js:1-200](file://frontend/tools/archives/archive_merger.js#L1-L200)
- [archive_protect.js:1-200](file://frontend/tools/archives/archive_protect.js#L1-L200)
- [archive_duplicate.js:1-200](file://frontend/tools/archives/archive_duplicate.js#L1-L200)
- [router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)

**Section sources**
- [archives.js:1-294](file://frontend/scripts/archives.js#L1-L294)
- [router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)

## Core Components
The archive subsystem has six core operational areas:

| Operation | Primary Frontend File | Backend Endpoint | Engine Function |
|---|---|---|---|
| Create archive | `archive_create.js` | `POST /archives/create` | `create_archive` |
| Extract archive | `archive_extract.js` | `POST /archives/extract` | `extract_archive` |
| Inspect archive | `archive_inspector.*` | `POST /archives/inspect`, `POST /archives/extract/info` | `inspect_archive` |
| Convert format | Multiple convert routes | `POST /archives/convert/{source}-to-{target}` | `convert_archive` |
| Split archive | `archive_splitter.js` | `POST /archives/split` | `split_archive` |
| Merge parts | `archive_merger.js` | `POST /archives/merge` | `merge_archive` |
| Protect / unlock | `archive_protect.js` | `POST /archives/protect`, `POST /archives/unlock` | `protect_archive`, `unlock_archive` |
| Duplicate scan / rebind | `archive_duplicate.js` | `POST /archives/duplicates/scan`, `POST /archives/duplicates/rebind` | `scan_archive_duplicates`, `rebind_archive_deduped` |

All long-running operations return a `job_id` immediately and use background job tracking for progress updates. Short read-only operations like inspection may return results directly.

**Section sources**
- [router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [router.py:200-520](file://backend/tools/archives/router.py#L200-L520)
- [engine.py:200-500](file://backend/tools/archives/engine.py#L200-L500)
- [engine.py:500-881](file://backend/tools/archives/engine.py#L500-L881)
- [engine.py:1000-1353](file://backend/tools/archives/engine.py#L1000-L1353)

## Architecture Overview
The archive flow follows a clear request-to-execution pattern:

```mermaid
sequenceDiagram
    participant User as "User"
    participant Frontend as "Archive Tool Module"
    participant Router as "FastAPI Archive Router"
    participant JobStore as "Background Job Store"
    participant Executor as "Job Executor"
    participant Engine as "Archive Engine"
    participant External as "7-Zip / WinRAR"

    User->>Frontend: Select files and operation
    Frontend->>Router: POST /archives/* with files and options
    Router->>JobStore: create_job()
    Router->>Executor: submit(background function, job_id, arguments)
    Executor->>Engine: Call operation function
    Engine->>External: Run 7-Zip or rar.exe command
    External-->>Engine: stdout progress and output
    Engine-->>Executor: Result bytes, filename, media type
    Executor->>JobStore: set_progress(job_id, percent)
    Executor->>JobStore: set_done(job_id, result, filename, media_type)
    Frontend->>JobStore: Poll or subscribe to SSE progress
    JobStore-->>Frontend: Progress or completion payload
    Frontend-->>User: Show download, folder, or result
```

**Diagram sources**
- [router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [router.py:200-520](file://backend/tools/archives/router.py#L200-L520)
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)
- [engine.py:500-881](file://backend/tools/archives/engine.py#L500-L881)

### Control Flow Details
- **Creation**: Files are materialized into memory, validated, written to a temporary directory, and passed to 7-Zip or WinRAR depending on the target format.
- **Extraction**: The engine extracts via 7-Zip; if no engine is available but the archive is ZIP, it falls back to Python’s `zipfile`.
- **Splitting**: Uses 7-Zip’s `-v` flag to split an already compressed archive into equal-size parts, then packages those parts into a delivery ZIP.
- **Merging**: Sorts uploaded part files by name, extracts the first part, and repacks all extracted content into the requested output format.
- **Protection**: Extracts the source archive without password, then repacks it with AES-256 encryption using the selected output format.
- **Unlocking**: Extracts with the provided password and repacks the result without password protection.
- **Duplicate handling**: Scans archive contents by content hash, groups identical files, allows selection of which copies to remove, and rebuilds a clean archive.

## Detailed Component Analysis

### Creation Pipeline
The creation pipeline supports many formats, including ZIP, TAR, TAR.GZ, TAR.BZ2, TAR.XZ, 7Z, RAR, WIM, and ISO.

Key behaviors:
- A maximum of 5,000 files can be archived at once.
- Total input size is limited to 2 GB.
- Duplicate member paths inside one archive are rejected.
- ZIP creation uses 7-Zip when available, Python’s `zipfile` as a fallback, or WinRAR for RAR.
- ISO creation uses `pycdlib` because 7-Zip cannot create ISO images.
- TAR-based formats use a two-step process: create a TAR bundle, then compress it.
- RAR creation uses WinRAR CLI with best compression.

```mermaid
flowchart TD
    Start(["Create Archive"]) --> Validate["Validate items, count, and total size"]
    Validate --> Format{"Target format"}
    Format -->|rar| RarCreate["Write files to temp dir<br/>Call rar.exe -m5"]
    Format -->|iso| IsoCreate["Use pycdlib to build ISO image"]
    Format -->|tar-compressed| TarTwoStep["Create .tar with 7-Zip<br/>Then compress with gzip/bzip2/xz"]
    Format -->|zip| ZipPath{"7-Zip available?"}
    ZipPath -->|Yes| ZipSevenZip["Call 7-Zip to create ZIP"]
    ZipPath -->|No| ZipPython["Fallback to Python zipfile"]
    RarCreate --> Output["Return bytes, filename, media type"]
    IsoCreate --> Output
    TarTwoStep --> Output
    ZipSevenZip --> Output
    ZipPython --> Output
```

**Diagram sources**
- [engine.py:500-881](file://backend/tools/archives/engine.py#L500-L881)
- [engine.py:881-1000](file://backend/tools/archives/engine.py#L881-L1000)

#### Compression Levels
- **ZIP fallback path**: Accepts a `compression_level` parameter. Level 0 uses stored mode; higher levels map to Python’s ZIP compression level mapping.
- **7-Zip path**: The current creation command does not expose a tunable 7-Zip compression level; it relies on 7-Zip defaults.
- **RAR path**: Uses best compression (`-m5`) through WinRAR CLI.
- **ISO path**: No compression-level option is exposed; ISO creation is image-focused rather than general-purpose compression.

For most users, the practical recommendation is:
- Use ZIP for broad compatibility.
- Use 7Z for strong compression.
- Use RAR only when required by downstream tools that expect RAR.
- Use TAR.GZ/TAR.BZ2/TAR.XZ for Unix-friendly packaging.

**Section sources**
- [engine.py:881-1000](file://backend/tools/archives/engine.py#L881-L1000)
- [engine.py:500-881](file://backend/tools/archives/engine.py#L500-L881)
- [archive_create.js:1-200](file://frontend/tools/archives/archive_create.js#L1-L200)

### Extraction Pipeline
Extraction supports ZIP, RAR, 7Z, TAR, TAR.GZ, TAR.BZ2, TAR.XZ, GZ, BZ2, XZ, CAB, ISO, and DMG.

Important behaviors:
- Empty archives raise an error.
- Archives larger than 2 GB raise an error before processing.
- If 7-Zip is unavailable and the archive is ZIP, the backend falls back to Python’s `zipfile`.
- When a destination directory is chosen, extraction writes directly into that folder instead of returning a ZIP download.
- Single-file extractions return the file payload directly.
- Multi-file extractions package the result into a ZIP.
- Nested single `.tar` archives are automatically unwrapped.
- Path traversal validation rejects unsafe archive paths.

```mermaid
flowchart TD
    Start(["Extract Archive"]) --> CheckEmpty["Reject empty archive"]
    CheckEmpty --> CheckSize{"Size > 2 GB?"}
    CheckSize -->|Yes| Error["Raise error"]
    CheckSize -->|No| EngineCheck{"7-Zip available?"}
    EngineCheck -->|No and ZIP| PythonZip["Use Python zipfile fallback"]
    EngineCheck -->|No and not ZIP| Error7Zip["Require 7-Zip"]
    EngineCheck -->|Yes| DestCheck{"Destination directory?"}
    DestCheck -->|Yes| ExtractDir["Extract directly into destination"]
    DestCheck -->|No| TempExtract["Extract into temp directory"]
    ExtractDir --> UnwrapTar["Unwrap nested .tar if present"]
    TempExtract --> UnwrapTar
    UnwrapTar --> TraverseCheck["Validate extracted paths"]
    TraverseCheck --> OneFile{"Exactly one file?"}
    OneFile -->|Yes| ReturnFile["Return file payload"]
    OneFile -->|No| PackageZip["Package into ZIP download"]
    PythonZip --> ReturnFlow["Return payload or directory"]
    ReturnFile --> ReturnFlow
    PackageZip --> ReturnFlow
```

**Diagram sources**
- [engine.py:200-500](file://backend/tools/archives/engine.py#L200-L500)

#### Extracting Specific Files from Nested Structures
The current extract endpoint extracts the whole archive. To extract specific files:
1. Use the **Inspect** endpoint to list entries and identify exact paths.
2. Use the **Extract Info** endpoint to preview metadata.
3. For targeted extraction, the recommended workflow is to inspect, decide whether full extraction is acceptable, or extend the backend to accept a filtered file-path list.
4. For nested tar archives, the engine automatically unwraps a single nested `.tar`, making top-level files easier to locate.

**Section sources**
- [engine.py:200-500](file://backend/tools/archives/engine.py#L200-L500)
- [router.py:1-120](file://backend/tools/archives/router.py#L1-L120)

### Splitting Pipeline
Splitting divides an existing archive into equal-sized volume parts suitable for transfer, email limits, or filesystem constraints.

Frontend behavior:
- Offers predefined chunk sizes ranging from 1 MB up to 4 GB.
- Filters out options larger than the source archive.
- Defaults to a sensible split size based on half the archive size.
- Returns a ZIP containing all parts so the frontend downloads one artifact.

Backend behavior:
- Uses 7-Zip’s `-v<size>` flag to split the archive.
- Produces numbered part files such as `.001`, `.002`.
- Packages all parts into a delivery ZIP named `<stem>_parts.zip`.

```mermaid
flowchart TD
    Start(["Split Archive"]) --> Validate["Reject empty archive"]
    Validate --> Compute["Compute part size in bytes"]
    Compute --> Split["7-Zip 'a' with -v to create numbered parts"]
    Split --> Gather["Collect *.zip.* part files"]
    Gather --> Package["Package parts into delivery ZIP"]
    Package --> Download["Return delivery ZIP"]
```

**Diagram sources**
- [engine.py:500-881](file://backend/tools/archives/engine.py#L500-L881)
- [archive_splitter.js:1-200](file://frontend/tools/archives/archive_splitter.js#L1-L200)

**Section sources**
- [engine.py:500-881](file://backend/tools/archives/engine.py#L500-L881)
- [archive_splitter.js:1-200](file://frontend/tools/archives/archive_splitter.js#L1-L200)

### Merging Pipeline
Merging combines multiple archive parts into a single archive. It is useful when receiving split archives or consolidating multiple related archives.

Backend behavior:
- Sorts uploaded parts by filename to preserve order.
- Writes all parts to a temporary directory.
- Extracts the first part.
- Repacks extracted content into the requested output format.
- Returns the merged archive bytes, filename, and media type.

```mermaid
flowchart TD
    Start(["Merge Parts"]) --> ValidateParts["Reject empty part list"]
    ValidateParts --> Sort["Sort parts by filename"]
    Sort --> WriteTemp["Write parts to temp directory"]
    WriteTemp --> ExtractFirst["Extract first part"]
    ExtractFirst --> CheckFiles{"Any extracted files?"}
    CheckFiles -->|No| Error["Error: corrupted or incomplete parts"]
    CheckFiles -->|Yes| Repack["Repack into selected output format"]
    Repack --> Return["Return merged archive"]
```

**Diagram sources**
- [engine.py:500-881](file://backend/tools/archives/engine.py#L500-L881)

**Section sources**
- [engine.py:500-881](file://backend/tools/archives/engine.py#L500-L881)
- [archive_merger.js:1-200](file://frontend/tools/archives/archive_merger.js#L1-L200)

### Protection and Unlock Pipeline
Protection adds AES-256 password encryption; unlocking removes it.

Supported protection formats:
- ZIP: AES-256 via 7-Zip.
- 7Z: AES-256 with optional header encryption.
- RAR: AES-256 via WinRAR CLI, with header encryption enforced for security.

Unlock supports ZIP, 7Z, RAR, and any 7-Zip-extractable encrypted archive.

```mermaid
flowchart TD
    ProtectStart(["Protect Archive"]) --> ValidatePassword["Reject empty password or unsupported format"]
    ValidatePassword --> ExtractSource["Extract source without password"]
    ExtractSource --> UnwrapTar["Unwrap nested .tar if present"]
    UnwrapTar --> TargetFormat{"Target format"}
    TargetFormat -->|zip| ZipAES["7-Zip ZIP with -mem=AES256"]
    TargetFormat -->|7z| SevenZipAES["7-Zip 7Z with AES and optional header encryption"]
    TargetFormat -->|rar| RarAES["WinRAR with -p and -hp header encryption"]
    ZipAES --> ProtectDone["Return encrypted archive"]
    SevenZipAES --> ProtectDone
    RarAES --> ProtectDone

    UnlockStart(["Unlock Archive"]) --> ValidateUnlock["Reject empty password"]
    ValidateUnlock --> DetectExt["Detect original format"]
    DetectExt --> Decrypt["Extract with password"]
    Decrypt --> CheckExtracted{"Any files extracted?"}
    CheckExtracted -->|No| WrongPassword["Raise incorrect password error"]
    CheckExtracted -->|Yes| RepackPlain["Repack without password in same format"]
    RepackPlain --> UnlockDone["Return unencrypted archive"]
```

**Diagram sources**
- [engine.py:1000-1353](file://backend/tools/archives/engine.py#L1000-L1353)

**Section sources**
- [engine.py:1000-1353](file://backend/tools/archives/engine.py#L1000-L1353)
- [archive_protect.js:1-200](file://frontend/tools/archives/archive_protect.js#L1-L200)

### Duplicate Scanner and Rebuilder
The duplicate scanner groups files by SHA-256 content hash. The frontend:
- Sends the archive to `/archives/duplicates/scan`.
- Shows duplicate groups.
- Defaults to keeping the first file in each group and marking later duplicates for deletion.
- Submits selected deletions through `/archives/duplicates/rebind`.

The backend:
- Scans archive contents.
- Groups identical files.
- Rebuilds the archive after removing selected duplicate paths.

```mermaid
flowchart TD
    ScanStart(["Scan Duplicates"]) --> SendScan["POST /archives/duplicates/scan"]
    SendScan --> GroupByHash["Group files by SHA-256"]
    GroupByHash --> PresentGroups["Present duplicate groups in UI"]
    PresentGroups --> UserSelect["User selects which copies to delete"]
    UserSelect --> Rebind["POST /archives/duplicates/rebind"]
    Rebind --> RemovePaths["Remove selected paths from archive"]
    RemovePaths --> CleanArchive["Return cleaned archive"]
```

**Diagram sources**
- [router.py:420-520](file://backend/tools/archives/router.py#L420-L520)
- [engine.py:1353-1626](file://backend/tools/archives/engine.py#L1353-L1626)
- [archive_duplicate.js:1-200](file://frontend/tools/archives/archive_duplicate.js#L1-L200)

**Section sources**
- [router.py:420-520](file://backend/tools/archives/router.py#L420-L520)
- [engine.py:1353-1626](file://backend/tools/archives/engine.py#L1353-L1626)
- [archive_duplicate.js:1-200](file://frontend/tools/archives/archive_duplicate.js#L1-L200)

## Supported Formats and Operations

### Format Support Matrix
| Operation | ZIP | TAR | 7Z | RAR | WIM | ISO | GZ/BZ2/XZ | CAB/DMG |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Create | Yes | Yes | Yes | Yes | Yes | Yes | Via TAR wrappers | Not a primary creation target |
| Extract | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Convert | Yes | Yes | Yes | Yes | Limited | Limited | Yes | Limited |
| Split | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Merge | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Protect | Yes | No | Yes | Yes | No | No | No | No |
| Unlock | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Inspect | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Duplicate scan | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |

Notes:
- TAR.GZ, TAR.BZ2, and TAR.XZ are treated as TAR plus a compression wrapper.
- ISO creation is implemented through `pycdlib`, not 7-Zip.
- RAR creation and RAR-specific protection use WinRAR CLI.
- Conversion routes are generated programmatically for supported source-target pairs.

**Section sources**
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)
- [engine.py:1000-1353](file://backend/tools/archives/engine.py#L1000-L1353)
- [router.py:200-320](file://backend/tools/archives/router.py#L200-L320)

### Compression Levels Summary
| Format | Backend Implementation | Practical Compression Behavior |
|---|---|---|
| ZIP (7-Zip) | Calls 7-Zip default command | Depends on 7-Zip defaults |
| ZIP (Python fallback) | Maps level to `zipfile.ZIP_DEFLATED` with level 1, 6, or 9 | Lower CPU usage at low levels, higher compression at level 9 |
| RAR | Uses `rar.exe -m5` | Best compression preset |
| 7Z | Uses 7-Zip default command | Strong compression by default |
| TAR wrappers | Creates uncompressed TAR, then applies gzip/bzip2/xz | Compression depends on underlying compressor |
| ISO | Uses `pycdlib` | Image layout focused, not general compression |

**Section sources**
- [engine.py:881-1000](file://backend/tools/archives/engine.py#L881-L1000)
- [engine.py:500-881](file://backend/tools/archives/engine.py#L500-L881)

### Chunk Sizing Options
The splitter frontend offers:
- 1 MB
- 5 MB
- 10 MB
- 25 MB
- 50 MB
- 100 MB
- 250 MB
- 500 MB
- 700 MB (CD)
- 1 GB
- 2 GB
- 4 GB (FAT32 maximum)

These values are filtered against the actual archive size and default to a value near half the archive size when possible.

**Section sources**
- [archive_splitter.js:1-200](file://frontend/tools/archives/archive_splitter.js#L1-L200)

## Security and Password Features

### Password Protection
- ZIP uses AES-256 through 7-Zip.
- 7Z supports AES-256 with an optional header encryption toggle.
- RAR uses WinRAR CLI with password and header encryption.
- The protect operation requires the source archive to be extractable without a password; already protected archives should be unlocked first.

### Password Unlocking
- The unlock operation decrypts the archive and repacks it without a password.
- Incorrect passwords produce user-friendly errors.
- Partial extraction failures are treated as likely password issues.

### Path Safety
- Input member names are normalized and validated.
- Unsafe patterns such as absolute paths, null bytes, leading slashes, empty segments, `.` or `..`, and Windows drive-letter prefixes are rejected.
- Extracted paths are checked to ensure they remain under the intended destination directory.

```mermaid
flowchart TD
    Input["Input archive path"] --> Normalize["Normalize separators and strip leading slash"]
    Normalize --> CheckUnsafe{"Contains null byte,<br/>absolute path,<br/>empty segment,<br/>dot segment,<br/>drive letter?"}
    CheckUnsafe -->|Yes| Reject["Reject as unsafe path"]
    CheckUnsafe -->|Yes| Reject
    CheckUnsafe -->|No| Safe["Use normalized relative path"]
    Safe --> Extract["Extract or pack archive"]
    Extract --> VerifyDest{"Output path under destination?"}
    VerifyDest -->|No| Block["Block as path traversal violation"]
    VerifyDest -->|Yes| Proceed["Proceed with operation"]
```

**Diagram sources**
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)
- [engine.py:200-500](file://backend/tools/archives/engine.py#L200-L500)

**Section sources**
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)
- [engine.py:200-500](file://backend/tools/archives/engine.py#L200-L500)
- [engine.py:1000-1353](file://backend/tools/archives/engine.py#L1000-L1353)

## Performance and Large-Archive Behavior

### Limits and Guards
- Maximum files per creation: 5,000.
- Maximum total input size for creation and extraction: 2 GB.
- Empty archives are rejected early.
- Large or damaged archives may trigger partial extraction warnings from 7-Zip.

### Long-Running Operations
Long operations run as background jobs:
- Progress is updated from external process stdout.
- Cancellation is polled every 100 milliseconds.
- Failed processes are terminated and waited on in cleanup paths.
- Some operations return directory results when extracting to a user-selected destination.

### Memory and I/O Considerations
- Archives are temporarily written to disk during processing.
- Splitting and merging write intermediate part files.
- Conversion extracts source archives before repacking them.
- Protection and unlocking extract source archives before repacking with or without encryption.
- The ZIP Python fallback keeps the entire ZIP in memory using a byte buffer.

### Recommendations for Large Archives
- Prefer extraction to a destination directory rather than downloading large multi-file results.
- Use splitting for archives too large for email or upload limits.
- Avoid unnecessary conversion steps; direct creation into the desired format is more efficient.
- Monitor progress and cancel stalled jobs.
- Ensure sufficient disk space in temporary directories.

**Section sources**
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)
- [engine.py:500-881](file://backend/tools/archives/engine.py#L500-L881)
- [engine.py:1000-1353](file://backend/tools/archives/engine.py#L1000-L1353)

## Dependency Model

### External Dependencies
| Dependency | Role | Availability Requirement |
|---|---|---|
| 7-Zip | Primary archive engine for creation, extraction, conversion, splitting, merging, protection, and unlocking | Required for most operations; ZIP fallback exists without it |
| WinRAR CLI (`rar.exe`) | RAR creation, RAR protection, and some RAR conversions | Required only when RAR is used |
| Python `zipfile` | Fallback ZIP support when 7-Zip is unavailable | Built-in Python standard library |
| `pycdlib` | ISO image creation | Required for ISO creation |
| FastAPI and job infrastructure | API routing and background job execution | Part of backend application runtime |

### Relationship Between Frontend and Backend
```mermaid
graph LR
    FE_UI["Frontend Archive UI"] --> FE_API["Fetch /api/archives/*"]
    FE_API --> BE_JSON["JSON response: job_id or result"]
    BE_JSON --> BG["Background job progress"]
    BG --> FE_STATUS["Progress bar and status UI"]
    FE_STATUS --> FE_DOWNLOAD["Download or open result"]
```

**Diagram sources**
- [router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [router.py:200-520](file://backend/tools/archives/router.py#L200-L520)

**Section sources**
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)
- [router.py:1-120](file://backend/tools/archives/router.py#L1-L120)

## Practical Usage Scenarios

### Scenario 1: Create a Password-Protected ZIP Archive
**Goal**: Create a ZIP archive protected with AES-256.

Steps:
1. Open the archive creation tool and select the target format ZIP.
2. Add files to the queue.
3. Submit the creation job.
4. If the resulting archive must be password-protected, use the **Password Protect** tool with ZIP as the output format and supply a password.
5. Wait for the background job to complete and download the protected ZIP.

Backend details:
- Creation goes through 7-Zip or Python ZIP fallback.
- Protection uses 7-Zip with `-mem=AES256`.

**Section sources**
- [archive_create.js:1-200](file://frontend/tools/archives/archive_create.js#L1-L200)
- [archive_protect.js:1-200](file://frontend/tools/archives/archive_protect.js#L1-L200)
- [engine.py:881-1000](file://backend/tools/archives/engine.py#L881-L1000)
- [engine.py:1000-1353](file://backend/tools/archives/engine.py#L1000-L1353)

### Scenario 2: Split a Large Archive into Manageable Chunks
**Goal**: Split a large archive into parts suitable for transfer.

Steps:
1. Open the **Archive Splitter**.
2. Drop the archive file.
3. Choose a part size appropriate for your transfer method.
4. Optionally set an output name stem.
5. Submit the job and download the returned ZIP containing all parts.

Recommended sizes:
- Email attachments: 1–25 MB.
- Cloud storage with small-file limits: 100–500 MB.
- USB drives or FAT32: up to 4 GB.

**Section sources**
- [archive_splitter.js:1-200](file://frontend/tools/archives/archive_splitter.js#L1-L200)
- [engine.py:500-881](file://backend/tools/archives/engine.py#L500-L881)

### Scenario 3: Merge Multiple Archives into a Single Collection
**Goal**: Combine multiple related archives into one archive.

Steps:
1. Open the **Archive Merger**.
2. Add all archive files to the queue.
3. Reorder files if needed.
4. Choose an output format.
5. Submit the job and download the merged archive.

Note:
- The merger sorts parts by filename before processing.
- It extracts the first part and repacks all extracted content into the selected format.

**Section sources**
- [archive_merger.js:1-200](file://frontend/tools/archives/archive_merger.js#L1-L200)
- [engine.py:500-881](file://backend/tools/archives/engine.py#L500-L881)

### Scenario 4: Extract Specific Files from a Nested Archive Structure
**Goal**: Locate and understand nested files before deciding on extraction strategy.

Recommended workflow:
1. Use the **Archive Inspector** to view the archive tree, entry sizes, methods, and encryption status.
2. If the archive contains a nested `.tar`, note that extraction will unwrap it automatically when applicable.
3. Decide whether to extract the entire archive or use another tool to isolate the needed files.
4. If extracting to disk, choose a destination directory so the backend returns a directory result instead of a large ZIP.

**Section sources**
- [engine.py:200-500](file://backend/tools/archives/engine.py#L200-L500)
- [router.py:1-120](file://backend/tools/archives/router.py#L1-L120)

## Troubleshooting Guide

### Common Errors and Causes
| Symptom | Likely Cause | Resolution |
|---|---|---|
| “7-Zip is unavailable” | Media Module or 7-Zip not installed | Install the Media Module or 7-Zip integration |
| “rar.exe is unavailable” | WinRAR CLI not found | Install WinRAR CLI where expected |
| “Selected archive file is empty” | Upload contained no data | Re-upload the archive |
| “Archive exceeds 2 GB limit” | Input too large for current operation | Split the archive first or use destination extraction |
| “Cannot open file as archive” | Corrupted or unsupported file | Verify file integrity and format |
| “Incorrect password” | Wrong password or wrong encryption mode | Confirm the correct password |
| “Security violation: unsafe traversal paths” | Malicious archive path | Do not trust untrusted archives; rely on built-in validation |
| “Failed to package extracted files into ZIP” | Extraction produced no usable content | Inspect the archive or try extraction to a directory |
| “7-Zip did not produce any split parts” | Split failed or unexpected output | Retry with a different part size or verify source archive integrity |
| “No files found after merging parts” | Incomplete or corrupted parts | Re-download all parts and verify filenames |

### Cancellation and Progress
- Jobs can be cancelled while running.
- Cancellation terminates the external process and raises a cancellation exception.
- Progress percentages are derived from external process output and are clamped to safe ranges.
- Background jobs update the global job bar when navigating away from a tool page.

**Section sources**
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)
- [engine.py:200-500](file://backend/tools/archives/engine.py#L200-L500)
- [engine.py:500-881](file://backend/tools/archives/engine.py#L500-L881)
- [engine.py:1000-1353](file://backend/tools/archives/engine.py#L1000-L1353)
- [router.py:1-120](file://backend/tools/archives/router.py#L1-L120)

## Conclusion
The archive management tools provide a robust, extensible system for working with ZIP, TAR, 7Z, RAR, WIM, ISO, and several other archive formats. The design separates concerns clearly:

- Frontend modules handle user interaction, file queues, and progress visualization.
- The backend router manages API contracts and background job lifecycle.
- The engine coordinates external tools and Python fallbacks while enforcing safety checks.
- Security features include AES-256 encryption, header encryption for RAR and optionally 7Z, path validation, and cancellation support.

For reliable operation with large archives, prefer destination extraction, splitting before transfer, and avoiding unnecessary format conversions. When extending the system, keep the separation between frontend tool state, backend job semantics, and external engine capabilities explicit.