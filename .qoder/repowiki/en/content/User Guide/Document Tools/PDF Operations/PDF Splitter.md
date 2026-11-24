# PDF Splitter

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/pdf_tools/splitter/engine.py)
- [router.py](file://backend/tools/documents/pdf_tools/splitter/router.py)
- [splitter.js](file://frontend/tools/documents/pdf_tools/splitter/splitter.js)
- [splitter.css](file://frontend/tools/documents/pdf_tools/splitter/splitter.css)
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

## Introduction
The ToolCEO PDF Splitter tool lets you split a single PDF into smaller files. You can:
- Extract a page range into one new PDF.
- Split the entire document into sequential chunks of a fixed number of pages.
- Split every page into its own PDF file.

The tool runs locally inside ToolCEO, uses PyMuPDF for page extraction, and returns either a single PDF or a ZIP archive through a FastAPI backend. The Electron frontend shows a thumbnail preview, a manual page-range input panel, and an auto-split hint that suggests a chunk size based on the total page count.

## Project Structure
The PDF Splitter is implemented as a small, focused feature split between the frontend and backend:

```mermaid
graph TB
  subgraph "Frontend"
    UI["Splitter UI<br/>splitter.js + splitter.css"]
    Dropzone["Drop zone and progress helpers"]
  end

  subgraph "Backend"
    Router["FastAPI router<br/>/api/pdf/*"]
    Engine["Splitting engine<br/>PyMuPDF operations"]
    JobQueue["Background job executor"]
  end

  UI --> Router
  Router --> Engine
  Router --> JobQueue
```

**Diagram sources**
- [splitter.js:1-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L425)
- [splitter.css:1-252](file://frontend/tools/documents/pdf_tools/splitter/splitter.css#L1-L252)
- [router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)

**Section sources**
- [README.md:1-200](file://README.md#L1-L200)
- [splitter.js:1-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L425)
- [splitter.css:1-252](file://frontend/tools/documents/pdf_tools/splitter/splitter.css#L1-L252)
- [router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)

## Core Components
| Component | Responsibility | Key Behavior |
|---|---|---|
| Frontend splitter module | File validation, thumbnail preview, page-range UI, submission, SSE progress, download prompt | Validates `.pdf` files, calls `/api/pdf/page-count`, renders first-page thumbnail, submits range or auto-chunk split, listens to SSE events, triggers download with generated filename. |
| Backend splitter router | HTTP endpoints and job submission | Provides page count, first-page thumbnail, and async split; validates `start_page`/`end_page`; chooses chunk mode when no range is provided. |
| Backend splitter engine | PDF splitting logic | Opens PDFs from bytes, extracts ranges, creates equal-size chunks, or splits every page into individual PDFs; serializes output back to bytes. |
| Styling module | Visual appearance | Styles the split info panel, page inputs, split button, auto-hint banner, and the PDF thumbnail preview inside the drop zone. |

**Section sources**
- [splitter.js:1-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L425)
- [splitter.css:1-252](file://frontend/tools/documents/pdf_tools/splitter/splitter.css#L1-L252)
- [router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)

## Architecture Overview
The PDF Splitter follows a client–server workflow where the frontend handles user interaction and the backend performs PDF processing in background jobs.

```mermaid
sequenceDiagram
  participant User as "User"
  participant UI as "Splitter UI"
  participant Router as "FastAPI /api/pdf"
  participant Engine as "Splitter Engine"
  participant Jobs as "Job Executor"

  User->>UI: "Drop or select PDF"
  UI->>Router: "POST /api/pdf/page-count"
  Router-->>UI: "{page_count}"
  UI->>Router: "POST /api/pdf/thumbnail"
  Router-->>UI: "{thumbnail data URI}"
  User->>UI: "Enter page range or accept auto-split"
  UI->>Router: "POST /api/pdf/split"
  Router->>Jobs: "Submit background job"
  Router-->>UI: "{job_id} (202)"
  UI->>Router: "GET /api/progress/{job_id} (SSE)"
  loop Progress updates
    Router-->>UI: "{state, progress}"
  end
  alt Range split
    Jobs->>Engine: "split_pdf(start, end)"
    Engine-->>Jobs: "bytes"
  else Chunked split
    Jobs->>Engine: "split_pdf_chunked(chunk_size)"
    Engine-->>Jobs: "ZIP bytes"
  end
  Jobs-->>UI: "{state=done, filename}"
  UI-->>User: "Download result"
```

**Diagram sources**
- [splitter.js:201-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L201-L425)
- [router.py:67-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L67-L132)
- [engine.py:33-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L33-L112)

## Detailed Component Analysis

### Frontend Splitter Module
The frontend module owns the complete user experience for splitting PDFs.

#### Input Validation and Preview
- Accepts only PDF files by extension or MIME type.
- Shows a scanning state while requesting metadata.
- Calls two parallel backend endpoints:
  - Page count endpoint.
  - First-page thumbnail endpoint.
- Falls back to offline PDF inspection if the backend is unavailable.
- Stores the selected file, page count, and base filename without extension.

#### User Interface
- Renders a split info panel containing:
  - Total page badge.
  - Manual “From” and “To” page inputs.
  - A Split PDF button.
  - An auto-split hint showing suggested chunk size and number of parts.
- Hides the auto-split hint when the user enters any range value.
- Validates the range before submission:
  - Lower bound must be at least 1.
  - Upper bound must not exceed the detected page count.
  - Start must not be greater than end.
- Displays a temporary inline error message for invalid ranges.

#### Submission and Progress Handling
- If a range is provided, it sends `start_page` and `end_page`.
- If no range is provided, it computes the same auto chunk size used by the backend and sends `chunk_size`.
- Submits the request to `/api/pdf/split`.
- Immediately registers a background job so progress appears even if the user switches tools.
- Connects to Server-Sent Events using `EventSource`.
- Updates the UI progress bar during processing.
- On success, hides the split panel, constructs the final download filename, and prompts the user to save the result.
- On error, shows an error message and restores the panel’s interactive state.

```mermaid
flowchart TD
  Start(["File picked"]) --> Validate["Validate PDF file"]
  Validate --> FetchMeta["Fetch page count and thumbnail"]
  FetchMeta --> MetaOK{"Metadata available?"}
  MetaOK -->|No| OfflineFallback["Use offline PDF inspection"]
  MetaOK -->|Yes| ShowPanel["Show split info panel"]
  OfflineFallback --> ShowPanel
  ShowPanel --> UserAction{"User action"}
  UserAction -->|Change file| Reset["Reset drop zone and state"]
  UserAction -->|Split| ValidateRange["Validate range if provided"]
  ValidateRange --> RangeOK{"Range valid?"}
  RangeOK -->|No| FlashError["Flash range error"]
  RangeOK -->|Yes| Submit["Submit POST /api/pdf/split"]
  Submit --> SSE["Subscribe to SSE progress"]
  SSE --> Done{"Server done?"}
  Done -->|No| UpdateProgress["Update progress bar"]
  UpdateProgress --> SSE
  Done -->|Yes| Download["Prompt download with generated filename"]
  FlashError --> ShowPanel
  Reset --> Start
```

**Diagram sources**
- [splitter.js:1-200](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L200)
- [splitter.js:201-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L201-L425)

**Section sources**
- [splitter.js:1-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L425)
- [splitter.css:1-252](file://frontend/tools/documents/pdf_tools/splitter/splitter.css#L1-L252)

### Backend Router
The FastAPI router exposes three synchronous endpoints and one asynchronous split operation.

| Endpoint | Method | Purpose | Request | Response |
|---|---:|---|---|---|
| Page count | `POST /api/pdf/page-count` | Return the number of pages without processing the document. | `UploadFile: file` | JSON object with `page_count`. |
| Thumbnail | `POST /api/pdf/thumbnail` | Render the first page as a base64 JPEG data URI. | `UploadFile: file` | JSON object with `thumbnail`. |
| Split | `POST /api/pdf/split` | Split a PDF by range or by automatic chunking. | `UploadFile: file`, optional `start_page`, `end_page`, `chunk_size` | JSON object with `job_id` (HTTP 202). |

Key routing behavior:
- No range supplied: open the PDF to read page count, then submit a chunked ZIP job.
- Range supplied: validate that `end_page >= start_page`, then submit a single-PDF range extraction job.
- Background jobs update progress through the shared job store and return results via SSE.

```mermaid
flowchart TD
  SplitRequest["POST /api/pdf/split"] --> HasRange{"start_page and end_page provided?"}
  HasRange -->|No| ReadPages["Open PDF and read page count"]
  ReadPages --> ChooseChunk["Choose effective chunk size"]
  ChooseChunk --> SubmitChunk["Submit chunked ZIP job"]
  HasRange -->|Yes| ValidateRange["Validate end_page >= start_page"]
  ValidateRange --> RangeOK{"Valid?"}
  RangeOK -->|No| Error["Return 422 error"]
  RangeOK -->|Yes| SubmitRange["Submit range split job"]
  SubmitChunk --> Accepted["Return {job_id}"]
  SubmitRange --> Accepted
```

**Diagram sources**
- [router.py:67-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L67-L132)

**Section sources**
- [router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)

### Backend Splitter Engine
The engine contains the core PDF manipulation functions using PyMuPDF.

| Function | Input | Output | Behavior |
|---|---|---|---|
| `_open_bytes(data)` | Raw PDF bytes | PyMuPDF document | Opens a PDF from memory. |
| `_to_bytes(doc)` | PyMuPDF document | Bytes | Serializes and closes the document. |
| `_auto_chunk_size(total_pages)` | Integer page count | Integer chunk size | Returns 10, 25, or 50 depending on document size. |
| `split_pdf(data, start_page, end_page)` | PDF bytes and inclusive 1-based page range | PDF bytes | Extracts the specified range into a new PDF. |
| `split_pdf_chunked(data, chunk_size)` | PDF bytes and chunk size | ZIP bytes | Writes sequential chunks named like `pdfN_start-end.pdf`. |
| `split_pdf_to_zip(data)` | PDF bytes | ZIP bytes | Writes each page as `page_NNN.pdf`. |

Important implementation details:
- Page indices are converted from 1-based user-facing values to 0-based internal indices.
- Out-of-bounds values are clamped safely: start becomes at least page 1, end is capped at the last page.
- ZIP outputs use deflate compression.
- The chunked naming pattern uses a sequential part number followed by the inclusive page range.

```mermaid
flowchart TD
  Start(["Engine entry"]) --> Mode{"Splitting mode"}
  Mode -->|Range| RangeOp["Extract [start, end] into one PDF"]
  Mode -->|Chunked| ChunkLoop["Iterate pages in chunks"]
  Mode -->|Every page| PageLoop["Iterate every page"]
  RangeOp --> Serialize["Serialize to bytes"]
  ChunkLoop --> WriteZip["Write chunk ZIP entries"]
  PageLoop --> WriteZip
  WriteZip --> End(["Result bytes"])
  Serialize --> End
```

**Diagram sources**
- [engine.py:33-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L33-L112)

**Section sources**
- [engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)

### User Interface and Naming Conventions
#### UI Layout
- A slide-in split info panel appears below the drop zone once the page count is known.
- The panel includes:
  - A page-count badge.
  - A “Change file” button.
  - Optional “From” and “To” numeric inputs.
  - A Split PDF button.
  - An auto-split hint banner showing default chunk size and expected number of parts.
- When a PDF is loaded, a thumbnail preview replaces the default drop-zone icon.
- A remove button clears the selected file and resets the drop zone.

#### Output File Naming
| Operation | Client-side download name | Backend content name | Notes |
|---|---|---|---|
| Range split | `<original-base>_split_<start>-<end>.pdf` | `split_<start>-<end>.pdf` | Single PDF containing the requested pages. |
| Auto chunked split | `<original-base>_split_pdfs.zip` | `split_pdfs.zip` | ZIP containing multiple PDF chunks. |
| Per-page split | Not directly exposed by the current UI | `page_NNN.pdf` | Available in the engine but not triggered by the current frontend flow. |

The frontend constructs the visible download filename by combining the original PDF’s base name with the backend-provided filename. For example, if the uploaded file is `Report.pdf`, the ZIP may appear as `Report_split_pdfs.zip`.

**Section sources**
- [splitter.js:1-200](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L200)
- [splitter.js:201-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L201-L425)
- [splitter.css:1-252](file://frontend/tools/documents/pdf_tools/splitter/splitter.css#L1-L252)
- [engine.py:55-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L55-L112)
- [router.py:96-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L96-L132)

## Dependency Analysis
The PDF Splitter has clear layering and minimal coupling:

```mermaid
graph LR
  JS["splitter.js"] --> CSS["splitter.css"]
  JS --> API["FastAPI router"]
  API --> ENGINE["Splitter engine"]
  API --> JOBS["Job executor and job store"]
  ENGINE --> PYMUPDF["PyMuPDF fitz"]
```

- The frontend depends on shared progress helpers, tool state helpers, and the local backend URL.
- The router imports engine functions and job utilities.
- The engine depends only on standard libraries and PyMuPDF.
- There is no direct frontend-to-engine coupling; all PDF work goes through HTTP/SSE.

**Diagram sources**
- [splitter.js:1-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L425)
- [splitter.css:1-252](file://frontend/tools/documents/pdf_tools/splitter/splitter.css#L1-L252)
- [router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)

**Section sources**
- [splitter.js:1-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L425)
- [router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)

## Performance Considerations
- Processing location: All splitting runs locally on your machine. ToolCEO does not upload documents to external servers.
- Memory model: The engine opens PDFs from raw bytes and serializes output back to bytes. Large documents therefore consume RAM proportional to the input and intermediate PDF representations.
- Chunk sizing strategy:
  - Documents with up to 100 pages default to chunks of 10 pages.
  - Documents with up to 400 pages default to chunks of 25 pages.
  - Larger documents default to chunks of 50 pages.
- ZIP compression: Chunked and per-page outputs are written into a ZIP archive using deflate compression.
- Background execution: Splitting is submitted as a background job, so the UI remains responsive while processing.
- Recommended practices for large PDFs:
  - Prefer chunked splitting over per-page splitting when you need many small files, because per-page splitting creates many separate PDF objects and ZIP entries.
  - Use explicit page ranges when you only need a subset of a large document.
  - Avoid repeatedly resplitting already extracted pages.
  - Close downloaded archives promptly and avoid keeping many large temporary files open simultaneously.

[No sources needed since this section provides general guidance grounded in the documented behavior]

## Troubleshooting Guide

### Common Issues and Resolutions

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Invalid file format warning | The selected file is not a PDF. | Select a file with a `.pdf` extension or MIME type `application/pdf`. |
| Backend could not read PDF | Corrupted header, unsupported encryption, or malformed structure. | Open the PDF in another viewer, repair it, or re-export it. |
| Could not render thumbnail | First-page rendering failed. | The tool still works; rely on the offline page count fallback. |
| `end_page must be >= start_page` | Range validation failed on the server. | Ensure the starting page is less than or equal to the ending page. |
| Empty or unexpected output | Page range was out of bounds or clamped. | Check the actual page count and use valid 1-based page numbers. |
| Lost connection to backend | The local FastAPI service stopped or became unreachable. | Restart ToolCEO or ensure the backend process is running. |
| Very slow splitting | Large PDF or many small output files. | Use explicit page ranges or larger chunk sizes; avoid per-page splitting when unnecessary. |
| Encoding problems in text-heavy scanned PDFs | Scanned images are treated as pages, not searchable text. | OCR-capable tools are separate from splitting; splitting preserves the existing page content. |

### Error Sources in the Code
- Frontend file validation rejects non-PDF files before any network call.
- Frontend range validation prevents invalid ranges from being submitted.
- Backend page count and thumbnail endpoints raise HTTP 422 errors when PyMuPDF cannot read or render the document.
- Backend split validation rejects requests where `end_page < start_page`.
- Background jobs capture exceptions and expose them through SSE as an error state.

**Section sources**
- [splitter.js:201-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L201-L425)
- [router.py:67-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L67-L132)
- [engine.py:33-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L33-L112)

## Conclusion
The ToolCEO PDF Splitter provides a straightforward, local-first workflow for dividing PDFs:
- Use manual page ranges to extract specific sections.
- Use auto-chunked splitting to divide long documents into manageable parts.
- Rely on the built-in page count and thumbnail preview to understand the document before splitting.
- Save the resulting PDF or ZIP file, whose names reflect the original document and the split operation.

For best results with large documents, choose appropriate chunk sizes, prefer explicit ranges when possible, and keep expectations aligned with the backend’s safe page-bound handling and background job architecture.

[No sources needed since this section summarizes without analyzing specific files]