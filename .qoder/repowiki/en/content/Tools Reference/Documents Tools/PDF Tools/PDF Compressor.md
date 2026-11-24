# PDF Compressor

<cite>
**Referenced Files in This Document**
- [compressor/engine.py](file://backend/tools/documents/pdf_tools/compressor/engine.py)
- [compressor/router.py](file://backend/tools/documents/pdf_tools/compressor/router.py)
- [compressor/compressor.js](file://frontend/tools/documents/pdf_tools/compressor/compressor.js)
- [pdf_engine.py](file://backend/converters/pdf_engine.py)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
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
The PDF Compressor tool reduces PDF file size while preserving readability and print quality. It uses a two-phase strategy:

1. Structural compression is always applied. It removes unused objects, normalizes content streams, and zlib-compresses streams including images and fonts.
2. Optional adaptive JPEG re-encoding and scaling are applied only when the user requests a target output size. Image dimensions may be reduced, color spaces are normalized for compatibility, and JPEG quality is calculated from the requested size ratio.

The frontend offers reduction presets that map to low, medium, high, and max compression targets. The backend exposes an asynchronous API so large documents can be processed without blocking the web server.

## Project Structure
The PDF compressor spans three layers:

- Frontend interface: displays a thumbnail, shows compression settings, collects user choices, submits the job, and polls progress via Server-Sent Events.
- Backend router: validates input, creates a background job, and maps errors to HTTP responses.
- Backend engine: performs structural compression and optional image re-encoding using PyMuPDF and Pillow.

```mermaid
graph TB
    UI["Frontend<br/>compressor.js"] --> Router["FastAPI Router<br/>router.py"]
    Router --> JobStore["Job Registry<br/>jobs.py"]
    Router --> Executor["Thread Pool Executor<br/>job_executor.py"]
    Executor --> Engine["Compressor Engine<br/>engine.py"]
    Engine --> FitZ["PyMuPDF / fitz"]
    Engine --> Pillow["Pillow / PIL"]
    JobStore --> SSE["Progress SSE Stream"]
    Router --> SSE
```

**Diagram sources**
- [compressor/compressor.js:201-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L201-L418)
- [compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [compressor/engine.py:1-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L305)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [compressor/engine.py:1-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L305)
- [compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [compressor/compressor.js:1-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L1-L418)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Core Components

### Compressor Options and Data Model
The compressor exposes one main configuration option:

| Option | Type | Default | Meaning |
|---|---|---:|---|
| `max_file_size` | Integer or null | null | Target output size in bytes. When null, only structural compression is applied. |

This option is wrapped in a dataclass used by the engine. The frontend converts selected reduction percentages into a byte target based on the original file size.

**Section sources**
- [compressor/engine.py:45-58](file://backend/tools/documents/pdf_tools/compressor/engine.py#L45-L58)
- [compressor/compressor.js:234-251](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L234-L251)

### Compression Algorithms

#### Structural Compression
Structural compression is always applied. It:

- Removes orphaned or unused PDF objects.
- Defragments cross-reference tables.
- Applies zlib compression to all streams, including images and fonts.
- Normalizes content stream whitespace.
- Avoids linearization because it is not required for this workflow.

This pass typically reduces many PDFs by five to thirty percent without changing any pixel data.

#### Adaptive JPEG Re-encoding
When a target file size is specified and structural compression alone does not meet it, the engine performs a single-pass JPEG re-encode:

- Quality and scale factor are computed from the ratio between target size and original size.
- Tiny images are skipped to avoid unnecessary work.
- Color modes are mapped to grayscale, RGB, or CMYK.
- CMYK images are converted to RGB for broader viewer compatibility.
- Images larger than their scaled target are resized using Lanczos resampling.
- Images are saved as raw JPEG bytes with no additional zlib wrapping.
- The PDF image dictionary is updated to declare JPEG encoding, width, height, colorspace, and bit depth.
- Dimensions are never increased; they are either kept or reduced.

```mermaid
flowchart TD
    Start(["Start compress_pdf"]) --> OpenDoc["Open PDF document"]
    OpenDoc --> Structural["Apply structural compression"]
    Structural --> CheckTarget{"Target size reached?"}
    CheckTarget -->|"No target or met"| ReturnStruct["Return structurally compressed PDF"]
    CheckTarget -->|"Not met"| ComputeParams["Compute quality and scale factor from ratio"]
    ComputeParams --> Reencode["Single-pass JPEG re-encode images"]
    Reencode --> Serialize["Serialize updated document"]
    Serialize --> Oversized{"Output exceeds target by more than 8% and ratio is aggressive?"}
    Oversized -->|"Yes"| Adjust["Adjust scale and quality once"]
    Oversized -->|"No"| Compare["Compare adjusted result with structural result"]
    Adjust --> SerializeAdj["Serialize adjustment pass"]
    SerializeAdj --> Compare
    Compare --> Choose["Return smaller of adjusted or structural result"]
```

**Diagram sources**
- [compressor/engine.py:220-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L220-L305)

**Section sources**
- [compressor/engine.py:60-110](file://backend/tools/documents/pdf_tools/compressor/engine.py#L60-L110)
- [compressor/engine.py:112-218](file://backend/tools/documents/pdf_tools/compressor/engine.py#L112-L218)
- [compressor/engine.py:220-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L220-L305)

### Frontend Interface
The frontend provides:

- A file picker restricted to `.pdf` files.
- A preview card showing page count, original file size, and a first-page thumbnail.
- Reduction presets labeled as low, medium, high, and max.
- An optional output filename field.
- A submit button that sends a background compression job.

The preset labels are:

| Preset Label | Reduction | Meaning |
|---|---:|---|
| Low | 20% | Targets roughly 80% of the original size |
| Medium | 50% | Targets roughly half the original size |
| High | 80% | Targets roughly 20% of the original size |
| Max | 90% | Targets roughly 10% of the original size |

The selected percentage is converted to a `max_file_size` value before submission. If the user leaves the filename blank, the tool appends `_compressed.pdf`.

```mermaid
sequenceDiagram
    participant User as "User"
    participant UI as "compressor.js"
    participant Backend as "router.py"
    participant Jobs as "jobs.py"
    participant Engine as "engine.py"

    User->>UI: Select PDF file
    UI->>Backend: POST /api/pdf/compressor/info
    Backend-->>UI: Page count, file size, thumbnail
    UI->>User: Show preview and compression options
    User->>UI: Choose reduction preset and filename
    UI->>Backend: POST /api/pdf/compressor/compress
    Backend->>Jobs: Create background job
    Backend-->>UI: Return job_id
    Jobs->>Engine: Run compress_pdf in thread pool
    Engine-->>Jobs: Update progress through job store
    Jobs-->>UI: SSE progress events
    Jobs-->>UI: Done event with filename
    UI->>User: Show download link
```

**Diagram sources**
- [compressor/compressor.js:201-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L201-L418)
- [compressor/router.py:85-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L85-L143)
- [compressor/engine.py:220-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L220-L305)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)

**Section sources**
- [compressor/compressor.js:1-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L1-L418)

### Backend Processing Pipeline
The backend pipeline separates concerns clearly:

1. **Router layer**: Validates uploads, reads request fields, creates jobs, and maps exceptions to HTTP status codes.
2. **Job registry**: Stores job state, progress, results, metadata, and cancellation signals.
3. **Executor**: Runs long-running work in a bounded thread pool.
4. **Engine**: Performs PDF inspection, structural compression, and optional image re-encoding.

```mermaid
classDiagram
    class CompressOptions {
        +Optional[int] max_file_size
    }

    class CompressorRouter {
        +pdf_compressor_info(file, password)
        +compress(file, password, max_file_size, output_filename)
    }

    class JobRegistry {
        +create_job()
        +set_progress(job_id, pct)
        +set_done(job_id, result, filename, media_type)
        +set_error(job_id, message)
        +get_job_snapshot(job_id, include_result)
    }

    class ThreadExecutor {
        +submit(task, *args)
        -MAX_WORKERS : int
    }

    class CompressorEngine {
        +get_pdf_info(data, password) dict
        +compress_pdf(data, options, password, job_id) bytes
        -_open_bytes(data, password)
        -_serialize(doc) bytes
        -_reencode_images(doc, quality, scale_factor, job_id)
        -_params_for_ratio(ratio) tuple
    }

    CompressorRouter --> CompressorEngine : "calls"
    CompressorRouter --> JobRegistry : "creates and updates"
    CompressorRouter --> ThreadExecutor : "submits work"
    CompressorEngine --> JobRegistry : "reports progress"
```

**Diagram sources**
- [compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [compressor/engine.py:1-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L305)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [compressor/engine.py:1-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L305)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Architecture Overview
The PDF Compressor follows a layered architecture:

- Presentation layer: HTML/CSS/JS in the frontend tool module.
- API layer: FastAPI router exposing synchronous info retrieval and asynchronous compression.
- Background processing layer: In-memory job store plus a bounded thread pool.
- Domain logic layer: PDF-specific compression using PyMuPDF and Pillow.

```mermaid
graph LR
    subgraph "Frontend"
        F_UI["compressor.js"]
    end

    subgraph "API Layer"
        R_Info["POST /api/pdf/compressor/info"]
        R_Compress["POST /api/pdf/compressor/compress"]
    end

    subgraph "Background Layer"
        J_Store["jobs.py"]
        J_Exec["job_executor.py"]
    end

    subgraph "Domain Layer"
        E_Engine["engine.py"]
    end

    F_UI --> R_Info
    F_UI --> R_Compress
    R_Info --> E_Engine
    R_Compress --> J_Store
    R_Compress --> J_Exec
    J_Exec --> E_Engine
    E_Engine --> J_Store
```

**Diagram sources**
- [compressor/compressor.js:201-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L201-L418)
- [compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [compressor/engine.py:1-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L305)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Detailed Component Analysis

### Frontend Compressor Module
Responsibilities:

- Validate that the selected file is a PDF.
- Fetch page count, file size, and a thumbnail from the backend.
- Fall back to offline PDF parsing if the backend is unavailable.
- Render a settings panel with reduction presets and an optional filename.
- Submit the compression job and poll progress via SSE.
- Convert completion into a download action.

Important behavior:

- The backend URL is configured directly in the frontend script.
- File format validation rejects non-PDF files early.
- Progress values are clamped and monotonic to avoid backward jumps.
- On success, the frontend requests the completed job through the shared download mechanism.

```mermaid
flowchart TD
    Pick["File picked"] --> Validate["Validate PDF extension or MIME type"]
    Validate --> InfoFetch["Call /api/pdf/compressor/info"]
    InfoFetch --> OfflineFallback{"Info available?"}
    OfflineFallback -->|"No"| OfflineParse["Parse PDF locally for preview"]
    OfflineFallback -->|"Yes"| ShowPanel["Show preview and settings"]
    OfflineParse --> ShowPanel
    ShowPanel --> UserChoice["User selects reduction preset"]
    UserChoice --> Submit["POST /api/pdf/compressor/compress"]
    Submit --> SSE["Connect to SSE progress stream"]
    SSE --> Done{"Job done?"}
    Done -->|"No"| UpdateProgress["Update progress bar"]
    Done -->|"Yes"| Download["Show download link"]
```

**Diagram sources**
- [compressor/compressor.js:160-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L160-L418)

**Section sources**
- [compressor/compressor.js:1-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L1-L418)

### Backend Compressor Engine
Responsibilities:

- Inspect PDF metadata and generate a thumbnail.
- Apply structural compression.
- Optionally re-encode images to JPEG with adaptive quality and scaling.
- Provide a dynamic precision adjustment pass for aggressive targets.
- Report progress through the job registry when a job ID is supplied.

Key implementation details:

- Password handling distinguishes missing passwords from incorrect passwords.
- Image area below a small threshold is skipped.
- Alpha channels are flattened before JPEG encoding because JPEG has no alpha.
- Unsupported colorspaces are left untouched.
- JPEG bytes are stored with `compress=False` so PyMuPDF does not wrap them again.
- The final result chooses the smaller of the adaptive result and the structural result.

```mermaid
flowchart TD
    Entry(["engine.compress_pdf"]) --> ReadSize["Record original size"]
    ReadSize --> Phase1["Phase 1: structural compression"]
    Phase1 --> EarlyExit{"No target or target met?"}
    EarlyExit -->|"Yes"| ReturnStruct["Return structural bytes"]
    EarlyExit -->|"No"| Phase2["Phase 2: compute quality/scale"]
    Phase2 --> Reencode["Re-encode images"]
    Reencode --> Serialize2["Serialize updated document"]
    Serialize2 --> Adjustment{"Oversized and aggressive ratio?"}
    Adjustment -->|"Yes"| SecondPass["Adjust scale and quality once"]
    Adjustment -->|"No"| FinalCompare["Compare results"]
    SecondPass --> Serialize3["Serialize adjustment pass"]
    Serialize3 --> FinalCompare
    FinalCompare --> ReturnBest["Return smaller result"]
```

**Diagram sources**
- [compressor/engine.py:220-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L220-L305)

**Section sources**
- [compressor/engine.py:60-110](file://backend/tools/documents/pdf_tools/compressor/engine.py#L60-L110)
- [compressor/engine.py:112-218](file://backend/tools/documents/pdf_tools/compressor/engine.py#L112-L218)
- [compressor/engine.py:220-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L220-L305)

### Backend Compressor Router
Responsibilities:

- Expose `/api/pdf/compressor/info` for synchronous preview information.
- Expose `/api/pdf/compressor/compress` for asynchronous compression.
- Wrap job execution so progress and results are persisted.
- Map `ValueError` exceptions such as encryption problems to client-friendly HTTP errors.
- Normalize the output filename to end with `.pdf`.

Request and response characteristics:

| Endpoint | Method | Input Fields | Response | Notes |
|---|---:|---|---|---|
| `/api/pdf/compressor/info` | POST | `file`, optional `password` | JSON with page count, file size, and base64 thumbnail | Synchronous |
| `/api/pdf/compressor/compress` | POST | `file`, optional `password`, optional `max_file_size`, optional `output_filename` | JSON with `job_id`, status 202 | Asynchronous job |

**Section sources**
- [compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)

### Job System and Concurrency
The job system provides:

- In-memory storage of job state.
- Smooth progress animation for long native operations.
- Completion, error, and cancellation states.
- A default worker pool sized between four and eight threads based on CPU count, with environment-variable override support.

Concurrency characteristics:

- Each compression runs in its own thread from the shared executor.
- The job monitor thread keeps progress moving during long phases.
- There is no built-in queue length limit; the bounded thread pool limits concurrent work.

**Section sources**
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

### Legacy PDF Engine
There is also a legacy compression function in the general PDF engine. It applies garbage collection, deflate compression, and cleaning but does not expose the adaptive JPEG path used by the dedicated compressor. The dedicated compressor should be preferred for quality-controlled size reduction.

**Section sources**
- [pdf_engine.py:160-189](file://backend/converters/pdf_engine.py#L160-L189)

## Dependency Analysis
External dependencies and integration points:

| Dependency | Role | Impact |
|---|---|---|
| PyMuPDF (`fitz`) | Opens PDFs, inspects pages and images, serializes output | Central to all PDF processing |
| Pillow (`PIL.Image`) | Resizes images and encodes JPEG | Used only during adaptive compression |
| FastAPI | Request parsing, async routing, JSON responses | API boundary |
| ThreadPoolExecutor | Runs heavy work off the event loop | Controls parallelism |
| In-memory job store | Holds job state, progress, and results | Enables SSE polling |

Potential coupling concerns:

- The engine imports the job store through a local import inside a helper to keep the engine testable.
- The router depends on both the engine and the job subsystem.
- The frontend hardcodes the backend URL, which is convenient for development but requires configuration for deployment.

```mermaid
graph TB
    Frontend["compressor.js"] --> FastAPI["FastAPI router"]
    FastAPI --> Engine["engine.py"]
    Engine --> FitZ["PyMuPDF"]
    Engine --> Pillow["Pillow"]
    FastAPI --> Jobs["jobs.py"]
    FastAPI --> Executor["job_executor.py"]
```

**Diagram sources**
- [compressor/compressor.js:1-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L1-L418)
- [compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [compressor/engine.py:1-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L305)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [compressor/engine.py:1-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L305)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Performance Considerations

### Processing Time
- Structural compression is fast because it avoids pixel-level manipulation.
- JPEG re-encoding adds time proportional to the number and size of raster images.
- The adaptive precision adjustment pass runs only when the initial result is significantly over the target and the ratio is aggressive.
- Long-running work is executed in a thread pool, so the API remains responsive.

### Memory Usage
- The entire uploaded PDF is read into memory.
- Pages and images are accessed through PyMuPDF, and Pillow image objects are created during re-encoding.
- Thumbnail generation creates an intermediate pixmap and JPEG buffer.
- Results are held in memory until the client downloads them.

For very large archives, prefer structural-only compression or moderate reduction targets to minimize repeated image decoding and resizing.

### Batch Processing
The current compressor endpoint accepts a single PDF per request. There is no batch endpoint. However, multiple requests can run concurrently up to the thread pool limit. For true batching, add an endpoint that accepts multiple files and returns multiple jobs.

### Output Size Estimates
The compressor does not guarantee exact output sizes. Expected behavior:

- Structural compression alone often reduces PDFs by five to thirty percent.
- Adaptive JPEG re-encoding attempts to approach the requested target but may not reach it exactly.
- Text-heavy PDFs with small embedded images benefit most from structural compression.
- Image-heavy PDFs benefit more from JPEG re-encoding and scaling.
- Encrypted or password-protected PDFs must be unlocked before compression.

### Quality vs. Size Trade-offs
- Lower reduction targets produce smaller files but lower image quality.
- High-quality text rendering is preserved because text streams are not rasterized.
- Very aggressive targets may reduce image resolution noticeably.
- The engine avoids increasing image dimensions.

## Troubleshooting Guide

### Unsupported or Invalid PDFs
Symptoms:

- Frontend shows a “Could not read PDF” error.
- Backend returns HTTP 422 for invalid previews.

Likely causes:

- Corrupted PDF.
- Unsupported internal structure.
- Backend unavailable during preview fetch.

Recommended actions:

- Verify the file opens in a standard PDF viewer.
- Try structural-only compression by selecting a low reduction target.
- Use the offline fallback path if the backend is temporarily unavailable.

**Section sources**
- [compressor/compressor.js:252-317](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L252-L317)
- [compressor/router.py:98-121](file://backend/tools/documents/pdf_tools/compressor/router.py#L98-L121)

### Encryption and Password Issues
Symptoms:

- Error indicating the PDF is password-protected.
- Error indicating an incorrect password.

Behavior:

- The engine checks whether the document needs authentication.
- A missing password raises a clear error.
- An incorrect password raises a distinct error.

Recommended actions:

- Supply the correct password through the supported input channel.
- Remove protection in another tool before compression if decryption is not desired.

**Section sources**
- [compressor/engine.py:70-84](file://backend/tools/documents/pdf_tools/compressor/engine.py#L70-L84)
- [compressor/router.py:106-113](file://backend/tools/documents/pdf_tools/compressor/router.py#L106-L113)

### Compression Failures
Symptoms:

- SSE reports an error state.
- Frontend displays “Compression failed.”

Likely causes:

- Invalid input parameters.
- Unreadable image xrefs.
- Unexpected library exceptions.

Recommended actions:

- Retry with a less aggressive reduction target.
- Prefer structural-only compression.
- Check backend logs for the underlying exception.

**Section sources**
- [compressor/compressor.js:360-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L360-L418)
- [compressor/router.py:63-83](file://backend/tools/documents/pdf_tools/compressor/router.py#L63-L83)
- [compressor/engine.py:188-218](file://backend/tools/documents/pdf_tools/compressor/engine.py#L188-L218)

### Slow Performance on Large Documents
Recommendations:

- Use structural-only compression for very large scanned documents where image changes are unnecessary.
- Reduce concurrency by adjusting the maximum parallel jobs environment variable.
- Avoid extremely aggressive targets that trigger additional adjustment passes.
- Process documents sequentially if memory pressure is a concern.

**Section sources**
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [compressor/engine.py:220-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L220-L305)

## Conclusion
The PDF Compressor provides a practical balance between simplicity and effectiveness. Structural compression handles common PDF bloat without touching pixels, while adaptive JPEG re-encoding addresses image-heavy documents when a target size is required. The frontend offers intuitive low, medium, high, and max presets, and the backend uses a clean separation between routing, job management, and domain logic.

For email attachments, moderate reduction targets are usually sufficient. For web distribution, consider balancing image quality against bandwidth constraints. For archival storage, structural compression preserves fidelity while reducing redundant PDF structure. When dealing with encrypted, corrupted, or highly unusual PDFs, use the error messages as guidance and fall back to structural-only compression.