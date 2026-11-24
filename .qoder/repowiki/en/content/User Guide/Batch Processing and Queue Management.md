# Batch Processing and Queue Management

<cite>
**Referenced Files in This Document**   
- [backend/jobs.py](file://backend/jobs.py)
- [backend/job_executor.py](file://backend/job_executor.py)
- [backend/routers/sse_progress.py](file://backend/routers/sse_progress.py)
- [backend/routers/pdf_tools.py](file://backend/routers/pdf_tools.py)
- [backend/main_backend.py](file://backend/main_backend.py)
- [frontend/scripts/toolstate.js](file://frontend/scripts/toolstate.js)
- [frontend/tools/shared/progress.js](file://frontend/tools/shared/progress.js)
- [frontend/scripts/mobileJobMirror.js](file://frontend/scripts/mobileJobMirror.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [System Architecture](#system-architecture)
3. [Adding Files to the Processing Queue](#adding-files-to-the-processing-queue)
4. [Job Lifecycle](#job-lifecycle)
5. [Progress Monitoring Through SSE](#progress-monitoring-through-sse)
6. [Cancellation, Pause, Resume, and Recovery](#cancellation-pause-resume-and-recovery)
7. [Frontend Progress Interface](#frontend-progress-interface)
8. [Batch Organization and Parallelism](#batch-organization-and-parallelism)
9. [Error Handling and Troubleshooting](#error-handling-and-troubleshooting)
10. [Performance Considerations](#performance-considerations)
11. [Best Practices](#best-practices)

## Introduction
ToolCEO processes files through a backend job system that separates submission from execution. Each tool returns an immediate job identifier while the actual conversion runs in background threads. The frontend tracks jobs using Server-Sent Events (SSE), displays per-job progress, and provides download or extraction actions once processing completes.

The queue is not a traditional priority queue. Instead, ToolCEO uses a bounded thread pool executor so multiple tools can run concurrently without overwhelming CPU or native libraries. Job ordering is approximately first-in, first-out for available worker slots, with no explicit priority field exposed by the current implementation.

## System Architecture
ToolCEO’s batch system has three main layers:

- **Backend job registry:** An in-memory store holds every active job, its state, progress, result bytes, cancellation signal, and optional metadata such as destination directory and compression statistics.
- **Background executor:** A `ThreadPoolExecutor` runs long-running tool operations outside the FastAPI request-response path.
- **Progress and download endpoints:** SSE streaming returns live status until a job reaches a terminal state, after which the same job ID can be used to download the output file.

```mermaid
graph TB
    Client["Frontend tool UI"] --> Router["FastAPI router<br/>e.g. /pdf/*"]
    Router --> Registry["In-memory job registry"]
    Router --> Executor["Thread pool executor"]
    Executor --> Engine["Tool engine function"]
    Engine --> Registry
    Registry --> SSE["/api/progress/{job_id}"]
    Registry --> Download["/api/download/{job_id}"]
    SSE --> Client
    Download --> Client
```

**Diagram sources**
- [backend/routers/pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [backend/jobs.py:1-120](file://backend/jobs.py#L1-L120)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

**Section sources**
- [backend/jobs.py:1-120](file://backend/jobs.py#L1-L120)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [backend/routers/pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)

## Adding Files to the Processing Queue
### Single-file tool submission
Most tool endpoints follow the same pattern:

1. Read the uploaded file(s).
2. Create a new job in the registry.
3. Submit the engine function to the shared thread pool.
4. Return HTTP 202 Accepted with a `job_id`.

This means adding one file does not block the user interface; the UI immediately begins monitoring the returned job.

### Multiple-file tools
Some tools accept multiple files directly in one request. For example, the PDF merge endpoint accepts a list of files and submits one job that combines them into a single output. In this case, “multiple files” are grouped into one logical job rather than separate queue entries.

### Queuing many independent files
To submit many independent files as separate jobs, call each tool’s endpoint separately and retain every returned `job_id`. The frontend’s background job manager stores each job by its ID and renders a card per job.

**Section sources**
- [backend/routers/pdf_tools.py:110-160](file://backend/routers/pdf_tools.py#L110-L160)
- [backend/routers/pdf_tools.py:160-200](file://backend/routers/pdf_tools.py#L160-L200)
- [frontend/scripts/toolstate.js:100-170](file://frontend/scripts/toolstate.js#L100-L170)

## Job Lifecycle
A job moves through well-defined states managed by the registry.

| State | Meaning | Typical transition |
|---|---|---|
| `pending` | Job created but not yet running | Created by registry |
| `running` | Background work started | First progress update or background execution |
| `done` | Conversion succeeded with result bytes | Engine returns successfully |
| `error` | Conversion failed or was cancelled | Exception or cancellation API |

The key lifecycle fields include:

- `id`: Unique job identifier.
- `state`: Current lifecycle phase.
- `progress`: Integer percentage from 0 to 100.
- `result`: Output bytes when successful.
- `filename`: Suggested download filename.
- `media_type`: MIME type for the response.
- `destination_dir`, `original_size`, `compressed_size`, `saved_percent`: Optional metadata set by specific tools.
- `cancelled`: Whether cancellation was requested.
- `cancel_event`: Thread-safe signal checked by cancellable engines.
- `created_at`, `updated_at`: Monotonic timestamps for progress smoothing and staleness checks.

```mermaid
flowchart TD
    Start(["Create job"]) --> Pending["State: pending"]
    Pending --> Running["State: running<br/>Progress increases"]
    Running --> Done["State: done<br/>Result bytes available"]
    Running --> Error["State: error<br/>Error message stored"]
    Cancelled["Cancel requested"] --> Error
    Done --> End(["Terminal"])
    Error --> End
```

**Diagram sources**
- [backend/jobs.py:20-60](file://backend/jobs.py#L20-L60)
- [backend/jobs.py:80-120](file://backend/jobs.py#L80-L120)
- [backend/routers/pdf_tools.py:40-70](file://backend/routers/pdf_tools.py#L40-L70)

**Section sources**
- [backend/jobs.py:20-60](file://backend/jobs.py#L20-L60)
- [backend/jobs.py:60-120](file://backend/jobs.py#L60-L120)
- [backend/routers/pdf_tools.py:40-70](file://backend/routers/pdf_tools.py#L40-L70)

## Progress Monitoring Through SSE
### Endpoint contract
The progress endpoint streams events for a single job:

- **GET `/api/progress/{job_id}`**
  - Returns `text/event-stream`.
  - Emits JSON payloads containing `state`, `progress`, and optional fields.
  - Stops automatically when the job reaches `done` or `error`.
  - Returns a `Job not found` error event if the job ID does not exist.

When a job finishes successfully, the SSE payload may include:

- `filename`
- `media_type`
- `original_size`
- `compressed_size`
- `saved_percent`
- `destination_dir`

When a job fails, the payload includes an `error` message.

### Event stream behavior
The server polls the registry snapshot roughly every 0.25 seconds. It does not use a push channel for progress updates; instead, it yields events while the generator loop remains alive. Clients should keep the connection open until a terminal state arrives.

```mermaid
sequenceDiagram
    participant Frontend as "Frontend"
    participant SSE as "/api/progress/{job_id}"
    participant Registry as "Job registry"
    participant Worker as "Background worker"

    Frontend->>SSE: Open SSE stream
    loop Every ~0.25 seconds
        SSE->>Registry: Snapshot(job_id)
        Registry-->>SSE: {state, progress, ...}
        SSE-->>Frontend: data: {state, progress, ...}
    end
    Note over Worker: Long-running tool execution
    Worker->>Registry: set_done()
    SSE-->>Frontend: Terminal state
    Frontend->>SSE: Close stream
```

**Diagram sources**
- [backend/routers/sse_progress.py:15-60](file://backend/routers/sse_progress.py#L15-L60)
- [backend/jobs.py:60-120](file://backend/jobs.py#L60-L120)

**Section sources**
- [backend/routers/sse_progress.py:1-60](file://backend/routers/sse_progress.py#L1-L60)
- [backend/jobs.py:60-120](file://backend/jobs.py#L60-L120)

## Cancellation, Pause, Resume, and Recovery
### Cancellation
Cancellation is supported at both the backend and frontend:

1. The frontend calls `/api/cancel/{job_id}`.
2. The backend marks the job cancelled and sets its state to `error`.
3. The frontend closes the SSE connection and removes the job from local state.
4. The mobile mirror unlinks the paired phone session after a short delay.

Tools that check `is_cancelled` during long operations can stop early. Tools that do not check cancellation will continue until completion or exception, even though the job appears cancelled in the registry.

### Pause and resume
There is no explicit pause/resume mechanism in the current codebase. Jobs are either running, queued by thread availability, completed, or errored. To simulate pausing, a client could stop updating its UI or close its SSE connection, but the backend continues processing unless the tool explicitly checks cancellation.

### Recovery from interrupted jobs
The job registry is in-memory, so process restarts lose all jobs. However, the frontend preserves some background job state locally while the app is open. When a real `jobId` is received, the frontend links it to the existing UI job and mirrors it to a paired phone session.

Recovery options are limited:

- If the SSE connection drops before completion, reconnect to `/api/progress/{job_id}` to resume monitoring.
- If the backend process restarts, the old `job_id` becomes invalid because the registry is gone.
- Completed results are only downloadable while the backend process is still running.

```mermaid
flowchart TD
    UserClick["User clicks cancel"] --> CancelAPI["POST /api/cancel/{job_id}"]
    CancelAPI --> SetCancelled["Set cancelled flag and error state"]
    SetCancelled --> CloseSSE["Frontend closes SSE"]
    CloseSSE --> RemoveUI["Remove job from UI"]
    RemoveUI --> UnlinkPhone["Unlink mirrored phone session"]
```

**Diagram sources**
- [backend/routers/sse_progress.py:62-75](file://backend/routers/sse_progress.py#L62-L75)
- [backend/jobs.py:100-120](file://backend/jobs.py#L100-L120)
- [frontend/scripts/toolstate.js:201-240](file://frontend/scripts/toolstate.js#L201-L240)
- [frontend/scripts/mobileJobMirror.js:40-96](file://frontend/scripts/mobileJobMirror.js#L40-L96)

**Section sources**
- [backend/routers/sse_progress.py:62-75](file://backend/routers/sse_progress.py#L62-L75)
- [backend/jobs.py:80-120](file://backend/jobs.py#L80-L120)
- [frontend/scripts/toolstate.js:201-240](file://frontend/scripts/toolstate.js#L201-L240)
- [frontend/scripts/mobileJobMirror.js:40-96](file://frontend/scripts/mobileJobMirror.js#L40-L96)

## Frontend Progress Interface
The frontend maintains two primary progress views:

1. **Per-tool drop-zone overlay:** A circular progress ring inside the tool’s upload area.
2. **Background job bar:** A draggable panel listing all visible background jobs with progress bars, filenames, status badges, and action buttons.

### Drop-zone progress
The shared progress helper builds a ring, shows scanning or processing states, wires the cancel button, and updates the fill and percentage without rebuilding the overlay on every event. It also guards against showing progress for a tool that is no longer active.

### Background job bar
The background job manager:

- Stores jobs in a map keyed by `jobId` or a generated client ID.
- Picks a fallback job when none is explicitly provided.
- Hides duplicate progress cards for the currently active tool.
- Renders completion or failure notifications based on whether the user is on the owning tool.
- Debounces rendering using `requestAnimationFrame`.
- Supports Save As, View Tool, and dismiss actions.

```mermaid
classDiagram
    class JobRegistry {
        +create_job()
        +get_job_snapshot()
        +set_progress()
        +set_done()
        +set_error()
        +cancel_job()
        +is_cancelled()
    }

    class SSEProgressRouter {
        +stream_progress()
        +cancel_job_endpoint()
        +download_result()
    }

    class FrontendJobManager {
        +setBgJob()
        +getBgJob()
        +clearBgJob()
        +syncBgJobBar()
    }

    class ProgressOverlay {
        +showProgress()
        +updateProgress()
        +showDownload()
        +showError()
    }

    JobRegistry <.. SSEProgressRouter : "reads snapshots"
    FrontendJobManager <.. SSEProgressRouter : "subscribes via SSE"
    FrontendJobManager <.. ProgressOverlay : "drives UI state"
```

**Diagram sources**
- [backend/jobs.py:1-120](file://backend/jobs.py#L1-L120)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [frontend/scripts/toolstate.js:1-120](file://frontend/scripts/toolstate.js#L1-L120)
- [frontend/tools/shared/progress.js:1-120](file://frontend/tools/shared/progress.js#L1-L120)

**Section sources**
- [frontend/tools/shared/progress.js:1-120](file://frontend/tools/shared/progress.js#L1-L120)
- [frontend/scripts/toolstate.js:1-120](file://frontend/scripts/toolstate.js#L1-L120)
- [frontend/scripts/toolstate.js:240-400](file://frontend/scripts/toolstate.js#L240-L400)

## Batch Organization and Parallelism
### How concurrency works
The shared executor uses a thread pool whose size is calculated as follows:

- Default workers: between 4 and 8, clamped to the number of CPU cores.
- Override: environment variable `TOOLCEO_MAX_PARALLEL_JOBS`.
- Minimum: 1.
- Purpose: avoid unbounded fanout while allowing real background work to proceed in parallel.

This means a large batch is not processed strictly sequentially. Several jobs may execute simultaneously depending on available workers and how much time they spend waiting on I/O or native libraries versus doing Python-side work.

### Estimated completion time
The current implementation does not compute or publish estimated completion times. Progress percentages are driven by:

- Explicit progress updates from tool engines.
- A background monitor that gently increments visible progress for long native phases.
- Final transitions to `done` or `error`.

Clients should not assume that progress is linear. A useful heuristic is to treat progress as a completion indicator rather than a precise ETA source.

### Organizing large batches
Recommended approaches:

- Group related conversions into individual tool requests where the tool supports multiple inputs.
- Keep unrelated conversions as separate jobs so they can be monitored independently.
- Avoid submitting thousands of tiny synchronous jobs at once; prefer batching where the tool allows it.
- Use the background job bar to track multiple concurrent jobs.
- Do not rely on strict FIFO ordering across tools; order is best-effort within the worker pool.

**Section sources**
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/jobs.py:30-60](file://backend/jobs.py#L30-L60)
- [frontend/scripts/toolstate.js:240-400](file://frontend/scripts/toolstate.js#L240-L400)

## Error Handling and Troubleshooting
### Backend errors
Errors raised by tool engines are caught by the shared runner and converted into a job error state with a string message. The SSE stream then reports `state: "error"` with the error text.

Common causes include:

- Invalid input files.
- Missing dependencies or native tools.
- Permission errors writing temporary or output files.
- Corrupted archives or protected PDFs.
- Network or subprocess failures when external tools are involved.

### Download errors
The download endpoint waits up to 10 seconds for a running job to finish before returning the file. If the job is missing, not ready, not finished, or lacks result bytes, it returns a 404-style error. Unexpected exceptions become a 500 error with a logged traceback.

### Frontend error handling
The shared progress module:

- Shows an error overlay with a readable message.
- Prevents updates from one tool overwriting another tool’s UI.
- Handles save failures inline without destroying the download card.
- Disables retry buttons until the user retries.

### Stuck jobs
Symptoms and likely causes:

| Symptom | Likely cause | Recommended action |
|---|---|---|
| Progress stays at a fixed value | Native library does not report granular milestones | Wait for background monitor; it smooths progress between 1% and 94% |
| Progress never reaches 100 | Engine did not call `set_done` | Check tool engine logs or cancel and resubmit |
| SSE disconnects before completion | Browser tab closed, network loss, or backend restart | Reconnect to `/api/progress/{job_id}` if the backend is still running |
| Job disappears after restart | In-memory registry lost | Resubmit the operation |
| Cancel button does nothing | Tool does not check cancellation | Cancel again; if still stuck, restart the backend process |
| Download returns 404 | Job not ready, already cleaned, or backend restarted | Verify SSE reached `done`; resubmit if necessary |

```mermaid
flowchart TD
    Observe["Observe job state"] --> Terminal{"Terminal state?"}
    Terminal -->|Yes| Success{"State is done?"}
    Terminal -->|No| Waiting["Keep SSE connected"]
    Success --> Download["Call /api/download/{job_id}"]
    Download --> Saved["Save or extract result"]
    Waiting --> StillRunning{"Still running?"}
    StillRunning -->|Yes| Waiting
    StillRunning -->|No| Failed{"State is error?"}
    Failed -->|Yes| Inspect["Read error message from SSE"]
    Inspect --> RetryOrCancel["Retry operation or cancel job"]
    Failed -->|No| Lost["Job no longer exists"]
    Lost --> Resubmit["Resubmit the operation"]
```

**Diagram sources**
- [backend/routers/sse_progress.py:15-60](file://backend/routers/sse_progress.py#L15-L60)
- [backend/routers/sse_progress.py:77-128](file://backend/routers/sse_progress.py#L77-L128)
- [frontend/tools/shared/progress.js:556-640](file://frontend/tools/shared/progress.js#L556-L640)

**Section sources**
- [backend/routers/sse_progress.py:15-128](file://backend/routers/sse_progress.py#L15-L128)
- [frontend/tools/shared/progress.js:556-640](file://frontend/tools/shared/progress.js#L556-L640)

## Performance Considerations
### Thread pool sizing
The default worker count balances throughput and resource usage. Most ToolCEO jobs spend meaningful time in native libraries or external tools, so keeping the pool small avoids excessive contention. Increase `TOOLCEO_MAX_PARALLEL_JOBS` only if you understand your workload and have sufficient CPU and memory headroom.

### SSE overhead
Each SSE connection polls the registry every 0.25 seconds. Many simultaneous connections increase polling frequency. Prefer reusing a single SSE connection per job and closing it promptly when the job finishes or the user navigates away.

### Memory usage
Completed job results remain in memory until the job object is removed from the registry. The frontend clears its local job entry when the user dismisses or saves a result, but the backend retains the full output bytes until process restart or explicit cleanup logic is added.

### Windows SSE disconnection handling
The backend wrapper patches asyncio transport behavior on Windows to suppress `ConnectionResetError` when clients close SSE connections abruptly. This reduces noisy stack traces during normal disconnects.

**Section sources**
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/routers/sse_progress.py:15-60](file://backend/routers/sse_progress.py#L15-L60)
- [backend/main_backend.py:1-40](file://backend/main_backend.py#L1-L40)

## Best Practices
### Adding batches
- Treat each independent conversion as a separate job when you need individual tracking.
- Use multi-input endpoints when the tool supports grouping, such as merging PDFs.
- Store every returned `job_id` so you can monitor, cancel, or download each item.
- Avoid submitting extremely large bursts without rate limiting in your own application layer.

### Monitoring progress
- Keep the SSE connection open until the terminal state.
- Handle both `done` and `error` states.
- Use the filename and media type from the final SSE payload before downloading.
- Show indeterminate progress when scanning but switch to deterministic progress once the engine starts reporting values.

### Managing resources
- Limit concurrent submissions according to available CPU and memory.
- Close SSE connections when the user leaves a tool.
- Monitor the background job bar for stalled jobs.
- Restart the backend only as a last resort because it clears all in-memory jobs.

### Cancelling safely
- Call the cancel endpoint before dismissing the UI.
- Expect cancellation to set the job state to `error`.
- Understand that cancellation is cooperative: tools must check the cancellation signal to stop early.

### Designing new tools
- Create a job before starting heavy work.
- Emit progress updates where possible.
- Wrap engine calls with the shared runner so errors map cleanly to job errors.
- Mark outputs with appropriate filenames and MIME types.
- Respect cancellation checks during long loops or subprocess calls.