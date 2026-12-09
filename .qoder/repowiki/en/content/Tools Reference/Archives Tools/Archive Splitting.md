# Archive Splitting

<cite>
**Referenced Files in This Document**
- [archive_splitter.js](file://frontend/tools/archives/archive_splitter.js)
- [archive_splitter.css](file://frontend/tools/archives/archive_splitter.css)
- [engine.py](file://backend/tools/archives/engine.py)
- [router.py](file://backend/tools/archives/router.py)
- [sse_progress.py](file://backend/routers/sse_progress.py)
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
6. [Supported Formats and Reassembly](#supported-formats-and-reassembly)
7. [Chunk Sizing Mathematics](#chunk-sizing-mathematics)
8. [Frontend User Interface](#frontend-user-interface)
9. [Backend Processing Pipeline](#backend-processing-pipeline)
10. [Progress Tracking and Cancellation](#progress-tracking-and-cancellation)
11. [Performance Considerations](#performance-considerations)
12. [Error Handling and Recovery](#error-handling-and-recovery)
13. [Practical Usage Examples](#practical-usage-examples)
14. [Troubleshooting Guide](#troubleshooting-guide)
15. [Conclusion](#conclusion)

## Introduction
The archive splitting feature lets users divide large archives into equal-sized volume parts so they can be transferred, emailed, stored, or moved across systems with size limits. The implementation is fully local: the Electron frontend sends an archive to a FastAPI backend running on `127.0.0.1`, which uses the installed 7-Zip binary to split the file. The result is returned as one ZIP archive containing all generated part files.

This documentation explains how the feature works end to end: the supported input formats, chunk size selection, mathematical sizing guidance, backend execution through 7-Zip, SSE-based progress updates, cancellation, performance characteristics, error handling, and reassembly.

## Project Structure
Archive splitting spans two layers:

- **Frontend**: A tool panel under `frontend/tools/archives/` that accepts archive files, displays a settings panel for part size and output name, submits the job, streams progress via Server-Sent Events, and presents a download link for the resulting ZIP of parts.
- **Backend**: A FastAPI router under `backend/tools/archives/router.py` exposes `/archives/split`, while the actual splitting logic lives in `backend/tools/archives/engine.py`. Job state, cancellation, and background execution are shared through `backend/jobs.py` and `backend/job_executor.py`. Progress streaming is centralized in `backend/routers/sse_progress.py`.

```mermaid
graph TB
    UI["Electron Frontend<br/>archive_splitter.js"] --> API["FastAPI Router<br/>/archives/split"]
    API --> Jobs["Job Registry<br/>jobs.py"]
    API --> Executor["Background Executor<br/>job_executor.py"]
    Executor --> Engine["Split Engine<br/>engine.split_archive()"]
    Engine --> SevenZip["7-Zip Binary<br/>-v flag splits"]
    API --> SSE["SSE Progress Stream<br/>/api/progress/{job_id}"]
    SSE --> UI
```

**Diagram sources**
- [archive_splitter.js:200-342](file://frontend/tools/archives/archive_splitter.js#L200-L342)
- [router.py:246-292](file://backend/tools/archives/router.py#L246-L292)
- [engine.py:520-619](file://backend/tools/archives/engine.py#L520-L619)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [README.md:1-200](file://README.md#L1-L200)

## Core Components
| Layer | Responsibility | Key File |
|---|---|---|
| Frontend splitter UI | File acceptance, thumbnail preview, part-size selector, optional output name, submission, SSE progress, final download | `archive_splitter.js`, `archive_splitter.css` |
| Backend splitter route | Accepts multipart form, creates a background job, returns `job_id` | `router.py` |
| Split engine | Validates inputs, writes source archive to disk, invokes 7-Zip with `-v`, collects `.zip.001/.zip.002` parts, packages them into a delivery ZIP | `engine.py` |
| Background job system | Stores job state, progress, cancellation event, and smooth-progress monitoring | `jobs.py`, `job_executor.py` |
| Progress stream | Streams `state`, `progress`, `filename`, and optional metadata until completion or error | `sse_progress.py` |

**Section sources**
- [archive_splitter.js:1-342](file://frontend/tools/archives/archive_splitter.js#L1-L342)
- [archive_splitter.css:1-194](file://frontend/tools/archives/archive_splitter.css#L1-L194)
- [router.py:246-292](file://backend/tools/archives/router.py#L246-L292)
- [engine.py:520-619](file://backend/tools/archives/engine.py#L520-L619)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Architecture Overview
The split operation is a long-running job because it calls an external process. It does not block the web server thread.

```mermaid
sequenceDiagram
    participant User as "User"
    participant UI as "Frontend<br/>archive_splitter.js"
    participant API as "FastAPI /archives/split"
    participant Exec as "ThreadPoolExecutor"
    participant Job as "Job Registry<br/>jobs.py"
    participant Eng as "Engine.split_archive()"
    participant Z as "7-Zip"
    participant SSE as "SSE /api/progress/{id}"

    User->>UI: Select archive + choose part size
    UI->>API: POST multipart (file, part_size_mb, output_filename)
    API->>Job: create_job()
    API->>Exec: submit(_run_split_job)
    API-->>UI: {job_id}
    UI->>SSE: GET /api/progress/{job_id}
    Exec->>Eng: run split_archive()
    Eng->>Z: 7z a -tzip -v{size}b parts.zip input
    Z-->>Eng: stdout progress
    Eng->>Job: set_progress(10..99)
    Job-->>SSE: state=running, progress=...
    SSE-->>UI: events update ring/bar
    Eng->>Job: set_done(result_zip, filename, media_type)
    SSE-->>UI: state=done, filename
    UI-->>User: Download archive_parts.zip
```

**Diagram sources**
- [archive_splitter.js:200-342](file://frontend/tools/archives/archive_splitter.js#L200-L342)
- [router.py:246-292](file://backend/tools/archives/router.py#L246-L292)
- [engine.py:520-619](file://backend/tools/archives/engine.py#L520-L619)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Detailed Component Analysis

### Frontend Splitter Module
The frontend module manages the full user workflow for splitting an archive:

1. **File validation**: Only recognized archive extensions are accepted, including `.zip`, `.rar`, `.7z`, `.tar`, `.gz`, `.bz2`, `.xz`, `.cab`, `.iso`, `.dmg`, `.wim`, and compressed TAR variants like `.tar.gz`.
2. **Thumbnail preview**: A small card shows the archive icon, filename, and formatted size.
3. **Settings panel**: Appears below the hero card and contains:
   - Part size dropdown with preset MB values.
   - Optional output stem field.
   - Submit button.
4. **Submission**: Sends a `FormData` request to `/api/archives/split` with `file`, `part_size_mb`, and `output_filename`.
5. **Progress UI**: Creates an `EventSource` connection to `/api/progress/{job_id}`, updates the progress ring and background job bar, and finally triggers a download for the delivered ZIP.

Important behaviors:
- The default part size is chosen relative to the selected archive size.
- If the archive is very small, the UI still shows at least the smallest option.
- After completion, the settings panel and thumbnail are removed and the drop zone is reset.

```mermaid
flowchart TD
    Start(["Drop archive"]) --> Validate["Validate archive extension"]
    Validate --> Valid{"Valid format?"}
    Valid -->|No| Warn["Show warning notification"]
    Valid -->|Yes| Thumb["Show archive thumbnail"]
    Thumb --> Panel["Show settings panel<br/>part size + output name"]
    Panel --> Submit["POST /archives/split"]
    Submit --> SSE["Connect to /api/progress/{job_id}"]
    SSE --> Running["Update progress ring and background bar"]
    Running --> Done{"State == done?"}
    Done -->|No| Running
    Done -->|Yes| Download["Download archive_parts.zip"]
    Download --> Reset["Reset UI and drop zone"]
    Warn --> End(["End"])
    Reset --> End
```

**Diagram sources**
- [archive_splitter.js:1-200](file://frontend/tools/archives/archive_splitter.js#L1-L200)
- [archive_splitter.js:200-342](file://frontend/tools/archives/archive_splitter.js#L200-L342)

**Section sources**
- [archive_splitter.js:1-342](file://frontend/tools/archives/archive_splitter.js#L1-L342)
- [archive_splitter.css:1-194](file://frontend/tools/archives/archive_splitter.css#L1-L194)

### Backend Split Route
The FastAPI route `/archives/split` performs these steps:

1. Reads the uploaded archive.
2. Derives the output stem from the optional `output_filename`; otherwise falls back to the original filename without its last extension.
3. Creates a job in the in-memory registry.
4. Submits `_run_split_job` to the shared thread pool executor.
5. Immediately returns `{"job_id": ...}` with HTTP 202 so the frontend can start polling SSE.

```mermaid
flowchart TD
    Request["POST /archives/split"] --> Read["Read uploaded bytes"]
    Read --> Stem["Derive output stem"]
    Stem --> Create["Create job in jobs.py"]
    Create --> Submit["Submit _run_split_job to ThreadPoolExecutor"]
    Submit --> Response["Return {job_id} status 202"]
```

**Diagram sources**
- [router.py:246-292](file://backend/tools/archives/router.py#L246-L292)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)

**Section sources**
- [router.py:246-292](file://backend/tools/archives/router.py#L246-L292)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

### Split Engine Implementation
The core splitting function `split_archive` operates as follows:

1. **Input validation**: Rejects empty archive bytes.
2. **7-Zip discovery**: Uses `find_7zip()`; if unavailable, raises an error directing the user to install the Media Module.
3. **Part size conversion**: Converts `part_size_mb` into bytes.
4. **Stem sanitization**: Removes common archive suffixes from the output stem to avoid names like `archive.zip.zip`.
5. **Temporary workspace**: Uses a Python temporary directory prefixed with `toolceo-split-`.
6. **Write source archive**: Writes the uploaded archive bytes to disk as the source file.
7. **Invoke 7-Zip split**: Runs `7z a -tzip -v{bytes}b -bsp1 -y <out_base>.zip <source>` to produce split parts named `<out_base>.zip.001`, `.zip.002`, etc.
8. **Collect parts**: Looks for files matching `*.zip.*`. If none exist, checks whether 7-Zip produced exactly one file without a numeric suffix.
9. **Package delivery ZIP**: Packages all part files into `<stem>_parts.zip`.
10. **Return result**: Returns the delivery ZIP bytes, the delivery filename, and MIME type `application/zip`.

```mermaid
flowchart TD
    Entry(["split_archive"]) --> EmptyCheck["Reject empty archive"]
    EmptyCheck --> Find7z["Find 7-Zip executable"]
    Find7z --> ComputeSize["Compute part_size_bytes"]
    ComputeSize --> SanitizeStem["Remove archive suffix from output stem"]
    SanitizeStem --> TempDir["Create temporary workspace"]
    TempDir --> WriteSrc["Write source archive to temp"]
    WriteSrc --> RunSplit["Run 7z a -tzip -v{bytes}b"]
    RunSplit --> CollectParts["Glob *.zip.* parts"]
    CollectParts --> HasParts{"Parts found?"}
    HasParts -->|No| SingleCheck["Check single uncompressed output"]
    SingleCheck --> StillNone{"Still no parts?"}
    StillNone -->|Yes| Fail["Raise error"]
    StillNone -->|Yes| Fail
    HasParts -->|Yes| Package["Package parts into <stem>_parts.zip"]
    Package --> Return(["Return delivery ZIP bytes"])
```

**Diagram sources**
- [engine.py:520-619](file://backend/tools/archives/engine.py#L520-L619)

**Section sources**
- [engine.py:520-619](file://backend/tools/archives/engine.py#L520-L619)

## Supported Formats and Reassembly
The splitter itself consumes any archive file accepted by the frontend’s extension filter and then uses 7-Zip’s generic split mechanism. The destination parts are packaged as a ZIP archive regardless of the input format.

The broader archive subsystem supports creating, extracting, converting, protecting, merging, and inspecting several archive formats. Relevant formats include:

| Format | Creation Support | Notes |
|---|---:|---|
| ZIP | Yes | Default container for created archives and delivery ZIP |
| TAR | Yes | Used when creating TAR archives |
| 7Z | Yes | Common modern compression format |
| RAR | Partial | RAR creation is handled separately from 7-Zip |
| TAR.GZ, TAR.BZ2, TAR.XZ | Yes | Wrappered TAR operations |
| WIM, ISO | Specialized | ISO creation is handled separately; WIM has special behavior |

For reassembly, the repository also provides a merge path that sorts provided part files by filename and uses 7-Zip to reconstruct a single archive. This is useful when a user receives multiple part files and wants to combine them into one downloadable archive.

**Section sources**
- [engine.py:1-60](file://backend/tools/archives/engine.py#L1-L60)
- [engine.py:619-680](file://backend/tools/archives/engine.py#L619-L680)
- [router.py:292-320](file://backend/tools/archives/router.py#L292-L320)

## Chunk Sizing Mathematics
The frontend offers fixed part sizes in megabytes:

| Preset | Value | Typical Use Case |
|---|---:|---|
| 1 MB | 1 MB | Very small test archives or restrictive email attachments |
| 5 MB | 5 MB | Legacy attachment-friendly transfers |
| 10 MB | 10 MB | Conservative FTP or messaging uploads |
| 25 MB | 25 MB | Moderate restrictions |
| 50 MB | 50 MB | Many cloud upload limits |
| 100 MB | 100 MB | Medium-sized dataset chunks |
| 250 MB | 250 MB | Large dataset partitions |
| 500 MB | 500 MB | Email-friendly large attachments or moderate transfer limits |
| 700 MB | 700 MB | CD-R sized partition |
| 1 GB | 1024 MB | Large archive splitting |
| 2 GB | 2048 MB | Cross-platform storage compatibility |
| 4 GB | 4096 MB | FAT32 maximum file size limit |

### Estimated Number of Parts
Given an archive size in bytes and a chosen part size in MB:

1. Convert part size to bytes: `part_size_bytes = part_size_mb × 1024 × 1024`.
2. Estimate number of parts: `ceil(archive_size_bytes / part_size_bytes)`.
3. Final delivery size: approximately the sum of all part files plus ZIP overhead.

Examples:

| Archive Size | Chosen Part Size | Estimated Parts | Practical Guidance |
|---|---:|---:|---|
| 5 GB | 500 MB | ~10 | Suitable for many email providers that accept large attachments or allow multiple messages |
| 5 GB | 100 MB | ~50 | Good for FTP servers with 100–200 MB per-file limits |
| 5 GB | 10 MB | ~500 | Useful for distributed storage devices where each partition must remain small |
| 2 GB | 4 GB | 1 | No meaningful split occurs; the UI filters out options larger than the archive except for fallback behavior |

The frontend intentionally filters part sizes strictly smaller than the archive size, except when the archive is too small, in which case it still shows at least the smallest option so the user sees valid controls.

**Section sources**
- [archive_splitter.js:100-200](file://frontend/tools/archives/archive_splitter.js#L100-L200)
- [engine.py:520-560](file://backend/tools/archives/engine.py#L520-L560)

## Frontend User Interface
The splitter UI consists of:

- **Drop-zone integration**: When an archive is dropped, the tool validates the extension, shows a scan animation briefly, clears the default drop content, and renders the splitter-specific thumbnail.
- **Thumbnail card**: Displays the archive icon based on detected format, filename, formatted size, and a remove button.
- **Settings panel**:
  - Header showing formatted archive size.
  - Change-file button.
  - Part size dropdown populated from preset MB values filtered against the current archive size.
  - Optional output filename input.
  - Split Archive submit button.
- **CSS styling**: Defines colors, thumbnail layout, remove button, select dropdown, focus states, and responsive wrapping.

The CSS uses a custom color variable scoped to the splitter so the interface inherits the active tool’s accent color.

```mermaid
flowchart TD
    Drop["Archive dropped"] --> ShowThumb["Render thumbnail card"]
    ShowThumb --> ShowPanel["Render settings panel"]
    ShowPanel --> ChooseSize["Select part size from presets"]
    ChooseSize --> EnterName["Optionally enter output name"]
    EnterName --> ClickSubmit["Click Split Archive"]
    ClickSubmit --> SubmitRequest["POST /archives/split"]
```

**Diagram sources**
- [archive_splitter.js:1-200](file://frontend/tools/archives/archive_splitter.js#L1-L200)
- [archive_splitter.css:1-194](file://frontend/tools/archives/archive_splitter.css#L1-L194)

**Section sources**
- [archive_splitter.js:1-200](file://frontend/tools/archives/archive_splitter.js#L1-L200)
- [archive_splitter.css:1-194](file://frontend/tools/archives/archive_splitter.css#L1-L194)

## Backend Processing Pipeline
The backend pipeline separates HTTP handling, background execution, progress tracking, and native command invocation.

```mermaid
classDiagram
    class SplitRouter {
        +split(file, part_size_mb, output_filename)
        +_run_split_job(job_id, archive_bytes, original_filename, part_size_mb, output_stem)
    }

    class JobRegistry {
        +create_job()
        +set_progress(job_id, pct)
        +set_done(job_id, result, filename, media_type)
        +set_error(job_id, message)
        +cancel_job(job_id) bool
        +get_job_snapshot(job_id) dict
    }

    class ThreadPoolExecutor {
        +submit(task, *args)
    }

    class SplitEngine {
        +split_archive(archive_bytes, original_filename, part_size_mb, output_stem, progress, cancel_event)
    }

    class SSEProgress {
        +stream_progress(job_id)
        +download_result(job_id)
    }

    SplitRouter --> JobRegistry : "creates and updates"
    SplitRouter --> ThreadPoolExecutor : "submits job"
    ThreadPoolExecutor --> SplitEngine : "executes"
    SplitEngine --> JobRegistry : "reports progress"
    SSEProgress --> JobRegistry : "reads snapshot"
```

**Diagram sources**
- [router.py:246-292](file://backend/tools/archives/router.py#L246-L292)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [engine.py:520-619](file://backend/tools/archives/engine.py#L520-L619)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [router.py:246-292](file://backend/tools/archives/router.py#L246-L292)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [engine.py:520-619](file://backend/tools/archives/engine.py#L520-L619)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Progress Tracking and Cancellation
Progress tracking uses three cooperating mechanisms:

1. **Engine-level progress**: The split engine maps 7-Zip’s percentage output to a range between 10% and 82%, then adds packaging progress up to 99%.
2. **Job registry monitoring**: A background monitor thread increments visible progress for jobs stuck in long native phases, capping at 94% to avoid pretending work is finished before it is.
3. **SSE stream**: The frontend connects to `/api/progress/{job_id}` and reads events every 0.25 seconds until the job reaches `done` or `error`.

Cancellation flows through a threading event:
- The client calls the cancel endpoint.
- The registry marks the job cancelled and sets the cancel event.
- The underlying subprocess reader checks this event and terminates the child process when requested.

```mermaid
sequenceDiagram
    participant UI as "Frontend"
    participant SSE as "SSE Stream"
    participant Registry as "Job Registry"
    participant Reader as "Subprocess Reader"
    participant Process as "7-Zip Process"

    UI->>SSE: GET /api/progress/{job_id}
    SSE->>Registry: get_job_snapshot()
    Registry-->>SSE: {state, progress}
    SSE-->>UI: data event

    UI->>Registry: cancel_job(job_id)
    Registry->>Reader: cancel_event.set()
    Reader->>Process: terminate()
    Reader-->>Registry: raise ArchiveCancelled
    Registry-->>SSE: state=error, error="Operation cancelled."
```

**Diagram sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [engine.py:60-120](file://backend/tools/archives/engine.py#L60-L120)

**Section sources**
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [engine.py:60-120](file://backend/tools/archives/engine.py#L60-L120)

## Performance Considerations
- **External process I/O dominates**: Splitting delegates most work to 7-Zip, so CPU and disk throughput matter more than Python-side computation.
- **Temporary disk usage**: The implementation writes the source archive and all split parts to a temporary directory before packaging them into a delivery ZIP. Users should ensure sufficient free disk space, especially for very large archives.
- **Memory pattern**: The backend reads the entire uploaded archive into memory before writing it to disk. For extremely large files, available RAM can become a constraint even though 7-Zip streams the split work.
- **Worker pool size**: The background executor defaults to a bounded pool derived from CPU count, with sensible minimum and maximum values. Heavy concurrent archive operations can share workers, but excessive concurrency may contend for disk I/O.
- **Progress smoothing**: The job monitor prevents the UI from appearing frozen during long native phases by slowly advancing visible progress toward 94% while the real task continues.

[No sources needed since this section provides general guidance]

## Error Handling and Recovery
Common failure paths and their handling:

| Failure Mode | Behavior | Recovery Guidance |
|---|---|---|
| Empty archive | Raises a validation error | Verify the selected file is not zero bytes |
| 7-Zip not installed | Raises runtime error directing user to install the Media Module | Install the required module inside the application |
| No split parts produced | Raises runtime error after collecting outputs | Check disk permissions, temporary directory availability, and archive integrity |
| Failed to package delivery ZIP | Raises runtime error | Retry after freeing disk space or clearing temporary directories |
| Cancelled job | Sets job state to error with cancellation message | Start a new split operation if needed |
| SSE connection lost | Shows connection error | Restart the backend and retry the split |
| Unsupported or damaged archive | May surface as an error from 7-Zip or inspection logic | Test the archive with another tool or repair it first |

Interrupted splits do not leave partial results exposed to the user: the final deliverable is only the complete delivery ZIP returned by the engine. If a split fails mid-way, the temporary directory is cleaned up automatically.

**Section sources**
- [engine.py:520-619](file://backend/tools/archives/engine.py#L520-L619)
- [jobs.py:150-225](file://backend/jobs.py#L150-L225)
- [sse_progress.py:80-128](file://backend/routers/sse_progress.py#L80-L128)

## Practical Usage Examples

### Example 1: Split a 5 GB Archive into 500 MB Parts for Email Attachment Limits
- Select the 5 GB archive.
- Choose `500 MB` from the part size dropdown.
- Optionally provide an output name.
- Submit the split.
- Download the returned ZIP containing ten part files.
- Distribute the parts according to the receiving service’s rules.

Expected outcome: approximately ten part files, each around 500 MB.

### Example 2: Prepare Archives for FTP Transfers with 100 MB Restrictions
- Select the archive.
- Choose `100 MB` part size.
- Submit the operation.
- Upload each part individually to the FTP server.

This is useful when the FTP server enforces a strict per-file size limit.

### Example 3: Distribute Large Datasets Across Multiple Storage Devices
- Select the dataset archive.
- Choose a small part size such as `10 MB` or `50 MB`, depending on device filesystem limits.
- Split the archive.
- Copy each resulting part file to a different USB drive, SD card, or network share.
- Later, collect all parts and use the merge functionality to reassemble the original archive.

### Example 4: FAT32-Compatible Distribution
- Select the archive.
- Choose `4 GB` part size because FAT32 cannot store files larger than 4 GB.
- Split the archive.
- Transfer the resulting parts to FAT32-formatted storage.

[No sources needed since this section provides practical examples]

## Troubleshooting Guide

| Symptom | Likely Cause | Recommended Action |
|---|---|---|
| “7-Zip is unavailable” | Media Module or 7-Zip binary is missing | Install the Media Module as instructed by the application |
| “Selected archive file is empty” | Zero-byte file was submitted | Select a valid non-empty archive |
| “7-Zip did not produce any split parts” | Output generation failed | Check disk space, write permissions, and archive integrity |
| “Failed to package split parts” | Delivery ZIP creation failed | Clear temporary files and retry |
| Progress freezes near 94% | Native subprocess phase is long | Wait for the background monitor to advance; it caps visual progress until completion |
| SSE disconnects | Backend restarted or connection lost | Restart the backend and retry the operation |
| Result ZIP downloads but parts seem incomplete | One or more part files were not included | Verify the delivery ZIP contents and re-run the split |

**Section sources**
- [engine.py:520-619](file://backend/tools/archives/engine.py#L520-L619)
- [sse_progress.py:1-128](file://backend/routers/sse_progress.py#L1-L128)
- [jobs.py:150-225](file://backend/jobs.py#L150-L225)

## Conclusion
The archive splitting feature provides a reliable, locally executed way to divide large archives into manageable parts. The frontend makes it easy to pick a sensible chunk size, preview the operation, and track progress. The backend delegates the heavy lifting to 7-Zip, safely collects the generated parts, and returns them as a single ZIP delivery.

For optimal results:
- Choose part sizes aligned with your target system’s limits, such as email providers, FTP servers, or filesystems like FAT32.
- Ensure enough disk space for both the original archive and the temporary split artifacts.
- Keep all generated part files together when transferring or storing them.
- Use the merge functionality when you need to reassemble collected parts into one archive.

[No sources needed since this section summarizes without analyzing specific files]