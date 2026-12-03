# Archive Inspection

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/archives/engine.py)
- [router.py](file://backend/tools/archives/router.py)
- [archive_inspector.js](file://frontend/tools/archives/archive_inspector.js)
- [archive_inspector.css](file://frontend/tools/archives/archive_inspector.css)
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
9. [Usage Examples](#usage-examples)
10. [Conclusion](#conclusion)

## Introduction
ToolCEO’s Archive Inspector is a read-only inspection tool for archive files. It lets users browse an archive’s contents without fully extracting them, inspect per-file sizes and compression methods, view overall metadata such as format and encryption status, and use the inspector before deciding what to extract or convert. The feature is part of ToolCEO’s broader Archives family, which includes creation, extraction, conversion, splitting, merging, protection, unlocking, duplicate scanning, and deduplication tools.

The implementation follows a clear split:
- The Electron frontend presents a drop-zone thumbnail and a results panel.
- A local FastAPI backend inspects archives by invoking 7-Zip through a subprocess.
- The inspector returns structured JSON describing the archive’s entries, sizes, compression method, and encryption state.

This document explains how the inspector works end to end, what data it exposes, how it handles errors and large archives, and how users can apply it for content discovery, auditing, and pre-extraction analysis.

**Section sources**
- [README.md:1-200](file://README.md#L1-L200)

## Project Structure
The archive inspection capability spans three layers:

| Layer | Responsibility | Key Files |
|---|---|---|
| Frontend UI | Drop zone thumbnail, inspector panel, file validation, error display, change-file reset | `frontend/tools/archives/archive_inspector.js`, `frontend/tools/archives/archive_inspector.css` |
| Backend API | Read-only archive inspection endpoint returning file tree and metadata | `backend/tools/archives/router.py` |
| Engine | Invoking 7-Zip, parsing listing output, computing counts/sizes/format/encryption | `backend/tools/archives/engine.py` |
| Category Navigation | Archives category routing that connects tool selection with archive workflows | `frontend/scripts/archives.js` |

```mermaid
graph TB
    User["User"]
    FE["Archive Inspector UI<br/>archive_inspector.js"]
    CSS["Inspector Styles<br/>archive_inspector.css"]
    Router["FastAPI Router<br/>/api/archives/inspect"]
    Engine["Archive Engine<br/>inspect_archive()"]
    SevenZip["7-Zip Subprocess"]
    Filesystem["Local Filesystem"]

    User --> FE
    FE --> Router
    Router --> Engine
    Engine --> SevenZip
    SevenZip --> Filesystem
    CSS -.-> FE
```

**Diagram sources**
- [archive_inspector.js:1-328](file://frontend/tools/archives/archive_inspector.js#L1-L328)
- [archive_inspector.css:1-395](file://frontend/tools/archives/archive_inspector.css#L1-L395)
- [router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [engine.py:201-360](file://backend/tools/archives/engine.py#L201-L360)

**Section sources**
- [archive_inspector.js:1-328](file://frontend/tools/archives/archive_inspector.js#L1-L328)
- [archive_inspector.css:1-395](file://frontend/tools/archives/archive_inspector.css#L1-L395)
- [router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [engine.py:201-360](file://backend/tools/archives/engine.py#L201-L360)
- [archives.js:1-176](file://frontend/scripts/archives.js#L1-L176)

## Core Components
### Archive Inspector Frontend
The inspector frontend provides:
- A thumbnail inside the drop zone showing the selected archive, its name, size, and format icon.
- An inspector panel below the drop zone displaying summary badges, a table of entries, and a summary bar.
- Validation accepting common archive extensions such as ZIP, RAR, 7Z, TAR, GZ, BZ2, XZ, CAB, ISO, DMG, WIM, and compound TAR variants.
- Error notifications when the file is not an archive, the backend is unreachable, or the archive requires a password.
- A Change File button that resets the inspector and restores normal drop-zone behavior.

The preview behavior is intentionally minimal: there is no in-app content preview for archive members. Instead, the inspector focuses on metadata and structural browsing.

Key responsibilities:
- Validate archive extension.
- Show scan progress while the request is pending.
- POST the file to `/api/archives/inspect`.
- Render the inspector panel only when the backend reports the archive is readable.
- Hide the panel and show an error when the backend indicates password protection is required.

**Section sources**
- [archive_inspector.js:1-328](file://frontend/tools/archives/archive_inspector.js#L1-L328)

### Inspector Panel and Table
The panel renders:
- Format badge.
- File count and folder count.
- Total uncompressed size.
- Compression ratio.
- Encryption warning when needed.
- A scrollable entry table with columns for Name, Size, Packed, Ratio, and Method.
- A “more entries” indicator when the list exceeds the rendered row limit.
- A summary bar repeating format, total files, uncompressed size, compressed size (when available), compression percentage, and method.

The table uses monospaced numeric formatting, hover highlighting, and responsive column hiding on small screens. Encrypted rows receive a lock indicator. Folder rows do not show per-entry sizes.

**Section sources**
- [archive_inspector.js:100-328](file://frontend/tools/archives/archive_inspector.js#L100-L328)
- [archive_inspector.css:1-395](file://frontend/tools/archives/archive_inspector.css#L1-L395)

### Backend Inspection Endpoint
The FastAPI router exposes two related endpoints:
- `/api/archives/extract/info` — returns basic inspection info.
- `/api/archives/inspect` — returns full inspection data used by the Archive Inspector tool.

Both accept a multipart form upload containing the archive file and an optional password. The inspect endpoint is documented as a read-only deep inspection endpoint returning the file tree, per-entry compressed/uncompressed size, method, and totals.

Error handling:
- `ValueError` from the engine becomes HTTP 400 with an `error` field.
- Unexpected exceptions become HTTP 500 with a generic failure message.

**Section sources**
- [router.py:1-120](file://backend/tools/archives/router.py#L1-L120)

### Engine Inspection Logic
The engine’s `inspect_archive` function performs the core work:
- Locates the installed 7-Zip binary.
- Writes the uploaded archive bytes into a temporary directory.
- Runs 7-Zip with a listing command and parses structured listing output.
- Detects encryption based on listing indicators and password-related messages.
- Counts files and folders.
- Accumulates uncompressed and packed sizes.
- Extracts archive-level format and compression method.
- Builds an entries list limited to the first 200 items.
- Computes an overall compression ratio from total compressed versus total uncompressed size.

Return structure includes:
- `file_count`
- `folder_count`
- `uncompressed_size`
- `compressed_size`
- `compression_ratio`
- `compression_method`
- `format`
- `is_encrypted`
- `needs_password`
- `entries`

When the archive cannot be opened, the engine raises `ValueError`. When 7-Zip reports a missing Media Module or unsupported archive, the frontend converts these into user-facing errors.

**Section sources**
- [engine.py:201-360](file://backend/tools/archives/engine.py#L201-L360)

## Architecture Overview
The inspection flow is synchronous from the user’s perspective but relies on a subprocess call to perform actual archive reading.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Archive Inspector UI"
    participant API as "FastAPI /archives/inspect"
    participant ENG as "Engine inspect_archive"
    participant Z as "7-Zip Process"
    participant FS as "Temporary Directory"

    User->>FE: Drop or pick archive file
    FE->>FE: Validate archive extension
    FE->>API: POST multipart file
    API->>ENG: inspect_archive(archive_bytes, filename, password?)
    ENG->>FS: Write archive to temp path
    ENG->>Z: Run listing command
    Z-->>ENG: Structured listing output
    ENG->>ENG: Parse format, entries, sizes, encryption
    ENG-->>API: Inspection JSON
    API-->>FE: JSON response
    FE->>FE: Render thumbnail + inspector panel
    FE->>FE: Handle password-required notification
```

**Diagram sources**
- [archive_inspector.js:230-328](file://frontend/tools/archives/archive_inspector.js#L230-L328)
- [router.py:1-L120](file://backend/tools/archives/router.py#L1-L120)
- [engine.py:201-L360](file://backend/tools/archives/engine.py#L201-L360)

## Detailed Component Analysis

### File Listing and Directory Navigation
The inspector lists archive members as a flat table rather than a collapsible directory tree. Each entry shows:
- Path name.
- Whether it is a folder.
- Uncompressed size for files.
- Packed size for files.
- Per-entry compression ratio derived from size and packed size.
- Compression method.
- Encryption indicator for individual encrypted entries.

There is no interactive navigation such as opening a subdirectory. Users navigate archives by scrolling through the table and using the path column to understand location within the archive.

Complexity characteristics:
- Parsing is linear over the 7-Zip listing blocks.
- Entries are truncated at 200 for rendering performance.
- Totals are accumulated during a single pass.

```mermaid
flowchart TD
    Start(["Parse Listing Output"]) --> Blocks["Split Output Into Blocks"]
    Blocks --> ForEachBlock["For Each Block"]
    ForEachBlock --> Properties["Read Key-Value Properties"]
    Properties --> TypeCheck{"Type Present?"}
    TypeCheck -->|Yes| SetFormat["Set Archive Format"]
    TypeCheck -->|No| NextBlock["Next Block"]
    ForEachBlock --> PathCheck{"Path Present?"}
    PathCheck -->|No| NextBlock
    PathCheck --> EntryMeta["Extract Path, Size, Packed, Method, Encrypted, Folder"]
    EntryMeta --> Counters["Update File/Folder Counters"]
    Counters --> SizeAccumulate["Accumulate Sizes"]
    SizeAccumulate --> LimitCheck{"Entries Below Limit?"}
    LimitCheck -->|Yes| AddEntry["Append Entry"]
    LimitCheck -->|No| SkipEntry["Skip Entry"]
    AddEntry --> NextBlock
    SkipEntry --> NextBlock
    NextBlock --> Done(["Build Summary And Return"])
```

**Diagram sources**
- [engine.py:201-L360](file://backend/tools/archives/engine.py#L201-L360)

**Section sources**
- [engine.py:201-L360](file://backend/tools/archives/engine.py#L201-L360)
- [archive_inspector.js:100-L220](file://frontend/tools/archives/archive_inspector.js#L100-L220)

### File Size Calculation
The inspector distinguishes between:
- **Uncompressed size**: the original size of a file inside the archive.
- **Packed size**: the compressed size stored in the archive.
- **Total uncompressed size**: sum of all file uncompressed sizes.
- **Total compressed size**: sum of all file packed sizes.
- **Compression ratio**: computed as `100 × (1 − compressed_total ÷ uncompressed_total)`.

Folder rows do not have meaningful per-row size values. The summary bar displays total uncompressed size and, when available, total compressed size.

Per-entry ratio is calculated in the frontend when both size and packed size are greater than zero.

**Section sources**
- [engine.py:201-L360](file://backend/tools/archives/engine.py#L201-L360)
- [archive_inspector.js:100-L220](file://frontend/tools/archives/archive_inspector.js#L100-L220)

### Format Detection
Format detection occurs in the engine:
- The archive-level `Type` field from 7-Zip listing is used as the format.
- If unavailable, the fallback is the file extension converted to lowercase.
- The result is exposed as `format`.

The frontend displays this as an uppercase format badge and also uses it to choose the archive icon through shared archive helpers.

Supported formats include those handled by 7-Zip and explicitly supported by ToolCEO’s archive ecosystem, including ZIP, TAR, 7Z, TAR.GZ, TAR.BZ2, TAR.XZ, WIM, ISO, and RAR.

**Section sources**
- [engine.py:201-L360](file://backend/tools/archives/engine.py#L201-L360)
- [engine.py:1-L60](file://backend/tools/archives/engine.py#L1-L60)

### Search and Filtering Within Archives
As implemented, the Archive Inspector does not provide built-in search or filtering controls. The table is scrollable, but there is no client-side filter box or server-side search query parameter.

If search is needed:
- Use the browser’s page search for text matching against paths.
- Extend the frontend to add a filter input that slices the entries array before rendering.
- Optionally extend the backend to support filtered listing for very large archives.

At present, filtering is therefore manual rather than functional.

**Section sources**
- [archive_inspector.js:100-L220](file://frontend/tools/archives/archive_inspector.js#L100-L220)
- [archive_inspector.css:201-L395](file://frontend/tools/archives/archive_inspector.css#L201-L395)

### Metadata Viewing
Metadata displayed by the inspector includes:
- Archive format.
- Number of files.
- Number of folders.
- Total uncompressed size.
- Total compressed size when available.
- Overall compression ratio.
- Compression method.
- Encryption status.
- Individual entry method and encrypted flag.

Additional metadata such as modification time, permissions, author, or custom attributes is not currently parsed from the 7-Zip listing output.

**Section sources**
- [engine.py:201-L360](file://backend/tools/archives/engine.py#L201-L360)
- [archive_inspector.js:100-L220](file://frontend/tools/archives/archive_inspector.js#L100-L220)

### Preview Support
The inspector does not render previews of archive member content. Its purpose is structural inspection, not content viewing.

Preview support would require:
- Fetching a specific member from the archive.
- Decoding it according to MIME type.
- Rendering images, text, PDFs, or other formats safely.

Because this capability is absent, the inspector should be combined with ToolCEO’s Extract or Convert tools when actual content needs to be viewed or transformed.

**Section sources**
- [archive_inspector.js:1-L328](file://frontend/tools/archives/archive_inspector.js#L1-L328)

### Password Protection Handling
The engine detects encryption through 7-Zip listing output. When the archive requires a password, it returns a response indicating `needs_password`. The frontend then:
- Resets the drop zone.
- Shows a warning notification stating that password-protected inspection is not yet supported.
- Does not render the inspector panel.

Note that the backend inspect endpoint accepts an optional password parameter, but the current inspector UI does not expose a password input. Therefore, protected archives cannot be inspected through this workflow.

**Section sources**
- [engine.py:201-L360](file://backend/tools/archives/engine.py#L201-L360)
- [archive_inspector.js:230-L328](file://frontend/tools/archives/archive_inspector.js#L230-L328)

## Dependency Analysis
The following diagram maps dependencies among the key files:

```mermaid
graph LR
    ArchivesJS["archives.js<br/>Category Navigation"]
    InspectorJS["archive_inspector.js<br/>Frontend Inspector"]
    InspectorCSS["archive_inspector.css<br/>Styles"]
    RouterPY["router.py<br/>FastAPI Routes"]
    EnginePY["engine.py<br/>7-Zip Inspection"]
    SharedIcons["Shared Archive Icons<br/>archiveIcon.js"]

    ArchivesJS --> InspectorJS
    InspectorJS --> InspectorCSS
    InspectorJS --> RouterPY
    RouterPY --> EnginePY
    InspectorJS --> SharedIcons
```

**Diagram sources**
- [archives.js:1-L176](file://frontend/scripts/archives.js#L1-L176)
- [archive_inspector.js:1-L328](file://frontend/tools/archives/archive_inspector.js#L1-L328)
- [archive_inspector.css:1-L395](file://frontend/tools/archives/archive_inspector.css#L1-L395)
- [router.py:1-L120](file://backend/tools/archives/router.py#L1-L120)
- [engine.py:201-L360](file://backend/tools/archives/engine.py#L201-L360)

**Section sources**
- [archives.js:1-L176](file://frontend/scripts/archives.js#L1-L176)
- [archive_inspector.js:1-L328](file://frontend/tools/archives/archive_inspector.js#L1-L328)
- [router.py:1-L120](file://backend/tools/archives/router.py#L1-L120)
- [engine.py:201-L360](file://backend/tools/archives/engine.py#L201-L360)

## Performance Considerations
The current implementation prioritizes simplicity and safety over deep streaming optimization.

### Current Optimizations
- **Memory-safe temporary storage**: The engine writes the uploaded archive into a temporary directory and deletes it after inspection.
- **Subprocess-based inspection**: Actual archive reading is delegated to 7-Zip rather than loading the entire archive into Python objects.
- **Entry truncation**: Only the first 200 entries are collected by the engine.
- **Row truncation**: The frontend limits the visible table to 500 rows and shows a “more entries” indicator.
- **Single-pass parsing**: The engine builds counts and sizes while iterating listing blocks.

### Bottlenecks and Risks
- **Full archive upload**: The frontend reads and sends the entire archive to the backend before inspection begins. Large archives still consume bandwidth and memory.
- **Listing parsing**: 7-Zip’s structured listing output is parsed as text; very large archives may produce large outputs.
- **No pagination**: There is no way to request entries page by page.
- **No streaming inspection**: The inspector waits until the backend finishes processing before rendering.
- **No search index**: Built-in search would require either client-side filtering of all entries or server-side indexing.

### Recommendations
- Add pagination for entry listing.
- Add client-side search and filtering.
- Add a progress stream for long inspections.
- Cap maximum archive size for inspection separately from extraction.
- Cache recent inspection results briefly to avoid repeated scans of the same file.
- Provide a lightweight “quick info” mode that skips full entry enumeration when only summary metadata is needed.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Errors and Responses
| Symptom | Likely Cause | Behavior | Resolution |
|---|---|---|---|
| Invalid file format notification | Selected file does not match accepted archive extensions | Frontend rejects the file immediately | Select a valid archive file |
| Could not reach backend | FastAPI service not running or network issue | Frontend shows connection error | Start the app backend |
| File is not a supported or valid archive | 7-Zip cannot open the file as an archive | HTTP 400 returned by backend | Verify archive integrity and format |
| Password-protected inspection not supported | Archive requires a password | Frontend shows warning and hides inspector | Use Unlock or provide password where supported |
| Failed to inspect archive | Unexpected backend exception | HTTP 500 returned by backend | Check logs and retry with a smaller or simpler archive |

### Diagnostic Checklist
1. Confirm the active tool is Archive Inspector.
2. Confirm the file extension matches one of the accepted archive types.
3. Confirm the backend is running locally.
4. Try a different archive to determine whether the problem is file-specific.
5. Avoid extremely large archives if the UI freezes; consider extracting or converting instead.
6. Remember that previewing archive member content is not supported by the inspector.

**Section sources**
- [archive_inspector.js:230-L328](file://frontend/tools/archives/archive_inspector.js#L230-L328)
- [router.py:1-L120](file://backend/tools/archives/router.py#L1-L120)
- [engine.py:201-L360](file://backend/tools/archives/engine.py#L201-L360)

## Usage Examples

### Content Discovery Workflow
Use the inspector to explore unknown archives:
1. Open ToolCEO and navigate to the Archives category.
2. Activate Archive Inspector.
3. Drop or select an archive file.
4. Review the format, file count, folder count, and total sizes.
5. Scan the table to identify important files and their compression methods.
6. Decide whether to extract, convert, or ignore the archive based on the inspection results.

This workflow avoids writing extracted files to disk until you know what is inside.

### File Auditing Workflow
Use the inspector for audit tasks:
- Identify unusually large uncompressed files.
- Locate duplicate-looking paths by reviewing names.
- Check whether sensitive files exist in untrusted archives.
- Record compression ratios to assess whether an archive was properly optimized.
- Note encryption flags to determine whether further security review is needed.

The inspector does not replace a full security scanner, but it provides fast visibility into archive structure.

### Pre-Extraction Analysis Workflow
Before extracting:
1. Inspect the archive to confirm it contains expected files.
2. Check whether the archive is password-protected.
3. Compare compressed and uncompressed sizes to estimate disk usage after extraction.
4. Verify the compression method aligns with expectations.
5. Proceed to Extract or Convert only after confirming the contents.

This reduces accidental extraction of malicious, empty, or unexpectedly large archives.

[No sources needed since this section provides general guidance]

## Conclusion
ToolCEO’s Archive Inspector provides a focused, read-only view of archive contents. It is best suited for quick structural inspection, size estimation, format identification, and early decision-making before extraction or conversion. It does not currently support password-protected inspection, in-app member preview, or built-in search/filtering.

For production-grade large-archive workflows, consider extending the inspector with pagination, streaming progress, client-side filtering, and optionally a lightweight preview pipeline. Until then, the inspector remains a safe and efficient starting point for discovering and auditing archive contents without full extraction.

[No sources needed since this section summarizes without analyzing specific files]