# PDF Merger

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/pdf_tools/merger/engine.py)
- [router.py](file://backend/tools/documents/pdf_tools/merger/router.py)
- [merger.js](file://frontend/tools/documents/pdf_tools/merger/merger.js)
- [pdf_tools.py](file://backend/routers/pdf_tools.py)
- [job_executor.py](file://backend/job_executor.py)
- [jobs.py](file://backend/jobs.py)
- [sse_progress.py](file://backend/routers/sse_progress.py)
- [dropzone.js](file://frontend/scripts/dropzone.js)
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
This document explains ToolCEO’s PDF Merger tool: how it combines multiple PDF files into one ordered document, how the user interface works, and how the backend processes merges safely and asynchronously. It also clarifies what is currently supported by the implementation and what features are available but not yet exposed through the UI.

The current implementation focuses on full-document merging with a customizable output filename. It does not expose per-file page range selection in the UI; however, the backend engine contains logic for merging specific page ranges that can be used programmatically.

## Project Structure
The PDF Merger spans both frontend and backend:

| Layer | Responsibility | Key Files |
|---|---|---|
| Frontend UI | File selection, thumbnail preview, drag-to-reorder queue, merge submission | `merger.js`, `dropzone.js` |
| Backend Router | HTTP endpoints for preview and async merge jobs | `router.py` |
| Backend Engine | Pure PyMuPDF merging logic operating on raw bytes | `engine.py` |
| Job System | Thread-pool execution, progress tracking, SSE streaming | `job_executor.py`, `jobs.py`, `sse_progress.py` |
| Legacy PDF Tools Router | Older generic `/api/pdf/merge` endpoint (not the main merger flow) | `pdf_tools.py` |

```mermaid
graph TB
    User["User"]
    FE_Merger["Frontend Merger UI<br/>merger.js"]
    Dropzone["Dropzone Integration<br/>dropzone.js"]
    API_Info["GET /api/pdf/merger/info"]
    API_Merge["POST /api/pdf/merger/merge"]
    SSE_Progress["SSE Progress Stream<br/>/api/progress/{id}"]
    Download["Download Result<br/>/api/download/{id}"]
    Router["Merger Router<br/>router.py"]
    Engine["Merger Engine<br/>engine.py"]
    Jobs["Job Store & Monitor<br/>jobs.py"]
    Executor["Thread Pool Executor<br/>job_executor.py"]
    PyMuPDF["PyMuPDF (fitz)"]

    User --> FE_Merger
    FE_Merger --> Dropzone
    FE_Merger --> API_Info
    FE_Merger --> API_Merge
    API_Merge --> Router
    Router --> Executor
    Executor --> Jobs
    Executor --> Engine
    Engine --> PyMuPDF
    Jobs --> SSE_Progress
    SSE_Progress --> FE_Merger
    SSE_Progress --> Download
```

**Diagram sources**
- [merger.js:1-120](file://frontend/tools/documents/pdf_tools/merger/merger.js#L1-L120)
- [router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [engine.py:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-120](file://backend/jobs.py#L1-L120)
- [sse_progress.py:1-100](file://backend/routers/sse_progress.py#L1-L100)

**Section sources**
- [merger.js:1-120](file://frontend/tools/documents/pdf_tools/merger/merger.js#L1-L120)
- [router.py:1-60](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L60)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Core Components

### Frontend Merge Queue
The frontend module owns the merge-specific state and UI. Its responsibilities include:
- Accepting PDF files from the drop zone.
- Filtering non-PDF files.
- Deduplicating files already in the queue.
- Scanning each file to obtain page count and first-page thumbnail.
- Rendering a horizontal thumbnail strip with ordinal badges.
- Supporting drag-and-drop reordering of queued PDFs.
- Building a merge panel with an optional output filename and merge button.
- Submitting the merge as an asynchronous job and displaying progress via SSE.

Key behaviors:
- Only files with MIME type `application/pdf` or names ending in `.pdf` are accepted.
- Duplicate detection uses filename plus file size.
- Thumbnails are requested from the backend first; if unavailable, an offline fallback is used.
- The merge button is disabled until at least two PDFs are in the queue.
- The default output filename is derived from the first selected file, with `_merged` appended before `.pdf`.

**Section sources**
- [merger.js:1-200](file://frontend/tools/documents/pdf_tools/merger/merger.js#L1-L200)
- [merger.js:201-609](file://frontend/tools/documents/pdf_tools/merger/merger.js#L201-L609)
- [merger.js:610-748](file://frontend/tools/documents/pdf_tools/merger/merger.js#L610-L748)

### Backend Merger Router
The router exposes two primary endpoints:

| Endpoint | Method | Purpose | Request Details | Response |
|---|---:|---|---|---|
| `/api/pdf/merger/info` | POST | Return page count and a base64 JPEG thumbnail of the first page for a single PDF. | Form fields: `file`, optional `password`. | JSON with `page_count` and `thumbnail`. |
| `/api/pdf/merger/merge` | POST | Start an asynchronous merge job. | Form fields: `files[]`, optional `passwords[]`, optional `output_filename`. | JSON with `job_id`; status `202 Accepted`. |

Validation rules enforced by the router:
- Minimum 2 PDFs.
- Maximum 20 PDFs per request.
- Per-file passwords are parsed from a JSON-encoded string.
- Output filenames without a `.pdf` extension are automatically suffixed.

Errors such as too few files or invalid uploads are returned as client-friendly messages.

**Section sources**
- [router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)

### Backend Merger Engine
The engine performs all PDF operations using PyMuPDF (`fitz`) directly on raw byte buffers. It avoids filesystem access during processing, which simplifies concurrency and cleanup.

Public functions:

| Function | Input | Behavior | Output |
|---|---|---|---|
| `get_pdf_info(data, password)` | Raw PDF bytes, optional password | Opens the PDF, reads page count, renders the first page as a JPEG at 3× scale, returns metadata. | Dictionary with `page_count` and base64 JPEG thumbnail. |
| `merge_pdfs_ordered(files, passwords)` | List of raw PDF bytes, optional per-file passwords | Validates at least two files, opens each source, inserts pages into a new merged document, serializes with garbage collection and compression. | Raw bytes of the merged PDF. |
| `merge_pdf_pages(files, page_ranges, passwords)` | List of raw PDF bytes, per-file `(start_page, end_page)` tuples, optional passwords | Merges only specified page ranges per file. Supports `None` to include all pages. | Raw bytes of the merged PDF. |

Important engine characteristics:
- Encrypted PDFs raise descriptive errors when no password is supplied or when the password is incorrect.
- Output PDFs use garbage collection, deflate compression, and cleaning to reduce size.
- Page ranges are 1-based inclusive on input and converted internally to 0-based indices.

**Section sources**
- [engine.py:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)

### Job Execution and Progress System
Long-running merge operations run in a thread pool rather than blocking the event loop:

- `job_executor.py` creates a shared `ThreadPoolExecutor`. Worker count defaults to a small bounded value based on CPU count, with an environment override.
- `jobs.py` maintains an in-memory registry of jobs with states: `pending`, `running`, `done`, `error`. It also provides smooth progress tweening so native operations do not freeze the UI progress ring.
- `sse_progress.py` streams job updates over Server-Sent Events and serves finished results for download.

The merger router wraps engine calls in this system so the frontend receives immediate job IDs and then polls progress until completion or failure.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend merger.js"
    participant API as "Router /api/pdf/merger/merge"
    participant Exec as "ThreadPoolExecutor"
    participant Jobs as "Job Store"
    participant Eng as "Engine"
    participant SSE as "SSE Progress"
    participant DL as "Download"

    User->>FE: Select 2+ PDFs
    FE->>API: POST merge with files + optional filename
    API->>Jobs: Create job
    API->>Exec: Submit merge task
    API-->>FE: 202 {job_id}
    Exec->>Eng: merge_pdfs_ordered()
    Eng->>Eng: Open PDFs, insert pages, serialize
    Exec->>Jobs: set_done(result, filename)
    FE->>SSE: Subscribe to /api/progress/{job_id}
    SSE-->>FE: state=running, progress increments
    SSE-->>FE: state=done, filename
    FE->>DL: Fetch /api/download/{job_id}
    DL-->>FE: Merged PDF bytes
    FE-->>User: Show download result
```

**Diagram sources**
- [router.py:120-188](file://backend/tools/documents/pdf_tools/merger/router.py#L120-L188)
- [engine.py:90-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L90-L167)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-120](file://backend/jobs.py#L1-L120)
- [sse_progress.py:1-100](file://backend/routers/sse_progress.py#L1-L100)

**Section sources**
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [sse_progress.py:1-100](file://backend/routers/sse_progress.py#L1-L100)

## Architecture Overview
The PDF Merger follows a clear separation between presentation, API routing, pure processing logic, and background execution:

- **Presentation layer**: `merger.js` builds the interactive queue, previews thumbnails, validates inputs, and manages job lifecycle state.
- **API layer**: `router.py` validates requests, handles multipart forms, parses passwords, and schedules work.
- **Processing layer**: `engine.py` implements deterministic PDF manipulation with PyMuPDF.
- **Execution layer**: `job_executor.py`, `jobs.py`, and `sse_progress.py` provide concurrency, state, progress, and delivery.

```mermaid
classDiagram
    class MergerFrontend {
        +handleMergeFilesPicked(files)
        +removeMergePanel()
        -_renderThumbStrip()
        -_buildThumbCard(item, idx, color)
        -_initDragReorder(strip, color)
        -_renderMergePanel()
        -_submitMerge(outputFilename)
    }

    class MergerRouter {
        +pdf_merger_info(file, password)
        +merge(files, passwords, output_filename)
        -_read(upload)
        -_run_job(job_id, fn, args)
        -_submit(job_id, fn, args)
    }

    class MergerEngine {
        +get_pdf_info(data, password) dict
        +merge_pdfs_ordered(files, passwords) bytes
        +merge_pdf_pages(files, page_ranges, passwords) bytes
        -_open_bytes(data, password)
        -_to_bytes(doc)
    }

    class JobStore {
        +create_job() Job
        +set_progress(id, pct)
        +set_done(id, result, filename, media_type)
        +set_error(id, message)
        +smooth_progress(id, start, ceiling)
    }

    class ThreadPoolExecutor {
        +submit(fn, *args)
    }

    MergerFrontend --> MergerRouter : "HTTP + SSE"
    MergerRouter --> MergerEngine : "calls"
    MergerRouter --> JobStore : "creates + tracks"
    MergerRouter --> ThreadPoolExecutor : "submits"
```

**Diagram sources**
- [merger.js:1-200](file://frontend/tools/documents/pdf_tools/merger/merger.js#L1-L200)
- [router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [engine.py:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)
- [jobs.py:1-120](file://backend/jobs.py#L1-L120)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Detailed Component Analysis

### User Interface: File Selection and Preview
When the Merge tool is active, the drop zone delegates file picking to `merger.js`. The workflow is:

1. Filter selected files to PDFs.
2. Ignore duplicates already present in the queue.
3. Show a scanning overlay for the first batch.
4. For each file:
   - Try the backend `/api/pdf/merger/info` endpoint with a timeout.
   - If unavailable, fall back to an offline PDF renderer.
   - Use safe defaults if both attempts fail.
5. Render a toolbar showing total PDF count and total page count.
6. Render a scrollable thumbnail strip where each card shows:
   - Position badge.
   - First-page thumbnail or fallback icon.
   - Truncated filename.
   - Page count label.
   - Remove button.

```mermaid
flowchart TD
    Start(["File Picked"]) --> Filter["Filter to PDFs"]
    Filter --> HasPDF{"Any PDFs?"}
    HasPDF -->|No| Stop["Stop"]
    HasPDF -->|Yes| Deduplicate["Deduplicate existing queue"]
    Deduplicate --> NewFiles{"New files?"}
    NewFiles -->|No| Stop
    NewFiles -->|Yes| ScanBatch["Scan batch with progress"]
    ScanBatch --> BackendInfo["Call /api/pdf/merger/info"]
    BackendInfo --> Fallback{"Backend succeeded?"}
    Fallback -->|No| OfflineFallback["Offline PDF info fallback"]
    Fallback -->|Yes| AddToQueue["Add to internal queue"]
    OfflineFallback --> AddToQueue
    AddToQueue --> More{"More batches?"}
    More -->|Yes| ScanBatch
    More -->|No| Render["Render thumbnail strip + merge panel"]
    Render --> End(["Ready to Merge"])
```

**Diagram sources**
- [merger.js:610-748](file://frontend/tools/documents/pdf_tools/merger/merger.js#L610-L748)
- [merger.js:1-200](file://frontend/tools/documents/pdf_tools/merger/merger.js#L1-L200)

**Section sources**
- [merger.js:1-200](file://frontend/tools/documents/pdf_tools/merger/merger.js#L1-L200)
- [merger.js:610-748](file://frontend/tools/documents/pdf_tools/merger/merger.js#L610-L748)

### Drag-and-Drop Reordering
The merge queue supports dragging cards to reorder them. Implementation highlights:

- Each card is draggable and carries its index.
- During drag, the main content scroll position is locked to avoid visual jumps.
- Edge scrolling scrolls the thumbnail strip smoothly when the cursor approaches the top or bottom edge.
- Drop handling moves the item in the internal queue and updates DOM node order without recreating every card.
- Ordinal badges are refreshed after reorder.

```mermaid
flowchart TD
    DragStart["dragstart on card"] --> LockScroll["Lock main scroll + drop zone"]
    LockScroll --> DragOver["dragover target card"]
    DragOver --> EdgeScroll["Edge-scroll strip if needed"]
    EdgeScroll --> Drop["drop on target"]
    Drop --> UpdateQueue["Move item in _queue"]
    UpdateQueue --> UpdateDOM["Move DOM node + update ordinals"]
    UpdateDOM --> Unlock["Unlock scroll + drop zone"]
    Unlock --> Ready["Order preserved"]
```

**Diagram sources**
- [merger.js:201-609](file://frontend/tools/documents/pdf_tools/merger/merger.js#L201-L609)

**Section sources**
- [merger.js:201-609](file://frontend/tools/documents/pdf_tools/merger/merger.js#L201-L609)

### Merge Submission Flow
After the user clicks Merge:

1. The frontend clears temporary queue UI elements.
2. Builds a `FormData` payload containing:
   - All queued PDF files in current order.
   - An empty per-file password list.
   - The optional output filename.
3. Submits to `/api/pdf/merger/merge`.
4. Registers a background job state immediately.
5. Opens an SSE connection to `/api/progress/{job_id}`.
6. Updates the progress ring while the job runs.
7. On success, downloads the result and offers a reset action.
8. On error, displays a user-friendly message.

```mermaid
sequenceDiagram
    participant User as "User"
    participant UI as "Merge Panel"
    participant FE as "merger.js"
    participant API as "/api/pdf/merger/merge"
    participant SSE as "/api/progress/{id}"
    participant DL as "/api/download/{id}"

    User->>UI: Click "Merge PDFs"
    UI->>FE: Validate >= 2 files
    FE->>API: FormData(files, passwords, output_filename)
    API-->>FE: 202 {job_id}
    FE->>SSE: EventSource open
    SSE-->>FE: running + progress
    SSE-->>FE: done + filename
    FE->>DL: GET result
    DL-->>FE: PDF bytes
    FE-->>User: Download prompt
```

**Diagram sources**
- [merger.js:610-748](file://frontend/tools/documents/pdf_tools/merger/merger.js#L610-L748)
- [router.py:120-188](file://backend/tools/documents/pdf_tools/merger/router.py#L120-L188)
- [sse_progress.py:1-100](file://backend/routers/sse_progress.py#L1-L100)

**Section sources**
- [merger.js:610-748](file://frontend/tools/documents/pdf_tools/merger/merger.js#L610-L748)
- [router.py:120-188](file://backend/tools/documents/pdf_tools/merger/router.py#L120-L188)

### Processing Logic: Full-Document Merge
The current production path uses `merge_pdfs_ordered`. It:

- Requires at least two files.
- Accepts optional per-file passwords.
- Opens each source PDF.
- Inserts all pages from each source into a new merged document.
- Serializes the result with garbage collection and compression.

```mermaid
flowchart TD
    Start(["merge_pdfs_ordered(files, passwords)"]) --> CheckCount{"len(files) >= 2?"}
    CheckCount -->|No| Error["Raise ValueError"]
    CheckCount -->|Yes| CreateMerged["Create new fitz.Document"]
    CreateMerged --> LoopFiles["For each (data, password)"]
    LoopFiles --> OpenSrc["Open source PDF"]
    OpenSrc --> InsertPages["Insert all pages"]
    InsertPages --> CloseSrc["Close source"]
    CloseSrc --> More{"More files?"}
    More -->|Yes| LoopFiles
    More -->|No| Serialize["Serialize with compression"]
    Serialize --> Return(["Return merged bytes"])
    Error --> End(["Exit"])
    Return --> End
```

**Diagram sources**
- [engine.py:90-124](file://backend/tools/documents/pdf_tools/merger/engine.py#L90-L124)

**Section sources**
- [engine.py:90-124](file://backend/tools/documents/pdf_tools/merger/engine.py#L90-L124)

### Processing Logic: Page Range Merge (Available but Not Exposed in UI)
The backend supports selecting page ranges per file through `merge_pdf_pages`. This is useful for programmatic workflows even though the current UI does not expose per-file page selectors.

Behavior:
- Requires matching lengths for `files` and `page_ranges`.
- A `None` range means “include all pages.”
- Ranges are 1-based inclusive on input.
- Out-of-range values are clamped to valid page indices.

```mermaid
flowchart TD
    Start(["merge_pdf_pages(files, page_ranges, passwords)"]) --> Validate{"Lengths match and >= 2?"}
    Validate -->|No| Error["Raise ValueError"]
    Validate -->|Yes| CreateMerged["Create new fitz.Document"]
    CreateMerged --> Iterate["For each (data, range, password)"]
    Iterate --> OpenSrc["Open source PDF"]
    OpenSrc --> RangeCheck{"Range is None?"}
    RangeCheck -->|Yes| AllPages["Use all pages"]
    RangeCheck -->|No| ConvertRange["Convert 1-based range to 0-based"]
    ConvertRange --> Clamp["Clamp to valid page bounds"]
    AllPages --> InsertRange["Insert page range"]
    Clamp --> InsertRange
    InsertRange --> CloseSrc["Close source"]
    CloseSrc --> DoneAll{"All files processed?"}
    DoneAll -->|No| Iterate
    DoneAll -->|Yes| Serialize["Serialize compressed output"]
    Serialize --> Return(["Return merged bytes"])
```

**Diagram sources**
- [engine.py:126-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L126-L167)

**Section sources**
- [engine.py:126-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L126-L167)

### Legacy Generic Merge Endpoint
There is also a generic `/api/pdf/merge` endpoint in the legacy PDF tools router. It accepts multiple PDFs and submits a merge job through the older pipeline. This is separate from the dedicated `/api/pdf/merger/*` endpoints and should not be confused with the current merger UI flow.

**Section sources**
- [pdf_tools.py:1-200](file://backend/routers/pdf_tools.py#L1-L200)

## Dependency Analysis

### External Dependencies
- **PyMuPDF (`fitz`)**: Used by the engine for opening, inspecting, inserting pages, rendering thumbnails, and serializing PDFs.
- **FastAPI**: Used by routers for HTTP endpoints and multipart form handling.
- **Python standard library**: Includes `io`, `base64`, `json`, `uuid`, threading utilities.
- **Browser APIs**: Used by the frontend for `fetch`, `EventSource`, `FormData`, and DOM manipulation.

### Internal Coupling
- `merger.js` depends on the drop zone integration for file picking and on shared progress/notification helpers.
- `router.py` imports engine functions and job infrastructure.
- `engine.py` has no backend dependencies beyond PyMuPDF.
- `job_executor.py` is independent and reused across tools.
- `jobs.py` is central state management for all background jobs.

```mermaid
graph LR
    merger_js["merger.js"] --> dropzone_js["dropzone.js"]
    merger_js --> sse_progress_py["sse_progress.py"]
    router_py["router.py"] --> engine_py["engine.py"]
    router_py --> jobs_py["jobs.py"]
    router_py --> job_executor_py["job_executor.py"]
    engine_py --> fitz["PyMuPDF"]
```

**Diagram sources**
- [merger.js:1-120](file://frontend/tools/documents/pdf_tools/merger/merger.js#L1-L120)
- [dropzone.js:1-100](file://frontend/scripts/dropzone.js#L1-L100)
- [router.py:1-60](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L60)
- [engine.py:1-40](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L40)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-60](file://backend/jobs.py#L1-L60)
- [sse_progress.py:1-60](file://backend/routers/sse_progress.py#L1-L60)

**Section sources**
- [merger.js:1-120](file://frontend/tools/documents/pdf_tools/merger/merger.js#L1-L120)
- [router.py:1-60](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L60)
- [engine.py:1-40](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L40)

## Performance Considerations

### Memory Usage
- The router reads all uploaded files into memory before submitting the job.
- The engine opens each source PDF, inserts pages into a new document, and serializes the complete merged output.
- Large collections of large PDFs will therefore increase peak memory usage proportionally to the total input size plus the merged output.

Recommendations:
- Keep merge batches reasonable. The current maximum is 20 files per request.
- Avoid merging extremely large scanned PDFs in one operation if memory is constrained.
- Prefer splitting or preprocessing oversized PDFs before merging.

### Concurrency
- Background jobs run in a bounded thread pool.
- The default worker count is intentionally small to avoid unbounded fanout while still allowing real background work.
- The job monitor periodically advances visible progress for long native operations, preventing frozen progress rings.

### Output Optimization
- The engine serializes merged PDFs with:
  - Garbage collection to remove orphaned objects.
  - Deflate compression for smaller output.
  - Cleaning to improve structural integrity.

These settings help reduce output size but do not replace deliberate compression strategies for scanned documents.

**Section sources**
- [engine.py:41-89](file://backend/tools/documents/pdf_tools/merger/engine.py#L41-L89)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:60-120](file://backend/jobs.py#L60-L120)

## Troubleshooting Guide

### Common Issues and Resolutions

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Upload rejected with “At least two PDF files are required” | Fewer than two files were selected. | Select at least two PDFs. |
| Upload rejected with “Maximum 20 PDF files per merge request” | Too many files in one merge. | Split into multiple merge operations. |
| Non-PDF files ignored with warning | Selected files were not PDFs. | Select only `.pdf` files. |
| Password-protected PDF cannot be scanned or merged | Missing or incorrect password. | Supply the correct password. The current UI sends empty passwords; add password support to the frontend if needed. |
| Backend returns 422 with unreadable PDF message | Corrupted or unsupported PDF structure. | Repair or regenerate the PDF, or try a different source. |
| Progress ring freezes briefly | Native PyMuPDF work does not emit frequent progress events. | Wait; the job monitor keeps progress moving. |
| Merge completes but output lacks bookmarks | The current full-document merge concatenates pages without explicit bookmark rewriting. | Bookmark preservation is not part of the current merge implementation. |
| Metadata is not customized | No metadata editing options are exposed. | Use a separate metadata editor or post-process the merged PDF. |
| Frontend cannot connect to backend | Server not running or network issue. | Verify the backend is running and reachable. |

### Supported Inputs and Constraints

| Category | Current Limitation | Notes |
|---|---|---|
| File format | PDF | Non-PDF files are filtered out. |
| Minimum files | 2 | Required by the merge endpoint. |
| Maximum files | 20 | Enforced by the router. |
| Password protection | Supported by engine | Router accepts per-file passwords; current UI does not pass passwords. |
| Page range selection | Available in engine, not in UI | Use `merge_pdf_pages` for programmatic workflows. |
| Bookmark preservation | Not explicitly handled | Concatenation preserves page content; bookmarks are not rewritten. |
| Metadata handling | Not customized | Default PDF metadata behavior applies. |
| Output optimization | Compression enabled | Uses garbage collection and deflate during serialization. |

### Recommended Workflows

#### Combining Scanned Chapters into a Complete Book
- Place chapter PDFs in the desired reading order.
- Use drag-and-drop to reorder chapters.
- Provide a book-style output filename.
- If some chapters are very large, consider compressing individual chapters before merging.

#### Merging Quarterly Reports into Annual Summaries
- Group quarterly reports in chronological order.
- Merge Q1 through Q4 into one annual document.
- Use consistent naming conventions to make the final report easy to locate.

#### Creating Consolidated Presentations from Multiple Slide Decks
- Combine slide deck PDFs in the intended presentation sequence.
- Be aware that slide transitions and animations may not transfer as expected because the operation concatenates pages.
- Review the merged PDF to verify page ordering and orientation.

### Debugging Tips
- Inspect browser console for frontend errors during file scanning or submission.
- Check backend logs for job failures, especially around encrypted or corrupted PDFs.
- Use the generic page count and thumbnail endpoints conceptually to verify whether a PDF is readable before attempting a full merge.
- If performance degrades with many large files, reduce batch size or split work into smaller merges.

**Section sources**
- [router.py:120-188](file://backend/tools/documents/pdf_tools/merger/router.py#L120-L188)
- [engine.py:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)
- [merger.js:610-748](file://frontend/tools/documents/pdf_tools/merger/merger.js#L610-L748)

## Conclusion
ToolCEO’s PDF Merger provides a clean, user-friendly interface for combining multiple PDFs into a single ordered document. It emphasizes reliability through asynchronous job execution, bounded concurrency, and robust error handling. While the current UI supports full-document merging, drag-and-drop reordering, and basic metadata-free output optimization, it does not yet expose per-file page ranges, bookmark rewriting, or metadata editing. Those capabilities exist partially in the backend engine and can serve as a foundation for future enhancements.

For most users, the recommended approach is to prepare well-ordered PDFs, keep merge batches under 20 files, and rely on the built-in compression and progress feedback. For advanced workflows involving page ranges, password handling, or metadata control, extend the frontend to pass additional parameters into the existing backend engine.