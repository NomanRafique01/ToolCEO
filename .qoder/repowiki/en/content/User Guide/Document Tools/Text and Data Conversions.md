# Text and Data Conversions

<cite>
**Referenced Files in This Document**
- [engine.py](file://backend/tools/documents/csv_convertor/engine.py)
- [router.py](file://backend/tools/documents/csv_convertor/router.py)
- [csv_convertor.js](file://frontend/tools/documents/csv_convertor/csv_convertor.js)
- [csv_json.js](file://frontend/tools/documents/csv_convertor/csv_json.js)
- [csv_html.js](file://frontend/tools/documents/csv_convertor/csv_html.js)
- [sql.js](file://frontend/tools/documents/csv_convertor/sql.js)
- [csv_xlsx.js](file://frontend/tools/documents/csv_convertor/csv_xlsx.js)
- [csv_xml.js](file://frontend/tools/documents/csv_convertor/csv_xml.js)
- [csv_md.js](file://frontend/tools/documents/csv_convertor/csv_md.js)
- [csv_txt.js](file://frontend/tools/documents/csv_convertor/csv_txt.js)
- [csv_pdf.js](file://frontend/tools/documents/csv_convertor/csv_pdf.js)
- [engine.py](file://backend/tools/documents/txt_convertor/engine.py)
- [router.py](file://backend/tools/documents/txt_convertor/router.py)
- [txt_convertor.js](file://frontend/tools/documents/txt_convertor/txt_convertor.js)
- [images_pdf.js](file://frontend/tools/documents/pdf_convertor/images_pdf/images_pdf.js)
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
This document explains the text and data conversion system focused on CSV and TXT formats. It covers how CSV files are converted into structured web, database, spreadsheet, markup, and portable formats, and how plain text documents are converted into word-processing, e-book, web, markup, and rich-text outputs. It also documents backend routing, asynchronous job execution, progress reporting, error handling, encoding behavior, external tool integration, and practical workflows for real-world data transformation tasks.

CSV-to-PDF uses LibreOffice as an external converter through an intermediate Excel workbook, while TXT-to-PDF uses LibreOffice headless directly on a text input. For image-based PDF generation, the separate Images-to-PDF frontend communicates with the backend under the Images-to-PDF router rather than the older TXT-to-PDF endpoint.

## Project Structure
The conversion features are split across three layers:

- Frontend tools: lightweight JavaScript modules that render file pickers, settings panels, progress indicators, and download buttons. Each concrete tool is a thin wrapper around a shared converter base.
- Backend routers: FastAPI endpoints that accept uploads, validate targets, construct output filenames, create background jobs, and return immediate acceptance responses.
- Backend engines: Python modules implementing actual conversions using pandas, LibreOffice, or Pandoc, with progress callbacks and subprocess error handling.

```mermaid
graph TB
    subgraph "Frontend"
        F_CSV_BASE["CSV Base UI<br/>csv_convertor.js"]
        F_TXT_BASE["TXT Base UI<br/>txt_convertor.js"]
        F_IMAGES_PDF["Images → PDF UI<br/>images_pdf.js"]
        F_CSV_JSON["CSV JSON Wrapper<br/>csv_json.js"]
        F_CSV_HTML["CSV HTML Wrapper<br/>csv_html.js"]
        F_CSV_SQL["CSV SQL Wrapper<br/>sql.js"]
        F_CSV_XLSX["CSV XLSX Wrapper<br/>csv_xlsx.js"]
        F_CSV_XML["CSV XML Wrapper<br/>csv_xml.js"]
        F_CSV_MD["CSV Markdown Wrapper<br/>csv_md.js"]
        F_CSV_TXT["CSV TXT Wrapper<br/>csv_txt.js"]
        F_CSV_PDF["CSV PDF Wrapper<br/>csv_pdf.js"]
    end

    subgraph "Backend API"
        R_CSV["CSV Router<br/>/api/csv/*"]
        R_TXT["TXT Router<br/>/api/txt/*"]
        R_IMAGES_PDF["Images-to-PDF Router<br/>/api/images/pdf/*"]
    end

    subgraph "Conversion Engines"
        E_CSV["CSV Engine<br/>pandas / LibreOffice"]
        E_TXT["TXT Engine<br/>LibreOffice / Pandoc"]
        E_IMAGES_PDF["Images-to-PDF Engine"]
    end

    F_CSV_JSON --> F_CSV_BASE
    F_CSV_HTML --> F_CSV_BASE
    F_CSV_SQL --> F_CSV_BASE
    F_CSV_XLSX --> F_CSV_BASE
    F_CSV_XML --> F_CSV_BASE
    F_CSV_MD --> F_CSV_BASE
    F_CSV_TXT --> F_CSV_BASE
    F_CSV_PDF --> F_CSV_BASE

    F_CSV_BASE --> R_CSV
    F_TXT_BASE --> R_TXT
    F_IMAGES_PDF --> R_IMAGES_PDF

    R_CSV --> E_CSV
    R_TXT --> E_TXT
    R_IMAGES_PDF --> E_IMAGES_PDF
```

**Diagram sources**
- [csv_convertor.js:1-200](file://frontend/tools/documents/csv_convertor/csv_convertor.js#L1-L200)
- [txt_convertor.js:1-200](file://frontend/tools/documents/txt_convertor/txt_convertor.js#L1-L200)
- [images_pdf.js:1-120](file://frontend/tools/documents/pdf_convertor/images_pdf/images_pdf.js#L1-L120)
- [router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)
- [router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [router.py:1-100](file://backend/tools/documents/pdf_convertor/images_pdf/router.py#L1-L100)
- [engine.py:1-341](file://backend/tools/documents/csv_convertor/engine.py#L1-L341)
- [engine.py:1-272](file://backend/tools/documents/txt_convertor/engine.py#L1-L272)

**Section sources**
- [csv_convertor.js:1-200](file://frontend/tools/documents/csv_convertor/csv_convertor.js#L1-L200)
- [txt_convertor.js:1-200](file://frontend/tools/documents/txt_convertor/txt_convertor.js#L1-L200)
- [images_pdf.js:1-120](file://frontend/tools/documents/pdf_convertor/images_pdf/images_pdf.js#L1-L120)
- [router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)
- [router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [router.py:1-100](file://backend/tools/documents/pdf_convertor/images_pdf/router.py#L1-L100)
- [engine.py:1-341](file://backend/tools/documents/csv_convertor/engine.py#L1-L341)
- [engine.py:1-272](file://backend/tools/documents/txt_convertor/engine.py#L1-L272)

## Core Components
The system has two major converters plus an image-based PDF generator:

- CSV converter: Parses CSV bytes into a pandas DataFrame and converts to JSON, Excel spreadsheets, HTML tables, Markdown tables, plain text, XML, SQL statements, and PDFs.
- TXT converter: Treats input as plain text and converts to PDF, DOCX, HTML, Markdown, EPUB, ODT, and RTF through LibreOffice or Pandoc.
- Images-to-PDF frontend: A specialized image-processing tool that queues images and sends requests through the Images-to-PDF router rather than the TXT-to-PDF endpoint.

Key responsibilities:
- Frontend modules manage user interaction, target selection, optional output filename configuration, and asynchronous job polling.
- Backend routers expose REST endpoints under `/api/csv/{target}/convert`, `/api/txt/{target}/convert`, and `/api/images/pdf/convert`.
- Engines implement format-specific logic and coordinate external tools when needed.

**Section sources**
- [engine.py:1-120](file://backend/tools/documents/csv_convertor/engine.py#L1-L120)
- [engine.py:1-200](file://backend/tools/documents/txt_convertor/engine.py#L1-L200)
- [images_pdf.js:1-120](file://frontend/tools/documents/pdf_convertor/images_pdf/images_pdf.js#L1-L120)
- [router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)
- [router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [router.py:1-100](file://backend/tools/documents/pdf_convertor/images_pdf/router.py#L1-L100)

## Architecture Overview
Both converters follow an asynchronous job pattern:

1. The frontend sends a multipart upload to the appropriate endpoint.
2. The router reads the file, determines the output extension, creates a job, and returns `202 Accepted` with a job identifier.
3. A background executor runs the engine conversion.
4. The engine updates job progress via percentage callbacks.
5. On success, the job stores the result bytes, filename, and MIME type; on failure, it stores an error message.
6. The frontend polls progress and eventually downloads the generated file.

```mermaid
sequenceDiagram
    participant User as "User"
    participant Frontend as "Frontend Tool"
    participant Router as "FastAPI Router"
    participant JobStore as "Job Store"
    participant Executor as "Background Executor"
    participant Engine as "Conversion Engine"
    participant External as "External Tool"

    User->>Frontend: Select CSV/TXT file
    Frontend->>Router: POST /api/{type}/{target}/convert
    Router->>JobStore: create_job()
    Router-->>Frontend: 202 {job_id}
    Router->>Executor: submit(_run_job)
    Executor->>Engine: convert_csv()/convert_txt()
    Engine->>Engine: _report(job_id, percent)
    alt Target needs external tool
        Engine->>External: LibreOffice or Pandoc
        External-->>Engine: Output file
    else Pure in-process conversion
        Engine-->>Executor: Result bytes
    end
    Engine->>JobStore: set_done(result, filename, mime)
    Frontend->>JobStore: Poll progress
    Frontend->>Router: Download result
    Router-->>User: Converted file
```

**Diagram sources**
- [router.py:80-190](file://backend/tools/documents/csv_convertor/router.py#L80-L190)
- [router.py:60-177](file://backend/tools/documents/txt_convertor/router.py#L60-L177)
- [engine.py:100-341](file://backend/tools/documents/csv_convertor/engine.py#L100-L341)
- [engine.py:120-272](file://backend/tools/documents/txt_convertor/engine.py#L120-L272)

## Detailed Component Analysis

### CSV Converter
The CSV converter supports eight output formats. Most conversions use pandas directly; PDF uses a two-step process through an Excel intermediate and LibreOffice.

#### Supported Outputs
| Target | Backend Route | Engine Behavior | Output Type |
|---|---|---|---|
| JSON | `/api/csv/json/convert` | pandas records JSON | JSON text |
| XLSX | `/api/csv/xlsx/convert` | pandas Excel writer | Spreadsheet |
| HTML | `/api/csv/html/convert` | pandas HTML table | Web page fragment |
| Markdown | `/api/csv/md/convert` | pandas Markdown export | Markdown table |
| PDF | `/api/csv/pdf/convert` | pandas → Excel → LibreOffice PDF | PDF document |
| TXT | `/api/csv/txt/convert` | Writes original CSV bytes | Plain text |
| XML | `/api/csv/xml/convert` | pandas XML serialization | XML document |
| SQL | `/api/csv/sql/convert` | Generates CREATE TABLE and INSERT statements | SQL script |

#### CSV Input Parsing and Encoding
- CSV bytes are parsed by pandas.
- UTF-8 decoding is attempted first.
- If UTF-8 fails, parsing falls back to Latin-1.
- There is no explicit delimiter detection option exposed to the router or frontend; pandas default CSV parsing is used.
- Header row processing follows pandas conventions: the first row becomes column names unless otherwise configured by pandas defaults.
- Data type inference is delegated to pandas, which assigns integer, float, or string types based on column values.

```mermaid
flowchart TD
    Start(["CSV Bytes"]) --> TryUTF8["Try UTF-8 parse"]
    TryUTF8 --> ParseOK{"Parse OK?"}
    ParseOK -->|Yes| DataFrame["pandas DataFrame"]
    ParseOK -->|No| FallbackLatin1["Fallback to Latin-1 parse"]
    FallbackLatin1 --> DataFrame
    DataFrame --> Dispatch{"Target Format?"}
    Dispatch -->|JSON| ToJSON["to_json(records)"]
    Dispatch -->|HTML| ToHTML["to_html(table)"]
    Dispatch -->|XML| ToXML["to_xml()"]
    Dispatch -->|MD| ToMD["to_markdown()"]
    Dispatch -->|XLSX| ToXLSX["to_excel()"]
    Dispatch -->|TXT| ReturnCSV["Return original CSV bytes"]
    Dispatch -->|SQL| GenerateSQL["CREATE TABLE + INSERT"]
    Dispatch -->|PDF| TwoStepPDF["Excel tuning + LibreOffice PDF"]
```

**Diagram sources**
- [engine.py:60-120](file://backend/tools/documents/csv_convertor/engine.py#L60-L120)
- [engine.py:120-200](file://backend/tools/documents/csv_convertor/engine.py#L120-L200)
- [engine.py:201-341](file://backend/tools/documents/csv_convertor/engine.py#L201-L341)

#### JSON Conversion
- Converts rows into a JSON array of records.
- Uses indentation for readability.
- Encodes output as UTF-8 bytes.

#### HTML Conversion
- Produces an HTML table from the DataFrame.
- Removes the DataFrame index.
- Adds borders to the generated table.

#### XML Conversion
- Serializes the DataFrame into XML.
- Removes the DataFrame index.
- Encodes output as UTF-8 bytes.

#### Markdown Conversion
- Uses pandas Markdown export.
- Requires the tabulate package.
- Raises a runtime error if tabulate is missing.

#### Excel Conversion
- Writes the DataFrame to an Excel workbook without the index.
- Uses openpyxl as the Excel engine.

#### TXT Conversion
- Returns the original CSV bytes unchanged.
- This is effectively a reformatting pass-through rather than semantic text transformation.

#### SQL Conversion
- Builds a `CREATE TABLE IF NOT EXISTS` statement.
- Maps pandas integer types to `INTEGER`, float types to `REAL`, and other types to `TEXT`.
- Escapes single quotes in string values.
- Handles null values and NaN floats as SQL `NULL`.
- Quotes identifiers using double quotes and escapes embedded double quotes.
- Generates one `INSERT INTO` statement per row.

```mermaid
flowchart TD
    DF["DataFrame"] --> Types["Infer Column Types"]
    Types --> CreateTable["CREATE TABLE IF NOT EXISTS"]
    DF --> Rows["Iterate Rows"]
    Rows --> Values["Build Value List"]
    Values --> EscapeStrings["Escape Single Quotes"]
    Values --> NullHandling["Handle NULL and NaN"]
    Values --> InsertStmt["INSERT INTO ... VALUES"]
    CreateTable --> Script["SQL Script"]
    InsertStmt --> Script
```

**Diagram sources**
- [engine.py:120-200](file://backend/tools/documents/csv_convertor/engine.py#L120-L200)

#### PDF Conversion
CSV-to-PDF conversion is indirect:
1. Convert CSV to an Excel workbook using pandas.
2. Open the workbook with openpyxl.
3. Configure landscape orientation.
4. Fit columns to one page width.
5. Reduce font size to fit wide tables.
6. Auto-size columns based on content length.
7. Set tight page margins.
8. Save the tuned workbook.
9. Run LibreOffice headless to convert the Excel file to PDF.
10. Read and return the resulting PDF bytes.

```mermaid
sequenceDiagram
    participant Engine as "CSV Engine"
    participant Pandas as "pandas"
    participant OpenPyXL as "openpyxl"
    participant LibreOffice as "LibreOffice"

    Engine->>Pandas: Read CSV
    Pandas-->>Engine: DataFrame
    Engine->>Pandas: to_excel()
    Pandas-->>Engine: Excel bytes
    Engine->>OpenPyXL: Load workbook
    OpenPyXL-->>Engine: Workbook object
    Engine->>OpenPyXL: Apply layout and fonts
    Engine->>LibreOffice: soffice --convert-to pdf
    LibreOffice-->>Engine: PDF file
    Engine-->>Engine: Read PDF bytes
```

**Diagram sources**
- [engine.py:201-341](file://backend/tools/documents/csv_convertor/engine.py#L201-L341)

#### Frontend CSV Tools
Each CSV conversion tool is a thin wrapper around the shared CSV base module. The base module:
- Maps tool IDs such as `csv-json`, `csv-html`, `csv-sql`, `csv-xlsx`, `csv-xml`, `csv-md`, `csv-txt`, and `csv-pdf` to backend route segments.
- Displays a file thumbnail and a settings panel.
- Allows an optional output filename.
- Submits the file to the corresponding backend endpoint.
- Shows SSE-driven progress and final download controls.

```mermaid
classDiagram
    class CsvBaseUI {
        +handleCsvFilePicked(file, toolId)
        +removeCsvPanel()
        -_TARGET_EXT
        -_ROUTE
        -_showThumb(zone, file, color)
        -_showSettingsPanel(fileSize, color)
    }

    class CsvJsonWrapper {
        +handleCsvJsonFilePicked(file)
        +removeCsvJsonPanel()
    }

    class CsvHtmlWrapper {
        +handleCsvHtmlFilePicked(file)
        +removeCsvHtmlPanel()
    }

    class CsvSqlWrapper {
        +handleCsvSqlFilePicked(file)
        +removeCsvSqlPanel()
    }

    class CsvXlsxWrapper {
        +handleCsvXlsxFilePicked(file)
        +removeCsvXlsxPanel()
    }

    class CsvXmlWrapper {
        +handleCsvXmlFilePicked(file)
        +removeCsvXmlPanel()
    }

    class CsvMdWrapper {
        +handleCsvMdFilePicked(file)
        +removeCsvMdPanel()
    }

    class CsvTxtWrapper {
        +handleCsvTxtFilePicked(file)
        +removeCsvTxtPanel()
    }

    class CsvPdfWrapper {
        +handleCsvPdfFilePicked(file)
        +removeCsvPdfPanel()
    }

    CsvJsonWrapper --> CsvBaseUI : "delegates"
    CsvHtmlWrapper --> CsvBaseUI : "delegates"
    CsvSqlWrapper --> CsvBaseUI : "delegates"
    CsvXlsxWrapper --> CsvBaseUI : "delegates"
    CsvXmlWrapper --> CsvBaseUI : "delegates"
    CsvMdWrapper --> CsvBaseUI : "delegates"
    CsvTxtWrapper --> CsvBaseUI : "delegates"
    CsvPdfWrapper --> CsvBaseUI : "delegates"
```

**Diagram sources**
- [csv_convertor.js:1-200](file://frontend/tools/documents/csv_convertor/csv_convertor.js#L1-L200)
- [csv_json.js:1-8](file://frontend/tools/documents/csv_convertor/csv_json.js#L1-L8)
- [csv_html.js:1-8](file://frontend/tools/documents/csv_convertor/csv_html.js#L1-L8)
- [sql.js:1-8](file://frontend/tools/documents/csv_convertor/sql.js#L1-L8)
- [csv_xlsx.js:1-8](file://frontend/tools/documents/csv_convertor/csv_xlsx.js#L1-L8)
- [csv_xml.js:1-8](file://frontend/tools/documents/csv_convertor/csv_xml.js#L1-L8)
- [csv_md.js:1-8](file://frontend/tools/documents/csv_convertor/csv_md.js#L1-L8)
- [csv_txt.js:1-8](file://frontend/tools/documents/csv_convertor/csv_txt.js#L1-L8)
- [csv_pdf.js:1-8](file://frontend/tools/documents/csv_convertor/csv_pdf.js#L1-L8)

**Section sources**
- [engine.py:1-341](file://backend/tools/documents/csv_convertor/engine.py#L1-L341)
- [router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)
- [csv_convertor.js:1-200](file://frontend/tools/documents/csv_convertor/csv_convertor.js#L1-L200)

### TXT Converter
The TXT converter treats input as plain text and delegates most formatting work to external tools.

#### Supported Outputs
| Target | Backend Route | Engine Behavior | Output Type |
|---|---|---|---|
| PDF | `/api/txt/pdf/convert` | LibreOffice headless conversion | PDF document |
| DOCX | `/api/txt/docx/convert` | Pandoc plain-to-DOCX | Word document |
| HTML | `/api/txt/html/convert` | Pandoc plain-to-HTML | Web page |
| Markdown | `/api/txt/md/convert` | Pandoc plain-to-Markdown | Markdown document |
| EPUB | `/api/txt/epub/convert` | Pandoc plain-to-EPUB | E-book |
| ODT | `/api/txt/odt/convert` | Pandoc plain-to-ODT | OpenDocument text |
| RTF | `/api/txt/rtf/convert` | Pandoc plain-to-RTF | Rich text |

#### TXT Input Processing and Encoding
- For Pandoc targets, the engine attempts UTF-8 decoding with replacement for invalid characters.
- If UTF-8 decoding fails, it falls back to Latin-1 with replacement.
- Backslashes are doubled before writing to Pandoc because the markdown reader interprets backslashes as escape characters.
- For LibreOffice PDF conversion, raw bytes are written directly to a temporary text file.
- Line endings are not normalized by the engine; they are passed through to the external tool.
- There is no explicit character-set selector in the router or frontend; encoding fallback behavior is internal to the engine.

```mermaid
flowchart TD
    Start(["TXT Bytes"]) --> Decide{"Target?"}
    Decide -->|PDF| LOPath["Write bytes to temp file"]
    Decide -->|Pandoc| DecodeUTF8["Decode UTF-8 with replace"]
    DecodeUTF8 --> DecodeOK{"Decode OK?"}
    DecodeOK -->|Yes| EscapeBackslash["Double backslashes"]
    DecodeOK -->|No| DecodeLatin1["Decode Latin-1 with replace"]
    DecodeLatin1 --> EscapeBackslash
    EscapeBackslash --> WritePandoc["Write UTF-8 temp file"]
    LOPath --> LibreOffice["LibreOffice headless"]
    WritePandoc --> Pandoc["Pandoc conversion"]
    LibreOffice --> Result["Result bytes"]
    Pandoc --> Result
```

**Diagram sources**
- [engine.py:120-272](file://backend/tools/documents/txt_convertor/engine.py#L120-L272)

#### LibreOffice PDF Conversion
- Finds LibreOffice.
- Creates a temporary directory.
- Writes input bytes to `input.txt`.
- Runs LibreOffice headless with options that avoid interactive dialogs.
- Reads the produced PDF file.
- Reports timeouts and non-zero exit codes as runtime errors.

#### Pandoc Conversion
- Finds Pandoc.
- Creates a temporary directory.
- Writes input text to a UTF-8 temporary file.
- Runs Pandoc with the appropriate target format.
- Validates that the expected output file exists.
- Reports timeouts and non-zero exit codes as runtime errors.

#### Frontend TXT Tools
The TXT frontend follows the same pattern as the CSV frontend:
- Thin wrapper modules delegate to the shared TXT base UI.
- Tool IDs include `txt-pdf`, `txt-docx`, `txt-html`, `txt-md`, `txt-epub`, `txt-odt`, and `txt-rtf`.
- The base UI handles file preview, settings, submission, progress polling, and download.

```mermaid
classDiagram
    class TxtBaseUI {
        +handleTxtFilePicked(file, toolId)
        +removeTxtPanel()
        -_TARGET_EXT
        -_ROUTE
        -_showThumb(zone, file, color)
        -_showSettingsPanel(fileSize, color)
    }

    class TxtPdfWrapper
    class TxtDocxWrapper
    class TxtHtmlWrapper
    class TxtMdWrapper
    class TxtEpubWrapper
    class TxtOdtWrapper
    class TxtRtfWrapper

    TxtPdfWrapper --> TxtBaseUI : "delegates"
    TxtDocxWrapper --> TxtBaseUI : "delegates"
    TxtHtmlWrapper --> TxtBaseUI : "delegates"
    TxtMdWrapper --> TxtBaseUI : "delegates"
    TxtEpubWrapper --> TxtBaseUI : "delegates"
    TxtOdtWrapper --> TxtBaseUI : "delegates"
    TxtRtfWrapper --> TxtBaseUI : "delegates"
```

**Diagram sources**
- [txt_convertor.js:1-200](file://frontend/tools/documents/txt_convertor/txt_convertor.js#L1-L200)

**Section sources**
- [engine.py:1-272](file://backend/tools/documents/txt_convertor/engine.py#L1-L272)
- [router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [txt_convertor.js:1-200](file://frontend/tools/documents/txt_convertor/txt_convertor.js#L1-L200)

### Image-to-PDF Integration Notes
The Images-to-PDF frontend uses a different backend endpoint than the TXT-to-PDF route. Its backend path lives under `/api/images/pdf/convert`, so references to an old TXT-to-PDF URL must be aligned with that routing change.

**Section sources**
- [images_pdf.js:1-120](file://frontend/tools/documents/pdf_convertor/images_pdf/images_pdf.js#L1-L120)
- [router.py:1-100](file://backend/tools/documents/pdf_convertor/images_pdf/router.py#L1-L100)

## Dependency Analysis
The converters depend on different runtime components depending on the target format.

```mermaid
graph TB
    CSV_Router["CSV Router"] --> CSV_Engine["CSV Engine"]
    TXT_Router["TXT Router"] --> TXT_Engine["TXT Engine"]
    IMAGES_ROUTER["Images-to-PDF Router"] --> IMAGES_ENGINE["Images-to-PDF Engine"]

    CSV_Engine --> Pandas["pandas"]
    CSV_Engine --> OpenPyXL["openpyxl"]
    CSV_Engine --> LibreOffice["LibreOffice"]
    CSV_Engine --> Tabulate["tabulate (Markdown)"]

    TXT_Engine --> LibreOffice["LibreOffice"]
    TXT_Engine --> Pandoc["Pandoc"]
```

**Diagram sources**
- [engine.py:1-120](file://backend/tools/documents/csv_convertor/engine.py#L1-L120)
- [engine.py:1-120](file://backend/tools/documents/txt_convertor/engine.py#L1-L120)
- [router.py:1-100](file://backend/tools/documents/pdf_convertor/images_pdf/router.py#L1-L100)

### Coupling and Cohesion
- Routers are decoupled from conversion logic and only orchestrate job creation, progress updates, and response handling.
- Engines encapsulate format-specific behavior, making each target easier to maintain.
- Frontend wrappers are intentionally thin to reduce duplication while preserving distinct tool identities.
- The Images-to-PDF frontend is separated from TXT conversions and routed through its own Images-to-PDF endpoint instead of the TXT converter.

### External Tool Integration Points
- LibreOffice is required for CSV-to-PDF and TXT-to-PDF.
- Pandoc is required for all TXT-to-structured-format conversions except PDF.
- Missing external tools produce clear runtime errors indicating installation requirements.

**Section sources**
- [engine.py:1-120](file://backend/tools/documents/csv_convertor/engine.py#L1-L120)
- [engine.py:1-120](file://backend/tools/documents/txt_convertor/engine.py#L1-L120)
- [router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)
- [router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [router.py:1-100](file://backend/tools/documents/pdf_convertor/images_pdf/router.py#L1-L100)

## Performance Considerations
Large datasets and large text collections require careful attention to memory, subprocess overhead, and output generation cost.

- CSV-to-JSON, HTML, XML, Markdown, and SQL convert the entire DataFrame in memory. Very large CSV files can consume significant RAM.
- CSV-to-Excel writes the full DataFrame to an in-memory Excel buffer before returning it.
- CSV-to-PDF adds extra cost: DataFrame → Excel → openpyxl tuning → LibreOffice PDF.
- CSV-to-TXT is the lowest-cost CSV path because it returns the original bytes.
- TXT-to-PDF requires LibreOffice and file I/O.
- TXT-to-Pandoc formats require writing temporary files and invoking Pandoc.
- Progress callbacks provide partial visibility but do not stream output incrementally.

Recommended strategies:
- Prefer streaming or chunked processing at the application layer if CSV files are very large.
- Avoid unnecessary conversions; choose the smallest suitable output format.
- Monitor LibreOffice and Pandoc subprocess timeouts, especially for large documents.
- Limit concurrent background jobs if server memory is constrained.
- For batch operations, queue jobs sequentially or with bounded concurrency to avoid overwhelming the host.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common CSV Issues
| Symptom | Likely Cause | Resolution |
|---|---|---|
| Non-ASCII characters appear garbled | CSV was not UTF-8 and fell back to Latin-1 | Ensure source CSV is encoded consistently, preferably UTF-8. |
| Markdown export fails | tabulate package is missing | Install the required Markdown dependency. |
| SQL contains unexpected types | pandas inferred numeric types from mixed content | Inspect the CSV and clean data before conversion. |
| SQL strings break queries | Unescaped quote characters | The engine escapes single quotes; ensure data does not rely on custom quoting. |
| PDF looks truncated or misaligned | Wide tables or insufficient page layout | The engine applies landscape mode, fit-to-width, smaller fonts, and auto-sized columns, but extremely wide data may still need preprocessing. |
| PDF conversion fails | LibreOffice not installed or subprocess failed | Install LibreOffice and verify the environment path. |

### Common TXT Issues
| Symptom | Likely Cause | Resolution |
|---|---|---|
| PDF generation fails | LibreOffice not found or returned a non-zero status | Install LibreOffice and check logs for subprocess details. |
| Pandoc conversion fails | Pandoc not found or returned a non-zero status | Install Pandoc and inspect error output. |
| Windows paths become corrupted in Pandoc output | Backslashes interpreted as escapes | The engine doubles backslashes before Pandoc; verify the input text does not contain malformed sequences. |
| Special characters disappear | Invalid UTF-8 decoded with replacement | Check the source encoding and consider converting the file to UTF-8 beforehand. |
| Large TXT conversion hangs | Subprocess timeout exceeded | Increase timeout expectations or process smaller batches. |
| Images-to-PDF request goes to the wrong endpoint | Confusing Images-to-PDF with TXT-to-PDF routes | Use `/api/images/pdf/convert`; do not send image-to-PDF requests to `/api/txt/pdf/convert`. |

### Error Handling Flow
```mermaid
flowchart TD
    Submit["Convert Request"] --> Validate["Validate Target"]
    Validate --> Valid{"Supported Target?"}
    Valid -->|No| ValueError["ValueError"]
    Valid -->|Yes| Run["Run Engine"]
    Run --> Success["set_done(result, filename, mime)"]
    Run --> Error["set_error(message)"]
    Success --> Download["Download File"]
    Error --> Fail["Show Conversion Error"]
```

**Diagram sources**
- [router.py:80-190](file://backend/tools/documents/csv_convertor/router.py#L80-L190)
- [router.py:60-177](file://backend/tools/documents/txt_convertor/router.py#L60-L177)

**Section sources**
- [engine.py:120-200](file://backend/tools/documents/csv_convertor/engine.py#L120-L200)
- [engine.py:201-341](file://backend/tools/documents/csv_convertor/engine.py#L201-L341)
- [engine.py:120-272](file://backend/tools/documents/txt_convertor/engine.py#L120-L272)
- [router.py:80-190](file://backend/tools/documents/csv_convertor/router.py#L80-L190)
- [router.py:60-177](file://backend/tools/documents/txt_convertor/router.py#L60-L177)

## Conclusion
The CSV and TXT converters provide complementary pathways for moving between structured data and formatted documents. CSV conversions emphasize data-oriented outputs such as JSON, XML, SQL, HTML, Markdown, and Excel, with PDF support through LibreOffice. TXT conversions emphasize document-oriented outputs such as PDF, DOCX, HTML, Markdown, EPUB, ODT, and RTF, primarily through Pandoc and LibreOffice.

For production use, prefer well-encoded UTF-8 inputs, validate data before SQL generation, monitor external tool availability, and plan batch processing around memory and subprocess constraints. The modular design makes it straightforward to extend supported formats while keeping routing, progress tracking, and error handling consistent.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### CSV API Endpoints
| Endpoint | Method | Description |
|---|---|---|
| `/api/csv/json/convert` | POST | Convert CSV to JSON |
| `/api/csv/xlsx/convert` | POST | Convert CSV to Excel |
| `/api/csv/html/convert` | POST | Convert CSV to HTML table |
| `/api/csv/md/convert` | POST | Convert CSV to Markdown table |
| `/api/csv/pdf/convert` | POST | Convert CSV to PDF |
| `/api/csv/txt/convert` | POST | Convert CSV to plain text |
| `/api/csv/xml/convert` | POST | Convert CSV to XML |
| `/api/csv/sql/convert` | POST | Convert CSV to SQL script |

### TXT API Endpoints
| Endpoint | Method | Description |
|---|---|---|
| `/api/txt/pdf/convert` | POST | Convert TXT to PDF |
| `/api/txt/docx/convert` | POST | Convert TXT to DOCX |
| `/api/txt/html/convert` | POST | Convert TXT to HTML |
| `/api/txt/md/convert` | POST | Convert TXT to Markdown |
| `/api/txt/epub/convert` | POST | Convert TXT to EPUB |
| `/api/txt/odt/convert` | POST | Convert TXT to ODT |
| `/api/txt/rtf/convert` | POST | Convert TXT to RTF |

### Related Image-to-PDF Route
| Endpoint | Tool | Description |
|---|---|---|
| `/api/images/pdf/convert` | Images-to-PDF tool | Generate PDFs from queued images through the Images-to-PDF router |

**Section sources**
- [router.py:1-190](file://backend/tools/documents/csv_convertor/router.py#L1-L190)
- [router.py:1-177](file://backend/tools/documents/txt_convertor/router.py#L1-L177)
- [router.py:1-100](file://backend/tools/documents/pdf_convertor/images_pdf/router.py#L1-L100)