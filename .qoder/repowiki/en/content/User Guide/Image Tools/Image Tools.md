# Image Tools

<cite>
**Referenced Files in This Document**
- [backend/tools/images/image_compressor/engine.py](file://backend/tools/images/image_compressor/engine.py)
- [backend/tools/images/image_compressor/router.py](file://backend/tools/images/image_compressor/router.py)
- [backend/tools/images/jpg_convertor/engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [backend/tools/images/jpg_convertor/router.py](file://backend/tools/images/jpg_convertor/router.py)
- [backend/tools/images/png_convertor/engine.py](file://backend/tools/images/png_convertor/engine.py)
- [backend/tools/images/png_convertor/router.py](file://backend/tools/images/png_convertor/router.py)
- [backend/tools/images/svg_convertor/engine.py](file://backend/tools/images/svg_convertor/engine.py)
- [backend/tools/images/svg_convertor/router.py](file://backend/tools/images/svg_convertor/router.py)
- [backend/tools/images/webp_convertor/engine.py](file://backend/tools/images/webp_convertor/engine.py)
- [backend/tools/images/webp_convertor/router.py](file://backend/tools/images/webp_convertor/router.py)
- [frontend/tools/images/image_compressor/image_compressor.js](file://frontend/tools/images/image_compressor/image_compressor.js)
- [frontend/tools/images/jpg_convertor/jpg_convertor.js](file://frontend/tools/images/jpg_convertor/jpg_convertor.js)
- [frontend/tools/images/png_convertor/png_convertor.js](file://frontend/tools/images/png_convertor/png_convertor.js)
- [frontend/tools/images/svg_convertor/svg_convertor.js](file://frontend/tools/images/svg_convertor/svg_convertor.js)
- [frontend/tools/images/webp_convertor/webp_convertor.js](file://frontend/tools/images/webp_convertor/webp_convertor.js)
- [frontend/scripts/images.js](file://frontend/scripts/images.js)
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
This document explains ToolCEO’s image processing features from the perspective of the 27 visible image tools: one smart compressor and four format families covering JPG, PNG, SVG, and WEBP conversions. The backend is a Python FastAPI service; the frontend is an Electron-based web application that queues images, shows thumbnails, runs batch jobs, and downloads results as single files or ZIP archives.

The documented capabilities include:
- Multi-format conversion across JPG, PNG, WEBP, SVG, BMP, TIFF, ICO, GIF, PDF, TXT (OCR), AVIF, HEIC/HEIF, and DIB.
- Smart compression with preset quality levels, dimension scaling, palette quantization, animated-image handling, and size safety guarantees.
- Batch processing for multiple images, including drag-to-reorder page ordering for multi-page PDF generation.
- Practical workflows for web optimization, format preservation, and large collection processing.

## Project Structure
Image tools are organized by source format under `backend/tools/images`, with corresponding frontend tool modules under `frontend/tools/images`. A shared navigation entry point under `frontend/scripts/images.js` exposes per-format sub-cards to users.

```mermaid
graph TB
    User["ToolCEO Frontend"] --> ImagesNav["images.js<br/>Image category navigation"]
    ImagesNav --> JpgUI["jpg_convertor.js"]
    ImagesNav --> PngUI["png_convertor.js"]
    ImagesNav --> SvgUI["svg_convertor.js"]
    ImagesNav --> WebpUI["webp_convertor.js"]
    ImagesNav --> CompressorUI["image_compressor.js"]

    JpgUI --> JpgRouter["FastAPI /api/jpg/*"]
    PngUI --> PngRouter["FastAPI /api/png/*"]
    SvgUI --> SvgRouter["FastAPI /api/svg/*"]
    WebpUI --> WebpRouter["FastAPI /api/webp/*"]
    CompressorUI --> CompressRouter["FastAPI /api/images/compress/*"]

    JpgRouter --> JpgEngine["JPG engine"]
    PngRouter --> PngEngine["PNG engine"]
    SvgRouter --> SvgEngine["SVG engine"]
    WebpRouter --> WebpEngine["WEBP engine"]
    CompressRouter --> CompressEngine["Compressor engine"]
```

**Diagram sources**
- [frontend/scripts/images.js](file://frontend/scripts/images.js)
- [frontend/tools/images/jpg_convertor/jpg_convertor.js](file://frontend/tools/images/jpg_convertor/jpg_convertor.js)
- [frontend/tools/images/png_convertor/png_convertor.js](file://frontend/tools/images/png_convertor/png_convertor.js)
- [frontend/tools/images/svg_convertor/svg_convertor.js](file://frontend/tools/images/svg_convertor/svg_convertor.js)
- [frontend/tools/images/webp_convertor/webp_convertor.js](file://frontend/tools/images/webp_convertor/webp_convertor.js)
- [frontend/tools/images/image_compressor/image_compressor.js](file://frontend/tools/images/image_compressor/image_compressor.js)
- [backend/tools/images/jpg_convertor/router.py](file://backend/tools/images/jpg_convertor/router.py)
- [backend/tools/images/png_convertor/router.py](file://backend/tools/images/png_convertor/router.py)
- [backend/tools/images/svg_convertor/router.py](file://backend/tools/images/svg_convertor/router.py)
- [backend/tools/images/webp_convertor/router.py](file://backend/tools/images/webp_convertor/router.py)
- [backend/tools/images/image_compressor/router.py](file://backend/tools/images/image_compressor/router.py)

**Section sources**
- [frontend/scripts/images.js](file://frontend/scripts/images.js)
- [backend/tools/images/jpg_convertor/router.py](file://backend/tools/images/jpg_convertor/router.py)
- [backend/tools/images/png_convertor/router.py](file://backend/tools/images/png_convertor/router.py)
- [backend/tools/images/svg_convertor/router.py](file://backend/tools/images/svg_convertor/router.py)
- [backend/tools/images/webp_convertor/router.py](file://backend/tools/images/webp_convertor/router.py)
- [backend/tools/images/image_compressor/router.py](file://backend/tools/images/image_compressor/router.py)

## Core Components
ToolCEO provides five core image-processing components:

| Component | Responsibility | Primary Backend Module | Primary Frontend Module |
|---|---|---|---|
| JPG converter | Converts JPG/JPEG to PNG, WEBP, PDF, BMP, TIFF, ICO, GIF, TXT | `backend/tools/images/jpg_convertor/engine.py` | `frontend/tools/images/jpg_convertor/jpg_convertor.js` |
| PNG converter | Converts PNG to JPG, WEBP, PDF, BMP, TIFF, ICO, TXT | `backend/tools/images/png_convertor/engine.py` | `frontend/tools/images/png_convertor/png_convertor.js` |
| SVG converter | Converts SVG to PNG, JPG, WEBP, PDF | `backend/tools/images/svg_convertor/engine.py` | `frontend/tools/images/svg_convertor/svg_convertor.js` |
| WEBP converter | Converts WEBP to JPG, PNG, PDF, BMP, TIFF, ICO, TXT | `backend/tools/images/webp_convertor/engine.py` | `frontend/tools/images/webp_convertor/webp_convertor.js` |
| Smart compressor | Offline compression across raster and vector formats | `backend/tools/images/image_compressor/engine.py` | `frontend/tools/images/image_compressor/image_compressor.js` |

These components share common patterns:
- Frontend queues selected files, renders thumbnails, and submits multipart form requests.
- Backend routers accept one or many files, return a job ID immediately, then process asynchronously.
- Single-file results are returned directly; multiple-file results are returned as ZIP archives.
- Progress updates are emitted through a background job system.

**Section sources**
- [backend/tools/images/jpg_convertor/engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [backend/tools/images/png_convertor/engine.py](file://backend/tools/images/png_convertor/engine.py)
- [backend/tools/images/svg_convertor/engine.py](file://backend/tools/images/svg_convertor/engine.py)
- [backend/tools/images/webp_convertor/engine.py](file://backend/tools/images/webp_convertor/engine.py)
- [backend/tools/images/image_compressor/engine.py](file://backend/tools/images/image_compressor/engine.py)
- [frontend/tools/images/jpg_convertor/jpg_convertor.js](file://frontend/tools/images/jpg_convertor/jpg_convertor.js)
- [frontend/tools/images/png_convertor/png_convertor.js](file://frontend/tools/images/png_convertor/png_convertor.js)
- [frontend/tools/images/svg_convertor/svg_convertor.js](file://frontend/tools/images/svg_convertor/svg_convertor.js)
- [frontend/tools/images/webp_convertor/webp_convertor.js](file://frontend/tools/images/webp_convertor/webp_convertor.js)
- [frontend/tools/images/image_compressor/image_compressor.js](file://frontend/tools/images/image_compressor/image_compressor.js)

## Architecture Overview
The image tools follow a consistent request-to-result pipeline.

```mermaid
sequenceDiagram
    participant UI as "Frontend Tool UI"
    participant Router as "FastAPI Router"
    participant Job as "Background Job Executor"
    participant Engine as "Format Engine"
    participant Storage as "Job Store"

    UI->>Router: POST files + target format
    Router->>Storage: Create job
    Router->>Job: Submit batch job
    Router-->>UI: {job_id}

    Job->>Storage: set_progress(5%)
    Job->>Engine: Convert or compress file(s)
    Engine-->>Job: Converted bytes or ZIP archive
    Job->>Storage: set_progress(95%)
    Job->>Storage: set_done(result, filename, mime_type)
    Storage-->>UI: Result download via job polling
```

**Diagram sources**
- [backend/tools/images/jpg_convertor/router.py](file://backend/tools/images/jpg_convertor/router.py)
- [backend/tools/images/png_convertor/router.py](file://backend/tools/images/png_convertor/router.py)
- [backend/tools/images/svg_convertor/router.py](file://backend/tools/images/svg_convertor/router.py)
- [backend/tools/images/webp_convertor/router.py](file://backend/tools/images/webp_convertor/router.py)
- [backend/tools/images/image_compressor/router.py](file://backend/tools/images/image_compressor/router.py)

### Request Flow Summary
1. **File selection:** The user selects one or more images in the frontend tool.
2. **Queueing:** Thumbnails are generated and queued locally.
3. **Submission:** A multipart HTTP request is sent to the appropriate backend endpoint.
4. **Immediate acknowledgment:** The router returns a `job_id` with status 202.
5. **Background processing:** A worker converts or compresses each file.
6. **Progress reporting:** Percentage progress is stored and polled by the frontend.
7. **Result delivery:** Single files are downloaded directly; multiple files are downloaded as ZIP archives.

**Section sources**
- [backend/tools/images/jpg_convertor/router.py](file://backend/tools/images/jpg_convertor/router.py)
- [backend/tools/images/png_convertor/router.py](file://backend/tools/images/png_convertor/router.py)
- [backend/tools/images/svg_convertor/router.py](file://backend/tools/images/svg_convertor/router.py)
- [backend/tools/images/webp_convertor/router.py](file://backend/tools/images/webp_convertor/router.py)
- [backend/tools/images/image_compressor/router.py](file://backend/tools/images/image_compressor/router.py)

## Detailed Component Analysis

### JPG Converter
The JPG converter handles raster conversion from JPEG/JPG sources. It supports eight targets:

| Target | Behavior | Notes |
|---|---|---|
| PNG | Lossless-style PNG output optimized for comparable visual detail | Uses estimated source JPEG quality to avoid unnecessary lossless expansion |
| WEBP | Modern web format | Matches source JPEG quality where possible |
| PDF | Embeds image into PDF | Attempts direct embedding when ReportLab is available; otherwise falls back to Pillow |
| BMP | Uncompressed bitmap | Converts non-RGB modes to RGB |
| TIFF | Lossless-compressed TIFF | Uses LZW compression with horizontal differencing predictor |
| ICO | Multi-resolution Windows icon | Uses ImageMagick when available, with Pillow fallback |
| GIF | Palette-quantized GIF | Supports animation frame handling |
| TXT | OCR text extraction | Uses Tesseract OCR |

Key implementation characteristics:
- Source JPEG quality estimation uses Pillow quantization tables to match perceptual quality rather than using a fixed value.
- PDF conversion prefers embedding original JPEG bytes to avoid decode/re-encode bloat.
- ICO conversion tries `magick` first, then falls back to Pillow if ImageMagick is unavailable.
- Batch mode returns a ZIP archive unless explicitly merging into a single PDF.

```mermaid
flowchart TD
    Start(["JPG convert request"]) --> OpenJPG["Open and normalize to RGB"]
    OpenJPG --> Target{"Target format?"}
    Target -->|PNG| ToPNG["Estimate source quality<br/>Save as optimized PNG"]
    Target -->|WEBP| ToWebp["Match source quality<br/>Save as WEBP method=6"]
    Target -->|PDF| ToPdf["Embed original JPEG or render to PDF"]
    Target -->|BMP| ToBmp["Convert to RGB and save BMP"]
    Target -->|TIFF| ToTiff["Save as LZW-compressed TIFF"]
    Target -->|ICO| ToIco["ImageMagick or Pillow ICO"]
    Target -->|GIF| ToGif["Palette quantize and save GIF"]
    Target -->|TXT| ToTxt["Run OCR and return text"]
    ToPNG --> Done(["Return result or ZIP"])
    ToWebp --> Done
    ToPdf --> Done
    ToBmp --> Done
    ToTiff --> Done
    ToIco --> Done
    ToGif --> Done
    ToTxt --> Done
```

**Diagram sources**
- [backend/tools/images/jpg_convertor/engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [backend/tools/images/jpg_convertor/router.py](file://backend/tools/images/jpg_convertor/router.py)

**Section sources**
- [backend/tools/images/jpg_convertor/engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [backend/tools/images/jpg_convertor/router.py](file://backend/tools/images/jpg_convertor/router.py)
- [frontend/tools/images/jpg_convertor/jpg_convertor.js](file://frontend/tools/images/jpg_convertor/jpg_convertor.js)

### PNG Converter
The PNG converter handles raster conversion from PNG sources. It supports seven targets:

| Target | Behavior | Notes |
|---|---|---|
| JPG | JPEG output at quality 95 | Flattens transparency onto a white background |
| WEBP | WEBP output at quality 90 | Preserves RGBA when supported |
| PDF | PDF at 100 DPI | Flattens transparency before embedding |
| BMP | Uncompressed bitmap | Converts to RGB |
| TIFF | LZW-compressed TIFF | Uses predictor 2 for better photographic compression |
| ICO | Multi-resolution icon | ImageMagick primary path, Pillow fallback |
| TXT | OCR text extraction | Uses Tesseract OCR |

Important details:
- Transparency handling is explicit because JPG and PDF do not support alpha channels.
- TIFF output uses lossless LZW compression instead of raw uncompressed data.
- ICO generation attempts external ImageMagick for higher-quality multi-size icons.

**Section sources**
- [backend/tools/images/png_convertor/engine.py](file://backend/tools/images/png_convertor/engine.py)
- [backend/tools/images/png_convertor/router.py](file://backend/tools/images/png_convertor/router.py)
- [frontend/tools/images/png_convertor/png_convertor.js](file://frontend/tools/images/png_convertor/png_convertor.js)

### SVG Converter
The SVG converter handles vector graphics conversion. It supports four targets:

| Target | Behavior | Notes |
|---|---|---|
| PNG | Rasterized PNG at 96 DPI | Uses cairosvg |
| JPG | Rasterized JPG at quality 95 | Flattens transparency onto white |
| WEBP | Rasterized WEBP at quality 90 | Preserves RGBA |
| PDF | Vector/raster PDF | Uses cairosvg SVG-to-PDF rendering |

Additional behavior:
- Cairo DLL discovery is handled on Windows for runtime library availability.
- Multiple SVGs can be merged into a single PDF using PyMuPDF when available.
- Frontend supports drag-to-reorder pages when generating a single PDF from multiple SVGs.

```mermaid
flowchart TD
    Start(["SVG convert request"]) --> RequireCairo["Require cairosvg"]
    RequireCairo --> Target{"Target format?"}
    Target -->|PNG| ToPng["cairosvg.svg2png dpi=96"]
    Target -->|JPG| ToJpg["Rasterize to PNG then save as JPEG"]
    Target -->|WEBP| ToWebp["Rasterize to PNG then save as WEBP"]
    Target -->|PDF| ToPdf["cairosvg.svg2pdf"]
    ToPng --> Done(["Return result or ZIP"])
    ToJpg --> Done
    ToWebp --> Done
    ToPdf --> Done
```

**Diagram sources**
- [backend/tools/images/svg_convertor/engine.py](file://backend/tools/images/svg_convertor/engine.py)
- [backend/tools/images/svg_convertor/router.py](file://backend/tools/images/svg_convertor/router.py)

**Section sources**
- [backend/tools/images/svg_convertor/engine.py](file://backend/tools/images/svg_convertor/engine.py)
- [backend/tools/images/svg_convertor/router.py](file://backend/tools/images/svg_convertor/router.py)
- [frontend/tools/images/svg_convertor/svg_convertor.js](file://frontend/tools/images/svg_convertor/svg_convertor.js)

### WEBP Converter
The WEBP converter handles raster conversion from WEBP sources. It supports seven targets:

| Target | Behavior | Notes |
|---|---|---|
| JPG | Quality 95 JPEG | Flattens RGBA/LA/P modes onto white |
| PNG | Optimized PNG | Uses optimize flag and maximum compression level |
| PDF | 100 DPI PDF | Flattens transparency |
| BMP | Uncompressed bitmap | Converts to RGB |
| TIFF | LZW-compressed TIFF | Uses horizontal differencing predictor |
| ICO | Multi-resolution icon | ImageMagick primary path, Pillow fallback |
| TXT | OCR text extraction | Uses Tesseract OCR |

Notable characteristics:
- TIFF output avoids Pillow’s default uncompressed TIFF by using LZW compression with predictor 2.
- ICO generation mirrors PNG and WEBP converters’ ImageMagick-first strategy.

**Section sources**
- [backend/tools/images/webp_convertor/engine.py](file://backend/tools/images/webp_convertor/engine.py)
- [backend/tools/images/webp_convertor/router.py](file://backend/tools/images/webp_convertor/router.py)
- [frontend/tools/images/webp_convertor/webp_convertor.js](file://frontend/tools/images/webp_convertor/webp_convertor.js)

### Smart Image Compressor
The smart compressor is the most feature-rich image component. It supports offline compression for:

- **Raster formats:** JPG, PNG, WEBP, AVIF, HEIC/HEIF, GIF, BMP, TIFF, ICO, DIB.
- **Vector format:** SVG.
- **Optional modern formats:** AVIF and HEIC/HEIF when optional decoders/plugins are installed.

#### Compression Levels
| Level | Intended Use | Key Behaviors |
|---|---|---|
| Maximum | Aggressive reduction | Lower quality values, smaller color palettes, strict dimension limits, reduced SVG decimal precision |
| High | Strong reduction with good quality | Moderate quality and color settings |
| Medium | Balanced compression | Enables smart PNG comparison, larger max dimensions |
| Low | Original resolution focus | Keeps full dimensions, lossless-style PNG when applicable, higher quality targets |

#### Processing Pipeline
```mermaid
flowchart TD
    Start(["compress_image(data, level)"]) --> CheckSvg{"Is SVG?"}
    CheckSvg -->|Yes| CompressSvg["Remove comments, metadata, editor tags<br/>Reduce coordinate decimals"]
    CheckSvg -->|No| OpenImage["Open with Pillow<br/>Normalize EXIF orientation"]
    OpenImage --> NormalizeFmt["Normalize PIL format to extension key"]
    NormalizeFmt --> ChooseOut["Choose output format:<br/>BMP/ICO preserved,<br/>alpha→PNG,<br/>otherwise same format"]
    ChooseOut --> ScaleDims{"Exceeds preset max dimension?"}
    ScaleDims -->|Yes| Resize["Resize with Lanczos resampling"]
    ScaleDims -->|No| Encode["Encode target format"]
    Resize --> Encode
    Encode --> Format{"Output format?"}
    Format -->|JPEG| SaveJpeg["RGB conversion<br/>Quality, progressive, subsampling"]
    Format -->|PNG| SavePng["Quantize or lossless PNG"]
    Format -->|WEBP| SaveWebp["Quality 6 pass<br/>Animated frames preserved"]
    Format -->|GIF| SaveGif["Palette quantization<br/>Animation preserved"]
    Format -->|TIFF| SaveTiff["LZW compression"]
    Format -->|BMP| SaveBmp["Quantize at high/max levels"]
    Format -->|ICO| SaveIco["ICO save"]
    Format -->|AVIF| SaveAvif["AVIF encoding"]
    Format -->|HEIC| SaveHeic["pillow_heif or JPEG fallback"]
    SaveJpeg --> SizeCheck["Size safety check"]
    SavePng --> SizeCheck
    SaveWebp --> SizeCheck
    SaveGif --> SizeCheck
    SaveTiff --> SizeCheck
    SaveBmp --> SizeCheck
    SaveIco --> SizeCheck
    SaveAvif --> SizeCheck
    SaveHeic --> SizeCheck
    SizeCheck --> End(["Return compressed bytes, extension, MIME type"])
```

**Diagram sources**
- [backend/tools/images/image_compressor/engine.py](file://backend/tools/images/image_compressor/engine.py)

#### Output Format Selection Rules
- BMP and DIB stay as BMP.
- ICO stays as ICO.
- Known raster formats keep their original extension.
- Alpha-containing images fall back to PNG when necessary.
- Unknown or unsupported formats fall back to PNG.

#### Size Safety Guarantee
If the compressed output is larger than the original input and the output format matches the source format, the compressor returns the original data instead of an enlarged file.

#### SVG Minification
For SVG inputs, the compressor removes:
- XML comments.
- DOCTYPE declarations.
- Metadata blocks.
- Editor-specific namespaces such as Inkscape and Sodipodi.
- Redundant whitespace.
- Excessive numeric precision based on the selected level.

#### Animated Image Support
The compressor preserves animation for:
- WEBP animations.
- GIF animations.
- Animated PNG frames.

It also preserves duration and loop metadata when available.

#### Optional Decoders
Optional plugins are registered without failing the main flow:
- `pillow_heif` for HEIC/HEIF/AVIF support.
- `imagequant` for high-quality palette quantization.

If these are missing, the compressor still works but may use fallback strategies such as Pillow quantization or JPEG fallback for HEIC.

**Section sources**
- [backend/tools/images/image_compressor/engine.py](file://backend/tools/images/image_compressor/engine.py)
- [backend/tools/images/image_compressor/router.py](file://backend/tools/images/image_compressor/router.py)
- [frontend/tools/images/image_compressor/image_compressor.js](file://frontend/tools/images/image_compressor/image_compressor.js)

## Dependency Analysis
The image tools have clear separation between frontend routing logic and backend engines.

```mermaid
graph LR
    ImagesJs["images.js"] --> JpgJs["jpg_convertor.js"]
    ImagesJs --> PngJs["png_convertor.js"]
    ImagesJs --> SvgJs["svg_convertor.js"]
    ImagesJs --> WebpJs["webp_convertor.js"]
    ImagesJs --> CmpJs["image_compressor.js"]

    JpgJs --> JpgRouterPy["jpg_convertor/router.py"]
    PngJs --> PngRouterPy["png_convertor/router.py"]
    SvgJs --> SvgRouterPy["svg_convertor/router.py"]
    WebpJs --> WebpRouterPy["webp_convertor/router.py"]
    CmpJs --> CompressRouterPy["image_compressor/router.py"]

    JpgRouterPy --> JpgEnginePy["jpg_convertor/engine.py"]
    PngRouterPy --> PngEnginePy["png_convertor/engine.py"]
    SvgRouterPy --> SvgEnginePy["svg_convertor/engine.py"]
    WebpRouterPy --> WebpEnginePy["webp_convertor/engine.py"]
    CompressRouterPy --> CompressEnginePy["image_compressor/engine.py"]
```

**Diagram sources**
- [frontend/scripts/images.js](file://frontend/scripts/images.js)
- [frontend/tools/images/jpg_convertor/jpg_convertor.js](file://frontend/tools/images/jpg_convertor/jpg_convertor.js)
- [frontend/tools/images/png_convertor/png_convertor.js](file://frontend/tools/images/png_convertor/png_convertor.js)
- [frontend/tools/images/svg_convertor/svg_convertor.js](file://frontend/tools/images/svg_convertor/svg_convertor.js)
- [frontend/tools/images/webp_convertor/webp_convertor.js](file://frontend/tools/images/webp_convertor/webp_convertor.js)
- [frontend/tools/images/image_compressor/image_compressor.js](file://frontend/tools/images/image_compressor/image_compressor.js)
- [backend/tools/images/jpg_convertor/router.py](file://backend/tools/images/jpg_convertor/router.py)
- [backend/tools/images/png_convertor/router.py](file://backend/tools/images/png_convertor/router.py)
- [backend/tools/images/svg_convertor/router.py](file://backend/tools/images/svg_convertor/router.py)
- [backend/tools/images/webp_convertor/router.py](file://backend/tools/images/webp_convertor/router.py)
- [backend/tools/images/image_compressor/router.py](file://backend/tools/images/image_compressor/router.py)
- [backend/tools/images/jpg_convertor/engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [backend/tools/images/png_convertor/engine.py](file://backend/tools/images/png_convertor/engine.py)
- [backend/tools/images/svg_convertor/engine.py](file://backend/tools/images/svg_convertor/engine.py)
- [backend/tools/images/webp_convertor/engine.py](file://backend/tools/images/webp_convertor/engine.py)
- [backend/tools/images/image_compressor/engine.py](file://backend/tools/images/image_compressor/engine.py)

### External Dependencies
| Dependency | Used By | Purpose |
|---|---|---|
| Pillow | All converters and compressor | Image reading, writing, resizing, mode conversion, animation handling |
| pillow_heif | Compressor | HEIC/HEIF/AVIF support |
| imagequant | Compressor and some converters | High-quality palette quantization |
| cairosvg | SVG converter | SVG-to-PNG/JPG/WEBP/PDF rendering |
| ImageMagick | PNG/WEBP converters | Multi-resolution ICO generation |
| ReportLab | JPG converter | Preferred PDF embedding path |
| PyMuPDF | SVG converter | Merging multiple SVG-generated PDFs |
| Tesseract OCR | JPG/PNG/WEBP converters | Text extraction via TXT targets |

**Section sources**
- [backend/tools/images/image_compressor/engine.py](file://backend/tools/images/image_compressor/engine.py)
- [backend/tools/images/jpg_convertor/engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [backend/tools/images/png_convertor/engine.py](file://backend/tools/images/png_convertor/engine.py)
- [backend/tools/images/svg_convertor/engine.py](file://backend/tools/images/svg_convertor/engine.py)
- [backend/tools/images/webp_convertor/engine.py](file://backend/tools/images/webp_convertor/engine.py)

## Performance Considerations
Working with high-resolution images requires balancing memory usage, CPU time, and output size.

### Best Practices
- Prefer the smart compressor for bulk optimization. Its preset levels provide sensible defaults for aggressive, balanced, or quality-focused workflows.
- Use medium or low compression levels when preserving original resolution matters.
- Use maximum or high compression levels when minimizing file size is the priority.
- For web deployment, prefer WEBP or JPEG outputs from the compressor or converters.
- For transparent graphics, preserve PNG or WEBP with alpha rather than forcing JPG.
- For icons, generate ICO through the dedicated converters or let the compressor choose ICO when the source is already an icon.
- For archival or print workflows, prefer TIFF with LZW compression.
- For vector graphics, prefer SVG whenever possible; only rasterize when the target format requires pixels.

### Memory and Large Images
- The compressor adjusts Pillow’s maximum block size based on image dimensions to avoid loading errors on very large images.
- Animated images are iterated frame-by-frame rather than fully decoded unnecessarily.
- Thumbnail generation in the frontend uses low-quality resized previews to reduce UI memory pressure.
- The compressor caps rendered thumbnail cards and processes batches to avoid overwhelming the browser or server.

### Format-Specific Notes
- JPEG conversion flattens alpha and strips bulky metadata to produce clean RGB output.
- PNG quantization compares quantized output against lossless output in smart mode to avoid increasing file size.
- WEBP uses encoder method 6 for improved compression quality.
- TIFF outputs use LZW compression with predictor 2 instead of raw uncompressed data.
- BMP outputs are quantized at aggressive compression levels to reduce file size.
- HEIC fallback writes a high-quality JPEG when HEIC encoding is unavailable.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Issues and Resolutions

| Issue | Likely Cause | Resolution |
|---|---|---|
| Unsupported or damaged image error | Invalid header, truncated file, or unsupported format | Verify the file is a valid image and retry |
| Missing Pillow error | Python dependencies not installed | Install Pillow as required by the backend |
| cairosvg or Cairo library error | SVG renderer not installed or missing native libraries | Install cairosvg and ensure libcairo is available |
| ImageMagick warning during ICO conversion | `magick` command not found | Install ImageMagick or rely on Pillow fallback |
| Empty compression output | Encoder produced no bytes | Check image validity and try a less aggressive compression level |
| HEIC/AVIF not working | Optional decoder plugin missing | Install `pillow_heif` for extended format support |
| PDF merge fails | PyMuPDF not available | Install PyMuPDF for multi-SVG PDF merging |
| OCR TXT output is empty or inaccurate | Image contains little readable text or poor contrast | Improve image clarity and retry TXT conversion |

### Error Handling Patterns
- Converters raise descriptive runtime errors when required libraries are missing.
- The compressor wraps invalid image detection with a clear user-facing message.
- Background jobs store progress, completion, and error states so the frontend can report failures reliably.
- ZIP packaging is used for multiple-file results, reducing repeated network overhead.

**Section sources**
- [backend/tools/images/image_compressor/engine.py](file://backend/tools/images/image_compressor/engine.py)
- [backend/tools/images/jpg_convertor/engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [backend/tools/images/png_convertor/engine.py](file://backend/tools/images/png_convertor/engine.py)
- [backend/tools/images/svg_convertor/engine.py](file://backend/tools/images/svg_convertor/engine.py)
- [backend/tools/images/webp_convertor/engine.py](file://backend/tools/images/webp_convertor/engine.py)

## Conclusion
ToolCEO’s image tools provide a cohesive, offline-capable workflow for converting and optimizing images across major formats. The four format-family converters cover everyday raster and vector transformations, while the smart compressor adds production-grade optimization with preset-driven quality, dimension control, animated-image support, and size safety.

For practical tasks:
- Optimize images for web use by selecting the smart compressor at medium or high levels and targeting WEBP or JPEG.
- Convert between formats while preserving quality by choosing the appropriate converter and avoiding unnecessary alpha stripping.
- Process large collections by leveraging the built-in batch queue, which returns ZIP archives and reports progress for long-running jobs.
- Handle high-resolution images responsibly by using appropriate compression levels, relying on LZW-compressed TIFF for archival work, and avoiding forced downscaling unless needed.