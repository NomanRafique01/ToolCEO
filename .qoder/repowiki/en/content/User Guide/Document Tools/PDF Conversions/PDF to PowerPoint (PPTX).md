# PDF to PowerPoint (PPTX)

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py)
- [router.py](file://backend/tools/documents/pdf_convertor/pdf_ppt/router.py)
- [pdf_engine.py](file://backend/converters/pdf_engine.py)
- [pdf_converter.py](file://backend/converters/pdf_converter.py)
- [pdf_conversions.py](file://backend/routers/pdf_conversions.py)
- [pdf_ppt.js](file://frontend/tools/documents/pdf_convertor/pdf_ppt/pdf_ppt.js)
- [pdf_ppt.css](file://frontend/tools/documents/pdf_convertor/pdf_ppt/pdf_ppt.css)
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
This document explains the PDF to PowerPoint conversion functionality implemented in this repository. The converter transforms each page of a PDF into one editable PowerPoint slide by rendering the page as an image and embedding that image onto a blank slide. It is designed for users who want quick, visually faithful PPTX output from PDFs such as presentation materials, report summaries, and infographic-style documents.

Important characteristics:
- Each PDF page becomes exactly one PowerPoint slide.
- Slide dimensions are selected based on the first page’s aspect ratio.
- Pages are rendered at 150 DPI or higher for small pages.
- Text, images, charts, diagrams, and shapes in the PDF are preserved visually as part of the rasterized page image. They are not extracted as editable text or vector objects.
- Animated elements and custom fonts are not reconstructed as native PowerPoint animations or embedded fonts; they appear as part of the rendered image.

## Project Structure
The PDF-to-PowerPoint feature spans frontend UI code, backend API routing, and a dedicated conversion engine.

```mermaid
graph TB
    Client["Browser UI<br/>pdf_ppt.js"] --> Router["FastAPI Router<br/>router.py"]
    Router --> Engine["Conversion Engine<br/>engine.py"]
    Engine --> PyMuPDF["PyMuPDF / fitz<br/>page rendering"]
    Engine --> pythonpptx["python-pptx<br/>slide creation"]
    Engine --> ZipLib["Python ZIP utilities<br/>thumbnail cleanup"]
    Router --> JobSystem["Job Store + Executor<br/>progress, SSE, download"]
```

**Diagram sources**
- [pdf_ppt.js:201-357](file://frontend/tools/documents/pdf_convertor/pdf_ppt/pdf_ppt.js#L201-L357)
- [router.py:1-133](file://backend/tools/documents/pdf_convertor/pdf_ppt/router.py#L1-L133)
- [engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)

The broader PDF conversion ecosystem also includes generic converters and tools:
- Generic PDF conversions such as PDF to DOCX, HTML, TXT, images, and reverse flows are handled elsewhere.
- PDF manipulation tools such as merging, splitting, compression, rotation, and watermarking live in shared PDF utilities.

**Section sources**
- [pdf_ppt.js:1-357](file://frontend/tools/documents/pdf_convertor/pdf_ppt/pdf_ppt.js#L1-L357)
- [router.py:1-133](file://backend/tools/documents/pdf_convertor/pdf_ppt/router.py#L1-L133)
- [engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)
- [pdf_converter.py:1-248](file://backend/converters/pdf_converter.py#L1-L248)
- [pdf_engine.py:1-316](file://backend/converters/pdf_engine.py#L1-L316)
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)

## Core Components
- Backend conversion engine: Renders PDF pages and builds PPTX files.
- Backend router: Exposes REST endpoints for preview information and async conversion jobs.
- Frontend workflow: Shows file selection, preview thumbnail, settings panel, progress updates, and download handling.
- Shared PDF utilities: Provide general PDF operations used by other tools.

Key responsibilities:
- Page-to-slide mapping: one page equals one slide.
- Aspect-ratio-based slide sizing.
- Rasterization through PyMuPDF.
- Slide assembly through python-pptx.
- Progress reporting through a job system with Server-Sent Events.

**Section sources**
- [engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)
- [router.py:1-133](file://backend/tools/documents/pdf_convertor/pdf_ppt/router.py#L1-L133)
- [pdf_ppt.js:1-357](file://frontend/tools/documents/pdf_convertor/pdf_ppt/pdf_ppt.js#L1-L357)

## Architecture Overview
The PDF-to-PPTX flow follows a client-server pattern with asynchronous processing.

```mermaid
sequenceDiagram
    participant User as "User"
    participant UI as "Frontend pdf_ppt.js"
    participant API as "Backend router.py"
    participant Job as "Job System"
    participant Engine as "Engine engine.py"
    participant PPTX as "python-pptx"
    participant FitZ as "PyMuPDF fitz"

    User->>UI: Select PDF file
    UI->>API: POST /api/pdf/ppt/info
    API->>Engine: get_pdf_info()
    Engine->>FitZ: Open PDF and render first-page thumbnail
    FitZ-->>Engine: Thumbnail bytes
    Engine-->>API: {page_count, file_size, thumbnail}
    API-->>UI: JSON response

    User->>UI: Click Convert to PPT
    UI->>API: POST /api/pdf/ppt/convert
    API->>Job: Create job and submit conversion task
    Job->>Engine: convert_pdf_to_ppt(data, password, job_id)
    Engine->>FitZ: Render each page at selected DPI
    Engine->>PPTX: Create slides and insert full-bleed images
    Engine-->>Job: PPTX bytes
    Job-->>UI: SSE progress events
    UI->>API: Download /api/download/{job_id}
    API-->>UI: .pptx file
```

**Diagram sources**
- [pdf_ppt.js:201-357](file://frontend/tools/documents/pdf_convertor/pdf_ppt/pdf_ppt.js#L201-L357)
- [router.py:1-133](file://backend/tools/documents/pdf_convertor/pdf_ppt/router.py#L1-L133)
- [engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)

## Detailed Component Analysis

### Conversion Engine
The engine is responsible for:
- Opening PDFs and validating passwords.
- Computing slide dimensions from the first page.
- Rendering each page to JPEG bytes.
- Creating blank slides and inserting full-bleed images.
- Removing the default placeholder thumbnail so operating systems show the registered application icon for `.pptx` files.

#### Slide Size Strategy
Slide size selection uses the first PDF page’s aspect ratio:
- If the aspect ratio is close to 16:9 within tolerance, use widescreen dimensions.
- If it is close to 4:3 within tolerance, use standard dimensions.
- Otherwise, match the exact aspect ratio while constraining the longest side to a fixed width or height.

This strategy avoids black bars for common document layouts while preserving unusual ratios.

#### DPI Strategy
- Default render resolution is 150 DPI.
- Small pages receive 200 DPI when their long side is below a threshold, improving sharpness on high-DPI displays.

#### Image Placement Strategy
Each page is converted to a JPEG image and placed on a blank slide covering the entire slide area. No margins are applied, so the visual layout matches the original PDF page.

```mermaid
flowchart TD
    Start(["Start convert_pdf_to_ppt"]) --> OpenPDF["Open PDF and validate password"]
    OpenPDF --> CheckPages{"Has pages?"}
    CheckPages -->|No| Error["Raise error"]
    CheckPages -->|Yes| FirstPage["Read first page dimensions"]
    FirstPage --> SlideDims["Compute slide width and height"]
    SlideDims --> DPI["Choose render DPI"]
    DPI --> BuildPRS["Create Presentation object"]
    BuildPRS --> LoopPages["For each PDF page"]
    LoopPages --> Render["Render page to JPEG"]
    Render --> AddSlide["Add blank slide"]
    AddSlide --> InsertImage["Insert full-bleed image"]
    InsertImage --> NextPage{"More pages?"}
    NextPage -->|Yes| LoopPages
    NextPage -->|No| Save["Save PPTX bytes"]
    Save --> CleanThumb["Strip placeholder thumbnail"]
    CleanThumb --> Done(["Return PPTX bytes"])
```

**Diagram sources**
- [engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)

**Section sources**
- [engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)

### Backend Router
The router exposes two endpoints:
- `/api/pdf/ppt/info`: Synchronous endpoint returning page count, file size, and a base64 JPEG thumbnail of the first page.
- `/api/pdf/ppt/convert`: Asynchronous endpoint that enqueues a conversion job and returns a job ID.

It handles:
- Input validation and filename normalization.
- Password forwarding for encrypted PDFs.
- Progress milestones: start, per-page updates, near completion, and completion.
- Error categorization for user-facing messages.

```mermaid
sequenceDiagram
    participant UI as "Frontend"
    participant Router as "router.py"
    participant Jobs as "jobs store"
    participant Executor as "job_executor"
    participant Engine as "engine.py"

    UI->>Router: POST /api/pdf/ppt/convert
    Router->>Jobs: create_job()
    Router->>Executor: submit(_run_job, job_id, convert_pdf_to_ppt)
    Executor->>Engine: convert_pdf_to_ppt(data, password, job_id)
    Engine->>Jobs: set_progress(10..95)
    Engine-->>Executor: PPTX bytes
    Executor->>Jobs: set_done(job_id, pptx_bytes, filename, media_type)
    UI->>Router: GET /api/progress/{job_id} via SSE
    Router-->>UI: Progress events
    UI->>Router: Download completed file
```

**Diagram sources**
- [router.py:1-133](file://backend/tools/documents/pdf_convertor/pdf_ppt/router.py#L1-L133)
- [engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)

**Section sources**
- [router.py:1-133](file://backend/tools/documents/pdf_convertor/pdf_ppt/router.py#L1-L133)

### Frontend Workflow
The frontend provides:
- File validation to accept only PDF files.
- A scan phase calling `/api/pdf/ppt/info`, with fallback to offline PDF parsing when the server is unavailable.
- A settings panel showing page count, file size, optional output filename, and a Convert button.
- An async conversion flow using fetch and Server-Sent Events.
- Progress synchronization, error display, and final download integration.

```mermaid
flowchart TD
    Pick["Pick PDF file"] --> Validate["Validate PDF extension and MIME type"]
    Validate --> Scan["Call /api/pdf/ppt/info"]
    Scan --> InfoOK{"Info response OK?"}
    InfoOK -->|Yes| ShowPanel["Show thumbnail and settings panel"]
    InfoOK -->|No| Offline["Try offline PDF info"]
    Offline --> OfflineOK{"Offline info available?"}
    OfflineOK -->|No| ShowError["Show error"]
    OfflineOK -->|Yes| ShowPanel
    ShowPanel --> Submit["Submit conversion job"]
    Submit --> SSE["Subscribe to SSE progress"]
    SSE --> Running["Update progress bar"]
    Running --> Done{"Job done?"}
    Done -->|No| Running
    Done -->|Yes| Download["Show download button"]
```

**Diagram sources**
- [pdf_ppt.js:201-357](file://frontend/tools/documents/pdf_convertor/pdf_ppt/pdf_ppt.js#L201-L357)

**Section sources**
- [pdf_ppt.js:1-357](file://frontend/tools/documents/pdf_convertor/pdf_ppt/pdf_ppt.js#L1-L357)
- [pdf_ppt.css:1-111](file://frontend/tools/documents/pdf_convertor/pdf_ppt/pdf_ppt.css#L1-L111)

### Supported Content Types and Layout Handling
Because each PDF page is rasterized into a single image and embedded as a full-bleed slide background, supported content types include:
- Text blocks
- Images
- Charts
- Diagrams
- Basic shapes
- Multi-column layouts
- Overlapping elements

All of these are preserved visually because they become part of the rendered page image. However, they are not parsed into editable PowerPoint text boxes, vector shapes, or chart objects.

```mermaid
classDiagram
    class PDFPage {
        +text_blocks
        +images
        +charts
        +diagrams
        +shapes
        +columns
        +overlaps
    }
    class RasterizedSlide {
        +jpeg_image
        +full_bleed_placement
        +no_editable_elements
    }
    PDFPage --> RasterizedSlide : "rendered as image"
```

**Diagram sources**
- [engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)

**Section sources**
- [engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)

### Challenges and Limitations
- Custom fonts: Fonts are not embedded as editable font resources. Text appears as part of the rendered image. If the source PDF already contains correctly displayed glyphs, the result will look correct; if not, the rendered text may be missing or substituted.
- Vector graphics: Vector paths, strokes, gradients, and effects are flattened into pixels. They remain visually similar but lose vector editability.
- Color schemes: Colors are preserved according to the PDF rendering pipeline and JPEG quality setting. Very subtle gradients may compress slightly depending on JPEG encoding.
- Animated elements: Animations, transitions, and interactive elements are not carried over. Only the static visual state of each page is captured.
- Editable structure: Text is not converted into editable text boxes. Shapes are not converted into editable vector shapes. Complex layouts are preserved visually but not semantically.

These limitations are inherent to the chosen approach of image-based slide construction.

**Section sources**
- [engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)

### Examples of Typical Conversions
- Presentation materials: Slides with titles, bullet points, logos, and images convert well because the layout is preserved visually on each slide.
- Report summaries: Reports with headings, paragraphs, tables, and figures retain their visual structure, though table cells and figures become part of the slide image.
- Infographic-style PDFs: Infographics benefit from the rasterized approach because complex illustrations, icons, and multi-column arrangements are captured as complete visuals.

Post-conversion editing should focus on replacing or adjusting individual slides rather than editing underlying text or vectors.

[No sources needed since this section provides conceptual usage guidance]

## Dependency Analysis
The PDF-to-PPTX feature depends on several libraries and subsystems:

```mermaid
graph TB
    Engine["engine.py"] --> FitZ["PyMuPDF / fitz"]
    Engine --> PPTX["python-pptx"]
    Engine --> ZipLib["zipfile"]
    Router["router.py"] --> Engine
    Router --> Jobs["jobs store"]
    Router --> Executor["job_executor"]
    UI["pdf_ppt.js"] --> Router
```

**Diagram sources**
- [engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)
- [router.py:1-133](file://backend/tools/documents/pdf_convertor/pdf_ppt/router.py#L1-L133)
- [pdf_ppt.js:1-357](file://frontend/tools/documents/pdf_convertor/pdf_ppt/pdf_ppt.js#L1-L357)

Other related PDF components in the project:
- `pdf_converter.py` implements conversions such as PDF to DOCX, HTML, TXT, images, and reverse flows through Pandoc and LibreOffice.
- `pdf_engine.py` provides PDF manipulation functions such as merge, split, chunk, compress, rotate, and watermark.
- `pdf_conversions.py` routes generic PDF conversion endpoints and integrates them with the job system.

These are separate from the PPTX conversion path but share concepts like external tool invocation, temporary files, and job-based execution.

**Section sources**
- [pdf_converter.py:1-248](file://backend/converters/pdf_converter.py#L1-L248)
- [pdf_engine.py:1-316](file://backend/converters/pdf_engine.py#L1-L316)
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)

## Performance Considerations
- Resolution choice: 150 DPI balances quality and file size. Small pages use 200 DPI for sharper results, which increases image size.
- JPEG compression: The engine renders pages to JPEG with controlled quality. Higher quality improves appearance but increases PPTX size.
- Slide image size: Because each slide contains a full-bleed image, large PDFs can produce large PPTX files.
- Page count scaling: Processing time grows linearly with the number of pages because each page is rendered and inserted.
- Memory usage: The engine opens the PDF once, processes pages sequentially, and serializes the presentation at the end.
- Thumbnail cleanup: Removing the placeholder thumbnail avoids extra package entries but adds a small ZIP-processing step.

Optimization recommendations:
- For very large PDFs, consider reducing DPI or preprocessing PDFs to remove unnecessary high-resolution assets.
- Batch multiple conversions carefully to avoid overwhelming the worker pool.
- Monitor generated PPTX sizes and adjust expectations for highly detailed infographics.

**Section sources**
- [engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)

## Troubleshooting Guide
Common issues and resolutions:

- Password-protected PDF:
  - Symptom: Conversion fails with a value-related error about encryption.
  - Cause: The PDF requires a password and none was provided.
  - Resolution: Supply the password through the frontend input or backend form field.

- Empty PDF:
  - Symptom: Conversion raises an error indicating no pages.
  - Cause: The PDF has zero pages.
  - Resolution: Use a valid PDF with at least one page.

- Missing dependencies:
  - Symptom: Runtime error indicating python-pptx is not installed.
  - Cause: The Python environment lacks the required presentation library.
  - Resolution: Install python-pptx in the backend environment.

- Slow conversion:
  - Symptom: Long processing time for large PDFs.
  - Cause: Many pages and high-resolution rendering.
  - Resolution: Reduce expected output quality or preprocess the PDF to smaller pages.

- Large output file:
  - Symptom: Generated PPTX is unexpectedly large.
  - Cause: High DPI, high-quality JPEG, or many slides.
  - Resolution: Adjust DPI strategy or reduce image-heavy content before conversion.

- Frontend connection errors:
  - Symptom: SSE connection lost or upload failed.
  - Cause: Backend server not running or network issue.
  - Resolution: Verify the backend is accessible and restart if necessary.

**Section sources**
- [engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)
- [router.py:1-133](file://backend/tools/documents/pdf_convertor/pdf_ppt/router.py#L1-L133)
- [pdf_ppt.js:201-357](file://frontend/tools/documents/pdf_convertor/pdf_ppt/pdf_ppt.js#L201-L357)

## Conclusion
The PDF-to-PowerPoint conversion in this repository prioritizes visual fidelity and simplicity. By rasterizing each PDF page and placing it as a full-bleed image on a blank slide, it reliably preserves layouts, colors, images, charts, and diagrams without requiring semantic parsing of complex PDF structures. The trade-off is that output slides are not structurally editable: text remains part of the image, shapes are not vector objects, and animations are not transferred.

For most presentation materials, report summaries, and infographic-style PDFs, this approach produces clean, ready-to-present PPTX files. Post-conversion editing should focus on slide replacement, layout adjustments, and selective rework where strict editability is required.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### API Endpoints Summary
- `POST /api/pdf/ppt/info`
  - Purpose: Return page count, file size, and first-page thumbnail.
  - Inputs: PDF file, optional password.
  - Response: JSON with page metadata and thumbnail.

- `POST /api/pdf/ppt/convert`
  - Purpose: Start an asynchronous PDF-to-PPTX conversion.
  - Inputs: PDF file, optional password, optional output filename.
  - Response: Job ID.
  - Follow-up: SSE progress and download endpoint.

**Section sources**
- [router.py:1-133](file://backend/tools/documents/pdf_convertor/pdf_ppt/router.py#L1-L133)

### Related PDF Tools and Converters
- Generic PDF conversions: DOCX, HTML, TXT, images, Markdown to PDF, and reverse flows.
- PDF manipulation: Merge, split, chunk, compress, rotate, watermark.

These are useful complements when preparing or post-processing PDFs around the PPTX conversion workflow.

**Section sources**
- [pdf_converter.py:1-248](file://backend/converters/pdf_converter.py#L1-L248)
- [pdf_engine.py:1-316](file://backend/converters/pdf_engine.py#L1-L316)
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)