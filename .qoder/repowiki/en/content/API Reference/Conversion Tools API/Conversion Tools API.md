# Conversion Tools API

<cite>
**Referenced Files in This Document**
- [backend/main.py](file://backend/main.py)
- [backend/routers/pdf_tools.py](file://backend/routers/pdf_tools.py)
- [backend/routers/pdf_conversions.py](file://backend/routers/pdf_conversions.py)
- [backend/tools/documents/pdf_tools/splitter/router.py](file://backend/tools/documents/pdf_tools/splitter/router.py)
- [backend/tools/documents/pdf_tools/merger/router.py](file://backend/tools/documents/pdf_tools/merger/router.py)
- [backend/tools/documents/pdf_tools/compressor/router.py](file://backend/tools/documents/pdf_tools/compressor/router.py)
- [backend/tools/documents/pdf_tools/encrypt/router.py](file://backend/tools/documents/pdf_tools/encrypt/router.py)
- [backend/tools/documents/pdf_tools/rotate/router.py](file://backend/tools/documents/pdf_tools/rotate/router.py)
- [backend/tools/documents/pdf_tools/editor/router.py](file://backend/tools/documents/pdf_tools/editor/router.py)
- [backend/tools/documents/pdf_tools/water_mark/router.py](file://backend/tools/documents/pdf_tools/water_mark/router.py)
- [backend/tools/documents/pdf_tools/extractor/router.py](file://backend/tools/documents/pdf_tools/extractor/router.py)
- [backend/tools/documents/docx_convertor/router.py](file://backend/tools/documents/docx_convertor/router.py)
- [backend/tools/documents/xlsx_convertor/router.py](file://backend/tools/documents/xlsx_convertor/router.py)
- [backend/tools/documents/pptx_convertor/router.py](file://backend/tools/documents/pptx_convertor/router.py)
- [backend/tools/documents/txt_convertor/router.py](file://backend/tools/documents/txt_convertor/router.py)
- [backend/tools/documents/odt_convertor/router.py](file://backend/tools/documents/odt_convertor/router.py)
- [backend/tools/documents/csv_convertor/router.py](file://backend/tools/documents/csv_convertor/router.py)
- [backend/tools/images/image_compressor/router.py](file://backend/tools/images/image_compressor/router.py)
- [backend/tools/images/jpg_convertor/router.py](file://backend/tools/images/jpg_convertor/router.py)
- [backend/tools/images/png_convertor/router.py](file://backend/tools/images/png_convertor/router.py)
- [backend/tools/images/webp_convertor/router.py](file://backend/tools/images/webp_convertor/router.py)
- [backend/tools/images/svg_convertor/router.py](file://backend/tools/images/svg_convertor/router.py)
- [backend/tools/ebooks/router.py](file://backend/tools/ebooks/router.py)
- [backend/tools/archives/router.py](file://backend/tools/archives/router.py)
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
ToolCEO’s backend is a FastAPI application that exposes conversion and manipulation endpoints under `/api`. Endpoints are organized by family: PDF tools, document format converters, image converters, archive operations, and eBook conversions. Most transformation endpoints follow an asynchronous job pattern: the client uploads files, receives a `job_id`, polls progress through Server-Sent Events, and downloads the result when the job completes. Some inspection or small-file endpoints return results synchronously.

This document describes HTTP methods, URL patterns, request schemas, response formats, supported input/output formats, validation rules, error handling, and client workflows for each tool family.

## Project Structure
The backend mounts routers from several modules. The root FastAPI application registers all tool routers under the `/api` prefix, except the mobile transfer router, which is mounted at the root path. Each tool family has its own router module defining routes, request validation, job submission, and responses.

```mermaid
graph TB
  App["FastAPI app<br/>backend/main.py"] --> PdfTools["PDF tools<br/>routers/pdf_tools.py"]
  App --> PdfConversions["PDF conversions<br/>routers/pdf_conversions.py"]
  App --> Splitter["Splitter<br/>tools/documents/pdf_tools/splitter/router.py"]
  App --> Merger["Merger<br/>tools/documents/pdf_tools/merger/router.py"]
  App --> Compressor["Compressor<br/>tools/documents/pdf_tools/compressor/router.py"]
  App --> Encrypt["Encrypt / Vault<br/>tools/documents/pdf_tools/encrypt/router.py"]
  App --> Rotate["Rotate<br/>tools/documents/pdf_tools/rotate/router.py"]
  App --> Editor["Editor<br/>tools/documents/pdf_tools/editor/router.py"]
  App --> Watermark["Watermark<br/>tools/documents/pdf_tools/water_mark/router.py"]
  App --> Extractor["Extractor<br/>tools/documents/pdf_tools/extractor/router.py"]
  App --> Docx["DOCX converter<br/>tools/documents/docx_convertor/router.py"]
  App --> Xlsx["XLSX converter<br/>tools/documents/xlsx_convertor/router.py"]
  App --> Pptx["PPTX converter<br/>tools/documents/pptx_convertor/router.py"]
  App --> Txt["TXT converter<br/>tools/documents/txt_convertor/router.py"]
  App --> Odt["ODT converter<br/>tools/documents/odt_convertor/router.py"]
  App --> Csv["CSV converter<br/>tools/documents/csv_convertor/router.py"]
  App --> ImageCompress["Image compressor<br/>tools/images/image_compressor/router.py"]
  App --> Jpg["JPG converter<br/>tools/images/jpg_convertor/router.py"]
  App --> Png["PNG converter<br/>tools/images/png_convertor/router.py"]
  App --> Webp["WEBP converter<br/>tools/images/webp_convertor/router.py"]
  App --> Svg["SVG converter<br/>tools/images/svg_convertor/router.py"]
  App --> Ebooks["eBook converter<br/>tools/ebooks/router.py"]
  App --> Archives["Archives<br/>tools/archives/router.py"]
```

**Diagram sources**
- [backend/main.py:10-199](file://backend/main.py#L10-L199)

**Section sources**
- [backend/main.py:10-199](file://backend/main.py#L10-L199)

## Core Components
- **Job lifecycle**: Many endpoints create a job, submit work to a thread pool, update progress, mark the job done or errored, and return `{"job_id": "<uuid>"}` with status `202 Accepted`.
- **Synchronous helpers**: Some endpoints return immediate JSON, such as page counts, thumbnails, encryption checks, or base64-encoded PDF payloads.
- **File upload contract**: Most endpoints accept multipart form data with one or more `files` fields. Optional parameters such as `password`, `output_filename`, `compression_level`, `dpi`, `pdf_mode`, and target-specific options are sent as additional form fields.
- **Response contract**:
  - Asynchronous jobs: `{"job_id": "..."}` at `202 Accepted`.
  - Synchronous results: JSON or binary file download with appropriate `Content-Type`.
  - Errors: JSON errors with `4xx` or `5xx` status codes; some endpoints wrap errors in `{error, message}` or `{detail, ...}` structures.

Common patterns across families:
- Upload via `multipart/form-data`.
- Optional `output_filename` controls output naming.
- Optional `password` unlocks encrypted inputs.
- Job-based flows use progress polling and result download.
- Validation errors typically return `422 Unprocessable Entity`.

**Section sources**
- [backend/routers/pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [backend/routers/pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [backend/tools/documents/pdf_tools/merger/router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [backend/tools/documents/pdf_tools/compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)

## Architecture Overview
The conversion architecture separates route handlers from engine implementations. Routers parse requests, validate parameters, read uploaded files, create jobs, and delegate heavy work to engines. Engines perform format-specific transformations and report progress through a shared job store.

```mermaid
sequenceDiagram
  participant Client as "Client"
  participant Router as "FastAPI Router"
  participant JobStore as "Job Store"
  participant Executor as "Thread Pool Executor"
  participant Engine as "Conversion Engine"

  Client->>Router: POST multipart/form-data
  Router->>JobStore: create_job()
  Router->>Executor: submit(run_job(job_id, engine))
  Router-->>Client: 202 {job_id}
  Executor->>Engine: execute conversion
  Engine->>JobStore: set_progress(pct)
  Engine-->>Executor: result bytes
  Executor->>JobStore: set_done(result, filename, media_type)
  Client->>Router: GET /api/progress/{job_id} (SSE)
  Client->>Router: GET /api/download/{job_id}
  Router-->>Client: Downloaded output file
```

**Diagram sources**
- [backend/routers/pdf_tools.py:1-120](file://backend/routers/pdf_tools.py#L1-L120)
- [backend/routers/pdf_conversions.py:1-80](file://backend/routers/pdf_conversions.py#L1-L80)
- [backend/tools/documents/pdf_tools/merger/router.py:120-188](file://backend/tools/documents/pdf_tools/merger/router.py#L120-L188)

## Detailed Component Analysis

### PDF Tools Family
The PDF family includes manipulation, conversion, editing, and inspection endpoints. Several legacy and modular routers coexist; clients should prefer the explicitly documented routes below.

#### PDF Manipulation Endpoints
| Tool | Method | URL | Request Schema | Response | Notes |
|---|---|---|---|---|---|
| Page count | `POST` | `/api/pdf/page-count` | Form: `file` (PDF) | JSON: `{"page_count": N}` | Synchronous; no job. |
| Thumbnail | `POST` | `/api/pdf/thumbnail` | Form: `file` (PDF) | JSON: `{"thumbnail": "data:image/jpeg;base64,..."}` | Synchronous; first-page JPEG. |
| Split | `POST` | `/api/pdf/split` | Form: `file`, optional `start_page`, `end_page`, `chunk_size` | `202` JSON: `{"job_id": "..."}` | No range returns auto-chunked ZIP; range returns single PDF. |
| Merge | `POST` | `/api/pdf/merge` | Form: multiple `files` (PDFs) | `202` JSON: `{"job_id": "..."}` | Requires at least two PDFs. |
| Compress | `POST` | `/api/pdf/compress` | Form: `file` | `202` JSON: `{"job_id": "..."}` | Structural compression. |
| Rotate | `POST` | `/api/pdf/rotate` | Form: `file`, required `degrees`, optional `pages` | `202` JSON: `{"job_id": "..."}` | `degrees` must be a multiple of 90; `pages` is comma-separated integers. |

Additional PDF manipulation endpoints live under sub-routers:

| Tool | Method | URL | Request Schema | Response | Notes |
|---|---|---|---|---|---|
| Merger info | `POST` | `/api/pdf/merger/info` | Form: `file`, optional `password` | JSON: `{"page_count", "thumbnail"}` | Preview helper for merge queue. |
| Merger merge | `POST` | `/api/pdf/merger/merge` | Form: `files[]` (2–20 PDFs), optional `passwords[]` JSON string, optional `output_filename` | `202` JSON: `{"job_id": "..."}` | Ordered merge with per-file passwords. |
| Compressor info | `POST` | `/api/pdf/compressor/info` | Form: `file`, optional `password` | JSON: `{"page_count", "file_size", "thumbnail"}` | Preview helper. |
| Compressor compress | `POST` | `/api/pdf/compressor/compress` | Form: `file`, optional `password`, optional `max_file_size`, optional `output_filename` | `202` JSON: `{"job_id": "..."}` | Adaptive structural compression. |
| Rotate info | `POST` | `/api/pdf/rotate/info` | Form: `file`, optional `password` | JSON preview | Rotates pages after loading. |
| Rotate base64 | `POST` | `/api/rotate-pdf` | JSON body: `{"file": "base64...", "rotations": [int], "deleted_pages": [int], "password": "..."}` | JSON: `{"file": "base64...", "filename": "rotated.pdf", "media_type": "application/pdf"}` | Base64 payload endpoint. |
| Editor info | `GET` | `/api/pdf/editor/info` | None | JSON tool metadata | Placeholder readiness check. |
| Editor load pages | `POST` | `/api/pdf/editor/load-pages` | Form: `file` (PDF) | JSON page thumbnails | Validates PDF extension/type. |
| Editor save | `POST` | `/api/pdf/editor/save` | JSON body: `{"file": "base64...", "edits": [{"page_number", "image"}], "filename": "..."}` | JSON: `{"file": "base64...", "filename", "media_type"}` | Saves edited PDF. |
| Watermark info | `POST` | `/api/pdf/watermark/info` | Form: `file`, optional `password` | JSON preview | HD thumbnail. |
| Watermark process | `POST` | `/api/pdf/watermark/process` | Form: `file`, `mode`, `text`, `font_family`, `font_size`, `color`, `opacity`, `angle`, `spacing`, `x_pct`, `y_pct`, `signature_data_url`, `sign_width_pct`, optional `password`, optional `output_filename` | `202` JSON: `{"job_id": "..."}` | Text or signature watermark. |
| Extractor info | `POST` | `/api/pdf/extractor/info` | Form: `file`, optional `password` | JSON preview | Returns page count and thumbnail. |
| Extractor extract | `POST` | `/api/pdf/extractor/extract` | Form: `file`, optional `selected_pages` JSON array, optional `password`, optional `output_filename` | `202` JSON: `{"job_id": "..."}` | Returns ZIP of embedded images. |

Validation and behavior highlights:
- Split requires valid page ranges when provided; otherwise it auto-chunks into a ZIP.
- Merge accepts 2–20 PDFs and supports per-file passwords as a JSON list.
- Rotate rejects angles not divisible by 90 and expects comma-separated page numbers.
- Editor and rotate base64 endpoints decode base64 payloads and reject invalid data.
- Watermark and extractor enforce PDF content type or `.pdf` extension before processing.
- Extractor marks “no embedded images” outcomes specially so clients can show informational feedback instead of hard errors.

Supported input and output:
- Input: PDF files.
- Output: PDF, ZIP archives, base64-encoded PDFs, or JSON metadata.

Error handling:
- Invalid files, wrong passwords, malformed page lists, and unsupported configurations return `422` or structured error JSON.
- Job failures are recorded in the job store and surfaced through progress/status queries.

**Section sources**
- [backend/routers/pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [backend/tools/documents/pdf_tools/splitter/router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [backend/tools/documents/pdf_tools/merger/router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [backend/tools/documents/pdf_tools/compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [backend/tools/documents/pdf_tools/rotate/router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [backend/tools/documents/pdf_tools/editor/router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [backend/tools/documents/pdf_tools/water_mark/router.py:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)
- [backend/tools/documents/pdf_tools/extractor/router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)

#### PDF Encryption and Vault Endpoints
| Method | URL | Request Schema | Response | Notes |
|---|---|---|---|---|
| `POST` | `/api/pdf/encrypt` | Form: `file`, `user_password`, optional `owner_password`, `encryption_level`, permission flags | Binary PDF attachment | Immediate synchronous encryption. |
| `POST` | `/api/pdf/decrypt` | Form: `file`, `password` | Binary PDF attachment | Immediate decryption. |
| `POST` | `/api/pdf/check-encryption` | Form: `file` | JSON encryption info | Reads metadata without modification. |
| `POST` | `/api/pdf/vault-lock` | Form: `file`, `password`, optional `hint` | Binary `.tceo` attachment | Locks PDF into ToolCEO Vault. |
| `POST` | `/api/pdf/vault-unlock` | Form: `file`, `password` | Binary PDF attachment | Unlocks Vault container. |
| `POST` | `/api/pdf/vault-check` | Form: `file` | JSON vault status | Detects `.tceo` containers. |

Errors:
- Wrong password returns structured error code `incorrect_password`.
- Invalid PDF returns `invalid_file`.
- Other engine exceptions return either known error codes or generic server errors.

**Section sources**
- [backend/tools/documents/pdf_tools/encrypt/router.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L200)

#### PDF Conversion Endpoints
| Source | Target | Method | URL | Request Schema | Response | Notes |
|---|---|---|---|---|---|---|
| PDF | DOCX | `POST` | `/api/convert/pdf-to-docx` | Form: `file` | `202` JSON: `{"job_id": "..."}` | Pandoc-based conversion. |
| PDF | HTML | `POST` | `/api/convert/pdf-to-html` | Form: `file` | `202` JSON: `{"job_id": "..."}` | Standalone HTML. |
| PDF | TXT | `POST` | `/api/convert/pdf-to-txt` | Form: `file` | `202` JSON: `{"job_id": "..."}` | Plain text extraction. |
| PDF | Images | `POST` | `/api/convert/pdf-to-images` | Form: `file`, optional `dpi` (72–600) | `202` JSON: `{"job_id": "..."}` | ZIP of JPEG pages. |
| DOCX | PDF | `POST` | `/api/convert/docx-to-pdf` | Form: `file` | `202` JSON: `{"job_id": "..."}` | LibreOffice conversion. |
| HTML | PDF | `POST` | `/api/convert/html-to-pdf` | Form: `file` | `202` JSON: `{"job_id": "..."}` | LibreOffice conversion. |
| Markdown | PDF | `POST` | `/api/convert/md-to-pdf` | Form: `file` | `202` JSON: `{"job_id": "..."}` | Pandoc conversion. |
| Images | PDF | `POST` | `/api/convert/images-to-pdf` | Form: multiple `files` | `202` JSON: `{"job_id": "..."}` | Combines images into one PDF. |

Supported input/output:
- Inputs: PDF, DOCX, HTML, Markdown, images.
- Outputs: DOCX, HTML, TXT, ZIP of images, PDF.

**Section sources**
- [backend/routers/pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)

### Document Format Converters
Document converters share a consistent pattern: POST a single source file, optionally specify `output_filename`, receive a job ID, then poll progress and download.

| Family | Supported Targets | Common URL Pattern | Example URLs | Notes |
|---|---|---|---|---|
| DOCX | PDF, HTML, ODT, TXT, EPUB, MD | `/api/docx/{target}/convert` | `/api/docx/pdf/convert`, `/api/docx/html/convert`, `/api/docx/odt/convert`, `/api/docx/txt/convert`, `/api/docx/epub/convert`, `/api/docx/md/convert` | Single-file async job. |
| XLSX | PDF, CSV, HTML, ODS, TXT, JSON | `/api/xlsx/{target}/convert` | `/api/xlsx/pdf/convert`, `/api/xlsx/csv/convert`, `/api/xlsx/html/convert`, `/api/xlsx/ods/convert`, `/api/xlsx/json/convert`, `/api/xlsx/txt/convert` | CSV target may return ZIP for multi-sheet spreadsheets. |
| PPTX | PDF, HTML, IMAGES, ODP, TXT, PPTX repair | `/api/pptx/{target}/convert` | `/api/pptx/pdf/convert`, `/api/pptx/html/convert`, `/api/pptx/images/convert`, `/api/pptx/odp/convert`, `/api/pptx/txt/convert`, `/api/pptx/repair/convert` | Images target produces ZIP of PNG slides; repair resaves via LibreOffice. |
| TXT | PDF, DOCX, HTML, MD, EPUB, ODT, RTF | `/api/txt/{target}/convert` | `/api/txt/pdf/convert`, `/api/txt/docx/convert`, `/api/txt/html/convert`, `/api/txt/md/convert`, `/api/txt/epub/convert`, `/api/txt/odt/convert`, `/api/txt/rtf/convert` | Plain text conversion to rich formats. |
| ODT | PDF, DOCX, HTML, RTF, TXT, EPUB, MD | `/api/odt/{target}/convert` | `/api/odt/pdf/convert`, `/api/odt/docx/convert`, `/api/odt/html/convert`, `/api/odt/rtf/convert`, `/api/odt/txt/convert`, `/api/odt/epub/convert`, `/api/odt/md/convert` | OpenDocument text conversion. |
| CSV | JSON, XLSX, HTML, MD, PDF, TXT, XML, SQL | `/api/csv/{target}/convert` | `/api/csv/json/convert`, `/api/csv/xlsx/convert`, `/api/csv/html/convert`, `/api/csv/md/convert`, `/api/csv/pdf/convert`, `/api/csv/txt/convert`, `/api/csv/xml/convert`, `/api/csv/sql/convert` | Data export targets. |

Request schema common to all document converters:
- Method: `POST`
- Content type: `multipart/form-data`
- Required field: `file` (source document)
- Optional field: `output_filename` (desired output name; extension is enforced)
- Response: `202 Accepted` with `{"job_id": "..."}`

Output formats and MIME types are determined by the target and engine. For example:
- DOCX → PDF uses PDF MIME type.
- XLSX → CSV may produce plain CSV or ZIP when multiple sheets exist.
- PPTX → images returns a ZIP containing slide images.

Validation rules:
- Missing file raises validation error.
- Unsupported target values are rejected by FastAPI routing because only declared routes exist.
- Output filenames without the correct extension are automatically appended.

**Section sources**
- [backend/tools/documents/docx_convertor/router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [backend/tools/documents/xlsx_convertor/router.py:1-200](file://backend/tools/documents/xlsx_convertor/router.py#L1-L200)
- [backend/tools/documents/pptx_convertor/router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [backend/tools/documents/txt_convertor/router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [backend/tools/documents/odt_convertor/router.py:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)
- [backend/tools/documents/csv_convertor/router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)

### Image Converters
Image endpoints support batch processing. A single file returns the converted file directly; two or more files return a ZIP archive unless a special merging mode is used.

| Converter | Methods | URL Pattern | Request Schema | Responses | Special Parameters |
|---|---|---|---|---|---|
| JPG | `POST` | `/api/jpg/to-{target}/convert` | Form: `files`, optional `output_filename` | `202` JSON: `{"job_id": "..."}` | PDF target supports `pdf_mode` (`single` merges multiple JPGs into one PDF). |
| PNG | `POST` | `/api/png/to-{target}/convert` | Form: `files`, optional `output_filename` | `202` JSON: `{"job_id": "..."}` | PDF target supports `pdf_mode` (`single`). |
| WEBP | `POST` | `/api/webp/to-{target}/convert` | Form: `files`, optional `output_filename` | `202` JSON: `{"job_id": "..."}` | PDF target supports `pdf_mode` (`single`). |
| SVG | `POST` | `/api/svg/to-{target}/convert` | Form: `files`, optional `output_filename` | `202` JSON: `{"job_id": "..."}` | PDF target supports `pdf_mode` (`single`). |
| Image Compressor | `POST` | `/api/images/compress/convert` | Form: `files`, `compression_level`, optional `max_dimension` | `202` JSON: `{"job_id": "..."}` | Compression level presets control quality. |

Supported targets:
- JPG: PNG, WEBP, PDF, BMP, TIFF, ICO, GIF, TXT.
- PNG: JPG, WEBP, PDF, BMP, TIFF, ICO, TXT.
- WEBP: JPG, PNG, PDF, BMP, TIFF, ICO, TXT.
- SVG: PNG, JPG, WEBP, PDF.
- Image Compressor: Accepts Pillow-supported raster formats and outputs optimized versions.

Compression options:
- `compression_level`: Preset controlling compression strength.
- `max_dimension`: Optional maximum dimension for resizing during compression.
- Single image output keeps useful extensions; multiple images are packed into `compressed_images.zip`.

Batch behavior:
- One file: direct converted file.
- Multiple files: ZIP archive containing converted files.
- PDF merging: When `pdf_mode=single`, multiple images are merged into one PDF rather than zipped.

**Section sources**
- [backend/tools/images/jpg_convertor/router.py:1-196](file://backend/tools/images/jpg_convertor/router.py#L1-L196)
- [backend/tools/images/png_convertor/router.py:1-185](file://backend/tools/images/png_convertor/router.py#L1-L185)
- [backend/tools/images/webp_convertor/router.py:1-185](file://backend/tools/images/webp_convertor/router.py#L1-L185)
- [backend/tools/images/svg_convertor/router.py:1-157](file://backend/tools/images/svg_convertor/router.py#L1-L157)
- [backend/tools/images/image_compressor/router.py:1-143](file://backend/tools/images/image_compressor/router.py#L1-L143)

### Archive Operations
Archive endpoints operate on local archive formats using a 7-Zip-backed engine. Operations include creation, inspection, extraction, conversion, splitting, merging, protection, unlocking, duplicate scanning, and deduplication rebinding.

| Operation | Method | URL | Request Schema | Response | Notes |
|---|---|---|---|---|---|
| Create archive | `POST` | `/api/archives/create` | Form: `files`, `archive_format`, optional `output_filename`, optional `relative_paths` JSON list | `202` JSON: `{"job_id": "..."}` | Creates local archive from uploaded items. |
| Inspect contents | `POST` | `/api/archives/inspect` | Form: `file`, optional `password` | JSON tree with sizes, methods, totals | Deep read-only inspection. |
| Basic info | `POST` | `/api/archives/extract/info` | Form: `file`, optional `password` | JSON metadata | Lightweight inspection. |
| Extract archive | `POST` | `/api/archives/extract` | Form: `file`, optional `output_filename`, optional `password`, optional `destination_dir` | `202` JSON: `{"job_id": "..."}` | Extraction job; destination metadata stored. |
| Cancel archive job | `POST` | `/api/archives/cancel/{job_id}` | None | JSON success or conflict | Returns `409` if job is not running. |
| Archive conversion | Generated routes | `/api/archives/{source_ext}/{target_fmt}/convert` | Form: `file`, optional `output_filename` | `202` JSON: `{"job_id": "..."}` | Factory-generated routes for supported format pairs. |

Supported formats and conversion pairs are defined by the archive engine constants. Clients should treat the available source/target combinations as engine-driven.

Error handling:
- Inspection endpoints return structured `{error: "..."}` responses for invalid archives or bad passwords.
- Creation and extraction jobs record `ValueError` and general exceptions in the job store.
- Cancellation returns `409 Conflict` when no running job exists.

**Section sources**
- [backend/tools/archives/router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

### eBook Conversions
eBook conversion is centralized under a single endpoint backed by Calibre.

| Method | URL | Request Schema | Response | Notes |
|---|---|---|---|---|
| `POST` | `/api/ebooks/convert` | Form: `file`, `target_format`, optional `output_filename` | `202` JSON: `{"job_id": "..."}` | Supports eBook formats including EPUB, MOBI, AZW3, FB2, TXT, RTF, PDF. |

Supported output formats:
- EPUB, MOBI, AZW3, FB2, TXT, RTF, PDF.

Behavior:
- Converts uploaded eBook to the requested target.
- Streams progress updates from the external conversion process.
- Cleans up temporary files after completion.
- Error messages are wrapped in job-store errors for client consumption.

**Section sources**
- [backend/tools/ebooks/router.py:1-200](file://backend/tools/ebooks/router.py#L1-L200)

## Dependency Analysis
At the application level, `backend/main.py` imports and mounts routers for every tool family. Each router depends on:
- FastAPI utilities for routing, file uploads, form parsing, and responses.
- A shared job store for creating jobs, updating progress, marking completion, and recording errors.
- A thread-pool executor for background conversion tasks.
- Tool-specific engines for actual format conversion or manipulation.

```mermaid
graph LR
  Main["backend/main.py"] --> Mounting["Router mounting"]
  Mounting --> PdfRoutes["PDF routers"]
  Mounting --> DocRoutes["Document convertors"]
  Mounting --> ImageRoutes["Image convertors"]
  Mounting --> ArchiveRoutes["Archive router"]
  Mounting --> EbookRoutes["eBook router"]
  PdfRoutes --> Jobs["jobs.py"]
  DocRoutes --> Jobs
  ImageRoutes --> Jobs
  ArchiveRoutes --> Jobs
  EbookRoutes --> Jobs
  Jobs --> Executor["job_executor.py"]
  Executor --> Engines["Tool engines"]
```

**Diagram sources**
- [backend/main.py:10-199](file://backend/main.py#L10-L199)

**Section sources**
- [backend/main.py:10-199](file://backend/main.py#L10-L199)

## Performance Considerations
- Heavy conversions run in a thread pool, allowing the main event loop to remain responsive.
- Large PDFs and eBooks may take noticeable time; clients should implement progressive UI updates based on SSE progress events.
- Batch image operations pack multiple outputs into ZIP archives to reduce network overhead.
- Some inspection endpoints compute thumbnails or page counts synchronously; avoid calling them repeatedly in tight loops.
- Archive conversion and extraction can involve external processes; allow reasonable timeouts and retry logic.
- Image compression and PDF structural compression trade off quality for size; choose settings appropriate to bandwidth constraints.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common error scenarios and how to handle them:

| Symptom | Likely Cause | Handling Strategy |
|---|---|---|
| `422 Unprocessable Entity` | Missing required file, invalid page range, unsupported angle, malformed JSON parameter | Validate client-side inputs before upload; display user-friendly messages. |
| `400 Bad Request` with error codes like `incorrect_password`, `invalid_file` | Wrong password, invalid PDF/Vault file, unsupported operation | Show targeted error; prompt for correct password or different file. |
| `409 Conflict` on archive cancel | Job is not running | Inform the user that the operation already completed or failed. |
| Job never finishes | Engine failure, missing dependencies, large file timeout | Poll job status; fall back to error state after timeout; log job details. |
| ZIP returned unexpectedly | Multi-file image conversion or PDF page extraction | Check target behavior; unwrap ZIP on client side. |
| Empty image extraction result | PDF contains no embedded images | Treat as informational outcome rather than hard failure. |

Recommended client workflow:
1. Validate file type and size before upload.
2. Submit multipart form with required fields.
3. If response is `202`, start polling progress via SSE.
4. On job completion, download the file using the job ID.
5. Handle structured error objects and map them to user-facing messages.
6. Retry failed jobs only when the operation is idempotent or safe.

**Section sources**
- [backend/tools/documents/pdf_tools/encrypt/router.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L200)
- [backend/tools/documents/pdf_tools/extractor/router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [backend/tools/archives/router.py:1-200](file://backend/tools/archives/router.py#L1-L200)

## Conclusion
ToolCEO’s conversion API provides a consistent, job-oriented interface for PDF manipulation, document format conversion, image transformation, archive operations, and eBook conversion. Clients should:
- Use multipart uploads for file-based endpoints.
- Expect asynchronous job IDs for most transformations.
- Poll progress via SSE and download results by job ID.
- Respect validation rules for pages, angles, compression levels, DPI, and target formats.
- Handle structured error responses and distinguish between user errors and server failures.

This design balances flexibility and reliability while keeping heavy work off the main request thread.

[No sources needed since this section summarizes without analyzing specific files]