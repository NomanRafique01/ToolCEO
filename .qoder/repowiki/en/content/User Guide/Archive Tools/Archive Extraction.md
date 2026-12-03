# Archive Extraction

<cite>
**Referenced Files in This Document**   
- [engine.py](file://backend/tools/archives/engine.py)
- [router.py](file://backend/tools/archives/router.py)
- [archive_inspector.js](file://frontend/tools/archives/archive_inspector.js)
- [archive_extract.js](file://frontend/tools/archives/archive_extract.js)
- [archives.js](file://frontend/scripts/archives.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Supported Formats and Capabilities](#supported-formats-and-capabilities)
7. [Preview and Directory Structure Visualization](#preview-and-directory-structure-visualization)
8. [Selective Extraction](#selective-extraction)
9. [Password Protection and Decryption](#password-protection-and-decryption)
10. [Error Handling](#error-handling)
11. [Batch Extraction Scenarios](#batch-extraction-scenarios)
12. [Best Practices for Organizing Extracted Content](#best-practices-for-organizing-extracted-content)
13. [Performance Considerations](#performance-considerations)
14. [Troubleshooting Guide](#troubleshooting-guide)
15. [Conclusion](#conclusion)

## Introduction
ToolCEO’s archive extraction feature lets users inspect, preview, and extract files from compressed archives. The implementation is split between:

- A Python backend that delegates archive operations to the local 7-Zip Media Module binary.
- A JavaScript frontend that provides drop-zone interactions, password prompts, destination folder selection, progress tracking, and completion cards.

The extraction flow supports inspection before extraction, encrypted archives, direct OS directory extraction, and fallback behavior when a single file or multiple files are extracted.

## Project Structure
Archive-related functionality lives under two main areas:

| Area | Responsibility |
|---|---|
| Backend `backend/tools/archives` | API routes, job execution, archive engine calls, error translation |
| Frontend `frontend/tools/archives` | User interface for inspection and extraction |
| Frontend `frontend/scripts` | Category routing and tool activation helpers |

```mermaid
graph TB
    FE_Index["Frontend UI<br/>Drop zone, panels, buttons"] --> FE_Inspector["archive_inspector.js"]
    FE_Index --> FE_Extract["archive_extract.js"]
    FE_Index --> FE_ArchivesRouter["archives.js"]
    FE_Inspector --> BE_Router["router.py<br/>/api/archives/*"]
    FE_Extract --> BE_Router
    BE_Router --> BE_Engine["engine.py<br/>7-Zip subprocess"]
    BE_Engine --> OS_7Zip["Local 7-Zip Binary"]
```

**Diagram sources**
- [archive_inspector.js:1-60](file://frontend/tools/archives/archive_inspector.js#L1-L60)
- [archive_extract.js:1-80](file://frontend/tools/archives/archive_extract.js#L1-L80)
- [archives.js:1-60](file://frontend/scripts/archives.js#L1-L60)
- [router.py:1-60](file://backend/tools/archives/router.py#L1-L60)
- [engine.py:1-40](file://backend/tools/archives/engine.py#L1-L40)

**Section sources**
- [engine.py:1-40](file://backend/tools/archives/engine.py#L1-L40)
- [router.py:1-60](file://backend/tools/archives/router.py#L1-L60)
- [archive_inspector.js:1-60](file://frontend/tools/archives/archive_inspector.js#L1-L60)
- [archive_extract.js:1-80](file://frontend/tools/archives/archive_extract.js#L1-L80)
- [archives.js:1-60](file://frontend/scripts/archives.js#L1-L60)

## Core Components

### Backend Engine
The archive engine is responsible for:

- Inspecting archives and returning metadata such as file count, folder count, uncompressed size, compressed size, compression method, encryption status, and a limited list of entries.
- Extracting archives either directly into an OS-selected destination folder or into a temporary directory and returning a payload or ZIP bundle.
- Detecting and translating 7-Zip errors into user-friendly messages.
- Supporting cancellation through a cancel event.

Key behaviors:

- Inspection uses the 7-Zip listing command with optional password handling.
- Extraction uses the 7-Zip extract command with safety checks for path traversal.
- ZIP archives can fall back to the built-in Python ZIP library if 7-Zip is unavailable.
- Nested `.tar` files inside compressed archives are automatically unpacked when detected.

**Section sources**
- [engine.py:1-120](file://backend/tools/archives/engine.py#L1-L120)
- [engine.py:201-320](file://backend/tools/archives/engine.py#L201-L320)
- [engine.py:320-500](file://backend/tools/archives/engine.py#L320-L500)

### Backend Router
The FastAPI router exposes archive endpoints used by the frontend:

| Endpoint | Purpose |
|---|---|
| `POST /archives/extract/info` | Inspect archive metadata without extracting |
| `POST /archives/inspect` | Full read-only inspection for the inspector tool |
| `POST /archives/extract` | Start background extraction job |
| `POST /archives/cancel/{job_id}` | Cancel a running archive job |

The router wraps engine calls in background jobs, maps exceptions to job states, and returns structured JSON responses.

**Section sources**
- [router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [router.py:120-200](file://backend/tools/archives/router.py#L120-L200)

### Frontend Archive Inspector
The inspector is a read-only viewer. It:

- Accepts archive files by extension validation.
- Calls `/api/archives/inspect`.
- Shows an archive thumbnail inside the drop zone.
- Displays a table of entries including name, size, packed size, compression ratio, and method.
- Shows summary badges for format, file count, folder count, total size, compression ratio, method, and encryption status.
- Warns when an archive is password protected because full inspection does not yet support passwords.

**Section sources**
- [archive_inspector.js:1-120](file://frontend/tools/archives/archive_inspector.js#L1-L120)
- [archive_inspector.js:120-260](file://frontend/tools/archives/archive_inspector.js#L120-L260)
- [archive_inspector.js:260-328](file://frontend/tools/archives/archive_inspector.js#L260-L328)

### Frontend Archive Extractor
The extractor provides the primary extraction workflow:

- Validates the active tool.
- Shows a scanning ring while inspecting the archive.
- Renders a settings panel with archive contents preview, password input (when needed), and destination folder picker.
- Submits extraction to the backend and connects to server-sent events for progress.
- Shows a completion card with an “Open Folder” action and an “Extract Another” action.
- Supports cancellation and state synchronization with the background job system.

**Section sources**
- [archive_extract.js:1-120](file://frontend/tools/archives/archive_extract.js#L1-L120)
- [archive_extract.js:200-360](file://frontend/tools/archives/archive_extract.js#L200-L360)
- [archive_extract.js:360-520](file://frontend/tools/archives/archive_extract.js#L360-L520)
- [archive_extract.js:520-690](file://frontend/tools/archives/archive_extract.js#L520-L690)

### Archives Category Router
The category script navigates users into the Archives section and can programmatically route a ZIP file to the ZIP Extract tool. This enables flows where external code selects a ZIP and hands it directly to the extractor UI.

**Section sources**
- [archives.js:1-60](file://frontend/scripts/archives.js#L1-L60)
- [archives.js:60-120](file://frontend/scripts/archives.js#L60-L120)

## Architecture Overview
The extraction architecture follows a request-to-background-job pattern.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE_Extract as "archive_extract.js"
    participant FE_Inspector as "archive_inspector.js"
    participant Router as "router.py"
    participant Engine as "engine.py"
    participant SevenZip as "7-Zip Binary"

    User->>FE_Inspector: Drop archive
    FE_Inspector->>Router: POST /archives/inspect
    Router->>Engine: inspect_archive()
    Engine->>SevenZip: List archive contents
    SevenZip-->>Engine: Listing output
    Engine-->>Router: Metadata JSON
    Router-->>FE_Inspector: Archive preview data

    User->>FE_Extract: Select archive
    FE_Extract->>Router: POST /archives/extract/info
    Router->>Engine: inspect_archive()
    Engine->>SevenZip: List archive contents
    SevenZip-->>Engine: Listing output
    Engine-->>Router: Metadata JSON
    Router-->>FE_Extract: Preview and password hint

    User->>FE_Extract: Submit extraction with destination and optional password
    FE_Extract->>Router: POST /archives/extract
    Router->>Engine: extract_archive()
    Engine->>SevenZip: Extract archive
    SevenZip-->>Engine: Progress and result
    Engine-->>Router: Job result
    Router-->>FE_Extract: SSE progress updates
    FE_Extract-->>User: Completion card with Open Folder
```

**Diagram sources**
- [archive_inspector.js:260-328](file://frontend/tools/archives/archive_inspector.js#L260-L328)
- [archive_extract.js:520-690](file://frontend/tools/archives/archive_extract.js#L520-L690)
- [router.py:60-160](file://backend/tools/archives/router.py#L60-L160)
- [engine.py:201-320](file://backend/tools/archives/engine.py#L201-L320)
- [engine.py:320-500](file://backend/tools/archives/engine.py#L320-L500)

## Detailed Component Analysis

### Archive Inspection Flow
Inspection reads archive structure without modifying files.

```mermaid
flowchart TD
    Start(["Inspect Request"]) --> ReadFile["Read uploaded archive bytes"]
    ReadFile --> Find7Zip["Find 7-Zip executable"]
    Find7Zip --> TempDir["Write archive to temporary directory"]
    TempDir --> ListCommand["Run 7-Zip list command"]
    ListCommand --> ParseOutput["Parse 7-Zip listing output"]
    ParseOutput --> DetectEncryption{"Encrypted?"}
    DetectEncryption -->|Yes| ReturnNeedsPassword["Return needs_password flag"]
    DetectEncryption -->|No| ComputeStats["Compute counts, sizes, method, ratio"]
    ComputeStats --> BuildEntries["Build limited entry list"]
    BuildEntries --> ReturnInfo["Return metadata JSON"]
```

**Diagram sources**
- [engine.py:201-320](file://backend/tools/archives/engine.py#L201-L320)

**Section sources**
- [engine.py:201-320](file://backend/tools/archives/engine.py#L201-L320)
- [archive_inspector.js:260-328](file://frontend/tools/archives/archive_inspector.js#L260-L328)

### Archive Extraction Flow
Extraction handles both direct OS directory extraction and temporary extraction with payload return.

```mermaid
flowchart TD
    Start(["Extract Request"]) --> Validate["Validate archive and size"]
    Validate --> DestinationCheck{"Destination folder provided?"}
    DestinationCheck -->|Yes| DirectExtract["Extract directly into destination folder"]
    DestinationCheck -->|No| TempExtract["Extract into temporary directory"]
    DirectExtract --> CheckPartial["Handle partial extraction warnings"]
    TempExtract --> CheckNestedTar["Check for nested .tar"]
    CheckPartial --> SecurityCheck["Path traversal security check"]
    CheckNestedTar --> SecurityCheck
    SecurityCheck --> SingleFile{"Exactly one file?"}
    SingleFile -->|Yes| ReturnSingle["Return single file payload"]
    SingleFile -->|No| PackageZip["Package multiple files as ZIP"]
    ReturnSingle --> Done(["Done"])
    PackageZip --> Done
```

**Diagram sources**
- [engine.py:320-500](file://backend/tools/archives/engine.py#L320-L500)

**Section sources**
- [engine.py:320-500](file://backend/tools/archives/engine.py#L320-L500)
- [router.py:120-180](file://backend/tools/archives/router.py#L120-L180)
- [archive_extract.js:360-690](file://frontend/tools/archives/archive_extract.js#L360-L690)

### Password Prompt and Destination Selection
The extractor UI conditionally shows a password field based on inspection results. If no destination folder is selected, it attempts to open a native directory picker. If none is available, it highlights the destination input and displays an alert.

```mermaid
flowchart TD
    Start(["Settings Panel"]) --> HasPassword{"needs_password or is_encrypted?"}
    HasPassword -->|Yes| ShowPassword["Show password input"]
    HasPassword -->|No| SkipPassword["Skip password input"]
    ShowPassword --> PickFolder["Pick destination folder"]
    SkipPassword --> PickFolder
    PickFolder --> FolderSelected{"Folder selected?"}
    FolderSelected -->|Yes| Submit["Submit extraction job"]
    FolderSelected -->|No| HighlightInput["Highlight input and show warning"]
```

**Diagram sources**
- [archive_extract.js:200-360](file://frontend/tools/archives/archive_extract.js#L200-L360)
- [archive_extract.js:520-620](file://frontend/tools/archives/archive_extract.js#L520-L620)

**Section sources**
- [archive_extract.js:200-360](file://frontend/tools/archives/archive_extract.js#L200-L360)
- [archive_extract.js:520-620](file://frontend/tools/archives/archive_extract.js#L520-L620)

## Supported Formats and Capabilities
The supported formats include creation, conversion, splitting, merging, protection, unlocking, duplicate detection, and rebinding. For extraction specifically, the extractor UI recognizes these tool IDs and corresponding formats:

| Tool ID | Format |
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

The backend also defines supported creation formats, including ZIP, TAR, 7Z, TAR.GZ, TAR.BZ2, TAR.XZ, WIM, ISO, and RAR.

**Section sources**
- [archive_extract.js:60-120](file://frontend/tools/archives/archive_extract.js#L60-L120)
- [engine.py:12-40](file://backend/tools/archives/engine.py#L12-L40)

## Preview and Directory Structure Visualization
The preview features differ slightly between the inspector and extractor:

- **Inspector**: Shows up to 500 entries in a table with columns for name, size, packed size, compression ratio, and method. It also shows summary badges for format, file count, folder count, total uncompressed size, compressed size, compression ratio, method, and encryption status.
- **Extractor**: Shows up to 30 entries in a preview list with path and size. It includes a “more items” indicator when the archive has additional entries.

Both tools display an archive thumbnail inside the drop zone and allow changing the selected file.

```mermaid
classDiagram
    class ArchiveMetadata {
        +number file_count
        +number folder_count
        +number uncompressed_size
        +number compressed_size
        +number compression_ratio
        +string compression_method
        +string format
        +boolean is_encrypted
        +boolean needs_password
        +Entry[] entries
    }

    class Entry {
        +string path
        +number size
        +number packed
        +string method
        +boolean is_folder
        +boolean encrypted
    }

    ArchiveMetadata "1" --> "*" Entry : "contains"
```

**Diagram sources**
- [engine.py:201-320](file://backend/tools/archives/engine.py#L201-L320)
- [archive_inspector.js:120-260](file://frontend/tools/archives/archive_inspector.js#L120-L260)
- [archive_extract.js:200-360](file://frontend/tools/archives/archive_extract.js#L200-L360)

**Section sources**
- [archive_inspector.js:120-260](file://frontend/tools/archives/archive_inspector.js#L120-L260)
- [archive_extract.js:200-360](file://frontend/tools/archives/archive_extract.js#L200-L360)

## Selective Extraction
As implemented, ToolCEO does not provide per-file or per-folder selective extraction. The extractor submits the entire archive to the backend. The preview tables allow users to identify which files are present, but there is no checkbox or filter mechanism to choose specific entries before extraction.

If selective extraction is required in the future, recommended integration points are:

- Extend the inspector or extractor preview table with selection controls.
- Send selected paths to the backend during extraction.
- Update the engine to pass filtered paths to 7-Zip or implement client-side filtering after extraction.
- Add validation to reject unsafe or empty selections.

Until that change is made, users should use post-extraction organization rather than pre-extraction selection.

**Section sources**
- [archive_inspector.js:120-260](file://frontend/tools/archives/archive_inspector.js#L120-L260)
- [archive_extract.js:200-360](file://frontend/tools/archives/archive_extract.js#L200-L360)
- [engine.py:320-500](file://backend/tools/archives/engine.py#L320-L500)

## Password Protection and Decryption
The archive engine detects encryption through 7-Zip listing output and extracts encrypted archives when a password is supplied.

Behavior:

- If inspection detects encryption but no password is provided, the inspector warns that password-protected inspection is not yet supported.
- The extractor shows a password field when inspection indicates encryption.
- The backend passes the password to 7-Zip using the `-p` argument.
- Wrong or missing passwords produce a clear error message.

Additional password-related endpoints exist for protecting and unlocking archives:

| Endpoint | Purpose |
|---|---|
| `POST /archives/protect` | Add AES-256 password protection |
| `POST /archives/unlock` | Remove password protection |

**Section sources**
- [engine.py:201-320](file://backend/tools/archives/engine.py#L201-L320)
- [engine.py:320-500](file://backend/tools/archives/engine.py#L320-L500)
- [archive_inspector.js:260-328](file://frontend/tools/archives/archive_inspector.js#L260-L328)
- [archive_extract.js:200-360](file://frontend/tools/archives/archive_extract.js#L200-L360)
- [router.py:420-520](file://backend/tools/archives/router.py#L420-L520)

## Error Handling
The backend translates low-level 7-Zip behavior into meaningful errors:

| Condition | Behavior |
|---|---|
| Empty archive | Raises validation error |
| Archive exceeds 2 GB | Raises validation error |
| 7-Zip unavailable | Runtime error unless ZIP fallback applies |
| Wrong password | Value error indicating incorrect or missing password |
| Unsupported or damaged archive | Value error indicating the file cannot be opened as an archive |
| Path traversal detected | Value error blocking unsafe extraction paths |
| Partial extraction with no output | Runtime error indicating corruption or unsupported format |
| Network or unexpected failure | Generic extraction failure message |

The frontend surfaces errors through notification UI, progress error states, and destination input highlighting.

```mermaid
flowchart TD
    Start(["Extraction Attempt"]) --> ValidateSize["Validate archive size"]
    ValidateSize --> FindExecutable["Find 7-Zip"]
    FindExecutable --> RunProcess["Run extraction process"]
    RunProcess --> ExitCode{"Exit code"}
    ExitCode -->|0| Success["Success"]
    ExitCode -->|Warning| PartialCheck["Check extracted output"]
    ExitCode -->|Fatal| ErrorCheck["Check error text"]
    PartialCheck --> HasOutput{"Any files extracted?"}
    HasOutput -->|Yes| TreatAsSuccess["Treat as success"]
    HasOutput -->|No| RaiseCorrupt["Raise corrupted archive error"]
    ErrorCheck --> WrongPassword{"Wrong password?"}
    WrongPassword -->|Yes| RaisePassword["Raise password error"]
    WrongPassword -->|No| RaiseUnsupported["Raise unsupported archive error"]
```

**Diagram sources**
- [engine.py:60-120](file://backend/tools/archives/engine.py#L60-L120)
- [engine.py:320-500](file://backend/tools/archives/engine.py#L320-L500)

**Section sources**
- [engine.py:60-120](file://backend/tools/archives/engine.py#L60-L120)
- [engine.py:320-500](file://backend/tools/archives/engine.py#L320-L500)
- [router.py:60-160](file://backend/tools/archives/router.py#L60-L160)
- [archive_extract.js:520-690](file://frontend/tools/archives/archive_extract.js#L520-L690)

## Batch Extraction Scenarios
ToolCEO processes one archive at a time through the current extractor UI. However, the same patterns can be applied to batch scenarios:

| Scenario | Recommended Approach |
|---|---|
| Multiple archives in a folder | Process each archive sequentially using the same extract flow |
| Mixed archive types | Use the format-aware extractor routing to select the correct tool |
| Large archives | Prefer destination folder extraction to avoid large temporary payloads |
| Encrypted batches | Collect passwords securely and submit them per archive |
| Failed archives | Continue processing remaining archives and report failures individually |

Practical example steps:

1. Select an archive.
2. Inspect it to confirm contents and encryption status.
3. Provide a password if required.
4. Choose a destination folder.
5. Start extraction.
6. Repeat for additional archives.

For programmatic batching, wrap the existing `handleArchiveFilesPicked` flow with a queue that iterates over files, tracks job IDs, and aggregates results.

**Section sources**
- [archive_extract.js:520-690](file://frontend/tools/archives/archive_extract.js#L520-L690)
- [router.py:60-160](file://backend/tools/archives/router.py#L60-L160)

## Best Practices for Organizing Extracted Content
Recommended practices based on the current implementation:

- Always choose a destination folder instead of relying on temporary downloads.
- Name destination folders by project or archive source to keep extracted content organized.
- Avoid extracting archives with deeply nested structures into a shared root folder.
- After extraction, review the output directory before opening it in the OS file explorer.
- For archives containing many small files, prefer destination extraction to reduce memory pressure.
- Keep sensitive archives in secure locations; remember that extraction does not encrypt output by default.

The extractor already validates against path traversal and can handle nested `.tar` files, reducing the chance of messy intermediate artifacts.

**Section sources**
- [engine.py:320-500](file://backend/tools/archives/engine.py#L320-L500)
- [archive_extract.js:360-520](file://frontend/tools/archives/archive_extract.js#L360-L520)

## Performance Considerations
- Large archives benefit from destination folder extraction because they avoid loading all extracted content into memory.
- The inspector limits displayed entries to 500 rows to keep the UI responsive.
- The extractor preview shows only the first 30 entries.
- Background jobs and server-sent events prevent UI blocking.
- ZIP fallback uses the Python standard library, which may be slower than 7-Zip but avoids dependency failures for ZIP files.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

| Problem | Likely Cause | Resolution |
|---|---|---|
| Backend reports 7-Zip is unavailable | Media Module or 7-Zip not installed | Install the Media Module so the backend can locate the 7-Zip binary |
| Extraction fails with unsupported archive | File is damaged or not a recognized archive format | Verify the archive with another tool or re-download it |
| Password prompt appears but extraction fails | Wrong or missing password | Enter the correct password and retry |
| Inspector says password-protected inspection is not supported | Inspector does not yet accept passwords | Use the extractor to preview encrypted archives with a password |
| Extraction completes but no files appear | Partial extraction produced no output | Check whether the archive is corrupted or unsupported |
| Destination folder selection is not available | Browser or Electron environment lacks directory picker API | Manually type a valid destination path or run in a supported environment |
| Progress stalls | Network issue or backend stopped | Refresh the page and restart the backend if necessary |

**Section sources**
- [engine.py:60-120](file://backend/tools/archives/engine.py#L60-L120)
- [engine.py:201-320](file://backend/tools/archives/engine.py#L201-L320)
- [engine.py:320-500](file://backend/tools/archives/engine.py#L320-L500)
- [archive_inspector.js:260-328](file://frontend/tools/archives/archive_inspector.js#L260-L328)
- [archive_extract.js:360-690](file://frontend/tools/archives/archive_extract.js#L360-L690)

## Conclusion
ToolCEO’s archive extraction system combines a robust backend powered by 7-Zip with a practical frontend workflow. Users can preview archive contents, understand compression details, provide passwords for encrypted archives, and extract directly to a chosen destination folder. While selective extraction is not currently supported, the preview capabilities help users make informed decisions about what to extract. Error handling covers common issues such as corrupted archives, wrong passwords, unsupported formats, and unsafe paths, making the feature reliable for everyday use.

[No sources needed since this section summarizes without analyzing specific files]