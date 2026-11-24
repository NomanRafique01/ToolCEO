# Office Suite Conversions

<cite>
**Referenced Files in This Document**
- [backend/main.py](file://backend/main.py)
- [backend/requirements.txt](file://backend/requirements.txt)
- [backend/jobs.py](file://backend/jobs.py)
- [backend/job_executor.py](file://backend/job_executor.py)
- [backend/platform_tools.py](file://backend/platform_tools.py)
- [README.md](file://README.md)
- [backend/tools/documents/docx_convertor/router.py](file://backend/tools/documents/docx_convertor/router.py)
- [backend/tools/documents/docx_convertor/engine.py](file://backend/tools/documents/docx_convertor/engine.py)
- [backend/tools/documents/xlsx_convertor/router.py](file://backend/tools/documents/xlsx_convertor/router.py)
- [backend/tools/documents/xlsx_convertor/engine.py](file://backend/tools/documents/xlsx_convertor/engine.py)
- [backend/tools/documents/pptx_convertor/router.py](file://backend/tools/documents/pptx_convertor/router.py)
- [backend/tools/documents/pptx_convertor/engine.py](file://backend/tools/documents/pptx_convertor/engine.py)
- [backend/tools/documents/odt_convertor/router.py](file://backend/tools/documents/odt_convertor/router.py)
- [backend/tools/documents/odt_convertor/engine.py](file://backend/tools/documents/odt_convertor/engine.py)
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
This document explains the office suite conversion subsystem for Microsoft Office and OpenDocument formats, focusing on DOCX, XLSX, PPTX, and ODT converters. It covers:

- Bidirectional conversions between Microsoft Office formats and OpenDocument formats.
- Conversions to and from PDF, HTML, Markdown, EPUB, RTF, CSV, JSON, and plain text.
- The implementation boundaries of format fidelity, especially where external engines such as LibreOffice, Pandoc, Microsoft Word COM, openpyxl, Pillow, and poppler-utils are involved.
- Practical migration workflows, batch-style processing patterns, and troubleshooting guidance for common fidelity and compatibility issues.

The backend is a FastAPI application that exposes asynchronous conversion endpoints. Each converter module owns its router and engine. Long-running work runs in a shared thread pool, while job state and progress are stored in memory with background monitoring to keep UI progress smooth during native subprocess phases.

**Section sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [README.md:1-200](file://README.md#L1-L200)

## Project Structure
The office conversion capability is implemented under `backend/tools/documents`, grouped by source format:

```mermaid
graph TB
    Main["FastAPI Application<br/>backend/main.py"]
    DOCXRouter["DOCX Router<br/>docx_convertor/router.py"]
    XLSXRouter["XLSX Router<br/>xlsx_convertor/router.py"]
    PPTXRouter["PPTX Router<br/>pptx_convertor/router.py"]
    ODTRouter["ODT Router<br/>odt_convertor/router.py"]

    DOCXEngine["DOCX Engine<br/>docx_convertor/engine.py"]
    XLSXEngine["XLSX Engine<br/>xlsx_convertor/engine.py"]
    PPTXEngine["PPTX Engine<br/>pptx_convertor/engine.py"]
    ODTEngine["ODT Engine<br/>odt_convertor/engine.py"]

    Jobs["Job Store<br/>jobs.py"]
    Executor["Thread Pool Executor<br/>job_executor.py"]
    Platform["Platform Tools<br/>platform_tools.py"]

    Main --> DOCXRouter
    Main --> XLSXRouter
    Main --> PPTXRouter
    Main --> ODTRouter

    DOCXRouter --> DOCXEngine
    XLSXRouter --> XLSXEngine
    PPTXRouter --> PPTXEngine
    ODTRouter --> ODTEngine

    DOCXRouter --> Jobs
    XLSXRouter --> Jobs
    PPTXRouter --> Jobs
    ODTRouter --> Jobs

    DOCXRouter --> Executor
    XLSXRouter --> Executor
    PPTXRouter --> Executor
    ODTRouter --> Executor

    DOCXEngine --> Platform
    XLSXEngine --> Platform
    PPTXEngine --> Platform
    ODTEngine --> Platform
```

**Diagram sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/tools/documents/docx_convertor/router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [backend/tools/documents/xlsx_convertor/router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [backend/tools/documents/pptx_convertor/router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [backend/tools/documents/odt_convertor/router.py:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)
- [backend/tools/documents/docx_convertor/engine.py:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)
- [backend/tools/documents/xlsx_convertor/engine.py:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)
- [backend/tools/documents/pptx_convertor/engine.py:1-471](file://backend/tools/documents/pptx_convertor/engine.py#L1-L471)
- [backend/tools/documents/odt_convertor/engine.py:1-272](file://backend/tools/documents/odt_convertor/engine.py#L1-L272)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/platform_tools.py:1-473](file://backend/platform_tools.py#L1-L473)

**Section sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)

## Core Components
The office conversion subsystem consists of four converter families, each with a FastAPI router and an engine module:

| Converter | Source Format | Targets | Primary Engines |
|---|---|---|---|
| DOCX | DOC / DOCX | PDF, HTML, ODT, TXT, EPUB, MD | LibreOffice headless, Pandoc, optional Microsoft Word COM |
| XLSX | XLSX | PDF, CSV, HTML, ODS, TXT, JSON | LibreOffice headless, openpyxl |
| PPTX | PPTX | PDF, HTML, Images, ODP, TXT, Repair/Compress | LibreOffice headless, Pandoc, pdftoppm or PyMuPDF, Pillow |
| ODT | ODT | PDF, DOCX, HTML, RTF, TXT, EPUB, MD | LibreOffice headless, Pandoc |

Key runtime components:

- **Routers**: Validate input files, compute output filenames, create jobs, and submit conversion tasks to the executor.
- **Engines**: Implement target-specific conversion logic using LibreOffice, Pandoc, openpyxl, Pillow, or platform tools.
- **Job store**: Provides in-memory job state, progress updates, cancellation support, and result delivery.
- **Executor**: A bounded `ThreadPoolExecutor` tuned for native and external-tool workloads.
- **Platform tools**: Resolve external binaries such as LibreOffice, Pandoc, Ghostscript, Tesseract, Calibre, 7-Zip, and FFmpeg across Windows, macOS, and Linux.

**Section sources**
- [backend/tools/documents/docx_convertor/router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [backend/tools/documents/xlsx_convertor/router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [backend/tools/documents/pptx_convertor/router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [backend/tools/documents/odt_convertor/router.py:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/platform_tools.py:1-473](file://backend/platform_tools.py#L1-L473)

## Architecture Overview
The conversion request lifecycle follows this flow:

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant FastAPI as "FastAPI Router"
    participant JobStore as "Job Store"
    participant Executor as "Thread Pool"
    participant Engine as "Converter Engine"
    participant Platform as "Platform Tools"
    participant External as "LibreOffice / Pandoc / System Tools"

    Client->>FastAPI: "POST /api/{format}/{target}/convert"
    FastAPI->>FastAPI: "Read uploaded file"
    FastAPI->>JobStore: "Create job"
    FastAPI->>Executor: "Submit conversion task"
    Executor->>Engine: "Run convert_* function"
    Engine->>Platform: "Find required binary"
    Platform-->>Engine: "Binary path or error"
    Engine->>External: "Invoke conversion command"
    External-->>Engine: "Return converted bytes"
    Engine->>JobStore: "Update progress"
    Engine->>JobStore: "Mark job done with result"
    Client->>FastAPI: "Poll progress via SSE"
    Client->>FastAPI: "Download result"
```

**Diagram sources**
- [backend/main.py:1-199](file://backend/main.py#L1-L199)
- [backend/tools/documents/docx_convertor/router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [backend/tools/documents/xlsx_convertor/router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [backend/tools/documents/pptx_convertor/router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [backend/tools/documents/odt_convertor/router.py:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/platform_tools.py:1-473](file://backend/platform_tools.py#L1-L473)

## Detailed Component Analysis

### DOCX Converter
The DOCX converter supports six targets: PDF, HTML, ODT, TXT, EPUB, and Markdown.

#### Supported Conversions and Engines
- **DOCX → PDF**: Uses LibreOffice headless. On Windows, it first attempts Microsoft Word COM automation for high-fidelity PDF export; if Word COM is unavailable or fails, it falls back to LibreOffice.
- **DOCX → HTML, ODT**: LibreOffice headless.
- **DOCX → TXT, EPUB, MD**: Pandoc with `--standalone`.

```mermaid
flowchart TD
    Start(["DOCX Convert Entry"]) --> Validate["Validate Target Format"]
    Validate --> IsPDF{"Target is PDF?"}
    IsPDF -->|Yes| TryWordCOM["Try Microsoft Word COM Export"]
    TryWordCOM --> WordOK{"Word COM Success?"}
    WordOK -->|Yes| ReturnPDF["Return PDF Bytes"]
    WordOK -->|No| UseLO["Use LibreOffice PDF Export"]
    IsPDF -->|No| IsLO{"Target uses LibreOffice?"}
    IsLO -->|Yes| LOConvert["LibreOffice Headless Conversion"]
    IsLO -->|No| PandocConvert["Pandoc Conversion"]
    LOConvert --> ReturnResult["Return Converted Bytes"]
    PandocConvert --> ReturnResult
    ReturnPDF --> End(["Done"])
    ReturnResult --> End
```

**Diagram sources**
- [backend/tools/documents/docx_convertor/engine.py:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)

#### Text Formatting Preservation
- **Microsoft Word COM PDF export** is explicitly designed to preserve font families, weights, italics, kerning, margins, styles, and layout without font substitution or italic-to-bold skewing.
- **LibreOffice PDF export** is the fallback and provides good general fidelity, but may differ from native Word rendering depending on fonts and features.
- **HTML and ODT exports** go through LibreOffice and retain structured content; exact visual styling depends on LibreOffice’s writer filters.

#### Table Handling
Tables are part of the DOCX body model. LibreOffice converts them into table structures in PDF, HTML, and ODT. Pandoc converts tables into plain text, EPUB, or Markdown table syntax depending on the target. Complex Word-only table behaviors (such as advanced cell merging, nested tables, or proprietary formatting) may be simplified during Pandoc-based conversion.

#### Image Embedding
- LibreOffice preserves embedded images when converting to PDF, HTML, and ODT.
- Pandoc-based targets extract image content according to Pandoc’s pipeline rules; complex embedded media or proprietary image handling may not map perfectly to all downstream formats.

#### Metadata Management
- The DOCX engine currently exposes basic file-size metadata through `get_docx_info`.
- Higher-level metadata preservation (author, title, creation date, custom properties) depends on the underlying converter; LibreOffice and Pandoc can carry some metadata, but the backend does not expose explicit metadata inspection or editing APIs here.

#### API Surface
- Endpoints: `/api/docx/pdf/convert`, `/api/docx/html/convert`, `/api/docx/odt/convert`, `/api/docx/txt/convert`, `/api/docx/epub/convert`, `/api/docx/md/convert`.
- All endpoints accept a multipart form with `file` and optional `output_filename`.
- Responses return a `job_id`; the frontend polls progress via Server-Sent Events and downloads the result.

**Section sources**
- [backend/tools/documents/docx_convertor/router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [backend/tools/documents/docx_convertor/engine.py:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)

### XLSX Converter
The XLSX converter supports six targets: PDF, CSV, HTML, ODS, TXT, and JSON.

#### Supported Conversions and Engines
- **XLSX → PDF, HTML, ODS, TXT**: LibreOffice headless.
- **XLSX → JSON**: Python/openpyxl reads the workbook in read-only mode and builds a JSON object keyed by sheet names.
- **XLSX → CSV**: Dedicated `convert_xlsx_csv` function using openpyxl.

```mermaid
flowchart TD
    Start(["XLSX Convert Entry"]) --> Validate["Validate Target Format"]
    Validate --> IsCSV{"Target is CSV?"}
    IsCSV -->|Yes| CSVFlow["Open Workbook with openpyxl"]
    CSVFlow --> SheetCount{"Number of Sheets"}
    SheetCount -->|One| SingleCSV["Write One CSV"]
    SheetCount -->|Multiple| ZipCSVs["Zip One CSV Per Sheet"]
    IsCSV -->|No| IsLO{"Target uses LibreOffice?"}
    IsLO -->|Yes| LOConvert["LibreOffice Headless Conversion"]
    IsLO -->|No| JSONConvert["openpyxl → JSON"]
    SingleCSV --> ReturnCSV["Return CSV or ZIP"]
    ZipCSVs --> ReturnCSV
    LOConvert --> ReturnBytes["Return Converted Bytes"]
    JSONConvert --> ReturnBytes
```

**Diagram sources**
- [backend/tools/documents/xlsx_convertor/engine.py:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)

#### Formula Handling
- CSV and JSON conversions use `data_only=True`, so only computed values are read; formulas themselves are not exported.
- LibreOffice-based targets may recalculate or render values depending on how LibreOffice processes the spreadsheet; formula semantics should not be assumed to survive as executable expressions.

#### Chart Preservation
Charts are presentation artifacts. LibreOffice may include chart visuals in PDF, HTML, and ODX outputs, but charts do not become editable spreadsheet data. For analytical workflows, prefer CSV or JSON extraction rather than relying on chart graphics.

#### Cell Formatting
- CSV loses rich cell formatting such as colors, conditional formatting, merged cells, comments, and formulas.
- JSON serializes cell values row-by-row per sheet, with headers derived from the first row; null values are normalized to empty strings in CSV output.
- LibreOffice-based PDF/HTML/ODS/TXT conversions attempt to preserve visual structure, but complex Excel features may be simplified.

#### Data Structure Maintenance
- JSON output maps each sheet to a key containing an array of objects. The first row becomes headers; missing headers are replaced with generated column names.
- Multi-sheet CSV output is returned as a ZIP archive named with a `_csv.zip` suffix.

**Section sources**
- [backend/tools/documents/xlsx_convertor/router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [backend/tools/documents/xlsx_convertor/engine.py:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)

### PPTX Converter
The PPTX converter supports six targets: PDF, HTML, Images, ODP, TXT, and Repair/Compress.

#### Supported Conversions and Engines
- **PPTX → PDF, HTML, ODP**: LibreOffice headless.
- **PPTX → TXT**: Pandoc plain-text extraction.
- **PPTX → Images**: LibreOffice converts to PDF, then pages are rasterized to PNG using `pdftoppm` (poppler-utils) or, as a fallback, PyMuPDF at a 2x scale matrix.
- **PPTX → PPTX (Repair/Compress)**: LibreOffice re-saves the file, then embedded raster images are re-encoded and the ZIP is repacked at maximum compression.

```mermaid
flowchart TD
    Start(["PPTX Convert Entry"]) --> Validate["Validate Target Format"]
    Validate --> IsImages{"Target is Images?"}
    IsImages -->|Yes| ToPDF["LibreOffice → PDF"]
    ToPDF --> Rasterize["pdftoppm or PyMuPDF → PNG"]
    Rasterize --> ZipImages["Zip PNG Files"]
    IsImages -->|No| IsTxt{"Target is TXT?"}
    IsTxt -->|Yes| PandocTXT["Pandoc Plain Text"]
    IsTxt -->|No| IsRepair{"Target is PPTX Repair?"}
    IsRepair -->|Yes| LORebuild["LibreOffice Rebuild + Compress"]
    IsRepair -->|No| LOOther["LibreOffice Other Target"]
    ToPDF --> End(["Done"])
    Rasterize --> ZipImages --> End
    PandocTXT --> End
    LORebuild --> End
    LOOther --> End
```

**Diagram sources**
- [backend/tools/documents/pptx_convertor/engine.py:1-471](file://backend/tools/documents/pptx_convertor/engine.py#L1-L471)

#### Slide Layout Preservation
- LibreOffice-based PDF, HTML, and ODP conversions attempt to preserve slide layouts, backgrounds, and embedded media.
- Exact visual fidelity depends on LibreOffice’s Impress filters and available system fonts.

#### Animation Handling
- Animations and slide transitions are interactive presentation features. Static outputs like PDF, HTML snapshots, plain text, and ODP will not reproduce animated behavior.
- Image extraction produces static PNG frames.

#### Media Embedding
- The repair/compress workflow inspects `ppt/media/` entries, re-encodes JPEG/PNG/BMP/TIFF/GIF images to JPEG at a fixed quality level, flattens alpha channels, converts CMYK to RGB, skips very small images, and repacks the PPTX with `compresslevel=9`.
- Relationships and XML references are preserved by keeping original media filenames.

#### Template Compatibility
- Repairing a PPTX opens and re-saves it through LibreOffice, which can help repair corrupted presentations and reduce size. However, template-specific macros or proprietary extensions may not be fully portable to other suites.

**Section sources**
- [backend/tools/documents/pptx_convertor/router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [backend/tools/documents/pptx_convertor/engine.py:1-471](file://backend/tools/documents/pptx_convertor/engine.py#L1-L471)

### ODT Converter
The ODT converter supports seven targets: PDF, DOCX, HTML, RTF, TXT, EPUB, and Markdown.

#### Supported Conversions and Engines
- **ODT → PDF, DOCX, HTML, RTF**: LibreOffice headless.
- **ODT → TXT, EPUB, MD**: Pandoc with `--standalone`.

```mermaid
flowchart TD
    Start(["ODT Convert Entry"]) --> Validate["Validate Target Format"]
    Validate --> IsLO{"Target uses LibreOffice?"}
    IsLO -->|Yes| LOConvert["LibreOffice Headless Conversion"]
    IsLO -->|No| PandocConvert["Pandoc Conversion"]
    LOConvert --> ReturnResult["Return Converted Bytes"]
    PandocConvert --> ReturnResult
```

**Diagram sources**
- [backend/tools/documents/odt_convertor/engine.py:1-272](file://backend/tools/documents/odt_convertor/engine.py#L1-L272)

#### OpenDocument Interoperability
- ODT is the OpenDocument standard format for word-processing documents. Converting ODT to DOCX, HTML, RTF, PDF, or text makes it compatible with Microsoft Office, web publishing, legacy word processors, and reading systems.
- LibreOffice is the reference implementation for ODT and generally provides strong interoperability with other office suites.
- Pandoc-based targets focus on content structure rather than full page-layout fidelity.

#### Practical Migration Guidance
- Use **ODT → DOCX** when the destination environment expects Microsoft Word.
- Use **ODT → PDF** for archival or distribution.
- Use **ODT → HTML/RTF** for web or legacy editor workflows.
- Use **ODT → TXT/EPUB/MD** for content portability, ebook pipelines, or lightweight authoring.

**Section sources**
- [backend/tools/documents/odt_convertor/router.py:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)
- [backend/tools/documents/odt_convertor/engine.py:1-272](file://backend/tools/documents/odt_convertor/engine.py#L1-L272)

## Dependency Analysis

### Internal Dependencies
Each converter router imports:
- The shared job store.
- The shared thread-pool executor.
- Its own engine module’s `convert_*` function and `MEDIA_TYPES`.

Each engine imports:
- `platform_tools` for binary discovery and subprocess configuration.
- Optional libraries such as `openpyxl`, `pythoncom`, `win32com.client`, `PIL.Image`, `shutil`, `zipfile`, and `io`.

```mermaid
graph LR
    RouterDOCX["docx_convertor/router.py"] --> EngineDOCX["docx_convertor/engine.py"]
    RouterXLSX["xlsx_convertor/router.py"] --> EngineXLSX["xlsx_convertor/engine.py"]
    RouterPPTX["pptx_convertor/router.py"] --> EnginePPTX["pptx_convertor/engine.py"]
    RouterODT["odt_convertor/router.py"] --> EngineODT["odt_convertor/engine.py"]

    EngineDOCX --> Platform["platform_tools.py"]
    EngineXLSX --> Platform
    EnginePPTX --> Platform
    EngineODT --> Platform

    RouterDOCX --> Jobs["jobs.py"]
    RouterXLSX --> Jobs
    RouterPPTX --> Jobs
    RouterODT --> Jobs

    RouterDOCX --> Executor["job_executor.py"]
    RouterXLSX --> Executor
    RouterPPTX --> Executor
    RouterODT --> Executor
```

**Diagram sources**
- [backend/tools/documents/docx_convertor/router.py:1-165](file://backend/tools/documents/docx_convertor/router.py#L1-L165)
- [backend/tools/documents/xlsx_convertor/router.py:1-203](file://backend/tools/documents/xlsx_convertor/router.py#L1-L203)
- [backend/tools/documents/pptx_convertor/router.py:1-171](file://backend/tools/documents/pptx_convertor/router.py#L1-L171)
- [backend/tools/documents/odt_convertor/router.py:1-177](file://backend/tools/documents/odt_convertor/router.py#L1-L177)
- [backend/tools/documents/docx_convertor/engine.py:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)
- [backend/tools/documents/xlsx_convertor/engine.py:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)
- [backend/tools/documents/pptx_convertor/engine.py:1-471](file://backend/tools/documents/pptx_convertor/engine.py#L1-L471)
- [backend/tools/documents/odt_convertor/engine.py:1-272](file://backend/tools/documents/odt_convertor/engine.py#L1-L272)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/platform_tools.py:1-473](file://backend/platform_tools.py#L1-L473)

### External Dependencies
Runtime dependencies include:

| Dependency | Purpose | Used By |
|---|---|---|
| LibreOffice (`soffice`) | High-fidelity office document conversion | DOCX, XLSX, PPTX, ODT |
| Pandoc | Content-format conversion to plain text, EPUB, Markdown | DOCX, PPTX, ODT |
| Microsoft Word COM | Native Word PDF export on Windows | DOCX PDF fallback chain |
| openpyxl | Read-only XLSX parsing for CSV and JSON | XLSX |
| Pillow | Image opening and re-encoding for PPTX compression | PPTX |
| pdftoppm | PDF-to-PNG rasterization for PPTX image extraction | PPTX |
| PyMuPDF | Fallback PDF page rendering for PPTX image extraction | PPTX |
| FastAPI, uvicorn, multipart | Web server and upload handling | Backend application |

**Section sources**
- [backend/requirements.txt:1-21](file://backend/requirements.txt#L1-L21)
- [backend/platform_tools.py:201-473](file://backend/platform_tools.py#L201-L473)

## Performance Considerations
- **Asynchronous API**: Routers return immediately with a job ID, allowing clients to poll progress and download results later.
- **Bounded Worker Pool**: The default worker count is derived from CPU cores but clamped to a small range suitable for native and external-tool workloads. It can be overridden with `TOOLCEO_MAX_PARALLEL_JOBS`.
- **Background Progress Monitoring**: A daemon thread increments running job progress smoothly between milestones, preventing UI stalls during long subprocess phases.
- **Subprocess Timeouts**: LibreOffice operations use a 300-second timeout; Pandoc operations use a 120-second timeout.
- **Temporary Files**: Engines write inputs to temporary directories and clean them up after conversion.
- **PPTX Compression**: Repacking with `compresslevel=9` and selective JPEG re-encoding reduces large presentations, but adds CPU cost proportional to embedded image count and size.

```mermaid
flowchart TD
    Request["Conversion Request"] --> Enqueue["Enqueue Job"]
    Enqueue --> Worker["Worker Thread"]
    Worker --> Subprocess["External Subprocess"]
    Subprocess --> ProgressMonitor["Background Progress Monitor"]
    ProgressMonitor --> SmoothProgress["Smooth 0→94% Progress"]
    Subprocess --> Result["Converted Bytes"]
    Result --> Done["Job Marked Done"]
```

**Diagram sources**
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)

**Section sources**
- [backend/job_executor.py:1-29](file://backend/job_executor.py#L1-L29)
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/tools/documents/pptx_convertor/engine.py:201-471](file://backend/tools/documents/pptx_convertor/engine.py#L201-L471)

## Troubleshooting Guide

### Missing External Binaries
Symptoms:
- Errors mentioning that LibreOffice, Pandoc, Ghostscript, Tesseract, Calibre, 7-Zip, or FFmpeg is required.
- Installation hints directing users to install modules inside ToolCEO or via system package managers.

Resolution:
- Install the Office Module for LibreOffice-based conversions.
- Install the Document Module for Pandoc-based conversions.
- Install OCR, eBook, or Media modules as needed.
- Use `platform_tools.install_message` hints for platform-specific installation instructions.

**Section sources**
- [backend/platform_tools.py:1-473](file://backend/platform_tools.py#L1-L473)
- [backend/tools/documents/docx_convertor/engine.py:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)
- [backend/tools/documents/pptx_convertor/engine.py:1-471](file://backend/tools/documents/pptx_convertor/engine.py#L1-L471)
- [backend/tools/documents/odt_convertor/engine.py:1-272](file://backend/tools/documents/odt_convertor/engine.py#L1-L272)

### Lost Formatting After Conversion
Common causes:
- Converting through Pandoc for layout-sensitive formats.
- Using LibreOffice fallback instead of native Word COM on Windows.
- Differences in installed fonts or office suite versions.

Guidance:
- Prefer **DOCX → PDF** via Microsoft Word COM on Windows for maximum font and layout fidelity.
- Verify that both source and target environments have matching fonts.
- Treat HTML, Markdown, EPUB, and plain text as content-focused outputs, not exact layout-preserving formats.

**Section sources**
- [backend/tools/documents/docx_convertor/engine.py:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)

### Spreadsheet Formulas Not Preserved
Cause:
- CSV and JSON conversions read computed values only.
- LibreOffice-based outputs may recalculate or flatten formula semantics.

Guidance:
- Use CSV/JSON for data analysis pipelines.
- Keep original XLSX files for formula-aware workflows.
- Do not assume charts or formulas remain editable in PDF/HTML/ODS/TXT outputs.

**Section sources**
- [backend/tools/documents/xlsx_convertor/engine.py:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)

### PPTX Image Extraction Fails
Cause:
- Missing `pdftoppm`.
- Missing PyMuPDF fallback.
- No pages produced by LibreOffice PDF conversion.

Guidance:
- Install poppler-utils for `pdftoppm`, or install PyMuPDF.
- Verify that LibreOffice successfully converts the PPTX to PDF.
- Check job error messages for the specific failure stage.

**Section sources**
- [backend/tools/documents/pptx_convertor/engine.py:201-471](file://backend/tools/documents/pptx_convertor/engine.py#L201-L471)

### Job Stalls or Progress Freezes
Cause:
- Long-running native subprocesses.
- External tool timeouts.
- Cancelled jobs.

Guidance:
- Watch the job state: pending, running, done, error.
- Use cancellation when appropriate.
- Increase timeout expectations for very large documents.
- Check logs for subprocess return codes and stderr details.

**Section sources**
- [backend/jobs.py:1-200](file://backend/jobs.py#L1-L200)
- [backend/tools/documents/docx_convertor/engine.py:1-358](file://backend/tools/documents/docx_convertor/engine.py#L1-L358)
- [backend/tools/documents/xlsx_convertor/engine.py:1-366](file://backend/tools/documents/xlsx_convertor/engine.py#L1-L366)
- [backend/tools/documents/pptx_convertor/engine.py:1-471](file://backend/tools/documents/pptx_convertor/engine.py#L1-L471)
- [backend/tools/documents/odt_convertor/engine.py:1-272](file://backend/tools/documents/odt_convertor/engine.py#L1-L272)

## Conclusion
The office conversion subsystem provides a layered, engine-driven architecture for converting between Microsoft Office and OpenDocument formats, plus popular exchange formats. LibreOffice headless is the central engine for layout-aware conversions, Pandoc handles content-oriented transformations, and specialized libraries handle spreadsheet parsing, image compression, and rasterization.

For reliable migrations:
- Choose the right engine for the fidelity requirement: Word COM for native Word PDF fidelity, LibreOffice for broad office-suite compatibility, Pandoc for lightweight content formats, and openpyxl for spreadsheet data extraction.
- Preserve original source files for formats requiring editable structure.
- Expect layout differences across formats and office suites.
- Use the asynchronous job model for batch-style workflows and monitor progress through the job store.

[No sources needed since this section summarizes without analyzing specific files]