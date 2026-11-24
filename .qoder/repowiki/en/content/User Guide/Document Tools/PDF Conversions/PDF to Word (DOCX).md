# PDF to Word (DOCX)

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py)
- [router.py](file://backend/tools/documents/pdf_convertor/pdf_word/router.py)
- [pdf_engine.py](file://backend/converters/pdf_engine.py)
- [pdf_converter.py](file://backend/converters/pdf_converter.py)
- [main.py](file://backend/main.py)
- [pdf_conversions.py](file://backend/routers/pdf_conversions.py)
- [pdf_word.js](file://frontend/tools/documents/pdf_convertor/pdf_word/pdf_word.js)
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
This document explains the PDF-to-Word (DOCX) conversion functionality implemented in this project. The feature converts a PDF document into an editable Microsoft Word DOCX file while attempting to preserve text, images, layout, and styles through a headless LibreOffice pipeline. It also provides optional OCR preprocessing for scanned or image-only PDFs when Tesseract is available.

The implementation is local-first: files are processed on the user’s machine by a FastAPI backend that runs locally, and the Electron frontend coordinates uploads, progress, and downloads without sending documents to remote servers.

## Project Structure
The PDF-to-Word tool is organized as a self-contained tool module with a frontend script and a backend engine/router pair:

- Frontend client: `frontend/tools/documents/pdf_convertor/pdf_word/pdf_word.js`
- Backend router: `backend/tools/documents/pdf_convertor/pdf_word/router.py`
- Backend conversion engine: `backend/tools/documents/pdf_convertor/pdf_word/engine.py`
- Shared PDF utilities: `backend/converters/pdf_engine.py`
- Alternative PDF conversion path: `backend/converters/pdf_converter.py`
- Application router registration: `backend/main.py`
- Legacy conversion API routes: `backend/routers/pdf_conversions.py`
- Project overview and installation notes: `README.md`

```mermaid
graph TB
  FE["Frontend<br/>pdf_word.js"] --> API_INFO["Backend Router<br/>/api/pdf/word/info"]
  FE --> API_CONVERT["Backend Router<br/>/api/pdf/word/convert"]
  API_INFO --> ENGINE_INFO["Engine<br/>get_pdf_info()"]
  API_CONVERT --> JOB["Background Job Executor"]
  JOB --> ENGINE_CONVERT["Engine<br/>convert_pdf_to_word()"]
  ENGINE_CONVERT --> LO["LibreOffice Headless<br/>writer_pdf_import → DOCX"]
  ENGINE_CONVERT --> OCR["Optional Tesseract OCR<br/>for scanned PDFs"]
```

**Diagram sources**
- [pdf_word.js:1-359](file://frontend/tools/documents/pdf_convertor/pdf_word/pdf_word.js#L1-L359)
- [router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_word/router.py#L1-L130)
- [engine.py:1-327](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L1-L327)
- [main.py:1-199](file://backend/main.py#L1-L199)

**Section sources**
- [pdf_word.js:1-359](file://frontend/tools/documents/pdf_convertor/pdf_word/pdf_word.js#L1-L359)
- [router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_word/router.py#L1-L130)
- [engine.py:1-327](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L1-L327)
- [main.py:1-199](file://backend/main.py#L1-L199)

## Core Components

### Conversion Engine
The PDF-to-Word engine performs three main responsibilities:

1. **PDF inspection and password handling**: Opens the PDF using PyMuPDF, detects whether it is password-protected, and validates credentials.
2. **Scanned-PDF detection and optional OCR**: Checks every page for extractable text. If no text exists, it attempts an OCR pre-pass using Tesseract to create a searchable PDF before conversion.
3. **LibreOffice conversion**: Runs LibreOffice headless with the PDF import filter to produce a DOCX file, then returns the output bytes.

Key behaviors:
- Uses `--infilter=writer_pdf_import` so LibreOffice reads the actual PDF layout rather than relying on generic import behavior.
- Targets `docx:MS Word 2007 XML`.
- Uses a temporary directory for input and output during conversion.
- Emits progress milestones compatible with the shared job system.

**Section sources**
- [engine.py:1-327](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L1-L327)

### Backend Router
The router exposes two endpoints under `/api/pdf/word`:

| Endpoint | Method | Purpose | Request fields | Response |
|---|---|---|---|---|
| `/api/pdf/word/info` | POST | Synchronously inspect a PDF and return metadata plus a thumbnail | `file`, optional `password` | JSON with `page_count`, `file_size`, `thumbnail` |
| `/api/pdf/word/convert` | POST | Start an asynchronous conversion job | `file`, optional `password`, optional `output_filename` | JSON with `job_id` (HTTP 202) |

The convert endpoint:
- Validates that the requested filename ends with `.docx`.
- Creates a background job.
- Submits the engine function to the thread-pool executor.
- Updates job progress from 10% through completion and sets the final result.

**Section sources**
- [router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_word/router.py#L1-L130)

### Frontend Client
The frontend client implements a single-file conversion flow:

1. User selects a PDF.
2. The client calls `/api/pdf/word/info` to display page count, file size, and a first-page thumbnail.
3. If the backend call fails, it falls back to offline PDF parsing.
4. A settings panel lets the user optionally rename the output DOCX.
5. Submitting triggers `/api/pdf/word/convert` and begins SSE-based progress polling.
6. On success, the UI shows a download control for the generated DOCX.

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend pdf_word.js"
    participant Router as "Router /api/pdf/word"
    participant Job as "Job Executor"
    participant Engine as "Engine convert_pdf_to_word"
    participant LO as "LibreOffice"

    User->>FE: Select PDF
    FE->>Router: POST /info
    Router-->>FE: {page_count, file_size, thumbnail}
    User->>FE: Click Convert to Word
    FE->>Router: POST /convert
    Router-->>FE: {job_id}
    FE->>FE: Open SSE progress stream
    Router->>Job: Submit conversion job
    Job->>Engine: convert_pdf_to_word(data, password, job_id)
    Engine->>Engine: Inspect PDF and detect scanned pages
    alt Scanned PDF and Tesseract available
      Engine->>Engine: OCR pre-pass to searchable PDF
    end
    Engine->>LO: Run soffice writer_pdf_import → DOCX
    LO-->>Engine: DOCX bytes
    Engine-->>Job: Return DOCX bytes
    Job-->>FE: SSE progress updates
    FE-->>User: Show download for .docx
```

**Diagram sources**
- [pdf_word.js:200-359](file://frontend/tools/documents/pdf_convertor/pdf_word/pdf_word.js#L200-L359)
- [router.py:60-130](file://backend/tools/documents/pdf_convertor/pdf_word/router.py#L60-L130)
- [engine.py:201-327](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L201-L327)

**Section sources**
- [pdf_word.js:1-359](file://frontend/tools/documents/pdf_convertor/pdf_word/pdf_word.js#L1-L359)

## Architecture Overview
At runtime, the PDF-to-Word workflow spans four layers:

| Layer | Responsibility | Key Files |
|---|---|---|
| Frontend UI | File selection, preview, settings, progress, and download | `pdf_word.js` |
| HTTP API | Route requests, validate inputs, manage jobs | `router.py`, `main.py` |
| Conversion Logic | PDF inspection, OCR decision, LibreOffice invocation | `engine.py` |
| External Engines | LibreOffice headless and optional Tesseract OCR | System binaries |

```mermaid
graph TB
  subgraph "Electron Frontend"
    UI["pdf_word.js"]
  end

  subgraph "FastAPI Backend"
    APP["main.py"]
    ROUTER["router.py"]
    EXECUTOR["job_executor + job_store"]
  end

  subgraph "Conversion Engine"
    ENGINE["engine.py"]
  end

  subgraph "External Tools"
    LIBREOFFICE["LibreOffice soffice"]
    TESSERACT["Tesseract OCR"]
  end

  UI --> APP
  APP --> ROUTER
  ROUTER --> EXECUTOR
  EXECUTOR --> ENGINE
  ENGINE --> LIBREOFFICE
  ENGINE --> TESSERACT
```

**Diagram sources**
- [main.py:1-199](file://backend/main.py#L1-L199)
- [router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_word/router.py#L1-L130)
- [engine.py:1-327](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L1-L327)

## Detailed Component Analysis

### PDF Inspection and Password Handling
The engine opens the uploaded PDF bytes with PyMuPDF. If the document requires a password:
- Missing password raises a validation error.
- Incorrect password raises a validation error.
- Valid credentials allow normal processing.

This protects users from silent failures and ensures encrypted documents are handled explicitly.

**Section sources**
- [engine.py:120-160](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L120-L160)

### Scanned-PDF Detection and OCR Pre-Pass
The engine scans every page for extractable text. If all pages lack text, it treats the PDF as scanned:

- If Tesseract and its Python bindings are available, each page is rendered at 300 DPI, converted through Tesseract into a searchable PDF with an invisible text overlay, and merged back into one PDF.
- If Tesseract is unavailable, conversion proceeds with the original PDF and logs a warning that text may be missing.

This design avoids unnecessary OCR work for normal text PDFs while improving results for scanned reports, contracts, and forms.

```mermaid
flowchart TD
  Start(["Start convert_pdf_to_word"]) --> OpenPDF["Open PDF with PyMuPDF"]
  OpenPDF --> CheckText["Scan pages for extractable text"]
  CheckText --> IsScanned{"Any page has text?"}
  IsScanned -->|Yes| UseOriginal["Use original PDF"]
  IsScanned -->|No| DetectOCR{"Tesseract available?"}
  DetectOCR -->|Yes| OCRPass["Render pages to images<br/>Run Tesseract OCR<br/>Merge searchable PDF"]
  DetectOCR -->|No| SkipOCR["Skip OCR and warn"]
  OCRPass --> UseSearchable["Use OCR-generated searchable PDF"]
  SkipOCR --> UseOriginal
  UseOriginal --> LibreOffice["Run LibreOffice conversion"]
  UseSearchable --> LibreOffice
  LibreOffice --> Output["Return DOCX bytes"]
```

**Diagram sources**
- [engine.py:160-200](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L160-L200)
- [engine.py:201-327](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L201-L327)

**Section sources**
- [engine.py:160-200](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L160-L200)
- [engine.py:201-327](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L201-L327)

### LibreOffice Conversion Pipeline
The engine invokes LibreOffice headless with these important options:

| Option | Meaning |
|---|---|
| `--headless` | No GUI; suitable for server/desktop automation |
| `--norestore` | Avoid restoring previous sessions |
| `--nofirststartwizard` | Avoid first-run prompts |
| `--infilter=writer_pdf_import` | Use LibreOffice’s PDF import filter |
| `--convert-to docx:MS Word 2007 XML` | Target modern DOCX format |

If LibreOffice exits with a non-zero code or times out, the engine raises a descriptive error. The timeout is 300 seconds to accommodate large or complex PDFs.

```mermaid
flowchart TD
  Locate["Locate LibreOffice binary"] --> TempDir["Create temporary directory"]
  TempDir --> WriteInput["Write input.pdf"]
  WriteInput --> RunSOFFICE["Run soffice with writer_pdf_import"]
  RunSOFFICE --> Success{"Exit code zero?"}
  Success -->|Yes| ReadOutput["Read input.docx"]
  Success -->|No| RaiseError["Raise RuntimeError with stderr details"]
  ReadOutput --> Done(["Return DOCX bytes"])
  RaiseError --> Done
```

**Diagram sources**
- [engine.py:201-260](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L201-L260)

**Section sources**
- [engine.py:201-260](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L201-L260)

### Progress and Background Jobs
The backend uses a shared job system:

- The info endpoint is synchronous.
- The convert endpoint returns immediately with a job ID.
- Progress milestones include starting, OCR start, LibreOffice start, output reading, and completion.
- The frontend subscribes to SSE progress events and maps them to a visual progress ring.
- Errors are surfaced through the same job store so the frontend can show meaningful messages.

**Section sources**
- [router.py:60-130](file://backend/tools/documents/pdf_convertor/pdf_word/router.py#L60-L130)
- [engine.py:40-80](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L40-L80)
- [pdf_word.js:200-359](file://frontend/tools/documents/pdf_convertor/pdf_word/pdf_word.js#L200-L359)

### Alternative PDF-to-DOCX Path via Pandoc
There is also a separate PDF-to-DOCX conversion path under the legacy conversions router. It uses Pandoc instead of LibreOffice and does not include the same scanned-PDF detection or LibreOffice-specific PDF import filter. This path is useful to understand as a contrast: the primary PDF-to-Word tool uses LibreOffice for layout-aware conversion, while the legacy route delegates to Pandoc.

**Section sources**
- [pdf_converter.py:60-120](file://backend/converters/pdf_converter.py#L60-L120)
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)

## Dependency Analysis
The PDF-to-Word feature depends on several internal and external components:

| Dependency | Role | Availability Requirement |
|---|---|---|
| PyMuPDF (`fitz`) | PDF opening, page scanning, thumbnail generation, OCR PDF merging | Installed Python dependency |
| Tesseract OCR | Optional OCR preprocessing for scanned PDFs | Optional external binary and Python bindings |
| LibreOffice | Primary DOCX conversion engine | Required external binary |
| FastAPI router and job executor | HTTP routing and background execution | Internal backend modules |
| Electron frontend | Local UI, SSE progress, file handling | Built frontend application |

```mermaid
graph LR
  FRONTEND["pdf_word.js"] --> FASTAPI["FastAPI Router"]
  FASTAPI --> JOBS["Job Store & Executor"]
  JOBS --> ENGINE["PDF→Word Engine"]
  ENGINE --> PYMUPDF["PyMuPDF"]
  ENGINE --> LIBREOFFICE["LibreOffice"]
  ENGINE -.optional.-> TESSERACT["Tesseract OCR"]
```

**Diagram sources**
- [pdf_word.js:1-359](file://frontend/tools/documents/pdf_convertor/pdf_word/pdf_word.js#L1-L359)
- [router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_word/router.py#L1-L130)
- [engine.py:1-327](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L1-L327)

**Section sources**
- [engine.py:1-327](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L1-L327)
- [main.py:1-199](file://backend/main.py#L1-L199)

## Performance Considerations

### Conversion Time
- Normal text PDFs usually complete quickly because they skip OCR.
- Scanned PDFs with OCR add rendering and recognition time proportional to page count and resolution.
- Large or damaged PDFs may exceed the 300-second LibreOffice timeout.

### Memory and Disk Usage
- The engine writes the input PDF to a temporary directory and reads the output DOCX from the same directory.
- OCR renders pages at 300 DPI, which increases memory usage during the OCR pass.
- Temporary directories are cleaned up automatically after conversion.

### Optimization Opportunities
- For very large scanned PDFs, consider reducing OCR quality or splitting the PDF before conversion.
- Ensure LibreOffice is installed correctly so the subprocess does not fail due to PATH issues.
- Prefer text-based PDFs over scanned PDFs when editability and formatting fidelity are critical.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Issues

| Issue | Likely Cause | Recommended Action |
|---|---|---|
| Error about a password-protected PDF | The PDF requires a password but none was supplied | Supply the correct password in the conversion request |
| Incorrect password error | Wrong password provided | Verify and resubmit with the correct password |
| LibreOffice timed out | Very large, complex, or damaged PDF | Reduce PDF size, split pages, or retry later |
| LibreOffice exited with an error | Missing LibreOffice binary or unsupported PDF structure | Install LibreOffice and ensure it is accessible on PATH |
| Text is missing from scanned PDF | No OCR pre-pass could run | Install Tesseract OCR so the engine can generate a searchable PDF |
| DOCX output is missing | LibreOffice failed silently or produced unexpected filenames | Check LibreOffice logs and verify the input PDF is valid |
| Frontend shows “Lost connection to backend” | Backend stopped or network issue | Restart the local backend and retry |

### Formatting Challenges and Expected Behavior

| Formatting Area | How It Is Handled | Notes |
|---|---|---|
| Editable text | Extracted through LibreOffice’s PDF import filter | Text order and spacing depend on how the source PDF encodes layout |
| Images | Embedded images are preserved during conversion | Positioning may vary if the PDF relies on absolute positioning |
| Tables | Converted using LibreOffice’s layout parser | Complex nested tables may need manual adjustment in Word |
| Fonts | LibreOffice attempts to use embedded fonts | Missing fonts may cause substitution in the resulting DOCX |
| Headers and footers | Converted where recognized by the PDF import filter | Custom or unusual header/footer structures may require manual cleanup |
| Page numbers | Converted when represented as text elements | Layout-sensitive page numbers may shift slightly |
| Multi-column text | Interpreted according to PDF content streams | Column breaks may become line breaks or flow differently in DOCX |
| Bullet lists | Converted when list markers are encoded as text glyphs | Manual bullets may appear as plain characters and need reformatting |

### Practical Examples

#### Converting a Business Report
- Upload a multi-page PDF report.
- If the report contains a text layer, conversion preserves headings, paragraphs, and most table structures.
- If the report is scanned, enable OCR by installing Tesseract so text becomes searchable and editable.
- Review the DOCX and adjust column breaks, table borders, and headers/footers as needed.

#### Converting a Contract
- Contracts usually benefit from preserving exact paragraph structure and numbering.
- LibreOffice’s PDF import filter generally handles numbered lists and section titles better than plain-text extraction.
- If contract clauses are rasterized or use custom glyphs, OCR may recover text but will not reconstruct semantic contract structure.

#### Converting Financial Documents
- Financial tables often contain merged cells, currency symbols, and precise alignment.
- Expect that simple tables convert well, while highly styled or nested tables may need manual refinement in Word.
- Embedded charts or images should remain, but their placement may shift depending on how the PDF describes their bounding boxes.

**Section sources**
- [engine.py:120-327](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L120-L327)
- [router.py:60-130](file://backend/tools/documents/pdf_convertor/pdf_word/router.py#L60-L130)
- [pdf_word.js:200-359](file://frontend/tools/documents/pdf_convertor/pdf_word/pdf_word.js#L200-L359)

## Conclusion
The PDF-to-Word (DOCX) feature in this project centers on LibreOffice headless conversion with the PDF import filter. This approach prioritizes layout-aware conversion and improves the chances of preserving text, images, tables, and styling compared to simpler text extraction methods. Optional OCR support makes scanned PDFs usable, though it cannot fully reconstruct complex semantic layouts such as nested tables, multi-column flows, or custom headers.

For best results:
- Use text-based PDFs whenever possible.
- Install LibreOffice and, for scanned documents, install Tesseract OCR.
- Treat generated DOCX files as high-fidelity drafts that may require light manual editing.
- Use the built-in progress indicators and error messages to diagnose timeouts, missing dependencies, or password issues.

[No sources needed since this section summarizes without analyzing specific files]