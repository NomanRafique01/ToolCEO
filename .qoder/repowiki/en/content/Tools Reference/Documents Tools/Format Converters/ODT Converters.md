# ODT Converters

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/odt_convertor/engine.py)
- [router.py](file://backend/tools/documents/odt_convertor/router.py)
- [odt_convertor.js](file://frontend/tools/documents/odt_convertor/odt_convertor.js)
- [odt_docx.js](file://frontend/tools/documents/odt_convertor/odt_docx.js)
- [odt_pdf.js](file://frontend/tools/documents/odt_convertor/odt_pdf.js)
- [odt_html.js](file://frontend/tools/documents/odt_convertor/odt_html.js)
- [odt_md.js](file://frontend/tools/documents/odt_convertor/odt_md.js)
- [odt_rtf.js](file://frontend/tools/documents/odt_convertor/odt_rtf.js)
- [odt_txt.js](file://frontend/tools/documents/odt_convertor/odt_txt.js)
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
This document explains the OpenDocument Text conversion tools for converting `.odt` files into six output formats: DOCX, PDF, HTML, Markdown, RTF, and plain Text. The system is split between a browser-based frontend that manages file selection, progress, and downloads, and a Python backend that delegates actual conversion to external engines: LibreOffice headless for PDF, DOCX, HTML, and RTF; Pandoc for TXT, Markdown, and EPUB.

The design is intentionally thin around the format-specific logic:
- The frontend does not implement format rendering or style translation. It submits the ODT bytes to a backend route and streams conversion progress through Server-Sent Events.
- The backend selects an engine based on target format and runs a subprocess with timeouts.
- Format compatibility, style mapping, font embedding, semantic markup generation, and rich text preservation are delegated to LibreOffice and Pandoc.

## Project Structure
The ODT conversion feature follows a consistent tool pattern across the application:

```mermaid
graph TB
  subgraph "Frontend"
    F_Docx["odt_docx.js"]
    F_Pdf["odt_pdf.js"]
    F_Html["odt_html.js"]
    F_Md["odt_md.js"]
    F_Rtf["odt_rtf.js"]
    F_Txt["odt_txt.js"]
    F_Base["odt_convertor.js"]
  end

  subgraph "Backend"
    R_Router["router.py<br/>FastAPI routes"]
    E_Engine["engine.py<br/>LibreOffice + Pandoc"]
  end

  F_Docx --> F_Base
  F_Pdf --> F_Base
  F_Html --> F_Base
  F_Md --> F_Base
  F_Rtf --> F_Base
  F_Txt --> F_Base

  F_Base -->|"POST /api/odt/{target}/convert"| R_Router
  R_Router --> E_Engine
```

**Diagram sources**
- [odt_docx.js:1-8](file://frontend/tools/documents/odt_convertor/odt_docx.js#L1-L8)
- [odt_pdf.js:1-8](file://frontend/tools/documents/odt_convertor/odt_pdf.js#L1-L8)
- [odt_html.js:1-8](file://frontend/tools/documents/odt_convertor/odt_html.js#L1-L8)
- [odt_md.js:1-8](file://frontend/tools/documents/odt_convertor/odt_md.js#L1-L8)
- [odt_rtf.js:1-8](file://frontend/tools/documents/odt_convertor/odt_rtf.js#L1-L8)
- [odt_txt.js:1-8](file://frontend/tools/documents/odt_convertor/odt_txt.js#L1-L8)
- [odt_convertor.js:1-60](file://frontend/tools/documents/odt_convertor/odt_convertor.js#L1-L60)
- [router.py:1-35](file://backend/tools/documents/odt_convertor/router.py#L1-L35)
- [engine.py:1-40](file://backend/tools/documents/odt_convertor/engine.py#L1-L40)

### Frontend Tool Organization
Each target has a tiny JavaScript wrapper that forwards file handling to a shared base module:
- `odt_docx.js`, `odt_pdf.js`, `odt_html.js`, `odt_md.js`, `odt_rtf.js`, and `odt_txt.js` export UI helpers that call `handleOdtFilePicked(file, toolId)` from `odt_convertor.js`.
- `odt_convertor.js` implements thumbnail display, settings panel, form submission, SSE progress polling, error display, and download presentation.

### Backend Tool Organization
- `router.py` defines FastAPI endpoints under `/api/odt/{target}/convert`.
- `engine.py` contains format routing, LibreOffice execution, Pandoc execution, and the public `convert_odt` function.

**Section sources**
- [odt_convertor.js:1-60](file://frontend/tools/documents/odt_convertor/odt_convertor.js#L1-L60)
- [router.py:1-35](file://backend/tools/documents/odt_convertor/router.py#L1-L35)
- [engine.py:1-40](file://backend/tools/documents/odt_convertor/engine.py#L1-L40)

## Core Components

### Backend Engine
The engine is the central transformation orchestrator. It:
- Accepts raw ODT bytes, target format string, and optional job ID.
- Validates the target against supported sets.
- Routes PDF, DOCX, HTML, and RTF to LibreOffice.
- Routes TXT, Markdown, and EPUB to Pandoc.
- Reports progress percentages through a job store when a job ID is provided.
- Uses temporary directories for input/output isolation.

Key responsibilities:
- Format validation and routing.
- Subprocess invocation with timeouts.
- Error wrapping with readable messages.
- Output discovery by extension.

Supported targets and engines:
| Target | Engine | Notes |
|---|---|---|
| PDF | LibreOffice headless | Print-ready PDF generation |
| DOCX | LibreOffice headless | Microsoft Office-compatible Word processing format |
| HTML | LibreOffice headless | Web-friendly markup generation |
| RTF | LibreOffice headless | Rich text cross-platform format |
| TXT | Pandoc | Plain text extraction |
| Markdown | Pandoc | Structured lightweight markup |
| EPUB | Pandoc | Ebook packaging (outside the six requested outputs but implemented) |

**Section sources**
- [engine.py:1-40](file://backend/tools/documents/odt_convertor/engine.py#L1-L40)
- [engine.py:110-170](file://backend/tools/documents/odt_convertor/engine.py#L110-L170)
- [engine.py:201-272](file://backend/tools/documents/odt_convertor/engine.py#L201-L272)

### Backend Router
The router exposes one endpoint per target format under `/api/odt/{target}/convert`. Each endpoint:
- Reads uploaded bytes.
- Computes a default output filename.
- Creates a background job.
- Submits `_run_job` to the job executor.
- Returns an immediate `202 Accepted` response containing `job_id`.

It also maps each target to its MIME type for download responses.

**Section sources**
- [router.py:1-35](file://backend/tools/documents/odt_convertor/router.py#L1-L35)
- [router.py:37-80](file://backend/tools/documents/odt_convertor/router.py#L37-L80)
- [router.py:82-177](file://backend/tools/documents/odt_convertor/router.py#L82-L177)

### Frontend Shared Converter
The shared frontend module:
- Maps tool IDs such as `odt-pdf`, `odt-docx`, `odt-html`, `odt-txt`, `odt-epub`, `odt-md`, `odt-rtf` to backend route segments and target extensions.
- Displays an indeterminate scan animation while preparing the file.
- Renders an ODT-style thumbnail and a settings panel with optional output filename input.
- Submits a `FormData` payload containing `file` and `output_filename`.
- Opens an SSE connection to `/api/progress/{jobId}`.
- Updates the global background job state, progress ring, and UI.
- Shows a download prompt after successful completion.

Error handling includes upload failures, invalid server responses, SSE errors, and conversion errors propagated from the backend.

**Section sources**
- [odt_convertor.js:1-60](file://frontend/tools/documents/odt_convertor/odt_convertor.js#L1-L60)
- [odt_convertor.js:62-120](file://frontend/tools/documents/odt_convertor/odt_convertor.js#L62-L120)
- [odt_convertor.js:201-240](file://frontend/tools/documents/odt_convertor/odt_convertor.js#L201-L240)
- [odt_convertor.js:241-359](file://frontend/tools/documents/odt_convertor/odt_convertor.js#L241-L359)

## Architecture Overview
The complete ODT conversion pipeline connects browser UI, FastAPI routes, background jobs, and external conversion engines.

```mermaid
sequenceDiagram
  participant User as "User"
  participant Browser as "Browser UI"
  participant Base as "odt_convertor.js"
  participant API as "FastAPI router.py"
  participant Job as "Job Executor"
  participant Engine as "engine.py"
  participant LO as "LibreOffice"
  participant PD as "Pandoc"

  User->>Browser: Select .odt file
  Browser->>Base: handleOdtFilePicked(file, toolId)
  Base->>Base: Show thumbnail and settings panel
  User->>Base: Click Convert
  Base->>API: POST /api/odt/{target}/convert
  API->>API: Validate target and filename
  API->>Job: Submit _run_job(job_id, data, target, filename)
  API-->>Base: 202 {job_id}
  Base->>Base: Open SSE /api/progress/{job_id}
  Job->>Engine: convert_odt(data, target, job_id)
  alt Target uses LibreOffice
    Engine->>LO: soffice --headless --convert-to <format>
    LO-->>Engine: Converted bytes
  else Target uses Pandoc
    Engine->>PD: pandoc -f odt -t <format>
    PD-->>Engine: Converted bytes
  end
  Engine-->>Job: Result bytes
  Job-->>API: Mark job done with filename and MIME type
  API-->>Base: SSE events with progress and state
  Base->>Browser: Show download prompt
```

**Diagram sources**
- [odt_convertor.js:241-359](file://frontend/tools/documents/odt_convertor/odt_convertor.js#L241-L359)
- [router.py:82-177](file://backend/tools/documents/odt_convertor/router.py#L82-L177)
- [engine.py:110-170](file://backend/tools/documents/odt_convertor/engine.py#L110-L170)
- [engine.py:201-272](file://backend/tools/documents/odt_convertor/engine.py#L201-L272)

## Detailed Component Analysis

### ODT to DOCX Conversion
DOCX conversion uses LibreOffice headless. The backend calls LibreOffice with the `docx` target, writes the ODT to a temporary file, runs the conversion, discovers the output file by extension, and returns its bytes.

Practical use case:
- Migrating OpenOffice/LibreOffice documents to Microsoft Word format.
- Preparing documents for downstream workflows that expect `.docx`.

Behavioral notes:
- Style translation, paragraph styles, list numbering, tables, images, headers, footers, page setup, and proprietary features are handled by LibreOffice.
- Compatibility depends on LibreOffice version and installed filters.
- The backend does not inspect or rewrite DOCX internals; it treats DOCX as a black-box binary output.

```mermaid
flowchart TD
  Start(["Convert ODT to DOCX"]) --> CheckFormat["Validate target 'docx'"]
  CheckFormat --> FindLO["Find LibreOffice executable"]
  FindLO --> WriteInput["Write ODT bytes to temp file"]
  WriteInput --> RunLO["Run LibreOffice headless docx conversion"]
  RunLO --> OutputFound{"Output file exists?"}
  OutputFound -->|No| RaiseError["Raise conversion error"]
  OutputFound -->|Yes| ReadOutput["Read converted DOCX bytes"]
  ReadOutput --> End(["Return DOCX"])
```

**Diagram sources**
- [engine.py:110-170](file://backend/tools/documents/odt_convertor/engine.py#L110-L170)
- [engine.py:240-272](file://backend/tools/documents/odt_convertor/engine.py#L240-L272)

**Section sources**
- [engine.py:110-170](file://backend/tools/documents/odt_convertor/engine.py#L110-L170)
- [engine.py:240-272](file://backend/tools/documents/odt_convertor/engine.py#L240-L272)
- [odt_docx.js:1-8](file://frontend/tools/documents/odt_convertor/odt_docx.js#L1-L8)

### ODT to PDF Conversion
PDF conversion uses LibreOffice headless with the `pdf` target. LibreOffice is responsible for layout preservation, page size, margins, fonts, images, tables, and print-ready formatting.

Practical use case:
- Generating PDF publications from ODT templates.
- Producing archival or printable versions of technical documents.

Behavioral notes:
- Font embedding and layout fidelity depend on LibreOffice’s PDF filter configuration and available fonts.
- Embedded objects such as charts or drawings are rendered by LibreOffice.
- The backend does not post-process PDF content.

```mermaid
flowchart TD
  Start(["Convert ODT to PDF"]) --> ValidateTarget["Validate target 'pdf'"]
  ValidateTarget --> LocateLibreOffice["Locate LibreOffice"]
  LocateLibreOffice --> PrepareTempDir["Create temporary directory"]
  PrepareTempDir --> InvokeConversion["Invoke soffice --convert-to pdf"]
  InvokeConversion --> ValidateOutput["Validate generated PDF file"]
  ValidateOutput --> ReturnBytes["Return PDF bytes"]
```

**Diagram sources**
- [engine.py:110-170](file://backend/tools/documents/odt_convertor/engine.py#L110-L170)

**Section sources**
- [engine.py:110-170](file://backend/tools/documents/odt_convertor/engine.py#L110-L170)
- [odt_pdf.js:1-8](file://frontend/tools/documents/odt_convertor/odt_pdf.js#L1-L8)

### ODT to HTML Conversion
HTML conversion uses LibreOffice headless with the `html` target. LibreOffice generates web-friendly markup and associated resources where applicable.

Practical use case:
- Creating web-friendly HTML versions of technical documents.
- Publishing documentation or manuals through static site generators.

Behavioral notes:
- Semantic structure such as headings, paragraphs, lists, tables, links, and embedded media is produced by LibreOffice’s HTML exporter.
- CSS styling approach, asset paths, and media handling are controlled by LibreOffice.
- The backend does not modify HTML or resolve assets.

```mermaid
flowchart TD
  Start(["Convert ODT to HTML"]) --> ValidateTarget["Validate target 'html'"]
  ValidateTarget --> RunLibreOffice["Run LibreOffice HTML conversion"]
  RunLibreOffice --> DetectOutput["Detect generated HTML file"]
  DetectOutput --> ReturnHtml["Return HTML bytes"]
```

**Diagram sources**
- [engine.py:110-170](file://backend/tools/documents/odt_convertor/engine.py#L110-L170)

**Section sources**
- [engine.py:110-170](file://backend/tools/documents/odt_convertor/engine.py#L110-L170)
- [odt_html.js:1-8](file://frontend/tools/documents/odt_convertor/odt_html.js#L1-L8)

### ODT to Markdown Conversion
Markdown conversion uses Pandoc with `-f odt -t markdown`. Pandoc translates ODT structure into Markdown syntax.

Practical use case:
- Extracting structured content for documentation systems.
- Converting legacy documents into version-control-friendly Markdown.

Behavioral notes:
- Heading hierarchy, bold/italic emphasis, lists, tables, links, and basic images are typically translated by Pandoc.
- Image references may be preserved as links or embedded content depending on Pandoc options and source ODT structure.
- Custom ODF styles and complex layouts may degrade to simpler Markdown constructs.

```mermaid
flowchart TD
  Start(["Convert ODT to Markdown"]) --> ValidateTarget["Validate target 'md'"]
  ValidateTarget --> LocatePandoc["Locate Pandoc"]
  LocatePandoc --> RunPandoc["Run pandoc -f odt -t markdown"]
  RunPandoc --> ValidateOutput["Validate generated Markdown file"]
  ValidateOutput --> ReturnMd["Return Markdown bytes"]
```

**Diagram sources**
- [engine.py:201-272](file://backend/tools/documents/odt_convertor/engine.py#L201-L272)

**Section sources**
- [engine.py:201-272](file://backend/tools/documents/odt_convertor/engine.py#L201-L272)
- [odt_md.js:1-8](file://frontend/tools/documents/odt_convertor/odt_md.js#L1-L8)

### ODT to RTF Conversion
RTF conversion uses LibreOffice headless with the `rtf` target. LibreOffice converts ODT rich text structure into RTF, preserving formatting where possible.

Practical use case:
- Producing cross-platform RTF documents compatible with older word processors.
- Sharing formatted documents in environments that require RTF.

Behavioral notes:
- Rich text formatting, basic styling, and embedded content are handled by LibreOffice.
- Cross-platform compatibility depends on RTF interpretation by the receiving application.

```mermaid
flowchart TD
  Start(["Convert ODT to RTF"]) --> ValidateTarget["Validate target 'rtf'"]
  ValidateTarget --> RunLibreOffice["Run LibreOffice RTF conversion"]
  RunLibreOffice --> GetRtf["Read generated RTF bytes"]
  GetRtf --> End(["Return RTF"])
```

**Diagram sources**
- [engine.py:110-170](file://backend/tools/documents/odt_convertor/engine.py#L110-L170)

**Section sources**
- [engine.py:110-170](file://backend/tools/documents/odt_convertor/engine.py#L110-L170)
- [odt_rtf.js:1-8](file://frontend/tools/documents/odt_convertor/odt_rtf.js#L1-L8)

### ODT to Text Extraction
Text extraction uses Pandoc with `-f odt -t plain`. Pandoc strips formatting and produces clean plain text.

Practical use case:
- Creating searchable text versions of ODT documents.
- Feeding document content into search indexes, analytics pipelines, or AI processing.

Behavioral notes:
- Paragraph separation and whitespace normalization are performed by Pandoc.
- Special characters are preserved according to Pandoc’s plain text encoding behavior.
- No rich formatting, images, or layout information is retained.

```mermaid
flowchart TD
  Start(["Extract ODT to Plain Text"]) --> ValidateTarget["Validate target 'txt'"]
  ValidateTarget --> LocatePandoc["Locate Pandoc"]
  LocatePandoc --> RunPandoc["Run pandoc -f odt -t plain"]
  RunPandoc --> ValidateOutput["Validate generated text file"]
  ValidateOutput --> ReturnText["Return plain text bytes"]
```

**Diagram sources**
- [engine.py:201-272](file://backend/tools/documents/odt_convertor/engine.py#L201-L272)

**Section sources**
- [engine.py:201-272](file://backend/tools/documents/odt_convertor/engine.py#L201-L272)
- [odt_txt.js:1-8](file://frontend/tools/documents/odt_convertor/odt_txt.js#L1-L8)

### Conversion Flow Summary
All six requested formats share the same frontend flow and backend job model; only the target format and chosen engine differ.

```mermaid
flowchart TD
  FileSelected["ODT file selected"] --> SettingsPanel["Settings panel with optional filename"]
  SettingsPanel --> Submit["Submit FormData to /api/odt/{target}/convert"]
  Submit --> JobCreated["Backend creates async job"]
  JobCreated --> ProgressSSE["Frontend polls SSE progress"]
  ProgressSSE --> EngineRoute{"Target format"}
  EngineRoute -->|pdf/docx/html/rtf| LibreOfficePath["LibreOffice conversion"]
  EngineRoute -->|txt/md| PandocPath["Pandoc conversion"]
  LibreOfficePath --> Done["Mark job done"]
  PandocPath --> Done
  Done --> Download["Show download prompt"]
```

**Diagram sources**
- [odt_convertor.js:241-359](file://frontend/tools/documents/odt_convertor/odt_convertor.js#L241-L359)
- [router.py:82-177](file://backend/tools/documents/odt_convertor/router.py#L82-L177)
- [engine.py:240-272](file://backend/tools/documents/odt_convertor/engine.py#L240-L272)

## Dependency Analysis
The ODT converter has clear layering:
- Frontend tool wrappers depend only on the shared `odt_convertor.js`.
- The shared frontend module depends on network access to the backend and SSE progress endpoints.
- The backend router depends on FastAPI, job storage, and the engine.
- The engine depends on LibreOffice and Pandoc executables found at runtime.

```mermaid
graph LR
  ODT_Docx["odt_docx.js"] --> ODT_Base["odt_convertor.js"]
  ODT_Pdf["odt_pdf.js"] --> ODT_Base
  ODT_Html["odt_html.js"] --> ODT_Base
  ODT_Md["odt_md.js"] --> ODT_Base
  ODT_Rtf["odt_rtf.js"] --> ODT_Base
  ODT_Txt["odt_txt.js"] --> ODT_Base

  ODT_Base --> Router["router.py"]
  Router --> Engine["engine.py"]
  Engine --> LibreOffice["LibreOffice"]
  Engine --> Pandoc["Pandoc"]
```

**Diagram sources**
- [odt_docx.js:1-8](file://frontend/tools/documents/odt_convertor/odt_docx.js#L1-L8)
- [odt_pdf.js:1-8](file://frontend/tools/documents/odt_convertor/odt_pdf.js#L1-L8)
- [odt_html.js:1-8](file://frontend/tools/documents/odt_convertor/odt_html.js#L1-L8)
- [odt_md.js:1-8](file://frontend/tools/documents/odt_convertor/odt_md.js#L1-L8)
- [odt_rtf.js:1-8](file://frontend/tools/documents/odt_convertor/odt_rtf.js#L1-L8)
- [odt_txt.js:1-8](file://frontend/tools/documents/odt_convertor/odt_txt.js#L1-L8)
- [odt_convertor.js:1-60](file://frontend/tools/documents/odt_convertor/odt_convertor.js#L1-L60)
- [router.py:1-35](file://backend/tools/documents/odt_convertor/router.py#L1-L35)
- [engine.py:1-40](file://backend/tools/documents/odt_convertor/engine.py#L1-L40)

**Section sources**
- [odt_convertor.js:1-60](file://frontend/tools/documents/odt_convertor/odt_convertor.js#L1-L60)
- [router.py:1-35](file://backend/tools/documents/odt_convertor/router.py#L1-L35)
- [engine.py:1-40](file://backend/tools/documents/odt_convertor/engine.py#L1-L40)

## Performance Considerations
- External process overhead: Every conversion spawns a subprocess. Large documents increase conversion time and memory usage.
- Timeouts: LibreOffice conversions have a 300-second timeout; Pandoc conversions have a 120-second timeout. Very large or malformed documents may exceed these limits.
- Temporary files: Each conversion writes input and output files under a temporary directory. Disk I/O can become a bottleneck on slow storage.
- Sequential jobs: If many conversions run concurrently, CPU, disk, and external process contention may reduce throughput.
- Recommended practices:
  - Avoid submitting extremely large ODT files without batching or queue limits.
  - Monitor backend logs for subprocess timeouts or non-zero return codes.
  - Ensure LibreOffice and Pandoc are installed and reachable before enabling ODT conversion.
  - Prefer batched uploads at the application level rather than many small concurrent requests if the deployment cannot scale well.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Errors and Causes
| Symptom | Likely Cause | Resolution |
|---|---|---|
| Unsupported target format error | Invalid or unknown target string passed to `convert_odt` | Use one of `pdf`, `docx`, `html`, `rtf`, `txt`, `md`, or `epub` |
| LibreOffice timed out | Conversion took longer than 300 seconds | Reduce document size, check LibreOffice health, investigate complex content |
| Pandoc timed out | Conversion took longer than 120 seconds | Reduce document size or improve Pandoc environment |
| LibreOffice exited with code N | LibreOffice failed during conversion | Inspect stderr/stdout captured by the engine and validate the ODT |
| Pandoc exited with code N | Pandoc failed during conversion | Validate ODT and Pandoc installation |
| Missing output file | LibreOffice or Pandoc did not produce expected extension | Verify executable path, permissions, and ODT integrity |
| Engine unavailable error | LibreOffice or Pandoc executable not found | Install required software and ensure it is discoverable |
| Upload failed in frontend | HTTP error from backend | Check backend status, CORS, authentication, and request payload |
| Lost connection to backend | SSE connection closed | Verify backend is running and SSE endpoint is accessible |

### Diagnostic Checklist
1. Confirm the file is a valid `.odt`.
2. Confirm LibreOffice is installed for PDF, DOCX, HTML, and RTF.
3. Confirm Pandoc is installed for TXT and Markdown.
4. Verify backend is reachable at the configured base URL.
5. Check job progress via SSE and backend job store.
6. Inspect subprocess logs for LibreOffice or Pandoc diagnostics.
7. For format-specific issues, test conversion manually using LibreOffice or Pandoc commands.

**Section sources**
- [engine.py:110-170](file://backend/tools/documents/odt_convertor/engine.py#L110-L170)
- [engine.py:201-272](file://backend/tools/documents/odt_convertor/engine.py#L201-L272)
- [odt_convertor.js:241-359](file://frontend/tools/documents/odt_convertor/odt_convertor.js#L241-L359)

## Conclusion
The ODT conversion tools provide a clean separation between user interaction and format transformation. The frontend focuses on file management, progress visualization, and download handling, while the backend delegates actual conversion to mature external engines. LibreOffice handles print-oriented and rich-format outputs like PDF, DOCX, HTML, and RTF; Pandoc handles plain-text-oriented outputs like TXT and Markdown.

For production use:
- Treat LibreOffice and Pandoc as deployment dependencies.
- Expect format fidelity and compatibility to follow those engines.
- Monitor performance for large documents due to subprocess I/O and conversion time.
- Use the existing asynchronous job model for scalable batch conversion workflows.
- Investigate format-specific results through the external engines when advanced customization is required.

[No sources needed since this section summarizes without analyzing specific files]