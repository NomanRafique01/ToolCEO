# Create Archive

<cite>
**Referenced Files in This Document**
- [router.py](file://backend/tools/archives/router.py)
- [engine.py](file://backend/tools/archives/engine.py)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Endpoint Summary](#endpoint-summary)
3. [Request Parameters](#request-parameters)
4. [Asynchronous Job Model](#asynchronous-job-model)
5. [Job Execution Flow](#job-execution-flow)
6. [Progress Tracking](#progress-tracking)
7. [Response Model](#response-model)
8. [Error Handling](#error-handling)
9. [Usage Examples](#usage-examples)
10. [Security Considerations](#security-considerations)
11. [Architecture Overview](#architecture-overview)

## Introduction
The `POST /api/archives/create` endpoint creates an archive from one or more uploaded files. It is a job-based asynchronous endpoint: the HTTP request returns immediately with a `202 Accepted` response containing a `job_id`, while the actual archive creation runs in background threads. Clients poll the job state through the shared job store to observe progress and retrieve the final result.

This endpoint supports multiple archive formats, including ZIP, TAR, 7-ZIP, compressed TAR variants, WIM, ISO, and RAR. It also supports custom relative paths for entries inside the archive and enforces security checks on input paths.

## Endpoint Summary
- **URL:** `/api/archives/create`
- **Method:** `POST`
- **Content-Type:** `multipart/form-data`
- **Purpose:** Create an archive from uploaded files using a specified archive format.
- **Async model:** Returns `202 Accepted` with a `job_id`; completion is checked through the job system.

```mermaid
flowchart TD
    Client["Client"] --> Router["FastAPI router<br/>POST /archives/create"]
    Router --> Validate["Parse multipart form<br/>files, archive_format,<br/>output_filename, relative_paths"]
    Validate --> Items["Materialize file items<br/>(bytes, name)"]
    Items --> JobStore["Create background job"]
    JobStore --> Executor["ThreadPoolExecutor"]
    Executor --> Runner["_run_job"]
    Runner --> Engine["create_archive"]
    Engine --> Output["Archive bytes, filename,<br/>media_type"]
    Runner --> Done["Mark job done"]
```

**Diagram sources**
- [router.py:103-143](file://backend/tools/archives/router.py#L103-L143)
- [router.py:24-52](file://backend/tools/archives/router.py#L24-L52)
- [engine.py:788-848](file://backend/tools/archives/engine.py#L788-L848)
- [jobs.py:87-112](file://backend/jobs.py#L87-L112)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [router.py:103-143](file://backend/tools/archives/router.py#L103-L143)
- [engine.py:788-848](file://backend/tools/archives/engine.py#L788-L848)

## Request Parameters
All parameters are sent as parts of a `multipart/form-data` request.

| Parameter | Required | Type | Default | Description |
|---|---:|---|---|---|
| `files` | Yes | Multiple `UploadFile` | None | One or more files to include in the archive. At least one file is required. |
| `archive_format` | Yes | String | None | The target archive format. Supported values are `zip`, `tar`, `7z`, `tar.gz`, `tar.bz2`, `tar.xz`, `wim`, `iso`, `rar`. |
| `output_filename` | No | String | `archive.{format}` | The suggested download filename. If omitted, it defaults to `archive.` followed by the requested format. |
| `relative_paths` | No | JSON array of strings | Empty list | Custom entry names for each uploaded file. Must be a valid JSON array of strings. Each string maps to the corresponding file index. |

### `files`
- Accepts multiple uploaded files.
- Each file is read into memory as bytes during request processing.
- The order of files matters when `relative_paths` is provided.

### `archive_format`
- Must be one of the supported formats defined internally:
  - `zip`
  - `tar`
  - `7z`
  - `tar.gz`
  - `tar.bz2`
  - `tar.xz`
  - `wim`
  - `iso`
  - `rar`
- Unsupported formats raise a validation error before background execution begins.

### `output_filename`
- Optional user-provided filename.
- If not provided, the server generates a default name using the pattern `archive.{archive_format}`.
- The filename is used as the suggested download name for the completed archive.

### `relative_paths`
- Optional JSON-encoded array of strings.
- Each element corresponds to the file at the same index in the `files` parameter.
- If a path is missing for a given file index, or if it is not a string, the server falls back to:
  - The original upload filename, or
  - A generated name such as `file-{index + 1}`.
- Invalid JSON is treated as an empty list; this does not reject the request.

**Section sources**
- [router.py:103-143](file://backend/tools/archives/router.py#L103-L143)
- [engine.py:21-40](file://backend/tools/archives/engine.py#L21-L40)

## Asynchronous Job Model
The create endpoint uses a background thread executor rather than blocking the request-response cycle.

### Job Lifecycle
1. The FastAPI route parses the multipart form.
2. Uploaded files are materialized as `(bytes, name)` tuples.
3. A new job is created in the in-memory job registry.
4. The job runner `_run_job` is submitted to `job_executor`.
5. The endpoint immediately returns `{"job_id": "<uuid>"}` with status code `202 Accepted`.
6. The client polls the job state to observe progress and completion.

### Thread Pool Size
- The default worker count is derived from the number of CPU cores.
- The configured value is clamped between 4 and 8 workers.
- An environment variable `TOOLCEO_MAX_PARALLEL_JOBS` can override the pool size.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Router as "Router.create"
    participant Jobs as "Job store"
    participant Executor as "ThreadPoolExecutor"
    participant Runner as "_run_job"
    participant Engine as "create_archive"

    Client->>Router: POST /archives/create
    Router->>Jobs: create_job()
    Router->>Executor: submit(_run_job, job_id, items, format, output_name)
    Router-->>Client: 202 {"job_id"}
    Executor->>Runner: Run in background thread
    Runner->>Engine: create_archive(items, format, output_name, progress_cb, cancel_event)
    Engine-->>Runner: result, filename, media_type
    Runner->>Jobs: set_done(result, filename, media_type)
```

**Diagram sources**
- [router.py:103-143](file://backend/tools/archives/router.py#L103-L143)
- [router.py:24-52](file://backend/tools/archives/router.py#L24-L52)
- [jobs.py:87-112](file://backend/jobs.py#L87-L112)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [router.py:103-143](file://backend/tools/archives/router.py#L103-L143)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:87-112](file://backend/jobs.py#L87-L112)

## Job Execution Flow
The internal `_run_job` function orchestrates archive creation and progress reporting.

### Behavior
1. Set initial progress to `5%`.
2. Retrieve the job from the job store.
3. Call `create_archive` with:
   - Materialized file items.
   - Archive format.
   - Output filename.
   - A progress callback that updates the job progress.
   - The job's cancellation event.
4. If the job is cancelled after archive creation, stop without marking it complete.
5. Set progress to `95%`.
6. Mark the job as done with the archive bytes, filename, and media type.
7. Handle exceptions:
   - `ArchiveCancelled` sets the job to cancelled.
   - `ValueError` stores the error message.
   - Other exceptions store a wrapped error message.

```mermaid
flowchart TD
    Start["_run_job(job_id, items, archive_format, output_name)"] --> Progress5["Set progress to 5%"]
    Progress5 --> GetJob["Get job from store"]
    GetJob --> Create["Call create_archive"]
    Create --> CancelCheck{"Job cancelled?"}
    CancelCheck -->|Yes| Exit["Return without completing"]
    CancelCheck -->|No| Progress95["Set progress to 95%"]
    Progress95 --> Done["Set job done with result"]
    Create --> Error{"Exception?"}
    Error -->|ArchiveCancelled| Cancelled["Set job cancelled"]
    Error -->|ValueError| SetValueError["Store error message"]
    Error -->|Other| SetGenericError["Store generic failure message"]
```

**Diagram sources**
- [router.py:24-52](file://backend/tools/archives/router.py#L24-L52)
- [engine.py:788-848](file://backend/tools/archives/engine.py#L788-L848)
- [jobs.py:143-200](file://backend/jobs.py#L143-L200)

**Section sources**
- [router.py:24-52](file://backend/tools/archives/router.py#L24-L52)

## Progress Tracking
Progress is reported through the shared job registry.

| Phase | Progress Value | Meaning |
|---|---:|---|
| Start of `_run_job` | `5%` | Background work has begun. |
| During archive creation | Dynamic | Updated by `create_archive` callbacks. |
| Before completion | `95%` | Archive creation succeeded; result is being finalized. |
| Completed | `100%` | Job state is `done` with result, filename, and media type. |

A background monitor thread keeps visible progress alive for long native subprocess operations by incrementing progress up to `94%` when no newer update arrives.

**Section sources**
- [router.py:24-52](file://backend/tools/archives/router.py#L24-L52)
- [jobs.py:43-86](file://backend/jobs.py#L43-L86)
- [jobs.py:143-200](file://backend/jobs.py#L143-L200)

## Response Model

### Immediate Response
On successful request parsing, the endpoint returns:

| Field | Type | Description |
|---|---|---|
| `job_id` | String | UUID identifying the background job. |

HTTP status code: `202 Accepted`.

### Completion State
The completed job contains:

| Field | Type | Description |
|---|---|---|
| `id` | String | Job identifier. |
| `state` | String | One of `pending`, `running`, `done`, `error`. |
| `progress` | Integer | Current progress from `0` to `100`. |
| `filename` | String | Suggested archive filename. |
| `media_type` | String | MIME type of the resulting archive. |
| `result` | Bytes | Final archive content. |
| `error` | String | Present when `state` is `error`. |

**Section sources**
- [router.py:103-143](file://backend/tools/archives/router.py#L103-L143)
- [jobs.py:24-41](file://backend/jobs.py#L24-L41)
- [jobs.py:114-141](file://backend/jobs.py#L114-L141)

## Error Handling

### Validation Errors
| Condition | Behavior |
|---|---|
| Unsupported `archive_format` | Raises `ValueError`; job state becomes `error`. |
| Invalid `relative_paths` JSON | Treated as an empty list; request continues. |
| Missing or non-string path in `relative_paths` | Falls back to upload filename or generated name. |
| Maximum file limit exceeded | Raises `ValueError` stating the maximum allowed number of files. |

### Runtime Errors
| Condition | Behavior |
|---|---|
| `ArchiveCancelled` | Job state becomes `error` with cancellation message. |
| `ValueError` from engine | Stored as the job error message. |
| Unexpected exception | Stored as a wrapped archive failure message. |

### Cancellation Support
Clients can cancel a running archive job by calling the cancellation endpoint. Internally, the job runner checks the job's cancellation event during archive creation. When cancelled:
- The underlying process is terminated.
- The `ArchiveCancelled` exception is raised.
- The job is marked as cancelled with the message `Operation cancelled.`

```mermaid
flowchart TD
    ClientCancel["Client calls cancel endpoint"] --> StoreCancel["cancel_job(job_id)"]
    StoreCancel --> SetEvent["Set cancel_event"]
    SetEvent --> WorkerCheck["Background worker checks cancel_event"]
    WorkerCheck --> Cancelled["Raise ArchiveCancelled"]
    Cancelled --> JobError["Set job state to error<br/>message: Operation cancelled."]
```

**Diagram sources**
- [router.py:192-200](file://backend/tools/archives/router.py#L192-L200)
- [jobs.py:184-200](file://backend/jobs.py#L184-L200)
- [engine.py:100-176](file://backend/tools/archives/engine.py#L100-L176)

**Section sources**
- [router.py:24-52](file://backend/tools/archives/router.py#L24-L52)
- [router.py:192-200](file://backend/tools/archives/router.py#L192-L200)
- [engine.py:788-848](file://backend/tools/archives/engine.py#L788-L848)
- [jobs.py:184-200](file://backend/jobs.py#L184-L200)

## Usage Examples

### Standard ZIP Archive
Create a standard ZIP archive from multiple files.

**Form fields:**
- `files`: multiple uploaded files.
- `archive_format`: `zip`.
- `output_filename`: optional; defaults to `archive.zip`.

Expected behavior:
- Job starts asynchronously.
- Progress moves from `5%` through dynamic values to `95%`, then `100%`.
- Result is a ZIP archive with the original filenames preserved unless overridden.

### Password-Protected RAR Archive
Create a password-protected RAR archive.

**Form fields:**
- `files`: multiple uploaded files.
- `archive_format`: `rar`.
- `output_filename`: optional; defaults to `archive.rar`.

Notes:
- RAR creation is handled separately from 7-Zip because it uses a different backend tool.
- The job model, progress tracking, and cancellation behavior remain the same.

### Archive with Custom Relative Paths
Create an archive where each file appears under a custom relative path inside the archive.

**Form fields:**
- `files`: multiple uploaded files.
- `archive_format`: any supported format.
- `relative_paths`: JSON array of strings matching the file order.

Example mapping:
- File 0 → `documents/report.pdf`
- File 1 → `images/logo.png`
- File 2 → `notes.txt`

Fallback behavior:
- If `relative_paths` is missing for an index, the server uses the original filename.
- If no filename exists, it generates `file-{index + 1}`.

**Section sources**
- [router.py:103-143](file://backend/tools/archives/router.py#L103-L143)
- [engine.py:21-40](file://backend/tools/archives/engine.py#L21-L40)
- [engine.py:788-848](file://backend/tools/archives/engine.py#L788-L848)

## Security Considerations

### Path Validation
Input paths passed through `relative_paths` are normalized and validated before being placed into an archive.

Validation rules:
- Empty paths are rejected.
- Null bytes are rejected.
- Absolute paths starting with `/` are rejected.
- Path components containing empty segments, `.`, or `..` are rejected.
- Windows drive-like prefixes such as `C:` are rejected.

These checks prevent directory traversal and unsafe archive entry names.

### Maximum File Limit
There is a hard limit of `5000` files per archive creation operation. Exceeding this limit raises a `ValueError` indicating that too many files were supplied.

### Total Size Consideration
The implementation also defines a total byte limit constant for archive-related operations. While the create endpoint materializes all uploaded files into memory, clients should still respect reasonable limits to avoid excessive memory consumption.

### Recommended Client-Side Validation
Before uploading:
- Validate `archive_format` against the supported set.
- Ensure `relative_paths` is a JSON array of strings.
- Ensure the number of `relative_paths` entries matches the number of uploaded files.
- Enforce a client-side file count limit below `5000` to provide earlier feedback.
- Avoid sending excessively large files unless the backend configuration permits it.

**Section sources**
- [engine.py:53-67](file://backend/tools/archives/engine.py#L53-L67)
- [engine.py:36-37](file://backend/tools/archives/engine.py#L36-L37)
- [engine.py:804-805](file://backend/tools/archives/engine.py#L804-L805)

## Architecture Overview

```mermaid
graph TB
    subgraph "API Layer"
        FastAPI["FastAPI Router<br/>/archives/create"]
    end

    subgraph "Job System"
        JobStore["In-Memory Job Registry<br/>jobs.py"]
        Executor["ThreadPoolExecutor<br/>job_executor.py"]
    end

    subgraph "Archive Engine"
        RouterRunner["_run_job<br/>router.py"]
        Engine["create_archive<br/>engine.py"]
        SevenZip["7-Zip / External Tools"]
    end

    FastAPI --> JobStore
    FastAPI --> Executor
    Executor --> RouterRunner
    RouterRunner --> Engine
    Engine --> SevenZip
    Engine --> JobStore
```

**Diagram sources**
- [router.py:103-143](file://backend/tools/archives/router.py#L103-L143)
- [router.py:24-52](file://backend/tools/archives/router.py#L24-L52)
- [engine.py:788-848](file://backend/tools/archives/engine.py#L788-L848)
- [jobs.py:24-41](file://backend/jobs.py#L24-L41)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)