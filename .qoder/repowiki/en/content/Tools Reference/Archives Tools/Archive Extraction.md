# Archive Extraction

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [backend/tools/archives/engine.py](file://backend/tools/archives/engine.py)
- [backend/tools/archives/router.py](file://backend/tools/archives/router.py)
- [frontend/tools/archives/archive_extract.js](file://frontend/tools/archives/archive_extract.js)
- [frontend/tools/archives/archive_inspector.js](file://frontend/tools/archives/archive_inspector.js)
- [frontend/scripts/archives.js](file://frontend/scripts/archives.js)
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
10. [Appendices](#appendices)

## Introduction
This document explains the archive extraction feature for ZIP, TAR, 7Z, RAR, and related formats. It covers:
- How archives are inspected before extraction.
- The backend workflow that invokes 7-Zip or platform-specific tools.
- Handling of password-protected archives.
- Destination directory management and direct OS-folder extraction.
- Partial extraction behavior and exit-code interpretation.
- The frontend experience for browsing archive contents and configuring extraction options.
- Error handling for corrupted archives, wrong passwords, unsupported formats, and unsafe paths.
- The relationship between archive inspection and extraction.

The application is an offline desktop tool that runs a local FastAPI backend on `127.0.0.1` and processes files locally without uploading them to remote servers.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)

## Project Structure
The archive extraction feature spans three layers:

| Layer | Responsibility | Key Files |
|---|---|---|
| Frontend UI | File selection, preview, destination folder picker, progress, completion card | `archive_extract.js`, `archive_inspector.js`, `archives.js` |
| Backend API | Upload handling, job scheduling, SSE progress, error mapping | `router.py` |
| Processing Engine | 7-Zip integration, fallback ZIP handling, safety checks, nested tar unpacking | `engine.py` |

```mermaid
graph TB
    User["User"] --> FE_UI["Frontend Extract UI<br/>archive_extract.js"]
    FE_UI --> FE_Inspector["Archive Inspector UI<br/>archive_inspector.js"]
    FE_UI --> API["FastAPI Router<br/>/api/archives/*"]
    FE_Inspector --> API
    API --> JobExecutor["Background Job Executor"]
    JobExecutor --> Engine["Archive Engine<br/>engine.py"]
    Engine --> SevenZip["7-Zip Binary"]
    Engine --> PlatformTools["Platform Tools"]
    Engine --> DestFS["Destination Directory"]
```

**Diagram sources**
- [frontend/tools/archives/archive_extract.js:1-120](file://frontend/tools/archives/archive_extract.js#L1-L120)
- [frontend/tools/archives/archive_inspector.js:1-60](file://frontend/tools/archives/archive_inspector.js#L1-L60)
- [backend/tools/archives/router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [backend/tools/archives/engine.py:1-80](file://backend/tools/archives/engine.py#L1-L80)

**Section sources**
- [frontend/tools/archives/archive_extract.js:1-120](file://frontend/tools/archives/archive_extract.js#L1-L120)
- [frontend/tools/archives/archive_inspector.js:1-60](file://frontend/tools/archives/archive_inspector.js#L1-L60)
- [backend/tools/archives/router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [backend/tools/archives/engine.py:1-80](file://backend/tools/archives/engine.py#L1-L80)

## Core Components

### Supported Formats
The engine declares supported archive formats for creation and routing. Extraction also supports several additional single-file compression formats through the frontend extract tool list.

| Format Family | Creation Support | Extraction Support | Notes |
|---|---:|---:|---|
| ZIP | Yes | Yes | Primary format; Python `zipfile` fallback exists when 7-Zip is unavailable. |
| TAR | Yes | Yes | Nested `.tar.gz`, `.tar.bz2`, `.tar.xz` are auto-unpacked after initial extraction. |
| 7Z | Yes | Yes | Primary 7-Zip target format. |
| RAR | Creation uses separate `rar.exe`; extraction route exists. | Yes | Separate RAR runner with its own process wrapper. |
| GZ, BZ2, XZ | Not listed as creation types | Yes | Single-compression formats exposed via frontend extract tools. |
| CAB | No | Yes | Extraction-only entry point. |
| ISO | Creation handled separately | Yes | Treated specially by 7-Zip parser. |
| DMG | Creation handled separately | Yes | Treated specially by 7-Zip parser. |
| WIM | Yes | Yes | Windows Imaging Format. |

**Section sources**
- [backend/tools/archives/engine.py:12-40](file://backend/tools/archives/engine.py#L12-L40)
- [frontend/tools/archives/archive_extract.js:28-52](file://frontend/tools/archives/archive_extract.js#L28-L52)

### Backend Exit Codes and Error Semantics
The `_run_7zip` helper interprets 7-Zip output and exit codes:

| Exit Code | Meaning | System Behavior |
|---:|---|---|
| 0 | Success | Normal return value. |
| 1 | Warning or partial success | Progress continues; caller decides whether useful output exists. |
| 2 or higher | Fatal error | If no output was extracted, raised as an error; if output exists, treated as partial extraction. |

Special cases:
- Password-related messages raise a user-facing `ValueError`.
- Messages indicating the file cannot be opened as an archive raise a `ValueError`.
- A dedicated `_PartialExtractionWarning` allows callers to inspect whether any files were written before treating the operation as failed.

**Section sources**
- [backend/tools/archives/engine.py:41-120](file://backend/tools/archives/engine.py#L41-L120)

### Inspecting Archives
The `inspect_archive` function:
- Writes uploaded bytes to a temporary directory.
- Invokes 7-Zip listing with `-l -slt`.
- Detects encryption from output fields such as `Encrypted = +` or password-related messages.
- Parses file/folder counts, uncompressed size, compressed size, method, and up to 200 entries.
- Returns metadata including `is_encrypted`, `needs_password`, and a truncated entry list.

This inspection is used by both the inspector tool and the extraction settings panel.

**Section sources**
- [backend/tools/archives/engine.py:201-320](file://backend/tools/archives/engine.py#L201-L320)

### Extracting Archives
The `extract_archive` function implements the core extraction logic:

1. Validate input size and presence.
2. Locate 7-Zip or fall back to Python's built-in ZIP support.
3. If a destination directory is provided, extract directly into it.
4. Otherwise, extract into a temporary directory.
5. Auto-unpack a single nested `.tar` file when present.
6. Run path traversal security checks.
7. Return either:
   - A single extracted file payload.
   - A packaged ZIP when multiple files or folders are produced.
   - A directory path when extracting directly to a user-selected folder.

```mermaid
flowchart TD
    Start(["Start extraction"]) --> Validate["Validate archive bytes and size"]
    Validate --> FindEngine{"7-Zip available?"}
    FindEngine -->|No and ZIP| ZipFallback["Use Python zipfile fallback"]
    FindEngine -->|Yes| ChoosePath{"Destination directory provided?"}
    ChoosePath -->|Yes| DirectExtract["Run 7-Zip extraction into selected folder"]
    ChoosePath -->|No| TempExtract["Run 7-Zip extraction into temporary directory"]
    ZipFallback --> HandleZipResult["Return single file or repackage ZIP"]
    DirectExtract --> CheckNestedTar["Check for nested .tar"]
    TempExtract --> CheckNestedTar
    CheckNestedTar --> SecurityCheck["Verify paths stay inside extraction root"]
    SecurityCheck --> OutputDecision{"Single file or multiple items?"}
    OutputDecision -->|Single file| ReturnFile["Return file payload"]
    OutputDecision -->|Multiple items| PackageZip["Package into ZIP"]
    PackageZip --> Done(["Done"])
    ReturnFile --> Done
    HandleZipResult --> Done
```

**Diagram sources**
- [backend/tools/archives/engine.py:320-549](file://backend/tools/archives/engine.py#L320-L549)

**Section sources**
- [backend/tools/archives/engine.py:320-549](file://backend/tools/archives/engine.py#L320-L549)

### Password-Protected Archives
Password handling occurs at multiple layers:

| Layer | Behavior |
|---|---|
| Inspection | If 7-Zip reports encryption or requires a password, the response includes `is_encrypted` and `needs_password`. |
| Extraction settings UI | Shows a password input only when inspection indicates encryption. |
| Extraction request | Sends the optional password form field to `/api/archives/extract`. |
| 7-Zip command | Adds `-p{password}` when supplied, otherwise passes `-p-` to indicate no password. |
| Error mapping | Incorrect or missing passwords surface as a clear user error. |

Note: The current implementation does not currently support per-entry password prompts or selective decryption based on individual file encryption flags during extraction.

**Section sources**
- [backend/tools/archives/engine.py:201-260](file://backend/tools/archives/engine.py#L201-L260)
- [frontend/tools/archives/archive_extract.js:260-360](file://frontend/tools/archives/archive_extract.js#L260-L360)

### Selective File Extraction
The current extraction flow extracts all accessible files from an archive. There is no frontend checkbox tree or filter-based selection mechanism implemented in the examined files. Practical filtering can still be achieved by:
- Using the Archive Inspector to understand structure and sizes.
- Extracting into a destination folder.
- Manually deleting unwanted files afterward.
- Creating new archives from desired subsets using the create tools.

If future selective extraction is added, it should extend the extraction request with filtered paths and validate every path against safe-name rules.

**Section sources**
- [frontend/tools/archives/archive_extract.js:260-420](file://frontend/tools/archives/archive_extract.js#L260-L420)
- [frontend/tools/archives/archive_inspector.js:100-220](file://frontend/tools/archives/archive_inspector.js#L100-L220)

### Destination Directory Management
When the user selects a destination folder:
1. The frontend calls the native directory picker through `toolceo.selectDirectory`, `electronAPI.selectDirectory`, or the Web Directory Picker API.
2. The chosen path is stored in module state.
3. The settings panel displays the selected path.
4. Extraction sends `destination_dir` to the backend.
5. The backend creates the directory if needed and writes files directly there.
6. On success, the frontend shows a completion card with the destination path and an “Open Folder” action.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "archive_extract.js"
    participant OS as "Native Directory Picker"
    participant API as "/api/archives/extract"
    participant Engine as "engine.py"
    participant FS as "Destination Folder"

    User->>FE: Click Browse Folder
    FE->>OS: selectDirectory()
    OS-->>FE: Selected path
    User->>FE: Click Extract
    FE->>API: POST file + destination_dir + optional password
    API->>Engine: extract_archive(...)
    Engine->>FS: mkdir(destination_dir)
    Engine->>FS: Write extracted files
    Engine-->>API: Result or error
    API-->>FE: Job ID
    FE->>FE: Subscribe to SSE progress
    FE-->>User: Show completion card with destination
```

**Diagram sources**
- [frontend/tools/archives/archive_extract.js:120-220](file://frontend/tools/archives/archive_extract.js#L120-L220)
- [frontend/tools/archives/archive_extract.js:420-690](file://frontend/tools/archives/archive_extract.js#L420-L690)
- [backend/tools/archives/router.py:40-120](file://backend/tools/archives/router.py#L40-L120)
- [backend/tools/archives/engine.py:320-420](file://backend/tools/archives/engine.py#L320-L420)

**Section sources**
- [frontend/tools/archives/archive_extract.js:120-220](file://frontend/tools/archives/archive_extract.js#L120-L220)
- [frontend/tools/archives/archive_extract.js:420-690](file://frontend/tools/archives/archive_extract.js#L420-L690)
- [backend/tools/archives/router.py:40-120](file://backend/tools/archives/router.py#L40-L120)
- [backend/tools/archives/engine.py:320-420](file://backend/tools/archives/engine.py#L320-L420)

## Architecture Overview

```mermaid
sequenceDiagram
    participant FE as "Frontend Extract Tool"
    participant API as "FastAPI /archives"
    participant Store as "Job Store"
    participant Exec as "Job Executor"
    participant Eng as "Archive Engine"
    participant Z as "7-Zip"

    FE->>API: POST /archives/extract/info (file, optional password)
    API->>Eng: inspect_archive(file, filename, password)
    Eng->>Z: 7z l -slt -p...
    Z-->>Eng: Listing output
    Eng-->>API: Metadata + entries
    API-->>FE: JSON info

    FE->>API: POST /archives/extract (file, destination_dir, optional password)
    API->>Store: Create background job
    Store->>Exec: Submit _run_extract_job
    Exec->>Eng: extract_archive(...)
    Eng->>Z: 7z x -y -bsp1 -o...
    Z-->>Eng: Progress + exit code
    Eng-->>Exec: Result or error
    Exec->>Store: Update progress and status
    Exec-->>API: Final result
    API-->>FE: SSE progress events
    FE-->>FE: Show progress and completion
```

**Diagram sources**
- [backend/tools/archives/router.py:40-120](file://backend/tools/archives/router.py#L40-L120)
- [backend/tools/archives/engine.py:201-549](file://backend/tools/archives/engine.py#L201-L549)
- [frontend/tools/archives/archive_extract.js:540-690](file://frontend/tools/archives/archive_extract.js#L540-L690)

**Section sources**
- [backend/tools/archives/router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [backend/tools/archives/engine.py:201-549](file://backend/tools/archives/engine.py#L201-L549)
- [frontend/tools/archives/archive_extract.js:520-690](file://frontend/tools/archives/archive_extract.js#L520-L690)

## Detailed Component Analysis

### Backend Archive Engine
The engine is the central processing component. Its responsibilities include:
- Safe name normalization and validation.
- Subprocess execution with cancellation support.
- Progress parsing from 7-Zip stdout.
- Password detection and error translation.
- Archive inspection and extraction.
- Nested tar unpacking.
- Path traversal protection.
- Fallback ZIP extraction when 7-Zip is unavailable.

```mermaid
classDiagram
    class ArchiveCancelled {
        +RuntimeError
    }

    class _PartialExtractionWarning {
        +output string
        +code int
    }

    class Engine {
        +inspect_archive(archive_bytes, filename, password) dict
        +extract_archive(archive_bytes, original_filename, output_name, password, progress, cancel_event, destination_dir) tuple
        -_run_7zip(command, progress, cancel_event, cwd) string
        -_run_rar(command, progress, cancel_event, cwd, total_items, base_progress, progress_span) string
        -_safe_member_name(name) string
    }

    Engine --> ArchiveCancelled : "raises"
    Engine --> _PartialExtractionWarning : "raises on partial failures"
```

**Diagram sources**
- [backend/tools/archives/engine.py:41-120](file://backend/tools/archives/engine.py#L41-L120)
- [backend/tools/archives/engine.py:201-549](file://backend/tools/archives/engine.py#L201-L549)

**Section sources**
- [backend/tools/archives/engine.py:41-120](file://backend/tools/archives/engine.py#L41-L120)
- [backend/tools/archives/engine.py:201-549](file://backend/tools/archives/engine.py#L201-L549)

### Backend Router
The router exposes REST endpoints:
- `/archives/extract/info`: Read-only inspection.
- `/archives/inspect`: Full deep inspection used by the inspector tool.
- `/archives/extract`: Background extraction job.
- `/archives/cancel/{job_id}`: Cancel running jobs.
- Additional routes for conversion, splitting, merging, protection, unlocking, duplicate scanning, and rebinding.

```mermaid
flowchart TD
    Request["HTTP Request"] --> Route{"Route"}
    Route -->|POST /archives/extract/info| InspectInfo["Call inspect_archive"]
    Route -->|POST /archives/inspect| DeepInspect["Call inspect_archive"]
    Route -->|POST /archives/extract| ExtractJob["Submit background extract job"]
    Route -->|POST /archives/cancel/{id}| CancelJob["Cancel job"]
    InspectInfo --> Response["JSON Response"]
    DeepInspect --> Response
    ExtractJob --> JobResponse["Return job_id"]
    CancelJob --> CancelResponse["OK or conflict"]
```

**Diagram sources**
- [backend/tools/archives/router.py:1-120](file://backend/tools/archives/router.py#L1-L120)

**Section sources**
- [backend/tools/archives/router.py:1-120](file://backend/tools/archives/router.py#L1-L120)

### Frontend Archive Extract Tool
The extract tool provides:
- File drop/pick handling.
- Initial archive inspection.
- Thumbnail preview inside the dropzone.
- Settings panel with:
  - Encrypted archive badge.
  - Optional password input.
  - Destination folder picker.
  - Extract button.
- Background job registration and SSE progress synchronization.
- Completion card with:
  - Destination path display.
  - Open folder action.
  - Extract another action.

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Inspecting : "File dropped or picked"
    Inspecting --> Settings : "Inspection succeeds"
    Inspecting --> Error : "Inspection fails"
    Settings --> Submitting : "User clicks Extract"
    Submitting --> Running : "Backend returns job_id"
    Running --> Done : "SSE done"
    Running --> Error : "SSE error or cancellation"
    Settings --> Idle : "Change file"
    Done --> Idle : "Extract Another"
    Error --> Idle : "Reset"
```

**Diagram sources**
- [frontend/tools/archives/archive_extract.js:120-220](file://frontend/tools/archives/archive_extract.js#L120-L220)
- [frontend/tools/archives/archive_extract.js:260-690](file://frontend/tools/archives/archive_extract.js#L260-L690)

**Section sources**
- [frontend/tools/archives/archive_extract.js:120-220](file://frontend/tools/archives/archive_extract.js#L120-L220)
- [frontend/tools/archives/archive_extract.js:260-690](file://frontend/tools/archives/archive_extract.js#L260-L690)

### Frontend Archive Inspector Tool
The inspector tool is read-only:
- Accepts archive files.
- Calls `/api/archives/inspect`.
- Displays file count, folder count, sizes, compression ratio, method, and encrypted status.
- Lists up to 500 entries with name, size, packed size, ratio, and method.
- Blocks inspection when `needs_password` is true.

```mermaid
sequenceDiagram
    participant User as "User"
    participant Inspector as "archive_inspector.js"
    participant API as "/api/archives/inspect"
    participant Engine as "engine.py"

    User->>Inspector: Drop archive
    Inspector->>API: POST file
    API->>Engine: inspect_archive(file, filename)
    Engine-->>API: Inspection metadata
    API-->>Inspector: JSON
    Inspector->>Inspector: Render thumbnail and table
    Inspector->>User: Show summary and entries
```

**Diagram sources**
- [frontend/tools/archives/archive_inspector.js:1-220](file://frontend/tools/archives/archive_inspector.js#L1-L220)
- [backend/tools/archives/router.py:100-160](file://backend/tools/archives/router.py#L100-L160)
- [backend/tools/archives/engine.py:201-320](file://backend/tools/archives/engine.py#L201-L320)

**Section sources**
- [frontend/tools/archives/archive_inspector.js:1-220](file://frontend/tools/archives/archive_inspector.js#L1-L220)
- [frontend/tools/archives/archive_inspector.js:220-328](file://frontend/tools/archives/archive_inspector.js#L220-L328)
- [backend/tools/archives/router.py:100-160](file://backend/tools/archives/router.py#L100-L160)
- [backend/tools/archives/engine.py:201-320](file://backend/tools/archives/engine.py#L201-L320)

### Category Browser Integration
The archives category browser renders extract tools and routes programmatic navigation:
- Renders ZIP, RAR, 7Z, TAR, TAR.GZ, TAR.BZ2, TAR.XZ, GZ, BZ2, XZ, CAB, and DMG extract tools.
- Supports programmatically routing a ZIP file to the extractor.
- Syncs selected card highlighting with the active tool.

**Section sources**
- [frontend/scripts/archives.js:1-176](file://frontend/scripts/archives.js#L1-L176)
- [frontend/scripts/archives.js:296-800](file://frontend/scripts/archives.js#L296-L800)

## Dependency Analysis

```mermaid
graph LR
    FE_Extract["archive_extract.js"] --> API_Router["router.py"]
    FE_Inspector["archive_inspector.js"] --> API_Router
    FE_Archives["archives.js"] --> FE_Extract
    API_Router --> Engine["engine.py"]
    Engine --> SevenZip["7-Zip Binary"]
    Engine --> Platform["platform_tools.py"]
```

**Diagram sources**
- [frontend/tools/archives/archive_extract.js:1-120](file://frontend/tools/archives/archive_extract.js#L1-L120)
- [frontend/tools/archives/archive_inspector.js:1-60](file://frontend/tools/archives/archive_inspector.js#L1-L60)
- [frontend/scripts/archives.js:1-176](file://frontend/scripts/archives.js#L1-L176)
- [backend/tools/archives/router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [backend/tools/archives/engine.py:1-80](file://backend/tools/archives/engine.py#L1-L80)

Key relationships:
- The frontend never calls 7-Zip directly; all operations go through the FastAPI router.
- The router delegates heavy work to background jobs rather than blocking HTTP handlers.
- The engine isolates subprocess execution and translates external errors into structured exceptions.
- The inspector and extractor share the same inspection backend but have different UI contracts.

**Section sources**
- [frontend/tools/archives/archive_extract.js:1-120](file://frontend/tools/archives/archive_extract.js#L1-L120)
- [frontend/tools/archives/archive_inspector.js:1-60](file://frontend/tools/archives/archive_inspector.js#L1-L60)
- [frontend/scripts/archives.js:1-176](file://frontend/scripts/archives.js#L1-L176)
- [backend/tools/archives/router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [backend/tools/archives/engine.py:1-80](file://backend/tools/archives/engine.py#L1-L80)

## Performance Considerations
- Large archives are limited to 2 GB in the extraction engine.
- Inspection limits entry rendering to manageable counts (up to 200 internally, up to 500 in the inspector UI).
- Progress updates use percentage patterns parsed from 7-Zip output and are throttled through small polling intervals.
- Direct extraction to a destination folder avoids creating an intermediate ZIP package for multi-item results.
- When 7-Zip is unavailable and the archive is ZIP, the Python `zipfile` fallback reduces dependency pressure but may behave differently for large archives.
- Cancellation checks occur regularly so long-running extractions remain responsive.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

| Symptom | Likely Cause | Recommended Action |
|---|---|---|
| “Incorrect password or password required” | Wrong password or missing password for encrypted archive. | Enter the correct password and retry extraction. |
| “Cannot open file as an archive” | Corrupted, unsupported, or misidentified archive. | Verify the file integrity and format; try opening with another archive tool. |
| “7-Zip could not extract any files” | Fatal 7-Zip error with no output files. | Treat as corrupted or unsupported; inspect the archive first. |
| Extraction completes partially | 7-Zip returned warning or fatal code but wrote some files. | Check the destination folder for partial content; consider redownloading the archive. |
| “Security violation: archive contains unsafe traversal paths” | Archive contains malicious path traversal. | Do not trust the archive; delete it and investigate its origin. |
| 7-Zip unavailable | Media Module not installed. | Install the required Media Module or ensure 7-Zip is available for ZIP fallback. |
| Destination folder not selected | Frontend validation prevents extraction without a folder. | Use Browse Folder or allow the native picker prompt. |
| Inspector says password protected | Archive has encryption metadata or requires a password. | Current inspector blocks full inspection; use extraction with a password if possible. |

**Section sources**
- [backend/tools/archives/engine.py:41-120](file://backend/tools/archives/engine.py#L41-L120)
- [backend/tools/archives/engine.py:201-549](file://backend/tools/archives/engine.py#L201-L549)
- [frontend/tools/archives/archive_extract.js:420-690](file://frontend/tools/archives/archive_extract.js#L420-L690)
- [frontend/tools/archives/archive_inspector.js:220-328](file://frontend/tools/archives/archive_inspector.js#L220-L328)

## Conclusion
The archive extraction feature integrates a robust backend engine with a user-friendly frontend. It supports multiple archive formats, handles password-protected archives, manages destination directories, and interprets 7-Zip exit codes carefully to distinguish success, warnings, and fatal errors. While selective extraction is not yet implemented, users can inspect archives, extract all contents, and then organize or filter files manually. For best results, always inspect unknown archives first, provide correct passwords, choose writable destination folders, and treat corrupted or suspicious archives as unsafe.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Practical Examples

#### Example 1: Extract All Files from a Password-Protected 7Z Archive
1. Select the 7Z Extract tool.
2. Drop or pick the password-protected archive.
3. Observe the “Password Protected” indicator in the settings panel.
4. Enter the archive password.
5. Select a destination folder.
6. Click Extract.
7. After completion, click Open Folder to view the extracted contents.

Expected outcome: All readable files are extracted into the selected folder while preserving original folder hierarchies.

**Section sources**
- [frontend/tools/archives/archive_extract.js:260-420](file://frontend/tools/archives/archive_extract.js#L260-L420)
- [backend/tools/archives/engine.py:201-549](file://backend/tools/archives/engine.py#L201-L549)

#### Example 2: Extract Only Specific File Types from Nested Directory Structures
Current limitation: The extractor extracts all accessible files.

Recommended workflow:
1. Use the Archive Inspector to identify relevant files and their paths.
2. Extract the archive into a destination folder.
3. Delete unwanted files and folders manually.
4. Optionally create a new archive containing only the desired files.

**Section sources**
- [frontend/tools/archives/archive_inspector.js:100-220](file://frontend/tools/archives/archive_inspector.js#L100-L220)
- [frontend/tools/archives/archive_extract.js:260-420](file://frontend/tools/archives/archive_extract.js#L260-L420)

#### Example 3: Preserve Original Folder Hierarchies
When extracting into a destination directory, the backend writes files under that directory. Nested structures from the archive are preserved unless the archive itself contains flattened paths.

After extraction:
- Open the destination folder.
- Verify that subfolders match the archive’s internal structure.
- Use the completion card’s Open Folder action for quick access.

**Section sources**
- [backend/tools/archives/engine.py:320-549](file://backend/tools/archives/engine.py#L320-L549)
- [frontend/tools/archives/archive_extract.js:420-690](file://frontend/tools/archives/archive_extract.js#L420-L690)