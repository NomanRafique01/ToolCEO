# Tools Reference

<cite>
**Referenced Files in This Document**   
- [README.md](file://README.md)
- [modules.json](file://modules.json)
- [backend/requirements.txt](file://backend/requirements.txt)
- [backend/routers/pdf_tools.py](file://backend/routers/pdf_tools.py)
- [backend/routers/pdf_conversions.py](file://backend/routers/pdf_conversions.py)
- [backend/tools/archives/router.py](file://backend/tools/archives/router.py)
- [backend/tools/ebooks/router.py](file://backend/tools/ebooks/router.py)
- [frontend/scripts/allTools.js](file://frontend/scripts/allTools.js)
- [frontend/scripts/documents.js](file://frontend/scripts/documents.js)
- [frontend/scripts/images.js](file://frontend/scripts/images.js)
- [frontend/scripts/ebooks.js](file://frontend/scripts/ebooks.js)
- [frontend/scripts/archives.js](file://frontend/scripts/archives.js)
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
ToolCEO is a Windows desktop application offering 172 offline file tools organized into four families: Documents, Images, eBooks, and Archives. Every conversion runs locally on the user’s machine through a bundled FastAPI backend; files are not uploaded to remote servers. The frontend is built with Electron, while the processing layer uses Python libraries for PDF manipulation, image handling, archive compression, and Calibre-based eBook conversion.

The README identifies the exact tool distribution:
- **Documents**: 55 tools (PDF tools, PDF conversions, Word, Excel, PowerPoint, Text, OpenDocument, CSV).
- **Images**: 27 tools (JPG, PNG, WebP, SVG, Smart Compressor).
- **eBooks**: 42 tools (PDF, EPUB, MOBI, AZW3, FB2, TXT, RTF — six tools per format family).
- **Archives**: 48 tools (create, extract, ZIP/TAR/7Z/RAR convert, utilities).

Heavy engines such as Office, OCR, Document, eBook, and Media are installed on demand from the Modules panel and cached locally.

**Section sources**
- [README.md:1-200](file://README.md#L1-L200)
- [modules.json:1-29](file://modules.json#L1-L29)

## Project Structure
At a high level, ToolCEO separates UI routing and card definitions from backend execution:

```mermaid
graph TB
    UI["Electron Frontend<br/>Dashboard & Tool Panels"] --> Router["FastAPI Routers<br/>/pdf, /convert, /archives, /ebooks"]
    Router --> Jobs["Job Store & SSE Progress"]
    Router --> Executors["Thread Pool Job Executor"]
    Executors --> Engines["Conversion Engines<br/>PyMuPDF, Pillow, Pandoc, LibreOffice, Calibre, 7-Zip"]
```

**Diagram sources**
- [backend/routers/pdf_tools.py:1-40](file://backend/routers/pdf_tools.py#L1-L40)
- [backend/routers/pdf_conversions.py:1-40](file://backend/routers/pdf_conversions.py#L1-L40)
- [backend/tools/archives/router.py:1-40](file://backend/tools/archives/router.py#L1-L40)
- [backend/tools/ebooks/router.py:1-40](file://backend/tools/ebooks/router.py#L1-L40)

The frontend organizes tools by category:
- `frontend/scripts/allTools.js` renders the master directory across Documents, Images, eBooks, and Archives.
- `frontend/scripts/documents.js`, `images.js`, `ebooks.js`, and `archives.js` define category-specific cards, sub-conversions, and navigation hooks.
- Backend routers expose asynchronous endpoints that return a job ID immediately, then stream progress via Server-Sent Events.

**Section sources**
- [frontend/scripts/allTools.js:1-80](file://frontend/scripts/allTools.js#L1-L80)
- [frontend/scripts/allTools.js:201-293](file://frontend/scripts/allTools.js#L201-L293)
- [frontend/scripts/documents.js:1-60](file://frontend/scripts/documents.js#L1-L60)
- [frontend/scripts/images.js:1-40](file://frontend/scripts/images.js#L1-L40)
- [frontend/scripts/ebooks.js:1-40](file://frontend/scripts/ebooks.js#L1-L40)
- [frontend/scripts/archives.js:1-40](file://frontend/scripts/archives.js#L1-L40)

## Core Components
This section catalogs all 172 tools by functional category, describing purpose, input/output formats, parameters, configuration options, expected behavior, batch capabilities, limitations, and performance characteristics.

### Documents — 55 Tools
Documents cover PDF utilities, document-format conversions, spreadsheet and presentation conversion, plain text, OpenDocument, and CSV workflows.

#### PDF Tools — 8 Tools
| Tool | Purpose | Input | Output | Parameters | Expected Behavior | Limitations | Performance Notes |
|---|---|---|---|---|---|---|---|
| Merge PDFs | Combine multiple PDFs into one | Multiple `.pdf` files | Single merged `.pdf` | None beyond file selection | Accepts at least two PDFs; returns a job ID immediately; progress streamed until download link is ready | Requires valid PDF structure | Runs in thread pool; suitable for moderate batches |
| Split PDF | Extract pages or auto-chunk into separate files | One `.pdf` | Single `.pdf` range or ZIP of split PDFs | `start_page`, `end_page`, optional `chunk_size` | Without range, auto-chunks pages into a ZIP; with range, produces a single PDF | Page indices must be valid and ordered | Auto chunk size is computed from total page count |
| Compress PDF | Reduce PDF file size | One `.pdf` | Compressed `.pdf` | None beyond file selection | Re-encodes content to reduce size | Some complex PDFs may not compress significantly | Uses PyMuPDF-based compression engine |
| Encrypt / Decrypt | Password-protect or unlock PDFs | One `.pdf` | Encrypted or decrypted `.pdf` | Password field provided by UI | Encrypt adds password protection; decrypt removes it | Decryption requires correct password | Security depends on password strength |
| Rotate / Delete Pages | Rotate pages by multiples of 90 degrees or remove pages | One `.pdf` | Modified `.pdf` | `degrees` (multiple of 90), optional comma-separated `pages` | Validates degree alignment and page list | Invalid page lists raise validation errors | Rotation is metadata-level; some viewers re-render |
| Extract Images | Pull embedded images from PDFs | One `.pdf` | Image files or ZIP | None beyond file selection | Scans embedded raster data | Embedded images may vary in resolution/format | Depends on embedded image streams |
| Watermark / Add Signature | Overlay text watermark or signature | One `.pdf` | Watermarked `.pdf` | Text, position, opacity, font settings via UI | Applies watermark across selected or all pages | Complex layouts may shift slightly | Vector watermarks preserve quality |
| Edit PDF | Prompt-based PDF editing workspace | One or more `.pdf` files | Edited `.pdf` | Editing instructions provided through prompt interface | Provides an interactive editing flow rather than a single fixed operation | Editing capability is constrained by available PDF operations | Background job tracks edit steps |

**Section sources**
- [frontend/scripts/documents.js:60-180](file://frontend/scripts/documents.js#L60-L180)
- [backend/routers/pdf_tools.py:1-120](file://backend/routers/pdf_tools.py#L1-L120)
- [backend/routers/pdf_tools.py:120-200](file://backend/routers/pdf_tools.py#L120-L200)

#### PDF Conversions — 7 Tools
| Tool | Purpose | Input | Output | Parameters | Expected Behavior | Limitations | Performance Notes |
|---|---|---|---|---|---|---|---|
| PDF to DOCX | Convert PDF to editable Word document | One `.pdf` | `.docx` | None | Uses Pandoc-based conversion pipeline | Layout fidelity varies with complex PDFs | Asynchronous job with streaming progress |
| PDF to HTML | Export PDF to standalone HTML | One `.pdf` | `.html` | None | Produces self-contained HTML representation | Tables and fonts may differ from original | Pandoc rendering path |
| PDF to TXT | Extract plain text from PDF | One `.pdf` | `.txt` | None | Converts visible text content | Scanned or image-only PDFs require OCR module | Text extraction depends on embedded text |
| PDF to Images | Render each page to JPEG inside ZIP | One `.pdf` | ZIP of JPEG images | `dpi` between 72 and 600 | Higher DPI increases output size and time | Very large PDFs can produce many images | DPI scaling affects memory usage |
| DOCX to PDF | Convert Word document to PDF | One `.docx` | `.pdf` | None | Uses LibreOffice-based conversion | Formatting depends on LibreOffice support | Engine installs on demand |
| HTML to PDF | Convert web markup to PDF | One `.html` | `.pdf` | None | Renders HTML into PDF layout | External resources may need local paths | LibreOffice rendering |
| Markdown to PDF | Compile Markdown to PDF | One `.md` | `.pdf` | None | Pandoc-based Markdown compilation | Requires Document module for full feature set | Module installs on first use |

**Section sources**
- [backend/routers/pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [README.md:140-180](file://README.md#L140-L180)

#### Word (DOCX) Converters — 6 Tools
Supported target formats shown by frontend conversion cards include PDF, HTML, Markdown, ODT, EPUB, and TXT. Typical behavior:
- Input: `.docx`.
- Output: target format determined by selected converter.
- Batch: multiple documents can be queued; each receives a job ID.
- Limitations: complex tables, macros, and embedded objects may not transfer perfectly.
- Performance: heavier when formatting is preserved; relies on Office or Pandoc engines.

**Section sources**
- [frontend/scripts/documents.js:180-400](file://frontend/scripts/documents.js#L180-L400)

#### Excel (XLSX) Converters — 6 Tools
Supported targets include CSV, HTML, JSON, ODS, PDF, and TXT. Typical behavior:
- Input: `.xlsx`.
- Output: structured data or formatted document depending on target.
- Configuration: sheet selection, header handling, and encoding may be exposed by UI.
- Limitations: formulas generally become values; charts and conditional formatting may not survive conversion.
- Performance: spreadsheets with many rows/columns consume more memory.

**Section sources**
- [frontend/scripts/documents.js:400-700](file://frontend/scripts/documents.js#L400-L700)

#### PowerPoint (PPTX) Converters — 6 Tools
Supported targets include HTML, images, ODP, PDF, repair, and TXT. Typical behavior:
- Input: `.pptx`.
- Output: slide deck alternative, extracted images, or textual outline.
- Repair tool attempts to recover damaged presentations before conversion.
- Limitations: animations, transitions, and embedded media may be simplified.
- Performance: image-heavy decks increase output size and processing time.

**Section sources**
- [frontend/scripts/documents.js:700-950](file://frontend/scripts/documents.js#L700-L950)

#### Text (TXT) Converters — 7 Tools
Supported targets include DOCX, EPUB, HTML, Markdown, ODT, PDF, and RTF. Typical behavior:
- Input: plain text.
- Output: rich document or e-reader format.
- Configuration: encoding, line endings, and paragraph handling matter.
- Limitations: no original styling survives unless converted through structured formats.
- Performance: very large text files benefit from streaming or chunked processing.

**Section sources**
- [frontend/scripts/documents.js:950-1200](file://frontend/scripts/documents.js#L950-L1200)

#### OpenDocument (ODT) Converters — 7 Tools
Supported targets include DOCX, EPUB, HTML, Markdown, PDF, RTF, and TXT. Typical behavior:
- Input: `.odt`.
- Output: cross-platform document formats.
- Limitations: custom styles and drawing objects may map imperfectly.
- Performance: similar to other document converters; depends on engine availability.

**Section sources**
- [frontend/scripts/documents.js:1200-1450](file://frontend/scripts/documents.js#L1200-L1450)

#### CSV Converters — 8 Tools
Supported targets include HTML, JSON, Markdown, PDF, SQL, TXT, XLSX, and XML. Typical behavior:
- Input: `.csv`.
- Output: structured or visual representation.
- Configuration: delimiter, quoting, header row, encoding, and schema assumptions.
- Limitations: malformed CSV may fail parsing; nested data needs careful mapping.
- Performance: large datasets should use appropriate delimiters and avoid unnecessary formatting.

**Section sources**
- [frontend/scripts/documents.js:1450-1854](file://frontend/scripts/documents.js#L1450-L1854)

### Images — 27 Tools
Image tools provide bidirectional conversions among JPG, PNG, WebP, SVG, plus BMP, TIFF, ICO, PDF, TXT (OCR), GIF, and a smart compressor.

#### JPG Family — 8 Tools
| Tool | Purpose | Input | Output | Quality Implications |
|---|---|---|---|---|
| JPG to PNG | Lossless conversion | `.jpg` | `.png` | Adds alpha channel where possible; larger file size |
| JPG to WEBP | Modern container | `.jpg` | `.webp` | Good compression; transparency not applicable since source is opaque |
| JPG to PDF | Embed into document | `.jpg` | `.pdf` | Image becomes page content |
| JPG to BMP | Uncompressed bitmap | `.jpg` | `.bmp` | Large uncompressed output |
| JPG to TIFF | Print-ready format | `.jpg` | `.tiff` | High-quality archival format |
| JPG to ICO | Multi-size icon | `.jpg` | `.ico` | May resize to supported icon sizes |
| JPG to TXT (OCR) | Text extraction | `.jpg` | `.txt` | Requires OCR module; accuracy depends on clarity |
| JPG to GIF | Animated/static GIF | `.jpg` | `.gif` | Limited color palette; animation only if multiple frames supplied |

**Section sources**
- [frontend/scripts/images.js:1-200](file://frontend/scripts/images.js#L1-L200)

#### PNG Family — 7 Tools
| Tool | Purpose | Input | Output | Notes |
|---|---|---|---|---|
| PNG to JPG | Remove transparency | `.png` | `.jpg` | Transparent areas become background color |
| PNG to WEBP | Modern compressed format | `.png` | `.webp` | Supports transparency |
| PNG to PDF | Image document | `.png` | `.pdf` | Suitable for single-page image reports |
| PNG to BMP | Uncompressed bitmap | `.png` | `.bmp` | Large raw output |
| PNG to TIFF | Archival image | `.png` | `.tiff` | Good for print workflows |
| PNG to ICO | Icon generation | `.png` | `.ico` | Supports multi-resolution icons |
| PNG to TXT (OCR) | Text extraction | `.png` | `.txt` | OCR quality depends on image clarity |

**Section sources**
- [frontend/scripts/images.js:200-400](file://frontend/scripts/images.js#L200-L400)

#### WebP Family — 7 Tools
| Tool | Purpose | Input | Output | Notes |
|---|---|---|---|---|
| WEBP to JPG | Remove transparency | `.webp` | `.jpg` | Alpha channel discarded |
| WEBP to PNG | Lossless fallback | `.webp` | `.png` | Preserves detail but increases size |
| WEBP to PDF | Image document | `.webp` | `.pdf` | Embeds image into PDF |
| WEBP to BMP | Uncompressed bitmap | `.webp` | `.bmp` | Large uncompressed result |
| WEBP to TIFF | High-quality archive | `.webp` | `.tiff` | Useful for professional imaging |
| WEBP to ICO | Icon conversion | `.webp` | `.ico` | May downscale to standard icon sizes |
| WEBP to TXT (OCR) | Text extraction | `.webp` | `.txt` | OCR-dependent accuracy |

**Section sources**
- [frontend/scripts/images.js:400-600](file://frontend/scripts/images.js#L400-L600)

#### SVG Family — 4 Tools
| Tool | Purpose | Input | Output | Notes |
|---|---|---|---|---|
| SVG to JPG | Rasterize vector | `.svg` | `.jpg` | Loses scalability |
| SVG to PNG | Rasterize with transparency | `.svg` | `.png` | Better for logos with transparent backgrounds |
| SVG to WEBP | Modern raster | `.svg` | `.webp` | Compact rasterized output |
| SVG to PDF | Vector document | `.svg` | `.pdf` | Usually preserves vector nature |

**Section sources**
- [frontend/scripts/images.js:600-800](file://frontend/scripts/images.js#L600-L800)

#### Smart Image Compressor — 1 Tool
Purpose:
- Reduce image file size intelligently while preserving acceptable visual quality.
- Operates on batches of raster images.

Configuration:
- Quality setting controls compression aggressiveness.
- Target size or quality threshold may be exposed by UI.

Expected behavior:
- Iteratively adjusts encoding parameters.
- Returns optimized images without requiring network access.

Limitations:
- Over-compression causes visible artifacts.
- Transparency and alpha channels may change depending on target format.

Performance:
- Batch-friendly.
- Memory usage grows with image dimensions and number of files.

**Section sources**
- [frontend/scripts/images.js:800-995](file://frontend/scripts/images.js#L800-L995)
- [README.md:120-160](file://README.md#L120-L160)

### eBooks — 42 Tools
eBook tools provide six-way conversions among seven reading formats: PDF, EPUB, MOBI, AZW3, FB2, TXT, and RTF. Each format has six outgoing conversion cards.

#### Supported Formats and Characteristics
| Format | Description | Strengths | Limitations |
|---|---|---|---|
| PDF | Fixed-layout document | Universal viewing; precise layout | Not reflowable; poor on small screens |
| EPUB | Standard eBook format | Reflowable; widely supported | Complex layouts may simplify |
| MOBI | Amazon Kindle legacy format | Legacy Kindle compatibility | Older standard |
| AZW3 | Amazon Kindle Format 8 | Modern Kindle support | Proprietary ecosystem |
| FB2 | FictionBook 2 | Popular in Eastern Europe | Smaller ecosystem |
| TXT | Plain text | Maximum compatibility | No formatting |
| RTF | Rich Text Format | Cross-platform basic formatting | Limited eBook features |

#### Conversion Matrix
For every source format, ToolCEO exposes conversion targets to the other six formats. Examples:
- PDF → EPUB, MOBI, FB2, TXT, RTF, AZW3.
- EPUB → PDF, MOBI, FB2, TXT, RTF, AZW3.
- MOBI → PDF, EPUB, FB2, TXT, RTF, AZW3.
- AZW3 → PDF, EPUB, MOBI, FB2, TXT, RTF.
- FB2 → PDF, EPUB, MOBI, TXT, RTF, AZW3.
- TXT → EPUB, MOBI, PDF, RTF, AZW3, FB2.
- RTF → EPUB, MOBI, PDF, TXT, AZW3, FB2.

Behavior:
- Each conversion creates an asynchronous job.
- Progress is streamed using Calibre-based engine logic.
- Output filename defaults to `<original_stem>.<target_format>`.

Quality implications:
- PDF to reflowable formats loses fixed layout.
- Text-only formats discard images and styling.
- DRM-protected books cannot be converted.

**Section sources**
- [frontend/scripts/ebooks.js:1-200](file://frontend/scripts/ebooks.js#L1-L200)
- [backend/tools/ebooks/router.py:1-120](file://backend/tools/ebooks/router.py#L1-L120)
- [README.md:100-140](file://README.md#L100-L140)

### Archives — 48 Tools
Archive tools support creating, extracting, converting, splitting, merging, protecting, duplicating, and inspecting archives.

#### Create Archives
Supported creation targets include:
- ZIP
- TAR
- TAR.GZ
- TAR.BZ2
- 7Z
- Folder-to-archive variants
- RAR
- TAR.XZ
- WIM

Typical behavior:
- Accepts one or more files.
- Optional relative path mapping.
- Returns a job ID; progress updates during compression.
- Output name defaults to `archive.<format>` unless overridden.

Parameters:
- `files`: one or more uploaded files.
- `archive_format`: target archive type.
- `output_filename`: optional custom name.
- `relative_paths`: optional JSON array of stored names.

**Section sources**
- [backend/tools/archives/router.py:40-120](file://backend/tools/archives/router.py#L40-L120)
- [frontend/scripts/archives.js:1-176](file://frontend/scripts/archives.js#L1-L176)

#### Extract Archives
Supported extraction targets include ZIP, RAR, 7Z, TAR, TAR.GZ, and others.

Behavior:
- Inspects archive contents before extraction.
- Supports password-protected archives.
- Can store extraction destination in job metadata.
- Streams progress and supports cancellation.

Parameters:
- `file`: archive file.
- `output_filename`: optional output name.
- `password`: optional decryption password.
- `destination_dir`: optional filesystem destination.

**Section sources**
- [backend/tools/archives/router.py:120-200](file://backend/tools/archives/router.py#L120-L200)

#### Archive Conversion
Archive conversion transforms one archive format into another:
- ZIP ↔ 7Z ↔ TAR ↔ RAR and related variants.
- Uses `CONVERT_PAIRS` and `_CONVERT_SUFFIX` mapping in the engine.

Behavior:
- Reads source archive bytes.
- Delegates to `convert_archive`.
- Emits progress and cancels gracefully.

**Section sources**
- [backend/tools/archives/router.py:200-350](file://backend/tools/archives/router.py#L200-L350)

#### Utilities
Additional archive utilities include:
- Splitting archives into parts.
- Merging multi-part archives.
- Protecting archives with passwords.
- Unlocking protected archives.
- Detecting duplicate files inside archives.
- Rebinding deduplicated entries.
- Full inspection of archive contents, methods, and sizes.

**Section sources**
- [backend/tools/archives/router.py:350-520](file://backend/tools/archives/router.py#L350-L520)

## Architecture Overview
The system follows a consistent asynchronous workflow across all tool families:

```mermaid
sequenceDiagram
    participant User as "User"
    participant UI as "Frontend Tool Panel"
    participant API as "FastAPI Router"
    participant Jobs as "Job Store"
    participant Worker as "Thread Pool Executor"
    participant Engine as "Conversion Engine"

    User->>UI: Select tool and drop files
    UI->>API: POST upload + parameters
    API->>Jobs: create_job()
    API-->>UI: 202 Accepted {job_id}
    API->>Worker: submit(job_id, fn, args)
    Worker->>Engine: run conversion
    Engine-->>Worker: progress callbacks
    Worker->>Jobs: set_progress(pct)
    UI->>Jobs: poll SSE progress
    Engine-->>Worker: final result
    Worker->>Jobs: set_done(result, filename, media_type)
    UI->>API: GET /api/download/{job_id}
    API-->>User: Download output
```

**Diagram sources**
- [backend/routers/pdf_tools.py:1-80](file://backend/routers/pdf_tools.py#L1-L80)
- [backend/routers/pdf_conversions.py:1-60](file://backend/routers/pdf_conversions.py#L1-L60)
- [backend/tools/archives/router.py:1-80](file://backend/tools/archives/router.py#L1-L80)
- [backend/tools/ebooks/router.py:60-160](file://backend/tools/ebooks/router.py#L60-L160)

## Detailed Component Analysis

### PDF Tools Pipeline
The PDF router implements synchronous helpers for lightweight tasks like page count and thumbnail generation, while heavy operations run asynchronously.

```mermaid
flowchart TD
    Start(["POST /pdf/<operation>"]) --> ReadFile["Read UploadFile bytes"]
    ReadFile --> Validate{"Validation Required?"}
    Validate -->|Yes| CheckParams["Validate parameters"]
    CheckParams --> ParamsOK{"Valid?"}
    ParamsOK -->|No| Error["Return HTTP 422"]
    ParamsOK -->|Yes| CreateJob["Create job and submit worker"]
    Validate -->|No| CreateJob
    CreateJob --> Worker["Thread pool executes engine function"]
    Worker --> Progress["Emit progress updates"]
    Progress --> Done["Mark job done with output"]
    Done --> Download["Frontend downloads result"]
```

**Diagram sources**
- [backend/routers/pdf_tools.py:40-120](file://backend/routers/pdf_tools.py#L40-L120)
- [backend/routers/pdf_tools.py:120-200](file://backend/routers/pdf_tools.py#L120-L200)

Key implementation patterns:
- Synchronous endpoints return immediate results for lightweight tasks.
- Heavy endpoints return `202 Accepted` with a job ID.
- Errors are wrapped with descriptive messages.
- Rotation validates that degrees are multiples of 90.
- Split supports both range extraction and automatic chunking.

**Section sources**
- [backend/routers/pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)

### PDF Conversions Pipeline
PDF conversions unify diverse engines behind a consistent API:

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Router as "/convert Router"
    participant JobStore as "Job Store"
    participant Executor as "Job Executor"
    participant Converter as "PDF Converter Engine"

    Client->>Router: POST /convert/pdf-to-docx
    Router->>JobStore: create_job()
    Router->>Executor: submit(_run, pdf_to_docx)
    Executor->>Converter: run conversion
    Converter-->>Executor: bytes or error
    Executor->>JobStore: set_done(bytes, filename, media_type)
    Client->>Router: GET /api/download/{job_id}
    Router-->>Client: File download
```

**Diagram sources**
- [backend/routers/pdf_conversions.py:40-120](file://backend/routers/pdf_conversions.py#L40-L120)

Important considerations:
- DOCX, HTML, Markdown, and image-to-PDF routes accept different input types.
- DPI is validated between 72 and 600 for image extraction.
- Media types are explicitly assigned to outputs.

**Section sources**
- [backend/routers/pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)

### eBook Conversion Pipeline
eBook conversion delegates to Calibre and includes a tweening progress strategy to prevent UI stagnation.

```mermaid
flowchart TD
    Start(["POST /ebooks/convert"]) --> TempDir["Create temp runtime directory"]
    TempDir --> WriteInput["Write uploaded eBook to disk"]
    WriteInput --> RunCalibre["Run ebook-convert process"]
    RunCalibre --> StreamProgress["Stream progress checkpoints"]
    StreamProgress --> Tween["Tween progress toward ceiling"]
    Tween --> OutputCheck{"Output file exists?"}
    OutputCheck -->|No| Error["Raise RuntimeError"]
    OutputCheck -->|Yes| SetDone["Set job done with MIME type"]
    SetDone --> Cleanup["Cleanup temp files"]
```

**Diagram sources**
- [backend/tools/ebooks/router.py:60-160](file://backend/tools/ebooks/router.py#L60-L160)

Design highlights:
- Temporary files are isolated under a runtime directory.
- Progress is mapped from Calibre’s sparse checkpoints to smooth UI movement.
- The tween ceiling prevents the bar from freezing near completion.
- MIME types are resolved from a format map.

**Section sources**
- [backend/tools/ebooks/router.py:1-200](file://backend/tools/ebooks/router.py#L1-L200)

### Archive Operations Pipeline
Archive operations share a common pattern: validate inputs, delegate to engine functions, emit progress, and handle cancellation.

```mermaid
flowchart TD
    Request["Archive request"] --> Route["Select operation:<br/>create / extract / convert / inspect"]
    Route --> Validate["Validate format and inputs"]
    Validate --> EngineCall["Call engine function"]
    EngineCall --> Progress["Update progress percentage"]
    Progress --> Cancel{"Cancelled?"}
    Cancel -->|Yes| MarkCancelled["Mark job cancelled"]
    Cancel -->|No| Complete["Mark job done"]
    Complete --> Response["Return result or download link"]
```

**Diagram sources**
- [backend/tools/archives/router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [backend/tools/archives/router.py:350-520](file://backend/tools/archives/router.py#L350-L520)

**Section sources**
- [backend/tools/archives/router.py:1-520](file://backend/tools/archives/router.py#L1-L520)

## Dependency Analysis
ToolCEO’s dependencies fall into three layers:

```mermaid
graph TB
    App["ToolCEO Application"] --> FE["Electron Frontend"]
    App --> BE["Python FastAPI Backend"]
    FE --> Cards["Tool Card Definitions<br/>documents.js, images.js, ebooks.js, archives.js"]
    BE --> PDF["PDF Libraries"]
    BE --> Images["Image Libraries"]
    BE --> Docs["Document Libraries"]
    BE --> Archives["Archive Libraries"]
    BE --> EBook["Calibre eBook Engine"]
```

**Diagram sources**
- [backend/requirements.txt:1-21](file://backend/requirements.txt#L1-L21)
- [frontend/scripts/documents.js:1-60](file://frontend/scripts/documents.js#L1-L60)
- [frontend/scripts/images.js:1-40](file://frontend/scripts/images.js#L1-L40)
- [frontend/scripts/ebooks.js:1-40](file://frontend/scripts/ebooks.js#L1-L40)
- [frontend/scripts/archives.js:1-40](file://frontend/scripts/archives.js#L1-L40)

Core backend dependencies:
- **PDF**: PyMuPDF, pikepdf, pdfplumber, pdfminer.six.
- **Images**: Pillow, pillow-heif.
- **Documents**: pandas, openpyxl, beautifulsoup4, lxml, python-pptx.
- **Vector graphics**: fonttools, scour, cairosvg.
- **Security**: pycryptodome, cryptography.
- **Web server**: fastapi, uvicorn, python-multipart.
- **OCR**: pytesseract.

Optional modules:
- Office, OCR, Document, eBook, Media.

**Section sources**
- [backend/requirements.txt:1-21](file://backend/requirements.txt#L1-L21)
- [modules.json:1-29](file://modules.json#L1-L29)

## Performance Considerations
- All tools run locally; there are no network uploads or rate limits imposed by external services.
- Heavy operations return immediately with a job ID and stream progress via Server-Sent Events.
- PDF thumbnails and page counts are synchronous because they are lightweight.
- Image DPI directly affects memory and output size; higher DPI means longer processing.
- eBook conversions depend on Calibre checkpoints and use a smoothing strategy to keep the UI responsive.
- Archive operations scale with file count, archive size, and compression algorithm.
- Batch queues are supported throughout the UI and backend job system.
- Recommended minimum RAM is 4 GB; 8 GB is recommended for large batches.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and their likely causes:

| Issue | Likely Cause | Resolution |
|---|---|---|
| PDF rotation fails | Degrees not a multiple of 90 | Use 90, 180, or 270 degrees |
| PDF split fails | End page less than start page | Ensure valid page range |
| PDF split invalid pages | Comma-separated page list contains non-integers | Provide integer page numbers |
| PDF merge fails | Fewer than two PDFs uploaded | Upload at least two files |
| Image extraction fails | No embeddable images found | Verify PDF contains embedded raster data |
| eBook conversion stalls | Calibre checkpoint stalled | Wait for tween progress; check logs for engine errors |
| Archive extraction fails | Wrong password or unsupported format | Confirm password and supported archive type |
| OCR output empty | Source image lacks readable text | Improve image clarity or install OCR module |
| Module locked | Required engine not installed | Install module from in-app Modules panel |

Backend error handling:
- Validation errors return HTTP 422 with descriptive details.
- Unexpected exceptions are captured and stored as job errors.
- Archive operations distinguish cancellation from failure.
- eBook conversion wraps engine failures in user-readable messages.

**Section sources**
- [backend/routers/pdf_tools.py:80-200](file://backend/routers/pdf_tools.py#L80-L200)
- [backend/tools/archives/router.py:1-120](file://backend/tools/archives/router.py#L1-L120)
- [backend/tools/ebooks/router.py:120-200](file://backend/tools/ebooks/router.py#L120-L200)

## Conclusion
ToolCEO’s 172 tools are organized into four clear families, each backed by a consistent asynchronous architecture. Documents cover PDF utilities and broad document-format conversions; Images provide modern raster and vector transformations; eBooks standardize conversion across seven reading formats; and Archives support comprehensive compression, extraction, and utility workflows. The system prioritizes privacy, locality, batch processing, and progressive feedback, with heavy engines installed on demand. Users should select formats based on intended downstream use, account for quality trade-offs, and rely on the built-in job queue for reliable batch operations.

[No sources needed since this section summarizes without analyzing specific files]