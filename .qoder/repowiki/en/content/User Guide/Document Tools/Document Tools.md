# Document Tools

<cite>
**Referenced Files in This Document**   
- [README.md](file://README.md)
- [modules.json](file://modules.json)
- [backend/main.py](file://backend/main.py)
- [frontend/scripts/documents.js](file://frontend/scripts/documents.js)
- [backend/tools/documents/pdf_tools/merger/router.py](file://backend/tools/documents/pdf_tools/merger/router.py)
- [backend/tools/documents/pdf_tools/splitter/router.py](file://backend/tools/documents/pdf_tools/splitter/router.py)
- [backend/tools/documents/pdf_tools/compressor/router.py](file://backend/tools/documents/pdf_tools/compressor/router.py)
- [backend/tools/documents/pdf_tools/encrypt/router.py](file://backend/tools/documents/pdf_tools/encrypt/router.py)
- [backend/tools/documents/pdf_tools/rotate/router.py](file://backend/tools/documents/pdf_tools/rotate/router.py)
- [backend/tools/documents/pdf_tools/editor/router.py](file://backend/tools/documents/pdf_tools/editor/router.py)
- [backend/tools/documents/pdf_tools/water_mark/router.py](file://backend/tools/documents/pdf_tools/water_mark/router.py)
- [backend/tools/documents/pdf_tools/extractor/router.py](file://backend/tools/documents/pdf_tools/extractor/router.py)
- [backend/tools/documents/pdf_convertor/pdf_word/router.py](file://backend/tools/documents/pdf_convertor/pdf_word/router.py)
- [backend/tools/documents/pdf_convertor/pdf_excel/router.py](file://backend/tools/documents/pdf_convertor/pdf_excel/router.py)
- [backend/tools/documents/pdf_convertor/pdf_html/router.py](file://backend/tools/documents/pdf_convertor/pdf_html/router.py)
- [backend/tools/documents/pdf_convertor/pdf_txt/router.py](file://backend/tools/documents/pdf_convertor/pdf_txt/router.py)
- [backend/tools/documents/pdf_convertor/pdf_ppt/router.py](file://backend/tools/documents/pdf_convertor/pdf_ppt/router.py)
- [backend/tools/documents/pdf_convertor/pdf_images/router.py](file://backend/tools/documents/pdf_convertor/pdf_images/router.py)
- [backend/tools/documents/pdf_convertor/images_pdf/router.py](file://backend/tools/documents/pdf_convertor/images_pdf/router.py)
- [backend/tools/documents/docx_convertor/router.py](file://backend/tools/documents/docx_convertor/router.py)
- [backend/tools/documents/xlsx_convertor/router.py](file://backend/tools/documents/xlsx_convertor/router.py)
- [backend/tools/documents/pptx_convertor/router.py](file://backend/tools/documents/pptx_convertor/router.py)
- [backend/tools/documents/txt_convertor/router.py](file://backend/tools/documents/txt_convertor/router.py)
- [backend/tools/documents/odt_convertor/router.py](file://backend/tools/documents/odt_convertor/router.py)
- [backend/tools/documents/csv_convertor/router.py](file://backend/tools/documents/csv_convertor/router.py)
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
ToolCEO is a Windows desktop application that provides 172 offline file conversion tools, including a complete set of 55 document tools. The documentation objective focuses on those 55 document tools and organizes them into four functional areas:

- **PDF Operations:** Splitter, Merger, Compressor, Encrypt/Decrypt, Rotate, Editor, Watermark, Image Extractor.
- **Format Conversions from PDF:** PDF to Excel, Word, HTML, Text, PowerPoint, Images, and Images to PDF.
- **Office Suite Support:** DOCX, XLSX, PPTX, ODT converters with multiple targets.
- **Text Processing Tools:** TXT converter plus CSV data processing tools.

The project emphasizes local-only processing, drag-and-drop input, batch queues, background jobs, Server-Sent Events progress streaming, and on-demand heavy conversion modules such as Office, OCR, Document, eBook, and Media.

**Section sources**
- [README.md:1-100](file://README.md#L1-L100)
- [README.md:100-180](file://README.md#L100-L180)
- [modules.json:1-29](file://modules.json#L1-L29)

## Project Structure
The document tooling spans three layers:

| Layer | Responsibility | Key locations |
|---|---|---|
| Frontend UI | Tool cards, category navigation, drop zones, per-tool client behavior | `frontend/scripts/documents.js`, `frontend/tools/documents/**` |
| Backend API | FastAPI routers for each tool or converter family | `backend/tools/documents/**` |
| Application wiring | Central router registration, job executor integration, SSE endpoints | `backend/main.py`, `backend/jobs.py`, `backend/job_executor.py` |

```mermaid
graph TB
    User["User"] --> Electron["Electron Desktop Shell"]
    Electron --> Frontend["Frontend Documents UI<br/>documents.js + tool panels"]
    Frontend --> LocalAPI["Local FastAPI Backend<br/>/api/* routes"]
    LocalAPI --> Routers["Document Tool Routers"]
    Routers --> JobExecutor["Job Executor<br/>Background Worker Pool"]
    JobExecutor --> Engines["Conversion Engines<br/>PDF, Office, Text, CSV"]
    LocalAPI --> SSE["SSE Progress Stream"]
    SSE --> Frontend
```

**Diagram sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [frontend/scripts/documents.js:1-100](file://frontend/scripts/documents.js#L1-L100)

**Section sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [frontend/scripts/documents.js:1-100](file://frontend/scripts/documents.js#L1-L100)

## Core Components
The 55 document tools are grouped by backend router families:

| Functional Area | Tools | Primary Router Family | Typical Inputs | Typical Outputs |
|---|---|---|---|---|
| PDF Operations | Merge, Split, Compress, Encrypt/Decrypt, Rotate, Edit, Watermark, Extract Images | `pdf_tools/*` | One or more PDFs | Modified PDF, ZIP archives, images |
| PDF Format Conversions | PDF → Excel, Word, HTML, TXT, PPT, Images; Images → PDF | `pdf_convertor/*` | PDF or images | DOCX, XLSX, HTML, TXT, PPTX, PNG/JPG ZIP, PDF |
| Office Suite Support | DOCX, XLSX, PPTX, ODT converters | `docx_convertor`, `xlsx_convertor`, `pptx_convertor`, `odt_convertor` | Office files | PDF, HTML, text, OpenDocument, EPUB, Markdown, JSON |
| Text Processing | TXT converter, CSV converter | `txt_convertor`, `csv_convertor` | Plain text or CSV | Structured documents, spreadsheets, code-friendly formats |

Each conversion router generally follows the same pattern:

1. Accept an uploaded file via multipart form.
2. Read raw bytes.
3. Normalize the output filename.
4. Create a job ID.
5. Submit work to the thread-pool job executor.
6. Return HTTP 202 with `{job_id}`.
7. The frontend polls `/api/progress/{job_id}` through SSE.
8. When finished, the frontend downloads the result from `/api/download/{job_id}`.

**Section sources**
- [backend/tools/documents/pdf_tools/merger/router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)
- [backend/tools/documents/pdf_tools/splitter/router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)
- [backend/tools/documents/pdf_tools/compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)
- [backend/tools/documents/pdf_convertor/pdf_word/router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_word/router.py#L1-L130)
- [backend/tools/documents/docx_convertor/router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)

## Architecture Overview
At runtime, the Electron shell launches the local FastAPI backend. The frontend renders the Documents dashboard, lets users select a tool, accept drag-and-drop or clipboard input, configure options, and submit requests. Long-running operations do not block the UI because they run in background workers.

```mermaid
sequenceDiagram
    participant User as "User"
    participant Frontend as "Documents UI"
    participant API as "FastAPI Router"
    participant Jobs as "Job Store"
    participant Worker as "Thread-Pool Worker"
    participant Engine as "Conversion Engine"

    User->>Frontend: Select document tool and upload file
    Frontend->>API: POST /api/<tool>/... with file and options
    API->>Jobs: Create job and return job_id (HTTP 202)
    Frontend->>API: Subscribe to /api/progress/{job_id} via SSE
    API->>Worker: Submit background task
    Worker->>Engine: Execute conversion or transformation
    Engine-->>Worker: Result bytes or error
    Worker->>Jobs: Update progress and mark done
    Frontend->>API: Download result from /api/download/{job_id}
    API-->>Frontend: Output file or archive
```

**Diagram sources**
- [backend/main.py:120-199](file://backend/main.py#L120-L199)
- [backend/tools/documents/pdf_tools/merger/router.py:120-188](file://backend/tools/documents/pdf_tools/merger/router.py#L120-L188)
- [backend/tools/documents/pdf_convertor/pdf_word/router.py:90-130](file://backend/tools/documents/pdf_convertor/pdf_word/router.py#L90-L130)

## Detailed Component Analysis

### PDF Operations

#### PDF Merger
The PDF Merger combines two or more PDFs into one ordered document.

| Aspect | Details |
|---|---|
| UI | Card labeled “Merge PDFs” in the Documents panel. Users add multiple PDFs in order. |
| Preview | `/api/pdf/merger/info` returns page count and a first-page thumbnail so each queue card can show metadata before merging. |
| Batch limit | Minimum 2 files, maximum 20 files per merge request. |
| Options | Per-file passwords, optional output filename. |
| Output | Single merged PDF. |
| Workflow | Add files → preview thumbnails → reorder if needed → merge → download merged result. |

```mermaid
flowchart TD
    Start["Add PDFs to Merge Queue"] --> Info["GET Page Count and Thumbnail"]
    Info --> Validate{"2–20 PDFs?"}
    Validate -->|No| Error["Show Validation Error"]
    Validate -->|Yes| Submit["POST /api/pdf/merger/merge"]
    Submit --> Job["Return job_id"]
    Job --> Progress["Poll SSE progress"]
    Progress --> Done{"Job done?"}
    Done -->|No| Progress
    Done -->|Yes| Download["Download merged.pdf"]
```

**Diagram sources**
- [backend/tools/documents/pdf_tools/merger/router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)

**Section sources**
- [frontend/scripts/documents.js:40-120](file://frontend/scripts/documents.js#L40-L120)
- [backend/tools/documents/pdf_tools/merger/router.py:1-188](file://backend/tools/documents/pdf_tools/merger/router.py#L1-L188)

#### PDF Splitter
The Splitter supports two modes:

| Mode | Input | Behavior | Output |
|---|---|---|---|
| Range split | `start_page`, `end_page` | Extracts pages within the range. | Single PDF named `split_{start}-{end}.pdf`. |
| Auto-chunk split | No range provided | Automatically chunks pages using `_auto_chunk_size`. | ZIP archive named `split_pdfs.zip`. |

Additional capabilities include synchronous page-count and thumbnail helpers used by the UI.

```mermaid
flowchart TD
    Upload["Upload PDF"] --> RangeCheck{"Start and End Pages Provided?"}
    RangeCheck -->|No| Chunk["Compute Auto Chunk Size"]
    Chunk --> Zip["Submit chunked ZIP job"]
    RangeCheck -->|Yes| ValidateRange{"End >= Start?"}
    ValidateRange -->|No| RangeError["Return 422 validation error"]
    ValidateRange -->|Yes| RangeSplit["Submit single PDF split job"]
    Zip --> Progress["SSE progress"]
    RangeSplit --> Progress
    Progress --> Download["Download ZIP or split PDF"]
```

**Diagram sources**
- [backend/tools/documents/pdf_tools/splitter/router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)

**Section sources**
- [backend/tools/documents/pdf_tools/splitter/router.py:1-132](file://backend/tools/documents/pdf_tools/splitter/router.py#L1-L132)

#### PDF Compressor
The Compressor reduces PDF size while preserving structure, with an optional target file size.

| Option | Meaning |
|---|---|
| Password | Unlock password for encrypted PDFs. |
| Max file size | Target output size in bytes; omitted means structural compression only. |
| Output filename | Custom name ending in `.pdf`. |

Preview endpoint returns page count, file size, and a first-page thumbnail. Compression runs as an async job.

**Section sources**
- [backend/tools/documents/pdf_tools/compressor/router.py:1-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L1-L143)

#### Encrypt / Decrypt and ToolCEO Vault
The Encrypt/Decrypt router handles standard PDF encryption and decryption, plus ToolCEO’s proprietary `.tceo` vault format.

| Endpoint | Purpose | Input | Output |
|---|---|---|---|
| `/api/encrypt` | Encrypt PDF with permissions | File, user password, optional owner password, encryption level, permission flags | Encrypted PDF |
| `/api/decrypt` | Unlock protected PDF | File, password | Unlocked PDF |
| `/api/check-encryption` | Inspect encryption status and restrictions | File | Encryption metadata |
| `/api/vault-lock` | Lock PDF into `.tceo` container | File, password, optional hint | `.tceo` binary |
| `/api/vault-unlock` | Recover PDF from `.tceo` | `.tceo` file, password | Unlocked PDF |
| `/api/vault-check` | Check whether file is a `.tceo` container | File | Container status |

Errors are normalized into structured responses such as `incorrect_password`, `invalid_file`, `not_encrypted`, `password_too_short`, and `not_tceo_file`.

**Section sources**
- [backend/tools/documents/pdf_tools/encrypt/router.py:1-200](file://backend/tools/documents/pdf_tools/encrypt/router.py#L1-L200)

#### Rotate and Delete Pages
The Rotate tool provides:

- A preview helper returning page count and thumbnail.
- A base64-based rotation endpoint where the frontend sends page rotations and optional deleted pages.
- Rotation values validated to `0`, `90`, `180`, or `270` degrees.

```mermaid
flowchart TD
    Load["Load Base64 PDF"] --> ValidateRotations["Validate Rotation Angles"]
    ValidateRotations --> Valid{"All angles 0/90/180/270?"}
    Valid -->|No| AngleError["Return validation error"]
    Valid -->|Yes| Apply["Apply Rotations and Deleted Pages"]
    Apply --> Encode["Encode Output as Base64"]
    Encode --> Response["Return rotated PDF payload"]
```

**Diagram sources**
- [backend/tools/documents/pdf_tools/rotate/router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)

**Section sources**
- [backend/tools/documents/pdf_tools/rotate/router.py:1-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L1-L121)

#### Edit PDF
The Editor router exposes:

- `/api/pdf/editor/info`: placeholder readiness metadata.
- `/api/pdf/editor/load-pages`: load a PDF and return editable page thumbnails.
- `/api/pdf/editor/save`: save edited pages back into a PDF.

This is a prompt-based editing workspace where the frontend manipulates page images and submits edits to the backend.

**Section sources**
- [backend/tools/documents/pdf_tools/editor/router.py:1-104](file://backend/tools/documents/pdf_tools/editor/router.py#L1-L104)

#### Watermark
Watermark support includes text watermarks and signature-style overlays.

| Option | Default | Description |
|---|---:|---|
| Mode | `text` | Watermark mode; text or signature variants are supported. |
| Text | Empty string | Watermark text content. |
| Font family | `helv` | Font family for text watermarks. |
| Font size | `48.0` | Text watermark size. |
| Color | `#FF0000` | Watermark color. |
| Opacity | `0.5` | Transparency. |
| Angle | `-45.0` | Rotation angle. |
| Spacing | `0.0` | Repetition spacing. |
| Position | `x_pct=50`, `y_pct=50` | Center placement by default. |
| Signature data URL | Empty string | Optional embedded signature image. |
| Signature width percentage | `34.0` | Relative signature width. |

Output is a background job producing a watermarked PDF.

**Section sources**
- [backend/tools/documents/pdf_tools/water_mark/router.py:1-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L1-L152)

#### Extract Images
The Image Extractor pulls embedded images from PDFs.

| Capability | Details |
|---|---|
| Scope | All pages or selected pages. |
| Selected pages | JSON array of page numbers. |
| Password | Optional unlock password. |
| Output | ZIP archive containing extracted images. |
| Special case | If no embedded images exist, the job stores a special `NO_IMAGES:` error message so the frontend can show a non-fatal notification instead of a hard error. |

**Section sources**
- [backend/tools/documents/pdf_tools/extractor/router.py:1-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L1-L160)

### PDF Format Conversions

#### PDF to Word
Converts a PDF into an editable Microsoft Word document.

| Field | Purpose |
|---|---|
| File | Source PDF. |
| Password | Optional unlock password. |
| Output filename | Defaults to the source stem with `.docx`. |

Output MIME type is the official DOCX media type.

**Section sources**
- [backend/tools/documents/pdf_convertor/pdf_word/router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_word/router.py#L1-L130)

#### PDF to Excel
Extracts tables from PDFs into an Excel spreadsheet.

| Field | Purpose |
|---|---|
| File | Source PDF. |
| Password | Optional unlock password. |
| Output filename | Defaults to the source stem with `.xlsx`. |

**Section sources**
- [backend/tools/documents/pdf_convertor/pdf_excel/router.py:1-134](file://backend/tools/documents/pdf_convertor/pdf_excel/router.py#L1-L134)

#### PDF to HTML
Exports a PDF as a web page.

| Field | Purpose |
|---|---|
| File | Source PDF. |
| Password | Optional unlock password. |
| Output filename | Defaults to the source stem with `.html`. |

**Section sources**
- [backend/tools/documents/pdf_convertor/pdf_html/router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_html/router.py#L1-L130)

#### PDF to Text
Extracts plain text from a PDF.

| Field | Purpose |
|---|---|
| File | Source PDF. |
| Password | Optional unlock password. |
| Output filename | Defaults to the source stem with `.txt`. |

**Section sources**
- [backend/tools/documents/pdf_convertor/pdf_txt/router.py:1-130](file://backend/tools/documents/pdf_convertor/pdf_txt/router.py#L1-L130)

#### PDF to PowerPoint
Converts a PDF into a PowerPoint presentation.

| Field | Purpose |
|---|---|
| File | Source PDF. |
| Password | Optional unlock password. |
| Output filename | Defaults to the source stem with `_converted.pptx`. |

**Section sources**
- [backend/tools/documents/pdf_convertor/pdf_ppt/router.py:1-133](file://backend/tools/documents/pdf_convertor/pdf_ppt/router.py#L1-L133)

#### PDF to Images
Renders each PDF page as an image and bundles results in a ZIP archive.

| Field | Purpose |
|---|---|
| File | Source PDF. |
| Password | Optional unlock password. |
| Output filename | Defaults to the source stem with `_images.zip`. |

**Section sources**
- [backend/tools/documents/pdf_convertor/pdf_images/router.py:1-122](file://backend/tools/documents/pdf_convertor/pdf_images/router.py#L1-L122)

#### Images to PDF
Bundles one or more images into PDF(s).

| Field | Values | Behavior |
|---|---|---|
| Files | One or more images | Processed in upload order. |
| Output filename | Optional | Defaults to `images_converted`. |
| PDF mode | `single` or `individual` | `single` creates one PDF; `individual` creates one PDF per image and delivers them as a ZIP when multiple images are uploaded. |

**Section sources**
- [backend/tools/documents/pdf_convertor/images_pdf/router.py:1-117](file://backend/tools/documents/pdf_convertor/images_pdf/router.py#L1-L117)

### Office Suite Support

#### DOCX Converter
DOCX files can be converted into six targets:

| Target | Output Extension | Description |
|---|---:|---|
| PDF | `.pdf` | Printable, fixed-layout document. |
| HTML | `.html` | Web-friendly document. |
| ODT | `.odt` | LibreOffice/OpenDocument Writer format. |
| TXT | `.txt` | Plain text extraction. |
| EPUB | `.epub` | eBook format. |
| MD | `.md` | Markdown. |

**Section sources**
- [backend/tools/documents/docx_convertor/router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)

#### XLSX Converter
Excel spreadsheets can be converted into six targets:

| Target | Output Extension | Notes |
|---|---:|---|
| PDF | `.pdf` | Spreadsheet layout preserved. |
| CSV | `.csv` | Single sheet becomes one CSV; multiple sheets become a ZIP. |
| HTML | `.html` | Spreadsheet rendered as HTML. |
| ODS | `.ods` | LibreOffice/OpenDocument Spreadsheet format. |
| TXT | `.txt` | Text representation. |
| JSON | `.json` | Array of objects per sheet. |

CSV handling has a dedicated enqueue path because multi-sheet spreadsheets require ZIP packaging.

**Section sources**
- [backend/tools/documents/xlsx_convertor/router.py:1-200](file://backend/tools/documents/xlsx_convertor/router.py#L1-L200)

#### PPTX Converter
PowerPoint presentations support six targets:

| Target | Output Extension | Notes |
|---|---:|---|
| PDF | `.pdf` | Fixed presentation layout. |
| HTML | `.html` | Web-friendly slides. |
| Images | `.zip` | Each slide becomes a PNG inside a ZIP. |
| ODP | `.odp` | LibreOffice/OpenDocument Impress format. |
| TXT | `.txt` | Text extraction from slides. |
| PPTX | `.pptx` | Repair and compress by re-saving. |

**Section sources**
- [backend/tools/documents/pptx_convertor/router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)

#### ODT Converter
OpenDocument Writer documents support seven targets:

| Target | Output Extension |
|---|---|
| PDF | `.pdf` |
| DOCX | `.docx` |
| HTML | `.html` |
| RTF | `.rtf` |
| TXT | `.txt` |
| EPUB | `.epub` |
| MD | `.md` |

**Section sources**
- [backend/tools/documents/odt_convertor/router.py:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)

### Text Processing Tools

#### TXT Converter
Plain text files can be converted into seven formats:

| Target | Output Extension | Use Case |
|---|---:|---|
| PDF | `.pdf` | Convert notes or logs into printable documents. |
| DOCX | `.docx` | Convert drafts into editable Word documents. |
| HTML | `.html` | Publish plain text as a webpage. |
| MD | `.md` | Generate Markdown for documentation or version control. |
| EPUB | `.epub` | Create eBook-ready files. |
| ODT | `.odt` | OpenDocument Writer compatibility. |
| RTF | `.rtf` | Legacy rich-text compatibility. |

**Section sources**
- [backend/tools/documents/txt_convertor/router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)

#### CSV Converter
CSV files support eight targets:

| Target | Output Extension | Typical Use Case |
|---|---|---|
| JSON | `.json` | Programmatic data pipelines. |
| XLSX | `.xlsx` | Spreadsheet analysis. |
| HTML | `.html` | Tabular reports. |
| MD | `.md` | Documentation tables. |
| PDF | `.pdf` | Printable tabular reports. |
| TXT | `.txt` | Plain text export. |
| XML | `.xml` | Data interchange. |
| SQL | `.sql` | Database import scripts. |

**Section sources**
- [backend/tools/documents/csv_convertor/router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)

## Dependency Analysis
The central backend wires every document tool into a single FastAPI application. Each tool owns its own router module, but they share common infrastructure:

| Shared Infrastructure | Role |
|---|---|
| `backend/main.py` | Registers all routers under `/api`. |
| `jobs.py` | Stores job state, progress, and results. |
| `job_executor.py` | Provides the background worker pool. |
| SSE router | Streams progress updates to the frontend. |
| Module system | Controls on-demand installation of Office, OCR, Document, eBook, and Media engines. |

```mermaid
graph LR
    Main["backend/main.py"] --> PdfTools["pdf_tools routers"]
    Main --> PdfConvertors["pdf_convertor routers"]
    Main --> DocxRouter["docx_convertor router"]
    Main --> XlsxRouter["xlsx_convertor router"]
    Main --> PptxRouter["pptx_convertor router"]
    Main --> TxtRouter["txt_convertor router"]
    Main --> OdtRouter["odt_convertor router"]
    Main --> CsvRouter["csv_convertor router"]
    PdfTools --> Jobs["jobs.py"]
    PdfConvertors --> Jobs
    DocxRouter --> Jobs
    XlsxRouter --> Jobs
    PptxRouter --> Jobs
    TxtRouter --> Jobs
    OdtRouter --> Jobs
    CsvRouter --> Jobs
    Jobs --> Executor["job_executor.py"]
```

**Diagram sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)

**Section sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)

## Performance Considerations
Several design choices make ToolCEO suitable for large documents and batch workflows:

| Concern | Implementation | Practical Guidance |
|---|---|---|
| Non-blocking UI | Heavy conversions run in a thread-pool worker. | Do not expect instant results for large PDFs or Office conversions. |
| Progress feedback | Background jobs emit progress events from 10% to 95%. | Use the SSE progress stream to keep users informed. |
| Large batches | Merger limits merges to 20 PDFs per request. | Split very large merge queues across multiple requests if needed. |
| Memory usage | Routers read uploaded files into memory before submitting jobs. | Avoid extremely large single uploads when RAM is constrained. |
| Modular engines | Office, OCR, Document, eBook, and Media engines are installed on demand. | Install required modules once; subsequent conversions stay offline. |
| ZIP outputs | Image extraction, PDF-to-images, multi-sheet CSV, and individual-image PDFs use ZIP archives. | Ensure enough disk space for temporary and final archives. |
| Thumbnails | First-page thumbnails are rendered at higher DPI for clarity. | Thumbnail generation adds CPU cost during preview. |

Recommended workflows:

- **Merging many PDFs:** Group files into batches of up to 20. Verify order before merging.
- **Converting spreadsheets:** Prefer CSV or JSON for programmatic processing; prefer PDF or HTML for human-readable reports.
- **Extracting text:** Use PDF-to-TXT or TXT-to-Markdown for documentation pipelines.
- **Processing scanned PDFs:** Install the OCR module when available, then use PDF-to-Word, PDF-to-Text, or PDF-to-HTML.
- **Large images-to-PDF:** Use `individual` mode if you need separate PDFs; otherwise use `single` for a bundled document.

[No sources needed since this section provides general guidance derived from earlier analyzed files]

## Troubleshooting Guide

### Common Validation Errors

| Symptom | Likely Cause | Resolution |
|---|---|---|
| “At least two PDF files are required to merge.” | Merger received fewer than two files. | Upload at least two PDFs. |
| “Maximum 20 PDF files per merge request.” | Too many files in one merge operation. | Split into smaller batches. |
| “end_page must be >= start_page.” | Invalid page range in splitter. | Swap or correct the range. |
| “Invalid File Format. Please select a valid PDF file.” | Non-PDF file uploaded to a PDF tool. | Upload a real PDF. |
| “Invalid PDF payload. Expected base64 encoded PDF data.” | Editor or rotate endpoint received malformed base64. | Re-upload the file or check frontend encoding. |
| “Wrong password” or `incorrect_password` | Incorrect PDF or vault password. | Retry with the correct password. |
| “File is not a valid PDF document” or `invalid_file` | Corrupted or unsupported file. | Replace the source file. |
| “no embedded images” in extractor | PDF contains no embedded images. | Treat as informational; try another PDF. |

### Diagnostic Endpoints
- `/health`: Confirms the backend is running and indicates mobile transfer capability.
- `/api/pdf/page-count`: Quick page-count check without full processing.
- `/api/pdf/thumbnail`: Quick first-page thumbnail check.
- `/api/pdf/extractor/info`: Preview helper for the extractor.
- `/api/pdf/watermark/info`: Preview helper for watermarking.
- `/api/pdf/compressor/info`: Preview helper for compression.
- `/api/pdf/merger/info`: Preview helper for merger.
- `/api/pdf/rotate/info`: Preview helper for rotation.
- `/api/pdf/editor/info`: Editor readiness check.

**Section sources**
- [backend/main.py:160-199](file://backend/main.py#L160-L199)
- [backend/tools/documents/pdf_tools/splitter/router.py:40-90](file://backend/tools/documents/pdf_tools/splitter/router.py#L40-L90)
- [backend/tools/documents/pdf_tools/extractor/router.py:90-160](file://backend/tools/documents/pdf_tools/extractor/router.py#L90-L160)
- [backend/tools/documents/pdf_tools/water_mark/router.py:90-152](file://backend/tools/documents/pdf_tools/water_mark/router.py#L90-L152)
- [backend/tools/documents/pdf_tools/compressor/router.py:80-143](file://backend/tools/documents/pdf_tools/compressor/router.py#L80-L143)
- [backend/tools/documents/pdf_tools/merger/router.py:90-188](file://backend/tools/documents/pdf_tools/merger/router.py#L90-L188)
- [backend/tools/documents/pdf_tools/rotate/router.py:60-121](file://backend/tools/documents/pdf_tools/rotate/router.py#L60-L121)
- [backend/tools/documents/pdf_tools/editor/router.py:40-104](file://backend/tools/documents/pdf_tools/editor/router.py#L40-L104)

## Conclusion
ToolCEO’s 55 document tools provide a cohesive, locally executed workflow for PDF manipulation, cross-format conversion, office-document interoperability, and text/data processing. The architecture separates lightweight routing logic from heavier engine work, uses background jobs for responsiveness, and offers consistent progress tracking through SSE. For power users, the most important habits are:

- Keep merge batches under 20 files.
- Use preview endpoints to validate inputs before expensive conversions.
- Install only the required modular engines.
- Choose ZIP outputs for multi-file results like images or multi-sheet exports.
- Treat extractor “no images” outcomes as informational rather than fatal.

Together, these patterns make ToolCEO suitable for both everyday document tasks and larger-scale local document pipelines.

[No sources needed since this section summarizes without analyzing specific files]