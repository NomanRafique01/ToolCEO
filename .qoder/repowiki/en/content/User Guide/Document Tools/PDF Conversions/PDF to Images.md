# PDF to Images

<cite>
**Referenced Files in This Document**
- [pdf_converter.py](file://backend/converters/pdf_converter.py)
- [pdf_engine.py](file://backend/converters/pdf_engine.py)
- [pdf_conversions.py](file://backend/routers/pdf_conversions.py)
- [pdf_tools.py](file://backend/routers/pdf_tools.py)
- [pdf_images.js](file://frontend/tools/documents/pdf_convertor/pdf_images/pdf_images.js)
- [images_pdf.js](file://frontend/tools/documents/pdf_convertor/images_pdf/images_pdf.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Output Formats, Resolution, and Quality](#output-formats-resolution-and-quality)
7. [Batch Processing, Page Ranges, and Custom Sizing](#batch-processing-page-ranges-and-custom-sizing)
8. [Content-Type Handling](#content-type-handling)
9. [Use Cases and Recommended Settings](#use-cases-and-recommended-settings)
10. [Performance Considerations](#performance-considerations)
11. [Troubleshooting Guide](#troubleshooting-guide)
12. [Conclusion](#conclusion)

## Introduction
This document explains how the application converts PDFs into image files. The implementation uses PyMuPDF for rendering PDF pages into raster images and exposes both a backend API and a frontend workflow. The primary output is a ZIP archive containing one JPEG image per page. A separate OCR pipeline renders pages as PNG images internally before sending them to Tesseract for text extraction.

The current PDF-to-image path:
- Accepts a single uploaded PDF.
- Renders every page at a configurable DPI.
- Encodes each page as a JPEG.
- Packages all page images into a ZIP file.
- Returns the ZIP through an asynchronous job pipeline with server-sent events progress tracking.

## Project Structure
The PDF-to-image functionality spans backend converters, routers, and frontend JavaScript modules.

```mermaid
graph TB
  subgraph "Frontend"
    FE_PDF_IMAGES["frontend/tools/documents/pdf_convertor/pdf_images/pdf_images.js"]
    FE_IMAGES_PDF["frontend/tools/documents/pdf_convertor/images_pdf/images_pdf.js"]
  end

  subgraph "Backend"
    RC_CONV["backend/routers/pdf_conversions.py"]
    RC_TOOLS["backend/routers/pdf_tools.py"]
    CV_CONVERTER["backend/converters/pdf_converter.py"]
    CV_ENGINE["backend/converters/pdf_engine.py"]
  end

  subgraph "External Tools"
    FITZ["PyMuPDF (fitz)"]
    TESS["Tesseract + Pillow"]
  end

  FE_PDF_IMAGES --> RC_CONV
  FE_IMAGES_PDF --> RC_TOOLS
  RC_CONV --> CV_CONVERTER
  RC_TOOLS --> CV_ENGINE
  CV_CONVERTER --> FITZ
  CV_ENGINE --> FITZ
  CV_ENGINE --> TESS
```

**Diagram sources**
- [pdf_images.js:200-356](file://frontend/tools/documents/pdf_convertor/pdf_images/pdf_images.js#L200-L356)
- [images_pdf.js:1-120](file://frontend/tools/documents/pdf_convertor/images_pdf/images_pdf.js#L1-L120)
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [pdf_tools.py:1-120](file://backend/routers/pdf_tools.py#L1-L120)
- [pdf_converter.py:1-120](file://backend/converters/pdf_converter.py#L1-L120)
- [pdf_engine.py:1-120](file://backend/converters/pdf_engine.py#L1-L120)

**Section sources**
- [pdf_images.js:200-356](file://frontend/tools/documents/pdf_convertor/pdf_images/pdf_images.js#L200-L356)
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [pdf_converter.py:1-120](file://backend/converters/pdf_converter.py#L1-L120)
- [pdf_engine.py:1-120](file://backend/converters/pdf_engine.py#L1-L120)

## Core Components

### Backend Conversion Engine
The PDF-to-images conversion is implemented as a function that opens the PDF from bytes, creates a scaling matrix based on DPI, iterates over every page, renders it to a pixmap, encodes it as JPEG, and writes it into a ZIP archive. It closes the document after processing.

Key responsibilities:
- Open PDF from memory.
- Apply DPI-based scaling using a matrix derived from `dpi / 72`.
- Render each page in RGB color space.
- Encode pages as JPEG.
- Return a ZIP containing numbered page images.

**Section sources**
- [pdf_converter.py:80-120](file://backend/converters/pdf_converter.py#L80-L120)

### Backend Router
The router exposes `/convert/pdf-to-images`, which accepts a PDF upload and an optional DPI form field constrained between 72 and 600. It creates a background job, submits the conversion task, and returns a job ID immediately.

Responsibilities:
- Validate and read the uploaded PDF.
- Generate a default output filename based on the input name.
- Submit `pdf_to_images` to the thread pool executor.
- Return a 202 response with a job identifier.

**Section sources**
- [pdf_conversions.py:90-120](file://backend/routers/pdf_conversions.py#L90-L120)

### Frontend PDF-to-Images Flow
The frontend module handles file validation, optional metadata inspection, settings UI, submission, SSE progress tracking, and download display.

Responsibilities:
- Validate that the selected file is a PDF.
- Try fetching page count and thumbnail from the backend; fall back to offline parsing if unavailable.
- Show a panel with page count, file size, and output filename input.
- Submit the conversion job.
- Track progress via server-sent events.
- Display a download link for the generated ZIP.

**Section sources**
- [pdf_images.js:200-356](file://frontend/tools/documents/pdf_convertor/pdf_images/pdf_images.js#L200-L356)

## Architecture Overview
The PDF-to-image request follows a client-server job pipeline.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend pdf_images.js"
    participant API as "FastAPI pdf_conversions.py"
    participant JobPool as "Job Executor"
    participant Converter as "pdf_converter.py"
    participant PyMuPDF as "PyMuPDF fitz"

    User->>FE: Select PDF and click Convert to Images
    FE->>API: POST /convert/pdf-to-images {file, dpi}
    API-->>FE: 202 {job_id}
    FE->>API: GET /api/progress/{job_id} (SSE)
    API->>JobPool: Submit conversion(job_id, pdf_to_images)
    JobPool->>Converter: pdf_to_images(raw_bytes, dpi)
    Converter->>PyMuPDF: Open PDF, iterate pages
    PyMuPDF-->>Converter: Rendered page pixmaps
    Converter-->>JobPool: ZIP bytes
    JobPool-->>API: Mark job done with ZIP result
    API-->>FE: SSE done event with filename
    FE->>API: Download ZIP
    FE-->>User: Show download and reset UI
```

**Diagram sources**
- [pdf_images.js:250-356](file://frontend/tools/documents/pdf_convertor/pdf_images/pdf_images.js#L250-L356)
- [pdf_conversions.py:90-120](file://backend/routers/pdf_conversions.py#L90-L120)
- [pdf_converter.py:80-120](file://backend/converters/pdf_converter.py#L80-L120)

## Detailed Component Analysis

### PDF-to-Image Conversion Pipeline
The pipeline converts every page to JPEG inside a ZIP. There is no per-page selection or custom width/height parameter in this endpoint.

```mermaid
flowchart TD
  Start(["Start pdf_to_images"]) --> OpenDoc["Open PDF from bytes"]
  OpenDoc --> CreateMatrix["Create Matrix(dpi/72, dpi/72)"]
  CreateMatrix --> InitZip["Initialize ZIP buffer"]
  InitZip --> LoopPages{"For each page"}
  LoopPages -->|Yes| RenderPage["Render page pixmap<br/>RGB colorspace"]
  RenderPage --> EncodeJPEG["Encode pixmap as JPEG"]
  EncodeJPEG --> WriteZIP["Write page_NNN.jpg into ZIP"]
  WriteZIP --> LoopPages
  LoopPages -->|No| CloseDoc["Close PDF document"]
  CloseDoc --> ReturnZip["Return ZIP bytes"]
```

**Diagram sources**
- [pdf_converter.py:80-120](file://backend/converters/pdf_converter.py#L80-L120)

**Section sources**
- [pdf_converter.py:80-120](file://backend/converters/pdf_converter.py#L80-L120)

### Frontend Submission and Progress Tracking
The frontend sends a multipart form with the PDF and optional output filename, then subscribes to SSE updates.

```mermaid
flowchart TD
  PickFile["Pick PDF file"] --> ValidatePDF["Validate PDF extension/type"]
  ValidatePDF --> FetchInfo["Try backend info endpoint"]
  FetchInfo --> FallbackInfo["Fallback to offline PDF info"]
  FallbackInfo --> ShowPanel["Show settings panel<br/>page count, size, filename"]
  ShowPanel --> SubmitConvert["Submit convert request"]
  SubmitConvert --> GetJobId["Receive job_id"]
  GetJobId --> ConnectSSE["Connect to /api/progress/{job_id}"]
  ConnectSSE --> UpdateProgress["Update progress bar"]
  UpdateProgress --> DoneEvent{"Done event?"}
  DoneEvent -->|No| UpdateProgress
  DoneEvent -->|Yes| ShowDownload["Show ZIP download"]
```

**Diagram sources**
- [pdf_images.js:200-356](file://frontend/tools/documents/pdf_convertor/pdf_images/pdf_images.js#L200-L356)

**Section sources**
- [pdf_images.js:200-356](file://frontend/tools/documents/pdf_convertor/pdf_images/pdf_images.js#L200-L356)

### OCR Pipeline Reference
Although not the primary PDF-to-image output, the OCR pipeline demonstrates how the engine renders pages to PNG before calling Tesseract.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant ToolsRouter as "pdf_tools.py OCR"
    participant Engine as "pdf_engine.py ocr_pdf"
    participant FitZ as "PyMuPDF"
    participant Tess as "Tesseract"

    Client->>ToolsRouter: POST /pdf/ocr {file, language, dpi}
    ToolsRouter->>Engine: ocr_pdf(data, language, dpi)
    Engine->>FitZ: Open PDF
    loop For each page
      Engine->>FitZ: Render pixmap at DPI in RGB
      Engine->>Engine: Encode pixmap as PNG
      Engine->>Tess: image_to_string(png_image, lang)
      Tess-->>Engine: Text for page
    end
    Engine-->>ToolsRouter: Concatenated text
    ToolsRouter-->>Client: Text result
```

**Diagram sources**
- [pdf_tools.py:260-311](file://backend/routers/pdf_tools.py#L260-L311)
- [pdf_engine.py:240-316](file://backend/converters/pdf_engine.py#L240-L316)

**Section sources**
- [pdf_tools.py:260-311](file://backend/routers/pdf_tools.py#L260-L311)
- [pdf_engine.py:240-316](file://backend/converters/pdf_engine.py#L240-L316)

## Output Formats, Resolution, and Quality

### Supported Output Format
- **Primary output:** ZIP archive containing one JPEG file per page.
- **Naming convention:** Pages are named with zero-padded numbers, such as `page_001.jpg`.

There is currently no endpoint to choose PNG, TIFF, BMP, or other formats directly from the PDF-to-images converter. If those formats are required, they would need a new backend function similar to `pdf_to_images` but encoding to the desired format.

**Section sources**
- [pdf_converter.py:80-120](file://backend/converters/pdf_converter.py#L80-L120)

### Resolution and Scaling
Resolution is controlled by the `dpi` parameter:
- Default DPI: 150.
- Allowed range: 72 to 600.
- Rendering uses a PyMuPDF matrix scaled by `dpi / 72`.
- Higher DPI produces larger pixel dimensions and more detail, but increases memory usage and output size.

Note: DPI controls raster resolution, not vector precision. Vector graphics are rasterized during rendering, so extremely high DPI may increase memory consumption without always improving perceived sharpness.

**Section sources**
- [pdf_conversions.py:100-120](file://backend/routers/pdf_conversions.py#L100-L120)
- [pdf_converter.py:80-120](file://backend/converters/pdf_converter.py#L80-L120)

### JPEG Quality
The current JPEG encoder call does not expose a quality parameter. As a result, PyMuPDF’s default JPEG encoding behavior is used. If adjustable JPEG quality is needed, the implementation should be extended to pass a quality argument when encoding the pixmap.

**Section sources**
- [pdf_converter.py:80-120](file://backend/converters/pdf_converter.py#L80-L120)

### Color Space
Each page is rendered in RGB color space. This is suitable for most screen viewing and web use cases. Documents intended for print workflows may require additional color management, but the current path does not expose CMYK or ICC profile handling.

**Section sources**
- [pdf_converter.py:80-120](file://backend/converters/pdf_converter.py#L80-L120)

## Batch Processing, Page Ranges, and Custom Sizing

### Batch Processing
The current PDF-to-images endpoint processes every page in the PDF. There is no request parameter to select specific pages.

If selective page processing is required, the backend can be extended to accept a list or range of page numbers and render only those pages.

**Section sources**
- [pdf_converter.py:80-120](file://backend/converters/pdf_converter.py#L80-L120)

### Page Range Selection
The existing `/convert/pdf-to-images` endpoint does not support page ranges. However, the broader PDF tools system supports splitting by page range and chunking:
- Splitting by start and end page.
- Auto-chunked splitting for large documents.

These features can be combined conceptually with a future PDF-to-images extension that first selects a page range and then renders only that subset.

**Section sources**
- [pdf_tools.py:120-200](file://backend/routers/pdf_tools.py#L120-L200)
- [pdf_engine.py:20-80](file://backend/converters/pdf_engine.py#L20-L80)

### Custom Output Sizing
There is no direct width or height parameter for the PDF-to-images conversion. Output size is determined by:
- Original PDF page dimensions.
- DPI scaling matrix.
- JPEG encoding.

To implement custom sizing, the renderer could compute a target pixel width or height, derive a scale factor, and apply it before encoding.

**Section sources**
- [pdf_converter.py:80-120](file://backend/converters/pdf_converter.py#L80-L120)

## Content-Type Handling

### Text-Heavy Documents
Text-heavy PDFs often contain vector text and small glyphs. At low DPI, text may appear jagged or blurry. Use higher DPI values for crisp text rendering.

Recommended baseline:
- Reading and archiving: 150–200 DPI.
- High-quality archival scans: 300 DPI.
- Fine print or technical text: 300–600 DPI.

### Scanned Images
Scanned photographs and scanned book pages are already raster content. Increasing DPI beyond the original scan resolution usually does not add real detail; it mainly enlarges the image. Prefer starting with the scanner’s native resolution and converting at or near that resolution.

### Vector Graphics
Architectural drawings, diagrams, and CAD-like PDFs rely heavily on vector paths. These benefit from moderate-to-high DPI because vector geometry is rasterized into pixels. Very high DPI can improve line sharpness but increases memory and file size.

### Mixed Content
Mixed PDFs with text, images, and vectors should use a balanced DPI setting. Too low causes blurriness; too high increases memory pressure unnecessarily.

**Section sources**
- [pdf_converter.py:80-120](file://backend/converters/pdf_converter.py#L80-L120)

## Use Cases and Recommended Settings

| Use Case | Recommended DPI | Notes |
|---|---:|---|
| Book pages for reading previews | 150–200 | Good balance of readability and file size. |
| Archival preservation of books | 300 | Captures fine text and illustrations better. |
| Architectural drawings | 300–600 | Preserves line detail; expect larger files. |
| Photographs and scanned photos | 300 | Matches common scanner resolution; avoid excessive upscaling. |
| Complex technical documents | 300 | Handles mixed text, tables, diagrams, and images. |
| Quick thumbnails or web previews | 100–150 | Faster conversion and smaller output. |

### Example Workflows

#### Converting Book Pages
1. Upload the PDF.
2. Choose a default or slightly higher DPI if the book contains dense text.
3. Convert every page to JPEG.
4. Review a few sample pages to verify readability.
5. Adjust DPI upward if text appears soft.

#### Converting Architectural Drawings
1. Upload the drawing PDF.
2. Use 300 DPI or higher depending on line density.
3. Inspect edges and annotations for sharpness.
4. Reduce DPI if memory usage is high and lines remain clear.

#### Converting Photographs
1. Upload scanned photographs.
2. Use around 300 DPI unless the source scan has a known higher resolution.
3. Avoid extreme DPI values because JPEG compression and rasterization dominate visual quality.

#### Converting Complex Documents
1. Upload the mixed-content PDF.
2. Start at 300 DPI.
3. Evaluate text clarity, table legibility, and image fidelity.
4. Tune DPI based on the weakest element in the document.

[No sources needed since this section provides general guidance]

## Performance Considerations

### Large PDFs
Rendering every page at high DPI requires:
- Loading the full PDF into memory.
- Creating a pixmap for each page.
- Encoding JPEG data.
- Writing many files into a ZIP buffer.

Recommendations:
- Use moderate DPI for large documents.
- Monitor memory usage for very large or high-DPI conversions.
- Consider adding pagination or chunked rendering if the application needs to process hundreds of pages efficiently.

### Memory Management
The current implementation:
- Opens the PDF once.
- Iterates pages sequentially.
- Closes the document after processing.
- Uses an in-memory ZIP buffer.

Potential improvements:
- Stream ZIP entries instead of buffering everything in memory.
- Reuse buffers where possible.
- Add explicit limits for maximum DPI, page count, or total output size.

### CPU Usage
PyMuPDF rendering is CPU-intensive for large pages and high DPI. Background jobs help keep the API responsive, but long-running conversions still consume server resources.

**Section sources**
- [pdf_converter.py:80-120](file://backend/converters/pdf_converter.py#L80-L120)
- [pdf_conversions.py:90-120](file://backend/routers/pdf_conversions.py#L90-L120)

## Troubleshooting Guide

### Blurry Output
**Likely causes:**
- DPI too low for the document content.
- Text-heavy or fine-line PDF rendered at insufficient resolution.
- Overcompressed JPEG output from downstream processing.

**Actions:**
- Increase DPI in steps, for example from 150 to 300.
- Inspect a small sample of pages before converting the whole document.
- Keep in mind that the current JPEG encoder does not expose a quality parameter.

**Section sources**
- [pdf_converter.py:80-120](file://backend/converters/pdf_converter.py#L80-L120)
- [pdf_conversions.py:100-120](file://backend/routers/pdf_conversions.py#L100-L120)

### Incorrect Colors
**Likely causes:**
- RGB color space rendering does not match a print-oriented CMYK workflow.
- Source PDF uses unusual color profiles.
- Display or browser interpretation differences.

**Actions:**
- Verify colors on multiple displays.
- For print workflows, consider a dedicated color-managed pipeline outside the current JPEG path.
- Compare against the original PDF viewer rather than relying solely on screenshots.

**Section sources**
- [pdf_converter.py:80-120](file://backend/converters/pdf_converter.py#L80-L120)

### Missing Content
**Likely causes:**
- Transparent or very light overlays not visible in JPEG.
- Custom fonts or embedded glyphs not rendered correctly.
- Extremely large pages exceeding expected viewport expectations.
- Password-protected or encrypted PDFs failing to open.

**Actions:**
- Check whether the PDF requires authentication.
- Confirm the issue exists at multiple DPI values.
- Test with a simpler PDF to isolate content-specific problems.
- Use the OCR tool only when extracting text from scanned content; it does not replace visual rendering.

**Section sources**
- [pdf_converter.py:80-120](file://backend/converters/pdf_converter.py#L80-L120)
- [pdf_engine.py:240-316](file://backend/converters/pdf_engine.py#L240-L316)

### Frontend Errors
**Common symptoms:**
- Upload fails.
- No progress events arrive.
- Connection to backend is lost.

**Actions:**
- Ensure the backend server is running.
- Check browser console for network errors.
- Verify that the SSE connection to `/api/progress/{job_id}` remains active.
- Reset the tool state and retry the conversion.

**Section sources**
- [pdf_images.js:250-356](file://frontend/tools/documents/pdf_convertor/pdf_images/pdf_images.js#L250-L356)

## Conclusion
The current PDF-to-image implementation provides a straightforward pipeline: upload a PDF, optionally adjust DPI, and receive a ZIP of JPEG page images. It is well suited for general-purpose conversions, previews, and archival rasterization.

Strengths include:
- Simple API surface.
- DPI-controlled resolution.
- RGB rendering suitable for screens.
- Background job execution with progress feedback.

Limitations include:
- No PNG, TIFF, or other format selection.
- No JPEG quality parameter.
- No page-range selection for image rendering.
- No custom width or height control.

Future enhancements could extend the converter to support additional formats, selectable page ranges, explicit output dimensions, adjustable JPEG quality, and streaming ZIP generation for improved memory efficiency.

[No sources needed since this section summarizes without analyzing specific files]