# TXT Converters

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/txt_convertor/engine.py)
- [router.py](file://backend/tools/documents/txt_convertor/router.py)
- [platform_tools.py](file://backend/platform_tools.py)
- [job_executor.py](file://backend/job_executor.py)
- [jobs.py](file://backend/jobs.py)
- [txt_convertor.js](file://frontend/tools/documents/txt_convertor/txt_convertor.js)
- [txt_pdf.js](file://frontend/tools/documents/txt_convertor/txt_pdf.js)
- [txt_html.js](file://frontend/tools/documents/txt_convertor/txt_html.js)
- [txt_md.js](file://frontend/tools/documents/txt_convertor/txt_md.js)
- [txt_rtf.js](file://frontend/tools/documents/txt_convertor/txt_rtf.js)
- [txt_epub.js](file://frontend/tools/documents/txt_convertor/txt_epub.js)
- [txt_docx.js](file://frontend/tools/documents/txt_convertor/txt_docx.js)
- [txt_odt.js](file://frontend/tools/documents/txt_convertor/txt_odt.js)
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
This document describes the TXT (Plain Text) conversion tools that produce seven output formats: PDF, HTML, Markdown, RTF, EPUB, DOCX, and ODT. The implementation is a small but complete pipeline:

- The frontend accepts a TXT file through dedicated UI wrappers.
- A FastAPI router enqueues an asynchronous background job.
- A thread-pool executor runs the conversion engine.
- The engine delegates to external command-line tools:
  - LibreOffice for PDF.
  - Pandoc for HTML, Markdown, RTF, EPUB, DOCX, and ODT.
- Progress is streamed back through Server-Sent Events so the UI can show real-time progress and present a download link when finished.

The plain text enrichment model is intentionally simple. The converter does not implement its own heading detector or semantic analyzer. Instead, it relies on:
- Pandoc’s markdown reader for formatting assumptions.
- Pandoc’s target converters for producing structured markup or rich documents.
- LibreOffice’s headless conversion path for PDF layout.

This means the quality of headings, lists, links, and structure depends on how well the input TXT follows conventions recognized by these engines.

**Section sources**
- [engine.py:1-272](file://backend/tools/documents/txt_convertor/engine.py#L1-L272)
- [router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [txt_convertor.js:1-359](file://frontend/tools/documents/txt_convertor/txt_convertor.js#L1-L359)

## Project Structure
The TXT conversion feature spans three layers:

| Layer | Responsibility | Key Files |
|---|---|---|
| Frontend UI | File selection, settings panel, progress ring, download presentation | `txt_convertor.js`, `txt_pdf.js`, `txt_html.js`, `txt_md.js`, `txt_rtf.js`, `txt_epub.js`, `txt_docx.js`, `txt_odt.js` |
| Backend API | Route registration, validation, async job submission, media type mapping | `router.py` |
| Conversion Engine | Target routing, temporary file handling, subprocess execution, error translation | `engine.py` |
| Execution Infrastructure | Thread pool, in-memory job registry, progress monitoring | `job_executor.py`, `jobs.py` |
| Platform Support | External binary discovery, silent subprocess configuration, installation hints | `platform_tools.py` |

```mermaid
graph TB
    Client["Browser UI<br/>TXT tool files"] --> Router["FastAPI Router<br/>'/api/txt/{target}/convert'"]
    Router --> Executor["ThreadPoolExecutor"]
    Executor --> Engine["TXT Conversion Engine"]
    Engine --> LibreOffice["LibreOffice Headless<br/>PDF only"]
    Engine --> Pandoc["Pandoc CLI<br/>HTML, MD, RTF, EPUB, DOCX, ODT"]
    Executor --> Jobs["In-Memory Job Registry"]
    Client --> SSE["Server-Sent Events<br/>'/api/progress/{job_id}'"]
    Client --> Download["File Download"]
```

**Diagram sources**
- [router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [engine.py:1-272](file://backend/tools/documents/txt_convertor/engine.py#L1-L272)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [txt_convertor.js:1-359](file://frontend/tools/documents/txt_convertor/txt_convertor.js#L1-L359)

**Section sources**
- [router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [engine.py:1-272](file://backend/tools/documents/txt_convertor/engine.py#L1-L272)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)
- [txt_convertor.js:1-359](file://frontend/tools/documents/txt_convertor/txt_convertor.js#L1-L359)

## Core Components
The core components are:

### Frontend TXT Tool Wrapper
Each format has a thin wrapper module that delegates to the shared TXT converter UI logic. The shared logic handles:
- Validating that the selected file ends with `.txt`.
- Rendering a thumbnail preview inside the drop zone.
- Showing a settings panel with optional output filename control.
- Submitting the file to the backend.
- Connecting to SSE progress events.
- Presenting the download result or error state.

The wrapper modules exist for modularity and tool identification, but they do not contain conversion logic.

### Backend Router
The router exposes one endpoint per target format under `/api/txt/{target}/convert`. Each endpoint:
- Reads the uploaded file.
- Derives a default output filename from the source stem and target extension.
- Creates a background job.
- Submits the conversion task to the shared thread-pool executor.
- Immediately returns a JSON response containing the job ID.

Supported targets are derived from the engine’s media-type map: PDF, DOCX, HTML, Markdown, EPUB, ODT, and RTF.

### Conversion Engine
The engine is the central decision point:
- It validates the requested target format.
- It routes PDF conversions to LibreOffice.
- It routes all other supported formats to Pandoc.
- It writes the raw TXT bytes to a temporary directory.
- It executes the external process with platform-safe subprocess options.
- It translates return codes and timeouts into Python exceptions.
- It reads the produced output file and returns its bytes.

### Job System
The job system provides:
- A bounded thread pool for concurrent conversions.
- An in-memory job store keyed by UUID.
- State transitions: pending → running → done or error.
- Progress updates driven by explicit engine milestones and a background monitor.
- A smooth-progress fallback that prevents the UI from appearing frozen during long native operations.

### Platform Tools
Platform tools handle:
- Finding installed binaries such as LibreOffice and Pandoc.
- Generating user-friendly installation messages per operating system.
- Ensuring child processes do not spawn visible console windows on Windows.

**Section sources**
- [txt_pdf.js:1-8](file://frontend/tools/documents/txt_convertor/txt_pdf.js#L1-L8)
- [txt_html.js:1-8](file://frontend/tools/documents/txt_convertor/txt_html.js#L1-L8)
- [txt_md.js:1-8](file://frontend/tools/documents/txt_convertor/txt_md.js#L1-L8)
- [txt_rtf.js:1-8](file://frontend/tools/documents/txt_convertor/txt_rtf.js#L1-L8)
- [txt_epub.js:1-8](file://frontend/tools/documents/txt_convertor/txt_epub.js#L1-L8)
- [txt_docx.js:1-8](file://frontend/tools/documents/txt_convertor/txt_docx.js#L1-L8)
- [txt_odt.js:1-8](file://frontend/tools/documents/txt_convertor/txt_odt.js#L1-L8)
- [router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [engine.py:1-272](file://backend/tools/documents/txt_convertor/engine.py#L1-L272)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)

## Architecture Overview
The end-to-end flow for converting a TXT file is asynchronous and event-driven.

```mermaid
sequenceDiagram
    participant User as "User"
    participant UI as "Frontend TXT Converter"
    participant API as "FastAPI Router"
    participant Pool as "ThreadPoolExecutor"
    participant JobStore as "Job Registry"
    participant Engine as "TXT Conversion Engine"
    participant External as "LibreOffice or Pandoc"

    User->>UI: Select TXT file
    UI->>API: POST /api/txt/{target}/convert
    API->>JobStore: create_job()
    API->>Pool: submit(_run_job)
    API-->>UI: { "job_id" }
    UI->>API: GET /api/progress/{job_id} via SSE

    Pool->>Engine: convert_txt(data, target, job_id)
    Engine->>External: Run conversion command
    External-->>Engine: Output bytes
    Engine->>JobStore: set_progress(10–90)
    Engine->>JobStore: set_done(result, filename, media_type)

    JobStore-->>UI: SSE events { state, progress }
    UI-->>User: Update progress ring
    UI-->>User: Show download link
```

**Diagram sources**
- [txt_convertor.js:201-359](file://frontend/tools/documents/txt_convertor/txt_convertor.js#L201-L359)
- [router.py:60-177](file://backend/tools/documents/txt_convertor/router.py#L60-L177)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [engine.py:201-272](file://backend/tools/documents/txt_convertor/engine.py#L201-L272)

## Detailed Component Analysis

### Plain Text Enrichment and Structuring Pipeline
The converter does not parse headings, paragraphs, lists, or links directly. Its enrichment model is:

1. Accept raw TXT bytes.
2. Write them to a temporary file.
3. Invoke an external formatter:
   - Pandoc treats the input as markdown for most targets.
   - LibreOffice performs PDF-oriented document processing.
4. Return the resulting bytes.

Because Pandoc’s markdown reader interprets backslashes as escape characters, the engine doubles backslashes before writing Pandoc input. This protects Windows-style paths embedded in the text from being corrupted by Pandoc’s parser.

For character encoding:
- For Pandoc targets, the engine decodes bytes using UTF-8 with replacement; if that fails, it falls back to Latin-1 with replacement.
- For LibreOffice PDF conversion, the engine writes the original bytes directly.

There is no explicit Unicode normalization, line-ending normalization, or custom content enhancement pass. Formatting expectations therefore come from:
- Pandoc’s markdown rules.
- LibreOffice’s headless text import behavior.

```mermaid
flowchart TD
    Start(["Raw TXT bytes"]) --> ChooseTarget["Choose engine by target"]
    ChooseTarget --> PDF{"Target is PDF?"}
    PDF -->|Yes| LOWrite["Write original bytes<br/>to temporary file"]
    PDF -->|No| Decode["Decode with UTF-8,<br/>fallback to Latin-1"]
    Decode --> Escape["Double backslashes<br/>for Pandoc markdown parsing"]
    Escape --> PandocWrite["Write decoded text<br/>as UTF-8"]
    LOWrite --> LORun["Run LibreOffice headless"]
    PandocWrite --> PandocRun["Run Pandoc with standalone mode"]
    LORun --> ReadLO["Read generated PDF"]
    PandocRun --> ReadPandoc["Read generated output"]
    ReadLO --> End(["Return converted bytes"])
    ReadPandoc --> End
```

**Diagram sources**
- [engine.py:120-272](file://backend/tools/documents/txt_convertor/engine.py#L120-L272)

**Section sources**
- [engine.py:120-272](file://backend/tools/documents/txt_convertor/engine.py#L120-L272)

### PDF Conversion
PDF conversion uses LibreOffice headless mode. The engine:
- Locates the LibreOffice executable.
- Runs a headless conversion command with the input TXT file.
- Uses a temporary output directory.
- Looks for a file matching the expected extension.
- Returns the first matching output file if the expected name is not produced.

Important characteristics:
- Page layout, fonts, margins, and print-ready behavior are controlled by LibreOffice’s text importer and PDF export.
- The engine does not configure page size, font families, headers, footers, or page numbers.
- If LibreOffice is unavailable, the engine raises a runtime error with a platform-specific installation hint.
- Timeouts and non-zero return codes are translated into clear errors.

Practical example:
- Converting raw application logs into a formatted PDF report depends on LibreOffice’s ability to interpret line breaks and any plain-text structure in the log. Adding manual section markers or consistent spacing may improve how LibreOffice groups content, but the engine itself does not insert titles or page breaks.

**Section sources**
- [engine.py:60-118](file://backend/tools/documents/txt_convertor/engine.py#L60-L118)
- [engine.py:201-272](file://backend/tools/documents/txt_convertor/engine.py#L201-L272)
- [platform_tools.py:100-180](file://backend/platform_tools.py#L100-L180)

### HTML Conversion
HTML conversion uses Pandoc with the HTML5 writer and standalone mode. The engine passes the input as markdown and asks Pandoc to generate a complete document.

Characteristics:
- Semantic markup comes from Pandoc’s markdown-to-HTML transformation.
- CSS styling is provided by Pandoc’s default HTML template unless a custom stylesheet is supplied elsewhere.
- Web accessibility features depend on Pandoc’s HTML generation; the engine does not add ARIA attributes, language declarations, or metadata explicitly.

Practical example:
- Creating documentation from plain text works best when the TXT file uses markdown-like conventions that Pandoc recognizes, such as numbered or bulleted lists, indented code blocks, and clear paragraph separation.

**Section sources**
- [engine.py:150-272](file://backend/tools/documents/txt_convertor/engine.py#L150-L272)

### Markdown Conversion
Markdown conversion uses Pandoc’s markdown writer. Since the input is already plain text, this conversion is useful for normalizing structure according to Pandoc’s markdown rules rather than performing free-form reformatting.

Characteristics:
- Heading hierarchy, emphasis, and links follow Pandoc’s markdown interpretation.
- Code block detection depends on indentation and blank lines recognized by the markdown reader.
- The output is intended for version control and lightweight documentation workflows.

Practical example:
- Generating Markdown documentation for a repository is straightforward: upload the TXT file, request Markdown output, and commit the resulting `.md` file alongside the source text.

**Section sources**
- [engine.py:150-272](file://backend/tools/documents/txt_convertor/engine.py#L150-L272)

### RTF Generation
RTF conversion uses Pandoc’s RTF writer. RTF is a rich-text format suitable for word processors that need editable styled text without full DOCX complexity.

Characteristics:
- Rich text formatting comes from Pandoc’s interpretation of the input.
- Font embedding and cross-platform compatibility depend on the target system’s available fonts and Pandoc’s RTF generator.
- The engine does not specify fonts, styles, or templates.

Practical example:
- Producing rich text documents for older word processors or environments where DOCX support is limited can be achieved by selecting RTF output.

**Section sources**
- [engine.py:150-272](file://backend/tools/documents/txt_convertor/engine.py#L150-L272)

### EPUB Creation
EPUB conversion uses Pandoc’s EPUB writer. EPUB is designed for e-readers and supports chapter organization and navigation.

Characteristics:
- Chapter organization depends on how Pandoc interprets sections from the input.
- Navigation structure is generated by Pandoc’s EPUB producer.
- E-reader compatibility varies by reader software and how well it handles generated EPUBs.

Practical example:
- Creating e-book chapters from long text content works best when the TXT file contains clear structural cues, such as repeated section headings, so Pandoc can split content into meaningful chapters.

**Section sources**
- [engine.py:150-272](file://backend/tools/documents/txt_convertor/engine.py#L150-L272)

### DOCX Conversion
DOCX conversion uses Pandoc’s DOCX writer. DOCX is the standard Microsoft Office Word format.

Characteristics:
- Microsoft Office formatting preservation is approximate because the input is plain text.
- Style mapping is determined by Pandoc’s DOCX generator.
- The engine does not inject Word styles, themes, or document properties.

Practical example:
- Migrating text files to editable Word documents is reliable for basic paragraphs, lists, and simple structure, but complex layout expectations should be adjusted after opening the DOCX in Word.

**Section sources**
- [engine.py:150-272](file://backend/tools/documents/txt_convertor/engine.py#L150-L272)

### ODT Migration
ODT conversion uses Pandoc’s OpenDocument Text writer. ODT is the standard format for LibreOffice Writer and many collaborative editing systems.

Characteristics:
- OpenDocument compatibility follows Pandoc’s ODT producer.
- Standard compliance is subject to the Pandoc version and target environment.
- The engine does not enforce ODT schema constraints beyond what Pandoc produces.

Practical example:
- Converting to ODT for collaborative editing is appropriate when teams use LibreOffice or cloud editors that support OpenDocument formats.

**Section sources**
- [engine.py:150-272](file://backend/tools/documents/txt_convertor/engine.py#L150-L272)

### Frontend UI Flow
The shared TXT converter UI is responsible for user interaction. Each format-specific file is a thin wrapper.

Key behaviors:
- File validation ensures only `.txt` files are accepted.
- A simulated scan delay gives the UI time to render a placeholder before showing the TXT thumbnail.
- The settings panel shows file size, allows renaming the output, and triggers conversion.
- Submission posts multipart form data with `file` and `output_filename`.
- SSE events update progress smoothly and transition to a download state when the backend marks the job as done.
- Errors from the server or lost SSE connections are shown to the user.

```mermaid
flowchart TD
    Pick["User picks TXT file"] --> Validate["Validate .txt extension"]
    Validate --> Thumbnail["Show TXT thumbnail"]
    Thumbnail --> Settings["Show settings panel<br/>filename + convert button"]
    Settings --> Submit["POST /api/txt/{target}/convert"]
    Submit --> SSE["Connect to SSE progress stream"]
    SSE --> Running["Update progress ring"]
    Running --> Done{"Backend state is 'done'?"}
    Done -->|Yes| Download["Show download link"]
    Done -->|No| Running
    SSE --> Error{"Backend state is 'error'?"}
    Error -->|Yes| Fail["Show error message"]
```

**Diagram sources**
- [txt_convertor.js:201-359](file://frontend/tools/documents/txt_convertor/txt_convertor.js#L201-L359)
- [txt_pdf.js:1-8](file://frontend/tools/documents/txt_convertor/txt_pdf.js#L1-L8)
- [txt_html.js:1-8](file://frontend/tools/documents/txt_convertor/txt_html.js#L1-L8)
- [txt_md.js:1-8](file://frontend/tools/documents/txt_convertor/txt_md.js#L1-L8)
- [txt_rtf.js:1-8](file://frontend/tools/documents/txt_convertor/txt_rtf.js#L1-L8)
- [txt_epub.js:1-8](file://frontend/tools/documents/txt_convertor/txt_epub.js#L1-L8)
- [txt_docx.js:1-8](file://frontend/tools/documents/txt_convertor/txt_docx.js#L1-L8)
- [txt_odt.js:1-8](file://frontend/tools/documents/txt_convertor/txt_odt.js#L1-L8)

**Section sources**
- [txt_convertor.js:1-359](file://frontend/tools/documents/txt_convertor/txt_convertor.js#L1-L359)

## Dependency Analysis
The TXT conversion subsystem has clear boundaries between frontend, backend API, engine, and external tools.

```mermaid
graph LR
    UI_PDF["txt_pdf.js"] --> Shared_UI["txt_convertor.js"]
    UI_HTML["txt_html.js"] --> Shared_UI
    UI_MD["txt_md.js"] --> Shared_UI
    UI_RTF["txt_rtf.js"] --> Shared_UI
    UI_EPUB["txt_epub.js"] --> Shared_UI
    UI_DOCX["txt_docx.js"] --> Shared_UI
    UI_ODT["txt_odt.js"] --> Shared_UI

    Shared_UI --> Router["router.py"]
    Router --> Engine["engine.py"]
    Router --> Jobs["jobs.py"]
    Router --> Executor["job_executor.py"]
    Engine --> Platform["platform_tools.py"]
    Engine --> LibreOffice["LibreOffice"]
    Engine --> Pandoc["Pandoc"]
```

**Diagram sources**
- [txt_convertor.js:1-359](file://frontend/tools/documents/txt_convertor/txt_convertor.js#L1-L359)
- [router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [engine.py:1-272](file://backend/tools/documents/txt_convertor/engine.py#L1-L272)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)

Coupling observations:
- The frontend is loosely coupled to the backend through HTTP endpoints and SSE.
- The router depends on the engine only for `convert_txt` and `MEDIA_TYPES`.
- The engine depends on platform tools for binary discovery and subprocess safety.
- External tools are hard dependencies for actual conversion.
- The job system is shared infrastructure used by other tools in the application.

Potential risks:
- Missing external binaries cause immediate conversion failure.
- Large files increase memory usage temporarily while reading/writing temporary files.
- Long-running conversions rely on timeout values rather than cancellation guarantees in the engine.

**Section sources**
- [router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [engine.py:1-272](file://backend/tools/documents/txt_convertor/engine.py#L1-L272)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)

## Performance Considerations
The current implementation is optimized for simplicity and reliability rather than high-throughput streaming conversion.

### Threading Model
- The thread pool size defaults to a bounded value computed from CPU count, with sensible limits.
- Parallelism is limited so unrelated tools do not starve each other.
- The pool is appropriate for I/O-bound and subprocess-bound workloads.

### Temporary Files
- Both LibreOffice and Pandoc conversions write the input to a temporary directory.
- The output is read back into memory before returning.
- For very large TXT files, this creates at least one additional copy of the input in the temporary directory.

### External Tool Timeouts
- LibreOffice conversions use a longer timeout than Pandoc conversions.
- Timeouts protect the server from hanging jobs but may fail legitimate large conversions.

### Batch Processing
- The API accepts one TXT file per request.
- Multiple files can be processed concurrently by submitting multiple requests.
- True batch APIs would require multipart uploads, job grouping, and zip downloads, which are not implemented here.

### Optimization Recommendations
- Stream large inputs instead of loading them fully when possible.
- Avoid unnecessary decoding and re-encoding for formats that accept raw bytes.
- Add configurable timeout and chunked processing for extremely large documents.
- Consider streaming output for formats that support incremental generation.
- Cache reusable assets such as fonts or templates if repeatedly invoked in a long-running service.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Problems and Resolutions

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Backend reports required tool missing | LibreOffice or Pandoc not installed | Install the required module or binary as indicated by the platform-specific message. |
| Conversion times out | External tool took too long or hung | Increase timeout configuration or reduce input size. Check system resources. |
| Non-zero exit code from converter | External tool failed internally | Inspect stderr/stdout details included in the error message. |
| Pandoc output file missing | Pandoc did not write the expected filename | Verify the target format and check temporary output naming. |
| Backslashes disappear or paths break | Pandoc markdown parser treats backslashes as escapes | The engine doubles backslashes automatically; ensure input is valid text and avoid malformed path strings. |
| Character rendering issues | Encoding mismatch or unsupported characters | Prefer UTF-8 TXT files. The engine falls back to Latin-1 with replacement when UTF-8 decoding fails. |
| HTML lacks expected styling | Pandoc default HTML template used | Apply custom CSS or preprocess the TXT into richer markup before conversion. |
| PDF layout differs from expectations | LibreOffice text importer behavior | Adjust spacing, headings, and structure in the source TXT. |
| EPUB chapters look incorrect | Pandoc could not detect sections | Use clear heading patterns in the source TXT. |
| Progress appears frozen | No progress updates during long native phase | The background monitor increases progress gradually; this is expected behavior. |
| SSE connection lost | Backend unreachable or network issue | Check server availability and retry. |

### Error Propagation Path
```mermaid
flowchart TD
    Upload["Client uploads TXT"] --> Enqueue["Router enqueues job"]
    Enqueue --> Worker["Thread worker calls convert_txt"]
    Worker --> EngineCheck{"Format supported?"}
    EngineCheck -->|No| ValueError["ValueError"]
    EngineCheck -->|Yes| ExternalCall["Run LibreOffice or Pandoc"]
    ExternalCall --> Timeout{"Timeout?"}
    Timeout -->|Yes| RuntimeErrorTimeout["RuntimeError: timeout"]
    ExternalCall --> ExitCode{"Non-zero exit code?"}
    ExitCode -->|Yes| RuntimeErrorExit["RuntimeError: exit code"]
    ExternalCall --> Success["Output file exists"]
    Success --> Done["Job marked done"]
    ValueError --> SetError["set_error"]
    RuntimeErrorTimeout --> SetError
    RuntimeErrorExit --> SetError
```

**Diagram sources**
- [router.py:60-110](file://backend/tools/documents/txt_convertor/router.py#L60-L110)
- [engine.py:201-272](file://backend/tools/documents/txt_convertor/engine.py#L201-L272)
- [jobs.py:150-200](file://backend/jobs.py#L150-L200)

**Section sources**
- [router.py:60-110](file://backend/tools/documents/txt_convertor/router.py#L60-L110)
- [engine.py:60-272](file://backend/tools/documents/txt_convertor/engine.py#L60-L272)
- [jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [platform_tools.py:100-180](file://backend/platform_tools.py#L100-L180)

## Conclusion
The TXT conversion tools provide a focused bridge between plain text and widely used document formats. Their strength lies in simplicity: a single entry point routes to either LibreOffice or Pandoc, while the frontend delivers a consistent experience across all seven outputs.

For users, the main recommendation is to prepare TXT input that matches the expectations of the underlying engines:
- Use clear paragraph breaks.
- Use recognizable list markers.
- Use consistent heading-like markers if chapters or sections matter.
- Prefer UTF-8 encoding.
- Avoid relying on implicit layout; treat the converter as a formatter, not a design tool.

For maintainers, the most valuable improvements would focus on observability, configurability, and scalability:
- Make timeouts configurable.
- Improve error diagnostics for external tool failures.
- Support larger files with streaming and lower memory pressure.
- Add batch endpoints for multiple files.
- Optionally expose preprocessing hooks for advanced enrichment before handing off to Pandoc or LibreOffice.

[No sources needed since this section summarizes without analyzing specific files]