# ODT Conversions

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/odt_convertor/engine.py)
- [router.py](file://backend/tools/documents/odt_convertor/router.py)
- [engine.py](file://backend/tools/documents/docx_convertor/engine.py)
- [router.py](file://backend/tools/documents/docx_convertor/router.py)
- [engine.py](file://backend/platform_tools.py)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
- [odt_convertor.js](file://frontend/tools/documents/odt_convertor/odt_convertor.js)
- [odt_convertor.css](file://frontend/tools/documents/odt_convertor/odt_convertor.css)
- [odt_docx.js](file://frontend/tools/documents/odt_convertor/odt_docx.js)
- [odt_html.js](file://frontend/tools/documents/odt_convertor/odt_html.js)
- [odt_md.js](file://frontend/tools/documents/odt_convertor/odt_md.js)
- [odt_pdf.js](file://frontend/tools/documents/odt_convertor/odt_pdf.js)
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
This document explains how OpenDocument Text (ODT) conversions are implemented in the project and how they fit into the broader conversion ecosystem that also supports DOCX, PDF, HTML, Markdown, RTF, plain text, and EPUB. It is intended for developers integrating ODT workflows, users migrating between office suites, and operators maintaining cross-platform document fidelity.

The ODT conversion pipeline uses two primary engines:
- LibreOffice headless for rich format conversions such as PDF, DOCX, HTML, and RTF.
- Pandoc for lightweight or portable formats such as plain text, Markdown, and EPUB.

The system exposes FastAPI endpoints that accept an uploaded ODT file, enqueue a background job, report progress via an in-memory job store, and return the converted bytes when complete. The frontend provides a consistent UI pattern for each ODT target, delegating to shared JavaScript logic while routing requests to the backend.

## Project Structure
The ODT feature spans backend converters, shared infrastructure, and frontend tool modules:

```mermaid
graph TB
  subgraph "Frontend"
    ODT_UI["ODT Conversion UI<br/>odt_convertor.js"]
    ODT_Targets["Target Wrappers<br/>odt_docx.js, odt_pdf.js, odt_html.js,<br/>odt_md.js, odt_rtf.js, odt_txt.js"]
    ODT_CSS["Shared Styles<br/>odt_convertor.css"]
  end

  subgraph "Backend API"
    ODT_Router["ODT Router<br/>/api/odt/{target}/convert"]
    DOCX_Router["DOCX Router<br/>/api/docx/{target}/convert"]
  end

  subgraph "Conversion Engines"
    ODT_Engine["ODT Engine<br/>LibreOffice + Pandoc"]
    DOCX_Engine["DOCX Engine<br/>LibreOffice + Pandoc + Word COM"]
  end

  subgraph "Infrastructure"
    JobStore["Job Store<br/>jobs.py"]
    Executor["Thread Pool Executor<br/>job_executor.py"]
    PlatformTools["Platform Tools<br/>find_libreoffice / find_pandoc"]
  end

  ODT_Targets --> ODT_UI
  ODT_UI --> ODT_Router
  ODT_Router --> ODT_Engine
  ODT_Engine --> PlatformTools
  ODT_Engine --> JobStore
  ODT_Engine --> Executor

  DOCX_Router --> DOCX_Engine
  DOCX_Engine --> PlatformTools
  DOCX_Engine --> JobStore
  DOCX_Engine --> Executor
```

**Diagram sources**
- [odt_convertor.js](file://frontend/tools/documents/odt_convertor/odt_convertor.js)
- [odt_docx.js](file://frontend/tools/documents/odt_convertor/odt_docx.js)
- [odt_html.js](file://frontend/tools/documents/odt_convertor/odt_html.js)
- [odt_md.js](file://frontend/tools/documents/odt_convertor/odt_md.js)
- [odt_pdf.js](file://frontend/tools/documents/odt_convertor/odt_pdf.js)
- [odt_rtf.js](file://frontend/tools/documents/odt_convertor/odt_rtf.js)
- [odt_txt.js](file://frontend/tools/documents/odt_convertor/odt_txt.js)
- [router.py](file://backend/tools/documents/odt_convertor/router.py)
- [engine.py](file://backend/tools/documents/odt_convertor/engine.py)
- [router.py](file://backend/tools/documents/docx_convertor/router.py)
- [engine.py](file://backend/tools/documents/docx_convertor/engine.py)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
- [platform_tools.py](file://backend/platform_tools.py)

**Section sources**
- [odt_convertor.js](file://frontend/tools/documents/odt_convertor/odt_convertor.js)
- [odt_convertor.css](file://frontend/tools/documents/odt_convertor/odt_convertor.css)
- [router.py](file://backend/tools/documents/odt_convertor/router.py)
- [engine.py](file://backend/tools/documents/odt_convertor/engine.py)

## Core Components
The ODT conversion feature has three layers:

1. **Frontend layer**: Each ODT target has a thin wrapper module that delegates to a shared `handleOdtFilePicked` implementation. The shared logic renders a thumbnail, collects optional output filename metadata, submits a multipart form, drives SSE progress, and triggers download.
2. **Router layer**: A FastAPI router registers one endpoint per supported ODT target under `/api/odt/{target}/convert`. It validates the upload, normalizes the desired output filename, creates a job, and enqueues the conversion task.
3. **Engine layer**: The ODT engine selects LibreOffice or Pandoc based on the requested target, executes the external conversion, reports progress through the job store, and returns converted bytes.

Key behaviors:
- Supported ODT targets: PDF, DOCX, HTML, RTF, TXT, EPUB, Markdown.
- LibreOffice handles PDF, DOCX, HTML, and RTF.
- Pandoc handles TXT, EPUB, and Markdown.
- Errors from unavailable tools surface as installation guidance rather than opaque failures.
- Background jobs use a thread pool executor and in-memory job registry with progress tweening.

**Section sources**
- [odt_convertor.js](file://frontend/tools/documents/odt_convertor/odt_convertor.js)
- [odt_docx.js](file://frontend/tools/documents/odt_convertor/odt_docx.js)
- [router.py](file://backend/tools/documents/odt_convertor/router.py)
- [engine.py](file://backend/tools/documents/odt_convertor/engine.py)

## Architecture Overview
The ODT conversion request lifecycle is asynchronous and progress-aware.

```mermaid
sequenceDiagram
  participant User as "User"
  participant Frontend as "ODT UI<br/>odt_convertor.js"
  participant Router as "ODT Router"
  participant Executor as "ThreadPoolExecutor"
  participant Engine as "ODT Engine"
  participant External as "LibreOffice / Pandoc"
  participant Jobs as "Job Store"

  User->>Frontend: Select ODT file and target
  Frontend->>Router: POST /api/odt/{target}/convert
  Router->>Jobs: Create job
  Router->>Executor: Submit conversion task
  Router-->>Frontend: 202 {job_id}
  Executor->>Engine: convert_odt(data, target, job_id)
  Engine->>External: Run soffice or pandoc command
  External-->>Engine: Converted bytes
  Engine->>Jobs: set_progress(pct)
  Engine->>Jobs: set_done(result, filename, media_type)
  Jobs-->>Frontend: SSE progress updates
  Frontend-->>User: Download result
```

**Diagram sources**
- [odt_convertor.js](file://frontend/tools/documents/odt_convertor/odt_convertor.js)
- [router.py](file://backend/tools/documents/odt_convertor/router.py)
- [engine.py](file://backend/tools/documents/odt_convertor/engine.py)
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)

## Detailed Component Analysis

### ODT Backend Engine
The ODT engine is responsible for:
- Mapping target formats to LibreOffice or Pandoc.
- Running external binaries with safe subprocess options.
- Writing input to a temporary directory and reading the produced output.
- Reporting progress milestones to the job store.
- Raising clear errors when required tools are missing or conversion fails.

Supported mappings:
- LibreOffice targets: PDF, DOCX, HTML, RTF.
- Pandoc targets: TXT, EPUB, Markdown.

LibreOffice invocation includes headless flags, no-first-start-wizard behavior, explicit output directory, and timeout protection. Pandoc invocation reads ODT and writes a standalone document in the requested format.

```mermaid
flowchart TD
  Start(["convert_odt(data, target_format, job_id)"]) --> Normalize["Normalize target format"]
  Normalize --> Validate{"Is target supported?"}
  Validate -->|No| ErrorUnsupported["Raise ValueError"]
  Validate -->|Yes| ReportStart["Report 10% progress"]
  ReportStart --> Choose{"Target in LibreOffice set?"}
  Choose -->|Yes| LO["Run LibreOffice conversion"]
  Choose -->|No| PD["Run Pandoc conversion"]
  LO --> ReportLO["Report 20%, 40%, 85%, 90%"]
  PD --> ReportPD["Report 20%, 40%, 90%"]
  ReportLO --> ReturnLO["Return converted bytes"]
  ReportPD --> ReturnPD["Return converted bytes"]
  ErrorUnsupported --> End(["Exit"])
  ReturnLO --> End
  ReturnPD --> End
```

**Diagram sources**
- [engine.py](file://backend/tools/documents/odt_convertor/engine.py)

**Section sources**
- [engine.py](file://backend/tools/documents/odt_convertor/engine.py)

### ODT Backend Router
The ODT router:
- Exposes `/api/odt/{target}/convert` for PDF, DOCX, HTML, RTF, TXT, EPUB, and Markdown.
- Accepts `file` and optional `output_filename`.
- Normalizes the output filename so it ends with the correct extension.
- Enqueues a background job and immediately returns a `job_id`.
- Wraps conversion execution with progress tracking and error capture.

```mermaid
flowchart TD
  Request["POST /api/odt/{target}/convert"] --> ReadFile["Read uploaded ODT bytes"]
  ReadFile --> NormalizeName["Normalize output filename"]
  NormalizeName --> CreateJob["Create job in job store"]
  CreateJob --> Enqueue["Submit worker function"]
  Enqueue --> Worker["Worker: set_progress(10), convert_odt(), set_progress(95), set_done()"]
  Worker --> Response["Return 202 {job_id}"]
```

**Diagram sources**
- [router.py](file://backend/tools/documents/odt_convertor/router.py)

**Section sources**
- [router.py](file://backend/tools/documents/odt_convertor/router.py)

### DOCX Bidirectional Support
Although this document focuses on ODT, bidirectional conversion between ODT and DOCX is supported through the DOCX converter:
- DOCX to ODT uses LibreOffice headless.
- ODT to DOCX uses LibreOffice headless.
- DOCX PDF conversion prefers native Microsoft Word COM automation on Windows for maximum font and layout fidelity, then falls back to LibreOffice if Word is unavailable.

```mermaid
flowchart TD
  DocxRequest["DOCX convert(target)"] --> IsPdf{"Target is PDF?"}
  IsPdf -->|Yes| TryWord["Try Word COM on Windows"]
  TryWord --> WordSuccess{"Word export succeeded?"}
  WordSuccess -->|Yes| ReturnPdf["Return PDF bytes"]
  WordSuccess -->|No| FallbackLO["Fallback to LibreOffice PDF"]
  IsPdf -->|No| IsLo{"Target in LibreOffice set?"}
  IsLo -->|Yes| LoConvert["LibreOffice conversion"]
  IsLo -->|No| PandocConvert["Pandoc conversion"]
  LoConvert --> ReturnResult["Return converted bytes"]
  PandocConvert --> ReturnResult
  FallbackLO --> ReturnResult
```

**Diagram sources**
- [engine.py](file://backend/tools/documents/docx_convertor/engine.py)

**Section sources**
- [engine.py](file://backend/tools/documents/docx_convertor/engine.py)
- [router.py](file://backend/tools/documents/docx_convertor/router.py)

### Frontend ODT Conversion UI
The ODT frontend follows a consistent pattern:
- Each target file (`odt_docx.js`, `odt_pdf.js`, `odt_html.js`, `odt_md.js`, `odt_rtf.js`, `odt_txt.js`) is a thin wrapper around the shared `odt_convertor.js` logic.
- The shared module defines:
  - Target-to-extension mapping.
  - Target-to-backend-route mapping.
  - File selection, thumbnail rendering, settings panel, and download flow.
  - SSE-driven progress ring and error notifications.

```mermaid
flowchart TD
  PickFile["User picks ODT file"] --> ShowThumb["Show ODT thumbnail and size"]
  ShowThumb --> ShowPanel["Show settings panel with optional output filename"]
  ShowPanel --> Submit["Submit to /api/odt/{target}/convert"]
  Submit --> Progress["SSE progress updates"]
  Progress --> Done{"Job done?"}
  Done -->|No| Progress
  Done -->|Yes| Download["Download converted file"]
```

**Diagram sources**
- [odt_convertor.js](file://frontend/tools/documents/odt_convertor/odt_convertor.js)
- [odt_docx.js](file://frontend/tools/documents/odt_convertor/odt_docx.js)
- [odt_pdf.js](file://frontend/tools/documents/odt_convertor/odt_pdf.js)
- [odt_html.js](file://frontend/tools/documents/odt_convertor/odt_html.js)
- [odt_md.js](file://frontend/tools/documents/odt_convertor/odt_md.js)
- [odt_rtf.js](file://frontend/tools/documents/odt_convertor/odt_rtf.js)
- [odt_txt.js](file://frontend/tools/documents/odt_convertor/odt_txt.js)

**Section sources**
- [odt_convertor.js](file://frontend/tools/documents/odt_convertor/odt_convertor.js)
- [odt_convertor.css](file://frontend/tools/documents/odt_convertor/odt_convertor.css)

### Job System and Background Execution
Background conversions are handled by a thread-pool executor and an in-memory job store:
- `job_executor.py` configures a bounded thread pool sized using CPU count and an environment variable.
- `jobs.py` maintains job state, progress, cancellation, and a progress monitor that gently advances visible progress during long-running phases.
- Engines call `set_progress` at key milestones and `set_done` when successful.

```mermaid
classDiagram
  class Job {
    +string id
    +string state
    +int progress
    +bytes result
    +string filename
    +string media_type
    +float created_at
    +float updated_at
    +bool cancelled
  }

  class JobExecutor {
    +int MAX_WORKERS
    +submit(task, *args)
  }

  class OdtEngine {
    +convert_odt(data, target_format, job_id) bytes
    -_convert_with_libreoffice(data, fmt, job_id) bytes
    -_convert_with_pandoc(data, fmt, job_id) bytes
  }

  class OdtRouter {
    +odt_to_pdf(file, output_filename)
    +odt_to_docx(file, output_filename)
    +odt_to_html(file, output_filename)
    +odt_to_rtf(file, output_filename)
    +odt_to_txt(file, output_filename)
    +odt_to_epub(file, output_filename)
    +odt_to_md(file, output_filename)
  }

  OdtRouter --> JobExecutor : "enqueues"
  JobExecutor --> OdtEngine : "runs worker"
  OdtEngine --> JobStore : "updates progress and result"
```

**Diagram sources**
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)
- [engine.py](file://backend/tools/documents/odt_convertor/engine.py)
- [router.py](file://backend/tools/documents/odt_convertor/router.py)

**Section sources**
- [jobs.py](file://backend/jobs.py)
- [job_executor.py](file://backend/job_executor.py)

## Dependency Analysis
The ODT conversion stack depends on external binaries and platform discovery utilities:

- LibreOffice is used for rich-format conversions.
- Pandoc is used for text-oriented and portable formats.
- On Windows, DOCX-to-PDF can optionally use Microsoft Word COM for higher fidelity.
- Platform tools provide binary discovery, install hints, and silent subprocess configuration.

```mermaid
graph LR
  OdtEngine["ODT Engine"] --> LibreOffice["LibreOffice Headless"]
  OdtEngine --> Pandoc["Pandoc"]
  DocxEngine["DOCX Engine"] --> LibreOffice
  DocxEngine --> Pandoc
  DocxEngine --> WordCOM["Microsoft Word COM (Windows)"]
  PlatformTools["platform_tools.py"] --> LibreOffice
  PlatformTools --> Pandoc
  PlatformTools --> WordCOM
```

**Diagram sources**
- [engine.py](file://backend/tools/documents/odt_convertor/engine.py)
- [engine.py](file://backend/tools/documents/docx_convertor/engine.py)
- [platform_tools.py](file://backend/platform_tools.py)

**Section sources**
- [platform_tools.py](file://backend/platform_tools.py)
- [engine.py](file://backend/tools/documents/odt_convertor/engine.py)
- [engine.py](file://backend/tools/documents/docx_convertor/engine.py)

## Performance Considerations
- **External process timeouts**: LibreOffice conversions have a longer timeout than Pandoc conversions because document rendering and PDF generation can be expensive.
- **Thread pool sizing**: The default worker count balances concurrency with resource usage. It can be tuned via an environment variable.
- **Temporary files**: Both engines write inputs and outputs to temporary directories; large documents increase disk I/O and memory pressure.
- **Progress reporting**: Granular progress reduces perceived latency, especially during long LibreOffice operations.
- **Batch conversion**: Because each conversion runs as a separate background job, batch workflows should respect the configured parallelism limit to avoid overwhelming the host system.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Issues and Resolutions

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Conversion fails with installation guidance | Required external binary not found | Install LibreOffice for PDF, DOCX, HTML, RTF; install Pandoc for TXT, EPUB, Markdown. Use the platform-specific install hints provided by the platform tools. |
| LibreOffice conversion raises an error with exit code | Invalid ODT file, unsupported content, or LibreOffice failure | Verify the ODT file opens correctly in LibreOffice or another ODT reader. Check stderr details returned by the engine. |
| Pandoc conversion fails | Missing Pandoc or invalid ODT structure | Install Pandoc and retry. For complex ODT features, prefer LibreOffice-based targets like DOCX or PDF. |
| DOCX-to-PDF fidelity issues on Windows | Word COM unavailable or failed | Ensure Microsoft Word is installed on Windows. The engine will fall back to LibreOffice automatically. |
| No progress update during long conversion | Native conversion phase does not emit granular events | The job monitor gently advances progress; wait for completion or check final job state. |
| Output filename has wrong extension | Output filename normalization did not append expected suffix | Provide a filename ending with the target extension, or let the backend append it automatically. |

**Section sources**
- [engine.py](file://backend/tools/documents/odt_convertor/engine.py)
- [engine.py](file://backend/tools/documents/docx_convertor/engine.py)
- [platform_tools.py](file://backend/platform_tools.py)
- [jobs.py](file://backend/jobs.py)

## Conclusion
The ODT conversion subsystem provides a robust, asynchronous pipeline for converting OpenDocument Text files into widely used formats. LibreOffice handles rich formatting and layout-sensitive targets, while Pandoc provides portable text-oriented outputs. The design separates concerns across frontend wrappers, a FastAPI router, conversion engines, and shared job infrastructure.

For best results:
- Use LibreOffice-based targets for preserving styles, tables, images, headers, footers, and page layout.
- Use Pandoc-based targets for lightweight extraction or portability where rich formatting is less important.
- Prefer DOCX or PDF when migrating between proprietary office suites.
- Validate fonts and embedded objects after conversion, especially when moving between different operating systems or office suite versions.
- Monitor job progress and errors through the standard SSE and job store contract.

[No sources needed since this section summarizes without analyzing specific files]