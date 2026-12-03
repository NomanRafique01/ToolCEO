# PDF Extractor

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/pdf_tools/extractor/engine.py)
- [router.py](file://backend/tools/documents/pdf_tools/extractor/router.py)
- [extractor.js](file://frontend/tools/documents/pdf_tools/extractor/extractor.js)
- [extractor.css](file://frontend/tools/documents/pdf_tools/extractor/extractor.css)
- [progress.js](file://frontend/tools/shared/progress.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Supported Extraction Targets](#supported-extraction-targets)
3. [Architecture Overview](#architecture-overview)
4. [Project Structure](#project-structure)
5. [Core Components](#core-components)
6. [User Interface and Workflow](#user-interface-and-workflow)
7. [Processing Parameters](#processing-parameters)
8. [Practical Examples](#practical-examples)
9. [Performance Considerations](#performance-considerations)
10. [Troubleshooting Guide](#troubleshooting-guide)
11. [Conclusion](#conclusion)

## Introduction
ToolCEO’s PDF Extractor is a focused offline tool for extracting embedded raster images from PDF documents. It does not extract plain text, tables, or structured data such as CSV or JSON. Its primary output is a ZIP archive containing PNG images extracted from selected pages, making it appropriate for recovering photos, diagrams, charts, figures, and other embedded visuals embedded inside a PDF.

The implementation runs locally through FastAPI and an Electron-based desktop UI. Image inspection uses PyMuPDF and Pillow; background extraction jobs and progress streaming use ToolCEO’s shared job executor and Server-Sent Events (SSE) infrastructure. No user files are uploaded to external servers during normal operation.

This page documents what the current extractor actually supports — embedded image recovery — and what it intentionally does not support, including text scanning, table recognition, full metadata harvesting, OCR conversion, or direct CSV/JSON export.

[No sources needed since this section summarizes the tool scope]

## Supported Extraction Targets
| Target | Status | Current Behavior |
|---|---|---|
| Embedded raster images | Supported | Extracted as lossless PNGs named `image_1.png`, `image_2.png`, etc., inside a ZIP archive |
| Entire-document extraction | Supported | Submit without a selected-page filter |
| Selected-page extraction | Supported | Accepts 1-based page numbers |
| Password-protected PDFs | Supported | Optional password parameter passed to the backend extraction job |
| First-page preview thumbnail | Supported | Used to populate the first grid card and the drop-zone thumbnail |
| Background-job progress | Supported | SSE updates from `/api/progress/{job_id}` |
| Downloadable ZIP result | Supported | Triggered after a successful job completion |
| Plain-text extraction | Not supported | This module only extracts embedded images |
| Structured-data export | Not supported | No CSV, JSON, SQL, or markdown export |
| Table recognition | Not supported | Tables are not recognized as tabular structures |
| Full metadata harvesting | Partial | Preview returns page count, image quality status, and a JPEG thumbnail — not complete PDF metadata fields |
| OCR and searchable text generation | Not supported | Separate modular engines may exist at a higher level, but are not part of this extractor |
| User-controlled resolution scaling | Not exposed | Images are converted through PyMuPDF/Pillow pipelines without explicit scale or DPI parameters in the frontend |
| Format-specific image filters | Not exposed | The engine converts usable resources to PNG; it does not expose per-image format selection |

The extractor deliberately avoids claiming broader extraction capabilities. If text, tables, or structured reports are the goal, users should choose another ToolCEO module or plan for future extensions.

**Section sources**
- [engine.py:1-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L283)
- [router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [extractor.js:1-731](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L731)

## Architecture Overview
The PDF Extractor combines three concerns:

1. **Frontend viewer**: renders a page grid, maintains selection state, previews the first page, and starts the extraction workflow.
2. **Backend router**: validates uploads, parses optional page selections, creates background jobs, and maps validation errors to HTTP 422 responses.
3. **Backend engine**: opens PDF bytes through PyMuPDF, inspects embedded images, converts them to PNG, and writes sequential PNGs into a ZIP file.

```mermaid
graph TB
    User["User"] --> FE["Frontend<br/>extractor.js"]
    FE --> InfoLocal["Local PDF Info<br/>getOfflinePdfInfo()"]
    FE --> APIExtract["FastAPI /extract<br/>router.py"]
    APIExtract --> Jobs["Job Executor<br/>background store"]
    Jobs --> Engine["Extraction Engine<br/>engine.py"]
    Engine --> PyMuPDF["PyMuPDF / fitz"]
    Engine --> Pillow["Pillow / PIL"]
    Engine --> ZIP["ZIP Archive"]
    Jobs --> SSE["SSE Progress Store"]
    SSE --> FE
    FE --> Download["ZIP Download"]
```

**Diagram sources**
- [extractor.js:451-731](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L731)
- [router.py:60-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L60-L160)
- [engine.py:201-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L201-L283)

### Request Flow
```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend extractor.js"
    participant Local as "Local PDF loader"
    participant R as "FastAPI router.py"
    participant E as "Engine engine.py"
    participant S as "SSE Progress Store"

    User->>FE: Select PDF file
    FE->>Local: getOfflinePdfInfo(file, 0.5)
    Local-->>FE: {page_count, thumbnail, pdfDoc}
    FE->>FE: Render page-grid viewer
    User->>FE: Select pages and click Extract Images
    FE->>R: POST /api/pdf/extractor/extract
    R->>S: Create background job
    R-->>FE: {job_id}
    loop Progress updates
        S-->>FE: SSE {state, progress, filename?}
    end
    alt Success
        S-->>FE: done + filename
        FE->>FE: Download ZIP
    else No images found
        S-->>FE: error tagged NO_IMAGES
        FE->>FE: Show informational notification
    else Processing error
        S-->>FE: error
        FE->>FE: Show red error state
    end
```

**Diagram sources**
- [extractor.js:451-731](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L731)
- [router.py:60-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L60-L160)
- [engine.py:201-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L201-L283)

## Project Structure
| Layer | File | Responsibility |
|---|---|---|
| Backend engine | `backend/tools/documents/pdf_tools/extractor/engine.py` | Validates PDF bytes, opens encrypted PDFs, inspects embedded images, converts to PNG, produces ZIP archives |
| Backend router | `backend/tools/documents/pdf_tools/extractor/router.py` | Exposes FastAPI endpoints under `/api/pdf/extractor` for synchronous info and asynchronous extraction |
| Frontend logic | `frontend/tools/documents/pdf_tools/extractor/extractor.js` | Loads PDF information locally, renders the viewer and grid, manages selection, submits background jobs, handles SSE download flows |
| Frontend styling | `frontend/tools/documents/pdf_tools/extractor/extractor.css` | Styles the dark-themed viewer, top bar, page grid, selection overlays, info panel, and responsive layouts |
| Shared progress utilities | `frontend/tools/shared/progress.js` | Provides reusable helpers for progress rings, download cards, error display, and drop-zone reset behavior |

**Section sources**
- [engine.py:1-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L283)
- [router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [extractor.js:1-731](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L731)
- [extractor.css:1-544](file://frontend/tools/documents/pdf_tools/extractor/extractor.css#L1-L544)
- [progress.js:1-100](file://frontend/tools/shared/progress.js#L1-L100)

## Core Components

### Backend Engine
The engine implements the actual PDF-to-ZIP pipeline:

- **Format validation**: Rejects inputs that do not contain a `%PDF-` header within the first 1024 bytes.
- **Encrypted PDF handling**: Detects password requirements, requires authentication when requested, and raises controlled messages for missing or incorrect passwords.
- **Page normalization**: Converts 1-based user page numbers to safe 0-based indices, deduplicates pages, and rejects out-of-range values.
- **Image conversion**: Uses PyMuPDF pixmap conversion with RGB fallback paths through Pillow, especially for unsupported color spaces or alpha-related conversions.
- **Embedded image inspection**: Tracks total image count, small images below minimum edge/pixel thresholds, blurriness determined by grayscale variance sampling, and whether any usable image exists.
- **Preview response**: Returns page count, base64 JPEG thumbnail of the first page, and image quality status.
- **ZIP extraction**: Iterates selected pages, deduplicates embedded images by XREF, writes sequentially numbered PNGs, and reports progress between pages.

Key exception cases include invalid formats, empty pages, missing passwords, incorrect passwords, out-of-range selections, unsupported image conversions, and zero embedded images in the selected range.

**Section sources**
- [engine.py:1-200](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L200)
- [engine.py:201-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L201-L283)

### Backend Router
The router exposes two endpoints under `/api/pdf/extractor`:

| Endpoint | Method | Purpose |
|---|---|---|
| `/info` | POST | Returns page count, first-page thumbnail, and image quality inspection for a PDF |
| `/extract` | POST | Creates a background job that extracts embedded images as PNGs in a ZIP archive |

Validation rules:

- Uploads must appear to be PDFs based on filename extension or MIME type.
- `selected_pages` must be a valid JSON array of integers.
- Output filenames are sanitized by keeping alphanumeric characters plus hyphens and underscores, defaulting to `<document_stem>_images.zip`.
- Successful submission returns `202 Accepted` with a `job_id`.
- Validation failures return `422 Unprocessable Entity`.
- ValueErrors from the engine with “no embedded images” are tagged with a `NO_IMAGES:` prefix so the frontend can treat them as informational outcomes rather than hard failures.

**Section sources**
- [router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)

### Frontend Logic
The frontend owns the end-to-end extraction experience:

- Validates dropped or picked files as PDFs.
- Renders a drop-zone thumbnail before opening the full viewer.
- Builds a dedicated extractor viewer with a top bar, search field, action buttons, and a page grid.
- Maintains selected-page state using a JavaScript `Set`.
- Defaults all pages to selected.
- Renders the first page thumbnail from local PDF metadata and lazy-loads remaining thumbnails through `pdfRenderer.loadPdfDocument`.
- Submits extraction as `FormData` with the file, optional selected pages, and generated output filename.
- Connects to an SSE progress stream under `/api/progress/{job_id}`.
- Treats “no images” SSE messages as an informational notification rather than a failed background job.
- Triggers a ZIP download on success.
- Resets the drop zone, removes the extractor panel, and restores the active tool’s drop zone afterward.

An important implementation detail is that `_loadPdfIntoViewer` no longer calls the backend `/api/pdf/extractor/info` endpoint for the initial preview. Instead, it obtains PDF metadata locally through `getOfflinePdfInfo`, sets up progress in the drop zone, renders the viewer, shows the PDF thumbnail and info panel, then performs background PDF document loading separately for thumbnail rendering. Errors during this local load path are shown inside the drop zone via `showError`, and normal completion calls `resetZoneContent` followed by thumbnail and panel rendering rather than propagating validation errors upward through a shared drop-zone helper.

**Section sources**
- [extractor.js:1-200](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L200)
- [extractor.js:201-450](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L201-L450)
- [extractor.js:451-731](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L731)
- [progress.js:1-100](file://frontend/tools/shared/progress.js#L1-L100)

### Frontend Styling
The extractor UI follows a dark theme with a pink accent variable (`--extractor-color`). Major visual areas include:

- Sticky-style top bar with back navigation, file metadata, selection controls, and an Extract Images button.
- Search row with a placeholder input and find control.
- Responsive page grid using selectable cards with selection overlays.
- Skeleton placeholders while thumbnails load.
- An info panel above the drop area summarizing page count and selection state.
- Mobile-responsive breakpoints and CSS variables controlling backgrounds derived from the active tool color.

**Section sources**
- [extractor.css:1-544](file://frontend/tools/documents/pdf_tools/extractor/extractor.css#L1-L544)

## User Interface and Workflow

### File Input
Users select a PDF through the standard ToolCEO file picker or drag-and-drop. The frontend validates both filename extension (`.pdf`) and MIME type (`application/pdf`). Non-PDF files receive a warning notification.

### Drop-Zone Thumbnail and Info Panel
After successfully reading the PDF locally:
- The drop zone is cleared and replaced with a PDF thumbnail card.
- The extractor info panel appears with page count and a selection summary.
- Users can click Change file to return to an idle drop zone.
- Users can click Extract Images to open the viewer.

### Viewer
Clicking Extract Images transitions the UI into a full viewer:
- Back button closes the viewer and restores the card view.
- File name and page-count metadata update in the top bar.
- Select All selects every page; Clear deselects all pages.
- Search finds the nearest numeric page value, highlights matching cards, and scrolls the grid and main content into view.
- A responsive grid shows one card per page.
- Only the first card receives an immediate thumbnail; remaining cards render asynchronously in batches of four.

### Page Selection
By default, every page is selected. Each card shows:
- A selectable thumbnail stage
- A selected overlay with check icon
- Page number label
- Toggle button showing Selected or Select

Selection state updates both the viewer header and the info panel.

### Submission and Results
When users submit:
1. The frontend checks that at least one page is selected.
2. The info panel is removed and the viewer is closed.
3. The drop zone shows “Extracting images...”
4. A background job is registered in `toolstate` and submitted to the backend.
5. SSE events update background job state and the progress ring.
6. On success, the front end triggers a ZIP download and optionally pushes a success notification.
7. On a “no images” outcome, an informational notification appears and the drop zone is fully reset without entering a failed job state.
8. On real errors, a red error state is shown.

```mermaid
flowchart TD
    OpenViewer["Open Extractor Viewer"] --> BuildGrid["Build Page Grid<br/>Default: All Pages Selected"]
    BuildGrid --> UserAction{"User Action"}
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
    SubmitCheck -->|Yes| Submit["Submit FormData<br/>with selected_pages"]
```

**Diagram sources**
- [extractor.js:201-450](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L201-L450)
- [extractor.js:600-731](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L600-L731)

**Section sources**
- [extractor.js:1-200](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L200)
- [extractor.js:201-450](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L201-L450)
- [extractor.js:451-731](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L731)

## Processing Parameters

### Frontend Payload
| Parameter | Type | Default | Behavior |
|---|---|---|---|
| `file` | PDF bytes | Required | Uploaded PDF file |
| `password` | String | None | Passed to the backend if supplied by caller logic |
| `selected_pages` | JSON string of integers | Omitted when all pages are selected | Controls which 1-based pages the backend extracts |
| `output_filename` | String | `<stem>_images.zip` | Controls the ZIP filename sent to the backend |

The frontend builds the default output filename from the original document name by removing its extension and appending `_images.zip`. The selected page array is only included in `FormData` when the selection differs from the full page set.

### Backend Parameters
The backend endpoint accepts:
- `file` (form file)
- `selected_pages` (optional JSON-formatted list of page numbers)
- `password` (optional string)
- `output_filename` (optional string)

It generates a sanitized default name by stripping non-alphanumeric characters except hyphens and underscores, ensuring the final name ends in `.zip`.

### PDF Opening and Encryption
The backend enforces:
- Valid `%PDF-` magic header
- At least one page
- Authentication for password-protected PDFs
- Correct password for encrypted PDFs

### Page Scope
- Without `selected_pages`, all pages are processed.
- With `selected_pages`, the backend converts 1-based values to 0-based indices, deduplicates them, and rejects any value outside `1..page_count`.
- Empty normalized selections raise an error.

### Output Format
- ZIP archive
- PNG images
- Sequential naming: `image_1.png`, `image_2.png`, ...
- Duplicate XREFs across selected pages are skipped once

### Conversion Pipeline
1. Try native PyMuPDF PNG conversion.
2. Fallback to RGB pixmap conversion.
3. Fall back further to Pillow for complex color-space handling.
4. Convert grayscale and CMYK resources to RGB for compatibility.
5. Save as PNG.

If none of these paths succeed, extraction fails.

**Section sources**
- [extractor.js:600-731](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L600-L731)
- [router.py:45-120](file://backend/tools/documents/pdf_tools/extractor/router.py#L45-L120)
- [engine.py:1-200](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L200)
- [engine.py:201-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L201-L283)

## Practical Examples

### Example 1: Extract Product Catalog Images
Useful when product photos are embedded in a PDF catalog.

1. Select the PDF.
2. Review the first-page thumbnail and verify page coverage.
3. Keep all pages selected unless you know some catalogs have blank pages.
4. Click Extract Images.
5. Download the ZIP and inspect the PNG files for layout-ready assets.

This workflow targets recovered visuals, not searchable text.

### Example 2: Isolate Diagrams from Technical Reports
Technical PDFs often embed charts and schematics useful for presentations or documentation.

1. Load the report.
2. Optionally search for specific pages to confirm coverage.
3. Select only relevant pages when possible.
4. Run extraction.
5. Use resulting PNGs as standalone graphics.

### Example 3: Recover Scanned Page Thumbnails
Some scanned PDFs include embedded raster thumbnails rather than clean vector layers. The extractor can recover those images even when text extraction is unavailable. If the tool reports no usable images, the scan may be a scanned page stored purely as vector drawing instructions without embedded raster assets.

### Example 4: Prepare Images for Post-Processing
PNG outputs are suitable for downstream resizing, compression, analysis, or archival tools. Because the extractor focuses on image extraction rather than format conversion options, post-processing remains a separate step.

[No sources needed since this section provides conceptual usage guidance]

## Performance Considerations

### Local PDF Metadata
The initial preview uses local PDF metadata to avoid an unnecessary backend round-trip for basic page-count and first-page thumbnail information. Rendering remains client-side until extraction begins.

### Thumbnail Rendering
Thumbnails are rendered in batches of four pages to keep the UI responsive. Each batch awaits concurrent rendering; failed pages show a “Preview failed” placeholder rather than halting the entire grid build.

### Selection Efficiency
Sending only selected pages reduces backend work when the user chooses a subset. The frontend omits `selected_pages` when all pages are selected.

### Embedded Image Inspection
Before returning preview quality status, the backend samples embedded images and checks:
- Minimum edge length
- Minimum pixel count
- Sharpness variance through grayscale sampling
A sample limit prevents excessive CPU use for very large PDFs.

### ZIP Creation
Extraction iterates only selected pages and deduplicates embedded images by XREF. This prevents repeatedly converting the same underlying image resource even when referenced by multiple pages.

### Background Jobs and SSE
Long-running extractions run through a background job store, so progress updates come via SSE and do not freeze the browser page.

**Section sources**
- [extractor.js:451-550](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L451-L550)
- [engine.py:110-200](file://backend/tools/documents/pdf_tools/extractor/engine.py#L110-L200)
- [engine.py:220-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L220-L283)

## Troubleshooting Guide

### No Images Found Notification
**Symptoms:**
- Informational notification saying no images were found.
- Extractor panel resets.
- Drop zone returns to idle without a failed-job badge.

**Cause:**
The backend raised a value error mentioning “no embedded images,” which the router tags with `NO_IMAGES:`. The frontend treats this as an informational outcome rather than a hard failure.

**Actions:**
- Confirm the PDF contains embedded raster images.
- Try a different PDF.
- Choose a tool oriented toward text, tables, or metadata when images are not the target.

**Section sources**
- [router.py:90-120](file://backend/tools/documents/pdf_tools/extractor/router.py#L90-L120)
- [extractor.js:475-530](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L475-L530)
- [engine.py:120-200](file://backend/tools/documents/pdf_tools/extractor/engine.py#L120-L200)

### Garbled, Blank, or Low-Quality Images
**Symptoms:**
- ZIP has fewer images than expected.
- Some images appear distorted, low-resolution, or unusable.

**Likely causes:**
- PDF does not embed usable raster images.
- Embedded images are too small or too blurry according to engine thresholds.
- Color-space conversion failed through PyMuPDF and Pillow fallback paths.

**Actions:**
- Verify the PDF contains embedded raster assets.
- Narrow extraction to likely pages.
- Check the preview image-quality status when available.
- Do not confuse a scanned raster page stored as drawing primitives with an embedded high-resolution image.

**Section sources**
- [engine.py:1-200](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L200)
- [engine.py:220-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L220-L283)

### Invalid File Format
**Symptoms:**
- Frontend warning about selecting a valid PDF file.
- Backend returns HTTP 422 for non-PDF uploads.

**Actions:**
- Ensure the chosen file has a `.pdf` extension.
- Ensure its MIME type is `application/pdf`.
- Renaming a non-PDF file to `.pdf` does not make it a valid PDF.

**Section sources**
- [extractor.js:710-731](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L710-L731)
- [router.py:30-45](file://backend/tools/documents/pdf_tools/extractor/router.py#L30-L45)

### Incorrect or Missing Password
**Symptoms:**
- Backend reports the PDF is password-protected.
- Backend reports an incorrect password.

**Actions:**
- Supply the correct password where supported by the caller chain.
- Verify the PDF is not corrupted.
- Omit the password when the PDF is not encrypted.

**Section sources**
- [engine.py:20-45](file://backend/tools/documents/pdf_tools/extractor/engine.py#L20-L45)
- [router.py:100-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L100-L160)

### Out-of-Range Pages
**Symptoms:**
- Backend rejects selected pages.
- Frontend warns that a searched page is out of range.

**Actions:**
- Use 1-based page numbers.
- Check the reported page count.
- Use Select All when uncertain.

**Section sources**
- [engine.py:47-75](file://backend/tools/documents/pdf_tools/extractor/engine.py#L47-L75)
- [extractor.js:201-250](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L201-L250)

### Special Characters and Filenames
The extractor sanitizes output stems by preserving only alphanumeric characters, hyphens, and underscores. This avoids problematic characters in ZIP file names but can shorten or alter unusual document titles.

**Section sources**
- [router.py:52-65](file://backend/tools/documents/pdf_tools/extractor/router.py#L52-L65)

### Viewer State After Cancel or Error
Because `_loadPdfIntoViewer` now handles local error cases within the extractor flow, callers no longer rely on a shared validation helper to clear or reset the drop zone. Normal completion clears the drop zone explicitly before building thumbnails and panels; errors are shown inside the drop zone through `showError`. This separation keeps extractor loading more self-contained.

**Section sources**
- [extractor.js:475-540](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L475-L540)
- [progress.js:1-100](file://frontend/tools/shared/progress.js#L1-L100)

## Conclusion
ToolCEO’s PDF Extractor is a specialized offline image recovery tool. It validates PDFs, previews page structure, lets users select entire documents or specific pages, and returns embedded images as PNGs inside a downloadable ZIP archive. The frontend loads initial PDF metadata locally and delegates long-running extraction to a background job with SSE progress updates. The backend uses PyMuPDF and Pillow for robust image conversion, deduplicates embedded images by XREF, and treats missing-image results as informational outcomes rather than hard failures.

It does not implement general-purpose text extraction, table recognition, structured export, or metadata harvesting. Its value lies in recovering embedded visuals from PDFs already present on the user’s machine, fitting ToolCEO’s privacy-first, desktop-oriented design. For workflows needing OCR, text parsing, tables, or report exports, users should choose another applicable ToolCEO module.