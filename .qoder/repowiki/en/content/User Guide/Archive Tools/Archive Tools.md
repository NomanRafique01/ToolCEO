# Archive Tools

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/archives/engine.py)
- [router.py](file://backend/tools/archives/router.py)
- [archives.js](file://frontend/scripts/archives.js)
- [archive_create.js](file://frontend/tools/archives/archive_create.js)
- [archive_extract.js](file://frontend/tools/archives/archive_extract.js)
- [archive_inspector.js](file://frontend/tools/archives/archive_inspector.js)
- [archive_splitter.js](file://frontend/tools/archives/archive_splitter.js)
- [archive_merger.js](file://frontend/tools/archives/archive_merger.js)
- [archive_duplicate.js](file://frontend/tools/archives/archive_duplicate.js)
- [archive_protect.js](file://frontend/tools/archives/archive_protect.js)
- [archive_convert.js](file://frontend/tools/archives/archive_convert.js)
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
9. [Security Considerations](#security-considerations)
10. [Practical Workflows](#practical-workflows)
11. [Conclusion](#conclusion)

## Introduction
This document explains ToolCEO’s archive management features from the perspective of both the user and the underlying implementation. The system provides:

- Archive creation for ZIP, TAR, 7Z, RAR, compressed TAR variants, WIM, and ISO.
- Extraction with password handling, destination-folder selection, and preview.
- Splitting large archives into equal-sized volumes.
- Merging multiple archives into one.
- Duplicating or removing redundant files inside an archive.
- Password protection and unlocking for ZIP, 7Z, and RAR.
- Format conversion between common archive families.
- A read-only archive inspector for examining contents before extraction.

The documentation identifies how the frontend tools communicate with a local FastAPI backend, which delegates actual compression and decompression to installed external engines such as 7-Zip and WinRAR.

## Project Structure
Archive-related functionality is split across three layers:

| Layer | Responsibility | Key Files |
|---|---|---|
| Frontend tool modules | User interface, file picking, progress display, job coordination | `archive_create.js`, `archive_extract.js`, `archive_inspector.js`, `archive_splitter.js`, `archive_merger.js`, `archive_duplicate.js`, `archive_protect.js`, `archive_convert.js` |
| Frontend category router | Archives menu card selection, ZIP routing helper, tool family colors | `archives.js` |
| Backend API and engine | HTTP routes, background jobs, 7-Zip/RAR calls, inspection, splitting, merging, duplication, protection | `router.py`, `engine.py` |

```mermaid
graph TB
    UI_Create["Create Tool<br/>archive_create.js"]
    UI_Extract["Extract Tool<br/>archive_extract.js"]
    UI_Inspector["Inspector Tool<br/>archive_inspector.js"]
    UI_Split["Split Tool<br/>archive_splitter.js"]
    UI_Merge["Merger Tool<br/>archive_merger.js"]
    UI_Duplicate["Duplicate Finder<br/>archive_duplicate.js"]
    UI_Protect["Protect / Unlock<br/>archive_protect.js"]
    UI_Convert["Convert Tool<br/>archive_convert.js"]

    Router["FastAPI Router<br/>router.py"]
    Engine["Archive Engine<br/>engine.py"]
    External7z["7-Zip Binary"]
    ExternalRar["WinRAR rar.exe"]

    UI_Create --> Router
    UI_Extract --> Router
    UI_Inspector --> Router
    UI_Split --> Router
    UI_Merge --> Router
    UI_Duplicate --> Router
    UI_Protect --> Router
    UI_Convert --> Router

    Router --> Engine
    Engine --> External7z
    Engine --> ExternalRar
```

**Diagram sources**
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)
- [archive_create.js:1-200](file://frontend/tools/archives/archive_create.js#L1-L200)
- [archive_extract.js:1-200](file://frontend/tools/archives/archive_extract.js#L1-L200)
- [archive_inspector.js:1-200](file://frontend/tools/archives/archive_inspector.js#L1-L200)
- [archive_splitter.js:1-200](file://frontend/tools/archives/archive_splitter.js#L1-L200)
- [archive_merger.js:1-200](file://frontend/tools/archives/archive_merger.js#L1-L200)
- [archive_duplicate.js:1-200](file://frontend/tools/archives/archive_duplicate.js#L1-L200)
- [archive_protect.js:1-200](file://frontend/tools/archives/archive_protect.js#L1-L200)
- [archive_convert.js:1-200](file://frontend/tools/archives/archive_convert.js#L1-L200)

**Section sources**
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)
- [archives.js:1-176](file://frontend/scripts/archives.js#L1-L176)

## Core Components

### Archive Creation
The Create tool supports ten entry points:

| Tool ID | Purpose | Output Format |
|---|---|---|
| `archive-files-zip` | Create ZIP from selected files | ZIP |
| `archive-files-tar` | Create TAR from selected files | TAR |
| `archive-files-tar-gz` | Create compressed TAR archive | TAR.GZ |
| `archive-files-tar-bz2` | Create compressed TAR archive | TAR.BZ2 |
| `archive-files-7z` | Create 7Z archive | 7Z |
| `archive-folder-zip` | Create ZIP from folder | ZIP |
| `archive-folder-7z` | Create 7Z from folder | 7Z |
| `archive-files-rar` | Create RAR archive | RAR |
| `archive-files-tar-xz` | Create compressed TAR archive | TAR.XZ |
| `archive-files-wim` | Create Windows image archive | WIM |

The backend defines supported formats including ZIP, TAR, 7Z, compressed TAR variants, WIM, ISO, and RAR. ZIP, TAR, 7Z, compressed TAR, and WIM are handled through 7-Zip. RAR uses `rar.exe`. ISO creation is handled separately because 7-Zip cannot create ISOs.

Key characteristics:

- Input can be files or folders; folders preserve relative paths.
- PDF thumbnails and image previews are generated locally when possible.
- Jobs run asynchronously through a background executor.
- Progress is polled and mapped to a job progress bar.
- Cancellation raises an archive-specific cancellation error that the router converts into a cancelled job state.

Compression level and password behavior differ by format:

- ZIP and 7Z support encryption through the Protect tool; creation itself does not expose a generic compression-level slider.
- RAR creation is delegated to `rar.exe`; password protection and advanced options are handled by the Protect/Unlock tool.
- Compression ratio depends on the chosen format and content type.

**Section sources**
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)
- [archive_create.js:1-200](file://frontend/tools/archives/archive_create.js#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

### Archive Extraction
The Extract tool exposes thirteen format-specific entry points:

| Tool ID | Supported Source Format |
|---|---|
| `archive-extract-zip` | ZIP |
| `archive-extract-rar` | RAR |
| `archive-extract-7z` | 7Z |
| `archive-extract-tar` | TAR |
| `archive-extract-tar-gz` | TAR.GZ |
| `archive-extract-tar-bz2` | TAR.BZ2 |
| `archive-extract-tar-xz` | TAR.XZ |
| `archive-extract-gz` | GZ |
| `archive-extract-bz2` | BZ2 |
| `archive-extract-xz` | XZ |
| `archive-extract-cab` | CAB |
| `archive-extract-iso` | ISO |
| `archive-extract-dmg` | DMG |

Extraction workflow:

1. Pick or drop an archive.
2. Inspect metadata and show a thumbnail preview.
3. Optionally enter a password if the archive is encrypted.
4. Select a destination directory using the native OS picker where available.
5. Start a background extraction job.
6. Show completion status and open the destination folder when applicable.

Password-protected archives:

- The backend inspects the archive first to determine whether it is encrypted.
- If a wrong password is provided, the backend returns a clear error indicating incorrect or missing credentials.
- Some archives may partially extract even when the engine reports warnings; callers must check output existence before treating partial results as failures.

Selective file extraction:

- The current implementation exposes whole-archive extraction endpoints.
- The inspector shows per-entry names, sizes, methods, and encryption indicators.
- Selective extraction would require additional backend APIs that accept filtered path lists; the existing extractor route accepts optional output name and destination but does not implement selective filtering.

Destination handling:

- The Electron or browser-native directory picker is preferred.
- If no native picker is available, the tool falls back gracefully.
- When a destination directory is used, the job stores it as metadata so the done state can reopen the correct folder.

**Section sources**
- [archive_extract.js:1-200](file://frontend/tools/archives/archive_extract.js#L1-L200)
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

### Archive Inspector
The Archive Inspector is a read-only tool for examining archive contents without modifying or extracting them. It displays:

- Archive format label.
- File count and folder count.
- Uncompressed and compressed sizes.
- Overall compression ratio.
- Per-entry path, size, packed size, compression method, and encryption indicator.
- A maximum row limit for rendering entries, with a “more entries” notice.

It is especially useful before extraction to verify structure, detect encrypted entries, estimate space requirements, and confirm whether a password is required.

**Section sources**
- [archive_inspector.js:1-200](file://frontend/tools/archives/archive_inspector.js#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

### Archive Splitter
The Splitter divides any archive into equal-size volume parts.

User inputs:

- Part size from predefined options such as 1 MB up to 4 GB.
- Optional output stem name.
- The original archive file.

Behavior:

- Part-size options smaller than the archive are shown.
- Default part size is calculated from half the archive size when possible.
- The operation runs as a background job with progress feedback.
- Output files are returned through the shared download mechanism.

Use cases:

- Preparing archives for transfer systems with file-size limits.
- Creating CD/DVD-sized volumes.
- Splitting large backups into manageable chunks.

**Section sources**
- [archive_splitter.js:1-200](file://frontend/tools/archives/archive_splitter.js#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

### Archive Merger
The Merger combines multiple archive files into one merged archive.

Features:

- Multi-file queue with drag-to-reorder cards.
- Toolbar showing item count and total size.
- Add More and Clear All actions.
- Output name and target format selection.
- Background job execution with SSE progress synchronization.

Supported source formats include ZIP, RAR, 7Z, TAR, TAR.GZ, TAR.BZ2, TAR.XZ, GZ, BZ2, XZ, and related container formats. The merged result adopts the selected output format.

Important limitation:

- Merging archives preserves their internal structure rather than flattening all files.
- If multiple archives contain files with identical paths, later entries may overwrite earlier ones depending on backend processing order.
- Users should inspect contents with the Archive Inspector before merging sensitive data.

**Section sources**
- [archive_merger.js:1-200](file://frontend/tools/archives/archive_merger.js#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

### Duplicate Finder and Rebind
The Duplicate Finder analyzes archive contents by computing SHA-256 hashes and grouping identical files.

Workflow:

1. Upload an archive.
2. Backend scans entries and groups duplicates.
3. Frontend displays duplicate groups with delete toggles.
4. By default, the first file in each group is kept and subsequent duplicates are marked for deletion.
5. A rebind operation produces a new archive without the selected duplicates.

Outputs include:

- Number of duplicate groups.
- Duplicate file count.
- Grouped entries with selectable deletions.
- A cleaned output archive after rebinding.

This tool is valuable for reducing archive size and eliminating redundant copies stored under different paths.

**Section sources**
- [archive_duplicate.js:1-200](file://frontend/tools/archives/archive_duplicate.js#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

### Password Protection and Unlocking
The Protect/Unlock tool supports:

- Adding passwords to ZIP archives using AES-256.
- Adding passwords to 7Z archives using AES-256, with optional header encryption.
- Adding passwords to RAR archives using AES-256 via WinRAR CLI.
- Removing passwords from already protected archives.

Frontend behavior:

- Detects whether the uploaded archive is already encrypted.
- Provides password strength feedback.
- Supports protect and unlock modes.
- Sends requests to backend routes for protecting or unlocking archives.

Backend behavior:

- Uses 7-Zip for ZIP and 7Z operations.
- Uses `rar.exe` for RAR operations.
- Returns errors for unsupported formats or invalid passwords.

Security notes:

- Header encryption hides archive metadata and filenames.
- Weak passwords remain cryptographically weak even with strong algorithms.
- Passwords are sent over the local backend connection; users should avoid exposing this application to untrusted networks.

**Section sources**
- [archive_protect.js:1-200](file://frontend/tools/archives/archive_protect.js#L1-L200)
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

### Archive Conversion
The Convert tool provides sixteen cross-format conversions among ZIP, TAR, 7Z, TAR.GZ, and RAR.

Conversion matrix:

| Source Formats | Target Formats |
|---|---|
| ZIP | 7Z, TAR, TAR.GZ, RAR |
| TAR | ZIP, 7Z, GZ, RAR |
| 7Z | ZIP, TAR, TAR.GZ, RAR |
| TAR.GZ | ZIP, 7Z, TAR, RAR |
| RAR | ZIP, 7Z, TAR, TAR.GZ |

Each conversion maps to a backend route such as `zip-to-7z`, `tar-to-zip`, `rar-to-7z`, and similar combinations. The frontend validates the source extension according to the selected tool ID and submits the file through the shared conversion job pipeline.

**Section sources**
- [archive_convert.js:1-200](file://frontend/tools/archives/archive_convert.js#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

## Architecture Overview
The archive feature follows a layered request flow:

```mermaid
sequenceDiagram
    participant UI as "Archive Tool UI"
    participant FE as "Frontend Module"
    participant API as "FastAPI Router"
    participant JOB as "Job Executor"
    participant ENG as "Archive Engine"
    participant EXT as "7-Zip / WinRAR"

    UI->>FE: "Pick archive file"
    FE->>API: "POST /api/archives/create or other endpoint"
    API->>JOB: "Submit background job"
    JOB->>ENG: "create_archive / extract_archive / convert / split / merge / protect"
    ENG->>EXT: "Invoke binary with arguments"
    EXT-->>ENG: "Progress and output"
    ENG-->>JOB: "Result, filename, media type"
    JOB-->>API: "Set job done or error"
    API-->>FE: "Job status, progress, download link"
```

**Diagram sources**
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)

## Detailed Component Analysis

### Archive Creation Flow
Creation starts in the frontend module, maps the active tool ID to a backend format, uploads files, and registers a background job. The router reads upload contents, builds input items, and calls the engine’s creation function. The engine invokes 7-Zip or `rar.exe`, parses progress, and returns the produced archive.

```mermaid
flowchart TD
    Start(["Create Request"]) --> MapFormat["Map Tool ID to Archive Format"]
    MapFormat --> ReadFiles["Read Uploaded Files"]
    ReadFiles --> SubmitJob["Submit Background Job"]
    SubmitJob --> CallEngine["Call Engine Create Function"]
    CallEngine --> InvokeBinary["Invoke 7-Zip or WinRAR"]
    InvokeBinary --> ParseProgress["Parse Progress and Exit Code"]
    ParseProgress --> Success{"Success?"}
    Success -->|Yes| ReturnResult["Return Archive Result"]
    Success -->|No| HandleError["Raise ValueError or Cancelled Error"]
    HandleError --> End(["End"])
    ReturnResult --> End
```

**Diagram sources**
- [archive_create.js:1-200](file://frontend/tools/archives/archive_create.js#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)

**Section sources**
- [archive_create.js:1-200](file://frontend/tools/archives/archive_create.js#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)

### Archive Inspection and Preview
Inspection is a read-only operation. The frontend sends the archive bytes to `/inspect`, and the backend returns metadata plus an entry list. The UI renders a summary panel and a table of entries with compression details and encryption indicators.

```mermaid
sequenceDiagram
    participant UI as "Archive Inspector"
    participant API as "/api/archives/inspect"
    participant ENG as "inspect_archive"

    UI->>API: "Upload archive"
    API->>ENG: "Inspect archive contents"
    ENG-->>API: "Format, counts, sizes, entries"
    API-->>UI: "JSON metadata and file tree"
    UI->>UI: "Render stats and rows"
```

**Diagram sources**
- [archive_inspector.js:1-200](file://frontend/tools/archives/archive_inspector.js#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)

**Section sources**
- [archive_inspector.js:1-200](file://frontend/tools/archives/archive_inspector.js#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

### Duplicate Finding and Rebinding
The duplicate finder computes SHA-256 hashes, groups identical files, and allows selective deletion. Rebinding removes the selected entries and writes a new archive.

```mermaid
flowchart TD
    Start(["Upload Archive"]) --> Scan["Scan Entries and Compute Hashes"]
    Scan --> Groups["Group Identical Files"]
    Groups --> Display["Show Duplicate Groups"]
    Display --> Selection{"Select Duplicates to Remove"}
    Selection -->|None| KeepOriginal["Keep Original Archive"]
    Selection -->|Some| Rebind["Rebind Archive Without Selected Files"]
    Rebind --> Download["Return Cleaned Archive"]
    KeepOriginal --> End(["End"])
    Download --> End
```

**Diagram sources**
- [archive_duplicate.js:1-200](file://frontend/tools/archives/archive_duplicate.js#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

**Section sources**
- [archive_duplicate.js:1-200](file://frontend/tools/archives/archive_duplicate.js#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

### Password Protection Flow
Protection differs by format:

- ZIP and 7Z use 7-Zip-based encryption.
- RAR uses `rar.exe`.
- Header encryption is available for 7Z.
- Unlock mode removes an existing password.

```mermaid
sequenceDiagram
    participant UI as "Protect/Unlock UI"
    participant API as "Protect/Unlock Route"
    participant ENG as "protect_archive / unlock_archive"
    participant EXT as "7-Zip or WinRAR"

    UI->>API: "Submit password action"
    API->>ENG: "Run protect or unlock operation"
    ENG->>EXT: "Invoke binary with encryption arguments"
    EXT-->>ENG: "Process output"
    ENG-->>API: "Protected or unlocked archive"
    API-->>UI: "Download result"
```

**Diagram sources**
- [archive_protect.js:1-200](file://frontend/tools/archives/archive_protect.js#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)

**Section sources**
- [archive_protect.js:1-200](file://frontend/tools/archives/archive_protect.js#L1-L200)
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)

### Splitting and Merging
Splitting creates equal-volume archive parts based on a selected size. Merging combines multiple archives into one target format. Both use background jobs and SSE progress.

```mermaid
flowchart TD
    MergeStart(["Select Multiple Archives"]) --> Queue["Build Queue and Calculate Total Size"]
    Queue --> ChooseFormat["Choose Output Format"]
    ChooseFormat --> SubmitMerge["Submit Merge Job"]
    SubmitMerge --> ProcessMerge["Process Archives in Order"]
    ProcessMerge --> OutputMerged["Write Merged Archive"]
    OutputMerged --> MergeDone(["Done"])

    SplitStart(["Select Single Archive"]) --> ChooseSize["Choose Part Size"]
    ChooseSize --> SubmitSplit["Submit Split Job"]
    SubmitSplit --> WriteParts["Write Volume Parts"]
    WriteParts --> SplitDone(["Done"])
```

**Diagram sources**
- [archive_merger.js:1-200](file://frontend/tools/archives/archive_merger.js#L1-L200)
- [archive_splitter.js:1-200](file://frontend/tools/archives/archive_splitter.js#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

**Section sources**
- [archive_merger.js:1-200](file://frontend/tools/archives/archive_merger.js#L1-L200)
- [archive_splitter.js:1-200](file://frontend/tools/archives/archive_splitter.js#L1-L200)

## Dependency Analysis
The archive subsystem has clear layering:

- Frontend modules depend on shared progress helpers, archive icon helpers, and global tool state.
- The category router wires tool cards and provides programmatic ZIP routing.
- The backend router imports engine functions and exposes FastAPI endpoints.
- The engine depends on platform utilities for finding 7-Zip and WinRAR, and on subprocess execution with cancellation support.

```mermaid
graph LR
    ArchiveRouter["archives.js"]
    CreateTool["archive_create.js"]
    ExtractTool["archive_extract.js"]
    InspectorTool["archive_inspector.js"]
    SplitTool["archive_splitter.js"]
    MergeTool["archive_merger.js"]
    DuplicateTool["archive_duplicate.js"]
    ProtectTool["archive_protect.js"]
    ConvertTool["archive_convert.js"]

    APIRouter["router.py"]
    Engine["engine.py"]
    PlatformTools["platform_tools"]
    JobStore["jobs / job_executor"]

    ArchiveRouter --> CreateTool
    ArchiveRouter --> ExtractTool
    ArchiveRouter --> InspectorTool
    ArchiveRouter --> SplitTool
    ArchiveRouter --> MergeTool
    ArchiveRouter --> DuplicateTool
    ArchiveRouter --> ProtectTool
    ArchiveRouter --> ConvertTool

    CreateTool --> APIRouter
    ExtractTool --> APIRouter
    InspectorTool --> APIRouter
    SplitTool --> APIRouter
    MergeTool --> APIRouter
    DuplicateTool --> APIRouter
    ProtectTool --> APIRouter
    ConvertTool --> APIRouter

    APIRouter --> Engine
    APIRouter --> JobStore
    Engine --> PlatformTools
```

**Diagram sources**
- [archives.js:1-176](file://frontend/scripts/archives.js#L1-L176)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)

**Section sources**
- [archives.js:1-176](file://frontend/scripts/archives.js#L1-L176)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)

## Performance Considerations
- Large archives increase memory usage during upload, inspection, scanning, and conversion.
- SHA-256 duplicate scanning reads and hashes archive contents, which can be expensive for very large archives.
- Subprocess communication drains stdout in a background thread to avoid blocking the main thread.
- Progress updates are extracted from engine output rather than requiring full-binary progress APIs.
- Cancellation checks occur periodically to keep the UI responsive.
- Splitting and merging process entire archives sequentially; concurrent operations should be limited by the job executor.
- Destination-folder extraction avoids creating intermediate zip files when a native directory picker is available.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Errors and Causes
| Symptom | Likely Cause | Recommended Action |
|---|---|---|
| “Incorrect password or password required” | Wrong or missing password | Verify password and retry; use the Protect/Unlock tool if unlocking is intended. |
| “Cannot open file as an archive” | Damaged, unsupported, or misnamed file | Confirm format and integrity; try opening with a trusted external archiver. |
| Partial extraction warning | Engine exited with warning code but wrote some files | Check whether expected output files exist before treating the job as failed. |
| Job cancels immediately | Manual cancellation or backend cancel request | Check job state and restart if needed. |
| No destination folder opened | Native directory picker unavailable or job metadata missing | Use the Electron/desktop environment or manually navigate to the extraction location. |
| Conversion fails | Unsupported source/target pair or corrupted archive | Confirm tool ID mapping and validate archive integrity. |

### Diagnostic Steps
1. Use the Archive Inspector to verify format, encryption status, and entry structure.
2. Test extraction with a known-good archive to isolate backend vs. content issues.
3. Check whether 7-Zip or WinRAR binaries are installed and discoverable by the platform tools.
4. For RAR operations, ensure `rar.exe` is available on Windows or configured as expected.
5. For password issues, confirm header encryption settings and exact password casing.

**Section sources**
- [engine.py:1-200](file://backend/tools/archives/engine.py#L1-L200)
- [router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

## Security Considerations
- Prefer header encryption for 7Z when metadata confidentiality matters.
- Avoid weak passwords; the frontend includes basic strength feedback, but cryptographic strength depends on entropy.
- Do not transmit archive passwords over untrusted networks; ToolCEO communicates with a local backend.
- Validate archive sources before inspection or extraction to avoid malicious payloads.
- Be cautious when merging archives: later files can overwrite earlier files with the same path.
- After rebinding duplicates, review the cleaned archive to ensure no important file was removed.
- Treat extracted files as untrusted input until verified.

[No sources needed since this section summarizes security guidance]

## Practical Workflows

### Workflow 1: Create a Secure ZIP Backup
1. Open the ZIP Create tool.
2. Drop files or select a folder.
3. Review thumbnails and file order.
4. Start creation.
5. Run the Protect tool on the resulting ZIP to add a strong password.
6. Store the password securely.

### Workflow 2: Extract a Password-Protected Archive
1. Open the appropriate Extract tool for the archive format.
2. Drop the archive.
3. Enter the password when prompted.
4. Choose a destination folder.
5. Start extraction.
6. Open the destination folder when complete.

### Workflow 3: Inspect Before Extracting
1. Open the Archive Inspector.
2. Drop the archive.
3. Check file count, folder count, sizes, and encryption indicators.
4. Decide whether to extract, split, convert, or remove duplicates.

### Workflow 4: Split a Large Archive
1. Open the Splitter.
2. Drop the archive.
3. Choose a part size suitable for the target storage medium.
4. Provide an output name.
5. Split and download the volume parts.

### Workflow 5: Merge Several Archives
1. Open the Merger.
2. Add all archives to the queue.
3. Reorder them if necessary.
4. Choose the target format.
5. Merge and download the combined archive.

### Workflow 6: Remove Duplicate Files
1. Open the Duplicate Finder.
2. Drop the archive.
3. Review duplicate groups.
4. Mark unwanted duplicates for deletion.
5. Rebind and download the cleaned archive.

### Workflow 7: Convert Between Formats
1. Select the correct Convert tool for the desired source-to-target pair.
2. Drop the source archive.
3. Submit the conversion.
4. Download the converted archive.

**Section sources**
- [archive_create.js:1-200](file://frontend/tools/archives/archive_create.js#L1-L200)
- [archive_extract.js:1-200](file://frontend/tools/archives/archive_extract.js#L1-L200)
- [archive_inspector.js:1-200](file://frontend/tools/archives/archive_inspector.js#L1-L200)
- [archive_splitter.js:1-200](file://frontend/tools/archives/archive_splitter.js#L1-L200)
- [archive_merger.js:1-200](file://frontend/tools/archives/archive_merger.js#L1-L200)
- [archive_duplicate.js:1-200](file://frontend/tools/archives/archive_duplicate.js#L1-L200)
- [archive_protect.js:1-200](file://frontend/tools/archives/archive_protect.js#L1-L200)
- [archive_convert.js:1-200](file://frontend/tools/archives/archive_convert.js#L1-L200)

## Conclusion
ToolCEO’s archive tools provide a cohesive set of workflows around creation, inspection, extraction, splitting, merging, deduplication, protection, and conversion. The frontend modules present consistent UX patterns—file dropping, thumbnails, settings panels, progress rings, and background job bars—while the backend coordinates asynchronous jobs and delegates heavy work to 7-Zip and WinRAR. Users should prefer the inspector before risky operations, use strong passwords with header encryption where available, and carefully review merges and duplicate removals.

[No sources needed since this section summarizes without analyzing specific files]