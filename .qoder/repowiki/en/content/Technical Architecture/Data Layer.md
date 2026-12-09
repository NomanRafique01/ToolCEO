# Data Layer

<cite>
**Referenced Files in This Document**
- [database.js](file://electron/database.js)
- [jobs.py](file://backend/jobs.py)
- [main_backend.py](file://backend/main_backend.py)
- [sse_progress.py](file://backend/routers/sse_progress.py)
- [historyTracker.js](file://frontend/scripts/historyTracker.js)
- [recent.js](file://frontend/scripts/recent.js)
- [mobileJobMirror.js](file://frontend/scripts/mobileJobMirror.js)
- [modules.json](file://modules.json)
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
ToolCEO uses a hybrid persistence strategy:

- **Persistent storage**: SQLite, managed by `electron/database.js`, stores conversion history with WAL mode for concurrent access. It is the durable record of what has been converted, including input/output filenames, formats, sizes, categories, timestamps, and optional error details.
- **Transient state**: Python’s in-memory job registry in `backend/jobs.py` tracks active conversions while they are running. It provides thread-safe job state, progress tracking, cancellation support, and automatic background progress smoothing.
- **Frontend integration**: The Electron main process persists history when files are saved, and the frontend renders recent conversions from that database. Backend SSE endpoints expose live job snapshots to clients.
- **Module metadata**: `modules.json` defines available ToolCEO modules and their installation status; this is the closest representation of module manifest data in the repository.

This document explains the schema, data models, lifecycle, access patterns, caching behavior, memory considerations, and how persistent records relate to transient jobs.

## Project Structure
The data layer spans three runtime boundaries:

| Boundary | Responsibility | Key Files |
|---|---|---|
| Electron main process | Initializes SQLite, writes conversion history, deletes or clears records | `electron/database.js` |
| Python backend | Manages in-memory job registry, exposes progress via SSE, serves as the API server | `backend/jobs.py`, `backend/routers/sse_progress.py`, `backend/main_backend.py` |
| Frontend | Builds conversion metadata, displays history, mirrors mobile session state | `frontend/scripts/historyTracker.js`, `frontend/scripts/recent.js`, `frontend/scripts/mobileJobMirror.js` |
| Module configuration | Declares installed/available modules | `modules.json` |

```mermaid
graph TB
  FE["Frontend<br/>historyTracker.js<br/>recent.js"]
  EP["Electron Main Process<br/>IPC + history persistence"]
  DB["SQLite Database<br/>toolceo_history.db"]
  BE["Python Backend<br/>SSE progress API"]
  JR["Job Registry<br/>in-memory Job objects"]
  MM["Module Manifest<br/>modules.json"]

  FE --> EP
  EP --> DB
  FE --> BE
  BE --> JR
  MM --> FE
```

**Diagram sources**
- [database.js:1-172](file://electron/database.js#L1-L172)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [sse_progress.py:18-96](file://backend/routers/sse_progress.py#L18-L96)
- [historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)
- [recent.js:1-80](file://frontend/scripts/recent.js#L1-L80)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)
- [modules.json:1-29](file://modules.json#L1-L29)

**Section sources**
- [database.js:1-172](file://electron/database.js#L1-L172)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [sse_progress.py:18-96](file://backend/routers/sse_progress.py#L18-L96)
- [historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)
- [recent.js:1-80](file://frontend/scripts/recent.js#L1-L80)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)
- [modules.json:1-29](file://modules.json#L1-L29)

## Core Components
### Persistent Conversion History
- **Database file**: Located under the application user data directory as `toolceo_history.db`.
- **WAL mode**: Enabled for better concurrency between reads and writes.
- **Schema table**: `conversions`
  - `id`: auto-increment primary key.
  - `original_filename`: source file name.
  - `input_format`: normalized source extension.
  - `output_filename`: target file name.
  - `output_format`: normalized output extension.
  - `output_path`: filesystem path where the result was saved.
  - `file_size_bytes`: optional rounded size in bytes.
  - `category`: classification such as document, image, audio, video, ebook, archive, or data.
  - `converted_at`: timestamp, defaulting to current time.
  - `status`: usually `success`; can reflect failure state.
  - `error_message`: optional error description.
- **Index**: `idx_conversions_converted_at` on `converted_at DESC` optimizes recent-history queries.
- **Operations**:
  - Initialize database and ensure tables exist.
  - Insert conversion records.
  - Read all conversions ordered by recency.
  - Delete a single record.
  - Clear all records and reset sequence counters.
  - Close the connection.
  - Delete the database file along with WAL and shared-memory files.

**Section sources**
- [database.js:12-52](file://electron/database.js#L12-L52)
- [database.js:54-103](file://electron/database.js#L54-L103)
- [database.js:105-172](file://electron/database.js#L105-L172)

### Transient In-Memory Job Registry
- **Purpose**: Track active conversions during execution.
- **Storage**: A process-global dictionary guarded by a reentrant lock.
- **Background monitor**: A daemon thread periodically nudges visible progress for long-running native work so progress does not freeze at a single value.
- **Key operations**:
  - Create a job with a unique ID.
  - Get a job snapshot without exposing internal fields unless explicitly requested.
  - Set metadata such as destination directory or compression statistics.
  - Update progress safely.
  - Mark completion with result bytes, filename, and MIME type.
  - Record errors.
  - Cancel a job through an event flag and state transition.
  - Smoothly increment progress while a slow operation executes.

**Section sources**
- [jobs.py:1-53](file://backend/jobs.py#L1-L53)
- [jobs.py:55-105](file://backend/jobs.py#L55-L105)
- [jobs.py:107-200](file://backend/jobs.py#L107-L200)
- [jobs.py:201-225](file://backend/jobs.py#L201-L225)

### Module Manifest Data
- **Structure**: A JSON object containing a `modules` map.
- **Fields per module**:
  - `name`: human-readable module title.
  - `status`: installation state, currently `not_installed` across entries.
  - `downloadUrl`: remote ZIP location for module installation.
- **Scope**: This is declarative metadata rather than runtime job or history state.

**Section sources**
- [modules.json:1-29](file://modules.json#L1-L29)

## Architecture Overview
ToolCEO separates durable conversion records from active processing state.

```mermaid
sequenceDiagram
    participant UI as "Frontend"
    participant IPC as "Electron Main Process"
    participant DB as "SQLite (database.js)"
    participant API as "Backend SSE Router"
    participant Jobs as "In-Memory Job Registry"

    UI->>IPC: "Save converted file with conversion metadata"
    IPC->>DB: "Insert conversion record"
    DB-->>IPC: "Record ID"

    UI->>API: "Subscribe to job progress"
    API->>Jobs: "Get job snapshot"
    Jobs-->>API: "State, progress, filename, media type"
    API-->>UI: "Progress event"

    Note over Jobs: "Background monitor keeps progress alive<br/>for long native operations"

    API->>Jobs: "Cancel job if requested"
    Jobs-->>API: "Cancellation result"
```

**Diagram sources**
- [database.js:54-103](file://electron/database.js#L54-L103)
- [sse_progress.py:18-96](file://backend/routers/sse_progress.py#L18-L96)
- [jobs.py:107-200](file://backend/jobs.py#L107-L200)

## Detailed Component Analysis

### SQLite Conversion History Schema
The `conversions` table is the core persistent model.

```mermaid
erDiagram
  CONVERSIONS {
    integer id PK
    text original_filename
    text input_format
    text output_filename
    text output_format
    text output_path
    integer file_size_bytes
    text category
    datetime converted_at
    text status
    text error_message
  }
```

**Diagram sources**
- [database.js:26-48](file://electron/database.js#L26-L48)

#### Schema Rules and Conventions
- Normalized formats: lowercase extensions with leading dots removed before insertion.
- Category defaults to `document` when unspecified.
- Status defaults to `success`; error messages are optional.
- File size is rounded to an integer and may be null.
- Rows are queried by newest first using the `converted_at` index.

**Section sources**
- [database.js:26-48](file://electron/database.js#L26-L48)
- [database.js:70-103](file://electron/database.js#L70-L103)
- [database.js:105-114](file://electron/database.js#L105-L114)

### In-Memory Job Model
The `Job` dataclass represents a single active conversion.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Unique job identifier generated at creation. |
| `state` | string | One of `pending`, `running`, `done`, `error`. |
| `progress` | integer | Percentage from 0 to 100. |
| `result` | bytes or null | Output content set when completed. |
| `filename` | string or null | Suggested download filename. |
| `media_type` | string or null | MIME type for the output. |
| `destination_dir` | string or null | Optional output directory. |
| `error` | string or null | Error description when failed. |
| `created_at` | float | Monotonic timestamp at creation. |
| `updated_at` | float | Monotonic timestamp updated on mutations. |
| `cancel_event` | threading.Event | Cancellation signal used cooperatively by tools. |
| `cancelled` | boolean | Public flag indicating cancellation. |
| Additional attributes | optional | `original_size`, `compressed_size`, `saved_percent` may be attached by specific tools. |

```mermaid
classDiagram
    class Job {
        +string id
        +string state
        +int progress
        +bytes result
        +string filename
        +string media_type
        +string destination_dir
        +string error
        +float created_at
        +float updated_at
        +Event cancel_event
        +bool cancelled
    }

    class JobRegistry {
        +create_job() Job
        +get_job(job_id) Job
        +get_job_snapshot(job_id, include_result) dict
        +set_job_metadata(job_id, metadata) void
        +set_progress(job_id, pct) void
        +set_done(job_id, result, filename, media_type) void
        +set_error(job_id, message) void
        +is_cancelled(job_id) bool
        +set_cancelled(job_id) void
        +cancel_job(job_id) bool
    }

    JobRegistry --> Job : "stores and mutates"
```

**Diagram sources**
- [jobs.py:1-53](file://backend/jobs.py#L1-L53)
- [jobs.py:55-200](file://backend/jobs.py#L55-L200)

**Section sources**
- [jobs.py:1-53](file://backend/jobs.py#L1-L53)
- [jobs.py:55-200](file://backend/jobs.py#L55-L200)

### Job Lifecycle
A conversion progresses through these phases:

```mermaid
flowchart TD
    Start(["Create Job"]) --> Pending["State: pending<br/>Progress: 0"]
    Pending --> Running["Set progress<br/>State: running"]
    Running --> ProgressTween["Smooth progress background<br/>increments toward ceiling"]
    ProgressTween --> RealProgress["Tools update real progress"]
    RealProgress --> Success{"Operation successful?"}
    RealProgress --> Failure{"Error or cancellation?"}
    Success --> Done["State: done<br/>Progress: 100<br/>Result stored"]
    Failure --> Error["State: error<br/>Error message stored"]
    Done --> End(["Client downloads result or finalizes output"])
    Error --> End
```

**Diagram sources**
- [jobs.py:107-200](file://backend/jobs.py#L107-L200)
- [jobs.py:201-225](file://backend/jobs.py#L201-L225)

**Section sources**
- [jobs.py:107-200](file://backend/jobs.py#L107-L200)
- [jobs.py:201-225](file://backend/jobs.py#L201-L225)

### Persistence vs Transient State
| Aspect | Persistent Storage | Transient Job Registry |
|---|---|---|
| Location | SQLite file under app user data | Process-local Python dictionary |
| Lifetime | Survives restarts until explicitly deleted | Lives only while the backend process runs |
| Purpose | Audit trail and recent history UI | Live progress, cancellation, and result delivery |
| Concurrency | WAL-enabled SQLite | Thread-safe access through a reentrant lock |
| Cleanup | Manual clear, delete row, vacuum, or full file removal | Implicitly discarded when the backend process exits |
| Relationship | Records are written after successful save, not during every progress tick | Provides the live state consumed by SSE endpoints |

```mermaid
graph LR
  Active["Active Conversion"]
  Registry["Job Registry<br/>jobs.py"]
  Result["Output File"]
  History["Conversion History<br/>SQLite"]

  Active --> Registry
  Registry --> Result
  Result --> History
```

**Diagram sources**
- [database.js:54-103](file://electron/database.js#L54-L103)
- [jobs.py:107-200](file://backend/jobs.py#L107-L200)

**Section sources**
- [database.js:54-103](file://electron/database.js#L54-L103)
- [jobs.py:107-200](file://backend/jobs.py#L107-L200)

### Data Access Patterns
#### History Writing Pattern
1. Frontend builds conversion metadata through `buildConversionMeta`.
2. Electron main process receives a save event with conversion metadata.
3. The main process calls the database helper to insert a conversion record.
4. The frontend later reads all conversions and renders them in the Recent page.

```mermaid
sequenceDiagram
    participant FE as "Frontend"
    participant HT as "historyTracker.js"
    participant IPC as "Electron Main Process"
    participant DB as "database.js"
    participant RE as "recent.js"

    FE->>HT: "Build conversion metadata"
    HT-->>FE: "Metadata object"
    FE->>IPC: "Save file with metadata"
    IPC->>DB: "Add conversion record"
    DB-->>IPC: "Row ID"
    FE->>IPC: "Request conversion history"
    IPC->>DB: "Get all conversions"
    DB-->>IPC: "History rows"
    IPC-->>RE: "Recent conversion list"
```

**Diagram sources**
- [historyTracker.js:63-149](file://frontend/scripts/historyTracker.js#L63-L149)
- [database.js:54-114](file://electron/database.js#L54-L114)
- [recent.js:1-80](file://frontend/scripts/recent.js#L1-L80)

**Section sources**
- [historyTracker.js:63-149](file://frontend/scripts/historyTracker.js#L63-L149)
- [database.js:54-114](file://electron/database.js#L54-L114)
- [recent.js:1-80](file://frontend/scripts/recent.js#L1-L80)

#### Progress Query Pattern
1. A client requests a job snapshot through the SSE router.
2. The router asks the job registry for a snapshot.
3. The registry returns serializable job state.
4. If results are included, the endpoint handles cases where completion is still propagating.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant SSE as "sse_progress.py"
    participant REG as "jobs.py"

    Client->>SSE: "GET job snapshot"
    SSE->>REG: "get_job_snapshot(job_id)"
    REG-->>SSE: "Job snapshot"
    SSE-->>Client: "JSON state"

    Client->>SSE: "POST cancel job"
    SSE->>REG: "cancel_job(job_id)"
    REG-->>SSE: "Boolean result"
    SSE-->>Client: "Cancellation response"
```

**Diagram sources**
- [sse_progress.py:18-96](file://backend/routers/sse_progress.py#L18-L96)
- [jobs.py:107-200](file://backend/jobs.py#L107-L200)

**Section sources**
- [sse_progress.py:18-96](file://backend/routers/sse_progress.py#L18-L96)
- [jobs.py:107-200](file://backend/jobs.py#L107-L200)

### Mobile Session Mirroring
Mobile tool usage links a desktop job to a paired phone session. This is part of the broader data flow but does not touch the SQLite history table directly.

```mermaid
sequenceDiagram
    participant Phone as "Phone Session"
    participant Mirror as "mobileJobMirror.js"
    participant Backend as "Backend API"

    Phone->>Mirror: "Bind session"
    Mirror->>Backend: "Link job to session"
    Backend-->>Mirror: "Session acknowledged"
    Phone->>Mirror: "Unlink or notify desktop actions"
    Mirror->>Backend: "Update or clear session link"
```

**Diagram sources**
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)

**Section sources**
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)

## Dependency Analysis
### Runtime Boundaries
- `electron/database.js` depends on `better-sqlite3` and Node’s filesystem/path modules.
- `backend/jobs.py` depends only on Python standard library modules (`threading`, `time`, `uuid`, `dataclasses`, `contextlib`).
- `backend/main_backend.py` starts the FastAPI/Uvicorn backend and fixes Windows asyncio disconnect behavior.
- `backend/routers/sse_progress.py` imports the job registry and exposes HTTP/SSE endpoints.
- Frontend modules depend on each other for tool state and UI rendering, but not on the SQLite implementation directly.

```mermaid
graph TB
  DBJS["electron/database.js"]
  JOBS["backend/jobs.py"]
  SSE["backend/routers/sse_progress.py"]
  MAINBE["backend/main_backend.py"]
  HST["frontend/scripts/historyTracker.js"]
  REC["frontend/scripts/recent.js"]
  MOB["frontend/scripts/mobileJobMirror.js"]

  SSE --> JOBS
  MAINBE --> SSE
  HST --> REC
  REC --> DBJS
  MOB --> SSE
```

**Diagram sources**
- [database.js:1-15](file://electron/database.js#L1-L15)
- [jobs.py:1-20](file://backend/jobs.py#L1-L20)
- [sse_progress.py:18-29](file://backend/routers/sse_progress.py#L18-L29)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [historyTracker.js:1-20](file://frontend/scripts/historyTracker.js#L1-L20)
- [recent.js:1-20](file://frontend/scripts/recent.js#L1-L20)
- [mobileJobMirror.js:1-20](file://frontend/scripts/mobileJobMirror.js#L1-L20)

**Section sources**
- [database.js:1-15](file://electron/database.js#L1-L15)
- [jobs.py:1-20](file://backend/jobs.py#L1-L20)
- [sse_progress.py:18-29](file://backend/routers/sse_progress.py#L18-L29)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [historyTracker.js:1-20](file://frontend/scripts/historyTracker.js#L1-L20)
- [recent.js:1-20](file://frontend/scripts/recent.js#L1-L20)
- [mobileJobMirror.js:1-20](file://frontend/scripts/mobileJobMirror.js#L1-L20)

## Performance Considerations
### SQLite
- **WAL mode**: Improves read/write concurrency compared to the default journal mode.
- **Indexing**: The `converted_at` index supports efficient reverse chronological queries for the Recent page.
- **Vacuuming**: Full cleanup triggers `VACUUM` after clearing all records, which can be expensive and should not be called frequently.
- **File deletion**: Removing the database also removes `-wal` and `-shm` sidecar files to avoid stale state.

### In-Memory Job Registry
- **Lock granularity**: A single reentrant lock protects the global job store. This is simple and safe but serializes all registry mutations.
- **Background monitor**: A dedicated daemon thread updates progress for running jobs that have not reported activity recently. It avoids overshooting 94% so callers can still snap to true milestones.
- **Memory retention**: Completed jobs remain in memory until the process restarts unless callers explicitly remove references. There is no automatic eviction policy based on age or state in the current implementation.
- **Result size**: Storing complete output bytes in `Job.result` means large conversions consume significant RAM. Clients should consume results promptly or rely on disk outputs.

### Frontend Rendering
- The Recent page caches generated thumbnails to avoid redundant SVG generation.
- Date formatting and byte-size formatting are computed locally for display.

**Section sources**
- [database.js:16-52](file://electron/database.js#L16-L52)
- [database.js:116-172](file://electron/database.js#L116-L172)
- [jobs.py:55-105](file://backend/jobs.py#L55-L105)
- [jobs.py:201-225](file://backend/jobs.py#L201-L225)
- [recent.js:1-80](file://frontend/scripts/recent.js#L1-L80)

## Troubleshooting Guide
### SQLite Issues
| Symptom | Likely Cause | Recommended Action |
|---|---|---|
| History fails to appear | Database not initialized | Ensure the Electron main process initializes the database before saving conversions. |
| Write errors during bulk cleanup | Database locked or vacuum taking too long | Avoid frequent `clearAllConversions` calls; consider deleting old rows selectively. |
| Stale WAL/shm files after crash | Unexpected termination while WAL was active | Use `deleteDatabaseFile` to remove both the database and its sidecar files. |
| Auto-increment IDs reused unexpectedly | All rows cleared and sequence reset | Expected after explicit clearing; new rows start from the lowest available ID. |

**Section sources**
- [database.js:116-172](file://electron/database.js#L116-L172)

### Job Registry Issues
| Symptom | Likely Cause | Recommended Action |
|---|---|---|
| Progress appears frozen | Native subprocess did not call progress updates | Rely on the background monitor; it increments progress up to 94% for long-running work. |
| Progress jumps past expected value | Multiple threads updating progress simultaneously | Ensure tools use monotonic progress updates; the registry clamps values to 0–100. |
| Cancellation not observed | Tool does not check cancellation state | Tools must cooperatively check `cancel_event` and stop work early. |
| Memory grows over time | Completed jobs retain results and metadata | Review tool implementations to avoid holding large result buffers unnecessarily. |

**Section sources**
- [jobs.py:55-105](file://backend/jobs.py#L55-L105)
- [jobs.py:107-200](file://backend/jobs.py#L107-L200)
- [jobs.py:201-225](file://backend/jobs.py#L201-L225)

### Backend Startup
- The backend server listens on port `8765` by default and respects environment variables for host and port.
- On Windows, a workaround suppresses normal SSE disconnect exceptions that would otherwise raise unhandled callbacks.

**Section sources**
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

## Conclusion
ToolCEO’s data layer cleanly separates durable history from active processing state:

- **SQLite** provides a simple, indexed history of completed conversions with WAL mode for concurrent access.
- **In-memory jobs** provide fast, thread-safe progress tracking, cancellation, and result delivery for active conversions.
- **Frontend utilities** build conversion metadata and render recent history, while mobile mirroring connects desktop and phone sessions.
- **Module metadata** lives in `modules.json` as static configuration rather than runtime job state.

For future maintenance, consider adding explicit job cleanup policies, bounded result buffering, migration-aware schema management, and more granular indexes if conversion history grows significantly.