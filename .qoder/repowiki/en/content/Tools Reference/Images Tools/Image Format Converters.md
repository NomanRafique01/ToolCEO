# Image Format Converters

<cite>
**Referenced Files in This Document**
- [backend/tools/images/jpg_convertor/engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [backend/tools/images/png_convertor/engine.py](file://backend/tools/images/png_convertor/engine.py)
- [backend/tools/images/webp_convertor/engine.py](file://backend/tools/images/webp_convertor/engine.py)
- [backend/tools/images/svg_convertor/engine.py](file://backend/tools/images/svg_convertor/engine.py)
- [frontend/tools/images/jpg_convertor/jpg_convertor.js](file://frontend/tools/images/jpg_convertor/jpg_convertor.js)
- [frontend/tools/images/png_convertor/png_convertor.js](file://frontend/tools/images/png_convertor/png_convertor.js)
- [frontend/tools/images/webp_convertor/webp_convertor.js](file://frontend/tools/images/webp_convertor/webp_convertor.js)
- [frontend/tools/images/svg_convertor/svg_convertor.js](file://frontend/tools/images/svg_convertor/svg_convertor.js)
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
This document explains ToolCEO’s image format converters: the JPG Converter, PNG Converter, WebP Converter, and SVG Converter families. It covers supported input/output combinations, quality settings, color space handling, transparency preservation, metadata retention, animation behavior, and performance characteristics. It also documents the shared backend converter architecture and provides practical conversion workflows such as optimizing PNG for the web, batch converting JPG files, and rasterizing SVG icons.

The four converter families are implemented as Python engine modules under `backend/tools/images/<family>/engine.py`, each exposing a public conversion function and a target-format dispatch table. The frontend uses a consistent multi-file queue UI per family, mapping user actions to backend endpoints that perform the actual conversion.

## Project Structure
The relevant image converter code is organized by source format:

- Backend engines:
  - `backend/tools/images/jpg_convertor/engine.py`
  - `backend/tools/images/png_convertor/engine.py`
  - `backend/tools/images/webp_convertor/engine.py`
  - `backend/tools/images/svg_convertor/engine.py`
- Frontend queues:
  - `frontend/tools/images/jpg_convertor/jpg_convertor.js`
  - `frontend/tools/images/png_convertor/png_convertor.js`
  - `frontend/tools/images/webp_convertor/webp_convertor.js`
  - `frontend/tools/images/svg_convertor/svg_convertor.js`

```mermaid
graph TB
    subgraph "Frontend"
        JQ["JPG Queue<br/>jpg_convertor.js"]
        PQ["PNG Queue<br/>png_convertor.js"]
        WQ["WebP Queue<br/>webp_convertor.js"]
        SQ["SVG Queue<br/>svg_convertor.js"]
    end

    subgraph "Backend Engines"
        JE["JPG Engine<br/>engine.py"]
        PE["PNG Engine<br/>engine.py"]
        WE["WebP Engine<br/>engine.py"]
        SE["SVG Engine<br/>engine.py"]
    end

    JQ --> JE
    PQ --> PE
    WQ --> WE
    SQ --> SE
```

**Diagram sources**
- [frontend/tools/images/jpg_convertor/jpg_convertor.js](file://frontend/tools/images/jpg_convertor/jpg_convertor.js)
- [frontend/tools/images/png_convertor/png_convertor.js](file://frontend/tools/images/png_convertor/png_convertor.js)
- [frontend/tools/images/webp_convertor/webp_convertor.js](file://frontend/tools/images/webp_convertor/webp_convertor.js)
- [frontend/tools/images/svg_convertor/svg_convertor.js](file://frontend/tools/images/svg_convertor/svg_convertor.js)
- [backend/tools/images/jpg_convertor/engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [backend/tools/images/png_convertor/engine.py](file://backend/tools/images/png_convertor/engine.py)
- [backend/tools/images/webp_convertor/engine.py](file://backend/tools/images/webp_convertor/engine.py)
- [backend/tools/images/svg_convertor/engine.py](file://backend/tools/images/svg_convertor/engine.py)

**Section sources**
- [backend/tools/images/jpg_convertor/engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [backend/tools/images/png_convertor/engine.py](file://backend/tools/images/png_convertor/engine.py)
- [backend/tools/images/webp_convertor/engine.py](file://backend/tools/images/webp_convertor/engine.py)
- [backend/tools/images/svg_convertor/engine.py](file://backend/tools/images/svg_convertor/engine.py)
- [frontend/tools/images/jpg_convertor/jpg_convertor.js](file://frontend/tools/images/jpg_convertor/jpg_convertor.js)
- [frontend/tools/images/png_convertor/png_convertor.js](file://frontend/tools/images/png_convertor/png_convertor.js)
- [frontend/tools/images/webp_convertor/webp_convertor.js](file://frontend/tools/images/webp_convertor/webp_convertor.js)
- [frontend/tools/images/svg_convertor/svg_convertor.js](file://frontend/tools/images/svg_convertor/svg_convertor.js)

## Core Components
Each converter family follows the same pattern:

- A module-level `MEDIA_TYPES` dictionary maps output format keys to MIME types.
- An internal `_report(job_id, pct)` helper updates SSE progress when a job identifier is provided.
- One or more `_to_<format>` functions implement conversion logic for each supported output.
- A `_DISPATCH` dictionary routes the public conversion entry point to the correct `_to_<format>` function.
- Public functions accept raw file bytes, a target format string, and an optional job ID, returning converted bytes.
- Raster families (JPG, PNG, WebP) provide merge functions that combine multiple images into a single multi-page PDF.
- The SVG family provides a separate `merge_svgs_to_pdf` implementation.

```mermaid
flowchart TD
    Start(["Public convert_<source>(data, target_format, job_id)"]) --> Lookup["_DISPATCH[target]"]
    Lookup -->|Found| CallTarget["Call _to_<target>(data, job_id)"]
    Lookup -->|Missing| RaiseError["Raise ValueError with supported formats"]
    CallTarget --> ReportStart["_report(job_id, start_pct)"]
    ReportStart --> Convert["Convert using Pillow / cairosvg / ImageMagick / Tesseract"]
    Convert --> ReportProgress["_report(job_id, progress_pct)"]
    ReportProgress --> ReturnBytes["Return converted bytes"]
```

**Diagram sources**
- [backend/tools/images/jpg_convertor/engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [backend/tools/images/png_convertor/engine.py](file://backend/tools/images/png_convertor/engine.py)
- [backend/tools/images/webp_convertor/engine.py](file://backend/tools/images/webp_convertor/engine.py)
- [backend/tools/images/svg_convertor/engine.py](file://backend/tools/images/svg_convertor/engine.py)

**Section sources**
- [backend/tools/images/jpg_convertor/engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [backend/tools/images/png_convertor/engine.py](file://backend/tools/images/png_convertor/engine.py)
- [backend/tools/images/webp_convertor/engine.py](file://backend/tools/images/webp_convertor/engine.py)
- [backend/tools/images/svg_convertor/engine.py](file://backend/tools/images/svg_convertor/engine.py)

## Architecture Overview
The shared architecture consists of:

- **Frontend queue module**: Accepts files, builds a thumbnail strip, supports adding more files, optionally reorders pages for PDF merging, and sends conversion requests to the backend.
- **Backend engine module**: Encapsulates format-specific conversion logic, dependency requirements, error handling, and progress reporting.
- **External libraries**:
  - Pillow for raster decoding/encoding.
  - cairosvg for SVG-to-PNG/PDF rendering.
  - ImageMagick for high-quality ICO generation.
  - pytesseract + Tesseract OCR for TXT extraction.
  - reportlab, PyMuPDF, or pypdf for multi-page PDF creation.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend Queue"
    participant BE as "Backend Engine"
    participant Lib as "Pillow / cairosvg / ImageMagick / Tesseract"

    User->>FE: Select image(s)
    FE->>BE: Request conversion(target, job_id)
    BE->>Lib: Decode source image
    Lib-->>BE: In-memory image or text
    BE->>Lib: Encode target format
    Lib-->>BE: Converted bytes
    BE-->>FE: Converted file bytes or ZIP
    FE-->>User: Download result
```

**Diagram sources**
- [frontend/tools/images/jpg_convertor/jpg_convertor.js](file://frontend/tools/images/jpg_convertor/jpg_convertor.js)
- [frontend/tools/images/png_convertor/png_convertor.js](file://frontend/tools/images/png_convertor/png_convertor.js)
- [frontend/tools/images/webp_convertor/webp_convertor.js](file://frontend/tools/images/webp_convertor/webp_convertor.js)
- [frontend/tools/images/svg_convertor/svg_convertor.js](file://frontend/tools/images/svg_convertor/svg_convertor.js)
- [backend/tools/images/jpg_convertor/engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [backend/tools/images/png_convertor/engine.py](file://backend/tools/images/png_convertor/engine.py)
- [backend/tools/images/webp_convertor/engine.py](file://backend/tools/images/webp_convertor/engine.py)
- [backend/tools/images/svg_convertor/engine.py](file://backend/tools/images/svg_convertor/engine.py)

## Detailed Component Analysis

### JPG Converter Family
Supported outputs: BMP, GIF, ICO, PDF, PNG, TIFF, TXT, WebP.

| Output | Quality / Encoding | Color Space Handling | Transparency Behavior | Metadata Notes |
|---|---|---|---|---|
| PNG | Lossless; compression level 9; source JPEG quality is estimated and used to avoid unnecessarily large lossless output | Source opened as RGB; non-RGB converted to RGB before processing | PNG preserves alpha if present in intermediate steps, but JPG source is already flattened to RGB | Uses Pillow encoder; original JPEG bytes are not embedded except through intermediary encoding |
| WebP | Lossy; method 6; quality matches estimated source JPEG quality | Flattened to RGB from JPG source | No alpha; WEBP output is derived from RGB JPG data | Size is tuned to match perceived source quality |
| PDF | Prefer reportlab embedding of original JPEG bytes at natural display size; fallback to Pillow PDF at detected or default DPI | RGB via JPG source | Not applicable | reportlab path embeds original JPEG bytes directly; Pillow fallback reads DPI from JPEG header when available |
| BMP | Uncompressed bitmap | RGB via JPG source | No alpha support in standard BMP usage here | Size equals width × height × 3 bytes |
| TIFF | Lossy JPEG compression inside TIFF at estimated source quality | RGB via JPG source | No alpha preserved | Designed to keep output size close to source JPEG |
| ICO | Multi-resolution 256–16 px; ImageMagick primary path; Pillow fallback produces PNG-in-ICO frames | RGBA in fallback; center-padded square frames | Alpha preserved in ICO frames | Validates ICO magic bytes and frame count |
| GIF | Palette-quantized adaptive palette | Flattened to indexed palette | Animation is not supported by this path | Single-frame GIF generated from current frame |
| TXT | OCR via Tesseract with English language and specific page segmentation mode | Text extracted from pixel data | Not applicable | Requires Tesseract binary and pytesseract package |

Quality and color handling highlights:

- JPG source is opened and normalized to RGB because JPEG may be CMYK or grayscale.
- `_guess_jpg_quality` estimates source JPEG quality from quantization tables and targets similar perceptual quality for PNG, WebP, and TIFF outputs.
- PDF first tries reportlab with original JPEG bytes to preserve exact source quality and avoid decode/re-encode bloat; otherwise it falls back to Pillow with DPI detection.
- ICO generation prefers ImageMagick’s multi-size icon pipeline and validates output integrity.
- GIF uses adaptive palette quantization.
- TXT uses Tesseract OCR with explicit defaults and error messages guiding installation.

Practical workflows:

- Optimize a JPG for the web by converting to WebP at matched source quality.
- Batch-export JPG thumbnails to BMP or TIFF for archival.
- Extract printed text from JPG images using TXT conversion.
- Create multi-page PDFs from several JPG files.

**Section sources**
- [backend/tools/images/jpg_convertor/engine.py:1-571](file://backend/tools/images/jpg_convertor/engine.py#L1-L571)
- [frontend/tools/images/jpg_convertor/jpg_convertor.js:1-200](file://frontend/tools/images/jpg_convertor/jpg_convertor.js#L1-L200)

#### JPG Converter Class Model

```mermaid
classDiagram
    class JpgEngine {
        +convert_jpg(data, target_format, job_id) bytes
        +merge_jpgs_to_pdf(items, job_id) bytes
        -_open_jpg(data) Image
        -_guess_jpg_quality(data) int
        -_to_png(data, job_id) bytes
        -_to_webp(data, job_id) bytes
        -_to_pdf(data, job_id) bytes
        -_to_bmp(data, job_id) bytes
        -_to_tiff(data, job_id) bytes
        -_to_ico(data, job_id) bytes
        -_to_gif(data, job_id) bytes
        -_to_txt(data, job_id) bytes
        -_to_ico_magick(data, job_id, magick) bytes
        -_to_ico_pillow(data, job_id) bytes
    }

    class Dependencies {
        +Pillow
        +pytesseract
        +Tesseract OCR
        +ImageMagick
        +reportlab
    }

    JpgEngine --> Dependencies : "uses"
```

**Diagram sources**
- [backend/tools/images/jpg_convertor/engine.py:1-571](file://backend/tools/images/jpg_convertor/engine.py#L1-L571)

### PNG Converter Family
Supported outputs: BMP, ICO, JPG, PDF, TIFF, TXT, WebP.

| Output | Quality / Encoding | Color Space Handling | Transparency Behavior | Metadata Notes |
|---|---|---|---|---|
| JPG | Lossy JPEG at quality 95 with optimization | RGBA/LA/P converted to white-background composite; other modes converted to RGB | Alpha is lost; transparency is composited onto white | Standard Pillow JPEG encoder |
| WebP | Lossy WebP at quality 90 | Alpha channel preserved where supported by WebP and input | Transparency preserved through RGBA/WebP path | Efficient modern web format |
| PDF | Resolution 100 DPI | RGBA/LA/P composited onto white background; other modes converted to RGB | Transparency not supported in PDF path; flattened to RGB | Pillow PDF writer |
| BMP | Uncompressed bitmap | Non-RGB converted to RGB | Alpha not used in this path | Simple Pillow BMP save |
| TIFF | LZW compression with predictor 2 | Preserves raster data with lossless compression | TIFF can represent alpha, but this path converts non-RGB to RGB before saving | LZW/predictor pair chosen for good photographic compression |
| ICO | Multi-resolution 256–16 px via ImageMagick or Pillow fallback | RGBA frames centered on transparent square backgrounds | Alpha preserved in ICO frames | Validates ICO magic bytes and frame count |
| TXT | OCR via Tesseract English model | Text extracted from raster pixels | Not applicable | Same OCR configuration as JPG TXT |

Notable behaviors:

- PNG opening does not force RGB; alpha is preserved until a target requires flattening.
- JPG output explicitly handles RGBA/LA/P by pasting onto a white background before saving.
- PDF output flattens transparency to RGB before saving at fixed 100 DPI.
- TIFF uses LZW compression rather than uncompressed storage.
- ICO supports both ImageMagick and Pillow fallback paths.

Practical workflows:

- Convert PNG photos to JPG with white-background compositing for maximum compatibility.
- Export PNG assets to WebP for smaller web payloads while retaining transparency.
- Generate multi-resolution ICO icons for Windows applications.
- Merge multiple PNG screenshots into a single multi-page PDF.

**Section sources**
- [backend/tools/images/png_convertor/engine.py:1-431](file://backend/tools/images/png_convertor/engine.py#L1-L431)
- [frontend/tools/images/png_convertor/png_convertor.js:1-200](file://frontend/tools/images/png_convertor/png_convertor.js#L1-L200)

#### PNG Converter Class Model

```mermaid
classDiagram
    class PngEngine {
        +convert_png(data, target_format, job_id) bytes
        +merge_pngs_to_pdf(items, job_id) bytes
        -_open_png(data) Image
        -_to_jpg(data, job_id) bytes
        -_to_webp(data, job_id) bytes
        -_to_pdf(data, job_id) bytes
        -_to_bmp(data, job_id) bytes
        -_to_tiff(data, job_id) bytes
        -_to_ico(data, job_id) bytes
        -_to_txt(data, job_id) bytes
    }

    class Dependencies {
        +Pillow
        +pytesseract
        +Tesseract OCR
        +ImageMagick
        +reportlab
    }

    PngEngine --> Dependencies : "uses"
```

**Diagram sources**
- [backend/tools/images/png_convertor/engine.py:1-431](file://backend/tools/images/png_convertor/engine.py#L1-L431)

### WebP Converter Family
Supported outputs: BMP, ICO, JPG, PDF, PNG, TIFF, TXT.

| Output | Quality / Encoding | Color Space Handling | Transparency Behavior | Metadata Notes |
|---|---|---|---|---|
| JPG | Lossy JPEG at quality 95 | RGBA/LA/P composited onto white background; other modes converted to RGB | Alpha is lost | Compatible raster output |
| PNG | Lossless PNG with optimization and compression level 9 | Alpha preserved where supported by PNG | Transparency retained | Good archival format |
| PDF | Resolution 100 DPI | RGBA/LA/P composited onto white background; other modes converted to RGB | Transparency flattened | Pillow PDF writer |
| BMP | Uncompressed bitmap | Non-RGB converted to RGB | Alpha not used | Simple bitmap output |
| TIFF | LZW compression with predictor 2 | Converts non-RGB to RGB before saving | Can retain alpha depending on encoder, but this path normalizes to RGB | Explicitly documented as fully lossless LZW/predictor pair |
| ICO | Multi-resolution 256–16 px via ImageMagick or Pillow fallback | RGBA frames centered on transparent backgrounds | Alpha preserved in ICO frames | Includes validation and fallback |
| TXT | OCR via Tesseract English model | Text extracted from raster pixels | Not applicable | Same OCR configuration as other families |

Notable behaviors:

- WebP-to-JPG flattens transparency onto white.
- WebP-to-PNG keeps full alpha and optimizes output.
- WebP-to-TIFF uses LZW compression with horizontal-differencing predictor for better size compared to uncompressed TIFF.
- ICO generation mirrors the PNG/JPG families’ approach.

Practical workflows:

- Convert WebP assets to PNG when alpha must be preserved for downstream tools.
- Export WebP screenshots to JPG for legacy systems.
- Produce multi-page PDFs from multiple WebP images.

**Section sources**
- [backend/tools/images/webp_convertor/engine.py:1-434](file://backend/tools/images/webp_convertor/engine.py#L1-L434)
- [frontend/tools/images/webp_convertor/webp_convertor.js:1-200](file://frontend/tools/images/webp_convertor/webp_convertor.js#L1-L200)

#### WebP Converter Class Model

```mermaid
classDiagram
    class WebpEngine {
        +convert_webp(data, target_format, job_id) bytes
        +merge_webps_to_pdf(items, job_id) bytes
        -_open_webp(data) Image
        -_to_jpg(data, job_id) bytes
        -_to_png(data, job_id) bytes
        -_to_pdf(data, job_id) bytes
        -_to_bmp(data, job_id) bytes
        -_to_tiff(data, job_id) bytes
        -_to_ico(data, job_id) bytes
        -_to_txt(data, job_id) bytes
    }

    class Dependencies {
        +Pillow
        +pytesseract
        +Tesseract OCR
        +ImageMagick
        +reportlab
    }

    WebpEngine --> Dependencies : "uses"
```

**Diagram sources**
- [backend/tools/images/webp_convertor/engine.py:1-434](file://backend/tools/images/webp_convertor/engine.py#L1-L434)

### SVG Converter Family
Supported outputs: JPG, PDF, PNG, WebP.

| Output | Quality / Encoding | Color Space Handling | Transparency Behavior | Metadata Notes |
|---|---|---|---|---|
| PNG | Vector-to-raster PNG at 96 DPI via cairosvg | Rasterized RGBA; no additional flattening | Alpha preserved | Best for lossless raster snapshots of vector graphics |
| JPG | CairoSVG renders to PNG first, then saved as JPEG at quality 95 | RGBA/LA/P composited onto white background; other modes converted to RGB | Alpha is lost | Suitable for photographs or complex visuals |
| WebP | CairoSVG renders to PNG first, then converted to WebP at quality 90 with method 6 | Forced to RGBA before WebP save | Alpha preserved | Modern compressed raster output |
| PDF | Vector PDF via cairosvg.svg2pdf | Vector content retained when possible | Vector transparency supported by PDF container | Preferred when preserving scalable vector structure |

Additional behavior:

- On Windows, the engine augments PATH and DLL directories so cairo DLLs can be found.
- `merge_svgs_to_pdf` converts multiple SVGs to individual PDFs and merges them using PyMuPDF, pypdf, or a Pillow fallback.
- PDF merging is designed to keep vector representation where possible, unlike raster-only PDF paths in other families.

Practical workflows:

- Convert SVG icons to PNG for platforms without vector support.
- Export SVG illustrations to WebP for web delivery while keeping transparency.
- Render SVG diagrams to JPG for email or preview systems that reject vector content.
- Combine many SVG assets into one multi-page PDF report.

**Section sources**
- [backend/tools/images/svg_convertor/engine.py:1-270](file://backend/tools/images/svg_convertor/engine.py#L1-L270)
- [frontend/tools/images/svg_convertor/svg_convertor.js:1-200](file://frontend/tools/images/svg_convertor/svg_convertor.js#L1-L200)

#### SVG Converter Class Model

```mermaid
classDiagram
    class SvgEngine {
        +convert_svg(data, target_format, job_id) bytes
        +merge_svgs_to_pdf(items, job_id) bytes
        -_require_cairosvg() cairosvg
        -_require_pillow() Image
        -_to_png(data, job_id) bytes
        -_to_jpg(data, job_id) bytes
        -_to_webp(data, job_id) bytes
        -_to_pdf(data, job_id) bytes
    }

    class Dependencies {
        +cairosvg
        +Pillow
        +PyMuPDF
        +pypdf
    }

    SvgEngine --> Dependencies : "uses"
```

**Diagram sources**
- [backend/tools/images/svg_convertor/engine.py:1-270](file://backend/tools/images/svg_convertor/engine.py#L1-L270)

### Supported Input/Output Matrix

| Source | BMP | GIF | ICO | JPG | PDF | PNG | TIFF | TXT | WebP |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| JPG | Yes | Yes | Yes | N/A | Yes | Yes | Yes | Yes | Yes |
| PNG | Yes | No | Yes | Yes | Yes | N/A | Yes | Yes | Yes |
| WebP | Yes | No | Yes | Yes | Yes | Yes | Yes | Yes | N/A |
| SVG | No | No | No | Yes | Yes | Yes | No | No | Yes |

Notes:

- GIF output is currently only implemented for JPG source.
- TXT output is implemented for raster sources only.
- ICO output is implemented for raster sources only.
- SVG does not produce GIF, BMP, TIFF, or TXT outputs in the current implementation.

**Section sources**
- [backend/tools/images/jpg_convertor/engine.py:1-571](file://backend/tools/images/jpg_convertor/engine.py#L1-L571)
- [backend/tools/images/png_convertor/engine.py:1-431](file://backend/tools/images/png_convertor/engine.py#L1-L431)
- [backend/tools/images/webp_convertor/engine.py:1-434](file://backend/tools/images/webp_convertor/engine.py#L1-L434)
- [backend/tools/images/svg_convertor/engine.py:1-270](file://backend/tools/images/svg_convertor/engine.py#L1-L270)

### Practical Conversion Workflows

#### Workflow 1: Convert PNG to WebP for Web Optimization
Purpose: Reduce web payload size while preserving transparency.

Steps:
1. Open the PNG Converter tool.
2. Drop or select one or more PNG files.
3. Choose the PNG-to-WebP conversion route.
4. Submit the conversion.
5. Receive a single converted file for one input, or a ZIP archive for multiple inputs.

Behavioral details:
- WebP output uses quality 90.
- Alpha channels are preserved.
- The frontend queue supports adding more PNG files and shows a thumbnail strip.

**Section sources**
- [frontend/tools/images/png_convertor/png_convertor.js:1-200](file://frontend/tools/images/png_convertor/png_convertor.js#L1-L200)
- [backend/tools/images/png_convertor/engine.py:1-200](file://backend/tools/images/png_convertor/engine.py#L1-L200)

#### Workflow 2: Batch Convert JPG Files to Multiple Formats
Purpose: Export a set of JPG images into several formats at once.

Steps:
1. Open the JPG Converter tool.
2. Add multiple JPG files to the queue.
3. Repeat the conversion for each desired output format, or use the interface’s per-route buttons.
4. For multiple files, the backend returns a ZIP archive containing all converted files.

Behavioral details:
- JPG-to-WebP uses matched source quality estimation.
- JPG-to-PNG avoids excessively large lossless output by estimating source quality.
- JPG-to-PDF can merge multiple JPGs into one multi-page PDF.

**Section sources**
- [frontend/tools/images/jpg_convertor/jpg_convertor.js:1-200](file://frontend/tools/images/jpg_convertor/jpg_convertor.js#L1-L200)
- [backend/tools/images/jpg_convertor/engine.py:1-571](file://backend/tools/images/jpg_convertor/engine.py#L1-L571)

#### Workflow 3: Transform SVG Icons into Raster Formats
Purpose: Prepare SVG icons for platforms that require raster images.

Steps:
1. Open the SVG Converter tool.
2. Drop or select one or more SVG files.
3. Choose PNG for lossless raster output, WebP for compressed raster with transparency, or JPG for broad compatibility.
4. Submit the conversion.

Behavioral details:
- PNG and WebP preserve alpha after rasterization.
- JPG flattens transparency onto white.
- PDF output retains vector content when possible.

**Section sources**
- [frontend/tools/images/svg_convertor/svg_convertor.js:1-200](file://frontend/tools/images/svg_convertor/svg_convertor.js#L1-L200)
- [backend/tools/images/svg_convertor/engine.py:1-270](file://backend/tools/images/svg_convertor/engine.py#L1-L270)

## Dependency Analysis

```mermaid
graph LR
    JPG["JPG Engine"] --> PIL["Pillow"]
    JPG --> TessOCR["Tesseract OCR"]
    JPG --> Tesseract["Tesseract Binary"]
    JPG --> IM["ImageMagick"]
    JPG --> RL["reportlab"]

    PNG["PNG Engine"] --> PIL
    PNG --> TessOCR
    PNG --> Tesseract
    PNG --> IM
    PNG --> RL

    WebP["WebP Engine"] --> PIL
    WebP --> TessOCR
    WebP --> Tesseract
    WebP --> IM
    WebP --> RL

    SVG["SVG Engine"] --> Cairo["cairosvg"]
    SVG --> PIL
    SVG --> FitZ["PyMuPDF"]
    SVG --> PyPDF["pypdf"]
```

**Diagram sources**
- [backend/tools/images/jpg_convertor/engine.py:1-571](file://backend/tools/images/jpg_convertor/engine.py#L1-L571)
- [backend/tools/images/png_convertor/engine.py:1-431](file://backend/tools/images/png_convertor/engine.py#L1-L431)
- [backend/tools/images/webp_convertor/engine.py:1-434](file://backend/tools/images/webp_convertor/engine.py#L1-L434)
- [backend/tools/images/svg_convertor/engine.py:1-270](file://backend/tools/images/svg_convertor/engine.py#L1-L270)

**Section sources**
- [backend/tools/images/jpg_convertor/engine.py:1-571](file://backend/tools/images/jpg_convertor/engine.py#L1-L571)
- [backend/tools/images/png_convertor/engine.py:1-431](file://backend/tools/images/png_convertor/engine.py#L1-L431)
- [backend/tools/images/webp_convertor/engine.py:1-434](file://backend/tools/images/webp_convertor/engine.py#L1-L434)
- [backend/tools/images/svg_convertor/engine.py:1-270](file://backend/tools/images/svg_convertor/engine.py#L1-L270)

## Performance Considerations

- JPEG source quality estimation reduces unnecessary PNG expansion and aligns WebP/TIFF sizes with perceived source quality.
- JPG-to-PDF prefers embedding original JPEG bytes through reportlab to avoid decode-and-re-encode bloat.
- WebP uses method 6 for higher-quality encoding passes, which can be slower but yields smaller files.
- TIFF outputs in PNG and WebP families use LZW compression with predictor 2 instead of uncompressed storage.
- ICO generation creates seven standard resolutions; ImageMagick is preferred for robust multi-frame icons, while the Pillow fallback processes scaled frames and may be slower for very large inputs.
- Tesseract OCR is computationally expensive and depends on external binary availability.
- SVG-to-PDF retains vector data and avoids rasterization unless merging falls back to raster-based methods.
- Frontend thumbnail generation uses low-quality canvas previews to improve responsiveness during file selection.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

Common issues and their causes:

- Missing Pillow:
  - Symptoms: RuntimeError indicating Pillow is not installed.
  - Cause: Required Python package is absent.
  - Resolution: Install Pillow.

- Missing cairosvg or Cairo library:
  - Symptoms: RuntimeError from SVG engine about missing cairosvg or unable to load libcairo.
  - Cause: cairosvg package missing or native Cairo DLLs unavailable, especially on Windows.
  - Resolution: Install cairosvg and ensure Cairo runtime DLLs are discoverable; the SVG engine attempts to augment PATH and DLL directories on Windows.

- Missing ImageMagick:
  - Symptoms: Warning that ImageMagick is not found; ICO conversion falls back to Pillow.
  - Cause: External `magick` command not available.
  - Resolution: Install ImageMagick for best-quality multi-resolution ICO generation.

- Missing Tesseract OCR:
  - Symptoms: RuntimeError mentioning pytesseract or Tesseract when converting to TXT.
  - Cause: pytesseract or Tesseract binary not installed/configured.
  - Resolution: Install pytesseract and Tesseract; the engine points to the common Windows Tesseract path when present.

- Invalid ICO output:
  - Symptoms: RuntimeError about invalid ICO magic bytes or zero frames.
  - Cause: ImageMagick returned malformed output.
  - Resolution: Verify ImageMagick installation and source image validity.

- Unsupported target format:
  - Symptoms: ValueError listing supported formats.
  - Cause: Target format not present in the engine’s `_DISPATCH`.
  - Resolution: Use one of the documented outputs for the source family.

- Multi-page PDF merge failures:
  - Symptoms: Errors during SVG or raster PDF merging.
  - Cause: Missing PyMuPDF, pypdf, or reportlab; or unsupported source content.
  - Resolution: Install preferred PDF library; verify that inputs are valid images or SVGs.

**Section sources**
- [backend/tools/images/jpg_convertor/engine.py:1-571](file://backend/tools/images/jpg_convertor/engine.py#L1-L571)
- [backend/tools/images/png_convertor/engine.py:1-431](file://backend/tools/images/png_convertor/engine.py#L1-L431)
- [backend/tools/images/webp_convertor/engine.py:1-434](file://backend/tools/images/webp_convertor/engine.py#L1-L434)
- [backend/tools/images/svg_convertor/engine.py:1-270](file://backend/tools/images/svg_convertor/engine.py#L1-L270)

## Conclusion
ToolCEO’s image converters share a clean, extensible architecture: a frontend queue module per source format, and a backend engine module per source family with a dispatch table of target conversions. JPG, PNG, and WebP engines focus on raster transformations with optional OCR, ICO generation, and PDF merging. The SVG engine specializes in vector-aware conversion and PDF generation. Quality handling is format-aware: JPG source quality estimation improves PNG and WebP outputs, WebP and TIFF encoders use sensible compression strategies, and ICO generation prioritizes multi-resolution compatibility. When extending the system, new output formats should follow the existing `_to_<format>` pattern, update `MEDIA_TYPES`, extend `_DISPATCH`, and add corresponding frontend routing and queue behavior.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Shared Converter Extension Pattern

To add a new output format:

1. Implement `_to_<new_format>(data, job_id)` in the appropriate engine module.
2. Add the format key and MIME type to `MEDIA_TYPES`.
3. Register the function in `_DISPATCH`.
4. Update the frontend queue’s route mapping if the format is exposed through the UI.
5. Test color space handling, transparency expectations, and multi-file behavior.

```mermaid
flowchart TD
    Define["Define _to_new_format"] --> MediaType["Add MEDIA_TYPES entry"]
    MediaType --> Dispatch["Register in _DISPATCH"]
    Dispatch --> FrontendRoute["Add frontend route mapping"]
    FrontendRoute --> Test["Test color space, alpha, quality, and batch behavior"]
```

[No sources needed since this diagram shows conceptual workflow, not actual code structure]