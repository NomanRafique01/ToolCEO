# PDF to Excel (XLSX)

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py)
- [router.py](file://backend/tools/documents/pdf_convertor/pdf_excel/router.py)
- [pdf_excel.js](file://frontend/tools/documents/pdf_convertor/pdf_excel/pdf_excel.js)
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
This document explains the PDF to Excel (XLSX) conversion capability. It describes how the system extracts tabular data from PDFs, detects table layouts, maps cells into rows and columns, infers data types, and writes structured XLSX spreadsheets. It also covers supported input patterns, output characteristics, example use cases, limitations, optimization tips, and troubleshooting guidance.

The implementation is a backend Python engine that uses `pdfplumber` for text and layout extraction, `PyMuPDF` (`fitz`) for PDF opening, thumbnail generation, OCR detection, and optional OCR pre-processing, and `pandas` with `openpyxl` for writing XLSX files. The frontend provides a user interface that previews the selected PDF, shows page information, accepts an optional output filename, submits an asynchronous conversion job, and displays progress and download links.

## Project Structure
The PDF-to-Excel feature is organized as a small tool within the larger application:

- Backend router exposes HTTP endpoints for preview and conversion.
- Backend engine implements the core table detection, cell mapping, type inference, and XLSX generation.
- Frontend JavaScript manages file selection, settings, async job submission, progress polling, and result download.

```mermaid
graph TB
    FE["Frontend<br/>pdf_excel.js"] --> API["Backend Router<br/>/api/pdf/excel/*"]
    API --> EXE["Conversion Engine<br/>engine.py"]
    EXE --> PLUMBER["pdfplumber"]
    EXE --> FITZ["PyMuPDF / fitz"]
    EXE --> PANDAS["pandas + openpyxl"]
```

**Diagram sources**
- [pdf_excel.js:1-200](file://frontend/tools/documents/pdf_convertor/pdf_excel/pdf_excel.js#L1-L200)
- [router.py:1-134](file://backend/tools/documents/pdf_convertor/pdf_excel/router.py#L1-L134)
- [engine.py:1-200](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L1-L200)

**Section sources**
- [router.py:1-134](file://backend/tools/documents/pdf_convertor/pdf_excel/router.py#L1-L134)
- [engine.py:1-200](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L1-L200)
- [pdf_excel.js:1-200](file://frontend/tools/documents/pdf_convertor/pdf_excel/pdf_excel.js#L1-L200)

## Core Components
- **Backend router**: Accepts PDF uploads, validates inputs, creates background jobs, and returns immediate job identifiers.
- **Conversion engine**: Detects whether a PDF is scanned, optionally runs OCR, selects an extraction strategy per page, builds tables, coerces cell values, and writes one or more XLSX sheets.
- **Frontend module**: Shows a thumbnail and page metadata, collects an optional output filename, submits conversion, and renders progress/download UI.

Key responsibilities:
- Preview: return page count, file size, and a base64 JPEG thumbnail of the first page.
- Conversion: run asynchronously, report progress milestones, and produce an `.xlsx` file.
- Error handling: surface password errors, unreadable PDFs, and generic conversion failures through job status.

**Section sources**
- [router.py:1-134](file://backend/tools/documents/pdf_convertor/pdf_excel/router.py#L1-L134)
- [engine.py:1-200](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L1-L200)
- [pdf_excel.js:1-200](file://frontend/tools/documents/pdf_convertor/pdf_excel/pdf_excel.js#L1-L200)

## Architecture Overview
The end-to-end flow is asynchronous and SSE-friendly:

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "Frontend pdf_excel.js"
    participant API as "Router /api/pdf/excel/convert"
    participant Job as "Job Executor"
    participant Engine as "Engine convert_pdf_to_excel"
    participant Writer as "Pandas + Openpyxl"

    User->>FE: Select PDF and click Convert
    FE->>API: POST /api/pdf/excel/convert
    API-->>FE: { "job_id" }
    FE->>API: Poll progress via job_store/SSE
    API->>Job: Submit thread-pool worker
    Job->>Engine: convert_pdf_to_excel(data, password, job_id)
    Engine->>Engine: Detect scanned / optional OCR
    Engine->>Engine: Extract tables per page
    Engine->>Writer: Write sheets to XLSX bytes
    Job-->>API: Set done with .xlsx bytes
    API-->>FE: Download link available
    FE-->>User: Show completed result
```

**Diagram sources**
- [router.py:60-134](file://backend/tools/documents/pdf_convertor/pdf_excel/router.py#L60-L134)
- [engine.py:650-787](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L650-L787)

## Detailed Component Analysis

### Backend Router
The router defines two endpoints:

| Endpoint | Method | Purpose | Request fields | Response |
|---|---:|---|---|---|
| `/api/pdf/excel/info` | POST | Return page count, file size, and first-page thumbnail | `file`, optional `password` | JSON with `page_count`, `file_size`, `thumbnail` |
| `/api/pdf/excel/convert` | POST | Start asynchronous PDF-to-XLSX conversion | `file`, optional `password`, optional `output_filename` | JSON with `job_id`; 202 Accepted |

Important behaviors:
- If the client does not provide an output filename ending in `.xlsx`, the router appends `.xlsx`.
- Background work is submitted through a thread-pool executor.
- Progress is updated at 10% before execution and 95% after the engine completes; the router then marks the job as done at 100%.
- `ValueError` exceptions become job errors; other exceptions are wrapped as conversion errors.

```mermaid
flowchart TD
    Start(["POST /api/pdf/excel/convert"]) --> ReadFile["Read uploaded PDF bytes"]
    ReadFile --> NormalizeName["Normalize output filename<br/>default to <stem>.xlsx"]
    NormalizeName --> CreateJob["Create background job"]
    CreateJob --> Submit["Submit worker with convert_pdf_to_excel"]
    Submit --> Respond["Return { job_id } immediately"]
    Worker["Worker thread"] --> Run["Run conversion function"]
    Run --> UpdateProgress["Set progress 95%"]
    UpdateProgress --> Done["Set job done with XLSX bytes"]
```

**Diagram sources**
- [router.py:60-134](file://backend/tools/documents/pdf_convertor/pdf_excel/router.py#L60-L134)

**Section sources**
- [router.py:1-134](file://backend/tools/documents/pdf_convertor/pdf_excel/router.py#L1-L134)

### Conversion Engine: High-Level Flow
The engine performs these main phases:

1. Open the PDF with `PyMuPDF`.
2. Check whether the PDF is scanned by testing if any page has extractable text.
3. If scanned, attempt an OCR pre-pass using Tesseract when available.
4. Use `pdfplumber` to detect and extract tables page by page.
5. Coerce cell values to numeric types where safe.
6. Write each detected table as an XLSX sheet.
7. If no tables are found, write a notes sheet explaining likely causes.

```mermaid
flowchart TD
    A["convert_pdf_to_excel"] --> B["Open PDF with PyMuPDF"]
    B --> C{"Scanned PDF?"}
    C -->|Yes| D["Attempt OCR pre-pass with Tesseract"]
    C -->|No| E["Use original PDF"]
    D --> F["Extract tables with pdfplumber"]
    E --> F
    F --> G["Coerce cell values"]
    G --> H{"Any tables?"}
    H -->|No| I["Write Notes sheet"]
    H -->|Yes| J["Write one sheet per table"]
    I --> K["Return XLSX bytes"]
    J --> K
```

**Diagram sources**
- [engine.py:650-787](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L650-L787)

**Section sources**
- [engine.py:201-500](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L201-L500)
- [engine.py:501-787](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L501-L787)

### Table Detection Algorithms
The engine supports three strategies, chosen per page:

| Strategy | When it is used | How it works |
|---|---|---|
| Lines | Page has line objects | Uses `pdfplumber.extract_tables()` with default line-based detection. |
| Rectangles | Page has four or more filled rectangles | Reconstructs tables from word bounding boxes and column bands. |
| Text | Fallback | Uses `pdfplumber` text-mode extraction with tuned tolerances. |

Detection order:
1. If real line objects exist, try lines first.
2. If there are enough filled rectangles, try rectangle-based reconstruction.
3. Otherwise fall back to text-based extraction.

If the lines strategy produces no usable tables but rectangles are present, the engine tries the rectangle strategy before falling back to text.

**Section sources**
- [engine.py:1-200](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L1-L200)
- [engine.py:501-787](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L501-L787)

#### Strategy A: Ruled or Lattice Tables
This strategy relies on visible line structures separating cells. It calls the default table extractor and filters out empty results.

Best for:
- Grids with clear borders.
- Standard financial statements.
- Reports where cells are separated by drawn lines.

Limitations:
- Poorly rendered or missing borders reduce accuracy.
- Complex merged regions may be represented as single cells rather than multiple logical columns.

**Section sources**
- [engine.py:501-787](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L501-L787)

#### Strategy B: Rectangle-Background Tables
This strategy reconstructs tables when cells are colored or shaded but not separated by explicit grid lines. It is particularly useful for attendance-style grids and similar layouts.

Algorithm overview:
- Extract words with tight horizontal and vertical tolerances.
- Split each page into a free-text zone and a structured zone based on repeated x-coordinates.
- Identify structured column bands from high-frequency x-coordinates.
- Group words into logical rows by clustering their top coordinates.
- Assign words to column buckets according to nearest band and tolerance.
- Assemble free-text cells and structured cells into rows.

Key constants and thresholds:
- Column gap threshold: approximately 8 points.
- Row gap threshold: approximately 8 points.
- Minimum rectangle count to trigger this strategy: 4.
- Word horizontal tolerance: 2 points.
- Free-text boundary detection uses frequency and gap heuristics to separate arbitrary left-side text from repeating structured columns.

```mermaid
flowchart TD
    W["Extract words"] --> Z["Detect free-text vs structured zone"]
    Z --> B["Cluster high-frequency x0 positions into column bands"]
    B --> R["Group words by row using top coordinate clustering"]
    R --> S["Assign words to structured column buckets"]
    S --> O["Handle overflow words"]
    O --> ROW["Assemble free-text + structured cells into row"]
    ROW --> TABLE["Collect all non-empty rows into table"]
```

**Diagram sources**
- [engine.py:201-500](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L201-L500)
- [engine.py:501-787](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L501-L787)

Strengths:
- Handles multi-word names without splitting them incorrectly.
- Avoids merging adjacent tokens such as repeated attendance markers into one token.
- Separates arbitrary left-side text from structured numeric/mark columns.

Limitations:
- Requires consistent column alignment across rows.
- Highly irregular spacing can misplace words between zones or columns.

**Section sources**
- [engine.py:201-500](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L201-L500)
- [engine.py:501-787](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L501-L787)

#### Strategy C: Pure Whitespace Tables
This fallback uses text-mode table extraction with tuned parameters for snapping, joining, edge length, and minimum word counts.

Best for:
- Simple whitespace-aligned tables without lines or background rectangles.

Limitations:
- Less reliable for complex or irregular layouts.
- May miss tables that require line or rectangle cues.

**Section sources**
- [engine.py:501-787](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L501-L787)

### Cell Mapping Strategies
- **Row grouping**: Words are grouped by clustering their vertical positions. A gap threshold separates adjacent logical rows.
- **Column mapping**:
  - For ruled tables, `pdfplumber` assigns cells directly.
  - For rectangle-background tables, column bands are derived from repeated x-coordinates and words are assigned by nearest band with a tolerance check.
- **Free-text handling**: In mixed layouts, words left of the detected structured zone are joined into a single free-text cell. Overflow words outside known bands are appended to the free-text cell.
- **Confidence checks**: The engine logs warnings when a large fraction of cells are empty or when cells contain concatenated tokens that look like merged cells.

**Section sources**
- [engine.py:201-500](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L201-L500)
- [engine.py:501-787](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L501-L787)

### Data Type Inference
The engine coerces string cells to numeric values only when unambiguous:

Rules:
- Empty or None values remain unchanged.
- Already numeric values pass through.
- Date-like strings are preserved as strings.
- Currency-like strings are cleaned and converted to integers or floats.
- Mixed or ambiguous text remains as-is.

Supported currency symbols include common international symbols such as dollar, euro, pound, yen, rupee, won, baht, and others defined in the regular expression.

Thousand separators and decimal points are handled during cleaning. If parsing fails, the original value is retained.

Output behavior:
- Numbers appear as numbers in Excel.
- Dates and currency-formatted strings remain text unless the source PDF already encodes them as plain numbers.
- Formulas embedded as text are not evaluated by the engine; they are written as strings.

**Section sources**
- [engine.py:201-500](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L201-L500)

### Supported Input Patterns
| Pattern | Expected Behavior |
|---|---|
| Single table per page | One sheet named after the page number. |
| Multiple tables per page | Multiple sheets named with page and table index. |
| Mixed pages | Some pages may contribute zero sheets if no tables are detected. |
| Scanned image-only PDFs | Optional OCR pre-pass attempts to create searchable text; otherwise a notes sheet warns about missing text. |
| Password-protected PDFs | Password is accepted; incorrect passwords raise validation errors. |
| Large PDFs | Only the first 200 pages are processed by default. |

Notes:
- Sheet names are truncated to 31 characters.
- Header rows are taken from the first row of each extracted table.
- If the header cell is empty, the engine generates a default column name such as `Col1`, `Col2`, etc.

**Section sources**
- [engine.py:650-787](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L650-L787)

### Output Characteristics
- **Format**: `.xlsx` workbook created with `pandas` and `openpyxl`.
- **Sheet naming**:
  - Single table: `Page N`.
  - Multiple tables: `Page N T M`, where `N` is the page number and `M` is the table index.
- **Headers**: First extracted row becomes the header; empty headers receive generated names.
- **Number formatting**: Numeric coercion is applied; currency-like strings are parsed into numbers.
- **Date handling**: Date-like strings are intentionally preserved as text to avoid ambiguous interpretation.
- **Formula preservation**: Formulas are not evaluated; they remain as strings unless the source PDF supplies plain numeric values.
- **Alignment and styling**: No special Excel styles, column widths, or formulas are added by the engine. Formatting depends on how the spreadsheet consumer interprets the data.

**Section sources**
- [engine.py:650-787](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L650-L787)

### Example Use Cases
- **Financial reports**: Works well with ruled or rectangle-background tables such as income statements, balance sheets, and reconciliation tables.
- **Invoices**: Best when invoice line items form a regular grid with consistent column alignment.
- **Inventory lists**: Strong results when inventory items have fixed columns such as SKU, description, quantity, and price.
- **Survey results**: Effective for tabulated responses where each row is a respondent and columns represent questions or categories.

For best results, prefer PDFs generated from structured sources rather than scanned images. If the source is scanned, install Tesseract to enable OCR pre-processing.

[No sources needed since this section summarizes usage scenarios without analyzing specific code]

### Limitations
- **Irregular table layouts**: Misaligned columns, varying spacing, or hand-drawn tables may confuse column-band detection.
- **Merged cells**: Merged regions may become single cells or split unpredictably depending on the underlying text layer.
- **Complex presentations**: Tables combined with footnotes, sidebars, multi-column prose, or floating elements can reduce accuracy.
- **Image-only PDFs without OCR**: Without Tesseract, the engine cannot recover text and will write a notes sheet instead.
- **Very large PDFs**: Processing is limited to 200 pages by default.

**Section sources**
- [engine.py:1-200](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L1-L200)
- [engine.py:650-787](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L650-L787)

### Optimization Tips
- Prefer PDFs with a text layer over scanned images.
- Ensure tables have consistent column alignment.
- Avoid excessive decorative elements near table edges.
- Keep headers in the first row of each table.
- Use standard fonts and spacing for better positional clustering.
- For scanned documents, install Tesseract and Pillow/pytesseract dependencies so the engine can perform an OCR pre-pass.
- Review the generated XLSX and manually correct pages where the table detection strategy was inappropriate.

[No sources needed since this section provides general guidance]

### Troubleshooting Guide
Common issues and resolutions:

| Symptom | Likely Cause | Recommended Action |
|---|---|---|
| Conversion returns a notes sheet | No tables detected or PDF is scanned without OCR | Verify the PDF has a text layer; install Tesseract for scanned PDFs. |
| Spreadsheet contains many empty cells | Column detection thresholds did not match the layout | Inspect the source PDF; consider preprocessing or choosing a cleaner format. |
| Attendance or repeated tokens appear merged | Word clustering or strategy mismatch | Try a different source PDF; ensure consistent spacing and avoid overlapping text. |
| Password-protected PDF fails | Missing or incorrect password | Supply the correct password through the upload form. |
| Very large PDFs finish early | Page limit reached | Split the PDF into smaller files or adjust processing expectations. |
| Output filename lacks extension | Client did not provide `.xlsx` | The router adds `.xlsx` automatically; verify the final download link. |

Error propagation:
- Validation errors such as missing or incorrect passwords are raised as `ValueError`.
- General conversion failures are captured and reported through the job store.

**Section sources**
- [router.py:60-134](file://backend/tools/documents/pdf_convertor/pdf_excel/router.py#L60-L134)
- [engine.py:650-787](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L650-L787)

## Dependency Analysis
The PDF-to-Excel component depends on:

- **FastAPI router**: HTTP entry point and job submission.
- **Thread-pool job executor**: Runs conversion off the request thread.
- **PyMuPDF (`fitz`)**: Opens PDFs, generates thumbnails, detects scanned content, merges OCR pages.
- **pdfplumber**: Extracts lines, rectangles, words, and text-mode tables.
- **pandas and openpyxl**: Build and write XLSX files.
- **Tesseract and pytesseract/Pillow**: Optional OCR pre-processing for scanned PDFs.
- **Frontend JavaScript**: Manages UI state, progress, and download interaction.

```mermaid
graph LR
    Router["router.py"] --> Engine["engine.py"]
    Engine --> FitZ["PyMuPDF"]
    Engine --> Plumber["pdfplumber"]
    Engine --> Pandas["pandas + openpyxl"]
    Engine --> Tesseract["Tesseract (optional)"]
    FE["pdf_excel.js"] --> Router
```

**Diagram sources**
- [router.py:1-134](file://backend/tools/documents/pdf_convertor/pdf_excel/router.py#L1-L134)
- [engine.py:1-200](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L1-L200)
- [pdf_excel.js:1-200](file://frontend/tools/documents/pdf_convertor/pdf_excel/pdf_excel.js#L1-L200)

**Section sources**
- [router.py:1-134](file://backend/tools/documents/pdf_convertor/pdf_excel/router.py#L1-L134)
- [engine.py:1-200](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L1-L200)
- [pdf_excel.js:1-200](file://frontend/tools/documents/pdf_convertor/pdf_excel/pdf_excel.js#L1-L200)

## Performance Considerations
- **Page limit**: Only up to 200 pages are processed to protect against very large PDFs.
- **OCR cost**: OCR pre-processing is CPU-intensive and only runs when text is absent and Tesseract is available.
- **Extraction cost**: Each page goes through strategy detection and table extraction; rectangle-based reconstruction is more computationally involved than simple line detection.
- **I/O**: The engine writes the PDF to a temporary file for `pdfplumber` and streams XLSX bytes through memory buffers.
- **Progress reporting**: Milestones are reported at 10%, 15–45% for OCR, 50% for extraction start, 90% for workbook building, and 95% completion before the router marks the job done.

Optimization recommendations:
- Pre-split very large PDFs.
- Prefer native text-layer PDFs.
- Avoid unnecessary decoration around tables.
- Monitor job progress and retry failed conversions with corrected inputs.

**Section sources**
- [engine.py:1-200](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L1-L200)
- [engine.py:650-787](file://backend/tools/documents/pdf_convertor/pdf_excel/engine.py#L650-L787)

## Conclusion
The PDF-to-Excel converter provides a practical pipeline for turning structured PDF tables into XLSX spreadsheets. It uses a layered strategy approach—lines, rectangle backgrounds, and text—to accommodate a range of PDF layouts, with optional OCR for scanned documents. Cell mapping relies on positional clustering and frequency analysis, while type inference safely converts numeric and currency-like strings without altering dates or mixed text.

For accurate results, use clean, consistently aligned PDFs with readable text layers. For scanned documents, enable OCR. When faced with irregular layouts, merged cells, or complex presentations, expect partial results and consider manual correction or preprocessing the source PDF.

[No sources needed since this section summarizes without analyzing specific files]