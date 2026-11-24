# Cancel Archive Job

<cite>
**Referenced Files in This Document**
- [router.py](file://backend/tools/archives/router.py)
- [engine.py](file://backend/tools/archives/engine.py)
- [jobs.py](file://backend/jobs.py)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Endpoint Specification](#endpoint-specification)
3. [Request and Response Model](#request-and-response-model)
4. [Synchronous Cancellation Mechanism](#synchronous-cancellation-mechanism)
5. [Archive Operation Integration](#archive-operation-integration)
6. [Cancellation Propagation Through the Processing Pipeline](#cancellation-propagation-through-the-processing-pipeline)
7. [HTTP Status Codes and Error Semantics](#http-status-codes-and-error-semantics)
8. [Client-Side Cancellation Workflows](#client-side-cancellation-workflows)
9. [Thread Safety and Atomicity](#thread-safety-and-atomicity)
10. [Cleanup of Partially Processed Archives](#cleanup-of-partially-processed-archives)
11. [Troubleshooting Guide](#troubleshooting-guide)
12. [Conclusion](#conclusion)

## Introduction
This document describes the `POST /api/archives/cancel/{job_id}` endpoint, which cancels a running archive operation managed by the backend job system. The endpoint provides immediate, synchronous cancellation feedback: it returns `200 OK` when the cancellation request is accepted or `409 Conflict` when the target job is not currently running.

The cancellation mechanism is cooperative rather than forced. It sets a per-job cancellation event that background workers periodically inspect while executing archive creation, extraction, conversion, splitting, merging, protection, unlocking, and duplicate-rebinding operations. When cancellation is detected, the worker raises an `ArchiveCancelled` exception, which the router converts into a final cancelled job state.

## Endpoint Specification
| Property | Value |
|---|---|
| HTTP method | `POST` |
| Path | `/api/archives/cancel/{job_id}` |
| Path parameter | `job_id`: string, required |
| Request body | None |
| Authentication | Not defined by this route |
| Content type | JSON responses |
| Purpose | Stop a running archive job identified by `job_id` |

### URL Parameter
| Parameter | Type | Required | Description |
|---|---|---:|---|
| `job_id` | String | Yes | Identifier returned by the originating archive operation (create, extract, convert, split, merge, protect, unlock, or duplicate rebinding). It must match an existing active job in the in-memory job store. |

**Section sources**
- [router.py:183-190](file://backend/tools/archives/router.py#L183-L190)

## Request and Response Model

### Successful Cancellation
| Field | Type | Description |
|---|---|---|
| `ok` | Boolean | Always `true` when the endpoint accepts the cancellation request. |

**Example response:**
```json
{
  "ok": true
}
```

### Cancellation Rejected Because the Job Is Not Running
| Field | Type | Description |
|---|---|---|
| `detail` | String | Human-readable explanation that the job is no longer running. |

**Example response:**
```json
{
  "detail": "Job is not running."
}
```

**Section sources**
- [router.py:183-190](file://backend/tools/archives/router.py#L183-L190)

## Synchronous Cancellation Mechanism
The cancel endpoint is intentionally simple and synchronous:

1. FastAPI receives the request with the path parameter `job_id`.
2. The handler calls `job_store.cancel_job(job_id)`.
3. If the job cannot be cancelled, the handler returns `409 Conflict`.
4. If the job can be cancelled, the handler returns `200 OK`.

The implementation does not wait for the underlying archive process to terminate before responding. Instead, it immediately marks the job as cancelled and signals the worker thread through a shared `threading.Event`.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Router as "Archive Cancel Route"
    participant Store as "In-Memory Job Store"
    
    Client->>Router: POST /api/archives/cancel/{job_id}
    Router->>Store: cancel_job(job_id)
    alt "Job exists and is not done or error"
        Store-->>Router: True
        Router-->>Client: 200 OK { ok: true }
    else "Job missing, already done, or already errored"
        Store-->>Router: False
        Router-->>Client: 409 Conflict { detail: "Job is not running." }
    end
```

**Diagram sources**
- [router.py:183-190](file://backend/tools/archives/router.py#L183-L190)
- [jobs.py:169-183](file://backend/jobs.py#L169-L183)

**Section sources**
- [router.py:183-190](file://backend/tools/archives/router.py#L183-L190)
- [jobs.py:169-183](file://backend/jobs.py#L169-L183)

## Archive Operation Integration
The cancel endpoint is designed to work with all long-running archive operations backed by the same job system. Each relevant worker function follows the same pattern:

1. Create a job via `job_store.create_job()`.
2. Submit the worker to `job_executor.submit(...)`.
3. Pass `job.cancel_event` to the engine function when cancellation support is implemented.
4. Catch `ArchiveCancelled` and mark the job as cancelled.
5. Optionally check `job_store.is_cancelled(job_id)` after expensive steps.

### Supported Operations
| Operation | Backend Route | Cancellation Support | Notes |
|---|---|---:|---|
| Create archive | `POST /api/archives/create` | Yes | `_run_job` passes `cancel_event` to `create_archive`. |
| Extract archive | `POST /api/archives/extract` | Yes | `_run_extract_job` passes `cancel_event` to `extract_archive`. |
| Convert archive | `POST /api/archives/convert/{source}-to-{target}` | Yes | `_run_convert_job` passes `cancel_event` to `convert_archive`. |
| Split archive | `POST /api/archives/split` | No direct `cancel_event` in wrapper | Worker does not pass `cancel_event`; cancellation may not interrupt internal processing promptly. |
| Merge archive | `POST /api/archives/merge` | No direct `cancel_event` in wrapper | Worker does not pass `cancel_event`; cancellation may not interrupt internal processing promptly. |
| Protect archive | `POST /api/archives/protect` | No direct `cancel_event` in wrapper | Worker does not pass `cancel_event`; cancellation may not interrupt internal processing promptly. |
| Unlock archive | `POST /api/archives/unlock` | No direct `cancel_event` in wrapper | Worker does not pass `cancel_event`; cancellation may not interrupt internal processing promptly. |
| Duplicate rebinding | `POST /api/archives/duplicates/rebind` | Yes | `_run_rebind_job` passes `cancel_event` to `rebind_archive_deduped`. |

```mermaid
flowchart TD
    Start["Archive operation starts"] --> CreateJob["Create job and submit worker"]
    CreateJob --> WorkerRun["Worker runs engine function"]
    WorkerRun --> EngineCall["Engine function receives cancel_event"]
    EngineCall --> CheckCancel{"Cancellation event set?"}
    CheckCancel -->|Yes| RaiseCancelled["Raise ArchiveCancelled"]
    CheckCancel -->|No| ContinueWork["Continue processing"]
    ContinueWork --> CheckCancel
    RaiseCancelled --> Handler["Router catches ArchiveCancelled"]
    Handler --> SetCancelled["Set job state to cancelled"]
    SetCancelled --> End["Job is observable as cancelled"]
```

**Diagram sources**
- [router.py:22-48](file://backend/tools/archives/router.py#L22-L48)
- [router.py:50-86](file://backend/tools/archives/router.py#L50-L86)
- [router.py:201-223](file://backend/tools/archives/router.py#L201-L223)
- [router.py:339-374](file://backend/tools/archives/router.py#L339-L374)

**Section sources**
- [router.py:22-48](file://backend/tools/archives/router.py#L22-L48)
- [router.py:50-86](file://backend/tools/archives/router.py#L50-L86)
- [router.py:201-223](file://backend/tools/archives/router.py#L201-L223)
- [router.py:339-374](file://backend/tools/archives/router.py#L339-L374)

## Cancellation Propagation Through the Processing Pipeline
Cancellation is propagated through three layers:

1. **Route layer:** The cancel route calls `job_store.cancel_job(job_id)`.
2. **Job store layer:** `cancel_job()` atomically checks the job state and sets `job.cancel_event` if the job is still active.
3. **Engine layer:** Engine functions periodically inspect `cancel_event.is_set()` and raise `ArchiveCancelled`, which the route handlers translate into a final cancelled state.

### Core Cancellation Data Flow
```mermaid
flowchart LR
    Client["Client sends cancel request"] --> Route["Cancel route"]
    Route --> Store["job_store.cancel_job()"]
    Store --> Event["Set threading.Event"]
    Event --> Worker["Background worker"]
    Worker --> Check["Check cancel_event"]
    Check -->|Set| Exception["Raise ArchiveCancelled"]
    Exception --> Handler["Catch and set cancelled state"]
```

**Diagram sources**
- [router.py:183-190](file://backend/tools/archives/router.py#L183-L190)
- [jobs.py:169-183](file://backend/jobs.py#L169-L183)
- [engine.py:84-133](file://backend/tools/archives/engine.py#L84-L133)

### Engine-Level Cancellation Behavior
The engine implements cancellation primarily through `threading.Event` polling inside subprocess wrappers. For example, `_run_7zip` and `_run_rar` poll every approximately 100 milliseconds:

- If the cancellation event is set, they terminate the external process.
- They join the stdout reader thread briefly.
- They raise `ArchiveCancelled`.

This design makes cancellation responsive without blocking the main thread during long I/O operations.

**Section sources**
- [jobs.py:169-183](file://backend/jobs.py#L169-L183)
- [engine.py:84-133](file://backend/tools/archives/engine.py#L84-L133)

## HTTP Status Codes and Error Semantics
| Status code | Meaning | Client behavior |
|---:|---|---|
| `200 OK` | The cancel request was accepted. The job may still be finishing its cleanup phase, but the cancellation flag has been set. | Treat the operation as cancelled; update UI state accordingly. |
| `409 Conflict` | The job is not currently running. This includes jobs that are missing, already completed, or already in an error state. | Do not retry cancellation for the same job ID unless a new job was created. |

Important semantic note: a `200 OK` response means the server accepted the cancellation request; it does not guarantee that the underlying external process has fully terminated at the exact moment the response is sent. Clients should rely on the job state (`cancelled`, `error`) and progress updates to confirm final status.

**Section sources**
- [router.py:183-190](file://backend/tools/archives/router.py#L183-L190)
- [jobs.py:169-183](file://backend/jobs.py#L169-L183)

## Client-Side Cancellation Workflows
A robust client workflow should combine immediate cancellation requests with job-state polling.

### Recommended Workflow
1. When starting an archive operation, store the returned `job_id`.
2. Poll the job status endpoint until the job reaches `done`, `error`, or `cancelled`.
3. On user-initiated cancellation, call `POST /api/archives/cancel/{job_id}`.
4. Handle `200 OK` by updating the UI to show the operation as cancelled.
5. Handle `409 Conflict` by checking whether the job has already finished or failed.
6. After receiving cancellation success, continue polling briefly to observe the final cancelled state.
7. Implement a timeout around cancellation so the client does not wait indefinitely.

### Example Pseudocode Outline
```text
jobId = await startArchiveOperation()
pollUntilDone(jobId)

onUserClickCancel():
    response = await cancelArchiveJob(jobId)
    if response.status == 200:
        markAsCancelled(jobId)
        pollForFinalState(jobId, timeout=5 seconds)
    else if response.status == 409:
        refreshJobStatus(jobId)
        if job is already finished or failed:
            hideCancelButton()
        else:
            showWarning("Job is no longer running")
```

### Handling Cancellation Timeouts
- Use a short timeout after receiving `200 OK` from the cancel endpoint.
- If the job does not reach a terminal state within the timeout, inform the user that cancellation is pending.
- Avoid repeatedly calling the cancel endpoint for the same job; one successful cancellation request is sufficient because the job store only needs the event to be set once.

### Graceful Cleanup Guidance
- Do not delete output files solely based on a `409 Conflict` response.
- Inspect the job state and any metadata such as destination directory before deciding what cleanup is necessary.
- If the destination directory contains partial content, allow the user to review or remove it explicitly.
- Treat `ArchiveCancelled` as a deliberate cancellation, not a normal success.

[No sources needed since this section provides general client guidance]

## Thread Safety and Atomicity
The job store is designed for concurrent access from multiple threads:

- All mutations to the shared `_store` dictionary use `threading.RLock`.
- `create_job`, `get_job`, `set_progress`, `set_done`, `set_error`, `is_cancelled`, `set_cancelled`, and `cancel_job` acquire the lock before reading or writing job state.
- `cancel_job` performs an atomic state transition: it checks whether the job is missing or already terminal, then sets the cancellation event.

### State Guards in `cancel_job`
The method rejects cancellation for:
- Missing jobs.
- Jobs whose state is `done`.
- Jobs whose state is `error`.

This prevents false positives where a completed or failed job would appear “not running” even though it is technically in a terminal state.

```mermaid
stateDiagram-v2
    [*] --> Pending
    Pending --> Running : "worker begins"
    Running --> Done : "success"
    Running --> Error : "exception"
    Running --> Cancelled : "cancel_job called"
    Done --> [*]
    Error --> [*]
    Cancelled --> [*]
```

**Diagram sources**
- [jobs.py:31-45](file://backend/jobs.py#L31-L45)
- [jobs.py:141-183](file://backend/jobs.py#L141-L183)

### Atomicity Considerations
- The cancellation flag is set under the same lock used for other job mutations, preventing torn reads of job state.
- The external process termination is not part of the locked region; cancellation is best-effort and cooperative.
- Background readers for subprocess output run in daemon threads and do not hold the job lock.
- The progress monitor thread also uses the job lock when updating progress, ensuring consistent snapshots.

**Section sources**
- [jobs.py:31-45](file://backend/jobs.py#L31-L45)
- [jobs.py:58-140](file://backend/jobs.py#L58-L140)
- [jobs.py:141-183](file://backend/jobs.py#L141-L183)

## Cleanup of Partially Processed Archives
Cancellation semantics differ depending on where the operation stopped:

### Extraction
Extraction can leave partial output in two places:
- A temporary extraction directory.
- A user-provided destination directory.

When cancellation occurs:
- Temporary directories are generally managed by Python’s temporary directory helpers and are cleaned up when the context exits.
- User-provided destination directories are not automatically deleted by the backend. Clients should inspect the destination directory after cancellation and present cleanup options to the user.

The extraction engine also handles partial extraction warnings from 7-Zip, especially for formats like DMG or ISO where exit codes may indicate errors even if some content was extracted.

### Creation and Conversion
Creation and conversion typically return payload bytes or write a single output file. If cancellation happens during external process execution, the output may be incomplete. Clients should treat the result as unavailable and avoid using partially written archives.

### Splitting, Merging, Protection, and Unlocking
These operations are less consistently wired to cancellation events in their current wrapper functions. Clients should assume that:
- A successful cancel response does not guarantee full cleanup.
- Output artifacts may remain on disk or in memory.
- The safest approach is to let the user decide whether to retain or delete generated files.

```mermaid
flowchart TD
    Cancel["Cancellation requested"] --> Signal["Set cancellation event"]
    Signal --> Worker["Worker detects cancellation"]
    Worker --> Terminate["Terminate external process"]
    Terminate --> Cleanup["Release resources"]
    Cleanup --> PartialFiles{"Partial files exist?"}
    PartialFiles -->|Yes| Inform["Inform client and offer cleanup"]
    PartialFiles -->|No| CleanState["Mark job as cancelled"]
    Inform --> CleanState
```

**Diagram sources**
- [router.py:22-48](file://backend/tools/archives/router.py#L22-L48)
- [engine.py:84-133](file://backend/tools/archives/engine.py#L84-L133)
- [engine.py:303-549](file://backend/tools/archives/engine.py#L303-L549)

**Section sources**
- [engine.py:303-549](file://backend/tools/archives/engine.py#L303-L549)
- [router.py:22-48](file://backend/tools/archives/router.py#L22-L48)

## Troubleshooting Guide

### Problem: Cancel Returns `409 Conflict`
**Likely causes:**
- The job ID is invalid or expired.
- The job already completed successfully.
- The job already failed.
- The job was already marked cancelled.

**Recommended actions:**
- Refresh the job status.
- Do not retry the cancel endpoint repeatedly for the same job.
- If the job is already terminal, update the UI to reflect completion or failure.

**Section sources**
- [router.py:183-190](file://backend/tools/archives/router.py#L183-L190)
- [jobs.py:169-183](file://backend/jobs.py#L169-L183)

### Problem: Cancel Returns `200 OK`, But the External Process Appears to Still Run
**Likely causes:**
- Cancellation is cooperative and asynchronous.
- The response is sent before the worker finishes terminating the subprocess.
- Some operations do not pass `cancel_event` to the engine wrapper.

**Recommended actions:**
- Wait briefly for the job to reach a terminal state.
- Check job state and progress.
- Avoid assuming the external process is dead the instant the response arrives.

**Section sources**
- [engine.py:84-133](file://backend/tools/archives/engine.py#L84-L133)
- [router.py:201-223](file://backend/tools/archives/router.py#L201-L223)

### Problem: Partial Files Remain After Cancellation
**Likely causes:**
- Cancellation occurred after output was written.
- Destination directories are not auto-cleaned by the backend.
- Some operations lack cancellation wiring.

**Recommended actions:**
- Inspect the destination directory or output path.
- Offer explicit cleanup to the user.
- Preserve user data when possible; do not silently delete output.

**Section sources**
- [engine.py:303-549](file://backend/tools/archives/engine.py#L303-L549)

### Problem: Progress Stops Near Completion After Cancellation
**Likely causes:**
- The job state changed to `error` or `cancelled`.
- The progress monitor stops updating non-running jobs.
- The worker raised `ArchiveCancelled` and exited.

**Recommended actions:**
- Read the final job snapshot.
- Display cancellation as a terminal outcome.
- Do not interpret stalled progress as success.

**Section sources**
- [jobs.py:58-140](file://backend/jobs.py#L58-L140)
- [router.py:22-48](file://backend/tools/archives/router.py#L22-L48)

## Conclusion
The `POST /api/archives/cancel/{job_id}` endpoint provides a simple, synchronous interface for requesting cancellation of archive operations. Its contract is clear:

- `200 OK` means the cancellation request was accepted.
- `409 Conflict` means the job is not currently running.

The actual interruption is cooperative: the job store sets a cancellation event, and engine workers check that event while performing long-running work. Clients should combine immediate cancellation requests with job-state polling, handle partial outputs gracefully, and respect the fact that cancellation is fast at the API level but may take a short time to propagate through external processes.