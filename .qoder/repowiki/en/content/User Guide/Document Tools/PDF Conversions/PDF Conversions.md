# PDF Conversions

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [backend/routers/pdf_conversions.py](file://backend/routers/pdf_conversions.py)
- [backend/converters/pdf_converter.py](file://backend/converters/pdf_converter.py)
- [backend/converters/pdf_engine.py](file://backend/converters/pdf_engine.py)
- [backend/tools/documents/pdf_convertor/pdf_word/engine.py](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py)
- [backend/tools/documents/pdf_convertor/pdf_excel/engine.py](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py)
- [backend/tools/documents/pdf_convertor/pdf_ppt/engine.py](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py)
- [backend/tools/documents/pdf_convertor/pdf_html/engine.py](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py)
- [backend/tools/documents/pdf_convertor/pdf_images/engine.py](file://backend/tools/documents/pdf_convertor/pdf_images/engine.py)
- [backend/tools/documents/pdf_convertor/pdf_txt/engine.py](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py)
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
This document explains the PDF conversion capabilities available in the project, focusing on supported output formats: Word (DOCX), Excel (XLSX), PowerPoint (PPTX), HTML, images (PNG and JPEG), and plain text. It describes how conversions are implemented, what options are exposed, expected output characteristics, limitations, and practical guidance for complex PDFs such as scanned documents, embedded fonts, graphics-heavy pages, and password-protected files.

The system provides two complementary conversion paths:
- Lightweight API endpoints under `/convert` that use Pandoc, PyMuPDF, or LibreOffice directly.
- Dedicated per-format engines under `backend/tools/documents/pdf_convertor/*` that offer richer behavior, OCR pre-passes, structured table detection, presentation layout handling, and SSE progress reporting.

At a high level, ToolCEO is an offline, local-first file-conversion application running on Windows, with a FastAPI backend that processes uploads in background jobs and exposes Server-Sent Events for progress tracking. The PDF tool family includes eight core tools plus seven PDF-to-other-format conversions.

**Section sources**
- [README.md:1-200](file://README.md#L1-L200)

## Project Structure
The PDF conversion subsystem spans three layers:

| Layer | Responsibility | Key files |
|---|---|---|
| HTTP routing | Accepts multipart uploads, creates jobs, returns job IDs, and dispatches background tasks | [backend/routers/pdf_conversions.py](file://backend/routers/pdf_conversions.py) |
| Conversion adapters | Thin wrappers around external tools or internal converters | [backend/converters/pdf_converter.py](file://backend/converters/pdf_converter.py) |
| Heavy conversion engines | Format-specific logic, OCR, layout analysis, and output construction | Engines under `backend/tools/documents/pdf_convertor/*` |
| Shared PDF engine | Page manipulation, compression, encryption, metadata, OCR, splitting, merging | [backend/converters/pdf_engine.py](file://backend/converters/pdf_engine.py) |

```mermaid
graph TB
    Client["Client App"] --> Router["FastAPI Router<br/>/convert/*"]
    Router --> JobQueue["Background Job Executor"]
    JobQueue --> Converter["pdf_converter.py"]
    Converter --> ExternalTools["Pandoc / LibreOffice / PyMuPDF"]
    JobQueue --> Engines["Per-Format Engines<br/>pdf_word / pdf_excel / pdf_ppt / pdf_html / pdf_images / pdf_txt"]
    Engines --> SharedEngine["pdf_engine.py"]
    Engines --> ExternalTools
```

**Diagram sources**
- [backend/routers/pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [backend/converters/pdf_converter.py:1-248](file://backend/converters/pdf_converter.py#L1-L248)
- [backend/converters/pdf_engine.py:1-316](file://backend/converters/pdf_engine.py#L1-L316)

**Section sources**
- [backend/routers/pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [backend/converters/pdf_converter.py:1-248](file://backend/converters/pdf_converter.py#L1-L248)
- [backend/converters/pdf_engine.py:1-316](file://backend/converters/pdf_engine.py#L1-L316)

## Core Components

### HTTP Conversion Endpoints
The `/convert` router exposes several POST endpoints. Each accepts one or more uploaded files, creates a job, submits a background task, and immediately returns a job ID with status 202.

| Endpoint | Input | Output | Notes |
|---|---|---|---|
| `POST /convert/pdf-to-docx` | Single PDF | DOCX bytes | Uses Pandoc in the adapter layer; dedicated engine exists under `pdf_word`. |
| `POST /convert/pdf-to-html` | Single PDF | HTML bytes | Uses Pandoc in the adapter layer; dedicated engine exists under `pdf_html`. |
| `POST /convert/pdf-to-txt` | Single PDF | TXT bytes | Uses Pandoc in the adapter layer; dedicated engine exists under `pdf_txt`. |
| `POST /convert/pdf-to-images` | Single PDF + optional `dpi` form field | ZIP of JPEG images | Default DPI is 150, range 72–600. |
| `POST /convert/docx-to-pdf` | DOCX | PDF | Uses LibreOffice. |
| `POST /convert/html-to-pdf` | HTML | PDF | Uses LibreOffice. |
| `POST /convert/md-to-pdf` | Markdown | PDF | Uses Pandoc. |
| `POST /convert/images-to-pdf` | Multiple images | Combined PDF | Uses PyMuPDF. |

The lightweight adapter layer also contains direct implementations of PDF-to-DOCX, PDF-to-HTML, PDF-to-TXT via Pandoc, and PDF-to-JPEG images via PyMuPDF. These are simpler than the dedicated engines and do not include the same rich post-processing or OCR pre-pass behaviors.

**Section sources**
- [backend/routers/pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [backend/converters/pdf_converter.py:1-248](file://backend/converters/pdf_converter.py#L1-L248)

### Shared PDF Engine
The shared engine implements PDF utilities that many conversions rely on:
- Merging multiple PDFs.
- Splitting by page range, into individual pages, or into chunked ranges.
- Compression with garbage collection and deflate.
- Rotation of selected or all pages.
- Watermarking.
- AES-256 encryption and decryption.
- Metadata extraction.
- Standalone OCR using Tesseract through PyMuPDF rendering and pytesseract/Pillow.

These operations are used by tool families beyond PDF conversions, but they also provide foundational capabilities such as opening encrypted PDFs, rasterizing pages at configurable DPI, and producing searchable PDFs when Tesseract is available.

**Section sources**
- [backend/converters/pdf_engine.py:1-316](file://backend/converters/pdf_engine.py#L1-L316)

## Architecture Overview
PDF conversions follow a consistent flow:

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Router as "FastAPI Router"
    participant Jobs as "Job Store"
    participant Executor as "Job Executor"
    participant Engine as "Conversion Engine"
    participant Storage as "Temporary Filesystem"
    participant Tools as "External Tools"

    Client->>Router: Upload PDF
    Router->>Jobs: Create job
    Router-->>Client: {job_id}
    Router->>Executor: Submit conversion task
    Executor->>Engine: Convert PDF bytes
    Engine->>Storage: Write temporary input
    Engine->>Tools: Invoke converter if needed
    Tools-->>Engine: Produce output bytes
    Engine->>Jobs: Update progress milestones
    Engine->>Jobs: Mark job done with result
    Client->>Router: Download result via job_id
```

There are two main implementation patterns:
1. **Adapter pattern**: The router calls functions from `pdf_converter.py`, which invoke Pandoc, LibreOffice, or PyMuPDF directly.
2. **Dedicated engine pattern**: Each format has its own module under `backend/tools/documents/pdf_convertor/<format>/engine.py`, providing richer behavior such as scanned-PDF detection, OCR pre-passes, structured data reconstruction, slide layout selection, and detailed progress milestones.

**Diagram sources**
- [backend/routers/pdf_conversions.py:1-158](file://backend/routers/pdf_conversions.py#L1-L158)
- [backend/converters/pdf_converter.py:1-248](file://backend/converters/pdf_converter.py#L1-L248)

## Detailed Component Analysis

### PDF to Word (DOCX)
The dedicated engine converts PDFs to editable Word documents using LibreOffice headless with the writer PDF import filter. Its goals are to preserve text, images, styles, and layout rather than reconstruct content manually.

Key behaviors:
- Detects whether the PDF has any extractable text.
- If the PDF is image-only, it attempts an OCR pre-pass using Tesseract and pytesseract to produce a searchable PDF before sending it to LibreOffice.
- If Tesseract is unavailable, it proceeds with the original PDF and logs a warning about potentially missing text.
- Runs LibreOffice with a timeout and captures stderr/stdout for diagnostics.
- Reads the generated DOCX from the temporary directory.

Expected output:
- A `.docx` file containing editable text where possible.
- Images placed according to LibreOffice’s PDF import behavior.
- Styles and formatting preserved to the extent supported by LibreOffice’s PDF import pipeline.

Options:
- Password support through the engine’s `_open` helper.
- Progress milestones reported via a job ID.

Limitations:
- Complex layouts, custom fonts, vector graphics, and unusual PDF structures may not map perfectly to Word.
- Scanned PDFs without OCR will produce a DOCX based on rasterized content rather than editable text.
- Large or damaged PDFs can cause LibreOffice timeouts.

Typical scenarios:
- Converting reports, invoices, or forms into editable Word documents.
- Preparing scanned contracts for review by adding tracked changes or comments.

```mermaid
flowchart TD
    Start(["PDF → Word Entry"]) --> CheckText["Check Extractable Text"]
    CheckText --> HasText{"Any Text?"}
    HasText -->|Yes| LibreOffice["Run LibreOffice Writer PDF Import"]
    HasText -->|No| OcrAvailable{"Tesseract Available?"}
    OcrAvailable -->|Yes| OcrPass["Render Pages → OCR → Searchable PDF"]
    OcrAvailable -->|No| WarnScanned["Log Warning About Missing Text"]
    OcrPass --> LibreOffice
    LibreOffice --> ReadDocx["Read Generated DOCX"]
    WarnScanned --> ReadDocx
    ReadDocx --> Done(["Return DOCX Bytes"])
```

**Diagram sources**
- [backend/tools/documents/pdf_convertor/pdf_word/engine.py:1-327](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L1-L327)

**Section sources**
- [backend/tools/documents/pdf_convertor/pdf_word/engine.py:1-327](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L1-L327)

### PDF to Excel (XLSX)
The dedicated engine uses pdfplumber and pandas to extract tables and structured data from PDFs. It implements a multi-strategy approach because PDF tables vary widely.

Extraction strategies:
- **Ruled/lattice tables**: Use pdfplumber’s default line-based table extraction.
- **Rect-background tables**: Handle cases where filled rectangles color-code cells, such as attendance sheets. This strategy clusters word positions, separates free-text zones from structured columns, and builds rows from positional buckets.
- **Whitespace-only tables**: Fall back to pdfminer-style text extraction with tuned parameters.

Data quality features:
- Numeric coercion for currency-like strings while avoiding accidental conversion of dates or mixed tokens.
- Row grouping based on vertical clustering of word positions.
- Column band assignment based on repeated horizontal positions across rows.
- Self-checks for excessive empty cells or suspicious single-letter token sequences.

OCR support:
- Scanned PDFs are detected through PyMuPDF.
- If Tesseract is available, each page is rendered and converted into a searchable PDF before extraction.
- If Tesseract is unavailable, a warning note is written to the output sheet.

Expected output:
- An XLSX workbook containing reconstructed tables.
- Numbers and currency-like values coerced where safe.
- Free-text and structured zones separated according to positional heuristics.

Options:
- Password support through the engine’s PDF opener.
- Progress milestones via job ID.
- A maximum page guard (`_MAX_PAGES = 200`) to protect against extremely large inputs.

Limitations:
- Heuristic-based reconstruction is sensitive to irregular spacing, rotated text, merged cells, nested tables, and non-standard layouts.
- Tables without clear structural cues may be split incorrectly or merged into fewer columns.
- Very large PDFs are intentionally limited to 200 pages during processing.

Typical scenarios:
- Extracting spreadsheets, attendance records, financial tables, or tabular reports into editable XLSX files.
- Automating data ingestion from legacy PDF archives.

```mermaid
flowchart TD
    Start(["PDF → Excel Entry"]) --> Strategy["Detect Table Strategy"]
    Strategy --> Lines{"Lines Present?"}
    Lines -->|Yes| Ruled["Use pdfplumber Line Strategy"]
    Lines -->|No| Rects{"Rects ≥ Threshold?"}
    Rects -->|Yes| RectStrategy["Word Position Reconstruction<br/>Free-Text vs Structured Zone"]
    Rects -->|No| Fallback["Text Strategy Fallback"]
    Ruled --> Coerce["Coerce Safe Numeric Values"]
    RectStrategy --> Coerce
    Fallback --> Coerce
    Coerce --> BuildXlsx["Build XLSX Workbook"]
    BuildXlsx --> Done(["Return XLSX Bytes"])
```

**Diagram sources**
- [backend/tools/documents/pdf_convertor/pdf_excel/engine.py:1-500](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L1-L500)

**Section sources**
- [backend/tools/documents/pdf_convertor/pdf_excel/engine.py:1-500](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L1-L500)

### PDF to PowerPoint (PPTX)
The dedicated engine renders each PDF page as a high-resolution image and inserts it into a blank PowerPoint slide. Slide dimensions are chosen based on the first page’s aspect ratio:
- Approximately 16:9 → widescreen slide size.
- Approximately 4:3 → standard slide size.
- Otherwise → exact aspect ratio constrained to a reasonable slide width.

Rendering behavior:
- Default render resolution is 150 DPI.
- Small pages receive 200 DPI to maintain sharpness on high-DPI displays.
- Each page becomes one full-bleed slide with no placeholders.
- python-pptx embeds a placeholder thumbnail; the engine removes this entry so operating systems display the registered application icon instead.

Expected output:
- A `.pptx` file where every slide contains one rasterized page.
- No editable text or extracted content—this is a visual preservation path, not a semantic extraction path.

Options:
- Password support through the engine’s PDF opener.
- Progress milestones distributed evenly across pages.

Limitations:
- Text is not editable after conversion.
- Vector diagrams, charts, and embedded objects become raster images.
- Slide layouts are not reconstructed as native PowerPoint shapes or themes.

Typical scenarios:
- Turning multi-page PDFs into viewable presentations.
- Preserving scanned or graphics-heavy documents as slides.

```mermaid
flowchart TD
    Start(["PDF → PPTX Entry"]) --> Aspect["Compute First Page Aspect Ratio"]
    Aspect --> SlideSize["Choose Widescreen / Standard / Exact Match"]
    SlideSize --> Dpi["Select Render DPI"]
    Dpi --> ForEachPage["For Each Page: Render Image"]
    ForEachPage --> AddSlide["Add Blank Slide and Insert Full-Bleed Image"]
    AddSlide --> Save["Save PPTX"]
    Save --> StripThumb["Remove Placeholder Thumbnail"]
    StripThumb --> Done(["Return PPTX Bytes"])
```

**Diagram sources**
- [backend/tools/documents/pdf_convertor/pdf_ppt/engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)

**Section sources**
- [backend/tools/documents/pdf_convertor/pdf_ppt/engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)

### PDF to HTML
The dedicated engine uses LibreOffice headless to convert PDFs to HTML, then applies BeautifulSoup-based post-processing to improve semantic structure.

Post-processing passes:
1. Heading promotion: numbered bold paragraphs are promoted to `<h2>` or `<h3>`.
2. Table reconstruction: consecutive same-width paragraph grids are assembled into `<table>` elements.
3. Short-fragment merge: inline fragments split across small paragraphs are joined.
4. Paragraph join: continuation lines are merged unless sentence boundaries or new sentences are detected.

Scanned PDFs:
- Detected via PyMuPDF.
- If Tesseract is available, an OCR pre-pass produces a searchable PDF before LibreOffice conversion.
- If Tesseract is unavailable, conversion still runs but logs a warning about missing text.

Expected output:
- A self-contained HTML document.
- Improved headings and table markup compared to raw LibreOffice output.
- Web-friendly markup, though styling is primarily structural rather than a complete design-system recreation.

Options:
- Password support through the engine’s PDF opener.
- Progress milestones including OCR and post-processing phases.

Limitations:
- Semantic reconstruction is heuristic; complex layouts, floating objects, footnotes, and custom typography may not translate cleanly.
- Rich CSS styling is not guaranteed.
- Heavy images and complex graphics remain rasterized within the HTML workflow.

Typical scenarios:
- Generating web-friendly versions of reports.
- Publishing static documentation from PDFs.
- Archiving content in editable HTML for further web processing.

```mermaid
flowchart TD
    Start(["PDF → HTML Entry"]) --> ScanCheck["Scan PDF for Text"]
    ScanCheck --> Scanned{"Image-Only?"}
    Scanned -->|Yes| MaybeOcr["Try OCR Pre-Pass"]
    Scanned -->|No| LibreOfficeHtml["LibreOffice HTML Export"]
    MaybeOcr --> LibreOfficeHtml
    LibreOfficeHtml --> PostProcess["BeautifulSoup Post-Processing"]
    PostProcess --> Pass1["Heading Promotion"]
    Pass1 --> Pass2["Table Reconstruction"]
    Pass2 --> Pass3["Fragment Merge"]
    Pass3 --> Pass4["Paragraph Join"]
    Pass4 --> Done(["Return UTF-8 HTML Bytes"])
```

**Diagram sources**
- [backend/tools/documents/pdf_convertor/pdf_html/engine.py:1-542](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L1-L542)

**Section sources**
- [backend/tools/documents/pdf_convertor/pdf_html/engine.py:1-542](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L1-L542)

### PDF to Images
There are two relevant image-related paths:

1. Lightweight endpoint `/convert/pdf-to-images`:
   - Renders each page to JPEG.
   - Returns a ZIP archive named after the input stem.
   - Supports a `dpi` form parameter from 72 to 600.
   - Default DPI is 150.

2. Dedicated engine `pdf_images/engine.py`:
   - Renders each page to PNG at 150 DPI.
   - Packs results into a ZIP archive.
   - Names files with zero-padded page numbers.
   - Provides progress milestones and password support.

Expected output:
- One image per page.
- JPEG images for the lightweight endpoint.
- PNG images for the dedicated engine.

Options:
- Resolution control through DPI.
- Password support in the dedicated engine.

Limitations:
- Images are rasterizations; text and vectors are not editable.
- High DPI increases memory and output size.
- Complex pages with transparency or unusual color spaces depend on PyMuPDF’s renderer.

Typical scenarios:
- Creating thumbnails or previews.
- Batch-rendering large PDF collections for archival or viewing.
- Producing printable image sets.

```mermaid
flowchart TD
    Start(["PDF → Images Entry"]) --> OpenPdf["Open PDF"]
    OpenPdf --> IteratePages["Iterate Pages"]
    IteratePages --> Render["Render Page at Selected DPI"]
    Render --> Encode["Encode as JPEG or PNG"]
    Encode --> Zip["Write Into ZIP Archive"]
    Zip --> Done(["Return ZIP Bytes"])
```

**Diagram sources**
- [backend/converters/pdf_converter.py:1-248](file://backend/converters/pdf_converter.py#L1-L248)
- [backend/tools/documents/pdf_convertor/pdf_images/engine.py:1-132](file://backend/tools/documents/pdf_convertor/pdf_images/engine.py#L1-L132)

**Section sources**
- [backend/converters/pdf_converter.py:1-248](file://backend/converters/pdf_converter.py#L1-L248)
- [backend/tools/documents/pdf_convertor/pdf_images/engine.py:1-132](file://backend/tools/documents/pdf_convertor/pdf_images/engine.py#L1-L132)

### PDF to Plain Text
Two text extraction paths exist:

1. Lightweight endpoint `/convert/pdf-to-txt`:
   - Uses Pandoc with the plain text target.
   - Simple and fast, but less control over layout-aware parsing.

2. Dedicated engine `pdf_txt/engine.py`:
   - Uses pdfminer.six with tuned layout parameters (`line_margin=0.5`, `char_margin=2.0`) to better preserve reading order in multi-column PDFs.
   - Applies known CID and bad-Unicode replacements for problematic glyphs.
   - Detects scanned PDFs and optionally performs OCR through Tesseract before extraction.
   - Returns empty or near-empty text for scanned PDFs without OCR, and injects a warning message in that case.

Expected output:
- UTF-8 text.
- Better column ordering for standard single-column and some multi-column layouts.
- Corrected common glyph mapping issues.

Options:
- Password support through the engine’s PDF opener.
- OCR pre-pass when Tesseract is available.

Limitations:
- Highly complex layouts, overlapping text, rotated text, and deeply nested annotations may not extract perfectly.
- Scanned PDFs without OCR return little or no useful text.
- Embedded fonts with non-standard encodings require fallback corrections.

Typical scenarios:
- Extracting searchable text from digital PDFs.
- Feeding document content into search indexes or NLP pipelines.
- Converting reports into plain text for archival or scripting.

```mermaid
flowchart TD
    Start(["PDF → TXT Entry"]) --> CheckText["Check Extractable Text"]
    CheckText --> Scanned{"Image-Only?"}
    Scanned -->|Yes| MaybeOcr["Try OCR Pre-Pass"]
    Scanned -->|No| Pdfminer["Extract With pdfminer.six"]
    MaybeOcr --> Pdfminer
    Pdfminer --> FixEncoding["Apply Known Glyph Replacements"]
    FixEncoding --> EmptyCheck{"Text Empty and Scanned Without OCR?"}
    EmptyCheck -->|Yes| InjectWarning["Inject Warning Message"]
    EmptyCheck -->|No| ReturnText["Return UTF-8 Text"]
    InjectWarning --> ReturnText
```

**Diagram sources**
- [backend/tools/documents/pdf_convertor/pdf_txt/engine.py:1-291](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L1-L291)

**Section sources**
- [backend/tools/documents/pdf_convertor/pdf_txt/engine.py:1-291](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L1-L291)

## Dependency Analysis
The PDF conversion stack depends on both Python libraries and external binaries.

| Dependency | Role | Used By |
|---|---|---|
| PyMuPDF (`fitz`) | PDF loading, rasterization, page manipulation, encryption, metadata | All engines, shared engine, lightweight image adapter |
| Pandoc | PDF-to-DOCX, PDF-to-HTML, PDF-to-TXT, Markdown-to-PDF | Lightweight adapter layer |
| LibreOffice (`soffice`) | DOCX↔PDF, HTML→PDF, PDF-to-DOCX and PDF-to-HTML in dedicated engines | Lightweight adapter and dedicated engines |
| pdfplumber | Table and position extraction for PDF-to-Excel | Excel engine |
| pandas | DataFrame and workbook construction for Excel output | Excel engine |
| pytesseract + Pillow | OCR rendering and text recognition | Shared OCR, Word, HTML, TXT engines |
| python-pptx | PowerPoint slide creation | PowerPoint engine |
| BeautifulSoup + lxml | HTML cleanup and semantic reconstruction | HTML engine |

```mermaid
graph LR
    PdfConverter["pdf_converter.py"] --> Pandoc["Pandoc"]
    PdfConverter --> LibreOffice["LibreOffice"]
    PdfConverter --> PyMuPDF["PyMuPDF"]
    WordEngine["pdf_word/engine.py"] --> LibreOffice
    HtmlEngine["pdf_html/engine.py"] --> LibreOffice
    ExcelEngine["pdf_excel/engine.py"] --> Pdfplumber["pdfplumber"]
    ExcelEngine --> Pandas["pandas"]
    PptEngine["pdf_ppt/engine.py"] --> PythonPptx["python-pptx"]
    HtmlEngine --> BeautifulSoup["BeautifulSoup"]
    TxtEngine["pdf_txt/engine.py"] --> Pdfminer["pdfminer.six"]
    AllEngines["All Engines"] --> SharedEngine["pdf_engine.py"]
    SharedEngine --> Tesseract["Tesseract OCR"]
    SharedEngine --> Pillow["Pillow"]
```

**Diagram sources**
- [backend/converters/pdf_converter.py:1-248](file://backend/converters/pdf_converter.py#L1-L248)
- [backend/tools/documents/pdf_convertor/pdf_word/engine.py:1-327](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L1-L327)
- [backend/tools/documents/pdf_convertor/pdf_excel/engine.py:1-500](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L1-L500)
- [backend/tools/documents/pdf_convertor/pdf_ppt/engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)
- [backend/tools/documents/pdf_convertor/pdf_html/engine.py:1-542](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L1-L542)
- [backend/tools/documents/pdf_convertor/pdf_txt/engine.py:1-291](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L1-L291)
- [backend/converters/pdf_engine.py:1-316](file://backend/converters/pdf_engine.py#L1-L316)

**Section sources**
- [backend/converters/pdf_converter.py:1-248](file://backend/converters/pdf_converter.py#L1-L248)
- [backend/converters/pdf_engine.py:1-316](file://backend/converters/pdf_engine.py#L1-L316)
- [backend/tools/documents/pdf_convertor/pdf_word/engine.py:1-327](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L1-L327)
- [backend/tools/documents/pdf_convertor/pdf_excel/engine.py:1-500](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L1-L500)
- [backend/tools/documents/pdf_convertor/pdf_ppt/engine.py:1-324](file://backend/tools/documents/pdf_convertor/pdf_ppt/engine.py#L1-L324)
- [backend/tools/documents/pdf_convertor/pdf_html/engine.py:1-542](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L1-L542)
- [backend/tools/documents/pdf_convertor/pdf_txt/engine.py:1-291](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L1-L291)

## Performance Considerations
- **Batch processing**: The backend supports background jobs and SSE progress. For large queues, monitor memory and disk usage because temporary directories and in-memory PDF objects are created during conversion.
- **DPI sensitivity**: Higher image DPI improves clarity but increases CPU time, RAM, and output size. The image endpoint supports 72–600 DPI; the dedicated image engine defaults to 150 DPI, and the PowerPoint engine chooses 150 or 200 DPI depending on page size.
- **OCR cost**: OCR adds significant processing time. It is only triggered when no extractable text is found and Tesseract is available.
- **LibreOffice subprocess timeout**: Word and HTML engines set a 300-second timeout for LibreOffice conversions. Very large or corrupted PDFs may exceed this limit.
- **Excel page limit**: The Excel engine caps processing at 200 pages to avoid excessive memory consumption on huge PDFs.
- **Compression and optimization**: The shared engine can compress PDFs, remove unused objects, and downsample images, which is useful before heavy conversions or archival storage.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Issues and Resolutions
| Symptom | Likely Cause | Recommended Action |
|---|---|---|
| Pandoc not found error | Pandoc binary missing from PATH | Install Pandoc and ensure it is accessible on PATH. |
| LibreOffice not found error | LibreOffice binary missing | Install LibreOffice and verify `soffice` resolves correctly. |
| LibreOffice timeout | Very large, damaged, or resource-heavy PDF | Reduce PDF complexity, test smaller pages, or check for corruption. |
| Empty or garbled text output | Scanned PDF without OCR or bad font encoding | Install Tesseract and retry; use the dedicated TXT engine which applies glyph correction. |
| Poor table accuracy in Excel output | Irregular spacing, merged cells, or non-rulled tables | Review source layout; consider preprocessing the PDF or exporting from the originating system. |
| Presentation looks pixelated | Low render DPI or very small source pages | Use higher DPI for images; the PPT engine already adapts DPI for small pages. |
| Password-protected PDF fails | Missing or incorrect password | Supply the correct password to the engine or decrypt the PDF first. |
| HTML lacks semantic structure | Complex PDFs without tagged structure | Expect heuristic reconstruction; manual cleanup may be required. |

### Scanned PDFs
- Detection is performed by checking whether any page contains extractable text.
- If Tesseract is available, each page is rendered to an image and converted into a searchable PDF before the main conversion.
- If Tesseract is unavailable, conversions still run but warn that text may be missing.

### Complex Fonts and Graphics
- Embedded fonts with non-standard encodings can produce wrong Unicode codepoints. The TXT engine applies known replacements for common problematic mappings.
- Graphics-heavy PDFs are best handled as images or presentations when editable text is not required.
- Vector graphics and charts often become rasterized in image and PowerPoint outputs.

### Password Protection
- Engines open encrypted PDFs and require a password when needed.
- Incorrect passwords raise explicit errors.
- Encryption and decryption utilities are available in the shared PDF engine for pre-processing workflows.

**Section sources**
- [backend/converters/pdf_converter.py:1-248](file://backend/converters/pdf_converter.py#L1-L248)
- [backend/tools/documents/pdf_convertor/pdf_word/engine.py:1-327](file://backend/tools/documents/pdf_convertor/pdf_word/engine.py#L1-L327)
- [backend/tools/documents/pdf_convertor/pdf_html/engine.py:1-542](file://backend/tools/documents/pdf_convertor/pdf_html/engine.py#L1-L542)
- [backend/tools/documents/pdf_convertor/pdf_txt/engine.py:1-291](file://backend/tools/documents/pdf_convertor/pdf_txt/engine.py#L1-L291)
- [backend/converters/pdf_engine.py:1-316](file://backend/converters/pdf_engine.py#L1-L316)

## Conclusion
The PDF conversion system offers multiple pathways tailored to different needs:
- **PDF to Word**: Best for converting structured documents into editable formats, with LibreOffice-driven layout and style preservation and optional OCR for scanned PDFs.
- **PDF to Excel**: Best for extracting tables and numeric data, using layered strategies for ruled, rect-background, and whitespace-based layouts.
- **PDF to PowerPoint**: Best for preserving visual slide layouts by rasterizing pages into full-bleed slides.
- **PDF to HTML**: Best for generating web-friendly markup with heading and table cleanup.
- **PDF to images**: Best for batch rendering pages at controlled resolution.
- **PDF to text**: Best for text extraction, with pdfminer-based layout tuning and OCR fallback.

For production use, choose the dedicated engines when you need OCR, structured data handling, semantic cleanup, or robust progress reporting. Use the lightweight `/convert` endpoints for simple, fast conversions backed by Pandoc and PyMuPDF. Always account for the limits of PDF as a fixed-layout format: perfect fidelity cannot be guaranteed for complex fonts, graphics, tables, and proprietary layouts.

[No sources needed since this section summarizes without analyzing specific files]