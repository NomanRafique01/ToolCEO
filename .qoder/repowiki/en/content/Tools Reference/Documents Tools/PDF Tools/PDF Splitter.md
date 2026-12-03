# PDF Splitter

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/pdf_tools/splitter/engine.py)
- [router.py](file://backend/tools/documents/pdf_tools/splitter/router.py)
- [splitter.js](file://frontend/tools/documents/pdf_tools/splitter/splitter.js)
- [splitter.css](file://frontend/tools/documents/pdf_tools/splitter/splitter.css)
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
The PDF Splitter tool lets you extract specific pages or page ranges from multi-page PDF documents and download the result as a new PDF or ZIP archive. It supports:

- Single-page extraction, such as extracting page 5.
- Range-based extraction, such as pages 3 through 7.
- Multiple page ranges by repeating split operations with different ranges.
- Batch splitting into sequential chunks when no range is provided.

The frontend shows the total page count, renders a first-page thumbnail, provides From/To inputs for page ranges, and guides users toward automatic chunked splitting. The backend exposes synchronous endpoints for page count and thumbnail generation, and an asynchronous job endpoint for actual splitting.

## Project Structure
The PDF Splitter spans two main areas:

- Backend: FastAPI router plus PyMuPDF-based engine logic under `backend/tools/documents/pdf_tools/splitter`.
- Frontend: UI state, panel rendering, file scanning, submission, progress tracking, and download handling under `frontend/tools/documents/pdf_tools/splitter`.

```mermaid
graph TB
    Client["Browser / Electron Client"] --> FEJS["Frontend splitter.js"]
    FEJS --> CSS["Frontend splitter.css"]
    FEJS --> BEPageCount["Backend /api/pdf/page-count"]
    FEJS --> BETHumb["Backend /api/pdf/thumbnail"]
    FEJS --> BESplit["Backend /api/pdf/split"]
    BESplit --> JobStore["Job store and executor"]
    JobStore --> Engine["Engine: split_pdf / split_pdf_chunked"]
    Engine --> PyMuPDF["PyMuPDF fitz"]
```

**Diagram sources**
- [splitter.js:201-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L201-L425)
- [router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)

**Section sources**
- [engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)
- [router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [splitter.js:1-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L425)
- [splitter.css:1-252](file://frontend/tools/documents/pdf_tools/splitter/splitter.css#L1-L252)

## Core Components
- **Splitter engine**: Performs all PDF splitting using PyMuPDF. It can extract a single range, create equal-sized sequential chunks, or split every page individually.
- **Splitter router**: Exposes HTTP endpoints for page count, thumbnail generation, and split jobs. It converts user input into backend calls and manages async jobs.
- **Frontend splitter module**: Handles file selection, parallel metadata fetching, visual page information, range validation, job submission, SSE progress updates, and final download display.
- **Splitter styles**: Provides the split info panel, page range inputs, auto-split hint, and first-page thumbnail container.

**Section sources**
- [engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)
- [router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [splitter.js:1-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L425)
- [splitter.css:1-252](file://frontend/tools/documents/pdf_tools/splitter/splitter.css#L1-L252)

## Architecture Overview
The PDF Splitter uses a simple client-server model:

1. The user selects a PDF in the Split tool.
2. The frontend requests page count and a first-page thumbnail in parallel.
3. If the backend responds, the frontend displays the page count, thumbnail, and split panel.
4. The user enters a From/To range or leaves it blank for automatic chunking.
5. The frontend submits a split job to `/api/pdf/split`.
6. The backend returns a job ID immediately and processes the request asynchronously.
7. The frontend subscribes to server-sent events for progress and completion.
8. On success, the frontend shows a download link with the generated filename.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend splitter.js"
    participant BE as "Backend router.py"
    participant Job as "Job store / executor"
    participant Eng as "Engine engine.py"

    User->>FE: "Select PDF"
    FE->>BE: "POST /api/pdf/page-count"
    FE->>BE: "POST /api/pdf/thumbnail"
    BE-->>FE: "Page count + thumbnail"
    FE->>User: "Show page count, thumbnail, range inputs"
    User->>FE: "Enter range or submit auto-split"
    FE->>BE: "POST /api/pdf/split"
    BE-->>FE: "202 Accepted with job_id"
    FE->>BE: "GET /api/progress/{job_id} (SSE)"
    BE->>Job: "Submit background task"
    Job->>Eng: "Run split function"
    Eng-->>Job: "Result bytes"
    Job-->>FE: "Progress events and completion"
    FE-->>User: "Show download link"
```

**Diagram sources**
- [splitter.js:201-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L201-L425)
- [router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)

## Detailed Component Analysis

### Backend Splitting Engine
The engine implements three public splitting functions and one helper for default chunk sizing:

| Function | Purpose | Input | Output | Notes |
|---|---|---|---|---|
| `split_pdf` | Extract a single page range into one PDF | Raw PDF bytes, start page, end page | New PDF bytes | Uses 1-based inclusive page numbers; internally converted to 0-based indices |
| `split_pdf_chunked` | Split into sequential chunks | Raw PDF bytes, chunk size | ZIP archive bytes | Labels are like `pdfN_start-end.pdf`; final chunk may be smaller |
| `split_pdf_to_zip` | Split every page into its own PDF inside a ZIP | Raw PDF bytes | ZIP archive bytes | Labels are like `page_001.pdf`, `page_002.pdf`, etc. |
| `_auto_chunk_size` | Choose a sensible default chunk size | Total page count | Integer chunk size | Returns 10 for up to 100 pages, 25 for up to 400, otherwise 50 |

The engine opens PDFs from raw bytes, inserts page ranges using PyMuPDF, serializes results into memory buffers, and closes documents after use. Chunked and per-page outputs are written directly into an in-memory ZIP stream.

```mermaid
flowchart TD
    Start(["Engine entry"]) --> Open["Open source PDF from bytes"]
    Open --> Mode{"Operation mode"}
    Mode -->|Range split| Range["Compute 0-based start and end"]
    Mode -->|Chunked split| ChunkLoop["Iterate chunks of fixed size"]
    Mode -->|Per-page split| PageLoop["Iterate each page"]
    Range --> InsertRange["Insert selected pages into output document"]
    ChunkLoop --> InsertChunk["Insert chunk pages into temporary document"]
    PageLoop --> InsertPage["Insert single page into temporary document"]
    InsertRange --> Serialize["Serialize to bytes"]
    InsertChunk --> Serialize
    InsertPage --> Serialize
    Serialize --> ZipOrPdf{"Single PDF or ZIP?"}
    ZipOrPdf -->|Single PDF| ReturnPdf["Return PDF bytes"]
    ZipOrPdf -->|ZIP| ReturnZip["Write entries into ZIP buffer"]
    ReturnZip --> End(["Return ZIP bytes"])
    ReturnPdf --> End
```

**Diagram sources**
- [engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)

**Section sources**
- [engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)

### Backend Router and API
The router defines three endpoints:

| Endpoint | Method | Parameters | Behavior | Response |
|---|---|---|---|---|
| `/api/pdf/page-count` | POST | `file` | Reads the uploaded PDF and returns its page count without processing | JSON object with `page_count` |
| `/api/pdf/thumbnail` | POST | `file` | Renders the first page at 3× scale and returns a base64 JPEG data URI | JSON object with `thumbnail` |
| `/api/pdf/split` | POST | `file`, optional `start_page`, optional `end_page`, optional `chunk_size` | Creates a background job; if no range is given, splits into chunks; if range is given, extracts that range | JSON object with `job_id`, status 202 |

Key routing rules:

- `start_page` and `end_page` must be integers greater than or equal to 1.
- If both are missing, the router reads the page count, computes an effective chunk size, and submits `split_pdf_chunked`.
- If either is present, the router enforces `end_page >= start_page` and submits `split_pdf`.
- Background execution uses a shared job executor. Progress is emitted through a job store abstraction.
- Errors during job execution are captured and exposed via job state rather than immediate HTTP errors.

```mermaid
flowchart TD
    Request["POST /api/pdf/split"] --> ReadFile["Read uploaded file"]
    ReadFile --> HasRange{"start_page or end_page provided?"}
    HasRange -->|No| ReadPages["Open PDF to read total page count"]
    ReadPages --> ComputeChunk["Choose effective chunk size"]
    ComputeChunk --> SubmitChunk["Submit split_pdf_chunked job"]
    HasRange -->|Yes| ValidateRange{"end_page >= start_page?"}
    ValidateRange -->|No| Error422["HTTP 422 error"]
    ValidateRange -->|Yes| SubmitRange["Submit split_pdf job"]
    SubmitChunk --> Accept202["Return job_id with 202"]
    SubmitRange --> Accept202
    Error422 --> End(["End"])
    Accept202 --> End
```

**Diagram sources**
- [router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)

**Section sources**
- [router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)

### Frontend Interface and Interaction Model
The frontend module owns:

- File picking for the Split tool.
- Parallel backend calls for page count and thumbnail.
- Offline fallback page detection if the backend is unavailable.
- Rendering of a split info panel with:
  - Total page badge.
  - Change-file button.
  - From and To number inputs.
  - Optional auto-split hint showing suggested chunk size and part count.
  - Split PDF button.
- Validation of numeric page ranges before submission.
- Submission of multipart form data containing the file, optional start/end pages, and optional chunk size.
- Background job registration, SSE subscription, progress updates, and download presentation.

#### Visual Page Grid Navigation
The current implementation does not render a full interactive grid where each page can be clicked individually. Instead, it presents:

- A first-page thumbnail preview.
- Numeric From/To inputs bounded by the detected total page count.
- An auto-split hint that suggests chunk size and expected number of parts.

This design favors simplicity and performance over a clickable page grid. Users select ranges by typing numbers rather than clicking individual thumbnails.

#### Range Input Syntax
The supported syntax is straightforward:

- Leave both fields empty to trigger automatic chunked splitting.
- Enter only a From value to extract from that page to the last page.
- Enter only a To value to extract from page 1 to that page.
- Enter both values to extract an inclusive range.
- Invalid combinations such as a larger From than To produce a visible inline error message.

There is no support for comma-separated lists or multiple disjoint ranges in a single operation. To obtain multiple disjoint ranges, run the Split operation separately for each desired range.

#### Batch Selection Options
Batch behavior is controlled by leaving the range fields empty. In that case:

- The frontend sends an auto-detected chunk size derived from the total page count.
- The backend chooses the same default chunk sizes as the engine:
  - Up to 100 pages: 10 pages per chunk.
  - Up to 400 pages: 25 pages per chunk.
  - More than 400 pages: 50 pages per chunk.
- The result is a ZIP archive containing sequentially numbered chunks.

```mermaid
flowchart TD
    Pick["User picks PDF"] --> Scan["Fetch page count and thumbnail"]
    Scan --> Panel["Show split info panel"]
    Panel --> Inputs["User fills From and To"]
    Inputs --> EmptyCheck{"Both empty?"}
    EmptyCheck -->|Yes| Auto["Use auto chunk size"]
    EmptyCheck -->|No| Validate["Validate 1 <= From <= To <= totalPages"]
    Validate --> Valid{"Valid range?"}
    Valid -->|No| ShowError["Show inline range error"]
    Valid -->|Yes| SubmitRange["Submit range split"]
    Auto --> SubmitChunk["Submit chunked split"]
    SubmitRange --> Job["Background job"]
    SubmitChunk --> Job
    ShowError --> Inputs
```

**Diagram sources**
- [splitter.js:1-200](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L200)
- [splitter.js:201-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L201-L425)

**Section sources**
- [splitter.js:1-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L425)
- [splitter.css:1-252](file://frontend/tools/documents/pdf_tools/splitter/splitter.css#L1-L252)

### Processing Parameters and Output Naming
| Parameter | Type | Required | Description | Default or Behavior |
|---|---|---:|---|---|
| `file` | Upload file | Yes | Source PDF | None |
| `start_page` | Integer ≥ 1 | No | First page to include | Defaults to 1 when only `end_page` is provided |
| `end_page` | Integer ≥ 1 | No | Last page to include | Defaults to a large sentinel when only `start_page` is provided |
| `chunk_size` | Integer ≥ 1 | No | Number of pages per chunk for batch splitting | Computed automatically when omitted |

Output naming conventions:

- Range split: `split_{start}-{end}.pdf`
- Chunked split: ZIP named `split_pdfs.zip`, containing files such as `pdfN_start-end.pdf`
- Per-page split helper: ZIP containing `page_NNN.pdf` entries, though this path is not used by the current split route

The frontend composes the final displayed filename using the original PDF base name and the backend-provided filename when available.

**Section sources**
- [router.py:70-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L70-L132)
- [engine.py:37-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L37-L112)
- [splitter.js:201-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L201-L425)

### Practical Use Cases

#### Extracting a Single Chapter from a Report
For a 50-page report where chapter 2 begins on page 11 and ends on page 20:

1. Select the report PDF in the Split tool.
2. Enter From = 11 and To = 20.
3. Click Split PDF.
4. Download the resulting `split_11-20.pdf`.

This uses the range-split backend path and produces a single PDF containing exactly the requested pages.

#### Extracting Executive Summaries from Large Documents
If the executive summary is typically at the beginning of a long document, such as pages 1 through 3:

1. Enter From = 1 and To = 3.
2. Submit the split.
3. Download the extracted summary PDF.

If the summary appears later, adjust the range accordingly. For repeated summaries across chapters, repeat the operation with each relevant range.

#### Creating Selective Page Collections
To assemble a collection from non-contiguous sections:

1. Run the first split for pages 1 through 5.
2. Run another split for pages 12 through 18.
3. Run another split for page 42.
4. Merge the resulting PDFs using the application’s merger tool if needed.

The Split tool itself does not accept disjoint ranges in one request; it handles contiguous ranges and automatic sequential chunks.

#### Automatic Chunking for Entire Document Review
If you want to review the whole document but prefer smaller files:

1. Leave From and To empty.
2. Observe the auto-split hint, which shows the suggested chunk size and number of parts.
3. Click Split PDF.
4. Download the ZIP containing sequential chunk PDFs.

**Section sources**
- [engine.py:37-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L37-L112)
- [router.py:70-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L70-L132)
- [splitter.js:1-200](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L200)

## Dependency Analysis
The PDF Splitter depends on several internal modules and external libraries:

```mermaid
graph LR
    FE["Frontend splitter.js"] --> SharedProgress["Shared progress utilities"]
    FE --> ToolState["Tool state helpers"]
    FE --> PDFRenderer["Offline PDF info helper"]
    FE --> Backend["FastAPI backend endpoints"]
    Backend --> Router["Splitter router"]
    Router --> Jobs["Job store and executor"]
    Router --> Engine["Splitter engine"]
    Engine --> PyMuPDF["PyMuPDF fitz"]
```

**Diagram sources**
- [splitter.js:1-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L425)
- [router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)

Coupling and cohesion observations:

- The engine is cohesive: all splitting logic lives in one module.
- The router isolates HTTP concerns and delegates heavy work to the engine and job system.
- The frontend mirrors the backend’s default chunking strategy so the UI hint stays consistent with server behavior.
- There is no direct coupling between the frontend and PyMuPDF; communication occurs through REST and SSE.

Potential circular dependencies are avoided by dynamically importing shared modules only when needed, especially around dropzone and tool state updates.

**Section sources**
- [splitter.js:1-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L1-L425)
- [router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [engine.py:1-112](file://backend/tools/documents/pdf_tools/splitter/engine.py#L1-L112)

## Performance Considerations
The current implementation prioritizes correctness and simplicity over streaming optimization:

- **In-memory processing**: The engine opens the entire PDF from raw bytes, creates intermediate documents, serializes them into `BytesIO` buffers, and writes ZIP entries into memory. This means memory usage grows with the size of the processed content.
- **Chunked splitting**: The chunked path avoids creating one huge output PDF, but still holds the source document and multiple intermediate chunks in memory while building the ZIP.
- **Default chunk sizing**: Smaller chunks reduce individual file sizes and make navigation easier, but increase ZIP overhead and the number of intermediate document operations.
- **Thumbnail rendering**: The thumbnail endpoint renders the first page at 3× resolution. This improves visual quality but adds CPU and memory cost during initial file scan.
- **Large PDFs**: For very large PDFs, consider:
  - Using explicit ranges instead of full-document chunking.
  - Reducing `chunk_size` manually when the interface suggests too many pages per chunk.
  - Avoiding simultaneous large operations if system memory is constrained.
- **Password-protected PDFs**: The current code does not expose a password parameter. Opening a password-protected PDF through PyMuPDF will raise an exception, which is caught by the job error handler and surfaced as a job error. Users should unlock or decrypt the source PDF before using the Split tool.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Errors and Resolutions

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Inline range error appears under the From/To inputs | Invalid range, such as From greater than To, or values outside 1 through total pages | Enter valid 1-based page numbers within the detected page count |
| Server returns a validation error stating end page must be greater than or equal to start page | Submitted `end_page < start_page` | Swap or adjust the values so the end page is not earlier than the start page |
| Upload fails with a server error message | Backend returned a non-OK response, often due to invalid input or processing failure | Check the error detail and retry with corrected parameters |
| SSE connection error indicates lost connection to backend | Backend is not running or the SSE endpoint is unreachable | Ensure the backend server is started and reachable at the configured address |
| Page count cannot be determined | Backend could not read the PDF or offline fallback also failed | Verify the file is a valid PDF and try again; check browser console for offline parsing errors |
| Thumbnail is missing or falls back to a generic icon | Backend thumbnail rendering failed or network call failed | The split operation may still work; the thumbnail is only a preview |
| Password-protected PDF cannot be processed | Source PDF requires a password | Unlock the PDF externally before uploading |
| Progress stops near completion | Job completed but download event was not handled correctly | Refresh the interface and check the download area; verify the job finished successfully |

### Error Handling Flow
```mermaid
flowchart TD
    Submit["Submit split request"] --> HTTPRes{"HTTP OK?"}
    HTTPRes -->|No| ShowUploadError["Show upload error"]
    HTTPRes -->|Yes| Subscribe["Subscribe to SSE progress"]
    Subscribe --> Event{"Event state"}
    Event -->|running/pending| UpdateProgress["Update progress bar"]
    Event -->|done| ShowDownload["Show download link"]
    Event -->|error| ShowJobError["Show job error message"]
    ShowUploadError --> Reset["Reset submitting state"]
    ShowJobError --> Reset
    ShowDownload --> Complete(["Complete"])
```

**Diagram sources**
- [splitter.js:201-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L201-L425)
- [router.py:41-68](file://backend/tools/documents/pdf_tools/splitter/router.py#L41-L68)

**Section sources**
- [splitter.js:201-425](file://frontend/tools/documents/pdf_tools/splitter/splitter.js#L201-L425)
- [router.py:41-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L41-L132)

## Conclusion
The PDF Splitter provides a focused workflow for extracting page ranges and generating chunked PDF collections. Its strengths are clarity, predictable naming, and progressive feedback through progress bars and server-sent events. Its limitations include:

- No native support for multiple disjoint ranges in one request.
- No interactive clickable page grid for selecting arbitrary pages.
- In-memory processing that may stress resources on very large PDFs.
- No built-in handling for password-protected PDFs.

For most practical needs, users should combine multiple range splits for disjoint sections and rely on automatic chunking for broad document review. When working with very large or sensitive PDFs, pre-process the files to remove passwords and limit operations to the smallest necessary page ranges.