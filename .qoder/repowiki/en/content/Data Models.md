# Data Models

<cite>
**Referenced Files in This Document**
- [database.js](file://electron/database.js)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
- [historyTracker.js](file://frontend/scripts/historyTracker.js)
- [mobileJobMirror.js](file://frontend/scripts/mobileJobMirror.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Data Validation and Business Rules](#data-validation-and-business-rules)
9. [Data Lifecycle, Retention, and Cleanup](#data-lifecycle-retention-and-cleanup)
10. [Migration and Compatibility](#migration-and-compatibility)
11. [Backup and Recovery](#backup-and-recovery)
12. [Query Patterns and Reporting Examples](#query-patterns-and-reporting-examples)
13. [Troubleshooting Guide](#troubleshooting-guide)
14. [Conclusion](#conclusion)

## Introduction
This document describes ToolCEO’s data persistence and in-memory state management. It covers:
- The SQLite conversion history schema used by the Electron main process.
- The in-memory Job model used by the Python backend to track long-running conversions.
- Field definitions, types, constraints, relationships, indexes, validation rules, lifecycle, migration strategy, backup/recovery, and common query patterns.

The goal is to help developers understand how conversion records are created, updated, queried, and cleaned up across the desktop UI, Electron main process, and backend service.

## Project Structure
ToolCEO separates persistent conversion history from transient job execution:
- Electron stores conversion history in a local SQLite database under the application user-data directory.
- The Python backend maintains an in-memory registry of jobs with progress, cancellation, result metadata, and timestamps.
- Frontend helpers build conversion metadata for history recording and bridge mobile session state.

```mermaid
graph TB
  FE["Frontend<br/>historyTracker.js"] --> IPC["Electron Main Process<br/>IPC handlers"]
  IPC --> DB["SQLite History Database<br/>electron/database.js"]
  FE_JS["Frontend JS"] --> BE_API["Backend HTTP API"]
  BE_API --> JOBS["In-Memory Job Registry<br/>backend/jobs.py"]
  BE_EXEC["Background Executors<br/>backend/job_executor.py"] --> JOBS
  MOBILE["Mobile Session Mirror<br/>mobileJobMirror.js"] --> BE_API
```

**Diagram sources**
- [database.js:1-172](file://electron/database.js#L1-L172)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)

**Section sources**
- [database.js:1-172](file://electron/database.js#L1-L172)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)

## Core Components
Two primary data models coexist:

1. **Conversion Record (SQLite)**
   - Stores durable history of file conversions.
   - Tracks original and output filenames, formats, output path, size, category, timestamp, status, and error message.

2. **Job (In-Memory)**
   - Represents a live backend conversion operation.
   - Tracks id, state, progress, result bytes, filename, media type, destination directory, error, cancellation event, cancellation flag, and monotonic timestamps.

These models serve different purposes: the database persists completed operations; the in-memory job tracks ongoing work.

**Section sources**
- [database.js:20-75](file://electron/database.js#L20-L75)
- [jobs.py:31-75](file://backend/jobs.py#L31-L75)

## Architecture Overview
Conversion data flows through three layers:

- Frontend builds conversion metadata and triggers save operations.
- Electron IPC handlers receive save requests, persist conversion history, and optionally return results to the renderer.
- Backend runs conversion tasks in a thread pool, updates in-memory job state, and exposes progress/status endpoints.

```mermaid
sequenceDiagram
    participant FE as "Frontend"
    participant IPC as "Electron IPC"
    participant DB as "SQLite History"
    participant BE as "Backend Jobs"
    participant EXEC as "ThreadPoolExecutor"

    FE->>IPC: Request save file with conversionMeta
    IPC->>DB: Insert conversion record
    DB-->>IPC: Row id and success
    IPC-->>FE: Save confirmation
    FE->>BE: Start/track conversion job
    BE->>EXEC: Submit long-running task
    EXEC-->>BE: Update job state and progress
    BE-->>FE: Progress/status snapshots
```

**Diagram sources**
- [database.js:77-143](file://electron/database.js#L77-L143)
- [jobs.py:100-225](file://backend/jobs.py#L100-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Detailed Component Analysis

### SQLite Conversion History Schema
The `conversions` table captures every successful or failed conversion that reaches the Electron save flow.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT | Unique row identifier. |
| `original_filename` | TEXT | NOT NULL | Source file name. |
| `input_format` | TEXT | NOT NULL | Normalized source extension without leading dot. |
| `output_filename` | TEXT | NOT NULL | Target file name. |
| `output_format` | TEXT | NOT NULL | Normalized target extension without leading dot. |
| `output_path` | TEXT | NOT NULL | Filesystem path where the output was saved. |
| `file_size_bytes` | INTEGER | Nullable | Size of the output file in bytes. Rounded to integer when present. |
| `category` | TEXT | NOT NULL | High-level classification such as document, image, audio, video, ebook, archive, data. |
| `converted_at` | DATETIME | DEFAULT CURRENT_TIMESTAMP | Local timestamp when the record is inserted. |
| `status` | TEXT | DEFAULT 'success' | Outcome indicator; default success unless explicitly set otherwise. |
| `error_message` | TEXT | Nullable | Optional human-readable error information. |

Indexes:
- `idx_conversions_converted_at`: Descending index on `converted_at` to optimize recent-history queries.

Relationships:
- There are no explicit foreign keys. Relationships are logical: rows represent independent conversion events.
- Category is constrained by application logic rather than database constraints.

Complexity and performance:
- Inserts are constant-time with prepared statements.
- Recent-history listing uses the descending index to avoid full table scans.
- WAL journal mode improves concurrency between reads and writes.

**Section sources**
- [database.js:20-45](file://electron/database.js#L20-L45)
- [database.js:47-49](file://electron/database.js#L47-L49)

#### Conversion Record Entity Diagram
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
- [database.js:20-45](file://electron/database.js#L20-L45)

### In-Memory Job Model
The backend represents each conversion as a `Job` dataclass stored in a thread-safe dictionary.

| Field | Type | Default | Description |
|---|---|---|---|
| `id` | string | Required | UUID identifying the job. |
| `state` | string | `"pending"` | One of pending, running, done, error. |
| `progress` | int | `0` | Percentage-like progress value. |
| `result` | bytes or None | `None` | Output bytes when a conversion completes successfully. |
| `filename` | string or None | `None` | Suggested download filename. |
| `media_type` | string or None | `None` | MIME/media type associated with the output. |
| `destination_dir` | string or None | `None` | Directory hint for saving outputs. |
| `error` | string or None | `None` | Error message when state is error. |
| `created_at` | float | Monotonic time | Creation timestamp using monotonic clock. |
| `updated_at` | float | Monotonic time | Last update timestamp. |
| `cancel_event` | threading.Event | New event | Signals cancellation to workers. |
| `cancelled` | bool | `False` | Flag indicating cancellation has been requested. |

Additional optional fields may be attached at runtime:
- `original_size`
- `compressed_size`
- `saved_percent`

Lifecycle states:
- `pending`: Job created but not yet started.
- `running`: Work is in progress; progress may increase smoothly.
- `done`: Conversion succeeded; result and filename are available.
- `error`: Conversion failed or was cancelled.

Thread safety:
- All mutations are guarded by a reentrant lock.
- A background monitor increments visible progress for long native phases while keeping values below 94 percent until completion.

Cancellation:
- `cancel_job` sets the cancellation event and updates timestamps.
- `set_cancelled` marks the job as cancelled and transitions it to error with a standard message.

Snapshotting:
- `get_job_snapshot` returns a serializable dict suitable for API responses.
- Result inclusion is opt-in via `include_result`.

**Section sources**
- [jobs.py:1-30](file://backend/jobs.py#L1-L30)
- [jobs.py:31-75](file://backend/jobs.py#L31-L75)
- [jobs.py:77-108](file://backend/jobs.py#L77-L108)
- [jobs.py:110-160](file://backend/jobs.py#L110-L160)
- [jobs.py:162-225](file://backend/jobs.py#L162-L225)

#### Job Class Diagram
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
        +bool cancelled
    }

    class JobRegistry {
        -dict store
        -RLock lock
        +create_job() Job
        +get_job(job_id) Job
        +get_job_snapshot(job_id, include_result) dict
        +set_progress(job_id, pct) void
        +set_done(job_id, result, filename, media_type) void
        +set_error(job_id, message) void
        +set_job_metadata(job_id, metadata) void
        +is_cancelled(job_id) bool
        +set_cancelled(job_id) void
        +cancel_job(job_id) bool
    }

    JobRegistry --> Job : "stores and mutates"
```

**Diagram sources**
- [jobs.py:31-75](file://backend/jobs.py#L31-L75)
- [jobs.py:77-225](file://backend/jobs.py#L77-L225)

#### Job State Transitions
```mermaid
stateDiagram-v2
    [*] --> Pending
    Pending --> Running : "start processing"
    Running --> Running : "progress updates"
    Running --> Done : "conversion succeeds"
    Running --> Error : "failure or cancellation"
    Pending --> Error : "immediate failure"
    Done --> [*]
    Error --> [*]
```

**Diagram sources**
- [jobs.py:31-36](file://backend/jobs.py#L31-L36)
- [jobs.py:130-225](file://backend/jobs.py#L130-L225)

### Conversion Metadata Builder
The frontend helper builds the object passed to Electron IPC save handlers. It infers:
- Original filename from active tool context or output stem.
- Input format from tool source filename, tool identifier, or output extension.
- Category from active tool category, inferred input/output extension, or fallback mapping.

Key behaviors:
- Extension normalization removes leading dots and lowercases values.
- ZIP-based split operations infer PDF as the input format when appropriate.
- Missing categories fall back to mapping based on known extensions.

**Section sources**
- [historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)

### Mobile Session Mirroring
The mobile mirror bridges desktop conversion state with a paired phone session:
- Links and unlinks a backend job id to a QR session.
- Notifies the backend when the desktop clears its queue or removes a queued file.
- Uses a configurable backend URL and suppresses redundant clear notifications.

This is not part of the core conversion history schema, but it affects how job ids are associated with mobile sessions and how cleanup signals propagate.

**Section sources**
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)

## Dependency Analysis
The data layer depends on these relationships:

- Frontend converts UI/tool context into structured conversion metadata.
- Electron IPC handlers call the SQLite module to insert or delete history records.
- Backend job registry is used by tool routers and engines to publish progress and results.
- ThreadPool executor controls parallelism for long-running conversions.

```mermaid
graph LR
  HT["historyTracker.js"] --> IPC["Electron IPC"]
  IPC --> DB["database.js"]
  Routers["Backend Tool Routers"] --> Jobs["jobs.py"]
  Engines["Backend Tool Engines"] --> Jobs
  Jobs --> Executor["job_executor.py"]
  MM["mobileJobMirror.js"] --> BE["Backend API"]
```

**Diagram sources**
- [historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)
- [database.js:1-172](file://electron/database.js#L1-L172)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)

**Section sources**
- [historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)
- [database.js:1-172](file://electron/database.js#L1-L172)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)

## Performance Considerations
- SQLite WAL mode reduces write/read contention.
- Prepared statements prevent SQL injection and improve repeated execution.
- A descending index on `converted_at` optimizes recent-history rendering.
- Background progress monitor avoids UI freezing during long native operations by incrementing progress smoothly up to 94 percent.
- ThreadPool worker count adapts to CPU cores and environment configuration, with sensible defaults.

Recommendations:
- Keep history queries scoped by date range or category when displaying large histories.
- Avoid selecting all columns if only summary fields are needed.
- Use batched deletes for archival or bulk cleanup instead of many single-row deletes.

[No sources needed since this section provides general guidance]

## Data Validation and Business Rules

### SQLite Conversion Record Rules
- Original filename, input format, output filename, output format, output path, and category must be provided.
- Status defaults to success when not supplied.
- File size is rounded to the nearest integer when present.
- Format fields are normalized: lowercased and stripped of a leading dot.
- Category is lowercased and defaults to document when missing.
- Error message is nullable; null means no recorded error.

### Frontend Metadata Construction Rules
- Input format is derived from active tool source filename, tool identifier, or output extension.
- ZIP splits involving PDFs infer PDF as input format.
- Category falls back to mapping by extension when not explicitly provided.
- Missing original filename is synthesized from output stem and inferred input format.

### Backend Job Rules
- Progress is clamped to the range 0–100.
- Smooth progress increments only while the job is running, not cancelled, and below 94 percent.
- Cancellation transitions a job to error with a standard cancellation message.
- Only allowed metadata keys can be set through the metadata API.

**Section sources**
- [database.js:77-113](file://electron/database.js#L77-L113)
- [historyTracker.js:1-150](file://frontend/scripts/historyTracker.js#L1-L150)
- [jobs.py:77-160](file://backend/jobs.py#L77-L160)
- [jobs.py:162-225](file://backend/jobs.py#L162-L225)

## Data Lifecycle, Retention, and Cleanup

### Conversion History Lifecycle
1. **Creation**: When a file is saved after conversion, Electron inserts a conversion record with normalized metadata.
2. **Querying**: The Recent/history UI lists records ordered by newest first.
3. **Deletion**: Individual records can be removed by id.
4. **Archival/Clearing**: All records can be cleared; auto-increment sequence is reset and vacuum is attempted.

Retention policy:
- No automatic retention or expiration is implemented in the database module.
- Cleanup is manual through clear-all or programmatic deletion.

### Job Lifecycle
1. **Creation**: A new job receives a UUID and starts in pending state.
2. **Progress Updates**: Workers update progress; a background monitor smooths visibility.
3. **Completion**: On success, state becomes done with result bytes and filename.
4. **Failure or Cancellation**: State becomes error with an error message.
5. **Cleanup**: The registry keeps jobs in memory indefinitely until process restart or explicit removal is added later.

**Section sources**
- [database.js:77-143](file://electron/database.js#L77-L143)
- [database.js:145-172](file://electron/database.js#L145-L172)
- [jobs.py:77-225](file://backend/jobs.py#L77-L225)

## Migration and Compatibility
Current behavior:
- Tables use `CREATE TABLE IF NOT EXISTS`, so initialization does not fail if the schema already exists.
- No explicit version column or migration runner is present in the database module.

Recommended strategy:
- Add a schema version field or a separate metadata table to track database version.
- Implement incremental migration functions applied during initialization.
- Preserve backward compatibility by treating unknown future fields as nullable.
- Test migrations against representative historical data before deployment.

[No sources needed since this section proposes recommended strategy beyond current implementation]

## Backup and Recovery
Database location:
- Stored under the application user-data directory as `toolceo_history.db`.

WAL files:
- WAL mode creates `-wal` and `-shm` companion files.
- Deletion routines remove the main database and both companion files when wiping.

Recovery recommendations:
- Back up the entire user-data directory or at least the `.db`, `-wal`, and `-shm` files together.
- Stop the application before backing up to ensure consistency.
- Restore by copying the files back into the same user-data directory.
- Use `clearAllConversions` only when intentionally resetting history.

**Section sources**
- [database.js:12-24](file://electron/database.js#L12-L24)
- [database.js:145-172](file://electron/database.js#L145-L172)

## Query Patterns and Reporting Examples
Common patterns used or implied by the codebase:

- List recent conversions:
  - Order by `converted_at DESC`.
  - Useful for the Recent page and history UI.

- Filter by category:
  - Where `category = ?`.
  - Supports document, image, audio, video, ebook, archive, data.

- Filter by date range:
  - Where `converted_at BETWEEN ? AND ?`.
  - Enables daily, weekly, or monthly reporting.

- Count by status:
  - Group by `status`.
  - Helps report success vs failure rates.

- Size analytics:
  - Sum or average `file_size_bytes`.
  - Requires non-null sizes; validate before aggregation.

- Search by filename:
  - Where `original_filename LIKE ?` or `output_filename LIKE ?`.
  - Should be parameterized to avoid injection.

Example SQL-style patterns (conceptual):
- Recent history: `SELECT * FROM conversions ORDER BY converted_at DESC`
- Category counts: `SELECT category, COUNT(*) AS count FROM conversions GROUP BY category`
- Failure rate: `SELECT status, COUNT(*) AS count FROM conversions GROUP BY status`
- Daily volume: `SELECT DATE(converted_at) AS day, COUNT(*) AS conversions FROM conversions GROUP BY day`

Note: These examples describe query intent; adapt them to your preferred SQLite client or ORM.

**Section sources**
- [database.js:47-49](file://electron/database.js#L47-L49)
- [database.js:115-143](file://electron/database.js#L115-L143)

## Troubleshooting Guide
Common issues and remedies:

- Database not initialized:
  - Adding a conversion without initializing the database raises an error.
  - Ensure the database is initialized before IPC save calls.

- Missing or malformed metadata:
  - Missing required fields are normalized or given defaults.
  - Verify frontend metadata construction produces expected input and output formats.

- Stale or empty history:
  - Clear-all resets the table and auto-increment sequence.
  - Vacuum is attempted to reclaim space.

- Database file cannot be deleted:
  - The database must be closed before deleting the file and WAL/SHM files.
  - Errors are logged but do not crash the process.

- Progress stuck near zero or capped below 100:
  - The background monitor caps visible progress at 94 percent.
  - Final progress should be set explicitly after conversion completes.

- Cancellation not reflected:
  - Cancellation requires calling the cancel API and ensuring workers check the cancellation event.
  - Set-cancelled forces error state with a standard message.

**Section sources**
- [database.js:77-79](file://electron/database.js#L77-L79)
- [database.js:115-172](file://electron/database.js#L115-L172)
- [jobs.py:162-225](file://backend/jobs.py#L162-L225)

## Conclusion
ToolCEO’s data model separates durable conversion history from transient job execution:
- SQLite stores normalized conversion records with indexed timestamps for efficient recent-history access.
- The in-memory job registry tracks live conversions, progress, results, and cancellation.
- Frontend helpers standardize metadata construction, while mobile mirroring links desktop jobs to external sessions.
- For robust production use, add schema versioning, retention policies, automated backups, and comprehensive migration tests.