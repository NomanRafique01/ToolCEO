# Documents Tools

<cite>
**Referenced Files in This Document**   
- [splitter engine](file://backend/tools/documents/pdf_tools/splitter/engine.py)
- [splitter router](file://backend/tools/documents/pdf_tools/splitter/router.py)
- [splitter frontend](file://frontend/tools/documents/pdf_tools/splitter/splitter.js)
- [merger engine](file://backend/tools/documents/pdf_tools/merger/engine.py)
- [merger router](file://backend/tools/documents/pdf_tools/merger/router.py)
- [merger frontend](file://frontend/tools/documents/pdf_tools/merger/merger.js)
- [compressor engine](file://backend/tools/documents/pdf_tools/compressor/engine.py)
- [compressor router](file://backend/tools/documents/pdf_tools/compressor/router.py)
- [compressor frontend](file://frontend/tools/documents/pdf_tools/compressor/compressor.js)
- [encrypt engine](file://backend/tools/documents/pdf_tools/encrypt/engine.py)
- [encrypt router](file://backend/tools/documents/pdf_tools/encrypt/router.py)
- [encrypt frontend](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js)
- [extractor engine](file://backend/tools/documents/pdf_tools/extractor/engine.py)
- [extractor router](file://backend/tools/documents/documents/pdf_tools/extractor/router.py)
- [extractor frontend](file://frontend/tools/documents/pdf_tools/extractor/extractor.js)
- [rotate engine](file://backend/tools/documents/pdf_tools/rotate/engine.py)
- [rotate router](file://backend/tools/documents/pdf_tools/rotate/router.py)
- [rotate frontend](file://frontend/tools/documents/pdf_tools/rotate/rotate.js)
- [editor engine](file://backend/tools/documents/pdf_tools/editor/engine.py)
- [editor router](file://backend/tools/documents/pdf_tools/editor/router.py)
- [editor frontend](file://frontend/tools/documents/pdf_tools/editor/editor.js)
- [watermark engine](file://backend/tools/documents/pdf_tools/water_mark/engine.py)
- [watermark router](file://backend/tools/documents/pdf_tools/water_mark/router.py)
- [watermark frontend](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure for Document Tools](#project-structure-for-document-tools)
3. [Common Processing Model](#common-processing-model)
4. [PDF Manipulation Tools](#pdf-manipulation-tools)
5. [Format Conversion Tools](#format-conversion-tools)
6. [Frontend-to-Backend Relationships](#frontend-to-backend-relationships)
7. [Batch Processing and Performance](#batch-processing-and-performance)
8. [Error Handling and Validation Patterns](#error-handling-and-validation-patterns)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)

## Introduction
This document describes all document processing tools in ToolCEO that operate on PDF manipulation and common office/text formats. It covers:

- **PDF manipulation tools**: Splitter, Merger, Compressor, Encrypt/Decrypt, Rotate, Editor, Watermark, and Image Extractor.
- **Format conversion tools**: DOCX, XLSX, PPTX, ODT, CSV, TXT, plus PDF conversions to Word, Excel, PowerPoint, images, HTML, Markdown, and text.

For each tool, this guide documents supported input/output formats, configuration parameters, quality settings, processing behavior, batch capabilities, limitations, and password handling. It also explains how the frontend tool panels interact with backend routers and engines, including parameter validation and error handling.

## Project Structure for Document Tools
Document tools follow a consistent layered structure:

| Layer | Responsibility | Example files |
|---|---|---|
| Frontend panel | User interface, file selection, preview, parameter form, job polling | `frontend/tools/documents/pdf_tools/*/` JavaScript modules |
| Backend router | HTTP endpoints, request parsing, validation, job submission | `backend/tools/documents/pdf_tools/*/router.py` |
| Backend engine | Core logic, format handling, in-memory processing | `backend/tools/documents/pdf_tools/*/engine.py` |
| Shared job system | Background execution, progress updates, download delivery | `backend/job_executor.py`, `backend/jobs.py` |

```mermaid
graph TB
    UI["Frontend Tool Panel<br/>splitter.js / merger.js / compressor.js / encrypt.js / extractor.js / rotate.js / editor.js / water_mark.js"]
    Router["FastAPI Router<br/>HTTP endpoint + validation"]
    Engine["Processing Engine<br/>PyMuPDF / pikepdf / Pillow"]
    Jobs["Job Executor + Job Store<br/>thread pool + SSE progress"]
    Output["Downloaded File or Base64 Response"]

    UI --> Router
    Router --> Jobs
    Jobs --> Engine
    Engine --> Output
    Jobs --> Output
```

**Diagram sources**
- [splitter router:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [merger router:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [compressor router:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [extractor router:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [rotate router:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [editor router:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [watermark router:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)

**Section sources**
- [splitter engine:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)
- [merger engine:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)
- [compressor engine:1-200](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L200)
- [encrypt engine:1-200](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L200)
- [extractor engine:1-200](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L200)
- [rotate engine:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)
- [editor engine:1-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L144)
- [watermark engine:1-200](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L200)

## Common Processing Model
Most document tools share these patterns:

1. **Input validation**: Check file extension, content type, page count, encryption status, and parameter ranges.
2. **Preview information**: Many tools expose an `/info` endpoint returning page count and a first-page thumbnail.
3. **In-memory processing**: Engines accept raw bytes and return bytes; they avoid writing temporary files when possible.
4. **Background jobs**: Long-running operations return a job ID immediately and update progress through the shared job store.
5. **Password handling**: Encrypted PDFs may require a user password, owner password, or both depending on the operation.
6. **Output naming**: Output filenames are derived from the input filename, tool defaults, or explicit frontend-provided values.

```mermaid
flowchart TD
    Start["User selects PDF"] --> Validate["Validate file and parameters"]
    Validate --> Preview["Optional preview: page count + thumbnail"]
    Preview --> Config["Configure tool options"]
    Config --> Submit["Submit request or async job"]
    Submit --> Sync{"Synchronous?"}
    Sync -->|Yes| ProcessSync["Process immediately"]
    Sync -->|No| CreateJob["Create background job"]
    CreateJob --> Progress["Progress updates via SSE"]
    Progress --> Done["Job completed"]
    ProcessSync --> Download["Return file or base64 response"]
    Done --> Download
```

**Section sources**
- [splitter router:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [merger router:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [compressor router:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [extractor router:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [rotate router:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)

## PDF Manipulation Tools

### PDF Splitter
The Splitter extracts pages from a PDF. It supports three modes:

| Mode | Input | Output | Behavior |
|---|---|---|---|
| Range split | Single PDF | One PDF | Extracts pages from `start_page` to `end_page`. |
| Chunked split | Single PDF | ZIP archive | Splits into sequential chunks of equal size. |
| Page-per-file split | Single PDF | ZIP archive | Creates one PDF per page. |

#### Supported Formats
- **Input**: PDF.
- **Output**: PDF or ZIP archive.

#### Configuration Parameters
| Parameter | Type | Default | Description |
|---|---|---|---|
| `start_page` | Integer ≥ 1 | None | First page (1-based). |
| `end_page` | Integer ≥ 1 | None | Last page (1-based). |
| `chunk_size` | Integer ≥ 1 | Auto-detected | Pages per chunk for chunked mode. |

#### Auto Chunk Logic
The backend chooses a default chunk size based on total pages:
- ≤ 100 pages → 10 pages per chunk.
- ≤ 400 pages → 25 pages per chunk.
- > 400 pages → 50 pages per chunk.

The frontend mirrors this same logic so users see the same suggested chunk size before submitting.

#### Typical Workflow
1. Drop a multi-page PDF into the Splitter panel.
2. The backend returns the page count and a first-page thumbnail.
3. Enter a page range to extract one section, or leave it empty to auto-split into chunks.
4. Submit the job and download the resulting PDF or ZIP.

```mermaid
sequenceDiagram
    participant Client as "Splitter Frontend"
    participant Router as "Splitter Router"
    participant Engine as "Splitter Engine"
    participant Zip as "ZIP Archive"

    Client->>Router: POST /api/pdf/page-count
    Router->>Engine: Open PDF and read page_count
    Engine-->>Router: page_count
    Router-->>Client: {page_count}

    Client->>Router: POST /api/pdf/split
    alt No range provided
        Router->>Engine: split_pdf_chunked(data, chunk_size)
        Engine->>Zip: Write sequential PDF chunks
        Zip-->>Engine: ZIP bytes
        Engine-->>Router: ZIP bytes
    else Range provided
        Router->>Engine: split_pdf(data, start_page, end_page)
        Engine-->>Router: single PDF bytes
    end
    Router-->>Client: job_id
```

**Diagram sources**
- [splitter router:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [splitter engine:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)

#### Limitations
- Only processes PDFs.
- Does not support encrypted PDFs unless the router path explicitly handles passwords; current splitter endpoints do not accept a password parameter.
- Large ZIP outputs can be memory-intensive because the entire result is held in memory.

**Section sources**
- [splitter engine:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)
- [splitter router:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [splitter frontend:1-200](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L200)

### PDF Merger
The Merger combines multiple PDFs into one. It supports two merging strategies:

| Strategy | Input | Output | Behavior |
|---|---|---|---|
| Ordered merge | 2–20 PDFs | Single PDF | Concatenates files in upload order. |
| Page-range merge | 2–20 PDFs with per-file page ranges | Single PDF | Includes specified page ranges from each file. |

#### Supported Formats
- **Input**: PDF.
- **Output**: PDF.

#### Configuration Parameters
| Parameter | Type | Default | Description |
|---|---|---|---|
| `files[]` | List of UploadFile | Required | PDFs in merge order. |
| `passwords[]` | JSON list of strings | None | Per-file passwords. Empty string means no password. |
| `output_filename` | String | `merged.pdf` | Desired output filename. |

#### Batch Limits
- Minimum: 2 PDFs.
- Maximum: 20 PDFs.
- Per-file passwords must match the number of uploaded files.

#### Typical Workflow
1. Add multiple PDFs to the merge queue.
2. The frontend requests preview info for each file, including page count and thumbnail.
3. Optionally set per-file passwords for encrypted PDFs.
4. Submit the merge job and download the merged PDF.

```mermaid
sequenceDiagram
    participant Client as "Merger Frontend"
    participant Router as "Merger Router"
    participant Engine as "Merger Engine"

    Client->>Router: POST /api/pdf/merger/info
    Router->>Engine: get_pdf_info(file, password)
    Engine-->>Router: {page_count, thumbnail}
    Router-->>Client: preview info

    Client->>Router: POST /api/pdf/merger/merge
    Router->>Engine: merge_pdfs_ordered(files, passwords)
    Engine-->>Router: merged PDF bytes
    Router-->>Client: job_id
```

**Diagram sources**
- [merger router:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [merger engine:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)

#### Password Handling
- If a PDF requires a password and none is supplied, the engine raises a clear error.
- Incorrect passwords raise an error indicating authentication failure.
- The router parses the JSON-encoded password list and passes `None` for unprotected files.

**Section sources**
- [merger engine:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)
- [merger router:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [merger frontend:1-200](file://frontend/tools/documents/pdf_tools/merger/merger.js#L1-L200)

### PDF Compressor
The Compressor reduces PDF file size using two stages:

1. **Structural compression**: Always applied. Removes unused objects, compresses streams, normalizes content, and deflates images and fonts.
2. **Adaptive image re-encoding**: Applied only when a target file size is requested. JPEG quality and optional image scaling are calculated from the desired reduction ratio.

#### Supported Formats
- **Input**: PDF.
- **Output**: PDF.

#### Configuration Parameters
| Parameter | Type | Default | Description |
|---|---|---|---|
| `password` | String | None | Unlock password for encrypted PDFs. |
| `max_file_size` | Integer ≥ 1 or None | None | Target output size in bytes. None means structural-only compression. |
| `output_filename` | String | `compressed.pdf` | Desired output filename. |

#### Quality Settings
- Structural compression uses garbage collection, deflate, deflate images, deflate fonts, and clean output.
- Adaptive JPEG re-encoding maps the target ratio to a JPEG quality value and scale factor without changing image dimensions unless aggressive reduction is requested.
- CMYK images are converted to RGB for compatibility.
- Tiny images below minimum thresholds are skipped.

#### Typical Workflow
1. Drop a PDF.
2. Select a reduction preset such as 20%, 50%, 80%, or 90%.
3. Optionally provide a custom output filename.
4. Submit the compression job and download the compressed PDF.

```mermaid
flowchart TD
    Start["Compress PDF"] --> Structural["Apply structural compression"]
    Structural --> Target{"Target size requested?"}
    Target -->|No| Save["Save optimized PDF"]
    Target -->|Yes| Calculate["Calculate quality and scale from target ratio"]
    Calculate --> Reencode["Re-encode raster images as JPEG"]
    Reencode --> Save
    Save --> End["Return compressed PDF"]
```

**Diagram sources**
- [compressor engine:1-200](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L200)

#### Limitations
- Target size is approximate; structural overhead such as fonts, metadata, and text streams may prevent exact byte matching.
- Aggressive image scaling may reduce visual quality.
- Encrypted PDFs require a valid password.

**Section sources**
- [compressor engine:1-200](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L200)
- [compressor router:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [compressor frontend:1-200](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L1-L200)

### PDF Encrypt, Decrypt, and Encryption Inspection
These operations use `pikepdf` and support standard PDF encryption and ToolCEO Vault containers.

#### Supported Operations
| Operation | Input | Output | Purpose |
|---|---|---|---|
| Encrypt | PDF | Encrypted PDF | Add user and optional owner password with permission restrictions. |
| Decrypt | Encrypted PDF | Unlocked PDF | Remove password protection. |
| Check encryption | PDF | JSON metadata | Inspect encryption status, level, and permissions. |
| Vault lock | PDF | `.tceo` container | Permanently lock a PDF into a ToolCEO Vault. |
| Vault unlock | `.tceo` container | PDF | Recover and unlock a Vault file. |
| Vault check | Any file | JSON metadata | Detect whether a file is a ToolCEO Vault. |

#### Encryption Parameters
| Parameter | Type | Default | Description |
|---|---|---|---|
| `user_password` | String | Required for encrypt | User password required to open the PDF. |
| `owner_password` | String | None | Owner password; defaults to user password if omitted. |
| `encryption_level` | String | `256` | `256` uses AES-256/R=6; other values fall back to RC4/AES-128/R=4. |
| `allow_printing` | Boolean | True | Allow low/high-resolution printing. |
| `allow_copying` | Boolean | False | Allow content extraction. |
| `allow_editing` | Boolean | False | Allow modification. |
| `allow_annotations` | Boolean | False | Allow annotations. |
| `allow_forms` | Boolean | False | Allow forms. |

#### Error Codes
The encrypt router maps engine exceptions to structured error responses:
- `incorrect_password`: Wrong password.
- `invalid_file`: Not a valid PDF.
- `not_encrypted`: Attempting to decrypt a non-encrypted PDF.
- Vault-specific codes include `not_tceo_file`, `wrong_password`, and tamper-related indicators.

#### Typical Workflow
1. Drop a PDF or `.tceo` file.
2. Choose Encrypt, Decrypt, or Vault mode.
3. For encryption, set permissions and password(s).
4. For decryption or vault unlock, supply the correct password.
5. Download the resulting PDF or vault container.

```mermaid
flowchart TD
    Input["Upload PDF or .tceo"] --> Detect{"Is encrypted or vault?"}
    Detect -->|Encrypted PDF| Decrypt["Decrypt with password"]
    Detect -->|Unencrypted PDF| Encrypt["Encrypt with user/password + permissions"]
    Detect -->|.tceo Vault| VaultUnlock["Unlock vault with password"]
    Encrypt --> OutputEnc["Encrypted PDF"]
    Decrypt --> OutputDec["Unlocked PDF"]
    VaultUnlock --> OutputVault["Recovered PDF"]
```

**Diagram sources**
- [encrypt engine:1-200](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L200)
- [encrypt router:1-200](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L200)

**Section sources**
- [encrypt engine:1-200](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L200)
- [encrypt router:1-200](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L200)
- [encrypt frontend:1-200](file://frontend/tools/documents/pdf_tools/encrypt/encrypt.js#L1-L200)

### PDF Image Extractor
The Extractor finds embedded images inside a PDF and exports them as PNG files in a ZIP archive.

#### Supported Formats
- **Input**: PDF.
- **Output**: ZIP archive containing PNG images.

#### Configuration Parameters
| Parameter | Type | Default | Description |
|---|---|---|---|
| `selected_pages` | JSON array of integers | None | Extract images from specific pages. None means all pages. |
| `password` | String | None | Unlock password for encrypted PDFs. |
| `output_filename` | String | `<source>_images.zip` | Desired ZIP filename. |

#### Processing Behavior
- Validates that the file looks like a PDF.
- Rejects empty PDFs and encrypted PDFs without a password.
- Normalizes selected pages to zero-based indices and removes duplicates.
- Converts embedded images to PNG, falling back through PyMuPDF, RGB conversion, and Pillow when necessary.
- Performs basic image quality inspection for usability diagnostics.

#### Typical Workflow
1. Drop a PDF.
2. Optionally select specific pages.
3. Provide a password if the PDF is encrypted.
4. Submit the extraction job and download the ZIP of PNG images.

**Section sources**
- [extractor engine:1-200](file://backend/tools/documents/pdf_tools/extractor/engine.py#L1-L200)
- [extractor router:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [extractor frontend:1-200](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L200)

### PDF Rotate
The Rotate tool applies absolute cumulative rotation angles per page and optionally deletes pages.

#### Supported Formats
- **Input**: PDF.
- **Output**: PDF.

#### Supported Rotations
Only 0°, 90°, 180°, and 270° are valid. Angles are normalized modulo 360.

#### Configuration Parameters
| Endpoint | Parameter | Type | Description |
|---|---|---|---|
| `/api/pdf/rotate/info` | `password` | String | Unlock password. |
| `/api/rotate-pdf` | `file` | Base64 string | Original PDF payload. |
| `/api/rotate-pdf` | `rotations` | Array of integers | Absolute rotation per original page index. |
| `/api/rotate-pdf` | `deleted_pages` | Array of integers | Zero-based page indices to delete. |
| `/api/rotate-pdf` | `password` | String | Unlock password. |

#### Constraints
- Rotation count must match the page count.
- Deleting all pages is rejected.
- The synchronous rotate endpoint accepts base64 PDF data and returns base64 output.

#### Typical Workflow
1. Load a PDF through the Rotate viewer.
2. Set the rotation angle for each page.
3. Optionally remove unwanted pages.
4. Save and download the rotated PDF.

**Section sources**
- [rotate engine:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)
- [rotate router:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [rotate frontend:1-200](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L1-L200)

### PDF Editor
The Editor loads a PDF, renders editable page thumbnails, stores the original PDF in a server-side session, and exports edited pages by painting raster previews back over the original pages.

#### Supported Formats
- **Input**: PDF.
- **Output**: PDF.

#### Session-Based Loading
- The engine validates the PDF with `pikepdf`.
- Password-protected PDFs cannot be loaded into the editor.
- Each load creates a session ID mapping to the original PDF bytes.
- Pages are rendered at controlled scales to produce both thumbnails and full-page preview images.

#### Editing Export Behavior
- Edited pages are sent as base64 images.
- The backend replaces unedited pages unchanged and overlays edited page images onto the original PDF page rectangles.
- The final PDF is saved with structural cleanup and compression.

#### Typical Workflow
1. Upload a PDF.
2. Browse page thumbnails.
3. Edit one or more pages in the browser canvas.
4. Save the edited PDF.

```mermaid
sequenceDiagram
    participant Client as "Editor Frontend"
    participant Router as "Editor Router"
    participant Engine as "Editor Engine"

    Client->>Router: POST /pdf/editor/load-pages
    Router->>Engine: load_pages(raw_pdf)
    Engine-->>Router: {page_count, pages, session_id}
    Router-->>Client: page thumbnails

    Client->>Router: POST /pdf/editor/save
    Router->>Engine: save_edited_pdf(original_bytes, edits)
    Engine-->>Router: edited PDF bytes
    Router-->>Client: base64 edited PDF
```

**Diagram sources**
- [editor router:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [editor engine:1-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L144)

**Section sources**
- [editor engine:1-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L144)
- [editor router:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [editor frontend:1-200](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1-L200)

### PDF Watermark
The Watermark tool applies customizable text or signature watermarks to every page.

#### Supported Modes
| Mode | Primary Input | Output |
|---|---|---|
| Text watermark | PDF + text options | PDF with repeated text overlay. |
| Signature watermark | PDF + base64 signature image | PDF with resized, rotated signature overlay. |

#### Configuration Parameters
| Parameter | Type | Default | Description |
|---|---|---|---|
| `mode` | String | `text` | `text` or signature mode. |
| `text` | String | `CONFIDENTIAL` | Watermark text. |
| `font_family` | String | `helv` | Mapped to PyMuPDF Base-14 font names. |
| `font_size` | Float | 48.0 | Font size in points. |
| `color` | Hex string | `#FF0000` | RGB color. |
| `opacity` | Float | 0.5 | Alpha between 0 and 1. |
| `angle` | Float | -45.0 | Rotation angle. |
| `spacing` | Float | 0.0 | Letter spacing. |
| `x_pct` | Float | 50.0 | Horizontal center percentage. |
| `y_pct` | Float | 50.0 | Vertical center percentage. |
| `signature_data_url` | String | None | Base64 signature image. |
| `sign_width_pct` | Float | 34.0 | Signature width relative to page. |
| `password` | String | None | Unlock password. |
| `output_filename` | String | `watermarked.pdf` | Desired output filename. |

#### Positioning Model
- `(x_pct, y_pct)` represents the center of the watermark.
- The backend aligns PyMuPDF drawing with the frontend CSS preview model.
- Font resolution maps UI family names to PyMuPDF Base-14 short names such as `helv`, `tiro`, and `cour`.

#### Typical Workflow
1. Drop a PDF.
2. Configure text, font, color, opacity, rotation, spacing, and position.
3. Optionally upload a signature image.
4. Submit the watermark job and download the result.

**Section sources**
- [watermark engine:1-200](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L200)
- [watermark router:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)
- [watermark frontend:1-200](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L1-L200)

## Format Conversion Tools
ToolCEO organizes format converters under `backend/tools/documents/<format>_convertor/` and corresponding frontend modules under `frontend/tools/documents/<format>_convertor/`. Each converter typically has:

- A router exposing endpoints for supported input/output combinations.
- An engine implementing the actual conversion logic.
- Frontend scripts defining available targets such as PDF, HTML, Markdown, text, or other office formats.

Below is a summary of the documented converter families.

### DOCX Converter
DOCX converters handle Microsoft Word documents.

| Direction | Typical Targets | Notes |
|---|---|---|
| DOCX → PDF | PDF | Preserves layout where possible. |
| DOCX → HTML | HTML | Exposes document structure as web markup. |
| DOCX → Markdown | Markdown | Converts headings, lists, and inline formatting. |
| DOCX → Text | TXT | Plain text extraction. |
| DOCX → ODT | ODT | OpenDocument Word format. |
| DOCX → EPUB | EPUB | E-book conversion. |

**Section sources**
- [docx convertor router](file://backend/tools/documents/docx_convertor/router.py)
- [docx convertor engine](file://backend/tools/documents/docx_convertor/engine.py)
- [docx frontend](file://frontend/tools/documents/docx_convertor/docx_convertor.js)

### XLSX Converter
XLSX converters handle spreadsheet workbooks.

| Direction | Typical Targets | Notes |
|---|---|---|
| XLSX → PDF | PDF | Spreadsheet-to-PDF export. |
| XLSX → CSV | CSV | Row/column data export. |
| XLSX → HTML | HTML | Spreadsheet-as-web-table representation. |
| XLSX → JSON | JSON | Tabular data serialization. |
| XLSX → ODS | ODS | OpenDocument spreadsheet format. |
| XLSX → Text | TXT | Plain text dump. |

**Section sources**
- [xlsx convertor router](file://backend/tools/documents/xlsx_convertor/router.py)
- [xlsx convertor engine](file://backend/tools/documents/xlsx_convertor/engine.py)
- [xlsx frontend](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js)

### PPTX Converter
PPTX converters handle presentation files.

| Direction | Typical Targets | Notes |
|---|---|---|
| PPTX → PDF | PDF | Presentation-to-PDF export. |
| PPTX → HTML | HTML | Slide structure exported as HTML. |
| PPTX → Images | PNG/JPG | Slides rendered as images. |
| PPTX → ODP | ODP | OpenDocument presentation format. |
| PPTX → Text | TXT | Slide text extraction. |
| PPTX → Repair | PPTX | Attempted repair of damaged presentations. |

**Section sources**
- [pptx convertor router](file://backend/tools/documents/pptx_convertor/router.py)
- [pptx convertor engine](file://backend/tools/documents/pptx_convertor/engine.py)
- [pptx frontend](file://frontend/tools/documents/pptx_convertor/pptx_convertor.js)

### ODT Converter
ODT converters handle OpenDocument Word documents.

| Direction | Typical Targets | Notes |
|---|---|---|
| ODT → PDF | PDF | OpenDocument-to-PDF export. |
| ODT → DOCX | DOCX | Cross-word-format conversion. |
| ODT → HTML | HTML | Web-friendly markup. |
| ODT → Markdown | Markdown | Structured plain text. |
| ODT → RTF | RTF | Rich text format. |
| ODT → TXT | TXT | Plain text. |
| ODT → EPUB | EPUB | E-book conversion. |

**Section sources**
- [odt convertor router](file://backend/tools/documents/odt_convertor/router.py)
- [odt convertor engine](file://backend/tools/documents/odt_convertor/engine.py)
- [odt frontend](file://frontend/tools/documents/odt_convertor/odt_convertor.js)

### CSV Converter
CSV converters handle comma-separated values.

| Direction | Typical Targets | Notes |
|---|---|---|
| CSV → PDF | PDF | Data table export. |
| CSV → HTML | HTML | Tabular web view. |
| CSV → JSON | JSON | Structured object/array representation. |
| CSV → Markdown | Markdown | Table-style markdown. |
| CSV → SQL | SQL | Database-oriented output. |
| CSV → XML | XML | Structured data interchange. |
| CSV → TXT | TXT | Plain text. |
| CSV → XLSX | XLSX | Spreadsheet export. |

**Section sources**
- [csv convertor router](file://backend/tools/documents/csv_convertor/router.py)
- [csv convertor engine](file://backend/tools/documents/csv_convertor/engine.py)
- [csv frontend](file://frontend/tools/documents/csv_convertor/csv_convertor.js)

### TXT Converter
TXT converters handle plain text files.

| Direction | Typical Targets | Notes |
|---|---|---|
| TXT → PDF | PDF | Text-to-PDF export. |
| TXT → DOCX | DOCX | Rich word document. |
| TXT → HTML | HTML | Web-ready text. |
| TXT → Markdown | Markdown | Markdown-formatted text. |
| TXT → RTF | RTF | Rich text. |
| TXT → ODT | ODT | OpenDocument text. |
| TXT → EPUB | EPUB | E-book conversion. |

**Section sources**
- [txt convertor router](file://backend/tools/documents/txt_convertor/router.py)
- [txt convertor engine](file://backend/tools/documents/txt_convertor/engine.py)
- [txt frontend](file://frontend/tools/documents/txt_convertor/txt_convertor.js)

### PDF Converters
PDF conversion subfolders show additional transformation paths beyond editing:

| Subfolder | Purpose |
|---|---|
| `pdf_word` | PDF to Word-like formats. |
| `pdf_excel` | PDF to spreadsheet-like formats. |
| `pdf_ppt` | PDF to presentation-like formats. |
| `pdf_images` | PDF to raster images. |
| `pdf_txt` | PDF to plain text. |
| `pdf_html` | PDF to HTML. |
| `images_pdf` | Raster images to PDF. |

**Section sources**
- [pdf convertor router](file://backend/tools/documents/pdf_convertor/router.py)
- [pdf converter engine](file://backend/converters/pdf_engine.py)
- [pdf converter router](file://backend/routers/pdf_conversions.py)

## Frontend-to-Backend Relationships
Each tool panel owns its state and communicates with the backend through well-defined endpoints.

### State Ownership
Frontend modules maintain:
- Selected file references.
- Page counts.
- Tool-specific settings such as rotation angles, compression targets, watermark options, or merge queues.
- Background job IDs returned by async endpoints.

### Common Communication Flow
```mermaid
sequenceDiagram
    participant Panel as "Tool Frontend Panel"
    participant Backend as "FastAPI Router"
    participant Store as "Job Store"
    participant Engine as "Tool Engine"

    Panel->>Backend: Scan or preview request
    Backend->>Engine: Validate and inspect
    Engine-->>Backend: Metadata or thumbnail
    Backend-->>Panel: Preview response

    Panel->>Backend: Submit operation
    Backend->>Store: Create job
    Store->>Engine: Execute in thread pool
    Engine-->>Store: Progress updates
    Store-->>Panel: SSE progress events
    Store-->>Panel: Job done + download link
```

**Diagram sources**
- [splitter router:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [merger router:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [compressor router:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [extractor router:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)

### Parameter Validation
Validation occurs at multiple layers:
- **Frontend**: Range checks, required fields, and user-facing hints.
- **Router**: MIME/type checks, JSON parsing, numeric bounds, and business rules such as minimum file counts.
- **Engine**: Domain-level constraints such as page counts, rotation values, password requirements, and format validity.

### Error Propagation
- Synchronous errors are often returned as HTTP 422 with a human-readable detail message.
- Async jobs report errors through the job store rather than directly to the HTTP response.
- Some tools distinguish informational failures, such as “no embedded images,” from real errors.

**Section sources**
- [splitter frontend:1-200](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L200)
- [merger frontend:1-200](file://frontend/tools/documents/pdf_tools/merger/merger.js#L1-L200)
- [compressor frontend:1-200](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L1-L200)
- [extractor frontend:1-200](file://frontend/tools/documents/pdf_tools/extractor/extractor.js#L1-L200)
- [rotate frontend:1-200](file://frontend/tools/documents/pdf_tools/rotate/rotate.js#L1-L200)
- [editor frontend:1-200](file://frontend/tools/documents/pdf_tools/editor/editor.js#L1-L200)
- [watermark frontend:1-200](file://frontend/tools/documents/pdf_tools/water_mark/water_mark.js#L1-L200)

## Batch Processing and Performance
### Batch Capabilities
| Tool | Batch Support | Notes |
|---|---|---|
| Splitter | Single PDF per request | Can produce multiple outputs via ZIP. |
| Merger | Up to 20 PDFs per request | Supports ordered merge and per-file page ranges. |
| Compressor | Single PDF per request | Structural compression plus optional adaptive JPEG. |
| Encrypt/Decrypt | Single PDF per request | Supports permission flags and vault operations. |
| Extractor | Single PDF per request | Can extract from all or selected pages. |
| Rotate | Single PDF per request | Supports per-page rotations and deletions. |
| Editor | Single PDF per request | Session-based editing and export. |
| Watermark | Single PDF per request | Applies watermark to every page. |
| Converters | Typically single document per endpoint | Office formats support multiple output targets. |

### Memory and Performance Considerations
- Engines mostly operate in memory using `BytesIO`, which avoids disk I/O but increases RAM usage for large files.
- ZIP creation for splitter and extractor results holds all output files in memory until completion.
- Compressor’s adaptive JPEG re-encoding scans embedded images once; aggressive scaling affects performance and quality.
- Merger inserts PDFs sequentially; very large merges can be CPU and memory intensive.
- Watermark rendering draws text or images on every page, so page count directly affects runtime.
- Editor page rendering generates scaled thumbnails and full-page preview images, which can be expensive for high-resolution PDFs.

### Optimization Opportunities
- Stream large ZIP outputs instead of buffering fully in memory.
- Use streaming readers/writers for very large PDFs.
- Cache reusable thumbnails where appropriate.
- Limit maximum page counts or file sizes for interactive tools like Editor and Watermark.
- Parallelize independent operations such as per-page watermark rendering where safe.

[No sources needed since this section provides general guidance]

## Error Handling and Validation Patterns
### Common Error Categories
| Category | Example | Handling Pattern |
|---|---|---|
| Invalid file format | Non-PDF uploaded to PDF tool | HTTP 422 with descriptive detail. |
| Missing password | Encrypted PDF processed without credentials | Engine raises `ValueError`; router converts to user-friendly error. |
| Wrong password | Incorrect password supplied | Structured error code such as `incorrect_password`. |
| Out-of-range pages | Page numbers outside document bounds | Validation rejects request before processing. |
| Too few or too many files | Merge with fewer than 2 or more than 20 files | Router rejects request early. |
| Unsupported operation | Editing encrypted PDF | Engine rejects with explicit reason. |
| No usable output | Extractor finds no images | Specialized error prefix lets frontend treat it as informational. |

### Validation Examples
- Splitter enforces `start_page` and `end_page` ≥ 1 and ensures `end_page >= start_page`.
- Merger enforces 2–20 files and matches password list length.
- Compressor ignores invalid or non-positive `max_file_size` and treats it as structural-only.
- Extractor validates `.pdf` extension or `application/pdf` content type.
- Rotate validates allowed rotation angles and ensures rotation count equals page count.
- Editor rejects password-protected PDFs during page loading.

**Section sources**
- [splitter router:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [merger router:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [compressor router:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [extractor router:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [rotate router:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)
- [editor router:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)
- [encrypt router:1-200](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L200)

## Troubleshooting Guide
### Symptom: Splitting Produces Unexpected Results
- **Check page numbering**: Splitter uses 1-based inclusive ranges.
- **Check range validity**: `start_page` must be ≤ `end_page` and within the document’s page count.
- **Check auto-chunk behavior**: If no range is provided, the backend chooses a chunk size automatically.

### Symptom: Merge Fails With Too Few or Too Many Files
- Ensure at least 2 PDFs are uploaded.
- Ensure no more than 20 PDFs are uploaded.
- If per-file passwords are used, ensure the JSON list length matches the number of files.

### Symptom: Compression Does Not Reach Target Size
- Target size is approximate due to structural overhead.
- Try increasing the requested reduction percentage.
- Note that images may already be efficiently encoded.

### Symptom: Encrypt or Decrypt Returns Wrong Password
- Confirm whether the PDF requires a user password, owner password, or both.
- For decryption, the supplied password must unlock the document.
- For encryption, missing owner password defaults to the user password.

### Symptom: Extractor Finds No Images
- The PDF may contain vector graphics rather than embedded raster images.
- The PDF may have only tiny or blurry embedded images.
- The extractor marks such outcomes specially so the frontend can display an informational notification.

### Symptom: Rotate Fails
- Verify rotation angles are 0, 90, 180, or 270.
- Verify the rotation array length equals the page count.
- Ensure not all pages are deleted.

### Symptom: Editor Cannot Load PDF
- The PDF may be password-protected.
- The PDF may have no pages.
- The backend rejects encrypted PDFs for editing.

### Symptom: Watermark Looks Misaligned
- Verify `(x_pct, y_pct)` values represent the watermark center.
- Check font family mapping; unsupported names fall back to Helvetica.
- Adjust opacity, angle, and letter spacing carefully.

**Section sources**
- [splitter router:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [merger router:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [compressor engine:1-200](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L200)
- [encrypt engine:1-200](file://backend/tools/documents/pdf_tools/encrypt/engine.py#L1-L200)
- [extractor router:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)
- [rotate engine:1-134](file://backend/tools/documents/pdf_tools/rotate/engine.py#L1-L134)
- [editor engine:1-144](file://backend/tools/documents/pdf_tools/editor/engine.py#L1-L144)
- [watermark engine:1-200](file://backend/tools/documents/pdf_tools/water_mark/engine.py#L1-L200)

## Conclusion
ToolCEO’s document tools follow a consistent architecture: frontend panels collect user intent, routers validate and dispatch work, engines perform in-memory processing with PyMuPDF, pikepdf, and Pillow, and the shared job system delivers asynchronous results with progress feedback.

Key takeaways:
- PDF manipulation tools specialize in page-level operations: splitting, merging, compressing, securing, rotating, editing, watermarking, and extracting embedded images.
- Format converters bridge office and text formats, with PDF serving as both source and destination for many workflows.
- Batch processing is bounded by design: most tools process one primary document per request, though outputs can be multi-file archives.
- Password handling is important and varies by tool: some tools reject encrypted inputs, while others explicitly support user and owner passwords.
- Errors are validated at multiple layers, with async tools reporting failures through the job store rather than direct HTTP responses.