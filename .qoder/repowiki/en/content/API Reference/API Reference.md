# API Reference

<cite>
**Referenced Files in This Document**
- [main.py](file://backend/main.py)
- [main_backend.py](file://backend/main_backend.py)
- [sse_progress.py](file://backend/routers/sse_progress.py)
- [mobile_upload.py](file://backend/routers/mobile_upload.py)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
- [pdf_tools.py](file://backend/routers/pdf_tools.py)
- [pdf_conversions.py](file://backend/routers/pdf_conversions.py)
- [archives_router.py](file://backend/tools/archives/router.py)
- [pdf_word_router.py](file://backend/tools/documents/pdf_convertor/pdf_word/router.py)
- [pdf_excel_router.py](file://backend/tools/documents/pdf_convertor/pdf_excel/router.py)
- [pdf_html_router.py](file://backend/tools/documents/pdf_convertor/pdf_html/router.py)
- [pdf_txt_router.py](file://backend/tools/documents/pdf_convertor/pdf_txt/router.py)
- [pdf_ppt_router.py](file://backend/tools/documents/pdf_convertor/pdf_ppt/router.py)
- [pdf_images_router.py](file://backend/tools/documents/pdf_convertor/pdf_images/router.py)
- [images_pdf_router.py](file://backend/tools/documents/pdf_convertor/images_pdf/router.py)
- [ebooks_router.py](file://backend/tools/ebooks/router.py)
- [docx_router.py](file://backend/tools/documents/docx_convertor/router.py)
- [pptx_router.py](file://backend/tools/documents/pptx_convertor/router.py)
- [xlsx_router.py](file://backend/tools/documents/xlsx_convertor/router.py)
- [txt_router.py](file://backend/tools/documents/txt_convertor/router.py)
- [odt_router.py](file://backend/tools/documents/odt_convertor/router.py)
- [csv_router.py](file://backend/tools/documents/csv_convertor/router.py)
- [image_compressor_router.py](file://backend/tools/images/image_compressor/router.py)
- [jpg_router.py](file://backend/tools/images/jpg_convertor/router.py)
- [png_router.py](file://backend/tools/images/png_convertor/router.py)
- [webp_router.py](file://backend/tools/images/webp_convertor/router.py)
- [svg_router.py](file://backend/tools/images/svg_convertor/router.py)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Base URL and Global Conventions](#base-url-and-global-conventions)
4. [Authentication, CORS, and Security](#authentication-cors-and-security)
5. [Progress Streaming and Result Downloads](#progress-streaming-and-result-downloads)
6. [Mobile Upload and Pairing API](#mobile-upload-and-pairing-api)
7. [Document Conversion APIs](#document-conversion-apis)
8. [Image Conversion and Compression APIs](#image-conversion-and-compression-apis)
9. [eBook Conversion API](#ebook-conversion-api)
10. [Archive Tools API](#archive-tools-api)
11. [Error Response Model](#error-response-model)
12. [Request Validation, File Limits, and MIME Types](#request-validation-file-limits-and-mime-types)
13. [Client Implementation Examples](#client-implementation-examples)
14. [Testing Strategies and Mocks](#testing-strategies-and-mocks)
15. [Development Server Setup](#development-server-setup)
16. [Performance and Concurrency Characteristics](#performance-and-concurrency-characteristics)
17. [Troubleshooting Guide](#troubleshooting-guide)
18. [Conclusion](#conclusion)

## Introduction
ToolCEO exposes a local FastAPI backend that orchestrates 172 conversion tools across documents, images, eBooks, and archives. Each tool is implemented as a small router module; the application mounts all routers under `/api`. Long-running conversions return an asynchronous job identifier immediately, after which clients stream progress through Server-Sent Events and download results when complete. Mobile devices connect to the same service through a session-based pairing flow for file upload, queue synchronization, and mirrored job state.

This document describes the public REST contract: URL patterns, HTTP methods, request bodies, query parameters, response schemas, status codes, error structures, supported formats, and operational behavior. It does not reproduce internal engine implementations.

## Project Structure
The backend is organized by feature rather than by layer:

- `backend/main.py` creates the FastAPI application, registers CORS, mounts every tool router under `/api`, and provides health endpoints.
- `backend/main_backend.py` is the entry point used by the desktop build. It starts Uvicorn on host `TOOLCEO_HOST` and port `TOOLCEO_PORT`.
- `backend/routers/*` contains shared cross-cutting routes such as SSE progress, result downloads, and mobile upload.
- `backend/tools/{documents|images|ebooks|archives}/**` contains one folder per tool family or tool, each with its own router and engine.
- `backend/jobs.py` holds an in-memory job registry with thread-safe access.
- `backend/job_executor.py` exposes a bounded `ThreadPoolExecutor` for background work.

```mermaid
graph TB
    Client["Client"] --> App["FastAPI Application<br/>backend/main.py"]
    App --> Progress["SSE & Download Router<br/>backend/routers/sse_progress.py"]
    App --> Mobile["Mobile Upload Router<br/>backend/routers/mobile_upload.py"]
    App --> PDFTools["PDF Tools Router<br/>backend/routers/pdf_tools.py"]
    App --> PDFConversions["PDF Conversions Router<br/>backend/routers/pdf_conversions.py"]
    App --> Docs["Document Convertors<br/>docx, pptx, xlsx, txt, odt, csv"]
    App --> Images["Image Convertors<br/>jpg, png, webp, svg, compressor"]
    App --> EBooks["eBook Router<br/>backend/tools/ebooks/router.py"]
    App --> Archives["Archive Router<br/>backend/tools/archives/router.py"]
    Docs --> Jobs["Job Registry<br/>backend/jobs.py"]
    Images --> Jobs
    EBooks --> Jobs
    Archives --> Jobs
    Progress --> Jobs
    App --> Executor["Thread Pool Executor<br/>backend/job_executor.py"]
```

**Diagram sources**
- [main.py:1-199](file://backend/main.py#L1-L199)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [mobile_upload.py:1-200](file://backend/routers/mobile_upload.py#L1-L200)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [main.py:1-199](file://backend/main.py#L1-L199)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Base URL and Global Conventions
All tool endpoints are mounted under `/api`. The exact path depends on the tool family and implementation:

| Area | Pattern | Example |
|---|---|---|
| PDF operations | `/api/pdf/{operation}` | `/api/pdf/merge`, `/api/pdf/compress`, `/api/pdf/rotate` |
| PDF convertors | `/api/pdf/{target}/convert` | `/api/pdf/word/convert`, `/api/pdf/excel/convert` |
| General PDF conversions | `/api/convert/{source-to-target}` | `/api/convert/pdf-to-docx`, `/api/convert/images-to-pdf` |
| Documents | `/api/{format}/{target}/convert` | `/api/docx/pdf/convert`, `/api/xlsx/json/convert` |
| Images | `/api/{format}/to-{target}/convert` | `/api/jpg/to-png/convert` |
| Image compression | `/api/images/compress/convert` | `/api/images/compress/convert` |
| eBooks | `/api/ebooks/convert` | `/api/ebooks/convert` |
| Archives | `/api/archives/{operation}` | `/api/archives/create`, `/api/archives/extract` |
| Progress streaming | `/api/progress/{job_id}` | `/api/progress/uuid` |
| Result download | `/api/download/{job_id}` | `/api/download/uuid` |
| Job cancellation | `/api/cancel/{job_id}` | `/api/cancel/uuid` |
| Mobile transfer | `/api/mobile/...` | `/api/mobile/session/create` |

Most conversion endpoints follow this pattern:

1. POST multipart/form-data with at least one file.
2. Return `202 Accepted` with `{ "job_id": "<uuid>" }`.
3. Connect `GET /api/progress/{job_id}` to receive SSE events.
4. When `state` is `done`, fetch `GET /api/download/{job_id}` for the output file.

**Section sources**
- [main.py:57-199](file://backend/main.py#L57-L199)
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)

## Authentication, CORS, and Security
- **Authentication:** None. There is no token, session cookie, API key, or authorization header validation in the backend.
- **Scope:** Intended for local use only. The health endpoint includes a capability marker indicating mobile transfer support.
- **CORS:** All origins, credentials, methods, and headers are allowed. This makes the service convenient for desktop and mobile clients on the same machine, but it should not be exposed directly to untrusted networks.
- **Host and port:** Default host is `0.0.0.0`; default port is `8765`. The port can be overridden by environment variable `TOOLCEO_PORT` or CLI argument `--port`.

```mermaid
flowchart TD
    Start(["Incoming Request"]) --> CheckAuth["No authentication required"]
    CheckAuth --> AllowOrigin["CORS allows all origins"]
    AllowOrigin --> Route["Route to registered /api router"]
    Route --> LocalOnly["Local-only service design"]
    LocalOnly --> End(["Response"])
```

**Diagram sources**
- [main.py:57-72](file://backend/main.py#L57-L72)
- [main.py:74-89](file://backend/main.py#L74-L89)
- [main_backend.py:43-68](file://backend/main_backend.py#L43-L68)

**Section sources**
- [main.py:57-89](file://backend/main.py#L57-L89)
- [main_backend.py:43-68](file://backend/main_backend.py#L43-L68)

## Progress Streaming and Result Downloads

### GET `/api/progress/{job_id}`
Streams Server-Sent Events until the job reaches terminal state.

| Field | Type | Description |
|---|---|---|
| `state` | string | `pending`, `running`, `done`, or `error` |
| `progress` | integer | 0–100 percentage |
| `filename` | string | Suggested filename when `state` is `done` |
| `media_type` | string | MIME type for the downloaded result |
| `error` | string | Error message when `state` is `error` |
| `original_size` | integer | Optional size metadata set by some tools |
| `compressed_size` | integer | Optional size metadata set by some tools |
| `saved_percent` | integer | Optional savings metadata set by some tools |
| `destination_dir` | string | Optional destination directory set by archive extraction |

Event payloads are JSON strings emitted as SSE data lines. The server sends an event approximately every 0.25 seconds while the job is running. If the job ID is unknown, the first event contains `state: error` with `error: Job not found`.

### POST `/api/cancel/{job_id}`
Requests cancellation of a running job.

| Field | Type | Description |
|---|---|---|
| `ok` | boolean | Whether the cancel request was processed |
| `cancelled` | boolean | Whether the job was actually cancelled |

### GET `/api/download/{job_id}`
Returns the finished file bytes.

| Condition | Status Code | Behavior |
|---|---:|---|
| Job exists and `state` is `done` with a result | `200` | Returns file bytes with `Content-Disposition: attachment` |
| Job is missing, still running without a result, or has no result | `404` | Returns error detail |
| Unexpected server error | `500` | Wraps the exception in a download error detail |

The download handler waits up to 10 seconds for a running job to finish before returning 404. It derives the media type from the job and builds a safe `Content-Disposition` header using ASCII fallback or RFC 5987 encoding.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Progress as "/api/progress/{job_id}"
    participant Jobs as "Job Registry"
    participant Download as "/api/download/{job_id}"

    Client->>Progress: GET with job_id
    Progress->>Jobs: get_job_snapshot(job_id)
    Jobs-->>Progress: {state, progress, ...}
    Progress-->>Client: SSE data event
    alt Terminal state reached
        Progress-->>Client: Final SSE event
        Client->>Download: GET with job_id
        Download->>Jobs: get_job_snapshot(include_result=True)
        Jobs-->>Download: job snapshot with result
        Download-->>Client: File bytes with Content-Disposition
    else Error state
        Progress-->>Client: SSE event with error
    end
```

**Diagram sources**
- [sse_progress.py:22-128](file://backend/routers/sse_progress.py#L22-L128)
- [jobs.py:70-170](file://backend/jobs.py#L70-L170)

**Section sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)

## Mobile Upload and Pairing API
The mobile transfer API coordinates a desktop-to-phone workflow. A desktop client creates a session, receives a URL to open on a paired mobile device, uploads files through the phone, synchronizes queue changes, and mirrors conversion progress back to the phone.

### Core Concepts
- **Session:** An in-memory object with a 15-minute TTL.
- **Status lifecycle:** `waiting` → `connected` → `uploading` → `completed` (with optional `phone_disconnected` or `cancelled`).
- **File queue:** Ordered list of queued files with pending add/remove/reorder operations.
- **Job mirror:** Optional link to a desktop conversion job so the phone can show progress and a download card.

### Session Endpoints

| Method | Path | Purpose | Request Body | Response |
|---|---|---|---|---|
| `POST` | `/api/mobile/session/create` | Create a transfer session | JSON with optional `tool`, `tool_name`, theme fields, format metadata | `session_id`, `url`, `local_ip`, `port`, status, and theme payload |
| `GET` | `/api/mobile/session/{session_id}/status` | Read session state and pending files | None | Session status, disconnect reason, file queue, pending execution, job mirror, and theme payload |
| `POST` | `/api/mobile/session/{session_id}/execute` | Queue a conversion execution | JSON with `output_filename`, `mode`, `order` | Execution acknowledgement |
| `POST` | `/api/mobile/session/{session_id}/execute_ack` | Acknowledge execution | None | Acknowledgement |
| `POST` | `/api/mobile/session/{session_id}/clear` | Clear queued files | None | Acknowledgement |
| `POST` | `/api/mobile/session/{session_id}/clear_ack` | Acknowledge clear | None | Acknowledgement |
| `POST` | `/api/mobile/session/{session_id}/desktop_clear` | Desktop clears queue and tells phone to clear | None | Acknowledgement with epoch |
| `POST` | `/api/mobile/session/{session_id}/desktop_remove` | Desktop removes one file | JSON with `filename` | Removal acknowledgement |
| `POST` | `/api/mobile/session/{session_id}/desktop_remove_ack` | Acknowledge desktop removal | None | Acknowledgement |
| `POST` | `/api/mobile/session/{session_id}/reorder` | Phone reorders queued files | JSON with `order` array of filenames | New order count |
| `POST` | `/api/mobile/session/{session_id}/reorder_ack` | Acknowledge reorder | None | Acknowledgement |
| `POST` | `/api/mobile/session/{session_id}/remove` | Phone removes one file | JSON with `file_id` or `filename` | Remaining count and removed flag |
| `POST` | `/api/mobile/session/{session_id}/remove_ack` | Acknowledge removal | None | Acknowledgement |
| `POST` | `/api/mobile/session/{session_id}/job` | Link or unlink mirrored job | JSON with `job_id`, `filename` | Updated job reference |
| `POST` | `/api/mobile/session/{session_id}/job_dismiss` | Phone dismisses mirrored job | None | Acknowledgement |
| `POST` | `/api/mobile/session/{session_id}/job_dismiss_ack` | Acknowledge dismissal | None | Acknowledgement |
| `POST` | `/api/mobile/session/{session_id}/transfer-progress` | Report upload byte progress | JSON with `total`, `received`, `progress`, optional `batch_id` | Latest progress |
| `POST` | `/api/mobile/session/{session_id}/ping` | Heartbeat and connection state | Query `resume` boolean | Current status and picking flag |
| `POST` | `/api/mobile/session/{session_id}/picking` | Notify phone picker opening | None | Picking flag |
| `DELETE` | `/api/mobile/session/{session_id}` | Cancel session from desktop | None | Cancellation status |

### Key Rules
- Unknown sessions return 404 with a human-readable detail.
- Reorder requires a list of filenames present in the current queue.
- Transfer progress is batch-aware: newer batches override older ones unless explicitly reset.
- The session stores temporary files under a platform temp directory root created by the mobile router.
- The generated mobile URL uses the detected local IP and the requested or default port.

```mermaid
sequenceDiagram
    participant Desktop as "Desktop Client"
    participant API as "Mobile Upload API"
    participant Phone as "Mobile Browser"

    Desktop->>API: POST /api/mobile/session/create
    API-->>Desktop: {session_id, url, local_ip, port, theme}
    Desktop->>Phone: Open url
    Phone->>API: POST /api/mobile/session/{id}/ping
    API-->>Phone: {status: connected}
    Phone->>API: POST /api/mobile/session/{id}/picking
    API-->>Phone: {picking: true}
    Phone->>API: POST /api/mobile/session/{id}/transfer-progress
    API-->>Phone: {progress}
    Desktop->>API: POST /api/mobile/session/{id}/execute
    API-->>Desktop: {ok, pending_execution}
    Desktop->>API: POST /api/mobile/session/{id}/job
    API-->>Desktop: {ok, job_id}
```

**Diagram sources**
- [mobile_upload.py:280-500](file://backend/routers/mobile_upload.py#L280-L500)
- [mobile_upload.py:501-898](file://backend/routers/mobile_upload.py#L501-L898)

**Section sources**
- [mobile_upload.py:1-200](file://backend/routers/mobile_upload.py#L1-L200)
- [mobile_upload.py:201-500](file://backend/routers/mobile_upload.py#L201-L500)
- [mobile_upload.py:501-898](file://backend/routers/mobile_upload.py#L501-L898)

## Document Conversion APIs

### Legacy PDF Tools
Router: `backend/routers/pdf_tools.py`

| Endpoint | Method | Input | Output | Notes |
|---|---|---|---|---|
| `/api/pdf/page-count` | `POST` | `file` | `{ page_count }` | Synchronous, no job |
| `/api/pdf/thumbnail` | `POST` | `file` | `{ thumbnail }` | Base64 JPEG data URI |
| `/api/pdf/merge` | `POST` | `files[]` | `{ job_id }` | Requires at least two PDFs |
| `/api/pdf/split` | `POST` | `file`, optional `start_page`, `end_page`, `chunk_size` | `{ job_id }` | No range returns auto-chunked ZIP |
| `/api/pdf/compress` | `POST` | `file` | `{ job_id }` | Asynchronous |
| `/api/pdf/rotate` | `POST` | `file`, `degrees`, optional `pages` | `{ job_id }` | Degrees must be multiple of 90 |

Additional legacy PDF operations include watermark, encrypt, editor, extractor, merger, and related helpers. They follow the same async job pattern.

**Section sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)

### Per-Format PDF Convertors
Routers: `pdf_word`, `pdf_excel`, `pdf_html`, `pdf_txt`, `pdf_ppt`, `pdf_images`

Each router exposes:

| Endpoint | Method | Input | Output |
|---|---|---|---|
| `/api/pdf/{target}/info` | `POST` | `file`, optional `password` | Page count, file size, first-page thumbnail |
| `/api/pdf/{target}/convert` | `POST` | `file`, optional `password`, optional `output_filename` | `{ job_id }` |

Supported targets:

| Target | Output Extension | Media Type |
|---|---|---|
| `word` | `.docx` | Word document |
| `excel` | `.xlsx` | Excel spreadsheet |
| `html` | `.html` | HTML |
| `txt` | `.txt` | Plain text |
| `ppt` | `.pptx` | PowerPoint presentation |
| `images` | `.zip` | ZIP of rendered pages |

**Section sources**
- [pdf_word_router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_word/router.py#L1-L130)
- [pdf_excel_router.py:1-134](file://backend/tools/documents/pdf_convertor/pdf_excel/router.py#L1-L134)
- [pdf_html_router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_html/router.py#L1-L130)
- [pdf_txt_router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_txt/router.py#L1-L130)
- [pdf_ppt_router.py:1-133](file://backend/tools/documents/pdf_convertor/pdf_ppt/router.py#L1-L133)
- [pdf_images_router.py:1-122](file://backend/tools/documents/pdf_convertor/pdf_images/router.py#L1-L122)

### General PDF Conversions
Router: `backend/routers/pdf_conversions.py`

| Endpoint | Method | Input | Output |
|---|---|---|---|
| `/api/convert/pdf-to-docx` | `POST` | `file` | `{ job_id }` |
| `/api/convert/pdf-to-html` | `POST` | `file` | `{ job_id }` |
| `/api/convert/pdf-to-txt` | `POST` | `file` | `{ job_id }` |
| `/api/convert/pdf-to-images` | `POST` | `file`, optional `dpi` | `{ job_id }` |
| `/api/convert/docx-to-pdf` | `POST` | `file` | `{ job_id }` |
| `/api/convert/html-to-pdf` | `POST` | `file` | `{ job_id }` |
| `/api/convert/md-to-pdf` | `POST` | `file` | `{ job_id }` |
| `/api/convert/images-to-pdf` | `POST` | `files[]` | `{ job_id }` |

DPI defaults to 150 and is validated between 72 and 600.

**Section sources**
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)

### DOCX, PPTX, XLSX, TXT, ODT, CSV Convertors
These routers share a uniform pattern: `POST /api/{format}/{target}/convert`.

| Format | Supported Targets | Notes |
|---|---|---|
| `docx` | `pdf`, `html`, `odt`, `txt`, `epub`, `md` | Single input file |
| `pptx` | `pdf`, `html`, `images`, `odp`, `txt`, `repair` | Images produce a ZIP |
| `xlsx` | `pdf`, `csv`, `html`, `ods`, `txt`, `json` | CSV may produce ZIP for multi-sheet output |
| `txt` | `pdf`, `docx`, `html`, `md`, `epub`, `odt`, `rtf` | Single input file |
| `odt` | `pdf`, `docx`, `html`, `rtf`, `txt`, `epub`, `md` | Single input file |
| `csv` | `json`, `xlsx`, `html`, `md`, `pdf`, `txt`, `xml`, `sql` | Single input file |

Common form fields:

| Field | Required | Description |
|---|---:|---|
| `file` | Yes | Source document |
| `output_filename` | No | Desired base name; extension is appended if needed |

**Section sources**
- [docx_router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [pptx_router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [xlsx_router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [txt_router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [odt_router.py:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)
- [csv_router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)

## Image Conversion and Compression APIs

### Generic Image-to-PDF
Endpoint: `POST /api/images/pdf/convert`

| Field | Required | Allowed Values | Description |
|---|---:|---|---|
| `files` | Yes | One or more image files | Images in desired page order |
| `output_filename` | No | String | Base name; `.pdf` or `.zip` appended as needed |
| `pdf_mode` | No | `single`, `individual` | Single mode merges into one PDF; individual mode produces one PDF per image |

**Section sources**
- [images_pdf_router.py:1-117](file://backend/tools/documents/pdf_convertor/images_pdf/router.py#L1-L117)

### JPG, PNG, WEBP, SVG Convertors
Each router exposes target-specific endpoints under `/api/{format}/to-{target}/convert`.

| Format | Targets | Batch Behavior |
|---|---|---|
| `jpg` | `png`, `webp`, `pdf`, `bmp`, `tiff`, `ico`, `gif`, `txt` | One file direct output; multiple files ZIP |
| `png` | `jpg`, `webp`, `pdf`, `bmp`, `tiff`, `ico`, `txt` | One file direct output; multiple files ZIP |
| `webp` | `jpg`, `png`, `pdf`, `bmp`, `tiff`, `ico`, `txt` | One file direct output; multiple files ZIP |
| `svg` | `png`, `jpg`, `webp`, `pdf` | One file direct output; multiple files ZIP |

For PDF targets, many routers accept an optional `pdf_mode` parameter where `single` merges images into one PDF.

Common form fields:

| Field | Required | Description |
|---|---|---|
| `files` | Yes | One or more source images |
| `output_filename` | No | Desired base name |
| `pdf_mode` | No | `single` or `individual` where supported |

**Section sources**
- [jpg_router.py:1-196](file://backend/tools/images/jpg_convertor/router.py#L1-L196)
- [png_router.py:1-185](file://backend/tools/images/png_convertor/router.py#L1-L185)
- [webp_router.py:1-185](file://backend/tools/images/webp_convertor/router.py#L1-L185)
- [svg_router.py:1-157](file://backend/tools/images/svg_convertor/router.py#L1-L157)

### Image Compressor
Endpoint: `POST /api/images/compress/convert`

| Field | Required | Allowed Values | Description |
|---|---|---|---|
| `files` | Yes | One or more images | Raster images supported by Pillow |
| `compression_level` | No | `maximum`, `high`, `medium`, `low` | Preset level |
| `max_dimension` | No | Integer or omitted | Optional dimension cap |

Output rules:

- One file: compressed image with best available extension.
- Multiple files: ZIP archive containing compressed images.

Invalid compression levels return 422 with a detail message.

**Section sources**
- [image_compressor_router.py:1-143](file://backend/tools/images/image_compressor/router.py#L1-L143)

## eBook Conversion API
Endpoint: `POST /api/ebooks/convert`

| Field | Required | Description |
|---|---|---|
| `file` | Yes | Source eBook file |
| `target_format` | Yes | `epub`, `mobi`, `pdf`, `azw3`, `fb2`, `txt`, `rtf` |
| `output_filename` | No | Desired output name |

Response: `202 Accepted` with `{ "job_id" }`.

The eBook router writes uploaded content to a temporary directory, runs Calibre’s ebook conversion process, streams sparse progress checkpoints, applies a tweening algorithm to keep the progress bar moving, reads the final output, and marks the job done. Temporary files are cleaned up after completion.

**Section sources**
- [ebooks_router.py:1-200](file://backend/tools/ebooks/router.py#L1-L200)

## Archive Tools API
Router: `backend/tools/archives/router.py`

| Endpoint | Method | Input | Output | Notes |
|---|---|---|---|---|
| `/api/archives/create` | `POST` | `files[]`, `archive_format`, optional `output_filename`, optional `relative_paths` | `{ job_id }` | Creates a local archive |
| `/api/archives/extract/info` | `POST` | `file`, optional `password` | Archive inspection metadata | Non-job synchronous helper |
| `/api/archives/inspect` | `POST` | `file`, optional `password` | Full archive inspection | Tree, sizes, methods, totals |
| `/api/archives/extract` | `POST` | `file`, optional `output_filename`, `password`, `destination_dir` | `{ job_id }` | Extracts archive contents |
| `/api/archives/cancel/{job_id}` | `POST` | None | Acknowledgement | Cancels running archive job |

Archive creation and extraction run in the thread pool and report progress. Some archive operations also set job metadata such as `destination_dir`.

**Section sources**
- [archives_router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

## Error Response Model
There is no single unified error envelope, but the following patterns are consistent:

| Situation | Status Code | Response Shape |
|---|---:|---|
| Missing or invalid input | `422` | FastAPI validation body, often `{ "detail": "..." }` |
| Business validation failure | `422` | `{ "detail": "..." }` |
| Session not found | `404` | `{ "detail": "Session expired or not found" }` |
| Download unavailable | `404` | `{ "detail": "Job not ready or not found." }` |
| Archive inspection error | `400` or `500` | `{ "error": "..." }` |
| Download unexpected failure | `500` | `{ "detail": "Download error: ..." }` |
| Job already completed or not running | `409` | Archive cancel may return `{ "detail": "Job is not running." }` |

Clients should treat any non-successful status as a failure and inspect the `detail` or `error` field depending on the endpoint.

**Section sources**
- [sse_progress.py:96-128](file://backend/routers/sse_progress.py#L96-L128)
- [mobile_upload.py:501-700](file://backend/routers/mobile_upload.py#L501-L700)
- [archives_router.py:120-200](file://backend/tools/archives/router.py#L120-L200)

## Request Validation, File Limits, and MIME Types
- **Input format:** Almost all conversion endpoints use `multipart/form-data`.
- **Required fields:** Most require at least one `file` field. Some also require form fields such as `archive_format`, `target_format`, `degrees`, or `dpi`.
- **Validation rules observed:**
  - PDF merge requires at least two files.
  - PDF rotate degrees must be divisible by 90.
  - PDF split `end_page` must be greater than or equal to `start_page`.
  - PDF-to-images DPI must be between 72 and 600.
  - Image compression level must be one of the documented presets.
  - Mobile reorder requires a list of existing filenames.
- **MIME types:** Responses carry MIME types set by each tool’s engine or router. Common values include PDF, ZIP, Word, Excel, HTML, plain text, and image formats. Clients should rely on the returned `media_type` for download handling rather than guessing from extension alone.
- **File size limits:** No explicit global upload size limit is enforced in the examined routers. Because conversion engines read entire files into memory, large inputs can cause high memory usage. Production deployments should place the service behind a reverse proxy with request size limits.
- **Cancellation:** Not every tool implements cooperative cancellation. Many jobs check a cancel event during long native operations, but cancellation is best-effort.

**Section sources**
- [pdf_tools.py:100-200](file://backend/routers/pdf_tools.py#L100-L200)
- [pdf_conversions.py:60-158](file://backend/routers/pdf_conversions.py#L60-L158)
- [image_compressor_router.py:70-143](file://backend/tools/images/image_compressor/router.py#L70-L143)
- [mobile_upload.py:700-898](file://backend/routers/mobile_upload.py#L700-L898)

## Client Implementation Examples

### JavaScript Fetch and SSE
A typical client workflow:

1. Submit a conversion request with `FormData` containing `file` and optional parameters.
2. Parse the response JSON to obtain `job_id`.
3. Open an `EventSource` to `/api/progress/{job_id}`.
4. Update UI state based on `state` and `progress`.
5. On `state === "done"`, navigate to or fetch `/api/download/{job_id}`.
6. Handle `state === "error"` by showing the error message.

```javascript
const formData = new FormData();
formData.append("file", selectedFile);
const submitUrl = "/api/pdf/word/convert";

fetch(submitUrl, { method: "POST", body: formData })
  .then((response) => response.json())
  .then((body) => {
    const eventSource = new EventSource(`/api/progress/${body.job_id}`);
    eventSource.onmessage = (event) => {
      const update = JSON.parse(event.data);
      console.log(update.state, update.progress);
      if (update.state === "done") {
        window.location.href = `/api/download/${update.job_id || body.job_id}`;
        eventSource.close();
      }
      if (update.state === "error") {
        alert(update.error);
        eventSource.close();
      }
    };
  });
```

### Python Requests and SSE
A Python client should:

1. Use `requests.post` with `files={"file": ...}`.
2. Poll or stream `/api/progress/{job_id}`.
3. Use `requests.get` for `/api/download/{job_id}`.
4. Respect `media_type` and `filename` when saving the result.

```python
import requests

response = requests.post(
    "http://localhost:8765/api/pdf/word/convert",
    files={"file": open("document.pdf", "rb")}
)
job = response.json()
job_id = job["job_id"]

print(f"Conversion started: {job_id}")

events_url = f"http://localhost:8765/api/progress/{job_id}"
with requests.get(events_url, stream=True) as r:
    for line in r.iter_lines():
        if not line:
            continue
        if line.startswith(b"data:"):
            import json
            data = json.loads(line[5:])
            print(data["state"], data["progress"])
            if data["state"] == "done":
                dl = requests.get(f"http://localhost:8765/api/download/{job_id}")
                with open(data.get("filename", "download"), "wb") as out:
                    out.write(dl.content)
                break
```

### cURL Examples

Create a conversion job:

```bash
curl -X POST \
  http://localhost:8765/api/pdf/word/convert \
  -F "file=@document.pdf"
```

Check progress:

```bash
curl -N http://localhost:8765/api/progress/<job_id>
```

Download result:

```bash
curl -OJ http://localhost:8765/api/download/<job_id>
```

Cancel a job:

```bash
curl -X POST http://localhost:8765/api/cancel/<job_id>
```

**Section sources**
- [sse_progress.py:22-95](file://backend/routers/sse_progress.py#L22-L95)
- [pdf_word_router.py:80-130](file://backend/tools/documents/pdf_convertor/pdf_word/router.py#L80-L130)

## Testing Strategies and Mocks

### Unit Testing Tool Routers
- Test each router independently by importing the router and calling its endpoint functions with FastAPI test clients.
- Validate required field rejection with empty or malformed `multipart/form-data`.
- Validate business rules such as minimum file counts, valid degree values, and allowed compression levels.
- Assert that successful submissions return `202` and contain a `job_id`.

### Mocking Background Work
The routers delegate actual work to engines via `job_executor.submit`. For tests:

- Replace or wrap the executor to avoid launching real external tools.
- Use the job registry to assert that `set_progress`, `set_done`, and `set_error` were called.
- Verify progress transitions from `running` toward `done`.
- For batch image converters, verify that single files produce direct output and multiple files produce a ZIP.

### Mocking SSE and Downloads
- Subscribe to `/api/progress/{job_id}` and assert events contain expected states.
- After receiving `done`, call `/api/download/{job_id}` and validate response headers such as `Content-Disposition` and `media_type`.
- For missing or incomplete jobs, assert 404.

### Mobile Session Tests
- Create a session and verify the returned `session_id`, `url`, `local_ip`, and `port`.
- Ping the session and verify status becomes `connected`.
- Add files through the session queue and verify pending vs acked queues.
- Reorder and remove files, then verify server-side order and acknowledgements.
- Simulate job linking and confirm mirrored progress reflects the central job registry.

**Section sources**
- [jobs.py:40-200](file://backend/jobs.py#L40-L200)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [mobile_upload.py:280-898](file://backend/routers/mobile_upload.py#L280-L898)

## Development Server Setup

### Running the Backend Locally
Install dependencies listed in the backend requirements file, then start the backend:

```bash
cd backend
python main_backend.py
```

The service listens on:

- Host: `0.0.0.0` unless overridden by `TOOLCEO_HOST`.
- Port: `8765` unless overridden by `TOOLCEO_PORT` or `--port`.

### Health and Root Endpoints
- `GET /` returns a status message confirming the backend is running.
- `GET /health` returns `{ "status": "ok", "mobile_transfer_api": true }`.

### Environment Variables
| Variable | Default | Description |
|---|---|---|
| `TOOLCEO_PORT` | `8765` | Listening port |
| `TOOLCEO_HOST` | `0.0.0.0` | Listening host |
| `TOOLCEO_MAX_PARALLEL_JOBS` | Derived from CPU count | Maximum worker threads for background jobs |

### Windows Considerations
The backend patches asyncio transport behavior on Windows to suppress normal client-disconnection errors during SSE. This prevents noisy exceptions when mobile or desktop clients close connections early.

**Section sources**
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [main.py:1-89](file://backend/main.py#L1-L89)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Performance and Concurrency Characteristics

### Thread Pool Size
Background jobs run through a shared `ThreadPoolExecutor`. The default worker count is derived from CPU cores and clamped between 4 and 8. The value can be overridden by `TOOLCEO_MAX_PARALLEL_JOBS`.

### Why Small Worker Pools Are Used
Many tools spend time in native libraries or external processes rather than pure Python CPU work. A bounded pool avoids excessive fanout while keeping enough lanes for real background processing.

### Progress Tweening
The job registry includes a background monitor that increments visible progress for long-running jobs stuck in native phases. This prevents the progress bar from freezing at intermediate percentages when tools do not emit frequent updates.

### Memory Implications
Converters generally read uploaded files into memory before submitting background work. Batch image endpoints build ZIP archives in memory for multiple outputs. Large files or large batches can increase memory pressure.

```mermaid
flowchart TD
    Request["Conversion Request"] --> Enqueue["Submit to ThreadPoolExecutor"]
    Enqueue --> Worker["Worker Thread"]
    Worker --> Engine["Engine or External Tool"]
    Engine --> Progress["Update Job Progress"]
    Progress --> Done["Set Job Done"]
    Done --> Download["Client Downloads Result"]
```

**Diagram sources**
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:40-120](file://backend/jobs.py#L40-L120)

**Section sources**
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:40-120](file://backend/jobs.py#L40-L120)

## Troubleshooting Guide

| Symptom | Likely Cause | Resolution |
|---|---|---|
| SSE connection closes with Windows connection errors | Normal client disconnect on Windows | Already handled by patched asyncio transport |
| Progress never reaches 100 | Native tool did not report milestones | Background tween advances progress; wait for final `done` event |
| Download returns 404 | Job not finished, missing, or has no result | Wait for `done` SSE event; retry briefly |
| Progress shows error | Conversion raised an exception | Inspect `error` field in SSE payload |
| Mobile session disappears | Session expired after 15 minutes or phone disconnected | Recreate session |
| Mobile phone shows disconnected | Heartbeat timeout or picker timeout | Ensure periodic pings; resume ping after picker closes |
| Image compression returns 422 | Invalid compression level | Use one of the documented presets |
| PDF rotate fails | Degrees not a multiple of 90 | Send 90, 180, or 270 |
| PDF split fails | Invalid page range | Ensure `start_page <= end_page` |
| Too much memory usage | Large files or large batches | Reduce input size or batch size; add reverse proxy limits |

**Section sources**
- [sse_progress.py:22-128](file://backend/routers/sse_progress.py#L22-L128)
- [jobs.py:40-120](file://backend/jobs.py#L40-L120)
- [mobile_upload.py:280-898](file://backend/routers/mobile_upload.py#L280-L898)
- [pdf_tools.py:100-200](file://backend/routers/pdf_tools.py#L100-L200)

## Conclusion
ToolCEO’s API is a practical local service for document, image, eBook, and archive conversions. Its design separates routing, job tracking, and engine execution. Clients interact with a small set of stable patterns:

- Submit multipart conversion requests.
- Receive `202 Accepted` with a `job_id`.
- Stream progress through `/api/progress/{job_id}`.
- Download results from `/api/download/{job_id}`.
- Use `/api/mobile/...` for desktop-to-mobile file transfer and mirrored job state.

Because there is no authentication, operators should keep the service local or protect it with a trusted reverse proxy. For production scale-out, replace the in-memory job store with persistent storage, add explicit rate limiting, enforce upload size limits, and add structured audit logging.