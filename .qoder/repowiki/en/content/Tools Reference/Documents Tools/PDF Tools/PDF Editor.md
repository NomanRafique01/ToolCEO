# PDF Editor

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/pdf_tools/editor/engine.py)
- [router.py](file://backend/tools/documents/pdf_tools/editor/router.py)
- [editor.js](file://frontend/tools/documents/pdf_tools/editor/editor.js)
- [editor.css](file://frontend/tools/documents/pdf_tools/editor/editor.css)
- [requirements.txt](file://backend/requirements.txt)
- [README.md](file://README.md)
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
The PDF Editor is a local, offline editing tool built into the application. It lets users open a PDF, view its pages, annotate or draw on individual pages, insert images, and export an edited PDF back to disk. The implementation separates the user interface from the backend processing: the frontend renders page previews and handles drawing through a canvas-based editor, while the backend validates the PDF, stores it in memory for export, and composes the final file by overlaying edited pages onto the original document.

At a high level, the current editor focuses on visual annotations rather than structural text editing. Users can add pen strokes, highlighters, typed text boxes, rectangles, ellipses, lines, arrows, and images. Edits are captured as canvas overlays and exported by painting those overlays back over the corresponding PDF pages.

This documentation explains the editor’s capabilities, interface, backend parameters, content preservation strategy, compatibility constraints, practical workflows, limitations, performance characteristics, undo/redo behavior, session handling, and error handling.

**Section sources**
- [README.md:1-200](file://README.md#L1-L200)

## Project Structure
The PDF Editor spans two main layers:

- **Backend layer**: FastAPI endpoints under `/pdf/editor` that load pages, validate input, and save edited output.
- **Frontend layer**: A viewer and toolbar that render PDF thumbnails, manage a Fabric.js canvas, collect edits per page, and submit them to the backend.

```mermaid
graph TB
    User["User"] --> Frontend["Frontend Editor<br/>editor.js + editor.css"]
    Frontend --> BackendRouter["FastAPI Router<br/>/pdf/editor/*"]
    BackendRouter --> Engine["Editor Engine<br/>load_pages / save_edited_pdf"]
    Engine --> PyMuPDF["PyMuPDF"]
    Engine --> PikePDF["PikePDF"]
    Engine --> Pillow["Pillow"]
    BackendRouter --> Output["Edited PDF bytes"]
    Output --> Frontend
```

**Diagram sources**
- [router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [engine.py:1-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L144)
- [editor.js:1-2148](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1-L2148)
- [editor.css:1-200](file://frontend/tools/documents/pdf_tools/editor/editor.css#L1-L200)

**Section sources**
- [router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [engine.py:1-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L144)
- [editor.js:1-2148](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1-L2148)
- [editor.css:1-200](file://frontend/tools/documents/pdf_tools/editor/editor.css#L1-L200)

## Core Components
- **Frontend editor UI**: Builds the page grid, viewer, toolbar, canvas workspace, and save/export flow. It uses PDF.js for preview rendering and Fabric.js for interactive drawing, shapes, text, and image insertion.
- **Backend router**: Exposes REST endpoints for loading pages and saving edited output. It validates uploads, decodes base64 payloads, and returns JSON responses.
- **Backend engine**: Validates the PDF with `pikepdf`, keeps the original PDF bytes in an in-memory session dictionary, renders page thumbnails and full-page previews with `PyMuPDF`, and exports edited PDFs by overlaying edited page images.

Key responsibilities:
- Validate that inputs are valid PDFs.
- Render page thumbnails and edit canvases at controlled scales.
- Track edits per page using canvas snapshots and data URIs.
- Preserve unedited pages exactly.
- Return the edited PDF as base64-encoded bytes.

**Section sources**
- [editor.js:1-2148](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1-L2148)
- [editor.css:1-200](file://frontend/tools/documents/pdf_tools/editor/editor.css#L1-L200)
- [router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [engine.py:1-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L144)

## Architecture Overview
The editor follows a client-driven workflow:

1. The user drops or selects a PDF file.
2. The frontend loads a lightweight offline preview and builds a page grid.
3. The user clicks a page to open the canvas editor.
4. The user draws, types, inserts shapes or images, zooms, pans, and manages selections.
5. The user applies changes, which saves the canvas overlay for that page.
6. When the user saves the PDF, the frontend sends the original PDF plus all edited page images to the backend.
7. The backend overlays each edited page onto the original PDF and returns the resulting PDF.

```mermaid
sequenceDiagram
    participant U as "User"
    participant FE as "Frontend Editor"
    participant API as "FastAPI Router"
    participant ENG as "Editor Engine"
    participant LIB as "PyMuPDF / PikePDF"

    U->>FE: Select or drop PDF
    FE->>FE: Build page grid and preview thumbnails
    U->>FE: Open page editor
    FE->>FE: Initialize Fabric.js canvas and background page image
    U->>FE: Draw, type, insert shape/image
    FE->>FE: Record canvas snapshot and overlay
    U->>FE: Click Save PDF
    FE->>API: POST /pdf/editor/save<br/>original PDF + edited page images
    API->>ENG: save_edited_pdf(original_bytes, edits)
    ENG->>LIB: Validate PDF and iterate pages
    ENG->>LIB: Overlay edited page image
    LIB-->>ENG: Edited PDF bytes
    ENG-->>API: Edited PDF bytes
    API-->>FE: Base64-encoded PDF response
    FE-->>U: Download edited.pdf
```

**Diagram sources**
- [editor.js:1200-2148](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1200-L2148)
- [router.py:45-104](file://backend/tools/documents/pdf_tools/editor/router.py#L45-L104)
- [engine.py:60-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L60-L144)

## Detailed Component Analysis

### Frontend Editor Interface
The frontend editor provides:

- **Page selection grid**: Displays page thumbnails and indicates whether a page has been edited.
- **Canvas workspace**: A full-page canvas overlay where edits are drawn.
- **Toolbar options**:
  - Drawing tools: Pen and Highlighter.
  - Selection mode.
  - Brush width and opacity sliders.
  - Text tool with font family selector, font size slider, bold, and italic toggles.
  - Shape tools: Rectangle, Ellipse, Line, Arrow.
  - Image insertion for supported image files.
  - Clear-all button.
  - Undo and redo keyboard shortcuts.
  - Delete-selected object controls, including a floating delete badge and a custom delete control on objects.
- **Real-time preview**: Page thumbnails update when edits are applied; edited pages show an “Edited” badge.
- **Zoom and pan**: Ctrl+wheel zooms the canvas; Space+drag pans the viewport.
- **Save flow**: Collects only pages with canvas edits and sends them to the backend.

Important behaviors:
- The canvas background is the rendered page image.
- Edits are stored as Fabric.js object snapshots.
- Each page tracks its own history and redo stack.
- The editor caps the edit canvas scale to keep large documents usable while still allowing up to 3x scaling for crisp output.
- Images inserted into the canvas are scaled down before placement.

```mermaid
flowchart TD
    Start(["Open Page Editor"]) --> InitCanvas["Initialize Fabric.js Canvas"]
    InitCanvas --> LoadBackground["Load Page Preview as Background"]
    LoadBackground --> Toolbar["Show Toolbar Options"]
    Toolbar --> UserAction{"User Action"}
    UserAction -->|Pen/Highlighter| Draw["Draw Freehand Stroke"]
    UserAction -->|Text| PlaceText["Place Editable Textbox"]
    UserAction -->|Shape| PlaceShape["Place Rectangle/Ellipse/Line/Arrow"]
    UserAction -->|Image| InsertImage["Insert Scaled Image"]
    UserAction -->|Select| Manipulate["Move/Rotate/Resize/Delete Object"]
    Draw --> Snapshot["Record Canvas Snapshot"]
    PlaceText --> Snapshot
    PlaceShape --> Snapshot
    InsertImage --> Snapshot
    Manipulate --> Snapshot
    Snapshot --> UpdateThumbnail["Update Page Thumbnail"]
    UpdateThumbnail --> SaveFlow{"Save PDF?"}
    SaveFlow -->|Yes| Export["Collect Edited Pages and Send to Backend"]
    SaveFlow -->|No| Continue["Continue Editing"]
    Export --> End(["Receive Edited PDF"])
    Continue --> UserAction
```

**Diagram sources**
- [editor.js:201-598](file://frontend/tools/documents/pdf_tools/editor/editor.js#L201-L598)
- [editor.js:600-1050](file://frontend/tools/documents/pdf_tools/editor/editor.js#L600-L1050)
- [editor.js:1200-1737](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1200-L1737)
- [editor.js:1800-2148](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1800-L2148)

**Section sources**
- [editor.js:201-598](file://frontend/tools/documents/pdf_tools/editor/editor.js#L201-L598)
- [editor.js:600-1050](file://frontend/tools/documents/pdf_tools/editor/editor.js#L600-L1050)
- [editor.js:1200-1737](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1200-L1737)
- [editor.js:1800-2148](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1800-L2148)
- [editor.css:1-200](file://frontend/tools/documents/pdf_tools/editor/editor.css#L1-L200)

### Backend Router
The router defines two primary endpoints:

| Endpoint | Method | Purpose | Input | Output | Error Behavior |
|---|---:|---|---|---|---|
| `/pdf/editor/load-pages` | POST | Load a PDF and return editable page metadata | Uploaded PDF file | Page count, page thumbnails, full-page image data, session ID | Returns HTTP 422 for invalid format or unreadable PDF |
| `/pdf/editor/save` | POST | Save edited PDF pages | Base64-encoded original PDF plus list of edited page records | Base64-encoded edited PDF | Returns HTTP 422 for validation errors; HTTP 500 for unexpected save failures |

Validation rules:
- Upload filename must end with `.pdf` or have `application/pdf` content type.
- Base64 payload decoding rejects malformed data.
- Edited page records require a positive page number and non-empty image string.

The router delegates PDF processing to the engine and wraps engine exceptions in HTTP responses.

**Section sources**
- [router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)

### Backend Engine
The engine implements three core operations:

1. **Load pages**: Validates the PDF, stores it in an in-memory session map, opens it with `PyMuPDF`, renders thumbnails and full-page images, and returns page metadata plus a session identifier.
2. **Get session PDF**: Retrieves the original PDF bytes by session ID.
3. **Save edited PDF**: Validates the PDF again, iterates through provided edits, replaces each edited page by clearing its existing content and inserting the edited image as an overlay, then writes a compressed, cleaned PDF.

Data structures used internally:
- `_PDF_SESSIONS`: Dictionary mapping session IDs to original PDF bytes.
- `EditedPage`: Request model containing `page_number` and `image`.
- `SaveEditedPdfRequest`: Request model containing the original PDF file, edits list, and optional filename.

Complexity considerations:
- Page thumbnail rendering scales pages to bounded dimensions to avoid excessive memory use.
- Saving iterates once over edits and performs one write operation.
- The engine validates every page number against the original document’s page count.

```mermaid
flowchart TD
    Start(["save_edited_pdf(data, edits)"]) --> Validate["Validate PDF and check edits list"]
    Validate --> OpenDoc["Open PDF with PyMuPDF"]
    OpenDoc --> Iterate["For each edit"]
    Iterate --> CheckPage{"Valid page number?"}
    CheckPage -->|No| RaiseError["Raise ValueError"]
    CheckPage -->|Yes| DecodeImage["Decode base64 image payload"]
    DecodeImage --> ClearPage["Clear existing page content"]
    ClearPage --> InsertOverlay["Insert edited image as overlay"]
    InsertOverlay --> NextEdit{"More edits?"}
    NextEdit -->|Yes| Iterate
    NextEdit -->|No| WritePDF["Write compressed, cleaned PDF"]
    WritePDF --> ReturnBytes["Return edited PDF bytes"]
    RaiseError --> ReturnError["Return error to caller"]
```

**Diagram sources**
- [engine.py:60-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L60-L144)

**Section sources**
- [engine.py:1-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L144)

### Content Preservation Strategy
The editor intentionally preserves the original PDF structure:

- Unedited pages remain untouched.
- Edited pages are replaced by clearing the page and inserting the edited image as an overlay.
- The final PDF is written with garbage collection, deflation, and cleanup enabled.

This approach avoids reconstructing fonts, vectors, or text layouts. Instead, it treats edited pages as rasterized visual updates overlaid onto the original vector PDF. As a result:

- Existing layout, images, and non-edited content are preserved.
- Edits appear as raster overlays.
- Complex edits may increase output size because edited pages become rasterized.

**Section sources**
- [engine.py:90-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L90-L144)

### Format Compatibility
Supported input:
- PDF files validated by both filename/content-type checks and PDF magic-byte detection.
- Unsupported formats produce validation errors.

Supported edit outputs:
- Edited PDFs returned as base64-encoded `application/pdf`.

Known constraints:
- Password-protected PDFs cannot be loaded for editing.
- Empty PDFs with no pages are rejected.
- The frontend accepts image files for insertion; the current acceptance filter includes common image MIME prefixes.

**Section sources**
- [router.py:25-43](file://backend/tools/documents/pdf_tools/editor/router.py#L25-L43)
- [engine.py:18-36](file://backend/tools/documents/pdf_tools/editor/engine.py#L18-L36)
- [editor.js:1550-1620](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1550-L1620)

### Practical Workflows

#### Correcting Typos in PDF Text
Because this editor does not perform structural text editing, correcting typos should be done by covering incorrect text and adding new text:

1. Use the rectangle or highlighter tool to cover the incorrect text area.
2. Add a text box near the corrected location.
3. Apply the change to the page.
4. Save the PDF.

Note: This is a visual correction, not a semantic replacement of underlying PDF text.

#### Adding Signatures or Stamps
1. Prepare a signature or stamp image.
2. Insert the image into the canvas.
3. Resize, rotate, and position it where needed.
4. Apply and save the PDF.

The image is rasterized into the edited page overlay.

#### Inserting Images into Existing Layouts
1. Open the target page in the editor.
2. Click Add Image and select an image file.
3. Resize and rotate the image.
4. Apply and save.

The editor scales inserted images relative to the canvas dimensions.

#### Removing Sensitive Information from PDFs
1. Cover sensitive regions using shapes, highlights, or white rectangles.
2. Optionally remove unrelated objects with the delete controls.
3. Apply and save.

Be aware that simple visual removal does not guarantee complete redaction. Sensitive content may still exist in PDF metadata, hidden layers, or other document structures. For strong redaction, use a dedicated redaction tool after reviewing the document.

[No sources needed since this section provides conceptual guidance]

### Limitations Compared to Native Document Editors
- No native paragraph reflow: edits are raster overlays, not editable document content.
- No structural text editing: replacing or reflowing existing text blocks is not supported.
- Font embedding is not performed by the editor; text added to the canvas becomes part of the raster overlay.
- Scanned PDFs behave like images; editing is visual annotation rather than OCR-based text editing.
- Complex multi-column layouts may not reflow automatically.

**Section sources**
- [engine.py:90-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L90-L144)
- [editor.js:1200-1737](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1200-L1737)

### Undo/Redo and Session Persistence
Undo/redo is implemented per page:

- Each page maintains a history stack and a redo stack.
- Changes trigger snapshot recording.
- Undo pops the latest snapshot and restores the previous state.
- Redo restores a previously undone snapshot.
- History length is capped to prevent unbounded growth.
- Clearing objects triggers another snapshot.

Session persistence:
- The backend keeps the original PDF bytes in an in-memory session dictionary keyed by session ID.
- The frontend tracks selected file, page count, pages, session ID, selected page, active container, editor state, and PDF.js document reference.
- Closing or removing the editor panel resets these values.

Limitations:
- Backend sessions are process-local and not persisted across restarts.
- Frontend state is not automatically saved to disk between long editing sessions.
- Large documents with many edits can consume significant RAM due to base64-encoded images and canvas snapshots.

**Section sources**
- [engine.py:18-26](file://backend/tools/documents/pdf_tools/editor/engine.py#L18-L26)
- [editor.js:1800-2148](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1800-L2148)

## Dependency Analysis
The PDF Editor depends on:

- **FastAPI and Uvicorn**: HTTP server and routing.
- **PyMuPDF**: Page rendering and PDF manipulation.
- **PikePDF**: PDF validation and password protection detection.
- **Pillow**: Image processing for thumbnails.
- **Fabric.js**: Frontend canvas drawing, shapes, text, and image manipulation.
- **PDF.js**: Frontend PDF preview rendering.

```mermaid
graph LR
    FEJS["editor.js"] --> Fabric["Fabric.js"]
    FEJS --> PDFJS["PDF.js"]
    Router["router.py"] --> FastAPI["FastAPI"]
    Router --> EngineFile["engine.py"]
    EngineFile --> PyMuPDF["PyMuPDF"]
    EngineFile --> PikePDF["PikePDF"]
    EngineFile --> Pillow["Pillow"]
```

**Diagram sources**
- [editor.js:1-100](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1-L100)
- [router.py:1-20](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L20)
- [engine.py:1-20](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L20)
- [requirements.txt:1-21](file://backend/requirements.txt#L1-L21)

**Section sources**
- [requirements.txt:1-21](file://backend/requirements.txt#L1-L21)
- [router.py:1-20](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L20)
- [engine.py:1-20](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L20)
- [editor.js:1-100](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1-L100)

## Performance Considerations
- **Preview batching**: Thumbnails are rendered in batches to avoid blocking the UI.
- **Scaled previews**: Full-page edit backgrounds are scaled to bounded maximum widths and heights, with up to 3x scaling allowed for crisp output.
- **Rasterized overlays**: Edited pages are exported as PNG overlays, which can increase file size compared to purely vector edits.
- **History cap**: Per-page history is limited to reduce memory pressure.
- **Base64 payloads**: Both uploaded and returned PDFs are base64-encoded in the current save endpoint, increasing network payload size.
- **Large documents**: Many pages, high-resolution images, or heavy drawings can increase CPU and memory usage during rendering and export.

Recommendations:
- Prefer moderate brush sizes and fewer complex paths for large documents.
- Avoid excessively large inserted images; let the editor scale them.
- Limit the number of heavily annotated pages when exporting.
- Monitor browser memory for very large PDFs.

**Section sources**
- [editor.js:600-660](file://frontend/tools/documents/pdf_tools/editor/editor.js#L600-L660)
- [editor.js:1800-2148](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1800-L2148)
- [engine.py:38-58](file://backend/tools/documents/pdf_tools/editor/engine.py#L38-L58)

## Troubleshooting Guide

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Invalid File Format error on upload | Non-PDF file or unsupported content type | Select a `.pdf` file or ensure the content type is `application/pdf`. |
| Could not read PDF error | Corrupted or unsupported PDF structure | Open the file in a trusted PDF viewer first; try repairing or rescanning if necessary. |
| Password-protected PDF cannot be edited | PDF requires a password | Remove password protection externally before editing. |
| No pages to edit | PDF contains zero pages | Use a valid multi-page or single-page PDF. |
| Edited page outside this PDF | Edit references an invalid page number | Ensure the page number exists in the original document. |
| Edited page image missing or invalid base64 | Frontend did not capture a valid canvas overlay | Reapply changes on the page and try saving again. |
| Save failed unexpectedly | Unexpected backend exception | Retry; check logs for server-side errors. |
| Sensitive information remains after redaction | Visual covering does not remove underlying PDF content | Use a dedicated redaction tool and verify the final document. |
| Slow performance on large documents | High resolution, many pages, or heavy drawings | Reduce image sizes, limit edits, or split large documents. |

Error handling summary:
- The router maps validation errors to HTTP 422.
- Unexpected save errors are mapped to HTTP 500.
- The frontend shows notifications and progress messages for preview and load failures.

**Section sources**
- [router.py:25-104](file://backend/tools/documents/pdf_tools/editor/router.py#L25-L104)
- [engine.py:18-36](file://backend/tools/documents/pdf_tools/editor/engine.py#L18-L36)
- [editor.js:1-100](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1-L100)

## Conclusion
The PDF Editor provides a practical, locally executed workflow for annotating and visually editing PDFs. It excels at adding signatures, stamps, drawings, highlights, shapes, text boxes, and images, and it preserves unedited pages by overlaying rasterized edits onto the original document. It does not replace a native word processor or structured PDF editor because it does not reflow text or modify underlying text objects. For best results, treat edits as visual overlays, manage expectations around font embedding and reflow, and use dedicated redaction tools when security-sensitive removal is required.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### API Summary

| Endpoint | Method | Description |
|---|---:|---|
| `/pdf/editor/info` | GET | Returns tool placeholder metadata. |
| `/pdf/editor/load-pages` | POST | Loads a PDF and returns page thumbnails, full-page images, page count, and session ID. |
| `/pdf/editor/save` | POST | Saves edited PDF pages and returns a base64-encoded PDF. |

**Section sources**
- [router.py:45-104](file://backend/tools/documents/pdf_tools/editor/router.py#L45-L104)

### Backend Processing Parameters

| Parameter | Location | Meaning |
|---|---|---|
| `file` | `/pdf/editor/load-pages` | Uploaded PDF file. |
| `file` | `/pdf/editor/save` | Base64-encoded original PDF. |
| `edits` | `/pdf/editor/save` | List of edited page records. |
| `filename` | `/pdf/editor/save` | Optional desired output filename. |
| `page_number` | Edit record | Target page index, starting at 1. |
| `image` | Edit record | Base64-encoded edited page image. |

**Section sources**
- [router.py:12-43](file://backend/tools/documents/pdf_tools/editor/router.py#L12-L43)
- [router.py:60-104](file://backend/tools/documents/pdf_tools/editor/router.py#L60-L104)