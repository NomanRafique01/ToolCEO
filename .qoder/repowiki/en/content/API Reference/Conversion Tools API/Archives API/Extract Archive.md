# Extract Archive

<cite>
**Referenced Files in This Document**
- [router.py](file://backend/tools/archives/router.py)
- [engine.py](file://backend/tools/archives/engine.py)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
- [main.py](file://backend/main.py)
- [archive_extract.js](file://frontend/tools/archives/archive_extract.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Endpoint Overview](#endpoint-overview)
3. [Request Parameters](#request-parameters)
4. [Response Model](#response-model)
5. [Asynchronous Job Processing](#asynchronous-job-processing)
6. [Extraction Implementation Details](#extraction-implementation-details)
7. [Password Handling and Archive Detection](#password-handling-and-archive-detection)
8. [Progress Semantics](#progress-semantics)
9. [Error Handling and Partial Extraction](#error-handling-and-partial-extraction)
10. [Usage Examples](#usage-examples)
11. [Frontend Integration](#frontend-integration)
12. [Performance and Safety Considerations](#performance-and-safety-considerations)
13. [Troubleshooting Guide](#troubleshooting-guide)
14. [Conclusion](#conclusion)

## Introduction
The `POST /api/archives/extract` endpoint extracts the contents of an uploaded archive asynchronously. It accepts a multipart form containing the archive file and optional extraction settings, immediately returns a job identifier with HTTP 202 Accepted, and exposes progress and results through the shared SSE-based job polling system.

This API is part of ToolCEO’s archive tool family. The FastAPI router mounts the archives routes under `/api`, and the extract operation delegates to an internal engine that primarily uses the installed 7-Zip binary. When 7-Zip is unavailable but the archive is a ZIP file, the backend falls back to Python’s built-in `zipfile` module.

## Endpoint Overview

| Property | Value |
|---|---|
| **HTTP method** | `POST` |
| **Route** | `/api/archives/extract` |
| **Content type** | `multipart/form-data` |
| **Immediate response** | JSON object containing `job_id` |
| **Immediate status code** | `202 Accepted` |
| **Processing model** | Asynchronous background job |
| **Primary backend implementation** | `_run_extract_job` in the archives router, backed by `extract_archive` in the archives engine |
| **Job execution pool** | Shared `ThreadPoolExecutor` configured in `job_executor.py` |

```mermaid
flowchart TD
    Client["Client"] --> Router["FastAPI /archives/extract"]
    Router --> CreateJob["Create job in jobs registry"]
    Router --> Submit["Submit _run_extract_job to ThreadPoolExecutor"]
    Router --> Response["Return 202 { job_id }"]
    Background["_run_extract_job"] --> Engine["extract_archive"]
    Engine --> SevenZip["7-Zip subprocess or zipfile fallback"]
    Engine --> Progress["Update job progress"]
    Engine --> Done["Mark job done with result and metadata"]
```

**Diagram sources**
- [router.py:130-171](file://backend/tools/archives/router.py#L130-L171)
- [engine.py:321-628](file://backend/tools/archives/engine.py#L321-L628)
- [jobs.py:83-109](file://backend/jobs.py#L83-L109)
- [job_executor.py:17-29](file://backend/job_executor.py#L17-L29)

**Section sources**
- [main.py:175-175](file://backend/main.py#L175-L175)
- [router.py:130-171](file://backend/tools/archives/router.py#L130-L171)

## Request Parameters

The endpoint expects a `multipart/form-data` request body.

| Field | Type | Required | Description |
|---|---|---:|---|
| `file` | `UploadFile` | Yes | The archive file to extract. Must not be empty. |
| `output_filename` | String form field | No | Destination name used when the extracted content is returned as bytes. If omitted, the engine derives a safe filename from the original archive or extracted content. |
| `password` | String form field | No | Password for encrypted archives. If provided, it is passed to the underlying extraction tool. |
| `destination_dir` | String form field | No | Absolute filesystem path where files should be extracted directly. When present, the server creates the directory if needed and returns the folder path rather than archive bytes. |

### Parameter Behavior

- `file`:
  - Read completely into memory before background processing begins.
  - Rejected immediately if empty.
  - Enforced against archives larger than 2 GB at the engine layer.
- `output_filename`:
  - Used only when the backend returns extracted content as bytes.
  - For single-file extractions, its basename overrides the detected output name.
  - For multi-file extractions without `destination_dir`, it controls the generated `.zip` package name.
- `password`:
  - Optional string.
  - Sent to 7-Zip using `-p`.
  - An empty password is represented by passing `-p-` so the tool knows no interactive password prompt should be used.
- `destination_dir`:
  - Optional absolute path.
  - Causes direct disk extraction instead of returning bytes.
  - Stored as job metadata so clients can later display the extraction target.
  - The destination directory is created with parent directories allowed.

**Section sources**
- [router.py:130-171](file://backend/tools/archives/router.py#L130-L171)
- [engine.py:321-428](file://backend/tools/archives/engine.py#L321-L428)
- [jobs.py:111-133](file://backend/jobs.py#L111-L133)
- [archive_extract.js:532-552](file://frontend/tools/archives/archive_extract.js#L532-L552)

## Response Model

### Immediate Response

On successful request parsing and job creation, the endpoint returns:

| Field | Type | Description |
|---|---|---|
| `job_id` | String | Unique identifier for the asynchronous extraction job. |

**Status codes:**
- `202 Accepted`: Request accepted and queued for background processing.
- Other HTTP errors may occur if the route itself cannot parse the request (for example, missing required fields).

### Job Result

The actual extraction result is not returned by this endpoint. Clients must poll the job state through the shared progress system. A completed job contains:

| Field | Type | Description |
|---|---|---|
| `state` | String | One of `pending`, `running`, `done`, or `error`. |
| `progress` | Integer | Extraction progress from 0 to 100. |
| `filename` | String | Suggested download filename or extracted folder path. |
| `media_type` | String | MIME-like type indicating the result format. |
| `destination_dir` | String | Set when extraction was directed to a filesystem path. |
| `error` | String | Present when `state` is `error`. |

**Section sources**
- [router.py:130-171](file://backend/tools/archives/router.py#L130-L171)
- [jobs.py:22-41](file://backend/jobs.py#L22-L41)
- [jobs.py:83-109](file://backend/jobs.py#L83-L109)

## Asynchronous Job Processing

### Submission Flow

1. The client sends `multipart/form-data` to `/api/archives/extract`.
2. FastAPI reads the uploaded file.
3. A new job is created in the in-memory job store.
4. If `destination_dir` is provided, it is stored as job metadata.
5. The router submits `_run_extract_job` to the shared `ThreadPoolExecutor`.
6. The HTTP handler returns `{"job_id": "<uuid>"}` with status `202 Accepted`.
7. The client polls the job via the SSE progress endpoint.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant FastAPI as "FastAPI /archives/extract"
    participant Jobs as "Job Store"
    participant Executor as "ThreadPoolExecutor"
    participant Worker as "_run_extract_job"
    participant Engine as "extract_archive"

    Client->>FastAPI: POST multipart/form-data
    FastAPI->>Jobs: create_job()
    alt destination_dir provided
        FastAPI->>Jobs: set_job_metadata(destination_dir)
    end
    FastAPI->>Executor: submit(_run_extract_job, ...)
    FastAPI-->>Client: 202 {"job_id"}
    Executor->>Worker: Run in background thread
    Worker->>Engine: extract_archive(...)
    Engine->>Jobs: set_progress(...)
    Engine->>Jobs: set_done(...)
```

**Diagram sources**
- [router.py:130-171](file://backend/tools/archives/router.py#L130-L171)
- [job_executor.py:17-29](file://backend/job_executor.py#L17-L29)
- [jobs.py:83-109](file://backend/jobs.py#L83-L109)

### Worker Function

`_run_extract_job` performs these steps:

1. Sets initial progress to `5%`.
2. Retrieves the job record.
3. Stores `destination_dir` in job metadata when present.
4. Calls `extract_archive` with archive bytes, original filename, output filename, password, progress callback, cancellation event, and destination directory.
5. Checks cancellation after extraction completes.
6. Advances progress toward completion.
7. Marks the job as done with result bytes, filename, and media type.
8. Re-stores `destination_dir` in metadata when present.
9. Converts exceptions into job error states.

```mermaid
flowchart TD
    Start["_run_extract_job entry"] --> Set5["Set progress to 5%"]
    Set5 --> GetJob["Get job record"]
    GetJob --> Metadata{"destination_dir provided?"}
    Metadata -->|Yes| SaveDir["Save destination_dir as job metadata"]
    Metadata -->|No| CallExtract["Call extract_archive"]
    SaveDir --> CallExtract
    CallExtract --> CancelCheck{"Job cancelled?"}
    CancelCheck -->|Yes| ReturnEarly["Return early"]
    CancelCheck -->|No| Advance["Advance progress to near completion"]
    Advance --> MarkDone["Mark job done"]
    MarkDone --> ReStoreDir{"destination_dir provided?"}
    ReStoreDir -->|Yes| FinalMetadata["Re-store destination_dir"]
    ReStoreDir -->|No| End["Exit worker"]
    FinalMetadata --> End
```

**Diagram sources**
- [router.py:44-88](file://backend/tools/archives/router.py#L44-L88)
- [jobs.py:135-145](file://backend/jobs.py#L135-L145)

**Section sources**
- [router.py:44-88](file://backend/tools/archives/router.py#L44-L88)
- [job_executor.py:17-29](file://backend/job_executor.py#L17-L29)

## Extraction Implementation Details

### Direct Disk Extraction

When `destination_dir` is provided, the engine:

1. Resolves the destination path.
2. Creates parent directories if needed.
3. Writes the uploaded archive into a temporary directory.
4. Invokes 7-Zip with the `-o{destination_dir}` option.
5. Handles partial extraction warnings.
6. Detects and unwraps a nested single `.tar` archive.
7. Performs a path traversal security check.
8. Returns empty bytes, the destination directory path, and `inode/directory` as the media type.

This mode does not return file bytes over the network. Instead, the frontend can open the resulting directory through the desktop integration layer.

### In-Memory Extraction

When `destination_dir` is absent, the engine:

1. Writes the archive to a temporary directory.
2. Extracts into a sibling `extracted` subdirectory.
3. Passes the password through 7-Zip.
4. Handles partial extraction warnings.
5. Unwraps a nested single `.tar` archive.
6. Validates extracted paths against the extraction root.
7. Returns either:
   - A single extracted file as raw bytes with `application/octet-stream`.
   - All extracted files packaged into a `.zip` archive with `application/zip`.

### ZIP Fallback Without 7-Zip

If 7-Zip is not found but the archive ends with `.zip`, the engine uses Python’s standard library `zipfile`:

- Supports password protection.
- Can extract directly to `destination_dir`.
- Can return a single extracted file as bytes.
- Can return the original archive bytes when multiple files are present.

This fallback avoids requiring the external Media Module for simple ZIP handling.

```mermaid
flowchart TD
    Entry["extract_archive called"] --> Validate["Validate non-empty and size limit"]
    Validate --> Has7z{"7-Zip available?"}
    Has7z -->|No| IsZip{"Archive is .zip?"}
    IsZip -->|No| Error7z["Raise missing 7-Zip error"]
    IsZip -->|Yes| ZipFallback["Use Python zipfile fallback"]
    Has7z -->|Yes| DestProvided{"destination_dir provided?"}
    DestProvided -->|Yes| DirectExtract["Extract directly to destination_dir"]
    DestProvided -->|No| TempExtract["Extract into temp directory"]
    DirectExtract --> NestedTar["Detect nested .tar"]
    TempExtract --> NestedTar
    NestedTar --> Security["Path traversal validation"]
    Security --> SingleFile{"Exactly one file?"}
    SingleFile -->|Yes| ReturnSingle["Return single file bytes"]
    SingleFile -->|No| PackageZip["Package into ZIP"]
    PackageZip --> ReturnZip["Return ZIP bytes"]
```

**Diagram sources**
- [engine.py:321-628](file://backend/tools/archives/engine.py#L321-L628)

**Section sources**
- [engine.py:321-628](file://backend/tools/archives/engine.py#L321-L628)

## Password Handling and Archive Detection

### Password Validation

The endpoint does not perform strict server-side password validation beyond what the underlying tools report:

- Empty or missing passwords are handled by passing `-p-` to 7-Zip.
- Provided passwords are passed directly as `-p{password}`.
- Incorrect passwords trigger a `ValueError` with a message indicating the wrong or missing password.
- The ZIP fallback sets the password on the `ZipFile` instance before reading entries.

```mermaid
flowchart TD
    Input["Password provided?"] --> Decision{"Password present?"}
    Decision -->|No| PassDashP["Pass -p- to 7-Zip"]
    Decision -->|Yes| PassPassword["Pass -p{password} to 7-Zip"]
    PassDashP --> RunTool["Run extraction tool"]
    PassPassword --> RunTool
    RunTool --> WrongPassword{"Wrong password reported?"}
    WrongPassword -->|Yes| RaiseError["Raise ValueError"]
    WrongPassword -->|No| Continue["Continue extraction"]
```

**Diagram sources**
- [engine.py:386-428](file://backend/tools/archives/engine.py#L386-L428)
- [engine.py:444-468](file://backend/tools/archives/engine.py#L444-L468)

### Archive Format Detection

The archive format is determined primarily by the original filename suffix and then by the chosen extraction path:

- The engine resolves a safe base name from the uploaded file.
- ZIP extraction has explicit handling for `.zip` files.
- Nested tar detection looks for a single `.tar` file inside the extracted output.
- Supported creation formats are defined centrally, while extraction relies on 7-Zip capabilities.
- Unsupported or damaged archives raise descriptive errors.

Supported creation formats include ZIP, TAR, 7Z, compressed TAR variants, WIM, ISO, and RAR. Extraction supports formats readable by the installed 7-Zip binary.

**Section sources**
- [engine.py:21-41](file://backend/tools/archives/engine.py#L21-L41)
- [engine.py:321-345](file://backend/tools/archives/engine.py#L321-L345)
- [engine.py:428-504](file://backend/tools/archives/engine.py#L428-L504)

## Progress Semantics

Progress values are mapped through the job store and exposed to clients via SSE.

### Key Milestones

| Stage | Progress | Meaning |
|---|---:|---|
| Worker start | `5%` | Job has begun executing. |
| 7-Zip progress | `5%–85%` or `5%–80%` | Driven by 7-Zip percentage output. |
| Post-extraction work | `88%` | After 7-Zip finishes and nested tar handling begins. |
| Nested tar extraction | `88%–96%` | Additional progress added for unwrapping a nested tarball. |
| Path traversal check | `99%` | Security validation of extracted paths. |
| Completion | `100%` | Job marked done. |
| Directory extraction finalization | Up to `98%` before final metadata write | Before storing destination directory metadata again. |

### Progress Source

7-Zip progress is parsed from its console output using a regular expression that matches integer percentages. A background reader thread drains stdout so cancellation remains responsive even when the main process waits for the subprocess.

A background job monitor also gently increments visible progress between `0%` and `94%` for long native phases that do not emit granular milestones.

```mermaid
flowchart TD
    Start["Job starts"] --> Five["Set progress to 5%"]
    Five --> SevenZip["7-Zip runs"]
    SevenZip --> Parse["Parse percentage from stdout"]
    Parse --> Clamp["Clamp to 1%–99%"]
    Clamp --> Update["Update job progress"]
    Update --> NearDone["Near completion: 88%, 96%, 99%"]
    NearDone --> Complete["Set progress to 100%"]
```

**Diagram sources**
- [engine.py:74-118](file://backend/tools/archives/engine.py#L74-L118)
- [engine.py:321-628](file://backend/tools/archives/engine.py#L321-L628)
- [jobs.py:43-77](file://backend/jobs.py#L43-L77)

**Section sources**
- [engine.py:74-118](file://backend/tools/archives/engine.py#L74-L118)
- [jobs.py:43-77](file://backend/jobs.py#L43-L77)

## Error Handling and Partial Extraction

### Normal Errors

| Condition | Backend Behavior |
|---|---|
| Empty upload | Raises `ValueError("Selected archive file is empty.")`. |
| Archive exceeds 2 GB | Raises `ValueError` with a size-limit message. |
| Missing 7-Zip and non-ZIP archive | Raises `RuntimeError` instructing installation of the Media Module. |
| Wrong password | Raises `ValueError` describing incorrect or missing password. |
| Cannot open archive | Raises `ValueError` describing damaged or unsupported archive. |
| Unsafe path traversal | Raises `ValueError` describing a security violation. |
| Empty extraction result | Raises `RuntimeError` describing empty archive or missing extracted files. |
| Failed ZIP packaging | Raises `RuntimeError` describing failed packaging. |

### Partial Extraction

7-Zip may exit with code `2` even when some files were successfully extracted. This commonly occurs with complex images such as DMG or ISO files where 7-Zip cannot parse every internal structure.

The engine raises a special `_PartialExtractionWarning` for exit codes greater than or equal to `2`. The caller then checks whether any files exist in the extraction target:

- If no files exist, it raises a user-facing `RuntimeError` indicating that no content could be extracted.
- If files exist, extraction continues as successful.

```mermaid
flowchart TD
    ExitCode["7-Zip exit code"] --> Zero{"Exit code 0?"}
    Zero -->|Yes| Success["Treat as success"]
    Zero -->|No| CheckMsg["Inspect stderr/stdout messages"]
    CheckMsg --> WrongPwd{"Wrong password?"}
    WrongPwd -->|Yes| PwdError["Raise ValueError"]
    WrongPwd -->|No| CantOpen{"Cannot open as archive?"}
    CantOpen -->|Yes| OpenError["Raise ValueError"]
    CantOpen -->|No| BadCode{"Exit code >= 2?"}
    BadCode -->|No| Warning["Treat warning-level failure"]
    BadCode -->|Yes| PartialWarn["Raise _PartialExtractionWarning"]
    PartialWarn --> CheckFiles{"Any files extracted?"}
    CheckFiles -->|No| FailError["Raise RuntimeError about no extracted content"]
    CheckFiles -->|Yes| Continue["Continue as partial success"]
```

**Diagram sources**
- [engine.py:74-118](file://backend/tools/archives/engine.py#L74-L118)
- [engine.py:386-428](file://backend/tools/archives/engine.py#L386-L428)

**Section sources**
- [engine.py:74-118](file://backend/tools/archives/engine.py#L74-L118)
- [engine.py:386-428](file://backend/tools/archives/engine.py#L386-L428)

## Usage Examples

### Extract a Password-Protected Archive

Send a multipart form with:

- `file`: the encrypted archive.
- `password`: the archive password.
- Optionally `destination_dir` to extract directly to disk.
- Optionally `output_filename` when extracting to bytes.

Expected behavior:

- Immediate `202 Accepted` with `job_id`.
- On completion, job state becomes `done`.
- With `destination_dir`, the result points to the folder path.
- Without `destination_dir`, the result is either a single file or a ZIP package.

### Specify a Custom Output Location

Send `destination_dir` as an absolute filesystem path. The server will:

- Resolve the path.
- Create parent directories.
- Write the archive into a temporary location.
- Extract files directly into the requested directory.
- Return `inode/directory` as the media type.
- Persist `destination_dir` in job metadata.

The frontend can then offer an “Open Folder” action through desktop integrations.

### Handle Large Archive Extractions

Consider these constraints and behaviors:

- Uploaded archives larger than 2 GB are rejected by the engine.
- Extraction is asynchronous, so large operations should use job polling.
- When extracting to disk, progress updates continue until completion.
- For very large archives, prefer `destination_dir` to avoid transferring potentially large extracted content over the API response channel.
- Cancellation is supported through the shared cancel endpoint; however, cancellation cooperates with the running 7-Zip process.

**Section sources**
- [router.py:130-171](file://backend/tools/archives/router.py#L130-L171)
- [engine.py:321-628](file://backend/tools/archives/engine.py#L321-L628)
- [archive_extract.js:532-640](file://frontend/tools/archives/archive_extract.js#L532-L640)

## Frontend Integration

The frontend archive extract tool prepares and submits the same multipart form used by this API:

1. Displays an inspection preview when possible.
2. Shows a password input when the archive appears encrypted.
3. Prompts for or validates a destination folder.
4. Submits `file`, `destination_dir`, and optionally `password`.
5. Immediately shows a progress UI after receiving `job_id`.
6. Opens an SSE connection to `/api/progress/{job_id}`.
7. Updates the progress bar based on SSE events.
8. On completion, determines the final destination from:
   - `data.destination_dir`,
   - the locally captured destination folder,
   - or `data.filename` when the media type indicates a directory.
9. Renders an extraction-complete card with an “Open Folder” button when applicable.

```mermaid
sequenceDiagram
    participant UI as "Frontend Extract UI"
    participant Server as "/api/archives/extract"
    participant SSE as "/api/progress/{job_id}"

    UI->>Server: POST multipart/form-data
    Server-->>UI: 202 {"job_id"}
    UI->>SSE: Connect EventSource
    SSE-->>UI: progress updates
    SSE-->>UI: done with result metadata
    UI->>UI: Show extraction complete or download
```

**Diagram sources**
- [archive_extract.js:532-640](file://frontend/tools/archives/archive_extract.js#L532-L640)

**Section sources**
- [archive_extract.js:280-640](file://frontend/tools/archives/archive_extract.js#L280-L640)

## Performance and Safety Considerations

### Memory and File Size

- The entire uploaded archive is read into memory before the background job starts.
- Archives exceeding 2 GB are rejected.
- Returning extracted content as bytes transfers the full payload over the API response stream.
- Using `destination_dir` avoids transferring extracted content over the network.

### Concurrency

- The shared `ThreadPoolExecutor` uses a default worker count derived from CPU cores, bounded between 4 and 8.
- The environment variable `TOOLCEO_MAX_PARALLEL_JOBS` can override this limit.
- Long-running extraction jobs may block other jobs because the executor is shared across all tools.

### Security

- Archive member names are validated for unsafe patterns, including null bytes, absolute paths, empty segments, and Windows drive-letter prefixes.
- Extracted paths are validated against the extraction root to prevent path traversal.
- Destination directories are resolved and checked during direct extraction.

### External Process Management

- 7-Zip and RAR processes are launched with non-interactive flags.
- Stdout is drained in a daemon thread to avoid blocking in frozen executables.
- Processes are terminated or killed if they remain alive after cancellation or completion.

**Section sources**
- [engine.py:21-41](file://backend/tools/archives/engine.py#L21-L41)
- [engine.py:74-118](file://backend/tools/archives/engine.py#L74-L118)
- [engine.py:321-628](file://backend/tools/archives/engine.py#L321-L628)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Troubleshooting Guide

| Symptom | Likely Cause | Recommended Action |
|---|---|---|
| Immediate error about empty file | Upload did not contain data. | Verify the client attaches a valid `file` field. |
| Error about 2 GB limit | Archive exceeds maximum size. | Reduce archive size or split before uploading. |
| Missing 7-Zip error for non-ZIP archives | Media Module not installed. | Install the ToolCEO Media Module or use a ZIP archive. |
| Wrong password error | Incorrect or missing password. | Confirm the archive password and retry. |
| Cannot open file as archive | Damaged or unsupported archive. | Verify archive integrity and format. |
| Security violation error | Archive contains unsafe traversal paths. | Reject or sanitize the archive source. |
| Partial extraction warning | 7-Zip exited with code 2. | Check whether expected files were extracted despite warnings. |
| No progress updates | Native tool did not emit percentage output. | Use the background progress monitor; wait for completion. |
| Destination folder not shown after extraction | SSE result lacked `destination_dir`. | Fall back to the locally selected folder or `data.filename`. |

**Section sources**
- [engine.py:321-628](file://backend/tools/archives/engine.py#L321-L628)
- [archive_extract.js:532-640](file://frontend/tools/archives/archive_extract.js#L532-L640)

## Conclusion

`POST /api/archives/extract` provides a robust, asynchronous archive extraction API. It balances convenience and safety by supporting direct filesystem extraction, password-protected archives, nested tar detection, path traversal validation, and partial extraction resilience. Clients should treat the immediate `202 Accepted` response as a job handle and rely on the SSE progress system for real-time feedback and final result delivery.