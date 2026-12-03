# Archives API

<cite>
**Referenced Files in This Document**
- [router.py](file://backend/tools/archives/router.py)
- [engine.py](file://backend/tools/archives/engine.py)
- [archives.js](file://frontend/scripts/archives.js)
- [archive_create.js](file://frontend/tools/archives/archive_create.js)
- [archive_extract.js](file://frontend/tools/archives/archive_extract.js)
- [archive_inspector.js](file://frontend/tools/archives/archive_inspector.js)
- [archive_convert.js](file://frontend/tools/archives/archive_convert.js)
- [archive_protect.js](file://frontend/tools/archives/archive_protect.js)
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
ToolCEO’s Archives API provides a complete backend surface for archive creation, extraction, inspection, conversion, splitting, merging, and password protection operations. It is implemented as a FastAPI router under `backend/tools/archives/router.py` and delegates heavy work to `backend/tools/archives/engine.py`, which wraps the local 7-Zip binary and optional RAR engine. Frontend tools under `frontend/tools/archives/` implement the user interfaces for Create, Extract, Inspector, Convert, and Protect/Unlock workflows and communicate with the backend through multipart file uploads and background job polling via an SSE progress endpoint.

The primary endpoints documented here are:
- `POST /api/archives/create`
- `POST /api/archives/extract`
- `GET /api/archives/inspect` (implemented as `POST /api/archives/inspect`)
- `POST /api/archives/cancel/{job_id}`
- Dynamic conversion routes under `POST /api/archives/convert/<source>-to-<target>`
- Supporting utility endpoints: split, merge, protect, unlock, duplicate scanning, and duplicate rebinding.

## Project Structure
The archives feature spans backend routers, engine logic, and multiple frontend tool modules:

```mermaid
graph TB
    subgraph "Frontend"
        FE_Create["archive_create.js"]
        FE_Extract["archive_extract.js"]
        FE_Inspector["archive_inspector.js"]
        FE_Convert["archive_convert.js"]
        FE_Protect["archive_protect.js"]
        FE_Archives["archives.js"]
    end

    subgraph "Backend"
        Router["router.py"]
        Engine["engine.py"]
        JobStore["jobs.py / job_executor.py"]
        PlatformTools["platform_tools.py"]
    end

    subgraph "External Tools"
        SevenZip["7-Zip CLI"]
        RarExe["rar.exe"]
        Pycdlib["pycdlib"]
    end

    FE_Create --> Router
    FE_Extract --> Router
    FE_Inspector --> Router
    FE_Convert --> Router
    FE_Protect --> Router
    FE_Archives --> FE_Convert

    Router --> Engine
    Engine --> SevenZip
    Engine --> RarExe
    Engine --> Pycdlib
    Router --> JobStore
    Engine --> PlatformTools
```

**Diagram sources**
- [router.py:1-40](file://backend/tools/archives/router.py#L1-L40)
- [engine.py:1-60](file://backend/tools/archives/engine.py#L1-L60)
- [archive_create.js:1-60](file://frontend/tools/archives/archive_create.js#L1-L60)
- [archive_extract.js:1-60](file://frontend/tools/archives/archive_extract.js#L1-L60)
- [archive_inspector.js:1-40](file://frontend/tools/archives/archive_inspector.js#L1-L40)
- [archive_convert.js:1-40](file://frontend/tools/archives/archive_convert.js#L1-L40)
- [archive_protect.js:1-40](file://frontend/tools/archives/archive_protect.js#L1-L40)
- [archives.js:1-40](file://frontend/scripts/archives.js#L1-L40)

**Section sources**
- [router.py:1-40](file://backend/tools/archives/router.py#L1-L40)
- [engine.py:1-60](file://backend/tools/archives/engine.py#L1-L60)
- [archive_create.js:1-60](file://frontend/tools/archives/archive_create.js#L1-L60)
- [archive_extract.js:1-60](file://frontend/tools/archives/archive_extract.js#L1-L60)
- [archive_inspector.js:1-40](file://frontend/tools/archives/archive_inspector.js#L1-L40)
- [archive_convert.js:1-40](file://frontend/tools/archives/archive_convert.js#L1-L40)
- [archive_protect.js:1-40](file://frontend/tools/archives/archive_protect.js#L1-L40)
- [archives.js:1-40](file://frontend/scripts/archives.js#L1-L40)

## Core Components
- **Archive Router**: Defines FastAPI endpoints for create, extract, inspect, cancel, convert, split, merge, protect, unlock, duplicate scan, and duplicate rebind. It coordinates background jobs and error mapping.
- **Archive Engine**: Implements format metadata, 7-Zip/RAR process execution, safe path handling, archive creation, extraction, inspection, conversion, splitting, merging, protection, unlocking, ISO creation, and RAR-specific packaging.
- **Frontend Tools**: Provide drop-zone UIs, thumbnails, settings panels, background job state synchronization, SSE progress handling, and download or directory-open completion flows.

Key responsibilities by module:
| Module | Responsibility |
|---|---|
| `router.py` | HTTP contract, job lifecycle, parameter parsing, dynamic route registration, error wrapping |
| `engine.py` | Archive algorithm implementation, subprocess orchestration, security validation, media type/suffix resolution |
| `archive_create.js` | File/folder selection, relative path mapping, format selection, upload, background job UI |
| `archive_extract.js` | Archive inspection preview, destination folder picker, extraction job, nested TAR handling, OS folder open |
| `archive_inspector.js` | Read-only tree display with per-entry size, packed size, method, encryption badge |
| `archive_convert.js` | Source/target pair routing, conversion job submission, SSE progress, download presentation |
| `archive_protect.js` | Password strength UI, protect/unlock modes, AES-256 header encryption toggle, backend submission |

**Section sources**
- [router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [engine.py:1-120](file://backend/tools/archives/engine.py#L1-L120)
- [archive_create.js:1-120](file://frontend/tools/archives/archive_create.js#L1-L120)
- [archive_extract.js:1-120](file://frontend/tools/archives/archive_extract.js#L1-L120)
- [archive_inspector.js:1-120](file://frontend/tools/archives/archive_inspector.js#L1-L120)
- [archive_convert.js:1-120](file://frontend/tools/archives/archive_convert.js#L1-L120)
- [archive_protect.js:1-120](file://frontend/tools/archives/archive_protect.js#L1-L120)

## Architecture Overview
The Archives API follows a layered request-to-job architecture:

```mermaid
sequenceDiagram
    participant Client as "Frontend Tool"
    participant Router as "FastAPI Router"
    participant JobStore as "Job Store"
    participant Executor as "Background Executor"
    participant Engine as "Archive Engine"
    participant External as "7-Zip / RAR / pycdlib"

    Client->>Router: "multipart POST /api/archives/*"
    Router->>JobStore: "create_job()"
    Router->>Executor: "submit(run_job_fn)"
    Executor->>Engine: "execute operation"
    Engine->>External: "invoke CLI/library"
    External-->>Engine: "stdout/stderr/status"
    Engine-->>Executor: "result bytes + filename + media_type"
    Executor->>JobStore: "set_progress/set_done"
    Client->>Client: "poll /api/progress/{job_id}"
    JobStore-->>Client: "{state, progress, filename, error}"
```

**Diagram sources**
- [router.py:41-120](file://backend/tools/archives/router.py#L41-L120)
- [router.py:201-260](file://backend/tools/archives/router.py#L201-L260)
- [engine.py:200-360](file://backend/tools/archives/engine.py#L200-L360)

## Detailed Component Analysis

### Create Archive Endpoint
`POST /api/archives/create` creates an archive from one or more uploaded files and optionally maps each file to a relative path inside the archive.

| Field | Type | Required | Description |
|---|---|---:|---|
| `files` | Multipart file list | Yes | One or more files to include in the archive. |
| `archive_format` | Form string | Yes | Target archive format identifier such as `zip`, `tar`, `7z`, `rar`, `tar.gz`, `tar.bz2`, `tar.xz`, `wim`, or `iso`. |
| `output_filename` | Form string | No | Optional output filename; defaults to `archive.<format>`. |
| `relative_paths` | Form JSON array string | No | Array of relative paths corresponding by index to `files`; missing entries fall back to the original filename or a generated name. |

Behavior:
- The server reads all uploaded files into memory and pairs them with sanitized relative paths.
- A background job is created and submitted to `_run_job`, which calls `create_archive`.
- Progress is updated at 5%, during compression, and near completion.
- Cancellation raises `ArchiveCancelled`, which sets the job to cancelled rather than failed.
- Validation errors map to job errors; unexpected exceptions are wrapped.

Request schema example:
```http
POST /api/archives/create
Content-Type: multipart/form-data

files: <binary>
files: <binary>
archive_format: zip
output_filename: documents.zip
relative_paths: ["docs/readme.txt","images/logo.png"]
```

Response:
```json
{
  "job_id": "<string>"
}
```

Status codes:
- `202 Accepted`: Background job accepted.
- Other status codes are not returned directly by this endpoint; errors are delivered through the job store.

Supported formats come from `SUPPORTED_FORMATS` and include ZIP, TAR, 7Z, TAR.GZ, TAR.BZ2, TAR.XZ, WIM, ISO, and RAR. ZIP and non-7-Zip engines have special handling: ZIP can be created with Python’s `zipfile` when 7-Zip is unavailable, ISO uses `pycdlib`, and RAR uses `rar.exe`.

Security considerations:
- Relative paths are normalized and validated through `_safe_member_name`.
- Empty paths, absolute paths, null bytes, parent-directory traversal, and Windows drive-like segments are rejected.
- Duplicate member names raise a validation error.

Performance characteristics:
- Maximum 5,000 files per archive.
- Total input size limited to 2 GB.
- Compression uses 7-Zip by default; ZIP fallback uses `ZIP_DEFLATED` with level mapping.

**Section sources**
- [router.py:41-120](file://backend/tools/archives/router.py#L41-L120)
- [engine.py:200-260](file://backend/tools/archives/engine.py#L200-L260)
- [engine.py:1050-1200](file://backend/tools/archives/engine.py#L1050-L1200)
- [archive_create.js:1-120](file://frontend/tools/archives/archive_create.js#L1-L120)

### Extract Archive Endpoint
`POST /api/archives/extract` extracts an archive into either a temporary ZIP payload or a selected destination directory.

| Field | Type | Required | Description |
|---|---|---:|---|
| `file` | Multipart file | Yes | Archive file to extract. |
| `output_filename` | Form string | No | Desired output filename when extracting to a downloadable ZIP. |
| `password` | Form string | No | Optional password for encrypted archives. |
| `destination_dir` | Form string | No | Optional native OS directory path where contents should be extracted directly. |

Behavior:
- If `destination_dir` is provided, the archive is extracted directly into that directory using 7-Zip’s `-o` option.
- For ZIP archives without 7-Zip available, Python’s `zipfile` performs extraction.
- After extraction, the engine checks for a single nested `.tar` and recursively extracts it.
- Path traversal validation ensures no extracted file escapes the destination directory.
- If no destination is selected, the result is either a single extracted file or a packaged ZIP containing the extracted contents.
- Extraction stores the destination directory in job metadata when present.

Request schema example:
```http
POST /api/archives/extract
Content-Type: multipart/form-data

file: <binary>
password: secret123
destination_dir: /Users/user/Documents/Exported
```

Response:
```json
{
  "job_id": "<string>"
}
```

Nested archive handling:
- Single nested `.tar` files produced by compressed tar archives are automatically unwrapped.
- Destination-based extraction also unwraps nested tarballs after initial extraction.

Security considerations:
- Output directory traversal is explicitly checked.
- Empty archives and unsupported archives produce clear error messages.
- Partial extraction warnings are treated carefully; success requires actual output content.

**Section sources**
- [router.py:121-200](file://backend/tools/archives/router.py#L121-L200)
- [engine.py:360-547](file://backend/tools/archives/engine.py#L360-L547)
- [archive_extract.js:1-120](file://frontend/tools/archives/archive_extract.js#L1-L120)

### Inspect Archive Endpoints
There are two related read-only inspection endpoints:

| Endpoint | Method | Purpose |
|---|---:|---|
| `/api/archives/extract/info` | `POST` | Lightweight inspection used by the Extract tool before extraction. |
| `/api/archives/inspect` | `POST` | Full inspection used by the Archive Inspector tool. |

Both accept:
| Field | Type | Required | Description |
|---|---|---:|---|
| `file` | Multipart file | Yes | Archive to inspect. |
| `password` | Form string | No | Optional password for encrypted archives. |

Successful response fields:
| Field | Type | Description |
|---|---|---|
| `file_count` | Integer | Number of file entries. |
| `folder_count` | Integer | Number of folder entries. |
| `uncompressed_size` | Integer | Sum of uncompressed file sizes. |
| `compressed_size` | Integer | Sum of packed/compressed sizes. |
| `compression_ratio` | Number | Percentage ratio derived from compressed vs uncompressed totals. |
| `compression_method` | String | Archive-level compression method. |
| `format` | String | Detected archive format. |
| `is_encrypted` | Boolean | Whether the archive appears encrypted. |
| `needs_password` | Boolean | Whether inspection detected a need for a password. |
| `entries` | Array | Up to 200 entry objects describing files and folders. |

Entry object fields:
| Field | Type | Description |
|---|---|---|
| `path` | String | Archive path. |
| `size` | Integer | Uncompressed size. |
| `packed` | Integer | Compressed size. |
| `method` | String | Entry compression method. |
| `is_folder` | Boolean | Whether the entry is a folder. |
| `encrypted` | Boolean | Whether the entry is marked encrypted. |

Error responses:
- `400 Bad Request`: Invalid archive, unsupported format, or value error.
- `500 Internal Server Error`: Unexpected inspection failure.

**Section sources**
- [router.py:121-170](file://backend/tools/archives/router.py#L121-L170)
- [engine.py:200-360](file://backend/tools/archives/engine.py#L200-L360)
- [archive_inspector.js:1-120](file://frontend/tools/archives/archive_inspector.js#L1-L120)

### Cancel Long-Running Operation
`POST /api/archives/cancel/{job_id}` cancels a running archive job.

Request path:
```
/api/archives/cancel/<job_id>
```

Response:
```json
{
  "ok": true
}
```

If the job is not found or cannot be cancelled:
```json
{
  "detail": "Job is not running."
}
```
with status code `409 Conflict`.

Cancellation flow:
- Long-running operations pass a cancel event to the underlying engine functions.
- When cancellation is requested, processes are terminated and `ArchiveCancelled` is raised.
- The job store marks the job as cancelled instead of errored.

**Section sources**
- [router.py:171-185](file://backend/tools/archives/router.py#L171-L185)
- [engine.py:60-120](file://backend/tools/archives/engine.py#L60-L120)

### Dynamic Format Conversion Routes
Conversion endpoints are dynamically generated for supported source/target pairs defined by `CONVERT_PAIRS`. Each pair produces a route:

```
POST /api/archives/convert/<source_ext>-to-<target_fmt>
```

Examples:
- `POST /api/archives/convert/zip-to-7z`
- `POST /api/archives/convert/tar-gz-to-zip`
- `POST /api/archives/convert/rar-to-tar`
- `POST /api/archives/convert/7z-to-rar`

Supported pairs include conversions among:
- `zip`
- `tar`
- `7z`
- `tar.gz`
- `gz`
- `rar`

Request schema:
| Field | Type | Required | Description |
|---|---|---:|---|
| `file` | Multipart file | Yes | Source archive matching the source extension implied by the route. |
| `output_filename` | Form string | No | Optional desired output stem; the correct suffix is appended automatically. |

Response:
```json
{
  "job_id": "<string>"
}
```

Route generation rules:
- Multi-dot extensions like `tar.gz` become `tar-gz` in the URL.
- `_make_convert_route` captures the source extension and target format.
- `_CONVERT_SUFFIX` determines the final output suffix.
- Unsupported pairs raise a value error indicating the unsupported conversion.

Conversion strategy:
1. Detect source extension, normalizing multi-dot extensions.
2. Validate the pair against `CONVERT_PAIRS`.
3. Extract the source archive into a temporary directory.
4. Unwrap a single nested `.tar` if present.
5. Re-pack into the target format:
   - `tar.gz` and `gz` use a two-step tar then gzip process.
   - `rar` uses `rar.exe`.
   - Other formats use 7-Zip type switches.

**Section sources**
- [router.py:201-260](file://backend/tools/archives/router.py#L201-L260)
- [engine.py:900-1040](file://backend/tools/archives/engine.py#L900-L1040)
- [engine.py:1040-1200](file://backend/tools/archives/engine.py#L1040-L1200)
- [archive_convert.js:1-200](file://frontend/tools/archives/archive_convert.js#L1-L200)
- [archive_convert.js:200-417](file://frontend/tools/archives/archive_convert.js#L200-L417)

### Split Archive Endpoint
`POST /api/archives/split` splits an archive into equal-sized volume parts.

| Field | Type | Default | Description |
|---|---|---:|---|
| `file` | Multipart file | Required | Archive to split. |
| `part_size_mb` | Integer | `10` | Size of each part in megabytes. |
| `output_filename` | String | Optional | Output stem used for naming the delivery ZIP. |

Behavior:
- Uses 7-Zip’s volume splitting capability.
- Returns a ZIP file containing all split parts so the frontend receives a single download.
- Validates that the input archive is not empty.

Response:
```json
{
  "job_id": "<string>"
}
```

**Section sources**
- [router.py:261-320](file://backend/tools/archives/router.py#L261-L320)
- [engine.py:547-600](file://backend/tools/archives/engine.py#L547-L600)

### Merge Archive Endpoint
`POST /api/archives/merge` reassembles multi-part archive files into one archive.

| Field | Type | Default | Description |
|---|---|---:|---|
| `files` | Multipart file list | Required | All parts of the split archive. |
| `output_filename` | String | Optional | Output stem; numeric part suffixes and known archive extensions are stripped before naming. |
| `output_format` | String | `zip` | Target archive format; invalid values fall back to `zip`. |

Behavior:
- Parts are sorted by filename to ensure correct ordering.
- The first part is extracted, then the contents are repacked into the requested format.
- If no files are found after merging, a runtime error is raised.

Response:
```json
{
  "job_id": "<string>"
}
```

**Section sources**
- [router.py:321-420](file://backend/tools/archives/router.py#L321-L420)
- [engine.py:600-720](file://backend/tools/archives/engine.py#L600-L720)

### Protect and Unlock Archive Endpoints
Two complementary endpoints manage password protection:

| Endpoint | Method | Purpose |
|---|---:|---|
| `/api/archives/protect` | `POST` | Encrypt an archive with AES-256 and optionally encrypt headers. |
| `/api/archives/unlock` | `POST` | Decrypt an encrypted archive and return an unencrypted version in the same format. |

Protect request fields:
| Field | Type | Default | Description |
|---|---|---:|---|
| `file` | Multipart file | Required | Archive to protect. |
| `password` | String | Required | Password used for AES-256 encryption. |
| `output_format` | String | `zip` | Target format: `zip`, `7z`, or `rar`. |
| `encrypt_header` | Boolean | `false` | Whether to encrypt file headers and names. |
| `output_filename` | String | Optional | Custom output filename. |

Unlock request fields:
| Field | Type | Required | Description |
|---|---|---:|---|
| `file` | Multipart file | Yes | Encrypted archive to unlock. |
| `password` | String | Yes | Current password needed to decrypt. |
| `output_filename` | String | No | Optional output filename. |

Protection behavior:
- ZIP uses AES-256 via 7-Zip.
- 7Z supports optional header encryption controlled by `encrypt_header`.
- RAR always encrypts headers and uses `rar.exe`.
- The source archive is extracted first; if it is already protected, unlocking must be performed before changing the password.

Unlock behavior:
- Extracts with the supplied password.
- Repacks into the same format without a password.
- Returns an unencrypted archive.

Response:
```json
{
  "job_id": "<string>"
}
```

**Section sources**
- [router.py:421-520](file://backend/tools/archives/router.py#L421-L520)
- [engine.py:1200-1626](file://backend/tools/archives/engine.py#L1200-L1626)
- [archive_protect.js:1-200](file://frontend/tools/archives/archive_protect.js#L1-L200)
- [archive_protect.js:200-549](file://frontend/tools/archives/archive_protect.js#L200-L549)

### Additional Utility Endpoints
| Endpoint | Method | Description |
|---|---:|---|
| `/api/archives/duplicates/scan` | `POST` | Scan an archive for duplicate files grouped by SHA-256 hash. |
| `/api/archives/duplicates/rebind` | `POST` | Remove selected duplicate paths and rebuild a clean archive. |

Duplicate scan:
- Accepts a single archive file.
- Returns grouped duplicates based on content hashing.

Duplicate rebind:
- Accepts `delete_paths` as a JSON-formatted array.
- Extracts the archive, removes selected paths, and repacks into an optional output format.
- Supports cancellation and progress reporting.

**Section sources**
- [router.py:421-520](file://backend/tools/archives/router.py#L421-L520)

## Dependency Analysis
The archive system has clear layering and explicit external dependencies:

```mermaid
graph LR
    FE_Create["archive_create.js"] --> Router["router.py"]
    FE_Extract["archive_extract.js"] --> Router
    FE_Inspector["archive_inspector.js"] --> Router
    FE_Convert["archive_convert.js"] --> Router
    FE_Protect["archive_protect.js"] --> Router

    Router --> Engine["engine.py"]
    Router --> Jobs["jobs.py / job_executor.py"]
    Engine --> SevenZip["7-Zip CLI"]
    Engine --> Rar["rar.exe"]
    Engine --> IsoLib["pycdlib"]
    Engine --> Platform["platform_tools.py"]
```

Coupling and cohesion:
- The router depends only on the engine interface and job infrastructure, keeping HTTP concerns separate from archive algorithms.
- The engine encapsulates all archive logic, making it reusable across endpoints.
- Frontend modules depend on specific backend routes but share common progress and job-state patterns.

External dependency risks:
- Missing 7-Zip causes most operations to fail unless ZIP fallback is available.
- RAR operations require `rar.exe`.
- ISO creation requires `pycdlib`.

**Diagram sources**
- [router.py:1-40](file://backend/tools/archives/router.py#L1-L40)
- [engine.py:1-60](file://backend/tools/archives/engine.py#L1-L60)

**Section sources**
- [router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [engine.py:1-120](file://backend/tools/archives/engine.py#L1-L120)

## Performance Considerations
- **File count limit**: Creation rejects more than 5,000 files.
- **Size limit**: Creation and extraction enforce a 2 GB total input limit.
- **Progress polling**: Background jobs report progress incrementally; SSE clients should avoid excessive polling intervals.
- **Compression trade-offs**: Higher compression levels reduce archive size but increase CPU time and extraction latency.
- **Format choice**:
  - ZIP is widely supported and has a Python fallback.
  - 7Z generally offers better compression ratios.
  - TAR.GZ/TAR.BZ2/TAR.XZ add tar wrappers and extra processing steps.
  - RAR requires an external engine and may be slower due to best-compression defaults.
- **Nested archives**: Extraction and conversion unwrap single nested `.tar` files, adding a second pass.
- **Destination extraction**: Direct extraction avoids creating intermediate ZIP payloads but still walks filesystems for security checks.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

Common issues and resolutions:

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Creation fails with “Unsupported archive format” | Invalid `archive_format` value | Use a supported format from `SUPPORTED_FORMATS`. |
| Creation fails with “Select at least one file” | Empty file list | Upload at least one file. |
| Creation fails with “maximum of 5000 files” | Too many files | Reduce the number of files or split the operation. |
| Creation fails with “selected files exceed the 2 GB limit” | Input too large | Split into smaller batches. |
| Extraction returns “incorrect password or password required” | Wrong or missing password | Supply the correct password or remove protection first. |
| Extraction returns “cannot open file as archive” | Damaged or unsupported file | Verify the archive integrity and format. |
| Conversion fails with “unsupported conversion” | Pair not in `CONVERT_PAIRS` | Choose a supported source/target combination. |
| Conversion produces empty output | Extraction or repacking failure | Check source archive validity and engine availability. |
| Splitting fails | Empty input archive | Ensure the source archive contains data. |
| Merging fails | Incomplete or corrupted parts | Resend all parts and verify order. |
| Protection fails with “unsupported protection format” | Invalid `output_format` | Use `zip`, `7z`, or `rar`. |
| Protection fails because source is already protected | Trying to re-encrypt without unlocking | Unlock first, then protect with the new password. |
| 7-Zip unavailable errors | Media Module or 7-Zip not installed | Install the required Media Module and 7-Zip binary. |
| RAR errors | `rar.exe` missing | Install the RAR engine as expected by ToolCEO. |
| ISO creation errors | `pycdlib` missing | Reinstall ToolCEO or restore `pycdlib`. |

Cancellation troubleshooting:
- Use `POST /api/archives/cancel/{job_id}` while the job is running.
- A cancelled job returns a cancelled status rather than an error.
- If the cancel response indicates the job is not running, the operation may have already completed or failed.

**Section sources**
- [router.py:41-120](file://backend/tools/archives/router.py#L41-L120)
- [router.py:171-185](file://backend/tools/archives/router.py#L171-L185)
- [engine.py:60-120](file://backend/tools/archives/engine.py#L60-L120)
- [engine.py:200-360](file://backend/tools/archives/engine.py#L200-L360)
- [engine.py:1040-1200](file://backend/tools/archives/engine.py#L1040-L1200)

## Conclusion
ToolCEO’s Archives API provides a robust, extensible surface for archive management. The router cleanly separates HTTP contracts from archive algorithms, while the engine centralizes format handling, security validation, and external tool orchestration. Clients should treat all write operations as asynchronous background jobs and rely on the progress endpoint for state updates. For secure operations, always validate passwords, prefer strong AES-256 configurations, and consider header encryption for sensitive archives. For performance, choose formats and compression levels appropriate to the workload, respect size and file-count limits, and use destination extraction when working with very large archives.

[No sources needed since this section summarizes without analyzing specific files]