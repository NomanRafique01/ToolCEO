# PPTX Converters

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [engine.py](file://backend/tools/documents/pptx_convertor/engine.py)
- [router.py](file://backend/tools/documents/pptx_convertor/router.py)
- [pptx_convertor.js](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js)
- [pptx_pdf.js](file://frontend/tools/documents/pptx_convertor/pptx_pdf.js)
- [pptx_html.js](file://frontend/tools/documents/pptx_convertor/pptx_html.js)
- [pptx_txt.js](file://frontend/tools/documents/pptx_convertor/pptx_txt.js)
- [pptx_images.js](file://frontend/tools/documents/pptx_convertor/pptx_images.js)
- [pptx_odp.js](file://frontend/tools/documents/pptx_convertor/pptx_odp.js)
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
This document explains the PowerPoint (PPTX) conversion tools available in the project. The implementation supports five primary output formats:

| Output format | Backend target | Primary engine | Typical use case |
|---|---:|---|---|
| PDF | `pdf` | LibreOffice headless | Print-quality reports, archived presentations |
| HTML | `html` | LibreOffice headless | Web slideshows and static presentation pages |
| Text | `txt` | Pandoc | Documentation extraction and searchable content |
| Images | `images` | LibreOffice + pdftoppm or PyMuPDF | Slide galleries and rasterized previews |
| ODP | `odp` | LibreOffice headless | Migration to OpenDocument Presentation |

A sixth internal target, `pptx`, is used for repair and compression by opening and re-saving through LibreOffice.

The system is fully local: the Electron frontend communicates with a FastAPI backend running on the loopback address, and all conversions execute on the user’s machine without uploading files to remote servers.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)

## Project Structure
The PPTX conversion feature spans three layers:

```mermaid
graph TB
    subgraph "Frontend"
        UI["Presentation tool panels<br/>pptx_pdf.js / pptx_html.js / pptx_txt.js / pptx_images.js / pptx_odp.js"]
        Base["Shared conversion UI<br/>pptx_convertor.js"]
    end

    subgraph "Backend API"
        Router["FastAPI router<br/>/api/pptx/{target}/convert"]
        Job["Job executor + progress store"]
    end

    subgraph "Conversion Engine"
        Engine["PPTX engine<br/>engine.py"]
        LO["LibreOffice"]
        PDFTOPPM["pdftoppm / poppler-utils"]
        FITZ["PyMuPDF (fitz)"]
        PANDOC["Pandoc"]
    end

    UI --> Base
    Base --> Router
    Router --> Job
    Job --> Engine
    Engine --> LO
    Engine --> PDFTOPPM
    Engine --> FITZ
    Engine --> PANDOC
```

**Diagram sources**
- [pptx_pdf.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_pdf.js#L1-L8)
- [pptx_html.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_html.js#L1-L8)
- [pptx_txt.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_txt.js#L1-L8)
- [pptx_images.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_images.js#L1-L8)
- [pptx_odp.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_odp.js#L1-L8)
- [pptx_convertor.js:1-120](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L1-L120)
- [router.py:1-60](file://backend/tools/documents/pptx_convertor/router.py#L1-L60)
- [engine.py:1-60](file://backend/tools/documents/pptx_convertor/engine.py#L1-L60)

### File Organization
- **Frontend wrappers**: Each supported output has a small wrapper file that delegates to the shared PPTX conversion UI.
- **Shared frontend logic**: Handles file validation, thumbnail preview, settings panel, submission, SSE progress, and download.
- **Backend router**: Exposes one endpoint per target under `/api/pptx/{target}/convert`.
- **Engine**: Implements format-specific conversion logic and external subprocess orchestration.

**Section sources**
- [pptx_pdf.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_pdf.js#L1-L8)
- [pptx_html.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_html.js#L1-L8)
- [pptx_txt.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_txt.js#L1-L8)
- [pptx_images.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_images.js#L1-L8)
- [pptx_odp.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_odp.js#L1-L8)
- [pptx_convertor.js:1-200](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L1-L200)
- [router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [engine.py:1-471](file://backend/tools/documents/pptx_convertor/engine.py#L1-L471)

## Core Components

### Shared Frontend Conversion UI
The shared module manages the complete user workflow:

1. Validate that the selected file ends with `.pptx`.
2. Show an indeterminate scan indicator while attempting to extract the embedded slide thumbnail.
3. Render a slide thumbnail when available; otherwise show an SVG placeholder.
4. Display a settings panel containing:
   - File size badge.
   - Optional output filename input.
   - Target extension suffix.
   - Submit button.
5. On submit:
   - Clear the settings panel and thumbnail.
   - Build a default filename using the base name plus target extension.
   - POST the file and optional filename to the backend.
   - Connect to Server-Sent Events for live progress updates.
   - On completion, display a download link with the final filename.

Target-to-extension mapping is centralized so each tool wrapper only supplies a tool identifier.

**Section sources**
- [pptx_convertor.js:1-120](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L1-L120)
- [pptx_convertor.js:201-372](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L201-L372)

### Backend Router
The router defines six endpoints:

| Endpoint | Summary | Target | Output extension |
|---|---|---:|---|
| `POST /api/pptx/pdf/convert` | Convert PPTX to PDF | `pdf` | `.pdf` |
| `POST /api/pptx/html/convert` | Convert PPTX to HTML | `html` | `.html` |
| `POST /api/pptx/images/convert` | Convert PPTX to PNG images | `images` | `.zip` |
| `POST /api/pptx/odp/convert` | Convert PPTX to ODP | `odp` | `.odp` |
| `POST /api/pptx/txt/convert` | Convert PPTX to plain text | `txt` | `.txt` |
| `POST /api/pptx/repair/convert` | Repair/compress PPTX | `pptx` | `.pptx` |

Each endpoint accepts:

| Field | Type | Purpose |
|---|---|---|
| `file` | Form upload | Required PPTX file |
| `output_filename` | Optional string | Desired output filename |

The response is immediate: `{ "job_id": "<id>" }` with HTTP 202 Accepted. The frontend polls progress via SSE and downloads the result later.

For image output, the default filename appends `_images.zip`; for other formats, it uses the stem plus the appropriate extension.

**Section sources**
- [router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)

### PPTX Conversion Engine
The engine is responsible for:

- Resolving the correct external tool.
- Writing uploaded bytes to a temporary directory.
- Running LibreOffice or Pandoc as a subprocess.
- Handling timeouts, non-zero exit codes, and missing output files.
- Reporting progress through a job store.
- Returning converted bytes to the router.

Supported targets are divided into two groups:

| Group | Targets | Engine |
|---|---|---|
| LibreOffice targets | `pdf`, `html`, `odp`, `pptx`, `images` | LibreOffice headless |
| Pandoc targets | `txt` | Pandoc with `plain` output |

**Section sources**
- [engine.py:1-120](file://backend/tools/documents/pptx_convertor/engine.py#L1-L120)

## Architecture Overview
The end-to-end flow for a PPTX conversion request is asynchronous and event-driven.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend UI"
    participant API as "FastAPI Router"
    participant Job as "Job Executor"
    participant Eng as "PPTX Engine"
    participant Ext as "External Tools"

    User->>FE: Select PPTX file
    FE->>FE: Validate .pptx and build form data
    FE->>API: POST /api/pptx/{target}/convert
    API->>Job: Submit background job
    API-->>FE: { job_id }
    FE->>API: Connect to SSE progress stream
    Job->>Eng: convert_pptx(data, target, job_id)
    Eng->>Ext: Run LibreOffice or Pandoc
    Ext-->>Eng: Converted bytes
    Eng-->>Job: Return bytes
    Job-->>API: Mark job done with filename and MIME type
    API-->>FE: Progress events and completion state
    FE-->>User: Download converted file
```

**Diagram sources**
- [pptx_convertor.js:240-372](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L240-L372)
- [router.py:80-171](file://backend/tools/documents/pptx_convertor/router.py#L80-L171)
- [engine.py:380-471](file://backend/tools/documents/pptx_convertor/engine.py#L380-L471)

## Detailed Component Analysis

### PDF Conversion
#### Process Flow
PDF conversion uses LibreOffice headless to render the PPTX into a single PDF document.

```mermaid
flowchart TD
    Start(["convert_pptx(target='pdf')"]) --> FindLO["Find LibreOffice"]
    FindLO --> TempDir["Write input.pptx to temporary directory"]
    TempDir --> LOConvert["Run LibreOffice --convert-to pdf"]
    LOConvert --> CheckOutput{"PDF produced?"}
    CheckOutput -->|No| RaiseError["Raise RuntimeError"]
    CheckOutput -->|Yes| ReadBytes["Read output bytes"]
    ReadBytes --> End(["Return PDF bytes"])
```

**Diagram sources**
- [engine.py:220-270](file://backend/tools/documents/pptx_convertor/engine.py#L220-L270)

#### Slide-to-Page Mapping
LibreOffice performs the actual page layout work. The engine does not calculate slide dimensions, orientation, margins, or print quality itself; it delegates rendering to LibreOffice. Therefore:

- One slide generally becomes one PDF page.
- Orientation depends on how LibreOffice interprets the source slide layout.
- Backgrounds, colors, fonts, images, charts, and text formatting are preserved according to LibreOffice’s PPTX rendering capabilities.
- Animations are not part of static PDF output.

#### Configuration Notes
- No explicit DPI, page size, margin, or print-quality parameters are passed by this engine.
- Output naming follows LibreOffice conventions based on the input stem.
- Errors include LibreOffice exit code and captured stderr/stdout when available.

**Section sources**
- [engine.py:120-220](file://backend/tools/documents/pptx_convertor/engine.py#L120-L220)
- [engine.py:220-270](file://backend/tools/documents/pptx_convertor/engine.py#L220-L270)

### HTML Conversion
#### Process Flow
HTML conversion also uses LibreOffice headless, targeting HTML output.

```mermaid
flowchart TD
    Start(["convert_pptx(target='html')"]) --> FindLO["Find LibreOffice"]
    FindLO --> TempDir["Write input.pptx to temporary directory"]
    TempDir --> LOConvert["Run LibreOffice --convert-to html"]
    LOConvert --> CheckOutput{"HTML produced?"}
    CheckOutput -->|No| RaiseError["Raise RuntimeError"]
    CheckOutput -->|Yes| ReadBytes["Read output bytes"]
    ReadBytes --> End(["Return HTML bytes"])
```

**Diagram sources**
- [engine.py:220-270](file://backend/tools/documents/pptx_convertor/engine.py#L220-L270)

#### Navigation and Rendering Behavior
Because LibreOffice generates the HTML, the frontend does not implement custom navigation controls for HTML slides. Key implications:

- Slide structure is determined by LibreOffice’s HTML generator.
- Embedded media such as images, audio, video, and charts are handled by LibreOffice’s export pipeline.
- Fonts and styling depend on LibreOffice’s output and the browser environment.
- Animations do not translate into interactive HTML behavior because the output is static content.
- Responsive design is governed by the generated HTML and CSS rather than custom frontend logic.

**Section sources**
- [engine.py:220-270](file://backend/tools/documents/pptx_convertor/engine.py#L220-L270)

### Text Extraction
#### Process Flow
Text extraction uses Pandoc with the `plain` text writer.

```mermaid
flowchart TD
    Start(["convert_pptx(target='txt')"]) --> FindPandoc["Find Pandoc"]
    FindPandoc --> TempDir["Write input.pptx to temporary directory"]
    TempDir --> PandocCmd["Run Pandoc -t plain -o output.txt"]
    PandocCmd --> CheckRC{"Exit code zero?"}
    CheckRC -->|No| RaiseError["Raise RuntimeError"]
    CheckRC --> CheckFile{"output.txt exists?"}
    CheckFile -->|No| RaiseError
    CheckFile -->|Yes| ReadBytes["Read output bytes"]
    ReadBytes --> End(["Return plain text bytes"])
```

**Diagram sources**
- [engine.py:270-340](file://backend/tools/documents/pptx_convertor/engine.py#L270-L340)

#### Content Organization
Pandoc produces plain text. The engine does not add slide separators, numbering, bullet hierarchy normalization, or speaker notes handling beyond what Pandoc outputs. Users should expect:

- Linear text extracted from slides.
- Formatting reduced to plain text.
- No guaranteed slide-by-slide structure unless Pandoc inserts its own markers.
- Speaker notes availability depending on Pandoc’s PPTX reader behavior.
- Images and charts becoming textual descriptions or being omitted.

**Section sources**
- [engine.py:270-340](file://backend/tools/documents/pptx_convertor/engine.py#L270-L340)

### Image Generation
#### Process Flow
Image generation is a multi-stage pipeline:

1. Convert PPTX to PDF using LibreOffice.
2. Rasterize each PDF page to PNG.
3. Package all PNG files into a ZIP archive.

```mermaid
flowchart TD
    Start(["convert_pptx(target='images')"]) --> FindLO["Find LibreOffice"]
    FindLO --> Step1["PPTX → PDF via LibreOffice"]
    Step1 --> Step2["Rasterize PDF pages to PNG"]
    Step2 --> Step3["Zip all PNG files"]
    Step3 --> End(["Return ZIP bytes"])
```

**Diagram sources**
- [engine.py:340-471](file://backend/tools/documents/pptx_convertor/engine.py#L340-L471)

#### Rasterization Options
The engine tries two rasterization backends:

| Backend | Condition | Resolution behavior |
|---|---|---|
| `pdftoppm` from poppler-utils | Available on PATH | Uses `-r 150`, producing approximately 150 DPI PNGs |
| PyMuPDF (`fitz`) | Installed when `pdftoppm` is unavailable | Uses a 2.0 matrix scale, roughly equivalent to 144 DPI |

If neither backend is available, conversion fails with an error message recommending installation of poppler-utils or PyMuPDF.

#### Naming and Structure
- PNG files are written into a temporary `slides` directory.
- They are then added to a ZIP archive by sorted filename order.
- The returned ZIP contains these PNG files directly under the archive root.
- The frontend defaults the downloaded filename to `<presentation>_images.zip` unless overridden.

#### Fidelity Notes
- Visual fidelity depends first on LibreOffice’s PPTX-to-PDF rendering.
- Text sharpness depends on the chosen rasterizer and DPI.
- Complex vector graphics may lose interactivity because they become raster pixels.
- Animations are stripped because the output is static images.

**Section sources**
- [engine.py:340-471](file://backend/tools/documents/pptx_convertor/engine.py#L340-L471)
- [router.py:130-171](file://backend/tools/documents/pptx_convertor/router.py#L130-L171)

### ODP Conversion
#### Process Flow
ODP conversion uses LibreOffice with the Impress filter.

```mermaid
flowchart TD
    Start(["convert_pptx(target='odp')"]) --> FindLO["Find LibreOffice"]
    FindLO --> TempDir["Write input.pptx to temporary directory"]
    TempDir --> LOConvert["Run LibreOffice --convert-to odp:impress8"]
    LOConvert --> CheckOutput{"ODP produced?"}
    CheckOutput -->|No| RaiseError["Raise RuntimeError"]
    CheckOutput -->|Yes| ReadBytes["Read output bytes"]
    ReadBytes --> End(["Return ODP bytes"])
```

**Diagram sources**
- [engine.py:30-60](file://backend/tools/documents/pptx_convertor/engine.py#L30-L60)
- [engine.py:220-270](file://backend/tools/documents/pptx_convertor/engine.py#L220-L270)

#### Compatibility and Feature Mapping
- The LibreOffice format map uses `odp:impress8`, indicating an Impress-based OpenDocument Presentation conversion.
- Slide layouts, text, images, and basic drawing objects are expected to map to ODP structures through LibreOffice.
- Advanced PowerPoint-only features may be approximated or lost depending on LibreOffice’s import/export support.
- Animations are not meaningful in ODP the same way they are in modern PowerPoint; they are not part of the static ODP representation produced here.
- Font embedding and theme preservation depend on LibreOffice’s ODP exporter.

**Section sources**
- [engine.py:30-60](file://backend/tools/documents/pptx_convertor/engine.py#L30-L60)
- [engine.py:220-270](file://backend/tools/documents/pptx_convertor/engine.py#L220-L270)

### PPTX Repair and Compression
Although not one of the five requested output formats, the repair endpoint is useful for understanding how the engine handles PPTX internals.

#### Embedded Image Re-encoding Strategy
When repairing or re-saving a PPTX:

1. Open the PPTX as a ZIP archive.
2. Iterate every entry.
3. For raster images under `ppt/media/`:
   - Open with Pillow.
   - Normalize color mode to RGB.
   - Flatten alpha channels onto a white background.
   - Skip images smaller than 32×32 pixels.
   - Re-encode as JPEG at quality 75.
   - Replace the original entry only if the re-encoded size is smaller.
4. Write every entry into a new ZIP with maximum deflate compression level.

```mermaid
flowchart TD
    Start(["Open PPTX ZIP"]) --> Iterate["Iterate ZIP entries"]
    Iterate --> IsMedia{"Is raster image under ppt/media/?"}
    IsMedia -->|No| CopyVerbatim["Copy entry verbatim"]
    IsMedia -->|Yes| LoadImg["Load image with Pillow"]
    LoadImg --> Normalize["Normalize to RGB and flatten alpha"]
    Normalize --> SizeCheck{"Width × Height ≥ 32×32?"}
    SizeCheck -->|No| CopyVerbatim
    SizeCheck -->|Yes| Encode["Re-encode as JPEG quality 75"]
    Encode --> Smaller{"Smaller than original?"}
    Smaller -->|Yes| WriteNew["Write re-encoded entry"]
    Smaller -->|No| CopyVerbatim
    CopyVerbatim --> Next["Next entry"]
    WriteNew --> Next
    Next --> Done(["Return compressed PPTX"])
```

**Diagram sources**
- [engine.py:120-220](file://backend/tools/documents/pptx_convertor/engine.py#L120-L220)

**Section sources**
- [engine.py:120-220](file://backend/tools/documents/pptx_convertor/engine.py#L120-L220)
- [engine.py:220-270](file://backend/tools/documents/pptx_convertor/engine.py#L220-L270)

## Dependency Analysis

```mermaid
graph LR
    FE["Frontend tool files"] --> BaseJS["pptx_convertor.js"]
    BaseJS --> Router["router.py"]
    Router --> Engine["engine.py"]
    Engine --> LO["LibreOffice"]
    Engine --> PDFTOPPM["pdftoppm"]
    Engine --> FITZ["PyMuPDF"]
    Engine --> PANDOC["Pandoc"]
```

**Diagram sources**
- [pptx_pdf.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_pdf.js#L1-L8)
- [pptx_html.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_html.js#L1-L8)
- [pptx_txt.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_txt.js#L1-L8)
- [pptx_images.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_images.js#L1-L8)
- [pptx_odp.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_odp.js#L1-L8)
- [pptx_convertor.js:1-120](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L1-L120)
- [router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [engine.py:1-471](file://backend/tools/documents/pptx_convertor/engine.py#L1-L471)

### Coupling
- Frontend tool files are decoupled from conversion logic; they only pass tool identifiers to the shared UI.
- The router is loosely coupled to the engine through function imports and target strings.
- The engine is tightly coupled to external tools but isolates their invocation in private helper functions.

### External Dependencies
| Dependency | Required By | Purpose |
|---|---|---|
| LibreOffice | `pdf`, `html`, `odp`, `pptx`, `images` | PPTX rendering and format conversion |
| pdftoppm | `images` | High-quality PDF-to-PNG rasterization |
| PyMuPDF | `images` | Fallback rasterization when pdftoppm is absent |
| Pandoc | `txt` | Plain-text extraction from PPTX |
| Pillow | PPTX compression path | Image loading, color-mode conversion, and JPEG re-encoding |

**Section sources**
- [engine.py:1-120](file://backend/tools/documents/pptx_convertor/engine.py#L1-L120)
- [engine.py:340-471](file://backend/tools/documents/pptx_convertor/engine.py#L340-L471)

## Performance Considerations

### Batch Processing
The backend uses a job executor and thread-pool worker to run conversions asynchronously. The frontend submits one file per request and tracks progress through SSE. While individual requests are independent, the shared job executor can process multiple jobs concurrently.

Practical implications:

- Large presentations may hold memory while being processed.
- A queue of large PPTX files can compete for CPU, disk I/O, and external tool resources.
- The UI remains responsive because heavy work runs off the main frontend thread and backend worker pool.

**Section sources**
- [router.py:1-60](file://backend/tools/documents/pptx_convertor/router.py#L1-L60)
- [pptx_convertor.js:240-372](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L240-L372)

### High-Resolution Images and Complex Graphics
- PDF and HTML conversion performance depends mainly on LibreOffice rendering time.
- Image generation adds a second transformation step: PPTX → PDF → PNG.
- The image pipeline creates temporary directories, writes intermediate PDFs and PNGs, and builds a ZIP archive.
- PPTX repair compresses every ZIP entry and may re-encode many embedded raster images.

Recommendations:

- Prefer PDF or HTML over full image generation when only document-style output is needed.
- Avoid excessive simultaneous conversions on systems with limited RAM or slow disks.
- Use PPTX repair selectively; re-encoding every embedded image can increase processing time.

**Section sources**
- [engine.py:120-220](file://backend/tools/documents/pptx_convertor/engine.py#L120-L220)
- [engine.py:340-471](file://backend/tools/documents/pptx_convertor/engine.py#L340-L471)

### Animation Handling
All requested output formats are static:

- PDF: animations are not represented.
- HTML: animations are not translated into interactive behavior.
- Text: animations have no textual meaning and are ignored.
- Images: animations are flattened into still frames; only the rendered slide appears.
- ODP: animation metadata is not the focus of this converter’s output contract.

Animation stripping is therefore implicit in the choice of static output formats.

[No sources needed since this section summarizes previously analyzed behavior]

### Font Embedding Strategies
The current engine does not explicitly configure font embedding for any target. Font handling is delegated to:

- LibreOffice for PDF, HTML, ODP, and PPTX repair.
- Pandoc for plain text, where fonts are irrelevant.
- pdftoppm or PyMuPDF for image rasterization, where text becomes pixels.

If font substitution occurs in PDFs or HTML, the issue is likely due to LibreOffice’s rendering environment rather than the frontend or router.

**Section sources**
- [engine.py:220-270](file://backend/tools/documents/pptx_convertor/engine.py#L220-L270)
- [engine.py:270-340](file://backend/tools/documents/pptx_convertor/engine.py#L270-L340)
- [engine.py:340-471](file://backend/tools/documents/pptx_convertor/engine.py#L340-L471)

## Troubleshooting Guide

### Missing External Tools
| Symptom | Likely Cause | Resolution |
|---|---|---|
| Conversion raises an error about LibreOffice | LibreOffice is not installed or not discoverable | Install LibreOffice and ensure it is available on PATH |
| Image conversion fails with a message about pdftoppm or PyMuPDF | Neither rasterizer is available | Install poppler-utils (`pdftoppm`) or install PyMuPDF |
| Text conversion fails about Pandoc | Pandoc is not installed or not discoverable | Install Pandoc and ensure it is available on PATH |

**Section sources**
- [engine.py:220-270](file://backend/tools/documents/pptx_convertor/engine.py#L220-L270)
- [engine.py:270-340](file://backend/tools/documents/pptx_convertor/engine.py#L270-L340)
- [engine.py:340-471](file://backend/tools/documents/pptx_convertor/engine.py#L340-L471)

### Timeouts
LibreOffice conversions have a 300-second timeout; Pandoc conversions have a 120-second timeout. Very large presentations, complex charts, or slow disks may exceed these limits.

Recommended actions:

- Close other applications to free CPU and memory.
- Reduce presentation complexity before conversion.
- Retry after ensuring sufficient disk space and RAM.

**Section sources**
- [engine.py:1-60](file://backend/tools/documents/pptx_convertor/engine.py#L1-L60)
- [engine.py:220-340](file://backend/tools/documents/pptx_convertor/engine.py#L220-L340)

### Non-Zero Exit Codes
LibreOffice and Pandoc errors include the exit code and captured stderr/stdout when available. Useful diagnostics include:

- Corrupted PPTX files.
- Unsupported or damaged media inside the presentation.
- Missing fonts or external resources referenced by the presentation.
- Permission issues writing to temporary directories.

**Section sources**
- [engine.py:120-220](file://backend/tools/documents/pptx_convertor/engine.py#L120-L220)
- [engine.py:220-340](file://backend/tools/documents/pptx_convertor/engine.py#L220-L340)

### Output File Not Found
If LibreOffice or Pandoc exits successfully but does not produce the expected file, the engine searches for alternative candidates with the correct extension. If none exist, it raises a runtime error.

Likely causes:

- Unexpected output naming by the external tool.
- Temporary directory cleanup or permission problems.
- External tool version incompatibility.

**Section sources**
- [engine.py:220-270](file://backend/tools/documents/pptx_convertor/engine.py#L220-L270)
- [engine.py:270-340](file://backend/tools/documents/pptx_convertor/engine.py#L270-L340)

### Visual Fidelity Issues Across Formats
| Format | Common Fidelity Concern | Explanation |
|---|---|---|
| PDF | Slight font differences, spacing changes, or color shifts | Rendering depends on LibreOffice and the operating system’s font stack |
| HTML | Layout differences between browsers | Generated HTML/CSS is interpreted by the browser |
| Text | Loss of formatting and visual structure | Plain text cannot represent rich formatting |
| Images | Blurry or pixelated text | Depends on rasterizer resolution (~150 DPI for pdftoppm, ~144 DPI for PyMuPDF fallback) |
| ODP | Approximation of PowerPoint-only features | LibreOffice maps PPTX to OpenDocument structures |

**Section sources**
- [engine.py:220-471](file://backend/tools/documents/pptx_convertor/engine.py#L220-L471)

## Practical Examples

### Business Presentations to PDF Reports
Use the PDF target to produce printable, shareable reports from marketing decks, quarterly reviews, or project proposals. Because LibreOffice renders the entire presentation into PDF, the result is suitable for archival and printing workflows.

Steps:

1. Open the PPTX PDF tool.
2. Drop the business presentation.
3. Optionally set an output filename such as `Q3_Report.pdf`.
4. Submit and wait for the SSE progress to reach completion.
5. Download the generated PDF.

**Section sources**
- [pptx_pdf.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_pdf.js#L1-L8)
- [pptx_convertor.js:201-372](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L201-L372)
- [router.py:80-120](file://backend/tools/documents/pptx_convertor/router.py#L80-L120)
- [engine.py:220-270](file://backend/tools/documents/pptx_convertor/engine.py#L220-L270)

### HTML Slideshows for Web Viewing
Use the HTML target to create a static slideshow that can be opened in a browser. This is useful for documentation sites, archived presentations, or environments where PDF viewers are unavailable.

Steps:

1. Open the PPTX HTML tool.
2. Drop the presentation.
3. Submit the conversion.
4. Open the resulting HTML file in a web browser.

Note that navigation behavior and responsiveness are controlled by LibreOffice’s generated HTML rather than custom frontend controls.

**Section sources**
- [pptx_html.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_html.js#L1-L8)
- [pptx_convertor.js:201-372](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L201-L372)
- [engine.py:220-270](file://backend/tools/documents/pptx_convertor/engine.py#L220-L270)

### Extracting Presentation Content for Documentation
Use the Text target to pull slide content into a searchable plain-text document. This is ideal for indexing, search, or feeding presentation content into documentation pipelines.

Steps:

1. Open the PPTX TXT tool.
2. Drop the presentation.
3. Submit the conversion.
4. Review the plain text output.

Expect linear text without rich formatting, and treat slide boundaries as dependent on Pandoc’s output.

**Section sources**
- [pptx_txt.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_txt.js#L1-L8)
- [pptx_convertor.js:201-372](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L201-L372)
- [engine.py:270-340](file://backend/tools/documents/pptx_convertor/engine.py#L270-L340)

### Generating Image Galleries from Slide Decks
Use the Images target to create a ZIP archive containing one PNG per slide. This works well for thumbnails, galleries, or downstream image processing.

Steps:

1. Open the PPTX Images tool.
2. Drop the presentation.
3. Submit the conversion.
4. Download and unzip the resulting ZIP file.

Expected resolution:

- Approximately 150 DPI when `pdftoppm` is available.
- Approximately 144 DPI when falling back to PyMuPDF.

**Section sources**
- [pptx_images.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_images.js#L1-L8)
- [pptx_convertor.js:201-372](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L201-L372)
- [router.py:130-171](file://backend/tools/documents/pptx_convertor/router.py#L130-L171)
- [engine.py:340-471](file://backend/tools/documents/pptx_convertor/engine.py#L340-L471)

### Migrating to OpenDocument Format
Use the ODP target to migrate a PowerPoint presentation into OpenDocument Presentation. This is suitable for teams moving toward LibreOffice-compatible workflows.

Steps:

1. Open the PPTX ODP tool.
2. Drop the presentation.
3. Submit the conversion.
4. Open the resulting ODP file in LibreOffice Impress or compatible software.

Be aware that some PowerPoint-only features may be approximated during the format mapping.

**Section sources**
- [pptx_odp.js:1-8](file://frontend/tools/documents/pptx_convertor/pptx_odp.js#L1-L8)
- [pptx_convertor.js:201-372](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js#L201-L372)
- [router.py:120-130](file://backend/tools/documents/pptx_convertor/router.py#L120-L130)
- [engine.py:30-60](file://backend/tools/documents/pptx_convertor/engine.py#L30-L60)

## Conclusion
The PPTX conversion tools provide a clean separation between frontend interaction, routing, and backend processing. LibreOffice is the primary rendering engine for PDF, HTML, ODP, and image intermediates, while Pandoc handles plain-text extraction. The image pipeline adds rasterization through pdftoppm or PyMuPDF, and the PPTX repair path demonstrates careful handling of embedded media and ZIP compression.

For most users:

- Choose PDF for print-ready reports.
- Choose HTML for browser-viewable slides.
- Choose Text for content extraction.
- Choose Images for slide galleries.
- Choose ODP for OpenDocument migration.

Visual fidelity and advanced layout behavior are delegated to the external engines, so troubleshooting should focus on those dependencies, system fonts, presentation complexity, and resource constraints.