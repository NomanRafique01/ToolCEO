# XLSX Converters

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/xlsx_convertor/engine.py)
- [router.py](file://backend/tools/documents/xlsx_convertor/router.py)
- [xlsx_convertor.js](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js)
- [xlsx_csv.js](file://frontend/tools/documents/xlsx_convertor/xlsx_csv.js)
- [xlsx_pdf.js](file://frontend/tools/documents/xlsx_convertor/xlsx_pdf.js)
- [xlsx_html.js](file://frontend/tools/documents/xlsx_convertor/xlsx_html.js)
- [xlsx_json.js](file://frontend/tools/documents/xlsx_convertor/xlsx_json.js)
- [xlsx_txt.js](file://frontend/tools/documents/xlsx_convertor/xlsx_txt.js)
- [xlsx_ods.js](file://frontend/tools/documents/xlsx_convertor/xlsx_ods.js)
- [main_backend.py](file://backend/main_backend.py)
- [platform_tools.py](file://backend/platform_tools.py)
- [job_executor.py](file://backend/job_executor.py)
- [jobs.py](file://backend/jobs.py)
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
10. [Appendices](#appendices)

## Introduction
This document explains the XLSX (Excel) conversion tools that support six output formats: CSV, PDF, HTML, JSON, TXT, and ODS. The system is a layered web application:

- The frontend displays an upload interface, validates `.xlsx` files, submits jobs, listens to progress events, and triggers downloads.
- The backend exposes FastAPI endpoints under `/api/xlsx/...`.
- Conversion work runs asynchronously in a thread pool.
- Two conversion backends are used:
  - Python/openpyxl for CSV and JSON.
  - LibreOffice headless for PDF, HTML, ODS, and TXT.

The spreadsheet-to-data pipeline reads cell values and sheet structure from Excel files. It does not implement a full Excel formula engine; formulas are converted according to how the underlying reader or converter reports computed values. Charts, pivot tables, conditional formatting, and data validation are handled by the external converters where supported, rather than by custom logic in this codebase.

## Project Structure
The XLSX conversion feature spans frontend tool wrappers, a shared frontend controller, and a small backend package with an engine and router.

```mermaid
graph TB
    subgraph "Frontend"
        F_CSV["xlsx_csv.js"]
        F_PDF["xlsx_pdf.js"]
        F_HTML["xlsx_html.js"]
        F_JSON["xlsx_json.js"]
        F_TXT["xlsx_txt.js"]
        F_ODS["xlsx_ods.js"]
        F_CORE["xlsx_convertor.js"]
    end

    subgraph "Backend"
        R["router.py"]
        E["engine.py"]
        JX["job_executor.py"]
        JS["jobs.py"]
        PT["platform_tools.py"]
        MB["main_backend.py"]
    end

    F_CSV --> F_CORE
    F_PDF --> F_CORE
    F_HTML --> F_CORE
    F_JSON --> F_CORE
    F_TXT --> F_CORE
    F_ODS --> F_CORE

    F_CORE -->|"POST /api/xlsx/{target}/convert"| R
    R --> JX
    JX --> E
    E --> PT
    E --> JS
    MB --> R
```

**Diagram sources**
- [xlsx_convertor.js:1-356](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js#L1-L356)
- [router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [engine.py:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

**Section sources**
- [xlsx_convertor.js:1-356](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js#L1-L356)
- [router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [engine.py:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

## Core Components
- Frontend tool wrappers delegate all behavior to a shared controller.
- Shared controller handles file validation, thumbnail display, settings panel, job submission, SSE progress updates, and download presentation.
- Backend router defines one endpoint per target format.
- Engine implements actual conversion logic using openpyxl or LibreOffice.
- Job executor provides a bounded thread pool.
- Jobs module provides an in-memory registry, progress state, and a background monitor that keeps progress moving during long native operations.
- Platform tools locate LibreOffice and configure silent subprocess execution on Windows.

**Section sources**
- [xlsx_convertor.js:1-356](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js#L1-L356)
- [router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [engine.py:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)

## Architecture Overview
The conversion request follows a predictable flow:

```mermaid
sequenceDiagram
    participant User as "User"
    participant FE as "xlsx_convertor.js"
    participant Router as "router.py"
    participant Pool as "job_executor.py"
    participant Engine as "engine.py"
    participant LibLO as "LibreOffice"
    participant OpenPy as "openpyxl"
    participant Jobs as "jobs.py"

    User->>FE: Pick .xlsx file
    FE->>Router: POST /api/xlsx/{target}/convert
    Router->>Jobs: create_job()
    Router->>Pool: submit(_run_job or _run_csv_job)
    Pool->>Engine: convert_xlsx(...) or convert_xlsx_csv(...)
    alt CSV or JSON
        Engine->>OpenPy: load_workbook(data_only=True)
        OpenPy-->>Engine: values + sheet structure
        Engine-->>Router: bytes + filename + media type
    else PDF, HTML, ODS, TXT
        Engine->>LibLO: soffice --headless --convert-to ...
        LibLO-->>Engine: converted file bytes
        Engine-->>Router: bytes + filename + media type
    end
    Router->>Jobs: set_done(...)
    FE->>Jobs: SSE GET /api/progress/{job_id}
    Jobs-->>FE: {state, progress, filename}
    FE-->>User: Download converted file
```

**Diagram sources**
- [xlsx_convertor.js:201-356](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js#L201-L356)
- [router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [engine.py:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)

## Detailed Component Analysis

### Spreadsheet-to-Data Transformation Pipeline
The pipeline transforms Excel spreadsheets into intermediate representations before producing final output:

1. File validation: The frontend rejects non-`.xlsx` files.
2. Request submission: The frontend uploads the file and optional `output_filename`.
3. Routing: The backend maps the target path segment to a conversion function.
4. Execution: A worker executes either:
   - openpyxl-based conversion for CSV and JSON.
   - LibreOffice headless conversion for PDF, HTML, ODS, and TXT.
5. Progress reporting: The engine calls a helper that stores progress through the job registry.
6. Result delivery: The router marks the job done with result bytes, suggested filename, and media type.
7. Client consumption: The frontend receives completion through SSE and shows a download.

Key transformation behaviors:

- openpyxl is loaded with read-only mode and data-only mode. This means cells are read as their current values rather than raw formula strings when the workbook already contains calculated results.
- CSV conversion writes every row using Python’s standard CSV writer, replacing `None` values with empty strings.
- JSON conversion builds a dictionary keyed by sheet name, with each sheet represented as an array of objects whose keys come from the first row. Missing headers become `col_N`.
- LibreOffice conversions write a new file into a temporary directory and return its bytes.

**Section sources**
- [xlsx_convertor.js:201-356](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js#L201-L356)
- [router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

### CSV Export
CSV export uses openpyxl directly. Its behavior is intentionally simple and focused on tabular values.

| Aspect | Behavior |
|---|---|
| Delimiter | Uses Python’s default CSV writer delimiter, which is a comma. |
| Quote handling | Uses the standard CSV writer quoting rules. |
| Date formatting | Writes whatever value openpyxl returns in data-only mode; no explicit date-format normalization is applied. |
| Numeric precision | No custom rounding or precision setting is applied; numeric values are written as provided by openpyxl. |
| Multiple worksheets | Single-sheet files produce a plain CSV. Multi-sheet files produce a ZIP archive containing one CSV per sheet. |
| Sheet names | For multi-sheet ZIPs, sheet names are sanitized to alphanumeric characters plus hyphens, spaces, and underscores. Invalid names are replaced with underscores. Empty names become `sheet`. |
| Output naming | Single sheet: `<stem>.csv`. Multiple sheets: `<stem>_csv.zip`. |
| Media type | `text/csv; charset=utf-8` for single sheet; `application/zip` for multi-sheet. |

```mermaid
flowchart TD
    Start(["XLSX bytes"]) --> LoadWB["Load workbook<br/>read_only=True, data_only=True"]
    LoadWB --> IterateSheets["Iterate sheet names"]
    IterateSheets --> BuildCSV["Write rows with csv.writer<br/>Replace None with empty string"]
    BuildCSV --> Count{"One sheet?"}
    Count -->|Yes| ReturnCSV["Return CSV bytes<br/>filename = stem.csv"]
    Count -->|No| ZipCSVs["Create ZIP<br/>sanitize sheet names"]
    ZipCSVs --> ReturnZIP["Return ZIP bytes<br/>filename = stem_csv.zip"]
```

**Diagram sources**
- [engine.py:201-260](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L260)

Practical guidance:
- Use CSV export when you need flat tabular data for analysis pipelines.
- Expect one CSV per sheet only when there is more than one sheet; otherwise receive a single CSV.
- If exact Excel number formatting matters, inspect the resulting values after conversion because no explicit numeric formatting pass exists.

**Section sources**
- [engine.py:201-260](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L260)

### PDF Conversion
PDF conversion delegates to LibreOffice headless. This is appropriate for generating printable reports from Excel dashboards because LibreOffice applies its own layout, page setup, print areas, and chart rendering rules.

Important characteristics:
- Target format: LibreOffice `pdf`.
- Command-line flags: headless, no restore, no first-start wizard, convert-to pdf, output directory.
- Temporary workspace: Input XLSX is written to a temporary directory; LibreOffice writes the output there.
- Output discovery: The converter expects `input.pdf`; if missing, it searches for any generated `.pdf` file.
- Timeout: LibreOffice execution has a 300-second timeout.
- Error reporting: Non-zero exit codes raise a runtime error including stderr/stdout details when available.

Layout preservation:
- The implementation does not modify page orientation, margins, print areas, or scaling. Those are controlled by the source XLSX and LibreOffice defaults.
- Charts and graphics are rendered by LibreOffice, not by custom code in this project.

```mermaid
flowchart TD
    Start(["XLSX bytes"]) --> FindLO["Find LibreOffice binary"]
    FindLO --> WriteInput["Write input.xlsx to temp dir"]
    WriteInput --> RunLO["Run soffice --headless --convert-to pdf"]
    RunLO --> CheckOutput{"output.pdf exists?"}
    CheckOutput -->|Yes| ReadPDF["Read output.pdf bytes"]
    CheckOutput -->|No| SearchPDF["Search temp dir for *.pdf"]
    SearchPDF --> ReadPDF
    ReadPDF --> End(["Converted PDF bytes"])
```

**Diagram sources**
- [engine.py:60-140](file://backend/tools/documents/xlsx_convertor/engine.py#L60-L140)

Use cases:
- Export financial dashboards to PDF for distribution.
- Preserve printed layout defined in Excel through LibreOffice.
- Treat charts, images, and page breaks as LibreOffice-rendered content.

**Section sources**
- [engine.py:60-140](file://backend/tools/documents/xlsx_convertor/engine.py#L60-L140)

### HTML Conversion
HTML conversion also uses LibreOffice headless with target `html`.

Characteristics:
- Output media type: `text/html; charset=utf-8`.
- Output naming: Based on input stem with `.html`.
- Layout and styling: Determined by LibreOffice’s HTML exporter.
- Interactive elements: Any interactivity comes from LibreOffice-generated HTML; this code does not add interactive features.

Because LibreOffice performs the conversion, table structure, styling, embedded images, and charts follow LibreOffice behavior rather than a custom table-generation algorithm.

**Section sources**
- [engine.py:60-140](file://backend/tools/documents/xlsx_convertor/engine.py#L60-L140)

### JSON Export
JSON export is implemented in Python using openpyxl.

Object structure:
- Top-level object keyed by worksheet name.
- Each sheet maps to an array of records.
- Records are built from rows starting at the second row.
- Column names come from the first row.
- Missing header values are converted to strings.
- Missing headers become `col_0`, `col_1`, and so on.
- Empty sheets map to an empty array.
- Cell values are preserved as returned by openpyxl in data-only mode.
- Final serialization uses UTF-8, indented output, and a fallback serializer for unusual types.

Schema generation:
- There is no explicit schema generation step. The effective schema is inferred from the first row. Consumers should treat it as a best-effort tabular schema derived from the active Excel values.

```mermaid
flowchart TD
    Start(["XLSX bytes"]) --> LoadWB["Load workbook<br/>data_only=True"]
    LoadWB --> Headers["First row becomes headers"]
    Headers --> Rows["Subsequent rows become records"]
    Rows --> Dict["Build dict per sheet"]
    Dict --> Serialize["json.dumps with indent=2, ensure_ascii=False"]
    Serialize --> End(["UTF-8 JSON bytes"])
```

**Diagram sources**
- [engine.py:260-320](file://backend/tools/documents/xlsx_convertor/engine.py#L260-L320)

Practical guidance:
- Use JSON export when tabular data must be consumed by APIs or scripts.
- Ensure the first row contains meaningful column names.
- Remember that JSON is a flattened representation; nested Excel structures such as merged cells, named ranges, charts, and pivot tables are not represented as nested objects unless they appear as literal text or values in cells.

**Section sources**
- [engine.py:260-320](file://backend/tools/documents/xlsx_convertor/engine.py#L260-L320)

### TXT Conversion
TXT conversion uses LibreOffice with the `txt:Text` filter.

Characteristics:
- Target mapping: LibreOffice format string `txt:Text`.
- Output media type: `text/plain; charset=utf-8`.
- Content style: Determined by LibreOffice’s text export filter.
- Encoding: The backend treats output as UTF-8 text.

This is suitable for converting spreadsheets into plain-text documents without preserving rich formatting. Alignment and delimiters depend on LibreOffice’s text export behavior.

**Section sources**
- [engine.py:1-60](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L60)
- [engine.py:60-140](file://backend/tools/documents/xlsx_convertor/engine.py#L60-L140)

### ODS Migration
ODS conversion uses LibreOffice with target `ods`.

Compatibility notes:
- ODS is the OpenDocument format for spreadsheets.
- This tool converts XLSX to ODS through LibreOffice rather than rewriting the file format manually.
- Feature mapping therefore depends on LibreOffice’s XLSX-to-ODS conversion capabilities.
- Output media type: `application/vnd.oasis.opendocument.spreadsheet`.

Use ODS migration when you need an open-standard spreadsheet format compatible with applications that consume OpenDocument files.

**Section sources**
- [engine.py:1-60](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L60)
- [engine.py:60-140](file://backend/tools/documents/xlsx_convertor/engine.py#L60-L140)

### Formula, Chart, Pivot Table, Conditional Formatting, and Data Validation Handling
The XLSX converter does not implement a complete Excel computation graph.

- Formulas and functions:
  - CSV and JSON use openpyxl with `data_only=True`, meaning computed values are preferred over raw formula expressions.
  - PDF, HTML, ODS, and TXT rely on LibreOffice, which may compute values depending on how the source workbook was saved and how LibreOffice processes it.
- Charts:
  - Custom code does not render charts. LibreOffice handles chart rendering for PDF, HTML, ODS, and TXT.
  - openpyxl-based outputs do not include chart images.
- Pivot tables:
  - Custom code does not interpret pivot table structures. Values exported by openpyxl or LibreOffice represent the rendered view, not necessarily the pivot metadata.
- Conditional formatting:
  - Not processed by custom logic. Visual appearance in LibreOffice-driven outputs depends on LibreOffice rendering.
- Data validation:
  - Not exported explicitly. Only cell values are transformed.

For accurate formula-dependent output, prefer saving the workbook with calculated values before conversion, or rely on LibreOffice’s evaluation behavior for PDF/HTML/ODS/TXT.

**Section sources**
- [engine.py:201-320](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L320)
- [engine.py:60-140](file://backend/tools/documents/xlsx_convertor/engine.py#L60-L140)

### Batch Processing of Multiple Worksheets
Multi-worksheet handling differs by target:

| Target | Multi-worksheet behavior |
|---|---|
| CSV | Returns a ZIP archive with one CSV per sheet. |
| JSON | Creates one top-level key per sheet, each mapped to an array of records. |
| PDF | Single LibreOffice conversion produces one PDF document representing the workbook as LibreOffice renders it. |
| HTML | Single LibreOffice conversion produces one HTML document. |
| TXT | Single LibreOffice conversion produces one text document. |
| ODS | Single LibreOffice conversion preserves multiple sheets in the ODS container. |

There is no explicit per-sheet parallelism in the XLSX engine. Large workbooks are processed sequentially within one job.

**Section sources**
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

## Dependency Analysis
The XLSX conversion feature depends on several internal modules and external tools.

```mermaid
graph LR
    FE["xlsx_convertor.js"] --> API["FastAPI router.py"]
    API --> JOBEXEC["job_executor.py"]
    JOBEXEC --> ENGINE["engine.py"]
    ENGINE --> OPENPYXL["openpyxl"]
    ENGINE --> LO["LibreOffice"]
    ENGINE --> JOBS["jobs.py"]
    ENGINE --> PLATFORM["platform_tools.py"]
    MAIN["main_backend.py"] --> API
```

**Diagram sources**
- [xlsx_convertor.js:201-356](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js#L201-L356)
- [router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [engine.py:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

Coupling and cohesion:
- The frontend tool wrappers (`xlsx_csv.js`, `xlsx_pdf.js`, `xlsx_html.js`, `xlsx_json.js`, `xlsx_txt.js`, `xlsx_ods.js`) are thin and highly cohesive around delegating to the shared controller.
- The shared controller encapsulates UI workflow and network interaction.
- The router is narrowly responsible for mapping endpoints to job runners.
- The engine separates LibreOffice and openpyxl paths cleanly.
- External dependencies are isolated in platform tools and third-party libraries.

Potential risks:
- LibreOffice availability is required for four targets.
- openpyxl is required for two targets.
- Long-running conversions can occupy a worker thread until completion or timeout.

**Section sources**
- [router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [engine.py:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)

## Performance Considerations
- Thread pool sizing: The default worker count is derived from CPU count but constrained between 4 and 8. This limits concurrent conversions while allowing meaningful parallelism for I/O-bound or native conversions.
- Background progress: A background monitor increments visible progress for running jobs that have not reached terminal states, preventing the UI from appearing frozen during long LibreOffice operations.
- Temporary files: Every conversion writes the input XLSX to a temporary directory and deletes it after processing.
- LibreOffice timeout: Conversions via LibreOffice time out after 300 seconds. Large or complex workbooks may exceed this limit.
- openpyxl memory model: Workbooks are opened in read-only mode, reducing memory pressure compared to editable mode.
- CSV ZIP creation: Multi-sheet CSV exports build a ZIP archive in memory; very large workbooks can increase peak memory usage.
- Parallel batch processing: Multiple independent XLSX conversions can run concurrently up to the thread pool size.

Recommendations:
- For very large spreadsheets, consider splitting workbooks before conversion.
- Prefer precomputed values in Excel when formula evaluation performance matters.
- Monitor server CPU and memory during batch conversion.
- Tune `TOOLCEO_MAX_PARALLEL_JOBS` carefully if running many large conversions simultaneously.

**Section sources**
- [job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [jobs.py:1-225](file://backend/jobs.py#L1-L225)
- [engine.py:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)

## Troubleshooting Guide

### LibreOffice Not Found
Symptoms:
- PDF, HTML, ODS, or TXT conversion fails with an installation message.

Likely causes:
- LibreOffice is not installed or not discoverable.
- Required Office Module is not installed in ToolCEO.

Resolution:
- Install LibreOffice using the platform-specific instructions shown by the backend.
- On Windows, macOS, or Linux, follow the install hint produced by the platform tools.

**Section sources**
- [platform_tools.py:1-200](file://backend/platform_tools.py#L1-L200)
- [engine.py:60-140](file://backend/tools/documents/xlsx_convertor/engine.py#L60-L140)

### openpyxl Missing
Symptoms:
- CSV or JSON conversion raises an import error mentioning openpyxl.

Resolution:
- Install openpyxl in the backend environment.

**Section sources**
- [engine.py:201-260](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L260)
- [engine.py:260-320](file://backend/tools/documents/xlsx_convertor/engine.py#L260-L320)

### Unsupported Target Format
Symptoms:
- Conversion raises a value error listing supported formats.

Cause:
- The target is not one of `pdf`, `csv`, `html`, `ods`, `txt`, `json`.
- CSV must go through the CSV conversion path.

Resolution:
- Use one of the supported targets.
- Use the CSV endpoint for CSV output.

**Section sources**
- [engine.py:320-366](file://backend/tools/documents/xlsx_convertor/engine.py#L320-L366)

### LibreOffice Conversion Failure
Symptoms:
- RuntimeError indicating LibreOffice exited with a non-zero code or did not produce expected output.

Common causes:
- Corrupted or unsupported XLSX content.
- LibreOffice failed to convert the file.
- Timeout after 300 seconds.

Resolution:
- Inspect LibreOffice stderr/stdout captured in the error.
- Test the workbook in LibreOffice manually.
- Reduce workbook complexity or split large files.

**Section sources**
- [engine.py:60-140](file://backend/tools/documents/xlsx_convertor/engine.py#L60-L140)

### SSE Connection Lost
Symptoms:
- Frontend reports lost connection to backend.

Causes:
- Backend process stopped.
- Network interruption.
- Client closing the SSE connection early.

Resolution:
- Verify the backend is running.
- Restart the browser tab or conversion session.
- On Windows, the backend includes a safety patch for normal client disconnection errors.

**Section sources**
- [xlsx_convertor.js:201-356](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js#L201-L356)
- [main_backend.py:1-68](file://backend/main_backend.py#L1-L68)

### Data Integrity Issues During Conversion
Symptoms:
- Dates appear as numbers.
- Numbers lose trailing zeros.
- Formulas show computed values instead of formulas.
- Charts or formatting disappear.

Explanation:
- CSV and JSON use openpyxl in data-only mode, returning computed values.
- PDF, HTML, ODS, and TXT depend on LibreOffice rendering.
- No explicit date, numeric, or formula-string formatting layer exists.

Resolution:
- Preformat dates and numbers in Excel before conversion if needed.
- Use LibreOffice-driven formats when visual fidelity is important.
- Validate critical numeric values after conversion.

**Section sources**
- [engine.py:201-320](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L320)

## Conclusion
The XLSX converter provides six practical output formats through a clear separation of responsibilities:

- CSV and JSON are implemented with openpyxl and focus on tabular values.
- PDF, HTML, ODS, and TXT delegate to LibreOffice for layout-aware conversion.
- The frontend offers a consistent user experience across all targets.
- Asynchronous jobs and SSE progress make long conversions usable.

For high-fidelity reports, LibreOffice-driven formats are preferable. For programmatic data access, CSV and JSON are straightforward. When migrating to OpenDocument, ODS conversion relies on LibreOffice compatibility. Always validate output for sensitive financial or analytical workloads, especially when formulas, formatting, or complex Excel features are involved.

## Appendices

### API Endpoints Summary

| Endpoint | Method | Target | Description |
|---|---:|---|---|
| `/api/xlsx/pdf/convert` | POST | PDF | Converts XLSX to PDF via LibreOffice. |
| `/api/xlsx/csv/convert` | POST | CSV | Converts XLSX to CSV; ZIP if multiple sheets. |
| `/api/xlsx/html/convert` | POST | HTML | Converts XLSX to HTML via LibreOffice. |
| `/api/xlsx/ods/convert` | POST | ODS | Converts XLSX to ODS via LibreOffice. |
| `/api/xlsx/json/convert` | POST | JSON | Converts XLSX to JSON with one sheet per top-level key. |
| `/api/xlsx/txt/convert` | POST | TXT | Converts XLSX to TXT via LibreOffice. |

Request fields:
- `file`: UploadFile containing the XLSX document.
- `output_filename`: Optional desired filename; extension handling is normalized by the backend.

Response:
- Accepts immediately with `202 Accepted` and returns a `job_id`.
- Clients poll progress through SSE and download the completed result.

**Section sources**
- [router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)