# PDF Rotate

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/pdf_tools/rotate/engine.py)
- [router.py](file://backend/tools/documents/pdf_tools/rotate/router.py)
- [__init__.py](file://backend/tools/documents/pdf_tools/rotate/__init__.py)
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
9. [Conclusion](#conclusion)

## Introduction
The PDF Rotate tool provides a complete, offline-capable workflow for rotating PDF pages by 90-degree increments. It supports:

- Clockwise and counterclockwise rotation.
- Per-page rotation targeting through a visual page grid.
- Batch rotation across all non-deleted pages.
- Optional page deletion alongside rotation.
- A backend that validates inputs, applies cumulative absolute rotations, serializes the result, and returns a base64-encoded PDF.
- A frontend viewer with page thumbnails, rotation controls, search navigation, and a save flow that communicates with the backend.

This document explains how the frontend interface maps to backend processing parameters, how rotation angles are normalized, and how errors, large documents, and subsequent operations should be handled.

## Project Structure
The rotate feature is split between a Python backend module and a JavaScript frontend viewer:

- Backend engine: validates PDFs, handles password protection, normalizes rotation angles, applies per-page rotations, deletes selected pages, and serializes output.
- Backend router: exposes FastAPI endpoints for preview information and rotation, validates request payloads, and converts exceptions into HTTP responses.
- Frontend viewer: loads PDF pages as thumbnails, manages rotation state, renders rotated canvases, supports batch rotation, and sends the final operation to the backend.
- Styles: provide the dark theme, sticky topbar, page grid, deleted overlays, and responsive layout for the viewer.

```mermaid
graph TB
    subgraph "Frontend"
        UI["Rotate Viewer UI<br/>Page cards, rotation buttons,<br/>search, apply & save"]
        JS["rotate.js<br/>State, rendering,<br/>save request"]
    end

    subgraph "Backend"
        Router["router.py<br/>FastAPI endpoints<br/>Request validation"]
        Engine["engine.py<br/>PDF validation,<br/>rotation, serialization"]
    end

    UI --> JS
    JS --> Router
    Router --> Engine
```

**Diagram sources**
- [rotate.js:201-260](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L201-L260)
- [rotate.js:501-560](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L501-L560)
- [rotate.js:740-815](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L740-L815)
- [router.py:1-30](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L30)
- [router.py:31-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L31-L121)
- [engine.py:1-30](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L30)
- [engine.py:60-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L60-L134)

**Section sources**
- [engine.py:1-30](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L30)
- [router.py:1-30](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L30)
- [rotate.js:1-60](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L1-L60)
- [rotate.css:1-60](file://frontend/tools/documents/pdf_tools/rotate/rotate.css#L1-L60)

## Core Components
The rotate feature has two main layers:

### Backend Engine
- Validates whether uploaded bytes look like a PDF.
- Opens the document using PyMuPDF.
- Rejects empty documents and encrypted documents without a password.
- Normalizes rotation angles to 0, 90, 180, or 270 degrees.
- Applies absolute cumulative rotations to each non-deleted page.
- Deletes selected pages after rotation.
- Serializes the document with garbage collection, compression, and cleanup enabled.

Key responsibilities:
- `get_pdf_info`: returns page count and a first-page JPEG thumbnail for preview flows.
- `rotate_pdf_pages`: applies per-page rotations and optional deletions, returning raw PDF bytes.

### Backend Router
- Defines two endpoints:
  - `/api/pdf/rotate/info`: synchronous preview helper returning page count and a first-page thumbnail.
  - `/api/rotate-pdf`: rotates a base64-encoded PDF and returns a base64 PDF payload.
- Validates file type and base64 content.
- Normalizes rotation values to 0, 90, 180, or 270 before calling the engine.
- Converts engine errors into HTTP 422 responses and unexpected server errors into HTTP 500 responses.

### Frontend Viewer
- Renders a full-area viewer with:
  - A sticky topbar containing back navigation, file metadata, batch rotation controls, and an Apply & Save button.
  - A search input for navigating directly to a specific page.
  - A grid of page cards, each showing a rendered canvas, page number, left/right rotation buttons, and a delete toggle.
- Maintains:
  - `_rotations`: zero-based array of cumulative rotation angles per page.
  - `_deletedPages`: set of zero-based indices marked for deletion.
- Updates thumbnails in real time when rotation changes.
- Sends the final rotation and deletion list to the backend during save.

**Section sources**
- [engine.py:31-60](file://backend/tools/documents/pdf_tools/rotate/engine.py#L31-L60)
- [engine.py:61-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L61-L134)
- [router.py:31-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L31-L121)
- [rotate.js:201-260](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L201-L260)
- [rotate.js:501-560](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L501-L560)
- [rotate.js:740-815](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L740-L815)

## Architecture Overview
The rotate workflow is a client-server pipeline. The frontend performs local previewing and user interaction; the backend performs validation, transformation, and serialization.

```mermaid
sequenceDiagram
    participant User as "User"
    participant UI as "Rotate Viewer UI"
    participant JS as "rotate.js"
    participant API as "FastAPI Router"
    participant Engine as "engine.py"
    participant PyMuPDF as "PyMuPDF"

    User->>UI: Open PDF in Rotate Pages
    UI->>JS: handleRotateFilePicked(file)
    JS->>JS: loadPdfDocument(file)
    JS->>JS: renderThumbnailsQueue()
    Note over JS: Local preview with per-page canvases

    User->>UI: Click Apply & Save
    UI->>JS: _applyAndSave()
    JS->>JS: _fileToBase64(file)
    JS->>API: POST /api/rotate-pdf
    API->>API: validate_rotations()
    API->>Engine: rotate_pdf_pages(data, rotations, deleted_pages)
    Engine->>PyMuPDF: open, rotate pages, delete pages
    Engine-->>API: raw PDF bytes
    API-->>JS: base64 PDF response
    JS->>JS: convert base64 to Blob
    JS-->>User: Download card and notification
```

**Diagram sources**
- [rotate.js:501-560](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L501-L560)
- [rotate.js:740-815](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L740-L815)
- [router.py:80-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L80-L121)
- [engine.py:90-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L90-L134)

## Detailed Component Analysis

### Rotation Capabilities
- Allowed rotation angles are 0, 90, 180, and 270 degrees.
- Rotations are cumulative and absolute per page. For example, repeatedly clicking right on a page cycles through 90, 180, 270, then 0.
- Left rotation subtracts 90 degrees; right rotation adds 90 degrees, both normalized modulo 360.
- Page-specific rotation targets individual cards in the grid.
- Batch rotation applies the same delta to every non-deleted page.
- Deleted pages are skipped during rotation updates and are not included in the final output.

```mermaid
flowchart TD
    Start(["Rotation Input"]) --> Delta["Apply delta:<br/>Left = -90<br/>Right = +90"]
    Delta --> Normalize["Normalize angle<br/>modulo 360"]
    Normalize --> Valid{"Angle is<br/>0, 90, 180, or 270?"}
    Valid -->|No| Reject["Reject invalid rotation"]
    Valid -->|Yes| Update["Update per-page rotation state"]
    Update --> Preview["Update canvas transform"]
    Preview --> End(["Preview Updated"])
    Reject --> End
```

**Diagram sources**
- [rotate.js:501-520](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L501-L520)
- [engine.py:45-60](file://backend/tools/documents/pdf_tools/rotate/engine.py#L45-L60)
- [router.py:40-55](file://backend/tools/documents/pdf_tools/rotate/router.py#L40-L55)

**Section sources**
- [rotate.js:501-560](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L501-L560)
- [engine.py:45-60](file://backend/tools/documents/pdf_tools/rotate/engine.py#L45-L60)
- [router.py:40-55](file://backend/tools/documents/pdf_tools/rotate/router.py#L40-L55)

### Frontend Interface
The Rotate Pages interface consists of:

- **Visual page rotation controls**: Each page card has left and right rotation buttons that update the page’s canvas rotation immediately.
- **Batch rotation controls**: Topbar buttons rotate all non-deleted pages left or right.
- **Rotation angle selection**: Users do not select arbitrary angles; they select directional rotations that resolve to supported 90-degree increments.
- **Page-specific rotation targeting**: Clicking a page’s rotation buttons affects only that page.
- **Search navigation**: Typing a page number highlights the matching card and scrolls it into view.
- **Delete toggle**: Each page can be marked as deleted; deleted pages are visually indicated, have disabled rotation buttons, and are excluded from rotation updates.
- **Dropzone integration**: After loading, the first page thumbnail is also shown in the dropzone preview area.

```mermaid
flowchart TD
    Load["Load PDF"] --> BuildCards["Build page cards"]
    BuildCards --> RenderThumbs["Render thumbnails sequentially"]
    RenderThumbs --> Interaction["User interaction"]
    Interaction --> RotateOne["Rotate single page"]
    Interaction --> RotateAll["Rotate all pages"]
    Interaction --> DeleteToggle["Toggle page delete"]
    RotateOne --> UpdateCanvas["Update canvas transform"]
    RotateAll --> UpdateAllCanvases["Update all visible canvases"]
    DeleteToggle --> UpdateMeta["Update page count metadata"]
    UpdateCanvas --> Preview["Live preview"]
    UpdateAllCanvases --> Preview
    UpdateMeta --> Preview
```

**Diagram sources**
- [rotate.js:201-260](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L201-L260)
- [rotate.js:501-560](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L501-L560)
- [rotate.js:561-739](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L561-L739)

**Section sources**
- [rotate.js:201-260](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L201-L260)
- [rotate.js:501-560](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L501-L560)
- [rotate.css:1-120](file://frontend/tools/documents/pdf_tools/rotate/rotate.css#L1-L120)

### Backend Processing Parameters
The backend rotate endpoint accepts a JSON object with these fields:

| Parameter | Type | Required | Description |
|---|---|---:|---|
| `file` | string | Yes | Base64-encoded PDF data. May include a data URL prefix. |
| `rotations` | integer array | Yes | One rotation value per page. Values are normalized to 0, 90, 180, or 270. |
| `deleted_pages` | integer array | No | Zero-based page indices to remove. |
| `password` | string | No | Password for encrypted PDFs. |

Validation rules:
- `rotations` must contain one value per page.
- Every rotation value must normalize to 0, 90, 180, or 270.
- At least one page must remain after deletions.
- The input must be a valid PDF; encrypted PDFs require a password.

Output:
- On success, the router returns a JSON object containing a base64-encoded PDF payload.
- On validation failure, it returns HTTP 422 with a descriptive error message.
- On unexpected server errors, it returns HTTP 500.

```mermaid
flowchart TD
    Request["POST /api/rotate-pdf"] --> Decode["Decode base64 PDF"]
    Decode --> ValidateRotations["Validate rotation angles"]
    ValidateRotations --> CallEngine["Call rotate_pdf_pages"]
    CallEngine --> Success{"Success?"}
    Success -->|No| Error["Return HTTP 422 or 500"]
    Success -->|Yes| Encode["Encode PDF bytes as base64"]
    Encode --> Response["Return JSON response"]
```

**Diagram sources**
- [router.py:31-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L31-L121)
- [engine.py:90-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L90-L134)

**Section sources**
- [router.py:31-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L31-L121)
- [engine.py:90-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L90-L134)

### Practical Examples

#### Correcting landscape-oriented pages within portrait documents
Use this when most pages are portrait but some scanned pages are sideways.

Steps:
1. Open the PDF in the Rotate Pages viewer.
2. Locate the landscape-oriented page using the search input.
3. Click the right rotation button once to rotate it by 90 degrees clockwise.
4. If multiple pages need correction, repeat for each page or use batch rotation if all misoriented pages share the same direction.
5. Click Apply & Save.

Expected behavior:
- Only the targeted page receives the rotation.
- Other pages remain unchanged.
- The backend validates that the rotation array length matches the page count.

#### Rotating entire documents for proper orientation
Use this when the whole document needs to be reoriented, such as when a scanner captured the entire PDF rotated.

Steps:
1. Open the PDF.
2. Use the batch Left or Right button to rotate all non-deleted pages.
3. Verify the thumbnails update across the grid.
4. Click Apply & Save.

Expected behavior:
- All non-deleted pages receive the same cumulative rotation.
- The output filename indicates rotation unless pages were also deleted.

#### Fixing scanned document alignment issues
Use this when scanned pages have inconsistent orientations or contain mixed portrait and landscape content.

Recommended workflow:
- Inspect thumbnails to identify misaligned pages.
- Rotate individual pages to correct orientation.
- Mark irrelevant pages as deleted if needed.
- Save the modified PDF.

Note:
- Deleting too many pages may prevent saving. At least one page must remain.

**Section sources**
- [rotate.js:201-260](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L201-L260)
- [rotate.js:501-560](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L501-L560)
- [rotate.js:740-815](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L740-L815)
- [engine.py:90-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L90-L134)

### Metadata Preservation and Compatibility
The engine serializes the document using PyMuPDF with safe cleanup and stream compression. This process preserves the document structure while optimizing storage. However, the documentation does not explicitly guarantee preservation of all original PDF metadata fields such as title, author, creation date, or custom XMP properties. Applications requiring strict metadata preservation should verify the resulting PDF after rotation and compare metadata before and after processing.

Compatibility considerations:
- Rotation is applied as a page-level rotation attribute.
- Subsequent tools that read page rotation should treat rotation as part of the page’s display state.
- If another tool transforms page content independently, rotation state should be considered alongside those transformations.

**Section sources**
- [engine.py:31-44](file://backend/tools/documents/pdf_tools/rotate/engine.py#L31-L44)
- [engine.py:90-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L90-L134)

## Dependency Analysis
The rotate feature depends on the following modules and libraries:

- FastAPI for routing and request handling.
- Pydantic for request model validation.
- PyMuPDF (`fitz`) for PDF opening, inspection, rotation, page deletion, and serialization.
- Base64 encoding and decoding for transferring PDF data between frontend and backend.
- Frontend utilities for PDF rendering, progress display, notifications, and background job synchronization.

```mermaid
graph LR
    RotateJS["rotate.js"] --> Fetch["HTTP fetch"]
    RotateJS --> Progress["progress.js"]
    RotateJS --> Toolstate["toolstate.js"]
    RotateJS --> PdfRenderer["pdfRenderer.js"]

    Router["router.py"] --> FastAPI["FastAPI"]
    Router --> Pydantic["Pydantic"]
    Router --> Engine["engine.py"]

    Engine --> PyMuPDF["PyMuPDF fitz"]
```

**Diagram sources**
- [rotate.js:1-20](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L1-L20)
- [rotate.js:740-815](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L740-L815)
- [router.py:1-30](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L30)
- [engine.py:1-20](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L20)

**Section sources**
- [router.py:1-30](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L30)
- [engine.py:1-20](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L20)
- [rotate.js:1-20](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L1-L20)

## Performance Considerations
The current implementation processes rotation synchronously and loads the entire PDF into memory. This design is simple and testable but has performance implications for large documents.

### Large PDFs with Many Pages
- Thumbnail rendering uses sequential iteration with a yield step to allow the browser to paint and handle user input.
- The first-page thumbnail is also sent to the backend via the preview info endpoint, which can increase network and processing overhead.
- Rendering every page at a high scale improves clarity but increases CPU and memory usage.

Recommendations:
- For very large PDFs, consider lazy-loading thumbnails beyond the viewport.
- Reduce thumbnail scale for previews and only render full resolution on demand.
- Avoid sending the first-page thumbnail to the backend unless necessary.
- Monitor memory usage during rotation of multi-gigabyte PDFs.

### Batch Rotation Operations
- Batch rotation updates the rotation state array and refreshes the corresponding canvas transforms.
- Deletions are tracked separately and do not reduce the rotation array size; the backend still expects one rotation value per original page.
- When deleting pages, keep the rotation array aligned with original page indices.

### Real-Time Preview Capabilities
- Canvas rotation updates are immediate and local.
- Thumbnails are rendered asynchronously with yielding between pages.
- Failed page rendering shows a fallback preview message instead of crashing the viewer.

**Section sources**
- [rotate.js:561-739](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L561-L739)
- [engine.py:31-44](file://backend/tools/documents/pdf_tools/rotate/engine.py#L31-L44)
- [engine.py:61-90](file://backend/tools/documents/pdf_tools/rotate/engine.py#L61-L90)

## Troubleshooting Guide

### Invalid File Format
Symptoms:
- Frontend rejects non-PDF files.
- Backend returns HTTP 422 with an invalid file format message.

Causes:
- Selected file does not end with `.pdf`.
- MIME type is not `application/pdf`.
- Uploaded data is not a valid PDF.

Resolution:
- Select a valid PDF file.
- Ensure the file is not corrupted.

**Section sources**
- [rotate.js:740-760](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L740-L760)
- [router.py:60-75](file://backend/tools/documents/pdf_tools/rotate/router.py#L60-L75)
- [engine.py:20-44](file://backend/tools/documents/pdf_tools/rotate/engine.py#L20-L44)

### Invalid Rotation Angles
Symptoms:
- Validation fails when rotation values do not normalize to 0, 90, 180, or 270.

Causes:
- Custom or malformed rotation values are passed.
- Frontend logic incorrectly computes rotation angles.

Resolution:
- Use only left or right rotation buttons.
- Do not manually construct unsupported angle values.

**Section sources**
- [router.py:40-55](file://backend/tools/documents/pdf_tools/rotate/router.py#L40-L55)
- [engine.py:45-60](file://backend/tools/documents/pdf_tools/rotate/engine.py#L45-L60)

### Rotation Count Mismatch
Symptoms:
- Backend rejects the request because the rotation array length does not match the PDF page count.

Causes:
- Frontend rotation state was not initialized with one entry per page.
- Rotation state became out of sync after partial rendering or state reset.

Resolution:
- Reload the PDF.
- Ensure `_rotations` is initialized to zeros for the full page count.

**Section sources**
- [engine.py:90-110](file://backend/tools/documents/pdf_tools/rotate/engine.py#L90-L110)
- [rotate.js:620-660](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L620-L660)

### Unsupported Page Selections
Symptoms:
- Search navigation reports that a page is out of range.
- Deleting too many pages prevents saving.

Causes:
- User entered a page number greater than the total page count.
- All pages were marked as deleted.

Resolution:
- Enter a valid page number.
- Keep at least one page undeleted before saving.

**Section sources**
- [rotate.js:230-260](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L230-L260)
- [engine.py:110-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L110-L134)
- [rotate.js:740-780](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L740-L780)

### Password-Protected PDFs
Symptoms:
- Backend reports the PDF is password-protected or the password is incorrect.

Causes:
- The PDF is encrypted.
- No password was supplied.
- An incorrect password was supplied.

Resolution:
- Supply the correct password through the appropriate endpoint parameter.
- If the current frontend flow does not expose a password field, use the backend endpoint that accepts a password parameter.

**Section sources**
- [engine.py:20-44](file://backend/tools/documents/pdf_tools/rotate/engine.py#L20-L44)
- [router.py:80-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L80-L121)

### Rotation Conflicts with Existing Transformations
Symptoms:
- Pages appear rotated unexpectedly after applying other PDF tools.

Explanation:
- Rotation is stored as a page-level transformation.
- If another tool modifies page content independently, its transformations may interact with existing rotation state.
- The rotate engine sets absolute cumulative rotation rather than adding relative deltas based on prior rotation metadata.

Best practice:
- Apply rotation early in the workflow when orientation is being corrected.
- Recheck page orientation after subsequent transformations.
- Treat rotation as one of several possible page transformations.

**Section sources**
- [engine.py:90-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L90-L134)

## Conclusion
The PDF Rotate tool provides a focused, reliable workflow for correcting page orientation in PDF documents. Its frontend offers intuitive visual controls, real-time thumbnails, and per-page targeting, while its backend enforces strict validation and applies cumulative rotations safely. For large documents, the current synchronous design requires careful monitoring of memory and rendering performance. Metadata preservation is not explicitly guaranteed beyond standard document serialization, so applications with strict metadata requirements should verify results after processing. By understanding the supported rotation angles, request parameters, and error conditions, users and integrators can use the Rotate tool effectively alongside other PDF operations.