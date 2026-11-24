# Smart Image Compressor

<cite>
**Referenced Files in This Document**   
- [README.md](file://README.md)
- [backend/tools/images/image_compressor/engine.py](file://backend/tools/images/image_compressor/engine.py)
- [backend/tools/images/image_compressor/router.py](file://backend/tools/images/image_compressor/router.py)
- [backend/jobs.py](file://backend/jobs.py)
- [backend/job_executor.py](file://backend/job_executor.py)
- [backend/routers/sse_progress.py](file://backend/routers/sse_progress.py)
- [frontend/tools/images/image_compressor/image_compressor.js](file://frontend/tools/images/image_compressor/image_compressor.js)
- [frontend/scripts/images.js](file://frontend/scripts/images.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Compression Algorithms and Quality Parameters](#compression-algorithms-and-quality-parameters)
7. [User Interface and Workflow](#user-interface-and-workflow)
8. [Technical Implementation: Frontend to Backend Communication](#technical-implementation-frontend-to-backend-communication)
9. [Batch Processing and Memory Management](#batch-processing-and-memory-management)
10. [Use Case Presets](#use-case-presets)
11. [Performance Considerations](#performance-considerations)
12. [Troubleshooting Guide](#troubleshooting-guide)
13. [Conclusion](#conclusion)

## Introduction
ToolCEO’s Smart Image Compressor is an offline, local-first image optimization tool that automatically reduces file size while preserving visual quality. It supports raster formats such as JPG, PNG, WebP, AVIF, HEIC/HEIF, GIF, BMP, TIFF, and ICO, plus vector SVG files. The engine runs entirely on the user’s machine through a local FastAPI backend, so images are never uploaded to external services.

The feature combines preset compression levels, optional dimension scaling, format-specific optimization strategies, and a background job system with real-time progress streaming. The frontend provides a thumbnail strip, compression-level selection, batch upload, before-and-after download presentation, and integration with ToolCEO’s shared progress and background-job UI.

This document explains the algorithms, parameters, UI workflow, technical implementation, performance characteristics, and troubleshooting guidance for optimizing images across web publishing, mobile applications, and email attachments.

**Section sources**
- [README.md:1-200](file://README.md#L1-L200)

## Project Structure
The smart image compressor spans two main layers:

- **Backend layer**: A Python FastAPI service exposing an image compression endpoint, a background job executor, an in-memory job registry, and an SSE-based progress stream.
- **Frontend layer**: An Electron/web UI module that renders the compressor panel, accepts drag-and-drop or file-picker input, detects image formats, shows thumbnails, submits jobs, and displays progress and downloads.

```mermaid
graph TB
  subgraph "Frontend"
    FE_UI["Image Compressor UI<br/>image_compressor.js"]
    FE_IMAGES["Images category renderer<br/>images.js"]
  end

  subgraph "Backend"
    FE_API["FastAPI Router<br/>/api/images/compress/convert"]
    JOB_EXEC["ThreadPoolExecutor<br/>job_executor.py"]
    JOBS_STORE["In-memory Job Registry<br/>jobs.py"]
    ENGINE["Image Compression Engine<br/>engine.py"]
    SSE_PROGRESS["SSE Progress Stream<br/>sse_progress.py"]
  end

  FE_UI --> FE_API
  FE_IMAGES --> FE_UI
  FE_API --> JOB_EXEC
  JOB_EXEC --> ENGINE
  ENGINE --> JOBS_STORE
  JOBS_STORE --> SSE_PROGRESS
  SSE_PROGRESS --> FE_UI
```

**Diagram sources**
- [frontend/tools/images/image_compressor/image_compressor.js:1-616](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L616)
- [frontend/scripts/images.js:1-200](file://frontend/scripts/images.js#L1-L200)
- [backend/tools/images/image_compressor/router.py:1-143](file://backend/tools/images/image_compressor/router.py#L1-L143)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [backend/tools/images/image_compressor/engine.py:1-532](file://backend/tools/images/image_compressor/engine.py#L1-L532)

**Section sources**
- [README.md:1-200](file://README.md#L1-L200)
- [frontend/tools/images/image_compressor/image_compressor.js:1-616](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L616)
- [backend/tools/images/image_compressor/router.py:1-143](file://backend/tools/images/image_compressor/router.py#L1-L143)

## Core Components
| Component | Responsibility | Key Behavior |
|---|---|---|
| `image_compressor.js` | Frontend UI for image compression | Renders support text, thumbnail strip, compression-level controls, file queue, submission flow, SSE progress handling, and download display. |
| `router.py` | HTTP API entry point | Accepts one or more images and a compression level, validates inputs, enqueues a background job, and returns a job ID. |
| `engine.py` | Compression logic | Chooses output format, applies presets, scales dimensions, optimizes per format, handles SVG minification, and reports progress. |
| `job_executor.py` | Background worker pool | Provides a bounded thread pool for long-running compression tasks. |
| `jobs.py` | Job state store | Tracks job state, progress, result bytes, filename, media type, cancellation, and error messages. |
| `sse_progress.py` | Real-time progress API | Streams JSON events until completion or error and serves completed results. |

**Section sources**
- [frontend/tools/images/image_compressor/image_compressor.js:1-616](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L616)
- [backend/tools/images/image_compressor/router.py:1-143](file://backend/tools/images/image_compressor/router.py#L1-L143)
- [backend/tools/images/image_compressor/engine.py:1-532](file://backend/tools/images/image_compressor/engine.py#L1-L532)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Architecture Overview
The smart image compressor follows a client-server architecture within a single desktop application:

1. The user selects the Image Compressor tool from the Images category.
2. The frontend renders a drop zone, support text, and later a thumbnail strip.
3. The user selects one or more images and chooses a compression level.
4. The frontend uploads all files via `FormData` to `/api/images/compress/convert`.
5. The backend validates the request, creates a job, and submits it to the thread pool.
6. The engine compresses each image according to the selected preset.
7. Progress updates are written to the in-memory job store.
8. The frontend connects to `/api/progress/{job_id}` using Server-Sent Events.
9. On completion, the frontend receives the output filename and media type and presents a download card.

```mermaid
sequenceDiagram
  participant User as "User"
  participant FE as "Frontend Compressor UI"
  participant API as "FastAPI Compress Endpoint"
  participant Pool as "Thread Pool Executor"
  participant Engine as "Compression Engine"
  participant Jobs as "Job Registry"
  participant SSE as "SSE Progress Stream"

  User->>FE: "Select images and compression level"
  FE->>API: "POST /api/images/compress/convert"
  API->>Jobs: "create_job()"
  API->>Pool: "submit(_run_batch_job)"
  API-->>FE: "{ job_id }"
  FE->>SSE: "GET /api/progress/{job_id}"
  Pool->>Engine: "compress_image(...)"
  Engine->>Jobs: "set_progress(...)"
  Engine->>Jobs: "set_done(...) or set_error(...)"
  SSE-->>FE: "state=running/done/error + progress"
  FE-->>User: "Show progress and final download"
```

**Diagram sources**
- [frontend/tools/images/image_compressor/image_compressor.js:201-616](file://frontend/tools/images/image_compressor/image_compressor.js#L201-L616)
- [backend/tools/images/image_compressor/router.py:60-143](file://backend/tools/images/image_compressor/router.py#L60-L143)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/tools/images/image_compressor/engine.py:480-532](file://backend/tools/images/image_compressor/engine.py#L480-L532)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

**Section sources**
- [backend/tools/images/image_compressor/router.py:1-143](file://backend/tools/images/image_compressor/router.py#L1-L143)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Detailed Component Analysis

### Backend Compression Engine
The compression engine is the core algorithmic component. It performs format detection, SVG handling, raster image processing, dimension scaling, and output-format selection.

Key responsibilities:
- Validate and open images using Pillow.
- Normalize EXIF orientation.
- Detect and optimize SVG text without external network calls.
- Choose output format based on source format, alpha channel presence, and platform constraints.
- Apply preset-dependent quality, color quantization, dimension limits, and format-specific optimizations.
- Report percentage progress back through the job registry.
- Enforce a safety rule: if compressed output is larger than the original and the format matches, return the original data instead of increasing file size.

```mermaid
flowchart TD
  Start(["compress_image(data, level, job_id, max_dim_override)"]) --> CheckLevel["Validate compression level"]
  CheckLevel --> IsSVG{"Is SVG?"}
  IsSVG -->|Yes| MinifySVG["Minimize SVG text<br/>Strip comments, metadata, attributes"]
  MinifySVG --> ReturnSVG["Return compressed SVG"]
  IsSVG -->|No| OpenRaster["Open raster image with Pillow"]
  OpenRaster --> ScaleDims["Apply preset max dimension scaling"]
  ScaleDims --> ChooseFmt["Choose output format"]
  ChooseFmt --> Jpg{"JPG?"}
  Jpg -->|Yes| ConvertRgb["Convert to RGB<br/>Remove alpha and heavy metadata"]
  ConvertRgb --> SaveJpg["Save with preset quality, progressive, optimized"]
  Jpg -->|No| Png{"PNG?"}
  Png -->|Yes| QuantizeOrLossless["Quantize with imagequant or fallback<br/>Compare lossless vs quantized"]
  QuantizeOrLossless --> SavePng["Save PNG at maximum deflate level"]
  Png -->|No| Webp{"WebP?"}
  Webp -->|Yes| SaveWebp["Save WebP with method 6 and preset quality"]
  Webp -->|No| Gif{"GIF?"}
  Gif -->|Yes| QuantizeGif["Quantize frames or palette<br/>Preserve animation duration and loop"]
  QuantizeGif --> SaveGif["Save GIF with optimization"]
  Gif -->|No| Other{"TIFF/BMP/ICO/AVIF/HEIC?"}
  Other --> SaveOther["Save with format-specific settings"]
  SaveJpg --> SizeCheck["If same format and larger, keep original"]
  SavePng --> SizeCheck
  SaveWebp --> SizeCheck
  SaveGif --> SizeCheck
  SaveOther --> SizeCheck
  SizeCheck --> End(["Return bytes, extension, MIME type"])
```

**Diagram sources**
- [backend/tools/images/image_compressor/engine.py:201-532](file://backend/tools/images/image_compressor/engine.py#L201-L532)

**Section sources**
- [backend/tools/images/image_compressor/engine.py:1-532](file://backend/tools/images/image_compressor/engine.py#L1-L532)

### Backend Router and Batch Job Runner
The router exposes a single POST endpoint for image compression. It:
- Validates the compression level against allowed presets.
- Reads all uploaded files into memory.
- Creates a job.
- Submits `_run_batch_job` to the shared thread pool.
- Returns `202 Accepted` immediately with a job ID.

For batch jobs:
- One file → compressed image returned directly.
- Multiple files → images are compressed sequentially and packed into a ZIP archive.
- Per-file progress is updated during batching.
- Errors are captured and stored under the job’s error field.

```mermaid
flowchart TD
  Request["POST /api/images/compress/convert"] --> Validate["Validate compression_level and files"]
  Validate --> Single{"One file?"}
  Single -->|Yes| CompressSingle["compress_image(raw, level, job_id, max_dimension)"]
  CompressSingle --> DoneSingle["set_done(result, filename, mime_type)"]
  Single -->|No| ZipLoop["ZipFile buffer"]
  ZipLoop --> ForEach["Compress each image<br/>Update progress per file"]
  ForEach --> DoneBatch["set_done(zip_bytes, 'compressed_images.zip', 'application/zip')"]
  DoneSingle --> Response["Return { job_id }"]
  DoneBatch --> Response
```

**Diagram sources**
- [backend/tools/images/image_compressor/router.py:60-143](file://backend/tools/images/image_compressor/router.py#L60-L143)

**Section sources**
- [backend/tools/images/image_compressor/router.py:1-143](file://backend/tools/images/image_compressor/router.py#L1-L143)

### Job Registry and Background Execution
The job system separates UI responsiveness from heavy native operations:

- `job_executor.py` creates a bounded `ThreadPoolExecutor`. Worker count defaults to between 4 and 8 threads, depending on CPU cores and the `TOOLCEO_MAX_PARALLEL_JOBS` environment variable.
- `jobs.py` maintains an in-memory dictionary of `Job` objects with fields for state, progress, result bytes, filename, media type, destination directory, cancellation flags, and timestamps.
- A background monitor thread keeps visible progress moving for long native phases when explicit progress updates pause.
- `sse_progress.py` streams job snapshots every 0.25 seconds until the job reaches a terminal state.

```mermaid
classDiagram
  class Job {
    +string id
    +string state
    +int progress
    +bytes result
    +string filename
    +string media_type
    +bool cancelled
    +float created_at
    +float updated_at
  }

  class JobExecutor {
    +int MAX_WORKERS
    +submit(task)
  }

  class SseProgressRouter {
    +stream_progress(job_id)
    +download_result(job_id)
    +cancel_job_endpoint(job_id)
  }

  JobExecutor --> Job : "updates state and progress"
  SseProgressRouter --> Job : "reads snapshot"
```

**Diagram sources**
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

**Section sources**
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

### Frontend Compressor UI
The frontend module implements the complete user-facing experience:

- Renders support text listing accepted formats.
- Accepts drag-and-drop and file picker input.
- Detects image formats by magic bytes and file extensions.
- Builds a thumbnail strip limited to a maximum rendered card count.
- Groups large queues into batches to keep the UI responsive.
- Shows a compression-level selector with four presets.
- Submits all queued files through `FormData`.
- Connects to the SSE progress stream and maps backend states to frontend states.
- Presents a download card after successful compression.

```mermaid
sequenceDiagram
  participant User as "User"
  participant Drop as "Drop Zone"
  participant Strip as "Thumbnail Strip"
  participant Panel as "Settings Panel"
  participant Fetch as "Fetch API"
  participant SSE as "EventSource"

  User->>Drop: "Drop or select images"
  Drop->>Strip: "Detect format and create preview"
  Strip->>Panel: "Render compression levels and Compress button"
  User->>Panel: "Click Compress"
  Panel->>Fetch: "POST /api/images/compress/convert"
  Fetch-->>Panel: "job_id"
  Panel->>SSE: "GET /api/progress/{job_id}"
  SSE-->>Panel: "progress + state events"
  Panel-->>User: "Show progress bar and final download"
```

**Diagram sources**
- [frontend/tools/images/image_compressor/image_compressor.js:1-616](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L616)

**Section sources**
- [frontend/tools/images/image_compressor/image_compressor.js:1-616](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L616)

## Compression Algorithms and Quality Parameters
The engine uses Pillow for raster decoding and encoding, optional Pillow plugins for HEIC/HEIF/AVIF, and optional `imagequant` for high-quality color quantization. SVG compression is implemented as a deterministic text optimizer rather than rasterization.

### Supported Formats
| Format | Compression Strategy | Notes |
|---|---|---|
| JPG/JPEG | Lossy JPEG with preset quality, progressive scan, and subsampling. | Alpha channels are composited onto a white background; heavy EXIF/metadata is stripped. |
| PNG | Adaptive color quantization using `imagequant` with a Pillow fallback, then DEFLATE compression. | Smart mode compares quantized output against lossless PNG and keeps the smaller result. |
| WebP | Lossy WebP with method 6 and preset quality. | Animation frames, durations, and loop values are preserved where available. |
| AVIF | Lossy AVIF with preset quality. | Requires compatible Pillow backend. |
| HEIC/HEIF | Uses `pillow_heif` when available; falls back to optimized JPG if unavailable. | Preserves quality parameter and outputs HEIC when possible. |
| GIF | Palette quantization using `imagequant` with a fallback quantizer. | Animated GIFs preserve frame order, duration, and loop behavior. |
| BMP | Optional palette quantization for higher compression levels. | BMP is inherently uncompressed but can be reduced through palette reduction. |
| TIFF | LZW compression with horizontal differencing predictor. | Supports multi-frame TIFF when applicable. |
| ICO | Direct save to ICO container. | Used primarily for icon workflows. |
| SVG | Text-based minifier removing comments, XML declarations, metadata, editor namespaces, redundant attributes, and unnecessary decimal precision. | Does not rasterize; preserves vector structure. |

### Preset Parameters
The engine defines four compression presets. These presets control quality, maximum dimension scaling, color palette sizes, smart PNG behavior, and SVG numeric precision.

| Preset | Intended Use | Raster Quality | Max Dimension Scaling | PNG Colors | PNG Smart Mode | WebP Quality | AVIF Quality | HEIC Quality | GIF Colors | SVG Decimal Precision |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Maximum | Strongest size reduction | Lower | Up to 2048 pixels | 128 | Disabled | 52 | 45 | 50 | 128 | 1 |
| High | Recommended balance | Medium-high | Up to 2560 pixels | 256 | Disabled | 68 | 55 | 62 | 192 | 2 |
| Medium | Balanced for high-resolution screens | Medium-high | Up to 3840 pixels | 256 | Enabled | 78 | 68 | 72 | 256 | 2 |
| Low | Light compression, original resolution preferred | Higher | None | None meaning lossless | Enabled | 88 | 80 | 84 | 256 | None |

Important behaviors:
- If a raster image exceeds the preset’s maximum dimension, it is resized proportionally using Lanczos resampling.
- If compression produces an empty output, the engine raises an error.
- If the compressed output is larger than the original and the output format matches the source format, the original bytes are returned instead.
- PNG lossless mode is used when the preset specifies no color limit.
- Output format selection prefers the source format when safe; otherwise it chooses PNG for alpha-bearing images and JPG otherwise.

**Section sources**
- [backend/tools/images/image_compressor/engine.py:1-200](file://backend/tools/images/image_compressor/engine.py#L1-L200)
- [backend/tools/images/image_compressor/engine.py:201-532](file://backend/tools/images/image_compressor/engine.py#L201-L532)

## User Interface and Workflow
The UI is designed for quick, intuitive image compression with clear feedback:

1. **Tool selection**: When the Image Compressor tool is active, the frontend renders a support text banner describing supported formats.
2. **File ingestion**: Users can drag and drop images or use the built-in file picker. Unsupported files trigger a warning notification.
3. **Format detection**: The frontend reads the first bytes of each file to detect common formats like JPG, PNG, WebP, AVIF, HEIC, GIF, BMP, TIFF, and ICO.
4. **Thumbnail strip**: Each accepted image appears as a card showing its name, original size, detected format badge, and a small preview. Large queues cap the number of rendered cards and show a summary card for hidden items.
5. **Compression level selection**: A toggle group offers Maximum, High, Medium, and Low. The current selection is visually highlighted.
6. **Batch hint**: The panel shows whether the result will be a single compressed image or a ZIP archive containing multiple compressed images.
7. **Submission**: Clicking Compress clears the compressor UI, starts a progress indicator, and sends all queued files to the backend.
8. **Progress tracking**: The UI maps backend SSE events to a progress bar and a background job bar.
9. **Download**: On success, the frontend shows a download card with the suggested filename and allows resetting the tool state.

```mermaid
flowchart TD
  SelectTool["Select Image Compressor"] --> RenderSupport["Render support text"]
  RenderSupport --> DropFiles["Drop or select images"]
  DropFiles --> DetectFormat["Detect format and build preview"]
  DetectFormat --> RenderStrip["Render thumbnail strip"]
  RenderStrip --> RenderPanel["Render settings panel"]
  RenderPanel --> ChooseLevel["Choose compression level"]
  ChooseLevel --> Submit["Submit FormData to backend"]
  Submit --> ShowProgress["Show progress via SSE"]
  ShowProgress --> Success{"Success?"}
  Success -->|Yes| ShowDownload["Show download card"]
  Success -->|No| ShowError["Show error message"]
  ShowDownload --> Reset["Reset tool state"]
  ShowError --> Reset
```

**Diagram sources**
- [frontend/tools/images/image_compressor/image_compressor.js:1-616](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L616)

**Section sources**
- [frontend/tools/images/image_compressor/image_compressor.js:1-616](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L616)
- [frontend/scripts/images.js:1-200](file://frontend/scripts/images.js#L1-L200)

## Technical Implementation: Frontend to Backend Communication
The frontend communicates with the backend over HTTP using a local address configured in the compressor module. The communication model is asynchronous and event-driven.

### Submission Flow
- The frontend builds a `FormData` object containing:
  - `files`: one or more image files.
  - `compression_level`: one of the valid presets.
- It posts this form to the backend’s `/api/images/compress/convert` endpoint.
- On success, it receives a JSON object with a `job_id`.
- On failure, it extracts validation or server errors and restores the previous queue and UI state.

### Progress Streaming
- After receiving a job ID, the frontend opens an `EventSource` connection to `/api/progress/{job_id}`.
- The backend streams JSON payloads containing `state`, `progress`, and optionally `filename`, `media_type`, and other statistics.
- The frontend updates both the in-tool progress bar and the global background job bar.
- When the state becomes `done`, the frontend closes the SSE connection and shows a download card.
- When the state becomes `error`, the frontend shows an error message and clears the background job.
- If the SSE connection fails, the frontend treats it as a backend connectivity issue.

```mermaid
sequenceDiagram
  participant FE as "Frontend"
  participant HTTP as "HTTP POST"
  participant API as "/api/images/compress/convert"
  participant SSE as "EventSource"
  participant PROGRESS as "/api/progress/{job_id}"

  FE->>HTTP: "POST FormData{files, compression_level}"
  HTTP-->>FE: "202 { job_id }"
  FE->>SSE: "Connect to PROGRESS"
  PROGRESS-->>FE: "state=running, progress=10..90"
  PROGRESS-->>FE: "state=done, progress=100, filename"
  FE->>SSE: "Close connection"
  FE-->>FE: "Show download card"
```

**Diagram sources**
- [frontend/tools/images/image_compressor/image_compressor.js:201-616](file://frontend/tools/images/image_compressor/image_compressor.js#L201-L616)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

**Section sources**
- [frontend/tools/images/image_compressor/image_compressor.js:201-616](file://frontend/tools/images/image_compressor/image_compressor.js#L201-L616)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)

## Batch Processing and Memory Management
### Batch Behavior
- Single-image compression returns one compressed file.
- Multi-image compression packs all outputs into a ZIP archive named `compressed_images.zip`.
- During batch compression, progress is updated incrementally based on the fraction of files processed.
- The frontend caps the number of simultaneously loaded previews and processes files in batches to keep the browser responsive.

### Memory Considerations
- The backend reads all uploaded files into memory before submitting them to the worker thread.
- The engine loads images into Pillow objects and writes compressed output to `BytesIO` buffers.
- The job registry stores the final compressed bytes in memory until downloaded.
- The frontend stores file objects and blob URLs for thumbnails; these are revoked when the queue is cleared or reset.
- The maximum rendered thumbnail cards are capped to reduce DOM pressure.
- The background job monitor prevents the progress UI from appearing frozen during long native operations.

Recommended operational guidance:
- Avoid extremely large batches of very high-resolution images on systems with limited RAM.
- Prefer Medium or Low presets for very large images when strong compression is not required.
- Use Maximum or High presets for web-oriented assets where bandwidth matters more than pixel-perfect fidelity.
- Monitor browser memory usage when working with many large raster images.

**Section sources**
- [backend/tools/images/image_compressor/router.py:60-143](file://backend/tools/images/image_compressor/router.py#L60-L143)
- [backend/tools/images/image_compressor/engine.py:201-532](file://backend/tools/images/image_compressor/engine.py#L201-L532)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [frontend/tools/images/image_compressor/image_compressor.js:1-616](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L616)

## Use Case Presets
Although the UI exposes generic presets, they map naturally to common deployment scenarios:

| Use Case | Recommended Preset | Reasoning |
|---|---|---|
| Web publishing | High or Medium | Balances visual quality with significant size reduction. WebP and AVIF paths provide efficient modern codecs. |
| Mobile apps | High or Maximum | Reduces app bundle size and network payload while keeping acceptable quality on mobile screens. |
| Email attachments | Maximum or High | Prioritizes smaller file sizes for upload limits and recipient bandwidth constraints. |
| Archival or editing intermediate files | Low | Keeps original dimensions and minimizes aggressive downsampling or palette reduction. |
| Vector graphics and logos | Maximum or Medium | SVG minifier removes editor bloat and unnecessary numeric precision without rasterizing. |
| Photographs with transparency requirements | Medium or Low with PNG/WebP | Preserves alpha channels where needed while still applying smart PNG optimization or lossy WebP. |
| Thumbnails and icons | Maximum or High | Small target sizes benefit from stronger quantization and dimension limits. |

Note: The actual codec choice depends on the source format and whether the image contains alpha channels. For example, alpha-bearing images may fall back to PNG even when the source was JPG.

**Section sources**
- [backend/tools/images/image_compressor/engine.py:1-200](file://backend/tools/images/image_compressor/engine.py#L1-L200)
- [backend/tools/images/image_compressor/engine.py:201-532](file://backend/tools/images/image_compressor/engine.py#L201-L532)
- [frontend/tools/images/image_compressor/image_compressor.js:1-200](file://frontend/tools/images/image_compressor/image_compressor.js#L1-L200)

## Performance Considerations
### High-Resolution Images
- Dimension scaling is applied only when the image exceeds the preset’s maximum dimension.
- Lanczos resampling is used for quality-conscious resizing.
- Pillow’s internal block size is adjusted dynamically to handle large images.
- For very large images, prefer Medium or Low presets to avoid unnecessary downsampling.

### CPU and Parallelism
- The background worker pool uses between 4 and 8 threads by default, capped by CPU count and optionally overridden by `TOOLCEO_MAX_PARALLEL_JOBS`.
- Because many compression steps call into native libraries, parallelism helps throughput without overwhelming the process.

### Memory Usage
- Every uploaded file is read into memory.
- Each image is decoded into a Pillow image object.
- Compressed output is buffered in memory until completion.
- For massive batches, consider splitting work into smaller groups.

### Optimization Opportunities
- If memory pressure is observed with very large batches, introduce streaming or temporary disk-backed buffers instead of holding all results in memory.
- If users frequently need exact pixel quality, expose an option to disable automatic dimension scaling.
- If advanced users want finer control, expose individual codec parameters such as WebP method, AVIF quality, PNG smart mode, and GIF palette size.
- Add compression ratio statistics to the UI so users can compare original versus compressed sizes.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
| Symptom | Likely Cause | Resolution |
|---|---|---|
| Compression produces a larger file | Source and output formats match, and the original is already smaller than the compressed version. | The engine intentionally returns the original bytes in this case. Try a different output format or a lower compression level. |
| Output is JPG even though the input had transparency | JPG does not support alpha channels. | Use PNG or WebP for transparent images. |
| HEIC output is missing or converted to JPG | HEIC writer plugin is unavailable. | Install or enable the required Pillow HEIF/HEIC/AVIF plugin. The engine falls back to optimized JPG. |
| PNG is unexpectedly large | Lossless PNG mode or smart-mode comparison kept the original-sized result. | Use a preset with color quantization enabled or reduce dimensions. |
| Animated GIF loses timing | Animation metadata was not preserved by the underlying library. | Verify the source GIF metadata and retest; the engine attempts to preserve duration and loop values. |
| Progress freezes near the middle of compression | Native compression phase did not report explicit milestones. | The background monitor thread nudges progress; wait for completion. |
| Upload fails with validation error | Invalid compression level or no files provided. | Use one of the valid presets: maximum, high, medium, low. |
| Backend connection lost | Local FastAPI server is not running or blocked. | Restart the backend and ensure the frontend points to the correct local address. |
| Too much memory usage | Very large images or very large batches held in memory. | Reduce batch size, close unused tools, or restart the application. |

**Section sources**
- [backend/tools/images/image_compressor/engine.py:201-532](file://backend/tools/images/image_compressor/engine.py#L201-L532)
- [backend/tools/images/image_compressor/router.py:60-143](file://backend/tools/images/image_compressor/router.py#L60-L143)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/routers/sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [frontend/tools/images/image_compressor/image_compressor.js:201-616](file://frontend/tools/images/image_compressor/image_compressor.js#L201-L616)

## Conclusion
ToolCEO’s Smart Image Compressor provides a robust, offline, and user-friendly pipeline for reducing image file sizes while preserving visual quality. Its backend engine combines Pillow-based raster processing, optional high-quality quantization, SVG text minification, and sensible output-format selection. The frontend delivers a clean workflow for selecting images, choosing compression levels, previewing results, and downloading optimized outputs.

For most production-style workflows, High or Medium presets offer the best balance. Maximum is appropriate when bandwidth or storage is constrained, while Low is suitable when original resolution and minimal transformation matter most. For large-scale or memory-sensitive environments, batch size and preset selection should be tuned alongside hardware capabilities.

[No sources needed since this section summarizes without analyzing specific files]