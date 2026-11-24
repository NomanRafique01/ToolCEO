# PPTX Conversions

<cite>
**Referenced Files in This Document**   
- [engine.py](file://backend/tools/documents/pptx_convertor/engine.py)
- [router.py](file://backend/tools/documents/pptx_convertor/router.py)
- [pptx_convertor.js](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js)
- [pptx_pdf.js](file://frontend/tools/documents/pptx_convertor/pptx_pdf.js)
- [pptx_html.js](file://frontend/tools/documents/pptx_convertor/pptx_html.js)
- [pptx_odp.js](file://frontend/tools/documents/pptx_convertor/pptx_odp.js)
- [pptx_txt.js](file://frontend/tools/documents/pptx_convertor/pptx_txt.js)
- [pptx_images.js](file://frontend/tools/documents/pptx_convertor/pptx_images.js)
- [README.md](file://README.md)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Supported Output Formats](#supported-output-formats)
6. [Presentation Conversion Behavior](#presentation-conversion-behavior)
7. [Text, Fonts, Colors, and Design Elements](#text-fonts-colors-and-design-elements)
8. [Charts, Diagrams, Tables, and Multimedia](#charts-diagrams-tables-and-multimedia)
9. [Practical Conversion Workflows](#practical-conversion-workflows)
10. [API Contract](#api-contract)
11. [Dependency Analysis](#dependency-analysis)
12. [Performance Considerations](#performance-considerations)
13. [Troubleshooting Guide](#troubleshooting-guide)
14. [Optimization Guidelines](#optimization-guidelines)
15. [Conclusion](#conclusion)

## Introduction
This document explains how PowerPoint presentations are converted inside the project. The implementation supports six output targets:

| Target | Meaning | Primary Engine |
|---|---|---|
| PDF | Printable or distributable presentation | LibreOffice headless |
| HTML | Web-friendly slide layout export | LibreOffice headless |
| ODP | OpenDocument Presentation format | LibreOffice headless |
| TXT | Plain-text content extraction | Pandoc |
| Images | One PNG image per slide | LibreOffice to PDF, then rasterized with `pdftoppm` or PyMuPDF |
| PPTX | Repaired or compressed original presentation | LibreOffice open/re-save plus ZIP/image optimization |

The conversion system is fully local: the Electron frontend calls a FastAPI backend running on `127.0.0.1`, which delegates heavy work to external engines such as LibreOffice and Pandoc.

**Section sources**
- [README.md:1-200](file://README.md#L1-L200)

## Project Structure
PPTX conversions live under the documents tool family. The frontend exposes one shared UI component and thin wrappers for each target; the backend exposes REST endpoints that enqueue background jobs.

```mermaid
graph TB
  subgraph "Frontend"
    FUI["pptx_convertor.js<br/>Shared UI and job flow"]
    FPdf["pptx_pdf.js"]
    FHtml["pptx_html.js"]
    FImages["pptx_images.js"]
    FOdp["pptx_odp.js"]
    FTxt["pptx_txt.js"]
  end

  subgraph "Backend"
    R["router.py<br/>FastAPI routes"]
    E["engine.py<br/>Conversion logic"]
  end

  subgraph "External Engines"
    LO["LibreOffice"]
    PDFTOPPM["pdftoppm / poppler-utils"]
    FITZ["PyMuPDF (fitz)"]
    PANDOC["Pandoc"]
  end

  FPdf --> FUI
  FHtml --> FUI
  FImages --> FUI
  FOdp --> FUI
  FTxt --> FUI
  FUI --> R
  R --> E
  E --> LO
  E --> PDFTOPPM
  E --> FITZ
  E --> PANDOC
```

**Diagram sources**
- [pptx_convertor.js:1-200](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L1-L200)
- [router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [engine.py:1-200](file://backend/tools/documents/pptx_convertor/engine.py#L1-L200)

**Section sources**
- [pptx_convertor.js:1-200](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L1-L200)
- [router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [engine.py:1-200](file://backend/tools/documents/pptx_convertor/engine.py#L1-L200)

## Core Components

### Frontend Shared Converter UI
The shared converter handles file validation, thumbnail preview, settings panel rendering, and the full submission-to-download lifecycle. It maps tool identifiers to backend route segments and target extensions.

Key responsibilities:
- Validate that the selected file ends with `.pptx`.
- Attempt to extract an embedded slide thumbnail from the PPTX ZIP.
- Render a settings panel with an optional output filename.
- POST to `/api/pptx/{target}/convert`.
- Subscribe to Server-Sent Events at `/api/progress/{job_id}`.
- Display download links when the job completes.

Tool mapping:

| Tool ID | Target | Backend route | Output extension |
|---|---|---|---|
| `pptx-pdf` | PDF | `/pdf/convert` | `.pdf` |
| `pptx-html` | HTML | `/html/convert` | `.html` |
| `pptx-images` | Images | `/images/convert` | `.zip` |
| `pptx-odp` | ODP | `/odp/convert` | `.odp` |
| `pptx-txt` | TXT | `/txt/convert` | `.txt` |
| `pptx-repair` | PPTX repair/compress | `/repair/convert` | `.pptx` |

**Section sources**
- [pptx_convertor.js:1-200](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L1-L200)
- [pptx_convertor.js:201-372](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L201-L372)

### Backend Router
The router defines the public API surface for PPTX conversions. Every endpoint accepts:

| Field | Type | Purpose |
|---|---|---|
| `file` | Uploaded file | Required PPTX input |
| `output_filename` | Optional string | Desired output name; defaults to presentation stem plus target extension |

Behavior:
- Enqueues a background job via the shared job executor.
- Sets progress to 10% before starting conversion.
- Marks the job done with result bytes, output filename, and MIME type.
- Wraps conversion errors into job error messages.

**Section sources**
- [router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)

### Backend Conversion Engine
The engine implements all conversion paths. Its main public entry point is `convert_pptx(data, target_format, job_id)`.

Supported formats and dispatch rules:

| Format | Dispatcher | External dependency |
|---|---|---|
| `pdf` | `_convert_with_libreoffice` | LibreOffice |
| `html` | `_convert_with_libreoffice` | LibreOffice |
| `odp` | `_convert_with_libreoffice` | LibreOffice |
| `pptx` | `_convert_with_libreoffice` + `_compress_pptx_zip` | LibreOffice + Python ZIP/PIL |
| `txt` | `_convert_with_pandoc` | Pandoc |
| `images` | `_convert_to_images` | LibreOffice + `pdftoppm` or PyMuPDF |

Error handling:
- Unsupported formats raise `ValueError`.
- Missing engines raise `RuntimeError` with installation guidance.
- Subprocess failures include return codes and captured stderr/stdout.
- Timeouts use fixed limits: 300 seconds for LibreOffice and 120 seconds for Pandoc.

Progress reporting uses the optional `job_id` to update a shared job store.

**Section sources**
- [engine.py:1-200](file://backend/tools/documents/pptx_convertor/engine.py#L1-L200)
- [engine.py:201-471](file://backend/tools/documents/pptx_convertor/engine.py#L201-L471)

## Architecture Overview
The PPTX conversion pipeline connects user interaction, asynchronous backend processing, and platform-specific conversion engines.

```mermaid
sequenceDiagram
  participant User as "User"
  participant Frontend as "pptx_convertor.js"
  participant Router as "router.py"
  participant JobStore as "Job Store"
  participant Engine as "engine.py"
  participant LibreOffice as "LibreOffice"
  participant Pandoc as "Pandoc"
  participant Poppler as "pdftoppm / PyMuPDF"

  User->>Frontend: Select PPTX and choose target
  Frontend->>Frontend: Validate file and build FormData
  Frontend->>Router: POST /api/pptx/{target}/convert
  Router->>JobStore: Create job and submit worker
  Router-->>Frontend: { "job_id": "...", status 202 }
  Frontend->>Frontend: Connect EventSource /api/progress/{job_id}
  JobStore->>Engine: Run convert_pptx(data, target, job_id)
  alt PDF / HTML / ODP / repaired PPTX
    Engine->>LibreOffice: Headless conversion
  else TXT
    Engine->>Pandoc: Convert to plain text
  else Images
    Engine->>LibreOffice: PPTX → PDF
    LibreOffice-->>Engine: PDF
    Engine->>Poppler: Rasterize pages to PNG
    Poppler-->>Engine: PNG images
  end
  Engine-->>JobStore: Progress updates and final bytes
  JobStore-->>Frontend: SSE events with state and progress
  Frontend-->>User: Show download link
```

**Diagram sources**
- [pptx_convertor.js:201-372](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L201-L372)
- [router.py:60-171](file://backend/tools/documents/pptx_convertor/router.py#L60-L171)
- [engine.py:201-471](file://backend/tools/documents/pptx_convertor/engine.py#L201-L471)

## Supported Output Formats

### PDF
- **Purpose:** Print-ready, page-based distribution.
- **Engine:** LibreOffice headless conversion.
- **Output MIME type:** `application/pdf`.
- **Behavior:** LibreOffice renders slides into PDF pages. Slide layout, fonts, colors, images, charts, tables, and basic design elements are preserved according to LibreOffice’s rendering capabilities.
- **Animation behavior:** Animations and transitions are not animated in static PDF output.
- **Media behavior:** Embedded images and compatible media are rendered as part of the slide snapshot. Video playback is not available in PDF.

### HTML
- **Purpose:** Web publishing and browser viewing.
- **Engine:** LibreOffice headless conversion.
- **Output MIME type:** `text/html; charset=utf-8`.
- **Behavior:** LibreOffice exports slide structure to HTML. Layout fidelity depends on LibreOffice’s HTML exporter.
- **Animation behavior:** Animations and transitions may be lost or represented only as static frames.
- **Media behavior:** Embedded images are usually included. Video/audio embedding depends on LibreOffice’s HTML export and the resulting HTML/CSS/JS assets.

### ODP
- **Purpose:** Editable OpenDocument Presentation format.
- **Engine:** LibreOffice headless conversion.
- **Output MIME type:** `application/vnd.oasis.opendocument.presentation`.
- **Behavior:** Converts PPTX into ODP so it can be opened or edited by OpenDocument-compatible editors. Some Office-specific features may not map perfectly to ODP schema.
- **Animation behavior:** Animations and transitions may not survive editing in non-Microsoft editors.
- **Template compatibility:** Template themes, master slides, and custom layouts may be partially preserved depending on feature overlap between PPTX and ODP.

### TXT
- **Purpose:** Text extraction, search, indexing, or content scraping.
- **Engine:** Pandoc with plain-text output.
- **Output MIME type:** `text/plain; charset=utf-8`.
- **Behavior:** Extracts readable text from slides. It does not preserve visual layout, rich formatting, images, charts, tables, or multimedia.
- **Use case:** Good for searchability, copy-paste extraction, or feeding presentation text into other tools.

### Images
- **Purpose:** Per-slide PNG snapshots.
- **Engine:** LibreOffice converts PPTX to PDF first, then rasterizes pages using `pdftoppm` at 150 DPI, falling back to PyMuPDF at a 2x scale matrix.
- **Output MIME type:** `application/zip`.
- **Content:** A ZIP archive containing one PNG image per slide.
- **Quality characteristics:** Resolution comes from the PDF rasterization step, not from the original PPTX vector data.
- **Animation behavior:** Only the final rendered slide frame is captured.
- **Media behavior:** Images and embedded media appear as they are rendered in the PDF snapshot.

### PPTX Repair and Compression
- **Purpose:** Re-open and re-save a PPTX through LibreOffice, optionally compressing embedded images and repacking the ZIP container.
- **Engine:** LibreOffice open/re-save plus internal ZIP/image optimization.
- **Output MIME type:** `application/vnd.openxmlformats-officedocument.presentationml.presentation`.
- **Compression behavior:**
  - Raster images in `ppt/media/` are re-encoded as JPEG at quality 75 when doing so reduces file size.
  - Alpha channels are flattened over white backgrounds where needed.
  - CMYK images are converted to RGB.
  - Tiny images below a small pixel threshold are skipped.
  - The entire ZIP is repacked with maximum deflate compression.
- **Compatibility:** This path is useful for repairing corrupted or bloated PPTX files, but aggressive recompression can alter embedded image quality.

**Section sources**
- [engine.py:1-200](file://backend/tools/documents/pptx_convertor/engine.py#L1-L200)
- [engine.py:201-471](file://backend/tools/documents/pptx_convertor/engine.py#L201-L471)
- [router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)

## Presentation Conversion Behavior

### Slide Layout Preservation
- LibreOffice-based targets (`pdf`, `html`, `odp`, `pptx`) attempt to preserve slide layout through their respective renderers.
- LibreOffice is the primary layout engine; therefore, layout fidelity varies by LibreOffice version and platform.
- Complex slide masters, custom layouts, grouped shapes, and advanced positioning may shift during conversion.
- The ODP target preserves editable structure but is subject to differences between Microsoft and OpenDocument presentation schemas.

### Animation Handling Limitations
- Static outputs like PDF and images cannot represent time-based animations.
- HTML output may lose transitions and animation sequencing because browsers do not execute PowerPoint animation timelines.
- For animation-sensitive workflows, keep the original PPTX or embed a video recording instead of relying on HTML or PDF.

### Media Embedding
- Images are generally preserved across most targets because they are either embedded in the PPTX package or rendered by LibreOffice.
- Videos and audio are not playable in PDF or TXT. Their presence depends on LibreOffice’s rendering/export support.
- The image-extraction target captures whatever appears on the rendered slide page.

### Template Compatibility
- Themes, color schemes, fonts, and master slides are best preserved when converting to another editable presentation format such as ODP or repaired PPTX.
- Export to PDF or HTML flattens much of the template structure.
- If a template relies on fonts unavailable to LibreOffice or Pandoc, substitution may occur.

**Section sources**
- [engine.py:1-200](file://backend/tools/documents/pptx_convertor/engine.py#L1-L200)
- [engine.py:201-471](file://backend/tools/documents/pptx_convertor/engine.py#L201-L471)

## Text, Fonts, Colors, and Design Elements

### Text Formatting
- LibreOffice preserves common text attributes such as font family, size, bold, italic, alignment, and list structure.
- Advanced typography, complex OpenType features, and exact spacing may vary.
- Pandoc plain-text extraction strips rich formatting and returns linearized slide text.

### Font Handling
- Fonts must be available to LibreOffice for accurate rendering.
- Missing fonts can cause substitution, glyph replacement, or layout shifts.
- Use standard fonts or embed required fonts in the source PPTX where possible.

### Color Schemes and Design Elements
- Theme colors and design elements are handled by LibreOffice.
- Gradients, shadows, reflections, transparency, and complex effects may be simplified or rasterized.
- Vector diagrams and SmartArt depend on LibreOffice’s diagram support.

### Optimization Implications
- For print PDFs, prefer high-quality source images and avoid excessive animations.
- For web HTML, consider simplifying complex slides and avoiding very large embedded media.
- For text extraction, rely on TXT output rather than expecting structured formatting.

**Section sources**
- [engine.py:1-200](file://backend/tools/documents/pptx_convertor/engine.py#L1-L200)
- [engine.py:201-471](file://backend/tools/documents/pptx_convertor/engine.py#L201-L471)

## Charts, Diagrams, Tables, and Multimedia

### Charts
- Charts are rendered by LibreOffice during PDF, HTML, and image export.
- Chart styling, legends, and axis labels are usually preserved as visual content.
- Data behind charts is not exposed as editable spreadsheet data in PDF, HTML, or images.
- For editable chart data, keep the original PPTX or convert to ODP if the target editor supports chart editing.

### Diagrams
- SmartArt and shape-based diagrams are exported as graphics.
- Complex grouping and layered shapes may flatten or reflow.
- Vector fidelity depends on the target format: PDF and ODP tend to preserve vector structure better than rasterized images.

### Tables
- Table structure is usually preserved in PDF, HTML, and ODP.
- Cell merging, borders, shading, and nested content may vary by renderer.
- TXT output extracts table content as plain text without table markup.

### Multimedia Content
- Images are preserved as visual content.
- Videos and audio are not playable in PDF or TXT.
- HTML output may embed media files depending on LibreOffice export behavior.
- Image extraction captures the rendered slide frame, not the original media file.

**Section sources**
- [engine.py:1-200](file://backend/tools/documents/pptx_convertor/engine.py#L1-L200)
- [engine.py:201-471](file://backend/tools/documents/pptx_convertor/engine.py#L201-L471)

## Practical Conversion Workflows

### Web Publishing
Recommended target: HTML.

Workflow:
1. Prepare the presentation with widely supported fonts and reasonable image sizes.
2. Remove unnecessary animations and videos.
3. Convert to HTML using the PPTX HTML tool.
4. Inspect the generated HTML and linked assets.
5. Host the HTML output or bundle it with a static site.

Expected results:
- Slides become browsable web content.
- Animations may be lost.
- Images are usually included.
- Videos and audio may not play.

### Print Preparation
Recommended target: PDF.

Workflow:
1. Set slide dimensions appropriate for printing.
2. Ensure high-resolution images and consistent fonts.
3. Convert to PDF.
4. Review page breaks and scaling.
5. Compress the PDF separately if needed.

Expected results:
- Stable, printable output.
- No animation playback.
- Good visual fidelity for typical slides.

### Content Extraction
Recommended target: TXT.

Workflow:
1. Use the PPTX TXT tool.
2. Read the extracted text for indexing, searching, summarizing, or importing into another system.
3. Do not expect layout, images, charts, or tables to remain structured.

Expected results:
- Linearized slide text.
- Minimal formatting.
- Useful for search and automation.

### Slide Snapshots
Recommended target: Images.

Workflow:
1. Use the PPTX Images tool.
2. Download the ZIP containing one PNG per slide.
3. Use images for previews, thumbnails, documentation, or archival snapshots.

Expected results:
- Rasterized slide images.
- Resolution determined by PDF rasterization.
- No editable structure.

### Editing in OpenDocument Tools
Recommended target: ODP.

Workflow:
1. Convert PPTX to ODP.
2. Open in LibreOffice Impress or another OpenDocument editor.
3. Adjust layout, text, and objects as needed.
4. Export again to PDF or HTML if required.

Expected results:
- Editable presentation structure.
- Possible layout changes due to format differences.
- Animations may not transfer reliably.

### Repairing or Reducing PPTX Size
Recommended target: PPTX repair/compress.

Workflow:
1. Use the PPTX repair tool.
2. Let LibreOffice reopen and save the file.
3. Allow the engine to re-encode embedded raster images and repack the ZIP.
4. Verify output quality and file size.

Expected results:
- Potentially smaller file size.
- Improved structural integrity after LibreOffice re-save.
- Possible reduction in embedded image quality.

**Section sources**
- [pptx_convertor.js:1-200](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L1-L200)
- [router.py:60-171](file://backend/tools/documents/pptx_convertor/router.py#L60-L171)
- [engine.py:201-471](file://backend/tools/documents/pptx_convertor/engine.py#L201-L471)

## API Contract

### Endpoints

| Method | Path | Input | Output | Notes |
|---|---|---|---|---|
| `POST` | `/api/pptx/pdf/convert` | `file`, optional `output_filename` | JSON `{ "job_id" }` | 202 Accepted |
| `POST` | `/api/pptx/html/convert` | `file`, optional `output_filename` | JSON `{ "job_id" }` | 202 Accepted |
| `POST` | `/api/pptx/images/convert` | `file`, optional `output_filename` | JSON `{ "job_id" }` | Returns ZIP of PNGs |
| `POST` | `/api/pptx/odp/convert` | `file`, optional `output_filename` | JSON `{ "job_id" }` | 202 Accepted |
| `POST` | `/api/pptx/txt/convert` | `file`, optional `output_filename` | JSON `{ "job_id" }` | 202 Accepted |
| `POST` | `/api/pptx/repair/convert` | `file`, optional `output_filename` | JSON `{ "job_id" }` | Reopens and optimizes PPTX |

### Request Details
- Upload form data must include a valid PPTX file.
- `output_filename` is optional.
- The backend appends the correct extension based on target.
- For images, the default filename adds an `_images` suffix before `.zip`.

### Progress and Download Flow
1. Client receives a `job_id`.
2. Client opens an EventSource at `/api/progress/{job_id}`.
3. Backend emits events with `state`, `progress`, optional `filename`, and optional `error`.
4. On success, client downloads the result through the shared download mechanism.

```mermaid
flowchart TD
  Start["Client submits PPTX"] --> Post["POST /api/pptx/{target}/convert"]
  Post --> Accepted["202 Accepted with job_id"]
  Accepted --> SSE["Connect EventSource /api/progress/{job_id}"]
  SSE --> Running["State: running/pending"]
  Running --> Running
  Running --> Done{"State: done"}
  Running --> Error{"State: error"}
  Done --> Download["Download converted file"]
  Error --> ShowError["Show conversion error"]
```

**Diagram sources**
- [pptx_convertor.js:201-372](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L201-L372)
- [router.py:60-171](file://backend/tools/documents/pptx_convertor/router.py#L60-L171)

**Section sources**
- [router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [pptx_convertor.js:201-372](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L201-L372)

## Dependency Analysis
PPTX conversions have clear layering: frontend UI, FastAPI routing, engine dispatch, and external conversion tools.

```mermaid
graph LR
  Frontend["pptx_convertor.js"] --> Routes["router.py"]
  Routes --> Dispatch["engine.convert_pptx()"]
  Dispatch --> Libre["LibreOffice"]
  Dispatch --> Pandoc["Pandoc"]
  Dispatch --> Raster["pdftoppm or PyMuPDF"]
  Dispatch --> ZipOps["Python ZIP + PIL"]
```

Coupling notes:
- The frontend is decoupled from engine details; it only knows target names and routes.
- The router is decoupled from conversion logic; it only enqueues jobs.
- The engine owns external dependencies and error translation.
- Image extraction has two rasterization paths: `pdftoppm` preferred, PyMuPDF fallback.

Potential risks:
- External binaries must be installed or available through the modular engine system.
- Missing `pdftoppm` triggers a specific error message guiding installation.
- Timeout boundaries prevent long-running subprocesses from hanging indefinitely.

**Diagram sources**
- [engine.py:1-200](file://backend/tools/documents/pptx_convertor/engine.py#L1-L200)
- [engine.py:201-471](file://backend/tools/documents/pptx_convertor/engine.py#L201-L471)
- [router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [pptx_convertor.js:1-200](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L1-L200)

**Section sources**
- [engine.py:1-200](file://backend/tools/documents/pptx_convertor/engine.py#L1-L200)
- [engine.py:201-471](file://backend/tools/documents/pptx_convertor/engine.py#L201-L471)
- [router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [pptx_convertor.js:1-200](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L1-L200)

## Performance Considerations

### Conversion Timeouts
- LibreOffice conversions timeout after 300 seconds.
- Pandoc conversions timeout after 120 seconds.
- Large presentations with many high-resolution images increase conversion time.

### Image Rasterization Cost
- The images target converts to PDF first, then rasterizes every page.
- Default `pdftoppm` resolution is 150 DPI.
- PyMuPDF fallback uses a 2x scale matrix, approximately 144 DPI.
- Each slide becomes a separate PNG, increasing ZIP size.

### PPTX Compression
- The repair path scans every entry in the PPTX ZIP.
- Raster images in `ppt/media/` are decoded and potentially re-encoded as JPEG.
- Final ZIP uses maximum deflate compression.
- This improves file size but can reduce embedded image quality.

### Batch Conversion Guidance
- Submit multiple conversions sequentially or through the application’s batch queue.
- Avoid launching too many concurrent large conversions on constrained hardware.
- Prefer reducing image sizes in the source PPTX before batch operations.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Issues

| Issue | Likely Cause | Recommended Action |
|---|---|---|
| Animations disappear | PDF, HTML, TXT, and images are static representations | Keep original PPTX for animation; record video if animation matters |
| Fonts look wrong | Required fonts missing from system or LibreOffice environment | Install missing fonts or use standard fonts in the source presentation |
| Images look blurry | Image target rasterizes slides from PDF | Use higher-resolution source images; accept that images target produces PNG snapshots |
| Layout shifts | LibreOffice renderer differs from PowerPoint | Simplify complex layouts; compare with ODP or repaired PPTX |
| TXT output lacks formatting | TXT is plain text by design | Use TXT only for content extraction |
| Image ZIP is empty | LibreOffice PDF step failed or no slides were rasterized | Check LibreOffice availability and output; verify PyMuPDF fallback behavior |
| Conversion fails with missing engine | LibreOffice, Pandoc, or rasterizer not installed | Install required module or external tool |
| Conversion hangs | Long-running external process exceeds timeout | Reduce presentation size or investigate slow slide rendering |

### Error Sources
- Unsupported target format raises a value error listing allowed targets.
- Missing LibreOffice raises a runtime error with installation guidance.
- Missing Pandoc raises a runtime error with installation guidance.
- Missing `pdftoppm` and PyMuPDF raises a runtime error explaining how to install either.
- Subprocess failures include return code and captured output.

### Diagnostic Checklist
1. Confirm the input file is a valid `.pptx`.
2. Verify LibreOffice is available for PDF, HTML, ODP, images, and repaired PPTX.
3. Verify Pandoc is available for TXT.
4. For images, verify either `pdftoppm` or PyMuPDF is available.
5. Inspect the job progress events for failure states.
6. Review output filenames and extensions.

**Section sources**
- [engine.py:1-200](file://backend/tools/documents/pptx_convertor/engine.py#L1-L200)
- [engine.py:201-471](file://backend/tools/documents/pptx_convertor/engine.py#L201-L471)
- [pptx_convertor.js:1-200](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L1-L200)
- [pptx_convertor.js:201-372](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L201-L372)

## Optimization Guidelines

### For PDF
- Use high-resolution images.
- Avoid extremely wide or tall slide designs.
- Prefer vector graphics where possible.
- Remove hidden slides and unused master layouts.

### For HTML
- Keep slide complexity moderate.
- Replace videos with linked media or screenshots.
- Test the generated HTML in target browsers.

### For TXT
- Organize slide content logically because formatting will be lost.
- Use bullet points and headings for readable plain text.

### For Images
- Use clean, simple slides for better rasterization.
- Expect PNG snapshots, not editable slides.
- Avoid relying on animation timing.

### For ODP
- Use ODP when you need editable structure outside PowerPoint.
- Review master slides and themes after conversion.
- Export to PDF or HTML again after editing.

### For PPTX Repair
- Use repair/compress for corrupted or oversized files.
- Review embedded image quality after compression.
- Keep backups before aggressive recompression.

### For Batch Workflows
- Prepare standardized templates with embedded fonts and optimized images.
- Separate content extraction (TXT), publication (PDF/HTML), and editing (ODP/PPTX).
- Monitor job progress through the SSE interface.
- Avoid mixing very large and very small presentations in the same batch if resource constraints matter.

[No sources needed since this section provides general guidance]

## Conclusion
The PPTX conversion system provides six well-defined output paths backed by LibreOffice, Pandoc, and rasterization utilities. PDF and HTML are suited for distribution and web viewing, ODP for editable cross-platform authoring, TXT for text-only extraction, images for slide snapshots, and repaired PPTX for structural cleanup and size reduction.

Design expectations should match the target format: static outputs do not carry animations, TXT loses rich formatting, and image outputs are rasterized. For the highest fidelity, prepare source presentations with standard fonts, optimized media, and stable layouts before conversion.