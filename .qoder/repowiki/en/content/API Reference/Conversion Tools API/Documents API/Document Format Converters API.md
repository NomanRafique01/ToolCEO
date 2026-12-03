# Document Format Converters API

<cite>
**Referenced Files in This Document**
- [backend/main.py](file://backend/main.py)
- [backend/jobs.py](file://backend/jobs.py)
- [backend/job_executor.py](file://backend/job_executor.py)
- [backend/tools/documents/docx_convertor/router.py](file://backend/tools/documents/docx_convertor/router.py)
- [backend/tools/documents/docx_convertor/engine.py](file://backend/tools/documents/docx_convertor/engine.py)
- [backend/tools/documents/xlsx_convertor/router.py](file://backend/tools/documents/xlsx_convertor/router.py)
- [backend/tools/documents/xlsx_convertor/engine.py](file://backend/tools/documents/xlsx_convertor/engine.py)
- [backend/tools/documents/pptx_convertor/router.py](file://backend/tools/documents/pptx_convertor/router.py)
- [backend/tools/documents/pptx_convertor/engine.py](file://backend/tools/documents/pptx_convertor/engine.py)
- [backend/tools/documents/txt_convertor/router.py](file://backend/tools/documents/txt_convertor/router.py)
- [backend/tools/documents/txt_convertor/engine.py](file://backend/tools/documents/txt_convertor/engine.py)
- [backend/tools/documents/odt_convertor/router.py](file://backend/tools/documents/odt_convertor/router.py)
- [backend/tools/documents/odt_convertor/engine.py](file://backend/tools/documents/odt_convertor/engine.py)
- [backend/tools/documents/csv_convertor/router.py](file://backend/tools/documents/csv_convertor/router.py)
- [backend/tools/documents/csv_convertor/engine.py](file://backend/tools/documents/csv_convertor/engine.py)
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
This document describes ToolCEO’s general document format conversion API for DOCX, XLSX, PPTX, TXT, ODT, and CSV converters. All six converter families share a unified asynchronous pattern:

- Clients send `POST` requests to `/api/{format}/{target}/convert`.
- Requests carry a multipart/form-data upload named `file`.
- An optional `output_filename` form field controls the downloaded filename.
- The server immediately returns HTTP 202 with a JSON body containing `job_id`.
- Clients poll progress through the shared job system and download results when the job reaches the done state.

The implementation does not expose a single endpoint such as `/api/documents/{format}_to_{target_format}`. Instead, each source format has its own FastAPI router under `/api/{format}/...`, and each supported target is registered as a separate route ending in `/convert`.

| Converter family | Base path | Supported targets | Typical backend engines |
|---|---|---|---|
| DOCX | `/api/docx/{target}/convert` | `pdf`, `html`, `odt`, `txt`, `epub`, `md` | LibreOffice, Pandoc, Windows Word COM |
| XLSX | `/api/xlsx/{target}/convert` | `pdf`, `csv`, `html`, `ods`, `txt`, `json` | LibreOffice, openpyxl, Python CSV/JSON tools |
| PPTX | `/api/pptx/{target}/convert` | `pdf`, `html`, `images`, `odp`, `txt`, `pptx` (repair) | LibreOffice, Pandoc, Pillow, ZIP image processing |
| TXT | `/api/txt/{target}/convert` | `pdf`, `docx`, `html`, `md`, `epub`, `odt`, `rtf` | LibreOffice, Pandoc |
| ODT | `/api/odt/{target}/convert` | `pdf`, `docx`, `html`, `rtf`, `txt`, `epub`, `md` | LibreOffice, Pandoc |
| CSV | `/api/csv/{target}/convert` | `json`, `xlsx`, `html`, `md`, `pdf`, `txt`, `xml`, `sql` | pandas, openpyxl, LibreOffice (PDF), SQL generator |

**Section sources**
- [backend/main.py:56-199](file://backend/main.py#L56-L199)
- [backend/tools/documents/docx_convertor/router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [backend/tools/documents/xlsx_convertor/router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [backend/tools/documents/pptx_convertor/router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [backend/tools/documents/txt_convertor/router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [backend/tools/documents/odt_convertor/router.py:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)
- [backend/tools/documents/csv_convertor/router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)

## Project Structure
The document conversion layer is organized by feature rather than by request pipeline stage. Each converter family owns:

- A router that registers FastAPI routes under `/api/{format}/...`.
- An engine that performs conversion using external tools or Python libraries.
- A shared job registry for asynchronous execution and progress tracking.
- A shared thread-pool executor for background work.

```mermaid
graph TB
    Client["Client Application"] --> Router["FastAPI Routers<br/>/api/docx /xlsx /pptx /txt /odt /csv"]
    Router --> JobStore["Job Registry<br/>jobs.py"]
    Router --> Executor["Thread Pool Executor<br/>job_executor.py"]
    Executor --> DocxEngine["DOCX Engine"]
    Executor --> XlsxEngine["XLSX Engine"]
    Executor --> PptxEngine["PPTX Engine"]
    Executor --> TxtEngine["TXT Engine"]
    Executor --> OdtEngine["ODT Engine"]
    Executor --> CsvEngine["CSV Engine"]
    DocxEngine --> LibreOffice["LibreOffice Headless"]
    DocxEngine --> Pandoc["Pandoc"]
    XlsxEngine --> LibreOffice
    XlsxEngine --> Openpyxl["openpyxl / Python"]
    PptxEngine --> LibreOffice
    PptxEngine --> Pandoc
    PptxEngine --> Pillow["Pillow"]
    TxtEngine --> LibreOffice
    TxtEngine --> Pandoc
    OdtEngine --> LibreOffice
    OdtEngine --> Pandoc
    CsvEngine --> Pandas["pandas / openpyxl"]
    CsvEngine --> LibreOffice
```

**Diagram sources**
- [backend/main.py:56-199](file://backend/main.py#L56-L199)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/tools/documents/docx_convertor/engine.py:1-200](file://backend/tools/documents/docx_convertor/engine.py#L1-L200)
- [backend/tools/documents/xlsx_convertor/engine.py:1-200](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L200)
- [backend/tools/documents/pptx_convertor/engine.py:1-200](file://backend/tools/documents/pptx_convertor/engine.py#L1-L200)
- [backend/tools/documents/txt_convertor/engine.py:1-200](file://backend/tools/documents/txt_convertor/engine.py#L1-L200)
- [backend/tools/documents/odt_convertor/engine.py:1-200](file://backend/tools/documents/odt_convertor/engine.py#L1-L200)
- [backend/tools/documents/csv_convertor/engine.py:1-200](file://backend/tools/documents/csv_convertor/engine.py#L1-L200)

**Section sources**
- [backend/main.py:56-199](file://backend/main.py#L56-L199)

## Core Components
The document conversion API relies on four shared runtime components.

### Unified Request Pattern
Every converter router follows the same request contract:

| Field | Type | Required | Description |
|---|---|---:|---|
| `file` | `UploadFile` | Yes | Source document uploaded as multipart form data |
| `output_filename` | Optional string | No | Desired output filename; if missing, the server derives one from the input stem and target extension |

All documented converters return HTTP 202 immediately after accepting the file and scheduling the job. They do not block until conversion finishes.

### Shared Job System
Jobs are tracked in an in-memory registry:

- State transitions: `pending` → `running` → `done` or `error`.
- Progress values range from 0 to 100.
- Successful jobs store result bytes, suggested filename, and media type.
- Failed jobs store an error message.
- A background monitor increments visible progress for long native operations so clients rarely see frozen progress.

### Thread-Pool Executor
Long-running conversions run in a `ThreadPoolExecutor`:

- Worker count defaults to between 4 and 8 based on CPU count.
- The environment variable `TOOLCEO_MAX_PARALLEL_JOBS` can override concurrency.
- Workers execute engine functions outside the event loop to avoid blocking async I/O during heavy CPU or subprocess work.

### Conversion Engines
Each engine exposes:

- A public conversion function taking input bytes, target format, and an optional job ID.
- A `get_{format}_info` helper returning basic metadata such as file size.
- Target dispatch tables indicating whether LibreOffice, Pandoc, or Python libraries perform the conversion.
- Media-type mappings used by routers for response content negotiation.

**Section sources**
- [backend/tools/documents/docx_convertor/router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [backend/tools/documents/xlsx_convertor/router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [backend/tools/documents/pptx_convertor/router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [backend/tools/documents/txt_convertor/router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [backend/tools/documents/odt_convertor/router.py:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)
- [backend/tools/documents/csv_convertor/router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Architecture Overview
The end-to-end flow for any document conversion is consistent across formats.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Router as "Format Router"
    participant Store as "Job Registry"
    participant Pool as "Thread Pool Executor"
    participant Engine as "Conversion Engine"
    participant External as "LibreOffice / Pandoc / Libraries"

    Client->>Router: "POST /api/{format}/{target}/convert<br/>multipart file + output_filename"
    Router->>Store: "create_job()"
    Router->>Pool: "submit(_run_job)"
    Router-->>Client: "HTTP 202 { job_id }"
    Pool->>Engine: "convert_{format}(data, target, job_id)"
    Engine->>External: "Run conversion"
    External-->>Engine: "Converted bytes"
    Engine-->>Pool: "Return result"
    Pool->>Store: "set_done(result, filename, media_type)"
    Note over Client,Store: "Client polls progress and downloads when done"
```

**Diagram sources**
- [backend/tools/documents/docx_convertor/router.py:76-165](file://backend/tools/documents/docx_convertor/router.py#L76-L165)
- [backend/jobs.py:74-180](file://backend/jobs.py#L74-L180)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Detailed Component Analysis

### DOCX Converter Family
DOCX supports six targets: PDF, HTML, ODT, plain text, EPUB, and Markdown.

#### Endpoints
| Endpoint | Summary | Target format identifier | Output extension |
|---|---|---:|---|
| `POST /api/docx/pdf/convert` | DOCX to PDF | `pdf` | `.pdf` |
| `POST /api/docx/html/convert` | DOCX to HTML | `html` | `.html` |
| `POST /api/docx/odt/convert` | DOCX to ODT | `odt` | `.odt` |
| `POST /api/docx/txt/convert` | DOCX to plain text | `txt` | `.txt` |
| `POST /api/docx/epub/convert` | DOCX to EPUB | `epub` | `.epub` |
| `POST /api/docx/md/convert` | DOCX to Markdown | `md` | `.md` |

#### Request Schema
| Field | Type | Required | Notes |
|---|---|---:|---|
| `file` | `UploadFile` | Yes | DOCX or legacy DOC bytes |
| `output_filename` | String | No | If omitted, uses input stem plus target extension |

#### Response Schema
| Status | Body | Meaning |
|---|---|---|
| 202 | `{ "job_id": "<uuid>" }` | Job accepted and queued |

#### Processing Logic
```mermaid
flowchart TD
    Start(["DOCX convert request"]) --> ReadFile["Read uploaded bytes"]
    ReadFile --> DetermineStem["Derive output stem and extension"]
    DetermineStem --> CreateJob["Create in-memory job"]
    CreateJob --> QueueJob["Submit worker to thread pool"]
    QueueJob --> Return202["Return 202 with job_id"]
    Return202 --> RunWorker["Worker calls convert_docx"]
    RunWorker --> ChooseEngine{"Target uses LibreOffice or Pandoc?"}
    ChooseEngine -->|LibreOffice| LibreOffice["soffice headless conversion"]
    ChooseEngine -->|Pandoc| Pandoc["pandoc conversion"]
    LibreOffice --> ReportDone["Set job done with result bytes"]
    Pandoc --> ReportDone
    ReportDone --> Download["Client downloads converted file"]
```

**Diagram sources**
- [backend/tools/documents/docx_convertor/router.py:76-165](file://backend/tools/documents/docx_convertor/router.py#L76-L165)
- [backend/tools/documents/docx_convertor/engine.py:1-200](file://backend/tools/documents/docx_convertor/engine.py#L1-L200)

#### Implementation Notes
- LibreOffice handles PDF, HTML, and ODT.
- Pandoc handles plain text, EPUB, and Markdown.
- On Windows, the DOCX engine may attempt Microsoft Word COM automation for PDF conversion to preserve fonts and layout fidelity.
- There is no current per-target configuration parameter such as sheet names or encoding options in the DOCX router.

**Section sources**
- [backend/tools/documents/docx_convertor/router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [backend/tools/documents/docx_convertor/engine.py:1-200](file://backend/tools/documents/docx_convertor/engine.py#L1-L200)

### XLSX Converter Family
XLSX supports Excel-native spreadsheets, CSV, JSON, HTML, ODS, PDF, and plain text.

#### Endpoints
| Endpoint | Summary | Target format identifier | Output behavior |
|---|---|---:|---|
| `POST /api/xlsx/pdf/convert` | XLSX to PDF | `pdf` | Single PDF |
| `POST /api/xlsx/csv/convert` | XLSX to CSV | `csv` | Single CSV or ZIP of per-sheet CSVs |
| `POST /api/xlsx/html/convert` | XLSX to HTML | `html` | Single HTML document |
| `POST /api/xlsx/ods/convert` | XLSX to ODS | `ods` | Single ODS spreadsheet |
| `POST /api/xlsx/json/convert` | XLSX to JSON | `json` | JSON array of objects per sheet |
| `POST /api/xlsx/txt/convert` | XLSX to plain text | `txt` | Plain text export |

#### Request Schema
| Field | Type | Required | Notes |
|---|---|---:|---|
| `file` | `UploadFile` | Yes | XLSX workbook |
| `output_filename` | String | No | For CSV, trailing `.csv` is stripped before internal processing |

#### Response Schema
| Status | Body | Meaning |
|---|---|---|
| 202 | `{ "job_id": "<uuid>" }` | Job accepted and queued |

#### Special Behavior: Multi-Sheet CSV Export
The CSV route uses a dedicated job runner because multi-sheet workbooks must be packaged as a ZIP archive. The engine determines whether to return a single CSV or a ZIP based on the number of sheets.

```mermaid
flowchart TD
    Start(["XLSX to CSV request"]) --> ReadWorkbook["Read XLSX workbook"]
    ReadWorkbook --> CountSheets["Count worksheets"]
    CountSheets --> OneSheet{"Single sheet?"}
    OneSheet -->|Yes| WriteCsv["Write single CSV file"]
    OneSheet -->|No| ZipCsv["Write one CSV per worksheet into ZIP"]
    WriteCsv --> SetDone["Set job done with CSV media type"]
    ZipCsv --> SetZipDone["Set job done with application/zip media type"]
```

**Diagram sources**
- [backend/tools/documents/xlsx_convertor/router.py:116-203](file://backend/tools/documents/xlsx_convertor/router.py#L116-L203)
- [backend/tools/documents/xlsx_convertor/engine.py:1-200](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L200)

#### Implementation Notes
- LibreOffice handles PDF, HTML, ODS, and TXT exports.
- Python-based logic handles JSON and CSV exports.
- There is no current explicit `sheet_name` parameter in the XLSX router. Sheet selection logic is handled inside the engine, but the documented request schema only includes `file` and `output_filename`.

**Section sources**
- [backend/tools/documents/xlsx_convertor/router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [backend/tools/documents/xlsx_convertor/engine.py:1-200](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L200)

### PPTX Converter Family
PPTX supports PDF, HTML, slide images, ODP, plain text, and repair/compression.

#### Endpoints
| Endpoint | Summary | Target format identifier | Output behavior |
|---|---|---:|---|
| `POST /api/pptx/pdf/convert` | PPTX to PDF | `pdf` | Single PDF |
| `POST /api/pptx/html/convert` | PPTX to HTML | `html` | Single HTML document |
| `POST /api/pptx/images/convert` | PPTX to images | `images` | ZIP of PNG slides |
| `POST /api/pptx/odp/convert` | PPTX to ODP | `odp` | OpenDocument presentation |
| `POST /api/pptx/txt/convert` | PPTX to plain text | `txt` | Text extraction |
| `POST /api/pptx/repair/convert` | Repair or compress PPTX | `pptx` | Re-saved PPTX |

#### Request Schema
| Field | Type | Required | Notes |
|---|---|---:|---|
| `file` | `UploadFile` | Yes | PPTX presentation |
| `output_filename` | String | No | Image outputs append `_images` unless already present |

#### Response Schema
| Status | Body | Meaning |
|---|---|---|
| 202 | `{ "job_id": "<uuid>" }` | Job accepted and queued |

#### Processing Logic
```mermaid
flowchart TD
    Start(["PPTX convert request"]) --> ReadFile["Read uploaded bytes"]
    ReadFile --> BuildFilename["Build target filename"]
    BuildFilename --> QueueJob["Queue conversion job"]
    QueueJob --> Dispatch{"Target type"}
    Dispatch -->|pdf, html, odp, pptx| LibreOffice["LibreOffice headless"]
    Dispatch -->|images| PdfThenImages["Convert to PDF then rasterize to images"]
    Dispatch -->|txt| Pandoc["Pandoc text extraction"]
    LibreOffice --> Done["Set job done"]
    PdfThenImages --> Done
    Pandoc --> Done
```

**Diagram sources**
- [backend/tools/documents/pptx_convertor/router.py:76-171](file://backend/tools/documents/pptx_convertor/router.py#L76-L171)
- [backend/tools/documents/pptx_convertor/engine.py:1-200](file://backend/tools/documents/pptx_convertor/engine.py#L1-L200)

#### Implementation Notes
- Images export produces a ZIP bundle.
- The repair target opens and re-saves the presentation through LibreOffice, optionally recompressing embedded raster images.
- There are no current presentation-specific configuration parameters such as slide ranges or image resolution in the router.

**Section sources**
- [backend/tools/documents/pptx_convertor/router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [backend/tools/documents/pptx_convertor/engine.py:1-200](file://backend/tools/documents/pptx_convertor/engine.py#L1-L200)

### TXT Converter Family
TXT supports conversion to PDF, DOCX, HTML, Markdown, EPUB, ODT, and RTF.

#### Endpoints
| Endpoint | Summary | Target format identifier |
|---|---|---:|
| `POST /api/txt/pdf/convert` | TXT to PDF | `pdf` |
| `POST /api/txt/docx/convert` | TXT to DOCX | `docx` |
| `POST /api/txt/html/convert` | TXT to HTML | `html` |
| `POST /api/txt/md/convert` | TXT to Markdown | `md` |
| `POST /api/txt/epub/convert` | TXT to EPUB | `epub` |
| `POST /api/txt/odt/convert` | TXT to ODT | `odt` |
| `POST /api/txt/rtf/convert` | TXT to RTF | `rtf` |

#### Request Schema
| Field | Type | Required | Notes |
|---|---|---:|---|
| `file` | `UploadFile` | Yes | Plain text document |
| `output_filename` | String | No | Filename derivation uses input stem |

#### Response Schema
| Status | Body | Meaning |
|---|---|---|
| 202 | `{ "job_id": "<uuid>" }` | Job accepted and queued |

#### Implementation Notes
- PDF export uses LibreOffice.
- Structured formats like DOCX, HTML, Markdown, EPUB, ODT, and RTF use Pandoc.
- There is no current encoding selector in the TXT router; the engine reads raw bytes and delegates to external tools.

**Section sources**
- [backend/tools/documents/txt_convertor/router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [backend/tools/documents/txt_convertor/engine.py:1-200](file://backend/tools/documents/txt_convertor/engine.py#L1-L200)

### ODT Converter Family
ODT supports conversion to PDF, DOCX, HTML, RTF, plain text, EPUB, and Markdown.

#### Endpoints
| Endpoint | Summary | Target format identifier |
|---|---|---:|
| `POST /api/odt/pdf/convert` | ODT to PDF | `pdf` |
| `POST /api/odt/docx/convert` | ODT to DOCX | `docx` |
| `POST /api/odt/html/convert` | ODT to HTML | `html` |
| `POST /api/odt/rtf/convert` | ODT to RTF | `rtf` |
| `POST /api/odt/txt/convert` | ODT to plain text | `txt` |
| `POST /api/odt/epub/convert` | ODT to EPUB | `epub` |
| `POST /api/odt/md/convert` | ODT to Markdown | `md` |

#### Request Schema
| Field | Type | Required | Notes |
|---|---|---:|---|
| `file` | `UploadFile` | Yes | ODT document |
| `output_filename` | String | No | Filename derivation uses input stem |

#### Response Schema
| Status | Body | Meaning |
|---|---|---|
| 202 | `{ "job_id": "<uuid>" }` | Job accepted and queued |

#### Implementation Notes
- LibreOffice handles PDF, DOCX, HTML, and RTF.
- Pandoc handles plain text, EPUB, and Markdown.
- There are no OpenDocument-specific configuration parameters exposed by the router.

**Section sources**
- [backend/tools/documents/odt_convertor/router.py:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)
- [backend/tools/documents/odt_convertor/engine.py:1-200](file://backend/tools/documents/odt_convertor/engine.py#L1-L200)

### CSV Converter Family
CSV is the most structured converter family, supporting JSON, XLSX, HTML, Markdown, PDF, plain text, XML, and SQL.

#### Endpoints
| Endpoint | Summary | Target format identifier | Backend approach |
|---|---|---:|---|
| `POST /api/csv/json/convert` | CSV to JSON | `json` | pandas records |
| `POST /api/csv/xlsx/convert` | CSV to XLSX | `xlsx` | pandas + openpyxl |
| `POST /api/csv/html/convert` | CSV to HTML table | `html` | pandas HTML export |
| `POST /api/csv/md/convert` | CSV to Markdown table | `md` | pandas + tabulate |
| `POST /api/csv/pdf/convert` | CSV to PDF | `pdf` | XLSX intermediate + LibreOffice |
| `POST /api/csv/txt/convert` | CSV to TXT | `txt` | direct copy of CSV content |
| `POST /api/csv/xml/convert` | CSV to XML | `xml` | pandas XML export |
| `POST /api/csv/sql/convert` | CSV to SQL | `sql` | CREATE TABLE + INSERT statements |

#### Request Schema
| Field | Type | Required | Notes |
|---|---|---:|---|
| `file` | `UploadFile` | Yes | CSV file |
| `output_filename` | String | No | Used as base name; SQL generation also receives the stem as the table name |

#### Response Schema
| Status | Body | Meaning |
|---|---|---|
| 202 | `{ "job_id": "<uuid>" }` | Job accepted and queued |

#### SQL Generation Details
For SQL output, the engine generates:

- A `CREATE TABLE IF NOT EXISTS` statement.
- Column definitions inferred from pandas dtypes: integer columns become `INTEGER`, floating-point columns become `REAL`, and other types become `TEXT`.
- `INSERT INTO` rows with safe quoting and escaping.
- `NULL` handling for missing values and NaN floats.

```mermaid
flowchart TD
    Start(["CSV to SQL request"]) --> ReadCsv["Parse CSV into DataFrame"]
    ReadCsv --> InferTypes["Infer column types"]
    InferTypes --> CreateTable["Generate CREATE TABLE statement"]
    CreateTable --> IterateRows["Iterate DataFrame rows"]
    IterateRows --> EscapeValues["Escape and quote values"]
    EscapeValues --> InsertStatements["Generate INSERT statements"]
    InsertStatements --> Encode["Encode SQL as UTF-8 bytes"]
```

**Diagram sources**
- [backend/tools/documents/csv_convertor/engine.py:1-200](file://backend/tools/documents/csv_convertor/engine.py#L1-L200)

**Section sources**
- [backend/tools/documents/csv_convertor/router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)
- [backend/tools/documents/csv_convertor/engine.py:1-200](file://backend/tools/documents/csv_convertor/engine.py#L1-L200)

## Dependency Analysis
The converters depend on layered abstractions rather than monolithic routing logic.

```mermaid
graph LR
    Main["main.py<br/>FastAPI app"] --> DocxRouter["docx router"]
    Main --> XlsxRouter["xlsx router"]
    Main --> PptxRouter["pptx router"]
    Main --> TxtRouter["txt router"]
    Main --> OdtRouter["odt router"]
    Main --> CsvRouter["csv router"]
    DocxRouter --> DocxEngine["docx engine"]
    XlsxRouter --> XlsxEngine["xlsx engine"]
    PptxRouter --> PptxEngine["pptx engine"]
    TxtRouter --> TxtEngine["txt engine"]
    OdtRouter --> OdtEngine["odt engine"]
    CsvRouter --> CsvEngine["csv engine"]
    AllRouters["All routers"] --> Jobs["jobs.py"]
    AllRouters --> Executor["job_executor.py"]
```

**Diagram sources**
- [backend/main.py:56-199](file://backend/main.py#L56-L199)
- [backend/tools/documents/docx_convertor/router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [backend/tools/documents/xlsx_convertor/router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [backend/tools/documents/pptx_convertor/router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [backend/tools/documents/txt_convertor/router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [backend/tools/documents/odt_convertor/router.py:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)
- [backend/tools/documents/csv_convertor/router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

### Coupling and Cohesion
- **High cohesion**: Each converter family owns its router and engine, making it easy to extend a single format without affecting others.
- **Low coupling**: Routers depend only on shared utilities (`jobs`, `job_executor`) and their own engine.
- **Shared state**: The in-memory job registry is process-scoped. Restarting the backend resets all jobs.
- **External tool dependency**: LibreOffice and Pandoc are required for many conversions. Missing tools produce runtime errors rather than graceful fallbacks in most cases.

**Section sources**
- [backend/main.py:56-199](file://backend/main.py#L56-L199)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

## Performance Considerations
- **Asynchronous acceptance**: All converters return 202 immediately, allowing high request throughput while heavy work runs in background threads.
- **Background progress**: A daemon thread gently advances job progress for long native operations so UIs do not appear frozen.
- **Concurrency control**: `TOOLCEO_MAX_PARALLEL_JOBS` caps concurrent workers. The default balances CPU-bound and I/O-bound workloads.
- **Large Office documents**: LibreOffice subprocesses have a timeout of 300 seconds. Very large DOCX, XLSX, or PPTX files may time out or consume significant memory.
- **ZIP outputs**: PPTX image exports and multi-sheet XLSX CSV exports create ZIP archives, increasing temporary disk usage.
- **CSV parsing**: CSV conversions load data into pandas DataFrames. Large CSVs should be expected to increase memory proportional to dataset size.
- **Batch processing**: Because jobs are sequential within the worker pool, batch jobs are processed concurrently up to the configured worker limit, not strictly in submission order.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Error Patterns

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Job ends with an error mentioning installation instructions | Required external tool is missing | Install LibreOffice or Pandoc depending on the target format |
| Job times out after several minutes | Large document or slow native conversion | Reduce document size, split large files, or increase client-side polling timeout |
| CSV to Markdown fails with a package import error | `tabulate` is not installed | Install the missing Python dependency |
| XLSX to CSV returns unexpected filename | Multi-sheet CSV packaging changes output naming | Inspect returned `filename` and `media_type` from the completed job |
| PPTX images endpoint returns a ZIP | Expected behavior for slide-image export | Treat the response as a ZIP archive |
| Job never completes | Worker pool exhausted or process crashed | Check `TOOLCEO_MAX_PARALLEL_JOBS`, process logs, and available memory |

### Job Lifecycle Errors
- Validation or unsupported-format errors raised by engines are stored in the job error field.
- Unhandled exceptions are wrapped as conversion errors.
- Cancelled jobs transition to an error state with a cancellation message.

### Debugging Recommendations
1. Submit the conversion request and capture the returned `job_id`.
2. Poll the job status until it reaches `done` or `error`.
3. Inspect the job’s `filename`, `media_type`, and `error` fields.
4. For LibreOffice failures, check stderr/stdout captured by the engine.
5. For CSV or XLSX issues, inspect whether the problem is input parsing or downstream library availability.

**Section sources**
- [backend/jobs.py:74-200](file://backend/jobs.py#L74-L200)
- [backend/tools/documents/xlsx_convertor/router.py:88-114](file://backend/tools/documents/xlsx_convertor/router.py#L88-L114)
- [backend/tools/documents/csv_convertor/engine.py:120-200](file://backend/tools/documents/csv_convertor/engine.py#L120-L200)

## Conclusion
ToolCEO’s document conversion API uses a consistent, asynchronous design across DOCX, XLSX, PPTX, TXT, ODT, and CSV converters. Clients interact with format-specific routers under `/api/{format}/{target}/convert`, upload a single `file`, optionally supply `output_filename`, and receive an immediate `job_id`. The backend schedules work in a bounded thread pool, tracks progress in an in-memory job registry, and uses LibreOffice, Pandoc, or Python libraries depending on the target format.

Although the documentation objective mentions a unified `/api/documents/{format}_to_{target_format}` pattern, the actual implementation uses per-format routers. Future extensions should follow the existing router-engine separation, keep request schemas simple, and clearly document any new format-specific options such as sheet names, encodings, or layout settings.

[No sources needed since this section summarizes without analyzing specific files]