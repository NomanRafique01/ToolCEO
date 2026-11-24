# Inspect Archive

<cite>
**Referenced Files in This Document**
- [router.py](file://backend/tools/archives/router.py)
- [engine.py](file://backend/tools/archives/engine.py)
- [archive_inspector.js](file://frontend/tools/archives/archive_inspector.js)
- [archives.js](file://frontend/scripts/archives.js)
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
This document specifies the archive inspection endpoints and their supporting engine logic. The two read-only endpoints are:

- `GET /api/archives/inspect` — full deep inspection of an archive’s contents, structure, sizes, compression methods, counts, and encryption status.
- `POST /api/archives/extract/info` — basic metadata inspection suitable for preview workflows.

Both endpoints accept a multipart form with a required `file` parameter and an optional `password` parameter. They do not modify the archive; they only analyze its header and index information.

The backend uses the local 7-Zip binary through the Media Module to list archive contents. The frontend’s Archive Inspector tool demonstrates how to present the returned JSON as a file tree, summary statistics, per-entry compression details, and encryption indicators.

## Project Structure
The archive inspection feature spans three main layers:

- **FastAPI router**: declares `/archives/inspect` and `/archives/extract/info`.
- **Engine module**: implements `inspect_archive`, which calls 7-Zip, parses structured output, and returns a unified dictionary.
- **Frontend Archive Inspector**: uploads the selected archive via `FormData`, displays success results, and handles password-required responses.

```mermaid
graph TB
    Client["Browser<br/>Archive Inspector UI"] --> Router["FastAPI Router<br/>/archives/inspect<br/>/archives/extract/info"]
    Router --> Engine["Archive Engine<br/>inspect_archive()"]
    Engine --> SevenZip["7-Zip Binary<br/>list + structured listing"]
    Engine --> TempDir["Temporary Directory"]
    Engine --> Response["JSON Metadata Response"]
    Router --> Response
    Response --> Client
```

**Diagram sources**
- [router.py:105-165](file://backend/tools/archives/router.py#L105-L165)
- [engine.py:201-315](file://backend/tools/archives/engine.py#L201-L315)
- [archive_inspector.js:230-328](file://frontend/tools/archives/archive_inspector.js#L230-L328)

**Section sources**
- [router.py:1-40](file://backend/tools/archives/router.py#L1-L40)
- [engine.py:1-40](file://backend/tools/archives/engine.py#L1-L40)
- [archive_inspector.js:1-60](file://frontend/tools/archives/archive_inspector.js#L1-L60)

## Core Components

### Read-Only Inspection Endpoints
Both endpoints are read-only. They upload an archive into memory, run inspection logic, and return structured metadata without writing extracted files or changing the original archive.

| Endpoint | HTTP Method | Purpose | Multipart Parameters | Return Behavior |
|---|---|---|---|---|
| `/api/archives/inspect` | POST | Full deep inspection used by the Archive Inspector tool | `file` (required, UploadFile), `password` (optional) | Returns comprehensive metadata including file tree, per-entry sizes, methods, totals, format, and encryption flags |
| `/api/archives/extract/info` | POST | Basic metadata inspection for preview purposes | `file` (required, UploadFile), `password` (optional) | Currently delegates to the same `inspect_archive` engine function |

Although both endpoints currently call the same engine function, their intended contracts differ:

- `/api/archives/inspect` is designed for full inspection: complete entry lists, compressed and uncompressed sizes, compression method, total counts, format, and encryption status.
- `/api/archives/extract/info` is documented as basic metadata suitable for preview scenarios. Clients should treat it as potentially less detailed than `/api/archives/inspect`, even if the current implementation returns the same structure.

**Section sources**
- [router.py:105-165](file://backend/tools/archives/router.py#L105-L165)

### Multipart Form Parameters
Both endpoints expect `multipart/form-data`:

| Parameter | Type | Required | Description |
|---|---|---:|---|
| `file` | `UploadFile` | Yes | The archive file to inspect. The filename is used to infer the archive type when needed. |
| `password` | String field | No | Optional password for encrypted archives. If provided, it is passed directly to the underlying 7-Zip listing command. |

The frontend Archive Inspector sends only `file`; it does not send `password`. When the backend detects that an archive requires a password but cannot list its contents, it returns a response indicating that a password is needed.

**Section sources**
- [router.py:105-165](file://backend/tools/archives/router.py#L105-L165)
- [archive_inspector.js:230-328](file://frontend/tools/archives/archive_inspector.js#L230-L328)

### Response Model
The inspection engine returns a JSON object with the following fields:

| Field | Type | Meaning |
|---|---|---|
| `file_count` | Integer | Number of non-folder entries found during inspection. |
| `folder_count` | Integer | Number of folder entries found during inspection. |
| `uncompressed_size` | Integer | Sum of uncompressed sizes for file entries. |
| `compressed_size` | Integer | Sum of packed/compressed sizes for file entries. |
| `compression_ratio` | Float | Percentage saved by compression, computed from total uncompressed and total compressed sizes. |
| `compression_method` | String | Detected archive-level or first-entry compression method. |
| `format` | String | Detected archive type such as ZIP, RAR, 7Z, TAR, WIM, or a fallback derived from the filename suffix. |
| `is_encrypted` | Boolean | Whether any part of the archive appears encrypted. |
| `needs_password` | Boolean | Whether the archive could not be listed because a password is required. |
| `entries` | Array | Up to 200 entry objects describing names, sizes, methods, folder status, and encryption flags. |

Each entry object contains:

| Entry Field | Type | Meaning |
|---|---|---|
| `path` | String | Path inside the archive. |
| `size` | Integer | Uncompressed size for files; zero or absent for folders. |
| `packed` | Integer | Compressed size for files; zero or absent for folders. |
| `method` | String | Per-entry compression method when available. |
| `is_folder` | Boolean | Whether the entry represents a directory. |
| `encrypted` | Boolean | Whether the entry is marked as encrypted. |

The frontend uses these fields to render:

- File count and folder count badges.
- Total uncompressed size.
- Compressed size when available.
- Compression ratio percentage.
- Compression method label.
- Password-protected indicator.
- A table of entries with name, size, packed size, ratio, and method.

**Section sources**
- [engine.py:201-315](file://backend/tools/archives/engine.py#L201-L315)
- [archive_inspector.js:120-328](file://frontend/tools/archives/archive_inspector.js#L120-L328)

## Architecture Overview
The inspection flow is synchronous from the client perspective but delegates work to an external process.

```mermaid
sequenceDiagram
    participant UI as "Archive Inspector UI"
    participant Router as "FastAPI Router"
    participant Engine as "inspect_archive()"
    participant Temp as "Temporary Directory"
    participant SevenZip as "7-Zip Process"
    
    UI->>Router: POST multipart form with file and optional password
    Router->>Router: Read uploaded file bytes
    Router->>Engine: inspect_archive(bytes, filename, password)
    Engine->>Temp: Write archive to temporary directory
    Engine->>SevenZip: Run list command with structured output
    SevenZip-->>Engine: Structured listing text and exit code
    Engine->>Engine: Parse format, counts, sizes, methods, encryption
    Engine-->>Router: Metadata dictionary
    Router-->>UI: JSON response
```

**Diagram sources**
- [router.py:105-165](file://backend/tools/archives/router.py#L105-L165)
- [engine.py:201-315](file://backend/tools/archives/engine.py#L201-L315)

## Detailed Component Analysis

### FastAPI Router Layer
The router defines two inspection routes under the `/archives` prefix:

1. `/archives/extract/info`
   - Reads the uploaded file.
   - Calls `inspect_archive`.
   - Returns the resulting dictionary.
   - Converts `ValueError` to HTTP 400.
   - Converts unexpected exceptions to HTTP 500.

2. `/archives/inspect`
   - Reads the uploaded file.
   - Calls `inspect_archive`.
   - Returns the resulting dictionary.
   - Converts `ValueError` to HTTP 400.
   - Converts unexpected exceptions to HTTP 500.

Both endpoints use `await file.read()` to load the archive into memory before inspection. This makes them appropriate for inspection but not ideal for extremely large archives unless the server has sufficient RAM.

```mermaid
flowchart TD
    Start(["Request Received"]) --> ReadFile["Read multipart file bytes"]
    ReadFile --> CallEngine["Call inspect_archive"]
    CallEngine --> Success{"Inspection succeeded?"}
    Success -->|Yes| ReturnInfo["Return JSON metadata"]
    Success -->|No| ClassifyError["Classify error"]
    ClassifyError --> ValueError["ValueError → 400"]
    ClassifyError --> OtherError["Other exception → 500"]
```

**Diagram sources**
- [router.py:105-165](file://backend/tools/archives/router.py#L105-L165)

**Section sources**
- [router.py:105-165](file://backend/tools/archives/router.py#L105-L165)

### Engine Layer: `inspect_archive`
The engine performs these steps:

1. Locate the 7-Zip executable provided by the Media Module.
2. Create a temporary directory and write the uploaded archive bytes there.
3. Invoke 7-Zip with a listing command that produces structured key-value output.
4. Pass the optional password directly to 7-Zip.
5. Detect encryption based on structured output and error messages.
6. Parse blocks into properties such as path, size, packed size, method, folder flag, and encryption flag.
7. Count files and folders.
8. Accumulate uncompressed and compressed sizes.
9. Compute an overall compression ratio.
10. Return a normalized dictionary.

Important behavior:

- If 7-Zip reports that the file cannot be opened as an archive, the engine raises a `ValueError`.
- If the archive appears encrypted and listing fails, the endpoint returns a minimal response indicating that a password is required rather than raising an error.
- The entry list is limited to 200 entries in the engine.
- The frontend further limits displayed rows to 500 and shows a “more entries” message when needed.

```mermaid
flowchart TD
    Start(["inspect_archive"]) --> Find7zip["Find 7-Zip executable"]
    Find7zip --> TempDir["Write archive to temporary directory"]
    TempDir --> RunList["Run 7-Zip list with structured output"]
    RunList --> ExitCode{"Exit code and output"}
    ExitCode --> Encrypted{"Password required or encrypted?"}
    Encrypted -->|Yes| NeedsPassword["Return needs_password response"]
    Encrypted -->|No| Openable{"Can open as archive?"}
    Openable -->|No| RaiseUnsupported["Raise ValueError"]
    Openable -->|Yes| ParseBlocks["Parse structured blocks"]
    ParseBlocks --> Aggregate["Count files, folders, sizes"]
    Aggregate --> ComputeRatio["Compute compression ratio"]
    ComputeRatio --> LimitEntries["Limit entries to 200"]
    LimitEntries --> ReturnDict["Return metadata dictionary"]
```

**Diagram sources**
- [engine.py:201-315](file://backend/tools/archives/engine.py#L201-L315)

**Section sources**
- [engine.py:201-315](file://backend/tools/archives/engine.py#L201-L315)

### Frontend Archive Inspector
The Archive Inspector tool demonstrates the intended client-side usage:

1. Validate that the selected file has an archive extension.
2. Show a scanning progress indicator.
3. Create a `FormData` object containing only `file`.
4. Send a POST request to `/api/archives/inspect`.
5. On success, parse JSON and render the inspector panel.
6. If the response indicates `needs_password`, show a warning that password-protected inspection is not supported by this UI flow.
7. On network failure or server error, reset the drop zone and display an error.

The UI renders:

- A thumbnail card showing the archive name and size.
- Stat badges for format, file count, folder count, total size, compression ratio, and encryption.
- A table of entries with columns for name, size, packed size, ratio, and method.
- A summary bar with format, total file count, uncompressed size, compressed size, compression percentage, and method.

```mermaid
flowchart TD
    PickFile["User picks archive file"] --> ValidateExt["Validate archive extension"]
    ValidateExt --> Valid{"Valid archive?"}
    Valid -->|No| WarnInvalid["Show invalid format warning"]
    Valid -->|Yes| ShowProgress["Show scan progress"]
    ShowProgress --> FormData["Create FormData with file"]
    FormData --> FetchInspect["POST /api/archives/inspect"]
    FetchInspect --> Ok{"Response OK?"}
    Ok -->|No| ShowError["Display backend error"]
    Ok -->|Yes| ParseJson["Parse JSON response"]
    ParseJson --> NeedsPassword{"needs_password?"}
    NeedsPassword -->|Yes| WarnPassword["Warn that password inspection is unsupported"]
    NeedsPassword -->|No| RenderPanel["Render thumbnail and inspector panel"]
```

**Diagram sources**
- [archive_inspector.js:230-328](file://frontend/tools/archives/archive_inspector.js#L230-L328)

**Section sources**
- [archive_inspector.js:1-60](file://frontend/tools/archives/archive_inspector.js#L1-L60)
- [archive_inspector.js:120-328](file://frontend/tools/archives/archive_inspector.js#L120-L328)

## Dependency Analysis
The inspection feature depends on several internal modules:

- The router imports FastAPI types and the archive engine.
- The engine locates 7-Zip through platform tools and spawns a subprocess.
- The frontend depends on shared progress utilities, notification store, and archive icon helpers.

```mermaid
graph LR
    Router["router.py"] --> Engine["engine.py"]
    Engine --> PlatformTools["platform_tools.py"]
    Engine --> Subprocess["subprocess"]
    Router --> FastAPI["FastAPI"]
    UI["archive_inspector.js"] --> Progress["shared progress"]
    UI --> Notification["notificationStore"]
    UI --> Icon["archiveIcon"]
```

**Diagram sources**
- [router.py:1-20](file://backend/tools/archives/router.py#L1-L20)
- [engine.py:1-40](file://backend/tools/archives/engine.py#L1-L40)
- [archive_inspector.js:1-60](file://frontend/tools/archives/archive_inspector.js#L1-L60)

**Section sources**
- [router.py:1-20](file://backend/tools/archives/router.py#L1-L20)
- [engine.py:1-40](file://backend/tools/archives/engine.py#L1-L40)
- [archive_inspector.js:1-60](file://frontend/tools/archives/archive_inspector.js#L1-L60)

## Performance Considerations
- **Memory usage**: Both endpoints read the entire uploaded archive into memory. Large archives can consume significant RAM on the server.
- **Process overhead**: Each inspection spawns a 7-Zip subprocess. Repeated inspections incur process startup costs.
- **Entry limit**: The engine limits parsed entries to 200. This reduces memory pressure for very large archives, but clients must handle truncated result sets.
- **Frontend rendering limit**: The Archive Inspector limits rendered rows to 500 and shows a more-entries indicator.
- **Encryption detection**: Encryption-related parsing occurs early, so password-required archives may return quickly with minimal content.
- **Supported formats**: Unsupported or corrupted archives raise errors early rather than attempting expensive extraction.

Recommendations for large archives:

- Prefer `/api/archives/extract/info` for lightweight previews when future implementations differentiate the two endpoints.
- Avoid inspecting excessively large archives from untrusted users without rate limiting.
- Consider caching inspection results when the same archive is inspected repeatedly.
- Use pagination at the API level if clients need more than 200 entries.
- Display loading states while 7-Zip processes the archive.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Error Responses

| Symptom | Likely Cause | Backend Behavior | Client Guidance |
|---|---|---|---|
| HTTP 400 with `error` | Unsupported or invalid archive | `ValueError` raised by engine | Inform the user that the file is not a valid archive |
| HTTP 500 with inspection error | Unexpected backend failure | Generic exception handler | Retry once and report a server error if it persists |
| `needs_password: true` | Archive is encrypted and listing failed | Minimal metadata returned | Prompt the user for a password or switch to a workflow that supports password handling |
| Empty or missing entries | Archive has no files or is damaged | Normal response with zero counts | Check whether the archive is empty or corrupted |
| Network error | Backend not reachable | JavaScript catches fetch failure | Verify the backend is running and reachable |

### Handling Corrupted or Unsupported Archives
The engine checks 7-Zip output for phrases indicating that the file cannot be opened as an archive. In those cases, it raises `ValueError`, which the router converts to HTTP 400. Clients should treat this as an invalid archive and avoid retrying without user intervention.

### Handling Password-Protected Archives
When 7-Zip reports encryption or a password requirement, the engine returns a response with `is_encrypted` and `needs_password`. The current Archive Inspector UI does not send a password and warns that password-protected inspection is unsupported. To support protected archives:

1. Add a password input to the UI.
2. Append `password` to the multipart form.
3. Handle the successful inspection response normally.
4. Keep the `needs_password` fallback for cases where the backend cannot determine whether a password is required.

### Parsing the Returned JSON for UI Display
A robust client should:

1. Check `res.ok`.
2. Parse JSON safely.
3. Display `format`, `file_count`, `folder_count`, `uncompressed_size`, `compressed_size`, `compression_ratio`, `compression_method`, and `is_encrypted`.
4. Render up to the available number of entries.
5. Treat missing or zero values gracefully.
6. Show a locked or password-protected indicator when `is_encrypted` is true.
7. Show a warning when `needs_password` is true.

**Section sources**
- [router.py:105-165](file://backend/tools/archives/router.py#L105-L165)
- [engine.py:201-315](file://backend/tools/archives/engine.py#L201-L315)
- [archive_inspector.js:230-328](file://frontend/tools/archives/archive_inspector.js#L230-L328)

## Conclusion
The archive inspection feature provides two read-only endpoints for analyzing archive contents without modification. `/api/archives/inspect` is the full inspection endpoint used by the Archive Inspector UI, while `/api/archives/extract/info` is documented as a basic metadata endpoint suitable for previews. Both share the same current implementation, which relies on 7-Zip structured output to produce a consistent JSON model.

Clients should treat these endpoints as safe, read-only operations focused on metadata and indexing. For production use with large archives, consider memory limits, process reuse, caching, pagination, and explicit password-handling flows. The frontend Archive Inspector demonstrates a practical way to present the returned data as thumbnails, summaries, and a constrained entry table.

[No sources needed since this section summarizes without analyzing specific files]