# Images Tools

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [main_backend.py](file://backend/main_backend.py)
- [jpg_convertor/engine.py](file://backend/tools/images/jpg_convertor/engine.py)
- [jpg_convertor/router.py](file://backend/tools/images/jpg_convertor/router.py)
- [png_convertor/engine.py](file://backend/tools/images/png_convertor/engine.py)
- [png_convertor/router.py](file://backend/tools/images/png_convertor/router.py)
- [webp_convertor/engine.py](file://backend/tools/images/webp_convertor/engine.py)
- [webp_convertor/router.py](file://backend/tools/images/webp_convertor/router.py)
- [svg_convertor/engine.py](file://backend/tools/images/svg_convertor/engine.py)
- [svg_convertor/router.py](file://backend/tools/images/svg_convertor/router.py)
- [image_compressor/engine.py](file://backend/tools/images/image_compressor/engine.py)
- [image_compressor/router.py](file://backend/tools/images/image_compressor/router.py)
- [image_preview.js](file://frontend/tools/images/image_preview.js)
- [jpg_convertor.js](file://frontend/tools/images/jpg_convertor/jpg_convertor.js)
- [png_convertor.js](file://frontend/tools/images/png_convertor/png_convertor.js)
- [svg_convertor.js](file://frontend/tools/images/svg_convertor/svg_convertor.js)
- [image_compressor.js](file://frontend/tools/images/image_compressor/image_compressor.js)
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
ToolCEO’s image tooling is designed around two complementary goals:

- **Format conversion:** Convert between raster formats (JPG, PNG, WebP, BMP, TIFF, ICO, GIF) and vector format SVG, including specialized targets such as PDF, plain text OCR, and multi-resolution icons.
- **Smart compression:** Compress raster and vector images offline with configurable quality presets, dimension scaling, color quantization, and animation handling.

All processing runs locally through a FastAPI backend served by an Electron-hosted frontend. There are no network uploads for conversion; the default local API server listens on `127.0.0.1:8765`. The documentation here focuses on the seven image conversion engines and the smart image compressor.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)
- [main_backend.py:44-68](file://backend/main_backend.py#L44-L68)

## Project Structure
The image tools follow a consistent split between frontend UI logic and backend processing:

```mermaid
graph TB
    FE_DropZone["Frontend Drop Zone<br/>and Image Preview"] --> FE_JPG["JPG Converter Frontend"]
    FE_DropZone --> FE_PNG["PNG Converter Frontend"]
    FE_DropZone --> FE_WEBP["WebP Converter Frontend"]
    FE_DropZone --> FE_SVG["SVG Converter Frontend"]
    FE_DropZone --> FE_Compressor["Image Compressor Frontend"]

    FE_JPG --> BE_JPG_Router["Backend JPG Router"]
    FE_PNG --> BE_PNG_Router["Backend PNG Router"]
    FE_WEBP --> BE_WEBP_Router["Backend WebP Router"]
    FE_SVG --> BE_SVG_Router["Backend SVG Router"]
    FE_Compressor --> BE_Compressor_Router["Backend Compressor Router"]

    BE_JPG_Router --> BE_JPG_Engine["JPG Engine"]
    BE_PNG_Router --> BE_PNG_Engine["PNG Engine"]
    BE_WEBP_Router --> BE_WEBP_Engine["WebP Engine"]
    BE_SVG_Router --> BE_SVG_Engine["SVG Engine"]
    BE_Compressor_Router --> BE_Compressor_Engine["Compressor Engine"]

    BE_JPG_Engine --> Pillow["Pillow / libimagequant"]
    BE_PNG_Engine --> Pillow
    BE_WEBP_Engine --> Pillow
    BE_SVG_Engine --> CairoSVG["CairoSVG"]
    BE_SVG_Engine --> Pillow
    BE_Compressor_Engine --> Pillow
    BE_Compressor_Engine --> OptionalDecoders["Optional HEIC/AVIF Decoders"]
```

**Diagram sources**
- [image_preview.js:1-192](file://frontend/tools/images/image_preview.js#L1-L192)
- [jpg_convertor.js:1-200](file://frontend/tools/images/jpg_convertor/jpg_convertor.js#L1-L200)
- [png_convertor.js:1-200](file://frontend/tools/images/png_convertor/png_convertor.js#L1-L200)
- [svg_convertor.js:1-200](file://frontend/tools/images/svg_convertor/svg_convertor.js#L1-L200)
- [image_compressor.js:1-200](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L200)
- [jpg_convertor/router.py:1-196](file://backend/tools/images/jpg_convertor/router.py#L1-L196)
- [png_convertor/router.py:1-185](file://backend/tools/images/png_convertor/router.py#L1-L185)
- [webp_convertor/router.py:1-185](file://backend/tools/images/webp_convertor/router.py#L1-L185)
- [svg_convertor/router.py:1-157](file://backend/tools/images/svg_convertor/router.py#L1-L157)
- [image_compressor/router.py:1-143](file://backend/tools/images/image_compressor/router.py#L1-L143)

Key organizational patterns:

| Layer | Responsibility | Examples |
|---|---|---|
| Frontend preview | Validates accepted image extensions, creates thumbnails, shows metadata | [image_preview.js](file://frontend/tools/images/image_preview.js) |
| Per-tool frontend queue | Builds file queues, renders thumbnail strips, calls backend APIs | [jpg_convertor.js](file://frontend/tools/images/jpg_convertor/jpg_convertor.js), [png_convertor.js](file://frontend/tools/images/png_convertor/png_convertor.js), [svg_convertor.js](file://frontend/tools/images/svg_convertor/svg_convertor.js), [image_compressor.js](file://frontend/tools/images/image_compressor/image_compressor.js) |
| Backend router | Parses multipart form data, enqueues batch jobs, returns job IDs | `*_router.py` files under `backend/tools/images/*` |
| Backend engine | Performs format-specific decoding, conversion, optimization, and merging | `*_engine.py` files under `backend/tools/images/*` |
| Job executor | Runs conversions asynchronously and reports progress | Shared through `job_executor`, `jobs` |

**Section sources**
- [image_preview.js:1-192](file://frontend/tools/images/image_preview.js#L1-L192)
- [jpg_convertor/router.py:1-196](file://backend/tools/images/jpg_convertor/router.py#L1-L196)
- [png_convertor/router.py:1-185](file://backend/tools/images/png_convertor/router.py#L1-L185)
- [webp_convertor/router.py:1-185](file://backend/tools/images/webp_convertor/router.py#L1-L185)
- [svg_convertor/router.py:1-157](file://backend/tools/images/svg_convertor/router.py#L1-L157)
- [image_compressor/router.py:1-143](file://backend/tools/images/image_compressor/router.py#L1-L143)

## Core Components
ToolCEO provides five major image-processing components:

| Component | Input Formats | Output Formats | Primary Engine | Special Behavior |
|---|---|---|---|---|
| JPG converter | JPG/JPEG | PNG, WebP, PDF, BMP, TIFF, ICO, GIF, TXT | Pillow, ReportLab, Tesseract | Estimates source JPEG quality; embeds original JPEG bytes into PDF when possible |
| PNG converter | PNG | JPG, WebP, PDF, BMP, TIFF, ICO, TXT | Pillow, ImageMagick fallback, Tesseract | Flattens transparency onto white background for lossy targets |
| WebP converter | WebP | JPG, PNG, PDF, BMP, TIFF, ICO, TXT | Pillow, ImageMagick fallback, Tesseract | Uses LZW-compressed TIFF output |
| SVG converter | SVG | PNG, JPG, WebP, PDF | CairoSVG, Pillow, optional PyMuPDF/pypdf | Renders at 96 DPI; preserves RGBA for WebP |
| Smart image compressor | Raster + SVG | Format-preserving optimized output | Pillow, optional HEIC/AVIF decoders, optional imagequant | Presets control quality, dimensions, colors, and vector precision |

These components share common routing behavior:

- Single-file requests return the converted file directly.
- Multi-file requests return a ZIP archive.
- Image-to-PDF endpoints support a “single” merge mode that combines multiple pages into one document.
- Progress updates are reported through a background job system rather than blocking HTTP responses.

**Section sources**
- [jpg_convertor/engine.py:1-120](file://backend/tools/images/jpg_convertor/engine.py#L1-L120)
- [png_convertor/engine.py:1-120](file://backend/tools/images/png_convertor/engine.py#L1-L120)
- [webp_convertor/engine.py:1-120](file://backend/tools/images/webp_convertor/engine.py#L1-L120)
- [svg_convertor/engine.py:1-120](file://backend/tools/images/svg_convertor/engine.py#L1-L120)
- [image_compressor/engine.py:1-120](file://backend/tools/images/image_compressor/engine.py#L1-L120)

## Architecture Overview
The end-to-end flow from user input to compressed or converted output is asynchronous:

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend Tool Script"
    participant FEPreview as "Image Preview Module"
    participant API as "FastAPI Router"
    participant Jobs as "Job Store"
    participant Worker as "Background Worker"
    participant Engine as "Conversion Engine"

    User->>FEPreview: Drop or select image file
    FEPreview->>FEPreview: Validate extension and create local preview
    User->>FE: Click Convert or Compress
    FE->>API: POST multipart form with files and options
    API->>Jobs: Create job and enqueue worker task
    API-->>FE: Return job_id (HTTP 202)
    FE->>API: Poll or subscribe to job progress
    Worker->>Engine: Call convert_* or compress_image
    Engine->>Engine: Decode, transform, optimize
    Worker->>Jobs: Update progress percentage
    Worker->>Jobs: Set completed result and filename
    API-->>FE: Final job status with download data
    FE->>FE: Show download link or saved file
```

**Diagram sources**
- [image_preview.js:120-192](file://frontend/tools/images/image_preview.js#L120-L192)
- [jpg_convertor.js:1-200](file://frontend/tools/images/jpg_convertor/jpg_convertor.js#L1-L200)
- [png_convertor.js:1-200](file://frontend/tools/images/png_convertor/png_convertor.js#L1-L200)
- [svg_convertor.js:1-200](file://frontend/tools/images/svg_convertor/svg_convertor.js#L1-L200)
- [image_compressor.js:1-200](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L200)
- [jpg_convertor/router.py:45-120](file://backend/tools/images/jpg_convertor/router.py#L45-L120)
- [image_compressor/router.py:60-143](file://backend/tools/images/image_compressor/router.py#L60-L143)

## Detailed Component Analysis

### JPG Format Converter

#### Supported Conversions
The JPG converter accepts JPG/JPEG files and supports these outputs:

| Target | Quality / Settings | Color Space Handling | Metadata Notes |
|---|---|---|---|
| PNG | Lossless PNG encoding after matching source JPEG quality through an intermediate JPEG step | Source opened as RGB; CMYK/L converted to RGB | Not explicitly preserved through re-encode path |
| WebP | Quality estimated from source JPEG quantization tables; encoder method 6 | Source opened as RGB | No explicit metadata preservation |
| PDF | Embeds original JPEG bytes when ReportLab is available; otherwise uses Pillow PDF writer at source DPI | Original JPEG bytes embedded or source DPI used | Best fidelity because original JPEG data is embedded when possible |
| BMP | Uncompressed bitmap | Converted to RGB | No special metadata handling |
| TIFF | JPEG-compressed TIFF using estimated source quality | RGB source | Uses JPEG compression inside TIFF rather than LZW to keep size close to original |
| ICO | Multi-resolution Windows icon at 256×256 down to 16×16 | RGBA canvas centered with transparent padding | Generated via ImageMagick primary path or Pillow fallback |
| GIF | Palette-quantized using adaptive palette | Converted to indexed palette mode | Animation not supported for single-frame JPG source |
| TXT | English OCR using Tesseract | Text extraction only | Requires Tesseract installation |

#### Quality Strategy
The JPG converter estimates the source JPEG quality by inspecting Pillow’s quantization table mean. It then maps that value to a target quality number. For WebP, it uses that estimated quality plus encoder method 6 for smaller output. For PDF, it prefers embedding the original JPEG bytes so the resulting PDF stays close to the original file size without decode-reencode bloat.

```mermaid
flowchart TD
    Start(["JPG Conversion Entry"]) --> OpenJPG["Open JPG as Pillow Image"]
    OpenJPG --> ModeCheck{"Mode is RGB?"}
    ModeCheck -->|No| ToRGB["Convert to RGB"]
    ModeCheck -->|Yes| EstimateQuality["Estimate Source JPEG Quality"]
    ToRGB --> EstimateQuality
    EstimateQuality --> Target{"Target Format"}
    Target -->|PNG| MidJPEG["Re-encode as JPEG at matched quality<br/>then save as PNG"]
    Target -->|WebP| SaveWebP["Save WEBP with estimated quality and method 6"]
    Target -->|PDF| EmbedPDF["Embed original JPEG bytes into PDF"]
    Target -->|TIFF| SaveTIFF["Save TIFF with JPEG compression and source quality"]
    Target -->|ICO| MakeICO["Create multi-resolution ICO frames"]
    Target -->|GIF| QuantizeGIF["Adaptive palette quantization"]
    Target -->|TXT| OCR["Run Tesseract OCR"]
    MidJPEG --> End(["Return Converted Bytes"])
    SaveWebP --> End
    EmbedPDF --> End
    SaveTIFF --> End
    MakeICO --> End
    QuantizeGIF --> End
    OCR --> End
```

**Diagram sources**
- [jpg_convertor/engine.py:55-120](file://backend/tools/images/jpg_convertor/engine.py#L55-L120)
- [jpg_convertor/engine.py:120-200](file://backend/tools/images/jpg_convertor/engine.py#L120-L200)
- [jpg_convertor/engine.py:201-350](file://backend/tools/images/jpg_convertor/engine.py#L201-L350)
- [jpg_convertor/engine.py:350-571](file://backend/tools/images/jpg_convertor/engine.py#L350-L571)

#### Batch Processing
The JPG router accepts one or many files:

- One file → direct response with converted bytes.
- Two or more files → ZIP archive containing each converted file.
- Multiple files targeting PDF with `pdf_mode=single` → merged multi-page PDF instead of individual files.

**Section sources**
- [jpg_convertor/engine.py:1-120](file://backend/tools/images/jpg_convertor/engine.py#L1-L120)
- [jpg_convertor/engine.py:201-571](file://backend/tools/images/jpg_convertor/engine.py#L201-L571)
- [jpg_convertor/router.py:1-196](file://backend/tools/images/jpg_convertor/router.py#L1-L196)

#### Practical Example: Convert PNG to WebP for Web Optimization
Although this section describes a PNG-to-WebP workflow, the same pattern applies to any supported conversion:

1. Select the PNG WebP conversion tool.
2. Drop one or more PNG files into the drop zone.
3. The frontend builds thumbnail cards and sends a multipart request to `/api/png/to-webp/convert`.
4. The backend returns a job ID.
5. The frontend polls or subscribes to job progress.
6. On completion, the frontend offers a download of the WebP file or ZIP archive.

For web optimization, WebP generally produces smaller files than PNG while supporting alpha transparency. The PNG-to-WebP pipeline uses Pillow’s WebP encoder at quality 90.

**Section sources**
- [png_convertor/router.py:1-185](file://backend/tools/images/png_convertor/router.py#L1-L185)
- [png_convertor/engine.py:1-120](file://backend/tools/images/png_convertor/engine.py#L1-L120)
- [png_convertor.js:1-200](file://frontend/tools/images/png_convertor/png_convertor.js#L1-L200)

### PNG Format Converter

#### Supported Conversions
The PNG converter accepts PNG files and supports:

| Target | Quality / Settings | Transparency Handling |
|---|---|---|
| JPG | JPEG quality 95 | Alpha flattened onto white background |
| WebP | WebP quality 90 | RGBA preserved where supported |
| PDF | Resolution 100 DPI | Flattened onto white background |
| BMP | Uncompressed BMP | Converted to RGB |
| TIFF | LZW compression with horizontal-differencing predictor | Mode normalized before saving |
| ICO | Multi-resolution ICO via ImageMagick or Pillow fallback | RGBA frames centered with transparent padding |
| TXT | English OCR | Text extraction only |

#### Color Space and Transparency
PNG commonly carries an alpha channel. Because JPG and PDF do not support alpha, the PNG converter converts RGBA/LA/P modes to RGB by pasting the image onto a white background. This prevents invisible pixels from becoming black or unexpected colors in lossy or non-alpha-aware formats.

#### ICO Generation
The ICO path prefers ImageMagick’s multi-resolution icon generation. If ImageMagick is unavailable, it falls back to a pure-Pillow implementation that creates up to seven standard sizes and manually assembles a valid ICO container.

**Section sources**
- [png_convertor/engine.py:1-200](file://backend/tools/images/png_convertor/engine.py#L1-L200)
- [png_convertor/engine.py:201-431](file://backend/tools/images/png_convertor/engine.py#L201-L431)
- [png_convertor/router.py:1-185](file://backend/tools/images/png_convertor/router.py#L1-L185)

### WebP Format Converter

#### Supported Conversions
The WebP converter accepts WebP files and supports:

| Target | Quality / Settings | Notes |
|---|---|---|
| JPG | JPEG quality 95 | Flattens alpha onto white background |
| PNG | Optimized PNG with maximum deflate compression | Good for preserving transparency |
| PDF | Resolution 100 DPI | Flattens alpha onto white background |
| BMP | Uncompressed BMP | Converts to RGB |
| TIFF | LZW compression with predictor 2 | Fully lossless and better compressed than uncompressed TIFF |
| ICO | Multi-resolution ICO via ImageMagick or Pillow fallback | Same behavior as PNG/ICO paths |
| TXT | English OCR | Text extraction only |

#### TIFF Compression Choice
The WebP converter explicitly uses LZW compression with a horizontal-differencing predictor rather than leaving TIFF uncompressed. This reduces file size significantly compared to the default Pillow behavior while remaining widely compatible.

**Section sources**
- [webp_convertor/engine.py:1-200](file://backend/tools/images/webp_convertor/engine.py#L1-L200)
- [webp_convertor/engine.py:201-434](file://backend/tools/images/webp_convertor/engine.py#L201-L434)
- [webp_convertor/router.py:1-185](file://backend/tools/images/webp_convertor/router.py#L1-L185)

### SVG Format Converter

#### Supported Conversions
The SVG converter accepts vector SVG files and supports:

| Target | Rendering / Quality | Transparency Handling |
|---|---|---|
| PNG | CairoSVG rasterization at 96 DPI | Supports RGBA raster output |
| JPG | CairoSVG to PNG then Pillow JPEG at quality 95 | Flattens alpha onto white background |
| WebP | CairoSVG to PNG then Pillow WebP at quality 90, method 6 | Explicitly converted to RGBA to preserve transparency |
| PDF | Vector PDF via CairoSVG | Preserves vector structure when possible |

#### Vector vs Raster Behavior
Unlike the other converters, SVG does not start as pixel data. CairoSVG first renders the vector graphics to PNG, then Pillow encodes the raster result into the target format. This means:

- Output resolution depends on CairoSVG’s rendering DPI.
- Transparency is preserved for PNG and WebP but must be flattened for JPG.
- SVG-to-PDF can remain vector when using CairoSVG’s PDF renderer.
- Animation and advanced SVG features depend on CairoSVG’s rendering capabilities.

#### Multi-SVG PDF Merging
When multiple SVGs are converted to PDF in single mode, the engine tries:

1. PyMuPDF (`fitz`) if available.
2. pypdf next.
3. Pillow fallback by converting each SVG to PNG, then merging into a multi-page PDF.

This layered approach maximizes compatibility across environments.

**Section sources**
- [svg_convertor/engine.py:1-200](file://backend/tools/images/svg_convertor/engine.py#L1-L200)
- [svg_convertor/engine.py:201-270](file://backend/tools/images/svg_convertor/engine.py#L201-L270)
- [svg_convertor/router.py:1-157](file://backend/tools/images/svg_convertor/router.py#L1-L157)

#### Practical Example: Batch Convert SVG Icons to Multiple Sizes
While the SVG converter itself does not expose a per-size parameter, the ICO generation path demonstrates how multi-resolution outputs are produced:

- ImageMagick generates standard icon sizes: 256, 128, 64, 48, 32, 24, 16.
- The Pillow fallback generates proportional frames centered in square canvases.
- For true multi-size SVG export beyond ICO, users can run the same SVG through separate PNG/WebP conversions with different target sizes in their own workflow, or use the ICO output for platform-native icon sets.

In practice, the most useful multi-size workflow for icons is:

1. Use the SVG-to-ICO converter to generate standard Windows icon sizes.
2. Use the SVG-to-PNG or SVG-to-WebP converter for fixed-resolution web assets.
3. Run the smart image compressor afterward if further size reduction is needed.

**Section sources**
- [jpg_convertor/engine.py:250-350](file://backend/tools/images/jpg_convertor/engine.py#L250-L350)
- [png_convertor/engine.py:201-320](file://backend/tools/images/png_convertor/engine.py#L201-L320)
- [webp_convertor/engine.py:201-320](file://backend/tools/images/webp_convertor/engine.py#L201-L320)
- [svg_convertor/engine.py:1-120](file://backend/tools/images/svg_convertor/engine.py#L1-L120)

### Smart Image Compressor

#### Supported Inputs and Outputs
The compressor accepts:

- Raster formats: JPG, PNG, WebP, AVIF, HEIC/HEIF, GIF, BMP, TIFF, ICO.
- Vector format: SVG.

It attempts to preserve the input format where meaningful and falls back to PNG for unsupported or ambiguous cases.

#### Compression Levels
The compressor exposes four presets:

| Level | JPG Quality | Max Dimension | PNG Colors | PNG Smart | WebP Quality | AVIF Quality | HEIC Quality | GIF Colors | SVG Decimal Precision |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Maximum | 52 | 2048 | 128 | False | 52 | 45 | 50 | 128 | 1 |
| High | 65 | 2560 | 256 | False | 68 | 55 | 62 | 192 | 2 |
| Medium | 76 | 3840 | 256 | True | 78 | 68 | 72 | 256 | 2 |
| Low | 86 | None | None (lossless) | True | 88 | 80 | 84 | 256 | None |

“Max dimension” controls whether oversized images are resized proportionally before compression. “PNG smart” compares quantized output against lossless PNG and keeps the smaller result.

#### Optimization Algorithms

| Format Family | Algorithm | Details |
|---|---|---|
| SVG | Text minification | Removes comments, XML declarations, DOCTYPE, metadata, editor tags, redundant attributes, extra whitespace, and optionally reduces numeric precision |
| PNG | Adaptive color quantization | Uses libimagequant/TinyPNG-style quantization when available, falling back to Pillow’s median-cut or fast octree quantizer; final output uses maximum DEFLATE compression |
| JPG | Lossy JPEG encoding | Uses configured quality, progressive scan, optimized Huffman tables, and 4:2:0 subsampling |
| WebP | Lossy WebP encoding | Uses configured quality and encoder method 6 |
| GIF | Palette quantization | Uses imagequant or Pillow quantizer with dithering for animated and static GIFs |
| TIFF | LZW compression | Uses horizontal-differencing predictor for good photographic compression |
| BMP | Optional quantization | At higher compression levels, BMPs are quantized to reduce size |
| ICO | Direct save | Uses Pillow’s ICO encoder |
| AVIF | Modern codec encoding | Uses configured AVIF quality |
| HEIC | HEIF encoding | Uses pillow-heif when available; falls back to high-quality JPEG otherwise |

#### Quality vs File Size Trade-offs
- **Maximum:** Strongest compression, lower quality, smaller dimensions, fewer colors. Suitable for archival or bandwidth-constrained scenarios.
- **High:** Recommended balance. Significant size reduction while retaining strong visual quality.
- **Medium:** Balanced for high-resolution screens with smarter PNG decisions and larger max dimensions.
- **Low:** Preserves original resolution and uses lossless or near-lossless strategies for PNG; lighter changes elsewhere.

```mermaid
flowchart TD
    Start(["Compress Image"]) --> Detect{"Is SVG?"}
    Detect -->|Yes| MinifySVG["Minify SVG text<br/>Remove metadata and editor bloat<br/>Optionally reduce numeric precision"]
    Detect -->|No| OpenImage["Open image with Pillow<br/>Normalize EXIF orientation"]
    OpenImage --> Scale{"Exceeds max dimension?"}
    Scale -->|Yes| Resize["Resize proportionally with Lanczos"]
    Scale -->|No| ChooseFmt["Choose output format"]
    Resize --> ChooseFmt
    ChooseFmt --> FmtJPG{"JPEG?"}
    FmtJPG -->|Yes| EncodeJPG["Encode JPEG with quality,<br/>progressive, subsampling"]
    FmtJPG -->|No| FmtPNG{"PNG?"}
    FmtPNG -->|Yes| EncodePNG["Quantize or lossless PNG<br/>with maximum deflate"]
    FmtPNG -->|No| FmtWebP{"WebP?"}
    FmtWebP -->|Yes| EncodeWebP["Encode WebP with quality and method 6"]
    FmtWebP -->|No| OtherFormats["GIF / TIFF / BMP / ICO / AVIF / HEIC"]
    OtherFormats --> SafetyCheck{"Compressed larger than original<br/>and format unchanged?"}
    EncodeJPG --> SafetyCheck
    EncodePNG --> SafetyCheck
    EncodeWebP --> SafetyCheck
    SafetyCheck -->|Yes| KeepOriginal["Keep original bytes"]
    SafetyCheck -->|No| ReturnOutput["Return compressed bytes"]
    MinifySVG --> ReturnOutput
```

**Diagram sources**
- [image_compressor/engine.py:120-220](file://backend/tools/images/image_compressor/engine.py#L120-L220)
- [image_compressor/engine.py:220-532](file://backend/tools/images/image_compressor/engine.py#L220-L532)

#### Batch Processing Capabilities
The compressor supports:

- One file → compressed output with `_compressed` suffix.
- Multiple files → ZIP archive named `compressed_images.zip`.
- Background job execution with progress reporting.
- Optional `max_dimension` override passed from the frontend.

**Section sources**
- [image_compressor/engine.py:1-220](file://backend/tools/images/image_compressor/engine.py#L1-L220)
- [image_compressor/engine.py:220-532](file://backend/tools/images/image_compressor/engine.py#L220-L532)
- [image_compressor/router.py:1-143](file://backend/tools/images/image_compressor/router.py#L1-L143)

#### Practical Example: Compress Large JPEG Photos While Maintaining Visual Quality
Recommended workflow:

1. Select the Image Compressor tool.
2. Drop large JPEG photos.
3. Choose **High** for recommended balance or **Medium** for high-resolution displays.
4. Submit the batch.
5. Download the compressed file or ZIP archive.

The compressor will:

- Normalize EXIF orientation so rotated photos are upright.
- Optionally resize images exceeding the preset’s max dimension.
- Encode JPEG with progressive scanning and subsampling.
- Avoid producing output larger than the original when format-preserving.

**Section sources**
- [image_compressor/engine.py:200-532](file://backend/tools/images/image_compressor/engine.py#L200-L532)
- [image_compressor.js:1-200](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L200)

## Dependency Analysis

### Backend Dependencies

| Component | Required Dependencies | Optional Dependencies | Failure Behavior |
|---|---|---|---|
| All image converters | Pillow | ReportLab, pytesseract, ImageMagick | Raises clear runtime errors indicating missing packages |
| JPG PDF merge | ReportLab | Pillow fallback | Uses Pillow PDF writer if ReportLab is unavailable |
| ICO generation | ImageMagick preferred | Pillow fallback | Logs warning and uses Pillow fallback |
| SVG conversion | CairoSVG, Pillow | PyMuPDF, pypdf | Falls back through Merger libraries to Pillow |
| Smart compressor | Pillow | pillow_heif, imagequant | Registers optional decoders gracefully; falls back to JPEG when HEIC writer is unavailable |

```mermaid
graph LR
    Pillow["Pillow"] --> JPG_Converter["JPG Converter"]
    Pillow --> PNG_Converter["PNG Converter"]
    Pillow --> WebP_Converter["WebP Converter"]
    Pillow --> Compressor["Smart Compressor"]
    ReportLab["ReportLab"] --> JPG_PDF["JPG PDF Merge"]
    Tesseract["Tesseract / pytesseract"] --> OCR["OCR TXT Output"]
    ImageMagick["ImageMagick"] --> ICO["Multi-resolution ICO"]
    CairoSVG["CairoSVG"] --> SVG_Converter["SVG Converter"]
    PyMuPDF["PyMuPDF"] --> SVG_PDF_Merge["SVG PDF Merge"]
    Pypdf["pypdf"] --> SVG_PDF_Merge
    PillowHeif["pillow_heif"] --> HEIC["HEIC/AVIF Support"]
    ImageQuant["imagequant"] --> PNG_GIF_Quant["PNG/GIF Quantization"]
```

**Diagram sources**
- [jpg_convertor/engine.py:1-120](file://backend/tools/images/jpg_convertor/engine.py#L1-L120)
- [png_convertor/engine.py:1-120](file://backend/tools/images/png_convertor/engine.py#L1-L120)
- [webp_convertor/engine.py:1-120](file://backend/tools/images/webp_convertor/engine.py#L1-L120)
- [svg_convertor/engine.py:1-120](file://backend/tools/images/svg_convertor/engine.py#L1-L120)
- [image_compressor/engine.py:1-120](file://backend/tools/images/image_compressor/engine.py#L1-L120)

**Section sources**
- [jpg_convertor/engine.py:1-120](file://backend/tools/images/jpg_convertor/engine.py#L1-L120)
- [png_convertor/engine.py:1-120](file://backend/tools/images/png_convertor/engine.py#L1-L120)
- [webp_convertor/engine.py:1-120](file://backend/tools/images/webp_convertor/engine.py#L1-L120)
- [svg_convertor/engine.py:1-120](file://backend/tools/images/svg_convertor/engine.py#L1-L120)
- [image_compressor/engine.py:1-120](file://backend/tools/images/image_compressor/engine.py#L1-L120)

## Performance Considerations

### Memory Usage Patterns
- All converters read raw file bytes into memory buffers.
- Pillow operations load full decoded images into RAM.
- Multi-file workflows build lists of `(raw_bytes, stem)` tuples before processing.
- ZIP archives are built in memory for multi-file outputs.
- The compressor increases memory pressure by potentially creating intermediate images, quantized copies, and lossless comparison buffers for PNG.

Recommendations:

- Prefer single-file conversions for very large images.
- Use batch ZIP output only when the total input size fits comfortably in available RAM.
- Avoid excessively large batches when running on constrained systems.
- Use the compressor’s max dimension setting to avoid resizing extremely large images unnecessarily during preview or small-format conversions.

### CPU Characteristics
- JPEG quality estimation adds a small decode-and-analyze pass.
- ICO generation may spawn subprocesses for ImageMagick.
- SVG rendering depends on CairoSVG and can be expensive for complex vector documents.
- OCR requires Tesseract and is typically the slowest conversion path.
- Image quantization with libimagequant improves compression but adds CPU cost.

### Format-Specific Limitations

| Format | Limitation | Impact |
|---|---|---|
| JPG | No alpha channel | Transparency is lost when converting to JPG |
| PNG | Can produce large lossless files | Smart PNG mode compares quantized vs lossless and chooses smaller output |
| WebP | Encoder quality/method is fixed in conversion engines | Compressor allows more control over WebP quality |
| GIF | Indexed palette | Colors are reduced; animations require frame iteration and duration/loop handling |
| BMP | Usually uncompressed | File size equals width × height × channels unless quantized by compressor |
| TIFF | Default Pillow output can be uncompressed | Engines explicitly choose LZW compression |
| ICO | Requires multi-size generation | Depends on ImageMagick or manual Pillow assembly |
| SVG | Vector semantics not always preserved in raster targets | Raster outputs lose scalability |
| HEIC/AVIF | Require optional decoders | Fall back to JPEG or PNG when unavailable |

**Section sources**
- [image_compressor/engine.py:220-532](file://backend/tools/images/image_compressor/engine.py#L220-L532)
- [jpg_convertor/engine.py:120-350](file://backend/tools/images/jpg_convertor/engine.py#L120-L350)
- [png_convertor/engine.py:120-320](file://backend/tools/images/png_convertor/engine.py#L120-L320)
- [webp_convertor/engine.py:120-320](file://backend/tools/images/webp_convertor/engine.py#L120-L320)
- [svg_convertor/engine.py:120-270](file://backend/tools/images/svg_convertor/engine.py#L120-L270)

## Troubleshooting Guide

### Common Errors and Resolutions

| Symptom | Likely Cause | Resolution |
|---|---|---|
| “Pillow is not installed” | Missing Python image library | Install Pillow in the backend environment |
| “cairosvg is not installed” or Cairo DLL error | Missing CairoSVG or native Cairo library | Install CairoSVG and ensure libcairo is discoverable |
| “pytesseract is not installed” | Missing OCR dependency | Install pytesseract and Tesseract OCR binary |
| ImageMagick not found | Missing `magick` command | Install ImageMagick or rely on Pillow fallback for ICO |
| Invalid or damaged image | Unsupported or corrupted input | Verify file integrity and format |
| Empty compression output | Encoder failed silently | Check image validity and optional decoder availability |
| Backend connection refused | Local API server not running | Ensure `main_backend.py` is running on port 8765 |
| SVG conversion fails | CairoSVG cannot parse SVG | Simplify SVG or validate SVG syntax |

### Error Handling Summary

- Converters raise `ValueError` for unsupported target formats.
- Converters raise `RuntimeError` when required dependencies like Pillow or Tesseract are missing.
- The compressor raises `ValueError` for invalid compression levels or unsupported/damaged images.
- Background workers catch exceptions and report them through the job store rather than crashing the server.
- The backend includes a Windows-specific fix for SSE disconnect errors.

**Section sources**
- [jpg_convertor/engine.py:520-571](file://backend/tools/images/jpg_convertor/engine.py#L520-L571)
- [png_convertor/engine.py:380-431](file://backend/tools/images/png_convertor/engine.py#L380-L431)
- [webp_convertor/engine.py:380-434](file://backend/tools/images/webp_convertor/engine.py#L380-L434)
- [svg_convertor/engine.py:230-270](file://backend/tools/images/svg_convertor/engine.py#L230-L270)
- [image_compressor/engine.py:200-220](file://backend/tools/images/image_compressor/engine.py#L200-L220)
- [image_compressor/engine.py:500-532](file://backend/tools/images/image_compressor/engine.py#L500-L532)
- [image_compressor/router.py:90-143](file://backend/tools/images/image_compressor/router.py#L90-L143)
- [main_backend.py:12-43](file://backend/main_backend.py#L12-L43)

## Conclusion
ToolCEO’s image tools provide a complete local pipeline for format conversion and compression:

- **JPG, PNG, and WebP converters** cover the most common raster transformations, with sensible defaults for quality, color space, transparency, and PDF merging.
- **SVG converter** bridges vector and raster worlds, rendering at 96 DPI and offering vector-safe PDF output.
- **Smart compressor** unifies quality control, dimension scaling, color quantization, animation handling, and vector minification behind simple presets.
- **Frontend and backend integration** follows a consistent queue-based model: local previews, background jobs, progress updates, and ZIP or single-file downloads.

For best results:

- Use WebP or AVIF for modern web optimization.
- Use PNG when transparency or lossless output matters.
- Use JPG for photographs where small size is important.
- Use the smart compressor’s **High** or **Medium** preset for balanced quality and size.
- Treat ICO and PDF as specialized targets with their own multi-size or page-merging behaviors.