# Documents API

<cite>
**Referenced Files in This Document**   
- [main.py](file://backend/main.py)
- [pdf_tools.py](file://backend/routers/pdf_tools.py)
- [sse_progress.py](file://backend/routers/sse_progress.py)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
- [splitter_router.py](file://backend/tools/documents/pdf_tools/splitter/router.py)
- [merger_router.py](file://backend/tools/documents/pdf_tools/merger/router.py)
- [compressor_router.py](file://backend/tools/documents/pdf_tools/compressor/router.py)
- [encrypt_router.py](file://backend/tools/documents/pdf_tools/encrypt/router.py)
- [rotate_router.py](file://backend/tools/documents/pdf_tools/rotate/router.py)
- [editor_router.py](file://backend/tools/documents/pdf_tools/editor/router.py)
- [watermark_router.py](file://backend/tools/documents/pdf_tools/water_mark/router.py)
- [extractor_router.py](file://backend/tools/documents/pdf_tools/extractor/router.py)
- [docx_convertor_router.py](file://backend/tools/documents/docx_convertor/router.py)
- [xlsx_convertor_router.py](file://backend/tools/documents/xlsx_convertor/router.py)
- [pptx_convertor_router.py](file://backend/tools/documents/pptx_convertor/router.py)
- [txt_convertor_router.py](file://backend/tools/documents/txt_convertor/router.py)
- [odt_convertor_router.py](file://backend/tools/documents/odt_convertor/router.py)
- [csv_convertor_router.py](file://backend/tools/documents/csv_convertor/router.py)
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
This document describes ToolCEO’s document conversion and PDF tool APIs under `/api/documents`-adjacent families, primarily:

- `/api/pdf/*` — PDF tools and shared progress/download endpoints.
- `/api/pdf/merger/*`, `/api/pdf/compressor/*`, `/api/pdf/watermark/*`, `/api/pdf/extractor/*`, `/api/pdf/rotate/*`, `/api/pdf/editor/*` — feature-scoped sub-routers.
- `/api/docx/{target}/convert`, `/api/xlsx/{target}/convert`, `/api/pptx/{target}/convert`, `/api/txt/{target}/convert`, `/api/odt/{target}/convert`, `/api/csv/{target}/convert` — Office/text format converters.
- `/api/progress/{job_id}` and `/api/download/{job_id}` — shared SSE progress and result download endpoints.

The system uses two endpoint patterns:

| Pattern | Behavior | Typical response |
|---|---|---|
| Synchronous helpers | Process one small operation immediately. | JSON body with metadata or a base64 payload. |
| Async jobs | Enqueue work, return `202 Accepted` with `job_id`. | `{ "job_id": "..." }` |

Async jobs follow the standard lifecycle: `pending → running (10–95%) → done (100%) | error`. Clients poll `/api/progress/{job_id}` via Server-Sent Events, then fetch `/api/download/{job_id}` when the job state is `done`.

## Project Structure
The backend is a FastAPI application that mounts many routers under `/api`:

```mermaid
graph TB
    App["FastAPI Application<br/>backend/main.py"]
    PdfTools["PDF Tools Router<br/>backend/routers/pdf_tools.py"]
    PdfConversions["PDF Conversions Router<br/>backend/routers/pdf_conversions.py"]
    Progress["Progress & Download Router<br/>backend/routers/sse_progress.py"]
    Splitter["Splitter Sub-router<br/>tools/documents/pdf_tools/splitter/router.py"]
    Merger["Merger Sub-router<br/>tools/documents/pdf_tools/merger/router.py"]
    Compressor["Compressor Sub-router<br/>tools/documents/pdf_tools/compressor/router.py"]
    Encrypt["Encrypt / Vault Sub-router<br/>tools/documents/pdf_tools/encrypt/router.py"]
    Rotate["Rotate Sub-router<br/>tools/documents/pdf_tools/rotate/router.py"]
    Editor["Editor Sub-router<br/>tools/documents/pdf_tools/editor/router.py"]
    Watermark["Watermark Sub-router<br/>tools/documents/pdf_tools/water_mark/router.py"]
    Extractor["Extractor Sub-router<br/>tools/documents/pdf_tools/extractor/router.py"]
    Docx["DOCX Converter Router<br/>tools/documents/docx_convertor/router.py"]
    Xlsx["XLSX Converter Router<br/>tools/documents/xlsx_convertor/router.py"]
    Pptx["PPTX Converter Router<br/>tools/documents/pptx_convertor/router.py"]
    Txt["TXT Converter Router<br/>tools/documents/txt_convertor/router.py"]
    Odt["ODT Converter Router<br/>tools/documents/odt_convertor/router.py"]
    Csv["CSV Converter Router<br/>tools/documents/csv_convertor/router.py"]

    App --> PdfTools
    App --> PdfConversions
    App --> Progress
    App --> Splitter
    App --> Merger
    App --> Compressor
    App --> Encrypt
    App --> Rotate
    App --> Editor
    App --> Watermark
    App --> Extractor
    App --> Docx
    App --> Xlsx
    App --> Pptx
    App --> Txt
    App --> Odt
    App --> Csv
```

**Diagram sources**
- [main.py:52-199](file://backend/main.py#L52-L199)
- [pdf_tools.py:1-311](file://backend/routers/pdf_tools.py#L1-L311)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [splitter_router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [merger_router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [compressor_router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [encrypt_router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)
- [rotate_router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [editor_router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [watermark_router.py:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)
- [extractor_router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [docx_convertor_router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [xlsx_convertor_router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [pptx_convertor_router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [txt_convertor_router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [odt_convertor_router.py:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)
- [csv_convertor_router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)

**Section sources**
- [main.py:52-199](file://backend/main.py#L52-L199)

## Core Components

### Job Lifecycle Model
Every async endpoint follows the same contract:

1. Client uploads files via `multipart/form-data`.
2. Server creates a job and returns `202 { "job_id": "..." }`.
3. Client opens an SSE connection to `/api/progress/{job_id}`.
4. The server emits events containing `state`, `progress`, optional `filename`, `media_type`, and optional error or compression statistics.
5. When `state == "done"`, client calls `/api/download/{job_id}` for the binary result.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Endpoint as "Tool Endpoint"
    participant Jobs as "Job Store"
    participant Executor as "ThreadPoolExecutor"
    participant SSE as "SSE Progress"
    participant Download as "Download"

    Client->>Endpoint: POST multipart/form-data
    Endpoint->>Jobs: create_job()
    Endpoint-->>Client: 202 { "job_id" }
    Endpoint->>Executor: submit(job_runner)
    Client->>SSE: GET /api/progress/{job_id}
    SSE-->>Client: data: {"state":"running","progress":10}
    Executor->>Jobs: set_progress(10..95)
    Executor->>Jobs: set_done(result, filename, media_type)
    SSE-->>Client: data: {"state":"done","progress":100,"filename":...}
    Client->>Download: GET /api/download/{job_id}
    Download-->>Client: File bytes + Content-Disposition
```

**Diagram sources**
- [pdf_tools.py:1-311](file://backend/routers/pdf_tools.py#L1-L311)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Architecture Overview
The backend composes multiple feature routers:

- Legacy monolithic PDF tools router at `/api/pdf/*`.
- Feature-scoped routers under `/api/pdf/merger`, `/api/pdf/compressor`, `/api/pdf/watermark`, `/api/pdf/extractor`, `/api/pdf/rotate`, `/api/pdf/editor`.
- Shared progress and download endpoints under `/api/progress` and `/api/download`.
- Format-specific converters under `/api/docx`, `/api/xlsx`, `/api/pptx`, `/api/txt`, `/api/odt`, `/api/csv`.
- Additional PDF conversions under `/api/convert`.

```mermaid
graph LR
    Client["HTTP Client"]
    Api["/api Routes"]
    PdfTools["/api/pdf/*"]
    ScopedPdf["Scoped PDF Tools"]
    Converters["Office / Text Converters"]
    Progress["/api/progress/{id}"]
    Download["/api/download/{id}"]
    JobStore["In-memory Job Store"]

    Client --> Api
    Api --> PdfTools
    Api --> ScopedPdf
    Api --> Converters
    Api --> Progress
    Api --> Download
    ScopedPdf --> JobStore
    PdfTools --> JobStore
    Converters --> JobStore
    Progress --> JobStore
    Download --> JobStore
```

**Diagram sources**
- [main.py:52-199](file://backend/main.py#L52-L199)
- [pdf_tools.py:1-311](file://backend/routers/pdf_tools.py#L1-L311)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Detailed Component Analysis

### Shared Synchronous Endpoints

#### `POST /api/pdf/page-count`
- Purpose: Return the page count of a PDF without creating a job.
- Request:
  - `file`: required multipart file upload.
- Response:
  - `200 OK`: `{ "page_count": number }`
  - `422`: Could not read PDF.
- Notes:
  - Implemented by both the legacy router and the splitter sub-router.

#### `POST /api/pdf/thumbnail`
- Purpose: Render the first page of a PDF as a base64 JPEG data URI.
- Request:
  - `file`: required multipart file upload.
- Response:
  - `200 OK`: `{ "thumbnail": "data:image/jpeg;base64,..." }`
  - `422`: Could not render thumbnail.

**Section sources**
- [pdf_tools.py:1-311](file://backend/routers/pdf_tools.py#L1-L311)
- [splitter_router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)

### Legacy PDF Tools (`/api/pdf`)

These endpoints are defined in the legacy PDF tools router and generally return `202 Accepted` with a job ID.

| Endpoint | Method | Key Form Fields | Behavior | Output Filename | Media Type |
|---|---:|---|---|---|---|
| `/api/pdf/merge` | `POST` | `files[]` | Merge multiple PDFs into one. | `merged.pdf` | `application/pdf` |
| `/api/pdf/split` | `POST` | `file`, `start_page`, `end_page`, `chunk_size` | Range split produces one PDF; no range auto-chunks into ZIP. | `split_{start}-{end}.pdf` or `split_pdfs.zip` | `application/pdf` or `application/zip` |
| `/api/pdf/compress` | `POST` | `file` | Compress PDF to reduce size. | `compressed.pdf` | `application/pdf` |
| `/api/pdf/rotate` | `POST` | `file`, `degrees`, `pages` | Rotate pages; degrees must be a multiple of 90. | `rotated.pdf` | `application/pdf` |
| `/api/pdf/watermark` | `POST` | `file`, `text`, `font_size`, `opacity` | Add diagonal text watermark. | `watermarked.pdf` | `application/pdf` |
| `/api/pdf/encrypt` | `POST` | `file`, `user_password`, `owner_password` | Encrypt with AES-256. | `encrypted.pdf` | `application/pdf` |
| `/api/pdf/decrypt` | `POST` | `file`, `password` | Remove password protection. | `decrypted.pdf` | `application/pdf` |
| `/api/pdf/metadata` | `POST` | `file` | Extract metadata and statistics. | `metadata.json` | `application/json` |
| `/api/pdf/ocr` | `POST` | `file`, `language`, `dpi` | Extract text using OCR. | `ocr_output.txt` | `text/plain` |

Validation rules from the legacy router include:

- `/api/pdf/merge`: at least two files.
- `/api/pdf/split`: `start_page >= 1`, `end_page >= 1`; if provided, `end_page >= start_page`.
- `/api/pdf/rotate`: `degrees % 90 == 0`; `pages` must be comma-separated integers when present.
- `/api/pdf/watermark`: `font_size` between 8 and 200; `opacity` between 0.0 and 1.0.

**Section sources**
- [pdf_tools.py:1-311](file://backend/routers/pdf_tools.py#L1-L311)

### Feature-Scoped PDF Tools

#### PDF Splitter: `/api/pdf/split`
The splitter sub-router provides the canonical implementation of:

- `POST /api/pdf/page-count`
- `POST /api/pdf/thumbnail`
- `POST /api/pdf/split`

Request schema for split:

| Field | Type | Required | Validation |
|---|---|---:|---|
| `file` | `UploadFile` | Yes | PDF input. |
| `start_page` | integer form field | No | Must be ≥ 1 when present. |
| `end_page` | integer form field | No | Must be ≥ 1 when present. |
| `chunk_size` | integer form field | No | Must be ≥ 1 when present. |

Behavior:

- If neither `start_page` nor `end_page` is provided, the server computes an automatic chunk size based on total page count and returns a ZIP archive.
- If a range is provided, it returns a single PDF covering that range.
- Invalid ranges raise HTTP 422.

```mermaid
flowchart TD
    Start(["Split Request"]) --> ReadFile["Read uploaded PDF"]
    ReadFile --> HasRange{"start_page or end_page provided?"}
    HasRange -->|No| AutoChunk["Compute effective chunk size"]
    AutoChunk --> SubmitZip["Submit ZIP split job"]
    HasRange -->|Yes| ValidateRange["Validate end_page >= start_page"]
    ValidateRange --> Valid{"Valid range?"}
    Valid -->|No| Error422["Return 422"]
    Valid -->|Yes| SubmitPdf["Submit single-page-range PDF job"]
    SubmitZip --> Accept202["Return 202 { job_id }"]
    SubmitPdf --> Accept202
```

**Diagram sources**
- [splitter_router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)

**Section sources**
- [splitter_router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)

#### PDF Merger: `/api/pdf/merger`
Endpoints:

| Endpoint | Method | Purpose | Request Schema | Response |
|---|---:|---|---|---|
| `/api/pdf/merger/info` | `POST` | Preview page count and first-page thumbnail for one PDF. | `file`, optional `password` | `{ "page_count", "thumbnail" }` |
| `/api/pdf/merger/merge` | `POST` | Merge 2–20 PDFs in order. | `files[]`, optional `passwords[]`, optional `output_filename` | `202 { "job_id" }` |

Key validation:

- Minimum 2 files.
- Maximum 20 files.
- `passwords[]` is a JSON-encoded list of strings matching the length of `files[]`; empty string means no password.
- `output_filename` defaults to `merged.pdf` if missing or missing the `.pdf` extension.

**Section sources**
- [merger_router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)

#### PDF Compressor: `/api/pdf/compressor`
Endpoints:

| Endpoint | Method | Purpose | Request Schema | Response |
|---|---:|---|---|---|
| `/api/pdf/compressor/info` | `POST` | Preview page count, file size, and first-page thumbnail. | `file`, optional `password` | `{ "page_count", "file_size", "thumbnail" }` |
| `/api/pdf/compressor/compress` | `POST` | Compress a PDF with structural optimization and optional adaptive quality. | `file`, optional `password`, optional `max_file_size`, optional `output_filename` | `202 { "job_id" }` |

Compression options:

- `max_file_size`: target output size in bytes; omitted or non-positive means structural-only compression.
- `output_filename`: defaults to `compressed.pdf`.

**Section sources**
- [compressor_router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)

#### PDF Encrypt / Decrypt / Vault: `/api/pdf` (encrypt router)
This router overrides the legacy encrypt behavior and adds vault support.

| Endpoint | Method | Purpose | Request Schema | Response |
|---|---:|---|---|---|
| `/api/pdf/encrypt` | `POST` | Encrypt PDF with user/password and permission restrictions. | `file`, `user_password`, optional `owner_password`, optional `encryption_level`, optional permission flags | `200` PDF bytes |
| `/api/pdf/decrypt` | `POST` | Unlock a password-protected PDF. | `file`, `password` | `200` PDF bytes |
| `/api/pdf/check-encryption` | `POST` | Check encryption status and restrictions. | `file` | JSON encryption info |
| `/api/pdf/vault-lock` | `POST` | Lock PDF into a ToolCEO Vault `.tceo` container. | `file`, `password`, optional `hint` | `200` octet-stream `.tceo` bytes |
| `/api/pdf/vault-unlock` | `POST` | Recover PDF from a `.tceo` container. | `file`, `password` | `200` PDF bytes |
| `/api/pdf/vault-check` | `POST` | Check whether a file is a `.tceo` container. | `file` | JSON check result |

Error responses use structured JSON:

| Status | Error Code | Meaning |
|---:|---|---|
| `400` | `incorrect_password` | Wrong password. |
| `400` | `invalid_file` | Not a valid PDF. |
| `400` | `not_encrypted` | File is not encrypted. |
| `400` | `password_too_short` | Password too short. |
| `400` | `invalid_pdf` | Invalid PDF. |
| `400` | `not_tceo_file` | Not a ToolCEO Vault file. |
| `400` | `wrong_password` | Wrong vault password. |
| `500` | `server_error` | Unexpected server error. |

Important distinction: this router returns immediate file bytes rather than async jobs for encrypt/decrypt/check/vault operations.

**Section sources**
- [encrypt_router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)

#### PDF Rotate: `/api/pdf/rotate`
Endpoints:

| Endpoint | Method | Purpose | Request Schema | Response |
|---|---:|---|---|---|
| `/api/pdf/rotate/info` | `POST` | Page count and first-page thumbnail. | `file`, optional `password` | `{ "page_count", "thumbnail" }` |
| `/api/pdf/rotate-pdf` | `POST` | Rotate pages from a base64 PDF payload. | JSON body with `file`, `rotations`, optional `deleted_pages`, optional `password` | JSON with base64 PDF |

Rotation validation:

- Allowed rotation angles: `0`, `90`, `180`, `270`.
- Input supports stripping a leading `data:...;base64,` prefix before decoding.
- Upload validation requires `.pdf` filename or `application/pdf` content type.

**Section sources**
- [rotate_router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)

#### PDF Editor: `/api/pdf/editor`
Endpoints:

| Endpoint | Method | Purpose | Request Schema | Response |
|---|---:|---|---|---|
| `/api/pdf/editor/info` | `GET` | Placeholder metadata indicating editor readiness. | None | `{ "tool", "status", "message" }` |
| `/api/pdf/editor/load-pages` | `POST` | Load PDF pages and return editable thumbnails. | `file` | JSON with page data |
| `/api/pdf/editor/save` | `POST` | Save edited pages back into a PDF. | JSON body with `file`, `edits[]`, optional `filename` | JSON with base64 PDF |

Edit payload:

| Field | Type | Description |
|---|---|---|
| `file` | base64 string | Base64-encoded PDF. |
| `edits` | array | Array of page edits. |
| `edits[].page_number` | integer | One-based page number. |
| `edits[].image` | base64 string | Edited page image. |
| `filename` | string | Optional desired output filename. |

**Section sources**
- [editor_router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)

#### PDF Watermark: `/api/pdf/watermark`
Endpoints:

| Endpoint | Method | Purpose | Request Schema | Response |
|---|---:|---|---|---|
| `/api/pdf/watermark/info` | `POST` | Page count, file size, and HD first-page thumbnail. | `file`, optional `password` | preview info |
| `/api/pdf/watermark/process` | `POST` | Apply customizable watermark across all pages. | `file`, `mode`, `text`, `font_family`, `font_size`, `color`, `opacity`, `angle`, `spacing`, `x_pct`, `y_pct`, `signature_data_url`, `sign_width_pct`, optional `password`, optional `output_filename` | `202 { "job_id" }` |

Watermark options:

- `mode`: watermark mode, default `"text"`.
- `text`: watermark text.
- `font_family`: font family, default `"helv"`.
- `font_size`: numeric font size, default `48.0`.
- `color`: color string, default `"#FF0000"`.
- `opacity`: opacity float, default `0.5`.
- `angle`: rotation angle, default `-45.0`.
- `spacing`: spacing value, default `0.0`.
- `x_pct`, `y_pct`: position percentages, defaults `50.0`.
- `signature_data_url`: optional signature image data URL.
- `sign_width_pct`: signature width percentage, default `34.0`.
- `output_filename`: defaults to `watermarked.pdf`.

**Section sources**
- [watermark_router.py:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)

#### PDF Image Extractor: `/api/pdf/extractor`
Endpoints:

| Endpoint | Method | Purpose | Request Schema | Response |
|---|---:|---|---|---|
| `/api/pdf/extractor/info` | `POST` | Page count and first-page thumbnail. | `file`, optional `password` | preview info |
| `/api/pdf/extractor/extract` | `POST` | Extract embedded images as PNG files inside a ZIP. | `file`, optional `selected_pages`, optional `password`, optional `output_filename` | `202 { "job_id" }` |

`selected_pages` schema:

- JSON-encoded array of integers.
- Example request form value: `[1,3,5]`.
- Invalid JSON or non-array raises HTTP 422.

Special error handling:

- If no embedded images are found, the job stores an error beginning with `NO_IMAGES:` so the frontend can treat it as informational rather than a hard failure.

**Section sources**
- [extractor_router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)

### Shared Progress and Download Endpoints

#### `GET /api/progress/{job_id}`
- Streams Server-Sent Events with `text/event-stream`.
- Each event contains:
  - `state`: `pending`, `running`, `done`, or `error`.
  - `progress`: integer 0–100.
  - On `done`: `filename`, `media_type`, and optionally `original_size`, `compressed_size`, `saved_percent`, `destination_dir`.
  - On `error`: `error` message.
- Stops emitting after `done` or `error`.

#### `POST /api/cancel/{job_id}`
- Marks a running job as cancelled.
- Returns `{ "ok": true, "cancelled": boolean }`.

#### `GET /api/download/{job_id}`
- Returns finished file bytes.
- Adds `Content-Disposition` attachment header.
- Uses ASCII-safe filename when possible; falls back to RFC 5987 percent-encoding for non-ASCII names.
- Waits up to 10 seconds if the job is still running but SSE has already reported completion, closing the race window.
- Returns `404` if the job is not ready, not found, or has no result.

```mermaid
flowchart TD
    Start(["Progress Poll"]) --> Snapshot["Get job snapshot"]
    Snapshot --> Found{"Job exists?"}
    Found -->|No| NotFound["Emit error state"]
    Found -->|Yes| BuildPayload["Build payload with state and progress"]
    BuildPayload --> DoneState{"State is done or error?"}
    DoneState -->|Yes| EmitFinal["Emit final event and close stream"]
    DoneState -->|No| Sleep["Sleep briefly"]
    Sleep --> Start
    EmitFinal --> End(["End"])
```

**Diagram sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

**Section sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

### Office and Text Format Converters

All converters share the same async pattern:

- `POST /api/{format}/{target}/convert`
- Request: `multipart/form-data` with `file` and optional `output_filename`.
- Response: `202 Accepted` with `{ "job_id" }`.
- Result downloaded from `/api/download/{job_id}` with the appropriate `media_type`.

#### DOCX Converter: `/api/docx/{target}/convert`
Supported targets: `pdf`, `html`, `odt`, `txt`, `epub`, `md`.

| Target | Output Extension | Media Type |
|---|---|---|
| `pdf` | `.pdf` | `application/pdf` |
| `html` | `.html` | `text/html; charset=utf-8` |
| `odt` | `.odt` | OpenDocument text |
| `txt` | `.txt` | `text/plain` |
| `epub` | `.epub` | EPUB media type |
| `md` | `.md` | Markdown text |

Batch processing:
- Each endpoint accepts exactly one DOCX file per request.
- Multiple files require multiple HTTP requests.

**Section sources**
- [docx_convertor_router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)

#### XLSX Converter: `/api/xlsx/{target}/convert`
Supported targets: `pdf`, `csv`, `html`, `ods`, `txt`, `json`.

| Target | Output Extension | Special Behavior |
|---|---|---|
| `pdf` | `.pdf` | Single PDF. |
| `csv` | `.csv` or `.zip` | Single sheet becomes CSV; multiple sheets become ZIP. |
| `html` | `.html` | HTML representation. |
| `ods` | `.ods` | OpenDocument spreadsheet. |
| `txt` | `.txt` | Plain text. |
| `json` | `.json` | All sheets serialized as JSON. |

CSV-specific behavior:

- The CSV engine returns `(content, media_type, filename)` directly.
- Multi-sheet spreadsheets may produce a ZIP archive even though the target is named `csv`.

**Section sources**
- [xlsx_convertor_router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)

#### PPTX Converter: `/api/pptx/{target}/convert`
Supported targets: `pdf`, `html`, `images`, `odp`, `txt`, `pptx`.

| Target | Output Extension | Special Behavior |
|---|---|---|
| `pdf` | `.pdf` | Presentation as PDF. |
| `html` | `.html` | HTML presentation. |
| `images` | `.zip` | PNG slide images. |
| `odp` | `.odp` | OpenDocument presentation. |
| `txt` | `.txt` | Slide text extraction. |
| `pptx` | `.pptx` | Repair/compress existing PPTX. |

For `images`, the default output stem appends `_images` unless explicitly overridden.

**Section sources**
- [pptx_convertor_router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)

#### TXT Converter: `/api/txt/{target}/convert`
Supported targets: `pdf`, `docx`, `html`, `md`, `epub`, `odt`, `rtf`.

| Target | Output Extension |
|---|---|
| `pdf` | `.pdf` |
| `docx` | `.docx` |
| `html` | `.html` |
| `md` | `.md` |
| `epub` | `.epub` |
| `odt` | `.odt` |
| `rtf` | `.rtf` |

**Section sources**
- [txt_convertor_router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)

#### ODT Converter: `/api/odt/{target}/convert`
Supported targets: `pdf`, `docx`, `html`, `rtf`, `txt`, `epub`, `md`.

| Target | Output Extension |
|---|---|
| `pdf` | `.pdf` |
| `docx` | `.docx` |
| `html` | `.html` |
| `rtf` | `.rtf` |
| `txt` | `.txt` |
| `epub` | `.epub` |
| `md` | `.md` |

**Section sources**
- [odt_convertor_router.py:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)

#### CSV Converter: `/api/csv/{target}/convert`
Supported targets: `json`, `xlsx`, `html`, `md`, `pdf`, `txt`, `xml`, `sql`.

| Target | Output Extension |
|---|---|
| `json` | `.json` |
| `xlsx` | `.xlsx` |
| `html` | `.html` |
| `md` | `.md` |
| `pdf` | `.pdf` |
| `txt` | `.txt` |
| `xml` | `.xml` |
| `sql` | `.sql` |

**Section sources**
- [csv_convertor_router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)

### PDF Conversion Family: `/api/convert`

This router handles direct PDF conversion workflows such as PDF-to-DOCX, PDF-to-HTML, PDF-to-TXT, PDF-to-images, DOCX-to-PDF, HTML-to-PDF, Markdown-to-PDF, and images-to-PDF.

| Endpoint | Method | Input | Optional Parameters | Output |
|---|---:|---|---|---|
| `/api/convert/pdf-to-docx` | `POST` | `file` | None | `202 { "job_id" }`, result is DOCX |
| `/api/convert/pdf-to-html` | `POST` | `file` | None | `202 { "job_id" }`, result is HTML |
| `/api/convert/pdf-to-txt` | `POST` | `file` | None | `202 { "job_id" }`, result is TXT |
| `/api/convert/pdf-to-images` | `POST` | `file` | `dpi` (72–600, default 150) | `202 { "job_id" }`, result is ZIP |
| `/api/convert/docx-to-pdf` | `POST` | `file` | None | `202 { "job_id" }`, result is PDF |
| `/api/convert/html-to-pdf` | `POST` | `file` | None | `202 { "job_id" }`, result is PDF |
| `/api/convert/md-to-pdf` | `POST` | `file` | None | `202 { "job_id" }`, result is PDF |
| `/api/convert/images-to-pdf` | `POST` | `files[]` | None | `202 { "job_id" }`, result is PDF |

Notes:

- `pdf-to-images` renders each page to JPEG and returns a ZIP archive.
- `images-to-pdf` combines multiple images into one PDF.
- Other converters derive output filenames from the input filename stem.

**Section sources**
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)

## Dependency Analysis

```mermaid
graph TB
    Main["main.py"]
    Routers["Feature Routers"]
    Jobs["jobs.py"]
    Executor["job_executor.py"]
    SSE["sse_progress.py"]
    Engines["Engine Modules"]

    Main --> Routers
    Routers --> Jobs
    Routers --> Executor
    SSE --> Jobs
    Engines --> Jobs
    Engines --> Executor
```

**Diagram sources**
- [main.py:52-199](file://backend/main.py#L52-L199)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

### Coupling and Cohesion
- Each feature router is relatively cohesive: it owns its own endpoints, validation, filename logic, and job submission.
- Cross-cutting concerns are centralized:
  - Job storage and lifecycle: `jobs.py`.
  - Thread pool configuration: `job_executor.py`.
  - Progress streaming and downloads: `sse_progress.py`.
  - Application wiring: `main.py`.

### External Dependencies
- PyMuPDF (`fitz`): used for page counting, thumbnails, and some PDF operations.
- `pikepdf`: used by the encrypt/vault router for PDF encryption and vault containers.
- ThreadPoolExecutor: shared background execution with configurable parallelism.

### Potential Circular Dependencies
- Routers import `jobs` and `job_executor`, but those modules do not import routers.
- Engines are imported by routers but not vice versa.
- There is no evidence of circular imports among the documented routers.

**Section sources**
- [main.py:52-199](file://backend/main.py#L52-L199)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Performance Considerations

### Background Execution
- Long-running tool jobs run in a `ThreadPoolExecutor`.
- Default worker count is derived from CPU count, bounded between 4 and 8.
- Can be overridden by the environment variable `TOOLCEO_MAX_PARALLEL_JOBS`.

### Progress Tweening
- Some engines call `set_progress` only at start and end.
- The job monitor thread increments visible progress for long-running jobs whose progress stays below 94% and has not been updated recently.
- `smooth_progress` context manager increments progress smoothly while a slow conversion block executes.

### Memory Characteristics
- Most endpoints read uploaded files into memory as `bytes`.
- Large PDFs, multi-image archives, or batch image inputs can consume significant memory.
- Clients should avoid uploading extremely large files in a single request unless necessary.

### SSE Latency
- Progress polling sleeps approximately 0.25 seconds between events.
- This is suitable for UI responsiveness but may produce frequent network traffic if polled aggressively.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common HTTP Status Codes

| Status | Meaning | Typical Cause |
|---:|---|---|
| `200` | Success | Synchronous helper or synchronous encrypt/vault endpoint returned data. |
| `202` | Accepted | Async job created successfully. |
| `400` | Bad request | Engine-level error such as wrong password, invalid PDF, or unsupported vault operation. |
| `404` | Not found | Job not ready, not found, or missing result. |
| `422` | Validation error | Missing file, invalid form parameters, invalid page range, invalid rotations, or malformed selected pages. |
| `500` | Server error | Unexpected exception during rotation, editor save, or other internal processing. |

### Async Job Troubleshooting

| Symptom | Likely Cause | Resolution |
|---|---|---|
| SSE stream never closes | Job remains `running` | Check job state; cancel with `/api/cancel/{job_id}` if needed. |
| Download returns `404` | Job not finished yet or failed | Wait until SSE reports `done`; inspect `error` field. |
| Download filename looks wrong | Missing extension or unsafe characters | Server normalizes extension and escapes filenames. |
| Encryption fails with `incorrect_password` | Wrong user or owner password | Verify credentials; use `/api/pdf/check-encryption` or vault check endpoints. |
| Watermark extractor reports no images | PDF has no embedded images | Treat as informational; use `NO_IMAGES:` prefix detection. |

### Error Response Formats

Structured error responses from the encrypt/vault router:

```json
{
  "error": "incorrect_password",
  "message": "Wrong password"
}
```

Generic job errors are stored in the job store and surfaced through SSE:

```json
{
  "state": "error",
  "progress": 0,
  "error": "Operation description"
}
```

**Section sources**
- [encrypt_router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)

## Conclusion
ToolCEO’s documents API provides a consistent interface for PDF manipulation and document conversion:

- Synchronous helpers return immediate JSON results.
- Async jobs return `202 Accepted` and use a shared SSE progress and download contract.
- PDF tools cover splitting, merging, compression, encryption, rotation, editing, watermarks, and image extraction.
- Office and text converters support DOCX, XLSX, PPTX, TXT, ODT, and CSV with well-defined target formats.
- Clients should implement the standard job lifecycle: enqueue, poll SSE, handle `done`/`error`, then download the result.

## Appendices

### Practical Client Examples

#### PDF Page Range Extraction
Use the splitter endpoint to extract pages 5 through 10:

1. Send `POST /api/pdf/split` with:
   - `file`: PDF file.
   - `start_page`: `5`.
   - `end_page`: `10`.
2. Receive `202 { "job_id": "..." }`.
3. Connect to `GET /api/progress/{job_id}`.
4. When `state == "done"`, download from `GET /api/download/{job_id}`.
5. Expected output filename: `split_5-10.pdf`.

#### Multi-File Batch Conversions
Convert several DOCX files to PDF:

1. For each DOCX file, send `POST /api/docx/pdf/convert` with `file`.
2. Collect all returned `job_id` values.
3. Poll each `/api/progress/{job_id}` independently.
4. Download completed results from `/api/download/{job_id}`.

#### Password-Protected Archive Handling
Merge multiple PDFs where some are protected:

1. Send `POST /api/pdf/merger/merge` with:
   - `files[]`: ordered PDF files.
   - `passwords[]`: JSON array of passwords, one per file; use empty string for unprotected files.
   - Optional `output_filename`.
2. The server validates file count (2–20).
3. Track progress via SSE and download the merged PDF.

#### Progress Tracking Workflow
A robust client workflow:

1. Call the tool endpoint and store `job_id`.
2. Open an SSE connection to `/api/progress/{job_id}`.
3. Update UI progress based on `progress`.
4. On `state == "done"`:
   - Read `filename` and `media_type`.
   - Call `/api/download/{job_id}`.
   - Handle `Content-Disposition` filename safely.
5. On `state == "error"`:
   - Display `error`.
   - Optionally retry or let the user cancel.

[No sources needed since this section provides practical usage examples]