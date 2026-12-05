# XLSX Conversions

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/xlsx_convertor/engine.py)
- [router.py](file://backend/tools/documents/xlsx_convertor/router.py)
- [xlsx_convertor.js](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js)
- [xlsx_csv.js](file://frontend/tools/documents/xlsx_convertor/xlsx_csv.js)
- [xlsx_json.js](file://frontend/tools/documents/xlsx_convertor/xlsx_json.js)
- [xlsx_html.js](file://frontend/tools/documents/xlsx_convertor/xlsx_html.js)
- [xlsx_pdf.js](file://frontend/tools/documents/xlsx_convertor/xlsx_pdf.js)
- [xlsx_ods.js](file://frontend/tools/documents/xlsx_convertor/xlsx_ods.js)
- [xlsx_txt.js](file://frontend/tools/documents/xlsx_convertor/xlsx_txt.js)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Supported Output Formats and Behavior](#supported-output-formats-and-behavior)
7. [Spreadsheet-Specific Conversion Behaviors](#spreadsheet-specific-conversion-behaviors)
8. [CSV Conversion Options](#csv-conversion-options)
9. [Practical Migration and Report Workflows](#practical-migration-and-report-workflows)
10. [Dependency Analysis](#dependency-analysis)
11. [Performance Considerations](#performance-considerations)
12. [Troubleshooting Guide](#troubleshooting-guide)
13. [Conclusion](#conclusion)

## Introduction
This document explains how XLSX conversions are implemented in the project, covering supported output formats, backend processing logic, frontend integration, spreadsheet semantics, and operational guidance. The implementation supports six output targets: CSV, JSON, HTML, PDF, ODS, and plain text. It uses LibreOffice for presentation-oriented outputs and a Python-based approach for data-oriented outputs such as CSV and JSON.

The system is designed around:
- A FastAPI router that exposes asynchronous conversion endpoints.
- An engine that selects the appropriate conversion strategy.
- A lightweight frontend module that handles file selection, progress, and downloads.
- Progress reporting through an external job store interface.

## Project Structure
The XLSX conversion feature spans three main areas:

| Area | File | Responsibility |
|---|---|---|
| Backend engine | `backend/tools/documents/xlsx_convertor/engine.py` | Implements LibreOffice-based and openpyxl-based conversions, media types, and public APIs. |
| Backend router | `backend/tools/documents/xlsx_convertor/router.py` | Defines `/api/xlsx/{target}/convert` endpoints, job creation, filename handling, and error mapping. |
| Frontend modules | `frontend/tools/documents/xlsx_convertor/*` | Provide shared UI behavior and thin per-target wrappers. |

```mermaid
graph TB
  FE["Frontend<br/>xlsx_convertor.js"] --> Router["Backend Router<br/>router.py"]
  Router --> Engine["Conversion Engine<br/>engine.py"]
  Engine --> LO["LibreOffice Process"]
  Engine --> OpenPyXL["Python openpyxl Processing"]
  Router --> Jobs["Job Store<br/>(external)"]
```

**Diagram sources**
- [xlsx_convertor.js:1-60](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js#L1-L60)
- [router.py:1-60](file://backend/tools/documents/xlsx_convertor/router.py#L1-L60)
- [engine.py:1-80](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L80)

**Section sources**
- [engine.py:1-80](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L80)
- [router.py:1-60](file://backend/tools/documents/xlsx_convertor/router.py#L1-L60)
- [xlsx_convertor.js:1-60](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js#L1-L60)

## Core Components
The XLSX conversion pipeline consists of three core components:

### Backend Engine
The engine determines whether to use LibreOffice or Python/openpyxl based on the target format. It exposes two primary functions:
- `convert_xlsx(data, target_format, job_id)` for non-CSV targets.
- `convert_xlsx_csv(data, stem, job_id)` for CSV targets.

It also provides:
- Media-type mappings for responses.
- Progress reporting helpers.
- Basic metadata inspection for XLSX files.

**Section sources**
- [engine.py:1-80](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L80)
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

### Backend Router
The router defines six endpoints under `/api/xlsx/`:
- `/pdf/convert`
- `/csv/convert`
- `/html/convert`
- `/ods/convert`
- `/json/convert`
- `/txt/convert`

Each endpoint accepts:
- `file`: an uploaded XLSX file.
- `output_filename`: an optional desired output filename.

It returns a `job_id` immediately and runs conversion asynchronously.

**Section sources**
- [router.py:1-60](file://backend/tools/documents/xlsx_convertor/router.py#L1-L60)
- [router.py:60-203](file://backend/tools/documents/xlsx_convertor/router.py#L60-L203)

### Frontend XLSX Module
The shared frontend module:
- Maps tool IDs to backend routes and target extensions.
- Renders a file thumbnail and settings panel.
- Submits conversion requests.
- Displays progress and download results.

Per-target JS files (`xlsx_csv.js`, `xlsx_json.js`, `xlsx_html.js`, `xlsx_pdf.js`, `xlsx_ods.js`, `xlsx_txt.js`) are thin wrappers that delegate to the shared module.

**Section sources**
- [xlsx_convertor.js:1-60](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js#L1-L60)
- [xlsx_csv.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_csv.js#L1-L8)
- [xlsx_json.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_json.js#L1-L8)
- [xlsx_html.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_html.js#L1-L8)
- [xlsx_pdf.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_pdf.js#L1-L8)
- [xlsx_ods.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_ods.js#L1-L8)
- [xlsx_txt.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_txt.js#L1-L8)

## Architecture Overview
The conversion request flow is asynchronous and SSE-driven:

```mermaid
sequenceDiagram
  participant Client as "Browser"
  participant FE as "xlsx_convertor.js"
  participant Router as "FastAPI Router"
  participant JobStore as "Job Store"
  participant Engine as "Conversion Engine"
  participant LibreOffice as "LibreOffice"
  participant OpenPyXL as "openpyxl"

  Client->>FE: Pick XLSX file
  FE->>Router: POST /api/xlsx/{target}/convert
  Router->>JobStore: Create async job
  Router-->>Client: { job_id }
  Router->>Engine: Run conversion
  alt Target uses LibreOffice
    Engine->>LibreOffice: Headless conversion
    LibreOffice-->>Engine: Converted bytes
  else Target uses openpyxl
    Engine->>OpenPyXL: Parse and transform XLSX
    OpenPyXL-->>Engine: Bytes or JSON
  end
  Engine-->>Router: Result bytes
  Router->>JobStore: Mark done with result
  Client->>Router: Poll progress via SSE
  Client->>Router: Download converted file
```

**Diagram sources**
- [router.py:60-203](file://backend/tools/documents/xlsx_convertor/router.py#L60-L203)
- [engine.py:80-200](file://backend/tools/documents/xlsx_convertor/engine.py#L80-L200)
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)
- [xlsx_convertor.js:1-60](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js#L1-L60)

## Detailed Component Analysis

### Backend Engine Analysis
The engine implements two conversion strategies:

#### LibreOffice-Based Conversions
Targets: `pdf`, `html`, `ods`, `txt`.

Behavior:
- Locates LibreOffice using platform tools.
- Writes input bytes to a temporary `.xlsx` file.
- Runs LibreOffice headless with a fixed timeout.
- Reads the produced output file.
- Reports progress at key steps.

Error behavior:
- Raises `RuntimeError` when LibreOffice is unavailable.
- Raises `RuntimeError` on non-zero return codes.
- Raises `RuntimeError` if no expected output file is found.

```mermaid
flowchart TD
  Start(["Start LibreOffice conversion"]) --> FindLO["Find LibreOffice"]
  FindLO --> Found{"LibreOffice available?"}
  Found -->|No| RaiseUnavailable["Raise RuntimeError"]
  Found -->|Yes| WriteInput["Write input.xlsx"]
  WriteInput --> RunSOFFICE["Run soffice --headless"]
  RunSOFFICE --> Timeout{"Timeout?"}
  Timeout -->|Yes| RaiseTimeout["Raise RuntimeError"]
  Timeout -->|No| CheckReturnCode{"Return code zero?"}
  CheckReturnCode -->|No| RaiseError["Raise RuntimeError"]
  CheckReturnCode -->|Yes| ReadOutput["Read output file"]
  ReadOutput --> End(["Return bytes"])
```

**Diagram sources**
- [engine.py:80-200](file://backend/tools/documents/xlsx_convertor/engine.py#L80-L200)

#### openpyxl-Based Conversions
Targets: `json`, `csv`.

CSV behavior:
- Loads workbook in read-only mode with computed values.
- Iterates rows per sheet.
- Returns a single CSV for one sheet.
- Returns a ZIP containing one CSV per sheet for multiple sheets.

JSON behavior:
- Loads workbook in read-only mode with computed values.
- Uses the first row as headers.
- Builds an object-per-sheet dictionary.
- Serializes to UTF-8 JSON.

```mermaid
flowchart TD
  Start(["Start openpyxl conversion"]) --> LoadWB["Load workbook read-only"]
  LoadWB --> IsCSV{"Target is CSV?"}
  IsCSV -->|Yes| IterateSheets["Iterate sheets and rows"]
  IterateSheets --> SheetCount{"Number of sheets"}
  SheetCount -->|One| ReturnCSV["Return CSV bytes"]
  SheetCount -->|Multiple| BuildZip["Build ZIP of CSVs"]
  BuildZip --> ReturnZip["Return ZIP bytes"]
  IsCSV -->|No| BuildJSON["Build per-sheet JSON objects"]
  BuildJSON --> Serialize["Serialize to JSON"]
  Serialize --> ReturnJSON["Return JSON bytes"]
```

**Diagram sources**
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

**Section sources**
- [engine.py:80-200](file://backend/tools/documents/xlsx_convertor/engine.py#L80-L200)
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

### Backend Router Analysis
The router centralizes request validation, job submission, filename normalization, and response typing.

Key behaviors:
- Accepts `file` and optional `output_filename`.
- Derives extension from target.
- Normalizes output filenames.
- Wraps conversion errors into job errors.
- Uses `MEDIA_TYPES` to set response content types.

```mermaid
flowchart TD
  Request["POST /api/xlsx/{target}/convert"] --> ReadFile["Read upload bytes"]
  ReadFile --> NormalizeName["Normalize output filename"]
  NormalizeName --> CreateJob["Create job"]
  CreateJob --> Submit["Submit worker"]
  Submit --> Success["Set result and content type"]
  Submit --> Error["Set job error"]
  Success --> Response["Return job_id"]
  Error --> Response
```

**Diagram sources**
- [router.py:60-203](file://backend/tools/documents/xlsx_convertor/router.py#L60-L203)

**Section sources**
- [router.py:1-60](file://backend/tools/documents/xlsx_convertor/router.py#L1-L60)
- [router.py:60-203](file://backend/tools/documents/xlsx_convertor/router.py#L60-L203)

### Frontend Module Analysis
The shared frontend module provides:
- Tool ID routing to backend paths.
- File preview and removal.
- Optional output filename input.
- Submission and progress handling.

Per-target modules simply map a user-facing tool ID to the shared handler.

```mermaid
classDiagram
  class XlsxConvertorJS {
    +handleXlsxFilePicked(file, toolId)
    +removeXlsxPanel()
    -_TARGET_EXT
    -_ROUTE
    -_showSettingsPanel()
    -_showThumb()
  }

  class XlsxCsvJS {
    +handleXlsxCsvFilePicked(file)
    +removeXlsxCsvPanel()
  }

  class XlsxJsonJS {
    +handleXlsxJsonFilePicked(file)
    +removeXlsxJsonPanel()
  }

  class XlsxHtmlJS {
    +handleXlsxHtmlFilePicked(file)
    +removeXlsxHtmlPanel()
  }

  class XlsxPdfJS {
    +handleXlsxPdfFilePicked(file)
    +removeXlsxPdfPanel()
  }

  class XlsxOdsJS {
    +handleXlsxOdsFilePicked(file)
    +removeXlsxOdsPanel()
  }

  class XlsxTxtJS {
    +handleXlsxTxtFilePicked(file)
    +removeXlsxTxtPanel()
  }

  XlsxCsvJS --> XlsxConvertorJS : "delegates"
  XlsxJsonJS --> XlsxConvertorJS : "delegates"
  XlsxHtmlJS --> XlsxConvertorJS : "delegates"
  XlsxPdfJS --> XlsxConvertorJS : "delegates"
  XlsxOdsJS --> XlsxConvertorJS : "delegates"
  XlsxTxtJS --> XlsxConvertorJS : "delegates"
```

**Diagram sources**
- [xlsx_convertor.js:1-60](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js#L1-L60)
- [xlsx_csv.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_csv.js#L1-L8)
- [xlsx_json.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_json.js#L1-L8)
- [xlsx_html.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_html.js#L1-L8)
- [xlsx_pdf.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_pdf.js#L1-L8)
- [xlsx_ods.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_ods.js#L1-L8)
- [xlsx_txt.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_txt.js#L1-L8)

**Section sources**
- [xlsx_convertor.js:1-60](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js#L1-L60)
- [xlsx_csv.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_csv.js#L1-L8)
- [xlsx_json.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_json.js#L1-L8)
- [xlsx_html.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_html.js#L1-L8)
- [xlsx_pdf.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_pdf.js#L1-L8)
- [xlsx_ods.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_ods.js#L1-L8)
- [xlsx_txt.js:1-8](file://frontend/tools/documents/xlsx_convertor/xlsx_txt.js#L1-L8)

## Supported Output Formats and Behavior

| Target | Backend Strategy | Output Semantics | Notes |
|---|---|---|---|
| PDF | LibreOffice headless | Single PDF document | Depends on LibreOffice availability. |
| HTML | LibreOffice headless | HTML representation of the spreadsheet | Presentation-oriented output. |
| ODS | LibreOffice headless | OpenDocument Spreadsheet | Portable spreadsheet format. |
| TXT | LibreOffice headless | Plain text export | Uses LibreOffice text filter. |
| JSON | Python/openpyxl | Dictionary keyed by sheet name; each sheet maps to an array of row objects | First row used as header keys. |
| CSV | Python/openpyxl | Single CSV for one sheet; ZIP of CSVs for multiple sheets | Data-oriented export. |

**Section sources**
- [engine.py:1-80](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L80)
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)
- [router.py:1-60](file://backend/tools/documents/xlsx_convertor/router.py#L1-L60)

## Spreadsheet-Specific Conversion Behaviors

### Formula Handling and Calculation Preservation
- JSON and CSV conversions use openpyxl with computed-value mode. This means exported values reflect calculated cells rather than raw formula expressions.
- LibreOffice-based exports (PDF, HTML, ODS, TXT) depend on LibreOffice’s rendering and calculation behavior.

Implication:
- If downstream consumers need formulas rather than evaluated values, this implementation does not preserve raw formula strings in JSON or CSV.
- For printable reports where visual layout matters, LibreOffice-based outputs may be more appropriate.

**Section sources**
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

### Cell Formatting and Styling Maintenance
- LibreOffice-based outputs carry formatting information provided by LibreOffice during conversion.
- Python/openpyxl-based JSON and CSV exports do not preserve cell styling because they extract values only.

Recommendation:
- Use PDF, HTML, or ODS when visual styling matters.
- Use JSON or CSV when data portability matters.

**Section sources**
- [engine.py:80-200](file://backend/tools/documents/xlsx_convertor/engine.py#L80-L200)
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

### Chart and Graph Export Capabilities
- Charts are part of the spreadsheet presentation layer and are handled by LibreOffice when generating PDF, HTML, or ODS.
- Charts are not represented as structured chart objects in JSON or CSV.

Guidance:
- Choose LibreOffice-based targets for chart-aware outputs.
- Treat JSON/CSV as data-only conversions.

**Section sources**
- [engine.py:80-200](file://backend/tools/documents/xlsx_convertor/engine.py#L80-L200)

### Multi-Sheet Handling
- CSV conversion automatically adapts:
  - One sheet → single CSV.
  - Multiple sheets → ZIP containing one CSV per sheet.
- JSON conversion produces one top-level entry per sheet.
- LibreOffice-based targets produce one output file per input document.

**Section sources**
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

### Named Ranges
- No explicit named-range handling exists in the current implementation.
- Named ranges are not directly exposed in JSON or CSV structures.

Operational note:
- If named ranges must appear in exported data, precompute them into regular columns before conversion.

**Section sources**
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

### Conditional Formatting
- Conditional formatting is a presentation rule.
- JSON and CSV exports do not preserve conditional formatting rules.
- LibreOffice-based outputs may visually represent applied formatting depending on LibreOffice’s rendering.

**Section sources**
- [engine.py:80-200](file://backend/tools/documents/xlsx_convertor/engine.py#L80-L200)
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

### Data Validation Rules
- Data validation rules are not preserved in JSON or CSV.
- LibreOffice-based outputs may retain some validation metadata depending on target capabilities.

**Section sources**
- [engine.py:80-200](file://backend/tools/documents/xlsx_convertor/engine.py#L80-L200)
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

### Data Structure Integrity
- CSV rows are written using openpyxl iteration with computed values.
- Missing values become empty fields.
- JSON keys come from the first row; rows with fewer values than headers leave missing entries; extra values beyond headers are ignored due to pairing logic.

Integrity considerations:
- Ensure the first row contains unique, stable headers for reliable JSON records.
- Validate downstream schemas against potentially missing values.

**Section sources**
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

## CSV Conversion Options

### Delimiter Selection
- The current CSV writer uses the default CSV writer configuration.
- There is no configurable delimiter parameter exposed by the API or frontend.

Implication:
- Consumers expecting semicolon, tab, or other delimiters must post-process the generated CSV.

**Section sources**
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

### Encoding Handling
- CSV content is encoded as UTF-8.
- The media type indicates UTF-8 charset for single-sheet CSV responses.

**Section sources**
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

### Date Format Preservation
- Dates are exported as their computed values from openpyxl.
- This generally means Excel serial date numbers or formatted date strings rather than original Excel date tokens.
- Consumers should parse dates according to the application’s expected locale and format.

**Section sources**
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

### Multi-Sheet CSV Packaging
- One sheet: `<stem>.csv`.
- Multiple sheets: `<stem>_csv.zip` containing `<stem>_<sanitized_sheet_name>.csv` for each sheet.
- Sheet names are sanitized to alphanumeric characters, spaces, hyphens, and underscores.

**Section sources**
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

## Practical Migration and Report Workflows

### Spreadsheet Data Migration
Use JSON when migrating spreadsheet data into applications:
1. Upload XLSX through the frontend.
2. Call `/api/xlsx/json/convert`.
3. Receive a JSON object keyed by sheet names.
4. Map sheet arrays to application entities.

Best practices:
- Keep consistent headers in the first row.
- Handle missing values explicitly.
- Validate records against a schema after conversion.

**Section sources**
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)
- [router.py:60-203](file://backend/tools/documents/xlsx_convertor/router.py#L60-L203)

### Report Generation Workflow
Use PDF, HTML, or ODS for report generation:
1. Prepare spreadsheets with formulas, charts, and formatting.
2. Submit to the corresponding LibreOffice-backed endpoint.
3. Retrieve the rendered output.

Recommendations:
- Prefer PDF for printable reports.
- Prefer HTML for web embedding.
- Prefer ODS when downstream spreadsheet editing is required.

**Section sources**
- [engine.py:80-200](file://backend/tools/documents/xlsx_convertor/engine.py#L80-L200)
- [router.py:60-203](file://backend/tools/documents/xlsx_convertor/router.py#L60-L203)

### Bulk Export to CSV
Use CSV when exporting tabular data:
1. Submit to `/api/xlsx/csv/convert`.
2. If the workbook has multiple sheets, process the returned ZIP.
3. Extract per-sheet CSVs and load them into databases or analytics pipelines.

**Section sources**
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)
- [router.py:60-203](file://backend/tools/documents/xlsx_convertor/router.py#L60-L203)

## Dependency Analysis

```mermaid
graph LR
  FE["xlsx_convertor.js"] --> Router["router.py"]
  Router --> Engine["engine.py"]
  Engine --> LibreOffice["LibreOffice"]
  Engine --> OpenPyXL["openpyxl"]
  Router --> Jobs["jobs (external)"]
```

**Diagram sources**
- [xlsx_convertor.js:1-60](file://frontend/tools/documents/xlsx_convertor/xlsx_convertor.js#L1-L60)
- [router.py:1-60](file://backend/tools/documents/xlsx_convertor/router.py#L1-L60)
- [engine.py:1-80](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L80)

### Coupling and Cohesion
- The router is cohesive around HTTP concerns and job lifecycle management.
- The engine is cohesive around format selection and conversion execution.
- Frontend modules are decoupled per target but share common UI logic.

### External Dependencies
- LibreOffice is required for PDF, HTML, ODS, and TXT.
- openpyxl is required for CSV and JSON.
- Job progress relies on an external job store interface.

**Section sources**
- [engine.py:1-80](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L80)
- [router.py:1-60](file://backend/tools/documents/xlsx_convertor/router.py#L1-L60)

## Performance Considerations

### Large Spreadsheets
- openpyxl loads workbooks in read-only mode for both CSV and JSON conversions.
- Rows are iterated lazily where possible, reducing memory pressure compared to loading all data eagerly.
- CSV multi-sheet output uses an in-memory ZIP buffer, which can grow with the number and size of sheets.

### Memory-Efficient Strategies
- Prefer targeted conversions:
  - Use JSON or CSV for data-only workflows.
  - Use LibreOffice-based outputs only when presentation matters.
- Avoid unnecessary intermediate transformations.
- Monitor job progress and handle timeouts gracefully.

### Timeouts and Stability
- LibreOffice conversions have a fixed timeout.
- Long-running or large spreadsheets may trigger timeout errors.
- For very large files, consider preprocessing or splitting workbooks before conversion.

**Section sources**
- [engine.py:80-200](file://backend/tools/documents/xlsx_convertor/engine.py#L80-L200)
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)

## Troubleshooting Guide

### Common Issues

| Symptom | Likely Cause | Resolution |
|---|---|---|
| LibreOffice not found | LibreOffice is not installed or not discoverable. | Install LibreOffice and ensure it is accessible to the backend. |
| LibreOffice timed out | Conversion took longer than allowed. | Reduce workload, split large spreadsheets, or adjust timeout handling at the application level. |
| LibreOffice exited with non-zero code | Conversion failed inside LibreOffice. | Inspect stderr/stdout details and validate the input XLSX. |
| CSV shows unexpected delimiter | Default CSV writer is used. | Post-process the CSV or adapt downstream parsing to the actual delimiter. |
| JSON keys are missing or inconsistent | First row is not stable or contains duplicates. | Standardize headers before conversion. |
| Dates look wrong | Computed date values differ from expected string format. | Parse dates using the application’s locale and format expectations. |
| Charts missing in JSON or CSV | JSON and CSV are data-only formats. | Use PDF, HTML, or ODS for chart-aware outputs. |
| Multi-sheet CSV is a ZIP | Workbook contains more than one sheet. | Extract the ZIP and process per-sheet CSVs. |

### Error Propagation
- Backend conversion errors are wrapped as job errors.
- The frontend displays errors through its shared progress and notification mechanisms.

Recommended debugging steps:
1. Verify the selected target matches the intended workflow.
2. Confirm LibreOffice availability for presentation targets.
3. Validate that the XLSX has stable headers for JSON conversion.
4. Check job progress logs for timeout or conversion failures.
5. Inspect generated CSV or JSON structure for missing or malformed values.

**Section sources**
- [engine.py:80-200](file://backend/tools/documents/xlsx_convertor/engine.py#L80-L200)
- [engine.py:201-366](file://backend/tools/documents/xlsx_convertor/engine.py#L201-L366)
- [router.py:60-203](file://backend/tools/documents/xlsx_convertor/router.py#L60-L203)

## Conclusion
The XLSX conversion subsystem provides a clear separation between presentation-oriented and data-oriented outputs. LibreOffice-based targets support PDF, HTML, ODS, and TXT, while Python/openpyxl-based targets provide CSV and JSON. Users should choose targets based on whether they need visual fidelity or machine-readable data. For robust migration and reporting workflows, align spreadsheet structure, formula usage, and output format with downstream consumption needs, and apply the troubleshooting guidance when issues arise.