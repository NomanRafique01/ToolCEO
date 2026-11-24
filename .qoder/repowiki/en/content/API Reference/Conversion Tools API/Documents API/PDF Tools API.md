# PDF Tools API

<cite>
**Referenced Files in This Document**
- [pdf_tools.py](file://backend/routers/pdf_tools.py)
- [sse_progress.py](file://backend/routers/sse_progress.py)
- [splitter_router.py](file://backend/tools/documents/pdf_tools/splitter/router.py)
- [merger_router.py](file://backend/tools/documents/pdf_tools/merger/router.py)
- [compressor_router.py](file://backend/tools/documents/pdf_tools/compressor/router.py)
- [encrypt_router.py](file://backend/tools/documents/pdf_tools/encrypt/router.py)
- [rotate_router.py](file://backend/tools/documents/pdf_tools/rotate/router.py)
- [editor_router.py](file://backend/tools/documents/pdf_tools/editor/router.py)
- [watermark_router.py](file://backend/tools/documents/pdf_tools/water_mark/router.py)
- [extractor_router.py](file://backend/tools/documents/pdf_tools/extractor/router.py)
- [main_backend.py](file://backend/main_backend.py)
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
10. [Appendices](#appendices)

## Introduction
This document specifies the ToolCEO PDF-specific conversion endpoints under the `/api/pdf` family. It covers:

- Splitter: `/api/pdf/split`
- Merger: `/api/pdf/merge` and `/api/pdf/merger/*`
- Compressor: `/api/pdf/compress` and `/api/pdf/compressor/*`
- Encrypter: `/api/pdf/encrypt`, `/api/pdf/decrypt`, `/api/pdf/check-encryption`, and vault endpoints
- Rotator: `/api/pdf/rotate`, `/api/pdf/rotate/info`, and `/api/pdf/rotate-pdf`
- Editor: `/api/pdf/editor/*`
- Watermark: `/api/pdf/watermark` and `/api/pdf/watermark/*`
- Extractor: `/api/pdf/extractor/*`

It also documents the shared SSE progress polling workflow, synchronous helper endpoints such as page count and thumbnail, request validation rules, supported input formats, response schemas, practical client workflows, error handling patterns, file size and memory considerations, and integration notes for large PDFs.

## Project Structure
The PDF tools are implemented across a central legacy-style router and several feature-scoped routers mounted under `/api/pdf`. The main backend starts a Uvicorn server that serves the FastAPI application.

```mermaid
graph TB
    Client["Client Application"] --> API["FastAPI App"]
    API --> RouterPdfTools["PDF Tools Router<br/>/api/pdf"]
    API --> RouterSSE["Progress & Download Router<br/>/api/progress/{id}, /api/download/{id}"]
    RouterPdfTools --> SplitRouter["Splitter Router<br/>/api/pdf/split"]
    RouterPdfTools --> MergeRouter["Merger Router<br/>/api/pdf/merge"]
    RouterPdfTools --> CompressRouter["Compressor Router<br/>/api/pdf/compress"]
    RouterPdfTools --> EncryptRouter["Encrypt Router<br/>/api/pdf/encrypt"]
    RouterPdfTools --> RotateRouter["Rotate Router<br/>/api/pdf/rotate"]
    RouterPdfTools --> WatermarkRouter["Watermark Router<br/>/api/pdf/watermark"]
    RouterPdfTools --> FeatureSplitter["Feature Splitter<br/>/api/pdf/split"]
    RouterPdfTools --> FeatureMerger["Feature Merger<br/>/api/pdf/merger/*"]
    RouterPdfTools --> FeatureCompressor["Feature Compressor<br/>/api/pdf/compressor/*"]
    RouterPdfTools --> FeatureEncrypt["Feature Encrypt<br/>/api/pdf/encrypt,..."]
    RouterPdfTools --> FeatureRotate["Feature Rotate<br/>/api/pdf/rotate/*"]
    RouterPdfTools --> FeatureEditor["Feature Editor<br/>/api/pdf/editor/*"]
    RouterPdfTools --> FeatureWatermark["Feature Watermark<br/>/api/pdf/watermark/*"]
    RouterPdfTools --> FeatureExtractor["Feature Extractor<br/>/api/pdf/extractor/*"]
    FeatureSplitter --> JobStore["Job Store"]
    FeatureMerger --> JobStore
    FeatureCompressor --> JobStore
    FeatureEncrypt --> JobStore
    FeatureRotate --> JobStore
    FeatureEditor --> JobStore
    FeatureWatermark --> JobStore
    FeatureExtractor --> JobStore
    JobStore --> SSE["SSE Progress Stream"]
    SSE --> Client
```

**Diagram sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [splitter_router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [merger_router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [compressor_router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [encrypt_router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)
- [rotate_router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [editor_router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [watermark_router.py:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)
- [extractor_router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

**Section sources**
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)

## Core Components
The PDF tool ecosystem is built around three core concepts:

1. **Request intake**: FastAPI routers accept multipart form data with one or more `UploadFile` fields and optional string parameters.
2. **Job submission**: Long-running operations create a job ID immediately, submit work to a thread pool, and return HTTP 202 Accepted.
3. **Progress and download**: Clients poll an SSE stream at `/api/progress/{job_id}` until state becomes `done` or `error`, then fetch the result from `/api/download/{job_id}`.

There are two families of PDF tool routers:

- **Central legacy-style router**: `backend/routers/pdf_tools.py` exposes `/api/pdf/split`, `/api/pdf/merge`, `/api/pdf/compress`, `/api/pdf/encrypt`, `/api/pdf/decrypt`, `/api/pdf/metadata`, `/api/pdf/ocr`, plus synchronous helpers `/api/pdf/page-count` and `/api/pdf/thumbnail`.
- **Feature-scoped routers**: Each PDF tool has its own module under `backend/tools/documents/pdf_tools/<tool>/router.py`, providing richer preview helpers and sometimes alternative endpoint layouts (for example `/api/pdf/merger/merge`, `/api/pdf/compressor/compress`, `/api/pdf/watermark/process`, `/api/pdf/extractor/extract`).

All async jobs share the same lifecycle:

| Stage | Meaning | Typical Progress Value |
|---|---|---:|
| Pending | Job created but not yet started | 0 |
| Running | Engine function executing | 10–95 |
| Done | Result stored; ready for download | 100 |
| Error | Processing failed; contains error message | 0–100 depending on where it failed |

**Section sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [splitter_router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Architecture Overview
The standard async PDF processing flow is:

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Router as "PDF Tool Router"
    participant JobStore as "Job Store"
    participant Worker as "Thread Pool Worker"
    participant SSE as "Progress Stream"
    participant Download as "Download Endpoint"

    Client->>Router: POST multipart form with file(s)
    Router->>JobStore: Create job
    Router-->>Client: 202 { job_id }
    Router->>Worker: Submit engine function
    Worker->>JobStore: Set progress 10
    Worker->>Worker: Run PDF operation
    Worker->>JobStore: Set progress 95
    Worker->>JobStore: Set done with result
    Client->>SSE: GET /api/progress/{job_id}
    SSE-->>Client: Repeated events with state and progress
    Client->>Download: GET /api/download/{job_id}
    Download-->>Client: File bytes or ZIP archive
```

**Diagram sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [splitter_router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [merger_router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [compressor_router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [watermark_router.py:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)
- [extractor_router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Detailed Component Analysis

### Splitter: `/api/pdf/split`

#### Purpose
Split a single PDF into either:

- A range-based single PDF when `start_page` and `end_page` are provided.
- An auto-chunked ZIP containing multiple PDF fragments when neither range parameter is provided.

#### HTTP Method and URL
- `POST /api/pdf/split`

#### Supported Input Formats
- Primary input: PDF.
- The splitter reads the uploaded file as raw bytes and opens it through PyMuPDF, so it expects a valid PDF stream.

#### Request Parameters
| Parameter | Type | Required | Validation | Behavior |
|---|---|---:|---|---|
| `file` | `multipart/form-data` file | Yes | Must be readable as a PDF by the underlying engine | Source PDF |
| `start_page` | Integer form field | No | Optional; if present must be ≥ 1 | Start of selected page range |
| `end_page` | Integer form field | No | Optional; if present must be ≥ 1 | End of selected page range |
| `chunk_size` | Integer form field | No | Optional; if present must be ≥ 1 | Number of pages per chunk when producing a ZIP split |

#### Validation Rules
- If both `start_page` and `end_page` are absent, the endpoint performs an auto-chunk split into a ZIP.
- If either range parameter is present, the endpoint treats the request as a range extraction.
- If `end_page < start_page`, the server returns HTTP 422 with a validation detail.
- Range defaults: `start_page` defaults to 1; `end_page` defaults to a very large value, effectively meaning “to the end” when only `start_page` is provided.

#### Response Schema
- Immediate response: HTTP 202 JSON object `{ "job_id": "<string>" }`.
- SSE progress events contain:
  - `state`: `"running"` during processing, `"done"` after success, or `"error"` on failure.
  - `progress`: numeric percentage.
  - `filename` and `media_type` when `state` is `done`.
- Download response:
  - For range split: PDF bytes.
  - For auto-chunk split: ZIP bytes.

#### Practical Client Example
To extract pages 10 through 25 from a multi-page PDF:

1. Send `POST /api/pdf/split` with:
   - `file`: the PDF file.
   - `start_page`: `10`.
   - `end_page`: `25`.
2. Receive `{ "job_id": "..." }`.
3. Poll `/api/progress/{job_id}` until `state` is `done`.
4. Download the resulting PDF from `/api/download/{job_id}`.

**Section sources**
- [splitter_router.py:73-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L73-L132)
- [pdf_tools.py:100-160](file://backend/routers/pdf_tools.py#L100-L160)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

### Merger: `/api/pdf/merge` and `/api/pdf/merger/*`

#### Central Legacy Merge Endpoint
- `POST /api/pdf/merge`
- Accepts a list of PDF files.
- Requires at least two files.
- Returns a job ID immediately.
- Output filename is `merged.pdf`.

#### Feature-Scope Merger Endpoints
- `POST /api/pdf/merger/info`
  - Synchronous preview helper.
  - Accepts `file` and optional `password`.
  - Returns page count and a base64 JPEG thumbnail of the first page.
- `POST /api/pdf/merger/merge`
  - Async merge job.
  - Accepts `files[]`, optional `passwords[]`, and optional `output_filename`.
  - Supports 2 to 20 PDFs in order.
  - Per-file passwords are sent as a JSON-encoded string list.
  - Missing `.pdf` extension is appended automatically.

#### Request Parameters
| Parameter | Endpoint | Type | Required | Validation |
|---|---|---|---:|---|
| `files` | `/api/pdf/merge` | File list | Yes | At least two PDFs |
| `files` | `/api/pdf/merger/merge` | File list | Yes | 2 to 20 PDFs |
| `passwords` | `/api/pdf/merger/merge` | JSON string list | No | Same length as `files`; empty string means no password |
| `output_filename` | `/api/pdf/merger/merge` | String | No | Default `merged.pdf`; missing `.pdf` is added |
| `password` | `/api/pdf/merger/info` | String | No | Unlock password for encrypted source PDF |

#### Response Schema
- `/api/pdf/merger/info`: `{ "page_count": number, "thumbnail": "data:image/jpeg;base64,..." }`.
- `/api/pdf/merge` and `/api/pdf/merger/merge`: `{ "job_id": "<string>" }` with HTTP 202.
- Final download: merged PDF bytes.

#### Practical Client Example
To merge three PDFs in order:

1. Send `POST /api/pdf/merger/merge` with:
   - `files[0]`, `files[1]`, `files[2]`.
   - `passwords`: `'["", "secret", ""]'` if the second file is encrypted.
   - `output_filename`: optional desired name.
2. Poll `/api/progress/{job_id}`.
3. Download the merged PDF from `/api/download/{job_id}`.

```mermaid
flowchart TD
    Start(["Merge Request"]) --> ValidateFiles["Validate file count"]
    ValidateFiles --> CountOK{"Between 2 and 20 files?"}
    CountOK -->|No| Reject["Return 422 validation error"]
    CountOK -->|Yes| ParsePasswords["Parse optional passwords JSON"]
    ParsePasswords --> ReadFiles["Read all PDFs into memory"]
    ReadFiles --> EnsureExtension["Ensure output ends with .pdf"]
    EnsureExtension --> CreateJob["Create background job"]
    CreateJob --> ReturnJobId["Return 202 with job_id"]
    ReturnJobId --> PollSSE["Poll /api/progress/{job_id}"]
    PollSSE --> Done{"State is done?"}
    Done -->|No| PollSSE
    Done -->|Yes| Download["GET /api/download/{job_id}"]
```

**Diagram sources**
- [merger_router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)

**Section sources**
- [pdf_tools.py:120-140](file://backend/routers/pdf_tools.py#L120-L140)
- [merger_router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)

### Compressor: `/api/pdf/compress` and `/api/pdf/compressor/*`

#### Central Legacy Compressor Endpoint
- `POST /api/pdf/compress`
- Accepts a single PDF.
- Returns a job ID immediately.
- Output filename is `compressed.pdf`.

#### Feature-Scope Compressor Endpoints
- `POST /api/pdf/compressor/info`
  - Synchronous preview helper.
  - Accepts `file` and optional `password`.
  - Returns page count, file size in bytes, and a base64 JPEG thumbnail.
- `POST /api/pdf/compressor/compress`
  - Async compression job.
  - Accepts `file`, optional `password`, optional `max_file_size`, and optional `output_filename`.
  - `max_file_size` is a target output size in bytes; values ≤ 0 are treated as structural-only compression.
  - Missing `.pdf` extension is appended automatically.

#### Request Parameters
| Parameter | Type | Required | Validation |
|---|---|---:|---|
| `file` | PDF file | Yes | Valid PDF |
| `password` | String | No | Unlock password for encrypted PDF |
| `max_file_size` | Integer | No | Target output size in bytes; ignored if missing or ≤ 0 |
| `output_filename` | String | No | Desired name; missing `.pdf` is added |

#### Response Schema
- Info endpoint: `{ "page_count": number, "file_size": number, "thumbnail": "data:image/jpeg;base64,..." }`.
- Compress endpoints: `{ "job_id": "<string>" }` with HTTP 202.
- Download: compressed PDF bytes.

#### Practical Client Example
To compress a large PDF to a target size:

1. Optionally call `/api/pdf/compressor/info` with the PDF to preview page count, file size, and thumbnail.
2. Call `/api/pdf/compressor/compress` with:
   - `file`: the PDF.
   - `password`: if encrypted.
   - `max_file_size`: desired target size in bytes.
   - `output_filename`: optional name.
3. Poll progress and download the compressed PDF.

**Section sources**
- [pdf_tools.py:145-155](file://backend/routers/pdf_tools.py#L145-L155)
- [compressor_router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)

### Encrypter: `/api/pdf/encrypt`, `/api/pdf/decrypt`, `/api/pdf/check-encryption`, and Vault Endpoints

There are two implementations:

1. **Legacy router** at `backend/routers/pdf_tools.py`:
   - `POST /api/pdf/encrypt`: async job returning a job ID.
   - `POST /api/pdf/decrypt`: async job returning a job ID.
   - `POST /api/pdf/metadata`: async job returning JSON metadata.
   - `POST /api/pdf/ocr`: async job returning text.

2. **Feature router** at `backend/tools/documents/pdf_tools/encrypt/router.py`:
   - `POST /api/pdf/encrypt`: synchronous immediate PDF download.
   - `POST /api/pdf/decrypt`: synchronous immediate PDF download.
   - `POST /api/pdf/check-encryption`: synchronous encryption status JSON.
   - Vault endpoints: `/api/pdf/vault-lock`, `/api/pdf/vault-unlock`, `/api/pdf/vault-check`.

#### Legacy Encrypt Endpoint
- `POST /api/pdf/encrypt`
- Parameters: `file`, `user_password`, optional `owner_password`.
- Returns a job ID immediately.
- Output filename is `encrypted.pdf`.

#### Feature Encrypt Endpoints
- `POST /api/pdf/encrypt`
  - Synchronous.
  - Returns encrypted PDF bytes immediately.
  - Uses default filename pattern based on original filename.
- `POST /api/pdf/decrypt`
  - Synchronous.
  - Returns decrypted PDF bytes immediately.
- `POST /api/pdf/check-encryption`
  - Returns encryption status and permissions as JSON.
- Vault endpoints operate on ToolCEO’s `.tceo` container format.

#### Request Parameters
| Parameter | Description | Required | Notes |
|---|---|---:|---|
| `file` | Source PDF or `.tceo` file | Yes | Depends on endpoint |
| `user_password` | User password for encryption | Yes for encrypt | Used by both legacy and feature encrypt routes |
| `owner_password` | Owner password | No | Optional permission-bound password |
| `password` | Decryption password | Yes for decrypt | Used by both legacy and feature decrypt routes |
| `encryption_level` | Encryption level | No | Default `"256"` in feature router |
| Permission flags | Printing, copying, editing, annotations, forms | No | Boolean permission controls in feature router |

#### Error Handling
The feature encrypt router maps engine exceptions to structured JSON errors:

| Condition | HTTP Status | Error Code | Message Pattern |
|---|---:|---|---|
| Incorrect password | 400 | `incorrect_password` | Wrong password |
| Invalid PDF | 400 | `invalid_file` | File is not a valid PDF document |
| Not encrypted | 400 | `not_encrypted` | From engine |
| Password too short | 400 | `password_too_short` | From engine |
| Not a ToolCEO file | 400 | `not_tceo_file` | From engine |
| Server error | 500 | `server_error` | Raw exception message |

#### Response Schema
- Legacy encrypt/decrypt/metadata/ocr: `{ "job_id": "<string>" }` with HTTP 202.
- Feature encrypt/decrypt: PDF bytes with `application/pdf` content type.
- Feature check-encryption: JSON object describing encryption status.
- Vault lock/unlock: binary payload with appropriate content type and `Content-Disposition`.

#### Practical Client Example
To apply password protection synchronously:

1. Send `POST /api/pdf/encrypt` with:
   - `file`: the PDF.
   - `user_password`: required user password.
   - `owner_password`: optional owner password.
   - Permission flags as needed.
2. Save the returned PDF bytes.

To remove protection:

1. Send `POST /api/pdf/decrypt` with:
   - `file`: the encrypted PDF.
   - `password`: the correct user password.
2. Save the returned unlocked PDF bytes.

**Section sources**
- [pdf_tools.py:240-290](file://backend/routers/pdf_tools.py#L240-L290)
- [encrypt_router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)

### Rotator: `/api/pdf/rotate`, `/api/pdf/rotate/info`, and `/api/pdf/rotate-pdf`

#### Central Legacy Rotate Endpoint
- `POST /api/pdf/rotate`
- Parameters:
  - `file`: PDF file.
  - `degrees`: rotation angle.
  - `pages`: optional comma-separated page numbers.
- Validation:
  - `degrees` must be a multiple of 90.
  - `pages` must be comma-separated integers when provided.
- Returns a job ID immediately.
- Output filename is `rotated.pdf`.

#### Feature Rotate Endpoints
- `POST /api/pdf/rotate/info`
  - Synchronous preview helper.
  - Accepts `file` and optional `password`.
  - Validates that the upload is a PDF.
  - Returns page count and a first-page thumbnail.
- `POST /api/pdf/rotate-pdf`
  - Synchronous base64-based rotation.
  - Accepts a JSON body with:
    - `file`: base64-encoded PDF string.
    - `rotations`: array of per-page rotation angles.
    - `deleted_pages`: optional array of page indices to delete.
    - `password`: optional unlock password.
  - Rotation angles must be 0, 90, 180, or 270 degrees.
  - Returns a JSON object with base64 `file`, `filename`, and `media_type`.

#### Request Parameters
| Parameter | Type | Required | Validation |
|---|---|---:|---|
| `file` | PDF file | Yes | Valid PDF |
| `degrees` | Integer | Yes for legacy rotate | Multiple of 90 |
| `pages` | String | No | Comma-separated integers |
| `password` | String | No | Unlock password for preview or base64 rotation |
| `rotations` | Integer array | Yes for base64 rotate | Values modulo 360 must be in `{0, 90, 180, 270}` |
| `deleted_pages` | Integer array | No | Page indices to remove |

#### Response Schema
- Legacy rotate: `{ "job_id": "<string>" }` with HTTP 202.
- Feature rotate info: `{ "page_count": number, "thumbnail": "data:image/jpeg;base64,..." }`.
- Base64 rotate: `{ "file": "<base64>", "filename": "rotated.pdf", "media_type": "application/pdf" }`.

#### Practical Client Example
To rotate every page by 180 degrees using the base64 interface:

1. Encode the PDF as base64.
2. Send `POST /api/pdf/rotate-pdf` with:
   - `file`: base64 PDF string.
   - `rotations`: `[180, 180, ...]` matching the number of pages.
3. Decode the returned `file` field and save it as a PDF.

```mermaid
flowchart TD
    Start(["Rotate Request"]) --> CheckDegrees["Check degrees is multiple of 90"]
    CheckDegrees --> DegreesOK{"Valid degree?"}
    DegreesOK -->|No| Reject["Return 422"]
    DegreesOK -->|Yes| ParsePages["Parse optional pages list"]
    ParsePages --> CreateJob["Create background job"]
    CreateJob --> ReturnJobId["Return 202 with job_id"]
```

**Diagram sources**
- [pdf_tools.py:155-210](file://backend/routers/pdf_tools.py#L155-L210)
- [rotate_router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)

**Section sources**
- [pdf_tools.py:155-210](file://backend/routers/pdf_tools.py#L155-L210)
- [rotate_router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)

### Editor: `/api/pdf/editor/*`

The editor tool provides a browser-oriented edit workflow rather than a simple bulk transformation.

#### Endpoints
- `GET /api/pdf/editor/info`
  - Placeholder metadata indicating the tool is ready.
- `POST /api/pdf/editor/load-pages`
  - Loads a PDF and returns editable page thumbnails.
  - Accepts `file`.
  - Validates that the upload is a PDF.
- `POST /api/pdf/editor/save`
  - Saves edited pages back into a PDF.
  - Accepts a JSON body:
    - `file`: base64-encoded source PDF.
    - `edits`: array of `{ "page_number": number, "image": string }`.
    - `filename`: optional desired output filename.
  - Returns a JSON object with base64 `file`, `filename`, and `media_type`.

#### Request Parameters
| Parameter | Endpoint | Type | Required | Notes |
|---|---|---|---:|---|
| `file` | `load-pages` | PDF file | Yes | Uploaded PDF |
| `file` | `save` | Base64 string | Yes | Source PDF used by the browser editor |
| `edits` | `save` | Array | Yes | One edit per modified page |
| `page_number` | `edits[].page_number` | Integer | Yes | Page number, ≥ 1 |
| `image` | `edits[].image` | Base64 string | Yes | Edited page image |
| `filename` | `save` | String | No | Defaults to `edited.pdf` |

#### Response Schema
- `info`: `{ "tool": "Edit PDF", "status": "ready", "message": "PDF page loading is available." }`.
- `load-pages`: engine-dependent page thumbnail payload.
- `save`: `{ "file": "<base64>", "filename": "<string>", "media_type": "application/pdf" }`.

#### Practical Client Example
To edit a PDF in the browser:

1. Upload the PDF to `/api/pdf/editor/load-pages`.
2. Apply edits in the UI; each edit records a page number and base64 image.
3. Send the edited payload to `/api/pdf/editor/save`.
4. Decode the returned base64 PDF and let the user download it.

**Section sources**
- [editor_router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)

### Watermark: `/api/pdf/watermark` and `/api/pdf/watermark/*`

There are two watermark implementations:

1. **Legacy router** at `backend/routers/pdf_tools.py`:
   - `POST /api/pdf/watermark`
   - Accepts `text`, `font_size`, and `opacity`.
   - Returns a job ID immediately.
   - Output filename is `watermarked.pdf`.

2. **Feature router** at `backend/tools/documents/pdf_tools/water_mark/router.py`:
   - `POST /api/pdf/watermark/info`
     - Synchronous preview helper returning page count, file size, and a high-definition first-page thumbnail.
   - `POST /api/pdf/watermark/process`
     - Async watermark job.
     - Richer options including mode, font family, color, opacity, angle, spacing, position percentages, signature image support, password, and output filename.

#### Legacy Watermark Parameters
| Parameter | Type | Required | Validation |
|---|---|---:|---|
| `file` | PDF file | Yes | Valid PDF |
| `text` | String | Yes | Watermark text |
| `font_size` | Integer | No | Default 48; between 8 and 200 |
| `opacity` | Float | No | Default 0.25; between 0.0 and 1.0 |

#### Feature Watermark Parameters
| Parameter | Type | Required | Default | Notes |
|---|---|---:|---|---|
| `file` | PDF file | Yes | — | Source PDF |
| `mode` | String | No | `"text"` | Watermark mode |
| `text` | String | No | Empty string | Text watermark content |
| `font_family` | String | No | `"helv"` | Font family |
| `font_size` | Float | No | 48.0 | Font size |
| `color` | String | No | `"#FF0000"` | Color value |
| `opacity` | Float | No | 0.5 | Transparency |
| `angle` | Float | No | -45.0 | Rotation angle |
| `spacing` | Float | No | 0.0 | Spacing control |
| `x_pct` | Float | No | 50.0 | Horizontal position percentage |
| `y_pct` | Float | No | 50.0 | Vertical position percentage |
| `signature_data_url` | String | No | Empty string | Image signature data URL |
| `sign_width_pct` | Float | No | 34.0 | Signature width percentage |
| `password` | String | No | None | Unlock password for encrypted PDF |
| `output_filename` | String | No | `"watermarked"` | Missing `.pdf` is added |

#### Response Schema
- Legacy watermark: `{ "job_id": "<string>" }` with HTTP 202.
- Feature watermark info: preview JSON with page count, file size, and HD thumbnail.
- Feature watermark process: `{ "job_id": "<string>" }` with HTTP 202.
- Download: watermarked PDF bytes.

#### Practical Client Example
To add diagonal red text watermark:

1. Call `/api/pdf/watermark/info` to preview the document.
2. Call `/api/pdf/watermark/process` with:
   - `file`: the PDF.
   - `text`: desired watermark text.
   - `color`: `"#FF0000"`.
   - `opacity`: desired transparency.
   - `angle`: `-45.0`.
   - `output_filename`: optional name.
3. Poll progress and download the watermarked PDF.

```mermaid
flowchart TD
    Start(["Watermark Request"]) --> ValidateFile["Validate PDF upload"]
    ValidateFile --> BuildOptions["Build watermark options"]
    BuildOptions --> EnsureExtension["Ensure output ends with .pdf"]
    EnsureExtension --> CreateJob["Create background job"]
    CreateJob --> ReturnJobId["Return 202 with job_id"]
```

**Diagram sources**
- [watermark_router.py:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)

**Section sources**
- [pdf_tools.py:210-230](file://backend/routers/pdf_tools.py#L210-L230)
- [watermark_router.py:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)

### Extractor: `/api/pdf/extractor/*`

#### Purpose
Extract embedded images from a PDF and package them as PNG files inside a ZIP archive.

#### Endpoints
- `POST /api/pdf/extractor/info`
  - Synchronous preview helper.
  - Accepts `file` and optional `password`.
  - Returns page count and a first-page thumbnail.
- `POST /api/pdf/extractor/extract`
  - Async extraction job.
  - Accepts `file`, optional `selected_pages`, optional `password`, and optional `output_filename`.
  - Returns a ZIP archive.

#### Request Parameters
| Parameter | Type | Required | Validation |
|---|---|---:|---|
| `file` | PDF file | Yes | Valid PDF |
| `selected_pages` | JSON string | No | JSON array of integers; ignored if absent |
| `password` | String | No | Unlock password for encrypted PDF |
| `output_filename` | String | No | Defaults to a sanitized version of the source filename with `_images`; missing `.zip` is added |

#### Validation Rules
- `selected_pages` must be a valid JSON array.
- Every element must be convertible to an integer.
- If no pages are specified, extraction applies to all pages.
- If no embedded images are found, the job stores an error prefixed with `NO_IMAGES:` so the frontend can treat it as informational rather than fatal.

#### Response Schema
- Info endpoint: `{ "page_count": number, "thumbnail": "data:image/jpeg;base64,..." }`.
- Extract endpoint: `{ "job_id": "<string>" }` with HTTP 202.
- Download: ZIP archive containing extracted images.

#### Practical Client Example
To extract images from specific pages:

1. Optionally call `/api/pdf/extractor/info` to preview the document.
2. Call `/api/pdf/extractor/extract` with:
   - `file`: the PDF.
   - `selected_pages`: `'["1", "3", "5"]'`.
   - `password`: if the PDF is encrypted.
   - `output_filename`: optional ZIP name.
3. Poll progress and download the ZIP.

**Section sources**
- [extractor_router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)

### Synchronous Helpers: Page Count and Thumbnail

The central PDF tools router provides two synchronous helpers that do not create jobs:

- `POST /api/pdf/page-count`
  - Accepts `file`.
  - Returns `{ "page_count": number }`.
- `POST /api/pdf/thumbnail`
  - Accepts `file`.
  - Returns `{ "thumbnail": "data:image/jpeg;base64,<jpeg>" }`.

These endpoints read the entire PDF into memory, open it with PyMuPDF, and compute the result directly. They are useful for lightweight previews before starting a heavier asynchronous operation.

**Section sources**
- [pdf_tools.py:1-120](file://backend/routers/pdf_tools.py#L1-L120)
- [splitter_router.py:38-72](file://backend/tools/documents/pdf_tools/splitter/router.py#L38-L72)

## Dependency Analysis
The PDF tools depend on:

- **FastAPI routers**: route HTTP requests and parse multipart form data.
- **PyMuPDF (`fitz`)**: used to open PDFs, inspect page counts, render thumbnails, and perform transformations.
- **pikepdf**: used by the feature encrypt router for encryption-related exceptions and operations.
- **Job store**: holds job state, progress, filenames, media types, results, and errors.
- **Thread pool executor**: runs heavy PDF operations off the event loop.
- **SSE progress router**: streams job state and progress, and serves completed downloads.

```mermaid
graph LR
    Router["FastAPI Router"] --> Engine["PDF Engine Function"]
    Router --> JobStore["Job Store"]
    JobStore --> SSE["SSE Progress Stream"]
    JobStore --> Download["Download Handler"]
    Engine --> PyMuPDF["PyMuPDF"]
    Engine --> PikePDF["pikepdf"]
    SSE --> Client["Client"]
    Download --> Client
```

**Diagram sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [encrypt_router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)

**Section sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Performance Considerations
Several implementation details affect performance and memory usage:

1. **Full-file memory reads**: Most routers call `_read(upload)` and store the entire uploaded PDF in memory before passing it to the engine. This simplifies processing but means memory usage scales with file size.
2. **Threading model**: Heavy operations run in a thread pool via `job_executor.submit`, preventing blocking of the async event loop.
3. **Progress granularity**: Some engines use explicit progress updates at 10% and 95%, while others use a smooth-progress context manager. This affects how responsive the progress bar feels.
4. **Thumbnail generation**: Thumbnails are rendered at a higher resolution matrix (for example 3× scaling) and encoded as JPEG, which improves visual quality but increases CPU and temporary memory use.
5. **ZIP outputs**: Splitting, image extraction, and some advanced operations produce ZIP archives. These may temporarily hold many intermediate files or images in memory or disk-backed storage before being streamed.
6. **No explicit global file-size limit**: The routers themselves do not enforce a hard maximum upload size. Limits should be enforced at the reverse proxy, load balancer, or application gateway layer.
7. **Large PDF recommendations**:
   - Prefer feature-scoped preview endpoints like `/api/pdf/compressor/info`, `/api/pdf/watermark/info`, and `/api/pdf/extractor/info` before starting expensive jobs.
   - Use page-range splitting instead of full-document operations when possible.
   - Avoid merging excessively large numbers of files; the merger enforces a maximum of 20 files.
   - Monitor server memory when processing very large PDFs, especially on mobile or constrained environments.

[No sources needed since this section provides general guidance derived from the referenced files]

## Troubleshooting Guide

### Common Validation Errors
| Symptom | Likely Cause | Resolution |
|---|---|---|
| HTTP 422 `end_page must be >= start_page` | Invalid page range | Ensure the end page is greater than or equal to the start page. |
| HTTP 422 `degrees must be a multiple of 90` | Invalid rotation angle | Use 90, 180, 270, or multiples thereof. |
| HTTP 422 `pages must be comma-separated integers` | Malformed pages parameter | Pass a comma-separated list of integers. |
| HTTP 422 `At least two PDF files are required` | Too few files for merge | Upload at least two PDFs. |
| HTTP 422 `Maximum 20 PDF files per merge request` | Too many files | Reduce the number of merged PDFs to 20 or fewer. |
| HTTP 422 `Invalid File Format. Please select a valid PDF file.` | Non-PDF upload | Upload a PDF file or set `Content-Type: application/pdf`. |
| HTTP 422 `selected_pages must be a JSON array` | Invalid selection parameter | Pass a JSON array of page numbers. |
| HTTP 400 `incorrect_password` | Wrong password | Verify the user or decryption password. |
| HTTP 400 `invalid_file` | Corrupt or unsupported PDF | Verify the file is a valid PDF. |
| HTTP 404 `Job not ready or not found` | Download requested too early or invalid job ID | Wait for SSE `state: done`, then retry the download. |

### SSE Workflow Problems
- **Connection closed unexpectedly**: The backend includes a Windows-specific workaround for SSE disconnect handling, but clients should still handle disconnections gracefully and reconnect if necessary.
- **Stuck at running**: If the job never reaches `done` or `error`, verify that the job ID is valid and that the server is healthy.
- **Error event received**: Inspect the `error` field in the SSE event. For extractor jobs, an informational `NO_IMAGES:...` error indicates that no embedded images were found rather than a server failure.

### File Size and Memory Issues
- Large uploads may exceed proxy or server limits even if the FastAPI router does not explicitly reject them.
- Merging many large PDFs or extracting many embedded images can cause high memory pressure.
- Prefer smaller page ranges, fewer merge inputs, and targeted extraction whenever possible.

**Section sources**
- [pdf_tools.py:100-290](file://backend/routers/pdf_tools.py#L100-L290)
- [merger_router.py:120-188](file://backend/tools/documents/pdf_tools/merger/router.py#L120-L188)
- [rotate_router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [extractor_router.py:60-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L60-L160)
- [encrypt_router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Conclusion
ToolCEO’s PDF tools expose a consistent API surface with two complementary patterns:

- **Synchronous helpers** return immediate JSON responses for lightweight operations such as page count, thumbnail generation, preview information, and synchronous encryption or base64-based editing.
- **Asynchronous job endpoints** return HTTP 202 with a job ID, allowing clients to poll SSE progress and then download results.

The most important operational contract is the job lifecycle:

1. Submit a multipart form request.
2. Receive a job ID.
3. Poll `/api/progress/{job_id}` until `state` is `done` or `error`.
4. Fetch the result from `/api/download/{job_id}`.

For production integrations, clients should validate input parameters, handle 422 validation errors, handle 400 and 500 structured error responses where applicable, respect the supported input formats, and implement retries and backoff for SSE and download requests.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Complete Endpoint Summary

| Tool | Endpoint | Method | Input | Output | Async? |
|---|---|---:|---|---|---:|
| Splitter | `/api/pdf/split` | POST | `file`, optional `start_page`, `end_page`, `chunk_size` | Job ID | Yes |
| Merger | `/api/pdf/merge` | POST | `files[]` | Job ID | Yes |
| Merger | `/api/pdf/merger/info` | POST | `file`, optional `password` | Preview JSON | No |
| Merger | `/api/pdf/merger/merge` | POST | `files[]`, optional `passwords[]`, `output_filename` | Job ID | Yes |
| Compressor | `/api/pdf/compress` | POST | `file` | Job ID | Yes |
| Compressor | `/api/pdf/compressor/info` | POST | `file`, optional `password` | Preview JSON | No |
| Compressor | `/api/pdf/compressor/compress` | POST | `file`, optional `password`, `max_file_size`, `output_filename` | Job ID | Yes |
| Encrypt | `/api/pdf/encrypt` | POST | `file`, `user_password`, optional `owner_password` | Job ID or encrypted PDF | Both |
| Decrypt | `/api/pdf/decrypt` | POST | `file`, `password` | Job ID or decrypted PDF | Both |
| Check encryption | `/api/pdf/check-encryption` | POST | `file` | Encryption status JSON | No |
| Rotate | `/api/pdf/rotate` | POST | `file`, `degrees`, optional `pages` | Job ID | Yes |
| Rotate info | `/api/pdf/rotate/info` | POST | `file`, optional `password` | Preview JSON | No |
| Rotate base64 | `/api/pdf/rotate-pdf` | POST | Base64 PDF payload | Base64 PDF JSON | No |
| Editor info | `/api/pdf/editor/info` | GET | None | Metadata JSON | No |
| Editor load | `/api/pdf/editor/load-pages` | POST | `file` | Page thumbnails | No |
| Editor save | `/api/pdf/editor/save` | POST | Base64 PDF + edits | Base64 PDF JSON | No |
| Watermark | `/api/pdf/watermark` | POST | `file`, `text`, `font_size`, `opacity` | Job ID | Yes |
| Watermark info | `/api/pdf/watermark/info` | POST | `file`, optional `password` | Preview JSON | No |
| Watermark process | `/api/pdf/watermark/process` | POST | Rich watermark options | Job ID | Yes |
| Extractor info | `/api/pdf/extractor/info` | POST | `file`, optional `password` | Preview JSON | No |
| Extractor extract | `/api/pdf/extractor/extract` | POST | `file`, optional `selected_pages`, `password`, `output_filename` | Job ID | Yes |
| Shared progress | `/api/progress/{job_id}` | GET | Job ID | SSE events | Streaming |
| Shared download | `/api/download/{job_id}` | GET | Job ID | File bytes | Immediate |
| Page count | `/api/pdf/page-count` | POST | `file` | Page count JSON | No |
| Thumbnail | `/api/pdf/thumbnail` | POST | `file` | Thumbnail data URI JSON | No |

**Section sources**
- [pdf_tools.py:1-311](file://backend/routers/pdf_tools.py#L1-L311)
- [splitter_router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [merger_router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [compressor_router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [encrypt_router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)
- [rotate_router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [editor_router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [watermark_router.py:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)
- [extractor_router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)