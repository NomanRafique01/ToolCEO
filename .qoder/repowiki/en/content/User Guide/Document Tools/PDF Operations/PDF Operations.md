# PDF Operations

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [pdf_tools.py](file://backend/routers/pdf_tools.py)
- [splitter engine](file://backend/tools/documents/pdf_tools/splitter/engine.py)
- [merger engine](file://backend/tools/documents/pdf_tools/merger/engine.py)
- [compressor engine](file://backend/tools/documents/pdf_tools/compressor/engine.py)
- [encrypt engine](file://backend/tools/documents/pdf_tools/encrypt/engine.py)
- [rotate engine](file://backend/tools/documents/pdf_tools/rotate/engine.py)
- [editor engine](file://backend/tools/documents/pdf_tools/editor/engine.py)
- [watermark engine](file://backend/tools/documents/pdf_tools/water_mark/engine.py)
- [extractor engine](file://backend/tools/documents/pdf_tools/extractor/engine.py)
- [Splitter UI](file://frontend/tools/documents/pdf_tools/splitter/splitter.js)
- [Merger UI](file://frontend/tools/documents/pdf_tools/merger/merger.js)
- [Compressor UI](file://frontend/tools/documents/pdf_tools/compressor/compressor.js)
- [Encrypt UI](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js)
- [Rotate UI](file://frontend/tools/documents/pdf_tools/rotate/rotate.js)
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
This document explains ToolCEO’s PDF operation tools: splitter, merger, compressor, encrypt/decrypt, rotate, editor, watermark, and extractor. It covers user interface options, input requirements, processing parameters, output behavior, practical workflows, performance guidance, and troubleshooting for corrupted or password-protected PDFs.

ToolCEO is an offline, local-first Windows application that runs a FastAPI backend on the local loopback address. All PDF operations read files from memory, process them locally, and return outputs through the same local service without uploading data to the internet.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)

## Project Structure
The PDF tool suite follows a consistent pattern:
- A frontend JavaScript module under `frontend/tools/documents/pdf_tools/<tool>/` handles file selection, previews, validation, job submission, progress polling, and download.
- A backend router under `backend/routers/pdf_tools.py` exposes HTTP endpoints for each operation.
- Each tool has its own Python engine under `backend/tools/documents/pdf_tools/<tool>/engine.py` containing the actual PDF logic using PyMuPDF (`fitz`) and/or pikepdf.

```mermaid
graph TB
    User["User"] --> ElectronShell["Electron Shell"]
    ElectronShell --> FrontendUI["Frontend Tool UI<br/>splitter.js / merger.js / compressor.js / encrypt.js / rotate.js"]
    FrontendUI --> LocalAPI["Local FastAPI Backend<br/>/api/pdf/*"]
    LocalAPI --> Router["PDF Tools Router<br/>pdf_tools.py"]
    Router --> SplitterEngine["Splitter Engine"]
    Router --> MergerEngine["Merger Engine"]
    Router --> CompressorEngine["Compressor Engine"]
    Router --> EncryptEngine["Encrypt / Decrypt Engine"]
    Router --> RotateEngine["Rotate Engine"]
    Router --> EditorEngine["Editor Engine"]
    Router --> WatermarkEngine["Watermark Engine"]
    Router --> ExtractorEngine["Extractor Engine"]
    SplitterEngine --> FitZ["PyMuPDF (fitz)"]
    MergerEngine --> FitZ
    CompressorEngine --> FitZ
    CompressorEngine --> Pillow["Pillow"]
    EncryptEngine --> PikePDF["pikepdf"]
    RotateEngine --> FitZ
    EditorEngine --> FitZ
    EditorEngine --> PikePDF
    WatermarkEngine --> FitZ
    ExtractorEngine --> FitZ
```

**Diagram sources**
- [pdf_tools.py:1-120](file://backend/routers/pdf_tools.py#L1-L120)
- [splitter engine:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)
- [merger engine:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)
- [compressor engine:1-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L305)
- [encrypt engine:1-229](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L229)
- [rotate engine:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)
- [editor engine:1-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L144)
- [watermark engine:1-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L356)
- [extractor engine:1-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L283)

**Section sources**
- [README.md:120-220](file://README.md#L120-L220)
- [pdf_tools.py:1-120](file://backend/routers/pdf_tools.py#L1-L120)

## Core Components
Each PDF tool consists of three layers:

| Layer | Responsibility | Typical Files |
|---|---|---|
| Frontend UI | File selection, preview thumbnail, parameter form, background job submission, progress bar, result download | `frontend/tools/documents/pdf_tools/<tool>/<tool>.js` |
| Backend Router | HTTP endpoint, request validation, job creation, thread execution, error mapping | `backend/routers/pdf_tools.py` |
| Processing Engine | Pure byte-level PDF transformation using PyMuPDF or pikepdf | `backend/tools/documents/pdf_tools/<tool>/engine.py` |

Common behaviors across tools:
- Input must be a valid PDF unless otherwise documented.
- Encrypted PDFs may require a password before processing.
- Most operations return a background job ID immediately and stream progress via Server-Sent Events.
- Outputs are returned as downloadable files or JSON depending on the tool.

**Section sources**
- [pdf_tools.py:1-120](file://backend/routers/pdf_tools.py#L1-L120)

## Architecture Overview
The standard PDF operation flow is:

```mermaid
sequenceDiagram
    participant Client as "Browser UI"
    participant API as "FastAPI Router"
    participant JobStore as "Job Store"
    participant Executor as "Thread Pool"
    participant Engine as "PDF Engine"
    
    Client->>API: POST /api/pdf/<operation> with PDF + parameters
    API->>JobStore: create_job()
    API-->>Client: 202 Accepted {job_id}
    API->>Executor: submit(_run_job(job_id, fn))
    Executor->>Engine: fn(pdf_bytes, params)
    Engine-->>Executor: result bytes or exception
    Executor->>JobStore: set_done(result, filename, media_type)
    Client->>API: GET /api/download/{job_id}
    API-->>Client: Output file or error
```

**Diagram sources**
- [pdf_tools.py:1-120](file://backend/routers/pdf_tools.py#L1-L120)

**Section sources**
- [pdf_tools.py:1-120](file://backend/routers/pdf_tools.py#L1-L120)

## Detailed Component Analysis

### Splitter
The Splitter can extract a page range into one PDF or split an entire document into equal-sized chunks inside a ZIP archive.

#### User Interface Options
- **Page range inputs**: From-page and To-page fields.
- **Auto-split hint**: Shows default chunk size and number of parts based on total pages.
- **File change control**: Allows replacing the selected PDF after preview.
- **Validation feedback**: Inline error message when the range is invalid.

#### Input Requirements
- One uploaded PDF.
- Optional page range; if omitted, the tool performs auto-chunk splitting.

#### Processing Parameters
- `start_page`: 1-based inclusive start.
- `end_page`: 1-based inclusive end.
- `chunk_size`: Optional override for auto-chunking.

#### Output Behavior
- With a range: single PDF named `split_<start>-<end>.pdf`.
- Without a range: ZIP archive containing sequential chunk PDFs such as `pdf1_start-end.pdf`.
- Auto chunk sizes:
  - Up to 100 pages: 10 pages per chunk.
  - Up to 400 pages: 25 pages per chunk.
  - More than 400 pages: 50 pages per chunk.

#### Workflow Diagram
```mermaid
flowchart TD
    Start(["Split Request"]) --> HasRange{"Range provided?"}
    HasRange -->|No| OpenDoc["Open PDF to count pages"]
    OpenDoc --> ComputeChunk["Compute default chunk size"]
    ComputeChunk --> SubmitChunked["Submit chunked split job"]
    HasRange -->|Yes| ValidateRange{"start <= end and within pages?"}
    ValidateRange -->|No| Error["Return validation error"]
    ValidateRange -->|Yes| SubmitRange["Submit range split job"]
    SubmitRange --> Done(["ZIP or Range PDF"])
    SubmitChunked --> Done
```

**Diagram sources**
- [pdf_tools.py:120-190](file://backend/routers/pdf_tools.py#L120-L190)
- [splitter engine:40-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L40-L112)
- [Splitter UI:1-200](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L200)

#### Practical Examples
- **Organize scanned chapters**: Upload a scanned book PDF and enter `From: 1`, `To: 10` to extract the first chapter.
- **Batch-processing large collections**: Leave the range empty to automatically split a 200-page report into five 40-page chunks.

**Section sources**
- [pdf_tools.py:120-190](file://backend/routers/pdf_tools.py#L120-L190)
- [splitter engine:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)
- [Splitter UI:1-200](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L200)

### Merger
The Merger concatenates multiple PDFs into one document while preserving their order. It supports both full-document merging and merging specific page ranges from each file.

#### User Interface Options
- **File queue**: Drag-and-drop multiple PDFs.
- **Thumbnail strip**: Visual preview of each queued PDF.
- **Reordering**: Drag cards left or right to change merge order.
- **Add more**: Add additional PDFs without clearing the queue.
- **Clear all**: Remove the entire queue.

#### Input Requirements
- At least two PDF files.
- Each PDF is processed in-memory; encrypted PDFs raise descriptive errors when passwords are required.

#### Processing Parameters
- Ordered list of PDF byte payloads.
- Optional per-file page ranges.
- Optional per-file passwords.

#### Output Behavior
- Single merged PDF.
- The merger serializes output with garbage collection, content-stream compression, and cleanup enabled.

#### Class Relationships
```mermaid
classDiagram
    class MergerEngine {
        +get_pdf_info(data, password) dict
        +merge_pdfs_ordered(files, passwords) bytes
        +merge_pdf_pages(files, page_ranges, passwords) bytes
        -_open_bytes(data, password) fitz.Document
        -_to_bytes(doc) bytes
    }
```

**Diagram sources**
- [merger engine:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)

#### Practical Examples
- **Creating booklets from multiple PDFs**: Queue cover, table of contents, chapters, and back matter in order, then merge.
- **Selective assembly**: Merge only specific sections by supplying page ranges for documents with many irrelevant pages.

**Section sources**
- [merger engine:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)
- [Merger UI:1-200](file://frontend/tools/documents/pdf_tools/merger/merger.js#L1-L200)

### Compressor
The Compressor reduces PDF file size using structural optimization and optional image re-encoding.

#### User Interface Options
- **Original size display**: Shows original file size and page count.
- **Target reduction presets**: 20%, 50%, 80%, and 90% reduction buttons.
- **Custom filename field**: Optional output name.
- **Change file button**: Replace the selected PDF.

#### Input Requirements
- One PDF.
- Encryption handling is delegated to the underlying engine; protected PDFs may require a password during internal inspection.

#### Processing Parameters
- Structural pass always applies:
  - Removes unused objects.
  - Deflates streams, images, and fonts.
  - Cleans content-stream syntax.
- Optional target file size triggers JPEG re-encoding with computed quality and scale factor.

#### Output Behavior
- Returns compressed PDF bytes.
- If structural compression already meets the target, no image re-encoding occurs.
- If the result exceeds the target by more than 8% and aggressive reduction is requested, a second pass may reduce size further.

#### Processing Flow
```mermaid
flowchart TD
    Start(["Compress Request"]) --> StructuralPass["Structural compression pass"]
    StructuralPass --> MeetsTarget{"Meets target size?"}
    MeetsTarget -->|Yes| ReturnStruct["Return structurally optimized PDF"]
    MeetsTarget -->|No| ComputeParams["Compute JPEG quality and scale from ratio"]
    ComputeParams --> ReencodeImages["Single-pass JPEG re-encode"]
    ReencodeImages --> Reserialize["Serialize again"]
    Reserialize --> OverbyEightPercent{"Exceeds target by >8% and ratio <0.5?"}
    OverbyEightPercent -->|Yes| AdjustPass["Adjust quality and scale, reserialize"]
    OverbyEightPercent -->|No| ChooseBest["Choose smaller result"]
    AdjustPass --> ChooseBest
    ChooseBest --> Done(["Compressed PDF"])
```

**Diagram sources**
- [compressor engine:1-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L305)

#### Practical Examples
- **Email-friendly reports**: Apply moderate compression to shrink a scanned report before emailing.
- **Archive optimization**: Compress large PDF archives to save disk space while keeping text and vector graphics intact.

**Section sources**
- [compressor engine:1-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L305)
- [Compressor UI:1-200](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L1-L200)

### Encrypt and Decrypt
The Encrypt/Decrypt tool uses pikepdf to protect or remove password protection from PDFs.

#### User Interface Options
- **Tabs**: Encrypt PDF, Decrypt PDF, and ToolCEO Vault.
- **Password fields**: User password and optional owner password for encryption.
- **Permission controls**: Printing, copying, editing, annotations, and forms toggles are represented by the permission model used by the engine.
- **Vault mode**: Handles `.tceo` container files separately from standard PDF encryption.

#### Input Requirements
- For encryption: one unprotected PDF plus at least a user password.
- For decryption: one encrypted PDF plus the correct password.
- Invalid or corrupted PDFs raise structured errors.

#### Processing Parameters
- `user_password`: Required for encryption.
- `owner_password`: Optional; defaults to the user password when not provided.
- `encryption_level`: Supports AES-256 and RC4/AES-128 variants internally.
- Permission flags map to printing, extraction, annotation, assembly, form modification, and other restrictions.

#### Output Behavior
- Encrypted PDF bytes.
- Decrypted PDF bytes.
- Encryption inspection returns whether the file is encrypted, which passwords are present, the detected level, and restriction flags.

#### Security Notes
- Incorrect passwords produce explicit errors rather than silently failing.
- Non-PDF files raise invalid-file errors.
- The vault tab supports a separate container format used by ToolCEO.

**Section sources**
- [encrypt engine:1-229](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L229)
- [pdf_tools.py:220-270](file://backend/routers/pdf_tools.py#L220-L270)
- [Encrypt UI:1-200](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L1-L200)

### Rotate
The Rotate tool applies absolute cumulative rotation angles to every page and optionally deletes selected pages.

#### User Interface Options
- **Per-page rotation controls**: Each page receives one rotation value.
- **Supported rotations**: 0°, 90°, 180°, and 270°.
- **Page deletion**: Pages can be marked for removal.
- **Preview thumbnails**: Page-level preview rendering is supported by the UI.

#### Input Requirements
- One PDF.
- Rotation array must contain exactly one angle per page.
- Deleting all pages is rejected.

#### Processing Parameters
- `degrees`: Must be a multiple of 90.
- `pages`: Optional comma-separated list of pages for batch rotation through the router endpoint.
- Per-page rotation values must match the page count.

#### Output Behavior
- Rotated PDF with cleaned structure and stream compression.
- Deleted pages are removed before serialization.

#### Validation Rules
- Degrees must be a multiple of 90.
- Rotation count must equal the number of pages.
- Cannot delete every page.

**Section sources**
- [pdf_tools.py:190-220](file://backend/routers/pdf_tools.py#L190-L220)
- [rotate engine:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)
- [Rotate UI:1-200](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L1-L200)

### Editor
The Editor loads a PDF, renders page thumbnails and full-page previews, stores the original PDF bytes in a session, and exports edited pages by overlaying rasterized edits onto the original document.

#### User Interface Options
- **Page thumbnails**: Small centered thumbnails for navigation.
- **Full-page preview**: High-resolution page image for editing.
- **Session management**: Original PDF bytes are associated with a generated session identifier.
- **Export edited pages**: Applies edited overlays back into the source PDF.

#### Input Requirements
- One valid PDF.
- Edited pages must include a base64-encoded image payload.
- Password-protected PDFs cannot be loaded for editing until unlocked.

#### Processing Parameters
- `load_pages(data)`: Validates the PDF, creates a session, and returns page metadata plus rendered images.
- `save_edited_pdf(data, edits)`: Paints white backgrounds and inserts edited images over matching pages.

#### Output Behavior
- Session object containing page count, page items, and session ID.
- Final exported PDF where edited pages replace their visual content but unedited pages remain unchanged.

**Section sources**
- [editor engine:1-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L144)

### Watermark
The Watermark tool applies text or signature watermarks across all pages.

#### User Interface Options
- **Text watermark**: Custom text, font family, font size, color, opacity, rotation angle, letter spacing, and center position.
- **Signature watermark**: Base64 image with configurable width percentage, opacity, and rotation.
- **Positioning**: Center position expressed as percentages of page width and height.

#### Input Requirements
- One PDF.
- For encrypted PDFs, a password is required.
- Signature mode requires a valid base64 image payload.

#### Processing Parameters
- `mode`: `text` or `sign`.
- `text`: Watermark text.
- `font_family`: Mapped to PyMuPDF Base-14 fonts.
- `font_size`: Clamped between small and large limits.
- `color`: Hex color converted to normalized RGB.
- `opacity`: Clamped between 0.01 and 1.0.
- `angle`: Rotation in degrees.
- `spacing`: Letter spacing for text mode.
- `x_pct`, `y_pct`: Center position percentage.
- `signature_data_url`: Base64 PNG/JPEG signature image.
- `sign_width_pct`: Width percentage for signature placement.

#### Output Behavior
- Every page receives the watermark at the configured relative position.
- Text mode falls back to Helvetica if complex rendering fails.
- Output is serialized with garbage collection and compression.

**Section sources**
- [watermark engine:1-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L356)
- [pdf_tools.py:200-220](file://backend/routers/pdf_tools.py#L200-L220)

### Extractor
The Extractor finds embedded images in selected pages and exports them as PNG files inside a ZIP archive.

#### User Interface Options
- **Page selection**: Select one or more pages to scan for embedded images.
- **Image status preview**: Reports whether usable images exist and why extraction may fail.
- **ZIP export**: Downloads all extracted images as `image_n.png`.

#### Input Requirements
- One PDF.
- Encrypted PDFs require a password.
- At least one page must be selected.

#### Processing Parameters
- `pages`: Optional sequence of 1-based page numbers.
- `password`: Optional password for encrypted PDFs.
- Internal filters skip very small images and use fallback conversion paths when PyMuPDF pixmap conversion fails.

#### Output Behavior
- ZIP archive containing PNG images referenced by the selected pages.
- Raises an error if no embedded images are found in the selected pages.

**Section sources**
- [extractor engine:1-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L283)

## Dependency Analysis
The PDF tools share dependencies but also introduce specialized ones:

| Tool | Primary Library | Secondary Dependencies | Purpose |
|---|---|---|---|
| Splitter | PyMuPDF | zipfile | Page range extraction and chunked ZIP output |
| Merger | PyMuPDF | base64, io | Ordered merging and info/thumbnail generation |
| Compressor | PyMuPDF | Pillow, math, logging | Structural compression and JPEG re-encoding |
| Encrypt/Decrypt | pikepdf | io, re | Password protection, permissions, inspection |
| Rotate | PyMuPDF | base64, io | Page rotation and deletion |
| Editor | PyMuPDF, pikepdf | PIL, uuid | Preview, session storage, edited export |
| Watermark | PyMuPDF | PIL, jobs | Text/signature watermarking and progress reporting |
| Extractor | PyMuPDF | PIL, zipfile | Embedded image discovery and PNG export |

```mermaid
graph LR
    Router["pdf_tools.py"] --> Splitter["splitter/engine.py"]
    Router --> Merger["merger/engine.py"]
    Router --> Compressor["compressor/engine.py"]
    Router --> Encrypt["encrypt/engine.py"]
    Router --> Rotate["rotate/engine.py"]
    Router --> Editor["editor/engine.py"]
    Router --> Watermark["water_mark/engine.py"]
    Router --> Extractor["extractor/engine.py"]
    Compressor --> Pillow["Pillow"]
    Encrypt --> PikePDF["pikepdf"]
    Editor --> PikePDF
    Watermark --> Jobs["jobs store"]
```

**Diagram sources**
- [pdf_tools.py:1-120](file://backend/routers/pdf_tools.py#L1-L120)
- [compressor engine:1-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L305)
- [encrypt engine:1-229](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L229)
- [editor engine:1-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L144)
- [watermark engine:1-356](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L356)

**Section sources**
- [pdf_tools.py:1-120](file://backend/routers/pdf_tools.py#L1-L120)

## Performance Considerations
- **Memory usage**: Engines operate on raw bytes in memory. Large PDFs therefore consume RAM proportional to file size plus any decoded image buffers.
- **Threading model**: Heavy work runs in a thread pool so the UI remains responsive while progress updates are streamed.
- **Compression strategy**:
  - Structural compression is fast and lossless for most text/vector PDFs.
  - Image re-encoding adds CPU cost and may reduce raster quality.
  - Aggressive targets trigger additional adjustment passes.
- **Rotation and merging**: These operations rewrite page structures and serialize the document, so very large PDFs take time proportional to page count and content size.
- **Watermarking**: Rendering text or images across every page scales linearly with page count.
- **Extracting images**: Scanning embedded images and converting pixmaps to PNG can be expensive for image-heavy PDFs.
- **Recommended workflow for large batches**:
  - Process one large PDF at a time instead of queuing many huge files simultaneously.
  - Use splitter to break very large PDFs into manageable chunks.
  - Avoid maximum compression settings unless necessary.
  - Prefer structural-only compression when images are already well-compressed.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Corrupted or Invalid PDFs
- Symptoms: Errors stating the file is not a valid PDF or could not be parsed.
- Causes: Truncated downloads, damaged files, or wrong file type.
- Resolution: Re-download the file, verify it opens in another PDF viewer, and try again.

### Password-Protected PDFs
- Symptoms: Messages indicating the PDF is password-protected or the password is incorrect.
- Causes: Missing user password, wrong owner/user password, or unsupported encryption.
- Resolution: Provide the correct password before encryption, decryption, rotation, watermarking, or extraction.

### Empty or No-Page PDFs
- Symptoms: Errors saying the PDF has no pages or contains no pages to edit/rotate/extract.
- Causes: Blank PDFs, malformed documents, or pages stripped by upstream tools.
- Resolution: Verify the document actually contains pages.

### Rotation Count Mismatch
- Symptoms: Error stating rotation count must match page count.
- Causes: Frontend state became out of sync with the current PDF or pages were deleted.
- Resolution: Reload the PDF and regenerate the rotation array.

### Extractor Finds No Images
- Symptoms: Message that no embedded images were found or only tiny/blurry images exist.
- Causes: Text-only PDFs, embedded images too small, or low-quality raster content.
- Resolution: Confirm the PDF contains embedded images and select appropriate pages.

### Compressor Does Not Reduce Size Enough
- Symptoms: Output file remains close to the original size despite a high reduction setting.
- Causes: PDF is mostly text or vector content already well-optimized, or images are already highly compressed.
- Resolution: Accept structural compression results or adjust expectations about achievable ratios.

**Section sources**
- [rotate engine:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)
- [editor engine:1-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L144)
- [compressor engine:200-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L200-L305)
- [extractor engine:1-283](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L283)

## Conclusion
ToolCEO’s PDF tools provide a complete local workflow for splitting, merging, compressing, securing, rotating, editing, watermarking, and extracting content from PDFs. The architecture separates browser-side interaction, local API routing, and pure-byte engines, making each tool testable and independent. For best results with large collections, combine splitting with targeted compression, secure sensitive files with passwords, and use watermarking or extraction for document review and archival.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### API Endpoints Summary
| Endpoint | Method | Inputs | Output |
|---|---:|---|---|
| `/api/pdf/page-count` | POST | PDF file | Page count JSON |
| `/api/pdf/merge` | POST | Multiple PDF files | Background job ID |
| `/api/pdf/split` | POST | PDF file, optional range or chunk size | Background job ID |
| `/api/pdf/compress` | POST | PDF file | Background job ID |
| `/api/pdf/rotate` | POST | PDF file, degrees, optional pages | Background job ID |
| `/api/pdf/watermark` | POST | PDF file, text, font size, opacity | Background job ID |
| `/api/pdf/encrypt` | POST | PDF file, user password, optional owner password | Background job ID |
| `/api/pdf/decrypt` | POST | PDF file, password | Background job ID |
| `/api/pdf/metadata` | POST | PDF file | Background job producing JSON metadata |
| `/api/pdf/ocr` | POST | PDF file, language, DPI | Background job producing OCR text |

**Section sources**
- [pdf_tools.py:1-311](file://backend/routers/pdf_tools.py#L1-L311)