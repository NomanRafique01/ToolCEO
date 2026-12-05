# PDF Compressor

<cite>
**Referenced Files in This Document**   
- [engine.py](file://backend/tools/documents/pdf_tools/compressor/engine.py)
- [router.py](file://backend/tools/documents/pdf_tools/compressor/router.py)
- [compressor.js](file://frontend/tools/documents/pdf_tools/compressor/compressor.js)
- [pdf_engine.py](file://backend/converters/pdf_engine.py)
- [pdf_tools.py](file://backend/routers/pdf_tools.py)
- [job_executor.py](file://backend/job_executor.py)
- [jobs.py](file://backend/jobs.py)
- [README.md](file://README.md)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Compression Strategy and Processing Parameters](#compression-strategy-and-processing-parameters)
7. [User Interface Guide](#user-interface-guide)
8. [Input Requirements and Limitations](#input-requirements-and-limitations)
9. [Practical Use Cases](#practical-use-cases)
10. [Performance Considerations](#performance-considerations)
11. [Troubleshooting Guide](#troubleshooting-guide)
12. [Conclusion](#conclusion)

## Introduction
The PDF Compressor is ToolCEO’s offline, local-only tool for reducing PDF file size while preserving readable quality. It uses a two-phase strategy:

1. **Structural compression:** Always applied. It removes unused objects, compresses streams with zlib, normalizes content stream whitespace, and defragments cross-reference tables.
2. **Adaptive image re-encoding:** Applied only when the user requests a target output size. It resamples images with Lanczos filtering, converts CMYK to RGB for broader viewer compatibility, and encodes them as JPEGs without additional zlib wrapping.

The tool runs entirely on the user’s machine through an embedded FastAPI backend and an Electron-based frontend. There are no server uploads, accounts, or telemetry.

## Project Structure
The PDF Compressor spans three layers:

| Layer | Responsibility | Key Files |
|---|---|---|
| Frontend UI | File selection, thumbnail preview, compression level selection, progress display, download | `frontend/tools/documents/pdf_tools/compressor/compressor.js` |
| Backend API | Synchronous PDF info endpoint and asynchronous compression job submission | `backend/tools/documents/pdf_tools/compressor/router.py` |
| Compression Engine | PyMuPDF-based structural compression, adaptive JPEG re-encoding, and metadata retrieval | `backend/tools/documents/pdf_tools/compressor/engine.py` |

There is also a legacy general-purpose PDF compressor route and engine that perform simpler structural compression; the dedicated compressor tool supersedes it with more control.

```mermaid
graph TB
    User["ToolCEO User"]
    ElectronUI["Electron Frontend<br/>Compressor UI"]
    LocalAPI["FastAPI Router<br/>/api/pdf/compressor/*"]
    JobPool["Thread Pool Executor"]
    JobStore["In-Memory Job Store"]
    Engine["PDF Compressor Engine"]
    PyMuPDF["PyMuPDF / Pillow"]
    Output["Compressed PDF"]

    User --> ElectronUI
    ElectronUI --> LocalAPI
    LocalAPI --> JobPool
    JobPool --> JobStore
    JobPool --> Engine
    Engine --> PyMuPDF
    Engine --> Output
    JobStore --> ElectronUI
```

**Diagram sources**
- [compressor.js:201-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L201-L418)
- [router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [engine.py:1-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L305)

**Section sources**
- [compressor.js:1-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L1-L418)
- [router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [engine.py:1-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L1-L305)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)

## Core Components

### Dedicated PDF Compressor Engine
The dedicated engine implements the full compression pipeline:

- Opens encrypted PDFs and validates passwords.
- Applies structural compression by saving with garbage collection, deflate for streams, deflate for images, deflate for fonts, and content normalization.
- Computes image quality and scaling factors from the requested target ratio.
- Re-encodes raster images once as JPEGs.
- Performs a dynamic precision adjustment pass when the initial result still exceeds the target significantly.
- Returns either the structurally compressed document or the smaller image-compressed document.

Key implementation locations:
- Structural serialization parameters: [engine.py:60-88](file://backend/tools/documents/pdf_tools/compressor/engine.py#L60-L88)
- Quality and scale factor calculation: [engine.py:90-103](file://backend/tools/documents/pdf_tools/compressor/engine.py#L90-L103)
- Image re-encoding loop: [engine.py:105-200](file://backend/tools/documents/pdf_tools/compressor/engine.py#L105-L200)
- Main compression flow: [engine.py:203-273](file://backend/tools/documents/pdf_tools/compressor/engine.py#L203-L273)
- PDF info and thumbnail generation: [engine.py:275-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L275-L305)

### Legacy General-Purpose PDF Compressor
A separate, older compressor exists under the general PDF tools converter:

- Uses garbage collection, deflate, and clean mode.
- Does not implement per-image JPEG re-encoding or target-size control.
- Is exposed through the general `/api/pdf/compress` route.

This legacy path is useful context but is superseded by the dedicated compressor tool.

Relevant locations:
- Legacy engine: [pdf_engine.py:133-155](file://backend/converters/pdf_engine.py#L133-L155)
- Legacy route: [pdf_tools.py:143-156](file://backend/routers/pdf_tools.py#L143-L156)

**Section sources**
- [engine.py:60-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L60-L305)
- [pdf_engine.py:133-155](file://backend/converters/pdf_engine.py#L133-L155)
- [pdf_tools.py:143-156](file://backend/routers/pdf_tools.py#L143-L156)

## Architecture Overview
The PDF Compressor follows a request–job–progress–download flow:

```mermaid
sequenceDiagram
    participant UI as "Frontend Compressor UI"
    participant InfoAPI as "/api/pdf/compressor/info"
    participant CompressAPI as "/api/pdf/compressor/compress"
    participant Executor as "ThreadPoolExecutor"
    participant Store as "Job Store"
    participant Engine as "Compressor Engine"
    participant PyMuPDF as "PyMuPDF"

    UI->>InfoAPI: "Upload PDF + optional password"
    InfoAPI->>Engine: "get_pdf_info(data, password)"
    Engine->>PyMuPDF: "Open PDF, render first page"
    PyMuPDF-->>Engine: "Page count, thumbnail"
    InfoAPI-->>UI: "Page count, file size, thumbnail"

    UI->>CompressAPI: "Upload PDF + target size + filename"
    CompressAPI->>Store: "Create background job"
    CompressAPI->>Executor: "Submit compress_pdf(job_id)"
    Executor->>Engine: "Run compression"
    Engine->>PyMuPDF: "Structural compression"
    Engine->>PyMuPDF: "Optional image re-encoding"
    Engine->>Store: "Set progress milestones"
    Store-->>UI: "SSE progress events"
    Engine-->>Executor: "Compressed bytes"
    Executor->>Store: "Mark job done"
    UI->>Store: "Poll completed job"
    UI-->>UI: "Show download button"
```

**Diagram sources**
- [compressor.js:201-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L201-L418)
- [router.py:69-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L69-L143)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:65-225](file://backend/jobs.py#L65-L225)
- [engine.py:203-305](file://backend/tools/documents/pdf_tools/compressor/engine.py#L203-L305)

## Detailed Component Analysis

### Frontend Compressor UI
The frontend manages the complete user experience:

- Validates that the selected file is a PDF.
- Requests backend metadata and thumbnail.
- Falls back to offline PDF parsing if the backend is unavailable.
- Shows a settings panel with reduction targets.
- Submits the compression job via `FormData`.
- Connects to Server-Sent Events for live progress.
- Displays a download button after completion.

Important behaviors:
- Reduction targets map to percentage reductions, which the frontend converts into a target byte count.
- The default output name is derived from the original filename with `_compressed` appended.
- Progress state transitions from submitting → running → done or error.
- The UI resets the drop zone and restores tool state after download or error.

Key locations:
- File validation and scan flow: [compressor.js:239-299](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L239-L299)
- Settings panel rendering: [compressor.js:78-199](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L78-L199)
- Options collection: [compressor.js:201-237](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L201-L237)
- Submission and SSE handling: [compressor.js:301-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L301-L418)

```mermaid
flowchart TD
    Start(["File Selected"]) --> Validate["Validate PDF Extension or MIME Type"]
    Validate --> Valid{"Valid PDF?"}
    Valid -->|No| Warning["Show Invalid Format Warning"]
    Valid -->|Yes| FetchInfo["Send /api/pdf/compressor/info"]
    FetchInfo --> InfoOK{"Backend Response OK?"}
    InfoOK -->|Yes| ShowPreview["Show Thumbnail, Page Count, Size"]
    InfoOK -->|No| OfflineParse["Parse PDF Offline"]
    OfflineParse --> ParseOK{"Offline Parse Success?"}
    ParseOK -->|No| Error["Show Read Error"]
    ParseOK -->|Yes| ShowPreview
    ShowPreview --> Settings["Show Reduction Targets"]
    Settings --> Submit["Submit Compression Job"]
    Submit --> SSE["Connect to SSE Progress Stream"]
    SSE --> Done{"Job Completed?"}
    Done -->|Done| Download["Show Download Button"]
    Done -->|Error| DisplayError["Show Error Message"]
    Download --> Reset["Reset UI State"]
    DisplayError --> Reset
```

**Diagram sources**
- [compressor.js:201-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L201-L418)

**Section sources**
- [compressor.js:1-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L1-L418)

### Backend Router
The router exposes two endpoints:

| Endpoint | Method | Purpose | Request Fields | Response |
|---|---:|---|---|---|
| `/api/pdf/compressor/info` | POST | Return page count, file size, and first-page thumbnail | `file`, optional `password` | JSON with `page_count`, `file_size`, `thumbnail` |
| `/api/pdf/compressor/compress` | POST | Start async compression job | `file`, optional `password`, optional `max_file_size`, optional `output_filename` | JSON with `job_id` (HTTP 202) |

Validation and behavior:
- The info endpoint runs synchronously in a thread pool because opening and reading a PDF can be expensive.
- The compress endpoint returns immediately with a job ID.
- If `max_file_size` is zero or missing, the engine performs structural compression only.
- The output filename is normalized to end with `.pdf`.
- Value errors from the engine become HTTP 422 responses for the info endpoint.
- Unexpected exceptions are wrapped with diagnostic messages.

Key locations:
- Info endpoint: [router.py:69-91](file://backend/tools/documents/pdf_tools/compressor/router.py#L69-L91)
- Compress endpoint: [router.py:93-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L93-L143)
- Background job submission helper: [router.py:38-67](file://backend/tools/documents/pdf_tools/compressor/router.py#L38-L67)

```mermaid
classDiagram
    class CompressorRouter {
        +pdf_compressor_info(file, password)
        +compress(file, password, max_file_size, output_filename)
        -_read(upload) bytes
        -_run_job(job_id, fn, filename, media_type) void
        -_submit(job_id, fn, filename, media_type) void
    }

    class CompressOptions {
        +max_file_size int
    }

    class JobStore {
        +create_job() Job
        +set_progress(id, pct) void
        +set_done(id, result, filename, media_type) void
        +set_error(id, message) void
    }

    class JobExecutor {
        +submit(fn, ...) void
    }

    CompressorRouter --> CompressOptions : "creates"
    CompressorRouter --> JobStore : "uses"
    CompressorRouter --> JobExecutor : "submits jobs"
```

**Diagram sources**
- [router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)

### Job Execution and Progress System
Background jobs use a shared thread pool and an in-memory registry:

- `job_executor.py` creates a `ThreadPoolExecutor` with a worker count bounded between 4 and 8 based on CPU count and the `TOOLCEO_MAX_PARALLEL_JOBS` environment variable.
- `jobs.py` stores jobs with state, progress, result bytes, filename, media type, error message, timestamps, and cancellation support.
- A background monitor increments visible progress for long native operations so the UI does not freeze when the engine cannot report granular steps.
- The compressor engine reports progress at key phases: opening, structural compression, image processing, final serialization, and completion.

Key locations:
- Worker pool configuration: [job_executor.py:5-29](file://backend/job_executor.py#L5-L29)
- Job data model and progress monitoring: [jobs.py:17-63](file://backend/jobs.py#L17-L63)
- Progress helpers used by the compressor: [engine.py:30-46](file://backend/tools/documents/pdf_tools/compressor/engine.py#L30-L46)

```mermaid
stateDiagram-v2
    [*] --> Pending
    Pending --> Running : "Job submitted"
    Running --> Running : "Progress updates"
    Running --> Done : "set_done"
    Running --> Error : "set_error or cancel"
    Done --> [*]
    Error --> [*]
```

**Diagram sources**
- [jobs.py:17-225](file://backend/jobs.py#L17-L225)
- [engine.py:30-46](file://backend/tools/documents/pdf_tools/compressor/engine.py#L30-L46)

**Section sources**
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [engine.py:30-46](file://backend/tools/documents/pdf_tools/compressor/engine.py#L30-L46)

## Compression Strategy and Processing Parameters

### Two-Phase Strategy
The compressor prioritizes safety and speed before aggressive image changes:

1. **Structural pass:** Always runs.
   - Removes unused or orphaned objects.
   - Deflates content streams, images, and fonts.
   - Normalizes content stream syntax.
   - Reflows and defragments the cross-reference table.
   - Does not linearize the PDF because linearization is unnecessary and slower for this workflow.

2. **Image pass:** Runs only when the structural result is still larger than the requested target.
   - Converts CMYK images to RGB.
   - Skips very small images below a pixel-area threshold.
   - Rescales images using Lanczos resampling when aggressive reduction is needed.
   - Encodes images as JPEGs without additional zlib wrapping.
   - Updates the image dictionary to declare JPEG filters and correct dimensions.

3. **Dynamic precision adjustment:** Runs only when the initial compressed result exceeds the target by more than eight percent and the target ratio is below 50%.
   - Reduces scale and quality again based on how far over the target the result is.
   - Keeps the smaller of the two results.

```mermaid
flowchart TD
    Start(["Start Compression"]) --> Structural["Apply Structural Compression"]
    Structural --> MeetsTarget{"Meets Target Size?"}
    MeetsTarget -->|Yes| ReturnStruct["Return Structurally Compressed PDF"]
    MeetsTarget -->|No| ComputeParams["Compute Quality and Scale Factor"]
    ComputeParams --> FirstPass["Single-Pass JPEG Re-encode"]
    FirstPass --> SerializeFirst["Serialize Result"]
    SerializeFirst --> OverByEightPercent{"Over Target by More Than 8%?"}
    OverByEightPercent -->|No| CompareResults["Compare Structural vs Image Result"]
    OverByEightPercent -->|Yes| AdjustPass["Adjust Scale and Quality"]
    AdjustPass --> SecondPass["Second Image Pass"]
    SecondPass --> SerializeSecond["Serialize Adjusted Result"]
    SerializeSecond --> CompareResults
    CompareResults --> End(["Return Smaller Result"])
```

**Diagram sources**
- [engine.py:203-273](file://backend/tools/documents/pdf_tools/compressor/engine.py#L203-L273)

### Compression Level Mapping
The frontend presents four preset reduction targets:

| Frontend Label | Reduction Target | Intended Use |
|---|---:|---|
| Low | 20% reduction | Small size savings with minimal visual impact |
| Medium | 50% reduction | Balanced trade-off for general use |
| High | 80% reduction | Aggressive size reduction |
| Max | 90% reduction | Maximum size reduction, higher risk of visible quality loss |

These are not fixed JPEG quality values. The backend computes a continuous quality value and image scale factor from the requested target ratio. As a result:

- Lower target ratios produce lower JPEG quality and stronger image downscaling.
- Higher target ratios preserve more detail but achieve less size reduction.
- The mapping is monotonic but not identical across all documents because non-image overhead affects how much image compression is required.

### Processing Parameters
| Parameter | Behavior | Notes |
|---|---|---|
| Garbage collection | Enabled (`garbage=4`) | Removes dead objects and defragments the xref table |
| Stream compression | Enabled for streams, images, and fonts | Uses zlib deflate |
| Content normalization | Enabled | Cleans up content stream whitespace |
| Linearization | Disabled | Avoids unnecessary optimization cost |
| Image resampling | Lanczos resizing when downscaling | Preserves sharpness better than nearest-neighbor or bilinear |
| Color conversion | CMYK converted to RGB | Improves viewer compatibility |
| JPEG encoding | Raw JPEG bytes with no extra zlib wrap | Filter set to DCTDecode |
| Tiny image skip | Images below 32×32 pixels are skipped | Avoids wasteful re-encoding |
| Metadata stripping | Not explicitly enabled | The engine does not strip metadata by default |
| Font subsetting | Not explicitly performed | Fonts remain embedded unless already compressed by deflate |
| Object stream compression | Enabled through PyMuPDF save options | Part of structural compression |

**Section sources**
- [engine.py:60-200](file://backend/tools/documents/pdf_tools/compressor/engine.py#L60-L200)
- [compressor.js:120-199](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L120-L199)

## User Interface Guide

### Opening the Tool
Navigate to the Documents section and select the PDF Compressor tool. The interface shows a drop zone where you can drag or paste a PDF file.

### Selecting a File
- Only files ending with `.pdf` or with the `application/pdf` MIME type are accepted.
- If an invalid file is selected, a warning notification appears.
- The tool attempts to fetch backend-provided page count and thumbnail information.
- If the backend is unavailable, it falls back to offline PDF parsing.

### Viewing Preview Information
After loading, the tool displays:
- Number of pages.
- Original file size.
- Optional thumbnail of the first page.
- A Change File button to replace the current document.

### Choosing Compression Level
The settings panel provides four reduction presets:

- **Low:** Targets about 80% of the original size.
- **Medium:** Targets about 50% of the original size.
- **High:** Targets about 20% of the original size.
- **Max:** Targets about 10% of the original size.

Each preset shows the estimated target size based on the original file size.

### Customizing Output Filename
You can enter a custom output filename. The backend ensures the result ends with `.pdf`. If no filename is provided, the tool appends `_compressed` to the original base name.

### Starting Compression
Click **Compress PDF**. The preview and settings panel disappear, and a progress bar appears. The backend returns a job ID immediately, then streams progress updates until the job completes or fails.

### Downloading the Result
On success:
- The progress bar reaches 100%.
- The settings panel is removed.
- A download button appears with the suggested filename.
- The UI scrolls back to the top when appropriate.

On failure:
- An error message is shown.
- The progress state becomes error.
- The UI remains available for retrying or selecting another file.

```mermaid
flowchart TD
    Drop["Drop PDF File"] --> Preview["Show Page Count and Thumbnail"]
    Preview --> Level["Select Reduction Level"]
    Level --> Filename["Optionally Set Output Filename"]
    Filename --> Start["Click Compress PDF"]
    Start --> Progress["Show Background Progress"]
    Progress --> Success{"Compression Success?"}
    Success -->|Yes| Download["Download Compressed PDF"]
    Success -->|No| Retry["Show Error and Allow Retry"]
```

**Diagram sources**
- [compressor.js:78-199](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L78-L199)
- [compressor.js:239-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L239-L418)

**Section sources**
- [compressor.js:1-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L1-L418)

## Input Requirements and Limitations

### Supported Inputs
- PDF files.
- Password-protected PDFs, provided the correct password is supplied through the backend info endpoint.
- PDFs containing embedded raster images in grayscale, RGB, or CMYK color spaces.
- PDFs with standard page structures readable by PyMuPDF.

### Embedded Content Limitations
- Only raster images are actively re-encoded.
- Vector graphics, text objects, annotations, links, forms, and embedded files are not directly modified by the image pass.
- CMYK images are converted to RGB during re-encoding.
- Very small images below the internal pixel-area threshold are skipped.
- Unsupported colorspace images are left untouched.
- No explicit metadata stripping is performed.
- No explicit font subsetting is performed; fonts may remain fully embedded.
- No explicit encryption removal is performed beyond unlocking the input PDF.
- No explicit object stream creation policy is controlled by the user; structural compression relies on PyMuPDF’s default save behavior.

### Batch Compression
The dedicated compressor tool processes one PDF per request. However, ToolCEO supports batch workflows through its background job system and general UX patterns:

- Each compression request is an independent background job.
- Users can submit multiple files sequentially through the UI.
- Large queues benefit from the shared thread pool and SSE progress tracking.
- There is no single “batch select” form inside the dedicated compressor module itself; batching is achieved by repeating the single-file workflow.

**Section sources**
- [engine.py:30-200](file://backend/tools/documents/pdf_tools/compressor/engine.py#L30-L200)
- [compressor.js:239-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L239-L418)

## Practical Use Cases

### Reducing Email Attachment Sizes
Use the **Low** or **Medium** reduction target. Structural compression alone often reduces size enough for typical email limits, especially when the PDF contains mostly text, vector graphics, or already-compressed images.

Recommended approach:
1. Upload the PDF.
2. Choose Low or Medium.
3. Review the resulting file if visual fidelity matters.
4. Attach the compressed PDF.

### Preparing PDFs for Web Upload
For web upload limits or faster loading, choose **High** or **Max**:
- Stronger image downsampling reduces bandwidth.
- JPEG encoding improves broad viewer compatibility.
- Be aware that scanned documents or high-resolution diagrams may lose noticeable detail.

### Optimizing Scanned Document Storage
Scanned PDFs are usually dominated by large raster images:
- High or Max compression can substantially reduce storage costs.
- If text readability matters, prefer High and inspect sample pages.
- If storage space is critical and moderate blur is acceptable, Max may be appropriate.

### Batch Compressing Large Document Collections
Because each request is a background job:
- Process files one at a time through the same UI.
- Let the job queue run while reviewing other tasks.
- Monitor progress through the background job bar.
- For extremely large batches, consider limiting concurrent work by adjusting the parallel job limit through the documented environment variable.

[No sources needed since this section provides practical guidance without analyzing specific code lines]

## Performance Considerations

### Memory Usage
- PDFs are read into memory as raw bytes.
- PyMuPDF opens the document for inspection and compression.
- Images are converted to Pillow pixmaps, resized, and saved as JPEG buffers.
- Large scanned PDFs with many high-resolution images can consume significant RAM.
- The legacy general-purpose compressor also keeps source and destination buffers in memory.

Recommendations:
- Avoid compressing extremely large scanned PDFs simultaneously.
- Use lower reduction targets for very large files to reduce image processing pressure.
- Close other memory-intensive applications during batch compression.

### CPU Usage
- Structural compression is relatively fast.
- Image re-encoding involves decoding, resizing, and re-encoding.
- The dynamic precision adjustment pass adds another image pass when triggered.
- Pillow’s Lanczos resizing and JPEG encoding are CPU-intensive.

Recommendations:
- Prefer Medium or High instead of Max when performance matters.
- Avoid Max on documents with many large images unless maximum compression is required.

### Parallelism
The thread pool defaults to a bounded number of workers:
- Minimum 4 workers.
- Maximum 8 workers.
- Bounded by CPU count.
- Can be tuned via `TOOLCEO_MAX_PARALLEL_JOBS`.

This design prevents unrelated tools from waiting behind each other while avoiding unbounded fanout.

**Section sources**
- [engine.py:105-200](file://backend/tools/documents/pdf_tools/compressor/engine.py#L105-L200)
- [job_executor.py:5-29](file://backend/job_executor.py#L5-L29)
- [README.md:138-180](file://README.md#L138-L180)

## Troubleshooting Guide

### Excessive Quality Loss
**Symptoms:**
- Blurry or blocky images.
- Visible JPEG artifacts.
- Text or diagrams appear degraded.

**Likely causes:**
- Using Max or High compression on already highly detailed images.
- Large scale-down factors applied to high-resolution scans.
- Target size too low for the document’s complexity.

**Fixes:**
- Try Medium or Low.
- Inspect sample pages before applying Max.
- For scanned documents, consider whether OCR or preprocessing could improve compression efficiency separately.

**Section sources**
- [engine.py:90-200](file://backend/tools/documents/pdf_tools/compressor/engine.py#L90-L200)
- [compressor.js:120-199](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L120-L199)

### Compressed Images Not Displaying Correctly
**Symptoms:**
- Images appear blank, inverted, wrong color, or rotated.
- Some viewers do not show the image.

**Likely causes:**
- Corrupted or unsupported embedded image stream.
- Unusual colorspace or alpha channel handling.
- Viewer incompatibility with CMYK-derived RGB images.

**Implementation notes:**
- Alpha images are flattened to RGB.
- CMYK images are converted to RGB.
- Unsupported colorspace images are skipped.
- Failed image updates are logged and skipped rather than failing the whole document.

**Fixes:**
- Verify the original PDF displays correctly.
- Try a lower compression level.
- Test the output in multiple PDF viewers.
- If the issue persists, treat the affected page as a special case and avoid aggressive image recompression.

**Section sources**
- [engine.py:120-200](file://backend/tools/documents/pdf_tools/compressor/engine.py#L120-L200)

### Corrupted Output Files
**Symptoms:**
- PDF cannot open.
- Viewer reports corruption.
- Pages are missing or incomplete.

**Likely causes:**
- Corrupt input PDF.
- Incorrect password for encrypted PDFs.
- Exception during image update.
- Disk or I/O failure during save.

**Error handling paths:**
- Missing password triggers a value error.
- Wrong password triggers a value error.
- Individual image failures are caught and skipped.
- Backend wraps unexpected exceptions in job error messages.
- Info endpoint returns HTTP 422 for malformed or unreadable PDFs.

**Fixes:**
- Open the original PDF to confirm it is valid.
- Supply the correct password if the PDF is protected.
- Try structural-only compression by selecting a target close to the original size.
- Re-run compression on a single problematic page if possible.
- Check backend logs for detailed exception traces.

**Section sources**
- [engine.py:48-88](file://backend/tools/documents/pdf_tools/compressor/engine.py#L48-L88)
- [engine.py:200-273](file://backend/tools/documents/pdf_tools/compressor/engine.py#L200-L273)
- [router.py:69-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L69-L143)

### Backend Connection or Progress Issues
**Symptoms:**
- Frontend reports lost connection to backend.
- Progress stalls.
- Job never completes.

**Likely causes:**
- Local FastAPI service stopped.
- SSE connection dropped.
- Long-running native operation without progress updates.
- Thread pool saturated.

**Fixes:**
- Restart the ToolCEO application.
- Retry the compression.
- Reduce concurrent jobs by lowering parallelism through `TOOLCEO_MAX_PARALLEL_JOBS`.
- Avoid compressing very large PDFs in parallel.

**Section sources**
- [compressor.js:360-418](file://frontend/tools/documents/pdf_tools/compressor/compressor.js#L360-L418)
- [jobs.py:45-63](file://backend/jobs.py#L45-L63)
- [job_executor.py:5-29](file://backend/job_executor.py#L5-L29)

## Conclusion
ToolCEO’s PDF Compressor combines safe structural optimization with intelligent, adaptive image re-encoding. For most users, the Low and Medium presets provide strong size reduction with minimal quality loss. High and Max are powerful for scanned documents and strict storage or bandwidth constraints, but they require careful review because they change image resolution and quality.

The tool is designed for privacy, locality, and transparency:
- No uploads.
- No accounts.
- Clear two-phase compression.
- SSE-backed progress.
- Single-file focus with repeatable batch workflows.

When quality loss is unacceptable, prefer structural-only compression or lower reduction targets. When storage or bandwidth is the primary concern, use High or Max and validate output against the intended viewing environment.

[No sources needed since this section summarizes without analyzing specific files]