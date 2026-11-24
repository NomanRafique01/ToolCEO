# eBook Tools

<cite>
**Referenced Files in This Document**
- [router.py](file://backend/tools/ebooks/router.py)
- [calibre_engine.py](file://backend/tools/ebooks/utils/calibre_engine.py)
- [pdf_epub_engine.py](file://backend/tools/ebooks/utils/pdf_epub_engine.py)
- [ebook_base.js](file://frontend/tools/ebooks/shared/ebook_base.js)
- [ebook_base.css](file://frontend/tools/ebooks/shared/ebook_base.css)
- [ebooks.js](file://frontend/scripts/ebooks.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Supported Conversion Matrix](#supported-conversion-matrix)
7. [User Interface and Workflow](#user-interface-and-workflow)
8. [Calibre Integration and Complex Transformations](#calibre-integration-and-complex-transformations)
9. [Metadata, Quality, and Format-Specific Considerations](#metadata-quality-and-format-specific-considerations)
10. [Common Workflows](#common-workflows)
11. [Batch Processing eBook Collections](#batch-processing-ebook-collections)
12. [Troubleshooting Guide](#troubleshooting-guide)
13. [Conclusion](#conclusion)

## Introduction
ToolCEO’s eBook tools provide a focused conversion layer for seven eBook formats: PDF, EPUB, MOBI, AZW3, FB2, TXT, and RTF. The system exposes 42 conversion paths through the user interface, while the backend implements a six-way conversion matrix that governs which source-to-target pairs are actually allowed. Conversions are executed asynchronously by the backend using Calibre’s `ebook-convert` engine, with special-purpose semantic engines improving PDF conversions to EPUB, TXT, and Kindle formats.

The frontend presents seven format cards and per-format target cards. Users select a source file, optionally customize the output filename, submit the job, watch SSE-driven progress, and download the converted eBook.

## Project Structure
The eBook feature is split between backend Python modules and frontend JavaScript/CSS files:

- Backend router: HTTP endpoint, job submission, MIME mapping, temp directory cleanup, and progress tweening.
- Calibre engine: binary resolution, environment isolation, format validation, Calibre subprocess orchestration, EPUB title fixes, and PDF cover extraction helpers.
- PDF semantic engine: layout-aware PDF analysis and EPUB/TXT generation without relying on Calibre’s default PDF path.
- Frontend eBook UI: format picker, per-format conversion cards, shared settings panel, thumbnail preview, SSE progress, and download handling.
- Shared eBook styles: reusable drop-zone thumbnails, settings panel, theme color injection, and responsive layout.

```mermaid
graph TB
    FE_UI["Frontend eBook UI<br/>ebooks.js + ebook_base.js"] --> API["Backend Router<br/>/api/ebooks/convert"]
    API --> JOB["Job Store + Thread Pool"]
    JOB --> CALIBRE["Calibre Engine<br/>calibre_engine.py"]
    CALIBRE --> PDF_ENGINE["PDF Semantic Engine<br/>pdf_epub_engine.py"]
    CALIBRE --> CALIBRE_BIN["Calibre ebook-convert Binary"]
    CALIBRE --> WORKDIR[".runtime/ebooks Job Directory"]
    API --> SSE["SSE Progress Endpoint"]
    FE_UI <-- SSE <-- API
```

**Diagram sources**
- [router.py:1-200](file://backend/tools/ebooks/router.py#L1-L200)
- [calibre_engine.py:200-500](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L500)
- [ebook_base.js:200-371](file://frontend/tools/ebooks/shared/ebook_base.js#L200-L371)
- [ebooks.js:1-425](file://frontend/scripts/ebooks.js#L1-L425)

**Section sources**
- [router.py:1-200](file://backend/tools/ebooks/router.py#L1-L200)
- [calibre_engine.py:200-500](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L500)
- [ebook_base.js:1-200](file://frontend/tools/ebooks/shared/ebook_base.js#L1-L200)
- [ebooks.js:1-200](file://frontend/scripts/ebooks.js#L1-L200)

## Core Components
- **eBook Router**: Accepts uploaded files, validates input/target formats, creates an asynchronous job, writes bytes to a temporary directory, launches Calibre or a fast-path engine, streams progress, stores the final result, and cleans up temp files.
- **Calibre Engine**: Resolves the `ebook-convert` binary from bundled resources or system PATH, isolates Calibre runtime directories, validates supported conversion pairs, runs conversions, parses Calibre progress lines, and applies post-processing such as EPUB title fixes and MOBI HTML repairs.
- **PDF Semantic Engine**: Replaces Calibre’s default PDF pipeline with layout analysis using pdfplumber and PyMuPDF, builds semantic blocks (headings, paragraphs, lists, tables, code), and generates EPUB3 or ASCII-table TXT output. It also supports extracting covers and generating structured HTML intermediaries for Kindle outputs.
- **Frontend eBook Base**: Provides file validation by extension, thumbnail display for PDFs, settings panel with optional output filename, form submission to `/api/ebooks/convert`, SSE progress consumption, error display, and download presentation.
- **Frontend eBook Index**: Defines the seven format cards and the 42 visible conversion cards shown to users, along with per-format labels, descriptions, and theme colors.

**Section sources**
- [router.py:1-260](file://backend/tools/ebooks/router.py#L1-L260)
- [calibre_engine.py:200-500](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L500)
- [pdf_epub_engine.py:1-200](file://backend/tools/ebooks/utils/pdf_epub_engine.py#L1-L200)
- [ebook_base.js:1-200](file://frontend/tools/ebooks/shared/ebook_base.js#L1-L200)
- [ebooks.js:1-200](file://frontend/scripts/ebooks.js#L1-L200)

## Architecture Overview
The eBook conversion flow is event-driven and stateless at the HTTP level:

1. User selects an eBook tool and drops or chooses a file.
2. Frontend validates the file extension against the selected source format.
3. Frontend shows a scan-style placeholder, then a thumbnail and settings panel.
4. User submits conversion with an optional output filename.
5. Backend creates a job, validates formats, and enqueues `_run_job`.
6. Worker writes the input file, calls `run_conversion`, streams progress, reads the output, marks the job done, and returns it through the SSE progress endpoint.
7. Frontend updates a progress ring, switches to download when complete, and allows resetting the tool after download.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend eBook UI"
    participant API as "Router /api/ebooks/convert"
    participant Worker as "Thread Pool Worker"
    participant Engine as "Calibre Engine"
    participant PDF as "PDF Semantic Engine"
    participant Calibre as "ebook-convert"

    User->>FE: Select eBook tool and file
    FE->>FE: Validate extension and show settings
    FE->>API: POST convert(file, target_format, output_filename)
    API->>API: Validate formats and create job
    API->>Worker: Submit _run_job
    Worker->>Engine: run_conversion(input_path, output_path, target_format)
    alt PDF → EPUB or TXT
        Engine->>PDF: convert_pdf_to_epub() or convert_pdf_to_txt()
        PDF-->>Engine: Output file created
    else Other supported conversion
        Engine->>Calibre: Start ebook-convert process
        Calibre-->>Engine: stdout progress lines
    end
    Engine-->>Worker: Streamed progress
    Worker->>API: set_done(job_id, result_bytes, filename, mime_type)
    API-->>FE: SSE progress events
    FE->>FE: Update progress ring
    FE->>FE: Show download when state is done
```

**Diagram sources**
- [router.py:1-200](file://backend/tools/ebooks/router.py#L1-L200)
- [calibre_engine.py:200-500](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L500)
- [ebook_base.js:200-371](file://frontend/tools/ebooks/shared/ebook_base.js#L200-L371)

## Detailed Component Analysis

### eBook Router
The router defines the `/api/ebooks/convert` endpoint. It accepts:
- A file upload.
- A target format string.
- An optional output filename.

It derives the source format from the uploaded filename extension, normalizes the target format, validates the pair, constructs the output filename, creates a background job, and returns a `job_id`. The worker function handles temp directory creation, Calibre invocation, progress streaming, output reading, MIME mapping, job completion, and cleanup.

Key responsibilities:
- Format normalization and validation delegation.
- Temporary job directory management under `.runtime/ebooks`.
- Mapping Calibre percentage checkpoints to a smooth display range.
- Handling missing output files as errors.
- Cleaning up temp directories regardless of success or failure.

```mermaid
flowchart TD
    Start(["POST /api/ebooks/convert"]) --> ReadFile["Read uploaded bytes"]
    ReadFile --> DeriveFormat["Derive input format from extension"]
    DeriveFormat --> ValidatePair["Validate input→target pair"]
    ValidatePair --> BuildOutput["Build output filename"]
    BuildOutput --> CreateJob["Create job and enqueue worker"]
    CreateJob --> ReturnID["Return 202 with job_id"]
    subgraph Worker
        WriteInput["Write input to temp dir"]
        RunConversion["Call calibre_engine.run_conversion"]
        StreamProgress["Stream progress via stream_progress"]
        ReadOutput["Read output file"]
        MarkDone["Mark job done with bytes, filename, MIME"]
        Cleanup["Cleanup temp files"]
    end
    ReturnID --> Worker
```

**Diagram sources**
- [router.py:1-200](file://backend/tools/ebooks/router.py#L1-L200)
- [router.py:201-260](file://backend/tools/ebooks/router.py#L201-L260)

**Section sources**
- [router.py:1-200](file://backend/tools/ebooks/router.py#L1-L200)
- [router.py:201-260](file://backend/tools/ebooks/router.py#L201-L260)

### Calibre Engine
The Calibre engine centralizes all Calibre-related behavior. Its main concerns are:

- **Binary Resolution**: Looks for Calibre through platform tools, bundled resources, or system PATH.
- **Runtime Isolation**: Creates per-job Calibre config, cache, and temp directories so conversions do not pollute user profiles.
- **Format Validation**: Enforces the internal `_SUPPORTED` conversion matrix.
- **Conversion Orchestration**: Chooses between custom PDF engines and Calibre’s `ebook-convert`.
- **Progress Parsing**: Extracts integer percentages from Calibre stdout lines.
- **Post-Processing**: Fixes EPUB `<title>` tags and repairs MOBI-extracted HTML artifacts.
- **Cover Extraction**: Optionally extracts the first page of a PDF as a JPEG cover.

The engine also includes a small fast-path generator for creating valid EPUB files directly from plain text when Calibre is not needed.

```mermaid
classDiagram
    class CalibreEngine {
        +get_calibre_binary() Optional~string~
        +validate_formats(input_fmt, output_fmt) void
        +run_conversion(input_path, output_path, target_format, original_stem, progress_cb) Process
        +stream_progress(process) Generator~int~
        +fix_epub_html_titles(epub_path, clean_title) void
        +fix_mobi_extracted_html(html) string
        +fix_mobi_html_in_epub(epub_path) void
        +extract_pdf_cover(pdf_path, dest_dir) Optional~string~
        +cleanup_temp_files(*paths) void
        +get_ebook_runtime_dir() Path
    }
    class PDFSemanticEngine {
        +convert_pdf_to_epub(pdf_path, epub_path, title, cover_path, progress_cb) void
        +convert_pdf_to_txt(pdf_path, txt_path, title, progress_cb) void
    }
    CalibreEngine --> PDFSemanticEngine : "uses for PDF→EPUB/PDF→TXT/PDF→Kindle"
```

**Diagram sources**
- [calibre_engine.py:200-500](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L500)
- [pdf_epub_engine.py:1-200](file://backend/tools/ebooks/utils/pdf_epub_engine.py#L1-L200)

**Section sources**
- [calibre_engine.py:200-500](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L500)

### PDF Semantic Engine
The PDF semantic engine replaces Calibre’s default PDF conversion path. It performs layout-aware parsing and produces semantically richer outputs than raw PDF-to-text pipelines.

Key capabilities:
- Text block classification into headings, paragraphs, list items, code blocks, tables, and images.
- Inline style detection including bold, italic, underline, strikethrough, subscript/superscript, and font metadata.
- EPUB3 generation with OPF, XHTML content, navigation document, and table-of-contents structure.
- TXT generation that renders tables as ASCII grid tables instead of flattened tokens.
- Cover extraction from the first PDF page.
- Structured HTML intermediary used when converting PDF to MOBI/AZW3 via Calibre.

Complexity considerations:
- Layout analysis depends on PDF quality and embedded fonts. Scanned PDFs without selectable text will have limited semantic recovery.
- Tables with complex spanning cells may require manual review after conversion.
- Large PDFs can be memory-intensive due to glyph-level and image processing.

**Section sources**
- [pdf_epub_engine.py:1-200](file://backend/tools/ebooks/utils/pdf_epub_engine.py#L1-L200)
- [calibre_engine.py:200-500](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L500)

### Frontend eBook UI
The frontend separates two concerns:
- The format picker and per-format conversion card registry live in `ebooks.js`.
- The shared file-handling, settings panel, submission, and SSE progress logic live in `ebook_base.js`.

Responsibilities:
- Render seven top-level eBook format cards.
- Render per-source target conversion cards.
- Validate file extensions before submission.
- Show a thumbnail for PDFs using offline PDF info.
- Display a settings panel with file size, change-file button, optional output filename, and submit button.
- Submit a multipart form to the backend.
- Connect to SSE progress and update a background job bar.
- Present the downloaded file and allow resetting the tool state.

```mermaid
flowchart TD
    SelectTool["Select eBook tool"] --> PickFile["Pick or drop eBook file"]
    PickFile --> ValidateExt{"Extension matches source format?"}
    ValidateExt -->|No| Warn["Show invalid format warning"]
    ValidateExt -->|Yes| ShowThumb["Show PDF thumbnail if applicable"]
    ShowThumb --> Settings["Show settings panel"]
    Settings --> Submit["Submit conversion"]
    Submit --> SSE["Connect to SSE progress"]
    SSE --> Running["Update progress ring"]
    Running --> Done{"State is done?"}
    Done -->|Yes| Download["Show download link"]
    Done -->|No| Running
    SSE --> Error{"Error or lost connection?"}
    Error -->|Yes| ShowError["Show error message"]
```

**Diagram sources**
- [ebooks.js:1-425](file://frontend/scripts/ebooks.js#L1-L425)
- [ebook_base.js:1-200](file://frontend/tools/ebooks/shared/ebook_base.js#L1-L200)
- [ebook_base.js:200-371](file://frontend/tools/ebooks/shared/ebook_base.js#L200-L371)

**Section sources**
- [ebooks.js:1-425](file://frontend/scripts/ebooks.js#L1-L425)
- [ebook_base.js:1-200](file://frontend/tools/ebooks/shared/ebook_base.js#L1-L200)
- [ebook_base.js:200-371](file://frontend/tools/ebooks/shared/ebook_base.js#L200-L371)
- [ebook_base.css:1-200](file://frontend/tools/ebooks/shared/ebook_base.css#L1-L200)

## Supported Conversion Matrix
The user interface advertises 42 conversion cards across seven source formats. However, the backend enforces a six-way conversion matrix. The supported source formats and their allowed targets are defined in the Calibre engine:

| Source | Allowed Targets |
| --- | --- |
| PDF | EPUB, MOBI, AZW3, FB2, TXT, RTF |
| EPUB | PDF, MOBI, AZW3, FB2, TXT, RTF |
| MOBI | PDF, EPUB, AZW3, FB2, TXT, RTF |
| AZW3 | PDF, EPUB, MOBI, FB2, TXT, RTF |
| FB2 | PDF, EPUB, MOBI, TXT, RTF, AZW3 |
| TXT | PDF, EPUB, MOBI, RTF, FB2, AZW3 |
| RTF | PDF, EPUB, MOBI, TXT, FB2, AZW3 |

Notes:
- The matrix is symmetric in most cases but excludes some combinations depending on source format support.
- The router raises a validation error when the requested pair is not allowed.
- Some UI cards may appear more numerous because they represent distinct user-facing paths, even though the backend matrix controls actual execution.

**Section sources**
- [calibre_engine.py:200-500](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L500)
- [router.py:201-260](file://backend/tools/ebooks/router.py#L201-L260)
- [ebooks.js:1-425](file://frontend/scripts/ebooks.js#L1-L425)

## User Interface and Workflow
The eBook UI is designed around simplicity:

1. **Format Selection**: Choose one of seven format cards: PDF, EPUB, MOBI, FB2, TXT, RTF, AZW3.
2. **Target Selection**: Each source format shows available target conversion cards.
3. **File Upload**: Drop or browse for a file. For PDFs, the frontend attempts to generate a thumbnail offline.
4. **Settings Panel**: Shows file size, allows changing the file, lets the user type an optional output filename, and provides a submit button labeled according to the active tool.
5. **Submission**: Sends a multipart form with `file`, `target_format`, and `output_filename`.
6. **Progress**: Uses Server-Sent Events to receive `{state, progress, error, filename}` messages and updates a progress ring.
7. **Download**: On success, shows a download card with the final filename and allows resetting the tool.

Quality and metadata handling in the UI:
- There is no explicit quality slider or advanced metadata editor in the shared eBook base.
- The only user-configurable option is the optional output filename.
- Metadata preservation is primarily handled by the backend Calibre engine and PDF semantic engine rather than by a dedicated UI control.

**Section sources**
- [ebook_base.js:1-200](file://frontend/tools/ebooks/shared/ebook_base.js#L1-L200)
- [ebook_base.js:200-371](file://frontend/tools/ebooks/shared/ebook_base.js#L200-L371)
- [ebook_base.css:1-200](file://frontend/tools/ebooks/shared/ebook_base.css#L1-L200)
- [ebooks.js:1-425](file://frontend/scripts/ebooks.js#L1-L425)

## Calibre Integration and Complex Transformations
Calibre is the core transformation engine. ToolCEO does not reimplement every conversion; instead, it orchestrates `ebook-convert` while adding specialized handling for problematic PDF workflows.

### Binary Resolution Strategy
The backend prefers:
1. Platform tools discovery.
2. Bundled binaries under `resources/calibre/<platform>/`.
3. System PATH lookup.

If none is found, conversions requiring Calibre raise a runtime error instructing the user to install Calibre or provide the bundled binary.

### Runtime Isolation
To avoid permission failures, especially on Windows where Calibre may try to write into user profile directories, the engine redirects:
- `CALIBRE_CONFIG_DIRECTORY`
- `CALIBRE_CACHE_DIRECTORY`
- `TMP`
- `TEMP`

These point to per-job directories under `.runtime/ebooks/.calibre-runtime`, keeping conversions portable and safe for Electron, tests, and restricted environments.

### Specialized PDF Paths
Instead of letting Calibre handle all PDF conversions:
- **PDF → EPUB**: Uses the PDF semantic engine directly.
- **PDF → TXT**: Uses the PDF semantic engine to produce readable ASCII-table text.
- **PDF → MOBI/AZW3**: Generates an intermediate EPUB/HTML structure with proper headings and tables, then passes it to Calibre with Kindle-oriented options.

This reduces common problems like flattened tables, lost monospace formatting, and poor semantic structure in Kindle outputs.

```mermaid
flowchart TD
    InputPDF["PDF Input"] --> Decision{"Target Format"}
    Decision -->|EPUB| SemEPUB["PDF Semantic Engine → EPUB3"]
    Decision -->|TXT| SemTXT["PDF Semantic Engine → ASCII Table TXT"]
    Decision -->|MOBI| Bridge["Semantic HTML/EPUB Intermediate"]
    Decision -->|AZW3| Bridge
    Bridge --> CalibreConvert["Calibre ebook-convert with Kindle options"]
    SemEPUB --> OutputEPUB["EPUB Output"]
    SemTXT --> OutputTXT["TXT Output"]
    CalibreConvert --> OutputKindle["MOBI or AZW3 Output"]
```

**Diagram sources**
- [calibre_engine.py:200-500](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L500)
- [pdf_epub_engine.py:1-200](file://backend/tools/ebooks/utils/pdf_epub_engine.py#L1-L200)

**Section sources**
- [calibre_engine.py:200-500](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L500)

## Metadata, Quality, and Format-Specific Considerations

### Metadata Preservation
- **EPUB Title Fixing**: After EPUB conversion, the engine can replace leaked temporary paths in `<title>` tags with a cleaned original filename stem.
- **Simple EPUB Generation from TXT**: When creating EPUB directly from plain text, the engine writes DC metadata including identifier, title, language, and modified timestamp.
- **PDF Cover Extraction**: For PDF inputs, the engine attempts to extract the first page as a JPEG cover and attaches it during EPUB generation.

Users should verify generated EPUB metadata in an EPUB reader or validator if precise library metadata is required.

### Quality Settings
The current shared eBook UI does not expose explicit quality sliders. Quality is influenced by:
- PDF layout quality and text availability.
- Font embedding and symbol encoding in the source PDF.
- Table complexity and nested structures.
- Calibre’s built-in conversion defaults and the Kindle-oriented options used for PDF→MOBI/AZW3.

For higher fidelity:
- Prefer source documents with selectable text rather than scanned images.
- Use well-structured PDFs with clear heading and paragraph styling.
- Review tables and code blocks after conversion.
- For EPUB libraries, validate metadata separately if automatic title extraction is insufficient.

### Format-Specific Notes
- **PDF**: Best converted to EPUB or TXT through the semantic engine. Scanned PDFs may lose structure.
- **EPUB**: Good source for reflowable conversion; metadata-rich EPUBs preserve more information.
- **MOBI**: Legacy Amazon format; newer Kindle devices prefer AZW3/KF8.
- **AZW3**: Modern Kindle KF8 format; preferred over MOBI when targeting recent Kindles.
- **FB2**: FictionBook 2 format popular in Eastern Europe; suitable for regional e-readers.
- **TXT**: Plain text extraction; useful for searching, indexing, or simple editing.
- **RTF**: Rich text format; suitable for word processors and legacy document workflows.

**Section sources**
- [calibre_engine.py:200-500](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L500)
- [pdf_epub_engine.py:1-200](file://backend/tools/ebooks/utils/pdf_epub_engine.py#L1-L200)

## Common Workflows

### Convert Library Books Between Formats
Typical workflow:
1. Open the eBook tools page.
2. Select the source format card matching your library book.
3. Choose the desired target format card.
4. Drop or select the eBook file.
5. Optionally rename the output file.
6. Submit and wait for the progress ring to complete.
7. Download the converted eBook.

This works for any allowed pair in the backend conversion matrix.

### Prepare eBooks for Different E-Readers
- **Kindle Devices**: Prefer AZW3 for modern Kindles. For older devices, MOBI may still be relevant.
- **General Readers**: EPUB is the widely supported reflowable standard.
- **Regional Readers**: FB2 is appropriate for platforms supporting FictionBook 2.
- **Archival or Search Workflows**: TXT preserves searchable text without formatting dependencies.

### Batch Process eBook Collections
The current shared frontend component processes one file at a time. To batch-process:
- Repeat the conversion workflow for each file in the collection.
- If automating through the API, iterate uploads, track job IDs, poll progress, and download results sequentially or concurrently.
- Be aware that the backend uses a thread pool for jobs, but the shared UI is single-file oriented.

For large collections:
- Group conversions by target format to reduce repeated setup.
- Monitor disk space in `.runtime/ebooks` for temp files.
- Validate outputs after batch completion.

**Section sources**
- [ebook_base.js:200-371](file://frontend/tools/ebooks/shared/ebook_base.js#L200-L371)
- [router.py:201-260](file://backend/tools/ebooks/router.py#L201-L260)

## Batch Processing eBook Collections
There is no dedicated batch queue UI in the shared eBook base. The recommended approach is iterative:

1. Loop through eBook files.
2. For each file, construct a multipart request to `/api/ebooks/convert`.
3. Record the returned `job_id`.
4. Subscribe to `/api/progress/{job_id}`.
5. On `done`, download the result using `/api/download/{job_id}`.
6. On `error`, log and continue with other files.

Important constraints:
- The shared UI assumes one active conversion panel at a time.
- The backend job store and thread pool manage concurrent workers, but the client-side experience is single-file.
- File extension validation is enforced by both frontend and backend.

```mermaid
sequenceDiagram
    participant Client as "Batch Client"
    participant API as "Router"
    participant SSE as "Progress Endpoint"
    participant Downloader as "Download Endpoint"

    loop For each eBook file
        Client->>API: POST convert(file_i, target, output_name_i)
        API-->>Client: {job_id_i}
        Client->>SSE: EventSource(progress/job_id_i)
        SSE-->>Client: {state, progress, error, filename}
        alt State done
            Client->>Downloader: GET download/job_id_i
            Downloader-->>Client: Converted file bytes
        else State error
            Client->>Client: Log error and continue
        end
    end
```

**Diagram sources**
- [router.py:201-260](file://backend/tools/ebooks/router.py#L201-L260)
- [ebook_base.js:200-371](file://frontend/tools/ebooks/shared/ebook_base.js#L200-L371)

**Section sources**
- [router.py:201-260](file://backend/tools/ebooks/router.py#L201-L260)
- [ebook_base.js:200-371](file://frontend/tools/ebooks/shared/ebook_base.js#L200-L371)

## Troubleshooting Guide

### Conversion Fails Because Calibre Is Not Found
Symptoms:
- Backend raises a runtime error indicating `ebook-convert` was not found.

Causes:
- No bundled Calibre binary present.
- No system PATH installation.
- Platform tools discovery failed.

Resolution:
- Install Calibre on the host system.
- Place the correct `ebook-convert` binary under `resources/calibre/<platform>/`.
- Ensure the binary is executable on Unix-like systems.

**Section sources**
- [calibre_engine.py:200-500](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L500)

### Invalid File Format Warning
Symptoms:
- Frontend shows a warning that the selected file does not match the expected source format.

Cause:
- File extension does not match the source format for the chosen tool.

Resolution:
- Select the correct eBook tool for the file’s extension.
- Rename the file to use the expected extension if necessary.

**Section sources**
- [ebook_base.js:1-200](file://frontend/tools/ebooks/shared/ebook_base.js#L1-L200)

### Unsupported Conversion Pair
Symptoms:
- Backend returns a validation error or HTTP 422.

Cause:
- The requested input→target pair is not in the supported matrix.

Resolution:
- Choose a target format allowed for the source format.
- Use an intermediate conversion if needed.

**Section sources**
- [calibre_engine.py:200-500](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L500)
- [router.py:201-260](file://backend/tools/ebooks/router.py#L201-L260)

### Progress Bar Appears Stuck
Symptoms:
- Progress remains below 95% for a long time, especially with large PDFs.

Cause:
- Calibre emits sparse progress checkpoints.
- The backend maps Calibre’s 0–100% into a 5–89% display range and uses a slowing tween thread to keep the bar moving.

Resolution:
- Wait for the final Calibre checkpoint or job completion.
- Do not assume the UI is frozen; the backend intentionally avoids jumping past 89% until the job finishes.

**Section sources**
- [router.py:1-200](file://backend/tools/ebooks/router.py#L1-L200)

### Missing Cover or Poor EPUB Metadata
Symptoms:
- EPUB lacks a cover image or has an unexpected title.

Causes:
- PDF has no usable first page.
- Source PDF metadata is absent.
- EPUB title was derived from filename rather than embedded metadata.

Resolution:
- Verify the source PDF contains a usable first page.
- Add or correct metadata in the source EPUB before further conversions.
- Inspect the generated EPUB metadata with an EPUB tool.

**Section sources**
- [calibre_engine.py:200-500](file://backend/tools/ebooks/utils/calibre_engine.py#L200-L500)
- [pdf_epub_engine.py:1-200](file://backend/tools/ebooks/utils/pdf_epub_engine.py#L1-L200)

### Output File Not Created
Symptoms:
- Backend reports that conversion completed but the output file was not found.

Cause:
- The conversion process did not write the expected output path.

Resolution:
- Check permissions on the output directory.
- Verify that Calibre or the semantic engine can write to `.runtime/ebooks`.
- Retry with a simpler file to isolate format-specific issues.

**Section sources**
- [router.py:1-200](file://backend/tools/ebooks/router.py#L1-L200)

## Conclusion
ToolCEO’s eBook tools provide a practical, Calibre-backed conversion system for PDF, EPUB, MOBI, AZW3, FB2, TXT, and RTF. The frontend offers a clean selection experience for 42 user-facing conversion cards, while the backend enforces a six-way conversion matrix and delegates heavy lifting to Calibre. PDF conversions receive special treatment through a semantic engine that improves headings, tables, code blocks, and Kindle-ready intermediates.

For reliable results:
- Use the correct source format tool.
- Prefer structured, selectable PDFs.
- Validate EPUB metadata when library precision matters.
- Target AZW3 for modern Kindles and EPUB for general readers.
- Handle batch jobs iteratively through the backend API.