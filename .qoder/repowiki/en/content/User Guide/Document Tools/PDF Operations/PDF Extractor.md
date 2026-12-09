# PDF Extractor

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [engine.py](file://backend/tools/documents/pdf_tools/extractor/engine.py)
- [router.py](file://backend/tools/documents/pdf_tools/extractor/router.py)
- [extractor.js](file://frontend/tools/documents/pdf_tools/extractor/extractor.js)
- [extractor.css](file://frontend/tools/documents/pdf_tools/extractor/extractor.css)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Supported Extraction Targets](#supported-extraction-targets)
7. [User Interface and Workflow](#user-interface-and-workflow)
8. [Processing Parameters](#processing-parameters)
9. [Practical Examples](#practical-examples)
10. [Performance Considerations](#performance-considerations)
11. [Troubleshooting Guide](#troubleshooting-guide)
12. [Conclusion](#conclusion)

## Introduction
ToolCEO’s PDF Extractor is an offline, desktop-first tool that extracts embedded images from PDF documents. It runs locally through a FastAPI backend and an Electron-based frontend, with no file uploads to external servers. The current extractor implementation focuses on image extraction rather than general text, table, or metadata harvesting; however, its workflow and UI patterns are representative of ToolCEO’s broader document-processing design.

The README describes ToolCEO as an all-in-one offline conversion suite for Windows, emphasizing local processing, zero telemetry, background jobs, Server-Sent Events progress streaming, and modular engines such as OCR. The PDF Extractor integrates into this ecosystem by providing a dedicated image extraction experience for PDFs.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)

## Project Structure
The PDF Extractor is implemented across four primary files:

| Layer | File | Responsibility |
|---|---|---|
| Backend engine | `backend/tools/documents/pdf_tools/extractor/engine.py` | Validates PDFs, inspects embedded images, renders thumbnails, and produces ZIP archives of extracted PNG images |
| Backend router | `backend/tools/documents/pdf_tools/extractor/router.py` | Exposes FastAPI endpoints for preview information and asynchronous image extraction |
| Frontend logic | `frontend/tools/documents/pdf_tools/extractor/extractor.js` | Handles file selection, page grid rendering, selection state, background job submission, and download handling |
| Frontend styling | `frontend/tools/documents/pdf_tools/extractor/extractor.css` | Styles the extractor viewer, page grid, selection overlays, info panel, and responsive layouts |

```mermaid
graph TB
    User["User"] --> FE["Frontend<br/>extractor.js"]
    FE --> CSS["Extractor Styles<br/>extractor.css"]
    FE --> API["FastAPI Router<br/>router.py"]
    API --> Engine["Extraction Engine<br/>engine.py"]
    Engine --> PyMuPDF["PyMuPDF / PIL"]
    Engine --> Zip["ZIP Archive"]
    API --> SSE["Background Job Store<br/>Progress & Download"]
    SSE --> FE
    FE --> Download["Download ZIP"]
```

**Diagram sources**
- [extractor.js:1-200](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L200)
- [extractor.css:1-200](file://frontend/tools/documents/pdf_tools/extractor/extractor.css#L1-L200)
- [router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [engine.py:1-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L283)

**Section sources**
- [engine.py:1-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L283)
- [router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [extractor.js:1-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L786)
- [extractor.css:1-544](file://frontend/tools/documents/pdf_tools/extractor/extractor.css#L1-L544)

## Core Components
### Backend Engine
The engine performs core operations against PDF bytes:
- Validates whether input data looks like a PDF
- Opens encrypted or password-protected PDFs when credentials are supplied
- Normalizes user-provided page ranges into safe 0-based indices
- Converts embedded images to PNG using PyMuPDF, with fallback paths through RGB conversion and Pillow
- Inspects embedded images to determine whether usable images exist
- Returns first-page thumbnails for preview flows
- Produces a ZIP archive containing sequentially named PNG images

Key responsibilities include error handling for invalid formats, missing pages, encrypted PDFs, and unsupported image conversions.

**Section sources**
- [engine.py:1-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L283)

### Backend Router
The router defines two FastAPI endpoints under `/api/pdf/extractor`:
- `/info`: Synchronous endpoint returning page count, a base64 JPEG thumbnail, and embedded-image inspection results
- `/extract`: Asynchronous endpoint accepting a PDF file, optional selected pages, optional password, and optional output filename; it submits a background job and returns a job ID

It validates PDF uploads, parses JSON-encoded page arrays, sanitizes output filenames, and maps validation errors to HTTP 422 responses. Background job failures tagged with “no images” are specially handled so the frontend can treat them as informational outcomes rather than hard errors.

**Section sources**
- [router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)

### Frontend Logic
The frontend manages:
- Validating dropped files as PDFs
- Rendering a drop-zone thumbnail and an extractor info panel
- Opening a full-screen extractor viewer with a page grid
- Maintaining selected-page state and updating selection labels
- Searching and scrolling to specific pages
- Loading page thumbnails asynchronously with yield points to keep the UI responsive
- Submitting extraction jobs via `FormData` and EventSource
- Handling success, error, and “no images” notifications
- Resetting UI state after completion or cancellation

**Section sources**
- [extractor.js:1-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L786)

### Frontend Styling
The extractor uses a dark theme with a pink accent color. Key UI elements include:
- A sticky top bar with back button, file metadata, selection actions, and search
- A responsive page grid with selectable cards, selection overlays, and hover effects
- Skeleton placeholders while thumbnails load
- An info panel summarizing page count and selection status
- Mobile-responsive breakpoints for smaller screens

**Section sources**
- [extractor.css:1-544](file://frontend/tools/documents/pdf_tools/extractor/extractor.css#L1-L544)

## Architecture Overview
The PDF Extractor follows a client-server architecture within a single desktop application:

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend extractor.js"
    participant API as "FastAPI router.py"
    participant Engine as "Engine engine.py"
    participant Jobs as "Job Store"
    participant Browser as "Browser Download"

    User->>FE: Drop PDF or select file
    FE->>FE: Validate PDF and show thumbnail
    FE->>API: POST /api/pdf/extractor/info
    API->>Engine: get_pdf_info(data, password)
    Engine-->>API: {page_count, thumbnail, image_status}
    API-->>FE: Info response
    User->>FE: Select pages and click Extract Images
    FE->>API: POST /api/pdf/extractor/extract
    API->>Jobs: Create background job
    API-->>FE: {job_id}
    FE->>API: GET /api/progress/{job_id} (EventSource)
    loop Progress updates
        Jobs-->>FE: {state, progress, filename?}
    end
    alt Success
        Jobs-->>FE: done + filename
        FE->>Browser: Trigger ZIP download
    else No images found
        Jobs-->>FE: error tagged NO_IMAGES
        FE-->>User: Informational notification
    else Processing error
        Jobs-->>FE: error
        FE-->>User: Error notification
    end
```

**Diagram sources**
- [extractor.js:451-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L786)
- [router.py:60-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L60-L160)
- [engine.py:201-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L201-L283)

## Detailed Component Analysis

### Image Validation and Quality Inspection
The engine inspects embedded images before extraction to avoid wasting resources on unusable content. It tracks:
- Total embedded images
- Small images below minimum edge or pixel thresholds
- Blurry images detected through grayscale variance sampling
- Whether any usable image was found

This inspection influences both the preview response and the extraction flow. If no usable images exist, the backend raises a controlled error message, which the frontend treats as an informational outcome.

```mermaid
flowchart TD
    Start(["Open PDF"]) --> IteratePages["Iterate Pages"]
    IteratePages --> GetImages["Get Embedded Images"]
    GetImages --> Deduplicate{"XREF Already Seen?"}
    Deduplicate -->|Yes| NextImage["Skip"]
    Deduplicate -->|No| SizeCheck["Check Width/Height & Pixels"]
    SizeCheck --> TooSmall{"Too Small?"}
    TooSmall -->|Yes| CountSmall["Count as Small"]
    TooSmall -->|No| Convert["Convert to PIL Image"]
    Convert --> Sharpness["Compute Sharpness Variance"]
    Sharpness --> Blurry{"Below Threshold?"}
    Blurry -->|Yes| CountBlurry["Count as Blurry"]
    Blurry -->|No| Usable["Mark Usable Found"]
    CountSmall --> NextImage
    CountBlurry --> SampleLimit{"Sample Limit Reached?"}
    SampleLimit -->|Yes| ReturnStatus["Return Status"]
    SampleLimit -->|No| NextImage
    Usable --> ReturnUsable["Return Usable Status"]
    NextImage --> MorePages{"More Images?"}
    MorePages -->|Yes| GetImages
    MorePages -->|No| ReturnStatus
```

**Diagram sources**
- [engine.py:1-200](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L200)

**Section sources**
- [engine.py:1-200](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L200)

### Page Selection and Scope Control
The frontend allows users to:
- Select all pages
- Clear selections
- Toggle individual pages
- Search for a page number and scroll to it
- Submit only selected pages to the backend

Page numbers are 1-based in the UI but normalized to 0-based indices in the backend. Duplicate pages are ignored, and out-of-range values raise validation errors.

```mermaid
flowchart TD
    OpenViewer["Open Extractor Viewer"] --> BuildGrid["Build Page Grid"]
    BuildGrid --> DefaultSelect["Default: All Pages Selected"]
    DefaultSelect --> UserAction{"User Action"}
    UserAction -->|Select All| SelectAll["Select Every Page"]
    UserAction -->|Clear| ClearAll["Clear All Pages"]
    UserAction -->|Toggle| ToggleOne["Toggle One Page"]
    UserAction -->|Search| SearchPage["Find Page Number"]
    SearchPage --> ScrollTo["Scroll Card Into View"]
    ToggleOne --> UpdateUI["Update Button & Meta Label"]
    SelectAll --> UpdateUI
    ClearAll --> UpdateUI
    UpdateUI --> SubmitCheck{"At Least One Page?"}
    SubmitCheck -->|No| Warn["Show Warning"]
    SubmitCheck -->|Yes| Submit["Submit FormData with selected_pages"]
```

**Diagram sources**
- [extractor.js:201-450](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L201-L450)
- [extractor.js:451-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L786)

**Section sources**
- [extractor.js:201-450](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L201-L450)
- [extractor.js:451-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L786)

### Extraction Pipeline
When extraction is submitted:
1. The frontend validates that at least one page is selected.
2. It builds a `FormData` payload with the PDF file, output filename, and optionally selected pages.
3. It posts to `/api/pdf/extractor/extract`.
4. The backend creates a background job and returns a job ID.
5. The frontend subscribes to Server-Sent Events for progress updates.
6. The engine opens the PDF, normalizes pages, iterates images, converts to PNG, and writes them into a ZIP archive.
7. On success, the frontend triggers a ZIP download.
8. On “no images”, the frontend shows an informational notification instead of a failure state.

```mermaid
sequenceDiagram
    participant UI as "Frontend UI"
    participant JS as "extractor.js"
    participant R as "router.py"
    participant E as "engine.py"
    participant Z as "ZipArchive"

    UI->>JS: Click Extract Images
    JS->>JS: Validate selected pages
    JS->>R: POST /api/pdf/extractor/extract
    R->>R: Parse selected_pages
    R->>E: extract_images_zip(raw, pages, password)
    E->>E: Normalize pages
    E->>Z: Create ZIP
    loop For each selected page
        E->>E: get_images()
        E->>E: Convert to PNG
        E->>Z: Write image_N.png
    end
    Z-->>E: ZIP bytes
    E-->>R: ZIP bytes
    R-->>JS: Job done + filename
    JS->>JS: Show download
```

**Diagram sources**
- [extractor.js:600-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L600-L786)
- [router.py:90-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L90-L160)
- [engine.py:220-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L220-L283)

**Section sources**
- [extractor.js:600-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L600-L786)
- [router.py:90-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L90-L160)
- [engine.py:220-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L220-L283)

## Supported Extraction Targets
The current PDF Extractor supports **embedded image extraction**. It does not implement:
- Plain-text extraction
- Structured-data export such as CSV or JSON
- Table recognition with formatting preservation
- Metadata harvesting beyond page count and first-page thumbnail
- OCR-based searchable text generation

ToolCEO’s broader architecture includes modular engines such as OCR and document processing, but the extractor module itself is specialized for image extraction.

| Target | Current Support | Notes |
|---|---:|---|
| Embedded images | Yes | Extracted as PNGs inside a ZIP archive |
| Resolution control | No | Images are converted from embedded PDF resources without explicit resolution scaling parameters exposed to the user |
| Page scope | Yes | Entire document or selected pages |
| Password protection | Yes | Optional password parameter supported |
| Text extraction | No | Not implemented in this extractor module |
| Table extraction | No | Not implemented in this extractor module |
| Metadata extraction | Partial | Preview returns page count and image quality status, not full PDF metadata fields |
| OCR | No | OCR is mentioned as a separate modular engine in the README, but not part of this extractor |
| CSV/JSON export | No | Not implemented in this extractor module |

**Section sources**
- [engine.py:201-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L201-L283)
- [router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [README.md:120-220](file://README.md#L120-L220)

## User Interface and Workflow
### File Input
Users can drop a PDF onto the active ToolCEO interface or use the standard file picker. The frontend validates that the file has a `.pdf` extension or an `application/pdf` MIME type.

### Thumbnail and Info Panel
After a valid PDF is loaded:
- A thumbnail card appears in the drop zone
- An info panel displays page count, selection summary, and an Extract Images action
- Users can change the file or start extraction directly from this panel

### Extractor Viewer
Clicking Extract Images opens a dedicated viewer with:
- A back button
- File name and page-count metadata
- Select All and Clear buttons
- An Extract Images button
- A search field to jump to a specific page
- A responsive grid of page cards with selection overlays

### Page Selection
By default, all pages are selected. Users can:
- Toggle individual pages
- Use Select All or Clear
- See live selection counts in the header and info panel
- Search for a page number and highlight or scroll to it

### Submission and Results
When extraction starts:
- The viewer closes
- A background progress indicator appears
- Progress updates stream through Server-Sent Events
- On success, a ZIP download is offered
- On “no images,” an informational notification is shown and the UI resets cleanly

**Section sources**
- [extractor.js:1-200](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L200)
- [extractor.js:201-450](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L201-L450)
- [extractor.js:451-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L786)
- [extractor.css:1-544](file://frontend/tools/documents/pdf_tools/extractor/extractor.css#L1-L544)

## Processing Parameters
### File Input
- **File**: Required PDF document
- **Password**: Optional password for encrypted PDFs

### Extraction Scope
- **Entire document**: Submit without `selected_pages`
- **Selected pages**: Submit a JSON array of 1-based page numbers, e.g., `[1, 3, 5]`

### Output Format
- **ZIP archive**: Contains PNG images named `image_1.png`, `image_2.png`, and so on
- **Output filename**: Defaults to `<document_stem>_images.zip`; can be customized via the `output_filename` form field

### Encoding and Conversion
- Images are converted to PNG
- Color-space handling falls back to RGB conversion when needed
- Grayscale images are converted to RGB during Pillow fallback paths

### Data Cleaning
- Duplicate embedded images referenced by multiple pages are deduplicated by XREF
- Out-of-range pages are rejected
- Empty selections are rejected by the frontend

### Parameters Summary
| Parameter | Location | Type | Default | Behavior |
|---|---|---|---|---|
| `file` | Form | PDF bytes | Required | Uploaded PDF |
| `password` | Form | String | None | Decrypts password-protected PDFs |
| `selected_pages` | Form | JSON string of integers | None | Extracts only listed pages |
| `output_filename` | Form | String | `<stem>_images.zip` | Controls ZIP filename |

**Section sources**
- [router.py:60-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L60-L160)
- [engine.py:220-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L220-L283)
- [extractor.js:600-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L600-L786)

## Practical Examples
### Example 1: Extracting Product Catalog Images
A product catalog PDF contains many embedded product photos. Use the extractor to:
1. Drop the catalog PDF
2. Review the page grid
3. Keep all pages selected if every page contains images
4. Click Extract Images
5. Download the ZIP and inspect the PNG files

This workflow is appropriate when the goal is visual asset recovery rather than text analysis.

### Example 2: Extracting Diagrams from Technical Reports
Technical reports often embed diagrams, charts, and figures. To isolate those visuals:
1. Load the report
2. Use Select All unless you know relevant pages
3. Use the page search to verify coverage
4. Run extraction
5. Use the resulting PNGs for documentation, presentations, or archival

### Example 3: Recovering Thumbnails from Scanned Documents
Scanned PDFs may contain embedded thumbnails or embedded raster representations of pages. The extractor can recover those images even when native text extraction is unavailable. If the result indicates no usable embedded images, the source scan may be pure vector text layers without embedded raster images, or the embedded images may be too small or blurry.

### Example 4: Preparing Images for Post-Processing
After extraction, downstream tools can resize, compress, format-convert, or analyze the PNGs. Because the extractor outputs PNGs, they are lossless raster images suitable for further image-processing pipelines.

[No sources needed since this section provides conceptual usage guidance]

## Performance Considerations
### Large Documents
Rendering thumbnails for every page can be expensive. The frontend yields to the main thread between page renderings to keep the UI responsive. The backend processes selected pages sequentially and reports progress as it advances through the page list.

### Embedded Image Density
PDFs with many large embedded images increase CPU and memory usage during conversion to PNG and ZIP creation. The engine deduplicates images by XREF, preventing repeated conversion of the same resource.

### Memory Management
The frontend releases canvas textures by converting canvases to data URLs and clearing canvas dimensions. The backend closes the PDF document after extraction.

### Background Processing
The extractor uses a background job executor and Server-Sent Events, so long-running extractions do not freeze the UI.

**Section sources**
- [extractor.js:451-550](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L550)
- [engine.py:220-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L220-L283)
- [README.md:60-120](file://README.md#L60-L120)

## Troubleshooting Guide

### Garbled or Missing Images
**Symptoms:**
- ZIP contains fewer images than expected
- Some images appear blank, distorted, or low quality

**Likely causes:**
- The PDF does not embed usable raster images
- Embedded images are too small or too blurry according to the engine’s thresholds
- Color-space conversion failed and fallback paths could not reconstruct a valid PNG

**Actions:**
- Check the image quality status returned by the preview endpoint
- Try extracting from a different page range
- Verify that the PDF actually contains embedded raster images rather than vector-only content
- If the backend reports “no embedded images,” the PDF likely has no extractable raster assets

**Section sources**
- [engine.py:1-200](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L200)
- [engine.py:201-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L201-L283)
- [router.py:120-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L120-L160)

### No Images Found Notification
**Symptoms:**
- Frontend shows an informational notification stating no images were found
- The extractor panel resets and the drop zone returns to idle

**Explanation:**
This is not treated as a hard failure. The backend tags these outcomes so the frontend can display an informational message instead of a red error state.

**Actions:**
- Confirm the PDF contains embedded raster images
- Try another source PDF
- Consider alternative ToolCEO modules if text, tables, or metadata extraction is required

**Section sources**
- [router.py:120-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L120-L160)
- [extractor.js:520-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L520-L786)

### Invalid File Format
**Symptoms:**
- Frontend warning about invalid file format
- Backend returns HTTP 422 for non-PDF uploads

**Actions:**
- Ensure the file extension is `.pdf`
- Ensure the MIME type is `application/pdf`
- Do not rename a non-PDF file to `.pdf` without verifying its contents

**Section sources**
- [extractor.js:750-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L750-L786)
- [router.py:30-50](file://backend/tools/documents/pdf_tools/extractor/router.py#L30-L50)

### Incorrect or Missing Password
**Symptoms:**
- Backend reports the PDF is password-protected
- Backend reports an incorrect password

**Actions:**
- Supply the correct password through the extractor’s password support
- Verify the PDF is not corrupted
- If the PDF is not password-protected, omit the password parameter

**Section sources**
- [engine.py:20-45](file://backend/tools/documents/pdf_tools/extractor/engine.py#L20-L45)
- [router.py:100-120](file://backend/tools/documents/pdf_tools/extractor/router.py#L100-L120)

### Out-of-Range Pages
**Symptoms:**
- Backend rejects selected pages with an out-of-range error
- Frontend warns that a searched page is out of range

**Actions:**
- Use 1-based page numbers
- Ensure the requested page exists
- Use Select All to extract from all available pages

**Section sources**
- [engine.py:47-75](file://backend/tools/documents/pdf_tools/extractor/engine.py#L47-L75)
- [extractor.js:201-250](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L201-L250)

### Special Characters and Encoding Issues
The extractor outputs PNG images, so character encoding issues do not apply to the extracted images themselves. However, special characters in filenames or metadata may affect how downstream tools process results. The backend sanitizes the output filename stem by keeping alphanumeric characters plus hyphens and underscores.

**Section sources**
- [router.py:52-65](file://backend/tools/documents/pdf_tools/extractor/router.py#L52-L65)

## Conclusion
ToolCEO’s PDF Extractor is a focused, offline image extraction tool designed around a clean desktop workflow. It validates PDFs, previews page structure, lets users select entire documents or specific pages, and returns PNG images in a ZIP archive. Its backend uses PyMuPDF and Pillow for robust image conversion, while its frontend provides a responsive page grid, selection controls, background job tracking, and graceful handling of “no images” scenarios.

For workflows requiring text extraction, table recognition, structured-data export, or metadata harvesting, users should consider other ToolCEO modules or future extensions. The extractor’s architecture—modular engine, FastAPI router, background jobs, and SSE progress—provides a solid foundation for expanding extraction capabilities while preserving ToolCEO’s privacy-first, offline design principles.

[No sources needed since this section summarizes without analyzing specific files]