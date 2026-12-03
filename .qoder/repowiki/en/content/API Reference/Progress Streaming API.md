# Progress Streaming API

<cite>
**Referenced Files in This Document**
- [sse_progress.py](file://backend/routers/sse_progress.py)
- [jobs.py](file://backend/jobs.py)
- [main_backend.py](file://backend/main_backend.py)
- [job_executor.py](file://backend/job_executor.py)
- [progress.js](file://frontend/tools/shared/progress.js)
- [toolstate.js](file://frontend/scripts/toolstate.js)
- [mobileJobMirror.js](file://frontend/scripts/mobileJobMirror.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [API Reference](#api-reference)
6. [SSE Event Schema](#sse-event-schema)
7. [Connection Lifecycle and Reconnection](#connection-lifecycle-and-reconnection)
8. [Client Implementation Examples](#client-implementation-examples)
9. [Browser Compatibility, Proxies, and Timeouts](#browser-compatibility-proxies-and-timeouts)
10. [Performance Considerations](#performance-considerations)
11. [Troubleshooting Guide](#troubleshooting-guide)
12. [Conclusion](#conclusion)

## Introduction
This document describes ToolCEO’s real-time progress streaming system for long-running file conversions. The backend exposes Server-Sent Events (SSE) so clients can observe job state changes, progress percentages, cancellation results, and final download links without polling repeatedly.

The implementation is built around:
- A FastAPI router that streams SSE events and serves the completed file.
- An in-memory job registry that tracks job state, progress, result bytes, and optional compression metadata.
- A background job executor that runs native or CPU-bound work in a bounded thread pool.
- Frontend helpers that connect to SSE, update UI rings and cards, call cancel endpoints, and retrieve downloads.

## Project Structure
The relevant codebase spans backend Python routers, shared job state, and frontend JavaScript utilities.

```mermaid
graph TB
  subgraph "Backend"
    SSE["sse_progress.py<br/>GET /progress<br/>POST /cancel<br/>GET /download"]
    Jobs["jobs.py<br/>In-memory Job store"]
    Executor["job_executor.py<br/>ThreadPoolExecutor"]
    Runner["Tool engines<br/>set_progress/set_done/set_error"]
    Uvicorn["main_backend.py<br/>Uvicorn server"]
  end

  subgraph "Frontend"
    ProgressJS["progress.js<br/>Progress ring UI"]
    ToolState["toolstate.js<br/>Background job bar + SSE lifecycle"]
    MobileMirror["mobileJobMirror.js<br/>Phone session bridge"]
  end

  Client["Browser or external client"] --> SSE
  SSE --> Jobs
  Runner --> Jobs
  ToolState --> SSE
  ProgressJS --> ToolState
  ToolState --> MobileMirror
  Uvicorn --> SSE
  Executor --> Runner
```

**Diagram sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [progress.js:1-200](file://frontend/tools/shared/progress.js#L1-L200)
- [toolstate.js:1-200](file://frontend/scripts/toolstate.js#L1-L200)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)

**Section sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [progress.js:1-200](file://frontend/tools/shared/progress.js#L1-L200)
- [toolstate.js:1-200](file://frontend/scripts/toolstate.js#L1-L200)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)

## Core Components
- **SSE Progress Router**: Streams progressive updates until a terminal state, cancels jobs, and returns completed files.
- **Job Registry**: Stores job objects with state, percentage, error messages, result bytes, filename, media type, destination directory, and optional compression statistics.
- **Job Executor**: Provides a bounded `ThreadPoolExecutor` for running long-running tool logic.
- **Frontend Progress Helpers**: Render circular progress indicators, wire cancel buttons, and coordinate background job bars.
- **Background Job State Manager**: Tracks active jobs, manages SSE connections, calls cancel endpoints, and renders status cards.
- **Mobile Mirror Bridge**: Links desktop jobs to paired phone sessions for synchronized UI behavior.

**Section sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [progress.js:1-200](file://frontend/tools/shared/progress.js#L1-L200)
- [toolstate.js:1-200](file://frontend/scripts/toolstate.js#L1-L200)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)

## Architecture Overview
The conversion workflow follows this flow:
1. The frontend submits a conversion task and receives a job identifier.
2. It opens an SSE connection to stream progress.
3. Background tools update progress via the job registry.
4. When complete, the frontend fetches the generated file.
5. Cancellation requests are sent through a dedicated endpoint.

```mermaid
sequenceDiagram
  participant Browser as "Browser Client"
  participant ToolUI as "progress.js / toolstate.js"
  participant Backend as "FastAPI / sse_progress.py"
  participant Jobs as "jobs.py Job Store"
  participant Engine as "Tool engine"

  Browser->>ToolUI: "Start conversion"
  ToolUI->>Backend: "Submit conversion request"
  Backend-->>ToolUI: "Return jobId"
  ToolUI->>Backend: "GET /api/progress/{jobId}"
  Backend->>Jobs: "get_job_snapshot(jobId)"
  loop Every ~250 ms
    Backend-->>ToolUI: "data: {state, progress[, error, metadata]}"
  end
  Engine->>Jobs: "set_progress(...), set_done(...) or set_error(...)"
  ToolUI->>Backend: "GET /api/download/{jobId}"
  Backend->>Jobs: "get_job_snapshot(include_result=True)"
  Backend-->>Browser: "File bytes"
```

**Diagram sources**
- [sse_progress.py:18-128](file://backend/routers/sse_progress.py#L18-L128)
- [jobs.py:68-162](file://backend/jobs.py#L68-L162)
- [toolstate.js:201-260](file://frontend/scripts/toolstate.js#L201-L260)

## API Reference

### GET `/api/progress/{job_id}`
Streams Server-Sent Events until the job reaches a terminal state.

| Aspect | Specification |
|---|---|
| Method | `GET` |
| Path | `/api/progress/{job_id}` |
| URL parameter | `job_id`: string returned by the conversion submission endpoint |
| Response media type | `text/event-stream` |
| Cache behavior | `Cache-Control: no-cache` |
| Proxy buffering | `X-Accel-Buffering: no` |
| Update interval | Approximately every 250 milliseconds while the job is running |
| Termination conditions | Stream ends when `state` becomes `done` or `error`, or when the job is not found |
| Error responses | Returns an SSE event with `state: "error"` and `error: "Job not found"` if the job does not exist |

**Important notes:**
- The stream remains open; do not treat the HTTP response as immediately successful.
- Terminal events (`done`, `error`) close the stream.
- Optional completion metadata may be present only when tools set it.

**Section sources**
- [sse_progress.py:18-56](file://backend/routers/sse_progress.py#L18-L56)

### POST `/api/cancel/{job_id}`
Requests cancellation of a running background job.

| Aspect | Specification |
|---|---|
| Method | `POST` |
| Path | `/api/cancel/{job_id}` |
| URL parameter | `job_id`: string of the target job |
| Request body | None required |
| Success response | `{"ok": true, "cancelled": boolean}` |
| Cancellation semantics | Marks the job cancelled and transitions it to an error state with a cancellation message |

Behavior details:
- If the job is already finished or failed, `cancelled` may be `false`.
- Clients should continue reading the existing SSE stream because cancellation produces a terminal `error` event.
- The frontend also aborts any local SSE object and clears background job state after calling this endpoint.

**Section sources**
- [sse_progress.py:59-66](file://backend/routers/sse_progress.py#L59-L66)
- [jobs.py:164-200](file://backend/jobs.py#L164-L200)
- [toolstate.js:201-240](file://frontend/scripts/toolstate.js#L201-L240)

### GET `/api/download/{job_id}`
Returns the completed output file for a finished job.

| Aspect | Specification |
|---|---|
| Method | `GET` |
| Path | `/api/download/{job_id}` |
| URL parameter | `job_id`: string of the completed job |
| Response content | Binary file bytes |
| Media type | `media_type` from the job record, defaulting to PDF-like application types |
| Content-Disposition | Safe ASCII or RFC 5987 encoded filename |
| Status codes | `200` on success, `404` when the job is missing/not ready, `500` for unexpected errors |

Behavior details:
- If the job exists but is still running, the endpoint waits up to approximately 10 seconds for completion before returning `404`.
- If no result is available, or the job is not in the `done` state, the endpoint returns `404`.
- Missing extensions are inferred based on MIME type: ZIP files receive `.zip`; other binary outputs receive `.bin`.

**Section sources**
- [sse_progress.py:69-128](file://backend/routers/sse_progress.py#L69-L128)

## SSE Event Schema
Every SSE message uses the standard `data:` field containing a JSON payload.

### Common fields
| Field | Type | Meaning |
|---|---|---|
| `state` | string | One of `running`, `done`, or `error` |
| `progress` | integer | Percentage from 0 to 100 |
| `error` | string or omitted | Present when `state` is `error` or when the job is not found |

### Completion metadata
When `state` is `done`, these fields may be included if the tool sets them:

| Field | Type | Meaning |
|---|---|---|
| `filename` | string | Suggested download filename |
| `media_type` | string | MIME type used for the download response |
| `original_size` | number or omitted | Original input size when provided by tools such as image compressors |
| `compressed_size` | number or omitted | Output size after compression |
| `saved_percent` | number or omitted | Estimated space saved percentage |
| `destination_dir` | string or omitted | Destination directory when applicable |

### Event lifecycle examples

| Scenario | `state` | `progress` | Other fields | Stream behavior |
|---|---|---:|---|---|
| Active conversion | `running` | Increasing value between 0 and 100 | May include partial metadata if previously set | Continues until terminal state |
| Conversion succeeded | `done` | 100 | Includes completion metadata | Stream closes |
| Conversion failed | `error` | Final reported percentage | Includes `error` message | Stream closes |
| Unknown job ID | `error` | 0 | `error: "Job not found"` | Stream closes |

```mermaid
flowchart TD
  Start["Connect to /api/progress/{job_id}"] --> Poll["Read snapshot from job store"]
  Poll --> Found{"Job exists?"}
  Found -->|No| NotFound["Emit error event<br/>state=error, progress=0"]
  NotFound --> Close["Close stream"]
  Found --> BuildPayload["Build data payload<br/>state, progress, optional fields"]
  BuildPayload --> DoneCheck{"state is done or error?"}
  DoneCheck -->|Yes| EmitTerminal["Emit terminal event"]
  EmitTerminal --> Close
  DoneCheck -->|No| SendEvent["Send SSE event"]
  SendEvent --> Wait["Wait ~250 ms"]
  Wait --> Poll
```

**Diagram sources**
- [sse_progress.py:18-56](file://backend/routers/sse_progress.py#L18-L56)
- [jobs.py:68-162](file://backend/jobs.py#L68-L162)

**Section sources**
- [sse_progress.py:18-56](file://backend/routers/sse_progress.py#L18-L56)
- [jobs.py:68-162](file://backend/jobs.py#L68-L162)

## Connection Lifecycle and Reconnection
### Connection lifecycle
1. Create an `EventSource` connected to `/api/progress/{job_id}`.
2. Listen for `message` events and parse the JSON payload.
3. Update UI progress while `state` is `running`.
4. On `done`, stop updating and optionally trigger a download.
5. On `error`, display the error message and stop the stream.
6. Close the connection explicitly when navigating away or cancelling.

### Reconnection strategy
- The browser automatically reconnects `EventSource` on network interruptions unless the connection is closed intentionally.
- Because the stream is tied to a specific job, reconnection will resume from the current stored state rather than replaying history.
- Recommended client behavior:
  - Track whether the job reached a terminal state.
  - Do not reconnect after `done` or `error`.
  - Apply exponential backoff for transient failures outside normal `EventSource` behavior.
  - Invalidate the connection when the user navigates away from the tool or explicitly cancels the job.

### Timeout considerations
- There is no explicit server-side timeout on the SSE stream itself.
- Long-running jobs can keep the connection open indefinitely until completion or cancellation.
- Clients should implement:
  - Idle timeouts based on lack of progress updates.
  - Maximum lifetime limits per job.
  - Cancellation when the user leaves the page or switches tools.
- For proxy servers, ensure they allow long-lived HTTP streams and disable buffering that would block SSE delivery.

**Section sources**
- [sse_progress.py:18-56](file://backend/routers/sse_progress.py#L18-L56)
- [toolstate.js:201-240](file://frontend/scripts/toolstate.js#L201-L240)

## Client Implementation Examples

### JavaScript using `EventSource`
Recommended pattern:
- Connect to `/api/progress/{job_id}`.
- Parse each message payload.
- Handle `running`, `done`, and `error`.
- After `done`, call `/api/download/{job_id}` to retrieve the file.
- Call `/api/cancel/{job_id}` when the user cancels.
- Close the connection on navigation or completion.

Reference locations:
- Frontend constants and helpers live in [progress.js](file://frontend/tools/shared/progress.js#L1-L200).
- Background job lifecycle and cancel handling live in [toolstate.js](file://frontend/scripts/toolstate.js#L201-L260).

### Python using `aiohttp`
Recommended pattern:
- Use an asynchronous HTTP client capable of streaming text events.
- Read lines until the stream ends or a terminal state is received.
- Maintain a maximum read duration and cancel the request when needed.
- After receiving `done`, issue a separate download request.
- Cancel by issuing `POST /api/cancel/{job_id}`.

Note: Standard synchronous `requests` cannot consume SSE efficiently. Prefer `aiohttp.ClientSession.get` with streaming reads or a dedicated SSE library.

### Other languages
- **Go**: Use an HTTP client that supports streaming responses and read line-delimited `data:` fields.
- **Node.js**: Use `fetch` with readable streams or an SSE client library.
- **Curl**: Useful for debugging; read raw `data:` lines from the stream.

### Desktop and mobile integration
The desktop frontend coordinates background jobs, cancels them, and mirrors state to paired phone sessions. External clients should follow the same contract:
- Track job state independently.
- Treat cancellation as a terminal error.
- Download only after the job is confirmed `done`.

**Section sources**
- [progress.js:1-200](file://frontend/tools/shared/progress.js#L1-L200)
- [toolstate.js:201-260](file://frontend/scripts/toolstate.js#L201-L260)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)

## Browser Compatibility, Proxies, and Timeouts

### Browser compatibility
- `EventSource` is supported in all modern browsers.
- Internet Explorer is not supported; use a fallback or polyfill where necessary.
- Some embedded WebView environments may restrict persistent connections.

### Proxy configuration
- Reverse proxies must forward `text/event-stream`.
- Disable buffering for SSE paths. The server sends `X-Accel-Buffering: no`, which Nginx recognizes.
- Increase proxy timeout values for long-running conversions.
- Ensure upstream keepalive settings match expected job durations.

### Timeouts
- Client-side: enforce maximum job lifetime and idle thresholds.
- Server-side: consider adding health checks or heartbeat fields if jobs can stall without changing progress.
- Network layer: configure CDN, load balancer, and reverse proxy timeouts above the expected maximum conversion time.

**Section sources**
- [sse_progress.py:38-56](file://backend/routers/sse_progress.py#L38-L56)

## Performance Considerations

### SSE update frequency
- The server polls the job store approximately every 250 milliseconds.
- This provides smooth visual feedback while avoiding excessive event volume.
- Clients should coalesce UI updates, ideally per animation frame, to prevent layout thrashing.

### Job concurrency
- The backend uses a bounded thread pool sized according to CPU count and the `TOOLCEO_MAX_PARALLEL_JOBS` environment variable.
- Default worker count balances native tool execution with responsiveness.
- Tune `TOOLCEO_MAX_PARALLEL_JOBS` when many large conversions run concurrently.

### In-memory job store
- Jobs are stored in memory, making reads fast but ephemeral across process restarts.
- Avoid relying on long-lived job history; always start a new conversion after restart.

### Smooth progress helper
- A background monitor nudges progress for long native phases to avoid frozen rings.
- The `smooth_progress` context manager increments progress gradually toward a ceiling while blocking code executes.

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
    +bool cancelled
    +float created_at
    +float updated_at
  }

  class JobStore {
    +create_job() Job
    +get_job_snapshot(job_id, include_result) dict
    +set_progress(job_id, pct) void
    +set_done(job_id, result, filename, media_type) void
    +set_error(job_id, message) void
    +cancel_job(job_id) bool
    +set_cancelled(job_id) void
    +is_cancelled(job_id) bool
  }

  class SSEProgressRouter {
    +stream_progress(job_id) StreamingResponse
    +cancel_job_endpoint(job_id) dict
    +download_result(job_id) Response
  }

  class ThreadPoolExecutor {
    +max_workers int
    +submit(task) Future
  }

  SSEProgressRouter --> JobStore : "reads snapshots"
  JobStore --> Job : "manages"
  ThreadPoolExecutor --> JobStore : "used by tools"
```

**Diagram sources**
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [sse_progress.py:18-56](file://backend/routers/sse_progress.py#L18-L56)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Troubleshooting Guide

### SSE stream never closes
- Check whether the job reached `done` or `error`.
- Verify that the tool called `set_done` or `set_error`.
- Inspect the job store snapshot to confirm terminal state.
- Confirm that the frontend did not close the connection prematurely.

### Progress stays at a constant value
- Tools may not report granular progress during native operations.
- The background monitor nudges progress for long-running phases.
- Ensure `updated_at` is refreshed when progress changes.

### Cancellation has no effect
- Cancellation only affects jobs still running.
- Already completed or failed jobs cannot be cancelled.
- The job state transitions to an error state with a cancellation message.

### Download returns 404
- The job may still be running.
- The job may have failed.
- The job may have no result bytes attached.
- The frontend waits briefly before giving up when fetching immediately after receiving `done`.

### Windows disconnection errors
- The server patches asyncio transport behavior on Windows to suppress normal disconnect exceptions during SSE termination.

**Section sources**
- [sse_progress.py:59-128](file://backend/routers/sse_progress.py#L59-L128)
- [jobs.py:132-200](file://backend/jobs.py#L132-L200)
- [main_backend.py:10-45](file://backend/main_backend.py#L10-L45)

## Conclusion
ToolCEO’s progress streaming API provides a simple, efficient contract for observing long-running conversions. Clients connect once to an SSE endpoint, receive incremental progress updates, cancel jobs when needed, and retrieve completed files through a separate download endpoint. Proper client-side lifecycle management, proxy configuration, and timeout handling are essential for reliable operation in production environments.