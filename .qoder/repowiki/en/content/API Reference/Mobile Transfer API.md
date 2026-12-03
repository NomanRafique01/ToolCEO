# Mobile Transfer API

<cite>
**Referenced Files in This Document**
- [main.py](file://backend/main.py)
- [mobile_upload.py](file://backend/routers/mobile_upload.py)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
- [sse_progress.py](file://backend/routers/sse_progress.py)
- [mobileTransferModal.js](file://frontend/scripts/mobileTransferModal.js)
- [mobileJobMirror.js](file://frontend/scripts/mobileJobMirror.js)
- [mobileSession.js](file://frontend/scripts/mobileSession.js)
- [mobile_upload.js](file://frontend/mobile/mobile_upload.js)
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
ToolCEO’s mobile transfer system lets a mobile device send files directly into the desktop application’s active tool through a local Wi-Fi connection. The backend is a FastAPI service registered under `/api`, and the frontend provides two cooperating clients:

- **Desktop QR pairing client**: generates a session, displays a QR code, connects to the mobile upload page, mirrors desktop conversion jobs, and manages queue synchronization.
- **Mobile upload page**: renders a themed file picker, uploads selected files to the desktop, tracks upload progress, and mirrors job progress back to the phone.

The API centers on short-lived sessions that carry tool metadata, queued files, execution requests, and optional background-job mirroring. There is no user authentication; security relies on input validation, temporary file storage, strict MIME/extension handling, and LAN-local operation.

## Project Structure
The mobile transfer feature spans three layers:

| Layer | Responsibility | Key Files |
|---|---|---|
| Backend entry point | Registers CORS, health endpoints, and all routers including the mobile router | `backend/main.py` |
| Mobile router | Session lifecycle, file queues, execution coordination, progress, reordering, removal, disconnect, and mobile upload page hosting | `backend/routers/mobile_upload.py` |
| Job engine | In-memory job registry, progress tweening, cancellation, and result snapshots | `backend/jobs.py` |
| SSE progress router | Streams job progress and serves finished results | `backend/routers/sse_progress.py` |
| Desktop integration | QR panel, pairing, offline guard, tool switching guard, and job mirroring | `frontend/scripts/mobileTransferModal.js`, `frontend/scripts/mobileJobMirror.js`, `frontend/scripts/mobileSession.js` |
| Mobile upload page | Theme rendering, camera/gallery selection, upload orchestration, and job-mirror UI | `frontend/mobile/mobile_upload.js` |

```mermaid
graph TB
  subgraph "Desktop Frontend"
    DTM["mobileTransferModal.js"]
    DJM["mobileJobMirror.js"]
    DMS["mobileSession.js"]
  end

  subgraph "Backend FastAPI"
    MMAIN["main.py"]
    MRU["routers/mobile_upload.py"]
    JOBS["jobs.py"]
    SSE["routers/sse_progress.py"]
  end

  subgraph "Mobile Browser"
    MPAGE["mobile_upload.js<br/>Upload Page"]
  end

  DTW["ToolCEO Electron App"] --> MMAIN
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW

  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW

  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW

  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW

  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW

  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW

  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW

  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW

  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW

  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW

  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW

  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW

  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW

  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW

  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DTW --> DTW

  DTW --> DTW
  DTW --> DTW
  DTW --> DTW
  DT......
```

**Diagram sources**
- [main.py:156-199](file://backend/main.py#L156-L199)
- [mobile_upload.py:372-480](file://backend/routers/mobile_upload.py#L372-L480)
- [sse_progress.py:15-128](file://backend/routers/sse_progress.py#L15-L128)
- [mobileTransferModal.js:1-60](file://frontend/scripts/mobileTransferModal.js#L1-L60)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)
- [mobileSession.js:1-6](file://frontend/scripts/mobileSession.js#L1-L6)
- [mobile_upload.js:1-40](file://frontend/mobile/mobile_upload.js#L1-L40)

**Section sources**
- [main.py:1-199](file://backend/main.py#L1-L199)
- [mobile_upload.py:1-1340](file://backend/routers/mobile_upload.py#L1-L1340)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [mobileTransferModal.js:1-200](file://frontend/scripts/mobileTransferModal.js#L1-L200)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)
- [mobileSession.js:1-6](file://frontend/scripts/mobileSession.js#L1-L6)
- [mobile_upload.js:1-200](file://frontend/mobile/mobile_upload.js#L1-L200)

## Core Components
The mobile transfer system is built around these core runtime components:

| Component | Purpose | Lifecycle Scope |
|---|---|---|
| `SESSIONS` store | In-memory mapping of session IDs to session state, including tool metadata, queued files, execution requests, and job mirrors | 15-minute TTL with cleanup |
| Session directory | Temporary folder under the system temp directory for uploaded files | Deleted when the session expires |
| Job registry | Thread-safe in-memory registry of desktop conversion jobs | Active until process restart or explicit completion/cancellation |
| Job executor | ThreadPoolExecutor used by tools to run long-running work | App lifetime |
| SSE progress router | Streams job progress and serves completed results | Per-request streaming |
| Desktop pairing client | QR generation, offline guard, tool switching guard, job mirroring, and panel lifecycle | While the paired modal is open |
| Mobile upload page | Theme-aware file picker, camera/gallery support, upload pipeline, and mirrored job UI | While the phone tab is open |

Important implementation details:

- Sessions are created per active tool. The default tool is images-to-PDF unless overridden by the request.
- File picking is allowed to remain silent longer than normal heartbeats so gallery or camera selection does not immediately disconnect the phone.
- Upload progress from the phone is batch-scoped using a `batch_id`; later batches reset earlier progress.
- Jobs linked through the mirror endpoint are separate from sessions but share status polling via `/api/mobile/session/{session_id}/status`.
- The health endpoint marks ToolCEO as supporting the mobile transfer API.

**Section sources**
- [mobile_upload.py:16-38](file://backend/routers/mobile_upload.py#L16-L38)
- [mobile_upload.py:372-480](file://backend/routers/mobile_upload.py#L372-L480)
- [mobile_upload.py:482-555](file://backend/routers/mobile_upload.py#L482-L555)
- [mobile_upload.py:918-951](file://backend/routers/mobile_upload.py#L918-L951)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [sse_progress.py:15-128](file://backend/routers/sse_progress.py#L15-L128)
- [main.py:129-142](file://backend/main.py#L129-L142)

## Architecture Overview
The end-to-end workflow connects a desktop tool, a local FastAPI backend, and a mobile browser.

```mermaid
sequenceDiagram
  participant User as "Desktop User"
  participant Desktop as "Desktop Pairing Client"
  participant Backend as "FastAPI Mobile Router"
  participant Mobile as "Mobile Upload Page"
  participant Jobs as "Job Registry"

  User->>Desktop: Open Send from Phone
  Desktop->>Backend: POST /api/mobile/session/create
  Backend-->>Desktop: {session_id, url, local_ip, port, theme}
  Desktop->>Desktop: Render QR code with session URL
  User->>Mobile: Scan QR and open session URL
  Mobile->>Backend: POST /api/mobile/session/{id}/ping
  Backend-->>Mobile: {status, picking}
  Mobile->>Backend: POST /api/mobile/session/{id}/status (poll)
  Backend-->>Mobile: {files, status, job, theme}
  Mobile->>Backend: POST /api/mobile/upload/{id}
  Backend-->>Mobile: Upload result
  Mobile->>Backend: POST /api/mobile/session/{id}/transfer-progress
  Backend-->>Mobile: {progress}
  Mobile->>Backend: POST /api/mobile/session/{id}/execute
  Backend-->>Mobile: {pending_execution}
  Desktop->>Backend: POST /api/mobile/session/{id}/execute_ack
  Desktop->>Jobs: Start background job
  Desktop->>Backend: POST /api/mobile/session/{id}/job
  Mobile->>Backend: GET /api/mobile/session/{id}/status
  Backend-->>Mobile: {job: {state, progress, filename}}
  Mobile->>Backend: GET /api/progress/{job_id}
  Backend-->>Mobile: SSE progress stream
  Mobile->>Backend: GET /api/download/{job_id}
  Backend-->>Mobile: Completed file download
```

**Diagram sources**
- [mobileTransferModal.js:60-200](file://frontend/scripts/mobileTransferModal.js#L60-L200)
- [mobileUploadRouter:372-480](file://backend/routers/mobile_upload.py#L372-L480)
- [mobileUploadRouter:556-750](file://backend/routers/mobile_upload.py#L556-L750)
- [mobileUploadRouter:918-1050](file://backend/routers/mobile_upload.py#L918-L1050)
- [mobileUploadPage:1-200](file://frontend/mobile/mobile_upload.js#L1-L200)
- [sseProgressRouter:15-128](file://backend/routers/sse_progress.py#L15-L128)
- [jobRegistry:1-225](file://backend/jobs.py#L1-L225)

## Detailed Component Analysis

### Session Creation and QR Pairing
`POST /api/mobile/session/create` establishes a mobile session. It accepts optional JSON fields such as tool identity, display name, colors, icon, format labels, multi-file support flags, and accepted MIME attributes. If parsing fails, it falls back to defaults rather than rejecting the request.

Key behavior:

- Cleans up stale sessions older than 15 minutes.
- Sanitizes text, color, background, and icon values.
- Resolves supported formats based on the requested tool.
- Restricts camera exposure to tools that actually accept image inputs.
- Creates a temporary session directory under the system temp root.
- Returns the session ID, mobile upload URL, detected local IP, port, initial status, and theme payload.

Security notes:

- Icon validation rejects non-SVG content, oversized SVGs, script tags, and JavaScript URLs.
- Color and background values are restricted to safe hex or RGB patterns.
- Text fields are trimmed, stripped of control characters, and length-limited.
- Tool identifiers are sanitized to alphanumeric plus hyphen and underscore.

```mermaid
flowchart TD
  Start["POST /api/mobile/session/create"] --> Parse["Parse optional JSON body"]
  Parse --> Sanitize["Sanitize tool, labels, colors, icon, flags"]
  Sanitize --> ResolveMeta["Resolve format metadata for tool"]
  ResolveMeta --> ValidateCamera["Validate allows_camera against tool type"]
  ValidateCamera --> CreateDir["Create temporary session directory"]
  CreateDir --> DetectIP["Detect local LAN IP and port"]
  DetectIP --> StoreSession["Store session with status waiting"]
  StoreSession --> BuildURL["Build mobile upload URL"]
  BuildURL --> Return["Return session_id, url, ip, port, status, theme"]
```

**Diagram sources**
- [mobile_upload.py:372-480](file://backend/routers/mobile_upload.py#L372-L480)
- [mobile_upload.py:201-371](file://backend/routers/mobile_upload.py#L201-L371)

**Section sources**
- [mobile_upload.py:372-480](file://backend/routers/mobile_upload.py#L372-L480)
- [mobileTransferModal.js:60-200](file://frontend/scripts/mobileTransferModal.js#L60-L200)

### Session Status Polling
`GET /api/mobile/session/{session_id}/status` is the central polling endpoint for the mobile upload page. It returns:

- Session status and disconnect reason.
- Picking state.
- Pending and full file lists.
- Pending execution, clear, reorder, and remove signals.
- Transfer progress counters.
- Mirrored job snapshot if one is linked.
- Full theme payload.

If the session is missing, it returns a 404 error. Liveness checks may update status to `phone_disconnected` when the phone has been silent too long, except while files exist or the phone is actively picking.

```mermaid
flowchart TD
  Request["GET /api/mobile/session/{id}/status"] --> Lookup{"Session exists?"}
  Lookup -->|No| NotFound["404 Session expired or not found"]
  Lookup -->|Yes| Refresh["Refresh phone liveness"]
  Refresh --> ComputePending["Compute pending files after acked_until"]
  ComputePending --> ReadSignals["Read pending execution, clear, reorder, remove"]
  ReadSignals --> ReadProgress["Read transfer progress counters"]
  ReadProgress --> ReadJob["Read mirrored job snapshot"]
  ReadJob --> Theme["Attach theme payload"]
  Theme --> Response["Return session status and queue data"]
```

**Diagram sources**
- [mobile_upload.py:556-750](file://backend/routers/mobile_upload.py#L556-L750)
- [mobile_upload.py:482-555](file://backend/routers/mobile_upload.py#L482-L555)

**Section sources**
- [mobile_upload.py:482-555](file://backend/routers/mobile_upload.py#L482-L555)
- [mobile_upload.py:556-750](file://backend/routers/mobile_upload.py#L556-L750)
- [mobile_upload.js:1-200](file://frontend/mobile/mobile_upload.js#L1-L200)

### File Upload Operations
File uploads use `POST /api/mobile/upload/{session_id}`. The mobile upload page sends multipart form data containing selected files. The backend stores them in the session’s temporary directory and updates the session’s file queue accordingly.

Supported input characteristics:

- Files are stored in a per-session directory under the system temp root.
- The mobile page controls which file types are exposed through the `accept` attribute derived from theme metadata.
- Image tools can enable camera capture; document, archive, eBook, PDF-processing, and office tools explicitly disable it.
- There is no explicit global per-file size limit enforced in the analyzed code paths. Clients should still respect practical limits and network conditions.
- Content validation focuses on safe SVG icons and strict format metadata rather than deep binary inspection.

Because the exact upload handler is split across the large mobile router file, the important contract is:

- Mobile clients call `/api/mobile/upload/{session_id}` with multipart form data.
- The server records the uploaded file path and metadata in `sess.files`.
- The desktop acknowledges ingestion through `/api/mobile/session/{session_id}/ack`.
- The mobile page clears its local list incrementally based on `acked_until`.

```mermaid
sequenceDiagram
  participant Mobile as "Mobile Upload Page"
  participant Backend as "Mobile Router"
  participant TempFS as "Temporary Session Directory"

  Mobile->>Backend: POST /api/mobile/upload/{session_id}
  Backend->>TempFS: Write uploaded file
  Backend->>Backend: Append file metadata to session.files
  Backend-->>Mobile: Upload response
  Mobile->>Backend: POST /api/mobile/session/{id}/ack
  Backend-->>Mobile: {status, acked_until, files_count}
```

**Diagram sources**
- [mobile_upload.py:16-38](file://backend/routers/mobile_upload.py#L16-L38)
- [mobile_upload.py:372-480](file://backend/routers/mobile_upload.py#L372-L480)
- [mobile_upload.py:952-1050](file://backend/routers/mobile_upload.py#L952-L1050)
- [mobile_upload.js:1-200](file://frontend/mobile/mobile_upload.js#L1-L200)

**Section sources**
- [mobile_upload.py:16-38](file://backend/routers/mobile_upload.py#L16-L38)
- [mobile_upload.py:372-480](file://backend/routers/mobile_upload.py#L372-L480)
- [mobile_upload.py:952-1050](file://backend/routers/mobile_upload.py#L952-L1050)

### File Retrieval via Session Queue
There is no direct `GET /api/mobile/session/{session_id}/file/{file_index}` endpoint in the analyzed backend. Instead, file retrieval uses a queue-and-acknowledge pattern:

1. The mobile page polls `/api/mobile/session/{session_id}/status`.
2. The server returns only unacknowledged files starting after `acked_until`.
3. The desktop consumes the files and calls `/api/mobile/session/{session_id}/ack` with the number of ingested items.
4. The server advances `acked_until`, allowing the next batch to be polled.

This design avoids exposing raw filesystem paths directly and lets the desktop control ingestion pacing.

```mermaid
flowchart TD
  Poll["Mobile polls /api/mobile/session/{id}/status"] --> Receive["Receive pending files"]
  Receive --> DesktopIngest["Desktop ingests files"]
  DesktopIngest --> Ack["POST /api/mobile/session/{id}/ack"]
  Ack --> Advance["Server advances acked_until"]
  Advance --> NextBatch["Next poll returns remaining files"]
```

**Diagram sources**
- [mobile_upload.py:556-750](file://backend/routers/mobile_upload.py#L556-L750)
- [mobile_upload.py:952-1050](file://backend/routers/mobile_upload.py#L952-L1050)

**Section sources**
- [mobile_upload.py:556-750](file://backend/routers/mobile_upload.py#L556-L750)
- [mobile_upload.py:952-1050](file://backend/routers/mobile_upload.py#L952-L1050)

### Session Cleanup and Disconnect
Cleanup is handled through several endpoints depending on who initiates it:

| Endpoint | Initiator | Behavior |
|---|---|---|
| `DELETE /api/mobile/session/{session_id}` | Desktop | Marks the session as cancelled and tells the phone the session ended. |
| `POST /api/mobile/session/{session_id}/disconnect` | Mobile | Handles genuine page close; protects active picking, uploading, completed transfers, and existing files. |
| Stale session cleanup | Server | Removes sessions older than 15 minutes and deletes their temporary directories. |
| `POST /api/mobile/session/{session_id}/clear` | Desktop | Clears the queued file list and signals the mobile page. |
| `POST /api/mobile/session/{session_id}/desktop_clear` | Desktop | Resets queue, removes linked job mirror, increments clear epoch, and notifies the phone. |

```mermaid
stateDiagram-v2
  [*] --> Waiting
  Waiting --> Connected : "mobile ping"
  Connected --> Uploading : "upload started"
  Uploading --> Completed : "all files acked"
  Completed --> Connected : "more files picked"
  Connected --> Cancelled : "desktop delete"
  Connected --> PhoneDisconnected : "heartbeat stale"
  PhoneDisconnected --> Connected : "resume or picking"
  Uploading --> Cancelled : "desktop delete"
  Completed --> Cancelled : "desktop delete"
  Cancelled --> [*]
```

**Diagram sources**
- [mobile_upload.py:372-480](file://backend/routers/mobile_upload.py#L372-L480)
- [mobile_upload.py:482-555](file://backend/routers/mobile_upload.py#L482-L555)
- [mobile_upload.py:952-1050](file://backend/routers/mobile_upload.py#L952-L1050)

**Section sources**
- [mobile_upload.py:482-555](file://backend/routers/mobile_upload.py#L482-L555)
- [mobile_upload.py:952-1050](file://backend/routers/mobile_upload.py#L952-L1050)

### Job Execution and Progress Tracking
Tool execution is initiated through `POST /api/mobile/session/{session_id}/execute`. This endpoint does not start processing synchronously; instead, it records `pending_execution` so the desktop can pick it up and launch the actual tool. The mobile page then acknowledges receipt through `/api/mobile/session/{session_id}/execute_ack`.

Desktop-side job execution uses:

- `job_executor.py`: a thread pool for running long-running tool jobs.
- `jobs.py`: an in-memory job registry with states `pending`, `running`, `done`, and `error`.
- `sse_progress.py`: SSE streaming for live progress and a download endpoint for completed results.

The mobile upload page mirrors the desktop job by linking the job ID through `/api/mobile/session/{session_id}/job`. Subsequent status polls include a `job` snapshot, and the mobile page can also subscribe to SSE progress at `/api/progress/{job_id}` and download the finished file at `/api/download/{job_id}`.

```mermaid
sequenceDiagram
  participant Mobile as "Mobile Upload Page"
  participant Desktop as "Desktop Tool"
  participant Backend as "Mobile Router"
  participant Executor as "ThreadPoolExecutor"
  participant Jobs as "Job Registry"
  participant SSE as "SSE Progress"

  Mobile->>Backend: POST /api/mobile/session/{id}/execute
  Backend-->>Mobile: {pending_execution}
  Desktop->>Backend: POST /api/mobile/session/{id}/execute_ack
  Desktop->>Executor: Submit tool job
  Executor->>Jobs: create_job()
  Desktop->>Backend: POST /api/mobile/session/{id}/job
  Mobile->>Backend: GET /api/mobile/session/{id}/status
  Backend-->>Mobile: {job: snapshot}
  Mobile->>SSE: GET /api/progress/{job_id}
  SSE-->>Mobile: Streamed progress events
  Mobile->>SSE: GET /api/download/{job_id}
  SSE-->>Mobile: Completed file bytes
```

**Diagram sources**
- [mobile_upload.py:751-917](file://backend/routers/mobile_upload.py#L751-L917)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [sse_progress.py:15-128](file://backend/routers/sse_progress.py#L15-L128)

**Section sources**
- [mobile_upload.py:751-917](file://backend/routers/mobile_upload.py#L751-L917)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [sse_progress.py:15-128](file://backend/routers/sse_progress.py#L15-L128)

### Session Management Operations

#### Clear
`POST /api/mobile/session/{session_id}/clear` clears the mobile-side queue. It resets the file list, acknowledgment cursor, pending execution, and pending removals, then sets a pending-clear flag for synchronization.

#### Remove Single File
`POST /api/mobile/session/{session_id}/remove` removes one queued item by `file_id` or `filename`. It updates the file list, adjusts the acknowledgment cursor if needed, and queues a removal signal for the desktop.

#### Reorder
`POST /api/mobile/session/{session_id}/reorder` reorders the session’s file queue according to a list of filenames provided by the mobile page. It preserves unknown files at the end and forces re-ingestion by resetting `acked_until`.

#### Disconnect
`POST /api/mobile/session/{session_id}/disconnect` handles the mobile page closing. It protects active picking, uploads, completed transfers, and existing files from being treated as a hard disconnect.

#### Desktop-Driven Sync
- `POST /api/mobile/session/{session_id}/desktop_clear`: resets queue and linked job state.
- `POST /api/mobile/session/{session_id}/desktop_remove`: removes a specific file from the mobile view.
- `POST /api/mobile/session/{session_id}/desktop_remove_ack`: acknowledges desktop removal.

**Section sources**
- [mobile_upload.py:556-750](file://backend/routers/mobile_upload.py#L556-L750)
- [mobile_upload.py:751-917](file://backend/routers/mobile_upload.py#L751-L917)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)

### Authentication and Security Model
The mobile transfer API does not implement user authentication tokens, passwords, or signed sessions. Security relies on:

- Local-only operation over the detected LAN IP or loopback address.
- CORS configuration that permits all origins, credentials, methods, and headers in the main FastAPI app.
- Input sanitization for tool names, labels, colors, backgrounds, icons, and text.
- Strict camera exposure rules based on tool type and format metadata.
- Temporary file storage under the system temp directory with automatic cleanup of expired sessions.
- Safe SVG icon validation rejecting scripts and JavaScript URLs.

Clients should treat this API as intended for trusted local networks inside the ToolCEO application environment.

**Section sources**
- [main.py:113-127](file://backend/main.py#L113-L127)
- [mobile_upload.py:16-38](file://backend/routers/mobile_upload.py#L16-L38)
- [mobile_upload.py:201-371](file://backend/routers/mobile_upload.py#L201-L371)
- [mobile_upload.py:372-480](file://backend/routers/mobile_upload.py#L372-L480)

### Supported MIME Types and Format Metadata
Format metadata is resolved by tool ID through `_resolve_format_meta`. Examples include:

| Tool Family | Allowed Extensions | Accept Attribute | Camera Support |
|---|---|---|---|
| Images to PDF | PNG, JPG, JPEG, WebP, BMP, GIF, TIFF, SVG, AVIF, HEIC, HEIF | `image/*,...` | Yes |
| Image Compressor | JPG, PNG, WebP, AVIF, GIF, BMP, TIFF, ICO, HEIC, HEIF, SVG | `image/*,...` | Yes |
| JPG/PNG/WebP/SVG Convertors | Corresponding single format | `image/<format>,.<ext>` | Usually yes |
| PDF Tools | `.pdf` or `.pdf,.tceo` for encrypt | `application/pdf` | No |
| Office Formats | DOCX, XLSX, PPTX | Official MIME types | No |
| Text/OpenDocument/CSV | `.txt`, `.odt`, `.csv` | Plain text or CSV MIME types | No |
| eBooks | EPUB, MOBI, AZW3, FB2, RTF | eBook-specific extensions | No |
| Archives | ZIP, RAR, 7Z, TAR variants, ISO, CAB, and others | Archive MIME types or wildcards | No |
| Fallback | Any file | Wildcard | No |

The mobile upload page applies `theme.accept_attr` to its file input and hides camera controls when the tool does not allow image capture.

**Section sources**
- [mobile_upload.py:201-371](file://backend/routers/mobile_upload.py#L201-L371)
- [mobile_upload.js:1-200](file://frontend/mobile/mobile_upload.js#L1-L200)

### Error Response Formats
Most mobile router endpoints raise FastAPI HTTP exceptions with numeric status codes and a `detail` string. Common cases include:

| Condition | Status Code | Detail |
|---|---:|---|
| Missing or expired session | 404 | Session expired or not found |
| Invalid reorder order field | 400 | Order must be a list of filenames |
| Missing required remove identifier | 400 | `file_id` or `filename` required |
| Download not ready or missing | 404 | Job not ready or not found |
| SSE download failure | 500 | Wrapped exception message |
| Job not found during SSE stream | N/A in HTTP response | Event payload includes `state: error` |

Error responses generally follow the FastAPI default JSON structure with `detail`. SSE streams emit structured event payloads rather than HTTP errors.

**Section sources**
- [mobile_upload.py:556-750](file://backend/routers/mobile_upload.py#L556-L750)
- [mobile_upload.py:751-917](file://backend/routers/mobile_upload.py#L751-L917)
- [sse_progress.py:15-128](file://backend/routers/sse_progress.py#L15-L128)

### Mobile Client Integration Guide

#### QR Code Pairing Workflow
1. The desktop selects a tool and opens the Send from Phone panel.
2. The desktop calls `POST /api/mobile/session/create`.
3. The backend returns a session URL containing the session ID, tool, and timestamp.
4. The desktop renders a QR code encoding that URL.
5. The mobile device scans the QR code and opens the URL in a browser.
6. The mobile page calls `POST /api/mobile/session/{id}/ping` to mark itself connected.
7. The mobile page begins polling `GET /api/mobile/session/{id}/status`.

#### Offline Mode Handling
The desktop pairing client checks `navigator.onLine` before opening the mobile transfer panel and shows a warning when offline. This prevents creating a session when the desktop cannot reach the backend or when the user has no internet connection available.

#### Upload Flow
1. The mobile page loads the themed upload interface.
2. The user selects files from the gallery or camera.
3. The mobile page uploads files via `POST /api/mobile/upload/{session_id}`.
4. The mobile page reports byte-level progress via `POST /api/mobile/session/{session_id}/transfer-progress`.
5. The desktop acknowledges ingestion via `POST /api/mobile/session/{session_id}/ack`.
6. The mobile page clears acknowledged files from its local queue.

#### Job Mirror Flow
1. The desktop starts a background job and binds it to the active session through `POST /api/mobile/session/{session_id}/job`.
2. The mobile page polls `/api/mobile/session/{id}/status` and reads the embedded job snapshot.
3. For smoother progress, the mobile page subscribes to `GET /api/progress/{job_id}`.
4. When the job completes, the mobile page downloads the result through `GET /api/download/{job_id}`.
5. The mobile page dismisses the mirrored job through `POST /api/mobile/session/{session_id}/job_dismiss`.

```mermaid
flowchart TD
  OpenPanel["Open Send from Phone"] --> CheckOnline{"Online?"}
  CheckOnline -->|No| WarnOffline["Show offline warning"]
  CheckOnline -->|Yes| CreateSession["Create mobile session"]
  CreateSession --> ShowQR["Display QR code"]
  ShowQR --> ScanQR["Mobile scans QR"]
  ScanQR --> Ping["Mobile pings session"]
  Ping --> PollStatus["Poll session status"]
  PollStatus --> PickFiles["Pick files or camera"]
  PickFiles --> UploadFiles["Upload files"]
  UploadFiles --> TrackProgress["Track transfer progress"]
  TrackProgress --> ExecuteJob["Request desktop execution"]
  ExecuteJob --> MirrorJob["Mirror desktop job"]
  MirrorJob --> StreamProgress["Stream SSE progress"]
  StreamProgress --> DownloadResult["Download result"]
```

**Diagram sources**
- [mobileTransferModal.js:60-200](file://frontend/scripts/mobileTransferModal.js#L60-L200)
- [mobileSession.js:1-6](file://frontend/scripts/mobileSession.js#L1-L6)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)
- [mobile_upload.js:1-200](file://frontend/mobile/mobile_upload.js#L1-L200)
- [sse_progress.py:15-128](file://backend/routers/sse_progress.py#L15-L128)

**Section sources**
- [mobileTransferModal.js:60-200](file://frontend/scripts/mobileTransferModal.js#L60-L200)
- [mobileSession.js:1-6](file://frontend/scripts/mobileSession.js#L1-L6)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)
- [mobile_upload.js:1-200](file://frontend/mobile/mobile_upload.js#L1-L200)

## Dependency Analysis
The mobile transfer system has low coupling between frontend modules and moderate coupling between the mobile router and shared job infrastructure.

```mermaid
graph TB
  MMain["main.py"] --> MRU["routers/mobile_upload.py"]
  MRU --> JOBS["jobs.py"]
  MRU --> SSED["sse_progress.py"]
  DTW["desktop pairing<br/>mobileTransferModal.js"] --> MRU
  DJM["mobileJobMirror.js"] --> MRU
  MPAGE["mobile_upload.js"] --> MRU
  MPAGE --> SSED
  JOBS --> EXE["job_executor.py"]
```

**Diagram sources**
- [main.py:156-199](file://backend/main.py#L156-L199)
- [mobile_upload.py:1-30](file://backend/routers/mobile_upload.py#L1-L30)
- [sse_progress.py:1-15](file://backend/routers/sse_progress.py#L1-L15)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [mobileTransferModal.js:1-60](file://frontend/scripts/mobileTransferModal.js#L1-L60)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)
- [mobile_upload.js:1-40](file://frontend/mobile/mobile_upload.js#L1-L40)

Observations:

- `main.py` registers the mobile router without additional middleware beyond CORS and startup exception handling.
- The mobile router imports `get_job_snapshot` from `jobs.py` but does not import the SSE router directly; they share the same job registry.
- The desktop pairing client depends on `mobileJobMirror.js`, which is re-exported by `mobileSession.js`.
- The mobile upload page depends on backend endpoints for session status, uploads, progress, and SSE job streaming.

**Section sources**
- [main.py:156-199](file://backend/main.py#L156-L199)
- [mobile_upload.py:1-30](file://backend/routers/mobile_upload.py#L1-L30)
- [mobileJobMirror.js:1-96](file://frontend/scripts/mobileJobMirror.js#L1-L96)
- [mobileSession.js:1-6](file://frontend/scripts/mobileSession.js#L1-L6)

## Performance Considerations
- **Session TTL**: Sessions expire after 15 minutes. Expired sessions are removed along with their temporary directories.
- **Heartbeat timeout**: A phone that stops responding is marked disconnected after a short idle period, but file-picking silence is tolerated longer.
- **Transfer progress batching**: Each upload gets its own `batch_id`, preventing older progress events from overwriting newer uploads.
- **Job worker pool**: The default worker pool is bounded between 4 and 8 workers, tuned by CPU count and the `TOOLCEO_MAX_PARALLEL_JOBS` environment variable.
- **Progress tweening**: Background jobs receive smoothed progress updates to avoid freezing the UI during native or subprocess phases.
- **Temporary storage**: Uploaded files live in the system temp directory and are cleaned up automatically when sessions expire.

Recommendations for production-like usage:

- Monitor free disk space under the system temp directory for large mobile uploads.
- Limit concurrent uploads on the mobile side to avoid overwhelming the desktop ingestion pipeline.
- Use SSE progress for long-running conversions rather than polling the job registry continuously.
- Treat the mobile upload page as ephemeral; do not assume session persistence beyond 15 minutes.

**Section sources**
- [mobile_upload.py:16-38](file://backend/routers/mobile_upload.py#L16-L38)
- [mobile_upload.py:482-555](file://backend/routers/mobile_upload.py#L482-L555)
- [mobile_upload.py:918-1050](file://backend/routers/mobile_upload.py#L918-L1050)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)

## Troubleshooting Guide

### QR Code Does Not Load
- Ensure the backend is running and reachable.
- Verify the desktop pairing client can call `POST /api/mobile/session/create`.
- Confirm the returned `local_ip` and `port` are accessible from the mobile device’s Wi-Fi network.
- Check firewall settings if the mobile device cannot connect to the detected LAN IP.

### Mobile Page Shows “You Are Currently Offline”
- The desktop pairing client blocks opening the panel when `navigator.onLine` is false.
- Restore network connectivity and reopen the Send from Phone panel.

### Session Expires Immediately
- The session TTL is 15 minutes.
- The mobile page must keep calling `/api/mobile/session/{id}/ping` and/or `/api/mobile/session/{id}/picking`.
- If the phone is picking files, disconnection is delayed; a truly abandoned picker eventually expires.

### Files Do Not Appear on Desktop
- Confirm the mobile page called `/api/mobile/upload/{session_id}`.
- Confirm the desktop called `/api/mobile/session/{session_id}/ack` after ingestion.
- Check that `acked_until` advanced in the status response.
- If the desktop cleared the queue, check for `desktop_clear_epoch` or `pending_job_clear` signals.

### Upload Progress Is Stuck
- Ensure the mobile page calls `/api/mobile/session/{session_id}/transfer-progress`.
- Check that `batch_id` changes when starting a new upload.
- Verify the backend status is not already `uploading` with an older batch.

### Job Progress Stops Before Completion
- Check whether the backend’s background job monitor is incrementing visible progress.
- Confirm the job state is `running` and not cancelled.
- Subscribe to SSE progress at `/api/progress/{job_id}` for real-time updates.

### Download Fails After Job Completes
- Wait briefly for the job state to become `done`.
- Call `/api/download/{job_id}` after receiving a done event.
- If the job is missing or not ready, the endpoint returns a 404 error.

### Network Connectivity Issues
- Verify the backend health endpoint returns success.
- Confirm the mobile device can reach `http://{local_ip}:{port}`.
- Restart ToolCEO if the backend replaced another instance on the same local port.
- Retry failed fetch calls; the desktop pairing client includes retries for backend startup and port replacement.

**Section sources**
- [mobileTransferModal.js:60-200](file://frontend/scripts/mobileTransferModal.js#L60-L200)
- [mobile_upload.py:482-555](file://backend/routers/mobile_upload.py#L482-L555)
- [mobile_upload.py:918-1050](file://backend/routers/mobile_upload.py#L918-L1050)
- [sse_progress.py:15-128](file://backend/routers/sse_progress.py#L15-L128)
- [main.py:129-142](file://backend/main.py#L129-L142)

## Conclusion
ToolCEO’s mobile transfer API provides a focused, local-first protocol for pairing a mobile device with the desktop application. Its strength lies in tight integration between the desktop pairing UI, the mobile upload page, and the shared job registry. The system emphasizes safety through input sanitization, temporary file storage, format-aware camera gating, and clear session lifecycle management.

For integrators, the essential contract is:

- Create a session and render its QR URL.
- Let the mobile page ping and poll status.
- Upload files through the upload endpoint.
- Acknowledge ingestion to advance the queue.
- Trigger desktop execution and mirror the resulting job.
- Use SSE progress and download for long-running operations.
- Clean up through cancel, disconnect, clear, and remove endpoints.