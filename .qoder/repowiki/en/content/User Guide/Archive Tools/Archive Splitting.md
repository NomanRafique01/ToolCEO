# Archive Splitting

<cite>
**Referenced Files in This Document**   
- [engine.py](file://backend/tools/archives/engine.py)
- [router.py](file://backend/tools/archives/router.py)
- [archive_splitter.js](file://frontend/tools/archives/archive_splitter.js)
- [archive_splitter.css](file://frontend/tools/archives/archive_splitter.css)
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
This document explains ToolCEO’s archive splitting functionality: how large archives are divided into smaller, manageable chunks, how users configure split sizes, what naming and packaging conventions are used, and how reassembly works. It also covers supported source formats, output constraints, practical use cases such as email attachments and cloud storage limits, validation rules, and common troubleshooting steps.

The feature is implemented as a user-facing Archive Splitter tool in the frontend and a backend job that uses 7-Zip to split an input archive into equal-sized volume parts. The result is delivered as one ZIP file containing all the split parts, making downloads and transfers simpler for end users.

## Project Structure
The archive splitting capability spans three main areas:

- Frontend UI: drop zone, thumbnail preview, part-size selector, progress display, and download handling.
- Backend API: FastAPI route that accepts the archive, part size, and optional output name, then schedules a background job.
- Processing engine: 7-Zip-based logic that creates split volumes and packages them into a delivery ZIP.

```mermaid
graph TB
    User["User"]
    FE["Frontend<br/>Archive Splitter UI"]
    API["Backend API Router<br/>'/api/archives/split'"]
    Job["Background Job Executor"]
    Engine["Archive Engine<br/>split_archive()"]
    SevenZip["7-Zip Binary"]
    Download["Delivery ZIP<br/>(all parts)"]

    User --> FE
    FE --> API
    API --> Job
    Job --> Engine
    Engine --> SevenZip
    SevenZip --> Engine
    Engine --> Download
    Download --> FE
    FE --> User
```

**Diagram sources**
- [archive_splitter.js:245-342](file://frontend/tools/archives/archive_splitter.js#L245-L342)
- [router.py:262-283](file://backend/tools/archives/router.py#L262-L283)
- [engine.py:520-604](file://backend/tools/archives/engine.py#L520-L604)

**Section sources**
- [archive_splitter.js:1-342](file://frontend/tools/archives/archive_splitter.js#L1-L342)
- [archive_splitter.css:1-194](file://frontend/tools/archives/archive_splitter.css#L1-L194)
- [router.py:262-283](file://backend/tools/archives/router.py#L262-L283)
- [engine.py:520-604](file://backend/tools/archives/engine.py#L520-L604)

## Core Components

### Frontend Archive Splitter UI
The frontend provides:
- File selection restricted to recognized archive extensions.
- A thumbnail preview inside the drop zone.
- A settings panel with a part-size selector and optional output filename.
- Background job tracking via Server-Sent Events (SSE).
- Automatic download presentation after completion.

Key behaviors:
- Supported source formats include `.zip`, `.rar`, `.7z`, `.tar`, `.gz`, `.bz2`, `.xz`, `.cab`, `.iso`, `.dmg`, `.wim`, `.tar.gz`, `.tar.bz2`, and `.tar.xz`.
- Part sizes are offered as fixed MB options derived from common transfer and storage limits.
- If no valid option exists because the archive is very small, the smallest preset remains visible so the user can still submit.
- The default part size is chosen as the largest preset that fits within half the archive size; otherwise, the largest available preset is selected.
- The frontend sends `part_size_mb` and `output_filename` to the backend.

**Section sources**
- [archive_splitter.js:112-194](file://frontend/tools/archives/archive_splitter.js#L112-L194)
- [archive_splitter.js:236-244](file://frontend/tools/archives/archive_splitter.js#L236-L244)
- [archive_splitter.js:245-342](file://frontend/tools/archives/archive_splitter.js#L245-L342)
- [archive_splitter.css:1-194](file://frontend/tools/archives/archive_splitter.css#L1-L194)

### Backend Split Endpoint
The `/api/archives/split` endpoint:
- Accepts the uploaded archive file.
- Accepts `part_size_mb` as an integer number of megabytes, defaulting to 10.
- Accepts an optional `output_filename`; if omitted, the original filename stem is used.
- Schedules a background job through the shared job executor.
- Returns a `job_id` immediately with HTTP 202.

Progress and errors are reported through SSE and the shared job store rather than directly over the upload response.

**Section sources**
- [router.py:262-283](file://backend/tools/archives/router.py#L262-L283)

### Archive Splitting Engine
The engine’s `split_archive` function performs the actual work:
- Validates that the archive is not empty.
- Locates the installed 7-Zip binary; if unavailable, it raises an error indicating the Media Module must be installed.
- Converts `part_size_mb` to bytes and ensures at least 1 MB per part.
- Cleans the output stem by removing known archive extensions.
- Writes the input archive into a temporary directory.
- Uses 7-Zip with the `-v<size>b` flag to create split volumes under a `parts` subdirectory.
- Collects generated volume files.
- Packages all parts into a single delivery ZIP named `<stem>_parts.zip`.
- Reads the delivery ZIP into memory and returns its bytes, filename, and MIME type.

```mermaid
flowchart TD
    Start["split_archive(archive_bytes, original_filename, part_size_mb, output_stem)"] --> Validate["Validate non-empty archive"]
    Validate --> Find7Z["Find 7-Zip executable"]
    Find7Z --> ConvertSize["Convert part_size_mb to bytes<br/>minimum 1 MB"]
    ConvertSize --> CleanStem["Remove known archive extension from output stem"]
    CleanStem --> TempDir["Create temporary directory"]
    TempDir --> WriteInput["Write input archive to temp path"]
    WriteInput --> InvokeSplit["Run 7-Zip 'a -tzip -v<size>b'"]
    InvokeSplit --> GatherParts["Collect *.zip.* volume files"]
    GatherParts --> Package["Package all parts into '<stem>_parts.zip'"]
    Package --> ReadPayload["Read delivery ZIP into memory"]
    ReadPayload --> Return["Return payload, filename, media_type"]
```

**Diagram sources**
- [engine.py:520-604](file://backend/tools/archives/engine.py#L520-L604)

**Section sources**
- [engine.py:520-604](file://backend/tools/archives/engine.py#L520-L604)

## Architecture Overview
The splitting workflow is asynchronous:

1. The user selects an archive and chooses a part size.
2. The frontend uploads the archive to `/api/archives/split`.
3. The backend schedules a background job and returns a `job_id`.
4. The frontend opens an SSE connection to `/api/progress/{jobId}`.
5. The backend runs `split_archive`, which calls 7-Zip to produce split volumes.
6. All volumes are packaged into a delivery ZIP.
7. The frontend receives the final job state and displays a downloadable file.

```mermaid
sequenceDiagram
    participant U as "User"
    participant FE as "Frontend<br/>archive_splitter.js"
    participant API as "Router<br/>'/api/archives/split'"
    participant JOB as "Job Executor"
    participant ENG as "Engine<br/>split_archive()"
    participant Z as "7-Zip"

    U->>FE: Select archive and part size
    FE->>API: POST multipart/form-data<br/>file, part_size_mb, output_filename
    API-->>FE: 202 {job_id}
    FE->>API: GET /api/progress/{jobId} (SSE)
    API->>JOB: Submit split job
    JOB->>ENG: split_archive(...)
    ENG->>Z: Create split volumes with -v
    Z-->>ENG: Volume files
    ENG->>ENG: Package volumes into delivery ZIP
    ENG-->>JOB: Delivery ZIP bytes, filename
    JOB-->>API: Progress updates and final state
    API-->>FE: SSE events
    FE-->>U: Show download for '<stem>_parts.zip'
```

**Diagram sources**
- [archive_splitter.js:245-342](file://frontend/tools/archives/archive_splitter.js#L245-L342)
- [router.py:262-283](file://backend/tools/archives/router.py#L262-L283)
- [engine.py:520-604](file://backend/tools/archives/engine.py#L520-L604)

## Detailed Component Analysis

### Split Algorithms
ToolCEO uses 7-Zip’s volume-splitting mechanism rather than implementing byte-level chunking in Python. The process is:

1. **Volume creation**: 7-Zip is invoked with `-v<size>b`, where `<size>` is calculated from the user’s chosen megabyte value. This produces sequential volume files.
2. **Output base path**: The volumes are written under a temporary `parts` directory with a base name derived from the cleaned output stem plus `.zip`.
3. **Part collection**: After invocation, the engine looks for files matching the expected pattern. If no suffixed parts exist, it checks for a single file without the numeric suffix.
4. **Delivery packaging**: All collected parts are archived into one ZIP file named `<stem>_parts.zip`.

This approach means the “split algorithm” is delegated to 7-Zip, while ToolCEO manages input validation, temporary files, progress reporting, cancellation propagation, and delivery packaging.

```mermaid
flowchart TD
    Input["Input archive bytes"] --> SizeCalc["Compute part_size_bytes = max(1, part_size_mb) * 1024 * 1024"]
    SizeCalc --> StemClean["Clean output stem"]
    StemClean --> TempPath["Create temp directory and write input"]
    TempPath --> SplitCmd["7-Zip 'a -tzip -v{bytes}b'"]
    SplitCmd --> Volumes["Generate .zip.001, .zip.002, ..."]
    Volumes --> PackageCmd["7-Zip package all volumes"]
    PackageCmd --> Delivery["'<stem>_parts.zip'"]
```

**Diagram sources**
- [engine.py:520-604](file://backend/tools/archives/engine.py#L520-L604)

**Section sources**
- [engine.py:520-604](file://backend/tools/archives/engine.py#L520-L604)

### File Naming Conventions
- **Split volume files**: Generated by 7-Zip under the temporary `parts` directory. Their exact names depend on the base path supplied to 7-Zip, but they follow the standard volume pattern with numeric suffixes.
- **Delivery ZIP**: Named `<stem>_parts.zip`, where `<stem>` is the cleaned output name provided by the frontend or derived from the original archive filename.
- **Stem cleaning**: Both frontend and backend remove known archive extensions before computing the stem. This prevents double extensions like `backup.zip_parts.zip`.

Important constraint: the frontend allows arbitrary output filenames up to a length limit, but the backend derives the final delivery name using the cleaned stem. Users should avoid excessively long or unsafe filenames.

**Section sources**
- [archive_splitter.js:245-342](file://frontend/tools/archives/archive_splitter.js#L245-L342)
- [engine.py:520-604](file://backend/tools/archives/engine.py#L520-L604)

### Reassembly Requirements
Split archives produced by this feature are meant to be reassembled using tools that understand the same volume format. In practice:
- The backend includes a merge operation for multi-part archives, accepting multiple part files and producing a single archive.
- The merge logic sorts parts by filename before merging and strips numeric part suffixes when determining the output stem.
- Because the delivery ZIP contains all parts together, successful reassembly requires keeping all part files intact and submitting them in order.

For end users, the safest reassembly flow is to keep the entire `<stem>_parts.zip` bundle and extract it, or to use ToolCEO’s merge endpoint if the parts were separated later.

**Section sources**
- [router.py:285-340](file://backend/tools/archives/router.py#L285-L340)
- [engine.py:520-604](file://backend/tools/archives/engine.py#L520-L604)

### Supported Source Formats and Output Constraints
- **Supported source formats for splitting**: `.zip`, `.rar`, `.7z`, `.tar`, `.gz`, `.bz2`, `.xz`, `.cab`, `.iso`, `.dmg`, `.wim`, `.tar.gz`, `.tar.bz2`, `.tar.xz`.
- **Output constraint**: The backend always delivers a ZIP file containing the split parts. The underlying split volumes are created using 7-Zip’s ZIP-compatible volume mechanism.
- **Minimum part size**: At least 1 MB per part.
- **Maximum part size**: Determined by the frontend’s preset list; there is no explicit hard cap in the split engine beyond system and 7-Zip limitations.
- **Empty archive handling**: An empty input raises a validation error.
- **Missing 7-Zip**: Raises a runtime error directing users to install the Media Module.

**Section sources**
- [archive_splitter.js:236-244](file://frontend/tools/archives/archive_splitter.js#L236-L244)
- [engine.py:520-604](file://backend/tools/archives/engine.py#L520-L604)

### Practical Examples

#### Email Attachments
Email systems often limit individual attachments to around 25 MB. For a large archive:
- Choose a part size near the email provider’s limit, such as 25 MB.
- Send each part as a separate email attachment.
- Keep all parts together and reassemble them using a compatible tool or ToolCEO’s merge endpoint.

#### Cloud Storage Upload Limits
Some cloud services restrict single-file upload size or impose quotas per object. By splitting into parts below those limits:
- Use a part size slightly below the service’s maximum allowed object size.
- Upload each part independently.
- Store the parts together in a folder and rename or reassemble them later.

#### Transfer Optimization
Smaller files can be more resilient to interrupted transfers:
- Choose a part size that balances upload reliability with convenience.
- For unstable connections, prefer smaller parts.
- For fewer files to manage, choose larger parts while staying within platform limits.

[No sources needed since this section provides general guidance]

## Dependency Analysis
The splitting feature has clear layering:

```mermaid
graph LR
    FE_JS["archive_splitter.js"] --> API_ROUTE["router.py '/split'"]
    API_ROUTE --> ENGINE_PY["engine.py 'split_archive'"]
    ENGINE_PY --> EXTERNAL["7-Zip binary"]
```

- The frontend depends only on the HTTP API and SSE endpoints.
- The router depends on the engine and the shared job infrastructure.
- The engine depends on the external 7-Zip binary and temporary filesystem operations.

There are no circular dependencies between these layers.

**Diagram sources**
- [archive_splitter.js:245-342](file://frontend/tools/archives/archive_splitter.js#L245-L342)
- [router.py:262-283](file://backend/tools/archives/router.py#L262-L283)
- [engine.py:520-604](file://backend/tools/archives/engine.py#L520-L604)

**Section sources**
- [archive_splitter.js:245-342](file://frontend/tools/archives/archive_splitter.js#L245-L342)
- [router.py:262-283](file://backend/tools/archives/router.py#L262-L283)
- [engine.py:520-604](file://backend/tools/archives/engine.py#L520-L604)

## Performance Considerations
- **Asynchronous processing**: Large archives are processed in background jobs, preventing the frontend from blocking during splitting.
- **Memory usage**: The engine reads the entire input archive into memory and writes intermediate files to a temporary directory. Very large archives may consume significant RAM and disk space.
- **I/O-bound operations**: Splitting and repackaging rely heavily on disk I/O and 7-Zip performance.
- **Cancellation**: The engine supports cancellation through a cancel event, terminating the subprocess when requested.
- **Progress reporting**: Progress is updated from 7-Zip output and internal checkpoints, giving reasonable feedback during long splits.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

| Symptom | Likely Cause | Resolution |
|---|---|---|
| “Selected archive file is empty.” | The uploaded archive has zero bytes. | Re-upload a valid archive file. |
| “7-Zip is unavailable. Install the Media Module first.” | The backend cannot locate the 7-Zip binary. | Install the required Media Module or ensure 7-Zip is properly configured. |
| “7-Zip did not produce any split parts.” | The split command failed or produced unexpected output. | Check the input archive integrity and try again. |
| “Failed to package split parts.” | Packaging the volume files into the delivery ZIP failed. | Retry the split; verify temporary disk space and permissions. |
| No progress updates or connection lost. | SSE connection dropped or backend is unreachable. | Reload the page, ensure the server is running, and retry. |
| Downloaded ZIP contains no usable parts. | Parts were separated after download or renamed incorrectly. | Keep all parts together and preserve their original order. |
| Reassembly fails. | Missing parts, wrong order, or incompatible merger tool. | Resubmit all parts in order to ToolCEO’s merge endpoint or use a compatible archive tool. |

Validation and error handling occur at multiple points:
- Frontend validates archive extensions before submission.
- Backend validates non-empty archives and missing 7-Zip.
- Engine validates generated parts and delivery ZIP presence.
- Router maps backend exceptions to job errors reported through SSE.

**Section sources**
- [archive_splitter.js:236-244](file://frontend/tools/archives/archive_splitter.js#L236-L244)
- [engine.py:520-604](file://backend/tools/archives/engine.py#L520-L604)
- [router.py:262-283](file://backend/tools/archives/router.py#L262-L283)

## Conclusion
ToolCEO’s archive splitting feature provides a straightforward way to divide large archives into configurable, equal-sized parts. The frontend exposes a simple interface for choosing part sizes and optional output names, while the backend delegates volume creation to 7-Zip and packages all parts into a single downloadable ZIP. Supported source formats cover common archive types, and the minimum part size is enforced at 1 MB.

For reliable results:
- Use part sizes appropriate to your email, cloud, or transfer constraints.
- Keep all part files together and preserve their order.
- Reassemble using ToolCEO’s merge endpoint or a compatible archive tool.
- Ensure 7-Zip is installed and the archive is not empty before splitting.