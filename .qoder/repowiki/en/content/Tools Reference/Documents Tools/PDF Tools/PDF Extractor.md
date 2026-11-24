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
6. [Extraction Capabilities and Use Cases](#extraction-capabilities-and-use-cases)
7. [Frontend Interface Guide](#frontend-interface-guide)
8. [Backend Processing Parameters](#backend-processing-parameters)
9. [Dependency Analysis](#dependency-analysis)
10. [Performance Considerations](#performance-considerations)
11. [Troubleshooting Guide](#troubleshooting-guide)
12. [Conclusion](#conclusion)

## Introduction
The PDF Extractor is a local, offline tool for extracting embedded images from PDF files. It runs entirely on the user’s machine through an Electron frontend and a FastAPI backend, with no uploads to remote servers. The current implementation focuses on image extraction rather than general-purpose text or metadata extraction.

Key characteristics:
- Extracts embedded raster images referenced by selected or all pages.
- Outputs PNG images inside a ZIP archive.
- Supports password-protected PDFs.
- Provides a page grid UI where users can select specific pages before extraction.
- Uses background jobs and Server-Sent Events for progress feedback.

This document explains how the extractor works, what it currently supports, how to use the interface, how the backend processes requests, performance implications, and error handling behavior. It also clarifies which advanced capabilities such as OCR, plain-text extraction, metadata extraction, and structural content parsing are not implemented by this component.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)

## Project Structure
The PDF Extractor spans three main layers:

| Layer | Responsibility | Main Files |
|---|---|---|
| Frontend | File selection, PDF preview, page selection, job submission, progress display, download handling | `frontend/tools/documents/pdf_tools/extractor/extractor.js`, `frontend/tools/documents/pdf_tools/extractor/extractor.css` |
| Backend Router | HTTP endpoints, request validation, job creation, result delivery | `backend/tools/documents/pdf_tools/extractor/router.py` |
| Backend Engine | PDF validation, page normalization, image inspection, image conversion, ZIP packaging | `backend/tools/documents/pdf_tools/extractor/engine.py` |

```mermaid
graph TB
    User["User"] --> FE_UI["Extractor Frontend<br/>extractor.js + extractor.css"]
    FE_UI --> API["FastAPI Router<br/>router.py"]
    API --> Engine["PDF Image Engine<br/>engine.py"]
    Engine --> PyMuPDF["PyMuPDF / fitz"]
    Engine --> Pillow["Pillow"]
    Engine --> Zip["ZIP Archive"]
    API --> JobStore["Background Job Store"]
    API --> SSE["Progress Endpoint"]
    JobStore --> Download["Download ZIP"]
```

**Diagram sources**
- [extractor.js:1-60](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L60)
- [extractor.css:1-40](file://frontend/tools/documents/pdf_tools/extractor/extractor.css#L1-L40)
- [router.py:1-40](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L40)
- [engine.py:1-30](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L30)

**Section sources**
- [extractor.js:1-120](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L120)
- [extractor.css:1-60](file://frontend/tools/documents/pdf_tools/extractor/extractor.css#L1-L60)
- [router.py:1-60](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L60)
- [engine.py:1-50](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L50)

## Core Components
### Backend Engine
The engine handles low-level PDF operations:
- Validates raw bytes as PDF.
- Opens documents with optional password authentication.
- Normalizes user-supplied page selections into zero-based indices.
- Inspects embedded images to determine whether usable images exist.
- Converts embedded images to PNG using PyMuPDF, with fallback paths through RGB conversion and Pillow.
- Packages extracted images into a memory-backed ZIP stream.

Important behaviors:
- Page numbers are 1-based in the public interface but converted internally.
- Duplicate image cross-references across pages are deduplicated.
- Extraction raises explicit errors when no embedded images are found.
- Thumbnail generation uses a scaled pixmap rendered as JPEG.

**Section sources**
- [engine.py:1-50](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L50)
- [engine.py:51-120](file://backend/tools/documents/pdf_tools/extractor/engine.py#L51-L120)
- [engine.py:121-200](file://backend/tools/documents/pdf_tools/extractor/engine.py#L121-L200)
- [engine.py:201-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L201-L283)

### Backend Router
The router exposes two endpoints:
- `/api/pdf/extractor/info`: Returns page count, a first-page thumbnail, and an image-quality assessment.
- `/api/pdf/extractor/extract`: Accepts a PDF, optional selected pages, optional password, and optional output filename; returns a job ID.

It validates uploads, parses JSON page arrays, creates background jobs, maps engine errors, and stores results as downloadable ZIP files.

**Section sources**
- [router.py:1-60](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L60)
- [router.py:61-120](file://backend/tools/documents/pdf_tools/extractor/router.py#L61-L120)
- [router.py:121-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L121-L160)

### Frontend Extractor UI
The frontend manages:
- PDF file validation.
- Offline PDF info retrieval and preview.
- Rendering a page grid with thumbnails.
- Selecting all pages, clearing selections, navigating to a page number, and toggling individual pages.
- Submitting extraction jobs to the backend.
- Listening to progress events and showing success, warning, or error states.
- Triggering ZIP downloads after completion.

**Section sources**
- [extractor.js:1-120](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L120)
- [extractor.js:201-320](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L201-L320)
- [extractor.js:451-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L786)
- [extractor.css:1-200](file://frontend/tools/documents/pdf_tools/extractor/extractor.css#L1-L200)
- [extractor.css:201-544](file://frontend/tools/documents/pdf_tools/extractor/extractor.css#L201-L544)

## Architecture Overview
The extractor follows a client-server workflow where the Electron frontend drives user interactions and the local FastAPI service performs PDF processing.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Extractor Frontend"
    participant API as "FastAPI Router"
    participant JobStore as "Background Job Store"
    participant Engine as "PDF Image Engine"
    participant Download as "Download ZIP"

    User->>FE: Drop or pick PDF
    FE->>FE: Validate file and show preview
    FE->>API: POST /info (optional preview)
    API-->>FE: Page count + thumbnail
    User->>FE: Select pages and click Extract Images
    FE->>API: POST /extract with file, pages, password
    API->>JobStore: Create background job
    API-->>FE: Return job_id
    FE->>API: Subscribe to progress via SSE
    API->>Engine: Run extract_images_zip
    Engine->>Engine: Validate PDF, normalize pages, inspect images
    Engine->>Engine: Convert images to PNG and build ZIP
    Engine-->>API: Result bytes
    API->>JobStore: Mark job done with ZIP filename
    API-->>FE: Progress complete event
    FE->>Download: Trigger ZIP download
```

**Diagram sources**
- [extractor.js:451-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L786)
- [router.py:61-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L61-L160)
- [engine.py:201-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L201-L283)

## Detailed Component Analysis

### Backend Engine Analysis
The engine is responsible for safe PDF access, image quality inspection, and robust PNG conversion.

#### Class and Function Responsibilities
| Function | Purpose | Key Behavior |
|---|---|---|
| `_looks_like_pdf` | Basic PDF signature check | Rejects non-PDF input early |
| `_open_bytes` | Open PDF with optional password | Raises descriptive `ValueError` for invalid format, empty pages, missing password, or wrong password |
| `_normalize_pages` | Normalize page selections | Validates range, removes duplicates, rejects empty selections |
| `_pixmap_to_png` | Convert embedded image to PNG | Uses PyMuPDF pixmap, falls back to RGB conversion, then Pillow if needed |
| `_pixmap_to_png_with_pillow` | Pillow-based PNG fallback | Handles grayscale, RGB, CMYK, and alpha cases |
| `_pixmap_to_pil_image` | Read pixmap into Pillow image | Used for quality inspection |
| `_sharpness_variance` | Estimate sharpness | Samples at small size and computes variance |
| `_inspect_image_quality` | Decide whether useful images exist | Counts images, detects tiny or blurry images, returns reason and message |
| `get_pdf_info` | Generate preview data | Returns page count, base64 JPEG thumbnail, and image status |
| `extract_images_zip` | Extract embedded images | Builds ZIP with `image_<n>.png`, deduplicates xrefs, emits progress |

#### Complexity Notes
- Page normalization is linear in the number of selected pages.
- Image iteration is proportional to embedded images across selected pages.
- Deduplication uses a set of cross-reference identifiers.
- ZIP construction writes each PNG once per unique embedded image.

```mermaid
flowchart TD
    Start(["Start extraction"]) --> OpenPDF["Open PDF with optional password"]
    OpenPDF --> NormalizePages["Normalize selected pages"]
    NormalizePages --> InitZip["Initialize ZIP stream"]
    InitZip --> IteratePages["Iterate selected pages"]
    IteratePages --> GetImages["Get embedded images"]
    GetImages --> CheckDedup{"Already seen?"}
    CheckDedup -->|Yes| NextImage["Skip duplicate"]
    CheckDedup -->|No| ConvertPNG["Convert pixmap to PNG"]
    ConvertPNG --> WriteZip["Write image_N.png"]
    WriteZip --> UpdateProgress["Update progress"]
    UpdateProgress --> NextPage{"More pages?"}
    NextPage -->|Yes| IteratePages
    NextPage -->|No| FinalCheck{"Any images extracted?"}
    FinalCheck -->|No| RaiseNoImages["Raise no-images error"]
    FinalCheck -->|Yes| ReturnZip["Return ZIP bytes"]
```

**Diagram sources**
- [engine.py:201-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L201-L283)

**Section sources**
- [engine.py:1-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L283)

### Backend Router Analysis
The router enforces contract boundaries between the frontend and the engine.

#### Endpoints
| Endpoint | Method | Inputs | Output | Notes |
|---|---|---|---|---|
| `/api/pdf/extractor/info` | POST | `file`, optional `password` | Page count, thumbnail, image status | Synchronous preview helper |
| `/api/pdf/extractor/extract` | POST | `file`, optional `selected_pages`, optional `password`, optional `output_filename` | `job_id` | Asynchronous job; result delivered via shared progress/download system |

#### Validation and Error Handling
- Rejects non-PDF uploads with HTTP 422.
- Parses `selected_pages` as a JSON array of integers.
- Wraps engine failures in job store errors.
- Tags “no images” outcomes so the frontend can treat them as informational rather than fatal.

```mermaid
classDiagram
    class Router {
        +pdf_extractor_info(file, password)
        +extract(file, selected_pages, password, output_filename)
        -_read(upload)
        -_validate_pdf_upload(file)
        -_base_name(filename)
        -_parse_selected_pages(selected_pages)
        -_run_extract_job(job_id, raw, pages, password, source_filename, output_filename)
    }

    class JobStore {
        +create_job()
        +set_progress(job_id, pct)
        +set_done(job_id, result, filename, mime_type)
        +set_error(job_id, message)
    }

    class Engine {
        +get_pdf_info(data, password) dict
        +extract_images_zip(data, pages, password, source_filename, progress) bytes
    }

    Router --> JobStore : "creates and updates jobs"
    Router --> Engine : "calls extraction functions"
```

**Diagram sources**
- [router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [engine.py:201-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L201-L283)

**Section sources**
- [router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)

### Frontend UI Analysis
The frontend provides a dedicated extractor viewer with page selection controls, search navigation, and job lifecycle management.

#### UI Controls
| Control | Behavior |
|---|---|
| File drop zone | Accepts only `.pdf` files or `application/pdf` MIME types |
| Page grid | Shows one card per page, defaults all pages selected |
| Select All | Marks every page |
| Clear | Deselects all pages |
| Go to page | Highlights and scrolls to the requested page |
| Extract Images | Submits the selected pages to the backend |
| Change file | Resets the drop zone and clears extractor state |

#### Job Flow
1. Load PDF offline info and preview.
2. Build page cards and render thumbnails asynchronously.
3. Validate that at least one page is selected.
4. Send `FormData` with file, optional page list, and output name.
5. Connect to Server-Sent Events for progress.
6. Treat “no images” responses as informational notifications.
7. On success, show a ZIP download prompt.

```mermaid
flowchart TD
    FileSelected["PDF file selected"] --> ValidateFile["Validate PDF extension and MIME type"]
    ValidateFile --> LoadInfo["Load offline PDF info"]
    LoadInfo --> ShowViewer["Show page grid viewer"]
    ShowViewer --> RenderThumbnails["Render page thumbnails"]
    RenderThumbnails --> UserSelection["User selects pages"]
    UserSelection --> SubmitExtract["Submit extraction job"]
    SubmitExtract --> SSEProgress["Receive progress events"]
    SSEProgress --> NoImages{"No embedded images?"}
    NoImages -->|Yes| InfoNotification["Show informational notification"]
    NoImages -->|No| Complete{"Job completed?"}
    Complete -->|Yes| ShowDownload["Trigger ZIP download"]
    Complete -->|No| ContinueProgress["Continue updating progress"]
```

**Diagram sources**
- [extractor.js:451-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L786)

**Section sources**
- [extractor.js:1-200](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L200)
- [extractor.js:201-450](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L201-L450)
- [extractor.js:451-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L786)
- [extractor.css:1-544](file://frontend/tools/documents/pdf_tools/extractor/extractor.css#L1-L544)

## Extraction Capabilities and Use Cases

### Supported Capabilities
| Capability | Current Support | Details |
|---|---|---|
| Embedded image extraction | Yes | Extracts raster images referenced by PDF pages |
| Original resolution preservation | Partially | Images are converted to PNG; original container formats are not preserved |
| Password protection | Yes | Both preview and extraction accept an optional password |
| Page filtering | Yes | Users can select specific pages |
| ZIP packaging | Yes | Output is a ZIP containing PNG files |
| Batch processing | Limited | The extractor processes one PDF per job; batch workflows must submit multiple jobs |
| Plain text extraction | No | Not implemented by this component |
| Metadata extraction | No | Author, creation date, keywords, and other metadata are not exposed |
| Structural content extraction | No | Headings, paragraphs, tables, and layout structure are not parsed |
| OCR integration | No | OCR module exists elsewhere in the project, but the extractor does not call it |

### Practical Examples

#### Example 1: Extract Embedded Images from a Presentation PDF
Use case: A presentation contains many slides with embedded charts, diagrams, and photos.

Recommended steps:
1. Drop the PDF into the extractor.
2. Review the page grid and confirm which slides contain relevant images.
3. Use Select All if you want every slide’s embedded images.
4. Click Extract Images.
5. Download the resulting ZIP and open it to view `image_1.png`, `image_2.png`, and so on.

Notes:
- The extractor finds images referenced by pages, not necessarily every visual element on a page.
- Duplicate images referenced by multiple pages are stored once.

#### Example 2: Extract Images from a Scanned PDF Using OCR Integration
Current reality:
- The PDF Extractor does not perform OCR.
- It extracts embedded raster images, which may already be scanned page images.
- OCR functionality is available as a separate module in the broader project, but this extractor does not invoke it.

Practical approach:
- If the scanned PDF contains embedded page images, use the extractor to pull those images out.
- If the scanned PDF is text-layerless and has no embedded images, the extractor will report no usable images.
- For searchable text from scanned pages, use the project’s OCR tools separately.

#### Example 3: Collect Document Metadata for Cataloging Systems
Current reality:
- The extractor does not return author, title, creation date, keywords, or other metadata fields.
- The preview endpoint returns page count, a thumbnail, and image-quality status.

Recommendation:
- Use another PDF metadata tool in the project if metadata collection is required.
- Treat the extractor as an image-only pipeline.

#### Example 4: Parse Structured Content for Data Analysis
Current reality:
- The extractor does not parse headings, paragraphs, tables, or structured layouts.
- It does not return semantic content.

Recommendation:
- Use the project’s PDF-to-text, PDF-to-HTML, or PDF-to-spreadsheet conversion tools for structured analysis.
- Reserve the extractor for image assets.

**Section sources**
- [engine.py:201-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L201-L283)
- [router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [extractor.js:451-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L786)

## Frontend Interface Guide

### File Selection
- The frontend rejects non-PDF files with a warning notification.
- Accepted inputs are filenames ending with `.pdf` or files with MIME type `application/pdf`.

### Preview and Page Grid
- After loading a PDF, the interface shows:
  - File name and page count.
  - An information panel with page badge, selection summary, Change file, and Extract Images buttons.
  - A page grid with thumbnail placeholders and selection overlays.
- Thumbnails load asynchronously; failed previews display a limited preview warning.

### Page Selection Controls
- Default state: all pages selected.
- Select All marks every page.
- Clear removes all selections.
- Each page card has a Select button and selection overlay.
- The search input highlights and scrolls to a specified page number.

### Submission and Results
- Extraction requires at least one selected page.
- The frontend sends FormData with:
  - `file`
  - `output_filename`
  - `selected_pages` (only when not all pages are selected)
- Progress is updated via Server-Sent Events.
- Success triggers a ZIP download.
- “No images” outcomes are shown as informational notifications and reset the UI without a red error state.

```mermaid
flowchart TD
    DropPDF["Drop PDF"] --> Validate["Validate PDF"]
    Validate --> Preview["Show preview and page grid"]
    Preview --> SelectPages["Select pages"]
    SelectPages --> Submit["Submit extraction"]
    Submit --> Progress["Receive progress events"]
    Progress --> Result{"Result type"}
    Result -->|Success| Download["Download ZIP"]
    Result -->|No images| Info["Show informational notification"]
    Result -->|Error| ErrorState["Show error state"]
```

**Diagram sources**
- [extractor.js:451-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L786)

**Section sources**
- [extractor.js:1-200](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L200)
- [extractor.js:201-450](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L201-L450)
- [extractor.js:451-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L786)
- [extractor.css:1-544](file://frontend/tools/documents/pdf_tools/extractor/extractor.css#L1-L544)

## Backend Processing Parameters

### Input Parameters
| Parameter | Location | Type | Description |
|---|---|---|---|
| `file` | Form-data | Binary PDF | Required PDF upload |
| `selected_pages` | Form-data | JSON string array of integers | Optional 1-based page numbers |
| `password` | Form-data | String | Optional PDF password |
| `output_filename` | Form-data | String | Optional output ZIP stem; automatically suffixed with `.zip` |

### Processing Rules
- Non-PDF uploads return HTTP 422.
- Invalid `selected_pages` JSON returns HTTP 422.
- Pages outside the valid range raise a `ValueError`.
- Empty page selections raise a `ValueError`.
- Missing or incorrect passwords raise a `ValueError`.
- No embedded images raise a `ValueError`, tagged as a no-images outcome.

### Output Organization
- ZIP entries are named `image_1.png`, `image_2.png`, etc.
- Duplicate images across pages are deduplicated by cross-reference identifier.
- The output filename defaults to `<document_stem>_images.zip`.

```mermaid
flowchart TD
    Request["POST /api/pdf/extractor/extract"] --> ValidateUpload["Validate PDF upload"]
    ValidateUpload --> ParsePages["Parse selected_pages"]
    ParsePages --> ValidatePages["Validate page range"]
    ValidatePages --> SubmitJob["Submit background job"]
    SubmitJob --> RunEngine["Run extract_images_zip"]
    RunEngine --> Deduplicate["Deduplicate embedded images"]
    Deduplicate --> ConvertPNG["Convert to PNG"]
    ConvertPNG --> BuildZip["Build ZIP archive"]
    BuildZip --> StoreResult["Store ZIP result"]
    StoreResult --> SSEComplete["Send completion event"]
```

**Diagram sources**
- [router.py:61-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L61-L160)
- [engine.py:201-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L201-L283)

**Section sources**
- [router.py:61-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L61-L160)
- [engine.py:201-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L201-L283)

## Dependency Analysis
The extractor depends on several libraries and internal modules:

| Dependency | Role |
|---|---|
| FastAPI | HTTP routing and request handling |
| PyMuPDF (`fitz`) | PDF opening, page iteration, image enumeration, pixmap rendering |
| Pillow (`PIL`) | Fallback image conversion and quality inspection |
| ZIP standard library | In-memory ZIP archive creation |
| Background job store | Job lifecycle and result storage |
| Shared progress endpoints | Server-Sent Events progress streaming |
| Frontend PDF renderer | Client-side PDF preview and thumbnail rendering |

```mermaid
graph LR
    FE["Frontend extractor.js"] --> API["FastAPI router.py"]
    API --> Jobs["Job store"]
    API --> Engine["engine.py"]
    Engine --> FitZ["PyMuPDF fitz"]
    Engine --> PIL["Pillow"]
    Engine --> ZipLib["ZIP"]
    API --> SSE["Progress/SSE"]
```

**Diagram sources**
- [extractor.js:1-60](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L60)
- [router.py:1-40](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L40)
- [engine.py:1-30](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L30)

**Section sources**
- [router.py:1-40](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L40)
- [engine.py:1-30](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L30)
- [extractor.js:1-60](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L60)

## Performance Considerations

### Large Documents
- Thumbnail rendering happens per page in the frontend, yielding to the main thread between pages to keep the UI responsive.
- The backend iterates selected pages and their embedded images.
- Memory usage includes:
  - Raw uploaded PDF bytes.
  - Pixmap representations during conversion.
  - In-memory ZIP buffer.
  - Base64 thumbnail data for preview.

### Optimization Opportunities
- Prefer selecting fewer pages when only a subset needs extraction.
- Avoid submitting extremely large PDFs unless necessary.
- Reuse the same output filename pattern for predictable batch organization.
- For documents with many duplicated images, expect deduplication benefits.

### Memory Patterns
- The ZIP is built in memory before returning bytes to the job store.
- PyMuPDF pixmap conversions may allocate temporary buffers.
- Pillow fallbacks add extra conversion overhead when direct pixmap-to-PNG fails.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Errors and Resolutions
| Symptom | Likely Cause | Resolution |
|---|---|---|
| Invalid File Format | Selected file is not a PDF | Choose a `.pdf` file or ensure MIME type is `application/pdf` |
| Could not read PDF | Corrupted or unsupported PDF | Try reopening or repairing the PDF |
| PDF has no pages | Empty or invalid PDF | Use a PDF with at least one page |
| Password-protected PDF | Missing or incorrect password | Supply the correct password in the request |
| Page out of range | Selected page number exceeds page count | Adjust page selection |
| Select at least one page | No pages selected | Use Select All or manually select pages |
| No embedded images were found | PDF has no embedded raster images | Use another tool for text or metadata extraction |
| Only tiny embedded images were found | Images are too small to be useful | Expect minimal extraction value |
| Images too blurry or low quality | Embedded images lack sharpness | Quality inspection detected low-quality content |
| Lost connection to backend | FastAPI service stopped or unreachable | Restart the backend service |
| Upload failed | Network or server error | Retry the operation and verify the backend is running |

### Error Classification
- HTTP 422 errors occur for invalid uploads, malformed page lists, or synchronous validation failures.
- Background job errors include engine exceptions and unexpected failures.
- No-images outcomes are intentionally treated as informational, not fatal.

**Section sources**
- [router.py:61-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L61-L160)
- [engine.py:1-50](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L50)
- [engine.py:201-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L201-L283)
- [extractor.js:451-786](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L786)

## Conclusion
The PDF Extractor is a focused, offline image extraction tool. It excels at pulling embedded raster images from PDFs, supporting password-protected files, selective page extraction, and ZIP packaging. It does not implement plain-text extraction, metadata extraction, structural content parsing, or OCR integration.

For comprehensive document processing:
- Use the extractor for embedded images.
- Use OCR tools separately for searchable text from scanned PDFs.
- Use metadata tools for cataloging systems.
- Use PDF-to-text or PDF-to-structured-output tools for analytical workflows.

The design prioritizes safety, clarity, and local processing, making it suitable for privacy-sensitive environments while leaving advanced content extraction to other specialized components.

[No sources needed since this section summarizes without analyzing specific files]