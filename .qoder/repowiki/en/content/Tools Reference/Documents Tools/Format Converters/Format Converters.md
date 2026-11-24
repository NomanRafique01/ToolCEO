# Format Converters

<cite>
**Referenced Files in This Document**
- [docx engine](file://backend/tools/documents/docx_convertor/engine.py)
- [docx router](file://backend/tools/documents/docx_convertor/router.py)
- [xlsx engine](file://backend/tools/documents/xlsx_convertor/engine.py)
- [xlsx router](file://backend/tools/documents/xlsx_convertor/router.py)
- [pptx engine](file://backend/tools/documents/pptx_convertor/engine.py)
- [pptx router](file://backend/tools/documents/pptx_convertor/router.py)
- [odt engine](file://backend/tools/documents/odt_convertor/engine.py)
- [odt router](file://backend/tools/documents/odt_convertor/router.py)
- [csv engine](file://backend/tools/documents/csv_convertor/engine.py)
- [csv router](file://backend/tools/documents/csv_convertor/router.py)
- [txt engine](file://backend/tools/documents/txt_convertor/engine.py)
- [txt router](file://backend/tools/documents/txt_convertor/router.py)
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
This document explains the six format conversion families implemented in ToolCEO’s backend: DOCX, XLSX, PPTX, ODT, CSV, and TXT converters. Each family exposes asynchronous FastAPI endpoints that accept a single uploaded file, enqueue a background job, report progress via Server-Sent Events, and return the converted output through a download mechanism.

The converters are powered by external tools rather than pure Python logic:
- LibreOffice headless is used for high-fidelity document and presentation conversions.
- Pandoc is used for text-oriented transformations such as Markdown, EPUB, HTML, RTF, and plain text.
- Openpyxl and pandas handle spreadsheet and tabular data processing.
- A native Microsoft Word COM path on Windows can be used for DOCX-to-PDF when available.

The documentation covers supported input/output combinations, conversion behavior, quality considerations, encoding handling, metadata preservation, batch usage patterns, performance characteristics, limitations, and troubleshooting guidance.

## Project Structure
Each converter family follows the same internal structure:
- An `engine.py` module defines the conversion logic, target format sets, media types, subprocess execution, and public conversion functions.
- A `router.py` module registers FastAPI routes under `/api/<family>/<target>/convert`, handles uploads, builds filenames, enqueues jobs, and maps results to HTTP responses.

```mermaid
graph TB
    subgraph "FastAPI Routers"
        docx_router["DOCX Router<br/>POST /api/docx/{target}/convert"]
        xlsx_router["XLSX Router<br/>POST /api/xlsx/{target}/convert"]
        pptx_router["PPTX Router<br/>POST /api/pptx/{target}/convert"]
        odt_router["ODT Router<br/>POST /api/odt/{target}/convert"]
        csv_router["CSV Router<br/>POST /api/csv/{target}/convert"]
        txt_router["TXT Router<br/>POST /api/txt/{target}/convert"]
    end

    subgraph "Conversion Engines"
        docx_engine["DOCX Engine"]
        xlsx_engine["XLSX Engine"]
        pptx_engine["PPTX Engine"]
        odt_engine["ODT Engine"]
        csv_engine["CSV Engine"]
        txt_engine["TXT Engine"]
    end

    subgraph "External Tools"
        libreoffice["LibreOffice Headless"]
        pandoc["Pandoc"]
        openpyxl_pandas["OpenPyXL / Pandas"]
        word_com["Microsoft Word COM (Windows only)"]
        pdftoppm["pdftoppm or PyMuPDF"]
    end

    docx_router --> docx_engine
    xlsx_router --> xlsx_engine
    pptx_router --> pptx_engine
    odt_router --> odt_engine
    csv_router --> csv_engine
    txt_router --> txt_engine

    docx_engine --> libreoffice
    docx_engine --> pandoc
    docx_engine --> word_com

    xlsx_engine --> libreoffice
    xlsx_engine --> openpyxl_pandas

    pptx_engine --> libreoffice
    pptx_engine --> pandoc
    pptx_engine --> pdftoppm

    odt_engine --> libreoffice
    odt_engine --> pandoc

    csv_engine --> openpyxl_pandas
    csv_engine --> libreoffice

    txt_engine --> libreoffice
    txt_engine --> pandoc
```

**Diagram sources**
- [docx router:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [docx engine:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)
- [xlsx router:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [xlsx engine:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)
- [pptx router:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [pptx engine:1-471](file://backend/tools/documents/pptx_convertor/engine.py#L1-L471)
- [odt router:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)
- [odt engine:1-272](file://backend/tools/documents/odt_convertor/engine.py#L1-L272)
- [csv router:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)
- [csv engine:1-341](file://backend/tools/documents/csv_convertor/engine.py#L1-L341)
- [txt router:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [txt engine:1-272](file://backend/tools/documents/txt_convertor/engine.py#L1-L272)

**Section sources**
- [docx router:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [xlsx router:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [pptx router:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [odt router:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)
- [csv router:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)
- [txt router:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)

## Core Components
All six converter families share common patterns:
- Asynchronous request handling with multipart form upload.
- Immediate 202 Accepted response containing a job identifier.
- Background job execution using a shared job executor.
- Progress reporting through a job store.
- Output completion with filename and MIME type metadata.
- Error reporting without exposing stack traces to clients.

Key responsibilities:
- **Router**: validates the upload, computes output filename, creates a job, and submits work.
- **Engine**: selects the correct external tool, executes conversion, reports progress, and returns bytes.
- **External tools**: LibreOffice, Pandoc, OpenPyXL/Pandas, optional Word COM, and optional rasterization utilities.

Common behaviors:
- Target formats are validated against a fixed set; unsupported targets raise a value error before conversion.
- Temporary directories are used for intermediate files.
- Subprocess calls have timeouts for both LibreOffice and Pandoc.
- Media types are defined per target and returned with the final result.

**Section sources**
- [docx engine:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)
- [xlsx engine:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)
- [pptx engine:1-471](file://backend/tools/documents/pptx_convertor/engine.py#L1-L471)
- [odt engine:1-272](file://backend/tools/documents/odt_convertor/engine.py#L1-L272)
- [csv engine:1-341](file://backend/tools/documents/csv_convertor/engine.py#L1-L341)
- [txt engine:1-272](file://backend/tools/documents/txt_convertor/engine.py#L1-L272)

## Architecture Overview
The conversion pipeline is layered:

1. **HTTP Layer**: FastAPI routers accept multipart form data and return a job ID.
2. **Job Layer**: A job is created and submitted to a thread-pool executor.
3. **Engine Layer**: The engine converts the uploaded bytes using one or more external tools.
4. **Tool Layer**: LibreOffice, Pandoc, OpenPyXL/Pandas, Word COM, or rasterization utilities perform the actual transformation.
5. **Result Layer**: The completed bytes, filename, and MIME type are stored so the frontend can download them.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Router as "Converter Router"
    participant JobStore as "Job Store"
    participant Executor as "Job Executor"
    participant Engine as "Converter Engine"
    participant Tool as "External Tool"

    Client->>Router: "POST /api/{family}/{target}/convert"
    Router->>JobStore: "Create job"
    Router->>Executor: "Submit conversion job"
    Router-->>Client: "{job_id}"

    Executor->>Engine: "Run convert function"
    Engine->>Tool: "Invoke LibreOffice / Pandoc / OpenPyXL / Pandas"
    Tool-->>Engine: "Return converted bytes"
    Engine->>JobStore: "Set progress and done"
    JobStore-->>Client: "Progress events and downloadable result"
```

**Diagram sources**
- [docx router:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [xlsx router:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [pptx router:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [odt router:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)
- [csv router:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)
- [txt router:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)

## Detailed Component Analysis

### DOCX Converter Family
Supported outputs from DOCX:
- PDF
- HTML
- Markdown
- Plain Text
- EPUB
- OpenDocument Text

Conversion behavior:
- PDF uses a two-stage approach: try native Microsoft Word COM export on Windows first, then fall back to LibreOffice.
- HTML and ODT use LibreOffice.
- Plain Text, Markdown, and EPUB use Pandoc.

Quality and formatting preservation:
- DOCX-to-PDF prefers Word COM on Windows because it preserves original font families, weights, kerning, margins, styles, and layout more faithfully than LibreOffice.
- LibreOffice PDF fallback may substitute fonts or adjust layout depending on installed fonts and system configuration.
- HTML output is generated by LibreOffice and may include generated assets and markup not present in the original DOCX.
- Markdown and EPUB output are structural conversions driven by Pandoc; complex layout elements such as exact positioning, embedded objects, and advanced Word features may not translate exactly.

Encoding and metadata:
- Pandoc outputs are UTF-8 encoded text formats.
- LibreOffice output filenames are resolved dynamically because LibreOffice names outputs after the input stem.
- Metadata preservation depends on the target format and underlying tool; DOCX-specific properties are not guaranteed to survive conversion to PDF, HTML, Markdown, EPUB, or plain text.

Practical examples:
- Converting a Word document to PDF while maintaining layout and styles: prefer DOCX-to-PDF on Windows where Word COM is available; otherwise use LibreOffice and ensure required fonts are installed.
- Migrating a DOCX to EPUB for e-readers: use DOCX-to-EPUB through Pandoc; expect reflowable content rather than fixed-page layout.

Batch conversion pattern:
- Call each DOCX endpoint repeatedly with different files and collect job IDs.
- Poll progress for all jobs concurrently.
- Download completed files using the returned filenames.

Limitations:
- DOCX-to-PDF fidelity is higher with Word COM on Windows.
- LibreOffice-based conversions depend on the installed LibreOffice version and available system fonts.
- Pandoc-based outputs do not preserve Word-specific formatting or embedded objects precisely.

**Section sources**
- [docx engine:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)
- [docx router:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)

#### DOCX Conversion Flow
```mermaid
flowchart TD
    Start(["DOCX Conversion Request"]) --> ValidateTarget["Validate Target Format"]
    ValidateTarget --> IsPDF{"Target is PDF?"}
    IsPDF -->|Yes| TryWordCOM["Try Microsoft Word COM Export"]
    TryWordCOM --> WordSuccess{"Word COM Success?"}
    WordSuccess -->|Yes| ReturnPDF["Return PDF Bytes"]
    WordSuccess -->|No| UseLibreOfficePDF["Use LibreOffice PDF Conversion"]
    UseLibreOfficePDF --> ReturnPDF
    IsPDF -->|No| IsLO{"LibreOffice Target?"}
    IsLO -->|Yes| RunLibreOffice["Run LibreOffice Conversion"]
    RunLibreOffice --> ReturnOutput["Return Converted Bytes"]
    IsLO -->|No| RunPandoc["Run Pandoc Conversion"]
    RunPandoc --> ReturnOutput
```

**Diagram sources**
- [docx engine:201-358](file://backend/tools/documents/docx_convertor/engine.py#L201-L358)

### XLSX Converter Family
Supported outputs from XLSX:
- CSV
- PDF
- HTML
- JSON
- Plain Text
- OpenDocument Spreadsheet

Conversion behavior:
- CSV has a special path: single-sheet files return a plain CSV; multi-sheet files return a ZIP archive containing one CSV per sheet.
- JSON is built row-by-row per sheet using OpenPyXL, with headers taken from the first row.
- PDF, HTML, TXT, and ODS use LibreOffice.

Data transformation details:
- CSV writer replaces None values with empty strings.
- Sheet names used as filenames are sanitized to alphanumeric characters plus hyphens, spaces, and underscores.
- JSON output uses UTF-8 encoding, indented records, and string coercion for non-serializable values.
- For XLSX-to-JSON, empty sheets produce an empty array for that sheet name.

Quality and formatting preservation:
- CSV and JSON are data-focused outputs and do not preserve Excel styling, formulas, charts, or conditional formatting.
- LibreOffice PDF/HTML/TXT/ODS conversions may alter layout, formulas, and visual formatting depending on the target format.

Practical examples:
- Transforming spreadsheets to CSV for data analysis: use XLSX-to-CSV; if multiple sheets exist, unzip the returned archive and process each sheet separately.
- Exporting XLSX to structured JSON: use XLSX-to-JSON; treat each sheet as a top-level key mapping to an array of record objects.

Batch conversion pattern:
- Submit multiple XLSX conversions to different targets or files.
- Handle the ZIP response for multi-sheet CSV exports.
- Process JSON outputs programmatically after download.

Limitations:
- CSV output does not preserve Excel formulas or cell formatting.
- Multi-sheet CSV export returns a ZIP instead of a single CSV.
- LibreOffice conversions may drop Excel-only features.

**Section sources**
- [xlsx engine:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)
- [xlsx router:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)

#### XLSX CSV Conversion Logic
```mermaid
flowchart TD
    Start(["XLSX to CSV"]) --> LoadWorkbook["Load Workbook Read-Only"]
    LoadWorkbook --> IterateSheets["Iterate Sheet Names"]
    IterateSheets --> WriteSheetCSV["Write Sheet Rows to CSV"]
    WriteSheetCSV --> MultipleSheets{"Multiple Sheets?"}
    MultipleSheets -->|No| ReturnSingleCSV["Return Single CSV"]
    MultipleSheets -->|Yes| CreateZip["Create ZIP with One CSV Per Sheet"]
    CreateZip --> ReturnZip["Return ZIP Archive"]
```

**Diagram sources**
- [xlsx engine:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

### PPTX Converter Family
Supported outputs from PPTX:
- PDF
- HTML
- Images
- ODP
- Plain Text
- PPTX

Conversion behavior:
- PDF, HTML, ODP, and PPTX use LibreOffice.
- Plain Text uses Pandoc.
- Images convert PPTX to PDF first, then rasterize pages to PNG images and return a ZIP.
- PPTX repair/compress opens the file via LibreOffice and recompresses embedded raster images at JPEG quality, then repacks the ZIP archive.

Image and compression behavior:
- Embedded raster images are re-encoded as JPEG when doing PPTX repair/compression.
- Alpha channels are flattened to white backgrounds.
- CMYK images are converted to RGB.
- Tiny images below a small pixel threshold are skipped.
- Re-encoded images replace originals only if they reduce size.
- The overall ZIP is compressed at maximum deflation level.

Rasterization options:
- Preferred rasterizer is `pdftoppm` from poppler-utils at 150 DPI.
- Fallback is PyMuPDF at approximately 144 DPI when `pdftoppm` is unavailable.
- If neither tool is available, image extraction fails with a clear installation message.

Quality and formatting preservation:
- PPTX-to-PDF is suitable for static presentation reports but may not reproduce animations, transitions, or interactive content.
- PPTX-to-HTML may generate static web representations.
- PPTX-to-images produces raster snapshots, not editable slides.

Practical examples:
- Converting presentations to static PDF reports: use PPTX-to-PDF; ensure LibreOffice is installed and fonts are available.
- Exporting slide images: use PPTX-to-Images; install poppler-utils or PyMuPDF for reliable rasterization.

Batch conversion pattern:
- Submit multiple PPTX conversions and track image ZIP downloads.
- For large presentations, expect longer processing due to PDF generation and rasterization.

Limitations:
- Image extraction requires an external rasterizer.
- PPTX repair modifies embedded images and recompresses the archive.
- Animations and interactivity are not preserved in PDF, HTML, or images.

**Section sources**
- [pptx engine:1-471](file://backend/tools/documents/pptx_convertor/engine.py#L1-L471)
- [pptx router:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)

#### PPTX to Images Pipeline
```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Router as "PPTX Router"
    participant Engine as "PPTX Engine"
    participant LibreOffice as "LibreOffice"
    participant Rasterizer as "pdftoppm or PyMuPDF"

    Client->>Router: "POST /api/pptx/images/convert"
    Router->>Engine: "Convert PPTX to images"
    Engine->>LibreOffice: "Export PPTX to PDF"
    LibreOffice-->>Engine: "PDF file"
    Engine->>Rasterizer: "Rasterize PDF pages to PNG"
    Rasterizer-->>Engine: "PNG images"
    Engine-->>Client: "ZIP of PNG images"
```

**Diagram sources**
- [pptx engine:201-471](file://backend/tools/documents/pptx_convertor/engine.py#L201-L471)

### ODT Converter Family
Supported outputs from ODT:
- PDF
- DOCX
- HTML
- Markdown
- Rich Text Format
- Plain Text
- EPUB

Conversion behavior:
- PDF, DOCX, HTML, and RTF use LibreOffice.
- Plain Text, Markdown, and EPUB use Pandoc.

Quality and formatting preservation:
- ODT-to-DOCX migrates OpenDocument text to Microsoft Word format but may lose some advanced formatting.
- ODT-to-PDF is generally reliable for printable documents.
- Pandoc outputs are structural and may not preserve exact layout or rich formatting.

Practical examples:
- Migrating OpenDocument formats to Microsoft Office formats: use ODT-to-DOCX for editing workflows in Word.
- Publishing ODT content as PDF: use ODT-to-PDF for distribution.

Batch conversion pattern:
- Convert multiple ODT files to different targets based on downstream needs.

Limitations:
- Pandoc-based outputs do not guarantee exact visual fidelity.
- LibreOffice conversion quality depends on installed fonts and filters.

**Section sources**
- [odt engine:1-272](file://backend/tools/documents/odt_convertor/engine.py#L1-L272)
- [odt router:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)

### CSV Converter Family
Supported outputs from CSV:
- JSON
- XML
- SQL
- HTML
- Markdown
- Excel
- Plain Text
- PDF

Conversion behavior:
- JSON, XML, HTML, Markdown, Excel, and SQL are handled directly by Pandas.
- PDF is produced by converting CSV to an optimized XLSX first, then rendering through LibreOffice.
- Plain Text returns the original CSV bytes with a `.txt` extension.

Data transformation details:
- CSV reading tries UTF-8 first and falls back to Latin-1 on decode errors.
- JSON uses record orientation with indentation.
- HTML includes a bordered table without row indices.
- Markdown export requires the `tabulate` package.
- Excel export writes without index rows.
- SQL generation creates a `CREATE TABLE IF NOT EXISTS` statement followed by `INSERT INTO` statements. Column types are inferred as integer, float, or text. Null and NaN values become SQL NULL. Identifiers are double-quoted and escaped.
- PDF export configures landscape orientation, fit-to-width, tight margins, reduced font size, auto-sized columns capped at a reasonable width, and print layout settings.

Encoding and data integrity:
- CSV decoding fallback ensures robustness for legacy encodings.
- SQL escaping prevents basic quote injection but should not be treated as a complete SQL injection defense for untrusted inputs.
- Numeric precision and date parsing depend on Pandas inference.

Practical examples:
- Exporting CSV data to structured JSON: use CSV-to-JSON for API payloads or analytics ingestion.
- Generating database setup scripts: use CSV-to-SQL to create tables and insert sample data.
- Producing formatted PDF reports from CSV: use CSV-to-PDF; the engine applies spreadsheet-like page layout before rendering.

Batch conversion pattern:
- Convert many CSV datasets into JSON, SQL, or PDF reports.
- Monitor job progress for large tables because Pandas operations and LibreOffice rendering can be memory-intensive.

Limitations:
- CSV-to-PDF is indirect and may change column widths and scaling.
- SQL schema is simplified and may not match complex data types.
- Markdown export requires an extra dependency.

**Section sources**
- [csv engine:1-341](file://backend/tools/documents/csv_convertor/engine.py#L1-L341)
- [csv router:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)

#### CSV to PDF Preparation
```mermaid
flowchart TD
    Start(["CSV to PDF"]) --> ReadCSV["Read CSV into DataFrame"]
    ReadCSV --> BuildXLSX["Write XLSX Without Index"]
    BuildXLSX --> TuneLayout["Apply Landscape Fit-To-Width and Margins"]
    TuneLayout --> ResizeColumns["Auto-Size Columns With Width Cap"]
    ResizeColumns --> SmallFont["Apply Reduced Font Size"]
    SmallFont --> SaveXLSX["Save Tuned XLSX"]
    SaveXLSX --> LibreOfficePDF["Render XLSX to PDF with LibreOffice"]
    LibreOfficePDF --> ReturnPDF["Return PDF Bytes"]
```

**Diagram sources**
- [csv engine:201-341](file://backend/tools/documents/csv_convertor/engine.py#L201-L341)

### TXT Converter Family
Supported outputs from TXT:
- PDF
- HTML
- Markdown
- Rich Text Format
- EPUB
- DOCX
- ODT

Conversion behavior:
- PDF uses LibreOffice.
- DOCX, HTML, Markdown, EPUB, ODT, and RTF use Pandoc.

Encoding and path handling:
- TXT input is decoded with UTF-8, falling back to Latin-1 if needed.
- When sending through Pandoc, backslashes are doubled to prevent Windows-style paths from being interpreted as escape sequences.

Quality and formatting preservation:
- TXT is plain text with no intrinsic formatting; target formats add structure.
- PDF output relies on LibreOffice text rendering and may apply default typography.
- Pandoc outputs are semantic and may not preserve exact line breaks or whitespace layout.

Practical examples:
- Converting plain text documents to formatted PDF publications: use TXT-to-PDF.
- Migrating plain notes to DOCX or EPUB: use TXT-to-DOCX or TXT-to-EPUB through Pandoc.

Batch conversion pattern:
- Convert many plain text files into structured formats for publishing or archival.

Limitations:
- No source formatting exists to preserve beyond what target formats support.
- Pandoc treats plain text as markdown-like input for some targets.

**Section sources**
- [txt engine:1-272](file://backend/tools/documents/txt_convertor/engine.py#L1-L272)
- [txt router:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)

## Dependency Analysis
Each converter family depends on specific tools and libraries:

| Family | Primary External Dependencies | Data Libraries | Notes |
|---|---|---|---|
| DOCX | LibreOffice, Pandoc, optional Word COM | None required for core paths | Word COM improves PDF fidelity on Windows |
| XLSX | LibreOffice | OpenPyXL, Pandas | CSV and JSON paths use OpenPyXL; other targets use LibreOffice |
| PPTX | LibreOffice, Pandoc, optional pdftoppm or PyMuPDF | PIL for image handling | Image extraction requires rasterization tool |
| ODT | LibreOffice, Pandoc | None required for core paths | Migration between document formats |
| CSV | LibreOffice, Pandas, optional tabulate | Pandas, OpenPyXL | PDF uses XLSX intermediate; SQL generation is manual |
| TXT | LibreOffice, Pandoc | None required for core paths | Backslash escaping for Windows paths |

```mermaid
graph LR
    docx["DOCX"] --> lo["LibreOffice"]
    docx --> pd["Pandoc"]
    docx --> wcom["Word COM"]

    xlsx["XLSX"] --> lo
    xlsx --> op["OpenPyXL"]
    xlsx --> pdx["Pandas"]

    pptx["PPTX"] --> lo
    pptx --> pd
    pptx --> img["pdftoppm / PyMuPDF"]

    odt["ODT"] --> lo
    odt --> pd

    csv["CSV"] --> pdx
    csv --> lo
    csv --> tab["Tabulate"]

    txt["TXT"] --> lo
    txt --> pd
```

**Diagram sources**
- [docx engine:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)
- [xlsx engine:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)
- [pptx engine:1-471](file://backend/tools/documents/pptx_convertor/engine.py#L1-L471)
- [odt engine:1-272](file://backend/tools/documents/odt_convertor/engine.py#L1-L272)
- [csv engine:1-341](file://backend/tools/documents/csv_convertor/engine.py#L1-L341)
- [txt engine:1-272](file://backend/tools/documents/txt_convertor/engine.py#L1-L272)

**Section sources**
- [docx engine:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)
- [xlsx engine:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)
- [pptx engine:1-471](file://backend/tools/documents/pptx_convertor/engine.py#L1-L471)
- [odt engine:1-272](file://backend/tools/documents/odt_convertor/engine.py#L1-L272)
- [csv engine:1-341](file://backend/tools/documents/csv_convertor/engine.py#L1-L341)
- [txt engine:1-272](file://backend/tools/documents/txt_convertor/engine.py#L1-L272)

## Performance Considerations
- All converters run asynchronously and return immediately with a job ID.
- Large DOCX, PPTX, and ODT files incur subprocess overhead from LibreOffice or Pandoc.
- XLSX-to-CSV reads workbooks read-only and iterates rows; very large multi-sheet files produce ZIP archives.
- CSV-to-PDF performs a Pandas-to-Excel step and then LibreOffice rendering, which can be memory-heavy for wide or large tables.
- PPTX-to-Images generates a PDF and then rasterizes every page; this is the most expensive operation among the families.
- PPTX repair/recompression scans every ZIP entry and may re-encode embedded images.
- Subprocess timeouts are enforced: LibreOffice conversions use a long timeout, while Pandoc conversions use a shorter timeout.
- Batch conversions should avoid overwhelming the job executor; consider rate limiting on the client side.

Recommendations:
- Prefer targeted conversions instead of chaining multiple converters.
- For large spreadsheets, validate sheet count and row sizes before CSV-to-PDF.
- For presentations, pre-check image count and resolution before PPTX-to-Images.
- Monitor job progress and retry failed jobs selectively.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

Common issues and resolutions:

| Symptom | Likely Cause | Resolution |
|---|---|---|
| LibreOffice not found | LibreOffice is not installed or not discoverable | Install LibreOffice and ensure it is available on PATH or configured through platform tools |
| Pandoc not found | Pandoc is missing | Install Pandoc and verify it is available |
| DOCX-to-PDF lacks expected fidelity | Word COM unavailable or failed | On Windows, install Python COM dependencies; otherwise LibreOffice fallback is used |
| PPTX-to-Images fails | Missing rasterizer | Install poppler-utils (`pdftoppm`) or PyMuPDF |
| CSV-to-Markdown fails | Missing `tabulate` | Install `tabulate` |
| XLSX-to-CSV returns ZIP | Multiple sheets detected | Extract ZIP and process each sheet CSV individually |
| CSV-to-PDF output looks cramped | Wide tables exceed page width | The engine already fits columns to one page width; review column content and consider reducing dataset width |
| SQL output contains unexpected types | Pandas type inference | Inspect CSV data and clean types before conversion |
| TXT-to-Pandoc target corrupts Windows paths | Backslash interpretation | The engine doubles backslashes for Pandoc targets; ensure input is valid text |
| Conversion times out | Large file or slow external tool | Reduce file size, optimize data, or increase system resources |

Error handling strategy:
- Unsupported target formats raise a value error before conversion.
- Missing external tools raise runtime errors with installation guidance.
- Subprocess failures capture stderr/stdout and surface readable messages.
- Job errors are stored rather than thrown directly to the HTTP layer.

**Section sources**
- [docx engine:201-358](file://backend/tools/documents/docx_convertor/engine.py#L201-L358)
- [xlsx engine:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)
- [pptx engine:201-471](file://backend/tools/documents/pptx_convertor/engine.py#L201-L471)
- [odt engine:201-272](file://backend/tools/documents/odt_convertor/engine.py#L201-L272)
- [csv engine:201-341](file://backend/tools/documents/csv_convertor/engine.py#L201-L341)
- [txt engine:201-272](file://backend/tools/documents/txt_convertor/engine.py#L201-L272)

## Conclusion
ToolCEO’s format converters provide a consistent, asynchronous interface for transforming documents, spreadsheets, presentations, and text into widely used formats. The implementation favors high-fidelity document rendering through LibreOffice, structural transformations through Pandoc, and programmatic data handling through Pandas and OpenPyXL.

For best results:
- Choose DOCX-to-PDF on Windows when layout fidelity matters.
- Use XLSX-to-CSV for data analysis and XLSX-to-JSON for structured programmatic access.
- Convert presentations to PDF for static reports and to images only when rasterized slides are required.
- Migrate ODT to DOCX for editing in Microsoft Word.
- Export CSV to JSON, XML, or SQL for data pipelines.
- Convert plain text to structured formats for publishing.

When scaling, monitor external tool availability, file size, sheet count, image count, and job queue capacity. Always validate inputs and inspect outputs when migrating between formats with different capabilities.

[No sources needed since this section summarizes without analyzing specific files]