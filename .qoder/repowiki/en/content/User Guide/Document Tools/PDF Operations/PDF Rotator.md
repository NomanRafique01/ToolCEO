# PDF Rotator

<cite>
**Referenced Files in This Document**   
- [README.md](file://README.md)
- [engine.py](file://backend/tools/documents/pdf_tools/rotate/engine.py)
- [router.py](file://backend/tools/documents/pdf_tools/rotate/router.py)
- [rotate.js](file://frontend/tools/documents/pdf_tools/rotate/rotate.js)
- [rotate.css](file://frontend/tools/documents/pdf_tools/rotate/rotate.css)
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
9. [Practical Usage Examples](#practical-usage-examples)
10. [Conclusion](#conclusion)

## Introduction
ToolCEO’s PDF Rotator is a local, offline tool for correcting page orientation and organizing document layouts. It lets you rotate individual pages or all pages at once, preview every page visually, delete unwanted pages before saving, and export the modified PDF. The backend performs rotation entirely on your machine using PyMuPDF, while the frontend provides a grid-based viewer with per-page controls and bulk actions.

Key capabilities:
- Rotate pages by 90°, 180°, or 270°.
- Rotate one page or all visible pages at once.
- Preview each page as a rendered thumbnail.
- Delete pages before saving to reduce output size.
- Save the rotated or modified PDF back into ToolCEO’s download workflow.

This documentation explains how the tool works end-to-end, what inputs it accepts, how the interface behaves, and how to handle common scenarios and errors.

**Section sources**
- [README.md:1-279](file://README.md#L1-L279)

## Project Structure
The PDF Rotator spans three layers:

| Layer | Responsibility | Key files |
|---|---|---|
| Frontend UI | File selection, page grid, thumbnails, rotation state, save request | [rotate.js](file://frontend/tools/documents/pdf_tools/rotate/rotate.js), [rotate.css](file://frontend/tools/documents/pdf_tools/rotate/rotate.css) |
| Backend API | Request validation, base64 decoding, error mapping | [router.py](file://backend/tools/documents/pdf_tools/rotate/router.py) |
| Processing engine | PDF validation, thumbnail generation, cumulative page rotation, output serialization | [engine.py](file://backend/tools/documents/pdf_tools/rotate/engine.py) |

```mermaid
graph TB
    User["User"]
    Dropzone["ToolCEO Drop Zone"]
    Viewer["Rotate Pages Viewer<br/>Frontend"]
    Renderer["PDF.js Thumbnail Renderer"]
    ApiClient["Frontend API Client"]
    Router["FastAPI Rotate Router"]
    Engine["PyMuPDF Rotation Engine"]
    Output["Rotated PDF Blob"]

    User --> Dropzone
    Dropzone --> Viewer
    Viewer --> Renderer
    Viewer --> ApiClient
    ApiClient --> Router
    Router --> Engine
    Engine --> Output
    Output --> Viewer
```

**Diagram sources**
- [rotate.js:1-748](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L1-L748)
- [router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [engine.py:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)

**Section sources**
- [rotate.js:1-748](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L1-L748)
- [router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [engine.py:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)

## Core Components

### Frontend Viewer
The viewer manages the user experience after a PDF is selected:

- **File acceptance:** Only `.pdf` filenames or `application/pdf` MIME types are accepted.
- **Viewer activation:** A dedicated viewer overlay replaces the standard card view when rotating.
- **Page grid:** Pages are shown as cards with a thumbnail area, page number, rotation buttons, and a delete button.
- **Bulk controls:** “Left” rotates all non-deleted pages by −90°; “Right” rotates all non-deleted pages by +90°.
- **Rotation state:** Each page has an internal cumulative rotation value that starts at 0°.
- **Delete state:** Marked pages are disabled for rotation, visually dimmed, and included in the final deletion list.
- **Search navigation:** Typing a page number highlights that card and scrolls it into view inside the grid and the main application content.
- **Dropzone preview:** After the first page thumbnail is ready, the dropzone preview updates with a JPEG representation of that page. During initial load, the dropzone only shows the selected filename without a processing progress bar.
- **Save flow:** Clicking “Apply & Save” closes the viewer, scrolls the page to the top, sets up ToolCEO’s background job UI, sends a JSON save request containing the original PDF, per-page rotation values, and deleted page indices, and finally shows the result through the dropzone’s download card.

Important behaviors:
- Rotation angles are normalized to 0°, 90°, 180°, or 270°.
- Deleting a page prevents further rotation changes to that page.
- Saving is blocked if all pages are deleted.
- The saved filename is either `rotated_<original>.pdf` or `modified_<original>.pdf` when pages were deleted.
- The viewer positions itself near the top of `#main-content` as soon as it becomes visible; this scrolling happens inline during the viewer render phase, not after the entire PDF grid finishes loading.
- Thumbnail rendering uses batches of four pages resolved together with `Promise.all`, rather than yielding to the main thread between individual pages.
- The page search input uses the placeholder text “Go to page (e.g. 5)...”.
- The external helper `ensureRotateViewerAligned()` is not used by the viewer, and no global window resize listener is attached for rotation alignment.

**Section sources**
- [rotate.js:1-140](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L1-L140)
- [rotate.js:141-340](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L141-L340)
- [rotate.js:341-520](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L341-L520)
- [rotate.js:521-748](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L521-L748)
- [rotate.css:1-516](file://frontend/tools/documents/pdf_tools/rotate/rotate.css#L1-L516)

### Backend Router
The router exposes two endpoints:

| Endpoint | Purpose | Input | Output |
|---|---|---|---|
| `POST /api/pdf/rotate/info` | Returns page count and a first-page JPEG thumbnail for preview flows | Uploaded PDF file and optional password form field | JSON with `page_count` and `thumbnail` |
| `POST /api/rotate-pdf` | Applies rotations and optional page deletions | Base64-encoded PDF, array of per-page rotation angles, optional deleted page indices, optional password | JSON with base64-encoded output PDF |

Validation details:
- Uploads must look like a PDF by filename or content type.
- Base64 payloads are decoded safely; invalid data returns a client-friendly error.
- Rotation values are validated and normalized to multiples of 90°.
- Validation errors map to HTTP 422; unexpected processing errors map to HTTP 500.

**Section sources**
- [router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)

### Processing Engine
The engine performs all PDF work locally with PyMuPDF:

- **PDF validation:** Checks for a PDF header near the start of the bytes and rejects empty or unreadable documents.
- **Password handling:** Rejects encrypted PDFs without a password and rejects incorrect passwords.
- **Thumbnail generation:** Renders the first page at a fixed matrix scale and returns a base64 JPEG thumbnail.
- **Rotation normalization:** Converts any integer angle to one of 0°, 90°, 180°, or 270°.
- **Cumulative rotation model:** Each page receives its absolute cumulative rotation value from the frontend.
- **Selective page deletion:** Deletes marked pages after applying rotations, preserving remaining pages.
- **Output serialization:** Saves the document with garbage collection, deflation, and cleanup enabled, then closes the document.

Error behavior:
- Invalid format, no pages, wrong password, mismatched rotation count, and attempts to delete all pages raise descriptive errors.

**Section sources**
- [engine.py:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)

## Architecture Overview
The PDF Rotator follows a straightforward client-server architecture within ToolCEO’s local desktop environment.

```mermaid
sequenceDiagram
    participant User as "User"
    participant Viewer as "Frontend Viewer"
    participant PdfJs as "PDF.js Renderer"
    participant Api as "FastAPI Router"
    participant Engine as "PyMuPDF Engine"

    User->>Viewer: Select or drop PDF
    Viewer->>PdfJs: Load document and render thumbnails
    PdfJs-->>Viewer: Page thumbnails in batches
    Viewer->>Api: POST /api/rotate-pdf<br/>base64 PDF + rotations + deleted pages
    Api->>Api: Validate payload and normalize angles
    Api->>Engine: rotate_pdf_pages()
    Engine->>Engine: Validate PDF and apply rotations
    Engine->>Engine: Delete requested pages
    Engine-->>Api: Serialized PDF bytes
    Api-->>Viewer: Base64-encoded PDF response
    Viewer->>Viewer: Convert to Blob and show download
```

**Diagram sources**
- [rotate.js:521-748](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L521-L748)
- [router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [engine.py:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)

## Detailed Component Analysis

### User Interface and Interaction Model
The Rotate Pages viewer is built around a responsive grid of page cards.

#### Visual Layout
- **Top bar:** Back button, file name, page count, bulk rotation buttons, Apply & Save button, and page search input.
- **Page grid:** Four-column layout on wide screens, two columns on medium screens, and one column on small screens.
- **Card structure:** Thumbnail stage, page label, and action buttons.

#### Controls
| Control | Behavior |
|---|---|
| Left rotation button (per page) | Decreases page rotation by 90° |
| Right rotation button (per page) | Increases page rotation by 90° |
| Left bulk rotation | Rotates all non-deleted pages by −90° |
| Right bulk rotation | Rotates all non-deleted pages by +90° |
| Delete button | Toggles page deletion; disables rotation buttons for that page |
| Apply & Save | Submits the current rotation state and deletes list |
| Go to page search | Highlights and scrolls to the matching page card |

#### State Representation
- `_rotations`: Array indexed by original page position, storing cumulative rotation angles.
- `_deletedPages`: Set of original zero-based page indices marked for deletion.
- `_pdfDoc`: Loaded PDF.js document used for rendering thumbnails.
- `_selectedFile`: Original file reference used for preview and save naming.

```mermaid
flowchart TD
    Start(["User opens Rotate Pages"]) --> Load["Load PDF with PDF.js"]
    Load --> Grid["Build page cards"]
    Grid --> Batches["Render thumbnails in batches of 4"]
    Batches --> Interact["User rotates or deletes pages"]
    Interact --> Bulk{"Bulk rotation?"}
    Bulk -->|Yes| UpdateAll["Update all non-deleted pages"]
    Bulk -->|No| UpdateOne["Update single page"]
    UpdateAll --> Preview["Canvas transform updated"]
    UpdateOne --> Preview
    Preview --> SaveCheck{"At least one page remains?"}
    SaveCheck -->|No| BlockSave["Block save and notify"]
    SaveCheck -->|Yes| Submit["Submit base64 PDF + rotations + deletions"]
    Submit --> Response["Receive rotated PDF"]
    Response --> Download["Show download blob"]
```

**Diagram sources**
- [rotate.js:201-450](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L201-L450)
- [rotate.js:451-748](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L451-L748)

**Section sources**
- [rotate.css:1-516](file://frontend/tools/documents/pdf_tools/rotate/rotate.css#L1-L516)
- [rotate.js:1-748](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L1-L748)

### Rotation Algorithm
The rotation algorithm separates UI state from backend processing:

1. The frontend maintains cumulative rotation angles per page index.
2. Per-page rotation adds ±90° and normalizes modulo 360°.
3. Bulk rotation applies the same operation to every non-deleted page.
4. The frontend sends:
   - Base64 PDF bytes.
   - One rotation value per original page.
   - Optional deleted page indices.
5. The backend validates that the rotation array length matches the PDF page count.
6. The backend normalizes each rotation to 0°, 90°, 180°, or 270°.
7. The backend sets the rotation for each retained page.
8. The backend deletes pages in reverse order to avoid index shifting issues.
9. The backend serializes the document and returns base64 bytes.

```mermaid
flowchart TD
    Input["Input PDF + rotations + deleted pages"] --> Validate["Validate page count and angles"]
    Validate --> Normalize["Normalize angles to 0/90/180/270"]
    Normalize --> Apply["Set rotation for retained pages"]
    Apply --> Delete["Delete marked pages in reverse order"]
    Delete --> Serialize["Serialize with compression and cleanup"]
    Serialize --> Output["Return base64 PDF"]
```

**Diagram sources**
- [engine.py:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)
- [router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)

**Section sources**
- [engine.py:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)
- [router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)

### Data Model
The primary data contract between frontend and backend can be summarized as follows:

| Field | Type | Required | Meaning |
|---|---|---:|---|
| `file` | string | Yes | Base64-encoded PDF payload |
| `rotations` | array of integers | Yes | Absolute cumulative rotation angle for each original page |
| `deleted_pages` | array of integers | No | Zero-based indices of pages to remove |
| `password` | string | No | Password for encrypted PDFs |

Constraints:
- `rotations.length` must equal the number of pages in the PDF.
- Every rotation must normalize to 0°, 90°, 180°, or 270°.
- At least one page must remain after deletions.

**Section sources**
- [router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [engine.py:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)

## Dependency Analysis
The PDF Rotator has clear boundaries and minimal coupling:

- The frontend depends on PDF.js for rendering thumbnails and ToolCEO helpers for notifications, progress, and history metadata.
- The frontend calls the local FastAPI service over HTTP.
- The backend depends on FastAPI for routing and PyMuPDF for PDF operations.
- The engine is intentionally independent of HTTP concerns and operates on raw bytes.

```mermaid
graph LR
    Frontend["Frontend Viewer<br/>rotate.js"] --> Api["Router<br/>router.py"]
    Api --> Engine["Engine<br/>engine.py"]
    Engine --> PyMuPDF["PyMuPDF"]
    Frontend --> PDFjs["PDF.js"]
    Frontend --> ToolCEOHelpers["ToolCEO UI Helpers"]
```

**Diagram sources**
- [rotate.js:1-748](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L1-L748)
- [router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [engine.py:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)

**Section sources**
- [rotate.js:1-748](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L1-L748)
- [router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [engine.py:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)

## Performance Considerations
The implementation includes several performance-oriented choices:

- **Local processing:** All work runs on the user’s machine; there is no network upload of document content beyond the local FastAPI loopback call.
- **Memory-bound processing:** The engine reads PDF bytes into memory and serializes the output into memory. This avoids temporary disk writes during rotation but means large PDFs consume RAM.
- **Document serialization options:** Output uses garbage collection level 4, deflate compression, and cleaning, which reduces file size and removes unnecessary objects.
- **Batched thumbnail rendering:** Thumbnails are generated in batches of four concurrent pages using `Promise.all`. Individual page rendering failures are caught and replaced with a failed-preview marker, while completed batches are awaited together.
- **Scale factor:** Thumbnails use a fixed scale factor of 1.5 rather than full-resolution rendering, balancing visual clarity with memory usage.
- **Grid rendering:** CSS grid adapts column count based on viewport width, reducing layout cost on smaller screens.
- **Inline viewer positioning:** The viewer scrolls `#main-content` into view as part of `_showViewer`; no separate alignment routine or window resize listener is needed after the grid loads.

Recommendations for large documents:
- Avoid opening extremely large PDFs in the viewer if device memory is constrained.
- Use selective page deletion to reduce output size.
- Prefer rotating only necessary pages instead of repeatedly applying bulk rotations.
- Monitor system memory when working with multi-hundred-page scanned documents.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Issues and Resolutions

| Symptom | Likely Cause | Resolution |
|---|---|---|
| “Invalid File Format” notification | Selected file is not a PDF by name or MIME type | Choose a `.pdf` file or ensure the browser reports `application/pdf`. |
| “Could not read PDF” error | Corrupt file, unsupported encryption, or missing password | Try another copy of the PDF; supply a password if the document is encrypted. |
| Rotation count mismatch error | Frontend rotation array length does not match page count | Reload the PDF and retry; do not modify rotation state manually. |
| Rotation angle rejected | Angle is not a multiple of 90° | Use 0°, 90°, 180°, or 270° through the UI controls. |
| Cannot save because all pages are deleted | Deletion removed every page | Undo the delete on at least one page. |
| Incorrect rotation result | Cumulative rotation applied more times than expected | Reset by reloading the PDF or undo repeated rotations. |
| Content looks distorted after rotation | Some PDFs rely on embedded orientation metadata or complex page boxes | Inspect the page visually; manual rotation may not fully correct malformed source PDFs. |
| Orientation metadata inconsistency | Source PDF metadata differs from actual page content | Rely on the visual thumbnail; rotation is applied per page regardless of metadata. |
| Slow thumbnail loading | Large PDF or limited device resources | Wait for batched sequential rendering; avoid multitasking with many heavy tools open. |
| Save fails with server error | Unexpected backend exception | Retry after closing other heavy processes; check logs if available. |
| Search highlights the wrong position | Browser or container scrolling state changed after navigation | Press Enter again or click Find to recalculate the target scroll position. |

### Error Handling Flow
```mermaid
flowchart TD
    Request["Frontend requests rotation"] --> Decode["Backend decodes base64"]
    Decode --> Validate["Validate format, angles, and page count"]
    Validate --> Valid{"Valid?"}
    Valid -->|No| ClientError["HTTP 422 with detail message"]
    Valid -->|Yes| Process["Engine rotates and deletes pages"]
    Process --> Success{"Success?"}
    Success -->|No| ServerError["HTTP 500 with error detail"]
    Success --> Encode["Encode output PDF"]
    Encode --> Response["Return base64 PDF"]
```

**Diagram sources**
- [router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [engine.py:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)

**Section sources**
- [router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [engine.py:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)
- [rotate.js:521-748](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L521-L748)

## Practical Usage Examples

### Correcting Upside-Down Scanned Documents
1. Open the Rotate Pages tool.
2. Drop or select the scanned PDF.
3. Preview the first page in the viewer.
4. If most pages are upside down, click “Left” or “Right” until the text and images are upright.
5. Verify individual pages that may have different orientations.
6. Click “Apply & Save” and download the corrected PDF.

### Organizing Mixed-Orientation Photo Albums
1. Load a PDF containing landscape and portrait photos.
2. Review the page grid.
3. Rotate only the landscape pages to portrait, or vice versa, depending on the desired layout.
4. Optionally delete blank or unwanted pages.
5. Save the standardized album.

### Standardizing Document Layouts for Printing
1. Load a multi-page document.
2. Confirm that all pages share the intended orientation.
3. Use bulk rotation to align pages consistently.
4. Remove unnecessary pages before printing.
5. Save the output for reliable print alignment.

### Fixing Mobile-Captured PDFs
Mobile captures often mix portrait and landscape pages due to device rotation.
1. Load the mobile-captured PDF.
2. Identify portrait-only or landscape-only sections.
3. Rotate problematic pages individually.
4. Keep consistent orientation where possible.
5. Save the cleaned-up PDF.

[No sources needed since this section describes workflows without analyzing specific code lines]

## Conclusion
ToolCEO’s PDF Rotator combines a clear visual interface with a robust local processing pipeline. Users can inspect each page, rotate selectively or in bulk, delete unwanted pages, and save a compressed, cleaned PDF. The backend enforces strict validation and safe PDF handling, while the frontend prioritizes responsiveness and usability. For best results, verify page orientations visually, avoid excessive repeated rotations, and use page deletion to keep outputs manageable.

[No sources needed since this section summarizes without analyzing specific files]