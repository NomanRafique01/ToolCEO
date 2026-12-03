# PDF Merger

<cite>
**Referenced Files in This Document **
- [engine.py](file://backend/tools/documents/pdf_tools/merger/engine.py)
- [router.py](file://backend/tools/documents/pdf_tools/merger/router.py)
- [merger.js](file://frontend/tools/documents/pdf_tools/merger/merger.js)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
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
The PDF Merger tool combines multiple PDF files into one document while preserving the user-selected order. It is part of ToolCEO, an offline desktop application that runs a local FastAPI backend and an Electron frontend. The merger supports:

- Uploading multiple PDFs through drag-and-drop or file selection.
- Reordering documents with drag-and-drop cards.
- Previewing each PDF with a thumbnail and page count.
- Submitting a background merge job to the backend.
- Downloading the merged result once processing completes.

The current implementation performs full-document concatenation. A second engine function exists for selective page-range merging, but it is not currently exposed by the router or used by the frontend.

**Section sources**
- [README.md:1-120](file://README.md#L1-L120)
- [engine.py:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)
- [router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [merger.js:1-748](file://frontend/tools/documents/pdf_tools/merger/merger.js#L1-L748)

## Project Structure
The PDF Merger spans three layers:

| Layer | Responsibility | Key Files |
|---|---|---|
| Frontend UI | File selection, queue management, thumbnail previews, drag-to-reorder, merge submission | `frontend/tools/documents/pdf_tools/merger/merger.js` |
| Backend API | Validation, background job submission, progress tracking, result delivery | `backend/tools/documents/pdf_tools/merger/router.py` |
| Processing Engine | PDF opening, password handling, merging, serialization | `backend/tools/documents/pdf_tools/merger/engine.py` |
| Job Infrastructure | In-memory job state, progress smoothing, cancellation, worker pool | `backend/jobs.py`, `backend/job_executor.py` |

```mermaid
graph TB
    User["User"]
    FE["Frontend Merge UI<br/>merger.js"]
    API["FastAPI Router<br/>/api/pdf/merger/*"]
    Worker["Thread Pool Worker"]
    Engine["PDF Merger Engine"]
    Jobs["Job Registry"]
    Output["Merged PDF Bytes"]

    User --> FE
    FE --> API
    API --> Jobs
    API --> Worker
    Worker --> Engine
    Engine --> Output
    Jobs --> API
    API --> FE
```

**Diagram sources**
- [merger.js:200-748](file://frontend/tools/documents/pdf_tools/merger/merger.js#L200-L748)
- [router.py:100-188](file://backend/tools/documents/pdf_tools/merger/router.py#L100-L188)
- [engine.py:60-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L60-L167)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [merger.js:1-748](file://frontend/tools/documents/pdf_tools/merger/merger.js#L1-L748)
- [router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [engine.py:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Core Components
### Frontend Merge Module
The frontend module owns the merge queue, thumbnail strip, drag-to-reorder behavior, and background job interaction.

Key behaviors:
- Filters dropped files to PDFs only.
- Deduplicates files by name and size.
- Shows a scan overlay on first batch.
- Processes files in batches of three.
- Attempts backend preview via `/api/pdf/merger/info`.
- Falls back to offline PDF rendering when the backend is unavailable or slow.
- Renders per-file thumbnails, page counts, remove buttons, and ordinal positions.
- Supports horizontal drag-to-reorder with edge scrolling and scroll locking.
- Builds a merge panel with filename input and merge button.
- Submits a background merge job and scrolls the main content to the top before processing.

**Section sources**
- [merger.js:1-120](file://frontend/tools/documents/pdf_tools/merger/merger.js#L1-L120)
- [merger.js:120-200](file://frontend/tools/documents/pdf_tools/merger/merger.js#L120-L200)
- [merger.js:200-360](file://frontend/tools/documents/pdf_tools/merger/merger.js#L200-L360)
- [merger.js:360-609](file://frontend/tools/documents/pdf_tools/merger/merger.js#L360-L609)
- [merger.js:610-748](file://frontend/tools/documents/pdf_tools/merger/merger.js#L610-L748)

### Backend Merger Router
The router exposes two endpoints under `/api/pdf/merger`:

| Endpoint | Method | Purpose | Request Parameters | Response |
|---|---:|---|---|---|
| `/info` | POST | Return page count and first-page thumbnail for one PDF | `file`, optional `password` | JSON with `page_count` and `thumbnail` |
| `/merge` | POST | Start a background merge job | `files[]`, optional `passwords[]`, optional `output_filename` | JSON with `job_id` and HTTP 202 status |

Validation rules:
- At least two PDFs are required.
- Maximum twenty PDFs per request.
- `passwords[]` is parsed as a JSON-encoded list; malformed values are ignored and treated as unprotected files.
- Missing `.pdf` extension is added automatically to the output filename.

Background jobs follow a standard lifecycle: pending → running → done or error. Progress updates are streamed through the shared SSE/progress system.

**Section sources**
- [router.py:1-90](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L90)
- [router.py:90-188](file://backend/tools/documents/pdf_tools/merger/router.py#L90-L188)

### Backend Merger Engine
The engine performs all PDF operations using PyMuPDF (fitz). It is designed to work entirely in memory:

| Function | Input | Output | Behavior |
|---|---|---|---|
| `_open_bytes` | Raw bytes, optional password | fitz Document | Opens a PDF from memory and handles password protection |
| `_to_bytes` | fitz Document | bytes | Saves compressed PDF and closes the document |
| `get_pdf_info` | Raw bytes, optional password | dict | Returns page count and base64 JPEG thumbnail of the first page |
| `merge_pdfs_ordered` | List of raw bytes, optional passwords | bytes | Concatenates documents in the exact supplied order |
| `merge_pdf_pages` | List of raw bytes, page ranges, optional passwords | bytes | Merges selected page ranges per file |

Important details:
- Password-protected PDFs raise `ValueError` with readable messages.
- `merge_pdfs_ordered` requires at least two files.
- `merge_pdf_pages` requires matching lengths between files and page ranges.
- Page ranges use 1-based inclusive indexing and are converted to 0-based internally.
- Output is saved with garbage collection, deflation, and cleaning enabled.

**Section sources**
- [engine.py:1-59](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L59)
- [engine.py:60-124](file://backend/tools/documents/pdf_tools/merger/engine.py#L60-L124)
- [engine.py:125-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L125-L167)

### Job Infrastructure
The job system provides thread-safe state tracking for long-running conversions.

| Component | Role |
|---|---|
| `Job` dataclass | Stores ID, state, progress, result, filename, media type, destination directory, error, timestamps, and cancellation state |
| `create_job` | Creates a new job and registers it |
| `set_progress` / `set_done` / `set_error` | Update job state during processing |
| `smooth_progress` | Context manager that increments visible progress while native work runs |
| `job_executor` | ThreadPoolExecutor with configurable parallel workers |
| Monitor thread | Keeps progress moving for long native phases |

Worker pool sizing defaults to between four and eight threads, influenced by CPU count and the `TOOLCEO_MAX_PARALLEL_JOBS` environment variable.

**Section sources**
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Architecture Overview
The PDF Merger follows a client-server workflow where the frontend remains responsive and the backend performs heavy work in worker threads.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend merger.js"
    participant API as "FastAPI Router"
    participant Jobs as "Job Registry"
    participant Worker as "ThreadPoolWorker"
    participant Engine as "Merger Engine"

    User->>FE: Drop or select PDF files
    FE->>API: POST /api/pdf/merger/info
    API->>Engine: get_pdf_info(file, password)
    Engine-->>API: {page_count, thumbnail}
    API-->>FE: Preview metadata

    User->>FE: Click Merge PDFs
    FE->>API: POST /api/pdf/merger/merge
    API->>Jobs: create_job()
    API->>Worker: submit(_run_job)
    Worker->>Engine: merge_pdfs_ordered(files, passwords)
    Engine-->>Worker: Merged PDF bytes
    Worker->>Jobs: set_done(result, filename)
    API-->>FE: {job_id} with 202 Accepted
    FE->>API: Poll progress/download
    API-->>FE: Progress and final download link
```

**Diagram sources**
- [merger.js:600-748](file://frontend/tools/documents/pdf_tools/merger/merger.js#L600-L748)
- [router.py:90-188](file://backend/tools/documents/pdf_tools/merger/router.py#L90-L188)
- [engine.py:60-124](file://backend/tools/documents/pdf_tools/merger/engine.py#L60-L124)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Detailed Component Analysis

### Frontend Upload and Ordering Mechanisms
The frontend enforces PDF-only selection, deduplication, batch scanning, and visual ordering.

```mermaid
flowchart TD
    Start(["Files Picked"]) --> Filter["Filter to PDF files"]
    Filter --> Valid{"Any PDF files?"}
    Valid -->|No| End(["Ignore"])
    Valid -->|Yes| Deduplicate["Remove duplicates by name and size"]
    Deduplicate --> NewFiles{"New files found?"}
    NewFiles -->|No| End
    NewFiles -->|Yes| ShowScan["Show scan overlay on first batch"]
    ShowScan --> BatchLoop["Process in batches of three"]
    BatchLoop --> TryBackend["Try /api/pdf/merger/info"]
    TryBackend --> Fallback{"Backend success?"}
    Fallback -->|Yes| AddQueue["Add to merge queue"]
    Fallback -->|No| OfflineFallback["Use offline PDF renderer"]
    OfflineFallback --> AddQueue
    AddQueue --> RenderStrip["Render thumbnail strip"]
    RenderStrip --> Reorder["Drag-to-reorder cards"]
    Reorder --> Panel["Render merge panel"]
    Panel --> End
```

**Diagram sources**
- [merger.js:610-748](file://frontend/tools/documents/pdf_tools/merger/merger.js#L610-L748)
- [merger.js:200-360](file://frontend/tools/documents/pdf_tools/merger/merger.js#L200-L360)

Key implementation characteristics:
- Drag-to-reorder uses native HTML drag events.
- Main content scroll position is locked during drag to avoid layout jumps.
- Strip edge scrolling is implemented manually with `requestAnimationFrame`.
- Cards update ordinal badges and ARIA labels after reordering.
- Remove buttons splice items from the queue and rebuild the UI.

**Section sources**
- [merger.js:120-200](file://frontend/tools/documents/pdf_tools/merger/merger.js#L120-L200)
- [merger.js:200-360](file://frontend/tools/documents/pdf_tools/merger/merger.js#L200-L360)
- [merger.js:360-609](file://frontend/tools/documents/pdf_tools/merger/merger.js#L360-L609)
- [merger.js:610-748](file://frontend/tools/documents/pdf_tools/merger/merger.js#L610-L748)

### Backend Processing Parameters
#### Current Active Endpoint: `/api/pdf/merger/merge`

| Parameter | Type | Required | Default | Description |
|---|---|---:|---|---|
| `files[]` | Array of uploaded files | Yes | None | PDFs in merge order |
| `passwords[]` | JSON-encoded string array | No | All unprotected | One entry per file; empty string means no password |
| `output_filename` | String | No | `merged.pdf` | Desired output name; `.pdf` appended if missing |

Processing steps:
1. Validate file count between two and twenty.
2. Parse per-file passwords.
3. Read all uploaded files into memory.
4. Normalize the output filename.
5. Create a background job.
6. Submit `merge_pdfs_ordered` to the worker pool.
7. Return `job_id` immediately.

#### Available But Unexposed Endpoint: Selective Page Merging
The engine provides `merge_pdf_pages`, which accepts:

| Parameter | Type | Description |
|---|---|---|
| `files` | Array of raw bytes | PDF inputs |
| `page_ranges` | Array of tuples or null | Per-file `(start_page, end_page)` using 1-based inclusive indices; `null` includes all pages |
| `passwords` | Array of optional strings | Per-file passwords |

This function is imported by the router but is not mounted as an endpoint. If future frontend features require selective merging, this function is the correct integration point.

**Section sources**
- [router.py:90-188](file://backend/tools/documents/pdf_tools/merger/router.py#L90-L188)
- [engine.py:125-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L125-L167)

### Practical Use Cases
#### Combining Quarterly Reports Into Annual Summaries
Recommended workflow:
1. Open the PDF Merger tool.
2. Drag Q1, Q2, Q3, and Q4 reports into the drop zone.
3. Reorder them so fiscal order matches the intended annual report sequence.
4. Set the output filename to something like `Annual_Report_2025_merged`.
5. Click Merge PDFs.
6. Wait for the background job to complete and download the result.

This uses full-document concatenation, so each quarter’s pages appear as a continuous section in the merged PDF.

#### Merging Scanned Documents in Correct Sequence
Recommended workflow:
1. Import scanned pages individually or in small batches.
2. Verify thumbnails and page counts before merging.
3. Rearrange cards until the visual sequence matches the intended reading order.
4. Submit the merge job.
5. Inspect the merged PDF to confirm alignment and orientation.

If some scanned pages are rotated incorrectly, use the separate Rotate tool before merging.

#### Creating Consolidated Reference Materials From Multiple Sources
Recommended workflow:
1. Gather source PDFs such as standards, manuals, or research documents.
2. Add them to the merge queue in reference order.
3. Keep filenames descriptive because the merged document will preserve their logical placement.
4. Merge and save the consolidated reference file.

For large reference collections, consider splitting very large source PDFs first, then merging smaller segments to improve preview performance and reduce memory pressure.

[No sources needed since this section provides practical guidance based on existing functionality]

### Handling Different PDF Versions
The engine opens PDFs through PyMuPDF without explicit version constraints. Differences in PDF versions are handled by the underlying library. Typical considerations:

- Older PDFs may contain legacy compression or object structures.
- Newer PDFs may include advanced features that do not affect simple concatenation.
- Merging preserves document structure in the sense that pages are inserted sequentially; it does not reconstruct cross-document links, bookmarks, or complex interactive elements unless the underlying library preserves them during insertion.

Because the engine does not explicitly normalize metadata across documents, metadata preservation depends on how PyMuPDF serializes the merged document. There is no explicit metadata merge strategy in the merger code.

**Section sources**
- [engine.py:1-59](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L59)
- [engine.py:60-124](file://backend/tools/documents/pdf_tools/merger/engine.py#L60-L124)

### Optimization Strategies for Large File Combinations
The current implementation has several relevant characteristics:

- All input files are read into memory before merging.
- The merge operation inserts PDFs into an in-memory PyMuPDF document.
- Output is serialized with garbage collection, deflation, and cleaning enabled.
- Background jobs run in a thread pool.
- The job monitor keeps progress visible during long native operations.

Optimization recommendations:
- Limit simultaneous merges by controlling `TOOLCEO_MAX_PARALLEL_JOBS`.
- Avoid merging dozens of very large PDFs at once.
- Split extremely large source PDFs into smaller sections before merging.
- Prefer batching merges rather than submitting many concurrent large jobs.
- Ensure sufficient RAM, because both inputs and the merged document reside in memory during processing.

**Section sources**
- [engine.py:60-124](file://backend/tools/documents/pdf_tools/merger/engine.py#L60-L124)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-120](file://backend/jobs.py#L1-L120)

## Dependency Analysis
The PDF Merger has clear layering and minimal coupling:

```mermaid
graph LR
    MergerJS["merger.js"] --> RouterPy["router.py"]
    RouterPy --> EnginePy["engine.py"]
    RouterPy --> JobsPy["jobs.py"]
    RouterPy --> ExecutorPy["job_executor.py"]
    EnginePy --> FitZ["PyMuPDF / fitz"]
```

**Diagram sources**
- [merger.js:600-748](file://frontend/tools/documents/pdf_tools/merger/merger.js#L600-L748)
- [router.py:50-188](file://backend/tools/documents/pdf_tools/merger/router.py#L50-L188)
- [engine.py:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

Coupling observations:
- The frontend communicates only through HTTP endpoints.
- The router coordinates validation, background execution, and job state.
- The engine is stateless and operates on raw bytes.
- The job registry is shared across tools and provides a common background processing contract.
- There is no circular dependency between the merger components.

**Section sources**
- [router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [engine.py:1-167](file://backend/tools/documents/pdf_tools/merger/engine.py#L1-L167)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Performance Considerations
- Memory usage grows with the total size of input PDFs plus the merged output.
- Thumbnail generation adds overhead for each file preview.
- The backend preview endpoint has a three-second timeout fallback to offline rendering.
- Background jobs prevent the UI from freezing but still consume worker threads.
- The default worker pool size balances responsiveness with throughput.
- Very large merges should be performed carefully to avoid out-of-memory conditions.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Corrupted or Invalid PDFs
Symptoms:
- Backend returns HTTP 422 when previewing a file.
- Frontend shows a warning about invalid format or unreadable PDF.

Likely causes:
- File is not a valid PDF.
- File header is damaged.
- File is incomplete or truncated.

Recommended actions:
- Replace the corrupted file.
- Re-export or re-download the source PDF.
- Test the file with another PDF reader.

**Section sources**
- [router.py:120-150](file://backend/tools/documents/pdf_tools/merger/router.py#L120-L150)
- [merger.js:610-748](file://frontend/tools/documents/pdf_tools/merger/merger.js#L610-L748)

### Password-Protected PDFs
Symptoms:
- Backend raises `ValueError` for encrypted PDFs without a password.
- Preview fails with a human-readable message.

Current behavior:
- The info endpoint accepts an optional password.
- The active merge endpoint reads per-file passwords as a JSON list.
- Malformed password lists are ignored and treated as unprotected files.

Recommended actions:
- Provide correct passwords for protected files.
- Verify that the password list length matches the number of uploaded files.
- If passwords are incorrect, the engine raises an authentication error.

**Section sources**
- [engine.py:20-59](file://backend/tools/documents/pdf_tools/merger/engine.py#L20-L59)
- [router.py:150-188](file://backend/tools/documents/pdf_tools/merger/router.py#L150-L188)

### Too Few or Too Many Files
Symptoms:
- HTTP 422 response indicating minimum or maximum file limits.

Rules:
- Minimum two PDFs.
- Maximum twenty PDFs.

Recommended actions:
- Add more files if fewer than two are selected.
- Split large sets into multiple merge operations if exceeding twenty files.

**Section sources**
- [router.py:140-170](file://backend/tools/documents/pdf_tools/merger/router.py#L140-L170)

### Memory Constraints During Large Merges
Symptoms:
- Slow preview generation.
- Long merge times.
- Possible out-of-memory errors when combining many large PDFs.

Root cause:
- All files are loaded into memory.
- The merged document is built in memory.
- Output is serialized as bytes.

Recommended actions:
- Reduce concurrent merge jobs.
- Split large source PDFs before merging.
- Close other applications to free memory.
- Use a machine with sufficient RAM for large batches.

**Section sources**
- [engine.py:60-124](file://backend/tools/documents/pdf_tools/merger/engine.py#L60-L124)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

### Incorrect Merge Order
Symptoms:
- Pages appear in unintended sequence.

Cause:
- The frontend queue determines merge order.
- Drag-to-reorder updates the internal queue and DOM order.

Recommended actions:
- Use the thumbnail strip to visually verify order.
- Reorder cards before clicking Merge PDFs.
- Check the merged PDF after download.

**Section sources**
- [merger.js:200-360](file://frontend/tools/documents/pdf_tools/merger/merger.js#L200-L360)
- [merger.js:360-609](file://frontend/tools/documents/pdf_tools/merger/merger.js#L360-L609)

## Conclusion
The PDF Merger provides a straightforward, locally processed way to combine multiple PDFs into a single document. Its strength lies in predictable ordering, visual queue management, background processing, and offline operation. The current active endpoint merges entire documents in the user-selected order. While the engine also supports selective page-range merging, that capability is not yet exposed to users.

For best results:
- Verify file order before merging.
- Handle password-protected PDFs explicitly.
- Avoid excessively large simultaneous merges.
- Use additional PDF tools for rotation, compression, or page extraction before merging.
- Treat metadata behavior conservatively and validate the merged output for critical workflows.

[No sources needed since this section summarizes without analyzing specific files]