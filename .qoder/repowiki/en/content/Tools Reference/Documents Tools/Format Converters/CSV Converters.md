# CSV Converters

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/csv_convertor/engine.py)
- [router.py](file://backend/tools/documents/csv_convertor/router.py)
- [csv_convertor.js](file://frontend/tools/documents/csv_convertor/csv_convertor.js)
- [csv_json.js](file://frontend/tools/documents/csv_convertor/csv_json.js)
- [csv_xml.js](file://frontend/tools/documents/csv_convertor/csv_xml.js)
- [csv_sql.js](file://frontend/tools/documents/csv_convertor/csv_sql.js)
- [csv_html.js](file://frontend/tools/documents/csv_convertor/csv_html.js)
- [csv_md.js](file://frontend/tools/documents/csv_convertor/csv_md.js)
- [csv_xlsx.js](file://frontend/tools/documents/csv_convertor/csv_xlsx.js)
- [csv_txt.js](file://frontend/tools/documents/csv_convertor/csv_txt.js)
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
This document describes the CSV conversion subsystem that transforms flat Comma-Separated Values into multiple structured output formats: JSON, XML, SQL, HTML, Markdown, Excel, and Text. It also explains how the tabular data engine parses CSV input, represents rows as records, maps column types, handles null values, and generates hierarchical or schema-oriented outputs.

The system is split into a FastAPI backend and an Electron frontend:
- The backend reads CSV bytes, converts them using pandas (and LibreOffice for PDF), and exposes asynchronous conversion endpoints.
- The frontend provides a shared CSV conversion UI, thin tool wrappers for each target format, and SSE-driven progress handling.

The six requested output formats are covered below with implementation-specific details, practical usage scenarios, and troubleshooting guidance.

## Project Structure
The CSV conversion feature lives under `backend/tools/documents/csv_convertor` and `frontend/tools/documents/csv_convertor`.

```mermaid
graph TB
  subgraph "Frontend"
    FBase["csv_convertor.js"]
    FJson["csv_json.js"]
    FXml["csv_xml.js"]
    FSql["csv_sql.js"]
    FHtml["csv_html.js"]
    FMd["csv_md.js"]
    FXlsx["csv_xlsx.js"]
    FTxt["csv_txt.js"]
  end

  subgraph "Backend"
    R["router.py"]
    E["engine.py"]
  end

  FBase --> R
  FJson --> R
  FXml --> R
  FSql --> R
  FHtml --> R
  FMd --> R
  FXlsx --> R
  FTxt --> R

  R --> E
```

**Diagram sources**
- [csv_convertor.js:1-80](file://frontend/tools/documents/csv_convertor/csv_convertor.js#L1-L80)
- [router.py:1-60](file://backend/tools/documents/csv_convertor/router.py#L1-L60)
- [engine.py:1-60](file://backend/tools/documents/csv_convertor/engine.py#L1-L60)

**Section sources**
- [engine.py:1-60](file://backend/tools/documents/csv_convertor/engine.py#L1-L60)
- [router.py:1-60](file://backend/tools/documents/csv_convertor/router.py#L1-L60)
- [csv_convertor.js:1-80](file://frontend/tools/documents/csv_convertor/csv_convertor.js#L1-L80)

## Core Components
- Backend engine: Reads CSV bytes, dispatches to pandas-based converters or LibreOffice, and produces output bytes.
- Backend router: Exposes `/api/csv/{target}/convert` endpoints, enqueues background jobs, and returns job IDs immediately.
- Frontend base: Shared file selection, thumbnail rendering, settings panel, submission, SSE progress polling, and download handling.
- Frontend tool wrappers: One small module per target format that delegates to the shared base.

Key responsibilities:
- Data ingestion: `_read_csv` loads CSV into a pandas DataFrame with UTF-8 decoding and Latin-1 fallback.
- Type mapping: SQL generation infers integer, float, and text columns; other formats use pandas defaults.
- Null handling: NaN/None becomes SQL `NULL`; JSON uses native nulls; other formats follow pandas conventions.
- Job orchestration: Router creates jobs, updates progress through the job store, and marks completion or error states.

**Section sources**
- [engine.py:60-120](file://backend/tools/documents/csv_convertor/engine.py#L60-L120)
- [engine.py:120-190](file://backend/tools/documents/csv_convertor/engine.py#L120-L190)
- [router.py:60-120](file://backend/tools/documents/csv_convertor/router.py#L60-L120)
- [csv_convertor.js:201-364](file://frontend/tools/documents/csv_convertor/csv_convertor.js#L201-L364)

## Architecture Overview
The conversion flow is asynchronous: the frontend uploads a CSV, receives a job ID, polls SSE events for progress, and downloads the result when done.

```mermaid
sequenceDiagram
  participant User as "User"
  participant FE as "csv_convertor.js"
  participant Router as "router.py"
  participant Engine as "engine.py"
  participant Store as "Job Store"
  participant LO as "LibreOffice"

  User->>FE: Pick CSV + choose target
  FE->>Router: POST /api/csv/{target}/convert
  Router-->>FE: {job_id}
  FE->>Store: Subscribe to /api/progress/{job_id}
  Router->>Engine: convert_csv(data, target, job_id, table_name)
  alt Target is PDF
    Engine->>Engine: CSV → XLSX (pandas)
    Engine->>LO: soffice --convert-to pdf
    LO-->>Engine: PDF bytes
  else Other targets
    Engine->>Engine: CSV → Target via pandas
  end
  Engine->>Store: set_progress(pct)
  Store-->>FE: SSE events {state, progress, filename?}
  FE-->>User: Show progress ring
  Store-->>FE: Done with filename
  FE->>Router: Download by job_id
  Router-->>FE: Converted file bytes
  FE-->>User: Trigger download
```

**Diagram sources**
- [router.py:120-190](file://backend/tools/documents/csv_convertor/router.py#L120-L190)
- [engine.py:201-341](file://backend/tools/documents/csv_convertor/engine.py#L201-L341)
- [csv_convertor.js:201-364](file://frontend/tools/documents/csv_convertor/csv_convertor.js#L201-L364)

## Detailed Component Analysis

### Backend Engine
The engine centralizes all conversion logic:
- Input parsing: Attempts UTF-8 first, then falls back to Latin-1.
- Pandas targets: JSON, XLSX, HTML, Markdown, TXT, XML, SQL.
- LibreOffice target: PDF via an XLSX intermediate with print layout tuning.
- Public API: `convert_csv(data, target_format, job_id, source_filename)` returns bytes.

Data type inference and SQL generation:
- Column types are inferred from pandas dtypes: integers map to INTEGER, floats to REAL, everything else to TEXT.
- Identifiers are double-quoted and escaped.
- Null values become SQL NULL.
- Numeric values are converted to strings; non-numeric values are single-quoted with embedded quotes escaped.

PDF preparation:
- Uses openpyxl to set landscape orientation, fit-to-page width, tight margins, 8pt font, and auto-width columns capped at 30 characters.
- Calls LibreOffice headless with a timeout and validates the return code and output file existence.

```mermaid
flowchart TD
  Start(["convert_csv"]) --> Validate["Validate target format"]
  Validate --> IsPdf{"Target is PDF?"}
  IsPdf -->|Yes| PdfPath["_convert_to_pdf"]
  IsPdf -->|No| PandasPath["_convert_with_pandas"]

  PandasPath --> Json{"json?"}
  PandasPath --> Xlsx{"xlsx?"}
  PandasPath --> Html{"html?"}
  PandasPath --> Md{"md?"}
  PandasPath --> Txt{"txt?"}
  PandasPath --> Xml{"xml?"}
  PandasPath --> Sql{"sql?"}

  Json --> ToJson["df.to_json(orient='records', indent=2)"]
  Xlsx --> ToXlsx["df.to_excel(index=False, engine='openpyxl')"]
  Html --> ToHtml["df.to_html(index=False, border=1)"]
  Md --> ToMd["df.to_markdown(index=False)"]
  Txt --> ToTxt["return original CSV bytes"]
  Xml --> ToXml["df.to_xml(index=False)"]
  Sql --> GenSql["_generate_sql(df, table_name)"]

  PdfPath --> PrepXlsx["CSV → XLSX with page setup"]
  PrepXlsx --> CallSoffice["soffice --convert-to pdf"]
  CallSoffice --> ReadPdf["Read .pdf bytes"]
```

**Diagram sources**
- [engine.py:60-190](file://backend/tools/documents/csv_convertor/engine.py#L60-L190)
- [engine.py:201-341](file://backend/tools/documents/csv_convertor/engine.py#L201-L341)

**Section sources**
- [engine.py:1-120](file://backend/tools/documents/csv_convertor/engine.py#L1-L120)
- [engine.py:120-190](file://backend/tools/documents/csv_convertor/engine.py#L120-L190)
- [engine.py:201-341](file://backend/tools/documents/csv_convertor/engine.py#L201-L341)

### Backend Router
The router defines eight async endpoints under `/api/csv/{target}/convert`:
- json, xlsx, html, md, pdf, txt, xml, sql.
- Each endpoint accepts `file` and optional `output_filename`, enqueues a background job, and returns `{job_id}` immediately.
- Default output filenames are derived from the uploaded filename stem plus the target extension.

Progress and error handling:
- Background worker calls `convert_csv`, sets progress percentages, and stores either success results or errors.
- Media types are declared per target for proper response headers.

```mermaid
flowchart TD
  Client["Client"] --> Endpoint["POST /api/csv/{target}/convert"]
  Endpoint --> ReadFile["Read UploadFile.bytes"]
  ReadFile --> NormalizeName["Normalize output filename"]
  NormalizeName --> CreateJob["Create job"]
  CreateJob --> SubmitWorker["Submit _run_job"]
  SubmitWorker --> Convert["convert_csv(...)"]
  Convert --> SetDone["set_done(job_id, bytes, filename, media_type)"]
  Convert --> SetError["set_error(job_id, message)"]
```

**Diagram sources**
- [router.py:1-60](file://backend/tools/documents/csv_convertor/router.py#L1-L60)
- [router.py:60-190](file://backend/tools/documents/csv_convertor/router.py#L60-L190)

**Section sources**
- [router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)

### Frontend Base: csv_convertor.js
Shared behavior for all CSV tools:
- Validates that selected files have a `.csv` extension.
- Renders a CSV thumbnail inside the drop zone.
- Shows a settings panel with optional output filename and submit button.
- Submits FormData to `/api/csv/{route}/convert`, starts SSE subscription, updates progress bar, and triggers download on completion.

Important behaviors:
- Tool IDs map to target extensions and backend route segments.
- Progress state is synchronized with a global background job store.
- On error or lost connection, user-friendly messages are shown.

```mermaid
flowchart TD
  Pick["handleCsvFilePicked(file, toolId)"] --> ValidateExt[".csv extension check"]
  ValidateExt --> ShowThumb["Show CSV thumbnail"]
  ShowThumb --> ShowSettings["Show settings panel"]
  ShowSettings --> Submit["_submitConvert(file, outName)"]
  Submit --> Post["POST /api/csv/{route}/convert"]
  Post --> Sse["EventSource /api/progress/{job_id}"]
  Sse --> Update["Update progress/state"]
  Update --> Done{"State == done?"}
  Done -->|Yes| Download["showDownload(zone, filename, jobId)"]
  Done -->|No| Continue["Continue polling"]
```

**Diagram sources**
- [csv_convertor.js:1-120](file://frontend/tools/documents/csv_convertor/csv_convertor.js#L1-L120)
- [csv_convertor.js:201-364](file://frontend/tools/documents/csv_convertor/csv_convertor.js#L201-L364)

**Section sources**
- [csv_convertor.js:1-120](file://frontend/tools/documents/csv_convertor/csv_convertor.js#L1-L120)
- [csv_convertor.js:201-364](file://frontend/tools/documents/csv_convertor/csv_convertor.js#L201-L364)

### Format-Specific Behavior

#### JSON Export
- Structure: Array of objects where each object represents a row. Keys are column names.
- Nesting: No nested structure is generated beyond row-level objects; nested CSV data is not automatically inferred.
- Schema definition: There is no explicit schema configuration. Types are determined by pandas during parsing and serialization.
- Null handling: Null cells serialize to JSON null.
- Encoding: Output is UTF-8 encoded bytes.
- Practical example: Transform customer data into a JSON array for API payloads. Use the CSV to JSON endpoint and consume the returned JSON array directly.

**Section sources**
- [engine.py:80-120](file://backend/tools/documents/csv_convertor/engine.py#L80-L120)
- [csv_json.js:1-8](file://frontend/tools/documents/csv_convertor/csv_json.js#L1-L8)

#### XML Conversion
- Element naming: Generated by pandas XML serializer; default element names correspond to row and field conventions.
- Attribute mapping: Attributes are not explicitly mapped from CSV metadata; fields appear as elements.
- Namespace handling: No explicit namespace configuration in the engine.
- Validation rules: Output is produced by pandas without schema validation.
- Null handling: Nulls are represented according to pandas XML serialization.
- Practical example: Generate XML configuration files from tabular configuration data by converting CSV to XML and consuming it as structured config.

**Section sources**
- [engine.py:100-120](file://backend/tools/documents/csv_convertor/engine.py#L100-L120)
- [csv_xml.js:1-8](file://frontend/tools/documents/csv_convertor/csv_xml.js#L1-L8)

#### SQL Generation
- Table creation: Generates `CREATE TABLE IF NOT EXISTS` statements with quoted identifiers.
- INSERT operations: Generates one `INSERT INTO` statement per row.
- Data type mapping: Integer columns → INTEGER; float columns → REAL; others → TEXT.
- Primary key identification: No automatic primary key detection; users must modify the generated script if needed.
- Null handling: None and NaN become SQL NULL.
- Escaping: String values escape single quotes; identifiers escape double quotes.
- Practical example: Create database migration scripts from CSV imports by running the generated SQL against a target database.

```mermaid
flowchart TD
  Row["For each row"] --> BuildVals["Build value list"]
  BuildVals --> CheckNull{"v is None or NaN?"}
  CheckNull -->|Yes| NullVal["Append 'NULL'"]
  CheckNull -->|No| IsNumber{"Is numeric?"}
  IsNumber -->|Yes| NumVal["Append str(v)"]
  IsNumber -->|No| Escape["Escape quotes and wrap in ''"]
  NullVal --> Append["Append to INSERT VALUES"]
  NumVal --> Append
  Escape --> Append
  Append --> NextRow["Next row"]
```

**Diagram sources**
- [engine.py:120-190](file://backend/tools/documents/csv_convertor/engine.py#L120-L190)

**Section sources**
- [engine.py:120-190](file://backend/tools/documents/csv_convertor/engine.py#L120-L190)
- [csv_sql.js:1-8](file://frontend/tools/documents/csv_convertor/csv_sql.js#L1-L8)

#### HTML Output
- Table structure: Generated by pandas HTML serializer; includes header and body rows.
- Header formatting: Column names become table headers.
- Styling options: Border is enabled; no custom CSS injection in the engine.
- Null handling: Nulls are rendered according to pandas HTML serialization.
- Practical example: Build HTML tables for web reporting by converting CSV to HTML and embedding it in a report template.

**Section sources**
- [engine.py:90-110](file://backend/tools/documents/csv_convertor/engine.py#L90-L110)
- [csv_html.js:1-8](file://frontend/tools/documents/csv_convertor/csv_html.js#L1-L8)

#### Markdown Conversion
- Table syntax: Generated by pandas Markdown serializer.
- Alignment options: Alignment is controlled by pandas; there is no explicit alignment configuration in the engine.
- Readability enhancements: Tabulate dependency is required; if missing, a clear runtime error instructs installation.
- Null handling: Nulls are rendered according to pandas Markdown serialization.
- Practical example: Create Markdown documentation from data exports by converting CSV to Markdown and including it in documentation.

**Section sources**
- [engine.py:100-120](file://backend/tools/documents/csv_convertor/engine.py#L100-L120)
- [csv_md.js:1-8](file://frontend/tools/documents/csv_convertor/csv_md.js#L1-L8)

#### Excel Export
- Worksheet structure: Single worksheet created by pandas with index disabled.
- Formatting preservation: Basic formatting is not preserved; styles and formulas are not retained.
- Workbook organization: One workbook with one active sheet; no multi-sheet support in this converter.
- Null handling: Nulls are written as empty cells according to pandas Excel serialization.
- Practical example: Migrate CSV data to Excel workbooks with basic tabular content for quick review or further manual editing.

**Section sources**
- [engine.py:80-100](file://backend/tools/documents/csv_convertor/engine.py#L80-L100)
- [csv_xlsx.js:1-8](file://frontend/tools/documents/csv_convertor/csv_xlsx.js#L1-L8)

#### Text Conversion
- Delimiter customization: Not configurable in the engine; returns original CSV bytes.
- Quoting strategies: Not modified; preserves original quoting.
- Line ending handling: Preserves original line endings because raw bytes are returned.
- Practical example: Convert between different delimited text formats by preprocessing the CSV externally or post-processing the returned text.

**Section sources**
- [engine.py:110-120](file://backend/tools/documents/csv_convertor/engine.py#L110-L120)
- [csv_txt.js:1-8](file://frontend/tools/documents/csv_convertor/csv_txt.js#L1-L8)

## Dependency Analysis
High-level dependencies:
- Frontend depends on the backend REST endpoints and SSE progress stream.
- Backend router depends on FastAPI, job store, job executor, and engine.
- Engine depends on pandas for most conversions, openpyxl for Excel/PDF preparation, and LibreOffice for PDF export.

```mermaid
graph LR
  FE["Frontend csv_convertor.js"] --> API["FastAPI router.py"]
  API --> Jobs["jobs.py / job_executor.py"]
  API --> Engine["engine.py"]
  Engine --> Pandas["pandas"]
  Engine --> Openpyxl["openpyxl"]
  Engine --> LibreOffice["LibreOffice (external)"]
```

**Diagram sources**
- [router.py:1-60](file://backend/tools/documents/csv_convertor/router.py#L1-L60)
- [engine.py:1-60](file://backend/tools/documents/csv_convertor/engine.py#L1-L60)

**Section sources**
- [router.py:1-60](file://backend/tools/documents/csv_convertor/router.py#L1-L60)
- [engine.py:1-60](file://backend/tools/documents/csv_convertor/engine.py#L1-L60)

## Performance Considerations
- Memory usage: CSV bytes are read into memory and parsed into a pandas DataFrame. For very large datasets, consider chunked processing or external streaming parsers.
- Batch processing: Each request processes one CSV file; concurrency is handled by the job executor thread pool.
- PDF conversion overhead: LibreOffice subprocess invocation has startup and rendering costs; long-running jobs may exceed the configured timeout.
- Optimization opportunities:
  - Pre-validate CSV encoding and delimiters before conversion to avoid retries.
  - Stream large files to disk instead of holding full byte arrays in memory.
  - Cache common schema mappings for repeated conversions.
  - Limit column widths and fonts only when necessary to reduce openpyxl processing time.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

Common issues and resolutions:
- Unsupported target format: Ensure the target is one of json, xlsx, html, md, pdf, txt, xml, sql.
- Missing Markdown dependency: Install the tabulate package if Markdown export fails.
- LibreOffice not found: Install LibreOffice and ensure it is discoverable by the backend.
- LibreOffice timeout: Increase the timeout or simplify the dataset; wide tables with many rows increase rendering time.
- Corrupted or misformatted CSV: Verify delimiter consistency, quoting, and encoding; the engine falls back from UTF-8 to Latin-1 but cannot fix structural issues.
- Date/time parsing accuracy: pandas determines datetime parsing based on data content; specify date parsing options externally if needed.
- Null representation differences: JSON null vs. empty cells in Excel vs. NULL in SQL; validate downstream consumers accordingly.
- Identifier escaping in SQL: Avoid unescaped special characters in column names; the engine escapes double quotes in identifiers.

Operational checks:
- Confirm backend server is running and reachable from the frontend.
- Inspect SSE events for progress updates and error messages.
- Verify output filename normalization; the router appends the correct extension if omitted.

**Section sources**
- [engine.py:60-120](file://backend/tools/documents/csv_convertor/engine.py#L60-L120)
- [engine.py:201-341](file://backend/tools/documents/csv_convertor/engine.py#L201-L341)
- [router.py:60-120](file://backend/tools/documents/csv_convertor/router.py#L60-L120)
- [csv_convertor.js:201-364](file://frontend/tools/documents/csv_convertor/csv_convertor.js#L201-L364)

## Conclusion
The CSV converter provides a straightforward, backend-driven pipeline for transforming tabular data into widely used formats. JSON and XML produce structured records suitable for APIs and configuration systems. SQL generation supports basic schema creation and insertion. HTML and Markdown enable readable reporting and documentation. Excel output offers quick spreadsheet compatibility, while Text conversion preserves original CSV bytes. For robust production use, extend the engine with explicit schema definitions, advanced delimiter handling, richer formatting options, and streaming capabilities for large datasets.

[No sources needed since this section summarizes without analyzing specific files]