# Image Format Converters

<cite>
**Referenced Files in This Document**   
- [backend/main.py](file://backend/main.py)
- [backend/requirements.txt](file://backend/requirements.txt)
- [backend/jobs.py](file://backend/jobs.py)
- [backend/routers/sse_progress.py](file://backend/routers/sse_progress.py)
- [backend/tools/images/jpg_convertor/router.py](file://backend/tools/images/jpg_convertor/router.py)
- [backend/tools/images/jpg_convertor/engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [backend/tools/images/png_convertor/router.py](file://backend/tools/images/png_convertor/router.py)
- [backend/tools/images/png_convertor/engine.py](file://backend/tools/images/png_convertor/engine.py)
- [backend/tools/images/webp_convertor/router.py](file://backend/tools/images/webp_convertor/router.py)
- [backend/tools/images/webp_convertor/engine.py](file://backend/tools/images/webp_convertor/engine.py)
- [backend/tools/images/svg_convertor/router.py](file://backend/tools/images/svg_convertor/router.py)
- [backend/tools/images/svg_convertor/engine.py](file://backend/tools/images/svg_convertor/engine.py)
- [backend/tools/images/image_compressor/router.py](file://backend/tools/images/image_compressor/router.py)
- [backend/tools/images/image_compressor/engine.py](file://backend/tools/images/image_compressor/engine.py)
- [frontend/tools/images/jpg_convertor/jpg_convertor.js](file://frontend/tools/images/jpg_convertor/jpg_convertor.js)
- [frontend/tools/images/png_convertor/png_convertor.js](file://frontend/tools/images/png_convertor/png_convertor.js)
- [frontend/tools/images/svg_convertor/svg_convertor.js](file://frontend/tools/images/svg_convertor/svg_convertor.js)
- [frontend/tools/images/webp_convertor/webp_convertor.js](file://frontend/tools/images/webp_convertor/webp_convertor.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Supported Formats and Conversion Matrix](#supported-formats-and-conversion-matrix)
7. [Conversion Pipeline Architecture](#conversion-pipeline-architecture)
8. [Format-Specific Options, Quality, Color Space, and Metadata](#format-specific-options-quality-color-space-and-metadata)
9. [Practical Conversion Workflows](#practical-conversion-workflows)
10. [Performance Considerations](#performance-considerations)
11. [Troubleshooting Guide](#troubleshooting-guide)
12. [Conclusion](#conclusion)

## Introduction
ToolCEO’s image format conversion tools provide a complete local conversion pipeline for raster and vector images. The supported source formats are JPG/JPEG, PNG, WebP, and SVG. From those sources, the system can produce:

- **JPG/JPEG**: PNG, WebP, PDF, BMP, TIFF, ICO, GIF, TXT (OCR).
- **PNG**: JPG, WebP, PDF, BMP, TIFF, ICO, TXT (OCR).
- **WebP**: JPG, PNG, PDF, BMP, TIFF, ICO, TXT (OCR).
- **SVG**: PNG, JPG, WebP, PDF.

The system is built around FastAPI routers that accept one or many uploaded files, enqueue background jobs, stream progress via Server-Sent Events, and return either the converted file directly for single-file conversions or a ZIP archive for batch conversions. Frontend modules drive user interaction, queue management, thumbnail generation, and SSE polling.

## Project Structure
The image conversion functionality is split between frontend tool modules and backend FastAPI routers with dedicated engines.

```mermaid
graph TB
  subgraph "Frontend"
    FE_JPG["jpg_convertor.js"]
    FE_PNG["png_convertor.js"]
    FE_WEBP["webp_convertor.js"]
    FE_SVG["svg_convertor.js"]
  end

  subgraph "Backend FastAPI"
    MAIN["main.py<br/>Router registration"]
    SSE["sse_progress.py<br/>Progress + download"]
    JOBS["jobs.py<br/>In-memory job registry"]
  end

  subgraph "Image Converters"
    R_JPG["jpg_convertor/router.py"]
    E_JPG["jpg_convertor/engine.py"]
    R_PNG["png_convertor/router.py"]
    E_PNG["png_convertor/engine.py"]
    R_WEBP["webp_convertor/router.py"]
    E_WEBP["webp_convertor/engine.py"]
    R_SVG["svg_convertor/router.py"]
    E_SVG["svg_convertor/engine.py"]
  end

  FE_JPG --> R_JPG
  FE_PNG --> R_PNG
  FE_WEBP --> R_WEBP
  FE_SVG --> R_SVG

  R_JPG --> E_JPG
  R_PNG --> E_PNG
  R_WEBP --> E_WEBP
  R_SVG --> E_SVG

  MAIN --> R_JPG
  MAIN --> R_PNG
  MAIN --> R_WEBP
  MAIN --> R_SVG
  MAIN --> SSE

  SSE --> JOBS
  E_JPG --> JOBS
  E_PNG --> JOBS
  E_WEBP --> JOBS
  E_SVG --> JOBS
```

**Diagram sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [backend/jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [backend/tools/images/jpg_convertor/router.py:1-196](file://backend/tools/images/jpg_convertor/router.py#L1-L196)
- [backend/tools/images/png_convertor/router.py:1-185](file://backend/tools/images/png_convertor/router.py#L1-L185)
- [backend/tools/images/webp_convertor/router.py:1-185](file://backend/tools/images/webp_convertor/router.py#L1-L185)
- [backend/tools/images/svg_convertor/router.py:1-157](file://backend/tools/images/svg_convertor/router.py#L1-L157)

**Section sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/requirements.txt:1-21](file://backend/requirements.txt#L1-L21)

## Core Components
The image conversion subsystem consists of five core layers:

| Layer | Responsibility | Key Files |
|---|---|---|
| Frontend converters | File picking, queue UI, thumbnails, backend calls, SSE polling | `frontend/tools/images/*/` JavaScript modules |
| FastAPI router layer | Endpoint routing, form parsing, batch handling, ZIP packaging, job submission | `backend/tools/images/*/router.py` |
| Engine layer | Format-specific conversion logic using Pillow, cairosvg, ImageMagick, OCR, and PDF libraries | `backend/tools/images/*/engine.py` |
| Job coordination | Background execution, progress tracking, cancellation, completion storage | `backend/jobs.py`, `backend/job_executor.py` |
| Progress and download API | SSE streaming, cancel endpoint, final file download | `backend/routers/sse_progress.py` |

Each converter follows the same pattern:
1. Frontend validates the selected files.
2. Frontend submits a multipart form to `/api/{source}/to-{target}/convert`.
3. Router reads all files and enqueues a background job.
4. Backend returns `{ "job_id": "<uuid>" }` immediately.
5. Frontend polls `/api/progress/{job_id}` until `state == "done"` or `"error"`.
6. Frontend downloads the result from `/api/download/{job_id}`.

**Section sources**
- [backend/tools/images/jpg_convertor/router.py:1-196](file://backend/tools/images/jpg_convertor/router.py#L1-L196)
- [backend/tools/images/png_convertor/router.py:1-185](file://backend/tools/images/png_convertor/router.py#L1-L185)
- [backend/tools/images/webp_convertor/router.py:1-185](file://backend/tools/images/webp_convertor/router.py#L1-L185)
- [backend/tools/images/svg_convertor/router.py:1-157](file://backend/tools/images/svg_convertor/router.py#L1-L157)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [backend/jobs.py:1-225](file://backend/jobs.py#L1-L225)

## Architecture Overview
The conversion architecture separates UI responsiveness from CPU-intensive work.

```mermaid
sequenceDiagram
  participant User as "User"
  participant FE as "Frontend Converter Module"
  participant API as "FastAPI Router"
  participant Jobs as "Job Registry"
  participant Engine as "Converter Engine"
  participant SSE as "Progress / Download API"

  User->>FE: Select files and click Convert
  FE->>API: POST /api/{source}/to-{target}/convert
  API->>Jobs: create_job()
  API->>Jobs: submit(_run_batch_job)
  API-->>FE: { "job_id": "..." }
  FE->>SSE: GET /api/progress/{job_id}
  SSE->>Jobs: get_job_snapshot(job_id)
  Jobs-->>SSE: { state, progress }
  SSE-->>FE: SSE event stream
  FE->>SSE: GET /api/download/{job_id}
  SSE->>Jobs: get_job_snapshot(include_result=True)
  Jobs-->>SSE: { filename, media_type, result }
  SSE-->>FE: Converted file bytes
```

**Diagram sources**
- [backend/tools/images/jpg_convertor/router.py:40-115](file://backend/tools/images/jpg_convertor/router.py#L40-L115)
- [backend/routers/sse_progress.py:18-92](file://backend/routers/sse_progress.py#L18-L92)
- [backend/jobs.py:61-136](file://backend/jobs.py#L61-L136)

**Section sources**
- [backend/main.py:70-199](file://backend/main.py#L70-L199)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Detailed Component Analysis

### JPG Converter
The JPG converter handles JPG and JPEG input and supports eight targets: PNG, WebP, PDF, BMP, TIFF, ICO, GIF, and TXT.

Key behaviors:
- **PNG output**: Re-encodes through an intermediate lossy JPEG pass matched to the source JPEG quality before saving as optimized PNG with maximum compression level. This avoids producing a full uncompressed PNG when the source was already lossy.
- **WebP output**: Uses Pillow’s WebP encoder with `method=6` for better compression and quality estimated from the source JPEG quantization tables.
- **PDF output**: Prefers embedding the original JPEG bytes into a ReportLab canvas page so no decode-then-reencode bloat occurs; falls back to Pillow-based PDF creation with DPI preservation.
- **ICO output**: Generates standard Windows icon sizes using ImageMagick when available, otherwise falls back to Pillow.
- **GIF output**: Palette-quantized raster output.
- **TXT output**: Text extraction via Tesseract OCR.
- **Color space handling**: Source images are opened and converted to RGB when needed because JPEG does not support alpha.

```mermaid
flowchart TD
  Start(["JPG convert_jpg"]) --> Open["Open JPEG and normalize to RGB"]
  Open --> Target{"Target format?"}
  Target -->|PNG| MidPass["Estimate source quality<br/>Re-encode as intermediate JPEG<br/>Save as optimized PNG"]
  Target -->|WebP| WebP["Estimate source quality<br/>Encode WEBP with method=6"]
  Target -->|PDF| PDF["Embed original JPEG via ReportLab<br/>Fallback to Pillow PDF"]
  Target -->|BMP| BMP["Convert to RGB if needed<br/>Save uncompressed BMP"]
  Target -->|TIFF| TIFF["Encode with LZW compression"]
  Target -->|ICO| ICO["ImageMagick multi-resolution ICO<br/>Fallback to Pillow"]
  Target -->|GIF| GIF["Palette-quantized GIF"]
  Target -->|TXT| OCR["Tesseract OCR to text"]
  MidPass --> Done(["Return bytes"])
  WebP --> Done
  PDF --> Done
  BMP --> Done
  TIFF --> Done
  ICO --> Done
  GIF --> Done
  OCR --> Done
```

**Diagram sources**
- [backend/tools/images/jpg_convertor/engine.py:1-200](file://backend/tools/images/jpg_convertor/engine.py#L1-L200)

**Section sources**
- [backend/tools/images/jpg_convertor/router.py:1-196](file://backend/tools/images/jpg_convertor/router.py#L1-L196)
- [backend/tools/images/jpg_convertor/engine.py:1-200](file://backend/tools/images/jpg_convertor/engine.py#L1-L200)

### PNG Converter
The PNG converter accepts PNG input and supports seven targets: JPG, WebP, PDF, BMP, TIFF, ICO, and TXT.

Key behaviors:
- **JPG output**: Flattens alpha onto a white background because JPEG has no transparency channel.
- **WebP output**: Preserves RGBA data and uses a fixed quality setting.
- **PDF output**: Converts non-RGB modes to RGB with a white background before saving at 100 DPI.
- **BMP output**: Converts to RGB because many BMP viewers do not handle alpha reliably.
- **TIFF output**: Uses LZW compression with horizontal-differencing predictor for smaller lossless files.
- **ICO output**: Uses ImageMagick for multi-resolution icons with Pillow fallback.
- **TXT output**: Tesseract OCR.

```mermaid
flowchart TD
  Start(["PNG convert_png"]) --> Open["Open PNG"]
  Open --> AlphaCheck{"Has alpha or palette mode?"}
  AlphaCheck -->|Yes| Flatten["Flatten RGBA/LA/P onto white background"]
  AlphaCheck -->|No| Keep["Keep or convert to RGB"]
  Flatten --> Target{"Target format?"}
  Keep --> Target
  Target -->|JPG| JPG["JPEG quality=95, optimize"]
  Target -->|WebP| WebP["WEBP quality=90"]
  Target -->|PDF| PDF["RGB conversion then PDF at 100 DPI"]
  Target -->|BMP| BMP["RGB conversion then BMP"]
  Target -->|TIFF| TIFF["TIFF LZW + predictor=2"]
  Target -->|ICO| ICO["Multi-resolution ICO"]
  Target -->|TXT| OCR["Tesseract OCR"]
  JPG --> Done(["Return bytes"])
  WebP --> Done
  PDF --> Done
  BMP --> Done
  TIFF --> Done
  ICO --> Done
  OCR --> Done
```

**Diagram sources**
- [backend/tools/images/png_convertor/engine.py:1-200](file://backend/tools/images/png_convertor/engine.py#L1-L200)

**Section sources**
- [backend/tools/images/png_convertor/router.py:1-185](file://backend/tools/images/png_convertor/router.py#L1-L185)
- [backend/tools/images/png_convertor/engine.py:1-200](file://backend/tools/images/png_convertor/engine.py#L1-L200)

### WebP Converter
The WebP converter accepts WebP input and supports seven targets: JPG, PNG, PDF, BMP, TIFF, ICO, and TXT.

Key behaviors:
- **JPG output**: Flattens alpha onto white background.
- **PNG output**: Optimizes PNG with maximum compression level.
- **PDF output**: Converts to RGB with white background flattening where required.
- **BMP output**: Converts to RGB.
- **TIFF output**: Uses LZW compression with predictor 2.
- **ICO output**: Multi-resolution ICO via ImageMagick with Pillow fallback.
- **TXT output**: Tesseract OCR.

```mermaid
flowchart TD
  Start(["WEBP convert_webp"]) --> Open["Open WEBP"]
  Open --> ModeCheck{"RGBA / LA / P?"}
  ModeCheck -->|Yes| Flatten["Flatten alpha on white background"]
  ModeCheck -->|No| MaybeRGB["Ensure RGB for lossy targets"]
  Flatten --> Target{"Target format?"}
  MaybeRGB --> Target
  Target -->|JPG| JPG["JPEG quality=95, optimize"]
  Target -->|PNG| PNG["Optimized PNG, compress_level=9"]
  Target -->|PDF| PDF["RGB + PDF at 100 DPI"]
  Target -->|BMP| BMP["RGB BMP"]
  Target -->|TIFF| TIFF["TIFF LZW + predictor=2"]
  Target -->|ICO| ICO["Multi-resolution ICO"]
  Target -->|TXT| OCR["Tesseract OCR"]
  JPG --> Done(["Return bytes"])
  PNG --> Done
  PDF --> Done
  BMP --> Done
  TIFF --> Done
  ICO --> Done
  OCR --> Done
```

**Diagram sources**
- [backend/tools/images/webp_convertor/engine.py:1-200](file://backend/tools/images/webp_convertor/engine.py#L1-L200)

**Section sources**
- [backend/tools/images/webp_convertor/router.py:1-185](file://backend/tools/images/webp_convertor/router.py#L1-L185)
- [backend/tools/images/webp_convertor/engine.py:1-200](file://backend/tools/images/webp_convertor/engine.py#L1-L200)

### SVG Converter
The SVG converter accepts vector SVG input and supports four targets: PNG, JPG, WebP, and PDF.

Key behaviors:
- **Rasterization**: Uses cairosvg to render SVGs at 96 DPI for PNG and intermediate raster steps.
- **JPG output**: Rasterizes to PNG first, flattens alpha to white, then encodes as JPEG quality 95.
- **WebP output**: Rasterizes to PNG, converts to RGBA, and encodes WebP with quality 90 and method 6.
- **PDF output**: Uses cairosvg’s native SVG-to-PDF path, preserving vector information when possible.
- **Batch PDF merging**: Multiple SVGs are converted individually to PDFs and merged using PyMuPDF when available.
- **Vector-to-raster limitation**: Converting SVG to JPG, PNG, or WebP loses vector scalability because the output is a fixed-resolution raster image.

```mermaid
flowchart TD
  Start(["SVG convert_svg"]) --> Target{"Target format?"}
  Target -->|PNG| PNG["cairosvg.svg2png dpi=96"]
  Target -->|JPG| JPG["cairosvg.svg2png dpi=96<br/>Flatten alpha on white<br/>JPEG quality=95"]
  Target -->|WebP| WebP["cairosvg.svg2png dpi=96<br/>Convert to RGBA<br/>WEBP quality=90 method=6"]
  Target -->|PDF| PDF["cairosvg.svg2pdf"]
  PNG --> Done(["Return bytes"])
  JPG --> Done
  WebP --> Done
  PDF --> Done
```

**Diagram sources**
- [backend/tools/images/svg_convertor/engine.py:1-200](file://backend/tools/images/svg_convertor/engine.py#L1-L200)

**Section sources**
- [backend/tools/images/svg_convertor/router.py:1-157](file://backend/tools/images/svg_convertor/router.py#L1-L157)
- [backend/tools/images/svg_convertor/engine.py:1-200](file://backend/tools/images/svg_convertor/engine.py#L1-L200)

### Image Compressor
The image compressor is a separate but related tool. It accepts many image formats including JPG, PNG, WebP, AVIF, HEIC/HEIF, GIF, BMP, TIFF, ICO, and SVG, and applies compression presets rather than format conversion.

Presets include:
- **maximum**: Aggressive size reduction, lower quality, downscaled dimensions.
- **high**: Balanced quality and size.
- **medium**: Higher quality, optional smart PNG optimization.
- **low**: Near-lossless or lossless depending on format.

It also includes SVG minification by removing comments, metadata, editor attributes, and redundant whitespace.

**Section sources**
- [backend/tools/images/image_compressor/router.py:1-143](file://backend/tools/images/image_compressor/router.py#L1-L143)
- [backend/tools/images/image_compressor/engine.py:1-200](file://backend/tools/images/image_compressor/engine.py#L1-L200)

## Supported Formats and Conversion Matrix
The following matrix summarizes supported conversions. “—” means not implemented by that converter module.

| Source → Target | PNG | JPG | WebP | PDF | BMP | TIFF | ICO | GIF | TXT |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **JPG** | Yes | — | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| **PNG** | — | Yes | Yes | Yes | Yes | Yes | Yes | No | Yes |
| **WebP** | Yes | Yes | — | Yes | Yes | Yes | Yes | No | Yes |
| **SVG** | Yes | Yes | Yes | Yes | No | No | No | No | No |

Notes:
- TXT is OCR-based and requires Tesseract.
- ICO uses ImageMagick when available and falls back to Pillow.
- PDF supports both per-image PDF pages and merged multi-page PDFs when multiple files are submitted with `pdf_mode = "single"`.

**Section sources**
- [backend/tools/images/jpg_convertor/engine.py:1-50](file://backend/tools/images/jpg_convertor/engine.py#L1-L50)
- [backend/tools/images/png_convertor/engine.py:1-50](file://backend/tools/images/png_convertor/engine.py#L1-L50)
- [backend/tools/images/webp_convertor/engine.py:1-50](file://backend/tools/images/webp_convertor/engine.py#L1-L50)
- [backend/tools/images/svg_convertor/engine.py:1-50](file://backend/tools/images/svg_convertor/engine.py#L1-L50)

## Conversion Pipeline Architecture
The pipeline has three major phases: request ingestion, background processing, and result delivery.

```mermaid
flowchart TD
  A["Frontend selects files"] --> B["Build multipart form<br/>files + output_filename + pdf_mode"]
  B --> C["POST /api/{source}/to-{target}/convert"]
  C --> D["Router reads files"]
  D --> E["Create job and submit background task"]
  E --> F["Return { job_id }"]
  F --> G["Frontend polls /api/progress/{job_id}"]
  G --> H{"State done?"}
  H -->|No| G
  H -->|Yes| I["GET /api/download/{job_id}"]
  I --> J["Receive file or ZIP"]
  J --> K["Show download or notification"]
```

**Diagram sources**
- [backend/tools/images/jpg_convertor/router.py:40-115](file://backend/tools/images/jpg_convertor/router.py#L40-L115)
- [backend/routers/sse_progress.py:18-128](file://backend/routers/sse_progress.py#L18-L128)
- [frontend/tools/images/jpg_convertor/jpg_convertor.js:1-200](file://frontend/tools/images/jpg_convertor/jpg_convertor.js#L1-L200)

### Batch Handling Rules
- **Single file**: Backend returns the converted file directly.
- **Multiple files**: Backend converts each file and packs results into a ZIP archive.
- **Multiple files to PDF with `pdf_mode = "single"`**: Backend merges inputs into one multi-page PDF instead of returning individual PDFs.

**Section sources**
- [backend/tools/images/jpg_convertor/router.py:64-115](file://backend/tools/images/jpg_convertor/router.py#L64-L115)
- [backend/tools/images/png_convertor/router.py:64-115](file://backend/tools/images/png_convertor/router.py#L64-L115)
- [backend/tools/images/webp_convertor/router.py:64-115](file://backend/tools/images/webp_convertor/router.py#L64-L115)
- [backend/tools/images/svg_convertor/router.py:64-115](file://backend/tools/images/svg_convertor/router.py#L64-L115)

## Format-Specific Options, Quality, Color Space, and Metadata

### Quality Settings
| Converter | Default Behavior | Tuning Notes |
|---|---|---|
| JPG → WebP | Quality estimated from source JPEG quantization tables; method 6 used for stronger compression. | Best for matching perceived quality while reducing size compared to raw JPEG re-encoding. |
| JPG → PNG | Intermediate JPEG pass matches source quality before PNG save. | Avoids unnecessarily large lossless PNGs when source was already lossy. |
| PNG → JPG | Fixed JPEG quality 95 with optimization. | Always flattens alpha. |
| PNG → WebP | Fixed WebP quality 90. | Preserves RGBA. |
| WebP → JPG | Fixed JPEG quality 95 with optimization. | Flattens alpha. |
| WebP → PNG | Optimized PNG with maximum compression level. | Good for archival when transparency must be preserved. |
| SVG → JPG | Quality 95 after rasterization and alpha flattening. | Vector details become pixels. |
| SVG → WebP | Quality 90, method 6, RGBA preserved. | Useful for web graphics with transparency. |
| SVG → PNG | Rasterized at 96 DPI. | Resolution depends on source SVG sizing and 96 DPI rendering. |

### Color Space Handling
- **Alpha flattening**: When converting transparent PNG or WebP to JPG, alpha is composited onto a white background.
- **PDF flattening**: PDF output in PNG/WebP converters explicitly converts to RGB with white background flattening because PDF rendering may not preserve transparency as expected.
- **JPG normalization**: JPG engine opens images and normalizes to RGB because JPEG cannot store alpha.
- **SVG rasterization**: SVG is rendered to PNG first, then converted to target formats; color space depends on cairosvg output and subsequent Pillow conversion.

### Metadata Preservation Strategy
- **PDF embedding strategy**: JPG-to-PDF prefers embedding the original JPEG bytes via ReportLab when available, preserving source quality without decode-then-reencode bloat.
- **DPI handling**: PDF outputs use explicit DPI values: 100 DPI for PNG/WebP converters, and 96 DPI display resolution for the ReportLab path in the JPG converter.
- **EXIF orientation**: The image compressor normalizes EXIF orientation during load. The dedicated converters rely on Pillow’s default behavior unless explicitly transposed.
- **SVG metadata**: SVG minification in the compressor removes comments, XML declarations, metadata blocks, Inkscape/Sodipodi editor tags, and unnecessary decimal precision. Dedicated SVG converters do not perform this text-level cleanup.

### ICO Generation
- Primary path: ImageMagick generates multi-resolution icons with standard Windows sizes.
- Fallback path: Pillow produces an ICO without the same multi-resolution guarantees.
- Available sizes are defined as 256, 128, 64, 48, 32, 24, and 16.

**Section sources**
- [backend/tools/images/jpg_convertor/engine.py:60-170](file://backend/tools/images/jpg_convertor/engine.py#L60-L170)
- [backend/tools/images/png_convertor/engine.py:60-170](file://backend/tools/images/png_convertor/engine.py#L60-L170)
- [backend/tools/images/webp_convertor/engine.py:60-170](file://backend/tools/images/webp_convertor/engine.py#L60-L170)
- [backend/tools/images/svg_convertor/engine.py:100-200](file://backend/tools/images/svg_convertor/engine.py#L100-L200)
- [backend/tools/images/image_compressor/engine.py:100-200](file://backend/tools/images/image_compressor/engine.py#L100-L200)

## Practical Conversion Workflows

### High-Resolution Photo to Web-Optimized Format
Useful goal: reduce bandwidth while keeping acceptable visual quality.

Recommended approach:
1. Start with JPG or WebP input.
2. Convert to WebP using the WebP converter when you need transparency or modern web encoding.
3. For pure photos, consider the Image Compressor tool with a medium or high preset to balance quality and size.
4. If the photo contains important metadata such as EXIF orientation, prefer the compressor’s loader path which normalizes orientation.
5. For very large images, consider resizing upstream; the converters themselves do not enforce max dimension by default except through the compressor’s `max_dimension` parameter.

Important considerations:
- WebP preserves alpha; JPG does not.
- PNG-to-JPG flattens transparency to white.
- WebP-to-JPG also flattens transparency to white.

**Section sources**
- [backend/tools/images/webp_convertor/engine.py:60-120](file://backend/tools/images/webp_convertor/engine.py#L60-L120)
- [backend/tools/images/image_compressor/router.py:1-143](file://backend/tools/images/image_compressor/router.py#L1-L143)
- [backend/tools/images/image_compressor/engine.py:1-200](file://backend/tools/images/image_compressor/engine.py#L1-L200)

### Batch Processing Multiple Files
Useful goal: convert dozens of images and receive a single ZIP.

Workflow:
1. Select multiple files in the frontend converter.
2. Submit the conversion request.
3. Receive a `job_id`.
4. Poll `/api/progress/{job_id}` until `state == "done"`.
5. Download `/api/download/{job_id}` to receive the ZIP.

Behavior:
- Single file: direct response.
- Multiple files: ZIP archive containing one converted file per input.
- Multiple files to PDF with `pdf_mode = "single"`: merged multi-page PDF.

**Section sources**
- [backend/tools/images/jpg_convertor/router.py:64-115](file://backend/tools/images/jpg_convertor/router.py#L64-L115)
- [backend/tools/images/png_convertor/router.py:64-115](file://backend/tools/images/png_convertor/router.py#L64-L115)
- [backend/tools/images/webp_convertor/router.py:64-115](file://backend/tools/images/webp_convertor/router.py#L64-L115)
- [backend/tools/images/svg_convertor/router.py:64-115](file://backend/tools/images/svg_convertor/router.py#L64-L115)

### Maintaining Aspect Ratios During Conversions
None of the converter engines apply explicit width/height scaling by default. They read the source image and write it to the target format using the decoder’s natural dimensions.

Implications:
- Converting a 4000×3000 JPG to PNG preserves the pixel dimensions.
- Converting to WebP preserves the pixel dimensions.
- Converting to PDF preserves the image’s embedded DPI or defaults to the configured PDF DPI.
- Converting SVG to PNG or JPG renders at 96 DPI; aspect ratio depends on the SVG’s intrinsic `width`, `height`, and `viewBox`.
- To change dimensions, resize the image before conversion or use the compressor’s `max_dimension` option.

**Section sources**
- [backend/tools/images/jpg_convertor/engine.py:100-170](file://backend/tools/images/jpg_convertor/engine.py#L100-L170)
- [backend/tools/images/svg_convertor/engine.py:120-180](file://backend/tools/images/svg_convertor/engine.py#L120-L180)
- [backend/tools/images/image_compressor/router.py:90-143](file://backend/tools/images/image_compressor/router.py#L90-L143)

### SVG Vector-to-Raster Limitations
Converting SVG to PNG, JPG, or WebP rasterizes the vector graphic. This means:
- Output is a fixed-resolution bitmap.
- Scaling beyond the rendered resolution will not regain vector sharpness.
- Transparency is preserved for PNG and WebP but flattened for JPG.
- For scalable output, keep SVG as the final format or generate multiple resolutions explicitly.

**Section sources**
- [backend/tools/images/svg_convertor/engine.py:100-180](file://backend/tools/images/svg_convertor/engine.py#L100-L180)

## Performance Considerations

### Background Job Execution
All image converters use a shared job executor to run conversions off the HTTP request thread. This prevents blocking the FastAPI event loop during heavy Pillow, cairosvg, ImageMagick, or OCR operations.

Key design points:
- Router returns a `job_id` immediately.
- Engines call `set_progress` at key stages.
- A background monitor keeps visible progress moving during long native phases.
- Cancellation is supported through `/api/cancel/{job_id}`.

**Section sources**
- [backend/jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [backend/routers/sse_progress.py:94-128](file://backend/routers/sse_progress.py#L94-L128)

### Memory and Large Files
- Single-file conversions return bytes directly, avoiding ZIP overhead.
- Batch conversions build a ZIP buffer in memory. Very large batches increase memory usage proportional to total output size.
- PDF embedding in the JPG converter avoids re-encoding the original JPEG, reducing memory churn compared to decode-then-encode.

### Encoder Selection
- Pillow handles most raster conversions.
- cairosvg handles SVG rasterization and PDF generation.
- ImageMagick improves ICO generation quality and multi-resolution support.
- Tesseract enables OCR for TXT output.
- Pillow plugins such as `pillow-heif` are registered automatically in the compressor to support HEIC/HEIF/AVIF.

**Section sources**
- [backend/requirements.txt:1-21](file://backend/requirements.txt#L1-L21)
- [backend/tools/images/image_compressor/engine.py:1-120](file://backend/tools/images/image_compressor/engine.py#L1-L120)

## Troubleshooting Guide

### Common Errors and Causes
| Symptom | Likely Cause | Resolution |
|---|---|---|
| Missing Pillow error | Pillow not installed | Install Pillow as declared in requirements. |
| cairosvg import or DLL error on Windows | cairo library not discoverable | Ensure cairo DLLs are available; the SVG engine adds common runtime paths. |
| ImageMagick warning during ICO conversion | `magick` not found on PATH | Install ImageMagick or accept Pillow fallback. |
| OCR TXT output missing text | Tesseract not installed or language data missing | Install Tesseract and configure language packs. |
| Transparent PNG becomes white behind logo | Alpha flattened for JPG | Use PNG or WebP when transparency matters. |
| PDF looks rotated | EXIF orientation not normalized by converter | Prefer compressor loader path for orientation normalization, or rotate source image before conversion. |
| SSE never completes | Job failed or backend unavailable | Check `/api/progress/{job_id}` error field and backend logs. |
| Download returns 404 | Job still running or not ready | Wait for `state == "done"` before downloading. |

### Progress Diagnostics
The SSE endpoint streams events every 0.25 seconds until the job finishes. Each event includes:
- `state`: pending, running, done, or error.
- `progress`: 0–100 percentage.
- `filename` and `media_type` when done.
- Optional compressor stats such as original size, compressed size, and saved percent.

**Section sources**
- [backend/routers/sse_progress.py:18-92](file://backend/routers/sse_progress.py#L18-L92)
- [backend/jobs.py:61-136](file://backend/jobs.py#L61-L136)

## Conclusion
ToolCEO’s image format converters implement a clean separation between frontend interaction, FastAPI routing, background execution, and format-specific engines. The supported conversions cover the most practical image workflows:
- Raster conversions between JPG, PNG, and WebP.
- Vector rasterization from SVG.
- Archival and print-oriented formats like BMP, TIFF, and ICO.
- Document-oriented output via PDF.
- Text extraction via OCR.

For production-scale conversions, prefer:
- Background job submission with SSE progress.
- Batch ZIP delivery for multiple files.
- Appropriate quality settings per target format.
- Alpha-aware format choices to avoid unintended transparency loss.
- The compressor tool when the goal is size reduction rather than format change.