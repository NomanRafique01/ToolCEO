# PDF Tools

<cite>
**Referenced Files in This Document**
- [pdf_tools.py](file://backend/routers/pdf_tools.py)
- [sse_progress.py](file://backend/routers/sse_progress.py)
- [splitter/engine.py](file://backend/tools/documents/pdf_tools/splitter/engine.py)
- [splitter/router.py](file://backend/tools/documents/pdf_tools/splitter/router.py)
- [merger/engine.py](file://backend/tools/documents/pdf_tools/merger/engine.py)
- [merger/router.py](file://backend/tools/documents/pdf_tools/merger/router.py)
- [compressor/engine.py](file://backend/tools/documents/pdf_tools/compressor/engine.py)
- [compressor/router.py](file://backend/tools/documents/pdf_tools/compressor/router.py)
- [encrypt/engine.py](file://backend/tools/documents/pdf_tools/encrypt/engine.py)
- [encrypt/router.py](file://backend/tools/documents/pdf_tools/encrypt/router.py)
- [encrypt/vault_engine.py](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py)
- [rotate/engine.py](file://backend/tools/documents/pdf_tools/rotate/engine.py)
- [rotate/router.py](file://backend/tools/documents/pdf_tools/rotate/router.py)
- [editor/engine.py](file://backend/tools/documents/pdf_tools/editor/engine.py)
- [editor/router.py](file://backend/tools/documents/pdf_tools/editor/router.py)
- [water_mark/engine.py](file://backend/tools/documents/pdf_tools/water_mark/engine.py)
- [extractor/engine.py](file://backend/tools/documents/pdf_tools/extractor/engine.py)
- [extractor/router.py](file://backend/tools/documents/pdf_tools/extractor/router.py)
- [splitter.js](file://frontend/tools/documents/pdf_tools/splitter/splitter.js)
- [merger.js](file://frontend/tools/documents/pdf_tools/merger/merger.js)
- [compressor.js](file://frontend/tools/documents/pdf_tools/compressor/compressor.js)
- [encrypt.js](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js)
- [rotate.js](file://frontend/tools/documents/pdf_tools/rotate/rotate.js)
- [editor.js](file://frontend/tools/documents/pdf_tools/editor/editor.js)
- [water_mark.js](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js)
- [extractor.js](file://frontend/tools/documents/pdf_tools/extractor/extractor.js)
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
This document describes the eight specialized PDF manipulation tools in ToolCEO: Splitter, Merger, Compressor, Encrypt/Decrypt, Rotate, Editor, Watermark, and Extractor. It explains supported inputs, parameters, configuration options, output behavior, batch capabilities, memory patterns, error handling, progress tracking, and the relationship between frontend tool panels and backend conversion engines.

The implementation is split into:
- Backend FastAPI routers that expose HTTP endpoints for each tool.
- Backend engine modules that perform PDF operations using PyMuPDF (`fitz`) or `pikepdf`.
- Shared asynchronous job infrastructure for long-running work and Server-Sent Events (SSE) progress streaming.
- Frontend JavaScript tool panels that render previews, collect user parameters, submit jobs, track progress, and download results.

## Project Structure
The PDF tools are organized by feature under `backend/tools/documents/pdf_tools`, with one subdirectory per tool containing an `engine.py` for core logic and a `router.py` for HTTP endpoints. A few tools share routing through the central PDF tools router. The frontend mirrors this structure under `frontend/tools/documents/pdf_tools`.

```mermaid
graph TB
  FE_Split["Frontend Splitter Panel<br/>splitter.js"] --> BE_SplitRouter["Splitter Router<br/>splitter/router.py"]
  FE_Merge["Frontend Merger Panel<br/>merger.js"] --> BE_MergeRouter["Merger Router<br/>merger/router.py"]
  FE_Compress["Frontend Compressor Panel<br/>compressor.js"] --> BE_CompressRouter["Compressor Router<br/>compressor/router.py"]
  FE_Encrypt["Frontend Encrypt Panel<br/>encrypt.js"] --> BE_EncryptRouter["Encrypt Router<br/>encrypt/router.py"]
  FE_Rotate["Frontend Rotate Panel<br/>rotate.js"] --> BE_RotateRouter["Rotate Router<br/>rotate/router.py"]
  FE_Editor["Frontend Editor Panel<br/>editor.js"] --> BE_EditorRouter["Editor Router<br/>editor/router.py"]
  FE_Watermark["Frontend Watermark Panel<br/>water_mark.js"] --> BE_CentralPdf["Central PDF Tools Router<br/>pdf_tools.py"]
  FE_Extractor["Frontend Extractor Panel<br/>extractor.js"] --> BE_ExtractorRouter["Extractor Router<br/>extractor/router.py"]

  BE_CentralPdf --> BE_SplitEngine["Splitter Engine<br/>splitter/engine.py"]
  BE_MergeRouter --> BE_MergeEngine["Merger Engine<br/>merger/engine.py"]
  BE_CompressRouter --> BE_CompressEngine["Compressor Engine<br/>compressor/engine.py"]
  BE_EncryptRouter --> BE_EncryptEngine["Encrypt Engine<br/>encrypt/engine.py"]
  BE_RotateRouter --> BE_RotateEngine["Rotate Engine<br/>rotate/engine.py"]
  BE_EditorRouter --> BE_EditorEngine["Editor Engine<br/>editor/engine.py"]
  BE_CentralPdf --> BE_WatermarkEngine["Watermark Engine<br/>water_mark/engine.py"]
  BE_ExtractorRouter --> BE_ExtractorEngine["Extractor Engine<br/>extractor/engine.py"]

  BE_SplitRouter --> Progress["Progress & Download API<br/>sse_progress.py"]
  BE_MergeRouter --> Progress
  BE_CompressRouter --> Progress
  BE_ExtractorRouter --> Progress
```

**Diagram sources**
- [splitter/router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [merger/router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [encrypt/router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)
- [rotate/router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [editor/router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [extractor/router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

**Section sources**
- [splitter/router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [merger/router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [encrypt/router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)
- [rotate/router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [editor/router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [extractor/router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Core Components
All long-running PDF operations follow the same pattern:
1. Frontend uploads a PDF and optional parameters.
2. Backend creates a job and returns `job_id` immediately with HTTP 202.
3. A background worker executes the engine function.
4. Progress updates are streamed via `/api/progress/{job_id}` using SSE.
5. When the job completes, the frontend downloads the result from `/api/download/{job_id}`.

Shared helpers include:
- Page count and first-page thumbnail endpoints for synchronous preview metadata.
- Job store integration for progress, completion, and error states.
- Thread-pool execution through `job_executor`.

Common input format:
- Input: PDF files (`application/pdf` or `.pdf`).
- Output: PDF bytes, ZIP archives, or base64 payloads depending on the tool.

Common parameters:
- `file`: uploaded PDF.
- Optional password fields for encrypted source PDFs.
- Optional filename overrides for outputs.

Error handling strategy:
- Synchronous validation errors return HTTP 422.
- Background job failures set job state to `error` with a message.
- Specialized engines raise `ValueError` messages that routers translate into user-friendly responses.

Progress tracking:
- Jobs begin at 10%, advance through the operation, and finish at 95% before marking complete.
- Some engines report per-page or per-image progress.
- The download endpoint waits up to 10 seconds if the SSE “done” event arrives before `set_done` has completed.

**Section sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Architecture Overview
The architecture separates concerns across three layers:

- **Frontend layer**: Each tool panel renders a drop zone, previews, parameter forms, progress UI, and download controls. It calls backend endpoints directly and consumes SSE events.
- **Routing layer**: FastAPI routers validate inputs, create jobs, and delegate to engine functions. They handle filenames, media types, and standard progress/job lifecycle.
- **Engine layer**: Pure PDF processing functions operating entirely in memory using `fitz` or `pikepdf`. Engines do not touch the filesystem except when constructing ZIP archives in memory.

```mermaid
sequenceDiagram
  participant User as "User"
  participant FE as "Frontend Tool Panel"
  participant Router as "Backend Router"
  participant Worker as "Background Worker"
  participant Engine as "PDF Engine"
  participant Store as "Job Store"
  participant Download as "Download Endpoint"

  User->>FE: Select PDF and configure tool
  FE->>Router: POST upload + parameters
  Router->>Store: Create job
  Router-->>FE: Return { job_id }
  Router->>Worker: Submit(fn, args, filename, media_type)
  Worker->>Engine: Execute PDF operation
  Engine->>Store: Update progress during processing
  Worker->>Store: Mark job done with result
  FE->>Router: GET /api/progress/{job_id} (SSE)
  Router-->>FE: Stream { state, progress }
  FE->>Router: GET /api/download/{job_id}
  Download-->>FE: Return file bytes
```

**Diagram sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Detailed Component Analysis

### Splitter
The Splitter extracts page ranges or splits a document into chunks.

- Supported input: single PDF.
- Parameters:
  - `start_page`, `end_page`: 1-based inclusive range. If both are omitted, automatic chunked splitting occurs.
  - `chunk_size`: optional positive integer; defaults to a size derived from total pages.
- Behavior:
  - With a range: produces a single PDF containing the requested pages.
  - Without a range: produces a ZIP archive of sequential PDF chunks.
- Output:
  - Single PDF named `split_{start}-{end}.pdf`.
  - ZIP archive named `split_pdfs.zip`.
- Batch capability:
  - Chunked mode effectively batches pages into multiple files inside one ZIP.
- Password handling:
  - The splitter router does not accept a password field; encrypted documents may require unlocking before splitting.
- Validation:
  - Rejects invalid ranges where `end_page < start_page`.
  - Uses a helper to compute default chunk sizes based on page count.

```mermaid
flowchart TD
  Start(["Split Request"]) --> CheckRange{"start_page and end_page provided?"}
  CheckRange -->|No| CountPages["Count pages"]
  CountPages --> ChooseChunk["Choose default chunk size"]
  ChooseChunk --> ZipChunks["Create ZIP with sequential page chunks"]
  ZipChunks --> DoneZip(["Return ZIP job"])
  CheckRange -->|Yes| ValidateRange{"end >= start?"}
  ValidateRange -->|No| Error(["Return validation error"])
  ValidateRange -->|Yes| ExtractRange["Extract page range"]
  ExtractRange --> DonePdf(["Return single PDF job"])
```

**Diagram sources**
- [splitter/router.py:80-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L80-L132)
- [splitter/engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)

Practical examples:
- Split a multi-page document into individual files: request chunked splitting without a range.
- Split pages 5 through 12: provide `start_page=5`, `end_page=12`.

Frontend behavior:
- Displays total page count.
- Shows optional range inputs.
- Mirrors backend chunk sizing logic and submits either range extraction or auto-chunked ZIP requests.

**Section sources**
- [splitter/router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [splitter/engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)
- [splitter.js:1-200](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L200)

### Merger
The Merger combines multiple PDFs while preserving order.

- Supported input: two or more PDFs.
- Parameters:
  - `files[]`: ordered list of PDFs.
  - `passwords[]`: optional JSON-encoded list of passwords corresponding to each file.
  - `output_filename`: optional desired name for the merged PDF.
- Behavior:
  - Merges all pages from each PDF in the submitted order.
  - Supports per-file passwords for encrypted source documents.
- Limits:
  - Minimum 2 files.
  - Maximum 20 files per merge request.
- Output:
  - Single merged PDF. Default name `merged.pdf` unless overridden.
- Batch capability:
  - Built-in batching over multiple PDFs in one request.

```mermaid
flowchart TD
  Start(["Merge Request"]) --> ValidateCount{"2 to 20 files?"}
  ValidateCount -->|No| Error(["Validation error"])
  ValidateCount -->|Yes| ReadFiles["Read all PDF bytes"]
  ReadFiles --> ParsePasswords["Parse optional per-file passwords"]
  ParsePasswords --> MergeOrdered["Merge PDFs in order"]
  MergeOrdered --> SaveMerged["Serialize with cleanup and compression"]
  SaveMerged --> Done(["Return merged PDF job"])
```

**Diagram sources**
- [merger/router.py:100-188](file://backend/tools/documents/pdf_tools/merger/router.py#L100-L188)
- [merger/engine.py:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)

Practical examples:
- Merge reports in calendar order by adding them to the queue left-to-right.
- Include protected documents by supplying matching passwords.

Frontend behavior:
- Renders a draggable thumbnail strip.
- Tracks file order and total page count.
- Submits files in current queue order.

**Section sources**
- [merger/router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [merger/engine.py:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)
- [merger.js:1-200](file://frontend/tools/documents/pdf_tools/merger/merger.js#L1-L200)

### Compressor
The Compressor reduces PDF size using structural optimization and optional adaptive JPEG re-encoding.

- Supported input: single PDF.
- Parameters:
  - `file`: PDF to compress.
  - `password`: optional password for encrypted source PDFs.
  - `max_file_size`: optional target output size in bytes; omit for structural-only compression.
  - `output_filename`: optional output name.
- Processing strategy:
  - Structural pass always applied: garbage collection, stream deflation, content cleaning.
  - If a target size is requested, performs a single-pass JPEG re-encode with quality and scale derived from the target ratio.
- Configuration options:
  - Compression level is selected automatically from the requested ratio.
  - Image dimensions may be reduced only when aggressive reduction is needed.
  - Color modes are preserved where possible; CMYK is converted to RGB for compatibility.
- Output:
  - Compressed PDF.
- Performance characteristics:
  - Two-phase approach avoids expensive iterative search.
  - Skips tiny images and already-compressed streams where appropriate.

```mermaid
flowchart TD
  Start(["Compress Request"]) --> OpenDoc["Open PDF, unlock if needed"]
  OpenDoc --> StructuralPass["Structural compression pass"]
  StructuralPass --> TargetSize{"Target size specified?"}
  TargetSize -->|No| Serialize["Serialize compressed PDF"]
  TargetSize -->|Yes| CalculateRatio["Calculate quality and scale from target ratio"]
  CalculateRatio --> ReencodeImages["Single-pass JPEG re-encode"]
  ReencodeImages --> Serialize
  Serialize --> Done(["Return compressed PDF job"])
```

**Diagram sources**
- [compressor/engine.py:1-200](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L200)
- [compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)

Practical examples:
- Compress large scanned PDFs by selecting a percentage reduction target.
- Use structural-only compression when readability must remain unchanged.

Frontend behavior:
- Shows original file size and suggested reduction targets.
- Sends the selected target as `max_file_size`.
- Streams progress and displays the final compressed file.

**Section sources**
- [compressor/engine.py:1-200](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L200)
- [compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [compressor.js:1-200](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L1-L200)

### Encrypt / Decrypt
The Encrypt/Decrypt tool provides password protection, permission restrictions, decryption, encryption inspection, and ToolCEO Vault support.

- Supported input:
  - Standard PDFs for encrypt/decrypt/check.
  - ToolCEO Vault `.tceo` files for vault lock/unlock/check.
- Parameters:
  - `user_password`: required for encryption; used as owner password when no separate owner password is provided.
  - `owner_password`: optional stronger administrative password.
  - `encryption_level`: selects AES-256 or RC4/AES-128 style encryption.
  - Permission flags: `allow_printing`, `allow_copying`, `allow_editing`, `allow_annotations`, `allow_forms`.
  - For vault operations: `password`, optional `hint`.
- Behavior:
  - Encrypt: applies pikepdf encryption with requested permissions.
  - Decrypt: removes password protection after successful authentication.
  - Check encryption: returns whether a PDF is encrypted, detected encryption level, and restriction flags.
  - Vault lock: converts a PDF into a `.tceo` container with PBKDF2 key derivation, AES-256-CBC encryption, noise interleaving, zlib compression, and SHA-256 checksum.
  - Vault unlock: verifies integrity, derives the key, decrypts, decompresses, de-interleaves, and restores the original PDF.
- Security considerations:
  - Vault unlock intentionally returns a generic wrong-password error when tampering is detected rather than leaking internal details.
  - Minimum vault password length is enforced.
- Output:
  - Encrypted PDF, unlocked PDF, `.tceo` container, or JSON metadata.

```mermaid
flowchart TD
  Start(["Encrypt/Decrypt/Vault Request"]) --> DetectType{"Standard PDF or .tceo?"}
  DetectType -->|Standard PDF| CheckEnc{"Check encryption status"}
  CheckEnc -->|Encrypt| ApplyPermissions["Apply permissions and encryption"]
  ApplyPermissions --> EncOutput(["Return encrypted PDF"])
  CheckEnc -->|Decrypt| Unlock["Unlock with password"]
  Unlock --> DecOutput(["Return unlocked PDF"])
  DetectType -->|.tceo| VaultIntegrity{"Verify magic, version, checksum"}
  VaultIntegrity -->|Invalid| VaultError(["Return vault error"])
  VaultIntegrity -->|Valid| DeriveKey["Derive key with PBKDF2"]
  DeriveKey --> DecryptPayload["AES-256-CBC decrypt payload"]
  DecryptPayload --> DecompressAndRestore["Decompress, de-interleave, restore PDF header"]
  DecompressAndRestore --> VaultOutput(["Return original PDF"])
```

**Diagram sources**
- [encrypt/engine.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L200)
- [encrypt/vault_engine.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L200)
- [encrypt/router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)

Practical examples:
- Add password protection to sensitive documents with restricted printing and copying.
- Unlock a scanned PDF before editing or extracting content.
- Lock a PDF into a `.tceo` vault for long-term secure storage.
- Inspect an existing PDF’s encryption and permission flags.

Frontend behavior:
- Detects whether the dropped file is a standard PDF or a `.tceo` vault.
- Switches tabs between Encrypt, Decrypt, and Vault modes.
- Displays badges for encrypted, unlocked, or tampered vault files.

**Section sources**
- [encrypt/engine.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L200)
- [encrypt/router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)
- [encrypt/vault_engine.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L200)
- [encrypt.js:1-200](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L1-L200)

### Rotate
The Rotate tool changes page orientation and optionally removes pages.

- Supported input: single PDF.
- Parameters:
  - `rotations`: array of absolute rotation values, one per page, normally `0`, `90`, `180`, or `270`.
  - `deleted_pages`: optional zero-based indices of pages to remove.
  - `password`: optional password for encrypted source PDFs.
- Behavior:
  - Applies cumulative rotation to each non-deleted page.
  - Removes specified pages while preserving remaining page order.
  - Validates rotations against allowed values.
- Output:
  - Base64-encoded rotated PDF returned directly by the rotate endpoint.
- Note:
  - The rotate router uses a synchronous base64 workflow rather than the shared async job pipeline.

```mermaid
flowchart TD
  Start(["Rotate Request"]) --> ValidateRotations{"All rotations valid?"}
  ValidateRotations -->|No| RotError(["Return validation error"])
  ValidateRotations -->|Yes| OpenDoc["Open PDF and unlock if needed"]
  OpenDoc --> SetRotations["Set rotation for each page"]
  SetRotations --> DeletePages["Delete requested pages"]
  DeletePages --> Serialize["Serialize with cleanup"]
  Serialize --> EncodeBase64["Base64 encode output"]
  EncodeBase64 --> Done(["Return rotated PDF"])
```

**Diagram sources**
- [rotate/router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [rotate/engine.py:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)

Practical examples:
- Rotate an entire landscape document to portrait by setting every page to `270`.
- Rotate specific pages and delete blank pages in one operation.

Frontend behavior:
- Renders page thumbnails and lets users adjust rotation per page.
- Sends the full rotation array and optional deleted pages to the backend.

**Section sources**
- [rotate/router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [rotate/engine.py:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)
- [rotate.js:1-200](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L1-L200)

### Editor
The Editor provides basic in-browser PDF editing by rendering editable page previews and exporting edited visuals back into a PDF.

- Supported input: single PDF.
- Workflow:
  1. Upload a PDF.
  2. Backend validates it with `pikepdf` and renders page thumbnails and full-page previews.
  3. Frontend edits pages using a canvas editor.
  4. Frontend sends edited page images back with page numbers.
  5. Backend paints edited previews over the original pages and exports a new PDF.
- Parameters:
  - Load endpoint accepts a file upload.
  - Save endpoint accepts base64-encoded PDF data plus an array of edited pages.
- Limitations:
  - Editing works by overlaying raster previews onto original pages rather than performing deep vector PDF editing.
  - Password-protected PDFs cannot be loaded for editing until unlocked.
- Output:
  - Base64-encoded edited PDF.

```mermaid
sequenceDiagram
  participant FE as "Editor Frontend"
  participant Router as "Editor Router"
  participant Engine as "Editor Engine"
  participant Browser as "Canvas Editor"

  FE->>Router: POST /pdf/editor/load-pages
  Router->>Engine: load_pages(data)
  Engine-->>Router: Pages with thumbnails and session ID
  Router-->>FE: Page grid and session info
  FE->>Browser: Render editable previews
  FE->>Router: POST /pdf/editor/save with edited images
  Router->>Engine: save_edited_pdf(data, edits)
  Engine-->>Router: Edited PDF bytes
  Router-->>FE: Base64 PDF result
```

**Diagram sources**
- [editor/router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [editor/engine.py:1-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L144)

Practical examples:
- Annotate a scanned contract by drawing highlights and inserting text boxes.
- Replace a damaged page by editing its preview and exporting the updated PDF.

Frontend behavior:
- Loads PDF pages and renders a toolbar with drawing, selection, text, shapes, and image insertion.
- Maintains a session identifier for loading and saving edits.

**Section sources**
- [editor/router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [editor/engine.py:1-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L144)
- [editor.js:1-200](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1-L200)

### Watermark
The Watermark tool overlays custom text or image watermarks on every page.

- Supported input: single PDF.
- Parameters:
  - `mode`: `text` or signature/image mode.
  - `text`: watermark label text.
  - `font_family`: maps to PyMuPDF Base-14 fonts such as helvetica, times, courier.
  - `font_size`, `color`, `opacity`, `angle`, `spacing`.
  - `x_pct`, `y_pct`: center position as percentages of page width and height.
  - Signature mode supports a base64 image and width percentage.
- Behavior:
  - Draws centered watermark text or signature image on each page.
  - Supports rotation and letter spacing.
  - Uses Base-14 font names internally and falls back safely when unsupported aliases are provided.
- Output:
  - Watermarked PDF.
- Integration note:
  - The central PDF tools router imports the watermark engine, but the documented watermark frontend primarily handles offline preview and parameter management.

```mermaid
flowchart TD
  Start(["Watermark Request"]) --> ResolveFont["Map font family to Base-14 font"]
  ResolveFont --> ParseColor["Convert color to normalized RGB"]
  ParseColor --> Position["Compute center position from x_pct/y_pct"]
  Position --> DrawMode{"Text or signature?"}
  DrawMode -->|Text| DrawText["Draw rotated text with spacing and opacity"]
  DrawMode -->|Signature| DrawImage["Resize, rotate, and overlay signature PNG"]
  DrawText --> SerializePDF["Serialize modified PDF"]
  DrawImage --> SerializePDF
  SerializePDF --> Done(["Return watermarked PDF"])
```

**Diagram sources**
- [water_mark/engine.py:1-200](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L200)
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)

Practical examples:
- Add a semi-transparent diagonal “CONFIDENTIAL” label across every page.
- Place a company logo signature in the lower-right area with custom opacity.

Frontend behavior:
- Renders an HD page preview.
- Lets users drag a watermark label to change position.
- Adjusts font, color, opacity, angle, spacing, and signature image.

**Section sources**
- [water_mark/engine.py:1-200](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L200)
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [water_mark.js:1-200](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L1-L200)

### Extractor
The Extractor retrieves embedded images from a PDF and packages them into a ZIP archive.

- Supported input: single PDF.
- Parameters:
  - `file`: PDF to process.
  - `selected_pages`: optional JSON array of page numbers to extract from.
  - `password`: optional password for encrypted PDFs.
  - `output_filename`: optional ZIP filename.
- Behavior:
  - Opens the PDF, validates pages, and iterates embedded images.
  - Converts images to PNG, falling back through Pillow when necessary.
  - Filters very small or low-quality images based on configurable thresholds.
  - Returns a ZIP archive containing extracted PNG images.
- Special case:
  - If no usable embedded images are found, the job stores a special `NO_IMAGES:` error so the frontend can show an informational notification instead of a hard failure.
- Output:
  - ZIP archive of PNG images.

```mermaid
flowchart TD
  Start(["Extract Request"]) --> ValidatePages{"Selected pages valid?"}
  ValidatePages -->|No| PageError(["Validation error"])
  ValidatePages -->|Yes| OpenDoc["Open PDF and unlock if needed"]
  OpenDoc --> IterateImages["Iterate embedded images"]
  IterateImages --> ConvertPNG["Convert pixmap to PNG"]
  ConvertPNG --> FilterQuality["Filter tiny or blurry images"]
  FilterQuality --> CollectResults["Collect usable images"]
  CollectResults --> ZipArchive["Write ZIP archive"]
  ZipArchive --> Done(["Return ZIP job"])
```

**Diagram sources**
- [extractor/router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [extractor/engine.py:1-200](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L200)

Practical examples:
- Extract images from pages 3 through 7 of a presentation.
- Recover logos and diagrams from a scanned brochure by selecting all pages.

Frontend behavior:
- Displays a page grid.
- Allows selecting all pages, clearing selections, or navigating to a specific page number.
- Submits selected pages as a JSON array.

**Section sources**
- [extractor/router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [extractor/engine.py:1-200](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L200)
- [extractor.js:1-200](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L200)

## Dependency Analysis
The following diagram shows how routers depend on engines and shared progress infrastructure.

```mermaid
graph LR
  CentralRouter["Central PDF Tools Router<br/>pdf_tools.py"] --> SplitterEngine["Splitter Engine"]
  CentralRouter --> WatermarkEngine["Watermark Engine"]
  SplitterRouter["Splitter Router"] --> SplitterEngine
  MergerRouter["Merger Router"] --> MergerEngine["Merger Engine"]
  CompressorRouter["Compressor Router"] --> CompressorEngine["Compressor Engine"]
  EncryptRouter["Encrypt Router"] --> EncryptEngine["Encrypt Engine"]
  EncryptRouter --> VaultEngine["Vault Engine"]
  RotateRouter["Rotate Router"] --> RotateEngine["Rotate Engine"]
  EditorRouter["Editor Router"] --> EditorEngine["Editor Engine"]
  ExtractorRouter["Extractor Router"] --> ExtractorEngine["Extractor Engine"]
  AllJobs["Job Store & Executor"] --> ProgressAPI["Progress & Download API<br/>sse_progress.py"]
```

**Diagram sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [splitter/router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [merger/router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [encrypt/router.py:1-207](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L207)
- [rotate/router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [editor/router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [extractor/router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

Coupling and cohesion:
- Each tool’s router is tightly coupled to its engine module, keeping HTTP concerns separate from PDF processing logic.
- Shared job infrastructure reduces duplication across tools that need background processing.
- The central PDF tools router introduces additional coupling because it hosts several cross-cutting endpoints and imports the watermark engine.

External dependencies:
- PyMuPDF (`fitz`) for page reading, rendering, merging, rotating, splitting, compression, and watermarking.
- `pikepdf` for encryption, decryption, permission inspection, and strict PDF validation.
- Pillow (`PIL`) for image conversion and resizing in compressor and extractor workflows.
- Standard library `zipfile`, `struct`, `hashlib`, `hmac`, and `cryptography` for ToolCEO Vault operations.

Potential circular dependencies:
- Engines import `jobs` locally or indirectly through routers, avoiding direct circular imports in most cases.
- The watermark engine imports `jobs` for progress reporting, which should be reviewed if watermark processing becomes part of a larger job chain.

**Section sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [compressor/engine.py:1-200](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L200)
- [extractor/engine.py:1-200](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L200)
- [encrypt/vault_engine.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/vault_engine.py#L1-L200)

## Performance Considerations
- Large PDFs:
  - All engines operate in memory, so RAM usage scales with document size.
  - Merging many PDFs keeps each source document open briefly during insertion; serialization happens once at the end.
  - Splitting into ZIP archives writes to an in-memory buffer.
- Compression:
  - Structural compression is fast and lossless.
  - Adaptive JPEG re-encoding scans images once and resizes only when needed.
  - Very high reduction targets increase CPU time and may reduce image clarity.
- Rotation and editing:
  - Rotation modifies page metadata and removes pages efficiently.
  - Editor export paints raster previews over pages, which can increase output size compared to the original.
- Extraction:
  - Image extraction converts embedded images to PNG and builds a ZIP archive.
  - Small or blurry images are filtered out to avoid useless output.
- Progress accuracy:
  - Per-page and per-image progress improves UX for large documents.
  - Some routers use smooth progress contexts to avoid jumping from early startup to late completion.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:

- Invalid file format:
  - Occurs when uploading a non-PDF file to tools that expect PDFs.
  - Fix: select a valid `.pdf` or ensure the MIME type is `application/pdf`.
- Wrong or missing password:
  - Encrypt/decrypt and other engines raise clear errors for incorrect passwords or missing passwords for locked PDFs.
  - Fix: supply the correct user password, or unlock the document first.
- Encrypted source files:
  - Merger, compressor, extractor, and rotate engines reject encrypted PDFs unless a password is provided.
  - Fix: provide the password through the relevant form field.
- Invalid rotation values:
  - Rotate requires multiples of 90 degrees.
  - Fix: choose `0`, `90`, `180`, or `270`.
- Invalid page ranges:
  - Splitter rejects `end_page < start_page`.
  - Fix: ensure the range is valid and within the document’s page count.
- No usable images:
  - Extractor marks “no embedded images” as a special informational error.
  - Fix: try a different document or a different page selection.
- Long-running jobs:
  - If the download endpoint receives a request before `set_done`, it waits briefly for the job to finish.
  - If the job fails, the frontend should read the error from the SSE stream.
- ToolCEO Vault tampering:
  - Integrity checks prevent detailed tamper diagnostics from being leaked.
  - Fix: treat mismatched checksums as a wrong-password or corrupted-file scenario.

**Section sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [encrypt/engine.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L200)
- [extractor/router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [rotate/router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [splitter/router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)

## Conclusion
ToolCEO’s PDF tools follow a consistent backend pattern: lightweight routers validate inputs and manage jobs, while dedicated engines perform robust PDF operations in memory. The frontend panels provide rich previews, parameter controls, progress tracking, and download flows. Most tools support password-protected source PDFs, and the system distinguishes between synchronous preview helpers and asynchronous processing pipelines. For large documents, prefer structural-only compression when fidelity matters, limit merge batch sizes, and use selective page extraction to control memory and CPU usage. The ToolCEO Vault adds a strong, self-contained security option for long-term PDF protection.

[No sources needed since this section summarizes without analyzing specific files]