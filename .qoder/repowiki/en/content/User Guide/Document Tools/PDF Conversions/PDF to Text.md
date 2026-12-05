# PDF to Text

<cite>
**Referenced Files in This Document**
- [pdf_engine.py](file://backend/converters/pdf_engine.py)
- [pdf_converter.py](file://backend/converters/pdf_converter.py)
- [pdf_txt/engine.py](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py)
- [pdf_txt/router.py](file://backend/tools/documents/pdf_convertor/pdf_txt/router.py)
- [pdf_conversions.py](file://backend/routers/pdf_conversions.py)
- [pdf_tools.py](file://backend/routers/pdf_tools.py)
- [platform_tools.py](file://backend/platform_tools.py)
- [requirements.txt](file://backend/requirements.txt)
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
This document explains how the project converts PDF documents into plain text. Two distinct conversion paths are available:

- **Fast Pandoc-based path:** The general `/api/convert/pdf-to-txt` endpoint delegates PDF-to-text conversion to Pandoc. It is suitable for machine-readable PDFs and is integrated with the generic conversion job pipeline.
- **Specialized pdfminer.six path:** The `/api/pdf/txt/*` endpoints use a dedicated engine that reads PDF content streams, reconstructs text layout, optionally performs OCR on scanned pages, and applies encoding fixes. This path provides more control over multi-column layouts, character mapping issues, and progress reporting.

The system runs locally, uses in-memory processing where possible, and integrates with optional external tools such as Tesseract OCR and Pandoc.

## Project Structure
PDF-to-text functionality spans routers, converters, and specialized tool engines:

```mermaid
graph TB
    Client["Client / Frontend"] --> RouterGeneral["PDF Conversions Router<br/>/api/convert/pdf-to-txt"]
    Client --> RouterTxt["PDF TXT Router<br/>/api/pdf/txt/*"]

    RouterGeneral --> ConverterPdf["PDF Converter<br/>pdf_to_txt via Pandoc"]
    RouterTxt --> EngineTxt["PDF TXT Engine<br/>pdfminer + optional OCR"]

    EngineTxt --> FitZ["PyMuPDF (fitz)<br/>page inspection, thumbnails, OCR rendering"]
    EngineTxt --> PdfMiner["pdfminer.six<br/>text extraction"]
    EngineTxt --> Tesseract["Tesseract OCR<br/>optional, image-only PDFs"]

    ConverterPdf --> Pandoc["Pandoc CLI<br/>external binary"]

    RouterGeneral --> JobStore["Job Store<br/>progress, results"]
    RouterTxt --> JobStore
    EngineTxt --> JobStore
```

**Diagram sources**
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [pdf_converter.py:1-200](file://backend/converters/pdf_converter.py#L1-L200)
- [pdf_txt/router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_txt/router.py#L1-L130)
- [pdf_txt/engine.py:1-291](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L1-L291)
- [pdf_engine.py:1-200](file://backend/converters/pdf_engine.py#L1-L200)

**Section sources**
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [pdf_converter.py:1-200](file://backend/converters/pdf_converter.py#L1-L200)
- [pdf_txt/router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_txt/router.py#L1-L130)
- [pdf_txt/engine.py:1-291](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L1-L291)

## Core Components

### General PDF-to-Text Endpoint via Pandoc
The general conversion router exposes `/api/convert/pdf-to-txt`. It accepts a PDF file, creates a background job, and calls `pdf_to_txt`, which invokes Pandoc with the `plain` output format.

Key responsibilities:
- Accept uploaded files asynchronously.
- Create a job ID and return `202 Accepted`.
- Run the conversion in a worker thread pool.
- Stream progress through the shared job store.
- Deliver the resulting `.txt` file through the download mechanism.

This path is fast and simple but depends on an installed Pandoc binary and does not perform custom OCR or layout reconstruction beyond what Pandoc produces.

**Section sources**
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [pdf_converter.py:1-200](file://backend/converters/pdf_converter.py#L1-L200)

### Specialized PDF-to-Text Engine
The specialized engine under `tools/documents/pdf_convertor/pdf_txt` implements a richer extraction workflow:

1. Open the PDF using PyMuPDF.
2. Detect whether the PDF contains any extractable text.
3. If no text layer exists, attempt an OCR pre-pass using Tesseract when available.
4. Extract text using `pdfminer.six` with tuned layout parameters.
5. Apply known CID and Unicode correction rules.
6. Encode the result as UTF-8 bytes.

This engine is better suited for complex layouts, multi-column documents, and documents with non-standard glyph mappings.

**Section sources**
- [pdf_txt/engine.py:1-291](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L1-L291)

### Router for PDF-to-Text Tool
The router exposes two endpoints:

| Endpoint | Method | Purpose | Input | Output |
|---|---:|---|---|---|
| `/api/pdf/txt/info` | POST | Return page count, file size, and first-page thumbnail | PDF file, optional password | JSON with metadata and base64 JPEG thumbnail |
| `/api/pdf/txt/convert` | POST | Extract plain text from a PDF | PDF file, optional password, optional output filename | Background job; returns `job_id`; frontend polls SSE progress and downloads result |

The convert endpoint submits a thread-pool job, updates progress milestones, and stores the final UTF-8 text file.

**Section sources**
- [pdf_txt/router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_txt/router.py#L1-L130)

## Architecture Overview
The PDF-to-text architecture separates HTTP routing, job execution, and engine logic.

```mermaid
sequenceDiagram
    participant UI as "Frontend"
    participant Router as "FastAPI Router"
    participant Jobs as "Job Store"
    participant Pool as "Thread Pool"
    participant Engine as "PDF TXT Engine"
    participant FitZ as "PyMuPDF"
    participant Miner as "pdfminer.six"
    participant Tess as "Tesseract OCR"

    UI->>Router: "POST /api/pdf/txt/convert"
    Router->>Jobs: "Create job"
    Router-->>UI: "{ job_id } 202"
    Router->>Pool: "Submit _run_job(convert_pdf_to_txt)"
    Pool->>Engine: "convert_pdf_to_txt(data, password, job_id)"
    Engine->>FitZ: "Open PDF, check text layers"
    alt "Scanned PDF and Tesseract available"
        Engine->>Tess: "Render pages and run OCR"
        Tess-->>Engine: "Searchable PDF bytes"
    end
    Engine->>Miner: "Extract text with LAParams"
    Miner-->>Engine: "Raw text"
    Engine->>Engine: "Fix CID/Unicode mapping"
    Engine-->>Pool: "UTF-8 text bytes"
    Pool->>Jobs: "Set done with .txt result"
    UI->>Jobs: "Poll progress / Download result"
```

**Diagram sources**
- [pdf_txt/router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_txt/router.py#L1-L130)
- [pdf_txt/engine.py:1-291](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L1-L291)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)

## Detailed Component Analysis

### PDF TXT Engine: Data Flow and Algorithms
The engine processes PDFs through a staged pipeline.

```mermaid
flowchart TD
    Start(["convert_pdf_to_txt"]) --> OpenDoc["Open PDF with PyMuPDF"]
    OpenDoc --> CheckText{"Has extractable text?"}
    CheckText -->|Yes| SkipOcr["Skip OCR pre-pass"]
    CheckText -->|No| OcrAttempt["Attempt OCR pre-pass with Tesseract"]
    OcrAttempt --> OcrSuccess{"OCR succeeded?"}
    OcrSuccess -->|Yes| UseOcrPdf["Use searchable PDF for extraction"]
    OcrSuccess -->|No| ScannedFallback["Mark as scanned without OCR"]
    SkipOcr --> Extract["Extract text with pdfminer.six"]
    UseOcrPdf --> Extract
    ScannedFallback --> Extract
    Extract --> FixEncoding["Apply CID and Unicode replacements"]
    FixEncoding --> ReportReady["Report 90% progress"]
    ReportReady --> CheckEmpty{"Scanned without OCR and empty text?"}
    CheckEmpty -->|Yes| AddWarning["Add user-facing warning about missing OCR"]
    CheckEmpty -->|No| EncodeUtf8["Encode as UTF-8"]
    AddWarning --> EncodeUtf8
    EncodeUtf8 --> Done(["Return text bytes"])
```

**Diagram sources**
- [pdf_txt/engine.py:1-291](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L1-L291)

#### Text Extraction Algorithm
The extraction algorithm uses `pdfminer.six`:

- It opens each PDF page through `PDFPage.get_pages`.
- It uses `PDFPageInterpreter` and `TextConverter` with `LAParams`.
- Layout parameters include:
  - `line_margin=0.5` to tighten line grouping.
  - `char_margin=2.0` to join characters into words properly.
  - `detect_vertical=False` to avoid vertical text detection unless explicitly needed.
- The converter writes UTF-8 text into an in-memory buffer.
- After extraction, known bad CID codes and incorrect Unicode glyphs are replaced.

This approach favors readability over strict structural fidelity. It is designed to improve multi-column reading order compared with simpler single-column extraction.

**Section sources**
- [pdf_txt/engine.py:201-291](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L201-L291)

#### OCR Support for Scanned Documents
OCR support is conditional:

1. The engine inspects every page using PyMuPDF to determine whether any page has extractable text.
2. If all pages lack text, it treats the PDF as scanned.
3. It attempts to render each page at 300 DPI, convert it to PNG, and run Tesseract’s `image_to_pdf_or_hocr` with language `eng`.
4. The resulting OCR pages are merged back into a searchable PDF using PyMuPDF.
5. Text extraction then runs against this searchable PDF.
6. If Tesseract is unavailable or import fails, the engine logs a warning and continues with the original PDF, potentially returning empty text.

Important limitations in the current implementation:
- OCR language is hardcoded to `eng`.
- No multilingual language selection is exposed through the API.
- OCR quality depends on image resolution and Tesseract configuration.

**Section sources**
- [pdf_txt/engine.py:1-200](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L1-L200)

#### Encoding and Character Set Handling
The engine handles several encoding-related challenges:

- `pdfminer.six` is configured to write UTF-8 output.
- Some embedded fonts map glyphs incorrectly, especially ligatures or arrows stored in private-use slots.
- A fixed replacement table maps known bad Unicode code points and `(cid:N)` fallback strings to expected characters.
- Examples include corrections for arrow-like symbols and bullet-like symbols.

This is a targeted fix rather than a full font-table resolver. Unmapped or unusual glyphs may still produce placeholders or incorrect characters.

**Section sources**
- [pdf_txt/engine.py:150-200](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L150-L200)
- [pdf_txt/engine.py:201-291](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L201-L291)

#### Password Handling
Password protection is handled before text extraction:

- The engine opens the PDF with PyMuPDF.
- If the document requires authentication, it prompts for a password.
- An incorrect password raises a `ValueError`.
- The same password is passed to `pdfminer.six` during page iteration.

This allows encrypted PDFs to be processed if the correct password is supplied.

**Section sources**
- [pdf_txt/engine.py:100-150](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L100-L150)
- [pdf_txt/engine.py:201-291](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L201-L291)

### General Pandoc-Based Path
The general conversion path is simpler:

- The router calls `pdf_to_txt`.
- `pdf_to_txt` locates Pandoc.
- It writes the input PDF to a temporary file.
- It runs `pandoc input.pdf -t plain -o output.txt`.
- It reads the resulting text file and returns its bytes.

Advantages:
- Minimal Python-side parsing logic.
- Uses a mature document converter.

Limitations:
- Requires Pandoc to be installed and discoverable.
- Does not provide custom layout tuning or OCR integration.
- Error handling wraps subprocess failures into a runtime error.

**Section sources**
- [pdf_converter.py:1-200](file://backend/converters/pdf_converter.py#L1-L200)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)

### Router Integration and Job Pipeline
Both routes share similar job patterns:

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Router as "Router"
    participant Executor as "job_executor"
    participant Store as "jobs"
    participant Worker as "Worker Thread"
    participant Engine as "Conversion Function"

    Client->>Router: "Upload PDF"
    Router->>Store: "create_job()"
    Router-->>Client: "job_id"
    Router->>Executor: "submit(_run_job)"
    Executor->>Worker: "Invoke task"
    Worker->>Store: "set_progress(10)"
    Worker->>Engine: "Run conversion"
    Engine-->>Worker: "Result bytes"
    Worker->>Store: "set_done(result, filename, media_type)"
    Client->>Store: "Poll progress / download"
```

**Diagram sources**
- [pdf_txt/router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_txt/router.py#L1-L130)
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)

**Section sources**
- [pdf_txt/router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_txt/router.py#L1-L130)
- [pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)

## Dependency Analysis
The PDF-to-text stack depends on Python packages and optional external binaries:

| Dependency | Role | Required? | Notes |
|---|---|---:|---|
| FastAPI | HTTP routing and async request handling | Yes | Defines endpoints and form/file uploads |
| uvicorn | ASGI server | Yes | Runs the backend service |
| PyMuPDF (`fitz`) | PDF loading, page inspection, thumbnails, OCR rendering | Yes | Used by both general and specialized paths |
| pdfminer.six | PDF text extraction with layout parameters | Yes | Primary engine for the specialized PDF-to-text tool |
| pytesseract | Bridge to Tesseract OCR | Optional | Only used when scanning image-only PDFs |
| Pillow | Image handling for OCR rendering | Optional | Required by pytesseract usage |
| Pandoc | External document converter | Optional | Used by the general `/api/convert/pdf-to-txt` path |

```mermaid
graph LR
    Router["FastAPI Router"] --> PyMuPDF["PyMuPDF"]
    Router --> PdfMiner["pdfminer.six"]
    Router --> Pandoc["Pandoc CLI"]
    Engine["PDF TXT Engine"] --> PyMuPDF
    Engine --> PdfMiner
    Engine --> Tesseract["Tesseract OCR"]
    Engine --> Pillow["Pillow"]
```

**Diagram sources**
- [requirements.txt:1-21](file://backend/requirements.txt#L1-L21)
- [pdf_txt/engine.py:1-291](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L1-L291)
- [pdf_converter.py:1-200](file://backend/converters/pdf_converter.py#L1-L200)

**Section sources**
- [requirements.txt:1-21](file://backend/requirements.txt#L1-L21)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)

## Performance Considerations
- **In-memory processing:** Most PDF operations open data directly from bytes and avoid writing intermediate files except when invoking Pandoc or Tesseract.
- **Page iteration:** Both PyMuPDF and pdfminer.six iterate pages sequentially. Memory usage grows with document size and rasterization cost for OCR.
- **OCR cost:** Rendering at 300 DPI and running OCR per page is CPU-intensive. For large scanned PDFs, expect longer processing times.
- **Progress reporting:** The specialized engine reports milestones at 10%, 20–48% for OCR, 50% for extraction start, 90% for completion, and 95% before finalization.
- **Compression and splitting:** Although not part of text extraction, the broader PDF engine supports compression, splitting, merging, rotation, and watermarking using PyMuPDF. These operations can reduce downstream OCR and processing costs when applied before extraction.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Issues and Resolutions

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Empty or near-empty text from scanned PDF | No OCR engine installed or OCR failed | Install Tesseract OCR and ensure it is discoverable by the platform tools |
| Incorrect special characters or arrows | Non-standard embedded font mapping or ligature slot reuse | Review and extend the CID replacement table in the specialized engine |
| Password-protected PDF fails | Missing or incorrect password | Supply the correct password through the API |
| Pandoc-based conversion fails | Pandoc not installed or not on PATH | Install Pandoc or use the specialized pdfminer.six path |
| Multilingual PDFs produce poor OCR | Hardcoded English language setting | Extend OCR language configuration to match document languages |
| Multi-column layout is jumbled | pdfminer layout assumptions do not match document structure | Tune `LAParams` further or preprocess PDF layout before extraction |

### Recommended Post-Processing Steps
- Normalize whitespace: collapse multiple spaces, normalize tabs, and trim trailing spaces.
- Reconstruct paragraphs: detect blank lines or consistent indentation changes.
- Remove headers and footers: apply regex or position-based filters when extraction includes recurring page artifacts.
- Handle watermarks: remove repeated overlay text if present.
- Validate encoding: ensure output is valid UTF-8 and handle surrogate or replacement characters.
- Preserve structure selectively: if semantic structure matters, consider converting to HTML or Markdown instead of plain text.

**Section sources**
- [pdf_txt/engine.py:1-291](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L1-L291)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)

## Conclusion
The project provides two complementary PDF-to-text strategies:

- Use the **general Pandoc path** for quick, standard conversions when Pandoc is available.
- Use the **specialized pdfminer.six path** for better control over layout, encoding fixes, progress reporting, and optional OCR for scanned documents.

For high-quality results:
- Prefer machine-readable PDFs whenever possible.
- Install Tesseract OCR for scanned forms, images, and printed documents.
- Inspect and extend encoding corrections for documents with unusual fonts.
- Apply post-processing to clean whitespace, remove artifacts, and reconstruct paragraphs.
- Choose the appropriate endpoint based on document type: research papers and legal documents benefit from the specialized engine, while scanned forms require OCR configuration.

[No sources needed since this section summarizes without analyzing specific files]