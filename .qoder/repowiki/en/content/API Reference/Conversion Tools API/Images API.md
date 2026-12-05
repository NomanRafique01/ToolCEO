# Images API

<cite>
**Referenced Files in This Document**   
- [main.py](file://backend/main.py)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
- [sse_progress.py](file://backend/routers/sse_progress.py)
- [jpg router.py](file://backend/tools/images/jpg_convertor/router.py)
- [jpg engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [png router.py](file://backend/tools/images/png_convertor/router.py)
- [png engine.py](file://backend/tools/images/png_convertor/engine.py)
- [webp router.py](file://backend/tools/images/webp_convertor/router.py)
- [webp engine.py](file://backend/tools/images/webp_convertor/engine.py)
- [svg router.py](file://backend/tools/images/svg_convertor/router.py)
- [svg engine.py](file://backend/tools/images/svg_convertor/engine.py)
- [image compressor router.py](file://backend/tools/images/image_compressor/router.py)
- [image compressor engine.py](file://backend/tools/images/image_compressor/engine.py)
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
This document describes ToolCEO’s image conversion and compression APIs. It covers:
- JPG, PNG, WebP, and SVG converters.
- The shared batch-processing pattern for converting one or many images.
- ZIP packaging behavior for multi-file operations.
- Optional `output_filename` naming control.
- Special `pdf_mode` support for JPG-to-PDF conversion.
- OCR text extraction through the TXT targets.
- The image compressor with its presets and output-format selection.
- Progress tracking through the standard job system.

The backend is a FastAPI application that mounts image routers under `/api`. All converters follow the same contract: accept multipart form uploads, return a single file for one input, and return a ZIP archive when multiple inputs are provided.

## Project Structure
The image-related code lives under `backend/tools/images/`. Each converter has a small router and an engine:
- Routers define HTTP endpoints and batch logic.
- Engines implement format-specific conversion, merging, and media types.
- The application root registers all routers under `/api`.

```mermaid
graph TB
  App["FastAPI app<br/>backend/main.py"]
  JpgRouter["JPG router<br/>tools/images/jpg_convertor/router.py"]
  PngRouter["PNG router<br/>tools/images/png_convertor/router.py"]
  WebpRouter["WebP router<br/>tools/images/webp_convertor/router.py"]
  SvgRouter["SVG router<br/>tools/images/svg_convertor/router.py"]
  CompressRouter["Image compressor router<br/>tools/images/image_compressor/router.py"]
  Jobs["Job store<br/>backend/jobs.py"]
  Executor["Thread pool executor<br/>backend/job_executor.py"]
  SSE["Progress & download router<br/>backend/routers/sse_progress.py"]

  App --> JpgRouter
  App --> PngRouter
  App --> WebpRouter
  App --> SvgRouter
  App --> CompressRouter
  JpgRouter --> Jobs
  PngRouter --> Jobs
  WebpRouter --> Jobs
  SvgRouter --> Jobs
  CompressRouter --> Jobs
  JpgRouter --> Executor
  PngRouter --> Executor
  WebpRouter --> Executor
  SvgRouter --> Executor
  CompressRouter --> Executor
  SSE --> Jobs
```

**Diagram sources**
- [main.py:107-199](file://backend/main.py#L107-L199)
- [jobs.py:1-120](file://backend/jobs.py#L1-L120)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

**Section sources**
- [main.py:107-199](file://backend/main.py#L107-L199)

## Core Components
| Component | Responsibility | Key files |
|---|---|---|
| Application router | Mounts tool routers under `/api` | [main.py](file://backend/main.py) |
| JPG converter | Converts JPG/JPEG to PNG, WEBP, PDF, BMP, TIFF, ICO, GIF, TXT | [jpg router.py](file://backend/tools/images/jpg_convertor/router.py), [jpg engine.py](file://backend/tools/images/jpg_convertor/engine.py) |
| PNG converter | Converts PNG to JPG, WEBP, PDF, BMP, TIFF, ICO, TXT | [png router.py](file://backend/tools/images/png_convertor/router.py), [png engine.py](file://backend/tools/images/png_convertor/engine.py) |
| WebP converter | Converts WebP to JPG, PNG, PDF, BMP, TIFF, ICO, TXT | [webp router.py](file://backend/tools/images/webp_convertor/router.py), [webp engine.py](file://backend/tools/images/webp_convertor/engine.py) |
| SVG converter | Converts SVG to PNG, JPG, WEBP, PDF | [svg router.py](file://backend/tools/images/svg_convertor/router.py), [svg engine.py](file://backend/tools/images/svg_convertor/engine.py) |
| Image compressor | Compresses raster and vector images with presets | [image compressor router.py](file://backend/tools/images/image_compressor/router.py), [image compressor engine.py](file://backend/tools/images/image_compressor/engine.py) |
| Job system | In-memory job state, progress updates, cancellation, completion | [jobs.py](file://backend/jobs.py) |
| Background executor | Thread pool running long conversions | [job_executor.py](file://backend/job_executor.py) |
| Progress & download | SSE progress stream, cancel endpoint, final download | [sse_progress.py](file://backend/routers/sse_progress.py) |

**Section sources**
- [main.py:107-199](file://backend/main.py#L107-L199)
- [jobs.py:1-120](file://backend/jobs.py#L1-L120)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Architecture Overview
Every image converter endpoint follows the same flow:

1. Client uploads one or more images as multipart form data.
2. Router reads all files into memory and prepares items.
3. Router creates a background job and returns `job_id` immediately with status `202 Accepted`.
4. A worker thread converts files:
   - Single file → direct result bytes.
   - Multiple files → ZIP archive containing converted files.
   - For PDF target with `pdf_mode=single`, multiple images are merged into one PDF instead of a ZIP.
5. Client polls `/api/progress/{job_id}` via Server-Sent Events until state is `done` or `error`.
6. Client downloads the finished result from `/api/download/{job_id}`.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Router as "Converter router"
    participant Pool as "ThreadPoolExecutor"
    participant Worker as "Background worker"
    participant Store as "Job store"
    participant SSE as "Progress router"
    participant Download as "Download router"

    Client->>Router: POST /api/{format}/to-{target}/convert (multipart)
    Router->>Store: create_job()
    Router-->>Client: {"job_id": "..."} 202
    Router->>Pool: submit(_run_batch_job)
    Pool->>Worker: run _run_batch_job
    Worker->>Store: set_progress(...)
    Worker->>Worker: convert or compress files
    Worker->>Store: set_done(bytes, filename, media_type)

    Client->>SSE: GET /api/progress/{job_id}
    SSE-->>Client: SSE events {state, progress, filename, media_type}

    Client->>Download: GET /api/download/{job_id}
    Download-->>Client: File bytes with Content-Disposition
```

**Diagram sources**
- [jpg router.py:39-116](file://backend/tools/images/jpg_convertor/router.py#L39-L116)
- [png router.py:39-116](file://backend/tools/images/png_convertor/router.py#L39-L116)
- [webp router.py:39-116](file://backend/tools/images/webp_convertor/router.py#L39-L116)
- [svg router.py:39-116](file://backend/tools/images/svg_convertor/router.py#L39-L116)
- [image compressor router.py:64-143](file://backend/tools/images/image_compressor/router.py#L64-L143)
- [sse_progress.py:22-128](file://backend/routers/sse_progress.py#L22-L128)
- [jobs.py:68-120](file://backend/jobs.py#L68-L120)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Detailed Component Analysis

### Standardized Endpoint Pattern
All converter endpoints share this contract:
- Upload field: `files` — one or more image files.
- Optional field: `output_filename` — desired base name for the result.
- Single input: returns the converted file directly.
- Multiple inputs: returns a ZIP archive containing converted files.
- Exception: PDF target with `pdf_mode=single` merges multiple images into one PDF.
- Response on acceptance: `{"job_id": "<uuid>"}` with HTTP status `202`.

Supported routes:
- JPG: `/api/jpg/to-png/convert`, `/api/jpg/to-webp/convert`, `/api/jpg/to-pdf/convert`, `/api/jpg/to-bmp/convert`, `/api/jpg/to-tiff/convert`, `/api/jpg/to-ico/convert`, `/api/jpg/to-gif/convert`, `/api/jpg/to-txt/convert`
- PNG: `/api/png/to-jpg/convert`, `/api/png/to-webp/convert`, `/api/png/to-pdf/convert`, `/api/png/to-bmp/convert`, `/api/png/to-tiff/convert`, `/api/png/to-ico/convert`, `/api/png/to-txt/convert`
- WebP: `/api/webp/to-jpg/convert`, `/api/webp/to-png/convert`, `/api/webp/to-pdf/convert`, `/api/webp/to-bmp/convert`, `/api/webp/to-tiff/convert`, `/api/webp/to-ico/convert`, `/api/webp/to-txt/convert`
- SVG: `/api/svg/to-png/convert`, `/api/svg/to-jpg/convert`, `/api/svg/to-webp/convert`, `/api/svg/to-pdf/convert`

Batch workflow:
- The router reads all uploaded files, extracts stems from filenames, and submits a background job.
- For one file, the worker calls the engine’s convert function and marks the job done with the single output file.
- For multiple files, the worker either merges PDFs (when applicable) or packs converted files into a ZIP.

```mermaid
flowchart TD
  Start(["Multipart upload received"]) --> ReadFiles["Read all files into memory"]
  ReadFiles --> CreateJob["Create job and return job_id"]
  CreateJob --> SingleCheck{"Number of files == 1?"}
  SingleCheck -->|Yes| ConvertSingle["Convert single file"]
  SingleCheck -->|No| PdfModeCheck{"Target is PDF and pdf_mode == single?"}
  PdfModeCheck -->|Yes| MergePdf["Merge images into single PDF"]
  PdfModeCheck -->|No| ZipBatch["Convert each file and write to ZIP"]
  ConvertSingle --> Done(["Job marked done"])
  MergePdf --> Done
  ZipBatch --> Done
```

**Diagram sources**
- [jpg router.py:39-116](file://backend/tools/images/jpg_convertor/router.py#L39-L116)
- [png router.py:39-116](file://backend/tools/images/png_convertor/router.py#L39-L116)
- [webp router.py:39-116](file://backend/tools/images/webp_convertor/router.py#L39-L116)
- [svg router.py:39-116](file://backend/tools/images/svg_convertor/router.py#L39-L116)

**Section sources**
- [jpg router.py:1-196](file://backend/tools/images/jpg_convertor/router.py#L1-L196)
- [png router.py:1-185](file://backend/tools/images/png_convertor/router.py#L1-L185)
- [webp router.py:1-185](file://backend/tools/images/webp_convertor/router.py#L1-L185)
- [svg router.py:1-157](file://backend/tools/images/svg_convertor/router.py#L1-L157)

### JPG Converter
Targets:
- PNG
- WEBP
- PDF
- BMP
- TIFF
- ICO
- GIF
- TXT (OCR text extraction)

Key behaviors:
- PNG and WEBP outputs use quality estimation based on the source JPEG quantization tables.
- PDF output embeds the original JPEG where possible to preserve quality and avoid decode/re-encode bloat.
- TIFF uses JPEG compression inside TIFF at matched quality.
- ICO generation prefers ImageMagick and falls back to Pillow.
- GIF uses adaptive palette quantization.
- TXT uses Tesseract OCR; missing engines raise runtime errors.
- PDF merge supports `pdf_mode=single` to produce one multi-page PDF.

Relevant implementation paths:
- Batch routing and extension mapping: [jpg router.py:39-116](file://backend/tools/images/jpg_convertor/router.py#L39-L116)
- Media types and dispatch table: [jpg engine.py:30-60](file://backend/tools/images/jpg_convertor/engine.py#L30-L60), [jpg engine.py:531-571](file://backend/tools/images/jpg_convertor/engine.py#L531-L571)
- PDF merge: [jpg engine.py:470-529](file://backend/tools/images/jpg_convertor/engine.py#L470-L529)
- ICO generation: [jpg engine.py:201-358](file://backend/tools/images/jpg_convertor/engine.py#L201-L358)
- GIF quantization: [jpg engine.py:360-378](file://backend/tools/images/jpg_convertor/engine.py#L360-L378)
- OCR text extraction: [jpg engine.py:380-410](file://backend/tools/images/jpg_convertor/engine.py#L380-L410)

**Section sources**
- [jpg router.py:1-196](file://backend/tools/images/jpg_convertor/router.py#L1-L196)
- [jpg engine.py:1-571](file://backend/tools/images/jpg_convertor/engine.py#L1-L571)

### PNG Converter
Targets:
- JPG
- WEBP
- PDF
- BMP
- TIFF
- ICO
- TXT (OCR text extraction)

Key behaviors:
- JPG output flattens transparency onto a white background because JPEG does not support alpha.
- WEBP output uses fixed quality.
- PDF output converts non-RGB modes to RGB before saving.
- TIFF uses LZW compression with horizontal differencing predictor.
- ICO generation prefers ImageMagick with Pillow fallback.
- PDF merge supports `pdf_mode=single`.

Relevant implementation paths:
- Batch routing and extension mapping: [png router.py:39-116](file://backend/tools/images/png_convertor/router.py#L39-L116)
- Media types and core conversions: [png engine.py:30-120](file://backend/tools/images/png_convertor/engine.py#L30-L120)
- TIFF and ICO handling: [png engine.py:120-200](file://backend/tools/images/png_convertor/engine.py#L120-L200)

**Section sources**
- [png router.py:1-185](file://backend/tools/images/png_convertor/router.py#L1-L185)
- [png engine.py:1-431](file://backend/tools/images/png_convertor/engine.py#L1-L431)

### WebP Converter
Targets:
- JPG
- PNG
- PDF
- BMP
- TIFF
- ICO
- TXT (OCR text extraction)

Key behaviors:
- JPG output flattens transparency onto a white background.
- PNG output uses optimized encoding with maximum compression level.
- PDF output converts non-RGB modes to RGB.
- TIFF uses LZW compression with horizontal differencing predictor.
- ICO generation prefers ImageMagick with Pillow fallback.
- PDF merge supports `pdf_mode=single`.

Relevant implementation paths:
- Batch routing and extension mapping: [webp router.py:39-116](file://backend/tools/images/webp_convertor/router.py#L39-L116)
- Media types and core conversions: [webp engine.py:30-120](file://backend/tools/images/webp_convertor/engine.py#L30-L120)
- TIFF and ICO handling: [webp engine.py:120-200](file://backend/tools/images/webp_convertor/engine.py#L120-L200)

**Section sources**
- [webp router.py:1-185](file://backend/tools/images/webp_convertor/router.py#L1-L185)
- [webp engine.py:1-434](file://backend/tools/images/webp_convertor/engine.py#L1-L434)

### SVG Converter
Targets:
- PNG
- JPG
- WEBP
- PDF

Key behaviors:
- PNG conversion renders SVG at 96 DPI.
- JPG conversion first renders to PNG, then flattens transparency onto white and saves as JPEG.
- WEBP conversion renders to PNG, converts to RGBA, and encodes with quality and method settings.
- PDF conversion uses vector PDF output.
- Multi-file PDF merge produces a multi-page PDF using CairoSVG and PyMuPDF when available.

Relevant implementation paths:
- Batch routing and extension mapping: [svg router.py:39-116](file://backend/tools/images/svg_convertor/router.py#L39-L116)
- Media types and target conversions: [svg engine.py:30-120](file://backend/tools/images/svg_convertor/engine.py#L30-L120)
- PDF merge: [svg engine.py:200-270](file://backend/tools/images/svg_convertor/engine.py#L200-L270)

**Section sources**
- [svg router.py:1-157](file://backend/tools/images/svg_convertor/router.py#L1-L157)
- [svg engine.py:1-270](file://backend/tools/images/svg_convertor/engine.py#L1-L270)

### Image Compressor
Endpoint:
- `POST /api/images/compress/convert`

Inputs:
- `files`: one or more images in any supported raster or vector format.
- `compression_level`: preset controlling quality and dimensions. Valid values are `maximum`, `high`, `medium`, `low`. Default is `maximum`.
- `max_dimension`: optional override for maximum dimension scaling.

Outputs:
- One file: compressed image. Format may stay the same or change depending on alpha channel and encoder availability.
- Multiple files: ZIP archive named `compressed_images.zip`.

Supported formats:
- JPG, JPEG
- PNG
- WEBP
- AVIF
- HEIC, HEIF
- GIF
- BMP
- TIFF
- ICO
- SVG

Presets:
| Preset | Typical characteristics |
|---|---|
| `maximum` | Lowest quality numbers, aggressive color reduction, downsampling to a lower maximum dimension, strong optimization. |
| `high` | Moderate quality and dimension limits. |
| `medium` | Higher quality, smart PNG mode enabled, larger maximum dimension. |
| `low` | Highest quality; PNG can be lossless; no forced maximum dimension. |

Implementation highlights:
- SVG is minified by removing comments, metadata, editor tags, redundant attributes, extra whitespace, and unnecessary decimal precision.
- Raster compression uses Pillow, optional `pillow_heif` for HEIC/HEIF/AVIF, and optional `imagequant` for high-quality quantization.
- Output format selection preserves preferred formats while handling alpha and platform limitations.
- Invalid compression levels return a `422` response.

Relevant implementation paths:
- Route and batch logic: [image compressor router.py:1-143](file://backend/tools/images/image_compressor/router.py#L1-L143)
- Levels, mappings, and engine: [image compressor engine.py:1-200](file://backend/tools/images/image_compressor/engine.py#L1-L200), [image compressor engine.py:200-532](file://backend/tools/images/image_compressor/engine.py#L200-L532)

**Section sources**
- [image compressor router.py:1-143](file://backend/tools/images/image_compressor/router.py#L1-L143)
- [image compressor engine.py:1-532](file://backend/tools/images/image_compressor/engine.py#L1-L532)

### Batch Processing Workflow
Batch processing is implemented uniformly across converters:
1. Multipart files are read into memory.
2. A job is created and submitted to the shared thread pool.
3. Worker progress is updated at key steps.
4. Single-input jobs return direct results.
5. Multi-input jobs pack results into a ZIP unless PDF merging applies.
6. Errors are recorded in the job state.

```mermaid
classDiagram
    class Job {
        +string id
        +string state
        +int progress
        +bytes result
        +string filename
        +string media_type
        +string error
        +float created_at
        +float updated_at
        +bool cancelled
    }

    class ThreadPoolExecutor {
        +submit(task)
        +max_workers
    }

    class ConverterRouter {
        +_enqueue_multi(files, target, output_filename, pdf_mode)
        +_run_batch_job(job_id, items, target, out_base, ext, pdf_mode)
    }

    class ImageCompressorRouter {
        +_enqueue(files, compression_level, max_dimension)
        +_run_batch_job(job_id, items, compression_level, max_dimension)
    }

    ConverterRouter --> Job : "creates and updates"
    ImageCompressorRouter --> Job : "creates and updates"
    ConverterRouter --> ThreadPoolExecutor : "submits work"
    ImageCompressorRouter --> ThreadPoolExecutor : "submits work"
```

**Diagram sources**
- [jobs.py:20-120](file://backend/jobs.py#L20-L120)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jpg router.py:39-116](file://backend/tools/images/jpg_convertor/router.py#L39-L116)
- [image compressor router.py:64-143](file://backend/tools/images/image_compressor/router.py#L64-L143)

**Section sources**
- [jobs.py:20-120](file://backend/jobs.py#L20-L120)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jpg router.py:39-116](file://backend/tools/images/jpg_convertor/router.py#L39-L116)
- [png router.py:39-116](file://backend/tools/images/png_convertor/router.py#L39-L116)
- [webp router.py:39-116](file://backend/tools/images/webp_convertor/router.py#L39-L116)
- [svg router.py:39-116](file://backend/tools/images/svg_convertor/router.py#L39-L116)
- [image compressor router.py:64-143](file://backend/tools/images/image_compressor/router.py#L64-L143)

### Progress Tracking Through the Standard Job System
Clients track jobs through two endpoints:
- `GET /api/progress/{job_id}` streams Server-Sent Events with state, progress, and metadata.
- `POST /api/cancel/{job_id}` requests cancellation.
- `GET /api/download/{job_id}` returns the finished file once the job is done.

Progress event payload includes:
- `state`: `pending`, `running`, `done`, or `error`.
- `progress`: integer percentage.
- `filename`: suggested output filename when done.
- `media_type`: MIME type when done.
- Optional statistics such as `original_size`, `compressed_size`, `saved_percent`, and `destination_dir`.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Progress as "/api/progress/{job_id}"
    participant Store as "Job store"
    participant Download as "/api/download/{job_id}"

    Client->>Progress: Open SSE connection
    Progress->>Store: get_job_snapshot()
    Store-->>Progress: {state, progress, filename, media_type}
    Progress-->>Client: data: {...}

    alt Job finished
      Client->>Download: GET download URL
      Download-->>Client: File bytes with Content-Disposition
    else Job errored
      Progress-->>Client: data: {..., error}
    end
```

**Diagram sources**
- [sse_progress.py:22-128](file://backend/routers/sse_progress.py#L22-L128)
- [jobs.py:68-120](file://backend/jobs.py#L68-L120)

**Section sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:68-120](file://backend/jobs.py#L68-L120)

### Examples

#### Converting Multiple Images to Different Formats
- Upload multiple JPGs to `/api/jpg/to-png/convert`.
- Upload the same files to `/api/jpg/to-webp/convert`.
- Upload the same files to `/api/jpg/to-bmp/convert`.
- Each request returns a `job_id`; poll `/api/progress/{job_id}` until `done`, then download from `/api/download/{job_id}`.
- Because there are multiple inputs, each response will be a ZIP archive containing the converted files.

#### Extracting Text from Images via OCR
- Upload images to `/api/jpg/to-txt/convert`, `/api/png/to-txt/convert`, or `/api/webp/to-txt/convert`.
- When complete, the downloaded file is plain UTF-8 text.
- If Tesseract or pytesseract is missing, the engine raises a runtime error indicating the required dependency.

#### Handling Large Batch Operations
- Submit large batches to any converter; the server returns `202 Accepted` immediately.
- Use `/api/progress/{job_id}` to observe smooth progress updates.
- Use `/api/cancel/{job_id}` to stop a running job.
- After `done`, use `/api/download/{job_id}` to retrieve the ZIP archive or single converted file.

#### Using `pdf_mode` for JPG-to-PDF Conversion
- Single JPG to PDF: `/api/jpg/to-pdf/convert` returns one PDF.
- Multiple JPGs to PDF with `pdf_mode=single`: returns one multi-page PDF.
- Multiple JPGs to PDF without `pdf_mode=single`: returns a ZIP containing one PDF per image.

[No sources needed since this section provides usage examples rather than analyzing specific code lines]

## Dependency Analysis
The image converters depend on:
- FastAPI routers for HTTP endpoints.
- The job store for state management.
- The thread pool executor for background work.
- Third-party libraries for actual image processing.

```mermaid
graph LR
  JPGRouter["JPG router"] --> JPGEngine["JPG engine"]
  PngRouter["PNG router"] --> PngEngine["PNG engine"]
  WebpRouter["WebP router"] --> WebpEngine["WebP engine"]
  SvgRouter["SVG router"] --> SvgEngine["SVG engine"]
  CompressRouter["Image compressor router"] --> CompressEngine["Image compressor engine"]
  JPGEngine --> Pillow["Pillow"]
  PngEngine --> Pillow
  WebpEngine --> Pillow
  SvgEngine --> CairoSVG["cairosvg"]
  SvgEngine --> Pillow
  CompressEngine --> Pillow
  CompressEngine --> OptionalHeif["pillow_heif"]
  CompressEngine --> OptionalQuantize["imagequant"]
  JPGEngine --> Tesseract["Tesseract OCR"]
  PngEngine --> Tesseract
  WebpEngine --> Tesseract
  JPGEngine --> ReportLab["reportlab"]
  SvgEngine --> PyMuPDF["PyMuPDF (fitz)"]
```

**Diagram sources**
- [jpg engine.py:30-60](file://backend/tools/images/jpg_convertor/engine.py#L30-L60)
- [png engine.py:30-60](file://backend/tools/images/png_convertor/engine.py#L30-L60)
- [webp engine.py:30-60](file://backend/tools/images/webp_convertor/engine.py#L30-L60)
- [svg engine.py:30-60](file://backend/tools/images/svg_convertor/engine.py#L30-L60)
- [image compressor engine.py:1-60](file://backend/tools/images/image_compressor/engine.py#L1-L60)

**Section sources**
- [jpg engine.py:380-410](file://backend/tools/images/jpg_convertor/engine.py#L380-L410)
- [svg engine.py:200-270](file://backend/tools/images/svg_convertor/engine.py#L200-L270)
- [image compressor engine.py:60-120](file://backend/tools/images/image_compressor/engine.py#L60-L120)

## Performance Considerations
- Background execution: All conversions run in a thread pool whose size defaults to between four and eight workers, bounded by CPU count and configurable via `TOOLCEO_MAX_PARALLEL_JOBS`.
- Memory usage: Converters read all uploaded files into memory before queuing work. Very large batches should be split into smaller requests.
- ZIP overhead: Multi-file operations build an in-memory ZIP buffer. Large batches increase peak memory consumption.
- Quality vs size trade-offs:
  - JPG converters estimate source quality to keep PNG and WebP output sizes reasonable.
  - PNG and WebP converters use explicit quality settings.
  - SVG converters render at 96 DPI for raster outputs.
  - Image compressor presets provide controlled quality, color quantization, dimension scaling, and format selection.
- External tools:
  - ImageMagick improves ICO generation but falls back to Pillow if unavailable.
  - Tesseract is required for OCR TXT targets.
  - CairoSVG is required for SVG conversion.
  - reportlab and PyMuPDF improve PDF merging where available.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and their likely causes:
- Missing Pillow: Converters raise runtime errors when Pillow cannot be imported.
- Missing Tesseract/pytesseract: TXT targets raise runtime errors indicating both Python and binary dependencies.
- Missing cairosvg or libcairo DLLs: SVG conversion fails with import or OS loading errors.
- Missing ImageMagick: ICO conversion falls back to Pillow; primary path logs a warning.
- Unsupported or damaged image: The image compressor raises a validation error for invalid inputs.
- Invalid compression level: The compressor route returns `422` with a detail message.
- Job not found: SSE progress returns an error state when the job ID is unknown.
- Job not ready: Download returns `404` if the job does not exist, is not done, or has no result.

Recommended checks:
- Verify dependencies: Pillow, pytesseract, Tesseract binary, cairosvg, and optionally pillow_heif, imagequant, reportlab, PyMuPDF, and ImageMagick.
- Confirm multipart form fields: `files`, `output_filename`, `compression_level`, and `pdf_mode` where applicable.
- Poll progress until `done` or `error` before downloading.
- Use `/api/cancel/{job_id}` to stop long-running jobs.

**Section sources**
- [jpg engine.py:380-410](file://backend/tools/images/jpg_convertor/engine.py#L380-L410)
- [svg engine.py:60-100](file://backend/tools/images/svg_convertor/engine.py#L60-L100)
- [image compressor engine.py:1-20](file://backend/tools/images/image_compressor/engine.py#L1-L20)
- [image compressor router.py:84-103](file://backend/tools/images/image_compressor/router.py#L84-L103)
- [sse_progress.py:22-128](file://backend/routers/sse_progress.py#L22-L128)

## Conclusion
ToolCEO’s Images API provides a consistent, backgrounded interface for converting JPG, PNG, WebP, and SVG images, plus a powerful image compressor. Every converter accepts one or many files, returns immediate job IDs, packages multiple outputs into ZIP archives, and supports optional naming and PDF merging. Progress is tracked through the standard job system, and results are downloaded through a dedicated endpoint. For production use, install the required image-processing dependencies and manage large batches by splitting requests and monitoring job progress.

[No sources needed since this section summarizes without analyzing specific files]